// W3-B08 (W6-P-N02) Daily Streak Reconciliation Across Rule Buckets & Delivery Orders.
// Covers qs6p-streak-date-order:
// - Verified 2026-12-12 & 14 Quartz + 2026-12-13 Classic across chronological delivery,
//   delayed middle result, both mergeSaves orders, repeated handleStorageEvent delivery,
//   and cold reload v1 recovery.
// - Real gap (missing 13th) leaves current=1 and last='2026-12-14'.
// - Preserves greater historical best and supported legacy single-date v1 history.
// - Excludes duplicate same-date attempts, unranked Practice replays, unverified claims,
//   and bare reset restrictions (spentDate), and keeps schemaVersion > 1 read-only.
// - Walks local calendar transitions with unequal day lengths (DST 23h/25h, leap day, year rollover).
// - Verifies serialized v1 histories, Field Record (title/case) and Assay result streaks.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { buildFieldRecordModel, formatDailyShareText } from '../src/js/specimen-ui.js';
import {
  addLocalCalendarDays,
  createStorageManager,
  mergeSaves,
  sanitizeSave,
  SAVE_STORAGE_KEY,
} from '../src/js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

function makeMemoryBackend(initial = null) {
  const map = new Map();
  if (initial !== null) map.set(SAVE_STORAGE_KEY, typeof initial === 'string' ? initial : JSON.stringify(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    raw() { return map.get(SAVE_STORAGE_KEY) ?? null; },
    readJson() { const r = map.get(SAVE_STORAGE_KEY); return r ? JSON.parse(r) : null; },
    writeJson(o) { map.set(SAVE_STORAGE_KEY, JSON.stringify(o)); },
  };
}

function runSequence(datesAndRules, order, baseEpochMs = 1797316000000) {
  const backend = makeMemoryBackend();
  let tick = 0;
  const mgr = createStorageManager({
    backend,
    eventTarget: null,
    nowEpoch: () => baseEpochMs + (++tick) * 60000,
  });
  mgr.load();
  for (const idx of order) {
    const { startDate, ruleset, score = 12 } = datesAndRules[idx];
    const started = mgr.startDailyCheckpoint({ startDate, ruleset });
    assert.equal(started.official, true, `startDailyCheckpoint official for ${startDate}`);
    const done = mgr.completeDailyRun({ startDate, ruleset, score });
    assert.equal(done.savedAsOfficial, true, `completeDailyRun official for ${startDate}`);
    assert.equal(done.persisted, true, `completeDailyRun persisted for ${startDate}`);
  }
  return { mgr, backend, state: mgr.getState() };
}

function makeMockCanvas(w = 336, h = 336) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
    rect: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    drawImage: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t || '').length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
  };
  return {
    width: w, height: h, style: {},
    getContext: (kind) => (kind === '2d' ? ctx : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }),
    addEventListener: noop, removeEventListener: noop,
  };
}

function makeFakeDom() {
  const byId = new Map();
  const docListeners = new Map();
  const mkEl = (tag = 'div', id = '') => {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    const el = {
      tagName: tag.toUpperCase(), id, textContent: '', value: '', disabled: false,
      children: [], parentElement: null, isConnected: true,
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); },
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      replaceChildren(...cs) { el.children = []; cs.forEach((c) => el.appendChild(c)); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return true;
      },
      click(extra = {}) { return el.dispatchEvent({ type: 'click', detail: 1, ...extra }); },
      focus() { doc.activeElement = el; },
      contains(other) {
        let cur = other;
        while (cur) { if (cur === el) return true; cur = cur.parentElement; }
        return false;
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 44, right: 120, bottom: 44 }),
    };
    if (id) byId.set(id, el);
    return el;
  };
  const rootEl = mkEl('html');
  const bodyEl = mkEl('body');
  const doc = {
    documentElement: rootEl, body: bodyEl, activeElement: bodyEl, hidden: false,
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return mkEl(tag); },
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { target: doc.activeElement || bodyEl, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return true;
    },
    querySelectorAll() { return []; },
  };
  const ids = [
    'app', 'screen-title', 'screen-workbench', 'screen-boot', 'od1-title-banner', 'od1-title-text', 'btn-od1-chip',
    'title-specimen-peek', 'title-specimen-peek-text', 'btn-continue-game', 'continue-cta-main', 'continue-cta-meta',
    'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-more-modes',
    'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'practice-mark', 'nk06-classic-plate',
    'hud-clock', 'hud-score', 'hud-words', 'rank-meter-fill', 'rank-meter-label', 'btn-glint', 'glint-count',
    'btn-finish-assay', 'aria-grid-mount', 'sr-live-polite', 'sr-live-assertive', 'tray-wrap', 'sluice-canvas',
    'veil-prestart', 's06-mode-tag', 's06-date-badge', 's06-resume-info', 's06-daily-notice', 'btn-s06-latch',
    'btn-s06-latch-label', 'btn-s06-back', 'btn-s06-classic', 'veil-paused', 'btn-pause-resume-rail',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-restart', 'btn-pause-quit', 'pause-save-status', 'pause-save-status-text',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label', 'assay-s11-score',
    'assay-best-note', 'assay-mode-badge', 'assay-heading', 'field-record-panel', 'btn-field-record-toggle',
    'btn-assay-toggle', 'btn-assay-title', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily',
    'btn-share-score', 'btn-high-scores', 'link-high-scores', 'desktop-ledger-list', 'desktop-ledger-count',
  ];
  for (const id of ids) mkEl(id.startsWith('btn-') ? 'button' : 'div', id);
  const winListeners = new Map();
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', href: 'http://localhost/index.html', search: '?quality=25d' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  };
  return { doc, win, byId };
}

test('W6-P-N02 (qs6p-streak-date-order): chronological, delayed middle, both merge orders, repeated storage delivery & cold reload reconcile to 3/3/2026-12-14', () => {
  const threeDays = [
    { startDate: '2026-12-12', ruleset: 'quartz', score: 22 },
    { startDate: '2026-12-13', ruleset: 'classic', score: 18 },
    { startDate: '2026-12-14', ruleset: 'quartz', score: 31 },
  ];
  const expected = { current: 3, best: 3, lastOfficialDate: '2026-12-14' };

  // 1. Chronological delivery (12 -> 13 -> 14)
  const chrono = runSequence(threeDays, [0, 1, 2]);
  assert.deepEqual(chrono.state.dailyStreak, expected, 'chronological 12->13->14 yields 3/3/14');

  // 2. Delayed middle result (12 -> 14 -> 13)
  const delayed = runSequence(threeDays, [0, 2, 1]);
  assert.deepEqual(delayed.state.dailyStreak, expected, 'delayed middle 12->14->13 yields 3/3/14');

  // 3. Reverse chronological (14 -> 13 -> 12)
  const reversed = runSequence(threeDays, [2, 1, 0]);
  assert.deepEqual(reversed.state.dailyStreak, expected, 'reverse 14->13->12 yields 3/3/14');

  // 4. Both mergeSaves orders: two-day [12, 13] + third-day [14] AND [14] + [12, 13]
  const twoDay = runSequence(threeDays, [0, 1]).state;
  const thirdDay = runSequence(threeDays, [2]).state;
  const mergedAB = mergeSaves(twoDay, thirdDay);
  const mergedBA = mergeSaves(thirdDay, twoDay);
  assert.deepEqual(mergedAB.dailyStreak, expected, 'mergeSaves(twoDay, thirdDay) yields 3/3/14');
  assert.deepEqual(mergedBA.dailyStreak, expected, 'mergeSaves(thirdDay, twoDay) yields 3/3/14');

  // Also merging gap [12, 14] with delayed middle [13] in both orders
  const gapHist = runSequence(threeDays, [0, 2]).state;
  const midOnly = runSequence(threeDays, [1]).state;
  assert.deepEqual(gapHist.dailyStreak, { current: 1, best: 1, lastOfficialDate: '2026-12-14' }, 'real gap leaves current=1');
  assert.deepEqual(mergeSaves(gapHist, midOnly).dailyStreak, expected, 'mergeSaves(gap, mid) heals streak to 3/3/14');
  assert.deepEqual(mergeSaves(midOnly, gapHist).dailyStreak, expected, 'mergeSaves(mid, gap) heals streak to 3/3/14');

  // 5. Repeated handleStorageEvent delivery (idempotent, no duplicate credit)
  const tabA = runSequence(threeDays, [0, 1]);
  const tabB = runSequence(threeDays, [2]);
  const evB = { key: SAVE_STORAGE_KEY, newValue: JSON.stringify(tabB.state) };
  tabA.mgr.handleStorageEvent(evB);
  assert.deepEqual(tabA.mgr.getState().dailyStreak, expected, 'first storage delivery reconciles to 3/3/14');
  tabA.mgr.handleStorageEvent(evB);
  assert.deepEqual(tabA.mgr.getState().dailyStreak, expected, 'repeated storage delivery stays 3/3/14 (idempotent)');

  // 6. Cold reload v1 recovery from a serialized stale-streak save
  const staleSerialized = JSON.parse(JSON.stringify(mergedAB));
  staleSerialized.dailyStreak = { current: 1, best: 2, lastOfficialDate: '2026-12-14' };
  const coldBackend = makeMemoryBackend(staleSerialized);
  const coldMgr = createStorageManager({ backend: coldBackend, eventTarget: null });
  const loaded = coldMgr.load();
  assert.deepEqual(loaded.state.dailyStreak, expected, 'cold reload repairs stale v1 streak from verified buckets');

  // 7. Real gap with inflated cached streak cannot fake 3
  const forgedGap = JSON.parse(JSON.stringify(gapHist));
  forgedGap.dailyStreak = { current: 3, best: 5, lastOfficialDate: '2026-12-14' };
  const sanitizedGap = sanitizeSave(forgedGap);
  assert.equal(sanitizedGap.dailyStreak.current, 1, 'real gap between 12 and 14 forces current=1');
  assert.equal(sanitizedGap.dailyStreak.best, 5, 'greater historical best=5 preserved');
  assert.equal(sanitizedGap.dailyStreak.lastOfficialDate, '2026-12-14');
});

test('W6-P-N02 (qs6p-streak-date-order): preserves historical best & legacy history; excludes duplicates, Practice, unverified claims, reset spentDate & keeps v2 read-only', () => {
  const threeDays = [
    { startDate: '2026-12-12', ruleset: 'quartz', score: 22 },
    { startDate: '2026-12-13', ruleset: 'classic', score: 18 },
    { startDate: '2026-12-14', ruleset: 'quartz', score: 31 },
  ];

  // 1. Greater legitimate historical best preserved across merge & completion
  const twoDay = runSequence(threeDays, [0, 1]).state;
  twoDay.dailyStreak.best = 9;
  const thirdDay = runSequence(threeDays, [2]).state;
  assert.deepEqual(mergeSaves(twoDay, thirdDay).dailyStreak, { current: 3, best: 9, lastOfficialDate: '2026-12-14' });
  assert.deepEqual(mergeSaves(thirdDay, twoDay).dailyStreak, { current: 3, best: 9, lastOfficialDate: '2026-12-14' });

  // 2. Supported legacy v1 single-date history preserved on load and extends cleanly to next day
  const legacyRaw = {
    schemaVersion: 1,
    daily_official: {
      '2026-12-02': { score: 98, rank: 'cathedral_point', words: 24, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1764680000000, specimensFound: 2 },
    },
    daily_classic: {},
    dailyStreak: { current: 3, best: 5, lastOfficialDate: '2026-12-02' },
  };
  const legacyBackend = makeMemoryBackend(legacyRaw);
  const legacyMgr = createStorageManager({ backend: legacyBackend, eventTarget: null, nowEpoch: () => 1764770000000 });
  legacyMgr.load();
  assert.deepEqual(legacyMgr.getState().dailyStreak, { current: 3, best: 5, lastOfficialDate: '2026-12-02' });
  legacyMgr.startDailyCheckpoint({ startDate: '2026-12-03', ruleset: 'classic' });
  legacyMgr.completeDailyRun({ startDate: '2026-12-03', ruleset: 'classic', score: 40 });
  assert.deepEqual(legacyMgr.getState().dailyStreak, { current: 4, best: 5, lastOfficialDate: '2026-12-03' });

  // 3. Duplicate attempts on same date (both Quartz & Classic) & unranked Practice replay give zero extra credit
  const seq = runSequence(threeDays, [0, 1, 2]);
  const dupStart = seq.mgr.startDailyCheckpoint({ startDate: '2026-12-13', ruleset: 'quartz' });
  assert.equal(dupStart.official, false, 'duplicate date start denied official');
  const dupComplete = seq.mgr.completeDailyRun({ startDate: '2026-12-13', ruleset: 'quartz', score: 99 });
  assert.equal(dupComplete.savedAsOfficial, false);
  assert.deepEqual(seq.mgr.getState().dailyStreak, { current: 3, best: 3, lastOfficialDate: '2026-12-14' });

  const pracComplete = seq.mgr.completeDailyRun({ startDate: '2026-12-15', ruleset: 'quartz', score: 50, isPractice: true });
  assert.equal(pracComplete.savedAsOfficial, false);
  assert.deepEqual(seq.mgr.getState().dailyStreak, { current: 3, best: 3, lastOfficialDate: '2026-12-14' });
  assert.equal(seq.mgr.getState().daily_official['2026-12-15'], undefined);

  // Same date manually injected into both buckets deduplicates to 1 date credit
  const dualBucket = sanitizeSave({
    schemaVersion: 1,
    daily_official: { '2026-12-12': { score: 10, completedAtEpochMs: 1000 } },
    daily_classic: { '2026-12-12': { score: 20, completedAtEpochMs: 2000 } },
    dailyStreak: { current: 2, best: 2, lastOfficialDate: '2026-12-12' },
  });
  assert.equal(Object.keys(dualBucket.daily_official).length + Object.keys(dualBucket.daily_classic).length, 1);
  assert.deepEqual(dualBucket.dailyStreak, { current: 1, best: 2, lastOfficialDate: '2026-12-12' });

  // 4. Unverified claims (empty buckets + fake streak, or bare spentDate after resetSave) give 0/0/null
  const unverified = sanitizeSave({
    schemaVersion: 1,
    daily_official: {},
    daily_classic: {},
    spentDate: '2026-12-14',
    dailyStreak: { current: 3, best: 3, lastOfficialDate: '2026-12-14' },
  });
  assert.deepEqual(unverified.dailyStreak, { current: 0, best: 0, lastOfficialDate: null });

  // Reset erases history, keeps spentDate restriction only, and delayed old storage event does NOT restore erased data
  const preResetState = seq.mgr.getState();
  const resetBackend = makeMemoryBackend(preResetState);
  const dec14Noon = new Date(2026, 11, 14, 12, 0, 0, 0).getTime();
  const resetMgr = createStorageManager({ backend: resetBackend, eventTarget: null, nowEpoch: () => dec14Noon });
  resetMgr.load();
  const resetRes = resetMgr.resetSave();
  assert.equal(resetRes.persisted, true);
  assert.equal(resetMgr.getState().spentDate, '2026-12-14');
  assert.deepEqual(resetMgr.getState().dailyStreak, { current: 0, best: 0, lastOfficialDate: null });
  // Stale tab with pre-reset history must not resurrect erased records on reset tab
  const staleTab = createStorageManager({ backend: makeMemoryBackend(preResetState), eventTarget: null, nowEpoch: () => dec14Noon });
  staleTab.load();
  staleTab.handleStorageEvent({ key: SAVE_STORAGE_KEY, newValue: resetBackend.raw() });
  assert.deepEqual(staleTab.getState().dailyStreak, { current: 0, best: 0, lastOfficialDate: null });
  assert.deepEqual(Object.keys(staleTab.getState().daily_official), []);

  // 5. Newer schemaVersion > 1 remains strictly read-only
  const v2Raw = JSON.stringify({
    schemaVersion: 2,
    futureField: 'preserve-me',
    daily_official: preResetState.daily_official,
    dailyStreak: { current: 1, best: 1, lastOfficialDate: '2026-12-14' },
  });
  const v2Backend = makeMemoryBackend(v2Raw);
  const v2Mgr = createStorageManager({ backend: v2Backend, eventTarget: null, nowEpoch: () => dec14Noon });
  const v2Loaded = v2Mgr.load();
  assert.equal(v2Loaded.newerVersionBlocked, true);
  assert.equal(v2Mgr.canPersist(), false);
  assert.equal(v2Backend.raw(), v2Raw, 'v2 save remains byte-identical');
});

test('W6-P-N02 (qs6p-streak-date-order): local calendar transitions with unequal day lengths (DST 23h/25h, leap day, year boundary)', () => {
  // Spring forward (23h day in US), Fall back (25h day in US), Leap day, Non-leap Feb->Mar, Year rollover
  const cases = [
    ['US spring-forward 23h', ['2026-03-07', '2026-03-08', '2026-03-09']],
    ['US fall-back 25h', ['2026-10-31', '2026-11-01', '2026-11-02']],
    ['Leap year Feb 28-29-Mar 1', ['2028-02-28', '2028-02-29', '2028-03-01']],
    ['Non-leap Feb 27-28-Mar 1', ['2026-02-27', '2026-02-28', '2026-03-01']],
    ['Year rollover Dec 30-31-Jan 1', ['2026-12-30', '2026-12-31', '2027-01-01']],
  ];
  for (const [label, dates] of cases) {
    assert.equal(addLocalCalendarDays(dates[0], 1), dates[1], `${label}: step 0->1`);
    assert.equal(addLocalCalendarDays(dates[1], 1), dates[2], `${label}: step 1->2`);
    const spec = [
      { startDate: dates[0], ruleset: 'quartz', score: 15 },
      { startDate: dates[1], ruleset: 'classic', score: 16 },
      { startDate: dates[2], ruleset: 'quartz', score: 17 },
    ];
    const delayed = runSequence(spec, [0, 2, 1]).state;
    assert.deepEqual(delayed.dailyStreak, { current: 3, best: 3, lastOfficialDate: dates[2] }, `${label}: delayed middle reconciles to 3`);
    const merged = mergeSaves(runSequence(spec, [0, 1]).state, runSequence(spec, [2]).state);
    assert.deepEqual(merged.dailyStreak, { current: 3, best: 3, lastOfficialDate: dates[2] }, `${label}: merge reconciles to 3`);
  }
});

test('W6-P-N02 (qs6p-streak-date-order): controller Field Record & Assay result streaks reflect reconciled 3-day streak after delayed merge & cold reload', async () => {
  const dict = await getDict();
  const dec14Noon = new Date(2026, 11, 14, 12, 0, 0, 0).getTime();

  // Prepare history with Dec 12 Quartz already done, finish Dec 14 Quartz live (gap -> streak 1),
  // then deliver delayed Dec 13 Classic via storage event -> Assay result & Field Record reconcile to 3!
  const dec12State = runSequence([{ startDate: '2026-12-12', ruleset: 'quartz', score: 20 }], [0], dec14Noon - 172800000).state;
  const backend = makeMemoryBackend(dec12State);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: dec14Noon });
  const env = makeFakeDom();

  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, seed: 42,
  });
  try {
    ctrl.hooks.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
    ctrl.hooks.act('finishRound', { immediateAssay: true, skipAutoCommit: true });
    assert.equal(ctrl.storage.getState().dailyStreak.current, 1, 'With Dec 13 missing, streak starts at 1');
    assert.match(env.byId.get('assay-best-note').textContent, /Streak: 1 day/);

    // Delayed Dec 13 Classic arrives from another tab -> merges & reconciles to 3!
    const dec13State = runSequence([{ startDate: '2026-12-13', ruleset: 'classic', score: 18 }], [0], dec14Noon - 86400000).state;
    const mergedFromTab = mergeSaves(ctrl.storage.getState(), dec13State);
    backend.writeJson(mergedFromTab);
    env.win.dispatchEvent({ type: 'storage', key: SAVE_STORAGE_KEY, newValue: JSON.stringify(dec13State) });

    assert.deepEqual(ctrl.storage.getState().dailyStreak, { current: 3, best: 3, lastOfficialDate: '2026-12-14' });
    assert.match(env.byId.get('assay-best-note').textContent, /Streak: 3 days/, 'Assay result note updates to reconciled 3-day streak');
    const summaryText = formatDailyShareText({
      dateStr: '2026-12-14', ruleset: 'quartz', isPractice: false, score: 0,
      rankLabel: 'Prospector', wordCount: 0, veinWordCount: 0, bridgeWordCount: 0, specimenCount: 0,
      dailyStreak: ctrl.storage.getState().dailyStreak.current,
    });
    assert.ok(summaryText.includes('Daily Streak: 3 days'), 'Daily summary text carries reconciled 3-day streak');
    const fr = buildFieldRecordModel(ctrl.storage.getState());
    assert.equal(fr.currentDailyStreak, 3);
    assert.equal(fr.bestDailyStreak, 3);
  } finally {
    ctrl.destroy();
  }
});

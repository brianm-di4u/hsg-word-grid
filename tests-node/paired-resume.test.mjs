// W2-B04 (W2-P-N03) Paired Resumable Trays & Delayed-Event Revalidation Node Suite.
// Covers qs-two-resumable-trays: separate nonofficial checkpoint exposure across timestamp
// orderings (reversed, tie, newer), Rival & Study (including 0 Glints) paired with official
// Daily, single-checkpoint preservation, and Title identity revalidation on delayed cross-tab
// writes without silently switching destinations.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createStorageManager, SAVE_STORAGE_KEY } from '../src/js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const FIXTURE_4X4 = Object.freeze({
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  seed: 404,
});
const DEC12 = '2026-12-12';
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

function makeMemoryBackend() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    readJson() {
      const raw = map.get(SAVE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    },
    writeJson(obj) { map.set(SAVE_STORAGE_KEY, JSON.stringify(obj)); },
  };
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
    'btn-assay-toggle', 'btn-assay-title', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily',
    'btn-share-score', 'btn-high-scores', 'link-high-scores', 'desktop-ledger-list', 'desktop-ledger-count',
  ];
  for (const id of ids) mkEl(id.startsWith('btn-') ? 'button' : 'div', id);
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', href: 'http://localhost/index.html', search: '?quality=25d' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  };
  return { doc, win, byId };
}

test('W2-P-N03: storage exposes eligible nonofficial checkpoint separately across reversed, tied, Rival & Study timestamps', () => {
  const backend = makeMemoryBackend();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
  const mgr = createStorageManager({ backend, nowEpoch: () => clk.epochNow() });
  mgr.load();
  assert.equal(typeof mgr.getResumableActiveRun, 'function', 'storage exposes getResumableActiveRun()');
  assert.equal(typeof mgr.refreshFromDisk, 'function', 'storage exposes refreshFromDisk()');

  const baseActive = {
    mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180, boardSeed: 404,
    faces: [...FIXTURE_4X4.faces], veinIndices: [...FIXTURE_4X4.veinIndices], rotation: 1,
    claimedPaths: [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }], foundWords: ['QUARTZ'],
    remainingMs: 162000, elapsedMs: 18000, paused: true,
  };

  // Start Solo at T0, then start & pause official Daily at T0 + 5000 (Daily NEWER than Solo)
  const soloRes = mgr.saveActiveRun({ ...baseActive, lastSavedEpochMs: DEC12_NOON }, { nowEpochMs: DEC12_NOON });
  assert.equal(soloRes.persisted, true);
  const dailyStart = mgr.startDailyCheckpoint({
    startDate: DEC12, ruleset: 'classic', boardSeed: 'daily-2026-12-12', durationMs: 180000,
    nowEpochMs: DEC12_NOON + 5000,
  });
  assert.equal(dailyStart.official, true);
  mgr.flushDailyCheckpoint({ remainingMs: 171000, paused: true, nowEpochMs: DEC12_NOON + 5000 });

  for (const [label, soloTs, dailyTs, mode, extra] of [
    ['daily-newer', DEC12_NOON, DEC12_NOON + 5000, 'solo', {}],
    ['solo-newer', DEC12_NOON + 9000, DEC12_NOON + 5000, 'solo', {}],
    ['timestamp-tie', DEC12_NOON + 5000, DEC12_NOON + 5000, 'solo', {}],
    ['rival-paired', DEC12_NOON, DEC12_NOON + 5000, 'rival', { rivalId: 'boone' }],
    ['study-zero-glints', DEC12_NOON, DEC12_NOON + 5000, 'relaxed', { remainingMs: null, glintsLeft: 0 }],
  ]) {
    const raw = backend.readJson();
    raw.activeRun = { ...raw.activeRun, mode, ...extra, lastSavedEpochMs: soloTs };
    raw.dailyInProgress.lastSavedEpochMs = dailyTs;
    backend.writeJson(raw);
    mgr.load();

    const nonOfficial = mgr.getResumableActiveRun(DEC12);
    const res = mgr.getResumableRun(DEC12, DEC12_NOON + 10000);
    const daily = mgr.getDailyStatus(DEC12);
    assert.ok(nonOfficial, `${label}: getResumableActiveRun returns active_run`);
    assert.equal(nonOfficial.kind, 'active_run', `${label}: nonofficial kind is active_run`);
    assert.equal(nonOfficial.mode, mode, `${label}: nonofficial preserves mode`);
    assert.equal(res.kind, 'active_run', `${label}: getResumableRun keeps Continue on nonofficial tray`);
    assert.equal(daily.inProgress, true, `${label}: Daily checkpoint stays independently reachable`);
    assert.equal(daily.checkpoint.ruleset, 'classic', `${label}: Daily retains locked classic rule`);
    if (mode === 'relaxed') assert.equal(nonOfficial.activeRun.glintsLeft, 0, 'Study preserves 0 Glints');
  }

  // Single-checkpoint preservation: when ONLY Daily exists, Continue still resolves to daily_official
  const rawOnlyDaily = backend.readJson();
  rawOnlyDaily.activeRun = null;
  backend.writeJson(rawOnlyDaily);
  mgr.load();
  assert.equal(mgr.getResumableActiveRun(DEC12), null, 'No active_run when only Daily exists');
  const onlyDaily = mgr.getResumableRun(DEC12, DEC12_NOON + 10000);
  assert.equal(onlyDaily.kind, 'daily_official', 'Single-checkpoint Daily still exposed for Continue');
  assert.ok(onlyDaily.owner, 'daily_official candidate exposes checkpoint owner identity');
});

test('W2-P-N03: Title binds Continue and Resume Daily to distinct identities and revalidates BOTH on delayed storage events', async () => {
  const dict = await getDict();
  const backend = makeMemoryBackend();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
  const env = makeFakeDom();

  const makeCtrl = () => createGameController({
    document: env.doc, window: env.win, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, seed: 404,
  });

  // 1. Seed Solo QUARTZ (19 pts) + paused official Classic Daily (Daily newer than Solo)
  let ctrl = makeCtrl();
  try {
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    assert.equal(ctrl.getState().score, 19);
    ctrl.hooks.act('setTimeRemaining', 164000);
    ctrl.hooks.act('pause');
    env.byId.get('btn-pause-save-exit').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');

    clk.advance(3000);
    ctrl.hooks.act('startDaily', { ruleset: 'classic', openSluice: true, skipVeil: true });
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.getState().ruleset, 'classic');
    ctrl.hooks.act('setTimeRemaining', 171000);
    ctrl.hooks.act('pause');
    env.byId.get('btn-pause-daily-save').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');
  } finally {
    ctrl.destroy();
  }

  // 2. Reload fresh controller: verify BOTH Continue (Solo) and Resume Daily (Daily) are visible & distinct
  ctrl = makeCtrl();
  try {
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');
    assert.equal(env.byId.get('btn-continue-game').hidden, false);
    assert.match(env.byId.get('continue-cta-meta').textContent, /4×4 Solo/, 'Continue shows Solo, not Daily');
    assert.match(env.byId.get('daily-cta-main').textContent, /Resume Daily — 2:51/, 'Daily button shows Resume Daily');

    // Launch Order A: Continue opens Solo QUARTZ (19 pts) directly without disturbing Daily
    env.byId.get('btn-continue-game').click();
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.getState().mode, 'solo');
    assert.equal(ctrl.getState().score, 19);
    assert.deepEqual(ctrl.getState().claimedPaths[0].path, [0, 1, 2, 3, 6]);
    ctrl.hooks.act('pause');
    env.byId.get('btn-pause-save-exit').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');

    // Launch Order B: Resume Daily opens S06 under cover with locked date & Classic rule
    env.byId.get('btn-daily-dig').click();
    assert.equal(ctrl.getState().screen, 'S06_PRE_START_VEILED');
    assert.equal(ctrl.getState().mode, 'daily');
    assert.equal(ctrl.getState().ruleset, 'classic');
    assert.equal(ctrl.getState().veiled, true);
    env.byId.get('btn-s06-back').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');

    // 3. Delayed cross-tab event: another tab completes Daily on disk WITHOUT notifying this tab!
    const snapshotBeforeDailyDone = backend.readJson();
    const afterDailyDone = JSON.parse(JSON.stringify(snapshotBeforeDailyDone));
    afterDailyDone.dailyInProgress = null;
    afterDailyDone.daily_classic[DEC12] = {
      receipt: 'other-tab-receipt', score: 25, rank: 'pebble', words: 3, gridSize: 4,
      durationSec: 180, ruleset: 'classic', completedAtEpochMs: DEC12_NOON + 15000, specimensFound: 0,
    };
    afterDailyDone.dailyStreak = { current: 1, best: 1, lastOfficialDate: DEC12 };
    backend.writeJson(afterDailyDone);

    // Clicking stale Resume Daily MUST refresh Title label without opening stale S06 or silently switching to Practice!
    env.byId.get('btn-daily-dig').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH', 'Stale Resume Daily stays on Title instead of opening stale checkpoint');
    assert.match(env.byId.get('daily-cta-main').textContent, /Daily Complete · Practice/, 'Stale Resume Daily label refreshed');
    assert.match(env.byId.get('continue-cta-meta').textContent, /4×4 Solo/, 'Solo Continue label stays intact');

    // Meanwhile Solo is still untouched -> Continue still resumes Solo cleanly!
    env.byId.get('btn-continue-game').click();
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'Solo Continue still works after Daily changed elsewhere');
    assert.equal(ctrl.getState().score, 19);
    ctrl.hooks.act('pause');
    env.byId.get('btn-pause-save-exit').click();

    // 4. Restore BOTH checkpoints, reload fresh controller, then another tab clears Solo WITHOUT notifying this tab!
    backend.writeJson(snapshotBeforeDailyDone);
    ctrl.destroy();
    ctrl = makeCtrl();
    assert.match(env.byId.get('continue-cta-meta').textContent, /4×4 Solo/);
    assert.match(env.byId.get('daily-cta-main').textContent, /Resume Daily/);

    const withoutSolo = JSON.parse(JSON.stringify(snapshotBeforeDailyDone));
    withoutSolo.activeRun = null;
    backend.writeJson(withoutSolo);

    // Clicking stale Solo Continue refreshes label to Daily without silently switching destination into S06!
    env.byId.get('btn-continue-game').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH', 'Stale Solo Continue refreshes label instead of switching to Daily');
    assert.match(env.byId.get('continue-cta-meta').textContent, /Daily Dig/, 'Continue now reflects remaining Daily checkpoint');

    // 5. Single-checkpoint Daily on Continue: another tab completes Daily WITHOUT notifying -> Continue refreshes & hides!
    const completedAll = JSON.parse(JSON.stringify(afterDailyDone));
    completedAll.activeRun = null;
    backend.writeJson(completedAll);
    env.byId.get('btn-continue-game').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH', 'Stale single-checkpoint Daily Continue refreshes instead of opening S06');
    assert.equal(env.byId.get('btn-continue-game').hidden, true, 'Continue hides once Daily is completed elsewhere');
    assert.match(env.byId.get('daily-cta-main').textContent, /Daily Complete · Practice/);

    // 6. Delayed v2 schema upgrade on disk: clicking Daily refreshes OD1 notice and leaves v2 save byte-identical!
    const v2Raw = JSON.stringify({ schemaVersion: 2, futureField: 'keep-me' });
    backend.setItem(SAVE_STORAGE_KEY, v2Raw);
    env.byId.get('btn-daily-dig').click();
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH', 'Delayed v2 upgrade refreshes Title first');
    assert.equal(ctrl.getState().newerVersionBlocked, true, 'Detects newer schema v2');
    assert.equal(backend.getItem(SAVE_STORAGE_KEY), v2Raw, 'v2 save remains byte-identical');
  } finally {
    ctrl.destroy();
  }
});

// W1-B11 (W6-S2-01) Midnight Daily Practice Replay & Stale Checkpoint Guard Node Suite.
// Covers w6s2-midnight-replay & CD-WF6-15:
// 1. resolveDailyCheckpointOnLoad only flags strictly older (< today) checkpoints; newer (> today) stay untouched.
// 2. completeDailyRun({ stale }) rejects any checkpoint not strictly older than current local date or owned by active run.
// 3. Two virtual controllers on one shared memory save: A finishes Dec 12 (Quartz / Classic) at 23:59:54,
//    after midnight B pauses Dec 13 (Classic / Quartz) at 180000 ms, with immediate & delayed storage events.
//    A's replay button carries the tray date, launches Dec 12 Practice unconditionally unranked, leaves Dec 13
//    checkpoint & streak=1 untouched, and reloaded B resumes Dec 13 with exact time/claims/tray and finishes to streak=2.
// 4. Legitimate continuation over midnight preserves ownership and settles Dec 12 officially after 00:00.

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

const DEC12 = '2026-12-12';
const DEC13 = '2026-12-13';
const DEC12_LATE_MS = new Date(2026, 11, 12, 23, 59, 54, 0).getTime();
const DEC13_EARLY_MS = new Date(2026, 11, 13, 0, 0, 4, 0).getTime();

function makeMemoryStorage() {
  const map = new Map();
  return {
    raw(k = SAVE_STORAGE_KEY) { return map.has(k) ? map.get(k) : null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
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
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
  };
  return { width: w, height: h, style: {}, getContext: () => ctx };
}

function makeMockDom() {
  const nodes = new Map();
  const docListeners = new Map();
  let activeEl = null;

  function makeNode(tag, id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      id,
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [],
      parentNode: null,
      textContent: '',
      value: '',
      disabled: false,
      inert: false,
      isConnected: true,
      scrollTop: 0,
      clientWidth: 360,
      clientHeight: 360,
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { this.id = String(v); nodes.set(this.id, this); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) { if (ch) { ch.parentNode = node; node.children.push(ch); } return ch; },
      removeChild(ch) { const i = node.children.indexOf(ch); if (i >= 0) { node.children.splice(i, 1); ch.parentNode = null; } return ch; },
      replaceChildren(...chs) { node.children = []; for (const ch of chs) node.appendChild(ch); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
      click() { node.focus(); node.dispatchEvent({ type: 'click', target: node, detail: 1, preventDefault() {}, stopImmediatePropagation() {} }); },
      focus() { activeEl = node; },
      blur() { if (activeEl === node) activeEl = null; },
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      closest(sel) {
        const parts = sel.split(',');
        let cur = node;
        while (cur) {
          for (const p of parts) {
            const s = p.trim();
            if (s === '[hidden]' && cur.hasAttribute('hidden')) return cur;
            if (s === '[inert]' && (cur.inert || cur.hasAttribute('inert'))) return cur;
            if (s === '[aria-hidden="true"]' && cur.getAttribute('aria-hidden') === 'true') return cur;
          }
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel.includes('button') && ch.tagName === 'BUTTON') out.push(ch);
            else if (sel.includes('[role="radio"]') && ch.getAttribute('role') === 'radio') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 360, right: 360, bottom: 360 }),
    };
    if (id) nodes.set(id, node);
    return node;
  }

  const doc = {
    documentElement: makeNode('html', 'html'),
    body: makeNode('body', 'body'),
    hidden: false,
    get activeElement() { return activeEl; },
    getElementById(id) { return nodes.get(id) || null; },
    createElement(tag) { return makeNode(tag); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t) }; },
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 's06-classic-row',
    'btn-s06-classic', 'btn-s06-latch', 'btn-s06-latch-label', 'btn-s06-back',
    'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label',
    'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-wordcheck', 'btn-pause-wordcheck-label', 'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge',
    'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'assay-od1-pill', 'assay-od1-footer', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label',
    'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title',
    'btn-copy-daily', 'btn-share-score', 'share-score-value', 'assay-word-list', 'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label',
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-score-val', 'hud-words-badge', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
  ]) {
    makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  }
  doc.getElementById('practice-mark').setAttribute('hidden', '');
  doc.getElementById('pause-inline-confirm').setAttribute('hidden', '');
  doc.getElementById('btn-share-score').setAttribute('hidden', '');
  return doc;
}

function makeMockWin(clk) {
  const listeners = new Map();
  return {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/', search: '' },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
}

function makeController(dict, backend, epochMs) {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: epochMs });
  const doc = makeMockDom();
  const win = makeMockWin(clk);
  const canvas = makeMockCanvas(336, 336);
  const ctrl = createGameController({
    document: doc,
    window: win,
    canvas,
    createCanvas: (w, h) => makeMockCanvas(w, h),
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: backend,
    rendererType: 'canvas2d',
    syncBoot: true,
    deferRenderer: false,
  });
  return { ctrl, doc, win, clk };
}

function advanceMs(ctrl, totalMs) {
  let left = totalMs;
  while (left > 0) {
    const dt = Math.min(200, left);
    ctrl.hooks.step(dt);
    left -= dt;
  }
}

test('W6-S2-01 (storage CD-WF6-15): resolveDailyCheckpointOnLoad and stale completeDailyRun only resolve strictly older checkpoints', () => {
  const backend = makeMemoryStorage();
  let curEpoch = DEC13_EARLY_MS;
  const tabB = createStorageManager({ backend, interactive: true, nowEpoch: () => curEpoch, eventTarget: null });
  tabB.load();
  const started = tabB.startDailyCheckpoint({
    startDate: DEC13,
    ruleset: 'classic',
    boardSeed: `hsg-word-grid:daily:${DEC13}:v1`,
    durationMs: 180000,
    nowEpochMs: DEC13_EARLY_MS,
  });
  assert.equal(started.official, true);
  const pausedCp = tabB.flushDailyCheckpoint({ remainingMs: 180000, paused: true, nowEpochMs: DEC13_EARLY_MS }).checkpoint;

  // A separate reader on Dec 12 checking resolveDailyCheckpointOnLoad('2026-12-12') MUST NOT flag Dec 13 as stale!
  const tabA = createStorageManager({ backend, interactive: true, nowEpoch: () => DEC12_LATE_MS, eventTarget: null });
  tabA.load();
  const resOlderRef = tabA.resolveDailyCheckpointOnLoad(DEC12, DEC12_LATE_MS);
  assert.notEqual(resOlderRef.action, 'finalize_stale', 'Newer Dec 13 checkpoint must NEVER be flagged finalize_stale against Dec 12');
  assert.equal(resOlderRef.action, 'none');

  // Even direct completeDailyRun({ stale }) MUST reject finalizing Dec 13 while local date is Dec 12 or Dec 13!
  const badStaleDec12 = tabA.completeDailyRun({
    stale: pausedCp,
    startDate: DEC13,
    ruleset: 'classic',
    score: 0,
    nowEpochMs: DEC12_LATE_MS,
  });
  assert.equal(badStaleDec12.savedAsOfficial, false, 'Cannot stale-finalize Dec 13 on Dec 12');
  assert.equal(JSON.parse(backend.raw()).dailyInProgress?.startDate, DEC13, 'Dec 13 checkpoint remains intact');

  const tabSameDay = createStorageManager({ backend, interactive: true, nowEpoch: () => DEC13_EARLY_MS, eventTarget: null });
  tabSameDay.load();
  const badStaleDec13 = tabSameDay.completeDailyRun({
    stale: pausedCp,
    startDate: DEC13,
    ruleset: 'classic',
    score: 0,
    nowEpochMs: DEC13_EARLY_MS,
  });
  assert.equal(badStaleDec13.savedAsOfficial, false, 'Cannot stale-finalize Dec 13 on Dec 13 itself');
  assert.equal(JSON.parse(backend.raw()).dailyInProgress?.startDate, DEC13, 'Dec 13 checkpoint remains intact on Dec 13');

  // On Dec 14, an unowned Dec 13 checkpoint IS strictly older and can be finalized as stale,
  // whereas tabB (which still actively owns Dec 13) cannot accidentally stale-finalize its own live attempt.
  const DEC14 = '2026-12-14';
  const DEC14_MS = new Date(2026, 11, 14, 0, 1, 0, 0).getTime();
  curEpoch = DEC14_MS;
  const selfStale = tabB.completeDailyRun({
    stale: pausedCp,
    startDate: DEC13,
    ruleset: 'classic',
    score: 0,
    nowEpochMs: DEC14_MS,
  });
  assert.equal(selfStale.savedAsOfficial, false, 'Live owner must not stale-finalize its own active checkpoint');
  assert.equal(JSON.parse(backend.raw()).dailyInProgress?.startDate, DEC13);

  const tabNextDay = createStorageManager({ backend, interactive: true, nowEpoch: () => DEC14_MS, eventTarget: null });
  tabNextDay.load();
  const staleCheck = tabNextDay.resolveDailyCheckpointOnLoad(DEC14, DEC14_MS);
  assert.equal(staleCheck.action, 'finalize_stale');
  const validStale = tabNextDay.completeDailyRun({
    stale: staleCheck.checkpoint,
    startDate: DEC13,
    ruleset: 'classic',
    score: 0,
    nowEpochMs: DEC14_MS,
  });
  assert.equal(validStale.savedAsOfficial, true, 'Strictly older Dec 13 checkpoint finalizes cleanly on Dec 14');
});

test('W6-S2-01 (w6s2-midnight-replay): replaying Dec 12 Practice never spends Dec 13 paused checkpoint across both rules and delayed events', async () => {
  const dict = await getDict();

  for (const [ruleA, ruleB] of [['quartz', 'classic'], ['classic', 'quartz']]) {
    for (const deliverMode of ['immediate', 'delayed']) {
      const backend = makeMemoryStorage();
      const a = makeController(dict, backend, DEC12_LATE_MS);
      const b = makeController(dict, backend, DEC13_EARLY_MS);
      const events = [];
      const origAAnn = a.doc.getElementById('sr-live-polite');

      try {
        // 1. A finishes Dec 12 Official (ruleA) at 23:59:54 local
        a.ctrl.hooks.act('startDaily', { ruleset: ruleA, openSluice: true, skipVeil: true });
        assert.equal(a.ctrl.hooks.getState().dailyDate, DEC12);
        assert.equal(a.ctrl.hooks.getState().isPracticeDaily, false);
        a.ctrl.hooks.act('finishRound', { immediateAssay: true });
        advanceMs(a.ctrl, 400);
        assert.equal(a.doc.getElementById('btn-assay-replay-label').textContent, `Practice ${DEC12} Tray`,
          `Assay replay label must name tray date (${ruleA}/${deliverMode})`);
        assert.equal(JSON.parse(backend.raw()).dailyStreak.current, 1);

        // Advance A's virtual clock past midnight to Dec 13 00:00:04 while A sits on Dec 12 Assay
        advanceMs(a.ctrl, 10000);

        // 2. After midnight, B opens Dec 13 Official (ruleB), stays at 180000 ms, pauses
        b.ctrl.hooks.act('startDaily', { ruleset: ruleB, openSluice: true, skipVeil: true });
        assert.equal(b.ctrl.hooks.getState().dailyDate, DEC13);
        assert.equal(b.ctrl.hooks.getState().isPracticeDaily, false);
        const bFacesBefore = [...b.ctrl.hooks.getState().faces];
        b.ctrl.hooks.act('pause');
        const beforeRaw = backend.raw();
        const beforeSave = JSON.parse(beforeRaw);
        assert.equal(beforeSave.dailyInProgress?.startDate, DEC13);
        assert.equal(beforeSave.dailyInProgress?.ruleset, ruleB);
        assert.equal(beforeSave.dailyInProgress?.remainingMs, 180000);
        assert.equal(beforeSave.dailyInProgress?.paused, true);
        assert.equal(beforeSave.daily_official[DEC13], undefined);
        assert.equal(beforeSave.daily_classic[DEC13], undefined);
        assert.equal(beforeSave.dailyStreak.current, 1);

        // 3. Deliver B's storage event to A (immediately, or delay until after replay)
        if (deliverMode === 'immediate') {
          a.win.dispatchEvent({ type: 'storage', key: SAVE_STORAGE_KEY, newValue: beforeRaw });
          events.push('delivered_before_replay');
        }

        // 4. Click A's Practice replay button!
        a.doc.getElementById('btn-assay-replay').click();
        advanceMs(a.ctrl, 1600);
        const aPlay = a.ctrl.hooks.getState();
        assert.equal(aPlay.screen, 'S07_ACTIVE_PLAY');
        assert.equal(aPlay.dailyDate, DEC12, 'A must replay Dec 12 tray');
        assert.equal(aPlay.ruleset, ruleA, 'A must keep Dec 12 ruleset');
        assert.equal(aPlay.isPracticeDaily, true, 'A replay must be unconditionally Practice (Unranked)');
        assert.equal(a.doc.getElementById('practice-mark').hidden, false, 'Practice badge visible during replay');
        assert.doesNotMatch(origAAnn.textContent, /Yesterday’s unfinished Daily Dig was finalized/i, 'No stale finalization emitted');

        // Verify raw save immediately after A starts Practice replay
        const duringSave = JSON.parse(backend.raw());
        assert.equal(duringSave.daily_official[DEC13], undefined, 'No Dec 13 official Quartz result during A Practice');
        assert.equal(duringSave.daily_classic[DEC13], undefined, 'No Dec 13 official Classic result during A Practice');
        assert.equal(duringSave.dailyStreak.current, 1, 'Streak remains 1 during A Practice');
        assert.deepEqual(duringSave.dailyInProgress, beforeSave.dailyInProgress, 'B Dec 13 checkpoint untouched during A Practice');

        // 5. Finish A's Dec 12 Practice
        a.ctrl.hooks.act('finishRound', { immediateAssay: true });
        advanceMs(a.ctrl, 400);
        assert.equal(a.ctrl.hooks.getState().isPracticeDaily, true);
        assert.match(a.doc.getElementById('assay-mode-badge').textContent, new RegExp(`${DEC12}.*Practice`));
        assert.equal(a.doc.getElementById('btn-assay-replay-label').textContent, `Practice ${DEC12} Tray`);
        assert.equal(a.doc.getElementById('btn-share-score').hasAttribute('hidden'), true, 'Practice replay hides Share Score');

        // Also verify calling startDaily with historical dateStr does NOT finalize Dec 13
        a.ctrl.hooks.act('startDaily', { dateStr: DEC12, ruleset: ruleA, openSluice: true, skipVeil: true });
        a.ctrl.hooks.act('finishRound', { immediateAssay: true });

        if (deliverMode === 'delayed') {
          a.win.dispatchEvent({ type: 'storage', key: SAVE_STORAGE_KEY, newValue: backend.raw() });
          events.push('delivered_after_practice');
        }

        const afterPracticeSave = JSON.parse(backend.raw());
        assert.equal(afterPracticeSave.daily_official[DEC13], undefined, 'No Dec 13 Quartz result after A Practice');
        assert.equal(afterPracticeSave.daily_classic[DEC13], undefined, 'No Dec 13 Classic result after A Practice');
        assert.equal(afterPracticeSave.dailyStreak.current, 1, 'Streak stays 1 after A Practice');
        assert.deepEqual(afterPracticeSave.dailyInProgress, beforeSave.dailyInProgress, 'B Dec 13 checkpoint still byte-exact');

        // 6. Reload B on Dec 13 and resume -> exact remaining time (180000 ms), ruleset, tray, then finish -> streak = 2!
        b.ctrl.destroy();
        const bReload = makeController(dict, backend, DEC13_EARLY_MS + 15000);
        try {
          bReload.ctrl.hooks.act('startDaily', { ruleset: ruleA }); // even requesting opposite rule locks to saved ruleB
          assert.equal(bReload.ctrl.hooks.getState().screen, 'S06_PRE_START_VEILED');
          bReload.ctrl.hooks.act('openSluice', { skipVeil: true });
          const bResumed = bReload.ctrl.hooks.getState();
          assert.equal(bResumed.screen, 'S07_ACTIVE_PLAY');
          assert.equal(bResumed.dailyDate, DEC13);
          assert.equal(bResumed.ruleset, ruleB, 'Reloaded B resumes exact saved ruleset');
          assert.equal(bResumed.isPracticeDaily, false, 'Reloaded B resumes official Dec 13');
          assert.equal(bResumed.remainingMs, 180000, 'Reloaded B resumes exact 180000 ms remaining time');
          assert.deepEqual(bResumed.faces, bFacesBefore, 'Reloaded B resumes exact Dec 13 tray');

          bReload.ctrl.hooks.act('finishRound', { immediateAssay: true });
          const finalSave = JSON.parse(backend.raw());
          const bucketB = ruleB === 'classic' ? 'daily_classic' : 'daily_official';
          assert.ok(finalSave[bucketB][DEC13], `Dec 13 official saved in ${bucketB} once B really finishes`);
          assert.equal(finalSave.dailyInProgress, null, 'Dec 13 checkpoint retired after B finishes');
          assert.equal(finalSave.dailyStreak.current, 2, 'Streak advances to 2 only when B finishes Dec 13');
        } finally {
          bReload.ctrl.destroy();
        }
      } finally {
        a.ctrl.destroy();
        b.ctrl.destroy();
      }
      assert.ok(events.length === 1);
    }
  }
});

test('W6-S2-01 (midnight continuation): active Dec 12 Daily started at 23:59:54 continues across midnight and settles officially', async () => {
  const dict = await getDict();
  const backend = makeMemoryStorage();
  const a = makeController(dict, backend, DEC12_LATE_MS);
  try {
    a.ctrl.hooks.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
    assert.equal(a.ctrl.hooks.getState().dailyDate, DEC12);
    assert.equal(a.ctrl.hooks.getState().isPracticeDaily, false);

    // Cross midnight into Dec 13 while playing, pause, resume, and finish
    advanceMs(a.ctrl, 12000); // now 00:00:06 Dec 13 local
    a.ctrl.hooks.act('pause');
    advanceMs(a.ctrl, 5000);
    a.ctrl.hooks.act('resume');
    a.ctrl.hooks.act('finishRound', { immediateAssay: true });

    const saved = JSON.parse(backend.raw());
    assert.ok(saved.daily_official[DEC12], 'Dec 12 run settled officially after midnight continuation');
    assert.equal(saved.daily_official[DEC13], undefined, 'Dec 13 shot remains unspent');
    assert.equal(saved.dailyInProgress, null, 'Dec 12 checkpoint cleared on settlement');
    assert.equal(saved.dailyStreak.current, 1);
    assert.equal(saved.dailyStreak.lastOfficialDate, DEC12);
    assert.equal(a.doc.getElementById('btn-assay-replay-label').textContent, `Practice ${DEC12} Tray`);
  } finally {
    a.ctrl.destroy();
  }
});

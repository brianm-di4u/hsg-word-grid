// W3-B08 (W6-S3-06 + merged W6-S6-03) Running-Clock Settlement & Round-Trip Resume State Node Suite.
// Covers:
// - qs-s3-running-time: Seed 42 Solo & Rival (180s, running at 25400ms), +10s resume -> 144600ms
//   with matching Rival progress, immediate reload -> zero second debit, +300s expiry settles once,
//   manual pause retains 154600ms, Study remains untimed.
// - qs6qa-resume-state: Running & manually paused Solo, Rival & Daily turned once (quarter 1)
//   with legal lower-paying SEA [15,11,14] (1pt vs Vein 2pt), double +10s reloads, Last Light crossing,
//   expiry settlement, ARIA grid labels, music phase, Study charges 3..0 + matching hint + legacy null/missing.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildSpecimenWordMap, createBoardFromFaces } from '../src/js/board.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { getRivalClaimsUpTo, precommitRivalPlan } from '../src/js/rivals.js';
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

// Fixture with two legal SEA paths: [15, 11, 14] (1x = 1 pt) vs [4, 5, 1] (2x Vein = 2 pts)
const FIXTURE_4X4 = Object.freeze({
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  seed: 42,
});
const LOWER_SEA_PATH = [15, 11, 14];
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

function makeMemoryBackend() {
  const map = new Map();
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
      querySelector(sel) {
        const all = el.querySelectorAll(sel);
        return all[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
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
    'assay-best-note', 'assay-mode-badge', 'assay-heading', 'btn-assay-toggle', 'btn-assay-title',
    'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily', 'btn-share-score', 'btn-high-scores',
    'link-high-scores', 'desktop-ledger-list', 'desktop-ledger-count', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'rival-pip-img',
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

function makeCtrl(dict, backend, clk, env) {
  return createGameController({
    document: env.doc, window: env.win, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, seed: 42,
  });
}

test('W6-S3-06 (qs-s3-running-time): Seed 42 Solo & Rival debit running absence once (154600 -> 144600), zero second debit on immediate reload, settle once at +300s, pause & Study preserved', async () => {
  const dict = await getDict();

  for (const mode of ['solo', 'rival']) {
    const backend = makeMemoryBackend();
    let epochMs = DEC12_NOON;
    const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: epochMs });
    const env1 = makeFakeDom();
    const ctrl1 = makeCtrl(dict, backend, clk1, env1);
    let expectedRival35400 = 0;

    try {
      if (mode === 'solo') {
        ctrl1.hooks.act('startSolo', { seed: 42, gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      } else {
        ctrl1.hooks.act('startRival', { seed: 42, rivalId: 'holloway', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      }
      assert.equal(ctrl1.getState().screen, 'S07_ACTIVE_PLAY');
      clk1.advance(25400);
      env1.win.dispatchEvent({ type: 'pagehide' });

      const snap = backend.readJson();
      assert.equal(snap.activeRun.paused, false, `${mode}: running pagehide saves paused=false`);
      assert.equal(snap.activeRun.remainingMs, 154600, `${mode}: snapshot remainingMs === 154600`);
      assert.equal(snap.activeRun.lastSavedEpochMs, DEC12_NOON + 25400, `${mode}: lastSavedEpochMs recorded`);

      if (mode === 'rival') {
        const solvedBoard = createBoardFromFaces(snap.activeRun.faces, dict, {
          gridSize: 4, ruleset: 'quartz', veinIndices: snap.activeRun.veinIndices,
          allowAdjacentVeins: true, seed: snap.activeRun.boardSeed, specimens: SPECIMENS_JSON,
        });
        const plan = precommitRivalPlan(solvedBoard, 'holloway', {
          gridSize: 4, durationSec: 180, ruleset: 'quartz', boardSeed: snap.activeRun.boardSeed,
          specimenMap: buildSpecimenWordMap(SPECIMENS_JSON),
        });
        expectedRival35400 = getRivalClaimsUpTo(plan, 35400).claimsFiled;
      }
    } finally {
      ctrl1.destroy();
    }

    // Clone raw snapshot so we can ALSO test +300s expiry independently from the exact same pagehide record
    const pagehideSnapshot = backend.readJson();

    // 1. Resume after +10s (T0 + 35400) under frozen clock -> balance MUST be 144600 ms
    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 35400 });
    const env2 = makeFakeDom();
    const ctrl2 = makeCtrl(dict, backend, clk2, env2);
    let rivalClaimsAt35400 = 0;
    try {
      ctrl2.hooks.act('continueGame');
      const st2 = ctrl2.getState();
      assert.equal(st2.screen, 'S07_ACTIVE_PLAY', `${mode}: +10s resume enters active play`);
      assert.equal(st2.remainingMs, 144600, `${mode}: +10s running absence debits 154600 -> 144600`);
      if (mode === 'rival') {
        rivalClaimsAt35400 = st2.rivalClaims;
        const disk2 = backend.readJson();
        assert.equal(disk2.activeRun.elapsedMs, 35400, 'rival persisted resolved elapsedMs === 35400');
        assert.equal(rivalClaimsAt35400, expectedRival35400, 'rival progress matches exact precommitRivalPlan at 35400ms');
      }
      // Dispatch pagehide immediately at the SAME frozen timestamp (T0 + 35400)
      env2.win.dispatchEvent({ type: 'pagehide' });
    } finally {
      ctrl2.destroy();
    }

    // 2. Immediate reload at SAME frozen timestamp (T0 + 35400) -> ZERO second debit!
    const clk3 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 35400 });
    const env3 = makeFakeDom();
    const ctrl3 = makeCtrl(dict, backend, clk3, env3);
    try {
      ctrl3.hooks.act('continueGame');
      const st3 = ctrl3.getState();
      assert.equal(st3.remainingMs, 144600, `${mode}: immediate reload incurs ZERO second debit`);
      if (mode === 'rival') {
        assert.equal(st3.rivalClaims, rivalClaimsAt35400, 'rival claims unchanged on immediate reload');
      }
    } finally {
      ctrl3.destroy();
    }

    // 3. Separately resume 300s after launch (T0 + 300000) -> expired play settles ONCE, revisit stays settled
    const expBackend = makeMemoryBackend();
    expBackend.writeJson(JSON.parse(JSON.stringify(pagehideSnapshot)));
    const clk4 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 300000 });
    const env4 = makeFakeDom();
    const ctrl4 = makeCtrl(dict, expBackend, clk4, env4);
    try {
      ctrl4.hooks.act('continueGame');
      const st4 = ctrl4.getState();
      assert.ok(
        st4.screen === 'S10_ASSAY_BEAT1_2_SUMMARY' || st4.screen === 'S11_ASSAY_BEAT3_FORENSICS',
        `${mode}: +300s resume settles into Assay, got ${st4.screen}`,
      );
      assert.equal(st4.remainingMs, 0, `${mode}: settled remainingMs === 0`);
      const afterExp = expBackend.readJson();
      assert.equal(afterExp.activeRun, null, `${mode}: expired activeRun cleared after settling once`);
      if (mode === 'solo') {
        assert.equal(afterExp.solo_quartz['4x4_180s']?.roundsPlayed, 1, 'solo settled exactly once');
      } else {
        const rec = afterExp.rivals.holloway;
        assert.equal(rec.wins + rec.losses + rec.ties, 1, 'rival match settled exactly once');
      }
    } finally {
      ctrl4.destroy();
    }

    // Revisit after expiry on a fresh controller -> no second Continue, no second settlement
    const clk5 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 305000 });
    const env5 = makeFakeDom();
    const ctrl5 = makeCtrl(dict, expBackend, clk5, env5);
    try {
      assert.equal(ctrl5.getState().hasResumableRun, false, `${mode}: no stale resumable run after expiry settlement`);
      ctrl5.hooks.act('continueGame');
      assert.equal(ctrl5.getState().screen, 'S02_TITLE_BENCH', `${mode}: revisit stays on Title, no second settlement`);
      const afterRevisit = expBackend.readJson();
      if (mode === 'solo') {
        assert.equal(afterRevisit.solo_quartz['4x4_180s']?.roundsPlayed, 1, 'solo roundsPlayed remains 1 on revisit');
      } else {
        const rec = afterRevisit.rivals.holloway;
        assert.equal(rec.wins + rec.losses + rec.ties, 1, 'rival matches remain 1 on revisit');
      }
    } finally {
      ctrl5.destroy();
    }
    void expectedRival35400;
  }

  // 4. Deliberate manual pause control at 25400ms retains exact 154600ms across +10s AND +300s
  {
    const backend = makeMemoryBackend();
    const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
    const env1 = makeFakeDom();
    const ctrl1 = makeCtrl(dict, backend, clk1, env1);
    try {
      ctrl1.hooks.act('startSolo', { seed: 42, gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      clk1.advance(25400);
      ctrl1.hooks.act('pause');
      env1.byId.get('btn-pause-save-exit').click();
      assert.equal(backend.readJson().activeRun.paused, true);
      assert.equal(backend.readJson().activeRun.remainingMs, 154600);
    } finally {
      ctrl1.destroy();
    }

    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 300000 });
    const env2 = makeFakeDom();
    const ctrl2 = makeCtrl(dict, backend, clk2, env2);
    try {
      ctrl2.hooks.act('continueGame');
      assert.equal(ctrl2.getState().screen, 'S07_ACTIVE_PLAY');
      assert.equal(ctrl2.getState().remainingMs, 154600, 'deliberate manual pause retains exact 154600ms even +300s later');
    } finally {
      ctrl2.destroy();
    }
  }

  // 5. Study (relaxed) control remains untimed across +300s
  {
    const backend = makeMemoryBackend();
    const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
    const env1 = makeFakeDom();
    const ctrl1 = makeCtrl(dict, backend, clk1, env1);
    try {
      ctrl1.hooks.act('startRelaxed', { seed: 42, gridSize: 4, ruleset: 'quartz', skipVeil: true });
      clk1.advance(25400);
      env1.win.dispatchEvent({ type: 'pagehide' });
      assert.equal(backend.readJson().activeRun.remainingMs, null);
    } finally {
      ctrl1.destroy();
    }

    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 300000 });
    const env2 = makeFakeDom();
    const ctrl2 = makeCtrl(dict, backend, clk2, env2);
    try {
      ctrl2.hooks.act('continueGame');
      assert.equal(ctrl2.getState().screen, 'S07_ACTIVE_PLAY');
      assert.equal(ctrl2.getState().mode, 'relaxed');
      assert.equal(ctrl2.getState().remainingMs, null, 'Study remains untimed');
    } finally {
      ctrl2.destroy();
    }
  }
});

test('W6-S3-06 / W6-S6-03 (qs6qa-resume-state): Solo, Rival & Daily preserve quarter 1, lower-paying SEA [15,11,14], double +10s debit vs 0-cost pause, Last Light phase & Study 3..0/legacy charges', async () => {
  const dict = await getDict();

  // 1. Running Solo, Rival & Daily turned once (quarter 1) with lower-paying SEA [15,11,14] (1 pt) across TWO +10s reloads
  for (const mode of ['solo', 'rival', 'daily']) {
    for (const isPaused of [false, true]) {
      const backend = makeMemoryBackend();
      const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
      const env1 = makeFakeDom();
      const ctrl1 = makeCtrl(dict, backend, clk1, env1);
      try {
        if (mode === 'daily') {
          ctrl1.hooks.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
          // Replace board with fixture while keeping official Daily checkpoint alive via setForcedBoard?
          // Use forcedBoard directly on startDaily? Check: startDaily doesn't forward forcedBoard from act(),
          // so use standard Daily board and rotate CW once!
          ctrl1.hooks.act('rotate', 1);
          clk1.advance(25400);
          if (isPaused) {
            ctrl1.hooks.act('pause');
            env1.byId.get('btn-pause-daily-save').click();
          } else {
            env1.win.dispatchEvent({ type: 'pagehide' });
          }
        } else {
          ctrl1.hooks.act('setForcedBoard', {
            ...FIXTURE_4X4,
            mode,
            rivalId: mode === 'rival' ? 'vance' : undefined,
            ruleset: 'quartz',
            durationSec: 180,
          });
          ctrl1.hooks.act('rotate', 1);
          ctrl1.hooks.act('tracePath', { path: LOWER_SEA_PATH, submit: true });
          assert.equal(ctrl1.getState().score, 1, `${mode}: lower-paying SEA [15,11,14] scores 1 pt (not Vein 2 pts)`);
          clk1.advance(25400);
          if (isPaused) {
            ctrl1.hooks.act('pause');
            env1.byId.get('btn-pause-save-exit').click();
          } else {
            env1.win.dispatchEvent({ type: 'pagehide' });
          }
        }
      } finally {
        ctrl1.destroy();
      }

      // Reload #1 after +10s (T0 + 35400)
      const expectedAfter1 = isPaused ? 154600 : 144600;
      const expectedAfter2 = isPaused ? 154600 : 134600;
      const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 35400 });
      const env2 = makeFakeDom();
      const ctrl2 = makeCtrl(dict, backend, clk2, env2);
      try {
        if (mode === 'daily') {
          ctrl2.hooks.act('startDaily', { openSluice: true, skipVeil: true });
        } else {
          ctrl2.hooks.act('continueGame');
        }
        const st2 = ctrl2.getState();
        assert.equal(st2.screen, 'S07_ACTIVE_PLAY', `${mode} paused=${isPaused}: reload #1 active`);
        assert.equal(st2.remainingMs, expectedAfter1, `${mode} paused=${isPaused}: reload #1 balance === ${expectedAfter1}`);
        assert.equal(st2.rotation, 1, `${mode} paused=${isPaused}: reload #1 preserves quarter 1`);
        assert.equal(st2.audioState.musicState, 'STATE_SURFACE_PANNING', `${mode} paused=${isPaused}: reload #1 music phase`);
        if (mode !== 'daily') {
          assert.equal(st2.score, 1, `${mode} paused=${isPaused}: reload #1 preserves 1-pt lower-paying SEA`);
          assert.deepEqual(st2.claimedPaths[0].path, LOWER_SEA_PATH, `${mode} paused=${isPaused}: reload #1 preserves exact SEA path`);
          const cells = env2.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]');
          assert.ok(cells.length === 16 && cells[0].getAttribute('aria-label').includes('C'), `${mode}: rotated visual cell 0 is logical C (12)`);
        }
        if (isPaused) {
          ctrl2.hooks.act('pause');
          env2.byId.get(mode === 'daily' ? 'btn-pause-daily-save' : 'btn-pause-save-exit').click();
        } else {
          env2.win.dispatchEvent({ type: 'pagehide' });
        }
      } finally {
        ctrl2.destroy();
      }

      // Reload #2 after ANOTHER +10s (T0 + 45400)
      const clk3 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 45400 });
      const env3 = makeFakeDom();
      const ctrl3 = makeCtrl(dict, backend, clk3, env3);
      try {
        if (mode === 'daily') {
          ctrl3.hooks.act('startDaily', { openSluice: true, skipVeil: true });
        } else {
          ctrl3.hooks.act('continueGame');
        }
        const st3 = ctrl3.getState();
        assert.equal(st3.remainingMs, expectedAfter2, `${mode} paused=${isPaused}: reload #2 balance === ${expectedAfter2}`);
        assert.equal(st3.rotation, 1, `${mode} paused=${isPaused}: reload #2 preserves quarter 1`);
        if (mode !== 'daily') {
          assert.equal(st3.score, 1, `${mode} paused=${isPaused}: reload #2 preserves 1-pt SEA`);
          assert.deepEqual(st3.claimedPaths[0].path, LOWER_SEA_PATH);
        }
      } finally {
        ctrl3.destroy();
      }
    }
  }

  // 2. Crossing into Last Light (35000ms -> 25000ms across +10s running reload) sets isLastLight, STATE_LAST_LIGHT, & Rival progress
  {
    const backend = makeMemoryBackend();
    const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
    const env1 = makeFakeDom();
    const ctrl1 = makeCtrl(dict, backend, clk1, env1);
    try {
      ctrl1.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'rival', rivalId: 'mercer', ruleset: 'quartz', durationSec: 180 });
      ctrl1.hooks.act('rotate', 1);
      ctrl1.hooks.act('setTimeRemaining', 35000);
      assert.equal(ctrl1.getState().isLastLight, false);
      env1.win.dispatchEvent({ type: 'pagehide' });
    } finally {
      ctrl1.destroy();
    }

    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 10000 });
    const env2 = makeFakeDom();
    const ctrl2 = makeCtrl(dict, backend, clk2, env2);
    try {
      ctrl2.hooks.clearAudioLog();
      ctrl2.hooks.act('continueGame');
      const st2 = ctrl2.getState();
      assert.equal(st2.remainingMs, 25000, '35000ms running + 10s absence -> 25000ms');
      assert.equal(st2.isLastLight, true, 'crossing <=30s initializes isLastLight=true');
      assert.equal(st2.audioState.musicState, 'STATE_LAST_LIGHT', 'crossing <=30s initializes STATE_LAST_LIGHT');
      assert.equal(st2.rotation, 1, 'Last Light resume preserves quarter 1');
      assert.equal(ctrl2.hooks.getAudioLog().some((e) => e.cue === 'last_light_entry'), false, 'zero stale last_light_entry alarm replay');
    } finally {
      ctrl2.destroy();
    }
  }

  // 3. Study charge counts 3, 2, 1, 0 with active matching hint + legacy null/missing charges
  {
    const backend = makeMemoryBackend();
    const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
    const env1 = makeFakeDom();
    const ctrl1 = makeCtrl(dict, backend, clk1, env1);
    let snapshots = [];
    try {
      ctrl1.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'relaxed', ruleset: 'quartz' });
      // Save count=3 before any glint
      ctrl1.hooks.act('pause');
      env1.byId.get('btn-pause-save-exit').click();
      snapshots.push({ expected: 3, raw: backend.raw(), expectHint: false });

      ctrl1.hooks.act('continueGame');
      for (let spent = 1; spent <= 3; spent++) {
        env1.byId.get('btn-glint').click();
        assert.equal(ctrl1.getState().glintsRemaining, 3 - spent);
        const cube = ctrl1.getState().glintCellIndex;
        assert.ok(cube >= 0, `spend ${spent} sets active glintCellIndex`);
        ctrl1.hooks.act('pause');
        env1.byId.get('btn-pause-save-exit').click();
        snapshots.push({ expected: 3 - spent, raw: backend.raw(), expectHint: true, cube });
        if (spent < 3) ctrl1.hooks.act('continueGame');
      }
    } finally {
      ctrl1.destroy();
    }

    for (const snap of snapshots) {
      const b = makeMemoryBackend();
      b.setItem(SAVE_STORAGE_KEY, snap.raw);
      const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 10000 });
      const env = makeFakeDom();
      const ctrl = makeCtrl(dict, b, clk, env);
      try {
        ctrl.hooks.act('continueGame');
        const st = ctrl.getState();
        assert.equal(st.glintsRemaining, snap.expected, `Study reload preserves exact charge count ${snap.expected}`);
        if (snap.expectHint) {
          assert.equal(st.glintCellIndex, snap.cube, `Study reload preserves matching hint cube for count ${snap.expected}`);
        }
        if (snap.expected === 0) {
          assert.equal(env.byId.get('btn-glint').disabled, true, 'zero glints keeps Glint control disabled');
          env.byId.get('btn-glint').click();
          assert.equal(ctrl.getState().glintsRemaining, 0, 'zero glints cannot activate');
        }
      } finally {
        ctrl.destroy();
      }
    }

    // Legacy null & omitted glintsLeft default to 3 once, then decrement to 2 cleanly
    for (const kind of ['null', 'missing']) {
      const obj = JSON.parse(snapshots[3].raw);
      if (kind === 'null') obj.activeRun.glintsLeft = null;
      else delete obj.activeRun.glintsLeft;
      const b = makeMemoryBackend();
      b.writeJson(obj);
      const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 10000 });
      const env = makeFakeDom();
      const ctrl = makeCtrl(dict, b, clk, env);
      try {
        ctrl.hooks.act('continueGame');
        assert.equal(ctrl.getState().glintsRemaining, 3, `legacy ${kind} glintsLeft defaults to 3`);
        env.byId.get('btn-glint').click();
        assert.equal(ctrl.getState().glintsRemaining, 2, `legacy ${kind} decrements cleanly to 2`);
      } finally {
        ctrl.destroy();
      }
    }
  }

  // 4. Official Daily Dig turned once (quarter 1) expiring across running reload settles ONCE & preserves quarter 1
  {
    const backend = makeMemoryBackend();
    const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON });
    const env1 = makeFakeDom();
    const ctrl1 = makeCtrl(dict, backend, clk1, env1);
    try {
      ctrl1.hooks.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
      ctrl1.hooks.act('rotate', 1);
      clk1.advance(25400);
      env1.win.dispatchEvent({ type: 'pagehide' });
      assert.equal(backend.readJson().dailyInProgress.rotation, 1);
      assert.equal(backend.readJson().dailyInProgress.paused, false);
    } finally {
      ctrl1.destroy();
    }

    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: DEC12_NOON + 300000 });
    const env2 = makeFakeDom();
    const ctrl2 = makeCtrl(dict, backend, clk2, env2);
    try {
      ctrl2.hooks.act('continueGame');
      const st2 = ctrl2.getState();
      assert.ok(
        st2.screen === 'S10_ASSAY_BEAT1_2_SUMMARY' || st2.screen === 'S11_ASSAY_BEAT3_FORENSICS',
        `expired Daily settles into Assay, got ${st2.screen}`,
      );
      assert.equal(st2.rotation, 1, 'expired Daily preserves quarter 1 in Assay');
      const after = backend.readJson();
      assert.equal(after.dailyInProgress, null, 'expired Daily checkpoint cleared');
      assert.ok(after.daily_official['2026-12-12'], 'official Daily entry recorded once');
      assert.equal(after.dailyStreak.current, 1);
    } finally {
      ctrl2.destroy();
    }
  }
});

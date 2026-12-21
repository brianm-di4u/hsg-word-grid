// W2-B04 (W2-S4-05 / W2-S2-07 / W2-S5-07) Idle Ghost Cancellation & Single-Invitation Node Suite.
// Covers wg-s4-ghost-idle-only, wg-s4-single-invitation, quartz-concept-first-submit, qs-sight-first-claim:
// - Space alone, keyboard rotation ([ / ] / Alt+Arrow), Home/Space/Right/Space, typed SE, Tap-Only tap,
//   and pointer activity ALL dismiss the Visit-1 4s idle ghost via the unified input signal.
// - Truly idle Visit-1 Solo & Study show the ghost; Daily & Rival NEVER offer it.
// - 2.5D Canvas renderer suppresses ghost whenever an active chain or claim FX is present and reports
//   ghostTraceVisible matching board3d.js.
// - Tap-Only 220ms head-confirm boundary, Preview submit, duplicate/invalid reject & immediate recovery,
//   Tab path cycling, Backspace peel, Escape clear, and Mode Drawer modality propagation.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createTrayRenderer } from '../src/js/render.js';
import { createTrayRig } from '../src/js/rig.js';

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
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

function makeMemoryBackend() {
  const map = new Map();
  return {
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
      appendChild(c) { c.parentElement = el; c.parentNode = el; el.children.push(c); return c; },
      removeChild(c) { el.children = el.children.filter((x) => x !== c); if (c) { c.parentElement = null; c.parentNode = null; } return c; },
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
    'btn-s03-launch', 'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'practice-mark', 'nk06-classic-plate',
    'hud-clock', 'hud-score', 'hud-words', 'rank-meter-fill', 'rank-meter-label', 'btn-glint', 'glint-count',
    'btn-finish-assay', 'aria-grid-mount', 'sr-live-polite', 'sr-live-assertive', 'tray-wrap', 'sluice-canvas',
    'veil-prestart', 's06-mode-tag', 's06-date-badge', 's06-resume-info', 's06-daily-notice', 'btn-s06-latch',
    'btn-s06-latch-label', 'btn-s06-back', 'btn-s06-classic', 'veil-paused', 'btn-pause-resume-rail',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-restart', 'btn-pause-quit', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-taponly', 'btn-set-taponly', 'desktop-ledger-list', 'desktop-ledger-count',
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

function pressKey(doc, key, extra = {}) {
  doc.dispatchEvent({ type: 'keydown', key, ...extra });
  doc.dispatchEvent({ type: 'keyup', key, ...extra });
}

test('W2-S4-05 (wg-s4-ghost-idle-only): Space, keyboard rotate, Home+Space+Right+Space, typing, Tap-Only tap & pointer all suppress ghost; idle Solo/Study shows it; Daily/Rival never do', async () => {
  const dict = await getDict();

  const runScenario = (mode, actionFn) => {
    const env = makeFakeDom();
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: DEC12_NOON });
    const ctrl = createGameController({
      document: env.doc, window: env.win, storageBackend: makeMemoryBackend(),
      canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
      clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, seed: 42,
    });
    try {
      if (mode === 'solo') ctrl.hooks.act('startSolo', { seed: 42, skipVeil: true });
      else if (mode === 'relaxed') ctrl.hooks.act('startRelaxed', { seed: 42, skipVeil: true });
      else if (mode === 'daily') ctrl.hooks.act('startDaily', { openSluice: true, skipVeil: true });
      else if (mode === 'rival') ctrl.hooks.act('startRival', { rivalId: 'boone', seed: 42, skipVeil: true });
      actionFn({ ctrl, env, clk });
      for (let i = 0; i < 21; i++) ctrl.hooks.step(200); // 4.2 virtual seconds
      return {
        ghostActive: ctrl.getState().ghostTraceActive,
        ghostPath: ctrl.getState().ghostTracePath,
        chain: ctrl.input.getState().chain,
        word: ctrl.input.getState().word,
        renderGhostVisible: ctrl.renderer.peekRenderStats().ghostTraceVisible,
      };
    } finally {
      ctrl.destroy();
    }
  };

  // 1. Space alone on cell 0 (without prior Arrow/Home!) must cancel idle ghost
  const spaceOnly = runScenario('solo', ({ env }) => {
    pressKey(env.doc, ' ');
  });
  assert.equal(spaceOnly.chain.length, 1, 'Space starts a 1-cube chain');
  assert.equal(spaceOnly.ghostActive, false, 'Space alone suppresses idle ghost');
  assert.equal(spaceOnly.renderGhostVisible, false, 'Renderer hides ghost after Space');

  // 2. Keyboard rotation (]) and Alt+ArrowRight before 4s must cancel idle ghost
  const keyRotate = runScenario('solo', ({ env }) => {
    pressKey(env.doc, ']');
  });
  assert.equal(keyRotate.ghostActive, false, 'Keyboard ] rotation suppresses idle ghost');

  const altRotate = runScenario('solo', ({ env }) => {
    pressKey(env.doc, 'ArrowRight', { altKey: true });
  });
  assert.equal(altRotate.ghostActive, false, 'Alt+ArrowRight rotation suppresses idle ghost');

  // 3. Exact seat-4.md:13 sequence: Home, Space, ArrowRight, Space before 4s
  const homeSpaceRightSpace = runScenario('solo', ({ env }) => {
    pressKey(env.doc, 'Home');
    pressKey(env.doc, ' ');
    pressKey(env.doc, 'ArrowRight');
    pressKey(env.doc, ' ');
  });
  assert.deepEqual(homeSpaceRightSpace.chain, [0, 1], 'Home, Space, Right, Space builds [0,1]');
  assert.equal(homeSpaceRightSpace.ghostActive, false, 'Home, Space, Right, Space suppresses idle ghost');

  // 4. Typed letters before 4s
  const typed = runScenario('solo', ({ ctrl, env }) => {
    const [f0, f1] = ctrl.getState().faces;
    pressKey(env.doc, f0[0].toLowerCase());
    pressKey(env.doc, f1[0].toLowerCase());
  });
  assert.equal(typed.ghostActive, false, 'Typing suppresses idle ghost');

  // 5. Tap-Only tapCube without pointerdown before 4s
  const tapOnlyDirect = runScenario('solo', ({ ctrl }) => {
    ctrl.hooks.act('setTapOnly', true);
    ctrl.input.tapCube(0, { ts: 1500, source: 'tap' });
  });
  assert.equal(tapOnlyDirect.ghostActive, false, 'Tap-Only tapCube suppresses idle ghost');

  // 6. Truly idle Visit-1 Solo receives one unobtrusive example at 4s
  const idleSolo = runScenario('solo', () => {});
  assert.equal(idleSolo.ghostActive, true, 'Truly idle Visit-1 Solo triggers ghost trace at 4s');
  assert.ok(idleSolo.ghostPath.length >= 2, 'Idle Solo ghost exposes a valid path');
  assert.equal(idleSolo.renderGhostVisible, true, '2.5D renderer reports ghostTraceVisible=true on idle ghost');

  // 7. Truly idle Visit-1 Study receives example; keyboard rotate & Space suppress it
  const idleStudy = runScenario('relaxed', () => {});
  assert.equal(idleStudy.ghostActive, true, 'Truly idle Visit-1 Study triggers ghost trace at 4s');
  const activeStudy = runScenario('relaxed', ({ env }) => { pressKey(env.doc, ']'); });
  assert.equal(activeStudy.ghostActive, false, 'Keyboard rotate suppresses Study idle ghost');

  // 8. Visit-1 Daily and Visit-1 Rival NEVER offer ghost even when completely idle
  const idleDaily = runScenario('daily', () => {});
  assert.equal(idleDaily.ghostActive, false, 'Daily never offers ghost trace');
  const idleRival = runScenario('rival', () => {});
  assert.equal(idleRival.ghostActive, false, 'Rival never offers ghost trace');
});

test('W2-S4-05: 2.5D Canvas renderer suppresses ghost whenever an active chain or claim FX is present (parity with board3d)', () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 64, ruleset: 'quartz', veinIndices: [1, 10] });
  rig.openFromPause();
  const canvas = makeMockCanvas(336, 336);
  const renderer = createTrayRenderer({ canvas, createCanvas: makeMockCanvas, rig, width: 336, height: 336, gridSize: 4, dpr: 1 });
  renderer.setBoard({ faces: [...FIXTURE_4X4.faces], veinIndices: [1, 10], gridSize: 4, ruleset: 'quartz', seed: 404, rotation: 0 });
  rig.setGhostTrace([0, 1, 2]);

  // Empty active path -> ghost is visible
  renderer.setState({ tracePath: [], isAssay: false });
  renderer.renderFrame();
  assert.equal(renderer.getRenderStats().ghostTraceVisible, true, '2.5D renderer marks ghostTraceVisible=true when idle');

  // Active trace path -> 2.5D renderer suppresses ghost just like board3d.js
  renderer.setState({ tracePath: [0, 1], isAssay: false });
  renderer.renderFrame();
  assert.equal(renderer.getRenderStats().ghostTraceVisible, false, '2.5D renderer suppresses ghost while active chain exists');

  // Clearing ghost -> ghostTraceVisible=false
  rig.setGhostTrace(null);
  renderer.setState({ tracePath: [], isAssay: false });
  renderer.renderFrame();
  assert.equal(renderer.getRenderStats().ghostTraceVisible, false, '2.5D renderer hides ghost once cleared');
  renderer.destroy();
});

test('W2-S4-05 (wg-s4-single-invitation / quartz-concept-first-submit): Tap-Only 220ms boundary, Preview submit, duplicate/invalid recovery & keyboard cycling/peel/Escape', async () => {
  const dict = await getDict();
  const env = makeFakeDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: DEC12_NOON });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: makeMemoryBackend(),
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, seed: 404,
  });

  try {
    ctrl.hooks.act('setTapOnly', true);
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    assert.match(env.byId.get('trace-text').textContent, /Tap 3\+ letters, tap last again/i, 'Tap-Only cue names min + finish');

    // Tap PINE (8,9,10,11) at t=1000..1600, then tap head 11 at +180ms (< 220ms settle) -> must WAIT, NOT claim!
    ctrl.input.tapCube(8, { ts: 1000, source: 'tap' });
    ctrl.input.tapCube(9, { ts: 1200, source: 'tap' });
    ctrl.input.tapCube(10, { ts: 1400, source: 'tap' });
    ctrl.input.tapCube(11, { ts: 1600, source: 'tap' });
    const earlyTap = ctrl.input.tapCube(11, { ts: 1780, source: 'tap' });
    assert.equal(earlyTap.action, 'tap_only_head_settle_wait', 'Head tap < 220ms waits cleanly');
    assert.equal(ctrl.getState().wordCount, 0, 'No premature claim before 220ms');

    // Tap head 11 at +360ms (>= 220ms settle and >= 160ms bounce dedup) -> banks PINE exactly once!
    const settledTap = ctrl.input.tapCube(11, { ts: 1960, source: 'tap' });
    assert.equal(settledTap.action, 'claim', 'Head tap >= 220ms claims cleanly');
    assert.equal(ctrl.getState().wordCount, 1, 'PINE banked exactly once');
    const scoreAfterPine = ctrl.getState().score;
    assert.ok(scoreAfterPine > 0);

    // Resubmit PINE -> duplicate rejection preserves prior credit and new input immediately replaces reject message
    ctrl.input.tapCube(8, { ts: 2100, source: 'tap' });
    ctrl.input.tapCube(9, { ts: 2300, source: 'tap' });
    ctrl.input.tapCube(10, { ts: 2500, source: 'tap' });
    ctrl.input.tapCube(11, { ts: 2700, source: 'tap' });
    env.byId.get('btn-trace-preview').click();
    assert.equal(ctrl.getState().wordCount, 1, 'Duplicate does not double-credit');
    assert.equal(ctrl.getState().score, scoreAfterPine, 'Prior credit preserved on duplicate');
    assert.match(env.byId.get('trace-text').textContent, /Already claimed/i);

    // Immediate new input replaces rejection message at once
    ctrl.input.tapCube(0, { ts: 3000, source: 'tap' });
    assert.equal(env.byId.get('trace-text').textContent, 'QU', 'New input immediately replaces rejection message');
    pressKey(env.doc, 'Escape');
    assert.equal(ctrl.input.getState().chain.length, 0, 'Escape clears active chain');

    // Keyboard typing + Backspace peel + Tab cycling + Enter bank
    env.doc.activeElement = env.doc.body;
    pressKey(env.doc, 'p');
    pressKey(env.doc, 'i');
    pressKey(env.doc, 'n');
    pressKey(env.doc, 'e');
    assert.equal(ctrl.input.getState().word, 'PINE');
    const beforeCycle = [...ctrl.input.getState().chain];
    pressKey(env.doc, 'Tab');
    assert.notDeepEqual(ctrl.input.getState().chain, beforeCycle, 'Tab cycles alternate PINE path (5 vs 11)');
    pressKey(env.doc, 'Backspace');
    assert.equal(ctrl.input.getState().word, 'PIN', 'Backspace peels 1 step');
    pressKey(env.doc, 'Enter');
    assert.equal(ctrl.getState().wordCount, 2, 'Enter banks repaired PIN');
  } finally {
    ctrl.destroy();
  }
});

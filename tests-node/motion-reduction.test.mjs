// W1-B09 (W4-S2-09 / W6-S5-09) Live Motion Reduction & Flight Settlement Node Suite.
// Verifies idempotent mid-flight, mid-reversal, and covered live motion reduction across
// main.js, rig.js, render.js, and audio.js, plus preserved reduced equivalents and Full restore.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createParticlePool } from '../src/js/particles.js';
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

const DEC12_NOON_EPOCH = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

function makeMemoryStorage() {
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
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
  };
  return { width: w, height: h, style: {}, getContext: () => ctx };
}

function makeParam(initial = 0) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push({ op: 'set', v, t }); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'lin', v, t }); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'exp', v, t }); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push({ op: 'target', v, t, tc }); },
    cancelScheduledValues(t) { events.push({ op: 'cancel', t }); },
    cancelAndHoldAtTime(t) { events.push({ op: 'hold', t }); },
  };
}

function makeMockAudioContext(clk) {
  const created = { oscillators: [], gains: [], sources: [] };
  let state = 'running';
  const baseEpochMs = clk.now();
  return {
    sampleRate: 44100,
    get currentTime() { return 1.0 + Math.max(0, clk.now() - baseEpochMs) / 1000; },
    destination: { kind: 'destination' },
    get state() { return state; },
    created,
    resume() { state = 'running'; return Promise.resolve(); },
    suspend() { state = 'suspended'; return Promise.resolve(); },
    close() { state = 'closed'; return Promise.resolve(); },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (i) => chs[i] };
    },
    createGain() {
      const node = { kind: 'gain', gain: makeParam(1), connect() { return node; }, disconnect() {} };
      created.gains.push(node);
      return node;
    },
    createBiquadFilter() {
      return { kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return this; }, disconnect() {} };
    },
    createWaveShaper() {
      return { kind: 'shaper', curve: null, oversample: 'none', connect() { return this; }, disconnect() {} };
    },
    createDynamicsCompressor() {
      return { kind: 'comp', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25), connect() { return this; }, disconnect() {} };
    },
    createConvolver() {
      return { kind: 'convolver', buffer: null, normalize: true, connect() { return this; }, disconnect() {} };
    },
    createStereoPanner() {
      return { kind: 'panner', pan: makeParam(0), connect() { return this; }, disconnect() {} };
    },
    createOscillator() {
      const node = {
        kind: 'osc', type: 'sine', frequency: makeParam(440),
        startedAt: null, stoppedAt: null,
        connect(dest) { return dest; }, disconnect() {},
        start(t) { this.startedAt = t; }, stop(t) { this.stoppedAt = t; },
      };
      created.oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        kind: 'source', buffer: null, loop: false, startedAt: null, stoppedAt: null,
        connect(dest) { return dest; }, disconnect() {},
        start(t) { this.startedAt = t; }, stop(t) { this.stoppedAt = t; },
      };
      created.sources.push(node);
      return node;
    },
  };
}

function makeWorkbenchMockEnv(clk, { reducedMediaInitial = false } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mqListeners = new Set();
  let reducedMatches = Boolean(reducedMediaInitial);
  let activeEl = null;
  let docHidden = false;
  let rafSeq = 1;
  const pendingRafs = new Map();
  let canceledRafCount = 0;

  function makeEl(tag, id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      value: '',
      textContent: '',
      dataset: {},
      parentNode: null,
      children,
      style: {
        left: '', top: '', width: '', height: '',
        setProperty(k, v) { this[k] = v; },
        getPropertyValue(k) { return this[k] || ''; },
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'hidden') this.hidden = true; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); if (k === 'hidden') this.hidden = false; },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      appendChild(child) { child.parentNode = el; children.push(child); return child; },
      removeChild(child) { const i = children.indexOf(child); if (i >= 0) children.splice(i, 1); child.parentNode = null; return child; },
      replaceChildren(...next) { children.length = 0; for (const c of next) this.appendChild(c); },
      replaceWith(next) { if (el.id) { next.id = el.id; byId.set(el.id, next); } },
      contains(other) {
        if (other === el) return true;
        for (const c of children) if (c.contains?.(other)) return true;
        return false;
      },
      querySelector(sel) {
        const all = this.querySelectorAll(sel);
        return all[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const match = (n) => {
          if (sel === '[role="gridcell"]') return n.getAttribute('role') === 'gridcell';
          if (sel === '[role="grid"]') return n.getAttribute('role') === 'grid';
          if (sel.startsWith('[data-')) {
            const m = sel.match(/^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
            if (!m) return false;
            const v = n.getAttribute(m[1]);
            return m[2] === undefined ? v !== null : v === m[2];
          }
          return false;
        };
        const walk = (n) => { for (const c of n.children || []) { if (match(c)) out.push(c); walk(c); } };
        walk(el);
        return out;
      },
      focus() { activeEl = el; },
      getBoundingClientRect() {
        const l = parseFloat(this.style.left) || 0;
        const t = parseFloat(this.style.top) || 0;
        const w = parseFloat(this.style.width) || 336;
        const h = parseFloat(this.style.height) || 336;
        return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h };
      },
    };
    if (tag.toLowerCase() === 'canvas') {
      const c = makeMockCanvas(336, 336);
      el.width = c.width;
      el.height = c.height;
      el.getContext = c.getContext;
    }
    if (id) byId.set(id, el);
    return el;
  }

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrapper', 'sluice-canvas',
    'aria-grid-mount', 'sr-live-polite', 'sr-live-assertive', 'hud-timer-val', 'hud-timer-box',
    'hud-score-val', 'hud-words-badge', 'hud-rank-fill', 'hud-rank-delta', 'hud-specimen-count',
    'hud-specimen-pip', 'hud-lastlight-ico', 'hud-hourglass-card', 'hud-hourglass-compact',
    'hud-hourglass-desktop', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'btn-finish-assay', 'btn-finish-assay-label', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'rival-pip-img', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'btn-rotate-cw', 'btn-rotate-ccw', 'btn-pause', 'btn-mute', 'practice-mark',
    'veil-prestart', 'veil-paused', 'pause-rail', 'expiry-banner',
    'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-replay-bar', 'assay-next-dig',
    'assay-heading', 'assay-best-note', 'assay-mode-badge',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'set-motion-group', 'set-scale-group', 'set-hand-group', 'set-orient-group',
    'set-quality-group', 'pause-quality-group', 'set-quality-status', 'pause-quality-status',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'btn-continue-game', 'continue-cta-meta',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
  ]) {
    makeEl(id === 'sluice-canvas' ? 'canvas' : 'div', id);
  }

  const docEl = makeEl('html', '');
  const doc = {
    documentElement: docEl,
    body: makeEl('body', ''),
    get hidden() { return docHidden; },
    get activeElement() { return activeEl; },
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag, ''),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    emit(type, ev = {}) { for (const fn of [...(docListeners.get(type) || [])]) fn(ev); },
  };

  const mq = {
    get matches() { return reducedMatches; },
    addEventListener(type, fn) { if (type === 'change') mqListeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'change') mqListeners.delete(fn); },
  };

  const audioCtx = makeMockAudioContext(clk);
  const win = {
    __TEST__: true,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { search: '?quality=25d', protocol: 'http:' },
    AudioContext: function MockAudioContextCtor() { return audioCtx; },
    matchMedia: (q) => (String(q).includes('prefers-reduced-motion') ? mq : { matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame(cb) { const id = rafSeq++; pendingRafs.set(id, cb); return id; },
    cancelAnimationFrame(id) { if (pendingRafs.delete(id)) canceledRafCount++; },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
  };

  function setOsReducedMotion(flag) {
    reducedMatches = Boolean(flag);
    for (const fn of [...mqListeners]) fn({ matches: reducedMatches });
  }

  function setHidden(flag) {
    docHidden = Boolean(flag);
    doc.emit('visibilitychange', {});
  }

  function getAriaCells() {
    return byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]');
  }

  return {
    doc,
    win,
    audioCtx,
    setOsReducedMotion,
    setHidden,
    getAriaCells,
    getPendingRafCount: () => pendingRafs.size,
    getCanceledRafCount: () => canceledRafCount,
  };
}

async function createBootedController({ reducedMediaInitial = false } = {}) {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000, epochStartMs: DEC12_NOON_EPOCH });
  const env = makeWorkbenchMockEnv(clk, { reducedMediaInitial });
  const storageBackend = makeMemoryStorage();
  const ctrl = createGameController({
    window: env.win,
    document: env.doc,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend,
    createCanvas: (w, h) => makeMockCanvas(w, h),
    syncBoot: true,
  });
  ctrl.audio.unlock();
  return { ctrl, clk, env, storageBackend };
}

function launchActiveFixture(ctrl, { skipVeil = false, mode = 'solo', seed = FIXTURE_4X4.seed } = {}) {
  if (mode === 'relaxed') {
    ctrl.act('startRelaxed', { gridSize: 4, ruleset: 'quartz', seed, skipVeil });
  } else {
    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed, skipVeil });
  }
}

test('W4-S2-09 (w4s2-live-reduction / qs5-reduce-live): live OS prefers-reduced-motion at 125ms settles flight, cancels clatter, opens input once, and matches initial Reduced launch', async () => {
  const { ctrl, env } = await createBootedController({ reducedMediaInitial: false });
  const { ctrl: ctrlInitRed } = await createBootedController({ reducedMediaInitial: true });
  try {
    ctrl.act('setMotion', 'auto');
    ctrlInitRed.act('setMotion', 'auto');

    // Baseline: launch already reduced at matched seed
    launchActiveFixture(ctrlInitRed, { skipVeil: false, seed: 404 });
    const baseState = ctrlInitRed.getState();
    assert.equal(baseState.motionProfile, 'reduced');
    assert.equal(baseState.tumbleActive, false, 'initial Reduced launch settles immediately');
    assert.equal(baseState.veiled, false);
    assert.equal(baseState.idle, true);

    // Ordinary launch in Auto (currently Full)
    ctrl.hooks.clearAudioLog();
    launchActiveFixture(ctrl, { skipVeil: false, seed: 404 });
    ctrl.step(125);
    const midFlight = ctrl.getState();
    assert.equal(midFlight.motionProfile, 'full');
    assert.equal(midFlight.tumbleActive, true, 'ordinary launch is still in flight at 125ms');
    assert.ok(midFlight.audioState.activeTumbleVoiceCount > 0, 'future tumble clatter voices are scheduled mid-flight');
    assert.equal(ctrl.scheduler.isPaused(), true, 'round timer is paused during flight');

    // Live OS prefers-reduced-motion: reduce during flight at 125ms!
    env.setOsReducedMotion(true);

    const afterReduce = ctrl.getState();
    assert.equal(afterReduce.motionProfile, 'reduced', 'motionProfile switches to reduced immediately');
    assert.equal(afterReduce.tumbleActive, false, 'next presented frame has no remaining tumble flight');
    assert.equal(afterReduce.veiled, false, 'tray is open and playable');
    assert.equal(afterReduce.idle, true, 'no active sweep or gleam remains after live reduction');
    assert.equal(afterReduce.audioState.activeTumbleVoiceCount, 0, 'all future scheduled tumble clatter cancelled');
    assert.equal(ctrl.scheduler.isPaused(), false, 'round timer resumes on playable readiness');
    assert.equal(ctrl.input.getState().veiled, false, 'input is un-veiled and playable immediately');

    const cancels = ctrl.hooks.getAudioLog().filter((e) => e.event === 'tumble_cancel');
    assert.equal(cancels.length, 1, 'tumble_cancel logged exactly once');
    assert.ok(cancels[0].meta.cancelledEnvs > 0, 'tumble_cancel silenced pending clatter envelopes');
    assert.equal(cancels[0].meta.settleClick, false, 'live reduction does not emit extra settle clatter');

    // Idempotency: firing OS reduced event a second time & setting reduced via settings is a no-op
    env.setOsReducedMotion(true);
    ctrl.act('setMotion', 'reduced');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tumble_cancel').length, 1, 'idempotent: no second cancel');

    // Compare settled playable state with initial Reduced launch
    assert.equal(afterReduce.rotation, baseState.rotation);
    assert.equal(afterReduce.tumbleActive, baseState.tumbleActive);
    assert.equal(afterReduce.idle, baseState.idle);
    assert.deepEqual(afterReduce.faces, baseState.faces);
    assert.deepEqual(afterReduce.veinIndices, baseState.veinIndices);

    // Playable immediately: verify forced-board NEAR banking with zero duplication
    ctrl.act('setForcedBoard', {
      faces: FIXTURE_4X4.faces,
      veinIndices: FIXTURE_4X4.veinIndices,
      gridSize: 4,
      seed: 404,
      mode: 'solo',
      ruleset: 'quartz',
      durationSec: 180,
      startActive: true,
    });
    const res = ctrl.act('typeWord', { word: 'NEAR', submit: true });
    assert.ok(res);
    const afterBank = ctrl.getState();
    assert.equal(afterBank.score, 6, 'NEAR scores 6 once in reduced mode');
    assert.equal(afterBank.wordCount, 1, 'exactly 1 word banked');

    // Advance past original 620ms tumble duration: no duplicated bank, callback, or clatter
    ctrl.step(600);
    assert.equal(ctrl.getState().wordCount, 1, 'no duplicated bank after original tumble end');
    assert.equal(ctrl.getState().idle, true, 'remains idle after finite claim cue finishes');
  } finally {
    ctrl.destroy();
    ctrlInitRed.destroy();
  }
});

test('W4-S2-09 (w4s2-live-reduction): settings setMotion(reduced) mid-flight & during right-left reversal settles immediately; reverting to Full restores flight', async () => {
  const { ctrl, env } = await createBootedController({ reducedMediaInitial: false });
  try {
    ctrl.act('setMotion', 'auto');
    ctrl.hooks.clearAudioLog();
    launchActiveFixture(ctrl, { skipVeil: false });
    ctrl.step(125);
    assert.equal(ctrl.getState().tumbleActive, true);

    // Switch via in-game setting mid-flight
    ctrl.act('setMotion', 'reduced');
    assert.equal(ctrl.getState().tumbleActive, false, 'setMotion(reduced) settles active flight');
    assert.equal(ctrl.getState().audioState.activeTumbleVoiceCount, 0, 'setMotion(reduced) cancels future clatter');
    assert.equal(ctrl.getState().idle, true, 'settled cleanly with no remaining sweep');

    // Revert to Auto (OS full) -> relaunch restores full flight
    ctrl.act('setMotion', 'auto');
    launchActiveFixture(ctrl, { skipVeil: false });
    ctrl.step(125);
    assert.equal(ctrl.getState().tumbleActive, true, 'relaunch in Auto/Full restores normal flight');
    assert.ok(ctrl.getState().audioState.activeTumbleVoiceCount > 0, 'relaunch schedules normal clatter');

    // Complete normal flight, then test right-left reversal + live OS reduce at 50ms
    for (let t = 0; t < 600; t += 200) ctrl.step(200);
    assert.equal(ctrl.getState().tumbleActive, false);
    ctrl.hooks.clearAudioLog();

    ctrl.act('rotate', 1);
    ctrl.step(40);
    ctrl.act('rotate', -1);
    ctrl.step(10);
    assert.equal(ctrl.getState().rotating, true, 'reversal is in flight at 50ms');

    env.setOsReducedMotion(true);
    const revSettled = ctrl.getState();
    assert.equal(revSettled.rotation, 0, 'accepted angle resolved to 0');
    assert.equal(revSettled.presentedRotation, 0, 'presented angle resolved to 0');
    assert.equal(revSettled.rotating, false, 'rotation sweep cleared immediately');
    assert.equal(Math.abs(revSettled.thetaRad) < 1e-6, true, 'thetaRad === 0');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, '0 ghost detents on early reversal settlement (W4-S2-12)');

    // Explicit Full relaunch even while OS prefers reduced restores normal flight
    ctrl.act('setMotion', 'full');
    launchActiveFixture(ctrl, { skipVeil: false });
    ctrl.step(125);
    assert.equal(ctrl.getState().motionProfile, 'full');
    assert.equal(ctrl.getState().tumbleActive, true, 'explicit Full relaunch restores normal flight');
  } finally {
    ctrl.destroy();
  }
});

test('W4-S2-09 (w4s2-live-reduction / qs5-reduce-live): cover priority on pause/hide mid-flight, live reduce while covered, and clean single-start resume', async () => {
  const { ctrl, env } = await createBootedController({ reducedMediaInitial: false });
  try {
    ctrl.act('setMotion', 'auto');

    // Sequence A: Pause at 125ms into flight -> live OS reduce while covered -> Resume
    launchActiveFixture(ctrl, { skipVeil: false });
    ctrl.step(125);
    assert.equal(ctrl.getState().tumbleActive, true);

    ctrl.act('pause');
    assert.equal(ctrl.getState().veiled, true, 'pause veils immediately');
    assert.equal(ctrl.getState().tumbleActive, false, 'pause clears active tumble');
    assert.equal(ctrl.getState().audioState.activeTumbleVoiceCount, 0, 'pause cancels future clatter');
    assert.equal(ctrl.renderer.getRenderStats().lastFrameCubeDraws, 0, 'zero cube draws under cover');
    assert.equal(env.getAriaCells().length, 0, 'zero ARIA cells under cover');
    const remPaused = ctrl.getState().remainingMs;

    // Live OS reduce WHILE covered: must reveal NOTHING and must NOT resume timer
    env.setOsReducedMotion(true);
    assert.equal(ctrl.getState().veiled, true, 'live reduce under cover keeps veil closed');
    assert.equal(ctrl.getState().paused, true, 'live reduce under cover stays paused');
    assert.equal(ctrl.renderer.getRenderStats().lastFrameCubeDraws, 0, 'zero cube draws after reduce under cover');
    assert.equal(env.getAriaCells().length, 0, 'zero ARIA cells after reduce under cover');
    assert.equal(ctrl.scheduler.isPaused(), true, 'timer stays paused under cover');

    ctrl.step(200);
    assert.equal(ctrl.getState().remainingMs, remPaused, 'zero clock loss while covered');

    // Resume opens directly into settled playable state with 0 clatter
    ctrl.act('resume');
    const resumed = ctrl.getState();
    assert.equal(resumed.veiled, false);
    assert.equal(resumed.tumbleActive, false);
    assert.equal(resumed.idle, true);
    assert.equal(resumed.audioState.activeTumbleVoiceCount, 0);
    assert.equal(env.getAriaCells().length, 16, '16 ARIA cells restored on resume');
    assert.equal(ctrl.scheduler.isPaused(), false, 'timer running after resume');

    // Sequence B: Restore Full -> launch -> reduce at 125ms -> immediate visibility hide -> resume
    env.setOsReducedMotion(false);
    launchActiveFixture(ctrl, { skipVeil: false });
    ctrl.step(125);
    assert.equal(ctrl.getState().tumbleActive, true);
    env.setOsReducedMotion(true);
    assert.equal(ctrl.getState().tumbleActive, false);
    env.setHidden(true);
    assert.equal(ctrl.getState().veiled, true, 'visibility hide veils synchronously');
    assert.equal(ctrl.renderer.getRenderStats().lastFrameCubeDraws, 0, 'zero cube draws while hidden');
    assert.equal(env.getAriaCells().length, 0, 'zero ARIA cells while hidden');
    env.setHidden(false);
    ctrl.act('resume');
    assert.equal(ctrl.getState().veiled, false);
    assert.equal(ctrl.getState().tumbleActive, false);
    assert.equal(ctrl.getState().idle, true);
  } finally {
    ctrl.destroy();
  }
});

test('W4-S2-09 (rig + render): direct setState(reduced) and rig.setMotionProfile(reduced) clear sweeps, stop idle rAF, and preserve reduced rim/Last Light/duplicate cues', async () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.REALTIME, startMs: 1000, epochStartMs: DEC12_NOON_EPOCH });
  const particles = createParticlePool({ clock: clk, motionProfile: 'full' });
  const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 72, ruleset: 'quartz', veinIndices: [1, 10], motionProfile: 'full' });
  rig.attachParticles(particles);

  // Trigger sweeps & finite FX in full motion
  rig.openFromPause();
  rig.triggerFrame1VeinGleam();
  rig.triggerBrassGleam();
  rig.triggerLastLightEntry([1, 10]);
  rig.setTraceChain([10, 5, 1]);
  rig.setTraceChain([10, 5]); // starts peel-back settling
  rig.triggerWordClaim({ path: [10, 5, 1, 2], wordLength: 4, isBridge: true, cubes: [{ idx: 10, x: 50, y: 50 }] });
  assert.equal(rig.isIdle(), false);
  assert.ok(particles.getActiveCount() > 0, 'particles active in full mode');

  // Switch live to reduced: sweeps & particles clear immediately, Last Light rim & static claim rim preserved
  rig.setMotionProfile('reduced');
  const fs = rig.getFrameState();
  assert.equal(fs.lastLightEnabled, true, 'Last Light state preserved');
  assert.equal(fs.lastLightRimAlpha, 1, 'Last Light rim snapped to solid 1.0');
  assert.equal(fs.brassGleamProgress, -1, 'Midway brass gleam sweep cleared');
  assert.equal(particles.getActiveCount(), 0, 'moving particles purged');
  const claimPose = rig.getCubePose(10);
  assert.equal(claimPose.rimSignal?.kind, 'reduced_claim_inner', 'reduced static claim rim preserved');
  assert.equal(claimPose.offsetX, 0, 'zero lateral shake in reduced');
  assert.equal(claimPose.bevelScaleX, 1, 'zero scale pop in reduced');

  // Advance past finite 200ms reduced rim -> completely idle
  rig.step(200);
  rig.step(50);
  assert.equal(rig.isIdle(), true, 'rig is idle after finite reduced rim');

  // Duplicate rejection in reduced mode preserves #2B2A27 double-outline with 0 hop
  rig.triggerRejection('already_claimed', [10, 5, 1, 2]);
  const dupPose = rig.getCubePose(10);
  assert.equal(dupPose.rimSignal?.kind, 'already_claimed_double');
  assert.equal(dupPose.offsetY, 0, 'zero hop on reduced duplicate');
  rig.step(150);
  assert.equal(rig.isIdle(), true);

  // Direct Canvas25D renderer: active tumble settled by setState({ motionProfile: 'reduced' }) cancels pending rAF
  const pendingRafs = new Map();
  let rafSeq = 1;
  let canceled = 0;
  const renderer = createTrayRenderer({
    canvas: makeMockCanvas(336, 336),
    clock: clk,
    rig,
    particles,
    gridSize: 4,
    faces: FIXTURE_4X4.faces,
    veinIndices: FIXTURE_4X4.veinIndices,
    motionProfile: 'full',
    raf: (cb) => { const id = rafSeq++; pendingRafs.set(id, cb); return id; },
    cancelRaf: (id) => { if (pendingRafs.delete(id)) canceled++; },
    createCanvas: (w, h) => makeMockCanvas(w, h),
  });
  let completed = 0;
  renderer.startTumble({ seed: 404, motionProfile: 'full', onComplete: () => { completed++; } });
  assert.equal(renderer.isTumbling(), true);
  assert.equal(pendingRafs.size, 1, 'rAF scheduled during live tumble');

  renderer.setState({ motionProfile: 'reduced' });
  assert.equal(renderer.isTumbling(), false, 'setState(reduced) finishes active 2.5D tumble');
  assert.equal(completed, 1, 'onComplete invoked strictly once');
  assert.equal(pendingRafs.size, 0, 'stale rAF cancelled immediately when idle');
  assert.ok(canceled >= 1, 'cancelAnimationFrame called');
  assert.equal(renderer.isIdle(), true);

  // Idempotent second call
  renderer.setState({ motionProfile: 'reduced' });
  assert.equal(completed, 1, 'no second onComplete');
  renderer.destroy();
});

test('W4-S2-09 regression: cancelTrayRotate() must not prune an active tray_tumble group before cancelTumble() runs', async () => {
  const { createAudioEngine } = await import('../src/js/audio.js');
  let nowSec = 0.5;
  const makeParam = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {},
  });
  const makeNode = () => ({
    gain: makeParam(),
    frequency: makeParam(),
    Q: makeParam(),
    pan: makeParam(),
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
  });
  const mockCtx = {
    get currentTime() { return nowSec; },
    state: 'running',
    sampleRate: 44100,
    destination: {},
    resume: () => Promise.resolve(),
    createGain: () => makeNode(),
    createOscillator: () => ({ ...makeNode(), type: 'sine' }),
    createBiquadFilter: () => ({ ...makeNode(), type: 'bandpass' }),
    createStereoPanner: () => makeNode(),
    createDynamicsCompressor: () => ({ ...makeNode(), threshold: makeParam(), knee: makeParam(), ratio: makeParam(), attack: makeParam(), release: makeParam() }),
    createWaveShaper: () => ({ ...makeNode(), curve: null, oversample: '2x' }),
    createConvolver: () => ({ ...makeNode(), buffer: null }),
    createBuffer: (ch, len, sr) => ({ numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ ...makeNode(), buffer: null, loop: false }),
  };

  const audio = createAudioEngine({
    createAudioContext: () => mockCtx,
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000 }),
  });
  audio.unlock();
  audio.playCue('tray_tumble', {
    gridSize: 4,
    ruleset: 'quartz',
    seed: 404,
    landingTimestampsMs: [355, 366, 371, 374, 379, 387, 390, 394],
    bounce2TimestampsMs: [457, 463, 469, 477, 481, 487],
  });
  assert.ok(audio.getDebugState().activeTumbleVoiceCount > 0, 'tray_tumble voices booked at t=0.5s');

  // Simulate wall-clock audio advancing past group.endSec (~1.14s) while visual flight is frozen mid-frame
  nowSec = 1.45;
  // applyMotionProfile('reduced') calls cancelTrayRotate() before skipActiveTumble() -> cancelTumble()
  const rotCancel = audio.cancelTrayRotate(12);
  assert.equal(rotCancel.cancelledEnvs, 0, 'no tray_rotate voices to cancel');
  const tumbleCancel = audio.cancelTumble(25, { silent: true });
  assert.ok(tumbleCancel.cancelledEnvs > 0, `cancelTumble must still silence the tray_tumble group (got ${tumbleCancel.cancelledEnvs})`);
  assert.equal(audio.getDebugState().activeTumbleVoiceCount, 0, 'activeTumbleVoiceCount is 0 after cancelTumble');
  audio.destroy();
});


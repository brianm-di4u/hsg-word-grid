// W3-B02 (W4-P-N03: w4p-late-warning) Node Regression Suite:
// Verifies RoundClockScheduler and main.js resolve expiry before presentation cues, use one common
// atomic time snapshot per wake, suppress overdue final_15s/final_5s warnings and stale last_light
// speech while preserving exact logical catch-up (Rival claims, Last-Light phase, scoring), keep
// timely 15s & 5s warnings and final-five timbre intact, auto-bank held QUART once (8 pts) excluding
// late Z, and respect lowTimeAlert=false, muted, reduced motion, Solo, Rival, and Daily modes.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock, RoundClockScheduler } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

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
  seed: 42,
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
  let state = 'running';
  const baseMs = clk.now();
  return {
    sampleRate: 44100,
    get currentTime() { return 1.0 + Math.max(0, clk.now() - baseMs) / 1000; },
    destination: { kind: 'destination' },
    get state() { return state; },
    resume() { state = 'running'; return Promise.resolve(); },
    suspend() { state = 'suspended'; return Promise.resolve(); },
    close() { state = 'closed'; return Promise.resolve(); },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (i) => chs[i] };
    },
    createGain() { const n = { kind: 'gain', gain: makeParam(1), connect() { return n; }, disconnect() {} }; return n; },
    createBiquadFilter() { const n = { kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return n; }, disconnect() {} }; return n; },
    createWaveShaper() { const n = { kind: 'shaper', curve: null, oversample: 'none', connect() { return n; }, disconnect() {} }; return n; },
    createDynamicsCompressor() { const n = { kind: 'comp', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25), connect() { return n; }, disconnect() {} }; return n; },
    createConvolver() { const n = { kind: 'convolver', buffer: null, normalize: true, connect() { return n; }, disconnect() {} }; return n; },
    createStereoPanner() { const n = { kind: 'panner', pan: makeParam(0), connect() { return n; }, disconnect() {} }; return n; },
    createOscillator() { const n = { kind: 'osc', type: 'sine', frequency: makeParam(440), connect(d) { return d; }, disconnect() {}, start() {}, stop() {} }; return n; },
    createBufferSource() { const n = { kind: 'source', buffer: null, loop: false, connect(d) { return d; }, disconnect() {}, start() {}, stop() {} }; return n; },
  };
}

function makeEnv(clk) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  function makeEl(tag = 'div', id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(), id, parentNode: null, children, hidden: false, disabled: false, value: '', _text: '',
      style: { _p: new Map(), setProperty(k, v) { this._p.set(k, String(v)); }, removeProperty(k) { this._p.delete(k); }, getPropertyValue(k) { return this._p.get(k) || ''; } },
      classList: {
        add(...cs) { for (const c of cs) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      get textContent() { return children.length ? children.map((c) => c.textContent).join('') : el._text; },
      set textContent(v) { children.length = 0; el._text = String(v ?? ''); },
      get firstChild() { return children[0] || null; },
      setAttribute(k, v) {
        const key = String(k), val = String(v);
        if (key === 'id') { el.id = val; byId.set(val, el); }
        else if (key === 'class') el.className = val;
        else if (key === 'hidden') { el.hidden = true; attrs.set('hidden', val); }
        else attrs.set(key, val);
      },
      getAttribute(k) { return k === 'id' ? (el.id || null) : k === 'hidden' ? (el.hidden ? '' : null) : (attrs.has(k) ? attrs.get(k) : null); },
      hasAttribute(k) { return k === 'hidden' ? el.hidden : attrs.has(k); },
      removeAttribute(k) { if (k === 'hidden') el.hidden = false; attrs.delete(k); },
      appendChild(ch) { ch.parentNode = el; children.push(ch); return ch; },
      replaceChildren(...ns) { for (const c of children) c.parentNode = null; children.length = 0; for (const n of ns) el.appendChild(n); },
      removeChild(ch) { const i = children.indexOf(ch); if (i >= 0) children.splice(i, 1); if (ch) ch.parentNode = null; return ch; },
      contains(t) { let cur = t; while (cur) { if (cur === el) return true; cur = cur.parentNode; } return false; },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = doc.body; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 336, bottom: 336, width: 336, height: 336 }; },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(evt) { const e = evt || {}; if (!e.target) e.target = el; for (const fn of [...(listeners.get(e.type) || [])]) fn(e); return !e.defaultPrevented; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => { for (const ch of n.children || []) { if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch); walk(ch); } };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    if (id) byId.set(id, el);
    return el;
  }
  const root = makeEl('div', 'game-root');
  const stage = makeEl('div', 'sluice-stage');
  const canvas = Object.assign(makeEl('canvas', 'sluice-canvas'), makeMockCanvas(336, 336));
  const ariaMount = makeEl('div', 'aria-grid-mount');
  stage.appendChild(canvas);
  stage.appendChild(ariaMount);
  root.appendChild(stage);
  for (const id of [
    'hud-timer-val', 'hud-timer-box', 'hud-score', 'hud-words', 'hud-rank-delta', 'hud-rank-bar', 'hud-rival-claims',
    'hud-hourglass-time', 'trace-preview', 'trace-word', 'trace-badge', 'trace-points', 'trace-pill',
    'sr-status', 'sr-alert', 'assay-heading', 'assay-summary-score', 'assay-summary-rank', 'btn-share-score',
  ]) root.appendChild(makeEl('div', id));

  const doc = {
    hidden: false, documentElement: makeEl('html'), body: makeEl('body'), activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    querySelector: (sel) => root.querySelector(sel),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(evt) { const e = evt || {}; if (!e.target) e.target = doc.activeElement || doc.body; for (const fn of [...(docListeners.get(e.type) || [])]) fn(e); return !e.defaultPrevented; },
  };
  doc.body.appendChild(root);
  doc.activeElement = doc.body;

  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, __TEST__: true,
    location: { search: '?art=0&quality=25d', protocol: 'http:', origin: 'http://localhost', href: 'http://localhost/' },
    AudioContext: function MockAC() { return makeMockAudioContext(clk); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(evt) { for (const fn of [...(winListeners.get(evt.type) || [])]) fn(evt); },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
  };
  return { doc, win, $: (id) => byId.get(id) };
}

function makeKeyEvt(key, extra = {}) {
  const evt = { type: 'keydown', key, code: extra.code || '', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
  return evt;
}

test('W4-P-N03 scheduler unit (prosecutor late probe): suppresses overdue final_15s/final_5s in RoundClockScheduler, uses single atomic snapshot & marks overdue last_light superseded', () => {
  // Exact wf-4/prosecutor-model.mjs late(ms) harness
  function runLate(ms, initialElapsedMs = 164900) {
    let now = 0;
    let next = null;
    const clock = { now: () => now, setTimeout(fn) { next = fn; return 1; }, clearTimeout() { next = null; } };
    const sched = new RoundClockScheduler(clock);
    const events = [];
    sched.start({
      durationMs: 180000,
      initialElapsedMs,
      onActBoundary: (ev) => events.push({ kind: 'boundary', id: ev.id, remainingMs: ev.remainingMs, wholeSec: ev.wholeSec, superseded: ev.superseded }),
      onSecondTick: (ev) => events.push({ kind: 'tick', wholeSec: ev.wholeSec, remainingMs: ev.remainingMs }),
      onExpire: (ev) => events.push({ kind: 'expire', remainingMs: ev.remainingMs }),
    });
    now = ms;
    next();
    sched.destroy();
    return events;
  }

  // 15.1s -> 13.6s (+1500ms): ZERO final_15s boundary emitted, ONLY wholeSec=14 tick
  const at1500 = runLate(1500);
  assert.equal(at1500.filter((e) => e.kind === 'boundary' && e.id === 'final_15s').length, 0, `late(1500) MUST NOT emit overdue final_15s (got ${JSON.stringify(at1500)})`);
  assert.deepEqual(at1500, [{ kind: 'tick', wholeSec: 14, remainingMs: 13600 }], 'late(1500) emits only current second 14');

  // 15.1s -> 4.9s (+10200ms): ZERO final_15s, ONE current final_5s (superseded=false) + wholeSec=5 tick from SAME remainingMs=4900 snapshot
  const at10200 = runLate(10200);
  assert.equal(at10200.filter((e) => e.kind === 'boundary' && e.id === 'final_15s').length, 0, 'late(10200) suppresses overdue final_15s');
  assert.deepEqual(at10200, [
    { kind: 'boundary', id: 'final_5s', remainingMs: 4900, wholeSec: 5, superseded: false },
    { kind: 'tick', wholeSec: 5, remainingMs: 4900 },
  ], 'late(10200) emits only current final_5s and wholeSec=5 from one snapshot');

  // 15.1s -> 0.0s (+15100ms): ONLY expire, ZERO overdue boundaries or ticks
  const at15100 = runLate(15100);
  assert.deepEqual(at15100, [{ kind: 'expire', remainingMs: 0 }], 'late(15100) emits ONLY expire with zero overdue warnings');

  // 31.0s -> 28.5s (+2500ms): last_light still emits for logical phase catch-up, marked superseded=true because wholeSec=29 < 30
  const atOverdueLL = runLate(2500, 149000);
  assert.deepEqual(atOverdueLL, [
    { kind: 'boundary', id: 'last_light', remainingMs: 28500, wholeSec: 29, superseded: true },
    { kind: 'tick', wholeSec: 29, remainingMs: 28500 },
  ], 'overdue last_light keeps logical catch-up with superseded:true so stale 30s speech is suppressed');

  // Common atomic snapshot even if clock.now() ticks forward during onActBoundary callback!
  {
    let now = 0;
    let next = null;
    const clock = { now: () => now, setTimeout(fn) { next = fn; return 1; }, clearTimeout() { next = null; } };
    const sched = new RoundClockScheduler(clock);
    const seenRem = [];
    sched.start({
      durationMs: 180000,
      initialElapsedMs: 164900,
      onActBoundary: (ev) => {
        seenRem.push(['boundary', ev.id, ev.remainingMs, ev.wholeSec]);
        now += 1200; // simulate real wall-clock drift during callback!
      },
      onSecondTick: (ev) => seenRem.push(['tick', ev.wholeSec, ev.remainingMs]),
    });
    now = 100; // exact 15.0s wake
    next();
    sched.destroy();
    assert.deepEqual(seenRem, [
      ['boundary', 'final_15s', 15000, 15],
      ['tick', 15, 15000],
    ], 'onActBoundary and onSecondTick share ONE atomic time snapshot within a single wake');
  }
});

test('W4-P-N03 / w4p-late-warning controller: Solo, Rival & Daily late wakes (13.6s, 4.9s, 0s), timely 15s/5s controls, held QUART vs late Z, alert-off, muted & reduced', async () => {
  const dict = await getDict();

  function boot(opts = {}) {
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000, initialEpochMs: DEC12_NOON_EPOCH });
    const env = makeEnv(clk);
    const storageBackend = opts.storageBackend || makeMemoryStorage();
    const ctrl = createGameController({
      document: env.doc, window: env.win, clock: clk, storageBackend, dict,
      cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
      createCanvas: (w, h) => makeMockCanvas(w, h),
    });
    ctrl.audio.unlock();
    return { clk, env, ctrl, storageBackend };
  }

  function injectLateWake(clk, ctrl, deltaMs) {
    const startNow = clk.now();
    const origNow = clk.now.bind(clk);
    // Advance clock directly without firing intermediate timers, then invoke single delayed wake!
    clk.now = () => startNow + deltaMs;
    try {
      ctrl.scheduler._tickAndReschedule();
    } finally {
      clk.now = origNow;
    }
  }

  // ── 1. Solo, Rival (Boone), and Daily: 15.1s -> 13.6s, 15.1s -> 4.9s, and 15.1s -> 0.0s with held QUART + late Z ──
  for (const mode of ['solo', 'rival', 'daily']) {
    // A. Delayed wake 15.1s -> 13.6s: HUD reads 0:14, 1 current tick (sec=14, finalFive=false), ZERO stale 15s speech
    {
      const { clk, env, ctrl } = boot();
      try {
        ctrl.hooks.act('setForcedBoard', {
          ...FIXTURE_4X4, mode, ruleset: 'quartz', durationSec: 180, rivalId: 'boone', dailyDate: '2026-12-12', startActive: true,
        });
        ctrl.hooks.act('setTimeRemaining', 15100);
        ctrl.hooks.clearAudioLog();
        const speechBefore = ctrl.ariaGrid.getAnnouncer().getLog().length;

        injectLateWake(clk, ctrl, 1500);

        const speech = ctrl.ariaGrid.getAnnouncer().getLog().slice(speechBefore).map((e) => e.text);
        const escs = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'last_light_escapement');
        assert.equal(env.$('hud-timer-val').textContent, '0:14', `[${mode}] 13.6s wake HUD reads 0:14`);
        assert.equal(escs.length, 1, `[${mode}] 13.6s wake requests at most 1 current tick (got ${escs.length})`);
        assert.equal(escs[0].meta?.finalFive, false, `[${mode}] sec=14 tick is normal cadence (not finalFive)`);
        assert.equal(speech.filter((m) => /15 seconds/i.test(m)).length, 0, `[${mode}] ZERO stale 15-second speech at 13.6s (got ${JSON.stringify(speech)})`);
      } finally {
        ctrl.destroy();
      }
    }

    // B. Delayed wake 15.1s -> 4.9s: HUD reads 0:05, 1 final-five tick, 5s speech once, ZERO stale 15s, Rival claims caught up
    {
      const { clk, env, ctrl } = boot();
      try {
        ctrl.hooks.act('setForcedBoard', {
          ...FIXTURE_4X4, mode, ruleset: 'quartz', durationSec: 180, rivalId: 'boone', dailyDate: '2026-12-12', startActive: true,
        });
        ctrl.hooks.act('setTimeRemaining', 15100);
        const claimsBefore = ctrl.hooks.getState().rivalClaims;
        ctrl.hooks.clearAudioLog();
        const speechBefore = ctrl.ariaGrid.getAnnouncer().getLog().length;

        injectLateWake(clk, ctrl, 10200);

        const speech = ctrl.ariaGrid.getAnnouncer().getLog().slice(speechBefore).map((e) => e.text);
        const escs = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'last_light_escapement');
        assert.equal(env.$('hud-timer-val').textContent, '0:05', `[${mode}] 4.9s wake HUD reads 0:05`);
        assert.equal(escs.length, 1, `[${mode}] 4.9s wake emits strictly 1 current tick (got ${escs.length})`);
        assert.equal(escs[0].meta?.finalFive, true, `[${mode}] 4.9s wake preserves final-five timbre`);
        assert.equal(speech.filter((m) => /15 seconds/i.test(m)).length, 0, `[${mode}] ZERO stale 15s speech at 4.9s`);
        assert.equal(speech.filter((m) => /5 seconds/i.test(m)).length, 1, `[${mode}] current 5s speech fires once at 4.9s`);
        if (mode === 'rival') {
          assert.ok(ctrl.hooks.getState().rivalClaims >= claimsBefore, 'Rival claim count stays monotonic/caught up');
        }
      } finally {
        ctrl.destroy();
      }
    }

    // C. Delayed wake 15.1s -> 0.0s with held QUART + late Z: QUART earns 8 once, late Z excluded, 1 resolve, 1 time-up, 0 overdue warnings
    {
      const { clk, env, ctrl } = boot();
      try {
        ctrl.hooks.act('setForcedBoard', {
          ...FIXTURE_4X4, mode, ruleset: 'quartz', durationSec: 180, rivalId: 'boone', dailyDate: '2026-12-12', startActive: true,
        });
        ctrl.hooks.act('setTimeRemaining', 15100);
        ctrl.hooks.act('typeWord', { word: 'QUART', submit: false });
        assert.equal(ctrl.hooks.getState().activeWord, 'QUART', `[${mode}] QUART held before deadline`);
        ctrl.hooks.clearAudioLog();
        const speechBefore = ctrl.ariaGrid.getAnnouncer().getLog().length;

        // Jump past zero without firing timer; first dispatch late 'Z' key (must trigger immediate expiry & exclude Z!)
        const startNow = clk.now();
        const origNow = clk.now.bind(clk);
        clk.now = () => startNow + 15100;
        const lateZ = makeKeyEvt('z');
        env.doc.dispatchEvent(lateZ);
        // Also invoke delayed scheduler wake to verify complete idempotency (zero duplicate resolve/warnings!)
        ctrl.scheduler._tickAndReschedule();
        clk.now = origNow;

        const speech = ctrl.ariaGrid.getAnnouncer().getLog().slice(speechBefore).map((e) => e.text);
        const log = ctrl.hooks.getAudioLog();
        assert.equal(lateZ.defaultPrevented, true, `[${mode}] late Z at zero is blocked`);
        assert.equal(ctrl.hooks.getState().score, 8, `[${mode}] held QUART earns 8 once (late Z excluded)`);
        assert.equal(ctrl.hooks.getState().wordCount, 1, `[${mode}] single auto-banked word`);
        assert.equal(log.filter((e) => e.cue === 'round_end_resolve').length, 1, `[${mode}] exactly 1 round_end_resolve`);
        assert.equal(log.filter((e) => e.cue === 'last_light_escapement').length, 0, `[${mode}] ZERO overdue escapement ticks at zero`);
        assert.equal(speech.filter((m) => /15 seconds|5 seconds/i.test(m)).length, 0, `[${mode}] ZERO overdue 15s/5s warnings at zero`);
        assert.equal(speech.filter((m) => /time is up/i.test(m)).length, 1, `[${mode}] exactly 1 time-up announcement`);
      } finally {
        ctrl.destroy();
      }
    }
  }

  // ── 2. Timely 15s and 5s controls, plus overdue Last-Light (31s -> 28.5s) ──
  {
    const { clk, env, ctrl } = boot();
    try {
      ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
      ctrl.hooks.act('setTimeRemaining', 15100);
      ctrl.hooks.clearAudioLog();
      const sp0 = ctrl.ariaGrid.getAnnouncer().getLog().length;
      clk.advance(100); // exact 15.0s timely wake
      const sp15 = ctrl.ariaGrid.getAnnouncer().getLog().slice(sp0).map((e) => e.text);
      const esc15 = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'last_light_escapement');
      assert.equal(env.$('hud-timer-val').textContent, '0:15', 'timely 15s control HUD reads 0:15');
      assert.equal(esc15.length, 1, 'timely 15s control emits exactly 1 escapement tick');
      assert.equal(esc15[0].meta?.finalFive, false, 'timely 15s tick has finalFive=false');
      assert.equal(sp15.filter((m) => /15 seconds/i.test(m)).length, 1, 'timely 15s control announces 15 seconds once');

      ctrl.hooks.act('setTimeRemaining', 5100);
      ctrl.hooks.clearAudioLog();
      const sp1 = ctrl.ariaGrid.getAnnouncer().getLog().length;
      clk.advance(100); // exact 5.0s timely wake
      const sp5 = ctrl.ariaGrid.getAnnouncer().getLog().slice(sp1).map((e) => e.text);
      const esc5 = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'last_light_escapement');
      assert.equal(env.$('hud-timer-val').textContent, '0:05', 'timely 5s control HUD reads 0:05');
      assert.equal(esc5.length, 1, 'timely 5s control emits exactly 1 final-five tick');
      assert.equal(esc5[0].meta?.finalFive, true, 'timely 5s tick has finalFive=true');
      assert.equal(sp5.filter((m) => /5 seconds/i.test(m)).length, 1, 'timely 5s control announces 5 seconds once');

      // Overdue Last-Light (31.0s -> 28.5s): phase & music catch up, HUD reads 0:29, ZERO stale 30s speech
      ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
      ctrl.hooks.act('setTimeRemaining', 31000);
      ctrl.hooks.clearAudioLog();
      const spLL0 = ctrl.ariaGrid.getAnnouncer().getLog().length;
      injectLateWake(clk, ctrl, 2500); // 28.5s left -> HUD 0:29
      const spLL = ctrl.ariaGrid.getAnnouncer().getLog().slice(spLL0).map((e) => e.text);
      assert.equal(ctrl.hooks.getState().isLastLight, true, 'overdue last_light still updates logical phase');
      assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_LAST_LIGHT', 'overdue last_light still switches music state');
      assert.equal(env.$('hud-timer-val').textContent, '0:29', '28.5s wake HUD reads 0:29');
      assert.equal(spLL.filter((m) => /30 seconds/i.test(m)).length, 0, 'ZERO stale 30s speech when waking at 28.5s');
    } finally {
      ctrl.destroy();
    }
  }

  // ── 3. Low-time alerts OFF, Muted, and Reduced motion ──
  {
    const { clk, env, ctrl } = boot();
    try {
      ctrl.storage.updateSettings({ audio: { lowTimeAlert: false } });
      ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
      ctrl.hooks.act('setTimeRemaining', 15100);
      ctrl.hooks.clearAudioLog();
      const sp0 = ctrl.ariaGrid.getAnnouncer().getLog().length;
      injectLateWake(clk, ctrl, 10200); // 4.9s left
      assert.equal(env.$('hud-timer-val').textContent, '0:05');
      assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.cue === 'last_light_escapement').length, 0, 'lowTimeAlert=false suppresses escapement audio');
      assert.equal(ctrl.ariaGrid.getAnnouncer().getLog().slice(sp0).filter((e) => /5 seconds/i.test(e.text)).length, 1, 'lowTimeAlert=false still keeps accessible 5s speech');

      // Muted + Reduced motion parity at 4.9s and 0s
      ctrl.storage.updateSettings({ audio: { lowTimeAlert: true } });
      ctrl.audio.setMuted(true);
      ctrl.hooks.act('setMotion', 'reduced');
      ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
      ctrl.hooks.act('setTimeRemaining', 15100);
      ctrl.hooks.act('typeWord', { word: 'QUART', submit: false });
      ctrl.hooks.clearAudioLog();
      injectLateWake(clk, ctrl, 15100);
      assert.equal(ctrl.hooks.getState().score, 8, 'muted + reduced auto-banks QUART for 8 once');
      const resolveEv = ctrl.hooks.getAudioLog().find((e) => e.cue === 'round_end_resolve');
      assert.ok(resolveEv && resolveEv.muted === true && resolveEv.gain === 0, 'muted suppresses sound cleanly while preserving settlement');
    } finally {
      ctrl.destroy();
    }
  }
});

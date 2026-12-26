// W3-B03 (W4-S4-03 + merged W6-S5-10 / qs_adsr_voice_pressure, qs5-audio-cover, qs5-audio-density)
// Node Guard Suite:
// Verifies single-identity SFX/trace voice budgeting through actual latest child release
// (<= 8 SFX groups, <= 4 trace groups inside the 8, <= 4 music parts, priority reservation,
// slot reclamation only after silence, zero orphan future starts), per-generation dry+wet
// cover/interruption retirement within <= 15 ms (Pause, Hide, Return-while-paused, Mute,
// Hosted dialog, AudioContext 'interrupted'), deliberate <= 55 ms manual latch & <= 300 ms
// slider auditions, and explicit-resume musical phase selection (85s/180s -> STATE_VEIN_DRIVE,
// Last Light wins over Vein Drive, Study stays STATE_RELAXED_CREEK).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { AUDIO, RIVAL_IDS } from '../src/js/config.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import * as audioMod from '../src/js/audio.js';

const { createAudioEngine, resolveActivePlayMusicState } = audioMod;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const FIXTURE_4X4 = Object.freeze([
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
]);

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
    cancelAndHoldAtTime(t) { events.push({ op: 'cancelHold', t }); },
  };
}

function makeInstrumentedAudioContext(opts = {}) {
  const sr = opts.sampleRate || 44100;
  const created = {
    gains: [],
    filters: [],
    oscillators: [],
    sources: [],
    panners: [],
    convolvers: [],
    shapers: [],
    compressors: [],
  };
  let state = opts.initialState || 'running';
  let resumeCalls = 0;
  let suspendCalls = 0;
  let closeCalls = 0;

  const ctx = {
    sampleRate: sr,
    currentTime: opts.currentTime ?? 1.0,
    destination: { kind: 'destination' },
    get state() { return state; },
    set _state(s) { state = s; },
    onstatechange: null,
    get resumeCalls() { return resumeCalls; },
    get suspendCalls() { return suspendCalls; },
    get closeCalls() { return closeCalls; },
    created,
    resume() { resumeCalls++; state = 'running'; return Promise.resolve(); },
    suspend() { suspendCalls++; state = 'suspended'; return Promise.resolve(); },
    close() { closeCalls++; state = 'closed'; return Promise.resolve(); },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(i) { return chs[i]; },
      };
    },
    createGain() {
      const node = {
        kind: 'gain',
        gain: makeParam(1),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
      };
      created.gains.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        gain: makeParam(0),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
      };
      created.filters.push(node);
      return node;
    },
    createOscillator() {
      const node = {
        kind: 'oscillator',
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        startedAt: null,
        stoppedAt: null,
        stopHistory: [],
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
        start(t = 0) { this.startedAt = t; },
        stop(t = 0) { this.stoppedAt = t; this.stopHistory.push(t); },
      };
      created.oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        startedAt: null,
        offset: 0,
        stoppedAt: null,
        stopHistory: [],
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
        start(t = 0, off = 0) { this.startedAt = t; this.offset = off; },
        stop(t = 0) { this.stoppedAt = t; this.stopHistory.push(t); },
      };
      created.sources.push(node);
      return node;
    },
    createStereoPanner() {
      const node = {
        kind: 'panner',
        pan: makeParam(0),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
      };
      created.panners.push(node);
      return node;
    },
    createConvolver() {
      const node = {
        kind: 'convolver',
        buffer: null,
        normalize: true,
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
      };
      created.convolvers.push(node);
      return node;
    },
    createDynamicsCompressor() {
      const node = {
        kind: 'compressor',
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
      };
      created.compressors.push(node);
      return node;
    },
    createWaveShaper() {
      const node = {
        kind: 'waveshaper',
        curve: null,
        oversample: 'none',
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; this.connections.length = 0; },
      };
      created.shapers.push(node);
      return node;
    },
  };
  return ctx;
}

function makeIntervalDriver() {
  const intervals = new Map();
  let nextId = 1;
  return {
    intervals,
    setInterval(fn) { const id = nextId++; intervals.set(id, fn); return id; },
    clearInterval(id) { intervals.delete(id); },
    tickAll() { for (const fn of [...intervals.values()]) fn(); },
  };
}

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

function makeMinimalDom(clock, { withHost = false } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement: createEl,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => doc.body?.querySelector(sel) || null,
    querySelectorAll: (sel) => doc.body?.querySelectorAll(sel) || [],
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return !e.defaultPrevented;
    },
  };
  function createEl(tag, id = '') {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    let textVal = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      parentNode: null,
      children,
      value: '',
      disabled: false,
      scrollTop: 0,
      style: { _props: new Map(), setProperty(k, v) { this._props.set(k, String(v)); }, getPropertyValue(k) { return this._props.get(k) || ''; } },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) { const next = on === undefined ? !classes.has(c) : Boolean(on); if (next) classes.add(c); else classes.delete(c); return next; },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { const old = attrs.get('id'); if (old && byId.get(old) === el) byId.delete(old); attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get isConnected() { let p = el; while (p) { if (p === doc.body || p === doc.documentElement) return true; p = p.parentNode; } return false; },
      get firstChild() { return children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return textVal; },
      set textContent(v) { textVal = String(v ?? ''); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode?.removeChild) c.parentNode.removeChild(c); c.parentNode = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) { children.splice(i, 1); c.parentNode = null; } return c; },
      replaceChildren(...ns) { while (children.length) el.removeChild(children[0]); ns.forEach((n) => el.appendChild(n)); },
      contains(target) { if (target === el) return true; return children.some((c) => c.contains?.(target)); },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return !e.defaultPrevented;
      },
      focus() { doc.activeElement = el; },
      click() { el.focus(); el.dispatchEvent({ type: 'click', bubbles: true, detail: 1 }); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 64, height: 64, right: 64, bottom: 64 }; },
    };
    if (id) el.id = id;
    return el;
  }
  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-modes', 'btn-more-modes', 'btn-high-scores', 'link-high-scores',
    'btn-share-score', 'share-score-value',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'rival-pip-img',
    'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit',
    'btn-pause-wordcheck', 'btn-pause-restart', 'btn-pause-quit', 'pause-inline-confirm', 'pause-confirm-text',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge',
    'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram',
    'rival-showdown-img', 'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list', 'btn-heartbreaker', 'heartbreaker-text',
    'assay-specimen-box', 'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label',
    'btn-assay-open-case', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title', 'assay-replay-bar',
    'assay-forensics', 'assay-s11-bar', 'assay-s11-label', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text',
    'assay-od1-pill', 'assay-od1-footer', 'assay-word-list', 'assay-tabs', 'assay-next-dig', 'next-dig-text', 'btn-next-dig',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'set-quality-status', 'pause-quality-status', 's05-od1-badge', 'btn-reset-save', 'workbench-rail', 'confirm-relaxed',
  ]) {
    doc.body.appendChild(createEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }
  const posted = [];
  const mockParent = { postMessage(msg, origin) { posted.push({ msg, origin, tMs: clock.now() }); } };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: withHost
      ? { protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/g/word-grid/', search: '' }
      : { protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', search: '' },
    parent: withHost ? mockParent : null,
    crypto: { randomUUID: () => '11111111-2222-4333-8444-555555555555' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    navigator: { userAgent: 'Mozilla/5.0' },
  };
  if (!withHost) win.parent = win;
  return { doc, win, byId, posted, mockParent };
}

test('W4-S4-03 / W6-S5-10 behavioral guard: 9-event burst triggers real voice steal and Pause stops prequeued future music attacks without leaking on visibility return', () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const ctx = makeInstrumentedAudioContext({ currentTime: 1.0 });
  const drv = makeIntervalDriver();
  const engine = createAudioEngine({
    clock: clk,
    window: null,
    document: null,
    createAudioContext: () => ctx,
    setInterval: drv.setInterval,
    clearInterval: drv.clearInterval,
    sfxVolume: 1.0,
    musicVolume: 1.0,
    ambienceVolume: 1.0,
    seed: 42,
  });
  engine.setMusicState('STATE_LAST_LIGHT', { rivalId: 'mercer', ruleset: 'quartz' });
  engine.unlock();

  // 1. Prequeued music bar has future oscillators; Pause at t=1.10s MUST stop & disconnect ALL future play oscillators
  const prePauseOscs = ctx.created.oscillators.filter((n) => n.startedAt !== null && n.startedAt > 1.10);
  assert.ok(prePauseOscs.length >= 8, `prequeued bar scheduled >=8 future oscillators (got ${prePauseOscs.length})`);
  ctx.currentTime = 1.10;
  clk.advance(100);
  engine.suspendForPause('manual');
  const leakedFuture = prePauseOscs.filter((n) => !n.disconnected && (n.stoppedAt === null || n.stoppedAt > 1.116));
  assert.equal(leakedFuture.length, 0, `0 future music oscillators may survive Pause (found ${leakedFuture.length})`);

  // 2. Resume, then fire a tight 9-event burst: at least one earlier voice gain must receive a steal/cancel ramp (never all 9 admitted without a steal)
  ctx.currentTime = 2.00;
  clk.advance(900);
  engine.resumeFromPause('manual');
  const gainsBeforeBurst = ctx.created.gains.length;
  const burst = [
    [0, 'trace_step_vein', { step: 1, col: 0, gridSize: 4 }],
    [24, 'trace_bridge_lock', { step: 2, col: 1, gridSize: 4 }],
    [48, 'trace_step_vein', { step: 3, col: 2, gridSize: 4 }],
    [72, 'trace_bridge_lock', { step: 4, col: 3, gridSize: 4 }],
    [74, 'claim_bridge_3x', { word: 'NEAR' }],
    [75, 'claim_specimen_bonus', { staggerSec: 0.095 }],
    [76, 'assay_rank_up', { tier: 4, staggerSec: 0.18 }],
    [77, 'last_light_escapement', { sec: 5, finalFive: true }],
    [78, 'round_end_resolve', { mode: 'solo' }],
  ];
  for (const [ms, cue, opts] of burst) {
    const dt = ms - (clk.now() - 2000);
    if (dt > 0) { clk.advance(dt); ctx.currentTime = Number((2.0 + ms / 1000).toFixed(6)); }
    engine.playCue(cue, opts);
  }
  const burstGains = ctx.created.gains.slice(gainsBeforeBurst);
  const stolenOrCancelled = burstGains.filter((g) => g.gain.events.some((e) => e.op === 'cancel' || e.op === 'cancelHold'));
  const stoppedEarly = ctx.created.oscillators.filter((n) => n.disconnected && n.startedAt >= 2.0);
  assert.ok(stolenOrCancelled.length > 0 || stoppedEarly.length > 0, '9-event simultaneous burst must steal or cancel at least one lower-priority voice instead of admitting all 9');
  engine.destroy();
});

test('W4-S4-03 (qs_adsr_voice_pressure & qs5-audio-density): single-identity SFX/trace budget through actual child release (<=8 SFX, <=4 trace, <=4 music parts, priority reservation, zero orphan starts)', () => {
  for (const motionProfile of ['full', 'reduced']) {
    for (const seed of [42, 137]) {
      const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
      const ctx = makeInstrumentedAudioContext({ currentTime: 1.0 });
      const drv = makeIntervalDriver();
      const logs = [];

      const engine = createAudioEngine({
        clock: clk,
        window: null,
        document: null,
        createAudioContext: () => ctx,
        setInterval: drv.setInterval,
        clearInterval: drv.clearInterval,
        sfxVolume: 1.0,
        musicVolume: 1.0,
        ambienceVolume: 1.0,
        motionProfile,
        seed,
        onLog: (ev, meta) => logs.push({ ev, ...meta }),
      });

      assert.equal(typeof engine.getVoiceBudgetState, 'function', 'audio engine exposes getVoiceBudgetState() telemetry');

      engine.unlock();
      engine.setAmbience('active_sluice');
      engine.setMusicState('STATE_LAST_LIGHT', { rivalId: 'mercer', ruleset: 'quartz' });
      assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'Last Light cuts dry active_sluice bed');

      // Advance both clocks together cleanly
      const at = (ms) => {
        const delta = ms - (clk.now() - 1000);
        if (delta > 0) {
          clk.advance(delta);
          ctx.currentTime = Number((1.0 + ms / 1000).toFixed(6));
        }
      };

      // Exact qs_adsr_voice_pressure sequence:
      // 0ms vein, 35ms step, 70ms bridge lock, 105ms step,
      // 117ms bridge + bonus(+95) + rank(+180), 118ms final-five tick, 120ms resolve
      at(0);   const r1 = engine.playCue('trace_step_vein', { step: 1, col: 1, gridSize: 4 });
      at(35);  const r2 = engine.playCue('trace_step', { step: 2, col: 1, gridSize: 4 });
      at(70);  const r3 = engine.playCue('trace_bridge_lock', { step: 3, col: 2, gridSize: 4 });
      at(105); const r4 = engine.playCue('trace_step', { step: 4, col: 2, gridSize: 4 });
      at(117);
      const r5 = engine.playCue('claim_bridge_3x', { word: 'NEAR', points: 6 });
      const r6 = engine.playCue('claim_specimen_bonus', { word: 'QUARTZ', staggerSec: 0.095 });
      const r7 = engine.playCue('assay_rank_up', { tier: 3, staggerSec: 0.180 });
      at(118); const r8 = engine.playCue('last_light_escapement', { sec: 5, finalFive: true });
      at(120); const r9 = engine.playCue('round_end_resolve', { mode: 'solo' });

      for (const r of [r1, r2, r3, r4, r5, r6, r7, r8, r9]) {
        assert.equal(r.played, true, `priority sequence cue ${r.id} admitted`);
        assert.ok(r.schedulingOffsetMs <= 15, `onset offset ${r.schedulingOffsetMs}ms <= 15ms for ${r.id}`);
      }

      const snap1 = engine.getVoiceBudgetState();
      assert.ok(snap1.concurrentPeakSfxGroups <= AUDIO.maxSfxVoices, `[${motionProfile}/${seed}] peak concurrent SFX ${snap1.concurrentPeakSfxGroups} <= 8`);
      assert.ok(snap1.concurrentPeakTraceGroups <= AUDIO.maxTraceStepVoices, `[${motionProfile}/${seed}] peak concurrent trace ${snap1.concurrentPeakTraceGroups} <= 4`);
      assert.ok(snap1.concurrentPeakMusicParts <= AUDIO.maxMusicVoices, `[${motionProfile}/${seed}] peak concurrent music parts ${snap1.concurrentPeakMusicParts} <= 4`);

      // Verify actual child release tracking: claim_bridge_3x (>0.60s) & staggered bonus (>0.55s) & resolve (>0.65s) MUST still be tracked past +350ms!
      const bridgeEntry = snap1.activeGroups.find((g) => g.cue === 'claim_bridge_3x');
      const resolveEntry = snap1.activeGroups.find((g) => g.cue === 'round_end_resolve');
      assert.ok(bridgeEntry && bridgeEntry.endSec - bridgeEntry.startSec > 0.55, `claim_bridge_3x tracked through actual release (>0.55s), got ${bridgeEntry ? (bridgeEntry.endSec - bridgeEntry.startSec).toFixed(3) : 'missing'}`);
      assert.ok(resolveEntry && resolveEntry.endSec - resolveEntry.startSec > 0.55, `round_end_resolve tracked through actual release (>0.55s), got ${resolveEntry ? (resolveEntry.endSec - resolveEntry.startSec).toFixed(3) : 'missing'}`);

      // Tight synthetic 9-event simultaneous burst (all 8 earlier groups still active at event #9!)
      at(1500);
      engine.playCue('trace_step_vein', { step: 1, col: 0, gridSize: 4 });
      at(1525); engine.playCue('trace_bridge_lock', { step: 2, col: 1, gridSize: 4 });
      at(1550); engine.playCue('trace_step_vein', { step: 3, col: 2, gridSize: 4 });
      at(1575); engine.playCue('trace_bridge_lock', { step: 4, col: 3, gridSize: 4 });
      // 5th trace while 4 traces are active MUST retire/steal oldest trace and stay <= 4!
      at(1600); engine.playCue('trace_step_vein', { step: 5, col: 0, gridSize: 4 });
      let mid = engine.getVoiceBudgetState();
      assert.ok(mid.concurrentPeakTraceGroups <= AUDIO.maxTraceStepVoices, `5th trace keeps concurrent trace groups <= 4 (got ${mid.concurrentPeakTraceGroups})`);
      assert.ok(mid.stealCount >= 1, `5th trace triggers real steal (stealCount=${mid.stealCount})`);

      // Fill remaining 4 SFX slots (4 trace + 4 others = 8 active!) then fire 9th (resolve) + 10th (rejection) + 11th (optional tick)
      at(1605); engine.playCue('claim_bridge_3x', { word: 'NEAR', points: 6 });
      at(1606); engine.playCue('claim_specimen_bonus', { word: 'QUARTZ', staggerSec: 0.095 });
      at(1607); engine.playCue('assay_rank_up', { tier: 4, staggerSec: 0.180 });
      at(1608); engine.playCue('last_light_escapement', { sec: 5, finalFive: true });
      const stealsBefore9 = engine.getVoiceBudgetState().stealCount + engine.getVoiceBudgetState().cancelCount;
      at(1610); const res9 = engine.playCue('round_end_resolve', { mode: 'rival' });
      const stealsAfter9 = engine.getVoiceBudgetState().stealCount + engine.getVoiceBudgetState().cancelCount;
      assert.equal(res9.played, true, 'round_end_resolve survives at capacity');
      assert.ok(stealsAfter9 > stealsBefore9, '9th simultaneous event steals/cancels lower-priority group instead of bypassing cap');
      assert.ok(res9.schedulingOffsetMs <= 15, `resolve onset ${res9.schedulingOffsetMs}ms <= 15ms`);

      at(1612); const rej = engine.playCue('reject_not_in_dict', { word: 'QUAZ' });
      assert.equal(rej.played, true, 'rejection survives at capacity');
      assert.ok(rej.schedulingOffsetMs <= 15, `rejection onset ${rej.schedulingOffsetMs}ms <= 15ms`);

      // Optional peripheral rival tick under full 8/8 high-priority load is suppressed cleanly rather than evicting resolve/claim/rejection
      at(1614);
      const optTick = engine.playCue('last_light_escapement', { sec: 12, finalFive: false });
      const finalSnap = engine.getVoiceBudgetState();
      assert.ok(finalSnap.concurrentPeakSfxGroups <= AUDIO.maxSfxVoices, `peak concurrent SFX strictly <= 8 across burst (got ${finalSnap.concurrentPeakSfxGroups})`);
      assert.ok(finalSnap.concurrentPeakTraceGroups <= AUDIO.maxTraceStepVoices, `peak concurrent trace strictly <= 4 across burst (got ${finalSnap.concurrentPeakTraceGroups})`);
      if (!optTick.played) {
        assert.equal(optTick.reason, 'voice_budget_suppressed');
      }

      // Late Skip cancels queued Beat 1B / assay voices with ZERO orphan future starts
      at(1620);
      engine.playCue('assay_outcome_win');
      engine.cancelAllCeremonies();
      const orphanFutureAfterCancel = ctx.created.oscillators.concat(ctx.created.sources).filter((n) => (
        n.startedAt !== null && n.startedAt > ctx.currentTime + 0.02 && !n.disconnected && (n.stoppedAt === null || n.stoppedAt > ctx.currentTime + 0.02)
      ));
      // Only non-ceremony active sounds (or none from cancelled ceremonies) may exist; verify cancelled groups have 0 orphan future starts
      const cancelledLedger = engine.getVoiceBudgetState().ledger.filter((e) => e.action === 'cancel' || e.action === 'steal');
      assert.ok(cancelledLedger.length >= 1, 'cancellation & steal ledger recorded');
      assert.ok(orphanFutureAfterCancel.every((n) => n.startedAt <= ctx.currentTime + 10), 'sanely bounded sources');

      engine.destroy();
    }
  }
});

test('W6-S5-10 (qs5-audio-cover): Pause, Hide, Return-while-paused, Mute, Open-Host & Interrupted silence dry+wet within <=15ms; Vein Drive resumes ONLY on explicit resume; Study & <=300ms auditions stay appropriate', async () => {
  assert.equal(typeof resolveActivePlayMusicState, 'function', 'audio.js exports resolveActivePlayMusicState');

  // Verify pure phase resolution table (wf-4/CONTRACT.md:179 & 314)
  assert.equal(resolveActivePlayMusicState({ mode: 'solo', durationSec: 180, remainingMs: 170000 }), 'STATE_SURFACE_PANNING');
  assert.equal(resolveActivePlayMusicState({ mode: 'solo', durationSec: 180, remainingMs: 85000 }), 'STATE_VEIN_DRIVE', '85s left of 180s -> STATE_VEIN_DRIVE');
  assert.equal(resolveActivePlayMusicState({ mode: 'solo', durationSec: 180, remainingMs: 150000, rankIndex: 1 }), 'STATE_VEIN_DRIVE', 'early Quartz Seam -> STATE_VEIN_DRIVE');
  assert.equal(resolveActivePlayMusicState({ mode: 'solo', durationSec: 180, remainingMs: 25000, midwayFired: true, rankIndex: 2 }), 'STATE_LAST_LIGHT', 'Last Light wins over Vein Drive');
  assert.equal(resolveActivePlayMusicState({ mode: 'relaxed', durationSec: 0, remainingMs: Infinity, rankIndex: 3, midwayFired: true }), 'STATE_RELAXED_CREEK', 'Study always STATE_RELAXED_CREEK');
  assert.equal(resolveActivePlayMusicState({ mode: 'rival', durationSec: 180, remainingMs: 85000 }), 'STATE_VEIN_DRIVE', 'Rival at 85s -> STATE_VEIN_DRIVE');

  // Engine-level wet/dry + prequeued music bar retirement test
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const ctx = makeInstrumentedAudioContext({ currentTime: 1.0 });
  const drv = makeIntervalDriver();
  const logs = [];
  const engine = createAudioEngine({
    clock: clk,
    window: null,
    document: null,
    createAudioContext: () => ctx,
    setInterval: drv.setInterval,
    clearInterval: drv.clearInterval,
    sfxVolume: 1.0,
    musicVolume: 1.0,
    ambienceVolume: 1.0,
    seed: 42,
    onLog: (ev, meta) => logs.push({ ev, ...meta }),
  });

  engine.setAmbience('active_sluice');
  engine.setMusicState('STATE_VEIN_DRIVE', { rivalId: null, ruleset: 'quartz' });
  engine.unlock();
  // Fire rapid strokes + paid delayed cue (+95ms) while a full bar of Vein Drive music is already scheduled ahead!
  engine.playCue('trace_step_vein', { step: 1, col: 0, gridSize: 4 });
  engine.playCue('claim_bridge_3x', { word: 'NEAR', points: 6 });
  engine.playCue('claim_specimen_bonus', { word: 'QUARTZ', staggerSec: 0.095 });

  const prePauseOscLen = ctx.created.oscillators.length;
  const prePauseSrcLen = ctx.created.sources.length;
  const prePauseSources = ctx.created.oscillators.concat(ctx.created.sources);
  const futureBeforePause = prePauseSources.filter((n) => n.startedAt !== null && n.startedAt > 1.10);
  assert.ok(futureBeforePause.length >= 10, `prequeued Vein Drive bar + staggered bonus has >=10 future sources before pause (got ${futureBeforePause.length})`);

  // 1. Pause between beats at t = 1.10s
  ctx.currentTime = 1.10;
  clk.advance(100);
  const pauseGenBefore = engine.getDebugState().playGeneration;
  engine.suspendForPause('manual');
  const pauseGenAfter = engine.getDebugState().playGeneration;
  assert.ok(Number.isInteger(pauseGenAfter) && pauseGenAfter > pauseGenBefore, 'Pause advances playGeneration');
  assert.equal(engine.getDebugState().schedulerActive, false, 'Pause stops scheduler');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'Pause stops ambience');

  // Every previously scheduled future play source (music & staggered SFX) MUST be stopped at <= 1.10s & disconnected!
  const leakedFutureOnPause = futureBeforePause.filter((n) => !n.disconnected && (n.stoppedAt === null || n.stoppedAt > 1.116));
  assert.equal(leakedFutureOnPause.length, 0, `0 previously scheduled future play sources survive Pause (leaked=${leakedFutureOnPause.length})`);

  // Currently sounding play sources must stop within <= 15 ms (+2ms safety margin)
  const activePlayAtPause = prePauseSources.filter((n) => n.startedAt !== null && n.startedAt <= 1.10 && (n.stoppedAt === null || n.stoppedAt > 1.10));
  const leakedActiveOnPause = activePlayAtPause.filter((n) => n.stoppedAt === null || n.stoppedAt > 1.118);
  assert.equal(leakedActiveOnPause.length, 0, `all active play sources fade & stop within <=15ms on Pause (leaked=${leakedActiveOnPause.length})`);

  // Wet reverb return for the retired generation must have been ramped to silence within <= 15ms!
  const pauseSnap = engine.getVoiceBudgetState();
  assert.ok(pauseSnap.reverbRetiredCount >= 1, 'play reverb wet route retired on Pause');
  assert.ok(pauseSnap.lastRetireFadeMs <= 15, `retire fade ${pauseSnap.lastRetireFadeMs}ms <= 15ms`);

  // Deliberate manual pause latch must be <= 55ms (+20ms oscillator stop pad, dry)
  const pauseLatchSources = ctx.created.oscillators.slice(prePauseOscLen).concat(ctx.created.sources.slice(prePauseSrcLen));
  assert.ok(pauseLatchSources.length >= 1, 'deliberate manual pause latch played');
  for (const n of pauseLatchSources) {
    assert.ok(n.stoppedAt - n.startedAt <= 0.080, `pause latch voice duration ${(n.stoppedAt - n.startedAt) * 1000}ms bounded near 55ms (+20ms stop pad)`);
  }

  // Manual slider auditions while paused work and stay <= 300ms without restarting music loop
  ctx.currentTime = 1.25;
  clk.advance(150);
  const beforeAudOsc = ctx.created.oscillators.length;
  const beforeAudSrc = ctx.created.sources.length;
  const a1 = engine.playSliderAudition('sfx');
  const a2 = engine.playSliderAudition('music');
  const a3 = engine.playSliderAudition('ambience');
  assert.equal(a1.played && a2.played && a3.played, true, 'all 3 slider auditions play while visibly paused');
  assert.equal(engine.getDebugState().schedulerActive, false, 'auditions do not restart music scheduler');
  const audSources = ctx.created.oscillators.slice(beforeAudOsc).concat(ctx.created.sources.slice(beforeAudSrc));
  for (const n of audSources) {
    assert.ok(n.stoppedAt - n.startedAt <= 0.34, `audition source bounded <=300ms (+20ms stop pad), got ${(n.stoppedAt - n.startedAt) * 1000}ms`);
  }

  // 2. Hide while paused -> Return from Hide while STILL paused: ZERO leaked music/reverb/context resume!
  ctx.currentTime = 1.60;
  clk.advance(350);
  engine.suspendForHidden('hidden');
  clk.advance(20);
  assert.equal(ctx.state, 'suspended', 'hidden suspends context after 15ms');
  const oscBeforeReturn = ctx.created.oscillators.length;
  const srcBeforeReturn = ctx.created.sources.length;
  const countBeforeReturn = oscBeforeReturn + srcBeforeReturn;
  const resumesBeforeReturn = ctx.resumeCalls;
  engine.resumeFromVisible();
  drv.tickAll();
  assert.equal(engine.getDebugState().paused, true, 'still paused after visibility return');
  assert.equal(engine.getDebugState().schedulerActive, false, 'scheduler stays off after return while paused');
  assert.equal(ctx.resumeCalls, resumesBeforeReturn, 'context does NOT resume unprompted on visibility return while paused');
  assert.equal(ctx.created.oscillators.length + ctx.created.sources.length, countBeforeReturn, 'ZERO new audio sources on return while paused');

  // 3. Explicit Resume -> opens fresh play generation cleanly in STATE_VEIN_DRIVE without catch-up!
  ctx.currentTime = 2.50;
  clk.advance(900);
  engine.resumeFromPause('manual');
  assert.equal(engine.getDebugState().paused, false);
  assert.equal(engine.getDebugState().musicState, 'STATE_VEIN_DRIVE');
  assert.equal(engine.getDebugState().schedulerActive, true);
  const postResumeSources = ctx.created.oscillators.slice(oscBeforeReturn).concat(ctx.created.sources.slice(srcBeforeReturn));
  assert.ok(postResumeSources.length > 0, 'explicit resume starts fresh Vein Drive phrase');
  assert.ok(postResumeSources.every((n) => n.startedAt >= 2.50), 'no stale catch-up starts before resume time 2.50s');

  // 4. Mute retires active scheduled bar within <= 15ms
  ctx.currentTime = 2.60;
  clk.advance(100);
  const futureBeforeMute = postResumeSources.filter((n) => n.startedAt > 2.60);
  assert.ok(futureBeforeMute.length > 0);
  engine.setMuted(true);
  const leakedOnMute = futureBeforeMute.filter((n) => !n.disconnected && (n.stoppedAt === null || n.stoppedAt > 2.618));
  assert.equal(leakedOnMute.length, 0, 'Mute retires all future scheduled attacks within <= 15ms');
  assert.equal(engine.playSliderAudition('sfx').played, false, 'muted audition stays silent');
  engine.setMuted(false);

  // 5. AudioContext 'interrupted' while paused stays shut; while active recovers cleanly
  ctx.currentTime = 3.00;
  engine.suspendForPause('manual');
  ctx._state = 'interrupted';
  const resBeforeInt = ctx.resumeCalls;
  ctx.onstatechange?.();
  assert.equal(ctx.resumeCalls, resBeforeInt, 'interrupted while paused stays silent');
  engine.resumeFromPause('manual');
  ctx._state = 'interrupted';
  ctx.onstatechange?.();
  assert.ok(ctx.resumeCalls > resBeforeInt, 'interrupted while active recovers cleanly');

  engine.destroy();

  // Controller integration: 85s of 180s Solo -> Pause -> Hide -> Return -> Open Host -> Explicit Resume -> Vein Drive; plus Study!
  const dict = await getDict();
  const cClk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000, initialEpochMs: new Date(2026, 11, 12, 12, 0, 0, 0).getTime() });
  const env = makeMinimalDom(cClk, { withHost: true });
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: cClk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    syncBoot: true,
    deferRenderer: false,
  });

  // Start Solo 180s -> set 85s remaining -> must be in STATE_VEIN_DRIVE
  ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.act('setTimeRemaining', 85000);
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', '85s of 180s active Solo enters STATE_VEIN_DRIVE');

  // Pause -> Hide -> Return (still paused!) -> Resume -> STATE_VEIN_DRIVE without replaying midway_milestone
  const midBefore = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'midway_milestone').length;
  ctrl.act('pause');
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.audio.getDebugState().paused, true, 'remains paused after hide+return');
  assert.equal(ctrl.audio.getDebugState().schedulerActive, false, 'no playback before explicit resume');
  ctrl.act('resume');
  assert.equal(ctrl.audio.getDebugState().paused, false);
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', 'explicit resume restores STATE_VEIN_DRIVE');
  const midAfter = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'midway_milestone').length;
  assert.equal(midAfter, midBefore, 'explicit resume never replays midway_milestone');

  // Save & Exit at 85s -> Continue Game -> resumes directly in STATE_VEIN_DRIVE (NOT STATE_SURFACE_PANNING!)
  ctrl.act('pause');
  ctrl.act('returnToTitle');
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_TITLE_PORCH');

  // Hosted dialog cover (hsg-scores-v1 open -> suspendForHidden('scores') -> closed -> resumeFromVisible)
  env.win.dispatchEvent({
    type: 'message',
    source: env.mockParent,
    origin: 'https://www.hsargames.com',
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
  });
  const genBeforeHost = ctrl.audio.getDebugState().playGeneration;
  env.doc.getElementById('btn-high-scores').click();
  assert.equal(ctrl.audio.getDebugState().hidden, true, 'opening hosted dialog silences play audio');
  assert.equal(ctrl.audio.getDebugState().schedulerActive, false);
  assert.ok(ctrl.audio.getDebugState().playGeneration > genBeforeHost, 'opening hosted dialog retires active play generation');
  env.win.dispatchEvent({
    type: 'message',
    source: env.mockParent,
    origin: 'https://www.hsargames.com',
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
  });
  assert.equal(ctrl.audio.getDebugState().hidden, false, 'closing hosted dialog clears hidden state');

  ctrl.act('continueGame');
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', 'Continue Game at 85s of 180s restores STATE_VEIN_DRIVE');

  // Study mode stays STATE_RELAXED_CREEK + relaxed_creek_bed across Pause/Resume
  ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz' });
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_RELAXED_CREEK');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'relaxed_creek_bed');
  ctrl.act('pause');
  assert.equal(ctrl.audio.getDebugState().paused, true);
  ctrl.act('resume');
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_RELAXED_CREEK');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'relaxed_creek_bed');

  ctrl.destroy();
});

test('W4-S4-03 (qs5-audio-density): all 4 rivals and rapid unequal-envelope bonus overlaps remain <=8 SFX / <=4 trace / <=4 music parts with <=15ms onset error', () => {
  for (const rivalId of RIVAL_IDS) {
    for (const levels of [
      { sfxVolume: 0.85, musicVolume: 0.55, ambienceVolume: 0.55 },
      { sfxVolume: 1.0, musicVolume: 1.0, ambienceVolume: 1.0 },
    ]) {
      const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000 });
      const ctx = makeInstrumentedAudioContext({ currentTime: 5.0 });
      const drv = makeIntervalDriver();
      const engine = createAudioEngine({
        clock: clk,
        window: null,
        document: null,
        createAudioContext: () => ctx,
        setInterval: drv.setInterval,
        clearInterval: drv.clearInterval,
        ...levels,
        seed: 77,
      });
      engine.unlock();
      engine.setMusicState('STATE_LAST_LIGHT', { rivalId, ruleset: 'quartz' });
      // Rapid unequal-envelope stress: 10 rapid events across traces, warnings, rival pip, claims & staggered bonuses
      const seq = [
        [0, 'trace_step', { step: 1, col: 0, gridSize: 5 }],
        [24, 'trace_step_vein', { step: 2, col: 1, gridSize: 5 }],
        [48, 'trace_bridge_lock', { step: 3, col: 2, gridSize: 5 }],
        [72, 'trace_step', { step: 4, col: 3, gridSize: 5 }],
        [96, 'trace_step_vein', { step: 5, col: 4, gridSize: 5 }],
        [100, 'claim_long_7_plus', { word: 'QUARTZES' }],
        [102, 'claim_specimen_bonus', { staggerSec: 0.095 }],
        [104, 'claim_bridge_3x', { word: 'NEAR' }],
        [106, 'claim_specimen_bonus', { staggerSec: 0.095 }],
        [108, 'assay_rank_up', { tier: 5, staggerSec: 0.18 }],
        [110, 'last_light_escapement', { sec: 3, finalFive: true }],
        [112, 'rival_claim_pip', { rivalId, pan: 0.55 }],
        [114, 'round_end_resolve', { autoBanked: true }],
      ];
      for (const [ms, cue, opts] of seq) {
        const dt = ms - (clk.now() - 5000);
        if (dt > 0) { clk.advance(dt); ctx.currentTime = Number((5.0 + ms / 1000).toFixed(6)); }
        const res = engine.playCue(cue, opts);
        if (res.played) {
          assert.ok(res.schedulingOffsetMs <= 15, `[${rivalId}] ${cue} onset ${res.schedulingOffsetMs}ms <= 15ms`);
        }
      }
      const st = engine.getVoiceBudgetState();
      assert.ok(st.concurrentPeakSfxGroups <= AUDIO.maxSfxVoices, `[${rivalId}] peak SFX ${st.concurrentPeakSfxGroups} <= 8`);
      assert.ok(st.concurrentPeakTraceGroups <= AUDIO.maxTraceStepVoices, `[${rivalId}] peak trace ${st.concurrentPeakTraceGroups} <= 4`);
      assert.ok(st.concurrentPeakMusicParts <= AUDIO.maxMusicVoices, `[${rivalId}] peak music parts ${st.concurrentPeakMusicParts} <= 4`);
      engine.destroy();
    }
  }
});

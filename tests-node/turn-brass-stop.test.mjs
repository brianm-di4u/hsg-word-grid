// W3-B02 (W4-S2-12 + W4-S4-06 + W4-S5-08: w4s2-brass-stop, qs_adsr_turn_truth, porch-compass-commit)
// Verifies the brass compass detent plays strictly once per actual visible notch change, never on early
// reversals or under cover, carries a cancelable turn generation token, logs real measured WebAudio
// scheduling offset (<= 15 ms) and measured vfxDriftMs instead of hardcoded 0, preserves tapped/typed NEA
// while cancelling continuous drag, and holds across Pause, Android Back, Assay, Reduced, and Muted modes.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createTrayRig } from '../src/js/rig.js';
import { playCueOnGraph, createAudioGraph } from '../src/js/audio.js';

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
  const baseMs = clk.now();
  const ctx = {
    sampleRate: 44100,
    get currentTime() { return 1.0 + Math.max(0, clk.now() - baseMs) / 1000; },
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
      const node = { kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return node; }, disconnect() {} };
      return node;
    },
    createWaveShaper() {
      const node = { kind: 'shaper', curve: null, oversample: 'none', connect() { return node; }, disconnect() {} };
      return node;
    },
    createDynamicsCompressor() {
      const node = { kind: 'comp', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25), connect() { return node; }, disconnect() {} };
      return node;
    },
    createConvolver() {
      const node = { kind: 'convolver', buffer: null, normalize: true, connect() { return node; }, disconnect() {} };
      return node;
    },
    createStereoPanner() {
      const node = { kind: 'panner', pan: makeParam(0), connect() { return node; }, disconnect() {} };
      return node;
    },
    createOscillator() {
      const node = {
        kind: 'osc',
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null,
        stoppedAt: null,
        connectedEnv: null,
        connect(dest) { if (dest?.kind === 'gain') node.connectedEnv = dest; return dest; },
        disconnect() {},
        start(t = 0) { this.startedAt = t; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      created.oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        kind: 'source',
        buffer: null,
        loop: false,
        startedAt: null,
        stoppedAt: null,
        connect(dest) { return dest; },
        disconnect() {},
        start(t = 0) { this.startedAt = t; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      created.sources.push(node);
      return node;
    },
  };
  return ctx;
}

function getBrassDetentOscs(audioCtx, fromIndex = 0) {
  if (!audioCtx) return [];
  return audioCtx.created.oscillators
    .slice(fromIndex)
    .filter((o) => {
      const f = o.frequency.events[0]?.v ?? o.frequency.value;
      return f >= 1800 && f <= 2400 && o.startedAt !== null;
    });
}

function countUncancelledBrassDetentsAfter(audioCtx, cutoffSec, fromIndex = 0) {
  return getBrassDetentOscs(audioCtx, fromIndex).filter((o) => {
    if (o.startedAt < cutoffSec) return false;
    if (o.stoppedAt !== null && o.stoppedAt <= o.startedAt + 1e-4) return false;
    const cancelEv = o.connectedEnv?.gain?.events?.find((ev) => ev.op === 'cancel' && ev.t <= o.startedAt);
    return !cancelEv;
  }).length;
}

function makeWorkbenchMockEnv(clk) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let reducedMedia = false;
  const reducedListeners = new Set();

  function makeEl(tag = 'div', id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id,
      parentNode: null,
      children,
      hidden: false,
      disabled: false,
      value: '',
      _text: '',
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        removeProperty(k) { this._props.delete(k); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
      },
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
      setAttribute(k, v) {
        const key = String(k), val = String(v);
        if (key === 'id') { el.id = val; byId.set(val, el); }
        else if (key === 'class') el.className = val;
        else if (key === 'hidden') { el.hidden = true; attrs.set('hidden', val); }
        else attrs.set(key, val);
      },
      getAttribute(k) {
        if (k === 'id') return el.id || null;
        if (k === 'hidden') return el.hidden ? '' : null;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return k === 'hidden' ? el.hidden : attrs.has(k); },
      removeAttribute(k) { if (k === 'hidden') el.hidden = false; attrs.delete(k); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== el) {
          const i = child.parentNode.children.indexOf(child);
          if (i >= 0) child.parentNode.children.splice(i, 1);
        }
        child.parentNode = el;
        children.push(child);
        return child;
      },
      get firstChild() { return children[0] || null; },
      replaceChildren(...ns) {
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
        for (const n of ns) el.appendChild(n);
      },
      removeChild(child) {
        const i = children.indexOf(child);
        if (i >= 0) children.splice(i, 1);
        if (child) child.parentNode = null;
        return child;
      },
      replaceWith(next) {
        if (!el.parentNode) return;
        const i = el.parentNode.children.indexOf(el);
        if (i >= 0) el.parentNode.children.splice(i, 1, next);
        next.parentNode = el.parentNode;
        el.parentNode = null;
      },
      contains(target) {
        let cur = target;
        while (cur) { if (cur === el) return true; cur = cur.parentNode; }
        return false;
      },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = doc.body; },
      getBoundingClientRect() {
        const left = parseFloat(el.style.left) || 0;
        const top = parseFloat(el.style.top) || 0;
        const width = parseFloat(el.style.width) || 336;
        const height = parseFloat(el.style.height) || 336;
        return { left, top, right: left + width, bottom: top + height, width, height };
      },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(evt) {
        const e = evt || {};
        if (!e.target) e.target = el;
        e.currentTarget = el;
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return !e.defaultPrevented;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            walk(ch);
          }
        };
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
  const ariaGrid = makeEl('div', 'aria-grid-mount');
  stage.appendChild(canvas);
  stage.appendChild(ariaGrid);
  root.appendChild(stage);
  for (const id of [
    'btn-rotate-cw', 'btn-rotate-ccw', 'btn-pause', 'btn-mute', 'btn-glint',
    'hud-score', 'hud-words', 'hud-timer', 'hud-rank-delta', 'hud-rank-bar',
    'trace-preview', 'trace-word', 'trace-badge', 'trace-points', 'trace-pill',
    'sr-status', 'sr-alert', 'veil-paused', 'assay-heading', 'assay-list',
    'assay-summary-score', 'assay-summary-rank', 'assay-forensics-meta',
    'desktop-ledger-list', 'desktop-ledger-count',
  ]) {
    root.appendChild(makeEl('div', id));
  }

  const doc = {
    hidden: false,
    documentElement: makeEl('html'),
    body: makeEl('body'),
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    querySelector: (sel) => root.querySelector(sel),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(evt) {
      const e = evt || {};
      if (!e.target) e.target = doc.activeElement || doc.body;
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return !e.defaultPrevented;
    },
  };
  doc.body.appendChild(root);
  doc.activeElement = doc.body;

  // Simulated browser history stack for Android Back popstate testing
  const historyStack = [{ state: null, url: '#start' }];
  let historyIdx = 0;
  const history = {
    get state() { return historyStack[historyIdx]?.state ?? null; },
    pushState(state, _title, url) {
      historyStack.splice(historyIdx + 1);
      historyStack.push({ state, url });
      historyIdx = historyStack.length - 1;
    },
    replaceState(state, _title, url) {
      historyStack[historyIdx] = { state, url };
    },
    back() {
      if (historyIdx > 0) {
        historyIdx--;
        win.dispatchEvent({ type: 'popstate', state: history.state });
      }
    },
  };

  let audioCtx = null;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: { search: '?art=0&quality=25d', protocol: 'http:', origin: 'http://localhost', href: 'http://localhost/' },
    history,
    AudioContext: function MockAC() {
      audioCtx = makeMockAudioContext(clk);
      return audioCtx;
    },
    matchMedia: (q) => ({
      media: q,
      get matches() { return q.includes('reduced-motion') ? reducedMedia : false; },
      addEventListener(type, fn) { if (q.includes('reduced-motion') && type === 'change') reducedListeners.add(fn); },
      removeEventListener(type, fn) { if (q.includes('reduced-motion') && type === 'change') reducedListeners.delete(fn); },
    }),
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(evt) {
      const e = evt || {};
      for (const fn of [...(winListeners.get(e.type) || [])]) fn(e);
    },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };

  return {
    doc,
    win,
    canvas,
    getAudioCtx: () => audioCtx,
    setReducedMedia(next) {
      reducedMedia = Boolean(next);
      for (const fn of [...reducedListeners]) fn({ matches: reducedMedia });
    },
    triggerAndroidBack() {
      history.back();
    },
  };
}

function topLeftCell(doc) {
  const cell = doc.querySelectorAll('[role="gridcell"]').find((c) => Number(c.getAttribute('data-vidx')) === 0);
  if (!cell) return null;
  return {
    logical: Number(cell.getAttribute('data-logical-index')),
    label: cell.getAttribute('aria-label') || '',
  };
}

test('W4-S2-12 rig unit: early reversal emits ZERO ghost detents; real notch changes emit 1 detent with turnGen & notchTimeMs', () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });

  // 1. Early reversal (0 -> CW@0 -> CCW@40 -> back to 0): ZERO ghost detents across all 4 start quarters & both signs!
  for (const startQ of [0, 1, 2, 3]) {
    for (const sign of [1, -1]) {
      const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: startQ });
      const detents = [];
      rig.rotate(sign, { onDetent: (o, meta) => detents.push({ o, meta }) });
      rig.step(40);
      rig.rotate(-sign, { onDetent: (o, meta) => detents.push({ o, meta }) });
      for (let t = 0; t < 500; t += 10) rig.step(10);
      assert.equal(rig.getRotation(), startQ);
      assert.equal(rig.getCompassOrientation(), startQ);
      assert.equal(detents.length, 0, `early reversal start=${startQ} sign=${sign} MUST NOT emit ghost detent (got ${JSON.stringify(detents)})`);

      // Subsequent real turn after early reversal DOES emit 1 detent with valid turnGen
      const genBefore = rig.getTurnGen();
      rig.rotate(sign, { onDetent: (o, meta) => detents.push({ o, meta }) });
      const genAfter = rig.getTurnGen();
      assert.ok(genAfter > genBefore, 'rotate increments monotonic turnGen');
      for (let t = 0; t < 200; t += 5) rig.step(5);
      const want = (startQ + sign + 4) % 4;
      assert.equal(detents.length, 1, 'real turn after early reversal emits exactly 1 detent');
      assert.equal(detents[0].o, want);
      assert.equal(detents[0].meta?.turnGen, genAfter, 'detent carries matching turnGen');
    }
  }

  // 2. Late reversal AFTER 145ms notch arrival (e.g. 150ms): 0 -> 1 clicked at 145ms, then 1 -> 0 IS a real notch change (2 clicks)
  {
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: 0 });
    const detents = [];
    rig.rotate(1, { onDetent: (o) => detents.push(o) });
    rig.step(145);
    assert.deepEqual(detents, [1], 'notch 1 clicks at 145ms');
    rig.step(5); // t=150ms, still inside 160ms settle
    rig.rotate(-1, { onDetent: (o) => detents.push(o) });
    for (let t = 0; t < 400; t += 10) rig.step(10);
    assert.equal(rig.getRotation(), 0);
    assert.deepEqual(detents, [1, 0], 'reversing AFTER reaching notch 1 emits real return notch 0');
  }

  // 3. Live reduced motion during early reversal -> ZERO ghost detents
  {
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: 0 });
    const detents = [];
    rig.rotate(1, { onDetent: (o) => detents.push(o) });
    rig.step(40);
    rig.rotate(-1, { onDetent: (o) => detents.push(o) });
    rig.step(10);
    rig.setMotionProfile('reduced');
    assert.equal(rig.getRotation(), 0);
    assert.equal(detents.length, 0, 'live reduced snap during early reversal emits ZERO ghost detents');
  }
});

test('W4-S2-12 / W4-S4-06 / W4-S5-08 controller: measured <=15ms scheduling offset, zero reversal/covered ghost clicks, NEA vs drag, Back, Assay, Reduced & Muted', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000, initialEpochMs: DEC12_NOON_EPOCH });
  const env = makeWorkbenchMockEnv(clk);
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    storageBackend: makeMemoryStorage(),
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    createCanvas: (w, h) => makeMockCanvas(w, h),
  });

  try {
    ctrl.audio.unlock();
    ctrl.hooks.act('setMotion', 'full');

    // ── A. Single CW: slide at t=0 (0 brass osc), brass detent ONLY at 145ms arrival with measured schedulingOffsetMs <= 15 & real vfxDriftMs ──
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.clearAudioLog();
    const oscStart = env.getAudioCtx().created.oscillators.length;

    ctrl.hooks.act('rotate', 1);
    assert.equal(getBrassDetentOscs(env.getAudioCtx(), oscStart).length, 0, 'CW request at t=0 creates ZERO 2100 Hz brass oscillators');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, 'no detent logged at t=0');

    ctrl.hooks.step(140);
    assert.equal(getBrassDetentOscs(env.getAudioCtx(), oscStart).length, 0, 'no brass oscillator before 145ms detent');

    ctrl.hooks.step(5); // t=145ms exact detent crossing
    const detLog = ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent');
    assert.equal(detLog.length, 1, 'exactly 1 brass detent logged at 145ms notch arrival');
    assert.equal(getBrassDetentOscs(env.getAudioCtx(), oscStart).length, 1, 'exactly 1 brass 2100 Hz oscillator scheduled at arrival');
    assert.ok(
      Number.isFinite(detLog[0].meta?.schedulingOffsetMs) && detLog[0].meta.schedulingOffsetMs > 0 && detLog[0].meta.schedulingOffsetMs <= 15,
      `measured schedulingOffsetMs must be in (0, 15] ms (got ${detLog[0].meta?.schedulingOffsetMs})`,
    );
    assert.ok(
      Number.isFinite(detLog[0].vfxDriftMs) && detLog[0].vfxDriftMs > 0 && detLog[0].vfxDriftMs <= 15,
      `measured vfxDriftMs must reflect actual frame+audio offset instead of hardcoded 0 (got ${detLog[0].vfxDriftMs})`,
    );
    assert.ok(Number.isFinite(detLog[0].meta?.audioCtxNowSec) && Number.isFinite(detLog[0].meta?.scheduledAtSec), 'WebAudio clock timestamps logged');
    assert.ok(Number.isInteger(detLog[0].meta?.turnGen) && detLog[0].meta.turnGen > 0, 'detent carries valid positive turnGen');
    ctrl.hooks.step(30); // finish 160ms
    assert.equal(ctrl.hooks.getState().rotation, 1);
    assert.equal(topLeftCell(env.doc)?.logical, 12, 'single CW places C (logical 12) at upper-left');

    // ── B. Early reversal (0/40ms): ZERO ghost brass clicks, Qu at upper-left, typed NEA preserved, drag cancelled ──
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.act('typeWord', { word: 'NEA', submit: false });
    assert.equal(ctrl.hooks.getState().activeWord, 'NEA');
    ctrl.hooks.clearAudioLog();
    const oscRevStart = env.getAudioCtx().created.oscillators.length;

    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', -1);
    for (let t = 0; t < 500; t += 10) ctrl.hooks.step(10);

    assert.equal(ctrl.hooks.getState().rotation, 0);
    assert.equal(ctrl.hooks.getState().presentedRotation, 0);
    assert.equal(ctrl.rig.getCompassOrientation(), 0);
    assert.equal(topLeftCell(env.doc)?.logical, 0, 'early reversal restores Qu (logical 0) at upper-left');
    assert.equal(ctrl.hooks.getState().activeWord, 'NEA', 'typed NEA survives early reversal');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, 'ZERO ghost tray_rotate_detent on early reversal');
    assert.equal(getBrassDetentOscs(env.getAudioCtx(), oscRevStart).length, 0, 'ZERO 2100 Hz brass oscillators created on early reversal');

    // Continuous drag cancelled on rotate (porch-compass-commit)
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    const rects = ctrl.renderer.projectCellRects();
    const c10 = rects[10]; // N
    const c11 = rects[11]; // E
    const gridEl = ctrl.ariaGrid.getElement();
    gridEl.dispatchEvent({ type: 'pointerdown', pointerId: 1, clientX: c10.cx, clientY: c10.cy, button: 0, pointerType: 'touch', preventDefault() {} });
    gridEl.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: c11.cx, clientY: c11.cy, pointerType: 'touch', preventDefault() {} });
    assert.equal(ctrl.input.getState().fsmState, 'DRAG_TRACE_ACTIVE', 'continuous drag active before rotate');
    ctrl.hooks.act('rotate', 1);
    assert.notEqual(ctrl.input.getState().fsmState, 'DRAG_TRACE_ACTIVE', 'rotate cancels continuous pointer drag');
    assert.deepEqual(ctrl.hooks.getState().activeChain, [], 'cancelled drag clears un-committed drag chain');

    // ── C. Triple CW (0/45/90ms) -> T (logical 3), 1 detent; CW/CW/CCW (0/40/80ms) -> C (logical 12), 1 detent ──
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.act('typeWord', { word: 'NEA', submit: false });
    ctrl.hooks.clearAudioLog();
    const oscTripleStart = env.getAudioCtx().created.oscillators.length;
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(45);
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(45);
    ctrl.hooks.act('rotate', 1);
    for (let t = 0; t < 500; t += 10) ctrl.hooks.step(10);
    assert.equal(ctrl.hooks.getState().rotation, 3);
    assert.equal(topLeftCell(env.doc)?.logical, 3, 'triple CW lands T (logical 3) at upper-left');
    assert.equal(ctrl.hooks.getState().activeWord, 'NEA', 'typed NEA preserved across triple CW');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 1, 'triple CW emits 1 detent');
    assert.equal(getBrassDetentOscs(env.getAudioCtx(), oscTripleStart).length, 1, 'triple CW creates 1 brass oscillator');

    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', -1);
    for (let t = 0; t < 500; t += 10) ctrl.hooks.step(10);
    assert.equal(ctrl.hooks.getState().rotation, 1);
    assert.equal(topLeftCell(env.doc)?.logical, 12, 'CW/CW/CCW lands C (logical 12) at upper-left');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 1, 'CW/CW/CCW emits 1 detent');

    // ── D. Pause at 70ms + Android Back at 70ms -> 0 covered detents, C aligned on Resume, 0 backlog ──
    for (const viaBack of [false, true]) {
      ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
      if (viaBack) ctrl.hooks.backGuard({ android: true, arm: true });
      ctrl.hooks.clearAudioLog();
      const oscPauseStart = env.getAudioCtx().created.oscillators.length;
      ctrl.hooks.act('rotate', 1);
      ctrl.hooks.step(70);
      const cutSec = env.getAudioCtx().currentTime;
      if (viaBack) env.triggerAndroidBack();
      else ctrl.hooks.act('pause');
      assert.equal(ctrl.hooks.getState().veiled, true, `${viaBack ? 'Android Back' : 'Pause'} veils mid-turn immediately`);
      assert.equal(countUncancelledBrassDetentsAfter(env.getAudioCtx(), cutSec - 0.001, oscPauseStart), 0, '0 uncancelled brass detents under cover');
      ctrl.hooks.step(200);
      assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, '0 detents during 200ms cover');
      ctrl.hooks.act('resume');
      ctrl.hooks.step(300);
      assert.equal(ctrl.hooks.getState().rotation, 1);
      assert.equal(topLeftCell(env.doc)?.logical, 12, `resume after ${viaBack ? 'Back' : 'Pause'} aligns C (logical 12) at upper-left`);
      assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, '0 resumed backlog detents');
    }

    // ── E. Live profile change (early reversal -> 0 detents; CW -> 1 detent), Reduced turn, Muted parity & Assay ──
    ctrl.hooks.act('setMotion', 'auto');
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', -1);
    ctrl.hooks.step(10);
    env.setReducedMedia(true);
    assert.equal(ctrl.hooks.getState().rotation, 0);
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, 'live OS reduce during early reversal emits 0 ghost detents');

    // Reduced-mode single CW emits 1 immediate detent and 0 slides
    ctrl.hooks.clearAudioLog();
    const srcBeforeRed = env.getAudioCtx().created.sources.length;
    ctrl.hooks.act('rotate', 1);
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 1, 'reduced CW emits 1 immediate detent');
    assert.equal(env.getAudioCtx().created.sources.length, srcBeforeRed, 'reduced CW emits 0 slide noise sources');

    // Muted parity
    env.setReducedMedia(false);
    ctrl.hooks.act('setMotion', 'full');
    ctrl.audio.setMuted(true);
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.act('typeWord', { word: 'NEA', submit: false });
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(200);
    assert.equal(ctrl.hooks.getState().rotation, 1, 'muted CW reaches rotation 1');
    assert.equal(topLeftCell(env.doc)?.logical, 12, 'muted CW places C at upper-left');
    assert.equal(ctrl.hooks.getState().activeWord, 'NEA', 'muted CW preserves NEA');

    // Assay mode rotation: single CW -> 1 detent, early reversal -> 0 ghost detents
    ctrl.audio.setMuted(false);
    ctrl.hooks.act('finishRound', { immediateAssay: true, skipAutoCommit: true });
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', -1);
    for (let t = 0; t < 400; t += 10) ctrl.hooks.step(10);
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 0, 'Assay early reversal emits 0 ghost detents');
    ctrl.hooks.act('rotate', 1);
    for (let t = 0; t < 200; t += 10) ctrl.hooks.step(10);
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 1, 'Assay real CW emits 1 detent');

    // Offline/direct playCueOnGraph phase defaults: tray_rotate_detent -> detent (0 slide), tray_rotate -> full (slide + 145ms detent)
    const oc = makeMockAudioContext(clk);
    const graph = createAudioGraph(oc, { seed: 7 });
    const detRes = playCueOnGraph(oc, graph, 'tray_rotate_detent', 1.0, {}, null, null);
    assert.equal(detRes.phase, 'detent', 'direct tray_rotate_detent defaults to detent-only phase');
    assert.equal(oc.created.sources.length, 0, 'direct tray_rotate_detent creates zero cedar slide noise sources');
    const fullRes = playCueOnGraph(oc, graph, 'tray_rotate', 1.5, {}, null, null);
    assert.equal(fullRes.phase, 'full', 'canonical tray_rotate keeps full slide + 145ms detent phase');
    assert.ok(oc.created.sources.length >= 1, 'canonical tray_rotate creates cedar slide noise source');
  } finally {
    ctrl.destroy();
  }
});

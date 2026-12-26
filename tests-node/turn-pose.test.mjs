// W1-B08 (W3-P-N01 / W4-S2-04 / W4-S1-05 / W4-S3-07 / W6-S6-14 / W6-S4-06 / W6-S5-05)
// Authoritative Turn Pose, Detent Audio Ownership & Multi-Consumer Reconciliation Node Suite.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createTrayRig } from '../src/js/rig.js';
import { logicalToVisualIndex, visualToLogicalIndex } from '../src/js/board.js';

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

const FIXTURE_5X5 = Object.freeze({
  faces: [
    'Qu', 'A', 'R', 'T', 'D',
    'S', 'E', 'Z', 'O', 'B',
    'P', 'I', 'N', 'E', 'G',
    'C', 'L', 'A', 'S', 'U',
    'H', 'F', 'V', 'O', 'W',
  ],
  veinIndices: [1, 12],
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
    _raw: map,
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
  const ctx = {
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
        connectedTo: null,
        connect(dest) { this.connectedTo = dest; return dest; },
        disconnect() {},
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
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
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
      created.sources.push(node);
      return node;
    },
  };
  return ctx;
}

function makeWorkbenchMockEnv(clk, { reducedMediaInitial = false } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mqListeners = new Set();
  let reducedMedia = reducedMediaInitial;

  function createEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      parentNode: null,
      children,
      _text: '',
      value: '',
      disabled: false,
      hidden: false,
      scrollTop: 0,
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, v); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) {
          const next = on === undefined ? !classes.has(c) : Boolean(on);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const old = attrs.get('id');
        if (old && byId.get(old) === el) byId.delete(old);
        attrs.set('id', String(v));
        if (v) byId.set(String(v), el);
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      get firstChild() { return children[0] || null; },
      get textContent() {
        if (children.length === 0) return el._text;
        return children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
      },
      set innerHTML(v) {
        children.length = 0;
        el._text = String(v ?? '');
      },
      get innerHTML() { return el._text; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        if (key === 'id') el.id = val;
        else if (key === 'class') el.className = val;
        else if (key === 'hidden') { el.hidden = true; attrs.set('hidden', val); }
        else attrs.set(key, val);
      },
      getAttribute(k) {
        const key = String(k);
        if (key === 'id') return el.id || null;
        if (key === 'hidden') return el.hidden ? '' : null;
        return attrs.has(key) ? attrs.get(key) : null;
      },
      hasAttribute(k) { return k === 'hidden' ? el.hidden : attrs.has(String(k)); },
      removeAttribute(k) {
        const key = String(k);
        if (key === 'hidden') el.hidden = false;
        attrs.delete(key);
      },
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
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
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
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            else if (sel === '[role="radio"]' && ch.getAttribute('role') === 'radio') out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      setPointerCapture() {},
      releasePointerCapture() {},
      hasPointerCapture() { return false; },
    };
    return el;
  }

  const root = createEl('html');
  const body = createEl('body');
  root.appendChild(body);
  const sluiceCanvas = Object.assign(createEl('canvas'), makeMockCanvas(336, 336));
  sluiceCanvas.id = 'sluice-canvas';
  const ariaMount = createEl('div'); ariaMount.id = 'aria-grid-mount';
  const polite = createEl('div'); polite.id = 'sr-live-polite';
  const assertive = createEl('div'); assertive.id = 'sr-live-assertive';
  const tracePill = createEl('div'); tracePill.id = 'trace-pill';
  const traceText = createEl('span'); traceText.id = 'trace-text';
  const traceBadge = createEl('span'); traceBadge.id = 'trace-badge';
  const rotCwBtn = createEl('button'); rotCwBtn.id = 'btn-rotate-cw';
  const rotCcwBtn = createEl('button'); rotCcwBtn.id = 'btn-rotate-ccw';
  for (const el of [sluiceCanvas, ariaMount, polite, assertive, tracePill, traceText, traceBadge, rotCwBtn, rotCcwBtn]) {
    body.appendChild(el);
  }
  const extraIds = [
    'screen-title', 'screen-play', 'screen-assay', 'screen-pause', 'screen-s06',
    'hud-score', 'hud-words', 'hud-timer', 'hud-rank', 'hud-rank-fill', 'hud-specimens',
    'hud-rival-pip', 'rival-pip-monogram', 'rival-pip-count', 'rival-pip-img',
    'assay-heading', 'assay-score', 'assay-words', 'assay-list', 'assay-best-note', 'assay-mode-badge',
    'btn-continue-game', 'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'btn-pause',
    'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-daily-save', 'btn-mute',
    'btn-assay-title', 'btn-next-dig', 'btn-share-score', 'btn-reset-save', 'back-note',
    'veil-paused', 'practice-mark', 'workbench-rail', 'confirm-relaxed',
  ];
  for (const id of extraIds) {
    const el = createEl(id.startsWith('btn-') ? 'button' : 'div');
    el.id = id;
    body.appendChild(el);
  }

  const doc = {
    documentElement: root,
    body,
    hidden: false,
    activeElement: body,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => (tag === 'canvas' ? Object.assign(createEl('canvas'), makeMockCanvas(336, 336)) : createEl(tag)),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(evt) {
      const e = evt || {};
      if (!e.target) e.target = doc.activeElement || body;
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return !e.defaultPrevented;
    },
  };

  let audioCtx = null;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 2,
    location: { protocol: 'http:', search: '?gl=0' },
    __TEST__: true,
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    setInterval: (fn, ms) => clk.setInterval(fn, ms),
    clearInterval: (id) => clk.clearInterval(id),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(evt) {
      for (const fn of [...(winListeners.get(evt.type) || [])]) fn(evt);
    },
    matchMedia(query) {
      return {
        media: query,
        get matches() { return query.includes('prefers-reduced-motion') ? reducedMedia : false; },
        addEventListener(type, fn) { if (type === 'change' && query.includes('prefers-reduced-motion')) mqListeners.add(fn); },
        removeEventListener(type, fn) { mqListeners.delete(fn); },
      };
    },
    AudioContext: function MockAudioCtx() {
      audioCtx = makeMockAudioContext(clk);
      return audioCtx;
    },
  };

  function setReducedMedia(on) {
    reducedMedia = Boolean(on);
    for (const fn of [...mqListeners]) fn({ matches: reducedMedia });
  }

  return { doc, win, getAudioCtx: () => audioCtx, setReducedMedia };
}

function makeKeyEvt(key, extra = {}) {
  const evt = {
    type: 'keydown',
    key,
    code: extra.code || key,
    altKey: Boolean(extra.altKey),
    ctrlKey: Boolean(extra.ctrlKey),
    metaKey: Boolean(extra.metaKey),
    shiftKey: Boolean(extra.shiftKey),
    repeat: Boolean(extra.repeat),
    target: extra.target || null,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() {},
  };
  return evt;
}

function topLeftAriaCell(doc) {
  const cells = doc.querySelectorAll('[role="gridcell"]');
  const cell0 = cells[0];
  if (!cell0) return null;
  return {
    logical: Number(cell0.getAttribute('data-logical-index')),
    label: cell0.getAttribute('aria-label') || '',
    tabIndex: Number(cell0.getAttribute('tabindex')),
  };
}

function countDetentOscillatorsUncancelledAfter(audioCtx, afterSec) {
  if (!audioCtx) return 0;
  let count = 0;
  for (const osc of audioCtx.created.oscillators) {
    const freq = osc.frequency.value;
    if (freq < 1800 || freq > 2450) continue; // 2100 Hz brass detent band
    if (osc.startedAt == null || osc.startedAt < afterSec) continue;
    const gainNode = osc.connectedTo;
    const cancelledBeforeStart = gainNode?.gain?.events?.some(
      (ev) => (ev.op === 'cancel' || ev.op === 'hold') && ev.t <= osc.startedAt,
    );
    if (!cancelledBeforeStart) count++;
  }
  return count;
}

test('W3-P-N01 (rig): snapVeilClosed commits accepted quarter silently; rapid bursts, smooth double-reversal & reduced snap keep one detent', () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });

  // 1. Direct snapVeilClosed() at 70ms into CW turn MUST commit accepted quarter 1 with 0 detent callbacks under the lid
  {
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54 });
    let detents = 0;
    let completes = 0;
    rig.rotate(1, { onDetent: () => detents++, onComplete: () => completes++ });
    rig.step(70);
    assert.equal(rig.isRotating(), true);
    assert.equal(detents, 0);

    rig.snapVeilClosed();
    assert.equal(rig.isRotating(), false, 'snapVeilClosed stops active turn animation');
    assert.equal(rig.getRotation(), 1, 'snapVeilClosed commits accepted quarter 1 (was stuck at 0)');
    assert.equal(rig.getCompassOrientation(), 1, 'snapVeilClosed reconciles compass to accepted quarter 1');
    assert.equal(detents, 0, 'no brass detent callback fires under the closed lid');

    rig.openFromPause();
    rig.step(500);
    assert.equal(rig.getRotation(), 1, 'resumed rig stays at accepted quarter 1');
    assert.equal(rig.getCompassOrientation(), 1);
    assert.equal(detents, 0, 'no delayed detent fires after resume from paused turn');
    assert.equal(completes, 0, 'no abandoned completion fires after veiled reconciliation');
  }

  // 2. All starting quarters (0..3) and both directions: triple (0/45/90), queued reversal (0/40/80), direct reversal (0/40), double reversal (0/40/50)
  for (const startQ of [0, 1, 2, 3]) {
    for (const sign of [1, -1]) {
      // Triple: + + + at 0/45/90 ms -> lands at (startQ + 3*sign) mod 4 within 500ms with 1 final detent
      {
        const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: startQ });
        const detents = [];
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(45);
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(45);
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        for (let t = 0; t < 500; t += 20) rig.step(20);
        const want = (startQ + 3 * sign + 8) % 4;
        assert.equal(rig.isRotating(), false);
        assert.equal(rig.getRotation(), want, `triple start=${startQ} sign=${sign}`);
        assert.equal(rig.getCompassOrientation(), want);
        assert.deepEqual(detents, [want], `triple burst fires exactly ONE detent at final stop ${want} (got ${JSON.stringify(detents)})`);
      }

      // Queued reversal: + + - at 0/40/80 ms -> lands at (startQ + sign) mod 4 with 1 detent
      {
        const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: startQ });
        const detents = [];
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(40);
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(40);
        rig.rotate(-sign, { onDetent: (o) => detents.push(o) });
        for (let t = 0; t < 500; t += 20) rig.step(20);
        const want = (startQ + sign + 4) % 4;
        assert.equal(rig.isRotating(), false);
        assert.equal(rig.getRotation(), want, `queued reversal start=${startQ} sign=${sign}`);
        assert.equal(rig.getCompassOrientation(), want);
        assert.deepEqual(detents, [want], `queued reversal fires exactly ONE detent at ${want}`);
      }

      // Direct reversal: + - at 0/40 ms -> reverses cleanly to startQ without ever reaching a new notch (0 ghost detents per W4-S2-12 / porch-compass-commit)
      {
        const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: startQ });
        const detents = [];
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(40);
        rig.rotate(-sign, { onDetent: (o) => detents.push(o) });
        for (let t = 0; t < 500; t += 10) rig.step(10);
        assert.equal(rig.isRotating(), false);
        assert.equal(rig.getRotation(), startQ, `direct reversal start=${startQ} sign=${sign}`);
        assert.equal(rig.getCompassOrientation(), startQ);
        assert.deepEqual(detents, [], `direct early reversal back to ${startQ} emits 0 ghost detents (W4-S2-12)`);
      }

      // Double reversal: + at 0, - at 40, + at 50 -> smoothly retargets forward from live theta WITHOUT crossing 0!
      {
        const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54, rotation: startQ });
        const detents = [];
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(40);
        rig.rotate(-sign, { onDetent: (o) => detents.push(o) });
        rig.step(10);
        const thetaBefore = rig.getRotationRad();
        assert.ok(Math.sign(thetaBefore) === sign && Math.abs(thetaBefore) > 0.05);
        rig.rotate(sign, { onDetent: (o) => detents.push(o) });
        rig.step(10);
        const thetaAfter = rig.getRotationRad();
        assert.ok(
          Math.abs(thetaAfter) > Math.abs(thetaBefore),
          `double reversal retargets smoothly forward from live angle (before=${thetaBefore.toFixed(3)}, after=${thetaAfter.toFixed(3)})`,
        );
        for (let t = 0; t < 500; t += 10) rig.step(10);
        const want = (startQ + sign + 4) % 4;
        assert.equal(rig.getRotation(), want);
        assert.deepEqual(detents, [want]);
      }
    }
  }

  // 3. Reduced-motion mid-turn snap: triple CW (0/45/90) + reduced at 100ms fires onComplete ONCE at quarter 3, onDetent ONCE
  {
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54 });
    const detents = [];
    const completes = [];
    rig.rotate(1, { onDetent: (o) => detents.push(o), onComplete: (r) => completes.push(r) });
    rig.step(45);
    rig.rotate(1, { onDetent: (o) => detents.push(o), onComplete: (r) => completes.push(r) });
    rig.step(45);
    rig.rotate(1, { onDetent: (o) => detents.push(o), onComplete: (r) => completes.push(r) });
    rig.step(10);
    rig.setMotionProfile('reduced');
    assert.equal(rig.isRotating(), false);
    assert.equal(rig.getRotation(), 3);
    assert.equal(rig.getCompassOrientation(), 3);
    assert.deepEqual(completes, [3], `reduced snap fires onComplete ONCE at final destination 3 (got ${JSON.stringify(completes)})`);
    assert.deepEqual(detents, [3], `reduced snap fires onDetent ONCE at final destination 3 (got ${JSON.stringify(detents)})`);
  }

  // 4. Coarse frame steps (200ms) carry overflow dt across queued segments so triple CW settles strictly within 500ms
  {
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: 54 });
    const detents = [];
    rig.rotate(1, { onDetent: (o) => detents.push(o) });
    rig.step(45);
    rig.rotate(1, { onDetent: (o) => detents.push(o) });
    rig.step(45);
    rig.rotate(1, { onDetent: (o) => detents.push(o) });
    rig.step(200);
    rig.step(200);
    assert.equal(rig.isRotating(), false, 'coarse 200ms steps finish triple CW in 490ms (<= 500ms)');
    assert.equal(rig.getRotation(), 3);
    assert.equal(rig.getCompassOrientation(), 3);
    assert.deepEqual(detents, [3]);
  }
});

test('W3-P-N01 (controller): pause/hide/reload veil, under-lid silence, burst detent counts, NEA->NEAR, OS reduced & mid-turn expiry', async () => {
  const dict = await getDict();
  const storageBackend = makeMemoryStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: DEC12_NOON_EPOCH });
  const env = makeWorkbenchMockEnv(clk);
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    storageBackend,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    createCanvas: (w, h) => makeMockCanvas(w, h),
  });

  try {
    ctrl.audio.unlock();
    ctrl.hooks.act('setMotion', 'full');

    // A. Pause at 70ms into CW turn -> 0 detent sound under lid, C at top-left after resume, save & reload agrees
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.clearAudioLog();
    const audioCtx = env.getAudioCtx();
    const oscBefore = audioCtx ? audioCtx.created.oscillators.length : 0;

    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(70);
    const pauseSec = env.getAudioCtx().currentTime;
    ctrl.hooks.act('pause');

    // While veiled: zero visible cubes, zero exposed ARIA cells, rig reconciled to 1, ZERO uncancelled 2100Hz detents scheduled under lid!
    assert.equal(ctrl.hooks.getState().veiled, true);
    assert.equal(ctrl.rig.getRotation(), 1, 'rig commits accepted quarter 1 under pause veil');
    assert.equal(ctrl.rig.getCompassOrientation(), 1, 'compass matches accepted quarter 1 under pause veil');
    assert.equal(env.doc.querySelectorAll('[role="gridcell"]').length, 0, 'ARIA cells stripped while veiled');
    assert.equal(
      countDetentOscillatorsUncancelledAfter(env.getAudioCtx(), pauseSec - 0.001),
      0,
      'NO brass detent oscillator remains scheduled to fire underneath the closed pause lid',
    );

    ctrl.hooks.step(200); // advance 200ms while paused
    const logWhilePaused = ctrl.hooks.getAudioLog();
    assert.equal(
      logWhilePaused.filter((e) => e.event === 'tray_rotate_detent').length,
      0,
      'zero tray_rotate_detent logged while paused under lid',
    );

    ctrl.hooks.act('resume');
    ctrl.hooks.step(500);
    const afterResume = ctrl.hooks.getState();
    assert.equal(afterResume.rotation, 1);
    assert.equal(afterResume.presentedRotation, 1);
    assert.equal(afterResume.rotating, false);
    assert.equal(topLeftAriaCell(env.doc)?.logical, 12, 'top-left ARIA slot is C (logical 12) after resume');
    assert.ok(topLeftAriaCell(env.doc)?.label.startsWith('C,'), 'top-left ARIA label starts with C');

    // Keyboard activation on top-left slot selects C (logical 12)
    env.doc.dispatchEvent(makeKeyEvt('Home', { ctrlKey: true }));
    env.doc.dispatchEvent(makeKeyEvt(' '));
    assert.deepEqual(ctrl.hooks.getState().activeChain, [12], 'keyboard Space at top-left selects C (logical 12)');
    assert.equal(ctrl.hooks.getState().activeWord, 'C');
    env.doc.dispatchEvent(makeKeyEvt('Escape'));

    // Reload paused save on a brand-new controller instance -> resumes at quarter 1 with C at top-left
    ctrl.hooks.act('pause');
    const savedActiveRun = ctrl.storage.getActiveRun();
    assert.equal(savedActiveRun?.rotation, 1, 'saved activeRun stores quarter 1');
    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000, initialEpochMs: DEC12_NOON_EPOCH + 1000 });
    const env2 = makeWorkbenchMockEnv(clk2);
    const ctrl2 = createGameController({
      document: env2.doc, window: env2.win, clock: clk2, storageBackend, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
      createCanvas: (w, h) => makeMockCanvas(w, h),
    });
    try {
      ctrl2.hooks.act('continueGame');
      const st2 = ctrl2.hooks.getState();
      assert.equal(st2.rotation, 1, 'reloaded controller restores quarter 1');
      assert.equal(st2.presentedRotation, 1, 'reloaded rig presents quarter 1');
      assert.equal(ctrl2.rig.getCompassOrientation(), 1, 'reloaded compass matches quarter 1');
      assert.equal(topLeftAriaCell(env2.doc)?.logical, 12, 'reloaded top-left ARIA cell is C (12)');
    } finally {
      ctrl2.destroy();
    }

    // B. Triple CW (0/45/90) + NEA preserved + adding R scores NEAR = 6 once + exactly 1 detent catch
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.act('setTimeRemaining', 25000); // Last Light active
    ctrl.hooks.act('typeWord', { word: 'NEA', submit: false });
    assert.equal(ctrl.hooks.getState().activeWord, 'NEA');
    ctrl.hooks.clearAudioLog();

    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(45);
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(45);
    ctrl.hooks.act('rotate', 1);
    for (let t = 0; t < 500; t += 20) ctrl.hooks.step(20);

    const afterTriple = ctrl.hooks.getState();
    assert.equal(afterTriple.rotation, 3);
    assert.equal(afterTriple.presentedRotation, 3);
    assert.equal(afterTriple.rotating, false);
    assert.equal(afterTriple.activeWord, 'NEA', 'typed NEA chain survives triple CW burst');
    assert.equal(topLeftAriaCell(env.doc)?.logical, 3, 'top-left after triple CW is T (logical 3)');
    const tripleDetents = ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent');
    assert.equal(tripleDetents.length, 1, `triple CW emits exactly 1 brass detent catch (got ${tripleDetents.length})`);

    // Finish NEAR -> scores 6 once (N=10 vein 2x -> 4L base 3 * 2 = 6)
    env.doc.dispatchEvent(makeKeyEvt('r'));
    env.doc.dispatchEvent(makeKeyEvt('Enter'));
    assert.equal(ctrl.hooks.getState().score, 6, 'completing NEAR after triple turn scores 6 once');
    assert.equal(ctrl.hooks.getState().wordCount, 1);

    // C. Queued reversal CW/CW/CCW (0/40/80) -> lands at quarter 1 (C at top-left), 1 detent catch
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', -1);
    for (let t = 0; t < 500; t += 20) ctrl.hooks.step(20);
    assert.equal(ctrl.hooks.getState().rotation, 1);
    assert.equal(ctrl.hooks.getState().presentedRotation, 1);
    assert.equal(topLeftAriaCell(env.doc)?.logical, 12, 'CW/CW/CCW leaves C (logical 12) at top-left');
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length, 1, 'CW/CW/CCW emits 1 detent catch');

    // D. Direct reversal CW/CCW at 0/40 + OS prefers-reduced-motion toggle at 50 -> lands at 0 (Qu), zero phantom clicks
    ctrl.hooks.act('setMotion', 'auto');
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(40);
    ctrl.hooks.act('rotate', -1);
    ctrl.hooks.step(10); // t=50
    env.setReducedMedia(true); // live OS prefers-reduced-motion toggle!
    const snapSec = env.getAudioCtx().currentTime;
    assert.equal(ctrl.hooks.getState().rotating, false, 'live OS reduced-motion toggle settles rotation immediately');
    assert.equal(ctrl.hooks.getState().rotation, 0);
    assert.equal(ctrl.hooks.getState().presentedRotation, 0);
    assert.equal(topLeftAriaCell(env.doc)?.logical, 0, 'top-left ARIA cell synced immediately to Qu (0) on OS reduced toggle');
    assert.equal(
      countDetentOscillatorsUncancelledAfter(env.getAudioCtx(), snapSec + 0.02),
      0,
      'zero phantom delayed detents remain scheduled after live OS reduced snap',
    );
    // Reduced turn commits with detent and NO slide
    ctrl.hooks.clearAudioLog();
    const sourcesBeforeReduced = env.getAudioCtx().created.sources.length;
    ctrl.hooks.act('rotate', 1);
    const redLog = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'tray_rotate');
    assert.equal(redLog.length, 1, 'reduced turn logs single detent cue without slide');
    assert.equal(redLog[0].event, 'tray_rotate_detent', 'reduced turn emits tray_rotate_detent directly');
    assert.equal(env.getAudioCtx().created.sources.length, sourcesBeforeReduced, 'reduced turn creates zero cedar pivot slide noise sources');
    env.setReducedMedia(false);
    ctrl.hooks.act('setMotion', 'full');

    // E. Mid-turn deadline expiry reconciles rig to accepted quarter with zero late detents
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.act('typeWord', { word: 'NEAR', submit: false });
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(70);
    assert.equal(ctrl.rig.isRotating(), true);
    const expSec = env.getAudioCtx().currentTime;
    const preExpiryOscCount = env.getAudioCtx().created.oscillators.length;
    ctrl.hooks.act('triggerAutoCommit', { immediateAssay: true });
    ctrl.hooks.step(200);
    assert.equal(ctrl.rig.isRotating(), false, 'expiry settles in-flight rotation cleanly');
    assert.equal(ctrl.rig.getRotation(), 1, 'Assay opens at accepted quarter 1');
    assert.equal(ctrl.rig.getCompassOrientation(), 1);
    assert.equal(ctrl.hooks.getState().score, 6, 'held NEAR auto-banks for 6 once at mid-turn deadline');
    assert.equal(
      ctrl.hooks.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
      0,
      'zero tray_rotate_detent events fire after mid-turn deadline expiry',
    );
    assert.equal(
      countDetentOscillatorsUncancelledAfter({ created: { oscillators: env.getAudioCtx().created.oscillators.slice(0, preExpiryOscCount) } }, expSec - 0.001),
      0,
      'zero pre-expiry turn detent oscillators remain uncancelled after mid-turn deadline expiry',
    );

    // F. Mid-turn quality/renderer switch reconciles rig synchronously
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_5X5, gridSize: 5, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(70);
    assert.equal(ctrl.rig.isRotating(), true);
    ctrl.hooks.act('setGraphicsQuality', '25d');
    assert.equal(ctrl.rig.isRotating(), false, 'quality change mid-turn settles rotation');
    assert.equal(ctrl.rig.getRotation(), 1);
    assert.equal(ctrl.rig.getCompassOrientation(), 1);
    assert.equal(topLeftAriaCell(env.doc)?.logical, 20, '5x5 top-left after CW turn is H (logical 20)');

    // G. Held focus with Qu selected & A focused -> CW -> Space produces QUA at row 2 col 4; external button keeps focus
    ctrl.hooks.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', ruleset: 'quartz', durationSec: 180, startActive: true });
    env.doc.dispatchEvent(makeKeyEvt('Home', { ctrlKey: true }));
    env.doc.dispatchEvent(makeKeyEvt(' ')); // select Qu
    env.doc.dispatchEvent(makeKeyEvt('ArrowRight')); // focus A (logical 1)
    env.doc.dispatchEvent(makeKeyEvt(']', { code: 'BracketRight' })); // CW
    ctrl.hooks.step(200);
    const focusedEl = env.doc.activeElement;
    assert.equal(Number(focusedEl.getAttribute('data-logical-index')), 1, 'focus stays on A (logical 1)');
    assert.equal(Number(focusedEl.getAttribute('data-vidx')), 7, 'A is at row 2 col 4 (vIdx 7)');
    env.doc.dispatchEvent(makeKeyEvt(' '));
    assert.deepEqual(ctrl.hooks.getState().activeChain, [0, 1]);
    assert.equal(ctrl.hooks.getState().activeWord, 'QUA');

    // External button retains focus across turn
    const rotBtn = env.doc.getElementById('btn-rotate-cw');
    rotBtn.focus();
    ctrl.hooks.act('rotate', 1);
    ctrl.hooks.step(200);
    assert.equal(env.doc.activeElement, rotBtn, 'external Rotate button keeps actual DOM focus');
    assert.deepEqual(ctrl.hooks.getState().activeChain, [0, 1], 'chain preserved when rotating from external button');

    assert.ok(oscBefore >= 0);
  } finally {
    ctrl.destroy();
  }
});

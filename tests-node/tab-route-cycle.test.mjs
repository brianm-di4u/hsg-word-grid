// W3-B04 (W5-S1-17 + W5-S3-08 + W6-S5-14 / flow_cycle_exit, w5s3-single-tab, qs5-first-bank)
// Node Guard Suite:
//   1. Single-route typed input (Q, QUARTZ) and empty input NEVER prevent Tab / Shift+Tab and never submit/replace the chain.
//   2. Multi-route typed input (SEA, PINE) advertises highest-multiplier route first with live route count + Escape hint
//      ("Tab 1/2 · Esc" -> "Tab 2/2 · Esc"), cycles reversibly with Tab / Shift+Tab, announces route numbers,
//      submits exact selected route cost on Enter (SEA 2x = 2 pts vs 1x = 1 pt), and releases focus immediately on Escape.
//   3. Long multi-path words (17-letter DISQUALIFICATIONS) use compact 60px-safe "Tab 1/2" / "Tab 2/2" without wide expansion.
//   4. External HUD button focus (e.g. #btn-pause) preserves native Tab / Shift+Tab traversal even with a multi-path chain buffered.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { formatTracePreviewModel } from '../src/js/ui.js';
import { formatTracePreviewAriaLabel } from '../src/js/aria-grid.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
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

function makeDom(clock) {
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
      let stopped = false;
      const e = {
        defaultPrevented: false,
        repeat: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        target: doc.activeElement || doc.body,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() { stopped = true; },
        ...ev,
      };
      for (const fn of [...(docListeners.get(e.type) || [])]) {
        if (stopped) break;
        fn(e);
      }
      return e;
    },
  };

  function matchesSimple(el, sel) {
    if (!sel) return false;
    const s = sel.trim();
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    const attrM = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attrM) return attrM[2] === undefined ? el.hasAttribute(attrM[1]) : el.getAttribute(attrM[1]) === attrM[2];
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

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
      [Symbol.for('nodejs.util.inspect.custom')]() { return `<${this.tagName.toLowerCase()}${this.id ? '#' + this.id : ''}>`; },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      dataset: {},
      disabled: false,
      value: '',
      children,
      childNodes: children,
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const old = attrs.get('id');
        if (old && byId.get(old) === el) byId.delete(old);
        if (v) { attrs.set('id', String(v)); byId.set(String(v), el); } else { attrs.delete('id'); }
      },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get textContent() { return textVal; },
      set textContent(v) { textVal = String(v ?? ''); },
      set innerHTML(v) {
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
        textVal = String(v ?? '');
      },
      get innerHTML() { return textVal; },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, force) {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c); else classes.delete(c);
          return on;
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') byId.set(String(v), el);
        if (k === 'tabindex') el.tabIndex = Number(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = el;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(other) {
        let cur = other;
        while (cur) { if (cur === el) return true; cur = cur.parentNode; }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) { if (matchesSimple(cur, sel)) return cur; cur = cur.parentNode; }
        return null;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (parts.some((p) => matchesSimple(ch, p))) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { defaultPrevented: false, target: el, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return e;
      },
      click() { el.dispatchEvent({ type: 'click', detail: 1 }); },
      focus() { doc.activeElement = el; el.dispatchEvent({ type: 'focus' }); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 }; },
      setPointerCapture() {},
      releasePointerCapture() {},
    };
    if (id) el.id = id;
    return el;
  }

  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);

  const ids = [
    ['div', 'app'], ['div', 'sr-live-polite'], ['div', 'sr-live-assertive'], ['span', 'back-note'],
    ['section', 'screen-boot'], ['main', 'screen-title'], ['section', 'screen-workbench'],
    ['div', 'tray-wrap'], ['div', 'aria-grid-mount'],
    ['div', 'veil-prestart'], ['div', 'veil-paused'], ['div', 'expiry-banner'],
    ['button', 'btn-trace-preview'], ['span', 'trace-pill'], ['span', 'trace-text'],
    ['span', 'trace-vein-badge'], ['span', 'trace-tab-badge'], ['span', 'trace-result-badge'],
    ['div', 'hud-timer-box'], ['span', 'hud-timer-val'], ['span', 'hud-score-val'],
    ['span', 'hud-words-badge'], ['span', 'hud-specimen-count'], ['div', 'hud-rank-fill'],
    ['span', 'hud-rank-delta'], ['div', 'desktop-ledger'], ['ul', 'desktop-ledger-list'],
    ['span', 'desktop-ledger-count'], ['div', 'workbench-rail'], ['div', 'pause-rail'],
    ['button', 'btn-pause-resume-rail'], ['button', 'btn-pause'], ['button', 'btn-mute'],
    ['button', 'btn-glint'], ['span', 'glint-count'], ['button', 'btn-rotate-ccw'], ['button', 'btn-rotate-cw'],
  ];
  for (const [tag, id] of ids) doc.body.appendChild(createEl(tag, id));
  const canvas = makeMockCanvas(336, 336);
  canvas.id = 'sluice-canvas';
  canvas.tagName = 'CANVAS';
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 });
  byId.set('sluice-canvas', canvas);
  doc.getElementById('tray-wrap').appendChild(doc.getElementById('aria-grid-mount'));
  doc.getElementById('btn-trace-preview').appendChild(doc.getElementById('trace-pill'));
  doc.getElementById('trace-pill').appendChild(doc.getElementById('trace-text'));
  doc.getElementById('back-note').setAttribute('hidden', '');
  doc.getElementById('app').setAttribute('data-screen', 'S02_TITLE_BENCH');
  doc.getElementById('sr-live-polite').setAttribute('aria-live', 'polite');
  doc.getElementById('sr-live-assertive').setAttribute('aria-live', 'assertive');

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: { search: '?gl=0&art=0', protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/' },
    navigator: { userAgent: 'Mozilla/5.0' },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  return { doc, win };
}

function advanceClock(ctrl, totalMs) {
  let rem = totalMs;
  while (rem > 0) {
    const chunk = Math.min(200, rem);
    ctrl.step(chunk);
    rem -= chunk;
  }
}

async function bootPlayFixture() {
  const dict = await getDict();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 10000, initialEpochMs: 1700000000000 });
  const dom = makeDom(clock);
  const ctrl = createGameController({
    document: dom.doc,
    window: dom.win,
    storageBackend: makeMemoryStorage(),
    clock,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    canvas: makeMockCanvas(336, 336),
    createCanvas: (w, h) => makeMockCanvas(w, h),
    forceWebGL: 'off',
    syncBoot: true,
    artOff: true,
    audioMuted: true,
    testMode: true,
  });
  ctrl.act('setForcedBoard', {
    mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
    faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
  });
  return { ctrl, clock, ...dom };
}

test('W5-S1-17 / W5-S3-08: formatTracePreviewModel & aria label expose route count + Escape hint for short words and compact 60px-safe route count for long words', () => {
  const short1 = formatTracePreviewModel({
    phase: 'tracing', word: 'SEA', expandedLength: 3, gridSize: 4, ruleset: 'quartz',
    veinHits: 1, isKeyboardTyping: true, matchedPathCount: 2, matchedPathIndex: 0,
  });
  assert.equal(short1.showTabChip, true);
  assert.equal(short1.wideTabChip, true);
  assert.equal(short1.tabChipText, 'Tab 1/2 · Esc', 'short multi-path word advertises route count and Escape release');
  const short1Aria = formatTracePreviewAriaLabel({ ...short1, word: 'SEA', ruleset: 'quartz', veinHits: 1 });
  assert.match(short1Aria, /path 1 of 2/i);
  assert.match(short1Aria, /Tab for alternate path/i);
  assert.match(short1Aria, /Escape to clear/i);
  assert.doesNotMatch(short1Aria, /point|specimen|valid|SCOWL|ENABLE|DAWG/i, 'aria label stays oracle-free and jargon-free');

  const short2 = formatTracePreviewModel({
    phase: 'tracing', word: 'SEA', expandedLength: 3, gridSize: 4, ruleset: 'quartz',
    veinHits: 0, isKeyboardTyping: true, matchedPathCount: 2, matchedPathIndex: 1,
  });
  assert.equal(short2.tabChipText, 'Tab 2/2 · Esc');

  const long1 = formatTracePreviewModel({
    phase: 'tracing', word: 'DISQUALIFICATIONS', expandedLength: 17, gridSize: 5, ruleset: 'quartz',
    veinHits: 2, isKeyboardTyping: true, matchedPathCount: 2, matchedPathIndex: 0,
  });
  assert.equal(long1.showTabChip, true);
  assert.equal(long1.wideTabChip, false, 'long 17L word keeps 60px badge width to prevent clipping at 360px');
  assert.equal(long1.tabChipText, 'Tab 1/2', 'long multi-path word shows compact route count');

  assert.match(MAIN_CSS, /\.trace-pill\.has-tab-wide\s+\.micro-badge--vein\s*\{[^}]*transform\s*:\s*translate3d/, 'wide tab shift uses GPU translate3d');
});

test('W5-S1-17 / W6-S5-14: Empty & single-path Q allow native Tab/Shift+Tab without claiming; SEA cycles 2x(2pts)<->1x(1pt) with live badge, Escape releases, and external HUD focus preserves Tab', async () => {
  const { ctrl, doc } = await bootPlayFixture();
  try {
    // 1. Empty input: Tab & Shift+Tab are NOT prevented
    const tabEmpty = doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    assert.equal(tabEmpty.defaultPrevented, false, 'Tab on empty input must stay native');
    const shiftTabEmpty = doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
    assert.equal(shiftTabEmpty.defaultPrevented, false, 'Shift+Tab on empty input must stay native');

    // 2. Single-route Q: Tab & Shift+Tab are NOT prevented, no tab chip shown, no claim
    doc.dispatchEvent({ type: 'keydown', key: 'q' });
    assert.equal(ctrl.getState().activeWord, 'QU');
    assert.equal(doc.getElementById('trace-tab-badge').hidden, true, 'single-route Q must hide tab chip');
    const tabSingle = doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    assert.equal(tabSingle.defaultPrevented, false, 'Tab on single-route Q must NOT be consumed');
    const shiftTabSingle = doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
    assert.equal(shiftTabSingle.defaultPrevented, false, 'Shift+Tab on single-route Q must NOT be consumed');
    assert.equal(ctrl.getState().wordCount, 0, 'Tab traversal on single-route Q must not submit');
    assert.equal(ctrl.getState().activeWord, 'QU', 'Tab traversal on single-route Q must not silently replace chain');
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getState().activeChain.length, 0);

    // 3. Multi-route SEA: [4,5,1] (2x vein = 2 pts) first, [15,11,14] (1x = 1 pt) second
    for (const k of ['s', 'e', 'a']) doc.dispatchEvent({ type: 'keydown', key: k });
    assert.deepEqual(ctrl.getState().activeChain, [4, 5, 1], 'SEA selects highest-multiplier 2x path first');
    assert.equal(doc.getElementById('trace-tab-badge').hidden, false);
    assert.equal(doc.getElementById('trace-tab-badge').textContent, 'Tab 1/2 · Esc');
    assert.equal(doc.getElementById('trace-vein-badge').textContent, '◇ 2x');
    assert.match(doc.getElementById('btn-trace-preview').getAttribute('aria-label'), /path 1 of 2.*Escape to clear/i);

    // External HUD button focus (#btn-pause) must NOT hijack Tab even while SEA has 2 routes!
    const pauseBtn = doc.getElementById('btn-pause');
    pauseBtn.focus();
    const tabFromPause = doc.dispatchEvent({ type: 'keydown', key: 'Tab', target: pauseBtn });
    assert.equal(tabFromPause.defaultPrevented, false, 'Tab from focused #btn-pause must stay native');
    assert.deepEqual(ctrl.getState().activeChain, [4, 5, 1], 'external Tab must not silently change SEA route');

    // Back in grid/preview: Tab cycles 1/2 -> 2/2 ([15,11,14], 1x), Shift+Tab reverses 2/2 -> 1/2 ([4,5,1], 2x)
    doc.getElementById('btn-trace-preview').focus();
    const tabCycle1 = doc.dispatchEvent({ type: 'keydown', key: 'Tab', target: doc.getElementById('btn-trace-preview') });
    assert.equal(tabCycle1.defaultPrevented, true, 'Tab cycles advertised alternate SEA path');
    assert.deepEqual(ctrl.getState().activeChain, [15, 11, 14], 'Tab switches to 1x SEA path');
    assert.equal(doc.getElementById('trace-tab-badge').textContent, 'Tab 2/2 · Esc');
    assert.equal(doc.getElementById('trace-vein-badge').hidden, true, '1x SEA route hides 2x vein badge');
    advanceClock(ctrl, 450);
    assert.match(doc.getElementById('sr-live-polite').textContent, /Alternate path 2 of 2/i);

    const shiftCycleBack = doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true, target: doc.getElementById('btn-trace-preview') });
    assert.equal(shiftCycleBack.defaultPrevented, true, 'Shift+Tab reverses back to route 1');
    assert.deepEqual(ctrl.getState().activeChain, [4, 5, 1]);
    assert.equal(doc.getElementById('trace-tab-badge').textContent, 'Tab 1/2 · Esc');

    // Escape releases cycling immediately and leaves Tab native with zero claim
    doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getState().activeChain.length, 0);
    assert.equal(ctrl.getState().wordCount, 0);
    const tabAfterEsc = doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    assert.equal(tabAfterEsc.defaultPrevented, false, 'Tab is native immediately after Escape');

    // Retype SEA -> Tab to 1x route [15,11,14] -> Enter claims exact 1 pt!
    for (const k of ['s', 'e', 'a']) doc.dispatchEvent({ type: 'keydown', key: k });
    doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    assert.deepEqual(ctrl.getState().activeChain, [15, 11, 14]);
    doc.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(ctrl.getState().score, 1, 'claiming cycled 1x SEA scores exact 1 pt');
    assert.equal(ctrl.getState().wordCount, 1);

    // Fresh board -> type SEA (route 1, 2x) -> Enter claims exact 2 pts!
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 43, startActive: true,
    });
    for (const k of ['s', 'e', 'a']) doc.dispatchEvent({ type: 'keydown', key: k });
    doc.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(ctrl.getState().score, 2, 'claiming default 2x SEA scores exact 2 pts');
  } finally {
    ctrl.destroy();
  }
});

// W3-B09 (W6-P-N03 / qs6p-turn-type-enter):
// Node Guard Suite:
//   1. External initiator (#btn-rotate-cw / #btn-mute) stays focused when activated with Enter/Space (no typing)
//      and keeps grid focus ring cleared (-1).
//   2. On first accepted typing step from a focused external live control, focus transfers deliberately to the
//      corresponding visible grid cell via aria-grid.js setFocusedVisualIndex, aligning activeElement,
//      input focusedVisualIndex, renderer focusRingVisualIndex, and spoken aria-label.
//   3. After typing QUARTZ from focused Rotate CW or Mute, Enter submits once (+19) without an extra turn or mute.
//   4. PINE cycles alternate routes with Tab / Shift+Tab from focused Rotate CW / Mute, moving focus, visible ring,
//      and spoken cell to the cycled endpoint, and submits the chosen route once on Enter.
//   5. Deliberately tabbing away to an external button after typing clears the grid ring and respects native
//      Enter/Space activation on that button (no global Enter capture).
//   6. Typing whose endpoint matches an already-focused cell after pointerdown (supFoc/clrFoc, no browser focusin)
//      still re-aligns renderer focusRingVisualIndex with activeElement.
//   7. Text fields (#wc-input), Lookup sheet (#sheet-wordcheck, including close button), and Paused play
//      block all board typing/turn/submit keys and direct handleTypeLetter calls; closing Lookup from Relaxed
//      returns cleanly to S07_ACTIVE_PLAY.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { logicalToVisualIndex } from '../src/js/board.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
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

  function bubbleEvent(startEl, ev) {
    let cur = startEl;
    while (cur) {
      cur.dispatchEvent(ev);
      cur = cur.parentNode;
    }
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
      inert: false,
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
      focus() {
        const prev = doc.activeElement;
        if (prev === el) return; // Mirrors real browsers: focusing already-active element does NOT re-fire focusin!
        doc.activeElement = el;
        if (prev) bubbleEvent(prev, { type: 'focusout', target: prev, relatedTarget: el });
        el.dispatchEvent({ type: 'focus', target: el, relatedTarget: prev });
        bubbleEvent(el, { type: 'focusin', target: el, relatedTarget: prev });
      },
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
    ['div', 'sheet-backdrop'],
    ['section', 'sheet-wordcheck'], ['input', 'wc-input'], ['button', 'btn-wc-submit'], ['button', 'btn-s13-close'], ['div', 'wc-result'],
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
  doc.getElementById('sheet-wordcheck').appendChild(doc.getElementById('wc-input'));
  doc.getElementById('sheet-wordcheck').appendChild(doc.getElementById('btn-wc-submit'));
  doc.getElementById('sheet-wordcheck').appendChild(doc.getElementById('btn-s13-close'));
  doc.getElementById('sheet-wordcheck').setAttribute('hidden', '');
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

// Simulate real native browser keyboard press: keydown -> if not defaultPrevented and activeElement is native BUTTON on Enter/Space -> click -> keyup.
function pressKey(doc, key, extra = {}) {
  const target = extra.target || doc.activeElement || doc.body;
  const down = doc.dispatchEvent({ type: 'keydown', key, target, ...extra });
  if (!down.defaultPrevented && target && target.tagName === 'BUTTON' && !target.disabled && (key === 'Enter' || key === ' ')) {
    target.click();
  }
  doc.dispatchEvent({ type: 'keyup', key, target: doc.activeElement || target, ...extra });
  return down;
}

async function bootFixture({ mode = 'solo', muted = false } = {}) {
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
    audioMuted: muted,
    testMode: true,
  });
  ctrl.act('setForcedBoard', {
    mode, gridSize: 4, durationSec: 180, ruleset: 'quartz',
    faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
  });
  return { ctrl, clock, ...dom };
}

test('W6-P-N03 (qs6p-turn-type-enter): Rotate CW stays focused through turn, first typed letter transfers focus+ring+spoken cell, Enter claims QUARTZ (+19) once, and PINE cycles alternates', async () => {
  const { ctrl, doc } = await bootFixture({ mode: 'solo', muted: false });
  try {
    const rotBtn = doc.getElementById('btn-rotate-cw');
    rotBtn.focus();
    assert.equal(doc.activeElement, rotBtn);

    // 1. Activate Rotate CW with Enter (no typing) -> rotates once, focus stays on button, grid ring stays -1
    pressKey(doc, 'Enter');
    advanceClock(ctrl, 300);
    ctrl.renderer.renderFrame();
    assert.equal(ctrl.getState().rotation, 1, 'Enter on focused Rotate CW turns tray 0 -> 1');
    assert.equal(doc.activeElement, rotBtn, 'Rotate CW stays focused through the turn');
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, -1, 'no spurious grid ring while Rotate CW holds focus');

    // 2. Type QUARTZ: first accepted letter Q transfers focus + visible ring to visual cell 3 (Qu at quarter 1)
    pressKey(doc, 'q');
    ctrl.renderer.renderFrame();
    const quVIdx = logicalToVisualIndex(0, 4, 1);
    assert.equal(doc.activeElement?.getAttribute('role'), 'gridcell', 'first accepted typing step transfers focus to grid cell');
    assert.equal(Number(doc.activeElement?.getAttribute('data-vidx')), quVIdx);
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, quVIdx, 'visible ring matches Qu cell');
    assert.match(doc.activeElement?.getAttribute('aria-label') || '', /^Qu, selected step 1 of 1, row 1 col 4$/i);

    for (const ch of 'uartz') pressKey(doc, ch);
    ctrl.renderer.renderFrame();
    const zVIdx = logicalToVisualIndex(6, 4, 1);
    assert.equal(ctrl.getState().activeWord, 'QUARTZ');
    assert.equal(Number(doc.activeElement?.getAttribute('data-vidx')), zVIdx);
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, zVIdx, 'visible ring matches Z endpoint');
    assert.match(doc.activeElement?.getAttribute('aria-label') || '', /^Z, selected step 5 of 5, row 3 col 3$/i);

    // 3. Enter submits QUARTZ once for 19 pts without an extra turn or mute
    pressKey(doc, 'Enter');
    ctrl.renderer.renderFrame();
    assert.equal(ctrl.getState().score, 19, 'QUARTZ earns exact 19 points');
    assert.equal(ctrl.getState().wordCount, 1, 'QUARTZ submits exactly once');
    assert.equal(ctrl.getState().rotation, 1, 'Enter after typing does NOT trigger an extra rotation');
    assert.equal(ctrl.getState().muted, false, 'mute state untouched');
    assert.equal(ctrl.getState().activeChain.length, 0);

    // 4. Repeat with PINE + Tab / Shift+Tab cycling from focused Rotate CW
    rotBtn.focus();
    pressKey(doc, ' '); // Space activates Rotate CW natively (rotation 1 -> 2)
    advanceClock(ctrl, 300);
    assert.equal(ctrl.getState().rotation, 2, 'Space on focused Rotate CW turns tray 1 -> 2');
    assert.equal(doc.activeElement, rotBtn, 'Rotate CW stays focused after Space turn');

    for (const ch of 'pine') pressKey(doc, ch);
    ctrl.renderer.renderFrame();
    const path1 = ctrl.getState().activeChain;
    const end1VIdx = logicalToVisualIndex(path1[path1.length - 1], 4, 2);
    assert.equal(Number(doc.activeElement?.getAttribute('data-vidx')), end1VIdx);
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, end1VIdx, 'PINE route 1 ring matches activeElement');
    assert.equal(
      doc.activeElement?.getAttribute('aria-label'),
      `E, selected step 4 of 4, row ${Math.floor(end1VIdx / 4) + 1} col ${(end1VIdx % 4) + 1}`,
      'PINE route 1 spoken cell matches activeElement & ring',
    );

    const tabFwd = pressKey(doc, 'Tab');
    ctrl.renderer.renderFrame();
    const path2 = ctrl.getState().activeChain;
    const end2VIdx = logicalToVisualIndex(path2[path2.length - 1], 4, 2);
    assert.equal(tabFwd.defaultPrevented, true, 'Tab cycles PINE alternate route');
    assert.notDeepEqual(path2, path1, 'PINE switches to distinct alternate path');
    assert.equal(Number(doc.activeElement?.getAttribute('data-vidx')), end2VIdx, 'grid focus moves to alternate E');
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, end2VIdx, 'visible ring moves to alternate E');
    assert.equal(
      doc.activeElement?.getAttribute('aria-label'),
      `E, selected step 4 of 4, row ${Math.floor(end2VIdx / 4) + 1} col ${(end2VIdx % 4) + 1}`,
      'PINE route 2 spoken cell matches activeElement & ring',
    );

    const tabRev = pressKey(doc, 'Tab', { shiftKey: true });
    ctrl.renderer.renderFrame();
    assert.equal(tabRev.defaultPrevented, true, 'Shift+Tab reverses PINE route');
    assert.deepEqual(ctrl.getState().activeChain, path1);
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, end1VIdx, 'Shift+Tab restores route 1 ring');

    pressKey(doc, 'Tab');
    ctrl.renderer.renderFrame();
    pressKey(doc, 'Enter');
    assert.equal(ctrl.getState().score, 28, 'PINE raises score 19 -> 28 once');
    assert.equal(ctrl.getState().rotation, 2, 'Enter after PINE cycling does NOT trigger extra turn');
    assert.deepEqual(ctrl.getState().claimedPaths[1].path, path2, 'claimed route matches exact cycled PINE route');
  } finally {
    ctrl.destroy();
  }
});

test('W6-P-N03 (qs6p-turn-type-enter): Mute retains Enter/Space activation with no typing or after deliberate Tab away, and typing from Mute claims QUARTZ without muting', async () => {
  const { ctrl, doc } = await bootFixture({ mode: 'solo', muted: false });
  try {
    const muteBtn = doc.getElementById('btn-mute');
    muteBtn.focus();

    // No typing: Enter and Space activate Mute natively
    pressKey(doc, 'Enter');
    assert.equal(ctrl.getState().muted, true, 'Enter on focused Mute toggles audio off');
    assert.equal(doc.activeElement, muteBtn);
    pressKey(doc, ' ');
    assert.equal(ctrl.getState().muted, false, 'Space on focused Mute toggles audio back on');
    assert.equal(doc.activeElement, muteBtn);

    // Type QUARTZ from focused Mute -> focus moves to grid -> Enter claims 19 without toggling mute
    for (const ch of 'quartz') pressKey(doc, ch);
    ctrl.renderer.renderFrame();
    const zVIdx = logicalToVisualIndex(6, 4, 0);
    assert.equal(Number(doc.activeElement?.getAttribute('data-vidx')), zVIdx);
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, zVIdx);
    pressKey(doc, 'Enter');
    assert.equal(ctrl.getState().score, 19);
    assert.equal(ctrl.getState().muted, false, 'Enter after typing from Mute must NOT toggle mute');

    // Deliberately tab away from a typed single-path word onto Mute -> Enter activates Mute natively (no global Enter capture!)
    for (const ch of 'pine') pressKey(doc, ch);
    // Focus Mute deliberately (as after Tab traversal on single-path or external click)
    muteBtn.focus();
    ctrl.renderer.renderFrame();
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, -1, 'leaving grid clears visible grid ring');
    pressKey(doc, 'Enter');
    assert.equal(ctrl.getState().muted, true, 'deliberately focused Mute retains native Enter activation');
    assert.equal(ctrl.getState().score, 19, 'Enter on deliberately focused Mute must NOT claim buffered word');
    assert.equal(ctrl.getState().activeWord, 'PINE', 'buffered word remains intact');
  } finally {
    ctrl.destroy();
  }
});

test('W6-P-N03 (qs6p-turn-type-enter): Same-cell pointerdown (supFoc/clrFoc, no focusin) followed by typing re-aligns visible focus ring with activeElement', async () => {
  const { ctrl, doc } = await bootFixture({ mode: 'solo', muted: false });
  try {
    const gridEl = ctrl.ariaGrid.getElement();
    const cell0 = ctrl.ariaGrid.getCellButton(0); // Qu at rotation 0 -> vIdx 0
    // Simulate real browser pointerdown on gridcell: sets supFoc=true + clrFoc(), then browser focuses cell0
    gridEl.dispatchEvent({ type: 'pointerdown', target: cell0, pointerId: 1, pointerType: 'mouse' });
    cell0.focus();
    ctrl.renderer.renderFrame();
    assert.equal(doc.activeElement, cell0, 'browser left activeElement on cell0 after pointerdown');
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, -1, 'pointerdown suppressed keyboard focus ring');

    // Now type Q (endpoint IS already cell0, so cell0.focus() will NOT fire focusin!)
    pressKey(doc, 'q');
    ctrl.renderer.renderFrame();
    assert.equal(doc.activeElement, cell0, 'activeElement remains cell0');
    assert.equal(ctrl.renderer.getRenderStats().focusRingVisualIndex, 0, 'visible focus ring MUST align to cell 0 even when activeElement did not change');
    assert.equal(ctrl.getState().focusRingVisualIndex, 0, 'getState exposes aligned focusRingVisualIndex');
  } finally {
    ctrl.destroy();
  }
});

test('W6-P-N03 (qs6p-turn-type-enter): Lookup sheet (text field & Close button) and Pause veil block all board keys and direct handleTypeLetter, and Lookup returns cleanly to Relaxed active play', async () => {
  const { ctrl, doc } = await bootFixture({ mode: 'relaxed', muted: false });
  try {
    const rotBtn = doc.getElementById('btn-rotate-cw');
    rotBtn.focus();
    pressKey(doc, 'Enter');
    advanceClock(ctrl, 300);
    assert.equal(ctrl.getState().rotation, 1);

    // Open Lookup while Relaxed tray is at quarter 1
    const opened = ctrl.act('openWordCheck', { word: '', returnFocusId: 'btn-rotate-cw' });
    assert.equal(opened.opened, true);
    assert.equal(ctrl.getState().screen, 'S13_WORD_CHECK');

    // Text field #wc-input: typing QUARTZ and Enter stays in text field
    const wcInput = doc.getElementById('wc-input');
    wcInput.focus();
    for (const ch of 'quartz') {
      const ev = pressKey(doc, ch, { target: wcInput });
      assert.equal(ev.defaultPrevented, false, `typing ${ch} in #wc-input must not be prevented`);
    }
    assert.equal(ctrl.getState().activeChain.length, 0, 'typing in Lookup text field never traces board');
    assert.equal(ctrl.getState().score, 0);

    // Close button inside Lookup: typing QUARTZ, ], [, Tab, Enter, and direct handleTypeLetter must not cross to board
    const closeBtn = doc.getElementById('btn-s13-close');
    closeBtn.focus();
    for (const ch of 'quartz') pressKey(doc, ch, { target: closeBtn });
    pressKey(doc, ']', { target: closeBtn });
    pressKey(doc, '[', { target: closeBtn });
    const directRes = ctrl.input.handleTypeLetter('q');
    assert.equal(directRes.action, 'ignored', 'direct handleTypeLetter is ignored while Lookup owns input');
    assert.equal(ctrl.getState().activeChain.length, 0, 'no board trace behind Lookup');
    assert.equal(ctrl.getState().rotation, 1, 'no board turn behind Lookup');
    assert.equal(ctrl.getState().score, 0, 'no board claim behind Lookup');
    assert.equal(doc.activeElement, closeBtn, 'focus remains inside Lookup');

    // Close Lookup via Escape -> returns cleanly to S07_ACTIVE_PLAY at quarter 1 with initiator focus restored
    pressKey(doc, 'Escape', { target: closeBtn });
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'closing Lookup from Relaxed returns to S07_ACTIVE_PLAY');
    assert.equal(ctrl.getState().rotation, 1);
    assert.equal(doc.activeElement, rotBtn, 'closing Lookup restores initiator focus');

    // Pause veil: typing QUARTZ and ] from #btn-pause-resume-rail does not leak to board
    ctrl.act('pause');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    const resumeBtn = doc.getElementById('btn-pause-resume-rail');
    assert.equal(doc.activeElement, resumeBtn);
    for (const ch of 'quartz') pressKey(doc, ch, { target: resumeBtn });
    pressKey(doc, ']', { target: resumeBtn });
    assert.equal(ctrl.getState().activeChain.length, 0, 'no board trace while paused');
    assert.equal(ctrl.getState().rotation, 1, 'no board turn while paused');
    assert.equal(doc.activeElement, resumeBtn, 'focus stays on Pause Resume button');
  } finally {
    ctrl.destroy();
  }
});

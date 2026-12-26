// W3-B06 (W4-S2-02: w4s2-override-held) Node Regression Suite:
// Verifies that when a held drag (0->1->2->3 = QUART, stationary touch finger or captured mouse at T)
// is cleared by Escape or right-click, or submitted by Enter or Trace Preview activation:
// 1. Owned pointer capture is released and the held gesture is retired centrally before clear/submit.
// 2. Lifting the retired pointer (pointerup) and any residual synthetic click on T (or Qu) produce
//    zero stray taps (no T), zero duplicate refusals, and zero phantom audio steps.
// 3. The next independent gesture (PINE via pointer drag, tap-to-chain, keyboard, or AT click)
//    works immediately at +0 ms with zero lockout or 350 ms wait.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { L3_INPUT_STATES } from '../src/js/input.js';
import { createGameController } from '../src/js/main.js';
import { getCellRects } from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const QUARTZ_FIXTURE = Object.freeze({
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

function makeWorkbenchHarness(dict) {
  const clk = createVirtualClock({
    mode: CLOCK_MODES.FROZEN_DETERMINISTIC,
    initialNowMs: 1000,
    initialEpochMs: DEC12_NOON_EPOCH,
  });
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const capturedPointers = new Set();
  const pointerLog = [];

  function createEl(tag, id = '') {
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
      get textContent() { return children.length ? children.map((c) => c.textContent).join('') : el._text; },
      set textContent(v) { children.length = 0; el._text = String(v ?? ''); },
      setAttribute(k, v) {
        const key = String(k), val = String(v);
        if (key === 'id') el.id = val;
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
        if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = el;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const i = children.indexOf(child);
        if (i >= 0) { children.splice(i, 1); child.parentNode = null; }
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of children) c.parentNode = null;
        children.length = 0;
        el._text = '';
        for (const n of nodes) el.appendChild(n);
      },
      contains(t) { let cur = t; while (cur) { if (cur === el) return true; cur = cur.parentNode; } return false; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 }; },
      setPointerCapture(pid) {
        capturedPointers.add(pid);
        pointerLog.push({ op: 'setCapture', pid, t: clk.now() });
      },
      releasePointerCapture(pid) {
        const had = capturedPointers.delete(pid);
        pointerLog.push({ op: 'releaseCapture', pid, had, t: clk.now() });
        // Real browsers fire lostpointercapture asynchronously/synchronously when capture releases!
        if (had) {
          el.dispatchEvent({ type: 'lostpointercapture', pointerId: pid, target: el });
        }
      },
      hasPointerCapture(pid) { return capturedPointers.has(pid); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = {
          target: el,
          currentTarget: el,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          stopImmediatePropagation() {},
          ...ev,
        };
        for (const fn of Array.from(listeners.get(e.type) || [])) fn(e);
        return e;
      },
      click() { return el.dispatchEvent({ type: 'click', detail: 1 }); },
      focus() { doc.activeElement = el; },
      blur() { if (doc.activeElement === el) doc.activeElement = doc.body; },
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
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    if (id) el.id = id;
    return el;
  }

  const root = createEl('html');
  const body = createEl('body');
  root.appendChild(body);
  const doc = {
    documentElement: root,
    body,
    hidden: false,
    activeElement: body,
    createElement: (tag) => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
    getElementById: (id) => byId.get(id) || null,
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = {
        target: doc.activeElement || body,
        currentTarget: doc,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() {},
        ...ev,
      };
      for (const fn of Array.from(docListeners.get(e.type) || [])) fn(e);
      return e;
    },
  };

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'hud-trace-row', 'btn-trace-preview', 'trace-pill',
    'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'desktop-ledger-list', 'desktop-ledger-count',
    'workbench-rail', 'veil-prestart', 'veil-paused', 'pause-rail', 'btn-pause', 'btn-pause-resume-rail',
    'btn-rotate-ccw', 'btn-rotate-cw', 'btn-mute', 'btn-glint', 'glint-count', 'back-note', 'practice-mark',
  ]) {
    body.appendChild(createEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: { protocol: 'http:', origin: 'http://localhost', search: '?art=0&quality=25d' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev); },
  };

  const ctrl = createGameController({
    document: doc,
    window: win,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
  });

  ctrl.hooks.act('setForcedBoard', {
    ...QUARTZ_FIXTURE,
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    startActive: true,
  });

  const grid = ctrl.ariaGrid.getElement();

  function cellCenter(logicalIdx) {
    const rects = ctrl.renderer.projectCellRects ? ctrl.renderer.projectCellRects() : getCellRects(ctrl.renderer.getLayout());
    return rects[logicalIdx];
  }

  function gridCellEl(logicalIdx) {
    return grid.querySelectorAll('[role="gridcell"]').find((c) => Number(c.getAttribute('data-logical-index')) === logicalIdx) || null;
  }

  function holdDragPath(pathIndices, { pointerId = 7, pointerType = 'touch' } = {}) {
    const first = cellCenter(pathIndices[0]);
    grid.dispatchEvent({
      type: 'pointerdown',
      pointerId,
      pointerType,
      button: 0,
      buttons: 1,
      clientX: first.cx,
      clientY: first.cy,
      localX: first.cx,
      localY: first.cy,
      timeStamp: clk.now(),
    });
    for (let i = 1; i < pathIndices.length; i++) {
      clk.advance(50);
      const pt = cellCenter(pathIndices[i]);
      grid.dispatchEvent({
        type: 'pointermove',
        pointerId,
        pointerType,
        button: -1,
        buttons: 1,
        clientX: pt.cx,
        clientY: pt.cy,
        localX: pt.cx,
        localY: pt.cy,
        timeStamp: clk.now(),
      });
    }
    return cellCenter(pathIndices[pathIndices.length - 1]);
  }

  function dragAndRelease(pathIndices, { pointerId = 9, pointerType = 'touch' } = {}) {
    const endPt = holdDragPath(pathIndices, { pointerId, pointerType });
    clk.advance(50);
    grid.dispatchEvent({
      type: 'pointerup',
      pointerId,
      pointerType,
      button: 0,
      buttons: 0,
      clientX: endPt.cx,
      clientY: endPt.cy,
      localX: endPt.cx,
      localY: endPt.cy,
      timeStamp: clk.now(),
    });
  }

  return {
    clk, doc, win, ctrl, grid, capturedPointers, pointerLog,
    cellCenter, gridCellEl, holdDragPath, dragAndRelease,
  };
}

test('W4-S2-02 / w4s2-override-held: Escape, Enter, preview submit, and right-click retire held QUART drag (no stray T on lift/click; PINE works immediately)', async () => {
  const dict = await getDict();

  const scenarios = [
    { name: 'escape_touch', pointerType: 'touch', pointerId: 7, nextPointerId: 8, override: 'escape', expectClaim: false },
    { name: 'escape_mouse', pointerType: 'mouse', pointerId: 1, nextPointerId: 1, override: 'escape', expectClaim: false },
    { name: 'enter_touch', pointerType: 'touch', pointerId: 7, nextPointerId: 8, override: 'enter', expectClaim: true },
    { name: 'enter_mouse', pointerType: 'mouse', pointerId: 1, nextPointerId: 1, override: 'enter', expectClaim: true },
    { name: 'preview_click_mouse', pointerType: 'mouse', pointerId: 1, nextPointerId: 1, override: 'preview_click', expectClaim: true },
    { name: 'preview_touch_second_finger', pointerType: 'touch', pointerId: 7, nextPointerId: 8, override: 'preview_touch', expectClaim: true },
    { name: 'right_click_pointerdown_mouse', pointerType: 'mouse', pointerId: 1, nextPointerId: 1, override: 'right_click_down', expectClaim: false },
    { name: 'right_click_chorded_move_mouse', pointerType: 'mouse', pointerId: 1, nextPointerId: 1, override: 'right_click_chorded', expectClaim: false },
  ];

  for (const sc of scenarios) {
    const h = makeWorkbenchHarness(dict);
    try {
      // 1. Hold drag 0->1->2->3 (QUART) stationary at T (cell 3)
      const tPos = h.holdDragPath([0, 1, 2, 3], { pointerId: sc.pointerId, pointerType: sc.pointerType });
      assert.equal(h.ctrl.input.getState().fsmState, L3_INPUT_STATES.DRAG_TRACE_ACTIVE, `${sc.name}: drag active`);
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART', `${sc.name}: active word is QUART`);
      assert.equal(h.ctrl.input.getState().activePointerId, sc.pointerId, `${sc.name}: pointer owned`);
      assert.equal(h.capturedPointers.has(sc.pointerId), true, `${sc.name}: pointer captured`);

      h.ctrl.hooks.clearAudioLog();

      // 2. Apply alternate control while pointer is STILL held at T
      if (sc.override === 'escape') {
        h.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', target: h.doc.body });
      } else if (sc.override === 'enter') {
        h.doc.dispatchEvent({ type: 'keydown', key: 'Enter', code: 'Enter', target: h.doc.body });
      } else if (sc.override === 'preview_click') {
        h.doc.getElementById('btn-trace-preview').click();
      } else if (sc.override === 'preview_touch') {
        const previewBtn = h.doc.getElementById('btn-trace-preview');
        previewBtn.dispatchEvent({ type: 'pointerdown', pointerId: 99, pointerType: 'touch', button: 0 });
        previewBtn.dispatchEvent({ type: 'pointerup', pointerId: 99, pointerType: 'touch', button: 0 });
        // Follow-up synthetic click on preview button within 350ms must be deduped!
        previewBtn.click();
      } else if (sc.override === 'right_click_down') {
        h.grid.dispatchEvent({
          type: 'pointerdown', pointerId: sc.pointerId, pointerType: 'mouse', button: 2, buttons: 3,
          clientX: tPos.cx, clientY: tPos.cy, localX: tPos.cx, localY: tPos.cy, timeStamp: h.clk.now(),
        });
        h.grid.dispatchEvent({
          type: 'pointerup', pointerId: sc.pointerId, pointerType: 'mouse', button: 2, buttons: 1,
          clientX: tPos.cx, clientY: tPos.cy, localX: tPos.cx, localY: tPos.cy, timeStamp: h.clk.now(),
        });
      } else if (sc.override === 'right_click_chorded') {
        h.grid.dispatchEvent({
          type: 'pointermove', pointerId: sc.pointerId, pointerType: 'mouse', button: 2, buttons: 3,
          clientX: tPos.cx, clientY: tPos.cy, localX: tPos.cx, localY: tPos.cy, timeStamp: h.clk.now(),
        });
        h.grid.dispatchEvent({
          type: 'contextmenu', button: 2,
          clientX: tPos.cx, clientY: tPos.cy,
        });
        h.grid.dispatchEvent({
          type: 'pointermove', pointerId: sc.pointerId, pointerType: 'mouse', button: 2, buttons: 1,
          clientX: tPos.cx, clientY: tPos.cy, localX: tPos.cx, localY: tPos.cy, timeStamp: h.clk.now(),
        });
      }

      // Capture must already be released & activePointerId retired immediately on override
      assert.equal(h.ctrl.input.getState().activePointerId, null, `${sc.name}: activePointerId retired on override`);
      assert.equal(h.capturedPointers.has(sc.pointerId), false, `${sc.name}: pointer capture released on override`);
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [], `${sc.name}: chain empty immediately after override`);

      if (sc.expectClaim) {
        assert.equal(h.ctrl.hooks.getState().score, 8, `${sc.name}: QUART banked for 8`);
        assert.deepEqual(h.ctrl.hooks.getState().foundWords, ['QUART'], `${sc.name}: QUART claimed once`);
      } else {
        assert.equal(h.ctrl.hooks.getState().score, 0, `${sc.name}: zero points on clear`);
        assert.deepEqual(h.ctrl.hooks.getState().foundWords, [], `${sc.name}: zero claims on clear`);
      }

      // 3. Residual wiggle + lift (pointerup) on T + synthetic click on T cell must produce ZERO T and ZERO audio steps!
      h.ctrl.hooks.clearAudioLog();
      h.grid.dispatchEvent({
        type: 'pointermove', pointerId: sc.pointerId, pointerType: sc.pointerType, button: -1, buttons: 1,
        clientX: tPos.cx + 2, clientY: tPos.cy + 2, localX: tPos.cx + 2, localY: tPos.cy + 2, timeStamp: h.clk.now(),
      });
      const liftEvt = h.grid.dispatchEvent({
        type: 'pointerup', pointerId: sc.pointerId, pointerType: sc.pointerType, button: 0, buttons: 0,
        clientX: tPos.cx, clientY: tPos.cy, localX: tPos.cx, localY: tPos.cy, timeStamp: h.clk.now(),
      });
      assert.equal(liftEvt.defaultPrevented, true, `${sc.name}: residual pointerup consumed`);

      const tCellEl = h.gridCellEl(3);
      assert.ok(tCellEl, 'T gridcell exists');
      const synthClick = h.grid.dispatchEvent({ type: 'click', target: tCellEl, detail: 1 });
      assert.equal(synthClick.defaultPrevented, true, `${sc.name}: residual synthetic click on T consumed`);

      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [], `${sc.name}: NO stray T after lift + synthetic click`);
      assert.equal(h.ctrl.hooks.getState().activeWord, '', `${sc.name}: activeWord stays empty after lift + click`);
      const postLiftSteps = h.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'trace_step' || e.cue === 'reject_duplicate');
      assert.equal(postLiftSteps.length, 0, `${sc.name}: zero trace_step or duplicate audio on residual lift/click`);

      if (sc.expectClaim) {
        assert.deepEqual(h.ctrl.hooks.getState().foundWords, ['QUART'], `${sc.name}: QUART still claimed strictly once`);
        assert.equal(h.ctrl.hooks.getState().score, 8);
      } else {
        assert.deepEqual(h.ctrl.hooks.getState().foundWords, [], `${sc.name}: still zero claims`);
        assert.equal(h.ctrl.hooks.getState().score, 0);
      }

      // 4. Begin PINE immediately (at +0 ms — zero 350 ms lockout!) via pointer drag
      h.dragAndRelease([8, 9, 10, 11], { pointerId: sc.nextPointerId, pointerType: sc.pointerType });
      const finalSt = h.ctrl.hooks.getState();
      const expectedWords = sc.expectClaim ? ['QUART', 'PINE'] : ['PINE'];
      const expectedScore = sc.expectClaim ? 17 : 9;
      assert.deepEqual(finalSt.foundWords, expectedWords, `${sc.name}: immediate PINE succeeds without waiting`);
      assert.equal(finalSt.score, expectedScore, `${sc.name}: score reflects immediate PINE (${expectedScore})`);
      assert.deepEqual(finalSt.unlockedSpecimens, ['AR-OF-01'], `${sc.name}: PINE unlocks Forest Specimen`);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 5. Independent AT click on cell P (8) immediately after retired lift at T (3) works at +0 ms (only T/Qu click is consumed)
  {
    const h = makeWorkbenchHarness(dict);
    try {
      const tPos = h.holdDragPath([0, 1, 2, 3], { pointerId: 7, pointerType: 'touch' });
      h.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', target: h.doc.body });
      h.grid.dispatchEvent({
        type: 'pointerup', pointerId: 7, pointerType: 'touch', button: 0, buttons: 0,
        clientX: tPos.cx, clientY: tPos.cy, localX: tPos.cx, localY: tPos.cy, timeStamp: h.clk.now(),
      });
      // Immediately click P (cell 8) via AT click at +0ms (no synthetic click on T happened)
      const pCellEl = h.gridCellEl(8);
      h.grid.dispatchEvent({ type: 'click', target: pCellEl, detail: 1 });
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [8], 'immediate independent AT click on P starts P without waiting');
      assert.equal(h.ctrl.hooks.getState().activeWord, 'P');
    } finally {
      h.ctrl.destroy();
    }
  }
});

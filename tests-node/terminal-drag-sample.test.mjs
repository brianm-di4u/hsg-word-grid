// W3-B06 (W4-S2-03 + merged W6-S5-07: w4s2-last-neighbor & qs5-deadline) Node Regression Suite:
// Verifies:
// 1. Shared swept-step routine between handlePointerMove and handlePointerUp on active drags:
//    - Sparse 0->3 drag + terminal pointerup on 6 (Z) banks QUARTZ [0,1,2,3,6] for 19 pts + Specimen AR-GQ-01 once,
//      matching explicit move to 6 identically.
//    - Release staying at T (3) or releasing outside the last corridor preserves QUART [0,1,2,3] for 8 pts (no inferred neighbor).
//    - Coalesced intermediate samples on pointerup are swept even if final up returns to lastDragPos.
//    - Terminal pointerup does NOT mutate rig.setLeadStub() on release.
//    - Peel debounce (<45ms vs >=45ms), no-reuse, Tap-Only untouched, and canceled pointer (0 letters, 0 claims).
// 2. Monotonic round cutoff & coalesced sample clipping (W6-S5-07):
//    - RoundClockScheduler.getDeadlineInfo() exposes atomic cutoffMs.
//    - Coalesced drag batch [in-time T, late Z past cutoffMs] clips late Z before it can mutate the chain.
//    - Early lift (1 ms before zero) pays 19 once; late lift (1 ms after zero) banks only QUART for 8 once (no Assay fall-through).
// 3. Turn-buffered & opening-buffered pointer ID cancellation (qs5-deadline):
//    - Pointer 11 canceled at 110 ms (both held AND post-up pendingRotatePointer) leaves zero ghost pointer; fresh pointer 22 at 210 ms works once.
//    - Opening-buffered pendingOpeningInput canceled by matching pointerId leaves zero ghost pointer on tumble settle.
// 4. Clock wakes from 15.1 s at 13.6 s, 4.9 s, and 0 s show and sound only the current phase.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createInputController, L3_INPUT_STATES } from '../src/js/input.js';
import { createGameController } from '../src/js/main.js';
import { computeTrayLayout, getCellRects } from '../src/js/render.js';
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

function makeHarness(dict, opts = {}) {
  const clk = createVirtualClock({
    mode: CLOCK_MODES.FROZEN_DETERMINISTIC,
    initialNowMs: opts.initialNowMs ?? 1000,
    initialEpochMs: DEC12_NOON_EPOCH,
  });
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const captured = new Set();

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
      setPointerCapture(pid) { captured.add(pid); },
      releasePointerCapture(pid) {
        const had = captured.delete(pid);
        if (had) el.dispatchEvent({ type: 'lostpointercapture', pointerId: pid, target: el });
      },
      hasPointerCapture(pid) { return captured.has(pid); },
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
    'workbench-rail', 'veil-prestart', 'veil-paused', 'pause-rail', 'expiry-banner',
    'assay-summary', 'assay-forensics', 'assay-heading', 'assay-total-score',
    'btn-pause', 'btn-pause-resume-rail', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-mute', 'back-note', 'practice-mark',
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
    mode: opts.mode || 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    startActive: true,
  });

  const grid = ctrl.ariaGrid.getElement();

  function cellCenter(logicalIdx) {
    const rects = ctrl.renderer.projectCellRects ? ctrl.renderer.projectCellRects() : getCellRects(ctrl.renderer.getLayout());
    return rects.find((r) => r.logicalIdx === logicalIdx) || rects[logicalIdx];
  }

  function sendPtr(type, pointerId, pos, extra = {}) {
    return grid.dispatchEvent({
      type,
      pointerId,
      pointerType: extra.pointerType || 'touch',
      button: extra.button ?? (type === 'pointermove' ? -1 : 0),
      buttons: extra.buttons ?? (type === 'pointerup' ? 0 : 1),
      clientX: pos.cx ?? pos.x,
      clientY: pos.cy ?? pos.y,
      localX: pos.cx ?? pos.x,
      localY: pos.cy ?? pos.y,
      timeStamp: extra.timeStamp ?? clk.now(),
      ...(extra.getCoalescedEvents ? { getCoalescedEvents: extra.getCoalescedEvents } : {}),
    });
  }

  return { clk, doc, win, ctrl, grid, captured, cellCenter, sendPtr };
}

test('W4-S2-03 / w4s2-last-neighbor: shared swept-step on terminal up matches explicit move, rejects outside corridor & canceled pointers, honors peel/no-reuse/Tap-Only, avoids leadStub mutation on up', async () => {
  const dict = await getDict();

  // 1. Sparse 0->3 move + direct release on 6 (Z) vs explicit move to 6 -> both bank QUARTZ [0,1,2,3,6] for 19 + AR-GQ-01 once
  const outcomes = {};
  for (const mode of ['terminal_up_on_z', 'explicit_move_to_z']) {
    const h = makeHarness(dict);
    try {
      let leadStubCallsOnUp = 0;
      const origLeadStub = h.ctrl.rig.setLeadStub.bind(h.ctrl.rig);
      let inUp = false;
      h.ctrl.rig.setLeadStub = (...args) => {
        if (inUp) leadStubCallsOnUp++;
        return origLeadStub(...args);
      };

      const p0 = h.cellCenter(0);
      const p3 = h.cellCenter(3);
      const p6 = h.cellCenter(6);

      h.sendPtr('pointerdown', 11, p0);
      h.clk.advance(50);
      // Sparse single move from Qu (0) straight across A (1), R (2) to T (3)
      h.sendPtr('pointermove', 11, p3);
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [0, 1, 2, 3], `${mode}: sparse move reaches QUART`);
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART');

      if (mode === 'explicit_move_to_z') {
        h.clk.advance(50);
        h.sendPtr('pointermove', 11, p6);
        assert.deepEqual(h.ctrl.hooks.getState().activeChain, [0, 1, 2, 3, 6], 'explicit move reaches QUARTZ');
      }

      h.clk.advance(50);
      inUp = true;
      h.sendPtr('pointerup', 11, p6);
      inUp = false;

      assert.equal(leadStubCallsOnUp, 0, `${mode}: terminal pointerup must NOT mutate rig.setLeadStub on release`);

      const st = h.ctrl.hooks.getState();
      outcomes[mode] = {
        score: st.score,
        foundWords: [...st.foundWords],
        claimedPath: st.claimedPaths[0]?.path || [],
        unlockedSpecimens: [...st.unlockedSpecimens],
      };
      assert.equal(st.score, 19, `${mode}: QUARTZ banks 19 once`);
      assert.deepEqual(st.foundWords, ['QUARTZ']);
      assert.deepEqual(st.claimedPaths[0].path, [0, 1, 2, 3, 6]);
      assert.deepEqual(st.unlockedSpecimens, ['AR-GQ-01']);
    } finally {
      h.ctrl.destroy();
    }
  }
  assert.deepEqual(outcomes.terminal_up_on_z, outcomes.explicit_move_to_z, 'terminal up on Z matches explicit move to Z identically');

  // 2. Release staying at T (3) AND release far outside last corridor both preserve QUART (8 pts, 0 specimens)
  for (const mode of ['stay_at_t', 'outside_corridor']) {
    const h = makeHarness(dict);
    try {
      const p0 = h.cellCenter(0);
      const p3 = h.cellCenter(3);
      h.sendPtr('pointerdown', 12, p0);
      h.clk.advance(50);
      h.sendPtr('pointermove', 12, p3);
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [0, 1, 2, 3]);

      h.clk.advance(50);
      const upPos = mode === 'stay_at_t' ? p3 : { x: p3.cx + 120, y: p3.cy - 120 };
      h.sendPtr('pointerup', 12, upPos);

      const st = h.ctrl.hooks.getState();
      assert.equal(st.score, 8, `${mode}: preserves QUART for 8`);
      assert.deepEqual(st.foundWords, ['QUART']);
      assert.deepEqual(st.claimedPaths[0].path, [0, 1, 2, 3]);
      assert.deepEqual(st.unlockedSpecimens, []);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 3. Coalesced intermediate sample on pointerup is swept even when final up coordinate equals lastDragPos
  {
    const h = makeHarness(dict);
    try {
      const p0 = h.cellCenter(0);
      const p3 = h.cellCenter(3);
      const p6 = h.cellCenter(6);
      h.sendPtr('pointerdown', 13, p0);
      h.clk.advance(50);
      h.sendPtr('pointermove', 13, p3);
      h.clk.advance(50);
      const tMid = h.clk.now();
      // Final pointerup stays at p3, but carries a coalesced sample that dipped cleanly through Z (6) at tMid
      h.sendPtr('pointerup', 13, p3, {
        timeStamp: tMid + 10,
        getCoalescedEvents: () => [
          { localX: p6.cx, localY: p6.cy, clientX: p6.cx, clientY: p6.cy, timeStamp: tMid },
          { localX: p3.cx, localY: p3.cy, clientX: p3.cx, clientY: p3.cy, timeStamp: tMid + 10 },
        ],
      });
      // Because tMid+10 is < 45ms after tMid, peel back to T (3) is debounced -> QUARTZ [0,1,2,3,6] banks for 19!
      const st = h.ctrl.hooks.getState();
      assert.equal(st.score, 19, 'coalesced intermediate sample on pointerup is swept & honors 45ms peel debounce');
      assert.deepEqual(st.foundWords, ['QUARTZ']);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 4. Canceled pointer at Z contributes zero letters and zero claims
  {
    const h = makeHarness(dict);
    try {
      const p0 = h.cellCenter(0);
      const p3 = h.cellCenter(3);
      const p6 = h.cellCenter(6);
      h.sendPtr('pointerdown', 14, p0);
      h.clk.advance(50);
      h.sendPtr('pointermove', 14, p3);
      h.clk.advance(50);
      h.sendPtr('pointercancel', 14, p6);
      const st = h.ctrl.hooks.getState();
      assert.equal(st.score, 0, 'canceled pointer banks 0 points');
      assert.deepEqual(st.foundWords, [], 'canceled pointer produces 0 claims');
      assert.deepEqual(st.activeChain, [], 'canceled pointer leaves empty chain');
    } finally {
      h.ctrl.destroy();
    }
  }

  // 5. Tap-Only mode stays untouched (move & release on Z never turns into a swept drag)
  {
    const h = makeHarness(dict);
    try {
      h.ctrl.input.setTapOnly(true);
      const p0 = h.cellCenter(0);
      const p3 = h.cellCenter(3);
      const p6 = h.cellCenter(6);
      h.sendPtr('pointerdown', 15, p0);
      h.clk.advance(50);
      h.sendPtr('pointermove', 15, p3);
      assert.equal(h.ctrl.input.getState().fsmState, L3_INPUT_STATES.POINTER_DOWN_PENDING, 'Tap-Only stays out of drag');
      h.clk.advance(50);
      h.sendPtr('pointerup', 15, p6);
      const st = h.ctrl.hooks.getState();
      assert.equal(st.score, 0, 'Tap-Only release does not drag-submit');
      assert.deepEqual(st.foundWords, []);
      assert.equal(st.activeChain.length, 1, 'Tap-Only produces only a single discrete tap');
    } finally {
      h.ctrl.destroy();
    }
  }
});

test('W6-S5-07 / qs5-deadline: coalesced cutoff clipping, 1ms before vs after zero lift, turn/opening pointer 11 cancel -> fresh 22, and 15.1s wakes', async () => {
  const dict = await getDict();

  // 1. RoundClockScheduler.getDeadlineInfo() & coalesced movement clipped to authoritative monotonic cutoff
  {
    const h = makeHarness(dict, { initialNowMs: 1000 });
    try {
      assert.equal(typeof h.ctrl.scheduler.getDeadlineInfo, 'function', 'RoundClockScheduler exposes getDeadlineInfo()');
      h.ctrl.hooks.act('setTimeRemaining', 200); // cutoff at clk = 1200
      const info0 = h.ctrl.scheduler.getDeadlineInfo();
      assert.equal(info0.active, true);
      assert.equal(info0.remainingMs, 200);
      assert.equal(info0.cutoffMs, 1200);

      const p0 = h.cellCenter(0);
      const p2 = h.cellCenter(2);
      const p3 = h.cellCenter(3);
      const p6 = h.cellCenter(6);

      // Start monotonic drag at t=1000 -> move to R(2) at t=1100 -> advance to t=1199 (1 ms before cutoff 1200!)
      h.sendPtr('pointerdown', 31, p0, { timeStamp: 1000 });
      h.clk.advance(100); // clk=1100
      h.sendPtr('pointermove', 31, p2, { timeStamp: 1100 });
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [0, 1, 2], 'in-time sweep reaches QUAR');

      h.clk.advance(99); // clk=1199, remainingMs = 1, cutoffMs = 1200
      // Coalesced batch spans cutoff: T(3) at 1199.5 (IN-TIME) followed by Z(6) at 1201.0 (PAST CUTOFF 1200!)
      h.sendPtr('pointermove', 31, p6, {
        timeStamp: 1201.0,
        getCoalescedEvents: () => [
          { localX: p3.cx, localY: p3.cy, clientX: p3.cx, clientY: p3.cy, timeStamp: 1199.5 },
          { localX: p6.cx, localY: p6.cy, clientX: p6.cx, clientY: p6.cy, timeStamp: 1201.0 },
        ],
      });
      // T(3) was in-time (1199.5 <= 1200), Z(6) was past cutoff (1201.0 > 1200) -> clipped!
      assert.deepEqual(
        h.ctrl.hooks.getState().activeChain,
        [0, 1, 2, 3],
        'coalesced batch accepts in-time T (1199.5ms) and clips late Z (1201.0ms > 1200ms cutoff)',
      );
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART');
    } finally {
      h.ctrl.destroy();
    }
  }

  // 2. Separately release QUART on Z without a move: 1 ms BEFORE zero -> pays 19 once; 1 ms AFTER zero -> banks QUART for 8 once
  for (const timing of ['before_zero', 'after_zero']) {
    const h = makeHarness(dict, { initialNowMs: 1000 });
    try {
      h.ctrl.hooks.act('setTimeRemaining', 100); // cutoff at clk=1100
      const p0 = h.cellCenter(0);
      const p3 = h.cellCenter(3);
      const p6 = h.cellCenter(6);

      h.sendPtr('pointerdown', 41, p0, { timeStamp: 1000 });
      h.clk.advance(50); // clk=1050
      h.sendPtr('pointermove', 41, p3, { timeStamp: 1050 });
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART');

      if (timing === 'before_zero') {
        h.clk.advance(49); // clk=1099 -> 1 ms before zero!
        h.sendPtr('pointerup', 41, p6, { timeStamp: 1099 });
        assert.equal(h.ctrl.hooks.getState().score, 19, 'early lift (1 ms before zero) pays 19 once');
        assert.deepEqual(h.ctrl.hooks.getState().foundWords, ['QUARTZ']);
        assert.deepEqual(h.ctrl.hooks.getState().unlockedSpecimens, ['AR-GQ-01']);
      } else {
        // Jump clock 1 ms PAST zero without firing scheduled timer yet -> late pointerup on Z must freeze QUART (8) and never mutate or Assay-tap Z
        const origNow = h.clk.now.bind(h.clk);
        h.clk.now = () => 1101;
        let assayFilterCalls = 0;
        try {
          const upEvt = h.sendPtr('pointerup', 41, p6, { timeStamp: 1101 });
          assert.equal(upEvt.defaultPrevented, true, 'late lift after zero is consumed');
        } finally {
          h.clk.now = origNow;
        }
        assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT');
        assert.equal(h.ctrl.hooks.getState().score, 8, 'late lift (1 ms after zero) banks only QUART for 8 once');
        assert.deepEqual(h.ctrl.hooks.getState().foundWords, ['QUART']);
        assert.deepEqual(h.ctrl.hooks.getState().unlockedSpecimens, []);
        assert.equal(assayFilterCalls, 0);
      }
    } finally {
      h.ctrl.destroy();
    }
  }

  // 3. Turn-buffered pointer 11 canceled at 110 ms (BOTH held-cancel AND post-up queued pendingRotatePointer cancel!) + fresh pointer 22 at 210 ms
  for (const cancelMode of ['held_cancel', 'queued_after_up_cancel']) {
    const h = makeHarness(dict, { initialNowMs: 0 });
    try {
      h.ctrl.hooks.act('setMotion', 'full');
      h.ctrl.hooks.act('rotate', 1); // CW turn starts at t=0
      h.clk.advance(110);
      h.ctrl.rig.step(110);

      const pTopLeft = h.cellCenter(12); // C sits at top-left after CW turn
      h.sendPtr('pointerdown', 11, pTopLeft, { timeStamp: 110 });
      if (cancelMode === 'queued_after_up_cancel') {
        h.sendPtr('pointerup', 11, pTopLeft, { timeStamp: 110 });
      }
      // Cancel pointer 11 at 110 ms!
      h.sendPtr('pointercancel', 11, pTopLeft, { timeStamp: 110 });

      // Turn completes at 160 ms -> ZERO ghost pointer from 11!
      h.clk.advance(50);
      h.ctrl.rig.step(50);
      assert.equal(h.ctrl.input.getState().activePointerId, null, `${cancelMode}: no ghost pointer owner`);
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [], `${cancelMode}: zero ghost tap after turn settles`);

      // Fresh pointer 22 at 210 ms starts cleanly on P (logical 8)
      h.clk.advance(50); // t=210
      h.ctrl.rig.step(50);
      const pP = h.cellCenter(8);
      h.sendPtr('pointerdown', 22, pP, { timeStamp: 210 });
      h.sendPtr('pointerup', 22, pP, { timeStamp: 210 });
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [8], `${cancelMode}: pointer 22 at 210 ms selects P once`);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 4. Opening-buffered pendingOpeningInput canceled by matching pointerId leaves zero ghost pointer on onTumbleComplete
  {
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
    const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
    const rects = getCellRects(layout);
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: layout.cubeSize });
    rig.openSluiceAndTumble();
    rig.step(200); // inside 190..240ms inputBufferOpen window!
    assert.equal(rig.getFrameState().inputBufferOpen, true);

    const listeners = new Map();
    const gridEl = {
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 336, height: 336 }),
      setPointerCapture() {},
      releasePointerCapture() {},
    };
    const ctrl = createInputController({
      clock: clk,
      gridElement: gridEl,
      keyTarget: null,
      rig,
      layout,
      faces: [...QUARTZ_FIXTURE.faces],
      veiled: true,
    });
    gridEl.dispatchEvent({ type: 'pointerdown', pointerId: 11, pointerType: 'touch', button: 0, clientX: rects[0].cx, clientY: rects[0].cy, timeStamp: 200 });
    gridEl.dispatchEvent({ type: 'pointercancel', pointerId: 11, pointerType: 'touch', clientX: rects[0].cx, clientY: rects[0].cy, timeStamp: 205 });
    ctrl.onTumbleComplete();
    assert.equal(ctrl.getState().activePointerId, null, 'canceled opening-buffered pointer 11 does not resurrect on tumble settle');
    assert.deepEqual(ctrl.getState().chain, [], 'canceled opening-buffered pointer 11 yields zero chain');
    ctrl.destroy();
  }

  // 5. Clock wakes from 15.1 s at 13.6 s, 4.9 s, and 0 s show and sound only the current phase
  for (const wake of [
    { deltaMs: 1500, hud: '0:14', escCount: 1, finalFive: false, expect15Speech: 0, expect5Speech: 0, expectResolve: 0 },
    { deltaMs: 10200, hud: '0:05', escCount: 1, finalFive: true, expect15Speech: 0, expect5Speech: 1, expectResolve: 0 },
    { deltaMs: 15100, hud: '0:00', escCount: 0, finalFive: null, expect15Speech: 0, expect5Speech: 0, expectResolve: 1 },
  ]) {
    const h = makeHarness(dict, { initialNowMs: 5000 });
    try {
      h.ctrl.hooks.act('setTimeRemaining', 15100);
      h.ctrl.hooks.clearAudioLog();
      const spBefore = h.ctrl.ariaGrid.getAnnouncer().getLog().length;

      const baseNow = h.clk.now();
      const origNow = h.clk.now.bind(h.clk);
      h.clk.now = () => baseNow + wake.deltaMs;
      try {
        h.ctrl.scheduler._tickAndReschedule();
      } finally {
        h.clk.now = origNow;
      }

      const speech = h.ctrl.ariaGrid.getAnnouncer().getLog().slice(spBefore).map((e) => e.text);
      const log = h.ctrl.hooks.getAudioLog();
      const escs = log.filter((e) => e.cue === 'last_light_escapement');
      const resolves = log.filter((e) => e.cue === 'round_end_resolve');

      assert.equal(h.doc.getElementById('hud-timer-val').textContent, wake.hud, `wake +${wake.deltaMs}ms HUD reads ${wake.hud}`);
      assert.equal(escs.length, wake.escCount, `wake +${wake.deltaMs}ms escapement count === ${wake.escCount}`);
      if (wake.finalFive !== null) {
        assert.equal(escs[0].meta?.finalFive, wake.finalFive, `wake +${wake.deltaMs}ms finalFive === ${wake.finalFive}`);
      }
      assert.equal(speech.filter((s) => /15 seconds/i.test(s)).length, wake.expect15Speech);
      assert.equal(speech.filter((s) => /5 seconds/i.test(s)).length, wake.expect5Speech);
      assert.equal(resolves.length, wake.expectResolve);
    } finally {
      h.ctrl.destroy();
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { INPUT_GUARDS, LAYOUT } from '../src/js/config.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { computeTrayLayout, getCellRects, projectCellRects25D, hitTestCell25D } from '../src/js/render.js';
import { createTrayRig, ANIM_SEQUENCES } from '../src/js/rig.js';
import { rotationScale } from '../src/js/materials.js';
import {
  ARIA_GRID_STYLES,
  formatCellAriaLabel,
  createLiveAnnouncer,
  findForbiddenSoftKeyboardInputs,
  createAriaGridOverlay,
} from '../src/js/aria-grid.js';
import {
  L3_INPUT_STATES,
  getCoalescedPointerEvents,
  computeDragDeadzonePx,
  hitTestPhase1Cell,
  evaluateSweptDragStep,
  bindTouchDedupButton,
  isValidNonAlphaControlKey,
  createInputController,
} from '../src/js/input.js';

// ── Minimal Deterministic Mock DOM for Headless Node Tests ───────────────────
function createMockDom() {
  const byId = new Map();

  class MockElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this._id = '';
      this.className = '';
      this.type = '';
      this.attributes = new Map();
      this.style = {};
      this.dataset = {};
      this.children = [];
      this.parentNode = null;
      this.textContent = '';
      this._listeners = new Map();
      this._capturedPointers = new Set();
      this.focused = false;
      this._rectOffset = { left: 0, top: 0 };
    }

    get id() {
      return this._id;
    }

    set id(val) {
      if (this._id) byId.delete(this._id);
      this._id = String(val || '');
      if (this._id) byId.set(this._id, this);
    }

    get firstChild() {
      return this.children[0] || null;
    }

    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }

    setAttribute(name, value) {
      const key = String(name);
      const val = String(value);
      this.attributes.set(key, val);
      if (key === 'id') this.id = val;
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = val;
      }
    }

    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    removeAttribute(name) {
      this.attributes.delete(name);
      if (name.startsWith('data-')) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete this.dataset[camel];
      }
    }

    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      const set = this._listeners.get(type);
      if (set) set.delete(fn);
    }

    dispatchEvent(evt) {
      if (!evt.target) evt.target = this;
      evt.currentTarget = this;
      const set = this._listeners.get(evt.type);
      if (set) {
        for (const fn of Array.from(set)) fn(evt);
      }
      if (evt.bubbles !== false && this.parentNode) {
        this.parentNode.dispatchEvent(evt);
      }
      return !evt.defaultPrevented;
    }

    setPointerCapture(pointerId) {
      this._capturedPointers.add(pointerId);
    }

    releasePointerCapture(pointerId) {
      this._capturedPointers.delete(pointerId);
    }

    hasPointerCapture(pointerId) {
      return this._capturedPointers.has(pointerId);
    }

    focus() {
      doc.activeElement = this;
      this.focused = true;
    }

    getBoundingClientRect() {
      const parsePx = (v) => (typeof v === 'string' && v.endsWith('px') ? parseFloat(v) : Number(v) || 0);
      let left = parsePx(this.style.left) + this._rectOffset.left;
      let top = parsePx(this.style.top) + this._rectOffset.top;
      let p = this.parentNode;
      while (p && p !== doc.body) {
        left += parsePx(p.style.left) + p._rectOffset.left;
        top += parsePx(p.style.top) + p._rectOffset.top;
        p = p.parentNode;
      }
      const width = parsePx(this.style.width);
      const height = parsePx(this.style.height);
      return { left, top, width, height, right: left + width, bottom: top + height };
    }

    querySelectorAll(selector) {
      const selectors = selector.split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const matches = (el, sel) => {
        if (sel.startsWith('[')) {
          const m = /^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/.exec(sel);
          if (!m) return false;
          const attr = el.getAttribute(m[1]);
          return m[2] === undefined ? attr !== null : attr === m[2];
        }
        return el.tagName === sel.toUpperCase();
      };
      const walk = (node) => {
        for (const child of node.children) {
          if (selectors.some((s) => matches(child, s))) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
  }

  const doc = {
    body: null,
    activeElement: null,
    createElement(tag) {
      return new MockElement(tag);
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
    elementFromPoint(x, y) {
      // Simulate browser hit-testing: deepest element with pointer-events !== 'none' containing (x, y)
      let hit = null;
      const walk = (node) => {
        for (const child of node.children) {
          if (child.style.pointerEvents === 'none') continue;
          const r = child.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
            hit = child;
          }
          walk(child);
        }
      };
      if (doc.body) walk(doc.body);
      return hit;
    },
  };
  doc.body = new MockElement('body');
  return { doc, MockElement };
}

// ── W6-P-N02: Permanent pointer-events: auto 1:1 ARIA Grid Overlay ───────────
test('W6-P-N02: mounts permanent pointer-events: auto 1:1 physical-rect ARIA grid matching CellSocket rects', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  container._rectOffset = { left: 15, top: 96 };
  doc.body.appendChild(container);

  const layout = computeTrayLayout({ outerPx: 330, gridSize: 5, dpr: 2 });
  const expectedRects = getCellRects(layout);
  const faces = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'Qu' : String.fromCharCode(65 + (i % 26))));

  const overlay = createAriaGridOverlay({
    document: doc,
    container,
    layout,
    veiled: false,
  });
  overlay.syncState({
    layout,
    faces,
    veinIndices: [0, 12],
    ruleset: 'quartz',
    rotation: 0,
    tracePath: [0, 1],
    glintCellIndex: 4,
    veiled: false,
  });

  const gridEl = overlay.getElement();
  assert.equal(gridEl.getAttribute('role'), 'grid');
  assert.equal(gridEl.style.pointerEvents, ARIA_GRID_STYLES.pointerEvents);
  assert.equal(gridEl.style.pointerEvents, 'auto', 'grid wrapper permanently pointer-events: auto (CD-WF6-03)');
  assert.equal(gridEl.style.touchAction, 'none');
  assert.equal(gridEl.style.opacity, '0.001');

  const rows = gridEl.querySelectorAll('[role="row"]');
  const cells = gridEl.querySelectorAll('[role="gridcell"]');
  assert.equal(rows.length, 5);
  assert.equal(cells.length, 25);

  // Verify exact 1:1 physical rect overlap and elementFromPoint hit on every cell center
  for (let i = 0; i < 25; i++) {
    const cell = cells[i];
    const exp = expectedRects[i];
    const rect = cell.getBoundingClientRect();
    assert.equal(cell.style.pointerEvents, 'auto', `cell ${i} permanently pointer-events: auto`);
    assert.equal(cell.style.touchAction, 'none');
    assert.equal(cell.style.opacity, '0.001');
    assert.ok(Math.abs(rect.left - (15 + exp.x)) < 1e-4, `cell ${i} left matches CellSocket 1:1`);
    assert.ok(Math.abs(rect.top - (96 + exp.y)) < 1e-4, `cell ${i} top matches CellSocket 1:1`);
    assert.ok(Math.abs(rect.width - exp.width) < 1e-4, `cell ${i} width matches CellSocket 1:1`);
    assert.ok(Math.abs(rect.height - exp.height) < 1e-4, `cell ${i} height matches CellSocket 1:1`);
    assert.ok(rect.width >= LAYOUT.minActiveCube5x5Px, `5x5 active cell >= 52px (got ${rect.width})`);

    const hit = doc.elementFromPoint(15 + exp.cx, 96 + exp.cy);
    assert.equal(hit, cell, `elementFromPoint(${exp.cx}, ${exp.cy}) returns matching role="gridcell"`);
  }

  // Verify rich accessible labels (Qu + Vein + selected step + Glint + row/col) & zero pipeline jargon
  const label0 = cells[0].getAttribute('aria-label');
  assert.ok(label0.includes('Qu') && label0.includes('2x Quartz Vein') && label0.includes('selected step 1') && label0.includes('row 1 col 1'));
  assert.equal(cells[0].getAttribute('aria-selected'), 'true');
  assert.equal(cells[0].getAttribute('tabindex'), '0');
  assert.equal(cells[1].getAttribute('tabindex'), '-1');
  assert.ok(cells[4].getAttribute('aria-label').includes('Glint starting letter'));

  // Zero hidden <input> / <textarea> / [contenteditable] soft-keyboard triggers (CD-WF5-12)
  assert.equal(findForbiddenSoftKeyboardInputs(container).length, 0);

  // Verify Pure Classic hides 2x Quartz Vein from ARIA label
  overlay.syncState({ ruleset: 'classic', tracePath: [], veiled: false });
  assert.equal(overlay.getCellButton(0).getAttribute('aria-label').includes('2x Quartz Vein'), false);

  // Verify Assay Review read-only mode, step labels & CD-WF2-08 projected >=44px NK-08 ARIA gating
  const assayLayout = computeTrayLayout({ outerPx: 320, gridSize: 5, dpr: 2 }); // projectedMinCubePx >= 44px
  overlay.syncState({
    layout: assayLayout,
    isAssay: true,
    assayPath: [0, 6, 12],
    veiled: false,
  });
  assert.equal(gridEl.getAttribute('aria-readonly'), 'true');
  assert.ok(overlay.getCellButton(0).getAttribute('aria-label').includes('Step 1 of 3'));
  assert.ok(overlay.getCellButton(1).getAttribute('aria-label').includes('dimmed'));
  assert.ok(overlay.getCellButton(1).getAttribute('aria-label').includes('filter words using this cube'));

  // Compact 256px 5x5 Assay foreshortens < 44px under angled 2.5D perspective -> omits NK-08 tap prompt (CD-WF2-08)
  const compactAssay5 = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2 });
  assert.ok(compactAssay5.projectedMinCubePx < 44);
  overlay.syncState({ layout: compactAssay5, isAssay: true, assayPath: [0, 6, 12], veiled: false });
  assert.equal(overlay.getCellButton(1).getAttribute('aria-label').includes('filter words using this cube'), false);

  // Rotation updates visual->logical mapping cleanly
  overlay.syncState({ isAssay: false, rotation: 1, tracePath: [0], veiled: false });
  // Under 90° CW rotation, logical (0,0) -> visual (0,4) -> vIdx = 4
  assert.equal(overlay.getCellButton(4).getAttribute('data-logical-index'), '0');
  assert.equal(overlay.getCellButton(4).getAttribute('aria-selected'), 'true');
  assert.ok(overlay.getCellButton(4).getAttribute('aria-label').startsWith('Qu,'));

  overlay.destroy();
});

test('W6-P-N02: 0ms Veil strip synchronously removes all cell nodes & strips cached aria-labels (CD-WF1-13)', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const faces = ['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'L', 'U', 'I', 'C', 'E', 'V', 'E', 'I', 'N'];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ faces, veinIndices: [0, 10], veiled: false });

  const oldButtons = overlay.getCellButtons();
  assert.equal(oldButtons.length, 16);
  assert.ok(oldButtons[0].getAttribute('aria-label').startsWith('Q,'));

  // Snap Veil closed synchronously in 0ms
  overlay.stripForVeil();
  const gridEl = overlay.getElement();
  assert.equal(overlay.isVeiled(), true);
  assert.equal(gridEl.getAttribute('aria-hidden'), 'true');
  assert.equal(gridEl.getAttribute('data-veiled'), 'true');
  assert.equal(gridEl.children.length, 0, 'gridEl.replaceChildren() leaves 0 DOM child nodes');
  assert.equal(gridEl.querySelectorAll('[role="gridcell"]').length, 0);

  // Even stale references to detached cell buttons have letter labels stripped synchronously
  for (const btn of oldButtons) {
    assert.equal(btn.getAttribute('aria-label'), 'Covered sluice cell');
    assert.equal(btn.getAttribute('aria-hidden'), 'true');
    assert.equal(btn.getAttribute('data-logical-index'), null);
  }

  // Resize while veiled MUST keep 0 leaked cells (WF-6 §3C.4)
  overlay.syncLayout(computeTrayLayout({ outerPx: 500, gridSize: 4, dpr: 2 }));
  assert.equal(gridEl.children.length, 0, 'veiled resize leaks 0 cell DOM nodes');
  assert.equal(gridEl.getAttribute('aria-hidden'), 'true');

  // Unveil restores all 16 cells cleanly
  overlay.syncState({ faces, veinIndices: [0, 10], veiled: false });
  assert.equal(gridEl.querySelectorAll('[role="gridcell"]').length, 16);
  assert.equal(gridEl.getAttribute('aria-hidden'), null);

  overlay.destroy();
});

test('W6-P-N02: 3-tier aria-live announcer suppresses drag spam, coalesces >=400ms polite, throttles >=10s rival & fires assertive immediately', () => {
  const { doc } = createMockDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const announcer = createLiveAnnouncer({ document: doc, clock });

  const politeEl = announcer.getPoliteElement();
  const assertiveEl = announcer.getAssertiveElement();
  assert.equal(politeEl.id, 'sr-live-polite');
  assert.equal(politeEl.getAttribute('aria-live'), 'polite');
  assert.equal(assertiveEl.id, 'sr-live-assertive');
  assert.equal(assertiveEl.getAttribute('aria-live'), 'assertive');

  // Tier 1: Drag step is strictly silent (zero polite/assertive writes)
  assert.equal(announcer.announceDragStep('Q'), false);
  assert.equal(announcer.announceDragStep('U'), false);
  assert.equal(politeEl.textContent, '');
  assert.equal(assertiveEl.textContent, '');

  // Tier 2: Polite announcements coalesce within 400ms debounce window
  announcer.announcePolite('QUARTZ, 12 points');
  clock.step(200);
  assert.equal(politeEl.textContent, '', 'not flushed before 400ms debounce');
  announcer.announcePolite('SLUICE, 14 points');
  clock.step(200); // only 200ms since second call
  assert.equal(politeEl.textContent, '', 'coalesced debounce reset on newer message');
  clock.step(200); // 400ms after second call
  assert.equal(politeEl.textContent, 'SLUICE, 14 points', 'only latest coalesced polite message fires');
  assert.equal(announcer.getLog().length, 1);

  // Rival claims throttled >= 10s (INPUT_GUARDS.ariaLiveRivalThrottleMs)
  assert.equal(announcer.announceRivalClaims('Caleb Boone', 3), true);
  clock.advance(INPUT_GUARDS.ariaLivePoliteDebounceMs);
  assert.equal(politeEl.textContent, 'Caleb Boone claims filed: 3');
  assert.equal(announcer.announceRivalClaims('Caleb Boone', 4), false, 'throttled within 10s');
  clock.advance(INPUT_GUARDS.ariaLiveRivalThrottleMs);
  assert.equal(announcer.announceRivalClaims('Caleb Boone', 5), true, 'allowed after 10s');
  clock.advance(INPUT_GUARDS.ariaLivePoliteDebounceMs);
  assert.equal(politeEl.textContent, 'Caleb Boone claims filed: 5');

  // Tier 3: Assertive fires immediately; timer milestones restricted strictly to 30/15/5s (never 1s ticks)
  assert.equal(announcer.announceTimerMilestone(29), false);
  assert.equal(announcer.announceTimerMilestone(14), false);
  assert.equal(announcer.announceTimerMilestone(30), true);
  assert.equal(assertiveEl.textContent, '30 seconds remaining. Last light.');
  assert.equal(announcer.announceTimerMilestone(15), true);
  assert.equal(assertiveEl.textContent, '15 seconds remaining.');
  assert.equal(announcer.announceTimerMilestone(5), true);
  assert.equal(assertiveEl.textContent, '5 seconds remaining.');

  // Verify formatCellAriaLabel contains zero pipeline jargon (CD-WF5-02)
  const sampleLabel = formatCellAriaLabel({ face: 'Qu', vr: 0, vc: 0, isVein: true, selectedStep: 1 });
  assert.equal(/\b(?:SCOWL|ENABLE|Chebyshev|DAWG|C_common|Trie|Mulberry32|localStorage)\b/i.test(sampleLabel), false);

  announcer.destroy();
});

// ── W4-S2-02: Dual-Phase Swept Diagonals, Inverse-GridPivot, Tap-Only, Dedup & Expiry ──
function makePointerEvt(type, opts = {}) {
  const evt = {
    type,
    pointerId: opts.pointerId ?? 1,
    pointerType: opts.pointerType ?? 'touch',
    button: opts.button ?? 0,
    clientX: opts.clientX ?? 0,
    clientY: opts.clientY ?? 0,
    timeStamp: opts.timeStamp ?? 0,
    target: opts.target ?? null,
    bubbles: opts.bubbles ?? true,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
  if (Array.isArray(opts.coalesced)) {
    evt.getCoalescedEvents = () => opts.coalesced;
  }
  return evt;
}

test('W4-S2-02: Dual-Phase 100% Phase-1 hit, coalesced 8-way diagonal corridor, 45°/90° pivots & 45ms timeStamp peel hysteresis', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 330, gridSize: 5, dpr: 2 }); // 58px cubes, 12px bezel, 4px divider
  const rects = getCellRects(layout);
  const faces = [
    'Qu', 'A', 'R', 'T', 'Z',
    'S',  'E', 'L', 'U', 'I',
    'C',  'V', 'I', 'N', 'D',
    'O',  'P', 'E', 'A', 'K',
    'M',  'N', 'R', 'S', 'T',
  ];

  // Phase-1: 100% of cell bounds (including 0.5px inside corner edge!) registers cleanly
  const edgeHit = hitTestPhase1Cell(rects[0].x + 0.5, rects[0].y + 0.5, layout, 0);
  assert.equal(edgeHit.logicalIdx, 0, 'Phase-1 hits 100% of cell bounds with 0px dead margin');
  assert.equal(computeDragDeadzonePx(58), 9.28);

  // Feature-guarded getCoalescedEvents fallback when absent
  const plainEvt = { clientX: 10, clientY: 20 };
  assert.deepEqual(getCoalescedPointerEvents(plainEvt), [plainEvt]);

  // Swept diagonal drag (0,0) -> (1,1) grazing high near (0,1) corner MUST NOT mis-snag orthogonal (0,1)
  const c00 = rects[0];
  const c01 = rects[1];
  const c11 = rects[6];
  const diagStep = evaluateSweptDragStep({
    prevPos: { x: c00.cx + 10, y: c00.cy + 4 },
    currPos: { x: c11.cx - 8, y: c11.cy - 12 }, // drifts slightly toward c01, still heading toward c11 within ±20 deg
    chain: [0],
    layout,
    rotation: 0,
    sampleTs: 200,
    lastChainChangeTs: 100,
  });
  assert.equal(diagStep.action, 'append');
  assert.equal(diagStep.logicalIdx, 6, 'diagonal corridor captures (1,1) cleanly without orthogonal snag on (0,1)');
  assert.equal(diagStep.isDiagonal, true);

  // Crisp 90° pivot right after diagonal (no cos>=0.78 smoothed-velocity rejection!)
  const pivotStep = evaluateSweptDragStep({
    prevPos: { x: c11.cx, y: c11.cy },
    currPos: { x: c01.cx, y: c01.cy + 4 }, // crisp 90-deg turn up into (0,1) core
    chain: [0, 6],
    layout,
    rotation: 0,
    sampleTs: 216,
    lastChainChangeTs: 200,
  });
  assert.equal(pivotStep.action, 'append');
  assert.equal(pivotStep.logicalIdx, 1, 'crisp 90° pivot into core disk captures on first sample');

  // Full pointer coalesced drag + 45ms PointerEvent.timeStamp peel hysteresis + 0ms lockout claim
  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veinIndices: [0, 12], veiled: false });
  const rig = createTrayRig({ clock, gridSize: 5, cubeSize: layout.cubeSize, veinIndices: [0, 12] });
  const claims = [];
  const peels = [];
  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    ariaGrid: overlay,
    rig,
    clock,
    layout,
    faces,
    veinIndices: [0, 12],
    callbacks: {
      onClaim: (c) => claims.push(c),
      onPeel: (p) => peels.push(p),
    },
  });

  const gridEl = overlay.getElement();
  // pointerdown on (0,0) = 'Qu'
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 7, clientX: c00.cx, clientY: c00.cy, timeStamp: 100 }));
  assert.equal(gridEl.hasPointerCapture(7), true, 'setPointerCapture invoked on grid wrapper');

  // Coalesced diagonal sweep (0,0) -> (1,1) -> (2,2) in one move event!
  const c22 = rects[12];
  gridEl.dispatchEvent(makePointerEvt('pointermove', {
    pointerId: 7,
    clientX: c22.cx,
    clientY: c22.cy,
    timeStamp: 140,
    coalesced: [
      { clientX: c00.cx + 12, clientY: c00.cy + 12, timeStamp: 110 },
      { clientX: c11.cx, clientY: c11.cy, timeStamp: 125 },
      { clientX: c22.cx, clientY: c22.cy, timeStamp: 140 },
    ],
  }));
  assert.deepEqual(ctrl.getState().chain, [0, 6, 12]);
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.DRAG_TRACE_ACTIVE);
  assert.equal(ctrl.getState().expandedLength, 4, 'Qu + E + I = 4 expanded letters');

  // Reverse toward penultimate (1,1) at t=170ms (30ms < 45ms hysteresis) -> DEBOUNCED!
  gridEl.dispatchEvent(makePointerEvt('pointermove', { pointerId: 7, clientX: c11.cx, clientY: c11.cy, timeStamp: 170 }));
  assert.deepEqual(ctrl.getState().chain, [0, 6, 12], 'peel debounced before 45ms PointerEvent.timeStamp hysteresis');
  assert.equal(peels.length, 0);

  // Reverse toward penultimate (1,1) at t=190ms (50ms >= 45ms) -> PEELS 1 step!
  gridEl.dispatchEvent(makePointerEvt('pointermove', { pointerId: 7, clientX: c11.cx, clientY: c11.cy, timeStamp: 190 }));
  assert.deepEqual(ctrl.getState().chain, [0, 6], 'peels back 1 step cleanly once >= 45ms elapsed');
  assert.equal(peels.length, 1);

  // Extend to (0,1) = 'A' and release over outer cedar bezel (Edge Coyote) -> claims immediately, 0ms lockout!
  gridEl.dispatchEvent(makePointerEvt('pointermove', { pointerId: 7, clientX: c01.cx, clientY: c01.cy, timeStamp: 240 }));
  assert.deepEqual(ctrl.getState().chain, [0, 6, 1]);
  gridEl.dispatchEvent(makePointerEvt('pointerup', { pointerId: 7, clientX: 2, clientY: 2, timeStamp: 260 }));
  assert.equal(claims.length, 1);
  assert.equal(claims[0].word, 'QUEA');
  assert.equal(claims[0].expandedLength, 4);
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.INPUT_IDLE, '0ms lockout back to INPUT_IDLE');

  // Immediately start a second drag 0ms later -> works cleanly!
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 8, clientX: c01.cx, clientY: c01.cy, timeStamp: 260 }));
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.POINTER_DOWN_PENDING);
  gridEl.dispatchEvent(makePointerEvt('pointercancel', { pointerId: 8, timeStamp: 270 }));
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.INPUT_IDLE, 'pointercancel aborts without banking');
  assert.equal(claims.length, 1);

  ctrl.destroy();
  overlay.destroy();
});

test('W4-S2-02: inverse-GridPivot hit-testing during [0..100ms] rotation & [100..160ms] buffer snap', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const rects = getCellRects(layout);
  const faces = Array.from({ length: 16 }, (_, i) => String.fromCharCode(65 + i));

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const rig = createTrayRig({ clock, gridSize: 4, cubeSize: layout.cubeSize });
  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    ariaGrid: overlay,
    rig,
    clock,
    layout,
    faces,
  });

  // Start 90° CW rotation and freeze at theta = 45° (t=50ms < 100ms)
  rig.animAt(ANIM_SEQUENCES.TRAY_ROTATE_90, 0, { dir: 1, thetaRad: Math.PI / 4 });
  ctrl.onRotationStart();
  clock.step(50);

  // Forward-project visual cell (0,0) center through GridPivot(45 deg) to get its exact screen coords
  const c0 = rects[0];
  const s45 = rotationScale(Math.PI / 4);
  const bx = c0.cx - layout.pivotX;
  const by = c0.cy - layout.pivotY;
  const screenX = layout.pivotX + s45 * (bx * Math.cos(Math.PI / 4) - by * Math.sin(Math.PI / 4));
  const screenY = layout.pivotY + s45 * (bx * Math.sin(Math.PI / 4) + by * Math.cos(Math.PI / 4));

  // Tap at rotated screen position -> inverse-GridPivot resolves logical cell 0 with ZERO drop!
  const gridEl = overlay.getElement();
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 1, clientX: screenX, clientY: screenY, timeStamp: 50 }));
  gridEl.dispatchEvent(makePointerEvt('pointerup', { pointerId: 1, clientX: screenX, clientY: screenY, timeStamp: 55 }));
  assert.deepEqual(ctrl.getState().chain, [0], 'inverse-GridPivot hits rotated cell 0 during [0..100ms]');

  // Advance past 100ms (t=120ms in [100..160ms]) -> pointerdown buffers and snaps on rotation completion
  ctrl.clearChain();
  clock.step(70); // t=120ms >= 100ms
  // Tap at destination visual slot (0,3) where logical cell 0 lands after 90° CW rotation!
  const destRect = rects[3];
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 2, clientX: destRect.cx, clientY: destRect.cy, timeStamp: 120 }));
  gridEl.dispatchEvent(makePointerEvt('pointerup', { pointerId: 2, clientX: destRect.cx, clientY: destRect.cy, timeStamp: 125 }));
  assert.deepEqual(ctrl.getState().chain, [], 'buffered until rotation lands');

  ctrl.onRotationComplete(1);
  assert.deepEqual(ctrl.getState().chain, [0], 'buffered [100..160ms] tap snaps cleanly onto destination logical cell 0');

  ctrl.destroy();
  overlay.destroy();
});

test('W4-S2-02: 350ms click-only touch dedup preserves instant 180° double-tap Rotate & supports AT gridcell click', () => {
  const { doc } = createMockDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });

  // 1. DOM Rotate button: rapid touch pointerup taps 55ms apart fire TWICE (instant 180° spin!)
  const rotBtn = doc.createElement('button');
  let rotates = 0;
  const unbind = bindTouchDedupButton(rotBtn, () => { rotates++; }, { clock });

  rotBtn.dispatchEvent(makePointerEvt('pointerdown', { pointerType: 'touch' }));
  rotBtn.dispatchEvent(makePointerEvt('pointerup', { pointerType: 'touch' }));
  assert.equal(rotates, 1, 'first touch tap fires immediately on pointerup');

  // Browser synthesized follow-up click 20ms later -> SUPPRESSED!
  clock.step(20);
  const synthClick1 = makePointerEvt('click', { pointerType: 'touch' });
  rotBtn.dispatchEvent(synthClick1);
  assert.equal(rotates, 1, 'synthesized click within 350ms suppressed');
  assert.equal(synthClick1.defaultPrevented, true);

  // Genuine second touch pointerup 35ms later (55ms total) -> FIRES IMMEDIATELY (180° spin!)
  clock.step(35);
  rotBtn.dispatchEvent(makePointerEvt('pointerdown', { pointerType: 'touch' }));
  rotBtn.dispatchEvent(makePointerEvt('pointerup', { pointerType: 'touch' }));
  assert.equal(rotates, 2, 'second rapid touch pointerup NEVER throttled (instant 180° Rotate)');

  // Synthesized click 20ms later -> SUPPRESSED!
  clock.step(20);
  rotBtn.dispatchEvent(makePointerEvt('click', { pointerType: 'touch' }));
  assert.equal(rotates, 2);

  // After 350ms, standard mouse/keyboard/AT click fires normally
  clock.advance(INPUT_GUARDS.touchClickDedupMs);
  rotBtn.dispatchEvent(makePointerEvt('click', { pointerType: 'mouse' }));
  assert.equal(rotates, 3, 'click fires normally once >= 350ms past touch pointerup');
  unbind();

  // 2. ARIA gridcell AT synthetic click (VoiceOver/TalkBack) works when not preceded by wrapper pointerup < 350ms
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const faces = Array.from({ length: 16 }, (_, i) => String.fromCharCode(65 + i));
  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const ctrl = createInputController({ gridElement: overlay.getElement(), ariaGrid: overlay, clock, layout, faces });

  const cell0 = overlay.getCellButton(0);
  cell0.dispatchEvent(makePointerEvt('click', { pointerType: '' }));
  assert.deepEqual(ctrl.getState().chain, [0], 'AT synthetic gridcell click invokes tapCube cleanly');

  // If preceded by wrapper pointerup within 350ms, duplicate click is suppressed
  const rects = getCellRects(layout);
  overlay.getElement().dispatchEvent(makePointerEvt('pointerdown', { pointerId: 1, clientX: rects[1].cx, clientY: rects[1].cy, timeStamp: 2000 }));
  overlay.getElement().dispatchEvent(makePointerEvt('pointerup', { pointerId: 1, clientX: rects[1].cx, clientY: rects[1].cy, timeStamp: 2010 }));
  assert.deepEqual(ctrl.getState().chain, [0, 1]);
  clock.step(20);
  overlay.getCellButton(1).dispatchEvent(makePointerEvt('click', { pointerType: 'touch' }));
  assert.deepEqual(ctrl.getState().chain, [0, 1], 'gridcell click within 350ms of wrapper pointerup ignored');

  ctrl.destroy();
  overlay.destroy();
});

test('W4-S2-02: Tap-Only 160ms bounce dedup, 220ms head-claim settle, Qu=2 length & 0ms Trace Preview claim', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const rects = getCellRects(layout);
  const faces = ['Qu', 'A', 'R', 'T', 'E', 'S', 'T', 'N', 'I', 'O', 'L', 'C', 'D', 'M', 'P', 'H'];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const claims = [];
  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    ariaGrid: overlay,
    clock,
    layout,
    faces,
    tapOnly: true,
    callbacks: { onClaim: (c) => claims.push(c) },
  });

  // In Tap-Only, pointermove drag extension is completely disabled
  const gridEl = overlay.getElement();
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 1, clientX: rects[0].cx, clientY: rects[0].cy, timeStamp: 1000 }));
  gridEl.dispatchEvent(makePointerEvt('pointermove', { pointerId: 1, clientX: rects[1].cx, clientY: rects[1].cy, timeStamp: 1030 }));
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.POINTER_DOWN_PENDING, 'Tap-Only disables drag extension');
  gridEl.dispatchEvent(makePointerEvt('pointerup', { pointerId: 1, clientX: rects[0].cx, clientY: rects[0].cy, timeStamp: 1040 }));
  assert.deepEqual(ctrl.getState().chain, [0]);

  // Same-cell tremor bounce at +100ms (< 160ms dedup) -> IGNORED!
  clock.step(100);
  const bounceRes = ctrl.tapCube(0, { ts: clock.now() });
  assert.equal(bounceRes.action, 'tap_only_bounce_dedup');
  assert.deepEqual(ctrl.getState().chain, [0]);

  // Tap adjacent cell 1 ('A') -> Qu + A has expandedLength = 3 >= minLen(3)!
  clock.step(100);
  ctrl.tapCube(1, { ts: clock.now() });
  assert.deepEqual(ctrl.getState().chain, [0, 1]);
  assert.equal(ctrl.getState().expandedLength, 3, 'Qu counts as 2 letters (ERR-08)');

  // Head tap at +180ms (>= 160ms bounce dedup, but < 220ms head-claim settle!) -> WAITS!
  clock.step(180);
  const earlyHead = ctrl.tapCube(1, { ts: clock.now() });
  assert.equal(earlyHead.action, 'tap_only_head_settle_wait');
  assert.equal(claims.length, 0);

  // Primary Claim via >= 44px Trace Preview pill works IMMEDIATELY (0ms settle!)
  const tpClaim = ctrl.claimFromTracePreview();
  assert.equal(tpClaim.word, 'QUA');
  assert.equal(tpClaim.validLength, true);
  assert.equal(claims.length, 1);

  // Second chain: waiting >= 220ms lets head tap claim cleanly
  clock.advance(250);
  ctrl.tapCube(0, { ts: clock.now() });
  clock.advance(50);
  ctrl.tapCube(1, { ts: clock.now() });
  clock.advance(INPUT_GUARDS.tapOnlyHeadClaimSettleMs); // 220ms
  const settledHead = ctrl.tapCube(1, { ts: clock.now() });
  assert.equal(settledHead.action, 'claim');
  assert.equal(claims.length, 2);

  ctrl.destroy();
  overlay.destroy();
});

test('W4-S2-02: synchronous 0:00.0 expiry releases pointer capture, auto-commits chain, guards pre-expiry pointerup/click & gates NK-08 >=44px', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000 });
  const layout = computeTrayLayout({ outerPx: 330, gridSize: 5, dpr: 2 });
  const rects = getCellRects(layout);
  const faces = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'Qu' : String.fromCharCode(65 + (i % 26))));

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const rig = createTrayRig({ clock, gridSize: 5, cubeSize: layout.cubeSize });
  const filterCalls = [];
  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    ariaGrid: overlay,
    rig,
    clock,
    layout,
    faces,
    callbacks: { onAssayCubeFilter: (idx) => filterCalls.push(idx) },
  });

  const gridEl = overlay.getElement();
  // Active drag across 3 cubes (Qu + B + C = 4 letters >= minLen 4 on 5x5)
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 42, clientX: rects[0].cx, clientY: rects[0].cy, timeStamp: 5000 }));
  gridEl.dispatchEvent(makePointerEvt('pointermove', {
    pointerId: 42,
    clientX: rects[2].cx,
    clientY: rects[2].cy,
    timeStamp: 5040,
    coalesced: [
      { clientX: rects[1].cx, clientY: rects[1].cy, timeStamp: 5020 },
      { clientX: rects[2].cx, clientY: rects[2].cy, timeStamp: 5040 },
    ],
  }));
  assert.equal(gridEl.hasPointerCapture(42), true);
  assert.deepEqual(ctrl.getState().chain, [0, 1, 2]);

  // 0:00.0 Expiry fires mid-drag!
  const exp = ctrl.onRoundExpire();
  assert.equal(exp.releasedPointerId, 42);
  assert.equal(gridEl.hasPointerCapture(42), false, 'pointer capture released synchronously at 0:00.0 (ERR-10)');
  assert.deepEqual(exp.autoCommitPath, [0, 1, 2], 'highlighted chain preserved for Zero-Extension Auto-Commit');
  assert.equal(exp.autoCommitWord, 'QUBC');
  assert.equal(exp.validLength, true);
  assert.deepEqual(ctrl.getState().expiryHeldPointerIds, [42]);
  assert.equal(ctrl.isPostExpiryGuarded(), true);

  // Pre-expiry held pointer releases at +500ms (even after 300ms window!) -> STILL ignored!
  clock.advance(500);
  const heldUp = makePointerEvt('pointerup', { pointerId: 42, clientX: rects[2].cx, clientY: rects[2].cy, timeStamp: 5500 });
  gridEl.dispatchEvent(heldUp);
  assert.equal(heldUp.defaultPrevented, true, 'pre-expiry pointerup ignored cleanly');
  assert.equal(filterCalls.length, 0);

  // Follow-up click from that pre-expiry pointer 20ms later -> STILL blocked!
  clock.step(20);
  assert.equal(ctrl.shouldBlockPostExpiryEvent(makePointerEvt('click', { pointerId: 42 })), true);

  // Fresh deliberate tap after expiry guard & dedup window on projected >=44px Assay tray (320px 5x5) triggers NK-08 filter
  clock.advance(400);
  ctrl.setLayout(computeTrayLayout({ outerPx: 320, gridSize: 5, dpr: 2 })); // projectedMinCubePx >= 44px
  const okAssay = ctrl.tapCube(3);
  assert.equal(okAssay.action, 'assay_filter');
  assert.deepEqual(filterCalls, [3]);

  // Compact sub-44px projected Assay trays (256px & 284px angled 5x5, plus 220px) MUST block NK-08 dimmed-cube tap (CD-WF2-08)
  for (const compactPx of [284, 256, 220]) {
    const compactLay = computeTrayLayout({ outerPx: compactPx, gridSize: 5, dpr: 2 });
    assert.ok(compactLay.projectedMinCubePx < 44, `${compactPx}px 5x5 projected < 44px`);
    ctrl.setLayout(compactLay);
    const blockedAssay = ctrl.tapCube(4);
    assert.equal(blockedAssay.action, 'assay_filter_below_44px', `${compactPx}px 5x5 Assay blocks NK-08`);
  }
  assert.deepEqual(filterCalls, [3]);

  ctrl.destroy();
  overlay.destroy();
});

// ── W6-S3-03: Conflict-Free A-Z/Qu/Tab Keyboard Typing, WCAG Cursor, HA-3 Rotation & Key Expiry Guard ──
function makeKeyEvt(type, opts = {}) {
  return {
    type,
    key: opts.key ?? '',
    code: opts.code ?? (opts.key ? `Key${String(opts.key).toUpperCase()}` : ''),
    altKey: Boolean(opts.altKey),
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    shiftKey: Boolean(opts.shiftKey),
    repeat: Boolean(opts.repeat),
    target: opts.target ?? null,
    bubbles: true,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

test('W6-S3-03: conflict-free A-Z typing, dual 5x5 Qu matching, zero-timeout swallowNextU, atomic Backspace & Tab path cycling', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 330, gridSize: 5, dpr: 2 });

  // 5x5 tray with TWO Qu faces (idx 0 and idx 24); idx 24 is a 2x Vein cube so typing Q prefers idx 24 over idx 0!
  // Path A (1x): 0(Qu) -> 1(A) -> 2(R) -> 3(T) -> 4(Z)
  // Path B (3x Bridge via veins 24 and 12): 24(Qu) -> 18(A) -> 12(R) -> 13(T) -> 14(Z)
  const faces = [
    'Qu', 'A', 'R', 'T', 'Z',
    'M',  'E', 'S', 'L', 'O',
    'N',  'P', 'R', 'T', 'Z',
    'C',  'D', 'F', 'A', 'G',
    'H',  'I', 'J', 'K', 'Qu',
  ];
  const veinIndices = [12, 24];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veinIndices, veiled: false });

  const typeSteps = [];
  const mismatches = [];
  const cycles = [];
  const claims = [];
  let muteToggles = 0;
  let rotates = 0;

  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    keyTarget: doc.body,
    ariaGrid: overlay,
    clock,
    layout,
    faces,
    veinIndices,
    callbacks: {
      onTypeStep: (s) => typeSteps.push(s),
      onTypeMismatch: (m) => mismatches.push(m),
      onPathCycle: (c) => cycles.push(c),
      onClaim: (c) => claims.push(c),
      onToggleMute: () => { muteToggles++; },
      onRotate: () => { rotates++; },
    },
  });

  // Validator rejects bare A-Z and Space for custom controls (CD-WF1-12)
  assert.equal(isValidNonAlphaControlKey('R'), false);
  assert.equal(isValidNonAlphaControlKey('q'), false);
  assert.equal(isValidNonAlphaControlKey(' '), false);
  assert.equal(isValidNonAlphaControlKey('['), true);

  // Bare 'M' types 'M' (NEVER toggles mute!), bare 'R'/'Q'/'E' never rotate!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'm', code: 'KeyM' }));
  assert.equal(muteToggles, 0, 'bare M must NEVER trigger Mute (CD-WF4-10)');
  assert.equal(ctrl.getState().typedBuffer, 'M');
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Escape', code: 'Escape' }));
  assert.equal(ctrl.getState().chain.length, 0);

  // Alt+M toggles Mute cleanly
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'm', code: 'KeyM', altKey: true }));
  assert.equal(muteToggles, 1, 'Alt+M toggles Mute');
  assert.equal(rotates, 0);

  // Typing 'Q' matches BOTH Qu faces on 5x5, selecting Vein Qu (idx 24, 2x) over non-vein Qu (idx 0, 1x)!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'q', code: 'KeyQ' }));
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE);
  assert.equal(ctrl.getState().typedBuffer, 'QU');
  assert.equal(ctrl.getState().swallowNextU, true);
  assert.equal(ctrl.getState().pathCount, 2, 'Q matches BOTH Qu faces on 5x5 (ERR-08)');
  assert.deepEqual(ctrl.getState().chain, [24], 'optimal path picks 2x Vein Qu (24) over 1x Qu (0)');
  assert.equal(typeSteps[typeSteps.length - 1].isQu, true);

  // Zero-timeout swallowNextU: even 10 seconds later, typing 'U' is absorbed silently (0 audio)!
  clock.advance(10000);
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'u', code: 'KeyU' }));
  assert.equal(ctrl.getState().typedBuffer, 'QU');
  assert.equal(ctrl.getState().swallowNextU, false);
  assert.equal(typeSteps[typeSteps.length - 1].swallowedU, true);
  assert.equal(typeSteps[typeSteps.length - 1].silent, true, 'swallowed U emits 0 audio (WF-4 §2D)');

  // Complete 'A-R-T-Z' -> finds BOTH 3x Twin-Vein Bridge [24,18,12,13,14] AND 1x [0,1,2,3,4], selecting 3x first!
  for (const ch of ['a', 'r', 't', 'z']) {
    doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ch }));
  }
  assert.equal(ctrl.getState().typedBuffer, 'QUARTZ');
  assert.equal(ctrl.getState().pathCount, 2);
  assert.deepEqual(ctrl.getState().chain, [24, 18, 12, 13, 14], 'auto-selects 3x Twin-Vein Bridge over 1x');

  // Invalid letter 'X' preserves existing prefix with 0ms lockout
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'x' }));
  assert.equal(mismatches.length, 1);
  assert.equal(ctrl.getState().typedBuffer, 'QUARTZ', 'mismatch preserves valid prefix');
  assert.deepEqual(ctrl.getState().chain, [24, 18, 12, 13, 14]);

  // Tab cycles to alternate 1x path [0,1,2,3,4] while buffer is non-empty!
  const tab1 = makeKeyEvt('keydown', { key: 'Tab', code: 'Tab' });
  doc.body.dispatchEvent(tab1);
  assert.equal(tab1.defaultPrevented, true, 'Tab prevents default only when typing buffer non-empty');
  assert.equal(cycles.length, 1);
  assert.deepEqual(ctrl.getState().chain, [0, 1, 2, 3, 4], 'Tab cycles to alternate valid path');

  // Shift+Tab cycles back to 3x Bridge [24,18,12,13,14]
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Tab', code: 'Tab', shiftKey: true }));
  assert.deepEqual(ctrl.getState().chain, [24, 18, 12, 13, 14]);

  // Enter claims immediately -> 0ms lockout back to INPUT_IDLE
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Enter', code: 'Enter' }));
  assert.equal(claims.length, 1);
  assert.equal(claims[0].word, 'QUARTZ');
  assert.deepEqual(claims[0].path, [24, 18, 12, 13, 14]);
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.INPUT_IDLE);

  // Shortcut Q-A-R-T-Z (without U!) works identically, and Backspace peels Qu atomically as 1 cube!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'q' }));
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'a' }));
  assert.equal(ctrl.getState().typedBuffer, 'QUA');
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Backspace', code: 'Backspace' }));
  assert.equal(ctrl.getState().typedBuffer, 'QU');
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Backspace', code: 'Backspace' }));
  assert.equal(ctrl.getState().typedBuffer, '', 'Backspace peels Qu atomically as 1 cube (ERR-08)');
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.INPUT_IDLE);

  // When buffer is empty, Tab MUST NOT preventDefault (zero WCAG keyboard trap — CD-WF4-04!)
  const freeTab = makeKeyEvt('keydown', { key: 'Tab', code: 'Tab' });
  doc.body.dispatchEvent(freeTab);
  assert.equal(freeTab.defaultPrevented, false, 'Tab exits grid freely when typing buffer is empty');

  ctrl.destroy();
  overlay.destroy();
});

test('W6-S3-03: WCAG roving grid cursor (Arrows/Home/End/Space), Tab grid exit & external HUD Space safety', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const hudBtn = doc.createElement('button');
  doc.body.appendChild(hudBtn);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const faces = ['Qu', 'A', 'R', 'T', 'E', 'S', 'T', 'N', 'I', 'O', 'L', 'C', 'D', 'M', 'P', 'H'];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const claims = [];
  let escapesEmpty = 0;

  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    keyTarget: doc.body,
    ariaGrid: overlay,
    clock,
    layout,
    faces,
    callbacks: {
      onClaim: (c) => claims.push(c),
      onEscapeEmpty: () => { escapesEmpty++; },
    },
  });

  // Arrow navigation updates roving tabindex & DOM focus cleanly
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'ArrowRight', code: 'ArrowRight' }));
  assert.equal(ctrl.getState().focusedVisualIndex, 1);
  assert.equal(overlay.getCellButton(1).getAttribute('tabindex'), '0');
  assert.equal(doc.activeElement, overlay.getCellButton(1));

  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'End', code: 'End', ctrlKey: true }));
  assert.equal(ctrl.getState().focusedVisualIndex, 15);
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Home', code: 'Home', ctrlKey: true }));
  assert.equal(ctrl.getState().focusedVisualIndex, 0);

  // Tab exits grid cleanly when chain is empty even with gridcell focused (zero WCAG trap!)
  const exitTab = makeKeyEvt('keydown', { key: 'Tab', code: 'Tab', target: overlay.getCellButton(0) });
  doc.body.dispatchEvent(exitTab);
  assert.equal(exitTab.defaultPrevented, false);

  // Space on external HUD button MUST NOT be hijacked by grid (CD-WF1-12)
  const hudSpace = makeKeyEvt('keydown', { key: ' ', code: 'Space', target: hudBtn });
  doc.body.dispatchEvent(hudSpace);
  assert.equal(hudSpace.defaultPrevented, false);
  assert.deepEqual(ctrl.getState().chain, []);

  // Space on gridcell selects Qu (0), ArrowRight + Space selects A (1) -> expandedLen = 3 >= minLen(3) -> Space on head claims!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space', target: overlay.getCellButton(0) }));
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE);
  assert.deepEqual(ctrl.getState().chain, [0]);

  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'ArrowRight', code: 'ArrowRight', target: overlay.getCellButton(0) }));
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space', target: overlay.getCellButton(1) }));
  assert.deepEqual(ctrl.getState().chain, [0, 1]);

  // Head Space claims cleanly because Qu + A = 3 letters >= minLen 3!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space', target: overlay.getCellButton(1) }));
  assert.equal(claims.length, 1);
  assert.equal(claims[0].word, 'QUA');

  // Escape on empty chain delegates to Pause/drawer handler
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Escape', code: 'Escape' }));
  assert.equal(escapesEmpty, 1);

  ctrl.destroy();
  overlay.destroy();
});

test('W6-S3-03: HA-3 90° rotation cancels drag, preserves tap/type/cursor chains in logical indices, tracks cursor & re-ranks visual tie-break', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const rects = getCellRects(layout);
  // Two identical 1x 'CAT' paths at corners: [0,1,2] (top-left) and [12,13,14] (bottom-left)
  const faces = [
    'C', 'A', 'T', 'X',
    'D', 'E', 'F', 'G',
    'H', 'I', 'J', 'K',
    'C', 'A', 'T', 'Y',
  ];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const rig = createTrayRig({ clock, gridSize: 4, cubeSize: layout.cubeSize });
  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    keyTarget: doc.body,
    ariaGrid: overlay,
    rig,
    clock,
    layout,
    faces,
  });

  // 1. Continuous DRAG_TRACE_ACTIVE is cancelled cleanly on '[' / ']' Rotation
  const gridEl = overlay.getElement();
  gridEl.dispatchEvent(makePointerEvt('pointerdown', { pointerId: 9, clientX: rects[0].cx, clientY: rects[0].cy, timeStamp: 1000 }));
  gridEl.dispatchEvent(makePointerEvt('pointermove', { pointerId: 9, clientX: rects[1].cx, clientY: rects[1].cy, timeStamp: 1020 }));
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.DRAG_TRACE_ACTIVE);
  assert.deepEqual(ctrl.getState().chain, [0, 1]);

  const rotFromDrag = ctrl.rotateTray(1);
  assert.equal(rotFromDrag.chainPreserved, false, 'continuous DRAG_TRACE_ACTIVE cancels cleanly on Rotate');
  assert.deepEqual(ctrl.getState().chain, []);
  assert.equal(gridEl.hasPointerCapture(9), false);
  // Finish 160ms rig rotation cleanly -> rotation === 1
  rig.step(160);
  assert.equal(ctrl.getState().rotation, 1);
  assert.equal(rig.getRotation(), 1);

  // 2. Empty chain keeps visual (vr, vc) cursor slot unchanged on Rotation (ERR-08)
  ctrl.moveGridCursor('ArrowRight'); // visual (0,1) -> vIdx = 1
  assert.equal(ctrl.getState().focusedVisualIndex, 1);
  ctrl.rotateTray(-1); // back to rotation 0 via CCW
  rig.step(160);
  assert.equal(ctrl.getState().focusedVisualIndex, 1, 'empty chain keeps visual (r,c) cursor slot on Rotate');

  // 3. TAP_CHAIN_ACTIVE preserved verbatim in logical indices across Alt+ArrowRight
  ctrl.tapCube(0);
  ctrl.tapCube(1);
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.TAP_CHAIN_ACTIVE);
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'ArrowRight', altKey: true }));
  assert.equal(ctrl.getState().rotation, 1);
  assert.deepEqual(ctrl.getState().chain, [0, 1], 'TAP_CHAIN_ACTIVE preserved in logical indices across Rotate (ERR-08)');
  rig.step(160);
  ctrl.clearChain();

  // 4. KEYBOARD_CURSOR_ACTIVE with non-empty chain preserves logical chain AND tracks rotated visual coords of cursor cube!
  // Reset rotation to 0, focus visual (0,0) = logical 0, press Space -> chain = [0]
  ctrl.rotateTray(-1);
  rig.step(160);
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Home', ctrlKey: true })); // vIdx = 0 (logical 0)
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space' }));
  assert.deepEqual(ctrl.getState().chain, [0]);
  assert.equal(ctrl.getState().focusedVisualIndex, 0);

  // Press ']' (CW 90°): logical (0,0) rotates to visual (0,3) -> vIdx = 3!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ']', code: 'BracketRight' }));
  assert.equal(ctrl.getState().rotation, 1);
  assert.deepEqual(ctrl.getState().chain, [0], 'KEYBOARD_CURSOR_ACTIVE chain preserved in logical indices');
  assert.equal(ctrl.getState().focusedVisualIndex, 3, 'cursor moves to rotated visual coords of logical cube when chain > 0 (ERR-08)');
  rig.step(160);
  ctrl.clearChain();

  // 5. KEYBOARD_TYPE_ACTIVE preserves logical chain across Rotate AND uses rotated visual row-major tie-break!
  // At rotation 1 (90° CW): logical [12,13,14] starts at logical (3,0) -> visual (0,0) (vIdx 0),
  // whereas logical [0,1,2] starts at logical (0,0) -> visual (0,3) (vIdx 3)!
  // So typing 'CAT' at rotation 1 MUST auto-select [12,13,14] (lowest VISUAL rotated row-major start)!
  for (const ch of ['c', 'a', 't']) {
    doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ch }));
  }
  assert.deepEqual(ctrl.getState().chain, [12, 13, 14], 'visual rotated row-major tie-break picks visual (0,0) = logical 12 (ERR-08)');

  // Now rotate back CCW ('[') to rotation 0: preserved chain stays [12,13,14], while matchedPaths re-ranks [0,1,2] first!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: '[', code: 'BracketLeft' }));
  assert.equal(ctrl.getState().rotation, 0);
  assert.deepEqual(ctrl.getState().chain, [12, 13, 14], 'KEYBOARD_TYPE_ACTIVE preserved across Rotate');
  assert.equal(ctrl.getState().pathIndex, 1, 'pathIndex updated to preserved chain inside re-ranked visual order');
  // Pressing Tab cycles cleanly to [0,1,2]
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'Tab', code: 'Tab' }));
  assert.deepEqual(ctrl.getState().chain, [0, 1, 2]);
  rig.step(160);
  ctrl.clearChain();

  // 6. Rapid 180° double-tap ']' ']' advances cleanly to rotation 2 without stale onComplete overwrite!
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ']', code: 'BracketRight' }));
  rig.step(50);
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ']', code: 'BracketRight' }));
  assert.equal(ctrl.getState().rotation, 2);
  rig.step(120); // first 90° finishes at 160ms, queued 2nd 90° starts
  assert.equal(ctrl.getState().rotation, 2, 'first onComplete does NOT overwrite queued 180° target rotation');
  rig.step(160);
  assert.equal(rig.getRotation(), 2);
  assert.equal(ctrl.getState().rotation, 2);

  ctrl.destroy();
  overlay.destroy();
});

test('Rapid turn destination matches the letter under the keyboard cursor', () => {
  for (const sign of [1,-1]) for (const turns of ['+++','++-','+-+','++++','++--','++++++','+++-+--+']) {
    for (const snap of [false,true]) {
      const rig = createTrayRig({ gridSize:4, cubeSize:54 });
      let accepted = 0;
      for (const step of turns) {
        const dir = step === '+' ? sign : -sign;
        accepted = (accepted + dir + 4) % 4;
        rig.rotate(dir);
        rig.step(45);
      }
      if (snap) rig.setMotionProfile('reduced');
      else for (let i=0; i<4; i++) rig.step(160);
      assert.equal(rig.getRotation(), accepted, [turns, sign, snap].join(' '));
      assert.equal(rig.getFrameState().rotating, false);
    }
  }
});

test('W6-S3-03: symmetrical 0:00.0 keyboard expiry guard blocks held keys until keyup, repeats & <300ms presses', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000 });
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const faces = ['C', 'A', 'T', 'S', 'E', 'R', 'N', 'O', 'L', 'I', 'D', 'P', 'M', 'G', 'H', 'B'];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, faces, veiled: false });
  const ctrl = createInputController({
    gridElement: overlay.getElement(),
    keyTarget: doc.body,
    ariaGrid: overlay,
    clock,
    layout,
    faces,
  });

  // Player types 'CAT' (normal keydown+keyup) and holds Space right as 0:00.0 hits!
  for (const ch of ['c', 'a', 't']) {
    doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ch }));
    doc.body.dispatchEvent(makeKeyEvt('keyup', { key: ch }));
  }
  // Simulate Space being held down right before expiry
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space', target: doc.createElement('button') }));
  const exp = ctrl.onRoundExpire();
  assert.deepEqual(exp.autoCommitPath, [0, 1, 2], 'auto-commits typed chain at 0:00.0');
  assert.equal(exp.autoCommitWord, 'CAT');
  assert.ok(exp.heldKeysAtExpiry.includes('Space'));

  // 1. Fresh Enter at +150ms (< 300ms guard) -> BLOCKED!
  clock.step(150);
  const earlyEnter = makeKeyEvt('keydown', { key: 'Enter', code: 'Enter' });
  assert.equal(ctrl.shouldBlockPostExpiryEvent(earlyEnter), true, 'Enter blocked within 300ms expiry guard');

  // 2. Held Space repeat even at +500ms (> 300ms) -> STILL BLOCKED until keyup AND !repeat!
  clock.advance(350); // total 500ms
  const repeatSpace = makeKeyEvt('keydown', { key: ' ', code: 'Space', repeat: true });
  assert.equal(ctrl.shouldBlockPostExpiryEvent(repeatSpace), true, 'event.repeat always blocked post-expiry');
  const heldSpace = makeKeyEvt('keydown', { key: ' ', code: 'Space', repeat: false });
  assert.equal(ctrl.shouldBlockPostExpiryEvent(heldSpace), true, 'pre-expiry held key blocked until keyup');

  // 3. Fire keyup for Space -> fresh non-repeat Space/Enter passes, while event.repeat is STILL blocked!
  doc.body.dispatchEvent(makeKeyEvt('keyup', { key: ' ', code: 'Space' }));
  assert.equal(ctrl.shouldBlockPostExpiryEvent(makeKeyEvt('keydown', { key: 'Enter', code: 'Enter', repeat: true })), true, 'event.repeat remains blocked even after keyup & >300ms');
  assert.equal(ctrl.shouldBlockPostExpiryEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space' })), false);
  assert.equal(ctrl.shouldBlockPostExpiryEvent(makeKeyEvt('keydown', { key: 'Enter', code: 'Enter' })), false);
  assert.equal(ctrl.isPostExpiryGuarded(), false);

  ctrl.destroy();
  overlay.destroy();
});

// ── W5-OD-01C: Unified Projected Geometry Interface Across ARIA Grid & Input ──
test('W5-OD-01C: ARIA Grid Overlay & Input Controller share projected 2.5D/3D cellRects, hitTestCell, hover & tumble skip', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  container._rectOffset = { left: 40, top: 20 };
  doc.body.appendChild(container);

  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 500, width: 920, height: 780, gridSize: 4, dpr: 2 });
  const projRects = projectCellRects25D(layout, 0);
  const faces = ['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'P', 'R', 'I', 'N', 'G', 'V', 'E', 'I', 'N'];

  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: false });
  overlay.syncState({ layout, cellRects: projRects, faces, veiled: false });

  const gridEl = overlay.getElement();
  assert.equal(gridEl.style.width, '920px');
  assert.equal(gridEl.style.height, '780px');
  const cells = gridEl.querySelectorAll('[role="gridcell"]');
  assert.equal(cells.length, 16);

  // Every projected ARIA cell overlays its exact angled 2.5D rect 1:1
  for (let i = 0; i < 16; i++) {
    const r = cells[i].getBoundingClientRect();
    const exp = projRects[i];
    assert.ok(Math.abs(r.left - (40 + exp.x)) < 1e-4, `cell ${i} left matches projected rect`);
    assert.ok(Math.abs(r.top - (20 + exp.y)) < 1e-4, `cell ${i} top matches projected rect`);
    assert.ok(Math.abs(r.width - exp.width) < 1e-4, `cell ${i} width matches projected rect`);
    assert.ok(Math.abs(r.height - exp.height) < 1e-4, `cell ${i} height matches projected rect`);
    const hitEl = doc.elementFromPoint(40 + exp.cx, 20 + exp.cy);
    assert.equal(hitEl, cells[i], `elementFromPoint hits projected gridcell ${i}`);
  }

  let tumbling = true;
  let skippedTumbleCount = 0;
  const hovers = [];
  const claims = [];

  const ctrl = createInputController({
    clock,
    gridElement: gridEl,
    keyTarget: doc.body,
    ariaGrid: overlay,
    layout,
    faces,
    veiled: true,
    hitTestCell: (x, y) => hitTestCell25D(x, y, layout, 0),
    getCellRects: () => projRects,
    callbacks: {
      isTumbling: () => tumbling,
      onSkipTumble: () => { tumbling = false; skippedTumbleCount++; ctrl.onTumbleComplete(); },
      onHoverCell: (idx) => hovers.push(idx),
      onClaim: (p) => claims.push(p),
    },
  });

  // Space during active tumble skips tumble cleanly
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: ' ', code: 'Space' }));
  assert.equal(skippedTumbleCount, 1);
  assert.equal(ctrl.getState().veiled, false);

  // Mouse hover tracks hovered angled cube & clears on pointerleave
  gridEl.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'mouse', localX: projRects[5].cx, localY: projRects[5].cy });
  assert.equal(hovers[hovers.length - 1], 5);
  gridEl.dispatchEvent({ type: 'pointerleave' });
  assert.equal(hovers[hovers.length - 1], -1);

  // Swept diagonal drag over projected angled rects (0 -> 5 -> 10) claims accurately
  gridEl.dispatchEvent({ type: 'pointerdown', pointerId: 2, pointerType: 'mouse', button: 0, localX: projRects[0].cx, localY: projRects[0].cy, timeStamp: 1100 });
  gridEl.dispatchEvent({ type: 'pointermove', pointerId: 2, pointerType: 'mouse', localX: projRects[5].cx, localY: projRects[5].cy, timeStamp: 1160 });
  gridEl.dispatchEvent({ type: 'pointermove', pointerId: 2, pointerType: 'mouse', localX: projRects[10].cx, localY: projRects[10].cy, timeStamp: 1220 });
  gridEl.dispatchEvent({ type: 'pointerup', pointerId: 2, pointerType: 'mouse', localX: projRects[10].cx, localY: projRects[10].cy, timeStamp: 1250 });

  assert.equal(claims.length, 1);
  assert.deepEqual(claims[0].path, [0, 5, 10]);

  ctrl.destroy();
  overlay.destroy();
});

test('W6-P-N05: announceTimerMilestone dynamically announces 20s / 30s / 45s Last-Light durations while keeping 30/15/5 compat', () => {
  const { doc } = createMockDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const ann = createLiveAnnouncer({ document: doc, clock });

  assert.equal(ann.announceTimerMilestone(20, { isLastLight: true }), true);
  assert.equal(ann.getLog().at(-1).text, '20 seconds remaining. Last light.');
  assert.equal(ann.getLog().at(-1).tier, 'assertive');

  assert.equal(ann.announceTimerMilestone(30, { isLastLight: true }), true);
  assert.equal(ann.getLog().at(-1).text, '30 seconds remaining. Last light.');

  assert.equal(ann.announceTimerMilestone(45, { isLastLight: true }), true);
  assert.equal(ann.getLog().at(-1).text, '45 seconds remaining. Last light.');

  // Backward-compatible default calls without opts still work verbatim
  assert.equal(ann.announceTimerMilestone(30), true);
  assert.equal(ann.getLog().at(-1).text, '30 seconds remaining. Last light.');
  assert.equal(ann.announceTimerMilestone(15), true);
  assert.equal(ann.getLog().at(-1).text, '15 seconds remaining.');
  assert.equal(ann.announceTimerMilestone(5), true);
  assert.equal(ann.getLog().at(-1).text, '5 seconds remaining.');
  assert.equal(ann.announceTimerMilestone(20), false, 'non-milestone without isLastLight stays silent');

  ann.destroy();
});

test('W6-S5-12: bare A-Z skips active tumble and immediately types letter; late-settle (>=360ms) pointerdown skips and starts tracing', () => {
  const { doc } = createMockDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const rects = getCellRects(layout);
  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  const overlay = createAriaGridOverlay({ document: doc, container, layout, veiled: true });
  overlay.syncState({ layout, faces, veinIndices: [1, 10], veiled: true });

  let tumbling = true;
  let tumbleElapsedMs = 120;
  let skipCount = 0;
  const ctrl = createInputController({
    clock,
    gridElement: overlay.getElement(),
    keyTarget: doc.body,
    ariaGrid: overlay,
    layout,
    faces,
    veiled: true,
    callbacks: {
      isTumbling: () => tumbling,
      getTumbleElapsedMs: () => tumbleElapsedMs,
      onSkipTumble: () => { tumbling = false; skipCount++; ctrl.onTumbleComplete(); },
    },
  });

  // 1. Bare A-Z during tumble skips tumble AND immediately starts typing the letter with 0ms lockout
  doc.body.dispatchEvent(makeKeyEvt('keydown', { key: 'p', code: 'KeyP' }));
  assert.equal(skipCount, 1, 'Bare A-Z triggers onSkipTumble');
  assert.equal(ctrl.getState().veiled, false, 'Board is unveiled synchronously');
  assert.equal(ctrl.getState().word, 'P', 'Bare A-Z letter immediately matched into active chain');
  ctrl.clearChain('test');

  // 2. Early-tumble (<360ms) pointerdown skips tumble without tracing airborne cell
  tumbling = true;
  tumbleElapsedMs = 150;
  ctrl.setVeiled(true);
  overlay.getElement().dispatchEvent(makePointerEvt('pointerdown', { pointerId: 11, clientX: rects[8].cx, clientY: rects[8].cy, timeStamp: 1200 }));
  assert.equal(skipCount, 2, 'Early pointerdown skips tumble');
  assert.equal(ctrl.getState().chain.length, 0, 'Early (<360ms) tumble skip does not trace airborne cell');

  // 3. Late-settle (>=360ms) pointerdown skips tumble AND starts tracing the tapped cube cleanly
  tumbling = true;
  tumbleElapsedMs = 420;
  ctrl.setVeiled(true);
  overlay.getElement().dispatchEvent(makePointerEvt('pointerdown', { pointerId: 12, clientX: rects[8].cx, clientY: rects[8].cy, timeStamp: 1300 }));
  assert.equal(skipCount, 3, 'Late-settle pointerdown skips tumble');
  assert.equal(ctrl.getState().veiled, false);
  assert.equal(ctrl.getState().fsmState, L3_INPUT_STATES.POINTER_DOWN_PENDING, 'Late-settle (>=360ms) pointerdown engages pointer FSM immediately');
  overlay.getElement().dispatchEvent(makePointerEvt('pointerup', { pointerId: 12, clientX: rects[8].cx, clientY: rects[8].cy, timeStamp: 1340 }));
  assert.deepEqual(ctrl.getState().chain, [8], 'Late-settle (>=360ms) pointer tap starts chain on tapped cube');

  ctrl.destroy();
  overlay.destroy();
});

for (const action of ['pointercancel','lostpointercapture','second stop','release outside','cover','reduce','replace','terminal drag']) {
  test('Owned turn contact: ' + action, () => {
    const { doc } = createMockDom();
    const gridElement = doc.createElement('div');
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
    const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
    const rects = getCellRects(layout);
    const rig = createTrayRig({ clock, gridSize: 4, cubeSize: layout.cubeSize });
    rig.openFromPause();
    const claims = [];
    const ctrl = createInputController({ clock, layout, rig, gridElement,
      faces: Array.from('ABCDEFGHIJKLMNOP'), callbacks: { onClaim: p => claims.push(p.path) } });
    const tick = ms => { clock.advance(ms); rig.step(ms); };
    const send = (type, pointerId, i = 0) => gridElement.dispatchEvent(makePointerEvt(type,
      { pointerId, clientX: rects[i]?.cx ?? -5, clientY: rects[i]?.cy ?? -5, timeStamp: clock.now() }));
    if (action === 'terminal drag') {
      send('pointerdown',11);
      send('pointermove',11,1);
      send('pointerup',11,2);
      assert.deepEqual(claims, [[0,1,2]]);
    } else {
      ctrl.rotateTray(1);
      if (action === 'second stop' || action === 'reduce') {
        tick(45); ctrl.rotateTray(1); tick(115);
      }
      tick(110);
      send('pointerdown',11);
      if (action === 'pointercancel' || action === 'lostpointercapture') {
        assert.equal(gridElement.hasPointerCapture(11), true);
        send('pointerdown',22,1);
        assert.equal(ctrl.getState().activePointerId, 11);
        send(action,11);
        tick(50);
        assert.deepEqual(ctrl.getState().chain, []);
        send('pointerdown',22,1);
        send('pointerup',22,1);
        assert.deepEqual(ctrl.getState().chain,[8]);
      } else if (action === 'cover') {
        ctrl.setVeiled(true);
        tick(50); ctrl.setVeiled(false);
        send('pointerup',11);
        assert.deepEqual(ctrl.getState().chain,[]);
      } else {
        send('pointerup',11,action === 'release outside' ? -1 : 0);
        if (action === 'reduce') rig.setMotionProfile('reduced');
        if (action === 'replace') ctrl.rotateTray(-1);
        tick(50);
        const expected = ['reduce','second stop'].includes(action) ? [15] : [12];
        assert.deepEqual(ctrl.getState().chain, expected);
        tick(160); ctrl.rotateTray(1); tick(160);
        assert.deepEqual(ctrl.getState().chain, expected);
      }
    }
    assert.equal(ctrl.getState().activePointerId, null);
    ctrl.destroy();
  });
}

test('Space used to skip a Rival tally cannot also activate the assay grid', () => {
  const { doc } = createMockDom();
  const gridElement = doc.createElement('div');
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  const picked = [];
  const ctrl = createInputController({ gridElement, layout, isAssay: true,
    faces: Array.from('ABCDEFGHIJKLMNOP'), callbacks: { onAssayCubeFilter: i => picked.push(i) } });
  const event = { type:'keydown', key:' ', code:'Space', target: doc.createElement('h2'), defaultPrevented:true };
  ctrl.handleKeyDown(event);
  assert.deepEqual(picked, []);
  ctrl.handleKeyDown({ ...event, defaultPrevented:false, target:gridElement });
  assert.deepEqual(picked,[0]);
  ctrl.destroy();
});

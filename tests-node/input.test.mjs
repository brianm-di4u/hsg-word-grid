import test from 'node:test';
import assert from 'node:assert/strict';

import { INPUT_GUARDS, LAYOUT } from '../src/js/config.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { computeTrayLayout, getCellRects } from '../src/js/render.js';
import {
  ARIA_GRID_STYLES,
  formatCellAriaLabel,
  createLiveAnnouncer,
  findForbiddenSoftKeyboardInputs,
  createAriaGridOverlay,
} from '../src/js/aria-grid.js';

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

  // Verify Assay Review read-only mode & step labels
  const assayLayout = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2 });
  overlay.syncState({
    layout: assayLayout,
    isAssay: true,
    assayPath: [0, 6, 12],
    veiled: false,
  });
  assert.equal(gridEl.getAttribute('aria-readonly'), 'true');
  assert.ok(overlay.getCellButton(0).getAttribute('aria-label').includes('Step 1 of 3'));
  assert.ok(overlay.getCellButton(1).getAttribute('aria-label').includes('dimmed'));
  assert.ok(overlay.getCellButton(1).getAttribute('aria-label').includes('filter missed words'));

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

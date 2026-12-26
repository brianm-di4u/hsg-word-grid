import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { INPUT_GUARDS } from '../src/js/config.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { bindTouchDedupButton } from '../src/js/input.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function createHarnessDom() {
  const winListeners = new Map();
  const docListeners = new Map();

  function addListener(map, type, fn) {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  }
  function removeListener(map, type, fn) {
    map.get(type)?.delete(fn);
  }
  function emit(map, target, evt) {
    const e = {
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      target: evt.target ?? target,
      currentTarget: target,
      preventDefault() { this.defaultPrevented = true; },
      ...evt,
    };
    for (const fn of Array.from(map.get(e.type) || [])) fn(e);
    return e;
  }

  class MockClassList {
    constructor() { this._set = new Set(); }
    add(...cls) { for (const c of cls) if (c) this._set.add(c); }
    remove(...cls) { for (const c of cls) this._set.delete(c); }
    contains(c) { return this._set.has(c); }
    toggle(c, force) {
      if (force === undefined) {
        if (this._set.has(c)) { this._set.delete(c); return false; }
        this._set.add(c); return true;
      }
      if (force) this._set.add(c); else this._set.delete(c);
      return Boolean(force);
    }
  }

  const observers = new Set();
  class MockMutationObserver {
    constructor(cb) { this._cb = cb; this._active = false; }
    observe() { this._active = true; observers.add(this); }
    disconnect() { this._active = false; observers.delete(this); }
    _notify() { if (this._active) this._cb([], this); }
  }
  function flushObservers() {
    for (const obs of Array.from(observers)) obs._notify();
  }

  const win = {
    MutationObserver: MockMutationObserver,
    addEventListener: (t, fn) => addListener(winListeners, t, fn),
    removeEventListener: (t, fn) => removeListener(winListeners, t, fn),
    dispatchEvent: (evt) => emit(winListeners, win, evt),
    listenerCount: (t) => winListeners.get(t)?.size || 0,
  };

  const doc = {
    hidden: false,
    defaultView: win,
    activeElement: null,
    addEventListener: (t, fn) => addListener(docListeners, t, fn),
    removeEventListener: (t, fn) => removeListener(docListeners, t, fn),
    dispatchEvent: (evt) => emit(docListeners, doc, evt),
    listenerCount: (t) => docListeners.get(t)?.size || 0,
  };

  class MockButton {
    constructor(rect = { left: 100, top: 200, width: 44, height: 44 }) {
      this.tagName = 'BUTTON';
      this.id = 'btn-rotate-cw';
      this.classList = new MockClassList();
      this.attributes = new Map();
      this.disabled = false;
      this.hidden = false;
      this.ownerDocument = doc;
      this.parentNode = null;
      this.isConnected = false;
      this.children = [];
      this._listeners = new Map();
      this._rect = { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height };
    }
    setAttribute(k, v) { this.attributes.set(String(k), String(v)); flushObservers(); }
    getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
    removeAttribute(k) { this.attributes.delete(String(k)); flushObservers(); }
    getBoundingClientRect() { return { ...this._rect }; }
    addEventListener(t, fn) { addListener(this._listeners, t, fn); }
    removeEventListener(t, fn) { removeListener(this._listeners, t, fn); }
    dispatchEvent(evt) {
      const e = emit(this._listeners, this, evt);
      if (e.bubbles !== false) emit(winListeners, win, { ...e, target: e.target });
      return e;
    }
    blur() {
      if (doc.activeElement === this) doc.activeElement = null;
      emit(this._listeners, this, { type: 'blur', bubbles: false });
    }
    focus() { doc.activeElement = this; }
  }

  const body = {
    tagName: 'BODY',
    parentNode: null,
    isConnected: true,
    children: [],
    appendChild(child) {
      child.parentNode = this;
      child.isConnected = true;
      this.children.push(child);
      flushObservers();
      return child;
    },
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      child.isConnected = false;
      flushObservers();
      return child;
    },
  };
  doc.body = body;

  return { win, doc, body, MockButton, flushObservers, observerCount: () => observers.size };
}

test('W5-S4-04: press pose retires on leave, off-target release, lost capture, cancel, blur, hide, disable, and removal', () => {
  const { win, doc, body, MockButton, flushObservers, observerCount } = createHarnessDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const btn = new MockButton({ left: 100, top: 200, width: 44, height: 44 });
  body.appendChild(btn);

  let turns = 0;
  const unbind = bindTouchDedupButton(btn, () => { turns++; }, { clock, window: win, document: doc });

  // 1. Mouse press inside -> leave -> release outside on window (never sticks is-pressed, 0 turns)
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(btn.classList.contains('is-pressed'), true, 'mouse down sets is-pressed');
  btn.dispatchEvent({ type: 'pointerleave', pointerId: 1, pointerType: 'mouse', clientX: 40, clientY: 40 });
  assert.equal(btn.classList.contains('is-pressed'), false, 'pointerleave immediately clears is-pressed');
  win.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'mouse', button: 0, clientX: 40, clientY: 40, target: body });
  assert.equal(btn.classList.contains('is-pressed'), false);
  assert.equal(turns, 0, 'off-target mouse release adds 0 turns');
  assert.equal(btn.getAttribute('data-press-owned'), 'true', 'bound control marks owned press state');

  // 2. Mouse press inside -> lostpointercapture without local up (wf-5/seat-4.md:10 repro)
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 2, pointerType: 'mouse', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(btn.classList.contains('is-pressed'), true);
  btn.dispatchEvent({ type: 'lostpointercapture', pointerId: 2, pointerType: 'mouse' });
  assert.equal(btn.classList.contains('is-pressed'), false, 'lostpointercapture clears is-pressed');
  assert.equal(turns, 0);

  // 3. Touch press inside -> drag outside bounds -> release outside (0 turns, clears on move out)
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 3, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  assert.equal(btn.classList.contains('is-pressed'), true);
  btn.dispatchEvent({ type: 'pointermove', pointerId: 3, pointerType: 'touch', clientX: 10, clientY: 10 });
  assert.equal(btn.classList.contains('is-pressed'), false, 'moving touch outside bounds clears is-pressed');
  btn.dispatchEvent({ type: 'pointerup', pointerId: 3, pointerType: 'touch', clientX: 10, clientY: 10 });
  assert.equal(turns, 0, 'off-target touch release does not activate');

  // 4. Pen press inside -> pointercancel -> subsequent pointerup ignored
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 4, pointerType: 'pen', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  assert.equal(btn.classList.contains('is-pressed'), true);
  btn.dispatchEvent({ type: 'pointercancel', pointerId: 4, pointerType: 'pen' });
  assert.equal(btn.classList.contains('is-pressed'), false, 'pointercancel clears is-pressed');
  btn.dispatchEvent({ type: 'pointerup', pointerId: 4, pointerType: 'pen', clientX: 122, clientY: 222 });
  assert.equal(turns, 0, 'pointerup after pointercancel does not activate');

  // 5. Touch press inside -> blur (element and window) -> clears pose & prevents activation on release
  btn.focus();
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 5, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  assert.equal(btn.classList.contains('is-pressed'), true);
  btn.blur();
  assert.equal(btn.classList.contains('is-pressed'), false, 'element blur clears is-pressed');
  btn.dispatchEvent({ type: 'pointerup', pointerId: 5, pointerType: 'touch', clientX: 122, clientY: 222 });
  assert.equal(turns, 0, 'release after blur does not activate');

  btn.dispatchEvent({ type: 'pointerdown', pointerId: 6, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  win.dispatchEvent({ type: 'blur' });
  assert.equal(btn.classList.contains('is-pressed'), false, 'window blur clears is-pressed');

  // 6. Document hidden mid-press clears pose
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 7, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  doc.hidden = true;
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(btn.classList.contains('is-pressed'), false, 'visibilitychange hidden clears is-pressed');
  doc.hidden = false;

  // 7. DOM removal mid-press immediately retires pose and blocks release
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 8, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  assert.equal(btn.classList.contains('is-pressed'), true);
  body.removeChild(btn);
  assert.equal(btn.classList.contains('is-pressed'), false, 'DOM removal clears is-pressed');
  btn.dispatchEvent({ type: 'pointerup', pointerId: 8, pointerType: 'touch', clientX: 122, clientY: 222 });
  assert.equal(turns, 0, 'removed button never activates');
  body.appendChild(btn);

  // 8. Disabling mid-press clears pose
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 9, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  btn.disabled = true;
  flushObservers();
  assert.equal(btn.classList.contains('is-pressed'), false, 'disabling clears is-pressed');
  btn.dispatchEvent({ type: 'pointerup', pointerId: 9, pointerType: 'touch', clientX: 122, clientY: 222 });
  assert.equal(turns, 0, 'disabled button never activates');
  btn.disabled = false;

  // 9. Multi-pointer isolation: secondary pointer does not steal or prematurely clear primary press
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 10, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 11, pointerType: 'touch', button: 0, isPrimary: false, clientX: 122, clientY: 222 });
  btn.dispatchEvent({ type: 'pointerleave', pointerId: 11, pointerType: 'touch', clientX: 0, clientY: 0 });
  assert.equal(btn.classList.contains('is-pressed'), true, 'unrelated secondary pointer leave keeps primary press');
  btn.dispatchEvent({ type: 'pointerup', pointerId: 10, pointerType: 'touch', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  assert.equal(btn.classList.contains('is-pressed'), false);
  assert.equal(turns, 1, 'primary touch release inside activates exactly once');

  // Zero lingering global listeners or observers when idle
  assert.equal(observerCount(), 0, 'no active MutationObservers while idle');
  assert.equal(win.listenerCount('pointerup'), 0, 'no active window pointerup listeners while idle');
  assert.equal(win.listenerCount('blur'), 0, 'no active window blur listeners while idle');

  unbind();
  assert.equal(btn.getAttribute('data-press-owned'), null, 'unbind removes press ownership marker');
});

test('W5-S4-04: suppresses only the related touch/pen compatibility click and preserves independent keyboard/mouse/AT activations at +90ms', () => {
  const { win, doc, body, MockButton } = createHarnessDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000 });
  const btn = new MockButton({ left: 100, top: 200, width: 44, height: 44 });
  body.appendChild(btn);

  let turns = 0;
  const unbind = bindTouchDedupButton(btn, () => { turns++; }, { clock, window: win, document: doc });

  // A. Touch tap -> compat click suppressed -> independent keyboard click at +90ms ACTIVATES
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 20, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  btn.dispatchEvent({ type: 'pointerup', pointerId: 20, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(turns, 1, 'touch tap turns once');

  clock.step(20);
  const compatTouch = btn.dispatchEvent({ type: 'click', pointerId: 20, pointerType: 'touch', detail: 1, clientX: 120, clientY: 220 });
  assert.equal(compatTouch.defaultPrevented, true, 'related touch compatibility click is prevented');
  assert.equal(turns, 1, 'related compatibility click adds 0 turns');

  clock.step(70); // +90ms from touch pointerup (< 350ms!)
  const kbClick1 = btn.dispatchEvent({ type: 'click', pointerId: -1, pointerType: '', detail: 0, clientX: 0, clientY: 0 });
  assert.equal(kbClick1.defaultPrevented, false, 'keyboard click at +90ms is NOT prevented');
  assert.equal(turns, 2, 'independent keyboard click at +90ms turns once');

  // B. Exact wf-5/seat-4.md:10 case: touch tap -> NO compat click -> fresh detail:0 click at +90ms MUST NOT be suppressed!
  clock.step(500);
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 21, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  btn.dispatchEvent({ type: 'pointerup', pointerId: 21, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(turns, 3);

  clock.step(90); // still well inside 350ms window with pending compat entry unconsumed
  const kbClick2 = btn.dispatchEvent({ type: 'click', detail: 0 });
  assert.equal(kbClick2.defaultPrevented, false, 'detail:0 keyboard/AT click at +90ms is NOT swallowed even with pending compat click');
  assert.equal(turns, 4, 'detail:0 click at +90ms activates');

  // C. Independent mouse click at +90ms after touch tap is preserved
  clock.step(500);
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 22, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  btn.dispatchEvent({ type: 'pointerup', pointerId: 22, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(turns, 5);

  clock.step(90);
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  btn.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, clientX: 122, clientY: 222 });
  const mouseClick = btn.dispatchEvent({ type: 'click', pointerId: 1, pointerType: 'mouse', detail: 1, clientX: 122, clientY: 222 });
  assert.equal(mouseClick.defaultPrevented, false, 'independent mouse click at +90ms is NOT swallowed');
  assert.equal(turns, 6, 'independent mouse click activates');

  // D. Pen tap -> pen compatibility click suppressed -> Space keyboard press/release activates and cleans pose
  clock.step(500);
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 23, pointerType: 'pen', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  btn.dispatchEvent({ type: 'pointerup', pointerId: 23, pointerType: 'pen', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(turns, 7, 'pen tap activates once');

  clock.step(15);
  const compatPen = btn.dispatchEvent({ type: 'click', pointerId: 23, pointerType: 'pen', detail: 1, clientX: 120, clientY: 220 });
  assert.equal(compatPen.defaultPrevented, true, 'pen compatibility click prevented');
  assert.equal(turns, 7, 'pen compatibility click adds 0');

  clock.step(75); // +90ms
  btn.dispatchEvent({ type: 'keydown', key: ' ', repeat: false });
  assert.equal(btn.classList.contains('is-pressed'), true, 'Space keydown sets is-pressed');
  btn.dispatchEvent({ type: 'keyup', key: ' ' });
  assert.equal(btn.classList.contains('is-pressed'), false, 'Space keyup clears is-pressed');
  const spaceClick = btn.dispatchEvent({ type: 'click', pointerId: -1, pointerType: '', detail: 0 });
  assert.equal(spaceClick.defaultPrevented, false);
  assert.equal(turns, 8, 'Space keyboard activation at +90ms turns once');

  // Space hold + blur clears pose cleanly
  btn.dispatchEvent({ type: 'keydown', key: ' ', repeat: false });
  assert.equal(btn.classList.contains('is-pressed'), true);
  btn.blur();
  assert.equal(btn.classList.contains('is-pressed'), false, 'blur while holding Space clears is-pressed');

  // E. Legacy MouseEvent compat click (no pointerType, detail: 1) consumed once; next click activates
  clock.step(500);
  btn.dispatchEvent({ type: 'pointerdown', pointerId: 24, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  btn.dispatchEvent({ type: 'pointerup', pointerId: 24, pointerType: 'touch', button: 0, isPrimary: true, clientX: 120, clientY: 220 });
  assert.equal(turns, 9);
  clock.step(15);
  const legacyCompat = btn.dispatchEvent({ type: 'click', detail: 1, clientX: 120, clientY: 220 });
  assert.equal(legacyCompat.defaultPrevented, true, 'single-use legacy MouseEvent compat click suppressed');
  assert.equal(turns, 9);
  clock.step(75);
  const freshAfterConsumed = btn.dispatchEvent({ type: 'click', detail: 1, clientX: 120, clientY: 220 });
  assert.equal(freshAfterConsumed.defaultPrevented, false, 'fresh click after compat click consumed is NOT suppressed');
  assert.equal(turns, 10);

  assert.equal(INPUT_GUARDS.touchClickDedupMs, 350, 'touchClickDedupMs stays 350ms');
  unbind();
});

test('W5-S4-04: CSS preserves 1px surface response, stable focus outline, owned press gating, and static reduced press edge', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'src/styles/main.css'), 'utf8');
  assert.match(css, /button:focus-visible[^{]*\{[^}]*outline:2px solid var\(--fo\);outline-offset:2px/, 'outer focus outline stays stable');
  assert.match(css, /\.btn\.is-pressed:not\(:disabled\) \.btn__surface,\.btn:not\(\[data-press-owned="true"\]\):active:not\(:disabled\) \.btn__surface\{background:var\(--b-p\);transform:translate3d\(0,1px,0\);transition-duration:35ms\}/, 'owned controls gate press transform on .is-pressed while preserving 1px response');
  assert.match(css, /:is\(html\[data-motion="reduced"\],html\[data-motion-effective="reduced"\]\) :is\(\.btn\.is-pressed:not\(:disabled\),\.btn:not\(\[data-press-owned="true"\]\):active:not\(:disabled\)\)::before\{background:var\(--fo\)\}/, 'reduced motion exposes static press edge without disabled leakage');
});

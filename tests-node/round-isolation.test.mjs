// W1-B07 (W2-S4-01 / W4-S2-05 / W6-S3-02 / W6-S6-04) Node Guard Suite:
// Verifies round-session isolation for transient input chains, typing buffers,
// held/in-flight pointers, pending callbacks, cursor resets, Share Score honesty,
// standalone input/clock session binding, same-round rotate/pause/resume auto-bank,
// and monotonic deadline cutoff parity.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { RoundClockScheduler, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createInputController } from '../src/js/input.js';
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

const DEC12_NOON_EPOCH = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

const QUARTZ_FIXTURE = Object.freeze({
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'Y'],
  veinIndices: [1, 10],
  seed: 1212,
});

const BATH_FIXTURE = Object.freeze({
  faces: ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'],
  veinIndices: [1, 10],
  seed: 77,
});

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

function makeWorkbenchMockDoc() {
  const byId = new Map();
  const docListeners = new Map();
  const capturedPointers = new Set();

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
          if (next) classes.add(c);
          else classes.delete(c);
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
      get textContent() {
        if (children.length === 0) return el._text;
        return children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') byId.set(String(v), el);
        if (k === 'class') el.className = String(v);
        if (k === 'hidden') el.hidden = true;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'hidden') el.hidden = false;
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = el;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of children) c.parentNode = null;
        children.length = 0;
        el._text = '';
        for (const n of nodes) el.appendChild(n);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode || null;
        }
        return false;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 };
      },
      setPointerCapture(pid) { capturedPointers.add(pid); },
      releasePointerCapture(pid) { capturedPointers.delete(pid); },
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
      select() {},
      querySelectorAll(sel) {
        const out = [];
        const match = (node) => {
          if (sel === '[role="tab"]' || sel === '[data-tray]') {
            return node.hasAttribute(sel === '[role="tab"]' ? 'role' : 'data-tray') &&
              (sel !== '[role="tab"]' || node.getAttribute('role') === 'tab');
          }
          if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
          if (sel.startsWith('[')) {
            const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
            if (!m) return false;
            return m[2] === undefined ? node.hasAttribute(m[1]) : node.getAttribute(m[1]) === m[2];
          }
          return node.tagName === sel.toUpperCase();
        };
        const walk = (node) => {
          for (const c of node.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  }

  const root = createEl('html');
  const body = createEl('body');
  root.appendChild(body);
  const doc = {
    documentElement: root,
    body,
    hidden: false,
    activeElement: null,
    createElement: createEl,
    createElementNS: (_ns, tag) => createEl(tag),
    getElementById: (id) => byId.get(id) || null,
    execCommand: () => true,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = {
        target: body,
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

  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'assay-word-list', 'assay-tabs',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-heading',
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'assay-rank-fill',
    'assay-rank-meta', 'assay-autobank-note', 'assay-best-note', 'assay-rival-box',
    'assay-rival-seal', 'assay-rival-outcome', 'assay-rival-player', 'assay-rival-bot',
    'assay-rival-canceled', 'assay-rival-heartbreaker', 'btn-heartbreaker', 'assay-specimens-earned',
    'assay-nearmiss', 'btn-assay-nearmiss', 'assay-word-def', 'assay-word-def-head', 'assay-word-def-body',
    'assay-s11-rank', 'assay-s11-score', 'assay-s11-filter', 'btn-nk08-clear', 'btn-assay-toggle-summary',
    'btn-assay-replay', 'btn-assay-title', 'btn-copy-daily', 'btn-beat1-skip',
    'desktop-ledger-list', 'desktop-ledger-count', 'hud-slot1-primary', 'hud-slot1-sub',
    'hud-slot2-value', 'hud-slot3-value', 'hud-slot4-primary', 'hud-slot4-sub',
    'hud-rank-delta', 'hud-rank-fill', 'hud-harvest-fill', 'hud-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'rival-pip-img', 'trace-pill', 'trace-text', 'trace-badge', 'trace-result-badge',
    'btn-trace-preview', 'btn-pause', 'btn-mute', 'btn-rotate-cw', 'btn-rotate-ccw', 'btn-glint',
    'btn-finish-assay', 'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-daily-save',
    'btn-pause-daily-finish', 'btn-pause-restart', 'btn-pause-quit', 'confirm-relaxed',
    'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no', 'workbench-rail', 'veil-paused',
    'veil-prestart', 'veil-expiry', 'back-note', 'practice-mark', 'title-modes', 'btn-high-scores',
    'btn-drawer-scores', 'link-high-scores', 'btn-share-score', 'share-score-value',
    'btn-continue-game', 'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'btn-more-modes',
  ];
  for (const id of ids) {
    const tag = id.startsWith('btn-') ? 'button' : id.startsWith('link-') ? 'a' : 'div';
    const el = createEl(tag);
    el.id = id;
    body.appendChild(el);
  }
  const canvas = makeMockCanvas(336, 336);
  canvas.id = 'tray-canvas';
  byId.set('tray-canvas', canvas);
  return { doc, capturedPointers, canvas };
}

function makeMockParentWindow({ origin = 'https://www.hsargames.com', pathname = '/g/word-grid/' } = {}) {
  const listeners = new Map();
  const posted = [];
  const parent = {
    postMessage(data, targetOrigin) {
      posted.push({ data, targetOrigin });
    },
  };
  let uuidSeq = 1;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { protocol: 'https:', origin, host: 'www.hsargames.com', pathname, search: '' },
    navigator: { userAgent: 'Mozilla/5.0' },
    parent,
    crypto: {
      randomUUID: () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}`,
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev);
    },
    sendParentMessage(data) {
      this.dispatchEvent({ type: 'message', source: parent, origin, data });
    },
  };
  return { win, posted };
}

function makeControllableClock(startNow = 1000, startEpoch = DEC12_NOON_EPOCH) {
  let now = startNow;
  let epoch = startEpoch;
  let nextId = 1;
  const timers = new Map();

  return {
    now: () => now,
    epochNow: () => epoch,
    isDeterministic: () => true,
    getMode: () => 'frozen_deterministic',
    freeze: () => {},
    unfreeze: () => {},
    clampSimDt: (dt) => Math.max(0, Math.min(200, Number(dt) || 0)),
    setTimeout(fn, delay = 0) {
      const id = nextId++;
      timers.set(id, { id, at: now + Math.max(0, Number(delay) || 0), fn });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    advanceWithoutTimers(dt) {
      const d = Math.max(0, Number(dt) || 0);
      now += d;
      epoch += d;
    },
    snapshotTimers() {
      return Array.from(timers.values()).map((t) => ({ id: t.id, at: t.at, fn: t.fn }));
    },
    flushDue() {
      let fired = 0;
      let progressed = true;
      while (progressed && fired < 500) {
        progressed = false;
        const due = Array.from(timers.values())
          .filter((t) => t.at <= now + 1e-6)
          .sort((a, b) => a.at - b.at || a.id - b.id);
        for (const t of due) {
          if (!timers.delete(t.id)) continue;
          fired++;
          progressed = true;
          t.fn();
          break;
        }
      }
      return fired;
    },
    step(ms) {
      this.advanceWithoutTimers(ms);
      this.flushDue();
      return { dt: ms, now };
    },
  };
}

function createController({ dict, storageBackend, clock, win, doc, canvas } = {}) {
  const mk = doc ? { doc, canvas: canvas || makeMockCanvas(336, 336), capturedPointers: new Set() } : makeWorkbenchMockDoc();
  const mockWin = win || makeMockParentWindow().win;
  const clk = clock || createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 1000, initialEpochMs: DEC12_NOON_EPOCH });
  const ctrl = createGameController({
    document: mk.doc,
    window: mockWin,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: storageBackend || makeMemoryStorage(),
    canvas: mk.canvas,
    createCanvas: (w, h) => makeMockCanvas(w, h),
    syncBoot: true,
    allow3D: false,
  });
  return { ctrl, doc: mk.doc, capturedPointers: mk.capturedPointers, win: mockWin, clock: clk };
}

function advanceSteps(ctrl, totalMs, chunk = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunk);
    ctrl.step(dt);
    rem -= dt;
  }
}

function cellCenter(ctrl, vIdx) {
  const rects = ctrl.renderer.projectCellRects();
  return { x: rects[vIdx].cx, y: rects[vIdx].cy };
}

test('W2-S4-01 [wg-s4-untouched-daily / qs-w2-boundary-and-share / qs6qa-fresh-attempt]: unsubmitted Solo SHCR (6,7,11,14), typed prefix, and held pointer never leak into Daily 2026-12-12 or cross-grid rounds, while genuine HONE and Share Score stay exact', async () => {
  const dict = await getDict();

  // Variant A: Tap 6,7,11,14 (SHCR) in natural Solo seed 42 -> Save & Exit -> official Quartz Daily 2026-12-12 with full tumble -> untouched expiry = 0
  {
    const store = makeMemoryStorage();
    const { win, posted } = makeMockParentWindow();
    const { ctrl, doc } = createController({ dict, storageBackend: store, win });
    await ctrl.waitForDict();
    win.sendParentMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' });

    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
    for (const idx of [6, 7, 11, 14]) {
      ctrl.input.tapCube(idx, { ts: ctrl.clock.now(), source: 'tap' });
    }
    assert.equal(ctrl.getState().activeWord, 'SHCR');
    assert.deepEqual(ctrl.getState().activeChain, [6, 7, 11, 14]);

    ctrl.act('pause');
    await ctrl.ui.requestPauseAction('save_exit', { mode: 'solo' });
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');
    assert.deepEqual(ctrl.getState().activeChain, [], 'returnToTitle clears activeChain');
    assert.equal(ctrl.getState().activeWord, '', 'returnToTitle clears activeWord');
    assert.equal(ctrl.input.getState().typedBuffer, '', 'returnToTitle clears typedBuffer');

    // Open official 2026-12-12 Quartz Daily (non-synthetic because local date === 2026-12-12)
    await ctrl.act('startDaily', { ruleset: 'quartz' });
    assert.equal(ctrl.getState().screen, 'S06_PRE_START_VEILED');
    assert.deepEqual(ctrl.getState().activeChain, [], 'S06 Daily opens with empty chain');
    assert.equal(ctrl.getState().activeWord, '', 'S06 Daily does not reinterpret [6,7,11,14] as HONE');

    // Open sluice with full tumble reveal
    await ctrl.act('openSluice');
    advanceSteps(ctrl, 1400); // tumble settles
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.deepEqual(ctrl.getState().activeChain, [], 'S07 Daily opens with empty chain after tumble');
    assert.equal(ctrl.getState().activeWord, '', 'S07 Daily opens with empty activeWord');
    assert.equal(doc.getElementById('trace-pill').getAttribute('data-phase'), 'empty', 'trace preview opens empty');

    // Wait out the full 180s clock untouched
    advanceSteps(ctrl, 182000);
    await new Promise((r) => setTimeout(r, 0));
    const settled = ctrl.getState();
    assert.equal(settled.screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    assert.equal(settled.score, 0, 'untouched Daily scores 0 (not 7 for leaked HONE)');
    assert.equal(settled.wordCount, 0, 'untouched Daily has 0 words');
    assert.equal(settled.autoBankedPoints, 0, 'untouched Daily has 0 auto-banked points');
    assert.equal(settled.specimenCount, 0, 'untouched Daily has 0 Specimens');
    assert.deepEqual(settled.unlockedSpecimens, []);

    const saved = JSON.parse(store.getItem(ctrl.storage.key));
    assert.equal(saved.daily_official['2026-12-12'].score, 0, 'persisted Daily record has score 0');
    assert.equal(saved.daily_official['2026-12-12'].words, 0, 'persisted Daily record has 0 words');
    assert.equal(saved.daily_official['2026-12-12'].specimensFound, 0, 'persisted Daily record has 0 specimens');
    assert.ok(saved.activeRun && saved.activeRun.mode === 'solo', 'separate saved Solo tray survives Daily settlement');

    // Mock parent Share Score: zero automatic messages; explicit click shares only verified 0 and reuses runId on retry
    assert.equal(posted.filter((m) => m.data.type === 'share').length, 0, 'no automatic share message');
    assert.equal(doc.getElementById('btn-share-score').hidden, false, 'verified official zero can share');
    doc.getElementById('btn-share-score').click();
    const shares1 = posted.filter((m) => m.data.type === 'share');
    assert.equal(shares1.length, 1);
    assert.equal(shares1[0].data.value, 0, 'verified zero shares value 0');
    assert.equal(shares1[0].data.board, 'daily');
    win.sendParentMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' });
    doc.getElementById('btn-share-score').click();
    const shares2 = posted.filter((m) => m.data.type === 'share');
    assert.equal(shares2.length, 2);
    assert.equal(shares2[1].data.runId, shares1[0].data.runId, 'retry Share Score reuses same runId');

    // Return to title and verify saved Solo is still resumable!
    ctrl.act('returnToTitle');
    await ctrl.act('continueGame');
    assert.equal(ctrl.getState().mode, 'solo');
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.deepEqual(ctrl.getState().activeChain, [], 'continued Solo starts without leaked chain');
    ctrl.destroy();
  }

  // Variant B: No-tap control yields identical zero Daily result
  {
    const store = makeMemoryStorage();
    const { ctrl } = createController({ dict, storageBackend: store });
    await ctrl.waitForDict();
    await ctrl.act('startDaily', { ruleset: 'quartz' });
    await ctrl.act('openSluice');
    advanceSteps(ctrl, 184000);
    await new Promise((r) => setTimeout(r, 0));
    const settled = ctrl.getState();
    assert.equal(settled.score, 0);
    assert.equal(settled.wordCount, 0);
    assert.equal(settled.specimenCount, 0);
    ctrl.destroy();
  }

  // Variant C: Genuine HONE control inside Daily earns 7 pts + AR-GQ-02 once and retries Share Score with same runId; losing tab never shares
  {
    const store = makeMemoryStorage();
    const { win, posted } = makeMockParentWindow();
    const { ctrl, doc } = createController({ dict, storageBackend: store, win });
    await ctrl.waitForDict();
    win.sendParentMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' });
    await ctrl.act('startDaily', { ruleset: 'quartz' });
    await ctrl.act('openSluice');
    advanceSteps(ctrl, 1400);
    for (const idx of [6, 7, 11, 14]) {
      ctrl.input.tapCube(idx, { ts: ctrl.clock.now(), source: 'tap' });
    }
    assert.equal(ctrl.getState().activeWord, 'HONE');
    advanceSteps(ctrl, 182000);
    await new Promise((r) => setTimeout(r, 0));
    const settled = ctrl.getState();
    assert.equal(settled.score, 7, 'genuine HONE earns 7 pts');
    assert.equal(settled.autoBankedPoints, 7);
    assert.deepEqual(settled.foundWords, ['HONE']);
    assert.deepEqual(settled.unlockedSpecimens, ['AR-GQ-02']);

    doc.getElementById('btn-share-score').click();
    const s1 = posted.filter((m) => m.data.type === 'share');
    assert.equal(s1.length, 1);
    assert.equal(s1[0].data.value, 7);
    win.sendParentMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' });
    doc.getElementById('btn-share-score').click();
    const s2 = posted.filter((m) => m.data.type === 'share');
    assert.equal(s2.length, 2);
    assert.equal(s2[1].data.runId, s1[0].data.runId, 'genuine HONE retry reuses identical runId');

    // Losing second tab on same date cannot share
    const { win: win2, posted: posted2 } = makeMockParentWindow();
    const { ctrl: ctrl2, doc: doc2 } = createController({ dict, storageBackend: store, win: win2 });
    await ctrl2.waitForDict();
    win2.sendParentMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' });
    await ctrl2.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
    assert.equal(ctrl2.getState().isPracticeDaily, true);
    for (const idx of [6, 7, 11, 14]) ctrl2.input.tapCube(idx, { ts: ctrl2.clock.now(), source: 'tap' });
    advanceSteps(ctrl2, 182000);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(doc2.getElementById('btn-share-score').hidden, true, 'losing/practice tab hides Share Score');
    doc2.getElementById('btn-share-score').click();
    assert.equal(posted2.filter((m) => m.data.type === 'share').length, 0, 'losing tab never sends share');

    ctrl2.destroy();
    ctrl.destroy();
  }

  // Variant D: Typed prefix crossing from 5x5 -> 4x4 and seed 42 S,E -> seed 17 never carries
  {
    const { ctrl } = createController({ dict });
    await ctrl.waitForDict();
    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
    ctrl.input.handleTypeLetter('S');
    ctrl.input.handleTypeLetter('E');
    assert.equal(ctrl.input.getState().typedBuffer, 'SE');
    ctrl.act('pause');
    ctrl.act('returnToTitle');
    assert.equal(ctrl.input.getState().typedBuffer, '');
    assert.deepEqual(ctrl.getState().activeChain, []);
    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 17, skipVeil: true });
    assert.equal(ctrl.input.getState().typedBuffer, '', 'seed 17 opens with empty typedBuffer');
    assert.deepEqual(ctrl.getState().activeChain, [], 'seed 17 opens with empty chain');
    assert.equal(ctrl.getState().activeWord, '');

    // 5x5 typed prefix -> returnToTitle -> 4x4 untouched expiry
    ctrl.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 99, skipVeil: true });
    const firstFace = ctrl.getState().faces[0];
    ctrl.input.handleTypeLetter(firstFace[0]);
    ctrl.input.moveGridCursor('End', true); // move roving cursor to bottom-right (index 24)
    assert.ok(ctrl.input.getState().chain.length > 0);
    ctrl.act('returnToTitle');
    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
    assert.deepEqual(ctrl.getState().activeChain, [], '4x4 after 5x5 has empty chain');
    assert.equal(ctrl.input.getState().typedBuffer, '', '4x4 after 5x5 has empty typedBuffer');
    assert.equal(ctrl.input.getState().focusedVisualIndex, 0, 'new round resets roving cursor to 0');
    advanceSteps(ctrl, 182000);
    assert.equal(ctrl.getState().score, 0);
    assert.equal(ctrl.getState().wordCount, 0);
    ctrl.destroy();
  }
});

test('W2-S4-01 [w4s2-fresh-chain / qs-s3-trace-owner]: held QUART before leaving Solo, held pointer in flight, old timer/rotation callbacks, and standalone setBoardState never leak into BATH fixture or Daily 2026-12-12', async () => {
  const dict = await getDict();

  // 1. Standalone input controller: typed QUART -> setBoardState(BATH_FIXTURE) -> expiry returns empty
  {
    const clk = createVirtualClock({ startMs: 1000 });
    const layout = computeTrayLayout(336, 4);
    const rig = createTrayRig({ clock: clk, gridSize: 4, cubeSize: layout.cubeSize, startVeiled: false });
    const ctrl = createInputController({
      clock: clk, rig, layout,
      faces: QUARTZ_FIXTURE.faces, veinIndices: QUARTZ_FIXTURE.veinIndices,
      ruleset: 'quartz', rotation: 0, minLen: 3, veiled: false, isAssay: false,
    });
    for (const ch of ['Q', 'A', 'R', 'T']) ctrl.handleTypeLetter(ch);
    assert.equal(ctrl.getState().word, 'QUART');

    // Simulate title transition / installing BATH fixture directly on input controller
    ctrl.abortActiveDrag('return_title');
    ctrl.setAssayMode(false);
    ctrl.setBoardState({ faces: BATH_FIXTURE.faces, veinIndices: BATH_FIXTURE.veinIndices, gridSize: 4, ruleset: 'quartz', rotation: 0 });
    assert.deepEqual(ctrl.getState().chain, [], 'setBoardState clears prior chain');
    assert.equal(ctrl.getState().typedBuffer, '', 'setBoardState clears prior typedBuffer');
    const exp = ctrl.onRoundExpire();
    assert.deepEqual(exp.autoCommitPath, [], 'untouched BATH fixture does not auto-commit BATH');
    assert.equal(exp.autoCommitWord, '');
    assert.equal(exp.validLength, false);

    // Genuine BATH on the new round still auto-commits once
    ctrl.resetForNewRound({ veiled: false });
    for (const ch of ['B', 'A', 'T', 'H']) ctrl.handleTypeLetter(ch);
    const exp2 = ctrl.onRoundExpire();
    assert.deepEqual(exp2.autoCommitPath, [0, 1, 2, 3]);
    assert.equal(exp2.autoCommitWord, 'BATH');
    assert.equal(exp2.validLength, true);
    ctrl.destroy();
  }

  // 2. Full controller: hold QUART in Solo -> returnToTitle -> BATH fixture untouched -> 0; genuine BATH -> banked once
  {
    const { ctrl } = createController({ dict });
    await ctrl.waitForDict();
    ctrl.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo' });
    ctrl.act('typeWord', { word: 'QUART', submit: false });
    assert.equal(ctrl.getState().activeWord, 'QUART');
    ctrl.act('pause');
    ctrl.act('returnToTitle');

    ctrl.act('setForcedBoard', { ...BATH_FIXTURE, mode: 'solo' });
    assert.deepEqual(ctrl.getState().activeChain, []);
    assert.equal(ctrl.getState().activeWord, '');
    advanceSteps(ctrl, 182000);
    assert.equal(ctrl.getState().score, 0, 'untouched BATH fixture scores 0');
    assert.equal(ctrl.getState().wordCount, 0);

    // Genuine pending BATH held before zero banks once
    ctrl.act('setForcedBoard', { ...BATH_FIXTURE, mode: 'solo' });
    ctrl.act('typeWord', { word: 'BATH', submit: false });
    advanceSteps(ctrl, 182000);
    assert.equal(ctrl.getState().wordCount, 1);
    assert.deepEqual(ctrl.getState().foundWords, ['BATH']);
    assert.ok(ctrl.getState().score > 0);
    ctrl.destroy();
  }

  // 3. In-flight pointer drag + delayed old scheduler timers delivered into Daily 2026-12-12
  {
    const store = makeMemoryStorage();
    const clk = makeControllableClock(1000, DEC12_NOON_EPOCH);
    const { ctrl, capturedPointers } = createController({ dict, storageBackend: store, clock: clk });
    await ctrl.waitForDict();

    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
    const gridEl = ctrl.ariaGrid.getElement();
    const p6 = cellCenter(ctrl, 6);
    const p7 = cellCenter(ctrl, 7);
    const p11 = cellCenter(ctrl, 11);
    const p14 = cellCenter(ctrl, 14);
    gridEl.dispatchEvent({ type: 'pointerdown', pointerId: 91, pointerType: 'touch', button: 0, localX: p6.x, localY: p6.y });
    gridEl.dispatchEvent({ type: 'pointermove', pointerId: 91, pointerType: 'touch', buttons: 1, localX: p7.x, localY: p7.y });
    gridEl.dispatchEvent({ type: 'pointermove', pointerId: 91, pointerType: 'touch', buttons: 1, localX: p11.x, localY: p11.y });
    gridEl.dispatchEvent({ type: 'pointermove', pointerId: 91, pointerType: 'touch', buttons: 1, localX: p14.x, localY: p14.y });
    assert.equal(ctrl.getState().activePointerId, 91);
    assert.equal(ctrl.getState().activeWord, 'SHCR');
    assert.equal(capturedPointers.has(91), true);

    // Snapshot old timers from Solo before leaving
    const oldSoloTimers = clk.snapshotTimers();

    // Return to title while pointer 91 is still physically held
    ctrl.act('returnToTitle');
    assert.equal(ctrl.getState().activePointerId, null, 'pointer released on returnToTitle');
    assert.equal(capturedPointers.has(91), false, 'pointer capture released on returnToTitle');
    assert.deepEqual(ctrl.getState().activeChain, []);

    // Open official Daily 2026-12-12
    await ctrl.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.getState().activePointerId, null);
    assert.deepEqual(ctrl.getState().activeChain, []);

    // Deliver stale pointermove + pointerup from Solo's pointer 91 AND old Solo timer callbacks!
    gridEl.dispatchEvent({ type: 'pointermove', pointerId: 91, pointerType: 'touch', buttons: 1, localX: p14.x, localY: p14.y });
    const staleUp = gridEl.dispatchEvent({ type: 'pointerup', pointerId: 91, pointerType: 'touch', button: 0, localX: p14.x, localY: p14.y });
    assert.equal(staleUp.defaultPrevented, true, 'stale pointerup from previous round is consumed');
    assert.deepEqual(ctrl.getState().activeChain, [], 'stale pointerup creates no chain in Daily');
    assert.equal(ctrl.getState().wordCount, 0, 'stale pointerup claims no word in Daily');

    for (const oldTimer of oldSoloTimers) {
      oldTimer.fn();
    }
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'old Solo callbacks do not disturb active Daily');

    // Expire Daily untouched -> 0 words, 0 points, 0 cards
    clk.step(180000);
    clk.step(700);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    assert.equal(ctrl.getState().score, 0);
    assert.equal(ctrl.getState().wordCount, 0);
    assert.equal(ctrl.getState().specimenCount, 0);
    ctrl.destroy();
  }

  // 4. Standalone RoundClockScheduler ignores old timer callbacks delivered after stop()/start()
  {
    const clk = makeControllableClock(1000, DEC12_NOON_EPOCH);
    const sched = new RoundClockScheduler(clk);
    let r1Expires = 0;
    let r2Ticks = 0;
    let r2Expires = 0;
    sched.start({ durationMs: 5000, onExpire: () => { r1Expires++; } });
    const round1Timers = clk.snapshotTimers();
    assert.ok(round1Timers.length > 0);
    sched.stop();
    sched.start({
      durationMs: 180000,
      onSecondTick: () => { r2Ticks++; },
      onExpire: () => { r2Expires++; },
    });
    // Deliver stale round 1 timer callback into running round 2
    for (const t of round1Timers) t.fn();
    assert.equal(r1Expires, 0, 'stale round 1 timer never fires round 1 expiry');
    assert.equal(r2Expires, 0, 'stale round 1 timer never expires round 2');
    assert.equal(r2Ticks, 0, 'stale round 1 timer never ticks round 2');
    assert.equal(sched.hasPendingTimer(), true, 'round 2 timer handle stays intact');
    sched.destroy();
  }
});

test('W2-S4-01 [wg-s4-own-final-bank / w4s2-cutoff]: same-round pending route survives rotate + pause/resume and auto-banks at most once; veiled pause exposes zero letters; delayed-timer cutoff parity holds', async () => {
  const dict = await getDict();

  // 1. Same-round QUARTZ -> rotate -> pause (verify 0 visible ARIA cells) -> resume -> expire -> repeat expiry event
  {
    const { ctrl } = createController({ dict });
    await ctrl.waitForDict();
    ctrl.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    ctrl.hooks.clearAudioLog();

    for (const idx of [0, 1, 2, 3, 6]) {
      ctrl.input.tapCube(idx, { ts: ctrl.clock.now(), source: 'tap' });
    }
    assert.equal(ctrl.getState().activeWord, 'QUARTZ');

    // Rotate 90 CW -> preserves logical chain [0,1,2,3,6]
    ctrl.act('rotate', 1);
    advanceSteps(ctrl, 200);
    assert.equal(ctrl.getState().rotation, 1);
    assert.deepEqual(ctrl.getState().activeChain, [0, 1, 2, 3, 6], 'rotate preserves same-round chain');

    // Pause -> cover exposes 0 letters
    ctrl.act('pause');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    assert.equal(ctrl.getState().veiled, true);
    const veiledCells = ctrl.ariaGrid.getElement().querySelectorAll('[data-logical-index]');
    assert.equal(veiledCells.length, 0, 'paused cover strips all ARIA cell letters');
    const pausedRem = ctrl.getState().remainingMs;
    advanceSteps(ctrl, 5000);
    assert.equal(ctrl.getState().remainingMs, pausedRem, 'clock stays frozen during real pause');

    // Resume -> chain still intact
    ctrl.act('resume');
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.deepEqual(ctrl.getState().activeChain, [0, 1, 2, 3, 6], 'resume preserves same-round chain');

    // Expire -> auto-banks QUARTZ for 19 + AR-GQ-01
    ctrl.act('setTimeRemaining', 500);
    advanceSteps(ctrl, 1500);
    assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    assert.equal(ctrl.getState().score, 19);
    assert.equal(ctrl.getState().autoBankedPoints, 19);
    assert.deepEqual(ctrl.getState().foundWords, ['QUARTZ']);
    assert.deepEqual(ctrl.getState().unlockedSpecimens, ['AR-GQ-01']);

    // Repeat expiry event -> strictly idempotent, banked at most once!
    ctrl.act('triggerAutoCommit');
    ctrl.act('finishRound');
    const resolveEvents = ctrl.hooks.getAudioLog().filter((e) => e.event === 'round_end_resolve');
    assert.equal(resolveEvents.length, 1, 'expiry settles strictly once even on repeated expiry events');
    assert.equal(ctrl.getState().score, 19);
    assert.equal(ctrl.getState().wordCount, 1);
    ctrl.destroy();
  }

  // 2. w4s2-cutoff: hold QUART with 1ms left, delay expiry timer, deliver late Z / Backspace / preview / release / turn / pause vs timely Z
  for (const kind of ['late_z', 'late_backspace', 'late_preview', 'late_release', 'late_turn', 'late_pause', 'timely_z']) {
    const clk = makeControllableClock(1000, DEC12_NOON_EPOCH);
    const { ctrl, doc } = createController({ dict, clock: clk });
    await ctrl.waitForDict();
    ctrl.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    ctrl.hooks.clearAudioLog();
    ctrl.act('setTimeRemaining', 1);

    if (kind === 'late_release') {
      const gridEl = ctrl.ariaGrid.getElement();
      const pts = [0, 1, 2, 3, 6].map((i) => cellCenter(ctrl, i));
      gridEl.dispatchEvent({ type: 'pointerdown', pointerId: 55, pointerType: 'touch', button: 0, localX: pts[0].x, localY: pts[0].y });
      gridEl.dispatchEvent({ type: 'pointermove', pointerId: 55, pointerType: 'touch', buttons: 1, localX: pts[1].x, localY: pts[1].y });
      gridEl.dispatchEvent({ type: 'pointermove', pointerId: 55, pointerType: 'touch', buttons: 1, localX: pts[2].x, localY: pts[2].y });
      gridEl.dispatchEvent({ type: 'pointermove', pointerId: 55, pointerType: 'touch', buttons: 1, localX: pts[3].x, localY: pts[3].y });
      assert.equal(ctrl.getState().activeWord, 'QUART');
      clk.advanceWithoutTimers(2);
      const up = gridEl.dispatchEvent({ type: 'pointerup', pointerId: 55, pointerType: 'touch', button: 0, localX: pts[4].x, localY: pts[4].y });
      assert.equal(up.defaultPrevented, true, 'held pointerup across zero consumed');
    } else {
      for (const ch of ['Q', 'A', 'R', 'T']) ctrl.input.handleTypeLetter(ch);
      assert.equal(ctrl.getState().activeWord, 'QUART');
      if (kind === 'timely_z') {
        ctrl.input.handleTypeLetter('Z');
        clk.step(2);
      } else {
        clk.advanceWithoutTimers(2);
        if (kind === 'late_z') ctrl.input.handleTypeLetter('Z');
        else if (kind === 'late_backspace') ctrl.input.handleBackspace();
        else if (kind === 'late_preview') doc.getElementById('btn-trace-preview').click();
        else if (kind === 'late_turn') ctrl.act('rotate', 1);
        else if (kind === 'late_pause') ctrl.act('pause');
      }
    }

    clk.flushDue();
    clk.step(700);
    const st = ctrl.getState();
    assert.equal(st.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${kind}: settled to S10`);
    const resolves = ctrl.hooks.getAudioLog().filter((e) => e.event === 'round_end_resolve').length;
    assert.equal(resolves, 1, `${kind}: single settlement`);
    if (kind === 'timely_z') {
      assert.equal(st.score, 19, 'timely Z banks 19');
      assert.deepEqual(st.foundWords, ['QUARTZ']);
      assert.deepEqual(st.unlockedSpecimens, ['AR-GQ-01']);
    } else {
      assert.equal(st.score, 8, `${kind}: late edit still banks 8`);
      assert.deepEqual(st.foundWords, ['QUART'], `${kind}: preserves QUART`);
      assert.deepEqual(st.unlockedSpecimens, [], `${kind}: zero Specimen cards`);
    }
    ctrl.destroy();
  }
});

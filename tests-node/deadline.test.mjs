// W1-B06 (W1-P-N01 / W6-S3-04 / W6-S6-05) Node Guard Suite:
// Monotonic deadline enforcement across all live interaction boundaries,
// pointer/keyboard/preview/turn/pause/Back races, multi-mode Share Score agreement,
// and elapsed-effect phase collapsing on wake (15.1s -> 4.9s / 0s).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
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
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'Y'],
  veinIndices: [1, 10],
  seed: 1212,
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
    'assay-specimen-box', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case',
    'btn-nk08-clear', 'nk08-filter-text', 'btn-assay-toggle', 'assay-s11-label',
    'assay-od1-pill', 'assay-od1-footer', 'btn-reset-save', 's05-od1-badge',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'daily-cta-main',
    'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    's04-telemetry', 's04-tray-tabs', 'specimen-case-body', 'btn-field-record-toggle',
    'field-record-panel', 'trace-pill', 'trace-text', 'trace-vein-badge',
    'trace-tab-badge', 'trace-result-badge', 'hud-timer-box', 'hud-timer-val',
    'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val',
    'hud-words-badge', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count',
    'nk06-classic-plate', 'desktop-ledger-list', 'desktop-ledger-count',
    'confirm-relaxed', 'workbench-rail', 'veil-prestart', 'veil-paused',
    'pause-rail', 'expiry-banner', 'assay-summary', 'assay-forensics', 'assay-s11-bar',
    'assay-replay-bar', 'desktop-ledger', 'sheet-backdrop', 'sheet-modes',
    'sheet-specimens', 'sheet-settings', 'sheet-about', 'btn-s06-classic',
    's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip',
    'btn-s06-latch-label', 's06-classic-row', 'btn-nk07-seal', 'btn-heartbreaker',
    'heartbreaker-text', 'rival-showdown-name', 'tally-player-gross', 'tally-rival-gross',
    'tally-player-net', 'tally-rival-net', 'tally-contested-count', 'rival-outcome-seal',
    'beat1b-list', 'btn-beat1-skip', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-s10-inspect-label',
    'btn-pause', 'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label',
    'btn-pause-daily-finish', 'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'set-sfx-range', 'pause-sfx-range', 'set-music-range', 'pause-music-range',
    'set-sfx-val', 'pause-sfx-val', 'set-music-val', 'pause-music-val',
    'btn-set-contrast', 'btn-pause-contrast', 'btn-set-taponly', 'btn-pause-taponly',
    'btn-rotate-ccw', 'btn-rotate-cw', 'btn-trace-preview', 'btn-assay-nearmiss', 'assay-nearmiss-text',
    'btn-nav-howto', 'rtab-howto', 'rtab-settings', 'rpanel-howto', 'rpanel-settings',
    'title-modes', 'btn-high-scores', 'btn-drawer-scores', 'link-high-scores',
    'btn-share-score', 'share-score-value', 'back-note', 'practice-mark',
  ];
  for (const id of ids) {
    const el = doc.createElement(id.startsWith('btn-') ? 'button' : 'div');
    el.id = id;
    doc.body.appendChild(el);
  }
  return doc;
}

function makeControlledHarness(dict, opts = {}) {
  let clockMs = opts.initialNowMs ?? 0;
  let seq = 0;
  const startEpoch = opts.startEpoch ?? new Date(2026, 11, 12, 12, 0, 0).getTime();
  const timers = new Map();
  const clock = createVirtualClock({
    perfNow: () => clockMs,
    wallEpochNow: () => startEpoch + clockMs,
    setTimer: (fn, delay) => {
      const id = ++seq;
      timers.set(id, { at: clockMs + delay, fn });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  });

  const posted = [];
  const winListeners = new Map();
  const historyStack = [{ state: null }];
  let historyIdx = 0;
  const parentWin = opts.withParent ? {
    postMessage(msg, origin) { posted.push({ msg, origin }); },
  } : null;

  let uuidCounter = 0;
  const win = {
    innerWidth: opts.vw ?? 1280,
    innerHeight: opts.dvh ?? 800,
    devicePixelRatio: 1,
    __TEST__: true,
    navigator: { userAgent: opts.android ? 'Mozilla/5.0 (Linux; Android 14)' : 'Mozilla/5.0' },
    location: opts.withParent
      ? { protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/g/word-grid/', search: '?art=0' }
      : { search: '?art=0' },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, '0')}` },
    history: {
      get state() { return historyStack[historyIdx]?.state ?? null; },
      pushState(state) {
        historyStack.splice(historyIdx + 1);
        historyStack.push({ state });
        historyIdx = historyStack.length - 1;
      },
      back() {
        if (historyIdx > 0) {
          historyIdx--;
          win.dispatchEvent({ type: 'popstate', state: historyStack[historyIdx].state });
        }
      },
    },
    setTimeout(fn, delay) {
      const id = ++seq;
      timers.set(id, { at: clockMs + (Number(delay) || 0), fn });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    },
  };
  win.parent = parentWin || win;

  const doc = makeWorkbenchMockDoc();
  const storageBackend = opts.storageBackend || makeMemoryStorage();
  const ctrl = createGameController({
    document: doc,
    window: win,
    clock,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    randomUint32: opts.randomUint32,
  });

  if (parentWin) {
    win.dispatchEvent({
      type: 'message',
      source: parentWin,
      origin: win.location.origin,
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
    });
  }

  function flushDue() {
    let fired = 0;
    let progressed = true;
    while (progressed && fired < 200) {
      progressed = false;
      for (const [k, t] of [...timers]) {
        if (t.at <= clockMs && timers.delete(k)) {
          fired++;
          progressed = true;
          t.fn();
        }
      }
    }
    return fired;
  }

  function setClock(ms) { clockMs = ms; }
  function advanceClock(dt) { clockMs += dt; }
  function pressKey(key, extra = {}) {
    const code = extra.code ?? (/^[a-zA-Z]$/.test(key) ? `Key${key.toUpperCase()}` : key);
    const down = doc.dispatchEvent({ type: 'keydown', key, code, target: doc.body, ...extra });
    const up = doc.dispatchEvent({ type: 'keyup', key, code, target: doc.body, ...extra });
    return { down, up };
  }
  function cellCenter(logicalIdx) {
    const rects = ctrl.renderer.projectCellRects ? ctrl.renderer.projectCellRects() : getCellRects(ctrl.renderer.getLayout());
    return rects[logicalIdx];
  }
  function dragCells(path, { pointerId = 7, release = false, pointerType = 'touch' } = {}) {
    const grid = ctrl.ariaGrid.getElement();
    const first = cellCenter(path[0]);
    grid.dispatchEvent({
      type: 'pointerdown', pointerId, pointerType, button: 0,
      clientX: first.cx, clientY: first.cy, localX: first.cx, localY: first.cy, timeStamp: clockMs + 1,
    });
    for (let i = 1; i < path.length; i++) {
      const pt = cellCenter(path[i]);
      grid.dispatchEvent({
        type: 'pointermove', pointerId, pointerType, buttons: 1,
        clientX: pt.cx, clientY: pt.cy, localX: pt.cx, localY: pt.cy, timeStamp: clockMs + 1 + i * 50,
      });
    }
    if (release) {
      const last = cellCenter(path[path.length - 1]);
      grid.dispatchEvent({
        type: 'pointerup', pointerId, pointerType, button: 0,
        clientX: last.cx, clientY: last.cy, localX: last.cx, localY: last.cy, timeStamp: clockMs + 1 + path.length * 50,
      });
    }
    return grid;
  }

  return {
    ctrl, doc, win, clock, storageBackend, posted, parentWin,
    getClock: () => clockMs, setClock, advanceClock, flushDue, pressKey, cellCenter, dragCells,
  };
}

test('W1-P-N01 / wg-pros-clock-order: delayed timer vs prompt timer + pointer move/release across zero vs timely control', async () => {
  const dict = await getDict();

  // 1. Delayed timer vs prompt timer with keyboard 'Z' arriving after zero -> both bank QUART (8 pts, 0 specimens)
  const results = {};
  for (const delayed of [false, true]) {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 1);
      for (const ch of 'QUART') h.pressKey(ch);
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART');
      assert.deepEqual(h.ctrl.hooks.getState().activeChain, [0, 1, 2, 3]);

      h.setClock(2); // remainingMs === 0
      assert.equal(h.ctrl.hooks.getState().remainingMs, 0);
      if (!delayed) h.flushDue();

      const { down } = h.pressKey('Z');
      if (delayed) {
        assert.equal(down.defaultPrevented, true, 'late Z after zero is consumed');
        assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', 'late Z triggers immediate expiry before mutating chain');
      }
      if (delayed) h.flushDue(); // delivering the delayed timer must NOT double-settle

      h.advanceClock(700);
      h.flushDue();
      const st = h.ctrl.hooks.getState();
      results[delayed ? 'delayed' : 'prompt'] = {
        screen: st.screen,
        score: st.score,
        autoBankedPoints: st.autoBankedPoints,
        foundWords: st.foundWords,
        claimedPaths: st.claimedPaths,
        unlockedSpecimens: st.unlockedSpecimens,
      };
      assert.equal(st.screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
      assert.equal(st.score, 8, `${delayed ? 'delayed' : 'prompt'}: QUART scores 8`);
      assert.equal(st.autoBankedPoints, 8);
      assert.deepEqual(st.foundWords, ['QUART']);
      assert.deepEqual(st.claimedPaths.map((c) => c.path), [[0, 1, 2, 3]]);
      assert.deepEqual(st.unlockedSpecimens, []);
      const resolveCues = h.ctrl.hooks.getAudioLog().filter((e) => e.event === 'round_end_resolve');
      assert.equal(resolveCues.length, 1, 'exactly one settlement cue');
    } finally {
      h.ctrl.destroy();
    }
  }
  assert.deepEqual(results.delayed, results.prompt, 'delayed and prompt timer delivery agree identically');

  // 2. Pointer drag QUART across zero: late pointermove onto cell 6 ('Z') + pointerup -> still QUART (8 pts) & held release guarded
  for (const mode of ['move_then_up', 'terminal_up_only']) {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 1);
      const grid = h.dragCells([0, 1, 2, 3], { pointerId: 44, release: false });
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART');

      h.setClock(2); // past zero, timer delayed
      const zCell = h.cellCenter(6);
      if (mode === 'move_then_up') {
        grid.dispatchEvent({
          type: 'pointermove', pointerId: 44, pointerType: 'touch', buttons: 1,
          clientX: zCell.cx, clientY: zCell.cy, localX: zCell.cx, localY: zCell.cy, timeStamp: 202,
        });
        assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', 'late pointermove settles immediately');
      }
      const upEvt = grid.dispatchEvent({
        type: 'pointerup', pointerId: 44, pointerType: 'touch', button: 0,
        clientX: zCell.cx, clientY: zCell.cy, localX: zCell.cx, localY: zCell.cy, timeStamp: 210,
      });
      assert.equal(upEvt.defaultPrevented, true, `${mode}: held pointer release across zero is consumed`);
      assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT');
      assert.equal(h.ctrl.hooks.getState().score, 8, `${mode}: QUART only (8 pts, no late Z)`);
      assert.deepEqual(h.ctrl.hooks.getState().foundWords, ['QUART']);
      assert.deepEqual(h.ctrl.hooks.getState().unlockedSpecimens, []);

      // Delayed timer arrives -> zero duplicate settlement
      h.flushDue();
      assert.equal(h.ctrl.hooks.getAudioLog().filter((e) => e.event === 'round_end_resolve').length, 1);

      // Advance into Rival Assay Beat 1 -> held pointer release could not skip tally or trigger replay
      h.advanceClock(700);
      h.flushDue();
      assert.equal(h.ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
      assert.equal(h.ctrl.hooks.getState().score, 8);
      assert.equal(h.ctrl.hooks.getState().rivalSettlement.playerGrossScore, 8);
      assert.equal(h.ctrl.hooks.getState().unlockedSpecimens.length, 0);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 3. Timely controls: Z before zero (keyboard AND terminal pointerup) -> QUARTZ for 19 pts + Specimen AR-GQ-01
  for (const kind of ['keyboard', 'pointer_terminal_up']) {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 1);
      if (kind === 'keyboard') {
        for (const ch of 'QUARTZ') h.pressKey(ch);
        assert.equal(h.ctrl.hooks.getState().activeWord, 'QUARTZ');
        h.setClock(2);
        h.flushDue();
      } else {
        const grid = h.dragCells([0, 1, 2, 3], { pointerId: 55, release: false });
        const zCell = h.cellCenter(6);
        // Deliver final Z on an in-time pointerup while 1ms still remains
        grid.dispatchEvent({
          type: 'pointerup', pointerId: 55, pointerType: 'touch', button: 0,
          clientX: zCell.cx, clientY: zCell.cy, localX: zCell.cx, localY: zCell.cy, timeStamp: 210,
        });
        h.setClock(2);
        h.flushDue();
      }
      h.advanceClock(700);
      h.flushDue();
      const st = h.ctrl.hooks.getState();
      assert.equal(st.score, 19, `${kind} timely Z scores 19`);
      assert.deepEqual(st.foundWords, ['QUARTZ']);
      assert.deepEqual(st.unlockedSpecimens, ['AR-GQ-01']);
    } finally {
      h.ctrl.destroy();
    }
  }
});

test('W1-P-N01 / qs-s3-deadline: Z at exact zero + erase, submit, preview, turn, Back, pause racing delayed timeout', async () => {
  const dict = await getDict();

  const races = [
    { name: 'type_Z_at_exact_zero', run: (h) => { h.setClock(1); h.pressKey('Z'); } },
    { name: 'type_Z_after_zero', run: (h) => { h.setClock(5); h.pressKey('Z'); } },
    { name: 'direct_handleTypeLetter_Z', run: (h) => { h.setClock(5); h.ctrl.input.handleTypeLetter('Z'); } },
    { name: 'backspace_erase', run: (h) => { h.setClock(5); h.pressKey('Backspace'); } },
    { name: 'escape_clear', run: (h) => { h.setClock(5); h.pressKey('Escape'); } },
    { name: 'enter_submit', run: (h) => { h.setClock(5); h.pressKey('Enter'); } },
    { name: 'trace_preview_click', run: (h) => { h.setClock(5); h.doc.getElementById('btn-trace-preview').click(); } },
    { name: 'rotate_key', run: (h) => { h.setClock(5); h.pressKey(']'); } },
    { name: 'rotate_button', run: (h) => { h.setClock(5); h.doc.getElementById('btn-rotate-cw').click(); } },
    { name: 'pause_button', run: (h) => { h.setClock(5); h.doc.getElementById('btn-pause').click(); } },
    { name: 'pause_api', run: (h) => { h.setClock(5); h.ctrl.hooks.act('pause'); } },
    { name: 'visibility_hidden', run: (h) => { h.setClock(5); h.doc.hidden = true; h.doc.dispatchEvent({ type: 'visibilitychange' }); } },
    { name: 'android_back', run: (h) => {
      h.ctrl.hooks.backGuard({ android: true, arm: true });
      h.setClock(5);
      h.win.history.back();
    } },
    { name: 'right_click_clear', run: (h) => {
      h.setClock(5);
      h.ctrl.ariaGrid.getElement().dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 2, pointerId: 9, clientX: 50, clientY: 50 });
    } },
    { name: 'tap_cell_6', run: (h) => { h.setClock(5); h.ctrl.input.tapCube(6); } },
  ];

  for (const tc of races) {
    const h = makeControlledHarness(dict, { android: tc.name === 'android_back' });
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 1);
      for (const ch of 'QUART') h.pressKey(ch);
      assert.equal(h.ctrl.hooks.getState().activeWord, 'QUART');

      tc.run(h);
      assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', `${tc.name}: must enter S09 immediately (never pause/mutate/erase)`);
      assert.equal(h.ctrl.hooks.getState().score, 8, `${tc.name}: must bank QUART for 8`);
      assert.deepEqual(h.ctrl.hooks.getState().foundWords, ['QUART'], `${tc.name}: foundWords strictly ['QUART']`);
      assert.deepEqual(h.ctrl.hooks.getState().unlockedSpecimens, [], `${tc.name}: zero specimen cards`);

      // Flush delayed callbacks -> still exactly one settlement
      h.flushDue();
      h.advanceClock(700);
      h.flushDue();
      const st = h.ctrl.hooks.getState();
      assert.equal(st.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${tc.name}: settles cleanly to S10`);
      assert.equal(st.score, 8, `${tc.name}: final score remains 8`);
      assert.equal(h.ctrl.hooks.getAudioLog().filter((e) => e.event === 'round_end_resolve').length, 1, `${tc.name}: exactly 1 expiry resolution`);
    } finally {
      h.ctrl.destroy();
    }
  }
});

test('W1-P-N01 / wg-pros-cutoff-modes: non-synthetic Solo, Rival, Official Daily + Share Score retry + short/paused/Study controls', async () => {
  const dict = await getDict();

  // 1. Non-synthetic Solo, Rival (vance), and Official Daily with mock parent Share Score
  for (const mode of ['solo', 'rival', 'daily']) {
    const h = makeControlledHarness(dict, { withParent: true, android: true, randomUint32: () => 424242 });
    try {
      if (mode === 'solo') h.ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      else if (mode === 'rival') h.ctrl.hooks.act('startRival', { rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      else await h.ctrl.hooks.act('startDaily', { ruleset: 'quartz', skipVeil: true });

      const st0 = h.ctrl.hooks.getState();
      assert.equal(st0.screen, 'S07_ACTIVE_PLAY');

      // Pick a deterministic legal >=4L word on this real board and stage it at 1ms left
      const { solveBoard, buildSpecimenWordMap } = await import('../src/js/board.js');
      const { scoreWord } = await import('../src/js/scoring.js');
      const solvedBoard = solveBoard(st0.faces, dict, { gridSize: 4, veinIndices: st0.veinIndices, ruleset: 'quartz' });
      const candidate = [...solvedBoard.words.values()].find((e) => e.length >= 4 && e.bestPath.length >= 3);
      assert.ok(candidate, `${mode}: board has a legal 4+L word`);

      h.ctrl.hooks.act('setTimeRemaining', 1);
      for (const idx of candidate.bestPath) h.ctrl.input.tapCube(idx, { ts: h.getClock() });
      assert.equal(h.ctrl.hooks.getState().activeWord, candidate.word);
      const expectedGross = scoreWord({
        faces: st0.faces,
        path: candidate.bestPath,
        gridSize: 4,
        veinIndices: st0.veinIndices,
        ruleset: 'quartz',
        specimenMap: buildSpecimenWordMap(SPECIMENS_JSON),
      }).totalPoints;

      // Delay clock callback past zero; race with late tap, preview click, Back, and pause
      h.ctrl.hooks.backGuard({ android: true, arm: true });
      h.setClock(3);
      h.doc.getElementById('btn-trace-preview').click();
      h.doc.getElementById('btn-pause').click();
      h.win.history.back();
      h.ctrl.input.tapCube(0);

      assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', `${mode}: settled on first late boundary`);
      assert.deepEqual(h.ctrl.hooks.getState().foundWords, [candidate.word]);
      assert.equal(h.ctrl.hooks.getState().score, expectedGross);

      // Flush delayed clock & advance through S09 dwell (650ms) and chained Rival Beat 1A/1B timers
      h.flushDue();
      for (let i = 0; i < 35; i++) {
        h.advanceClock(100);
        h.flushDue();
      }
      const settled = h.ctrl.hooks.getState();
      assert.equal(settled.screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
      assert.equal(settled.score, expectedGross);

      const expectedShareValue = mode === 'rival' ? settled.rivalSettlement.playerNetScore : expectedGross;
      if (mode === 'daily') {
        const official = h.ctrl.storage.getState().daily_official[settled.dailyDate];
        assert.ok(official, 'official daily record persisted');
        assert.equal(official.score, expectedGross, 'official daily record matches auto-banked score');
      }

      // Share Score + retry after parent 'closed' reuses identical runId and value
      const shareBtn = h.doc.getElementById('btn-share-score');
      assert.equal(shareBtn.hidden, false, `${mode}: Share Score visible for non-synthetic finished round`);
      shareBtn.click();
      const shares1 = h.posted.filter((p) => p.msg.type === 'share');
      assert.equal(shares1.length, 1, `${mode}: first share posted`);
      assert.equal(shares1[0].msg.board, mode);
      assert.equal(shares1[0].msg.value, expectedShareValue, `${mode}: shared value matches settled gross/net ledger`);

      // Simulate parent closing sheet, then retry Share Score
      h.win.dispatchEvent({
        type: 'message',
        source: h.parentWin,
        origin: h.win.location.origin,
        data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
      });
      shareBtn.click();
      const shares2 = h.posted.filter((p) => p.msg.type === 'share');
      assert.equal(shares2.length, 2, `${mode}: retry share posted`);
      assert.equal(shares2[1].msg.runId, shares1[0].msg.runId, `${mode}: retry reuses runId`);
      assert.equal(shares2[1].msg.value, expectedShareValue);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 2. Control: short chain (< minLen) adds nothing at deadline
  {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 1);
      h.pressKey('Q'); // 'QU' (2 letters < 3)
      h.setClock(2);
      h.pressKey('A'); // late 'A' would have made 'QUA' (3L) if not blocked!
      assert.equal(h.ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT');
      assert.equal(h.ctrl.hooks.getState().score, 0);
      assert.equal(h.ctrl.hooks.getState().autoBankedPoints, 0);
      assert.deepEqual(h.ctrl.hooks.getState().foundWords, []);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 3. Control: truly paused clock stays veiled & frozen past original deadline
  {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 1000);
      assert.equal(h.ctrl.hooks.act('pause'), true);
      h.advanceClock(5000);
      h.flushDue();
      const st = h.ctrl.hooks.getState();
      assert.equal(st.screen, 'S08_PAUSED_VEILED');
      assert.equal(st.veiled, true);
      assert.equal(st.paused, true);
      assert.equal(st.expired, false);
      assert.equal(st.remainingMs, 1000);
    } finally {
      h.ctrl.destroy();
    }
  }

  // 4. Control: untimed Study stays untimed and local (no Share Score)
  {
    const h = makeControlledHarness(dict, { withParent: true });
    try {
      h.ctrl.hooks.act('startRelaxed', { gridSize: 4, ruleset: 'quartz', skipVeil: true });
      h.advanceClock(600000);
      h.flushDue();
      assert.equal(h.ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
      assert.equal(h.ctrl.hooks.getState().remainingMs, null);
      h.ctrl.hooks.act('finishRound', { force: true, immediateAssay: true });
      assert.equal(h.doc.getElementById('btn-share-score').hidden, true, 'Study remains local (no Share Score)');
    } finally {
      h.ctrl.destroy();
    }
  }
});

test('W1-P-N01 / W6-S6-05 / qs6qa-last-legal-edit: wakes from 15.1s to 4.9s and 0s collapse elapsed effects without stale Rival cues or catch-up warnings', async () => {
  const dict = await getDict();

  // 180s round: 15.1s left => elapsed 164,900ms; 4.9s left => elapsed 175,100ms
  {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 15100);
      const claimsAt151 = h.ctrl.hooks.getState().rivalClaims;
      h.ctrl.hooks.clearAudioLog();

      // Track polite/assertive announcements during the wake
      const announcements = [];
      const origAnnounceTimer = h.ctrl.ariaGrid.getAnnouncer().announceTimerMilestone;
      const origAnnounceRival = h.ctrl.ariaGrid.getAnnouncer().announceRivalClaims;
      h.ctrl.ariaGrid.getAnnouncer().announceTimerMilestone = (sec, meta) => {
        announcements.push({ kind: 'timer', sec, meta });
        return origAnnounceTimer(sec, meta);
      };
      h.ctrl.ariaGrid.getAnnouncer().announceRivalClaims = (name, count) => {
        announcements.push({ kind: 'rival', name, count });
        return origAnnounceRival(name, count);
      };

      // Guarantee two rival claims fall strictly inside (164900, 175100) after the claims already filed by 15.1s
      const priorTs = Array.from({ length: claimsAt151 }, (_, i) => 5000 + i * 100);
      h.ctrl.scheduler._rivalTimestampsMs = [...priorTs, 166000, 170000];
      h.ctrl.scheduler._nextRivalIndex = claimsAt151;

      // Wake directly from 15.1s remaining -> 4.9s remaining (+10,200ms jump!)
      h.advanceClock(10200);
      h.flushDue();

      const st = h.ctrl.hooks.getState();
      assert.equal(st.screen, 'S07_ACTIVE_PLAY', 'still active at 4.9s remaining');
      assert.equal(st.remainingMs, 4900);
      assert.equal(st.rivalClaims, claimsAt151 + 2, 'authoritative Rival progress updated across collapsed wake');

      const audioLog = h.ctrl.hooks.getAudioLog();
      const stale15Audio = audioLog.filter((e) => e.event === 'last_light_escapement' && e.sec === 15);
      const staleRivalAudio = audioLog.filter((e) => e.event === 'rival_claim_pip');
      const timer15Speech = announcements.filter((a) => a.kind === 'timer' && a.sec === 15);
      const timer5Speech = announcements.filter((a) => a.kind === 'timer' && a.sec === 5);
      const staleRivalSpeech = announcements.filter((a) => a.kind === 'rival');

      assert.equal(stale15Audio.length, 0, 'no stale 15s catch-up escapement cue on 15.1s -> 4.9s wake');
      assert.equal(timer15Speech.length, 0, 'no stale 15s catch-up ARIA announcement on 15.1s -> 4.9s wake');
      assert.equal(timer5Speech.length, 1, 'current phase 5s milestone announced cleanly');
      assert.equal(staleRivalAudio.length, 0, 'no stale Rival audio cue on 15.1s -> 4.9s wake');
      assert.equal(staleRivalSpeech.length, 0, 'no stale Rival ARIA speech on 15.1s -> 4.9s wake');
    } finally {
      h.ctrl.destroy();
    }
  }

  // Wake directly from 15.1s remaining -> 0.0s (past deadline) with legal QUART held
  {
    const h = makeControlledHarness(dict);
    try {
      h.ctrl.hooks.act('setForcedBoard', { ...QUARTZ_FIXTURE, mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180 });
      h.ctrl.hooks.act('setTimeRemaining', 15100);
      const claimsAt151 = h.ctrl.hooks.getState().rivalClaims;
      for (const ch of 'QUART') h.pressKey(ch);
      h.ctrl.hooks.clearAudioLog();

      const announcements = [];
      const origAnnounceTimer = h.ctrl.ariaGrid.getAnnouncer().announceTimerMilestone;
      const origAnnounceRival = h.ctrl.ariaGrid.getAnnouncer().announceRivalClaims;
      h.ctrl.ariaGrid.getAnnouncer().announceTimerMilestone = (sec, meta) => {
        announcements.push({ kind: 'timer', sec, meta });
        return origAnnounceTimer(sec, meta);
      };
      h.ctrl.ariaGrid.getAnnouncer().announceRivalClaims = (name, count) => {
        announcements.push({ kind: 'rival', name, count });
        return origAnnounceRival(name, count);
      };

      const priorTs = Array.from({ length: claimsAt151 }, (_, i) => 5000 + i * 100);
      h.ctrl.scheduler._rivalTimestampsMs = [...priorTs, 166000, 174000];
      h.ctrl.scheduler._nextRivalIndex = claimsAt151;

      // Wake past 0:00.0 (+16,000ms)
      h.advanceClock(16000);
      h.flushDue();

      const st = h.ctrl.hooks.getState();
      assert.equal(st.screen, 'S09_EXPIRY_AUTO_COMMIT', 'wake to 0s expires immediately');
      assert.equal(st.score, 8, 'legal QUART auto-banked for 8');
      assert.deepEqual(st.foundWords, ['QUART']);

      const audioLog = h.ctrl.hooks.getAudioLog();
      assert.equal(audioLog.filter((e) => e.event === 'last_light_escapement').length, 0, 'zero catch-up escapement cues when waking at 0s');
      assert.equal(audioLog.filter((e) => e.event === 'rival_claim_pip').length, 0, 'zero stale Rival cues when waking at 0s');
      assert.equal(announcements.filter((a) => a.kind === 'timer').length, 0, 'zero catch-up timer announcements when waking at 0s');
      assert.equal(announcements.filter((a) => a.kind === 'rival').length, 0, 'zero stale Rival announcements when waking at 0s');
      assert.equal(audioLog.filter((e) => e.event === 'round_end_resolve').length, 1, 'exactly one expiry resolution');
    } finally {
      h.ctrl.destroy();
    }
  }
});

// W3-B04 (W5-S3-06 + W5-S4-08 / w5s3-back-safe, qs-back-layer-and-return, guard-notice-retirement)
// Node Guard Suite:
//   1. #back-note in src/index.html carries aria-live="off" so #sr-live-polite speaks it once (no double AT speech).
//   2. Timed Back pauses synchronously, veils the tray, and mounts #back-note inside #pause-rail
//      right after #btn-pause-resume-rail (never floating over active or pause controls on body).
//   3. Study Back mounts #back-note inside #trace-pill (data-notice=""), checkpoints the Study run,
//      and yields immediately to live input, Glint, attempt feedback, re-arm, or 3500ms virtual-clock expiry.
//   4. Resume within 200ms immediately retires #back-note and clears polite speech (zero stale warning).
//   5. Back with an inline confirm or modal layer closes only the top layer with no notice AND
//      preserves any buffered non-drag word chain.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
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
  const histStack = [{ url: 'about:blank', state: null }, { url: 'index.html', state: null }];
  let histIdx = 1;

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
      get nextSibling() {
        if (!el.parentNode) return null;
        const sibs = el.parentNode.children;
        const idx = sibs.indexOf(el);
        return idx >= 0 && idx + 1 < sibs.length ? sibs[idx + 1] : null;
      },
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
      insertBefore(child, ref) {
        if (!ref) return el.appendChild(child);
        if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = el;
        const idx = children.indexOf(ref);
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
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
    ['button', 'btn-finish-assay'], ['span', 'btn-finish-assay-label'],
    ['div', 'confirm-relaxed'], ['button', 'btn-relaxed-confirm-yes'], ['button', 'btn-relaxed-confirm-no'],
    ['div', 'pause-inline-confirm'], ['p', 'pause-confirm-text'],
    ['button', 'btn-pause-confirm-yes'], ['button', 'btn-pause-confirm-no'],
    ['button', 'btn-pause-quit'], ['button', 'btn-pause-wordcheck'],
    ['div', 'sheet-backdrop'], ['section', 'sheet-wordcheck'], ['input', 'wc-input'], ['button', 'btn-s13-close'],
    ['section', 'sheet-settings'], ['button', 'btn-s12-close'],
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
  doc.getElementById('pause-rail').appendChild(doc.getElementById('btn-pause-resume-rail'));
  doc.getElementById('pause-rail').appendChild(doc.getElementById('pause-inline-confirm'));
  doc.getElementById('confirm-relaxed').setAttribute('hidden', '');
  doc.getElementById('pause-inline-confirm').setAttribute('hidden', '');
  doc.getElementById('sheet-wordcheck').setAttribute('hidden', '');
  doc.getElementById('sheet-settings').setAttribute('hidden', '');
  doc.getElementById('back-note').setAttribute('hidden', '');
  doc.getElementById('trace-pill').setAttribute('data-phase', 'empty');
  doc.getElementById('app').setAttribute('data-screen', 'S02_TITLE_BENCH');
  doc.getElementById('sr-live-polite').setAttribute('aria-live', 'polite');
  doc.getElementById('sr-live-assertive').setAttribute('aria-live', 'assertive');

  const win = {
    innerWidth: 320,
    innerHeight: 568,
    devicePixelRatio: 2,
    __TEST__: true,
    location: { search: '?gl=0&art=0', protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/' },
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' },
    history: {
      get length() { return histStack.length; },
      get state() { return histStack[histIdx]?.state ?? null; },
      pushState(state, _title, url = 'index.html') {
        histStack.splice(histIdx + 1);
        histStack.push({ url, state });
        histIdx = histStack.length - 1;
      },
      back() {
        if (histIdx > 0) {
          histIdx -= 1;
          for (const fn of [...(winListeners.get('popstate') || [])]) fn({ type: 'popstate', state: histStack[histIdx].state });
        }
      },
    },
    get currentUrl() { return histStack[histIdx].url; },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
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

async function bootAndroidHarness() {
  const dict = await getDict();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 100000, initialEpochMs: 1700000000000 });
  const { doc, win } = makeDom(clock);
  const storageBackend = makeMemoryStorage();
  const ctrl = createGameController({
    document: doc,
    window: win,
    storageBackend,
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
  ctrl.hooks.backGuard({ android: true });
  return { ctrl, doc, win, clock, storageBackend };
}

test('W5-S3-06 / W5-S4-08: #back-note markup sets aria-live="off" and CSS hosts pause-rail & trace-pill badges safely', () => {
  const m = INDEX_HTML.match(/<span\s+id="back-note"[^>]*>/);
  assert.ok(m, '#back-note element must exist in src/index.html');
  assert.match(m[0], /\baria-live="off"/, '#back-note must declare aria-live="off" so #sr-live-polite announces it once');
  assert.match(MAIN_CSS, /\.trace-pill\[data-notice\]\s+\.trace-pill__badges\s*\{[^}]*visibility\s*:\s*hidden/, 'trace-pill[data-notice] must hide badges');
  assert.match(MAIN_CSS, /\.pause-rail\s*>\s*\.back-note\s*\{[^}]*position\s*:\s*static/, 'pause-rail must host #back-note statically inside the rail');
});

test('W5-S3-06 / W5-S4-08: Timed Back mounts #back-note in #pause-rail, retires immediately on 200ms resume or re-arm, and expires on 3500ms virtual clock', async () => {
  const { ctrl, doc, win } = await bootAndroidHarness();
  try {
    await ctrl.act('setForcedBoard', {
      mode: 'solo',
      gridSize: 4,
      durationSec: 180,
      ruleset: 'quartz',
      faces: [...FIXTURE_4X4],
      veinIndices: [0, 10],
      seed: 101,
      startActive: true,
    });
    ctrl.hooks.backGuard({ arm: true });
    assert.equal(ctrl.hooks.backGuard().armed, true);

    // First Back in timed play -> pauses synchronously, mounts #back-note inside #pause-rail after #btn-pause-resume-rail
    win.history.back();
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    const note = doc.getElementById('back-note');
    const pauseRail = doc.getElementById('pause-rail');
    const resumeBtn = doc.getElementById('btn-pause-resume-rail');
    assert.equal(note.hidden, false, '#back-note must be visible after caught timed Back');
    assert.equal(note.parentNode?.id, 'pause-rail', '#back-note must mount inside #pause-rail on S08_PAUSED_VEILED, not float on body');
    assert.equal(resumeBtn.nextSibling?.id, 'back-note', '#back-note must sit directly after #btn-pause-resume-rail');

    // Polite announcement fires once after 400ms debounce, then virtual clock retires #back-note at 3500ms
    advanceClock(ctrl, 450);
    assert.match(doc.getElementById('sr-live-polite').textContent, /Go back again to leave/);
    advanceClock(ctrl, 3100);
    assert.equal(note.hidden, true, '#back-note must retire cleanly by 3500ms virtual clock');
    assert.equal(note.parentNode?.tagName, 'BODY', '#back-note must detach back to body on hide');

    // Resume within 200ms after a caught Back must immediately retire #back-note and clear polite speech
    ctrl.act('resume');
    ctrl.hooks.backGuard({ arm: true });
    win.history.back();
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    assert.equal(note.hidden, false);
    advanceClock(ctrl, 160);
    ctrl.act('resume');
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(note.hidden, true, 'resuming within 200ms must immediately retire #back-note');
    assert.equal(doc.getElementById('sr-live-polite').textContent, '', 'resuming must clear any queued/stale Back speech');
    advanceClock(ctrl, 500);
    assert.equal(doc.getElementById('sr-live-polite').textContent, '', 'no stale Back notice may fire after resume');

    // Re-arming the guard while #back-note is showing must also retire the stale notice
    ctrl.hooks.backGuard({ arm: true });
    win.history.back();
    assert.equal(note.hidden, false);
    ctrl.hooks.backGuard({ arm: true });
    assert.equal(note.hidden, true, 're-arming the Back guard must retire the stale Go-back-again warning');
  } finally {
    ctrl.destroy();
  }
});

test('W5-S3-06 / W5-S4-08: Study Back mounts #back-note in #trace-pill, checkpoints run, and yields immediately to Glint and live input', async () => {
  const { ctrl, doc, win } = await bootAndroidHarness();
  try {
    await ctrl.act('setForcedBoard', {
      mode: 'relaxed',
      gridSize: 4,
      durationSec: 0,
      ruleset: 'quartz',
      faces: [...FIXTURE_4X4],
      veinIndices: [0, 10],
      seed: 202,
      startActive: true,
    });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
    assert.equal(ctrl.getState().score, 19);
    ctrl.hooks.backGuard({ arm: true });

    win.history.back();
    const st = ctrl.getState();
    const note = doc.getElementById('back-note');
    const pill = doc.getElementById('trace-pill');
    assert.equal(st.screen, 'S07_ACTIVE_PLAY', 'Study stays active on first Back');
    assert.equal(st.hasResumableRun, true, 'Study Back saves a recoverable checkpoint');
    assert.equal(note.hidden, false);
    assert.equal(note.parentNode?.id, 'trace-pill', 'Study Back mounts #back-note inside reserved #trace-pill');
    assert.equal(pill.hasAttribute('data-notice'), true);

    // Glint immediately takes priority over #back-note without leaving stale notice behind
    const glint = ctrl.act('triggerGlint');
    assert.equal(glint.available, true);
    assert.equal(note.hidden, true, 'triggerGlint must immediately hide #back-note so Glint hint is readable');
    assert.equal(pill.hasAttribute('data-notice'), false);

    // Re-trigger Study Back, then verify deliberate second Back (unarmed) exits past the guard
    ctrl.hooks.backGuard({ arm: true });
    win.history.back();
    assert.equal(note.hidden, false);
    assert.equal(ctrl.hooks.backGuard().armed, false);
    const caughtBeforeExit = ctrl.hooks.backGuard().caught;
    win.history.back();
    assert.equal(win.currentUrl, 'about:blank', 'deliberate unarmed second Back must leave the page');
    assert.equal(ctrl.hooks.backGuard().caught, caughtBeforeExit, 'unarmed exit Back must not be re-caught');
  } finally {
    ctrl.destroy();
  }
});

test('W5-S3-06 / W5-S4-08: Back closes inline confirm or modal layer first without showing notice or erasing preserved chain', async () => {
  const { ctrl, doc, win } = await bootAndroidHarness();
  try {
    await ctrl.act('setForcedBoard', {
      mode: 'solo',
      gridSize: 4,
      durationSec: 180,
      ruleset: 'quartz',
      faces: [...FIXTURE_4X4],
      veinIndices: [0, 10],
      seed: 303,
      startActive: true,
    });
    // Bank QUARTZ so Quit requires confirmation, then buffer typed PINE and pause (preserving PINE)
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    assert.equal(ctrl.getState().wordCount, 1);
    for (const k of ['p', 'i', 'n', 'e']) {
      doc.dispatchEvent({ type: 'keydown', key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false });
    }
    assert.equal(ctrl.getState().activeWord, 'PINE');
    ctrl.act('pause');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');

    doc.getElementById('btn-pause-quit').click();
    assert.equal(doc.getElementById('pause-inline-confirm').hidden, false);
    ctrl.hooks.backGuard({ arm: true });

    // Back closes confirm first with NO notice and preserves buffered PINE!
    win.history.back();
    assert.equal(doc.getElementById('pause-inline-confirm').hidden, true, 'Back must dismiss pause inline confirm');
    assert.equal(doc.getElementById('back-note').hidden, true, 'no Back notice when only closing a confirm');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    assert.equal(ctrl.getState().activeWord, 'PINE', 'closing confirm via Back must NOT erase preserved PINE');

    // Open Settings modal from Pause, arm Back, press Back -> closes modal only and preserves PINE!
    ctrl.act('openSettings');
    assert.equal(doc.getElementById('sheet-settings').hidden, false);
    ctrl.hooks.backGuard({ arm: true });
    win.history.back();
    assert.equal(doc.getElementById('sheet-settings').hidden, true, 'Back must close modal sheet first');
    assert.equal(doc.getElementById('back-note').hidden, true, 'no Back notice when closing modal sheet');
    assert.equal(ctrl.getState().activeWord, 'PINE', 'closing modal via Back must NOT erase preserved PINE');

    // Resume verifies PINE survived both confirm and modal dismissals intact
    ctrl.act('resume');
    assert.equal(ctrl.getState().activeWord, 'PINE');
  } finally {
    ctrl.destroy();
  }
});

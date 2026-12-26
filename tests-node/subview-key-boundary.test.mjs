// W3-B04 (W5-P-N03 / qs-subview-key-boundary)
// Node Guard Suite:
//   1. From Assay All with QUARTZ selected at quarter 1, opening Lookup (S13_WORD_CHECK) and pressing
//      ']', '[', 'Alt+ArrowRight', 'Alt+ArrowLeft' while #btn-s13-close is focused MUST NOT turn the
//      underlying tray, mutate selection/route/ledger, play rotation audio, or announce rotation.
//      Text entry in #wc-input still works, closing via Close or Escape restores launcher & quarter 1,
//      and one subsequent exposed ']' advances cleanly to quarter 2.
//   2. From desktop Assay Summary at quarter 1 (tray visible & unveiled), opening Specimen Case
//      (S04_SPECIMEN_CASE) and pressing turn chords on #btn-s04-back MUST NOT turn the tray, emit
//      rotation cues, or announce rotation; closing restores launcher & quarter 1, and one exposed ']'
//      turns to quarter 2. Repeats under muted & reduced-motion profiles.
//   3. While the hosted hsg-scores-v1 portal dialog owns interaction (scores.isOpen() === true) on
//      desktop Assay Summary, global turn chords AND Alt+M are blocked completely until closed.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { solveBoard } from '../src/js/board.js';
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

function makeDom(clock, { width = 1280, height = 800, hostedPortal = false } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const posted = [];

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
      inert: false,
      [Symbol.for('nodejs.util.inspect.custom')]() { return `<${this.tagName.toLowerCase()}${this.id ? '#' + this.id : ''}>`; },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      dataset: {},
      disabled: false,
      value: '',
      scrollTop: 0,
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
      scrollIntoView() {},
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

  const specIds = [
    ['div', 'app'], ['div', 'sr-live-polite'], ['div', 'sr-live-assertive'], ['span', 'back-note'],
    ['section', 'screen-boot'], ['main', 'screen-title'], ['section', 'screen-workbench'],
    ['div', 'title-modes'], ['button', 'btn-high-scores'], ['a', 'link-high-scores'], ['button', 'btn-drawer-scores'],
    ['button', 'btn-share-score'], ['span', 'share-score-value'],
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
    ['header', 'assay-s11-bar'], ['button', 'btn-assay-toggle'], ['span', 'assay-s11-label'], ['span', 'assay-s11-score'],
    ['button', 'btn-assay-rotate'], ['div', 'assay-summary'], ['h2', 'assay-heading'],
    ['button', 'btn-s10-inspect'], ['button', 'btn-assay-open-case'], ['button', 'btn-assay-wordcheck'], ['button', 'btn-assay-wordcheck-mini'],
    ['div', 'assay-forensics'], ['div', 'assay-tabs'], ['button', 'ftab-finds'], ['button', 'ftab-near'], ['button', 'ftab-veins'], ['button', 'ftab-all'],
    ['ul', 'assay-word-list'], ['div', 'assay-def-card'], ['span', 'assay-def-word'], ['span', 'assay-def-badge'], ['p', 'assay-def-body'],
    ['div', 'assay-next-dig'], ['div', 'assay-replay-bar'], ['button', 'btn-assay-replay'], ['button', 'btn-assay-title'],
    ['div', 'sheet-backdrop'],
    ['section', 'sheet-wordcheck'], ['input', 'wc-input'], ['button', 'btn-s13-close'], ['div', 'wc-result'],
    ['section', 'sheet-specimens'], ['button', 'btn-s04-back'], ['span', 'btn-s04-back-label'],
    ['section', 'sheet-settings'], ['button', 'btn-s12-close'],
  ];
  for (const [tag, id] of specIds) doc.body.appendChild(createEl(tag, id));
  const canvas = makeMockCanvas(336, 336);
  canvas.id = 'sluice-canvas';
  canvas.tagName = 'CANVAS';
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 });
  byId.set('sluice-canvas', canvas);
  doc.getElementById('tray-wrap').appendChild(doc.getElementById('aria-grid-mount'));
  doc.getElementById('btn-trace-preview').appendChild(doc.getElementById('trace-pill'));
  doc.getElementById('trace-pill').appendChild(doc.getElementById('trace-text'));
  doc.getElementById('sheet-wordcheck').appendChild(doc.getElementById('wc-input'));
  doc.getElementById('sheet-wordcheck').appendChild(doc.getElementById('btn-s13-close'));
  doc.getElementById('sheet-specimens').appendChild(doc.getElementById('btn-s04-back'));
  doc.getElementById('sheet-wordcheck').setAttribute('hidden', '');
  doc.getElementById('sheet-specimens').setAttribute('hidden', '');
  doc.getElementById('sheet-settings').setAttribute('hidden', '');
  doc.getElementById('back-note').setAttribute('hidden', '');
  doc.getElementById('btn-high-scores').setAttribute('hidden', '');
  doc.getElementById('btn-share-score').setAttribute('hidden', '');
  doc.getElementById('app').setAttribute('data-screen', 'S02_TITLE_BENCH');
  doc.getElementById('sr-live-polite').setAttribute('aria-live', 'polite');
  doc.getElementById('sr-live-assertive').setAttribute('aria-live', 'assertive');

  const parentObj = hostedPortal ? { postMessage(msg, targetOrigin) { posted.push({ msg, targetOrigin }); } } : null;
  const win = {
    crypto,
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    __TEST__: true,
    location: hostedPortal
      ? { search: '?gl=0&art=0', protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/play/word-grid/' }
      : { search: '?gl=0&art=0', protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/' },
    navigator: { userAgent: 'Mozilla/5.0' },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchMessage(ev) { for (const fn of [...(winListeners.get('message') || [])]) fn(ev); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  win.parent = hostedPortal ? parentObj : win;
  return { doc, win, posted, parentObj };
}

function advanceClock(ctrl, totalMs) {
  let rem = totalMs;
  while (rem > 0) {
    const chunk = Math.min(200, rem);
    ctrl.step(chunk);
    rem -= chunk;
  }
}

async function bootAssayFixture({ width = 1280, height = 800, hostedPortal = false, reducedMotion = false, muted = false } = {}) {
  const dict = await getDict();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 10000, initialEpochMs: 1700000000000 });
  const dom = makeDom(clock, { width, height, hostedPortal });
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
  if (reducedMotion) ctrl.act('setMotion', 'reduced');
  if (hostedPortal) {
    dom.win.dispatchMessage({
      source: dom.parentObj,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
    });
    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
    const solved = solveBoard(ctrl.getState().faces, dict, { gridSize: 4 });
    const firstEntry = solved.words?.values?.().next?.().value;
    if (firstEntry?.path) ctrl.act('tracePath', { path: firstEntry.path, submit: true });
    ctrl.act('finishRound', { immediateAssay: true });
    return { ctrl, clock, ...dom };
  }
  ctrl.act('setForcedBoard', {
    mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
    faces: [...FIXTURE_4X4], veinIndices: [0, 10], seed: 42, startActive: true,
  });
  ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
  ctrl.act('finishRound', { immediateAssay: true });
  return { ctrl, clock, ...dom };
}

test('W5-P-N03 (qs-subview-key-boundary): Lookup blocks ], [, Alt+Arrows from #btn-s13-close across orientations, preserves quarter 1, emits zero hidden audio/speech, and allows one exposed turn after return', async () => {
  for (const cfg of [
    { label: 'desktop-sounded', width: 1280, height: 800, muted: false, reducedMotion: false },
    { label: 'mobile-muted-reduced', width: 390, height: 844, muted: true, reducedMotion: true },
  ]) {
    const { ctrl, doc } = await bootAssayFixture(cfg);
    try {
      // Switch to Assay Forensics (All) with QUARTZ selected and rotate to quarter 1
      ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      ctrl.act('selectAssayTab', 'all');
      ctrl.act('selectAssayWord', 'QUARTZ');
      doc.dispatchEvent({ type: 'keydown', key: ']', target: doc.getElementById('ftab-all') });
      advanceClock(ctrl, 450);
      assert.equal(ctrl.getState().rotation, 1, `${cfg.label}: precondition quarter 1`);
      const cuesBefore = ctrl.hooks.getAudioLog().length;
      doc.getElementById('sr-live-polite').textContent = '';

      // Open Lookup from Assay
      doc.getElementById('btn-assay-wordcheck').focus();
      ctrl.act('openWordCheck', { word: 'QUARTZ', returnFocusId: 'btn-assay-wordcheck' });
      assert.equal(ctrl.getState().screen, 'S13_WORD_CHECK');

      // Focus #btn-s13-close (non-editable button) and fire all supported rotation chords (unbalanced net +1 so drift shows immediately)
      const closeBtn = doc.getElementById('btn-s13-close');
      closeBtn.focus();
      doc.dispatchEvent({ type: 'keydown', target: closeBtn, key: ']' });
      assert.equal(ctrl.getState().rotation, 1, `${cfg.label}: ] behind Lookup must NOT turn tray from quarter 1`);
      for (const ev of [
        { key: '[' },
        { key: 'ArrowRight', altKey: true },
        { key: 'ArrowLeft', altKey: true },
      ]) {
        doc.dispatchEvent({ type: 'keydown', target: closeBtn, ...ev });
      }
      // Also confirm text entry into #wc-input works without triggering board keys
      const wcInput = doc.getElementById('wc-input');
      wcInput.focus();
      const typeEv = doc.dispatchEvent({ type: 'keydown', key: 'q', target: wcInput });
      assert.equal(typeEv.defaultPrevented, false, `${cfg.label}: typing in #wc-input must not be prevented`);
      advanceClock(ctrl, 500);

      assert.equal(ctrl.getState().rotation, 1, `${cfg.label}: tray quarter must stay 1 while Lookup is open`);
      assert.equal(ctrl.getState().assaySelectedWord, 'QUARTZ', `${cfg.label}: selected Assay word unchanged`);
      const newRotateCues = ctrl.hooks.getAudioLog().slice(cuesBefore).filter((c) => /rotate/i.test(c.cue));
      assert.equal(newRotateCues.length, 0, `${cfg.label}: zero hidden rotation audio cues behind Lookup`);
      assert.doesNotMatch(doc.getElementById('sr-live-polite').textContent, /rotated/i, `${cfg.label}: zero hidden rotation speech behind Lookup`);

      // Close via Escape -> restores Assay screen, launcher focus, and quarter 1
      closeBtn.focus();
      doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: closeBtn });
      assert.equal(ctrl.getState().screen, 'S11_ASSAY_BEAT3_FORENSICS', `${cfg.label}: returned to Assay Forensics`);
      assert.equal(ctrl.getState().rotation, 1, `${cfg.label}: quarter remains 1 immediately upon closing Lookup`);
      assert.equal(doc.activeElement?.id, 'btn-assay-wordcheck', `${cfg.label}: launcher focus restored`);

      // Exactly one exposed turn on Assay advances 1 -> 2
      doc.dispatchEvent({ type: 'keydown', key: ']', target: doc.activeElement });
      assert.equal(ctrl.getState().rotation, 2, `${cfg.label}: single exposed ] advances quarter 1 -> 2`);
    } finally {
      ctrl.destroy();
    }
  }
});

test('W5-P-N03 (qs-subview-key-boundary): Specimen Case from desktop Summary blocks turn chords on #btn-s04-back and restores quarter 1', async () => {
  const { ctrl, doc } = await bootAssayFixture({ width: 1280, height: 800, muted: false, reducedMotion: false });
  try {
    // Desktop S10 Summary has visible unveiled tray -> rotate to quarter 1
    assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    doc.dispatchEvent({ type: 'keydown', key: ']', target: doc.getElementById('assay-heading') });
    advanceClock(ctrl, 450);
    assert.equal(ctrl.getState().rotation, 1);
    const cuesBefore = ctrl.hooks.getAudioLog().length;
    doc.getElementById('sr-live-polite').textContent = '';

    // Open Specimen Case from Summary
    const openBtn = doc.getElementById('btn-assay-open-case');
    openBtn.focus();
    ctrl.act('openSpecimenCase', { returnFocusId: 'btn-assay-open-case' });
    assert.equal(ctrl.getState().screen, 'S04_SPECIMEN_CASE');

    const backBtn = doc.getElementById('btn-s04-back');
    backBtn.focus();
    doc.dispatchEvent({ type: 'keydown', target: backBtn, key: ']' });
    assert.equal(ctrl.getState().rotation, 1, '] behind Specimen Case must NOT turn tray from quarter 1');
    for (const ev of [
      { key: '[' },
      { key: 'ArrowRight', altKey: true },
      { key: 'ArrowLeft', altKey: true },
    ]) {
      doc.dispatchEvent({ type: 'keydown', target: backBtn, ...ev });
    }
    advanceClock(ctrl, 500);

    assert.equal(ctrl.getState().rotation, 1, 'tray quarter must stay 1 while Specimen Case is open over desktop Summary');
    const newRotateCues = ctrl.hooks.getAudioLog().slice(cuesBefore).filter((c) => /rotate/i.test(c.cue));
    assert.equal(newRotateCues.length, 0, 'zero hidden rotation audio cues behind Specimen Case');
    assert.doesNotMatch(doc.getElementById('sr-live-polite').textContent, /rotated/i, 'zero hidden rotation speech behind Specimen Case');

    // Return via Escape -> restores Summary, launcher focus, and quarter 1
    doc.dispatchEvent({ type: 'keydown', key: 'Escape', target: backBtn });
    assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    assert.equal(ctrl.getState().rotation, 1);
    assert.equal(doc.activeElement?.id, 'btn-assay-open-case');

    // Single exposed turn advances 1 -> 2
    doc.dispatchEvent({ type: 'keydown', key: ']', target: doc.activeElement });
    assert.equal(ctrl.getState().rotation, 2);
  } finally {
    ctrl.destroy();
  }
});

test('W5-P-N03 (qs-subview-key-boundary): Hosted hsg-scores-v1 dialog blocks turn chords AND Alt+M while open over desktop Summary', async () => {
  const { ctrl, doc, win, parentObj } = await bootAssayFixture({ width: 1280, height: 800, hostedPortal: true, muted: false });
  try {
    assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    doc.dispatchEvent({ type: 'keydown', key: ']', target: doc.getElementById('assay-heading') });
    advanceClock(ctrl, 450);
    assert.equal(ctrl.getState().rotation, 1);
    const mutedBefore = ctrl.getState().muted;

    // Click Share Score to hand interaction to the hosted portal dialog
    const shareBtn = doc.getElementById('btn-share-score');
    assert.equal(shareBtn.hidden, false, 'Share Score button must be visible on hosted Summary');
    shareBtn.click();

    // While hosted dialog is open, ], [, Alt+Arrows, and Alt+M MUST be ignored completely
    doc.dispatchEvent({ type: 'keydown', target: shareBtn, key: ']' });
    assert.equal(ctrl.getState().rotation, 1, 'hosted dialog must block hidden tray rotations');
    for (const ev of [
      { key: '[' },
      { key: 'ArrowRight', altKey: true },
      { key: 'm', altKey: true },
    ]) {
      doc.dispatchEvent({ type: 'keydown', target: shareBtn, ...ev });
    }
    assert.equal(ctrl.getState().rotation, 1, 'hosted dialog must block all turn chords');
    assert.equal(ctrl.getState().muted, mutedBefore, 'hosted dialog must block Alt+M while dialog owns interaction');

    // Close hosted dialog -> normal exposed turn works again
    win.dispatchMessage({
      source: parentObj,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
    });
    doc.dispatchEvent({ type: 'keydown', key: ']', target: doc.activeElement || doc.body });
    assert.equal(ctrl.getState().rotation, 2, 'single exposed ] works after hosted dialog closes');
  } finally {
    ctrl.destroy();
  }
});

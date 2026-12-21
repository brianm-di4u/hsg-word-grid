// W2-B06 (W1-S2-09) Node Verification:
// Rotated Assay inspection keeps renderer, rig, ARIA gridcell labels, and getState().assaySelectedPath
// synchronized on the same resolved R.assayPath across selection, every 90-degree rotation (0/1/2/3),
// pre-rotated Assay entry, and return from Specimen Case — while keeping exact claimed paths (ending at 5)
// pinned for claimed/contested words.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { findBestPathForWord } from '../src/js/board.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const CUBES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));

// Intake board: P(8)-I(9)-N(10)-E(5) and P(8)-I(9)-N(10)-E(11) are equal-value routes for PINE
const INTAKE_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

function makeBackend() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function makeFakeDom() {
  const byId = new Map();
  const makeNode = (tag = 'div', id = null) => {
    const attrs = new Map();
    const cls = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      id: id || '',
      children: [],
      parentNode: null,
      textContent: '',
      value: '',
      disabled: false,
      scrollTop: 0,
      scrollLeft: 0,
      scrollWidth: 100,
      clientWidth: 100,
      isConnected: true,
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
      },
      classList: {
        add(...xs) { for (const x of xs) if (x) cls.add(x); },
        remove(...xs) { for (const x of xs) cls.delete(x); },
        toggle(x, on) { if (on === undefined) { if (cls.has(x)) cls.delete(x); else cls.add(x); } else if (on) cls.add(x); else cls.delete(x); },
        contains(x) { return cls.has(x); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { node.id = String(v); byId.set(node.id, node); } if (k === 'hidden') node.hidden = true; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'hidden') node.hidden = false; },
      appendChild(c) {
        if (c.parentNode) { const i = c.parentNode.children.indexOf(c); if (i >= 0) c.parentNode.children.splice(i, 1); }
        c.parentNode = node; node.children.push(c); return c;
      },
      removeChild(c) { const i = node.children.indexOf(c); if (i >= 0) node.children.splice(i, 1); c.parentNode = null; return c; },
      replaceChildren(...xs) { node.children.length = 0; for (const c of xs) node.appendChild(c); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      click() { if (!node.disabled) node.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} }); },
      focus() { doc.activeElement = node; },
      blur() { if (doc.activeElement === node) doc.activeElement = doc.body; },
      scrollIntoView() {},
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 64, bottom: 44, width: 64, height: 44 }; },
      querySelector() { return null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            if (sel === '[data-word]' && ch.getAttribute('data-word') !== null) out.push(ch);
            if (sel === '[role="tab"]' && ch.getAttribute('role') === 'tab') out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
    };
    if (id) byId.set(id, node);
    return node;
  };
  const makeCtx = () => {
    const noop = () => {};
    const grad = { addColorStop: noop };
    return {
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
  };
  const doc = {
    documentElement: makeNode('html'),
    body: makeNode('body'),
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => {
      const n = makeNode(tag);
      if (String(tag).toLowerCase() === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
      return n;
    },
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null, children: [] }),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  doc.activeElement = doc.body;
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'sluice-canvas', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'hud-timer-box', 'hud-timer-val',
    'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'hud-hourglass-card',
    'hud-hourglass-compact', 'hud-hourglass-desktop', 'hud-hourglass-label', 'hud-hourglass-time', 'hud-hourglass-pct',
    'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'rival-pip-img', 'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-pause',
    'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-continue-game', 'continue-cta-meta', 'back-note',
    'veil-prestart', 'veil-paused', 'pause-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-daily-save', 'btn-pause-daily-finish',
    'btn-pause-restart', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label',
    'assay-s11-score', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer',
    'assay-replay-bar', 'assay-next-dig', 'assay-word-list', 'assay-tabs', 'assay-heading',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'workbench-rail', 'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'btn-s10-inspect-label', 'btn-assay-replay-label',
    'btn-copy-daily', 'ftab-veins', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'assay-nearmiss-text', 'btn-assay-nearmiss', 'assay-rival-box', 'assay-def-card', 'assay-hint-line',
    'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
    'spec-tray-tabs', 'spec-card-list', 'spec-progress-label', 'spec-vignette-img', 'spec-tray-title',
    'btn-s04-close', 'btn-s04-back',
  ];
  for (const id of ids) {
    const tag = id === 'sluice-canvas' ? 'canvas' : id.startsWith('btn-') ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (tag === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
    doc.body.appendChild(n);
  }
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { search: '?gl=0&art=0', protocol: 'http:' },
    history: { state: null, pushState(s) { this.state = s; }, back() { this.state = null; } },
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  const createCanvas = (w = 336, h = 336) => {
    const n = makeNode('canvas');
    n.width = w; n.height = h; n.getContext = () => makeCtx();
    return n;
  };
  return { doc, win, byId, createCanvas };
}

function readAriaAssaySteps(doc) {
  const cells = doc.getElementById('aria-grid-mount').querySelectorAll('[role="gridcell"]');
  const selected = [];
  for (const c of cells) {
    if (c.getAttribute('aria-selected') === 'true') {
      const idx = Number(c.getAttribute('data-logical-index'));
      const lbl = c.getAttribute('aria-label') || '';
      const m = lbl.match(/Step (\d+) of (\d+)/i);
      assert.ok(m, `selected cell ${idx} label should include Step k of N ("${lbl}")`);
      selected.push({ idx, step: Number(m[1]), total: Number(m[2]) });
    }
  }
  selected.sort((a, b) => a.step - b.step);
  return selected;
}

let dict = null;
test.before(async () => {
  dict = await loadDict(DICT_B64);
});

test('W1-S2-09 qs-assay-route-parity: unclaimed PINE syncs ARIA, renderer, and assaySelectedPath on every rotation (ending at 11 at rot 2/3) and after Case return', () => {
  // Sanity: solver prefers 5 at rot 0/1 and 11 at rot 2/3
  assert.deepEqual(findBestPathForWord(INTAKE_FACES, 'PINE', { gridSize: 4, veinIndices: [1, 10], ruleset: 'quartz', rotation: 0 }).path, [8, 9, 10, 5]);
  assert.deepEqual(findBestPathForWord(INTAKE_FACES, 'PINE', { gridSize: 4, veinIndices: [1, 10], ruleset: 'quartz', rotation: 2 }).path, [8, 9, 10, 11]);

  const env = makeFakeDom();
  const clk = createVirtualClock(0, 1734000000000);
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: clk, dict, cubesData: CUBES, specimensData: SPECS,
    storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: INTAKE_FACES, veinIndices: [1, 10], seed: 42 });
    // Claim QUARTZ only (PINE stays missed)
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'all');
    ctrl.act('selectAssayWord', 'PINE');

    // Step through all 4 rotations: 0 -> 1 -> 2 -> 3 -> 0
    for (const expectedRot of [0, 1, 2, 3, 0]) {
      const expectedPath = expectedRot === 2 || expectedRot === 3 ? [8, 9, 10, 11] : [8, 9, 10, 5];
      assert.equal(ctrl.getState().rotation, expectedRot);
      assert.deepEqual(ctrl.getState().assaySelectedPath, expectedPath, `missed PINE path at rot=${expectedRot}`);
      const steps = readAriaAssaySteps(env.doc);
      assert.deepEqual(steps.map((s) => s.idx), expectedPath, `ARIA selected logical indices match drawn route at rot=${expectedRot}`);
      assert.deepEqual(steps.map((s) => s.step), [1, 2, 3, 4]);
      assert.deepEqual(steps.map((s) => s.total), [4, 4, 4, 4]);
      if (expectedRot !== 0 || steps[3].idx === 5) {
        // Rotate once CW and settle
        ctrl.act('rotate', 1);
        ctrl.step(200); ctrl.step(200);
      }
    }

    // Rotate to half-turn (rot=2), open Specimen Case, close it, and verify rot=2 missed PINE still ends at 11 in ARIA + state
    ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200); // rot=2
    assert.equal(ctrl.getState().rotation, 2);
    assert.deepEqual(ctrl.getState().assaySelectedPath, [8, 9, 10, 11]);
    ctrl.act('openSpecimenCase', { trayId: 'geology' });
    ctrl.act('closeSheet');
    assert.equal(ctrl.getState().assaySelectedWord, 'PINE');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [8, 9, 10, 11], 'Case return preserves rot=2 missed PINE route ending at 11');
    assert.deepEqual(readAriaAssaySteps(env.doc).map((s) => s.idx), [8, 9, 10, 11], 'Case return preserves ARIA step 4 on logical 11');
  } finally {
    ctrl.destroy();
  }
});

test('W1-S2-09 qs-assay-route-parity: claimed PINE via [8,9,10,5] keeps endpoint 5 across all rotations and Specimen Case return', () => {
  const env = makeFakeDom();
  const clk = createVirtualClock(0, 1734000000000);
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: clk, dict, cubesData: CUBES, specimensData: SPECS,
    storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: INTAKE_FACES, veinIndices: [1, 10], seed: 42 });
    // Claim PINE explicitly via path ending at logical index 5
    ctrl.act('tracePath', { path: [8, 9, 10, 5], submit: true });
    // Pre-rotate to half-turn (rot=2) before finishing round
    ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200);
    ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200);
    assert.equal(ctrl.getState().rotation, 2);

    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'all');
    ctrl.act('selectAssayWord', 'PINE');

    for (let i = 0; i < 4; i++) {
      assert.deepEqual(ctrl.getState().assaySelectedPath, [8, 9, 10, 5], `claimed PINE keeps exact traced endpoint 5 at rot=${ctrl.getState().rotation}`);
      assert.deepEqual(readAriaAssaySteps(env.doc).map((s) => s.idx), [8, 9, 10, 5], `ARIA keeps step 4 on claimed logical 5 at rot=${ctrl.getState().rotation}`);
      ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200);
    }

    // Open & close Specimen Case at rot=2 -> endpoint 5 preserved
    ctrl.act('openSpecimenCase', { trayId: 'forest' });
    ctrl.act('closeSheet');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [8, 9, 10, 5], 'Case return keeps claimed endpoint 5');
    assert.deepEqual(readAriaAssaySteps(env.doc).map((s) => s.idx), [8, 9, 10, 5], 'Case return keeps ARIA step 4 on claimed logical 5');
  } finally {
    ctrl.destroy();
  }
});

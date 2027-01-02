// W2-B07 (W1-S4-05 + merged W2-S3-06, W6-S3-11, W6-S1-04, W6-S2-10, W6-S6-18) Node Verification:
// Single-source Assay cube-filtered route resolution across findWordPaths(mustInclude),
// filteredAssay, toggleCubeFilter, clearCubeFilter, renderAssayList, renderAssayDefinition,
// selectAssayWord, openAssayTarget, onRotate, Lookup return, and ARIA step speech.
// Covers: wg_filter_exact_route, qs-route-price, w2s3-route-witness, qs-s3-filter-path,
// bench-pine-e-filter, w6s2-exact-e, qs6qa-filter-route.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { findWordPaths } from '../src/js/board.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const CUBES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));

// Canonical board:
//  0:Qu  1:A*  2:R   3:T
//  4:S   5:E   6:Z   7:O
//  8:P   9:I  10:N* 11:E
// 12:C  13:L  14:A  15:S
const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
// Dense 5x5 board where "SEASES" saturates default maxPaths=128 before visiting cell 24
const DENSE_5X5 = [
  'E', 'A', 'S', 'E', 'S',
  'S', 'E', 'A', 'S', 'E',
  'E', 'S', 'E', 'A', 'S',
  'A', 'E', 'S', 'E', 'A',
  'S', 'A', 'E', 'S', 'E',
];
// 5x5 board with >150 valid words to test off-page direct summary link (> row 120)
const BIG_5X5 = 'D E A R T L N E S G J A R I N E D O R S T A L E S'.split(' ');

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
    let ownText = '';
    let nodeId = id || '';
    const node = {
      tagName: String(tag).toUpperCase(),
      get id() { return nodeId; },
      set id(v) {
        if (nodeId && byId.get(nodeId) === node) byId.delete(nodeId);
        nodeId = String(v || '');
        if (nodeId) byId.set(nodeId, node);
      },
      children: [],
      parentNode: null,
      get textContent() { return node.children.length ? node.children.map((c) => c.textContent || '').join('') : ownText; },
      set textContent(v) { ownText = String(v ?? ''); node.children = []; },
      value: '', disabled: false, scrollTop: 0, scrollLeft: 0, scrollWidth: 100, clientWidth: 100, isConnected: true,
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get className() { return Array.from(cls).join(' '); },
      set className(v) { cls.clear(); for (const c of String(v || '').split(/\s+/)) if (c) cls.add(c); },
      style: { setProperty(k, v) { styleProps.set(k, String(v)); }, getPropertyValue(k) { return styleProps.get(k) || ''; } },
      classList: {
        add(...xs) { for (const x of xs) if (x) cls.add(x); },
        remove(...xs) { for (const x of xs) cls.delete(x); },
        toggle(x, on) { if (on === undefined) { if (cls.has(x)) cls.delete(x); else cls.add(x); } else if (on) cls.add(x); else cls.delete(x); },
        contains(x) { return cls.has(x); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') node.id = String(v); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        if (c.parentNode) { const i = c.parentNode.children.indexOf(c); if (i >= 0) c.parentNode.children.splice(i, 1); }
        c.parentNode = node; node.children.push(c); return c;
      },
      removeChild(c) { const i = node.children.indexOf(c); if (i >= 0) node.children.splice(i, 1); c.parentNode = null; return c; },
      replaceChildren(...xs) { node.children.length = 0; for (const c of xs) node.appendChild(c); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      click() { if (!node.disabled) { node.focus(); node.dispatchEvent({ type: 'click', target: node, detail: 1, preventDefault() {}, stopPropagation() {} }); } },
      focus() { doc.activeElement = node; },
      blur() { if (doc.activeElement === node) doc.activeElement = doc.body; },
      scrollIntoView() {},
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 64, bottom: 44, width: 64, height: 44 }; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel === 'use' && ch.tagName === 'USE') out.push(ch);
            else if (sel === '[data-word]' && ch.getAttribute('data-word') !== null) out.push(ch);
            else if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            else if (sel === '[role="tab"]' && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel === '[data-tab]' && ch.getAttribute('data-tab') !== null) out.push(ch);
            else if (sel === '.assay-word-row' && ch.classList.contains('assay-word-row')) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
    };
    if (nodeId) byId.set(nodeId, node);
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
    activeElement: null, hidden: false, visibilityState: 'visible',
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => {
      const n = makeNode(tag);
      if (String(tag).toLowerCase() === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
      return n;
    },
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null, children: [] }),
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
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
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'btn-s10-inspect', 'btn-s10-inspect-label',
    'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all',
    'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'assay-nearmiss-text', 'btn-assay-nearmiss', 'assay-rival-box', 'assay-def-card', 'assay-hint-line',
    'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
    'tally-player-net', 'tally-rival-net', 'tally-player-gross', 'tally-rival-gross', 'beat1b-list',
    'assay-outcome-banner', 'assay-heartbreaker', 'btn-heartbreaker', 'specimen-reveal-tray',
    'wc-input', 'wc-result-word', 'wc-result-badge', 'wc-result-spec', 'wc-result-detail', 'wc-result-inflect', 'wc-result-senses', 'btn-s13-close',
  ];
  for (const id of ids) {
    const tag = id === 'sluice-canvas' ? 'canvas' : (id.startsWith('btn-') || id.startsWith('ftab-')) ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (tag === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
    if (id.startsWith('ftab-')) {
      n.setAttribute('role', 'tab');
      n.setAttribute('data-tab', id.slice(5));
      byId.get('assay-tabs')?.appendChild(n);
    } else {
      doc.body.appendChild(n);
    }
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

function readAriaSteps(doc) {
  const cells = doc.getElementById('aria-grid-mount').querySelectorAll('[role="gridcell"]');
  const out = [];
  for (const c of cells) {
    if (c.getAttribute('aria-selected') === 'true') {
      const idx = Number(c.getAttribute('data-logical-index'));
      const lbl = c.getAttribute('aria-label') || '';
      const m = lbl.match(/Step (\d+) of (\d+)/i);
      assert.ok(m, `selected cell ${idx} should announce Step k of N (got "${lbl}")`);
      out.push({ idx, step: Number(m[1]), total: Number(m[2]), lbl });
    }
  }
  out.sort((a, b) => a.step - b.step);
  return out;
}

function readRowWords(doc) {
  return doc.getElementById('assay-word-list').querySelectorAll('[data-word]').map((r) => r.getAttribute('data-word'));
}

let dict = null;
test.before(async () => {
  dict = await loadDict(DICT_B64);
});

test('W1-S4-05 board.js findWordPaths(mustInclude) finds late-cell routes even when total paths exceed maxPaths=128', () => {
  const unfilt = findWordPaths(DENSE_5X5, 'SEASES', { gridSize: 5, veinIndices: [0, 24], ruleset: 'quartz', rotation: 0 });
  assert.equal(unfilt.length, 128, 'Dense board saturates default maxPaths=128');
  assert.equal(unfilt.some((p) => p.path.includes(24)), false, 'Without mustInclude, cell 24 is truncated past maxPaths=128');

  const through24 = findWordPaths(DENSE_5X5, 'SEASES', { gridSize: 5, veinIndices: [0, 24], ruleset: 'quartz', rotation: 0, mustInclude: 24 });
  assert.ok(through24.length > 0, 'With mustInclude: 24, legal routes through cell 24 are found');
  for (const r of through24) {
    assert.ok(r.path.includes(24), `Every returned path must include cell 24 (got ${JSON.stringify(r.path)})`);
  }
  assert.equal(through24[0].veinMultiplier, 2, 'Cell 24 vein route is ranked first at 2x');
});

test('W1-S4-05 wg_filter_exact_route & qs-route-price: SEA filtered by 15 vs 4, Veins tab filtering, and Clear Filter resyncs path + ARIA + def badge', () => {
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    // 1. Unclaimed SEA on TRIAL_FACES with veins [1, 10]
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: TRIAL_FACES, veinIndices: [1, 10], seed: 42 });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'all');

    // Filter by S15 (15) -> SEA MUST resolve [15,11,14] for 1 pt (1x, no 2x)
    const f15 = ctrl.act('tapAssayCube', 15);
    assert.equal(f15.applied, true);
    const all15 = readRowWords(env.doc);
    assert.equal(f15.count, all15.length, 'tapAssayCube().count matches visible filtered All list');
    assert.equal(ctrl.getState().assayFilterCount, all15.length);
    assert.ok(env.byId.get('nk08-filter-text').textContent.includes(`(${all15.length})`), 'Filter chip text matches exact list count');

    ctrl.act('selectAssayWord', 'SEA');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [15, 11, 14], 'Unclaimed SEA filtered by 15 uses [15,11,14]');
    assert.deepEqual(readAriaSteps(env.doc).map((s) => s.idx), [15, 11, 14]);
    const seaRow15 = env.byId.get('assay-row-SEA').textContent;
    assert.ok(seaRow15.includes('(1)') && !seaRow15.includes('2×'), `SEA row under 15 shows (1) without 2× ("${seaRow15}")`);
    assert.match(env.byId.get('assay-def-badge').textContent, /\+1\b/, 'SEA def badge under 15 shows +1');

    // Clear Filter right away -> SEA MUST immediately re-resolve to [4,5,1] (+2, 2x) across path, ARIA & def badge!
    ctrl.act('clearAssayFilter');
    assert.equal(ctrl.getState().assayFilterLetter, null);
    assert.equal(ctrl.getState().assaySelectedWord, 'SEA');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [4, 5, 1], 'Clearing filter immediately re-resolves SEA to optimal [4,5,1]');
    assert.deepEqual(readAriaSteps(env.doc).map((s) => s.idx), [4, 5, 1], 'ARIA steps immediately update to [4,5,1] on filter clear');
    assert.match(env.byId.get('assay-def-badge').textContent, /\+2\b/, 'Def badge immediately updates to +2 on filter clear');

    // Re-filter by 15, then check Veins tab -> SEA via 15 (1x) MUST NOT appear in Veins tab!
    ctrl.act('tapAssayCube', 15);
    ctrl.act('selectAssayTab', 'veins');
    const veins15 = readRowWords(env.doc);
    assert.equal(veins15.includes('SEA'), false, 'SEA via 15 (1x) must NOT appear in Veins tab');
    assert.equal(ctrl.getState().assayFilterCount, veins15.length, 'Filter count updates to exact Veins tab count');

    // Filter by S4 (4) -> SEA resolves [4,5,1] for 2 pts (2x) across all 4 rotations AND appears in Veins tab
    ctrl.act('selectAssayTab', 'all');
    ctrl.act('tapAssayCube', 4);
    ctrl.act('selectAssayWord', 'SEA');
    for (let r = 0; r < 4; r++) {
      assert.deepEqual(ctrl.getState().assaySelectedPath, [4, 5, 1], `SEA under S4 stays [4,5,1] at rot=${ctrl.getState().rotation}`);
      assert.deepEqual(readAriaSteps(env.doc).map((s) => s.idx), [4, 5, 1]);
      assert.ok(env.byId.get('assay-row-SEA').textContent.includes('2×') && env.byId.get('assay-row-SEA').textContent.includes('(2)'));
      assert.match(env.byId.get('assay-def-badge').textContent, /\+2\b/);
      ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200);
    }
    ctrl.act('selectAssayTab', 'veins');
    assert.equal(readRowWords(env.doc).includes('SEA'), true, 'SEA via S4 (2x) appears in Veins tab');
    ctrl.act('clearAssayFilter');

    // 2. Claimed low-value SEA via [15,11,14] (1 pt) -> appears ONLY under 15/11/14, NEVER under 4/5, NEVER upgraded
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: TRIAL_FACES, veinIndices: [1, 10], seed: 42 });
    ctrl.act('tracePath', { path: [15, 11, 14], submit: true }); // SEA = 1
    assert.equal(ctrl.getState().score, 1);
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'all');

    ctrl.act('tapAssayCube', 4);
    assert.equal(readRowWords(env.doc).includes('SEA'), false, 'Claimed SEA [15,11,14] excluded when filtering by S4');
    ctrl.act('tapAssayCube', 15);
    assert.equal(readRowWords(env.doc).includes('SEA'), true, 'Claimed SEA [15,11,14] included when filtering by S15');
    ctrl.act('selectAssayWord', 'SEA');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [15, 11, 14]);
    assert.match(env.byId.get('assay-row-SEA').textContent, /\+1\b/);
    assert.equal(ctrl.getState().score, 1, 'Settlement stays fixed at 1');
  } finally {
    ctrl.destroy();
  }
});

test('W1-S4-05 bench-pine-e-filter, w6s2-exact-e, qs-s3-filter-path & qs6qa-filter-route: reciprocal E5/E11 PINE, Boone Rival SEA exploratory vs settled value, contested PINE & Lookup round-trip', () => {
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    // 1. Desktop-style PINE ending on E5 [8,9,10,5]
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: TRIAL_FACES, veinIndices: [1, 10], seed: 42 });
    ctrl.act('tracePath', { path: [8, 9, 10, 5], submit: true }); // PINE 9
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView');

    ctrl.act('selectAssayTab', 'finds');
    const f5Finds = ctrl.act('tapAssayCube', 5);
    const finds5Rows = readRowWords(env.doc);
    assert.equal(f5Finds.count, finds5Rows.length, 'tapAssayCube(5) on Finds returns Finds count, not All count');
    assert.equal(finds5Rows.includes('PINE'), true, 'PINE [8,9,10,5] present in Finds under E5');

    ctrl.act('selectAssayTab', 'all');
    assert.equal(readRowWords(env.doc).includes('PINE'), true, 'PINE [8,9,10,5] present in All under E5');
    ctrl.act('selectAssayWord', 'PINE');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [8, 9, 10, 5]);

    // Switch filter to E11 -> claimed PINE [8,9,10,5] MUST NOT appear!
    ctrl.act('tapAssayCube', 11);
    assert.equal(readRowWords(env.doc).includes('PINE'), false, 'PINE [8,9,10,5] excluded under E11');
    // Unclaimed SEA under E11 -> [15,11,14] for 1 pt, rotate twice, open & close Lookup -> all preserved!
    ctrl.act('selectAssayWord', 'SEA');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [15, 11, 14]);
    ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200);
    ctrl.act('rotate', 1); ctrl.step(200); ctrl.step(200);
    assert.deepEqual(ctrl.getState().assaySelectedPath, [15, 11, 14]);
    assert.deepEqual(readAriaSteps(env.doc).map((s) => s.idx), [15, 11, 14]);
    ctrl.act('openWordCheck', 'SEA');
    ctrl.act('closeSheet');
    assert.equal(ctrl.getState().assaySelectedWord, 'SEA');
    assert.equal(ctrl.getState().assayFilterLetter, 'E');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [15, 11, 14], 'Lookup return preserves filtered SEA [15,11,14]');
    assert.deepEqual(readAriaSteps(env.doc).map((s) => s.idx), [15, 11, 14], 'Lookup return preserves ARIA steps [15,11,14]');
    assert.match(env.byId.get('assay-def-badge').textContent, /\+1\b/, 'Lookup return preserves +1 value');
    assert.equal(ctrl.getState().score, 9, 'Score stays fixed at 9');

    // 2. Rival match (Boone on TRIAL_FACES seed 42): Boone claims SEA at [4,5,1] for Rival +2!
    ctrl.act('setForcedBoard', { mode: 'rival', rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: TRIAL_FACES, veinIndices: [1, 10], seed: 42 });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ 19
    ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE 9 ending on 11
    ctrl.act('finishRound', { immediateAssay: true });
    const booneSettle = { ...ctrl.getState().rivalSettlement };
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'all');

    // Filter by S15 (off Boone's rivalPath [4,5,1]) -> SEA MUST distinguish exploratory (1) from actual Rival +2!
    ctrl.act('tapAssayCube', 15);
    assert.equal(env.byId.get('assay-row-SEA')?.getAttribute('data-status'), 'rival', 'Boone claimed SEA');
    ctrl.act('selectAssayWord', 'SEA');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [15, 11, 14], 'Rival SEA filtered by S15 highlights [15,11,14]');
    const sea15Row = env.byId.get('assay-row-SEA').textContent;
    const sea15Badge = env.byId.get('assay-def-badge').textContent;
    assert.ok(!sea15Row.includes('2×'), `Exploratory 1x SEA under S15 omits 2× ("${sea15Row}")`);
    assert.ok(sea15Row.includes('(1)') && /Rival \+2\b/.test(sea15Row), `Exploratory SEA row distinguishes (1) from Rival +2 ("${sea15Row}")`);
    assert.ok(/Route \+1.*Rival \+2\b/.test(sea15Badge), `Exploratory SEA def badge distinguishes Route +1 from Rival +2 ("${sea15Badge}")`);
    // Veins tab under S15 excludes exploratory 1x SEA!
    ctrl.act('selectAssayTab', 'veins');
    assert.equal(readRowWords(env.doc).includes('SEA'), false, 'Rival SEA via S15 (1x) excluded from Veins tab');

    // Filter by S4 (on Boone's rivalPath [4,5,1]) -> uses Boone's exact [4,5,1] with 2x · Rival +2 (not exploratory!)
    ctrl.act('selectAssayTab', 'all');
    ctrl.act('tapAssayCube', 4);
    ctrl.act('selectAssayWord', 'SEA');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [4, 5, 1]);
    const sea4Row = env.byId.get('assay-row-SEA').textContent;
    const sea4Badge = env.byId.get('assay-def-badge').textContent;
    assert.ok(sea4Row.includes('2×') && /Rival \+2\b/.test(sea4Row) && !sea4Row.includes('(2)'), `On-path Rival SEA shows 2× · Rival +2 ("${sea4Row}")`);
    assert.ok(/Rival \+2\b/.test(sea4Badge) && !/Route \+/.test(sea4Badge), `On-path Rival SEA def badge shows Rival +2 ("${sea4Badge}")`);
    assert.deepEqual(ctrl.getState().rivalSettlement, booneSettle, 'Boone settlement strictly immutable');

    // 3. Contested PINE against Holloway (seed 42): Holloway claims PINE! Claim PINE on [8,9,10,11] -> contested!
    ctrl.act('setForcedBoard', { mode: 'rival', rivalId: 'holloway', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: TRIAL_FACES, veinIndices: [1, 10], seed: 42 });
    ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE ending on 11 (contested by Holloway!)
    ctrl.act('finishRound', { immediateAssay: true });
    const hSettle = { ...ctrl.getState().rivalSettlement };
    assert.equal(hSettle.playerNetScore, 0, 'Contested PINE yields 0 net');
    assert.equal(hSettle.playerGrossScore, 9, 'Contested PINE retains 9 gross');
    assert.ok(ctrl.getState().unlockedSpecimens.includes('AR-OF-01'), 'Contested PINE keeps AR-OF-01 unlocked');
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'all');

    // Contested PINE [8,9,10,11] excluded under E5, included under E11
    ctrl.act('tapAssayCube', 5);
    assert.equal(readRowWords(env.doc).includes('PINE'), false, 'Contested PINE [8,9,10,11] excluded under E5');
    ctrl.act('tapAssayCube', 11);
    assert.equal(readRowWords(env.doc).includes('PINE'), true, 'Contested PINE [8,9,10,11] included under E11');
    ctrl.act('selectAssayWord', 'PINE');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [8, 9, 10, 11]);
    assert.match(env.byId.get('assay-row-PINE').textContent, /✦ Kept.*✕ 0 \(9 gross\)/);

    // Reopen Buried Specimen QUARTZ while incompatible filter E11 is active -> clears filter and focuses QUARTZ (never PINE!)
    env.byId.get('btn-s10-inspect').click();
    assert.equal(ctrl.getState().assayFilterLetter, null, 'Buried Specimen link clears incompatible filter E11');
    assert.equal(ctrl.getState().assaySelectedWord, 'QUARTZ');
    assert.equal(env.doc.activeElement?.id, 'assay-row-QUARTZ');
    assert.deepEqual(ctrl.getState().rivalSettlement, hSettle, 'Holloway settlement strictly immutable');
  } finally {
    ctrl.destroy();
  }
});

test('W1-S4-05 w2s3-route-witness: direct summary link clears incompatible filter (including lower-value filtered twin) & Classic never implies veins', () => {
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    // Classic 5x5 round with 0 claims -> Veins tab hidden & returns [], Near-Miss link clears incompatible filter
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 5, durationSec: 180, ruleset: 'classic', faces: BIG_5X5, veinIndices: [], seed: 11 });
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView');
    ctrl.act('selectAssayTab', 'veins');
    assert.equal(readRowWords(env.doc).length, 0, 'Classic Veins tab is empty');
    ctrl.act('selectAssayTab', 'all');
    ctrl.act('tapAssayCube', 10);
    assert.equal(ctrl.getState().assayFilterLetter, 'J');
    const nmWord = env.byId.get('btn-assay-nearmiss').getAttribute('data-word');
    assert.ok(nmWord, 'Near-miss suggestion is populated');
    env.byId.get('btn-assay-nearmiss').click();
    assert.equal(ctrl.getState().assayFilterLetter, null, 'Near-miss link clears incompatible filter');
    assert.equal(ctrl.getState().assaySelectedWord, nmWord);
    assert.ok(env.byId.get(`assay-row-${nmWord}`), 'Recommended word row is visible');
    assert.equal(env.doc.activeElement?.id, `assay-row-${nmWord}`, 'Recommended word row receives focus');
    assert.equal(ctrl.getState().score, 0, 'Zero credit awarded during review');
  } finally {
    ctrl.destroy();
  }
});

test('W6-S2-02: S11 keeps NK-08 cube-filter cue visible while unfiltered, forwards Assay hover when >=44px, updates ARIA wording & documents filter in How to Play', () => {
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: TRIAL_FACES, veinIndices: [1, 10], seed: 42 });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    ctrl.act('selectAssayWord', 'QUARTZ');

    // 1. S11 filter cue visible even with a word selected when no filter is active
    const hint = env.byId.get('assay-hint-line');
    assert.equal(hint.hasAttribute('hidden'), false, 'S11 filter cue stays visible while a word is selected and unfiltered');
    assert.match(hint.textContent, /Tap any tray cube to filter words/i);

    // 2. ARIA dimmed cells carry updated wording 'filter words using this cube' and pointer cursor
    const dimCell = env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').find((c) => /dimmed/i.test(c.getAttribute('aria-label') || ''));
    assert.ok(dimCell, 'Mounted dimmed Assay ARIA cell');
    assert.match(dimCell.getAttribute('aria-label') || '', /filter words using this cube/i);
    assert.equal(dimCell.style.cursor, 'pointer');

    // 3. Mouse pointermove over a dimmed Assay cube updates renderer hoverLogicalIndex
    const gridEl = env.byId.get('aria-grid-mount').children[0];
    assert.ok(gridEl, 'Mounted ARIA grid wrapper exists');
    const rects = ctrl.renderer.projectCellRects();
    const cell15Rect = rects[15];
    assert.ok(cell15Rect, 'Projected cell 15 rect exists');
    gridEl.dispatchEvent({
      type: 'pointermove',
      pointerType: 'mouse',
      pointerId: 1,
      clientX: cell15Rect.cx,
      clientY: cell15Rect.cy,
      preventDefault() {},
    });
    assert.equal(ctrl.renderer.getRenderStats().hoverLogicalIndex, 15, 'Assay mouse hover updates renderer hoverLogicalIndex');

    // 4. Activating cube filter hides idle cue; clearing filter restores cue
    const filt = ctrl.act('tapAssayCube', 15);
    assert.equal(filt.applied, true);
    assert.equal(hint.hasAttribute('hidden'), true, 'Active cube filter hides idle cue');
    ctrl.act('clearAssayFilter');
    assert.equal(hint.hasAttribute('hidden'), false, 'Clearing cube filter restores idle cue');
    assert.match(hint.textContent, /Tap any tray cube to filter words/i);

    // 5. #rpanel-howto in src/index.html documents Assay Forensics cube filtering
    const htmlSrc = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
    assert.match(htmlSrc, /Assay Forensics, tap any tray cube to filter words/i, '#rpanel-howto documents Assay cube filter');
  } finally {
    ctrl.destroy();
  }
});


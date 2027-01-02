// W2-B06 (W1-S4-04 + merged W1-S5-09, W6-S3-09) Node Verification:
// 1. Spent Specimen aliases (PEAK->TRAIL on Classic & Quartz, BATH->BATHS) price remaining
//    opportunity without a second +5, mark Card Banked (never Buried), and feed Near/rank advice
//    exact attainable points.
// 2. Rival clear claims carry exact settled per-word points, path, vein hits, and specimen credit
//    into Assay Finds/All/Definition: Mercer seed 79 shows MOSS +9 and POOL +4 (sum === 262);
//    Vance fixed yields player 28 gross / 9 net (QUARTZ contested shows gross + ✕ 0 + Kept) vs 470
//    (sum of rival clear rows === 470); Boone fixed yields 28 vs 89 (sum === 89), both cards kept.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { generateBoard } from '../src/js/board.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const CUBES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));

const PEAK_FACES = [...'TSNIAKPEOTAIERLB'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'];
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
      style: { setProperty(k, v) { styleProps.set(k, String(v)); }, getPropertyValue(k) { return styleProps.get(k) || ''; } },
      classList: {
        add(...xs) { for (const x of xs) if (x) cls.add(x); },
        remove(...xs) { for (const x of xs) cls.delete(x); },
        toggle(x, on) { if (on === undefined) { if (cls.has(x)) cls.delete(x); else cls.add(x); } else if (on) cls.add(x); else cls.delete(x); },
        contains(x) { return cls.has(x); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') node.id = String(v); if (k === 'hidden') node.hidden = true; },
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
            if (sel === '[data-word]' && ch.getAttribute('data-word') !== null) out.push(ch);
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            if (sel === '[role="tab"]' && ch.getAttribute('role') === 'tab') out.push(ch);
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
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'btn-s10-inspect-label', 'btn-assay-replay-label',
    'btn-copy-daily', 'ftab-veins', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'assay-nearmiss-text', 'btn-assay-nearmiss', 'assay-rival-box', 'assay-def-card', 'assay-hint-line',
    'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
    'tally-player-net', 'tally-rival-net', 'tally-player-gross', 'tally-rival-gross', 'beat1b-list',
    'assay-outcome-banner', 'assay-heartbreaker', 'btn-heartbreaker', 'specimen-reveal-tray',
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

let dict = null;
test.before(async () => {
  dict = await loadDict(DICT_B64);
});

test('W1-S4-04 wg_spent_specimen & tone-spent-card: PEAK->TRAIL (Classic & Quartz) and BATH->BATHS price spent cards without +5, mark Card Banked, and never advertise as Buried', () => {
  // 1. Classic PEAK (7) -> missed TRAIL (4), matches claiming both (11)
  const env1 = makeFakeDom();
  const ctrl1 = createGameController({
    document: env1.doc, window: env1.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env1.createCanvas,
  });
  try {
    ctrl1.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces: PEAK_FACES, veinIndices: [], seed: 18 });
    ctrl1.act('tracePath', { path: [6, 7, 10, 5], submit: true }); // PEAK = 7 (AR-OF-02)
    assert.equal(ctrl1.getState().score, 7);
    ctrl1.act('finishRound', { immediateAssay: true });
    assert.equal(/TRAIL|PEAK/i.test(env1.byId.get('btn-s10-inspect-label').textContent), false, 'Spent AR-OF-02 (TRAIL/PEAK) is never advertised as buried');
    ctrl1.act('toggleAssayView');
    ctrl1.act('selectAssayTab', 'all');
    ctrl1.act('selectAssayWord', 'TRAIL');
    const trailRow = env1.byId.get('assay-row-TRAIL');
    assert.ok(trailRow, 'TRAIL row rendered in All');
    assert.match(trailRow.textContent, /\(4\)/, `Classic missed TRAIL after PEAK prices at (4), got "${trailRow.textContent}"`);
    assert.match(trailRow.textContent, /Card Banked/i, `Spent alias TRAIL marks Card Banked ("${trailRow.textContent}")`);
    assert.equal(/Buried/i.test(trailRow.textContent), false, 'Spent TRAIL is never labeled Buried');
    assert.match(env1.byId.get('assay-def-badge').textContent, /Card Banked.*\+4/i, 'Definition badge notes Card Banked +4');
  } finally {
    ctrl1.destroy();
  }

  // Replay claiming both PEAK + TRAIL -> 7 + 4 = 11
  const env1b = makeFakeDom();
  const ctrl1b = createGameController({
    document: env1b.doc, window: env1b.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env1b.createCanvas,
  });
  try {
    ctrl1b.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces: PEAK_FACES, veinIndices: [], seed: 18 });
    ctrl1b.act('tracePath', { path: [6, 7, 10, 5], submit: true });
    ctrl1b.act('tracePath', { path: [9, 13, 10, 11, 14], submit: true });
    assert.equal(ctrl1b.getState().score, 11, 'Claiming PEAK + TRAIL yields 7 + 4 = 11');
  } finally {
    ctrl1b.destroy();
  }

  // 2. Quartz multiplier variant: Vein on logical 10 (A) -> PEAK = 2*2 + 5 = 9, missed TRAIL = 4*2 = 8 (no second +5!)
  const envQ = makeFakeDom();
  const ctrlQ = createGameController({
    document: envQ.doc, window: envQ.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: envQ.createCanvas,
  });
  try {
    ctrlQ.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: PEAK_FACES, veinIndices: [0, 10], seed: 18 });
    ctrlQ.act('tracePath', { path: [6, 7, 10, 5], submit: true }); // PEAK = 9
    assert.equal(ctrlQ.getState().score, 9);
    ctrlQ.act('finishRound', { immediateAssay: true });
    ctrlQ.act('toggleAssayView');
    ctrlQ.act('selectAssayTab', 'all');
    ctrlQ.act('selectAssayWord', 'TRAIL');
    assert.match(envQ.byId.get('assay-row-TRAIL').textContent, /2× · \(8\)/, 'Quartz missed TRAIL after PEAK prices at 2x (8), not 13');
    assert.match(envQ.byId.get('assay-row-TRAIL').textContent, /Card Banked/i, 'Quartz spent TRAIL marks Card Banked');
  } finally {
    ctrlQ.destroy();
  }

  // 3. Classic BATH (7) -> missed BATHS (4) in list, Near, and rank advice
  const envB = makeFakeDom();
  const ctrlB = createGameController({
    document: envB.doc, window: envB.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: envB.createCanvas,
  });
  try {
    ctrlB.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces: BATH_FACES, veinIndices: [], seed: 12 });
    ctrlB.act('tracePath', { path: [0, 1, 2, 3], submit: true }); // BATH = 7
    ctrlB.act('finishRound', { immediateAssay: true });
    assert.equal(/BATHS|BATH\b/i.test(envB.byId.get('btn-s10-inspect-label').textContent), false, 'Spent AR-TS-01 (BATHS) is never advertised as buried');
    const nmText = envB.byId.get('assay-nearmiss-text').textContent;
    if (nmText.includes('BATHS')) assert.match(nmText, /BATHS \(\+4/, `Near-miss advice prices BATHS at +4 ("${nmText}")`);
    ctrlB.act('toggleAssayView');
    ctrlB.act('selectAssayTab', 'all');
    ctrlB.act('selectAssayWord', 'BATHS');
    assert.match(envB.byId.get('assay-row-BATHS').textContent, /\(4\)/, 'Classic missed BATHS after BATH prices at (4)');
    assert.match(envB.byId.get('assay-row-BATHS').textContent, /Card Banked/i, 'Spent BATHS marks Card Banked');
    assert.equal(ctrlB.getState().score, 7, 'Inspection mutates no score');
  } finally {
    ctrlB.destroy();
  }

  // 4. Contest the ONLY Specimen (QUARTZ) on a single-Specimen tray -> kept, never buried, shows gross + ✕ 0
  const envC = makeFakeDom();
  const ctrlC = createGameController({
    document: envC.doc, window: envC.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: envC.createCanvas,
  });
  try {
    ctrlC.act('setForcedBoard', {
      mode: 'rival', rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: ['Qu', 'A', 'R', 'T', 'X', 'E', 'Z', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X'],
      veinIndices: [1, 10], seed: 42,
    });
    ctrlC.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19, contested by Vance
    ctrlC.act('finishRound', { immediateAssay: true });
    const stC = ctrlC.getState();
    assert.deepEqual(stC.unlockedSpecimens, ['AR-GQ-01'], 'Contested sole Specimen AR-GQ-01 stays unlocked');
    assert.equal(/Buried/i.test(envC.byId.get('btn-s10-inspect-label').textContent), false, 'Summary CTA never advertises contested sole Specimen as Buried');
    assert.equal(/Buried/i.test(envC.byId.get('specimen-reveal-tray').textContent), false, 'Specimen reveal tray never advertises contested sole Specimen as Buried');
    ctrlC.act('toggleAssayView');
    ctrlC.act('selectAssayTab', 'finds');
    const qRow = envC.byId.get('assay-row-QUARTZ');
    assert.ok(qRow, 'Contested QUARTZ rendered in Finds');
    assert.match(qRow.textContent, /✦ Kept/, 'Contested sole QUARTZ shows Kept');
    assert.match(qRow.textContent, /19 gross/i, 'Contested sole QUARTZ shows 19 gross');
    assert.match(qRow.textContent, /✕ 0/, 'Contested sole QUARTZ shows ✕ 0');
  } finally {
    ctrlC.destroy();
  }
});

test('W1-S4-04 qs-s3-rival-price: Mercer seed 79 shows MOSS +9 & POOL +4 summing to 203; Vance 28/9 vs 341 & Boone 28 vs 167 reconcile exactly', () => {
  // 1. Mercer 4x4 Quartz seed 79 at 180s, player claims 0 words
  const envM = makeFakeDom();
  const ctrlM = createGameController({
    document: envM.doc, window: envM.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: envM.createCanvas,
  });
  try {
    const b79 = generateBoard(dict, CUBES, { gridSize: 4, ruleset: 'quartz', seed: 79, mode: 'rival', specimens: SPECS, requireSpecimen: false });
    ctrlM.act('setForcedBoard', {
      mode: 'rival', rivalId: 'mercer', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: b79.faces, veinIndices: b79.veinIndices, seed: 79,
    });
    ctrlM.act('finishRound', { immediateAssay: true });
    const stM = ctrlM.getState();
    assert.equal(stM.rivalSettlement.rivalGrossScore, 203);
    assert.equal(stM.rivalSettlement.rivalNetScore, 203);

    ctrlM.act('toggleAssayView');
    ctrlM.act('selectAssayTab', 'finds');
    const mossRow = envM.byId.get('assay-row-MOSS');
    const poolRow = envM.byId.get('assay-row-POOL');
    assert.ok(mossRow && poolRow, 'Mercer Finds shows both POOL and MOSS');
    assert.match(mossRow.textContent, /Rival \+9\b/, `Mercer MOSS shows Rival +9 ("${mossRow.textContent}")`);
    assert.match(poolRow.textContent, /Rival \+4\b/, `Mercer POOL shows actual settled Rival +4 ("${poolRow.textContent}")`);

    // Sum ALL Rival rows in Finds === 203
    const rivalRows = envM.byId.get('assay-word-list').children.filter((r) => r.getAttribute('data-status') === 'rival');
    assert.equal(rivalRows.length, 34, 'All 34 Mercer rival claims present in Finds');
    let sum = 0;
    for (const r of rivalRows) {
      const m = r.textContent.match(/Rival \+(\d+)/);
      assert.ok(m, `Rival row "${r.textContent}" carries Rival +N`);
      sum += Number(m[1]);
    }
    assert.equal(sum, 203, `Sum of Mercer Rival rows (${sum}) equals rivalNetScore (203)`);

    // Definition card for POOL also shows Rival +4 (not +9)
    ctrlM.act('selectAssayWord', 'POOL');
    assert.match(envM.byId.get('assay-def-badge').textContent, /Rival \+4\b/, 'POOL definition badge shows Rival +4');
  } finally {
    ctrlM.destroy();
  }

  // 2. Fixed Vance (seed 1): player QUARTZ + PINE -> 28 gross, 9 net against Vance 341, both cards kept
  const envV = makeFakeDom();
  const ctrlV = createGameController({
    document: envV.doc, window: envV.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: envV.createCanvas,
  });
  try {
    ctrlV.act('setForcedBoard', {
      mode: 'rival', rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: INTAKE_FACES, veinIndices: [1, 10], seed: 1,
    });
    ctrlV.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19 (contested with Vance)
    ctrlV.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE = 9 (clear)
    ctrlV.act('finishRound', { immediateAssay: true });
    const stV = ctrlV.getState();
    assert.equal(stV.rivalSettlement.playerGrossScore, 28);
    assert.equal(stV.rivalSettlement.playerNetScore, 9);
    assert.equal(stV.rivalSettlement.rivalNetScore, 341);
    assert.deepEqual(stV.unlockedSpecimens.sort(), ['AR-GQ-01', 'AR-OF-01'], 'Both contested QUARTZ and clear PINE cards kept');

    ctrlV.act('toggleAssayView');
    ctrlV.act('selectAssayTab', 'finds');
    const qRow = envV.byId.get('assay-row-QUARTZ');
    assert.match(qRow.textContent, /✦ Kept/, 'Contested QUARTZ displays Kept badge');
    assert.match(qRow.textContent, /19 gross/i, `Contested QUARTZ shows gross alongside cancellation ("${qRow.textContent}")`);
    assert.match(qRow.textContent, /✕ 0/, 'Contested QUARTZ shows ✕ 0 cancellation');

    const vanceRows = envV.byId.get('assay-word-list').children.filter((r) => r.getAttribute('data-status') === 'rival');
    let vSum = 0;
    for (const r of vanceRows) {
      const m = r.textContent.match(/Rival \+(\d+)/);
      assert.ok(m);
      vSum += Number(m[1]);
    }
    assert.equal(vSum, 341, `Sum of Vance clear Rival rows (${vSum}) equals rivalNetScore (341)`);
  } finally {
    ctrlV.destroy();
  }

  // 3. Fixed Boone (seed 42): player QUARTZ + PINE -> 28 vs Boone 167
  const envBo = makeFakeDom();
  const ctrlBo = createGameController({
    document: envBo.doc, window: envBo.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: envBo.createCanvas,
  });
  try {
    ctrlBo.act('setForcedBoard', {
      mode: 'rival', rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: INTAKE_FACES, veinIndices: [1, 10], seed: 42,
    });
    ctrlBo.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    ctrlBo.act('tracePath', { path: [8, 9, 10, 11], submit: true });
    ctrlBo.act('finishRound', { immediateAssay: true });
    const stBo = ctrlBo.getState();
    assert.equal(stBo.rivalSettlement.playerGrossScore, 28);
    assert.equal(stBo.rivalSettlement.playerNetScore, 28);
    assert.equal(stBo.rivalSettlement.rivalNetScore, 167);

    ctrlBo.act('toggleAssayView');
    ctrlBo.act('selectAssayTab', 'finds');
    const boRows = envBo.byId.get('assay-word-list').children.filter((r) => r.getAttribute('data-status') === 'rival');
    let bSum = 0;
    for (const r of boRows) {
      const m = r.textContent.match(/Rival \+(\d+)/);
      assert.ok(m);
      bSum += Number(m[1]);
    }
    assert.equal(bSum, 167, `Sum of Boone clear Rival rows (${bSum}) equals rivalNetScore (167)`);
  } finally {
    ctrlBo.destroy();
  }
});

test('W6-S2-03: Contested Specimen S11 definition badge orders net-zero ✕ 0 before gross and CSS allows clean wrapping without ellipsis', () => {
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock: createVirtualClock(0, 1734000000000),
    dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend(), createCanvas: env.createCanvas,
  });
  try {
    ctrl.act('setForcedBoard', {
      mode: 'rival', rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: INTAKE_FACES, veinIndices: [1, 10], seed: 1,
    });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19 (contested with Vance)
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    ctrl.act('selectAssayTab', 'finds');
    ctrl.act('selectAssayWord', 'QUARTZ');

    const badgeTxt = env.byId.get('assay-def-badge').textContent;
    assert.equal(badgeTxt, '✦ Specimen · Contested ✕ 0 (19 gross)', `Net-first contested Specimen badge ("${badgeTxt}")`);
    assert.ok(badgeTxt.indexOf('✕ 0') < badgeTxt.indexOf('19 gross'), 'Net-zero cancellation precedes gross points');

    const cssSrc = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');
    const rule = cssSrc.match(/\.assay-def-card__badge\{[^}]+\}/)?.[0] || '';
    assert.ok(rule, '.assay-def-card__badge CSS rule found');
    assert.match(rule, /white-space:\s*normal/i, '.assay-def-card__badge allows normal wrapping');
    assert.equal(/text-overflow:\s*ellipsis/i.test(rule), false, '.assay-def-card__badge does not ellipsize');
    assert.equal(/white-space:\s*nowrap/i.test(rule), false, '.assay-def-card__badge does not nowrap');
  } finally {
    ctrl.destroy();
  }
});


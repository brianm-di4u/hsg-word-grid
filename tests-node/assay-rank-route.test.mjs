// W2-B01 (W1-S3-03): Honest Near-Miss Rank Advice, Shared Review-Jump Model,
// Spent-Card Exclusion, Exact Claimed Endpoint Filtering & Empty-List Cleanup Node Suite.
// Covers: qs-honest-rank-example, wg_near_advice_matches, tone-near-selection,
// wg-s4-partial-gap, flow_review_jump, qs-style-review-route, w6s2-rank-route,
// bench-partial-rank, qs-s3-miss-gap.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { computeAssayRankThresholds } from '../src/js/scoring.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'];
const NO_SPEC_FACES = ['Z', 'X', 'V', 'J', 'K', 'W', 'B', 'F', 'Z', 'X', 'V', 'J', 'K', 'W', 'B', 'F'];

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64);
  return CACHED_DICT;
}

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

function makeMockDom() {
  const nodes = new Map();
  const docListeners = new Map();
  let activeEl = null;

  function makeNode(tag, id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    let nodeId = id, ownText = '';
    const node = {
      tagName: tag.toUpperCase(),
      get id() { return nodeId; },
      set id(v) { nodeId = String(v || ''); if (nodeId) nodes.set(nodeId, node); },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [], parentNode: null,
      get textContent() { return node.children.length ? node.children.map((c) => c.textContent || '').join('') : ownText; },
      set textContent(v) { ownText = String(v ?? ''); node.children = []; },
      value: '', disabled: false, inert: false,
      isConnected: true, scrollTop: 0, clientWidth: 360, clientHeight: 360,
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/)) if (c) classes.add(c); },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { nodeId = String(v); nodes.set(nodeId, this); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) { if (ch) { ch.parentNode = node; node.children.push(ch); } return ch; },
      removeChild(ch) { const i = node.children.indexOf(ch); if (i >= 0) { node.children.splice(i, 1); ch.parentNode = null; } return ch; },
      replaceChildren(...chs) { node.children = []; for (const ch of chs) node.appendChild(ch); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
      click() { node.focus(); node.dispatchEvent({ type: 'click', target: node, detail: 1, preventDefault() {}, stopImmediatePropagation() {} }); },
      focus() { activeEl = node; },
      blur() { if (activeEl === node) activeEl = null; },
      scrollIntoView() {},
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel === 'use' && ch.tagName === 'USE') out.push(ch);
            else if (sel.includes('[role="gridcell"]') && ch.getAttribute('role') === 'gridcell') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel.includes('[data-word]') && ch.hasAttribute('data-word')) out.push(ch);
            else if (sel.includes('[data-tab]') && ch.hasAttribute('data-tab')) out.push(ch);
            else if (sel.includes('.assay-word-row') && ch.classList.contains('assay-word-row')) out.push(ch);
            else if (sel.includes('.assay-empty-state') && ch.classList.contains('assay-empty-state')) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 48, height: 48, right: 48, bottom: 48 }),
    };
    if (id) nodes.set(id, node);
    return node;
  }

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-stage', 'tray-wrap',
    'aria-grid-mount', 'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-count', 'hud-specimen-pip', 'hud-rank-fill', 'hud-rank-delta', 'hud-deck',
    'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 's06-classic-row',
    'btn-s06-classic', 'btn-s06-latch', 'btn-s06-latch-label', 'btn-s06-back',
    'veil-paused', 'pause-rail', 'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label',
    'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label', 'btn-pause-restart',
    'btn-pause-restart-label', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'pause-save-status', 'pause-save-status-text', 'pause-inline-confirm', 'pause-confirm-text',
    'expiry-banner', 'expiry-autobank', 'workbench-rail', 'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'assay-s11-bar', 'assay-s11-label', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill',
    'assay-summary', 'assay-forensics', 'assay-replay-bar', 'assay-heading', 'assay-total-score', 'assay-rank-crest',
    'assay-mode-badge', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'assay-specimen-box', 'btn-assay-open-case',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily',
    'btn-heartbreaker', 'heartbreaker-text',
    'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line', 'assay-word-list',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'assay-next-dig', 'next-dig-text',
    'btn-next-dig', 'btn-next-dig-label', 'assay-od1-footer', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue',
    'btn-continue-game', 'continue-cta-meta', 'od1-title-banner', 'od1-title-text', 'btn-od1-chip',
    'title-specimen-peek', 'title-specimen-peek-text', 'nk06-classic-plate', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'btn-glint', 'glint-count', 'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'btn-reset-save', 's05-od1-badge', 'btn-high-scores', 'btn-drawer-scores', 'btn-share-score', 'share-score-value',
    'link-high-scores', 'confirm-relaxed', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-pct', 'hud-hourglass-compact', 'hud-hourglass-desktop',
  ]) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (id === 'btn-assay-nearmiss') {
      const svg = makeNode('svg');
      const use = makeNode('use', 'assay-nearmiss-ico');
      use.setAttribute('href', '#ico-bridge');
      svg.appendChild(use);
      n.appendChild(svg);
    }
  }
  const tabs = nodes.get('assay-tabs');
  for (const [id, tab] of [['ftab-finds', 'finds'], ['ftab-near', 'near'], ['ftab-veins', 'veins'], ['ftab-all', 'all']]) {
    const b = nodes.get(id);
    b.setAttribute('role', 'tab');
    b.setAttribute('data-tab', tab);
    tabs.appendChild(b);
  }
  return {
    documentElement: makeNode('html'),
    body: makeNode('body'),
    hidden: false,
    get activeElement() { return activeEl; },
    getElementById: (id) => nodes.get(id) || null,
    createElement: (tag) => makeNode(tag),
    createTextNode: (t) => ({ textContent: String(t) }),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };
}

function makeMockWindow(w = 1280, h = 800) {
  return {
    innerWidth: w, innerHeight: h, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', search: '?gl=0' },
    navigator: { userAgent: 'Mozilla/5.0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
  };
}

test('W1-S3-03: Partial rank example states 29 remaining, opens visible focused row across conflicting filters, reopens TONIC, filters claimed PINE by exact endpoint, and clears empty routes', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. 34-point trial fixture: QUARTZ (19), PINE via [8,9,10,11] (9), NEAR (6) -> 34 pts, 50 to Pebble (84)
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ 19
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE 9 (ends on cell 11)
  ctrl.hooks.act('tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR 6
  assert.equal(ctrl.hooks.getState().score, 34);
  ctrl.hooks.act('finishRound', { immediateAssay: true });

  const nmText = doc.getElementById('assay-nearmiss-text').textContent;
  assert.match(nmText, /50.*Pebble/i, `Near-miss names 50-pt gap to Pebble ("${nmText}")`);
  assert.match(nmText, /ARENAS/i, `Near-miss names ARENAS ("${nmText}")`);
  assert.match(nmText, /\+21.*29/i, `Partial example states +21 leaves 29 remaining ("${nmText}")`);
  assert.equal(doc.getElementById('assay-nearmiss-ico').getAttribute('href'), '#ico-bridge', 'Bridge word ARENAS keeps bridge icon in Quartz');

  // Apply an INCOMPATIBLE cube filter (cell 0 = 'Qu', not in ARENAS [1,2,5,10,14,15])
  const fQu = ctrl.hooks.act('tapAssayCube', 0);
  assert.equal(fQu.applied, true);
  assert.equal(ctrl.hooks.getState().assayFilterLetter, 'Qu');

  // Activate #btn-assay-nearmiss -> clears incompatible filter visibly, opens Near containing ARENAS, selects & focuses row
  doc.getElementById('btn-assay-nearmiss').click();
  assert.equal(ctrl.hooks.getState().assayFilterLetter, null, 'Incompatible cube filter cleared visibly on rank jump');
  assert.equal(ctrl.hooks.getState().assayTab, 'near');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'ARENAS');
  const nearRows = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row');
  const arenasRow = nearRows.find((r) => r.getAttribute('data-word') === 'ARENAS');
  assert.ok(arenasRow, 'ARENAS row is visibly rendered inside the Near list it opens');
  assert.equal(arenasRow.getAttribute('aria-current'), 'true', 'ARENAS row marked aria-current="true"');
  assert.equal(doc.activeElement, arenasRow, 'Focus lands directly on the ARENAS row');
  assert.equal(ctrl.hooks.getState().score, 34, 'Inspection adds 0 points');

  // Inspect All -> QUARTZ (exact claimed path [0,1,2,3,6]), then return to Summary and click #btn-s10-inspect (Trace Buried Specimen TONIC)
  ctrl.hooks.act('selectAssayTab', 'all');
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  assert.deepEqual(ctrl.hooks.getState().assaySelectedPath, [0, 1, 2, 3, 6]);
  ctrl.hooks.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
  doc.getElementById('btn-s10-inspect').click();
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'TONIC', '#btn-s10-inspect reopens buried specimen TONIC');
  assert.equal(doc.activeElement?.id, 'assay-row-TONIC', 'Buried specimen jump focuses TONIC row');

  // Filter PINE by each possible last cell: claimed [8,9,10,11] uses cell 11, NOT cell 5!
  ctrl.hooks.act('selectAssayTab', 'finds');
  ctrl.hooks.act('tapAssayCube', 11);
  let findsWords = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row').map((r) => r.getAttribute('data-word'));
  assert.equal(findsWords.includes('PINE'), true, 'Claimed PINE [8,9,10,11] appears when filtering by cell 11');
  ctrl.hooks.act('clearAssayFilter');
  ctrl.hooks.act('tapAssayCube', 5);
  findsWords = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row').map((r) => r.getAttribute('data-word'));
  assert.equal(findsWords.includes('PINE'), false, 'Claimed PINE [8,9,10,11] excluded when filtering by unused alternate cell 5');
  ctrl.hooks.act('clearAssayFilter');

  // Verify ledger & awards stayed strictly fixed at 34 with 2 cards
  assert.equal(ctrl.hooks.getState().score, 34);
  assert.equal(ctrl.hooks.getState().specimenCount, 2);

  // 2. Zero-find round with 0 specimens -> empty Finds list MUST clear stale route & provide reachable return
  ctrl.hooks.act('setForcedBoard', { faces: NO_SPEC_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(ctrl.hooks.getState().assayTab, 'finds');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, null, 'Empty Finds list has no unexplained selected word');
  assert.deepEqual(ctrl.hooks.getState().assaySelectedPath, [], 'Empty Finds list draws no unexplained tray path');
  assert.equal(doc.getElementById('assay-word-list').querySelectorAll('.assay-empty-state').length, 1);

  ctrl.destroy();
});

test('W1-S3-03: Sufficient single-word closer distinguishes closing the gap; Classic after BATH excludes spent +5 from BATHS; Rival keeps gross rank distinct from net', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Classic after BATH (AR-BH-01 spent!): BATHS must pay 4 (NOT 9), NOT be Buried Specimen, and Classic icon must NOT be #ico-bridge
  ctrl.hooks.act('setForcedBoard', { faces: BATH_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
  ctrl.hooks.act('typeWord', { word: 'BATH', submit: true });
  assert.equal(ctrl.hooks.getState().score, 7, 'BATH scores 2 + 5 Specimen = 7 in Classic');
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  ctrl.hooks.act('selectAssayTab', 'all');
  doc.getElementById('btn-assay-show-all')?.click?.();
  const allRows = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row');
  const bathsRow = allRows.find((r) => r.getAttribute('data-word') === 'BATHS');
  assert.ok(bathsRow, 'BATHS listed in All');
  assert.match(bathsRow.textContent, /\(4\)/, `BATHS marginal value is 4 after spent BATH card ("${bathsRow.textContent}")`);
  assert.equal(/Buried/i.test(bathsRow.textContent), false, 'Spent card alias BATHS is never labeled Buried Specimen');
  assert.notEqual(doc.getElementById('assay-nearmiss-ico').getAttribute('href'), '#ico-bridge', 'Classic near-miss never shows bridge icon');

  // 2. Sufficient one-word closer: build score within 10 pts of Pebble on BATH_FACES Classic so one missed word closes the gap
  ctrl.hooks.act('setForcedBoard', { faces: BATH_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
  // Compute Pebble threshold & claim enough words to be within 6 pts of Pebble
  const cC = ctrl.hooks.getState().cCommon;
  const pebble = computeAssayRankThresholds(cC, 4, 180, 'classic').thresholds[0].points;
  const claimable = ['BATH', 'BARE', 'BEAR', 'BATE', 'BATHS', 'EARN', 'EARS', 'ERAS', 'HARE', 'HATE', 'HEAR', 'HEAT', 'NEAR', 'NEAT', 'PARE', 'PART', 'PEAR', 'PEAT', 'RAPE', 'RATE', 'REAP', 'TAPE', 'TARE', 'TEAR', 'TRAP'];
  for (const w of claimable) {
    if (pebble - ctrl.hooks.getState().score <= 4) break;
    ctrl.hooks.act('typeWord', { word: w, submit: true });
  }
  const gap = pebble - ctrl.hooks.getState().score;
  if (gap > 0 && gap <= 6) {
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    const sufText = doc.getElementById('assay-nearmiss-text').textContent;
    assert.match(sufText, /reaches/i, `Sufficient single-word closer explicitly states it reaches the rank ("${sufText}")`);
    assert.equal(/leaves \d+ more/i.test(sufText), false, `Sufficient closer does not say remaining deficit ("${sufText}")`);
  }

  // 3. Rival mode keeps gross rank guidance distinct from net match score
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone', ruleset: 'quartz', durationSec: 180, seed: 42 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ 19
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const rivNm = doc.getElementById('assay-nearmiss-text').textContent;
  assert.match(rivNm, /gross/i, `Rival near-miss labels personal rank as gross ("${rivNm}")`);

  // 4. Fully solved tray hides near-miss chip (zero invented misses)
  const tinyFaces = ['C', 'A', 'T', 'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J'];
  ctrl.hooks.act('setForcedBoard', { faces: tinyFaces, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
  ctrl.hooks.act('typeWord', { word: 'CAT', submit: true });
  ctrl.hooks.act('typeWord', { word: 'ACT', submit: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('btn-assay-nearmiss').hasAttribute('hidden'), true, 'Fully solved tray hides near-miss chip');

  ctrl.destroy();
});

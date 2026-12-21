// W2-B05 (W2-S5-02 + merged W5-S4-13, W6-S2-07):
// Trace Buried Specimen resolves a still-unearned buried route on every visit
// across standalone UI controller & full game controller, across rotations and
// conflicting cube filters, keeps #btn-assay-toggle reversible, and excludes
// paid aliases and contested cards with honest generic labels when exhausted.
// Covers: qs-sight-buried-again, assay-destination-follows-name, w6s2-buried-after-browse.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createUiController, SCREENS } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
// Single-card paid-alias tray: only BATH and BATHS (both AR-TS-07) are Specimen words here.
const BATH_FACES = ['B', 'A', 'T', 'H', 'X', 'X', 'X', 'S', 'V', 'K', 'J', 'W', 'X', 'V', 'K', 'J'];
// Single-specimen tray: only QUARTZ (AR-GQ-01) is a Specimen word on this grid.
const SINGLE_QUARTZ_FACES = ['Qu', 'A', 'R', 'T', 'X', 'X', 'Z', 'X', 'V', 'K', 'J', 'W', 'X', 'V', 'K', 'J'];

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
    'assay-s11-bar', 'assay-s11-label', 'assay-s11-score', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill',
    'assay-summary', 'assay-forensics', 'assay-replay-bar', 'assay-heading', 'assay-total-score', 'assay-rank-crest',
    'assay-mode-badge', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'beat1b-list', 'tally-player-gross', 'tally-rival-gross',
    'tally-player-net', 'tally-rival-net', 'tally-contested-count', 'rival-outcome-seal', 'btn-beat1-skip',
    'assay-specimen-box', 'btn-assay-open-case', 'btn-s10-inspect', 'btn-s10-inspect-label',
    'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily', 'btn-heartbreaker', 'heartbreaker-text',
    'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line', 'assay-word-list',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-od1-footer',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-continue-game', 'continue-cta-meta',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'title-specimen-peek', 'title-specimen-peek-text',
    'nk06-classic-plate', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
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

test('W2-S5-02 (UI controller): #btn-s10-inspect re-targets buried TONIC in Finds after browsing QUARTZ in All while #btn-assay-toggle stays reversible', () => {
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ui = createUiController({ document: doc, window: makeMockWindow(), clock: clk });
  ui.bindDomControls();

  ui.openAssay({
    mode: 'solo', ruleset: 'quartz', score: 34, missedCount: 40,
    buriedSpecimen: { word: 'TONIC', cardId: 'AR-TS-03', habitatWhisper: 'Tonic springs' },
    forensicsTab: 'finds', selectedWord: 'TONIC',
  });
  assert.equal(doc.getElementById('btn-s10-inspect-label').textContent, 'Trace Buried Specimen ✦');

  // First Inspect opens TONIC in Finds
  doc.getElementById('btn-s10-inspect').click();
  assert.equal(ui.getScreen(), SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(ui.getAssaySnapshot().forensicsTab, 'finds');
  assert.equal(ui.getAssaySnapshot().selectedWord, 'TONIC');

  // Browse All -> QUARTZ and toggle back to Summary via reversible header
  ui.setAssayForensicsMeta({ forensicsTab: 'all', selectedWord: 'QUARTZ' });
  doc.getElementById('btn-assay-toggle').click();
  assert.equal(ui.getScreen(), SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);

  // Plain toggle back to S11 preserves All + QUARTZ
  doc.getElementById('btn-assay-toggle').click();
  assert.equal(ui.getScreen(), SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(ui.getAssaySnapshot().forensicsTab, 'all');
  assert.equal(ui.getAssaySnapshot().selectedWord, 'QUARTZ');

  // Return to Summary and use named Trace Buried Specimen button again -> MUST select TONIC in Finds!
  doc.getElementById('btn-assay-toggle').click();
  assert.equal(ui.getScreen(), SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  doc.getElementById('btn-s10-inspect').click();
  assert.equal(ui.getScreen(), SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(ui.getAssaySnapshot().forensicsTab, 'finds', 'Named buried button returns to Finds tab');
  assert.equal(ui.getAssaySnapshot().selectedWord, 'TONIC', 'Named buried button selects buried TONIC again, not QUARTZ');

  ui.destroy();
});

test('W2-S5-02 (full controller): Trace Buried Specimen survives All->QUARTZ, conflicting filter, rotation, scroll reset, paid aliases & contested cards', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. 34-point fixture with QUARTZ + PINE + NEAR claimed and TONIC buried at [3,7,10,9,12]
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  ctrl.hooks.act('tracePath', { path: [10, 5, 1, 2], submit: true });
  assert.equal(ctrl.hooks.getState().score, 34);
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('btn-s10-inspect-label').textContent, 'Trace Buried Specimen ✦');

  // Browse All -> QUARTZ, simulate deep scroll, add conflicting Qu cube filter (cell 0), rotate 90deg, toggle to Summary
  doc.getElementById('btn-s10-inspect').click();
  ctrl.hooks.act('selectAssayTab', 'all');
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  doc.getElementById('assay-word-list').scrollTop = 420;
  ctrl.hooks.act('tapAssayCube', 0);
  ctrl.hooks.act('rotate', 1);
  clk.advance(300);
  doc.getElementById('btn-assay-toggle').click();
  assert.equal(ctrl.hooks.getState().screen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);

  // Activate Trace Buried Specimen again -> clears conflicting filter, resets scroll from All, opens Finds -> TONIC [3,7,10,9,12], focuses row, updates spoken steps
  doc.getElementById('btn-s10-inspect').click();
  const stTonic = ctrl.hooks.getState();
  assert.equal(stTonic.screen, SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(stTonic.assayTab, 'finds');
  assert.equal(stTonic.assaySelectedWord, 'TONIC');
  assert.deepEqual(stTonic.assaySelectedPath, [3, 7, 10, 9, 12]);
  assert.equal(stTonic.assayFilterLetter, null, 'Conflicting cube filter cleared visibly');
  assert.equal(doc.getElementById('assay-word-list').scrollTop, 0, 'Stale scroll from All reset when switching tabs to Finds');
  assert.equal(doc.activeElement?.id, 'assay-row-TONIC', 'Focus lands directly on TONIC row');
  assert.equal(stTonic.score, 34);
  assert.equal(stTonic.specimenCount, 2);

  // Spoken ARIA labels on cells [3,7,10,9,12] match Step 1..5 of 5
  const cells = doc.getElementById('aria-grid-mount').querySelectorAll('[role="gridcell"]');
  for (let i = 0; i < 5; i++) {
    const idx = [3, 7, 10, 9, 12][i];
    const cell = cells.find((c) => Number(c.getAttribute('data-logical-index')) === idx);
    assert.ok(cell, `Gridcell for logical index ${idx} mounted`);
    assert.match(cell.getAttribute('aria-label') || '', new RegExp(`Step ${i + 1} of 5`, 'i'), `Logical cell ${idx} speaks Step ${i + 1} of 5`);
  }

  // Plain toggle preserves All + QUARTZ
  ctrl.hooks.act('selectAssayTab', 'all');
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  doc.getElementById('btn-assay-toggle').click();
  doc.getElementById('btn-assay-toggle').click();
  assert.equal(ctrl.hooks.getState().assayTab, 'all');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'QUARTZ');

  // 2. Exhausted paid alias (BATH claimed -> BATHS excluded) -> generic label, no buried prompt
  ctrl.hooks.act('setForcedBoard', { faces: BATH_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
  ctrl.hooks.act('typeWord', { word: 'BATH', submit: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('btn-s10-inspect-label').textContent.includes('Buried Specimen'), false, 'Paid alias BATHS does not trigger Buried Specimen label');
  assert.match(doc.getElementById('btn-s10-inspect-label').textContent, /Inspect Missed Words|Inspect Tray Words/i);
  assert.equal(ctrl.hooks.getState().specimenCount, 1);

  // 3. Contested Specimen card in Rival mode (only QUARTZ on tray, both player and rival claim it) -> excluded from buried prompt
  ctrl.hooks.act('setForcedBoard', { faces: SINGLE_QUARTZ_FACES, veinIndices: [1, 10], mode: 'rival', rivalId: 'mercer', ruleset: 'quartz', durationSec: 180, seed: 42 });
  ctrl.hooks.act('typeWord', { word: 'QUARTZ', submit: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  clk.advance(2400);
  assert.equal(doc.getElementById('btn-s10-inspect-label').textContent.includes('Buried Specimen'), false, 'Contested Specimen card is never offered as Buried Specimen');
  assert.equal(ctrl.hooks.getState().specimenCount, 1, 'Contested card counted once without duplicate award');

  ctrl.destroy();
});

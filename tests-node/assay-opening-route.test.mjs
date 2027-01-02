// W2-B05 (W2-S5-03 + merged W2-S1-12, W2-S2-11, W2-S4-13, W5-S3-05, W6-S4-08):
// Opening Assay route always owns a visible rendered row in a compatible tab (even on
// zero-claim 5x5 rolls without buried specimens or selections beyond row 120), empty Finds
// clears any lit route & exposes an honest applicable action (never suggesting Veins in
// Classic), tab switches and cube filters reconcile selection/path/ARIA speech cleanly,
// and short-layout Lookup names the active word without altering the ledger.
// Covers: qs-sight-zero-find, qs_hierarchy_review_link, quartz-concept-route-caption,
// wg-s4-owned-route, w5s3-review-viewport, quartz-visual-linked-row.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController, filterFindsAssayEntries } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

// 379 valid 4+L words, 0 Specimens
const NO_SPEC_5X5 = 'D E A R T L N E S G J A R I N E D O R S T A L E S'.split(' ');
// 333 valid 4+L words with buried CORE
const CORE_5X5 = 'C O R E T L A N E S D I M P W F G H K V Z X B J Y'.split(' ');
const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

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
      isConnected: true, scrollTop: 0, clientWidth: 320, clientHeight: 568,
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
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'assay-specimen-box', 'btn-assay-open-case',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily',
    'btn-heartbreaker', 'heartbreaker-text',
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
    makeNode(tag, id);
  }
  const tabs = nodes.get('assay-tabs');
  for (const [id, tab] of [['ftab-finds', 'finds'], ['ftab-near', 'near'], ['ftab-veins', 'veins'], ['ftab-all', 'all']]) {
    const b = nodes.get(id); b.setAttribute('role', 'tab'); b.setAttribute('data-tab', tab); tabs.appendChild(b);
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

function makeMockWindow(w = 320, h = 568) {
  return {
    innerWidth: w, innerHeight: h, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', search: '?gl=0' },
    navigator: { userAgent: 'Mozilla/5.0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
  };
}

test('W2-S5-03: Zero-claim 5x5 without buried specimen opens compatible non-empty tab with matching visible row; intentional empty Finds clears route & Classic omits Veins', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(320, 568), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Zero-claim 5x5 Classic without any buried Specimen -> MUST open Near (or All), NOT empty Finds, with visible selected row & named mini Lookup
  ctrl.hooks.act('setForcedBoard', { faces: NO_SPEC_5X5, gridSize: 5, veinIndices: [1, 12], mode: 'solo', ruleset: 'classic', durationSec: 180 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const st0 = ctrl.hooks.getState();
  assert.equal(st0.score, 0);
  assert.ok(st0.assayTab === 'near' || st0.assayTab === 'all', `Zero-claim non-specimen board opens compatible tab (got ${st0.assayTab})`);
  assert.ok(st0.assaySelectedWord, 'Opening route has an explicit selected word');
  assert.ok(st0.assaySelectedPath.length >= 4, 'Opening route illuminates valid path');
  const openRow = doc.getElementById(`assay-row-${st0.assaySelectedWord}`);
  assert.ok(openRow, `Selected opening word ${st0.assaySelectedWord} has a matching rendered row in ${st0.assayTab}`);
  assert.equal(openRow.getAttribute('aria-current'), 'true');
  assert.equal(doc.getElementById('btn-assay-wordcheck-mini').getAttribute('aria-label'), `Lookup ${st0.assaySelectedWord}`);
  assert.equal(doc.getElementById('btn-assay-wordcheck-mini').getAttribute('title'), `Lookup ${st0.assaySelectedWord}`);
  assert.equal(doc.getElementById('assay-s11-score').textContent, '0');

  // 2. Intentionally choosing empty Finds clears route & ARIA steps and offers Classic-legal Check Near (never Veins!)
  ctrl.hooks.act('selectAssayTab', 'finds');
  const stEmpty = ctrl.hooks.getState();
  assert.equal(stEmpty.assaySelectedWord, null, 'Empty Finds clears selected word');
  assert.deepEqual(stEmpty.assaySelectedPath, [], 'Empty Finds clears tray path');
  const stepCells = doc.getElementById('aria-grid-mount').querySelectorAll('[role="gridcell"]').filter((c) => /Step \d+ of/.test(c.getAttribute('aria-label') || ''));
  assert.equal(stepCells.length, 0, 'Empty Finds clears spoken ARIA steps');
  const emp = doc.getElementById('assay-word-list').querySelector('.assay-empty-state');
  assert.ok(emp, 'Empty Finds renders honest empty state');
  assert.equal(/Veins/i.test(emp.textContent), false, `Classic empty Finds never mentions Veins ("${emp.textContent}")`);
  const empBtn = emp.children[0];
  assert.equal(empBtn.tagName, 'BUTTON', 'Empty action button appears first');

  // 3. Activating empty action switches to Near and immediately binds a visible named row + route
  empBtn.click();
  const stAfter = ctrl.hooks.getState();
  assert.equal(stAfter.assayTab, 'near');
  assert.ok(stAfter.assaySelectedWord, 'Switching from empty Finds to Near selects a named visible word');
  assert.ok(doc.getElementById(`assay-row-${stAfter.assaySelectedWord}`), 'Selected Near row is visibly rendered');
  assert.equal(stAfter.score, 0, 'Review adds 0 points');

  // 4. Zero-claim 5x5 with buried CORE -> opens Finds with buried CORE visible & labeled
  ctrl.hooks.act('setForcedBoard', { faces: CORE_5X5, gridSize: 5, veinIndices: [1, 12], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const stCore = ctrl.hooks.getState();
  assert.equal(stCore.assayTab, 'finds', 'Buried Specimen roll opens Finds');
  assert.ok(doc.getElementById(`assay-row-${stCore.assaySelectedWord}`), 'Buried specimen row is visible in Finds');
  const coreRow = doc.getElementById('assay-row-CORE');
  assert.ok(coreRow && /Buried · Claim Live/i.test(coreRow.textContent), 'CORE row clearly marked Buried · Claim Live');
  assert.equal(stCore.score, 0);

  ctrl.destroy();
});

test('W2-S5-03: Tab switch and cube filter reconcile lit route to a visible matching row; off-page >120 selection expands page cleanly', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(1280, 800), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. 34-pt TRIAL_FACES: select QUARTZ in Finds, then switch to Near (QUARTZ is NOT in Near!) -> MUST reconcile to a visible Near row
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  ctrl.hooks.act('tracePath', { path: [10, 5, 1, 2], submit: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'QUARTZ');

  ctrl.hooks.act('selectAssayTab', 'near');
  const afterNear = ctrl.hooks.getState();
  assert.notEqual(afterNear.assaySelectedWord, 'QUARTZ', 'Switching to Near does not leave non-member QUARTZ lit');
  const nearRow = doc.getElementById(`assay-row-${afterNear.assaySelectedWord}`);
  assert.ok(nearRow && nearRow.getAttribute('aria-current') === 'true', 'Lit route after tab switch owns a visible row in Near');

  // 2. Apply cube filter that excludes current word while leaving matches -> reconciles to visible filtered row whose path uses that cube
  ctrl.hooks.act('selectAssayTab', 'all');
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  // Cell 12 is 'C' — not in QUARTZ [0,1,2,3,6], so filtering by cell 12 must reconcile away from QUARTZ to a word using cell 12
  const filt = ctrl.hooks.act('tapAssayCube', 12);
  assert.equal(filt.applied, true);
  const afterFilt = ctrl.hooks.getState();
  assert.ok(afterFilt.assaySelectedWord && afterFilt.assaySelectedWord !== 'QUARTZ', 'Filter excluding QUARTZ reconciles to a matching word');
  assert.ok(afterFilt.assaySelectedPath.includes(12), 'Reconciled path passes through filtered cube 12');
  assert.ok(doc.getElementById(`assay-row-${afterFilt.assaySelectedWord}`), 'Reconciled filtered word has visible row');
  ctrl.hooks.act('clearAssayFilter');

  // 3. Off-page selection beyond row 120 on 379-word 5x5 board auto-expands list so row is rendered
  ctrl.hooks.act('setForcedBoard', { faces: NO_SPEC_5X5, gridSize: 5, veinIndices: [1, 12], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  ctrl.hooks.act('selectAssayTab', 'all');
  doc.getElementById('btn-assay-show-all')?.click?.();
  const allRows = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row');
  assert.ok(allRows.length > 150, `Expected >150 words on NO_SPEC_5X5 (got ${allRows.length})`);
  const lateWord = allRows[140].getAttribute('data-word');
  // Collapse pagination by switching tab, then select lateWord directly via selectAssayWord and renderAssayList
  ctrl.hooks.act('selectAssayTab', 'near');
  ctrl.hooks.act('selectAssayTab', 'all');
  assert.equal(doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row').length, 120, 'All starts paginated at 120');
  ctrl.hooks.act('selectAssayWord', lateWord);
  const lateRow = doc.getElementById(`assay-row-${lateWord}`);
  assert.ok(lateRow && lateRow.getAttribute('aria-current') === 'true', `Selecting off-page row #140 (${lateWord}) reveals and marks its row visible`);
  assert.equal(ctrl.hooks.getState().score, 0, 'Zero points added during review');

  ctrl.destroy();
});

test('W6-S2-01 (CD-WF6-28): Desktop S10 keeps tray un-traced and non-dimmed while preserving S11 preselection; S10<->S11 toggles and jump CTAs cascade routes immediately', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(1280, 800), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Claim QUARTZ + PINE + NEAR, leaving TONIC buried at [3,7,10,9,12]
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  ctrl.hooks.act('tracePath', { path: [10, 5, 1, 2], submit: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });

  // 1. Desktop S10 entry: visually un-traced & non-dimmed (no premature unnamed Buried Specimen trace!)
  const stS10 = ctrl.hooks.getState();
  const rsS10 = ctrl.renderer.getRenderStats();
  assert.equal(stS10.screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(stS10.assaySelectedWord, 'TONIC', 'Preselected S11 word preserved in model');
  assert.deepEqual(stS10.assaySelectedPath, [], 'CD-WF6-28: S10 keeps assaySelectedPath empty');
  assert.deepEqual(rsS10.assayPath, [], 'CD-WF6-28: S10 renderer assayPath is empty');
  assert.equal(rsS10.isAssay, false, 'CD-WF6-28: S10 tray is non-dimmed');
  const s10Steps = doc.getElementById('aria-grid-mount').querySelectorAll('[role="gridcell"]').filter((c) => /Step \d+ of/.test(c.getAttribute('aria-label') || ''));
  assert.equal(s10Steps.length, 0, 'S10 ARIA grid leaks 0 Buried Specimen step labels');

  // 2. Plain toggle S10 -> S11 (onAssayViewToggle) restores selected-word cascade immediately
  doc.getElementById('btn-assay-toggle').click();
  const stS11Toggle = ctrl.hooks.getState();
  const rsS11Toggle = ctrl.renderer.getRenderStats();
  assert.equal(stS11Toggle.screen, 'S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(stS11Toggle.assaySelectedWord, 'TONIC');
  assert.deepEqual(stS11Toggle.assaySelectedPath, [3, 7, 10, 9, 12], 'onAssayViewToggle restores TONIC route immediately');
  assert.deepEqual(rsS11Toggle.assayPath, [3, 7, 10, 9, 12], 'Renderer assayPath illuminated on S11 toggle');
  assert.equal(rsS11Toggle.isAssay, true, 'S11 enters Assay dim/lit visual mode');

  // 3. Toggle S11 -> S10 clears tray trace & dimming again, then #btn-s10-inspect cascades TONIC cleanly
  doc.getElementById('btn-assay-toggle').click();
  assert.equal(ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.deepEqual(ctrl.renderer.getRenderStats().assayPath, [], 'Returning to S10 clears renderer assayPath');
  assert.equal(ctrl.renderer.getRenderStats().isAssay, false, 'Returning to S10 restores non-dimmed tray');

  doc.getElementById('btn-s10-inspect').click();
  assert.equal(ctrl.hooks.getState().screen, 'S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'TONIC');
  assert.deepEqual(ctrl.renderer.getRenderStats().assayPath, [3, 7, 10, 9, 12], '#btn-s10-inspect cascades TONIC on S11');
  assert.equal(ctrl.renderer.getRenderStats().isAssay, true);

  // 4. Return to S10 and activate #btn-assay-nearmiss -> cascades Near-Miss word immediately on S11
  doc.getElementById('btn-assay-toggle').click();
  assert.deepEqual(ctrl.renderer.getRenderStats().assayPath, []);
  doc.getElementById('btn-assay-nearmiss').click();
  assert.equal(ctrl.hooks.getState().screen, 'S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(ctrl.hooks.getState().assayTab, 'near');
  assert.ok(ctrl.renderer.getRenderStats().assayPath.length >= 3, '#btn-assay-nearmiss cascades target path on S11');
  assert.equal(ctrl.renderer.getRenderStats().isAssay, true);

  ctrl.destroy();
});

test('W6-S2-02 (W7-B04): filterFindsAssayEntries and Rival S11 Finds group player claimed, contested & unearned Specimens ahead of rival-only words', async () => {
  // 1. Pure unit test on filterFindsAssayEntries ordering & grouping
  const synth = [
    { word: 'RIVALTOP', length: 8, grossPoints: 36, rivalPoints: 28, status: 'rival', unearnedSpecimen: false },
    { word: 'RIVALMID', length: 6, grossPoints: 24, rivalPoints: 24, status: 'rival', unearnedSpecimen: false },
    { word: 'MISSEDHI', length: 7, grossPoints: 30, rivalPoints: null, status: 'missed', unearnedSpecimen: false },
    { word: 'CONTEND', length: 7, grossPoints: 19, rivalPoints: null, status: 'contested', unearnedSpecimen: false },
    { word: 'BURIEDRIV', length: 6, grossPoints: 14, rivalPoints: 14, status: 'rival', unearnedSpecimen: true },
    { word: 'BURIEDMISS', length: 5, grossPoints: 12, rivalPoints: null, status: 'missed', unearnedSpecimen: true },
    { word: 'PLAYERLOW', length: 3, grossPoints: 2, rivalPoints: null, status: 'claimed', unearnedSpecimen: false },
    { word: 'RIVALHIGHER', length: 7, grossPoints: 20, rivalPoints: 32, status: 'rival', unearnedSpecimen: false },
  ];
  const ordered = filterFindsAssayEntries(synth);
  assert.deepEqual(
    ordered.map((e) => e.word),
    ['CONTEND', 'BURIEDRIV', 'BURIEDMISS', 'PLAYERLOW', 'RIVALHIGHER', 'RIVALTOP', 'RIVALMID'],
    'Player claimed, contested, and unearned Specimens sort by grossPoints desc ahead of rival-only words sorted by rivalPoints/grossPoints desc (plain missed excluded)',
  );

  // 2. End-to-end Rival match (Tier 3 Vance, seed 1) with contested QUARTZ, claimed PINE + ARE, unearned TONIC, and >=15 higher-scoring rival-only words
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(1280, 800), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  try {
    ctrl.hooks.act('setForcedBoard', {
      faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance',
      ruleset: 'quartz', durationSec: 180, seed: 1,
    });
    ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (19, contested with Vance)
    ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });  // PINE (9, claimed clear)
    ctrl.hooks.act('tracePath', { path: [1, 2, 5], submit: true });       // ARE (low-score 3L claimed clear)
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    ctrl.hooks.act('toggleAssayView');
    ctrl.hooks.act('selectAssayTab', 'finds');

    const rows = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row');
    const rowData = rows.map((r) => ({
      word: r.getAttribute('data-word'),
      status: r.getAttribute('data-status'),
      buried: r.classList.contains('assay-word-row--specimen-buried'),
      text: r.textContent,
    }));

    const isPlayerGroup = (r) => r.status === 'claimed' || r.status === 'contested' || r.buried;
    const firstRivalOnlyIdx = rowData.findIndex((r) => !isPlayerGroup(r));
    const rivalOnlyRows = rowData.filter((r) => !isPlayerGroup(r));
    const playerRows = rowData.filter(isPlayerGroup);

    assert.ok(firstRivalOnlyIdx >= 4, `Expected >=4 player/buried rows ahead of rival-only words (firstRivalOnlyIdx=${firstRivalOnlyIdx})`);
    assert.ok(rivalOnlyRows.length >= 15, `Expected >=15 rival-only words listed below (got ${rivalOnlyRows.length})`);
    for (let i = 0; i < firstRivalOnlyIdx; i++) {
      assert.equal(isPlayerGroup(rowData[i]), true, `Row ${i} (${rowData[i].word}) belongs to player/buried section`);
    }
    for (let i = firstRivalOnlyIdx; i < rowData.length; i++) {
      assert.equal(rowData[i].status, 'rival', `Row ${i} (${rowData[i].word}) below divider is rival-only`);
      assert.equal(rowData[i].buried, false, `Row ${i} (${rowData[i].word}) below divider is not an unearned buried Specimen`);
    }

    const playerWords = playerRows.map((r) => r.word);
    assert.ok(playerWords.includes('QUARTZ'), 'Contested QUARTZ appears in top player section');
    assert.ok(playerWords.includes('PINE'), 'Claimed PINE appears in top player section');
    assert.ok(playerWords.includes('ARE'), 'Low-scoring claimed ARE still appears ahead of higher-scoring rival-only words');
    assert.ok(playerWords.includes('TONIC'), 'Unearned buried Specimen TONIC appears in top player section');

    // Verify rival-only rows remain sorted descending by Rival +N
    const rivalPts = rivalOnlyRows.map((r) => Number(r.text.match(/Rival \+(\d+)/)?.[1] ?? -1));
    for (let i = 1; i < rivalPts.length; i++) {
      assert.ok(rivalPts[i - 1] >= rivalPts[i], `Rival-only rows sorted descending by rivalPoints (${rivalPts[i - 1]} >= ${rivalPts[i]})`);
    }
  } finally {
    ctrl.destroy();
  }
});



// W4-B05 (W5-P-N04): Returning to Assay Summary or Forensics from Specimen Case or Word Lookup
// preserves and re-evaluates the single suggested Next Dig continuation without re-settling,
// generating a new hosted score runId, mutating saves/scores, or replaying reveals, and hosts
// optional Next Dig advice inside scrollable #assay-summary on compact layouts.
// Covers: qs-next-after-reference.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { getLocalDateString } from '../src/js/storage.js';
import { computeViewportLayout, createUiController, SCREENS } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

// QUARTZ (specimen, 19 pts on vein [1,10]) + PINE (specimen) + TONIC
const TRIAL_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];
const RICH_FACES = [
  'S', 'T', 'A', 'R',
  'E', 'N', 'O', 'P',
  'L', 'I', 'D', 'S',
  'C', 'A', 'R', 'E',
];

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
    snapshot() { return JSON.stringify(Array.from(map.entries())); },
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
    let nodeId = id;
    let ownText = '';
    const node = {
      tagName: tag.toUpperCase(),
      get id() { return nodeId; },
      set id(v) { nodeId = String(v || ''); if (nodeId) nodes.set(nodeId, node); },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [],
      parentNode: null,
      get textContent() { return node.children.length ? node.children.map((c) => c.textContent || '').join('') : ownText; },
      set textContent(v) { ownText = String(v ?? ''); node.children = []; },
      value: '',
      disabled: false,
      inert: false,
      isConnected: true,
      scrollTop: 0,
      clientWidth: 320,
      clientHeight: 568,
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
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentNode && ch.parentNode.removeChild) ch.parentNode.removeChild(ch);
        ch.parentNode = node;
        node.children.push(ch);
        return ch;
      },
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentNode && ch.parentNode.removeChild) ch.parentNode.removeChild(ch);
        ch.parentNode = node;
        const idx = ref ? node.children.indexOf(ref) : -1;
        if (idx >= 0) node.children.splice(idx, 0, ch);
        else node.children.push(ch);
        return ch;
      },
      removeChild(ch) {
        const i = node.children.indexOf(ch);
        if (i >= 0) { node.children.splice(i, 1); ch.parentNode = null; }
        return ch;
      },
      replaceChildren(...chs) {
        for (const c of node.children) c.parentNode = null;
        node.children = [];
        for (const ch of chs) node.appendChild(ch);
      },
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
            if (sel === '#assay-next-dig' && ch.id === 'assay-next-dig') out.push(ch);
            else if (sel === '#btn-next-dig' && ch.id === 'btn-next-dig') out.push(ch);
            else if (sel === 'use' && ch.tagName === 'USE') out.push(ch);
            else if (sel.includes('[role="gridcell"]') && ch.getAttribute('role') === 'gridcell') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel.includes('[data-word]') && ch.hasAttribute('data-word')) out.push(ch);
            else if (sel.includes('[data-tab]') && ch.hasAttribute('data-tab')) out.push(ch);
            else if (sel.includes('.assay-word-row') && ch.classList.contains('assay-word-row')) out.push(ch);
            else if (sel.includes('.assay-empty-state') && ch.classList.contains('assay-empty-state')) out.push(ch);
            else if (sel.includes('.specimen-unlock-card') && ch.classList.contains('specimen-unlock-card')) out.push(ch);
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
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'rival-showdown-name', 'rival-outcome-seal',
    'btn-beat1-skip', 'tally-player-gross', 'tally-player-net', 'tally-contested-count', 'tally-rival-lbl',
    'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'assay-specimen-box', 'btn-assay-open-case',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily',
    'btn-heartbreaker', 'heartbreaker-text',
    'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line', 'assay-word-list',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-od1-footer',
    'title-modes', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-continue-game', 'continue-cta-meta',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'title-specimen-peek', 'title-specimen-peek-text',
    'nk06-classic-plate', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'btn-s04-back', 'btn-s04-back-label', 's04-telemetry', 'specimen-case-body',
    'wc-form', 'wc-input', 'wc-result', 'btn-s13-close',
    'btn-reset-save', 's05-od1-badge', 'btn-high-scores', 'btn-drawer-scores', 'btn-share-score', 'share-score-value',
    'link-high-scores', 'confirm-relaxed', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-pct', 'hud-hourglass-compact', 'hud-hourglass-desktop',
  ]) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : 'div';
    makeNode(tag, id);
  }

  // Wire Assay DOM tree accurately matching src/index.html so parentNode / insertBefore assertions work
  const rail = nodes.get('workbench-rail');
  const summary = nodes.get('assay-summary');
  const forensics = nodes.get('assay-forensics');
  const nextDig = nodes.get('assay-next-dig');
  const replay = nodes.get('assay-replay-bar');
  const od1Footer = nodes.get('assay-od1-footer');
  const btnNextDig = nodes.get('btn-next-dig');
  nextDig.appendChild(nodes.get('next-dig-text'));
  btnNextDig.appendChild(nodes.get('btn-next-dig-label'));
  nextDig.appendChild(btnNextDig);
  summary.appendChild(nodes.get('assay-heading'));
  summary.appendChild(nodes.get('assay-specimen-box'));
  summary.appendChild(nodes.get('btn-assay-open-case'));
  summary.appendChild(od1Footer);
  forensics.appendChild(nodes.get('assay-tabs'));
  forensics.appendChild(nodes.get('assay-word-list'));
  rail.appendChild(nodes.get('assay-s11-bar'));
  rail.appendChild(summary);
  rail.appendChild(forensics);
  rail.appendChild(nextDig);
  rail.appendChild(replay);
  const body = makeNode('body');
  body.appendChild(rail);
  const tabs = nodes.get('assay-tabs');
  for (const [id, tab] of [['ftab-finds', 'finds'], ['ftab-near', 'near'], ['ftab-veins', 'veins'], ['ftab-all', 'all']]) {
    const b = nodes.get(id);
    b.setAttribute('role', 'tab');
    b.setAttribute('data-tab', tab);
    tabs.appendChild(b);
  }

  return {
    documentElement: makeNode('html'),
    body,
    hidden: false,
    get activeElement() { return activeEl; },
    getElementById: (id) => nodes.get(id) || null,
    createElement: (tag) => makeNode(tag),
    createTextNode: (t) => ({ textContent: String(t) }),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };
}

function makeHostedWindow(vw = 1280, dvh = 800) {
  const listeners = new Map();
  const posted = [];
  let uuidSeq = 1;
  const parent = {
    postMessage(msg) { posted.push(msg); },
  };
  const win = {
    innerWidth: vw,
    innerHeight: dvh,
    devicePixelRatio: 1,
    location: { protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/g/word-grid/', search: '' },
    parent,
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(uuidSeq++).padStart(12, '0')}` },
    navigator: { userAgent: 'node-test' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
    posted,
    sendHostMessage(data) {
      win.dispatchEvent({ type: 'message', data, source: parent, origin: win.location.origin });
    },
  };
  return win;
}

test('W5-P-N04: ui.setScreen preserves stored Next Dig across sheet transitions and hosts inside #assay-summary on compact layouts', () => {
  const doc = makeMockDom();
  const win = makeHostedWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const ui = createUiController({ document: doc, window: win, clock: clk });

  ui.setScreen(SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  ui.renderNextDig({ text: 'Try today’s shared 4×4 Daily Dig — 1 official shot.', label: 'Daily Dig' });
  const card = doc.getElementById('assay-next-dig');
  assert.equal(card.hasAttribute('hidden'), false, 'Next Dig visible on S10');
  assert.equal(card.parentNode, doc.getElementById('workbench-rail'), 'Desktop docks Next Dig in workbench rail');

  // Sheet transition hides while open, return to S10 restores it via setScreen alone
  ui.setScreen(SCREENS.S04_SPECIMEN_CASE);
  assert.equal(card.hasAttribute('hidden'), true, 'Sheet hides Next Dig while Case is open');
  ui.setScreen(SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(card.hasAttribute('hidden'), false, 'Returning to S10 restores Next Dig');
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Daily Dig');

  // Compact layout (320x568): hosted in #assay-summary, visible on S10, hidden on S11
  ui.applyViewportLayout({ vw: 320, dvh: 568, uiScale: 1 });
  assert.equal(ui.getLayout().compactAssayNextInSummary, true);
  assert.equal(card.parentNode, doc.getElementById('assay-summary'), '320x568 moves Next Dig into scrollable #assay-summary');
  assert.equal(card.hasAttribute('hidden'), false, '320x568 keeps Next Dig visible on S10 Summary');
  ui.setScreen(SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(card.hasAttribute('hidden'), true, '320x568 hides Next Dig on S11 Forensics so first row stays unobstructed');

  // 360x560 @ 100% keeps docked placement for graybox parity; @ 115% moves to Summary
  assert.equal(computeViewportLayout({ vw: 360, dvh: 560, uiScale: 1 }).compactAssayNextInSummary, false);
  assert.equal(computeViewportLayout({ vw: 360, dvh: 560, uiScale: 1.15 }).compactAssayNextInSummary, true);
  assert.equal(computeViewportLayout({ vw: 568, dvh: 320, uiScale: 1 }).compactAssayNextInSummary, true);
  assert.equal(computeViewportLayout({ vw: 390, dvh: 844, uiScale: 1 }).compactAssayNextInSummary, false);

  // Leaving Assay clears stored model
  ui.setScreen(SCREENS.S02_TITLE_BENCH);
  assert.equal(card.hasAttribute('hidden'), true);
  ui.setScreen(SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(card.hasAttribute('hidden'), true, 'Leaving Assay clears stale Next Dig model');
  ui.destroy();
});

import { solveBoard } from '../src/js/board.js';

test('W5-P-N04 (qs-next-after-reference): Solo + Rival returns from Case & Lookup preserve Next Dig, re-evaluate changed Daily status, and never re-settle or mint a new score runId', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const win = makeHostedWindow(1280, 800);
  const storageBackend = makeMemoryStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Activate hosted scores channel so we can inspect result runId & zero auto-submissions
  win.sendHostMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' });

  // 1. Finish real non-synthetic Solo 4x4 -> Daily Dig suggestion visible
  ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  const stLive = ctrl.getState();
  const solvedSolo = solveBoard(stLive.faces, dict, { gridSize: 4, veinIndices: stLive.veinIndices, ruleset: 'quartz' });
  const soloPick = Array.from(solvedSolo.words.values()).filter((e) => e.length >= 4).sort((a, b) => b.points - a.points)[0];
  assert.ok(soloPick, 'Real Solo board has a 4+ letter word');
  ctrl.act('tracePath', { path: soloPick.bestPath, submit: true });
  ctrl.act('finishRound', { immediateAssay: true });
  ctrl.step(400);

  const stBefore = ctrl.getState();
  assert.equal(stBefore.screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.ok(stBefore.score > 0, `Solo score is positive (${stBefore.score})`);
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Daily Dig visible immediately on Solo Summary');
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Daily Dig');
  assert.equal(doc.querySelectorAll('#btn-next-dig').length, 1, 'Exactly one Next Dig action button');

  // Verify zero automatic score submission; manually share once to capture the runId
  assert.equal(win.posted.filter((m) => m.type === 'share').length, 0, 'No automatic score submission on finish');
  doc.getElementById('btn-share-score').click();
  const share1 = win.posted.filter((m) => m.type === 'share').at(-1);
  assert.ok(share1 && share1.runId, 'Initial hosted share exposes a runId');
  assert.equal(share1.value, stBefore.score);
  win.sendHostMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' });

  const saveBefore = storageBackend.snapshot();
  const selectedBefore = ctrl.getState().assaySelectedWord;

  // Open & close Specimen Case from S10 -> Next Dig stays visible, identical runId/save/score/selection/focus
  doc.getElementById('btn-assay-open-case').removeAttribute('hidden');
  doc.getElementById('btn-assay-open-case').focus();
  ctrl.act('openSpecimenCase', { returnFocusId: 'btn-assay-open-case' });
  assert.equal(ctrl.getState().screen, 'S04_SPECIMEN_CASE');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), true);
  ctrl.act('closeSheet');

  assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Returning from Specimen Case restores Next Dig on Summary');
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Daily Dig');
  assert.equal(ctrl.getState().score, stBefore.score);
  assert.equal(ctrl.getState().assaySelectedWord, selectedBefore);
  assert.equal(doc.activeElement?.id, 'btn-assay-open-case', 'Focus restored to Case opener');
  assert.equal(storageBackend.snapshot(), saveBefore, 'Case return writes nothing to storage');
  assert.equal(win.posted.filter((m) => m.type === 'share').length, 1, 'Case return triggers no automatic share');

  // Open & close Word Lookup from S11 -> Next Dig stays visible on S11 (desktop) & S10
  ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
  ctrl.act('selectAssayWord', soloPick.word);
  ctrl.act('openWordCheck', { word: soloPick.word, returnFocusId: 'btn-assay-wordcheck' });
  assert.equal(ctrl.getState().screen, 'S13_WORD_CHECK');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), true);
  ctrl.act('closeSheet');

  assert.equal(ctrl.getState().screen, 'S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(ctrl.getState().assaySelectedWord, soloPick.word);
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Returning from Lookup restores Next Dig on desktop S11');
  assert.equal(doc.activeElement?.id, 'btn-assay-wordcheck', 'Focus restored to Lookup opener');
  ctrl.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Next Dig visible back on S10 Summary');

  // Share again -> MUST reuse identical runId (no new result ID generated!)
  doc.getElementById('btn-share-score').click();
  const share2 = win.posted.filter((m) => m.type === 'share').at(-1);
  assert.equal(share2.runId, share1.runId, 'Returning from Case/Lookup must not generate a new result runId');
  win.sendHostMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' });

  // 2. Changed Daily status while in Specimen Case -> updates truthfully on return!
  const todayStr = getLocalDateString(clk.epochNow());
  ctrl.act('openSpecimenCase', { returnFocusId: 'btn-assay-open-case' });
  const rawSave = JSON.parse(storageBackend.getItem(ctrl.storage.key));
  rawSave.daily_official[todayStr] = { date: todayStr, ruleset: 'quartz', score: 42, rank: 'seam', words: 5, completedAt: clk.epochNow() };
  storageBackend.setItem(ctrl.storage.key, JSON.stringify(rawSave));
  ctrl.act('closeSheet');

  assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Updated Next Dig stays visible after Daily eligibility change');
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Try 5×5', 'Completed Daily truthfully updates suggestion to Try 5x5');
  assert.equal(doc.querySelectorAll('#btn-next-dig').length, 1, 'Still exactly one Next Dig action');

  // Midnight rollover while in Lookup -> Daily becomes eligible again!
  ctrl.act('openWordCheck', { word: soloPick.word, returnFocusId: 'btn-assay-wordcheck-mini' });
  clk.freeze(clk.now(), clk.epochNow() + 24 * 60 * 60 * 1000);
  ctrl.act('closeSheet');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false);
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Daily Dig', 'New local calendar date truthfully restores Daily Dig suggestion');

  // In-progress Daily checkpoint written while in Case -> updates truthfully to Resume Daily
  const tomorrowStr = getLocalDateString(clk.epochNow());
  ctrl.act('openSpecimenCase', { returnFocusId: 'btn-assay-open-case' });
  const rawSave2 = JSON.parse(storageBackend.getItem(ctrl.storage.key));
  rawSave2.dailyInProgress = {
    startDate: tomorrowStr,
    ruleset: 'quartz',
    boardSeed: 12345,
    foundWords: [],
    claimedPaths: [],
    remainingMs: 120000,
    paused: true,
    updatedAtEpoch: clk.epochNow(),
  };
  storageBackend.setItem(ctrl.storage.key, JSON.stringify(rawSave2));
  ctrl.act('closeSheet');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false);
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Resume Daily', 'In-progress Daily checkpoint updates suggestion to Resume Daily');

  // Clear in-progress checkpoint back to fresh Daily Dig and activate it
  ctrl.act('openWordCheck', { word: soloPick.word, returnFocusId: 'btn-assay-wordcheck-mini' });
  const rawSave3 = JSON.parse(storageBackend.getItem(ctrl.storage.key));
  rawSave3.dailyInProgress = null;
  storageBackend.setItem(ctrl.storage.key, JSON.stringify(rawSave3));
  ctrl.act('closeSheet');
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Daily Dig');

  // Using the updated Daily Dig suggestion opens S06 Daily pre-start lid for the new date
  doc.getElementById('btn-next-dig').click();
  assert.equal(ctrl.getState().screen, 'S06_PRE_START_VEILED');
  assert.equal(ctrl.getState().mode, 'daily');
  assert.equal(ctrl.getState().dailyDate, tomorrowStr);

  // 3. Real non-synthetic Rival win -> Next Rival suggestion survives Case & Lookup without re-settlement or new runId
  ctrl.act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  const stRivalLive = ctrl.getState();
  const solvedRival = solveBoard(stRivalLive.faces, dict, { gridSize: 4, veinIndices: stRivalLive.veinIndices, ruleset: 'quartz' });
  const topRivalWords = Array.from(solvedRival.words.values()).sort((a, b) => b.points - a.points).slice(0, 45);
  for (const e of topRivalWords) ctrl.act('tracePath', { path: e.bestPath, submit: true });
  ctrl.act('finishRound', { immediateAssay: true });
  for (let i = 0; i < 14; i++) ctrl.step(200);
  const rivalSt = ctrl.getState();
  assert.equal(rivalSt.rivalSettlement?.outcome, 'win', 'Real Rival fixture produces a clean win against Boone');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false);
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Next Rival');
  assert.match(doc.getElementById('next-dig-text').textContent, /Nora Holloway/);

  const rivalSaveBefore = storageBackend.snapshot();
  const rivalShareBeforeCount = win.posted.filter((m) => m.type === 'share').length;
  doc.getElementById('btn-share-score').click();
  const rivalShare1 = win.posted.filter((m) => m.type === 'share').at(-1);
  assert.ok(rivalShare1 && rivalShare1.runId, 'Rival win hosted share exposes a runId');
  assert.equal(rivalShare1.board, 'rival');
  assert.equal(rivalShare1.value, rivalSt.rivalSettlement.playerNetScore);
  win.sendHostMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' });

  // Visit Case & Lookup in turn on compact 320x568 layout
  win.innerWidth = 320;
  win.innerHeight = 568;
  ctrl.ui.applyViewportLayout({ vw: 320, dvh: 568, uiScale: 1 });
  assert.equal(doc.getElementById('assay-next-dig').parentNode, doc.getElementById('assay-summary'), 'Compact 320x568 hosts Next Rival inside scrollable #assay-summary');
  ctrl.act('openSpecimenCase', { returnFocusId: 'assay-heading' });
  ctrl.act('closeSheet');
  ctrl.act('openWordCheck', { word: topRivalWords[0].word, returnFocusId: 'btn-assay-wordcheck-mini' });
  ctrl.act('closeSheet');

  assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Next Rival stays visible on compact Summary after Case & Lookup');
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Next Rival');
  assert.equal(storageBackend.snapshot(), rivalSaveBefore, 'Rival Case/Lookup returns do not rewrite save');
  assert.equal(win.posted.filter((m) => m.type === 'share').length, rivalShareBeforeCount + 1, 'No automatic Rival share on return');
  doc.getElementById('btn-share-score').click();
  const rivalShare2 = win.posted.filter((m) => m.type === 'share').at(-1);
  assert.equal(rivalShare2.runId, rivalShare1.runId, 'Rival return keeps identical score runId');
  win.sendHostMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' });

  // Compact S11 hides Next Dig inside #assay-summary so inspection is never crowded
  ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), true, 'Compact 320x568 hides Next Dig during S11 inspection');
  ctrl.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Returning to S10 Summary shows Next Rival again');

  // Activate Next Rival -> launches directly into S07 against Holloway
  doc.getElementById('btn-next-dig').click();
  assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
  assert.equal(ctrl.getState().mode, 'rival');
  assert.equal(ctrl.getState().rivalId, 'holloway');

  ctrl.destroy();
});

test('W6-S2-02: Next Dig funnel surfaces undefeated AI Rivals and Relaxed Study for 4x4 players instead of trapping in Try 5x5', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const win = makeHostedWindow(1280, 800);
  const storageBackend = makeMemoryStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  try {
    // 1. Complete today's Daily Dig + one 5x5 Solo round, with 0 AI Rival wins
    ctrl.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.step(400);

    ctrl.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', skipVeil: true });
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.step(400);

    // 2. Finish a 4x4 Solo round -> MUST recommend Tier 1 Caleb Boone (NOT repeat Try 5x5)
    ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
    ctrl.act('finishRound', { immediateAssay: true });
    ctrl.step(400);

    assert.equal(doc.getElementById('assay-next-dig').hasAttribute('hidden'), false, 'Next Dig card visible on 4x4 Solo Assay');
    assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Try Rivals', '4x4 Solo after prior 5x5 recommends Try Rivals instead of Try 5x5');
    assert.match(doc.getElementById('next-dig-text').textContent, /Boone/i, 'Next Dig text recommends Tier 1 Caleb Boone');

    // Clicking #btn-next-dig launches Boone directly into S07_ACTIVE_PLAY
    doc.getElementById('btn-next-dig').click();
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'Clicking Try Rivals launches directly into S07_ACTIVE_PLAY');
    assert.equal(ctrl.getState().mode, 'rival');
    assert.equal(ctrl.getState().rivalId, 'boone');

    // 3. Losing to Boone on 4x4 does NOT loop back to Try 5x5 or self-recommend Boone -> surfaces Relaxed Study
    ctrl.act('finishRound', { immediateAssay: true });
    for (let i = 0; i < 12; i++) ctrl.step(250);
    assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Relaxed Tray', 'After 4x4 Boone loss with prior 5x5, Next Dig recommends Relaxed Tray');

    // 4. 4x4-only player (never tried 5x5) playing repeated 4x4 rounds breaks out of Try 5x5 into Rivals & Relaxed
    const doc2 = makeMockDom();
    const win2 = makeHostedWindow(1280, 800);
    const store2 = makeMemoryStorage();
    const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
    const ctrl2 = createGameController({
      document: doc2, window: win2, clock: clk2,
      dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
      storageBackend: store2, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    });
    try {
      ctrl2.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
      ctrl2.act('finishRound', { immediateAssay: true });
      ctrl2.step(400);
      assert.equal(doc2.getElementById('btn-next-dig-label').textContent, 'Try 5×5', 'Initial 4x4 Daily completion introduces Try 5x5');

      // 2nd & 3rd 4x4 Solo rounds without touching 5x5 -> breaks out to Try Rivals
      ctrl2.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      ctrl2.act('finishRound', { immediateAssay: true });
      ctrl2.step(400);
      ctrl2.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      ctrl2.act('finishRound', { immediateAssay: true });
      ctrl2.step(400);
      assert.equal(doc2.getElementById('btn-next-dig-label').textContent, 'Try Rivals', 'Repeated 4x4-only play breaks out of Try 5x5 loop into Try Rivals');
    } finally {
      ctrl2.destroy();
    }
  } finally {
    ctrl.destroy();
  }
});


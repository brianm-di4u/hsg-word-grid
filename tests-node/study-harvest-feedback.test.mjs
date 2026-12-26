// W3-B02 (W4-S4-04: qs_adsr_harvest_only) Node Regression Suite:
// Verifies Relaxed Study never emits timed assay_rank_up on internal timed point thresholds
// (QUARTZ..PINES 80->88 at 5% Harvest), survives Save & Reload without replaying prior milestones,
// fires relaxed_milestone once on crossing real visible Harvest milestones (25%) and Study completion (100%),
// keeps Timed Solo visible rank promotions intact, and never exposes Study sharing.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createGameController } from '../src/js/main.js';
import { loadDict } from '../src/js/dict.js';
import { createBoardFromFaces } from '../src/js/board.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const COMPACT_STUDY_4X4 = [
  'Qu', 'A', 'R', 'T',
  'X',  'X', 'Z', 'X',
  'X',  'X', 'X', 'X',
  'X',  'X', 'X', 'X',
];

const STUDY_WORDS = ['QUARTZ', 'PINE', 'NEAR', 'ARENAS', 'TONIC', 'TONE', 'ZONES', 'PINES'];

let cachedDict = null;
async function getDict() {
  if (!cachedDict) cachedDict = await loadDict(DICT_B64);
  return cachedDict;
}

function makeFakeDom() {
  const byId = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    body: null,
    head: null,
    _listeners: new Map(),
    addEventListener(t, fn) { if (!this._listeners.has(t)) this._listeners.set(t, new Set()); this._listeners.get(t).add(fn); },
    removeEventListener(t, fn) { this._listeners.get(t)?.delete(fn); },
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return makeNode(tag); },
    querySelectorAll() { return []; },
  };
  function makeNode(tag, id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const node = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id,
      parentNode: null,
      children,
      isConnected: true,
      textContent: '',
      value: '',
      disabled: false,
      scrollTop: 0,
      clientWidth: 420,
      clientHeight: 420,
      offsetWidth: 320,
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add(...cs) { for (const c of cs) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { node.id = String(v); byId.set(node.id, node); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) { ch.parentNode = node; children.push(ch); return ch; },
      removeChild(ch) { const i = children.indexOf(ch); if (i >= 0) children.splice(i, 1); ch.parentNode = null; return ch; },
      replaceChildren(...ns) { children.length = 0; for (const n of ns) node.appendChild(n); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      click() { for (const fn of [...(listeners.get('click') || [])]) fn({ type: 'click', target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} }); },
      focus() { doc.activeElement = node; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 48, right: 320, bottom: 48 }; },
    };
    if (id) byId.set(id, node);
    return node;
  }
  doc.documentElement = makeNode('html');
  doc.body = makeNode('body');
  doc.head = makeNode('head');
  doc.makeNode = makeNode;
  return doc;
}

function makeMockCanvas() {
  const ctx = {
    save() {}, restore() {}, scale() {}, translate() {}, rotate() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {}, clip() {},
    fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clearRect() {},
    fillText() {}, drawImage() {}, setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    measureText(s) { return { width: String(s || '').length * 8 }; },
    setTransform() {},
  };
  return {
    width: 420, height: 420, style: {},
    getContext() { return ctx; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 420, height: 420, right: 420, bottom: 420 }; },
    addEventListener() {}, removeEventListener() {},
  };
}

function makeMemoryStorage(map = new Map()) {
  return {
    _map: map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

function makeWorkbenchDoc() {
  const doc = makeFakeDom();
  const ids = [
    'app', 'screen-title', 'screen-workbench', 'tray-wrap', 'sluice-canvas', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'title-modes', 'btn-high-scores', 'btn-drawer-scores', 'link-high-scores', 'btn-share-score', 'share-score-value',
    'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue',
    'btn-continue-game', 'continue-cta-meta', 'btn-more-modes', 'title-specimen-peek', 'title-specimen-peek-text',
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'btn-trace-preview',
    'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-hourglass-card', 'hud-hourglass-compact',
    'hud-hourglass-desktop', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'btn-rival-pip', 'rival-pip-img', 'rival-pip-monogram', 'rival-pip-count',
    'btn-glint', 'glint-count', 'nk06-classic-plate', 'desktop-ledger-list', 'desktop-ledger-count',
    'confirm-relaxed', 'workbench-rail', 'veil-prestart', 'veil-paused', 'pause-rail', 'expiry-banner',
    'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest',
    'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss',
    'assay-nearmiss-text', 'assay-rival-box', 'rival-showdown-img', 'rival-showdown-monogram',
    'rival-showdown-name', 'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list', 'btn-heartbreaker',
    'heartbreaker-text', 'assay-specimen-box', 'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily',
    'btn-assay-open-case', 'assay-od1-footer', 'assay-od1-pill', 'assay-forensics', 'assay-s11-bar',
    'assay-s11-label', 'assay-s11-score', 'btn-assay-toggle', 'nk08-filter-text', 'btn-nk08-clear',
    'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-word-list', 'assay-def-card',
    'assay-def-word', 'assay-def-badge', 'assay-def-body', 'assay-next-dig', 'next-dig-text', 'btn-next-dig',
    'btn-next-dig-label', 'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 'btn-s06-latch', 'btn-s06-latch-label',
    's06-classic-row', 'btn-s06-classic', 'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish', 'btn-pause-restart',
    'btn-pause-restart-label', 'btn-pause-quit', 'pause-save-status', 'pause-save-status-text',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'btn-rotate-ccw', 'btn-rotate-cw', 'btn-pause', 'btn-mute',
  ];
  for (const id of ids) {
    const tag = id.startsWith('btn-') ? 'button' : id.endsWith('-img') ? 'img' : 'div';
    doc.body.appendChild(doc.makeNode(tag, id));
  }
  doc.getElementById('btn-share-score').setAttribute('hidden', '');
  doc.getElementById('btn-high-scores').setAttribute('hidden', '');
  doc.getElementById('btn-drawer-scores').setAttribute('hidden', '');
  doc.getElementById('link-high-scores').setAttribute('hidden', '');
  return doc;
}

function makeMockWin() {
  const listeners = new Map();
  const posted = [];
  const parent = { postMessage(msg, targetOrigin) { posted.push({ msg, targetOrigin }); } };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, crypto,
    navigator: { userAgent: 'Mozilla/5.0' },
    location: { protocol: 'https:', host: 'www.hsargames.com', origin: 'https://www.hsargames.com', pathname: '/play/word-grid/', search: '' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    dispatchMessage(ev) { for (const fn of [...(listeners.get('message') || [])]) fn(ev); },
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    parent,
    _posted: posted,
  };
  return win;
}

function bootController(dict, storageBackend, initialNowMs = 0) {
  const doc = makeWorkbenchDoc();
  const win = makeMockWin();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs, initialEpochMs: 1797163200000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  win.dispatchMessage({
    source: win.parent, origin: win.location.origin,
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
  });
  return { ctrl, doc, win, clk, $: (id) => doc.getElementById(id) };
}

test('W4-S4-04 / qs_adsr_harvest_only: Study 80->88 at 5% Harvest suppresses assay_rank_up; save/reload keeps milestones quiet; 25% & 100% completion signal once; Timed Solo still promotes', async () => {
  const dict = await getDict();
  const sharedStorage = makeMemoryStorage();

  // ── 1. Relaxed Study on fixed Qu A R T / S E Z O / P I N E / C L A S, seed 42, veins 1 & 10 ──
  const h1 = bootController(dict, sharedStorage, 0);
  try {
    h1.ctrl.hooks.act('setForcedBoard', {
      faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42,
    });
    h1.ctrl.hooks.clearAudioLog();

    for (let i = 0; i < STUDY_WORDS.length - 1; i++) {
      h1.ctrl.hooks.act('typeWord', { word: STUDY_WORDS[i], submit: true });
      h1.clk.advance(300);
    }
    const beforePines = h1.ctrl.hooks.getState();
    assert.equal(beforePines.score, 80, 'score after ZONES is 80');
    assert.equal(beforePines.harvestPct, 5, 'Harvest after ZONES is 5%');
    assert.equal(h1.$('hud-rank-delta').textContent, '5% Harvest');

    const logBeforePines = h1.ctrl.hooks.getAudioLog().length;
    h1.ctrl.hooks.act('typeWord', { word: 'PINES', submit: true });
    h1.clk.advance(300);

    const afterPines = h1.ctrl.hooks.getState();
    assert.equal(afterPines.score, 88, 'score after PINES is 88');
    assert.equal(afterPines.harvestPct, 5, 'Harvest remains 5% at 80->88');
    assert.equal(h1.$('hud-rank-delta').textContent, '5% Harvest');
    assert.equal(h1.$('hud-rank-delta').classList.contains('is-promoted'), false, 'Study never flashes timed rank promotion');

    const pinesCues = h1.ctrl.hooks.getAudioLog().slice(logBeforePines);
    assert.ok(pinesCues.some((e) => e.cue === 'claim_vein_2x'), 'PINES plays ordinary claim_vein_2x');
    assert.equal(
      pinesCues.filter((e) => e.cue === 'assay_rank_up').length,
      0,
      'Study MUST NOT fire assay_rank_up on internal timed Pebble threshold (80->88 at 5% Harvest)',
    );
    assert.equal(
      h1.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'assay_rank_up' || e.cue === 'midway_milestone').length,
      0,
      'zero timed rank-up or midway cues across all 8 Study submissions',
    );

    // Pause & Save Study at 8 words / 88 pts / 5% Harvest
    h1.ctrl.hooks.act('pause');
    assert.equal(h1.ctrl.storage.getActiveRun()?.mode, 'relaxed');
    assert.equal(h1.ctrl.storage.getActiveRun()?.foundWords.length, 8);
  } finally {
    h1.ctrl.destroy();
  }

  // ── 2. Reload into a brand-new controller, continue Study, cross real 25% Harvest milestone ONCE, then reload again! ──
  const h2 = bootController(dict, sharedStorage, 5000);
  try {
    h2.ctrl.hooks.clearAudioLog();
    h2.ctrl.hooks.act('continueGame');
    const resumed = h2.ctrl.hooks.getState();
    assert.equal(resumed.mode, 'relaxed');
    assert.equal(resumed.score, 88, 'reloaded Study preserves score 88');
    assert.equal(resumed.wordCount, 8, 'reloaded Study preserves 8 words');
    assert.equal(resumed.harvestPct, 5, 'reloaded Study preserves 5% Harvest');
    assert.equal(
      h2.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'assay_rank_up' || e.cue === 'relaxed_milestone').length,
      0,
      'reloading Study at 5% emits zero spurious rank-up or milestone cues',
    );

    // Find remaining common words on the fixture until crossing 25% Harvest
    const solvedBoard = createBoardFromFaces(FIXTURE_4X4, dict, {
      gridSize: 4, ruleset: 'quartz', veinIndices: [1, 10], seed: 42, specimens: SPECIMENS_JSON,
    });
    const foundSoFar = new Set(STUDY_WORDS);
    const commonCandidates = [...solvedBoard.solved.words.values()]
      .filter((e) => e.isCommon && !foundSoFar.has(e.word));
    let milestoneAt = null;
    for (const entry of commonCandidates) {
      h2.ctrl.hooks.act('tracePath', { path: entry.bestPath, submit: true });
      h2.clk.advance(300);
      if (h2.ctrl.hooks.getState().harvestPct >= 25) {
        milestoneAt = entry.word;
        break;
      }
    }
    assert.ok(milestoneAt, 'crossed visible 25% Harvest milestone on resumed Study tray');
    const logAfter25 = h2.ctrl.hooks.getAudioLog();
    assert.equal(
      logAfter25.filter((e) => e.cue === 'assay_rank_up').length,
      0,
      'zero timed assay_rank_up cues across entire Study session up to 25% Harvest',
    );
    assert.equal(
      logAfter25.filter((e) => e.cue === 'relaxed_milestone').length,
      1,
      'crossing visible 25% Harvest milestone fires relaxed_milestone strictly once',
    );

    // Save at >= 25% Harvest so we can verify reload NEVER replays 25% relaxed_milestone
    h2.ctrl.hooks.act('pause');
  } finally {
    h2.ctrl.destroy();
  }

  // Reload after crossing 25%: must NOT replay relaxed_milestone!
  const h3 = bootController(dict, sharedStorage, 15000);
  try {
    h3.ctrl.hooks.clearAudioLog();
    h3.ctrl.hooks.act('continueGame');
    assert.ok(h3.ctrl.hooks.getState().harvestPct >= 25, 'reloaded Study preserves >=25% Harvest');
    assert.equal(
      h3.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'relaxed_milestone' || e.cue === 'assay_rank_up').length,
      0,
      'reloading a Study tray already past 25% MUST NOT replay relaxed_milestone',
    );

    // Finish Study -> zero Share Score exposure or public postMessage
    h3.ctrl.hooks.act('finishRound', { immediateAssay: true });
    assert.equal(h3.$('btn-share-score').hidden, true, 'Study Assay hides Share Score');
    assert.equal(h3.win._posted.filter((p) => p.msg.type === 'share').length, 0, 'Study never shares publicly');
  } finally {
    h3.ctrl.destroy();
  }

  // ── 3. Study completion (100% Harvest) signals relaxed_milestone ONCE and never assay_rank_up ──
  const h4 = bootController(dict, makeMemoryStorage(), 20000);
  try {
    h4.ctrl.hooks.act('setForcedBoard', {
      faces: COMPACT_STUDY_4X4, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42,
    });
    const compactSolved = createBoardFromFaces(COMPACT_STUDY_4X4, dict, {
      gridSize: 4, ruleset: 'quartz', veinIndices: [1, 10], seed: 42, specimens: SPECIMENS_JSON,
    });
    const commonWords = [...compactSolved.solved.words.values()].filter((e) => e.isCommon);
    assert.ok(commonWords.length >= 2, `compact Study board has ${commonWords.length} common words`);
    h4.ctrl.hooks.clearAudioLog();

    for (let i = 0; i < commonWords.length; i++) {
      const before = h4.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'relaxed_milestone').length;
      h4.ctrl.hooks.act('tracePath', { path: commonWords[i].bestPath, submit: true });
      h4.clk.advance(300);
      if (i === commonWords.length - 1) {
        const after = h4.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'relaxed_milestone');
        assert.equal(h4.ctrl.hooks.getState().harvestPct, 100, 'all common words reaches 100% Harvest');
        assert.ok(
          after.length > before && after.at(-1).meta?.isComplete === true,
          'reaching 100% Study completion signals relaxed_milestone with isComplete:true once',
        );
      }
    }
    // Submitting another non-common word or stepping HUD does not re-fire 100% completion
    const countAt100 = h4.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'relaxed_milestone').length;
    h4.ctrl.hooks.step(200);
    assert.equal(
      h4.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'relaxed_milestone').length,
      countAt100,
      'Study completion milestone fires strictly once',
    );
    assert.equal(
      h4.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'assay_rank_up').length,
      0,
      'compact Study completion emits zero timed assay_rank_up cues',
    );
  } finally {
    h4.ctrl.destroy();
  }

  // ── 4. Timed Solo control on the SAME fixture: PINES (80->88) crosses Pebble and DOES emit assay_rank_up ONCE ──
  const h5 = bootController(dict, makeMemoryStorage(), 30000);
  try {
    h5.ctrl.hooks.act('setForcedBoard', {
      faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
    });
    h5.ctrl.hooks.clearAudioLog();
    for (let i = 0; i < STUDY_WORDS.length - 1; i++) {
      h5.ctrl.hooks.act('typeWord', { word: STUDY_WORDS[i], submit: true });
      h5.clk.advance(300);
    }
    const rankBefore = h5.ctrl.hooks.getState().rank;
    const rankCuesBefore = h5.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'assay_rank_up').length;
    h5.ctrl.hooks.act('typeWord', { word: 'PINES', submit: true });
    h5.clk.advance(300);
    const rankAfter = h5.ctrl.hooks.getState().rank;
    const rankCuesAfter = h5.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'assay_rank_up').length;
    assert.notEqual(rankAfter, rankBefore, 'Timed Solo crosses visible Pebble rank at 80->88');
    assert.equal(rankCuesAfter, rankCuesBefore + 1, 'Timed Solo emits assay_rank_up strictly once on visible rank crossing');
    assert.equal(h5.$('hud-rank-delta').classList.contains('is-promoted'), true, 'Timed Solo pulses #hud-rank-delta');
  } finally {
    h5.ctrl.destroy();
  }
});

// W3-B01 (W4-P-N02 / W5-S1-14: w4p-truth-before-fanfare, flow_rival_verdict) Node Regression Suite:
// Verifies neutral showdown initialization, stale portrait race prevention on rival switch,
// clean heartbreaker/seal/list scrubbing across consecutive loss -> no-heartbreaker -> tie -> win -> Solo,
// inspect-during-tally & interrupted-rematch cleanup, <=40ms Skip strike audio cancellation,
// exact screen/speech/sound/share agreement (including playerNetScore = 9 and runId reuse).

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createArtLoader } from '../src/js/art.js';
import { createAssayCeremonyController } from '../src/js/ui.js';
import { createGameController } from '../src/js/main.js';
import { finalScore } from '../src/js/scores.js';
import { loadDict } from '../src/js/dict.js';
import { SHARED_CLAIM_TIE_LABEL } from '../src/js/rivals.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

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

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    clear() { m.clear(); },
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
    const tag = id.startsWith('btn-') ? 'button' : id.endsWith('-img') ? 'img' : id === 'beat1b-list' ? 'ul' : 'div';
    const el = doc.makeNode(tag, id);
    doc.body.appendChild(el);
  }
  doc.getElementById('rival-outcome-seal').setAttribute('role', 'status');
  doc.getElementById('rival-outcome-seal').setAttribute('data-outcome', 'pending');
  doc.getElementById('rival-outcome-seal').textContent = 'Counting…';
  doc.getElementById('btn-heartbreaker').setAttribute('hidden', '');
  doc.getElementById('btn-share-score').setAttribute('hidden', '');
  doc.getElementById('btn-high-scores').setAttribute('hidden', '');
  doc.getElementById('btn-drawer-scores').setAttribute('hidden', '');
  doc.getElementById('link-high-scores').setAttribute('hidden', '');
  return doc;
}

function makeMockWin(opts = {}) {
  const listeners = new Map();
  const posted = [];
  const parent = opts.framed ? { postMessage(msg, targetOrigin) { posted.push({ msg, targetOrigin }); } } : null;
  const win = {
    innerWidth: opts.width || 1280,
    innerHeight: opts.height || 800,
    devicePixelRatio: 1,
    crypto,
    navigator: { userAgent: 'Mozilla/5.0' },
    location: {
      protocol: 'https:',
      host: 'www.hsargames.com',
      origin: 'https://www.hsargames.com',
      pathname: '/play/word-grid/',
      search: '',
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    dispatchMessage(ev) { for (const fn of [...(listeners.get('message') || [])]) fn(ev); },
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    _posted: posted,
  };
  win.parent = opts.framed ? parent : win;
  return win;
}

test('W4-P-N02: src/index.html starts #rival-outcome-seal neutral pending and CSS styles pending/tie neutrally', () => {
  assert.match(
    HTML,
    /<span id="rival-outcome-seal"[^>]*role="status"[^>]*data-outcome="pending">Counting…<\/span>/,
    'initial HTML seal is strictly neutral pending (never Claim Won)',
  );
  assert.equal(HTML.includes('id="rival-outcome-seal" class="outcome-seal" role="status">Claim Won'), false);
  assert.match(CSS, /\.outcome-seal\[data-outcome="pending"\],\.outcome-seal\[data-outcome="tie"\]/);
});

test('W4-P-N02: art.js mountRivalImg hides previous rival portrait immediately while next cached portrait decodes & rejects stale race', async () => {
  const doc = makeFakeDom();
  const wrap = doc.makeNode('span', 'avatar-wrap');
  const img = doc.makeNode('img', 'rival-showdown-img');
  const mono = doc.makeNode('span', 'rival-showdown-monogram');
  mono.className = 'rival-pip__mono';
  wrap.appendChild(img);
  wrap.appendChild(mono);

  let pendingDecodes = [];
  img.complete = false;
  img.naturalWidth = 0;
  img.decode = () => new Promise((resolve) => { pendingDecodes.push({ src: img.getAttribute('src'), resolve }); });

  class FakeImage {
    constructor() { this.complete = true; this.naturalWidth = 256; }
    decode() { return Promise.resolve(); }
    set src(v) { this._src = v; }
    get src() { return this._src; }
  }

  const manifest = {
    files: [
      { id: 'rival-vance', role: 'rival', rivalId: 'vance', file: 'rival-vance.webp', w: 256, h: 256 },
      { id: 'rival-boone', role: 'rival', rivalId: 'boone', file: 'rival-boone.webp', w: 256, h: 256 },
      { id: 'rival-holloway', role: 'rival', rivalId: 'holloway', file: 'rival-holloway.webp', w: 256, h: 256 },
    ],
  };

  const loader = createArtLoader({ document: doc, window: makeMockWin(), manifest, Image: FakeImage });
  await loader.prefetchRivalPortraits();

  // Mount Vance first and settle its decode
  const pVance = loader.mountRivalImg(img, 'vance');
  assert.equal(pendingDecodes.length, 1);
  pendingDecodes.shift().resolve();
  await pVance;
  assert.equal(img.hasAttribute('hidden'), false, 'Vance portrait visible after decode');
  assert.equal(img.getAttribute('data-art-loaded'), 'true');
  assert.match(img.getAttribute('src'), /rival-vance\.webp$/);

  // Switch to cached Boone while img.decode() is still pending -> MUST immediately hide stale Vance portrait!
  const pBoone = loader.mountRivalImg(img, 'boone');
  assert.equal(img.hasAttribute('hidden'), true, 'stale Vance portrait hidden immediately while Boone decodes');
  assert.equal(img.hasAttribute('data-art-loaded'), false, 'stale data-art-loaded cleared during rival swap');
  assert.equal(mono.hasAttribute('hidden'), false, 'monogram fallback visible during rival swap');

  // Now switch again to Holloway BEFORE Boone's decode finishes -> Boone's late decode MUST NOT reveal stale src!
  const booneDecode = pendingDecodes.shift();
  const pHolloway = loader.mountRivalImg(img, 'holloway');
  const hollowayDecode = pendingDecodes.shift();
  booneDecode.resolve();
  await pBoone;
  assert.equal(img.hasAttribute('hidden'), true, 'late Boone decode cannot reveal stale portrait while Holloway is pending');

  hollowayDecode.resolve();
  await pHolloway;
  assert.equal(img.hasAttribute('hidden'), false, 'Holloway portrait reveals once its own decode finishes');
  assert.match(img.getAttribute('src'), /rival-holloway\.webp$/);
  loader.destroy();
});

test('W4-P-N02: ceremony controller scrubs stale showdown state on startShowdown(null) and updates seal aria-label with exact net', () => {
  const doc = makeWorkbenchDoc();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const ceremony = createAssayCeremonyController({ clock: clk, document: doc, isReducedMotion: () => false });

  // 1. First match: loss with heartbreaker
  ceremony.startShowdown({
    rivalId: 'vance', rivalName: 'Dr. Evelyn Vance',
    playerGrossScore: 28, rivalGrossScore: 489, playerNetScore: 9, rivalNetScore: 470,
    contestedCount: 1, playerContestedScore: 19,
    contestedWords: [{ word: 'QUARTZ', playerPoints: 19, rivalPoints: 19, isSpecimen: true }],
    heartbreaker: { word: 'QUARTZ', playerPoints: 19 },
    outcome: 'loss', outcomeLabel: 'Rival Prevails',
  }, { expiryAtMs: 350 });

  const seal = doc.getElementById('rival-outcome-seal');
  const hb = doc.getElementById('btn-heartbreaker');
  assert.equal(seal.textContent, 'Counting…');
  assert.equal(seal.getAttribute('data-outcome'), 'pending');
  assert.equal(seal.getAttribute('aria-label'), 'Counting');
  assert.equal(hb.hidden, true);
  assert.equal(hb.getAttribute('data-word'), '');

  clk.advance(2000);
  assert.equal(seal.textContent, 'Rival Prevails');
  assert.equal(seal.getAttribute('data-outcome'), 'loss');
  assert.equal(seal.getAttribute('aria-label'), 'Rival Prevails, Clear 9 to 470');
  assert.equal(hb.hidden, false);
  assert.equal(hb.getAttribute('data-word'), 'QUARTZ');

  // 2. Second match: NO heartbreaker -> entry scrubs old heartbreaker & seal immediately
  ceremony.startShowdown({
    rivalId: 'boone', rivalName: 'Caleb "Creekside" Boone',
    playerGrossScore: 30, rivalGrossScore: 12, playerNetScore: 30, rivalNetScore: 12,
    contestedCount: 0, playerContestedScore: 0, contestedWords: [],
    heartbreaker: null, outcome: 'win', outcomeLabel: 'Claim Won',
  }, { expiryAtMs: clk.now() - 650 });
  assert.equal(seal.textContent, 'Counting…');
  assert.equal(seal.getAttribute('data-outcome'), 'pending');
  assert.equal(hb.hidden, true);
  assert.equal(hb.getAttribute('data-word'), '');
  assert.equal(doc.getElementById('heartbreaker-text').textContent, '');
  assert.equal(doc.getElementById('beat1b-list').children.length, 0);

  clk.advance(1000);
  assert.equal(seal.textContent, 'Claim Won');
  assert.equal(seal.getAttribute('aria-label'), 'Claim Won, Clear 30 to 12');
  assert.equal(hb.hidden, true);
  assert.equal(hb.getAttribute('data-word'), '');

  // 3. Clearing showdown (e.g. next round is Solo) scrubs hidden rival box completely
  doc.getElementById('rival-showdown-img').removeAttribute('hidden');
  doc.getElementById('rival-showdown-img').setAttribute('data-art-loaded', 'true');
  ceremony.startShowdown(null, { expiryAtMs: clk.now() });
  assert.equal(doc.getElementById('assay-rival-box').hidden, true);
  assert.equal(seal.textContent, 'Counting…');
  assert.equal(seal.getAttribute('data-outcome'), 'pending');
  assert.equal(hb.hidden, true);
  assert.equal(hb.getAttribute('data-word'), '');
  assert.equal(doc.getElementById('rival-showdown-img').hidden, true);
  assert.equal(doc.getElementById('rival-showdown-img').hasAttribute('data-art-loaded'), false);
});

test('W4-P-N02: full controller aligns screen, speech, audio, skip <=40ms cancel, inspect-during-tally & post-settlement net share', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchDoc();
  const win = makeMockWin({ framed: true });
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1797163200000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Handshake same-origin mock parent
  assert.equal(win._posted.length, 1);
  assert.equal(win._posted[0].msg.type, 'hello');
  win.dispatchMessage({
    source: win.parent, origin: win.location.origin,
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
  });

  const $ = (id) => doc.getElementById(id);
  const act = (...a) => ctrl.hooks.act(...a);

  // Match 1: Seed 42 Vance forced loss (QUARTZ + PINE = 28 gross -> 9 net vs 470 loss, QUARTZ contested heartbreaker, 2 cards)
  act('setForcedBoard', { faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180, seed: 42 });
  act('typeWord', { word: 'QUARTZ', submit: true });
  act('typeWord', { word: 'PINE', submit: true });
  ctrl.hooks.clearAudioLog();
  act('finishRound');
  clk.advance(650);

  // At entry: neutral pending seal, heartbreaker hidden & inert, no outcome cue yet, no settlement speech yet
  assert.equal($('rival-outcome-seal').textContent, 'Counting…');
  assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'pending');
  assert.equal($('btn-heartbreaker').hidden, true);
  assert.equal($('btn-heartbreaker').getAttribute('data-word'), '');
  // Clicking hidden heartbreaker during pending tally must be a strict no-op (stays on S10)
  $('btn-heartbreaker').click();
  assert.equal(ctrl.ui.getScreen(), 'S10_ASSAY_BEAT1_2_SUMMARY');
  const preOutcomeCues = ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_'));
  assert.equal(preOutcomeCues.length, 0, 'zero outcome audio cues while pending');

  // Skip during Beat 1B strikes -> fades pending strikes within 40ms, settles to 9 vs 470 loss, announces verdict + net
  clk.advance(620); // inside Beat 1B
  $('btn-beat1-skip').focus();
  $('btn-beat1-skip').click();
  const fadeEv = ctrl.hooks.getAudioLog().find((e) => e.event === 'beat1b_cancel_fade');
  assert.ok(fadeEv && fadeEv.meta.fadeMs <= 40, `Skip retires pending strike cues within 40ms (got ${fadeEv?.meta?.fadeMs})`);
  assert.equal($('rival-outcome-seal').textContent, 'Rival Prevails');
  assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'loss');
  assert.equal($('tally-player-net').textContent, 'Clear 9');
  assert.equal($('tally-rival-net').textContent, 'Clear 470');
  assert.equal($('btn-heartbreaker').hidden, false);
  assert.equal($('btn-heartbreaker').getAttribute('data-word'), 'QUARTZ');
  assert.equal($('sr-live-polite').textContent, 'Rival Prevails. Clear 9 to 470.');
  assert.equal($('assay-specimen-box').children.length, 2, 'both earned cards survive Skip');
  const postLossCues = ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_'));
  assert.deepEqual(postLossCues.map((e) => e.event), ['assay_outcome_loss'], 'exactly one loss cue on settlement');

  // Verify finalScore accepts confirmed non-synthetic Rival net = 9
  const nonSynthScore = finalScore({
    mode: 'rival', rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz',
    active: false, synthetic: false, rivalSettlement: ctrl.hooks.getState().rivalSettlement,
  });
  assert.deepEqual(nonSynthScore, {
    board: 'rival',
    dimensions: { grid: '4x4', seconds: '180', ruleset: 'quartz', rival: 'vance' },
    value: 9,
  });

  // Match 2: Non-synthetic Rival match in mock host -> Share Score hidden while pending, then sends exact playerNetScore & reuses runId on retry
  act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  ctrl.hooks.clearAudioLog();
  act('finishRound');
  clk.advance(650);
  assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'pending');
  assert.equal($('btn-share-score').hidden, true, 'Share Score stays hidden while Rival tally is pending');
  assert.equal($('btn-heartbreaker').hidden, true, 'previous QUARTZ heartbreaker cleared before new match');
  assert.equal($('btn-heartbreaker').getAttribute('data-word'), '');

  // Inspect during tally settles cleanly and enables Share Score on return to S10
  clk.advance(40);
  ctrl.ui.toggleAssayView('S11_ASSAY_BEAT3_FORENSICS');
  ctrl.ui.toggleAssayView('S10_ASSAY_BEAT1_2_SUMMARY');
  const st2 = ctrl.hooks.getState().rivalSettlement;
  assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), st2.outcome);
  assert.equal($('btn-share-score').hidden, false, 'Share Score enabled after settlement');
  assert.equal($('share-score-value').textContent, `${st2.playerNetScore} pts net`);

  // Deliberate share + close + retry reuses exact runId
  const sharesBefore = win._posted.filter((p) => p.msg.type === 'share').length;
  $('btn-share-score').click();
  const share1 = win._posted.filter((p) => p.msg.type === 'share')[sharesBefore].msg;
  assert.equal(share1.board, 'rival');
  assert.equal(share1.value, st2.playerNetScore);
  win.dispatchMessage({ source: win.parent, origin: win.location.origin, data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
  $('btn-share-score').click();
  const share2 = win._posted.filter((p) => p.msg.type === 'share')[sharesBefore + 1].msg;
  assert.equal(share2.runId, share1.runId, 'retry reuses identical runId');
  win.dispatchMessage({ source: win.parent, origin: win.location.origin, data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });

  // Match 3: Tie control -> neutral seal, neutral speech, ZERO win or loss audio cues!
  const tieCuesBefore = ctrl.hooks.getAudioLog().length;
  ctrl.ui.ceremony.startShowdown({
    rivalId: 'boone', rivalName: 'Caleb "Creekside" Boone',
    playerGrossScore: 10, rivalGrossScore: 10, playerNetScore: 0, rivalNetScore: 0,
    contestedCount: 1, playerContestedScore: 10,
    contestedWords: [{ word: 'PINE', playerPoints: 10, rivalPoints: 10, isSpecimen: false }],
    heartbreaker: { word: 'PINE', playerPoints: 10 },
    outcome: 'tie', outcomeLabel: SHARED_CLAIM_TIE_LABEL,
  }, { expiryAtMs: clk.now() - 650 });
  clk.advance(2000);
  assert.equal($('rival-outcome-seal').textContent, SHARED_CLAIM_TIE_LABEL);
  assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'tie');
  assert.equal($('rival-outcome-seal').getAttribute('aria-label'), `${SHARED_CLAIM_TIE_LABEL}, Clear 0 to 0`);
  const tieOutcomeCues = ctrl.hooks.getAudioLog().slice(tieCuesBefore).filter((e) => e.event.startsWith('assay_outcome_'));
  assert.equal(tieOutcomeCues.length, 0, 'tie emits zero win/loss fanfare cues');

  ctrl.destroy();
});

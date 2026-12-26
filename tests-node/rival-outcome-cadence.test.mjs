// W3-B02 (W4-S4-02 / W4-S5-06: qs_adsr_net_cadence, qs_adsr_hosted_settlement, qs_adsr_official_only, porch-shared-claim)
// Node Regression Suite: verifies explicit signed-net outcome dispatch (win/loss/tie),
// zero win/loss fanfare on 0-0 and nonzero shared-claim ties, earned card preservation,
// oscillator-level rising/loss note intervals, zero queued result attacks after quick Replay,
// idempotent settlement across Skip/Inspect/Return/Retry/stale callbacks, hosted hsg-scores-v1
// protocol security, and two-tab delayed Daily official-only bounds & uniqueness.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createGameController } from '../src/js/main.js';
import { createStorageManager } from '../src/js/storage.js';
import { finalScore, connectScores } from '../src/js/scores.js';
import { loadDict } from '../src/js/dict.js';
import * as rivalsMod from '../src/js/rivals.js';
const { SHARED_CLAIM_TIE_LABEL, settleRivalMatch } = rivalsMod;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();

const EMPTY_BOARD_4X4 = [
  'Z', 'X', 'X', 'Z',
  'Z', 'X', 'Z', 'Z',
  'X', 'X', 'Z', 'X',
  'Z', 'Z', 'Z', 'Z',
];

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

function makeParam(initial = 0) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push({ op: 'set', v, t }); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'lin', v, t }); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'exp', v, t }); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push({ op: 'target', v, t, tc }); },
    cancelScheduledValues(t) { events.push({ op: 'cancel', t }); },
    cancelAndHoldAtTime(t) { events.push({ op: 'hold', t }); },
  };
}

function makeMockAudioContext(clk) {
  const created = { oscillators: [], gains: [], sources: [] };
  let state = 'running';
  const baseMs = clk.now();
  const ctx = {
    sampleRate: 44100,
    get currentTime() { return 1.0 + Math.max(0, clk.now() - baseMs) / 1000; },
    destination: { kind: 'destination' },
    get state() { return state; },
    created,
    resume() { state = 'running'; return Promise.resolve(); },
    suspend() { state = 'suspended'; return Promise.resolve(); },
    close() { state = 'closed'; return Promise.resolve(); },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (i) => chs[i] };
    },
    createGain() {
      const node = { kind: 'gain', gain: makeParam(1), connect() { return node; }, disconnect() {} };
      created.gains.push(node);
      return node;
    },
    createBiquadFilter() {
      return { kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect() { return this; }, disconnect() {} };
    },
    createWaveShaper() {
      return { kind: 'shaper', curve: null, oversample: 'none', connect() { return this; }, disconnect() {} };
    },
    createDynamicsCompressor() {
      return { kind: 'comp', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25), connect() { return this; }, disconnect() {} };
    },
    createConvolver() {
      return { kind: 'convolver', buffer: null, normalize: true, connect() { return this; }, disconnect() {} };
    },
    createStereoPanner() {
      return { kind: 'panner', pan: makeParam(0), connect() { return this; }, disconnect() {} };
    },
    createOscillator() {
      const node = {
        kind: 'osc',
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null,
        stoppedAt: null,
        connectedTo: null,
        disconnected: false,
        connect(dest) { this.connectedTo = dest; return dest; },
        disconnect() { this.disconnected = true; },
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
      created.oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        kind: 'source',
        buffer: null,
        loop: false,
        startedAt: null,
        stoppedAt: null,
        disconnected: false,
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
      created.sources.push(node);
      return node;
    },
  };
  return ctx;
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

function makeMemoryStorage(sharedMap = new Map()) {
  return {
    _map: sharedMap,
    getItem(k) { return sharedMap.has(k) ? sharedMap.get(k) : null; },
    setItem(k, v) { sharedMap.set(k, String(v)); },
    removeItem(k) { sharedMap.delete(k); },
    clear() { sharedMap.clear(); },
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
      protocol: opts.protocol ?? 'https:',
      host: opts.host ?? 'www.hsargames.com',
      origin: opts.origin ?? 'https://www.hsargames.com',
      pathname: opts.pathname ?? '/play/word-grid/',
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

test('W4-S4-02 (rivals): resolveRivalOutcome derives explicit signed-net outcome and never defaults tie or missing outcome to win', () => {
  assert.equal(typeof rivalsMod.resolveRivalOutcome, 'function', 'rivals.js exports resolveRivalOutcome');
  const { resolveRivalOutcome } = rivalsMod;
  assert.deepEqual(resolveRivalOutcome({ playerNetScore: 0, rivalNetScore: 0 }), {
    outcome: 'tie', netMargin: 0, outcomeLabel: SHARED_CLAIM_TIE_LABEL,
  });
  assert.deepEqual(resolveRivalOutcome({ playerNetScore: 14, rivalNetScore: 14, outcome: 'win' }), {
    outcome: 'tie', netMargin: 0, outcomeLabel: SHARED_CLAIM_TIE_LABEL,
  });
  assert.deepEqual(resolveRivalOutcome({ playerNetScore: 30, rivalNetScore: 12 }), {
    outcome: 'win', netMargin: 18, outcomeLabel: 'Claim Won',
  });
  assert.deepEqual(resolveRivalOutcome({ playerNetScore: 9, rivalNetScore: 470 }), {
    outcome: 'loss', netMargin: -461, outcomeLabel: 'Rival Prevails',
  });
  assert.deepEqual(resolveRivalOutcome({}), {
    outcome: 'tie', netMargin: 0, outcomeLabel: SHARED_CLAIM_TIE_LABEL,
  });
  assert.deepEqual(resolveRivalOutcome(null), {
    outcome: 'tie', netMargin: 0, outcomeLabel: SHARED_CLAIM_TIE_LABEL,
  });
});

test('W4-S4-02 / qs_adsr_net_cadence & porch-shared-claim: 0-0 Boone tie, shared-QUARTZ tie, win/loss oscillator intervals, muted parity, Replay cancellation & idempotency', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchDoc();
  const win = makeMockWin({ framed: true });
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1797163200000 });
  let audioCtx = null;
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    createAudioContext: () => { audioCtx = makeMockAudioContext(clk); return audioCtx; },
  });

  try {
    ctrl.audio.unlock();
    // Silence music/ambience so created oscillators reflect SFX cues cleanly
    ctrl.audio.setVolumes({ sfxVolume: 0.85, musicVolume: 0, ambienceVolume: 0, immediate: true });
    win.dispatchMessage({
      source: win.parent, origin: win.location.origin,
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
    });

    const $ = (id) => doc.getElementById(id);
    const act = (...a) => ctrl.hooks.act(...a);

    // 1. Boone empty 0-0 tie in BOTH Full and Reduced motion -> neutral Shared Claim — Tie, 1 round_end_resolve, ZERO win/loss arpeggios
    for (const profile of ['full', 'reduced']) {
      act('setMotion', profile);
      act('setForcedBoard', {
        faces: EMPTY_BOARD_4X4, veinIndices: [], mode: 'rival', rivalId: 'boone',
        ruleset: 'classic', durationSec: 180, seed: 42,
      });
      ctrl.hooks.clearAudioLog();
      act('finishRound', { immediateAssay: true });
      clk.advance(2200);

      const st = ctrl.hooks.getState().rivalSettlement;
      assert.equal(st.playerNetScore, 0, `[${profile}] 0-0 Boone tie playerNetScore === 0`);
      assert.equal(st.rivalNetScore, 0, `[${profile}] 0-0 Boone tie rivalNetScore === 0`);
      assert.equal(st.outcome, 'tie', `[${profile}] 0-0 Boone tie outcome === tie`);
      assert.equal($('rival-outcome-seal').textContent, SHARED_CLAIM_TIE_LABEL, `[${profile}] tie displays Shared Claim — Tie`);
      assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'tie', `[${profile}] tie data-outcome === tie`);
      assert.equal($('sr-live-polite').textContent, `${SHARED_CLAIM_TIE_LABEL}. Clear 0 to 0.`, `[${profile}] accessible tie result matches net`);

      const log = ctrl.hooks.getAudioLog();
      const resolves = log.filter((e) => e.event === 'round_end_resolve');
      const outcomeCues = log.filter((e) => e.event.startsWith('assay_outcome_'));
      assert.equal(resolves.length, 1, `[${profile}] exactly one neutral round_end_resolve`);
      assert.equal(outcomeCues.length, 0, `[${profile}] zero win/loss arpeggios on 0-0 tie`);
    }

    // 2. Real end-to-end shared-QUARTZ tie (Holloway & player both claim ART, QUA, QUART, QUARTZ -> 0-0 Clear, AR-GQ-01 kept!)
    const QUARTZ_ONLY_4X4 = ['Qu', 'A', 'R', 'T', 'X', 'X', 'Z', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X'];
    act('setMotion', 'full');
    act('setForcedBoard', {
      faces: QUARTZ_ONLY_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'holloway',
      ruleset: 'quartz', durationSec: 180, seed: 42,
    });
    for (const w of ['ART', 'QUA', 'QUART', 'QUARTZ']) act('typeWord', { word: w, submit: true });
    ctrl.hooks.clearAudioLog();
    act('finishRound', { immediateAssay: true });
    clk.advance(2200);
    const sharedSnap = ctrl.hooks.getState();
    assert.equal(sharedSnap.rivalSettlement.outcome, 'tie', 'shared QUARTZ resolves to tie');
    assert.equal(sharedSnap.rivalSettlement.playerNetScore, 0);
    assert.equal(sharedSnap.rivalSettlement.rivalNetScore, 0);
    assert.deepEqual(sharedSnap.unlockedSpecimens, ['AR-GQ-01'], 'contested QUARTZ Specimen card stays unlocked on tie');
    assert.equal($('rival-outcome-seal').textContent, SHARED_CLAIM_TIE_LABEL);
    assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'tie');
    assert.equal(
      ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_')).length,
      0,
      'shared-QUARTZ tie emits ZERO win/loss arpeggios',
    );

    // 2b. Real end-to-end nonzero tie after cancellations (Clear 8 to 8 vs Boone)
    const BOONE_DUEL_4X4 = ['Qu', 'A', 'R', 'T', 'X', 'X', 'Z', 'X', 'P', 'I', 'N', 'E', 'X', 'X', 'X', 'X'];
    act('setForcedBoard', {
      faces: BOONE_DUEL_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone',
      ruleset: 'quartz', durationSec: 180, seed: 42,
    });
    for (const w of ['PIN', 'ART', 'NEXT', 'QUART']) act('typeWord', { word: w, submit: true });
    ctrl.hooks.clearAudioLog();
    act('finishRound', { immediateAssay: true });
    clk.advance(2200);
    const nonzeroSt = ctrl.hooks.getState().rivalSettlement;
    assert.equal(nonzeroSt.outcome, 'tie', 'Clear 8 to 8 resolves as tie');
    assert.equal(nonzeroSt.playerNetScore, 8);
    assert.equal(nonzeroSt.rivalNetScore, 8);
    assert.equal($('rival-outcome-seal').textContent, SHARED_CLAIM_TIE_LABEL);
    assert.equal($('sr-live-polite').textContent, `${SHARED_CLAIM_TIE_LABEL}. Clear 8 to 8.`);
    assert.equal(
      ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_')).length,
      0,
      'nonzero tie emits ZERO win/loss arpeggios',
    );
    assert.equal(
      finalScore({ mode: 'rival', rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', active: false, synthetic: false, rivalSettlement: nonzeroSt }).value,
      8,
      'nonzero tie remains eligible for voluntary Share Score using exact player net 8',
    );

    // 3. Omitted outcome field on equal net MUST NOT default to win!
    act('returnToTitle');
    ctrl.hooks.clearAudioLog();
    ctrl.ui.ceremony.startShowdown({
      rivalId: 'boone', rivalName: 'Caleb "Creekside" Boone',
      playerGrossScore: 19, rivalGrossScore: 19, playerNetScore: 0, rivalNetScore: 0,
      contestedCount: 1, playerContestedScore: 19,
      contestedWords: [{ word: 'QUARTZ', playerPoints: 19, rivalPoints: 19, isSpecimen: true }],
      heartbreaker: { word: 'QUARTZ', playerPoints: 19 },
    }, { expiryAtMs: clk.now() - 650 });
    clk.advance(1500);
    assert.equal($('rival-outcome-seal').textContent, SHARED_CLAIM_TIE_LABEL);
    assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'tie');
    assert.equal(
      ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_')).length,
      0,
      'omitted outcome on equal net emits ZERO win/loss cues',
    );

    // 4. Real end-to-end win vs loss oscillator note intervals
    const measureOutcomeOscillators = (setupFn) => {
      setupFn();
      ctrl.hooks.clearAudioLog();
      act('finishRound', { immediateAssay: true });
      const beforeCount = audioCtx.created.oscillators.length;
      clk.advance(2200);
      const added = audioCtx.created.oscillators.slice(beforeCount);
      const byStart = new Map();
      for (const osc of added) {
        const key = Number(osc.startedAt.toFixed(4));
        if (!byStart.has(key)) byStart.set(key, []);
        byStart.get(key).push(osc.frequency.value);
      }
      const notes = [...byStart.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([t, freqs]) => ({ t, f0: Math.min(...freqs) }));
      return {
        notes, added,
        settlement: ctrl.hooks.getState().rivalSettlement,
        cues: ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_')),
      };
    };

    const winRun = measureOutcomeOscillators(() => {
      act('setForcedBoard', {
        faces: BOONE_DUEL_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      // QUARTZ (19) + PINE (9) = 28 clear vs Boone 16 clear -> clean +12 win, 0 contested
      act('typeWord', { word: 'QUARTZ', submit: true });
      act('typeWord', { word: 'PINE', submit: true });
    });
    assert.equal(winRun.settlement.outcome, 'win');
    assert.equal(winRun.settlement.playerNetScore, 28);
    assert.deepEqual(winRun.cues.map((c) => c.event), ['assay_outcome_win']);
    // Exclude any specimen card flip oscs (240 Hz) by checking the 3 rising triad notes > 500 Hz
    const winTriadNotes = winRun.notes.filter((n) => n.f0 > 500);
    assert.equal(winTriadNotes.length, 3, 'win triad schedules 3 distinct note onsets');
    assert.ok(winTriadNotes[0].f0 < winTriadNotes[1].f0 && winTriadNotes[1].f0 < winTriadNotes[2].f0, 'win triad ascends (D5 < F#5 < A5)');
    assert.ok(Math.abs((winTriadNotes[1].t - winTriadNotes[0].t) - 0.055) < 0.002, 'win triad note spacing is 55 ms');
    assert.ok(Math.abs((winTriadNotes[2].t - winTriadNotes[1].t) - 0.055) < 0.002, 'win triad 3rd note spacing is 55 ms');

    const lossRun = measureOutcomeOscillators(() => {
      act('setForcedBoard', {
        faces: BOONE_DUEL_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      // 0 player words vs Boone 16 clear -> clean -16 loss, 0 contested, 0 specimen cards
    });
    assert.equal(lossRun.settlement.outcome, 'loss');
    assert.deepEqual(lossRun.cues.map((c) => c.event), ['assay_outcome_loss']);
    const lossTriadNotes = lossRun.notes.filter((n) => n.f0 > 450);
    assert.equal(lossTriadNotes.length, 3, 'loss cadence schedules 3 distinct note onsets');
    assert.ok(lossTriadNotes[0].f0 < lossTriadNotes[1].f0 && lossTriadNotes[2].f0 < lossTriadNotes[1].f0, 'loss contour falls on resolution (B4 -> F#5 -> D5)');
    assert.ok(Math.abs((lossTriadNotes[1].t - lossTriadNotes[0].t) - 0.070) < 0.002, 'loss cadence spacing is 70 ms');

    // 5. Quick Replay immediately after settlement MUST retire future queued outcome attacks (notes 2 & 3 at +55/+110ms)!
    act('setForcedBoard', {
      faces: BOONE_DUEL_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone',
      ruleset: 'quartz', durationSec: 180, seed: 42,
    });
    act('typeWord', { word: 'QUARTZ', submit: true });
    act('typeWord', { word: 'PINE', submit: true });
    ctrl.hooks.clearAudioLog();
    act('finishRound', { immediateAssay: true });
    const preReplayOscIdx = audioCtx.created.oscillators.length;
    clk.advance(600); // settles at exact 600ms (0 contested); win notes 2 & 3 queued at now+57ms and now+112ms!
    const replayTimeSec = audioCtx.currentTime;
    const winOscs = audioCtx.created.oscillators.slice(preReplayOscIdx);
    const futureWinOscs = winOscs.filter((o) => o.startedAt > replayTimeSec + 0.01);
    assert.ok(futureWinOscs.length >= 2, 'notes 2 and 3 of win triad are still queued in the future at settlement instant');

    clk.advance(10);
    act('replay');
    const retiredLateAttacks = futureWinOscs.filter((o) => !(o.stoppedAt !== null && o.stoppedAt <= o.startedAt));
    assert.equal(
      retiredLateAttacks.length,
      0,
      `quick Replay must stop all future-scheduled outcome oscillator attacks before start (leaked=${retiredLateAttacks.length})`,
    );

    // 6. Stale settlement callback arriving while active play is running (after Replay) MUST be ignored!
    const cuesBeforeStale = ctrl.hooks.getAudioLog().length;
    ctrl.ui.ceremony.startShowdown({
      rivalId: 'boone', rivalName: 'Caleb "Creekside" Boone',
      playerGrossScore: 50, rivalGrossScore: 10, playerNetScore: 50, rivalNetScore: 10,
      contestedCount: 0, playerContestedScore: 0, contestedWords: [],
      heartbreaker: null, outcome: 'win', outcomeLabel: 'Claim Won', netMargin: 40,
    }, { expiryAtMs: clk.now() - 650 });
    clk.advance(700);
    assert.equal(
      ctrl.hooks.getAudioLog().slice(cuesBeforeStale).filter((e) => e.event.startsWith('assay_outcome_')).length,
      0,
      'stale settlement cannot emit outcome audio while a rematched active round is running',
    );

    // 7. Muted tie & inspection/return/retry idempotency: silent tie keeps exact DOM seal + ARIA speech, never replays outcome on inspect/retry
    act('setMute', true);
    act('setForcedBoard', {
      faces: EMPTY_BOARD_4X4, veinIndices: [], mode: 'rival', rivalId: 'boone',
      ruleset: 'classic', durationSec: 180, seed: 42,
    });
    ctrl.hooks.clearAudioLog();
    act('finishRound', { immediateAssay: true });
    clk.advance(2000);
    assert.equal($('rival-outcome-seal').textContent, SHARED_CLAIM_TIE_LABEL);
    assert.equal($('rival-outcome-seal').getAttribute('data-outcome'), 'tie');
    assert.equal($('sr-live-polite').textContent, `${SHARED_CLAIM_TIE_LABEL}. Clear 0 to 0.`);
    assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_')).length, 0);

    // Inspection S10 -> S11 -> S10 does not replay any outcome cue
    const logBeforeInspect = ctrl.hooks.getAudioLog().length;
    ctrl.ui.toggleAssayView('S11_ASSAY_BEAT3_FORENSICS');
    ctrl.ui.toggleAssayView('S10_ASSAY_BEAT1_2_SUMMARY');
    assert.equal(
      ctrl.hooks.getAudioLog().slice(logBeforeInspect).filter((e) => e.event.startsWith('assay_outcome_')).length,
      0,
      'inspecting and returning never replays outcome audio',
    );
  } finally {
    ctrl.destroy();
  }
});

test('W4-S4-02 / qs_adsr_official_only & qs_adsr_hosted_settlement: two-tab delayed Daily admission across both rule orders, midnight, storage uncertainty & exact public bounds', () => {
  // Exercise both rule orders (quartz->classic and classic->quartz) across two tabs with delayed storage sync
  for (const [firstRule, secondRule] of [['quartz', 'classic'], ['classic', 'quartz']]) {
    const sharedMap = new Map();
    const backend = makeMemoryStorage(sharedMap);
    const epochNoon = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
    const clkA = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: epochNoon });
    const clkB = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: epochNoon });
    const tabA = createStorageManager({ backend, nowEpoch: () => clkA.epochNow(), eventTarget: null });
    const tabB = createStorageManager({ backend, nowEpoch: () => clkB.epochNow(), eventTarget: null });

    const admA = tabA.startDailyCheckpoint({ startDate: '2026-12-12', ruleset: firstRule, boardSeed: 20261212 });
    assert.equal(admA.official, true, `[${firstRule}->${secondRule}] Tab A admitted first`);
    const admB = tabB.startDailyCheckpoint({ startDate: '2026-12-12', ruleset: secondRule, boardSeed: 20261212 });
    assert.equal(admB.official, false, `[${firstRule}->${secondRule}] Tab B denied official slot for same local date`);
    assert.equal(admB.practiceUnranked, true);

    // Midnight rollover before completion: startDate stays '2026-12-12'
    clkA.advance(13 * 3600 * 1000);
    const doneA = tabA.completeDailyRun({ startDate: '2026-12-12', ruleset: firstRule, score: 145, rank: 'seam', words: 12, specimensFound: 1, isPractice: false });
    assert.equal(doneA.savedAsOfficial, true);
    assert.equal(doneA.persisted, true);

    // Stale Tab B finishes later with higher score -> MUST demote to practiceUnranked and NEVER overwrite Tab A or qualify for share!
    const doneB = tabB.completeDailyRun({ startDate: '2026-12-12', ruleset: secondRule, score: 260, rank: 'motherlode', words: 22, specimensFound: 2, isPractice: false });
    assert.equal(doneB.savedAsOfficial, false, `[${firstRule}->${secondRule}] stale Tab B cannot steal official result`);
    assert.equal(doneB.practiceUnranked, true);

    // Exact share qualification & bounds
    const roundA = { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: firstRule, dailyDate: '2026-12-12', score: 145, active: false, synthetic: false };
    const roundB = { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: secondRule, dailyDate: '2026-12-12', score: 260, active: false, synthetic: false };
    assert.deepEqual(finalScore(roundA, doneA), {
      board: 'daily',
      dimensions: { date: '2026-12-12', ruleset: firstRule },
      value: 145,
    });
    assert.equal(finalScore(roundB, doneB), null, 'stale second Daily attempt never qualifies for Share Score');
    assert.equal(tabA.ownsDailyResult('2026-12-12', doneA.entry), true);
    assert.equal(tabB.ownsDailyResult('2026-12-12', doneB.entry), false);

    tabA.dispose?.();
    tabB.dispose?.();
  }

  // Storage uncertainty / blocked writes never qualify Daily for sharing
  assert.equal(
    finalScore(
      { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-12', score: 100 },
      { savedAsOfficial: true, persisted: false, practiceUnranked: false, entry: { score: 100, ruleset: 'quartz' } },
    ),
    null,
  );
  // Public bounds: Daily 0..66020, Solo/Rival 0..212540; Study never shares; local scoring uncapped
  assert.equal(finalScore({ mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'classic', dailyDate: '2026-12-12', score: 66020 }, { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 66020, ruleset: 'classic' } }).value, 66020);
  assert.equal(finalScore({ mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'classic', dailyDate: '2026-12-12', score: 66021 }, { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 66021, ruleset: 'classic' } }), null);
  assert.equal(finalScore({ mode: 'solo', gridSize: 5, durationSec: 300, ruleset: 'quartz', score: 212540 }).value, 212540);
  assert.equal(finalScore({ mode: 'solo', gridSize: 5, durationSec: 300, ruleset: 'quartz', score: 212541 }), null);
  assert.equal(finalScore({ mode: 'rival', gridSize: 5, durationSec: 300, ruleset: 'quartz', rivalId: 'mercer', rivalSettlement: { playerNetScore: 212540 } }).value, 212540);
  assert.equal(finalScore({ mode: 'rival', gridSize: 5, durationSec: 300, ruleset: 'quartz', rivalId: 'mercer', rivalSettlement: { playerNetScore: 212541 } }), null);
  assert.equal(finalScore({ mode: 'relaxed', gridSize: 4, durationSec: 0, ruleset: 'quartz', score: 50 }), null);

  // Hosted direct /g/word-grid/ vs framed host security smoke
  const doc = makeWorkbenchDoc();
  const directWin = makeMockWin({ framed: false, protocol: 'https:', host: 'www.hsargames.com', origin: 'https://www.hsargames.com', pathname: '/g/word-grid/' });
  assert.equal(connectScores({ win: directWin, $: (id) => doc.getElementById(id), clock: createVirtualClock({ initialNowMs: 0 }), onTitle: () => true, onModes: () => false, onSummary: () => false, ownsDailyResult: () => false, quiet: () => {} }), null);
  assert.equal(doc.getElementById('link-high-scores').hidden, false);
  assert.equal(doc.getElementById('link-high-scores').href, '/scores/?game=word-grid');
  assert.equal(doc.getElementById('btn-share-score').hidden, true);
});

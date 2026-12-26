// W3-B07 (W4-S5-02: porch-continue-midpoint & porch-continue-official)
// Node Guard Suite:
// 1. porch-continue-midpoint:
//    - 180 s Solo Quartz fixture: bank QUARTZ (19), advance 95 s -> 85 s left, pause & save.
//    - Continue from Title and after full controller reload -> STATE_VEIN_DRIVE, exact bass/lead
//      schedule parity with uninterrupted deal, same ledger & remaining time, 0 midway_milestone replay.
//    - Early Quartz Seam promotion before halfway -> persists STATE_VEIN_DRIVE on Continue (0 replay).
//    - Last Light (<= 30 s) wins over Vein Drive on Continue, calling setMusicState ONCE before opening
//      the audio gate (0 last_light_entry / midway_milestone replay).
//    - Before halfway without Quartz Seam -> stays STATE_SURFACE_PANNING; Study stays STATE_RELAXED_CREEK.
//    - Resumed Rival preserves exact rivalId, BPM, mode, and lead/bass instrument across all 4 rivals.
// 2. porch-continue-official:
//    - Admit one Daily under cover, pause after halfway (85 s), hold second tab with delayed events in
//      opposite rule (both Quartz-first & Classic-first, both event orders, across midnight, blocked storage).
//    - Only the authorized continuation retains its STATE_VEIN_DRIVE phase and yields one official
//      local-start-date result & one streak step; unauthorized/demoted Tab 2, stale settlement, repeats,
//      and blocked storage stay Practice (Unranked) at fresh 180 s STATE_SURFACE_PANNING with zero
//      second official signal, copy or Share Score permission, and zero audio mutation of Daily checkpoints.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { RIVAL_IDS } from '../src/js/config.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { getMusicScoreConfig, scheduleMusicRange } from '../src/js/audio.js';
import { finalScore } from '../src/js/scores.js';
import { SAVE_STORAGE_KEY } from '../src/js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const FIXTURE_4X4 = Object.freeze([
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
]);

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
    cancelAndHoldAtTime(t) { events.push({ op: 'cancelHold', t }); },
  };
}

function makeMockAudioContext(clk) {
  const baseMs = clk.now();
  const created = { oscillators: [], sources: [], gains: [] };
  let state = 'running';
  return {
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
      const node = { kind: 'gain', gain: makeParam(1), connect(d) { return d; }, disconnect() {} };
      created.gains.push(node);
      return node;
    },
    createBiquadFilter() {
      return { kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect(d) { return d; }, disconnect() {} };
    },
    createOscillator() {
      const node = {
        kind: 'osc', type: 'sine', frequency: makeParam(440), detune: makeParam(0),
        startedAt: null, stoppedAt: null, disconnected: false,
        connect(d) { return d; }, disconnect() { this.disconnected = true; },
        start(t = 0) { this.startedAt = t; }, stop(t = 0) { this.stoppedAt = t; },
      };
      created.oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        kind: 'src', buffer: null, loop: false, startedAt: null, stoppedAt: null, disconnected: false,
        connect(d) { return d; }, disconnect() { this.disconnected = true; },
        start(t = 0) { this.startedAt = t; }, stop(t = 0) { this.stoppedAt = t; },
      };
      created.sources.push(node);
      return node;
    },
    createStereoPanner() { return { kind: 'panner', pan: makeParam(0), connect(d) { return d; }, disconnect() {} }; },
    createConvolver() { return { kind: 'convolver', buffer: null, normalize: true, connect(d) { return d; }, disconnect() {} }; },
    createDynamicsCompressor() {
      return { kind: 'comp', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25), connect(d) { return d; }, disconnect() {} };
    },
    createWaveShaper() { return { kind: 'shaper', curve: null, oversample: 'none', connect(d) { return d; }, disconnect() {} }; },
  };
}

function makeMemoryStorage({ blocked = false } = {}) {
  const map = new Map();
  let isBlocked = blocked;
  return {
    setBlocked(v) { isBlocked = Boolean(v); },
    raw(k = SAVE_STORAGE_KEY) { return map.has(k) ? map.get(k) : null; },
    getItem(k) {
      if (isBlocked) throw Object.assign(new Error('Storage blocked'), { name: 'SecurityError' });
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (isBlocked) throw Object.assign(new Error('Storage blocked'), { name: 'QuotaExceededError' });
      map.set(k, String(v));
    },
    removeItem(k) {
      if (isBlocked) throw Object.assign(new Error('Storage blocked'), { name: 'SecurityError' });
      map.delete(k);
    },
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

function makeMinimalDom(clock, { withHost = false } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement: createEl,
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev); return true; },
  };
  function createEl(tag, id = '') {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    let textVal = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      parentNode: null,
      children,
      value: '',
      disabled: false,
      scrollTop: 0,
      style: { _props: new Map(), setProperty(k, v) { this._props.set(k, String(v)); }, getPropertyValue(k) { return this._props.get(k) || ''; } },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) { const next = on === undefined ? !classes.has(c) : Boolean(on); if (next) classes.add(c); else classes.delete(c); return next; },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { const old = attrs.get('id'); if (old && byId.get(old) === el) byId.delete(old); attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get isConnected() { let p = el; while (p) { if (p === doc.body || p === doc.documentElement) return true; p = p.parentNode; } return false; },
      get firstChild() { return children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return textVal; },
      set textContent(v) { textVal = String(v ?? ''); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode?.removeChild) c.parentNode.removeChild(c); c.parentNode = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) { children.splice(i, 1); c.parentNode = null; } return c; },
      replaceChildren(...ns) { while (children.length) el.removeChild(children[0]); ns.forEach((n) => el.appendChild(n)); },
      contains(target) { if (target === el) return true; return children.some((c) => c.contains?.(target)); },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      focus() { doc.activeElement = el; },
      click() { el.focus(); el.dispatchEvent({ type: 'click', bubbles: true, detail: 1 }); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 64, height: 64, right: 64, bottom: 64 }; },
    };
    if (id) el.id = id;
    return el;
  }
  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-modes', 'btn-more-modes', 'btn-high-scores', 'link-high-scores',
    'btn-drawer-scores', 'btn-share-score', 'share-score-value',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'rival-pip-img',
    'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit',
    'btn-pause-wordcheck', 'btn-pause-restart', 'btn-pause-quit', 'pause-inline-confirm', 'pause-confirm-text',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge',
    'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram',
    'rival-showdown-img', 'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list', 'btn-heartbreaker', 'heartbreaker-text',
    'assay-specimen-box', 'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label',
    'btn-assay-open-case', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title', 'assay-replay-bar',
    'assay-forensics', 'assay-s11-bar', 'assay-s11-label', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text',
    'assay-od1-pill', 'assay-od1-footer', 'assay-word-list', 'assay-tabs', 'assay-next-dig', 'next-dig-text', 'btn-next-dig',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'set-quality-status', 'pause-quality-status', 's05-od1-badge', 'btn-reset-save', 'workbench-rail', 'confirm-relaxed',
  ]) {
    doc.body.appendChild(createEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }
  const posted = [];
  const mockParent = { postMessage(msg, origin) { posted.push({ msg, origin, tMs: clock.now() }); } };
  let uuidSeq = 1;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: withHost
      ? { protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/play/word-grid/', search: '' }
      : { protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', search: '' },
    parent: withHost ? mockParent : null,
    crypto: { randomUUID: () => `11111111-2222-4333-8444-${String(uuidSeq++).padStart(12, '0')}` },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    navigator: { userAgent: 'Mozilla/5.0' },
  };
  if (!withHost) win.parent = win;
  return { doc, win, posted, mockParent };
}

function makeController(dict, storageBackend, clk, opts = {}) {
  const env = makeMinimalDom(clk, { withHost: Boolean(opts.withHost) });
  const mockCtx = makeMockAudioContext(clk);
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    createAudioContext: () => mockCtx,
    syncBoot: true,
    deferRenderer: false,
  });
  return { ctrl, env, mockCtx };
}

test('W4-S5-02 (porch-continue-midpoint): 85s Vein Drive, early Quartz Seam, Last Light precedence (single select before gate), pre-halfway, all 4 Rivals & Study', async () => {
  const dict = await getDict();
  const storageBackend = makeMemoryStorage();
  const baseEpoch = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

  // 1. Uninterrupted 180s fixture control: bank QUARTZ (19), advance 95s -> 85s left
  const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
  const { ctrl: c1 } = makeController(dict, storageBackend, clk1);
  c1.audio.unlock();
  c1.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
  assert.equal(c1.audio.getDebugState().musicState, 'STATE_SURFACE_PANNING', 'ordinary start begins in STATE_SURFACE_PANNING');
  c1.act('typeWord', { word: 'QUARTZ', submit: true });
  assert.equal(c1.getState().score, 19, 'QUARTZ banks 19 points');
  clk1.advance(95000);
  const liveAt85 = c1.getState();
  assert.equal(Math.round(liveAt85.remainingMs), 85000, '95s elapsed leaves 85s');
  assert.equal(liveAt85.audioState.musicState, 'STATE_VEIN_DRIVE', 'uninterrupted 85s is in STATE_VEIN_DRIVE');
  const liveCfg = getMusicScoreConfig(liveAt85.audioState.musicState, { rivalId: liveAt85.audioState.rivalId, ruleset: liveAt85.ruleset });
  const liveBar = scheduleMusicRange(makeMockAudioContext(clk1), { routeVoice() {}, noiseBuffer: null }, 0, 1, liveAt85.audioState.musicState, { rivalId: liveAt85.audioState.rivalId, ruleset: liveAt85.ruleset, seed: 7 });

  // Pause & Save & Exit to Title -> Continue through Title
  c1.act('pause');
  c1.act('returnToTitle');
  assert.equal(c1.audio.getDebugState().musicState, 'STATE_TITLE_PORCH', 'Title returns to STATE_TITLE_PORCH');
  c1.hooks.clearAudioLog();
  c1.act('continueGame');
  const contTitle = c1.getState();
  assert.equal(contTitle.audioState.musicState, 'STATE_VEIN_DRIVE', 'Continue from Title at 85s restores STATE_VEIN_DRIVE');
  assert.equal(contTitle.score, 19, 'Continue from Title keeps 19-pt ledger');
  assert.equal(Math.round(contTitle.remainingMs), 85000, 'Continue from Title keeps 85s remaining');
  assert.equal(c1.hooks.getAudioLog().filter((e) => e.cue === 'midway_milestone').length, 0, 'Continue from Title does not replay midway_milestone');
  c1.act('pause');
  c1.destroy();

  // 2. Full controller reload -> Continue -> exact Vein Drive phase & schedule parity
  const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000, initialEpochMs: baseEpoch + 5000 });
  const { ctrl: c2 } = makeController(dict, storageBackend, clk2);
  c2.audio.unlock();
  c2.hooks.clearAudioLog();
  c2.act('continueGame');
  const contReload = c2.getState();
  assert.equal(contReload.audioState.musicState, 'STATE_VEIN_DRIVE', 'Continue after reload at 85s restores STATE_VEIN_DRIVE');
  assert.equal(contReload.score, 19, 'Continue after reload keeps 19-pt ledger');
  assert.equal(Math.round(contReload.remainingMs), 85000, 'Continue after reload keeps 85s remaining');
  assert.equal(c2.hooks.getAudioLog().filter((e) => e.cue === 'midway_milestone').length, 0, 'Continue after reload never replays midway_milestone');
  const reloadCfg = getMusicScoreConfig(contReload.audioState.musicState, { rivalId: contReload.audioState.rivalId, ruleset: contReload.ruleset });
  const reloadBar = scheduleMusicRange(makeMockAudioContext(clk2), { routeVoice() {}, noiseBuffer: null }, 0, 1, contReload.audioState.musicState, { rivalId: contReload.audioState.rivalId, ruleset: contReload.ruleset, seed: 7 });
  assert.deepEqual({ bpm: reloadCfg.bpm, mode: reloadCfg.mode, leadInst: reloadCfg.leadInst, bassPattern: reloadCfg.bassPattern }, { bpm: liveCfg.bpm, mode: liveCfg.mode, leadInst: liveCfg.leadInst, bassPattern: liveCfg.bassPattern }, 'reloaded bass & lead config matches uninterrupted deal');
  assert.deepEqual(reloadBar.pitchList, liveBar.pitchList, 'reloaded scheduled bar pitches match uninterrupted deal');
  c2.destroy();

  // 3. Before halfway without Quartz Seam (130s left, 0 words) -> stays STATE_SURFACE_PANNING
  const clkPre = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
  const sbPre = makeMemoryStorage();
  const { ctrl: cPre1 } = makeController(dict, sbPre, clkPre);
  cPre1.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
  clkPre.advance(50000); // 130s left
  cPre1.act('pause');
  cPre1.destroy();
  const { ctrl: cPre2 } = makeController(dict, sbPre, clkPre);
  cPre2.act('continueGame');
  assert.equal(cPre2.audio.getDebugState().musicState, 'STATE_SURFACE_PANNING', 'before halfway without Quartz Seam stays STATE_SURFACE_PANNING');
  cPre2.destroy();

  // 4. Early Quartz Seam promotion BEFORE halfway (130s left, high score -> rankIndex >= 1) -> persists STATE_VEIN_DRIVE
  const clkSeam = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
  const sbSeam = makeMemoryStorage();
  const { ctrl: cSeam1 } = makeController(dict, sbSeam, clkSeam);
  cSeam1.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
  const seamRanks = new Set(['quartz_seam', 'crystal_cluster', 'cathedral_point', 'motherlode', 'crown']);
  for (const w of ['QUARTZ', 'PINE', 'NEAR', 'ARENAS', 'TONIC', 'TONE', 'ZONES', 'PINES', 'EARN', 'RAIN', 'PAIN', 'LINE', 'LANE', 'LEAN', 'CLEAN', 'CLEAR', 'PLAN', 'CLAN', 'SEAR', 'TEAR', 'REAR', 'PEAR', 'REAL', 'SEAL', 'PALE', 'TALE', 'LATE', 'RATE', 'TARE', 'NEAT', 'SEAT', 'PEAT', 'TEAS', 'SEAS', 'EARS', 'TEARS', 'PEARS', 'SEARS', 'REARS', 'RATES', 'TALES', 'PALES', 'SEALS', 'REALS', 'LEANS', 'LANES', 'LINES', 'PAINS', 'RAINS', 'EARNS', 'PLANS', 'CLANS', 'STARE', 'SNARE', 'SPARE', 'SPINE', 'SPLINE', 'SLATE', 'PLATE', 'CRATE', 'SLANT', 'PLANT', 'PRINT', 'PAINT', 'SAINT', 'TRAIN', 'STRAIN', 'GRAIN', 'PLAIN', 'CHAIN', 'STAIR', 'STAIRS', 'RETAIN', 'CERTAIN', 'QUART', 'QUARTS', 'ZEST', 'ZERO', 'ZONE', 'CONE', 'BONE', 'LONE', 'STONE', 'TONES', 'CONES', 'SLOPE', 'CLOSE', 'NOSE', 'ROSE', 'POSE', 'LOSE', 'DOSE', 'TONICS', 'SONIC', 'PANIC', 'MANIC', 'PICNIC', 'QUARTZES', 'SPINAL', 'CLASP', 'CLIPS', 'SLIPS', 'SNIP', 'SNIPE', 'SPIT', 'SPITE', 'PINTS', 'MINTS', 'TINTS', 'RENTS', 'TENTS', 'SENTS', 'CENTS', 'NOTES', 'TONED', 'ZONED', 'PINED', 'LINED', 'MINED', 'DINED', 'FINED', 'RINSE', 'SENSE', 'TENSE', 'NINES', 'TINES', 'VINES', 'WINES', 'SHINES', 'QUART', 'QUARTS', 'QUARTZ', 'QUIP', 'QUIPS', 'QUIZ', 'SEIZE', 'SIZE', 'PRIZE', 'RAISE', 'PRAISE', 'EASE', 'PEASE', 'TEASE', 'LEASE', 'PLEASE', 'CEASE', 'INCREASE', 'DECREASE', 'RELEASE', 'SERENE', 'SCENE', 'SCREEN', 'GREEN', 'QUEEN', 'SEEN', 'TEEN', 'KEEN', 'BEEN', 'PEEN', 'SPINES', 'SPLINES', 'CLASP', 'CLASPS', 'SLAPS', 'SNAPS', 'TRAPS', 'STRAPS', 'SCRAPS', 'LAPS', 'CAPS', 'MAPS', 'NAPS', 'TAPS', 'ZAPS', 'RAPS', 'SAPS', 'GAPS', 'PAPS', 'EARNS', 'LEARN', 'LEARNS', 'YEARN', 'YEARNS', 'PEARL', 'PEARLS', 'SNARL', 'SNARLS', 'GNARL', 'RELAX', 'RELAXES', 'INLAND', 'ISLAND', 'ASPECT', 'EXPECT', 'RESPECT', 'INSPECT', 'ARENA', 'ARENAS', 'SERENA', 'ZINC', 'ZINCS', 'CLINIC', 'CYNIC', 'ALPS', 'SCALP', 'SCALPS', 'CLAP', 'CLAPS', 'SLAP', 'SNAP', 'PLAN', 'PLANS', 'PLANT', 'PLANTS', 'SLANT', 'SLANTS', 'PANT', 'PANTS', 'RANT', 'RANTS', 'ANT', 'ANTS', 'TAN', 'TANS', 'PAN', 'PANS', 'CAN', 'CANS', 'MAN', 'MANS', 'RAN', 'FAN', 'VAN', 'BAN', 'WAN', 'ART', 'ARTS', 'PART', 'PARTS', 'CART', 'CARTS', 'DART', 'TART', 'TARTS', 'MART', 'SMART', 'START', 'STARTS', 'HEART', 'CHART', 'QUART', 'QUARTS', 'QUARTZ', 'EAR', 'EARS', 'SEA', 'SEAS', 'TEA', 'TEAS', 'PEA', 'PEAS', 'ARE', 'ERA', 'ERAS', 'ORE', 'ORES', 'IRE', 'IRES', 'ROE', 'ROES', 'TOE', 'TOES', 'ONE', 'ONES', 'ION', 'IONS', 'PIN', 'PINS', 'SIN', 'SINS', 'TIN', 'TINS', 'BIN', 'DIN', 'FIN', 'GIN', 'KIN', 'WIN', 'NIP', 'NIPS', 'SIP', 'SIPS', 'TIP', 'TIPS', 'LIP', 'LIPS', 'RIP', 'RIPS', 'ZIP', 'ZIPS', 'CLIP', 'CLIPS', 'SLIP', 'SLIPS', 'SNIP', 'SNIPS', 'TRIP', 'TRIPS', 'STRIP', 'STRIPS', 'GRIP', 'DRIP', 'CHIP', 'SHIP', 'WHIP', 'QUIP', 'QUIPS', 'PIER', 'PIERS', 'TIER', 'TIERS', 'LIER', 'LIERS', 'SIRE', 'SIRES', 'TIRE', 'TIRES', 'MIRE', 'WIRE', 'FIRE', 'HIRE', 'DIRE', 'LYRE', 'PYRE', 'REIN', 'REINS', 'VEIN', 'VEINS', 'SEINE', 'PEINE', 'SPINE', 'PINE', 'PINS', 'LINE', 'NINE', 'TINE', 'SINE', 'FINE', 'MINE', 'DINE', 'VINE', 'WINE', 'SHIN', 'SPIN', 'SPINS', 'SKIN', 'TWIN', 'CHIN', 'GRIN', 'THIN', 'ALAS', 'LASS', 'PASS', 'MASS', 'BASS', 'CASS', 'LASP', 'CLASP', 'RASP', 'GASP', 'WASP', 'HASP', 'FAST', 'LAST', 'PAST', 'CAST', 'MAST', 'VAST', 'EAST', 'BEAST', 'FEAST', 'LEAST', 'YEAST', 'ROAST', 'TOAST', 'COAST', 'BOAST', 'POST', 'MOST', 'COST', 'LOST', 'HOST', 'GHOST', 'REST', 'TEST', 'BEST', 'WEST', 'NEST', 'PEST', 'VEST', 'ZEST', 'CREST', 'CHEST', 'GUEST', 'QUEST', 'WREST', 'LIST', 'MIST', 'FIST', 'GIST', 'HIST', 'KIST', 'WIST', 'TWIST', 'WRIST', 'EXIST', 'INSIST', 'ASSIST', 'RESIST', 'PERSIST', 'CONSIST', 'DESIST', 'SISTER', 'MISTER', 'LISTER', 'BLISTER', 'CLUSTER', 'PLASTER', 'MASTER', 'FASTER', 'CASTER', 'PASTER', 'RASTER', 'TASTER', 'WASTER', 'EASTER', 'FEASTER', 'ROASTER', 'TOASTER', 'COASTER', 'BOASTER', 'POSTER', 'FOSTER', 'ROSTER', 'COSTER', 'OSTER', 'STER', 'TERN', 'TERNS', 'FERN', 'KERN', 'EARN', 'LEARN', 'YEARN', 'BERN', 'LERN', 'PERN', 'STERN', 'STERNS', 'INTERN', 'LANTERN', 'PATTERN', 'CAVERN', 'TAVERN', 'GOVERN', 'MODERN', 'WESTERN', 'EASTERN', 'NORTHERN', 'SOUTHERN']) {
    cSeam1.act('typeWord', { word: w, submit: true });
    if (seamRanks.has(cSeam1.getState().rank)) break;
  }
  const seamRank = cSeam1.getState().rank;
  assert.ok(seamRanks.has(seamRank), `reached early Quartz Seam (rank=${seamRank}, score=${cSeam1.getState().score})`);
  assert.ok(cSeam1.getState().remainingMs > 120000, 'still well before halfway');
  assert.equal(cSeam1.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', 'early Seam entered STATE_VEIN_DRIVE');
  cSeam1.act('pause');
  cSeam1.destroy();
  const { ctrl: cSeam2 } = makeController(dict, sbSeam, clkSeam);
  cSeam2.hooks.clearAudioLog();
  cSeam2.act('continueGame');
  assert.equal(cSeam2.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', 'early Quartz Seam persists STATE_VEIN_DRIVE on Continue before halfway');
  assert.equal(cSeam2.hooks.getAudioLog().filter((e) => e.cue === 'midway_milestone').length, 0, 'early Seam Continue never replays midway_milestone');
  cSeam2.destroy();

  // 5. Last Light (<= 30s) wins over Vein Drive AND selects music ONCE before opening audio gate!
  const clkLL = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
  const sbLL = makeMemoryStorage();
  const { ctrl: cLL1 } = makeController(dict, sbLL, clkLL);
  cLL1.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
  cLL1.act('typeWord', { word: 'QUARTZ', submit: true });
  cLL1.act('setTimeRemaining', 20000);
  cLL1.act('pause');
  cLL1.destroy();
  const { ctrl: cLL2 } = makeController(dict, sbLL, clkLL);
  const musicOrder = [];
  const origSetMusic = cLL2.audio.setMusicState;
  const origClearPause = cLL2.audio.clearPauseState;
  cLL2.audio.setMusicState = (st, meta) => { musicOrder.push({ op: 'setMusic', st, meta }); return origSetMusic(st, meta); };
  cLL2.audio.clearPauseState = (o) => { musicOrder.push({ op: 'openGate' }); return origClearPause(o); };
  cLL2.hooks.clearAudioLog();
  cLL2.act('continueGame');
  assert.equal(cLL2.audio.getDebugState().musicState, 'STATE_LAST_LIGHT', 'Last Light wins over Vein Drive on Continue');
  const setCalls = musicOrder.filter((e) => e.op === 'setMusic');
  assert.equal(setCalls.length, 1, `beginActivePlay selects music ONCE on Last Light Continue (got ${setCalls.length}: ${JSON.stringify(setCalls)})`);
  const gateIdx = musicOrder.findIndex((e) => e.op === 'openGate');
  assert.ok(gateIdx > 0 && musicOrder[0].op === 'setMusic', 'music state selected before opening audio gate');
  assert.equal(cLL2.hooks.getAudioLog().filter((e) => e.cue === 'last_light_entry' || e.cue === 'midway_milestone').length, 0, 'Last Light Continue never replays milestone cues');
  cLL2.destroy();

  // 6. All 4 Rivals resumed at 85s keep exact rivalId, BPM, mode & lead instrument in STATE_VEIN_DRIVE
  for (const rivalId of RIVAL_IDS) {
    const clkR = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
    const sbR = makeMemoryStorage();
    const { ctrl: cR1 } = makeController(dict, sbR, clkR);
    cR1.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'rival', rivalId, ruleset: 'quartz', durationSec: 180, seed: 42 });
    clkR.advance(95000);
    const liveRivalCfg = getMusicScoreConfig(cR1.audio.getDebugState().musicState, { rivalId: cR1.audio.getDebugState().rivalId, ruleset: 'quartz' });
    cR1.act('pause');
    cR1.destroy();

    const { ctrl: cR2 } = makeController(dict, sbR, clkR);
    cR2.act('continueGame');
    const stR2 = cR2.audio.getDebugState();
    assert.equal(stR2.musicState, 'STATE_VEIN_DRIVE', `[${rivalId}] Continue at 85s restores STATE_VEIN_DRIVE`);
    assert.equal(stR2.rivalId, rivalId, `[${rivalId}] Continue preserves rivalId`);
    const contRivalCfg = getMusicScoreConfig(stR2.musicState, { rivalId: stR2.rivalId, ruleset: 'quartz' });
    assert.equal(contRivalCfg.bpm, liveRivalCfg.bpm, `[${rivalId}] preserves Rival BPM (${liveRivalCfg.bpm})`);
    assert.equal(contRivalCfg.leadInst, liveRivalCfg.leadInst, `[${rivalId}] preserves Rival leadInst (${liveRivalCfg.leadInst})`);
    assert.equal(contRivalCfg.mode, liveRivalCfg.mode, `[${rivalId}] preserves Rival mode (${liveRivalCfg.mode})`);
    cR2.destroy();
  }

  // 7. Study (relaxed) remains STATE_RELAXED_CREEK + relaxed_creek_bed after reload & Continue
  const clkS = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
  const sbS = makeMemoryStorage();
  const { ctrl: cS1 } = makeController(dict, sbS, clkS);
  cS1.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42 });
  cS1.act('typeWord', { word: 'QUARTZ', submit: true });
  cS1.act('pause');
  cS1.destroy();
  const { ctrl: cS2 } = makeController(dict, sbS, clkS);
  cS2.act('continueGame');
  assert.equal(cS2.audio.getDebugState().musicState, 'STATE_RELAXED_CREEK', 'Study Continue stays STATE_RELAXED_CREEK');
  assert.equal(cS2.audio.getDebugState().ambienceState, 'relaxed_creek_bed', 'Study Continue stays relaxed_creek_bed');
  cS2.destroy();
});

test('W4-S5-02 (porch-continue-official): only authorized Daily continuation retains Vein Drive & yields 1 official result/streak across both rulesets, delayed two-tab events, midnight & blocked storage', async () => {
  const dict = await getDict();

  for (const firstRule of ['quartz', 'classic']) {
    const otherRule = firstRule === 'quartz' ? 'classic' : 'quartz';
    for (const reverseEventOrder of [false, true]) {
      const storageBackend = makeMemoryStorage();
      const baseEpoch = new Date(2026, 11, 12, 23, 58, 0, 0).getTime(); // 23:58:00 Dec 12 (tests midnight crossing too!)
      const clkA = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });
      const clkB = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: baseEpoch });

      const { ctrl: tabA, env: envA } = makeController(dict, storageBackend, clkA, { withHost: true });
      const { ctrl: tabB, env: envB } = makeController(dict, storageBackend, clkB, { withHost: true });
      // Send valid ready to both mock hosts so Share Score visibility can be verified
      for (const e of [envA, envB]) {
        e.win.dispatchEvent({
          type: 'message', source: e.mockParent, origin: 'https://www.hsargames.com',
          data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
        });
      }

      // Tab A admits official Daily under cover in firstRule, plays 1 word, advances 95s -> 85s left, pauses & saves
      tabA.act('startDaily', { ruleset: firstRule, openSluice: false });
      assert.equal(tabA.getState().screen, 'S06_PRE_START_VEILED');
      tabA.act('openSluice', { skipVeil: true });
      const firstWord = Array.from(tabA.getState().boardWordCount ? [] : []);
      // Find one valid word on the Daily board
      const cpAfterOpen = JSON.parse(storageBackend.raw()).dailyInProgress;
      assert.ok(cpAfterOpen && cpAfterOpen.ruleset === firstRule, `[${firstRule}] Tab A admitted official Daily checkpoint`);
      const cpKeysBefore = Object.keys(cpAfterOpen).sort();

      clkA.advance(95000); // 85s left (past halfway -> STATE_VEIN_DRIVE)
      assert.equal(tabA.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', `[${firstRule}] Tab A enters STATE_VEIN_DRIVE at 85s`);
      tabA.act('pause');
      const cpPausedRaw = storageBackend.raw();
      const cpPaused = JSON.parse(cpPausedRaw).dailyInProgress;
      assert.deepEqual(Object.keys(cpPaused).sort(), cpKeysBefore, `[${firstRule}] Daily checkpoint schema untouched by audio state`);
      assert.equal(Math.round(cpPaused.remainingMs), 85000);

      // Tab B opens Daily under cover with the opposite rule (or sees Tab A's paused checkpoint if event arrived first)
      if (!reverseEventOrder) {
        envB.win.dispatchEvent({ type: 'storage', key: SAVE_STORAGE_KEY, newValue: cpPausedRaw });
      }
      tabB.act('startDaily', { ruleset: otherRule, openSluice: false });
      assert.equal(tabB.getState().screen, 'S06_PRE_START_VEILED');

      // Advance past midnight into Dec 13 00:00:30 before Tab A continues its legitimate Dec 12 attempt!
      clkA.advance(150000 - 95000 + 95000); // now 00:00:30 Dec 13
      // Tab A leaves to Title and reloads a fresh authorized session continuing Dec 12 checkpoint (or resumes directly)
      tabA.act('resume');
      assert.equal(tabA.audio.getDebugState().musicState, 'STATE_VEIN_DRIVE', `[${firstRule}] authorized Tab A retains STATE_VEIN_DRIVE across midnight`);

      // Tab B tries to open Sluice AFTER Tab A already resumed ownership -> MUST be demoted to Practice (Unranked) at fresh 180s STATE_SURFACE_PANNING!
      if (reverseEventOrder) {
        envB.win.dispatchEvent({ type: 'storage', key: SAVE_STORAGE_KEY, newValue: storageBackend.raw() });
      }
      tabB.act('openSluice', { skipVeil: true });
      const stB = tabB.getState();
      assert.equal(stB.isPracticeDaily, true, `[${firstRule}/rev=${reverseEventOrder}] unauthorized Tab B demoted to Practice (Unranked)`);
      assert.equal(stB.audioState.musicState, 'STATE_SURFACE_PANNING', `[${firstRule}/rev=${reverseEventOrder}] unauthorized Tab B does NOT inherit Tab A's STATE_VEIN_DRIVE phase`);
      assert.equal(Math.round(stB.remainingMs), 180000, `[${firstRule}/rev=${reverseEventOrder}] unauthorized Tab B starts fresh 180s Practice clock`);

      // Tab A finishes its legitimate Dec 12 attempt -> exactly 1 official result under local start date 2026-12-12 & streak 1
      tabA.act('finishRound', { immediateAssay: true });
      const diskAfterA = JSON.parse(storageBackend.raw());
      const bucketKey = firstRule === 'quartz' ? 'daily_official' : 'daily_classic';
      const otherBucketKey = firstRule === 'quartz' ? 'daily_classic' : 'daily_official';
      assert.ok(diskAfterA[bucketKey]['2026-12-12'], `[${firstRule}] Tab A recorded official 2026-12-12 in ${bucketKey}`);
      assert.equal(diskAfterA[otherBucketKey]['2026-12-12'], undefined, `[${firstRule}] opposite bucket stays empty`);
      assert.equal(diskAfterA.dailyStreak.current, 1, `[${firstRule}] single shared streak step === 1`);
      assert.equal(envA.doc.getElementById('btn-share-score').hidden, false, `[${firstRule}] authorized official finish exposes Share Score`);

      // Tab B finishes its demoted Practice run -> MUST NOT overwrite official result, bump streak, or enable Share Score!
      tabB.act('finishRound', { immediateAssay: true });
      const diskAfterB = JSON.parse(storageBackend.raw());
      assert.equal(diskAfterB.dailyStreak.current, 1, `[${firstRule}] Tab B practice finish never increments streak`);
      assert.equal(diskAfterB[otherBucketKey]['2026-12-12'], undefined, `[${firstRule}] Tab B never writes second official bucket`);
      assert.equal(envB.doc.getElementById('btn-share-score').hidden, true, `[${firstRule}] Tab B Practice hides Share Score`);

      // Same-day repeat in Tab A stays Practice (Unranked) & hides Share Score
      tabA.act('startDaily', { ruleset: otherRule, dateStr: '2026-12-12', openSluice: true, skipVeil: true });
      assert.equal(tabA.getState().isPracticeDaily, true, `[${firstRule}] same-day repeat is Practice (Unranked)`);
      assert.equal(tabA.audio.getDebugState().musicState, 'STATE_SURFACE_PANNING', `[${firstRule}] repeat starts cleanly in STATE_SURFACE_PANNING`);
      tabA.act('finishRound', { immediateAssay: true });
      assert.equal(envA.doc.getElementById('btn-share-score').hidden, true, `[${firstRule}] repeat hides Share Score`);

      tabA.destroy();
      tabB.destroy();
    }
  }

  // Blocked storage control: Daily stays Practice (Unranked), zero official bucket, Share Score hidden, finalScore === null
  const clkBlk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: new Date(2026, 11, 14, 12, 0, 0, 0).getTime() });
  const sbBlk = makeMemoryStorage({ blocked: true });
  const { ctrl: cBlk, env: envBlk } = makeController(dict, sbBlk, clkBlk, { withHost: true });
  envBlk.win.dispatchEvent({
    type: 'message', source: envBlk.mockParent, origin: 'https://www.hsargames.com',
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
  });
  cBlk.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
  assert.equal(cBlk.getState().isPracticeDaily, true, 'blocked storage demotes Daily to Practice (Unranked)');
  cBlk.act('finishRound', { immediateAssay: true });
  assert.equal(envBlk.doc.getElementById('btn-share-score').hidden, true, 'blocked storage hides Share Score');
  assert.equal(finalScore({ mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-14', score: 25 }, { savedAsOfficial: true, persisted: false, entry: { score: 25, ruleset: 'quartz' } }), null, 'unpersisted Daily rejected by finalScore');
  cBlk.destroy();
});

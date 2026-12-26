// W3-B07 (W4-S5-01 & merged W4-S1-10, W4-S2-13, W4-S3-11, W4-S4-07, W6-S6-16)
// Node Guard Suite covering:
// - Per-generation cancellable music submixes (plainGain / stringGain) & ambience submix
// - Hard cut <= 15 ms on pause, hidden, mute, settlement, replay & invalidation
// - Common-beat within-round transitions (Surface -> Vein Drive -> Last Light) + early-pause cut
// - Settlement cut through 650 ms (full) / 180 ms (reduced) S09 expiry dwell -> Assay -> Replay
// - Host overlay quiescence across stray pageshow / visibilitychange & spoofed closed messages
// - Persisted independent settings, zero pre-gesture audio, standalone/file negative control

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAudioEngine } from '../src/js/audio.js';
import { AUDIO } from '../src/js/config.js';
import { createGameController } from '../src/js/main.js';
import { loadDict } from '../src/js/dict.js';
import { findBestPathForWord, solveBoard } from '../src/js/board.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { SAVE_STORAGE_KEY } from '../src/js/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

function makeParam(initial = 1) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push({ op: 'set', v, t }); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'lin', v, t }); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'exp', v, t }); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push({ op: 'target', v, t, tc }); },
    cancelScheduledValues(t) { events.push({ op: 'cancel', t }); },
    cancelAndHoldAtTime(t) { events.push({ op: 'cancelAndHold', t }); },
  };
}

function createInstrumentedAudioContext(clk = null) {
  const sources = [];
  const gainNodes = [];
  const convolvers = [];
  const baseMs = clk ? clk.now() : 0;
  let manualNow = 1.0;

  function makeNode(kind, extra = {}) {
    return {
      kind,
      connections: [],
      disconnected: false,
      connect(dest) {
        this.connections.push(dest);
        return dest;
      },
      disconnect() {
        this.disconnected = true;
      },
      ...extra,
    };
  }

  const ctx = {
    get currentTime() {
      return clk ? Number((1.0 + Math.max(0, clk.now() - baseMs) / 1000).toFixed(6)) : manualNow;
    },
    advance(sec) {
      if (clk) clk.advance(Math.round(sec * 1000));
      else manualNow = Number((manualNow + sec).toFixed(6));
    },
    state: 'running',
    sampleRate: 44100,
    destination: makeNode('destination'),
    sources,
    gainNodes,
    convolvers,
    suspendCalls: 0,
    resumeCalls: 0,
    closeCalls: 0,
    suspend() {
      this.suspendCalls++;
      this.state = 'suspended';
      return Promise.resolve();
    },
    resume() {
      this.resumeCalls++;
      this.state = 'running';
      return Promise.resolve();
    },
    close() {
      this.closeCalls++;
      this.state = 'closed';
      return Promise.resolve();
    },
    createGain() {
      const g = makeNode('gain', { gain: makeParam(1) });
      gainNodes.push(g);
      return g;
    },
    createBiquadFilter() {
      return makeNode('biquad', {
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        gain: makeParam(0),
      });
    },
    createDynamicsCompressor() {
      return makeNode('compressor', {
        threshold: makeParam(-12),
        knee: makeParam(12),
        ratio: makeParam(4),
        attack: makeParam(0.005),
        release: makeParam(0.1),
      });
    },
    createWaveShaper() {
      return makeNode('waveshaper', { curve: null, oversample: 'none' });
    },
    createConvolver() {
      const cv = makeNode('convolver', { buffer: null, normalize: true });
      convolvers.push(cv);
      return cv;
    },
    createStereoPanner() {
      return makeNode('panner', { pan: makeParam(0) });
    },
    createBuffer(ch, len, sr) {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return {
        numberOfChannels: ch,
        length: len,
        sampleRate: sr,
        duration: len / sr,
        getChannelData(i) { return chans[i]; },
      };
    },
    createOscillator() {
      const rec = makeNode('osc', {
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        startSec: null,
        stopSec: null,
        stopCalls: [],
        start(t = ctx.currentTime) { this.startSec = t; },
        stop(t = ctx.currentTime) { this.stopSec = t; this.stopCalls.push(t); },
      });
      sources.push(rec);
      return rec;
    },
    createBufferSource() {
      const rec = makeNode('buf', {
        buffer: null,
        loop: false,
        startSec: null,
        stopSec: null,
        stopCalls: [],
        start(t = ctx.currentTime) { this.startSec = t; },
        stop(t = ctx.currentTime) { this.stopSec = t; this.stopCalls.push(t); },
      });
      sources.push(rec);
      return rec;
    },
  };
  return ctx;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    raw(k = SAVE_STORAGE_KEY) { return map.has(k) ? map.get(k) : null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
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
    'btn-drawer-scores', 'btn-share-score', 'share-score-value', 'btn-s06-latch', 'btn-s06-back',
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
    'btn-modes-start', 'set-sfx-range', 'set-music-range', 'set-ambience-range', 'set-sfx-val', 'set-music-val', 'set-ambience-val',
  ]) {
    doc.body.appendChild(createEl(id.endsWith('-range') ? 'input' : id.startsWith('btn-') ? 'button' : 'div', id));
  }
  const posted = [];
  const mockParent = { postMessage(data, origin) { posted.push({ data, origin, tMs: clock.now() }); } };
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

function makeEngine(opts = {}) {
  const clk = createVirtualClock({ mode: CLOCK_MODES.MANUAL, now: 1000, epochMs: Date.UTC(2026, 11, 12, 18, 0, 0) });
  const ctx = createInstrumentedAudioContext();
  const intervals = new Map();
  let nextInt = 1;
  const listeners = { win: {}, doc: {} };
  const win = {
    addEventListener(ev, fn) { (listeners.win[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { listeners.win[ev] = (listeners.win[ev] || []).filter((f) => f !== fn); },
    dispatch(ev) { for (const fn of (listeners.win[ev] || [])) fn({ type: ev }); },
  };
  const doc = {
    hidden: false,
    addEventListener(ev, fn) { (listeners.doc[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { listeners.doc[ev] = (listeners.doc[ev] || []).filter((f) => f !== fn); },
    dispatch(ev) { for (const fn of (listeners.doc[ev] || [])) fn({ type: ev }); },
  };
  const logs = [];
  const engine = createAudioEngine({
    clock: clk,
    window: win,
    document: doc,
    createAudioContext: () => ctx,
    setInterval(fn, ms) {
      const id = nextInt++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    onLog(ev, meta) {
      logs.push({ ev, ...meta });
    },
    ...opts,
  });
  return {
    ctx,
    clk,
    win,
    doc,
    logs,
    intervals,
    engine,
    pumpAll() {
      for (const { fn } of intervals.values()) fn();
    },
  };
}

function makeController(dict, opts = {}) {
  const clk = opts.clock || createVirtualClock({ mode: CLOCK_MODES.MANUAL, now: 1000, epochMs: Date.UTC(2026, 11, 12, 18, 0, 0) });
  const storageBackend = opts.storage || makeMemoryStorage();
  const env = makeMinimalDom(clk, { withHost: Boolean(opts.withHost) });
  const ctx = createInstrumentedAudioContext(clk);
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
    createAudioContext: () => ctx,
    syncBoot: true,
    deferRenderer: false,
  });
  return { ctrl, clk, storageBackend, env, ctx };
}

test('W4-S5-01 [porch-cut-queued-attacks / stone_music_pause / w4s2 / w4s3 / qs_adsr_covered_mix / wf4-live-quiet-return / qs6qa-silence-tail]: cancellable per-generation music submix cuts future attacks, fades <= 15ms, keeps latch & auditions isolated, stays silent on hidden->visible while paused, and rebases cleanly on resume', () => {
  const { ctx, clk, engine, pumpAll } = makeEngine({ musicVolume: 0.55, sfxVolume: 0.75, ambienceVolume: 0.55 });
  engine.unlock();
  engine.setMusicState('STATE_LAST_LIGHT', { rivalId: null, ruleset: 'quartz', rebase: true });
  engine.setAmbience('active_sluice');

  const beforePause = engine.getDebugState();
  assert.equal(beforePause.musicState, 'STATE_LAST_LIGHT');
  assert.ok(beforePause.musicGenId >= 1, 'active music generation must expose a positive musicGenId');
  assert.ok(beforePause.activeMusicVoiceCount > 0, 'bar 0 must schedule live music voices');

  const genBefore = beforePause.musicGenId;
  const bar0Sources = ctx.sources.slice();
  const futureBeforePause = bar0Sources.filter((s) => s.startSec > ctx.currentTime + 0.10);
  assert.ok(futureBeforePause.length > 0, 'bar 0 must have future-scheduled attacks beyond +100ms');

  // Advance +100ms into bar 0, then pause!
  ctx.advance(0.10);
  clk.advance(100);
  const pauseAtSec = ctx.currentTime;
  const srcCountBeforePause = ctx.sources.length;
  engine.suspendForPause('manual');

  const afterPause = engine.getDebugState();
  assert.equal(afterPause.paused, true);
  assert.equal(afterPause.schedulerActive, false);
  assert.equal(afterPause.scheduledFutureMusicCount, 0, 'zero future music attacks may remain scheduled after pause');
  assert.ok(afterPause.retiredMusicGenCount >= 1, 'pausing must retire the live music generation submix');
  assert.equal(afterPause.nextBarIndex, 0, 'hard retirement on pause must rebase nextBarIndex to 0');
  assert.ok(afterPause.lastRetireFadeMs > 0 && afterPause.lastRetireFadeMs <= AUDIO.suspendRampMs, 'retire fade must finish within <= 15ms');

  // Every previously scheduled future source MUST be stopped at pauseAtSec and disconnected immediately
  for (const s of futureBeforePause) {
    assert.ok(s.disconnected, `future music source starting at ${s.startSec}s must be disconnected on pause`);
    assert.ok(s.stopSec !== null && s.stopSec <= pauseAtSec + 0.001, `future music source must be stopped at pauseAtSec (${pauseAtSec}), got ${s.stopSec}`);
  }
  // Every already-sounding music source from bar 0 must stop within <= 15ms + 3ms safety margin
  for (const s of bar0Sources) {
    if (s.startSec <= pauseAtSec && s.stopSec > pauseAtSec) {
      assert.ok(s.stopSec <= pauseAtSec + 0.018, `sounding bar-0 source stop ${s.stopSec}s must be within <= 15ms of pauseAtSec ${pauseAtSec}s`);
    }
  }

  // Verify the manual pause latch (sluice_veil_pause_shut) still fired dry on pause
  const latchSources = ctx.sources.slice(srcCountBeforePause);
  assert.ok(latchSources.length > 0, 'manual pause must still emit intentional sluice_veil_pause_shut latch');

  // Requested slider auditions while visibly paused MUST still sound dry, separate from retired generation
  const beforeAudCount = ctx.sources.length;
  const audMusic = engine.playSliderAudition('music');
  const audSfx = engine.playSliderAudition('sfx');
  const audAmb = engine.playSliderAudition('ambience');
  assert.equal(audMusic.played, true, 'music slider audition must still play while visibly paused');
  assert.equal(audSfx.played, true, 'sfx slider audition must still play while visibly paused');
  assert.equal(audAmb.played, true, 'ambience slider audition must still play while visibly paused');
  assert.ok(ctx.sources.length > beforeAudCount, 'slider auditions must emit new dry sources');

  // Hold through a full bar (> 2.4s), hide, wait past suspension, return while STILL paused
  const srcBeforeHide = ctx.sources.length;
  engine.suspendForHidden('hidden');
  clk.advance(50);
  ctx.advance(0.05);
  assert.equal(ctx.state, 'suspended', 'AudioContext must suspend after hidden fade');
  ctx.advance(2.6);
  clk.advance(2600);
  engine.resumeFromVisible('visible');
  pumpAll();
  const afterVisibleWhilePaused = engine.getDebugState();
  assert.equal(afterVisibleWhilePaused.paused, true);
  assert.equal(afterVisibleWhilePaused.schedulerActive, false);
  assert.equal(ctx.sources.length, srcBeforeHide, 'returning from hidden while paused must schedule ZERO new sources');

  // Explicit resume starts ONE clean phrase in a new music generation with zero backlog
  ctx.advance(0.1);
  clk.advance(100);
  const srcBeforeResume = ctx.sources.length;
  engine.resumeFromPause('manual');
  const afterResume = engine.getDebugState();
  assert.equal(afterResume.paused, false);
  assert.equal(afterResume.schedulerActive, true);
  assert.ok(afterResume.musicGenId > genBefore, 'explicit resume must allocate a fresh musicGenId');
  assert.equal(afterResume.nextBarIndex, 1, `explicit resume should schedule exactly one fresh bar (nextBarIndex=1), got ${afterResume.nextBarIndex}`);
  assert.ok(ctx.sources.length > srcBeforeResume, 'explicit resume must schedule fresh phrase voices');

  // Mute suppresses all output immediately and leaves zero future music scheduled
  engine.setMuted(true);
  const afterMute = engine.getDebugState();
  assert.equal(afterMute.muted, true);
  assert.equal(afterMute.schedulerActive, false);
  assert.equal(afterMute.scheduledFutureMusicCount, 0);
  assert.equal(engine.playSliderAudition('music').played, false, 'muted state must suppress even slider auditions');

  engine.destroy();
});

test('W4-S5-01 [common-beat transition]: Surface -> Vein Drive -> Last Light aligns to next common beat without overlapping old+new attacks, and early Pause before cutSec kills pending retiring gen <= 15ms', () => {
  const { ctx, engine } = makeEngine({ musicVolume: 0.55 });
  engine.unlock();
  engine.setMusicState('STATE_SURFACE_PANNING', { rivalId: null, ruleset: 'quartz', rebase: true });
  const gen1 = engine.getDebugState().musicGenId;
  const surfaceSources = ctx.sources.slice();

  // Advance 120ms into bar 0 (100 BPM -> beatSec = 0.6s, origin = 1.02s, next common beat = 1.62s)
  ctx.advance(0.12);
  const switchAt = ctx.currentTime;
  engine.setMusicState('STATE_VEIN_DRIVE', { rivalId: null, ruleset: 'quartz' });
  const afterVein = engine.getDebugState();
  assert.equal(afterVein.lastTransitionMode, 'common_beat', 'within-round Surface -> Vein Drive must transition on a common beat');
  assert.ok(Number.isFinite(afterVein.lastTransitionCutSec), 'common-beat transition must record cutSec');
  assert.ok(afterVein.lastTransitionCutSec >= switchAt + 0.02, 'cutSec must be >= now + 20ms');
  assert.ok(afterVein.musicGenId > gen1, 'transition must rotate to a new musicGenId');

  // Every old Surface voice scheduled at or after cutSec must ALREADY be stopped & disconnected
  const cutSec = afterVein.lastTransitionCutSec;
  for (const s of surfaceSources) {
    if (s.startSec >= cutSec - 1e-6) {
      assert.ok(s.disconnected, `old Surface voice at ${s.startSec}s >= cutSec ${cutSec}s must be disconnected immediately`);
      assert.ok(s.stopSec <= switchAt + 0.001, `old Surface voice after cutSec must stop immediately at ${switchAt}s`);
    }
  }

  // Hit Pause BEFORE cutSec -> pending retiring gen MUST be cut within <= 15ms of pauseAt!
  ctx.advance(0.05);
  const pauseAt = ctx.currentTime;
  assert.ok(pauseAt < cutSec, 'test setup must pause prior to pending common-beat cutSec');
  engine.suspendForPause('manual');
  for (const s of surfaceSources) {
    if (s.startSec > pauseAt + 1e-6) {
      assert.ok(s.disconnected, 'early pause before cutSec must disconnect any remaining future source of the retiring gen');
    } else if (s.stopSec > pauseAt) {
      assert.ok(s.stopSec <= pauseAt + 0.018, `early pause before cutSec must cap sounding retiring gen stop to <= 15ms (${s.stopSec} vs ${pauseAt})`);
    }
  }
  engine.destroy();
});

test('W4-S5-01 [porch-release-to-assay]: 5-min Solo & Rival Mercer expiry immediately cuts outgoing Last Light through 650ms / 180ms S09 dwell, resolves once, enters Assay cleanly, and rebases on Replay and early finish', async () => {
  const dict = await getDict();
  for (const motion of ['full', 'reduced']) {
    for (const modeCfg of [
      { label: 'solo5m', act: 'startSolo', args: { gridSize: 4, durationSec: 300, ruleset: 'quartz', seed: 11, skipVeil: true } },
      { label: 'rivalMercer', act: 'startRival', args: { rivalId: 'mercer', gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 17, skipVeil: true } },
    ]) {
      const { ctrl, clk, ctx } = makeController(dict);
      ctrl.hooks.act('setMotion', motion);
      ctrl.audio.unlock();
      ctrl.hooks.act(modeCfg.act, modeCfg.args);
      assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');

      // Jump to Last Light (10s left) so Last Light bar is live & queued
      ctrl.hooks.act('setTimeRemaining', 10000);
      assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_LAST_LIGHT');
      const llGen = ctrl.audio.getDebugState().musicGenId;
      const llSources = ctx.sources.slice();
      assert.ok(llSources.some((s) => s.startSec > ctx.currentTime + 0.15), `${modeCfg.label}/${motion}: Last Light must have future attacks queued`);

      // Expire on beat 1 -> enters S09_EXPIRY_AUTO_COMMIT (650ms full / 180ms reduced)
      clk.advance(100);
      const expAudioSec = ctx.currentTime;
      ctrl.hooks.clearAudioLog();
      ctrl.hooks.act('finishRound', { immediateAssay: false });

      assert.equal(ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', `${modeCfg.label}/${motion}: must enter S09 dwell`);
      const midAudio = ctrl.audio.getDebugState();
      assert.equal(midAudio.settlementCut, true, `${modeCfg.label}/${motion}: settlementCut must be true immediately on expiry`);
      assert.equal(midAudio.schedulerActive, false, `${modeCfg.label}/${motion}: music scheduler must stop immediately on expiry`);
      assert.equal(midAudio.scheduledFutureMusicCount, 0, `${modeCfg.label}/${motion}: zero Last Light attacks may remain scheduled during S09 dwell`);

      for (const s of llSources) {
        if (s.startSec > expAudioSec + 1e-6) {
          assert.ok(s.disconnected, `${modeCfg.label}/${motion}: future Last Light voice must be disconnected at expiry`);
          assert.ok(s.stopSec <= expAudioSec + 0.001, `${modeCfg.label}/${motion}: future Last Light voice must stop at expiry`);
        }
      }

      const resolveCount = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'round_end_resolve').length;
      assert.equal(resolveCount, 1, `${modeCfg.label}/${motion}: round_end_resolve must fire exactly once`);

      // Advance dwell (650ms full / 180ms reduced) -> enters S10_ASSAY_BEAT1_2_SUMMARY cleanly
      const dwellMs = motion === 'reduced' ? 180 : 650;
      clk.advance(dwellMs + 20);
      assert.equal(ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
      const assayAudio = ctrl.audio.getDebugState();
      assert.equal(assayAudio.settlementCut, false, 'entering Assay must clear settlementCut');
      assert.equal(assayAudio.musicState, 'STATE_ASSAY_RESOLUTION');
      assert.equal(assayAudio.musicMeta.rivalId, null, 'Assay must not inherit Rival urgency/BPM');
      assert.ok(assayAudio.musicGenId > llGen, 'Assay must start a fresh music generation');
      assert.equal(assayAudio.nextBarIndex, 1, 'Assay must rebase at bar 0 (nextBarIndex=1 after initial bar)');

      // Replay as soon as permitted -> cuts Assay immediately and opens fresh round at Surface Panning
      const assaySources = ctx.sources.slice();
      clk.advance(50);
      const replayAudioSec = ctx.currentTime;
      ctrl.hooks.act('replay');
      const afterReplay = ctrl.audio.getDebugState();
      assert.equal(afterReplay.musicState, 'STATE_SURFACE_PANNING', 'Replay must start fresh Surface Panning arrangement');
      assert.ok(afterReplay.musicGenId > assayAudio.musicGenId, 'Replay must advance musicGenId');
      for (const s of assaySources) {
        if (s.startSec > replayAudioSec + 1e-6) {
          assert.ok(s.disconnected, 'Replay must disconnect outgoing future Assay voices');
        }
      }

      // Early finish from Pause -> immediate Assay, resolved once, zero stale play music
      ctrl.hooks.act('setTimeRemaining', 12000);
      ctrl.hooks.act('pause');
      assert.equal(ctrl.audio.getDebugState().paused, true);
      ctrl.hooks.clearAudioLog();
      ctrl.hooks.act('finishRound', { immediateAssay: true });
      assert.equal(ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
      assert.equal(ctrl.audio.getDebugState().paused, false);
      assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_ASSAY_RESOLUTION');
      assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.cue === 'round_end_resolve').length, 1);

      ctrl.destroy();
    }
  }
});

test('W4-S5-01 [porch-host-quiescence / qs_adsr_settings_survive]: host overlay stays quiescent even across pageshow/visibilitychange and spoofed closed messages; valid closed restores focus without resuming or altering stored settings', async () => {
  const dict = await getDict();
  const sharedStorage = makeMemoryStorage();
  const { ctrl, clk, env, ctx } = makeController(dict, { storage: sharedStorage, withHost: true });
  try {
    // No pre-gesture playback
    assert.equal(ctrl.audio.getDebugState().unlocked, false);
    assert.equal(ctx.sources.length, 0, 'must not play audio before user gesture');

    // Verify hello sent to parent
    assert.equal(env.posted.length, 1);
    assert.equal(env.posted[0].data.channel, 'hsg-scores-v1');
    assert.equal(env.posted[0].data.type, 'hello');

    // Parent responds with valid ready
    env.win.dispatchEvent({
      type: 'message',
      source: env.mockParent,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
    });

    // Unlock audio and persist custom separate volumes via real Settings sliders
    ctrl.audio.unlock();
    const sfxSlider = env.doc.getElementById('set-sfx-range');
    sfxSlider.value = '40';
    sfxSlider.dispatchEvent({ type: 'input' });
    const musSlider = env.doc.getElementById('set-music-range');
    musSlider.value = '65';
    musSlider.dispatchEvent({ type: 'input' });
    const ambSlider = env.doc.getElementById('set-ambience-range');
    ambSlider.value = '30';
    ambSlider.dispatchEvent({ type: 'input' });
    assert.equal(ctrl.audio.getDebugState().sfxVolume, 0.4);
    assert.equal(ctrl.audio.getDebugState().musicVolume, 0.65);
    assert.equal(ctrl.audio.getDebugState().ambienceVolume, 0.3);

    // Open More Modes (S03) and click High Scores (#btn-drawer-scores)
    env.doc.getElementById('btn-more-modes').click();
    assert.equal(ctrl.hooks.getState().screen, 'S03_MODE_RIVAL_DRAWER');
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-drawer-scores').click();
    assert.equal(env.posted.at(-1).data.type, 'open');
    assert.equal(ctrl.audio.getDebugState().hostQuiet, true, 'opening host High Scores must set hostQuiet=true');
    assert.equal(ctrl.audio.getDebugState().hidden, true, 'hostQuiet must mark engine hidden=true');
    assert.equal(ctrl.audio.getDebugState().schedulerActive, false, 'music scheduler must halt under host overlay');
    assert.equal(ctrl.hooks.getAudioLog().some((e) => e.cue === 'assay_outcome_win'), false, 'no victory cue on open');

    // CRITICAL: stray pageshow or visibilitychange (visible) while host overlay is open MUST NOT un-silence audio!
    const srcWhileHostOpen = ctx.sources.length;
    env.win.dispatchEvent({ type: 'pageshow' });
    env.doc.hidden = false;
    env.doc.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(ctrl.audio.getDebugState().hostQuiet, true, 'pageshow/visibilitychange must not clear hostQuiet');
    assert.equal(ctrl.audio.getDebugState().hidden, true, 'audio must remain hidden while host overlay is open');
    assert.equal(ctrl.audio.getDebugState().schedulerActive, false);
    assert.equal(ctx.sources.length, srcWhileHostOpen, 'zero sources may start on pageshow while host overlay is open');

    // Spoofed / wrong-origin / malformed / sibling closed messages are ignored
    env.win.dispatchEvent({ type: 'message', source: env.mockParent, origin: 'https://evil.example', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
    env.win.dispatchEvent({ type: 'message', source: {}, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
    env.win.dispatchEvent({ type: 'message', source: env.mockParent, origin: 'https://www.hsargames.com', data: 'bad' });
    assert.equal(ctrl.audio.getDebugState().hostQuiet, true, 'invalid closed messages must not clear hostQuiet');

    // Valid closed restores focus to #btn-drawer-scores and clears hostQuiet without changing volumes
    env.win.dispatchEvent({
      type: 'message',
      source: env.mockParent,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
    });
    assert.equal(ctrl.audio.getDebugState().hostQuiet, false);
    assert.equal(env.doc.activeElement, env.doc.getElementById('btn-drawer-scores'), 'valid closed must restore trigger focus');
    assert.equal(ctrl.audio.getDebugState().sfxVolume, 0.4);
    assert.equal(ctrl.audio.getDebugState().musicVolume, 0.65);

    // Settle a real non-synthetic Rival match (via replayCurrent) so scores.finish exposes Share Score
    ctrl.hooks.act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 11, skipVeil: true });
    ctrl.hooks.act('replay');
    assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.hooks.getState().mode, 'rival');

    // Claim one valid word on the board so we have a real net score
    const stPlay = ctrl.hooks.getState();
    const solved = solveBoard(stPlay.faces, dict, { gridSize: stPlay.gridSize });
    const solvedList = Array.isArray(solved)
      ? solved
      : Array.isArray(solved?.words)
        ? solved.words
        : solved?.words instanceof Map
          ? [...solved.words.keys()]
          : solved instanceof Map
            ? [...solved.keys()]
            : Object.keys(solved?.words || solved || {});
    const word = solvedList.find((w) => typeof w === 'string' && w.length >= 4);
    if (word) {
      const found = findBestPathForWord(stPlay.faces, word, { gridSize: stPlay.gridSize, veinIndices: stPlay.veinIndices, ruleset: stPlay.ruleset, rotation: 0 });
      if (found) ctrl.hooks.act('tracePath', { path: found.path, submit: true });
    }
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    clk.advance(5000);
    const shareBtn = env.doc.getElementById('btn-share-score');
    assert.equal(shareBtn.hidden, false, 'settled eligible Rival summary must expose Share Score');

    // Activate Share Score -> sends net points + runId, quiets audio, no victory cue
    ctrl.hooks.clearAudioLog();
    shareBtn.click();
    const shareMsg1 = env.posted.at(-1).data;
    assert.equal(shareMsg1.type, 'share');
    assert.equal(shareMsg1.board, 'rival');
    assert.equal(shareMsg1.value, ctrl.hooks.getState().rivalSettlement.playerNetScore, 'Rival share must send net points only');
    assert.ok(typeof shareMsg1.runId === 'string' && shareMsg1.runId.length > 0);
    assert.equal(ctrl.audio.getDebugState().hostQuiet, true);
    assert.equal(ctrl.hooks.getAudioLog().some((e) => e.cue === 'assay_outcome_win'), false, 'no victory cue on share');

    // Duplicate click while open is ignored (one deliberate share per activation)
    const postedCountWhileOpen = env.posted.length;
    shareBtn.click();
    assert.equal(env.posted.length, postedCountWhileOpen, 'only one deliberate share per activation');

    // Cancel (valid closed) -> focus restored to shareBtn, retry keeps EXACT same runId
    env.win.dispatchEvent({
      type: 'message',
      source: env.mockParent,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
    });
    assert.equal(env.doc.activeElement, shareBtn);
    shareBtn.click();
    const shareMsg2 = env.posted.at(-1).data;
    assert.equal(shareMsg2.type, 'share');
    assert.equal(shareMsg2.runId, shareMsg1.runId, 'retry share must keep identical runId');
    assert.equal(shareMsg2.value, shareMsg1.value);
  } finally {
    ctrl.destroy();
  }

  // Standalone / file: negative control — zero postMessage calls, persisted volumes survive reload
  const fileCtrl = makeController(dict, { storage: sharedStorage, withHost: false });
  try {
    assert.equal(fileCtrl.env.posted.length, 0, 'file:// standalone control must never post scores messages');
    assert.equal(fileCtrl.ctrl.audio.getDebugState().sfxVolume, 0.4, 'persisted sfxVolume must survive reload');
    assert.equal(fileCtrl.ctrl.audio.getDebugState().musicVolume, 0.65, 'persisted musicVolume must survive reload');
    assert.equal(fileCtrl.ctrl.audio.getDebugState().ambienceVolume, 0.3, 'persisted ambienceVolume must survive reload');
  } finally {
    fileCtrl.ctrl.destroy();
  }
});

// Regression guard for carried after-W3-B06 timber-lid-surface WebGL 3D expiry:
// Per WF-4 CONTRACT.md ("The clock resumes with the first visible playable frame"),
// resumeRound() must render the unveiled playable frame BEFORE calling scheduler.resume()
// so synchronous resize/render latency never drains the player's round clock under cover.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

const FIXTURE_4X4 = Object.freeze([
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
]);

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

function makeMinimalDom(clock) {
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
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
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
    'btn-share-score', 'share-score-value', 'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-pip',
    'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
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
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: { protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', search: '' },
    crypto: { randomUUID: () => '11111111-2222-4333-8444-555555555555' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    navigator: { userAgent: 'Mozilla/5.0' },
  };
  win.parent = win;
  return { doc, win };
}

test('resumeRound resumes RoundClockScheduler only after first visible playable frame renders (0 ms lost to synchronous render latency)', async () => {
  const dict = await loadDict(DICT_B64_TEXT);
  let wallMs = 5000;
  const clk = createVirtualClock({
    mode: CLOCK_MODES.REALTIME,
    perfNow: () => wallMs,
    wallEpochNow: () => 1765540800000 + wallMs,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  const env = makeMinimalDom(clk);
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    syncBoot: true,
    deferRenderer: false,
  });

  ctrl.act('setMotion', 'reduced');
  ctrl.act('setForcedBoard', {
    faces: [...FIXTURE_4X4],
    veinIndices: [1, 10],
    gridSize: 4,
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    seed: 606,
  });
  ctrl.act('setTimeRemaining', 15000);
  ctrl.act('pause');
  const remWhilePaused = ctrl.scheduler.getRemainingMs();
  assert.equal(remWhilePaused, 15000, 'paused at exact 15000 ms');

  // Simulate a slow synchronous 4,800 ms resize+render inside resumeRound() (e.g. SwiftShader WebGL)
  const origResize = ctrl.renderer.resize;
  const origRenderFrame = ctrl.renderer.renderFrame;
  let pausedDuringRender = null;
  let extraRenderFrames = 0;
  ctrl.renderer.resize = (...args) => {
    pausedDuringRender = ctrl.scheduler.isPaused();
    wallMs += 4800;
    return origResize(...args);
  };
  ctrl.renderer.renderFrame = (...args) => {
    extraRenderFrames++;
    return origRenderFrame(...args);
  };

  wallMs += 2000; // time spent paused under the lid
  ctrl.act('resume');

  assert.equal(pausedDuringRender, true, 'scheduler must still be paused while first visible playable frame renders');
  assert.equal(extraRenderFrames, 0, 'resumeRound does not queue a redundant second synchronous renderFrame() after syncLayoutAll({ immediate: true })');
  assert.equal(ctrl.scheduler.isPaused(), false, 'scheduler resumes immediately after first visible playable frame renders');
  assert.equal(
    ctrl.scheduler.getRemainingMs(),
    remWhilePaused,
    `0 ms stolen from round clock during 4800 ms synchronous resume render (got ${ctrl.scheduler.getRemainingMs()} ms)`,
  );

  // Subsequent active play charges time normally
  wallMs += 1500;
  assert.equal(ctrl.scheduler.getRemainingMs(), 13500, 'clock advances normally after resume frame');
  ctrl.destroy();
});

test('pauseRound and resumeRound with grid focus return (post-W3-B09 typeWord) steal 0 ms and skip redundant post-resume renders', async () => {
  const dict = await loadDict(DICT_B64_TEXT);
  let wallMs = 5000;
  const clk = createVirtualClock({
    mode: CLOCK_MODES.REALTIME,
    perfNow: () => wallMs,
    wallEpochNow: () => 1765540800000 + wallMs,
    setTimer: () => 1,
    clearTimer: () => {},
  });
  const env = makeMinimalDom(clk);
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    syncBoot: true,
    deferRenderer: false,
  });

  ctrl.act('setMotion', 'reduced');
  ctrl.act('setForcedBoard', {
    faces: [...FIXTURE_4X4],
    veinIndices: [1, 10],
    gridSize: 4,
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    seed: 606,
  });
  // Type & submit QUARTZ (W3-B09 transfers DOM & renderer focus into the grid)
  ctrl.act('typeWord', { word: 'QUARTZ', submit: true });
  ctrl.act('setTimeRemaining', 15000);

  // Instrument renderer methods to simulate expensive synchronous WebGL frames
  const origSnapVeil = ctrl.renderer.snapVeilClosed;
  const origOpenPause = ctrl.renderer.openFromPause;
  const origSetState = ctrl.renderer.setState;
  const origResize = ctrl.renderer.resize;
  let pausedDuringVeilClose = null;
  let postResumeRenderOps = 0;
  let trackingResume = false;
  let renderCallsDuringPause = 0;
  let renderCallsDuringResume = 0;

  ctrl.renderer.snapVeilClosed = (...args) => {
    pausedDuringVeilClose = ctrl.scheduler.isPaused();
    wallMs += 1200;
    if (!args[0]?.deferRender) renderCallsDuringPause++;
    return origSnapVeil(...args);
  };
  ctrl.renderer.openFromPause = (...args) => {
    if (trackingResume && !ctrl.scheduler.isPaused()) postResumeRenderOps++;
    if (trackingResume && !args[0]?.deferRender) renderCallsDuringResume++;
    wallMs += 1200;
    return origOpenPause(...args);
  };
  ctrl.renderer.setState = (...args) => {
    if (trackingResume && !ctrl.scheduler.isPaused()) {
      postResumeRenderOps++;
      wallMs += 3500;
    }
    if (trackingResume && !args[1]?.deferRender) renderCallsDuringResume++;
    return origSetState(...args);
  };
  ctrl.renderer.resize = (...args) => {
    if (trackingResume && !ctrl.scheduler.isPaused()) postResumeRenderOps++;
    if (trackingResume) renderCallsDuringResume++;
    wallMs += 2400;
    return origResize(...args);
  };

  ctrl.act('pause');
  assert.equal(pausedDuringVeilClose, true, 'pauseRound pauses scheduler BEFORE closing veil so 0 ms is lost');
  const remWhilePaused = ctrl.scheduler.getRemainingMs();
  assert.equal(remWhilePaused, 15000, `0 ms stolen while pausing (got ${remWhilePaused} ms)`);
  assert.equal(renderCallsDuringPause, 0, 'pauseRound defers veil render to single syncLayoutAll({ immediate: true })');

  // Fire focusin whenever grid cell receives DOM focus (mirroring real browser)
  const gridEl = env.doc.getElementById('aria-grid-mount')?.querySelector?.('[role="grid"]') || env.doc.getElementById('aria-grid-mount')?.children?.[0];
  if (gridEl) {
    const origSetFocused = gridEl.focus;
    for (const row of gridEl.children || []) {
      for (const cell of row.children || []) {
        const origFocus = cell.focus;
        cell.focus = (...a) => {
          origFocus.apply(cell, a);
          gridEl.dispatchEvent({ type: 'focusin', target: cell });
        };
      }
    }
  }

  wallMs += 2000; // time paused under the lid
  trackingResume = true;
  ctrl.act('resume');
  trackingResume = false;

  assert.equal(postResumeRenderOps, 0, `0 renderer calls after scheduler.resume() (got ${postResumeRenderOps})`);
  assert.equal(renderCallsDuringResume, 1, `exactly 1 synchronous render during resumeRound (got ${renderCallsDuringResume})`);
  assert.equal(ctrl.scheduler.isPaused(), false, 'scheduler is running after resumeRound');
  assert.equal(
    ctrl.scheduler.getRemainingMs(),
    remWhilePaused,
    `0 ms stolen from clock across grid-focus resume (got ${ctrl.scheduler.getRemainingMs()} ms)`,
  );
  ctrl.destroy();
});


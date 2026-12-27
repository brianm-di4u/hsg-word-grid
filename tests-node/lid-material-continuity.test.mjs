import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGameController } from '../src/js/main.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const HTML_SRC = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const CSS_SRC = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();

let dictPromise = null;
function getDict() {
  if (!dictPromise) dictPromise = loadDict(DICT_B64);
  return dictPromise;
}

function makeMockCanvas(w = 336, h = 336) {
  const ctx = {
    canvas: null,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    font: '16px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'medium',
    shadowBlur: 0,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    transform() {}, setTransform() {}, resetTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, arcTo() {}, ellipse() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, rect() {}, roundRect() {},
    fill() {}, stroke() {}, clip() {}, clearRect() {}, fillRect() {}, strokeRect() {},
    drawImage() {}, fillText() {}, strokeText() {}, setLineDash() {},
    measureText: (t) => ({ width: String(t || '').length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: (_x, _y, iw, ih) => ({ data: new Uint8ClampedArray(Math.max(1, iw) * Math.max(1, ih) * 4) }),
  };
  const canvas = {
    width: w,
    height: h,
    clientWidth: w,
    clientHeight: h,
    style: { setProperty() {}, removeProperty() {} },
    attributes: new Map(),
    setAttribute(k, v) { this.attributes.set(k, String(v)); },
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; },
    removeAttribute(k) { this.attributes.delete(k); },
    getContext: (kind) => (kind === '2d' ? ctx : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.clientWidth, height: canvas.clientHeight, right: canvas.clientWidth, bottom: canvas.clientHeight }),
    addEventListener() {},
    removeEventListener() {},
  };
  ctx.canvas = canvas;
  return canvas;
}

function makeMockEnv(clk, { width = 1280, height = 800 } = {}) {
  const byId = new Map();
  const winListeners = new Map();
  const docListeners = new Map();

  const makeEl = (tag, id = '') => {
    const attrs = new Map();
    const classes = new Set();
    const elListeners = new Map();
    const styleProps = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      type: tag === 'button' ? 'button' : '',
      value: '',
      disabled: false,
      hidden: false,
      textContent: '',
      children: [],
      parentNode: null,
      dataset: {},
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        removeProperty(k) { styleProps.delete(k); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
      },
      classList: {
        add(...xs) { xs.forEach((x) => classes.add(x)); },
        remove(...xs) { xs.forEach((x) => classes.delete(x)); },
        toggle(x, f) { if (f === undefined) { if (classes.has(x)) classes.delete(x); else classes.add(x); } else if (f) classes.add(x); else classes.delete(x); },
        contains(x) { return classes.has(x); },
      },
      setAttribute(k, v) {
        const s = String(v);
        attrs.set(k, s);
        if (k === 'hidden') this.hidden = true;
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = s;
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'hidden') this.hidden = false; },
      appendChild(ch) { ch.parentNode = this; this.children.push(ch); return ch; },
      removeChild(ch) { const i = this.children.indexOf(ch); if (i >= 0) this.children.splice(i, 1); ch.parentNode = null; return ch; },
      insertBefore(ch, ref) {
        ch.parentNode = this;
        const i = this.children.indexOf(ref);
        if (i >= 0) this.children.splice(i, 0, ch);
        else this.children.push(ch);
        return ch;
      },
      replaceChildren(...nodes) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; nodes.forEach((n) => this.appendChild(n)); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (sel === '[role="gridcell"]' && ch.getAttribute?.('role') === 'gridcell') out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      contains(target) {
        if (target === this) return true;
        for (const ch of this.children) if (ch.contains?.(target)) return true;
        return false;
      },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { elListeners.get(type)?.delete(fn); },
      focus() { doc.activeElement = this; },
      blur() { if (doc.activeElement === this) doc.activeElement = doc.body; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 320, right: 320, bottom: 320 }),
      clientWidth: 920,
      clientHeight: 800,
    };
    if (id) byId.set(id, el);
    return el;
  };

  const doc = {
    hidden: false,
    documentElement: makeEl('html', 'html-root'),
    body: makeEl('body', 'body-root'),
    head: makeEl('head', 'head-root'),
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => {
      if (tag === 'canvas') {
        const c = makeMockCanvas(width, height);
        Object.defineProperty(c, 'id', {
          get() { return this._id || ''; },
          set(v) { this._id = String(v || ''); if (this._id) byId.set(this._id, this); },
        });
        c.parentNode = null;
        return c;
      }
      return makeEl(tag);
    },
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    querySelector: (sel) => doc.body.querySelector(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatch(type) {
      for (const fn of [...(docListeners.get(type) || [])]) fn({ type, target: doc });
    },
  };
  doc.activeElement = doc.body;

  const ids = [
    'app', 'sr-live-polite', 'sr-live-assertive', 'back-note',
    'screen-boot', 'boot-status', 'screen-title', 'screen-workbench',
    'tray-stage', 'tray-wrap', 'aria-grid-mount', 'tray-cover-mask',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip',
    'btn-s06-latch', 'btn-s06-latch-label', 's06-classic-row', 'btn-s06-classic', 'btn-s06-back',
    'veil-paused', 'expiry-banner', 'expiry-autobank',
    'workbench-rail', 'pause-rail', 'btn-pause-resume-rail',
    'pause-save-status', 'pause-save-status-text',
    'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish',
    'btn-pause-save-exit', 'btn-pause-save-exit-label', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'prule-trace', 'prule-score',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'hud-deck', 'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
    'practice-mark', 'btn-rival-pip', 'rival-pip-img', 'rival-pip-monogram', 'rival-pip-count',
    'btn-glint', 'glint-count', 'nk06-classic-plate',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list',
    'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'assay-s11-score', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'btn-assay-rotate',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-ico', 'assay-nearmiss-text',
    'assay-rival-box', 'rival-showdown-img', 'rival-showdown-monogram', 'rival-showdown-name', 'rival-outcome-seal', 'btn-beat1-skip',
    'tally-player-gross', 'tally-player-net', 'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'btn-heartbreaker', 'heartbreaker-text', 'btn-share-score', 'share-score-value', 'assay-specimen-box',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case',
    'assay-forensics', 'assay-word-list', 'assay-next-dig', 'assay-replay-bar',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'btn-continue-game', 'continue-cta-meta', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue',
    'title-specimen-peek', 'title-specimen-peek-text', 'od1-title-banner', 'od1-title-text', 'btn-od1-chip',
    'set-quality-group', 'set-quality-status', 'pause-quality-group', 'pause-quality-status',
    'btn-reset-save', 's05-od1-badge',
  ];
  for (const id of ids) doc.body.appendChild(makeEl(id.startsWith('btn-') ? 'button' : 'div', id));
  const canvas = makeMockCanvas(width, height);
  canvas.id = 'sluice-canvas';
  byId.set('sluice-canvas', canvas);
  byId.get('tray-wrap').appendChild(canvas);
  byId.get('tray-wrap').appendChild(byId.get('aria-grid-mount'));
  byId.get('tray-wrap').appendChild(byId.get('tray-cover-mask'));
  byId.get('tray-wrap').appendChild(byId.get('veil-paused'));
  byId.get('workbench-rail').appendChild(byId.get('veil-prestart'));
  byId.get('workbench-rail').appendChild(byId.get('pause-rail'));

  let rafSeq = 1;
  const pendingRafs = new Map();
  const win = {
    innerWidth: width,
    innerHeight: height,
    devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://127.0.0.1', search: '' },
    navigator: { userAgent: 'Mozilla/5.0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    requestAnimationFrame: (fn) => { const id = rafSeq++; pendingRafs.set(id, fn); return id; },
    cancelAnimationFrame: (id) => { pendingRafs.delete(id); },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    __TEST__: true,
  };

  return { doc, win, byId, pendingRafs };
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('W5-S2-06 (qs-style-lid-material): HTML & CSS host #veil-prestart in #workbench-rail with #tray-cover-mask safety layer and zero flat striped CSS lid replacement', () => {
  const trayWrapStart = HTML_SRC.indexOf('<div id="tray-wrap"');
  const trayWrapEnd = HTML_SRC.indexOf('<footer id="hud-deck"');
  const railStart = HTML_SRC.indexOf('<aside id="workbench-rail"');
  const trayChunk = HTML_SRC.slice(trayWrapStart, trayWrapEnd);
  const railChunk = HTML_SRC.slice(railStart);

  assert.ok(trayChunk.includes('id="tray-cover-mask"'), '#tray-wrap must host synchronous opaque #tray-cover-mask');
  assert.ok(!trayChunk.includes('id="veil-prestart"'), '#veil-prestart must NOT sit inside #tray-wrap covering the physical lid');
  assert.ok(railChunk.includes('id="veil-prestart"'), '#veil-prestart controls must sit inside #workbench-rail clear of the lid');

  const latchIdx = railChunk.indexOf('id="btn-s06-latch"');
  const classicIdx = railChunk.indexOf('id="btn-s06-classic"');
  assert.ok(latchIdx > 0 && classicIdx > latchIdx, 'CD-WF6-07: primary S06 latch stays above Pure Classic switch');

  assert.ok(!/repeating-linear-gradient\([^)]*#3A2C21/i.test(CSS_SRC), 'main.css must not replace the physical cedar lid with a flat striped CSS veil');
  assert.ok(/\.tray-cover-mask\s*\{[^}]*transition:\s*none/i.test(CSS_SRC), '.tray-cover-mask must snap synchronously with transition:none');
  assert.ok(/:is\(\[data-screen\^="S06"\],\[data-screen\^="S08"\]\)/.test(CSS_SRC), 'S06 pre-start and S08 pause must share unified tray+rail layout rules');
});

test('W5-S2-06 (qs-style-lid-material): synchronous opaque #tray-cover-mask stays authoritative before render, across hidden/pause, during quality swap & context loss, and clears once verified lid renders', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000, epochStartMs: Date.parse('2026-12-25T16:00:00Z') });
  const env = makeMockEnv(clk, { width: 1280, height: 800 });

  const observedMaskDuringEvents = [];
  let fake3dInstances = 0;
  let last3dCallbacks = null;
  const fake3dFactory = (cfg) => {
    fake3dInstances++;
    last3dCallbacks = cfg;
    let tier = cfg.qualityTier || 'ultra';
    let veiled = Boolean(cfg.startVeiled);
    let renderFrames = 0;
    let lastFrameVeiled = false;
    let lastFrameCubeDraws = 0;
    const layout = { width: cfg.width || 900, height: cfg.height || 800, gridSize: cfg.gridSize || 4, cubeSize: 96, cellStep: 104, trayX: 120, trayY: 120, outerPx: 500 };
    return {
      ok: true,
      probeResult: { ok: true, why: 'mock-gpu', name: 'MockGPU', forced: false },
      getQuality: () => tier,
      setQuality: (next) => {
        observedMaskDuringEvents.push({ event: '3d_setQuality', mask: env.byId.get('tray-wrap').getAttribute('data-cover-mask'), maskHidden: env.byId.get('tray-cover-mask').hidden });
        tier = next === 'high' ? 'high' : 'ultra';
        return tier;
      },
      getLayout: () => layout,
      getVisiblePbrConsumers: () => ['core', 'crystal', 'loupe', 'journal'],
      getPbrGeneration: () => 1,
      setPbrImages: () => {},
      setTableArtImage: () => {},
      setBoard: () => {},
      setState: (st = {}) => { if (st.veiled !== undefined) veiled = Boolean(st.veiled); },
      resize: () => layout,
      projectCellRects: () => Array.from({ length: 16 }, (_, i) => ({ x: (i % 4) * 100, y: Math.floor(i / 4) * 100, width: 96, height: 96 })),
      hitTestCell: () => null,
      raycastCell: () => null,
      startTumble: ({ onComplete } = {}) => { veiled = false; onComplete?.({ skipped: false, instant: true }); return { durationMs: 0, landingTimestampsMs: [] }; },
      skipTumble: () => false,
      isTumbling: () => false,
      snapVeilClosed: ({ deferRender = false } = {}) => {
        observedMaskDuringEvents.push({ event: '3d_snapVeilClosed', mask: env.byId.get('tray-wrap').getAttribute('data-cover-mask'), maskHidden: env.byId.get('tray-cover-mask').hidden });
        veiled = true;
        if (!deferRender) {
          renderFrames++;
          lastFrameVeiled = true;
          lastFrameCubeDraws = 0;
        }
      },
      openFromPause: () => { veiled = false; },
      renderFrame: () => {
        renderFrames++;
        lastFrameVeiled = veiled;
        lastFrameCubeDraws = veiled ? 0 : 16;
      },
      requestRender: () => {},
      step: () => {},
      rotate: () => {},
      isIdle: () => true,
      getRenderStats: () => ({
        renderer: 'webgl3d',
        qualityTier: tier,
        renderFrames,
        lastFrameVeiled,
        lastFrameCubeDraws,
        cubesVisible: !veiled,
        veiled,
        drawCalls: veiled ? 18 : 54,
        estimatedTotalGpuVramBytes: tier === 'high' ? 20 * 1048576 : 36 * 1048576,
      }),
      destroy: () => {
        observedMaskDuringEvents.push({ event: '3d_destroy', mask: env.byId.get('tray-wrap').getAttribute('data-cover-mask'), maskHidden: env.byId.get('tray-cover-mask').hidden });
      },
    };
  };

  const ctrl = createGameController({
    window: env.win,
    document: env.doc,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    createCanvas: (w, h) => makeMockCanvas(w, h),
    create3DRenderer: fake3dFactory,
    probeWebGL: () => ({ ok: true, why: 'mock-gpu', name: 'MockGPU', forced: false }),
    deferRenderer: true,
    syncBoot: true,
  });

  try {
    // 1. Delayed setup before renderer initializes: cover safety mask is ALREADY synchronously opaque
    const preBootStats = ctrl.renderer.peekRenderStats();
    assert.equal(preBootStats.rendererInitialized, false, 'renderer deferred at boot');
    assert.equal(env.byId.get('tray-cover-mask').hidden, false, 'opaque cover mask is synchronously visible before renderer initializes');
    assert.equal(env.byId.get('tray-wrap').getAttribute('data-cover-mask'), 'opaque');
    assert.equal(preBootStats.coverMaskState, 'opaque');
    assert.equal(preBootStats.coverMaskActive, true);
    assert.equal(env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').length, 0, 'zero ARIA gridcells before render');

    // 2. Enter Daily S06 pre-start -> mounts physical lid, verifies veiled frame, drops opaque fallback to 'rendered'
    ctrl.act('startDaily', { dateStr: '2026-12-25', ruleset: 'quartz', openSluice: false });
    assert.equal(ctrl.getState().screen, 'S06_PRE_START_VEILED');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'rendered', 'verified 3D Daily lid releases opaque safety fallback');
    assert.equal(env.byId.get('tray-cover-mask').hidden, true, 'verified 3D Daily lid is visible through unmasked tray');
    assert.equal(ctrl.getRenderStats().lastFrameCubeDraws, 0, '0 cube draws under Daily cover');
    assert.equal(env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').length, 0, '0 ARIA gridcells under Daily cover');
    assert.equal(env.byId.get('veil-prestart').hidden, false, 'S06 controls visible in workbench rail');

    // 3. Quality switch while covered (Ultra -> High -> 2.5D -> Ultra): opaque mask MUST arm BEFORE setQuality/destroy!
    observedMaskDuringEvents.length = 0;
    ctrl.act('setGraphicsQuality', 'high');
    assert.ok(observedMaskDuringEvents.some((e) => e.event === '3d_setQuality' && e.mask === 'opaque' && e.maskHidden === false),
      'opaque safety mask armed synchronously before 3D Ultra->High setQuality while covered');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'rendered', 'High lid verified after setQuality');

    observedMaskDuringEvents.length = 0;
    ctrl.act('setGraphicsQuality', '25d');
    assert.ok(observedMaskDuringEvents.some((e) => e.event === '3d_destroy' && e.mask === 'opaque' && e.maskHidden === false),
      'opaque safety mask armed synchronously before 3D destroy on High->2.5D swap while covered');
    assert.equal(ctrl.getRenderStats().renderer, 'canvas25d');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'rendered', '2.5D Daily lid verified after swap');
    assert.equal(ctrl.getRenderStats().lastFrameCubeDraws, 0);

    ctrl.act('setGraphicsQuality', 'ultra');
    assert.equal(ctrl.getRenderStats().renderer, 'webgl3d');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'rendered', 'Ultra Daily lid re-verified after 2.5D->Ultra swap');

    // 4. Context loss while covered: opaque mask arms synchronously before 3D teardown and recovers cleanly on 2.5D lid
    observedMaskDuringEvents.length = 0;
    last3dCallbacks.onContextLost();
    assert.ok(observedMaskDuringEvents.some((e) => e.event === '3d_destroy' && e.mask === 'opaque' && e.maskHidden === false),
      'opaque safety mask armed synchronously on context loss while covered');
    assert.equal(ctrl.getRenderStats().renderer, 'canvas25d');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'rendered', '2.5D lid covers cleanly after context loss');
    assert.equal(ctrl.getRenderStats().lastFrameCubeDraws, 0);

    // 5. Open Daily -> active play -> coverMaskState becomes 'open'
    ctrl.act('setMotion', 'reduced');
    ctrl.act('openSluice');
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'open');
    assert.equal(env.byId.get('tray-cover-mask').hidden, true);
    assert.equal(env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').length, 16);

    // 6. visibilitychange (hidden: true) -> synchronously pauses and holds opaque cover while hidden, then verified lid on visible
    env.doc.hidden = true;
    env.doc.dispatch('visibilitychange');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'opaque', 'opaque safety mask stays authoritative while document.hidden === true');
    assert.equal(env.byId.get('tray-cover-mask').hidden, false);
    assert.equal(env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').length, 0);
    assert.equal(env.byId.get('sr-live-polite').textContent, '', 'zero leaked polite speech on hidden cover');

    env.doc.hidden = false;
    env.doc.dispatch('visibilitychange');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');
    assert.equal(ctrl.getRenderStats().coverMaskState, 'rendered', 'verified cedar lid revealed once visible again');
    assert.equal(env.byId.get('tray-cover-mask').hidden, true);
    assert.equal(ctrl.getRenderStats().lastFrameCubeDraws, 0);
    assert.ok(fake3dInstances >= 2, '3D renderer mounted across initial + Ultra return');
  } finally {
    ctrl.destroy();
  }
});

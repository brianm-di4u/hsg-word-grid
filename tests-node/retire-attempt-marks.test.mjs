// W3-B01 (W4-S3-03 / W4-S2-10 / W6-S5-08: w4s3-new-head, wf4-fresh-after-refusal,
// w4s2-first-new-letter, qs5-trace-generation) Node Regression Suite:
// Verifies rig.js traceGeneration + retireAttemptMarks() + shared resolveActiveRouteOverlay()
// across Full & Reduced motion, NEAR 3x bridge claim, invalid QUAZ, duplicate QUARTZ, Visit-1 ghost,
// immediate P -> PI -> peel P transitions, cover/resume, rotation, and 2.5D Canvas draw ops.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createParticlePool } from '../src/js/particles.js';
import { createTrayRig, resolveActiveRouteOverlay } from '../src/js/rig.js';
import { createTrayRenderer } from '../src/js/render.js';
import { createGameController } from '../src/js/main.js';
import { loadDict } from '../src/js/dict.js';
import { ON_QUARTZ_SIGNALS, SEMANTIC_CHANNELS } from '../src/js/materials.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const BOARD3D_SRC = fs.readFileSync(path.join(ROOT, 'src/js/board3d.js'), 'utf8');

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

function makeRecordingCanvas(w = 420, h = 420) {
  const ops = [];
  const ctx = {
    ops,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    _dash: [],
    save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, setTransform() {},
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() {},
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc() {}, rect() {}, clip() {},
    setLineDash(d) { this._dash = Array.isArray(d) ? [...d] : []; },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, dash: [...this._dash], alpha: this.globalAlpha }); },
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle, alpha: this.globalAlpha }); },
    fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    measureText(s) { return { width: String(s || '').length * 8 }; },
  };
  return {
    width: w, height: h, style: {}, _ctx: ctx,
    getContext() { return ctx; },
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h, right: w, bottom: h }; },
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

function makeMinimalDoc() {
  const byId = new Map();
  const doc = {
    hidden: false, activeElement: null,
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return mk(tag); },
    addEventListener() {}, removeEventListener() {}, querySelectorAll() { return []; },
  };
  function mk(tag, id = '') {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const n = {
      tagName: String(tag || 'DIV').toUpperCase(), id, parentNode: null, children, isConnected: true,
      textContent: '', value: '', disabled: false, scrollTop: 0, clientWidth: 420, clientHeight: 420, offsetWidth: 320,
      style: { setProperty() {}, removeProperty() {} },
      classList: { add(...c) { c.forEach((x) => classes.add(x)); }, remove(...c) { c.forEach((x) => classes.delete(x)); }, toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; }, contains(c) { return classes.has(c); } },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { n.id = String(v); byId.set(n.id, n); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) { ch.parentNode = n; children.push(ch); return ch; },
      removeChild(ch) { const i = children.indexOf(ch); if (i >= 0) children.splice(i, 1); ch.parentNode = null; return ch; },
      replaceChildren(...ns) { children.length = 0; ns.forEach((c) => n.appendChild(c)); },
      addEventListener() {}, removeEventListener() {}, focus() { doc.activeElement = n; },
      querySelector() { return null; }, querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 420, height: 420, right: 420, bottom: 420 }; },
    };
    if (id) byId.set(id, n);
    return n;
  }
  doc.documentElement = mk('html'); doc.body = mk('body'); doc.head = mk('head');
  for (const id of [
    'app', 'screen-title', 'screen-workbench', 'tray-wrap', 'sluice-canvas', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'btn-trace-preview',
    'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-hourglass-card', 'hud-hourglass-compact',
    'hud-hourglass-desktop', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'btn-rival-pip', 'rival-pip-img', 'rival-pip-monogram', 'rival-pip-count',
    'btn-glint', 'glint-count', 'nk06-classic-plate', 'desktop-ledger-list', 'desktop-ledger-count',
    'confirm-relaxed', 'workbench-rail', 'veil-prestart', 'veil-paused', 'pause-rail', 'expiry-banner',
    'assay-summary', 'assay-heading', 'assay-forensics', 'assay-s11-bar', 'assay-replay-bar', 'desktop-ledger',
    'btn-rotate-ccw', 'btn-rotate-cw', 'btn-pause', 'btn-mute',
  ]) doc.body.appendChild(mk(id.startsWith('btn-') ? 'button' : 'div', id));
  return doc;
}

function makeMockWin() {
  return {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    navigator: { userAgent: 'Mozilla/5.0' },
    location: { protocol: 'http:', host: 'localhost', origin: 'http://localhost', pathname: '/', search: '' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame() { return 0; }, cancelAnimationFrame() {},
  };
}

test('W4-S3-03: shared resolveActiveRouteOverlay strictly prioritizes live 1-letter head (0 edges) over prior claim, refusal & ghost', () => {
  assert.equal(typeof resolveActiveRouteOverlay, 'function', 'rig.js exports shared resolveActiveRouteOverlay');

  // 1-letter active head [8] MUST yield 0 edges even if a stale seamClaimFx / seamRejectionFx / ghost were passed
  const headOnly = resolveActiveRouteOverlay({
    activePath: [8],
    activeVeinHits: 0,
    seamClaimFx: { path: [10, 5, 1, 2], isBridge: true, elapsedMs: 20, durationMs: 280, generation: 1 },
    seamRejectionFx: { kind: 'not_in_dict', path: [0, 1, 6], elapsedMs: 20, durationMs: 115, generation: 1 },
    ghostTraceActive: true,
    ghostTracePath: [0, 1, 2],
    traceGeneration: 2,
  });
  assert.equal(headOnly.kind, 'active_head_only');
  assert.equal(headOnly.segmentCount, 0, '1-letter head has strictly 0 route segments');
  assert.deepEqual(headOnly.path, [8]);
  assert.equal(headOnly.headIdx, 8);
  assert.equal(headOnly.isBridge, false);
  assert.equal(headOnly.echoIndices.length, 0);

  // 2-letter active PI [8, 9] yields strictly 1 edge owned by generation 2
  const twoStep = resolveActiveRouteOverlay({
    activePath: [8, 9],
    activeVeinHits: 0,
    seamClaimFx: { path: [10, 5, 1, 2], isBridge: true, elapsedMs: 40, durationMs: 280, generation: 1 },
    traceGeneration: 2,
  });
  assert.equal(twoStep.kind, 'active');
  assert.equal(twoStep.segmentCount, 1);
  assert.deepEqual(twoStep.path, [8, 9]);
  assert.equal(twoStep.isBridge, false);

  // Veiled always returns none (0 edges)
  const veiled = resolveActiveRouteOverlay({
    activePath: [8, 9],
    veiled: true,
    traceGeneration: 3,
  });
  assert.equal(veiled.kind, 'none');
  assert.equal(veiled.segmentCount, 0);

  // board3d.js consumes the same shared resolveActiveRouteOverlay selector (never independent fallback to claimPath on length 1)
  assert.match(BOARD3D_SRC, /resolveActiveRouteOverlay/, 'board3d.js uses shared resolveActiveRouteOverlay');
});

test('W4-S3-03: rig.js retires seamClaimFx, seamRejectionFx, cubeFx rims/echoes & ghost on first new contact [8] -> [8,9] -> [8] and on cover in both motion profiles', () => {
  for (const motionProfile of ['full', 'reduced']) {
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
    const pool = createParticlePool({ clock, seed: 42, motionProfile });
    const rig = createTrayRig({ clock, particles: pool, gridSize: 4, cubeSize: 72, ruleset: 'quartz', veinIndices: [1, 10], startVeiled: false, motionProfile });

    // A. Claim NEAR 3x Bridge [10,5,1,2] under Last Light -> advance 20ms -> P [8] -> +20ms PI [8,9] -> +20ms peel P [8]
    rig.triggerLastLightEntry([1, 10]);
    rig.triggerWordClaim({
      path: [10, 5, 1, 2],
      wordLength: 4,
      isBridge: true,
      cubes: [10, 5, 1, 2].map((cellIndex) => ({ x: 0, y: 0, cellIndex })),
      nowMs: 0,
    });
    const genAfterClaim = rig.getFrameState().traceGeneration;
    assert.ok(genAfterClaim >= 1);
    assert.ok(rig.getFrameState().seamClaimFx, `[${motionProfile}] NEAR claim seam active right after release`);
    if (motionProfile === 'full') assert.equal(pool.getActiveCount(), 22, 'Full NEAR bridge emits 22 motes');
    else assert.equal(pool.getActiveCount(), 0, 'Reduced emits 0 motes');

    rig.step(20);
    rig.setTraceChain([8]); // P
    const fP = rig.getFrameState();
    assert.equal(fP.seamClaimFx, null, `[${motionProfile}] seamClaimFx retired immediately on P [8]`);
    assert.equal(fP.routeOverlay.kind, 'active_head_only', `[${motionProfile}] P overlay is active_head_only`);
    assert.equal(fP.routeOverlay.segmentCount, 0, `[${motionProfile}] P has 0 edges`);
    assert.equal(fP.headIdx, 8, `[${motionProfile}] only cell 8 is active head`);
    assert.ok(fP.traceGeneration > genAfterClaim, `[${motionProfile}] traceGeneration advances on new contact`);
    for (const idx of [10, 5, 1, 2]) {
      assert.equal(rig.getCubePose(idx).rimSignal, null, `[${motionProfile}] prior claim cube ${idx} rim retired on P`);
      assert.equal(rig.getCubePose(idx).brillianceHold, false, `[${motionProfile}] prior claim brilliance retired on P`);
    }
    assert.equal(fP.lastLightEnabled, true, `[${motionProfile}] Last-Light perimeter stays intact`);

    rig.step(20);
    rig.setTraceChain([8, 9]); // PI
    const fPI = rig.getFrameState();
    assert.equal(fPI.seamClaimFx, null);
    assert.equal(fPI.routeOverlay.kind, 'active');
    assert.equal(fPI.routeOverlay.segmentCount, 1, `[${motionProfile}] PI has strictly 1 edge`);
    assert.deepEqual(fPI.routeOverlay.path, [8, 9]);
    assert.equal(fPI.routeOverlay.isBridge, false, `[${motionProfile}] PI is not falsely marked 3x bridge`);

    rig.step(20);
    rig.setTraceChain([8]); // peel back to P
    const fPeel = rig.getFrameState();
    assert.equal(fPeel.seamClaimFx, null);
    assert.equal(fPeel.routeOverlay.kind, 'active_head_only');
    assert.equal(fPeel.routeOverlay.segmentCount, 0, `[${motionProfile}] peeling PI -> P drops edge count to 0`);
    assert.ok(fPeel.traceGeneration > fPI.traceGeneration, `[${motionProfile}] traceGeneration advances on peel`);

    // B. Invalid QUAZ [0,1,6] -> +40ms -> P [8] retires dashed shale refusal seam & rims
    rig.setTraceChain([]);
    rig.triggerRejection('not_in_dict', [0, 1, 6], [0, 1, 6].map((cellIndex) => ({ x: 0, y: 0, cellIndex })));
    assert.equal(rig.getFrameState().routeOverlay.kind, 'reject_not_in_dict');
    rig.step(40);
    rig.setTraceChain([8]);
    assert.equal(rig.getFrameState().seamRejectionFx, null, `[${motionProfile}] QUAZ shale refusal retired on P`);
    assert.equal(rig.getFrameState().routeOverlay.segmentCount, 0);
    assert.equal(rig.getCubePose(0).rimSignal, null, `[${motionProfile}] QUAZ cube rim retired on P`);

    // C. Duplicate QUARTZ [0,1,2,3,6] -> +40ms -> P [8] retires already_claimed double outline & pocketEcho
    rig.setTraceChain([]);
    rig.triggerRejection('already_claimed', [0, 1, 2, 3, 6]);
    assert.equal(rig.getFrameState().routeOverlay.kind, 'reject_already_claimed');
    assert.equal(rig.getCubePose(0).pocketEcho, true);
    rig.step(40);
    rig.setTraceChain([8]);
    assert.equal(rig.getFrameState().seamRejectionFx, null, `[${motionProfile}] QUARTZ duplicate refusal retired on P`);
    assert.equal(rig.getCubePose(0).pocketEcho, false, `[${motionProfile}] duplicate pocketEcho retired on P`);
    assert.equal(rig.getCubePose(0).rimSignal, null, `[${motionProfile}] duplicate inner outline retired on P`);

    // D. Visit-1 ghost retired on first new contact AND cover retires spent marks
    rig.setTraceChain([]);
    rig.setGhostTrace([0, 1, 2]);
    assert.equal(rig.getFrameState().ghostTraceActive, true);
    rig.setTraceChain([8]);
    assert.equal(rig.getFrameState().ghostTraceActive, false, `[${motionProfile}] ghost retired on P`);

    rig.triggerWordClaim({ path: [10, 5, 1, 2], wordLength: 4, isBridge: true, cubes: [{ x: 0, y: 0, cellIndex: 10 }], nowMs: 500 });
    rig.snapVeilClosed();
    assert.equal(rig.getFrameState().seamClaimFx, null, `[${motionProfile}] snapVeilClosed retires seamClaimFx`);
    assert.equal(rig.getFrameState().routeOverlay.segmentCount, 0, `[${motionProfile}] cover reports 0 route segments`);
    assert.equal(rig.getCubePose(10).rimSignal, null, `[${motionProfile}] cover retires claim rims`);
    assert.equal(pool.getActiveCount(), 0, `[${motionProfile}] cover purges particles`);
  }
});

test('W4-S3-03: 2.5D render.js paints 0, 1, 0 seam strokes across P -> PI -> peel P after NEAR, QUAZ & duplicate QUARTZ while preserving receipt & ledger', async () => {
  const dict = await getDict();
  const canvas = makeRecordingCanvas(420, 420);
  const doc = makeMinimalDoc();
  const win = makeMockWin();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1797163200000 });

  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas, createCanvas: () => makeRecordingCanvas(420, 420),
  });

  const act = (...a) => ctrl.hooks.act(...a);
  act('setForcedBoard', { faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
  act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
  act('setTimeRemaining', 18000); // Last Light

  // Claim NEAR (3x Bridge = +6 -> 25)
  act('tracePath', { path: [10, 5, 1, 2], submit: true });
  assert.equal(ctrl.hooks.getState().score, 25, 'QUARTZ (19) + NEAR (6) = 25');

  // +40ms: start P -> strictly 0 seam segments drawn in 2.5D, head = 8
  ctrl.hooks.step(40);
  canvas._ctx.ops.length = 0;
  ctrl.input.tapCube(8, { ts: clk.now(), source: 'tap' });
  ctrl.renderer.renderFrame();
  const statsP = ctrl.renderer.getRenderStats();
  assert.equal(statsP.lastFrameRouteOverlay.kind, 'active_head_only');
  assert.equal(statsP.lastFrameRouteOverlay.segmentCount, 0);
  assert.equal(statsP.lastFrameRouteOverlay.headIdx, 8);
  const tealStrokesP = canvas._ctx.ops.filter((o) => o.op === 'stroke' && (o.strokeStyle === SEMANTIC_CHANNELS.thermalTeal.seam || o.strokeStyle === SEMANTIC_CHANNELS.thermalTeal.bridgeCore));
  assert.equal(tealStrokesP.length, 0, '0 teal/bridge seam strokes painted on P after NEAR');

  // +20ms: extend to PI -> strictly 1 seam segment drawn (not 3x bridge!)
  ctrl.hooks.step(20);
  canvas._ctx.ops.length = 0;
  ctrl.input.tapCube(9, { ts: clk.now(), source: 'tap' });
  ctrl.renderer.renderFrame();
  const statsPI = ctrl.renderer.getRenderStats();
  assert.equal(statsPI.lastFrameRouteOverlay.kind, 'active');
  assert.equal(statsPI.lastFrameRouteOverlay.segmentCount, 1);
  assert.equal(statsPI.lastFrameRouteOverlay.isBridge, false);
  const bridgeCorePI = canvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === SEMANTIC_CHANNELS.thermalTeal.bridgeCore);
  assert.equal(bridgeCorePI.length, 0, 'no false 3x bridge core painted on PI');

  // +20ms: peel back to P -> back to 0 seam segments
  ctrl.hooks.step(20);
  canvas._ctx.ops.length = 0;
  ctrl.input.tapCube(8, { ts: clk.now(), source: 'tap' });
  ctrl.renderer.renderFrame();
  const statsPeel = ctrl.renderer.getRenderStats();
  assert.equal(statsPeel.lastFrameRouteOverlay.kind, 'active_head_only');
  assert.equal(statsPeel.lastFrameRouteOverlay.segmentCount, 0);
  const tealStrokesPeel = canvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === SEMANTIC_CHANNELS.thermalTeal.seam);
  assert.equal(tealStrokesPeel.length, 0, '0 teal seam strokes after peeling PI -> P');

  // Duplicate QUARTZ -> +40ms -> P retires pocket echo strokes
  act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  ctrl.hooks.step(40);
  canvas._ctx.ops.length = 0;
  ctrl.input.tapCube(8, { ts: clk.now(), source: 'tap' });
  ctrl.renderer.renderFrame();
  const echoStrokesP = canvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.alreadyClaimedPocketEcho);
  assert.equal(echoStrokesP.length, 0, '0 stale duplicate pocket echo strokes painted on P');
  assert.equal(ctrl.hooks.getState().score, 25, 'ledger score intact at 25');

  ctrl.destroy();
});

// W4-B02 (W4-P-N05: w4p-single-unused-vein) Node Regression Suite:
// Verifies shared resolveCellVeinGleamIntensity() parity across rig.js, render.js, and board3d.js;
// per-instance aVeinGleam shader wiring without global veinMineralMat/veinPipMat emissiveIntensity
// mutation; and one-used, both-used, neither-used, Classic, Reduced, and quarter-turn Last Light
// eligibility, telemetry, and 0 Hz idle settlement.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createTrayRig, resolveCellVeinGleamIntensity } from '../src/js/rig.js';
import { createTrayRenderer } from '../src/js/render.js';
import { LIGHTING, ON_QUARTZ_SIGNALS, SEMANTIC_CHANNELS } from '../src/js/materials.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOARD3D_SRC = fs.readFileSync(path.join(ROOT, 'src/js/board3d.js'), 'utf8');
const RENDER_SRC = fs.readFileSync(path.join(ROOT, 'src/js/render.js'), 'utf8');

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

function makeRecordingCanvas(w = 420, h = 420) {
  const ops = [];
  const ctx = {
    ops,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    _dash: [],
    save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, setTransform() {},
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() {},
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc() {}, rect() {}, clip() {},
    setLineDash(d) { this._dash = Array.isArray(d) ? [...d] : []; },
    stroke() {
      ops.push({
        op: 'stroke',
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        alpha: this.globalAlpha,
      });
    },
    fill() {},
    fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    measureText(s) { return { width: String(s || '').length * 8 }; },
  };
  return {
    width: w,
    height: h,
    style: {},
    _ctx: ctx,
    getContext() { return ctx; },
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h, right: w, bottom: h }; },
    addEventListener() {},
    removeEventListener() {},
  };
}

test('W4-P-N05: resolveCellVeinGleamIntensity enforces identical eligibility rules across renderers', () => {
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, veinGleamProgress: 0.5 }), 1);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, veinGleamProgress: -1 }), 0);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, veinGleamProgress: 0 }), 0);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, veinGleamProgress: 1 }), 0);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'classic', hasVein: true, veinGleamProgress: 0.5 }), 0);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: false, veinGleamProgress: 0.5 }), 0);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, isAssay: true, veinGleamProgress: 0.5 }), 0);
  assert.equal(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, tumbleActive: true, veinGleamProgress: 0.5 }), 0);
  assert.ok(Math.abs(resolveCellVeinGleamIntensity({ ruleset: 'quartz', hasVein: true, veinGleamProgress: 0.25 }) - Math.SQRT1_2) < 1e-6);
});

test('W4-P-N05: board3d.js uses per-instance aVeinGleam on shared common materials with zero global emissiveIntensity overwrite', () => {
  assert.match(BOARD3D_SRC, /function applyInstancedVeinGleamShader/, 'board3d.js defines per-instance vein gleam shader helper');
  assert.match(BOARD3D_SRC, /attribute float aVeinGleam;/, 'vertex shader declares per-instance aVeinGleam attribute');
  assert.match(BOARD3D_SRC, /veinCollarGeos\.vein_mineral\.setAttribute\('aVeinGleam',\s*veinRingActiveGleamAttr\)/, 'mineral collar attaches per-instance aVeinGleam');
  assert.match(BOARD3D_SRC, /veinCollarGeos\.vein_pip\.setAttribute\('aVeinGleam',\s*veinPipGleamAttr\)/, 'vein pips attach per-instance aVeinGleam');
  assert.match(BOARD3D_SRC, /resolveCellVeinGleamIntensity/, 'board3d.js consumes shared resolveCellVeinGleamIntensity');
  assert.match(RENDER_SRC, /resolveCellVeinGleamIntensity/, 'render.js consumes shared resolveCellVeinGleamIntensity');
  assert.doesNotMatch(BOARD3D_SRC, /veinMineralMat\.emissiveIntensity\s*=/, 'board3d.js never mutates shared veinMineralMat.emissiveIntensity per frame');
  assert.doesNotMatch(BOARD3D_SRC, /veinPipMat\.emissiveIntensity\s*=/, 'board3d.js never mutates shared veinPipMat.emissiveIntensity per frame');
});

test('W4-P-N05: rig + render.js honor one-used, both-used, neither-used, Classic, Reduced, and 90-deg turn Last Light eligibility', () => {
  function runCase({ ruleset = 'quartz', motionProfile = 'full', untouched = [10], rotateCw = false }) {
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
    const rig = createTrayRig({
      clock,
      gridSize: 4,
      cubeSize: 72,
      ruleset,
      veinIndices: [1, 10],
      startVeiled: false,
      motionProfile,
    });
    const canvas = makeRecordingCanvas(420, 420);
    const renderer = createTrayRenderer({
      canvas,
      createCanvas: makeRecordingCanvas,
      rig,
      clock,
      gridSize: 4,
      outerPx: 360,
      width: 420,
      height: 420,
      faces: FIXTURE_4X4,
      veinIndices: [1, 10],
      ruleset,
      startVeiled: false,
    });
    if (rotateCw) {
      rig.rotate(1);
      rig.step(160);
      renderer.setBoard({ rotation: 1 });
    }
    renderer.renderFrame();
    const beforeStats = renderer.getRenderStats();
    assert.equal(beforeStats.lastFrameVeinGleamPeak, 0);
    assert.deepEqual(beforeStats.lastFrameVeinGleamCells, {});

    const trig = rig.triggerLastLightEntry(untouched);
    rig.step(125);
    rig.step(100); // +225ms midpoint
    canvas._ctx.ops.length = 0;
    renderer.renderFrame();
    const midPose1 = rig.getCubePose(1).veinGleamProgress;
    const midPose10 = rig.getCubePose(10).veinGleamProgress;
    const midFrame = rig.getFrameState();
    const midStats = renderer.getRenderStats();
    const midGleamStrokes = canvas._ctx.ops.filter(
      (o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.veinInnerPrismRing && o.alpha > 0.01 && o.alpha < 0.99,
    );
    const midAmberStrokes = canvas._ctx.ops.filter(
      (o) => o.op === 'stroke' && o.strokeStyle === SEMANTIC_CHANNELS.duskOchre.accent && o.alpha > 0.01,
    );

    rig.step(125);
    rig.step(100); // +450ms settled
    renderer.renderFrame();
    const afterFrame = rig.getFrameState();
    const afterStats = renderer.getRenderStats();
    renderer.destroy();
    return { trig, midPose1, midPose10, midFrame, midStats, midGleamStrokes, midAmberStrokes, afterFrame, afterStats };
  }

  // 1. One used (cell 1 used by QUARTZ, cell 10 untouched)
  const oneUsed = runCase({ untouched: [10] });
  assert.equal(oneUsed.trig.durationMs, 450);
  assert.equal(oneUsed.midPose1, -1, 'used vein 1 stays at -1');
  assert.equal(oneUsed.midPose10, 0.5, 'untouched vein 10 reaches 0.5 at +225ms');
  assert.deepEqual(oneUsed.midFrame.lastLightUntouchedVeins, [10]);
  assert.deepEqual(oneUsed.midStats.lastFrameVeinGleamCells, { 10: 1 });
  assert.equal(oneUsed.midStats.lastFrameVeinGleamPeak, 1);
  assert.equal(oneUsed.midGleamStrokes.length, 1, 'Canvas draws exactly 1 vein rim gleam stroke for cell 10');
  assert.ok(oneUsed.midAmberStrokes.length >= 1, 'Distinct Dusk Ochre amber rim renders');
  assert.equal(oneUsed.afterFrame.idle, true, 'Settles cleanly to idle at +450ms');
  assert.equal(oneUsed.afterFrame.lastLightRimAlpha, 1.0);
  assert.equal(oneUsed.afterFrame.lastLightCubeTint, LIGHTING.lastLightCubeTint);
  assert.deepEqual(oneUsed.afterStats.lastFrameVeinGleamCells, {});
  assert.equal(oneUsed.afterStats.lastFrameVeinGleamPeak, 0);

  // 2. One used after 90-deg CW quarter-turn (logical 10 still solely eligible)
  const rotated = runCase({ untouched: [10], rotateCw: true });
  assert.equal(rotated.midPose1, -1);
  assert.equal(rotated.midPose10, 0.5);
  assert.deepEqual(rotated.midStats.lastFrameVeinGleamCells, { 10: 1 });
  assert.equal(rotated.midGleamStrokes.length, 1, 'Quarter-turn keeps gleam strictly on logical stone 10');
  assert.equal(rotated.afterFrame.idle, true);

  // 3. Both used (0 untouched veins -> 220ms rim-only, 0 vein gleam)
  const bothUsed = runCase({ untouched: [] });
  assert.equal(bothUsed.trig.durationMs, 220);
  assert.equal(bothUsed.midPose1, -1);
  assert.equal(bothUsed.midPose10, -1);
  assert.deepEqual(bothUsed.midFrame.lastLightUntouchedVeins, []);
  assert.deepEqual(bothUsed.midStats.lastFrameVeinGleamCells, {});
  assert.equal(bothUsed.midGleamStrokes.length, 0);
  assert.equal(bothUsed.midFrame.idle, true, 'Both-used settles to idle right after 220ms amber rim fade');
  assert.equal(bothUsed.afterFrame.lastLightRimAlpha, 1.0);

  // 4. Neither used (both veins 1 and 10 untouched -> both gleam)
  const neitherUsed = runCase({ untouched: [1, 10] });
  assert.equal(neitherUsed.midPose1, 0.5);
  assert.equal(neitherUsed.midPose10, 0.5);
  assert.deepEqual(neitherUsed.midStats.lastFrameVeinGleamCells, { 1: 1, 10: 1 });
  assert.equal(neitherUsed.midGleamStrokes.length, 2);
  assert.equal(neitherUsed.afterFrame.idle, true);
  assert.deepEqual(neitherUsed.afterStats.lastFrameVeinGleamCells, {});

  // 5. Classic ruleset (even if untouched indices passed, filtered to empty; zero vein gleam)
  const classic = runCase({ ruleset: 'classic', untouched: [1, 10] });
  assert.equal(classic.trig.durationMs, 220);
  assert.equal(classic.midPose1, -1);
  assert.equal(classic.midPose10, -1);
  assert.deepEqual(classic.midFrame.lastLightUntouchedVeins, []);
  assert.deepEqual(classic.midStats.lastFrameVeinGleamCells, {});
  assert.equal(classic.midGleamStrokes.length, 0);
  assert.ok(classic.midAmberStrokes.length >= 1, 'Classic still keeps distinct amber time rim');
  assert.equal(classic.afterFrame.idle, true);

  // 6. Reduced motion (0ms duration, static rim alpha=1, zero vein gleam, immediately idle)
  const reduced = runCase({ motionProfile: 'reduced', untouched: [10] });
  assert.equal(reduced.trig.durationMs, 0);
  assert.equal(reduced.midPose1, -1);
  assert.equal(reduced.midPose10, -1);
  assert.equal(reduced.midFrame.lastLightRimAlpha, 1.0);
  assert.equal(reduced.midFrame.idle, true);
  assert.deepEqual(reduced.midStats.lastFrameVeinGleamCells, {});
  assert.equal(reduced.midGleamStrokes.length, 0);
  assert.ok(reduced.midAmberStrokes.length >= 2, 'Reduced draws static double-weight amber rim without travel or pulse');
});

// W3-B01 (W4-S3-05: w4s3-anchor, w4s3-cost) Node Regression Suite:
// Verifies unified cell-local particle anchors, <=1 CSS px projected birth parity on 4x4 & 5x5
// across rest / mid-turn / reversal / detent, zero glyph-safe-zone intrusion, zero per-mote
// render allocations, <=32 pool & <=3 source-over passes under Bridge + Specimen (+100ms) overlap,
// Reduced (0 motes), cover purge (0 orphans), and 3D 3-shape instanced pools strictly below cubeTopY.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { PARTICLES } from '../src/js/config.js';
import {
  MOTE_SHAPES,
  MOTE_PALETTE,
  createParticlePool,
  evalRockInLake,
  evalRockInLakeInto,
  computePocketClampedLocalPos,
} from '../src/js/particles.js';
import { createTrayRig } from '../src/js/rig.js';
import {
  computeTrayLayout,
  compute25DStageMetrics,
  createTrayRenderer,
  projectCellLocal25DPoint,
} from '../src/js/render.js';
import {
  computeTray3DGridSpec,
  computeMoteWorldPos3D,
} from '../src/js/board3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOARD3D_SRC = fs.readFileSync(path.join(ROOT, 'src/js/board3d.js'), 'utf8');

function makeRecordingCanvas(w = 256, h = 256) {
  const ops = [];
  const ctx = {
    ops,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowBlur: 0,
    _verts: [],
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    scale() {}, translate() {}, rotate() {}, setTransform() {}, transform() {},
    beginPath() { this._verts = []; ops.push({ op: 'beginPath' }); },
    closePath() {},
    moveTo(x, y) { this._verts.push({ x, y }); },
    lineTo(x, y) { this._verts.push({ x, y }); },
    arc() {}, rect() {}, clip() {}, setLineDash() {},
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, alpha: this.globalAlpha }); },
    fill() {
      ops.push({
        op: 'fill',
        fillStyle: this.fillStyle,
        alpha: this.globalAlpha,
        composite: this.globalCompositeOperation,
        shadowBlur: this.shadowBlur,
        verts: this._verts.map((v) => ({ ...v })),
      });
    },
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

test('W4-S3-05: particles.js stores compact cell-local SoA (<=2048 B), clamps outside neighbor 72% glyph zones, and renders with 0 allocations', () => {
  assert.equal(typeof evalRockInLakeInto, 'function', 'particles.js exports zero-alloc evalRockInLakeInto');
  assert.equal(typeof computePocketClampedLocalPos, 'function', 'particles.js exports shared computePocketClampedLocalPos');

  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const pool = createParticlePool({ clock: clk, seed: 42, motionProfile: 'full' });

  // Compact SoA footprint <= 2048 bytes (preserves W4-S1-01 budget)
  const st0 = pool.getStats();
  assert.ok(st0.soaByteLength > 0 && st0.soaByteLength <= 2048, `SoA stays <= 2048 B (got ${st0.soaByteLength})`);
  assert.ok(pool._buffers.localReach instanceof Float32Array, 'localReach SoA buffer exists');
  assert.ok(pool._buffers.sizeRatio instanceof Float32Array, 'sizeRatio SoA buffer exists');

  // Verify evalRockInLakeInto parity with evalRockInLake
  const outCurve = { r: 0, scale: 0, alpha: 0 };
  for (const t of [0, 0.05, 0.1, 0.25, 0.42, 0.7, 0.99, 1.0]) {
    const ref = evalRockInLake(t);
    evalRockInLakeInto(t, outCurve);
    assert.ok(Math.abs(outCurve.r - ref.r) < 1e-9);
    assert.ok(Math.abs(outCurve.scale - ref.scale) < 1e-9);
    assert.ok(Math.abs(outCurve.alpha - ref.alpha) < 1e-9);
  }

  // Spawn Tier 3 Bridge at t=0 (22 motes), then Specimen at +100ms (throttled to 5 by rapid-sieve -> 27 <= 32, preserving all 22 young Tier 3 shards)
  const cubes5 = [0, 12, 24].map((cellIndex) => ({ x: 0, y: 0, cellIndex }));
  pool.spawnBurst({ kind: 'word_claim', cubes: cubes5, cubeSize: 45, wordLength: 5, isBridge: true, nowMs: 0 });
  assert.equal(pool.getActiveCount(), 22, '3x Bridge spawns 22 motes');
  pool.step(100);
  pool.spawnBurst({ kind: 'word_claim', cubes: [{ x: 0, y: 0, cellIndex: 24 }], cubeSize: 45, wordLength: 5, isSpecimen: true, nowMs: 100 });
  assert.ok(pool.getActiveCount() <= PARTICLES.poolSize, `pool strictly <= ${PARTICLES.poolSize}`);
  assert.equal(pool.getActiveCount(), 27, '22 Bridge + 5 rapid-sieve Specimen = 27 <= 32');
  const liveSnap = pool.getActiveMotesSnapshot();
  assert.equal(liveSnap.filter((m) => m.tier === 3).length, 22, 'all 22 young Tier 3 Bridge shards protected from eviction');
  assert.equal(liveSnap.filter((m) => m.shape === MOTE_SHAPES.SPARK_4PT).length, 5, '5 Specimen 4-pt rose sparks live alongside Bridge');

  // Check neighbor 72% glyph safe-zone clearance for every active mote on tight 5x5 strideRatio (1.088)
  const tightStride = 1.088;
  const neighborSafeStart = tightStride - 0.36; // 0.728
  const outLocal = { x: 0, y: 0 };
  const buf = pool._buffers;
  for (let i = 0; i < PARTICLES.poolSize; i++) {
    if (buf.active[i] === 0) continue;
    for (const rVal of [-0.06, 0, 0.5, 0.94, 1.0]) {
      computePocketClampedLocalPos(i, buf, rVal, tightStride, outLocal);
      const radMax = buf.sizeRatio[i] * 1.25; // worst-case SPARK_4PT outer tip
      assert.ok(
        Math.abs(outLocal.x) + radMax <= neighborSafeStart + 1e-5,
        `slot ${i} |x|+rad (${Math.abs(outLocal.x) + radMax}) clears neighbor 72% glyph zone (${neighborSafeStart})`,
      );
      assert.ok(
        Math.abs(outLocal.y) + radMax <= neighborSafeStart + 1e-5,
        `slot ${i} |y|+rad (${Math.abs(outLocal.y) + radMax}) clears neighbor 72% glyph zone (${neighborSafeStart})`,
      );
    }
  }

  // Zero-alloc renderProjected preserves <= 3 source-over passes & 0 shadowBlur
  const canvas = makeRecordingCanvas(256, 256);
  let projCalls = 0;
  const passes = pool.renderProjected(canvas._ctx, (cellIdx, lx, ly, radRatio, ang, out) => {
    projCalls++;
    out.x = 128 + lx * 45;
    out.y = 128 + ly * 45;
    out.radius = Math.max(1.5, radRatio * 45);
    out.angle = ang;
    return true;
  }, { strideRatio: tightStride });

  assert.ok(passes >= 1 && passes <= PARTICLES.maxPassesPerFrame, `passes <= 3 (got ${passes})`);
  assert.ok(projCalls > 0, 'renderProjected projected active motes');
  assert.equal(pool.getStats().renderAllocations, 0, 'zero per-mote allocations during renderProjected');
  const fills = canvas._ctx.ops.filter((o) => o.op === 'fill');
  assert.equal(fills.length, passes);
  for (const f of fills) {
    assert.equal(f.composite, 'source-over');
    assert.equal(f.shadowBlur, 0);
  }
});

test('W4-S3-05: 2.5D per-mote projection hits <= 1.0 CSS px birth accuracy on 256px 5x5 corners (0, 12, 24) across rest, mid-turn, reversal & detent', () => {
  assert.equal(typeof projectCellLocal25DPoint, 'function', 'render.js exports projectCellLocal25DPoint');

  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const pool = createParticlePool({ clock: clk, seed: 42, motionProfile: 'full' });
  const rig = createTrayRig({ clock: clk, particles: pool, gridSize: 5, cubeSize: 45, ruleset: 'quartz', veinIndices: [0, 24], startVeiled: false });
  const canvas = makeRecordingCanvas(256, 256);
  const renderer = createTrayRenderer({
    canvas,
    createCanvas: makeRecordingCanvas,
    clock: clk,
    rig,
    particles: pool,
    width: 256,
    height: 256,
    gridSize: 5,
    dpr: 1,
    faces: new Array(25).fill('A'),
    veinIndices: [0, 24],
    ruleset: 'quartz',
  });

  const layout = renderer.getLayout();
  const metrics = renderer.getStageMetrics();

  // A. Exact detent continuity (rot=0, theta=+PI/2 vs rot=1, theta=0) and reversal continuity for cells 0, 12, 24
  const pBefore = { x: 0, y: 0, rowScale: 1, scaleX: 1, scaleY: 1 };
  const pAfter = { x: 0, y: 0, rowScale: 1, scaleX: 1, scaleY: 1 };
  for (const cellIdx of [0, 12, 24]) {
    for (const [lx, ly] of [[-0.34, -0.34], [0.34, -0.34], [0.34, 0.34], [-0.34, 0.34]]) {
      projectCellLocal25DPoint(cellIdx, lx, ly, layout, 0, Math.PI * 0.5, 1, -metrics.recessDropPx * 0.2, metrics, pBefore);
      projectCellLocal25DPoint(cellIdx, lx, ly, layout, 1, 0, 1, -metrics.recessDropPx * 0.2, metrics, pAfter);
      const jumpPx = Math.hypot(pBefore.x - pAfter.x, pBefore.y - pAfter.y);
      assert.ok(jumpPx <= 0.01, `cell ${cellIdx} (${lx},${ly}) detent continuity jump <= 0.01 CSS px (got ${jumpPx.toFixed(4)})`);
    }
  }

  // B. Spawn single-cell bursts on cell 0 (top-left corner), cell 12 (center), and cell 24 (bottom-right corner)
  // Pass intentionally WRONG frozen screen coords {x: 999, y: -999} to prove render.js ignores stale screen offsets!
  for (const cellIdx of [0, 12, 24]) {
    rig.configure({ rotation: 0 });
    pool.purgeAll();
    pool.spawnBurst({
      kind: 'word_claim',
      cubes: [{ x: 999, y: -999, cellIndex: cellIdx }],
      cubeSize: layout.cubeSize,
      wordLength: 7, // Tier 3 (280ms) stays alive across rest -> mid-turn -> reversal -> detent
      nowMs: cellIdx * 1000,
    });
    pool.step(12);

    // Measure rendered teal rhombus centroids at rest, mid-turn (CW), reversed mid-turn (CCW), and post-detent (rot=1)!
    for (const stage of ['rest', 'mid_turn', 'reversed_turn', 'post_detent']) {
      if (stage === 'mid_turn') {
        rig.rotate(1);
        rig.step(40);
      } else if (stage === 'reversed_turn') {
        rig.rotate(-1);
        rig.step(15);
      } else if (stage === 'post_detent') {
        rig.configure({ rotation: 1 });
      }
      const f = rig.getFrameState();
      canvas._ctx.ops.length = 0;
      renderer.renderFrame();

      const tealFill = canvas._ctx.ops.find((o) => o.op === 'fill' && o.fillStyle === MOTE_PALETTE[0]);
      assert.ok(tealFill && tealFill.verts.length >= 4, `[cell ${cellIdx} ${stage}] rendered teal rhombus vertices`);

      // Each CHAMFERED_RHOMBUS is 4 vertices -> compute centroid of first rendered shard and compare to exact projection!
      const buf = pool._buffers;
      let firstSlot = -1;
      for (let s = 0; s < PARTICLES.poolSize; s++) {
        if (buf.active[s] === 1 && buf.colorIdx[s] === 0 && buf.delayMs[s] <= 0) { firstSlot = s; break; }
      }
      assert.ok(firstSlot >= 0);
      const t = buf.ageMs[firstSlot] / buf.lifeMs[firstSlot];
      const curve = evalRockInLake(t);
      const loc = { x: 0, y: 0 };
      computePocketClampedLocalPos(firstSlot, buf, curve.r, layout.cellStride / layout.cubeSize, loc);
      const expected = projectCellLocal25DPoint(
        cellIdx, loc.x, loc.y, layout,
        f.rotation, f.thetaRad, f.gridScale, -metrics.recessDropPx * 0.2, metrics,
      );
      let cx = 0;
      let cy = 0;
      for (let k = 0; k < 4; k++) { cx += tealFill.verts[k].x; cy += tealFill.verts[k].y; }
      cx /= 4; cy /= 4;
      const errPx = Math.hypot(cx - expected.x, cy - expected.y);
      assert.ok(errPx <= 1.0, `[cell ${cellIdx} ${stage}] projected birth origin <= 1.0 CSS px (got ${errPx.toFixed(4)} px)`);
    }
  }

  // C. Cover & Reduced leave 0 orphans
  rig.snapVeilClosed();
  assert.equal(pool.getActiveCount(), 0, 'cover purges all motes (0 orphans)');
  rig.openFromPause();
  rig.setMotionProfile('reduced');
  pool.spawnBurst({ kind: 'word_claim', cubes: [{ x: 0, y: 0, cellIndex: 0 }], cubeSize: 45, wordLength: 5, isBridge: true, nowMs: 1000 });
  assert.equal(pool.getActiveCount(), 0, 'Reduced mode spawns 0 moving shards');

  renderer.destroy();
});

test('W4-S3-05: 3D computeMoteWorldPos3D matches cell-local chamfer below cubeTopY, and board3d.js uses 3 zero-alloc shape pools', () => {
  assert.equal(typeof computeMoteWorldPos3D, 'function', 'board3d.js exports computeMoteWorldPos3D');

  for (const gridSize of [4, 5]) {
    const spec = computeTray3DGridSpec(gridSize);
    const halfWell = spec.innerSpan * 0.5 - 0.03;
    const out = { x: 0, y: 0, z: 0 };
    for (const cellIdx of [0, Math.floor((gridSize * gridSize) / 2), gridSize * gridSize - 1]) {
      const cell = spec.cells[cellIdx];
      for (const rVal of [-0.06, 0, 0.5, 1.0]) {
        computeMoteWorldPos3D(spec, cellIdx, 0.34, 0.34, rVal, out);
        // Strictly inside tray inner well and strictly below cubeTopY (zero glyph overlap!)
        assert.ok(Math.abs(out.x) <= halfWell + 1e-6, `${gridSize}x${gridSize} cell ${cellIdx} wx inside inner well`);
        assert.ok(Math.abs(out.z) <= halfWell + 1e-6, `${gridSize}x${gridSize} cell ${cellIdx} wz inside inner well`);
        assert.ok(out.y < spec.cubeTopY - 0.02, `${gridSize}x${gridSize} cell ${cellIdx} wy (${out.y.toFixed(4)}) strictly below cubeTopY (${spec.cubeTopY.toFixed(4)})`);
        // For central cell (no well clamp), exact cell-local anchor!
        if (cellIdx === Math.floor((gridSize * gridSize) / 2)) {
          assert.ok(Math.abs(out.x - (cell.x + 0.34 * spec.cubeSpan)) < 1e-6, '3D central cell exact X chamfer anchor');
          assert.ok(Math.abs(out.z - (cell.z + 0.34 * spec.cubeSpan)) < 1e-6, '3D central cell exact Z chamfer anchor');
        }
      }
    }
  }

  // board3d.js structural invariants: zero getActiveMotesSnapshot() during rendering, 3 distinct shape pools
  const syncIdx = BOARD3D_SRC.indexOf('function syncParticles3D()');
  assert.ok(syncIdx > 0, 'syncParticles3D exists in board3d.js');
  const syncBody = BOARD3D_SRC.slice(syncIdx, syncIdx + 4200);
  assert.equal(syncBody.includes('getActiveMotesSnapshot'), false, 'syncParticles3D never calls allocating getActiveMotesSnapshot()');
  assert.match(BOARD3D_SRC, /buildSpark4PtMoteGeometry/, 'board3d.js builds distinct 4-point Rose Specimen star geometry');
  assert.match(BOARD3D_SRC, /buildMatteSpeckMoteGeometry/, 'board3d.js builds distinct matte shale speck geometry');
  assert.match(BOARD3D_SRC, /moteRhombusInst/, 'board3d.js maintains pre-allocated rhombus InstancedMesh');
  assert.match(BOARD3D_SRC, /moteSparkInst/, 'board3d.js maintains pre-allocated spark InstancedMesh');
  assert.match(BOARD3D_SRC, /moteSpeckInst/, 'board3d.js maintains pre-allocated speck InstancedMesh');
});

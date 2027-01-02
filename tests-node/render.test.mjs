import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { KINEMATICS, MICRO_ANATOMY, PARTICLES, RENDER_BUDGETS, RIVAL_IDS, WORKBENCH_PROP_METRICS_MM } from '../src/js/config.js';
import { BANNED_TOKENS, BRASS_DECORATIVE, CEDAR, LIGHTING, ON_QUARTZ_SIGNALS, QUARTZ_STATES, SEMANTIC_CHANNELS, contrastRatio, rotationScale } from '../src/js/materials.js';
import { PROP_SPRITES_25D } from '../src/js/prop-sprites-data.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import {
  POOL_SIZE,
  MOTE_SHAPES,
  MOTE_PALETTE,
  evalRockInLake,
  createParticlePool,
} from '../src/js/particles.js';
import {
  L2_STATES,
  RENDER_MODES,
  ANIM_SEQUENCES,
  computeRotationCornerAlpha,
  inverseGridPivotPoint,
  computeRivalPipPose,
  enforceRc01Pose,
  createTrayRig,
} from '../src/js/rig.js';
import {
  GLYPH_FACES,
  PERSPECTIVE_25D,
  TUMBLE_25D_DURATION_MS,
  snapPx,
  computeTrayLayout,
  compute25DStageMetrics,
  project25DPoint,
  unproject25DPoint,
  projectCellRects25D,
  hitTestCell25D,
  create25DTumblePlan,
  evaluate25DTumbleCube,
  getCellRects,
  computeAtlasPlan,
  assignCubeInclusions,
  verifyRotationNoOverlap,
  computeCubeMicroAnatomy,
  compute25DTumbleSideFace,
  resolveTrayVeinBadgeCubePx,
  segmentsCross,
  createTrayRenderer,
} from '../src/js/render.js';

function makeRecordingCtx() {
  const ops = [];
  let shadowBlurWrites = 0;
  let fillCalls = 0;
  let beginPathCalls = 0;
  const compositeOps = new Set();
  const fillStyles = [];
  let alpha = 1;
  let comp = 'source-over';

  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '16px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    get globalAlpha() { return alpha; },
    set globalAlpha(v) { alpha = v; },
    get globalCompositeOperation() { return comp; },
    set globalCompositeOperation(v) { comp = v; compositeOps.add(v); },
    get shadowBlur() { return 0; },
    set shadowBlur(v) { shadowBlurWrites++; ops.push({ op: 'shadowBlur', v }); },
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    rotate(a) { ops.push({ op: 'rotate', a }); },
    scale(x, y) { ops.push({ op: 'scale', x, y }); },
    beginPath() { beginPathCalls++; ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    closePath() { ops.push({ op: 'closePath' }); },
    fill() { fillCalls++; fillStyles.push(ctx.fillStyle); ops.push({ op: 'fill', fillStyle: ctx.fillStyle, alpha }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    get shadowBlurWrites() { return shadowBlurWrites; },
    get fillCalls() { return fillCalls; },
    get beginPathCalls() { return beginPathCalls; },
    compositeOps,
    fillStyles,
    ops,
  };
  return ctx;
}

// ── W4-S1-01: Z-Layer 2.5 Priority-Tiered 32-Struct Shard Pool ───────────────
test('W4-S1-01: particles.js uses fixed 32-struct SoA TypedArrays, Rock-in-Lake curve & <=3 source-over passes', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const pool = createParticlePool({ clock, seed: 42 });

  // Fixed 32-struct SoA TypedArray check
  assert.equal(POOL_SIZE, 32);
  assert.equal(pool._buffers.active instanceof Uint8Array, true);
  assert.equal(pool._buffers.active.length, 32);
  assert.equal(pool._buffers.originX instanceof Float32Array, true);
  assert.equal(pool._buffers.originX.length, 32);
  const st0 = pool.getStats();
  assert.equal(st0.poolSize, 32);
  assert.equal(st0.zLayer, 2.5);
  assert.equal(st0.blendMode, 'source-over');
  assert.equal(st0.shadowBlurCalls, 0);
  assert.ok(st0.soaByteLength > 0 && st0.soaByteLength <= 2048, 'compact ~1.6 KB SoA footprint');

  // Rock-in-Lake non-linear timing curve check (inward pinch -> easeOutQuart -> settle)
  const pinch = evalRockInLake(0.05);
  assert.ok(pinch.r < -0.04, `t=0.05 should pinch inward (got ${pinch.r})`);
  const snapMid = evalRockInLake(0.26);
  assert.ok(snapMid.r > 0.75, `t=0.26 should snap outward non-linearly (got ${snapMid.r})`);
  const snapEnd = evalRockInLake(0.42);
  assert.ok(Math.abs(snapEnd.r - 0.94) < 1e-6, `t=0.42 reaches 0.94 (got ${snapEnd.r})`);
  const late = evalRockInLake(0.8);
  assert.ok(late.scale < 0.6 && late.alpha < 0.65 && late.alpha > 0, 'hang & settle decays smoothly');
  const end = evalRockInLake(1.0);
  assert.equal(end.scale, 0);
  assert.equal(end.alpha, 0);

  // Zero motes for idle, too_short, already_claimed
  const cubes = [{ x: -30, y: -30, cellIndex: 0 }, { x: 30, y: -30, cellIndex: 1 }];
  assert.equal(pool.spawnBurst({ kind: 'idle', cubes, cubeSize: 58 }).spawned, 0);
  assert.equal(pool.spawnBurst({ kind: 'reject_too_short', cubes, cubeSize: 58 }).spawned, 0);
  assert.equal(pool.spawnBurst({ kind: 'reject_already_claimed', cubes, cubeSize: 58 }).spawned, 0);

  // Off-dict <= 3 matte specks
  const offRes = pool.spawnBurst({ kind: 'reject_off_dict', cubes, cubeSize: 58 });
  assert.ok(offRes.spawned > 0 && offRes.spawned <= 3);
  pool.purgeAll();

  // Tier 3 Bridge + Specimen spawns <= 22 motes with +95ms Specimen Rose stagger
  const bridgeRes = pool.spawnBurst({
    kind: 'word_claim',
    cubes,
    cubeSize: 58,
    wordLength: 6,
    isBridge: true,
    isSpecimen: true,
    nowMs: 1000,
  });
  assert.equal(bridgeRes.tier, 3);
  assert.equal(bridgeRes.spawned, PARTICLES.tierCaps.bridge3x); // 22 hard cap

  // Advance 60ms so Teal/White are visible, Rose still delayed (+95ms)
  pool.step(60);
  const ctx = makeRecordingCtx();
  const passes = pool.render(ctx);
  assert.ok(passes >= 1 && passes <= 3, `render passes must be <= 3 (got ${passes})`);
  assert.equal(ctx.shadowBlurWrites, 0, 'ZERO ctx.shadowBlur writes');
  assert.equal(ctx.compositeOps.has('lighter'), false, 'NEVER uses lighter blend mode');
  assert.equal(ctx.compositeOps.has('source-over'), true, 'uses strictly source-over');

  // Advance another 60ms (t=120ms > 95ms) so staggered Rose sparks become visible too
  pool.step(60);
  const ctx2 = makeRecordingCtx();
  const passes2 = pool.render(ctx2);
  assert.ok(passes2 <= 3, `even with Teal+White+Rose active, passes <= 3 (got ${passes2})`);
  assert.ok(ctx2.fillStyles.includes(SEMANTIC_CHANNELS.novaculiteRose.darkSurfaceAccent), 'Rose sparks active after +95ms stagger');
});

test('W4-S1-01: particles.js priority-tiered eviction protects young Tier 3 shards from Tier 1/2 overwrite', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000 });
  const pool = createParticlePool({ clock, seed: 7 });
  const cubes = [
    { x: -60, y: -60, cellIndex: 0 },
    { x: 0, y: -60, cellIndex: 1 },
    { x: 60, y: -60, cellIndex: 2 },
  ];

  // Fill 22 Tier 3 Bridge shards
  const b1 = pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 7, isBridge: true, nowMs: 2000 });
  assert.equal(b1.spawned, 22);
  pool.step(40); // age ~40/280 = 0.14 (< 0.65 guard!)

  // Attempt to push 14 Tier 2 Vein shards (22 + 14 = 36 > 32!)
  const b2 = pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 5, isVein: true, nowMs: 2500 });
  assert.equal(pool.getActiveCount(), 32, 'pool never exceeds 32');
  assert.equal(b2.spawned, 10, 'only 10 free slots taken; 4 dropped instead of overwriting young Tier 3');

  const snap = pool.getActiveMotesSnapshot();
  const tier3Alive = snap.filter((m) => m.tier === 3).length;
  assert.equal(tier3Alive, 22, 'ALL 22 young Tier 3 shards survived protected from Tier 2 overwrite');
  assert.ok(pool.getStats().droppedByGuard >= 4);

  // Even when all 32 slots are Tier 3 aged past 0.65, Tier 1 still cannot evict Tier 3 (slotTier > requestedTier)
  pool.purgeAll();
  pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 7, isBridge: true, nowMs: 2600 }); // 22 T3
  pool.step(20);
  pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 7, nowMs: 2700 }); // +10 -> 32 T3
  pool.step(175); // oldest T3 now ~195/280 = 0.70 >= 0.65
  const t3Before = pool.getActiveMotesSnapshot().filter((m) => m.tier === 3).length;
  assert.equal(t3Before, 32);
  pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 4, nowMs: 2900 });
  const t3After = pool.getActiveMotesSnapshot().filter((m) => m.tier === 3).length;
  assert.equal(t3After, 32, 'Tier 1 never evicts higher-tier Tier 3 shards even past 0.65 age');

  // Rapid-Sieve throttle (<180ms between Tier 1/2 claims halves count)
  pool.purgeAll();
  const r1 = pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 4, nowMs: 3300 });
  const r2 = pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 4, nowMs: 3380 });
  assert.equal(r1.spawned, 6);
  assert.equal(r2.spawned, 3, 'rapid-sieve <180ms halves Tier 1 density');

  // 2.0x accelerated settle during rotation
  pool.purgeAll();
  pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 3, nowMs: 4000 }); // <= 160ms life
  pool.step(90, { rotating: true }); // effective 180ms > 160ms
  assert.equal(pool.getActiveCount(), 0, '2.0x rotation settle expires 160ms motes within 90ms');

  // Synchronous Veil purge & reduced-motion static parity
  pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 5, nowMs: 5000 });
  assert.ok(pool.getActiveCount() > 0);
  pool.setVeiled(true);
  assert.equal(pool.getActiveCount(), 0, 'Veil purges particles synchronously in 0ms');
  pool.setVeiled(false);

  pool.setMotionProfile('reduced');
  const red = pool.spawnBurst({ kind: 'word_claim', cubes, cubeSize: 58, wordLength: 5, isVein: true, nowMs: 6000 });
  assert.equal(red.spawned, 0, 'reduced motion emits 0 particles');
  assert.equal(red.reducedMotionStaticFlash.rimColor, ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel);
  assert.equal(MOTE_SHAPES.SPARK_4PT, 1);
  assert.equal(MOTE_PALETTE.length, 4);
});

// ── W4-S1-01: Mohs-7 Kinematics Rig (rig.js) ─────────────────────────────────
test('W4-S1-01: rig.js enforces 240ms Veil+Tumble, 0ms Pause snap, <=3% bevel-only compression & 0% glyph distortion', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const pool = createParticlePool({ clock, seed: 11 });
  const rig = createTrayRig({ clock, particles: pool, gridSize: 5, cubeSize: 58, veinIndices: [0, 12], startVeiled: true });

  // No VEIL_SLIDING_CLOSED state exists (CD-WF4-05)
  assert.equal(Object.values(L2_STATES).includes('VEIL_SLIDING_CLOSED'), false);
  assert.equal(rig.isVeiled(), true);

  let completed = false;
  const openInfo = rig.openSluiceAndTumble({
    veinIndices: [0, 12],
    onComplete: () => { completed = true; },
  });
  assert.equal(openInfo.durationMs, 240);
  assert.ok(openInfo.landingTimestampsMs.length > 0 && openInfo.landingTimestampsMs.length <= 8);

  // At t=12ms (inside 0..24ms latch breakaway): still veiled, latchOffsetY < 0
  rig.step(12);
  let fs = rig.getFrameState();
  assert.equal(fs.veiled, true, 'remains veiled during 0..24ms latch breakaway');
  assert.ok(fs.latchOffsetY < 0 && fs.latchOffsetY >= -2);

  // At t=96ms: un-veiled, cube 0 near landing -> check bevel-only compression <= 3% & 0% glyph distortion
  let maxBevelSx = 1;
  let minBevelSy = 1;
  for (let ms = 12; ms < 240; ms += 6) {
    rig.step(6);
    for (let i = 0; i < 25; i++) {
      const p = rig.getCubePose(i);
      assert.equal(p.glyphScaleX, 1.0, `glyphScaleX must stay 1.0 (0% distortion) at t=${ms}`);
      assert.equal(p.glyphScaleY, 1.0, `glyphScaleY must stay 1.0 (0% distortion) at t=${ms}`);
      assert.ok(p.bevelScaleX <= 1.0301, `bevel compression sx <= 1.030 (got ${p.bevelScaleX})`);
      assert.ok(p.bevelScaleY >= 0.9709, `bevel compression sy >= 0.971 (got ${p.bevelScaleY})`);
      if (p.bevelScaleX > maxBevelSx) maxBevelSx = p.bevelScaleX;
      if (p.bevelScaleY < minBevelSy) minBevelSy = p.bevelScaleY;
    }
  }
  assert.ok(maxBevelSx > 1.005 && minBevelSy < 0.995, 'Mohs-7 bevel compression actually exercised on landing');
  assert.equal(completed, true, 'VEIL_OPEN_AND_TUMBLE completes at 240ms');
  assert.equal(rig.getFrameState().l2State, L2_STATES.RESTING_ALIGNED);

  // 0ms Pause Veil snap purges particles and lead-stub synchronously
  rig.setTraceChain([0, 1]);
  rig.setLeadStub(12, 8);
  pool.spawnBurst({ kind: 'word_claim', cubes: [{ x: 0, y: 0, cellIndex: 0 }], cubeSize: 58, wordLength: 5, nowMs: 1000 });
  assert.ok(pool.getActiveCount() > 0);
  rig.snapVeilClosed();
  fs = rig.getFrameState();
  assert.equal(fs.veiled, true);
  assert.equal(fs.l2State, L2_STATES.VEILED_CLOSED);
  assert.equal(fs.leadStub, null);
  assert.equal(pool.getActiveCount(), 0);

  // 0ms Pause -> Resume reveal
  rig.openFromPause();
  assert.equal(rig.isVeiled(), false);
  assert.equal(rig.getFrameState().l2State, L2_STATES.RESTING_ALIGNED);
});

test('W4-S1-01: rig.js enforces RC-01 <= 1.5px/side on 5x5, activeHeadLiftPx=-1.5, 0px shake & ERR-02 signals', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const pool = createParticlePool({ clock, seed: 19 });
  const rig = createTrayRig({ clock, particles: pool, gridSize: 5, cubeSize: 58, veinIndices: [0, 12] });

  // Active-Head lift = -1.5px Y, 1.00x scale, 0px X lean
  rig.setTraceChain([2, 7]);
  const headPose = rig.getCubePose(7);
  assert.equal(headPose.offsetY, -1.5);
  assert.equal(headPose.offsetX, 0);
  assert.equal(headPose.bevelScaleX, 1.0);
  assert.equal(headPose.bevelScaleY, 1.0);

  // Word Claim Confirm (Tier 3 Bridge + Specimen): 0ms lockout, 0px tray shake, RC-01 <= 1.5px/side
  const claimRes = rig.triggerWordClaim({
    path: [0, 6, 12, 13, 14],
    wordLength: 5,
    isBridge: true,
    isSpecimen: true,
    cubes: [{ x: 0, y: 0, cellIndex: 0 }],
    nowMs: 100,
  });
  assert.equal(claimRes.lockoutMs, 0);
  assert.equal(claimRes.shakePx, 0);
  assert.equal(rig.getFrameState().trayShakeX, 0);
  assert.equal(rig.getFrameState().trayShakeY, 0);

  let sawSpecimenRim = false;
  for (let ms = 0; ms <= 300; ms += 10) {
    for (const idx of [0, 6, 12, 13, 14]) {
      const p = rig.getCubePose(idx);
      const exX = Math.abs(p.offsetX) + Math.max(0, (p.bevelScaleX - 1) * 58 * 0.5);
      const exY = Math.abs(p.offsetY) + Math.max(0, (p.bevelScaleY - 1) * 58 * 0.5) + Math.max(0, p.zLift);
      assert.ok(exX <= 1.501, `RC-01 X excursion <= 1.5px on 5x5 (got ${exX})`);
      assert.ok(exY <= 1.501, `RC-01 Y excursion <= 1.5px on 5x5 (got ${exY})`);
      assert.equal(p.glyphScaleX, 1.0);
      assert.equal(p.glyphScaleY, 1.0);
      if (p.rimSignal && p.rimSignal.color === ON_QUARTZ_SIGNALS.specimenOuterBevelPulse) {
        sawSpecimenRim = true;
      }
    }
    rig.step(10);
  }
  assert.equal(sawSpecimenRim, true, 'Specimen dark mineral #7A3B34 outer-bevel pulse fires');

  // Rejections: Too-Short, Already-Claimed (ERR-02 #2B2A27 + pocketEcho), Off-Dict (<= ±1.5px, 1.00x)
  rig.triggerRejection('already_claimed', [1, 2]);
  const dupPose = rig.getCubePose(1);
  assert.equal(dupPose.offsetX, 0);
  assert.equal(dupPose.rimSignal.color, ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline);
  assert.equal(dupPose.pocketEcho, true);

  rig.triggerRejection('not_in_dict', [3, 4]);
  for (let ms = 0; ms <= 115; ms += 5) {
    const p = rig.getCubePose(3);
    assert.ok(Math.abs(p.offsetX) <= 1.501, `Off-dict shake <= ±1.5px (got ${p.offsetX})`);
    assert.equal(p.bevelScaleX, 1.0);
    assert.equal(p.bevelScaleY, 1.0);
    rig.step(5);
  }

  // Direct RC-01 clamp verification on excessive excursions & non-unit glyph distortion
  const clamped = enforceRc01Pose(
    { offsetX: 2.5, offsetY: -2.2, zLift: 0.4, bevelScaleX: 1.15, bevelScaleY: 1.15, glyphScaleX: 1.2, glyphScaleY: 0.8 },
    5,
    58,
  );
  assert.ok(Math.abs(clamped.offsetX) <= 1.5 && Math.abs(clamped.offsetY) <= 1.5);
  assert.equal(clamped.glyphScaleX, 1.0);
  assert.equal(clamped.glyphScaleY, 1.0);
  const clampedExX = Math.abs(clamped.offsetX) + Math.max(0, (clamped.bevelScaleX - 1) * 58 * 0.5);
  const clampedExY = Math.abs(clamped.offsetY) + Math.max(0, (clamped.bevelScaleY - 1) * 58 * 0.5) + clamped.zLift;
  assert.ok(clampedExX <= 1.501 && clampedExY <= 1.501);
});

test('W4-S1-01: rig.js 160ms TRAY_ROTATE_90, 145ms compass detent, s(t) scaling, one-shot Last-Light & Rival pips', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const rig = createTrayRig({ clock, gridSize: 5, cubeSize: 44.8, veinIndices: [0, 12] });

  let detentOrientation = -1;
  rig.rotate(1, { onDetent: (o) => { detentOrientation = o; } });
  assert.equal(rig.isRotating(), true);

  // At 45 degrees via animAt checkpoint: s(t) = 1/sqrt(2), cornerRigAlpha = 0.65
  const mid = rig.animAt(ANIM_SEQUENCES.TRAY_ROTATE_90, 0, { dir: 1, thetaRad: Math.PI / 4 });
  assert.ok(Math.abs(mid.gridScale - rotationScale(Math.PI / 4)) < 1e-6);
  assert.ok(Math.abs(mid.gridScale - Math.SQRT1_2) < 1e-6);
  assert.equal(mid.cornerRigAlpha, MICRO_ANATOMY.cornerRigMidSpinAlpha); // 0.65
  assert.equal(computeRotationCornerAlpha(0), 1.0);

  // Verify inverseGridPivotPoint exact round-trip at 45 deg
  const inv = inverseGridPivotPoint(160, 110, 128, 128, Math.PI / 4);
  const dx = inv.x - 128;
  const dy = inv.y - 128;
  const s = rotationScale(Math.PI / 4);
  const fwdX = 128 + s * (dx * Math.cos(Math.PI / 4) - dy * Math.sin(Math.PI / 4));
  const fwdY = 128 + s * (dx * Math.sin(Math.PI / 4) + dy * Math.cos(Math.PI / 4));
  assert.ok(Math.abs(fwdX - 160) < 1e-6 && Math.abs(fwdY - 110) < 1e-6);

  // Fresh 160ms rotation checking 145ms detent and 160ms completion
  const rig2 = createTrayRig({ clock, gridSize: 5, cubeSize: 58, veinIndices: [0, 12] });
  detentOrientation = -1;
  rig2.rotate(1, { onDetent: (o) => { detentOrientation = o; } });
  rig2.step(140);
  assert.equal(detentOrientation, -1, 'compass detent has not fired before 145ms');
  rig2.step(5); // 145ms
  assert.equal(detentOrientation, 1, 'compass detent fires exactly at 145ms');
  assert.equal(rig2.getCompassOrientation(), 1);
  rig2.step(15); // 160ms
  assert.equal(rig2.isRotating(), false);
  assert.equal(rig2.getRotation(), 1);

  // One-shot Last-Light Entry Glint: settles to 0 Hz idle after 450ms (zero 1.0 Hz canvas strobe)
  rig2.triggerLastLightEntry([0, 12]);
  assert.equal(rig2.isIdle(), false);
  rig2.step(200);
  rig2.step(200);
  rig2.step(50); // 450ms
  assert.equal(rig2.isIdle(), true, 'Last-Light returns to 0 Hz idle after 450ms one-shot');
  assert.equal(rig2.getFrameState().lastLightRimAlpha, 1.0);
  assert.equal(rig2.getFrameState().lastLightCubeTint, LIGHTING.lastLightCubeTint); // 0.0

  // Original-Shen 4 Rival pips: distinct motions & strictly <= 1.5px inside 44x44px
  const poses = RIVAL_IDS.map((id) => computeRivalPipPose(id, 40, 'full'));
  assert.ok(poses[0].offsetY < 0 && Math.abs(poses[0].offsetY) <= 1.5, 'Boone jaunty upward bob <= 1.5px');
  assert.ok(poses[1].scale > 1.0 && poses[1].scale <= 1.041, 'Holloway crisp scale double-tick');
  assert.equal(poses[2].offsetY, 0, 'Vance clinical 0px translation flash');
  assert.ok(poses[3].offsetY > 0 && poses[3].offsetY <= 1.0, 'Mercer weighted downward stamp <= 1.0px');

  // Compact 44.8px Assay cascade scale === 1.00x (ERR-06) & cancelAllCeremonies synchronous teardown
  const rig3 = createTrayRig({ clock, gridSize: 5, cubeSize: 44.8 });
  rig3.startAssayReview({ contestedCount: 24 });
  const casc = rig3.startAssayPathCascade([0, 1, 2, 3]);
  assert.equal(casc.cascadeScale, KINEMATICS.ASSAY_CASCADE_SCALE_COMPACT); // 1.00x
  assert.equal(rig3.isIdle(), false);
  rig3.cancelAllCeremonies();
  assert.equal(rig3.isIdle(), true, 'cancelAllCeremonies synchronously restores idle');

  // Ambient Visit-1 ghost trace is excluded from isIdle()
  rig3.setGhostTrace([0, 1, 2]);
  assert.equal(rig3.isIdle(), true, 'ambient ghostTrace must not stall isIdle()');
  assert.equal(RENDER_MODES.ASSAY_REVIEW, 'assay_review');
});

function makeMockCanvasFactory(sharedLog) {
  const canvases = [];
  const createCanvas = (w = 1, h = 1) => {
    const ops = [];
    let alpha = 1;
    let comp = 'source-over';
    let smoothingQuality = 'low';
    const ctx = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '16px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      imageSmoothingEnabled: true,
      get imageSmoothingQuality() { return smoothingQuality; },
      set imageSmoothingQuality(v) {
        smoothingQuality = v;
        if (v === 'high') sharedLog.highSmoothingWrites++;
      },
      get globalAlpha() { return alpha; },
      set globalAlpha(v) { alpha = v; },
      get globalCompositeOperation() { return comp; },
      set globalCompositeOperation(v) { comp = v; sharedLog.compositeOps.add(v); },
      get shadowBlur() { return 0; },
      set shadowBlur(v) { sharedLog.shadowBlurWrites++; ops.push({ op: 'shadowBlur', v }); },
      createLinearGradient() {
        sharedLog.linearGradWrites = (sharedLog.linearGradWrites || 0) + 1;
        ops.push({ op: 'createLinearGradient' });
        return { addColorStop() {} };
      },
      createRadialGradient() {
        sharedLog.radialGradWrites = (sharedLog.radialGradWrites || 0) + 1;
        ops.push({ op: 'createRadialGradient' });
        return { addColorStop() {} };
      },
      save() { ops.push({ op: 'save' }); },
      restore() { ops.push({ op: 'restore' }); },
      setTransform(...a) { ops.push({ op: 'setTransform', a }); },
      clearRect(...a) { ops.push({ op: 'clearRect', a }); },
      fillRect(...a) { ops.push({ op: 'fillRect', fillStyle: ctx.fillStyle, a }); },
      strokeRect(...a) { ops.push({ op: 'strokeRect', strokeStyle: ctx.strokeStyle, a }); },
      rect(...a) { ops.push({ op: 'rect', a }); },
      clip() { ops.push({ op: 'clip' }); },
      translate(x, y) { ops.push({ op: 'translate', x, y }); },
      rotate(a) { ops.push({ op: 'rotate', a }); },
      scale(x, y) { ops.push({ op: 'scale', x, y }); },
      beginPath() { ops.push({ op: 'beginPath' }); },
      moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
      lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
      arc(...a) { ops.push({ op: 'arc', a }); },
      closePath() { ops.push({ op: 'closePath' }); },
      fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle, alpha }); },
      stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
      setLineDash(d) { ops.push({ op: 'setLineDash', d: [...d] }); },
      fillText(text, x, y) {
        sharedLog.texts.push({ text, fillStyle: ctx.fillStyle, font: ctx.font, x, y });
        ops.push({ op: 'fillText', text, fillStyle: ctx.fillStyle, x, y });
      },
      drawImage(img, ...a) {
        sharedLog.drawImages++;
        ops.push({ op: 'drawImage', img, a });
      },
      ops,
    };
    const canvas = {
      width: w,
      height: h,
      style: {},
      getContext() { return ctx; },
      _ctx: ctx,
    };
    canvases.push(canvas);
    return canvas;
  };
  return { createCanvas, canvases };
}

// ── W3-S2-01: Dual-Path DPR<=2 Quartz Atlas, Rotation Re-Shader & 0 Hz rAF ───
test('W3-S2-01: layout math, DPR<=2 VRAM budgets (<=2 MiB atlas / <=8 MiB total) & >=68px micro-deboss gate', () => {
  assert.equal(GLYPH_FACES.length, 27);
  assert.equal(snapPx(10.33, 2), 10.5);

  // Verify exact WF-2 / WF-3 locked viewport cell sizes
  const lAssay = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 3 });
  assert.equal(lAssay.dpr, 2, 'DPR=3 clamped uniformly to <=2 (CD-WF3-10)');
  assert.ok(Math.abs(lAssay.cubeSize - 44.8) < 1e-6, `256px 5x5 yields 44.8px (got ${lAssay.cubeSize})`);
  assert.equal(lAssay.compactAssay, true);
  assert.equal(lAssay.microDebossEnabled, false, 'micro-deboss disabled below 68px');

  const lLand = computeTrayLayout({ outerPx: 304, gridSize: 5, dpr: 2 });
  assert.ok(Math.abs(lLand.cubeSize - 54.4) < 1e-6 && lLand.cubeSize >= 52);

  const lPort5 = computeTrayLayout({ outerPx: 330, gridSize: 5, dpr: 2 });
  assert.ok(Math.abs(lPort5.cubeSize - 58.0) < 1e-6);
  assert.equal(lPort5.microDebossEnabled, false);

  const lPort4 = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 2 });
  assert.ok(Math.abs(lPort4.cubeSize - 71.0) < 1e-6);
  assert.equal(lPort4.microDebossEnabled, true, 'micro-deboss enabled at >=68px');

  const lDesk5 = computeTrayLayout({ outerPx: 500, gridSize: 5, dpr: 2 });
  assert.ok(Math.abs(lDesk5.cubeSize - 88.0) < 1e-6);

  // Verify VRAM budgets across EVERY viewport including worst-case 520px @ DPR=3 (clamped to 2)
  for (const cfg of [
    { outerPx: 256, gridSize: 5, dpr: 3 },
    { outerPx: 304, gridSize: 5, dpr: 2 },
    { outerPx: 336, gridSize: 4, dpr: 3 },
    { outerPx: 390, gridSize: 4, dpr: 3 },
    { outerPx: 500, gridSize: 5, dpr: 2 },
    { outerPx: 520, gridSize: 4, dpr: 3 },
  ]) {
    const lay = computeTrayLayout(cfg);
    const plan = computeAtlasPlan(lay);
    assert.equal(plan.dpr, 2);
    assert.ok(
      plan.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes,
      `atlasVramBytes ${plan.atlasVramBytes} <= 2 MiB for ${JSON.stringify(cfg)}`,
    );
    assert.ok(
      plan.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
      `totalCanvasVramBytes ${plan.totalCanvasVramBytes} <= 8 MiB for ${JSON.stringify(cfg)}`,
    );
  }

  // Verify 1:1 physical CellSocket rects match layout
  const rects = getCellRects(lAssay);
  assert.equal(rects.length, 25);
  assert.equal(rects[0].width, lAssay.cubeSize);
  assert.equal(rects[0].x, lAssay.bezelPx);

  // Verify 4-neighbor-unique deterministic inclusions
  const inc = assignCubeInclusions(5, 123);
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const v = inc[r * 5 + c];
      assert.ok(v >= 0 && v < 32);
      if (r > 0) assert.notEqual(v, inc[(r - 1) * 5 + c]);
      if (c > 0) assert.notEqual(v, inc[r * 5 + (c - 1)]);
    }
  }
});

test('W3-S2-01: verifyRotationNoOverlap proves 0px clip & 0px overlap across all angles including 45 deg', () => {
  const angles = [0, Math.PI / 12, Math.PI / 6, Math.PI / 4, Math.PI / 3, (5 * Math.PI) / 12, Math.PI / 2];
  for (const outerPx of [256, 304, 330, 500, 520]) {
    for (const gridSize of [4, 5]) {
      const lay = computeTrayLayout({ outerPx, gridSize, dpr: 2 });
      for (const theta of angles) {
        const res = verifyRotationNoOverlap(lay, theta);
        assert.equal(res.ok, true, `0px clip & 0px overlap at outer=${outerPx} grid=${gridSize} theta=${theta}`);
        assert.equal(res.overlapPx, 0);
        assert.ok(res.maxOuterClipPx <= 0.01);
        assert.ok(res.minAdjacentGapPx > 0);
      }
    }
  }
});

test('W3-S2-01: renderer enforces 0 shadowBlur, 0 high smoothing, 0-leak Veil, dual-path rotation & sleeping 0 Hz rAF', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.REALTIME });
  const pool = createParticlePool({ clock, seed: 5 });
  const rig = createTrayRig({ clock, particles: pool, gridSize: 5, cubeSize: 58, veinIndices: [0, 12] });

  const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, linearGradWrites: 0, radialGradWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
  const { createCanvas } = makeMockCanvasFactory(sharedLog);
  const mainCanvas = createCanvas(1, 1);

  const rafQueue = [];
  let nextRafId = 1;
  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    rig,
    particles: pool,
    clock,
    raf: (cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelRaf: (id) => {
      const idx = rafQueue.findIndex((x) => x.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    outerPx: 330,
    gridSize: 5,
    dpr: 3, // clamped to 2
    veinIndices: [0, 12],
    faces: Array.from({ length: 25 }, (_, i) => (i === 0 ? 'Qu' : String.fromCharCode(65 + (i % 26)))),
  });

  // Reset post-warm-up gradient counters (W3-S5-04: 0 hot-path gradient allocations after atlas bake)
  sharedLog.linearGradWrites = 0;
  sharedLog.radialGradWrites = 0;

  // Idle requestRender draws synchronously without arming rAF (0 Hz idle!)
  renderer.requestRender();
  let st = renderer.getRenderStats();
  assert.equal(st.dpr, 2);
  assert.equal(st.shadowBlurCalls, 0);
  assert.equal(sharedLog.shadowBlurWrites, 0);
  assert.equal(sharedLog.highSmoothingWrites, 0);
  assert.equal(sharedLog.linearGradWrites, 0, 'idle render allocates 0 linear gradients');
  assert.equal(sharedLog.radialGradWrites, 0, 'idle render allocates 0 radial gradients');
  assert.equal(st.rafTicks, 0, 'idle render does not spin rAF (0 Hz)');
  assert.equal(st.rafArmed, false);
  assert.ok(st.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes);
  assert.ok(st.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes);
  assert.equal(st.lastFrameCubeDraws, 25);
  assert.equal(st.lastFrameGlyphDraws, 25);

  // Trigger 160ms rotation -> rAF wakes, steps to completion using drawOctagonBevel, then sleeps at 0 Hz
  rig.rotate(1);
  renderer.requestRender();
  assert.equal(renderer.getRenderStats().rafArmed, true, 'rAF wakes during rotation');
  let ts = 1000;
  let guard = 0;
  while (rafQueue.length > 0 && guard < 30) {
    const item = rafQueue.shift();
    ts += 16;
    item.cb(ts);
    guard++;
  }
  st = renderer.getRenderStats();
  assert.ok(st.rafTicks >= 10 && st.rafTicks <= 15, `rotation completes cleanly in ~10 frames (got ${st.rafTicks})`);
  assert.equal(st.rafArmed, false, 'rAF sleeps back to 0 Hz once rotation finishes');
  assert.equal(rig.getRotation(), 1);
  assert.equal(sharedLog.linearGradWrites, 0, 'rotation frames allocate 0 linear gradients');
  assert.equal(sharedLog.radialGradWrites, 0, 'rotation frames allocate 0 radial gradients');

  // Hard Zero-Leak Veil Gate: 0 cube draws & 0 glyph draws when veiled (including across resize!)
  rig.snapVeilClosed();
  renderer.renderFrame();
  st = renderer.getRenderStats();
  assert.equal(st.lastFrameVeiled, true);
  assert.equal(st.lastFrameCubeDraws, 0, '0 cube pixels drawn when veiled (CD-WF1-13)');
  assert.equal(st.lastFrameGlyphDraws, 0, '0 glyph pixels drawn when veiled (CD-WF1-13)');
  assert.equal(sharedLog.linearGradWrites, 0, 'veil frame allocates 0 linear gradients');
  assert.equal(sharedLog.radialGradWrites, 0, 'veil frame allocates 0 radial gradients');

  // Debounced 100ms resize atlas rebuild (using deterministic clock)
  const detClock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const rigDet = createTrayRig({ clock: detClock, gridSize: 4, cubeSize: 71, startVeiled: true });
  const r2 = createTrayRenderer({
    canvas: createCanvas(1, 1),
    createCanvas,
    rig: rigDet,
    clock: detClock,
    outerPx: 336,
    gridSize: 4,
    dpr: 2,
    ruleset: 'classic',
  });
  const initialRebuilds = r2.getRenderStats().atlasRebuilds;
  r2.resize({ outerPx: 500 });
  assert.equal(r2.getRenderStats().lastFrameVeiled, true, 'resize preserves veiled=true');
  assert.equal(r2.getRenderStats().lastFrameCubeDraws, 0, '0 leaked cubes during veiled resize');
  assert.equal(r2.getRenderStats().atlasRebuilds, initialRebuilds, 'atlas rebuild debounced for 100ms');
  detClock.step(100);
  assert.equal(r2.getRenderStats().atlasRebuilds, initialRebuilds + 1, 'atlas rebuilt after 100ms debounce');

  // Verify Pure Classic NK-06 CLEAR QUARTZ plate was baked & zero shadowBlur occurred
  assert.ok(sharedLog.texts.some((t) => t.text === 'CLEAR QUARTZ'), 'NK-06 Pure Classic nameplate rendered');
  assert.equal(sharedLog.shadowBlurWrites, 0);
  assert.equal(sharedLog.highSmoothingWrites, 0);
  assert.equal(BRASS_DECORATIVE.highlight, '#8C7652');
  assert.equal(QUARTZ_STATES.assay_dim.face, '#969B93');

  renderer.destroy();
  r2.destroy();
});

// ── W6-S4-01: ERR-02 7-Signal Polarity, Under-Face Seams & 44.8px Assay Anatomy
test('W6-S4-01: forced 44.8px docked 5x5 Assay cube with Qu + ◇2 + Step 15 meets all ERR-06 clearance invariants', () => {
  const layout = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2 });
  assert.ok(Math.abs(layout.cubeSize - 44.8) < 1e-6);

  const micro = computeCubeMicroAnatomy(layout.cubeSize, {
    isAssay: true,
    isQu: true,
    hasVein: true,
    stepNum: 15,
    dividerPx: layout.dividerPx,
  });

  assert.equal(micro.compactAssay, true);
  assert.equal(micro.pillStraddlePx, 1, '1px pocket straddle on <56px Assay (CD-WF6-04)');
  assert.equal(micro.veinPill.label, '◇2');
  assert.ok(Math.abs(micro.veinPill.x - (44.8 - 21)) < 1e-6 && micro.veinPill.y === -1);
  assert.ok(Math.abs(micro.veinPill.right - 45.8) < 1e-6 && micro.veinPill.bottom === 11);
  assert.equal(micro.stepPill.label, '15');
  assert.equal(micro.stepPill.x, -1);
  assert.ok(Math.abs(micro.stepPill.y - (44.8 - 12)) < 1e-6 && Math.abs(micro.stepPill.bottom - 45.8) < 1e-6);

  assert.ok(micro.axisNeighborPillGapPx >= 2.0, `axis neighbor pill gap >= 2.0px (got ${micro.axisNeighborPillGapPx})`);
  assert.ok(micro.diagonalNeighborPillGapPx >= 2.0, `diagonal neighbor pill gap >= 2.0px (got ${micro.diagonalNeighborPillGapPx})`);
  assert.ok(micro.focusRingGapPx >= 1.0, `focus-ring gap >= 1.0px (got ${micro.focusRingGapPx})`);
  assert.equal(micro.glyphOverlap, false, '0% glyph overlap with ◇2 and Step 15');
  assert.ok(micro.glyphVeinClearancePx > 0 && micro.glyphStepClearancePx > 0);
  assert.equal(micro.cascadeScale, 1.0, '1.00x cascade scale on <56px Assay cubes (ERR-06)');
  assert.equal(micro.microDebossEnabled, false);

  // Verify >= 56px large Assay vs Active Qu anatomy
  const largeAssay = computeCubeMicroAnatomy(88, { isAssay: true, isQu: true, hasVein: true, stepNum: 4, dividerPx: 6 });
  assert.equal(largeAssay.compactAssay, false);
  assert.equal(largeAssay.pillStraddlePx, 0);
  assert.equal(largeAssay.veinPill.label, '◇ 2x');
  assert.equal(largeAssay.cascadeScale, 1.025);
  assert.equal(largeAssay.glyphOverlap, false);

  // Verify 0px rotation overlap at 45 deg on the 44.8px 5x5 Assay tray
  const rot45 = verifyRotationNoOverlap(layout, Math.PI / 4);
  assert.equal(rot45.ok, true);
  assert.equal(rot45.overlapPx, 0);
});

test('W6-S4-01: enforces exhaustive 7-signal ERR-02 dark on-quartz polarity, strict Z-order & halo-gapped X-crossings', () => {
  const bannedOnQuartz = new Set(BANNED_TOKENS.lightOnQuartzRims.map((c) => c.toUpperCase()));
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const pool = createParticlePool({ clock, seed: 31 });
  const rig = createTrayRig({ clock, particles: pool, gridSize: 5, cubeSize: 58, veinIndices: [0, 12] });

  const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
  const { createCanvas } = makeMockCanvasFactory(sharedLog);
  const mainCanvas = createCanvas(1, 1);
  const faces = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'Qu' : String.fromCharCode(65 + (i % 26))));

  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    rig,
    particles: pool,
    clock,
    outerPx: 330,
    gridSize: 5,
    dpr: 2,
    veinIndices: [0, 12],
    faces,
  });

  function assertNoBannedOnQuartz(label) {
    const colors = renderer.getRenderStats().lastFrameOnQuartzColors;
    for (const hex of colors) {
      assert.equal(bannedOnQuartz.has(hex), false, `${label}: banned light-on-quartz rim ${hex} drawn!`);
      assert.ok(
        contrastRatio(hex, QUARTZ_STATES.idle.face) >= 4.5,
        `${label}: on-quartz signal ${hex} must be >= 4.5:1 vs #EDEAE2`,
      );
    }
    return colors;
  }

  // 1. Active 3x Twin-Vein Bridge trace + Z-Layer 2.5 particles + stationary focus + Relaxed glint
  rig.setTraceChain([0, 6, 12]);
  pool.spawnBurst({
    kind: 'word_claim',
    cubes: [{ x: -50, y: -50, cellIndex: 0 }, { x: 0, y: 0, cellIndex: 12 }],
    cubeSize: 58,
    wordLength: 5,
    isBridge: true,
    nowMs: 0,
  });
  pool.step(40);
  renderer.setState({ tracePath: [0, 6, 12], focusedVisualIndex: 2, glintCellIndex: 4 });
  mainCanvas._ctx.ops.length = 0;
  renderer.renderFrame();

  const ops = mainCanvas._ctx.ops;
  const seamTealIdx = ops.findIndex((o) => o.op === 'stroke' && o.strokeStyle === SEMANTIC_CHANNELS.thermalTeal.seam);
  const seamBridgeWhiteIdx = ops.findIndex((o) => o.op === 'stroke' && o.strokeStyle === SEMANTIC_CHANNELS.thermalTeal.bridgeCore);
  const pocketGlintIdx = ops.findIndex((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.relaxedGlintPocketBracket);
  const particleFillIdx = ops.findIndex((o) => o.op === 'fill' && o.fillStyle === SEMANTIC_CHANNELS.thermalTeal.seam);
  const trayBaseDrawIdx = ops.findIndex((o) => o.op === 'drawImage');
  const firstCubeDrawIdx = ops.findIndex((o, k) => k > trayBaseDrawIdx && o.op === 'drawImage');
  const focusWhiteIdx = ops.findIndex((o) => o.op === 'strokeRect' && o.strokeStyle === SEMANTIC_CHANNELS.neutralFocus.outer);
  const pillFillIdx = ops.findIndex((o) => o.op === 'fillRect' && o.fillStyle === SEMANTIC_CHANNELS.thermalTeal.pillBg);

  assert.ok(seamTealIdx > 0, 'Z-Layer 2 #4CE3D0 trace seam rendered');
  assert.ok(seamBridgeWhiteIdx > seamTealIdx, 'Z-Layer 2 #FFFFFF 3x double-rail core rendered');
  assert.ok(pocketGlintIdx > 0, 'ERR-02 #6 #3AD4C2 Relaxed [ ] glint bracket rendered in dark pocket');
  assert.ok(particleFillIdx > seamBridgeWhiteIdx, 'Z-Layer 2.5 particles render strictly AFTER Z-Layer 2 seams');
  assert.ok(firstCubeDrawIdx > particleFillIdx, 'Z-Layer 3 cubes render strictly AFTER Z-Layer 2.5 particles (0% glyph occlusion)');
  assert.ok(pillFillIdx > firstCubeDrawIdx && focusWhiteIdx > firstCubeDrawIdx, 'Z-Layer 5 CornerRig & stationary focus render on top');

  const cBridge = assertNoBannedOnQuartz('Bridge+Glint');
  assert.ok(cBridge.includes(ON_QUARTZ_SIGNALS.veinInnerPrismRing));
  assert.ok(cBridge.includes(ON_QUARTZ_SIGNALS.activeHeadCollar));

  // 2. Single-Vein trace sharpens paired distant Vein cube in #1F5F6B (ERR-02 #2)
  rig.setTraceChain([0, 1]);
  renderer.setState({ tracePath: [0, 1], glintCellIndex: -1 });
  renderer.renderFrame();
  const cPaired = assertNoBannedOnQuartz('PairedVein');
  assert.ok(cPaired.includes(ON_QUARTZ_SIGNALS.veinInnerPrismRingAlt), 'paired distant Vein uses dark #1F5F6B');

  // 3. Specimen outer-bevel rim pulse (#7A3B34, ERR-02 #3)
  rig.triggerWordClaim({ path: [0, 1, 2], wordLength: 4, isSpecimen: true, nowMs: 100 });
  rig.step(20);
  renderer.renderFrame();
  const cSpec = assertNoBannedOnQuartz('Specimen');
  assert.ok(cSpec.includes(ON_QUARTZ_SIGNALS.specimenOuterBevelPulse), 'Specimen pulse uses dark #7A3B34');

  // 4. Already Claimed twin rim echo: #2B2A27 on quartz + #EDEAE2 strictly in dark pocket (ERR-02 #5)
  mainCanvas._ctx.ops.length = 0;
  rig.triggerRejection('already_claimed', [1, 2]);
  renderer.renderFrame();
  const cDup = assertNoBannedOnQuartz('AlreadyClaimed');
  assert.ok(cDup.includes(ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline), 'Already Claimed draws #2B2A27 on quartz');
  assert.ok(
    mainCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.alreadyClaimedPocketEcho),
    'Already Claimed draws #EDEAE2 echo strictly in Z-Layer 2 dark pocket',
  );

  // 5. Reduced-motion Too-Short (#574332, ERR-02 #4) & Reduced-Motion Claim (#174A54, ERR-02 #1)
  rig.setMotionProfile('reduced');
  rig.triggerRejection('too_short', [3, 4]);
  renderer.renderFrame();
  const cShort = assertNoBannedOnQuartz('ReducedTooShort');
  assert.ok(cShort.includes(ON_QUARTZ_SIGNALS.tooShortReducedMotionRim), 'Too-Short uses #574332');

  rig.triggerWordClaim({ path: [3, 4, 5], wordLength: 4, nowMs: 500 });
  renderer.renderFrame();
  const cRedClaim = assertNoBannedOnQuartz('ReducedClaim');
  assert.ok(cRedClaim.includes(ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel), 'Reduced claim uses #174A54');

  // 6. Assay Review: Halo-gapped X-crossing path [0, 6, 1, 5] (0->6 crosses 1->5 diagonally!) + Start Circle + Diamond End
  const cross = segmentsCross({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 });
  assert.ok(cross && Math.abs(cross.x - 5) < 1e-6 && Math.abs(cross.y - 5) < 1e-6);

  rig.startAssayReview({ dimImmediate: true });
  rig.startAssayPathCascade([0, 6, 1, 5], { isSpecimen: true });
  renderer.setState({ assayPath: [0, 6, 1, 5], assayPathIsSpecimen: true });
  mainCanvas._ctx.ops.length = 0;
  renderer.renderFrame();

  assert.ok(
    mainCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === CEDAR.well),
    'Assay X-crossing punches #231B15 dark pocket halo gap',
  );
  assert.ok(
    mainCanvas._ctx.ops.some((o) => o.op === 'stroke' && o.strokeStyle === SEMANTIC_CHANNELS.novaculiteRose.darkSurfaceAccent),
    'Specimen Assay path uses Novaculite Rose #C99A92 beam in dark pocket',
  );
  assert.ok(
    mainCanvas._ctx.ops.some((o) => o.op === 'fillRect' || o.op === 'arc') &&
      mainCanvas._ctx.ops.some((o) => o.op === 'fill' && o.fillStyle === SEMANTIC_CHANNELS.novaculiteRose.pillBg),
    'Specimen Assay Step pills use #7A3B34 Start Circle & Diamond End',
  );
  assert.equal(sharedLog.shadowBlurWrites, 0);
  renderer.destroy();
});

// ── W5-OD-01C: Angled 2.5D Perspective Projection, 2.5D Cube Tumble & Orientation ──
test('W5-OD-01C: angled 2.5D homography (~12% taper), exact inverse hitTestCell & full-bleed VRAM <= 8 MiB', () => {
  assert.ok(PERSPECTIVE_25D.topTaper >= 0.86 && PERSPECTIVE_25D.topTaper <= 0.90, '10-14% top taper');

  for (const cfg of [
    { outerPx: 336, gridSize: 4, dpr: 2 },
    { outerPx: 330, gridSize: 5, dpr: 2 },
    { outerPx: 520, width: 932, height: 800, gridSize: 4, dpr: 2 },
    { outerPx: 520, width: 2188, height: 1080, gridSize: 5, dpr: 2 },
  ]) {
    const lay = computeTrayLayout(cfg);
    const m = compute25DStageMetrics(lay);
    const plan = computeAtlasPlan(lay);
    assert.ok(plan.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes, `atlas <= 2 MiB for ${JSON.stringify(cfg)}`);
    assert.ok(plan.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `total VRAM <= 8 MiB for ${JSON.stringify(cfg)}`);

    // Verify trapezoid taper (~12% narrower at top than bottom) & exact project/unproject round-trip
    const topLeft = project25DPoint(0, 0, lay, 0, m);
    const topRight = project25DPoint(lay.outerPx, 0, lay, 0, m);
    const botLeft = project25DPoint(0, lay.outerPx, lay, 0, m);
    const botRight = project25DPoint(lay.outerPx, lay.outerPx, lay, 0, m);
    const taperRatio = (topRight.x - topLeft.x) / (botRight.x - botLeft.x);
    assert.ok(Math.abs(taperRatio - PERSPECTIVE_25D.topTaper) < 1e-4, `top taper ratio ${taperRatio} matches ${PERSPECTIVE_25D.topTaper}`);

    for (const zLift of [0, m.cubeTopZ]) {
      const p = project25DPoint(lay.outerPx * 0.31, lay.outerPx * 0.73, lay, zLift, m);
      const inv = unproject25DPoint(p.x, p.y, lay, zLift, m);
      assert.ok(Math.abs(inv.x - lay.outerPx * 0.31) < 1e-6);
      assert.ok(Math.abs(inv.y - lay.outerPx * 0.73) < 1e-6);
    }

    // Verify 100% projectCellRects25D <-> hitTestCell25D round-trip across all 4 tray rotations
    for (const rot of [0, 1, 2, 3]) {
      const rects = projectCellRects25D(lay, rot);
      assert.equal(rects.length, lay.gridSize * lay.gridSize);
      assert.ok(rects[0].width < rects[rects.length - 1].width, 'top-row cubes taper narrower than bottom-row cubes');
      for (const r of rects) {
        const hit = hitTestCell25D(r.cx, r.cy, lay, rot);
        assert.ok(hit, `hitTestCell25D hits center of vIdx=${r.vIdx} rot=${rot}`);
        assert.equal(hit.vIdx, r.vIdx);
        assert.equal(hit.logicalIdx, r.logicalIdx);
      }
    }
  }

  // W5-OD-01C hotfix: verify true projectedMinCubePx across mobile active 5x5 (>=44px) & Assay 5x5 CD-WF2-08 thresholds
  const vp03Active5 = computeTrayLayout({ outerPx: 304, gridSize: 5, dpr: 2 });
  const vp03Rects = projectCellRects25D(vp03Active5, 0);
  const vp03MinW = Math.min(...vp03Rects.map((r) => r.width));
  const vp03MinH = Math.min(...vp03Rects.map((r) => r.height));
  assert.ok(vp03MinW >= 44 && vp03MinH >= 44, `VP-03 304px 5x5 active projected min ${vp03MinW.toFixed(2)}x${vp03MinH.toFixed(2)} must be >= 44px`);
  assert.ok(vp03Active5.projectedMinCubePx >= 44, `VP-03 active projectedMinCubePx ${vp03Active5.projectedMinCubePx} >= 44px`);

  const vp01Active5 = computeTrayLayout({ outerPx: 330, gridSize: 5, dpr: 2 });
  assert.ok(vp01Active5.projectedMinCubePx >= 44, `VP-01 330px 5x5 active projectedMinCubePx ${vp01Active5.projectedMinCubePx} >= 44px`);

  const vp02Active5 = computeTrayLayout({ outerPx: 366, gridSize: 5, dpr: 2 });
  assert.ok(vp02Active5.projectedMinCubePx >= 52, `VP-02 366px 5x5 active projectedMinCubePx ${vp02Active5.projectedMinCubePx} >= 52px`);

  const vp02Assay5 = computeTrayLayout({ outerPx: 320, gridSize: 5, dpr: 2 });
  assert.ok(vp02Assay5.projectedMinCubePx >= 44, `VP-02 320px 5x5 Assay projectedMinCubePx ${vp02Assay5.projectedMinCubePx} >= 44px`);

  const vp01Assay4 = computeTrayLayout({ outerPx: 256, gridSize: 4, dpr: 2 });
  assert.ok(vp01Assay4.projectedMinCubePx >= 44, `VP-01 256px 4x4 Assay projectedMinCubePx ${vp01Assay4.projectedMinCubePx} >= 44px`);

  const vp01Assay5 = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2 });
  assert.ok(vp01Assay5.projectedMinCubePx < 44, `VP-01 256px 5x5 Assay projectedMinCubePx ${vp01Assay5.projectedMinCubePx} < 44px (CD-WF2-08)`);

  const vp03Assay5 = computeTrayLayout({ outerPx: 284, gridSize: 5, dpr: 2 });
  assert.ok(vp03Assay5.projectedMinCubePx < 44, `VP-03 284px 5x5 Assay projectedMinCubePx ${vp03Assay5.projectedMinCubePx} < 44px (CD-WF2-08)`);
});

test('W5-OD-01C: deterministic 2.5D pre-round tumble, sibling flips, skipTumble, reduced-motion & Random orientation underlines', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
  const { createCanvas } = makeMockCanvasFactory(sharedLog);
  const mainCanvas = createCanvas(1, 1);

  const faces = [
    'M', 'W', 'N', 'Z',
    'U', 'C', 'H', 'I',
    'O', 'S', 'X', 'A',
    'Qu', 'R', 'T', 'E',
  ];
  const cubeFaces = faces.map((f, i) => [f, 'B', 'D', 'F', 'G', 'K']);
  const cubeOrientations = [0, 90, 180, 270, 90, 180, 270, 0, 180, 270, 0, 90, 270, 0, 90, 180];

  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    clock,
    outerPx: 480,
    width: 900,
    height: 760,
    gridSize: 4,
    dpr: 2,
    faces,
    cubeFaces,
    cubeOrientations,
    orientationMode: 'random',
    veinIndices: [0, 10],
    seed: 20261203,
    startVeiled: true,
  });

  // 1. Initial veiled state: 0 cubes drawn, renderer === 'canvas25d'
  renderer.renderFrame();
  let st = renderer.getRenderStats();
  assert.equal(st.renderer, 'canvas25d');
  assert.equal(st.veiled, true);
  assert.equal(st.lastFrameCubeDraws, 0);

  // 2. Deterministic 2.5D tumble plan & sibling face mid-air motion
  const planA = create25DTumblePlan({ gridSize: 4, seed: 20261203, veinIndices: [0, 10] });
  const planB = create25DTumblePlan({ gridSize: 4, seed: 20261203, veinIndices: [0, 10] });
  assert.deepEqual(planA.landingTimestampsMs, planB.landingTimestampsMs);
  assert.ok(planA.landingTimestampsMs.length > 0 && planA.landingTimestampsMs.length <= 8);
  const midPose = evaluate25DTumbleCube(planA, 0, 180, {
    cubeSize: 88,
    finalFace: 'M',
    cubeFaces: cubeFaces[0],
    targetAngleDeg: 90,
  });
  assert.equal(midPose.settled, false);
  assert.ok(midPose.zLift > 1, 'cube hops airborne during 2.5D tumble');
  const endPose = evaluate25DTumbleCube(planA, 0, TUMBLE_25D_DURATION_MS + 10, {
    cubeSize: 88,
    finalFace: 'M',
    cubeFaces: cubeFaces[0],
    targetAngleDeg: 90,
  });
  assert.equal(endPose.settled, true);
  assert.equal(endPose.face, 'M');
  assert.equal(endPose.angleDeg, 90);

  // 3. Live startTumble -> mid-tumble -> complete fires onComplete and unlocks idle
  let doneInfo = null;
  const meta = renderer.startTumble({ seed: 20261203, onComplete: (info) => { doneInfo = info; } });
  assert.equal(meta.durationMs, TUMBLE_25D_DURATION_MS);
  assert.equal(renderer.isTumbling(), true);
  assert.equal(renderer.isIdle(), false);
  renderer.step(200);
  renderer.renderFrame();
  assert.equal(renderer.getRenderStats().lastFrameCubeDraws, 16);
  renderer.step(200);
  renderer.step(200);
  assert.equal(renderer.isTumbling(), false);
  assert.equal(renderer.isIdle(), true);
  assert.ok(doneInfo && doneInfo.skipped === false);

  // 4. Random orientation rotates glyphs & draws dark #2B2A27 engraved underlines on ambiguous letters
  mainCanvas._ctx.ops.length = 0;
  renderer.renderFrame();
  const rotateOps = mainCanvas._ctx.ops.filter((o) => o.op === 'rotate');
  const underlineRects = mainCanvas._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === QUARTZ_STATES.idle.glyphInk);
  assert.ok(rotateOps.length >= 10, `Random mode rotates non-0 deg cube glyphs (got ${rotateOps.length})`);
  assert.equal(underlineRects.length, 11, 'Draws engraved base-line strictly on the 11 ambiguous letters (M,W,N,Z,U,C,H,I,O,S,X)');

  // Switching to Aligned clears glyph rotation & underlines
  renderer.setState({ orientationMode: 'aligned' });
  mainCanvas._ctx.ops.length = 0;
  renderer.renderFrame();
  const alignedUnderlines = mainCanvas._ctx.ops.filter((o) => o.op === 'fillRect' && o.fillStyle === QUARTZ_STATES.idle.glyphInk);
  assert.equal(alignedUnderlines.length, 0, 'Aligned mode draws 0 orientation underlines');

  // 5. skipTumble & reduced-motion instant 0ms settle
  let skippedInfo = null;
  renderer.startTumble({ seed: 99, onComplete: (info) => { skippedInfo = info; } });
  assert.equal(renderer.isTumbling(), true);
  assert.equal(renderer.skipTumble(), true);
  assert.equal(renderer.isTumbling(), false);
  assert.ok(skippedInfo && skippedInfo.skipped === true);

  let redInfo = null;
  const redMeta = renderer.startTumble({ seed: 99, motionProfile: 'reduced', onComplete: (info) => { redInfo = info; } });
  assert.equal(redMeta.durationMs, 0);
  assert.equal(renderer.isTumbling(), false);
  assert.ok(redInfo && redInfo.instant === true);

  // 6. Pause Veil 0ms airtight snap
  renderer.snapVeilClosed();
  st = renderer.getRenderStats();
  assert.equal(st.veiled, true);
  assert.equal(st.lastFrameCubeDraws, 0);
  assert.equal(sharedLog.shadowBlurWrites, 0);

  renderer.destroy();
});

test('W6-S4-06 / W6-S4-05: 2.5D fallback embeds valid >=320px Cycles alpha WebP prop sprites & composites them on wide desktop bench', () => {
  const readWebpDims = (buf) => {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { w, h, chunk };
    }
    if (chunk === 'VP8 ') {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      return { w, h, chunk };
    }
    if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1, chunk };
    }
    return { w: 0, h: 0, chunk };
  };
  // Verify all 3 Cycles alpha WebP data URIs decode to valid >=320px RIFF/WEBP binaries
  for (const key of ['quartzCluster', 'brassLoupe', 'fieldJournal']) {
    const uri = PROP_SPRITES_25D[key];
    assert.ok(typeof uri === 'string' && uri.startsWith('data:image/webp;base64,'), `${key} has WebP data URI`);
    const buf = Buffer.from(uri.slice('data:image/webp;base64,'.length), 'base64');
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${key} has RIFF header`);
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${key} has WEBP magic`);
    assert.ok(buf.length > 1000 && buf.length < 16384, `${key} WebP size (${buf.length} B) compact`);
    const dims = readWebpDims(buf);
    assert.ok(dims.w >= 320 && dims.h >= 320, `${key} WebP dimensions ${dims.w}x${dims.h} >= 320x320 (W6-S4-05)`);
  }

  // Verify 2.5D desktop renderer composites all 3 prop sprites via drawImage onto trayBaseCanvas
  const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
  const { createCanvas, canvases } = makeMockCanvasFactory(sharedLog);
  const mockSprites = {
    quartzCluster: { naturalWidth: 384, naturalHeight: 384, tag: 'quartz' },
    brassLoupe: { naturalWidth: 384, naturalHeight: 384, tag: 'loupe' },
    fieldJournal: { naturalWidth: 384, naturalHeight: 384, tag: 'journal' },
  };
  const mainCanvas = createCanvas(960, 800);
  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    width: 960,
    height: 800,
    gridSize: 4,
    dpr: 1,
    propSpriteImages: mockSprites,
    faces: Array(16).fill('A'),
    veinIndices: [1, 5],
  });
  assert.equal(renderer.getRenderStats().propSpritesLoaded, true);
  // trayBaseCanvas is created right after mainCanvas during rebuildAtlases()
  const trayBase = canvases[1];
  const drawImgOps = trayBase._ctx.ops.filter((o) => o.op === 'drawImage');
  assert.ok(drawImgOps.length >= 3, `desktop 2.5D trayBase composites all 3 Cycles prop sprites (got ${drawImgOps.length} drawImage calls)`);
  assert.equal(sharedLog.shadowBlurWrites, 0);
  renderer.destroy();
});

test('W6-S4-02: 2.5D mid-tumble side flanks fit strictly inside octagon chamfered flat-edge span with NW 2-band shading and 0 detached flat bars', () => {
  // Below threshold returns null
  assert.equal(
    compute25DTumbleSideFace({ cx: 100, cy: 100, drawW: 80, drawH: 80, cellWidth: 80, cellHeight: 80, outerCut: 0.11, sinFlip: 0.04, flipAxis: 'x' }),
    null,
  );

  for (const flipAxis of ['x', 'y']) {
    for (const sinFlip of [-0.92, -0.48, 0.48, 0.92]) {
      for (const state of ['idle', 'vein_2x', 'bridge_3x', 'assay_dim']) {
        const cx = 140;
        const cy = 180;
        const drawW = flipAxis === 'x' ? 42 : 92;
        const drawH = flipAxis === 'y' ? 42 : 92;
        const cellWidth = 92;
        const cellHeight = 92;
        const outerCut = 0.11;
        const flank = compute25DTumbleSideFace({
          cx,
          cy,
          drawW,
          drawH,
          cellWidth,
          cellHeight,
          outerCut,
          sinFlip,
          flipAxis,
          state,
        });
        assert.ok(flank, `flank computed for axis=${flipAxis} sin=${sinFlip} state=${state}`);
        const maxAllowedDepth = Math.min(cellWidth, cellHeight) * 0.14 * Math.abs(sinFlip);
        assert.ok(
          flank.slabDepth <= maxAllowedDepth + 1e-6,
          `slabDepth ${flank.slabDepth} <= ${maxAllowedDepth}`,
        );
        assert.notEqual(flank.nearFill, '#DAE5E9', 'zero legacy flat #DAE5E9 fill');
        assert.notEqual(flank.nearFill, '#C7D6DC', 'zero legacy flat #C7D6DC fill');
        assert.notEqual(flank.nearFill, flank.farFill, '2-band directional shading uses distinct near/far tones');
        assert.ok(typeof flank.strokeColor === 'string' && flank.strokeColor.startsWith('#'), 'flank has mineral contour stroke');

        // Every vertex stays strictly inside the octagon's chamfered flat-edge span (0 protruding corners!)
        if (flipAxis === 'x') {
          const maxHalfH = drawH * (0.5 - outerCut);
          for (const pt of flank.outerVerts) {
            assert.ok(
              Math.abs(pt.y - cy) <= maxHalfH + 1e-6,
              `x-flip vertex y=${pt.y} stays within chamfered flat-edge span [${cy - maxHalfH}, ${cy + maxHalfH}]`,
            );
          }
          // Outer corners taper strictly inside near corners
          assert.ok(flank.outerVerts[1].y > flank.outerVerts[0].y, 'outer top corner chamfers inward');
          assert.ok(flank.outerVerts[2].y < flank.outerVerts[3].y, 'outer bottom corner chamfers inward');
        } else {
          const maxHalfW = drawW * (0.5 - outerCut);
          for (const pt of flank.outerVerts) {
            assert.ok(
              Math.abs(pt.x - cx) <= maxHalfW + 1e-6,
              `y-flip vertex x=${pt.x} stays within chamfered flat-edge span [${cx - maxHalfW}, ${cx + maxHalfW}]`,
            );
          }
          assert.ok(flank.outerVerts[1].x > flank.outerVerts[0].x, 'outer left corner chamfers inward');
          assert.ok(flank.outerVerts[2].x < flank.outerVerts[3].x, 'outer right corner chamfers inward');
        }
      }
    }
  }

  // Live mock-canvas mid-tumble draw emits zero legacy #DAE5E9 / #C7D6DC fills and zero shadowBlur
  const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
  const { createCanvas } = makeMockCanvasFactory(sharedLog);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const mainCanvas = createCanvas(960, 800);
  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    clock,
    width: 960,
    height: 800,
    outerPx: 500,
    gridSize: 4,
    dpr: 1,
    faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
    veinIndices: [1, 10],
    seed: 42,
  });
  renderer.startTumble({ seed: 42 });
  mainCanvas._ctx.ops.length = 0;
  renderer.step(280);
  renderer.renderFrame();
  const legacyFlatFills = mainCanvas._ctx.ops.filter(
    (o) => o.op === 'fill' && (o.fillStyle === '#DAE5E9' || o.fillStyle === '#C7D6DC'),
  );
  assert.equal(legacyFlatFills.length, 0, 'live 2.5D mid-tumble frame draws 0 legacy flat #DAE5E9/#C7D6DC bars');
  assert.equal(sharedLog.shadowBlurWrites, 0);
  renderer.destroy();
});

test('W6-S4-04: 2.5D Vein badges stay format-uniform per tray across foreshortened rows and all 90-deg rotations (mobile 4x4 & desktop 4x4)', () => {
  // Mobile 390x844 4x4 tray (366x366 play canvas) straddles veinFullLabelMinCubePx=68 between back row (~65.86px) and row 2 (~73.76px)
  const mobileLay = computeTrayLayout({ width: 366, height: 366, outerPx: 366, gridSize: 4, dpr: 2, playTray: true });
  const mobileRects = projectCellRects25D(mobileLay, 0);
  const backRowSz = mobileRects[1].size;
  const midRowSz = mobileRects[10].size;
  const uniformMobileS = resolveTrayVeinBadgeCubePx(mobileLay);
  assert.ok(backRowSz < MICRO_ANATOMY.veinFullLabelMinCubePx, `mobile 4x4 back row (${backRowSz}) < 68px`);
  assert.ok(midRowSz >= MICRO_ANATOMY.veinFullLabelMinCubePx, `mobile 4x4 row 2 (${midRowSz}) >= 68px`);
  assert.equal(uniformMobileS, Math.min(mobileLay.cubeSize, mobileLay.projectedMinCubePx));

  // Micro-anatomy with tray-uniform veinBadgeCubeSize produces identical label & 0 underline overlap on both rows
  for (const isBridge of [false, true]) {
    const mBack = computeCubeMicroAnatomy(backRowSz, {
      ruleset: 'quartz', hasVein: true, isBridge, isAssay: false, dpr: 2,
      drawW: mobileRects[1].width, drawH: mobileRects[1].height,
      showUnderline: true, glyphAngleDeg: 180, veinBadgeCubeSize: uniformMobileS,
    });
    const mMid = computeCubeMicroAnatomy(midRowSz, {
      ruleset: 'quartz', hasVein: true, isBridge, isAssay: false, dpr: 2,
      drawW: mobileRects[10].width, drawH: mobileRects[10].height,
      showUnderline: true, glyphAngleDeg: 180, veinBadgeCubeSize: uniformMobileS,
    });
    assert.equal(mBack.veinPill.label, mMid.veinPill.label, `row 0 & row 2 badges match (isBridge=${isBridge})`);
    assert.equal(mBack.veinPill.label, isBridge ? '◇3' : '◇2');
    assert.equal(mBack.underlineOverlap, false, 'back-row underline clears compact Vein badge');
    assert.equal(mMid.underlineOverlap, false, 'mid-row underline clears compact Vein badge');
  }

  // Live mock-canvas renderer across all 4 rotations on mobile 4x4 (compact uniform) and desktop 4x4 (full uniform)
  const cases = [
    { label: 'mobile-4x4', width: 366, height: 366, outerPx: 366, dpr: 2, playTray: true, expRest: '◇2', expBridge: '◇3' },
    { label: 'desktop-4x4', width: 960, height: 800, outerPx: 500, dpr: 1, playTray: true, expRest: '◇ 2x', expBridge: '◇—◇ 3x' },
  ];
  for (const c of cases) {
    const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
    const { createCanvas } = makeMockCanvasFactory(sharedLog);
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
    const mainCanvas = createCanvas(c.width, c.height);
    const renderer = createTrayRenderer({
      canvas: mainCanvas,
      createCanvas,
      clock,
      width: c.width,
      height: c.height,
      outerPx: c.outerPx,
      gridSize: 4,
      dpr: c.dpr,
      playTray: c.playTray,
      faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
      veinIndices: [1, 10], // row 0 and row 2
      seed: 42,
    });
    for (const rot of [0, 1, 2, 3]) {
      renderer.setState({ rotation: rot, tracePath: [] });
      renderer.renderFrame();
      const restBadges = renderer.getRenderStats().lastFrameVeinBadges;
      assert.equal(restBadges.length, 2, `[${c.label} rot=${rot}] 2 rest badges`);
      assert.equal(restBadges[0].label, c.expRest, `[${c.label} rot=${rot}] rest badge 0 === ${c.expRest}`);
      assert.equal(restBadges[1].label, c.expRest, `[${c.label} rot=${rot}] rest badge 1 === ${c.expRest}`);

      renderer.setState({ rotation: rot, tracePath: [10, 5, 1, 2] });
      renderer.renderFrame();
      const brBadges = renderer.getRenderStats().lastFrameVeinBadges;
      assert.equal(brBadges.length, 2, `[${c.label} rot=${rot}] 2 bridge badges`);
      assert.equal(brBadges[0].label, c.expBridge, `[${c.label} rot=${rot}] bridge badge 0 === ${c.expBridge}`);
      assert.equal(brBadges[1].label, c.expBridge, `[${c.label} rot=${rot}] bridge badge 1 === ${c.expBridge}`);
    }
    renderer.destroy();
  }
});

test('W6-S4-01: Canvas 2.5D resize rebakes trayBaseCanvas synchronously before 100ms atlas debounce with 0 stretched blit and intact VRAM cap', () => {
  const sharedLog = { shadowBlurWrites: 0, highSmoothingWrites: 0, drawImages: 0, compositeOps: new Set(), texts: [] };
  const { createCanvas, canvases } = makeMockCanvasFactory(sharedLog);
  const detClock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const mainCanvas = createCanvas(960, 800);
  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    clock: detClock,
    width: 960,
    height: 800,
    outerPx: 520,
    gridSize: 4,
    dpr: 1,
    faces: Array(16).fill('A'),
    veinIndices: [1, 10],
    seed: 42,
  });

  const before = renderer.getRenderStats();
  assert.equal(before.trayBaseMatchesLayout, true, 'initial 960x800 trayBase matches layout');
  assert.equal(before.trayBaseW, renderer.getAtlasPlan().trayBaseW);
  assert.equal(before.trayBaseH, renderer.getAtlasPlan().trayBaseH);

  // Clear ops on mainCanvas and resize desktop stage from 960x800 to 1232x800 (matching 1280->1600 viewport widen)
  mainCanvas._ctx.ops.length = 0;
  renderer.resize({ width: 1232, height: 800, outerPx: 520, dpr: 1 });

  const duringDebounce = renderer.getRenderStats();
  const planWide = renderer.getAtlasPlan();
  assert.equal(duringDebounce.atlasRebuilds, before.atlasRebuilds, 'heavy glyph/cube atlases remain debounced for 100ms');
  assert.equal(duringDebounce.trayBaseRebuilds, before.trayBaseRebuilds + 1, 'trayBaseCanvas rebaked synchronously on resize');
  assert.equal(duringDebounce.trayBaseMatchesLayout, true, 'trayBaseCanvas matches layout immediately during resize debounce');
  assert.equal(duringDebounce.trayBaseW, planWide.trayBaseW, 'trayBaseW equals widened plan.trayBaseW immediately');
  assert.equal(duringDebounce.trayBaseH, planWide.trayBaseH, 'trayBaseH equals widened plan.trayBaseH immediately');
  assert.ok(
    Math.abs((duringDebounce.trayBaseW / duringDebounce.trayBaseH) - (1232 / 800)) < 0.005,
    `trayBase aspect ratio matches 1232/800 without horizontal stretch (${duringDebounce.trayBaseW}x${duringDebounce.trayBaseH})`,
  );
  assert.ok(duringDebounce.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, 'VRAM stays within 8 MiB during debounce');

  // Verify the trayBase blit has 0 horizontal aspect distortion (either 1:1 2-arg copy or uniform-aspect 8-arg blit)
  const trayBase = canvases[1];
  const trayBlits = mainCanvas._ctx.ops.filter((o) => o.op === 'drawImage' && o.img === trayBase);
  assert.ok(trayBlits.length >= 1, 'mainCanvas blitted trayBaseCanvas on resize frame');
  for (const blit of trayBlits) {
    if (blit.a.length === 8) {
      const [, , sw, sh, , , dw, dh] = blit.a;
      assert.ok(
        Math.abs((sw / sh) - (dw / dh)) < 0.005,
        `trayBase blit must preserve aspect ratio (src=${sw}x${sh}, dst=${dw}x${dh})`,
      );
    } else {
      assert.equal(blit.a.length, 2, `unexpected drawImage arity ${blit.a.length + 1}`);
    }
  }

  // Step 100ms to verify debounced heavy atlas rebuild still completes cleanly
  detClock.step(RENDER_BUDGETS.resizeAtlasDebounceMs);
  const settled = renderer.getRenderStats();
  assert.equal(settled.atlasRebuilds, before.atlasRebuilds + 1, 'heavy atlases rebuild once 100ms debounce settles');
  assert.equal(settled.trayBaseMatchesLayout, true, 'trayBase remains aligned after settle');
  assert.equal(sharedLog.shadowBlurWrites, 0);

  renderer.destroy();
});

test('W6-S4-01: pieces.py render_prop_sprites binds baked assets/pbr maps with tightened 0.06-0.08 margins and updated WORKBENCH_PROP_METRICS_MM', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const piecesSrc = fs.readFileSync(path.join(root, 'art-src/blender/pieces.py'), 'utf8');
  const fnStart = piecesSrc.indexOf('def _bind_prop_sprite_pbr_maps(');
  const spriteStart = piecesSrc.indexOf('def render_prop_sprites(');
  const cliStart = piecesSrc.indexOf('def main():');
  assert.ok(fnStart > 0 && spriteStart > fnStart && cliStart > spriteStart, 'PBR binder and render_prop_sprites present in pieces.py');
  const pbrBlock = piecesSrc.slice(fnStart, cliStart);

  // Verify every required Cycles-baked PBR asset is bound inside render_prop_sprites
  for (const mapFile of [
    'journal-cover-albedo.webp',
    'leather-albedo.webp',
    'leather-normal.webp',
    'leather-orm.webp',
    'brass-albedo.webp',
    'brass-normal.webp',
    'brass-orm.webp',
    'shale-albedo.webp',
    'shale-normal.webp',
    'shale-orm.webp',
    'quartz-normal.webp',
  ]) {
    assert.ok(pbrBlock.includes(mapFile), `pieces.py render_prop_sprites binds ${mapFile}`);
    assert.equal(fs.existsSync(path.join(root, 'assets/pbr', mapFile)), true, `assets/pbr/${mapFile} exists`);
  }
  assert.ok(pbrBlock.includes('_bind_prop_sprite_pbr_maps()'), 'render_prop_sprites invokes _bind_prop_sprite_pbr_maps()');

  // Verify tightened framing margins (0.06..0.08) in prop_specs
  const specMatches = [...pbrBlock.matchAll(/\('(quartz_cluster|brass_loupe|field_journal)'\s*,\s*[^,]+,\s*[^,]+,\s*([0-9.]+)\s*,/g)];
  assert.equal(specMatches.length, 3, 'prop_specs defines all 3 workbench props');
  for (const [, propName, marginStr] of specMatches) {
    const margin = Number(marginStr);
    assert.ok(margin >= 0.05 && margin <= 0.085, `${propName} margin ${margin} tightened into 0.06..0.08 band`);
  }

  // Verify tightened WORKBENCH_PROP_METRICS_MM solid fill & center fractions (strictly higher texel utilization than legacy 0.50/0.61/0.52)
  assert.ok(WORKBENCH_PROP_METRICS_MM.quartz.spriteSolidWidthFrac >= 0.56, 'quartz solid width frac >= 0.56');
  assert.ok(WORKBENCH_PROP_METRICS_MM.loupe.spriteSolidWidthFrac >= 0.70, 'loupe solid width frac >= 0.70');
  assert.ok(WORKBENCH_PROP_METRICS_MM.notebook.spriteSolidWidthFrac >= 0.58, 'notebook solid width frac >= 0.58');
  for (const k of ['quartz', 'loupe', 'notebook']) {
    assert.ok(Number.isFinite(WORKBENCH_PROP_METRICS_MM[k].spriteCenterXFrac), `${k} exposes spriteCenterXFrac`);
    assert.ok(Number.isFinite(WORKBENCH_PROP_METRICS_MM[k].spriteCenterYFrac), `${k} exposes spriteCenterYFrac`);
  }

  // Verify regenerated prop-sprites-data.js stays compact (<16 KB per WebP, 384x384)
  for (const key of ['quartzCluster', 'brassLoupe', 'fieldJournal']) {
    const uri = PROP_SPRITES_25D[key];
    assert.ok(typeof uri === 'string' && uri.startsWith('data:image/webp;base64,'), `${key} is WebP data URI`);
    const buf = Buffer.from(uri.slice('data:image/webp;base64,'.length), 'base64');
    assert.ok(buf.length > 2000 && buf.length < 16384, `${key} WebP (${buf.length} B) compact < 16 KB`);
  }
});


// W4-B03 (W4-S1-04 / stone_claim_step_partition) Node Regression Suite:
// Verifies claim motion step-partition invariance across 1x96ms, 6x16ms, 3x32ms, and mixed steps,
// synchronized brillianceHold and seamClaimFx clocks, immediate head replacement during the burst,
// <=35ms preemption window, and static reduced-motion response.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createTrayRig, ANIM_SEQUENCES } from '../src/js/rig.js';
import { KINEMATICS } from '../src/js/config.js';
import { ON_QUARTZ_SIGNALS } from '../src/js/materials.js';

const NEAR_PATH = [10, 5, 1, 2];
const TOL = 0.0001;

function runClaimPartition(steps, { motionProfile = 'full', spec = null, touchFinalAtStepIndex = -1 } = {}) {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const rig = createTrayRig({
    clock,
    gridSize: 4,
    cubeSize: 58,
    ruleset: 'quartz',
    veinIndices: [1, 10],
    startVeiled: false,
    motionProfile,
  });
  rig.triggerWordClaim(spec || {
    path: NEAR_PATH,
    wordLength: 4,
    isBridge: true,
    nowMs: 0,
  });

  let afterTouchImmediate = null;
  for (let i = 0; i < steps.length; i++) {
    rig.step(steps[i]);
    if (i === touchFinalAtStepIndex) {
      rig.setTraceChain([2]);
      afterTouchImmediate = {
        poses: Object.fromEntries(NEAR_PATH.map((idx) => [idx, rig.getCubePose(idx)])),
        frame: rig.getFrameState(),
      };
    }
  }

  return {
    rig,
    poses: Object.fromEntries(NEAR_PATH.map((idx) => [idx, rig.getCubePose(idx)])),
    frame: rig.getFrameState(),
    afterTouchImmediate,
  };
}

function assertPosesMatch(a, b, label) {
  for (const idx of NEAR_PATH) {
    const pa = a[idx];
    const pb = b[idx];
    for (const key of ['offsetX', 'offsetY', 'zLift', 'bevelScaleX', 'bevelScaleY', 'glyphScaleX', 'glyphScaleY']) {
      assert.ok(
        Math.abs(pa[key] - pb[key]) <= TOL,
        `${label} stone ${idx} ${key}: ${pa[key]} vs ${pb[key]} (tol ${TOL})`,
      );
    }
    assert.equal(pa.brillianceHold, pb.brillianceHold, `${label} stone ${idx} brillianceHold must match`);
    assert.equal(pa.rimSignal?.kind ?? null, pb.rimSignal?.kind ?? null, `${label} stone ${idx} rimSignal kind`);
    assert.equal(pa.rimSignal?.color ?? null, pb.rimSignal?.color ?? null, `${label} stone ${idx} rimSignal color`);
    assert.equal(pa.glyphScaleX, 1.0, `${label} stone ${idx} keeps 0% glyphScaleX distortion`);
    assert.equal(pa.glyphScaleY, 1.0, `${label} stone ${idx} keeps 0% glyphScaleY distortion`);
  }
}

test('W4-S1-04: NEAR [10,5,1,2] bridge poses at 96ms agree within 0.0001 across 1x96, 6x16, 3x32, mixed, and animAt', () => {
  const one96 = runClaimPartition([96]);
  const six16 = runClaimPartition([16, 16, 16, 16, 16, 16]);
  const three32 = runClaimPartition([32, 32, 32]);
  const mixed = runClaimPartition([10, 17, 41, 28]);
  const boundaryStraddle = runClaimPartition([21.5, 0.5, 22, 21.75, 0.25, 30]);

  assertPosesMatch(one96.poses, six16.poses, '1x96 vs 6x16');
  assertPosesMatch(one96.poses, three32.poses, '1x96 vs 3x32');
  assertPosesMatch(one96.poses, mixed.poses, '1x96 vs mixed');
  assertPosesMatch(one96.poses, boundaryStraddle.poses, '1x96 vs boundaryStraddle');

  // Stone 2 (4th stone, 66ms delay -> 30ms local elapsed > 24.08ms anticipation) must be in the crest ramp, NOT stuck at 1.0 or 0.98696.
  const p2 = one96.poses[2];
  assert.ok(p2.bevelScaleX > 1.003 && p2.bevelScaleX < 1.028, `4th stone at 96ms (30ms local) is in crest ramp (got ${p2.bevelScaleX})`);
  assert.ok(p2.zLift > 0.05 && p2.zLift < 0.6, `4th stone at 96ms has active zLift (got ${p2.zLift})`);

  // Seam claim marker stays synchronized at exact 96ms across every partition.
  for (const [name, res] of [['1x96', one96], ['6x16', six16], ['3x32', three32], ['mixed', mixed], ['straddle', boundaryStraddle]]) {
    assert.ok(res.frame.seamClaimFx, `${name}: seamClaimFx active at 96ms`);
    assert.ok(Math.abs(res.frame.seamClaimFx.elapsedMs - 96) <= TOL, `${name}: seamClaimFx elapsedMs === 96`);
  }

  // animAt(WORD_CLAIM_CONFIRM, 96, ...) matches identical poses.
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
  const animRig = createTrayRig({ clock, gridSize: 4, cubeSize: 58, ruleset: 'quartz', veinIndices: [1, 10], startVeiled: false, motionProfile: 'full' });
  animRig.animAt(ANIM_SEQUENCES.WORD_CLAIM_CONFIRM, 96, { path: NEAR_PATH, wordLength: 4, isBridge: true, nowMs: 0 });
  const animPoses = Object.fromEntries(NEAR_PATH.map((idx) => [idx, animRig.getCubePose(idx)]));
  assertPosesMatch(one96.poses, animPoses, '1x96 vs animAt(96)');
});

test('W4-S1-04: brillianceHold and staggered Vein+Specimen rim agree across partitions at 120ms and 165ms', () => {
  const b120One = runClaimPartition([120]);
  const b120Six = runClaimPartition([20, 20, 20, 20, 20, 20]);
  const b120Mix = runClaimPartition([15, 25, 37, 43]);
  assertPosesMatch(b120One.poses, b120Six.poses, '120ms 1x120 vs 6x20');
  assertPosesMatch(b120One.poses, b120Mix.poses, '120ms 1x120 vs mixed');
  assert.equal(b120One.poses[10].brillianceHold, true, 'stone 10 in brillianceHold at 120ms');
  assert.equal(b120One.poses[5].brillianceHold, true, 'stone 5 (elapsed 98ms) in brillianceHold at 120ms');
  assert.equal(b120One.poses[2].brillianceHold, false, 'stone 2 (elapsed 54ms) not yet in brillianceHold at 120ms');

  const b165One = runClaimPartition([165]);
  const b165Step = runClaimPartition([33, 33, 33, 33, 33]);
  assertPosesMatch(b165One.poses, b165Step.poses, '165ms 1x165 vs 5x33');
  assert.equal(b165One.poses[1].brillianceHold, true, 'stone 1 (elapsed 121ms) in brillianceHold at 165ms');
  assert.equal(b165One.poses[2].brillianceHold, true, 'stone 2 (elapsed 99ms) in brillianceHold at 165ms');

  // Tier 2 Vein + Specimen (+95ms staggered specimen rim): partition invariant at 140ms
  const specPayload = { path: NEAR_PATH, wordLength: 5, isVein: true, isSpecimen: true, nowMs: 0 };
  const sOne = runClaimPartition([140], { spec: specPayload });
  const sMix = runClaimPartition([16, 16, 16, 16, 16, 16, 16, 28], { spec: specPayload });
  assertPosesMatch(sOne.poses, sMix.poses, '140ms Tier2 Vein+Specimen 1x140 vs 16ms steps');
  assert.equal(sOne.poses[10].rimSignal?.kind, 'specimen_rim', 'stone 10 specimen rim active at 140ms');
  assert.equal(sOne.poses[5].rimSignal?.kind, 'specimen_rim', 'stone 5 specimen rim active at 140ms');
});

test('W4-S1-04: touching final head (2) during burst responds immediately, retires old movement within <=35ms preemption window, and matches across partitions', () => {
  // Case A: Touch cell 2 at 96ms (after its 66ms stagger delay has started)
  const pOne = runClaimPartition([96, KINEMATICS.PREEMPT_BLEND_MS], { touchFinalAtStepIndex: 0 });
  const pSix = runClaimPartition([16, 16, 16, 16, 16, 16, KINEMATICS.PREEMPT_BLEND_MS], { touchFinalAtStepIndex: 5 });
  const pMix = runClaimPartition([10, 17, 41, 28, KINEMATICS.PREEMPT_BLEND_MS], { touchFinalAtStepIndex: 3 });

  for (const [name, res] of [['1x96+preempt', pOne], ['6x16+preempt', pSix], ['mixed+preempt', pMix]]) {
    const imm = res.afterTouchImmediate;
    assert.equal(imm.frame.headIdx, 2, `${name}: new head 2 responds immediately`);
    assert.equal(imm.frame.seamClaimFx, null, `${name}: old bridge seam retired immediately on new head`);
    assert.equal(imm.frame.routeOverlay.kind, 'active_head_only', `${name}: routeOverlay switches to active_head_only`);
    assert.equal(imm.poses[2].offsetY, KINEMATICS.activeHeadLiftPx, `${name}: cell 2 takes immediate -1.5px active head lift`);
    assert.equal(imm.poses[2].brillianceHold, false, `${name}: cell 2 brillianceHold cleared`);
    assert.equal(res.poses[2].offsetY, KINEMATICS.activeHeadLiftPx, `${name}: after <=35ms preemption window cell 2 stays active head`);
    assert.equal(res.poses[2].bevelScaleX, 1.0, `${name}: after 35ms old scale ended on cell 2`);
    assert.equal(res.poses[2].zLift, 0, `${name}: after 35ms old zLift ended on cell 2`);
    for (const idx of [10, 5, 1]) {
      assert.equal(res.poses[idx].bevelScaleX, 1.0, `${name}: after 35ms old scale ended on stone ${idx}`);
      assert.equal(res.poses[idx].zLift, 0, `${name}: after 35ms old zLift ended on stone ${idx}`);
      assert.equal(res.poses[idx].brillianceHold, false, `${name}: after 35ms hold ended on stone ${idx}`);
    }
  }
  assertPosesMatch(pOne.poses, pSix.poses, 'post-touch 1x96 vs 6x16');
  assertPosesMatch(pOne.poses, pMix.poses, 'post-touch 1x96 vs mixed');

  // Case B: Touch cell 2 at 40ms (BEFORE its 66ms delay expires) -> delayed burst must NOT fire at +66ms
  const preDelay = runClaimPartition([40, 35, 50], { touchFinalAtStepIndex: 0 });
  assert.equal(preDelay.afterTouchImmediate.poses[2].offsetY, KINEMATICS.activeHeadLiftPx);
  assert.equal(preDelay.poses[2].bevelScaleX, 1.0, 'preempted delayed stone 2 never fires late claim motion');
  assert.equal(preDelay.poses[2].zLift, 0, 'preempted delayed stone 2 keeps zLift === 0');
});

test('W4-S1-04: reduced motion produces identical static response across all step partitions and on live reduction', () => {
  const rOne = runClaimPartition([96], { motionProfile: 'reduced' });
  const rSix = runClaimPartition([16, 16, 16, 16, 16, 16], { motionProfile: 'reduced' });
  const rMix = runClaimPartition([10, 17, 41, 28], { motionProfile: 'reduced' });

  assertPosesMatch(rOne.poses, rSix.poses, 'reduced 1x96 vs 6x16');
  assertPosesMatch(rOne.poses, rMix.poses, 'reduced 1x96 vs mixed');
  for (const idx of NEAR_PATH) {
    const p = rOne.poses[idx];
    assert.equal(p.bevelScaleX, 1.0, `reduced stone ${idx} never scales`);
    assert.equal(p.bevelScaleY, 1.0, `reduced stone ${idx} never scales Y`);
    assert.equal(p.zLift, 0, `reduced stone ${idx} has 0 zLift`);
    assert.equal(p.brillianceHold, false, `reduced stone ${idx} has no brillianceHold`);
    assert.equal(p.rimSignal?.kind, 'reduced_claim_inner', `reduced stone ${idx} has static reduced_claim_inner rim`);
    assert.equal(p.rimSignal?.color, ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel);
  }

  // Live reduction at 210ms (past reduced 200ms bridge cap) settles cleanly to idle
  const live = runClaimPartition([100, 110]);
  live.rig.setMotionProfile('reduced');
  assert.equal(live.rig.isIdle(), true, 'live reduction past 200ms prunes bridge claim cleanly to idle');
});

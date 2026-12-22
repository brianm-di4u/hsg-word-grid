import test from 'node:test';
import assert from 'node:assert/strict';

import '../src/js/pieces-mesh.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { createParticlePool } from '../src/js/particles.js';
import {
  createTrayRig,
  createTumblePhaseTracker,
  evaluatePhaseCoverageGate,
} from '../src/js/rig.js';
import { createTrayRenderer, create25DTumblePlan } from '../src/js/render.js';
import { createTumblePlan } from '../src/js/board3d.js';

function makeMockCanvas(w = 640, h = 640) {
  const ctx = {
    save() {},
    restore() {},
    scale() {},
    translate() {},
    rotate() {},
    transform() {},
    setTransform() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    fillText() {},
    strokeText() {},
    measureText(t) { return { width: String(t || '').length * 10 }; },
    drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    getImageData() { return { data: new Uint8ClampedArray(4) }; },
    setLineDash() {},
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '16px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    shadowBlur: 0,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
  };
  return {
    width: w,
    height: h,
    style: {},
    getContext() { return ctx; },
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; },
  };
}

test('W3-S2-09 (qs-surface-motion-windows & qs6qa-phase-cost): evaluatePhaseCoverageGate requires every phase marker and fails missing/skipped phases even when timing passes', () => {
  const validRecord = {
    tier: 'ultra',
    viewport: 'desktop',
    steadyTaskMs: 1.4,
    peakTaskMs: 5.2,
    drawCalls: 68,
    webglWarnings: 0,
    contextLostCount: 0,
    unskippedLaunch: {
      airborneObserved: true,
      firstImpactObserved: true,
      secondBounceObserved: true,
      settledObserved: true,
      skipped: false,
      reducedMotion: false,
      launchTimestampMs: 100,
      firstImpactTimestampMs: 470,
      secondBounceTimestampMs: 620,
      settledTimestampMs: 920,
    },
    explicitSkip: {
      skipped: true,
      settledImmediate: true,
      openingInputRetained: true,
    },
    hintWindow: {
      triggered: true,
      cueStartMs: 1200,
      cueEndMs: 3000,
      finite: true,
    },
    bridgeRelease: {
      held3xBridge: true,
      directionReversal: true,
      singleReleasePoints: 6,
      claimedCount: 1,
      duplicateIgnored: true,
    },
    abruptCover: {
      veiledImmediate: true,
      resumedCleanly: true,
      assayInspected: true,
    },
    settledIdle: {
      rafTicksDelta: 0,
      rafArmed: false,
      postCueWaitMs: 350,
    },
  };

  const passRes = evaluatePhaseCoverageGate(validRecord);
  assert.equal(passRes.ok, true, `complete record passes gate (${JSON.stringify(passRes)})`);
  assert.deepEqual(passRes.missingPhases, []);

  // Negative control 1: unskippedLaunch actually called skipTumble() -> MUST FAIL even with fast timing
  const skippedLaunch = {
    ...validRecord,
    steadyTaskMs: 0.5,
    peakTaskMs: 1.0,
    unskippedLaunch: { ...validRecord.unskippedLaunch, skipped: true, secondBounceObserved: false },
  };
  const skipFail = evaluatePhaseCoverageGate(skippedLaunch);
  assert.equal(skipFail.ok, false, 'skipped launch MUST fail unskippedLaunch gate even with <=1ms task cost');
  assert.ok(skipFail.missingPhases.includes('unskippedLaunch:not_skipped'));

  // Negative control 2: missing second bounce -> MUST FAIL even with fast timing
  const noBounce2 = {
    ...validRecord,
    unskippedLaunch: { ...validRecord.unskippedLaunch, secondBounceObserved: false },
  };
  assert.equal(evaluatePhaseCoverageGate(noBounce2).ok, false, 'missing second bounce fails gate');

  // Negative control 3: omitting bridgeRelease or directionReversal -> MUST FAIL even with fast timing
  const noReversal = {
    ...validRecord,
    bridgeRelease: { ...validRecord.bridgeRelease, directionReversal: false },
  };
  const revFail = evaluatePhaseCoverageGate(noReversal);
  assert.equal(revFail.ok, false, 'missing directionReversal fails gate');
  assert.ok(revFail.missingPhases.includes('bridgeRelease:directionReversal'));

  // Negative control 4: omitting settledIdle or non-zero settled rAF ticks -> MUST FAIL
  const nonZeroIdle = {
    ...validRecord,
    settledIdle: { rafTicksDelta: 3, rafArmed: true, postCueWaitMs: 350 },
  };
  assert.equal(evaluatePhaseCoverageGate(nonZeroIdle).ok, false, 'non-zero settled idle rAF ticks fails gate');

  // Negative control 5: omitting abruptCover entirely -> MUST FAIL
  const noCover = { ...validRecord, abruptCover: null };
  const coverFail = evaluatePhaseCoverageGate(noCover);
  assert.equal(coverFail.ok, false, 'omitted abruptCover phase fails gate');
  assert.ok(coverFail.missingPhases.includes('abruptCover'));
});

test('W3-S2-09 (motion-full-contact-release): tumble phase tracker & 2.5D renderer record airborne, bounce1, bounce2, settled, explicit skip & reduced motion accurately', () => {
  // 1. 3D plan tracker across full unskipped flight vs explicit skip vs reduced motion
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const plan3d = createTumblePlan({ gridSize: 4, seed: 42, veinIndices: [1, 10], ruleset: 'quartz' });
  const tracker = createTumblePhaseTracker();

  tracker.begin(plan3d, clock.now());
  for (let elapsed = 0; elapsed <= plan3d.durationMs; elapsed += 20) {
    const prev = Math.max(0, elapsed - 20);
    clock.step(20);
    tracker.observe(prev, elapsed, clock.now());
  }
  tracker.complete(clock.now(), { skipped: false, reducedMotion: false });
  const full3d = tracker.snapshot();
  assert.equal(full3d.airborneObserved, true, '3D tracker records airborne phase');
  assert.equal(full3d.firstImpactObserved, true, '3D tracker records first impact phase');
  assert.equal(full3d.secondBounceObserved, true, '3D tracker records second bounce phase');
  assert.equal(full3d.settledObserved, true, '3D tracker records settled rest');
  assert.equal(full3d.skipped, false, '3D unskipped flight marks skipped=false');
  assert.ok(
    full3d.launchTimestampMs <= full3d.firstImpactTimestampMs
      && full3d.firstImpactTimestampMs <= full3d.secondBounceTimestampMs
      && full3d.secondBounceTimestampMs <= full3d.settledTimestampMs,
    `3D phase timestamps are monotonically ordered (${JSON.stringify(full3d)})`,
  );

  // Explicit skip after 60ms marks skipped=true and settledObserved=false
  tracker.begin(plan3d, clock.now());
  clock.step(60);
  tracker.observe(0, 60, clock.now());
  tracker.complete(clock.now(), { skipped: true, reducedMotion: false });
  const skip3d = tracker.snapshot();
  assert.equal(skip3d.skipped, true, 'explicit skip sets skipped=true');
  assert.equal(skip3d.settledObserved, false, 'explicit skip does not masquerade as unskipped settle');
  assert.equal(skip3d.secondBounceObserved, false, 'early skip did not observe second bounce');

  // 2. Live 2.5D renderer exposes identical tumblePhaseMarkers through getRenderStats()
  const clock25 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const particles = createParticlePool({ clock: clock25 });
  const rig = createTrayRig({ clock: clock25, particles, gridSize: 4 });
  const canvas = makeMockCanvas(640, 640);
  const r25 = createTrayRenderer({
    canvas,
    clock: clock25,
    particles,
    rig,
    width: 640,
    height: 640,
    dpr: 1,
    gridSize: 4,
    faces: ['Qu', 'A', 'R', 'T', 'M', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'U', 'S'],
    veinIndices: [1, 10],
    ruleset: 'quartz',
    createCanvas: (w, h) => makeMockCanvas(w, h),
  });

  const plan25 = create25DTumblePlan({ gridSize: 4, seed: 42, veinIndices: [1, 10] });
  r25.startTumble({ seed: 42, durationMs: plan25.durationMs });
  for (let t = 0; t <= plan25.durationMs + 40; t += 20) {
    clock25.step(20);
    r25.step(20);
    r25.renderFrame();
  }
  const stFull25 = r25.getRenderStats();
  assert.ok(stFull25.tumblePhaseMarkers, '2.5D getRenderStats() exposes tumblePhaseMarkers');
  assert.equal(stFull25.tumblePhaseMarkers.airborneObserved, true, '2.5D records airborne phase');
  assert.equal(stFull25.tumblePhaseMarkers.firstImpactObserved, true, '2.5D records first impact');
  assert.equal(stFull25.tumblePhaseMarkers.secondBounceObserved, true, '2.5D records second bounce');
  assert.equal(stFull25.tumblePhaseMarkers.settledObserved, true, '2.5D records natural settle');
  assert.equal(stFull25.tumblePhaseMarkers.skipped, false, '2.5D natural flight has skipped=false');

  // Explicit skip on 2.5D marks skipped=true
  r25.startTumble({ seed: 42 });
  clock25.step(40);
  r25.step(40);
  r25.skipTumble();
  const stSkip25 = r25.getRenderStats();
  assert.equal(stSkip25.tumblePhaseMarkers.skipped, true, '2.5D skipTumble sets skipped=true');
  assert.equal(stSkip25.tumblePhaseMarkers.settledObserved, false, '2.5D skipTumble sets settledObserved=false');

  // Reduced motion on 2.5D sets reducedMotion=true & settledObserved=true
  r25.startTumble({ seed: 42, motionProfile: 'reduced' });
  const stRed25 = r25.getRenderStats();
  assert.equal(stRed25.tumblePhaseMarkers.reducedMotion, true, '2.5D reduced motion sets reducedMotion=true');
  assert.equal(stRed25.tumblePhaseMarkers.settledObserved, true, '2.5D reduced motion settles immediately');

  // Finite onboarding ghost-trace cue attributes elapsed time & returns to settled idle
  rig.setGhostTrace([10, 5, 1, 2]);
  assert.equal(rig.getFrameState().ghostTraceActive, true, 'finite ghost hint activates cleanly');
  for (let ms = 0; ms < 2000; ms += 100) {
    clock25.step(100);
    rig.step(100);
  }
  assert.ok(rig.getFrameState().ghostTraceElapsedMs >= 1800, 'finite ghost hint advances past 1800ms glide window');
  rig.setGhostTrace(null);
  assert.equal(rig.getFrameState().ghostTraceActive, false, 'ghost hint clears cleanly to settled idle');
  r25.destroy();
});

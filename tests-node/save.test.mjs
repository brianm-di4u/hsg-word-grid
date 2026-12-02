import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  RENDER_BUDGETS,
  ASSET_BUDGETS,
  KINEMATICS,
  MICRO_ANATOMY,
  PARTICLES,
  LAYOUT,
  INPUT_GUARDS,
  AUDIO,
  GRID_CONFIGS,
  SCORING,
  ASSAY_RANKS,
  SPECIMEN_CONFIG,
  RIVALS,
  RIVAL_IDS,
  STORAGE_CONFIG,
  getEffectiveDpr,
  computeBeat1BStrideMs,
  computePortraitTrayOuterPx,
  getRivalPanForLayout,
} from '../src/js/config.js';

import {
  MATERIAL_PARAMS,
  LIGHTING,
  CUBE_STATES,
  QUARTZ_STATES,
  ON_QUARTZ_SIGNALS,
  CEDAR,
  BRASS_DECORATIVE,
  CHROME,
  SEMANTIC_CHANNELS,
  BANNED_TOKENS,
  contrastRatio,
  rotationScale,
  drawOctagonBevel,
} from '../src/js/materials.js';

import {
  CLOCK_MODES,
  createVirtualClock,
  RoundClockScheduler,
  createRoundClockScheduler,
} from '../src/js/clock.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMockCtx() {
  const ops = [];
  let shadowBlurWrites = 0;
  let globalAlphaValue = 1;
  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    get globalAlpha() { return globalAlphaValue; },
    set globalAlpha(v) { globalAlphaValue = v; ops.push({ op: 'globalAlpha', v }); },
    get shadowBlur() { return 0; },
    set shadowBlur(v) { shadowBlurWrites++; ops.push({ op: 'shadowBlur', v }); },
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    closePath() { ops.push({ op: 'closePath' }); },
    fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle, alpha: globalAlphaValue }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    get shadowBlurWrites() { return shadowBlurWrites; },
    ops,
  };
  return ctx;
}

test('scaffold manifest exists and parses', () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'assets/manifest.json'), 'utf8'));
  assert.ok(Array.isArray(m.files), 'manifest.files is an array');
});

// ── W6-S1-15: Single-Source WF-6 Master Parameter Sheet (config.js) ──────────
test('W6-S1-15: config.js locks all WF-6 Section 3A canonical parameters', () => {
  assert.ok(Object.isFrozen(CONFIG), 'CONFIG is frozen');
  assert.equal(RENDER_BUDGETS.maxDpr, 2);
  assert.equal(getEffectiveDpr(3), 2);
  assert.equal(getEffectiveDpr(1.5), 1.5);
  assert.equal(getEffectiveDpr(0), 1);
  assert.equal(RENDER_BUDGETS.maxAtlasVramBytes, 2 * 1024 * 1024);
  assert.equal(RENDER_BUDGETS.maxTotalCanvasVramBytes, 8 * 1024 * 1024);
  assert.equal(RENDER_BUDGETS.shadowBlurAllowed, false);

  assert.equal(KINEMATICS.cubeVisualInsetPx, 0);
  assert.equal(KINEMATICS.activeHeadLiftPx, -1.5, 'Active-Head lifts strictly upward (-1.5px Y)');
  assert.equal(KINEMATICS.rc01MaxExcursionPx5x5, 1.5);
  assert.equal(KINEMATICS.maxBevelCompressionRatio, 0.03);
  assert.equal(KINEMATICS.glyphDistortionRatio, 0);
  assert.equal(KINEMATICS.microDebossMinCubePx, 68);
  assert.equal(KINEMATICS.VEIL_OPEN_AND_TUMBLE_MS, 240);
  assert.equal(KINEMATICS.VEIL_PAUSE_CLOSE_MS, 0);
  assert.equal(KINEMATICS.TRAY_ROTATE_90_MS, 160);
  assert.equal(KINEMATICS.COMPASS_DETENT_MS, 145);
  assert.equal(KINEMATICS.ASSAY_CASCADE_SCALE_COMPACT, 1.0);
  assert.equal(KINEMATICS.activeTrayShakePx, 0);
  assert.equal(KINEMATICS.postClaimLockoutMs, 0);
  assert.equal(KINEMATICS.postRejectionLockoutMs, 0);

  // ERR-06 Qu & <56px Assay 1px straddle geometry
  assert.deepEqual(MICRO_ANATOMY.quActive, { qScale: 0.46, uScale: 0.36, offsetX: -0.02, offsetY: 0.01 });
  assert.deepEqual(MICRO_ANATOMY.quAssayCompact, { qScale: 0.38, uScale: 0.3, offsetX: 0, offsetY: 0 });
  assert.equal(MICRO_ANATOMY.assayCompactPillStraddlePx, 1);

  // Verify 44.8px docked portrait 5x5 diagonal pill clearance >= +2.0px
  const S = 44.8;
  const veinLeft = S + MICRO_ANATOMY.assayCompactVeinPill.xFromRight;
  const veinBottom = MICRO_ANATOMY.assayCompactVeinPill.yOffset + MICRO_ANATOMY.assayCompactVeinPill.height;
  const stepRight = MICRO_ANATOMY.assayCompactStepPill.xOffset + MICRO_ANATOMY.assayCompactStepPill.width;
  const stepTop = S + MICRO_ANATOMY.assayCompactStepPill.yFromBottom;
  assert.ok(veinLeft - stepRight >= 2.0, `horizontal pill gap >= 2px (got ${veinLeft - stepRight})`);
  assert.ok(stepTop - veinBottom >= 2.0, `vertical pill gap >= 2px (got ${stepTop - veinBottom})`);

  // Particles & Layout
  assert.equal(PARTICLES.poolSize, 32);
  assert.equal(PARTICLES.zLayer, 2.5);
  assert.equal(PARTICLES.blendMode, 'source-over');
  assert.equal(PARTICLES.maxPassesPerFrame, 3);

  assert.equal(computePortraitTrayOuterPx(360, 560, 1.0), 336);
  assert.equal(computePortraitTrayOuterPx(390, 520, 1.0), 316);
  assert.equal(computePortraitTrayOuterPx(390, 520, 1.15), 310);
  assert.equal(LAYOUT.portraitTracePreviewMinHeightPx, 44);
  assert.equal(LAYOUT.portraitAssayReplayBarHeightPx, 48);
  assert.equal(LAYOUT.desktopTrayMaxPx, 520);

  // ERR-01 Beat 1B dynamic stride & audio throttle
  assert.equal(computeBeat1BStrideMs(1), 45);
  assert.equal(computeBeat1BStrideMs(16), 45);
  assert.equal(computeBeat1BStrideMs(20), 38);
  assert.ok(40 * computeBeat1BStrideMs(40) <= KINEMATICS.ASSAY_BEAT1B_MAX_MS);
  assert.equal(AUDIO.beat1BAudioMinIntervalMs, 48);
  assert.equal(AUDIO.beat1BMaxAudioTicks, 16);

  // ERR-04, ERR-07, ERR-10 guards & audio WaveShaper
  assert.equal(INPUT_GUARDS.clockMaxDtMs, 200);
  assert.equal(INPUT_GUARDS.expiryGuardMs, 300);
  assert.equal(INPUT_GUARDS.directReplayMaxMs, 360);
  assert.equal(INPUT_GUARDS.touchClickDedupMs, 350);
  assert.equal(INPUT_GUARDS.tapOnlyBounceDedupMs, 160);
  assert.equal(INPUT_GUARDS.tapOnlyHeadClaimSettleMs, 220);

  assert.equal(AUDIO.waveShaperOversample, '2x');
  assert.equal(AUDIO.waveShaperCeiling, 0.86);
  assert.equal(AUDIO.waveShaperLinearKnee, 0.78);
  assert.equal(AUDIO.fullVolumeTargetPeak, 0.92);
  assert.equal(AUDIO.fullVolumeGateCeiling, 0.95);
  assert.equal(AUDIO.defaultSfxVolume, 0.85);
  assert.equal(AUDIO.defaultMusicVolume, 0.55);
  assert.equal(AUDIO.mercerActs12Escapement, false);
  assert.equal(AUDIO.vanceActs12Mode, 'D_MAJOR_A_PEDAL');
  assert.ok(AUDIO.bannedPitchClasses.includes('G#'));
  assert.equal(getRivalPanForLayout('portrait'), 0.0);
  assert.equal(getRivalPanForLayout('landscape_right'), 0.55);
  assert.equal(getRivalPanForLayout('landscape_left'), -0.55);

  // Budgets, scoring, Assay ranks, specimens, rivals, and storage key hygiene
  assert.equal(ASSET_BUDGETS.maxDawgBase64Bytes, 385 * 1024);
  assert.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 580 * 1024);
  assert.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 350 * 1024);
  assert.equal(ASSET_BUDGETS.maxBootWebpBytes, 250 * 1024);
  assert.equal(ASSET_BUDGETS.maxTotalWebpBytes, 450 * 1024);

  assert.deepEqual(GRID_CONFIGS[4].basePoints, { 3: 1, 4: 2, 5: 4, 6: 7, 7: 11, 8: 16 });
  assert.deepEqual(GRID_CONFIGS[5].basePoints, { 4: 2, 5: 4, 6: 7, 7: 11, 8: 16, 9: 22 });
  assert.equal(SCORING.veinMultipliers.bridge, 3);
  assert.equal(SCORING.specimenBonus.flatPoints, 5);
  assert.equal(SCORING.specimenBonus.postMultiplier, true);
  assert.equal(SCORING.specimenBonus.maxPerCardPerRound, 1);
  assert.deepEqual(ASSAY_RANKS.map((r) => r.ratio), [0.1, 0.22, 0.36, 0.52, 0.68, 0.82]);
  assert.equal(SPECIMEN_CONFIG.totalCards, 28);
  assert.equal(SPECIMEN_CONFIG.natural4x4MinRate, 0.4);
  assert.equal(SPECIMEN_CONFIG.natural4x4MaxRate, 0.55);
  assert.equal(SPECIMEN_CONFIG.perCardMinAppearanceRate, 0.02);
  assert.deepEqual(RIVAL_IDS, ['boone', 'holloway', 'vance', 'mercer']);
  assert.equal(RIVALS.mercer.acts12Escapement, false);
  assert.equal(STORAGE_CONFIG.key, 'hsg_word_grid_save_v1');
  assert.equal(STORAGE_CONFIG.schemaVersion, 1);
  assert.equal(STORAGE_CONFIG.buckets.dailyOfficial, 'daily_official');
  assert.equal(STORAGE_CONFIG.buckets.dailyClassic, 'daily_classic');
  assert.ok(!Object.values(STORAGE_CONFIG.buckets).includes('daily_quartz'), 'daily_quartz alias is retired');
});

// ── W6-S1-15: Materials, ERR-02 7-Signal Dark Polarity & drawOctagonBevel ────
test('W6-S1-15: materials.js enforces ERR-02 7-signal dark mineral contrast & WCAG tokens', () => {
  assert.ok(Object.isFrozen(MATERIAL_PARAMS));
  assert.equal(LIGHTING.lastLightCubeTint, 0.0);
  assert.equal(CUBE_STATES.length, 7);

  // Verify ERR-02 7-signal dark mineral hexes
  assert.equal(ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel, '#174A54');
  assert.equal(ON_QUARTZ_SIGNALS.veinInnerPrismRing, '#174A54');
  assert.equal(ON_QUARTZ_SIGNALS.veinInnerPrismRingAlt, '#1F5F6B');
  assert.equal(ON_QUARTZ_SIGNALS.activeHeadCollar, '#174A54');
  assert.equal(ON_QUARTZ_SIGNALS.specimenOuterBevelPulse, '#7A3B34');
  assert.equal(ON_QUARTZ_SIGNALS.tooShortReducedMotionRim, '#574332');
  assert.equal(ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline, '#2B2A27');
  assert.equal(ON_QUARTZ_SIGNALS.alreadyClaimedPocketEcho, '#EDEAE2');
  assert.equal(ON_QUARTZ_SIGNALS.relaxedGlintPocketBracket, '#3AD4C2');
  assert.equal(ON_QUARTZ_SIGNALS.relaxedGlintBevelBracket, '#174A54');

  // Every on-quartz signal must exceed WCAG 4.5:1 on bright quartz faces (#EDEAE2, #F4F6F5, #D8F2EC)
  const darkOnQuartz = [
    ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel,
    ON_QUARTZ_SIGNALS.veinInnerPrismRing,
    ON_QUARTZ_SIGNALS.veinInnerPrismRingAlt,
    ON_QUARTZ_SIGNALS.activeHeadCollar,
    ON_QUARTZ_SIGNALS.specimenOuterBevelPulse,
    ON_QUARTZ_SIGNALS.tooShortReducedMotionRim,
    ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline,
    ON_QUARTZ_SIGNALS.relaxedGlintBevelBracket,
  ];
  for (const sig of darkOnQuartz) {
    assert.ok(!BANNED_TOKENS.lightOnQuartzRims.includes(sig), `${sig} must not be a banned light rim`);
    for (const face of [QUARTZ_STATES.idle.face, QUARTZ_STATES.active_head.face, QUARTZ_STATES.active_body.face]) {
      const ratio = contrastRatio(sig, face);
      assert.ok(ratio >= 4.5, `${sig} on ${face} contrast ${ratio.toFixed(2)} must be >= 4.5:1`);
    }
  }

  // Pocket signals on #231B15 must be high contrast
  assert.ok(contrastRatio(SEMANTIC_CHANNELS.thermalTeal.seam, CEDAR.well) >= 10.0);
  assert.ok(contrastRatio(ON_QUARTZ_SIGNALS.alreadyClaimedPocketEcho, CEDAR.well) >= 14.0);
  assert.ok(contrastRatio(ON_QUARTZ_SIGNALS.relaxedGlintPocketBracket, CEDAR.well) >= 9.0);

  // NK-06 plates >= 4.5:1
  assert.ok(contrastRatio(ON_QUARTZ_SIGNALS.nk06CedarPlate.ink, ON_QUARTZ_SIGNALS.nk06CedarPlate.bg) >= 11.0);
  assert.ok(contrastRatio(ON_QUARTZ_SIGNALS.nk06BrassPlate.ink, ON_QUARTZ_SIGNALS.nk06BrassPlate.bg) >= 5.0);

  // Opaque flat-matte Assay-Dim #969B93 (CD-WF2-03, CD-WF3-06)
  assert.equal(QUARTZ_STATES.assay_dim.face, '#969B93');
  assert.equal(QUARTZ_STATES.assay_dim.bevelHighlight, '#9FA49C');
  assert.equal(QUARTZ_STATES.assay_dim.globalAlpha, 1.0);
  assert.ok(contrastRatio(QUARTZ_STATES.assay_dim.glyphInk, QUARTZ_STATES.assay_dim.face) >= 5.0);
  assert.ok(contrastRatio(QUARTZ_STATES.assay_dim.bevelHighlight, QUARTZ_STATES.assay_dim.face) <= 1.15);
  assert.ok(contrastRatio(QUARTZ_STATES.assay_dim.face, QUARTZ_STATES.assay_dim.bevelShadow) <= 1.15);
  assert.ok(contrastRatio(QUARTZ_STATES.assay_dim.bevelHighlight, QUARTZ_STATES.assay_dim.bevelShadow) <= 1.15);

  // ERR-01 Graphite #ADB3A8 Contested Cancellations (disjoint from Novaculite Rose)
  assert.equal(CHROME.textCancelled, '#ADB3A8');
  assert.equal(SEMANTIC_CHANNELS.contestedGraphite.text, '#ADB3A8');
  assert.notEqual(SEMANTIC_CHANNELS.contestedGraphite.text, SEMANTIC_CHANNELS.novaculiteRose.pillBg);
  assert.notEqual(SEMANTIC_CHANNELS.contestedGraphite.text, SEMANTIC_CHANNELS.novaculiteRose.darkSurfaceAccent);
  assert.ok(contrastRatio(CHROME.textCancelled, CHROME.bgBench) >= 5.5);
  assert.ok(contrastRatio(CHROME.textCancelled, CHROME.surfaceFolio) >= 5.5);

  // Decorative matte brass strictly <= 3.5:1 on cedar; interactive borders >= 3.0:1 SC 1.4.11
  assert.ok(contrastRatio(BRASS_DECORATIVE.base, CEDAR.frame) <= 3.5);
  assert.ok(contrastRatio(BRASS_DECORATIVE.highlight, CEDAR.frame) <= 3.5);
  assert.ok(contrastRatio(CHROME.borderControl, CHROME.surfaceChrome) >= 5.0);
  assert.ok(contrastRatio(CHROME.borderControl, CHROME.surfaceFolio) >= 6.0);
  assert.ok(contrastRatio(CHROME.borderPrimaryCta, CHROME.ctaPrimary) >= 6.0);
  assert.ok(contrastRatio(CHROME.borderSliderFill, CEDAR.well) >= 5.0);
});

test('W6-S1-15: drawOctagonBevel guarantees 0-RGB handoff, 0 shadowBlur, and s(t) bounds', () => {
  assert.equal(rotationScale(0), 1);
  assert.ok(Math.abs(rotationScale(Math.PI / 4) - Math.SQRT1_2) < 1e-12);
  assert.ok(Math.abs(rotationScale(Math.PI / 2) - 1) < 1e-12);

  const ctx0 = makeMockCtx();
  const r0 = drawOctagonBevel(ctx0, 50, 50, 52, 0, 'idle');
  const ctx2pi = makeMockCtx();
  const r2pi = drawOctagonBevel(ctx2pi, 50, 50, 52, Math.PI * 2, 'idle');
  assert.equal(ctx0.shadowBlurWrites, 0, 'zero shadowBlur writes');
  assert.deepEqual(r0.facetColors, r2pi.facetColors, '0-RGB handoff across full turn');

  // Verify 90-deg turn keeps fixed screen-space 315° NW light (edge k maps to edge k-2 mod 8)
  const ctx90 = makeMockCtx();
  const r90 = drawOctagonBevel(ctx90, 50, 50, 52, Math.PI / 2, 'idle');
  for (let i = 0; i < 8; i++) {
    assert.equal(r90.facetColors[i], r0.facetColors[(i + 2) % 8], `edge ${i} matches fixed screen-space NW light`);
  }

  // Verify active_head uses dark mineral collar #174A54, and assay_dim uses globalAlpha=1.0
  const ctxHead = makeMockCtx();
  drawOctagonBevel(ctxHead, 50, 50, 52, 0, 'active_head');
  const headStrokes = ctxHead.ops.filter((o) => o.op === 'stroke');
  assert.ok(headStrokes.some((s) => s.strokeStyle === '#174A54'), 'active_head collar uses #174A54');
  assert.ok(!headStrokes.some((s) => s.strokeStyle === '#2A9D8F'), 'active_head never uses light #2A9D8F');

  const ctxDim = makeMockCtx();
  drawOctagonBevel(ctxDim, 50, 50, 52, 0, 'assay_dim');
  const dimFills = ctxDim.ops.filter((o) => o.op === 'fill');
  assert.ok(dimFills.every((f) => f.alpha === 1.0), 'assay_dim never uses alpha dimming');
  assert.equal(ctxDim.shadowBlurWrites, 0);
});

test('W6-S1-15 & W6-S3-12: config.js, materials.js, and clock.js satisfy inline.mjs export hygiene', () => {
  for (const rel of ['src/js/config.js', 'src/js/materials.js', 'src/js/clock.js']) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!/^\s*export\s+\*/m.test(src), `${rel}: no export *`);
    assert.ok(!/^\s*export\s+\{[^}]*\}\s+from\b/m.test(src), `${rel}: no re-export from`);
    assert.ok(!/^\s*export\s+let\b/m.test(src), `${rel}: no export let`);
    assert.ok(!/from\s+['"]node:/m.test(src), `${rel}: no node: imports in browser src`);
    assert.ok(!/https?:\/\//i.test(src), `${rel}: zero remote URLs`);
  }
  const clockSrc = fs.readFileSync(path.join(root, 'src/js/clock.js'), 'utf8');
  assert.ok(!/\brequestAnimationFrame\b/.test(clockSrc), 'clock.js is 100% decoupled from rAF');
});

// ── W6-S3-12: Unified Injectable Virtual Clock Adapter & RoundClockScheduler ─
test('W6-S3-12: virtual clock supports realtime and frozen_deterministic step(ms) clamping dt > 200ms', () => {
  let fakeLiveNow = 1000;
  let fakeEpoch = 1700000000000;
  const liveHandles = new Map();
  let liveSeq = 1;

  const clock = createVirtualClock({
    mode: CLOCK_MODES.REALTIME,
    perfNow: () => fakeLiveNow,
    wallEpochNow: () => fakeEpoch,
    setTimer: (fn, delay) => {
      const id = liveSeq++;
      liveHandles.set(id, { fn, delay });
      return id;
    },
    clearTimer: (id) => {
      liveHandles.delete(id);
    },
  });

  assert.equal(clock.getMode(), CLOCK_MODES.REALTIME);
  assert.equal(clock.isDeterministic(), false);
  assert.equal(clock.shouldResolveCssImmediately(), false);
  assert.equal(clock.now(), 1000);
  assert.equal(clock.epochNow(), 1700000000000);

  // Schedule a timer in realtime mode, then freeze -> live timer must be disarmed and migrated
  const fired = [];
  clock.setTimeout(() => fired.push(clock.now()), 150);
  assert.equal(liveHandles.size, 1);

  clock.freeze();
  assert.equal(clock.getMode(), CLOCK_MODES.FROZEN_DETERMINISTIC);
  assert.equal(clock.isDeterministic(), true);
  assert.equal(clock.shouldResolveCssImmediately(), true);
  assert.equal(liveHandles.size, 0, 'freezing disarms live timers');
  assert.equal(clock.getPendingTimerCount(), 1);

  // Wall clock drifting while frozen must not affect deterministic clock
  fakeLiveNow = 99999;
  assert.equal(clock.now(), 1000);

  // step(500) must clamp dt strictly to 200ms
  const stepLog = [];
  const unsub = clock.onStep((dt, nowMs) => stepLog.push({ dt, nowMs }));
  const res = clock.step(500);
  assert.equal(res.dt, 200, 'step(500) clamps dt to 200ms');
  assert.equal(res.clamped, true);
  assert.equal(res.now, 1200);
  assert.equal(res.epochNow, 1700000000200);
  assert.equal(res.firedTimers, 1);
  assert.deepEqual(fired, [1150], 'migrated timer fires at exact scheduled timestamp');
  assert.deepEqual(stepLog, [{ dt: 200, nowMs: 1200 }]);

  // Negative/zero steps never rewind time
  const neg = clock.step(-50);
  assert.equal(neg.dt, 0);
  assert.equal(clock.now(), 1200);

  // Frame governor dt clamp ignores >200ms spikes
  assert.equal(clock.clampFrameDt(16.5), 16.5);
  assert.equal(clock.clampFrameDt(200), 200);
  assert.equal(clock.clampFrameDt(201), 0);
  assert.equal(clock.clampSimDt(500), 200);

  // Unfreezing migrates pending virtual timers back to live timers
  clock.setTimeout(() => fired.push('live'), 300);
  assert.equal(liveHandles.size, 0);
  clock.unfreeze();
  assert.equal(clock.getMode(), CLOCK_MODES.REALTIME);
  assert.equal(liveHandles.size, 1);
  unsub();
  clock.reset();
  assert.equal(liveHandles.size, 0);
});

test('W6-S3-12: RoundClockScheduler maintains 1 timer, exact pause/resume accounting, boundaries & 0:00.0 expiry', () => {
  const clock = createVirtualClock({
    mode: CLOCK_MODES.FROZEN_DETERMINISTIC,
    initialNowMs: 0,
    initialEpochMs: 1700000000000,
  });
  const sched = createRoundClockScheduler(clock);
  assert.ok(sched instanceof RoundClockScheduler);

  const ticks = [];
  const rivalPips = [];
  const boundaries = [];
  let ghostCount = 0;
  let expireCount = 0;
  let expirePayload = null;

  // 120s (2-min) round -> midway=60s, last_light=100s (20s left), final_15s=105s, final_5s=115s
  sched.start({
    durationMs: 120000,
    rivalTimestampsMs: [50, 150, 60000],
    ghostTraceDelayMs: 4000,
    onSecondTick: (ev) => ticks.push(ev.wholeSec),
    onRivalPip: (ev) => rivalPips.push({ index: ev.index, at: ev.timestampMs, now: clock.now() }),
    onActBoundary: (ev) => boundaries.push({ id: ev.id, at: ev.atElapsedMs }),
    onGhostTrace: () => { ghostCount++; },
    onExpire: (ev) => { expireCount++; expirePayload = ev; },
  });

  // Only 1 timer armed at any time
  assert.equal(clock.getPendingTimerCount(), 1);
  assert.equal(sched.hasPendingTimer(), true);

  // Single 200ms step fires both rival pips at 50ms and 150ms in exact chronological order
  clock.step(200);
  assert.deepEqual(rivalPips, [
    { index: 0, at: 50, now: 50 },
    { index: 1, at: 150, now: 150 },
  ]);
  assert.equal(clock.getPendingTimerCount(), 1);

  // Advance to 1000ms -> first whole second drop (119)
  clock.advance(800);
  assert.equal(sched.getElapsedMs(), 1000);
  assert.equal(sched.getRemainingMs(), 119000);
  assert.deepEqual(ticks, [119]);

  // Pause synchronously in 0ms -> 0 timers armed, remaining frozen across 5000ms pause
  assert.equal(sched.pause(), true);
  assert.equal(sched.isPaused(), true);
  assert.equal(clock.getPendingTimerCount(), 0, 'paused scheduler holds 0 timers (0% idle CPU)');
  clock.advance(5000);
  assert.equal(sched.getElapsedMs(), 1000, 'elapsed does not advance while paused');
  assert.equal(sched.getRemainingMs(), 119000, 'remaining stays frozen while paused');
  assert.equal(sched.getAccumulatedPausedMs(), 5000);

  // Resume on exact first visible frame -> zero free-peek overhang
  assert.equal(sched.resume(), true);
  assert.equal(clock.getPendingTimerCount(), 1);
  clock.advance(1000);
  assert.equal(sched.getElapsedMs(), 2000);
  assert.equal(sched.getRemainingMs(), 118000);

  // Cancel Visit-1 ghost trace before 4000ms elapsed -> must never fire
  assert.equal(sched.cancelGhostTrace(), true);
  clock.advance(3000);
  assert.equal(ghostCount, 0, 'cancelled ghost trace never fires');

  // Advance to exact 120s expiry (elapsed currently 5000ms -> need 115000ms)
  clock.advance(115000);
  assert.equal(sched.isExpired(), true);
  assert.equal(sched.isRunning(), false);
  assert.equal(sched.getRemainingMs(), 0);
  assert.equal(clock.getPendingTimerCount(), 0, 'expired scheduler clears timer');
  assert.deepEqual(expirePayload, { elapsedMs: 120000, remainingMs: 0 });
  assert.equal(rivalPips.length, 3, 'third rival pip at 60s fired');
  assert.deepEqual(
    boundaries.map((b) => b.id),
    ['midway', 'last_light', 'final_15s', 'final_5s'],
    'all act boundaries fired once in order',
  );
  // Stepping past expiry never double-fires onExpire
  assert.equal(expireCount, 1);
  clock.advance(1000);
  assert.equal(expireCount, 1, 'onExpire fires strictly once');
  assert.equal(sched.getRemainingMs(), 0);
});

test('W6-S3-12: RoundClockScheduler handles mid-round resume, immediate expiry, setRemainingMs & untimed mode', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 500 });
  const sched = createRoundClockScheduler(clock);

  // Immediate expiry when initialElapsedMs >= durationMs (e.g., crashed Daily Dig reload)
  let expiredNow = false;
  sched.start({
    durationMs: 180000,
    initialElapsedMs: 185000,
    onExpire: () => { expiredNow = true; },
  });
  assert.equal(expiredNow, true);
  assert.equal(sched.getRemainingMs(), 0);
  assert.equal(clock.getPendingTimerCount(), 0);

  // setRemainingMs jumps forward cleanly and triggers last_light / expiry
  const seen = [];
  sched.start({
    durationMs: 180000,
    onActBoundary: (ev) => seen.push(ev.id),
    onExpire: () => seen.push('expire'),
  });
  sched.setRemainingMs(6000);
  assert.equal(sched.getRemainingMs(), 6000);
  clock.advance(6000);
  assert.deepEqual(seen, ['final_5s', 'expire']);

  // Untimed Relaxed mode with no ghost trace holds 0 timers
  sched.start({ untimed: true });
  assert.equal(sched.getRemainingMs(), Infinity);
  assert.equal(clock.getPendingTimerCount(), 0);
  clock.advance(2500);
  assert.equal(sched.getElapsedMs(), 2500);
  sched.destroy();
});

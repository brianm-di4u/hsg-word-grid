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
  CUBE_ORIENTATION,
  GRAPHICS_QUALITY,
  getEffectiveDpr,
  computeBeat1BStrideMs,
  computePortraitTrayOuterPx,
  getRivalPanForLayout,
  normalizeGraphicsQualityMode,
  parseGraphicsQualityQuery,
  resolveGraphicsQualityPlan,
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

import {
  SAVE_STORAGE_KEY,
  SAVE_SCHEMA_VERSION,
  RECENT_BOARDS_LIMIT,
  STALE_DAILY_NOTICE,
  PRACTICE_UNRANKED_LABEL,
  createDefaultSave,
  sanitizeSave,
  mergeSaves,
  createStorageManager,
  getLocalDateString,
  addLocalCalendarDays,
} from '../src/js/storage.js';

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
  assert.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 2400 * 1024);
  assert.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 950 * 1024);
  assert.equal(ASSET_BUDGETS.maxBootWebpBytes, 250 * 1024);
  assert.equal(ASSET_BUDGETS.maxTotalWebpBytes, 2500 * 1024);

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
  assert.ok(contrastRatio(QUARTZ_STATES.assay_dim.glyphInk, QUARTZ_STATES.assay_dim.face) >= 7.0);
  assert.ok(contrastRatio(QUARTZ_STATES.assay_path_lit.glyphInk, QUARTZ_STATES.assay_path_lit.face) >= 7.0);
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

test('W6-S1-15, W6-S3-12 & W6-S6-01: all batch modules satisfy inline.mjs export hygiene', () => {
  for (const rel of ['src/js/config.js', 'src/js/materials.js', 'src/js/clock.js', 'src/js/storage.js']) {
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

// ── W6-S6-01: Canonical Storage, Owner Decision 1, Two-Tab Sync & Daily Dig ──
function makeMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  let setCalls = 0;
  let getCalls = 0;
  return {
    getItem(k) {
      getCalls++;
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      setCalls++;
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    get setCalls() { return setCalls; },
    get getCalls() { return getCalls; },
    raw(k) { return store.has(k) ? store.get(k) : null; },
    seedRaw(k, v) { store.set(k, v); },
  };
}

function makeMockEventTarget() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (map.has(type)) map.get(type).delete(fn);
    },
    dispatch(type, ev) {
      if (!map.has(type)) return;
      for (const fn of Array.from(map.get(type))) fn(ev);
    },
    listenerCount(type) {
      return map.has(type) ? map.get(type).size : 0;
    },
  };
}

test('W6-S6-01: canonical schema uses hsg_word_grid_save_v1, all Section 3B fields, and bans daily_quartz', () => {
  assert.equal(SAVE_STORAGE_KEY, 'hsg_word_grid_save_v1');
  assert.equal(SAVE_SCHEMA_VERSION, 1);

  const def = createDefaultSave();
  assert.equal(def.schemaVersion, 1);
  assert.deepEqual(Object.keys(def).sort(), [
    'activeRun',
    'career',
    'dailyInProgress',
    'dailyStreak',
    'daily_classic',
    'daily_official',
    'onboarding',
    'recentBoards',
    'relaxed',
    'rivals',
    'schemaVersion',
    'settings',
    'solo_classic',
    'solo_quartz',
    'specimens',
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(def, 'daily_quartz'), false);
  assert.equal(def.settings.audio.sfxVolume, 0.85);
  assert.equal(def.settings.audio.musicVolume, 0.55);
  assert.equal(def.settings.audio.ambienceVolume, 0.55);
  assert.equal(def.settings.audio.lowTimeAlert, true);
  assert.equal(def.activeRun, null);
  assert.deepEqual(Object.keys(def.rivals).sort(), ['boone', 'holloway', 'mercer', 'vance']);

  // Sanitizer drops deprecated daily_quartz alias cleanly & migrates legacy v1 audio settings losslessly
  const cleaned = sanitizeSave({
    schemaVersion: 1,
    daily_quartz: { '2026-12-02': { score: 99 } },
    settings: { audio: { sfxVolume: 0.7, musicVolume: 0.35, muted: false } },
  });
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'daily_quartz'), false);
  assert.equal(cleaned.settings.audio.ambienceVolume, 0.35, 'legacy v1 save without ambienceVolume inherits saved musicVolume');
  assert.equal(cleaned.settings.audio.lowTimeAlert, true, 'legacy v1 save defaults lowTimeAlert to true');

  // Cross-mode activeRun persistence, sanitization, resumable resolution & clearing
  const runBackend = makeMockStorage();
  const runMgr = createStorageManager({ backend: runBackend, eventTarget: null, nowEpoch: () => 1764700000000 });
  runMgr.load();
  const faces16 = ['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'P', 'R', 'I', 'N', 'G', 'V', 'E', 'I', 'N'];
  const saved = runMgr.saveActiveRun({
    mode: 'solo',
    ruleset: 'quartz',
    gridSize: 4,
    durationSec: 180,
    boardSeed: 42,
    faces: faces16,
    veinIndices: [1, 10],
    rotation: 2,
    claimedPaths: [{ word: 'QUARTZ', path: [0, 1, 2, 3, 4, 5] }],
    foundWords: ['QUARTZ'],
    remainingMs: 95000,
    elapsedMs: 85000,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.persisted, true);
  const resRun = runMgr.getResumableRun('2026-12-04', 1764700050000);
  assert.equal(resRun.kind, 'active_run');
  assert.equal(resRun.mode, 'solo');
  assert.equal(resRun.remainingMs, 45000, 'W6-S3-06: unpaused Solo debits 50s elapsed absence (95000 -> 45000)');
  assert.equal(resRun.wordCount, 1);
  // Paused Solo retains exact remaining clock across the same 50s interval
  const savedPaused = runMgr.saveActiveRun(
    { ...saved.activeRun, paused: true, lastSavedEpochMs: 1764700000000 },
    { nowEpochMs: 1764700000000, expected: saved.activeRun },
  );
  assert.equal(savedPaused.persisted, true);
  assert.equal(runMgr.getResumableRun('2026-12-04', 1764700050000).remainingMs, 95000, 'Paused Solo retains exact 95000ms');
  runMgr.clearActiveRun();
  assert.equal(runMgr.getResumableRun('2026-12-04', 1764700050000), null);
});

test('W6-S6-01: Owner Decision 1 blocks writes at boot and mid-session pre-write when schemaVersion > 1', () => {
  // Case A: newer save already present at boot
  const futurePayload = JSON.stringify({ schemaVersion: 2, futureFeature: { keep: 'intact' } });
  const backendA = makeMockStorage({ [SAVE_STORAGE_KEY]: futurePayload });
  const noticesA = [];
  const mgrA = createStorageManager({ backend: backendA, eventTarget: null });
  mgrA.subscribe((ev) => noticesA.push(ev));

  const loadRes = mgrA.load();
  assert.equal(loadRes.newerVersionBlocked, true);
  assert.equal(mgrA.isNewerVersionBlocked(), true);
  assert.equal(mgrA.canPersist(), false);
  assert.equal(mgrA.canResetSave(), false);
  assert.equal(backendA.setCalls, 0, 'loading v2 save makes 0 writes');
  assert.ok(noticesA.some((n) => n.type === 'newer_version_blocked'));

  // Gameplay actions still work in memory without overwriting localStorage
  const soloRes = mgrA.recordSoloRound({ gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 84, rank: 'motherlode', wordCount: 22 });
  assert.equal(soloRes.persisted, false);
  assert.equal(soloRes.isNewBest, false, 'does not falsely claim New Best Saved when read-only');
  assert.equal(mgrA.getState().solo_quartz['4x4_180s'].bestScore, 84);
  mgrA.updateSettings({ motion: 'reduced' });
  const resetRes = mgrA.resetSave();
  assert.equal(resetRes.ok, false);
  assert.equal(resetRes.reason, 'newer_version_blocked');
  assert.equal(backendA.setCalls, 0, 'zero writes across entire session on v2 save');
  assert.equal(backendA.raw(SAVE_STORAGE_KEY), futurePayload, 'v2 save bytes untouched verbatim');

  // Case B: tab booted on v1, another tab upgrades localStorage to v2 BEFORE this tab writes
  const backendB = makeMockStorage({ [SAVE_STORAGE_KEY]: JSON.stringify(createDefaultSave()) });
  const noticesB = [];
  const mgrB = createStorageManager({ backend: backendB, eventTarget: null });
  mgrB.subscribe((ev) => noticesB.push(ev));
  mgrB.load();
  assert.equal(mgrB.isNewerVersionBlocked(), false);

  // External upgrade happens behind our back in localStorage
  const upgradedPayload = JSON.stringify({ schemaVersion: 3, newLedger: [1, 2, 3] });
  backendB.seedRaw(SAVE_STORAGE_KEY, upgradedPayload);

  // Pre-write check MUST re-read schemaVersion before setItem and abort
  const writeRes = mgrB.recordSoloRound({ gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 50, rank: 'pebble', wordCount: 10 });
  assert.equal(writeRes.persisted, false);
  assert.equal(mgrB.isNewerVersionBlocked(), true);
  assert.equal(mgrB.getStatus().detectedSchemaVersion, 3);
  assert.equal(backendB.setCalls, 0, 'pre-write guard aborts before any setItem call');
  assert.equal(backendB.raw(SAVE_STORAGE_KEY), upgradedPayload, 'upgraded v3 save remains intact');
  assert.ok(noticesB.some((n) => n.type === 'newer_version_blocked'));
});

test('W6-S6-01: two-tab storage event merges monotonically and flags concurrent Daily Dig as Practice (Unranked)', () => {
  const backend = makeMockStorage();
  const win = makeMockEventTarget();
  let fakeEpoch = 1700000000000;
  const mgr = createStorageManager({ backend, eventTarget: win, nowEpoch: () => fakeEpoch });
  const events = [];
  mgr.subscribe((ev) => events.push(ev));
  mgr.load();
  mgr.attachStorageSync();
  assert.equal(win.listenerCount('storage'), 1);

  // Local tab unlocks AR-GQ-01 in Relaxed and sets a Solo Classic best
  mgr.recordSpecimenDiscovery({ cardId: 'AR-GQ-01', rootWord: 'quartz', isRelaxed: true });
  mgr.recordSoloRound({ gridSize: 4, durationSec: 180, ruleset: 'classic', score: 42, rank: 'quartz_seam', wordCount: 14 });

  // Remote tab upgrades AR-GQ-01 to field_assayed, discovers AR-TS-02, beats Boone, and plays Solo Quartz
  const remoteSave = createDefaultSave();
  remoteSave.specimens['AR-GQ-01'] = { count: 2, roots: ['DRUSE'], seal: 'field_assayed' };
  remoteSave.specimens['AR-TS-02'] = { count: 1, roots: ['TUFA'], seal: 'field_assayed' };
  remoteSave.solo_quartz['4x4_180s'] = { bestScore: 95, bestRank: 'cathedral_point', bestWordCount: 25, roundsPlayed: 2 };
  remoteSave.rivals.boone = { wins: 2, losses: 0, ties: 1, bestMargin: 18 };
  remoteSave.career = { longestWord: 'NOVACULITE', bestBridgeScore: 48, totalWords: 60 };

  win.dispatch('storage', { key: SAVE_STORAGE_KEY, newValue: JSON.stringify(remoteSave) });
  const merged = mgr.getState();
  assert.equal(merged.specimens['AR-GQ-01'].seal, 'field_assayed', 'seal upgrades monotonically to field_assayed');
  assert.deepEqual(merged.specimens['AR-GQ-01'].roots, ['DRUSE', 'QUARTZ'], 'specimen roots union monotonically');
  assert.equal(merged.specimens['AR-TS-02'].seal, 'field_assayed');
  assert.equal(merged.solo_classic['4x4_180s'].bestScore, 42, 'local solo_classic preserved');
  assert.equal(merged.solo_quartz['4x4_180s'].bestScore, 95, 'remote solo_quartz merged');
  assert.deepEqual(merged.rivals.boone, { wins: 2, losses: 0, ties: 1, bestMargin: 18 });
  assert.equal(merged.career.longestWord, 'NOVACULITE');

  // Ensure seal never downgrades even if a later event sends relaxed_study
  const downgradeAttempt = createDefaultSave();
  downgradeAttempt.specimens['AR-GQ-01'] = { count: 1, roots: ['QUARTZ'], seal: 'relaxed_study' };
  const mergedNoDowngrade = mergeSaves(merged, downgradeAttempt);
  assert.equal(mergedNoDowngrade.specimens['AR-GQ-01'].seal, 'field_assayed', 'field_assayed never downgrades');

  // Concurrent Daily Dig flagging: Tab 1 starts 2026-12-02 Daily Dig, Tab 2 also writes to 2026-12-02
  const startRes = mgr.startDailyCheckpoint({ startDate: '2026-12-02', ruleset: 'quartz', nowEpochMs: fakeEpoch });
  assert.equal(startRes.official, true);
  assert.equal(mgr.isConcurrentDailyPractice(), false);

  const tab2State = mgr.getState();
  tab2State.daily_official['2026-12-02'] = {
    score: 77,
    rank: 'crystal_cluster',
    words: 19,
    gridSize: 4,
    durationSec: 180,
    ruleset: 'quartz',
    completedAtEpochMs: fakeEpoch + 5000,
    specimensFound: 1,
  };
  tab2State.dailyInProgress = null;
  win.dispatch('storage', { key: SAVE_STORAGE_KEY, newValue: JSON.stringify(tab2State) });

  assert.equal(mgr.isConcurrentDailyPractice(), true, 'concurrent Daily Dig flagged as Practice (Unranked)');
  assert.ok(events.some((e) => e.type === 'concurrent_daily_flagged' && e.label === PRACTICE_UNRANKED_LABEL));

  // Tab 1 completing its flagged run MUST NOT overwrite Tab 2's official Daily record
  const tab1Complete = mgr.completeDailyRun({
    startDate: '2026-12-02',
    ruleset: 'quartz',
    score: 120,
    rank: 'crown',
    words: 30,
    nowEpochMs: fakeEpoch + 10000,
  });
  assert.equal(tab1Complete.savedAsOfficial, false);
  assert.equal(tab1Complete.practiceUnranked, true);
  assert.equal(mgr.getState().daily_official['2026-12-02'].score, 77, 'Tab 2 official score preserved');

  mgr.detachStorageSync();
  assert.equal(win.listenerCount('storage'), 0);
});

test('W6-S6-01: Daily Dig checkpoints deduct unpaused elapsed time, preserve paused time & handle midnight rollover', () => {
  const backend = makeMockStorage();
  const baseEpoch = 1764680000000;
  const mgr = createStorageManager({ backend, eventTarget: null, nowEpoch: () => baseEpoch });
  mgr.load();

  // Start Pure Classic Daily Dig and flush words + remainingMs while UNPAUSED
  const started = mgr.startDailyCheckpoint({
    startDate: '2026-12-02',
    ruleset: 'classic',
    boardSeed: 'hsg-word-grid:daily:2026-12-02:v1',
    durationMs: 180000,
    nowEpochMs: baseEpoch,
  });
  assert.equal(started.official, true);

  mgr.flushDailyCheckpoint({
    foundWords: ['quartz', 'vein'],
    remainingMs: 120000,
    paused: false,
    nowEpochMs: baseEpoch + 60000,
  });

  // Simulate F5 reload 45s later -> unpaused elapsed time (45s) MUST be deducted and ruleset locked
  const reloaded = createStorageManager({ backend, eventTarget: null, nowEpoch: () => baseEpoch + 105000 });
  reloaded.load();
  const res = reloaded.resolveDailyCheckpointOnLoad('2026-12-02', baseEpoch + 105000);
  assert.equal(res.action, 'resume');
  assert.equal(res.deductedMs, 45000);
  assert.equal(res.checkpoint.remainingMs, 75000);
  assert.equal(res.lockedRuleset, 'classic');
  assert.deepEqual(res.checkpoint.foundWords, ['QUARTZ', 'VEIN']);

  // Backward system-clock jump must NOT grant free extra time
  const backJump = reloaded.resolveDailyCheckpointOnLoad('2026-12-02', baseEpoch + 10000);
  assert.equal(backJump.deductedMs, 0);
  assert.equal(backJump.checkpoint.remainingMs, 120000);

  // Unpaused reload past 0:00.0 routes directly to Assay Workbench
  const expired = reloaded.resolveDailyCheckpointOnLoad('2026-12-02', baseEpoch + 200000);
  assert.equal(expired.action, 'expired_to_assay');
  assert.equal(expired.checkpoint.remainingMs, 0);

  // Paused checkpoint loses ZERO time across reload (safe Pause Save & Exit)
  reloaded.flushDailyCheckpoint({ remainingMs: 75000, paused: true, nowEpochMs: baseEpoch + 105000 });
  const reloadedPaused = createStorageManager({ backend, eventTarget: null, nowEpoch: () => baseEpoch + 165000 });
  reloadedPaused.load();
  const pausedRes = reloadedPaused.resolveDailyCheckpointOnLoad('2026-12-02', baseEpoch + 165000);
  assert.equal(pausedRes.action, 'resume');
  assert.equal(pausedRes.deductedMs, 0, 'paused checkpoint deducts 0ms across reload');
  assert.equal(pausedRes.checkpoint.remainingMs, 75000);

  // Cross-midnight rollover on next calendar day -> stale prior-day checkpoint flagged without spoiling today
  const staleRes = reloadedPaused.resolveDailyCheckpointOnLoad('2026-12-03', baseEpoch + 90000000);
  assert.equal(staleRes.action, 'finalize_stale');
  assert.equal(staleRes.notice, STALE_DAILY_NOTICE);
  assert.equal(staleRes.checkpoint.startDate, '2026-12-02');
});

test('W6-S6-01: OQ-WF6-03 enforces 1 official Daily shot per date across daily_official/daily_classic with single streak', () => {
  const backend = makeMockStorage();
  const mgr = createStorageManager({ backend, eventTarget: null });
  mgr.load();

  // Day 1: official Glowing Quartz shot
  const day1 = mgr.completeDailyRun({
    startDate: '2026-12-02',
    ruleset: 'quartz',
    score: 88,
    rank: 'cathedral_point',
    words: 21,
    specimensFound: 2,
    nowEpochMs: 1000,
  });
  assert.equal(day1.savedAsOfficial, true);
  assert.equal(day1.bucket, 'daily_official');
  assert.deepEqual(day1.streak, { current: 1, best: 1, lastOfficialDate: '2026-12-02' });

  // Same day replay on Pure Classic MUST be Practice (Unranked) and NOT populate daily_classic
  const day1ClassicReplay = mgr.completeDailyRun({
    startDate: '2026-12-02',
    ruleset: 'classic',
    score: 64,
    rank: 'crystal_cluster',
    words: 18,
    nowEpochMs: 2000,
  });
  assert.equal(day1ClassicReplay.savedAsOfficial, false);
  assert.equal(day1ClassicReplay.practiceUnranked, true);
  assert.equal(mgr.getState().daily_classic['2026-12-02'], undefined);
  assert.equal(mgr.getDailyStatus('2026-12-02').isPracticeOnly, true);

  // Day 2: official Pure Classic shot logs strictly to daily_classic & continues SINGLE Daily Streak
  const day2 = mgr.completeDailyRun({
    startDate: '2026-12-03',
    ruleset: 'classic',
    score: 71,
    rank: 'motherlode',
    words: 24,
    nowEpochMs: 86401000,
  });
  assert.equal(day2.savedAsOfficial, true);
  assert.equal(day2.bucket, 'daily_classic');
  assert.equal(mgr.getState().daily_official['2026-12-03'], undefined);
  assert.equal(mgr.getState().daily_classic['2026-12-03'].score, 71);
  assert.deepEqual(day2.streak, { current: 2, best: 2, lastOfficialDate: '2026-12-03' });

  // Same-day Day 2 replay on Glowing Quartz is Practice (Unranked)
  const day2QuartzReplay = mgr.startDailyCheckpoint({ startDate: '2026-12-03', ruleset: 'quartz' });
  assert.equal(day2QuartzReplay.official, false);
  assert.equal(day2QuartzReplay.practiceUnranked, true);

  // Day 4 (skipped Day 3): streak resets current=1 while preserving best=2
  const day4 = mgr.completeDailyRun({
    startDate: '2026-12-05',
    ruleset: 'quartz',
    score: 55,
    rank: 'quartz_seam',
    words: 15,
    nowEpochMs: 259201000,
  });
  assert.deepEqual(day4.streak, { current: 1, best: 2, lastOfficialDate: '2026-12-05' });

  // Solo Glowing Quartz and Solo Pure Classic ledgers stay strictly segregated (CD-WF1-10)
  mgr.recordSoloRound({ gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 110, rank: 'crown', wordCount: 28 });
  mgr.recordSoloRound({ gridSize: 4, durationSec: 180, ruleset: 'classic', score: 62, rank: 'crystal_cluster', wordCount: 20 });
  const st = mgr.getState();
  assert.equal(st.solo_quartz['4x4_180s'].bestScore, 110);
  assert.equal(st.solo_classic['4x4_180s'].bestScore, 62);
  assert.equal(addLocalCalendarDays('2026-02-28', 1), '2026-03-01');
  assert.match(getLocalDateString(new Date(2026, 11, 2)), /^2026-12-02$/);
});

test('W6-S6-01: corrupt JSON repairs cleanly and sanitizer clamps NaN/out-of-range/invalid fields', () => {
  const backend = makeMockStorage({ [SAVE_STORAGE_KEY]: '{not valid json!!!' });
  const mgr = createStorageManager({ backend, eventTarget: null });
  const res = mgr.load();
  assert.equal(res.repairedFromCorruption, true);
  assert.equal(res.persisted, true);
  assert.equal(res.state.schemaVersion, 1);
  assert.doesNotThrow(() => JSON.parse(backend.raw(SAVE_STORAGE_KEY)));

  const dirty = sanitizeSave({
    schemaVersion: 1,
    daily_quartz: { '2026-12-02': { score: 10 } },
    solo_quartz: {
      '4x4_180s': { bestScore: -50, bestRank: 'invalid_rank', bestWordCount: NaN, roundsPlayed: Infinity },
      '9x9_999s': { bestScore: 100 },
    },
    daily_official: {
      '2026-02-30': { score: 99 },
      '2026-12-02': { score: 45, rank: 'pebble', words: 12, completedAtEpochMs: 500 },
    },
    daily_classic: {
      '2026-12-02': { score: 88, rank: 'crown', words: 20, completedAtEpochMs: 900 },
    },
    dailyStreak: { current: -3, best: NaN, lastOfficialDate: 'not-a-date' },
    rivals: {
      boone: { wins: -2, losses: 3.9, ties: NaN, bestMargin: -4 },
      unknownRival: { wins: 99 },
    },
    relaxed: { completedTrays: -1, bestHarvestPct: 145 },
    specimens: {
      'AR-GQ-01': { count: 0, roots: ['quartz', 'QUARTZ', 42, 'bad word!'], seal: 'bogus_seal' },
    },
    career: { longestWord: '123', bestBridgeScore: -5, totalWords: NaN },
    settings: {
      audio: { muted: 'yes', sfxVolume: 5, musicVolume: -2 },
      motion: 'turbo',
      contrast: 'neon',
      uiScale: 9.5,
      tapOnly: 1,
      handedness: 'ambidextrous',
    },
  });

  assert.equal(Object.prototype.hasOwnProperty.call(dirty, 'daily_quartz'), false);
  assert.equal(dirty.solo_quartz['9x9_999s'], undefined);
  assert.deepEqual(dirty.solo_quartz['4x4_180s'], { bestScore: 0, bestRank: null, bestWordCount: 0, roundsPlayed: 0 });
  assert.equal(dirty.daily_official['2026-02-30'], undefined);
  assert.equal(dirty.daily_official['2026-12-02'].score, 45);
  assert.equal(dirty.daily_classic['2026-12-02'], undefined, 'sanitizer enforces 1 official daily per date (earlier timestamp wins)');
  assert.deepEqual(dirty.dailyStreak, { current: 1, best: 1, lastOfficialDate: '2026-12-02' }, 'W6-P-N02: v1 recovery reconciles streak from surviving verified official bucket');
  assert.deepEqual(
    sanitizeSave({ schemaVersion: 1, dailyStreak: { current: -3, best: NaN, lastOfficialDate: 'not-a-date' } }).dailyStreak,
    { current: 0, best: 0, lastOfficialDate: null },
    'invalid dailyStreak without verified dates clamps to zero/null',
  );
  assert.equal(dirty.rivals.unknownRival, undefined);
  assert.deepEqual(dirty.rivals.boone, { wins: 0, losses: 3, ties: 0, bestMargin: -4 });
  assert.deepEqual(dirty.relaxed, { completedTrays: 0, bestHarvestPct: 100 });
  assert.deepEqual(dirty.specimens['AR-GQ-01'], { count: 1, roots: ['QUARTZ'], seal: 'relaxed_study' });
  assert.deepEqual(dirty.career, { longestWord: '', bestBridgeScore: 0, totalWords: 0 });
  assert.equal(dirty.settings.audio.sfxVolume, 1);
  assert.equal(dirty.settings.audio.musicVolume, 0);
  assert.equal(dirty.settings.motion, 'auto');
  assert.equal(dirty.settings.contrast, 'standard');
  assert.equal(dirty.settings.uiScale, 1.0);
  assert.equal(dirty.settings.handedness, 'right');
});

test('W6-S6-01: SecurityError and QuotaExceededError fall back cleanly to stateless in-memory play', () => {
  // SecurityError on getItem/setItem
  const secErr = Object.assign(new Error('Access denied'), { name: 'SecurityError' });
  const lockedBackend = {
    getItem() { throw secErr; },
    setItem() { throw secErr; },
  };
  const mgrSec = createStorageManager({ backend: lockedBackend, eventTarget: null });
  const loadSec = mgrSec.load();
  assert.equal(loadSec.ok, true);
  assert.equal(loadSec.storageAvailable, false);
  assert.equal(mgrSec.canPersist(), false);
  assert.equal(mgrSec.getStatus().statelessReason, 'SecurityError');

  // Full in-memory gameplay works without throwing
  const soloRes = mgrSec.recordSoloRound({ gridSize: 5, durationSec: 300, ruleset: 'quartz', score: 92, rank: 'motherlode', wordCount: 26 });
  assert.equal(soloRes.persisted, false);
  assert.equal(mgrSec.getState().solo_quartz['5x5_300s'].bestScore, 92);
  mgrSec.recordSpecimenDiscovery({ cardId: 'AR-VH-01', rootWord: 'sluice', isRelaxed: false });
  assert.equal(mgrSec.getState().specimens['AR-VH-01'].seal, 'field_assayed');

  // QuotaExceededError on setItem after successful load
  const quotaErr = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
  const quotaBackend = {
    getItem() { return null; },
    setItem() { throw quotaErr; },
  };
  const notices = [];
  const mgrQuota = createStorageManager({ backend: quotaBackend, eventTarget: null });
  mgrQuota.subscribe((ev) => notices.push(ev));
  mgrQuota.load();
  assert.equal(mgrQuota.isStorageAvailable(), true);
  const saveRes = mgrQuota.updateSettings({ tapOnly: true });
  assert.equal(saveRes.ok, false);
  assert.equal(saveRes.reason, 'QuotaExceededError');
  assert.equal(mgrQuota.isStorageAvailable(), false);
  assert.equal(mgrQuota.getState().settings.tapOnly, true, 'in-memory setting still applies');
  assert.ok(notices.some((n) => n.type === 'storage_unavailable' && n.reason === 'QuotaExceededError'));
});

test('W5-OD-03: settings.cubeOrientation defaults to auto, migrates Wave-4 v1 saves losslessly, sanitizes & syncs', () => {
  assert.deepEqual(CUBE_ORIENTATION.modes, ['auto', 'aligned', 'random']);
  assert.equal(CUBE_ORIENTATION.defaultMode, 'auto');
  assert.deepEqual(CUBE_ORIENTATION.anglesDeg, [0, 90, 180, 270]);
  assert.deepEqual(CUBE_ORIENTATION.ambiguousLetters, ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X']);
  assert.deepEqual(CUBE_ORIENTATION.autoAlignedModes, ['relaxed']);
  assert.deepEqual(CUBE_ORIENTATION.autoAlignedRivals, ['boone']);

  const def = createDefaultSave();
  assert.equal(def.schemaVersion, 1);
  assert.equal(def.settings.cubeOrientation, 'auto');

  // Pre-Wave-5 v1 save (missing settings.cubeOrientation) migrates 100% losslessly
  const wave4Save = {
    schemaVersion: 1,
    solo_quartz: { '4x4_180s': { bestScore: 124, bestRank: 'motherlode', bestWordCount: 29, roundsPlayed: 4 } },
    solo_classic: { '5x5_180s': { bestScore: 76, bestRank: 'cathedral_point', bestWordCount: 22, roundsPlayed: 2 } },
    daily_official: {
      '2026-12-02': { score: 98, rank: 'cathedral_point', words: 24, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1764680000000, specimensFound: 2 },
    },
    daily_classic: {},
    dailyStreak: { current: 3, best: 5, lastOfficialDate: '2026-12-02' },
    dailyInProgress: null,
    rivals: {
      boone: { wins: 2, losses: 0, ties: 0, bestMargin: 28 },
      holloway: { wins: 1, losses: 1, ties: 1, bestMargin: 12 },
      vance: { wins: 0, losses: 1, ties: 0, bestMargin: -9 },
      mercer: { wins: 0, losses: 0, ties: 0, bestMargin: null },
    },
    relaxed: { completedTrays: 2, bestHarvestPct: 68 },
    specimens: { 'AR-GQ-01': { count: 2, roots: ['CRYSTAL', 'QUARTZ'], seal: 'field_assayed' } },
    career: { longestWord: 'NOVACULITE', bestBridgeScore: 48, totalWords: 112 },
    onboarding: { roundsCompleted: 8, round1CueDismissed: true, hasUsedRotate: true, rivalRuleSeen: true, hasUnlockedSpecimen: true },
    settings: {
      audio: { muted: false, sfxVolume: 0.75, musicVolume: 0.4 },
      motion: 'full',
      contrast: 'high',
      uiScale: 1.15,
      tapOnly: true,
      handedness: 'left',
      controls: { rotateCcw: '[', rotateCw: ']', mute: 'Alt+M' },
    },
  };

  const backend = makeMockStorage({ [SAVE_STORAGE_KEY]: JSON.stringify(wave4Save) });
  const mgr = createStorageManager({ backend, eventTarget: null });
  const loaded = mgr.load();
  assert.equal(loaded.repairedFromCorruption, false);
  assert.equal(loaded.newerVersionBlocked, false);
  assert.equal(loaded.state.schemaVersion, 1);
  assert.equal(loaded.state.settings.cubeOrientation, 'auto', 'missing cubeOrientation migrates to auto');
  assert.deepEqual(loaded.state.solo_quartz, wave4Save.solo_quartz);
  assert.deepEqual(loaded.state.solo_classic, wave4Save.solo_classic);
  assert.deepEqual(loaded.state.daily_official, wave4Save.daily_official);
  assert.deepEqual(loaded.state.dailyStreak, wave4Save.dailyStreak);
  assert.deepEqual(loaded.state.rivals, wave4Save.rivals);
  assert.deepEqual(loaded.state.relaxed, wave4Save.relaxed);
  assert.deepEqual(loaded.state.specimens, wave4Save.specimens);
  assert.deepEqual(loaded.state.career, wave4Save.career);
  assert.deepEqual(loaded.state.onboarding, wave4Save.onboarding);
  assert.equal(loaded.state.settings.handedness, 'left');
  assert.equal(loaded.state.settings.uiScale, 1.15);

  // Update, persist, reload, sanitize invalid values, two-tab merge & reset
  mgr.updateSettings({ cubeOrientation: 'aligned' });
  assert.equal(mgr.getState().settings.cubeOrientation, 'aligned');
  const mgr2 = createStorageManager({ backend, eventTarget: null });
  mgr2.load();
  assert.equal(mgr2.getState().settings.cubeOrientation, 'aligned');

  mgr2.updateSettings({ cubeOrientation: 'random' });
  assert.equal(mgr2.getState().settings.cubeOrientation, 'random');

  const dirty = sanitizeSave({ schemaVersion: 1, settings: { cubeOrientation: 'diagonal-chaos' } });
  assert.equal(dirty.settings.cubeOrientation, 'auto');

  const merged = mergeSaves(mgr.getState(), mgr2.getState());
  assert.equal(merged.settings.cubeOrientation, 'random');

  mgr2.resetSave();
  assert.equal(mgr2.getState().settings.cubeOrientation, 'auto');
});

// ── W5-OD-01A / W6-S6-02: Vendored MIT Three.js r186, Tree-Shaken three-lib.js & Portal Hygiene ──
test('W5-OD-01A: vendored MIT Three.js r186, tree-shaken src/js/three-lib.js, OD-W4-01 budgets & attribution', async () => {
  // 1. Vendored MIT Three.js r186 build-only sources in tools/vendor/three/ & runtime license in vendor/three/ (W6-S6-02, CD-WF6-13)
  for (const rel of ['vendor/three/LICENSE', 'tools/vendor/three/three.core.js', 'tools/vendor/three/three.module.js', 'data/LICENSES/Three-MIT.txt']) {
    const full = path.join(root, rel);
    assert.equal(fs.existsSync(full), true, `${rel} must exist`);
  }
  for (const dead of ['vendor/three/three.core.js', 'vendor/three/three.module.js']) {
    assert.equal(fs.existsSync(path.join(root, dead)), false, `${dead} must not ship inside portal-synced vendor/ (CD-WF6-13)`);
  }
  const lic = fs.readFileSync(path.join(root, 'vendor/three/LICENSE'), 'utf8');
  assert.ok(lic.includes('The MIT License') && lic.includes('three.js authors'), 'vendor/three/LICENSE has MIT header');

  // 2. Tree-shaken src/js/three-lib.js exports every THREE_EXPORTS symbol with zero imports / URLs
  const { THREE_EXPORTS, stripShaderCommentUrls } = await import('../tools/build-three.mjs');
  const { THREE } = await import('../src/js/three-lib.js');
  for (const name of THREE_EXPORTS) {
    assert.ok(THREE[name] !== undefined, `THREE.${name} must be exported by src/js/three-lib.js`);
  }
  const libSrc = fs.readFileSync(path.join(root, 'src/js/three-lib.js'), 'utf8');
  assert.ok(libSrc.includes('export const THREE = __THREE;'));
  assert.equal(/^\s*import\b/m.test(libSrc), false, 'src/js/three-lib.js must have zero import statements');
  assert.equal(/^\s*export\s+\*/m.test(libSrc), false, 'src/js/three-lib.js must have zero export *');
  assert.equal(/https?:\/\//i.test(libSrc), false, 'src/js/three-lib.js must contain zero http(s):// URLs');

  // Verify URL sanitizer helper directly
  assert.equal(stripShaderCommentUrls('a\n\t// https://jcgt.org/published/0007/04/01/\nb'), 'a\n\nb');
  assert.equal(
    stripShaderCommentUrls('document.createElementNS("http://www.w3.org/1999/xhtml",t)'),
    'document.createElement(t)',
  );

  // 3. OD-W6-01 budgets (superseding OD-W5-01) & attribution in SAMPLES.md and About (src/index.html)
  assert.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 2400 * 1024);
  assert.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 950 * 1024);
  const samples = fs.readFileSync(path.join(root, 'SAMPLES.md'), 'utf8');
  assert.ok(samples.includes('Three.js r186') && samples.includes('MIT License'), 'SAMPLES.md cites Three.js r186 MIT');
  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  assert.ok(html.includes('id="about-three-credit"') && html.includes('Three.js r186'), 'About screen cites Three.js r186 MIT');
});

// ── W6-BL-03 (OD-W5-02): Visual Quality Tiers Config, Resolution & Lossless v1 Persistence ──
test('W6-BL-03: GRAPHICS_QUALITY config, URL parser, Auto/Ultra/High/2.5D resolution & lossless v1 persistence', () => {
  // 1. Canonical config constants
  assert.deepEqual(GRAPHICS_QUALITY.modes, ['auto', 'ultra', 'high', '25d']);
  assert.equal(GRAPHICS_QUALITY.defaultMode, 'auto');
  assert.deepEqual(GRAPHICS_QUALITY.resolvedTiers, ['ultra', 'high', '25d']);
  assert.equal(GRAPHICS_QUALITY.ultraMinViewportPx, 768);
  assert.equal(CONFIG.GRAPHICS_QUALITY, GRAPHICS_QUALITY);

  // 2. Normalizer & URL query parser
  assert.equal(normalizeGraphicsQualityMode('ultra'), 'ultra');
  assert.equal(normalizeGraphicsQualityMode('HIGH'), 'high');
  assert.equal(normalizeGraphicsQualityMode('2.5D'), '25d');
  assert.equal(normalizeGraphicsQualityMode('canvas25d'), '25d');
  assert.equal(normalizeGraphicsQualityMode('nonsense'), 'auto');

  assert.equal(parseGraphicsQualityQuery('?quality=ultra'), 'ultra');
  assert.equal(parseGraphicsQualityQuery('?art=0&quality=HIGH&foo=1'), 'high');
  assert.equal(parseGraphicsQualityQuery('?quality=25d'), '25d');
  assert.equal(parseGraphicsQualityQuery('?quality=2.5d'), '25d');
  assert.equal(parseGraphicsQualityQuery('?quality=auto'), 'auto');
  assert.equal(parseGraphicsQualityQuery('?quality=invalid'), null);
  assert.equal(parseGraphicsQualityQuery('?gl=0'), null);

  // 3. Resolution precedence: ?quality= -> ?gl=0 -> user setting -> Auto (desktop GPU >=768 Ultra, mobile/tablet High, software/watchdog 2.5D)
  const autoDesk = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: true, viewportWidth: 1280, viewportHeight: 800, coarsePointer: false });
  assert.equal(autoDesk.rendererType, 'webgl3d');
  assert.equal(autoDesk.qualityTier, 'ultra');

  const autoEdge768 = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: true, viewportWidth: 768, viewportHeight: 700, coarsePointer: false });
  assert.equal(autoEdge768.qualityTier, 'ultra');

  const autoMob = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: true, viewportWidth: 390, viewportHeight: 844, coarsePointer: true });
  assert.equal(autoMob.rendererType, 'webgl3d');
  assert.equal(autoMob.qualityTier, 'high');

  const autoTablet = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: true, viewportWidth: 768, viewportHeight: 1024, coarsePointer: true });
  assert.equal(autoTablet.qualityTier, 'high', 'Touch tablet hardware GPU defaults to High under Auto');

  const autoCompactLand = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: true, viewportWidth: 812, viewportHeight: 375, coarsePointer: false });
  assert.equal(autoCompactLand.qualityTier, 'high', 'Compact mobile landscape <= 500dvh defaults to High under Auto');

  const autoSw = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: false, viewportWidth: 1280, viewportHeight: 800 });
  assert.equal(autoSw.rendererType, 'canvas25d');
  assert.equal(autoSw.qualityTier, '25d');

  const autoWatchdog = resolveGraphicsQualityPlan({ setting: 'auto', hasHardwareGpu: true, viewportWidth: 1280, viewportHeight: 800, watchdogDowngraded: true });
  assert.equal(autoWatchdog.rendererType, 'canvas25d');
  assert.equal(autoWatchdog.qualityTier, '25d');
  assert.equal(autoWatchdog.fallbackReason, 'slow_frames');

  // URL ?quality= overrides persisted setting until explicit user switch
  const qHigh = resolveGraphicsQualityPlan({ setting: 'ultra', queryQuality: 'high', hasHardwareGpu: true, viewportWidth: 1280 });
  assert.equal(qHigh.rendererType, 'webgl3d');
  assert.equal(qHigh.qualityTier, 'high');
  assert.equal(qHigh.source, 'query_quality');

  const q25d = resolveGraphicsQualityPlan({ setting: 'ultra', queryQuality: '25d', hasHardwareGpu: true, viewportWidth: 1280 });
  assert.equal(q25d.rendererType, 'canvas25d');
  assert.equal(q25d.qualityTier, '25d');

  const qGl0 = resolveGraphicsQualityPlan({ setting: 'ultra', queryGlOff: true, hasHardwareGpu: true, viewportWidth: 1280 });
  assert.equal(qGl0.rendererType, 'canvas25d');
  assert.equal(qGl0.fallbackReason, 'off', '?gl=0 preserves fallbackReason === "off"');

  const userAfterQuery = resolveGraphicsQualityPlan({ setting: 'ultra', queryQuality: '25d', explicitUserSwitch: true, hasHardwareGpu: true, viewportWidth: 1280 });
  assert.equal(userAfterQuery.rendererType, 'webgl3d');
  assert.equal(userAfterQuery.qualityTier, 'ultra', 'explicit user switch supersedes initial URL query');

  // 4. Default save + lossless Wave 4/5 v1 migration + sanitization + two-tab merge + OD1 pre-write guard
  const def = createDefaultSave();
  assert.equal(def.schemaVersion, 1);
  assert.equal(def.settings.graphicsQuality, 'auto');

  const wave5Save = {
    schemaVersion: 1,
    solo_quartz: { '5x5_180s': { bestScore: 164, bestRank: 'crown', bestWordCount: 34, roundsPlayed: 6 } },
    solo_classic: {},
    daily_official: {
      '2026-12-03': { score: 108, rank: 'motherlode', words: 25, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1764770000000, specimensFound: 1 },
    },
    daily_classic: {},
    dailyStreak: { current: 4, best: 6, lastOfficialDate: '2026-12-03' },
    dailyInProgress: null,
    rivals: {
      boone: { wins: 3, losses: 0, ties: 0, bestMargin: 32 },
      holloway: { wins: 2, losses: 1, ties: 0, bestMargin: 18 },
      vance: { wins: 1, losses: 2, ties: 0, bestMargin: 9 },
      mercer: { wins: 0, losses: 1, ties: 1, bestMargin: 0 },
    },
    relaxed: { completedTrays: 3, bestHarvestPct: 74 },
    specimens: { 'AR-GQ-01': { count: 3, roots: ['CRYSTAL', 'QUARTZ'], seal: 'field_assayed' } },
    career: { longestWord: 'NOVACULITE', bestBridgeScore: 54, totalWords: 145 },
    onboarding: { roundsCompleted: 12, round1CueDismissed: true, hasUsedRotate: true, rivalRuleSeen: true, hasUnlockedSpecimen: true },
    settings: {
      audio: { muted: false, sfxVolume: 0.8, musicVolume: 0.5 },
      motion: 'full',
      contrast: 'standard',
      uiScale: 1.0,
      tapOnly: false,
      handedness: 'right',
      cubeOrientation: 'random',
      controls: { rotateCcw: '[', rotateCw: ']', mute: 'Alt+M' },
    },
  };

  const backend = makeMockStorage({ [SAVE_STORAGE_KEY]: JSON.stringify(wave5Save) });
  const mgr = createStorageManager({ backend, eventTarget: null });
  const loaded = mgr.load();
  assert.equal(loaded.repairedFromCorruption, false);
  assert.equal(loaded.newerVersionBlocked, false);
  assert.equal(loaded.state.settings.graphicsQuality, 'auto', 'Wave 5 v1 save migrates losslessly to graphicsQuality: "auto"');
  assert.equal(loaded.state.settings.cubeOrientation, 'random');
  assert.deepEqual(loaded.state.solo_quartz, wave5Save.solo_quartz);
  assert.deepEqual(loaded.state.specimens, wave5Save.specimens);

  for (const mode of ['ultra', 'high', '25d', 'auto']) {
    mgr.updateSettings({ graphicsQuality: mode });
    assert.equal(mgr.getState().settings.graphicsQuality, mode);
    const reloaded = createStorageManager({ backend, eventTarget: null });
    reloaded.load();
    assert.equal(reloaded.getState().settings.graphicsQuality, mode, `graphicsQuality="${mode}" persists across reload`);
  }

  const dirty = sanitizeSave({ schemaVersion: 1, settings: { graphicsQuality: 'raytraced-8k' } });
  assert.equal(dirty.settings.graphicsQuality, 'auto', 'invalid graphicsQuality sanitizes back to auto');

  mgr.updateSettings({ graphicsQuality: 'high' });
  const otherTab = createDefaultSave();
  otherTab.settings.graphicsQuality = '25d';
  const merged = mergeSaves(mgr.getState(), otherTab);
  assert.equal(merged.settings.graphicsQuality, '25d', 'two-tab merge propagates remote graphicsQuality');

  // Owner Decision 1: newer schemaVersion > 1 must NEVER be overwritten by graphicsQuality update
  const newerRaw = JSON.stringify({ schemaVersion: 2, futureFeature: true, settings: { graphicsQuality: 'ultra' } });
  const od1Backend = makeMockStorage({ [SAVE_STORAGE_KEY]: newerRaw });
  const od1Mgr = createStorageManager({ backend: od1Backend, eventTarget: null });
  od1Mgr.load();
  assert.equal(od1Mgr.isNewerVersionBlocked(), true);
  const writeAttempt = od1Mgr.updateSettings({ graphicsQuality: 'high' });
  assert.equal(writeAttempt.ok, false);
  assert.equal(writeAttempt.reason, 'newer_version_blocked');
  assert.equal(od1Mgr.getState().settings.graphicsQuality, 'high', 'in-memory visit setting still updates cleanly under OD1');
  assert.equal(od1Backend.getItem(SAVE_STORAGE_KEY), newerRaw, 'v2 save remains untouched byte-for-byte');

  // Reset restores default 'auto'
  mgr.resetSave();
  assert.equal(mgr.getState().settings.graphicsQuality, 'auto');
});

test('W6-S3-02: dailyInProgress persists sanitized claimedPaths, stays backward-compatible with legacy foundWords & merges two tabs cleanly', () => {
  const backend = makeMockStorage();
  const baseEpoch = 1775228400000; // 2026-04-03T15:00:00Z
  const mgr = createStorageManager({ backend, eventTarget: null, nowEpoch: () => baseEpoch });
  mgr.load();

  mgr.startDailyCheckpoint({
    startDate: '2026-04-03',
    ruleset: 'quartz',
    boardSeed: 'hsg-word-grid:daily:2026-04-03:v1',
    durationMs: 180000,
    nowEpochMs: baseEpoch,
  });
  assert.deepEqual(mgr.getState().dailyInProgress.claimedPaths, []);

  // Persist exact traced path + reject malformed/duplicate/out-of-bounds paths
  mgr.flushDailyCheckpoint({
    claimedPaths: [
      { word: 'snares', path: [1, 5, 10, 6, 7, 11] },
      { word: 'SNARES', path: [0, 1, 2, 3, 4, 5] }, // duplicate word ignored (first claimed path wins!)
      { word: 'BADCELL', path: [0, 1, 99] }, // out-of-bounds cell index rejected
      { word: 'DUPCELL', path: [1, 2, 1] }, // self-overlapping cell rejected
      { word: 'SHORT', path: [0] }, // <2 cells rejected
    ],
    remainingMs: 145000,
    paused: false,
    nowEpochMs: baseEpoch + 35000,
  });

  const cp = mgr.getState().dailyInProgress;
  assert.deepEqual(cp.claimedPaths, [{ word: 'SNARES', path: [1, 5, 10, 6, 7, 11] }]);
  assert.deepEqual(cp.foundWords, ['SNARES'], 'foundWords stays populated in sync for backward compatibility');

  // Reloading after 40s unpaused deducts 40s AND preserves exact claimedPaths
  const reloaded = createStorageManager({ backend, eventTarget: null, nowEpoch: () => baseEpoch + 75000 });
  reloaded.load();
  const res = reloaded.resolveDailyCheckpointOnLoad('2026-04-03', baseEpoch + 75000);
  assert.equal(res.action, 'resume');
  assert.equal(res.deductedMs, 40000);
  assert.equal(res.checkpoint.remainingMs, 105000);
  assert.deepEqual(res.checkpoint.claimedPaths, [{ word: 'SNARES', path: [1, 5, 10, 6, 7, 11] }]);

  // Resuming via startDailyCheckpoint persists the deducted remainingMs immediately
  reloaded.startDailyCheckpoint({
    startDate: '2026-04-03',
    ruleset: 'quartz',
    durationMs: res.checkpoint.remainingMs,
    nowEpochMs: baseEpoch + 75000,
  });
  assert.equal(reloaded.getState().dailyInProgress.remainingMs, 105000);

  // Legacy checkpoint with ONLY foundWords (no claimedPaths) sanitizes losslessly
  const legacySanitized = sanitizeSave({
    schemaVersion: 1,
    dailyInProgress: {
      startDate: '2026-04-03',
      ruleset: 'quartz',
      boardSeed: 'hsg-word-grid:daily:2026-04-03:v1',
      foundWords: ['QUARTZ', 'PINE'],
      remainingMs: 120000,
      lastSavedEpochMs: baseEpoch,
      paused: true,
    },
  });
  assert.deepEqual(legacySanitized.dailyInProgress.foundWords, ['QUARTZ', 'PINE']);
  assert.deepEqual(legacySanitized.dailyInProgress.claimedPaths, []);

  // Two-tab merge keeps earlier tab's exact path for overlapping word & unions distinct words
  const tabA = sanitizeSave({
    schemaVersion: 1,
    dailyInProgress: {
      startDate: '2026-04-03',
      ruleset: 'quartz',
      foundWords: ['SNARES'],
      claimedPaths: [{ word: 'SNARES', path: [1, 5, 10, 6, 7, 11] }],
      remainingMs: 130000,
      lastSavedEpochMs: baseEpoch + 10000,
      paused: false,
    },
  });
  const tabB = sanitizeSave({
    schemaVersion: 1,
    dailyInProgress: {
      startDate: '2026-04-03',
      ruleset: 'quartz',
      foundWords: ['SNARES', 'QUARTZ'],
      claimedPaths: [
        { word: 'SNARES', path: [2, 6, 11, 7, 8, 12] },
        { word: 'QUARTZ', path: [0, 1, 2, 3, 4] },
      ],
      remainingMs: 110000,
      lastSavedEpochMs: baseEpoch + 30000,
      paused: false,
    },
  });
  const merged = mergeSaves(tabA, tabB);
  assert.deepEqual(merged.dailyInProgress.claimedPaths, [
    { word: 'SNARES', path: [1, 5, 10, 6, 7, 11] },
    { word: 'QUARTZ', path: [0, 1, 2, 3, 4] },
  ]);
  assert.equal(merged.dailyInProgress.remainingMs, 110000);
});

// ── W6-S6-02: Portal Deploy Hygiene (No Dead >10 KB JS in vendor/) ──────────
test('W6-S6-02: portal-synced vendor/ excludes build-only Three.js JS and check-pipeline rejects unreferenced vendor JS > 10 KB', async () => {
  const os = await import('node:os');
  const { checkVendorUnreferencedJs, VENDOR_UNREFERENCED_JS_MAX_BYTES } = await import('../tools/check-pipeline.mjs');
  const { buildThreeLib } = await import('../tools/build-three.mjs');

  assert.equal(VENDOR_UNREFERENCED_JS_MAX_BYTES, 10 * 1024);

  // Runtime vendor/ contains only font-heading.css, OFL.txt, and three/LICENSE (zero dead Three.js sources)
  assert.deepEqual(checkVendorUnreferencedJs(root), [], 'repo vendor/ has zero unreferenced JS > 10 KB');
  const vendorWalk = (dir, out = []) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) vendorWalk(full, out);
      else if (ent.isFile()) out.push(path.relative(path.join(root, 'vendor'), full).replace(/\\/g, '/'));
    }
    return out.sort();
  };
  assert.deepEqual(vendorWalk(path.join(root, 'vendor')), ['OFL.txt', 'font-heading.css', 'three/LICENSE']);

  // tools/build-three.mjs resolves tools/vendor/three/three.module.js cleanly in dry-run mode
  const dry = await buildThreeLib({ rootDir: root, dryRun: true });
  assert.equal(dry.ok, true);
  assert.ok(dry.bytes > 100 * 1024, `buildThreeLib dryRun produced valid bundle (${dry.bytes} B)`);

  // Guard check: an unreferenced > 10 KB .js dropped into vendor/ MUST fail checkVendorUnreferencedJs()
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-wg-vendor-guard-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'vendor', 'three'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'src', 'js'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'src', 'index.html'), '<!doctype html><html></html>', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'src', 'js', 'app.js'), 'const x = "vendor/used-lib.js";', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'vendor', 'used-lib.js'), 'a'.repeat(12 * 1024), 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'vendor', 'tiny-helper.js'), 'b'.repeat(2 * 1024), 'utf8');
    assert.deepEqual(checkVendorUnreferencedJs(tmpRoot), [], 'referenced >10 KB and tiny <=10 KB JS pass');

    fs.writeFileSync(path.join(tmpRoot, 'vendor', 'three', 'dead-bundle.js'), 'c'.repeat(11 * 1024), 'utf8');
    const errs = checkVendorUnreferencedJs(tmpRoot);
    assert.equal(errs.length, 1, 'unreferenced >10 KB JS inside vendor/ triggers guard failure');
    assert.ok(errs[0].includes('vendor/three/dead-bundle.js'), `error names offending file (${errs[0]})`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('recentBoards ring buffer: lossless v1 migration, uint32 sanitization, 128 cap, two-tab merge & OD1 read-only safety', () => {
  assert.equal(RECENT_BOARDS_LIMIT, 128);
  const def = createDefaultSave();
  assert.deepEqual(def.recentBoards, { layouts: [], letterSets: [] });

  // Legacy v1 save without recentBoards migrates losslessly
  const migrated = sanitizeSave({ schemaVersion: 1, solo_quartz: {} });
  assert.deepEqual(migrated.recentBoards, { layouts: [], letterSets: [] });

  // Sanitizer rejects invalid entries, deduplicates keeping most recent order, and enforces 128 cap
  const overfill = Array.from({ length: 150 }, (_, i) => i + 1);
  const dirty = sanitizeSave({
    schemaVersion: 1,
    recentBoards: {
      layouts: [-1, 1.5, NaN, 'abc', 0x100000000, 10, 20, 10, ...overfill],
      letterSets: [5, 6, 5, 7],
    },
  });
  assert.equal(dirty.recentBoards.layouts.length, RECENT_BOARDS_LIMIT);
  assert.equal(dirty.recentBoards.layouts[0], 23);
  assert.equal(dirty.recentBoards.layouts.at(-1), 150);
  assert.deepEqual(dirty.recentBoards.letterSets, [6, 5, 7]);

  // Persistence across reload & two-tab merge
  const backend = makeMockStorage();
  const mgr = createStorageManager({ backend, eventTarget: null });
  mgr.load();
  const r1 = mgr.recordRecentBoard({ layoutHash: 111, letterSetHash: 222 });
  assert.equal(r1.ok, true);
  assert.equal(r1.persisted, true);
  mgr.recordRecentBoard({ layoutHash: 333, letterSetHash: 444 });

  const reloaded = createStorageManager({ backend, eventTarget: null });
  reloaded.load();
  assert.deepEqual(reloaded.getRecentBoards(), { layouts: [111, 333], letterSets: [222, 444] });

  const otherTab = createDefaultSave();
  otherTab.recentBoards = { layouts: [333, 555], letterSets: [444, 666] };
  const merged = mergeSaves(reloaded.getState(), otherTab);
  assert.deepEqual(merged.recentBoards, { layouts: [111, 333, 555], letterSets: [222, 444, 666] });

  // Owner Decision 1: newer schemaVersion > 1 blocks persist while still updating in-memory recentBoards
  const futureRaw = JSON.stringify({ schemaVersion: 2, keep: 'exact' });
  const od1Backend = makeMockStorage({ [SAVE_STORAGE_KEY]: futureRaw });
  const od1Mgr = createStorageManager({ backend: od1Backend, eventTarget: null });
  od1Mgr.load();
  const od1Rec = od1Mgr.recordRecentBoard({ layoutHash: 999, letterSetHash: 888 });
  assert.equal(od1Rec.ok, true);
  assert.equal(od1Rec.persisted, false);
  assert.deepEqual(od1Mgr.getRecentBoards(), { layouts: [999], letterSets: [888] });
  assert.equal(od1Backend.setCalls, 0);
  assert.equal(od1Backend.raw(SAVE_STORAGE_KEY), futureRaw);
});

test('W1-P-N02: checkpoint identity outranks face, rule, storage events and timestamps', () => {
  const backend = makeMockStorage();
  const tab = () => {
    const m = createStorageManager({ backend, eventTarget: null });
    m.load(); return m;
  };
  const a = tab(), initial = {
    mode: 'relaxed', ruleset: 'quartz', faces: [...'ABCDEFGHIJKLMNOP'],
    gridSize: 4, boardSeed: 3, glintsLeft: 0, rotation: 3, paused: true,
  };
  const parked = a.saveActiveRun(initial).activeRun;
  assert.equal(parked.glintsLeft, 0);
  for (const legacy of [null, undefined]) {
    assert.equal(sanitizeSave({ activeRun: { ...initial, glintsLeft: legacy } }).activeRun.glintsLeft, 3);
  }
  const b = tab(), event = { key: SAVE_STORAGE_KEY, newValue: backend.getItem(SAVE_STORAGE_KEY) };
  const next = b.saveActiveRun({ ...initial, ruleset: 'classic', glintsLeft: 2 }, { expected: parked }).activeRun;
  assert.ok(next.attemptId && next.attemptId !== parked.attemptId);
  a.clearActiveRun(parked);
  a.updateSettings({ handedness: 'left' });
  assert.deepEqual(tab().getActiveRun(), next, 'retirement and settings preserve another tray');
  assert.equal(a.saveActiveRun(initial, {expected: parked}).persisted, false, 'cannot replace from stale dialog');
  b.clearActiveRun(next);
  a.handleStorageEvent(event);
  a.updateSettings({ tapOnly: true });
  assert.equal(tab().getActiveRun(), null, 'late event cannot revive a retired tray');
});

test('W1-S2-01: first Daily admission owns both rules and stale writers cannot reopen Reset', () => {
  const nowEpoch = () => +new Date(2026,11,12,12);
  const day = '2026-12-12';
  for (const ruleset of ['classic','quartz']) for (const second of ['classic','quartz']) {
    const backend = makeMockStorage();
    const tab = () => {
      const m = createStorageManager({backend, interactive:true, nowEpoch, eventTarget:null});
      m.load(); return m;
    };
    const a = tab(), b = tab();
    assert.ok(a.startDailyCheckpoint({startDate:day,ruleset}).official);
    const cp = a.flushDailyCheckpoint({remainingMs:130000,rotation:3,paused:true}).checkpoint;
    assert.equal(b.startDailyCheckpoint({startDate:day,ruleset:second}).official,false);
    assert.equal(b.completeDailyRun({startDate:day,ruleset:second,score:28}).savedAsOfficial,false);
    b.updateSettings({handedness:'left'});
    a.handleStorageEvent({key:a.key,newValue:backend.getItem(a.key)});
    assert.ok(!a.isConcurrentDailyPractice());
    const c = tab();
    const transfer = c.startDailyCheckpoint({startDate:day,ruleset,resume:cp});
    assert.ok(transfer.official && transfer.checkpoint.owner !== cp.owner);
    assert.equal(transfer.checkpoint.rotation,3);
    assert.equal(a.completeDailyRun({startDate:day,ruleset,score:28}).savedAsOfficial,false);
    const result = c.completeDailyRun({startDate:day,ruleset,score:19});
    assert.ok(result.savedAsOfficial && c.ownsDailyResult(day,result.entry));
    b.recordCareerWord({word:'PINE'});
    assert.equal(tab().getDailyStatus(day).entry.score,19);
    assert.equal(tab().getState().dailyStreak.current,1);
    assert.ok(c.resetSave().persisted);
    b.save();
    assert.equal(tab().getState().career.totalWords,0);
    assert.equal(tab().startDailyCheckpoint({startDate:day,ruleset:second}).official,false);
    assert.equal(tab().startDailyCheckpoint({startDate:'2026-12-13',ruleset:second}).official,true);
  }
});

test('W1-S2-01: public scores match completed modes, exact dimensions and public-only bounds', async () => {
  const { finalScore } = await import('../src/js/scores.js');
  for (const gridSize of [4,5]) for (const durationSec of [120,180,300]) for (const ruleset of ['classic','quartz']) {
    const solo = {mode:'solo',ruleset,gridSize,durationSec,score:212540};
    const dimensions = {grid:gridSize+'x'+gridSize,seconds:String(durationSec),ruleset};
    assert.deepEqual(finalScore(solo),{board:'solo',dimensions,value:212540});
    for (const rivalId of RIVAL_IDS) {
      const rival = {...solo,mode:'rival',rivalId,rivalSettlement:{playerNetScore:0}};
      assert.deepEqual(finalScore(rival),{board:'rival',dimensions:{...dimensions,rival:rivalId},value:0});
    }
    for (const score of [-1,1.5,212541,Infinity]) assert.equal(finalScore({...solo,score}),null);
    for (const change of [{mode:'relaxed'},{active:true},{synthetic:true},{gridSize:6},{ruleset:'unknown'},{durationSec:420}]) {
      assert.equal(finalScore({...solo,...change}),null);
    }
    assert.equal(solo.score,212540);
  }
  const daily = {mode:'daily',gridSize:4,durationSec:180,dailyDate:'2026-12-12',ruleset:'classic',score:66020};
  const receipt = {savedAsOfficial:true,persisted:true,entry:{ruleset:'classic',score:66020}};
  assert.deepEqual(finalScore(daily,receipt),{board:'daily',dimensions:{date:'2026-12-12',ruleset:'classic'},value:66020});
  for (const change of [{dailyDate:'2026-02-29'},{isPracticeDaily:true},{score:66021},{ruleset:'quartz'}]) {
    assert.equal(finalScore({...daily,...change},receipt),null);
  }
  assert.equal(finalScore({...daily,score:66021},{...receipt,entry:{...receipt.entry,score:66021}}),null);
  assert.equal(finalScore(daily,{...receipt,persisted:false}),null);
  assert.equal(finalScore(daily,{...receipt,practiceUnranked:true}),null);
});

test('W6-S6-03: shared/tools/inline.mjs batches dead-declaration tree-shaking, skips pre-shaken three-lib.js, and builds cleanly under budget', async () => {
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const vm = await import('node:vm');

  const inlinePath = path.join(root, 'shared', 'tools', 'inline.mjs');
  const inlineSrc = fs.readFileSync(inlinePath, 'utf8');
  assert.ok(inlineSrc.includes('tokenCounts'), 'inline.mjs treeShakeModule computes per-pass token frequency map');
  assert.ok(inlineSrc.includes('spans.sort'), 'inline.mjs treeShakeModule batches dead spans and splices in reverse offset order');
  assert.ok(inlineSrc.includes("three-lib.js"), 'inline.mjs skips treeShakeModule on pre-tree-shaken three-lib.js');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-inline-w6-s6-03-'));
  try {
    // 1. Synthetic project proving batched transitive dead-function/const pruning + live preservation + $ identifiers
    const synthDir = path.join(tmpRoot, 'synth');
    const synthSrc = path.join(synthDir, 'src');
    const synthJs = path.join(synthSrc, 'js');
    fs.mkdirSync(synthJs, { recursive: true });
    fs.writeFileSync(
      path.join(synthSrc, 'index.html'),
      '<!doctype html><html><body><script type="module" src="js/main.js"></script></body></html>\n',
    );
    fs.writeFileSync(
      path.join(synthJs, 'lib.js'),
      [
        'const DEAD_CONST_A = Object.freeze({ x: 1 });',
        'const DEAD_CONST_B = [1, 2, 3];',
        'const LIVE_CONST = 40;',
        'function deadLeaf() { return DEAD_CONST_A.x + DEAD_CONST_B[0]; }',
        'function deadCaller() { return deadLeaf(); }',
        'function dead$Dollar() { return 999; }',
        'export function unusedExport() { return deadCaller() + dead$Dollar(); }',
        'function liveHelper(n) { return LIVE_CONST + n; }',
        'export function liveFn(n) { return liveHelper(n); }',
      ].join('\n') + '\n',
    );
    fs.writeFileSync(
      path.join(synthJs, 'main.js'),
      'import { liveFn } from "./lib.js";\nglobalThis.__INLINE_TEST_RESULT__ = liveFn(2);\n',
    );
    const synthOut = path.join(tmpRoot, 'synth-out.html');
    execFileSync(process.execPath, [inlinePath, synthDir, '--out', synthOut], { encoding: 'utf8' });
    const synthHtml = fs.readFileSync(synthOut, 'utf8');
    assert.equal(synthHtml.includes('DEAD_CONST_A'), false, 'transitive dead const A pruned');
    assert.equal(synthHtml.includes('DEAD_CONST_B'), false, 'transitive dead const B pruned');
    assert.equal(synthHtml.includes('deadLeaf'), false, 'transitive dead leaf function pruned');
    assert.equal(synthHtml.includes('deadCaller'), false, 'transitive dead caller function pruned');
    assert.equal(synthHtml.includes('dead$Dollar'), false, 'dead $-named function pruned');
    assert.equal(synthHtml.includes('unusedExport'), false, 'unimported export pruned');
    const scriptMatch = /<script>\n([\s\S]*?)\n<\/script>/.exec(synthHtml);
    assert.ok(scriptMatch, 'synthetic bundle contains executable script');
    const sandbox = { globalThis: {} };
    vm.runInNewContext(scriptMatch[1], sandbox);
    assert.equal(sandbox.globalThis.__INLINE_TEST_RESULT__, 42, 'bundled synthetic module computes exact runtime result');

    // 2. Real project build to temp output completes fast (< 8000 ms safety margin; < 3000 ms nominal) and matches committed index.html byte-for-byte
    const realOut = path.join(tmpRoot, 'real-index.html');
    const t0 = performance.now();
    execFileSync(process.execPath, [inlinePath, root, '--out', realOut], { encoding: 'utf8' });
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 8000, `inline.mjs full repo build completed in ${elapsedMs.toFixed(0)} ms (< 8000 ms)`);
    const builtBytes = fs.readFileSync(realOut);
    const committedBytes = fs.readFileSync(path.join(root, 'index.html'));
    assert.equal(builtBytes.equals(committedBytes), true, 'inline.mjs build output matches committed index.html byte-for-byte');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});


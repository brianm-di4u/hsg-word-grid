// Single-source canonical runtime parameters for Quartz Scramble (hsg-word-grid).
// Authoritative source: WF-6 CONTRACT.md Section 3A & ERR-01..ERR-10 (CD-WF6-01).
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

export const GAME_META = deepFreeze({
  slug: 'hsg-word-grid',
  portalSlug: 'word-grid',
  title: 'Quartz Scramble',
  stateMineralActYear: 1967,
  stateMineralAct: 'Act 128 of Feb. 22, 1967',
  themeColor: '#1F3324',
});

// ── Rendering, DPR & Performance Budgets (WF-3, WF-6 §3A) ────────────────────
export const RENDER_BUDGETS = deepFreeze({
  maxDpr: 2,
  maxAtlasVramBytes: 2 * 1024 * 1024, // 2.0 MiB
  maxTotalCanvasVramBytes: 8 * 1024 * 1024, // 8.0 MiB
  maxGpuVramDesktopUltraBytes: 48 * 1024 * 1024, // 48 MiB (OQ-WF6-09)
  maxGpuVramMobileHighBytes: 32 * 1024 * 1024, // 32 MiB (OQ-WF6-09)
  frameBudgetMs: 16.67,
  steadyTaskMs: 4.0,
  peakTaskMs: 8.0,
  idleRafHz: 0,
  resizeAtlasDebounceMs: 100,
  shadowBlurAllowed: false,
  imageSmoothingHighAllowed: false,
});

export const ASSET_BUDGETS = deepFreeze({
  maxDawgBase64Bytes: 385 * 1024,
  maxIndexHtmlRawBytes: 2400 * 1024, // Amended by OD-W6-01 (Wave 7 smooth Blender 5.2 hero meshes + physical optics)
  maxIndexHtmlGzipBytes: 950 * 1024, // Amended by OD-W6-01 (Wave 7)
  maxHeadingFontCssBytes: 38 * 1024,
  maxBootWebpBytes: 250 * 1024,
  maxTotalWebpBytes: 2500 * 1024, // Amended by OD-W6-01 (painted art + assets/pbr/* Cycles PBR texture suite)
  maxDawgUnpackPhoneMs: 450,
  maxSyncDfsMs: 1.5,
  webPDecodeSettleTimeoutMs: 3000,
});

// ── Kinematics, Timing & Micro-Anatomy (ERR-01, ERR-06, WF-4, WF-6 §3A) ──────
export const KINEMATICS = deepFreeze({
  cubeVisualInsetPx: 0,
  activeHeadLiftPx: -1.5, // strictly upward Y toward 315° NW key light (ERR-06)
  rc01MaxExcursionPx5x5: 1.5, // <= ±1.5px/side at 1.00x scale on 5x5 (CD-WF4-02)
  rc01MaxExcursionPx4x4: 2.2,
  maxBevelCompressionRatio: 0.03, // <= 3.0% bevel-only (sx=1.030, sy=0.971)
  bevelCompressionSx: 1.03,
  bevelCompressionSy: 0.971,
  bevelCompressionDurationMs: 33,
  glyphDistortionRatio: 0, // 0% glyph distortion (CD-WF4-01)
  microDebossMinCubePx: 68, // >= 68px cubes only (CD-WF3-04)

  // Canonical sequence durations (ERR-06, WF-4 §1D)
  VEIL_OPEN_AND_TUMBLE_MS: 240,
  VEIL_LATCH_BREAKAWAY_MS: 24,
  VEIL_SLIDE_END_MS: 160,
  VEIL_INPUT_BUFFER_START_MS: 190,
  VEIL_PAUSE_CLOSE_MS: 0, // 0ms synchronous anti-peek snap (CD-WF4-05)
  TRAY_ROTATE_90_MS: 160, // supersedes WF-3's 180ms (CD-WF6-01)
  COMPASS_DETENT_MS: 145,
  VEIN_SETTLE_LAG_MS: 15,
  FRAME1_VEIN_GLEAM_MS: 240,

  CUBE_TRACE_SELECT_MS: 60,
  CUBE_TRACE_SETTLE_MS: 50,
  CUBE_BACKTRACK_PEEL_MS: 50,
  PREEMPT_BLEND_MS: 35,

  WORD_CLAIM_CONFIRM_MS: {
    tier1: 160,
    tier2: 240,
    tier3: 280,
  },
  CLAIM_BRILLIANCE_HOLD_MS: {
    tier1: 0,
    tier2: 33,
    tier3: 50,
  },
  REJECTION_MS: {
    tooShort: 80,
    alreadyClaimed: 110,
    notInDict: 115,
  },
  REJECTION_DOUBLE_KNOCK_MS: 68,
  LAST_LIGHT_ENTRY_GLINT_MS: 450,
  LAST_LIGHT_RIM_FADE_MS: 220,

  // Post-round Assay ceremonies (ERR-01, ERR-10, WF-5, W6-S2-08)
  EXPIRY_TRANSITION_MS: 650,
  EXPIRY_TRANSITION_REDUCED_MS: 180,
  ASSAY_SHOWDOWN_MAX_MS: 2200,
  ASSAY_BEAT1A_GROSS_MS: 600,
  ASSAY_BEAT1B_MAX_MS: 800,
  ASSAY_BEAT1B_STRIDE_CEILING_MS: 45,
  ASSAY_BEAT1B_STRIDE_BUDGET_MS: 760,
  ASSAY_BEAT1C_CLEAR_MS: 700,
  SPECIMEN_CARD_FLIP_MS: 220,
  SPECIMEN_CARD_STAGGER_MS: 90,
  ASSAY_DIM_TRANSITION_MS: 180,
  ASSAY_PATH_CASCADE_MAX_MS: 280,
  ASSAY_CASCADE_SCALE_COMPACT: 1.0, // 1.00x on <56px Assay cubes (ERR-06)
  ASSAY_CASCADE_SCALE_LARGE: 1.025, // >=56px Assay cubes

  // Act 3 single-focal-peak micro-stagger (WF-4 §3B, WF-5 §4B)
  MICRO_STAGGER_MS: {
    veinSeam: 0,
    specimenFlash: 95,
    specimenFlashDuration: 400,
    rankPulse: 180,
  },

  // Zero active camera/tray shake (CD-WF4-03)
  activeTrayShakePx: 0,
  postClaimLockoutMs: 0,
  postRejectionLockoutMs: 0,
});

export const MICRO_ANATOMY = deepFreeze({
  chamferRatio: 0.12, // 10-14% 45-deg octagonal corner bevels
  chamferMinRatio: 0.1,
  chamferMaxRatio: 0.14,
  glyphSafeZoneRatio: 0.72,
  activeSingleGlyphScale: 0.56,

  // Active & Compact Assay Qu layout (ERR-06)
  quActive: {
    qScale: 0.46,
    uScale: 0.36,
    offsetX: -0.02, // -2% X
    offsetY: 0.01, // +1% Y
  },
  compactAssayMaxCubePx: 56, // strictly < 56px triggers compact Assay geometry
  assayCompactSingleGlyphScale: 0.38,
  assayLargeSingleGlyphScale: 0.4,
  quAssayCompact: {
    qScale: 0.38,
    uScale: 0.3,
    offsetX: 0,
    offsetY: 0,
  },

  // Corner-pill pocket straddle on <56px Assay cubes capped at 1px (ERR-06, CD-WF6-04)
  assayCompactPillStraddlePx: 1,
  assayCompactMinDiagonalClearancePx: 2.0,
  assayCompactMinFocusGapPx: 1.0,
  assayCompactVeinPill: {
    width: 22,
    height: 12,
    xFromRight: -21, // [S-21, -1]..[S+1, 11]
    yOffset: -1,
  },
  assayCompactStepPill: {
    width: 13,
    height: 13,
    xOffset: -1, // [-1, S-12]..[12, S+1]
    yFromBottom: -12,
  },
  assayLargeStepPill: {
    width: 14,
    height: 14,
  },
  activeVeinPillMinWidth: 22,
  activeVeinPillMinHeight: 13,
  veinShortLabelMaxCubePx: 58, // ◇2 at <= 58px
  veinFullLabelMinCubePx: 68, // ◇ 2x at >= 68px
  cornerRigMidSpinAlpha: 0.65,
  cornerRigMidSpinMinDeg: 15,
  cornerRigMidSpinMaxDeg: 75,
});

// ── Particle Pool (WF-3, WF-4 §3, WF-6 §3A) ──────────────────────────────────
export const PARTICLES = deepFreeze({
  poolSize: 32,
  zLayer: 2.5, // Z-Layer 2.5 pocket-confined shards (0% neighbor-glyph occlusion)
  blendMode: 'source-over',
  maxPassesPerFrame: 3,
  spawnRadiusRatio: 0.48,
  rapidSieveThresholdMs: 180,
  rapidSieveDensityScale: 0.5,
  tier3EvictionAgeGuard: 0.65,
  rotationSettleSpeedMultiplier: 2.0,
  tierCaps: {
    idle: 0,
    rejectOffDict: 3,
    word3L: 4,
    word4L: 6,
    word5To6L: 10,
    specimen: 10,
    vein2x: 14,
    veinAndSpecimen: 18,
    word7PlusL: 18,
    bridge3x: 22,
  },
  tierMaxReachRatio: {
    tier1: 0.24,
    tier2: 0.32,
    tier3: 0.38,
  },
  tierMaxLifetimeMs: {
    tier1: 160,
    tier2: 240,
    tier3: 280,
  },
});

// ── Responsive Layout & Viewport Budgets (ERR-03, WF-2, WF-5, WF-6 §3A) ──────
export const LAYOUT = deepFreeze({
  minTouchTargetPx: 44,
  minActiveCube5x5Px: 52,
  minAssayInteractiveCubePx: 44,
  dockedPortrait5x5AssayTrayMinPx: 256, // yields 44.8px cells on 5x5
  portraitOuterMarginMinPx: 12,
  portraitTrayMarginSumPx: 24, // vw - 24
  portraitTrayHeightSubtractPx: 204, // dvh - 204 at 100% scale (ERR-03)
  portraitTrayHeightSubtractScale115Px: 210, // dvh - 210 at 115% scale (ERR-03)
  portraitTracePreviewMinHeightPx: 44,
  portraitTracePreviewPillHeightPx: 36,
  portraitAssaySummaryBarHeightPx: 44,
  portraitAssayTabsHeightPx: 44,
  portraitAssayReplayBarHeightPx: 48, // ERR-03 (supersedes WF-2's 52px)
  portraitSlot4CenterMaxPx: 112,
  portraitSlot4RivalMaxPx: 68,
  portraitSlot4GlintMaxPx: 64,
  portraitSlot4CompactBreakpointPx: 420,
  hudButtonGapPx: 8,
  hudIsolationGapPx: 16,
  trayToControlBufferPx: 12,
  landscapeCompactMaxDvh: 500,
  landscapeRailMinWidthPx: 220,
  landscapeTrayMaxPx: 340,
  tabletTrayMaxPx: 500,
  desktopWorkbenchMaxWidthPx: 920,
  desktopTrayMinPx: 420,
  desktopTrayMaxPx: 520,
  desktopRailWidthPx: 300,
  titleHeroMaxRatio: 0.3,
  titleHeroMax360Px: 168,
  titleHeroFlexOd1Px: 152,
  od1CompactBannerMaxPx: 36,
  od1CompactAssayDvhMax: 600,
  portraitAssayAutoCollapseMaxDvh: 640,
  uiScaleOptions: [1.0, 1.15, 1.3],
});

// ── Input, Expiry & Clock Guards (ERR-04, ERR-08, ERR-10, WF-4, WF-6 §3A) ────
export const INPUT_GUARDS = deepFreeze({
  clockMaxDtMs: 200, // step(ms) & frame governor clamp
  expiryGuardMs: 300, // symmetrical pointer + keyboard post-0:00.0 guard
  directReplayMaxMs: 360, // <= 400ms cap
  skipReplayArmGuardMs: 220, // Replay arm-guard strictly after Beat 1 skip
  touchClickDedupMs: 350, // scopes only the related touch/pen compatibility click (never swallows independent clicks)
  touchClickMatchSlopPx: 48, // proximity tolerance for matching a compatibility click to its originating release
  tapOnlyBounceDedupMs: 160, // ERR-04 (supersedes WF-5's 80ms)
  tapOnlyHeadClaimSettleMs: 220,
  dragPeelHysteresisMs: 45, // timed from PointerEvent.timeStamp
  dragMidInsetRatio: 0.72,
  dragDiagonalRadiusRatio: 0.38,
  dragOrthogonalRadiusRatio: 0.31,
  dragPeelRadiusRatio: 0.33,
  dragDiagonalConeHalfDeg: 20,
  dragDeadzoneMinPx: 8,
  dragDeadzoneRatio: 0.16,
  dragDeadzoneMaxPx: 12,
  visit1GhostTraceIdleMs: 4000,
  visit1ReducedGhostDurationMs: 1500,
  ariaLivePoliteDebounceMs: 400,
  ariaLiveRivalThrottleMs: 10000,
  soloQuitConfirmElapsedMs: 10000,
  rotatePointerBufferStartMs: 100,
  defaultControls: {
    rotateCcw: '[',
    rotateCw: ']',
    altRotateCcw: 'Alt+ArrowLeft',
    altRotateCw: 'Alt+ArrowRight',
    mute: 'Alt+M',
  },
});

// ── Audio Synthesis, Mix & Safety Limits (ERR-01, ERR-07, OQ-WF6-07, WF-4) ───
export const AUDIO = deepFreeze({
  sampleRate: 44100,
  waveShaperOversample: '2x', // ERR-07, CD-WF6-06
  waveShaperCeiling: 0.86, // -1.31 dBFS (supersedes ±0.91)
  waveShaperLinearKnee: 0.78, // 1:1 linear up to |x| <= 0.78
  fullVolumeTargetPeak: 0.92,
  fullVolumeGateCeiling: 0.95,

  defaultMuted: false,
  defaultSfxVolume: 0.85,
  defaultMusicVolume: 0.55, // OQ-WF6-07
  defaultAmbienceVolume: 0.55,
  defaultLowTimeAlert: true,
  swipeDuckDb: -3.5,
  swipeDuckAttackMs: 15,
  swipeDuckReleaseMs: 220,

  suspendRampMs: 15,
  pauseShutFoleyMs: 55,
  pauseSliderAuditionMaxMs: 300,
  beat1BAudioMinIntervalMs: 48, // ERR-01
  beat1BMaxAudioTicks: 16,
  beat1BCancelFadeMs: 40,
  vfxSyncMaxDriftMs: 15,

  maxVoices: 12,
  maxMusicVoices: 4,
  maxSfxVoices: 8,
  maxTraceStepVoices: 4,
  traceRetriggerGuardMs: 22,
  maxTumbleClatterVoices: 8,
  rivalPipCooldownMs: 2500,

  reverbLengthSec: 0.3,
  reverbMaxCapSec: 0.35,
  reverbRt60Sec: 0.26,

  buses: {
    music: 0.28,
    ambience: 0.14,
    sfxGameplay: 0.62,
    sfxUi: 0.48,
    masterSummer: 0.72,
  },

  rivalPan: {
    portrait: 0.0,
    landscapeRight: 0.55,
    landscapeLeft: -0.55,
  },

  harmonicCollection: 'D_MAJOR_2_SHARP',
  allowedPitchClasses: ['D', 'E', 'F#', 'G', 'A', 'B', 'C#'],
  bannedPitchClasses: ['G#'], // CD-WF4-09
  lastLightEscapementExclusiveSec: 15, // ERR-07, CD-WF6-06
  mercerActs12Escapement: false,
  vanceActs12Mode: 'D_MAJOR_A_PEDAL',
  lastLightMode: 'B_AEOLIAN',
});

// ── Rules, Scoring, Ranks, Specimens, Rivals & Daily Dig (WF-1, ERR-05, ERR-09)
export const GRID_CONFIGS = deepFreeze({
  4: {
    size: 4,
    cubes: 16,
    minLen: 3,
    quFaces: 1,
    basePoints: { 3: 1, 4: 2, 5: 4, 6: 7, 7: 11, 8: 16 },
    extraLetterStart: 8,
    extraLetterStep: 5,
    veinCount: 2,
    veinChebyshevMin: 2,
    veinMinCubeWords: 10,
    minBridges5Plus: 2,
    gates: {
      minVowels: 5,
      maxVowels: 8,
      maxRare: 2,
      minEnableWords: 55,
      minScowl35Words: 28,
      minWords6Plus: 4,
    },
    cubeStrata: { vowelHeavy: 4, coreHybrid: 6, midConsonant: 4, accent: 2 },
    physicalCubeMm: 28,
  },
  5: {
    size: 5,
    cubes: 25,
    minLen: 4,
    quFaces: 2,
    basePoints: { 4: 2, 5: 4, 6: 7, 7: 11, 8: 16, 9: 22 },
    extraLetterStart: 9,
    extraLetterStep: 6,
    veinCount: 2,
    veinChebyshevMin: 2,
    veinMinCubeWords: 15,
    minBridges5Plus: 2,
    gates: {
      minVowels: 8,
      maxVowels: 12,
      maxRare: 3,
      minEnableWords: 75,
      minScowl35Words: 35,
      minWords6Plus: 8,
      minWords7Plus: 2,
    },
    cubeStrata: { vowelHeavy: 6, coreHybrid: 10, midConsonant: 6, accent: 3 },
    physicalCubeMm: 24,
  },
});

// Unified real-world millimetre extents for desktop workbench props & scale blockouts (W3-S3-02 / CD-WF3-07).
// Derived against GRID_CONFIGS[n].physicalCubeMm (28 mm on 4x4, 24 mm on 5x5; ~146/157 mm sluice tray).
// Explicitly distinct from the ~400 mm (35-45 cm) Title cathedral quartz outcrop in art-src/blockouts/title-scale-ref.svg.
export const WORKBENCH_PROP_METRICS_MM = deepFreeze({
  trayReferenceNominalMm: 155,
  titleCathedralOutcropMm: 400,
  handReference: {
    lengthMm: 185,
    palmWidthMm: 85,
    fingertipPadMm: 16,
  },
  quartz: {
    label: 'Loose Desk Quartz Sample',
    widthMm: 56.0,
    depthMm: 40.49,
    heightMm: 44.86,
    meshWidthUnits: 1.8168,
    meshDepthUnits: 1.3136,
    meshHeightUnits: 1.4555,
    spriteSolidWidthFrac: 224 / 384,
    spriteSolidHeightFrac: 220 / 384,
    spriteCenterXFrac: 185 / 384,
    spriteCenterYFrac: 219 / 384,
    trayClearanceMm: 5.0,
  },
  loupe: {
    label: 'Folding Brass Loupe (10x20mm)',
    lensDiameterMm: 20.0,
    widthMm: 67.18,
    depthMm: 41.64,
    heightMm: 12.25,
    meshLensDiameterUnits: 0.48,
    meshWidthUnits: 1.6124,
    meshDepthUnits: 0.9994,
    meshHeightUnits: 0.294,
    spriteSolidWidthFrac: 278 / 384,
    spriteSolidHeightFrac: 118 / 384,
    spriteCenterXFrac: 196 / 384,
    spriteCenterYFrac: 186 / 384,
    trayClearanceMm: 5.0,
  },
  notebook: {
    label: 'Pocket Field Notebook & Pencil',
    coverWidthMm: 70.0,
    coverLengthMm: 96.12,
    coverThicknessMm: 10.45,
    pencilLengthMm: 79.98,
    pencilDiameterMm: 3.97,
    widthMm: 81.58,
    depthMm: 119.10,
    heightMm: 14.49,
    meshCoverWidthUnits: 1.34,
    meshCoverLengthUnits: 1.84,
    meshPencilLengthUnits: 1.531,
    meshPencilDiameterUnits: 0.076,
    meshWidthUnits: 1.5617,
    meshDepthUnits: 2.28,
    meshHeightUnits: 0.2774,
    spriteSolidWidthFrac: 234 / 384,
    spriteSolidHeightFrac: 295 / 384,
    spriteCenterXFrac: 194 / 384,
    spriteCenterYFrac: 208.5 / 384,
    trayClearanceMm: 5.0,
  },
});

export const SCORING = deepFreeze({
  veinMultipliers: {
    none: 1,
    single: 2,
    bridge: 3, // capped 3x Twin-Vein Bridge (CD-WF1-03)
    pureClassic: 1,
  },
  specimenBonus: {
    flatPoints: 5, // strictly post-multiplier
    postMultiplier: true,
    maxPerCardPerRound: 1, // ERR-05, CD-WF6-05 anti-farming cap
  },
  quExpandedLength: 2, // Qu counts as 2 letters, 1 adjacency step (ERR-08)
  durationsSec: [120, 180, 300],
  defaultDurationSec: 180,
  lastLightSecByDuration: {
    120: 20,
    180: 30,
    300: 45,
  },
  maxNonceAttempts: 32,
});

export const ASSAY_RANKS = deepFreeze([
  { id: 'pebble', label: 'Pebble', shortLabel: 'Pebble', ratio: 0.1 },
  { id: 'quartz_seam', label: 'Quartz Seam', shortLabel: 'Seam', ratio: 0.22 },
  { id: 'crystal_cluster', label: 'Crystal Cluster', shortLabel: 'Cluster', ratio: 0.36 },
  { id: 'cathedral_point', label: 'Cathedral Point', shortLabel: 'Cathedral', ratio: 0.52 },
  { id: 'motherlode', label: 'Motherlode', shortLabel: 'Motherlode', ratio: 0.68 },
  { id: 'crown', label: 'Master Prospector Crown', shortLabel: 'Crown ★', ratio: 0.82 },
]);

export const ASSAY_RANK_SCALE_K = deepFreeze({
  4: { 120: 0.72, 180: 1.0, 300: 1.3 },
  5: { 120: 0.52, 180: 0.72, 300: 0.94 },
  classicMultiplier: { 4: 0.88, 5: 0.86 }, // W6-S3-03: Pure Classic 1x linear-scoring parity
  maxCeilingRatio: 0.95, // clamped <= 0.95 * C_common (ERR-09)
});

export const SPECIMEN_CONFIG = deepFreeze({
  totalCards: 28,
  traysCount: 4,
  cardsPerTray: 7,
  cardMaxWords: 35,
  lexiconMinWords: 140,
  lexiconMaxWords: 180,
  natural4x4MinRate: 0.4, // ERR-05, CD-WF6-05 (supersedes >= 0.75)
  natural4x4MaxRate: 0.55,
  perCardMinAppearanceRate: 0.02, // >= 2% on all 28 cards
  antiDroughtZeroRoundsThreshold: 2,
  seals: {
    fieldAssayed: 'field_assayed',
    relaxedStudy: 'relaxed_study',
  },
  trays: [
    { id: 'geology', label: 'Geology & Quartz', serialPrefix: 'AR-GQ' },
    { id: 'springs', label: 'Thermal Springs', serialPrefix: 'AR-TS' },
    { id: 'forest', label: 'Ouachita Forest & Trails', serialPrefix: 'AR-OF' },
    { id: 'history', label: 'Valley History', serialPrefix: 'AR-VH' },
  ],
});

export const RELAXED_CONFIG = deepFreeze({
  harvestMilestones: [0.25, 0.5, 0.75],
  finishPulseMilestones: [0.25, 0.5],
  maxGlints: 3,
  minWordsToAssay: 1,
});

export const DAILY_DIG_CONFIG = deepFreeze({
  seedPrefix: 'hsg-word-grid:daily:',
  seedSuffix: ':v1',
  gridSize: 4,
  durationSec: 180,
  officialShotsPerDate: 1, // OQ-WF6-03
  checkpointFlushIntervalMs: 1000,
});

export const RIVAL_IDS = deepFreeze(['boone', 'holloway', 'vance', 'mercer']);

export const RIVALS = deepFreeze({
  boone: {
    id: 'boone',
    tier: 1,
    name: 'Caleb "Creekside" Boone',
    role: 'Weekend Rockhound',
    scowlMaxTier: 20,
    captureMin: 0.3,
    captureMax: 0.37,
    captureByGrid: { 4: [0.3, 0.37], 5: [0.215, 0.275] },
    veinWeight: 0.24,
    extraTierShare: 0,
    maxHotSpringsRolls: 0,
    durationScale: { 120: 0.72, 180: 1.0, 300: 1.35 },
    wordBounds: { 4: [12, 37], 5: [14, 44] },
    musicBpm: 98,
    musicMode: 'D_MAJOR',
    pipPulseMs: 180,
    pipOffsetY: -1.5,
  },
  holloway: {
    id: 'holloway',
    tier: 2,
    name: 'Nora Holloway',
    role: 'Mount Ida Crystal Sorter',
    scowlMaxTier: 35,
    captureMin: 0.32,
    captureMax: 0.39,
    captureByGrid: { 4: [0.32, 0.39], 5: [0.24, 0.3] },
    veinWeight: 0.32,
    extraTierShare: 0,
    maxHotSpringsRolls: 0,
    durationScale: { 120: 0.72, 180: 1.0, 300: 1.35 },
    wordBounds: { 4: [15, 42], 5: [18, 48] },
    musicBpm: 102,
    musicMode: 'D_MAJOR',
    pipPulseMs: 120,
    pipScalePeak: 1.04,
  },
  vance: {
    id: 'vance',
    tier: 3,
    name: 'Dr. Evelyn Vance',
    role: 'Ouachita Field Geologist',
    scowlMaxTier: 40,
    captureMin: 0.38,
    captureMax: 0.45,
    captureByGrid: { 4: [0.38, 0.45], 5: [0.31, 0.37] },
    veinWeight: 0.45,
    extraTierShare: 0.2,
    maxHotSpringsRolls: 1,
    durationScale: { 120: 0.72, 180: 1.0, 300: 1.35 },
    wordBounds: { 4: [19, 49], 5: [22, 57] },
    musicBpm: 104,
    musicMode: 'D_MAJOR_A_PEDAL', // ERR-07: reserves B-Aeolian for Act 3 Last-Light
    pipPulseMs: 100,
    pipOffsetY: 0,
  },
  mercer: {
    id: 'mercer',
    tier: 4,
    name: 'Arthur "Old Seam" Mercer',
    role: 'Veteran Sluice Assay Master',
    scowlMaxTier: 50,
    captureMin: 0.47,
    captureMax: 0.54,
    captureByGrid: { 4: [0.47, 0.54], 5: [0.34, 0.405] },
    veinWeight: 0.59,
    extraTierShare: 0.3,
    maxHotSpringsRolls: 1,
    durationScale: { 120: 0.72, 180: 1.0, 300: 1.35 },
    wordBounds: { 4: [24, 60], 5: [25, 65] },
    musicBpm: 108,
    musicMode: 'A_MIXOLYDIAN',
    acts12Escapement: false, // ERR-07: reserves brass escapement strictly for <=15s Last-Light
    pipPulseMs: 200,
    pipOffsetY: 1.0,
  },
});

// ── Storage Constants (WF-6 §3B, CD-WF6-01, CD-WF6-08) ───────────────────────
export const STORAGE_CONFIG = deepFreeze({
  key: 'hsg_word_grid_save_v1',
  schemaVersion: 1,
  buckets: {
    soloQuartz: 'solo_quartz',
    soloClassic: 'solo_classic',
    dailyOfficial: 'daily_official',
    dailyClassic: 'daily_classic',
  },
  rulesets: {
    quartz: 'quartz',
    classic: 'classic',
  },
  deprecatedAliasesBanned: ['daily_quartz'],
});

// ── Difficulty-Linked Cube Letter Orientation (OD-W4-03, Reopened CD-WF1-11) ─
export const CUBE_ORIENTATION = deepFreeze({
  modes: ['auto', 'aligned', 'random'],
  defaultMode: 'auto',
  anglesDeg: [0, 90, 180, 270],
  // Letters that are visually ambiguous under 90/180/270 deg orientation and get engraved base-lines in Random mode
  ambiguousLetters: ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X'],
  autoAlignedModes: ['relaxed'],
  autoAlignedRivals: ['boone'],
});

// ── Visual Quality Tiers (OD-W5-02, Wave 6 Ruling 22) ────────────────────────
export const GRAPHICS_QUALITY = deepFreeze({
  modes: ['auto', 'ultra', 'high', '25d'],
  defaultMode: 'auto',
  resolvedTiers: ['ultra', 'high', '25d'],
  ultraMinViewportPx: 768,
});

// ── Dictionary Bit Layout (WF-3 §5B.7, CD-WF3-09) ────────────────────────────
export const DICT_CONFIG = deepFreeze({
  minWordLength: 3,
  maxWordLength: 25,
  childBitShift: 10, // childOf = e >>> 10
  scowlTierShift: 7,
  scowlTierMask: 0x7, // 3-bit tier (0..5)
  scowlTierCodes: {
    rawEnable: 0,
    scowl10: 1,
    scowl20: 2,
    scowl35: 3,
    scowl40: 4,
    scowl50: 5,
  },
});

// ── Pure Parameter Helper Functions ──────────────────────────────────────────
export function getEffectiveDpr(rawDpr) {
  const n = Number(rawDpr);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(n, RENDER_BUDGETS.maxDpr);
}

export function computeBeat1BStrideMs(contestedCount) {
  const n = Math.max(1, Math.floor(Number(contestedCount) || 0));
  return Math.min(
    KINEMATICS.ASSAY_BEAT1B_STRIDE_CEILING_MS,
    Math.floor(KINEMATICS.ASSAY_BEAT1B_STRIDE_BUDGET_MS / n),
  );
}

export function computePortraitTrayOuterPx(vw, dvh, uiScale = 1.0) {
  const subtractH =
    uiScale >= 1.15
      ? LAYOUT.portraitTrayHeightSubtractScale115Px
      : LAYOUT.portraitTrayHeightSubtractPx;
  return Math.max(0, Math.min(vw - LAYOUT.portraitTrayMarginSumPx, dvh - subtractH));
}

export function getLastLightSec(durationSec) {
  return SCORING.lastLightSecByDuration[durationSec] || SCORING.lastLightSecByDuration[180];
}

export function getRivalPanForLayout(layoutSlot) {
  if (layoutSlot === 'landscape_left') return AUDIO.rivalPan.landscapeLeft;
  if (layoutSlot === 'landscape_right') return AUDIO.rivalPan.landscapeRight;
  return AUDIO.rivalPan.portrait;
}

export function normalizeGraphicsQualityMode(val) {
  if (typeof val !== 'string') return GRAPHICS_QUALITY.defaultMode;
  const norm = val.trim().toLowerCase();
  if (norm === '2.5d' || norm === 'canvas25d') return '25d';
  return GRAPHICS_QUALITY.modes.includes(norm) ? norm : GRAPHICS_QUALITY.defaultMode;
}

export function parseGraphicsQualityQuery(search) {
  if (typeof search !== 'string' || !search) return null;
  const m = /(?:^|[?&])quality=([^&]+)/i.exec(search);
  if (!m) return null;
  let raw = m[1];
  try {
    raw = decodeURIComponent(raw);
  } catch {}
  const norm = raw.trim().toLowerCase();
  if (norm === '2.5d' || norm === 'canvas25d' || norm === '25d') return '25d';
  if (norm === 'ultra' || norm === 'high' || norm === 'auto') return norm;
  return null;
}

export function resolveGraphicsQualityPlan(opts = {}) {
  const setting = normalizeGraphicsQualityMode(opts.setting);
  const explicitUserSwitch = Boolean(opts.explicitUserSwitch);
  const queryQuality =
    !explicitUserSwitch && opts.queryQuality ? parseGraphicsQualityQuery(`?quality=${opts.queryQuality}`) : null;
  const queryGlOff = !explicitUserSwitch && Boolean(opts.queryGlOff);
  const queryGlOn = Boolean(opts.queryGlOn);
  const hasHardwareGpu = Boolean(opts.hasHardwareGpu);
  const watchdogDowngraded = Boolean(opts.watchdogDowngraded);
  const viewportWidth = Number.isFinite(Number(opts.viewportWidth)) ? Number(opts.viewportWidth) : 1280;
  const viewportHeight =
    opts.viewportHeight !== undefined && Number.isFinite(Number(opts.viewportHeight))
      ? Number(opts.viewportHeight)
      : null;
  const coarsePointer = Boolean(opts.coarsePointer);

  let effectiveMode = setting;
  let source = 'setting';
  let isGlQueryOff = false;

  if (queryQuality) {
    effectiveMode = queryQuality;
    source = 'query_quality';
  } else if (queryGlOff) {
    effectiveMode = '25d';
    source = 'query_gl_off';
    isGlQueryOff = true;
  }

  if (effectiveMode === '25d') {
    return Object.freeze({
      effectiveMode,
      source,
      rendererType: 'canvas25d',
      qualityTier: '25d',
      forceWebGL: 'off',
      fallbackReason: isGlQueryOff ? 'off' : source === 'query_quality' ? 'query-25d' : 'manual-25d',
    });
  }

  if (effectiveMode === 'ultra' || effectiveMode === 'high') {
    return Object.freeze({
      effectiveMode,
      source,
      rendererType: 'webgl3d',
      qualityTier: effectiveMode,
      forceWebGL: 'on',
      fallbackReason: null,
    });
  }

  // Auto: Ultra on desktop hardware GPU (>= 768px non-coarse, non-compact-landscape),
  // High on mobile/tablet hardware GPU, 2.5D on software GL / slow-frame watchdog.
  if (watchdogDowngraded) {
    return Object.freeze({
      effectiveMode: 'auto',
      source,
      rendererType: 'canvas25d',
      qualityTier: '25d',
      forceWebGL: 'off',
      fallbackReason: 'slow_frames',
    });
  }
  if (!hasHardwareGpu && !queryGlOn) {
    return Object.freeze({
      effectiveMode: 'auto',
      source,
      rendererType: 'canvas25d',
      qualityTier: '25d',
      forceWebGL: undefined,
      fallbackReason: null,
    });
  }
  const isDesktopViewport =
    viewportWidth >= GRAPHICS_QUALITY.ultraMinViewportPx &&
    !coarsePointer &&
    (viewportHeight === null || viewportHeight > LAYOUT.landscapeCompactMaxDvh);
  return Object.freeze({
    effectiveMode: 'auto',
    source,
    rendererType: 'webgl3d',
    qualityTier: isDesktopViewport ? 'ultra' : 'high',
    forceWebGL: queryGlOn ? 'on' : undefined,
    fallbackReason: null,
  });
}

export function computeTumbleContactPan(normX = 0, normY = 0, rotation = 0, maxPan = 0.44) {
  const rot = ((Math.floor(Number(rotation) || 0) % 4) + 4) % 4;
  const nx = Math.max(-1, Math.min(1, Number(normX) || 0));
  const ny = Math.max(-1, Math.min(1, Number(normY) || 0));
  const viewX = rot === 1 ? -ny : rot === 2 ? -nx : rot === 3 ? ny : nx;
  const lim = Math.max(0, Math.min(0.85, Number(maxPan) || 0.44));
  return Math.max(-lim, Math.min(lim, viewX * lim));
}

export function selectEndpointPreservingSpan(sortedValues, cap = 8) {
  const arr = Array.isArray(sortedValues) ? sortedValues : [];
  const limit = Math.max(1, Math.floor(Number(cap) || 8));
  if (arr.length <= limit) return [...arr];
  if (limit === 1) return [arr[0]];
  const out = [];
  for (let j = 0; j < limit; j++) {
    const idx = Math.round((j * (arr.length - 1)) / (limit - 1));
    out.push(arr[idx]);
  }
  out[0] = arr[0];
  out[out.length - 1] = arr[arr.length - 1];
  return out;
}

function clusterContactEvents(sortedEvents, cap, { gridSize, rotation, lockEndpoints = true, minEnergy = 0.48, maxEnergy = 1.0 } = {}) {
  const n = sortedEvents.length;
  if (n === 0) return [];
  const clusters = sortedEvents.map((ev) => ({
    items: [ev],
    minT: ev.timeMs,
    maxT: ev.timeMs,
  }));
  const limit = Math.max(1, Math.floor(Number(cap) || 8));
  while (clusters.length > limit) {
    let bestIdx = 0;
    let bestSpan = Infinity;
    for (let k = 0; k < clusters.length - 1; k++) {
      // Keep earliest & latest endpoints isolated when possible so endpoint cells/times stay exact
      if (lockEndpoints && clusters.length > limit + 1 && (k === 0 || k === clusters.length - 2)) continue;
      const span = clusters[k + 1].maxT - clusters[k].minT;
      if (span < bestSpan) {
        bestSpan = span;
        bestIdx = k;
      }
    }
    const left = clusters[bestIdx];
    const right = clusters[bestIdx + 1];
    left.items = left.items.concat(right.items);
    left.maxT = right.maxT;
    clusters.splice(bestIdx + 1, 1);
  }
  const denom = Math.max(1, gridSize - 1);
  return clusters.map((cl, idx) => {
    let wSum = 0;
    let tSum = 0;
    let xSum = 0;
    let ySum = 0;
    let rebMin = Infinity;
    let best = cl.items[0];
    const cells = [];
    for (let j = 0; j < cl.items.length; j++) {
      const it = cl.items[j];
      const w = Math.max(0.1, Number(it.energy) || 0.5);
      wSum += w;
      tSum += it.timeMs * w;
      xSum += it.normX * w;
      ySum += it.normY * w;
      if (Number.isFinite(it.reboundMs) && it.reboundMs < rebMin) rebMin = it.reboundMs;
      if (w > (Number(best.energy) || 0)) best = it;
      cells.push(it.cellIndex);
    }
    const isFirst = lockEndpoints && idx === 0;
    const isLast = lockEndpoints && idx === clusters.length - 1;
    const anchor = isFirst ? cl.items[0] : isLast ? cl.items[cl.items.length - 1] : best;
    const timeMs = isFirst
      ? cl.items[0].timeMs
      : isLast
        ? cl.items[cl.items.length - 1].timeMs
        : Math.round(tSum / wSum);
    const normX = (isFirst || isLast) && cl.items.length === 1
      ? anchor.normX
      : Math.max(-1, Math.min(1, xSum / wSum));
    const normY = (isFirst || isLast) && cl.items.length === 1
      ? anchor.normY
      : Math.max(-1, Math.min(1, ySum / wSum));
    const baseE = Math.max(...cl.items.map((it) => Number(it.energy) || minEnergy));
    const boost = cl.items.length > 1 ? Math.min(0.10, (cl.items.length - 1) * 0.03) : 0;
    const energy = Math.max(minEnergy, Math.min(maxEnergy, baseE + boost));
    const row = Math.floor(anchor.cellIndex / gridSize);
    const col = anchor.cellIndex % gridSize;
    const exactNormX = cl.items.length === 1 ? ((col / denom) * 2 - 1) : normX;
    const exactNormY = cl.items.length === 1 ? ((row / denom) * 2 - 1) : normY;
    return Object.freeze({
      cellIndex: anchor.cellIndex,
      cells: Object.freeze(cells),
      row,
      col,
      normX: exactNormX,
      normY: exactNormY,
      pan: computeTumbleContactPan(exactNormX, exactNormY, rotation),
      timeMs,
      reboundMs: Number.isFinite(rebMin) ? rebMin : undefined,
      energy: +energy.toFixed(4),
    });
  });
}

export function buildTumbleContactPlan(rawItems, opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const rotation = ((Math.floor(Number(opts.rotation) || 0) % 4) + 4) % 4;
  const maxPrimary = Math.max(1, Math.min(AUDIO.maxTumbleClatterVoices, Math.floor(Number(opts.maxPrimary) || AUDIO.maxTumbleClatterVoices)));
  const maxRebound = Math.max(1, Math.min(6, Math.floor(Number(opts.maxRebound) || 6)));
  const denom = Math.max(1, gridSize - 1);

  const primaryInputs = [];
  const reboundInputs = [];
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i];
    const cellIndex = Number.isInteger(it.cellIndex) ? it.cellIndex : i;
    const row = Number.isInteger(it.row) ? it.row : Math.floor(cellIndex / gridSize);
    const col = Number.isInteger(it.col) ? it.col : (cellIndex % gridSize);
    const normX = (col / denom) * 2 - 1;
    const normY = (row / denom) * 2 - 1;
    const primaryMs = Math.max(0, Math.round(Number(it.primaryMs) || 0));
    const reboundMs = Math.max(primaryMs + 1, Math.round(Number(it.reboundMs) || (primaryMs + 90)));
    const energy = Math.max(0.48, Math.min(1.0, Number(it.energy) || 0.78));
    const reboundEnergy = Math.max(0.22, Math.min(0.52, Number(it.reboundEnergy) || (energy * 0.48)));
    primaryInputs.push({ cellIndex, row, col, normX, normY, timeMs: primaryMs, reboundMs, energy });
    reboundInputs.push({ cellIndex, row, col, normX, normY, timeMs: reboundMs, energy: reboundEnergy });
  }
  primaryInputs.sort((a, b) => (a.timeMs - b.timeMs) || (a.cellIndex - b.cellIndex));
  reboundInputs.sort((a, b) => (a.timeMs - b.timeMs) || (a.cellIndex - b.cellIndex));

  const primaryContacts = Object.freeze(clusterContactEvents(primaryInputs, maxPrimary, {
    gridSize, rotation, lockEndpoints: true, minEnergy: 0.48, maxEnergy: 1.0,
  }));
  const reboundContacts = Object.freeze(clusterContactEvents(reboundInputs, maxRebound, {
    gridSize, rotation, lockEndpoints: true, minEnergy: 0.22, maxEnergy: 0.52,
  }));
  const landingTimestampsMs = primaryContacts.map((c) => c.timeMs);
  const bounce2TimestampsMs = reboundContacts.map((c) => c.timeMs);
  const firstContactMs = primaryInputs.length ? primaryInputs[0].timeMs : 0;
  const lastFirstContactMs = primaryInputs.length ? primaryInputs[primaryInputs.length - 1].timeMs : 0;
  const earliestReboundMs = reboundInputs.length ? reboundInputs[0].timeMs : lastFirstContactMs;
  const latestReboundMs = reboundInputs.length ? reboundInputs[reboundInputs.length - 1].timeMs : earliestReboundMs;

  return {
    primaryContacts,
    reboundContacts,
    landingTimestampsMs,
    bounce2TimestampsMs,
    firstContactMs,
    lastFirstContactMs,
    earliestReboundMs,
    latestReboundMs,
  };
}

export const CONFIG = deepFreeze({
  GAME_META,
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
  ASSAY_RANK_SCALE_K,
  SPECIMEN_CONFIG,
  RELAXED_CONFIG,
  DAILY_DIG_CONFIG,
  RIVAL_IDS,
  RIVALS,
  STORAGE_CONFIG,
  CUBE_ORIENTATION,
  GRAPHICS_QUALITY,
  DICT_CONFIG,
});

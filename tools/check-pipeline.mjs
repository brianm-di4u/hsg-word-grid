#!/usr/bin/env node
// Static pipeline hygiene, WF-6 Section 3A parameter lock, CSS/URL/offline gate,
// and manifest-hash parity checker for Quartz Scramble (hsg-word-grid).
// Supports `--static` flag as well as default invocation.
// Authoritative spec: WF-3 §3/§5, WF-6 §3A/§3C, CD-WF3-12, CD-WF6-01..08.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import {
  ASSET_BUDGETS,
  ASSAY_RANK_SCALE_K,
  AUDIO,
  DAILY_DIG_CONFIG,
  DICT_CONFIG,
  GAME_META,
  GRID_CONFIGS,
  INPUT_GUARDS,
  KINEMATICS,
  LAYOUT,
  MICRO_ANATOMY,
  PARTICLES,
  RENDER_BUDGETS,
  RIVAL_IDS,
  RIVALS,
  SCORING,
  SPECIMEN_CONFIG,
  STORAGE_CONFIG,
} from '../src/js/config.js';
import {
  BANNED_TOKENS,
  BRASS_DECORATIVE,
  CEDAR,
  CHROME,
  LIGHTING,
  ON_QUARTZ_SIGNALS,
  QUARTZ_STATES,
  SEMANTIC_CHANNELS,
  contrastRatio,
} from '../src/js/materials.js';

const DETERMINISTIC_MODULES = new Set([
  'rng.js',
  'board.js',
  'scoring.js',
  'rivals.js',
  'dict.js',
  'defs.js',
  'hourglass.js',
  'storage.js',
  'clock.js',
  'config.js',
  'materials.js',
]);

export const STAGE2_REQUIRED_SUITES = Object.freeze([
  'graybox.test.mjs',
  'gameplay.test.mjs',
  'accessibility.test.mjs',
  'lifecycle.test.mjs',
]);

export const STAGE2_VIEWPORTS = Object.freeze(['VP-01', 'VP-02', 'VP-03', 'VP-04', 'VP-05', 'VP-06', 'VP-07']);
export const STAGE2_SCREENS = Object.freeze(['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12']);

export function checkStage2Gate(rootDir) {
  const errors = [];
  const testsDir = path.join(rootDir, 'tests');
  const presentSuites = [];

  if (!fs.existsSync(testsDir)) {
    errors.push('Stage-2 gate: tests/ directory is missing');
    return { ok: false, errors, presentSuites };
  }

  let grayboxSrc = '';
  for (const file of STAGE2_REQUIRED_SUITES) {
    const full = path.join(testsDir, file);
    if (!fs.existsSync(full)) {
      errors.push(`Stage-2 gate: missing required Playwright suite tests/${file} (CD-WF2-12)`);
      continue;
    }
    presentSuites.push(file);
    const src = fs.readFileSync(full, 'utf8');
    if (!src.includes('index.html?art=0')) {
      errors.push(`Stage-2 gate: tests/${file} must target ?art=0 graybox URL (CD-WF2-12)`);
    }
    if (/\bwaitForTimeout\s*\(/.test(stripCommentsForScan(src))) {
      errors.push(`Stage-2 gate: tests/${file} uses forbidden fixed waitForTimeout sleep (WAVE-STANDARDS §5.1)`);
    }
    if (file === 'graybox.test.mjs') grayboxSrc = src;
  }

  if (grayboxSrc) {
    for (const vp of STAGE2_VIEWPORTS) {
      if (!grayboxSrc.includes(vp)) {
        errors.push(`Stage-2 gate: tests/graybox.test.mjs missing viewport coverage for ${vp}`);
      }
    }
    for (const scr of STAGE2_SCREENS) {
      if (!grayboxSrc.includes(scr)) {
        errors.push(`Stage-2 gate: tests/graybox.test.mjs missing screen coverage for ${scr}`);
      }
    }
    if (!grayboxSrc.includes('CLS') || !grayboxSrc.includes('44.8')) {
      errors.push('Stage-2 gate: tests/graybox.test.mjs must verify CLS === 0.000 and 44.8px 5x5 Assay micro-anatomy');
    }
  }

  return { ok: errors.length === 0, errors, presentSuites };
}

function stripCommentsForScan(code) {
  return String(code || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function collectObjectStrings(obj, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  for (const val of Object.values(obj)) {
    if (typeof val === 'string') out.push(val);
    else if (val && typeof val === 'object') collectObjectStrings(val, out);
  }
  return out;
}

export function checkStaticConfigAndMaterials() {
  const errors = [];
  const expect = (cond, msg) => {
    if (!cond) errors.push(`config/materials static contract: ${msg}`);
  };

  // WF-6 §3A Render & Asset Budgets
  expect(GAME_META.stateMineralActYear === 1967, 'GAME_META.stateMineralActYear must be 1967');
  expect(RENDER_BUDGETS.maxDpr === 2, 'RENDER_BUDGETS.maxDpr must be 2');
  expect(RENDER_BUDGETS.maxAtlasVramBytes === 2 * 1024 * 1024, 'maxAtlasVramBytes must be 2.0 MiB');
  expect(RENDER_BUDGETS.maxTotalCanvasVramBytes === 8 * 1024 * 1024, 'maxTotalCanvasVramBytes must be 8.0 MiB');
  expect(RENDER_BUDGETS.maxGpuVramDesktopUltraBytes === 48 * 1024 * 1024, 'maxGpuVramDesktopUltraBytes must be 48 MiB (OQ-WF6-09)');
  expect(RENDER_BUDGETS.maxGpuVramMobileHighBytes === 32 * 1024 * 1024, 'maxGpuVramMobileHighBytes must be 32 MiB (OQ-WF6-09)');
  expect(RENDER_BUDGETS.idleRafHz === 0, 'idleRafHz must be 0');
  expect(RENDER_BUDGETS.shadowBlurAllowed === false, 'shadowBlurAllowed must be false');
  expect(RENDER_BUDGETS.imageSmoothingHighAllowed === false, 'imageSmoothingHighAllowed must be false');

  expect(ASSET_BUDGETS.maxDawgBase64Bytes === 385 * 1024, 'maxDawgBase64Bytes must be 385 KB');
  expect(ASSET_BUDGETS.maxIndexHtmlRawBytes === 2400 * 1024, 'maxIndexHtmlRawBytes must be 2,400 KB (OD-W6-01)');
  expect(ASSET_BUDGETS.maxIndexHtmlGzipBytes === 950 * 1024, 'maxIndexHtmlGzipBytes must be 950 KB (OD-W6-01)');
  expect(ASSET_BUDGETS.maxHeadingFontCssBytes === 38 * 1024, 'maxHeadingFontCssBytes must be 38 KB (OQ-WF6-01)');
  expect(ASSET_BUDGETS.maxBootWebpBytes === 250 * 1024, 'maxBootWebpBytes must be 250 KB');
  expect(ASSET_BUDGETS.maxTotalWebpBytes === 2500 * 1024, 'maxTotalWebpBytes must be 2,500 KB (OD-W6-01)');
  expect(ASSET_BUDGETS.maxSyncDfsMs === 1.5, 'maxSyncDfsMs must be 1.5 ms');

  // WF-6 §3A & ERR-06 Kinematics & Micro-Anatomy
  expect(KINEMATICS.cubeVisualInsetPx === 0, 'cubeVisualInsetPx must be 0');
  expect(KINEMATICS.activeHeadLiftPx === -1.5, 'activeHeadLiftPx must be -1.5 (upward Y, ERR-06)');
  expect(KINEMATICS.rc01MaxExcursionPx5x5 === 1.5, 'rc01MaxExcursionPx5x5 must be 1.5 (CD-WF4-02)');
  expect(KINEMATICS.maxBevelCompressionRatio === 0.03, 'maxBevelCompressionRatio must be 0.03');
  expect(KINEMATICS.glyphDistortionRatio === 0, 'glyphDistortionRatio must be 0 (CD-WF4-01)');
  expect(KINEMATICS.microDebossMinCubePx === 68, 'microDebossMinCubePx must be 68');
  expect(KINEMATICS.VEIL_OPEN_AND_TUMBLE_MS === 240, 'VEIL_OPEN_AND_TUMBLE_MS must be 240');
  expect(KINEMATICS.VEIL_PAUSE_CLOSE_MS === 0, 'VEIL_PAUSE_CLOSE_MS must be 0 (CD-WF4-05)');
  expect(KINEMATICS.TRAY_ROTATE_90_MS === 160, 'TRAY_ROTATE_90_MS must be 160 (CD-WF6-01)');
  expect(KINEMATICS.COMPASS_DETENT_MS === 145, 'COMPASS_DETENT_MS must be 145');
  expect(KINEMATICS.ASSAY_BEAT1B_MAX_MS === 800, 'ASSAY_BEAT1B_MAX_MS must be 800');
  expect(KINEMATICS.ASSAY_CASCADE_SCALE_COMPACT === 1.0, 'ASSAY_CASCADE_SCALE_COMPACT must be 1.0 (ERR-06)');
  expect(KINEMATICS.activeTrayShakePx === 0, 'activeTrayShakePx must be 0 (CD-WF4-03)');
  expect(KINEMATICS.postClaimLockoutMs === 0 && KINEMATICS.postRejectionLockoutMs === 0, 'lockoutMs must be 0');

  expect(MICRO_ANATOMY.quActive.qScale === 0.46 && MICRO_ANATOMY.quActive.uScale === 0.36, 'quActive 46%/36%');
  expect(MICRO_ANATOMY.quActive.offsetX === -0.02 && MICRO_ANATOMY.quActive.offsetY === 0.01, 'quActive (-2% X, +1% Y)');
  expect(MICRO_ANATOMY.quAssayCompact.qScale === 0.38 && MICRO_ANATOMY.quAssayCompact.uScale === 0.3, 'quAssayCompact 38%/30%');
  expect(MICRO_ANATOMY.quAssayCompact.offsetX === 0 && MICRO_ANATOMY.quAssayCompact.offsetY === 0, 'quAssayCompact centered');
  expect(MICRO_ANATOMY.compactAssayMaxCubePx === 56, 'compactAssayMaxCubePx must be 56');
  expect(MICRO_ANATOMY.assayCompactPillStraddlePx === 1, 'assayCompactPillStraddlePx must be 1 (CD-WF6-04)');
  expect(MICRO_ANATOMY.assayCompactMinDiagonalClearancePx >= 2.0, 'assayCompactMinDiagonalClearancePx >= 2.0');
  expect(MICRO_ANATOMY.assayCompactMinFocusGapPx >= 1.0, 'assayCompactMinFocusGapPx >= 1.0');

  // WF-6 §3A Particles, Layout & Input Guards
  expect(PARTICLES.poolSize === 32, 'PARTICLES.poolSize must be 32');
  expect(PARTICLES.zLayer === 2.5, 'PARTICLES.zLayer must be 2.5');
  expect(PARTICLES.blendMode === 'source-over', 'PARTICLES.blendMode must be source-over');
  expect(PARTICLES.maxPassesPerFrame <= 3, 'PARTICLES.maxPassesPerFrame <= 3');

  expect(LAYOUT.minTouchTargetPx === 44, 'LAYOUT.minTouchTargetPx must be 44');
  expect(LAYOUT.portraitTrayMarginSumPx === 24, 'portraitTrayMarginSumPx must be 24');
  expect(LAYOUT.portraitTrayHeightSubtractPx === 204, 'portraitTrayHeightSubtractPx must be 204 (ERR-03)');
  expect(LAYOUT.portraitTrayHeightSubtractScale115Px === 210, 'portraitTrayHeightSubtractScale115Px must be 210 (ERR-03)');
  expect(LAYOUT.portraitTracePreviewMinHeightPx === 44, 'portraitTracePreviewMinHeightPx must be 44');
  expect(LAYOUT.portraitAssayReplayBarHeightPx === 48, 'portraitAssayReplayBarHeightPx must be 48 (ERR-03)');
  expect(LAYOUT.dockedPortrait5x5AssayTrayMinPx === 256, 'dockedPortrait5x5AssayTrayMinPx must be 256');

  expect(INPUT_GUARDS.clockMaxDtMs === 200, 'clockMaxDtMs must be 200');
  expect(INPUT_GUARDS.expiryGuardMs === 300, 'expiryGuardMs must be 300');
  expect(INPUT_GUARDS.directReplayMaxMs <= 360, 'directReplayMaxMs <= 360');
  expect(INPUT_GUARDS.touchClickDedupMs === 350, 'touchClickDedupMs must be 350');
  expect(INPUT_GUARDS.tapOnlyBounceDedupMs === 160, 'tapOnlyBounceDedupMs must be 160 (ERR-04)');
  expect(INPUT_GUARDS.tapOnlyHeadClaimSettleMs === 220, 'tapOnlyHeadClaimSettleMs must be 220');

  // WF-6 §3A & ERR-07 Audio Safety & Harmony
  expect(AUDIO.waveShaperOversample === '2x', 'AUDIO.waveShaperOversample must be 2x (CD-WF6-06)');
  expect(AUDIO.waveShaperCeiling === 0.86, 'AUDIO.waveShaperCeiling must be 0.86');
  expect(AUDIO.waveShaperLinearKnee === 0.78, 'AUDIO.waveShaperLinearKnee must be 0.78');
  expect(AUDIO.fullVolumeGateCeiling === 0.95, 'AUDIO.fullVolumeGateCeiling must be 0.95');
  expect(AUDIO.defaultSfxVolume === 0.85 && AUDIO.defaultMusicVolume === 0.55, 'default audio volumes 0.85 / 0.55 (OQ-WF6-07)');
  expect(AUDIO.beat1BAudioMinIntervalMs === 48, 'beat1BAudioMinIntervalMs must be 48 (ERR-01)');
  expect(AUDIO.beat1BMaxAudioTicks === 16, 'beat1BMaxAudioTicks must be 16 (ERR-01)');
  expect(AUDIO.pauseSliderAuditionMaxMs <= 300, 'pauseSliderAuditionMaxMs <= 300');
  expect(AUDIO.lastLightEscapementExclusiveSec === 15, 'lastLightEscapementExclusiveSec must be 15');
  expect(AUDIO.mercerActs12Escapement === false, 'mercerActs12Escapement must be false');
  expect(AUDIO.bannedPitchClasses.includes('G#'), 'G# must remain banned (CD-WF4-09)');

  // WF-6 §3A Rules, Specimen, Rivals, Storage & DAWG Locks
  expect(SCORING.veinMultipliers.bridge === 3, 'Twin-Vein Bridge multiplier capped at 3x (CD-WF1-03)');
  expect(SCORING.specimenBonus.flatPoints === 5 && SCORING.specimenBonus.postMultiplier === true, '+5 flat post-multiplier Specimen bonus');
  expect(SCORING.specimenBonus.maxPerCardPerRound === 1, 'Specimen bonus capped to once per card/round (ERR-05)');
  expect(GRID_CONFIGS[4].veinChebyshevMin === 2 && GRID_CONFIGS[5].veinChebyshevMin === 2, 'Chebyshev >= 2 Vein spacing (CD-WF1-04)');
  expect(GRID_CONFIGS[4].quFaces === 1 && GRID_CONFIGS[5].quFaces === 2, 'Qu counts 1 (4x4) and 2 (5x5)');
  expect(ASSAY_RANK_SCALE_K.maxCeilingRatio === 0.95, 'Assay Rank maxCeilingRatio must be 0.95');
  expect(SPECIMEN_CONFIG.totalCards === 28 && SPECIMEN_CONFIG.traysCount === 4 && SPECIMEN_CONFIG.cardsPerTray === 7, '28 cards = 4x7');
  expect(SPECIMEN_CONFIG.lexiconMinWords === 140 && SPECIMEN_CONFIG.lexiconMaxWords === 180, '140-180 lexicon bounds');
  expect(SPECIMEN_CONFIG.natural4x4MinRate === 0.4 && SPECIMEN_CONFIG.natural4x4MaxRate === 0.55, '40%-55% natural 4x4 Specimen rate (CD-WF6-05)');
  expect(SPECIMEN_CONFIG.perCardMinAppearanceRate === 0.02, '>= 2% per-card appearance floor');
  expect(SPECIMEN_CONFIG.cardMaxWords === 35, 'cardMaxWords must be 35');
  expect(DAILY_DIG_CONFIG.officialShotsPerDate === 1, '1 official Daily Dig shot per date (OQ-WF6-03)');
  expect(RIVAL_IDS.length === 4 && Object.keys(RIVALS).length === 4, '4 fictional AI Rivals');
  expect(STORAGE_CONFIG.key === 'hsg_word_grid_save_v1', 'storage key must be hsg_word_grid_save_v1 (CD-WF6-08)');
  expect(STORAGE_CONFIG.buckets.dailyOfficial === 'daily_official' && STORAGE_CONFIG.buckets.dailyClassic === 'daily_classic', 'daily_official/daily_classic buckets');
  expect(STORAGE_CONFIG.deprecatedAliasesBanned.includes('daily_quartz'), 'daily_quartz alias must be banned');
  expect(DICT_CONFIG.childBitShift === 10, 'DAWG childBitShift must be 10 (CD-WF3-09)');

  // WF-6 §3A & ERR-02 Material Polarity & WCAG Contrast Locks
  expect(LIGHTING.angleDeg === 315 && LIGHTING.lastLightCubeTint === 0, '315° NW light & 0.0 Last-Light cube tint (CD-WF3-06)');
  expect(QUARTZ_STATES.assay_dim.face === '#969B93' && QUARTZ_STATES.assay_dim.globalAlpha === 1.0, '100%-opaque #969B93 Assay-Dim');
  expect(QUARTZ_STATES.assay_dim.bevelHighlight === '#9FA49C', 'flat-matte #9FA49C Assay-Dim bevel ceiling');
  expect(ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel === '#174A54', 'ERR-02 reducedMotionClaimInnerBevel #174A54');
  expect(ON_QUARTZ_SIGNALS.veinInnerPrismRing === '#174A54' && ON_QUARTZ_SIGNALS.activeHeadCollar === '#174A54', 'ERR-02 vein/head #174A54');
  expect(ON_QUARTZ_SIGNALS.specimenOuterBevelPulse === '#7A3B34', 'ERR-02 Specimen rim #7A3B34');
  expect(ON_QUARTZ_SIGNALS.tooShortReducedMotionRim === '#574332', 'ERR-02 too-short rim #574332');
  expect(ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline === '#2B2A27', 'ERR-02 already-claimed outline #2B2A27');
  expect(CHROME.textCancelled === '#ADB3A8' && SEMANTIC_CHANNELS.contestedGraphite.text === '#ADB3A8', 'ERR-01 Graphite #ADB3A8 cancellations');
  expect(SEMANTIC_CHANNELS.duskOchre.allowedOnCubeFace === false, 'Dusk Ochre forbidden on cube faces');

  // Quantitative WCAG contrast checks
  expect(contrastRatio(QUARTZ_STATES.assay_dim.face, QUARTZ_STATES.assay_dim.glyphInk) >= 4.5, 'Assay-Dim glyph contrast >= 4.5:1');
  expect(contrastRatio(ON_QUARTZ_SIGNALS.veinInnerPrismRing, QUARTZ_STATES.idle.face) >= 4.5, 'Vein ring on idle quartz >= 4.5:1');
  expect(contrastRatio(ON_QUARTZ_SIGNALS.specimenOuterBevelPulse, QUARTZ_STATES.idle.face) >= 4.5, 'Specimen rim on idle quartz >= 4.5:1');
  expect(contrastRatio(CHROME.textCancelled, CHROME.surfaceFolio) >= 4.5, 'Graphite cancellation on folio >= 4.5:1');
  expect(contrastRatio(CHROME.textCancelled, CHROME.surfaceChrome) >= 4.5, 'Graphite cancellation on chrome >= 4.5:1');
  expect(contrastRatio(BRASS_DECORATIVE.highlight, CEDAR.frame) <= BRASS_DECORATIVE.maxContrastOnCedar, 'Matte brass highlight <= 3.5:1 on cedar');

  // Verify no banned tokens appear in active material tables
  const bannedHexes = new Set([
    ...BANNED_TOKENS.bathhouseCreamParchment,
    ...BANNED_TOKENS.highGlareBrass,
    ...BANNED_TOKENS.brightAssayDimBevel,
  ].map((h) => h.toUpperCase()));
  for (const val of collectObjectStrings({ QUARTZ_STATES, CHROME, CEDAR, BRASS_DECORATIVE, ON_QUARTZ_SIGNALS })) {
    if (bannedHexes.has(val.toUpperCase())) {
      errors.push(`Active materials table contains banned color token ${val}`);
    }
  }

  return errors;
}

export const VENDOR_UNREFERENCED_JS_MAX_BYTES = 10 * 1024;

function walkFilesRecursive(dir, relPrefix = '', out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walkFilesRecursive(full, rel, out);
    else if (entry.isFile()) out.push({ full, rel, size: fs.statSync(full).size });
  }
  return out;
}

function collectRuntimeSourceText(rootDir) {
  const chunks = [];
  const srcIndex = path.join(rootDir, 'src', 'index.html');
  if (fs.existsSync(srcIndex)) {
    chunks.push(fs.readFileSync(srcIndex, 'utf8').replace(/<!--[\s\S]*?-->/g, ''));
  }
  const srcJsDir = path.join(rootDir, 'src', 'js');
  if (fs.existsSync(srcJsDir)) {
    for (const f of fs.readdirSync(srcJsDir).filter((n) => n.endsWith('.js'))) {
      chunks.push(stripCommentsForScan(fs.readFileSync(path.join(srcJsDir, f), 'utf8')));
    }
  }
  return chunks.join('\n');
}

export function checkVendorUnreferencedJs(rootDir, maxBytes = VENDOR_UNREFERENCED_JS_MAX_BYTES) {
  const errors = [];
  const vendorDir = path.join(rootDir, 'vendor');
  if (!fs.existsSync(vendorDir)) return errors;
  const runtimeText = collectRuntimeSourceText(rootDir);
  for (const file of walkFilesRecursive(vendorDir)) {
    if (!/\.(?:m|c)?js$/i.test(file.rel)) continue;
    if (file.size <= maxBytes) continue;
    const vendorRel = `vendor/${file.rel}`;
    const referenced = runtimeText.includes(vendorRel);
    if (!referenced) {
      errors.push(
        `${vendorRel} (${file.size} B > ${maxBytes} B) is an unreferenced JS file inside portal-synced vendor/ (CD-WF6-13, W6-S6-02: move build-only JS under tools/vendor/)`,
      );
    }
  }
  return errors;
}

function checkManifestEntry(assetsDir, entry, errors) {
  const rel = typeof entry === 'string' ? entry : (entry && (entry.path || entry.file || entry.name));
  if (!rel || typeof rel !== 'string') {
    errors.push(`assets/manifest.json contains malformed file entry: ${JSON.stringify(entry)}`);
    return 0;
  }
  const cleanRel = rel.replace(/^\.\/?/, '').replace(/^assets\//, '');
  const fullPath = path.join(assetsDir, cleanRel);
  if (!fs.existsSync(fullPath)) {
    errors.push(`assets/manifest.json references missing asset file: assets/${cleanRel}`);
    return 0;
  }
  const buf = fs.readFileSync(fullPath);
  if (entry && typeof entry === 'object') {
    const expectedBytes = entry.bytes ?? entry.size;
    if (typeof expectedBytes === 'number' && buf.length !== expectedBytes) {
      errors.push(`assets/${cleanRel} byte size ${buf.length} !== manifest ${expectedBytes}`);
    }
    const expectedHash = entry.sha256 ?? entry.hash;
    if (typeof expectedHash === 'string' && expectedHash.length > 0) {
      const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
      if (actualHash !== expectedHash.toLowerCase()) {
        errors.push(`assets/${cleanRel} sha256 mismatch (actual ${actualHash.slice(0, 12)} !== manifest ${expectedHash.slice(0, 12)})`);
      }
    }
  }
  return cleanRel.toLowerCase().endsWith('.webp') ? buf.length : 0;
}

export function checkPipeline(opts = {}) {
  const rootDir = opts.rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const errors = [];
  const metrics = {};

  // 1. WF-6 Section 3A static config & materials lock
  errors.push(...checkStaticConfigAndMaterials());

  // 2. CSS hygiene: zero relative url(../assets/...), zero remote URLs, zero banned tokens
  const stylesDir = path.join(rootDir, 'src/styles');
  const bannedCssHexes = [
    ...BANNED_TOKENS.bathhouseCreamParchment,
    ...BANNED_TOKENS.highGlareBrass,
    ...BANNED_TOKENS.brightAssayDimBevel,
  ];
  if (fs.existsSync(stylesDir)) {
    for (const f of fs.readdirSync(stylesDir).filter((n) => n.endsWith('.css'))) {
      const css = fs.readFileSync(path.join(stylesDir, f), 'utf8');
      if (/url\(\s*['"]?\.\.\/assets\//i.test(css)) {
        errors.push(`src/styles/${f} uses forbidden relative url(../assets/...) (CD-WF6-08)`);
      }
      if (/url\(\s*['"]?(?:https?:)?\/\//i.test(css) || /@import\s+(?:url\()?['"]?(?:https?:)?\/\//i.test(css)) {
        errors.push(`src/styles/${f} contains forbidden remote URL / @import`);
      }
      for (const hex of bannedCssHexes) {
        if (css.toUpperCase().includes(hex.toUpperCase())) {
          errors.push(`src/styles/${f} uses banned palette token ${hex}`);
        }
      }
    }
  }

  // 3. src/js/*.js inline.mjs export hygiene, determinism, zero browser dialogs, zero workspace leakage
  const jsDir = path.join(rootDir, 'src/js');
  if (fs.existsSync(jsDir)) {
    for (const f of fs.readdirSync(jsDir).filter((n) => n.endsWith('.js'))) {
      const raw = fs.readFileSync(path.join(jsDir, f), 'utf8');
      const stripped = stripCommentsForScan(raw);
      if (/^\s*export\s+\*/m.test(stripped) || /^\s*export\s+\{[^}]*\}\s+from\b/m.test(stripped)) {
        errors.push(`src/js/${f} uses forbidden export re-export form (incompatible with inline.mjs)`);
      }
      if (/^\s*export\s+let\b/m.test(stripped)) {
        errors.push(`src/js/${f} uses forbidden export let live binding (incompatible with inline.mjs)`);
      }
      if (/^\s*import\s+[\s\S]*?from\s+['"]node:/m.test(stripped)) {
        errors.push(`src/js/${f} contains Node-only static import`);
      }
      if (/\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(stripped)) {
        errors.push(`src/js/${f} calls forbidden browser alert/confirm/prompt dialog`);
      }
      if (DETERMINISTIC_MODULES.has(f) && /\bMath\.random\s*\(/.test(stripped)) {
        errors.push(`src/js/${f} uses Math.random() in deterministic module`);
      }
      if (/\.\.\/(?:_council|\.\.\/(?:reference|research))/.test(stripped)) {
        errors.push(`src/js/${f} contains implicit parent-workspace path traversal (CD-WF3-12)`);
      }
      if (/\b(?:boggle|scrabble)\b/i.test(stripped)) {
        errors.push(`src/js/${f} references banned commercial game name (CD-WF1-01)`);
      }
    }
  }

  // 4. tools/*.mjs workspace isolation check (excluding tools/raw-dir.mjs which strictly checks HSG_WORKSPACE)
  const toolsDir = path.join(rootDir, 'tools');
  if (fs.existsSync(toolsDir)) {
    for (const f of fs.readdirSync(toolsDir).filter((n) => n.endsWith('.mjs') && n !== 'raw-dir.mjs')) {
      const raw = fs.readFileSync(path.join(toolsDir, f), 'utf8');
      const stripped = stripCommentsForScan(raw);
      if (/['"`]\.\.\/(?:_council|\.\.\/(?:reference|research))/.test(stripped)) {
        errors.push(`tools/${f} implicitly traverses parent workspace without HSG_WORKSPACE (CD-WF3-12)`);
      }
    }
  }

  // 5. assets/manifest.json validity, asset file/hash parity & WebP budget
  const assetsDir = path.join(rootDir, 'assets');
  const manifestPath = path.join(assetsDir, 'manifest.json');
  let manifestData = null;
  if (!fs.existsSync(manifestPath)) {
    errors.push('assets/manifest.json missing (CD-WF6-08)');
  } else {
    try {
      manifestData = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (!manifestData || !Array.isArray(manifestData.files)) {
        errors.push('assets/manifest.json must contain a "files" array');
      } else {
        let totalWebpBytes = 0;
        for (const entry of manifestData.files) {
          totalWebpBytes += checkManifestEntry(assetsDir, entry, errors);
        }
        let pbrWebpBytes = 0;
        if (Array.isArray(manifestData.pbrFiles)) {
          for (const entry of manifestData.pbrFiles) {
            pbrWebpBytes += checkManifestEntry(assetsDir, entry, errors);
          }
          metrics.pbrFiles = manifestData.pbrFiles.length;
        }
        metrics.manifestFiles = manifestData.files.length;
        metrics.totalWebpBytes = totalWebpBytes + pbrWebpBytes;
        if (totalWebpBytes + pbrWebpBytes > ASSET_BUDGETS.maxTotalWebpBytes) {
          errors.push(`Total WebP bytes (${totalWebpBytes + pbrWebpBytes}) exceed ${ASSET_BUDGETS.maxTotalWebpBytes} budget`);
        }
      }
    } catch (e) {
      errors.push(`assets/manifest.json failed to parse: ${e.message}`);
    }
  }

  // 6. data/dict.b64.txt budget check
  const dictPath = path.join(rootDir, 'data/dict.b64.txt');
  if (fs.existsSync(dictPath)) {
    const dictBytes = fs.statSync(dictPath).size;
    metrics.dictB64Bytes = dictBytes;
    if (dictBytes > ASSET_BUDGETS.maxDawgBase64Bytes) {
      errors.push(`data/dict.b64.txt (${dictBytes} B) exceeds ${ASSET_BUDGETS.maxDawgBase64Bytes} B budget`);
    }
  }

  // 6b. Heading font CSS budget, vendor/ hygiene & SIL OFL 1.1 attribution (OQ-WF6-01, CD-WF3-11)
  const vendorDir = path.join(rootDir, 'vendor');
  const fontCssPath = path.join(vendorDir, 'font-heading.css');
  if (fs.existsSync(vendorDir)) {
    for (const entry of fs.readdirSync(vendorDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.woff2')) {
        errors.push(`vendor/${entry.name} is a raw .woff2 inside portal-synced vendor/ (CD-WF3-11: keep raw .woff2 in art-src/fonts/)`);
      }
    }
  }
  if (!fs.existsSync(fontCssPath)) {
    errors.push('vendor/font-heading.css missing — run node tools/build-fonts.mjs');
  } else {
    const fontCssBuf = fs.readFileSync(fontCssPath);
    const fontCss = fontCssBuf.toString('utf8');
    metrics.headingFontCssBytes = fontCssBuf.length;
    if (fontCssBuf.length > ASSET_BUDGETS.maxHeadingFontCssBytes) {
      errors.push(`vendor/font-heading.css (${fontCssBuf.length} B) exceeds ${ASSET_BUDGETS.maxHeadingFontCssBytes} B cap`);
    }
    if (/url\(\s*['"]?(?:https?:)?\/\//i.test(fontCss)) {
      errors.push('vendor/font-heading.css contains forbidden remote URL');
    }
    if (!fontCss.includes('font-family:"Arvo"') || !fontCss.includes('data:font/woff2;base64,')) {
      errors.push('vendor/font-heading.css must inline Arvo Bold 700 as data:font/woff2;base64');
    }
    if (!fs.existsSync(path.join(vendorDir, 'OFL.txt'))) {
      errors.push('vendor/OFL.txt missing SIL OFL 1.1 license copy');
    }
    if (!fs.existsSync(path.join(rootDir, 'data', 'LICENSES', 'Arvo-OFL.txt'))) {
      errors.push('data/LICENSES/Arvo-OFL.txt missing SIL OFL 1.1 attribution');
    }
  }
  const srcIndexPath = path.join(rootDir, 'src', 'index.html');
  if (fs.existsSync(srcIndexPath)) {
    const srcHtml = fs.readFileSync(srcIndexPath, 'utf8');
    if (/font-heading\.css/i.test(srcHtml)) {
      errors.push('src/index.html must not statically link vendor/font-heading.css (CD-WF3-11: load dynamically in src/js/art.js)');
    }
  }

  // 6c. Vendored MIT Three.js r186 (build-only sources in tools/vendor/three/, license in vendor/three/)
  //     & tree-shaken src/js/three-lib.js hygiene (OD-W4-01, W5-OD-01A, CD-WF6-13, W6-S6-02)
  const threeLicensePath = path.join(vendorDir, 'three', 'LICENSE');
  const toolsThreeDir = path.join(rootDir, 'tools', 'vendor', 'three');
  const threeLibPath = path.join(rootDir, 'src', 'js', 'three-lib.js');
  if (!fs.existsSync(threeLicensePath)) {
    errors.push('vendor/three/LICENSE missing (OD-W4-01 MIT license attribution)');
  }
  for (const rel of ['three.core.js', 'three.module.js']) {
    if (!fs.existsSync(path.join(toolsThreeDir, rel))) {
      errors.push(`tools/vendor/three/${rel} missing (OD-W4-01 / W6-S6-02 build-only Three.js r186 source)`);
    }
    if (fs.existsSync(path.join(vendorDir, 'three', rel))) {
      errors.push(`vendor/three/${rel} must not reside in portal-synced vendor/ (CD-WF6-13, W6-S6-02: keep in tools/vendor/three/)`);
    }
  }
  errors.push(...checkVendorUnreferencedJs(rootDir));
  if (!fs.existsSync(path.join(rootDir, 'data', 'LICENSES', 'Three-MIT.txt'))) {
    errors.push('data/LICENSES/Three-MIT.txt missing MIT license attribution');
  }
  if (!fs.existsSync(threeLibPath)) {
    errors.push('src/js/three-lib.js missing — run npm run build:three');
  } else {
    const threeSrc = fs.readFileSync(threeLibPath, 'utf8');
    metrics.threeLibBytes = Buffer.byteLength(threeSrc, 'utf8');
    if (!threeSrc.includes('export const THREE = __THREE;')) {
      errors.push('src/js/three-lib.js must export `export const THREE = __THREE;`');
    }
    if (/https?:\/\//i.test(threeSrc)) {
      errors.push('src/js/three-lib.js must not contain http(s):// URLs (sanitize in tools/build-three.mjs)');
    }
  }

  // 6d. Blender 5.2 LTS quantized mesh bundle hygiene (OD-W5-01, OD-W5-03, W6-BL-01)
  const piecesMeshPath = path.join(rootDir, 'src', 'js', 'pieces-mesh.js');
  if (!fs.existsSync(piecesMeshPath)) {
    errors.push('src/js/pieces-mesh.js missing — run npm run build:meshes');
  } else {
    const meshSrc = fs.readFileSync(piecesMeshPath, 'utf8');
    const meshCode = stripCommentsForScan(meshSrc);
    metrics.piecesMeshBytes = Buffer.byteLength(meshSrc, 'utf8');
    if (!meshCode.includes('export const MESHES = ')) {
      errors.push('src/js/pieces-mesh.js must export `export const MESHES = ...`');
    }
    if (/https?:\/\//i.test(meshCode) || /\bfetch\s*\(/.test(meshCode)) {
      errors.push('src/js/pieces-mesh.js must be 100% offline/file://-safe (zero URLs or fetch)');
    }
  }

  // 6e. Classic-script file:// parity bundles (OD-W6-01 / W6-S6-04)
  const artDataPath = path.join(assetsDir, 'art-data.js');
  if (!fs.existsSync(artDataPath)) {
    errors.push('assets/art-data.js missing — run node tools/build-art.mjs');
  } else {
    const artDataSrc = fs.readFileSync(artDataPath, 'utf8');
    metrics.artDataBytes = Buffer.byteLength(artDataSrc, 'utf8');
    if (artDataSrc.includes('\r')) {
      errors.push('assets/art-data.js must use LF line endings');
    }
    const artDataCode = stripCommentsForScan(artDataSrc);
    if (/https?:\/\//i.test(artDataCode) || /\bfetch\s*\(/.test(artDataCode)) {
      errors.push('assets/art-data.js must be 100% offline/file://-safe (zero URLs or fetch)');
    }
    try {
      const sandbox = { window: {} };
      vm.runInNewContext(artDataSrc, sandbox, { filename: 'assets/art-data.js' });
      const dataMap = sandbox.window.__HSG_ART_DATA;
      if (!dataMap || typeof dataMap !== 'object') {
        errors.push('assets/art-data.js must populate window.__HSG_ART_DATA');
      } else if (manifestData) {
        for (const entry of [...(manifestData.files || []), ...(manifestData.pbrFiles || [])]) {
          const uri = dataMap[entry.id];
          if (typeof uri !== 'string' || !uri.startsWith('data:image/webp;base64,')) {
            errors.push(`assets/art-data.js missing valid WebP data URI for "${entry.id}"`);
          }
        }
      }
    } catch (e) {
      errors.push(`assets/art-data.js failed to evaluate: ${e.message}`);
    }
  }

  const meshesDataPath = path.join(assetsDir, 'meshes-data.js');
  if (!fs.existsSync(meshesDataPath)) {
    errors.push('assets/meshes-data.js missing — run npm run build:meshes');
  } else {
    const meshesDataSrc = fs.readFileSync(meshesDataPath, 'utf8');
    metrics.meshesDataBytes = Buffer.byteLength(meshesDataSrc, 'utf8');
    if (meshesDataSrc.includes('\r')) {
      errors.push('assets/meshes-data.js must use LF line endings');
    }
    const meshesDataCode = stripCommentsForScan(meshesDataSrc);
    if (/https?:\/\//i.test(meshesDataCode) || /\bfetch\s*\(/.test(meshesDataCode)) {
      errors.push('assets/meshes-data.js must be 100% offline/file://-safe (zero URLs or fetch)');
    }
    try {
      const sandbox = { window: {} };
      vm.runInNewContext(meshesDataSrc, sandbox, { filename: 'assets/meshes-data.js' });
      const names = sandbox.window.__HSG_MESH_PIECE_NAMES;
      const data = sandbox.window.__HSG_MESHES_DATA;
      if (!Array.isArray(names) || names.length !== 10 || !data || typeof data !== 'object') {
        errors.push('assets/meshes-data.js must populate window.__HSG_MESH_PIECE_NAMES (10) & window.__HSG_MESHES_DATA');
      } else {
        for (const n of names) {
          if (!data[n] || !Array.isArray(data[n].g)) {
            errors.push(`assets/meshes-data.js missing piece "${n}"`);
          }
        }
      }
    } catch (e) {
      errors.push(`assets/meshes-data.js failed to evaluate: ${e.message}`);
    }
  }

  const defsDataPath = path.join(assetsDir, 'defs-data.js');
  if (!fs.existsSync(defsDataPath)) {
    errors.push('assets/defs-data.js missing — run node tools/build-defs.mjs');
  } else {
    const defsDataSrc = fs.readFileSync(defsDataPath, 'utf8');
    metrics.defsDataBytes = Buffer.byteLength(defsDataSrc, 'utf8');
    if (defsDataSrc.includes('\r')) {
      errors.push('assets/defs-data.js must use LF line endings');
    }
    const defsDataCode = stripCommentsForScan(defsDataSrc);
    if (/https?:\/\//i.test(defsDataCode) || /\bfetch\s*\(/.test(defsDataCode)) {
      errors.push('assets/defs-data.js must be 100% offline/file://-safe (zero URLs or fetch)');
    }
    try {
      const sandbox = { window: {} };
      vm.runInNewContext(defsDataSrc, sandbox, { filename: 'assets/defs-data.js' });
      if (typeof sandbox.window.__HSG_DEFS_B64 !== 'string' || sandbox.window.__HSG_DEFS_B64.length < 10000) {
        errors.push('assets/defs-data.js must populate window.__HSG_DEFS_B64');
      }
    } catch (e) {
      errors.push(`assets/defs-data.js failed to evaluate: ${e.message}`);
    }
  }
  if (!fs.existsSync(path.join(rootDir, 'data', 'LICENSES', 'OEWN-CC-BY-4.0.txt'))) {
    errors.push('data/LICENSES/OEWN-CC-BY-4.0.txt missing Open English WordNet CC BY 4.0 attribution');
  }

  if (fs.existsSync(srcIndexPath)) {
    const srcHtml = fs.readFileSync(srcIndexPath, 'utf8');
    if (/(?:art-data|meshes-data|defs-data)\.js/i.test(srcHtml)) {
      errors.push('src/index.html must not statically link assets/art-data.js, assets/meshes-data.js, or assets/defs-data.js (inline.mjs would double-ship them; load dynamically)');
    }
  }
  const mainJsPath = path.join(rootDir, 'src', 'js', 'main.js');
  if (fs.existsSync(mainJsPath)) {
    const mainCode = stripCommentsForScan(fs.readFileSync(mainJsPath, 'utf8'));
    if (/protocol\s*!==\s*['"]file:['"]/.test(mainCode)) {
      errors.push('src/js/main.js must not bypass WebGL table/PBR texture upload under file:// (W6-S6-04)');
    }
  }

  // 7. Built index.html existence, zero external URLs, raw/gzip budgets, and inlined ART_MANIFEST parity
  const builtPath = path.join(rootDir, 'index.html');
  if (!fs.existsSync(builtPath)) {
    errors.push('index.html is missing — run npm run build');
  } else {
    const htmlBuf = fs.readFileSync(builtPath);
    const html = htmlBuf.toString('utf8');
    const gzipBytes = zlib.gzipSync(htmlBuf, { level: 9 }).length;
    metrics.indexHtmlRawBytes = htmlBuf.length;
    metrics.indexHtmlGzipBytes = gzipBytes;

    if (htmlBuf.length > ASSET_BUDGETS.maxIndexHtmlRawBytes) {
      errors.push(`index.html raw size (${htmlBuf.length} B) exceeds ${ASSET_BUDGETS.maxIndexHtmlRawBytes} B cap`);
    }
    if (gzipBytes > ASSET_BUDGETS.maxIndexHtmlGzipBytes) {
      errors.push(`index.html gzip size (${gzipBytes} B) exceeds ${ASSET_BUDGETS.maxIndexHtmlGzipBytes} B cap`);
    }

    const noComments = html.replace(/<!--[\s\S]*?-->/g, '');
    if (/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(noComments) || /url\(\s*['"]?(?:https?:)?\/\//i.test(noComments)) {
      errors.push('index.html contains external http(s) or protocol-relative asset/link reference');
    }
    if (/data:font\/woff2/i.test(noComments)) {
      errors.push('index.html must not inline base64 WOFF2 font data (CD-WF3-11: load vendor/font-heading.css dynamically)');
    }

    // Verify inlined ART_MANIFEST parity with assets/manifest.json (CD-WF6-08)
    const m = /<script>\s*const\s+ART_MANIFEST\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/.exec(html);
    if (!m) {
      errors.push('index.html is missing inlined ART_MANIFEST from <!-- @inline ../assets/manifest.json as ART_MANIFEST -->');
    } else if (manifestData) {
      try {
        const inlined = JSON.parse(m[1]);
        if (JSON.stringify(inlined) !== JSON.stringify(manifestData)) {
          errors.push('index.html inlined ART_MANIFEST is out of sync with assets/manifest.json — run npm run build');
        }
      } catch (e) {
        errors.push(`index.html inlined ART_MANIFEST failed to parse: ${e.message}`);
      }
    }
  }

  // 8. Stage-2 ?art=0 Graybox Playwright suite gate (CD-WF2-12, WF-5 §3B)
  const testsDir = path.join(rootDir, 'tests');
  if (opts.requireStage2 || fs.existsSync(testsDir)) {
    const s2 = checkStage2Gate(rootDir);
    errors.push(...s2.errors);
    metrics.stage2Suites = s2.presentSuites.length;
  }

  return {
    ok: errors.length === 0,
    errors,
    metrics,
    staticOnly: Boolean(opts.staticOnly),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const staticOnly = process.argv.includes('--static');
  const requireStage2 = process.argv.includes('--stage2');
  const res = checkPipeline({ staticOnly, requireStage2 });
  if (!res.ok) {
    for (const e of res.errors) console.error('FAIL check-pipeline:', e);
    process.exit(1);
  }
  const m = res.metrics;
  console.log(
    `ok check-pipeline${staticOnly ? ' --static' : ''}${requireStage2 ? ' --stage2' : ''} (index=${((m.indexHtmlRawBytes || 0) / 1024).toFixed(1)} KB raw / ${((m.indexHtmlGzipBytes || 0) / 1024).toFixed(1)} KB gzip, dict=${((m.dictB64Bytes || 0) / 1024).toFixed(1)} KB, manifestFiles=${m.manifestFiles ?? 0}, stage2Suites=${m.stage2Suites ?? 0})`,
  );
}

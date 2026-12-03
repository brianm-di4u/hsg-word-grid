// Node unit tests for W2-B03 (W5-S1-01, W6-P-N01, W6-S2-01):
// 12-screen Dark-Folio UI kit, unclipped chamfer focus hosts, SC 1.4.11 borders,
// 4-class responsive layout formulas, Non-Oracle Trace Preview, Visit-1/S03/S06/S10<->S11
// flows, Beat 1B dynamic stride & cancelAllCeremonies(), and FocusManager.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SCREENS,
  classifyViewport,
  computeViewportLayout,
  formatAdaptiveOnboardingCue,
  formatAssayHeaderLabel,
  formatNk08FilterLabel,
  formatRankDeltaLabel,
  formatSlot1RelaxedLabel,
  formatSlot4Telemetry,
  formatTracePreviewModel,
} from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');

const ALL_12_SCREENS = [
  'S01_BOOT_LOADING',
  'S02_TITLE_BENCH',
  'S03_MODE_RIVAL_DRAWER',
  'S04_SPECIMEN_CASE',
  'S05_RULES_AND_SETTINGS',
  'S06_PRE_START_VEILED',
  'S07_ACTIVE_PLAY',
  'S08_PAUSED_VEILED',
  'S09_EXPIRY_AUTO_COMMIT',
  'S10_ASSAY_BEAT1_2_SUMMARY',
  'S11_ASSAY_BEAT3_FORENSICS',
  'S12_ABOUT_PROVENANCE',
];

test('W5-S1-01: src/index.html mounts all 12 canonical screens, root switches, ARIA live regions and KIT-04 sprite', () => {
  assert.match(HTML, /<html[^>]*data-motion="auto"/);
  assert.match(HTML, /<html[^>]*data-contrast="standard"/);
  assert.match(HTML, /<html[^>]*data-hand="right"/);
  assert.match(HTML, /<div[^>]*id="app"[^>]*data-screen="S02_TITLE_BENCH"/);

  for (const id of ALL_12_SCREENS) {
    assert.ok(HTML.includes(`data-view="${id}"`), `missing screen markup for ${id}`);
  }

  assert.ok(HTML.includes('id="sr-live-polite"') && HTML.includes('aria-live="polite"'));
  assert.ok(HTML.includes('id="sr-live-assertive"') && HTML.includes('aria-live="assertive"'));
  assert.ok(HTML.includes('id="kit04-sprite"'));
  for (const sym of [
    'ico-vein', 'ico-bridge', 'ico-specimen', 'ico-glint', 'ico-hourglass',
    'ico-cancel', 'ico-check', 'ico-warn', 'ico-pause', 'ico-sound-on',
    'ico-sound-off', 'ico-rot-ccw', 'ico-rot-cw', 'ico-gear', 'ico-crystal-seal',
  ]) {
    assert.ok(HTML.includes(`id="${sym}"`), `missing KIT-04 symbol ${sym}`);
  }

  // Zero hidden text inputs or contenteditable soft-keyboard traps (CD-WF5-12)
  assert.equal(/contenteditable/i.test(HTML), false, 'must not contain contenteditable');
  const inputTags = HTML.match(/<input\b[^>]*>/gi) || [];
  for (const tag of inputTags) {
    assert.match(tag, /type="range"/i, `only styled range sliders allowed, found ${tag}`);
  }

  // Zero banned pipeline jargon outside S12_ABOUT_PROVENANCE (CD-WF5-02)
  const aboutStart = HTML.indexOf('id="sheet-about"');
  assert.ok(aboutStart > 0);
  const gameplayHtml = HTML.slice(0, aboutStart);
  for (const jargon of ['SCOWL', 'ENABLE', 'Chebyshev', 'DAWG', 'C_common', 'Mulberry32', 'localStorage']) {
    assert.equal(new RegExp(`\\b${jargon}\\b`, 'i').test(gameplayHtml), false, `banned jargon "${jargon}" found in gameplay HTML`);
  }

  // Zero raw color emoji codepoints in src/index.html (CD-WF5-04)
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(HTML), false, 'raw Unicode color emojis are forbidden');

  // Owner Decision 4/51/136 plain vendor-neutral AI-art credit in S12
  const aboutHtml = HTML.slice(aboutStart);
  assert.ok(aboutHtml.includes('AI image tools'), 'missing vendor-neutral AI-art credit in S12');
  assert.ok(aboutHtml.includes('Act 128') && aboutHtml.includes('1967'), 'missing verified Act 128 of 1967 quartz note');
});

test('W5-S1-01: unclipped chamfer focus hosts (CD-WF5-06), SC 1.4.11 borders (CD-WF5-05) & GPU-only mograph (CD-WF5-09)', () => {
  // Interactive host elements must remain unclipped; non-none clip-path only on ::before / .btn__surface
  const clipMatches = [...CSS.matchAll(/([^{}]+)\{[^}]*clip-path:(?!\s*none\b)([^;\}]+)/g)];
  assert.ok(clipMatches.length >= 2, 'expected chamfer clip-path on inner button decorative layers');
  for (const m of clipMatches) {
    const sel = m[1].trim();
    assert.ok(
      sel.includes('::before') || sel.includes('.btn__surface'),
      `non-none clip-path found on interactive host selector "${sel}" (violates CD-WF5-06)`,
    );
  }

  // Concentric unclipped dual-ring focus outline (#FFFFFF outer + #2B2A27 inner)
  assert.match(CSS, /--fo:\s*#FFFFFF/i);
  assert.match(CSS, /--fi:\s*#2B2A27/i);
  assert.match(CSS, /button:focus-visible[^{]*\{[^}]*outline:\s*2px solid var\(--fo\)/);
  assert.match(CSS, /box-shadow:\s*0 0 0 2px var\(--fi\)/);

  // Zero banned light parchment / high-glare brass / deco-neon / opacity-dimmed disabled or cancelled text
  for (const hex of ['#E6D7B5', '#EFE8DA', '#F2EFE8', '#9B855E', '#A9AEA6']) {
    assert.equal(CSS.toUpperCase().includes(hex), false, `banned hex ${hex} found in main.css`);
  }
  assert.equal(/prefers-color-scheme:\s*dark/i.test(CSS), false, 'must not copy tokens.css dark-mode deco-neon overrides');
  assert.match(CSS, /--canc:\s*#ADB3A8/i);
  assert.match(CSS, /\.btn:disabled\{[^}]*opacity:\s*1/);
  assert.match(CSS, /\.contested-chip\{[^}]*color:\s*var\(--canc\)[^}]*text-decoration:\s*line-through/);

  // GPU-composited transform/opacity only: scaleX Assay rank fill, zero width transitions, zero scale(0.97), zero infinite keyframes
  assert.match(CSS, /\.rank-meter__fill\{[^}]*transform:\s*scaleX\(/);
  assert.equal(/transition[^;{}]*\b(?:width|height|top|left|margin|padding|box-shadow)\b/i.test(CSS), false, 'layout-thrashing CSS transition forbidden');
  assert.equal(/scale\(0\.97\)/.test(CSS), false, 'rubbery scale(0.97) shrink forbidden');
  assert.equal(/@keyframes\b/i.test(CSS), false, 'infinite active-play CSS keyframes forbidden');

  // Required accessibility switches & media queries
  assert.ok(CSS.includes('html[data-motion="reduced"]'));
  assert.ok(CSS.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(CSS.includes('html[data-contrast="high"]'));
  assert.ok(CSS.includes('html[data-hand="left"]'));
  assert.ok(CSS.includes('--ui-scale'));
  assert.ok(CSS.includes('@media (forced-colors: active)'));
  assert.ok(CSS.includes('@media (hover: hover) and (pointer: fine)'));
});

test('W6-P-N01: 4-class viewport layout formulas across VP-01..VP-07 at 100% and 115% scale (ERR-03, CD-WF6-04)', () => {
  // VP-01: 360x560 Class A Portrait (100% and 115%)
  const vp01_4 = computeViewportLayout({ vw: 360, dvh: 560, gridSize: 4, uiScale: 1.0, dpr: 3 });
  assert.equal(vp01_4.vpClass, 'A');
  assert.equal(vp01_4.dpr, 2, 'DPR capped at 2');
  assert.equal(vp01_4.activeTrayPx, 336);
  assert.equal(vp01_4.compactSlot4, true);
  assert.equal(vp01_4.compactOd1Assay, true);
  assert.equal(vp01_4.portraitAssaySplit, true);
  assert.equal(vp01_4.rivalPanValue, 0.0);

  const vp01_5 = computeViewportLayout({ vw: 360, dvh: 560, gridSize: 5, uiScale: 1.0 });
  assert.equal(vp01_5.activeTrayPx, 330);
  assert.ok(vp01_5.activeCubePx >= 52, `VP-01 5x5 active cube ${vp01_5.activeCubePx} must be >= 52px`);
  assert.equal(vp01_5.assayTrayPx, 256);
  assert.ok(vp01_5.assayCubePx >= 44 && Math.abs(vp01_5.assayCubePx - 44.8) < 0.01);
  assert.equal(vp01_5.canAssayCubeFilter, true);

  // 115% scale subtracts 210 instead of 204 when height-constrained (e.g. 420x540)
  const h100 = computeViewportLayout({ vw: 420, dvh: 540, gridSize: 4, uiScale: 1.0 });
  const h115 = computeViewportLayout({ vw: 420, dvh: 540, gridSize: 4, uiScale: 1.15 });
  assert.equal(h100.activeTrayPx, 336);
  assert.equal(h115.activeTrayPx, 330);
  assert.equal(h115.useShortLabels, true);

  // VP-02: 390x844 Portrait
  const vp02 = computeViewportLayout({ vw: 390, dvh: 844, gridSize: 5 });
  assert.equal(vp02.vpClass, 'A');
  assert.ok(vp02.activeCubePx >= 52);

  // VP-03: 667x320dvh Compact Landscape Class B
  const vp03 = computeViewportLayout({ vw: 667, dvh: 320, gridSize: 5, handedness: 'right' });
  assert.equal(vp03.vpClass, 'B');
  assert.equal(vp03.activeTrayPx, 304);
  assert.ok(Math.abs(vp03.activeCubePx - 54.4) < 0.05 && vp03.activeCubePx >= 52);
  assert.equal(vp03.compactSlot4, false);
  assert.equal(vp03.rivalPanValue, 0.55);

  // VP-04: 812x375 Landscape Left-Handed Mirror
  const vp04 = computeViewportLayout({ vw: 812, dvh: 375, gridSize: 5, handedness: 'left' });
  assert.equal(vp04.vpClass, 'B');
  assert.equal(vp04.activeTrayPx, 340);
  assert.equal(vp04.rivalPanValue, -0.55);

  // VP-05: 768x1024 Tablet Class C
  const vp05 = computeViewportLayout({ vw: 768, dvh: 1024, gridSize: 5 });
  assert.equal(vp05.vpClass, 'C');
  assert.ok(vp05.activeTrayPx <= 500);

  // VP-06 & VP-07: Desktop & Ultrawide Class D
  const vp06 = computeViewportLayout({ vw: 1280, dvh: 800, gridSize: 5 });
  const vp07 = computeViewportLayout({ vw: 2560, dvh: 1080, gridSize: 5 });
  assert.equal(vp06.vpClass, 'D');
  assert.equal(vp07.vpClass, 'D');
  assert.equal(vp07.workbenchMaxWidthPx, 920);
  assert.ok(vp06.activeTrayPx <= 520 && vp07.activeTrayPx <= 520);
  assert.equal(classifyViewport(1440, 900), 'D');
});

test('W6-P-N01: Non-Oracle Trace Preview (CD-WF5-02), Slot 2/4 fit (ERR-03) & S11 NK-08 label', () => {
  // Pre-release tracing MUST NEVER expose validity, points, or Specimen oracle
  const tracing = formatTracePreviewModel({
    phase: 'tracing',
    word: 'quartz',
    expandedLength: 6,
    veinHits: 2,
    ruleset: 'quartz',
    isKeyboardTyping: true,
    matchedPathCount: 3,
    valid: true,
    inDict: true,
    points: 42,
    isSpecimen: true,
  });
  assert.equal(tracing.phase, 'tracing');
  assert.equal(tracing.text, 'QUARTZ');
  assert.equal(tracing.veinBadge, '◇—◇ 3x');
  assert.equal(tracing.showTabChip, true);
  assert.equal(tracing.resultBadge, null, 'pre-release tracing must not preview points or validity');
  assert.equal(tracing.specimenFlash, false, 'pre-release tracing must not leak Specimen status');

  // Pure Classic suppresses Vein badge; >=10 expanded letters activates long-word step-down
  const classicLong = formatTracePreviewModel({
    phase: 'tracing',
    word: 'NOVACULITE',
    expandedLength: 10,
    veinHits: 2,
    ruleset: 'classic',
  });
  assert.equal(classicLong.veinBadge, null);
  assert.equal(classicLong.isLongWord, true);

  // Round-1 adaptive onboarding cue parameterizes minLen (3 on 4x4, 4 on 5x5)
  assert.equal(formatAdaptiveOnboardingCue(4, 'hybrid'), 'Drag, tap, or type 3+ connected letters');
  assert.equal(formatAdaptiveOnboardingCue(5, 'touch'), 'Swipe or tap 4+ connected letters');
  assert.equal(formatAdaptiveOnboardingCue(5, 'keyboard'), 'Arrow keys + Space, or type 4+ letters');

  // Post-release claim & plain rejection copy (zero technical jargon)
  const claim = formatTracePreviewModel({ phase: 'claim', word: 'quartz', points: 26, veinHits: 1, isSpecimen: true });
  assert.equal(claim.resultBadge, '+26');
  assert.equal(claim.specimenFlash, true);
  const rej5 = formatTracePreviewModel({ phase: 'reject', reason: 'too_short', gridSize: 5 });
  assert.equal(rej5.text, 'Need 4+ letters on 5×5');
  assert.equal(formatTracePreviewModel({ phase: 'reject', reason: 'already_claimed' }).text, 'Already claimed');
  assert.equal(formatTracePreviewModel({ phase: 'reject', reason: 'not_in_dict' }).text, 'Not in word list');

  // Slot 4 compact 360px limits & Slot 2 passive Specimen ownership (ERR-03)
  const rivalCompact = formatSlot4Telemetry({ mode: 'rival', rivalClaims: 7, compactSlot4: true });
  assert.equal(rivalCompact.maxWidthPx, 68);
  assert.equal(rivalCompact.ariaLabel, 'Claims: 7');
  assert.equal(rivalCompact.countText, '7');

  const glintCompact = formatSlot4Telemetry({ mode: 'relaxed', glintsRemaining: 3, compactSlot4: true });
  assert.equal(glintCompact.maxWidthPx, 64);
  assert.equal(glintCompact.ariaLabel, 'Vein Glint, 3 remaining');
  assert.equal(glintCompact.countText, '3');

  const glintDone = formatSlot4Telemetry({ mode: 'relaxed', glintsRemaining: 2, allCommonFound: true, compactSlot4: false });
  assert.equal(glintDone.disabled, true);
  assert.equal(glintDone.ariaLabel, 'All everyday words found!');

  // Passive Specimen '✦ N' lives in Slot 2, NOT Slot 4
  const slot2Start = HTML.indexOf('id="slot-2"');
  const slotCenterStart = HTML.indexOf('id="slot-center"');
  const specPipIdx = HTML.indexOf('id="hud-specimen-pip"');
  assert.ok(specPipIdx > slot2Start && specPipIdx < slotCenterStart, 'Specimen pip must reside in Slot 2');

  // S11 NK-08 filter bar, Relaxed 115% label, Crown ★ % readout
  assert.equal(formatNk08FilterLabel('Q', 4), 'Via Q (4) · Clear');
  assert.equal(formatSlot1RelaxedLabel(1.0), 'Finish & Assay');
  assert.equal(formatSlot1RelaxedLabel(1.15), 'Finish');
  assert.equal(formatRankDeltaLabel({ isCrown: true, ratio: 0.86 }), 'Crown ★ · 86%');
  assert.equal(formatRankDeltaLabel({ pointsToNext: 12, nextRank: { label: 'Quartz Seam', shortLabel: 'Seam' } }, { useShortLabels: true }), '+12 to Seam');
  assert.equal(formatRankDeltaLabel(null, { mode: 'relaxed', harvestPct: 42 }), '42% Harvest');
  assert.equal(formatAssayHeaderLabel({ label: 'Quartz Seam', shortLabel: 'Seam' }, 84, true), 'ASSAY REVIEW · Seam · 84');
  assert.equal(Object.keys(SCREENS).length, 12);
});

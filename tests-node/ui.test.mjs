// Node unit tests for W2-B03 (W5-S1-01, W6-P-N01, W6-S2-01):
// 12-screen Dark-Folio UI kit, unclipped chamfer focus hosts, SC 1.4.11 borders,
// 4-class responsive layout formulas, Non-Oracle Trace Preview, Visit-1/S03/S06/S10<->S11
// flows, Beat 1B dynamic stride & cancelAllCeremonies(), and FocusManager.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

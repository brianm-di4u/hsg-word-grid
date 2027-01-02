// Node unit tests for W2-B03 (W5-S1-01, W6-P-N01, W6-S2-01):
// 12-screen Dark-Folio UI kit, unclipped chamfer focus hosts, SC 1.4.11 borders,
// 4-class responsive layout formulas, Non-Oracle Trace Preview, Visit-1/S03/S06/S10<->S11
// flows, Beat 1B dynamic stride & cancelAllCeremonies(), and FocusManager.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { KINEMATICS } from '../src/js/config.js';
import { createVirtualClock } from '../src/js/clock.js';
import {
  bindRovingGroup,
  createFocusManager,
  resolveEscapeAction,
  setInert,
} from '../src/js/focus.js';
import {
  SCREENS,
  classifyViewport,
  computeTitleModel,
  computeViewportLayout,
  createAssayCeremonyController,
  createUiController,
  formatAdaptiveOnboardingCue,
  formatAssayHeaderLabel,
  formatCubeOrientationHint,
  formatGraphicsQualityStatus,
  formatNk08FilterLabel,
  formatRankDeltaLabel,
  formatRivalDrawerCard,
  formatRivalShortName,
  formatS06PreStartModel,
  formatSlot1RelaxedLabel,
  formatSlot4Telemetry,
  formatTracePreviewModel,
  requiresPauseConfirm,
  resolveInitialAssayScreen,
  syncOverflowScrollCue,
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

  // Zero hidden text inputs or contenteditable soft-keyboard traps during active gameplay (CD-WF5-12);
  // only styled range sliders and the modal #wc-input search field inside #sheet-wordcheck are allowed
  assert.equal(/contenteditable/i.test(HTML), false, 'must not contain contenteditable');
  const inputTags = HTML.match(/<input\b[^>]*>/gi) || [];
  for (const tag of inputTags) {
    const isRange = /type="range"/i.test(tag);
    const isWordCheck = /id="wc-input"/i.test(tag) && /type="search"/i.test(tag);
    assert.ok(isRange || isWordCheck, `only styled range sliders or #wc-input allowed, found ${tag}`);
  }
  const wcSheetIdx = HTML.indexOf('id="sheet-wordcheck"');
  const wcInputIdx = HTML.indexOf('id="wc-input"');
  assert.ok(wcSheetIdx > 0 && wcInputIdx > wcSheetIdx, '#wc-input resides inside modal #sheet-wordcheck, outside gameplay HUD');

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
  assert.match(CSS, /\.contested-chip\{[^}]*color:\s*var\(--canc\)[^}]*opacity:\s*1/);
  assert.match(CSS, /\.contested-chip__txt\{[^}]*text-decoration:\s*line-through/);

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

  // Round-1 adaptive onboarding cue parameterizes minLen (3 on 4x4, 4 on 5x5), modality, and Tap-Only (W1-S5-11, W6-S2-04)
  assert.equal(formatAdaptiveOnboardingCue(4, 'hybrid'), 'Drag or type 3+ letters');
  assert.equal(formatAdaptiveOnboardingCue(5, 'hybrid'), 'Drag or type 4+ letters');
  assert.equal(formatAdaptiveOnboardingCue(5, 'touch'), 'Swipe 4+ letters and lift');
  assert.equal(formatAdaptiveOnboardingCue(5, 'touch', true), 'Tap 4+ letters, tap last again');
  assert.equal(formatAdaptiveOnboardingCue(5, 'keyboard'), 'Type 4+ letters, press Enter');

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
  assert.equal(Object.keys(SCREENS).length, 13);

  // W6-P-N01 & W5-OD-01D hotfix: Trace Preview reserves non-overlapping badge lanes (tracing/claim & Specimen flash at CLS 0) & #assay-next-dig sits inside #assay-word-list
  assert.match(CSS, /\.trace-pill\.has-badges\s+\.trace-pill__text\{[^}]*margin-right:\s*12\dpx/);
  assert.match(CSS, /\.trace-pill\.has-badges\[data-phase="specimen"\]\s+\.trace-pill__text\{[^}]*margin-right:\s*16\dpx/);
  assert.match(CSS, /\.micro-badge--specimen\{[^}]*width:\s*(?:9[4-9]|1[0-1]\d)px[^}]*translate3d\(-38px,0,0\)/);
  assert.match(CSS, /\.trace-pill\[data-phase="specimen"\]\s+\.micro-badge--vein\{[^}]*translate3d\(-38px,0,0\)/);
  assert.ok(HTML.includes('id="assay-word-list" class="assay-word-list" role="tabpanel" aria-label="Tray word list"></div>\n</div>\n<div id="assay-next-dig"'), '#assay-next-dig docks visibly above #assay-replay-bar outside #assay-word-list (W6-S2-02)');
  const td = makeFakeDom();
  for (const id of ['trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'hud-specimen-pip']) td.makeNode('span', id);
  const tui = createUiController({ document: td });
  tui.updateTracePreview({ phase: 'empty', gridSize: 5, ruleset: 'quartz' });
  assert.equal(td.getElementById('trace-pill').classList.contains('has-badges'), false);
  tui.updateTracePreview({ phase: 'tracing', word: 'DISQUALIFICATIONS', expandedLength: 17, gridSize: 5, ruleset: 'quartz', veinHits: 2, isKeyboardTyping: true, matchedPathCount: 2 });
  assert.equal(td.getElementById('trace-pill').classList.contains('has-badges'), true);
  tui.destroy();
});

// Minimal fake DOM node & document for Node-level FocusManager / Ceremony / Controller tests
function makeFakeDom() {
  const byIdMap = new Map();
  let activeEl = null;

  function makeNode(tag, id = '') {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      id,
      disabled: false,
      isConnected: true,
      inert: false,
      textContent: '',
      scrollTop: 0,
      children,
      style: { setProperty() {} },
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : f ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: (k) => attrs.has(k),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (ch) => { ch.parentNode = node; children.push(ch); return ch; },
      replaceChildren: () => { children.length = 0; },
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener: (t, fn) => { listeners.get(t)?.delete(fn); },
      dispatch: (t, evt = {}) => {
        const e = { target: node, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...evt };
        for (const fn of listeners.get(t) || []) fn(e);
        return e;
      },
      focus: () => { activeEl = node; },
      click: () => node.dispatch('click'),
      closest: () => null,
      querySelectorAll: (sel) => {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (sel.includes('role="tab"') && (c.getAttribute('role') === 'tab' || c.getAttribute('role') === 'radio')) out.push(c);
            else if (sel.includes('button:') && c.tagName === 'BUTTON' && !c.disabled && !c.hasAttribute('hidden')) out.push(c);
            else if (sel.includes('[data-orient-val]') && c.hasAttribute('data-orient-val')) out.push(c);
            walk(c);
          }
        };
        walk(node);
        return out;
      },
    };
    if (id) byIdMap.set(id, node);
    return node;
  }

  const doc = {
    documentElement: makeNode('html'),
    get activeElement() { return activeEl; },
    setActive(el) { activeEl = el; },
    getElementById: (id) => byIdMap.get(id) || null,
    createElement: (tag) => makeNode(tag),
    makeNode,
  };
  return doc;
}

test('Reset waits for the save lock, honours cancellation and settles the right prompt once', async () => {
  const doc = makeFakeDom();
  const open = doc.makeNode('button', 'btn-reset-save');
  const prompt = doc.makeNode('div', 'reset-inline-confirm');
  const erase = doc.makeNode('button', 'btn-reset-confirm-yes');
  const keep = doc.makeNode('button', 'btn-reset-confirm-no');
  const requests = [];
  let writes = 0;
  const ui = createUiController({ document: doc, callbacks: {
    onResetSave: current => new Promise(resolve => requests.push(() => {
      if (current()) writes++;
      resolve();
    })),
  } });
  ui.bindDomControls();
  open.click();
  erase.click();
  erase.click();
  assert.ok(!prompt.hasAttribute('hidden'), 'do not signal completion while waiting for a writer');
  assert.equal(requests.length, 1, 'only one request per prompt');
  keep.click();
  open.click();
  erase.click();
  requests.shift()();
  await Promise.resolve();
  assert.equal(writes, 0, 'the cancelled callback cannot erase a save');
  assert.ok(!prompt.hasAttribute('hidden'), 'an earlier request cannot close this confirmation');
  requests.shift()();
  await Promise.resolve();
  assert.equal(writes, 1);
  assert.ok(prompt.hasAttribute('hidden'));
  assert.equal(doc.activeElement, open);
  ui.destroy();
});

test('W6-S2-01: Visit-1 Title Weighting (OQ-WF6-05), Owner Decision 1 banner & S03 Direct AI Rivals', () => {
  // Visit 1: Quick Dig primary above Daily Dig ('1 Shot Today'), Specimen peek hidden
  const v1 = computeTitleModel({ roundsCompleted: 0, dailyStatus: 'unplayed', specimenCollected: 0 });
  assert.equal(v1.isVisit1, true);
  assert.equal(v1.dailyCoHero, false);
  assert.equal(v1.dailyMainLabel, 'Daily Dig');
  assert.equal(v1.dailyCueText, '1 Shot Today');
  assert.equal(v1.showDailyCue, true);
  assert.equal(v1.showSpecimenPeek, false);

  // Visit 2+: Daily Dig promoted to co-hero, Specimen peek visible
  const v2 = computeTitleModel({ roundsCompleted: 2, dailyStatus: 'unplayed', specimenCollected: 5 });
  assert.equal(v2.isVisit1, false);
  assert.equal(v2.dailyCoHero, true);
  assert.equal(v2.showSpecimenPeek, true);
  assert.equal(v2.specimenPeekText, '5/28 Specimens');

  // Same-day Daily resume & completion states
  const vRes = computeTitleModel({ roundsCompleted: 1, dailyStatus: 'in_progress', dailyRemainingMs: 95000 });
  assert.equal(vRes.dailyMainLabel, 'Resume Daily — 1:35');
  assert.equal(vRes.dailyCoHero, true);

  const vDone = computeTitleModel({ roundsCompleted: 3, dailyStatus: 'completed' });
  assert.equal(vDone.dailyMainLabel, 'Daily Complete · Practice');
  assert.equal(vDone.dailyCoHero, false);

  // Owner Decision 1 upfront banner & dismiss-to-chip + hero flex cap <= 152px
  const od1 = computeTitleModel({ roundsCompleted: 0, newerVersionBlocked: true, od1Dismissed: false });
  assert.equal(od1.isReadOnly, true);
  assert.equal(od1.showOd1Banner, true);
  assert.equal(od1.showOd1Chip, false);
  const od1Dis = computeTitleModel({ roundsCompleted: 0, newerVersionBlocked: true, od1Dismissed: true });
  assert.equal(od1Dis.showOd1Banner, false);
  assert.equal(od1Dis.showOd1Chip, true);
  const vp01 = computeViewportLayout({ vw: 360, dvh: 560 });
  assert.ok(vp01.titleHeroMaxPx <= 168 && vp01.titleHeroOd1MaxPx <= 152);

  // S03 Direct AI Rivals drawer: zero open sliders (CD-WF5-03), single gear link, Contested-Claim rule, Tier 1 Boone default
  const s03Start = HTML.indexOf('id="sheet-modes"');
  const s03End = HTML.indexOf('</section>', s03Start);
  const s03Html = HTML.slice(s03Start, s03End);
  assert.equal(/type="range"/i.test(s03Html), false, 'S03 Mode Drawer must have zero open audio sliders (CD-WF5-03)');
  assert.ok(s03Html.includes('id="btn-mode-settings"'), 'S03 must link to S05 via single header gear button');
  assert.ok(s03Html.includes('Words you both find cancel to 0 pts'), 'S03 must include mandatory first-match Contested-Claim rule');
  assert.match(s03Html, /id="mtab-rival"[^>]*aria-selected="true"/, 'S03 must default to AI Rivals tab');

  const booneCard = formatRivalDrawerCard('boone', { wins: 2, bestMargin: 18 });
  assert.equal(booneCard.tier, 1);
  assert.equal(booneCard.metaLine, '✓ Defeated · Best +18');
  assert.ok(booneCard.fieldTagLine1.includes('Boone') && booneCard.fieldTagLine2.length > 0 && booneCard.boast.length > 0);

  const doc = makeFakeDom();
  doc.makeNode('div', 'app');
  doc.makeNode('section', 'sheet-modes');
  doc.makeNode('div', 's03-rival-list');
  doc.makeNode('button', 'mtab-rival');
  doc.makeNode('button', 'btn-more-modes');
  const ui = createUiController({ document: doc });
  const opened = ui.openModeDrawer();
  assert.equal(opened.mode, 'rival', 'openModeDrawer() must default directly to AI Rivals tab');
  assert.equal(opened.rivalId, 'boone', 'openModeDrawer() must pre-select Tier 1 Caleb Boone');

  // W6-S2-01 hotfix: Dr. Evelyn Vance short name ("Dr. Vance", never "Dr.") + tightened OD1 copy + S03 gear OD1 preservation
  assert.equal(formatRivalShortName('vance'), 'Dr. Vance');
  assert.equal(formatRivalShortName('boone'), 'Caleb');
  assert.equal(od1.od1Message, 'Newer save detected — won’t overwrite it.');
  assert.ok(od1.od1Message.length <= 42, 'OD1 Title banner copy fits 360px without ellipsis clipping');

  const d2 = makeFakeDom();
  for (const id of ['app', 'screen-title', 'screen-workbench', 'sheet-backdrop', 'sheet-modes', 'sheet-settings', 's03-rival-list', 'btn-s03-launch-label', 'btn-mode-settings', 'mtab-rival', 'btn-more-modes', 'rtab-settings', 'rtab-howto', 'rpanel-settings', 'rpanel-howto', 's05-tabs', 's05-od1-badge', 'btn-reset-save', 'reset-inline-confirm', 'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text']) {
    d2.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  }
  let gearCbArgs = null;
  const ui2 = createUiController({
    document: d2,
    callbacks: { onOpenSettingsFromDrawer: (p) => { gearCbArgs = p; ui2.openSettings({ ...p, newerVersionBlocked: true }); } },
  });
  ui2.bindDomControls();
  ui2.applyTitleState({ roundsCompleted: 0, newerVersionBlocked: true });
  ui2.openModeDrawer({ rivalId: 'vance' });
  assert.equal(d2.getElementById('btn-s03-launch-label').textContent, 'Challenge Dr. Vance · Open Sluice');
  d2.getElementById('btn-mode-settings').click();
  assert.ok(gearCbArgs && gearCbArgs.returnFocusId === 'btn-more-modes', 'S03 gear icon routes through onOpenSettingsFromDrawer');
  assert.equal(d2.getElementById('s05-od1-badge').hasAttribute('hidden'), false, 'S03 gear preserves #s05-od1-badge under OD1');
  assert.equal(d2.getElementById('btn-reset-save').disabled, true, 'S03 gear keeps #btn-reset-save disabled under OD1');
  ui2.destroy();
});

test('W6-S2-01: Stateless S06 Pure Classic BELOW primary latch (CD-WF6-07), parameterized strip & S08 Pause guards', () => {
  // DOM placement: s06-classic-row strictly BELOW btn-s06-latch
  const latchIdx = HTML.indexOf('id="btn-s06-latch"');
  const classicIdx = HTML.indexOf('id="s06-classic-row"');
  assert.ok(latchIdx > 0 && classicIdx > latchIdx, 'S06 Pure Classic toggle must sit strictly BELOW primary latch (CD-WF6-07)');

  // Stateless-safe: visible on ALL visits (Visit 1 AND Visit 5+), locked ONLY when resuming dailyInProgress
  const s06v1 = formatS06PreStartModel({ mode: 'daily', gridSize: 4, ruleset: 'quartz', roundsCompleted: 0 });
  const s06v5 = formatS06PreStartModel({ mode: 'daily', gridSize: 5, ruleset: 'classic', roundsCompleted: 5 });
  const s06res = formatS06PreStartModel({ mode: 'daily', gridSize: 4, ruleset: 'classic', dailyInProgress: { remainingMs: 62000, foundWords: ['PINE', 'ROCK'] }, roundsCompleted: 2 });
  assert.equal(s06v1.showClassicToggle, true);
  assert.equal(s06v5.showClassicToggle, true);
  assert.equal(s06v1.classicToggleLocked, false);
  assert.equal(s06res.classicToggleLocked, true);
  assert.equal(s06res.latchLabel, 'Resume Dig');
  assert.equal(s06res.resumeInfo, 'Daily Dig in Progress · 1:02 Left · 2 Words Claimed');

  // Parameterized strip uses 'letters' (NEVER 'cubes'), renders dark-folio chips with 0 ASCII brackets, and swaps Veins when Pure Classic is ON (W6-S4-04)
  assert.equal(s06v1.iconStripText, 'Trace 3+ letters · ◇ 2× Vein · ◇—◇ 3× Bridge');
  assert.equal(formatS06PreStartModel({ gridSize: 5, ruleset: 'quartz' }).iconStripText, 'Trace 4+ letters · ◇ 2× Vein · ◇—◇ 3× Bridge');
  assert.equal(s06v5.iconStripText, 'Trace 4+ letters · Clear Quartz Only · 1× Classic');
  assert.deepEqual(
    s06v1.iconStripChips.map((c) => [c.text, c.tone]),
    [['Trace 3+ letters', 'base'], ['◇ 2× Vein', 'vein'], ['◇—◇ 3× Bridge', 'vein']],
  );
  assert.deepEqual(
    s06v5.iconStripChips.map((c) => [c.text, c.tone]),
    [['Trace 4+ letters', 'base'], ['Clear Quartz Only · 1× Classic', 'classic']],
  );
  assert.equal(/[\[\]]/.test(s06v1.iconStripText) || /[\[\]]/.test(s06v5.iconStripText), false, 'W6-S4-04: zero literal square brackets in S06 strip');
  assert.equal(s06v1.iconStripText.toLowerCase().includes('cubes'), false);

  // S08 Pause confirmation rules (CD-WF5-03)
  assert.equal(requiresPauseConfirm({ mode: 'daily', action: 'daily_save_exit', claimedWords: 10, elapsedMs: 90000 }), false);
  assert.equal(requiresPauseConfirm({ mode: 'daily', action: 'daily_finish_early', claimedWords: 0, elapsedMs: 1000 }), true);
  assert.equal(requiresPauseConfirm({ mode: 'relaxed', action: 'relaxed_finish', claimedWords: 1, elapsedMs: 5000 }), true);
  assert.equal(requiresPauseConfirm({ mode: 'solo', action: 'quit', claimedWords: 0, elapsedMs: 5000 }), false);
  assert.equal(requiresPauseConfirm({ mode: 'solo', action: 'quit', claimedWords: 1, elapsedMs: 2000 }), true);
  assert.equal(requiresPauseConfirm({ mode: 'solo', action: 'restart', claimedWords: 0, elapsedMs: 10000 }), true);
});

function advanceClock(clock, ms) {
  let rem = ms;
  while (rem > 0) {
    const d = Math.min(100, rem);
    clock.step(d);
    rem -= d;
  }
}

test('W6-S2-01: Portrait S10<->S11 routing (ERR-10), Beat 1B <=800ms stride / >=48ms audio throttle & cancelAllCeremonies()', () => {
  // Portrait (360x560) 0-Specimen Solo/Daily/Relaxed -> direct S11; Rival or >=1 Specimen -> S10
  for (const mode of ['solo', 'daily', 'relaxed']) {
    const r0 = resolveInitialAssayScreen({ vpClass: 'A', dvh: 560, mode, unlockedSpecimenCount: 0, missedCount: 14 });
    assert.equal(r0.initialScreen, SCREENS.S11_ASSAY_BEAT3_FORENSICS, `Portrait 0-Specimen ${mode} must open directly in S11`);
    assert.equal(r0.summaryExpanded, false);
  }
  const rSpec = resolveInitialAssayScreen({ vpClass: 'A', dvh: 560, mode: 'solo', unlockedSpecimenCount: 1, missedCount: 14 });
  assert.equal(rSpec.initialScreen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(rSpec.inspectCtaLabel, 'Inspect Missed Words (14)');

  const rRival = resolveInitialAssayScreen({ vpClass: 'A', dvh: 560, mode: 'rival', unlockedSpecimenCount: 0, hasBuriedSpecimen: true });
  assert.equal(rRival.initialScreen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(rRival.inspectCtaLabel, 'Trace Buried Specimen ✦');

  const rLand = resolveInitialAssayScreen({ vpClass: 'B', dvh: 320, mode: 'solo', unlockedSpecimenCount: 0 });
  assert.equal(rLand.initialScreen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);

  // Reversible Portrait S10 <-> S11 toggle preserves scroll/tab/selection
  const doc = makeFakeDom();
  for (const id of ['app', 'assay-heading', 'assay-word-list', 'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer', 'assay-summary', 'assay-forensics', 'assay-replay-bar', 'assay-rival-box', 'beat1b-list', 'tally-player-gross', 'tally-rival-gross', 'tally-player-net', 'tally-rival-net', 'tally-contested-count', 'rival-outcome-seal', 'btn-beat1-skip', 'btn-heartbreaker', 'heartbreaker-text', 'assay-specimen-box', 'btn-assay-open-case']) {
    doc.makeNode('div', id);
  }
  const clock = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 1000 });
  const toggleEvents = [];
  const ui = createUiController({
    document: doc, clock,
    callbacks: { onAssayViewToggle: (nxt, s) => toggleEvents.push({ nxt, tab: s.forensicsTab }) },
  });
  ui.applyViewportLayout({ vw: 360, dvh: 560 });
  ui.openAssay({ mode: 'solo', score: 44, unlockedSpecimenCount: 0, forensicsTab: 'veins', selectedWord: 'QUARTZ' });
  assert.equal(ui.getScreen(), SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  doc.getElementById('assay-word-list').scrollTop = 128;
  const toS10 = ui.toggleAssayView();
  assert.equal(toS10.screen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(doc.getElementById('btn-assay-toggle').getAttribute('aria-expanded'), 'true');
  const backS11 = ui.toggleAssayView();
  assert.equal(backS11.screen, SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(backS11.snapshot.forensicsTab, 'veins');
  assert.equal(backS11.snapshot.selectedWord, 'QUARTZ');
  assert.equal(doc.getElementById('assay-word-list').scrollTop, 128);
  assert.deepEqual(toggleEvents, [
    { nxt: SCREENS.S10_ASSAY_BEAT1_2_SUMMARY, tab: 'veins' },
    { nxt: SCREENS.S11_ASSAY_BEAT3_FORENSICS, tab: 'veins' },
  ], 'toggleAssayView() synchronously notifies onAssayViewToggle callback');

  // Beat 1B dynamic <=800ms stride + >=48ms audio throttle (<=16 ticks) on 40 contested words (ERR-01)
  const audioTickTimes = [];
  let cancelAudioCalls = 0, extCancelCalls = 0;
  const cer = createAssayCeremonyController({
    clock, document: doc, isReducedMotion: () => false,
    onBeat1BAudioTick: () => audioTickTimes.push(clock.now()),
    onCancelAudio: () => cancelAudioCalls++,
    onExternalCancel: () => extCancelCalls++,
  });
  const contested40 = Array.from({ length: 40 }, (_, i) => ({
    word: `WORD${i}`, playerPoints: 4, rivalPoints: 4, isSpecimen: i === 0,
  }));
  const settlement = {
    rivalName: 'Arthur "Old Seam" Mercer',
    playerGrossScore: 180, rivalGrossScore: 170, playerContestedScore: 160,
    playerNetScore: 20, rivalNetScore: 20, contestedCount: 40,
    contestedWords: contested40, outcome: 'tie', outcomeLabel: 'Shared Claim — Tie',
    heartbreaker: contested40[0],
  };
  const info = cer.startShowdown(settlement, { expiryAtMs: clock.now() });
  assert.equal(info.strideMs, 19);
  assert.ok(info.totalBeat1BMs <= 800, `Beat 1B total ${info.totalBeat1BMs}ms must be <= 800ms`);
  assert.equal(cer.getPhase(), 'beat1a');

  // At +200ms (<300ms expiry guard): skip and Replay both blocked
  clock.step(200);
  assert.equal(cer.skipBeat1().reason, 'expiry_guard');
  assert.equal(cer.canTriggerReplay().reason, 'expiry_guard');

  // At +320ms (>=300ms & <=360ms): direct unskipped Replay IS armed
  clock.step(120);
  assert.equal(cer.canTriggerReplay().allowed, true, 'direct unskipped Replay must be clickable by <=360ms');

  // Run Beat 1B to completion (~1400ms total <= 2200ms)
  for (let k = 0; k < 12; k++) clock.step(120);
  assert.equal(cer.getPhase(), 'settled');
  assert.equal(cer.getRevealedContested(), 40);
  assert.equal(cer.isIdle(), true);
  assert.ok(audioTickTimes.length >= 1 && audioTickTimes.length <= 16, `audio ticks ${audioTickTimes.length} must be <= 16`);
  for (let i = 1; i < audioTickTimes.length; i++) {
    assert.ok(audioTickTimes[i] - audioTickTimes[i - 1] >= 48, `audio interval ${audioTickTimes[i] - audioTickTimes[i - 1]}ms must be >= 48ms`);
  }
  // Cancelled Specimen chip retains Graphite struck text + unstruck Rose ✦ sub-badge
  const firstChip = doc.getElementById('beat1b-list').children[0];
  assert.equal(firstChip.className, 'contested-chip');
  assert.equal(firstChip.children[0].className, 'contested-chip__txt');
  assert.equal(firstChip.children[1].className, 'contested-chip__spec');

  // Frame-1 skipBeat1() + 220ms skip-only Replay arm-guard
  const tSkipStart = clock.now();
  cer.startShowdown(settlement, { expiryAtMs: tSkipStart });
  advanceClock(clock, 310); // pass 300ms expiry floor
  const sk = cer.skipBeat1();
  assert.equal(sk.skipped, true);
  assert.equal(cer.getPhase(), 'settled');
  assert.equal(cer.canTriggerReplay().reason, 'skip_arm_guard', 'Replay must hold 220ms arm-guard strictly after skip');
  advanceClock(clock, 225);
  assert.equal(cer.canTriggerReplay().allowed, true);

  // Early Replay mid-Beat-1B synchronously cancels all timers via cancelAllCeremonies() (CD-WF5-10)
  const ticksBefore = audioTickTimes.length;
  cer.startShowdown(settlement, { expiryAtMs: clock.now() });
  advanceClock(clock, 650); // inside Beat 1B with pending timers
  assert.ok(cer.getPendingTimerCount() > 0);
  const hadActive = cer.cancelAllCeremonies();
  assert.equal(hadActive, true);
  assert.equal(cer.getPendingTimerCount(), 0);
  assert.equal(cer.getActiveDomAnims(), 0);
  assert.equal(cer.isIdle(), true);
  assert.ok(cancelAudioCalls >= 2 && extCancelCalls >= 1);
  const ticksAfterCancel = audioTickTimes.length;
  advanceClock(clock, 2000);
  assert.equal(audioTickTimes.length, ticksAfterCancel, 'zero Beat 1B audio ticks may leak after cancelAllCeremonies()');
  assert.ok(ticksAfterCancel >= ticksBefore);

  // Reduced-motion resolves Beat 1 immediately (0ms) with static settled Clear Claims
  const cerReduced = createAssayCeremonyController({ clock, document: doc, isReducedMotion: () => true });
  const rinfo = cerReduced.startShowdown(settlement);
  assert.equal(rinfo.immediate, true);
  assert.equal(cerReduced.getPhase(), 'settled');
  assert.equal(cerReduced.isIdle(), true);
});

test('W6-S2-01: FocusManager inert traps, single-layer replacement, lazy-safe return, roving groups, Escape & 0:00.0 guard', () => {
  const doc = makeFakeDom();
  const clock = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 5000 });
  const bgTitle = doc.makeNode('main', 'screen-title');
  const bgWb = doc.makeNode('section', 'screen-workbench');
  const triggerBtn = doc.makeNode('button', 'btn-more-modes');
  const sheet = doc.makeNode('section', 'sheet-modes');
  const b1 = doc.makeNode('button', 'b1');
  const b2 = doc.makeNode('button', 'b2');
  sheet.appendChild(b1); sheet.appendChild(b2);
  const sheet2 = doc.makeNode('section', 'sheet-settings');
  const s2b1 = doc.makeNode('button', 's2b1');
  sheet2.appendChild(s2b1);

  const fm = createFocusManager({ document: doc, clock });
  let s1CloseReason = null;
  fm.openLayer({ id: 'S03', containerEl: sheet, backgroundEls: [bgTitle, bgWb], returnFocusEl: triggerBtn, returnFocusId: 'btn-more-modes', onClose: (r) => { s1CloseReason = r; } });
  assert.equal(fm.getInertCount(), 2);
  assert.equal(bgTitle.inert, true);
  assert.equal(bgTitle.getAttribute('aria-hidden'), 'true');
  assert.equal(doc.activeElement, b1);

  // Tab & Shift+Tab wrap inside active sheet
  doc.setActive(b2);
  const eFwd = { key: 'Tab', shiftKey: false, prevented: false, preventDefault() { this.prevented = true; } };
  assert.equal(fm.handleTabTrap(eFwd), true);
  assert.equal(eFwd.prevented, true);
  assert.equal(doc.activeElement, b1);

  const eBack = { key: 'Tab', shiftKey: true, prevented: false, preventDefault() { this.prevented = true; } };
  assert.equal(fm.handleTabTrap(eBack), true);
  assert.equal(doc.activeElement, b2);

  // Single-layer replacement (no nested modal stack, CD-WF5-01) inherits previous layer's retId (NOT layer.id!)
  const anonTrig = doc.makeNode('button', '');
  fm.openLayer({ id: 'S03', containerEl: sheet, backgroundEls: [bgTitle, bgWb], returnFocusEl: anonTrig, returnFocusId: 'btn-more-modes', onClose: (r) => { s1CloseReason = r; } });
  doc.setActive(null);
  fm.openLayer({ id: 'S05', containerEl: sheet2, backgroundEls: [bgTitle, bgWb] });
  assert.equal(s1CloseReason, 'replaced');
  assert.equal(fm.getActiveLayer().id, 'S05');

  // Lazy-safe focus return when original trigger node is detached (CD-WF3-12)
  anonTrig.isConnected = false;
  const freshBtn = doc.makeNode('button', 'btn-more-modes'); // replaces in doc.getElementById
  fm.closeLayer('button');
  assert.equal(bgTitle.inert, false);
  assert.equal(bgTitle.hasAttribute('aria-hidden'), false);
  assert.equal(doc.activeElement, freshBtn, 'FocusManager must restore via inherited returnFocusId when original node detached');

  // Roving tabindex group
  const group = doc.makeNode('div', 'tabs');
  const t1 = doc.makeNode('button', 't1'); t1.setAttribute('role', 'tab'); t1.setAttribute('tabindex', '0');
  const t2 = doc.makeNode('button', 't2'); t2.setAttribute('role', 'tab'); t2.setAttribute('tabindex', '-1');
  const t3 = doc.makeNode('button', 't3'); t3.setAttribute('role', 'tab'); t3.setAttribute('tabindex', '-1');
  group.appendChild(t1); group.appendChild(t2); group.appendChild(t3);
  const selected = [];
  const unbind = bindRovingGroup(group, { onSelect: (el) => selected.push(el.id) });
  group.dispatch('keydown', { key: 'ArrowRight', target: t1 });
  assert.equal(t2.getAttribute('tabindex'), '0');
  assert.equal(t1.getAttribute('tabindex'), '-1');
  assert.equal(doc.activeElement, t2);
  group.dispatch('keydown', { key: 'End', target: t2 });
  assert.equal(doc.activeElement, t3);
  group.dispatch('keydown', { key: 'Home', target: t3 });
  assert.equal(doc.activeElement, t1);
  assert.deepEqual(selected, ['t2', 't3', 't1']);
  unbind();

  // Strict 4-tier Escape precedence (WF-5 §5C)
  assert.equal(resolveEscapeAction({ hasInlineConfirm: true, hasTopLayer: true, isActivePlay: true, chainLength: 3 }), 'dismiss_inline_confirm');
  assert.equal(resolveEscapeAction({ hasTopLayer: true, isActivePlay: true, chainLength: 3 }), 'close_top_layer');
  assert.equal(resolveEscapeAction({ isActivePlay: true, chainLength: 3 }), 'clear_chain');
  assert.equal(resolveEscapeAction({ isActivePlay: true, chainLength: 0 }), 'pause');
  assert.equal(resolveEscapeAction({ isPaused: true }), 'resume');
  assert.equal(resolveEscapeAction({}), 'noop');

  // 0:00.0 Expiry Guard: 300ms + !event.repeat + post-keyup for pre-expiry held keys (ERR-10)
  const heading = doc.makeNode('h2', 'assay-heading');
  fm.armExpiryGuard(['Enter'], heading);
  assert.equal(doc.activeElement, heading);
  assert.equal(fm.shouldBlockExpiryKey({ key: ' ', repeat: false }), true, 'Space blocked <300ms');
  advanceClock(clock, 350);
  assert.equal(fm.shouldBlockExpiryKey({ key: ' ', repeat: true }), true, 'event.repeat always blocked');
  assert.equal(fm.shouldBlockExpiryKey({ key: ' ', repeat: false }), false, 'fresh Space allowed after 300ms');
  assert.equal(fm.shouldBlockExpiryKey({ key: 'Enter', repeat: false }), true, 'held Enter stays blocked until keyup');
  fm.recordKeyUp('Enter');
  assert.equal(fm.shouldBlockExpiryKey({ key: 'Enter', repeat: false }), false, 'fresh Enter allowed after keyup');

  // Feature-guarded setInert works cleanly even on plain object without inert prop
  const fallbackEl = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } };
  setInert(fallbackEl, true);
  assert.equal(fallbackEl.attrs['aria-hidden'], 'true');
  setInert(fallbackEl, false);
  assert.equal(fallbackEl.attrs['aria-hidden'], undefined);
});

test('W5-OD-02: Title Bench exposes 1-click Quick Dig 4x4 & 5x5 row and S03 desktop drawer avatar is 44x44 without ellipsis', () => {
  const rowIdx = HTML.indexOf('class="title-quick-row"');
  const q4Idx = HTML.indexOf('id="btn-quick-dig"');
  const q5Idx = HTML.indexOf('id="btn-quick-dig-5"');
  const dailyIdx = HTML.indexOf('id="btn-daily-dig"');
  assert.ok(rowIdx > 0 && q4Idx > rowIdx && q5Idx > q4Idx && dailyIdx > q5Idx, 'Quick Dig 4x4 and 5x5 sit together in .title-quick-row above Daily Dig');
  assert.match(HTML, /id="btn-quick-dig"[^>]*class="[^"]*btn--primary[^"]*btn--hero/);
  assert.match(HTML, /id="btn-quick-dig-5"[^>]*class="[^"]*btn--primary[^"]*btn--hero/);
  assert.ok(HTML.includes('Quick Dig 4×4') && HTML.includes('3+ letters · 3m'), 'Quick Dig 4x4 label & meta present');
  assert.ok(HTML.includes('Quick Dig 5×5') && HTML.includes('4+ letters · 3m'), 'Quick Dig 5x5 label & meta present');

  const v1 = computeTitleModel({ roundsCompleted: 0, dailyStatus: 'unplayed' });
  assert.equal(v1.quickDig4.gridSize, 4);
  assert.equal(v1.quickDig5.gridSize, 5);
  assert.equal(v1.dailyCoHero, false, 'Visit-1 weighting kept intact');

  assert.match(CSS, /\.title-quick-row\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(CSS, /@media \(max-height: 500px\)[\s\S]*\.btn--hero\{min-height:48px\}/);
  assert.equal(/\.rival-card \.rival-pip__avatar\{width:52px/.test(CSS), false, 'Desktop S03 rival avatar must not be 52px');
  assert.match(CSS, /@media \(min-width: 960px\)[\s\S]*\.rival-card \.rival-pip__avatar\{width:44px;height:44px\}/);
  assert.equal(/\.rival-card__name\{[^}]*text-overflow:\s*ellipsis/.test(CSS), false, 'Rival card name does not ellipsis-truncate');
});

test('W5-OD-03: S05 Settings & S03 Mode Drawer mount Auto/Aligned/Random Cube Orientation controls with dynamic hints', () => {
  // Both S03 and S05 contain accessible 3-option radiogroups with zero banned jargon
  const s03Html = HTML.slice(HTML.indexOf('id="sheet-modes"'), HTML.indexOf('id="sheet-specimens"'));
  const s05Html = HTML.slice(HTML.indexOf('id="sheet-settings"'), HTML.indexOf('id="sheet-about"'));
  assert.ok(s03Html.includes('id="s03-orient-group"') && s03Html.includes('id="s03-orient-hint"'));
  assert.ok(s05Html.includes('id="set-orient-group"') && s05Html.includes('id="set-orient-hint"'));
  for (const val of ['auto', 'aligned', 'random']) {
    assert.ok(s03Html.includes(`data-orient-val="${val}"`), `S03 has ${val} cube orientation radio`);
    assert.ok(s05Html.includes(`data-orient-val="${val}"`), `S05 has ${val} cube orientation radio`);
  }

  // Dynamic hint copy matches OD-W4-03 difficulty-linked auto rules
  assert.ok(formatCubeOrientationHint('auto', { mode: 'rival', rivalId: 'boone' }).includes('Aligned'));
  assert.ok(formatCubeOrientationHint('auto', { mode: 'rival', rivalId: 'holloway' }).includes('rotated'));
  assert.ok(formatCubeOrientationHint('auto', { mode: 'relaxed' }).includes('Aligned'));
  assert.ok(formatCubeOrientationHint('auto', { mode: 'solo' }).includes('rotated'));
  assert.ok(formatCubeOrientationHint('auto', { mode: 'daily' }).includes('rotated'));
  assert.ok(formatCubeOrientationHint('aligned').includes('upright'));
  assert.ok(formatCubeOrientationHint('random').includes('0°/90°/180°/270°'));

  // Clicking S03 orientation control updates setup and fires onCubeOrientationChange
  const doc = makeFakeDom();
  for (const id of ['app', 'screen-title', 'screen-workbench', 'sheet-backdrop', 'sheet-modes', 's03-rival-list', 's03-orient-group', 's03-orient-hint', 'mtab-rival', 'btn-more-modes', 'btn-s03-launch-label']) {
    doc.makeNode(id.startsWith('btn-') || id.startsWith('mtab-') ? 'button' : 'div', id);
  }
  const grp = doc.getElementById('s03-orient-group');
  for (const val of ['auto', 'aligned', 'random']) {
    const b = doc.makeNode('button', `opt-orient-${val}`);
    b.setAttribute('role', 'radio');
    b.setAttribute('data-orient-val', val);
    b.setAttribute('aria-checked', val === 'auto' ? 'true' : 'false');
    grp.appendChild(b);
  }
  const changed = [];
  const ui = createUiController({
    document: doc,
    callbacks: { onCubeOrientationChange: (v) => changed.push(v) },
  });
  ui.bindDomControls();
  ui.openModeDrawer({ defaultTab: 'rival', rivalId: 'boone', cubeOrientation: 'auto' });
  assert.ok(doc.getElementById('s03-orient-hint').textContent.includes('Aligned'));
  doc.getElementById('opt-orient-random').click();
  assert.deepEqual(changed, ['random']);
  assert.equal(ui.getModeSetup().cubeOrientation, 'random');
  assert.ok(doc.getElementById('s03-orient-hint').textContent.includes('0°/90°/180°/270°'));
  ui.destroy();
});

test('W5-OD-01D: desktop full-bleed cedar workbench split-pane CSS & brass-trimmed dark-folio HUD invariants', () => {
  const deskStart = CSS.indexOf('@media (min-width: 960px) and (min-height: 600px){');
  assert.ok(deskStart > 0, 'Desktop Class D media query present');
  const deskBlock = CSS.slice(deskStart);

  // Full-bleed desktop workbench removes the boxy 920px outer cap & side margins
  assert.match(deskBlock, /\.view--workbench\{max-width:none;width:100%;height:100dvh;padding:0;gap:0;grid-template-columns:minmax\(0,1fr\) clamp\(316px,25vw,368px\)/);
  assert.match(deskBlock, /html\[data-hand="left"\] \.view--workbench\{grid-template-columns:clamp\(316px,25vw,368px\) minmax\(0,1fr\)/);
  assert.match(deskBlock, /\.tray-wrap,html\[data-art="painted"\] \.tray-wrap\{width:100%;height:100%;border:0;border-radius:0;background:transparent;box-shadow:none\}/);

  // Right dark-folio HUD cabinet carries brass divider trim & Assay splits cleanly without crowding tray
  assert.match(deskBlock, /border-left:2px solid var\(--br2\)/);
  assert.match(deskBlock, /clamp\(344px,27\.5vw,404px\)/);

  // W5-S2-06: Pre-start (S06) and Pause (S08) share the same full-bleed covered cedar lid + side rail layout
  assert.match(deskBlock, /\.bench-root:is\(\[data-screen\^="S06"\],\[data-screen\^="S08"\]\) \.view--workbench\{grid-template-columns:minmax\(0,1fr\) clamp\(316px,25vw,368px\);grid-template-rows:minmax\(0,1fr\);grid-template-areas:"tray rail"/);
  assert.match(deskBlock, /\.veil-panel--paused\{bottom:18px/);
});

test('W6-BL-03: S05 Settings & S08 Pause Options mount 4-way Visual Quality controls, >=44px CSS & status readout', () => {
  const s05Html = HTML.slice(HTML.indexOf('id="sheet-settings"'), HTML.indexOf('id="sheet-about"'));
  const pauseHtml = HTML.slice(HTML.indexOf('id="ppanel-options"'), HTML.indexOf('id="ppanel-rules"'));

  assert.ok(s05Html.includes('id="set-quality-group"') && s05Html.includes('id="set-quality-status"'), 'S05 mounts Visual Quality group & status');
  assert.ok(pauseHtml.includes('id="pause-quality-group"') && pauseHtml.includes('id="pause-quality-status"'), 'Pause Options mounts Visual Quality mirror & status');
  for (const val of ['auto', 'ultra', 'high', '25d']) {
    assert.ok(s05Html.includes(`data-quality-val="${val}"`), `S05 has ${val} quality radio`);
    assert.ok(pauseHtml.includes(`data-quality-val="${val}"`), `Pause Options has ${val} quality radio`);
  }

  // 4-column segmented grid maintains >= 44px touch targets with unclipped interactive hosts
  assert.match(CSS, /\.seg-group--4\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(CSS, /\.seg-group--4 \.seg-btn\{min-width:44px;/);

  // Active-tier status readout formatter across all resolved tiers & fallback reasons (zero banned jargon)
  const sUltra = formatGraphicsQualityStatus({ resolvedTier: 'ultra' });
  const sHigh = formatGraphicsQualityStatus({ resolvedTier: 'high' });
  const s25d = formatGraphicsQualityStatus({ resolvedTier: '25d', fallbackReason: 'manual-25d' });
  const sSlow = formatGraphicsQualityStatus({ resolvedTier: '25d', fallbackReason: 'slow_frames' });
  const sSw = formatGraphicsQualityStatus({ resolvedTier: '25d', fallbackReason: 'software-gl' });
  const sUrl = formatGraphicsQualityStatus({ resolvedTier: 'high', queryOverride: true });
  assert.equal(sUltra, 'Active: Ultra 3D Workbench');
  assert.equal(sHigh, 'Active: High 3D Workbench');
  assert.equal(s25d, 'Active: Classic 2.5D Tabletop');
  assert.equal(sSlow, 'Active: Classic 2.5D Tabletop (Performance Mode)');
  assert.equal(sSw, 'Active: Classic 2.5D Tabletop (Compatibility Mode)');
  assert.equal(sUrl, 'Active: High 3D Workbench · URL override');
  for (const line of [sUltra, sHigh, s25d, sSlow, sSw, sUrl]) {
    assert.equal(/\b(SCOWL|ENABLE|Chebyshev|DAWG|C_common|Mulberry32|localStorage)\b/i.test(line), false, `zero jargon in "${line}"`);
  }

  // setGraphicsQualityStatus syncs both S05 and Pause Options radiogroups + roving ArrowRight keyboard nav
  const doc = makeFakeDom();
  for (const id of ['set-quality-group', 'pause-quality-group', 'set-quality-status', 'pause-quality-status']) {
    doc.makeNode(id.endsWith('status') ? 'p' : 'div', id);
  }
  for (const [gid, prefix] of [['set-quality-group', 'set-quality'], ['pause-quality-group', 'pause-quality']]) {
    const grp = doc.getElementById(gid);
    for (const val of ['auto', 'ultra', 'high', '25d']) {
      const b = doc.makeNode('button', `${prefix}-${val}`);
      b.setAttribute('role', 'radio');
      b.setAttribute('data-quality-val', val);
      b.setAttribute('aria-checked', val === 'auto' ? 'true' : 'false');
      b.setAttribute('tabindex', val === 'auto' ? '0' : '-1');
      grp.appendChild(b);
    }
  }
  const clicked = [];
  for (const id of ['set-quality-ultra', 'pause-quality-high']) {
    doc.getElementById(id).addEventListener('click', () => clicked.push(id));
  }
  const ui = createUiController({ document: doc });
  ui.bindDomControls();
  const statusTxt = ui.setGraphicsQualityStatus({ setting: 'high', resolvedTier: 'high' });
  assert.equal(statusTxt, sHigh);
  assert.equal(doc.getElementById('set-quality-status').textContent, sHigh);
  assert.equal(doc.getElementById('pause-quality-status').textContent, sHigh);
  assert.equal(doc.getElementById('set-quality-high').getAttribute('aria-checked'), 'true');
  assert.equal(doc.getElementById('set-quality-auto').getAttribute('aria-checked'), 'false');
  assert.equal(doc.getElementById('pause-quality-high').getAttribute('aria-checked'), 'true');
  assert.equal(doc.getElementById('pause-quality-high').getAttribute('tabindex'), '0');

  // ArrowRight inside S05 quality radiogroup moves focus & activates next radio
  doc.getElementById('set-quality-group').dispatch('keydown', { key: 'ArrowRight', target: doc.getElementById('set-quality-auto') });
  assert.equal(doc.activeElement, doc.getElementById('set-quality-ultra'));
  assert.ok(clicked.includes('set-quality-ultra'), 'roving ArrowRight activates Ultra radio in S05');
  ui.destroy();
});

test('W6-S2-11: #rpanel-howto documents tray-proportional Assay Ranks with zero jargon & pulseRankPromotion toggles .is-promoted cleanly', () => {
  // 1. Verify #rpanel-howto copy explains tray-scaled ranks without pipeline jargon (CD-WF5-02)
  const howtoStart = HTML.indexOf('id="rpanel-howto"');
  const howtoEnd = HTML.indexOf('id="rpanel-settings"', howtoStart);
  assert.ok(howtoStart > 0 && howtoEnd > howtoStart, '#rpanel-howto panel exists in src/index.html');
  const howtoHtml = HTML.slice(howtoStart, howtoEnd);
  assert.match(howtoHtml, /Assay Ranks \(Pebble to Crown\).*scale to each tray/i, '#rpanel-howto explains tray-proportional Assay Ranks using real rank endpoints');
  assert.equal(/\bGeode\b/i.test(howtoHtml), false, '#rpanel-howto must never reference non-existent Geode rank');
  assert.equal(/\b(C_common|SCOWL|ENABLE|Chebyshev|DAWG|Trie|Mulberry32|localStorage)\b/i.test(howtoHtml), false, 'Zero pipeline jargon in #rpanel-howto');

  // 2. Verify CSS .rank-meter__label.is-promoted has ochre highlight + reduced-motion static parity
  assert.match(CSS, /\.rank-meter__label\.is-promoted\{[^}]*color:var\(--och\)/, '.rank-meter__label.is-promoted highlights in ochre');
  assert.match(CSS, /html\[data-motion="reduced"\][^\n]*\.rank-meter__label\.is-promoted[^\n]*transform:none!important/, 'Reduced motion disables scale transform while preserving ochre highlight');

  // 3. pulseRankPromotion adds .is-promoted on #hud-rank-delta, clears after durationMs on virtual clock & cancels synchronously
  const clk = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 0 });
  const doc = makeFakeDom();
  const delta = doc.makeNode('span', 'hud-rank-delta');
  const ui = createUiController({ document: doc, clock: clk });
  assert.equal(delta.classList.contains('is-promoted'), false);

  ui.pulseRankPromotion(1200);
  assert.equal(delta.classList.contains('is-promoted'), true, 'pulseRankPromotion applies .is-promoted synchronously');
  clk.advance(1100);
  assert.equal(delta.classList.contains('is-promoted'), true, '.is-promoted stays active before duration expires');
  clk.advance(150);
  assert.equal(delta.classList.contains('is-promoted'), false, '.is-promoted clears automatically on virtual clock');

  // cancelAllCeremonies clears .is-promoted synchronously
  ui.pulseRankPromotion(1200);
  assert.equal(delta.classList.contains('is-promoted'), true);
  ui.cancelAllCeremonies();
  assert.equal(delta.classList.contains('is-promoted'), false, 'cancelAllCeremonies removes .is-promoted synchronously');
  ui.destroy();
});

test('W6-P-N01: Frame-1 title field badge uses verified OQ-WF6-08 Ouachita/Garland County copy (never pairs Mount Ida with Garland County)', () => {
  const m = HTML.match(/<span[^>]*id="title-field-tag"[^>]*>([^<]+)<\/span>/);
  assert.ok(m, '#title-field-tag exists in src/index.html');
  const badgeText = m[1].trim();
  assert.equal(badgeText, 'Ouachita Quartz · Hot Springs, Garland County, AR', 'Locked OQ-WF6-08 Frame-1 badge copy');
  assert.equal(/Mount Ida[^<]*Garland County|Garland County[^<]*Mount Ida/i.test(badgeText), false, 'Never misplaces Mount Ida in Garland County');
});

test('W6-P-N06: Visual Quality status labels use plain-language Ouachita workbench copy with zero toolchain/shader jargon (CD-WF5-02, CD-WF6-13)', () => {
  const banned = /\b(Blender|Sculpted|2048px|1024px|Shadows|Canvas|WebGL|Shader|Three\.js)\b/i;
  for (const id of ['set-quality-status', 'pause-quality-status']) {
    const m = HTML.match(new RegExp(`id="${id}"[^>]*>([^<]+)<`));
    assert.ok(m, `#${id} exists in src/index.html`);
    assert.equal(m[1].trim(), 'Active: Ultra 3D Workbench', `#${id} fallback copy is plain-language`);
    assert.equal(banned.test(m[1]), false, `#${id} contains zero toolchain/shader jargon`);
  }
  const cases = [
    [{ resolvedTier: 'ultra' }, 'Active: Ultra 3D Workbench'],
    [{ resolvedTier: 'high' }, 'Active: High 3D Workbench'],
    [{ resolvedTier: '25d', fallbackReason: 'manual-25d' }, 'Active: Classic 2.5D Tabletop'],
    [{ resolvedTier: '25d', fallbackReason: 'slow_frames' }, 'Active: Classic 2.5D Tabletop (Performance Mode)'],
    [{ resolvedTier: '25d', fallbackReason: 'software-gl' }, 'Active: Classic 2.5D Tabletop (Compatibility Mode)'],
    [{ resolvedTier: 'high', queryOverride: true }, 'Active: High 3D Workbench · URL override'],
  ];
  for (const [input, expected] of cases) {
    const actual = formatGraphicsQualityStatus(input);
    assert.equal(actual, expected);
    assert.equal(banned.test(actual), false, `zero toolchain/shader jargon in "${actual}"`);
  }
});

test('W6-P-N03: openPauseVeil gates Daily Save/Finish strictly on official Daily (never Practice Daily) and avoids calling Practice "official"', () => {
  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-workbench', 'pause-rail', 'veil-paused',
    'btn-pause-resume', 'btn-pause-resume-rail',
    'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish',
    'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
  ]) {
    doc.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  }
  const ui = createUiController({ document: doc });

  // 1. Official Daily Dig shows Save & Exit + Finish Early, hides Restart/Quit
  ui.openPauseVeil({ mode: 'daily', isPracticeDaily: false, remainingMs: 125000 });
  assert.equal(doc.getElementById('btn-pause-daily-save').hasAttribute('hidden'), false, 'Official Daily shows Save & Exit');
  assert.equal(doc.getElementById('btn-pause-daily-finish').hasAttribute('hidden'), false, 'Official Daily shows Finish Early');
  assert.equal(doc.getElementById('btn-pause-restart').hasAttribute('hidden'), true, 'Official Daily hides Restart');
  assert.equal(doc.getElementById('btn-pause-quit').hasAttribute('hidden'), true, 'Official Daily hides Quit');

  // 2. Practice (Unranked) Daily Dig MUST hide Daily Save/Finish and show honest Restart Practice + Exit to Title
  ui.openPauseVeil({ mode: 'daily', isPracticeDaily: true, remainingMs: 125000 });
  assert.equal(doc.getElementById('btn-pause-daily-save').hasAttribute('hidden'), true, 'Practice Daily hides Save & Exit');
  assert.equal(doc.getElementById('btn-pause-daily-finish').hasAttribute('hidden'), true, 'Practice Daily hides Finish Daily Early');
  assert.equal(doc.getElementById('btn-pause-restart').hasAttribute('hidden'), false, 'Practice Daily shows Restart Practice');
  assert.equal(doc.getElementById('btn-pause-quit').hasAttribute('hidden'), false, 'Practice Daily shows Exit to Title');
  assert.equal(doc.getElementById('btn-pause-restart-label').textContent, 'Restart Practice');

  // Confirmation copy during Practice Daily never calls the run "official"
  const rRestart = ui.requestPauseAction('restart', { mode: 'daily', isPracticeDaily: true, claimedWords: 2, elapsedMs: 15000 });
  assert.equal(rRestart.prompted, true);
  assert.equal(/\bofficial\b/i.test(doc.getElementById('pause-confirm-text').textContent), false, 'Practice restart confirm never claims official');
  assert.match(doc.getElementById('pause-confirm-text').textContent, /Practice/i);

  const rQuit = ui.requestPauseAction('quit', { mode: 'daily', isPracticeDaily: true, claimedWords: 2, elapsedMs: 15000 });
  assert.equal(rQuit.prompted, true);
  assert.equal(/\bofficial\b/i.test(doc.getElementById('pause-confirm-text').textContent), false, 'Practice quit confirm never claims official');

  // 3. Regular Solo restores "Restart Tray"
  ui.openPauseVeil({ mode: 'solo', isPracticeDaily: false, remainingMs: 125000 });
  assert.equal(doc.getElementById('btn-pause-restart-label').textContent, 'Restart Tray');

  ui.destroy();
});

test('W6-S3-08: #btn-rival-pip is a non-interactive <div role="status"> (not a dead focusable <button>)', () => {
  const m = HTML.match(/<([a-z0-9]+)\b[^>]*id="btn-rival-pip"[^>]*>/i);
  assert.ok(m, '#btn-rival-pip exists in src/index.html');
  assert.equal(m[1].toLowerCase(), 'div', '#btn-rival-pip is a <div>, not a <button>');
  assert.match(m[0], /role="status"/, '#btn-rival-pip has role="status"');
  assert.equal(/tabindex=/i.test(m[0]), false, '#btn-rival-pip is non-focusable');
  const cssRule = CSS.match(/\.rival-pip\{[^}]+\}/);
  assert.ok(cssRule, '.rival-pip CSS rule exists');
  assert.equal(/cursor\s*:\s*pointer/i.test(cssRule[0]), false, '.rival-pip does not display a dead pointer cursor');
});

test('W6-S5-05: WebKit/Chromium .cedar-range slider runnable-track paints --pct active teal fill', () => {
  assert.match(
    CSS,
    /\.cedar-range::-webkit-slider-runnable-track\{[^}]*linear-gradient\(to right,\s*var\(--sl\)\s+var\(--pct,50%\),\s*var\(--well\)\s+var\(--pct,50%\)\)/,
    'WebKit slider track paints --sl -> --well gradient using --pct'
  );
  for (const [id, pct] of [['set-sfx-range', '85%'], ['pause-sfx-range', '85%'], ['set-music-range', '55%'], ['pause-music-range', '55%']]) {
    assert.match(HTML, new RegExp(`id="${id}"[^>]*style="--pct:${pct}"`), `#${id} initializes --pct:${pct}`);
  }
});

test('W6-S5-03: Pause consolidates to single rail #btn-pause-resume-rail CTA, slims #veil-paused off compass rose & unmasks square mobile S08 cedar lid (CD-WF6-10)', () => {
  // 1. Duplicate #btn-pause-resume over the lid is removed; #btn-pause-resume-rail sits above Pause tablist
  assert.equal(HTML.includes('id="btn-pause-resume"'), false, 'Duplicate #btn-pause-resume over lid is removed');
  const railStart = HTML.indexOf('id="pause-rail"');
  const resumeIdx = HTML.indexOf('id="btn-pause-resume-rail"', railStart);
  const tablistIdx = HTML.indexOf('role="tablist"', railStart);
  assert.ok(railStart > 0 && resumeIdx > railStart && resumeIdx < tablistIdx, '#btn-pause-resume-rail sits persistently above Pause tablist');

  // 2. #veil-paused uses non-occluding bottom-tucked badge styling; mobile S08 no longer clamps tray-wrap to 120px stripes
  assert.match(CSS, /\.veil-panel--paused\{[^}]*top:auto;[^}]*bottom:/, '.veil-panel--paused tucks below lid handle off compass rose');
  assert.match(CSS, /\.veil-panel--paused\{[^}]*background:transparent/, '.veil-panel--paused removes opaque stripe overlay');
  assert.equal(/\.bench-root\[data-screen\^="S08"\] \.tray-wrap\{[^}]*height:120px/.test(CSS), false, 'Mobile S08 no longer collapses tray-wrap to 120px');
  assert.match(CSS, /\.bench-root\[data-screen\^="S08"\] \.tray-wrap\{[^}]*--pause-tray-size/, 'Mobile S08 sizes tray-wrap via square --pause-tray-size');

  // 3. computeViewportLayout exposes proportional square pauseTrayPx for mobile portrait & openPauseVeil focuses #btn-pause-resume-rail
  const l360 = computeViewportLayout({ vw: 360, dvh: 560, gridSize: 4 });
  const l390 = computeViewportLayout({ vw: 390, dvh: 844, gridSize: 4 });
  assert.ok(l360.pauseTrayPx >= 176 && l360.pauseTrayPx <= 210, `360x560 pauseTrayPx (${l360.pauseTrayPx}) fits lid + rail without overflow`);
  assert.ok(l390.pauseTrayPx >= 240 && l390.pauseTrayPx <= 280, `390x844 pauseTrayPx (${l390.pauseTrayPx}) frames full 3D cedar lid`);

  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-workbench', 'pause-rail', 'veil-paused', 'btn-pause-resume-rail',
    'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish',
    'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit', 'pause-inline-confirm',
  ]) doc.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  const ui = createUiController({ document: doc });
  ui.openPauseVeil({ mode: 'solo', remainingMs: 120000 });
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-resume-rail'), 'openPauseVeil focuses sole #btn-pause-resume-rail CTA');
  ui.destroy();
});

test('W6-S1-09: Active Timer mounts always-visible draining hourglasses (mobile compact + desktop rail) with 0.000 CLS & blends mobile 3D stage edges', () => {
  assert.equal(/\.hud-timer__ico\[hidden\]\{[^}]*visibility:hidden/.test(CSS), false, 'Removed invisible left-gap reservation from .hud-timer__ico[hidden]');
  assert.match(CSS, /\.hud-timer\{[^}]*position:relative;justify-content:center/, '.hud-timer centers timer capsule cleanly');
  assert.ok(HTML.includes('id="hud-hourglass-compact"'), 'Compact animated SVG hourglass mounts inside #hud-timer-box');
  assert.ok(HTML.includes('id="hud-hourglass-desktop"') && HTML.includes('id="hud-hourglass-card"'), 'Dedicated Desktop rail animated SVG hourglass mounts in #workbench-rail');
  assert.match(CSS, /\.hud-hourglass-card\{/, 'Desktop hourglass rail card is styled cleanly with zero @keyframes');
  assert.match(CSS, /\.tray-wrap\[data-renderer="webgl3d"\]\{[^}]*background:var\(--bg\)/, 'Mobile 3D .tray-wrap blends smoothly with dark pine --bg');
});

test('W6-S5-08: Tall portrait active play anchors #hud-deck in lower thumb arc with 1fr tray centering & safe-area clearance', () => {
  assert.match(
    CSS,
    /\.bench-root:is\(\[data-vp-class="A"\],\[data-vp-class="C"\]\):is\(\[data-screen\^="S07"\],\[data-screen\^="S09"\]\) \.view--workbench\{[^}]*grid-template-rows:auto auto minmax\(0,1fr\) auto;[^}]*grid-template-areas:"hudtop" "trace" "tray" "deck";[^}]*align-content:stretch/,
    'Active portrait workbench uses auto auto 1fr auto to anchor #hud-deck at bottom'
  );
  assert.match(
    CSS,
    /padding-bottom:max\(10px,var\(--sb\)\)/,
    'Portrait active play preserves safe-area-bottom clearance below #hud-deck'
  );
});

test('W6-S2-08: KINEMATICS defines EXPIRY_TRANSITION_MS (650/180), Specimen .is-flash resets after 220ms & pulseRivalPip toggles .is-pip-pulse', () => {
  assert.equal(KINEMATICS.EXPIRY_TRANSITION_MS, 650, 'Full-motion expiry banner dwells 650ms');
  assert.equal(KINEMATICS.EXPIRY_TRANSITION_REDUCED_MS, 180, 'Reduced-motion expiry banner dwells 180ms');
  assert.match(CSS, /\.rival-pip\.is-pip-pulse\{[^}]*border-color:var\(--bd1\)/, '.rival-pip.is-pip-pulse highlights border');
  assert.match(CSS, /html\[data-motion="reduced"\][^\n]*\.rival-pip\.is-pip-pulse[^\n]*transform:none!important/, 'Reduced motion disables Rival Pip scale transform');

  const clk = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 0 });
  const doc = makeFakeDom();
  for (const id of [
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'hud-specimen-pip', 'btn-rival-pip',
  ]) doc.makeNode('div', id);
  const ui = createUiController({ document: doc, clock: clk });

  // 1. Specimen .is-flash appears at +95ms, resets after 220ms, and re-flashes on a 2nd Specimen
  const pip = doc.getElementById('hud-specimen-pip');
  ui.updateTracePreview({ phase: 'claim', word: 'QUARTZ', points: 19, isSpecimen: true, specimenTitle: 'Clear Quartz' });
  assert.equal(pip.classList.contains('is-flash'), false);
  clk.advance(KINEMATICS.MICRO_STAGGER_MS.specimenFlash + 5);
  assert.equal(pip.classList.contains('is-flash'), true, '1st Specimen sets .is-flash');
  clk.advance(230);
  assert.equal(pip.classList.contains('is-flash'), false, '1st Specimen resets .is-flash after 220ms');

  ui.updateTracePreview({ phase: 'claim', word: 'BATHS', points: 11, isSpecimen: true, specimenTitle: 'Bathhouse Row' });
  clk.advance(KINEMATICS.MICRO_STAGGER_MS.specimenFlash + 5);
  assert.equal(pip.classList.contains('is-flash'), true, '2nd Specimen re-triggers .is-flash cleanly');

  // 2. pulseRivalPip toggles .is-pip-pulse and clears cleanly on timer & cancelAllCeremonies
  const rpip = doc.getElementById('btn-rival-pip');
  ui.pulseRivalPip('boone');
  assert.equal(rpip.classList.contains('is-pip-pulse'), true, 'pulseRivalPip applies .is-pip-pulse');
  clk.advance(300);
  assert.equal(rpip.classList.contains('is-pip-pulse'), false, '.is-pip-pulse clears after rival pipPulseMs');

  ui.pulseRivalPip('mercer');
  assert.equal(rpip.classList.contains('is-pip-pulse'), true);
  ui.cancelAllCeremonies();
  assert.equal(rpip.classList.contains('is-pip-pulse'), false, 'cancelAllCeremonies clears .is-pip-pulse synchronously');
  assert.equal(pip.classList.contains('is-flash'), false, 'cancelAllCeremonies clears .is-flash synchronously');
  ui.destroy();
});

test('W6-S2-01: #rpanel-howto Pan & Trace card explains engraved base-lines on rotated cubes with zero jargon', () => {
  const start = HTML.indexOf('id="rpanel-howto"');
  const end = HTML.indexOf('id="rpanel-settings"', start);
  const howto = HTML.slice(start, end);
  assert.match(howto, /base-line/i, '#rpanel-howto explains engraved base-lines on rotated cubes');
  assert.equal(/\b(C_common|SCOWL|ENABLE|Chebyshev|DAWG|Mulberry32|WebGL|Three\.js)\b/i.test(howto), false);
});

test('W6-S2-03: .btn.is-rotate-nudge highlights Rotate button in #4CE3D0 with zero infinite CSS animations (CD-WF5-09)', () => {
  assert.match(CSS, /\.btn\.is-rotate-nudge\{--b-d:var\(--bd1\)\}/, '.btn.is-rotate-nudge highlights chamfer border in #4CE3D0');
  assert.equal(/@keyframes\b/i.test(CSS), false, 'Zero infinite CSS keyframes in main.css (CD-WF5-09)');
});

test('W6-S2-02: #assay-next-dig docks above #assay-replay-bar outside list, openAssay uses Prospector fallback, Practice Today’s Tray & Near-Miss chip', () => {
  // 1. #assay-next-dig is outside #assay-word-list and directly above #assay-replay-bar
  const listIdx = HTML.indexOf('id="assay-word-list"');
  const nextDigIdx = HTML.indexOf('id="assay-next-dig"');
  const replayIdx = HTML.indexOf('id="assay-replay-bar"');
  const forensicsEnd = HTML.indexOf('</div>\n<div id="assay-next-dig"');
  assert.ok(listIdx > 0 && nextDigIdx > listIdx && nextDigIdx < replayIdx, '#assay-next-dig sits between #assay-word-list and #assay-replay-bar');
  assert.ok(forensicsEnd > listIdx, '#assay-next-dig is outside #assay-forensics / #assay-word-list');
  assert.ok(HTML.includes('id="btn-assay-nearmiss"'), '#btn-assay-nearmiss mounts inside .assay-score-card');

  // 2. openAssay null rank fallback is Prospector (not Pebble), Daily replay says Practice Today’s Tray, Near-Miss chip renders
  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-workbench', 'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-replay-bar',
    'assay-next-dig', 'assay-heading', 'assay-total-score', 'assay-rank-crest', 'assay-mode-badge',
    'btn-s10-inspect-label', 'btn-assay-replay-label', 'btn-copy-daily', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box',
    'assay-specimen-box', 'btn-assay-open-case', 'assay-word-list', 'btn-assay-toggle', 'assay-s11-label',
    'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer',
  ]) doc.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  const ui = createUiController({ document: doc });

  ui.openAssay({
    mode: 'daily',
    rank: null,
    score: 4,
    nearMiss: { pointsToNext: 6, nextRankLabel: 'Pebble', word: 'QUARTZ', wordPoints: 19, isBridge: true },
  });
  assert.equal(doc.getElementById('assay-rank-crest').textContent, 'Prospector', 'Null rank falls back to Prospector');
  assert.equal(doc.getElementById('btn-assay-replay-label').textContent, 'Practice Today’s Tray', 'Daily replay relabeled Practice Today’s Tray');
  assert.equal(doc.getElementById('btn-assay-nearmiss').hasAttribute('hidden'), false, 'Near-Miss chip visible when pointsToNext > 0');
  assert.match(doc.getElementById('assay-nearmiss-text').textContent, /Just 6 pts to Pebble.*QUARTZ/);
  assert.equal(doc.getElementById('btn-assay-nearmiss').getAttribute('data-word'), 'QUARTZ');

  // 3. First Rival match inline empty Trace Preview cue
  const cue = formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'quartz', showRivalRuleCue: true });
  assert.match(cue.text, /cancel to 0 pts/i, 'First Rival match shows one-time non-blocking Contested-Claim cue');

  ui.destroy();
});

test('W6-S2-04: Mode Drawer Rival bio stays synced with selected card on programmatic focus, surfaces tactical playstyle intel & compacts desktop spacing', () => {
  // 1. All 4 rivals expose actionable mechanical counter-play cues in fieldTagLine2 (not wardrobe descriptions)
  for (const id of ['boone', 'holloway', 'vance', 'mercer']) {
    const c = formatRivalDrawerCard(id, {});
    assert.match(c.fieldTagLine2, /(letter|Vein|Bridge|overlap|pressure|cluster|Specimen)/i, `${id} fieldTagLine2 contains tactical counter-play cue: "${c.fieldTagLine2}"`);
    assert.equal(/(flannel|headscarf|spectacles|beard)/i.test(c.fieldTagLine2), false, `${id} fieldTagLine2 omits wardrobe description`);
  }

  // 2. Programmatic focus on unselected rival card MUST NOT desync #s03-rival-tag away from checked rival
  const doc = makeFakeDom();
  for (const id of [
    'app', 'sheet-backdrop', 'sheet-modes', 's03-mode-tabs', 's03-rival-section', 's03-daily-section',
    's03-relaxed-section', 's03-grid-section', 's03-dur-section', 's03-rival-list', 's03-rival-tag',
    's03-rival-boast', 'btn-s03-classic', 's03-orient-group', 's03-orient-hint', 'btn-s03-launch-label',
  ]) doc.makeNode('div', id);
  const ui = createUiController({ document: doc });
  ui.openModeDrawer({ defaultTab: 'rival', rivalId: 'boone', rivalRecords: {} });
  assert.match(doc.getElementById('s03-rival-tag').textContent, /Boone/i, 'Initial bio matches selected Boone');
  const hollowayBtn = doc.getElementById('s03-rival-list').children.find((c) => c.id === 'rival-opt-holloway');
  assert.ok(hollowayBtn, 'Holloway rival card mounted in #s03-rival-list');
  hollowayBtn.dispatch('focus', {});
  assert.match(doc.getElementById('s03-rival-tag').textContent, /Boone/i, 'Programmatic focus on Holloway does not desync bio from selected Boone');
  hollowayBtn.click();
  assert.match(doc.getElementById('s03-rival-tag').textContent, /Holloway/i, 'Explicit selection click updates bio to Holloway');

  // 3. Desktop CSS compacts #sheet-modes vertical rhythm so #s03-orient-hint fits above 800px fold
  assert.match(CSS, /#sheet-modes \.sheet__body\{gap:6px/, 'Desktop #sheet-modes compacts vertical spacing above 800px fold');
  ui.destroy();
});

test('W6-S2-05: Title footer mounts compact #btn-nav-howto (?) button & CSS differentiates Claimed vs dashed Novaculite Rose Buried Specimen rows', () => {
  assert.match(HTML, /id="btn-nav-howto"[^>]*aria-label="How to Play"/, 'Title footer mounts accessible How to Play ? button');
  assert.match(CSS, /\.assay-word-row--specimen-claimed\{[^}]*border-color:var\(--spec2\)/, 'Claimed Specimen row uses solid Novaculite Rose border');
  assert.match(CSS, /\.assay-word-row--specimen-buried\{[^}]*border-style:dashed;[^}]*border-color:var\(--spec2\)/, 'Buried Specimen row uses dashed Novaculite Rose border');
  assert.match(CSS, /\.assay-empty-state\{/, '0-row empty-state container styled cleanly');
});

test('Rival receipts stay visible through skip boundaries, ties, reduction and replay', () => {
  const doc = makeFakeDom();
  const box = doc.makeNode('div', 'assay-specimen-box');
  const seal = doc.makeNode('span', 'rival-outcome-seal');
  const skip = doc.makeNode('button', 'btn-beat1-skip');
  const clock = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 5000 });
  let reduced = false, start;
  const flips = [], outcomes = [];
  const ceremony = createAssayCeremonyController({
    clock, document: doc, isReducedMotion: () => reduced,
    onBeat1Settled: s => outcomes.push(s.outcome),
    onSpecimenFlip: e => flips.push([e.index, clock.now() - start]),
  });
  for (const [outcome, playerNetScore, rivalNetScore] of [['loss',9,470], ['win',9,0], ['tie',0,0], ['tie',9,9]]) {
    for (const count of [2,0,1,5]) for (const delay of [0,40,219,220,250,301,309,310,610,'auto','reduced','normal']) {
      start = clock.now();
      reduced = delay === 'reduced';
      const settled = outcomes.length;
      flips.length = 0;
      ceremony.startShowdown({ outcome, outcomeLabel: outcome, playerNetScore, rivalNetScore,
        contestedWords: [{ word: 'QUARTZ', isSpecimen: true }] }, { expiryAtMs: start - 650 });
      ceremony.startSpecimenReveal(Array.from({ length: count }, (_, i) => ({ title: 'Card ' + i })));
      if (!reduced) assert.equal(seal.getAttribute('data-outcome'), 'pending');
      if (typeof delay === 'number') {
        clock.advance(delay);
        skip.focus();
        assert.ok(ceremony.skipBeat1().skipped);
        assert.equal(ceremony.skipBeat1().skipped, false);
        clock.advance(219);
        assert.equal(ceremony.canTriggerReplay().allowed, false);
        clock.advance(1);
        assert.equal(ceremony.canTriggerReplay().allowed, true);
      } else if (delay === 'auto') {
        clock.advance(40);
        ceremony.finishPresentation();
      } else clock.advance(2200);
      assert.equal(ceremony.getPendingTimerCount(), 0);
      assert.equal(ceremony.isIdle(), true);
      assert.equal(box.children.length, count);
      for (const card of box.children) assert.doesNotMatch(card.className, /is-flipping/);
      assert.equal(seal.textContent, outcome);
      const heard = flips.length;
      if (delay === 'normal') assert.deepEqual(flips, Array.from({ length: count }, (_, i) => [i,90*i]));
      if (reduced) assert.ok(heard <= 1);
      ceremony.cancelAllCeremonies();
      clock.advance(2500);
      assert.equal(flips.length, heard);
      assert.equal(outcomes.length, settled + 1);
      assert.equal(outcomes.at(-1), outcome);
    }
  }
});

test('W6-S3-04: openAssay gates "Just " near-miss copy to pointsToNext <= max(15, round(score * 0.25))', () => {
  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-workbench', 'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-replay-bar',
    'assay-next-dig', 'assay-heading', 'assay-total-score', 'assay-rank-crest', 'assay-mode-badge',
    'btn-s10-inspect-label', 'btn-assay-replay-label', 'btn-copy-daily', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box',
    'assay-specimen-box', 'btn-assay-open-case', 'assay-word-list', 'btn-assay-toggle', 'assay-s11-label',
    'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer',
  ]) doc.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  const ui = createUiController({ document: doc });

  // 1. 24-pt run needing 59 pts to Pebble (59 > max(15, 6)=15) -> neutral '59 pts to Pebble' without 'Just'
  ui.openAssay({
    mode: 'rival',
    rank: null,
    score: 24,
    nearMiss: { pointsToNext: 59, nextRankLabel: 'Pebble', word: 'ARENAS', wordPoints: 21, remainingAfter: 38, sufficient: false, isRivalMode: true },
  });
  const largeGapText = doc.getElementById('assay-nearmiss-text').textContent;
  assert.ok(largeGapText.startsWith('59 pts to Pebble'), `24-pt run uses neutral lead ("${largeGapText}")`);
  assert.equal(/\bJust\b/i.test(largeGapText), false, `24-pt run omits "Just" ("${largeGapText}")`);

  // 2. 72-pt run needing 11 pts to Pebble (11 <= max(15, 18)=18) -> 'Just 11 pts to Pebble'
  ui.openAssay({
    mode: 'solo',
    rank: null,
    score: 72,
    nearMiss: { pointsToNext: 11, nextRankLabel: 'Pebble', word: 'QUARTZ', wordPoints: 19, remainingAfter: 0, sufficient: true },
  });
  const closeGapText = doc.getElementById('assay-nearmiss-text').textContent;
  assert.ok(closeGapText.startsWith('Just 11 pts to Pebble'), `72-pt run uses "Just 11 pts to Pebble" ("${closeGapText}")`);

  // 3. Exact boundary at score=100 (threshold = max(15, 25) = 25): 25 -> 'Just', 26 -> neutral
  ui.openAssay({
    mode: 'solo',
    rank: null,
    score: 100,
    nearMiss: { pointsToNext: 25, nextRankLabel: 'Quartz Seam', word: null },
  });
  assert.ok(doc.getElementById('assay-nearmiss-text').textContent.startsWith('Just 25 pts to Quartz Seam'));

  ui.openAssay({
    mode: 'solo',
    rank: null,
    score: 100,
    nearMiss: { pointsToNext: 26, nextRankLabel: 'Quartz Seam', word: null },
  });
  assert.ok(doc.getElementById('assay-nearmiss-text').textContent.startsWith('26 pts to Quartz Seam'));
  assert.equal(/\bJust\b/i.test(doc.getElementById('assay-nearmiss-text').textContent), false);

  ui.destroy();
});

test('W6-S5-01: S11 .assay-def-card uses flexible min/max bounds, compact header stack beside Lookup, and >=44px Field Note action slot', () => {
  assert.match(HTML, /<div class="assay-def-card__head">\s*<div class="assay-def-card__title">/, '.assay-def-card__head groups word and badge in .assay-def-card__title beside Lookup');
  assert.match(HTML, /<div id="assay-def-body" class="assay-def-card__body"><\/div>/, '#assay-def-body uses block container for gloss paragraph and Field Note action row');
  assert.match(CSS, /\.assay-def-card\{[^}]*height:auto;min-height:calc\(96px \* var\(--ui-scale\)\);max-height:calc\(204px \* var\(--ui-scale\)\)/, '.assay-def-card replaces rigid fixed height with flexible min/max bounds');
  assert.equal(/\.assay-def-card\{[^}]*(?:^|;)height:calc\(112px/.test(CSS), false, '.assay-def-card no longer locks fixed 112px height');
  assert.match(CSS, /\.assay-def-card__spec\{[^}]*min-height:44px;min-width:44px;/, '.assay-def-card__spec enforces >=44x44px touch target floor');
  assert.match(CSS, /@media \(max-width: 430px\)[\s\S]*\.assay-def-card\{max-height:calc\(188px \* var\(--ui-scale\)\)/, 'Mobile <=430px .assay-def-card max-height accommodates >=44px Field Note button without clipping');
});

test('W6-P-N01: S10 pins #btn-s10-inspect outside scrollable #assay-summary in #assay-s10-actions and toggles scroll cue on overflow', () => {
  const sumStart = HTML.indexOf('<div id="assay-summary"');
  const actStart = HTML.indexOf('<div id="assay-s10-actions"');
  const forStart = HTML.indexOf('<div id="assay-forensics"');
  const inspIdx = HTML.indexOf('id="btn-s10-inspect"');
  assert.ok(sumStart > 0 && actStart > sumStart && forStart > actStart, '#assay-s10-actions sits between #assay-summary and #assay-forensics');
  assert.ok(inspIdx > actStart && inspIdx < forStart, '#btn-s10-inspect lives inside pinned #assay-s10-actions (outside scrollable #assay-summary)');
  assert.ok(HTML.includes('id="assay-summary-scroll-cue"'), 'scroll affordance cue exists inside #assay-summary');

  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-workbench', 'assay-summary', 'assay-summary-scroll-cue', 'assay-s10-actions',
    'assay-forensics', 'assay-s11-bar', 'assay-replay-bar', 'assay-next-dig', 'assay-heading',
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'btn-s10-inspect-label',
    'btn-assay-replay-label', 'btn-copy-daily', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text',
    'assay-rival-box', 'assay-specimen-box', 'btn-assay-open-case', 'assay-word-list',
    'btn-assay-toggle', 'assay-s11-label', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer',
  ]) doc.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);

  const sm = doc.getElementById('assay-summary');
  sm.clientHeight = 550;
  sm.scrollHeight = 820;
  sm.scrollTop = 0;

  const ui = createUiController({ document: doc });
  ui.openAssay({
    mode: 'rival',
    score: 40,
    unlockedSpecimens: [
      { cardId: 'AR-GQ-01', trayId: 'geology', word: 'QUARTZ', title: 'Clear Mount Ida Quartz', blurb: 'Act 128.', isNew: true },
      { cardId: 'AR-OF-01', trayId: 'forest', word: 'PINE', title: 'East-West Ouachita Ridges', blurb: 'Ridges.', isNew: true },
    ],
    buriedSpecimen: { word: 'TONIC', habitatWhisper: 'Hot spring tonic.' },
  });
  assert.equal(doc.getElementById('assay-s10-actions').hasAttribute('hidden'), false, '#assay-s10-actions visible on S10');
  assert.equal(doc.getElementById('assay-specimen-box').classList.contains('specimen-beat--multi'), true, '2+ unlocked specimens apply compact .specimen-beat--multi class');
  assert.equal(doc.getElementById('assay-summary-scroll-cue').hasAttribute('hidden'), false, 'scroll cue visible when #assay-summary overflows');

  // Scrolling to bottom hides the scroll cue cleanly
  sm.scrollTop = 270;
  ui.layoutHud.syncAssaySummaryScrollCue();
  assert.equal(doc.getElementById('assay-summary-scroll-cue').hasAttribute('hidden'), true, 'scroll cue hides once scrolled to bottom');

  // Switching to S11 hides #assay-s10-actions cleanly
  ui.toggleAssayView(SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(doc.getElementById('assay-s10-actions').hasAttribute('hidden'), true, '#assay-s10-actions hidden on S11');
  ui.destroy();
});

test('W6-P-N02: S11 selected Assay rows render status-neutral inspection caret instead of checkbox-checkmark across standard and forced-colors', () => {
  assert.equal(/:is\(\.rival-card\[aria-checked="true"\],\.assay-word-row\[aria-current="true"\]\)\s+\.choice-mark/.test(CSS), false, 'Assay rows no longer share .rival-card checkbox-checkmark rule');
  assert.match(CSS, /\.rival-card\[aria-checked="true"\] \.choice-mark\{[^}]*background:var\(--bd1\)/, 'Rival picker retains checked radio mark');
  assert.match(CSS, /\.assay-word-row \.choice-mark\{[^}]*border:0;[^}]*background:transparent/, 'Assay row marker strips checkbox border and teal fill');
  assert.match(CSS, /\.assay-word-row \.choice-mark::after\{[^}]*transform:none;/, 'Assay row marker removes 45deg checkmark rotation');
  assert.match(CSS, /\.assay-word-row\[aria-current="true"\] \.choice-mark::after\{content:"\\25B8"\}/, 'Assay row marker renders right-pointing triangle caret glyph');
  assert.match(CSS, /@media \(forced-colors: active\)[\s\S]*\.assay-word-row\[aria-current="true"\] \.choice-mark\{border:0;background:transparent;color:HighlightText\}/, 'Forced-colors keeps borderless HighlightText inspection caret');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/js/main.js'), 'utf8');
  assert.match(mainJs, /choice-mark choice-mark--inspect/, 'main.js tags S11 row marker with .choice-mark--inspect');
  assert.match(mainJs, /setAttribute\('data-marker', 'inspect-caret'\)/, 'main.js tags S11 row marker with data-marker="inspect-caret"');
});

test('W6-S5-03 (CD-WF6-26): desktop timed play hides redundant #hud-timer-box/#slot-1, keeps #hud-hourglass-card sole timepiece & preserves Relaxed #btn-finish-assay', () => {
  assert.match(CSS, /\.hg-svg--compact,#hud-timer-box,\.bench-root:not\(\[data-mode="relaxed"\]\) #slot-1\{display:none\}/, 'Desktop CSS hides #hud-timer-box and timed #slot-1 while preserving Relaxed #slot-1');
  assert.match(CSS, /\.bench-root:is\(\[data-screen\^="S07"\],\[data-screen\^="S09"\]\) \.workbench-rail\{display:flex\}/, 'Desktop rail stays visible across S07 and S09 without layout shift');

  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'slot-1', 'hud-timer-box', 'hud-timer-val',
    'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'hud-hourglass-card', 'hud-hourglass-time',
    'hud-hourglass-label', 'hud-hourglass-pct', 'desktop-ledger',
  ]) doc.makeNode(id.startsWith('btn-') ? 'button' : 'div', id);

  const ui = createUiController({ document: doc });
  ui.layoutHud.applyViewportLayout({ vw: 1280, dvh: 800, gridSize: 4 });
  ui.layoutHud.setScreen(SCREENS.S07_ACTIVE_PLAY);
  ui.layoutHud.updateHudSlots({ mode: 'solo', ruleset: 'quartz', remainingMs: 120000, totalDurationMs: 180000, isLastLight: false });
  assert.equal(doc.getElementById('hud-timer-box').hasAttribute('hidden'), true, 'Desktop timed hides #hud-timer-box');
  assert.equal(doc.getElementById('slot-1').hasAttribute('hidden'), true, 'Desktop timed hides #slot-1 to reclaim rail height');
  assert.equal(doc.getElementById('hud-hourglass-card').hasAttribute('hidden'), false, 'Desktop timed keeps #hud-hourglass-card visible');
  assert.equal(doc.getElementById('hud-hourglass-time').textContent, '2:00', 'Desktop hourglass displays 2:00');
  assert.equal(doc.getElementById('hud-timer-val').textContent, '2:00', 'Hidden #hud-timer-val stays synchronized');

  // Relaxed mode on desktop shows #slot-1 and #btn-finish-assay, hides hourglass card & timer box
  ui.layoutHud.updateHudSlots({ mode: 'relaxed', ruleset: 'quartz', wordCount: 2, harvestPct: 10 });
  assert.equal(doc.getElementById('slot-1').hasAttribute('hidden'), false, 'Desktop Relaxed shows #slot-1');
  assert.equal(doc.getElementById('btn-finish-assay').hasAttribute('hidden'), false, 'Desktop Relaxed shows #btn-finish-assay');
  assert.equal(doc.getElementById('hud-timer-box').hasAttribute('hidden'), true, 'Desktop Relaxed hides #hud-timer-box');
  assert.equal(doc.getElementById('hud-hourglass-card').hasAttribute('hidden'), true, 'Desktop Relaxed hides #hud-hourglass-card');

  // Resizing to mobile timed restores #hud-timer-box and hides #hud-hourglass-card
  ui.layoutHud.applyViewportLayout({ vw: 390, dvh: 844, gridSize: 4 });
  ui.layoutHud.updateHudSlots({ mode: 'solo', ruleset: 'quartz', remainingMs: 90000, totalDurationMs: 180000, isLastLight: false });
  assert.equal(doc.getElementById('slot-1').hasAttribute('hidden'), false, 'Mobile timed shows #slot-1');
  assert.equal(doc.getElementById('hud-timer-box').hasAttribute('hidden'), false, 'Mobile timed shows #hud-timer-box');
  assert.equal(doc.getElementById('hud-hourglass-card').hasAttribute('hidden'), true, 'Mobile timed hides desktop #hud-hourglass-card');
  ui.destroy();
});

test('W6-S2-03: Pause Options mounts Cube Letter Orientation radiogroup synced live and Pause Rules explains engraved base-lines', () => {
  const optStart = HTML.indexOf('id="ppanel-options"');
  const ruleStart = HTML.indexOf('id="ppanel-rules"', optStart);
  const ruleEnd = HTML.indexOf('id="assay-summary"', ruleStart);
  const pauseOptionsHtml = HTML.slice(optStart, ruleStart);
  const pauseRulesHtml = HTML.slice(ruleStart, ruleEnd);

  assert.ok(pauseOptionsHtml.includes('id="pause-orient-group"'), '#ppanel-options mounts #pause-orient-group');
  assert.ok(pauseOptionsHtml.includes('id="pause-orient-auto"') && pauseOptionsHtml.includes('id="pause-orient-aligned"') && pauseOptionsHtml.includes('id="pause-orient-random"'), '#ppanel-options mounts Auto/Aligned/Random radio buttons');
  assert.ok(pauseOptionsHtml.includes('id="pause-orient-hint"'), '#ppanel-options mounts #pause-orient-hint status line');
  assert.match(pauseRulesHtml, /base-line/i, '#ppanel-rules explains engraved base-lines on rotated trays');
  assert.match(pauseRulesHtml, /M, W, N, and Z/, '#ppanel-rules cites ambiguous letters M, W, N, and Z');

  const doc = makeFakeDom();
  for (const id of ['s03-orient-group', 's03-orient-hint', 'pause-orient-group', 'pause-orient-hint']) {
    doc.makeNode('div', id);
  }
  const pGrp = doc.getElementById('pause-orient-group');
  for (const v of ['auto', 'aligned', 'random']) {
    const b = doc.makeNode('button', `pause-orient-${v}`);
    b.setAttribute('role', 'radio');
    b.setAttribute('data-orient-val', v);
    b.setAttribute('aria-checked', v === 'auto' ? 'true' : 'false');
    pGrp.appendChild(b);
  }
  const ui = createUiController({ document: doc });
  ui.setCubeOrientationSetting('aligned', { mode: 'solo', rivalId: null });
  assert.equal(doc.getElementById('pause-orient-aligned').getAttribute('aria-checked'), 'true', 'pause-orient-aligned checked');
  assert.equal(doc.getElementById('pause-orient-auto').getAttribute('aria-checked'), 'false', 'pause-orient-auto unchecked');
  assert.match(doc.getElementById('pause-orient-hint').textContent, /stay upright/i, '#pause-orient-hint updates for Aligned');
  ui.setCubeOrientationSetting('auto', { mode: 'rival', rivalId: 'holloway' });
  assert.match(doc.getElementById('pause-orient-hint').textContent, /rotated cubes vs Nora/i, '#pause-orient-hint reflects active rival context');
  ui.destroy();
});

test('W6-S5-04: desktop Mode Drawer adds bottom breathing room on #sheet-modes .sheet__body to prevent #s03-orient-hint descender clipping', () => {
  assert.match(CSS, /#sheet-modes \.sheet__body\{gap:6px;padding:4px 5px 10px\}/, 'Desktop #sheet-modes .sheet__body reserves 10px bottom breathing padding');
  assert.match(CSS, /#sheet-modes \.setup-block\{gap:3px\}/, 'Desktop #sheet-modes tightens setup-block gap cleanly');
});

test('W6-S5-03: focusin scroll-reveal covers all scrollable modal sheets and #pause-rail, and openInlineConfirm reveals container and focused control', () => {
  const doc = makeFakeDom();
  const scrollCalls = [];
  const trackScroll = (node, label) => {
    node.scrollIntoView = (opts) => scrollCalls.push({ label, opts });
    return node;
  };

  for (const sheetId of ['sheet-modes', 'sheet-settings', 'sheet-specimens', 'sheet-about', 'sheet-wordcheck']) {
    const sheet = doc.makeNode('section', sheetId);
    const body = doc.makeNode('div', `${sheetId}-body`, 'sheet__body');
    const btn = trackScroll(doc.makeNode('button', `${sheetId}-btn`), sheetId);
    btn.matches = (sel) => sel === ':focus-visible';
    btn.closest = (sel) => (sel.includes('.sheet__body') ? body : null);
    body.appendChild(btn);
    sheet.appendChild(body);
  }
  const rail = doc.makeNode('div', 'pause-rail');
  const railBtn = trackScroll(doc.makeNode('button', 'pause-rail-btn'), 'pause-rail');
  railBtn.matches = (sel) => sel === ':focus-visible';
  railBtn.closest = (sel) => (sel.includes('#pause-rail') ? rail : null);
  rail.appendChild(railBtn);

  const ui = createUiController({ document: doc });
  ui.bindDomControls();
  for (const sheetId of ['sheet-modes', 'sheet-settings', 'sheet-specimens', 'sheet-about', 'sheet-wordcheck']) {
    const btn = doc.getElementById(`${sheetId}-btn`);
    doc.getElementById(sheetId).dispatch('focusin', { target: btn });
  }
  doc.getElementById('pause-rail').dispatch('focusin', { target: railBtn });

  const revealed = scrollCalls.map((c) => c.label);
  assert.deepEqual(
    revealed,
    ['sheet-modes', 'sheet-settings', 'sheet-specimens', 'sheet-about', 'sheet-wordcheck', 'pause-rail'],
    'all 5 scrollable modal sheets and #pause-rail trigger scrollIntoView on keyboard focusin',
  );
  for (const c of scrollCalls) {
    assert.deepEqual(c.opts, { block: 'nearest', inline: 'nearest' }, `${c.label} uses nearest scrollIntoView`);
  }

  // openInlineConfirm reveals both containerEl and initialFocusEl even without :focus-visible
  scrollCalls.length = 0;
  const cfmBox = trackScroll(doc.makeNode('div', 'reset-inline-confirm'), 'confirm-box');
  const noBtn = trackScroll(doc.makeNode('button', 'btn-reset-confirm-no'), 'confirm-no');
  cfmBox.appendChild(noBtn);
  ui.focus.openInlineConfirm({
    id: 'reset-confirm',
    containerEl: cfmBox,
    initialFocusEl: noBtn,
  });
  assert.deepEqual(
    scrollCalls.map((c) => c.label),
    ['confirm-box', 'confirm-no'],
    'openInlineConfirm scrolls both containerEl and initialFocusEl into view',
  );
  for (const c of scrollCalls) {
    assert.deepEqual(c.opts, { block: 'nearest', inline: 'nearest' });
  }
  ui.destroy();
});

test('W7-B03 (W6-S2-04 / CD-WF6-33): #assay-summary-scroll-cue sits outside #assay-summary in dedicated non-overlapping .scroll-cue-strip with reusable syncOverflowScrollCue()', () => {
  const sumStart = HTML.indexOf('<div id="assay-summary"');
  const cueIdx = HTML.indexOf('<div id="assay-summary-scroll-cue"');
  const actStart = HTML.indexOf('<div id="assay-s10-actions"');
  assert.ok(sumStart > 0 && cueIdx > sumStart && actStart > cueIdx, '#assay-summary-scroll-cue sits between #assay-summary and #assay-s10-actions');
  const betweenSumAndCue = HTML.slice(sumStart, cueIdx);
  const openDivs = (betweenSumAndCue.match(/<div\b/g) || []).length;
  const closeDivs = (betweenSumAndCue.match(/<\/div>/g) || []).length;
  assert.equal(openDivs, closeDivs, '#assay-summary is closed before #assay-summary-scroll-cue (zero child overlap)');
  assert.equal(/\.assay-summary__scroll-cue\{[^}]*margin:\s*-/.test(CSS), false, 'no negative margin on .assay-summary__scroll-cue');
  assert.equal(/\.scroll-cue-strip\{[^}]*position:\s*sticky/.test(CSS), false, 'no position:sticky on .scroll-cue-strip');
  assert.match(CSS, /\.scroll-cue-strip\{[^}]*min-height:24px/, 'dedicated slim 24px .scroll-cue-strip');

  const doc = makeFakeDom();
  const box = doc.makeNode('div', 'test-scroll-box');
  const cue = doc.makeNode('div', 'test-scroll-cue');
  cue.setAttribute('hidden', '');
  box.clientHeight = 300;
  box.scrollHeight = 520;
  box.scrollTop = 0;

  assert.equal(syncOverflowScrollCue(box, cue, { active: true }), true);
  assert.equal(cue.hasAttribute('hidden'), false, 'cue visible when overflowing');
  assert.equal(box.getAttribute('data-scroll-more'), 'true');

  box.scrollTop = 218;
  assert.equal(syncOverflowScrollCue(box, cue, { active: true }), false);
  assert.equal(cue.hasAttribute('hidden'), true, 'cue hides at scroll bottom');
  assert.equal(box.getAttribute('data-scroll-more'), 'false');

  box.scrollTop = 0;
  assert.equal(syncOverflowScrollCue(box, cue, { active: false }), false);
  assert.equal(cue.hasAttribute('hidden'), true, 'cue hides when panel is inactive');
  assert.equal(box.getAttribute('data-scroll-more'), null, 'data-scroll-more cleared when inactive');
});

test('W7-B03 (W6-S2-03 / CD-WF6-33): Mode Drawer, Settings & Pause Rail bind dedicated non-overlapping scroll-cue strips updated on open, tab switch & scroll', () => {
  for (const id of ['sheet-modes-scroll-cue', 'sheet-settings-scroll-cue', 'pause-rail-scroll-cue']) {
    assert.ok(HTML.includes(`id="${id}"`), `${id} mounted in src/index.html`);
  }
  const modesCueIdx = HTML.indexOf('id="sheet-modes-scroll-cue"');
  const modesFootIdx = HTML.indexOf('<footer class="sheet__foot">');
  assert.ok(modesCueIdx > HTML.indexOf('id="sheet-modes-body"') && modesCueIdx < modesFootIdx, '#sheet-modes-scroll-cue sits between #sheet-modes-body and .sheet__foot');

  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-title', 'screen-workbench', 'sheet-backdrop',
    'sheet-modes', 'sheet-modes-body', 'sheet-modes-scroll-cue', 's03-mode-tabs', 's03-rival-list', 's03-rival-tag', 's03-rival-boast',
    's03-rival-section', 's03-daily-section', 's03-relaxed-section', 's03-grid-section', 's03-dur-section', 's03-orient-group', 's03-orient-hint', 'btn-s03-classic', 'btn-s03-launch-label', 'mtab-rival',
    'sheet-settings', 'sheet-settings-body', 'sheet-settings-scroll-cue', 's05-tabs', 'rtab-howto', 'rtab-settings', 'rpanel-howto', 'rpanel-settings', 's05-od1-badge', 'btn-reset-save', 'reset-inline-confirm',
    'pause-rail', 'pause-rail-scroll-cue', 'btn-pause-resume-rail', 'ptab-controls', 'ptab-options', 'ptab-rules', 'ppanel-controls', 'ppanel-options', 'ppanel-rules',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-restart', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label', 'pause-save-status', 'pause-save-status-text', 'pause-inline-confirm', 'prule-trace', 'prule-score',
  ]) doc.makeNode(id.startsWith('btn-') || id.includes('tab-') ? 'button' : 'div', id);

  const modesBody = doc.getElementById('sheet-modes-body');
  const setBody = doc.getElementById('sheet-settings-body');
  const pauseRail = doc.getElementById('pause-rail');
  modesBody.clientHeight = 420; modesBody.scrollHeight = 640; modesBody.scrollTop = 0;
  setBody.clientHeight = 520; setBody.scrollHeight = 820; setBody.scrollTop = 0;
  pauseRail.clientHeight = 360; pauseRail.scrollHeight = 680; pauseRail.scrollTop = 0;

  const ui = createUiController({ document: doc });
  ui.bindDomControls();

  ui.openModeDrawer({ defaultTab: 'rival' });
  assert.equal(doc.getElementById('sheet-modes-scroll-cue').hasAttribute('hidden'), false, 'Mode Drawer scroll cue visible when overflowing');
  modesBody.scrollTop = 220;
  modesBody.dispatch('scroll', {});
  assert.equal(doc.getElementById('sheet-modes-scroll-cue').hasAttribute('hidden'), true, 'Mode Drawer scroll cue hides at scroll bottom');

  ui.openSettings({ tab: 'settings' });
  assert.equal(doc.getElementById('sheet-settings-scroll-cue').hasAttribute('hidden'), false, 'Settings scroll cue visible when overflowing');
  setBody.scrollTop = 300;
  setBody.dispatch('scroll', {});
  assert.equal(doc.getElementById('sheet-settings-scroll-cue').hasAttribute('hidden'), true, 'Settings scroll cue hides at scroll bottom');

  ui.openPauseVeil({ mode: 'solo', gridSize: 4, ruleset: 'quartz' });
  assert.equal(doc.getElementById('pause-rail-scroll-cue').hasAttribute('hidden'), false, 'Pause Rail scroll cue visible when overflowing');
  pauseRail.scrollTop = 320;
  pauseRail.dispatch('scroll', {});
  assert.equal(doc.getElementById('pause-rail-scroll-cue').hasAttribute('hidden'), true, 'Pause Rail scroll cue hides at scroll bottom');
  ui.destroy();
});

test('W7-B03 (W6-S2-01): Compact S11 keeps data-can-filter="1" cue visible and S13 Word Check exposes #btn-wc-spec-note with clean S04->S13->S11 return focus', () => {
  assert.ok(HTML.includes('id="wc-result-actions"') && HTML.includes('id="btn-wc-spec-note"'), 'S13 Word Check mounts #wc-result-actions and #btn-wc-spec-note');
  assert.match(CSS, /\.assay-hint-line:not\(\[data-can-filter="1"\]\)\{display:none\}/, 'compact CSS hides only non-filterable S11 hint');
  assert.match(CSS, /\.assay-hint-line\[data-can-filter="1"\]\{[^}]*white-space:nowrap/, 'compact CSS keeps filterable S11 hint single-line');

  const doc = makeFakeDom();
  for (const id of [
    'app', 'screen-title', 'screen-workbench', 'sheet-backdrop',
    'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-replay-bar', 'assay-word-list',
    'btn-assay-wordcheck-mini', 'ftab-finds', 'assay-heading',
    'sheet-wordcheck', 'wc-input', 'btn-wc-spec-note', 'btn-s13-close',
    'sheet-specimens', 'btn-s04-back', 'btn-s04-back-label', 'spec-toggle-AR-GQ-01',
  ]) doc.makeNode(id.startsWith('btn-') || id.startsWith('spec-toggle-') || id.startsWith('ftab-') ? 'button' : 'div', id);

  const ui = createUiController({ document: doc });
  ui.layoutHud.setScreen(SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  ui.openWordCheck({ returnFocusId: 'btn-assay-wordcheck-mini' });
  assert.equal(ui.getScreen(), SCREENS.S13_WORD_CHECK);

  ui.openSpecimenCase({ returnFocusId: 'btn-wc-spec-note', initialFocusId: 'spec-toggle-AR-GQ-01' });
  assert.equal(ui.getScreen(), SCREENS.S04_SPECIMEN_CASE);
  assert.equal(doc.getElementById('btn-s04-back-label').textContent, 'Back to Word Check');
  assert.equal(doc.activeElement?.id, 'spec-toggle-AR-GQ-01');

  // Closing S04 returns cleanly to S13 with focus on #btn-wc-spec-note
  ui.focus.closeLayer('button');
  assert.equal(ui.getScreen(), SCREENS.S13_WORD_CHECK);
  assert.equal(doc.activeElement?.id, 'btn-wc-spec-note');

  // Closing S13 returns cleanly to S11 with focus on #btn-assay-wordcheck-mini
  ui.focus.closeLayer('button');
  assert.equal(ui.getScreen(), SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(doc.activeElement?.id, 'btn-assay-wordcheck-mini');
  ui.destroy();
});

test('W7-B04 (W6-S2-05): #hud-specimen-pip exposes explanatory title tooltip, calm zero-state folio chrome, and Specimen Rose illumination on >=1 Specimen', () => {
  assert.match(HTML, /id="hud-specimen-pip"[^>]*data-count="0"[^>]*title="Hot Springs Specimens \(\+5 bonus each\)"/, '#hud-specimen-pip has data-count="0" and explanatory title tooltip');
  assert.match(CSS, /\.hud-specimen-pip\{[^}]*background:var\(--folio\);color:var\(--ink2\)/, 'Zero-state .hud-specimen-pip renders in calm folio chrome without opacity dimming');
  assert.doesNotMatch(CSS, /\.hud-specimen-pip\{[^}]*opacity:/, 'Zero-state .hud-specimen-pip never uses opacity < 1.0 dimming (CD-WF5-05)');
  assert.match(CSS, /\.hud-specimen-pip\.has-specimens\{[^}]*background:var\(--spec\);border-color:var\(--spec\);color:var\(--ink0\)/, '.hud-specimen-pip.has-specimens illuminates in Specimen Rose');

  const doc = makeFakeDom();
  for (const id of [
    'app', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'slot-1', 'hud-hourglass-card', 'hud-hourglass-compact', 'hud-hourglass-desktop',
    'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'btn-rival-pip', 'rival-pip-count',
    'btn-glint', 'glint-count', 'nk06-classic-plate', 'desktop-ledger-list',
  ]) doc.makeNode(id.startsWith('btn-') ? 'button' : 'span', id);

  const ui = createUiController({ document: doc });
  const pip = doc.getElementById('hud-specimen-pip');
  const cnt = doc.getElementById('hud-specimen-count');

  ui.updateHudSlots({ mode: 'solo', ruleset: 'quartz', wordCount: 0, score: 0, specimenCount: 0, remainingMs: 180000 });
  assert.equal(cnt.textContent, '0');
  assert.equal(pip.getAttribute('data-count'), '0');
  assert.equal(pip.classList.contains('has-specimens'), false, '0 Specimens keeps calm zero-state (no .has-specimens)');

  ui.updateHudSlots({ mode: 'solo', ruleset: 'quartz', wordCount: 1, score: 19, specimenCount: 1, remainingMs: 175000 });
  assert.equal(cnt.textContent, '1');
  assert.equal(pip.getAttribute('data-count'), '1');
  assert.equal(pip.classList.contains('has-specimens'), true, '1 Specimen illuminates .has-specimens');

  ui.updateHudSlots({ mode: 'solo', ruleset: 'quartz', wordCount: 0, score: 0, specimenCount: 0, remainingMs: 180000 });
  assert.equal(cnt.textContent, '0');
  assert.equal(pip.getAttribute('data-count'), '0');
  assert.equal(pip.classList.contains('has-specimens'), false, 'Resetting to 0 Specimens returns cleanly to calm zero-state');

  ui.destroy();
});






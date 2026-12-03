// Ouachita Field-Assay Ledger UI Controller, 4-Class Responsive Layout Solver & Non-Oracle Trace Preview.
// Authoritative spec: WF-2 §4-§6, WF-5 §1-§5, WF-6 ERR-01..ERR-10, OQ-WF6-05, CD-WF5-01..12, CD-WF6-04/07.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import {
  ASSAY_RANKS,
  GRID_CONFIGS,
  KINEMATICS,
  LAYOUT,
  RELAXED_CONFIG,
  getEffectiveDpr,
  getRivalPanForLayout,
  computePortraitTrayOuterPx,
} from './config.js';
import { gameClock } from './clock.js';
import { computeTrayLayout } from './render.js';

export const SCREENS = Object.freeze({
  S01_BOOT_LOADING: 'S01_BOOT_LOADING',
  S02_TITLE_BENCH: 'S02_TITLE_BENCH',
  S03_MODE_RIVAL_DRAWER: 'S03_MODE_RIVAL_DRAWER',
  S04_SPECIMEN_CASE: 'S04_SPECIMEN_CASE',
  S05_RULES_AND_SETTINGS: 'S05_RULES_AND_SETTINGS',
  S06_PRE_START_VEILED: 'S06_PRE_START_VEILED',
  S07_ACTIVE_PLAY: 'S07_ACTIVE_PLAY',
  S08_PAUSED_VEILED: 'S08_PAUSED_VEILED',
  S09_EXPIRY_AUTO_COMMIT: 'S09_EXPIRY_AUTO_COMMIT',
  S10_ASSAY_BEAT1_2_SUMMARY: 'S10_ASSAY_BEAT1_2_SUMMARY',
  S11_ASSAY_BEAT3_FORENSICS: 'S11_ASSAY_BEAT3_FORENSICS',
  S12_ABOUT_PROVENANCE: 'S12_ABOUT_PROVENANCE',
});

export const SHEET_SCREENS = Object.freeze([
  SCREENS.S03_MODE_RIVAL_DRAWER,
  SCREENS.S04_SPECIMEN_CASE,
  SCREENS.S05_RULES_AND_SETTINGS,
  SCREENS.S12_ABOUT_PROVENANCE,
]);

export const WORKBENCH_SCREENS = Object.freeze([
  SCREENS.S06_PRE_START_VEILED,
  SCREENS.S07_ACTIVE_PLAY,
  SCREENS.S08_PAUSED_VEILED,
  SCREENS.S09_EXPIRY_AUTO_COMMIT,
  SCREENS.S10_ASSAY_BEAT1_2_SUMMARY,
  SCREENS.S11_ASSAY_BEAT3_FORENSICS,
]);

// ── 4-Class Viewport Classifier & Tray Sizing Solver (ERR-03, WF-2 §4, WF-5 §3B) ──
export function classifyViewport(vw, dvh) {
  const w = Math.max(1, Number(vw) || 360);
  const h = Math.max(1, Number(dvh) || 560);
  if (h <= LAYOUT.landscapeCompactMaxDvh && w / h >= 1.15) return 'B';
  if (w >= 960 && h >= 600) return 'D';
  if (w >= 600 && w <= 959 && h > LAYOUT.landscapeCompactMaxDvh) return 'C';
  return 'A';
}

export function computeViewportLayout(opts = {}) {
  const vw = Math.max(320, Math.round(Number(opts.vw) || 360));
  const dvh = Math.max(280, Math.round(Number(opts.dvh) || 560));
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const uiScale = Number(opts.uiScale) >= 1.3 ? 1.3 : Number(opts.uiScale) >= 1.15 ? 1.15 : 1.0;
  const dpr = getEffectiveDpr(opts.dpr ?? 1);
  const safeLeft = Math.max(0, Number(opts.safeLeft) || 0);
  const safeRight = Math.max(0, Number(opts.safeRight) || 0);
  const safeBottom = Math.max(0, Number(opts.safeBottom) || 0);
  const handedness = opts.handedness === 'left' ? 'left' : 'right';
  const vpClass = classifyViewport(vw, dvh);

  let activeTrayPx;
  let assayTrayPx;
  let compactSlot4 = false;
  let rivalPanSlot = 'portrait';

  if (vpClass === 'A') {
    const raw = computePortraitTrayOuterPx(vw - safeLeft - safeRight, dvh - safeBottom, uiScale);
    activeTrayPx = Math.max(240, Math.min(raw, gridSize === 5 && vw <= 370 ? 330 : 480));
    const maxDocked = Math.min(vw - 24, 320);
    assayTrayPx = Math.max(
      LAYOUT.dockedPortrait5x5AssayTrayMinPx,
      Math.min(maxDocked, Math.max(LAYOUT.dockedPortrait5x5AssayTrayMinPx, dvh - 304)),
    );
    compactSlot4 = vw < LAYOUT.portraitSlot4CompactBreakpointPx;
    rivalPanSlot = 'portrait';
  } else if (vpClass === 'B') {
    activeTrayPx = Math.max(
      240,
      Math.floor(Math.min(dvh - 16 - safeBottom, vw - safeLeft - safeRight - 240, LAYOUT.landscapeTrayMaxPx)),
    );
    assayTrayPx = Math.max(240, Math.floor(Math.min(dvh - 20 - safeBottom, 284)));
    compactSlot4 = false;
    rivalPanSlot = handedness === 'left' ? 'landscape_left' : 'landscape_right';
  } else if (vpClass === 'C') {
    activeTrayPx = Math.max(300, Math.min(vw - 64, dvh - 240, LAYOUT.tabletTrayMaxPx));
    assayTrayPx = 360;
    compactSlot4 = false;
    rivalPanSlot = 'portrait';
  } else {
    activeTrayPx = Math.max(LAYOUT.desktopTrayMinPx, Math.min(dvh - 160, LAYOUT.desktopTrayMaxPx));
    assayTrayPx = Math.max(380, Math.min(dvh - 180, 460));
    compactSlot4 = false;
    rivalPanSlot = handedness === 'left' ? 'landscape_left' : 'landscape_right';
  }

  const activeTrayLayout = computeTrayLayout({ gridSize, outerPx: activeTrayPx, dpr });
  const assayTrayLayout = computeTrayLayout({ gridSize, outerPx: assayTrayPx, dpr });

  return Object.freeze({
    vw,
    dvh,
    gridSize,
    uiScale,
    dpr,
    vpClass,
    handedness,
    workbenchMaxWidthPx: LAYOUT.desktopWorkbenchMaxWidthPx,
    activeTrayPx,
    assayTrayPx,
    activeTrayLayout,
    assayTrayLayout,
    activeCubePx: activeTrayLayout.cubeSize,
    assayCubePx: assayTrayLayout.cubeSize,
    canAssayCubeFilter: assayTrayLayout.cubeSize >= LAYOUT.minAssayInteractiveCubePx,
    compactSlot4,
    useShortLabels: uiScale >= 1.15 || (vpClass === 'A' && vw < 380),
    compactOd1Assay: dvh <= LAYOUT.od1CompactAssayDvhMax,
    portraitAssaySplit: vpClass === 'A' && dvh <= LAYOUT.portraitAssayAutoCollapseMaxDvh,
    rivalPanSlot,
    rivalPanValue: getRivalPanForLayout(rivalPanSlot),
    titleHeroMaxPx: Math.min(Math.floor(dvh * LAYOUT.titleHeroMaxRatio), LAYOUT.titleHeroMax360Px),
    titleHeroOd1MaxPx: Math.min(Math.floor(dvh * 0.26), LAYOUT.titleHeroFlexOd1Px),
  });
}

// ── Non-Oracle Trace Preview Formatter (CD-WF5-02, ERR-03, ERR-09, ERR-10) ───
export function formatAdaptiveOnboardingCue(gridSize = 4, primaryInput = 'hybrid') {
  const minLen = (GRID_CONFIGS[gridSize] || GRID_CONFIGS[4]).minLen;
  if (primaryInput === 'touch') return `Swipe or tap ${minLen}+ connected letters`;
  if (primaryInput === 'keyboard') return `Arrow keys + Space, or type ${minLen}+ letters`;
  return `Drag, tap, or type ${minLen}+ connected letters`;
}

export function formatRejectionCopy(reason, gridSize = 4) {
  if (reason === 'too_short') {
    return gridSize === 5 ? 'Need 4+ letters on 5×5' : 'Need 3+ letters';
  }
  if (reason === 'already_claimed') return 'Already claimed';
  return 'Not in word list';
}

// Strictly enforces CD-WF5-02: pre-release tracing NEVER reveals dictionary validity,
// point totals, or Specimen status — even if a caller passes those fields.
export function formatTracePreviewModel(input = {}) {
  const phase = input.phase || 'empty';
  const gridSize = input.gridSize === 5 ? 5 : 4;
  const ruleset = input.ruleset === 'classic' ? 'classic' : 'quartz';

  if (phase === 'tracing') {
    const word = String(input.word || '').toUpperCase();
    const expandedLength = Number.isFinite(input.expandedLength) ? input.expandedLength : word.length;
    const veinHits = ruleset === 'classic' ? 0 : Math.max(0, Math.floor(Number(input.veinHits) || 0));
    const veinBadge = veinHits >= 2 ? '◇—◇ 3x' : veinHits === 1 ? '◇ 2x' : null;
    const showTabChip = Boolean(input.isKeyboardTyping && Number(input.matchedPathCount) >= 2);
    return Object.freeze({
      phase: 'tracing',
      text: word,
      isLongWord: expandedLength >= 10,
      veinBadge,
      showTabChip,
      resultBadge: null,
      specimenFlash: false,
      isOracleFree: true,
    });
  }

  if (phase === 'claim') {
    const word = String(input.word || '').toUpperCase();
    const pts = Math.max(0, Math.floor(Number(input.points) || 0));
    const veinHits = ruleset === 'classic' ? 0 : Math.max(0, Math.floor(Number(input.veinHits) || 0));
    const veinBadge = veinHits >= 2 ? '◇—◇ 3x' : veinHits === 1 ? '◇ 2x' : null;
    const isSpecimen = Boolean(input.isSpecimen);
    return Object.freeze({
      phase: isSpecimen && input.specimenFlashing ? 'specimen' : 'claim',
      text: word,
      isLongWord: word.length >= 10,
      veinBadge,
      showTabChip: false,
      resultBadge: isSpecimen && input.specimenFlashing ? '✦ +5 Specimen!' : `+${pts}`,
      specimenFlash: isSpecimen,
      isOracleFree: true,
    });
  }

  if (phase === 'reject') {
    return Object.freeze({
      phase: 'reject',
      text: formatRejectionCopy(input.reason, gridSize),
      isLongWord: false,
      veinBadge: null,
      showTabChip: false,
      resultBadge: null,
      specimenFlash: false,
      isOracleFree: true,
    });
  }

  // Empty resting state: Glint status OR Round-1 adaptive cue OR quiet rest
  let emptyText = '';
  if (input.glintActive) {
    emptyText = Number(input.glintWordLen) >= 5 ? 'Glint: 5+ letter word starts here' : 'Glint: word starts here';
  } else if (input.showRound1Cue) {
    emptyText = formatAdaptiveOnboardingCue(gridSize, input.primaryInput || 'hybrid');
  }
  return Object.freeze({
    phase: 'empty',
    text: emptyText,
    isLongWord: false,
    veinBadge: null,
    showTabChip: false,
    resultBadge: null,
    specimenFlash: false,
    isOracleFree: true,
  });
}

// ── Slot 1, Slot 2, Slot 4 & S11 Text Formatters (ERR-03, ERR-09) ────────────
export function formatClockMMSS(ms) {
  const sec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatSlot1RelaxedLabel(uiScale = 1.0) {
  return Number(uiScale) >= 1.15 ? 'Finish' : 'Finish & Assay';
}

export function formatRankDeltaLabel(rankInfo, opts = {}) {
  if (opts.mode === 'relaxed') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(opts.harvestPct) || 0)));
    return `${pct}% Harvest`;
  }
  const useShort = Boolean(opts.useShortLabels);
  if (!rankInfo) return '+10 to Pebble';
  if (rankInfo.isCrown || (rankInfo.rank && rankInfo.rank.id === 'crown')) {
    const pct = Math.max(0, Math.round((Number(rankInfo.ratio) || 0.82) * 100));
    return `Crown ★ · ${pct}%`;
  }
  const next = rankInfo.nextRank || ASSAY_RANKS[0];
  const label = useShort ? next.shortLabel : next.label;
  const delta = Math.max(1, Math.ceil(Number(rankInfo.pointsToNext) || 0));
  return `+${delta} to ${label}`;
}

export function formatSlot4Telemetry(opts = {}) {
  const mode = opts.mode || 'solo';
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const compact = Boolean(opts.compactSlot4);
  if (mode === 'rival') {
    const claims = Math.max(0, Math.floor(Number(opts.rivalClaims) || 0));
    return Object.freeze({
      kind: 'rival',
      visible: true,
      compact,
      maxWidthPx: compact ? LAYOUT.portraitSlot4RivalMaxPx : 160,
      ariaLabel: `Claims: ${claims}`,
      countText: String(claims),
      prefixText: 'Claims: ',
    });
  }
  if (mode === 'relaxed') {
    const remaining = Math.max(0, Math.floor(Number(opts.glintsRemaining ?? RELAXED_CONFIG.maxGlints)));
    const exhausted = remaining <= 0 || Boolean(opts.allCommonFound);
    return Object.freeze({
      kind: 'glint',
      visible: true,
      compact,
      maxWidthPx: compact ? LAYOUT.portraitSlot4GlintMaxPx : 140,
      disabled: exhausted,
      ariaLabel: exhausted && opts.allCommonFound
        ? 'All everyday words found!'
        : `Vein Glint, ${remaining} remaining`,
      countText: compact ? String(remaining) : `(${remaining})`,
      prefixText: 'Glint ',
    });
  }
  return Object.freeze({
    kind: ruleset === 'classic' ? 'classic_plate' : 'empty',
    visible: ruleset === 'classic',
    compact,
    maxWidthPx: 120,
    ariaLabel: ruleset === 'classic' ? 'Clear Quartz Pure Classic' : '',
    countText: '',
    prefixText: '',
  });
}

export function formatNk08FilterLabel(letter, count) {
  const ch = String(letter || '').trim() || '?';
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return `Via ${ch} (${n}) · Clear`;
}

export function formatAssayHeaderLabel(rank, score, useShortLabels = false) {
  const rankName = rank
    ? (useShortLabels ? rank.shortLabel || rank.label : rank.label || 'Assay')
    : 'Assay';
  return `ASSAY REVIEW · ${rankName} · ${Math.max(0, Math.floor(Number(score) || 0))}`;
}

// ── DOM Helper: Safe Element Lookup & Root Attribute Sync ────────────────────
function byId(doc, id) {
  return doc && typeof doc.getElementById === 'function' ? doc.getElementById(id) : null;
}

function setHidden(el, hide) {
  if (!el) return;
  if (hide) el.setAttribute('hidden', '');
  else el.removeAttribute('hidden');
}

export function createLayoutHudController(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const win = options.window || (typeof window !== 'undefined' ? window : null);
  const clock = options.clock || gameClock;

  let currentScreen = SCREENS.S02_TITLE_BENCH;
  let lastLayout = computeViewportLayout({
    vw: win ? win.innerWidth : 360,
    dvh: win ? win.innerHeight : 560,
  });
  let traceFlashTimerId = null;
  let dupPulseTimerId = null;
  let activeDomAnims = 0;

  function clearHudTimers() {
    if (traceFlashTimerId !== null) {
      clock.clearTimeout(traceFlashTimerId);
      traceFlashTimerId = null;
    }
    if (dupPulseTimerId !== null) {
      clock.clearTimeout(dupPulseTimerId);
      dupPulseTimerId = null;
    }
    activeDomAnims = 0;
  }

  function applyRootPreferences(prefs = {}) {
    const html = doc && doc.documentElement;
    if (!html) return;
    if (prefs.motion === 'auto' || prefs.motion === 'reduced' || prefs.motion === 'full') {
      html.setAttribute('data-motion', prefs.motion);
    }
    if (prefs.contrast === 'standard' || prefs.contrast === 'high') {
      html.setAttribute('data-contrast', prefs.contrast);
    }
    if (prefs.handedness === 'right' || prefs.handedness === 'left') {
      html.setAttribute('data-hand', prefs.handedness);
    }
    if (prefs.uiScale !== undefined) {
      const s = Number(prefs.uiScale) >= 1.3 ? 1.3 : Number(prefs.uiScale) >= 1.15 ? 1.15 : 1.0;
      html.setAttribute('data-scale', String(s));
      if (html.style && typeof html.style.setProperty === 'function') {
        html.style.setProperty('--ui-scale', String(s));
      }
    }
  }

  function applyViewportLayout(opts = {}) {
    lastLayout = computeViewportLayout({
      vw: opts.vw ?? (win ? win.innerWidth : 360),
      dvh: opts.dvh ?? (win ? win.innerHeight : 560),
      gridSize: opts.gridSize ?? lastLayout.gridSize,
      uiScale: opts.uiScale ?? lastLayout.uiScale,
      dpr: opts.dpr ?? (win ? win.devicePixelRatio : 1),
      handedness: opts.handedness ?? lastLayout.handedness,
      safeLeft: opts.safeLeft,
      safeRight: opts.safeRight,
      safeBottom: opts.safeBottom,
    });
    const app = byId(doc, 'app');
    if (app) {
      app.setAttribute('data-vp-class', lastLayout.vpClass);
      if (app.style && typeof app.style.setProperty === 'function') {
        app.style.setProperty('--tray-size', `${lastLayout.activeTrayPx}px`);
        app.style.setProperty('--assay-tray-size', `${lastLayout.assayTrayPx}px`);
      }
    }
    return lastLayout;
  }

  function setScreen(nextScreen) {
    if (!SCREENS[nextScreen]) throw new Error(`Unknown screen: ${nextScreen}`);
    currentScreen = nextScreen;
    const app = byId(doc, 'app');
    const isSheet = SHEET_SCREENS.includes(nextScreen);
    const isWorkbench = WORKBENCH_SCREENS.includes(nextScreen);
    if (app && !isSheet) {
      app.setAttribute('data-screen', nextScreen);
    }

    setHidden(byId(doc, 'screen-boot'), nextScreen !== SCREENS.S01_BOOT_LOADING);
    setHidden(byId(doc, 'screen-title'), nextScreen !== SCREENS.S02_TITLE_BENCH && !isSheet);
    if (!isSheet) {
      setHidden(byId(doc, 'screen-workbench'), !isWorkbench);
    }

    // Workbench inner views
    setHidden(byId(doc, 'veil-prestart'), nextScreen !== SCREENS.S06_PRE_START_VEILED);
    setHidden(byId(doc, 'veil-paused'), nextScreen !== SCREENS.S08_PAUSED_VEILED);
    setHidden(byId(doc, 'pause-rail'), nextScreen !== SCREENS.S08_PAUSED_VEILED);
    setHidden(byId(doc, 'expiry-banner'), nextScreen !== SCREENS.S09_EXPIRY_AUTO_COMMIT);
    setHidden(byId(doc, 'assay-summary'), nextScreen !== SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
    setHidden(byId(doc, 'assay-forensics'), nextScreen !== SCREENS.S11_ASSAY_BEAT3_FORENSICS);
    setHidden(
      byId(doc, 'assay-s11-bar'),
      nextScreen !== SCREENS.S11_ASSAY_BEAT3_FORENSICS &&
        !(nextScreen === SCREENS.S10_ASSAY_BEAT1_2_SUMMARY && (lastLayout.vpClass === 'B' || lastLayout.vpClass === 'D')),
    );
    setHidden(
      byId(doc, 'assay-replay-bar'),
      nextScreen !== SCREENS.S10_ASSAY_BEAT1_2_SUMMARY && nextScreen !== SCREENS.S11_ASSAY_BEAT3_FORENSICS,
    );
    setHidden(
      byId(doc, 'desktop-ledger'),
      !(nextScreen === SCREENS.S07_ACTIVE_PLAY && lastLayout.vpClass === 'D'),
    );

    // Single-layer sheets (CD-WF5-01: strictly at most ONE sheet open at a time)
    setHidden(byId(doc, 'sheet-backdrop'), !isSheet);
    setHidden(byId(doc, 'sheet-modes'), nextScreen !== SCREENS.S03_MODE_RIVAL_DRAWER);
    setHidden(byId(doc, 'sheet-specimens'), nextScreen !== SCREENS.S04_SPECIMEN_CASE);
    setHidden(byId(doc, 'sheet-settings'), nextScreen !== SCREENS.S05_RULES_AND_SETTINGS);
    setHidden(byId(doc, 'sheet-about'), nextScreen !== SCREENS.S12_ABOUT_PROVENANCE);

    return currentScreen;
  }

  function updateTracePreview(input = {}) {
    const model = formatTracePreviewModel(input);
    const pill = byId(doc, 'trace-pill');
    const textEl = byId(doc, 'trace-text');
    const veinEl = byId(doc, 'trace-vein-badge');
    const tabEl = byId(doc, 'trace-tab-badge');
    const resEl = byId(doc, 'trace-result-badge');
    if (pill) {
      pill.setAttribute('data-phase', model.phase);
      if (pill.classList) pill.classList.toggle('is-long-word', model.isLongWord);
    }
    if (textEl) textEl.textContent = model.text;
    if (veinEl) {
      veinEl.textContent = model.veinBadge || '';
      setHidden(veinEl, !model.veinBadge);
    }
    if (tabEl) setHidden(tabEl, !model.showTabChip);
    if (resEl) {
      resEl.textContent = model.resultBadge || '';
      if (resEl.classList) resEl.classList.toggle('micro-badge--specimen', model.phase === 'specimen');
      setHidden(resEl, !model.resultBadge);
    }

    // +95ms micro-staggered Specimen flash on claim (WF-5 §4B)
    if (input.phase === 'claim' && input.isSpecimen && !input.specimenFlashing) {
      if (traceFlashTimerId !== null) clock.clearTimeout(traceFlashTimerId);
      activeDomAnims++;
      traceFlashTimerId = clock.setTimeout(() => {
        traceFlashTimerId = null;
        activeDomAnims = Math.max(0, activeDomAnims - 1);
        updateTracePreview({ ...input, specimenFlashing: true });
        const specPip = byId(doc, 'hud-specimen-pip');
        if (specPip && specPip.classList) specPip.classList.add('is-flash');
      }, KINEMATICS.MICRO_STAGGER_MS.specimenFlash);
    }
    return model;
  }

  function updateHudSlots(state = {}) {
    const mode = state.mode || 'solo';
    const ruleset = state.ruleset === 'classic' ? 'classic' : 'quartz';
    const app = byId(doc, 'app');
    if (app) {
      app.setAttribute('data-mode', mode);
      app.setAttribute('data-ruleset', ruleset);
    }

    // Slot 1: Timer + Last-Light icon OR Relaxed Finish & Assay CTA
    const isRelaxed = mode === 'relaxed';
    const timerBox = byId(doc, 'hud-timer-box');
    const timerVal = byId(doc, 'hud-timer-val');
    const llIco = byId(doc, 'hud-lastlight-ico');
    const finishBtn = byId(doc, 'btn-finish-assay');
    const finishLbl = byId(doc, 'btn-finish-assay-label');

    setHidden(timerBox, isRelaxed);
    setHidden(finishBtn, !isRelaxed);
    if (!isRelaxed) {
      if (timerVal) timerVal.textContent = formatClockMMSS(state.remainingMs ?? 180000);
      if (timerBox && timerBox.classList) timerBox.classList.toggle('is-last-light', Boolean(state.isLastLight));
      setHidden(llIco, !state.isLastLight);
    } else if (finishBtn) {
      const canFinish = (Number(state.wordCount) || 0) >= RELAXED_CONFIG.minWordsToAssay;
      finishBtn.disabled = !canFinish;
      if (finishLbl) finishLbl.textContent = formatSlot1RelaxedLabel(lastLayout.uiScale);
      if (finishBtn.classList) {
        finishBtn.classList.toggle('is-milestone-pulse', Boolean(state.relaxedMilestonePulse));
      }
    }

    // Slot 2: Score + Word Count + passive Specimen '✦ N' + GPU scaleX Assay Rank bar
    const scoreEl = byId(doc, 'hud-score-val');
    const wordsEl = byId(doc, 'hud-words-badge');
    const specCountEl = byId(doc, 'hud-specimen-count');
    const rankFillEl = byId(doc, 'hud-rank-fill');
    const rankDeltaEl = byId(doc, 'hud-rank-delta');
    const words = Math.max(0, Math.floor(Number(state.wordCount) || 0));
    if (scoreEl) scoreEl.textContent = String(Math.max(0, Math.floor(Number(state.score) || 0)));
    if (wordsEl) wordsEl.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    if (specCountEl) specCountEl.textContent = String(Math.max(0, Math.floor(Number(state.specimenCount) || 0)));
    if (rankFillEl && rankFillEl.style) {
      const ratio = isRelaxed
        ? Math.max(0, Math.min(1, (Number(state.harvestPct) || 0) / 100))
        : Math.max(0, Math.min(1, Number(state.rankProgressRatio) || 0));
      rankFillEl.style.setProperty('--rank-ratio', ratio.toFixed(4));
    }
    if (rankDeltaEl) {
      rankDeltaEl.textContent = formatRankDeltaLabel(state.rankInfo, {
        useShortLabels: lastLayout.useShortLabels,
        mode,
        harvestPct: state.harvestPct,
      });
    }

    // Slot 4: Center Telemetry (Rival Pip / Relaxed Glint / NK-06 Pure Classic Plate)
    const slot4 = formatSlot4Telemetry({
      mode,
      ruleset,
      rivalClaims: state.rivalClaims,
      glintsRemaining: state.glintsRemaining,
      allCommonFound: state.allCommonFound,
      compactSlot4: lastLayout.compactSlot4,
    });
    const rivalBtn = byId(doc, 'btn-rival-pip');
    const rivalCount = byId(doc, 'rival-pip-count');
    const glintBtn = byId(doc, 'btn-glint');
    const glintCount = byId(doc, 'glint-count');
    const plate = byId(doc, 'nk06-classic-plate');

    setHidden(rivalBtn, slot4.kind !== 'rival');
    setHidden(glintBtn, slot4.kind !== 'glint');
    setHidden(plate, slot4.kind !== 'classic_plate');

    if (slot4.kind === 'rival' && rivalBtn) {
      rivalBtn.setAttribute('aria-label', slot4.ariaLabel);
      if (rivalCount) rivalCount.textContent = slot4.countText;
    }
    if (slot4.kind === 'glint' && glintBtn) {
      glintBtn.disabled = Boolean(slot4.disabled);
      glintBtn.setAttribute('aria-label', slot4.ariaLabel);
      if (glintCount) glintCount.textContent = slot4.countText;
    }

    return slot4;
  }

  function pulseDuplicateWordFeedback(word) {
    const wordsBadge = byId(doc, 'hud-words-badge');
    if (wordsBadge && wordsBadge.classList) wordsBadge.classList.add('is-dup-pulse');
    const upper = String(word || '').toUpperCase();
    const list = byId(doc, 'desktop-ledger-list');
    let matchedRow = null;
    if (list && list.children) {
      for (const li of list.children) {
        if (li.getAttribute && li.getAttribute('data-word') === upper) {
          matchedRow = li;
          if (li.classList) li.classList.add('is-dup-pulse');
          break;
        }
      }
    }
    if (dupPulseTimerId !== null) clock.clearTimeout(dupPulseTimerId);
    dupPulseTimerId = clock.setTimeout(() => {
      dupPulseTimerId = null;
      if (wordsBadge && wordsBadge.classList) wordsBadge.classList.remove('is-dup-pulse');
      if (matchedRow && matchedRow.classList) matchedRow.classList.remove('is-dup-pulse');
    }, 220);
  }

  function updateAssayS11Bar(opts = {}) {
    const toggleBtn = byId(doc, 'btn-assay-toggle');
    const labelEl = byId(doc, 'assay-s11-label');
    const filterBtn = byId(doc, 'btn-nk08-clear');
    const filterText = byId(doc, 'nk08-filter-text');
    const od1Pill = byId(doc, 'assay-od1-pill');
    const od1Footer = byId(doc, 'assay-od1-footer');

    const hasFilter = Boolean(opts.filterLetter);
    if (labelEl) {
      labelEl.textContent = formatAssayHeaderLabel(opts.rank, opts.score, lastLayout.useShortLabels);
    }
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', opts.summaryExpanded ? 'true' : 'false');
      setHidden(toggleBtn, hasFilter);
    }
    if (filterBtn && filterText) {
      filterText.textContent = hasFilter ? formatNk08FilterLabel(opts.filterLetter, opts.filterCount) : '';
      setHidden(filterBtn, !hasFilter);
    }

    const showOd1 = Boolean(opts.newerVersionBlocked || opts.statelessReadOnly);
    const foldIntoBar = showOd1 && lastLayout.compactOd1Assay;
    setHidden(od1Pill, !foldIntoBar);
    setHidden(od1Footer, !showOd1 || foldIntoBar);
  }

  return {
    getScreen: () => currentScreen,
    getLayout: () => lastLayout,
    getActiveDomAnims: () => activeDomAnims,
    applyRootPreferences,
    applyViewportLayout,
    setScreen,
    updateTracePreview,
    updateHudSlots,
    pulseDuplicateWordFeedback,
    updateAssayS11Bar,
    clearHudTimers,
  };
}

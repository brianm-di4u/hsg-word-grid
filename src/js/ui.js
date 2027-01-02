// Ouachita Field-Assay Ledger UI Controller, 4-Class Layout Solver, Non-Oracle Trace Preview,
// Beat 1/2/3 Ceremonies & Reversible S10<->S11 Assay (WF-2/5/6 ERR-01/03/09/10, CD-WF5-01..12).
import {
  ASSAY_RANKS, AUDIO, CUBE_ORIENTATION, GRAPHICS_QUALITY, GRID_CONFIGS, INPUT_GUARDS, KINEMATICS, LAYOUT, RELAXED_CONFIG,
  RIVAL_IDS, RIVALS, SPECIMEN_CONFIG,
  computeBeat1BStrideMs, computePortraitTrayOuterPx, getEffectiveDpr, getRivalPanForLayout,
} from './config.js';
import { gameClock } from './clock.js';
import { resolveCubeOrientationMode } from './board.js';
import { computeTrayLayout } from './render.js';
import { RIVAL_META, SHARED_CLAIM_TIE_LABEL, getRivalTacticalCue, resolveRivalOutcome } from './rivals.js';
import { bindTouchDedupButton } from './input.js';
import { bindRovingGroup, createFocusManager, safeFocus } from './focus.js';
import { formatTracePreviewAriaLabel } from './aria-grid.js';
import { updateHourglassSvg } from './hourglass.js';

export const SCREENS = Object.freeze({
  S01_BOOT_LOADING: 'S01_BOOT_LOADING', S02_TITLE_BENCH: 'S02_TITLE_BENCH',
  S03_MODE_RIVAL_DRAWER: 'S03_MODE_RIVAL_DRAWER', S04_SPECIMEN_CASE: 'S04_SPECIMEN_CASE',
  S05_RULES_AND_SETTINGS: 'S05_RULES_AND_SETTINGS', S06_PRE_START_VEILED: 'S06_PRE_START_VEILED',
  S07_ACTIVE_PLAY: 'S07_ACTIVE_PLAY', S08_PAUSED_VEILED: 'S08_PAUSED_VEILED',
  S09_EXPIRY_AUTO_COMMIT: 'S09_EXPIRY_AUTO_COMMIT', S10_ASSAY_BEAT1_2_SUMMARY: 'S10_ASSAY_BEAT1_2_SUMMARY',
  S11_ASSAY_BEAT3_FORENSICS: 'S11_ASSAY_BEAT3_FORENSICS', S12_ABOUT_PROVENANCE: 'S12_ABOUT_PROVENANCE',
  S13_WORD_CHECK: 'S13_WORD_CHECK',
});
const S = SCREENS;
export const SHEET_SCREENS = Object.freeze([S.S03_MODE_RIVAL_DRAWER, S.S04_SPECIMEN_CASE, S.S05_RULES_AND_SETTINGS, S.S12_ABOUT_PROVENANCE, S.S13_WORD_CHECK]);
export const WORKBENCH_SCREENS = Object.freeze([S.S06_PRE_START_VEILED, S.S07_ACTIVE_PLAY, S.S08_PAUSED_VEILED, S.S09_EXPIRY_AUTO_COMMIT, S.S10_ASSAY_BEAT1_2_SUMMARY, S.S11_ASSAY_BEAT3_FORENSICS]);
// Owner Decisions 4, 51 & 136: one plain vendor-neutral AI-art credit matching README.md & SAMPLES.md.
export const AI_ART_CREDIT_LINE = 'Painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository.';
const MONO = Object.freeze({ boone: 'CB', holloway: 'NH', vance: 'EV', mercer: 'AM' });
const RIVAL_SHORT = Object.freeze({ boone: 'Caleb', holloway: 'Nora', vance: 'Dr. Vance', mercer: 'Arthur' });
export function formatRivalShortName(id) { return RIVAL_SHORT[id] || (RIVALS[id] ? RIVALS[id].name.split(' ')[0] : 'Rival'); }

export function resolveEffectiveMotion(pref = 'auto', win = null) {
  if (pref === 'reduced' || pref === 'full') return pref;
  return win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'reduced' : 'full';
}

export function formatCubeOrientationHint(setting = CUBE_ORIENTATION.defaultMode, ctx = {}) {
  if (setting === 'aligned') return 'All cube letters stay upright when rotating.';
  if (setting === 'random') return 'Real-life 0°/90°/180°/270° letters turn with the tray.';
  const eff = resolveCubeOrientationMode('auto', ctx);
  const mode = typeof ctx?.mode === 'string' ? ctx.mode.toLowerCase() : 'solo';
  if (mode === 'rival' || mode === 'rivals') {
    const name = formatRivalShortName(ctx?.rivalId || 'boone');
    return eff === 'aligned' ? `Auto: Aligned (upright letters) vs ${name}` : `Auto: Real-life rotated cubes vs ${name}`;
  }
  if (mode === 'relaxed') return 'Auto: Aligned (upright letters) in Relaxed';
  if (mode === 'daily') return 'Auto: Real-life rotated cubes in Daily Dig';
  return 'Auto: Real-life rotated cubes in Solo Timed';
}

export function formatGraphicsQualityStatus(info = {}) {
  const tier = info.resolvedTier === 'ultra' || info.resolvedTier === 'high' || info.resolvedTier === '25d'
    ? info.resolvedTier
    : info.renderer === 'webgl3d'
      ? 'ultra'
      : '25d';
  const suffix = info.queryOverride ? ' · URL override' : '';
  if (tier === 'ultra') return `Active: Ultra 3D Workbench${suffix}`;
  if (tier === 'high') return `Active: High 3D Workbench${suffix}`;
  const reason = String(info.fallbackReason || '');
  if (reason === 'slow_frames') return `Active: Classic 2.5D Tabletop (Performance Mode)${suffix}`;
  if (
    reason &&
    reason !== 'manual-25d' &&
    reason !== 'manual-switch' &&
    reason !== 'manual-canvas25d' &&
    reason !== 'off' &&
    reason !== 'query-25d'
  ) {
    return `Active: Classic 2.5D Tabletop (Compatibility Mode)${suffix}`;
  }
  return `Active: Classic 2.5D Tabletop${suffix}`;
}

// Kept clear at each side edge on Android (its Back gesture is a swipe in from the outer 24 dp, ~32 dp at high
// sensitivity). Matches html.android { --edge-guard } in main.css.
export const ANDROID_EDGE_GUARD_PX = 32;

export function classifyViewport(vw, dvh) {
  const w = Math.max(1, Number(vw) || 360), h = Math.max(1, Number(dvh) || 560);
  if (h <= LAYOUT.landscapeCompactMaxDvh && w / h >= 1.15) return 'B';
  if (w >= 960 && h >= 600) return 'D';
  if (w >= 600 && w <= 959 && h > LAYOUT.landscapeCompactMaxDvh) return 'C';
  return 'A';
}

export function computeViewportLayout(o = {}) {
  const vw = Math.max(320, Math.round(Number(o.vw) || 360)), dvh = Math.max(256, Math.round(Number(o.dvh) || 560));
  const gridSize = o.gridSize === 5 ? 5 : 4;
  const uiScale = Number(o.uiScale) >= 1.3 ? 1.3 : Number(o.uiScale) >= 1.15 ? 1.15 : 1.0;
  const dpr = getEffectiveDpr(o.dpr ?? 1);
  const sL = Math.max(0, Number(o.safeLeft) || 0), sR = Math.max(0, Number(o.safeRight) || 0), sB = Math.max(0, Number(o.safeBottom) || 0);
  const availableW = vw - sL - sR - LAYOUT.portraitTrayMarginSumPx;
  const availableH = dvh - sB - Math.max(0, Number(o.safeTop) || 0);
  const handedness = o.handedness === 'left' ? 'left' : 'right', vpClass = classifyViewport(vw, dvh);
  let activeTrayPx, assayTrayPx, pauseTrayPx, compactSlot4 = false, rivalPanSlot = 'portrait';
  if (vpClass === 'A') {
    const raw = computePortraitTrayOuterPx(vw - sL - sR, availableH, uiScale);
    activeTrayPx = Math.min(availableW, Math.max(256, Math.min(raw, gridSize === 5 && vw <= 370 ? 330 : 480)));
    assayTrayPx = Math.min(availableW, 320, Math.max(256, availableH - 304));
    pauseTrayPx = Math.max(176, Math.min(activeTrayPx, Math.round(dvh * 0.34), 272));
    compactSlot4 = activeTrayPx < LAYOUT.portraitSlot4CompactBreakpointPx - LAYOUT.portraitTrayMarginSumPx;
  } else if (vpClass === 'B') {
    // Reserve the actual gap and control column as well as both edge strips.
    activeTrayPx = Math.max(256, Math.floor(Math.min(availableH - 16, availableW - 232, LAYOUT.landscapeTrayMaxPx)));
    assayTrayPx = Math.max(256, Math.floor(Math.min(availableH - 20, availableW - 248, 284)));
    pauseTrayPx = activeTrayPx;
    rivalPanSlot = handedness === 'left' ? 'landscape_left' : 'landscape_right';
  } else if (vpClass === 'C') {
    activeTrayPx = Math.max(300, Math.min(vw - 64, dvh - 240, LAYOUT.tabletTrayMaxPx)); assayTrayPx = 360;
    pauseTrayPx = Math.min(activeTrayPx, 320);
  } else {
    activeTrayPx = Math.max(LAYOUT.desktopTrayMinPx, Math.min(dvh - 160, LAYOUT.desktopTrayMaxPx));
    assayTrayPx = Math.max(380, Math.min(dvh - 180, 460));
    pauseTrayPx = activeTrayPx;
    rivalPanSlot = handedness === 'left' ? 'landscape_left' : 'landscape_right';
  }
  const activeTrayLayout = computeTrayLayout({ gridSize, outerPx: activeTrayPx, dpr, playTray: true });
  const assayTrayLayout = computeTrayLayout({ gridSize, outerPx: assayTrayPx, dpr });
  return Object.freeze({
    vw, dvh, gridSize, uiScale, dpr, vpClass, handedness,
    workbenchMaxWidthPx: LAYOUT.desktopWorkbenchMaxWidthPx,
    activeTrayPx, assayTrayPx, pauseTrayPx, activeTrayLayout, assayTrayLayout,
    activeCubePx: activeTrayLayout.cubeSize, assayCubePx: assayTrayLayout.cubeSize,
    canAssayCubeFilter: assayTrayLayout.cubeSize >= LAYOUT.minAssayInteractiveCubePx,
    compactSlot4, useShortLabels: uiScale >= 1.15 || (vpClass === 'A' && availableW < 356),
    compactOd1Assay: dvh <= LAYOUT.od1CompactAssayDvhMax,
    compactAssayNextInSummary: vpClass === 'B' || (vpClass === 'A' && (vw < 360 || (dvh <= LAYOUT.portraitAssayAutoCollapseMaxDvh && uiScale >= 1.15))),
    portraitAssaySplit: vpClass === 'A' && dvh <= LAYOUT.portraitAssayAutoCollapseMaxDvh,
    rivalPanSlot, rivalPanValue: getRivalPanForLayout(rivalPanSlot),
    titleHeroMaxPx: Math.min(Math.floor(dvh * LAYOUT.titleHeroMaxRatio), LAYOUT.titleHeroMax360Px),
    titleHeroOd1MaxPx: Math.min(Math.floor(dvh * 0.26), LAYOUT.titleHeroFlexOd1Px),
  });
}

export function formatAdaptiveOnboardingCue(g = 4, inp = 'hybrid', tapOnly = false) {
  const m = (GRID_CONFIGS[g] || GRID_CONFIGS[4]).minLen;
  if (inp === 'keyboard') return `Type ${m}+ letters, press Enter`;
  if (tapOnly) return `Tap ${m}+ letters, tap last again`;
  if (inp === 'touch') return `Swipe ${m}+ letters and lift`;
  return `Drag or type ${m}+ letters`;
}

export function formatRejectionCopy(r, g = 4, letter = '') {
  if (r === 'type_mismatch') {
    const l = String(letter || '').trim().toUpperCase();
    return l ? `No ${l} on tray` : 'Letter not on tray';
  }
  return r === 'too_short' ? (g === 5 ? 'Need 4+ letters on 5×5' : 'Need 3+ letters') : r === 'already_claimed' ? 'Already claimed' : 'Not in word list';
}

export function formatTracePreviewModel(i = {}) {
  const ph = i.phase || 'empty', g = i.gridSize === 5 ? 5 : 4, rs = i.ruleset === 'classic' ? 'classic' : 'quartz';
  const minL = (GRID_CONFIGS[g] || GRID_CONFIGS[4]).minLen;
  const vb = (h) => (rs === 'classic' ? null : h >= 2 ? '◇—◇ 3x' : h === 1 ? '◇ 2x' : null);
  if (ph === 'tracing') {
    const w = String(i.word || '').toUpperCase(), el = Number.isFinite(i.expandedLength) ? i.expandedLength : w.length;
    const mm = String(i.mismatchLetter || '').trim().toUpperCase() || null;
    const pathCount = Math.max(1, Math.floor(Number(i.matchedPathCount) || 1));
    const pathIndex = Math.max(0, Math.min(pathCount - 1, Math.floor(Number(i.matchedPathIndex) || 0)));
    const showTabChip = !mm && Boolean(i.isKeyboardTyping && pathCount >= 2);
    const wideTabChip = showTabChip && el <= 6 && pathCount < 10;
    const tabChipText = showTabChip
      ? (wideTabChip ? `Tab ${pathIndex + 1}/${pathCount} · Esc` : pathCount < 10 ? `Tab ${pathIndex + 1}/${pathCount}` : `${pathIndex + 1}/${pathCount} ↻`)
      : null;
    return Object.freeze({
      phase: 'tracing', text: w, isLongWord: el >= 10, veinBadge: vb(Math.max(0, Math.floor(Number(i.veinHits) || 0))),
      showTabChip, wideTabChip, tabChipText, pathCount, pathIndex,
      showClaimChip: !mm && Boolean(i.isTapChain && el >= minL && !showTabChip),
      isKeyboardTyping: Boolean(i.isKeyboardTyping),
      mismatchLetter: mm,
      resultBadge: mm ? `✕ ${mm}` : null, specimenFlash: false, isOracleFree: true,
    });
  }
  if (ph === 'claim') {
    const w = String(i.word || '').toUpperCase(), pts = Math.max(0, Math.floor(Number(i.points) || 0));
    const sp = i.specimenBonusAwarded !== undefined ? Boolean(i.specimenBonusAwarded) : Boolean(i.isSpecimen);
    const fl = sp && Boolean(i.specimenFlashing), text = fl ? `${w} +${pts}` : w;
    return Object.freeze({
      phase: fl ? 'specimen' : 'claim', text, isLongWord: text.length >= 10,
      veinBadge: vb(Math.max(0, Math.floor(Number(i.veinHits) || 0))), showTabChip: false, showClaimChip: false,
      mismatchLetter: null,
      resultBadge: fl ? '✦ +5 Specimen!' : `+${pts}`, specimenFlash: sp, isOracleFree: true,
    });
  }
  if (ph === 'covered') {
    return Object.freeze({ phase: 'covered', text: '', isLongWord: false, veinBadge: null, showTabChip: false, showClaimChip: false, mismatchLetter: null, resultBadge: null, specimenFlash: false, isOracleFree: true });
  }
  if (ph === 'reject') {
    const mm = i.reason === 'type_mismatch' ? (String(i.mismatchLetter || i.letter || '').trim().toUpperCase() || null) : null;
    return Object.freeze({ phase: 'reject', text: formatRejectionCopy(i.reason, g, mm || ''), isLongWord: false, veinBadge: null, showTabChip: false, showClaimChip: false, mismatchLetter: mm, resultBadge: null, specimenFlash: false, isOracleFree: true });
  }
  const text = i.emptyNotice ? String(i.emptyNotice)
    : i.glintActive
    ? (Number(i.glintWordLen) >= 5
      ? 'Glint: 5+ letter word starts here'
      : Number(i.glintWordLen) >= 3
        ? `Glint: ${Math.floor(Number(i.glintWordLen))}-letter word starts here`
        : 'Glint: word starts here')
    : i.showRivalRuleCue
      ? (rs === 'classic' ? `Contested words cancel to 0 pts — find unique ${minL}+ letter words!` : `Contested words cancel to 0 pts — find unique ${minL}+ letter veins!`)
    : i.showRound1Cue ? formatAdaptiveOnboardingCue(g, i.primaryInput || 'hybrid', Boolean(i.tapOnly)) : '';
  return Object.freeze({ phase: 'empty', text, isLongWord: false, veinBadge: null, showTabChip: false, showClaimChip: false, mismatchLetter: null, resultBadge: null, specimenFlash: false, isOracleFree: true });
}

export function formatClockMMSS(ms) {
  const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export function formatSlot1RelaxedLabel(sc = 1.0) { return Number(sc) >= 1.15 ? 'Finish' : 'Finish & Assay'; }
export function formatRankDeltaLabel(ri, o = {}) {
  if (o.mode === 'relaxed') return `${Math.max(0, Math.min(100, Math.round(Number(o.harvestPct) || 0)))}% Harvest`;
  if (!ri) return '+10 to Pebble';
  if (ri.isCrown || ri.rank?.id === 'crown') return `Crown ★ · ${Math.max(0, Math.round((Number(ri.ratio) || 0.82) * 100))}%`;
  const nx = ri.nextRank || ASSAY_RANKS[0];
  return `+${Math.max(1, Math.ceil(Number(ri.pointsToNext) || 0))} to ${o.useShortLabels ? nx.shortLabel : nx.label}`;
}

export function formatSlot4Telemetry(o = {}) {
  const m = o.mode || 'solo', rs = o.ruleset === 'classic' ? 'classic' : 'quartz', c = Boolean(o.compactSlot4);
  if (m === 'rival') {
    const n = Math.max(0, Math.floor(Number(o.rivalClaims) || 0));
    return Object.freeze({ kind: 'rival', visible: true, compact: c, maxWidthPx: c ? LAYOUT.portraitSlot4RivalMaxPx : 160, ariaLabel: `Claims: ${n}`, countText: String(n), prefixText: 'Claims: ' });
  }
  if (m === 'relaxed') {
    const rem = Math.max(0, Math.floor(Number(o.glintsRemaining ?? RELAXED_CONFIG.maxGlints))), done = rem <= 0 || Boolean(o.allCommonFound);
    return Object.freeze({ kind: 'glint', visible: true, compact: c, maxWidthPx: c ? LAYOUT.portraitSlot4GlintMaxPx : 140, disabled: done, ariaLabel: done && o.allCommonFound ? 'All everyday words found!' : `${rs === 'classic' ? 'Glint' : 'Vein Glint'}, ${rem} remaining`, countText: c ? String(rem) : `(${rem})`, prefixText: 'Glint ' });
  }
  return Object.freeze({ kind: rs === 'classic' ? 'classic_plate' : 'empty', visible: rs === 'classic', compact: c, maxWidthPx: 120, ariaLabel: rs === 'classic' ? 'Clear Quartz Pure Classic' : '', countText: '', prefixText: '' });
}

export function formatNk08FilterLabel(l, n) { return `Via ${String(l || '').trim() || '?'} (${Math.max(0, Math.floor(Number(n) || 0))}) · Clear`; }
export function formatAssayHeaderLabel(rk, sc, sh = false) { return `ASSAY REVIEW · ${rk ? (sh ? rk.shortLabel || rk.label : rk.label || 'Assay') : 'Assay'} · ${Math.max(0, Math.floor(Number(sc) || 0))}`; }

export function formatContinueRunMeta(run) {
  if (!run || typeof run !== 'object') return '';
  const words = Math.max(0, Math.floor(Number(run.wordCount) || 0));
  const wTxt = `${words} ${words === 1 ? 'word' : 'words'}`;
  const gTxt = `${run.gridSize === 5 ? 5 : 4}×${run.gridSize === 5 ? 5 : 4}`;
  const suffix = run.tabOnly || run.memoryOnly ? ' · This tab only' : '';
  if (run.mode === 'daily') {
    const tag = run.isPracticeDaily ? 'Practice Daily' : 'Daily Dig';
    return `${tag} · ${formatClockMMSS(run.remainingMs ?? 0)} left${suffix}`;
  }
  if (run.mode === 'relaxed') return `${gTxt} Relaxed · ${wTxt}${suffix}`;
  if (run.mode === 'rival') return `${gTxt} vs ${formatRivalShortName(run.rivalId)} · ${formatClockMMSS(run.remainingMs ?? 0)} left${suffix}`;
  return `${gTxt} Solo · ${formatClockMMSS(run.remainingMs ?? 0)} left${suffix}`;
}

export function computeTitleModel(o = {}) {
  const rd = Math.max(0, Math.floor(Number(o.roundsCompleted) || 0)), v1 = rd === 0;
  const ds = o.dailyStatus === 'in_progress' || o.dailyStatus === 'completed' ? o.dailyStatus : 'unplayed';
  const col = Math.max(0, Math.floor(Number(o.specimenCollected) || 0)), tot = Math.max(1, Math.floor(Number(o.specimenTotal ?? SPECIMEN_CONFIG.totalCards)));
  const nw = Boolean(o.newerVersionBlocked), av = o.storageAvailable !== false, ro = nw || !av, dis = Boolean(o.od1Dismissed);
  const dailyMainLabel = ds === 'in_progress' ? `Resume Daily — ${formatClockMMSS(o.dailyRemainingMs ?? 0)}` : ds === 'completed' ? 'Daily Complete · Practice' : 'Daily Dig';
  const dailyCueText = ds === 'unplayed' ? '1 Shot Today' : '';
  const od1Message = nw ? 'Newer save detected — won’t overwrite it.' : !av ? 'Browser storage blocked — playing unsaved.' : '';
  const resRun = o.resumableRun && typeof o.resumableRun === 'object' ? o.resumableRun : null;
  const continueMetaText = resRun ? formatContinueRunMeta(resRun) : '';
  return Object.freeze({
    isVisit1: v1, visitAttr: v1 ? '1' : '2', dailyStatus: ds, dailyCoHero: !v1 && ds !== 'completed',
    quickDig4: Object.freeze({ gridSize: 4, label: 'Quick Dig 4×4', meta: '3+ letters · 3m' }),
    quickDig5: Object.freeze({ gridSize: 5, label: 'Quick Dig 5×5', meta: '4+ letters · 3m' }),
    dailyMainLabel, dailyCueText, showDailyCue: dailyCueText.length > 0, showSpecimenPeek: !v1,
    specimenPeekText: `${col}/${tot} Specimens`, isReadOnly: ro, od1Message,
    showOd1Banner: ro && !dis, showOd1Chip: ro && dis,
    showContinueGame: Boolean(resRun), continueMetaText,
  });
}

export function formatS06PreStartModel(o = {}) {
  const m = o.mode || 'daily', g = o.gridSize === 5 ? 5 : 4, minLen = (GRID_CONFIGS[g] || GRID_CONFIGS[4]).minLen;
  const cls = o.ruleset === 'classic', dip = m === 'daily' && o.dailyInProgress ? o.dailyInProgress : null, res = Boolean(dip);
  const rd = Math.max(0, Math.floor(Number(o.roundsCompleted) || 0));
  const modeTag = m === 'daily' ? (o.isPracticeDaily ? 'Daily Dig · Practice (Unranked)' : 'Daily Dig') : m === 'rival' ? (o.rivalName || 'AI Rival') : m === 'relaxed' ? 'Relaxed Dig' : 'Solo Dig';
  const fn = res ? Math.max(0, Math.floor(Number(dip.foundCount ?? dip.foundWords?.length ?? 0) || 0)) : 0;
  const resumeInfo = res ? `Daily Dig in Progress · ${formatClockMMSS(dip.remainingMs ?? 0)} Left · ${fn} Words Claimed` : '';
  const rLbl = cls ? 'Pure Classic (1×)' : 'Quartz (2×/3×)';
  const dailyNotice = m === 'daily' && !res
    ? (o.isPracticeDaily ? `Practice (Unranked) · ${rLbl}` : `1 official shot today (Quartz or Classic) · ${rLbl}`)
    : '';
  const iconStripChips = cls
    ? Object.freeze([
      Object.freeze({ text: `Trace ${minLen}+ letters`, tone: 'base' }),
      Object.freeze({ text: 'Clear Quartz Only · 1× Classic', tone: 'classic' }),
    ])
    : Object.freeze([
      Object.freeze({ text: `Trace ${minLen}+ letters`, tone: 'base' }),
      Object.freeze({ text: '◇ 2× Vein', tone: 'vein' }),
      Object.freeze({ text: '◇—◇ 3× Bridge', tone: 'vein' }),
    ]);
  return Object.freeze({
    mode: m, gridSize: g, minLen, modeTag, dateStamp: String(o.dateStr || ''), isResumingDaily: res,
    resumeInfo, dailyNotice,
    showVisit1Strip: rd === 0,
    iconStripChips,
    iconStripText: iconStripChips.map((c) => c.text).join(' · '),
    latchLabel: res ? 'Resume Dig' : 'Shake & Open Sluice',
    showClassicToggle: true, classicToggleLocked: res, classicChecked: cls,
  });
}

export function formatRivalDrawerCard(id, rec = {}, opts = {}) {
  const p = RIVALS[id] || RIVALS.boone, m = RIVAL_META[p.id] || RIVAL_META.boone;
  const w = Math.max(0, Math.floor(Number(rec.wins) || 0)), bm = Number.isFinite(rec.bestMargin) ? Math.round(rec.bestMargin) : 0;
  return Object.freeze({
    id: p.id, tier: p.tier, name: p.name, role: p.role, monogram: MONO[p.id] || 'QS',
    metaLine: w > 0 ? `✓ Defeated · Best ${bm >= 0 ? '+' : ''}${bm}` : `Tier ${p.tier} · ${p.role}`, defeated: w > 0,
    fieldTagLine1: `${p.name} — Tier ${p.tier} ${p.role}`, fieldTagLine2: getRivalTacticalCue(p.id, opts) || m.traits.join(' · '), boast: m.boast,
  });
}

export function resolveInitialAssayScreen(o = {}) {
  const vp = o.vpClass || 'A', dvh = Math.max(280, Math.round(Number(o.dvh) || 560)), m = o.mode || 'solo';
  const sp = Math.max(0, Math.floor(Number(o.unlockedSpecimenCount) || 0)), miss = Math.max(0, Math.floor(Number(o.missedCount) || 0));
  const openDirectlyInS11 = vp === 'A' && dvh <= LAYOUT.portraitAssayAutoCollapseMaxDvh && m !== 'rival' && sp === 0;
  const initialScreen = openDirectlyInS11 ? S.S11_ASSAY_BEAT3_FORENSICS : S.S10_ASSAY_BEAT1_2_SUMMARY;
  return Object.freeze({
    initialScreen, summaryExpanded: initialScreen === S.S10_ASSAY_BEAT1_2_SUMMARY, openDirectlyInS11,
    inspectCtaLabel: o.hasBuriedSpecimen ? 'Trace Buried Specimen ✦' : miss > 0 ? `Inspect Missed Words (${miss})` : 'Inspect Tray Words',
  });
}

export function requiresPauseConfirm(o = {}) {
  const a = o.action || 'quit';
  if (a === 'daily_save_exit' || a === 'save_exit') return false;
  if (a === 'daily_finish_early' || a === 'relaxed_finish') return true;
  if (a === 'quit' || a === 'restart') return Math.floor(Number(o.claimedWords) || 0) >= 1 || (Number(o.elapsedMs) || 0) >= INPUT_GUARDS.soloQuitConfirmElapsedMs;
  return false;
}

function makeDom(doc) {
  const $ = (id) => (doc?.getElementById ? doc.getElementById(id) : null);
  const hide = (id, f) => { const e = $(id); if (e) f ? e.setAttribute('hidden', '') : e.removeAttribute('hidden'); };
  const txt = (id, v) => { const e = $(id); if (e) e.textContent = v; };
  const atr = (id, k, v) => { const e = $(id); if (e) e.setAttribute(k, v); };
  const cls = (id, c, on) => { $(id)?.classList?.toggle(c, Boolean(on)); };
  const mk = (tag, c, t) => { const e = doc.createElement(tag); if (c) e.className = c; if (t != null) e.textContent = t; return e; };
  return { $, hide, txt, atr, cls, mk };
}

export function syncOverflowScrollCue(scrollEl, cueEl, { active = true, thresholdPx = 4 } = {}) {
  if (!scrollEl || !cueEl) return false;
  const hiddenByDom = Boolean(scrollEl.hasAttribute?.('hidden') || scrollEl.closest?.('[hidden]'));
  if (!active || hiddenByDom) {
    cueEl.setAttribute('hidden', '');
    scrollEl.removeAttribute?.('data-scroll-more');
    return false;
  }
  const overflow = (scrollEl.scrollHeight || 0) - (scrollEl.clientHeight || 0);
  const remaining = overflow - (scrollEl.scrollTop || 0);
  const hasMore = overflow > thresholdPx && remaining > thresholdPx;
  if (hasMore) cueEl.removeAttribute('hidden');
  else cueEl.setAttribute('hidden', '');
  scrollEl.setAttribute?.('data-scroll-more', hasMore ? 'true' : 'false');
  return hasMore;
}

export function createLayoutHudController(o = {}) {
  const doc = o.document || (typeof document !== 'undefined' ? document : null);
  const win = o.window || (typeof window !== 'undefined' ? window : null);
  const clk = o.clock || gameClock;
  const isRed = typeof o.isReducedMotion === 'function' ? o.isReducedMotion : () => false;
  const { $, hide, txt, atr, cls } = makeDom(doc);
  let cur = S.S02_TITLE_BENCH, lay = computeViewportLayout({ vw: win ? win.innerWidth : 360, dvh: win ? win.innerHeight : 560 });
  let tId = null, dId = null, rId = null, sfId = null, rpId = null, mmId = null, anims = 0, pendingSpec = null, pGen = 0, nextDig = null;
  let dupRow = null, dupBadge = null, dGen = 0;

  function syncNextDigDom() {
    const card = $('assay-next-dig');
    if (!card) return;
    const inSummary = cur === S.S10_ASSAY_BEAT1_2_SUMMARY;
    const inForensics = cur === S.S11_ASSAY_BEAT3_FORENSICS;
    const hostInSummary = Boolean(lay.compactAssayNextInSummary);
    const summary = $('assay-summary');
    const replay = $('assay-replay-bar');
    const targetParent = hostInSummary ? summary : (replay?.parentNode || null);
    if (targetParent && card.parentNode !== targetParent) {
      const hadFocus = Boolean(doc?.activeElement && (doc.activeElement === card || card.contains?.(doc.activeElement)));
      if (hostInSummary) {
        const footer = $('assay-od1-footer');
        if (footer && footer.parentNode === summary && typeof summary.insertBefore === 'function') summary.insertBefore(card, footer);
        else if (typeof summary.appendChild === 'function') summary.appendChild(card);
      } else if (replay && typeof targetParent.insertBefore === 'function') {
        targetParent.insertBefore(card, replay);
      }
      if (hadFocus && (inSummary || (!hostInSummary && inForensics))) safeFocus($('btn-next-dig'));
    }
    const show = Boolean(nextDig) && (inSummary || (!hostInSummary && inForensics));
    if (nextDig) {
      txt('next-dig-text', nextDig.text);
      txt('btn-next-dig-label', nextDig.label);
    }
    hide('assay-next-dig', !show);
  }

  function renderNextDig(model = undefined) {
    if (model !== undefined) {
      nextDig = model && model.label ? { text: String(model.text || ''), label: String(model.label) } : null;
    }
    syncNextDigDom();
    return nextDig ? { ...nextDig } : null;
  }

  function applyRivalPipPose(pose = null) {
    const av = $('btn-rival-pip')?.querySelector?.('.rival-pip__avatar');
    if (pose && typeof pose === 'object') {
      if (pose.active && rpId !== null) { clk.clearTimeout(rpId); rpId = null; }
      if (pose.rivalId) atr('btn-rival-pip', 'data-rival', pose.rivalId);
      if (pose.active && !isRed()) {
        cls('btn-rival-pip', 'is-pip-pulse', true);
        if (av?.style?.setProperty) {
          const y = Number(pose.offsetY) || 0;
          const s = Number(pose.scale) || 1;
          av.style.setProperty('--pip-y', Math.abs(y) < 1e-4 ? '0px' : `${y.toFixed(3)}px`);
          av.style.setProperty('--pip-s', Math.abs(s - 1) < 1e-4 ? '1' : s.toFixed(4));
        }
        return;
      }
      if (!pose.active && rpId === null) {
        cls('btn-rival-pip', 'is-pip-pulse', false);
      }
    }
    if (av?.style?.setProperty) {
      av.style.setProperty('--pip-y', '0px');
      av.style.setProperty('--pip-s', '1');
    }
  }

  const clearMismatchTimer = () => {
    if (mmId !== null) { clk.clearTimeout(mmId); mmId = null; }
  };

  const cancelPendingTraceBonus = () => {
    pGen++;
    clearMismatchTimer();
    if (tId !== null) { clk.clearTimeout(tId); tId = null; anims = Math.max(0, anims - 1); }
    pendingSpec = null;
  };

  const containsChild = (parent, child) => {
    if (!parent?.children || !child) return false;
    for (const c of parent.children) if (c === child) return true;
    return false;
  };

  const clearDuplicateEcho = () => {
    dGen++;
    if (dId !== null) { clk.clearTimeout(dId); dId = null; }
    if (dupBadge) { dupBadge.classList?.remove('is-dup-pulse'); dupBadge = null; }
    if (dupRow) { dupRow.classList?.remove('is-dup-pulse'); dupRow = null; }
    cls('hud-words-badge', 'is-dup-pulse', false);
    const ls = $('desktop-ledger-list');
    if (ls?.children) for (const li of ls.children) li.classList?.remove('is-dup-pulse');
  };

  const clearHudTimers = () => {
    cancelPendingTraceBonus();
    clearDuplicateEcho();
    if (rId !== null) { clk.clearTimeout(rId); rId = null; }
    if (sfId !== null) { clk.clearTimeout(sfId); sfId = null; }
    if (rpId !== null) { clk.clearTimeout(rpId); rpId = null; }
    cls('hud-rank-delta', 'is-promoted', false);
    cls('hud-specimen-pip', 'is-flash', false);
    cls('btn-rival-pip', 'is-pip-pulse', false);
    cls('trace-pill', 'is-mismatch', false);
    $('trace-pill')?.removeAttribute?.('data-mismatch');
    cls('trace-result-badge', 'micro-badge--mismatch', false);
    applyRivalPipPose(null);
    anims = 0;
  };

  function triggerSpecimenPipFlash() {
    cls('hud-specimen-pip', 'is-flash', true);
    if (sfId !== null) clk.clearTimeout(sfId);
    sfId = clk.setTimeout(() => { sfId = null; cls('hud-specimen-pip', 'is-flash', false); }, 220);
  }

  function settleMotionForReduction() {
    if (tId !== null) {
      clk.clearTimeout(tId); tId = null;
      anims = Math.max(0, anims - 1);
      const sp = pendingSpec; pendingSpec = null;
      if (sp) {
        updateTracePreview({ ...sp, isSpecimen: true, specimenBonusAwarded: true, specimenFlashing: true });
        triggerSpecimenPipFlash();
        sp.onSpecimenFlash?.();
      }
    }
    applyRivalPipPose(null);
  }

  function applyRootPreferences(p = {}) {
    const h = doc?.documentElement; if (!h) return;
    if (p.motion === 'auto' || p.motion === 'reduced' || p.motion === 'full') h.setAttribute('data-motion', p.motion);
    const rawMotion = (p.motion === 'auto' || p.motion === 'reduced' || p.motion === 'full')
      ? p.motion
      : (h.getAttribute('data-motion') || 'auto');
    const eff = p.effectiveMotion === 'reduced' || p.effectiveMotion === 'full'
      ? p.effectiveMotion
      : resolveEffectiveMotion(rawMotion, win);
    h.setAttribute('data-motion-effective', eff);
    if (p.contrast === 'standard' || p.contrast === 'high') h.setAttribute('data-contrast', p.contrast);
    if (p.handedness === 'right' || p.handedness === 'left') h.setAttribute('data-hand', p.handedness);
    if (p.uiScale !== undefined) {
      const s = Number(p.uiScale) >= 1.3 ? 1.3 : Number(p.uiScale) >= 1.15 ? 1.15 : 1.0;
      h.setAttribute('data-scale', String(s)); h.style?.setProperty?.('--ui-scale', String(s));
    }
  }

  function applyViewportLayout(p = {}) {
    // Android: html.android pads the workbench to --edge-guard (32px) instead of 12px so no cube or button starts in the
    // system Back-gesture strip at either side edge; the tray shrinks by the same amount so it still fits.
    const edge = doc?.documentElement?.classList?.contains?.('android') ? ANDROID_EDGE_GUARD_PX - LAYOUT.portraitTrayMarginSumPx / 2 : 0;
    // The formula already includes the base padding. Count only inset excess,
    // taking the larger of the safe area and Back gesture strip on each side.
    const styles = doc?.documentElement && win?.getComputedStyle?.(doc.documentElement);
    const inset = (key, base) => Math.ceil(parseFloat(styles?.getPropertyValue?.(key)) || 0) - base;
    const previous = lay.vpClass;
    lay = computeViewportLayout({
      vw: p.vw ?? (win ? win.innerWidth : 360), dvh: p.dvh ?? (win ? win.innerHeight : 560),
      gridSize: p.gridSize ?? lay.gridSize, uiScale: p.uiScale ?? lay.uiScale,
      dpr: p.dpr ?? (win ? win.devicePixelRatio : 1), handedness: p.handedness ?? lay.handedness,
      safeLeft: Math.max(Number(p.safeLeft) || 0, edge, inset('--sl-i', 12)),
      safeRight: Math.max(Number(p.safeRight) || 0, edge, inset('--sr', 12)),
      safeTop: Math.max(Number(p.safeTop) || 0, inset('--st', 4)),
      safeBottom: Math.max(Number(p.safeBottom) || 0, inset('--sb', 4)),
    });
    const a = $('app');
    if (a) { a.setAttribute('data-vp-class', lay.vpClass); a.style?.setProperty?.('--tray-size', `${lay.activeTrayPx}px`); a.style?.setProperty?.('--assay-tray-size', `${lay.assayTrayPx}px`); a.style?.setProperty?.('--pause-tray-size', `${lay.pauseTrayPx}px`); }
    if (a) a.setAttribute('data-compact-slot', String(lay.compactSlot4));
    if (previous !== lay.vpClass && WORKBENCH_SCREENS.includes(cur)) setScreen(cur);
    else { syncNextDigDom(); syncAllOverflowScrollCues(); }
    return lay;
  }

  function syncAssaySummaryScrollCue() {
    return syncOverflowScrollCue($('assay-summary'), $('assay-summary-scroll-cue'), {
      active: cur === S.S10_ASSAY_BEAT1_2_SUMMARY,
    });
  }

  function syncAllOverflowScrollCues() {
    const assay = syncAssaySummaryScrollCue();
    const modesBody = $('sheet-modes-body') || $('sheet-modes')?.querySelector?.('.sheet__body');
    const modes = syncOverflowScrollCue(modesBody, $('sheet-modes-scroll-cue'), {
      active: cur === S.S03_MODE_RIVAL_DRAWER,
    });
    const settingsBody = $('sheet-settings-body') || $('sheet-settings')?.querySelector?.('.sheet__body');
    const settings = syncOverflowScrollCue(settingsBody, $('sheet-settings-scroll-cue'), {
      active: cur === S.S05_RULES_AND_SETTINGS,
    });
    const pause = syncOverflowScrollCue($('pause-rail'), $('pause-rail-scroll-cue'), {
      active: cur === S.S08_PAUSED_VEILED,
    });
    return { assay, modes, settings, pause };
  }

  function setScreen(n) {
    if (!S[n]) throw new Error(`Unknown screen: ${n}`);
    if (n !== S.S07_ACTIVE_PLAY) { cancelPendingTraceBonus(); clearDuplicateEcho(); }
    cur = n;
    const sh = SHEET_SCREENS.includes(n), wb = WORKBENCH_SCREENS.includes(n);
    if (!sh) {
      atr('app', 'data-screen', n);
      hide('screen-boot', n !== S.S01_BOOT_LOADING);
      hide('screen-title', n !== S.S02_TITLE_BENCH);
      hide('screen-workbench', !wb);
    }
    const isRel = $('app')?.getAttribute?.('data-mode') === 'relaxed';
    const desktopTimed = !isRel && lay.vpClass === 'D';
    const activeOrExpiry = n === S.S07_ACTIVE_PLAY || n === S.S09_EXPIRY_AUTO_COMMIT;
    const vis = [
      ['veil-prestart', n === S.S06_PRE_START_VEILED], ['veil-paused', n === S.S08_PAUSED_VEILED],
      ['pause-rail', n === S.S08_PAUSED_VEILED], ['expiry-banner', n === S.S09_EXPIRY_AUTO_COMMIT],
      ['assay-summary', n === S.S10_ASSAY_BEAT1_2_SUMMARY], ['assay-s10-actions', n === S.S10_ASSAY_BEAT1_2_SUMMARY],
      ['assay-forensics', n === S.S11_ASSAY_BEAT3_FORENSICS],
      ['assay-s11-bar', n === S.S11_ASSAY_BEAT3_FORENSICS || (n === S.S10_ASSAY_BEAT1_2_SUMMARY && (lay.vpClass === 'B' || lay.vpClass === 'D'))],
      ['assay-replay-bar', n === S.S10_ASSAY_BEAT1_2_SUMMARY || n === S.S11_ASSAY_BEAT3_FORENSICS],
      ['desktop-ledger', activeOrExpiry && lay.vpClass === 'D'],
      ['hud-hourglass-card', activeOrExpiry && desktopTimed],
      ['sheet-backdrop', sh], ['sheet-modes', n === S.S03_MODE_RIVAL_DRAWER],
      ['sheet-specimens', n === S.S04_SPECIMEN_CASE], ['sheet-settings', n === S.S05_RULES_AND_SETTINGS],
      ['sheet-about', n === S.S12_ABOUT_PROVENANCE], ['sheet-wordcheck', n === S.S13_WORD_CHECK],
    ];
    for (const [id, show] of vis) hide(id, !show);
    if (activeOrExpiry) {
      hide('hud-timer-box', isRel || desktopTimed);
      hide('slot-1', desktopTimed);
    }
    if (!sh && n !== S.S10_ASSAY_BEAT1_2_SUMMARY && n !== S.S11_ASSAY_BEAT3_FORENSICS) nextDig = null;
    syncNextDigDom();
    syncAllOverflowScrollCues();
    return cur;
  }

  function updateTracePreview(i = {}) {
    if (!i.specimenFlashing) cancelPendingTraceBonus();
    else clearMismatchTimer();
    if (i.phase === 'covered' || i.phase === 'claim' || (i.phase === 'reject' && i.reason !== 'already_claimed')) {
      clearDuplicateEcho();
    }
    const sp = i.specimenBonusAwarded !== undefined ? Boolean(i.specimenBonusAwarded) : Boolean(i.isSpecimen);
    if (i.phase === 'claim' && sp && !i.specimenFlashing && isRed()) {
      const m = updateTracePreview({ ...i, isSpecimen: true, specimenBonusAwarded: true, specimenFlashing: true });
      triggerSpecimenPipFlash();
      i.onSpecimenFlash?.();
      return m;
    }
    const m = formatTracePreviewModel(i);
    const hasVein = Boolean(m.veinBadge), hasRight = Boolean(m.showTabChip || m.showClaimChip || m.resultBadge);
    const isMm = Boolean(m.mismatchLetter);
    atr('trace-pill', 'data-phase', m.phase); cls('trace-pill', 'is-long-word', m.isLongWord);
    cls('trace-pill', 'is-mismatch', isMm);
    if (isMm) atr('trace-pill', 'data-mismatch', m.mismatchLetter);
    else $('trace-pill')?.removeAttribute?.('data-mismatch');
    cls('trace-pill', 'has-badges', hasVein || hasRight);
    cls('trace-pill', 'has-right-only', !hasVein && hasRight);
    cls('trace-pill', 'has-vein-only', hasVein && !hasRight);
    cls('trace-pill', 'has-tab-wide', Boolean(m.wideTabChip));
    txt('trace-text', m.text); txt('trace-vein-badge', m.veinBadge || ''); hide('trace-vein-badge', !m.veinBadge);
    const te = $('trace-text'); if (te) te.scrollLeft = m.phase === 'tracing' ? (te.scrollWidth || 0) : 0;
    txt('trace-tab-badge', m.showTabChip ? (m.tabChipText || 'Tab ↻') : m.showClaimChip ? 'Bank' : '');
    const tabEl = $('trace-tab-badge');
    if (tabEl) {
      if (m.showTabChip) {
        tabEl.setAttribute('title', `Route ${m.pathIndex + 1} of ${m.pathCount} — Tab to switch, Escape to clear`);
        tabEl.setAttribute('data-path-index', String(m.pathIndex + 1));
        tabEl.setAttribute('data-path-count', String(m.pathCount));
      } else {
        tabEl.removeAttribute('title');
        tabEl.removeAttribute('data-path-index');
        tabEl.removeAttribute('data-path-count');
      }
    }
    hide('trace-tab-badge', !m.showTabChip && !m.showClaimChip); txt('trace-result-badge', m.resultBadge || '');
    cls('trace-result-badge', 'micro-badge--specimen', m.phase === 'specimen');
    cls('trace-result-badge', 'micro-badge--mismatch', isMm && m.phase === 'tracing');
    hide('trace-result-badge', !m.resultBadge);
    atr('btn-trace-preview', 'aria-label', formatTracePreviewAriaLabel({
      ...m,
      word: i.word,
      ruleset: i.ruleset,
      gridSize: i.gridSize,
      veinHits: i.veinHits,
      points: i.points,
      isSpecimen: sp,
      specimenBonusAwarded: sp,
      mismatchLetter: m.mismatchLetter,
      path: i.path,
      faces: i.faces,
      rotation: i.rotation,
      expandedLength: i.expandedLength,
      isDragChain: Boolean(i.isDragChain),
      isTapChain: Boolean(i.isTapChain),
    }));
    if (m.phase === 'tracing' && isMm) {
      const g = pGen;
      const restoreInput = { ...i, mismatchLetter: null };
      mmId = clk.setTimeout(() => {
        mmId = null;
        if (g !== pGen || cur !== S.S07_ACTIVE_PLAY) return;
        updateTracePreview(restoreInput);
      }, 650);
    }
    if (i.phase === 'claim' && sp && !i.specimenFlashing) {
      const g = pGen;
      pendingSpec = i;
      anims++;
      tId = clk.setTimeout(() => {
        tId = null; anims = Math.max(0, anims - 1);
        const curSp = pendingSpec; pendingSpec = null;
        if (g !== pGen || !curSp) return;
        updateTracePreview({ ...curSp, isSpecimen: true, specimenBonusAwarded: true, specimenFlashing: true });
        triggerSpecimenPipFlash();
        curSp.onSpecimenFlash?.();
      }, KINEMATICS.MICRO_STAGGER_MS.specimenFlash);
    }
    return m;
  }

  function updateHudSlots(st = {}) {
    const m = st.mode || 'solo', rs = st.ruleset === 'classic' ? 'classic' : 'quartz', rel = m === 'relaxed';
    const desktopTimed = !rel && lay.vpClass === 'D';
    atr('app', 'data-mode', m); atr('app', 'data-ruleset', rs);
    hide('hud-timer-box', rel || desktopTimed); hide('btn-finish-assay', !rel);
    hide('slot-1', desktopTimed);
    hide('hud-hourglass-card', rel || (cur !== S.S07_ACTIVE_PLAY && cur !== S.S09_EXPIRY_AUTO_COMMIT) || lay.vpClass !== 'D');
    if (!rel) {
      const remMs = st.remainingMs ?? 180000;
      const totMs = Math.max(1000, Number(st.totalDurationMs) || 180000);
      const clockText = formatClockMMSS(remMs);
      const isLL = Boolean(st.isLastLight);
      const hgRunning = Boolean(st.hourglassRunning) && cur === S.S07_ACTIVE_PLAY;
      const hgParams = {
        remainingMs: remMs,
        totalMs: totMs,
        isLastLight: isLL,
        running: hgRunning,
        reducedMotion: Boolean(st.reducedMotion),
        nowMs: Number.isFinite(st.nowMs) ? st.nowMs : clk.now(),
      };
      txt('hud-timer-val', clockText);
      cls('hud-timer-box', 'is-last-light', isLL); hide('hud-lastlight-ico', !isLL);
      const gMob = updateHourglassSvg($('hud-hourglass-compact'), hgParams);
      updateHourglassSvg($('hud-hourglass-desktop'), hgParams);
      cls('hud-hourglass-card', 'is-last-light', isLL);
      txt('hud-hourglass-time', clockText);
      txt('hud-hourglass-label', isLL ? 'Last Light' : 'Sand Remaining');
      txt('hud-hourglass-pct', `${gMob.pctRemaining}% left`);
    } else {
      const fb = $('btn-finish-assay'); if (fb) fb.disabled = (Number(st.wordCount) || 0) < RELAXED_CONFIG.minWordsToAssay;
      txt('btn-finish-assay-label', formatSlot1RelaxedLabel(lay.uiScale)); cls('btn-finish-assay', 'is-milestone-pulse', Boolean(st.relaxedMilestonePulse));
    }
    const w = Math.max(0, Math.floor(Number(st.wordCount) || 0));
    txt('hud-score-val', String(Math.max(0, Math.floor(Number(st.score) || 0))));
    txt('hud-words-badge', `${w} ${w === 1 ? 'word' : 'words'}`);
    if ((dupRow && (dupRow.isConnected === false || !containsChild($('desktop-ledger-list'), dupRow))) ||
        (dupBadge && dupBadge.isConnected === false)) {
      clearDuplicateEcho();
    }
    const sc = Math.max(0, Math.floor(Number(st.specimenCount) || 0));
    txt('hud-specimen-count', String(sc));
    atr('hud-specimen-pip', 'data-count', String(sc));
    cls('hud-specimen-pip', 'has-specimens', sc > 0);
    const ratio = rel ? Math.max(0, Math.min(1, (Number(st.harvestPct) || 0) / 100)) : Math.max(0, Math.min(1, Number(st.rankProgressRatio) || 0));
    $('hud-rank-fill')?.style?.setProperty?.('--rank-ratio', ratio.toFixed(4));
    txt('hud-rank-delta', formatRankDeltaLabel(st.rankInfo, { useShortLabels: lay.useShortLabels, mode: m, harvestPct: st.harvestPct }));
    const s4 = formatSlot4Telemetry({ mode: m, ruleset: rs, rivalClaims: st.rivalClaims, glintsRemaining: st.glintsRemaining, allCommonFound: st.allCommonFound, compactSlot4: lay.compactSlot4 });
    hide('btn-rival-pip', s4.kind !== 'rival'); hide('btn-glint', s4.kind !== 'glint'); hide('nk06-classic-plate', s4.kind !== 'classic_plate');
    if (s4.kind === 'rival') { atr('btn-rival-pip', 'aria-label', s4.ariaLabel); txt('rival-pip-count', s4.countText); }
    if (s4.kind === 'glint') { const gb = $('btn-glint'); if (gb) gb.disabled = Boolean(s4.disabled); atr('btn-glint', 'aria-label', s4.ariaLabel); txt('glint-count', s4.countText); }
    return s4;
  }

  function pulseDuplicateWordFeedback(w) {
    clearDuplicateEcho();
    const badge = $('hud-words-badge');
    const up = String(w || '').toUpperCase(), ls = $('desktop-ledger-list');
    let row = null;
    if (ls?.children) for (const li of ls.children) {
      if (li.getAttribute?.('data-word') === up) { row = li; break; }
    }
    dupBadge = badge || null;
    dupRow = row;
    dupBadge?.classList?.add('is-dup-pulse');
    dupRow?.classList?.add('is-dup-pulse');
    const g = dGen;
    dId = clk.setTimeout(() => {
      if (g !== dGen) return;
      clearDuplicateEcho();
    }, 220);
  }

  // W6-S2-11: Highlight #hud-rank-delta (.is-promoted) when rank tier advances live during play.
  function pulseRankPromotion(durationMs = 1200) {
    cls('hud-rank-delta', 'is-promoted', true);
    if (rId !== null) clk.clearTimeout(rId);
    const ms = Math.max(160, Math.round(Number(durationMs) || 1200));
    rId = clk.setTimeout(() => { rId = null; cls('hud-rank-delta', 'is-promoted', false); }, ms);
  }

  // W6-S2-08 / W5-S4-05 / W4-S3-10: Static border+text pulse for Reduced mode (Full mode is driven directly by rig.triggerRivalPip).
  function pulseRivalPip(rivalId = 'boone') {
    const id = RIVALS[rivalId] ? rivalId : 'boone';
    const dur = Math.max(100, Math.round(Number(RIVALS[id]?.pipPulseMs) || 180));
    atr('btn-rival-pip', 'data-rival', id);
    cls('btn-rival-pip', 'is-pip-pulse', true);
    applyRivalPipPose(null);
    if (rpId !== null) clk.clearTimeout(rpId);
    rpId = clk.setTimeout(() => { rpId = null; cls('btn-rival-pip', 'is-pip-pulse', false); applyRivalPipPose(null); }, dur);
  }

  function updateAssayS11Bar(p = {}) {
    const hf = Boolean(p.filterLetter);
    const sc = Math.max(0, Math.floor(Number(p.score) || 0));
    const rk = p.rank ? (lay.useShortLabels ? p.rank.shortLabel || p.rank.label : p.rank.label || 'Assay') : 'Assay';
    if ($('assay-s11-score')) {
      txt('assay-s11-label', hf ? 'Summary' : (p.isPracticeDaily ? `Practice · ${p.rank?.shortLabel || 'Prospector'}` : `ASSAY REVIEW · ${rk}`));
      txt('assay-s11-score', String(sc));
    } else {
      txt('assay-s11-label', hf ? `Summary · ${sc}` : (p.isPracticeDaily ? `Practice · ${p.rank?.shortLabel || 'Prospector'} · ${sc}` : formatAssayHeaderLabel(p.rank, sc, lay.useShortLabels)));
    }
    cls('assay-s11-bar', 'is-filtered', hf);
    atr('btn-assay-toggle', 'aria-expanded', p.summaryExpanded ? 'true' : 'false');
    atr('btn-assay-toggle', 'aria-label', `${p.summaryExpanded ? 'Hide' : 'Show'} Assay Summary, ${rk}, ${sc} points`);
    hide('btn-assay-toggle', false);
    txt('nk08-filter-text', hf ? formatNk08FilterLabel(p.filterLetter, p.filterCount) : ''); hide('btn-nk08-clear', !hf);
    const ro = Boolean(p.newerVersionBlocked || p.statelessReadOnly), fold = ro && lay.compactOd1Assay;
    hide('assay-od1-pill', !fold); hide('assay-od1-footer', !ro || fold);
  }

  return {
    getScreen: () => cur, getLayout: () => lay, getActiveDomAnims: () => anims,
    applyRootPreferences, applyViewportLayout, setScreen, updateTracePreview,
    updateHudSlots, pulseDuplicateWordFeedback, clearDuplicateEcho, pulseRankPromotion, pulseRivalPip, applyRivalPipPose,
    settleMotionForReduction, updateAssayS11Bar, renderNextDig, syncAssaySummaryScrollCue, syncAllOverflowScrollCues, clearHudTimers, cancelPendingTraceBonus,
  };
}

export function createAssayCeremonyController(o = {}) {
  const clk = o.clock || gameClock, doc = o.document || (typeof document !== 'undefined' ? document : null);
  const { $, hide, txt, atr, cls, mk } = makeDom(doc);
  const isRed = typeof o.isReducedMotion === 'function' ? o.isReducedMotion : () => false;
  const onTick = typeof o.onBeat1BAudioTick === 'function' ? o.onBeat1BAudioTick : null;
  const onCA = typeof o.onCancelAudio === 'function' ? o.onCancelAudio : null;
  const onExt = typeof o.onExternalCancel === 'function' ? o.onExternalCancel : null;
  const onSet = typeof o.onBeat1Settled === 'function' ? o.onBeat1Settled : null;
  const onFlip = typeof o.onSpecimenFlip === 'function' ? o.onSpecimenFlip : null;
  const onOpenSpec = typeof o.onOpenSpecimenCard === 'function' ? o.onOpenSpecimenCard : null;
  const onShowdownArt = typeof o.onRivalShowdownMounted === 'function' ? o.onRivalShowdownMounted : null;

  const tallyTimers = new Set(), revealTimers = new Set(), turningCards = new Set();
  let ph = 'idle', expAt = -Infinity, skipAt = -Infinity, lastAu = -Infinity, ticks = 0, rev = 0, cur = null;
  function schedule(timers, fn, delay) {
    const id = clk.setTimeout(() => { timers.delete(id); fn(); }, delay);
    timers.add(id);
  }
  function cancel(timers) {
    for (const id of timers) clk.clearTimeout(id);
    timers.clear();
  }
  const tallyActive = () => ph === 'beat1a' || ph === 'beat1b';
  const timerCount = () => tallyTimers.size + revealTimers.size;
  const activeCount = () => Number(tallyActive()) + turningCards.size;
  function settleCards() {
    cancel(revealTimers);
    for (const card of turningCards) card.className = 'specimen-unlock-card is-settled';
    turningCards.clear();
  }
  const clrK = (e) => { if (!e) return; if (e.replaceChildren) e.replaceChildren(); else e.textContent = ''; };

  function addChip(ls, cw) {
    if (!ls || !doc?.createElement) return;
    const li = mk('li', 'contested-chip');
    li.setAttribute('data-word', cw.word);
    li.appendChild(mk('span', 'contested-chip__txt', `✕ ${cw.word} · 0 pts`));
    if (cw.isSpecimen) li.appendChild(mk('span', 'contested-chip__spec', '✦ Kept'));
    ls.appendChild(li);
  }

  function renderSettled(s) {
    if (!s || ph === 'settled') return;
    const ls = $('beat1b-list'); clrK(ls);
    for (const cw of s.contestedWords || []) addChip(ls, cw);
    rev = (s.contestedWords || []).length;
    const pNet = s.playerNetScore ?? 0, rNet = s.rivalNetScore ?? 0;
    const resolved = resolveRivalOutcome(s);
    const label = s.outcomeLabel && resolved.outcome === s.outcome ? s.outcomeLabel : resolved.outcomeLabel;
    txt('tally-player-net', `Clear ${pNet}`); txt('tally-rival-net', `Clear ${rNet}`);
    txt('tally-contested-count', `✕ ${s.contestedCount ?? 0} (${s.playerContestedScore ?? 0} pts)`);
    txt('rival-outcome-seal', label); atr('rival-outcome-seal', 'data-outcome', resolved.outcome);
    atr('rival-outcome-seal', 'aria-label', `${label}, Clear ${pNet} to ${rNet}`);
    if (doc?.activeElement === $('btn-beat1-skip')) safeFocus($('assay-heading'));
    hide('btn-beat1-skip', true);
    cls('beat1b-list', 'is-pending-chips', false);
    cls('assay-rival-box', 'is-pending-hb', false);
    if (s.heartbreaker) {
      txt('heartbreaker-text', `Heartbreaker: ${s.heartbreaker.word} (${s.heartbreaker.playerPoints} pts contested · Tap to trace)`);
      atr('btn-heartbreaker', 'data-word', s.heartbreaker.word); hide('btn-heartbreaker', false);
    } else {
      atr('btn-heartbreaker', 'data-word', ''); txt('heartbreaker-text', ''); hide('btn-heartbreaker', true);
    }
    ph = 'settled'; onSet?.(s);
  }

  function startShowdown(s, p = {}) {
    cancelAllCeremonies({ silent: true });
    cur = s || null; expAt = Number.isFinite(p.expiryAtMs) ? p.expiryAtMs : clk.now();
    skipAt = -Infinity; lastAu = -Infinity; ticks = 0; rev = 0;
    txt('rival-outcome-seal', 'Counting…'); atr('rival-outcome-seal', 'data-outcome', 'pending'); atr('rival-outcome-seal', 'aria-label', 'Counting');
    hide('btn-heartbreaker', true); atr('btn-heartbreaker', 'data-word', ''); txt('heartbreaker-text', '');
    clrK($('beat1b-list')); hide('btn-beat1-skip', true);
    cls('beat1b-list', 'is-pending-chips', false);
    cls('assay-rival-box', 'is-pending-hb', false);
    if (!s) {
      hide('assay-rival-box', true);
      const rImg = $('rival-showdown-img');
      rImg?.setAttribute?.('hidden', ''); rImg?.removeAttribute?.('data-art-loaded');
      return { strideMs: 0, totalBeat1BMs: 0, immediate: true };
    }
    hide('assay-rival-box', false);
    txt('rival-showdown-name', s.rivalName || 'AI Rival');
    txt('rival-showdown-monogram', MONO[s.rivalId] || 'QS');
    onShowdownArt?.(s.rivalId || 'boone', $('rival-showdown-img'));
    txt('tally-player-gross', `Gross ${s.playerGrossScore ?? 0}`); txt('tally-rival-gross', `Gross ${s.rivalGrossScore ?? 0}`);
    const list = Array.isArray(s.contestedWords) ? s.contestedWords : [];
    const strideMs = list.length ? computeBeat1BStrideMs(list.length) : 0, totalBeat1BMs = list.length * strideMs;
    if (isRed()) { renderSettled(s); return { strideMs, totalBeat1BMs: 0, immediate: true }; }

    ph = 'beat1a';
    txt('tally-player-net', 'Clear …'); txt('tally-rival-net', 'Clear …'); txt('tally-contested-count', '✕ 0');
    clrK($('beat1b-list')); hide('btn-beat1-skip', false);
    cls('beat1b-list', 'is-pending-chips', list.length > 0);
    cls('assay-rival-box', 'is-pending-hb', Boolean(s.heartbreaker));
    schedule(tallyTimers, () => {
      if (!cur) return;
      ph = 'beat1b';
      if (!list.length) { renderSettled(s); return; }
      const ls = $('beat1b-list');
      list.forEach((it, i) => schedule(tallyTimers, () => {
        if (!cur || ph !== 'beat1b') return;
        rev = i + 1; addChip(ls, it); txt('tally-contested-count', `✕ ${rev}`);
        const now = clk.now();
        if (onTick && ticks < AUDIO.beat1BMaxAudioTicks && now - lastAu >= AUDIO.beat1BAudioMinIntervalMs) {
          lastAu = now; ticks++; onTick({ index: i, word: it.word, isSpecimen: Boolean(it.isSpecimen) });
        }
      }, i * strideMs));
      schedule(tallyTimers, () => { if (cur && ph !== 'settled') renderSettled(s); }, Math.min(KINEMATICS.ASSAY_BEAT1B_MAX_MS, totalBeat1BMs + Math.max(40, strideMs)));
    }, KINEMATICS.ASSAY_BEAT1A_GROSS_MS);
    return { strideMs, totalBeat1BMs, immediate: false };
  }

  function startSpecimenReveal(specs = [], buried = null) {
    settleCards();
    const box = $('assay-specimen-box'); if (!box) return;
    clrK(box);
    const hasU = Array.isArray(specs) && specs.length > 0;
    cls('assay-specimen-box', 'specimen-beat--multi', hasU && specs.length >= 2);
    hide('btn-assay-open-case', !hasU);
    if (!hasU && !buried) { hide('assay-specimen-box', true); return; }
    hide('assay-specimen-box', false);
    if (!doc?.createElement) return;
    const red = isRed();
    if (hasU) {
      specs.forEach((sp, i) => {
        const c = mk('div', red ? 'specimen-unlock-card is-settled' : 'specimen-unlock-card is-flipping');
        c.appendChild(mk('span', 'specimen-tag', sp.sessionOnly ? 'SESSION NOTE (UNSAVED) ✦' : sp.isNew ? 'NEW SPECIMEN ✦' : 'SPECIMEN ✦'));
        const head = sp.word && sp.title && sp.word !== sp.title ? `${sp.word} — ${sp.title}` : (sp.title || sp.word || '');
        c.appendChild(mk('strong', '', ` ${head}`));
        if (sp.blurb || sp.habitatWhisper) c.appendChild(mk('p', 'assay-note', sp.blurb || sp.habitatWhisper));
        if (sp.cardId) {
          const b = mk('button', 'btn btn--secondary btn--mini specimen-unlock-card__btn');
          b.id = `btn-spec-note-${sp.cardId}`; b.type = 'button';
          b.setAttribute('aria-label', `Open ${head} in Specimen Case`);
          b.appendChild(mk('span', 'btn__surface', `Open ${sp.word || sp.title || 'Card'} in Case`));
          b.addEventListener('click', () => onOpenSpec?.({ cardId: sp.cardId, trayId: sp.trayId, word: sp.word, returnFocusId: b.id, returnFocusEl: b }));
          c.appendChild(b);
        }
        box.appendChild(c);
        if (!red) {
          turningCards.add(c);
          const reveal = () => {
            // Commit the folded pose even when the first face starts in its mount task.
            void c.offsetWidth;
            c.className = 'specimen-unlock-card is-revealing';
            onFlip?.({ cardId: sp.cardId, word: sp.word, index: i });
            schedule(revealTimers, () => {
              c.className = 'specimen-unlock-card is-settled';
              turningCards.delete(c);
            }, KINEMATICS.SPECIMEN_CARD_FLIP_MS);
          };
          if (!i) reveal();
          else schedule(revealTimers, reveal, i * KINEMATICS.SPECIMEN_CARD_STAGGER_MS);
        } else if (i === 0) {
          onFlip?.({ cardId: sp.cardId, word: sp.word, index: 0 });
        }
      });
    } else if (buried) {
      const c = mk('div', 'specimen-unlock-card specimen-unlock-card--buried');
      c.appendChild(mk('span', 'specimen-tag', 'BURIED SPECIMEN ✦'));
      c.appendChild(mk('p', 'assay-note', buried.habitatWhisper || 'A Hot Springs Specimen was hiding in this tray — trace it in Forensics.'));
      box.appendChild(c);
    }
  }

  function finishPresentation() {
    if (!tallyActive() && !turningCards.size) return;
    cancel(tallyTimers);
    settleCards();
    onCA?.(AUDIO.beat1BCancelFadeMs);
    if (tallyActive()) renderSettled(cur);
  }

  function skipBeat1() {
    if (Number.isFinite(expAt) && clk.now() - expAt < INPUT_GUARDS.expiryGuardMs) return { skipped: false, reason: 'expiry_guard' };
    if (!cur || (ph !== 'beat1a' && ph !== 'beat1b')) return { skipped: false, reason: 'not_running' };
    skipAt = clk.now(); finishPresentation();
    return { skipped: true, replayArmedAtMs: skipAt + INPUT_GUARDS.skipReplayArmGuardMs };
  }

  function canTriggerReplay() {
    const now = clk.now();
    if (Number.isFinite(expAt) && now - expAt < INPUT_GUARDS.expiryGuardMs) return { allowed: false, reason: 'expiry_guard' };
    if (Number.isFinite(skipAt) && now - skipAt < INPUT_GUARDS.skipReplayArmGuardMs) return { allowed: false, reason: 'skip_arm_guard' };
    return { allowed: true, reason: 'ok' };
  }

  function cancelAllCeremonies(p = {}) {
    const had = timerCount() > 0 || activeCount() > 0;
    cancel(tallyTimers); settleCards(); ph = 'idle'; skipAt = -Infinity; cur = null;
    cls('beat1b-list', 'is-pending-chips', false);
    cls('assay-rival-box', 'is-pending-hb', false);
    if (!p.silent) { if (had) onCA?.(AUDIO.beat1BCancelFadeMs); onExt?.(); }
    return had;
  }

  return {
    getPhase: () => ph, getActiveDomAnims: activeCount, getPendingTimerCount: timerCount,
    getAudioTicksFired: () => ticks, getRevealedContested: () => rev, isIdle: () => !activeCount() && !timerCount(),
    setExpiryTime: (ms) => { expAt = Number.isFinite(ms) ? ms : clk.now(); },
    startShowdown, startSpecimenReveal, finishPresentation, skipBeat1, canTriggerReplay, cancelAllCeremonies,
  };
}

export function createUiController(o = {}) {
  const doc = o.document || (typeof document !== 'undefined' ? document : null);
  const win = o.window || (typeof window !== 'undefined' ? window : null);
  const clk = o.clock || gameClock, cb = o.callbacks || {};
  const { $, hide, txt, atr, cls, mk } = makeDom(doc);
  let moPref = 'auto', gId = null, od1Dis = false, od1Blk = false, statRo = false, pendP = null, spRet = null, wcRet = null;
  const isRed = () => resolveEffectiveMotion(moPref, win) === 'reduced';
  const layoutHud = createLayoutHudController({ document: doc, window: win, clock: clk, isReducedMotion: isRed });
  const scheduleScrollCue = () => {
    layoutHud.syncAllOverflowScrollCues();
    win?.requestAnimationFrame?.(() => layoutHud.syncAllOverflowScrollCues());
  };
  const focus = createFocusManager({ document: doc, clock: clk });
  const ceremony = createAssayCeremonyController({
    clock: clk, document: doc, isReducedMotion: isRed,
    onBeat1BAudioTick: cb.onBeat1BAudioTick, onCancelAudio: cb.onCancelAudio,
    onExternalCancel: cb.onExternalCancel,
    onBeat1Settled: (s) => { scheduleScrollCue(); cb.onBeat1Settled?.(s); },
    onSpecimenFlip: (info) => { scheduleScrollCue(); cb.onSpecimenFlip?.(info); },
    onOpenSpecimenCard: cb.onOpenSpecimenCard,
    onRivalShowdownMounted: cb.onRivalShowdownMounted,
  });

  const setup = { mode: 'rival', rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', cubeOrientation: CUBE_ORIENTATION.defaultMode };
  let s06 = { mode: 'daily', gridSize: 4, ruleset: 'quartz', dateStr: '', dailyInProgress: null, roundsCompleted: 0, rivalName: '', isPracticeDaily: false };
  let snap = { mode: 'solo', rank: null, score: 0, forensicsTab: 'finds', selectedWord: null, scrollTop: 0, rotation: 0, filterLetter: null, filterCount: 0, newerVersionBlocked: false, statelessReadOnly: false };
  const unbinds = [], bg = () => [$('screen-title'), $('screen-workbench')].filter(Boolean);
  const openSheet = (scr, sid, retEl, retId, initEl, onClose, fallbackIds) => {
    cb.onOverlayOpen?.(scr);
    layoutHud.setScreen(scr);
    focus.openLayer({
      id: scr, containerEl: $(sid), backgroundEls: bg(),
      returnFocusEl: retEl || $(retId), returnFocusId: retId, fallbackIds, initialFocusEl: initEl,
      onClose: onClose || ((r) => { if (r !== 'replaced') layoutHud.setScreen(S.S02_TITLE_BENCH); }),
    });
    scheduleScrollCue();
  };
  const syncS11 = (exp) => layoutHud.updateAssayS11Bar({ rank: snap.rank, score: snap.score, isPracticeDaily:snap.isPracticeDaily, summaryExpanded: exp, filterLetter: snap.filterLetter, filterCount: snap.filterCount, newerVersionBlocked: snap.newerVersionBlocked, statelessReadOnly: snap.statelessReadOnly });

  function setGrp(cid, k, val) {
    const e = $(cid); if (!e?.querySelectorAll) return;
    for (const b of e.querySelectorAll('[role="tab"],[role="radio"]')) {
      const on = b.getAttribute(k) === String(val);
      b.setAttribute(b.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-checked', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
    }
  }

  function applyTitleState(st = {}) {
    if (st.newerVersionBlocked !== undefined) od1Blk = Boolean(st.newerVersionBlocked);
    if (st.storageAvailable !== undefined) statRo = st.storageAvailable === false;
    const m = computeTitleModel({ ...st, od1Dismissed: od1Dis });
    atr('app', 'data-visit', m.visitAttr);
    cls('screen-title', 'has-od1-banner', m.showOd1Banner);
    cls('screen-title', 'has-continue-btn', m.showContinueGame);
    hide('od1-title-banner', !m.showOd1Banner); if (m.od1Message) txt('od1-title-text', m.od1Message);
    hide('btn-od1-chip', !m.showOd1Chip);
    hide('btn-continue-game', !m.showContinueGame);
    txt('continue-cta-meta', m.continueMetaText);
    cls('btn-daily-dig', 'is-co-hero', m.dailyCoHero);
    txt('daily-cta-main', m.dailyMainLabel); txt('daily-cta-cue', m.dailyCueText); hide('daily-cta-cue', !m.showDailyCue);
    hide('title-specimen-peek', !m.showSpecimenPeek); txt('title-specimen-peek-text', m.specimenPeekText);
    atr('title-specimen-peek', 'aria-label', `${m.specimenPeekText} — Open Specimen Case`);
    return m;
  }

  let drawerRecs = {};
  function renderRivalTag(id, recs = drawerRecs) {
    const c = formatRivalDrawerCard(id, recs[id] || {}, { ruleset: setup.ruleset, gridSize: setup.gridSize });
    txt('s03-rival-tag', `${c.fieldTagLine1} · ${c.fieldTagLine2}`); txt('s03-rival-boast', `"${c.boast}"`);
    return c;
  }

  function syncDrawer(recs = drawerRecs) {
    const t = setup.mode, cls = setup.ruleset === 'classic';
    setGrp('s03-mode-tabs', 'data-mode-tab', t);
    hide('s03-rival-section', t !== 'rival'); hide('s03-daily-section', t !== 'daily'); hide('s03-relaxed-section', t !== 'relaxed');
    hide('s03-grid-section', t === 'daily'); hide('s03-dur-section', t === 'relaxed' || t === 'daily');
    setGrp('s03-grid-section', 'data-grid', setup.gridSize); setGrp('s03-dur-section', 'data-dur', setup.durationSec);
    atr('btn-s03-classic', 'aria-checked', cls ? 'true' : 'false');
    txt('s03-contested-rule', cls ? 'Words you both find cancel to 0 pts — hunt unique long words!' : 'Words you both find cancel to 0 pts — hunt unique 5+ letter veins!');
    txt('opt-grid-5', cls ? '5×5 Clear Quartz (4+ letters)' : '5×5 Big Vein (4+ letters)');
    txt('s03-relaxed-note', cls ? 'Untimed study tray with 3 Glints. Finish & Assay whenever you’ve claimed at least 1 word.' : 'Untimed study tray with 3 Vein Glints. Finish & Assay whenever you’ve claimed at least 1 word.');
    setGrp('s03-orient-group', 'data-orient-val', setup.cubeOrientation);
    txt('s03-orient-hint', formatCubeOrientationHint(setup.cubeOrientation, { mode: t, rivalId: setup.rivalId }));
    txt('btn-s03-launch-label', t === 'rival' ? `Challenge ${formatRivalShortName(setup.rivalId)} · Open Sluice` : 'Shake & Open Sluice');
    if (t === 'rival') renderRivalTag(setup.rivalId, recs);
    scheduleScrollCue();
  }

  function setCubeOrientationSetting(val, activeCtx = null) {
    setup.cubeOrientation = CUBE_ORIENTATION.modes.includes(val) ? val : CUBE_ORIENTATION.defaultMode;
    setGrp('s03-orient-group', 'data-orient-val', setup.cubeOrientation);
    txt('s03-orient-hint', formatCubeOrientationHint(setup.cubeOrientation, { mode: setup.mode, rivalId: setup.rivalId }));
    setGrp('pause-orient-group', 'data-orient-val', setup.cubeOrientation);
    if (activeCtx) txt('pause-orient-hint', formatCubeOrientationHint(setup.cubeOrientation, activeCtx));
    return setup.cubeOrientation;
  }

  function setGraphicsQualityStatus(info = {}) {
    const setting = GRAPHICS_QUALITY.modes.includes(info.setting) ? info.setting : GRAPHICS_QUALITY.defaultMode;
    setGrp('set-quality-group', 'data-quality-val', setting);
    setGrp('pause-quality-group', 'data-quality-val', setting);
    const label = formatGraphicsQualityStatus(info);
    txt('set-quality-status', label);
    txt('pause-quality-status', label);
    return label;
  }

  function openModeDrawer(p = {}) {
    setup.mode = p.defaultTab || 'rival'; setup.rivalId = p.rivalId || setup.rivalId || 'boone';
    if (p.gridSize === 4 || p.gridSize === 5) setup.gridSize = p.gridSize;
    if (p.durationSec) setup.durationSec = p.durationSec;
    if (p.ruleset === 'classic' || p.ruleset === 'quartz') setup.ruleset = p.ruleset;
    if (CUBE_ORIENTATION.modes.includes(p.cubeOrientation)) setup.cubeOrientation = p.cubeOrientation;
    const recs = drawerRecs = p.rivalRecords || {}, ls = $('s03-rival-list');
    if (ls && doc?.createElement) {
      if (ls.replaceChildren) ls.replaceChildren(); else ls.textContent = '';
      for (const id of RIVAL_IDS) {
        const c = formatRivalDrawerCard(id, recs[id] || {}, { ruleset: setup.ruleset, gridSize: setup.gridSize }), on = setup.rivalId === id;
        const b = mk('button', 'rival-card'); b.type = 'button'; b.id = `rival-opt-${id}`;
        b.setAttribute('role', 'radio'); b.setAttribute('data-rival-id', id);
        b.setAttribute('aria-checked', on ? 'true' : 'false'); b.setAttribute('tabindex', on ? '0' : '-1');
        const mark = mk('span', 'choice-mark'); mark.setAttribute('aria-hidden', 'true');
        const av = mk('span', 'rival-pip__avatar'); av.setAttribute('aria-hidden', 'true');
        const rImg = mk('img', 'rival-pip__img'); rImg.setAttribute('alt', ''); rImg.setAttribute('width', '256'); rImg.setAttribute('height', '256'); rImg.setAttribute('decoding', 'async'); rImg.setAttribute('data-art-rival', id); rImg.setAttribute('hidden', '');
        av.appendChild(rImg); av.appendChild(mk('span', 'rival-pip__mono', c.monogram));
        const inf = mk('span', 'rival-card__info'); inf.appendChild(mk('span', 'rival-card__name', c.name)); inf.appendChild(mk('span', 'rival-card__meta', c.metaLine));
        b.appendChild(mark); b.appendChild(av); b.appendChild(inf);
        b.addEventListener('click', () => { setup.rivalId = id; setGrp('s03-rival-list', 'data-rival-id', id); syncDrawer(recs); cb.onRivalPreview?.(id); });
        ls.appendChild(b);
      }
    }
    syncDrawer(recs);
    openSheet(S.S03_MODE_RIVAL_DRAWER, 'sheet-modes', p.returnFocusEl, p.returnFocusId || 'btn-more-modes', $(`mtab-${setup.mode}`));
    cb.onModeDrawerRivalsReady?.(ls);
    return { ...setup };
  }

  function syncS06() {
    const m = formatS06PreStartModel(s06);
    txt('s06-mode-tag', m.modeTag); txt('s06-date-stamp', m.dateStamp); hide('s06-date-stamp', !m.dateStamp);
    const info = m.resumeInfo || m.dailyNotice;
    txt('s06-resume-info', info); hide('s06-resume-info', !info);
    const strip = $('s06-icon-strip');
    if (strip) {
      if (typeof strip.appendChild === 'function' && doc?.createElement) {
        if (strip.replaceChildren) strip.replaceChildren(); else strip.textContent = '';
        for (const chip of m.iconStripChips) {
          const sp = mk(
            'span',
            chip.tone === 'vein' ? 'veil-chip veil-chip--vein' : chip.tone === 'classic' ? 'veil-chip veil-chip--classic' : 'veil-chip',
            chip.text,
          );
          sp.setAttribute('role', 'listitem');
          strip.appendChild(sp);
        }
      } else {
        strip.textContent = m.iconStripText;
      }
    }
    hide('s06-icon-strip', !m.showVisit1Strip);
    txt('btn-s06-latch-label', m.latchLabel); hide('s06-classic-row', !m.showClassicToggle);
    const b = $('btn-s06-classic'); if (b) { b.setAttribute('aria-checked', m.classicChecked ? 'true' : 'false'); b.disabled = m.classicToggleLocked; }
    return m;
  }

  function openPreStartVeil(p = {}) {
    cancelAllCeremonies();
    s06 = { mode: p.mode || 'daily', gridSize: p.gridSize === 5 ? 5 : 4, ruleset: p.ruleset === 'classic' ? 'classic' : 'quartz', dateStr: p.dateStr || '', dailyInProgress: p.dailyInProgress || null, roundsCompleted: p.roundsCompleted || 0, rivalName: p.rivalName || '', isPracticeDaily: Boolean(p.isPracticeDaily) };
    focus.closeLayer('replaced'); layoutHud.setScreen(S.S06_PRE_START_VEILED);
    const m = syncS06(); safeFocus($('btn-s06-latch')); return m;
  }

  function toggleS06Classic() {
    if (s06.mode === 'daily' && s06.dailyInProgress) return s06.ruleset;
    s06.ruleset = s06.ruleset === 'classic' ? 'quartz' : 'classic';
    syncS06(); cb.onS06ClassicChange?.(s06.ruleset); return s06.ruleset;
  }

  function updatePauseSaveStatus(p = {}) {
    const mode = p.mode || 'solo';
    const isOfficialDaily = mode === 'daily' && !p.isPracticeDaily;
    const nw = Boolean(p.newerVersionBlocked);
    const av = p.storageAvailable !== false;
    const unsaved = Boolean(p.unsaved);
    const tabOnly = Boolean(p.tabOnly);
    let statusMsg = '';
    if (isOfficialDaily) {
      if (nw) {
        statusMsg = 'Read-only session — newer save left untouched. Changes cannot be saved.';
        txt('btn-pause-daily-save-label', 'Leave Unsaved (Read-Only)');
      } else if (!av || unsaved) {
        statusMsg = 'Daily checkpoint not saved — retry Save & Exit or stay paused.';
        txt('btn-pause-daily-save-label', 'Retry Save & Exit');
      } else {
        txt('btn-pause-daily-save-label', `Save & Exit to Title (Resume Today — ${formatClockMMSS(p.remainingMs ?? 0)} left)`);
      }
    } else if (mode !== 'daily') {
      const setSaveLbl = (lbl) => {
        if ($('btn-pause-save-exit-label')) txt('btn-pause-save-exit-label', lbl);
        else {
          const surf = $('btn-pause-save-exit')?.querySelector?.('.btn__surface');
          if (surf) surf.textContent = lbl;
        }
      };
      if (nw) {
        statusMsg = 'Read-only session — newer save left untouched. Changes cannot be saved.';
        setSaveLbl('Leave Unsaved (Read-Only)');
      } else if (tabOnly && av) {
        statusMsg = 'This tab only — your earlier saved tray is still safe on Title.';
        setSaveLbl('Replace Saved Tray & Exit');
      } else if (!av || unsaved) {
        statusMsg = 'Unsaved changes — browser storage unavailable. Retry Save & Exit or keep playing.';
        setSaveLbl('Retry Save & Exit');
      } else {
        setSaveLbl('Save & Exit to Title');
      }
    }
    hide('pause-save-status', !statusMsg);
    txt('pause-save-status-text', statusMsg);
    scheduleScrollCue();
    return statusMsg;
  }

  function openPauseVeil(p = {}) {
    focus.dismissInlineConfirm('owner_changed');
    const mode = p.mode || 'solo';
    const isOfficialDaily = mode === 'daily' && !p.isPracticeDaily;
    const isPracticeDaily = mode === 'daily' && Boolean(p.isPracticeDaily);
    const isRelaxed = mode === 'relaxed';
    layoutHud.setScreen(S.S08_PAUSED_VEILED);
    hide('btn-pause-daily-save', !isOfficialDaily); hide('btn-pause-daily-finish', !isOfficialDaily);
    hide('btn-pause-save-exit', mode === 'daily');
    hide('btn-pause-restart', isOfficialDaily); hide('btn-pause-quit', isOfficialDaily);
    hide('pause-inline-confirm', true); pendP = null;
    const wcBtn = $('btn-pause-wordcheck');
    if (wcBtn) {
      wcBtn.disabled = !isRelaxed;
      txt('btn-pause-wordcheck-label', isRelaxed ? 'Check a Word' : 'Check a Word (Locked in Timed Dig)');
    }
    if (!isOfficialDaily) {
      const lbl = isPracticeDaily ? 'Restart Practice' : 'Restart Tray';
      if ($('btn-pause-restart-label')) txt('btn-pause-restart-label', lbl);
      else {
        const surf = $('btn-pause-restart')?.querySelector?.('.btn__surface');
        if (surf) surf.textContent = lbl;
      }
    }
    const minL = p.gridSize === 5 ? 4 : 3;
    txt('prule-trace', `Trace ${minL}+ connected letters in all 8 directions (Qu counts as 2 letters).`);
    txt('prule-score', p.ruleset === 'classic'
      ? 'Pure Classic (1× clear quartz): no Vein multipliers — longer words score sharply more.'
      : 'Glowing Quartz Veins double a word (◇ 2x); bridging both triples it (◇—◇ 3x).');
    updatePauseSaveStatus(p);
    safeFocus($('btn-pause-resume-rail'));
  }

  function requestPauseAction(act, ctx = {}) {
    if (!ctx.prompt && !requiresPauseConfirm({ mode: ctx.mode, action: act, claimedWords: ctx.claimedWords, elapsedMs: ctx.elapsedMs })) {
      cb.onPauseAction?.(act); return { confirmed: true, prompted: false };
    }
    const isPracticeDaily = Boolean(ctx.isPracticeDaily);
    pendP = { action: act, runId: ctx.runId ?? null, validate: typeof ctx.validate === 'function' ? ctx.validate : null };
    txt('pause-confirm-text', ctx.prompt || (act === 'daily_finish_early'
      ? (isPracticeDaily ? 'Finish this Practice Daily tray early and assay your words?' : 'Finish today’s official Daily Dig early and lock in your current words?')
      : act === 'restart'
        ? (isPracticeDaily ? `Restart ${ctx.dailyDate ? `${ctx.dailyDate} ` : ''}Practice Daily tray and clear your current words?` : 'Restart with a fresh tray and clear your current words?')
        : (isPracticeDaily ? 'Exit to Title and end this Practice Daily run?' : 'Exit to Title and abandon this tray?')));
    hide('pause-inline-confirm', false);
    const returnFocusId = ctx.returnFocusId || (act === 'daily_save_exit' ? 'btn-pause-daily-save'
      : act === 'daily_finish_early' ? 'btn-pause-daily-finish'
      : act === 'restart' ? 'btn-pause-restart'
      : act === 'quit' ? 'btn-pause-quit'
      : 'btn-pause-save-exit');
    const pauseBg = [
      $('btn-pause-resume-rail'),
      $('pause-rail')?.querySelector?.('[role="tablist"]'),
      $('ppanel-controls')?.querySelector?.('.pause-actions'),
      $('ppanel-options'),
      $('ppanel-rules'),
      $('hud-top'),
      $('hud-trace-row'),
      $('tray-stage'),
      $('hud-deck'),
    ].filter(Boolean);
    focus.openInlineConfirm({
      id: 'pause-confirm',
      containerEl: $('pause-inline-confirm'),
      backgroundEls: pauseBg,
      ownerScreen: S.S08_PAUSED_VEILED,
      ownerTabId: 'ptab-controls',
      ownerRunId: ctx.runId ?? null,
      returnFocusEl: $(returnFocusId),
      returnFocusId,
      initialFocusEl: $('btn-pause-confirm-no'),
      onDismiss: () => { hide('pause-inline-confirm', true); pendP = null; scheduleScrollCue(); },
    });
    scheduleScrollCue();
    return { confirmed: false, prompted: true };
  }

  function openExpiryTransition(p = {}) {
    layoutHud.setScreen(S.S09_EXPIRY_AUTO_COMMIT);
    const hb = p.autoBankedPoints > 0;
    txt('expiry-autobank', hb ? `+${p.autoBankedPoints} Auto-Banked` : ''); hide('expiry-autobank', !hb);
    ceremony.setExpiryTime(clk.now()); focus.armExpiryGuard(p.heldKeys || [], $('assay-heading'));
  }

  function openAssay(p = {}) {
    const l = layoutHud.getLayout();
    const res = resolveInitialAssayScreen({
      vpClass: l.vpClass, dvh: l.dvh, mode: p.mode || 'solo',
      unlockedSpecimenCount: Array.isArray(p.unlockedSpecimens) ? p.unlockedSpecimens.length : (Number(p.unlockedSpecimenCount) || 0),
      hasBuriedSpecimen: Boolean(p.buriedSpecimen), missedCount: p.missedCount || 0,
    });
    snap = {
      mode: p.mode || 'solo', rank: p.rank || null, score: Math.max(0, Math.floor(Number(p.score) || 0)),
      forensicsTab: p.forensicsTab || 'finds', selectedWord: p.selectedWord || null, scrollTop: 0,
      buriedWord: p.buriedSpecimen?.word ? String(p.buriedSpecimen.word).toUpperCase() : null,
      rotation: p.rotation || 0, filterLetter: null, filterCount: 0, isPracticeDaily: !!p.isPracticeDaily,
      dailyDate: p.dailyDate || null,
      newerVersionBlocked: Boolean(p.newerVersionBlocked), statelessReadOnly: Boolean(p.statelessReadOnly),
    };
    txt('assay-total-score', String(snap.score)); txt('assay-rank-crest', p.rank ? p.rank.label : 'Prospector');
    if (p.modeBadge) txt('assay-mode-badge', p.modeBadge);
    txt('btn-s10-inspect-label', res.inspectCtaLabel);
    txt('btn-assay-replay-label', p.mode === 'rival' ? 'Rematch' : p.mode === 'daily' ? (p.dailyDate ? `Practice ${p.dailyDate} Tray` : 'Practice Today’s Tray') : 'Tumble Again');
    hide('btn-copy-daily', p.mode !== 'daily');
    hide('ftab-veins', p.ruleset === 'classic');
    $('assay-rank-fill')?.style?.setProperty?.('--rank-ratio', Math.max(0, Math.min(1, Number(p.rankRatio) || 0)).toFixed(4));
    if (p.rankMetaText) txt('assay-rank-meta', p.rankMetaText);
    const ha = p.autoBankedPoints > 0, ro = snap.newerVersionBlocked || snap.statelessReadOnly;
    txt('assay-autobank-note', ha ? `+${p.autoBankedPoints} Auto-Banked at 0:00.0` : ''); hide('assay-autobank-note', !ha);
    txt('assay-best-note', !ro && p.bestNote ? p.bestNote : ''); hide('assay-best-note', ro || !p.bestNote);
    const nm = p.nearMiss && p.nearMiss.pointsToNext > 0 && p.nearMiss.nextRankLabel ? p.nearMiss : null;
    if (nm) {
      const rem = nm.remainingAfter !== undefined ? nm.remainingAfter : Math.max(0, nm.pointsToNext - (nm.wordPoints || 0));
      const suf = nm.sufficient !== undefined ? Boolean(nm.sufficient) : (Boolean(nm.word) && (nm.wordPoints || 0) >= nm.pointsToNext);
      const grossTag = nm.isRivalMode ? ' (gross)' : '';
      const rivNote = nm.isRivalWord ? ', rival found' : '';
      const isNearMiss = nm.pointsToNext <= Math.max(15, Math.round(snap.score * 0.25));
      const gapLead = isNearMiss
        ? `Just ${nm.pointsToNext} pts to ${nm.nextRankLabel}${grossTag}`
        : `${nm.pointsToNext} pts to ${nm.nextRankLabel}${grossTag}`;
      txt('assay-nearmiss-text', nm.word
        ? (suf
          ? `${gapLead} — ${nm.word} (+${nm.wordPoints}${rivNote}) reaches it`
          : `${gapLead} — e.g. ${nm.word} (+${nm.wordPoints}${rivNote} leaves ${rem} more)`)
        : `${gapLead} — inspect Near-Miss words`);
      const nmIco = $('assay-nearmiss-ico') || $('btn-assay-nearmiss')?.querySelector?.('use');
      if (nmIco) {
        const cls = p.ruleset === 'classic';
        nmIco.setAttribute('href', !cls && nm.isBridge ? '#ico-bridge' : !cls && nm.veinHits === 1 ? '#ico-vein' : nm.isSpecimen ? '#ico-specimen' : '#ico-crystal-seal');
      }
      atr('btn-assay-nearmiss', 'data-word', nm.word || '');
      hide('btn-assay-nearmiss', false);
    } else {
      atr('btn-assay-nearmiss', 'data-word', '');
      hide('btn-assay-nearmiss', true);
    }

    layoutHud.setScreen(res.initialScreen); syncS11(res.summaryExpanded);
    ceremony.startShowdown(p.rivalSettlement || null, { expiryAtMs: p.expiryAtMs ?? clk.now() });
    ceremony.startSpecimenReveal(p.unlockedSpecimens || [], p.buriedSpecimen || null);
    scheduleScrollCue();
    safeFocus(res.summaryExpanded ? $('assay-heading') : $('ftab-' + snap.forensicsTab));
    return res;
  }

  function toggleAssayView(target = null, opts = {}) {
    const cur = layoutHud.getScreen(), ls = $('assay-word-list');
    if (cur === S.S11_ASSAY_BEAT3_FORENSICS && ls) snap.scrollTop = ls.scrollTop || 0;
    const nxt = target || (cur === S.S10_ASSAY_BEAT1_2_SUMMARY ? S.S11_ASSAY_BEAT3_FORENSICS : S.S10_ASSAY_BEAT1_2_SUMMARY);
    if (nxt === S.S11_ASSAY_BEAT3_FORENSICS) ceremony.finishPresentation();
    layoutHud.setScreen(nxt); syncS11(nxt === S.S10_ASSAY_BEAT1_2_SUMMARY);
    if (nxt === S.S11_ASSAY_BEAT3_FORENSICS && ls) ls.scrollTop = snap.scrollTop || 0;
    if (nxt === S.S10_ASSAY_BEAT1_2_SUMMARY) scheduleScrollCue();
    const out = { screen: nxt, snapshot: { ...snap } };
    cb.onAssayViewToggle?.(nxt, out.snapshot);
    if (nxt !== cur && !opts.preserveFocus) safeFocus(nxt === S.S11_ASSAY_BEAT3_FORENSICS ? $('ftab-' + snap.forensicsTab) : $('assay-heading'));
    return out;
  }

  function openSpecimenCase(p = {}) {
    const prev = layoutHud.getScreen();
    const fromA = prev === S.S10_ASSAY_BEAT1_2_SUMMARY || prev === S.S11_ASSAY_BEAT3_FORENSICS;
    const fromWC = prev === S.S13_WORD_CHECK;
    const ls = $('assay-word-list'), sm = $('assay-summary');
    if (fromA) ceremony.finishPresentation();
    const rot = Number.isInteger(p.rotation) ? p.rotation : snap.rotation;
    spRet = fromA
      ? { returnScreen: prev, forensicsTab: snap.forensicsTab, selectedWord: snap.selectedWord, assayShowAll: Boolean(snap.assayShowAll), scrollTop: ls ? ls.scrollTop || 0 : snap.scrollTop, summaryScrollTop: sm ? sm.scrollTop || 0 : 0, rotation: rot }
      : fromWC
        ? { returnScreen: S.S13_WORD_CHECK, wcRet: wcRet ? { ...wcRet } : { returnScreen: S.S02_TITLE_BENCH }, returnFocusId: p.returnFocusId || 'btn-wc-spec-note' }
        : { returnScreen: S.S02_TITLE_BENCH };
    txt('btn-s04-back-label', fromWC ? 'Back to Word Check' : fromA ? 'Back to Assay' : 'Back');
    atr('btn-s04-back', 'aria-label', fromWC ? 'Back to Word Check — Close Specimen Case' : fromA ? 'Back to Assay — Close Specimen Case' : 'Back — Close Specimen Case');
    const activeId = doc?.activeElement?.id || null;
    const retId = p.returnFocusId || (fromWC ? 'btn-wc-spec-note' : fromA ? (activeId || 'btn-assay-open-case') : 'btn-nav-specimens');
    const fallbacks = fromWC
      ? ['btn-wc-spec-note', 'wc-input', 'btn-s13-close']
      : fromA
        ? ['btn-assay-open-case', snap.selectedWord ? `assay-row-${snap.selectedWord}` : null, `ftab-${snap.forensicsTab}`, 'assay-heading'].filter(Boolean)
        : null;
    const initEl = (p.initialFocusId && $(p.initialFocusId)) || p.initialFocusEl || $('btn-s04-back');
    openSheet(S.S04_SPECIMEN_CASE, 'sheet-specimens', fromWC ? null : p.returnFocusEl, retId, initEl, (r) => {
      if (r === 'replaced') return;
      const s = spRet; spRet = null;
      if (s?.returnScreen === S.S13_WORD_CHECK) {
        openWordCheck({ restoreRet: s.wcRet, initialFocusId: s.returnFocusId || 'btn-wc-spec-note' });
        return;
      }
      if (s?.returnScreen) {
        layoutHud.setScreen(s.returnScreen);
        if (fromA) {
          if (Number.isInteger(s.rotation)) snap.rotation = s.rotation;
          cb.onRestoreAssaySnapshot?.(s);
        }
        if (s.returnScreen === S.S11_ASSAY_BEAT3_FORENSICS && ls) ls.scrollTop = s.scrollTop || 0;
        if (s.returnScreen === S.S10_ASSAY_BEAT1_2_SUMMARY && sm) sm.scrollTop = s.summaryScrollTop || 0;
      }
    }, fallbacks);
    if (initEl && initEl !== $('btn-s04-back')) initEl.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    return spRet;
  }

  const setSTab = (t) => {
    const k = t === 'howto' ? 'howto' : 'settings';
    focus.retireInlineConfirm({ tabId: `rtab-${k}` });
    setGrp('s05-tabs', 'data-stab', k); hide('rpanel-howto', k !== 'howto'); hide('rpanel-settings', k !== 'settings');
    scheduleScrollCue();
  };
  function openSettings(p = {}) {
    const fromPlay = layoutHud.getScreen() === S.S07_ACTIVE_PLAY;
    const tab = p.tab === 'howto' ? 'howto' : 'settings'; setSTab(tab);
    const ro = p.newerVersionBlocked !== undefined ? Boolean(p.newerVersionBlocked) : od1Blk;
    hide('s05-od1-badge', !ro);
    const rb = $('btn-reset-save'); if (rb) rb.disabled = ro || (p.statelessReadOnly !== undefined ? Boolean(p.statelessReadOnly) : statRo); hide('reset-inline-confirm', true);
    openSheet(S.S05_RULES_AND_SETTINGS, 'sheet-settings', p.returnFocusEl, p.returnFocusId || (fromPlay ? 'btn-pause' : 'btn-nav-settings'),
      $(tab === 'howto' ? 'rtab-howto' : 'rtab-settings'), fromPlay ? r => {
        if (r !== 'replaced') layoutHud.setScreen(S.S07_ACTIVE_PLAY);
      } : undefined);
  }

  function openAbout(p = {}) {
    txt('about-art-credit', AI_ART_CREDIT_LINE);
    if (gId !== null) { clk.clearTimeout(gId); gId = null; }
    cls('btn-nk07-seal', 'is-gleam', false);
    $('btn-nk07-seal')?.removeAttribute?.('data-acknowledged');
    hide('nk07-seal-status', true);
    openSheet(S.S12_ABOUT_PROVENANCE, 'sheet-about', p.returnFocusEl, p.returnFocusId || 'btn-nav-about', $('btn-s12-close'));
  }

  function openWordCheck(p = {}) {
    const prev = layoutHud.getScreen();
    const ls = $('assay-word-list'), sm = $('assay-summary');
    let fromAssay = prev === S.S10_ASSAY_BEAT1_2_SUMMARY || prev === S.S11_ASSAY_BEAT3_FORENSICS;
    if (p.restoreRet) {
      wcRet = { ...p.restoreRet };
      fromAssay = wcRet.returnScreen === S.S10_ASSAY_BEAT1_2_SUMMARY || wcRet.returnScreen === S.S11_ASSAY_BEAT3_FORENSICS;
    } else {
      const fromPause = prev === S.S08_PAUSED_VEILED;
      const fromPlay = prev === S.S07_ACTIVE_PLAY;
      const rot = Number.isInteger(p.rotation) ? p.rotation : snap.rotation;
      const activeId = doc?.activeElement?.id || null;
      const retId = p.returnFocusId || (fromAssay ? (activeId || 'btn-assay-wordcheck') : fromPause ? 'btn-pause-wordcheck' : fromPlay ? (activeId || 'btn-pause') : 'btn-nav-wordcheck');
      wcRet = fromAssay
        ? { returnScreen: prev, returnFocusId: retId, forensicsTab: snap.forensicsTab, selectedWord: snap.selectedWord, assayShowAll: Boolean(snap.assayShowAll), scrollTop: ls ? ls.scrollTop || 0 : snap.scrollTop, summaryScrollTop: sm ? sm.scrollTop || 0 : 0, rotation: rot }
        : fromPause
          ? { returnScreen: S.S08_PAUSED_VEILED, returnFocusId: retId }
          : fromPlay
            ? { returnScreen: S.S07_ACTIVE_PLAY, returnFocusId: retId }
            : { returnScreen: S.S02_TITLE_BENCH, returnFocusId: retId };
      if (fromAssay) ceremony.finishPresentation();
    }
    const retId = wcRet.returnFocusId || (fromAssay ? 'btn-assay-wordcheck' : 'btn-nav-wordcheck');
    const fallbacks = fromAssay
      ? ['btn-assay-wordcheck', 'btn-assay-wordcheck-mini', snap.selectedWord ? `assay-row-${snap.selectedWord}` : null, `ftab-${snap.forensicsTab}`].filter(Boolean)
      : null;
    const initEl = (p.initialFocusId && $(p.initialFocusId)) || p.initialFocusEl || $('wc-input') || $('btn-s13-close');
    openSheet(S.S13_WORD_CHECK, 'sheet-wordcheck', p.restoreRet ? null : p.returnFocusEl, retId, initEl, (r) => {
      if (r === 'replaced') return;
      const s = wcRet; wcRet = null;
      if (s?.returnScreen) {
        layoutHud.setScreen(s.returnScreen);
        if (s.returnScreen === S.S10_ASSAY_BEAT1_2_SUMMARY || s.returnScreen === S.S11_ASSAY_BEAT3_FORENSICS) {
          if (Number.isInteger(s.rotation)) snap.rotation = s.rotation;
          cb.onRestoreAssaySnapshot?.(s);
        }
        if (s.returnScreen === S.S11_ASSAY_BEAT3_FORENSICS && ls) ls.scrollTop = s.scrollTop || 0;
        if (s.returnScreen === S.S10_ASSAY_BEAT1_2_SUMMARY && sm) sm.scrollTop = s.summaryScrollTop || 0;
      }
    }, fallbacks);
    return wcRet;
  }

  function triggerNk07SealGleam() {
    atr('btn-nk07-seal', 'data-acknowledged', 'true');
    txt('nk07-seal-status', '✦ Clear quartz seal rung · Act 128 (1967)');
    hide('nk07-seal-status', false);
    if (gId !== null) { clk.clearTimeout(gId); gId = null; }
    if (isRed()) {
      cls('btn-nk07-seal', 'is-gleam', false);
    } else {
      cls('btn-nk07-seal', 'is-gleam', true);
      gId = clk.setTimeout(() => { gId = null; cls('btn-nk07-seal', 'is-gleam', false); }, 180);
    }
    cb.onNk07Seal?.();
  }

  function settleMotionForReduction() {
    ceremony.finishPresentation();
    layoutHud.settleMotionForReduction();
    if (gId !== null) {
      clk.clearTimeout(gId); gId = null;
      cls('btn-nk07-seal', 'is-gleam', false);
    }
  }

  function cancelAllCeremonies() {
    if (gId !== null) { clk.clearTimeout(gId); gId = null; }
    cls('btn-nk07-seal', 'is-gleam', false);
    layoutHud.clearHudTimers();
    return ceremony.cancelAllCeremonies();
  }

  function applyPreferences(p = {}) {
    if (p.motion === 'auto' || p.motion === 'reduced' || p.motion === 'full') moPref = p.motion;
    const eff = resolveEffectiveMotion(moPref, win);
    layoutHud.applyRootPreferences({ ...p, motion: moPref, effectiveMotion: eff });
    if (eff === 'reduced') settleMotionForReduction();
    return eff;
  }

  function bindDomControls() {
    if (!doc) return;
    const on = (e, t, fn) => { if (!e?.addEventListener) return; e.addEventListener(t, fn); unbinds.push(() => e.removeEventListener(t, fn)); };
    const onId = (id, fn) => on($(id), 'click', fn);

    // The focus manager preserves scroll position. Reveal keyboard focus inside scrollable sheets and the pause rail.
    for (const id of ['sheet-modes', 'sheet-settings', 'sheet-specimens', 'sheet-about', 'sheet-wordcheck', 'pause-rail']) {
      on($(id), 'focusin', ({ target }) => {
        if (target?.matches?.(':focus-visible') && target.closest?.('.sheet__body, #pause-rail')) {
          target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }
      });
    }
    on($('assay-summary'), 'scroll', () => layoutHud.syncAssaySummaryScrollCue());
    on($('sheet-modes-body') || $('sheet-modes')?.querySelector?.('.sheet__body'), 'scroll', () => layoutHud.syncAllOverflowScrollCues());
    on($('sheet-settings-body') || $('sheet-settings')?.querySelector?.('.sheet__body'), 'scroll', () => layoutHud.syncAllOverflowScrollCues());
    on($('pause-rail'), 'scroll', () => layoutHud.syncAllOverflowScrollCues());
    for (const id of ['s03-mode-tabs', 's03-rival-list', 's03-grid-section', 's03-dur-section', 's03-orient-group', 'assay-tabs', 's04-tray-tabs', 's05-tabs', 'set-motion-group', 'set-scale-group', 'set-hand-group', 'set-orient-group', 'pause-orient-group', 'set-quality-group', 'pause-quality-group']) {
      const e = $(id); if (e) unbinds.push(bindRovingGroup(e, { onSelect: (t) => t?.click?.() }));
    }
    const pT = $('pause-rail')?.querySelector?.('[role="tablist"]');
    if (pT) unbinds.push(bindRovingGroup(pT, { onSelect: (t) => t?.click?.() }));

    for (const [id, fn] of [
      ['btn-pause', () => cb.onPauseClick?.()], ['btn-mute', () => cb.onMuteClick?.()],
      ['btn-rotate-ccw', () => cb.onRotateClick?.(-1)], ['btn-rotate-cw', () => cb.onRotateClick?.(1)],
      ['btn-assay-rotate', () => cb.onRotateClick?.(1)], ['btn-glint', () => cb.onGlintClick?.()],
      ['btn-assay-toggle', () => { cb.onUiClick?.('btn-assay-toggle'); toggleAssayView(); }],
      ['btn-s10-inspect', () => { cb.onUiClick?.('btn-s10-inspect'); if (cb.onInspectClick) cb.onInspectClick({ buriedWord: snap.buriedWord }); else { if (snap.buriedWord) { snap.forensicsTab = 'finds'; snap.selectedWord = snap.buriedWord; } toggleAssayView(S.S11_ASSAY_BEAT3_FORENSICS); } }],
      ['btn-beat1-skip', () => { cb.onUiClick?.('btn-beat1-skip'); ceremony.skipBeat1(); }],
      ['btn-assay-replay', () => { if (ceremony.canTriggerReplay().allowed) { cancelAllCeremonies(); cb.onReplayClick?.(); } }],
    ]) { const e = $(id); if (e) unbinds.push(bindTouchDedupButton(e, fn, { clock: clk, document: doc, window: win })); }

    onId('btn-od1-dismiss', () => { cb.onUiClick?.('btn-od1-dismiss'); od1Dis = true; hide('od1-title-banner', true); hide('btn-od1-chip', false); cls('screen-title', 'has-od1-banner', false); });
    onId('btn-od1-chip', () => { cb.onUiClick?.('btn-od1-chip'); od1Dis = false; hide('od1-title-banner', false); hide('btn-od1-chip', true); cls('screen-title', 'has-od1-banner', true); });
    onId('btn-mode-settings', () => { cb.onUiClick?.('btn-mode-settings'); return (cb.onOpenSettingsFromDrawer ? cb.onOpenSettingsFromDrawer({ tab: 'settings', returnFocusId: 'btn-more-modes' }) : openSettings({ tab: 'settings', returnFocusId: 'btn-more-modes', newerVersionBlocked: od1Blk, statelessReadOnly: statRo })); });
    onId('btn-s03-launch', () => { const cfg = { ...setup }; focus.closeLayer('replaced'); cb.onLaunchMode?.(cfg); });
    for (const id of ['btn-s03-close', 'btn-s04-back', 'btn-s05-close', 'btn-s12-close', 'btn-s13-close']) onId(id, () => { cb.onUiClick?.(id); focus.closeLayer('button'); });
    onId('btn-s06-classic', toggleS06Classic); onId('btn-nk07-seal', triggerNk07SealGleam);
    onId('rtab-howto', () => { cb.onUiClick?.('rtab-howto'); setSTab('howto'); }); onId('rtab-settings', () => { cb.onUiClick?.('rtab-settings'); setSTab('settings'); });
    let pendingReset = null;
    onId('btn-reset-save', () => {
      if ($('btn-reset-save')?.disabled) return;
      cb.onUiClick?.('btn-reset-save');
      pendingReset = null;
      hide('reset-inline-confirm', false);
      const resetBg = [
        $('sheet-settings')?.querySelector?.('.sheet__head'),
        $('s05-tabs'),
        $('btn-reset-save'),
        ...Array.from($('rpanel-settings')?.children || []).filter((ch) => !ch.classList?.contains?.('reset-zone')),
      ].filter(Boolean);
      focus.openInlineConfirm({
        id: 'reset-confirm',
        containerEl: $('reset-inline-confirm'),
        backgroundEls: resetBg,
        ownerScreen: S.S05_RULES_AND_SETTINGS,
        ownerTabId: 'rtab-settings',
        returnFocusEl: $('btn-reset-save'),
        returnFocusId: 'btn-reset-save',
        initialFocusEl: $('btn-reset-confirm-no'),
        onDismiss: () => {
          pendingReset = null;
          hide('reset-inline-confirm', true);
          scheduleScrollCue();
        },
      });
      scheduleScrollCue();
    });
    onId('btn-reset-confirm-yes', async () => {
      const rc = $('reset-inline-confirm');
      if (pendingReset || (rc && (!focus.isInlineConfirmActive('reset-confirm') || rc.hasAttribute('hidden')))) return;
      cb.onUiClick?.('btn-reset-confirm-yes');
      // Waiting for the writer is cancellable. Recheck this prompt under
      // the lock, then close it only after the live settings have changed.
      const request = pendingReset = {};
      const current = () => pendingReset === request && !$('sheet-settings')?.hasAttribute('hidden');
      try {
        const write = cb.onResetSave?.(current);
        if (write?.then) await write;
        if (current()) {
          focus.dismissInlineConfirm('confirmed');
          $('btn-reset-save')?.focus?.();
        }
      } finally {
        if (pendingReset === request) pendingReset = null;
      }
    });
    onId('btn-reset-confirm-no', () => { cb.onUiClick?.('btn-reset-confirm-no'); focus.dismissInlineConfirm('cancel'); });
    onId('btn-pause-confirm-yes', () => {
      if (!focus.isInlineConfirmActive('pause-confirm') || !pendP) return;
      const pending = pendP;
      if (pending.validate && !pending.validate()) {
        focus.dismissInlineConfirm('owner_changed');
        return;
      }
      cb.onUiClick?.('btn-pause-confirm-yes');
      focus.dismissInlineConfirm('confirmed');
      cb.onPauseAction?.(pending.action);
    });
    onId('btn-pause-confirm-no', () => { cb.onUiClick?.('btn-pause-confirm-no'); focus.dismissInlineConfirm('cancel'); });

    const pPairs = [['ptab-controls', 'ppanel-controls'], ['ptab-options', 'ppanel-options'], ['ptab-rules', 'ppanel-rules']];
    for (const [tid] of pPairs) onId(tid, () => {
      focus.retireInlineConfirm({ tabId: tid });
      cb.onUiClick?.(tid);
      for (const [t2, p2] of pPairs) { const on = t2 === tid; atr(t2, 'aria-selected', on ? 'true' : 'false'); atr(t2, 'tabindex', on ? '0' : '-1'); hide(p2, !on); }
      scheduleScrollCue();
    });

    for (const b of $('s03-mode-tabs')?.querySelectorAll?.('[data-mode-tab]') || []) on(b, 'click', () => { cb.onUiClick?.(b.id || 's03-mode-tab'); setup.mode = b.getAttribute('data-mode-tab'); syncDrawer(); });
    onId('opt-grid-4', () => { cb.onUiClick?.('opt-grid-4'); setup.gridSize = 4; syncDrawer(); }); onId('opt-grid-5', () => { cb.onUiClick?.('opt-grid-5'); setup.gridSize = 5; syncDrawer(); });
    for (const d of [120, 180, 300]) onId(`opt-dur-${d}`, () => { cb.onUiClick?.(`opt-dur-${d}`); setup.durationSec = d; syncDrawer(); });
    onId('btn-s03-classic', () => { cb.onUiClick?.('btn-s03-classic'); setup.ruleset = setup.ruleset === 'classic' ? 'quartz' : 'classic'; syncDrawer(); });
    for (const b of $('s03-orient-group')?.querySelectorAll?.('[data-orient-val]') || []) {
      on(b, 'click', () => {
        const val = b.getAttribute('data-orient-val');
        cb.onUiClick?.(b.id || 's03-orient');
        setCubeOrientationSetting(val);
        cb.onCubeOrientationChange?.(setup.cubeOrientation);
      });
    }

    on(doc, 'keydown', (ev) => {
      if (cb.isHostDialogOpen?.()) return;
      const cur = layoutHud.getScreen();
      if (focus.isInlineConfirmActive() && ev.repeat && (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar')) {
        ev.preventDefault?.();
        ev.stopImmediatePropagation?.();
        cb.onKeyConsumed?.(ev);
        return;
      }
      if ((cur === S.S09_EXPIRY_AUTO_COMMIT || cur === S.S10_ASSAY_BEAT1_2_SUMMARY || cur === S.S11_ASSAY_BEAT3_FORENSICS) && focus.shouldBlockExpiryKey(ev)) {
        ev.preventDefault?.(); ev.stopPropagation?.(); return;
      }
      if (ev.key === 'Tab') focus.handleTabTrap(ev);
      else if (ev.key === 'Escape') {
        if (ev.repeat) {
          ev.preventDefault?.();
          ev.stopImmediatePropagation?.();
          cb.onKeyConsumed?.(ev);
          return;
        }
        if (cur === S.S07_ACTIVE_PLAY && cb.onCheckDeadline?.()) {
          ev.preventDefault?.();
          ev.stopImmediatePropagation?.();
          cb.onKeyConsumed?.(ev);
          return;
        }
        const act = focus.handleEscape({ isActivePlay: cur === S.S07_ACTIVE_PLAY, isPaused: cur === S.S08_PAUSED_VEILED, chainLength: cb.getChainLength ? cb.getChainLength() : 0 });
        if (act !== 'noop') {
          ev.preventDefault?.();
          ev.stopImmediatePropagation?.();
          cb.onKeyConsumed?.(ev);
          if (act === 'close_top_layer' || act === 'dismiss_inline_confirm') cb.onUiClick?.(act);
          cb.onEscapeAction?.(act);
        }
      } else if (cur === S.S10_ASSAY_BEAT1_2_SUMMARY && (ev.key === 'Enter' || ev.key === ' ') && (ceremony.getPhase() === 'beat1a' || ceremony.getPhase() === 'beat1b')) {
        if (ceremony.skipBeat1().skipped) { ev.preventDefault?.(); ev.stopPropagation?.(); }
      }
    });
    on(doc, 'keyup', (ev) => focus.recordKeyUp(ev.key));
  }

  function setScreen(n) {
    focus.retireInlineConfirm({ screen: n });
    return layoutHud.setScreen(n);
  }

  function destroy() { cancelAllCeremonies(); focus.reset(); while (unbinds.length) { try { unbinds.pop()(); } catch {} } }

  return {
    layoutHud, focus, ceremony, getScreen: layoutHud.getScreen, getLayout: layoutHud.getLayout,
    getModeSetup: () => ({ ...setup }), getS06State: () => ({ ...s06 }), getAssaySnapshot: () => ({ ...snap }),
    setAssayForensicsMeta: (m = {}) => { Object.assign(snap, m); },
    applyPreferences, applyViewportLayout: layoutHud.applyViewportLayout, setScreen,
    updateTracePreview: layoutHud.updateTracePreview, updateHudSlots: layoutHud.updateHudSlots,
    pulseDuplicateWordFeedback: layoutHud.pulseDuplicateWordFeedback, clearDuplicateEcho: layoutHud.clearDuplicateEcho, pulseRankPromotion: layoutHud.pulseRankPromotion,
    pulseRivalPip: layoutHud.pulseRivalPip, applyRivalPipPose: layoutHud.applyRivalPipPose,
    clearHudTimers: layoutHud.clearHudTimers, cancelPendingTraceBonus: layoutHud.cancelPendingTraceBonus, settleMotionForReduction, updateAssayS11Bar: layoutHud.updateAssayS11Bar, renderNextDig: layoutHud.renderNextDig,
    applyTitleState, openModeDrawer, setCubeOrientationSetting, setGraphicsQualityStatus, openPreStartVeil, toggleS06Classic, openPauseVeil, updatePauseSaveStatus, requestPauseAction,
    openExpiryTransition, openAssay, toggleAssayView, openSpecimenCase, openSettings, openAbout, openWordCheck,
    triggerNk07SealGleam, cancelAllCeremonies,
    isIdle: () => layoutHud.getActiveDomAnims() === 0 && ceremony.isIdle() && gId === null,
    bindDomControls, destroy,
  };
}

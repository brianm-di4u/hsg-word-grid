// Quartz Scramble (hsg-word-grid) — Main Game Controller & 8-Nook Workbench Orchestrator.
// Authoritative spec: WF-1..WF-6 CONTRACT.md (ERR-01..ERR-10, CD-WF1-01..CD-WF6-08, W2-S5-03).
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let, zero Math.random).

import {
  ASSAY_RANKS, AUDIO, CUBE_ORIENTATION, DAILY_DIG_CONFIG, GRAPHICS_QUALITY, GRID_CONFIGS, INPUT_GUARDS, KINEMATICS, LAYOUT, RELAXED_CONFIG,
  RIVAL_IDS, RIVALS, SCORING, SPECIMEN_CONFIG, getLastLightSec,
  normalizeGraphicsQualityMode, parseGraphicsQualityQuery, resolveGraphicsQualityPlan,
} from './config.js';
import { RoundClockScheduler, gameClock } from './clock.js';
import { createStorageManager, getLocalDateString } from './storage.js';
import { has as dictHas, loadDict, normalizeWord } from './dict.js';
import { deriveSeed, normalizeSeed } from './rng.js';
import {
  buildSpecimenWordMap, computeBoardFingerprints, countVeinHits, createBoardFromFaces, expandedPathLength,
  findBestPathForWord, findWordPaths, generateBoard, generateDailyBoard, getEffectiveCubeAngles,
  isValidCubeOrientations, isValidPath, needsOrientationUnderline, normalizeCubeOrientations,
  normalizeRotation, pathToWord, recoverCubeOrientationsFromSeed, resolveCubeOrientationMode, shouldRequireSpecimen,
} from './board.js';
import {
  computeCCommon, computeRelaxedHarvest, evaluateAssayRank, lookupSpecimenCardId,
  recoverSavedClaims, scoreWord, selectRelaxedGlintTarget, shouldClearRelaxedGlint,
  validateAndScorePath,
} from './scoring.js';
import { getRivalClaimsUpTo, precommitRivalPlan, resolveRivalOutcome, rootStem, settleRivalMatch } from './rivals.js';
import { createParticlePool } from './particles.js';
import { RENDER_MODES, createTrayRig } from './rig.js';
import { createTrayRenderer, getCellRects } from './render.js';
import { createBoard3DRenderer, probe as probeWebGL3D } from './board3d.js';
import { createAriaGridOverlay } from './aria-grid.js';
import { L3_INPUT_STATES, bindTouchDedupButton, createInputController } from './input.js';
import { SCREENS, SHEET_SCREENS, createUiController, formatRivalShortName, resolveEffectiveMotion } from './ui.js';
import { computeSpecimenCounts, createSpecimenCaseController } from './specimen-ui.js';
import { createAudioEngine, resolveActivePlayMusicState } from './audio.js';
import { MESHES_DATA_SCRIPT_SRC, createArtLoader } from './art.js';
import { createDefsController, orderContextualSenses } from './defs.js';
import { updateHourglassSvg } from './hourglass.js';
import { connectScores } from './scores.js';
import { createGameHooks } from './hooks.js';

const S = SCREENS;
const RIVAL_MONO = Object.freeze({ boone: 'CB', holloway: 'NH', vance: 'EV', mercer: 'AM' });
const DEFAULT_FACES_4 = Object.freeze(['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'P', 'R', 'I', 'N', 'G', 'V', 'E', 'I', 'N']);

function getInlinedGlobal(k) {
  try {
    if (k === 'DICT_B64' && typeof DICT_B64 !== 'undefined') return DICT_B64;
    if (k === 'CUBES_DATA' && typeof CUBES_DATA !== 'undefined') return CUBES_DATA;
    if (k === 'SPECIMENS_DATA' && typeof SPECIMENS_DATA !== 'undefined') return SPECIMENS_DATA;
    if (k === 'ART_MANIFEST' && typeof ART_MANIFEST !== 'undefined') return ART_MANIFEST;
  } catch {}
  return null;
}

function buildAssayEntries(r, specMap) {
  const b = r.board;
  if (!b?.solved) return [];
  const claimed = new Map(r.claims.map((c) => [c.word, c]));
  const contested = new Set((r.rivalSettlement?.contestedWords || []).map((c) => c.word));
  const rivMap = new Map((r.rivalSettlement?.rivalClearClaims || []).map((c) => [c.word, c]));
  const out = [];
  for (const e of b.solved.words.values()) {
    const cl = claimed.get(e.word) || null;
    const isCon = contested.has(e.word);
    const rv = rivMap.get(e.word) || null;
    const specId = lookupSpecimenCardId(e.word, specMap);
    const sc = scoreWord({
      word: e.word, veinHits: cl ? cl.veinHits : e.maxVeinHits,
      gridSize: b.gridSize, ruleset: r.ruleset, specimenCardId: specId,
      awardedSpecimenCards: cl ? null : r.awardedSpec,
    });
    const banked = Boolean(specId && r.awardedSpec?.has(specId));
    const unearnedSpecimen = Boolean(specId && !cl && !banked);
    let mask = e.unionMask;
    if (cl?.path?.length) {
      mask = 0;
      for (const idx of cl.path) mask |= 1 << idx;
    }
    out.push({
      word: e.word, length: e.length,
      points: cl ? (isCon ? 0 : cl.totalPoints) : sc.totalPoints,
      grossPoints: cl ? cl.totalPoints : sc.totalPoints,
      rivalPoints: rv ? rv.points : null,
      rivalVeinHits: rv ? rv.veinHits : 0,
      rivalIsBridge: Boolean(rv?.isBridge),
      rivalPath: rv?.path ? [...rv.path] : null,
      veinHits: cl ? cl.veinHits : (r.ruleset === 'classic' ? 0 : e.maxVeinHits),
      veinMultiplier: cl ? cl.veinMultiplier : sc.veinMultiplier,
      isBridge: cl ? cl.isBridge : sc.isBridge,
      isCommon: e.isCommon, scowlTier: e.scowlTier,
      specimenCardId: specId, isSpecimen: Boolean(specId), unearnedSpecimen,
      spentSpecimen: Boolean(specId && !cl && banked),
      specimenBonusAwarded: Boolean(cl?.specimenBonusAwarded),
      status: isCon ? 'contested' : cl ? 'claimed' : rv ? 'rival' : 'missed',
      path: cl?.path ? [...cl.path] : [...e.bestPath],
      unionMask: mask,
    });
  }
  out.sort((a, b2) => b2.grossPoints - a.grossPoints || b2.length - a.length || (a.word < b2.word ? -1 : 1));
  return out;
}

export function filterFindsAssayEntries(entries) {
  const playerGroup = [];
  const rivalOnly = [];
  for (const e of entries || []) {
    if (e.status === 'claimed' || e.status === 'contested' || e.unearnedSpecimen) {
      playerGroup.push(e);
    } else if (e.status === 'rival') {
      rivalOnly.push(e);
    }
  }
  const byGross = (a, b) => (b.grossPoints - a.grossPoints) || (b.length - a.length) || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0);
  const byRival = (a, b) => {
    const ap = a.rivalPoints ?? a.grossPoints;
    const bp = b.rivalPoints ?? b.grossPoints;
    return (bp - ap) || byGross(a, b);
  };
  playerGroup.sort(byGross);
  rivalOnly.sort(byRival);
  return [...playerGroup, ...rivalOnly];
}

function pickCuriosityWord(entries, rankInfo) {
  if (!entries.length) return null;
  const spec = entries.find((e) => e.unearnedSpecimen);
  if (spec) return spec;
  const missed = entries.filter((e) => e.status === 'missed' || e.status === 'rival');
  if (!missed.length) return entries[0];
  if (rankInfo && !rankInfo.isCrown && rankInfo.pointsToNext > 0) {
    const near = missed.filter((e) => e.isCommon && e.grossPoints >= rankInfo.pointsToNext)
      .sort((a, b) => a.grossPoints - b.grossPoints || (a.word < b.word ? -1 : 1));
    if (near.length) return near[0];
  }
  return missed.find((e) => e.isBridge) || missed.find((e) => e.isCommon) || missed[0];
}

function pickGhostPath(board) {
  if (!board?.solved?.words) return null;
  let best = null;
  for (const e of board.solved.words.values()) {
    if (e.scowlTier === 10 && e.length >= 3 && e.length <= 4) {
      if (!best || e.length < best.length || (e.length === best.length && e.word < best.word)) best = e;
    }
  }
  if (!best) {
    for (const e of board.solved.words.values()) {
      if (e.isCommon && e.length >= board.minLen && e.length <= 5) { best = e; break; }
    }
  }
  return best ? [...best.bestPath] : null;
}

export function createGameController(opts = {}) {
  const doc = opts.document !== undefined ? opts.document : (typeof document !== 'undefined' ? document : null);
  const win = opts.window !== undefined ? opts.window : (typeof window !== 'undefined' ? window : null);
  const clk = opts.clock || gameClock;
  const cubesData = opts.cubesData || getInlinedGlobal('CUBES_DATA');
  const specData = opts.specimensData || getInlinedGlobal('SPECIMENS_DATA') || { trays: [], cards: [], stamps: [] };
  const artManifest = opts.artManifest || getInlinedGlobal('ART_MANIFEST') || { files: [] };
  const dictB64 = opts.dictB64 !== undefined ? opts.dictB64 : getInlinedGlobal('DICT_B64');

  const $ = (id) => (doc?.getElementById ? doc.getElementById(id) : null);
  const specMap = buildSpecimenWordMap(specData);
  const cardById = new Map((specData.cards || []).map((c) => [c.id, c]));

  const storage = createStorageManager({
    interactive:true,
    ...(opts.storageBackend !== undefined ? { backend: opts.storageBackend } : {}),
    nowEpoch: () => clk.epochNow(),
    eventTarget: win || null,
  });
  storage.load();

  let dict = opts.dict || null;
  let dictReady = Boolean(dict);
  let dictErr = null;
  let resolveDict = null;
  const dictPromise = dictReady ? Promise.resolve(dict) : new Promise((res) => { resolveDict = res; });

  // OD-W6-01 / W6-S6-04 / W3-S4-04: Both http:// and file:// (via classic-script assets/art-data.js data URIs)
  // deliver untainted table & Cycles PBR images directly to WebGL/2.5D with 1:1 parity, scheduled strictly
  // for visible material consumers.
  let tableArtImg = null;
  let pbrImages = null;
  let rendererPbrOwnerToken = 0;
  const art = createArtLoader({
    document: doc,
    window: win,
    manifest: artManifest,
    Image: opts.Image,
    deferPbr: true,
    onTableArtLoaded: (imgEl) => {
      if (!imgEl) return;
      tableArtImg = imgEl;
      if (dictReady && rendererInitialized) renderer?.setTableArtImage?.(imgEl);
    },
    onPbrTexturesLoaded: (imgs, meta = {}) => {
      if (!imgs) return;
      pbrImages = pbrImages ? { ...pbrImages, ...imgs } : { ...imgs };
      if (meta && meta.generation !== undefined && meta.generation !== null && meta.generation !== rendererPbrOwnerToken) return;
      if (!destroyed && dictReady && rendererInitialized && activeRendererType === 'webgl3d') {
        const b3Gen = activeRenderer?.getPbrGeneration?.() ?? null;
        activeRenderer?.setPbrImages?.(pbrImages, { generation: b3Gen });
      }
    },
  });
  const artOff = art.isArtDisabled();
  const MAX_UNIQUE_BOARD_ATTEMPTS = 24;
  let entropyCounter = 0;
  let fallbackEntropyState = normalizeSeed(Date.now() ^ 0x9e3779b9);

  function drawRandomUint32() {
    entropyCounter = (entropyCounter + 1) >>> 0;
    if (typeof opts.randomUint32 === 'function') {
      return normalizeSeed(opts.randomUint32(entropyCounter));
    }
    const wallMs = Date.now();
    const perfUs =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? Math.round(performance.now() * 1000)
        : Math.round(clk.now() * 1000);
    const cryptoObj = win?.crypto || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      try {
        const buf = new Uint32Array(2);
        cryptoObj.getRandomValues(buf);
        const mix = deriveSeed(buf[1] >>> 0, entropyCounter, wallMs, perfUs);
        return ((buf[0] >>> 0) ^ mix) >>> 0;
      } catch {}
    }
    fallbackEntropyState = deriveSeed(fallbackEntropyState, wallMs, perfUs, entropyCounter, clk.epochNow());
    return fallbackEntropyState;
  }

  let lastMountedPipRivalId = null;
  let queuedStart = null;
  let explicitSeed = opts.initialSeed !== undefined && opts.initialSeed !== null ? normalizeSeed(opts.initialSeed) : null;
  let seedSeq = explicitSeed !== null ? explicitSeed : drawRandomUint32();
  const seenLayoutHashes = new Set();
  const seenLetterSetHashes = new Set();
  const syncSeenBoardsFromStorage = () => {
    const rec = storage.getRecentBoards();
    for (const h of rec.layouts) seenLayoutHashes.add(h);
    for (const h of rec.letterSets) seenLetterSetHashes.add(h);
  };
  syncSeenBoardsFromStorage();
  const isBoardRepeated = (fp) =>
    seenLayoutHashes.has(fp.layoutHash) || seenLetterSetHashes.has(fp.letterSetHash);
  const rememberBoard = (board, { persist = true } = {}) => {
    if (!board || !Array.isArray(board.faces)) return;
    const fp = computeBoardFingerprints(board.faces, board.gridSize);
    seenLayoutHashes.add(fp.layoutHash);
    seenLetterSetHashes.add(fp.letterSetHash);
    if (persist) storage.recordRecentBoard(fp);
  };
  const setExplicitSeed = (n) => {
    if (n === null || n === undefined) {
      explicitSeed = null;
      return null;
    }
    explicitSeed = normalizeSeed(n);
    return explicitSeed;
  };
  let zeroSpecStreak = 0;
  let roundSeq = 0;
  let expiryTimerId = null;
  let expiryAtMs = -Infinity;
  let hgTimerId = null;
  let gFoc = false;
  let supFoc = false;
  let destroyed = false;
  let ariaGrid = null;
  let specimenUi = null;
  let pauseReturnFocus = null;
  const unbinds = [];
  const settledRivalOutcomes = new WeakSet();
  let invalidatedTurnGen = -1;

  const R = {
    run: { id: 0, saved: null, settled: false, assayEntered: false, cancelled: false },
    active: false, mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: SCORING.defaultDurationSec,
    board: null, cCommon: 0, rotation: 0, claims: [], foundSet: new Set(), awardedSpec: new Set(),
    score: 0, rankInfo: null, harvestInfo: null, relaxedPulsed: new Set(),
    glintsLeft: RELAXED_CONFIG.maxGlints, glintCube: -1, glintLen: 0,
    rivalId: 'boone', rivalPlan: null, rivalClaims: 0, rivalSettlement: null,
    dailyDate: null, isPracticeDaily: false, isLastLight: false, midwayFired: false, autoBanked: 0,
    unlockedSpecs: [], buriedSpec: null, nearMiss: null, assayEntries: [], assayTab: 'finds', assayShowAll: false,
    assayWord: null, filterCube: -1, filterLetter: null, filterCount: 0,
    nextDig: null, lastDailySummary: null, primaryInput: 'hybrid',
    prevChainVeinHits: 0, lastEscapementSec: -1, orientationMode: 'random', manualPaused: false,
  };

  const getMotion = () => resolveEffectiveMotion(storage.getState().settings.motion, win);
  const inAssayScreen = (s = ui.getScreen()) => s === S.S10_ASSAY_BEAT1_2_SUMMARY || s === S.S11_ASSAY_BEAT3_FORENSICS;
  const clearGhost = () => {
    scheduler.cancelGhostTrace();
    if (rig.getFrameState().ghostTraceActive) { rig.setGhostTrace(null); renderer.requestRender(); }
  };
  const nextSeed = (ov) => {
    if (ov !== undefined && ov !== null) return normalizeSeed(ov);
    if (explicitSeed !== null) { const s = explicitSeed; explicitSeed = normalizeSeed(explicitSeed + 1); return s; }
    seedSeq = drawRandomUint32();
    return seedSeq;
  };
  const cancelExpTimer = () => { if (expiryTimerId !== null) { clk.clearTimeout(expiryTimerId); expiryTimerId = null; } expiryAtMs = -Infinity; };
  const stopHourglassTicker = () => { if (hgTimerId !== null) { clk.clearTimeout(hgTimerId); hgTimerId = null; } };
  const startHourglassTicker = () => {
    stopHourglassTicker();
    if (destroyed || !R.active || R.mode === 'relaxed' || R.manualPaused || ui.getScreen() !== S.S07_ACTIVE_PLAY || getMotion() === 'reduced') return;
    const tickHg = () => {
      hgTimerId = null;
      if (destroyed || !R.active || R.mode === 'relaxed' || R.manualPaused || ui.getScreen() !== S.S07_ACTIVE_PLAY || getMotion() === 'reduced') return;
      const isDesk = ui.getLayout().vpClass === 'D';
      const svg = $(isDesk ? 'hud-hourglass-desktop' : 'hud-hourglass-compact');
      if (svg) {
        updateHourglassSvg(svg, {
          remainingMs: scheduler.getRemainingMs(),
          totalMs: (R.durationSec || SCORING.defaultDurationSec) * 1000,
          isLastLight: R.isLastLight,
          running: true,
          reducedMotion: false,
          nowMs: clk.now(),
        });
      }
      hgTimerId = clk.setTimeout(tickHg, 160);
    };
    hgTimerId = clk.setTimeout(tickHg, 160);
  };
  const clrFoc = () => { gFoc = false; renderer.setState({ focusedVisualIndex: -1 }); };
  const untVeins = () => {
    if (R.ruleset === 'classic' || !R.board) return [];
    const u = new Set();
    for (const c of R.claims) for (const i of c.path) u.add(i);
    return R.board.veinIndices.filter((v) => !u.has(v));
  };
  const visualCoordsForLogical = (idx) => {
    const n = R.gridSize, r = Math.floor(idx / n), c = idx % n, rot = R.rotation;
    return {
      row: rot === 1 ? c : rot === 2 ? n - 1 - r : rot === 3 ? n - 1 - c : r,
      col: rot === 1 ? n - 1 - r : rot === 2 ? n - 1 - c : rot === 3 ? r : c,
    };
  };
  const currentMusicMeta = () => ({ rivalId: R.mode === 'rival' ? R.rivalId : null, ruleset: R.ruleset });
  const resolveCurrentPlayMusicState = (remMsArg) => {
    const rel = R.mode === 'relaxed';
    const remMs = Number.isFinite(remMsArg) ? remMsArg : (rel ? Infinity : scheduler.getRemainingMs());
    return resolveActivePlayMusicState({
      mode: R.mode,
      durationSec: R.durationSec || SCORING.defaultDurationSec,
      remainingMs: remMs,
      lastLightSec: getLastLightSec(R.durationSec),
      isLastLight: R.isLastLight,
      midwayFired: R.midwayFired,
      rankIndex: Number.isInteger(R.rankInfo?.rankIndex) ? R.rankInfo.rankIndex : -1,
    });
  };
  const openSet = (p = {}) => { ensureRendererReady({ renderInitial: true }); syncSettingsUi(); const st = storage.getStatus(); ui.openSettings({ ...p, newerVersionBlocked: st.newerVersionBlocked, statelessReadOnly: !st.storageAvailable }); };
  const setRotateNudge = (on) => { $('btn-rotate-cw')?.classList?.toggle('is-rotate-nudge', Boolean(on)); };
  const clearAnnouncements = () => { ariaGrid?.getAnnouncer?.().clearAll(); };
  const cancelAll = () => { cancelExpTimer(); stopHourglassTicker(); clearGhost(); setRotateNudge(false); clearAnnouncements(); specimenUi?.resetDailyCopyUi?.(); ui.cancelAllCeremonies(); rig.cancelAllCeremonies(); particles.purgeAll(); audio.cancelAllCeremonies(); hooks?.logAudio('cancel_all_ceremonies', {}); };

  const scheduler = new RoundClockScheduler(clk);
  const enforceDeadline = () => {
    if (!R.active || R.mode === 'relaxed' || ui.getScreen() !== S.S07_ACTIVE_PLAY) return false;
    return scheduler.settleIfDue();
  };
  const particles = createParticlePool({ clock: clk, seed: seedSeq });
  const defs = createDefsController({
    document: doc,
    window: win,
    ...(Number.isFinite(opts.defsSettleTimeoutMs) ? { settleTimeoutMs: opts.defsSettleTimeoutMs } : {}),
  });
  defs.onReady(() => {
    if (destroyed) return;
    if (R.assayWord && (inAssayScreen() || ui.getScreen() === S.S13_WORD_CHECK || ui.getScreen() === S.S04_SPECIMEN_CASE)) {
      renderAssayDefinition(R.assayWord);
    }
    if (ui.getScreen() === S.S13_WORD_CHECK) {
      const curVal = $('wc-input') ? $('wc-input').value : '';
      if (curVal) renderWordCheckResult(defs.checkWord(curVal, { dict, specimenMap: specMap }), false, false);
    }
  });
  const initSt = storage.getState().settings;
  let hooks = null;
  const audio = createAudioEngine({
    clock: clk, window: win, document: doc,
    muted: Boolean(initSt.audio.muted),
    sfxVolume: initSt.audio.sfxVolume,
    musicVolume: initSt.audio.musicVolume,
    ambienceVolume: initSt.audio.ambienceVolume,
    motionProfile: getMotion(),
    seed: seedSeq,
    createAudioContext: opts.createAudioContext,
    onLog: (ev, meta) => hooks?.logAudio(ev, meta),
  });

  const ui = createUiController({
    document: doc, window: win, clock: clk,
    callbacks: {
      getChainLength: () => (input ? input.getState().chain.length : 0),
      onPauseClick: () => (ui.getScreen() === S.S07_ACTIVE_PLAY ? pauseRound('button') : ui.getScreen() === S.S08_PAUSED_VEILED && resumeRound('button')),
      onMuteClick: () => toggleMute(),
      onRotateClick: (d) => rotateBoard(d),
      onGlintClick: () => triggerGlint(),
      onReplayClick: () => replayCurrent(),
      onLaunchMode: (cfg) => {
        if (cfg.mode !== 'daily') return startMode(cfg);
        const res = openDailyFlow({ ruleset: cfg.ruleset });
        if (ui.getScreen() === S.S06_PRE_START_VEILED) audio.playCue('ui_click', { id: 'btn-s03-launch' });
        return res;
      },
      onRivalPreview: (rivalId) => audio.playCue('nk03_rival_preview', { rivalId }),
      onS06ClassicChange: (ruleset) => { audio.playCue('nk06_classic_toggle', { ruleset }); },
      onPauseAction: (act) => handlePauseAction(act),
      onResetSave: current => storage.transaction(() => current() && handleResetSave()),
      onNk07Seal: () => audio.playCue('nk07_crystal_chime', { year: 1967 }),
      onCheckDeadline: () => enforceDeadline(),
      onKeyConsumed: (ev) => input?.consumeKeyEvent?.(ev),
      isHostDialogOpen: () => Boolean(scores?.isOpen?.()),
      onEscapeAction: (a) => (a === 'clear_chain' ? input.clearChain('escape') : a === 'pause' ? pauseRound('escape') : a === 'resume' && resumeRound('escape')),
      onOpenSettingsFromDrawer: (p) => openSet(p),
      onAssayViewToggle: (nxt) => { if (nxt !== S.S10_ASSAY_BEAT1_2_SUMMARY) specimenUi?.resetDailyCopyUi?.(); input.setVeiled(!(nxt === S.S11_ASSAY_BEAT3_FORENSICS || ui.getLayout().vpClass !== 'A')); syncSelectedAssayPath({ instant: false }); syncLayoutAll({ immediate: true }); syncAssayNextDig({ refreshStorage: true }); syncAria(); renderer.requestRender(); },
      onInspectClick: () => { if (R.buriedSpec?.word) openAssayTarget({ word: R.buriedSpec.word, tab: 'finds', focusRow: true }); else ui.toggleAssayView(S.S11_ASSAY_BEAT3_FORENSICS); },
      onRestoreAssaySnapshot: (snap) => restoreAfterCase(snap),
      onBeat1BAudioTick: (ev) => audio.playCue('beat1b_strike_tick', ev),
      onCancelAudio: (fadeMs) => audio.cancelBeat1B(fadeMs),
      onExternalCancel: () => { rig.cancelAllCeremonies(); particles.purgeAll(); },
      onBeat1Settled: (st) => {
        if (!st || destroyed || R.active || (R.rivalSettlement && R.rivalSettlement !== st)) return;
        if (settledRivalOutcomes.has(st)) return;
        settledRivalOutcomes.add(st);
        const { outcome, netMargin, outcomeLabel } = resolveRivalOutcome(st);
        if (!doc.hidden) {
          if (outcome === 'win') audio.playCue('assay_outcome_win', { outcome: 'win', margin: netMargin });
          else if (outcome === 'loss') audio.playCue('assay_outcome_loss', { outcome: 'loss', margin: netMargin });
        }
        if (R.rivalSettlement === st) {
          scores?.finish(R);
          if (!doc.hidden) {
            const lbl = st.outcomeLabel && outcome === st.outcome ? st.outcomeLabel : outcomeLabel;
            ariaGrid.getAnnouncer().announcePolite(`${lbl}. Clear ${st.playerNetScore ?? 0} to ${st.rivalNetScore ?? 0}.`, { immediate: true });
          }
        }
      },
      onSpecimenFlip: (ev) => audio.playCue('specimen_card_flip', ev),
      onOpenSpecimenCard: ({ cardId, trayId, returnFocusId, returnFocusEl }) => {
        audio.playCue('ui_click', { id: returnFocusId || (cardId ? `btn-spec-note-${cardId}` : 'btn-spec-note') });
        specimenUi.render({ trayId, expandCardId: cardId });
        art.prefetchSpecimenVignettes();
        ui.openSpecimenCase({ returnFocusId, returnFocusEl, initialFocusId: cardId ? `spec-toggle-${cardId}` : null, rotation: R.rotation });
      },
      onModeDrawerRivalsReady: (listEl) => art.mountRivalDrawerPortraits(listEl),
      onRivalShowdownMounted: (rid, imgEl) => art.mountRivalImg(imgEl, rid),
      onCubeOrientationChange: (val) => applySettings({ cubeOrientation: val }),
      onOverlayOpen: () => { hideBackNote(); clearAnnouncements(); specimenUi?.resetDailyCopyUi?.(); },
      onUiClick: (id) => {
        if (id === 'btn-beat1-skip') clearAnnouncements();
        audio.playCue('ui_click', { id });
      },
    },
  });

  const scores = connectScores({
    win, $, clock:clk, ownsDailyResult:storage.ownsDailyResult,
    onTitle: () => ui.getScreen() === S.S02_TITLE_BENCH,
    onModes: () => ui.getScreen() === S.S03_MODE_RIVAL_DRAWER,
    onSummary: () => ui.getScreen() === S.S10_ASSAY_BEAT1_2_SUMMARY,
    quiet: (active, contactId) => {
      if (active) { clearAnnouncements(); ui.clearHudTimers(); audio.suspendForHidden('scores', contactId ? { contactId } : {}); }
      else audio.resumeFromVisible('scores');
    },
  });

  // Android turns a swipe in from either side edge into Back. html.android keeps cubes and buttons out of that strip
  // (main.css --edge-guard, ui.js applyViewportLayout) and the Back guard below catches one stray Back during a round.
  const IS_ANDROID = /Android/i.test(win?.navigator?.userAgent || '');
  const BG = { android: IS_ANDROID, armed: false, skip: 0, arms: 0, caught: 0 };
  doc?.documentElement?.classList?.toggle?.('android', IS_ANDROID);

  ui.applyPreferences(initSt);
  ui.applyViewportLayout({ gridSize: 4, uiScale: initSt.uiScale, handedness: initSt.handedness });
  const initLay = ui.getLayout();

  const rig = createTrayRig({
    clock: clk, particles, gridSize: 4, cubeSize: initLay.activeCubePx,
    ruleset: 'quartz', veinIndices: [], startVeiled: true, motionProfile: getMotion(),
    onRivalPipPose: (pose) => ui.applyRivalPipPose(pose),
  });
  rig.setArtFallback(artOff);

  function computeStageDimensions(lay, screen = ui.getScreen()) {
    // Sheets keep the previous workbench mounted. Resizing behind a dictionary
    // or specimen sheet must retain its pause or review geometry.
    if (SHEET_SCREENS.includes(screen)) screen = $('app')?.getAttribute?.('data-screen') || screen;
    const assay = inAssayScreen(screen);
    const coveredPortrait = (screen === S.S06_PRE_START_VEILED || screen === S.S08_PAUSED_VEILED) && (lay.vpClass === 'A' || lay.vpClass === 'C');
    const outerPx = assay ? lay.assayTrayPx : coveredPortrait ? (lay.pauseTrayPx || lay.activeTrayPx) : lay.activeTrayPx;
    if (lay.vpClass !== 'D') {
      const playTray = screen === S.S07_ACTIVE_PLAY || screen === S.S09_EXPIRY_AUTO_COMMIT ||
        (assay && outerPx >= 256 && (screen === S.S11_ASSAY_BEAT3_FORENSICS || lay.vpClass !== 'A'));
      return { width: outerPx, height: outerPx, outerPx, playTray };
    }
    const wrap = $('tray-wrap');
    const measuredW = wrap && Number(wrap.clientWidth) > 120 ? Math.round(wrap.clientWidth) : 0;
    const measuredH = wrap && Number(wrap.clientHeight) > 120 ? Math.round(wrap.clientHeight) : 0;
    const railW = assay
      ? Math.max(344, Math.min(404, Math.round(lay.vw * 0.275)))
      : Math.max(316, Math.min(368, Math.round(lay.vw * 0.25)));
    const fallbackW = Math.max(outerPx, lay.vw - railW);
    const fallbackH = Math.max(outerPx, lay.dvh);
    return {
      width: measuredW || fallbackW,
      height: measuredH || fallbackH,
      outerPx,
    };
  }

  // ── Dual-Renderer Lifecycle: WebGL 3D (board3d.js) + Angled 2.5D Fallback (render.js) ──
  const probeGpu = typeof opts.probeWebGL === 'function' ? opts.probeWebGL : probeWebGL3D;
  const create3D = typeof opts.create3DRenderer === 'function' ? opts.create3DRenderer : createBoard3DRenderer;
  const allow3DInEnv = typeof opts.create3DRenderer === 'function' || (opts.canvas === undefined && typeof opts.createCanvas !== 'function');
  const urlSearch = typeof win?.location?.search === 'string' ? win.location.search : '';
  const initialQueryQuality = parseGraphicsQualityQuery(urlSearch);
  const initialQueryGlOff =
    opts.forceWebGL === 'off' || opts.forceWebGL === '0' || opts.forceWebGL === false ||
    /(?:^|[?&])gl=0(?:&|$)/i.test(urlSearch);
  const initialQueryGlOn =
    opts.forceWebGL === 'on' || opts.forceWebGL === '1' || opts.forceWebGL === '3d' || opts.forceWebGL === true ||
    /(?:^|[?&])gl=(?:1|3d|on)(?:&|$)/i.test(urlSearch);

  const deferRendererInit =
    opts.deferRenderer !== undefined
      ? Boolean(opts.deferRenderer)
      : (!opts.syncBoot && allow3DInEnv && !opts.dict);
  let activeCanvas = opts.canvas !== undefined ? opts.canvas : $('sluice-canvas');
  let activeRenderer = null;
  let rendererInitialized = false;
  let deferredWarmupRaf = null;
  let deferredWarmupIdle = null;
  let deferredWarmupTimer = null;
  let activeRendererType = 'canvas25d';
  let activeQualityTier = '25d';
  let fallbackReason = null;
  let explicitQualitySwitch = false;
  let watchdogDowngraded = false;
  let hardwareProbed = false;
  let hardwareProbeResult = { ok: false, why: 'node-mock', name: '', forced: false };
  let webglProbeResult = { ok: false, why: 'node-mock', name: '', forced: false };
  let lastBoardSpec = {
    faces: [...DEFAULT_FACES_4],
    cubeFaces: [],
    cubeOrientations: new Array(16).fill(0),
    orientationMode: 'random',
    veinIndices: [],
    gridSize: 4,
    ruleset: 'quartz',
    dailyDateStr: '',
    seed: seedSeq,
    rotation: 0,
  };
  let lastViewState = {
    tracePath: [],
    assayPath: [],
    assayPathIsSpecimen: false,
    focusedVisualIndex: -1,
    glintCellIndex: -1,
    hoverLogicalIndex: -1,
    highContrast: initSt.contrast === 'high',
    isAssay: false,
    motionProfile: getMotion(),
  };

  function getResolvedQualityTier() {
    if (activeRendererType === 'webgl3d') {
      const t = activeRenderer?.getQuality?.() || activeQualityTier;
      return t === 'high' ? 'high' : 'ultra';
    }
    return '25d';
  }

  function stampRendererAttr(type, tier = getResolvedQualityTier()) {
    $('app')?.setAttribute?.('data-renderer', type);
    $('tray-wrap')?.setAttribute?.('data-renderer', type);
    $('app')?.setAttribute?.('data-quality', tier);
    $('tray-wrap')?.setAttribute?.('data-quality', tier);
  }

  let coverMaskState = 'open';
  let coverMaskTransitions = 0;
  let webglContextLost = false;

  function isBoardCovered() {
    const scr = ui.getScreen();
    return Boolean(
      rig.isVeiled()
      || scr === S.S06_PRE_START_VEILED
      || scr === S.S08_PAUSED_VEILED
      || doc?.hidden,
    );
  }

  function hasVerifiedRenderedCover() {
    if (!rendererInitialized || !activeRenderer || webglContextLost || doc?.hidden) return false;
    const rs = activeRenderer.getRenderStats?.();
    if (!rs) return false;
    return Boolean(
      rs.renderFrames > 0
      && rs.lastFrameVeiled === true
      && (rs.lastFrameCubeDraws ?? 0) === 0
      && rs.cubesVisible !== true,
    );
  }

  function syncCoverSafetyMask({ forceOpaque = false } = {}) {
    const covered = isBoardCovered();
    let nextState;
    if (!covered) {
      nextState = 'open';
    } else if (forceOpaque || !hasVerifiedRenderedCover()) {
      nextState = 'opaque';
    } else {
      nextState = 'rendered';
    }
    if (nextState !== coverMaskState) {
      coverMaskState = nextState;
      coverMaskTransitions++;
    }
    const maskEl = $('tray-cover-mask');
    if (maskEl) {
      if (nextState === 'opaque') maskEl.removeAttribute('hidden');
      else maskEl.setAttribute('hidden', '');
    }
    $('tray-wrap')?.setAttribute?.('data-cover-mask', nextState);
    $('app')?.setAttribute?.('data-cover-mask', nextState);
    return nextState;
  }

  function ensureHardwareProbe() {
    if (hardwareProbed) return hardwareProbeResult;
    hardwareProbed = true;
    if (!allow3DInEnv) {
      hardwareProbeResult = { ok: false, why: 'mock-canvas', name: '', forced: false };
      webglProbeResult = hardwareProbeResult;
      return hardwareProbeResult;
    }
    hardwareProbeResult = probeGpu(opts.forceWebGL, win);
    webglProbeResult = hardwareProbeResult;
    return hardwareProbeResult;
  }

  function computeQualityPlan(overrideSetting) {
    const setting = normalizeGraphicsQualityMode(
      overrideSetting !== undefined ? overrideSetting : storage.getState().settings.graphicsQuality,
    );
    const lay = ui.getLayout();
    const vpW = Number(win?.innerWidth) || lay.vw || 1280;
    const vpH = Number(win?.innerHeight) || lay.dvh || 800;
    const coarse = Boolean(win?.matchMedia?.('(pointer: coarse)')?.matches);
    return resolveGraphicsQualityPlan({
      setting,
      explicitUserSwitch: explicitQualitySwitch,
      queryQuality: initialQueryQuality,
      queryGlOff: initialQueryGlOff,
      queryGlOn: initialQueryGlOn,
      hasHardwareGpu: Boolean(hardwareProbeResult && hardwareProbeResult.ok),
      watchdogDowngraded,
      viewportWidth: vpW,
      viewportHeight: vpH,
      coarsePointer: coarse,
    });
  }

  function resolveBootPreProbePlan() {
    const setting = normalizeGraphicsQualityMode(storage.getState().settings.graphicsQuality);
    return resolveGraphicsQualityPlan({
      setting,
      explicitUserSwitch: false,
      queryQuality: initialQueryQuality,
      queryGlOff: initialQueryGlOff,
      queryGlOn: initialQueryGlOn,
      hasHardwareGpu: false,
      watchdogDowngraded: false,
    });
  }

  function replaceSluiceCanvas() {
    if (opts.canvas !== undefined) return opts.canvas;
    const oldEl = $('sluice-canvas') || activeCanvas;
    if (!doc?.createElement || !oldEl?.parentNode) return oldEl;
    const fresh = doc.createElement('canvas');
    fresh.id = 'sluice-canvas';
    fresh.className = 'sluice-canvas';
    fresh.setAttribute('aria-hidden', 'true');
    oldEl.parentNode.insertBefore(fresh, oldEl);
    oldEl.parentNode.removeChild(oldEl);
    activeCanvas = fresh;
    return fresh;
  }

  function create25DInstance(canvasEl, stage) {
    return createTrayRenderer({
      canvas: canvasEl,
      createCanvas: opts.createCanvas,
      rig,
      particles,
      clock: clk,
      ...stage,
      gridSize: lastBoardSpec.gridSize,
      dpr: ui.getLayout().dpr,
      rawDpr: win ? (Number(win.devicePixelRatio) || ui.getLayout().dpr) : ui.getLayout().dpr,
      faces: lastBoardSpec.faces,
      cubeFaces: lastBoardSpec.cubeFaces,
      cubeOrientations: lastBoardSpec.cubeOrientations,
      orientationMode: lastBoardSpec.orientationMode,
      veinIndices: lastBoardSpec.veinIndices,
      ruleset: lastBoardSpec.ruleset,
      dailyDateStr: lastBoardSpec.dailyDateStr,
      seed: lastBoardSpec.seed,
      rotation: lastBoardSpec.rotation,
      startVeiled: rig.isVeiled(),
      motionProfile: getMotion(),
      tableArtImage: tableArtImg,
    });
  }

  function create3DInstance(canvasEl, stage, forceFlag, qualityTier = 'ultra') {
    if (!allow3DInEnv) {
      return { ok: false, reason: 'mock-canvas', probeResult: { ok: false, why: 'mock-canvas', name: '', forced: false } };
    }
    return create3D({
      canvas: canvasEl,
      document: doc,
      window: win,
      clock: clk,
      rig,
      particles,
      forceWebGL: forceFlag,
      qualityTier: qualityTier === 'high' ? 'high' : 'ultra',
      preserveDrawingBuffer: true,
      tableArtImage: tableArtImg,
      pbrImages,
      pbrCatalogCount: art.getState().pbrCatalogCount,
      ...stage,
      dpr: ui.getLayout().dpr,
      gridSize: lastBoardSpec.gridSize,
      seed: lastBoardSpec.seed,
      faces: lastBoardSpec.faces,
      cubeFaces: lastBoardSpec.cubeFaces,
      cubeOrientations: lastBoardSpec.cubeOrientations,
      veinIndices: lastBoardSpec.veinIndices,
      orientationMode: lastBoardSpec.orientationMode,
      rotation: lastBoardSpec.rotation,
      ruleset: lastBoardSpec.ruleset,
      dailyDateStr: lastBoardSpec.dailyDateStr,
      startVeiled: rig.isVeiled(),
      motionProfile: getMotion(),
      onSlowFrames: () => {
        watchdogDowngraded = true;
        if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
        downgradeTo25D('slow_frames');
        syncQualityStatusUi();
      },
      onContextLost: () => {
        webglContextLost = true;
        if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
        downgradeTo25D('context_lost');
        syncQualityStatusUi();
      },
      onContextRestored: () => {
        webglContextLost = false;
        syncVisiblePbrConsumers();
        if (isBoardCovered()) activeRenderer?.renderFrame?.();
        syncCoverSafetyMask();
      },
    });
  }

  // W3-S4-04 / W6-S6-11: Schedule Cycles PBR map decoding strictly for currently visible
  // material consumers (0 maps on 2.5D fallback, 10 core maps on compact mobile 3D, up to 18 on wide desktop),
  // ignoring any stale async completion after renderer swap or context invalidation.
  function syncVisiblePbrConsumers() {
    if (destroyed || artOff) return;
    if (!dictReady) return;
    if (!rendererInitialized) {
      if (computeQualityPlan().rendererType === 'canvas25d') {
        art.loadPbrTextures({ consumers: [], silent: true });
      }
      return;
    }
    if (activeRendererType !== 'webgl3d') {
      art.loadPbrTextures({ consumers: [], silent: true });
      return;
    }
    const consumers = activeRenderer?.getVisiblePbrConsumers?.() || ['core'];
    const ownerToken = rendererPbrOwnerToken;
    const b3Gen = activeRenderer?.getPbrGeneration?.() ?? null;
    if (pbrImages) {
      activeRenderer?.setPbrImages?.(pbrImages, { generation: b3Gen });
    }
    art.loadPbrTextures({ consumers, generation: ownerToken, silent: true }).then((res) => {
      if (destroyed || ownerToken !== rendererPbrOwnerToken || activeRendererType !== 'webgl3d') return;
      if (res && res.images) {
        pbrImages = pbrImages ? { ...pbrImages, ...res.images } : { ...res.images };
        activeRenderer?.setPbrImages?.(pbrImages, { generation: b3Gen });
      }
    });
  }

  function invalidateTurnDetents() {
    const cur = typeof rig?.getTurnGen === 'function' ? rig.getTurnGen() : 0;
    if (cur > invalidatedTurnGen) invalidatedTurnGen = cur;
  }

  function reconcileTurnForRendererChange() {
    if (rig.isRotating()) {
      audio.cancelTrayRotate();
      rig.settleRotation({ silent: true });
    }
    if (R.board && rig.getRotation() !== R.rotation) {
      rig.configure({ rotation: R.rotation });
    }
    invalidateTurnDetents();
  }

  function rehydrateSwappedRenderer(wasVeiled) {
    rendererPbrOwnerToken++;
    webglContextLost = false;
    activeRenderer.setBoard({ ...lastBoardSpec, rotation: R.rotation, orientationMode: R.orientationMode });
    activeRenderer.setState({ ...lastViewState, veiled: wasVeiled, orientationMode: R.orientationMode, motionProfile: getMotion() });
    if (wasVeiled) activeRenderer.snapVeilClosed();
    else activeRenderer.openFromPause();
    rig.configure({ cubeSize: activeRenderer.getLayout().cubeSize });
    if (input) {
      input.setLayout(activeRenderer.getLayout());
      input.setGeometryProvider({
        hitTestCell: (x, y) => activeRenderer.hitTestCell(x, y),
        getCellRects: () => activeRenderer.projectCellRects(),
      });
    }
    activeRenderer.renderFrame();
    if (ariaGrid) {
      if (wasVeiled) ariaGrid.stripForVeil();
      else if (R.board) syncAria();
      else ariaGrid.syncLayout(activeRenderer.getLayout(), activeRenderer.projectCellRects());
    }
    syncCoverSafetyMask();
    syncVisiblePbrConsumers();
  }

  function clearDeferredWarmup() {
    if (deferredWarmupRaf !== null && win && typeof win.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(deferredWarmupRaf); } catch {}
      deferredWarmupRaf = null;
    }
    if (deferredWarmupIdle !== null && win && typeof win.cancelIdleCallback === 'function') {
      try { win.cancelIdleCallback(deferredWarmupIdle); } catch {}
      deferredWarmupIdle = null;
    }
    if (deferredWarmupTimer !== null) {
      try { globalThis.clearTimeout(deferredWarmupTimer); } catch {}
      deferredWarmupTimer = null;
    }
  }

  function initActiveRenderer() {
    const stage = computeStageDimensions(ui.getLayout(), ui.getScreen());
    const initSetting = normalizeGraphicsQualityMode(storage.getState().settings.graphicsQuality);
    const effBeforeProbe = initialQueryQuality || (initialQueryGlOff ? '25d' : initSetting);
    if (effBeforeProbe === 'auto') {
      ensureHardwareProbe();
    }
    const plan = computeQualityPlan(initSetting);
    if (plan.rendererType === 'webgl3d' && allow3DInEnv) {
      const b3 = create3DInstance(activeCanvas, stage, plan.forceWebGL, plan.qualityTier);
      if (b3 && b3.ok) {
        activeRenderer = b3;
        activeRendererType = 'webgl3d';
        activeQualityTier = b3.getQuality?.() || plan.qualityTier;
        if (b3.probeResult) {
          webglProbeResult = b3.probeResult;
          if (!b3.probeResult.forced) {
            hardwareProbeResult = b3.probeResult;
            hardwareProbed = true;
          }
        }
        fallbackReason = null;
        stampRendererAttr('webgl3d', activeQualityTier);
        return activeRendererType;
      }
      fallbackReason = b3?.reason || 'webgl-init-failed';
      if (b3?.probeResult) webglProbeResult = b3.probeResult;
      activeCanvas = replaceSluiceCanvas();
    } else {
      fallbackReason = plan.fallbackReason || webglProbeResult.why || 'webgl-unavailable';
    }
    activeRenderer = create25DInstance(activeCanvas, stage);
    activeRendererType = 'canvas25d';
    activeQualityTier = '25d';
    stampRendererAttr('canvas25d', '25d');
    if (fallbackReason === 'meshes-not-loaded' && !hasMeshesData() && canLoadExternalMeshesScript && !meshesDataPromise) {
      ensureMeshesDataLoaded();
    }
    return activeRendererType;
  }

  function ensureRendererReady({ renderInitial = true } = {}) {
    if (destroyed) return activeRendererType;
    if (rendererInitialized && activeRenderer) return activeRendererType;
    if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
    clearDeferredWarmup();
    rendererPbrOwnerToken++;
    webglContextLost = false;
    initActiveRenderer();
    rendererInitialized = true;
    if (activeRenderer) {
      activeRenderer.setState?.({
        ...lastViewState,
        veiled: rig.isVeiled(),
        orientationMode: R.orientationMode,
        motionProfile: getMotion(),
      });
      if (input) {
        input.setLayout(activeRenderer.getLayout());
        input.setGeometryProvider({
          hitTestCell: (x, y) => activeRenderer.hitTestCell(x, y),
          getCellRects: () => activeRenderer.projectCellRects(),
        });
      }
      if (renderInitial) activeRenderer.renderFrame();
      if (ariaGrid) {
        if (rig.isVeiled()) ariaGrid.stripForVeil();
        else if (R.board) syncAria();
        else ariaGrid.syncLayout(activeRenderer.getLayout(), activeRenderer.projectCellRects());
      }
      if (typeof syncQualityStatusUi === 'function') syncQualityStatusUi();
    }
    syncCoverSafetyMask();
    syncVisiblePbrConsumers();
    return activeRendererType;
  }

  const hasMeshesData = () => Boolean(
    (win?.__HSG_MESHES_DATA && typeof win.__HSG_MESHES_DATA === 'object')
    || (typeof globalThis !== 'undefined' && globalThis.__HSG_MESHES_DATA && typeof globalThis.__HSG_MESHES_DATA === 'object')
  );
  const canLoadExternalMeshesScript =
    allow3DInEnv && typeof opts.create3DRenderer !== 'function'
    && Boolean(doc?.head && typeof doc.createElement === 'function');
  let meshesDataSettled = true;
  let meshesDataPromise = null;
  let meshesDataTimer = null;
  let meshesScriptEl = null;
  let pendingWebglSwitchOpts = null;

  function ensureMeshesDataLoaded() {
    if (hasMeshesData()) {
      meshesDataSettled = true;
      return Promise.resolve(true);
    }
    if (!canLoadExternalMeshesScript || destroyed || !doc?.head || typeof doc.createElement !== 'function') {
      meshesDataSettled = true;
      return Promise.resolve(false);
    }
    if (meshesDataPromise) return meshesDataPromise;
    meshesDataSettled = false;
    meshesDataPromise = new Promise((resolve) => {
      let settled = false;
      const clearTimer = () => {
        if (meshesDataTimer !== null) {
          try { globalThis.clearTimeout(meshesDataTimer); } catch {}
          meshesDataTimer = null;
        }
      };
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        clearTimer();
        meshesDataSettled = true;
        resolve(Boolean(ok));
      };
      const tryLateUpgrade = () => {
        if (destroyed || !hasMeshesData()) return;
        if (rendererInitialized && activeRendererType === 'canvas25d' && fallbackReason === 'meshes-not-loaded') {
          const sw = pendingWebglSwitchOpts;
          pendingWebglSwitchOpts = null;
          if (sw) {
            switchRenderer('webgl3d', sw);
            if (typeof syncQualityStatusUi === 'function') syncQualityStatusUi();
          } else {
            const plan = computeQualityPlan();
            if (plan.rendererType === 'webgl3d') {
              applyGraphicsQualityLive({ fromUser: false });
              if (typeof syncQualityStatusUi === 'function') syncQualityStatusUi();
            }
          }
        }
      };
      const onLoad = () => {
        clearTimer();
        const ok = hasMeshesData();
        if (!ok) {
          meshesDataPromise = null;
          meshesScriptEl = null;
        }
        settle(ok);
        tryLateUpgrade();
      };
      const onError = () => {
        clearTimer();
        if (meshesScriptEl && meshesScriptEl.parentNode) {
          try { meshesScriptEl.parentNode.removeChild(meshesScriptEl); } catch {}
        }
        meshesScriptEl = null;
        meshesDataPromise = null;
        settle(false);
      };
      const onTimeout = () => {
        meshesDataTimer = null;
        // Unblock boot/isIdle() into temporary 2.5D fallback while leaving onLoad live for late 3D recovery.
        settle(hasMeshesData());
      };
      if (typeof globalThis.setTimeout === 'function') {
        meshesDataTimer = globalThis.setTimeout(onTimeout, 1500);
      }
      const existing = typeof doc.querySelector === 'function' ? doc.querySelector('script[data-hsg-meshes-data="1"]') : null;
      if (existing) {
        if (hasMeshesData()) { onLoad(); return; }
        if (meshesScriptEl !== existing) {
          meshesScriptEl = existing;
          existing.addEventListener?.('load', onLoad, { once: true });
          existing.addEventListener?.('error', onError, { once: true });
        }
        return;
      }
      const sc = doc.createElement('script');
      sc.defer = true;
      sc.src = MESHES_DATA_SCRIPT_SRC;
      sc.setAttribute?.('data-hsg-meshes-data', '1');
      meshesScriptEl = sc;
      sc.addEventListener?.('load', onLoad, { once: true });
      sc.addEventListener?.('error', onError, { once: true });
      doc.head.appendChild(sc);
    });
    return meshesDataPromise;
  }

  // W6-S6-05: Warm hidden 3D sluice incrementally after S02_TITLE_BENCH first paint & DAWG unpack
  // so cold desktop DOMContentLoaded/load stay snappy (<= 300ms target) while keeping isIdle() faithful.
  function scheduleDeferredRendererWarmup() {
    if (destroyed || rendererInitialized) return;
    clearDeferredWarmup();
    const runSlice2 = () => {
      deferredWarmupIdle = null;
      deferredWarmupTimer = null;
      if (destroyed || rendererInitialized) return;
      const plan = computeQualityPlan();
      if (plan.rendererType === 'webgl3d' && !hasMeshesData() && canLoadExternalMeshesScript && !meshesDataSettled) {
        ensureMeshesDataLoaded().then(() => {
          if (!destroyed && !rendererInitialized) ensureRendererReady({ renderInitial: true });
        });
        return;
      }
      ensureRendererReady({ renderInitial: true });
    };
    const runSlice1 = () => {
      deferredWarmupIdle = null;
      deferredWarmupTimer = null;
      if (destroyed || rendererInitialized) return;
      const initSetting = normalizeGraphicsQualityMode(storage.getState().settings.graphicsQuality);
      const effBeforeProbe = initialQueryQuality || (initialQueryGlOff ? '25d' : initSetting);
      if (effBeforeProbe === 'auto' && !hardwareProbed) {
        ensureHardwareProbe();
      }
      const plan = computeQualityPlan(initSetting);
      if (plan.rendererType === 'webgl3d' && !hasMeshesData() && canLoadExternalMeshesScript) {
        ensureMeshesDataLoaded();
      }
      if (win && typeof win.requestIdleCallback === 'function') {
        deferredWarmupIdle = win.requestIdleCallback(runSlice2, { timeout: 80 });
      } else if (typeof globalThis.setTimeout === 'function') {
        deferredWarmupTimer = globalThis.setTimeout(runSlice2, 0);
      } else {
        runSlice2();
      }
    };
    const afterPaint = () => {
      deferredWarmupRaf = null;
      if (destroyed || rendererInitialized) return;
      if (win && typeof win.requestIdleCallback === 'function') {
        deferredWarmupIdle = win.requestIdleCallback(runSlice1, { timeout: 50 });
      } else if (typeof globalThis.setTimeout === 'function') {
        deferredWarmupTimer = globalThis.setTimeout(runSlice1, 0);
      } else {
        runSlice1();
      }
    };
    if (win && typeof win.requestAnimationFrame === 'function' && !doc?.hidden) {
      deferredWarmupRaf = win.requestAnimationFrame(afterPaint);
    } else if (typeof globalThis.setTimeout === 'function') {
      deferredWarmupTimer = globalThis.setTimeout(afterPaint, 0);
    } else {
      afterPaint();
    }
  }

  function downgradeTo25D(reason = 'fallback') {
    if (destroyed) return false;
    pendingWebglSwitchOpts = null;
    if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
    clearDeferredWarmup();
    reconcileTurnForRendererChange();
    if (rendererInitialized && activeRendererType === 'canvas25d') {
      if (reason) fallbackReason = String(reason);
      activeQualityTier = '25d';
      stampRendererAttr('canvas25d', '25d');
      activeRenderer?.renderFrame?.();
      if (ariaGrid && !rig.isVeiled() && R.board) syncAria();
      syncCoverSafetyMask();
      return false;
    }
    if (activeRenderer?.isTumbling?.()) skipActiveTumble({ silent: true });
    const wasVeiled = rig.isVeiled();
    const prev = activeRenderer;
    fallbackReason = String(reason || 'fallback');
    try { prev?.destroy?.({ fromContextLoss: reason === 'context_lost' }); } catch {}
    const freshCanvas = prev ? replaceSluiceCanvas() : activeCanvas;
    const stage = computeStageDimensions(ui.getLayout(), ui.getScreen());
    activeRenderer = create25DInstance(freshCanvas, stage);
    activeRendererType = 'canvas25d';
    activeQualityTier = '25d';
    rendererInitialized = true;
    stampRendererAttr('canvas25d', '25d');
    rehydrateSwappedRenderer(wasVeiled);
    return true;
  }

  function switchRenderer(target = 'canvas25d', swOpts = {}) {
    if (destroyed) return activeRendererType;
    if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
    clearDeferredWarmup();
    reconcileTurnForRendererChange();
    const want = target === 'webgl3d' ? 'webgl3d' : 'canvas25d';
    const desiredTier =
      swOpts.qualityTier === 'high' || swOpts.qualityTier === 'ultra'
        ? swOpts.qualityTier
        : (computeQualityPlan().qualityTier === 'high' ? 'high' : 'ultra');
    if (rendererInitialized && want === activeRendererType) {
      if (want === 'webgl3d' && activeRenderer?.setQuality) {
        const applied = activeRenderer.setQuality(desiredTier);
        activeQualityTier = applied || desiredTier;
        stampRendererAttr('webgl3d', activeQualityTier);
        if (input) input.setLayout(activeRenderer.getLayout());
        activeRenderer.renderFrame();
        if (ariaGrid) {
          if (rig.isVeiled()) ariaGrid.stripForVeil();
          else if (R.board) syncAria();
          else ariaGrid.syncLayout(activeRenderer.getLayout(), activeRenderer.projectCellRects());
        }
      } else {
        activeRenderer?.renderFrame?.();
        if (ariaGrid && !rig.isVeiled() && R.board) syncAria();
      }
      syncCoverSafetyMask();
      return activeRendererType;
    }
    if (want === 'canvas25d') {
      downgradeTo25D(swOpts.reason || 'manual-switch');
      return activeRendererType;
    }
    if (activeRenderer?.isTumbling?.()) skipActiveTumble({ silent: true });
    const wasVeiled = rig.isVeiled();
    const prev = activeRenderer;
    const freshCanvas = prev ? replaceSluiceCanvas() : activeCanvas;
    const stage = computeStageDimensions(ui.getLayout(), ui.getScreen());
    const forceGl = swOpts.forceWebGL !== undefined ? swOpts.forceWebGL : 'on';
    const b3 = create3DInstance(freshCanvas, stage, forceGl, desiredTier);
    if (!b3 || !b3.ok) {
      activeCanvas = replaceSluiceCanvas();
      activeRenderer = create25DInstance(activeCanvas, stage);
      activeRendererType = 'canvas25d';
      activeQualityTier = '25d';
      rendererInitialized = true;
      fallbackReason = b3?.reason || 'webgl-switch-failed';
      stampRendererAttr('canvas25d', '25d');
      rehydrateSwappedRenderer(wasVeiled);
      if (fallbackReason === 'meshes-not-loaded' && !hasMeshesData() && canLoadExternalMeshesScript) {
        pendingWebglSwitchOpts = { qualityTier: desiredTier, forceWebGL: forceGl };
        ensureMeshesDataLoaded();
      }
      return activeRendererType;
    }
    pendingWebglSwitchOpts = null;
    try { prev?.destroy?.(); } catch {}
    activeRenderer = b3;
    activeRendererType = 'webgl3d';
    activeQualityTier = b3.getQuality?.() || desiredTier;
    rendererInitialized = true;
    if (b3.probeResult) webglProbeResult = b3.probeResult;
    fallbackReason = null;
    stampRendererAttr('webgl3d', activeQualityTier);
    rehydrateSwappedRenderer(wasVeiled);
    return activeRendererType;
  }

  function applyGraphicsQualityLive({ fromUser = false } = {}) {
    if (destroyed) return getResolvedQualityTier();
    if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
    clearDeferredWarmup();
    reconcileTurnForRendererChange();
    const setting = normalizeGraphicsQualityMode(storage.getState().settings.graphicsQuality);
    if (fromUser) {
      explicitQualitySwitch = true;
      if (setting !== '25d') watchdogDowngraded = false;
    }
    let plan = computeQualityPlan(setting);
    if (plan.effectiveMode === 'auto' && !hardwareProbed) {
      ensureHardwareProbe();
      plan = computeQualityPlan(setting);
    }
    if (plan.rendererType === 'canvas25d') {
      pendingWebglSwitchOpts = null;
      if (!rendererInitialized || activeRendererType !== 'canvas25d') {
        downgradeTo25D(plan.fallbackReason || webglProbeResult.why || 'manual-25d');
      } else {
        fallbackReason = plan.fallbackReason || webglProbeResult.why || fallbackReason;
        activeQualityTier = '25d';
        stampRendererAttr('canvas25d', '25d');
        activeRenderer?.renderFrame?.();
        if (ariaGrid && !rig.isVeiled() && R.board) syncAria();
        syncCoverSafetyMask();
      }
    } else if (rendererInitialized && activeRendererType === 'webgl3d') {
      pendingWebglSwitchOpts = null;
      if (activeRenderer?.setQuality) {
        const applied = activeRenderer.setQuality(plan.qualityTier);
        activeQualityTier = applied || plan.qualityTier;
      } else {
        activeQualityTier = plan.qualityTier;
      }
      fallbackReason = null;
      stampRendererAttr('webgl3d', activeQualityTier);
      if (input) input.setLayout(activeRenderer.getLayout());
      activeRenderer.renderFrame();
      if (ariaGrid) {
        if (rig.isVeiled()) ariaGrid.stripForVeil();
        else if (R.board) syncAria();
        else ariaGrid.syncLayout(activeRenderer.getLayout(), activeRenderer.projectCellRects());
      }
      syncCoverSafetyMask();
    } else {
      switchRenderer('webgl3d', { qualityTier: plan.qualityTier, forceWebGL: plan.forceWebGL });
    }
    return getResolvedQualityTier();
  }

  if (!deferRendererInit) {
    initActiveRenderer();
    rendererInitialized = true;
  }
  syncCoverSafetyMask({ forceOpaque: !rendererInitialized });

  function buildRenderStatsSnapshot() {
    const base = activeRenderer?.getRenderStats?.() || {};
    const artSt = art.getState();
    const setting = normalizeGraphicsQualityMode(storage.getState().settings.graphicsQuality);
    const resolvedTier = rendererInitialized ? getResolvedQualityTier() : computeQualityPlan(setting).qualityTier;
    const is3d = rendererInitialized && activeRendererType === 'webgl3d';
    return {
      renderer: activeRendererType,
      rendererInitialized,
      rendererDeferredAtBoot: deferRendererInit,
      coverMaskState,
      coverMaskActive: coverMaskState === 'opaque',
      coverMaskTransitions,
      fallbackReason,
      probeResult: { ...webglProbeResult },
      blenderMeshesLoaded: is3d ? Boolean(base.blenderMeshesLoaded) : false,
      meshPieceCount: is3d ? (Number(base.meshPieceCount) || 0) : 0,
      envMapActive: is3d ? Boolean(base.envMapActive) : false,
      ...base,
      pbrCatalogCount: base.pbrCatalogCount ?? artSt.pbrCatalogCount,
      pbrDecodedCount: artSt.pbrDecodedCount,
      pbrLiveBoundCount: is3d ? (base.pbrLiveBoundCount ?? 0) : 0,
      pbrDeferredCount: artSt.pbrDeferredCount,
      pbrTextureCount: is3d ? (base.pbrTextureCount ?? 0) : 0,
      pbrTexturesLoaded: is3d ? Boolean(base.pbrTexturesLoaded) : false,
      pbrRequestedIds: artSt.pbrRequestedIds,
      pbrDecodedIds: artSt.pbrDecodedIds,
      pbrFailedIds: artSt.pbrFailedIds,
      graphicsQualitySetting: setting,
      resolvedQualityTier: resolvedTier,
      qualityTier: resolvedTier,
      qualityQueryOverride: !explicitQualitySwitch ? initialQueryQuality : null,
    };
  }

  const renderer = {
    getType: () => activeRendererType,
    isInitialized: () => rendererInitialized,
    ensureReady: ensureRendererReady,
    fallbackTo25D: downgradeTo25D,
    switchRenderer,
    setQuality: (tier) => {
      if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
      if (rendererInitialized && activeRendererType === 'webgl3d' && activeRenderer?.setQuality) {
        const applied = activeRenderer.setQuality(tier);
        activeQualityTier = applied || activeQualityTier;
        stampRendererAttr('webgl3d', activeQualityTier);
      }
      return getResolvedQualityTier();
    },
    getQuality: () => getResolvedQualityTier(),
    renderFrame: () => {
      const r = activeRenderer?.renderFrame?.();
      syncCoverSafetyMask();
      return r;
    },
    requestRender: () => activeRenderer?.requestRender?.(),
    step: (dtMs) => activeRenderer?.step?.(dtMs),
    resize: (next = {}) => {
      const tl = activeRenderer?.resize?.(next) || initLay.activeTrayLayout;
      syncCoverSafetyMask();
      return tl;
    },
    setBoard: (next = {}) => {
      lastBoardSpec = { ...lastBoardSpec, ...next };
      return activeRenderer?.setBoard?.(next);
    },
    setState: (next = {}, sOpts = undefined) => {
      lastViewState = { ...lastViewState, ...next };
      if (next.orientationMode === 'aligned' || next.orientationMode === 'random') {
        lastBoardSpec = { ...lastBoardSpec, orientationMode: next.orientationMode };
      }
      return activeRenderer?.setState?.(next, sOpts);
    },
    setTableArtImage: (img) => activeRenderer?.setTableArtImage?.(img),
    setPbrImages: (imgs) => activeRenderer?.setPbrImages?.(imgs),
    startTumble: (tOpts = {}) => {
      const res = activeRenderer?.startTumble?.(tOpts) || { durationMs: 0, landingTimestampsMs: [] };
      syncCoverSafetyMask();
      return res;
    },
    skipTumble: () => Boolean(activeRenderer?.skipTumble?.()),
    isTumbling: () => Boolean(activeRenderer?.isTumbling?.()),
    snapVeilClosed: (sOpts = undefined) => {
      syncCoverSafetyMask({ forceOpaque: true });
      const res = activeRenderer?.snapVeilClosed?.(sOpts);
      if (!sOpts?.deferRender) syncCoverSafetyMask();
      return res;
    },
    openFromPause: (sOpts = undefined) => {
      const res = activeRenderer?.openFromPause?.(sOpts);
      if (!sOpts?.deferRender) syncCoverSafetyMask();
      return res;
    },
    rotate: (dir, rOpts) => activeRenderer?.rotate?.(dir, rOpts),
    projectCellRects: () => (activeRenderer?.projectCellRects ? activeRenderer.projectCellRects() : getCellRects(initLay.activeTrayLayout)),
    getCellRects: () => (activeRenderer?.projectCellRects ? activeRenderer.projectCellRects() : getCellRects(initLay.activeTrayLayout)),
    hitTestCell: (x, y) => activeRenderer?.hitTestCell?.(x, y) || null,
    raycastCell: (cx, cy) => activeRenderer?.raycastCell?.(cx, cy) || null,
    isIdle: () => (rendererInitialized && activeRenderer?.isIdle ? activeRenderer.isIdle() : rendererInitialized),
    getLayout: () => activeRenderer?.getLayout?.() || initLay.activeTrayLayout,
    peekRenderStats: buildRenderStatsSnapshot,
    getRenderStats: () => {
      ensureRendererReady({ renderInitial: true });
      return buildRenderStatsSnapshot();
    },
    destroy: () => {
      rendererPbrOwnerToken++;
      clearDeferredWarmup();
      activeRenderer?.destroy?.();
    },
  };

  ariaGrid = createAriaGridOverlay({
    document: doc, clock: clk, container: $('aria-grid-mount'),
    politeEl: $('sr-live-polite'), assertiveEl: $('sr-live-assertive'),
    previewEl: $('btn-trace-preview'),
    layout: initLay.activeTrayLayout, veiled: true,
  });

  // Bind UI controls BEFORE input so Escape clears active chain before triggering Pause
  ui.bindDomControls();

  // Explicit input boundary: active sheets, inline confirms, and hosted dialogs own keyboard input (W5-P-N03).
  function isBoardInputBlocked() {
    if (scores?.isOpen?.()) return true;
    if (ui.focus.hasActiveLayer() || ui.focus.hasInlineConfirm()) return true;
    const scr = ui.getScreen();
    if (SHEET_SCREENS.includes(scr)) return true;
    return scr !== S.S07_ACTIVE_PLAY && !inAssayScreen(scr);
  }

  const input = createInputController({
    clock: clk, gridElement: ariaGrid.getElement(), keyTarget: doc, ariaGrid, rig,
    hitTestCell: (x, y) => renderer.hitTestCell(x, y),
    getCellRects: () => renderer.projectCellRects(),
    layout: initLay.activeTrayLayout, faces: [...DEFAULT_FACES_4], veinIndices: [],
    ruleset: 'quartz', rotation: 0, minLen: 3, veiled: true, isAssay: false,
    tapOnly: Boolean(initSt.tapOnly), controls: initSt.controls,
    callbacks: {
      isHostDialogOpen: () => Boolean(scores?.isOpen?.()),
      isInputBlocked: () => isBoardInputBlocked(),
      onCheckDeadline: () => enforceDeadline(),
      getDeadlineInfo: () => scheduler.getDeadlineInfo(),
      isTumbling: () => Boolean(renderer.isTumbling && renderer.isTumbling()),
      getTumbleElapsedMs: () => Number(renderer.peekRenderStats?.().tumbleElapsedMs) || 0,
      onSkipTumble: () => skipActiveTumble(),
      onHoverCell: (idx) => {
        const scr = ui.getScreen();
        if (R.active && scr === S.S07_ACTIVE_PLAY && !rig.isVeiled()) {
          renderer.setState({ hoverLogicalIndex: idx });
        } else if (inAssayScreen() && !rig.isVeiled()) {
          renderer.setState({ hoverLogicalIndex: canAssayCubeFilterNow() ? idx : -1 });
          renderer.requestRender();
        }
      },
      onAnyUserInput: (m) => {
        const prev = R.primaryInput;
        if (m?.type === 'pointerdown') { R.primaryInput = m.pointerType === 'touch' ? 'touch' : 'hybrid'; clrFoc(); }
        else if (m?.type === 'keydown') { R.primaryInput = 'keyboard'; supFoc = false; }
        clearGhost();
        if (R.primaryInput !== prev && R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && !input.getState().chain.length) showEmptyPreview();
      },
      onChainChange: (ev) => onChainChange(ev),
      onClaim: (p) => (R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && (p.roundId === undefined || p.roundId === R.run?.id) ? (clearGhost(), commitWord(p.path, p.source || 'tap')) : null),
      onPeel: (ev) => {
        const coords = ev && Number.isInteger(ev.removedLogical) ? visualCoordsForLogical(ev.removedLogical) : {};
        audio.playCue('trace_peel', { step: (ev?.path?.length || 0) + 1, ...coords, gridSize: R.gridSize });
      },
      onClear: (ev) => {
        R.prevChainVeinHits = 0;
        if (ev?.reason === 'escape' || ev?.reason === 'right_click' || ev?.reason === 'head_tap_under_minlen') {
          audio.playCue('trace_clear', { reason: ev.reason });
        }
      },
      onTypeMismatch: (ev) => {
        emitAttemptFeedback({ kind: 'mismatch', letter: ev?.letter, prefix: ev?.prefix, path: ev?.path });
      },
      onPathCycle: (ev) => audio.playCue('trace_path_cycle', { index: ev?.index, total: ev?.total }),
      onCursorMove: ({ vr, vc, vIdx }) => {
        clearGhost();
        const prev = R.primaryInput;
        R.primaryInput = 'keyboard';
        supFoc = false; gFoc = true; renderer.setState({ focusedVisualIndex: vIdx });
        if (prev !== 'keyboard' && R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && !input.getState().chain.length) showEmptyPreview();
        audio.playCue('ui_focus_brush', { row: vr, col: vc, gridSize: R.gridSize });
      },
      onTurnDetent: (orient, roundId, meta) => {
        if (destroyed || rig.isVeiled()) return;
        if (roundId !== undefined && roundId !== R.run?.id) return;
        const liveGen = typeof rig.getTurnGen === 'function' ? rig.getTurnGen() : 0;
        const turnGen = Number.isInteger(meta?.turnGen) ? meta.turnGen : liveGen;
        if (meta?.turnGen !== undefined && (meta.turnGen !== liveGen || meta.turnGen <= invalidatedTurnGen)) return;
        audio.playCue('tray_rotate_detent', {
          rotation: orient,
          phase: 'detent',
          turnGen,
          eventTimeMs: Number.isFinite(meta?.notchTimeMs) ? meta.notchTimeMs : clk.now(),
          overshootMs: Number.isFinite(meta?.overshootMs) ? meta.overshootMs : 0,
        });
      },
      onTurnSettled: () => {
        turnSettledInStep = true;
        // Rig completion occurs inside the frame, before WebGL has updated
        // its projection. Read the final rectangles after the frame returns.
        const run = R.run;
        queueMicrotask(() => {
          if (!destroyed && run === R.run && !run.cancelled && !rig.isRotating() && !rig.isVeiled()) syncAria();
        });
      },
      onRotate: (res) => {
        clearGhost();
        if (R.active && ui.getScreen() === S.S07_ACTIVE_PLAY) { ui.cancelPendingTraceBonus?.(); audio.cancelSpecimenBonus(); }
        const gridOwnsFocus = ariaGrid.getElement()?.contains?.(doc?.activeElement);
        R.rotation = res.nextRotation;
        setRotateNudge(false);
        storage.updateOnboarding({ hasUsedRotate: true });
        if (getMotion() !== 'reduced') {
          audio.playCue('tray_rotate', {
            dir: res.dir,
            rotation: res.nextRotation,
            phase: 'slide',
            turnGen: res.turnGen,
            eventTimeMs: clk.now(),
          });
        }
        if (gFoc) renderer.setState({ focusedVisualIndex: res.focusedVisualIndex });
        else renderer.requestRender();
        if (inAssayScreen()) { syncSelectedAssayPath(); ui.setAssayForensicsMeta({ rotation: R.rotation }); }
        syncAria();
        if (R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && input.getState().chain?.length) syncActiveTracePreview();
        // Relabel first. A turn made with a separate button keeps its own focus.
        if (gridOwnsFocus && !rig.isVeiled()) {
          ariaGrid.setFocusedVisualIndex(res.focusedVisualIndex, { focusDom: true });
        }
        if (R.active && ui.getScreen() === S.S07_ACTIVE_PLAY) {
          if (R.mode === 'daily' && !R.isPracticeDaily) {
            storage.flushDailyCheckpoint({ rotation: R.rotation, remainingMs: scheduler.getRemainingMs() });
          } else {
            saveCurrentActiveRun(false);
          }
        }
      },
      onToggleMute: () => toggleMute(),
      onAssayCubeFilter: (idx) => toggleCubeFilter(idx),
      onEscapeEmpty: () => {},
    },
  });

  let turnSettledInStep = false;

  const unsavedSpecs = new Set();
  function getSessionSpecimenPreviews() {
    if (!R.unlockedSpecs.length) return null;
    const savedSpecs = storage.getState().specimens || {};
    let previews = null;
    for (const u of R.unlockedSpecs) {
      if (!u?.cardId || !u.sessionOnly) continue;
      const perm = savedSpecs[u.cardId];
      if (perm && (Number(perm.count) || 0) > 0) continue;
      const matchedRoots = [];
      for (const c of R.claims) {
        if (c.specimenCardId === u.cardId && c.word && !matchedRoots.includes(c.word)) matchedRoots.push(c.word);
      }
      if (!matchedRoots.length && u.word) matchedRoots.push(u.word);
      if (!previews) previews = Object.create(null);
      previews[u.cardId] = {
        count: Math.max(1, matchedRoots.length),
        roots: matchedRoots,
        seal: 'session_only',
        sessionOnly: true,
      };
    }
    return previews;
  }
  specimenUi = createSpecimenCaseController({
    document: doc, clock: clk, specimensData: specData, getSaveState: () => storage.getState(),
    getSessionOnlyCards: () => unsavedSpecs,
    getSessionPreviews: () => getSessionSpecimenPreviews(),
    onVignetteSlot: (imgEl, trayId, file) => art.mountVignetteImg(imgEl, trayId || file),
    onUiClick: (id) => audio.playCue('ui_click', { id }),
  });
  specimenUi.bindDom();

  function syncQualityStatusUi() {
    const setting = normalizeGraphicsQualityMode(storage.getState().settings.graphicsQuality);
    ui.setGraphicsQualityStatus({
      setting,
      resolvedTier: getResolvedQualityTier(),
      renderer: activeRendererType,
      fallbackReason,
      queryOverride: !explicitQualitySwitch && Boolean(initialQueryQuality || initialQueryGlOff),
    });
  }

  function syncSettingsUi() {
    const st = storage.getState().settings;
    const sfx = Math.round((st.audio.sfxVolume ?? AUDIO.defaultSfxVolume) * 100);
    const mus = Math.round((st.audio.musicVolume ?? AUDIO.defaultMusicVolume) * 100);
    const amb = Math.round((st.audio.ambienceVolume ?? AUDIO.defaultAmbienceVolume) * 100);
    for (const [rId, vId, pct] of [
      ['set-sfx-range', 'set-sfx-val', sfx], ['pause-sfx-range', 'pause-sfx-val', sfx],
      ['set-music-range', 'set-music-val', mus], ['pause-music-range', 'pause-music-val', mus],
      ['set-ambience-range', 'set-ambience-val', amb], ['pause-ambience-range', 'pause-ambience-val', amb],
    ]) {
      const rEl = $(rId), vEl = $(vId);
      if (rEl) { rEl.value = String(pct); rEl.setAttribute('aria-valuetext', `${pct}%`); rEl.style?.setProperty?.('--pct', `${pct}%`); }
      if (vEl) vEl.textContent = `${pct}%`;
    }
    const mb = $('btn-mute');
    if (mb) { mb.setAttribute('aria-pressed', st.audio.muted ? 'true' : 'false'); mb.setAttribute('aria-label', st.audio.muted ? 'Unmute audio' : 'Mute audio'); }
    $('ico-mute-use')?.querySelector?.('use')?.setAttribute('href', st.audio.muted ? '#ico-sound-off' : '#ico-sound-on');
    const orientPref = st.cubeOrientation || CUBE_ORIENTATION.defaultMode;
    ui.setCubeOrientationSetting(orientPref, { mode: R.mode, rivalId: R.rivalId });
    syncQualityStatusUi();
    for (const [gid, attr, val] of [['set-motion-group', 'data-motion-val', st.motion], ['set-scale-group', 'data-scale-val', st.uiScale], ['set-hand-group', 'data-hand-val', st.handedness], ['set-orient-group', 'data-orient-val', orientPref], ['pause-orient-group', 'data-orient-val', orientPref]]) {
      for (const b of $(gid)?.querySelectorAll?.('[role="radio"]') || []) {
        const on = b.getAttribute(attr) === String(val);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('tabindex', on ? '0' : '-1');
      }
    }
    const lowTimeOn = st.audio.lowTimeAlert !== false;
    for (const [id, on] of [
      ['btn-set-mute', Boolean(st.audio.muted)], ['btn-pause-mute', Boolean(st.audio.muted)],
      ['btn-set-lowtime-alert', lowTimeOn], ['btn-pause-lowtime-alert', lowTimeOn],
      ['btn-set-contrast', st.contrast === 'high'], ['btn-pause-contrast', st.contrast === 'high'],
      ['btn-set-taponly', Boolean(st.tapOnly)], ['btn-pause-taponly', Boolean(st.tapOnly)],
    ]) {
      $(id)?.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    const stStatus = storage.getStatus();
    const rb = $('btn-reset-save');
    if (rb) rb.disabled = !stStatus.canResetSave;
    const od1Badge = $('s05-od1-badge');
    if (od1Badge) {
      if (stStatus.newerVersionBlocked) od1Badge.removeAttribute('hidden');
      else od1Badge.setAttribute('hidden', '');
    }
  }

  let appliedOrientPref = storage.getState().settings.cubeOrientation || CUBE_ORIENTATION.defaultMode;

  function resolveActiveOrientationMode(savedMode = null, { mode = R.mode, rivalId = R.rivalId, preferSaved = true } = {}) {
    const orientPref = storage.getState().settings.cubeOrientation || CUBE_ORIENTATION.defaultMode;
    if (orientPref === 'aligned' || orientPref === 'random') return orientPref;
    if (preferSaved && (savedMode === 'aligned' || savedMode === 'random')) return savedMode;
    return resolveCubeOrientationMode(orientPref, { mode, rivalId });
  }

  function syncOrientationMode(nextMode = null, { renderNow = true, syncBoard = false, syncAriaNow = true } = {}) {
    const resolved = nextMode === 'aligned' || nextMode === 'random'
      ? nextMode
      : resolveActiveOrientationMode(R.orientationMode);
    R.orientationMode = resolved;
    appliedOrientPref = storage.getState().settings.cubeOrientation || CUBE_ORIENTATION.defaultMode;
    if (syncBoard && lastBoardSpec) {
      renderer.setBoard({
        ...lastBoardSpec,
        rotation: R.rotation,
        orientationMode: resolved,
        cubeOrientations: R.board?.cubeOrientations || lastBoardSpec.cubeOrientations,
      });
    }
    renderer.setState({ orientationMode: resolved });
    if (renderNow && rendererInitialized) renderer.renderFrame();
    if (syncAriaNow) {
      if (rig.isVeiled()) ariaGrid.stripForVeil();
      else if (R.board) syncAria();
    }
    return resolved;
  }

  function applyMotionProfile(nextMotion = getMotion(), { renderNow = true } = {}) {
    const m = nextMotion === 'reduced' ? 'reduced' : 'full';
    const covered = rig.isVeiled() || ui.getScreen() === S.S06_PRE_START_VEILED || ui.getScreen() === S.S08_PAUSED_VEILED;
    if (m === 'reduced') {
      ui.settleMotionForReduction();
      audio.cancelTrayRotate();
      rig.setMotionProfile('reduced');
      if (R.board && rig.getRotation() !== R.rotation) rig.configure({ rotation: R.rotation });
      if (covered) {
        if (renderer.isTumbling()) {
          audio.cancelTumble(25, { silent: true });
          renderer.snapVeilClosed();
        }
      } else {
        skipActiveTumble({ silent: true });
      }
      if (expiryTimerId !== null && Number.isFinite(expiryAtMs)) {
        const expAt = expiryAtMs;
        const run = R.run;
        const rem = Math.max(0, KINEMATICS.EXPIRY_TRANSITION_REDUCED_MS - (clk.now() - expAt));
        cancelExpTimer();
        if (rem <= 0) {
          if (!destroyed && run === R.run && !run.cancelled) enterAssay(expAt);
        } else {
          expiryAtMs = expAt;
          expiryTimerId = clk.setTimeout(() => {
            expiryTimerId = null; expiryAtMs = -Infinity;
            if (destroyed || run !== R.run || run.cancelled) return;
            enterAssay(expAt);
          }, rem);
        }
      }
      audio.setMotionProfile('reduced');
    } else {
      audio.setMotionProfile('full');
      rig.setMotionProfile('full');
    }
    renderer.setState({ motionProfile: m });
    if (R.active && R.mode !== 'relaxed') {
      if (m === 'reduced') stopHourglassTicker();
      else if (!R.manualPaused && ui.getScreen() === S.S07_ACTIVE_PLAY) startHourglassTicker();
      syncHud();
    }
    if (renderNow && rendererInitialized) {
      renderer.renderFrame();
      if (rig.isVeiled()) ariaGrid.stripForVeil();
      else if (R.board) syncAria();
    }
    return m;
  }

  function applySettings(partial) {
    storage.updateSettings(partial);
    const st = storage.getState().settings;
    ui.applyPreferences(st);
    const nextMotion = applyMotionProfile(getMotion(), { renderNow: false });
    if (partial && partial.audio) {
      const cur = audio.getDebugState();
      const sfx = st.audio.sfxVolume ?? AUDIO.defaultSfxVolume;
      const mus = st.audio.musicVolume ?? AUDIO.defaultMusicVolume;
      const amb = st.audio.ambienceVolume ?? AUDIO.defaultAmbienceVolume;
      const muted = Boolean(st.audio.muted);
      audio.setVolumes({ sfxVolume: sfx, musicVolume: mus, ambienceVolume: amb, immediate: true });
      if (cur.muted !== muted) audio.setMuted(muted);
    }
    input.setTapOnly(Boolean(st.tapOnly));
    if (partial && 'tapOnly' in partial && R.active && !input.getState().chain.length) showEmptyPreview();
    const orientChanged = Boolean(partial && 'cubeOrientation' in partial);
    const nextOrientMode = resolveActiveOrientationMode(R.orientationMode, { preferSaved: !orientChanged });
    syncOrientationMode(nextOrientMode, { renderNow: false, syncAriaNow: false });
    if (partial && partial.graphicsQuality !== undefined) {
      applyGraphicsQualityLive({ fromUser: true });
    }
    renderer.setState({ highContrast: st.contrast === 'high', orientationMode: R.orientationMode, motionProfile: nextMotion });
    if (rendererInitialized) renderer.renderFrame();
    syncLayoutAll({ immediate: true });
    if (partial && 'uiScale' in partial) {
      if (R.active) syncHud({ silent: true });
      const te = $('trace-text');
      if (te && $('trace-pill')?.getAttribute('data-phase') === 'tracing') te.scrollLeft = te.scrollWidth || 0;
    }
    syncSettingsUi();
  }

  function toggleMute(force) {
    const next = typeof force === 'boolean' ? force : !storage.getState().settings.audio.muted;
    storage.updateSettings({ audio: { muted: next } });
    syncSettingsUi();
    audio.setMuted(next);
    ariaGrid.getAnnouncer().announcePolite(next ? 'Audio muted.' : 'Audio unmuted.', { immediate: true });
    return next;
  }

  let titleContId = null, titleDailyId = null;
  function titleResumeIds(today, nowMs) {
    const st = storage.getStatus(), d = storage.getDailyStatus(today);
    const res = storage.getResumableActiveRun(today, nowMs) || storage.getResumableRun(today, nowMs);
    const contId = !res ? 'none'
      : res.kind === 'active_run'
        ? `a:${res.attemptId}:${res.mode}:${res.ruleset}:${res.gridSize}:${res.activeRun?.boardSeed}:${res.lastSavedEpochMs}:${res.wordCount}`
        : `d:${res.dailyDate}:${res.ruleset}:${res.owner || ''}:${res.lastSavedEpochMs}:${res.wordCount}`;
    const ds = d.completed ? 'completed' : (d.inProgress && d.checkpoint ? 'in_progress' : 'unplayed');
    const dailyId = `D:${ds}:${today}:${d.checkpoint?.ruleset || d.officialRuleset || ''}:${d.checkpoint?.owner || ''}:${d.checkpoint?.lastSavedEpochMs || 0}:${st.newerVersionBlocked ? 1 : 0}:${st.storageAvailable ? 1 : 0}`;
    return { res, d, ds, st, contId, dailyId };
  }

  function refreshTitle() {
    const sv = storage.getState(), nowMs = clk.epochNow(), today = getLocalDateString(nowMs);
    const { res: resumableRun, d, ds: dailyStatus, st, contId, dailyId } = titleResumeIds(today, nowMs);
    titleContId = contId; titleDailyId = dailyId;
    const sp = computeSpecimenCounts(sv.specimens, SPECIMEN_CONFIG.totalCards, null, unsavedSpecs);
    let dailyRemainingMs = DAILY_DIG_CONFIG.durationSec * 1000;
    if (dailyStatus === 'in_progress' && d.checkpoint) {
      const dr = storage.resolveDailyCheckpointOnLoad(today, nowMs);
      dailyRemainingMs = dr.checkpoint ? dr.checkpoint.remainingMs : d.checkpoint.remainingMs;
    }
    return ui.applyTitleState({
      roundsCompleted: sv.onboarding.roundsCompleted, dailyStatus, dailyRemainingMs,
      specimenCollected: sp.collected, specimenTotal: sp.total,
      newerVersionBlocked: st.newerVersionBlocked, storageAvailable: st.storageAvailable,
      resumableRun,
    });
  }

  function syncAssayBar() {
    const st = storage.getStatus();
    ui.updateAssayS11Bar({
      rank: R.rankInfo?.currentRank || { label: 'Prospector', shortLabel: 'Prospector' }, score: R.score,
      summaryExpanded: ui.getScreen() === S.S10_ASSAY_BEAT1_2_SUMMARY, isPracticeDaily: R.isPracticeDaily,
      filterLetter: R.filterLetter, filterCount: R.filterCount,
      newerVersionBlocked: st.newerVersionBlocked, statelessReadOnly: !st.storageAvailable,
    });
  }

  function syncLayoutAll(opt = {}) {
    const st = storage.getState().settings;
    const lay = ui.applyViewportLayout({ gridSize: R.gridSize, uiScale: st.uiScale, handedness: st.handedness });
    if (!rendererInitialized) {
      input.setLayout(lay.activeTrayLayout);
      if (rig.isVeiled()) ariaGrid.stripForVeil();
      else ariaGrid.syncLayout(lay.activeTrayLayout, getCellRects(lay.activeTrayLayout));
      syncCoverSafetyMask();
      if (inAssayScreen()) syncAssayBar();
      return lay;
    }
    if (activeRendererType === 'webgl3d') {
      const plan = computeQualityPlan(st.graphicsQuality);
      if (plan.effectiveMode === 'auto' && plan.rendererType === 'webgl3d' && plan.qualityTier !== activeQualityTier) {
        if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
        renderer.setQuality(plan.qualityTier);
        syncQualityStatusUi();
      }
    }
    const assay = inAssayScreen();
    if (assay) input.setVeiled(ui.getScreen() === S.S10_ASSAY_BEAT1_2_SUMMARY && lay.vpClass === 'A');
    const stage = computeStageDimensions(lay, ui.getScreen());
    const rawDpr = win ? (Number(win.devicePixelRatio) || lay.dpr) : lay.dpr;
    const tl = renderer.resize({
      ...stage,
      gridSize: R.gridSize,
      dpr: lay.dpr,
      rawDpr,
      immediate: Boolean(opt.immediate),
    });
    if (activeRendererType === 'webgl3d') syncVisiblePbrConsumers();
    input.setLayout(tl);
    if (rig.isVeiled()) ariaGrid.stripForVeil();
    else if (R.board) syncAria();
    else ariaGrid.syncLayout(tl, renderer.projectCellRects());
    syncCoverSafetyMask();
    if (assay) { syncAssayBar(); syncAssayFilterCue(); }
    return lay;
  }

  function syncAria() {
    if (!R.board) return;
    if (rig.isVeiled()) { ariaGrid.stripForVeil(); return; }
    const assay = inAssayScreen();
    const showAssayRoute = assay && R.assayPath.length > 0;
    const sel = showAssayRoute && R.assayWord ? R.assayEntries.find((e) => e.word === R.assayWord) : null;
    const selPath = sel ? R.assayPath : [];
    const ins = assay ? null : input.getState();
    ariaGrid.syncState({
      layout: renderer.getLayout(), cellRects: renderer.projectCellRects(),
      faces: R.board.faces, veinIndices: R.board.veinIndices,
      ruleset: R.ruleset, rotation: R.rotation,
      focusedVisualIndex: !assay && Number.isInteger(ins?.focusedVisualIndex) ? ins.focusedVisualIndex : undefined,
      tracePath: assay ? [] : (ins?.chain || []),
      traceWord: assay ? null : (ins?.word || null),
      traceFsmState: assay ? null : (ins?.fsmState || null),
      matchedPathCount: assay ? 1 : (ins?.pathCount || 1),
      matchedPathIndex: assay ? 0 : (ins?.pathIndex || 0),
      expandedLength: assay ? 0 : (ins?.expandedLength || 0),
      assayPath: selPath,
      assayWord: sel?.word || null,
      assayStatus: sel?.status || null,
      glintCellIndex: R.mode === 'relaxed' ? R.glintCube : -1,
      isAssay: assay,
    });
  }

  function syncHud(hudOpts = {}) {
    const rel = R.mode === 'relaxed';
    const silent = Boolean(hudOpts.silent);
    let pulse = false;
    let completedNow = false;
    if (rel && R.harvestInfo) {
      for (const m of R.harvestInfo.finishPulseMilestonesReached) {
        if (!R.relaxedPulsed.has(m)) {
          R.relaxedPulsed.add(m);
          if (!silent) pulse = true;
        }
      }
      if (R.harvestInfo.isComplete && R.harvestInfo.totalCommonCount > 0 && R.claims.length > 0 && !R.relaxedPulsed.has(1)) {
        R.relaxedPulsed.add(1);
        if (!silent) { pulse = true; completedNow = true; }
      }
      if (pulse) audio.playCue('relaxed_milestone', { harvestPct: R.harvestInfo.pct, isComplete: completedNow });
    }
    ui.updateHudSlots({
      mode: R.mode, ruleset: R.ruleset,
      remainingMs: rel ? Infinity : (Number.isFinite(hudOpts.remainingMs) ? hudOpts.remainingMs : scheduler.getRemainingMs()),
      totalDurationMs: rel ? 180000 : (R.durationSec || SCORING.defaultDurationSec) * 1000,
      hourglassRunning: R.active && !rel && !R.manualPaused && ui.getScreen() === S.S07_ACTIVE_PLAY,
      reducedMotion: getMotion() === 'reduced',
      nowMs: clk.now(),
      isLastLight: R.isLastLight, wordCount: R.claims.length, score: R.score, specimenCount: R.awardedSpec.size,
      rankInfo: R.rankInfo ? {
        isCrown: R.rankInfo.isCrown, rank: R.rankInfo.currentRank, nextRank: R.rankInfo.nextRank,
        pointsToNext: R.rankInfo.pointsToNext, ratio: R.cCommon > 0 ? R.score / R.cCommon : 0,
      } : null,
      rankProgressRatio: R.rankInfo ? R.rankInfo.segmentProgress : 0,
      harvestPct: R.harvestInfo ? R.harvestInfo.pct : 0, relaxedMilestonePulse: pulse,
      rivalClaims: R.rivalClaims, glintsRemaining: R.glintsLeft, allCommonFound: Boolean(R.harvestInfo?.isComplete),
    });
    if (R.mode === 'rival') {
      if ($('rival-pip-monogram')) $('rival-pip-monogram').textContent = RIVAL_MONO[R.rivalId] || 'CB';
      if (lastMountedPipRivalId !== R.rivalId) {
        lastMountedPipRivalId = R.rivalId;
        art.mountRivalImg($('rival-pip-img'), R.rivalId);
      }
    } else {
      lastMountedPipRivalId = null;
    }
  }

  function renderLedger() {
    ui.clearDuplicateEcho();
    const list = $('desktop-ledger-list'), cnt = $('desktop-ledger-count');
    if (cnt) cnt.textContent = String(R.claims.length);
    if (!list || !doc?.createElement) return;
    if (list.replaceChildren) list.replaceChildren(); else list.textContent = '';
    for (let i = R.claims.length - 1; i >= 0; i--) {
      const c = R.claims[i], li = doc.createElement('li');
      li.className = 'ledger-row'; li.setAttribute('data-word', c.word);
      const a = doc.createElement('span'), b = doc.createElement('span');
      a.textContent = c.specimenBonusAwarded ? `✦ ${c.word}` : c.word; b.textContent = `+${c.totalPoints}`;
      li.appendChild(a); li.appendChild(b); list.appendChild(li);
    }
  }

  function showEmptyPreview() {
    if (R.active && R.board && input.getState().chain?.length) { syncActiveTracePreview(); return; }
    const sv = storage.getState(), ob = sv.onboarding;
    ui.updateTracePreview({
      phase: 'empty', gridSize: R.gridSize, ruleset: R.ruleset, primaryInput: R.primaryInput, tapOnly: Boolean(sv.settings.tapOnly),
      showRivalRuleCue: R.mode === 'rival' && !ob.rivalRuleSeen && R.claims.length === 0,
      showRound1Cue: !ob.round1CueDismissed && R.claims.length === 0,
      glintActive: R.mode === 'relaxed' && R.glintCube >= 0, glintWordLen: R.glintLen,
    });
  }

  function syncActiveTracePreview(opt = {}) {
    const ins = input.getState();
    const p = ins.chain || [];
    if (!p.length || !R.board) { showEmptyPreview(); return; }
    const vh = R.ruleset === 'classic' ? 0 : countVeinHits(p, R.board.veinIndices);
    ui.updateTracePreview({
      phase: 'tracing',
      word: ins.word || pathToWord(R.board.faces, p),
      expandedLength: ins.expandedLength || expandedPathLength(R.board.faces, p),
      gridSize: R.gridSize,
      ruleset: R.ruleset,
      veinHits: vh,
      path: p,
      faces: R.board.faces,
      rotation: R.rotation,
      isKeyboardTyping: ins.fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE,
      isTapChain: ins.fsmState === L3_INPUT_STATES.TAP_CHAIN_ACTIVE || ins.fsmState === L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE,
      isDragChain: ins.fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE,
      matchedPathCount: ins.pathCount || 1,
      matchedPathIndex: ins.pathIndex || 0,
      mismatchLetter: opt.mismatchLetter || null,
    });
  }

  function onChainChange(ev) {
    if (!R.active || ui.getScreen() !== S.S07_ACTIVE_PLAY) return;
    if (ev.action === 'drag_start') clrFoc();
    const p = ev.path || [];
    if (p.length) { clearGhost(); hideBackNote(); audio.cancelSpecimenBonus(); }
    const nextRenderState = { tracePath: p };
    if (
      ev.focusTransferredToGrid &&
      !rig.isVeiled() &&
      !isBoardInputBlocked() &&
      Number.isInteger(ev.focusedVisualIndex) &&
      ev.focusedVisualIndex >= 0
    ) {
      supFoc = false;
      gFoc = true;
      nextRenderState.focusedVisualIndex = ev.focusedVisualIndex;
    }
    renderer.setState(nextRenderState);
    syncAria();
    if (!p.length) {
      R.prevChainVeinHits = 0;
      if (ev.action !== 'post_claim' && ev.action !== 'round_expire') showEmptyPreview();
      return;
    }
    const vh = R.ruleset === 'classic' ? 0 : countVeinHits(p, R.board.veinIndices);
    ui.updateTracePreview({
      phase: 'tracing', word: ev.word, expandedLength: ev.expandedLength, gridSize: R.gridSize, ruleset: R.ruleset,
      veinHits: vh, path: p, faces: R.board.faces, rotation: R.rotation,
      isKeyboardTyping: ev.fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE,
      isTapChain: ev.fsmState === L3_INPUT_STATES.TAP_CHAIN_ACTIVE || ev.fsmState === L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE,
      isDragChain: ev.fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE,
      matchedPathCount: ev.pathCount || 1,
      matchedPathIndex: ev.pathIndex || 0,
    });
    if (ev.action === 'start' || ev.action === 'append' || ev.action === 'type' || ev.action === 'drag_start' || ev.action === 'reanchor') {
      const tip = p[p.length - 1];
      const coords = visualCoordsForLogical(tip);
      const isQu = R.board.faces[tip] === 'Qu';
      const onV = R.ruleset !== 'classic' && R.board.veinIndices.includes(tip);
      if (R.prevChainVeinHits < 2 && vh >= 2) {
        audio.playCue('trace_bridge_lock', { step: p.length, ...coords, gridSize: R.gridSize, veinHits: vh });
      } else {
        audio.playCue(onV ? 'trace_step_vein' : 'trace_step', { step: p.length, ...coords, gridSize: R.gridSize, isQu, veinHits: vh });
      }
    }
    R.prevChainVeinHits = vh;
  }

  function getPauseSaveContext() {
    const st = storage.getStatus();
    return {
      mode: R.mode,
      gridSize: R.gridSize,
      ruleset: R.ruleset,
      isPracticeDaily: Boolean(R.isPracticeDaily),
      remainingMs: R.mode === 'relaxed' ? 0 : scheduler.getRemainingMs(),
      newerVersionBlocked: st.newerVersionBlocked,
      storageAvailable: st.storageAvailable,
      unsaved: Boolean(R.run?.unsaved),
      tabOnly: Boolean(!R.run?.saved && R.mode !== 'daily' && storage.getActiveRun()),
    };
  }

  function syncPauseSaveUi() {
    if (ui.getScreen() === S.S08_PAUSED_VEILED) ui.updatePauseSaveStatus(getPauseSaveContext());
  }

  function flushCurrentDailyCheckpoint({ paused, remainingMs } = {}) {
    if (!R.active || !R.board || R.mode !== 'daily' || R.isPracticeDaily) return false;
    const run = R.run;
    const claims = R.claims.map((c) => ({ word: c.word, path: [...c.path] }));
    const rem = remainingMs !== undefined ? remainingMs : scheduler.getRemainingMs();
    const finish = (res) => {
      const cp = res?.checkpoint;
      const verified = Boolean(
        R.run === run && res?.persisted && cp &&
        (!paused || cp.paused) &&
        claims.every((c) => Array.isArray(cp.foundWords) && cp.foundWords.includes(c.word)),
      );
      if (R.run === run) {
        run.unsaved = !verified;
        run.lastSaveReason = verified ? null : (res?.reason || (storage.isNewerVersionBlocked() ? 'newer_version_blocked' : 'storage_unavailable'));
        if (ui.getScreen() === S.S08_PAUSED_VEILED) syncPauseSaveUi();
      }
      return verified;
    };
    const pruneWords = Array.isArray(R.isolatedClaims) && R.isolatedClaims.length > 0
      ? R.isolatedClaims.map((ic) => ic.word).filter(Boolean)
      : undefined;
    const out = storage.flushDailyCheckpoint({
      rotation: R.rotation,
      orientationMode: R.orientationMode,
      cubeOrientations: R.board.cubeOrientations ? [...R.board.cubeOrientations] : undefined,
      claimedPaths: claims,
      foundWords: claims.map((c) => c.word),
      ...(pruneWords && pruneWords.length ? { pruneWords } : {}),
      ...(R.verificationUncertain ? { verificationUncertain: true } : {}),
      remainingMs: rem,
      ...(paused !== undefined ? { paused: Boolean(paused) } : {}),
    });
    return out?.then ? out.then(finish) : finish(out);
  }

  function saveCurrentActiveRun(pausedOverride, expected) {
    if (!R.active || !R.board) return false;
    // Neither a dated checkpoint nor an unranked replay owns the ordinary slot.
    if (R.mode === 'daily') return false;
    const rel = R.mode === 'relaxed';
    const remMs = rel ? null : scheduler.getRemainingMs();
    if (!rel && (!Number.isFinite(remMs) || remMs <= 0)) return false;
    const run = R.run;
    const snapshot = {
      synthetic: R.synthetic,
      mode: R.mode,
      ruleset: R.ruleset,
      gridSize: R.gridSize,
      durationSec: rel ? 180 : R.durationSec,
      rivalId: R.mode === 'rival' ? R.rivalId : null,
      dailyDate: R.mode === 'daily' ? R.dailyDate : null,
      isPracticeDaily: Boolean(R.isPracticeDaily),
      boardSeed: R.board.baseSeed,
      orientationMode: R.orientationMode,
      faces: [...R.board.faces],
      cubeFaces: R.board.cubeFaces ? R.board.cubeFaces.map((f) => [...f]) : null,
      cubeOrientations: R.board.cubeOrientations ? [...R.board.cubeOrientations] : null,
      orientationUnit: 'deg',
      veinIndices: [...R.board.veinIndices],
      rotation: R.rotation,
      claimedPaths: R.claims.map((c) => ({ word: c.word, path: [...c.path] })),
      foundWords: R.claims.map((c) => c.word),
      ...(R.verificationUncertain ? { verificationUncertain: true } : {}),
      remainingMs: remMs,
      elapsedMs: scheduler.getElapsedMs(),
      glintsLeft: R.glintsLeft,
      glintCube: R.glintCube,
      glintLen: R.glintLen,
      midwayFired: Boolean(R.midwayFired),
      isLastLight: Boolean(R.isLastLight),
      paused: pausedOverride !== undefined ? Boolean(pausedOverride) : Boolean(R.manualPaused),
    };
    const nowEpochMs = clk.epochNow();
    return storage.transaction(() => {
      const written = storage.saveActiveRun({ ...snapshot, attemptId: run.saved?.attemptId },
        { nowEpochMs, expected: expected === undefined ? run.saved : expected });
      const ar = written?.activeRun;
      const verified = Boolean(
        R.run === run && written?.persisted && ar &&
        ar.claimedPaths.length === snapshot.claimedPaths.length &&
        ar.foundWords.join(',') === snapshot.foundWords.join(','),
      );
      if (verified) run.saved = ar;
      if (R.run === run && !verified && !run.unsaved && ui.getScreen() === S.S07_ACTIVE_PLAY) {
        showBackNote(written?.reason === 'tray_changed' ? 'This tab only. Your saved tray is safe.' : 'This tray is unsaved. Retry from Pause.');
      }
      run.unsaved = !verified;
      run.lastSaveReason = verified ? null : (written?.reason || (storage.isNewerVersionBlocked() ? 'newer_version_blocked' : 'storage_unavailable'));
      if (R.run === run && ui.getScreen() === S.S08_PAUSED_VEILED) syncPauseSaveUi();
      return verified;
    });
  }

  function rotateBoard(dir) {
    if (isBoardInputBlocked()) return null;
    if (enforceDeadline()) return null;
    const scr = ui.getScreen();
    if ((scr !== S.S07_ACTIVE_PLAY && !inAssayScreen(scr)) || rig.isVeiled()) return null;
    clearGhost();
    return input.rotateTray(dir < 0 ? -1 : 1);
  }

  function centersForPath(path) {
    const lay = renderer.getLayout(), rects = getCellRects(lay), n = lay.gridSize, rot = R.rotation, out = [];
    for (const idx of path) {
      const r = Math.floor(idx / n), c = idx % n;
      const vr = rot === 1 ? c : rot === 2 ? n - 1 - r : rot === 3 ? n - 1 - c : r;
      const vc = rot === 1 ? n - 1 - r : rot === 2 ? n - 1 - c : rot === 3 ? r : c;
      const rc = rects[vr * n + vc];
      if (rc) out.push({ x: rc.cx - lay.pivotX, y: rc.cy - lay.pivotY, cellIndex: idx });
    }
    return out;
  }

  let attemptFeedbackGen = 0;

  // Unified attempt-aware feedback coordinator for typed mismatch & submission outcomes (W4-P-N04 / W5-S5-04).
  function emitAttemptFeedback(outcome) {
    if (!outcome || destroyed) return false;
    const runId = R.run?.id;
    const isCovered = !R.active || ui.getScreen() !== S.S07_ACTIVE_PLAY || rig.isVeiled();
    if (!isCovered) hideBackNote();
    if (outcome.kind === 'mismatch') {
      if (isCovered || !R.board) return false;
      attemptFeedbackGen += 1;
      const letter = String(outcome.letter || '').trim().toUpperCase();
      const ins = input.getState();
      const hasChain = Array.isArray(ins.chain) && ins.chain.length > 0;
      const prefix = hasChain ? (ins.word || pathToWord(R.board.faces, ins.chain)) : String(outcome.prefix || '').trim().toUpperCase();
      audio.playCue('trace_mismatch', { letter });
      if (hasChain) {
        syncActiveTracePreview({ mismatchLetter: letter });
      } else {
        ui.updateTracePreview({
          phase: 'reject',
          reason: 'type_mismatch',
          letter,
          mismatchLetter: letter,
          gridSize: R.gridSize,
          ruleset: R.ruleset,
        });
      }
      ariaGrid.getAnnouncer().announceRejection('type_mismatch', { letter, prefix });
      return true;
    }
    if (outcome.kind === 'reject') {
      if (isCovered) return false;
      attemptFeedbackGen += 1;
      const { reason, path, word, expandedLength } = outcome;
      audio.cancelSpecimenBonus();
      if (reason === 'too_short') {
        rig.triggerRejection('too_short', path);
        renderer.requestRender();
        ui.updateTracePreview({ phase: 'reject', reason: 'too_short', gridSize: R.gridSize, ruleset: R.ruleset });
        audio.playCue('reject_too_short', { word, expandedLength });
        ariaGrid.getAnnouncer().announceRejection('too_short', { gridSize: R.gridSize, word });
      } else if (reason === 'already_claimed') {
        rig.triggerRejection('already_claimed', path);
        renderer.requestRender();
        ui.updateTracePreview({ phase: 'reject', reason: 'already_claimed', gridSize: R.gridSize, ruleset: R.ruleset });
        ui.pulseDuplicateWordFeedback(word);
        audio.playCue('reject_already_claimed', { word });
        ariaGrid.getAnnouncer().announceRejection('already_claimed', { word });
      } else if (reason === 'not_in_list') {
        rig.triggerRejection('not_in_dict', path, centersForPath(path));
        renderer.requestRender();
        ui.updateTracePreview({ phase: 'reject', reason: 'not_in_list', gridSize: R.gridSize, ruleset: R.ruleset });
        audio.playCue('reject_not_in_dict', { word });
        ariaGrid.getAnnouncer().announceRejection('not_in_list', { word });
      }
      return true;
    }
    if (outcome.kind === 'claim') {
      attemptFeedbackGen += 1;
      const gen = attemptFeedbackGen;
      const { sc, path, prevRankIdx, nextRankIdx } = outcome;
      const spPaid = Boolean(sc.specimenBonusAwarded);
      audio.cancelSpecimenBonus();
      rig.triggerWordClaim({
        path, wordLength: sc.letterLength, isVein: sc.veinHits === 1, isBridge: sc.isBridge,
        isSpecimen: spPaid, cubes: centersForPath(path), nowMs: clk.now(),
      });
      renderer.setState({ tracePath: [] }); renderer.requestRender();
      const claimCue = sc.isBridge ? 'claim_bridge_3x'
        : sc.veinHits === 1 ? 'claim_vein_2x'
        : sc.letterLength >= 7 ? 'claim_long_7_plus'
        : sc.letterLength >= 5 ? 'claim_medium_5_6'
        : 'claim_short_3_4';
      audio.playCue(claimCue, { word: sc.word, points: sc.totalPoints, letterLength: sc.letterLength });
      ui.updateTracePreview({
        phase: 'claim', word: sc.word, points: sc.totalPoints, gridSize: R.gridSize,
        ruleset: R.ruleset, veinHits: sc.veinHits, isSpecimen: spPaid, specimenBonusAwarded: spPaid,
        onSpecimenFlash: spPaid ? () => {
          if (!destroyed && gen === attemptFeedbackGen && R.active && R.run?.id === runId && ui.getScreen() === S.S07_ACTIVE_PLAY && !rig.isVeiled()) {
            audio.playCue('claim_specimen_bonus', { cardId: sc.specimenCardId, word: sc.word, staggerSec: 0 });
          }
        } : undefined,
      });
      if (R.mode !== 'relaxed' && nextRankIdx > prevRankIdx && nextRankIdx >= 0) {
        ui.pulseRankPromotion();
        audio.playCue('assay_rank_up', {
          tier: nextRankIdx, rank: R.rankInfo.currentRank.id,
          staggerSec: KINEMATICS.MICRO_STAGGER_MS.rankPulse / 1000,
        });
        if (nextRankIdx >= 1 && !R.midwayFired) triggerMidway('quartz_seam');
      }
      ariaGrid.getAnnouncer().announceClaim(sc);
      return true;
    }
    return false;
  }

  function commitWord(path, source = 'tap', opt = {}) {
    if (source !== 'auto_commit' && !opt.isResume && enforceDeadline()) return { accepted: false, reason: 'expired' };
    if (source !== 'auto_commit' && !opt.isResume && !R.active) return { accepted: false, reason: 'inactive' };
    if (!R.board || !Array.isArray(path) || !path.length) return { accepted: false, reason: 'empty' };
    const validated = validateAndScorePath({
      board: R.board,
      path,
      gridSize: R.gridSize,
      veinIndices: R.board.veinIndices,
      ruleset: R.ruleset,
      dict,
      specimenMap: specMap,
      foundSet: R.foundSet,
      awardedSpecimenCards: R.awardedSpec,
    });
    if (!validated.accepted) {
      if (!opt.silentReject && (validated.reason === 'too_short' || validated.reason === 'already_claimed' || validated.reason === 'not_in_list')) {
        emitAttemptFeedback({
          kind: 'reject',
          reason: validated.reason,
          path,
          word: validated.word,
          expandedLength: validated.expandedLength,
        });
      }
      return validated.word
        ? { accepted: false, reason: validated.reason, word: validated.word }
        : { accepted: false, reason: validated.reason };
    }

    const prevRankIdx = Number.isInteger(R.rankInfo?.rankIndex) ? R.rankInfo.rankIndex : -1;
    const sc = validated.score;
    R.foundSet.add(sc.word);
    if (sc.specimenBonusAwarded && sc.specimenCardId) R.awardedSpec.add(sc.specimenCardId);
    const isRes = Boolean(opt.isResume || source === 'resume');
    const skipPermanentStats = Boolean(R.isPracticeDaily || (R.mode === 'daily' && R.synthetic));
    const deferDailyStats = Boolean(!skipPermanentStats && R.mode === 'daily');
    const claim = { ...sc, path: [...path], source, statsDeferred: Boolean(deferDailyStats && (!isRes || R.dailyDeferredStats)) };
    R.claims.push(claim);
    R.score += sc.totalPoints;

    if (!isRes) {
      if (R.claims.length === 1) storage.updateOnboarding({ round1CueDismissed: true });
      if (R.mode === 'rival' && !storage.getState().onboarding.rivalRuleSeen) storage.updateOnboarding({ rivalRuleSeen: true });
      if (!skipPermanentStats && !deferDailyStats) {
        storage.recordCareerWord({ word: sc.word, bridgeScore: sc.isBridge ? sc.totalPoints : 0 });
      }
    }

    if (sc.specimenCardId) {
      if (skipPermanentStats || deferDailyStats) {
        if (!R.unlockedSpecs.some((s) => s.cardId === sc.specimenCardId)) {
          const card = cardById.get(sc.specimenCardId);
          const hadSaved = Boolean(storage.getState().specimens?.[sc.specimenCardId]) && !unsavedSpecs.has(sc.specimenCardId);
          R.unlockedSpecs.push({
            cardId: sc.specimenCardId, trayId: card?.trayId || 'geology', word: sc.word, title: card?.title || sc.specimenCardId,
            blurb: card?.note || '', habitatWhisper: card?.habitatWhisper || '', isNew: false, upgradedSeal: false,
            sessionOnly: skipPermanentStats || !hadSaved,
          });
        }
      } else {
        const hadSaved = Boolean(storage.getState().specimens?.[sc.specimenCardId]) && !unsavedSpecs.has(sc.specimenCardId);
        const disc = isRes ? { isNewCard: false, upgradedSeal: false, persisted: hadSaved } : storage.recordSpecimenDiscovery({ cardId: sc.specimenCardId, rootWord: sc.word, isRelaxed: R.mode === 'relaxed' });
        const durable = Boolean(disc.persisted || storage.getStatus().canPersist);
        if (durable) unsavedSpecs.delete(sc.specimenCardId);
        else if (!isRes && !hadSaved) unsavedSpecs.add(sc.specimenCardId);
        if (!R.unlockedSpecs.some((s) => s.cardId === sc.specimenCardId)) {
          const card = cardById.get(sc.specimenCardId);
          R.unlockedSpecs.push({
            cardId: sc.specimenCardId, trayId: card?.trayId || 'geology', word: sc.word, title: card?.title || sc.specimenCardId,
            blurb: card?.note || '', habitatWhisper: card?.habitatWhisper || '', isNew: disc.isNewCard, upgradedSeal: disc.upgradedSeal,
            sessionOnly: unsavedSpecs.has(sc.specimenCardId),
          });
        }
      }
    }
    if (R.mode === 'relaxed' && shouldClearRelaxedGlint(R.glintCube, path)) {
      R.glintCube = -1; R.glintLen = 0; renderer.setState({ glintCellIndex: -1 });
    }
    R.rankInfo = evaluateAssayRank(R.score, R.cCommon, R.gridSize, R.durationSec || SCORING.defaultDurationSec, R.ruleset);
    const nextRankIdx = Number.isInteger(R.rankInfo?.rankIndex) ? R.rankInfo.rankIndex : -1;
    if (R.mode === 'relaxed') R.harvestInfo = computeRelaxedHarvest(R.claims, R.board.solved);
    if (!isRes && R.mode === 'daily' && !R.isPracticeDaily) {
      flushCurrentDailyCheckpoint({ paused: false });
    } else if (!isRes && R.active) {
      saveCurrentActiveRun(false);
    }
    if (!opt.skipVisuals) {
      emitAttemptFeedback({ kind: 'claim', sc, path, prevRankIdx, nextRankIdx });
    }
    syncHud({ silent: isRes || Boolean(opt.skipVisuals) }); renderLedger(); syncAria();
    return { accepted: true, claim };
  }

  function prepareBoard(cfg) {
    const mode = cfg.mode || 'solo';
    const gridSize = mode === 'daily' ? DAILY_DIG_CONFIG.gridSize : (cfg.gridSize === 5 ? 5 : 4);
    const ruleset = cfg.ruleset === 'classic' ? 'classic' : 'quartz';
    const durationSec = mode === 'daily' ? DAILY_DIG_CONFIG.durationSec : mode === 'relaxed' ? 0 : ([120, 180, 300].includes(Number(cfg.durationSec)) ? Number(cfg.durationSec) : SCORING.defaultDurationSec);
    if (cfg.forcedBoard) return { mode, gridSize, ruleset, durationSec, synthetic:true, board: cfg.forcedBoard, dailyDate: cfg.dailyDate || null };
    if (mode === 'daily') {
      const dailyDate = cfg.dailyDate || getLocalDateString(clk.epochNow());
      const board = generateDailyBoard(dict, cubesData, dailyDate, { ruleset, specimens: specData });
      rememberBoard(board, { persist: false });
      return { mode, gridSize, ruleset, durationSec, dailyDate, board };
    }
    const requireSpecimen = shouldRequireSpecimen({
      mode,
      completedRounds: storage.getState().onboarding.roundsCompleted,
      consecutiveZeroSpecimenRounds: zeroSpecStreak,
    });
    const isExplicit = (cfg.seed !== undefined && cfg.seed !== null) || explicitSeed !== null;
    if (isExplicit) {
      const board = generateBoard(dict, cubesData, {
        gridSize, ruleset, seed: nextSeed(cfg.seed), mode, specimens: specData, requireSpecimen,
      });
      return { mode, gridSize, ruleset, durationSec, board, dailyDate: null, synthetic:true };
    }
    const prevFp = R.board ? computeBoardFingerprints(R.board.faces, R.board.gridSize) : null;
    let chosenBoard = null;
    for (let attempt = 0; attempt < MAX_UNIQUE_BOARD_ATTEMPTS; attempt++) {
      const candidate = generateBoard(dict, cubesData, {
        gridSize, ruleset, seed: nextSeed(), mode, specimens: specData, requireSpecimen,
      });
      const fp = computeBoardFingerprints(candidate.faces, gridSize);
      if (!chosenBoard) chosenBoard = candidate;
      const matchesPrev = prevFp && (fp.layoutHash === prevFp.layoutHash || fp.letterSetHash === prevFp.letterSetHash);
      if (!matchesPrev && !isBoardRepeated(fp)) {
        chosenBoard = candidate;
        break;
      }
    }
    rememberBoard(chosenBoard, { persist: true });
    return { mode, gridSize, ruleset, durationSec, board: chosenBoard, dailyDate: null };
  }

  function mountRound(prep, opt = {}) {
    scores?.clear();
    hideBackNote();
    if (R.run) R.run.cancelled = true;
    const run = { id: ++roundSeq, saved: opt.savedTray || null, settled: false, assayEntered: false, cancelled: false };
    storage.leaveDaily();
    ui.focus.dismissInlineConfirm('owner_changed');
    cancelAll(); audio.cutForSettlement('mount_round'); scheduler.stop();
    ariaGrid.getAnnouncer().resetRivalThrottle();
    // Reset all transient input state and cursor before installing the new tray faces (W2-S4-01).
    gFoc = false; supFoc = false; pauseReturnFocus = null;
    rig.setRenderMode(RENDER_MODES.VEILED); rig.snapVeilClosed();
    syncCoverSafetyMask({ forceOpaque: true });
    input.resetForNewRound({ roundId: run.id, veiled: true });
    Object.assign(R, {
      run, replacement: null, synthetic: !!(prep.synthetic || opt.savedTray?.synthetic),
      lastDailySummary:null,
      verificationUncertain: false, isolatedClaims: [],
      active: false, mode: prep.mode, ruleset: prep.ruleset, gridSize: prep.gridSize, durationSec: prep.durationSec,
      board: prep.board, cCommon: computeCCommon(prep.board.solved, { gridSize: prep.gridSize, ruleset: prep.ruleset }).cCommon,
      rotation: 0, claims: [], foundSet: new Set(), awardedSpec: new Set(), score: 0,
      harvestInfo: prep.mode === 'relaxed' ? computeRelaxedHarvest([], prep.board.solved) : null,
      relaxedPulsed: new Set(), glintsLeft: RELAXED_CONFIG.maxGlints, glintCube: -1, glintLen: 0,
      rivalId: opt.rivalId || R.rivalId || 'boone', rivalPlan: null, rivalClaims: 0, rivalSettlement: null,
      dailyDate: prep.dailyDate || null, isPracticeDaily: Boolean(opt.isPracticeDaily),
      dailyDeferredStats: opt.dailyDeferredStats !== undefined ? Boolean(opt.dailyDeferredStats) : Boolean(prep.mode === 'daily' && !opt.isPracticeDaily),
      isLastLight: false, midwayFired: false, autoBanked: 0, unlockedSpecs: [], buriedSpec: null, nearMiss: null,
      assayEntries: [], assayTab: 'finds', assayWord: null, assayPath: [], filterCube: -1, filterLetter: null, filterCount: 0, nextDig: null,
      prevChainVeinHits: 0, lastEscapementSec: -1, manualPaused: false,
      orientationMode: resolveActiveOrientationMode(null, { mode: prep.mode, rivalId: opt.rivalId || R.rivalId || 'boone', preferSaved: false }),
    });
    R.rankInfo = evaluateAssayRank(0, R.cCommon, R.gridSize, R.durationSec || SCORING.defaultDurationSec, R.ruleset);
    if (R.mode === 'rival') {
      R.rivalPlan = precommitRivalPlan(R.board, R.rivalId, {
        gridSize: R.gridSize, durationSec: R.durationSec, ruleset: R.ruleset, boardSeed: R.board.baseSeed, specimenMap: specMap,
      });
      lastMountedPipRivalId = R.rivalId;
      art.mountRivalImg($('rival-pip-img'), R.rivalId);
    } else {
      lastMountedPipRivalId = null;
    }
    const hasResumeInput = Boolean(
      (Array.isArray(opt.resumeClaims) && opt.resumeClaims.length > 0) ||
      (Array.isArray(opt.resumeWords) && opt.resumeWords.length > 0) ||
      (Array.isArray(opt.resumeRejectedClaimWords) && opt.resumeRejectedClaimWords.length > 0) ||
      opt.resumeHadInvalidClaimedPaths ||
      opt.resumeUncertain,
    );
    if (hasResumeInput) {
      const recovered = recoverSavedClaims({
        board: R.board,
        claimedPaths: opt.resumeClaims,
        foundWords: opt.resumeWords,
        rejectedClaimWords: opt.resumeRejectedClaimWords,
        hadInvalidClaimedPaths: opt.resumeHadInvalidClaimedPaths,
        priorUncertain: opt.resumeUncertain,
        gridSize: R.gridSize,
        ruleset: R.ruleset,
        dict,
        specimenMap: specMap,
      });
      R.verificationUncertain = Boolean(recovered.uncertain);
      R.isolatedClaims = recovered.isolated;
      for (const rc of recovered.claims) {
        commitWord(rc.path, 'resume', { isResume: true, skipVisuals: true, silentReject: true });
      }
    }
    const lay = ui.applyViewportLayout({ gridSize: R.gridSize, uiScale: storage.getState().settings.uiScale, handedness: storage.getState().settings.handedness });
    ensureRendererReady({ renderInitial: false });
    const stage = computeStageDimensions(lay, S.S07_ACTIVE_PLAY);
    renderer.resize({ ...stage, gridSize: R.gridSize, dpr: lay.dpr, immediate: true });
    renderer.setBoard({
      faces: R.board.faces, veinIndices: R.board.veinIndices, gridSize: R.gridSize, ruleset: R.ruleset,
      dailyDateStr: R.dailyDate || '', seed: R.board.baseSeed, rotation: 0,
      cubeOrientations: R.board.cubeOrientations, cubeFaces: R.board.cubeFaces, orientationMode: R.orientationMode,
    });
    syncOrientationMode(R.orientationMode, { renderNow: false, syncAriaNow: false });
    renderer.setState({ tracePath: [], assayPath: [], glintCellIndex: -1, focusedVisualIndex: -1, hoverLogicalIndex: -1, isAssay: false, motionProfile: getMotion() });
    rig.configure({ gridSize: R.gridSize, cubeSize: renderer.getLayout().cubeSize, ruleset: R.ruleset, veinIndices: R.board.veinIndices, rotation: 0 });
    rig.setTraceChain([]); rig.clearLeadStub();
    rig.setRenderMode(RENDER_MODES.VEILED); rig.snapVeilClosed(); renderer.snapVeilClosed();
    invalidateTurnDetents();
    input.setLayout(renderer.getLayout());
    input.setBoardState({ faces: R.board.faces, veinIndices: R.board.veinIndices, gridSize: R.gridSize, ruleset: R.ruleset, rotation: 0, roundId: run.id });
    input.setAssayMode(false); input.setVeiled(true);
    showEmptyPreview();
    ariaGrid.stripForVeil(); renderLedger();
  }

  function triggerMidway(reason = 'clock') {
    if (!R.active || R.midwayFired || R.mode === 'relaxed') return false;
    R.midwayFired = true;
    ui.pulseRankPromotion(1200);
    rig.triggerBrassGleam();
    renderer.requestRender();
    audio.playCue('midway_milestone', { mode: R.mode, reason });
    audio.setMusicState(resolveCurrentPlayMusicState(), currentMusicMeta());
    return true;
  }

  function skipActiveTumble(opts = {}) {
    if (renderer.isTumbling && renderer.isTumbling()) {
      audio.cancelTumble(25, { silent: Boolean(opts.silent) });
      renderer.skipTumble();
      return true;
    }
    return false;
  }

  function beginActivePlay(opt = {}) {
    const run = R.run;
    if (!run || run.cancelled) return getState();
    const rel = R.mode === 'relaxed', fullMs = rel ? Infinity : R.durationSec * 1000;
    if (R.mode === 'daily' && !R.isPracticeDaily && !opt.admitted) {
      if (run.opening) return run.opening;
      run.admitting = true;
      run.opening = storage.reserveDate(R.dailyDate, held => {
        run.admitting = false;
        if (destroyed || run !== R.run || run.cancelled) return getState();
        const cp = held && storage.startDailyCheckpoint({
          startDate:R.dailyDate, ruleset:R.ruleset, boardSeed:R.board.dailySeedString || R.board.seed,
          durationMs:opt.remainingMs ?? fullMs, resume:opt.dailyCheckpoint,
          orientationMode:R.orientationMode, rotation:R.rotation,
          cubeOrientations: R.board.cubeOrientations ? [...R.board.cubeOrientations] : undefined,
        });
        if (!cp?.official) {
          R.isPracticeDaily = true;
          if (opt.dailyCheckpoint || R.claims.length > 0 || R.midwayFired || R.isLastLight) {
            const freshPrep = {
              mode: 'daily', gridSize: R.gridSize, ruleset: R.ruleset,
              durationSec: DAILY_DIG_CONFIG.durationSec, board: R.board,
              dailyDate: R.dailyDate, synthetic: R.synthetic,
            };
            mountRound(freshPrep, { isPracticeDaily: true });
            opt = { ...opt, remainingMs: fullMs, dailyCheckpoint: null };
          }
        }
        if (cp?.checkpoint) {
          opt.remainingMs = cp.checkpoint.remainingMs;
          R.rotation = normalizeRotation(cp.checkpoint.rotation);
          const nextOrientMode = resolveActiveOrientationMode(cp.checkpoint.orientationMode, { mode: R.mode, rivalId: R.rivalId });
          if (R.synthetic && isValidCubeOrientations(cp.checkpoint.cubeOrientations, R.gridSize)) {
            R.board.cubeOrientations = normalizeCubeOrientations(cp.checkpoint.cubeOrientations, R.gridSize);
          }
          syncOrientationMode(nextOrientMode, { renderNow: false, syncBoard: true, syncAriaNow: false });
          rig.configure({ gridSize: R.gridSize, cubeSize: renderer.getLayout().cubeSize, ruleset: R.ruleset, veinIndices: R.board.veinIndices, rotation: R.rotation });
          input.setBoardState({ faces: R.board.faces, veinIndices: R.board.veinIndices, gridSize: R.gridSize, ruleset: R.ruleset, rotation: R.rotation, roundId: run.id });
        }
        if (opt.remainingMs === 0) {
          R.active = true;
          R.midwayFired = true;
          R.isLastLight = true;
          expireRound({ skipAutoCommit: true, immediateAssay: true, roundId: R.run.id });
        } else beginActivePlay({ ...opt, admitted: true });
        return getState();
      });
      return run.opening;
    }
    const initEl = !rel && Number.isFinite(opt.remainingMs) ? Math.max(0, fullMs - opt.remainingMs) : 0;
    const initRemMs = rel ? Infinity : Math.max(0, fullMs - initEl);
    if (!rel) {
      if (initRemMs <= fullMs / 2 || (Number.isInteger(R.rankInfo?.rankIndex) && R.rankInfo.rankIndex >= 1)) {
        R.midwayFired = true;
      }
      if (initRemMs <= getLastLightSec(R.durationSec) * 1000) {
        R.isLastLight = true;
      }
    }
    if ($('practice-mark')) $('practice-mark').hidden = !R.isPracticeDaily;
    R.active = true;
    R.manualPaused = false;
    R.rotateNudgeShown = false;
    setRotateNudge(false);
    ui.setScreen(S.S07_ACTIVE_PLAY); hideRelaxedConfirm(); syncLayoutAll({ immediate: true });
    const allowGhost = storage.getState().onboarding.roundsCompleted === 0 && (R.mode === 'solo' || R.mode === 'relaxed');
    audio.setMusicState(resolveCurrentPlayMusicState(initRemMs), { ...currentMusicMeta(), rebase: true });
    audio.setAmbience(rel ? 'relaxed_creek_bed' : 'active_sluice');
    audio.clearPauseState();
    audio.playCue('sluice_veil_open', { mode: R.mode, gridSize: R.gridSize });
    scheduler.start({
      untimed: rel, durationMs: fullMs, initialElapsedMs: initEl,
      rivalTimestampsMs: R.rivalPlan ? R.rivalPlan.claims.map((c) => c.foundAtMs) : [],
      ghostTraceDelayMs: allowGhost ? INPUT_GUARDS.visit1GhostTraceIdleMs : null,
      onSecondTick: ({ wholeSec, remainingMs, elapsedMs }) => {
        if (destroyed || run !== R.run || run.cancelled || !R.active) return;
        syncHud({ remainingMs });
        const curElapsed = Number.isFinite(elapsedMs) ? elapsedMs : scheduler.getElapsedMs();
        if (!R.rotateNudgeShown && !storage.getState().onboarding.hasUsedRotate && curElapsed >= 25000) {
          R.rotateNudgeShown = true;
          setRotateNudge(true);
        }
        if (!rel && Number.isFinite(remainingMs)) {
          const sec = Number.isFinite(wholeSec) ? wholeSec : Math.ceil(remainingMs / 1000);
          if (sec >= 1 && sec <= AUDIO.lastLightEscapementExclusiveSec && sec !== R.lastEscapementSec) {
            R.lastEscapementSec = sec;
            if (storage.getState().settings.audio.lowTimeAlert !== false) {
              audio.playCue('last_light_escapement', { sec, finalFive: sec <= 5 });
            }
          }
        }
        if (R.mode === 'daily' && !R.isPracticeDaily) storage.flushDailyCheckpoint({ rotation:R.rotation, remainingMs, paused: false });
        else saveCurrentActiveRun(false);
      },
      onRivalPip: ({ index, remainingMs, stale }) => {
        if (destroyed || run !== R.run || run.cancelled || !R.active || !R.rivalPlan) return;
        R.rivalClaims = Math.max(R.rivalClaims, index + 1);
        syncHud({ remainingMs });
        if (stale) return;
        if (getMotion() === 'reduced') ui.pulseRivalPip(R.rivalId);
        else rig.triggerRivalPip(R.rivalId);
        renderer.requestRender();
        audio.playCue('rival_claim_pip', { rivalId: R.rivalId, claims: R.rivalClaims, pan: ui.getLayout().rivalPanValue });
        ariaGrid.getAnnouncer().announceRivalClaims(R.rivalPlan.rivalName, R.rivalClaims);
      },
      onActBoundary: ({ id, remainingMs, wholeSec, superseded }) => {
        if (destroyed || run !== R.run || run.cancelled || !R.active) return;
        if (id === 'midway') {
          if (superseded) R.midwayFired = true;
          else triggerMidway('clock');
        } else if (id === 'last_light') {
          const lastLightSec = getLastLightSec(R.durationSec);
          R.isLastLight = true; rig.triggerLastLightEntry(untVeins()); renderer.requestRender(); syncHud({ remainingMs });
          audio.setMusicState('STATE_LAST_LIGHT', currentMusicMeta());
          if (!superseded) {
            if (storage.getState().settings.audio.lowTimeAlert !== false) {
              audio.playCue('last_light_entry', { sec: lastLightSec });
            }
            ariaGrid.getAnnouncer().announceTimerMilestone(lastLightSec, { isLastLight: true });
          }
        } else if (id === 'final_15s') {
          if (superseded || (Number.isFinite(wholeSec) && wholeSec !== 15)) return;
          syncHud({ remainingMs });
          if (R.lastEscapementSec !== 15) {
            R.lastEscapementSec = 15;
            if (storage.getState().settings.audio.lowTimeAlert !== false) {
              audio.playCue('last_light_escapement', { sec: 15, finalFive: false });
            }
          }
          ariaGrid.getAnnouncer().announceTimerMilestone(15);
        } else if (id === 'final_5s') {
          if (superseded || (Number.isFinite(wholeSec) && wholeSec !== 5)) return;
          syncHud({ remainingMs });
          if (R.lastEscapementSec !== 5) {
            R.lastEscapementSec = 5;
            if (storage.getState().settings.audio.lowTimeAlert !== false) {
              audio.playCue('last_light_escapement', { sec: 5, finalFive: true });
            }
          }
          ariaGrid.getAnnouncer().announceTimerMilestone(5);
        }
      },
      onGhostTrace: () => {
        if (destroyed || run !== R.run || run.cancelled || !R.active || R.claims.length > 0 || R.isLastLight || input.getState().chain.length > 0) return;
        const gp = pickGhostPath(R.board);
        if (gp) { rig.setGhostTrace(gp); renderer.requestRender(); }
      },
      onExpire: () => {
        if (destroyed || run !== R.run || run.cancelled || run.settled || !R.active) return;
        expireRound({ roundId: run.id });
      },
    });
    if (opt.skipVeil) {
      rig.openFromPause(); renderer.openFromPause(); input.onTumbleComplete(run.id);
    } else {
      rig.openFromPause();
      const onSettled = () => {
        if (destroyed || run !== R.run || run.cancelled || run.tumbleSettled) return;
        run.tumbleSettled = true;
        if (R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && !rig.isVeiled()) {
          scheduler.resume();
          input.onTumbleComplete(run.id);
          if (R.ruleset !== 'classic') rig.triggerFrame1VeinGleam();
          syncAria();
          renderer.requestRender();
        }
      };
      const tRes = renderer.startTumble({
        seed: R.board.baseSeed,
        rotation: R.rotation,
        motionProfile: getMotion(),
        onComplete: onSettled,
      });
      if (tRes.durationMs > 0) {
        scheduler.pause();
        audio.playCue('tray_tumble', {
          primaryContacts: tRes.primaryContacts,
          reboundContacts: tRes.reboundContacts,
          landingTimestampsMs: tRes.landingTimestampsMs,
          bounce2TimestampsMs: tRes.bounce2TimestampsMs,
          rotation: R.rotation,
          gridSize: R.gridSize,
          ruleset: R.ruleset,
          durationMs: tRes.durationMs,
          seed: R.board.baseSeed,
        });
      }
    }
    showEmptyPreview();
    if (R.isPracticeDaily) showBackNote('Practice (Unranked) · No official score');
    let persisted = null;
    if (R.mode === 'daily' && !R.isPracticeDaily && Number.isFinite(opt.remainingMs)) {
      const pruneWords = Array.isArray(R.isolatedClaims) && R.isolatedClaims.length > 0
        ? R.isolatedClaims.map((ic) => ic.word).filter(Boolean)
        : undefined;
      persisted = storage.flushDailyCheckpoint({
        rotation: R.rotation,
        orientationMode: R.orientationMode,
        cubeOrientations: R.board.cubeOrientations ? [...R.board.cubeOrientations] : undefined,
        remainingMs: scheduler.getRemainingMs(),
        paused: false,
        ...(pruneWords && pruneWords.length ? { pruneWords } : {}),
        ...(R.verificationUncertain ? { verificationUncertain: true } : {}),
      });
    } else if (!(R.mode === 'daily' && !R.isPracticeDaily)) {
      persisted = saveCurrentActiveRun(false);
    }
    if (!rel && (R.isLastLight || scheduler.getRemainingMs() <= getLastLightSec(R.durationSec) * 1000)) {
      R.isLastLight = true; rig.triggerLastLightEntry(untVeins());
    }
    syncHud(); syncAria(); renderer.requestRender();
    startHourglassTicker();
    if (opt.awaitPersist && persisted?.then) return persisted.then(() => getState());
  }

  function continueSavedRun() {
    if (!dictReady) { queuedStart = () => continueSavedRun(); ui.setScreen(S.S01_BOOT_LOADING); return dictPromise.then(() => getState()); }
    const nowMs = clk.epochNow(), today = getLocalDateString(nowMs), prevId = titleContId;
    storage.refreshFromDisk();
    const { res, contId } = titleResumeIds(today, nowMs);
    if ((prevId !== null && contId !== prevId) || !res) {
      refreshTitle();
      return getState();
    }
    if (res.kind === 'daily_official') return openDailyFlow({});
    const ar = res.activeRun;
    const rawAr = res.rawActiveRun || ar;
    if (!ar) return getState();
    const rel = ar.mode === 'relaxed';
    const fullMs = rel ? Infinity : ar.durationSec * 1000;
    const resolvedRemMs = rel ? Infinity : Math.max(0, Number(ar.remainingMs) || 0);
    const resolvedElapsedMs = rel ? (ar.elapsedMs || 0) : Math.max(0, fullMs - resolvedRemMs);
    const hasTrustedDegrees = isValidCubeOrientations(ar.cubeOrientations, ar.gridSize) &&
      !(ar.orientationUnit !== 'deg' && ar.orientationMode === 'random' && !ar.synthetic && ar.cubeOrientations.every((d) => d === 0));
    let restoredOrientations;
    let restoredCubeFaces = ar.cubeFaces || undefined;
    if (hasTrustedDegrees) {
      restoredOrientations = normalizeCubeOrientations(ar.cubeOrientations, ar.gridSize);
    } else {
      const rec = recoverCubeOrientationsFromSeed({
        faces: ar.faces,
        gridSize: ar.gridSize,
        seed: ar.boardSeed,
        cubeSets: cubesData,
      });
      restoredOrientations = rec.cubeOrientations;
      if (!restoredCubeFaces && rec.cubeFaces) restoredCubeFaces = rec.cubeFaces;
    }
    const board = createBoardFromFaces(ar.faces, dict, {
      gridSize: ar.gridSize, ruleset: ar.ruleset, veinIndices: ar.veinIndices, allowAdjacentVeins: true,
      seed: ar.boardSeed, specimens: specData,
      cubeOrientations: restoredOrientations, cubeFaces: restoredCubeFaces,
    });
    rememberBoard(board, { persist: false });
    mountRound(
      { mode: ar.mode, gridSize: ar.gridSize, ruleset: ar.ruleset, durationSec: rel ? 0 : ar.durationSec, board, dailyDate: ar.dailyDate || null },
      {
        savedTray: rawAr, rivalId: ar.rivalId || 'boone', isPracticeDaily: ar.mode === 'daily',
        resumeClaims: ar.claimedPaths, resumeWords: ar.foundWords,
        resumeRejectedClaimWords: ar.rejectedClaimWords,
        resumeHadInvalidClaimedPaths: ar.hadInvalidClaimedPaths,
        resumeUncertain: ar.verificationUncertain,
      },
    );
    R.rotation = normalizeRotation(ar.rotation);
    const nextOrientMode = resolveActiveOrientationMode(ar.orientationMode, { mode: R.mode, rivalId: R.rivalId });
    R.glintsLeft = ar.glintsLeft;
    R.glintCube = ar.glintCube;
    R.glintLen = ar.glintLen;
    R.midwayFired = !rel && (Boolean(ar.midwayFired) || resolvedRemMs <= fullMs / 2 || (Number.isInteger(R.rankInfo?.rankIndex) && R.rankInfo.rankIndex >= 1));
    R.isLastLight = !rel && (Boolean(ar.isLastLight) || resolvedRemMs <= getLastLightSec(R.durationSec) * 1000);
    if (R.mode === 'rival' && R.rivalPlan) {
      R.rivalClaims = getRivalClaimsUpTo(R.rivalPlan, resolvedElapsedMs).claimsFiled;
    }
    renderer.setBoard({
      faces: R.board.faces, veinIndices: R.board.veinIndices, gridSize: R.gridSize, ruleset: R.ruleset,
      dailyDateStr: R.dailyDate || '', seed: R.board.baseSeed, rotation: R.rotation,
      cubeOrientations: R.board.cubeOrientations, cubeFaces: R.board.cubeFaces, orientationMode: nextOrientMode,
    });
    syncOrientationMode(nextOrientMode, { renderNow: false, syncAriaNow: false });
    renderer.setState({ glintCellIndex: rel ? R.glintCube : -1, orientationMode: R.orientationMode });
    rig.configure({ gridSize: R.gridSize, cubeSize: renderer.getLayout().cubeSize, ruleset: R.ruleset, veinIndices: R.board.veinIndices, rotation: R.rotation });
    input.setBoardState({ faces: R.board.faces, veinIndices: R.board.veinIndices, gridSize: R.gridSize, ruleset: R.ruleset, rotation: R.rotation, roundId: R.run.id });
    if (!rel && (res.expired || resolvedRemMs <= 0)) {
      R.active = true;
      R.manualPaused = false;
      R.midwayFired = true;
      R.isLastLight = true;
      if (R.mode === 'rival' && R.rivalPlan) {
        R.rivalClaims = getRivalClaimsUpTo(R.rivalPlan, fullMs).claimsFiled;
      }
      scheduler.start({
        untimed: false,
        durationMs: fullMs,
        initialElapsedMs: fullMs,
        rivalTimestampsMs: R.rivalPlan ? R.rivalPlan.claims.map((c) => c.foundAtMs) : [],
        onExpire: () => {},
      });
      const settled = expireRound({ skipAutoCommit: true, immediateAssay: true, roundId: R.run.id });
      return settled?.then ? settled : getState();
    }
    const resPlay = beginActivePlay({ skipVeil: true, remainingMs: rel ? undefined : resolvedRemMs, awaitPersist: true });
    return resPlay?.then ? resPlay : getState();
  }

  function startMode(cfg = {}) {
    if (!dictReady) { queuedStart = () => startMode(cfg); ui.setScreen(S.S01_BOOT_LOADING); return dictPromise.then(() => getState()); }
    if ((cfg.mode || 'solo') === 'daily') return openDailyFlow(cfg);
    const prep = prepareBoard(cfg);
    mountRound(prep, { rivalId: cfg.rivalId || 'boone' });
    if (cfg.openPreStartVeil) {
      ui.openPreStartVeil({
        mode: prep.mode, gridSize: prep.gridSize, ruleset: prep.ruleset,
        rivalName: prep.mode === 'rival' ? RIVALS[R.rivalId]?.name : '',
        roundsCompleted: storage.getState().onboarding.roundsCompleted,
      });
      syncLayoutAll({ immediate: true });
      renderer.renderFrame();
      return getState();
    }
    beginActivePlay({ skipVeil: Boolean(cfg.skipVeil) });
    return getState();
  }

  function startPracticeDaily(cfg = {}) {
    if (!dictReady) { queuedStart = () => startPracticeDaily(cfg); ui.setScreen(S.S01_BOOT_LOADING); return dictPromise.then(() => getState()); }
    const localToday = getLocalDateString(clk.epochNow());
    const trayDate = cfg.dateStr || localToday;
    const ruleset = cfg.ruleset === 'classic' ? 'classic' : 'quartz';
    const prep = prepareBoard({ mode: 'daily', ruleset, dailyDate: trayDate, forcedBoard: cfg.forcedBoard });
    if (trayDate !== localToday) prep.synthetic = true;
    mountRound(prep, { isPracticeDaily: true });
    return beginActivePlay({ skipVeil: Boolean(cfg.skipVeil), remainingMs: DAILY_DIG_CONFIG.durationSec * 1000 }) || getState();
  }

  function openDailyFlow(cfg = {}) {
    if (!dictReady) { queuedStart = () => openDailyFlow(cfg); ui.setScreen(S.S01_BOOT_LOADING); return dictPromise.then(() => getState()); }
    if (cfg.isPracticeDaily) return startPracticeDaily(cfg);
    const nowMs = clk.epochNow(), localToday = getLocalDateString(nowMs);
    const trayDate = cfg.dateStr || localToday;
    if (cfg.fromTitle) {
      const prevId = titleDailyId;
      storage.refreshFromDisk();
      if (prevId !== null && titleResumeIds(trayDate, nowMs).dailyId !== prevId) {
        refreshTitle();
        return getState();
      }
    }
    const cp = storage.resolveDailyCheckpointOnLoad(trayDate, nowMs);
    if (!cfg.dateStr && cp.action === 'finalize_stale' && cp.checkpoint) finalizeStaleDaily(cp.checkpoint);
    const ds = storage.getDailyStatus(trayDate);
    const res = cp.action === 'resume' && cp.checkpoint?.startDate === trayDate;
    const exp = cp.action === 'expired_to_assay' && cp.checkpoint?.startDate === trayDate;
    const ruleset = res || exp ? cp.lockedRuleset : (cfg.ruleset === 'classic' ? 'classic' : 'quartz');
    const prep = prepareBoard({ mode: 'daily', ruleset, dailyDate: trayDate, forcedBoard: cfg.forcedBoard });
    if (cfg.dateStr && cfg.dateStr !== localToday) prep.synthetic = true;
    const prac = ds.completed || !storage.canPersist();
    mountRound(prep, {
      isPracticeDaily: prac,
      dailyDeferredStats: (res || exp) ? Boolean(cp.checkpoint.deferredStats) : !prac,
      resumeClaims: res || exp ? cp.checkpoint.claimedPaths : null,
      resumeWords: res || exp ? cp.checkpoint.foundWords : null,
      resumeRejectedClaimWords: res || exp ? cp.checkpoint.rejectedClaimWords : null,
      resumeHadInvalidClaimedPaths: res || exp ? Boolean(cp.checkpoint.hadInvalidClaimedPaths) : false,
      resumeUncertain: res || exp ? Boolean(cp.checkpoint.verificationUncertain) : false,
    });
    if (exp || cfg.openSluice || cfg.skipVeil) {
      return beginActivePlay({ skipVeil:Boolean(cfg.skipVeil), dailyCheckpoint:res || exp ? cp.checkpoint : null,
        remainingMs:res || exp ? cp.checkpoint.remainingMs : DAILY_DIG_CONFIG.durationSec * 1000 }) || getState();
    }
    ui.openPreStartVeil({
      mode: 'daily', gridSize: DAILY_DIG_CONFIG.gridSize, ruleset, dateStr: trayDate,
      dailyInProgress: res ? cp.checkpoint : null, roundsCompleted: storage.getState().onboarding.roundsCompleted, isPracticeDaily: prac,
    });
    syncLayoutAll({ immediate: true });
    renderer.renderFrame();
    return getState();
  }

  function openSluiceFromS06(opt = {}) {
    if (ui.getScreen() !== S.S06_PRE_START_VEILED || !R.board) return getState();
    const s06 = ui.getS06State();
    const targetRuleset = s06.dailyInProgress ? R.board.ruleset : (s06.ruleset === 'classic' ? 'classic' : 'quartz');
    if (R.mode === 'daily' && !R.synthetic && !s06.dailyInProgress && !R.isPracticeDaily &&
        R.dailyDate !== getLocalDateString(clk.epochNow())) {
      return openDailyFlow({ ruleset: targetRuleset, openSluice: true, skipVeil: opt.skipVeil });
    }
    if (targetRuleset !== R.board.ruleset && !s06.dailyInProgress) {
      const prep = prepareBoard({ mode: R.mode, gridSize: R.gridSize, durationSec: R.durationSec, ruleset: targetRuleset, dailyDate: R.dailyDate, seed: R.board.seed });
      prep.synthetic = R.synthetic;
      mountRound(prep, { rivalId: R.rivalId, isPracticeDaily: R.isPracticeDaily });
    }
    return beginActivePlay({ remainingMs: s06.dailyInProgress?.remainingMs, dailyCheckpoint: s06.dailyInProgress,
      skipVeil: Boolean(opt.skipVeil) }) || getState();
  }

  function pauseRound(reason = 'manual') {
    if (enforceDeadline()) return false;
    if (!R.active || ui.getScreen() !== S.S07_ACTIVE_PLAY) return false;
    hideBackNote();
    const isManualPause = reason !== 'visibilitychange' && reason !== 'window_blur';
    const prevEl = doc?.activeElement || null;
    const gridEl = ariaGrid.getElement();
    const wasInGrid = Boolean(gFoc || (gridEl && prevEl && gridEl.contains?.(prevEl)));
    pauseReturnFocus = {
      inGrid: wasInGrid,
      visualIndex: ariaGrid.getFocusedVisualIndex(),
      el: !wasInGrid && prevEl && prevEl !== doc?.body ? prevEl : null,
      id: !wasInGrid && prevEl?.id ? prevEl.id : null,
    };
    R.manualPaused = isManualPause;
    stopHourglassTicker();
    clearGhost(); setRotateNudge(false); clrFoc(); input.abortActiveDrag('pause'); input.setVeiled(true);
    ui.clearHudTimers();
    clearAnnouncements();
    audio.cancelTrayRotate();
    // Finish the accepted turn silently under the lid before rendering the veiled frame.
    rig.snapVeilClosed();
    syncCoverSafetyMask({ forceOpaque: true });
    if (rig.getRotation() !== R.rotation) rig.configure({ rotation: R.rotation });
    invalidateTurnDetents();
    scheduler.pause();
    if (renderer.isTumbling()) {
      if (R.run) R.run.tumbleSettled = true;
      audio.cancelTumble(12, { silent: true });
    }
    renderer.snapVeilClosed({ deferRender: true });
    ariaGrid.stripForVeil({ preserveAssertive: false });
    ui.updateTracePreview({ phase: 'covered', gridSize: R.gridSize, ruleset: R.ruleset });
    if (R.mode === 'daily' && !R.isPracticeDaily) {
      flushCurrentDailyCheckpoint({ paused: isManualPause });
    } else {
      saveCurrentActiveRun(isManualPause);
    }
    ui.openPauseVeil(getPauseSaveContext());
    syncLayoutAll({ immediate: true });
    syncSettingsUi(); audio.suspendForPause(reason);
    ariaGrid.getAnnouncer().announceAssertive('Game paused. Tray veiled.');
    return true;
  }

  function resumeRound(reason = 'manual') {
    if (!R.active || ui.getScreen() !== S.S08_PAUSED_VEILED) return false;
    ui.focus.dismissInlineConfirm('owner_changed');
    R.manualPaused = false;
    hideBackNote();
    clearAnnouncements();
    ui.setScreen(S.S07_ACTIVE_PLAY); rig.openFromPause(); renderer.openFromPause({ deferRender: true }); input.setVeiled(false);
    const ins = input.getState();
    const preservedChain = Array.isArray(ins.chain) ? [...ins.chain] : [];
    const ret = pauseReturnFocus;
    pauseReturnFocus = null;
    const canFocusEl = (el) => Boolean(el && el.isConnected !== false && !el.disabled && !el.hasAttribute?.('hidden'));
    let restoreGridVIdx = -1;
    let restorePreviewFocus = false;
    if (preservedChain.length > 0 && ins.fsmState === 'KEYBOARD_TYPE_ACTIVE' && (!ret?.inGrid || ret?.id === 'btn-pause')) {
      const tip = preservedChain[preservedChain.length - 1];
      const vc = visualCoordsForLogical(tip);
      restoreGridVIdx = vc.row * R.gridSize + vc.col;
      supFoc = false; gFoc = true;
    } else if (preservedChain.length > 0 && ret?.id === 'btn-pause' && canFocusEl($('btn-trace-preview'))) {
      restorePreviewFocus = true;
    } else if (ret?.inGrid) {
      restoreGridVIdx = Number.isInteger(ret.visualIndex) ? ret.visualIndex : ariaGrid.getFocusedVisualIndex();
      supFoc = false; gFoc = true;
    }
    rig.setTraceChain(preservedChain);
    renderer.setState(
      restoreGridVIdx >= 0
        ? { tracePath: preservedChain, focusedVisualIndex: restoreGridVIdx }
        : { tracePath: preservedChain },
      { deferRender: true },
    );
    syncLayoutAll({ immediate: true });
    syncAria();
    if (restoreGridVIdx >= 0) {
      ariaGrid.setFocusedVisualIndex(restoreGridVIdx, { focusDom: true });
    } else if (restorePreviewFocus) {
      $('btn-trace-preview').focus?.({ preventScroll: true });
    } else if (canFocusEl(ret?.el)) {
      ret.el.focus?.({ preventScroll: true });
    } else if (ret?.id && canFocusEl($(ret.id))) {
      $(ret.id).focus?.({ preventScroll: true });
    } else {
      const fb = preservedChain.length > 0 ? $('btn-trace-preview') : $('btn-pause');
      if (canFocusEl(fb)) fb.focus?.({ preventScroll: true });
    }
    scheduler.resume();
    syncHud();
    syncActiveTracePreview();
    if (R.mode === 'daily' && !R.isPracticeDaily) flushCurrentDailyCheckpoint({ paused: false });
    else saveCurrentActiveRun(false);
    startHourglassTicker();
    audio.setMusicState(resolveCurrentPlayMusicState(), currentMusicMeta());
    audio.setAmbience(R.mode === 'relaxed' ? 'relaxed_creek_bed' : 'active_sluice');
    audio.resumeFromPause(reason);
    return true;
  }

  let relaxedConfirmRun = null;
  function hideRelaxedConfirm() {
    relaxedConfirmRun = null;
    $('confirm-relaxed')?.setAttribute('hidden', '');
    $('workbench-rail')?.classList?.remove('has-confirm');
  }
  function showRelaxedConfirm() {
    if (!R.active || R.mode !== 'relaxed' || ui.getScreen() !== S.S07_ACTIVE_PLAY || R.claims.length < RELAXED_CONFIG.minWordsToAssay) return false;
    hideBackNote();
    clearAnnouncements();
    relaxedConfirmRun = R.run;
    const prevEl = doc?.activeElement && doc.activeElement !== doc.body ? doc.activeElement : $('btn-finish-assay');
    const bgEls = [$('hud-top'), $('hud-trace-row'), $('tray-stage'), $('hud-deck'), $('desktop-ledger'), $('hud-hourglass-card')].filter(Boolean);
    $('confirm-relaxed')?.removeAttribute('hidden');
    $('workbench-rail')?.classList?.add('has-confirm');
    ui.focus.openInlineConfirm({
      id: 'relaxed-confirm',
      containerEl: $('confirm-relaxed'),
      backgroundEls: bgEls,
      ownerScreen: S.S07_ACTIVE_PLAY,
      ownerRunId: R.run?.id ?? null,
      returnFocusEl: prevEl,
      returnFocusId: prevEl?.id || 'btn-finish-assay',
      fallbackIds: ['btn-finish-assay'],
      initialFocusEl: $('btn-relaxed-confirm-no'),
      onDismiss: hideRelaxedConfirm,
    });
    return true;
  }

  function handlePauseAction(act, locked = false) {
    if (!locked) {
      const run = R.run;
      return storage.transaction(() => { if (run === R.run) return handlePauseAction(act, true); });
    }
    if (!R.active || ui.getScreen() !== S.S08_PAUSED_VEILED) return;
    if (act === 'leave_unsaved') return returnToTitle();
    if (act === 'daily_save_exit' || act === 'save_exit' || act === 'replace_tray') {
      R.manualPaused = true;
      let ok = false;
      if (R.mode === 'daily') {
        if (!R.isPracticeDaily) ok = Boolean(flushCurrentDailyCheckpoint({ paused: true }));
      } else {
        const parked = storage.getActiveRun();
        if (!R.run.saved && parked && act !== 'replace_tray' && !storage.isNewerVersionBlocked()) {
          R.replacement = parked;
          const prompt = 'Replace your saved tray with this one? Cancel to keep your old save.';
          ariaGrid.getAnnouncer().announceAssertive(prompt);
          return ui.requestPauseAction('replace_tray', { prompt, returnFocusId: 'btn-pause-save-exit' });
        }
        ok = Boolean(saveCurrentActiveRun(true, act === 'replace_tray' ? R.replacement : R.run.saved));
      }
      if (ok) return returnToTitle();
      syncPauseSaveUi();
      const nw = storage.isNewerVersionBlocked();
      const prompt = nw
        ? 'Newer save detected — read-only session won’t overwrite it. Cancel to stay paused, or leave without saving?'
        : R.mode === 'daily'
          ? 'Daily checkpoint could not be saved on this device. Cancel to stay paused or retry Save & Exit, or leave without saving?'
          : storage.getActiveRun()
            ? 'Changes could not be saved — your prior saved tray is still intact. Cancel to resume or retry Save & Exit, or leave without saving?'
            : 'Changes could not be saved on this device. Cancel to resume or retry Save & Exit, or leave without saving?';
      ariaGrid.getAnnouncer().announceAssertive(prompt);
      return ui.requestPauseAction('leave_unsaved', {
        prompt,
        returnFocusId: R.mode === 'daily' ? 'btn-pause-daily-save' : 'btn-pause-save-exit',
      });
    }
    if (act === 'daily_finish_early') expireRound({ skipAutoCommit: true, immediateAssay: true });
    else if (act === 'restart' || act === 'quit') {
      storage.clearActiveRun(R.run.saved);
      if (act === 'restart') replayCurrent();
      else returnToTitle();
    }
  }

  function triggerGlint() {
    if (!R.active || R.mode !== 'relaxed' || ui.getScreen() !== S.S07_ACTIVE_PLAY) return { available: false, reason: 'not_relaxed' };
    clearGhost(); hideBackNote(); audio.cancelSpecimenBonus();
    const res = selectRelaxedGlintTarget(R.board.solved, R.claims, {
      ruleset: R.ruleset, specimenMap: specMap, remainingGlints: R.glintsLeft, activeGlintCube: R.glintCube >= 0 ? R.glintCube : null,
    });
    if (!res.available) {
      if (res.reason === 'all_common_found' || res.reason === 'already_marked') {
        const keepBracket = res.reason === 'already_marked' && R.glintCube >= 0;
        if (input.getState().chain?.length) syncActiveTracePreview();
        else ui.updateTracePreview({ phase: 'empty', gridSize: R.gridSize, ruleset: R.ruleset, glintActive: keepBracket, glintWordLen: keepBracket ? R.glintLen : 0, emptyNotice: res.message });
        syncHud(); ariaGrid.getAnnouncer().announcePolite(res.message);
      }
      return res;
    }
    if (res.consumeCharge) R.glintsLeft = Math.max(0, R.glintsLeft - 1);
    R.glintCube = res.targetCube; R.glintLen = res.length;
    renderer.setState({ glintCellIndex: R.glintCube }); syncHud(); syncAria();
    saveCurrentActiveRun(false);
    syncActiveTracePreview();
    audio.playCue('relaxed_glint', { cube: res.targetCube, remaining: R.glintsLeft });
    ariaGrid.getAnnouncer().announcePolite(res.message);
    return res;
  }

  function expireRound(opt = {}) {
    const run = R.run;
    if (!R.board || !R.active || !run || run.settled || run.cancelled) return;
    if (opt.roundId !== undefined && opt.roundId !== run.id) return;
    run.settled = true;
    pauseReturnFocus = null;
    if (R.mode === 'rival' && R.rivalPlan) {
      R.rivalClaims = Math.max(R.rivalClaims, getRivalClaimsUpTo(R.rivalPlan, scheduler.getElapsedMs()).claimsFiled);
    }
    disarmBackGuard(); hideBackNote(); // a finished round has nothing left to lose, so Back leaves at once
    R.active = false; stopHourglassTicker(); scheduler.stop(); clearGhost(); setRotateNudge(false); ui.focus.dismissInlineConfirm('owner_changed'); hideRelaxedConfirm();
    ui.clearHudTimers();
    audio.cancelSpecimenBonus();
    audio.cancelTrayRotate();
    rig.settleRotation({ silent: true });
    if (rig.getRotation() !== R.rotation) rig.configure({ rotation: R.rotation });
    invalidateTurnDetents();
    if (R.glintCube >= 0) { R.glintCube = -1; renderer.setState({ glintCellIndex: -1 }); }
    const exp = input.onRoundExpire(run.id);
    R.autoBanked = 0;
    if (!opt.skipAutoCommit && exp.autoCommitPath.length && exp.validLength) {
      const cm = commitWord(exp.autoCommitPath, 'auto_commit', { skipVisuals: true, silentReject: true });
      if (cm.accepted && cm.claim) R.autoBanked = cm.claim.totalPoints;
    }
    syncHud({ remainingMs: 0, silent: true });
    const expAt = clk.now();
    audio.cutForSettlement('round_expiry');
    audio.playCue('round_end_resolve', { mode: R.mode, autoBanked: R.autoBanked > 0, autoBankedPoints: R.autoBanked });
    clearAnnouncements();
    ariaGrid.getAnnouncer().announceAssertive(R.autoBanked > 0 ? `Time is up. Auto-banked ${R.autoBanked} points.` : 'Time is up. Assaying sluice.');
    if (opt.immediateAssay || R.mode === 'relaxed') {
      const entered = enterAssay(expAt);
      ui.focus.armExpiryGuard(exp.heldKeysAtExpiry, $('assay-heading'));
      return entered;
    }
    const dwellMs = getMotion() === 'reduced' ? KINEMATICS.EXPIRY_TRANSITION_REDUCED_MS : KINEMATICS.EXPIRY_TRANSITION_MS;
    ui.openExpiryTransition({ autoBankedPoints: R.autoBanked, heldKeys: exp.heldKeysAtExpiry });
    renderer.requestRender(); cancelExpTimer();
    expiryAtMs = expAt;
    expiryTimerId = clk.setTimeout(() => {
      expiryTimerId = null; expiryAtMs = -Infinity;
      if (destroyed || run !== R.run || run.cancelled) return;
      enterAssay(expAt);
    }, dwellMs);
  }

  function verifiedSummary() {
    const s = R.lastDailySummary;
    if (!s) return s;
    if (!s.isPractice && !storage.ownsDailyResult(s.dateStr, R.run.receipt)) {
      s.isPractice = R.isPracticeDaily = true;
      s.dailyStreak = 0;
      const note = $('assay-best-note'), badge = $('assay-mode-badge');
      if (note) note.textContent = 'Practice (Unranked) · This result is no longer verified.';
      if (badge) badge.textContent += ' · Practice';
      ui.setAssayForensicsMeta({ isPracticeDaily:true });
      if (inAssayScreen()) syncAssayBar();
      scores?.refresh();
    } else if (!s.isPractice) {
      const cur = storage.getState().dailyStreak?.current || 0;
      if (cur > 0 && s.dailyStreak !== cur) {
        s.dailyStreak = cur;
        const note = $('assay-best-note');
        if (note && !storage.isNewerVersionBlocked() && storage.isStorageAvailable()) {
          note.textContent = `Official Daily Dig locked · Streak: ${cur} ${cur === 1 ? 'day' : 'days'}`;
          note.hidden = false;
        }
      }
    }
    return s;
  }

  async function handleCopyDailySummary(env = {}) {
    const sm = verifiedSummary();
    if (!sm) return { ok: false, reason: 'no_daily_summary' };
    const run = R.run;
    const isActive = () => !destroyed && R.run === run && ui.getScreen() === S.S10_ASSAY_BEAT1_2_SUMMARY && R.lastDailySummary === sm;
    const nav = env.navigator !== undefined ? env.navigator : (win?.navigator !== undefined ? win.navigator : undefined);
    const res = await specimenUi.copyDailySummary(sm, { ...env, ...(nav !== undefined ? { navigator: nav } : {}), isActive });
    if (res.stale || !isActive()) return { ...res, stale: true };
    if (res.ok) {
      ariaGrid.getAnnouncer().announcePolite('Daily Dig summary copied.', { immediate: true });
    } else {
      ariaGrid.getAnnouncer().announcePolite('Clipboard unavailable. Select the summary below to copy manually, or retry.', { immediate: true });
    }
    return res;
  }

  function finalizeStaleDaily(cp, reserved = false) {
    if (!cp || !dict) return;
    const localToday = getLocalDateString(clk.epochNow());
    if (!cp.startDate || !(cp.startDate < localToday)) return;
    if (!reserved) return storage.reserveDate(cp.startDate, held => held && finalizeStaleDaily(cp,true));
    const fresh = storage.resolveDailyCheckpointOnLoad(localToday, clk.epochNow());
    const targetCp = fresh.action === 'finalize_stale' && fresh.checkpoint?.startDate === cp.startDate
      ? fresh.checkpoint
      : null;
    if (!targetCp) return;
    const sb = generateDailyBoard(dict, cubesData, targetCp.startDate, { ruleset: targetCp.ruleset, specimens: specData });
    const rec = recoverSavedClaims({
      board: sb,
      claimedPaths: targetCp.claimedPaths,
      foundWords: targetCp.foundWords,
      rejectedClaimWords: targetCp.rejectedClaimWords,
      hadInvalidClaimedPaths: targetCp.hadInvalidClaimedPaths,
      priorUncertain: targetCp.verificationUncertain,
      gridSize: sb.gridSize,
      ruleset: targetCp.ruleset,
      dict,
      specimenMap: specMap,
    });
    const rk = evaluateAssayRank(rec.totalPoints, computeCCommon(sb.solved, { gridSize: sb.gridSize, ruleset: targetCp.ruleset }).cCommon, sb.gridSize, DAILY_DIG_CONFIG.durationSec, targetCp.ruleset);
    const receipt = storage.completeDailyRun({
      stale: targetCp,
      startDate: targetCp.startDate,
      ruleset: targetCp.ruleset,
      score: rec.totalPoints,
      rank: rk.currentRank?.id || null,
      words: rec.claims.length,
      specimensFound: rec.awardedSpecimenCards.size,
      isPractice: false,
      verificationUncertain: rec.uncertain,
    });
    if (receipt.savedAsOfficial) {
      if (targetCp.deferredStats) {
        for (const c of rec.claims) {
          storage.recordCareerWord({ word: c.word, bridgeScore: c.isBridge ? c.totalPoints : 0 });
          if (c.specimenCardId) {
            storage.recordSpecimenDiscovery({ cardId: c.specimenCardId, rootWord: c.word, isRelaxed: false });
          }
        }
      }
      ariaGrid.getAnnouncer().announcePolite('Yesterday’s unfinished Daily Dig was finalized with your saved words.');
      if (ui.getScreen() === S.S02_TITLE_BENCH) refreshTitle();
    }
  }

  function enterAssay(expAt, locked = false) {
    const run = R.run;
    if (!run || run.cancelled || run.assayEntered) return getState();
    if (!locked && R.mode === 'daily' && !R.isPracticeDaily) {
      return storage.transaction(() => {
        if (run === R.run && !run.cancelled && !run.assayEntered) enterAssay(expAt,true);
        return getState();
      });
    }
    run.assayEntered = true;
    hideBackNote();
    specimenUi?.resetDailyCopyUi?.();
    let retired;
    if (R.mode !== 'daily') {
      const run = R.run;
      retired = storage.transaction(() => storage.clearActiveRun(run.saved));
    }
    if (R.mode === 'solo' || R.mode === 'relaxed') zeroSpecStreak = R.board.specimenHits === 0 ? zeroSpecStreak + 1 : 0;
    let bestNote = '', dailyResult = null;
    const st = storage.getStatus();
    if (R.mode === 'rival' && R.rivalPlan) {
      R.rivalSettlement = settleRivalMatch(R.claims, R.rivalPlan, { board: R.board, gridSize: R.gridSize, durationSec: R.durationSec, ruleset: R.ruleset, specimenMap: specMap, cCommon: R.cCommon });
      R.rankInfo = R.rivalSettlement.playerAssayRank;
      storage.recordRivalMatch({ rivalId: R.rivalId, outcome: R.rivalSettlement.outcome, margin: R.rivalSettlement.netMargin });
    } else if (R.mode === 'daily') {
      R.rankInfo = evaluateAssayRank(R.score, R.cCommon, R.gridSize, DAILY_DIG_CONFIG.durationSec, R.ruleset);
      const res = R.isPracticeDaily
        ? { savedAsOfficial: false, practiceUnranked: true, bucket: null, streak: storage.getState().dailyStreak, persisted: false }
        : storage.completeDailyRun({ startDate: R.dailyDate, ruleset: R.ruleset, score: R.score, rank: R.rankInfo.currentRank?.id || null, words: R.claims.length, specimensFound: R.awardedSpec.size, isPractice: false, verificationUncertain: Boolean(R.verificationUncertain) });
      dailyResult = res;
      R.run.receipt = res.entry;
      if (res.practiceUnranked) {
        R.isPracticeDaily = true;
        for (const u of R.unlockedSpecs) {
          u.isNew = false;
          u.upgradedSeal = false;
          u.sessionOnly = true;
        }
        bestNote = 'Practice (Unranked) · No official result saved for this play.';
      } else if (res.persisted && res.savedAsOfficial) {
        if (!R.synthetic) {
          for (const c of R.claims) {
            if (!c.statsDeferred) continue;
            storage.recordCareerWord({ word: c.word, bridgeScore: c.isBridge ? c.totalPoints : 0 });
            if (c.specimenCardId) {
              const hadSaved = Boolean(storage.getState().specimens?.[c.specimenCardId]) && !unsavedSpecs.has(c.specimenCardId);
              const disc = storage.recordSpecimenDiscovery({ cardId: c.specimenCardId, rootWord: c.word, isRelaxed: false });
              const durable = Boolean(disc.persisted || storage.getStatus().canPersist);
              if (durable) unsavedSpecs.delete(c.specimenCardId);
              else if (!hadSaved) unsavedSpecs.add(c.specimenCardId);
              const u = R.unlockedSpecs.find((s) => s.cardId === c.specimenCardId);
              if (u) {
                u.isNew = Boolean(u.isNew || disc.isNewCard);
                u.upgradedSeal = Boolean(u.upgradedSeal || disc.upgradedSeal);
                u.sessionOnly = unsavedSpecs.has(c.specimenCardId);
              }
            }
          }
        }
        bestNote = `Official Daily Dig locked · Streak: ${res.streak.current} ${res.streak.current === 1 ? 'day' : 'days'}`;
      }
      R.lastDailySummary = {
        dateStr: R.dailyDate, ruleset: R.ruleset, isPractice: R.isPracticeDaily, score: R.score,
        rank: R.rankInfo.currentRank, rankLabel: R.rankInfo.currentRank?.label || 'Prospector',
        wordCount: R.claims.length, veinWordCount: R.claims.filter((c) => c.veinHits === 1).length,
        bridgeWordCount: R.claims.filter((c) => c.isBridge).length, specimenCount: R.awardedSpec.size,
        dailyStreak: res.streak ? res.streak.current : 0,
      };
    } else if (R.mode === 'relaxed') {
      R.harvestInfo = computeRelaxedHarvest(R.claims, R.board.solved);
      R.rankInfo = evaluateAssayRank(R.score, R.cCommon, R.gridSize, SCORING.defaultDurationSec, R.ruleset);
      storage.recordRelaxedTray({ harvestPct: R.harvestInfo.pct });
      if (st.canPersist) bestNote = `Relaxed Study · ${R.harvestInfo.pct}% Everyday Harvest`;
    } else {
      R.rankInfo = evaluateAssayRank(R.score, R.cCommon, R.gridSize, R.durationSec, R.ruleset);
      const run = R.run;
      const params = { gridSize: R.gridSize, durationSec: R.durationSec, ruleset: R.ruleset, score: R.score, rank: R.rankInfo.currentRank?.id || null, wordCount: R.claims.length };
      const note = `New Personal Best for ${R.gridSize}×${R.gridSize} · ${Math.round(R.durationSec / 60)}m!`;
      const rec = storage.transaction(() => storage.recordSoloRound(params));
      if (rec?.then) rec.then(saved => {
        const el = $('assay-best-note');
        if (!saved.isNewBest || !el || run !== R.run || run.cancelled) return;
        el.textContent = note;
        el.hidden = false;
      });
      else if (rec.isNewBest) bestNote = note;
    }

    if (R.mode !== 'rival') scores?.finish(R,dailyResult);
    R.assayEntries = buildAssayEntries(R, specMap);
    const buried = R.assayEntries.find((e) => e.unearnedSpecimen);
    R.buriedSpec = buried ? { word: buried.word, cardId: buried.specimenCardId, habitatWhisper: cardById.get(buried.specimenCardId)?.habitatWhisper || '' } : null;
    R.filterCube = -1; R.filterLetter = null; R.filterCount = 0; R.assayShowAll = false;

    if (R.mode === 'rival' && !storage.getState().onboarding.rivalRuleSeen) storage.updateOnboarding({ rivalRuleSeen: true });

    let nearMiss = null;
    if (R.mode !== 'relaxed' && R.rankInfo && !R.rankInfo.isCrown && R.rankInfo.nextRank && R.rankInfo.pointsToNext > 0) {
      const need = R.rankInfo.pointsToNext;
      const missedPool = R.assayEntries.filter((e) => e.status === 'missed' || e.status === 'rival');
      if (missedPool.length > 0) {
        const prefPool = R.mode === 'rival'
          ? [...missedPool.filter((e) => e.status === 'missed'), ...missedPool.filter((e) => e.status === 'rival')]
          : missedPool;
        const pick = prefPool.find((e) => e.isBridge && e.grossPoints >= need)
          || prefPool.find((e) => e.veinHits >= 1 && e.grossPoints >= need)
          || prefPool.find((e) => e.isCommon && e.grossPoints >= need)
          || prefPool.find((e) => e.grossPoints >= need)
          || prefPool.find((e) => e.isBridge)
          || prefPool.find((e) => e.isCommon)
          || prefPool[0];
        nearMiss = {
          pointsToNext: need,
          nextRankLabel: R.rankInfo.nextRank.label,
          word: pick.word,
          wordPoints: pick.grossPoints,
          remainingAfter: Math.max(0, need - pick.grossPoints),
          sufficient: pick.grossPoints >= need,
          isBridge: Boolean(pick.isBridge),
          veinHits: pick.veinHits || 0,
          isSpecimen: Boolean(pick.unearnedSpecimen),
          isRivalMode: R.mode === 'rival',
          isRivalWord: pick.status === 'rival',
        };
      }
    }
    R.nearMiss = nearMiss;

    const finds0 = filteredAssay('finds');
    let initList = finds0;
    R.assayTab = 'finds';
    if (!finds0.length && R.assayEntries.length) {
      const near0 = filteredAssay('near');
      R.assayTab = near0.length ? 'near' : 'all';
      initList = near0.length ? near0 : R.assayEntries;
    }
    const autoW = initList.length ? pickCuriosityWord(initList, R.rankInfo) : null;
    const autoPath = autoW ? resolveAssayRoute(autoW, { forSelection: true }).path : [];
    R.assayWord = autoW?.word || null; R.assayPath = [...autoPath];
    if (autoW && initList.findIndex((e) => e.word === autoW.word) >= 120) R.assayShowAll = true;

    clearAnnouncements();
    ui.cancelAllCeremonies();
    rig.cancelAllCeremonies();
    audio.resetBeat1BWave();
    audio.setAmbience('assay_porch');
    audio.setMusicState('STATE_ASSAY_RESOLUTION', { rivalId: null, ruleset: R.ruleset, rebase: true });
    audio.clearPauseState();
    rig.openFromPause();
    renderer.openFromPause();
    rig.startAssayReview({ isRival: R.mode === 'rival', contestedCount: R.rivalSettlement?.contestedCount || 0 });

    const rLbl = R.ruleset === 'classic' ? 'Classic' : 'Quartz';
    const badge = R.mode === 'daily' ? `${R.dailyDate} · ${R.ruleset === 'classic' ? 'Pure Classic' : 'Quartz'}${R.isPracticeDaily ? ' · Practice' : ''}`
      : R.mode === 'relaxed' ? `${R.gridSize}×${R.gridSize} · Relaxed · ${rLbl}`
      : R.mode === 'rival' ? `${R.gridSize}×${R.gridSize} · ${Math.round(R.durationSec / 60)}m · vs ${formatRivalShortName(R.rivalId)}${R.ruleset === 'classic' ? ' · Classic' : ''}`
      : `${R.gridSize}×${R.gridSize} · ${Math.round(R.durationSec / 60)}m · ${rLbl}`;
    const res = ui.openAssay({
      mode: R.mode, ruleset: R.ruleset, rank: R.rankInfo.currentRank || { id: 'unranked', label: 'Prospector', shortLabel: 'Prospector' },
      score: R.score, modeBadge: badge, isPracticeDaily: R.isPracticeDaily, dailyDate: R.dailyDate,
      rankRatio: R.mode === 'relaxed' && R.harvestInfo ? R.harvestInfo.ratio : R.rankInfo.overallProgress,
      rankMetaText: R.mode === 'relaxed' && R.harvestInfo ? `${R.harvestInfo.pct}% of everyday tray words (${R.harvestInfo.foundCommonCount}/${R.harvestInfo.totalCommonCount})` : `${R.rankInfo.pctOfCCommon}% of common tray haul`,
      autoBankedPoints: R.autoBanked, bestNote, nearMiss, rivalSettlement: R.rivalSettlement,
      unlockedSpecimens: R.unlockedSpecs, buriedSpecimen: R.buriedSpec,
      missedCount: R.assayEntries.filter((e) => e.status === 'missed' || e.status === 'rival').length,
      rotation: R.rotation, forensicsTab: R.assayTab, selectedWord: R.assayWord,
      newerVersionBlocked: st.newerVersionBlocked, statelessReadOnly: !st.storageAvailable, expiryAtMs: expAt,
    });
    if (R.unlockedSpecs.length > 0) art.prefetchSpecimenVignettes();
    syncSelectedAssayPath({ instant: false });
    const trayVis = res.initialScreen === S.S11_ASSAY_BEAT3_FORENSICS || ui.getLayout().vpClass !== 'A';
    input.setAssayMode(true); input.setVeiled(!trayVis);

    syncAssayNextDig();
    syncLayoutAll({ immediate: true }); renderAssayList(); syncAria(); renderer.requestRender();
    if (R.assayWord) {
      const r0 = $(`assay-row-${R.assayWord}`);
      r0?.scrollIntoView?.({ block: 'nearest' });
      if (!res.summaryExpanded) r0?.focus?.({ preventScroll: true });
    }
    defs.ensureLoaded().then(() => { if (inAssayScreen() && R.assayWord) renderAssayDefinition(R.assayWord); }).catch(() => {});
    renderAssayDefinition(R.assayWord);
    if (retired?.then) return retired.then(() => getState());
  }

  function resolveNextDigModel() {
    if (!R.board) return null;
    const cls = R.ruleset === 'classic';
    const nowMs = clk.epochNow();
    const todayStr = getLocalDateString(nowMs);
    const dailySt = storage.getDailyStatus(todayStr);
    const dailyEligible = !dailySt.completed && !dailySt.isPracticeOnly && storage.canPersist();
    const sv = storage.getState();
    const rivalRecs = sv.rivals || {};
    const curRivalIdx = RIVAL_IDS.indexOf(R.rivalId);
    const nextTierId = curRivalIdx >= 0 && curRivalIdx + 1 < RIVAL_IDS.length ? RIVAL_IDS[curRivalIdx + 1] : null;
    const nextUndefeatedRival = RIVAL_IDS.find((id) => !((rivalRecs[id]?.wins || 0) > 0)) || null;
    if (R.mode === 'rival' && nextTierId && R.rivalSettlement?.outcome === 'win') {
      const nextOrient = resolveCubeOrientationMode(sv.settings?.cubeOrientation || CUBE_ORIENTATION.defaultMode, {
        mode: 'rival',
        rivalId: nextTierId,
      });
      const orientNote = R.orientationMode === 'aligned' && nextOrient === 'random'
        ? ' Rotated cubes ahead (base-lines mark bottom).'
        : '';
      return {
        kind: 'next_rival',
        text: `Ready for Tier ${RIVALS[nextTierId].tier}: ${RIVALS[nextTierId].name}?${orientNote}`,
        label: 'Next Rival',
        action: () => startMode({ mode: 'rival', rivalId: nextTierId, gridSize: R.gridSize, durationSec: R.durationSec, ruleset: R.ruleset }),
      };
    }
    if (dailyEligible && R.mode !== 'daily') {
      if (dailySt.inProgress && dailySt.checkpoint) {
        const cp = storage.resolveDailyCheckpointOnLoad(todayStr, nowMs);
        if (cp.action === 'resume' || cp.action === 'expired_to_assay') {
          const cpRule = cp.lockedRuleset === 'classic' ? 'classic' : 'quartz';
          return {
            kind: 'resume_daily',
            text: cpRule === 'classic'
              ? 'Resume today’s saved 4×4 Pure Classic Daily Dig.'
              : 'Resume today’s saved 4×4 Daily Dig.',
            label: 'Resume Daily',
            action: () => openDailyFlow({ ruleset: cpRule }),
          };
        }
      }
      return {
        kind: 'daily',
        text: cls ? 'Try today’s shared 4×4 Pure Classic Daily Dig — 1 official shot.' : 'Try today’s shared 4×4 Daily Dig — 1 official shot.',
        label: 'Daily Dig',
        action: () => openDailyFlow({ ruleset: R.ruleset }),
      };
    }
    const hasTried5x5 = ['5x5_120s', '5x5_180s', '5x5_300s'].some(
      (k) => (sv.solo_quartz?.[k]?.roundsPlayed || 0) > 0 || (sv.solo_classic?.[k]?.roundsPlayed || 0) > 0,
    );
    const hasPlayedRival = RIVAL_IDS.some(
      (id) => ((rivalRecs[id]?.wins || 0) + (rivalRecs[id]?.losses || 0) + (rivalRecs[id]?.ties || 0)) > 0,
    );
    const hasPlayedRelaxed = (Number(sv.relaxed?.completedTrays) || 0) > 0;
    const roundsDone = Math.max(0, Number(sv.onboarding?.roundsCompleted) || 0);

    const mkTry5x5 = () => (R.gridSize !== 5 ? {
      kind: 'try_5x5',
      text: cls ? 'Explore 5×5 Pure Classic (4+ letters) for longer words.' : 'Explore 5×5 Big Vein (4+ letters) for deeper bridges.',
      label: 'Try 5×5',
      action: () => startMode({ mode: 'solo', gridSize: 5, durationSec: 180, ruleset: R.ruleset }),
    } : null);
    const mkTryRivals = () => (nextUndefeatedRival && !(R.mode === 'rival' && R.rivalId === nextUndefeatedRival) ? {
      kind: 'try_rivals',
      text: `Face Tier ${RIVALS[nextUndefeatedRival].tier} ${RIVALS[nextUndefeatedRival].name} in ${cls ? 'Pure Classic ' : ''}AI Rivals.`,
      label: 'Try Rivals',
      action: () => startMode({ mode: 'rival', rivalId: nextUndefeatedRival, gridSize: 4, durationSec: 180, ruleset: R.ruleset }),
    } : null);
    const mkRelaxed = () => (R.mode !== 'relaxed' ? {
      kind: 'relaxed',
      text: 'Unwind on an untimed Relaxed study tray with 3 Glints.',
      label: 'Relaxed Tray',
      action: () => startMode({ mode: 'relaxed', gridSize: R.gridSize, ruleset: R.ruleset }),
    } : null);

    let candidates;
    if (!hasTried5x5 && roundsDone <= 2) {
      candidates = [mkTry5x5, mkTryRivals, mkRelaxed];
    } else if (hasTried5x5) {
      candidates = [mkTryRivals, mkRelaxed, mkTry5x5];
    } else if (!hasPlayedRival) {
      candidates = [mkTryRivals, mkRelaxed, mkTry5x5];
    } else if (!hasPlayedRelaxed) {
      candidates = [mkRelaxed, mkTryRivals, mkTry5x5];
    } else {
      const rot = [mkTryRivals, mkRelaxed, mkTry5x5];
      const shift = roundsDone % rot.length;
      candidates = [...rot.slice(shift), ...rot.slice(0, shift)];
    }
    for (const make of candidates) {
      const model = make();
      if (model) return model;
    }
    return {
      kind: 'try_rivals',
      text: 'Challenge Tier 4 Arthur Mercer on a timed tray.',
      label: 'Try Rivals',
      action: () => startMode({ mode: 'rival', rivalId: 'mercer', gridSize: 4, durationSec: 180, ruleset: R.ruleset }),
    };
  }

  function syncAssayNextDig({ refreshStorage = false } = {}) {
    if (!inAssayScreen() || !R.board) return null;
    if (refreshStorage) storage.refreshFromDisk();
    R.nextDig = resolveNextDigModel();
    ui.renderNextDig(R.nextDig);
    return R.nextDig;
  }

  function canAssayCubeFilterNow() {
    const tl = rendererInitialized ? renderer.getLayout() : ui.getLayout().assayTrayLayout;
    const interactiveCubePx = tl && Number.isFinite(tl.projectedMinCubePx)
      ? Math.min(tl.cubeSize, tl.projectedMinCubePx)
      : (tl?.cubeSize || 0);
    return Boolean(tl && interactiveCubePx >= LAYOUT.minAssayInteractiveCubePx);
  }

  function syncAssayFilterCue(wordOverride = R.assayWord) {
    const hint = $('assay-hint-line');
    if (!hint) return;
    const w = normalizeWord(wordOverride);
    const canFilter = canAssayCubeFilterNow();
    hint.setAttribute('data-can-filter', canFilter ? '1' : '0');
    if (R.filterCube >= 0) {
      hint.setAttribute('hidden', '');
      return;
    }
    if (canFilter) {
      const compactCue = Boolean(win && (win.innerHeight <= 600 || (win.innerWidth <= 430 && win.innerHeight <= 760)));
      hint.textContent = (w || compactCue)
        ? 'Tap any tray cube to filter words'
        : 'Tap any word to trace · Tap any tray cube to filter words';
      hint.removeAttribute('hidden');
      return;
    }
    if (!w) {
      hint.textContent = 'Tap any word to trace on the tray & view its meaning';
      hint.removeAttribute('hidden');
    } else {
      hint.setAttribute('hidden', '');
    }
  }

  let wcSpecCard = null;

  function renderAssayDefinition(word, opt = {}) {
    const card = $('assay-def-card');
    const w = normalizeWord(word);
    const lookupLabel = w ? `Lookup ${w}` : 'Lookup word';
    for (const id of ['btn-assay-wordcheck', 'btn-assay-wordcheck-mini']) {
      const b = $(id);
      b?.setAttribute?.('aria-label', lookupLabel);
      b?.setAttribute?.('title', lookupLabel);
    }
    syncAssayFilterCue(w);
    if (!card) return;
    if (!w) {
      card.setAttribute('hidden', '');
      return;
    }
    card.removeAttribute('hidden');
    if ($('assay-def-word')) $('assay-def-word').textContent = w;
    const badgeEl = $('assay-def-badge');
    const bodyEl = $('assay-def-body');
    const entry = R.assayEntries.find((e) => e.word === w) || null;
    const isSpec = Boolean(specMap && specMap.has(w));
    if (badgeEl) {
      badgeEl.setAttribute('data-spec', isSpec ? '1' : '0');
      if (entry) {
        const view = resolveAssayRoute(entry, { forSelection: true });
        const rLbl = view.exploratory ? `Route +${view.grossPoints} · Rival +${entry.rivalPoints ?? view.grossPoints}` : `Rival +${entry.rivalPoints ?? view.grossPoints}`;
        const stLbl = entry.status === 'claimed' ? `Claimed +${entry.points}` : entry.status === 'contested' ? `Contested ✕ 0 (${entry.grossPoints} gross)` : entry.status === 'rival' ? rLbl : `Missed · +${view.grossPoints}`;
        badgeEl.textContent = entry.spentSpecimen ? `✦ Card Banked · +${view.grossPoints}` : isSpec ? `✦ Specimen · ${stLbl}` : stLbl;
      } else {
        badgeEl.textContent = isSpec ? '✦ Specimen' : w.length >= 4 ? 'Valid · 4×4 & 5×5' : 'Valid · 4×4 only';
      }
    }
    if (!bodyEl) return;
    const hadNoteFocus = Boolean(doc?.activeElement?.id === 'btn-assay-def-note' && bodyEl.contains?.(doc.activeElement));
    const hadRetryFocus = Boolean(doc?.activeElement?.id === 'btn-assay-defs-retry' && bodyEl.contains?.(doc.activeElement));
    const specCard = isSpec ? cardById.get(specMap.get(w)) : null;
    const specEarned = Boolean(specCard && (R.awardedSpec.has(specCard.id) || R.unlockedSpecs.some((s) => s.cardId === specCard.id)));
    const makeSpecFieldNoteBtn = () => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-assay-def-note';
      btn.className = 'assay-def-card__spec assay-def-card__spec-btn';
      btn.setAttribute('data-card-id', specCard.id);
      btn.setAttribute('data-tray-id', specCard.trayId);
      btn.setAttribute('aria-label', `Open ${specCard.title} (${specCard.id}) Field Note in Specimen Case`);
      btn.textContent = `Field Note · ${specCard.title}`;
      btn.addEventListener('click', () => {
        audio.playCue('ui_click', { id: 'btn-assay-def-note' });
        specimenUi.render({ trayId: specCard.trayId, expandCardId: specCard.id });
        art.prefetchSpecimenVignettes();
        ui.openSpecimenCase({
          returnFocusId: 'btn-assay-def-note',
          initialFocusId: `spec-toggle-${specCard.id}`,
          rotation: R.rotation,
        });
      });
      return btn;
    };
    const makeDefsRetryBtn = () => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-assay-defs-retry';
      btn.className = 'btn btn--secondary btn--compact assay-def-card__retry';
      btn.setAttribute('aria-label', 'Retry loading offline definitions');
      const surf = doc.createElement('span');
      surf.className = 'btn__surface';
      surf.textContent = 'Retry';
      btn.appendChild(surf);
      btn.addEventListener('click', () => {
        audio.playCue('ui_click', { id: 'btn-assay-defs-retry' });
        renderAssayDefinition(w, { forceRetry: true });
      });
      return btn;
    };
    const mkText = (s) => (typeof doc.createTextNode === 'function' ? doc.createTextNode(s) : Object.assign(doc.createElement('span'), { textContent: s }));
    const renderBodyNodes = (buildGloss, { showRetry = false } = {}) => {
      if (bodyEl.replaceChildren) bodyEl.replaceChildren(); else bodyEl.textContent = '';
      const glossEl = doc.createElement('p');
      glossEl.className = 'assay-def-card__gloss';
      buildGloss(glossEl);
      bodyEl.appendChild(glossEl);
      let nb = null;
      let rb = null;
      if (showRetry || specEarned) {
        const actions = doc.createElement('div');
        actions.className = 'assay-def-card__actions';
        if (showRetry) {
          rb = makeDefsRetryBtn();
          actions.appendChild(rb);
        }
        if (specEarned) {
          nb = makeSpecFieldNoteBtn();
          actions.appendChild(nb);
        }
        bodyEl.appendChild(actions);
      }
      if (hadNoteFocus && nb) nb.focus?.({ preventScroll: true });
      else if (hadRetryFocus && rb) rb.focus?.({ preventScroll: true });
    };
    const renderDefsLoadError = () => {
      if (doc?.createElement) {
        renderBodyNodes((g) => g.appendChild(mkText('Offline definitions could not be loaded.')), { showRetry: true });
      } else {
        bodyEl.textContent = 'Offline definitions could not be loaded — Retry.';
      }
    };
    if (!defs.isReady()) {
      const forceRetry = Boolean(opt?.forceRetry);
      if (!forceRetry && defs.getError() && !defs.isLoading()) {
        renderDefsLoadError();
        return;
      }
      if (doc?.createElement) {
        renderBodyNodes((g) => g.appendChild(mkText('Loading offline meaning…')));
      } else {
        bodyEl.textContent = 'Loading offline meaning…';
      }
      defs.ensureLoaded({ forceRetry }).then(() => {
        if (inAssayScreen() && R.assayWord === w) renderAssayDefinition(w);
      }).catch(() => {
        if (inAssayScreen() && R.assayWord === w && bodyEl && !defs.isReady()) {
          renderDefsLoadError();
        }
      });
      return;
    }
    const def = defs.lookup(w);
    const senses = def?.senses?.length ? orderContextualSenses(w, def.senses, { isSpecimen: isSpec, lemma: def.lemma }) : [];
    if (senses.length > 0) {
      const s0 = senses[0];
      if (doc?.createElement) {
        renderBodyNodes((g) => {
          const pos = doc.createElement('span');
          pos.className = 'assay-def-card__pos';
          pos.textContent = s0.pos;
          g.appendChild(pos);
          const prefix = def.inflectionNote ? `(${def.inflectionNote}) ` : '';
          g.appendChild(mkText(`${prefix}${s0.gloss}`));
        });
      } else {
        const spPrefix = specEarned ? `Field Note: ${specCard.title} — ` : '';
        bodyEl.textContent = `${spPrefix}${s0.pos}. ${s0.gloss}`;
      }
    } else if (doc?.createElement) {
      renderBodyNodes((g) => g.appendChild(mkText('Valid word in Quartz Scramble’s word list.')));
    } else {
      bodyEl.textContent = specEarned ? `Field Note: ${specCard.title} — Valid word in Quartz Scramble’s word list.` : 'Valid word in Quartz Scramble’s word list.';
    }
  }

  function renderWordCheckResult(res, loadingDefs = false, defsError = false) {
    if ($('wc-result-word')) $('wc-result-word').textContent = res.word || 'Ready';
    const badge = $('wc-result-badge');
    if (badge) {
      badge.setAttribute('data-status', res.status || 'empty');
      badge.textContent = res.verdictLabel || '';
    }
    const specBadge = $('wc-result-spec');
    if (specBadge) {
      if (res.isSpecimen) specBadge.removeAttribute('hidden');
      else specBadge.setAttribute('hidden', '');
    }
    if ($('wc-result-detail')) $('wc-result-detail').textContent = res.verdictDetail || '';
    const infEl = $('wc-result-inflect');
    if (infEl) {
      if (res.inflectionNote) {
        infEl.textContent = `Form note: ${res.inflectionNote}`;
        infEl.removeAttribute('hidden');
      } else {
        infEl.textContent = '';
        infEl.setAttribute('hidden', '');
      }
    }
    const actWrap = $('wc-result-actions');
    const noteBtn = $('btn-wc-spec-note');
    const noteLbl = $('btn-wc-spec-note-label');
    const specCardId = res.isSpecimen && res.word ? specMap?.get(res.word) : null;
    const specCard = specCardId ? cardById.get(specCardId) : null;
    const svSpec = storage.getState().specimens || {};
    const sessionPreviews = getSessionSpecimenPreviews();
    const specAccessible = Boolean(res.viable && specCard && (svSpec[specCard.id] || sessionPreviews?.[specCard.id]));
    wcSpecCard = specAccessible ? specCard : null;
    if (actWrap && noteBtn) {
      if (specAccessible) {
        noteBtn.setAttribute('data-card-id', specCard.id);
        noteBtn.setAttribute('data-tray-id', specCard.trayId);
        noteBtn.setAttribute('aria-label', `Open ${specCard.title} (${specCard.id}) Field Note in Specimen Case`);
        const lblText = `Open Field Note in Case · ${specCard.title}`;
        if (noteLbl) noteLbl.textContent = lblText;
        else noteBtn.textContent = lblText;
        actWrap.removeAttribute('hidden');
      } else {
        noteBtn.removeAttribute('data-card-id');
        noteBtn.removeAttribute('data-tray-id');
        actWrap.setAttribute('hidden', '');
      }
    }
    const ul = $('wc-result-senses');
    if (!ul) return;
    if (ul.replaceChildren) ul.replaceChildren(); else ul.textContent = '';
    if (!res.viable) {
      ul.setAttribute('hidden', '');
      return;
    }
    if (loadingDefs && (!res.senses || !res.senses.length)) {
      if (doc?.createElement) {
        const li = doc.createElement('li');
        li.className = 'wc-sense';
        li.textContent = 'Loading offline definition…';
        ul.appendChild(li);
      }
      ul.removeAttribute('hidden');
      return;
    }
    if (!defs.isReady() && (!res.senses || !res.senses.length)) {
      if (doc?.createElement) {
        const li = doc.createElement('li');
        li.className = 'wc-sense wc-sense--error';
        const msg = doc.createElement('span');
        msg.className = 'wc-sense__err-text';
        msg.textContent = defsError || defs.getError()
          ? 'Offline definitions could not be loaded.'
          : 'Offline definitions are not loaded yet.';
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.id = 'btn-wc-defs-retry';
        btn.className = 'btn btn--secondary btn--compact wc-sense__retry';
        btn.setAttribute('aria-label', 'Retry loading offline definitions');
        const surf = doc.createElement('span');
        surf.className = 'btn__surface';
        surf.textContent = 'Retry';
        btn.appendChild(surf);
        btn.addEventListener('click', () => {
          audio.playCue('ui_click', { id: 'btn-wc-defs-retry' });
          const curVal = $('wc-input') ? $('wc-input').value : (res.word || '');
          runWordCheck(curVal, { forceRetry: true });
        });
        li.appendChild(msg);
        li.appendChild(btn);
        ul.appendChild(li);
      }
      ul.removeAttribute('hidden');
      return;
    }
    if (res.senses && res.senses.length > 0 && doc?.createElement) {
      for (const s of res.senses) {
        const li = doc.createElement('li');
        li.className = 'wc-sense';
        const pos = doc.createElement('span');
        pos.className = 'wc-sense__pos';
        pos.textContent = s.pos;
        const txtNode = doc.createElement('span');
        txtNode.textContent = s.gloss;
        li.appendChild(pos);
        li.appendChild(txtNode);
        ul.appendChild(li);
      }
      ul.removeAttribute('hidden');
    } else if (doc?.createElement) {
      const li = doc.createElement('li');
      li.className = 'wc-sense';
      li.textContent = 'Counts as a valid word (no short offline definition available for this entry).';
      ul.appendChild(li);
      ul.removeAttribute('hidden');
    }
  }

  function runWordCheck(rawQuery, opt = {}) {
    const res = defs.checkWord(rawQuery, { dict, specimenMap: specMap });
    const forceRetry = Boolean(opt?.forceRetry);
    const needDefs = res.viable && !defs.isReady();
    if (needDefs && !forceRetry && defs.getError() && !defs.isLoading()) {
      renderWordCheckResult(res, false, true);
      return res;
    }
    renderWordCheckResult(res, needDefs, false);
    if (needDefs) {
      defs.ensureLoaded({ forceRetry }).then(() => {
        if (ui.getScreen() === S.S13_WORD_CHECK) {
          const curVal = $('wc-input') ? $('wc-input').value : rawQuery;
          renderWordCheckResult(defs.checkWord(curVal, { dict, specimenMap: specMap }), false, false);
        }
      }).catch(() => {
        if (ui.getScreen() === S.S13_WORD_CHECK && !defs.isReady()) {
          const curVal = $('wc-input') ? $('wc-input').value : rawQuery;
          renderWordCheckResult(defs.checkWord(curVal, { dict, specimenMap: specMap }), false, true);
        }
      });
    }
    return res;
  }

  function openWordCheckSheet(prefillWord = '', opt = {}) {
    const scr = ui.getScreen();
    if ((scr === S.S07_ACTIVE_PLAY || scr === S.S08_PAUSED_VEILED) && R.mode !== 'relaxed') {
      return { opened: false, reason: 'locked_during_timed_round' };
    }
    ui.openWordCheck({ ...opt, rotation: R.rotation });
    if (!defs.isReady() && !defs.getError()) {
      defs.ensureLoaded().catch(() => {});
    }
    const inp = $('wc-input');
    const initial = normalizeWord(prefillWord);
    if (inp) inp.value = initial;
    const res = runWordCheck(initial);
    return { opened: true, result: res };
  }

  function clearAssaySelection() {
    R.assayWord = null; R.assayPath = [];
    ui.setAssayForensicsMeta({ selectedWord: null, forensicsTab: R.assayTab });
    rig.startAssayPathCascade([]); renderer.setState({ assayPath: [], assayPathIsSpecimen: false });
    renderAssayDefinition(null); syncAria(); renderer.requestRender();
  }

  let fcKey = '', fcMap = null;
  function resolveAssayRoute(e, { forSelection = false } = {}) {
    const mk = (p, g, v, b, ex = false) => ({ path: p, grossPoints: g, veinHits: v, isBridge: b, exploratory: ex });
    if (!e) return mk([], 0, 0, false);
    if ((e.status === 'claimed' || e.status === 'contested') && e.path?.length) return mk([...e.path], e.grossPoints, e.veinHits, e.isBridge);
    if (e.status === 'rival' && e.rivalPath?.length && (R.filterCube < 0 || e.rivalPath.includes(R.filterCube))) return mk([...e.rivalPath], e.grossPoints, e.rivalVeinHits, e.rivalIsBridge);
    if (R.filterCube >= 0 && R.board) {
      const k = `${R.run?.id || 0}:${R.filterCube}:${R.rotation}`;
      if (fcKey !== k) { fcKey = k; fcMap = new Map(); }
      const h0 = fcMap.get(e.word);
      if (h0) return h0;
      const h = findWordPaths(R.board.faces, e.word, { gridSize: R.gridSize, veinIndices: R.board.veinIndices, ruleset: R.ruleset, rotation: R.rotation, mustInclude: R.filterCube })[0];
      if (!h) return mk([], 0, 0, false);
      const sc = scoreWord({ word: e.word, veinHits: h.veinHits, gridSize: R.gridSize, ruleset: R.ruleset, specimenCardId: e.specimenCardId, awardedSpecimenCards: R.awardedSpec });
      const out = mk([...h.path], sc.totalPoints, sc.veinHits, sc.isBridge, e.status === 'rival');
      fcMap.set(e.word, out);
      return out;
    }
    const b = forSelection && R.board ? findBestPathForWord(R.board.faces, e.word, { gridSize: R.gridSize, veinIndices: R.board.veinIndices, ruleset: R.ruleset, rotation: R.rotation }) : null;
    return mk([...(b ? b.path : e.path)], e.grossPoints, e.veinHits, e.isBridge);
  }

  function filteredAssay(tab = R.assayTab) {
    let ls = R.assayEntries;
    const fc = R.filterCube >= 0;
    if (fc) { const bit = 1 << R.filterCube; ls = ls.filter((e) => (e.unionMask & bit) !== 0 && resolveAssayRoute(e).path.length > 0); }
    const vOf = (e) => (fc ? resolveAssayRoute(e) : e);
    if (tab === 'finds') return filterFindsAssayEntries(ls);
    if (tab === 'near') {
      const roots = new Set(R.claims.map((c) => rootStem(c.word)));
      const need = R.rankInfo && !R.rankInfo.isCrown ? R.rankInfo.pointsToNext : 0;
      const nmWord = R.nearMiss?.word || null;
      const near = ls.filter((e) => (e.status === 'missed' || e.status === 'rival') && (e.word === nmWord || roots.has(rootStem(e.word)) || (need > 0 && e.isCommon && vOf(e).grossPoints >= need) || e.unearnedSpecimen));
      return near.length || fc ? near : ls.filter((e) => (e.status === 'missed' || e.status === 'rival') && e.isCommon).slice(0, 30);
    }
    if (tab === 'veins') return R.ruleset === 'classic' ? [] : ls.filter((e) => { const v = vOf(e); return v.isBridge || v.veinHits >= 1; });
    return ls;
  }

  function renderAssayList({ resync = false } = {}) {
    const box = $('assay-word-list');
    for (const b of $('assay-tabs')?.querySelectorAll?.('[role="tab"]') || []) {
      const on = b.getAttribute('data-tab') === R.assayTab;
      b.setAttribute('aria-selected', on ? 'true' : 'false'); b.setAttribute('tabindex', on ? '0' : '-1');
    }
    if (!box || !doc?.createElement) return;
    const prevFocused = doc?.activeElement || null;
    const hadFocusInList = Boolean(prevFocused && box.contains?.(prevFocused));
    const prevFocusedId = hadFocusInList ? (prevFocused.id || '') : '';
    const prevFocusedWord = hadFocusInList ? (prevFocused.getAttribute?.('data-word') || null) : null;
    const prevScrollTop = box.scrollTop || 0;
    if (box.replaceChildren) box.replaceChildren(); else box.textContent = '';
    const items = filteredAssay();
    if (R.filterCube >= 0) { R.filterCount = items.length; ui.setAssayForensicsMeta({ filterLetter: R.filterLetter, filterCount: R.filterCount }); syncAssayBar(); }
    if (!items.length) {
      if (R.assayWord || R.assayPath.length) clearAssaySelection();
      const emp = doc.createElement('div');
      emp.className = 'assay-empty-state';
      emp.setAttribute('role', 'status');
      const p = doc.createElement('p');
      p.className = 'assay-empty-state__text';
      const empDest = R.assayTab === 'finds' && filteredAssay('near').length > 0 ? 'near' : 'all';
      p.textContent = R.filterCube >= 0
        ? 'No words in this tab use that cube — clear filter or check All.'
        : R.assayTab === 'veins' && R.ruleset === 'classic'
          ? 'Pure Classic uses 1× clear quartz — no Glowing Veins on this tray.'
          : R.assayTab === 'finds'
            ? (R.ruleset === 'classic' ? 'No finds claimed yet — check Near or All to trace words on this tray.' : 'No finds claimed yet — check Near or Veins to trace high-value words on this tray.')
            : 'No matching words in this tab — check All tray words.';
      const go = doc.createElement('button');
      go.id = R.filterCube >= 0 ? 'btn-assay-empty-clear' : empDest === 'near' ? 'btn-assay-empty-near' : 'btn-assay-empty-all';
      go.type = 'button';
      go.className = 'btn btn--secondary btn--mini';
      const surf = doc.createElement('span');
      surf.className = 'btn__surface';
      surf.textContent = R.filterCube >= 0 ? 'Clear Filter' : empDest === 'near' ? (R.ruleset === 'classic' ? 'Check Near' : 'Check Near & Veins') : 'Check All Words';
      go.appendChild(surf);
      go.addEventListener('focus', () => go.scrollIntoView?.({ block: 'nearest' }));
      go.addEventListener('click', () => {
        audio.playCue('ui_click', { id: go.id });
        const focused = doc.activeElement === go;
        if (R.filterCube >= 0) {
          clearCubeFilter();
          if (focused) $(`ftab-${R.assayTab}`)?.focus?.({ preventScroll: true });
        } else {
          selectAssayTab(empDest);
          if (focused) $(`ftab-${empDest}`)?.focus?.({ preventScroll: true });
        }
      });
      emp.appendChild(go);
      emp.appendChild(p);
      box.appendChild(emp);
      if (hadFocusInList) go.focus?.({ preventScroll: true });
      return;
    }
    const PAGE_LIMIT = 120;
    let selIdx = R.assayWord ? items.findIndex((e) => e.word === R.assayWord) : -1;
    if (resync && selIdx >= PAGE_LIMIT) R.assayShowAll = true;
    const inPage = selIdx >= 0 && (R.assayShowAll || selIdx < PAGE_LIMIT);
    const target = inPage ? items[selIdx] : items[0];
    const selView = resolveAssayRoute(target, { forSelection: true });
    const sameSel = R.assayWord === target.word && selView.path.length === R.assayPath.length && selView.path.every((v, i) => v === R.assayPath[i]);
    R.assayWord = target.word;
    const onS11 = ui.getScreen() === S.S11_ASSAY_BEAT3_FORENSICS;
    if (onS11) {
      R.assayPath = [...selView.path];
      if (!sameSel || resync) {
        ui.setAssayForensicsMeta({ selectedWord: target.word, forensicsTab: R.assayTab, assayShowAll: R.assayShowAll });
        rig.setAssayTrayDimmed?.(true);
        rig.startAssayPathCascade(selView.path, { isSpecimen: target.isSpecimen });
        renderer.setState({ assayPath: selView.path, assayPathIsSpecimen: target.isSpecimen, isAssay: true });
        syncAria(); renderAssayDefinition(target.word); renderer.requestRender();
      }
    } else {
      R.assayPath = [];
      if (!sameSel || resync) {
        ui.setAssayForensicsMeta({ selectedWord: target.word, forensicsTab: R.assayTab, assayShowAll: R.assayShowAll });
        renderAssayDefinition(target.word);
      }
    }
    const shown = R.assayShowAll || items.length <= PAGE_LIMIT ? items : items.slice(0, PAGE_LIMIT);
    for (const it of shown) {
      const btn = doc.createElement('button'); btn.type = 'button';
      btn.id = `assay-row-${it.word}`;
      const isBuriedSpec = Boolean(it.unearnedSpecimen);
      const isClaimedSpec = it.isSpecimen && it.status === 'claimed';
      const isEarnedSpec = Boolean(it.specimenBonusAwarded);
      btn.className = it.status === 'contested'
        ? 'assay-word-row assay-word-row--contested'
        : isClaimedSpec
          ? 'assay-word-row assay-word-row--specimen-claimed'
          : isBuriedSpec
            ? 'assay-word-row assay-word-row--specimen-buried'
            : 'assay-word-row';
      btn.setAttribute('data-word', it.word); btn.setAttribute('data-status', it.status);
      if (it.word === R.assayWord) btn.setAttribute('aria-current', 'true');
      const lead = doc.createElement('span'); lead.className = 'assay-word-row__lead';
      const mark = doc.createElement('span'); mark.className = 'choice-mark choice-mark--inspect'; mark.setAttribute('data-marker', 'inspect-caret'); mark.setAttribute('aria-hidden', 'true');
      const ws = doc.createElement('span'); ws.className = 'assay-word-row__word';
      ws.textContent = isClaimedSpec && isEarnedSpec ? `✦ ${it.word}` : it.word;
      lead.appendChild(mark); lead.appendChild(ws);
      const ms = doc.createElement('span'); ms.className = 'assay-word-row__meta';
      const sbTxt = isClaimedSpec ? 'Claimed' : (it.status === 'contested' && it.isSpecimen) ? '✦ Kept' : it.spentSpecimen ? 'Card Banked' : isBuriedSpec ? 'Buried · Claim Live' : '';
      if (sbTxt) {
        const sb = doc.createElement('span');
        sb.className = `assay-spec-badge assay-spec-badge--${isBuriedSpec && !it.spentSpecimen && !isClaimedSpec && it.status !== 'contested' ? 'buried' : 'claimed'}`;
        sb.textContent = sbTxt;
        ms.appendChild(sb);
      }
      const isRiv = it.status === 'rival';
      const view = R.filterCube >= 0 && (it.status === 'missed' || isRiv) ? resolveAssayRoute(it) : it;
      const vh = isRiv && !view.exploratory ? it.rivalVeinHits : view.veinHits;
      const br = isRiv && !view.exploratory ? it.rivalIsBridge : view.isBridge;
      const tags = [];
      if (br) tags.push('3×'); else if (vh === 1) tags.push('2×');
      const rTxt = `Rival +${it.rivalPoints ?? view.grossPoints}`;
      tags.push(it.status === 'claimed' ? `+${it.points}` : it.status === 'contested' ? `✕ 0 (${it.grossPoints} gross)` : isRiv ? (view.exploratory ? `(${view.grossPoints}) · ${rTxt}` : rTxt) : `(${view.grossPoints})`);
      const ptsSpan = doc.createElement('span');
      ptsSpan.textContent = tags.join(' · ');
      ms.appendChild(ptsSpan);
      btn.appendChild(lead); btn.appendChild(ms);
      btn.addEventListener('click', () => selectAssayWord(it.word));
      box.appendChild(btn);
    }
    if (!R.assayShowAll && items.length > PAGE_LIMIT) {
      const more = doc.createElement('button');
      more.id = 'btn-assay-show-all';
      more.type = 'button';
      more.className = 'btn btn--secondary btn--compact assay-show-all-btn';
      const surf = doc.createElement('span');
      surf.className = 'btn__surface';
      surf.textContent = `Showing ${PAGE_LIMIT} of ${items.length} words — Show All`;
      more.appendChild(surf);
      more.addEventListener('click', () => {
        audio.playCue('ui_click', { id: 'btn-assay-show-all' });
        const focused = doc.activeElement === more;
        R.assayShowAll = true;
        ui.setAssayForensicsMeta({ assayShowAll: true });
        renderAssayList();
        if (focused) {
          const next = box.children[PAGE_LIMIT];
          next?.focus?.({ preventScroll: true });
          next?.scrollIntoView?.({ block: 'center' });
        }
      });
      box.appendChild(more);
    }
    box.scrollTop = prevScrollTop;
    if (hadFocusInList && prevFocusedId !== 'btn-assay-show-all') {
      const prevCand = prevFocusedWord ? $(`assay-row-${prevFocusedWord}`) : null;
      const selCand = R.assayWord ? $(`assay-row-${R.assayWord}`) : null;
      const targetFocus = (prevCand && box.contains?.(prevCand) ? prevCand : null)
        || (selCand && box.contains?.(selCand) ? selCand : null)
        || box.children[0];
      targetFocus?.focus?.({ preventScroll: true });
    }
  }

  function selectAssayWord(raw, { announce = true, announcePrefix = '' } = {}) {
    const entry = R.assayEntries.find((e) => e.word === normalizeWord(raw));
    if (!entry) return null;
    R.assayWord = entry.word;
    if (!R.assayShowAll && filteredAssay().findIndex((e) => e.word === entry.word) >= 120) {
      R.assayShowAll = true;
      renderAssayList();
    }
    ui.setAssayForensicsMeta({ selectedWord: entry.word, forensicsTab: R.assayTab, assayShowAll: R.assayShowAll });
    const view = resolveAssayRoute(entry, { forSelection: true });
    const path = view.path;
    R.assayPath = [...path];
    rig.setAssayTrayDimmed?.(true);
    rig.startAssayPathCascade(path, { isSpecimen: entry.isSpecimen });
    renderer.setState({ assayPath: path, assayPathIsSpecimen: entry.isSpecimen, isAssay: true }); renderer.requestRender();
    audio.playCue('assay_path_ripple', { word: entry.word, isSpecimen: entry.isSpecimen });
    syncAria();
    let activeRow = null;
    for (const row of $('assay-word-list')?.querySelectorAll?.('[data-word]') || []) {
      if (row.getAttribute('data-word') === entry.word) {
        row.setAttribute('aria-current', 'true');
        activeRow = row;
      } else {
        row.removeAttribute('aria-current');
      }
    }
    activeRow?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    renderAssayDefinition(entry.word);
    if (announce && inAssayScreen()) {
      const stTxt = entry.status === 'claimed'
        ? `Claimed +${entry.points}`
        : entry.status === 'contested'
          ? `Contested, 0 points (${entry.grossPoints} gross)`
          : entry.status === 'rival'
            ? `Rival +${entry.rivalPoints ?? view.grossPoints}`
            : `Missed +${view.grossPoints}`;
      const multTxt = R.ruleset !== 'classic'
        ? (view.isBridge ? '3x Vein Bridge' : view.veinHits >= 1 ? '2x Quartz Vein' : '')
        : '';
      const stepsTxt = path.length > 0 ? `${path.length} ${path.length === 1 ? 'step' : 'steps'}` : '';
      const msg = [announcePrefix, entry.word, stTxt, multTxt, stepsTxt].filter(Boolean).join(', ');
      ariaGrid.getAnnouncer().announcePolite(`${msg}.`);
    }
    return { word: entry.word, path, isSpecimen: entry.isSpecimen };
  }

  function openAssayTarget({ word, tab = 'near', focusRow = true } = {}) {
    const w = normalizeWord(word);
    const entry = w ? R.assayEntries.find((e) => e.word === w) : null;
    if (!entry) {
      ui.toggleAssayView(S.S11_ASSAY_BEAT3_FORENSICS);
      if (tab) selectAssayTab(tab);
      return null;
    }
    let destTab = ['finds', 'near', 'veins', 'all'].includes(tab) ? tab : 'all';
    const needMin = tab === 'near' && R.nearMiss?.word === entry.word ? R.nearMiss.wordPoints : 0;
    let clearedFilterPrefix = '';
    if (R.filterCube >= 0 && ((entry.unionMask & (1 << R.filterCube)) === 0 || (needMin > 0 && resolveAssayRoute(entry).grossPoints < needMin) || !filteredAssay(destTab).some((e) => e.word === entry.word))) {
      clearCubeFilter({ announce: false });
      clearedFilterPrefix = `Cube filter cleared to show`;
    }
    const prevTab = R.assayTab;
    if (!filteredAssay(destTab).some((e) => e.word === entry.word)) destTab = 'all';
    const destItems = filteredAssay(destTab);
    const idx = destItems.findIndex((e) => e.word === entry.word);
    R.assayTab = destTab;
    R.assayWord = entry.word;
    if (idx >= 120) R.assayShowAll = true;
    ui.setAssayForensicsMeta({ forensicsTab: destTab, selectedWord: entry.word, assayShowAll: R.assayShowAll });
    ui.toggleAssayView(S.S11_ASSAY_BEAT3_FORENSICS, { preserveFocus: Boolean(focusRow) });
    if (prevTab !== destTab) { const ls = $('assay-word-list'); if (ls) ls.scrollTop = 0; }
    renderAssayList();
    const sel = selectAssayWord(entry.word, { announcePrefix: clearedFilterPrefix });
    if (focusRow) {
      const row = $(`assay-row-${entry.word}`);
      row?.scrollIntoView?.({ block: 'nearest' });
      row?.focus?.({ preventScroll: true });
    }
    return sel;
  }

  function selectAssayTab(tab) {
    if (!['finds', 'near', 'veins', 'all'].includes(tab)) return R.assayTab;
    if (R.assayTab !== tab) { const ls = $('assay-word-list'); if (ls) ls.scrollTop = 0; }
    R.assayTab = tab; R.assayShowAll = false; ui.setAssayForensicsMeta({ forensicsTab: tab, assayShowAll: false }); renderAssayList(); return tab;
  }

  // NK-08 Dimmed-Cube Filter strictly gated to projected min cube size >= 44px (CD-WF2-08, ERR-03)
  function toggleCubeFilter(idx) {
    const tl = renderer.getLayout();
    const interactiveCubePx = tl && Number.isFinite(tl.projectedMinCubePx)
      ? Math.min(tl.cubeSize, tl.projectedMinCubePx)
      : (tl?.cubeSize || 0);
    if (!tl || interactiveCubePx < LAYOUT.minAssayInteractiveCubePx) {
      return { applied: false, reason: 'below_44px', cubeSize: interactiveCubePx };
    }
    if (!R.board || !Number.isInteger(idx) || idx < 0 || idx >= R.board.faces.length) return { applied: false, reason: 'invalid_cube' };
    if (R.filterCube === idx) return clearCubeFilter();
    R.filterCube = idx; R.filterLetter = R.board.faces[idx]; R.assayShowAll = false;
    if (ui.getScreen() === S.S10_ASSAY_BEAT1_2_SUMMARY) ui.toggleAssayView(S.S11_ASSAY_BEAT3_FORENSICS);
    syncAssayFilterCue();
    renderAssayList({ resync: true });
    ariaGrid.getAnnouncer().announcePolite(`Filtered by ${R.filterLetter}, ${R.filterCount} ${R.filterCount === 1 ? 'word' : 'words'}.`);
    return { applied: true, logicalIdx: idx, letter: R.filterLetter, count: R.filterCount };
  }

  function clearCubeFilter({ announce = true } = {}) {
    R.filterCube = -1; R.filterLetter = null; R.filterCount = 0; R.assayShowAll = false;
    ui.setAssayForensicsMeta({ filterLetter: null, filterCount: 0, assayShowAll: false }); syncAssayBar(); syncAssayFilterCue(); renderAssayList({ resync: true });
    if (announce) ariaGrid.getAnnouncer().announcePolite('Cube filter cleared.');
    return { applied: false, cleared: true };
  }

  function syncSelectedAssayPath({ instant = true } = {}) {
    if (ui.getScreen() !== S.S11_ASSAY_BEAT3_FORENSICS) {
      R.assayPath = [];
      rig.setAssayTrayDimmed?.(false);
      rig.startAssayPathCascade([], { instant: true });
      renderer.setState({ assayPath: [], assayPathIsSpecimen: false, tracePath: [], isAssay: false, hoverLogicalIndex: -1 });
      return;
    }
    rig.setAssayTrayDimmed?.(true);
    const e = R.assayWord ? R.assayEntries.find((x) => x.word === R.assayWord) : null;
    if (!e) {
      R.assayPath = [];
      rig.startAssayPathCascade([], { instant: true });
      renderer.setState({ assayPath: [], assayPathIsSpecimen: false, tracePath: [], isAssay: true, hoverLogicalIndex: -1 });
      return;
    }
    const v = resolveAssayRoute(e, { forSelection: true });
    R.assayPath = [...v.path];
    rig.startAssayPathCascade(v.path, { isSpecimen: e.isSpecimen, instant });
    renderer.setState({ assayPath: v.path, assayPathIsSpecimen: e.isSpecimen, tracePath: [], isAssay: true, hoverLogicalIndex: -1 });
  }

  function restoreAfterCase(snap) {
    if (!snap) return;
    if (snap.forensicsTab) R.assayTab = snap.forensicsTab;
    if (snap.selectedWord !== undefined) R.assayWord = snap.selectedWord;
    if (typeof snap.assayShowAll === 'boolean') R.assayShowAll = snap.assayShowAll;
    if (Number.isInteger(snap.rotation)) {
      const rot = ((snap.rotation % 4) + 4) % 4;
      if (R.rotation !== rot || rig.getRotation() !== rot) {
        R.rotation = rot;
        input.setRotation(rot);
        rig.configure({ rotation: rot });
        renderer.setState({ rotation: rot });
        ui.setAssayForensicsMeta({ rotation: rot });
      }
    }
    input.setAssayMode(true);
    input.setVeiled(!(snap.returnScreen === S.S11_ASSAY_BEAT3_FORENSICS || ui.getLayout().vpClass !== 'A'));
    syncAssayBar(); syncLayoutAll({ immediate: true });
    syncAssayNextDig({ refreshStorage: true });
    renderAssayList(); syncSelectedAssayPath(); renderAssayDefinition(R.assayWord); syncAria(); renderer.requestRender();
  }

  function replayCurrent() {
    cancelAll();
    return R.mode === 'daily'
      ? startPracticeDaily({ dateStr: R.dailyDate || undefined, ruleset: R.ruleset })
      : startMode({ mode: R.mode, gridSize: R.gridSize, durationSec: R.durationSec, ruleset: R.ruleset, rivalId: R.rivalId });
  }

  function returnToTitle() {
    scores?.clear();
    if (R.run) R.run.cancelled = true;
    storage.leaveDaily();
    disarmBackGuard(); hideBackNote();
    ui.focus.dismissInlineConfirm('owner_changed');
    cancelAll(); scheduler.stop(); R.active = false; R.unlockedSpecs = []; R.prevChainVeinHits = 0; hideRelaxedConfirm(); clrFoc(); supFoc = false; pauseReturnFocus = null;
    input.resetForNewRound({ reason: 'return_title', veiled: true });
    rig.setTraceChain([]); rig.clearLeadStub();
    rig.snapVeilClosed();
    invalidateTurnDetents();
    if (rendererInitialized) {
      renderer.setState({ tracePath: [], assayPath: [], hoverLogicalIndex: -1, focusedVisualIndex: -1 });
      renderer.snapVeilClosed();
    }
    showEmptyPreview();
    ariaGrid.stripForVeil({ preserveAssertive: false }); ui.focus.closeLayer('replaced');
    ui.setScreen(S.S02_TITLE_BENCH); refreshTitle(); if (rendererInitialized) renderer.renderFrame();
    audio.setMusicState('STATE_TITLE_PORCH', { rivalId: null, ruleset: 'quartz', rebase: true });
    audio.setAmbience('title_bench');
    audio.clearPauseState();
    return getState();
  }

  // ── Android Back guard ──
  // Android's Back (an edge swipe or the Back key) leaves the page, and on a tab's first page it closes the tab, so a stray
  // swipe (a trace started on an edge cube, a sloppy tap on Pause or Rotate) ended the dig. While a round is live the page
  // keeps one extra history entry: the first Back lands on it and closes an open sheet or confirm, or pauses a timed round
  // (relaxed has no clock: it is saved) and says how to leave; the next Back leaves as usual. The entry is pushed from a
  // press (Chrome skips entries pushed without a user activation) and is never put back on its own.
  const onGuardEntry = () => { try { return Boolean(win?.history?.state?.hsgGuard); } catch { return false; } };
  const backGuardLive = () => BG.android && Boolean(R.active && R.board);
  function armBackGuard() {
    if (BG.armed || !backGuardLive() || scores?.isOpen?.() || typeof win?.history?.pushState !== 'function') return;
    try { win.history.pushState({ hsgGuard: 1 }, ''); BG.armed = true; BG.arms++; hideBackNote(); } catch { /* history locked (sandboxed frame) */ }
  }
  function disarmBackGuard() {
    if (!BG.armed) return;
    BG.armed = false;
    // Step off the entry so the next Back leaves at once instead of landing on a guard that no longer guards anything.
    if (onGuardEntry()) { BG.skip++; try { win.history.back(); } catch { BG.skip--; } }
  }
  let backNoteTimer = null;
  function hideBackNote() {
    if (backNoteTimer !== null) { clk.clearTimeout(backNoteTimer); backNoteTimer = null; }
    const el = $('back-note');
    if (!el) return;
    if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
    const pill = $('trace-pill');
    if (pill && el.parentNode === pill) {
      pill.removeAttribute('data-notice');
    }
    if (el.parentNode && el.parentNode !== doc.body) {
      doc.body.appendChild(el);
    }
  }
  function showBackNote(message = 'Go back again to leave the dig.') {
    const el = $('back-note'); if (!el) return;
    hideBackNote();
    const scr = ui.getScreen();
    // Scope the notice strictly to guarded play or pause states in reserved noninteractive space:
    // Study/live play uses the empty #trace-pill slot; timed Pause uses #pause-rail right after Resume Dig.
    if (scr === S.S07_ACTIVE_PLAY) {
      const pill = $('trace-pill');
      if (!pill || pill.getAttribute('data-phase') !== 'empty') {
        ariaGrid.getAnnouncer().announcePolite(message);
        return;
      }
      pill.appendChild(el);
      pill.setAttribute('data-notice', '');
    } else if (scr === S.S08_PAUSED_VEILED) {
      const rail = $('pause-rail');
      const resumeBtn = $('btn-pause-resume-rail');
      if (!rail) {
        ariaGrid.getAnnouncer().announcePolite(message);
        return;
      }
      if (resumeBtn && resumeBtn.parentNode === rail) rail.insertBefore(el, resumeBtn.nextSibling);
      else rail.appendChild(el);
    } else {
      return;
    }
    el.textContent = message; el.removeAttribute('hidden');
    backNoteTimer = clk.setTimeout(hideBackNote, 3500);
    ariaGrid.getAnnouncer().announcePolite(el.textContent || 'Go back again to leave the dig.');
  }
  function onBackPopState() {
    const was = BG.armed;
    BG.armed = onGuardEntry();
    if (BG.skip) { BG.skip--; return; }
    if (!was || BG.armed) return;
    BG.caught++;
    BG.awaitPress = true;
    if (enforceDeadline()) return;
    // The portal parent owns hsg-scores-v1 High Scores / Share Score dialogs and closes them via
    // same-origin type:'closed' (which restores focus and audio). Do not dismiss underlying sheets
    // or alter gameplay while a host dialog is open.
    if (scores?.isOpen?.()) { hideBackNote(); return; }
    const interrupted = input.abortActiveDrag('back');
    // The Android convention: Back closes the top confirm or layer first without erasing a preserved chain.
    if (ui.focus.hasInlineConfirm()) { hideBackNote(); ui.focus.dismissInlineConfirm('escape'); return; }
    if (ui.focus.hasActiveLayer()) { hideBackNote(); ui.focus.closeLayer('escape'); return; }
    const hadChain = input.clearChain('back');
    // A new trace belongs to play, even if a sheet just closed. Otherwise
    // keep the guard against a swipe whose first touch dismissed a layer.
    if (!interrupted && !hadChain && ui.focus.msSinceClose() < 700) return;
    if (!backGuardLive()) return;
    if (ui.getScreen() === S.S07_ACTIVE_PLAY) {
      if (R.mode === 'relaxed') { showEmptyPreview(); saveCurrentActiveRun(false); }
      else pauseRound('back'); // the normal pause: veils the tray, stops the clock and saves
    }
    showBackNote();
  }

  function handleResetSave() {
    const res = storage.resetSave();
    if (res.ok && res.persisted) {
      seenLayoutHashes.clear();
      seenLetterSetHashes.clear();
      unsavedSpecs.clear();
      R.unlockedSpecs = [];
      zeroSpecStreak = 0;
      const st = storage.getState().settings;
      ui.applyPreferences(st);
      const nextMotion = applyMotionProfile(getMotion(), { renderNow: false });
      audio.setVolumes({
        sfxVolume: st.audio.sfxVolume ?? AUDIO.defaultSfxVolume,
        musicVolume: st.audio.musicVolume ?? AUDIO.defaultMusicVolume,
        ambienceVolume: st.audio.ambienceVolume ?? AUDIO.defaultAmbienceVolume,
        immediate: true,
      });
      if (audio.getDebugState().muted !== Boolean(st.audio.muted)) audio.setMuted(Boolean(st.audio.muted));
      input.setTapOnly(Boolean(st.tapOnly));
      syncOrientationMode(resolveActiveOrientationMode(null, { preferSaved: false }), { renderNow: false, syncAriaNow: false });
      applyGraphicsQualityLive({ fromUser: false });
      renderer.setState({ highContrast: st.contrast === 'high', orientationMode: R.orientationMode, motionProfile: nextMotion });
      if (rendererInitialized) renderer.renderFrame();
      syncLayoutAll({ immediate: true });
      verifiedSummary();
      scores?.refresh();
      refreshTitle();
      syncSettingsUi();
      specimenUi.render();
    } else {
      syncSettingsUi();
      refreshTitle();
      if (storage.isNewerVersionBlocked()) {
        ariaGrid.getAnnouncer().announceAssertive('Newer save detected — won’t overwrite it.');
      }
    }
    return res;
  }

  function setForcedBoard(p = {}) {
    if (!dictReady) return dictPromise.then(() => setForcedBoard(p));
    const faces = Array.isArray(p.faces) ? p.faces : [...DEFAULT_FACES_4];
    const gridSize = p.gridSize === 5 ? 5 : faces.length === 25 ? 5 : 4;
    const ruleset = p.ruleset === 'classic' ? 'classic' : 'quartz';
    const mode = p.mode || 'solo';
    const durationSec = mode === 'relaxed' ? 0 : (Number(p.durationSec) || SCORING.defaultDurationSec);
    const board = createBoardFromFaces(faces, dict, {
      gridSize, ruleset, veinIndices: p.veinIndices, allowAdjacentVeins: Boolean(p.allowAdjacentVeins),
      seed: p.seed ?? nextSeed(), specimens: specData,
      cubeOrientations: p.cubeOrientations, cubeFaces: p.cubeFaces,
    });
    mountRound({ mode, gridSize, ruleset, durationSec, board, synthetic:true, dailyDate: p.dailyDate || null }, { rivalId: p.rivalId || 'boone', isPracticeDaily: Boolean(p.isPracticeDaily) });
    if (p.startActive !== false) beginActivePlay({ skipVeil: true });
    return getState();
  }

  function bindAll() {
    if (!doc) return;
    const on = (el, t, fn, opt) => { if (!el?.addEventListener) return; el.addEventListener(t, fn, opt); unbinds.push(() => el.removeEventListener(t, fn, opt)); };
    const click = (id, fn) => on($(id), 'click', fn);
    const uiClick = (id) => audio.playCue('ui_click', { id });
    const navClick = (id, fn) => click(id, (ev) => { uiClick(id); return fn(ev); });
    const noteMod = (ev) => {
      if (!ev) return;
      if (ev.type === 'pointerdown') R.primaryInput = ev.pointerType === 'touch' ? 'touch' : 'hybrid';
      else if (ev.type === 'keydown') { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(ev.key)) R.primaryInput = 'keyboard'; }
      else if (ev.type === 'click') {
        if (ev.pointerType === 'touch') R.primaryInput = 'touch';
        else if (ev.pointerType === 'mouse' || ev.pointerType === 'pen') R.primaryInput = 'hybrid';
        else if (ev.detail === 0) R.primaryInput = 'keyboard';
      }
    };
    on(doc, 'pointerdown', noteMod, true);
    on(doc, 'keydown', noteMod, true);

    click('btn-continue-game', (ev) => { noteMod(ev); continueSavedRun(); });
    click('btn-quick-dig', (ev) => { noteMod(ev); startMode({ mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz' }); });
    click('btn-quick-dig-5', (ev) => { noteMod(ev); startMode({ mode: 'solo', gridSize: 5, durationSec: 180, ruleset: 'quartz' }); });
    click('btn-daily-dig', (ev) => {
      noteMod(ev);
      const prev = ui.getScreen();
      openDailyFlow({ fromTitle: true });
      if (prev === S.S02_TITLE_BENCH && ui.getScreen() === S.S06_PRE_START_VEILED) uiClick('btn-daily-dig');
    });
    navClick('btn-more-modes', () => ui.openModeDrawer({ defaultTab: 'rival', rivalRecords: storage.getState().rivals, cubeOrientation: storage.getState().settings.cubeOrientation }));
    for (const id of ['btn-nav-specimens', 'title-specimen-peek', 'btn-assay-open-case']) {
      navClick(id, () => { specimenUi.render(); ui.openSpecimenCase({ returnFocusId: id, rotation: R.rotation }); art.prefetchSpecimenVignettes(); });
    }
    navClick('btn-nav-wordcheck', () => openWordCheckSheet('', { returnFocusId: 'btn-nav-wordcheck' }));
    navClick('btn-s05-wordcheck', () => openWordCheckSheet('', { returnFocusId: 'btn-nav-settings' }));
    navClick('btn-assay-wordcheck', () => openWordCheckSheet(R.assayWord || '', { returnFocusId: 'btn-assay-wordcheck' }));
    navClick('btn-assay-wordcheck-mini', () => openWordCheckSheet(R.assayWord || '', { returnFocusId: 'btn-assay-wordcheck-mini' }));
    click('btn-pause-wordcheck', () => { if (R.mode === 'relaxed') { uiClick('btn-pause-wordcheck'); openWordCheckSheet('', { returnFocusId: 'btn-pause-wordcheck' }); } });
    navClick('btn-nav-settings', () => openSet({ tab: 'settings' }));
    navClick('btn-nav-howto', () => openSet({ tab: 'howto', returnFocusId: 'btn-nav-howto' }));
    navClick('btn-nav-about', () => ui.openAbout({}));
    on($('wc-form'), 'submit', (ev) => { ev.preventDefault?.(); uiClick('btn-wc-submit'); runWordCheck($('wc-input')?.value || ''); });
    on($('wc-input'), 'input', () => { const v = $('wc-input')?.value || ''; if (!v.trim()) runWordCheck(''); });
    on($('btn-wc-spec-note'), 'click', () => {
      if (!wcSpecCard) return;
      uiClick('btn-wc-spec-note');
      specimenUi.render({ trayId: wcSpecCard.trayId, expandCardId: wcSpecCard.id });
      art.prefetchSpecimenVignettes();
      ui.openSpecimenCase({
        returnFocusId: 'btn-wc-spec-note',
        initialFocusId: `spec-toggle-${wcSpecCard.id}`,
        rotation: R.rotation,
      });
    });
    click('btn-s06-latch', (ev) => { noteMod(ev); openSluiceFromS06(); });
    navClick('btn-s06-back', () => returnToTitle());
    if ($('btn-trace-preview')) {
      unbinds.push(bindTouchDedupButton($('btn-trace-preview'), () => {
        if (ui.getScreen() === S.S07_ACTIVE_PLAY && !enforceDeadline()) input.claimFromTracePreview();
      }, { clock: clk, document: doc, window: win }));
    }
    click('btn-finish-assay', () => { if (showRelaxedConfirm()) uiClick('btn-finish-assay'); });
    click('btn-relaxed-confirm-yes', () => {
      if (!ui.focus.isInlineConfirmActive('relaxed-confirm') || !R.active || R.mode !== 'relaxed' || R.run !== relaxedConfirmRun) {
        ui.focus.dismissInlineConfirm('owner_changed');
        return;
      }
      ui.focus.dismissInlineConfirm('confirmed');
      expireRound({ skipAutoCommit: true, immediateAssay: true });
    });
    navClick('btn-relaxed-confirm-no', () => ui.focus.dismissInlineConfirm('cancel'));
    click('btn-pause-resume-rail', () => resumeRound('rail_button'));
    click('btn-pause-daily-save', () => {
      if (R.mode === 'daily' && !R.isPracticeDaily) {
        uiClick('btn-pause-daily-save');
        const run = R.run;
        ui.requestPauseAction('daily_save_exit', { mode: 'daily', isPracticeDaily: false, runId: run?.id ?? null, validate: () => Boolean(R.active && R.run === run && R.mode === 'daily' && !R.isPracticeDaily && ui.getScreen() === S.S08_PAUSED_VEILED) });
      }
    });
    click('btn-pause-daily-finish', () => {
      if (R.mode === 'daily' && !R.isPracticeDaily) {
        const run = R.run;
        const res = ui.requestPauseAction('daily_finish_early', { mode: 'daily', isPracticeDaily: false, runId: run?.id ?? null, validate: () => Boolean(R.active && R.run === run && R.mode === 'daily' && !R.isPracticeDaily && ui.getScreen() === S.S08_PAUSED_VEILED) });
        if (res?.prompted) uiClick('btn-pause-daily-finish');
      }
    });
    click('btn-pause-save-exit', () => {
      if (!(R.mode === 'daily' && !R.isPracticeDaily)) {
        uiClick('btn-pause-save-exit');
        const run = R.run;
        ui.requestPauseAction('save_exit', { mode: R.mode, isPracticeDaily: Boolean(R.isPracticeDaily), runId: run?.id ?? null, validate: () => Boolean(R.active && R.run === run && ui.getScreen() === S.S08_PAUSED_VEILED) });
      }
    });
    click('btn-pause-restart', () => {
      const run = R.run;
      const res = ui.requestPauseAction('restart', { mode: R.mode, isPracticeDaily: Boolean(R.isPracticeDaily), dailyDate: R.dailyDate, claimedWords: R.claims.length, elapsedMs: scheduler.getElapsedMs(), runId: run?.id ?? null, validate: () => Boolean(R.active && R.run === run && ui.getScreen() === S.S08_PAUSED_VEILED) });
      if (res?.prompted) uiClick('btn-pause-restart');
    });
    click('btn-pause-quit', () => {
      uiClick('btn-pause-quit');
      const run = R.run;
      ui.requestPauseAction('quit', { mode: R.mode, isPracticeDaily: Boolean(R.isPracticeDaily), claimedWords: R.claims.length, elapsedMs: scheduler.getElapsedMs(), runId: run?.id ?? null, validate: () => Boolean(R.active && R.run === run && ui.getScreen() === S.S08_PAUSED_VEILED) });
    });
    navClick('btn-assay-title', () => returnToTitle());
    navClick('btn-copy-daily', () => { handleCopyDailySummary(); });
    click('btn-heartbreaker', () => { const w = $('btn-heartbreaker')?.getAttribute('data-word'); if (w) openAssayTarget({ word: w, tab: 'finds', focusRow: true }); });
    click('btn-assay-nearmiss', () => {
      const w = R.nearMiss?.word || $('btn-assay-nearmiss')?.getAttribute('data-word');
      if (!w) uiClick('btn-assay-nearmiss');
      openAssayTarget({ word: w, tab: 'near', focusRow: true });
    });
    navClick('btn-nk08-clear', () => clearCubeFilter());
    click('btn-next-dig', () => {
      if (!inAssayScreen()) return;
      const cur = R.nextDig;
      if (cur?.kind === 'daily' || cur?.kind === 'resume_daily') {
        syncAssayNextDig({ refreshStorage: true });
        if (R.nextDig && R.nextDig.kind !== cur.kind) return;
      }
      R.nextDig?.action?.();
    });
    for (const b of $('assay-tabs')?.querySelectorAll?.('[data-tab]') || []) on(b, 'click', () => { uiClick(b.id || `ftab-${b.getAttribute('data-tab')}`); selectAssayTab(b.getAttribute('data-tab')); });
    const ge = ariaGrid.getElement();
    if (ge) {
      on(ge, 'pointerdown', () => { clearGhost(); supFoc = true; clrFoc(); });
      on(ge, 'focusin', (ev) => {
        if (supFoc) { supFoc = false; return; }
        const v = Number(ev.target?.getAttribute?.('data-vidx'));
        if (!rig.isVeiled() && Number.isInteger(v) && v >= 0) {
          clearGhost();
          input.acceptGridFocus(v);
          const alreadyAligned = gFoc && lastViewState.focusedVisualIndex === v;
          gFoc = true;
          if (!alreadyAligned) renderer.setState({ focusedVisualIndex: v });
        }
      });
      on(ge, 'focusout', (ev) => { if (!ge.contains?.(ev.relatedTarget)) clrFoc(); });
      on(doc, 'keydown', () => { supFoc = false; });
    }
    let lastSliderAudMs = -Infinity;
    for (const [id, ch] of [
      ['set-sfx-range', 'sfx'], ['pause-sfx-range', 'sfx'],
      ['set-music-range', 'music'], ['pause-music-range', 'music'],
      ['set-ambience-range', 'ambience'], ['pause-ambience-range', 'ambience'],
    ]) {
      const el = $(id);
      if (!el) continue;
      const applyVol = (audition) => {
        const v = Math.max(0, Math.min(1, Number(el.value) / 100));
        const audioPatch = ch === 'sfx' ? { sfxVolume: v } : ch === 'music' ? { musicVolume: v } : { ambienceVolume: v };
        storage.updateSettings({ audio: audioPatch });
        audio.setVolumes({ ...audioPatch, immediate: true });
        if (storage.getState().settings.audio.muted && v > 0) {
          toggleMute(false);
        } else {
          syncSettingsUi();
        }
        const now = clk.now();
        if (audition || now - lastSliderAudMs >= 140) {
          lastSliderAudMs = now;
          audio.playSliderAudition(ch);
        }
      };
      on(el, 'input', () => applyVol(false));
      on(el, 'change', () => applyVol(true));
    }
    for (const b of $('set-motion-group')?.querySelectorAll?.('[data-motion-val]') || []) on(b, 'click', () => { uiClick(b.id || 'set-motion-group'); applySettings({ motion: b.getAttribute('data-motion-val') }); });
    for (const b of $('set-scale-group')?.querySelectorAll?.('[data-scale-val]') || []) on(b, 'click', () => { uiClick(b.id || 'set-scale-group'); applySettings({ uiScale: Number(b.getAttribute('data-scale-val')) }); });
    for (const b of $('set-hand-group')?.querySelectorAll?.('[data-hand-val]') || []) on(b, 'click', () => { uiClick(b.id || 'set-hand-group'); applySettings({ handedness: b.getAttribute('data-hand-val') }); });
    for (const gid of ['set-orient-group', 'pause-orient-group']) {
      for (const b of $(gid)?.querySelectorAll?.('[data-orient-val]') || []) {
        on(b, 'click', () => { uiClick(b.id || gid); applySettings({ cubeOrientation: b.getAttribute('data-orient-val') }); });
      }
    }
    for (const gid of ['set-quality-group', 'pause-quality-group']) {
      for (const b of $(gid)?.querySelectorAll?.('[data-quality-val]') || []) {
        on(b, 'click', () => {
          const val = b.getAttribute('data-quality-val');
          audio.playCue('ui_click', { id: b.id || gid });
          applySettings({ graphicsQuality: val });
        });
      }
    }
    for (const id of ['btn-set-mute', 'btn-pause-mute']) click(id, () => { const next = toggleMute(); if (!next) audio.playCue('ui_click', { id }); });
    for (const id of ['btn-set-lowtime-alert', 'btn-pause-lowtime-alert']) click(id, () => { audio.playCue('ui_click', { id }); applySettings({ audio: { lowTimeAlert: storage.getState().settings.audio.lowTimeAlert === false } }); });
    for (const id of ['btn-set-contrast', 'btn-pause-contrast']) click(id, () => { audio.playCue('ui_click', { id }); applySettings({ contrast: storage.getState().settings.contrast === 'high' ? 'standard' : 'high' }); });
    for (const id of ['btn-set-taponly', 'btn-pause-taponly']) click(id, () => { audio.playCue('ui_click', { id }); applySettings({ tapOnly: !storage.getState().settings.tapOnly }); });

    // Back can interrupt a pointer before its release. That release is
    // not a fresh activation. Also absorb a touch click retargeted to a
    // newly visible pause action after the lid closed on pointerup.
    let pauseRelease = false;
    if (doc.addEventListener) {
      const fresh = () => { BG.awaitPress = pauseRelease = false; hideBackNote(); };
      const released = e => {
        if (e.pointerType === 'touch' && $('btn-pause')?.contains?.(e.target)) pauseRelease = true;
      };
      const clicked = e => {
        if (pauseRelease && e.detail > 0) {
          pauseRelease = false;
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      };
      for (const [type,fn] of [['pointerdown',fresh],['keydown',fresh],['pointerup',released],['click',clicked]]) {
        doc.addEventListener(type,fn,true);
        unbinds.push(() => doc.removeEventListener(type,fn,true));
      }
    }
    // Android Back guard: arm from a press, after the press's own handler (so the press that starts a round arms it).
    for (const ev of ['pointerup', 'click', 'keydown']) {
      const f = () => {
        if (BG.android && !BG.armed && !BG.awaitPress && typeof win?.setTimeout === 'function') {
          win.setTimeout(() => { if (!BG.awaitPress) armBackGuard(); }, 0);
        }
      };
      if (!doc.addEventListener) continue;
      doc.addEventListener(ev, f, { capture: true, passive: true }); unbinds.push(() => doc.removeEventListener(ev, f, { capture: true }));
    }
    if (win) {
      on(win, 'popstate', onBackPopState);
      on(win, 'pageshow', () => { BG.armed = onGuardEntry(); BG.skip = 0; });
    }

    // Lifecycle & Zero-Leak Veil Guards (CD-WF6-08, CD-WF4-05, CD-WF6-22)
    on(doc, 'visibilitychange', () => {
      if (doc.hidden) {
        ui.ceremony.finishPresentation();
        audio.suspendForHidden('hidden');
        if (R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && R.mode !== 'relaxed') {
          pauseRound('visibilitychange');
        } else {
          clearAnnouncements();
          ui.clearHudTimers();
          input.abortActiveDrag('visibilitychange');
        }
        if (isBoardCovered()) syncCoverSafetyMask({ forceOpaque: true });
      } else {
        audio.resumeFromVisible('visible');
        if (isBoardCovered()) {
          if (rendererInitialized) renderer.renderFrame();
          else syncCoverSafetyMask();
        }
      }
    });
    if (win) {
      on(win, 'pagehide', () => {
        clearAnnouncements();
        audio.suspendForHidden('pagehide');
        if (enforceDeadline()) return;
        input.abortActiveDrag('pagehide');
        if (R.active && R.mode === 'daily' && !R.isPracticeDaily) {
          flushCurrentDailyCheckpoint({ paused: Boolean(R.manualPaused) });
        } else if (R.active) {
          saveCurrentActiveRun(Boolean(R.manualPaused));
        }
      });
      on(win, 'blur', () => {
        if (enforceDeadline()) return;
        input.abortActiveDrag('window_blur');
        if (!win.__TEST__ && R.active && ui.getScreen() === S.S07_ACTIVE_PLAY && R.mode !== 'relaxed') pauseRound('window_blur');
      });
      const onRes = () => {
        input.abortActiveDrag('resize');
        syncLayoutAll();
        if (ui.getScreen() === S.S07_ACTIVE_PLAY) syncHud();
      };
      on(win, 'resize', onRes); on(win, 'orientationchange', onRes);
      const mq = win.matchMedia?.('(prefers-reduced-motion: reduce)');
      if (mq?.addEventListener) {
        const f = () => {
          ui.applyPreferences(storage.getState().settings);
          applyMotionProfile(getMotion());
        };
        mq.addEventListener('change', f);
        unbinds.push(() => mq.removeEventListener('change', f));
      }
    }
    storage.attachStorageSync(win || null);
    unbinds.push(storage.subscribe((ev) => {
      if (!ev) return;
      verifiedSummary();
      scores?.refresh();
      if (ev.type === 'concurrent_daily_flagged') {
        if (R.mode !== 'daily' || R.dailyDate !== ev.startDate) return;
        R.isPracticeDaily = true;
        if ($('practice-mark')) $('practice-mark').hidden = false;
        if (ui.getScreen() === S.S08_PAUSED_VEILED) ui.openPauseVeil(getPauseSaveContext());
        ariaGrid.getAnnouncer().announceAssertive(ev.notice);
      }
      else {
        if (ev.type === 'reset_elsewhere' && R.mode === 'daily' && ui.getScreen() === S.S06_PRE_START_VEILED) {
          R.isPracticeDaily = true;
          const s06 = ui.getS06State();
          ui.openPreStartVeil({
            mode: 'daily', gridSize: DAILY_DIG_CONFIG.gridSize, ruleset: s06.ruleset, dateStr: R.dailyDate || s06.dateStr,
            dailyInProgress: null, roundsCompleted: storage.getState().onboarding.roundsCompleted, isPracticeDaily: true,
          });
        }
        if (ev.type === 'external_merge') {
          syncSeenBoardsFromStorage();
          const mergedSt = storage.getState().settings;
          ui.applyPreferences(mergedSt);
          applyMotionProfile(getMotion(), { renderNow: false });
          const nextOrientPref = mergedSt.cubeOrientation || CUBE_ORIENTATION.defaultMode;
          const nextOrientMode = resolveActiveOrientationMode(R.orientationMode, {
            preferSaved: nextOrientPref === appliedOrientPref,
          });
          syncOrientationMode(nextOrientMode, { renderNow: true, syncAriaNow: true });
          applyGraphicsQualityLive({ fromUser: false });
        }
        syncPauseSaveUi();
        refreshTitle(); syncSettingsUi();
        if (inAssayScreen()) syncAssayNextDig();
        if (ui.getScreen() === S.S04_SPECIMEN_CASE) specimenUi.render();
      }
    }));
  }

  function pendingStart() {
    return Boolean(queuedStart || (R.run?.admitting && !R.run.cancelled));
  }

  function isIdle() {
    return dictReady && meshesDataSettled && art.isIdle() && !pendingStart() && expiryTimerId === null && rig.isIdle() && rendererInitialized && (!renderer.isIdle || renderer.isIdle()) && particles.getActiveCount() === 0 && ui.isIdle();
  }

  function getState() {
    const sv = storage.getState(), st = storage.getStatus();
    const sp = computeSpecimenCounts(sv.specimens, SPECIMEN_CONFIG.totalCards, null, unsavedSpecs);
    const ins = input.getState(), rf = rig.getFrameState(), rs = renderer.peekRenderStats();
    return {
      ready: true, dictReady, dictDecodeMs: dict && Number.isFinite(dict.decodeMs) ? dict.decodeMs : null, bootDecodeSettled: dictReady && art.isBootSettled(),
      bootArtSettled: art.isBootArtSettled(),
      artState: art.getState(),
      headingFontLoaded: art.isHeadingFontLoaded(), headingFontSettled: art.isFontSettled(),
      screen: ui.getScreen(), mode: R.mode, ruleset: R.ruleset, gridSize: R.gridSize, durationSec: R.durationSec,
      renderer: activeRendererType, rendererInitialized, rendererDeferredAtBoot: deferRendererInit, tumbleActive: renderer.isTumbling(),
      coverMaskState, coverMaskActive: coverMaskState === 'opaque',
      graphicsQualitySetting: rs.graphicsQualitySetting,
      resolvedQualityTier: rs.resolvedQualityTier,
      qualityQueryOverride: rs.qualityQueryOverride,
      blenderMeshesLoaded: rs.blenderMeshesLoaded,
      meshPieceCount: rs.meshPieceCount,
      envMapActive: rs.envMapActive,
      rotation: R.rotation, veiled: rf.veiled, paused: ui.getScreen() === S.S08_PAUSED_VEILED, expired: scheduler.isExpired(),
      score: R.score, wordCount: R.claims.length, foundWords: R.claims.map((c) => c.word),
      claimedPaths: R.claims.map((c) => ({ word: c.word, path: [...c.path], veinHits: c.veinHits, totalPoints: c.totalPoints })),
      specimenCount: R.awardedSpec.size, unlockedSpecimens: R.unlockedSpecs.map((s) => s.cardId),
      traySpecimens: R.board ? [...R.board.specimenWordsFound] : [],
      faces: R.board ? [...R.board.faces] : [], veinIndices: R.board ? [...R.board.veinIndices] : [],
      cubeOrientationSetting: sv.settings.cubeOrientation || CUBE_ORIENTATION.defaultMode,
      cubeOrientationMode: R.orientationMode,
      cubeOrientations: R.board?.cubeOrientations ? [...R.board.cubeOrientations] : [],
      cubeAngles: R.board ? getEffectiveCubeAngles(R.board, R.rotation, R.orientationMode) : [],
      cubeFaces: R.board?.cubeFaces ? R.board.cubeFaces.map((f) => [...f]) : [],
      cubeOrientationUnderlines: R.board ? R.board.faces.map((f) => needsOrientationUnderline(f, R.orientationMode)) : [],
      cCommon: R.cCommon, rank: R.rankInfo?.currentRank?.id || null, rankLabel: R.rankInfo?.currentRank?.label || null,
      harvestPct: R.harvestInfo ? R.harvestInfo.pct : 0, glintsRemaining: R.glintsLeft, glintCellIndex: R.glintCube,
      rivalId: R.mode === 'rival' ? R.rivalId : null, rivalName: R.mode === 'rival' ? (RIVALS[R.rivalId]?.name || null) : null,
      rivalClaims: R.rivalClaims,
      rivalSettlement: R.rivalSettlement ? {
        outcome: R.rivalSettlement.outcome, outcomeLabel: R.rivalSettlement.outcomeLabel,
        playerGrossScore: R.rivalSettlement.playerGrossScore, playerNetScore: R.rivalSettlement.playerNetScore,
        rivalGrossScore: R.rivalSettlement.rivalGrossScore, rivalNetScore: R.rivalSettlement.rivalNetScore,
        contestedCount: R.rivalSettlement.contestedCount, netMargin: R.rivalSettlement.netMargin,
        heartbreaker: R.rivalSettlement.heartbreaker?.word || null,
      } : null,
      remainingMs: R.mode === 'relaxed' ? null : Math.round(scheduler.getRemainingMs()),
      elapsedMs: Math.round(scheduler.getElapsedMs()), isLastLight: R.isLastLight,
      lastLightRimAlpha: +((rf.lastLightRimAlpha || 0).toFixed(3)),
      lastLightUntouchedVeins: [...(rf.lastLightUntouchedVeins || [])],
      autoBankedPoints: R.autoBanked,
      ghostTraceActive: Boolean(rig.getFrameState().ghostTraceActive),
      ghostTracePath: [...(rig.getFrameState().ghostTracePath || [])],
      dailyDate: R.dailyDate, isPracticeDaily: R.isPracticeDaily,
      assayTab: R.assayTab, assaySelectedWord: R.assayWord, assaySelectedPath: Array.isArray(R.assayPath) ? [...R.assayPath] : [], assayFilterLetter: R.filterLetter, assayFilterCount: R.filterCount,
      activePointerId: ins.activePointerId, presentedRotation: rf.rotation, rotating: rf.rotating, thetaRad: rf.thetaRad,
      activeChain: [...ins.chain], activeWord: ins.word, inputState: ins.fsmState,
      focusedVisualIndex: ins.focusedVisualIndex,
      focusRingVisualIndex: Number.isInteger(rs.focusRingVisualIndex) ? rs.focusRingVisualIndex : -1,
      ceremony: { phase: ui.ceremony.getPhase(), pending: ui.ceremony.getPendingTimerCount(), idle: ui.ceremony.isIdle() },
      seed: R.board ? R.board.baseSeed : seedSeq, motionProfile: getMotion(),
      contrast: sv.settings.contrast, uiScale: sv.settings.uiScale, handedness: sv.settings.handedness,
      tapOnly: Boolean(sv.settings.tapOnly), muted: Boolean(sv.settings.audio.muted),
      sfxVolume: sv.settings.audio.sfxVolume, musicVolume: sv.settings.audio.musicVolume,
      ambienceVolume: sv.settings.audio.ambienceVolume,
      lowTimeAlert: sv.settings.audio.lowTimeAlert !== false,
      hasResumableRun: Boolean(storage.getResumableRun(getLocalDateString(clk.epochNow()), clk.epochNow())),
      defsReady: defs.isReady(),
      audioState: audio.getDebugState(),
      newerVersionBlocked: st.newerVersionBlocked, storageAvailable: st.storageAvailable,
      roundsCompleted: sv.onboarding.roundsCompleted, specimensCollected: sp.collected, specimensFieldAssayed: sp.fieldAssayed,
      idle: isIdle(), pendingStartAction: pendingStart(), dictError: dictErr ? String(dictErr.message || dictErr) : null,
    };
  }

  function getLayoutMetrics() {
    const l = ui.getLayout(), tl = renderer.getLayout();
    const projectedMinCubePx = Number.isFinite(tl.projectedMinCubePx) ? tl.projectedMinCubePx : tl.cubeSize;
    const interactiveCubePx = Math.min(tl.cubeSize, projectedMinCubePx);
    const m = {
      vpClass: l.vpClass, vw: l.vw, dvh: l.dvh, dpr: l.dpr, uiScale: l.uiScale, handedness: l.handedness,
      activeTrayPx: l.activeTrayPx, assayTrayPx: l.assayTrayPx, activeCubePx: l.activeCubePx, assayCubePx: l.assayCubePx,
      cubeSize: interactiveCubePx, projectedMinCubePx, canAssayCubeFilter: interactiveCubePx >= LAYOUT.minAssayInteractiveCubePx,
      compactSlot4: l.compactSlot4, portraitAssaySplit: l.portraitAssaySplit, trayLayout: tl, cellRects: renderer.getCellRects(),
    };
    if (doc?.documentElement && win) {
      const de = doc.documentElement;
      m.scrollWidth = de.scrollWidth || l.vw; m.scrollHeight = de.scrollHeight || l.dvh;
      m.overflowX = (de.scrollWidth || 0) > (win.innerWidth || l.vw) + 1;
    }
    return m;
  }

  function step(ms) {
    // An accepted latch may still be waiting for the date and save locks.
    // Never spend that step on the closed lid or on a replacement round.
    const run = R.run;
    if (run?.admitting && !run.cancelled) {
      return run.opening.then(() => run === R.run && !run.cancelled && !destroyed ? step(ms) : getState());
    }
    ensureRendererReady({ renderInitial: false });
    if (!clk.isDeterministic()) { clk.freeze(); rig.setClockMode('frozen_deterministic'); }
    const res = clk.step(ms);
    turnSettledInStep = false;
    if (res.dt > 0) {
      if (renderer.step) renderer.step(res.dt);
      rig.step(res.dt, { clockSynced: true });
    }
    renderer.renderFrame();
    if (turnSettledInStep && !rig.isRotating() && !rig.isVeiled() && R.board) {
      turnSettledInStep = false;
      syncAria();
    }
    if (R.active) syncHud();
    return getState();
  }

  function act(verb, payload = {}) {
    const p = payload && typeof payload === 'object' ? payload : {};
    switch (verb) {
      case 'startSolo': return startMode({ mode: 'solo', gridSize: p.gridSize ?? 4, durationSec: p.durationSec ?? 180, ruleset: p.ruleset ?? 'quartz', seed: p.seed, skipVeil: p.skipVeil, openPreStartVeil: p.openPreStartVeil });
      case 'startDaily': return openDailyFlow({ ruleset: p.ruleset ?? 'quartz', dateStr: p.dateStr, openSluice: p.openSluice, skipVeil: p.skipVeil });
      case 'startRival': return startMode({ mode: 'rival', rivalId: p.rivalId ?? 'boone', gridSize: p.gridSize ?? 4, durationSec: p.durationSec ?? 180, ruleset: p.ruleset ?? 'quartz', seed: p.seed, skipVeil: p.skipVeil, openPreStartVeil: p.openPreStartVeil });
      case 'startRelaxed': return startMode({ mode: 'relaxed', gridSize: p.gridSize ?? 4, ruleset: p.ruleset ?? 'quartz', seed: p.seed, skipVeil: p.skipVeil });
      case 'continueGame': return continueSavedRun();
      case 'openSluice': return openSluiceFromS06(p);
      case 'rotate': return rotateBoard(typeof payload === 'number' ? payload : (p.dir ?? 1));
      case 'skipTumble': return skipActiveTumble();
      case 'setRenderer': {
        const res = switchRenderer(typeof payload === 'string' ? payload : p.renderer, p);
        syncQualityStatusUi();
        if (activeRendererType === 'canvas25d' && fallbackReason === 'meshes-not-loaded' && meshesDataPromise) {
          return meshesDataPromise.then(() => { syncQualityStatusUi(); return activeRendererType; });
        }
        return res;
      }
      case 'setGraphicsQuality': {
        applySettings({ graphicsQuality: typeof payload === 'string' ? payload : (p.graphicsQuality ?? p.quality) });
        if (activeRendererType === 'canvas25d' && fallbackReason === 'meshes-not-loaded' && meshesDataPromise) {
          return meshesDataPromise.then(() => { syncQualityStatusUi(); return getState(); });
        }
        return getState();
      }
      case 'simulateSlowFrames': {
        watchdogDowngraded = true;
        const ok = downgradeTo25D('slow_frames');
        syncQualityStatusUi();
        return ok;
      }
      case 'simulateContextLost': {
        const ok = downgradeTo25D('context_lost');
        syncQualityStatusUi();
        return ok;
      }
      case 'tracePath': {
        if (enforceDeadline()) return getState();
        skipActiveTumble();
        const path = Array.isArray(payload) ? payload : (p.path || []);
        input.clearChain('hook');
        for (let i = 0; i < path.length; i++) input.tapCube(path[i], { ts: clk.now() + i * 300, source: 'tap' });
        return p.submit || p.claim ? input.claimActiveChain('hook') : input.getState();
      }
      case 'typeWord': {
        if (enforceDeadline()) return getState();
        skipActiveTumble();
        const w = typeof payload === 'string' ? payload : String(p.word || '');
        input.clearChain('hook'); let last = null;
        for (const ch of w) last = input.handleTypeLetter(ch);
        return p.submit || p.claim ? input.claimActiveChain('hook') : (last || input.getState());
      }
      case 'submitChain': return input.claimActiveChain('hook');
      case 'pause': return pauseRound('hook');
      case 'resume': return resumeRound('hook');
      case 'finishRound':
        if (R.mode === 'relaxed' && R.claims.length < RELAXED_CONFIG.minWordsToAssay && !p.force) return { finished: false, reason: 'min_words_required' };
        return expireRound({ skipAutoCommit: R.mode === 'relaxed' || Boolean(p.skipAutoCommit), immediateAssay: R.mode === 'relaxed' || Boolean(p.immediateAssay) }) || getState();
      case 'selectAssayWord': return selectAssayWord(typeof payload === 'string' ? payload : p.word);
      case 'tapAssayCube': return toggleCubeFilter(typeof payload === 'number' ? payload : p.logicalIdx);
      case 'clearAssayFilter': return clearCubeFilter();
      case 'selectAssayTab': return selectAssayTab(typeof payload === 'string' ? payload : p.tab);
      case 'toggleAssayView': return ui.toggleAssayView(typeof payload === 'string' ? payload : (p.screen || null));
      case 'setSeed': return setExplicitSeed(typeof payload === 'number' || typeof payload === 'string' || payload === null ? payload : p.seed);
      case 'setForcedBoard': return setForcedBoard(p);
      case 'animAt': { ensureRendererReady({ renderInitial: false }); const f = rig.animAt(p.sequence || 'VEIL_OPEN_AND_TUMBLE', Number(p.tMs) || 0, p); renderer.setState({ veiled: Boolean(f.veiled) }); renderer.renderFrame(); return f; }
      case 'freezeFx': {
        const on = typeof payload === 'boolean' ? payload : Boolean(p.frozen ?? true);
        if (on) { clk.freeze(); rig.setClockMode('frozen_deterministic'); } else { clk.unfreeze(); rig.setClockMode('realtime'); }
        return clk.isDeterministic();
      }
      case 'setTimeRemaining': {
        const ms = typeof payload === 'number' ? payload : Number(p.ms);
        scheduler.setRemainingMs(ms);
        if (R.active && R.mode !== 'relaxed') {
          const lastLightMs = getLastLightSec(R.durationSec) * 1000;
          const fullMs = (R.durationSec || SCORING.defaultDurationSec) * 1000;
          if (ms <= lastLightMs) clearGhost();
          if (ms <= lastLightMs && !R.isLastLight) {
            R.isLastLight = true; rig.triggerLastLightEntry(untVeins());
          } else if (ms <= fullMs / 2 && !R.midwayFired) {
            R.midwayFired = true;
          }
          audio.setMusicState(resolveCurrentPlayMusicState(ms), currentMusicMeta());
          if (R.mode === 'rival' && R.rivalPlan) R.rivalClaims = getRivalClaimsUpTo(R.rivalPlan, Math.max(0, R.durationSec * 1000 - ms)).claimsFiled;
          syncHud(); renderer.requestRender();
          // Save a changed clock immediately. A pagehide can be the last
          // callback before unload and cannot wait for a new Web Lock.
          const flushed = R.mode === 'daily' && !R.isPracticeDaily
            ? storage.flushDailyCheckpoint({rotation:R.rotation, remainingMs:ms, paused:R.manualPaused})
            : saveCurrentActiveRun();
          if (flushed?.then) return flushed.then(() => getState());
        }
        return getState();
      }
      case 'triggerAutoCommit': expireRound({ skipAutoCommit: false, immediateAssay: Boolean(p.immediateAssay) }); return getState();
      case 'mockStorageVersion': {
        const ver = typeof payload === 'number' ? payload : p.version;
        const bk = opts.storageBackend !== undefined ? opts.storageBackend : (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
        if (bk?.setItem) { if (ver == null) bk.removeItem?.(storage.key); else bk.setItem(storage.key, JSON.stringify({ schemaVersion: ver })); }
        const loaded = storage.load(); refreshTitle(); syncSettingsUi(); return loaded;
      }
      case 'setMotion': applySettings({ motion: typeof payload === 'string' ? payload : p.motion }); return getState();
      case 'setContrast': applySettings({ contrast: typeof payload === 'string' ? payload : p.contrast }); return getState();
      case 'setUiScale': applySettings({ uiScale: typeof payload === 'number' ? payload : Number(p.uiScale) }); return getState();
      case 'setHandedness': applySettings({ handedness: typeof payload === 'string' ? payload : p.handedness }); return getState();
      case 'setTapOnly': applySettings({ tapOnly: typeof payload === 'boolean' ? payload : Boolean(p.tapOnly) }); return getState();
      case 'setCubeOrientation': applySettings({ cubeOrientation: typeof payload === 'string' ? payload : p.cubeOrientation }); return getState();
      case 'setMute': return toggleMute(typeof payload === 'boolean' ? payload : p.muted);
      case 'setAmbienceVolume': {
        const v = Math.max(0, Math.min(1, Number(typeof payload === 'number' ? payload : p.ambienceVolume)));
        applySettings({ audio: { ambienceVolume: v } });
        return getState();
      }
      case 'setLowTimeAlert': {
        const on = typeof payload === 'boolean' ? payload : Boolean(p.lowTimeAlert);
        applySettings({ audio: { lowTimeAlert: on } });
        return getState();
      }
      case 'openWordCheck': return openWordCheckSheet(typeof payload === 'string' ? payload : (p.word || ''), p);
      case 'checkWord': return runWordCheck(typeof payload === 'string' ? payload : (p.word || ''));
      case 'cancelAllCeremonies': cancelAll(); return true;
      case 'openModeDrawer': return ui.openModeDrawer({ defaultTab: p.tab || 'rival', rivalRecords: storage.getState().rivals, cubeOrientation: storage.getState().settings.cubeOrientation });
      case 'openSpecimenCase': specimenUi.render({ trayId: p.trayId }); art.prefetchSpecimenVignettes(); return ui.openSpecimenCase({ ...p, rotation: R.rotation });
      case 'selectSpecimenTray': return specimenUi.selectTray(typeof payload === 'string' ? payload : p.trayId);
      case 'toggleFieldRecord': return specimenUi.toggleFieldRecord(typeof payload === 'boolean' ? payload : p.expanded);
      case 'openSettings': openSet({ tab: p.tab || 'settings' }); return getState();
      case 'openAbout': ui.openAbout({}); return getState();
      case 'closeSheet': ui.focus.closeLayer('hook'); return getState();
      case 'returnToTitle': return returnToTitle();
      case 'replay': return replayCurrent();
      case 'triggerGlint': return triggerGlint();
      case 'copyDailyResult': return handleCopyDailySummary(p);
      case 'ringCrystalSeal': ui.triggerNk07SealGleam(); return true;
      default: throw new Error(`Unknown window.__game.act verb: ${verb}`);
    }
  }

  const api = {
    clock: clk, storage, ui, specimenUi, rig, renderer, particles, ariaGrid, input, scheduler, audio, art,
    isReady: () => true, isIdle, setSeed: setExplicitSeed,
    getState, getLayoutMetrics, getRenderStats: () => renderer.getRenderStats(), step, act,
    waitForDict: () => dictPromise,
    destroy: () => {
      destroyed = true;
      if (meshesDataTimer !== null) { try { globalThis.clearTimeout(meshesDataTimer); } catch {} meshesDataTimer = null; }
      hideBackNote(); cancelAll(); art.destroy(); audio.destroy(); scheduler.destroy(); input.destroy(); specimenUi.destroy();
      scores?.destroy();
      storage.leaveDaily();
      ui.destroy(); ariaGrid.destroy(); renderer.destroy(); storage.detachStorageSync();
      while (unbinds.length) { try { unbinds.pop()(); } catch {} }
    },
  };
  hooks = createGameHooks(api, { clock: clk, audioEngine: audio });
  // Android Back guard (see armBackGuard). {android:true|false} turns the Android behaviour (the guard and the html.android
  // edge insets) on or off for tests; {arm:true} arms it now if a round is live.
  hooks.pickCell = (x,y) => renderer.hitTestCell(x,y)?.logicalIdx ?? null;
  hooks.getCubePose = (idx) => rig.getCubePose(idx);
  hooks.getRivalPipTimes = () => (R.rivalPlan ? R.rivalPlan.claims.map((c) => c.foundAtMs) : []);
  hooks.getAudioBudget = () => audio.getVoiceBudgetState();
  hooks.playAudioCue = (cue, o) => audio.playCue(cue, o);
  hooks.backGuard = (o) => {
    if (o && typeof o.android === 'boolean') {
      BG.android = o.android;
      doc?.documentElement?.classList?.toggle?.('android', o.android);
      if (!o.android) disarmBackGuard();
      syncLayoutAll({ immediate: true });
    }
    if (o && o.arm) armBackGuard();
    return { android: BG.android, armed: BG.armed, onEntry: onGuardEntry(), live: backGuardLive(), arms: BG.arms, caught: BG.caught };
  };
  api.hooks = hooks;

  // Immediate S02_TITLE_BENCH first paint (OQ-WF6-06, CD-WF6-08), then post-paint heading font & boot WebP load (CD-WF3-11, W6-S6-03, W6-S6-05)
  bindAll(); ui.setScreen(S.S02_TITLE_BENCH); syncOrientationMode(resolveActiveOrientationMode(null, { preferSaved: false }), { renderNow: false, syncAriaNow: false }); syncSettingsUi(); refreshTitle(); if (rendererInitialized) renderer.renderFrame();
  art.loadHeadingFont();
  art.loadBootArt();
  const bootNeedsExplicit3D = resolveBootPreProbePlan().rendererType === 'webgl3d';
  let bootMeshesPromise = null;
  if (
    (rendererInitialized && activeRendererType === 'canvas25d' && fallbackReason === 'meshes-not-loaded')
    || (bootNeedsExplicit3D && !hasMeshesData() && canLoadExternalMeshesScript)
  ) {
    bootMeshesPromise = ensureMeshesDataLoaded();
  }
  audio.setMusicState('STATE_TITLE_PORCH', { rivalId: null, ruleset: 'quartz' });
  audio.setAmbience('title_bench');

  function flushPendingArtToRenderer() {
    if (destroyed) return;
    if (rendererInitialized) {
      if (tableArtImg) renderer?.setTableArtImage?.(tableArtImg);
      if (pbrImages && activeRendererType === 'webgl3d') {
        const b3Gen = activeRenderer?.getPbrGeneration?.() ?? null;
        activeRenderer?.setPbrImages?.(pbrImages, { generation: b3Gen });
      }
    }
    syncVisiblePbrConsumers();
  }

  function finishBoot(loaded) {
    if (destroyed) return;
    dict = loaded; dictReady = true;
    flushPendingArtToRenderer();
    const cp = storage.resolveDailyCheckpointOnLoad(getLocalDateString(clk.epochNow()), clk.epochNow());
    if (cp.action === 'finalize_stale' && cp.checkpoint) finalizeStaleDaily(cp.checkpoint);
    refreshTitle();
    if (resolveDict) { resolveDict(dict); resolveDict = null; }
    if (queuedStart) { const fn = queuedStart; queuedStart = null; fn(); }
    else if (deferRendererInit && !rendererInitialized) scheduleDeferredRendererWarmup();
  }

  function finishBootAfterExplicitMeshes(loaded) {
    if (destroyed) return;
    if (bootMeshesPromise && !hasMeshesData() && !meshesDataSettled) {
      bootMeshesPromise.then(() => { if (!destroyed) finishBoot(loaded); });
      return;
    }
    finishBoot(loaded);
  }

  if (!dictReady && typeof dictB64 === 'string' && dictB64.length > 0) {
    const go = () => {
      if (destroyed) return;
      loadDict(dictB64).then(finishBootAfterExplicitMeshes).catch((e) => {
        dictErr = e;
        flushPendingArtToRenderer();
        if (resolveDict) { resolveDict(null); resolveDict = null; }
        if (deferRendererInit && !rendererInitialized) scheduleDeferredRendererWarmup();
      });
    };
    if (typeof globalThis.setTimeout === 'function' && !opts.syncBoot) globalThis.setTimeout(go, 0);
    else Promise.resolve().then(go);
  } else if (dictReady) {
    flushPendingArtToRenderer();
    const cp = storage.resolveDailyCheckpointOnLoad(getLocalDateString(clk.epochNow()), clk.epochNow());
    if (cp.action === 'finalize_stale' && cp.checkpoint) { finalizeStaleDaily(cp.checkpoint); refreshTitle(); }
    if (deferRendererInit && !rendererInitialized) scheduleDeferredRendererWarmup();
  } else if (deferRendererInit && !rendererInitialized) {
    scheduleDeferredRendererWarmup();
  }
  return api;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('app')) {
  window.__game = createGameController({ window, document }).hooks;
}

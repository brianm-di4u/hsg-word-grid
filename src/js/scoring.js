// Convex Word Scoring, Capped 3x Twin-Vein Bridges, Once-Per-Card +5 Specimen Bonus,
// Board-Normalized C_common Assay Ranks & Relaxed Harvest/Glint Math.
// Authoritative spec: WF-1 §3/§6, WF-6 ERR-05/ERR-08/ERR-09, CD-WF1-03/CD-WF1-07/CD-WF6-05, src/js/config.js.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { ASSAY_RANKS, ASSAY_RANK_SCALE_K, GRID_CONFIGS, RELAXED_CONFIG, SCORING } from './config.js';
import { normalizeWord } from './dict.js';
import { countVeinHits, pathToWord } from './board.js';

export function baseLengthPoints(letterLength, gridSize = 4) {
  const cfg = GRID_CONFIGS[gridSize];
  if (!cfg) throw new Error(`Unsupported gridSize: ${gridSize}`);
  const len = Math.floor(Number(letterLength) || 0);
  if (len < cfg.minLen) return 0;
  if (cfg.basePoints[len] !== undefined) return cfg.basePoints[len];
  const anchor = cfg.extraLetterStart;
  return cfg.basePoints[anchor] + (len - anchor) * cfg.extraLetterStep;
}

export function veinMultiplierForHits(veinHits, ruleset = 'quartz') {
  if (ruleset === 'classic') return SCORING.veinMultipliers.pureClassic;
  const hits = Math.max(0, Math.floor(Number(veinHits) || 0));
  if (hits >= 2) return SCORING.veinMultipliers.bridge; // capped at 3x (CD-WF1-03)
  if (hits === 1) return SCORING.veinMultipliers.single; // 2x
  return SCORING.veinMultipliers.none; // 1x
}

export function veinMultiplierForPath(path, veinIndices, ruleset = 'quartz') {
  if (ruleset === 'classic') return SCORING.veinMultipliers.pureClassic;
  return veinMultiplierForHits(countVeinHits(path, veinIndices), ruleset);
}

export function lookupSpecimenCardId(word, specimenMap) {
  if (!specimenMap || !word) return null;
  const w = normalizeWord(word);
  if (!w) return null;
  let val = null;
  if (specimenMap instanceof Map) {
    val = specimenMap.get(w) ?? null;
  } else if (typeof specimenMap === 'object' && Object.prototype.hasOwnProperty.call(specimenMap, w)) {
    val = specimenMap[w];
  }
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && typeof val.cardId === 'string') return val.cardId;
  if (typeof val === 'object' && typeof val.id === 'string') return val.id;
  return null;
}

// Canonical formula: WordScore = (BaseLengthPoints * VeinMultiplier) + FlatSpecimenBonus
// FlatSpecimenBonus (+5) is strictly post-multiplier and capped to once per distinct Specimen Card per round (ERR-05).
export function scoreWord(params = {}) {
  const gridSize = params.gridSize === 5 ? 5 : 4;
  const ruleset = params.ruleset === 'classic' ? 'classic' : 'quartz';
  const expandedWord =
    Array.isArray(params.faces) && Array.isArray(params.path)
      ? pathToWord(params.faces, params.path)
      : normalizeWord(params.word || '');
  const letterLength = expandedWord.length;
  const basePoints = baseLengthPoints(letterLength, gridSize);

  if (basePoints === 0) {
    return {
      word: expandedWord,
      letterLength,
      validLength: false,
      basePoints: 0,
      veinHits: 0,
      veinMultiplier: SCORING.veinMultipliers.none,
      isBridge: false,
      specimenCardId: null,
      isSpecimen: false,
      specimenBonus: 0,
      specimenBonusAwarded: false,
      isSpecimenRepeat: false,
      totalPoints: 0,
    };
  }

  const rawVeinHits =
    Array.isArray(params.path) && Array.isArray(params.veinIndices) && params.veinIndices.length > 0
      ? countVeinHits(params.path, params.veinIndices)
      : Number.isFinite(Number(params.veinHits))
        ? Math.max(0, Math.floor(Number(params.veinHits)))
        : 0;
  const veinHits = ruleset === 'classic' ? 0 : rawVeinHits;
  const veinMultiplier = veinMultiplierForHits(veinHits, ruleset);
  const isBridge = ruleset !== 'classic' && veinHits >= 2;

  const specimenCardId =
    typeof params.specimenCardId === 'string' && params.specimenCardId
      ? params.specimenCardId
      : lookupSpecimenCardId(expandedWord, params.specimenMap);
  const isSpecimen = Boolean(specimenCardId);
  const alreadyAwarded = Boolean(
    isSpecimen && params.awardedSpecimenCards && params.awardedSpecimenCards.has(specimenCardId),
  );
  const specimenBonusAwarded = isSpecimen && !alreadyAwarded;
  const specimenBonus = specimenBonusAwarded ? SCORING.specimenBonus.flatPoints : 0;
  const totalPoints = basePoints * veinMultiplier + specimenBonus;

  return {
    word: expandedWord,
    letterLength,
    validLength: true,
    basePoints,
    veinHits,
    veinMultiplier,
    isBridge,
    specimenCardId,
    isSpecimen,
    specimenBonus,
    specimenBonusAwarded,
    isSpecimenRepeat: isSpecimen && alreadyAwarded,
    totalPoints,
  };
}

// Scores an ordered sequence of claimed words in a round, enforcing the once-per-card +5 Specimen cap
// and case-insensitive duplicate exclusion.
export function scoreClaimedWords(claims, opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const veinIndices = Array.isArray(opts.veinIndices) ? opts.veinIndices : [];
  const faces = Array.isArray(opts.faces) ? opts.faces : null;
  const specimenMap = opts.specimenMap || null;

  const seenWords = new Set();
  const awardedSpecimenCards = new Set();
  const entries = [];
  let totalPoints = 0;

  for (let i = 0; i < claims.length; i++) {
    const item = claims[i];
    const score = scoreWord({
      word: typeof item === 'string' ? item : item.word,
      faces,
      path: typeof item === 'object' && item ? item.path : null,
      veinHits: typeof item === 'object' && item ? item.veinHits : undefined,
      gridSize,
      veinIndices,
      ruleset,
      specimenCardId: typeof item === 'object' && item ? item.specimenCardId : null,
      specimenMap,
      awardedSpecimenCards,
    });
    if (!score.validLength || !score.word || seenWords.has(score.word)) continue;
    seenWords.add(score.word);
    if (score.specimenBonusAwarded && score.specimenCardId) {
      awardedSpecimenCards.add(score.specimenCardId);
    }
    totalPoints += score.totalPoints;
    entries.push({
      ...score,
      path: typeof item === 'object' && item && Array.isArray(item.path) ? [...item.path] : null,
    });
  }

  return {
    entries,
    totalPoints,
    awardedSpecimenCards,
  };
}

// ── W6-S3-01: Board-Normalized C_common Assay Ranks & Relaxed Harvest/Glint ──

function unwrapSolved(solvedOrBoard) {
  if (!solvedOrBoard) throw new Error('Expected solved board object');
  return solvedOrBoard.solved && solvedOrBoard.solved.words ? solvedOrBoard.solved : solvedOrBoard;
}

function toNormalizedWordSet(foundWords) {
  const out = new Set();
  if (!foundWords) return out;
  for (const item of foundWords) {
    const raw = typeof item === 'string' ? item : item && typeof item.word === 'string' ? item.word : '';
    const w = normalizeWord(raw);
    if (w) out.add(w);
  }
  return out;
}

// C_common(board, ruleset): sum over UNIQUE SCOWL-35 intersect ENABLE words of each word's
// single highest-scoring legal path under the active ruleset, strictly excluding +5 Specimen bonuses (ERR-09).
export function computeCCommon(solvedOrBoard, opts = {}) {
  const solved = unwrapSolved(solvedOrBoard);
  const gridSize = opts.gridSize === 5 ? 5 : opts.gridSize === 4 ? 4 : solved.gridSize === 5 ? 5 : 4;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : opts.ruleset === 'quartz' ? 'quartz' : solved.ruleset === 'classic' ? 'classic' : 'quartz';

  let cCommonClassic = 0;
  let cCommonQuartz = 0;
  let commonWordCount = 0;

  for (const entry of solved.words.values()) {
    if (!entry.isCommon) continue;
    commonWordCount++;
    const base = baseLengthPoints(entry.length, gridSize);
    cCommonClassic += base;
    cCommonQuartz += base * veinMultiplierForHits(entry.maxVeinHits, 'quartz');
  }

  return {
    cCommon: ruleset === 'classic' ? cCommonClassic : cCommonQuartz,
    cCommonQuartz,
    cCommonClassic,
    commonWordCount,
    gridSize,
    ruleset,
  };
}

export function getAssayRankScaleK(gridSize = 4, durationSec = SCORING.defaultDurationSec) {
  const gridMap = ASSAY_RANK_SCALE_K[gridSize] || ASSAY_RANK_SCALE_K[4];
  return gridMap[durationSec] ?? gridMap[SCORING.defaultDurationSec] ?? 1.0;
}

export function computeAssayRankThresholds(cCommon, gridSize = 4, durationSec = SCORING.defaultDurationSec) {
  const ceiling = Math.max(0, Number(cCommon) || 0);
  const k = getAssayRankScaleK(gridSize, durationSec);
  const maxRatio = ASSAY_RANK_SCALE_K.maxCeilingRatio;
  const thresholds = [];
  let prevPts = 0;

  for (let i = 0; i < ASSAY_RANKS.length; i++) {
    const r = ASSAY_RANKS[i];
    const effectiveRatio = Math.min(r.ratio * k, maxRatio);
    let points = ceiling > 0 ? Math.max(1, Math.round(ceiling * effectiveRatio)) : 0;
    if (ceiling > 0 && points < prevPts) points = prevPts;
    prevPts = points;
    thresholds.push({
      id: r.id,
      label: r.label,
      shortLabel: r.shortLabel,
      baseRatio: r.ratio,
      effectiveRatio,
      points,
    });
  }

  return {
    cCommon: ceiling,
    gridSize,
    durationSec,
    k,
    maxCeilingRatio: maxRatio,
    thresholds,
  };
}

export function evaluateAssayRank(score, cCommon, gridSize = 4, durationSec = SCORING.defaultDurationSec) {
  const numericScore = Math.max(0, Math.floor(Number(score) || 0));
  const table = computeAssayRankThresholds(cCommon, gridSize, durationSec);
  const { thresholds, k, cCommon: ceiling } = table;

  let rankIndex = -1;
  if (ceiling > 0) {
    for (let i = 0; i < thresholds.length; i++) {
      if (numericScore >= thresholds[i].points) rankIndex = i;
      else break;
    }
  }

  const currentRank = rankIndex >= 0 ? thresholds[rankIndex] : null;
  const nextRank = rankIndex + 1 < thresholds.length ? thresholds[rankIndex + 1] : null;
  const pointsToNext = nextRank ? Math.max(0, nextRank.points - numericScore) : 0;
  const isCrown = rankIndex === thresholds.length - 1 && ceiling > 0;

  const floorPts = currentRank ? currentRank.points : 0;
  const segmentSpan = nextRank ? Math.max(1, nextRank.points - floorPts) : 1;
  const segmentProgress = isCrown ? 1 : Math.max(0, Math.min(1, (numericScore - floorPts) / segmentSpan));
  const crownPts = thresholds[thresholds.length - 1].points;
  const overallProgress = crownPts > 0 ? Math.max(0, Math.min(1, numericScore / crownPts)) : 0;
  const pctOfCCommon = ceiling > 0 ? Math.round((numericScore / ceiling) * 100) : 0;

  const slot2Label = isCrown
    ? `Crown ★ · ${pctOfCCommon}%`
    : nextRank
      ? `+${pointsToNext} to ${nextRank.label}`
      : '';
  const slot2ShortLabel = isCrown
    ? `Crown ★ · ${pctOfCCommon}%`
    : nextRank
      ? `+${pointsToNext} to ${nextRank.shortLabel}`
      : '';

  return {
    score: numericScore,
    cCommon: ceiling,
    gridSize,
    durationSec,
    k,
    thresholds,
    rankIndex,
    currentRank,
    nextRank,
    pointsToNext,
    isCrown,
    segmentProgress,
    overallProgress,
    pctOfCCommon,
    slot2Label,
    slot2ShortLabel,
  };
}

// Relaxed Harvest % = found SCOWL-35 words / total tray SCOWL-35 words (ERR-09).
export function computeRelaxedHarvest(foundWords, solvedOrBoard) {
  const solved = unwrapSolved(solvedOrBoard);
  const foundSet = toNormalizedWordSet(foundWords);
  let totalCommonCount = 0;
  let foundCommonCount = 0;
  let foundValidCount = 0;

  for (const entry of solved.words.values()) {
    const isFound = foundSet.has(entry.word);
    if (isFound) foundValidCount++;
    if (entry.isCommon) {
      totalCommonCount++;
      if (isFound) foundCommonCount++;
    }
  }

  const ratio = totalCommonCount > 0 ? foundCommonCount / totalCommonCount : 1;
  const pct = foundCommonCount >= totalCommonCount ? 100 : Math.floor(ratio * 100);
  const milestonesReached = RELAXED_CONFIG.harvestMilestones.filter((m) => ratio >= m);
  const finishPulseMilestonesReached = RELAXED_CONFIG.finishPulseMilestones.filter((m) => ratio >= m);

  return {
    foundCommonCount,
    totalCommonCount,
    foundValidCount,
    ratio,
    pct,
    milestonesReached,
    finishPulseMilestonesReached,
    canAssay: foundValidCount >= RELAXED_CONFIG.minWordsToAssay,
    isComplete: foundCommonCount >= totalCommonCount,
  };
}

// Relaxed Vein Glint selector (ERR-09):
// Targets unfound SCOWL-35 5+L words (preferring Specimens/Bridges, falling back to 4L then 3L),
// disabling cleanly with 0 charge spent and 'All everyday words found!' at 100%.
export function selectRelaxedGlintTarget(solvedOrBoard, foundWords, opts = {}) {
  const solved = unwrapSolved(solvedOrBoard);
  const foundSet = toNormalizedWordSet(foundWords);
  const ruleset = opts.ruleset === 'classic' ? 'classic' : solved.ruleset === 'classic' ? 'classic' : 'quartz';
  const specimenMap = opts.specimenMap || null;
  const remainingGlints = opts.remainingGlints ?? RELAXED_CONFIG.maxGlints;
  const excludeSet = new Set();
  if (Number.isInteger(opts.activeGlintCube)) excludeSet.add(opts.activeGlintCube);
  if (opts.excludeCubes) {
    for (const c of opts.excludeCubes) {
      if (Number.isInteger(c)) excludeSet.add(c);
    }
  }

  const bucket5Plus = [];
  const bucket4 = [];
  const bucket3 = [];

  for (const entry of solved.words.values()) {
    if (!entry.isCommon || foundSet.has(entry.word)) continue;
    if (entry.length >= 5) bucket5Plus.push(entry);
    else if (entry.length === 4) bucket4.push(entry);
    else if (entry.length === 3) bucket3.push(entry);
  }

  if (bucket5Plus.length === 0 && bucket4.length === 0 && bucket3.length === 0) {
    return {
      available: false,
      reason: 'all_common_found',
      consumeCharge: false,
      message: 'All everyday words found!',
      targetCube: null,
      word: null,
      length: 0,
      lengthBucket: null,
      isSpecimen: false,
      isBridge: false,
    };
  }

  if (remainingGlints <= 0) {
    return {
      available: false,
      reason: 'no_charges',
      consumeCharge: false,
      message: 'No glints remaining',
      targetCube: null,
      word: null,
      length: 0,
      lengthBucket: null,
      isSpecimen: false,
      isBridge: false,
    };
  }

  let chosenBucket;
  let lengthBucket;
  if (bucket5Plus.length > 0) {
    chosenBucket = bucket5Plus;
    lengthBucket = '5+';
  } else if (bucket4.length > 0) {
    chosenBucket = bucket4;
    lengthBucket = '4';
  } else {
    chosenBucket = bucket3;
    lengthBucket = '3';
  }

  const ranked = chosenBucket.map((entry) => {
    const startCube = entry.bestPath[0];
    const isSpecimen = Boolean(lookupSpecimenCardId(entry.word, specimenMap));
    const effVeinHits = ruleset === 'classic' ? 0 : entry.maxVeinHits;
    const isBridge = effVeinHits >= 2;
    const isSingleVein = effVeinHits === 1;
    const isExcluded = excludeSet.has(startCube);
    return { entry, startCube, isSpecimen, isBridge, isSingleVein, isExcluded };
  });

  ranked.sort((a, b) => {
    if (a.isExcluded !== b.isExcluded) return a.isExcluded ? 1 : -1;
    if (a.isSpecimen !== b.isSpecimen) return a.isSpecimen ? -1 : 1;
    if (a.isBridge !== b.isBridge) return a.isBridge ? -1 : 1;
    if (a.isSingleVein !== b.isSingleVein) return a.isSingleVein ? -1 : 1;
    if (a.entry.length !== b.entry.length) return b.entry.length - a.entry.length;
    if (a.entry.scowlCode !== b.entry.scowlCode) return a.entry.scowlCode - b.entry.scowlCode;
    return a.entry.word < b.entry.word ? -1 : a.entry.word > b.entry.word ? 1 : 0;
  });

  const pick = ranked[0];
  const message =
    pick.entry.length >= 5
      ? 'Glint: 5+ letter word starts here'
      : `Glint: ${pick.entry.length}-letter word starts here`;

  return {
    available: true,
    reason: 'ok',
    consumeCharge: true,
    message,
    targetCube: pick.startCube,
    word: pick.entry.word,
    length: pick.entry.length,
    lengthBucket,
    isSpecimen: pick.isSpecimen,
    isBridge: pick.isBridge,
  };
}

// ERR-09: Clear [ ] ONLY when the player CLAIMS an unfound word starting on that cube (or exits Relaxed).
export function shouldClearRelaxedGlint(activeGlintCube, claimedPath) {
  if (!Number.isInteger(activeGlintCube)) return false;
  if (!Array.isArray(claimedPath) || claimedPath.length === 0) return false;
  return claimedPath[0] === activeGlintCube;
}

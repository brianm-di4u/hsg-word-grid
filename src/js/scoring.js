// Convex Word Scoring, Capped 3x Twin-Vein Bridges, Once-Per-Card +5 Specimen Bonus,
// Board-Normalized C_common Assay Ranks & Relaxed Harvest/Glint Math.
// Authoritative spec: WF-1 §3/§6, WF-6 ERR-05/ERR-08/ERR-09, CD-WF1-03/CD-WF1-07/CD-WF6-05, src/js/config.js.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { ASSAY_RANKS, ASSAY_RANK_SCALE_K, GRID_CONFIGS, RELAXED_CONFIG, SCORING } from './config.js';
import { has as dictHas, normalizeWord } from './dict.js';
import { countVeinHits, expandedPathLength, findBestPathForWord, isValidPath, pathToWord } from './board.js';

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

// ── W6-P-N01: Shared Pure Path Validation, Scoring & Safe Checkpoint Recovery ─
// Shared across commitWord, mountRound, and finalizeStaleDaily so live claims,
// same-day restores, and overnight rollovers enforce identical path, spelling,
// length, dictionary, uniqueness, ruleset, and once-per-card Specimen rules.
export function validateAndScorePath(params = {}) {
  const board = params.board || null;
  const gridSize = params.gridSize === 5 ? 5 : params.gridSize === 4 ? 4 : (board?.gridSize === 5 ? 5 : 4);
  const cfg = GRID_CONFIGS[gridSize] || GRID_CONFIGS[4];
  const faces = Array.isArray(params.faces) ? params.faces : (Array.isArray(board?.faces) ? board.faces : null);
  const path = Array.isArray(params.path) ? params.path : null;
  if (!faces || faces.length !== cfg.cubes || !path || path.length === 0) {
    return { accepted: false, reason: 'empty', word: '', expandedLength: 0, score: null };
  }
  if (path.length > cfg.cubes || !isValidPath(path, gridSize)) {
    return { accepted: false, reason: 'invalid_path', word: '', expandedLength: 0, score: null };
  }
  const word = pathToWord(faces, path);
  const expandedLength = expandedPathLength(faces, path);
  if (params.expectedWord != null) {
    const expected = normalizeWord(params.expectedWord);
    if (!expected || word !== expected) {
      return { accepted: false, reason: 'spelling_mismatch', word, expectedWord: expected, expandedLength, score: null };
    }
  }
  if (expandedLength < cfg.minLen) {
    return { accepted: false, reason: 'too_short', word, expandedLength, score: null };
  }
  if (params.foundSet && params.foundSet.has(word)) {
    return { accepted: false, reason: 'already_claimed', word, expandedLength, score: null };
  }
  const solvedWords = params.solved?.words || board?.solved?.words || null;
  const inSolved = Boolean(solvedWords && solvedWords.has(word));
  const inDict = inSolved || Boolean(params.dict && dictHas(params.dict, word));
  if (!inDict) {
    return { accepted: false, reason: 'not_in_list', word, expandedLength, score: null };
  }
  const ruleset = params.ruleset === 'classic' ? 'classic' : 'quartz';
  const veinIndices = Array.isArray(params.veinIndices)
    ? params.veinIndices
    : (Array.isArray(board?.veinIndices) ? board.veinIndices : []);
  const score = scoreWord({
    faces,
    path,
    gridSize,
    veinIndices,
    ruleset,
    specimenMap: params.specimenMap || null,
    awardedSpecimenCards: params.awardedSpecimenCards || null,
  });
  if (!score.validLength || !score.word) {
    return { accepted: false, reason: 'too_short', word, expandedLength, score: null };
  }
  return {
    accepted: true,
    reason: null,
    word: score.word,
    path: [...path],
    expandedLength,
    score,
  };
}

export function recoverSavedClaims(opts = {}) {
  const board = opts.board || null;
  const gridSize = opts.gridSize === 5 ? 5 : opts.gridSize === 4 ? 4 : (board?.gridSize === 5 ? 5 : 4);
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const faces = Array.isArray(opts.faces) ? opts.faces : (Array.isArray(board?.faces) ? board.faces : null);
  const veinIndices = Array.isArray(opts.veinIndices)
    ? opts.veinIndices
    : (Array.isArray(board?.veinIndices) ? board.veinIndices : []);
  const solvedWords = opts.solved?.words || board?.solved?.words || null;
  const maxClaims = Number.isInteger(opts.maxClaims) && opts.maxClaims > 0
    ? opts.maxClaims
    : (solvedWords ? Math.max(1, solvedWords.size) : 4096);

  const explicitEntries = Array.isArray(opts.claimedPaths) ? opts.claimedPaths : [];
  const legacyWords = Array.isArray(opts.foundWords) ? opts.foundWords : [];
  const rejectedWords = Array.isArray(opts.rejectedClaimWords)
    ? opts.rejectedClaimWords.map(normalizeWord).filter(Boolean)
    : [];
  const hadInvalidClaimedPaths = Boolean(opts.hadInvalidClaimedPaths);

  const foundSet = new Set();
  const explicitWordsSeen = new Set(rejectedWords);
  const awardedSpecimenCards = new Set();
  const claims = [];
  const isolated = [];
  let totalPoints = 0;
  let uncertain = Boolean(opts.priorUncertain || hadInvalidClaimedPaths || rejectedWords.length > 0);

  for (const rw of rejectedWords) {
    isolated.push({ word: rw, path: null, reason: 'invalid_saved_path' });
  }

  for (let i = 0; i < explicitEntries.length; i++) {
    const entry = explicitEntries[i];
    const targetWord = normalizeWord(entry?.word || '');
    const savedPath = Array.isArray(entry?.path) ? entry.path : null;
    if (!targetWord || !savedPath || !savedPath.length) {
      uncertain = true;
      isolated.push({ word: targetWord, path: savedPath ? [...savedPath] : null, reason: 'malformed_claim' });
      if (targetWord) explicitWordsSeen.add(targetWord);
      continue;
    }
    if (foundSet.has(targetWord)) {
      continue;
    }
    explicitWordsSeen.add(targetWord);
    if (claims.length >= maxClaims) {
      uncertain = true;
      isolated.push({ word: targetWord, path: [...savedPath], reason: 'capacity_exceeded' });
      continue;
    }
    const res = validateAndScorePath({
      board,
      faces,
      path: savedPath,
      expectedWord: targetWord,
      gridSize,
      veinIndices,
      ruleset,
      dict: opts.dict,
      specimenMap: opts.specimenMap || null,
      foundSet,
      awardedSpecimenCards,
    });
    if (!res.accepted) {
      uncertain = true;
      isolated.push({ word: targetWord, path: [...savedPath], reason: res.reason });
      continue;
    }
    foundSet.add(res.word);
    if (res.score.specimenBonusAwarded && res.score.specimenCardId) {
      awardedSpecimenCards.add(res.score.specimenCardId);
    }
    totalPoints += res.score.totalPoints;
    claims.push({ ...res.score, path: res.path, source: 'resume' });
  }

  // Word-only reconstruction is strictly limited to genuine legacy checkpoints
  // (no explicit claimedPaths and no rejected/damaged explicit claim entries).
  const allowLegacyReconstruction =
    explicitEntries.length === 0 && rejectedWords.length === 0 && !hadInvalidClaimedPaths;

  for (let i = 0; i < legacyWords.length; i++) {
    const targetWord = normalizeWord(legacyWords[i] || '');
    if (!targetWord) {
      uncertain = true;
      isolated.push({ word: '', path: null, reason: 'malformed_word' });
      continue;
    }
    if (foundSet.has(targetWord) || explicitWordsSeen.has(targetWord)) continue;
    if (!allowLegacyReconstruction) {
      uncertain = true;
      isolated.push({ word: targetWord, path: null, reason: 'missing_explicit_path' });
      continue;
    }
    if (claims.length >= maxClaims) {
      uncertain = true;
      isolated.push({ word: targetWord, path: null, reason: 'capacity_exceeded' });
      continue;
    }
    const best = faces
      ? findBestPathForWord(faces, targetWord, { gridSize, veinIndices, ruleset, rotation: 0 })
      : null;
    if (!best || !Array.isArray(best.path)) {
      uncertain = true;
      isolated.push({ word: targetWord, path: null, reason: 'not_on_board' });
      continue;
    }
    const res = validateAndScorePath({
      board,
      faces,
      path: best.path,
      expectedWord: targetWord,
      gridSize,
      veinIndices,
      ruleset,
      dict: opts.dict,
      specimenMap: opts.specimenMap || null,
      foundSet,
      awardedSpecimenCards,
    });
    if (!res.accepted) {
      uncertain = true;
      isolated.push({ word: targetWord, path: [...best.path], reason: res.reason });
      continue;
    }
    foundSet.add(res.word);
    if (res.score.specimenBonusAwarded && res.score.specimenCardId) {
      awardedSpecimenCards.add(res.score.specimenCardId);
    }
    totalPoints += res.score.totalPoints;
    claims.push({ ...res.score, path: res.path, source: 'resume_legacy' });
  }

  return {
    claims,
    totalPoints,
    awardedSpecimenCards,
    foundSet,
    isolated,
    uncertain,
    usedLegacyReconstruction: allowLegacyReconstruction && claims.length > 0,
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

export function getAssayRankScaleK(gridSize = 4, durationSec = SCORING.defaultDurationSec, ruleset = 'quartz') {
  const g = gridSize === 5 ? 5 : 4;
  const gridMap = ASSAY_RANK_SCALE_K[g] || ASSAY_RANK_SCALE_K[4];
  const baseK = gridMap[durationSec] ?? gridMap[SCORING.defaultDurationSec] ?? 1.0;
  if (ruleset === 'classic') {
    const mult = ASSAY_RANK_SCALE_K.classicMultiplier?.[g] ?? 1.0;
    return +(baseK * mult).toFixed(6);
  }
  return baseK;
}

export function computeAssayRankThresholds(cCommon, gridSize = 4, durationSec = SCORING.defaultDurationSec, ruleset = 'quartz') {
  const effectiveRuleset = ruleset === 'classic' ? 'classic' : 'quartz';
  const ceiling = Math.max(0, Number(cCommon) || 0);
  const k = getAssayRankScaleK(gridSize, durationSec, effectiveRuleset);
  const maxRatio = ASSAY_RANK_SCALE_K.maxCeilingRatio;
  const topRatio = ASSAY_RANKS.length > 0 ? ASSAY_RANKS[ASSAY_RANKS.length - 1].ratio : 0;
  const clampedTop = topRatio > 0 && topRatio * k > maxRatio;
  const effectiveK = clampedTop ? maxRatio / topRatio : k;
  const thresholds = [];
  let prevPts = 0;

  for (let i = 0; i < ASSAY_RANKS.length; i++) {
    const r = ASSAY_RANKS[i];
    const effectiveRatio =
      clampedTop && i === ASSAY_RANKS.length - 1
        ? maxRatio
        : Math.min(r.ratio * effectiveK, maxRatio);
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
    ruleset: effectiveRuleset,
    k,
    effectiveK,
    maxCeilingRatio: maxRatio,
    thresholds,
  };
}

export function evaluateAssayRank(score, cCommon, gridSize = 4, durationSec = SCORING.defaultDurationSec, ruleset = 'quartz') {
  const effectiveRuleset = ruleset === 'classic' ? 'classic' : 'quartz';
  const numericScore = Math.max(0, Math.floor(Number(score) || 0));
  const table = computeAssayRankThresholds(cCommon, gridSize, durationSec, effectiveRuleset);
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
    ruleset: effectiveRuleset,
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

// Relaxed Vein Glint selector (ERR-09, W6-P-N04):
// Excludes active/excluded start cubes BEFORE choosing the longest eligible SCOWL-35 bucket
// (5+L -> 4L -> 3L, preferring Specimens/Bridges). Returns consumeCharge: false with reason
// 'already_marked' when no different visible start exists, and 'all_common_found' at 100%.
export function selectRelaxedGlintTarget(solvedOrBoard, foundWords, opts = {}) {
  const solved = unwrapSolved(solvedOrBoard);
  const foundSet = toNormalizedWordSet(foundWords);
  const ruleset = opts.ruleset === 'classic' ? 'classic' : solved.ruleset === 'classic' ? 'classic' : 'quartz';
  const specimenMap = opts.specimenMap || null;
  const remainingGlints = opts.remainingGlints ?? RELAXED_CONFIG.maxGlints;
  const activeGlintCube =
    Number.isInteger(opts.activeGlintCube) && opts.activeGlintCube >= 0
      ? opts.activeGlintCube
      : null;
  const excludeSet = new Set();
  if (activeGlintCube !== null) excludeSet.add(activeGlintCube);
  if (opts.excludeCubes) {
    for (const c of opts.excludeCubes) {
      if (Number.isInteger(c)) excludeSet.add(c);
    }
  }

  let hasAnyUnfoundCommon = false;
  const bucket5Plus = [];
  const bucket4 = [];
  const bucket3 = [];

  for (const entry of solved.words.values()) {
    if (!entry.isCommon || foundSet.has(entry.word)) continue;
    hasAnyUnfoundCommon = true;
    const startCube = entry.bestPath[0];
    if (excludeSet.has(startCube)) continue;
    if (entry.length >= 5) bucket5Plus.push(entry);
    else if (entry.length === 4) bucket4.push(entry);
    else if (entry.length === 3) bucket3.push(entry);
  }

  if (!hasAnyUnfoundCommon) {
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

  if (bucket5Plus.length === 0 && bucket4.length === 0 && bucket3.length === 0) {
    return {
      available: false,
      reason: 'already_marked',
      consumeCharge: false,
      message: 'Glint: this cube is the only remaining start',
      targetCube: activeGlintCube,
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
    return { entry, startCube, isSpecimen, isBridge, isSingleVein };
  });

  ranked.sort((a, b) => {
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

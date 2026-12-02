// Convex Word Scoring, Capped 3x Twin-Vein Bridges & Once-Per-Card +5 Post-Multiplier Specimen Bonus.
// Authoritative spec: WF-1 §3, WF-6 ERR-05 & ERR-08, CD-WF1-03, CD-WF6-05, src/js/config.js.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { GRID_CONFIGS, SCORING } from './config.js';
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

  const rawVeinHits = Array.isArray(params.path)
    ? countVeinHits(params.path, params.veinIndices)
    : Math.max(0, Math.floor(Number(params.veinHits) || 0));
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

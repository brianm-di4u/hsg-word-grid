// Pre-Committed Original-Shen AI Rivals (4 Fictional Ouachita Adults) & Contested-Claim Cancellation.
// Authoritative spec: WF-1 §4/§6, WF-3 §1A, WF-6 ERR-01 & ERR-09, OQ-WF6-04, CD-WF1-08/CD-WF1-09.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { RIVAL_IDS, RIVALS, SCORING, computeBeat1BStrideMs, getLastLightSec } from './config.js';
import { normalizeWord } from './dict.js';
import { createRng, deriveSeed, normalizeSeed } from './rng.js';
import {
  computeCCommon,
  evaluateAssayRank,
  lookupSpecimenCardId,
  scoreClaimedWords,
  scoreWord,
} from './scoring.js';

export const SHARED_CLAIM_TIE_LABEL = 'Shared Claim — Tie';

export function resolveRivalOutcome(settlement) {
  if (!settlement || typeof settlement !== 'object') {
    return { outcome: 'tie', netMargin: 0, outcomeLabel: SHARED_CLAIM_TIE_LABEL };
  }
  const hasScores = Number.isFinite(settlement.playerNetScore) && Number.isFinite(settlement.rivalNetScore);
  const netMargin = hasScores
    ? settlement.playerNetScore - settlement.rivalNetScore
    : Number.isFinite(settlement.netMargin)
      ? settlement.netMargin
      : (settlement.outcome === 'win' ? 1 : settlement.outcome === 'loss' ? -1 : 0);
  const outcome = netMargin > 0 ? 'win' : netMargin < 0 ? 'loss' : 'tie';
  const outcomeLabel = outcome === 'win'
    ? 'Claim Won'
    : outcome === 'loss'
      ? 'Rival Prevails'
      : SHARED_CLAIM_TIE_LABEL;
  return { outcome, netMargin, outcomeLabel };
}

export const RIVAL_META = Object.freeze({
  boone: Object.freeze({
    id: 'boone',
    boast: 'I mostly pan the easy creek gravel—plenty of short finds for a sunny morning.',
    tacticalCue: 'Pans 3–4 letter creek finds · Low overlap · Out-assay him with 5+ letter words',
    traits: Object.freeze(['Weathered canvas sun-hat', 'Plaid flannel & creek bandana', 'Canvas creek-pouch strap']),
    lengthWeights: Object.freeze({ 3: 1.72, 4: 2.1, 5: 1.38, 6: 0.7, 7: 0.26, 8: 0.12 }),
    clusterBoost: 1.6,
    hotSpringsProb: 0,
    act3Breakthroughs: 1,
    bridgeBoost: 2.2,
  }),
  holloway: Object.freeze({
    id: 'holloway',
    boast: 'Sort the tray methodically—every root cluster hides two or three clean points.',
    tacticalCue: 'Sweeps 4–5 letter root clusters · Moderate overlap · Dodge common plurals & hunt Veins',
    traits: Object.freeze(['Sage-forest headscarf', 'Brow-mounted brass eye-loupe', 'Clay-dusted sorting apron']),
    lengthWeights: Object.freeze({ 3: 1.25, 4: 1.92, 5: 1.42, 6: 0.88, 7: 0.42, 8: 0.18 }),
    clusterBoost: 2.6,
    hotSpringsProb: 0,
    act3Breakthroughs: 1,
    bridgeBoost: 2.45,
  }),
  vance: Object.freeze({
    id: 'vance',
    boast: 'Follow the quartz veins and read the geology—long formations always out-assay quick chatter.',
    tacticalCue: 'Targets 5–7 letter Vein words & Specimens · High overlap · Race for 3× Bridges',
    traits: Object.freeze(['Dark bob & round field spectacles', 'Khaki field vest & brass lens', 'Slung canvas topo-map tube']),
    lengthWeights: Object.freeze({ 3: 0.78, 4: 1.5, 5: 1.95, 6: 1.65, 7: 1.05, 8: 0.55 }),
    clusterBoost: 2.2,
    hotSpringsProb: 0.72,
    act3Breakthroughs: 2,
    bridgeBoost: 3.1,
  }),
  mercer: Object.freeze({
    id: 'mercer',
    boast: 'I bridge both seams before last light hits. Bring your longest words if you want clear claims.',
    tacticalCue: 'Hunts 6–8 letter Bridges & rare roots · Heavy pressure · Claim unique long Bridges early',
    traits: Object.freeze(['Squared dark prospector cap', 'Silver-white beard & brows', 'Leather satchel & brass pocket-watch fob']),
    lengthWeights: Object.freeze({ 3: 0.45, 4: 1.1, 5: 2.05, 6: 2.18, 7: 1.85, 8: 1.3 }),
    clusterBoost: 2.0,
    hotSpringsProb: 0.82,
    act3Breakthroughs: 2,
    bridgeBoost: 3.85,
  }),
});

const CLASSIC_CUES = Object.freeze({
  boone: 'Pans 3–4 letter creek finds · Low overlap · Out-assay him with 5+ letter words',
  holloway: 'Sweeps 4–5 letter root clusters · Moderate overlap · Dodge common plurals for unique words',
  vance: 'Targets 5–7 letter words & Specimens · High overlap · Claim unique long words early',
  mercer: 'Hunts 6–8 letter words & rare roots · Heavy pressure · Claim unique long words early',
});

export function getRivalTacticalCue(rivalId, opts = {}) {
  const m = RIVAL_META[rivalId] || RIVAL_META.boone;
  const g = opts.gridSize === 5 ? 5 : 4;
  if (m.id === 'boone' && g === 5) return 'Pans 4–5 letter creek finds · Low overlap · Out-assay him with 6+ letter words';
  return opts.ruleset === 'classic' ? (CLASSIC_CUES[m.id] || m.tacticalCue) : m.tacticalCue;
}

export function getRivalProfile(rivalId) {
  const profile = RIVALS[rivalId];
  if (!profile) throw new Error(`Unknown AI Rival id: "${rivalId}"`);
  const meta = RIVAL_META[rivalId];
  return {
    ...profile,
    boast: meta.boast,
    traits: meta.traits,
  };
}

export function listRivals() {
  return RIVAL_IDS.map((id) => getRivalProfile(id));
}

// Lightweight deterministic English morphological stemmer for realistic human root-clustering.
export function rootStem(word) {
  const w = normalizeWord(word);
  if (w.length <= 4) return w;
  if (w.endsWith('ING') && w.length >= 6) return w.slice(0, -3);
  if (w.endsWith('ERS') && w.length >= 6) return w.slice(0, -3);
  if (w.endsWith('IES') && w.length >= 5) return w.slice(0, -3) + 'Y';
  if (w.endsWith('ED') && w.length >= 5) return w.slice(0, -2);
  if (w.endsWith('ER') && w.length >= 5) return w.slice(0, -2);
  if (w.endsWith('ES') && w.length >= 5) return w.slice(0, -2);
  if (w.endsWith('S') && !w.endsWith('SS') && w.length >= 4) return w.slice(0, -1);
  return w.slice(0, 4);
}

function unwrapSolved(boardOrSolved) {
  if (!boardOrSolved) throw new Error('Expected board or solved board');
  return boardOrSolved.solved && boardOrSolved.solved.words ? boardOrSolved.solved : boardOrSolved;
}

function lengthWeightFor(meta, len) {
  if (len <= 3) return meta.lengthWeights[3];
  if (len >= 8) return meta.lengthWeights[8];
  return meta.lengthWeights[len] ?? 1.0;
}

function scowlFamiliarityWeight(tier, tierNum) {
  if (tierNum === 1) return tier <= 10 ? 1.5 : 0.9;
  if (tierNum === 2) return tier <= 10 ? 1.3 : tier <= 20 ? 1.15 : 0.8;
  if (tierNum === 3) return tier <= 20 ? 1.05 : tier <= 35 ? 1.0 : 0.85;
  return tier <= 35 ? 1.0 : 0.92;
}

function candidateWeight(entry, rival, meta, ruleset, pickedRoots) {
  let w = lengthWeightFor(meta, entry.length);
  w *= scowlFamiliarityWeight(entry.scowlTier, rival.tier);

  // ERR-09: In Pure Classic AI Rivals, zero Vein weights while keeping length & root-cluster biases.
  if (ruleset !== 'classic') {
    const effVeinWeight = rival.veinWeight;
    if (entry.maxVeinHits >= 2) {
      w *= 1 + effVeinWeight * meta.bridgeBoost;
    } else if (entry.maxVeinHits === 1) {
      w *= 1 + effVeinWeight * 2.2;
    }
  }

  const stem = rootStem(entry.word);
  const existingCluster = pickedRoots.get(stem) || 0;
  if (existingCluster === 1) {
    w *= meta.clusterBoost;
  } else if (existingCluster === 2) {
    w *= 1 + (meta.clusterBoost - 1) * 0.45;
  }

  return Math.max(0.001, w);
}

function pickWeightedIndex(pool, weights, rng) {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i];
  if (total <= 0) return 0;
  let r = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return pool.length - 1;
}

function assignDiscoveryTimestamps(pickedEntries, rival, meta, durationSec, rng, ruleset = 'quartz') {
  const n = pickedEntries.length;
  if (n === 0) return [];

  const durationMs = Math.max(30, Number(durationSec) || SCORING.defaultDurationSec) * 1000;
  const lastLightMs = getLastLightSec(durationSec) * 1000;
  const act3StartMs = Math.max(4000, durationMs - lastLightMs);
  const startFloorMs = 2500;
  const endCeilMs = Math.max(startFloorMs + 1000, durationMs - 2000);

  // Reserve 1-2 high-value 5+L / Vein words for Act 3 Last-Light breakthroughs (WF-1 §6)
  const breakthroughTarget = Math.min(meta.act3Breakthroughs, Math.max(0, Math.floor(n / 4)));
  const scoredForAct3 = pickedEntries
    .map((entry, idx) => ({
      idx,
      score:
        (entry.length >= 5 ? 10 + entry.length * 2 : 0) +
        (ruleset === 'classic' ? 0 : entry.maxVeinHits * (rival.tier >= 3 ? 8 : 4)),
    }))
    .filter((x) => x.score >= 10)
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const act3IdxSet = new Set();
  for (let i = 0; i < Math.min(breakthroughTarget, scoredForAct3.length); i++) {
    act3IdxSet.add(scoredForAct3[i].idx);
  }

  const mainEntries = [];
  const act3Entries = [];
  for (let i = 0; i < n; i++) {
    if (act3IdxSet.has(i)) act3Entries.push(pickedEntries[i]);
    else mainEntries.push(pickedEntries[i]);
  }

  // Group main entries by morphological root stem so root clusters land closely in time
  const groupsMap = new Map();
  for (let i = 0; i < mainEntries.length; i++) {
    const e = mainEntries[i];
    const stem = rootStem(e.word);
    if (!groupsMap.has(stem)) groupsMap.set(stem, []);
    groupsMap.get(stem).push(e);
  }

  const groups = Array.from(groupsMap.values());
  // Sort groups gently: shorter/more common anchors earlier with deterministic jitter
  const groupKeys = groups.map((grp) => {
    grp.sort((a, b) => a.length - b.length || (a.word < b.word ? -1 : 1));
    const anchor = grp[0];
    return {
      grp,
      orderKey: anchor.length * 0.12 + rng.next() * 1.4,
    };
  });
  groupKeys.sort((a, b) => a.orderKey - b.orderKey);

  const mainWindowEnd = act3Entries.length > 0 ? Math.max(startFloorMs + 4000, act3StartMs - 1000) : endCeilMs;
  const scheduled = [];
  const totalMain = mainEntries.length;
  let cursor = 0;

  for (let g = 0; g < groupKeys.length; g++) {
    const grp = groupKeys[g].grp;
    const baseFrac = totalMain > 1 ? cursor / Math.max(1, totalMain - 1) : 0.4;
    const span = mainWindowEnd - startFloorMs;
    const jitter = (rng.next() - 0.5) * Math.min(4500, span / Math.max(2, groupKeys.length));
    let tMs = Math.round(startFloorMs + baseFrac * span + jitter);
    tMs = Math.max(startFloorMs, Math.min(mainWindowEnd, tMs));

    for (let k = 0; k < grp.length; k++) {
      const siblingOffset = k === 0 ? 0 : Math.round(1300 + rng.next() * 2100) * k;
      const stamped = Math.max(startFloorMs, Math.min(endCeilMs, tMs + siblingOffset));
      scheduled.push({ entry: grp[k], foundAtMs: stamped });
      cursor++;
    }
  }

  // Schedule Act 3 breakthroughs inside Last-Light window
  const act3Span = Math.max(1500, endCeilMs - (act3StartMs + 1200));
  for (let i = 0; i < act3Entries.length; i++) {
    const frac = (i + 0.35 + rng.next() * 0.4) / Math.max(1, act3Entries.length);
    const tMs = Math.round(Math.min(endCeilMs, act3StartMs + 1200 + frac * act3Span));
    scheduled.push({ entry: act3Entries[i], foundAtMs: tMs });
  }

  scheduled.sort((a, b) => a.foundAtMs - b.foundAtMs || (a.entry.word < b.entry.word ? -1 : 1));

  // Enforce clean ascending non-overlapping timestamps inside [1000, durationMs - 500]
  const minGap = Math.min(800, Math.floor((endCeilMs - startFloorMs) / Math.max(1, scheduled.length + 1)));
  for (let i = 1; i < scheduled.length; i++) {
    if (scheduled[i].foundAtMs <= scheduled[i - 1].foundAtMs + minGap) {
      scheduled[i].foundAtMs = Math.min(durationMs - 500, scheduled[i - 1].foundAtMs + Math.max(250, minGap));
    }
  }
  return scheduled;
}

// W6-S3-03: Duration-scaled rival word bounds (full dScale ceiling scaling for 300s, mild taper for 120s).
export function computeRivalWordBounds(rival, gridSize = 4, durationSec = SCORING.defaultDurationSec) {
  const g = gridSize === 5 ? 5 : 4;
  const dScale = rival?.durationScale?.[durationSec] ?? 1.0;
  const [minW, maxW] = rival?.wordBounds?.[g] || rival?.wordBounds?.[4] || [10, 28];
  const minBound = Math.max(1, Math.round(minW * Math.min(1, dScale)));
  const maxScale = dScale >= 1 ? dScale : 1 - (1 - dScale) * 0.5;
  const maxBound = Math.max(minBound, Math.round(maxW * maxScale));
  return { minBound, maxBound, dScale, maxScale };
}

// Pre-commits an AI Rival's complete word list and discovery timestamps deterministically from
// (boardSeed, rivalId, durationSec, ruleset) strictly BEFORE input #1 (zero rubber-banding, CD-WF1-08).
export function precommitRivalPlan(boardOrSolved, rivalId, opts = {}) {
  const rival = RIVALS[rivalId];
  if (!rival) throw new Error(`Unknown AI Rival id: "${rivalId}"`);
  const meta = RIVAL_META[rivalId];
  const solved = unwrapSolved(boardOrSolved);

  const gridSize = opts.gridSize === 5 ? 5 : opts.gridSize === 4 ? 4 : solved.gridSize === 5 ? 5 : 4;
  const durationSec = Number(opts.durationSec) || SCORING.defaultDurationSec;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : opts.ruleset === 'quartz' ? 'quartz' : solved.ruleset === 'classic' ? 'classic' : 'quartz';
  const rawBoardSeed = opts.boardSeed ?? boardOrSolved.baseSeed ?? boardOrSolved.seed ?? 1;
  const boardSeed = normalizeSeed(rawBoardSeed);
  const specimenMap = opts.specimenMap || null;

  const rng = createRng(deriveSeed(boardSeed, 'rival', rival.id, durationSec, ruleset));

  // Build strict vocabulary pools (CD-WF1-08: zero obscure raw-ENABLE tournament jargon!)
  const baseMaxTier = Math.min(rival.scowlMaxTier, 35);
  const basePool = [];
  const extraPool = [];
  const specimenPool = [];

  for (const entry of solved.words.values()) {
    const isSpec = Boolean(lookupSpecimenCardId(entry.word, specimenMap));
    if (isSpec && rival.maxHotSpringsRolls > 0) {
      specimenPool.push(entry);
    }
    if (entry.scowlTier > 0 && entry.scowlTier <= baseMaxTier) {
      basePool.push(entry);
    } else if (rival.scowlMaxTier > 35 && entry.scowlTier > 35 && entry.scowlTier <= rival.scowlMaxTier) {
      extraPool.push(entry);
    }
  }

  // Stable deterministic ordering before weighted sampling
  const byWord = (a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0);
  basePool.sort(byWord);
  extraPool.sort(byWord);
  specimenPool.sort(byWord);

  // Quota anchored to tray SCOWL-35 count, scaled by duration, bounded by duration-scaled human ceilings (ERR-09, W6-S3-03)
  const commonCount = solved.commonCount;
  const [captureMin, captureMax] = rival.captureByGrid?.[gridSize] || [rival.captureMin, rival.captureMax];
  const captureRate = rng.float(captureMin, captureMax);
  const { minBound, maxBound, dScale } = computeRivalWordBounds(rival, gridSize, durationSec);
  const rawQuota = Math.round(commonCount * captureRate * dScale);
  const ceilingClamped = rawQuota > maxBound;
  const desiredQuota = Math.max(minBound, Math.min(maxBound, rawQuota));

  const picked = [];
  const pickedWordSet = new Set();
  const pickedRoots = new Map();
  let hotSpringsRollsUsed = 0;

  function commitPick(entry) {
    picked.push(entry);
    pickedWordSet.add(entry.word);
    const stem = rootStem(entry.word);
    pickedRoots.set(stem, (pickedRoots.get(stem) || 0) + 1);
  }

  // 1. Optional <= 1 curated Hot Springs Lexicon roll for Tiers 3-4 ONLY (WF-1 §6, CD-WF1-08)
  if (rival.maxHotSpringsRolls > 0 && specimenPool.length > 0 && desiredQuota > 0 && rng.next() < meta.hotSpringsProb) {
    // Prefer specimens within rival's SCOWL tier if available, otherwise any curated Hot Springs specimen on tray
    const inTierSpecimens = specimenPool.filter((e) => e.scowlTier > 0 && e.scowlTier <= rival.scowlMaxTier);
    const specCandidates = inTierSpecimens.length > 0 ? inTierSpecimens : specimenPool;
    const weights = specCandidates.map((e) => candidateWeight(e, rival, meta, ruleset, pickedRoots));
    const idx = pickWeightedIndex(specCandidates, weights, rng);
    commitPick(specCandidates[idx]);
    hotSpringsRollsUsed = 1;
  }

  // 2. Bounded extra-tier SCOWL 40 (Vance <=20%) / SCOWL 40-50 (Mercer <=30%) sample
  const maxExtraAllowed = Math.floor(desiredQuota * rival.extraTierShare);
  const remainingExtra = extraPool.filter((e) => !pickedWordSet.has(e.word));
  const extraTarget =
    maxExtraAllowed > 0 && remainingExtra.length > 0
      ? Math.min(maxExtraAllowed, remainingExtra.length, Math.max(1, Math.round(maxExtraAllowed * rng.float(0.55, 1.0))))
      : 0;

  for (let k = 0; k < extraTarget && picked.length < desiredQuota && remainingExtra.length > 0; k++) {
    const weights = remainingExtra.map((e) => candidateWeight(e, rival, meta, ruleset, pickedRoots));
    const idx = pickWeightedIndex(remainingExtra, weights, rng);
    const chosen = remainingExtra.splice(idx, 1)[0];
    commitPick(chosen);
  }

  // 3. Primary base-tier fill (SCOWL <= min(rival.scowlMaxTier, 35))
  const remainingBase = basePool.filter((e) => !pickedWordSet.has(e.word));
  while (picked.length < desiredQuota && remainingBase.length > 0) {
    const weights = remainingBase.map((e) => candidateWeight(e, rival, meta, ruleset, pickedRoots));
    const idx = pickWeightedIndex(remainingBase, weights, rng);
    const chosen = remainingBase.splice(idx, 1)[0];
    commitPick(chosen);
  }

  // 4. Schedule discovery timestamps and score in chronological discovery order
  const scheduled = assignDiscoveryTimestamps(picked, rival, meta, durationSec, rng, ruleset);
  const awardedSpecimenCards = new Set();
  const claims = [];
  let grossScore = 0;

  for (let i = 0; i < scheduled.length; i++) {
    const { entry, foundAtMs } = scheduled[i];
    const scored = scoreWord({
      word: entry.word,
      veinHits: entry.maxVeinHits,
      gridSize,
      ruleset,
      specimenMap,
      awardedSpecimenCards,
    });
    if (scored.specimenBonusAwarded && scored.specimenCardId) {
      awardedSpecimenCards.add(scored.specimenCardId);
    }
    grossScore += scored.totalPoints;
    claims.push({
      word: entry.word,
      length: entry.length,
      path: [...entry.bestPath],
      scowlCode: entry.scowlCode,
      scowlTier: entry.scowlTier,
      isCommon: entry.isCommon,
      basePoints: scored.basePoints,
      veinHits: scored.veinHits,
      veinMultiplier: scored.veinMultiplier,
      isBridge: scored.isBridge,
      specimenCardId: scored.specimenCardId,
      isSpecimen: scored.isSpecimen,
      specimenBonus: scored.specimenBonus,
      specimenBonusAwarded: scored.specimenBonusAwarded,
      points: scored.totalPoints,
      foundAtMs,
    });
  }

  const cCommonInfo = computeCCommon(solved, { gridSize, ruleset });

  return {
    rivalId: rival.id,
    rivalName: rival.name,
    rivalRole: rival.role,
    tier: rival.tier,
    boardSeed,
    gridSize,
    durationSec,
    ruleset,
    quota: desiredQuota,
    rawQuota,
    minBound,
    maxBound,
    ceilingClamped,
    hotSpringsRollsUsed,
    claims,
    totalWords: claims.length,
    grossScore,
    cCommon: cCommonInfo.cCommon,
  };
}

// Quiet mid-round Rival Activity Pip telemetry (CD-WF1-09: strictly claim count, zero live lead/gap).
export function getRivalClaimsUpTo(rivalPlan, elapsedMs) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  const claims = rivalPlan && Array.isArray(rivalPlan.claims) ? rivalPlan.claims : [];
  let claimsFiled = 0;
  let latestClaimAtMs = null;
  let nextClaimAtMs = null;

  for (let i = 0; i < claims.length; i++) {
    const at = claims[i].foundAtMs;
    if (at <= t) {
      claimsFiled++;
      latestClaimAtMs = at;
    } else {
      nextClaimAtMs = at;
      break;
    }
  }

  return {
    claimsFiled,
    latestClaimAtMs,
    nextClaimAtMs,
  };
}

function normalizePlayerClaims(playerClaims, opts) {
  if (!Array.isArray(playerClaims) || playerClaims.length === 0) return [];
  const allPreScored = playerClaims.every(
    (c) => c && typeof c === 'object' && typeof c.word === 'string' && typeof c.points === 'number',
  );
  if (allPreScored) {
    const seen = new Set();
    const out = [];
    for (let i = 0; i < playerClaims.length; i++) {
      const c = playerClaims[i];
      const w = normalizeWord(c.word);
      if (!w || seen.has(w)) continue;
      seen.add(w);
      const specId = c.specimenCardId ?? lookupSpecimenCardId(w, opts.specimenMap);
      out.push({
        ...c,
        word: w,
        length: c.length ?? w.length,
        points: Math.max(0, Math.floor(c.points)),
        specimenCardId: specId || null,
        isSpecimen: Boolean(specId || c.isSpecimen),
        isBridge: Boolean(c.isBridge),
      });
    }
    return out;
  }

  const scored = scoreClaimedWords(playerClaims, {
    gridSize: opts.gridSize,
    ruleset: opts.ruleset,
    veinIndices: opts.veinIndices,
    faces: opts.faces,
    specimenMap: opts.specimenMap,
  });
  return scored.entries.map((e) => ({
    ...e,
    points: e.totalPoints,
  }));
}

// Settles an AI Rival match via case-insensitive word-string Contested-Claim cancellation:
// - Shared words cancel to 0 pts for BOTH sides (independent of trace path, ERR-09).
// - Specimen unlock immunity: contested Specimen words STILL unlock permanently for the player (WF-1 §4).
// - Personal Assay Rank evaluates Gross Tray Haul; Match Victory/Margin evaluates Net Clear Claims (ERR-09).
// - Exact Net Clear Claim ties resolve explicitly as 'Shared Claim — Tie' (ERR-09).
export function settleRivalMatch(playerClaims, rivalPlan, opts = {}) {
  const gridSize = opts.gridSize ?? rivalPlan.gridSize ?? 4;
  const durationSec = opts.durationSec ?? rivalPlan.durationSec ?? SCORING.defaultDurationSec;
  const ruleset = opts.ruleset ?? rivalPlan.ruleset ?? 'quartz';
  const solved = opts.solved || (opts.board && opts.board.solved) || null;
  const veinIndices = opts.veinIndices ?? (opts.board && opts.board.veinIndices) ?? (solved && solved.veinIndices) ?? [];
  const faces = opts.faces ?? (opts.board && opts.board.faces) ?? (solved && solved.faces) ?? null;

  const playerEntries = normalizePlayerClaims(playerClaims, {
    gridSize,
    ruleset,
    veinIndices,
    faces,
    specimenMap: opts.specimenMap || null,
  });
  const rivalEntries = Array.isArray(rivalPlan.claims) ? rivalPlan.claims : [];

  const rivalByWord = new Map();
  for (let i = 0; i < rivalEntries.length; i++) {
    const r = rivalEntries[i];
    rivalByWord.set(normalizeWord(r.word), r);
  }
  const playerByWord = new Map();
  for (let i = 0; i < playerEntries.length; i++) {
    const p = playerEntries[i];
    playerByWord.set(normalizeWord(p.word), p);
  }

  const playerClearClaims = [];
  const playerContestedClaims = [];
  const rivalClearClaims = [];
  const rivalContestedClaims = [];
  const contestedWords = [];
  const unlockedSpecimenSet = new Set();
  const contestedSpecimensStillUnlocked = [];

  let playerGrossScore = 0;
  let playerContestedScore = 0;
  let playerNetScore = 0;

  for (let i = 0; i < playerEntries.length; i++) {
    const p = playerEntries[i];
    const w = p.word;
    playerGrossScore += p.points;

    // Specimen unlock immunity: ALL valid player Specimen claims unlock permanently (clear OR contested!)
    if (p.specimenCardId) {
      unlockedSpecimenSet.add(p.specimenCardId);
    }

    const rMatch = rivalByWord.get(w);
    if (rMatch) {
      playerContestedScore += p.points;
      const contestedItem = {
        word: w,
        playerPoints: p.points,
        rivalPoints: rMatch.points,
        cancelledPoints: p.points,
        isSpecimen: Boolean(p.isSpecimen || rMatch.isSpecimen),
        specimenCardId: p.specimenCardId || rMatch.specimenCardId || null,
        isBridge: Boolean(p.isBridge || rMatch.isBridge),
      };
      playerContestedClaims.push({ ...p, contested: true, netPoints: 0 });
      contestedWords.push(contestedItem);
      if (p.specimenCardId) {
        contestedSpecimensStillUnlocked.push({
          word: w,
          specimenCardId: p.specimenCardId,
          unlocked: true,
        });
      }
    } else {
      playerNetScore += p.points;
      playerClearClaims.push({ ...p, contested: false, netPoints: p.points });
    }
  }

  let rivalGrossScore = 0;
  let rivalContestedScore = 0;
  let rivalNetScore = 0;

  for (let i = 0; i < rivalEntries.length; i++) {
    const r = rivalEntries[i];
    const w = normalizeWord(r.word);
    rivalGrossScore += r.points;
    if (playerByWord.has(w)) {
      rivalContestedScore += r.points;
      rivalContestedClaims.push({ ...r, contested: true, netPoints: 0 });
    } else {
      rivalNetScore += r.points;
      rivalClearClaims.push({ ...r, contested: false, netPoints: r.points });
    }
  }

  // Heartbreaker Cancellation: highest-value contested claim lost by the player
  let heartbreaker = null;
  for (let i = 0; i < contestedWords.length; i++) {
    const cw = contestedWords[i];
    if (
      !heartbreaker ||
      cw.playerPoints > heartbreaker.playerPoints ||
      (cw.playerPoints === heartbreaker.playerPoints && cw.rivalPoints > heartbreaker.rivalPoints) ||
      (cw.playerPoints === heartbreaker.playerPoints && cw.rivalPoints === heartbreaker.rivalPoints && cw.word < heartbreaker.word)
    ) {
      heartbreaker = cw;
    }
  }

  const { outcome, netMargin, outcomeLabel } = resolveRivalOutcome({ playerNetScore, rivalNetScore });

  // ERR-09: Personal Assay Rank evaluates Gross Tray Haul (not Net Clear Claims)
  const cCommonVal =
    typeof opts.cCommon === 'number'
      ? opts.cCommon
      : solved
        ? computeCCommon(solved, { gridSize, ruleset }).cCommon
        : rivalPlan.cCommon ?? 0;
  const playerAssayRank = evaluateAssayRank(playerGrossScore, cCommonVal, gridSize, durationSec, ruleset);

  // ERR-01: Dynamic Beat 1B strike-through stride <= 800ms
  const beat1BStrideMs = computeBeat1BStrideMs(contestedWords.length);
  const beat1BTotalMs = contestedWords.length > 0 ? contestedWords.length * beat1BStrideMs : 0;

  return {
    rivalId: rivalPlan.rivalId,
    rivalName: rivalPlan.rivalName,
    tier: rivalPlan.tier,
    gridSize,
    durationSec,
    ruleset,
    playerGrossScore,
    playerContestedScore,
    playerNetScore,
    rivalGrossScore,
    rivalContestedScore,
    rivalNetScore,
    netMargin,
    outcome,
    outcomeLabel,
    isTie: outcome === 'tie',
    playerAssayRank,
    playerClearClaims,
    playerContestedClaims,
    rivalClearClaims,
    rivalContestedClaims,
    contestedWords,
    contestedCount: contestedWords.length,
    heartbreaker,
    playerUnlockedSpecimens: Array.from(unlockedSpecimenSet),
    contestedSpecimensStillUnlocked,
    beat1BStrideMs,
    beat1BTotalMs,
  };
}

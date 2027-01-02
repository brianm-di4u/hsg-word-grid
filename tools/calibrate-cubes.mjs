#!/usr/bin/env node
// M4 Monte Carlo Calibration Gate for Quartz Scramble (hsg-word-grid).
// Validates over:
//   1. 10,000 deterministic seeds for 4x4 & 10,000 deterministic seeds for 5x5:
//      - < 10% first-try seed rerolls
//      - >= 99% solvability (passedAllGates within <= 32 nonces)
//      - >= 92% reachable 5+L SCOWL-35 Twin-Vein Bridges (first-try & final)
//      - 100% Chebyshev >= 2 Vein spacing (0% adjacent Veins)
//      - < 1.5 ms average sync DAWG DFS solve time
//      - 40%..55% natural 4x4 Specimen incidence (ERR-05, CD-WF6-05)
//      - >= 2.0% appearance rate on ALL 28 Specimen cards (4x4 & 5x5)
//   2. 500 simulated matches per AI Rival tier (4x4 & 5x5):
//      - Strictly monotonic human win-rate curve (Boone > Holloway > Vance > Mercer)
//      - Strictly monotonic rival gross & net scores (Boone < Holloway < Vance < Mercer)
//      - 100% adherence to per-tier human wordBounds ceilings on 4x4 & 5x5
//      - 0% unauthorized raw-ENABLE (scowlTier === 0) rival words
//      - 100% exact Gross - Contested === Net ledger reconciliation
//   3. 30 consecutive Daily Dig dates:
//      - 100% solvability, 100% >= 1 Specimen guarantee, 100% Official/Classic tray parity, 30/30 distinct trays
//   4. Visit-1 (completedRounds === 0) & Solo/Relaxed Anti-Drought (consecutiveZeroSpecimenRounds >= 2):
//      - 100% >= 1 Specimen guarantee within <= 32 nonces
//
// Authoritative spec: WF-1 §3/§5/§6, WF-3 §5C, WF-6 §1/ERR-05/ERR-09, W6-S1-07.
// Pure Node ESM; zero Math.random(); runs offline (works with or without HSG_WORKSPACE).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ASSET_BUDGETS,
  GRID_CONFIGS,
  RIVAL_IDS,
  RIVALS,
  SPECIMEN_CONFIG,
} from '../src/js/config.js';
import { loadDict } from '../src/js/dict.js';
import { createRng, deriveSeed } from '../src/js/rng.js';
import {
  buildSpecimenWordMap,
  countTrayFaceStats,
  generateBoard,
  generateDailyBoard,
  hasValidVeinSpacing,
  rollRawFaces,
  selectVeinIndices,
  solveBoard,
} from '../src/js/board.js';
import { computeRivalWordBounds, precommitRivalPlan, rootStem, settleRivalMatch } from '../src/js/rivals.js';
import { lookupSpecimenCardId } from '../src/js/scoring.js';

export const M4_THRESHOLDS = Object.freeze({
  maxRerollRate: 0.1, // < 10%
  minSolvabilityRate: 0.99, // >= 99%
  minBridgeRate: 0.92, // >= 92% reachable 5+L Twin-Vein Bridges
  natural4x4SpecimenMin: SPECIMEN_CONFIG.natural4x4MinRate, // 0.40
  natural4x4SpecimenMax: SPECIMEN_CONFIG.natural4x4MaxRate, // 0.55
  minPerCardRate: SPECIMEN_CONFIG.perCardMinAppearanceRate, // 0.02
  maxAvgSolveMs: ASSET_BUDGETS.maxSyncDfsMs, // 1.5 ms
  maxRivalCeilingSaturation: 0.2, // W6-S3-03: < 20% ceiling clamping across 120s/180s/300s
  maxDurationWinRateDrift: 0.18, // W6-S3-03: <= 18pp human win-rate drift between 180s and 120s/300s
  noviceBooneWinMin: 0.65, // W6-S3-03: skill=0.25 vs Boone competitive floor (65%)
  noviceBooneWinMax: 0.9, // W6-S3-03: skill=0.25 vs Boone competitive ceiling (90%)
  noviceHollowayWinMin: 0.25, // W6-S3-02: skill=0.25 vs Holloway novice win floor (25%)
  maxAdjacentTierDrop: 0.6, // W6-S3-03 / W6-S3-02: <= 60pp adjacent tier drop at skill=0.25, 0.50, and 0.75
});

// Deterministic skill-distributed human benchmark population simulator (casual -> expert)
// for evaluating strictly monotonic AI Rival win-rate curves & Contested-Claim overlap across 500 matches/tier.
export function simulateHumanClaims(board, specimenMap, seedKey, durationSec = 180, opts = {}) {
  const solved = board.solved;
  const gridSize = board.gridSize;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const hasFixedSkill = typeof opts.fixedSkill === 'number' && Number.isFinite(opts.fixedSkill);
  const skillTag = hasFixedSkill ? Math.round(opts.fixedSkill * 1000) : 'pop';
  const rng = createRng(deriveSeed(board.baseSeed, 'm4-human-bench', gridSize, seedKey, durationSec, ruleset, skillTag));

  // Draw a simulated human skill percentile s in [0, 1] (triangular-like blend centered at intermediate skill)
  const skill = hasFixedSkill ? Math.max(0, Math.min(1, opts.fixedSkill)) : (rng.next() + rng.next()) * 0.5;
  const maxScowl = skill > 0.72 ? 50 : skill > 0.45 ? 40 : 35;

  const pool = [];
  for (const entry of solved.words.values()) {
    if (entry.scowlTier > 0 && entry.scowlTier <= maxScowl) pool.push(entry);
  }
  pool.sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));

  const dScale = durationSec === 120 ? 0.72 : durationSec === 300 ? 1.35 : 1.0;
  const maxScale = dScale >= 1 ? dScale : 1 - (1 - dScale) * 0.5;
  const minBound = Math.max(4, Math.round((gridSize === 5 ? 14 : 12) * Math.min(1, dScale)));
  const maxBound = Math.round((gridSize === 5 ? 72 : 64) * maxScale);
  const captureRate = gridSize === 5 ? (0.16 + skill * 0.34) : (0.22 + skill * 0.46);
  const desired = Math.max(minBound, Math.min(maxBound, Math.round(solved.commonCount * captureRate * dScale)));
  const veinBias = ruleset === 'classic' ? 0 : (0.15 + skill * 0.65);
  const len5Boost = 0.7 + skill * 1.8;
  const len6Boost = 0.25 + skill * 2.4;

  const picked = [];
  const pickedRoots = new Map();
  const remaining = pool.slice();

  while (picked.length < desired && remaining.length > 0) {
    let totalW = 0;
    const weights = new Array(remaining.length);
    for (let i = 0; i < remaining.length; i++) {
      const e = remaining[i];
      let w =
        e.length <= 3
          ? 2.0 - skill * 1.4
          : e.length === 4
            ? 1.9 - skill * 0.6
            : e.length === 5
              ? len5Boost
              : len6Boost;
      if (e.scowlTier <= 10) w *= 1.3 - skill * 0.25;
      else if (e.scowlTier <= 20) w *= 1.1;
      else if (e.scowlTier > 35) w *= 0.45;
      if (ruleset !== 'classic') {
        if (e.maxVeinHits >= 2) w *= 1 + veinBias * 3.8;
        else if (e.maxVeinHits === 1) w *= 1 + veinBias * 1.8;
      }
      if (lookupSpecimenCardId(e.word, specimenMap)) w *= 1.35;
      const stem = rootStem(e.word);
      const c = pickedRoots.get(stem) || 0;
      if (c === 1) w *= 2.0;
      else if (c === 2) w *= 1.35;
      weights[i] = Math.max(0.01, w);
      totalW += weights[i];
    }

    let r = rng.next() * totalW;
    let idx = remaining.length - 1;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    const chosen = remaining.splice(idx, 1)[0];
    picked.push({
      word: chosen.word,
      path: [...chosen.bestPath],
      veinHits: chosen.maxVeinHits,
    });
    const stem = rootStem(chosen.word);
    pickedRoots.set(stem, (pickedRoots.get(stem) || 0) + 1);
  }

  return picked;
}

export function calibrateGrid(dict, cubes, specData, gridSize, seedsCount = 10000) {
  const cfg = GRID_CONFIGS[gridSize];
  const specMap = buildSpecimenWordMap(specData);
  const cardHits = new Map(specData.cards.map((c) => [c.id, 0]));

  let rerolledSeeds = 0;
  let totalRerolls = 0;
  let passedAllCount = 0;
  let firstTryBridgePass = 0;
  let finalBridgePass = 0;
  let validVeinSpacingCount = 0;
  let naturalSpecimenBoards = 0;
  let totalSolveMs = 0;
  let totalWords = 0;
  let totalCommonWords = 0;
  let totalBridges = 0;

  for (let i = 1; i <= seedsCount; i++) {
    const seed = `m4-cal-${gridSize}x${gridSize}-${i}`;
    const board = generateBoard(dict, cubes, {
      gridSize,
      seed,
      specimens: specMap,
    });

    if (board.passedAllGates) passedAllCount++;
    if (board.nonce > 0) {
      rerolledSeeds++;
      totalRerolls += board.rerolls;
      // Measure true first-try reachable 5+L Twin-Vein Bridge incidence on nonce 0
      const r0 = createRng(deriveSeed(board.baseSeed, 'roll', gridSize, 0));
      const f0 = rollRawFaces(gridSize, cubes, r0);
      const { vowelCount, rareCount } = countTrayFaceStats(f0);
      if (vowelCount >= cfg.gates.minVowels && vowelCount <= cfg.gates.maxVowels && rareCount <= cfg.gates.maxRare) {
        const s0 = solveBoard(f0, dict, { gridSize, trackBridgeMasks: true });
        const v0 = selectVeinIndices(s0, gridSize, createRng(deriveSeed(board.baseSeed, 'vein', gridSize, 0)));
        if (v0.bridges5Plus >= cfg.minBridges5Plus) firstTryBridgePass++;
      }
    } else if (board.bridges5Plus >= cfg.minBridges5Plus) {
      firstTryBridgePass++;
    }

    if (board.bridges5Plus >= cfg.minBridges5Plus) finalBridgePass++;
    if (hasValidVeinSpacing(board.veinIndices, gridSize)) validVeinSpacingCount++;
    totalSolveMs += board.solved.solveMs;
    totalWords += board.solved.wordCount;
    totalCommonWords += board.solved.commonCount;
    totalBridges += board.bridges5Plus;

    if (board.specimenCardIds.length > 0) {
      naturalSpecimenBoards++;
      for (let k = 0; k < board.specimenCardIds.length; k++) {
        const cid = board.specimenCardIds[k];
        cardHits.set(cid, (cardHits.get(cid) || 0) + 1);
      }
    }
  }

  const perCardRates = {};
  let minCard = { id: null, rate: Infinity };
  let maxCard = { id: null, rate: -1 };
  for (const [cid, count] of cardHits.entries()) {
    const rate = count / seedsCount;
    perCardRates[cid] = +rate.toFixed(5);
    if (rate < minCard.rate) minCard = { id: cid, rate };
    if (rate > maxCard.rate) maxCard = { id: cid, rate };
  }

  return {
    gridSize,
    seedsCount,
    rerollRate: rerolledSeeds / seedsCount,
    avgRerolls: totalRerolls / seedsCount,
    solvabilityRate: passedAllCount / seedsCount,
    firstTryBridgeRate: firstTryBridgePass / seedsCount,
    finalBridgeRate: finalBridgePass / seedsCount,
    validVeinSpacingRate: validVeinSpacingCount / seedsCount,
    naturalSpecimenRate: naturalSpecimenBoards / seedsCount,
    avgSolveMs: totalSolveMs / seedsCount,
    avgWords: totalWords / seedsCount,
    avgCommonWords: totalCommonWords / seedsCount,
    avgBridges5Plus: totalBridges / seedsCount,
    minCard,
    maxCard,
    perCardRates,
  };
}

export function calibrateRivals(dict, cubes, specData, gridSize, matchesPerTier = 500, durationSec = 180, ruleset = 'quartz') {
  const effectiveRuleset = ruleset === 'classic' ? 'classic' : 'quartz';
  const specMap = buildSpecimenWordMap(specData);
  const stats = {};
  for (const id of RIVAL_IDS) {
    stats[id] = {
      rivalId: id,
      tier: RIVALS[id].tier,
      durationSec,
      ruleset: effectiveRuleset,
      matches: matchesPerTier,
      humanWins: 0,
      humanLosses: 0,
      ties: 0,
      totalRivalWords: 0,
      maxRivalWords: 0,
      ceilingClamps: 0,
      boundsViolations: 0,
      unauthorizedRawEnableWords: 0,
      hotSpringsRollsTotal: 0,
      hotSpringsRollViolations: 0,
      ledgerMismatches: 0,
      totalRivalGross: 0,
      totalRivalNet: 0,
      totalHumanGross: 0,
      totalHumanNet: 0,
      totalOverlapRatio: 0,
    };
  }

  for (let m = 1; m <= matchesPerTier; m++) {
    const board = generateBoard(dict, cubes, {
      gridSize,
      seed: `m4-rival-${gridSize}x${gridSize}-${m}`,
      ruleset: effectiveRuleset,
      specimens: specMap,
    });
    const humanClaims = simulateHumanClaims(board, specMap, m, durationSec, { ruleset: effectiveRuleset });

    for (const rivalId of RIVAL_IDS) {
      const cfg = RIVALS[rivalId];
      const st = stats[rivalId];
      const { maxBound } = computeRivalWordBounds(cfg, gridSize, durationSec);
      const plan = precommitRivalPlan(board, rivalId, {
        durationSec,
        ruleset: effectiveRuleset,
        specimenMap: specMap,
      });

      st.totalRivalWords += plan.totalWords;
      if (plan.totalWords > st.maxRivalWords) st.maxRivalWords = plan.totalWords;
      if (plan.ceilingClamped) st.ceilingClamps++;
      if (plan.totalWords > maxBound) st.boundsViolations++;
      st.hotSpringsRollsTotal += plan.hotSpringsRollsUsed;
      if (plan.hotSpringsRollsUsed > cfg.maxHotSpringsRolls) st.hotSpringsRollViolations++;

      for (let i = 0; i < plan.claims.length; i++) {
        const c = plan.claims[i];
        const isAllowedSpecimen = cfg.maxHotSpringsRolls > 0 && specMap.has(c.word);
        if (!isAllowedSpecimen && (c.scowlTier === 0 || c.scowlTier > cfg.scowlMaxTier)) {
          st.unauthorizedRawEnableWords++;
        }
      }

      const settled = settleRivalMatch(humanClaims, plan, {
        board,
        gridSize,
        durationSec,
        ruleset: effectiveRuleset,
        specimenMap: specMap,
      });

      if (
        settled.playerGrossScore - settled.playerContestedScore !== settled.playerNetScore ||
        settled.rivalGrossScore - settled.rivalContestedScore !== settled.rivalNetScore
      ) {
        st.ledgerMismatches++;
      }

      if (settled.outcome === 'win') st.humanWins++;
      else if (settled.outcome === 'loss') st.humanLosses++;
      else st.ties++;

      st.totalRivalGross += settled.rivalGrossScore;
      st.totalRivalNet += settled.rivalNetScore;
      st.totalHumanGross += settled.playerGrossScore;
      st.totalHumanNet += settled.playerNetScore;
      st.totalOverlapRatio += humanClaims.length > 0 ? settled.contestedCount / humanClaims.length : 0;
    }
  }

  const summary = {};
  for (const id of RIVAL_IDS) {
    const s = stats[id];
    summary[id] = {
      ...s,
      humanWinRate: s.humanWins / s.matches,
      humanLossRate: s.humanLosses / s.matches,
      tieRate: s.ties / s.matches,
      avgRivalWords: s.totalRivalWords / s.matches,
      ceilingSaturationRate: s.ceilingClamps / s.matches,
      avgRivalGross: s.totalRivalGross / s.matches,
      avgRivalNet: s.totalRivalNet / s.matches,
      avgHumanGross: s.totalHumanGross / s.matches,
      avgHumanNet: s.totalHumanNet / s.matches,
      avgOverlapRate: s.totalOverlapRatio / s.matches,
    };
  }

  return { gridSize, durationSec, ruleset: effectiveRuleset, matchesPerTier, tiers: summary };
}

export function calibrateRivalDurations(dict, cubes, specData, gridSize, matchesPerTier = 300, precomputed180 = null, ruleset = 'quartz') {
  const effectiveRuleset = ruleset === 'classic' ? 'classic' : 'quartz';
  const byDuration = {
    120: calibrateRivals(dict, cubes, specData, gridSize, matchesPerTier, 120, effectiveRuleset),
    180: precomputed180 || calibrateRivals(dict, cubes, specData, gridSize, matchesPerTier, 180, effectiveRuleset),
    300: calibrateRivals(dict, cubes, specData, gridSize, matchesPerTier, 300, effectiveRuleset),
  };
  return { gridSize, ruleset: effectiveRuleset, matchesPerTier, byDuration };
}

export function calibrateRivalSkillBands(dict, cubes, specData, gridSize = 4, opts = {}) {
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const durationSec = opts.durationSec ?? 180;
  const matchesPerBand = opts.matchesPerBand ?? 150;
  const skills = Array.isArray(opts.skills) && opts.skills.length ? opts.skills : [0.25, 0.5, 0.75, 0.9];
  const specMap = buildSpecimenWordMap(specData);

  const boards = [];
  for (let m = 1; m <= matchesPerBand; m++) {
    boards.push(
      generateBoard(dict, cubes, {
        gridSize,
        seed: `m4-skill-${gridSize}x${gridSize}-${m}`,
        ruleset,
        specimens: specMap,
      }),
    );
  }

  const bands = {};
  for (let si = 0; si < skills.length; si++) {
    const skill = skills[si];
    const key = skill.toFixed(2);
    const wins = Object.fromEntries(RIVAL_IDS.map((id) => [id, 0]));
    for (let m = 0; m < boards.length; m++) {
      const board = boards[m];
      const humanClaims = simulateHumanClaims(board, specMap, m + 1, durationSec, { ruleset, fixedSkill: skill });
      for (const rivalId of RIVAL_IDS) {
        const plan = precommitRivalPlan(board, rivalId, { durationSec, ruleset, specimenMap: specMap });
        const settled = settleRivalMatch(humanClaims, plan, {
          board,
          gridSize,
          durationSec,
          ruleset,
          specimenMap: specMap,
        });
        if (settled.outcome === 'win') wins[rivalId]++;
      }
    }
    const winRates = Object.fromEntries(RIVAL_IDS.map((id) => [id, wins[id] / matchesPerBand]));
    const drops = [];
    for (let i = 0; i < RIVAL_IDS.length - 1; i++) {
      drops.push(winRates[RIVAL_IDS[i]] - winRates[RIVAL_IDS[i + 1]]);
    }
    bands[key] = {
      skill,
      matches: matchesPerBand,
      winRates,
      adjacentDrops: drops,
      maxAdjacentDrop: Math.max(...drops),
    };
  }

  return { gridSize, durationSec, ruleset, matchesPerBand, bands };
}

export function calibrateDailyAndSampling(dict, cubes, specData, opts = {}) {
  const dailyDays = opts.dailyDays ?? 30;
  const samplingTrials = opts.samplingTrials ?? 500;
  const specMap = buildSpecimenWordMap(specData);

  // 1. 30 consecutive Daily Dig dates (2026-12-01 .. 2026-12-30)
  const seenTrays = new Set();
  let dailyPassed = 0;
  let dailySpecimenHits = 0;
  let dailyParityOk = 0;

  for (let d = 1; d <= dailyDays; d++) {
    const dt = new Date(Date.UTC(2026, 11, d));
    const dateStr = dt.toISOString().slice(0, 10);
    const official = generateDailyBoard(dict, cubes, dateStr, { ruleset: 'quartz', specimens: specMap });
    const classic = generateDailyBoard(dict, cubes, dateStr, { ruleset: 'classic', specimens: specMap });

    if (official.passedAllGates && classic.passedAllGates) dailyPassed++;
    if (official.specimenHits >= 1 && classic.specimenHits >= 1) dailySpecimenHits++;
    const sameFaces = official.faces.join(',') === classic.faces.join(',');
    const sameVeins = official.veinIndices.join(',') === classic.veinIndices.join(',');
    const sameCards = official.specimenCardIds.join(',') === classic.specimenCardIds.join(',');
    if (sameFaces && sameVeins && sameCards) dailyParityOk++;
    seenTrays.add(official.faces.join(''));
  }

  // 2. Visit-1 (completedRounds === 0) & Solo/Relaxed Anti-Drought (consecutiveZeroSpecimenRounds === 2)
  let visit1SpecimenOk = 0;
  let visit1Passed = 0;
  let droughtSpecimenOk = 0;
  let droughtPassed = 0;

  for (let i = 1; i <= samplingTrials; i++) {
    const v1 = generateBoard(dict, cubes, {
      gridSize: 4,
      seed: `m4-visit1-${i}`,
      mode: 'solo',
      completedRounds: 0,
      specimens: specMap,
    });
    if (v1.passedAllGates) visit1Passed++;
    if (v1.specimenHits >= 1) visit1SpecimenOk++;

    const ad = generateBoard(dict, cubes, {
      gridSize: 4,
      seed: `m4-drought-${i}`,
      mode: 'solo',
      completedRounds: 5,
      consecutiveZeroSpecimenRounds: SPECIMEN_CONFIG.antiDroughtZeroRoundsThreshold,
      specimens: specMap,
    });
    if (ad.passedAllGates) droughtPassed++;
    if (ad.specimenHits >= 1) droughtSpecimenOk++;
  }

  return {
    daily: {
      days: dailyDays,
      passedRate: dailyPassed / dailyDays,
      specimenGuaranteeRate: dailySpecimenHits / dailyDays,
      officialClassicParityRate: dailyParityOk / dailyDays,
      distinctTrays: seenTrays.size,
    },
    visit1: {
      trials: samplingTrials,
      passedRate: visit1Passed / samplingTrials,
      specimenGuaranteeRate: visit1SpecimenOk / samplingTrials,
    },
    antiDrought: {
      trials: samplingTrials,
      passedRate: droughtPassed / samplingTrials,
      specimenGuaranteeRate: droughtSpecimenOk / samplingTrials,
    },
  };
}

export function evaluateM4Gates(results, opts = {}) {
  const failures = [];
  const checkPerCardFloor = opts.checkPerCardFloor ?? true;
  const checkNaturalEnvelope = opts.checkNaturalEnvelope ?? true;

  for (const gridKey of [4, 5]) {
    const g = results.grids[gridKey];
    if (g.rerollRate >= M4_THRESHOLDS.maxRerollRate) {
      failures.push(`${gridKey}x${gridKey} rerollRate ${(g.rerollRate * 100).toFixed(2)}% >= 10%`);
    }
    if (g.solvabilityRate < M4_THRESHOLDS.minSolvabilityRate) {
      failures.push(`${gridKey}x${gridKey} solvability ${(g.solvabilityRate * 100).toFixed(2)}% < 99%`);
    }
    if (g.firstTryBridgeRate < M4_THRESHOLDS.minBridgeRate) {
      failures.push(`${gridKey}x${gridKey} first-try 5+L Twin-Vein Bridge rate ${(g.firstTryBridgeRate * 100).toFixed(2)}% < 92%`);
    }
    if (g.finalBridgeRate < M4_THRESHOLDS.minBridgeRate) {
      failures.push(`${gridKey}x${gridKey} final 5+L Twin-Vein Bridge rate ${(g.finalBridgeRate * 100).toFixed(2)}% < 92%`);
    }
    if (g.validVeinSpacingRate < 1) {
      failures.push(`${gridKey}x${gridKey} Chebyshev >= 2 Vein spacing violated (${(g.validVeinSpacingRate * 100).toFixed(2)}%)`);
    }
    if (g.avgSolveMs >= M4_THRESHOLDS.maxAvgSolveMs) {
      failures.push(`${gridKey}x${gridKey} avg sync DFS solve ${g.avgSolveMs.toFixed(3)}ms >= 1.5ms`);
    }
    if (gridKey === 4 && checkNaturalEnvelope) {
      if (g.naturalSpecimenRate < M4_THRESHOLDS.natural4x4SpecimenMin || g.naturalSpecimenRate > M4_THRESHOLDS.natural4x4SpecimenMax) {
        failures.push(
          `4x4 natural Specimen incidence ${(g.naturalSpecimenRate * 100).toFixed(2)}% outside [40%, 55%]`,
        );
      }
    }
    if (checkPerCardFloor && g.minCard.rate < M4_THRESHOLDS.minPerCardRate) {
      failures.push(
        `${gridKey}x${gridKey} min Specimen card ${g.minCard.id} rate ${(g.minCard.rate * 100).toFixed(2)}% < 2.0%`,
      );
    }
  }

  function checkRivalTierSet(tiers, labelPrefix) {
    const winRates = RIVAL_IDS.map((id) => tiers[id].humanWinRate);
    const grossScores = RIVAL_IDS.map((id) => tiers[id].avgRivalGross);
    const netScores = RIVAL_IDS.map((id) => tiers[id].avgRivalNet);

    for (let i = 0; i < RIVAL_IDS.length - 1; i++) {
      const a = RIVAL_IDS[i];
      const b = RIVAL_IDS[i + 1];
      if (!(winRates[i] > winRates[i + 1])) {
        failures.push(
          `${labelPrefix} rival win-rate curve not strictly monotonic: ${a}=${(winRates[i] * 100).toFixed(1)}% <= ${b}=${(winRates[i + 1] * 100).toFixed(1)}%`,
        );
      }
      if (!(grossScores[i] < grossScores[i + 1])) {
        failures.push(
          `${labelPrefix} rival avgGross not strictly monotonic: ${a}=${grossScores[i].toFixed(1)} >= ${b}=${grossScores[i + 1].toFixed(1)}`,
        );
      }
      if (!(netScores[i] < netScores[i + 1])) {
        failures.push(
          `${labelPrefix} rival avgNet not strictly monotonic: ${a}=${netScores[i].toFixed(1)} >= ${b}=${netScores[i + 1].toFixed(1)}`,
        );
      }
    }

    for (const id of RIVAL_IDS) {
      if (tiers[id].boundsViolations > 0) {
        failures.push(`${labelPrefix} rival ${id} exceeded human wordBounds ${tiers[id].boundsViolations} times`);
      }
      if (typeof tiers[id].ceilingSaturationRate === 'number' && tiers[id].ceilingSaturationRate >= M4_THRESHOLDS.maxRivalCeilingSaturation) {
        failures.push(
          `${labelPrefix} 180s rival ${id} ceiling saturation ${(tiers[id].ceilingSaturationRate * 100).toFixed(1)}% >= 20%`,
        );
      }
      if (tiers[id].unauthorizedRawEnableWords > 0) {
        failures.push(`${labelPrefix} rival ${id} played ${tiers[id].unauthorizedRawEnableWords} unauthorized raw-ENABLE words`);
      }
      if (tiers[id].hotSpringsRollViolations > 0) {
        failures.push(`${labelPrefix} rival ${id} exceeded maxHotSpringsRolls`);
      }
      if (tiers[id].ledgerMismatches > 0) {
        failures.push(`${labelPrefix} rival ${id} had ${tiers[id].ledgerMismatches} Gross-Contested!=Net mismatches`);
      }
    }
  }

  for (const gridKey of [4, 5]) {
    const r = results.rivals[gridKey].tiers;
    checkRivalTierSet(r, `${gridKey}x${gridKey}`);

    // W6-S3-03: Pure Classic AI Rival calibration gate on both 4x4 and 5x5
    const rc = results.rivalsClassic?.[gridKey]?.tiers;
    if (rc) {
      checkRivalTierSet(rc, `${gridKey}x${gridKey} classic`);
    }

    // W6-S3-03: 120s / 300s rival ceiling saturation (<20%), monotonicity, and win-rate parity checks
    const durSet = results.rivalDurations?.[gridKey]?.byDuration;
    if (durSet) {
      const ref180 = durSet[180]?.tiers || r;
      for (const dur of [120, 300]) {
        const dt = durSet[dur]?.tiers;
        if (!dt) continue;
        for (let i = 0; i < RIVAL_IDS.length - 1; i++) {
          const a = RIVAL_IDS[i];
          const b = RIVAL_IDS[i + 1];
          if (!(dt[a].humanWinRate > dt[b].humanWinRate)) {
            failures.push(
              `${gridKey}x${gridKey} ${dur}s rival win-rate curve not strictly monotonic: ${a}=${(dt[a].humanWinRate * 100).toFixed(1)}% <= ${b}=${(dt[b].humanWinRate * 100).toFixed(1)}%`,
            );
          }
          if (!(dt[a].avgRivalGross < dt[b].avgRivalGross)) {
            failures.push(
              `${gridKey}x${gridKey} ${dur}s rival avgGross not strictly monotonic: ${a}=${dt[a].avgRivalGross.toFixed(1)} >= ${b}=${dt[b].avgRivalGross.toFixed(1)}`,
            );
          }
        }
        for (const id of RIVAL_IDS) {
          if (dt[id].boundsViolations > 0) {
            failures.push(`${gridKey}x${gridKey} ${dur}s rival ${id} exceeded duration-scaled wordBounds ${dt[id].boundsViolations} times`);
          }
          if (dt[id].ceilingSaturationRate >= M4_THRESHOLDS.maxRivalCeilingSaturation) {
            failures.push(
              `${gridKey}x${gridKey} ${dur}s rival ${id} ceiling saturation ${(dt[id].ceilingSaturationRate * 100).toFixed(1)}% >= 20%`,
            );
          }
          const drift = Math.abs(dt[id].humanWinRate - ref180[id].humanWinRate);
          if (drift > M4_THRESHOLDS.maxDurationWinRateDrift) {
            failures.push(
              `${gridKey}x${gridKey} ${dur}s vs 180s rival ${id} win-rate parity drift ${(drift * 100).toFixed(1)}pp > ${(M4_THRESHOLDS.maxDurationWinRateDrift * 100).toFixed(0)}pp`,
            );
          }
        }
      }
    }
  }

  // W6-S3-02 / W6-S3-03: Fixed-skill ladder smoothness & novice Boone/Holloway bounds on both 4x4 and 5x5 (Quartz & Pure Classic)
  const checkSkillBands = opts.checkSkillBands ?? true;
  if (checkSkillBands && (results.rivalSkillBands || results.rivalSkillBandsByGrid)) {
    const byGrid = {
      4: results.rivalSkillBands || results.rivalSkillBandsByGrid?.[4] || null,
      5: results.rivalSkillBandsByGrid?.[5] || results.rivalSkillBands5 || null,
    };
    for (const gridKey of [4, 5]) {
      const gridBands = byGrid[gridKey];
      if (!gridBands) continue;
      for (const ruleset of ['quartz', 'classic']) {
        const sb = gridBands[ruleset];
        if (!sb || !sb.bands) continue;
        const b25 = sb.bands['0.25'];
        if (b25) {
          const bw = b25.winRates?.boone;
          if (typeof bw === 'number' && (bw < M4_THRESHOLDS.noviceBooneWinMin || bw > M4_THRESHOLDS.noviceBooneWinMax)) {
            failures.push(
              `${gridKey}x${gridKey} ${ruleset} skill=0.25 vs boone win rate ${(bw * 100).toFixed(1)}% outside [65%, 90%]`,
            );
          }
          const hw = b25.winRates?.holloway;
          if (typeof hw === 'number' && hw < M4_THRESHOLDS.noviceHollowayWinMin) {
            failures.push(
              `${gridKey}x${gridKey} ${ruleset} skill=0.25 vs holloway win rate ${(hw * 100).toFixed(1)}% < ${(M4_THRESHOLDS.noviceHollowayWinMin * 100).toFixed(0)}%`,
            );
          }
        }
        for (const sKey of ['0.25', '0.50', '0.75']) {
          const band = sb.bands[sKey];
          if (!band) continue;
          if (band.maxAdjacentDrop > M4_THRESHOLDS.maxAdjacentTierDrop) {
            failures.push(
              `${gridKey}x${gridKey} ${ruleset} skill=${sKey} max adjacent tier drop ${(band.maxAdjacentDrop * 100).toFixed(1)}pp > ${(M4_THRESHOLDS.maxAdjacentTierDrop * 100).toFixed(0)}pp`,
            );
          }
        }
        for (const sKey of ['0.25', '0.50', '0.75', '0.90']) {
          const band = sb.bands[sKey];
          if (!band || !band.winRates) continue;
          for (let i = 0; i < RIVAL_IDS.length - 1; i++) {
            const a = RIVAL_IDS[i];
            const b = RIVAL_IDS[i + 1];
            if (band.winRates[a] < band.winRates[b]) {
              failures.push(
                `${gridKey}x${gridKey} ${ruleset} skill=${sKey} non-monotonic win rate: ${a}=${(band.winRates[a] * 100).toFixed(1)}% < ${b}=${(band.winRates[b] * 100).toFixed(1)}%`,
              );
            }
          }
        }
      }
    }
  }

  const d = results.sampling.daily;
  if (d.passedRate < 1) failures.push(`Daily Dig passedRate ${(d.passedRate * 100).toFixed(1)}% < 100%`);
  if (d.specimenGuaranteeRate < 1) failures.push(`Daily Dig Specimen guarantee ${(d.specimenGuaranteeRate * 100).toFixed(1)}% < 100%`);
  if (d.officialClassicParityRate < 1) failures.push(`Daily Dig Official/Classic parity ${(d.officialClassicParityRate * 100).toFixed(1)}% < 100%`);
  if (d.distinctTrays !== d.days) failures.push(`Daily Dig distinctTrays ${d.distinctTrays} !== ${d.days}`);

  if (results.sampling.visit1.specimenGuaranteeRate < 1) {
    failures.push(`Visit-1 Specimen guarantee ${(results.sampling.visit1.specimenGuaranteeRate * 100).toFixed(1)}% < 100%`);
  }
  if (results.sampling.antiDrought.specimenGuaranteeRate < 1) {
    failures.push(`Anti-drought Specimen guarantee ${(results.sampling.antiDrought.specimenGuaranteeRate * 100).toFixed(1)}% < 100%`);
  }

  return failures;
}

export async function runCalibration(opts = {}) {
  const rootDir = opts.rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const seedsPerGrid = opts.seedsPerGrid ?? 10000;
  const rivalMatchesPerTier = opts.rivalMatchesPerTier ?? 500;
  const dailyDays = opts.dailyDays ?? 30;
  const samplingTrials = opts.samplingTrials ?? 500;

  const t0 = performance.now();
  const dict = opts.dict || (await loadDict(fs.readFileSync(path.join(rootDir, 'data/dict.b64.txt'), 'utf8').trim()));
  const cubes = opts.cubes || JSON.parse(fs.readFileSync(path.join(rootDir, 'data/cubes.json'), 'utf8'));
  const specData = opts.specData || JSON.parse(fs.readFileSync(path.join(rootDir, 'data/specimens.json'), 'utf8'));

  const grid4 = calibrateGrid(dict, cubes, specData, 4, seedsPerGrid);
  const grid5 = calibrateGrid(dict, cubes, specData, 5, seedsPerGrid);
  const rivals4 = calibrateRivals(dict, cubes, specData, 4, rivalMatchesPerTier, 180, 'quartz');
  const rivals5 = calibrateRivals(dict, cubes, specData, 5, rivalMatchesPerTier, 180, 'quartz');
  const classicMatches = Math.min(rivalMatchesPerTier, opts.classicMatchesPerTier ?? rivalMatchesPerTier);
  const rivalsClassic4 = calibrateRivals(dict, cubes, specData, 4, classicMatches, 180, 'classic');
  const rivalsClassic5 = calibrateRivals(dict, cubes, specData, 5, classicMatches, 180, 'classic');
  const durationMatches = Math.min(rivalMatchesPerTier, opts.durationMatchesPerTier ?? 300);
  const rivalDurations4 = calibrateRivalDurations(dict, cubes, specData, 4, durationMatches, rivals4, 'quartz');
  const rivalDurations5 = calibrateRivalDurations(dict, cubes, specData, 5, durationMatches, rivals5, 'quartz');
  const skillBandMatches = opts.skillBandMatches ?? (rivalMatchesPerTier >= 200 ? 150 : Math.min(rivalMatchesPerTier, 80));
  const rivalSkillBands = {
    quartz: calibrateRivalSkillBands(dict, cubes, specData, 4, { ruleset: 'quartz', durationSec: 180, matchesPerBand: skillBandMatches }),
    classic: calibrateRivalSkillBands(dict, cubes, specData, 4, { ruleset: 'classic', durationSec: 180, matchesPerBand: skillBandMatches }),
  };
  const rivalSkillBands5 = {
    quartz: calibrateRivalSkillBands(dict, cubes, specData, 5, { ruleset: 'quartz', durationSec: 180, matchesPerBand: skillBandMatches }),
    classic: calibrateRivalSkillBands(dict, cubes, specData, 5, { ruleset: 'classic', durationSec: 180, matchesPerBand: skillBandMatches }),
  };
  const rivalSkillBandsByGrid = { 4: rivalSkillBands, 5: rivalSkillBands5 };
  const sampling = calibrateDailyAndSampling(dict, cubes, specData, { dailyDays, samplingTrials });

  const results = {
    seedsPerGrid,
    rivalMatchesPerTier,
    dailyDays,
    samplingTrials,
    grids: { 4: grid4, 5: grid5 },
    rivals: { 4: rivals4, 5: rivals5 },
    rivalsClassic: { 4: rivalsClassic4, 5: rivalsClassic5 },
    rivalDurations: { 4: rivalDurations4, 5: rivalDurations5 },
    rivalSkillBands,
    rivalSkillBandsByGrid,
    sampling,
    elapsedMs: +(performance.now() - t0).toFixed(1),
  };

  const failures = evaluateM4Gates(results, {
    checkPerCardFloor: opts.checkPerCardFloor ?? seedsPerGrid >= 2000,
    checkNaturalEnvelope: opts.checkNaturalEnvelope ?? seedsPerGrid >= 500,
    checkSkillBands: opts.checkSkillBands ?? skillBandMatches >= 100,
  });

  return {
    ok: failures.length === 0,
    failures,
    results,
  };
}

function parseArgInt(argv, flag, fallback) {
  const idx = argv.indexOf(flag);
  if (idx >= 0 && argv[idx + 1]) {
    const v = parseInt(argv[idx + 1], 10);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return fallback;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const seedsPerGrid = parseArgInt(process.argv, '--seeds', 10000);
  const rivalMatchesPerTier = parseArgInt(process.argv, '--matches', 500);
  const dailyDays = parseArgInt(process.argv, '--daily', 30);
  const samplingTrials = parseArgInt(process.argv, '--sampling', 500);
  const asJson = process.argv.includes('--json');

  const out = await runCalibration({ seedsPerGrid, rivalMatchesPerTier, dailyDays, samplingTrials });
  const { results, failures, ok } = out;

  if (asJson) {
    console.log(JSON.stringify({ ok, failures, results }, null, 2));
  } else {
    const pct = (v) => `${(v * 100).toFixed(2)}%`;
    console.log(`M4 Monte Carlo Calibration (${results.seedsPerGrid} seeds/grid, ${results.rivalMatchesPerTier} rival matches/tier, ${results.dailyDays} Daily Dig days) — ${results.elapsedMs} ms`);
    for (const gKey of [4, 5]) {
      const g = results.grids[gKey];
      console.log(
        `  [${gKey}x${gKey}] rerolls=${pct(g.rerollRate)} (<10%) | solvable=${pct(g.solvabilityRate)} (>=99%) | 5+L bridges: 1st=${pct(g.firstTryBridgeRate)} final=${pct(g.finalBridgeRate)} (>=92%) | avgDFS=${g.avgSolveMs.toFixed(3)}ms (<1.5ms) | naturalSpec=${pct(g.naturalSpecimenRate)} | minCard=${g.minCard.id}@${pct(g.minCard.rate)} (>=2%) | maxCard=${g.maxCard.id}@${pct(g.maxCard.rate)}`,
      );
    }
    for (const gKey of [4, 5]) {
      for (const dur of [120, 180, 300]) {
        const t = results.rivalDurations?.[gKey]?.byDuration?.[dur]?.tiers || (dur === 180 ? results.rivals[gKey].tiers : null);
        if (!t) continue;
        const line = RIVAL_IDS.map(
          (id) => `${id}:win=${pct(t[id].humanWinRate)},w=${t[id].avgRivalWords.toFixed(1)}/${computeRivalWordBounds(RIVALS[id], gKey, dur).maxBound},sat=${pct(t[id].ceilingSaturationRate || 0)},gross=${t[id].avgRivalGross.toFixed(1)}`,
        ).join(' | ');
        console.log(`  [Rivals ${gKey}x${gKey} ${dur}s quartz] ${line}`);
      }
      const tc = results.rivalsClassic?.[gKey]?.tiers;
      if (tc) {
        const line = RIVAL_IDS.map(
          (id) => `${id}:win=${pct(tc[id].humanWinRate)},w=${tc[id].avgRivalWords.toFixed(1)}/${computeRivalWordBounds(RIVALS[id], gKey, 180).maxBound},sat=${pct(tc[id].ceilingSaturationRate || 0)},gross=${tc[id].avgRivalGross.toFixed(1)}`,
        ).join(' | ');
        console.log(`  [Rivals ${gKey}x${gKey} 180s classic] ${line}`);
      }
    }
    const sbByGrid = results.rivalSkillBandsByGrid || (results.rivalSkillBands ? { 4: results.rivalSkillBands } : null);
    if (sbByGrid) {
      for (const gKey of [4, 5]) {
        const gBands = sbByGrid[gKey];
        if (!gBands) continue;
        for (const ruleset of ['quartz', 'classic']) {
          const sb = gBands[ruleset];
          if (!sb) continue;
          for (const sKey of ['0.25', '0.50', '0.75', '0.90']) {
            const b = sb.bands[sKey];
            if (!b) continue;
            const line = RIVAL_IDS.map((id) => `${id}=${pct(b.winRates[id])}`).join(' | ');
            console.log(`  [Skill ${sKey} ${gKey}x${gKey} 180s ${ruleset}] ${line} | maxDrop=${(b.maxAdjacentDrop * 100).toFixed(1)}pp`);
          }
        }
      }
    }
    const d = results.sampling.daily;
    const v1 = results.sampling.visit1;
    const ad = results.sampling.antiDrought;
    console.log(
      `  [Sampling] Daily(${d.days}d): pass=${pct(d.passedRate)} spec=${pct(d.specimenGuaranteeRate)} parity=${pct(d.officialClassicParityRate)} distinct=${d.distinctTrays}/${d.days} | Visit-1(${v1.trials}): spec=${pct(v1.specimenGuaranteeRate)} | Anti-Drought(${ad.trials}): spec=${pct(ad.specimenGuaranteeRate)}`,
    );
    if (ok) {
      console.log('ok calibrate-cubes: ALL M4 gates PASSED');
    } else {
      for (const f of failures) console.error('FAIL calibrate-cubes:', f);
    }
  }

  if (!ok) process.exit(1);
}

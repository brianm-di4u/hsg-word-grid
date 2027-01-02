import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASSAY_RANK_SCALE_K, DAILY_DIG_CONFIG, GRID_CONFIGS, RIVAL_IDS, RIVALS, SCORING } from '../src/js/config.js';
import { loadDict } from '../src/js/dict.js';
import {
  fnv1a32,
  normalizeSeed,
  deriveSeed,
  mulberry32,
  createRng,
  formatLocalDate,
  getDailySeedString,
  getDailySeed,
} from '../src/js/rng.js';
import {
  VOWEL_SET,
  RARE_SET,
  AMBIGUOUS_ORIENTATION_LETTERS,
  chebyshevDistance,
  areAdjacent,
  normalizeRotation,
  normalizeOrientationAngle,
  isAmbiguousOrientationLetter,
  needsOrientationUnderline,
  resolveCubeOrientationMode,
  generateCubeOrientations,
  effectiveCubeAngle,
  getEffectiveCubeAngles,
  logicalToVisualCoords,
  visualToLogicalCoords,
  logicalToVisualIndex,
  visualToLogicalIndex,
  isValidPath,
  pathToWord,
  expandedPathLength,
  countVeinHits,
  hasValidVeinSpacing,
  solveBoard,
  findWordPaths,
  findBestPathForWord,
  selectVeinIndices,
  buildSpecimenWordMap,
  extractSpecimenWords,
  shouldRequireSpecimen,
  findTraySpecimens,
  rollRawCubes,
  rollRawFaces,
  computeBoardFingerprints,
  generateBoard,
  generateDailyBoard,
  createBoardFromFaces,
} from '../src/js/board.js';
import {
  baseLengthPoints,
  veinMultiplierForHits,
  veinMultiplierForPath,
  lookupSpecimenCardId,
  scoreWord,
  scoreClaimedWords,
  computeCCommon,
  getAssayRankScaleK,
  computeAssayRankThresholds,
  evaluateAssayRank,
  computeRelaxedHarvest,
  selectRelaxedGlintTarget,
  shouldClearRelaxedGlint,
} from '../src/js/scoring.js';

import {
  SHARED_CLAIM_TIE_LABEL,
  RIVAL_META,
  getRivalProfile,
  listRivals,
  rootStem,
  computeRivalWordBounds,
  precommitRivalPlan,
  getRivalClaimsUpTo,
  settleRivalMatch,
} from '../src/js/rivals.js';
import {
  buildNaiveTrie,
  refSolveBoard,
  refScoreWord,
  refSettleCancellation,
  runParityAudit,
} from '../tools/ref-solver.mjs';
import { checkFacts } from '../tools/check-facts.mjs';
import { checkPipeline, checkStaticConfigAndMaterials } from '../tools/check-pipeline.mjs';
import { evaluateM4Gates, runCalibration } from '../tools/calibrate-cubes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictB64Path = path.join(root, 'data/dict.b64.txt');
const cubesPath = path.join(root, 'data/cubes.json');

let cachedDict = null;
let cachedCubes = null;

async function getDict() {
  if (!cachedDict) {
    cachedDict = await loadDict(fs.readFileSync(dictB64Path, 'utf8').trim());
  }
  return cachedDict;
}

function getCubes() {
  if (!cachedCubes) {
    cachedCubes = JSON.parse(fs.readFileSync(cubesPath, 'utf8'));
  }
  return cachedCubes;
}

// ── W1-S1-04: Seeded RNG, Daily Dig Local-Date Determinism & Hygiene ─────────
test('W1-S1-04: Mulberry32 RNG, FNV-1a stream derivation & local-date Daily Dig seeds are deterministic', () => {
  assert.equal(fnv1a32('quartz'), fnv1a32('quartz'));
  assert.notEqual(fnv1a32('quartz'), fnv1a32('shale'));
  assert.notEqual(deriveSeed(42, 'a', 'b'), deriveSeed(42, 'ab'), 'field separator prevents concatenation collision');

  const r1 = createRng('ouachita-seed-1');
  const r2 = createRng('ouachita-seed-1');
  const seq1 = Array.from({ length: 16 }, () => r1.nextUint32());
  const seq2 = Array.from({ length: 16 }, () => r2.nextUint32());
  assert.deepEqual(seq1, seq2);

  // Raw mulberry32 closure matches createRng().next()
  const raw = mulberry32('ouachita-seed-1');
  const r3 = createRng('ouachita-seed-1');
  for (let i = 0; i < 10; i++) assert.equal(raw(), r3.next());

  // State snapshot/restore & independent forks
  const snap = r1.getState();
  const fA = r1.fork('gameplay');
  const fB = r1.fork('particles');
  assert.notEqual(fA.nextUint32(), fB.nextUint32());
  const a1 = r1.nextUint32();
  r1.setState(snap);
  assert.equal(r1.nextUint32(), a1);

  // Daily Dig local-date seed format (WF-1 §4)
  const localDt = new Date(2026, 11, 2, 23, 45, 0); // Dec 2, 2026 local time
  assert.equal(formatLocalDate(localDt), '2026-12-02');
  const dailyA = getDailySeed(localDt);
  const dailyB = getDailySeed('2026-12-02');
  assert.equal(dailyA.seedString, `${DAILY_DIG_CONFIG.seedPrefix}2026-12-02${DAILY_DIG_CONFIG.seedSuffix}`);
  assert.equal(dailyA.seedString, getDailySeedString('2026-12-02'));
  assert.deepEqual(dailyA, dailyB);
  assert.notEqual(getDailySeed('2026-12-02').seedInt, getDailySeed('2026-12-03').seedInt);
  assert.throws(() => formatLocalDate('2026-02-30'), /Invalid local calendar date/);

  // Zero Math.random() & inline.mjs export hygiene in rng.js, board.js, scoring.js
  for (const rel of ['src/js/rng.js', 'src/js/board.js', 'src/js/scoring.js']) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!/\bMath\.random\b/.test(src), `${rel} must not use Math.random()`);
    assert.ok(!/^\s*export\s+\*/m.test(src), `${rel} must not use export *`);
    assert.ok(!/^\s*export\s+let\b/m.test(src), `${rel} must not use export let`);
  }
});

// ── W1-S1-04: Convex Scoring Curve, Capped 3x Veins, +5 Post-Mult Specimen Cap & Qu ─
test('W1-S1-04: convex 4x4 & 5x5 scoring curves, capped 3x Vein multiplier, once-per-card +5 Specimen & Pure Classic', () => {
  // 4x4 convex curve: 3L=1, 4L=2, 5L=4, 6L=7, 7L=11, 8L=16, +5/letter beyond 8
  assert.equal(baseLengthPoints(2, 4), 0);
  assert.equal(baseLengthPoints(3, 4), 1);
  assert.equal(baseLengthPoints(4, 4), 2);
  assert.equal(baseLengthPoints(5, 4), 4);
  assert.equal(baseLengthPoints(6, 4), 7);
  assert.equal(baseLengthPoints(7, 4), 11);
  assert.equal(baseLengthPoints(8, 4), 16);
  assert.equal(baseLengthPoints(9, 4), 21);
  assert.equal(baseLengthPoints(10, 4), 26);

  // 5x5 convex curve: 4L=2, 5L=4, 6L=7, 7L=11, 8L=16, 9L=22, +6/letter beyond 9
  assert.equal(baseLengthPoints(3, 5), 0);
  assert.equal(baseLengthPoints(4, 5), 2);
  assert.equal(baseLengthPoints(5, 5), 4);
  assert.equal(baseLengthPoints(6, 5), 7);
  assert.equal(baseLengthPoints(7, 5), 11);
  assert.equal(baseLengthPoints(8, 5), 16);
  assert.equal(baseLengthPoints(9, 5), 22);
  assert.equal(baseLengthPoints(10, 5), 28);
  assert.equal(baseLengthPoints(11, 5), 34);

  // Vein multiplier strictly capped at 3x (never 4x), Pure Classic always 1x
  assert.equal(veinMultiplierForHits(0, 'quartz'), 1);
  assert.equal(veinMultiplierForHits(1, 'quartz'), 2);
  assert.equal(veinMultiplierForHits(2, 'quartz'), 3);
  assert.equal(veinMultiplierForHits(3, 'quartz'), 3, 'capped at 3x even if >2');
  assert.equal(veinMultiplierForHits(2, 'classic'), 1, 'Pure Classic ignores Veins');
  assert.equal(veinMultiplierForPath([0, 1, 2], [0, 2], 'quartz'), 3);
  assert.equal(veinMultiplierForPath([0, 1, 2], [0, 2], 'classic'), 1);

  // Formula: (BaseLengthPoints * VeinMultiplier) + FlatSpecimenBonus (+5 strictly post-multiplier)
  const specMap = new Map([
    ['QUARTZ', 'AR-GQ-01'],
    ['QUARTZES', 'AR-GQ-01'],
    ['SPRING', 'AR-TS-01'],
  ]);
  assert.equal(lookupSpecimenCardId('quartz', specMap), 'AR-GQ-01');

  // 6L QUARTZ with 1 Vein (2x) + Specimen (+5) => (7 * 2) + 5 = 19 (NOT (7+5)*2 = 24)
  const q1 = scoreWord({
    faces: ['Qu', 'A', 'R', 'T', 'Z', 'E', 'S', 'P', 'R', 'I', 'N', 'G', 'A', 'B', 'C', 'D'],
    path: [0, 1, 2, 3, 4], // Qu-A-R-T-Z -> 5 cubes, 6 expanded letters!
    gridSize: 4,
    veinIndices: [0, 4], // touches BOTH veins -> 3x Twin-Vein Bridge!
    ruleset: 'quartz',
    specimenMap: specMap,
  });
  assert.equal(q1.word, 'QUARTZ');
  assert.equal(q1.letterLength, 6, 'Qu expands to 2 letters');
  assert.equal(q1.basePoints, 7);
  assert.equal(q1.veinMultiplier, 3, 'capped 3x bridge');
  assert.equal(q1.isBridge, true);
  assert.equal(q1.specimenBonus, 5);
  assert.equal(q1.totalPoints, 7 * 3 + 5, '(7 * 3) + 5 = 26, post-multiplier');

  // Pure Classic on same path: (7 * 1) + 5 = 12
  const qClassic = scoreWord({
    faces: ['Qu', 'A', 'R', 'T', 'Z', 'E', 'S', 'P', 'R', 'I', 'N', 'G', 'A', 'B', 'C', 'D'],
    path: [0, 1, 2, 3, 4],
    gridSize: 4,
    veinIndices: [0, 4],
    ruleset: 'classic',
    specimenMap: specMap,
  });
  assert.equal(qClassic.veinMultiplier, 1);
  assert.equal(qClassic.isBridge, false);
  assert.equal(qClassic.specimenBonus, 5);
  assert.equal(qClassic.totalPoints, 12);

  // Once-per-card +5 Specimen anti-farming cap across a round (ERR-05, CD-WF6-05)
  const round = scoreClaimedWords(
    [
      { word: 'QUARTZ', veinHits: 1 }, // AR-GQ-01 first -> 7*2 + 5 = 19
      { word: 'QUARTZES', veinHits: 0 }, // AR-GQ-01 repeat -> 16*1 + 0 = 16 (no second +5!)
      { word: 'SPRING', veinHits: 2 }, // AR-TS-01 new card -> 7*3 + 5 = 26
      { word: 'quartz', veinHits: 2 }, // duplicate word ignored
    ],
    { gridSize: 4, ruleset: 'quartz', specimenMap: specMap },
  );
  assert.equal(round.entries.length, 3);
  assert.equal(round.entries[0].specimenBonus, 5);
  assert.equal(round.entries[0].specimenBonusAwarded, true);
  assert.equal(round.entries[1].isSpecimen, true);
  assert.equal(round.entries[1].specimenBonus, 0, 'same Specimen card capped to once per round');
  assert.equal(round.entries[1].isSpecimenRepeat, true);
  assert.equal(round.entries[2].specimenBonus, 5, 'distinct Specimen card awards +5');
  assert.equal(round.totalPoints, 19 + 16 + 26);

  // Qu satisfies minLen via expandedLetterLength (Qu+A = 3L on 4x4; Qu+I+T = 4L on 5x5)
  const quFaces4 = ['Qu', 'A', 'R', 'T', 'E', 'S', 'I', 'N', 'O', 'L', 'D', 'C', 'M', 'P', 'B', 'G'];
  assert.equal(expandedPathLength(quFaces4, [0, 1]), 3);
  assert.equal(pathToWord(quFaces4, [0, 1]), 'QUA');
  assert.equal(scoreWord({ faces: quFaces4, path: [0, 1], gridSize: 4 }).basePoints, 1);
  assert.equal(scoreWord({ faces: quFaces4, path: [0, 1], gridSize: 5 }).validLength, false, '3L invalid on 5x5');
  const quFaces5 = ['Qu', 'I', 'T', ...Array(22).fill('A')];
  assert.equal(expandedPathLength(quFaces5, [0, 1, 2]), 4);
  assert.equal(scoreWord({ faces: quFaces5, path: [0, 1, 2], gridSize: 5 }).basePoints, 2);
});

// ── W1-S1-04: Chebyshev>=2 Spacing, Rotation Bijection & Visual Tie-Break (ERR-08) ─
test('W1-S1-04: Chebyshev>=2 forbids diagonal neighbors, rotations are bijective, and path disambiguation respects visual rotation', () => {
  // Diagonal neighbors (0,0) and (1,1) have Manhattan=2 but Chebyshev=1 -> FORBIDDEN (CD-WF1-04)
  assert.equal(chebyshevDistance(0, 5, 4), 1);
  assert.equal(areAdjacent(0, 5, 4), true);
  assert.equal(hasValidVeinSpacing([0, 5], 4), false, 'diagonal neighbors fail Chebyshev >= 2');
  assert.equal(hasValidVeinSpacing([0, 1], 4), false, 'orthogonal neighbors fail Chebyshev >= 2');
  assert.equal(hasValidVeinSpacing([0, 2], 4), true, 'distance 2 horizontally passes');
  assert.equal(hasValidVeinSpacing([0, 10], 4), true, 'distance 2 diagonally passes');
  assert.equal(hasValidVeinSpacing([0, 6], 5), false, '5x5 diagonal neighbors fail Chebyshev >= 2');
  assert.equal(hasValidVeinSpacing([0, 12], 5), true, '5x5 distance 2 diagonally passes');

  // Rotation bijection across all 4 quarter-turns for both 4x4 and 5x5
  for (const N of [4, 5]) {
    for (let rot = -4; rot <= 7; rot++) {
      const nr = normalizeRotation(rot);
      assert.ok(nr >= 0 && nr <= 3);
      const seen = new Set();
      for (let idx = 0; idx < N * N; idx++) {
        const r = Math.floor(idx / N);
        const c = idx % N;
        const vis = logicalToVisualCoords(r, c, N, nr);
        const back = visualToLogicalCoords(vis.r, vis.c, N, nr);
        assert.deepEqual(back, { r, c });
        const vIdx = logicalToVisualIndex(idx, N, nr);
        assert.equal(visualToLogicalIndex(vIdx, N, nr), idx);
        seen.add(vIdx);
      }
      assert.equal(seen.size, N * N, `rotation ${nr} is a bijection on ${N}x${N}`);
    }
  }

  // Optimal path disambiguation: 3x > 2x > 1x, then lowest VISUAL rotated row-major start index (ERR-08)
  // Construct 4x4 board with two separate paths for "CAT":
  // Top-left (row 0): C(0)-A(1)-T(2)
  // Bottom-right (row 3): C(15)-A(14)-T(13)
  const faces = [
    'C', 'A', 'T', 'X',
    'X', 'X', 'X', 'X',
    'X', 'X', 'X', 'X',
    'X', 'T', 'A', 'C',
  ];

  // Case 1: Vein on bottom-right C(15) + T(13) -> 3x Bridge beats top-left 1x regardless of rotation
  const withBridge = findBestPathForWord(faces, 'CAT', {
    gridSize: 4,
    veinIndices: [13, 15],
    ruleset: 'quartz',
    rotation: 0,
  });
  assert.deepEqual(withBridge.path, [15, 14, 13]);
  assert.equal(withBridge.veinMultiplier, 3);

  // Case 2: Single Vein on bottom-right A(14) (2x) beats top-left 1x
  const withSingle = findBestPathForWord(faces, 'CAT', {
    gridSize: 4,
    veinIndices: [14, 0], // Wait: 0 is C(0) so both would be 2x; put vein at 14 and 3 (unused)
    ruleset: 'quartz',
    rotation: 0,
  });
  // Both [0,1,2] and [15,14,13] have 1 vein (2x) -> at rot=0, visual start 0 < 15 -> [0,1,2] wins!
  assert.deepEqual(withSingle.path, [0, 1, 2]);
  assert.equal(withSingle.veinMultiplier, 2);

  // At rot=2 (180 deg), logical 15 maps to visual 0 while logical 0 maps to visual 15 -> [15,14,13] MUST win!
  const withSingleRot180 = findBestPathForWord(faces, 'CAT', {
    gridSize: 4,
    veinIndices: [14, 0],
    ruleset: 'quartz',
    rotation: 2,
  });
  assert.deepEqual(withSingleRot180.path, [15, 14, 13], '180-deg rotation flips visual row-major tie-break');
  assert.equal(withSingleRot180.visualStart, 0);

  // Pure Classic ignores veins completely -> pure visual rotated row-major tie-break
  const classicRot0 = findBestPathForWord(faces, 'CAT', {
    gridSize: 4,
    veinIndices: [13, 15],
    ruleset: 'classic',
    rotation: 0,
  });
  assert.deepEqual(classicRot0.path, [0, 1, 2], 'Pure Classic ignores 3x bridge');
  assert.equal(classicRot0.veinMultiplier, 1);

  // 5x5 dual-Qu keyboard typing ('Q' matches BOTH Qu faces for Tab cycling per ERR-08)
  const faces5 = Array(25).fill('X');
  faces5[0] = 'Qu';
  faces5[1] = 'I';
  faces5[2] = 'T';
  faces5[24] = 'Qu';
  faces5[23] = 'I';
  faces5[22] = 'T';
  const qPrefixPaths = findWordPaths(faces5, 'Q', { gridSize: 5, allowTrailingQ: true, rotation: 0 });
  assert.equal(qPrefixPaths.length, 2, 'trailing Q matches both Qu cubes on 5x5');
  assert.deepEqual(qPrefixPaths[0].path, [0]);
  assert.deepEqual(qPrefixPaths[1].path, [24]);
  const quitPathsRot180 = findWordPaths(faces5, 'QUIT', { gridSize: 5, rotation: 2 });
  assert.equal(quitPathsRot180.length, 2);
  assert.deepEqual(quitPathsRot180[0].path, [24, 23, 22]);
  assert.equal(quitPathsRot180[0].expandedLength, 4);

  // Path validation checks
  assert.equal(isValidPath([0, 1, 5], 4), true);
  assert.equal(isValidPath([0, 1, 0], 4), false, 'reused cell invalid');
  assert.equal(isValidPath([0, 2], 4), false, 'non-adjacent jump invalid');
});

// ── W1-S1-04: Board Generation, Quality Gates, Vein Bridges, Speed & Daily Dig ─
test('W1-S1-04: generateBoard enforces <=32-nonce gates, Chebyshev>=2 Vein Bridges, <1.5ms DFS & Daily Dig determinism', async () => {
  const dict = await getDict();
  const cubes = getCubes();

  let totalSolveMs = 0;
  let solveCount = 0;

  for (const gridSize of [4, 5]) {
    const cfg = GRID_CONFIGS[gridSize];
    for (let s = 1; s <= 25; s++) {
      const seed = `w1-b03-gate-${gridSize}x${gridSize}-${s}`;
      const b1 = generateBoard(dict, cubes, { gridSize, seed });
      const b2 = generateBoard(dict, cubes, { gridSize, seed });
      assert.deepEqual(b1.faces, b2.faces, 'same seed generates identical faces');
      assert.deepEqual(b1.veinIndices, b2.veinIndices, 'same seed generates identical veins');
      assert.ok(b1.nonce < SCORING.maxNonceAttempts, 'nonce within 32-attempt cap');
      assert.equal(b1.passedAllGates, true, `seed ${seed} passes all ${gridSize}x${gridSize} quality gates`);

      // Quality gates verified directly
      assert.ok(b1.vowelCount >= cfg.gates.minVowels && b1.vowelCount <= cfg.gates.maxVowels);
      assert.ok(b1.rareCount <= cfg.gates.maxRare);
      assert.ok(b1.solved.wordCount >= cfg.gates.minEnableWords);
      assert.ok(b1.solved.commonCount >= cfg.gates.minScowl35Words);
      assert.ok(b1.solved.words6PlusCount >= cfg.gates.minWords6Plus);
      if (cfg.gates.minWords7Plus) {
        assert.ok(b1.solved.words7PlusCount >= cfg.gates.minWords7Plus);
      }

      // Uniform Chebyshev >= 2 Vein spacing & participation & >= 2 5+L SCOWL-35 bridges
      assert.equal(b1.veinIndices.length, 2);
      assert.equal(hasValidVeinSpacing(b1.veinIndices, gridSize), true);
      assert.ok(chebyshevDistance(b1.veinIndices[0], b1.veinIndices[1], gridSize) >= 2);
      assert.ok(b1.solved.cubeWordCounts[b1.veinIndices[0]] >= cfg.veinMinCubeWords);
      assert.ok(b1.solved.cubeWordCounts[b1.veinIndices[1]] >= cfg.veinMinCubeWords);
      assert.ok(b1.bridges5Plus >= cfg.minBridges5Plus, `bridges5Plus ${b1.bridges5Plus} >= 2`);

      // Independently verify >= 2 distinct 5+L SCOWL-35 words in solved.words have maxVeinHits === 2
      let verifiedBridges = 0;
      for (const entry of b1.solved.words.values()) {
        if (entry.isCommon && entry.length >= 5 && entry.maxVeinHits >= 2) verifiedBridges++;
      }
      assert.equal(verifiedBridges, b1.bridges5Plus, 'reported bridge count matches solver maxVeinHits===2 exactly');

      totalSolveMs += b1.solved.solveMs;
      solveCount++;
    }
  }

  const avgSolveMs = totalSolveMs / solveCount;
  assert.ok(avgSolveMs < 1.5, `average sync DAWG DFS ${avgSolveMs.toFixed(3)} ms must be < 1.5 ms`);

  // Daily Dig determinism & Official vs Pure Classic tray parity (OQ-WF6-03)
  const sampleSpecimens = new Set(['PINE', 'TRAIL', 'SPRING', 'STONE', 'CREEK', 'STEAM', 'ROCK', 'WATER', 'QUARTZ', 'RIDGE']);
  const dOfficial = generateDailyBoard(dict, cubes, '2026-12-02', { ruleset: 'quartz', specimenWords: sampleSpecimens });
  const dClassic = generateDailyBoard(dict, cubes, '2026-12-02', { ruleset: 'classic', specimenWords: sampleSpecimens });
  const dNextDay = generateDailyBoard(dict, cubes, '2026-12-03', { ruleset: 'quartz', specimenWords: sampleSpecimens });
  assert.equal(dOfficial.dailyDate, '2026-12-02');
  assert.equal(dOfficial.dailySeedString, 'hsg-word-grid:daily:2026-12-02:v1');
  assert.deepEqual(dOfficial.faces, dClassic.faces, 'Official and Pure Classic Daily Dig share identical letter tray');
  assert.deepEqual(dOfficial.veinIndices, dClassic.veinIndices);
  assert.ok(dOfficial.specimenHits >= 1, 'Daily Dig enforces >= 1 Specimen when specimenWords provided');
  assert.notDeepEqual(dOfficial.faces, dNextDay.faces, 'distinct dates roll distinct trays');

  // Forced board validation & graceful fallback to 1 Vein Cube on sparse topology (WF-1 §3)
  const sparseFaces = [
    'C', 'A', 'T', 'Z',
    'Z', 'Z', 'Z', 'Z',
    'Z', 'Z', 'Z', 'Z',
    'Z', 'Z', 'Z', 'Z',
  ];
  const sparsePre = solveBoard(sparseFaces, dict, { gridSize: 4, trackBridgeMasks: true });
  const fallbackVein = selectVeinIndices(sparsePre, 4, createRng(7));
  assert.equal(fallbackVein.fallback, true);
  assert.equal(fallbackVein.veinIndices.length, 1, 'graceful fallback to 1 high-connectivity Vein Cube');
  assert.ok([0, 1, 2].includes(fallbackVein.veinIndices[0]));

  assert.throws(
    () => createBoardFromFaces(sparseFaces, dict, { gridSize: 4, veinIndices: [0, 5] }),
    /Chebyshev/,
    'createBoardFromFaces rejects adjacent Vein indices',
  );
  const forcedValid = createBoardFromFaces(sparseFaces, dict, { gridSize: 4, veinIndices: [0, 2] });
  assert.equal(forcedValid.solved.words.has('CAT'), true);
  assert.equal(forcedValid.solved.words.get('CAT').maxVeinHits, 2);
});

// ── W6-S3-01: Board-Normalized C_common Assay Ranks & Scaling (ERR-09) ───────
test('W6-S3-01: C_common sums unique SCOWL-35 best active-ruleset paths (excluding +5 Specimen) and scales Assay Ranks with <=0.95 clamp', async () => {
  const dict = await getDict();
  const cubes = getCubes();

  // Synthetic solved board mixing SCOWL-10/20/35, SCOWL-40, SCOWL-50, and raw ENABLE (tier 0)
  const syntheticSolved = {
    gridSize: 4,
    ruleset: 'quartz',
    words: new Map([
      // SCOWL-10, 5L -> base 4, maxVeinHits 2 -> 4*3=12 (quartz) / 4 (classic)
      ['QUART', { word: 'QUART', length: 5, scowlCode: 1, scowlTier: 10, isCommon: true, maxVeinHits: 2, bestPath: [0, 1, 2, 3] }],
      // SCOWL-35, 6L -> base 7, maxVeinHits 1 -> 7*2=14 (quartz) / 7 (classic)
      ['QUARTZ', { word: 'QUARTZ', length: 6, scowlCode: 3, scowlTier: 35, isCommon: true, maxVeinHits: 1, bestPath: [0, 1, 2, 3, 7] }],
      // SCOWL-20, 4L -> base 2, maxVeinHits 0 -> 2 (both)
      ['PINE', { word: 'PINE', length: 4, scowlCode: 2, scowlTier: 20, isCommon: true, maxVeinHits: 0, bestPath: [4, 5, 6, 7] }],
      // SCOWL-40 (NOT common) -> MUST be excluded from C_common!
      ['DRUSE', { word: 'DRUSE', length: 5, scowlCode: 4, scowlTier: 40, isCommon: false, maxVeinHits: 2, bestPath: [8, 9, 10, 11, 15] }],
      // Raw ENABLE tier 0 (NOT common) -> MUST be excluded from C_common!
      ['NOVACULITE', { word: 'NOVACULITE', length: 10, scowlCode: 0, scowlTier: 0, isCommon: false, maxVeinHits: 2, bestPath: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }],
    ]),
  };

  const ccQuartz = computeCCommon(syntheticSolved, { gridSize: 4, ruleset: 'quartz' });
  const ccClassic = computeCCommon(syntheticSolved, { gridSize: 4, ruleset: 'classic' });
  assert.equal(ccQuartz.commonWordCount, 3, 'excludes SCOWL-40 and raw ENABLE');
  assert.equal(ccQuartz.cCommon, 12 + 14 + 2, 'quartz C_common = 28 (zero +5 Specimen bonus added)');
  assert.equal(ccClassic.cCommon, 4 + 7 + 2, 'classic C_common = 13 (1x base length)');
  assert.equal(ccQuartz.cCommonClassic, 13);
  assert.equal(ccClassic.cCommonQuartz, 28);

  // Real generated board: Quartz C_common strictly > Classic C_common because bridges exist
  const board4 = generateBoard(dict, cubes, { gridSize: 4, seed: 'c-common-real-4' });
  const realQ = computeCCommon(board4, { ruleset: 'quartz' });
  const realC = computeCCommon(board4, { ruleset: 'classic' });
  assert.equal(realQ.commonWordCount, board4.solved.commonCount);
  assert.ok(realQ.cCommon > realC.cCommon, 'Glowing Quartz C_common exceeds Pure Classic C_common');

  // Verify scaling factor k(grid, durationSec) & 0.95 ceiling clamp on 4x4 · 5m (ERR-09)
  assert.equal(getAssayRankScaleK(4, 120), 0.72);
  assert.equal(getAssayRankScaleK(4, 180), 1.0);
  assert.equal(getAssayRankScaleK(4, 300), 1.3);
  assert.equal(getAssayRankScaleK(5, 120), 0.52);
  assert.equal(getAssayRankScaleK(5, 180), 0.72);
  assert.equal(getAssayRankScaleK(5, 300), 0.94);

  // 4x4 · 3m (k=1.0) on C_common = 200: exact 10/22/36/52/68/82% -> 20, 44, 72, 104, 136, 164
  const t4_3m = computeAssayRankThresholds(200, 4, 180);
  assert.deepEqual(
    t4_3m.thresholds.map((r) => [r.id, r.points]),
    [
      ['pebble', 20],
      ['quartz_seam', 44],
      ['crystal_cluster', 72],
      ['cathedral_point', 104],
      ['motherlode', 136],
      ['crown', 164],
    ],
  );

  // 4x4 · 5m (k=1.3) on C_common = 200: Crown 0.82*1.3 = 1.066 -> clamped to 0.95 * 200 = 190!
  const t4_5m = computeAssayRankThresholds(200, 4, 300);
  const crown5m = t4_5m.thresholds[5];
  assert.equal(crown5m.effectiveRatio, 0.95, 'Crown ratio clamped to <= 0.95');
  assert.equal(crown5m.points, 190, 'Crown points clamped to 0.95 * C_common');

  // 5x5 · 3m (k=0.72) scales down vs 4x4 · 3m
  const t5_3m = computeAssayRankThresholds(400, 5, 180);
  assert.equal(t5_3m.thresholds[0].points, Math.round(400 * 0.1 * 0.72));
  assert.equal(t5_3m.thresholds[5].points, Math.round(400 * 0.82 * 0.72));

  // Rank progression & Slot 2 labels
  const rZero = evaluateAssayRank(0, 200, 4, 180);
  assert.equal(rZero.currentRank, null);
  assert.equal(rZero.nextRank.id, 'pebble');
  assert.equal(rZero.pointsToNext, 20);
  assert.equal(rZero.slot2Label, '+20 to Pebble');

  const rSeam = evaluateAssayRank(50, 200, 4, 180);
  assert.equal(rSeam.currentRank.id, 'quartz_seam');
  assert.equal(rSeam.nextRank.id, 'crystal_cluster');
  assert.equal(rSeam.pointsToNext, 22);
  assert.equal(rSeam.isCrown, false);

  const rCrown = evaluateAssayRank(172, 200, 4, 180);
  assert.equal(rCrown.currentRank.id, 'crown');
  assert.equal(rCrown.nextRank, null);
  assert.equal(rCrown.isCrown, true);
  assert.equal(rCrown.pctOfCCommon, 86);
  assert.equal(rCrown.slot2Label, 'Crown ★ · 86%');
});

// ── W6-S3-01: Relaxed Harvest % & Unfound-SCOWL-35 Vein Glint Selector (ERR-09) ─
test('W6-S3-01: Relaxed Harvest counts SCOWL-35 only, and Vein Glint prioritizes Specimen/Bridge 5+L -> 4L -> 3L with 0-charge 100% disable', () => {
  const solved = {
    gridSize: 4,
    ruleset: 'quartz',
    words: new Map([
      // 4 common words (SCOWL-35) + 1 non-common (SCOWL-50)
      ['STEAM', { word: 'STEAM', length: 5, scowlCode: 2, scowlTier: 20, isCommon: true, maxVeinHits: 1, bestPath: [1, 2, 3, 7, 11] }],
      ['TRAIL', { word: 'TRAIL', length: 5, scowlCode: 2, scowlTier: 20, isCommon: true, maxVeinHits: 2, bestPath: [5, 6, 7, 11, 15] }],
      ['STONE', { word: 'STONE', length: 5, scowlCode: 1, scowlTier: 10, isCommon: true, maxVeinHits: 0, bestPath: [8, 9, 10, 11, 12] }],
      ['PINE', { word: 'PINE', length: 4, scowlCode: 2, scowlTier: 20, isCommon: true, maxVeinHits: 2, bestPath: [4, 5, 6, 7] }],
      ['SPA', { word: 'SPA', length: 3, scowlCode: 3, scowlTier: 35, isCommon: true, maxVeinHits: 0, bestPath: [12, 13, 14] }],
      ['DRUSE', { word: 'DRUSE', length: 5, scowlCode: 5, scowlTier: 50, isCommon: false, maxVeinHits: 2, bestPath: [0, 1, 2, 3, 4] }],
    ]),
  };
  const specMap = new Map([['STEAM', 'AR-TS-02']]);

  // Finding only a non-common word (DRUSE) -> 0% Harvest, but canAssay = true (>= 1 valid word)
  const hNonCommon = computeRelaxedHarvest(['DRUSE'], solved);
  assert.equal(hNonCommon.foundCommonCount, 0);
  assert.equal(hNonCommon.totalCommonCount, 5);
  assert.equal(hNonCommon.pct, 0);
  assert.equal(hNonCommon.canAssay, true);

  // Finding 2 of 5 common words (40%) -> hits 25% milestone & finish pulse, not 50%
  const h40 = computeRelaxedHarvest(['STEAM', 'TRAIL', 'DRUSE'], solved);
  assert.equal(h40.foundCommonCount, 2);
  assert.equal(h40.pct, 40);
  assert.deepEqual(h40.milestonesReached, [0.25]);
  assert.deepEqual(h40.finishPulseMilestonesReached, [0.25]);

  // Glint Priority 1: unfound 5+L Specimen ('STEAM', start cube 1) beats Bridge ('TRAIL') and plain 5L ('STONE')
  const g1 = selectRelaxedGlintTarget(solved, [], { ruleset: 'quartz', specimenMap: specMap, remainingGlints: 3 });
  assert.equal(g1.available, true);
  assert.equal(g1.consumeCharge, true);
  assert.equal(g1.word, 'STEAM');
  assert.equal(g1.targetCube, 1);
  assert.equal(g1.isSpecimen, true);
  assert.equal(g1.message, 'Glint: 5+ letter word starts here');

  // After claiming STEAM: Glint Priority 2 picks unfound 5+L Bridge ('TRAIL', start cube 5) over plain 5L ('STONE')
  const g2 = selectRelaxedGlintTarget(solved, ['STEAM'], { ruleset: 'quartz', specimenMap: specMap, remainingGlints: 2 });
  assert.equal(g2.word, 'TRAIL');
  assert.equal(g2.targetCube, 5);
  assert.equal(g2.isBridge, true);

  // After claiming all 5+L SCOWL-35 words (even while non-common 5L DRUSE is unfound!): falls back to 4L ('PINE')
  const g3 = selectRelaxedGlintTarget(solved, ['STEAM', 'TRAIL', 'STONE'], { ruleset: 'quartz', specimenMap: specMap, remainingGlints: 1 });
  assert.equal(g3.word, 'PINE');
  assert.equal(g3.targetCube, 4);
  assert.equal(g3.lengthBucket, '4');
  assert.equal(g3.message, 'Glint: 4-letter word starts here');

  // After claiming 4L too: falls back to 3L ('SPA')
  const g4 = selectRelaxedGlintTarget(solved, ['STEAM', 'TRAIL', 'STONE', 'PINE'], { ruleset: 'quartz', remainingGlints: 1 });
  assert.equal(g4.word, 'SPA');
  assert.equal(g4.targetCube, 12);
  assert.equal(g4.lengthBucket, '3');

  // At 100% SCOWL-35 Harvest (even with DRUSE still unfound!): disables cleanly with 0 charge spent
  const gDone = selectRelaxedGlintTarget(solved, ['STEAM', 'TRAIL', 'STONE', 'PINE', 'SPA'], { remainingGlints: 3 });
  assert.equal(gDone.available, false);
  assert.equal(gDone.reason, 'all_common_found');
  assert.equal(gDone.consumeCharge, false);
  assert.equal(gDone.message, 'All everyday words found!');

  // Zero charges left disables cleanly
  const gEmpty = selectRelaxedGlintTarget(solved, [], { remainingGlints: 0 });
  assert.equal(gEmpty.available, false);
  assert.equal(gEmpty.reason, 'no_charges');
  assert.equal(gEmpty.consumeCharge, false);

  // ERR-09 Glint clear law: clears ONLY when claiming an unfound word STARTING on activeGlintCube
  assert.equal(shouldClearRelaxedGlint(5, [5, 6, 7, 11]), true, 'clears when claimed word starts on glinted cube');
  assert.equal(shouldClearRelaxedGlint(5, [4, 5, 6, 7]), false, 'does NOT clear when glinted cube is mid-path');
  assert.equal(shouldClearRelaxedGlint(null, [5, 6, 7]), false);
});

// ── W6-S3-02: 4 Pre-Committed Fictional Ouachita AI Rivals (OQ-WF6-04, ERR-09) ─
test('W6-S3-02: 4 fictional Ouachita rivals pre-commit deterministically within SCOWL tiers, human 5x5 ceilings & Pure Classic fallback', async () => {
  const dict = await getDict();
  const cubes = getCubes();

  // Verify approved fictional personas (OQ-WF6-04) & inline.mjs / zero Math.random hygiene
  const roster = listRivals();
  assert.deepEqual(roster.map((r) => r.id), ['boone', 'holloway', 'vance', 'mercer']);
  assert.equal(getRivalProfile('boone').name, 'Caleb "Creekside" Boone');
  assert.equal(getRivalProfile('holloway').name, 'Nora Holloway');
  assert.equal(getRivalProfile('vance').name, 'Dr. Evelyn Vance');
  assert.equal(getRivalProfile('mercer').name, 'Arthur "Old Seam" Mercer');
  const rivalSrc = fs.readFileSync(path.join(root, 'src/js/rivals.js'), 'utf8');
  assert.ok(!/\bMath\.random\b/.test(rivalSrc), 'src/js/rivals.js must not use Math.random()');
  assert.ok(!/^\s*export\s+\*/m.test(rivalSrc));
  assert.ok(!/^\s*export\s+let\b/m.test(rivalSrc));

  // Verify morphological root stemmer groups inflections cleanly
  assert.equal(rootStem('QUARTZES'), 'QUARTZ');
  assert.equal(rootStem('PANNING'), 'PANN');
  assert.equal(rootStem('TRAILS'), 'TRAIL');

  const specMap = new Map([
    ['QUARTZ', 'AR-GQ-01'],
    ['SPRING', 'AR-TS-01'],
    ['STEAM', 'AR-TS-02'],
    ['TRAIL', 'AR-OF-01'],
    ['PINE', 'AR-OF-02'],
    ['STONE', 'AR-GQ-02'],
    ['CREEK', 'AR-OF-03'],
    ['SHALE', 'AR-GQ-03'],
    ['TUFA', 'AR-TS-03'],
  ]);

  // Across 20 seeded boards on 4x4 and 5x5, verify determinism, SCOWL tier ceilings,
  // 0% raw obscure ENABLE jargon, <=1 Hot Springs roll (Tiers 3-4 only), human 5x5 ceilings, and strict tier monotonicity
  for (const gridSize of [4, 5]) {
    const avgWords = { boone: 0, holloway: 0, vance: 0, mercer: 0 };
    const avgGross = { boone: 0, holloway: 0, vance: 0, mercer: 0 };
    const TRIALS = 20;

    for (let s = 1; s <= TRIALS; s++) {
      const board = generateBoard(dict, cubes, { gridSize, seed: `rival-sweep-${gridSize}-${s}` });
      for (const rivalId of RIVAL_IDS) {
        const cfg = RIVALS[rivalId];
        const plan1 = precommitRivalPlan(board, rivalId, { durationSec: 180, ruleset: 'quartz', specimenMap: specMap });
        const plan2 = precommitRivalPlan(board, rivalId, { durationSec: 180, ruleset: 'quartz', specimenMap: specMap });
        assert.deepEqual(plan1.claims, plan2.claims, 'rival pre-commitment is 100% deterministic');
        assert.ok(plan1.totalWords <= cfg.wordBounds[gridSize][1], `${rivalId} respects ${gridSize}x${gridSize} human maxWords ceiling`);
        assert.ok(plan1.hotSpringsRollsUsed <= cfg.maxHotSpringsRolls, `${rivalId} obeys maxHotSpringsRolls`);

        // Strictly ascending timestamps inside [1000, 179500], 0% raw obscure ENABLE jargon
        let prevT = 0;
        const seen = new Set();
        for (const c of plan1.claims) {
          assert.ok(!seen.has(c.word), 'no duplicate words in rival plan');
          seen.add(c.word);
          assert.ok(c.foundAtMs > prevT && c.foundAtMs < 180000, `chronological timestamp ${c.foundAtMs}`);
          prevT = c.foundAtMs;
          const isCuratedSpecimen = specMap.has(c.word);
          if (!(cfg.maxHotSpringsRolls > 0 && isCuratedSpecimen)) {
            assert.ok(c.scowlTier > 0 && c.scowlTier <= cfg.scowlMaxTier, `${rivalId} word ${c.word} tier ${c.scowlTier} <= ${cfg.scowlMaxTier} (never raw ENABLE 0)`);
          }
        }

        // Quiet telemetry pip monotonic from 0 to totalWords with zero live score lead
        assert.equal(getRivalClaimsUpTo(plan1, 0).claimsFiled, 0);
        assert.equal(getRivalClaimsUpTo(plan1, 180000).claimsFiled, plan1.totalWords);
        assert.equal('lead' in getRivalClaimsUpTo(plan1, 90000), false);

        avgWords[rivalId] += plan1.totalWords;
        avgGross[rivalId] += plan1.grossScore;
      }
    }

    assert.ok(avgWords.boone < avgWords.holloway && avgWords.holloway < avgWords.vance && avgWords.vance < avgWords.mercer,
      `${gridSize}x${gridSize} rival word counts strictly monotonic across Tiers 1..4`);
    assert.ok(avgGross.boone < avgGross.holloway && avgGross.holloway < avgGross.vance && avgGross.vance < avgGross.mercer,
      `${gridSize}x${gridSize} rival gross scores strictly monotonic across Tiers 1..4`);
  }

  // Pure Classic fallback: zero Vein weights, 1x multiplier on every claim, zero bridges
  const classicBoard = generateBoard(dict, cubes, { gridSize: 4, seed: 'rival-classic-check' });
  const mercerClassic = precommitRivalPlan(classicBoard, 'mercer', { durationSec: 180, ruleset: 'classic' });
  for (const c of mercerClassic.claims) {
    assert.equal(c.veinMultiplier, 1, 'Pure Classic rival claims are strictly 1x');
    assert.equal(c.isBridge, false);
    assert.equal(c.veinHits, 0);
  }

  // Duration scaling: 2m < 3m < 5m on 4x4
  const bDur = generateBoard(dict, cubes, { gridSize: 4, seed: 'rival-duration-scale' });
  const h2m = precommitRivalPlan(bDur, 'holloway', { durationSec: 120, ruleset: 'quartz' });
  const h3m = precommitRivalPlan(bDur, 'holloway', { durationSec: 180, ruleset: 'quartz' });
  const h5m = precommitRivalPlan(bDur, 'holloway', { durationSec: 300, ruleset: 'quartz' });
  assert.ok(h2m.totalWords <= h3m.totalWords && h3m.totalWords <= h5m.totalWords, 'duration scaling 2m <= 3m <= 5m');
});

// ── W6-S3-02: Case-Insensitive Cancellation, Specimen Immunity, Gross vs Net & Tie ─
test('W6-S3-02: Contested-Claim cancellation zeroes both sides case-insensitively, preserves Specimen unlock immunity, evaluates Gross Assay Rank vs Net outcome, and resolves ties', () => {
  const specMap = new Map([
    ['QUARTZ', 'AR-GQ-01'],
    ['SPRING', 'AR-TS-01'],
  ]);

  const rivalPlan = {
    rivalId: 'vance',
    rivalName: 'Dr. Evelyn Vance',
    tier: 3,
    gridSize: 4,
    durationSec: 180,
    ruleset: 'quartz',
    cCommon: 100,
    claims: [
      { word: 'QUARTZ', length: 6, path: [15, 14, 13, 12, 8], points: 19, isBridge: false, isSpecimen: true, specimenCardId: 'AR-GQ-01' },
      { word: 'STONE', length: 5, path: [4, 5, 6, 7, 11], points: 12, isBridge: true, isSpecimen: false, specimenCardId: null },
      { word: 'TRAIL', length: 5, path: [0, 4, 8, 9, 10], points: 8, isBridge: false, isSpecimen: false, specimenCardId: null },
    ],
    totalWords: 3,
    grossScore: 39,
  };

  // Player claims 'quartz' (lowercase, DIFFERENT path!) + 'SPRING' (unique Specimen) + 'stone' (contested)
  const playerClaims = [
    { word: 'quartz', path: [0, 1, 2, 3, 7], veinHits: 2 }, // 7*3 + 5 = 26 (CONTESTED w/ rival!)
    { word: 'stone', path: [1, 2, 6, 10, 14], veinHits: 0 }, // 4*1 = 4 (CONTESTED w/ rival!)
    { word: 'SPRING', path: [3, 2, 1, 5, 9, 13], veinHits: 0 }, // 7*1 + 5 = 12 (CLEAR)
  ];

  const settled = settleRivalMatch(playerClaims, rivalPlan, {
    gridSize: 4,
    durationSec: 180,
    ruleset: 'quartz',
    veinIndices: [0, 7],
    cCommon: 100,
    specimenMap: specMap,
  });

  // Exact ledger reconciliation: Gross - Contested = Net for BOTH sides
  assert.equal(settled.playerGrossScore, 26 + 4 + 12);
  assert.equal(settled.playerContestedScore, 26 + 4);
  assert.equal(settled.playerNetScore, 12);
  assert.equal(settled.playerGrossScore - settled.playerContestedScore, settled.playerNetScore);

  assert.equal(settled.rivalGrossScore, 19 + 12 + 8);
  assert.equal(settled.rivalContestedScore, 19 + 12);
  assert.equal(settled.rivalNetScore, 8);
  assert.equal(settled.rivalGrossScore - settled.rivalContestedScore, settled.rivalNetScore);

  assert.equal(settled.contestedCount, 2, 'case-insensitive & path-independent word-string cancellation');
  assert.equal(settled.heartbreaker.word, 'QUARTZ');
  assert.equal(settled.heartbreaker.playerPoints, 26);

  // Specimen unlock immunity: AR-GQ-01 STILL unlocks even though QUARTZ cancelled to 0 pts!
  assert.ok(settled.playerUnlockedSpecimens.includes('AR-GQ-01'), 'contested Specimen retains unlock immunity');
  assert.ok(settled.playerUnlockedSpecimens.includes('AR-TS-01'), 'clear Specimen unlocks');
  assert.equal(settled.contestedSpecimensStillUnlocked.length, 1);
  assert.equal(settled.contestedSpecimensStillUnlocked[0].specimenCardId, 'AR-GQ-01');

  // Personal Assay Rank evaluates Gross Tray Haul (42 / 100 -> Crystal Cluster 36%), NOT Net Clear Claims (12 / 100 -> Pebble)
  assert.equal(settled.playerAssayRank.score, 42);
  assert.equal(settled.playerAssayRank.currentRank.id, 'crystal_cluster');
  assert.equal(settled.outcome, 'win');
  assert.equal(settled.netMargin, 4);

  // Explicit Shared Claim — Tie resolution (ERR-09) when Net Clear Claims are equal (even if Gross differs!)
  const tieMatch = settleRivalMatch(
    [
      { word: 'QUARTZ', points: 26, specimenCardId: 'AR-GQ-01', isSpecimen: true }, // contested
      { word: 'PINE', points: 8, specimenCardId: null, isSpecimen: false }, // clear = 8
    ],
    {
      ...rivalPlan,
      claims: [
        { word: 'QUARTZ', points: 19, specimenCardId: 'AR-GQ-01', isSpecimen: true }, // contested
        { word: 'TRAIL', points: 8, specimenCardId: null, isSpecimen: false }, // clear = 8
      ],
    },
    { gridSize: 4, durationSec: 180, ruleset: 'quartz', cCommon: 100, specimenMap: specMap },
  );
  assert.equal(tieMatch.playerGrossScore, 34);
  assert.equal(tieMatch.rivalGrossScore, 27);
  assert.equal(tieMatch.playerNetScore, 8);
  assert.equal(tieMatch.rivalNetScore, 8);
  assert.equal(tieMatch.netMargin, 0);
  assert.equal(tieMatch.outcome, 'tie');
  assert.equal(tieMatch.isTie, true);
  assert.equal(tieMatch.outcomeLabel, SHARED_CLAIM_TIE_LABEL);
  assert.equal(tieMatch.outcomeLabel, 'Shared Claim — Tie');

  // Dynamic Beat 1B strike-through stride stays <= 800ms even on 35 contested 5x5 words (ERR-01)
  const manyWords = Array.from({ length: 35 }, (_, i) => ({ word: `WORD${String.fromCharCode(65 + (i % 26))}${i}`, points: 4 }));
  const heavyCancel = settleRivalMatch(
    manyWords,
    { ...rivalPlan, claims: manyWords },
    { gridSize: 5, durationSec: 180, ruleset: 'quartz', cCommon: 200 },
  );
  assert.equal(heavyCancel.contestedCount, 35);
  assert.ok(heavyCancel.beat1BTotalMs <= 800, `Beat 1B total ${heavyCancel.beat1BTotalMs}ms <= 800ms`);
});

// ── W3-S5-03: Independent Reference Solver Parity & Collision Matrix ─────────
test('W3-S5-03: independent naive Trie ref-solver matches board.js + scoring.js 100% across 240 random 4x4 & 5x5 boards (<1.5ms avg)', async () => {
  const dict = await getDict();
  const audit = await runParityAudit({ seedsPerGrid: 120, grid: 'both', dict });
  assert.equal(audit.boardsChecked, 240);
  assert.equal(audit.passed, true, `0 parity mismatches (got ${JSON.stringify(audit.mismatches.slice(0, 3))})`);
  assert.equal(audit.mismatches.length, 0);
  assert.ok(audit.totalWordsVerified > 30000, `verified ${audit.totalWordsVerified} word entries`);
  assert.ok(audit.avgSolveMs < 1.5, `avg sync DAWG DFS ${audit.avgSolveMs}ms < 1.5ms`);
  assert.ok(audit.perGridStats[4].avgSolveMs < 1.5);
  assert.ok(audit.perGridStats[5].avgSolveMs < 1.5);
});

test('W3-S5-03: anti-false-bridge single-path Vein check, Qu edge cases & exhaustive scoring/cancellation oracle matrix', async () => {
  const dict = await getDict();

  // Anti-false-bridge check: CAT exists via [0,1,2] (hits Vein 0 ONLY) AND via [15,14,13] (hits Vein 15 ONLY).
  // Neither single path hits BOTH Vein 0 and Vein 15, so maxVeinHits MUST be 1, NOT 2!
  const splitFaces = [
    'C', 'A', 'T', 'Z',
    'Z', 'Z', 'Z', 'Z',
    'Z', 'Z', 'Z', 'Z',
    'Z', 'T', 'A', 'C',
  ];
  const engSplit = solveBoard(splitFaces, dict, { gridSize: 4, veinIndices: [0, 15], ruleset: 'quartz' });
  const miniTrie = buildNaiveTrie(['CAT', 'ACT', 'TAC', 'QUARTZ', 'AQUA', 'EQUAL']);
  const refSplit = refSolveBoard(splitFaces, miniTrie, { gridSize: 4, veinIndices: [0, 15] });
  assert.equal(engSplit.words.get('CAT').maxVeinHits, 1, 'distinct paths hitting separate veins must NOT form a 3x bridge');
  assert.equal(refSplit.get('CAT').maxVeinHits, 1);

  // Single-path bridge check: QUARTZ via [0,1,2,3,7] hitting Veins 0 and 7 -> maxVeinHits === 2 (3x bridge)
  const quBridgeFaces = [
    'Qu', 'A', 'R', 'T',
    'Z', 'Q', 'U', 'Z',
    'E', 'L', 'A', 'X',
    'X', 'X', 'X', 'X',
  ];
  // Put Z at 7 so path Qu(0)-A(1)-R(2)-T(3)-Z(7) hits veins [0, 7] (Chebyshev = max(1,3) = 3 >= 2)
  const engQu = solveBoard(quBridgeFaces, dict, { gridSize: 4, veinIndices: [0, 7], ruleset: 'quartz' });
  const refQu = refSolveBoard(quBridgeFaces, miniTrie, { gridSize: 4, veinIndices: [0, 7] });
  assert.equal(engQu.words.get('QUARTZ').maxVeinHits, 2);
  assert.equal(engQu.words.get('QUARTZ').length, 6);
  assert.equal(refQu.get('QUARTZ').maxVeinHits, 2);
  assert.equal(refQu.get('QUARTZ').length, 6);
  assert.equal(engQu.words.has('AQUA'), true);
  assert.equal(refQu.has('AQUA'), true);

  // Exhaustive Scoring Collision Matrix cross-checked against independent refScoreWord
  for (const gridSize of [4, 5]) {
    for (let len = 2; len <= 12; len++) {
      const word = 'A'.repeat(len);
      for (const veinHits of [0, 1, 2, 3]) {
        for (const ruleset of ['quartz', 'classic']) {
          for (const specCase of ['none', 'newCard', 'repeatCard']) {
            const specimenCardId = specCase === 'none' ? null : 'AR-GQ-01';
            const awarded = specCase === 'repeatCard' ? new Set(['AR-GQ-01']) : new Set();
            const eng = scoreWord({
              word,
              gridSize,
              veinHits,
              ruleset,
              specimenCardId,
              awardedSpecimenCards: awarded,
            });
            const refPts = refScoreWord({
              word,
              gridSize,
              veinHits,
              ruleset,
              specimenCardId,
              awardedCards: awarded,
            });
            assert.equal(
              eng.totalPoints,
              refPts,
              `matrix mismatch grid=${gridSize} len=${len} veins=${veinHits} ruleset=${ruleset} spec=${specCase}`,
            );
          }
        }
      }
    }
  }

  // Independent cancellation oracle parity
  const pClaims = [
    { word: 'quartz', points: 26, specimenCardId: 'AR-GQ-01', isSpecimen: true },
    { word: 'SPRING', points: 12, specimenCardId: 'AR-TS-01', isSpecimen: true },
    { word: 'SHALE', points: 4, specimenCardId: null, isSpecimen: false },
  ];
  const rClaims = [
    { word: 'QUARTZ', points: 19, specimenCardId: 'AR-GQ-01', isSpecimen: true },
    { word: 'PINE', points: 16, specimenCardId: null, isSpecimen: false },
  ];
  const engSettle = settleRivalMatch(
    pClaims,
    { rivalId: 'mercer', rivalName: 'Arthur "Old Seam" Mercer', tier: 4, gridSize: 4, durationSec: 180, ruleset: 'quartz', cCommon: 100, claims: rClaims },
    { gridSize: 4, durationSec: 180, ruleset: 'quartz', cCommon: 100 },
  );
  const refSettle = refSettleCancellation(pClaims, rClaims);
  assert.equal(engSettle.playerGrossScore, refSettle.playerGross);
  assert.equal(engSettle.playerNetScore, refSettle.playerNet);
  assert.equal(engSettle.rivalGrossScore, refSettle.rivalGross);
  assert.equal(engSettle.rivalNetScore, refSettle.rivalNet);
  assert.equal(engSettle.contestedCount, refSettle.contestedCount);
  assert.equal(engSettle.outcome, refSettle.outcome);
  assert.deepEqual(engSettle.playerUnlockedSpecimens.sort(), refSettle.unlockedSpecimens.sort());
});

// ── W6-P-N03: 28 Sourced Specimen Cards, Lexicon Mapping & Deterministic Sampling ─
test('W6-P-N03: 28 Specimen cards map cleanly to board.js Visit-1/Daily/anti-drought sampling & once-per-card +5 cap', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));

  assert.equal(specData.cards.length, 28);
  const specMap = buildSpecimenWordMap(specData);
  const specWords = extractSpecimenWords(specData);
  assert.equal(specMap.size, specWords.size);
  assert.ok(specMap.size >= 140 && specMap.size <= 180, `unique specimen words ${specMap.size} in [140, 180]`);
  assert.equal(specMap.get('QUARTZ'), 'AR-GQ-01');
  assert.equal(specMap.get('TUFA'), 'AR-TS-03');
  assert.equal(specMap.get('SUNSET'), 'AR-OF-02');
  assert.equal(specMap.get('PROMENADE'), 'AR-VH-04');

  // W1-B05-hotfix fact & copy accuracy guards for AR-VH-04, AR-VH-03, AR-OF-04, AR-TS-04
  const cardById = new Map(specData.cards.map((c) => [c.id, c]));
  const arVh04 = cardById.get('AR-VH-04');
  assert.ok(arVh04 && !/beneath\s+magnolias/i.test(arVh04.note), 'AR-VH-04 must not conflate Grand Promenade with Magnolia Promenade ("beneath magnolias")');
  assert.ok(/Grand\s+Promenade/i.test(arVh04.note) && /Magnolia\s+Promenade/i.test(arVh04.note), 'AR-VH-04 accurately distinguishes both Grand Promenade and 1890s Magnolia Promenade');
  assert.ok(/Central\s+Avenue/i.test(arVh04.note) && /1890s/.test(arVh04.note), 'AR-VH-04 grounds Magnolia Promenade on Central Avenue in the 1890s');

  const arVh03 = cardById.get('AR-VH-03');
  assert.ok(arVh03 && !/Named a National Historic Landmark District in 1987,\s+the Fordyce/i.test(arVh03.note), 'AR-VH-03 must not have a dangling NHLD modifier attributing 1987 status to Fordyce alone');
  assert.ok(/Bathhouse\s+Row\b[^.]*National Historic Landmark District[^.]*1987/i.test(arVh03.note), 'AR-VH-03 attributes 1987 National Historic Landmark District status to Bathhouse Row');

  const arOf04 = cardById.get('AR-OF-04');
  assert.ok(arOf04 && !/\bcedar\b/i.test(arOf04.habitatWhisper), 'AR-OF-04 habitatWhisper must not claim unsourced cedar construction');
  assert.ok(/\b(timber|logs?)\b/i.test(arOf04.habitatWhisper), 'AR-OF-04 habitatWhisper matches sourced native stone and logs/timber');

  const arTs04 = cardById.get('AR-TS-04');
  assert.ok(arTs04 && /\bpossibly\b/i.test(arTs04.note), 'AR-TS-04 restores the EOA "possibly" hedge on Dunbar and Hunter\'s 1804 report');

  // ERR-05 shouldRequireSpecimen matrix across all modes & drought thresholds
  assert.equal(shouldRequireSpecimen({ mode: 'daily', completedRounds: 5, consecutiveZeroSpecimenRounds: 0 }), true);
  assert.equal(shouldRequireSpecimen({ mode: 'solo', completedRounds: 0, consecutiveZeroSpecimenRounds: 0 }), true);
  assert.equal(shouldRequireSpecimen({ mode: 'rivals', completedRounds: 0, consecutiveZeroSpecimenRounds: 0 }), true);
  assert.equal(shouldRequireSpecimen({ mode: 'solo', completedRounds: 3, consecutiveZeroSpecimenRounds: 0 }), false);
  assert.equal(shouldRequireSpecimen({ mode: 'solo', completedRounds: 3, consecutiveZeroSpecimenRounds: 1 }), false);
  assert.equal(shouldRequireSpecimen({ mode: 'solo', completedRounds: 3, consecutiveZeroSpecimenRounds: 2 }), true);
  assert.equal(shouldRequireSpecimen({ mode: 'relaxed', completedRounds: 3, consecutiveZeroSpecimenRounds: 2 }), true);
  assert.equal(shouldRequireSpecimen({ mode: 'rivals', completedRounds: 3, consecutiveZeroSpecimenRounds: 2 }), false, 'anti-drought is strictly Solo/Relaxed per ERR-05');

  // Verify 100% Specimen sampling on Visit-1, Solo/Relaxed anti-drought, and Daily Dig across 40 seeds each
  let naturalZeroCount = 0;
  for (let i = 1; i <= 40; i++) {
    const seed = `w6-p-n03-seed-${i}`;
    const natural = generateBoard(dict, cubes, {
      gridSize: 4,
      seed,
      mode: 'solo',
      completedRounds: 5,
      consecutiveZeroSpecimenRounds: 0,
      specimens: specData,
    });
    assert.equal(natural.specimenRequired, false);
    if (natural.specimenHits === 0) naturalZeroCount++;

    const visit1 = generateBoard(dict, cubes, {
      gridSize: 4,
      seed,
      mode: 'solo',
      completedRounds: 0,
      specimens: specData,
    });
    assert.equal(visit1.specimenRequired, true);
    assert.equal(visit1.passedAllGates, true);
    assert.ok(visit1.specimenHits >= 1, `Visit-1 seed ${seed} must have >=1 Specimen`);
    assert.ok(visit1.specimenWordsFound.length >= 1);
    assert.ok(visit1.specimenCardIds.length >= 1);

    const drought = generateBoard(dict, cubes, {
      gridSize: 4,
      seed,
      mode: 'relaxed',
      completedRounds: 4,
      consecutiveZeroSpecimenRounds: 2,
      specimens: specData,
    });
    assert.equal(drought.specimenRequired, true);
    assert.equal(drought.passedAllGates, true);
    assert.ok(drought.specimenHits >= 1, `Anti-drought seed ${seed} must have >=1 Specimen`);
    assert.deepEqual(drought.faces, visit1.faces, 'same seed + requireSpecimen=true yields identical tray');
  }
  assert.ok(naturalZeroCount > 0, 'some natural 4x4 trays have 0 Specimens, proving Visit-1/anti-drought actively promoted them');

  // Daily Dig 100% Specimen guarantee + Official vs Pure Classic parity with real data/specimens.json
  for (let day = 1; day <= 15; day++) {
    const dateStr = `2026-12-${String(day).padStart(2, '0')}`;
    const dQ = generateDailyBoard(dict, cubes, dateStr, { ruleset: 'quartz', specimens: specData });
    const dC = generateDailyBoard(dict, cubes, dateStr, { ruleset: 'classic', specimens: specData });
    assert.equal(dQ.specimenRequired, true);
    assert.ok(dQ.specimenHits >= 1, `Daily ${dateStr} must contain >=1 Specimen`);
    assert.deepEqual(dQ.faces, dC.faces);
    assert.deepEqual(dQ.specimenCardIds, dC.specimenCardIds);
    const verifyFound = findTraySpecimens(dQ.solved.words, specMap);
    assert.deepEqual(verifyFound.specimenWordsFound, dQ.specimenWordsFound);
  }

  // Real data/specimens.json once-per-card +5 cap via scoreClaimedWords (SPRING & STEAM share AR-TS-01)
  const round = scoreClaimedWords(
    [
      { word: 'SPRING', veinHits: 0 }, // AR-TS-01 first -> 7 + 5 = 12
      { word: 'STEAM', veinHits: 1 }, // AR-TS-01 repeat -> 4*2 + 0 = 8 (no 2nd +5!)
      { word: 'PINE', veinHits: 0 }, // AR-OF-01 distinct -> 2 + 5 = 7
    ],
    { gridSize: 4, ruleset: 'quartz', specimenMap: specMap },
  );
  assert.equal(round.entries[0].specimenCardId, 'AR-TS-01');
  assert.equal(round.entries[0].specimenBonus, 5);
  assert.equal(round.entries[1].specimenCardId, 'AR-TS-01');
  assert.equal(round.entries[1].specimenBonus, 0);
  assert.equal(round.entries[1].isSpecimenRepeat, true);
  assert.equal(round.entries[2].specimenCardId, 'AR-OF-01');
  assert.equal(round.entries[2].specimenBonus, 5);
  assert.equal(round.totalPoints, 12 + 8 + 7);
});

// ── W3-S3-15: Fact Checker (--release & Conflict Guards) & Static Pipeline Gate ─
test('W3-S3-15: tools/check-facts.mjs passes dev, blocks --release until ownerReviewed, and catches all conflict/filler/ENABLE violations', async () => {
  const dict = await getDict();
  const liveSpec = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));

  // Live repo passes both dev and --release once all 28 cards are ownerReviewed: true (OD-W7-01)
  const devRes = await checkFacts({ rootDir: root, dict, release: false });
  assert.equal(devRes.ok, true, `dev check-facts errors: ${devRes.errors.join('; ')}`);
  assert.equal(devRes.stats.cards, 28);
  assert.equal(devRes.stats.trays, 4);
  assert.equal(devRes.stats.unreviewedCount, 0);

  const relPass = await checkFacts({ rootDir: root, dict, release: true });
  assert.equal(relPass.ok, true, `release check-facts errors: ${relPass.errors.join('; ')}`);

  // --release fails strictly whenever any card lacks ownerReviewed: true
  const unreviewedClone = structuredClone(liveSpec);
  for (const c of unreviewedClone.cards) c.ownerReviewed = false;
  const relFail = await checkFacts({ rootDir: root, dict, specData: unreviewedClone, release: true });
  assert.equal(relFail.ok, false);
  assert.ok(relFail.errors.some((e) => e.includes('--release gate FAILED')));

  // Break-guard negative cases: every authenticity, conflict, ENABLE, filler, whisper & length ban must trigger
  const cases = [
    ['wrong 1976 state mineral', (s) => { s.cards[0].note = s.cards[0].note.replace('1967', '1976'); }, /1976/],
    ['creek arch 1882-83 conflict', (s) => { s.cards[21].note += ' (1882-83)'; }, /1882/],
    ['creek arch 1886 conflict', (s) => { s.cards[21].note += ' 1886'; }, /1886/],
    ['music mtn 1,405 conflict', (s) => { s.cards[15].note += ' at 1,405 ft'; }, /1,?405/],
    ['music mtn 1418 conflict', (s) => { s.cards[15].note += ' at 1418 ft'; }, /1,?418/],
    ['amethyst falsehood', (s) => { s.cards[0].note += ' Purple amethyst shines.'; }, /amethyst/i],
    ['un-negated volcanic claim', (s) => { s.cards[8].note = 'Heated by volcanic rock below.'; }, /volcanic/i],
    ['3L generic filler HOT', (s) => { s.cards[7].words.push('HOT'); }, /filler/i],
    ['non-ENABLE word OUACHITA', (s) => { s.cards[0].words.push('OUACHITA'); }, /ENABLE/],
    ['whisper word-length leak', (s) => { s.cards[0].habitatWhisper = 'Clear 6-letter crystal vein near town'; }, /length clue/i],
    ['note exceeding 35 words', (s) => { s.cards[0].note = `${s.cards[0].note} ${'quartz '.repeat(20)}`; }, /1\.\.35 words/],
  ];

  for (const [label, mutate, expectedPattern] of cases) {
    const mutated = structuredClone(liveSpec);
    mutate(mutated);
    const r = await checkFacts({ rootDir: root, dict, specData: mutated, release: false });
    assert.equal(r.ok, false, `check-facts must fail on ${label}`);
    assert.ok(r.errors.some((e) => expectedPattern.test(e)), `check-facts error for ${label} matched ${expectedPattern} (got: ${r.errors.join(' | ')})`);
  }
});

test('W3-S3-15: tools/check-pipeline.mjs --static locks WF-6 §3A config/materials, CSS/URL hygiene & manifest parity', () => {
  assert.deepEqual(checkStaticConfigAndMaterials(), [], 'live config.js & materials.js match WF-6 §3A');
  const liveRes = checkPipeline({ rootDir: root, staticOnly: true });
  assert.equal(liveRes.ok, true, `live check-pipeline errors: ${liveRes.errors.join('; ')}`);

  // Negative break-guard using an isolated temporary workspace directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pipe-guard-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/styles'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/js'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'src/styles/bad.css'), 'body { background: url(../assets/bg.webp); }');
    fs.writeFileSync(path.join(tmpDir, 'src/js/bad.js'), 'export let leaky = 1;\nexport * from "./x.js";\n');
    fs.writeFileSync(path.join(tmpDir, 'assets/manifest.json'), JSON.stringify({ files: ['missing.webp'] }));
    fs.writeFileSync(
      path.join(tmpDir, 'index.html'),
      '<!doctype html><link rel="stylesheet" href="https://example.com/x.css"><script>const ART_MANIFEST = {"files":[]};</script>',
    );

    const badRes = checkPipeline({ rootDir: tmpDir, staticOnly: true });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.errors.some((e) => e.includes('url(../assets/')), 'catches relative CSS url(../assets/...)');
    assert.ok(badRes.errors.some((e) => e.includes('export let')), 'catches export let');
    assert.ok(badRes.errors.some((e) => e.includes('export re-export')), 'catches export *');
    assert.ok(badRes.errors.some((e) => e.includes('missing asset file')), 'catches missing manifest asset');
    assert.ok(badRes.errors.some((e) => e.includes('external http(s)')), 'catches external URL in index.html');
    assert.ok(badRes.errors.some((e) => e.includes('out of sync')), 'catches ART_MANIFEST mismatch');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ── W6-S1-07: M4 Monte Carlo Calibration Gate & Failure-Detector Break-Guards ─
test('W6-S1-07: tools/calibrate-cubes.mjs passes deterministic mini-sweep & evaluateM4Gates catches every threshold breach', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));

  // Deterministic mini-sweep verifying full pipeline (2000 seeds/grid, 100 rival matches/tier, 30 Daily Dig days)
  const cal = await runCalibration({
    rootDir: root,
    dict,
    cubes,
    specData,
    seedsPerGrid: 2000,
    rivalMatchesPerTier: 100,
    dailyDays: 30,
    samplingTrials: 60,
    checkPerCardFloor: false, // full 10,000-seed per-card >=2% gate verified via CLI run
  });
  assert.equal(cal.ok, true, `M4 mini-sweep failures: ${cal.failures.join('; ')}`);
  assert.equal(cal.results.sampling.daily.days, 30);
  assert.equal(cal.results.sampling.daily.distinctTrays, 30);
  assert.equal(cal.results.sampling.daily.specimenGuaranteeRate, 1);
  assert.equal(cal.results.sampling.visit1.specimenGuaranteeRate, 1);
  assert.equal(cal.results.sampling.antiDrought.specimenGuaranteeRate, 1);

  // Break-guard checks on evaluateM4Gates: verify every single M4 gate triggers failure when breached
  const guardCases = [
    ['reroll >= 10%', (r) => { r.grids[4].rerollRate = 0.11; }, /rerollRate/],
    ['solvability < 99%', (r) => { r.grids[5].solvabilityRate = 0.985; }, /solvability/],
    ['5+L bridge rate < 92%', (r) => { r.grids[4].firstTryBridgeRate = 0.9; }, /Bridge rate/],
    ['4x4 natural Specimen > 55%', (r) => { r.grids[4].naturalSpecimenRate = 0.6; }, /outside \[40%, 55%\]/],
    ['4x4 natural Specimen < 40%', (r) => { r.grids[4].naturalSpecimenRate = 0.35; }, /outside \[40%, 55%\]/],
    ['minCard < 2.0%', (r) => { r.grids[4].minCard = { id: 'AR-VH-04', rate: 0.015 }; }, /< 2\.0%/],
    ['non-monotonic rival win-rate', (r) => { r.rivals[4].tiers.vance.humanWinRate = r.rivals[4].tiers.holloway.humanWinRate; }, /not strictly monotonic/],
    ['unauthorized raw-ENABLE rival word', (r) => { r.rivals[5].tiers.mercer.unauthorizedRawEnableWords = 1; }, /raw-ENABLE/],
    ['5x5 rival wordBounds breach', (r) => { r.rivals[5].tiers.mercer.boundsViolations = 1; }, /wordBounds/],
    ['Daily Dig Specimen miss', (r) => { r.sampling.daily.specimenGuaranteeRate = 0.96; }, /Daily Dig Specimen/],
    ['Visit-1 Specimen miss', (r) => { r.sampling.visit1.specimenGuaranteeRate = 0.98; }, /Visit-1 Specimen/],
  ];

  for (const [label, mutate, pat] of guardCases) {
    const clone = structuredClone(cal.results);
    clone.grids[4].minCard = { id: 'AR-VH-04', rate: 0.025 };
    clone.grids[5].minCard = { id: 'AR-GQ-02', rate: 0.035 };
    mutate(clone);
    const errs = evaluateM4Gates(clone, { checkPerCardFloor: true, checkNaturalEnvelope: true });
    assert.ok(errs.some((e) => pat.test(e)), `evaluateM4Gates must catch ${label} (got: ${errs.join(' | ')})`);
  }
});

// ── W5-OD-03: Difficulty-Linked Cube Letter Orientation & 6-Face Metadata ────
test('W5-OD-03: difficulty-linked Cube Orientation resolution, tray rotation math, ambiguous underlines & authentic 6-face metadata', async () => {
  const dict = await getDict();
  const cubes = getCubes();

  // 1. Difficulty-linked 'auto' resolution matrix (OD-W4-03)
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'relaxed' }), 'aligned', 'Relaxed defaults to Aligned');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'boone' }), 'aligned', 'Tier 1 Boone defaults to Aligned');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'solo' }), 'random', 'Solo Timed defaults to Random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'daily' }), 'random', 'Daily Dig defaults to Random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'holloway' }), 'random', 'Tier 2 Holloway defaults to Random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'vance' }), 'random', 'Tier 3 Vance defaults to Random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'mercer' }), 'random', 'Tier 4 Mercer defaults to Random');

  // Explicit overrides win across every mode
  for (const ctx of [
    { mode: 'relaxed' },
    { mode: 'solo' },
    { mode: 'daily' },
    { mode: 'rival', rivalId: 'boone' },
    { mode: 'rival', rivalId: 'mercer' },
  ]) {
    assert.equal(resolveCubeOrientationMode('aligned', ctx), 'aligned');
    assert.equal(resolveCubeOrientationMode('random', ctx), 'random');
  }

  // 2. Ambiguous orientation letters (M, W, N, Z, U, C, H, I, O, S, X) underline strictly in Random mode
  const expectedAmbiguous = ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X'];
  assert.equal(AMBIGUOUS_ORIENTATION_LETTERS.size, expectedAmbiguous.length);
  for (const ch of expectedAmbiguous) {
    assert.equal(isAmbiguousOrientationLetter(ch), true, `${ch} is ambiguous`);
    assert.equal(needsOrientationUnderline(ch, 'random'), true, `${ch} underlined in Random mode`);
    assert.equal(needsOrientationUnderline(ch, 'aligned'), false, `${ch} NOT underlined in Aligned mode`);
  }
  for (const clear of ['A', 'B', 'D', 'E', 'F', 'G', 'J', 'K', 'L', 'P', 'R', 'T', 'V', 'Y', 'Qu']) {
    assert.equal(isAmbiguousOrientationLetter(clear), false, `${clear} is unambiguous`);
    assert.equal(needsOrientationUnderline(clear, 'random'), false);
    assert.equal(needsOrientationUnderline(clear, 'aligned'), false);
  }

  // 3. effectiveCubeAngle(logicalIdx, trayRotSteps, mode, cubeOrientations)
  const sampleOrient = [0, 90, 180, 270];
  for (let i = 0; i < sampleOrient.length; i++) {
    for (const rot of [-1, 0, 1, 2, 3, 4]) {
      assert.equal(effectiveCubeAngle(i, rot, 'aligned', sampleOrient), 0, 'Aligned mode always stays upright (0 deg)');
    }
  }
  assert.equal(effectiveCubeAngle(0, 1, 'random', sampleOrient), 90, '0 deg + 1 CW turn = 90 deg');
  assert.equal(effectiveCubeAngle(1, -1, 'random', sampleOrient), 0, '90 deg + 1 CCW turn rotates upright to 0 deg');
  assert.equal(effectiveCubeAngle(2, 2, 'random', sampleOrient), 0, '180 deg + 2 turns rotates upright to 0 deg');
  assert.equal(effectiveCubeAngle(3, 1, 'random', sampleOrient), 0, '270 deg + 1 CW turn rotates upright to 0 deg');
  assert.deepEqual(getEffectiveCubeAngles(sampleOrient, 1, 'random'), [90, 180, 270, 0]);
  assert.deepEqual(getEffectiveCubeAngles(sampleOrient, 4, 'random'), sampleOrient, '4 quarter-turns restore original angles');
  assert.deepEqual(getEffectiveCubeAngles(sampleOrient, 1, 'aligned'), [0, 0, 0, 0]);
  assert.equal(normalizeOrientationAngle(-90), 270);
  assert.equal(normalizeOrientationAngle(450), 90);

  // 4. Deterministic cubeOrientations[] & authentic 6-face cubeFaces[] on 4x4, 5x5, Daily Dig & forced boards
  const seenAngles = new Set();
  for (const gridSize of [4, 5]) {
    const b1 = generateBoard(dict, cubes, { gridSize, seed: `w5-orient-${gridSize}` });
    const b2 = generateBoard(dict, cubes, { gridSize, seed: `w5-orient-${gridSize}` });
    assert.deepEqual(b1.cubeOrientations, b2.cubeOrientations, 'cubeOrientations are deterministic per boardSeed');
    assert.deepEqual(b1.cubeFaces, b2.cubeFaces, 'cubeFaces are deterministic per boardSeed');
    assert.equal(b1.cubeOrientations.length, gridSize * gridSize);
    assert.equal(b1.cubeFaces.length, gridSize * gridSize);
    assert.equal(b1.orientationUnderlines.length, gridSize * gridSize);

    // Every cubeFaces[i] matches an authentic 6-face cube from data/cubes.json with cubeFaces[i][0] === faces[i]
    const canonicalMultisets = cubes.sets[gridSize].cubes.map((c) => [...c.faces].map((f) => (f === 'QU' ? 'Qu' : f)).sort().join(','));
    const usedMultisets = [];
    for (let i = 0; i < gridSize * gridSize; i++) {
      assert.ok([0, 90, 180, 270].includes(b1.cubeOrientations[i]), `valid 90-deg angle at ${i}`);
      seenAngles.add(b1.cubeOrientations[i]);
      assert.equal(b1.cubeFaces[i].length, 6, `cube ${i} has 6 faces`);
      assert.equal(b1.cubeFaces[i][0], b1.faces[i], `cubeFaces[${i}][0] equals rolled top face ${b1.faces[i]}`);
      assert.equal(b1.orientationUnderlines[i], isAmbiguousOrientationLetter(b1.faces[i]));
      usedMultisets.push([...b1.cubeFaces[i]].sort().join(','));
    }
    assert.deepEqual(usedMultisets.sort(), canonicalMultisets.sort(), `${gridSize}x${gridSize} rolled cubeFaces match physical cubes.json 1:1`);

    // Verify rollRawFaces === rollRawCubes.faces (zero RNG drift!)
    const rA = createRng(12345);
    const rB = createRng(12345);
    assert.deepEqual(rollRawFaces(gridSize, cubes, rA), rollRawCubes(gridSize, cubes, rB).faces);
    assert.equal(rA.nextUint32(), rB.nextUint32(), 'rollRawCubes consumes identical RNG state as rollRawFaces');
  }
  assert.equal(seenAngles.size, 4, 'All 4 orientations (0/90/180/270) occur across seeded boards');

  // Daily Dig Official vs Pure Classic share identical cubeOrientations & cubeFaces
  const dQ = generateDailyBoard(dict, cubes, '2026-12-03', { ruleset: 'quartz' });
  const dC = generateDailyBoard(dict, cubes, '2026-12-03', { ruleset: 'classic' });
  assert.deepEqual(dQ.cubeOrientations, dC.cubeOrientations);
  assert.deepEqual(dQ.cubeFaces, dC.cubeFaces);

  // createBoardFromFaces also populates valid cubeOrientations & 6-face cubeFaces
  const forced = createBoardFromFaces(
    ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X', 'A', 'E', 'R', 'T', 'Qu'],
    dict,
    { gridSize: 4, veinIndices: [0, 10], seed: 99 },
  );
  assert.equal(forced.cubeOrientations.length, 16);
  assert.equal(forced.cubeFaces.length, 16);
  assert.ok(forced.cubeFaces.every((arr, i) => arr.length === 6 && arr[0] === forced.faces[i]));
  assert.deepEqual(
    forced.orientationUnderlines,
    [true, true, true, true, true, true, true, true, true, true, true, false, false, false, false, false],
  );
  assert.deepEqual(generateCubeOrientations(99, 4, 0), forced.cubeOrientations);
});

test('W6-S3-03: AI Rival maxBound scales proportionally with duration, keeps saturation <20% across 120s/180s/300s & enforces calibration parity gates', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));
  const specMap = buildSpecimenWordMap(specData);
  const { calibrateRivalDurations, evaluateM4Gates, runCalibration } = await import('../tools/calibrate-cubes.mjs');

  // 1. computeRivalWordBounds scales 300s ceiling by dScale (1.35x) and mildly tapers 120s ceiling
  for (const id of RIVAL_IDS) {
    const cfg = RIVALS[id];
    for (const gridSize of [4, 5]) {
      const b120 = computeRivalWordBounds(cfg, gridSize, 120);
      const b180 = computeRivalWordBounds(cfg, gridSize, 180);
      const b300 = computeRivalWordBounds(cfg, gridSize, 300);
      assert.equal(b180.maxBound, cfg.wordBounds[gridSize][1], `${id} ${gridSize}x${gridSize} 180s maxBound equals wordBounds[1]`);
      assert.ok(b120.maxBound < b180.maxBound, `${id} ${gridSize}x${gridSize} 120s tapers maxBound below 180s`);
      assert.ok(b300.maxBound > b180.maxBound, `${id} ${gridSize}x${gridSize} 300s scales maxBound above 180s`);
      assert.equal(b300.maxBound, Math.round(cfg.wordBounds[gridSize][1] * cfg.durationScale[300]));
    }
  }

  // 2. Across 60 boards/grid on 4x4 & 5x5, 300s rivals scale cleanly above 180s word averages & respect duration-scaled ceilings with <20% saturation
  for (const gridSize of [4, 5]) {
    const durRes = calibrateRivalDurations(dict, cubes, specData, gridSize, 60);
    for (const dur of [120, 180, 300]) {
      const tiers = durRes.byDuration[dur].tiers;
      for (const id of RIVAL_IDS) {
        assert.equal(tiers[id].boundsViolations, 0, `${gridSize}x${gridSize} ${dur}s ${id} zero duration-scaled boundsViolations`);
        assert.ok(
          tiers[id].ceilingSaturationRate < 0.2,
          `${gridSize}x${gridSize} ${dur}s ${id} ceilingSaturationRate ${(tiers[id].ceilingSaturationRate * 100).toFixed(1)}% < 20%`,
        );
      }
      assert.ok(tiers.boone.avgRivalWords < tiers.holloway.avgRivalWords && tiers.holloway.avgRivalWords < tiers.vance.avgRivalWords && tiers.vance.avgRivalWords < tiers.mercer.avgRivalWords);
    }
    for (const id of RIVAL_IDS) {
      const w120 = durRes.byDuration[120].tiers[id].avgRivalWords;
      const w180 = durRes.byDuration[180].tiers[id].avgRivalWords;
      const w300 = durRes.byDuration[300].tiers[id].avgRivalWords;
      assert.ok(w120 < w180 && w180 < w300, `${gridSize}x${gridSize} ${id} words scale strictly with duration (${w120.toFixed(1)} < ${w180.toFixed(1)} < ${w300.toFixed(1)})`);
      assert.ok(w300 / w180 >= 1.2, `${gridSize}x${gridSize} ${id} 300s words grow meaningfully vs 180s (ratio ${(w300 / w180).toFixed(2)})`);
    }
  }

  // 3. evaluateM4Gates catches >=20% ceiling saturation and >18pp duration win-rate parity drift
  const baseOut = await runCalibration({
    dict,
    cubes,
    specData,
    seedsPerGrid: 60,
    rivalMatchesPerTier: 40,
    durationMatchesPerTier: 40,
    dailyDays: 5,
    samplingTrials: 20,
    checkPerCardFloor: false,
    checkNaturalEnvelope: false,
  });
  const satCopy = structuredClone(baseOut.results);
  satCopy.rivalDurations[5].byDuration[300].tiers.mercer.ceilingSaturationRate = 0.25;
  assert.ok(evaluateM4Gates(satCopy, { checkPerCardFloor: false, checkNaturalEnvelope: false }).some((m) => /ceiling saturation/.test(m)));

  const driftCopy = structuredClone(baseOut.results);
  driftCopy.rivalDurations[5].byDuration[300].tiers.mercer.humanWinRate =
    Math.min(1, driftCopy.rivalDurations[5].byDuration[180].tiers.mercer.humanWinRate + 0.35);
  assert.ok(evaluateM4Gates(driftCopy, { checkPerCardFloor: false, checkNaturalEnvelope: false }).some((m) => /win-rate parity drift/.test(m)));
});

test('board fingerprinting: computeBoardFingerprints is rotation-invariant and detects identical letter multisets on 4x4 and 5x5', () => {
  for (const [gridSize, faces] of [
    [4, ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'Y']],
    [5, ['Qu', 'A', 'R', 'T', 'S', 'S', 'E', 'Z', 'O', 'P', 'P', 'I', 'N', 'E', 'R', 'C', 'L', 'A', 'S', 'I', 'M', 'O', 'U', 'N', 'T']],
  ]) {
    const baseFp = computeBoardFingerprints(faces, gridSize);
    assert.ok(Number.isInteger(baseFp.layoutHash) && baseFp.layoutHash >= 0);
    assert.ok(Number.isInteger(baseFp.letterSetHash) && baseFp.letterSetHash >= 0);

    // Every 90-degree tray rotation yields the exact same canonical layoutHash & letterSetHash
    for (let rot = 1; rot < 4; rot++) {
      const rotated = Array.from({ length: faces.length }, (_, vIdx) => faces[visualToLogicalIndex(vIdx, gridSize, rot)]);
      const rotFp = computeBoardFingerprints(rotated, gridSize);
      assert.equal(rotFp.layoutHash, baseFp.layoutHash, `${gridSize}x${gridSize} rot=${rot * 90}deg preserves layoutHash`);
      assert.equal(rotFp.letterSetHash, baseFp.letterSetHash, `${gridSize}x${gridSize} rot=${rot * 90}deg preserves letterSetHash`);
    }

    // Swapping two different cells changes layoutHash while keeping letterSetHash identical
    const swapped = [...faces];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    const swapFp = computeBoardFingerprints(swapped, gridSize);
    assert.notEqual(swapFp.layoutHash, baseFp.layoutHash, `${gridSize}x${gridSize} swap changes layoutHash`);
    assert.equal(swapFp.letterSetHash, baseFp.letterSetHash, `${gridSize}x${gridSize} swap preserves identical letterSetHash`);

    // Changing one face letter changes both layoutHash and letterSetHash
    const mutated = [...faces];
    mutated[0] = mutated[0] === 'X' ? 'B' : 'X';
    const mutFp = computeBoardFingerprints(mutated, gridSize);
    assert.notEqual(mutFp.layoutHash, baseFp.layoutHash);
    assert.notEqual(mutFp.letterSetHash, baseFp.letterSetHash);
  }
});

test('W6-S3-03: AI Rival ladder is monotonic on Pure Classic, competitive vs Boone at skill=0.25 (65-90%), and <=60pp adjacent drop at skill=0.50/0.75', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));
  const { calibrateRivals, calibrateRivalSkillBands, evaluateM4Gates, runCalibration } = await import('../tools/calibrate-cubes.mjs');

  // 1. Pure Classic population calibration is strictly monotonic on 4x4 & 5x5 with <20% saturation and 0 bounds/ledger errors
  for (const gridSize of [4, 5]) {
    const cls = calibrateRivals(dict, cubes, specData, gridSize, 150, 180, 'classic');
    assert.equal(cls.ruleset, 'classic');
    const t = cls.tiers;
    for (let i = 0; i < RIVAL_IDS.length - 1; i++) {
      const a = RIVAL_IDS[i];
      const b = RIVAL_IDS[i + 1];
      assert.ok(t[a].humanWinRate > t[b].humanWinRate, `${gridSize}x${gridSize} classic win rate ${a}(${(t[a].humanWinRate * 100).toFixed(1)}%) > ${b}(${(t[b].humanWinRate * 100).toFixed(1)}%)`);
      assert.ok(t[a].avgRivalGross < t[b].avgRivalGross, `${gridSize}x${gridSize} classic avgGross ${a} < ${b}`);
      assert.ok(t[a].avgRivalNet < t[b].avgRivalNet, `${gridSize}x${gridSize} classic avgNet ${a} < ${b}`);
    }
    for (const id of RIVAL_IDS) {
      assert.equal(t[id].boundsViolations, 0, `${gridSize}x${gridSize} classic ${id} boundsViolations === 0`);
      assert.equal(t[id].unauthorizedRawEnableWords, 0, `${gridSize}x${gridSize} classic ${id} raw-ENABLE === 0`);
      assert.equal(t[id].ledgerMismatches, 0, `${gridSize}x${gridSize} classic ${id} ledgerMismatches === 0`);
      assert.ok(t[id].ceilingSaturationRate < 0.2, `${gridSize}x${gridSize} classic ${id} ceiling saturation < 20%`);
    }
  }

  // 2. Fixed-skill bands (0.25, 0.50, 0.75, 0.90) on 4x4 180s for both Quartz and Pure Classic
  for (const ruleset of ['quartz', 'classic']) {
    const sb = calibrateRivalSkillBands(dict, cubes, specData, 4, { ruleset, durationSec: 180, matchesPerBand: 150 });
    const b25 = sb.bands['0.25'];
    assert.ok(
      b25.winRates.boone >= 0.65 && b25.winRates.boone <= 0.9,
      `${ruleset} skill=0.25 vs boone ${(b25.winRates.boone * 100).toFixed(1)}% in [65%, 90%]`,
    );
    for (const sKey of ['0.50', '0.75']) {
      const band = sb.bands[sKey];
      assert.ok(
        band.maxAdjacentDrop <= 0.6,
        `${ruleset} skill=${sKey} max adjacent drop ${(band.maxAdjacentDrop * 100).toFixed(1)}pp <= 60pp`,
      );
      const wr = RIVAL_IDS.map((id) => band.winRates[id]);
      for (let i = 0; i < wr.length - 1; i++) {
        assert.ok(wr[i] >= wr[i + 1], `${ruleset} skill=${sKey} non-increasing win rate across tiers`);
      }
    }
  }

  // 3. Break-guard checks on evaluateM4Gates for Pure Classic & fixed-skill thresholds
  const baseOut = await runCalibration({
    dict,
    cubes,
    specData,
    seedsPerGrid: 60,
    rivalMatchesPerTier: 100,
    classicMatchesPerTier: 100,
    durationMatchesPerTier: 60,
    skillBandMatches: 150,
    dailyDays: 5,
    samplingTrials: 20,
    checkPerCardFloor: false,
    checkNaturalEnvelope: false,
    checkSkillBands: true,
  });
  const rivalFailures = baseOut.failures.filter((f) => /rival|skill|classic|boone/i.test(f));
  assert.deepEqual(rivalFailures, [], `rival/classic/skill-band calibration failed: ${rivalFailures.join('; ')}`);

  const classicBreak = structuredClone(baseOut.results);
  classicBreak.rivalsClassic[4].tiers.vance.humanWinRate = classicBreak.rivalsClassic[4].tiers.holloway.humanWinRate;
  assert.ok(
    evaluateM4Gates(classicBreak, { checkPerCardFloor: false, checkNaturalEnvelope: false, checkSkillBands: true })
      .some((m) => /4x4 classic rival win-rate/.test(m)),
    'evaluateM4Gates catches Pure Classic non-monotonicity',
  );

  const booneTooEasy = structuredClone(baseOut.results);
  booneTooEasy.rivalSkillBands.quartz.bands['0.25'].winRates.boone = 0.99;
  assert.ok(
    evaluateM4Gates(booneTooEasy, { checkPerCardFloor: false, checkNaturalEnvelope: false, checkSkillBands: true })
      .some((m) => /skill=0\.25 vs boone/.test(m)),
    'evaluateM4Gates catches automatic Boone (>90%) at skill=0.25',
  );

  const cliffTooSteep = structuredClone(baseOut.results);
  cliffTooSteep.rivalSkillBands.classic.bands['0.50'].maxAdjacentDrop = 0.72;
  assert.ok(
    evaluateM4Gates(cliffTooSteep, { checkPerCardFloor: false, checkNaturalEnvelope: false, checkSkillBands: true })
      .some((m) => /classic skill=0\.50 max adjacent tier drop/.test(m)),
    'evaluateM4Gates catches >60pp adjacent tier cliff at skill=0.50',
  );
});

test('W6-S3-04: 4x4 300s proportionally scales lower Assay Rank tiers when Crown clamps at 0.95 so Motherlode-to-Crown width is >= 0.10 of C_common', () => {
  const t4_300 = computeAssayRankThresholds(200, 4, 300);
  const motherlode = t4_300.thresholds[4];
  const crown = t4_300.thresholds[5];
  assert.equal(motherlode.id, 'motherlode');
  assert.equal(crown.id, 'crown');
  assert.equal(crown.effectiveRatio, 0.95, 'Crown clamps at 0.95 of C_common');
  assert.equal(crown.points, 190);
  const bandWidth = crown.effectiveRatio - motherlode.effectiveRatio;
  assert.ok(
    bandWidth >= 0.1,
    `4x4 300s Crown minus Motherlode ratio width (${bandWidth.toFixed(4)}) must be >= 0.10 of C_common`,
  );
  assert.ok(
    crown.points - motherlode.points >= 20,
    `4x4 300s Motherlode-to-Crown point span on C_common=200 (${crown.points - motherlode.points}) >= 20 pts`,
  );
  // Strictly ascending ratios across all 6 tiers with proportional spacing preserved
  for (let i = 0; i < t4_300.thresholds.length - 1; i++) {
    assert.ok(
      t4_300.thresholds[i].effectiveRatio < t4_300.thresholds[i + 1].effectiveRatio,
      `4x4 300s tier ${i} ratio < tier ${i + 1}`,
    );
  }
  // Unclamped grids/durations remain exact ratio * k
  const t4_180 = computeAssayRankThresholds(200, 4, 180);
  assert.equal(t4_180.thresholds[4].effectiveRatio, 0.68);
  assert.equal(t4_180.thresholds[5].effectiveRatio, 0.82);
  const t5_300 = computeAssayRankThresholds(400, 5, 300);
  assert.ok(Math.abs(t5_300.thresholds[5].effectiveRatio - 0.82 * 0.94) < 1e-9);
});

test('W6-S3-02: novice skill=0.25 Boone->Holloway transition is <=60pp with Holloway >=25% on Quartz & Classic while preserving OD-W4-03 Auto orientation', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));
  const { calibrateRivalSkillBands, evaluateM4Gates, runCalibration } = await import('../tools/calibrate-cubes.mjs');

  // 1. OD-W4-03 / CD-WF0-17 Auto cube orientation remains untouched (Boone aligned, Holloway..Mercer random)
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'boone' }), 'aligned');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'holloway' }), 'random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'vance' }), 'random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'mercer' }), 'random');

  // 2. skill=0.25 novice smoothness & Holloway >=25% floor across Quartz and Pure Classic
  for (const ruleset of ['quartz', 'classic']) {
    const sb = calibrateRivalSkillBands(dict, cubes, specData, 4, { ruleset, durationSec: 180, matchesPerBand: 150 });
    const b25 = sb.bands['0.25'];
    assert.ok(
      b25.winRates.boone >= 0.65 && b25.winRates.boone <= 0.9,
      `${ruleset} skill=0.25 vs boone ${(b25.winRates.boone * 100).toFixed(1)}% in [65%, 90%]`,
    );
    assert.ok(
      b25.winRates.holloway >= 0.25,
      `${ruleset} skill=0.25 vs holloway ${(b25.winRates.holloway * 100).toFixed(1)}% >= 25%`,
    );
    const bhDrop = b25.winRates.boone - b25.winRates.holloway;
    assert.ok(
      bhDrop <= 0.6,
      `${ruleset} skill=0.25 Boone->Holloway drop ${(bhDrop * 100).toFixed(1)}pp <= 60pp`,
    );
    assert.ok(
      b25.maxAdjacentDrop <= 0.6,
      `${ruleset} skill=0.25 max adjacent drop ${(b25.maxAdjacentDrop * 100).toFixed(1)}pp <= 60pp`,
    );
    for (const sKey of ['0.50', '0.75']) {
      assert.ok(
        sb.bands[sKey].maxAdjacentDrop <= 0.6,
        `${ruleset} skill=${sKey} max adjacent drop ${(sb.bands[sKey].maxAdjacentDrop * 100).toFixed(1)}pp <= 60pp`,
      );
    }
  }

  // 3. evaluateM4Gates catches skill=0.25 cliff (>60pp) and Holloway novice floor (<25%)
  const baseOut = await runCalibration({
    dict,
    cubes,
    specData,
    seedsPerGrid: 40,
    rivalMatchesPerTier: 80,
    classicMatchesPerTier: 80,
    durationMatchesPerTier: 50,
    skillBandMatches: 150,
    dailyDays: 5,
    samplingTrials: 20,
    checkPerCardFloor: false,
    checkNaturalEnvelope: false,
    checkSkillBands: true,
  });
  const rivalFailures = baseOut.failures.filter((f) => /rival|skill|classic|boone|holloway/i.test(f));
  assert.deepEqual(rivalFailures, [], `W6-S3-02 calibration failures: ${rivalFailures.join('; ')}`);

  const noviceCliff = structuredClone(baseOut.results);
  noviceCliff.rivalSkillBands.quartz.bands['0.25'].winRates.holloway = 0.06;
  noviceCliff.rivalSkillBands.quartz.bands['0.25'].maxAdjacentDrop = 0.8;
  const cliffMsgs = evaluateM4Gates(noviceCliff, { checkPerCardFloor: false, checkNaturalEnvelope: false, checkSkillBands: true });
  assert.ok(cliffMsgs.some((m) => /skill=0\.25 vs holloway/.test(m)), 'evaluateM4Gates catches Holloway novice floor < 25%');
  assert.ok(cliffMsgs.some((m) => /skill=0\.25 max adjacent tier drop/.test(m)), 'evaluateM4Gates catches skill=0.25 adjacent cliff > 60pp');
});

test('W7-B01 (W6-S3-02): 5x5 AI Rival fixed-skill bands stay <=60pp across Quartz & Classic and are gated by evaluateM4Gates', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));
  const { calibrateRivalSkillBands, evaluateM4Gates, runCalibration } = await import('../tools/calibrate-cubes.mjs');

  // 1. OD-W4-03 Auto cube orientation remains intact on 5x5 rivals
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'boone' }), 'aligned');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'holloway' }), 'random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'vance' }), 'random');
  assert.equal(resolveCubeOrientationMode('auto', { mode: 'rival', rivalId: 'mercer' }), 'random');

  // 2. runCalibration populates rivalSkillBandsByGrid[4] and [5] (120-match audit window) and passes all rival/skill gates
  const baseOut = await runCalibration({
    dict,
    cubes,
    specData,
    seedsPerGrid: 40,
    rivalMatchesPerTier: 80,
    classicMatchesPerTier: 80,
    durationMatchesPerTier: 50,
    skillBandMatches: 120,
    dailyDays: 5,
    samplingTrials: 20,
    checkPerCardFloor: false,
    checkNaturalEnvelope: false,
    checkSkillBands: true,
  });
  assert.ok(baseOut.results.rivalSkillBandsByGrid?.[4], 'runCalibration populates 4x4 fixed-skill bands');
  assert.ok(baseOut.results.rivalSkillBandsByGrid?.[5], 'runCalibration populates 5x5 fixed-skill bands');
  const rivalFailures = baseOut.failures.filter((f) => /rival|skill|classic|boone|holloway/i.test(f));
  assert.deepEqual(rivalFailures, [], `5x5/4x4 rival skill-band calibration failures: ${rivalFailures.join('; ')}`);

  // 3. Verify both 120-match (from baseOut) and 150-match (M4 default) 5x5 fixed-skill bands across Quartz & Pure Classic
  for (const ruleset of ['quartz', 'classic']) {
    const windows = [
      [120, baseOut.results.rivalSkillBandsByGrid[5][ruleset]],
      [150, calibrateRivalSkillBands(dict, cubes, specData, 5, { ruleset, durationSec: 180, matchesPerBand: 150 })],
    ];
    for (const [matchesPerBand, sb] of windows) {
      const b25 = sb.bands['0.25'];
      assert.ok(
        b25.winRates.boone >= 0.65 && b25.winRates.boone <= 0.9,
        `5x5 ${ruleset} (${matchesPerBand}m) skill=0.25 vs boone ${(b25.winRates.boone * 100).toFixed(1)}% in [65%, 90%]`,
      );
      assert.ok(
        b25.winRates.holloway >= 0.25,
        `5x5 ${ruleset} (${matchesPerBand}m) skill=0.25 vs holloway ${(b25.winRates.holloway * 100).toFixed(1)}% >= 25%`,
      );
      for (const sKey of ['0.25', '0.50', '0.75']) {
        const band = sb.bands[sKey];
        assert.ok(
          band.maxAdjacentDrop <= 0.6,
          `5x5 ${ruleset} (${matchesPerBand}m) skill=${sKey} max adjacent drop ${(band.maxAdjacentDrop * 100).toFixed(1)}pp <= 60pp`,
        );
      }
      for (const sKey of ['0.25', '0.50', '0.75', '0.90']) {
        const wr = RIVAL_IDS.map((id) => sb.bands[sKey].winRates[id]);
        for (let i = 0; i < wr.length - 1; i++) {
          assert.ok(
            wr[i] >= wr[i + 1],
            `5x5 ${ruleset} (${matchesPerBand}m) skill=${sKey} non-increasing win rate across tiers`,
          );
        }
      }
    }
  }

  // 4. Break-guard assertions: evaluateM4Gates catches 5x5 cliffs, novice Boone bounds, and non-monotonicity
  const cliff5x5 = structuredClone(baseOut.results);
  cliff5x5.rivalSkillBandsByGrid[5].quartz.bands['0.50'].maxAdjacentDrop = 0.642;
  cliff5x5.rivalSkillBandsByGrid[5].classic.bands['0.50'].maxAdjacentDrop = 0.65;
  cliff5x5.rivalSkillBandsByGrid[5].quartz.bands['0.25'].winRates.boone = 0.94;
  cliff5x5.rivalSkillBandsByGrid[5].classic.bands['0.75'].winRates.mercer =
    cliff5x5.rivalSkillBandsByGrid[5].classic.bands['0.75'].winRates.vance + 0.05;
  const msgs = evaluateM4Gates(cliff5x5, { checkPerCardFloor: false, checkNaturalEnvelope: false, checkSkillBands: true });
  assert.ok(msgs.some((m) => /5x5 quartz skill=0\.50 max adjacent tier drop/.test(m)), 'evaluateM4Gates catches 5x5 quartz skill=0.50 cliff');
  assert.ok(msgs.some((m) => /5x5 classic skill=0\.50 max adjacent tier drop/.test(m)), 'evaluateM4Gates catches 5x5 classic skill=0.50 cliff');
  assert.ok(msgs.some((m) => /5x5 quartz skill=0\.25 vs boone/.test(m)), 'evaluateM4Gates catches 5x5 novice Boone >90%');
  assert.ok(msgs.some((m) => /5x5 classic skill=0\.75 non-monotonic/.test(m)), 'evaluateM4Gates catches 5x5 non-monotonic skill band');
});

test('W7-B01 (W6-S3-03): Pure Classic Assay Rank scaling restores 4x4 & 5x5 expert Crown parity without altering Glowing Quartz', async () => {
  const dict = await getDict();
  const cubes = getCubes();
  const specData = JSON.parse(fs.readFileSync(path.join(root, 'data/specimens.json'), 'utf8'));
  const specMap = buildSpecimenWordMap(specData);
  const { simulateHumanClaims } = await import('../tools/calibrate-cubes.mjs');

  // 1. Glowing Quartz thresholds remain 100% identical whether ruleset is omitted or 'quartz'
  for (const gridSize of [4, 5]) {
    for (const durationSec of [120, 180, 300]) {
      const kDef = getAssayRankScaleK(gridSize, durationSec);
      const kQ = getAssayRankScaleK(gridSize, durationSec, 'quartz');
      const kC = getAssayRankScaleK(gridSize, durationSec, 'classic');
      assert.equal(kDef, kQ, `${gridSize}x${gridSize} ${durationSec}s default k equals quartz k`);
      assert.equal(kQ, ASSAY_RANK_SCALE_K[gridSize][durationSec], `${gridSize}x${gridSize} ${durationSec}s quartz k unchanged`);
      const expectedClassicK = +(kQ * ASSAY_RANK_SCALE_K.classicMultiplier[gridSize]).toFixed(6);
      assert.equal(kC, expectedClassicK, `${gridSize}x${gridSize} ${durationSec}s classic k uses classicMultiplier`);
      assert.ok(kC < kQ, `${gridSize}x${gridSize} ${durationSec}s classic k < quartz k`);

      const tDef = computeAssayRankThresholds(300, gridSize, durationSec);
      const tQ = computeAssayRankThresholds(300, gridSize, durationSec, 'quartz');
      const tC = computeAssayRankThresholds(300, gridSize, durationSec, 'classic');
      assert.deepEqual(tDef.thresholds, tQ.thresholds, `${gridSize}x${gridSize} ${durationSec}s quartz thresholds unchanged`);
      assert.equal(tQ.ruleset, 'quartz');
      assert.equal(tC.ruleset, 'classic');
      assert.ok(
        tC.thresholds[5].points <= tQ.thresholds[5].points,
        `${gridSize}x${gridSize} ${durationSec}s classic Crown <= quartz Crown on same C_common`,
      );
      for (let i = 0; i < tC.thresholds.length - 1; i++) {
        assert.ok(
          tC.thresholds[i].effectiveRatio < tC.thresholds[i + 1].effectiveRatio,
          `${gridSize}x${gridSize} ${durationSec}s classic thresholds strictly ascending`,
        );
      }
      assert.ok(tC.thresholds[5].effectiveRatio <= ASSAY_RANK_SCALE_K.maxCeilingRatio);
    }
  }

  // 2. settleRivalMatch forwards Pure Classic ruleset into playerAssayRank
  const rBoard = generateBoard(dict, cubes, { gridSize: 5, seed: 'w6-s3-03-rival-classic', ruleset: 'classic', specimens: specMap });
  const rPlan = precommitRivalPlan(rBoard, 'boone', { durationSec: 180, ruleset: 'classic', specimenMap: specMap });
  const rClaims = simulateHumanClaims(rBoard, specMap, 1, 180, { ruleset: 'classic', fixedSkill: 0.9 });
  const settled = settleRivalMatch(rClaims, rPlan, {
    board: rBoard,
    gridSize: 5,
    durationSec: 180,
    ruleset: 'classic',
    specimenMap: specMap,
  });
  assert.equal(settled.playerAssayRank.ruleset, 'classic', 'settleRivalMatch passes ruleset="classic" into playerAssayRank');
  assert.equal(
    settled.playerAssayRank.k,
    getAssayRankScaleK(5, 180, 'classic'),
    'settleRivalMatch playerAssayRank uses 5x5 Pure Classic scale k',
  );

  // 3. 100-board Pure Classic 180s benchmark across 4x4 & 5x5 for skill=0.25, 0.50, and 0.90
  for (const gridSize of [4, 5]) {
    let s25High = 0;
    let s50CathPlus = 0;
    let s90Crown = 0;
    const BOARDS = 100;
    for (let i = 1; i <= BOARDS; i++) {
      const board = generateBoard(dict, cubes, {
        gridSize,
        seed: `w6-s3-03-classic-${gridSize}x${gridSize}-${i}`,
        ruleset: 'classic',
        specimens: specMap,
      });
      const cc = computeCCommon(board, { gridSize, ruleset: 'classic' }).cCommon;

      const c25 = simulateHumanClaims(board, specMap, i, 180, { ruleset: 'classic', fixedSkill: 0.25 });
      const sc25 = scoreClaimedWords(c25, board, { gridSize, ruleset: 'classic', specimenMap: specMap });
      const rk25 = evaluateAssayRank(sc25.totalPoints, cc, gridSize, 180, 'classic');
      if (rk25.rankIndex >= 4) s25High++;

      const c50 = simulateHumanClaims(board, specMap, i, 180, { ruleset: 'classic', fixedSkill: 0.5 });
      const sc50 = scoreClaimedWords(c50, board, { gridSize, ruleset: 'classic', specimenMap: specMap });
      const rk50 = evaluateAssayRank(sc50.totalPoints, cc, gridSize, 180, 'classic');
      if (rk50.rankIndex >= 3) s50CathPlus++;

      const c90 = simulateHumanClaims(board, specMap, i, 180, { ruleset: 'classic', fixedSkill: 0.9 });
      const sc90 = scoreClaimedWords(c90, board, { gridSize, ruleset: 'classic', specimenMap: specMap });
      const rk90 = evaluateAssayRank(sc90.totalPoints, cc, gridSize, 180, 'classic');
      if (rk90.isCrown) s90Crown++;
    }
    const crownRate = s90Crown / BOARDS;
    const noviceHighRate = s25High / BOARDS;
    const midCathRate = s50CathPlus / BOARDS;
    assert.ok(
      crownRate >= 0.35 && crownRate <= 0.8,
      `${gridSize}x${gridSize} Pure Classic 180s skill=0.90 Crown rate ${(crownRate * 100).toFixed(1)}% in [35%, 80%]`,
    );
    assert.ok(
      noviceHighRate <= 0.05,
      `${gridSize}x${gridSize} Pure Classic 180s skill=0.25 Motherlode/Crown rate ${(noviceHighRate * 100).toFixed(1)}% <= 5%`,
    );
    assert.ok(
      midCathRate >= 0.3,
      `${gridSize}x${gridSize} Pure Classic 180s skill=0.50 Cathedral+ rate ${(midCathRate * 100).toFixed(1)}% >= 30%`,
    );
  }
});


#!/usr/bin/env node
// Derives 100% original role-stratified 4x4 (16 cubes, 1 Qu) and 5x5 (25 cubes, 2 Qu)
// letter-cube sets purely from 4..7L SCOWL-35 intersect ENABLE letter & bigram frequencies.
// Zero commercial dice tables anywhere in this repo.
//
// Method:
//   1. Extract 4..7L SCOWL-35 intersect ENABLE words (minus data/blocklist.txt), folding QU -> Qu.
//   2. Compute stem-weighted letter productivity and symmetric bigram co-occurrence affinity.
//   3. Apportion face counts strictly via Hamilton (largest-remainder) apportionment using
//      GRID_CONFIGS[N].cubeStrata (vowelHeavy, coreHybrid, midConsonant, accent) and quFaces.
//   4. Assign faces deterministically via Poisson-Binomial variance minimization + bigram
//      anti-clustering, placing all rare tokens (Qu, J, X, Z) on accent cubes in round-robin
//      order so Qu and Z (and both Qu faces on 5x5) land on separate cubes.
//
// Usage:
//   HSG_WORKSPACE="C:\HSAR Games" node tools/derive-cubes.mjs

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { rawDir } from './raw-dir.mjs';
import { GRID_CONFIGS } from '../src/js/config.js';

export const VOWELS = Object.freeze(['A', 'E', 'I', 'O', 'U']);
export const RARES = Object.freeze(['Qu', 'Z', 'J', 'X']); // round-robin order separates Qu & Z and both 5x5 Qu faces
export const VOWEL_SET = new Set(VOWELS);
export const RARE_SET = new Set(RARES);

export const DERIVATION_PARAMS = Object.freeze({
  corpusMinLen: 4,
  corpusMaxLen: 7,
  vowelExponent: 1.3,
  consonantExponent: 2.3,
  terminalPositionWeight: 0.65,
  lengthWeights: Object.freeze({ 4: 1.0, 5: 1.2, 6: 1.5, 7: 1.5 }),
  maxCopiesPerCube: 4,
  accentConsonantMaxDup: 1,
  // Target vowel counts calibrated to center of locked vowel gates:
  //   4x4 [5..8] -> center 6.5 -> 39/96 faces (4x6 + [5,5,5,0,0,0], exact P(5..8) = 99.54%)
  //   5x5 [8..12] -> center 10.0 -> 60/150 faces (6x6 + [5,5,5,5,4,0,0,0,0,0], exact P(8..12) = 99.68%)
  targetVowelsByGrid: Object.freeze({ 4: 39, 5: 60 }),
  coreHybridVowelCapsByGrid: Object.freeze({
    4: Object.freeze([5, 5, 5, 0, 0, 0]),
    5: Object.freeze([5, 5, 5, 5, 4, 0, 0, 0, 0, 0]),
  }),
});

export function tokenizeWord(word) {
  const toks = [];
  for (let i = 0; i < word.length; i++) {
    if (word[i] === 'Q' && word[i + 1] === 'U') {
      toks.push('Qu');
      i++;
    } else if (word[i] !== 'Q') {
      toks.push(word[i]);
    }
  }
  return toks;
}

export function analyzeCorpus(corpusWords, params = DERIVATION_PARAMS) {
  const sortedCorpus = [...corpusWords].sort();
  const unigram = new Map();
  const stemFreq = new Map();
  const bigram = new Map();
  let totalTokens = 0;
  let totalBigrams = 0;
  let quDigraphs = 0;

  for (let wi = 0; wi < sortedCorpus.length; wi++) {
    const w = sortedCorpus[wi];
    const toks = tokenizeWord(w);
    const lenW = params.lengthWeights[w.length] || 1.0;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t === 'Qu') quDigraphs++;
      unigram.set(t, (unigram.get(t) || 0) + 1);
      totalTokens++;
      const posW = i === toks.length - 1 ? params.terminalPositionWeight : 1.0;
      stemFreq.set(t, (stemFreq.get(t) || 0) + lenW * posW);
      if (i > 0) {
        const a = toks[i - 1];
        const b = t;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        bigram.set(key, (bigram.get(key) || 0) + 1);
        totalBigrams++;
      }
    }
  }

  const corpusSha256 = crypto.createHash('sha256').update(sortedCorpus.join('\n')).digest('hex');

  function bigramAffinity(a, b) {
    if (a === b) return 0;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const joint = (bigram.get(key) || 0) / Math.max(1, totalBigrams);
    const pa = (unigram.get(a) || 1) / Math.max(1, totalTokens);
    const pb = (unigram.get(b) || 1) / Math.max(1, totalTokens);
    return joint * 120 + Math.max(0, joint / (pa * pb) - 1) * 0.25;
  }

  return {
    wordsCount: sortedCorpus.length,
    totalTokens,
    totalBigrams,
    quDigraphs,
    corpusSha256,
    unigram,
    stemFreq,
    bigram,
    bigramAffinity,
  };
}

// Deterministic Hamilton (largest-remainder) apportionment with minimum floor per token.
export function hamiltonApportion(weightsMap, total, minEach = 1) {
  const keys = [...weightsMap.keys()].sort();
  const counts = new Map();
  let rem = total;
  for (const k of keys) {
    counts.set(k, minEach);
    rem -= minEach;
  }
  if (rem < 0) throw new Error(`hamiltonApportion total ${total} < minEach*keys (${minEach * keys.length})`);
  const sumW = keys.reduce((s, k) => s + weightsMap.get(k), 0);
  const quotas = keys.map((k) => {
    const exact = sumW > 0 ? (weightsMap.get(k) / sumW) * rem : rem / keys.length;
    const fl = Math.floor(exact);
    return { k, fl, frac: exact - fl };
  });
  let used = 0;
  for (const q of quotas) {
    counts.set(q.k, counts.get(q.k) + q.fl);
    used += q.fl;
  }
  quotas.sort((a, b) => b.frac - a.frac || a.k.localeCompare(b.k));
  for (let i = 0; i < rem - used; i++) {
    counts.set(quotas[i].k, counts.get(quotas[i].k) + 1);
  }
  return counts;
}

// Exact Poisson-Binomial DP calculating P(minV <= rolledVowels <= maxV).
export function exactVowelWindowProbability(cubes, minV, maxV) {
  let dist = [1.0];
  for (const cube of cubes) {
    let vFaces = 0;
    for (const f of cube.faces) if (VOWEL_SET.has(f)) vFaces++;
    const p = vFaces / cube.faces.length;
    const q = 1 - p;
    const next = new Array(dist.length + 1).fill(0);
    for (let k = 0; k < dist.length; k++) {
      next[k] += dist[k] * q;
      next[k + 1] += dist[k] * p;
    }
    dist = next;
  }
  let prob = 0;
  for (let k = minV; k <= maxV && k < dist.length; k++) prob += dist[k];
  return prob;
}

function placeVarianceMinimized(countsMap, targetCubes, caps, dupCap, bigramAffinity) {
  const entries = [...countsMap.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [tok, totalCnt] of entries) {
    let rem = totalCnt;
    while (rem > 0) {
      let bestIdx = -1;
      let bestScore = Infinity;
      let bestChunk = 1;
      for (let i = 0; i < targetCubes.length; i++) {
        const cube = targetCubes[i];
        const cap = Array.isArray(caps) ? caps[i] : caps;
        const free = cap - cube.faces.length;
        if (free <= 0) continue;
        const already = cube.faces.filter((f) => f === tok).length;
        const canAdd = Math.min(rem, free, dupCap - already);
        if (canAdd <= 0) continue;
        let bg = 0;
        for (const f of cube.faces) bg += bigramAffinity(tok, f);
        // Minimize intra-cube bigram conflict while rewarding consolidated chunks (Poisson-Binomial variance minimization)
        const nextCopies = already + canAdd;
        const score = bg * canAdd - nextCopies * nextCopies * 1.15 + (cube.faces.length / cap) * 0.25;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
          bestChunk = canAdd;
        }
      }
      if (bestIdx < 0) {
        for (let i = 0; i < targetCubes.length; i++) {
          const cap = Array.isArray(caps) ? caps[i] : caps;
          if (targetCubes[i].faces.length < cap) {
            bestIdx = i;
            bestChunk = 1;
            break;
          }
        }
      }
      if (bestIdx < 0) {
        throw new Error(`No remaining face slots when placing token "${tok}" (rem=${rem})`);
      }
      for (let k = 0; k < bestChunk; k++) targetCubes[bestIdx].faces.push(tok);
      rem -= bestChunk;
    }
  }
}

export function deriveCubeSet(gridSize, stats, params = DERIVATION_PARAMS) {
  const gridCfg = GRID_CONFIGS[gridSize];
  if (!gridCfg) throw new Error(`Unsupported gridSize: ${gridSize}`);

  const strata = gridCfg.cubeStrata;
  const totalCubes = gridCfg.cubes;
  const facesPerCube = 6;
  const totalFaces = totalCubes * facesPerCube;
  const quFaces = gridCfg.quFaces;
  const targetVowels = params.targetVowelsByGrid[gridSize];
  const chVowelCaps = params.coreHybridVowelCapsByGrid[gridSize];

  // 1. Apportion vowel faces strictly from corpus stem frequencies
  const vWeights = new Map(VOWELS.map((v) => [v, Math.pow(stats.stemFreq.get(v) || 1, params.vowelExponent)]));
  const vCounts = hamiltonApportion(vWeights, targetVowels, 1);

  // 2. Allocate rare/Qu faces (locked quFaces + 1 each of J, X, Z)
  const rCounts = new Map([
    ['Qu', quFaces],
    ['Z', 1],
    ['J', 1],
    ['X', 1],
  ]);
  const rareTotal = [...rCounts.values()].reduce((a, b) => a + b, 0);

  // 3. Apportion all remaining ordinary consonant faces from corpus stem frequencies
  const consonantKeys = [...stats.unigram.keys()]
    .filter((k) => !VOWEL_SET.has(k) && !RARE_SET.has(k))
    .sort((a, b) => (stats.stemFreq.get(b) || 0) - (stats.stemFreq.get(a) || 0) || a.localeCompare(b));

  const cWeights = new Map(
    consonantKeys.map((k) => [k, Math.pow(stats.stemFreq.get(k) || 1, params.consonantExponent)]),
  );
  const cCounts = hamiltonApportion(cWeights, totalFaces - targetVowels - rareTotal, 1);

  // 4. Construct role-stratified cubes
  const cubes = [];
  const addRole = (role, n) => {
    for (let i = 0; i < n; i++) cubes.push({ id: cubes.length, role, faces: [] });
  };
  addRole('vowelHeavy', strata.vowelHeavy);
  addRole('coreHybrid', strata.coreHybrid);
  addRole('midConsonant', strata.midConsonant);
  addRole('accent', strata.accent);

  const byRole = (r) => cubes.filter((c) => c.role === r);
  const vhCubes = byRole('vowelHeavy');
  const chCubes = byRole('coreHybrid');
  const mcCubes = byRole('midConsonant');
  const acCubes = byRole('accent');

  // 5. Place vowels on vowelHeavy (6/6) + coreHybrid vowel slots
  placeVarianceMinimized(
    vCounts,
    [...vhCubes, ...chCubes],
    [...Array(strata.vowelHeavy).fill(facesPerCube), ...chVowelCaps],
    params.maxCopiesPerCube,
    stats.bigramAffinity,
  );

  // 6. Place rares on accent cubes round-robin (guarantees maxRare <= accent count and separates Qu/Z & both 5x5 Qu)
  let acIdx = 0;
  for (const rareTok of RARES) {
    const cnt = rCounts.get(rareTok) || 0;
    for (let k = 0; k < cnt; k++) {
      acCubes[acIdx % acCubes.length].faces.push(rareTok);
      acIdx++;
    }
  }

  // 7. Fill remaining accent cube slots with lowest-ranked blend consonants from the corpus bottom up
  const remainingC = new Map(cCounts);
  const accentFill = new Map();
  let acFree = acCubes.reduce((s, c) => s + (facesPerCube - c.faces.length), 0);
  for (let i = consonantKeys.length - 1; i >= 0 && acFree > 0; i--) {
    const k = consonantKeys[i];
    const take = Math.min(remainingC.get(k), acFree);
    if (take > 0) {
      accentFill.set(k, take);
      remainingC.set(k, remainingC.get(k) - take);
      acFree -= take;
    }
  }
  placeVarianceMinimized(accentFill, acCubes, facesPerCube, params.accentConsonantMaxDup, stats.bigramAffinity);

  // 8. Place remaining mid/blend consonants (outside top-6 core consonants) on midConsonant cubes
  const top6 = new Set(consonantKeys.slice(0, 6));
  const midFill = new Map();
  let mcFree = mcCubes.reduce((s, c) => s + (facesPerCube - c.faces.length), 0);
  for (let i = consonantKeys.length - 1; i >= 0 && mcFree > 0; i--) {
    const k = consonantKeys[i];
    if (top6.has(k)) continue;
    const avail = remainingC.get(k);
    if (avail > 0) {
      const take = Math.min(avail, mcFree);
      midFill.set(k, take);
      remainingC.set(k, avail - take);
      mcFree -= take;
    }
  }
  placeVarianceMinimized(midFill, mcCubes, facesPerCube, params.maxCopiesPerCube, stats.bigramAffinity);

  // 9. Fill all remaining coreHybrid + midConsonant slots with top-6 common consonants
  const coreRest = new Map([...remainingC.entries()].filter(([, v]) => v > 0));
  placeVarianceMinimized(coreRest, [...chCubes, ...mcCubes], facesPerCube, params.maxCopiesPerCube, stats.bigramAffinity);

  // Canonical alphabetical face ordering per cube for deterministic, readable output
  for (const cube of cubes) {
    if (cube.faces.length !== facesPerCube) {
      throw new Error(`Cube ${cube.id} (${cube.role}) has ${cube.faces.length} faces, expected ${facesPerCube}`);
    }
    cube.faces.sort((a, b) => a.localeCompare(b));
  }

  // Compute exact face counts and vowel window statistics
  const faceCounts = {};
  for (const cube of cubes) {
    for (const f of cube.faces) {
      faceCounts[f] = (faceCounts[f] || 0) + 1;
    }
  }
  const sortedFaceCounts = Object.fromEntries(
    Object.keys(faceCounts)
      .sort((a, b) => a.localeCompare(b))
      .map((k) => [k, faceCounts[k]]),
  );

  const expectedVowels = +(targetVowels / facesPerCube).toFixed(4);
  const vowelGateComplianceExact = +exactVowelWindowProbability(
    cubes,
    gridCfg.gates.minVowels,
    gridCfg.gates.maxVowels,
  ).toFixed(4);

  return {
    gridSize,
    cubeCount: totalCubes,
    facesPerCube,
    quFaces,
    strata: { ...strata },
    faceCounts: sortedFaceCounts,
    expectedVowels,
    vowelGateComplianceExact,
    cubes,
  };
}

export function deriveAllCubeSets(corpusWords, params = DERIVATION_PARAMS) {
  const stats = analyzeCorpus(corpusWords, params);
  const set4 = deriveCubeSet(4, stats, params);
  const set5 = deriveCubeSet(5, stats, params);
  const sets = { 4: set4, 5: set5 };
  const setsSha256 = crypto.createHash('sha256').update(JSON.stringify(sets)).digest('hex');

  return {
    format: 'hsg-word-grid-cubes-v1',
    provenance:
      '100% original role-stratified sets derived mathematically from 4..7L SCOWL-35 intersect ENABLE ' +
      'stem-weighted letter and bigram frequencies via Hamilton apportionment, Poisson-Binomial variance ' +
      'minimization, and bigram anti-clustering. Zero commercial dice tables.',
    corpus: {
      source: '4..7L SCOWL-35 intersect ENABLE minus data/blocklist.txt',
      words: stats.wordsCount,
      tokens: stats.totalTokens,
      bigrams: stats.totalBigrams,
      quDigraphs: stats.quDigraphs,
      corpusSha256: stats.corpusSha256,
    },
    parameters: {
      vowelExponent: params.vowelExponent,
      consonantExponent: params.consonantExponent,
      terminalPositionWeight: params.terminalPositionWeight,
      lengthWeights: { ...params.lengthWeights },
      maxCopiesPerCube: params.maxCopiesPerCube,
      accentConsonantMaxDup: params.accentConsonantMaxDup,
    },
    sets,
    setsSha256,
  };
}

function loadRawCorpusWords(root) {
  const raw = rawDir(root);
  const enablePath = path.join(raw, 'enable1.txt');
  const scowlDir = path.join(raw, 'scowl');

  if (!fs.existsSync(enablePath) || !fs.existsSync(path.join(scowlDir, 'english-words.35'))) {
    console.error(
      `Missing raw word lists in ${raw}.\n` +
      'Set HSG_WORKSPACE="C:\\HSAR Games" to read workspace reference/word-lists/, or run `node tools/fetch-wordlists.mjs`.',
    );
    process.exit(1);
  }

  const readLines = (filePath, enc = 'utf8') =>
    fs.readFileSync(filePath, enc).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

  const stems = [];
  const exact = new Set();
  for (const line of readLines(path.join(root, 'data/blocklist.txt'))) {
    if (line.startsWith('#')) continue;
    if (line.startsWith('stem:')) stems.push(line.slice(5));
    else exact.add(line);
  }
  const properBlockPath = path.join(root, 'data/proper-names-blocklist.txt');
  if (fs.existsSync(properBlockPath)) {
    for (const line of readLines(properBlockPath)) {
      if (line.startsWith('#')) continue;
      exact.add(line.toLowerCase());
    }
  }

  const scowl35 = new Set();
  for (const tier of [10, 20, 35]) {
    for (const kind of ['english', 'american']) {
      for (const w of readLines(path.join(scowlDir, `${kind}-words.${tier}`), 'latin1')) {
        if (/^[a-z]+$/.test(w)) scowl35.add(w.toUpperCase());
      }
    }
  }

  const re = new RegExp(`^[a-z]{${DERIVATION_PARAMS.corpusMinLen},${DERIVATION_PARAMS.corpusMaxLen}}$`);
  return readLines(enablePath)
    .filter((w) => re.test(w) && !exact.has(w) && !stems.some((s) => w.startsWith(s)))
    .map((w) => w.toUpperCase())
    .filter((w) => scowl35.has(w))
    .sort();
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const corpusWords = loadRawCorpusWords(root);
  const output = deriveAllCubeSets(corpusWords);
  const outPath = path.join(root, 'data/cubes.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');

  console.log({
    corpusWords: output.corpus.words,
    set4Cubes: output.sets[4].cubeCount,
    set4QuFaces: output.sets[4].quFaces,
    set4VowelCompliance: output.sets[4].vowelGateComplianceExact,
    set5Cubes: output.sets[5].cubeCount,
    set5QuFaces: output.sets[5].quFaces,
    set5VowelCompliance: output.sets[5].vowelGateComplianceExact,
    setsSha256: output.setsSha256,
  });
  console.log(`ok derive-cubes -> ${path.relative(root, outPath)}`);
}

#!/usr/bin/env node
// Independent Reference Solver, Scoring & Cancellation Oracle for Quartz Scramble (hsg-word-grid).
// Authoritative spec: WF-3 §5C, work-orders.json W3-S5-03.
//
// Deliberately uses a completely independent naive JS Trie + 2D recursive DFS and independent
// scoring/cancellation formulas (zero shared traversal or scoring code with src/js/board.js,
// src/js/dict.js DAWG, src/js/scoring.js, or src/js/rivals.js) to catch any subtle bug.
//
// Usage:
//   node tools/ref-solver.mjs [--seeds 120] [--grid both|4|5]

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { loadDict } from '../src/js/dict.js';
import { generateBoard, solveBoard } from '../src/js/board.js';
import { computeCCommon } from '../src/js/scoring.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIER_BY_CODE = [0, 10, 20, 35, 40, 50];
const DIRS_8 = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

// Independent front-coded stream decoder (does NOT call src/js/dict.js).
export function decodePackedDictIndependent(b64Text) {
  const raw = zlib.inflateRawSync(Buffer.from(b64Text.trim(), 'base64'));
  const sep = raw.indexOf(0);
  if (sep < 0) throw new Error('ref-solver: missing 0x00 separator in dict.b64.txt');

  const words = [];
  let prev = '';
  let pos = 0;
  while (pos < sep) {
    const shared = raw[pos++] - 32;
    let suffix = '';
    while (pos < sep && raw[pos] >= 65) {
      suffix += String.fromCharCode(raw[pos++]);
    }
    prev = prev.slice(0, shared) + suffix;
    words.push(prev);
  }
  const tierCodes = new Uint8Array(raw.buffer, raw.byteOffset + sep + 1, raw.length - (sep + 1));
  if (tierCodes.length !== words.length) {
    throw new Error(`ref-solver: word count ${words.length} != tier count ${tierCodes.length}`);
  }
  return { words, tierCodes };
}

// Clean naive pointer-based Trie independent of Uint32 DAWG layout.
export function buildNaiveTrie(words, tierCodes = null) {
  const rootNode = Object.create(null);
  for (let i = 0; i < words.length; i++) {
    const w = String(words[i]).trim().toUpperCase();
    if (!w) continue;
    let cur = rootNode;
    for (let k = 0; k < w.length; k++) {
      const ch = w[k];
      if (!cur[ch]) cur[ch] = Object.create(null);
      cur = cur[ch];
    }
    const code = tierCodes ? tierCodes[i] : 3;
    cur.$eow = true;
    cur.$code = code;
    cur.$tier = TIER_BY_CODE[code] || 0;
  }
  return rootNode;
}

export function loadNaiveTrieFromB64(b64Path = path.join(root, 'data/dict.b64.txt')) {
  const b64 = fs.readFileSync(b64Path, 'utf8');
  const { words, tierCodes } = decodePackedDictIndependent(b64);
  return {
    trie: buildNaiveTrie(words, tierCodes),
    wordCount: words.length,
  };
}

// Clean naive 2D recursive DFS solver completely independent of src/js/board.js.
export function refSolveBoard(faces, trie, opts = {}) {
  const N = opts.gridSize || (faces.length === 25 ? 5 : 4);
  const minLen = opts.minLen ?? (N === 5 ? 4 : 3);
  const veinSet = new Set(Array.isArray(opts.veinIndices) ? opts.veinIndices : []);

  const grid = Array.from({ length: N }, (_, r) =>
    Array.from({ length: N }, (_, c) => {
      const f = String(faces[r * N + c]).trim();
      return f === 'Qu' || f === 'QU' || f === 'qu' || f === 'qU' ? 'QU' : f.toUpperCase();
    }),
  );

  const visited = Array.from({ length: N }, () => Array(N).fill(false));
  const found = new Map();

  function dfs(r, c, node, word, veinHits) {
    const token = grid[r][c];
    let nextNode = node;
    for (let i = 0; i < token.length; i++) {
      nextNode = nextNode[token[i]];
      if (!nextNode) return;
    }

    const idx = r * N + c;
    const nextWord = word + token;
    const nextVeinHits = veinHits + (veinSet.has(idx) ? 1 : 0);

    if (nextNode.$eow && nextWord.length >= minLen) {
      const prev = found.get(nextWord);
      if (!prev) {
        found.set(nextWord, {
          word: nextWord,
          length: nextWord.length,
          scowlCode: nextNode.$code,
          scowlTier: nextNode.$tier,
          isCommon: nextNode.$code >= 1 && nextNode.$code <= 3,
          maxVeinHits: nextVeinHits,
        });
      } else if (nextVeinHits > prev.maxVeinHits) {
        prev.maxVeinHits = nextVeinHits;
      }
    }

    visited[r][c] = true;
    for (let d = 0; d < DIRS_8.length; d++) {
      const nr = r + DIRS_8[d][0];
      const nc = c + DIRS_8[d][1];
      if (nr >= 0 && nr < N && nc >= 0 && nc < N && !visited[nr][nc]) {
        dfs(nr, nc, nextNode, nextWord, nextVeinHits);
      }
    }
    visited[r][c] = false;
  }

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      dfs(r, c, trie, '', 0);
    }
  }

  return found;
}

// Independent scoring oracle mirroring WF-1 §3 & ERR-05.
export function refScoreWord({ word, gridSize = 4, veinHits = 0, ruleset = 'quartz', specimenCardId = null, awardedCards = null }) {
  const w = String(word || '').trim().toUpperCase();
  const len = w.length;
  let base = 0;
  if (gridSize === 4) {
    if (len === 3) base = 1;
    else if (len === 4) base = 2;
    else if (len === 5) base = 4;
    else if (len === 6) base = 7;
    else if (len === 7) base = 11;
    else if (len === 8) base = 16;
    else if (len > 8) base = 16 + (len - 8) * 5;
  } else if (gridSize === 5) {
    if (len === 4) base = 2;
    else if (len === 5) base = 4;
    else if (len === 6) base = 7;
    else if (len === 7) base = 11;
    else if (len === 8) base = 16;
    else if (len === 9) base = 22;
    else if (len > 9) base = 22 + (len - 9) * 6;
  }
  if (base === 0) return 0;

  let mult = 1;
  if (ruleset !== 'classic') {
    if (veinHits >= 2) mult = 3;
    else if (veinHits === 1) mult = 2;
  }
  const specBonus = specimenCardId && !(awardedCards && awardedCards.has(specimenCardId)) ? 5 : 0;
  return base * mult + specBonus;
}

export function refComputeCCommon(refSolvedMap, gridSize = 4, ruleset = 'quartz') {
  let sum = 0;
  for (const entry of refSolvedMap.values()) {
    if (!entry.isCommon) continue;
    sum += refScoreWord({
      word: entry.word,
      gridSize,
      veinHits: entry.maxVeinHits,
      ruleset,
      specimenCardId: null,
    });
  }
  return sum;
}

export function refSettleCancellation(playerList, rivalList) {
  const pMap = new Map();
  for (const item of playerList) {
    const w = String(item.word).trim().toUpperCase();
    if (!pMap.has(w)) pMap.set(w, item);
  }
  const rMap = new Map();
  for (const item of rivalList) {
    const w = String(item.word).trim().toUpperCase();
    if (!rMap.has(w)) rMap.set(w, item);
  }

  let playerGross = 0;
  let playerNet = 0;
  let rivalGross = 0;
  let rivalNet = 0;
  const contested = [];
  const unlockedSpecimens = new Set();

  for (const [w, p] of pMap) {
    playerGross += p.points;
    if (p.specimenCardId) unlockedSpecimens.add(p.specimenCardId);
    if (rMap.has(w)) contested.push(w);
    else playerNet += p.points;
  }
  for (const [w, r] of rMap) {
    rivalGross += r.points;
    if (!pMap.has(w)) rivalNet += r.points;
  }

  const outcome = playerNet > rivalNet ? 'win' : playerNet < rivalNet ? 'loss' : 'tie';
  return {
    playerGross,
    playerNet,
    rivalGross,
    rivalNet,
    contestedCount: contested.length,
    contestedWords: contested,
    unlockedSpecimens: Array.from(unlockedSpecimens),
    outcome,
  };
}

export async function runParityAudit(opts = {}) {
  const seedsPerGrid = Math.max(1, Number(opts.seedsPerGrid) || 120);
  const grids = opts.grid === 4 ? [4] : opts.grid === 5 ? [5] : [4, 5];
  const b64Path = opts.b64Path || path.join(root, 'data/dict.b64.txt');
  const cubesPath = opts.cubesPath || path.join(root, 'data/cubes.json');

  const b64Text = fs.readFileSync(b64Path, 'utf8');
  const cubes = JSON.parse(fs.readFileSync(cubesPath, 'utf8'));
  const dict = opts.dict || (await loadDict(b64Text.trim()));
  const trie = opts.trie || loadNaiveTrieFromB64(b64Path).trie;

  const mismatches = [];
  let boardsChecked = 0;
  let totalWordsVerified = 0;
  let totalSolveMs = 0;
  let maxSolveMs = 0;
  const perGridStats = {};

  for (const gridSize of grids) {
    let gSolveMs = 0;
    let gWords = 0;

    for (let i = 0; i < seedsPerGrid; i++) {
      const seed = `ref-parity-${gridSize}x${gridSize}-${i + 1}`;
      const board = generateBoard(dict, cubes, { gridSize, seed, ruleset: 'quartz' });
      const engineSolved = solveBoard(board.faces, dict, {
        gridSize,
        veinIndices: board.veinIndices,
        ruleset: 'quartz',
      });
      const refSolved = refSolveBoard(board.faces, trie, {
        gridSize,
        veinIndices: board.veinIndices,
      });

      boardsChecked++;
      totalSolveMs += engineSolved.solveMs;
      gSolveMs += engineSolved.solveMs;
      if (engineSolved.solveMs > maxSolveMs) maxSolveMs = engineSolved.solveMs;
      totalWordsVerified += refSolved.size;
      gWords += refSolved.size;

      // 1. Word set & tier & maxVeinHits parity
      if (engineSolved.words.size !== refSolved.size) {
        const missing = [...refSolved.keys()].filter((w) => !engineSolved.words.has(w));
        const extra = [...engineSolved.words.keys()].filter((w) => !refSolved.has(w));
        mismatches.push({ seed, gridSize, type: 'word_set', missing: missing.slice(0, 5), extra: extra.slice(0, 5) });
        continue;
      }

      for (const [w, refEntry] of refSolved) {
        const engEntry = engineSolved.words.get(w);
        if (!engEntry) {
          mismatches.push({ seed, gridSize, type: 'missing_word', word: w });
          break;
        }
        if (engEntry.scowlTier !== refEntry.scowlTier || engEntry.scowlCode !== refEntry.scowlCode) {
          mismatches.push({ seed, gridSize, type: 'scowl_tier', word: w, engine: engEntry.scowlTier, ref: refEntry.scowlTier });
          break;
        }
        if (engEntry.maxVeinHits !== refEntry.maxVeinHits) {
          mismatches.push({ seed, gridSize, type: 'vein_hits', word: w, engine: engEntry.maxVeinHits, ref: refEntry.maxVeinHits });
          break;
        }
      }

      // 2. C_common parity across both Quartz and Pure Classic rulesets
      const engQ = computeCCommon(engineSolved, { gridSize, ruleset: 'quartz' }).cCommon;
      const refQ = refComputeCCommon(refSolved, gridSize, 'quartz');
      const engC = computeCCommon(engineSolved, { gridSize, ruleset: 'classic' }).cCommon;
      const refC = refComputeCCommon(refSolved, gridSize, 'classic');
      if (engQ !== refQ || engC !== refC) {
        mismatches.push({ seed, gridSize, type: 'c_common', engQ, refQ, engC, refC });
      }
    }

    perGridStats[gridSize] = {
      boards: seedsPerGrid,
      avgWords: +(gWords / seedsPerGrid).toFixed(1),
      avgSolveMs: +(gSolveMs / seedsPerGrid).toFixed(3),
    };
  }

  return {
    boardsChecked,
    totalWordsVerified,
    avgSolveMs: +(totalSolveMs / Math.max(1, boardsChecked)).toFixed(3),
    maxSolveMs: +maxSolveMs.toFixed(3),
    perGridStats,
    mismatches,
    passed: mismatches.length === 0,
  };
}

// CLI entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  let seedsPerGrid = 120;
  let grid = 'both';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--seeds' && args[i + 1]) seedsPerGrid = Number(args[++i]) || 120;
    else if (args[i] === '--grid' && args[i + 1]) {
      const v = args[++i];
      grid = v === '4' ? 4 : v === '5' ? 5 : 'both';
    }
  }

  const result = await runParityAudit({ seedsPerGrid, grid });
  if (!result.passed) {
    console.error(`FAIL ref-solver: ${result.mismatches.length} mismatch(es) across ${result.boardsChecked} boards`);
    console.error(JSON.stringify(result.mismatches.slice(0, 5), null, 2));
    process.exit(1);
  }
  if (result.avgSolveMs >= 2.0) {
    console.error(`FAIL ref-solver: avg solveBoard time ${result.avgSolveMs}ms >= 2.0ms budget`);
    process.exit(1);
  }
  const summaryParts = Object.entries(result.perGridStats).map(
    ([g, st]) => `${g}x${g}: ${st.boards} boards (avg ${st.avgWords} words, ${st.avgSolveMs}ms)`,
  );
  console.log(
    `ok ref-solver (${result.boardsChecked} boards, ${result.totalWordsVerified} word checks, 100% parity, avg ${result.avgSolveMs}ms, max ${result.maxSolveMs}ms | ${summaryParts.join('; ')})`,
  );
}

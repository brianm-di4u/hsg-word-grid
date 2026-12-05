#!/usr/bin/env node
// Builds Quartz Scramble's 3..25L 3-bit SCOWL DAWG dictionary:
//   ENABLE (3..25 letters) minus data/blocklist.txt, tagged with 3-bit SCOWL tiers
//   (0=raw ENABLE, 1=SCOWL-10, 2=SCOWL-20, 3=SCOWL-35, 4=SCOWL-40, 5=SCOWL-50).
// Writes front-coded raw-deflated base64 to data/dict.b64.txt (<= 385 KB) and metadata
// to data/dict-meta.json, verifying 100% round-trip word & SCOWL tier parity via loadDict().
//
// Usage:
//   HSG_WORKSPACE="C:\HSAR Games" node tools/build-dict.mjs [--show-blocked]
//   (or run tools/fetch-wordlists.mjs to populate repo-local data/raw/ when HSG_WORKSPACE is unset)

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { rawDir } from './raw-dir.mjs';
import { ASSET_BUDGETS } from '../src/js/config.js';
import {
  EOW,
  SCOWL_CODE_TO_TIER,
  SCOWL_TIER_TO_CODE,
  MIN_WORD_LEN,
  MAX_WORD_LEN,
  encodeWordList,
  loadDict,
  walk,
  scowlCodeOf,
  wordsWithTiers,
} from '../src/js/dict.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = rawDir(root);
const BUDGET_BYTES = ASSET_BUDGETS.maxDawgBase64Bytes; // 385 * 1024
const BUDGET_KB = +(BUDGET_BYTES / 1024).toFixed(1);

const enablePath = path.join(raw, 'enable1.txt');
const scowlDir = path.join(raw, 'scowl');

if (!fs.existsSync(enablePath) || !fs.existsSync(path.join(scowlDir, 'english-words.50'))) {
  console.error(
    `Missing raw word lists in ${raw}.\n` +
    'Set HSG_WORKSPACE="C:\\HSAR Games" to read workspace reference/word-lists/, or run `node tools/fetch-wordlists.mjs`.'
  );
  process.exit(1);
}

const readLines = (filePath, enc = 'utf8') =>
  fs.readFileSync(filePath, enc).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

const wordRe = new RegExp(`^[a-z]{${MIN_WORD_LEN},${MAX_WORD_LEN}}$`);
const enableAll = readLines(enablePath);
const enable = enableAll.filter((w) => wordRe.test(w));

// Load data/blocklist.txt (stem:<prefix> and exact matches) + optional data/proper-names-blocklist.txt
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

const blocked = enable.filter((w) => exact.has(w) || stems.some((s) => w.startsWith(s)));
const blockedSet = new Set(blocked);
if (process.argv.includes('--show-blocked')) {
  console.log(blocked.join(' '));
}

const list = enable
  .filter((w) => !blockedSet.has(w))
  .map((w) => w.toUpperCase())
  .sort();

// Deduplicate defensively (ENABLE is unique, but assert strict monotonicity)
for (let i = 1; i < list.length; i++) {
  if (list[i] <= list[i - 1]) {
    throw new Error(`Duplicate or unsorted word in ENABLE after filter: ${list[i]}`);
  }
}

// Load SCOWL tiers in ascending order so each word receives its lowest (most common) tier code 1..5
const scowlMap = new Map();
for (const tier of [10, 20, 35, 40, 50]) {
  const code = SCOWL_TIER_TO_CODE[tier];
  for (const kind of ['english', 'american']) {
    const file = path.join(scowlDir, `${kind}-words.${tier}`);
    for (const w of readLines(file, 'latin1')) {
      if (/^[a-z]+$/.test(w)) {
        const u = w.toUpperCase();
        if (!scowlMap.has(u)) scowlMap.set(u, code);
      }
    }
  }
}

const tiers = new Uint8Array(list.length);
const tierCounts = { rawEnable: 0, scowl10: 0, scowl20: 0, scowl35: 0, scowl40: 0, scowl50: 0 };
const tierKeys = ['rawEnable', 'scowl10', 'scowl20', 'scowl35', 'scowl40', 'scowl50'];
let len16to25 = 0;

for (let i = 0; i < list.length; i++) {
  const w = list[i];
  const code = scowlMap.get(w) || 0;
  tiers[i] = code;
  tierCounts[tierKeys[code]]++;
  if (w.length >= 16 && w.length <= 25) len16to25++;
}

// Front-code + deflate-raw (level 9) + base64
const encoded = encodeWordList(list, tiers);
const deflated = zlib.deflateRawSync(Buffer.from(encoded), { level: 9 });
const b64 = deflated.toString('base64');
const packedBytes = Buffer.byteLength(b64, 'utf8');
const packedKB = +(packedBytes / 1024).toFixed(2);
const gzipOfB64KB = +(zlib.gzipSync(Buffer.from(b64, 'utf8'), { level: 9 }).length / 1024).toFixed(2);

// 100% round-trip verification through the exact browser loader (DecompressionStream) AND Node zlib fallback
const t0 = performance.now();
const d = await loadDict(b64);
const loadMs = +(performance.now() - t0).toFixed(1);

const dZlib = await loadDict(b64, { forceNodeZlib: true });
if (d.edges.length !== dZlib.edges.length || d.root !== dZlib.root) {
  throw new Error('DecompressionStream and Node zlib fallback produced different DAWG structures');
}
for (let k = 0; k < d.edges.length; k++) {
  if (d.edges[k] !== dZlib.edges[k]) {
    throw new Error(`DAWG edge mismatch at ${k} between DecompressionStream and Node zlib`);
  }
}

let idx = 0;
for (const entry of wordsWithTiers(d)) {
  if (entry.word !== list[idx]) {
    throw new Error(`DAWG word mismatch at ${idx}: got ${entry.word}, expected ${list[idx]}`);
  }
  if (entry.code !== tiers[idx] || entry.tier !== SCOWL_CODE_TO_TIER[tiers[idx]]) {
    throw new Error(`DAWG tier mismatch for ${entry.word}: got ${entry.code}/${entry.tier}, expected ${tiers[idx]}`);
  }
  const edge = walk(d, entry.word);
  if (edge < 0 || (d.edges[edge] & EOW) === 0 || scowlCodeOf(d.edges[edge]) !== tiers[idx]) {
    throw new Error(`walk() verification failed for ${entry.word}`);
  }
  idx++;
}
if (idx !== list.length) {
  throw new Error(`DAWG enumerated ${idx} words, expected ${list.length}`);
}
if (d.count !== list.length) {
  throw new Error(`d.count=${d.count}, expected ${list.length}`);
}

const meta = {
  format: 'front-coded-split-scowl3-deflate-raw-b64-v1',
  minWordLength: MIN_WORD_LEN,
  maxWordLength: MAX_WORD_LEN,
  words: list.length,
  blocked: blocked.length,
  len16to25,
  tierCounts,
  scowl35Cumulative: tierCounts.scowl10 + tierCounts.scowl20 + tierCounts.scowl35,
  scowl50Cumulative: tierCounts.scowl10 + tierCounts.scowl20 + tierCounts.scowl35 + tierCounts.scowl40 + tierCounts.scowl50,
  dawgEdges: d.edges.length,
  dawgBytes: d.edges.byteLength,
  packedBytes,
  packedKB,
  gzipOfB64KB,
  budgetKB: BUDGET_KB,
  nodeLoadMs: loadMs,
  listSha256: crypto.createHash('sha256').update(list.join('\n')).digest('hex'),
  tiersSha256: crypto.createHash('sha256').update(Buffer.from(tiers)).digest('hex'),
};

fs.writeFileSync(path.join(root, 'data/dict.b64.txt'), b64, 'utf8');
fs.writeFileSync(path.join(root, 'data/dict-meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
console.log(meta);

if (packedBytes > BUDGET_BYTES) {
  console.error(`FAIL: packed dictionary ${packedKB} KB (${packedBytes} B) exceeds ${BUDGET_KB} KB (${BUDGET_BYTES} B) budget`);
  process.exit(1);
}
console.log(`ok build-dict (${list.length} words, ${packedKB} KB / ${BUDGET_KB} KB budget, ${d.edges.length} DAWG edges, ${loadMs} ms load)`);

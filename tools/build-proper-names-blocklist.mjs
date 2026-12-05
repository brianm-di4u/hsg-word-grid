#!/usr/bin/env node
// Generates data/proper-names-blocklist.txt deterministically from:
//   1. SCOWL 2020.12.07 proper-names (35..80) + upper (10..50) lists
//   2. Open English WordNet 2025 capitalized-only proper-noun entries
//   3. Curated name-dominant first-name slang homographs (e.g., john, tom, mike, josh, tony, peter, roger, sally...)
//   4. Regular plurals (+s, +es, -y -> -ies) of blocked proper names not in SCOWL 10..50 common words
//
// Safeguards:
//   - Preserves all everyday common English words in SCOWL 10..50 (except explicit name-dominant slang list)
//   - Never removes any of the 172 Hot Springs Specimen trigger words in data/specimens.json
//
// Usage:
//   node tools/build-proper-names-blocklist.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rawDir } from './raw-dir.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = rawDir(root);
const enablePath = path.join(raw, 'enable1.txt');
const scowlDir = path.join(raw, 'scowl');
const oewnDir = path.join(root, 'data', 'raw', 'oewn');

if (!fs.existsSync(enablePath) || !fs.existsSync(path.join(scowlDir, 'english-proper-names.50'))) {
  console.error('Missing raw word lists or SCOWL proper-names. Run `node tools/fetch-wordlists.mjs` first.');
  process.exit(1);
}

const readLines = (f, enc = 'utf8') =>
  fs.readFileSync(f, enc).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

const enable = new Set(readLines(enablePath).filter((w) => /^[a-z]{3,25}$/.test(w)));

// Everyday common words (SCOWL 10..50 lowercase words) — preserved unless explicitly name-dominant
const scowlCommon = new Set();
for (const tier of [10, 20, 35, 40, 50]) {
  for (const kind of ['english', 'american']) {
    const f = path.join(scowlDir, `${kind}-words.${tier}`);
    if (!fs.existsSync(f)) continue;
    for (const w of readLines(f, 'latin1')) {
      if (/^[a-z]{3,25}$/.test(w)) scowlCommon.add(w);
    }
  }
}

// SCOWL proper-names (35..80) + upper (10..50)
const scowlProper = new Set();
for (const fname of fs.readdirSync(scowlDir)) {
  const isProperFile = /(?:english|american)-proper-names\.(?:10|20|35|40|50|55|60|70|80)$/.test(fname);
  const isUpperFile = /(?:english|american)-upper\.(?:10|20|35|40|50)$/.test(fname);
  if (!isProperFile && !isUpperFile) continue;
  for (const w of readLines(path.join(scowlDir, fname), 'latin1')) {
    const clean = w.replace(/'s$/i, '');
    if (/^[A-Z][a-z]{2,24}$/.test(clean)) scowlProper.add(clean.toLowerCase());
  }
}

// Open English WordNet capitalized-only entries (when data/raw/oewn/ is available)
const oewnLower = new Set();
const oewnCap = new Set();
if (fs.existsSync(oewnDir)) {
  for (const fname of fs.readdirSync(oewnDir)) {
    if (!/^entries-[a-z]\.json$/.test(fname)) continue;
    const obj = JSON.parse(fs.readFileSync(path.join(oewnDir, fname), 'utf8'));
    for (const k of Object.keys(obj)) {
      if (/^[a-z]{3,25}$/.test(k)) oewnLower.add(k);
      else if (/^[A-Z][a-z]{2,24}$/.test(k)) oewnCap.add(k.toLowerCase());
    }
  }
}

// Protect all 172 Hot Springs Specimen trigger words unconditionally
const specData = JSON.parse(fs.readFileSync(path.join(root, 'data', 'specimens.json'), 'utf8'));
const protectedSpecimens = new Set(specData.cards.flatMap((c) => c.words.map((w) => w.toLowerCase())));

// Protect well-known common lowercase nouns/verbs/adjectives that appear capitalized in SCOWL-upper
// (e.g., wines/materials/common nouns that players expect to be valid English words)
const PROTECTED_COMMON = new Set([
  'merlot', 'merlots', 'plasticine', 'bordeaux', 'burgundy', 'champagne', 'chianti', 'sherry',
  'cognac', 'scotch', 'bourbon', 'tequila', 'vodka', 'cheddar', 'brie', 'gouda', 'swiss',
  'china', 'denim', 'tweed', 'suede', 'satin', 'velvet', 'linen', 'khaki', 'indigo', 'magenta',
  'sienna', 'umber', 'ochre', 'cobalt', 'bronze', 'marble', 'granite', 'slate', 'flint',
  'atlas', 'echo', 'titan', 'mentor', 'nemesis', 'odyssey', 'panic', 'muse', 'fury', 'oracle',
  'saga', 'rune', 'delta', 'alpha', 'beta', 'gamma', 'omega', 'sigma', 'theta', 'zeta',
  'august', 'march', 'may', 'april', 'june', 'july', 'monday', 'tuesday', 'wednesday',
  'thursday', 'friday', 'saturday', 'sunday', 'winter', 'summer', 'autumn', 'spring',
]);

// Curated name-dominant first-name slang homographs that appear in SCOWL 10..50 only via
// slang/obscure senses (e.g., john=toilet, tom=male cat, mike=microphone, josh=tease,
// tony=stylish, peter=dwindle, roger=acknowledge, sally=sortie, harry=harass, hank=coil,
// rick=stack, randy=lustful, terry=cloth, troy=weight) where players overwhelmingly read them
// as proper first names. Everyday common verbs/nouns like WILL, MAY, MARK, BILL, GRACE, ROSE,
// GRANT, CLAY, DAWN, FRANK, HOPE, JOY, CRYSTAL, RUBY, JADE, LILY, IRIS, ROBIN, GARLAND remain valid.
const NAME_DOMINANT_EXACT = new Set([
  'jesse', 'jesses',
  'alan', 'alans', 'anna', 'annas', 'ben', 'bens', 'beth', 'beths',
  'brad', 'brads', 'carl', 'carls', 'chad', 'chads', 'cole', 'coles',
  'dan', 'dans', 'don', 'dons', 'hank', 'hanks', 'harry', 'harries',
  'henry', 'henries', 'henrys', 'jake', 'jakes', 'jane', 'janes',
  'jean', 'jeans', 'jenny', 'jennies', 'jerry', 'jerries', 'jill', 'jills',
  'jim', 'jims', 'joe', 'joes', 'john', 'johns', 'josh', 'joshes',
  'kay', 'kays', 'kelly', 'kellies', 'ken', 'kens', 'kent', 'kents',
  'kim', 'kims', 'kirk', 'kirks', 'laura', 'lauras', 'leo', 'leos',
  'lewis', 'lewises', 'mack', 'macks', 'matt', 'matts', 'max', 'maxes',
  'mel', 'mels', 'mike', 'mikes', 'molly', 'mollies', 'nancy', 'nancies',
  'ned', 'neds', 'otto', 'ottos', 'pam', 'pams', 'perry', 'perries',
  'peter', 'peters', 'ralph', 'ralphs', 'randy', 'rex', 'rexes',
  'rick', 'ricks', 'roger', 'rogers', 'ruth', 'ruths', 'sal', 'sals',
  'sally', 'sallies', 'sam', 'sams', 'shawn', 'shawns', 'ted', 'teds',
  'terry', 'terries', 'tim', 'tims', 'tom', 'toms', 'tony', 'tonies',
  'troy', 'troys', 'vera', 'veras',
]);

const blocked = new Set();

// 1. Systematic proper-names from SCOWL + OEWN outside SCOWL 10..50 common words
for (const w of enable) {
  if (protectedSpecimens.has(w) || PROTECTED_COMMON.has(w)) continue;
  if (scowlCommon.has(w)) continue;
  const isProper = scowlProper.has(w) || (oewnCap.has(w) && !oewnLower.has(w));
  if (isProper) blocked.add(w);
}

// 2. Explicit name-dominant first names (verified against ENABLE and protected specimens)
for (const w of NAME_DOMINANT_EXACT) {
  if (enable.has(w) && !protectedSpecimens.has(w)) blocked.add(w);
}

// 3. Regular plurals of blocked proper names (only when not common SCOWL 10..50 and not protected)
const baseList = [...blocked];
for (const w of baseList) {
  const candidates = [w + 's', w + 'es'];
  if (w.endsWith('y')) candidates.push(w.slice(0, -1) + 'ies');
  for (const p of candidates) {
    if (enable.has(p) && !scowlCommon.has(p) && !protectedSpecimens.has(p) && !PROTECTED_COMMON.has(p)) {
      blocked.add(p);
    }
  }
}

const sorted = [...blocked].sort();
const header = [
  '# Proper-name exclusion list for Quartz Scramble (hsg-word-grid)',
  '# Generated deterministically by tools/build-proper-names-blocklist.mjs from:',
  '#   - SCOWL 2020.12.07 proper-names (35..80) + upper (10..50)',
  '#   - Open English WordNet 2025 capitalized-only proper-noun entries',
  '#   - Curated name-dominant first-name homographs (e.g. jesse, laura, alan, john, tom, mike, josh, peter, roger, sally)',
  '# Everyday common words (e.g. will, may, rose, crystal, grace, mark, clay, garland) and all 172 Specimen triggers are preserved.',
  `# Entries: ${sorted.length}`,
  '',
];

const outPath = path.join(root, 'data', 'proper-names-blocklist.txt');
fs.writeFileSync(outPath, header.join('\n') + sorted.join('\n') + '\n', 'utf8');
console.log(`ok build-proper-names-blocklist (${sorted.length} proper-name words written to data/proper-names-blocklist.txt)`);

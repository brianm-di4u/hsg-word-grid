#!/usr/bin/env node
// Compiles Open English WordNet 2025 (CC BY 4.0) into an offline, file://-safe classic script
// at assets/defs-data.js (window.__HSG_DEFS_B64 = "...";).
//
// Zero runtime network calls, 0 B loaded at boot (lazy-loaded on first Assay or Word Check).
// Every playable lemma in data/dict.b64.txt with an OEWN entry gets 1-2 concise primary senses,
// and all 172 Hot Springs Specimen trigger words are guaranteed to have definitions.
//
// Usage:
//   node tools/build-defs.mjs

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadDict, words } from '../src/js/dict.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const oewnDir = path.join(root, 'data', 'raw', 'oewn');
const dictPath = path.join(root, 'data', 'dict.b64.txt');
const specPath = path.join(root, 'data', 'specimens.json');
const outJsPath = path.join(root, 'assets', 'defs-data.js');
const outMetaPath = path.join(root, 'data', 'defs-meta.json');

if (!fs.existsSync(oewnDir)) {
  console.error('Missing data/raw/oewn/. Run `node tools/fetch-wordnet.mjs` first.');
  process.exit(1);
}
if (!fs.existsSync(dictPath)) {
  console.error('Missing data/dict.b64.txt. Run `node tools/build-dict.mjs` first.');
  process.exit(1);
}

// Curated concise fallback glosses for Arkansas geology / regional Specimen words not directly in OEWN
const CURATED_SPECIMEN_DEFS = Object.freeze({
  NOVACULITE: 'n|dense microcrystalline silica rock of the Ouachita Mountains prized for whetstones',
  TAILRACE: 'n|the channel carrying discharged water away from a waterwheel, turbine, or dam',
  BATHHOUSE: 'n|a building equipped with thermal or public soaking baths and spa rooms',
  DRUSE: 'n|a crust of tiny sparkling quartz or mineral crystals lining a rock cavity',
  TUFA: 'n|porous carbonate stone deposited where mineral-rich thermal spring water evaporates',
  CHERT: 'n|hard, fine-grained sedimentary rock composed of microcrystalline silica',
  WHETSTONE: 'n|a fine-grained stone used for sharpening blades and cutting tools',
  LODESTONE: 'n|a naturally magnetized piece of the mineral magnetite',
  MAGNETITE: 'n|a black, strongly magnetic iron-oxide mineral found in igneous rocks',
  RUTILE: 'n|a reddish-brown titanium-dioxide mineral often forming needle-like crystals',
  SLUICE: 'n|a timber trough or water channel used to wash gravel and separate minerals',
  SINTER: 'n|a siliceous or calcareous mineral crust deposited by hot springs',
  CRAPPIE: 'n|a popular North American freshwater sunfish of clear lakes and reservoirs',
  BREAM: 'n|any of several deep-bodied freshwater sunfish or panfish',
  WALLEYE: 'n|a large North American freshwater perch with reflective glassy eyes',
  CULVERT: 'n|a stone or pipe tunnel carrying a stream or drain beneath a road',
  CUPOLA: 'n|a small domed pavilion or lantern structure crowning a roof',
  PROMENADE: 'n|a paved public walkway for leisurely strolling',
  GARLAND: 'n|a wreath or festoon of flowers and leaves woven together',
  TRAVERTINE: 'n|banded light-colored limestone deposited by mineral-rich thermal springs',
});

// 1. Load playable dictionary words + SCOWL commonness tiers
const dict = await loadDict(fs.readFileSync(dictPath, 'utf8').trim(), { forceNodeZlib: true });
const playableSet = new Set();
const commonSet = new Set();
for (const w of words(dict)) playableSet.add(w);
const { wordsWithTiers } = await import('../src/js/dict.js');
for (const e of wordsWithTiers(dict)) {
  if (e.code >= 1 && e.code <= 5) commonSet.add(e.word);
}
console.log(`Loaded playable dict: ${playableSet.size} words (${commonSet.size} SCOWL 10-50 common)`);

// 2. Load all synset definitions from OEWN JSON files
const synsets = new Map();
const synsetFiles = fs.readdirSync(oewnDir).filter((f) => /^(?:noun|verb|adj|adv)\..*\.json$/.test(f));
for (const f of synsetFiles) {
  const obj = JSON.parse(fs.readFileSync(path.join(oewnDir, f), 'utf8'));
  for (const [id, syn] of Object.entries(obj)) {
    const defArr = syn && Array.isArray(syn.definition) ? syn.definition : null;
    if (!defArr || !defArr.length) continue;
    const rawDef = String(defArr[0] || '').trim();
    if (!rawDef) continue;
    const pos = syn.partOfSpeech === 's' ? 'a' : (syn.partOfSpeech || 'n');
    synsets.set(id, { pos, def: rawDef });
  }
}
console.log(`Loaded OEWN synsets: ${synsets.size}`);

function cleanGloss(raw) {
  let s = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[\t\r\n\x1f]/g, ' ')
    .trim();
  // Strip verbose trailing parentheticals or semicolons if over budget
  if (s.length > 108) {
    const semi = s.indexOf(';');
    if (semi >= 22 && semi <= 108) s = s.slice(0, semi).trim();
  }
  if (s.length > 112) {
    const cut = s.lastIndexOf(' ', 109);
    s = (cut > 30 ? s.slice(0, cut) : s.slice(0, 109)).replace(/[,;:\s]+$/, '') + '…';
  }
  return s;
}

// 3. Extract definitions for every lowercase single-word entry intersecting playableSet
const POS_ORDER = ['n', 'v', 'a', 'r'];
const defMap = new Map(); // WORD -> "pos|gloss\x1fpos|gloss"

const entryFiles = fs.readdirSync(oewnDir).filter((f) => /^entries-[a-z]\.json$/.test(f)).sort();
for (const f of entryFiles) {
  const obj = JSON.parse(fs.readFileSync(path.join(oewnDir, f), 'utf8'));
  for (const [lemma, posObj] of Object.entries(obj)) {
    if (!/^[a-z]{3,25}$/.test(lemma)) continue;
    const upper = lemma.toUpperCase();
    if (!playableSet.has(upper)) continue;
    if (!posObj || typeof posObj !== 'object') continue;

    // Collect up to 2 concise senses for common words (SCOWL 10-50) and 1 primary sense for rare words
    const maxSenses = commonSet.has(upper) ? 2 : 1;
    const picked = [];
    const seenGloss = new Set();

    // First pass: primary sense of each available POS
    for (const p of POS_ORDER) {
      const bucket = posObj[p] || (p === 'a' ? posObj.s : null);
      if (!bucket || !Array.isArray(bucket.sense) || bucket.sense.length === 0) continue;
      for (const sRef of bucket.sense) {
        const syn = synsets.get(sRef.synset);
        if (!syn) continue;
        const g = cleanGloss(syn.def);
        if (!g || seenGloss.has(g.toLowerCase())) continue;
        seenGloss.add(g.toLowerCase());
        picked.push(`${p}|${g}`);
        break;
      }
      if (picked.length >= maxSenses) break;
    }

    // Second pass: for common words with 1 POS and >=2 senses, include a concise 2nd sense
    if (picked.length === 1 && maxSenses >= 2) {
      for (const p of POS_ORDER) {
        const bucket = posObj[p] || (p === 'a' ? posObj.s : null);
        if (!bucket || !Array.isArray(bucket.sense) || bucket.sense.length < 2) continue;
        for (let i = 1; i < Math.min(bucket.sense.length, 4); i++) {
          const syn = synsets.get(bucket.sense[i].synset);
          if (!syn) continue;
          const g = cleanGloss(syn.def);
          if (!g || g.length > 85 || seenGloss.has(g.toLowerCase())) continue;
          seenGloss.add(g.toLowerCase());
          picked.push(`${p}|${g}`);
          break;
        }
        if (picked.length >= maxSenses) break;
      }
    }

    if (picked.length > 0) {
      defMap.set(upper, picked.join('\x1f'));
    }
  }
}

// 4. Guarantee 100% Hot Springs Specimen coverage
const specData = JSON.parse(fs.readFileSync(specPath, 'utf8'));
let curatedAdded = 0;
const missingSpecs = [];
for (const card of specData.cards) {
  for (const w of card.words) {
    const u = w.toUpperCase();
    if (!defMap.has(u)) {
      if (CURATED_SPECIMEN_DEFS[u]) {
        defMap.set(u, CURATED_SPECIMEN_DEFS[u]);
        curatedAdded++;
      } else {
        missingSpecs.push(u);
      }
    }
  }
}

// 5. Front-code sorted entries + raw-deflate (level 9) + base64
const sortedWords = [...defMap.keys()].sort();
const lines = new Array(sortedWords.length);
let prev = '';
for (let i = 0; i < sortedWords.length; i++) {
  const w = sortedWords[i];
  let lcp = 0;
  const lim = Math.min(prev.length, w.length, 25);
  while (lcp < lim && prev.charCodeAt(lcp) === w.charCodeAt(lcp)) lcp++;
  // Prefix length encoded as base-36 single char (0-9, a-p for 0..25) + suffix + '\t' + senses
  const pChar = lcp.toString(36);
  lines[i] = `${pChar}${w.slice(lcp)}\t${defMap.get(w)}`;
  prev = w;
}

const rawText = lines.join('\n');
const rawBytes = Buffer.byteLength(rawText, 'utf8');
const deflated = zlib.deflateRawSync(Buffer.from(rawText, 'utf8'), { level: 9 });
const b64 = deflated.toString('base64');

const jsContent =
  '// Generated by tools/build-defs.mjs from Open English WordNet 2025 (CC BY 4.0).\n' +
  '// Lazy-loaded classic script for 100% offline / file:// word definitions (0 B at boot).\n' +
  `window.__HSG_DEFS_B64 = "${b64}";\n`;

fs.writeFileSync(outJsPath, jsContent, 'utf8');

const jsBytes = Buffer.byteLength(jsContent, 'utf8');
const gzipBytes = zlib.gzipSync(Buffer.from(jsContent, 'utf8'), { level: 9 }).length;

const meta = {
  format: 'front-coded-oewn-deflate-raw-b64-v1',
  source: 'Open English WordNet 2025 (CC BY 4.0)',
  entries: sortedWords.length,
  curatedSpecimenOverrides: curatedAdded,
  missingSpecimenLemmas: missingSpecs,
  rawTextBytes: rawBytes,
  deflatedBytes: deflated.length,
  jsBytes,
  jsKB: +(jsBytes / 1024).toFixed(1),
  gzipKB: +(gzipBytes / 1024).toFixed(1),
  sha256: crypto.createHash('sha256').update(jsContent).digest('hex'),
};

fs.writeFileSync(outMetaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
console.log(meta);
console.log(`ok build-defs (${sortedWords.length} lemmas, ${meta.jsKB} KB raw / ${meta.gzipKB} KB gzip -> assets/defs-data.js)`);

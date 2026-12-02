import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASSET_BUDGETS, DICT_CONFIG, GRID_CONFIGS } from '../src/js/config.js';
import { rawDir } from '../tools/raw-dir.mjs';
import {
  VOWEL_SET,
  RARE_SET,
  DERIVATION_PARAMS,
  tokenizeWord,
  analyzeCorpus,
  hamiltonApportion,
  exactVowelWindowProbability,
  deriveAllCubeSets,
} from '../tools/derive-cubes.mjs';
import {
  EOW,
  LAST,
  SCOWL_SHIFT,
  SCOWL_MASK,
  CHILD_SHIFT,
  MIN_WORD_LEN,
  MAX_WORD_LEN,
  SCOWL_CODE_TO_TIER,
  SCOWL_TIER_TO_CODE,
  BLOCKED,
  letterOf,
  isEow,
  isLast,
  scowlCodeOf,
  scowlTierOf,
  childOf,
  normalizeWord,
  expandCubeFace,
  expandCubePath,
  expandedLetterLength,
  encodeWordList,
  decodeWordList,
  inflateB64,
  makeDict,
  buildDawg,
  buildDawgFromEncoded,
  loadDict,
  edgeFor,
  walkFace,
  walk,
  hasPrefix,
  has,
  getScowlCode,
  getScowlTier,
  isScowlAtMost,
  isCommon,
  words,
  wordsWithTiers,
} from '../src/js/dict.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const b64Path = path.join(root, 'data/dict.b64.txt');
const metaPath = path.join(root, 'data/dict-meta.json');

let cachedDict = null;
async function getDict() {
  if (!cachedDict) {
    const b64 = fs.readFileSync(b64Path, 'utf8').trim();
    cachedDict = await loadDict(b64);
  }
  return cachedDict;
}

// ── W3-S5-01: 3..25L 3-Bit Multi-Tier SCOWL DAWG ─────────────────────────────
test('W3-S5-01: packed dict.b64.txt and dict-meta.json stay under 385 KB budget and match schema', async () => {
  assert.ok(fs.existsSync(b64Path), 'data/dict.b64.txt exists');
  assert.ok(fs.existsSync(metaPath), 'data/dict-meta.json exists');

  const b64 = fs.readFileSync(b64Path, 'utf8').trim();
  const byteLen = Buffer.byteLength(b64, 'utf8');
  assert.ok(byteLen > 100000, `packed base64 non-empty (${byteLen} B)`);
  assert.ok(
    byteLen <= ASSET_BUDGETS.maxDawgBase64Bytes,
    `packed base64 ${byteLen} B must be <= ${ASSET_BUDGETS.maxDawgBase64Bytes} B (385 KB)`,
  );

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const d = await getDict();
  assert.equal(meta.minWordLength, 3);
  assert.equal(meta.maxWordLength, 25);
  assert.equal(meta.packedBytes, byteLen);
  assert.equal(meta.words, d.count);
  assert.equal(meta.dawgEdges, d.edges.length);
  assert.ok(meta.len16to25 >= 4200, `preserves 16..25L ENABLE words (got ${meta.len16to25})`);
  assert.ok(meta.blocked >= 200, `blocklist stripped offending words (got ${meta.blocked})`);
  assert.equal(
    meta.tierCounts.rawEnable +
      meta.tierCounts.scowl10 +
      meta.tierCounts.scowl20 +
      meta.tierCounts.scowl35 +
      meta.tierCounts.scowl40 +
      meta.tierCounts.scowl50,
    meta.words,
  );
  assert.equal(
    meta.scowl35Cumulative,
    meta.tierCounts.scowl10 + meta.tierCounts.scowl20 + meta.tierCounts.scowl35,
  );
});

test('W3-S5-01: DecompressionStream and Node zlib fallback produce byte-identical DAWGs (OQ-WF6-06)', async () => {
  const b64 = fs.readFileSync(b64Path, 'utf8').trim();
  const dStream = await loadDict(b64, { forceNodeZlib: false });
  const dZlib = await loadDict(b64, { forceNodeZlib: true });

  assert.equal(dStream.count, dZlib.count);
  assert.equal(dStream.root, dZlib.root);
  assert.equal(dStream.edges.length, dZlib.edges.length);
  assert.deepEqual(dStream.edges, dZlib.edges, 'both decompression paths yield identical DAWG Uint32Array');

  // Verify raw inflateB64 parity as well
  const rawA = await inflateB64(b64, { forceNodeZlib: false });
  const rawB = await inflateB64(b64, { forceNodeZlib: true });
  assert.deepEqual(rawA, rawB);
});

test('W3-S5-01: DAWG Uint32 bit layout strictly enforces childOf = e >>> 10 and 3-bit SCOWL tiers (CD-WF3-09)', async () => {
  assert.equal(MIN_WORD_LEN, DICT_CONFIG.minWordLength);
  assert.equal(MAX_WORD_LEN, DICT_CONFIG.maxWordLength);
  assert.equal(CHILD_SHIFT, 10);
  assert.equal(SCOWL_SHIFT, 7);
  assert.equal(SCOWL_MASK, 0x7);
  assert.equal(EOW, 1 << 5);
  assert.equal(LAST, 1 << 6);

  const d = await getDict();
  assert.ok(d.root > 0 && d.root < d.edges.length);
  assert.ok(d.edges.length < (1 << 22), 'fits comfortably inside 22-bit child index space');

  // Scan every edge in the DAWG for structural bit-layout invariants
  let eowEdges = 0;
  for (let i = 1; i < d.edges.length; i++) {
    const e = d.edges[i];
    const l = letterOf(e);
    const code = scowlCodeOf(e);
    const child = childOf(e);
    assert.ok(l >= 0 && l <= 25, `edge ${i} letter ${l} in 0..25`);
    assert.ok(code >= 0 && code <= 5, `edge ${i} scowlCode ${code} in 0..5`);
    assert.equal(child, e >>> 10, 'childOf strictly equals e >>> 10');
    assert.ok(child < d.edges.length, `edge ${i} child ${child} in bounds`);
    if (isEow(e)) {
      eowEdges++;
    } else {
      assert.equal(code, 0, `non-EOW edge ${i} carries 0 tier bits`);
    }
  }
  assert.ok(eowEdges > 10000);
});

test('W3-S5-01: prefix walk, EOW, 3-bit SCOWL tiers, Hot Springs ENABLE words, 16..25L words & blocklist exclusions', async () => {
  const d = await getDict();

  // Prefix walks vs EOW
  assert.equal(hasPrefix(d, 'QUA'), true);
  assert.equal(hasPrefix(d, 'NOVACUL'), true);
  assert.equal(hasPrefix(d, 'ELECTROENCEPHAL'), true);
  assert.equal(hasPrefix(d, 'QXZ'), false);
  assert.equal(hasPrefix(d, ''), false);
  assert.equal(has(d, 'NOVACUL'), false, 'non-EOW prefix rejected');
  assert.equal(has(d, 'PROMENAD'), false, 'non-EOW prefix rejected');
  assert.equal(has(d, 'QUAR'), false, 'non-EOW prefix rejected');
  assert.equal(has(d, 'QUART'), true, 'real prefix word accepted');

  // Length bounds: 2L excluded, 3L..25L included
  assert.equal(has(d, 'AT'), false, '2-letter word excluded');
  assert.equal(has(d, 'QI'), false, '2-letter word excluded');
  assert.equal(has(d, 'ZA'), false, '2-letter word excluded');
  assert.equal(has(d, 'A'.repeat(26)), false, '26+ letter word excluded');

  // 16..25L ENABLE words preserved (CD-WF3-09)
  const longWords = [
    'ELECTROENCEPHALOGRAPHIC', // 23
    'INDISTINGUISHABLENESSES', // 23
    'INTERCOMPREHENSIBILITIES', // 24
    'IMMUNOELECTROPHORETICALLY', // 25
    'PHOSPHATIDYLETHANOLAMINES', // 25
  ];
  for (const lw of longWords) {
    assert.ok(lw.length >= 16 && lw.length <= 25);
    assert.equal(has(d, lw), true, `16..25L ENABLE word preserved: ${lw}`);
    const e = walk(d, lw);
    assert.ok(e >= 0 && isEow(d.edges[e]), `walk() reaches EOW for ${lw}`);
  }

  // Hot Springs & Ouachita ENABLE-valid regional words (CD-WF1-05)
  const expectedRegional = [
    ['NOVACULITE', 0],
    ['GARLAND', 35],
    ['TUFA', 0],
    ['CHERT', 0],
    ['DRUSE', 0],
    ['SHALE', 50],
    ['QUARTZ', 35],
    ['SLUICE', 35],
    ['BATHHOUSE', 50],
    ['PROMENADE', 35],
  ];
  for (const [w, expectedTier] of expectedRegional) {
    assert.equal(has(d, w), true, `regional ENABLE word present: ${w}`);
    assert.equal(has(d, w.toLowerCase()), true, `case-insensitive lookup works for ${w}`);
    assert.equal(getScowlTier(d, w), expectedTier, `${w} SCOWL tier === ${expectedTier}`);
    assert.equal(getScowlCode(d, w), SCOWL_TIER_TO_CODE[expectedTier], `${w} SCOWL code matches`);
  }

  // Zero proper-noun exceptions outside enable1.txt (CD-WF1-05)
  for (const proper of ['OUACHITA', 'QUAPAW', 'DEGRAY', 'CADDO']) {
    assert.equal(has(d, proper), false, `proper noun excluded per CD-WF1-05: ${proper}`);
    assert.equal(getScowlTier(d, proper), -1);
  }

  // All 6 SCOWL tier codes (0..5) and AI Rival ceiling filtering (CD-WF1-08)
  assert.equal(getScowlTier(d, 'THE'), 10);
  assert.equal(getScowlTier(d, 'CAT'), 10);
  assert.equal(getScowlTier(d, 'QUIZ'), 20);
  assert.equal(getScowlTier(d, 'QUEEN'), 20);
  assert.equal(getScowlTier(d, 'QUARTZ'), 35);
  assert.equal(getScowlTier(d, 'ACIDIC'), 40);
  assert.equal(getScowlTier(d, 'ACERBIC'), 40);
  assert.equal(getScowlTier(d, 'SHALE'), 50);
  assert.equal(getScowlTier(d, 'CWM'), 0);
  assert.equal(getScowlTier(d, 'QAT'), 0);
  assert.equal(getScowlTier(d, 'ZAX'), 0);

  assert.equal(isScowlAtMost(d, 'CAT', 10), true);
  assert.equal(isScowlAtMost(d, 'QUIZ', 10), false);
  assert.equal(isScowlAtMost(d, 'QUIZ', 20), true);
  assert.equal(isCommon(d, 'QUARTZ'), true);
  assert.equal(isCommon(d, 'ACIDIC'), false);
  assert.equal(isScowlAtMost(d, 'ACIDIC', 40), true);
  assert.equal(isScowlAtMost(d, 'SHALE', 40), false);
  assert.equal(isScowlAtMost(d, 'SHALE', 50), true);
  // Obscure raw ENABLE words (tier 0) NEVER pass any SCOWL<=tier rival filter
  for (const obscure of ['CWM', 'QAT', 'ZAX']) {
    assert.equal(has(d, obscure), true, `obscure ENABLE word valid for human: ${obscure}`);
    assert.equal(isScowlAtMost(d, obscure, 50), false, `obscure raw ENABLE word excluded from AI Rivals: ${obscure}`);
    assert.equal(isCommon(d, obscure), false);
  }

  // Blocklist exclusions: stem rules + exact rules + wave-1 additions
  const sampleBlocked = [
    'FUCK', 'FUCKED', 'SHIT', 'SHITTING', 'CUNT', 'BITCH', 'BITCHES',
    'RAPE', 'RAPED', 'RETARD', 'RETARDED', 'SPASTIC', 'TURD', 'PENIS', 'VAGINA', 'SEMEN',
  ];
  for (const bw of sampleBlocked) {
    assert.equal(has(d, bw), false, `blocklist word absent: ${bw}`);
    assert.equal(getScowlCode(d, bw), -1);
  }
  // Innocent words explicitly preserved per data/blocklist.txt comments
  for (const keep of ['RETARDANT', 'RETARDATION', 'VAGINAL', 'SEMINAL', 'SCREW', 'CRAPS']) {
    assert.equal(has(d, keep), true, `innocent word preserved: ${keep}`);
  }

  // Defense-in-depth BLOCKED guard rejects even on a synthetic mini-DAWG containing a blocked word
  const miniEdges = buildDawg(['QUARTZ', 'TURD'], [3, 3]);
  const miniDict = makeDict(miniEdges, 2);
  assert.equal(has(miniDict, 'QUARTZ'), true);
  assert.equal(BLOCKED.has('TURD'), true);
  assert.equal(has(miniDict, 'TURD'), false, 'runtime BLOCKED guard rejects even if injected in synthetic DAWG');
  assert.equal(getScowlCode(miniDict, 'TURD'), -1);
});

test('W3-S5-01: Qu dual-letter face expansion, expandedLetterLength, and atomic walkFace traversal (ERR-08)', async () => {
  const d = await getDict();

  assert.equal(normalizeWord('  QuArtz '), 'QUARTZ');
  assert.equal(expandCubeFace('Qu'), 'QU');
  assert.equal(expandCubeFace('qu'), 'QU');
  assert.equal(expandCubeFace('a'), 'A');
  assert.equal(expandCubePath(['Qu', 'A', 'R', 'T', 'Z']), 'QUARTZ');
  assert.equal(expandCubePath(['S', 'Qu', 'A', 'R', 'E']), 'SQUARE');

  assert.equal(expandedLetterLength(['Qu', 'I', 'Z']), 4, 'Qu counts as 2 letters (3 cubes = 4L)');
  assert.equal(expandedLetterLength(['Qu', 'A']), 3, 'Qu + A = 3 letters (valid 4x4 min length)');
  assert.equal(expandedLetterLength(['Qu', 'A', 'R', 'T', 'Z']), 6, '5 cubes with Qu = 6 letters');
  assert.equal(expandedLetterLength(['S', 'Qu', 'E', 'A', 'L']), 6);

  // Atomic step-by-step walkFace traversal from root: Qu -> A -> R -> T -> Z
  let node = d.root;
  let edge = -1;
  for (const face of ['Qu', 'A', 'R', 'T', 'Z']) {
    edge = walkFace(d, node, face);
    assert.ok(edge >= 0, `walkFace succeeds on face "${face}"`);
    node = childOf(d.edges[edge]);
  }
  assert.equal(isEow(d.edges[edge]), true, 'QUARTZ ends at EOW');
  assert.equal(scowlTierOf(d.edges[edge]), 35, 'QUARTZ tier === 35');

  // Mid-word Qu: S -> Qu -> A -> R -> E
  const eS = walkFace(d, d.root, 'S');
  assert.ok(eS >= 0);
  const eSQu = walkFace(d, childOf(d.edges[eS]), 'Qu');
  assert.ok(eSQu >= 0, 'S -> Qu prefix exists');
  const eSquare = walk(d, 'ARE', childOf(d.edges[eSQu]));
  assert.ok(eSquare >= 0 && isEow(d.edges[eSquare]), 'SQUARE resolves via mid-word Qu');

  // Dead Qu branch fails cleanly
  const eX = walkFace(d, d.root, 'X');
  assert.ok(eX >= 0);
  assert.equal(walkFace(d, childOf(d.edges[eX]), 'Qu'), -1, 'X -> Qu has no dictionary words');
  assert.equal(walkFace(d, d.root, '1'), -1);
  assert.equal(edgeFor(d, d.root, -1), -1);
  assert.equal(edgeFor(d, d.root, 26), -1);
});

test('W3-S5-01: front-coded codec round-trip, validation errors, and minimal DAWG enumeration', () => {
  const sampleWords = ['CAT', 'CATS', 'CATTY', 'DRUSE', 'NOVACULITE', 'QUARTZ', 'SLUICE'];
  const sampleTiers = [1, 1, 3, 0, 0, 3, 3]; // codes 0..5

  const encoded = encodeWordList(sampleWords, sampleTiers);
  const decoded = decodeWordList(encoded);
  assert.deepEqual(decoded.words, sampleWords);
  assert.deepEqual(Array.from(decoded.tiers), sampleTiers);

  const fromStream = buildDawgFromEncoded(encoded);
  const fromArray = buildDawg(sampleWords, sampleTiers);
  assert.deepEqual(fromStream.edges, fromArray, 'stream builder and array builder produce identical DAWGs');
  assert.equal(fromStream.count, sampleWords.length);

  const mini = makeDict(fromArray, sampleWords.length);
  assert.deepEqual(Array.from(words(mini)), sampleWords);
  assert.deepEqual(
    Array.from(wordsWithTiers(mini)),
    sampleWords.map((word, i) => ({ word, code: sampleTiers[i], tier: SCOWL_CODE_TO_TIER[sampleTiers[i]] })),
  );

  // Empty dictionary handles gracefully
  const empty = makeDict(buildDawg([], []), 0);
  assert.equal(has(empty, 'CAT'), false);
  assert.deepEqual(Array.from(words(empty)), []);

  // Codec rejects invalid inputs
  assert.throws(() => encodeWordList(['AT'], [1]), /invalid word length/);
  assert.throws(() => encodeWordList(['DOG', 'CAT'], [1, 1]), /strictly sorted/);
  assert.throws(() => encodeWordList(['CAT'], [6]), /invalid SCOWL tier/);
  assert.throws(() => decodeWordList(new Uint8Array([32, 65, 66, 67])), /missing tier separator/);

  // Verify LAST bit is set on final edge of root node
  let sawLast = false;
  for (let i = mini.root; i < mini.edges.length; i++) {
    if (isLast(mini.edges[i])) { sawLast = true; break; }
  }
  assert.equal(sawLast, true);
});

test('W3-S5-01: src/js/dict.js obeys inline.mjs export hygiene & raw-dir.mjs respects opt-in isolation', () => {
  const src = fs.readFileSync(path.join(root, 'src/js/dict.js'), 'utf8');
  assert.ok(!/^\s*export\s+\*/m.test(src), 'dict.js: no export *');
  assert.ok(!/^\s*export\s+\{[^}]*\}\s+from\b/m.test(src), 'dict.js: no re-export from');
  assert.ok(!/^\s*export\s+let\b/m.test(src), 'dict.js: no export let');
  assert.ok(!/^\s*import\s+.*from\s+['"]node:/m.test(src), 'dict.js: no static node: imports');
  assert.ok(!/https?:\/\//i.test(src), 'dict.js: zero remote URLs');

  // Verify tools/raw-dir.mjs defaults strictly to repo-local data/raw when HSG_WORKSPACE is unset (CD-WF3-12)
  assert.equal(rawDir(root, {}), path.join(root, 'data/raw'));
  assert.equal(rawDir(root, { HSG_WORKSPACE: '   ' }), path.join(root, 'data/raw'));
});

// ── W1-S2-02: Original Role-Stratified 4x4 and 5x5 Letter-Cube Derivation ────
const cubesPath = path.join(root, 'data/cubes.json');
const ALL_PLAYABLE_TOKENS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Qu', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
];

test('W1-S2-02: data/cubes.json satisfies exact 4x4 & 5x5 geometry, Qu counts, strata, and rare-cap invariants', () => {
  assert.ok(fs.existsSync(cubesPath), 'data/cubes.json exists');
  const data = JSON.parse(fs.readFileSync(cubesPath, 'utf8'));
  assert.equal(data.format, 'hsg-word-grid-cubes-v1');
  assert.ok(data.corpus.words > 15000, `4..7L SCOWL-35 corpus size (${data.corpus.words})`);
  assert.ok(data.corpus.quDigraphs > 100);
  assert.match(data.setsSha256, /^[0-9a-f]{64}$/);

  for (const gridSize of [4, 5]) {
    const cfg = GRID_CONFIGS[gridSize];
    const set = data.sets[gridSize];
    assert.equal(set.gridSize, gridSize);
    assert.equal(set.cubeCount, cfg.cubes);
    assert.equal(set.facesPerCube, 6);
    assert.equal(set.quFaces, cfg.quFaces);
    assert.equal(set.cubes.length, cfg.cubes);

    const roleCounts = { vowelHeavy: 0, coreHybrid: 0, midConsonant: 0, accent: 0 };
    const tokenCounts = new Map();
    const quCubeIds = [];
    const zCubeIds = [];

    for (const cube of set.cubes) {
      assert.equal(cube.faces.length, 6, `${gridSize}x${gridSize} cube ${cube.id} has 6 faces`);
      assert.ok(Object.prototype.hasOwnProperty.call(roleCounts, cube.role), `valid role: ${cube.role}`);
      roleCounts[cube.role]++;

      for (const f of cube.faces) {
        assert.notEqual(f, 'Q', 'no bare Q faces; only Qu');
        assert.ok(ALL_PLAYABLE_TOKENS.includes(f), `valid face token "${f}"`);
        tokenCounts.set(f, (tokenCounts.get(f) || 0) + 1);
        if (RARE_SET.has(f)) {
          assert.equal(cube.role, 'accent', `rare token "${f}" confined strictly to accent stratum`);
        }
        if (f === 'Qu') quCubeIds.push(cube.id);
        if (f === 'Z') zCubeIds.push(cube.id);
      }
    }

    assert.deepEqual(roleCounts, cfg.cubeStrata, `${gridSize}x${gridSize} role strata match GRID_CONFIGS`);
    assert.equal(tokenCounts.get('Qu'), cfg.quFaces, `${gridSize}x${gridSize} exact Qu count`);
    assert.equal(new Set(quCubeIds).size, cfg.quFaces, `${gridSize}x${gridSize} Qu faces sit on separate cubes`);
    assert.ok(
      quCubeIds.every((id) => !zCubeIds.includes(id)),
      `${gridSize}x${gridSize} Qu and Z sit on separate cubes so QUARTZ is rollable`,
    );

    // Every playable token A..P, Qu, R..Z appears at least once on both grids
    for (const tok of ALL_PLAYABLE_TOKENS) {
      assert.ok((tokenCounts.get(tok) || 0) >= 1, `${gridSize}x${gridSize} includes token "${tok}"`);
    }

    // Exact Poisson-Binomial vowel-window probability >= 99%
    const exactProb = exactVowelWindowProbability(set.cubes, cfg.gates.minVowels, cfg.gates.maxVowels);
    assert.ok(Math.abs(exactProb - set.vowelGateComplianceExact) < 1e-3);
    assert.ok(exactProb >= 0.99, `${gridSize}x${gridSize} exact vowel-window compliance ${exactProb.toFixed(4)} >= 0.99`);
  }
});

test('W1-S2-02: tools/derive-cubes.mjs is 100% deterministic, corpus-driven, and reproduces data/cubes.json identically', async () => {
  const d = await getDict();
  const corpusWords = [];
  for (const entry of wordsWithTiers(d)) {
    if (
      entry.word.length >= DERIVATION_PARAMS.corpusMinLen &&
      entry.word.length <= DERIVATION_PARAMS.corpusMaxLen &&
      entry.code >= 1 &&
      entry.code <= 3
    ) {
      corpusWords.push(entry.word);
    }
  }

  const run1 = deriveAllCubeSets(corpusWords);
  const run2 = deriveAllCubeSets(corpusWords);
  assert.deepEqual(run1, run2, 'two derivations from same corpus are byte-identical');

  const committed = JSON.parse(fs.readFileSync(cubesPath, 'utf8'));
  assert.equal(run1.corpus.corpusSha256, committed.corpus.corpusSha256, 'corpus SHA-256 matches');
  assert.equal(run1.setsSha256, committed.setsSha256, 'derived sets SHA-256 matches committed data/cubes.json');
  assert.deepEqual(run1.sets, committed.sets, 're-derived 4x4 and 5x5 cubes match data/cubes.json face-for-face');

  // Verify dynamic corpus dependence (proves cubes are derived mathematically, not hardcoded)
  const syntheticBase = [...corpusWords];
  const syntheticBoosted = [...corpusWords];
  for (let i = 0; i < 4000; i++) syntheticBoosted.push('PUMPKIN', 'BUMPER', 'CHOMP');
  const alt = deriveAllCubeSets(syntheticBoosted);
  assert.notEqual(alt.setsSha256, run1.setsSha256, 'changing corpus frequencies changes derived cubes');
  assert.ok(
    alt.sets[4].faceCounts.P > run1.sets[4].faceCounts.P || alt.sets[4].faceCounts.M > run1.sets[4].faceCounts.M,
    'higher P/M corpus frequency increases derived P/M faces',
  );

  // Unit checks for tokenizeWord, analyzeCorpus, hamiltonApportion
  assert.deepEqual(tokenizeWord('QUARTZ'), ['Qu', 'A', 'R', 'T', 'Z']);
  assert.deepEqual(tokenizeWord('SQUARE'), ['S', 'Qu', 'A', 'R', 'E']);
  const miniStats = analyzeCorpus(['QUARTZ', 'QUARTS', 'SLUICE']);
  assert.equal(miniStats.quDigraphs, 2);
  const app = hamiltonApportion(new Map([['A', 3], ['B', 1]]), 10, 1);
  assert.equal(app.get('A') + app.get('B'), 10);
  assert.ok(app.get('A') > app.get('B'));

  // Originality & zero commercial dice tables guard (CD-WF1-14)
  const toolSrc = fs.readFileSync(path.join(root, 'tools/derive-cubes.mjs'), 'utf8');
  assert.ok(!/boggle/i.test(toolSrc), 'zero commercial game names in tools/derive-cubes.mjs');
  assert.ok(!/AAEEGN|ABBJOO|ACHOPS|AFFKPS|AOOTTW|CIMOTU|DEILRX|DELRVY/i.test(toolSrc), 'zero commercial dice strings');
  assert.ok(!/\bMath\.random\b/.test(toolSrc), 'zero Math.random() in deterministic cube derivation');
});

test('W1-S2-02: derived cubes achieve high seeded solvability and 100% rare-cap compliance against the DAWG', async () => {
  const d = await getDict();
  const data = JSON.parse(fs.readFileSync(cubesPath, 'utf8'));

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function solveBoard(faces, N, minLen) {
    const E = d.edges;
    const found = new Map();
    const vis = new Uint8Array(N * N);
    const dirs = [-1, -1, -1, 0, -1, 1, 0, -1, 0, 1, 1, -1, 1, 0, 1, 1];
    function dfs(r, c, node, w) {
      const idx = r * N + c;
      const f = faces[idx];
      const edge = walkFace(d, node, f);
      if (edge < 0) return;
      const nw = f === 'Qu' ? `${w}QU` : `${w}${f}`;
      const ev = E[edge];
      if (nw.length >= minLen && isEow(ev)) found.set(nw, scowlCodeOf(ev));
      const child = childOf(ev);
      if (!child) return;
      vis[idx] = 1;
      for (let k = 0; k < 16; k += 2) {
        const nr = r + dirs[k];
        const nc = c + dirs[k + 1];
        if (nr >= 0 && nr < N && nc >= 0 && nc < N && !vis[nr * N + nc]) dfs(nr, nc, child, nw);
      }
      vis[idx] = 0;
    }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) dfs(r, c, d.root, '');
    return found;
  }

  const TRIALS = 100;
  for (const N of [4, 5]) {
    const cubes = data.sets[N].cubes;
    const g = GRID_CONFIGS[N].gates;
    const rng = mulberry32(20261202 + N * 17);
    let passed = 0;
    let rareViolations = 0;

    for (let t = 0; t < TRIALS; t++) {
      const order = cubes.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const board = order.map((ci) => cubes[ci].faces[Math.floor(rng() * 6)]);
      let vc = 0;
      let rc = 0;
      for (const f of board) {
        if (VOWEL_SET.has(f)) vc++;
        if (RARE_SET.has(f)) rc++;
      }
      if (rc > g.maxRare) rareViolations++;
      const found = solveBoard(board, N, GRID_CONFIGS[N].minLen);
      let sc35 = 0;
      let w6 = 0;
      let w7 = 0;
      for (const [w, code] of found) {
        if (code >= 1 && code <= 3) sc35++;
        if (w.length >= 6) w6++;
        if (w.length >= 7) w7++;
      }
      const ok =
        vc >= g.minVowels &&
        vc <= g.maxVowels &&
        rc <= g.maxRare &&
        found.size >= g.minEnableWords &&
        sc35 >= g.minScowl35Words &&
        w6 >= g.minWords6Plus &&
        (!g.minWords7Plus || w7 >= g.minWords7Plus);
      if (ok) passed++;
    }

    assert.equal(rareViolations, 0, `${N}x${N} has 0 rare-cap violations across ${TRIALS} seeds`);
    const minExpectedPass = N === 4 ? 85 : 93;
    assert.ok(passed >= minExpectedPass, `${N}x${N} first-try gate pass ${passed}/${TRIALS} >= ${minExpectedPass}%`);
  }
});


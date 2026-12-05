import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { loadDict, has as dictHas } from '../src/js/dict.js';
import { buildSpecimenWordMap } from '../src/js/board.js';
import {
  decodeDefsText,
  evaluateWordCheck,
  loadDefsFromB64,
  parseSenses,
  resolveDefinitionInMap,
} from '../src/js/defs.js';
import { computeHourglassGeometry } from '../src/js/hourglass.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictPath = path.join(root, 'data', 'dict.b64.txt');
const defsJsPath = path.join(root, 'assets', 'defs-data.js');
const specPath = path.join(root, 'data', 'specimens.json');

let cachedDict = null;
let cachedDefs = null;

async function getDictAndDefs() {
  if (!cachedDict) {
    cachedDict = await loadDict(fs.readFileSync(dictPath, 'utf8').trim(), { forceNodeZlib: true });
  }
  if (!cachedDefs) {
    const src = fs.readFileSync(defsJsPath, 'utf8');
    const sandbox = { window: {} };
    vm.runInNewContext(src, sandbox, { filename: 'assets/defs-data.js' });
    assert.equal(typeof sandbox.window.__HSG_DEFS_B64, 'string');
    cachedDefs = await loadDefsFromB64(sandbox.window.__HSG_DEFS_B64, { forceNodeZlib: true });
  }
  return { dict: cachedDict, defs: cachedDefs };
}

test('Offline defs-data.js inflates cleanly, covers >50k lemmas and 100% of 172 Hot Springs Specimen words', async () => {
  const { dict, defs } = await getDictAndDefs();
  assert.ok(defs.count >= 50000, `Expected >= 50,000 lemma definitions (got ${defs.count})`);
  assert.ok(defs.decodeMs < 1500, `Decode finished promptly (${defs.decodeMs} ms)`);

  const specData = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const specMap = buildSpecimenWordMap(specData);
  const missing = [];
  for (const w of specMap.keys()) {
    assert.equal(dictHas(dict, w), true, `Specimen word ${w} must remain valid in dict`);
    const resolved = resolveDefinitionInMap(w, defs.map);
    if (!resolved || !resolved.senses.length) missing.push(w);
  }
  assert.deepEqual(missing, [], `All 172 Specimen trigger words must have offline definitions (missing: ${missing.join(', ')})`);
});

test('Morphological lemmatizer resolves plurals, verb forms, and irregulars cleanly', async () => {
  const { defs } = await getDictAndDefs();

  const direct = resolveDefinitionInMap('QUARTZ', defs.map);
  assert.ok(direct && direct.senses.length >= 1, 'QUARTZ resolves directly');
  assert.equal(direct.lemma, 'QUARTZ');
  assert.equal(direct.inflectionNote, null);

  const plural = resolveDefinitionInMap('SPRINGS', defs.map);
  assert.ok(plural && plural.senses.length >= 1, 'SPRINGS resolves to SPRING');
  assert.equal(plural.lemma, 'SPRING');
  assert.match(plural.inflectionNote, /SPRING/);

  const irregular = resolveDefinitionInMap('MICE', defs.map);
  assert.ok(irregular && irregular.senses.length >= 1, 'MICE resolves to MOUSE');
  assert.equal(irregular.lemma, 'MOUSE');

  const edForm = resolveDefinitionInMap('SLUICED', defs.map);
  assert.ok(edForm && edForm.senses.length >= 1, 'SLUICED resolves to SLUICE');
  assert.equal(edForm.lemma, 'SLUICE');

  const ingForm = resolveDefinitionInMap('PANNING', defs.map);
  assert.ok(ingForm && ingForm.senses.length >= 1, 'PANNING resolves');
});

test('evaluateWordCheck reports viability across 4x4/5x5, Specimen status, and rejects proper names like JESSE', async () => {
  const { dict, defs } = await getDictAndDefs();
  const specMap = buildSpecimenWordMap(JSON.parse(fs.readFileSync(specPath, 'utf8')));

  const quartz = evaluateWordCheck('quartz', { dict, defsMap: defs.map, specimenMap: specMap });
  assert.equal(quartz.status, 'valid_all');
  assert.equal(quartz.viable, true);
  assert.equal(quartz.viable4x4, true);
  assert.equal(quartz.viable5x5, true);
  assert.equal(quartz.isSpecimen, true);
  assert.ok(quartz.senses.length >= 1);

  const cat = evaluateWordCheck('cat', { dict, defsMap: defs.map, specimenMap: specMap });
  assert.equal(cat.status, 'valid_4x4_only');
  assert.equal(cat.viable, true);
  assert.equal(cat.viable4x4, true);
  assert.equal(cat.viable5x5, false);
  assert.ok(cat.senses.length >= 1);

  const shortWord = evaluateWordCheck('at', { dict, defsMap: defs.map, specimenMap: specMap });
  assert.equal(shortWord.status, 'too_short');
  assert.equal(shortWord.viable, false);

  // Proper names rejected (including Jesse and common first names)
  for (const proper of ['JESSE', 'JESSES', 'LAURA', 'ALAN', 'SHAWN', 'VERA', 'OTTO', 'JOHN', 'MIKE', 'PETER', 'SALLY']) {
    const res = evaluateWordCheck(proper, { dict, defsMap: defs.map, specimenMap: specMap });
    assert.equal(res.status, 'not_in_list', `Proper name ${proper} must be rejected`);
    assert.equal(res.viable, false);
  }

  // Everyday common words that double as names remain valid with definitions
  for (const common of ['WILL', 'MAY', 'ROSE', 'CRYSTAL', 'GRACE', 'MARK', 'CLAY', 'GARLAND']) {
    const res = evaluateWordCheck(common, { dict, defsMap: defs.map, specimenMap: specMap });
    assert.equal(res.viable, true, `Common word ${common} must remain valid`);
    assert.ok(res.senses.length >= 1, `Common word ${common} has an offline definition`);
  }
});

test('computeHourglassGeometry drains sand deterministically from 100% -> 50% -> 0% with zero negative heights', () => {
  const full = computeHourglassGeometry({ remainingMs: 180000, totalMs: 180000, running: true, nowMs: 100 });
  const half = computeHourglassGeometry({ remainingMs: 90000, totalMs: 180000, running: true, nowMs: 250 });
  const empty = computeHourglassGeometry({ remainingMs: 0, totalMs: 180000, running: true, isLastLight: true, nowMs: 500 });
  const paused = computeHourglassGeometry({ remainingMs: 90000, totalMs: 180000, running: false, nowMs: 250 });

  assert.equal(full.pctRemaining, 100);
  assert.ok(full.topHeight > half.topHeight && half.topHeight > 0);
  assert.equal(empty.topHeight, 0);
  assert.equal(empty.pctRemaining, 0);
  assert.equal(empty.showStream, false);
  assert.equal(half.showStream, true);
  assert.equal(paused.showStream, false);
  assert.ok(half.peakY < full.peakY, 'bottom sand mound rises as time drains');
  assert.ok(empty.peakY < half.peakY, 'bottom sand mound peaks when empty');
});

test('decodeDefsText and parseSenses handle malformed inputs cleanly', () => {
  const m = decodeDefsText('0CAT\tn|a small feline\x1fv|to raise an anchor\n2R\tn|a motor vehicle\n');
  assert.equal(m.size, 2);
  assert.equal(parseSenses(m.get('CAT')).length, 2);
  assert.equal(parseSenses(m.get('CAR'))[0].pos, 'noun');
});

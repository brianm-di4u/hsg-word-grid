import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { loadDict, has as dictHas } from '../src/js/dict.js';
import { buildSpecimenWordMap } from '../src/js/board.js';
import {
  createDefsController,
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

function makeMockDefsEnv(onAppend) {
  const headChildren = [];
  const win = {};
  const createScript = () => {
    const attrs = new Map();
    const listeners = new Map();
    const el = {
      tagName: 'SCRIPT',
      parentNode: null,
      defer: false,
      src: '',
      onload: null,
      onerror: null,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type) {
        if (type === 'load' && typeof el.onload === 'function') el.onload();
        if (type === 'error' && typeof el.onerror === 'function') el.onerror();
        for (const fn of [...(listeners.get(type) || [])]) {
          listeners.get(type)?.delete(fn);
          fn();
        }
      },
    };
    return el;
  };
  const head = {
    children: headChildren,
    appendChild(node) {
      node.parentNode = head;
      headChildren.push(node);
      onAppend(node, win, headChildren);
      return node;
    },
    removeChild(node) {
      const idx = headChildren.indexOf(node);
      if (idx >= 0) headChildren.splice(idx, 1);
      node.parentNode = null;
      return node;
    },
  };
  const doc = {
    head,
    documentElement: head,
    createElement: (tag) => {
      assert.equal(tag, 'script');
      return createScript();
    },
    querySelector(sel) {
      if (sel === 'script[data-hsg-defs="1"]') {
        return headChildren.find((n) => n.tagName === 'SCRIPT' && n.getAttribute('data-hsg-defs') === '1') || null;
      }
      return null;
    },
  };
  return { doc, win, head };
}

function readRealDefsB64() {
  const src = fs.readFileSync(defsJsPath, 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox, { filename: 'assets/defs-data.js' });
  return sandbox.window.__HSG_DEFS_B64;
}

test('W6-S6-04: defs loader removes failed script on onerror and recovers cleanly on retry', async () => {
  const realB64 = readRealDefsB64();
  const injected = [];
  let attempt = 0;
  const { doc, win, head } = makeMockDefsEnv((node, w) => {
    attempt++;
    injected.push(node);
    if (attempt === 1) {
      queueMicrotask(() => node.dispatch('error'));
    } else {
      queueMicrotask(() => {
        w.__HSG_DEFS_B64 = realB64;
        node.dispatch('load');
      });
    }
  });

  const defs = createDefsController({ document: doc, window: win });
  await assert.rejects(() => defs.ensureLoaded(), /Failed to load assets\/defs-data\.js/);
  assert.equal(defs.isReady(), false, 'not ready after failed load');
  assert.equal(head.children.length, 0, 'failed <script data-hsg-defs="1"> removed from document.head');
  assert.equal(doc.querySelector('script[data-hsg-defs="1"]'), null, 'no stale errored script left behind');

  const res = await defs.ensureLoaded();
  assert.ok(res.count >= 50000, `retry loaded full definitions (${res.count})`);
  assert.equal(attempt, 2, 'retry injected a fresh script element');
  assert.notStrictEqual(injected[0], injected[1], 'second attempt created a new script node');
  assert.equal(head.children.length, 1, 'successful script node remains mounted');
  assert.equal(defs.isReady(), true);
  assert.equal(defs.getError(), null);

  const quartz = defs.lookup('QUARTZ');
  assert.ok(quartz && quartz.senses.length >= 1, 'lookup("QUARTZ") resolves after retry');
  assert.ok(
    quartz.senses.some((s) => /mineral|crystal|silica|silicon/i.test(s.gloss)),
    `lookup("QUARTZ") returns its mineral gloss (got: ${quartz.senses.map((s) => s.gloss).join(' | ')})`,
  );
});

test('W6-S6-04 / CD-WF6-31: defs loader removes payload-less onload, preserves timed-out script for late hydration, and recovers on forceRetry', async () => {
  const realB64 = readRealDefsB64();
  let attempt = 0;
  const { doc, win, head } = makeMockDefsEnv((node, w) => {
    attempt++;
    if (attempt === 1) {
      // Fires onload without populating window.__HSG_DEFS_B64
      queueMicrotask(() => node.dispatch('load'));
    } else if (attempt === 2) {
      // Stalls indefinitely (never fires load or error) -> must reject via bounded settle timeout
    } else {
      queueMicrotask(() => {
        w.__HSG_DEFS_B64 = realB64;
        node.dispatch('load');
      });
    }
  });

  const defs = createDefsController({ document: doc, window: win, settleTimeoutMs: 35 });

  // Attempt 1: payload-less onload removes bad script node and recovers cleanly
  await assert.rejects(() => defs.ensureLoaded(), /loaded without window\.__HSG_DEFS_B64/);
  assert.equal(head.children.length, 0, 'payload-less script node removed');

  // Attempt 2: silent stall times out cleanly WITHOUT removing the in-flight script node (CD-WF6-31)
  await assert.rejects(() => defs.ensureLoaded(), /Timed out loading assets\/defs-data\.js/);
  assert.equal(head.children.length, 1, 'timed-out script node remains mounted so late arrival can hydrate');

  // Attempt 3: explicit forceRetry replaces the stalled script node and succeeds cleanly
  await defs.ensureLoaded({ forceRetry: true });
  assert.equal(attempt, 3);
  assert.equal(defs.isReady(), true);
  assert.ok(defs.lookup('QUARTZ')?.senses?.length >= 1);
});

test('W7-B02 (W6-P-N01 / CD-WF6-31): default timeout >= 12000ms and late-arriving defs-data.js hydrates automatically via live onload + onReady', async () => {
  const realB64 = readRealDefsB64();
  const { doc: defaultDoc, win: defaultWin } = makeMockDefsEnv(() => {});
  const defaultDefs = createDefsController({ document: defaultDoc, window: defaultWin });
  assert.ok(
    defaultDefs.getTimeoutMs() >= 12000,
    `Default settleTimeoutMs must be >= 12000 ms for 1.86 MB defs-data.js (got ${defaultDefs.getTimeoutMs()})`,
  );

  let injectedNode = null;
  let injectedWin = null;
  const { doc, win, head } = makeMockDefsEnv((node, w) => {
    injectedNode = node;
    injectedWin = w;
    // Deliberately stall past settleTimeoutMs, then arrive late after timeout
  });

  const defs = createDefsController({ document: doc, window: win, settleTimeoutMs: 30 });
  let readyCalls = 0;
  let readyCount = 0;
  const unsub = defs.onReady((res) => {
    readyCalls++;
    readyCount = res.count;
  });

  await assert.rejects(() => defs.ensureLoaded(), /Timed out loading assets\/defs-data\.js/);
  assert.equal(defs.isReady(), false, 'not ready immediately after timeout');
  assert.ok(defs.getError(), 'timeout error recorded until late hydration arrives');
  assert.equal(head.children.length, 1, 'CD-WF6-31: script node must NOT be removed on timeout');
  assert.equal(typeof injectedNode.onload, 'function', 'CD-WF6-31: script onload must remain live after timeout');

  // Simulate assets/defs-data.js finishing moments after timeout
  const hydrated = new Promise((resolve) => {
    defs.onReady((res) => resolve(res));
  });
  injectedWin.__HSG_DEFS_B64 = realB64;
  injectedNode.dispatch('load');
  const res = await hydrated;

  unsub();
  assert.equal(readyCalls, 1, 'onReady listener fired once upon late hydration');
  assert.ok(readyCount >= 50000 && res.count >= 50000, `late hydration decoded full definitions (${res.count})`);
  assert.equal(defs.isReady(), true, 'defs.isReady() flips true after late hydration');
  assert.equal(defs.getError(), null, 'loadError cleared after late hydration');
  const quartz = defs.lookup('QUARTZ');
  assert.ok(
    quartz && quartz.senses.some((s) => /mineral|crystal|silica|silicon/i.test(s.gloss)),
    `late hydration resolves QUARTZ mineral gloss (got: ${quartz?.senses?.map((s) => s.gloss).join(' | ')})`,
  );
});



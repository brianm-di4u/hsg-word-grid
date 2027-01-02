// W3-B11 (W6-S3-07) Face-Degree & Quarter-Turn Persistence + Legacy Seed Recovery Node Suite.
// Covers qs-s3-orientation:
// 1. 200 seeds per size (4x4 & 5x5 = 400 trays) survive sanitizeSave with 0/400 degree mutations
//    and separate quarter-turn (0..3) retention; damaged modulo-4 legacy arrays recover 400/400
//    unambiguously from matching seed + faces; unmatchable damaged arrays use safe upright fallback.
// 2. Seed 42 (4x4 & 5x5) across Random, Auto, and Aligned and all 4 quarter turns preserves exact
//    degrees (first four Random seed 42 angles = 180,90,180,180), quarter turn, faces, Q & ambiguous
//    underline flags, claimed paths, ARIA cell mapping, and user preferences across reload.
// 3. Paused Daily Dig retains both validated face degrees and quarter turn (quarter 1 stays 1) across
//    fresh-controller resume (including S06 -> openSluice, continueGame, and legacy checkpoints).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import * as boardApi from '../src/js/board.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createStorageManager, sanitizeSave, SAVE_STORAGE_KEY } from '../src/js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const DEC12 = '2026-12-12';
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

function makeMemoryBackend(initialSave = null) {
  const map = new Map();
  if (initialSave !== null) map.set(SAVE_STORAGE_KEY, JSON.stringify(initialSave));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    readJson() { const r = map.get(SAVE_STORAGE_KEY); return r ? JSON.parse(r) : null; },
    writeJson(o) { map.set(SAVE_STORAGE_KEY, JSON.stringify(o)); },
  };
}

function makeMockCanvas(w = 336, h = 336) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
    rect: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    drawImage: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t || '').length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
  };
  return {
    width: w, height: h, style: {},
    getContext: (kind) => (kind === '2d' ? ctx : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }),
    addEventListener: noop, removeEventListener: noop,
  };
}

function makeEnv(clk) {
  const byId = new Map();
  const docListeners = new Map();
  const mkEl = (tag = 'div', id = '') => {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    const el = {
      tagName: tag.toUpperCase(), id, textContent: '', value: '', disabled: false,
      children: [], parentElement: null, isConnected: true,
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); },
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      replaceChildren(...cs) { el.children = []; cs.forEach((c) => el.appendChild(c)); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return true;
      },
      click(extra = {}) { return el.dispatchEvent({ type: 'click', detail: 1, ...extra }); },
      focus() { doc.activeElement = el; },
      contains(other) { let cur = other; while (cur) { if (cur === el) return true; cur = cur.parentElement; } return false; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 44, right: 120, bottom: 44 }),
    };
    if (id) byId.set(id, el);
    return el;
  };
  const rootEl = mkEl('html');
  const bodyEl = mkEl('body');
  const doc = {
    documentElement: rootEl, body: bodyEl, activeElement: bodyEl, hidden: false,
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return mkEl(tag); },
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { target: doc.activeElement || bodyEl, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return true;
    },
    querySelectorAll() { return []; },
  };
  for (const id of [
    'app', 'screen-title', 'screen-workbench', 'screen-boot', 'title-modes',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip',
    'title-specimen-peek', 'title-specimen-peek-text', 'btn-continue-game', 'continue-cta-main', 'continue-cta-meta',
    'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-more-modes',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'practice-mark', 'nk06-classic-plate',
    'hud-clock', 'hud-score', 'hud-words', 'rank-meter-fill', 'rank-meter-label', 'btn-glint', 'glint-count',
    'btn-finish-assay', 'aria-grid-mount', 'sr-live-polite', 'sr-live-assertive', 'tray-wrap', 'sluice-canvas',
    'veil-prestart', 's06-mode-tag', 's06-date-badge', 's06-resume-info', 's06-daily-notice', 'btn-s06-latch',
    'btn-s06-latch-label', 'btn-s06-back', 'btn-s06-classic', 'veil-paused', 'btn-pause-resume-rail',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-restart', 'btn-pause-quit', 'pause-save-status', 'pause-save-status-text',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label', 'assay-s11-score',
    'assay-best-note', 'assay-mode-badge', 'assay-heading', 'btn-assay-toggle', 'btn-assay-title',
    'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily', 'desktop-ledger-list', 'desktop-ledger-count',
  ]) {
    mkEl(id.startsWith('btn-') ? 'button' : 'div', id);
  }
  const winListeners = new Map();
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/', search: '?quality=25d' },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); return true; },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  };
  return { doc, win, byId };
}

function makeCtrl(dict, backend, epochMs = DEC12_NOON) {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: epochMs });
  const env = makeEnv(clk);
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    rendererType: 'canvas2d', syncBoot: true, deferRenderer: false,
  });
  return { ctrl, clk, env };
}

test('W6-S3-07 (400-seed sweep): sanitizeSave preserves all 200x2 degree arrays & quarter turns; legacy modulo-4 arrays recover 400/400 from seed+faces', async () => {
  const dict = await getDict();
  assert.equal(typeof boardApi.isValidCubeOrientations, 'function', 'board exports isValidCubeOrientations');
  assert.equal(typeof boardApi.recoverCubeOrientationsFromSeed, 'function', 'board exports recoverCubeOrientationsFromSeed');

  for (const gridSize of [4, 5]) {
    let exactPreserved = 0;
    let legacyRecovered = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const b = boardApi.generateBoard(dict, CUBES_JSON, {
        seed, gridSize, ruleset: 'quartz', specimens: SPECIMENS_JSON, requireSpecimen: true,
      });
      const rot = seed % 4;
      const sanitized = sanitizeSave({
        schemaVersion: 1,
        activeRun: {
          mode: 'solo', ruleset: 'quartz', gridSize, durationSec: 180,
          boardSeed: b.baseSeed, orientationMode: 'random',
          faces: b.faces, cubeOrientations: b.cubeOrientations, veinIndices: b.veinIndices,
          rotation: rot, remainingMs: 160000, elapsedMs: 20000, paused: true, lastSavedEpochMs: DEC12_NOON,
        },
      });
      assert.deepEqual(sanitized.activeRun.cubeOrientations, b.cubeOrientations, `${gridSize}x${gridSize} seed ${seed}: exact face degrees retained`);
      assert.equal(sanitized.activeRun.rotation, rot, `${gridSize}x${gridSize} seed ${seed}: separate quarter-turn retained`);
      exactPreserved++;

      // Damaged legacy modulo-4 sample (0/90/180/270 -> 0/2/0/2)
      const damagedMod4 = b.cubeOrientations.map((v) => ((v % 4) + 4) % 4);
      const dmgSan = sanitizeSave({
        schemaVersion: 1,
        activeRun: {
          mode: 'solo', ruleset: 'quartz', gridSize, durationSec: 180,
          boardSeed: b.baseSeed, orientationMode: 'random',
          faces: b.faces, cubeOrientations: damagedMod4, veinIndices: b.veinIndices,
          rotation: rot, remainingMs: 160000, elapsedMs: 20000, paused: true, lastSavedEpochMs: DEC12_NOON,
        },
      });
      if (damagedMod4.some((v) => v !== 0)) {
        assert.equal(dmgSan.activeRun.cubeOrientations, null, `${gridSize}x${gridSize} seed ${seed}: damaged modulo-4 array flagged null for recovery`);
      }
      const rec = boardApi.recoverCubeOrientationsFromSeed({
        faces: b.faces, gridSize, seed: b.baseSeed, cubeSets: CUBES_JSON,
      });
      assert.equal(rec.recovered, true, `${gridSize}x${gridSize} seed ${seed}: unambiguously recovered`);
      assert.deepEqual(rec.cubeOrientations, b.cubeOrientations, `${gridSize}x${gridSize} seed ${seed}: recovered degrees match generated board`);
      legacyRecovered++;
    }
    assert.equal(exactPreserved, 200, `${gridSize}x${gridSize}: 200/200 exact degrees preserved`);
    assert.equal(legacyRecovered, 200, `${gridSize}x${gridSize}: 200/200 damaged legacy arrays recovered`);
  }

  // Unmatchable custom faces fall back safely to all 0 deg without inventing random rotations
  const unmatchable = boardApi.recoverCubeOrientationsFromSeed({
    faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
    gridSize: 4, seed: 42, cubeSets: CUBES_JSON,
  });
  assert.equal(unmatchable.recovered, false);
  assert.deepEqual(unmatchable.cubeOrientations, new Array(16).fill(0));
});

test('W6-S3-07 (qs-s3-orientation): Seed 42 (4x4 & 5x5) across Random/Auto/Aligned & all 4 turns preserves degrees, baselines, paths, ARIA labels & preferences across reload', async () => {
  const dict = await getDict();

  // Check Q vs ambiguous baseline flags explicitly
  assert.equal(boardApi.needsOrientationUnderline('Qu', 'random'), false, 'Qu never gets orientation baseline in Random');
  for (const ch of ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X']) {
    assert.equal(boardApi.needsOrientationUnderline(ch, 'random'), true, `${ch} gets orientation baseline in Random`);
    assert.equal(boardApi.needsOrientationUnderline(ch, 'aligned'), false, `${ch} has no orientation baseline in Aligned`);
  }

  for (const gridSize of [4, 5]) {
    for (const pref of ['random', 'auto', 'aligned']) {
      for (const targetRot of [0, 1, 2, 3]) {
        const backend = makeMemoryBackend();
        const mgr = createStorageManager({ backend, eventTarget: null, nowEpoch: () => DEC12_NOON });
        mgr.load();
        mgr.updateSettings({ cubeOrientation: pref });

        let beforeSnapshot;
        let sampleWord;
        let samplePath;
        let ariaBefore;
        const c1 = makeCtrl(dict, backend, DEC12_NOON);
        try {
          c1.ctrl.hooks.act('startSolo', { seed: 42, gridSize, durationSec: 180, ruleset: 'quartz', skipVeil: true });
          for (let k = 0; k < targetRot; k++) {
            c1.ctrl.hooks.act('rotate', 1);
            c1.ctrl.hooks.step(300);
          }
          const st1 = c1.ctrl.getState();
          assert.equal(st1.rotation, targetRot);
          if (gridSize === 4) {
            assert.deepEqual(st1.cubeOrientations.slice(0, 4), [180, 90, 180, 180], `4x4 seed 42 pref=${pref} rot=${targetRot}: initial first 4 angles are 180,90,180,180`);
          }
          // Pick a valid 3+/4+ word on the board and verify tracing works before save
          const gen = boardApi.generateBoard(dict, CUBES_JSON, { seed: 42, gridSize, ruleset: 'quartz', specimens: SPECIMENS_JSON, requireSpecimen: true });
          const firstEntry = [...gen.solved.words.values()].find((e) => e.isCommon);
          sampleWord = firstEntry.word;
          samplePath = [...firstEntry.bestPath];
          const secondEntry = [...gen.solved.words.values()].find((e) => e.isCommon && e.word !== sampleWord);

          c1.ctrl.hooks.act('tracePath', { path: samplePath, submit: true });
          const afterClaim = c1.ctrl.getState();
          assert.equal(afterClaim.foundWords.includes(sampleWord), true);

          beforeSnapshot = {
            cubeOrientations: [...afterClaim.cubeOrientations],
            cubeAngles: [...afterClaim.cubeAngles],
            orientationMode: afterClaim.orientationMode,
            rotation: afterClaim.rotation,
            faces: [...afterClaim.faces],
            score: afterClaim.score,
            claimedPaths: JSON.parse(JSON.stringify(afterClaim.claimedPaths)),
            secondWord: secondEntry.word,
            secondPath: [...secondEntry.bestPath],
          };
          ariaBefore = c1.env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').map((n) => n.getAttribute('aria-label'));

          c1.ctrl.hooks.act('pause');
          c1.env.byId.get('btn-pause-save-exit').click();
        } finally {
          c1.ctrl.destroy();
        }

        // Reload on fresh controller & Continue
        const c2 = makeCtrl(dict, backend, DEC12_NOON + 5000);
        try {
          c2.ctrl.hooks.act('continueGame');
          const st2 = c2.ctrl.getState();
          assert.equal(st2.screen, 'S07_ACTIVE_PLAY');
          assert.equal(st2.rotation, beforeSnapshot.rotation, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: quarter preserved`);
          assert.deepEqual(st2.cubeOrientations, beforeSnapshot.cubeOrientations, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: exact face degrees preserved`);
          assert.deepEqual(st2.cubeAngles, beforeSnapshot.cubeAngles, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: exact effective angles preserved`);
          assert.equal(st2.orientationMode, beforeSnapshot.orientationMode, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: orientationMode preserved`);
          assert.deepEqual(st2.faces, beforeSnapshot.faces, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: faces preserved`);
          assert.deepEqual(st2.claimedPaths, beforeSnapshot.claimedPaths, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: claimedPaths preserved`);
          assert.equal(backend.readJson().settings.cubeOrientation, pref, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: user preference preserved`);

          const ariaAfter = c2.env.byId.get('aria-grid-mount').querySelectorAll('[role="gridcell"]').map((n) => n.getAttribute('aria-label'));
          assert.deepEqual(ariaAfter, ariaBefore, `${gridSize}x${gridSize} ${pref} rot=${targetRot}: accessible gridcell labels identical after reload`);

          // Select another word on the same tray after reload
          c2.ctrl.hooks.act('tracePath', { path: beforeSnapshot.secondPath, submit: true });
          assert.equal(c2.ctrl.getState().foundWords.includes(beforeSnapshot.secondWord), true);
        } finally {
          c2.ctrl.destroy();
        }
      }
    }
  }
});

test('W6-S3-07 (paused Daily & damaged legacy recovery): Daily quarter 1 + face degrees survive reload, and damaged legacy seed 42 recovers [180,90,180,180]', async () => {
  const dict = await getDict();

  // 1. Paused Daily turned CW to quarter 1, advanced 500 ms, paused & resumed on fresh controller
  const dailyBackend = makeMemoryBackend();
  let expectedDailyAngles;
  let expectedDailyOrientations;
  const d1 = makeCtrl(dict, dailyBackend, DEC12_NOON);
  try {
    d1.ctrl.hooks.act('startDaily', { dateStr: DEC12, ruleset: 'quartz', openSluice: true, skipVeil: true });
    d1.ctrl.hooks.act('rotate', 1);
    d1.ctrl.hooks.step(500);
    d1.ctrl.hooks.act('tracePath', { path: [0, 1, 2], submit: true }); // LAP
    const stBefore = d1.ctrl.getState();
    assert.equal(stBefore.rotation, 1, 'Daily turned to quarter 1');
    expectedDailyOrientations = [...stBefore.cubeOrientations];
    expectedDailyAngles = [...stBefore.cubeAngles];
    d1.ctrl.hooks.act('pause');
    d1.env.byId.get('btn-pause-daily-save').click();

    const rawCp = dailyBackend.readJson().dailyInProgress;
    assert.equal(rawCp.rotation, 1, 'dailyInProgress persists separate quarter turn = 1');
    assert.deepEqual(rawCp.cubeOrientations, expectedDailyOrientations, 'dailyInProgress persists validated face degrees');
  } finally {
    d1.ctrl.destroy();
  }

  // Fresh controller resumes via Continue -> S06 -> Latch (full UI path!)
  const d2 = makeCtrl(dict, dailyBackend, DEC12_NOON + 10000);
  try {
    d2.ctrl.hooks.act('continueGame');
    assert.equal(d2.ctrl.getState().screen, 'S06_PRE_START_VEILED');
    d2.ctrl.hooks.act('openSluice', { skipVeil: true });
    const stAfter = d2.ctrl.getState();
    assert.equal(stAfter.screen, 'S07_ACTIVE_PLAY');
    assert.equal(stAfter.rotation, 1, 'Daily quarter 1 remains 1 after reload & S06 resume');
    assert.deepEqual(stAfter.cubeOrientations, expectedDailyOrientations, 'Daily exact face degrees restored');
    assert.deepEqual(stAfter.cubeAngles, expectedDailyAngles, 'Daily exact effective angles restored');
    assert.deepEqual(stAfter.foundWords, ['LAP'], 'Daily claimed word LAP preserved');
  } finally {
    d2.ctrl.destroy();
  }

  // 2. Damaged legacy Solo seed 42 (modulo-4 [0,2,0,0,...] AND resaved all-zeros) recover [180,90,180,180]
  const gen42 = boardApi.generateBoard(dict, CUBES_JSON, {
    seed: 42, gridSize: 4, ruleset: 'quartz', specimens: SPECIMENS_JSON, requireSpecimen: true,
  });
  const firstWord = [...gen42.solved.words.values()].find((e) => e.isCommon);
  const mod4Legacy = gen42.cubeOrientations.map((v) => ((v % 4) + 4) % 4);
  assert.deepEqual(mod4Legacy.slice(0, 4), [0, 2, 0, 0]);

  for (const [label, brokenArr] of [
    ['modulo4_legacy', mod4Legacy],
    ['resaved_all_zeros_legacy', new Array(16).fill(0)],
  ]) {
    const legBackend = makeMemoryBackend({
      schemaVersion: 1,
      settings: { cubeOrientation: 'random' },
      activeRun: {
        mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180,
        boardSeed: gen42.baseSeed, orientationMode: 'random',
        faces: gen42.faces, cubeOrientations: brokenArr, veinIndices: gen42.veinIndices,
        rotation: 2,
        claimedPaths: [{ word: firstWord.word, path: firstWord.bestPath }],
        foundWords: [firstWord.word],
        remainingMs: 150000, elapsedMs: 30000, paused: true, lastSavedEpochMs: DEC12_NOON,
      },
    });
    const lc = makeCtrl(dict, legBackend, DEC12_NOON + 5000);
    try {
      lc.ctrl.hooks.act('continueGame');
      const st = lc.ctrl.getState();
      assert.deepEqual(st.cubeOrientations.slice(0, 4), [180, 90, 180, 180], `${label}: recovers seed 42 first four angles 180,90,180,180`);
      assert.deepEqual(st.cubeOrientations, gen42.cubeOrientations, `${label}: recovers all 16 angles`);
      assert.equal(st.rotation, 2, `${label}: preserves quarter turn 2`);
      assert.deepEqual(st.foundWords, [firstWord.word], `${label}: preserves claimed path`);
      assert.equal(legBackend.readJson().settings.cubeOrientation, 'random', `${label}: preserves preference`);
    } finally {
      lc.ctrl.destroy();
    }
  }
});

test('W7-B03 (W6-P-N02 / CD-WF6-33): Continue, Daily resume, Mute, Pause->Resume & external_merge keep controller/renderer orientationMode in strict parity', async () => {
  const dict = await getDict();

  // 1. Solo 4x4 under Auto (random) -> Save & Exit -> Title sets Aligned -> Continue -> Mute -> Pause/Resume -> external_merge
  const backend = makeMemoryBackend();
  const c1 = makeCtrl(dict, backend, DEC12_NOON);
  try {
    c1.ctrl.hooks.act('startSolo', { seed: 42, gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
    assert.equal(c1.ctrl.getState().cubeOrientationMode, 'random', 'initial Solo 4x4 under Auto is random');
    assert.equal(c1.ctrl.getRenderStats().orientationMode, 'random', 'initial renderer orientationMode is random');
    assert.ok(c1.ctrl.getState().cubeAngles.some((deg) => deg !== 0), 'initial Random tray has non-zero cubeAngles');

    c1.ctrl.hooks.act('pause');
    c1.env.byId.get('btn-pause-save-exit').click();
    assert.equal(c1.ctrl.getState().screen, 'S02_TITLE_BENCH', 'returned to Title after Save & Exit');

    // Change explicit Cube Letter Orientation preference to Aligned on Title, then Continue Game
    c1.ctrl.hooks.act('setCubeOrientation', 'aligned');
    c1.ctrl.hooks.act('continueGame');

    const assertParity = (expected, stepLabel) => {
      const st = c1.ctrl.getState();
      const rs = c1.ctrl.getRenderStats();
      assert.equal(st.cubeOrientationMode, expected, `${stepLabel}: controller cubeOrientationMode === ${expected}`);
      assert.equal(rs.orientationMode, expected, `${stepLabel}: renderer orientationMode === ${expected}`);
      assert.equal(st.cubeOrientationMode, rs.orientationMode, `${stepLabel}: controller/renderer strict parity`);
      if (expected === 'aligned') {
        assert.ok(st.cubeAngles.every((deg) => deg === 0), `${stepLabel}: aligned cubeAngles are all 0 deg`);
        assert.ok(st.cubeOrientationUnderlines.every((u) => u === false), `${stepLabel}: aligned underlines are all false`);
      } else {
        assert.ok(st.cubeAngles.some((deg) => deg !== 0), `${stepLabel}: random cubeAngles include non-zero angles`);
      }
    };

    assertParity('aligned', 'immediately after Continue Game with explicit Aligned');

    // Toggle Mute on/off (triggers syncSettingsUi) -> zero split-brain divergence
    c1.ctrl.hooks.act('setMute', true);
    assertParity('aligned', 'after Mute ON');
    c1.ctrl.hooks.act('setMute', false);
    assertParity('aligned', 'after Mute OFF');

    // Pause -> Resume (triggers syncSettingsUi) -> zero split-brain divergence
    c1.ctrl.hooks.act('pause');
    assertParity('aligned', 'while Paused');
    c1.ctrl.hooks.act('resume');
    assertParity('aligned', 'after Pause -> Resume');

    // Two-tab external_merge changing cubeOrientation -> random -> aligned -> auto
    const dispatchRemoteOrient = (nextPref) => {
      const snap = backend.readJson() || c1.ctrl.storage.getState();
      const remote = JSON.parse(JSON.stringify(snap));
      remote.settings = { ...(remote.settings || {}), cubeOrientation: nextPref };
      backend.writeJson(remote);
      c1.env.win.dispatchEvent({ type: 'storage', key: SAVE_STORAGE_KEY, newValue: JSON.stringify(remote) });
    };

    dispatchRemoteOrient('random');
    assertParity('random', 'after two-tab external_merge -> random');

    dispatchRemoteOrient('aligned');
    assertParity('aligned', 'after two-tab external_merge -> aligned');

    dispatchRemoteOrient('auto');
    assertParity('random', 'after two-tab external_merge -> auto (Solo 4x4 resolves random)');
  } finally {
    c1.ctrl.destroy();
  }

  // 2. Under Auto, resuming a saved run with ar.orientationMode='aligned' preserves 'aligned' across Continue, Mute & Pause->Resume
  //    (proves syncSettingsUi() is pure DOM-sync and never mutates R.orientationMode).
  const gen42 = boardApi.generateBoard(dict, CUBES_JSON, {
    seed: 42, gridSize: 4, ruleset: 'quartz', specimens: SPECIMENS_JSON, requireSpecimen: true,
  });
  const autoSavedBackend = makeMemoryBackend({
    schemaVersion: 1,
    settings: { cubeOrientation: 'auto' },
    activeRun: {
      mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180,
      boardSeed: gen42.baseSeed, orientationMode: 'aligned', orientationUnit: 'deg',
      faces: gen42.faces, cubeOrientations: gen42.cubeOrientations, veinIndices: gen42.veinIndices,
      rotation: 0, remainingMs: 150000, elapsedMs: 30000, paused: true, lastSavedEpochMs: DEC12_NOON,
    },
  });
  const c2 = makeCtrl(dict, autoSavedBackend, DEC12_NOON + 5000);
  try {
    c2.ctrl.hooks.act('continueGame');
    assert.equal(c2.ctrl.getState().cubeOrientationMode, 'aligned', 'Auto preserves saved ar.orientationMode=aligned on Continue');
    assert.equal(c2.ctrl.getRenderStats().orientationMode, 'aligned', 'renderer matches saved ar.orientationMode=aligned on Continue');

    c2.ctrl.hooks.act('setMute', true);
    assert.equal(c2.ctrl.getState().cubeOrientationMode, 'aligned', 'Mute ON does not mutate R.orientationMode via syncSettingsUi()');
    assert.equal(c2.ctrl.getRenderStats().orientationMode, 'aligned', 'renderer stays aligned after Mute ON');

    c2.ctrl.hooks.act('pause');
    c2.ctrl.hooks.act('resume');
    assert.equal(c2.ctrl.getState().cubeOrientationMode, 'aligned', 'Pause->Resume keeps saved ar.orientationMode=aligned');
    assert.equal(c2.ctrl.getRenderStats().orientationMode, 'aligned', 'renderer stays aligned after Pause->Resume');
  } finally {
    c2.ctrl.destroy();
  }

  // 3. Daily Dig resume honors explicit Aligned preference over saved dailyInProgress.orientationMode='random'
  const dailyBackend = makeMemoryBackend();
  const d1 = makeCtrl(dict, dailyBackend, DEC12_NOON);
  try {
    d1.ctrl.hooks.act('startDaily', { dateStr: DEC12, ruleset: 'quartz', openSluice: true, skipVeil: true });
    assert.equal(d1.ctrl.getState().cubeOrientationMode, 'random');
    d1.ctrl.hooks.act('pause');
    d1.env.byId.get('btn-pause-daily-save').click();
    assert.equal(dailyBackend.readJson().dailyInProgress.orientationMode, 'random');
  } finally {
    d1.ctrl.destroy();
  }

  const d2 = makeCtrl(dict, dailyBackend, DEC12_NOON + 10000);
  try {
    d2.ctrl.hooks.act('setCubeOrientation', 'aligned');
    d2.ctrl.hooks.act('continueGame');
    assert.equal(d2.ctrl.getState().screen, 'S06_PRE_START_VEILED');
    d2.ctrl.hooks.act('openSluice', { skipVeil: true });
    assert.equal(d2.ctrl.getState().cubeOrientationMode, 'aligned', 'Daily resume honors explicit Aligned preference');
    assert.equal(d2.ctrl.getRenderStats().orientationMode, 'aligned', 'Daily resume renderer matches explicit Aligned preference');
  } finally {
    d2.ctrl.destroy();
  }
});


// W3-B11 (W6-P-N01) Overnight Recovery & Shared Claim Validation Node Suite.
// Covers qs6p-overnight-words & qs6p-overnight-exact-path:
// 1. Shared pure validation & scoring step across commitWord, mountRound, and finalizeStaleDaily.
// 2. 2026-12-12 Quartz checkpoint with LAP [0,1,2] + malformed LAPO [0,1,2,3] (and legacy word-only)
//    settles LAP (1 pt, 1 word) once, isolates LAPO (0 pts/words/bonus/progress), keeps separate Solo
//    intact, never repeats career rewards, suppresses sharing on uncertain records, and prevents
//    second finalize or official replay across both reloads and rulesets.
// 3. Valid explicit lower-value path keeps exact route & value; invalid explicit path (non-adjacent,
//    wrong spelling, or out-of-bounds) cannot upgrade to a richer route; legitimate legacy word-only
//    save still restores once; Classic uses 1x; once-per-card +5 Specimen cap holds.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildSpecimenWordMap, generateDailyBoard } from '../src/js/board.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict, has as dictHas } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import * as scoring from '../src/js/scoring.js';
import { finalScore } from '../src/js/scores.js';
import { createStorageManager, SAVE_STORAGE_KEY } from '../src/js/storage.js';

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
const DEC13 = '2026-12-13';
const DEC30 = '2026-12-30';
const DEC31 = '2026-12-31';
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
const DEC13_NOON = new Date(2026, 11, 13, 12, 0, 0, 0).getTime();
const DEC30_NOON = new Date(2026, 11, 30, 12, 0, 0, 0).getTime();
const DEC31_NOON = new Date(2026, 11, 31, 12, 0, 0, 0).getTime();

const SOLO_FIXTURE = Object.freeze({
  mode: 'solo',
  ruleset: 'quartz',
  gridSize: 4,
  durationSec: 180,
  boardSeed: 404,
  orientationMode: 'random',
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  rotation: 1,
  claimedPaths: [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }],
  foundWords: ['QUARTZ'],
  remainingMs: 145000,
  elapsedMs: 35000,
  paused: true,
  lastSavedEpochMs: DEC12_NOON,
});

function makeMemoryBackend(initialSave = null) {
  const map = new Map();
  if (initialSave !== null) map.set(SAVE_STORAGE_KEY, JSON.stringify(initialSave));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    readJson() {
      const r = map.get(SAVE_STORAGE_KEY);
      return r ? JSON.parse(r) : null;
    },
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
      querySelector() { return null; },
      querySelectorAll() { return []; },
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
    'btn-high-scores', 'btn-drawer-scores', 'link-high-scores', 'btn-share-score', 'share-score-value',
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
  byId.get('btn-share-score').hidden = true;
  byId.get('btn-high-scores').hidden = true;

  const winListeners = new Map();
  const parentMessages = [];
  const parentMock = {
    postMessage(msg, targetOrigin) {
      parentMessages.push({ msg, targetOrigin });
    },
  };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/', search: '?quality=25d' },
    parent: parentMock,
    crypto: globalThis.crypto,
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  };
  const sendParentReady = () => {
    win.dispatchEvent({
      type: 'message',
      source: parentMock,
      origin: 'http://localhost',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
    });
  };
  return { doc, win, byId, parentMessages, sendParentReady };
}

function makeCtrl(dict, backend, epochMs) {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: epochMs });
  const env = makeEnv(clk);
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    rendererType: 'canvas2d', syncBoot: true, deferRenderer: false,
  });
  env.sendParentReady();
  return { ctrl, clk, env };
}

function buildDec12Save({ dailyInProgress, includeSolo = true }) {
  return {
    schemaVersion: 1,
    daily_official: {},
    daily_classic: {},
    dailyStreak: { current: 0, best: 0, lastOfficialDate: null },
    dailyInProgress,
    activeRun: includeSolo ? { ...SOLO_FIXTURE } : null,
    career: { longestWord: 'LAP', bestBridgeScore: 0, totalWords: 1 },
    specimens: {},
    onboarding: { roundsCompleted: 0 },
  };
}

test('W6-P-N01 (shared pure helper): scoring exports validateAndScorePath & recoverSavedClaims enforcing dict, path, exact route, and legacy limits', async () => {
  const dict = await getDict();
  const specMap = buildSpecimenWordMap(SPECIMENS_JSON);
  assert.equal(typeof scoring.validateAndScorePath, 'function', 'scoring exports validateAndScorePath');
  assert.equal(typeof scoring.recoverSavedClaims, 'function', 'scoring exports recoverSavedClaims');

  const b12 = generateDailyBoard(dict, CUBES_JSON, DEC12, { ruleset: 'quartz', specimens: SPECIMENS_JSON });
  assert.equal(b12.faces.slice(0, 4).join(''), 'LAPO', '2026-12-12 top row is L A P O');
  assert.equal(dictHas(dict, 'LAP'), true);
  assert.equal(dictHas(dict, 'LAPO'), false);

  const ok = scoring.validateAndScorePath({
    board: b12, path: [0, 1, 2], gridSize: 4, ruleset: 'quartz', dict, specimenMap: specMap,
  });
  assert.equal(ok.accepted, true);
  assert.equal(ok.score.word, 'LAP');
  assert.equal(ok.score.totalPoints, 1);

  const badDict = scoring.validateAndScorePath({
    board: b12, path: [0, 1, 2, 3], gridSize: 4, ruleset: 'quartz', dict, specimenMap: specMap,
  });
  assert.equal(badDict.accepted, false);
  assert.equal(badDict.reason, 'not_in_list');

  const rec = scoring.recoverSavedClaims({
    board: b12,
    claimedPaths: [{ word: 'LAP', path: [0, 1, 2] }, { word: 'LAPO', path: [0, 1, 2, 3] }],
    foundWords: ['LAP', 'LAPO'],
    gridSize: 4, ruleset: 'quartz', dict, specimenMap: specMap,
  });
  assert.equal(rec.claims.length, 1);
  assert.equal(rec.claims[0].word, 'LAP');
  assert.equal(rec.totalPoints, 1);
  assert.equal(rec.uncertain, true);
  assert.equal(rec.isolated.length, 1);
  assert.equal(rec.isolated[0].word, 'LAPO');
});

test('W6-P-N01 (qs6p-overnight-words): 2026-12-12 LAP+LAPO explicit & legacy overnight rollover, reload idempotence, same-day compare, Solo preservation & share suppression', async () => {
  const dict = await getDict();

  for (const variant of ['explicit_damaged', 'legacy_word_only', 'clean_control']) {
    const cpPayload = variant === 'explicit_damaged'
      ? {
          owner: 'owner-1',
          startDate: DEC12, ruleset: 'quartz', boardSeed: 'hsg-word-grid:daily:2026-12-12:v1',
          claimedPaths: [{ word: 'LAP', path: [0, 1, 2] }, { word: 'LAPO', path: [0, 1, 2, 3] }],
          foundWords: ['LAP', 'LAPO'],
          remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true,
        }
      : variant === 'legacy_word_only'
        ? {
            owner: 'owner-1',
            startDate: DEC12, ruleset: 'quartz', boardSeed: 'hsg-word-grid:daily:2026-12-12:v1',
            foundWords: ['LAP', 'LAPO'],
            remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true,
          }
        : {
            owner: 'owner-1',
            startDate: DEC12, ruleset: 'quartz', boardSeed: 'hsg-word-grid:daily:2026-12-12:v1',
            claimedPaths: [{ word: 'LAP', path: [0, 1, 2] }],
            foundWords: ['LAP'],
            remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true,
          };

    // 1. Overnight finalize on 2026-12-13, then reload AGAIN on 2026-12-13
    const backend = makeMemoryBackend(buildDec12Save({ dailyInProgress: cpPayload, includeSolo: true }));
    const r1 = makeCtrl(dict, backend, DEC13_NOON);
    try {
      const saved1 = backend.readJson();
      assert.equal(saved1.dailyInProgress, null, `${variant}: stale checkpoint cleared after finalize`);
      assert.ok(saved1.daily_official[DEC12], `${variant}: daily_official[2026-12-12] written`);
      assert.equal(saved1.daily_classic[DEC12], undefined, `${variant}: daily_classic[2026-12-12] remains absent`);
      assert.equal(saved1.daily_official[DEC12].score, 1, `${variant}: LAP earns 1 point once (LAPO=0)`);
      assert.equal(saved1.daily_official[DEC12].words, 1, `${variant}: exactly 1 valid word credited`);
      assert.equal(saved1.daily_official[DEC12].specimensFound, 0, `${variant}: 0 specimens`);
      assert.equal(Boolean(saved1.daily_official[DEC12].verificationUncertain), variant !== 'clean_control', `${variant}: uncertain flag matches damage state`);
      assert.deepEqual(saved1.dailyStreak, { current: 1, best: 1, lastOfficialDate: DEC12 }, `${variant}: streak incremented once`);
      assert.deepEqual(saved1.career, { longestWord: 'LAP', bestBridgeScore: 0, totalWords: 1 }, `${variant}: career not repeated or inflated by LAPO`);
      assert.deepEqual(saved1.specimens, {}, `${variant}: no specimen progress from LAPO`);
      assert.equal(saved1.onboarding.roundsCompleted, 1, `${variant}: roundsCompleted incremented once`);
      assert.ok(saved1.activeRun, `${variant}: separate saved Solo preserved`);
      assert.deepEqual(saved1.activeRun.claimedPaths, SOLO_FIXTURE.claimedPaths, `${variant}: Solo exact path preserved`);
      assert.equal(r1.env.parentMessages.filter((m) => m.msg.type === 'share').length, 0, `${variant}: zero share messages on rollover`);
    } finally {
      r1.ctrl.destroy();
    }

    const afterFirstReload = backend.readJson();

    // Second reload on 2026-12-13 -> strictly idempotent, no second finalize!
    const r2 = makeCtrl(dict, backend, DEC13_NOON + 60000);
    try {
      const saved2 = backend.readJson();
      assert.deepEqual(saved2.daily_official[DEC12], afterFirstReload.daily_official[DEC12], `${variant}: reload 2 does not alter finalized Daily`);
      assert.deepEqual(saved2.dailyStreak, afterFirstReload.dailyStreak, `${variant}: reload 2 does not re-increment streak`);
      assert.equal(saved2.onboarding.roundsCompleted, 1, `${variant}: reload 2 does not re-increment roundsCompleted`);
      assert.deepEqual(saved2.career, afterFirstReload.career, `${variant}: reload 2 preserves career`);
      assert.deepEqual(saved2.activeRun.claimedPaths, SOLO_FIXTURE.claimedPaths, `${variant}: reload 2 preserves Solo`);
      assert.equal(r2.env.parentMessages.filter((m) => m.msg.type === 'share').length, 0, `${variant}: zero share messages on reload 2`);

      // Attempt Practice and second ruleset (classic) on original date 2026-12-12
      r2.ctrl.hooks.act('startDaily', { dateStr: DEC12, ruleset: 'classic', openSluice: true, skipVeil: true });
      const stCls = r2.ctrl.getState();
      assert.equal(stCls.isPracticeDaily, true, `${variant}: second ruleset on spent date is Practice (Unranked)`);
      r2.ctrl.hooks.act('finishRound', { immediateAssay: true });
      const savedAfterCls = backend.readJson();
      assert.equal(savedAfterCls.daily_classic[DEC12], undefined, `${variant}: second ruleset never writes daily_classic`);
      assert.deepEqual(savedAfterCls.daily_official[DEC12], afterFirstReload.daily_official[DEC12], `${variant}: original official entry intact`);
      assert.equal(r2.env.byId.get('btn-share-score').hidden, true, `${variant}: Practice never enables Share Score`);
      assert.equal(r2.env.parentMessages.filter((m) => m.msg.type === 'share').length, 0, `${variant}: zero share messages after Practice`);
    } finally {
      r2.ctrl.destroy();
    }

    // 2. Compare to same-day restore on 2026-12-12 + finish
    const sameDayBackend = makeMemoryBackend(buildDec12Save({ dailyInProgress: cpPayload, includeSolo: true }));
    const sd = makeCtrl(dict, sameDayBackend, DEC12_NOON + 5000);
    try {
      sd.ctrl.hooks.act('startDaily', { dateStr: DEC12, openSluice: true, skipVeil: true });
      const st = sd.ctrl.getState();
      assert.equal(st.score, 1, `${variant} same-day: restored score === 1`);
      assert.deepEqual(st.foundWords, ['LAP'], `${variant} same-day: only valid LAP restored`);
      assert.deepEqual(st.claimedPaths, [{ word: 'LAP', path: [0, 1, 2], veinHits: 0, totalPoints: 1 }], `${variant} same-day: exact LAP path preserved`);

      sd.ctrl.hooks.act('finishRound', { immediateAssay: true });
      const done = sameDayBackend.readJson();
      assert.equal(done.daily_official[DEC12].score, 1, `${variant} same-day finish: score === 1`);
      assert.equal(done.daily_official[DEC12].words, 1, `${variant} same-day finish: words === 1`);
      assert.deepEqual(done.career, { longestWord: 'LAP', bestBridgeScore: 0, totalWords: 1 }, `${variant} same-day: no duplicate career credit`);

      const shareBtn = sd.env.byId.get('btn-share-score');
      if (variant === 'clean_control') {
        assert.equal(shareBtn.hidden, false, 'clean_control same-day finish allows Share Score');
      } else {
        assert.equal(shareBtn.hidden, true, `${variant} same-day finish suppresses Share Score on uncertain record`);
        shareBtn.click();
        assert.equal(sd.env.parentMessages.filter((m) => m.msg.type === 'share').length, 0, `${variant}: clicking hidden Share emits zero messages`);
      }
    } finally {
      sd.ctrl.destroy();
    }
  }
});

test('W6-P-N01 (qs6p-overnight-exact-path): valid explicit keeps route/value, damaged explicit cannot upgrade, legacy-only restores once, Classic 1x & once-per-card hold', async () => {
  const dict = await getDict();
  const specMap = buildSpecimenWordMap(SPECIMENS_JSON);
  const b12 = generateDailyBoard(dict, CUBES_JSON, DEC12, { ruleset: 'quartz', specimens: SPECIMENS_JSON });
  // LASH on 2026-12-12: [0,5,9,6] (0 veins -> 2 pts Quartz / 2 pts Classic) vs [0,5,10,6] (1 vein -> 4 pts Quartz / 2 pts Classic)
  const lowPath = [0, 5, 9, 6];
  const highPath = [0, 5, 10, 6];
  assert.equal(scoring.scoreWord({ faces: b12.faces, path: lowPath, gridSize: 4, veinIndices: b12.veinIndices, ruleset: 'quartz', specimenMap: specMap }).totalPoints, 2);
  assert.equal(scoring.scoreWord({ faces: b12.faces, path: highPath, gridSize: 4, veinIndices: b12.veinIndices, ruleset: 'quartz', specimenMap: specMap }).totalPoints, 4);

  for (const ruleset of ['quartz', 'classic']) {
    const bucket = ruleset === 'classic' ? 'daily_classic' : 'daily_official';
    const expectedLowPts = 2;
    const expectedLegacyPts = ruleset === 'classic' ? 2 : 4;

    const cases = [
      {
        name: 'valid_explicit_low',
        cp: { owner: 'o1', startDate: DEC12, ruleset, claimedPaths: [{ word: 'LASH', path: lowPath }], foundWords: ['LASH'], remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true },
        expectWords: 1, expectScore: expectedLowPts, expectPath: lowPath, expectUncertain: false,
      },
      {
        name: 'damaged_explicit_non_adjacent',
        cp: { owner: 'o2', startDate: DEC12, ruleset, claimedPaths: [{ word: 'LASH', path: [0, 15, 9, 6] }], foundWords: ['LASH'], remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true },
        expectWords: 0, expectScore: 0, expectPath: null, expectUncertain: true,
      },
      {
        name: 'damaged_explicit_wrong_spelling',
        cp: { owner: 'o3', startDate: DEC12, ruleset, claimedPaths: [{ word: 'LASH', path: [0, 1, 2, 3] }], foundWords: ['LASH'], remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true },
        expectWords: 0, expectScore: 0, expectPath: null, expectUncertain: true,
      },
      {
        name: 'damaged_explicit_oob_dropped_by_storage',
        cp: { owner: 'o4', startDate: DEC12, ruleset, claimedPaths: [{ word: 'LASH', path: [0, 99, 9, 6] }], foundWords: ['LASH'], remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true },
        expectWords: 0, expectScore: 0, expectPath: null, expectUncertain: true,
      },
      {
        name: 'legacy_word_only',
        cp: { owner: 'o5', startDate: DEC12, ruleset, foundWords: ['LASH'], remainingMs: 120000, lastSavedEpochMs: DEC12_NOON, paused: true },
        expectWords: 1, expectScore: expectedLegacyPts, expectPath: null, expectUncertain: false,
      },
    ];

    for (const tc of cases) {
      // Overnight finalize
      const beNight = makeMemoryBackend(buildDec12Save({ dailyInProgress: tc.cp, includeSolo: false }));
      const night = makeCtrl(dict, beNight, DEC13_NOON);
      try {
        const rec = beNight.readJson()[bucket][DEC12];
        assert.ok(rec, `${ruleset}/${tc.name} overnight: bucket ${bucket} written`);
        assert.equal(rec.words, tc.expectWords, `${ruleset}/${tc.name} overnight: words`);
        assert.equal(rec.score, tc.expectScore, `${ruleset}/${tc.name} overnight: score`);
        assert.equal(Boolean(rec.verificationUncertain), tc.expectUncertain, `${ruleset}/${tc.name} overnight: uncertain`);
      } finally {
        night.ctrl.destroy();
      }

      // Same-day resume
      const beDay = makeMemoryBackend(buildDec12Save({ dailyInProgress: tc.cp, includeSolo: false }));
      const day = makeCtrl(dict, beDay, DEC12_NOON + 4000);
      try {
        day.ctrl.hooks.act('startDaily', { dateStr: DEC12, ruleset, openSluice: true, skipVeil: true });
        const st = day.ctrl.getState();
        assert.equal(st.wordCount, tc.expectWords, `${ruleset}/${tc.name} resume: wordCount`);
        assert.equal(st.score, tc.expectScore, `${ruleset}/${tc.name} resume: score`);
        if (tc.expectPath) {
          assert.deepEqual(st.claimedPaths[0].path, tc.expectPath, `${ruleset}/${tc.name} resume: exact manual path kept`);
        }
        day.ctrl.hooks.act('finishRound', { immediateAssay: true });
        const fin = beDay.readJson()[bucket][DEC12];
        assert.equal(fin.score, tc.expectScore, `${ruleset}/${tc.name} resume finish: score`);
        assert.equal(day.env.byId.get('btn-share-score').hidden, tc.expectUncertain, `${ruleset}/${tc.name} resume finish: Share visibility`);
      } finally {
        day.ctrl.destroy();
      }
    }
  }

  // Once-per-card +5 Specimen bonus cap on 2026-12-30 (POUR + PURE both map to AR-TS-06)
  const b30 = generateDailyBoard(dict, CUBES_JSON, DEC30, { ruleset: 'quartz', specimens: SPECIMENS_JSON });
  const pourPath = b30.solved.words.get('POUR').bestPath;
  const purePath = b30.solved.words.get('PURE').bestPath;
  for (const ruleset of ['quartz', 'classic']) {
    const bucket = ruleset === 'classic' ? 'daily_classic' : 'daily_official';
    const aw = new Set();
    const s1 = scoring.scoreWord({ faces: b30.faces, path: pourPath, gridSize: 4, veinIndices: b30.veinIndices, ruleset, specimenMap: specMap, awardedSpecimenCards: aw });
    if (s1.specimenBonusAwarded) aw.add(s1.specimenCardId);
    const s2 = scoring.scoreWord({ faces: b30.faces, path: purePath, gridSize: 4, veinIndices: b30.veinIndices, ruleset, specimenMap: specMap, awardedSpecimenCards: aw });
    assert.equal(s1.specimenBonusAwarded, true, 'first AR-TS-06 word earns +5');
    assert.equal(s2.specimenBonusAwarded, false, 'second AR-TS-06 word earns +0');
    const expectedTotal = s1.totalPoints + s2.totalPoints;

    const cp30 = {
      owner: 'o30', startDate: DEC30, ruleset,
      claimedPaths: [{ word: 'POUR', path: pourPath }, { word: 'PURE', path: purePath }],
      foundWords: ['POUR', 'PURE'],
      remainingMs: 110000, lastSavedEpochMs: DEC30_NOON, paused: true,
    };
    const be30 = makeMemoryBackend(buildDec12Save({ dailyInProgress: cp30, includeSolo: false }));
    const ctrl30 = makeCtrl(dict, be30, DEC31_NOON);
    try {
      const rec = be30.readJson()[bucket][DEC30];
      assert.equal(rec.words, 2, `${ruleset} 2026-12-30: both POUR and PURE credited`);
      assert.equal(rec.specimensFound, 1, `${ruleset} 2026-12-30: once-per-card cap holds (1 card)`);
      assert.equal(rec.score, expectedTotal, `${ruleset} 2026-12-30: exact score with single +5 bonus`);
    } finally {
      ctrl30.ctrl.destroy();
    }
  }

  // Direct finalScore guard: verificationUncertain suppresses Share payload
  assert.equal(
    finalScore(
      { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: DEC12, active: false, synthetic: false, isPracticeDaily: false, score: 1, verificationUncertain: true },
      { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 1, ruleset: 'quartz', verificationUncertain: true } },
    ),
    null,
    'finalScore suppresses Share payload when verificationUncertain is true',
  );
});

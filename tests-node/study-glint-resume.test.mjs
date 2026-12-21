// W2-B06 (W1-P-N03 + merged W6-S3-08) Node Verification:
// Study (Relaxed) Glint charge counts (3 -> 2 -> 1 -> 0) persist numerically across reloads,
// Pause/Save & Exit, Android Back save, and two-tab merges; legacy null/missing/non-numeric/out-of-range
// saves normalize cleanly into 0..3 while preserving unrelated v1 progress and byte-identical v2 OD1 saves;
// active glint cue and collected words survive and Study never submits to hosted portal scores.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createBoardFromFaces } from '../src/js/board.js';
import {
  createStorageManager,
  mergeSaves,
  sanitizeSave,
  SAVE_STORAGE_KEY,
} from '../src/js/storage.js';
import { createGameController } from '../src/js/main.js';
import { formatSlot4Telemetry } from '../src/js/ui.js';
import { selectRelaxedGlintTarget } from '../src/js/scoring.js';
import { finalScore } from '../src/js/scores.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const CUBES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));

const STUDY_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

function makeBackend(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    setCalls: 0,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { this.setCalls++; map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    raw(k) { return map.get(k); },
  };
}

function makeFakeDom() {
  const byId = new Map();
  const makeNode = (tag = 'div', id = null) => {
    const attrs = new Map();
    const cls = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      id: id || '',
      children: [],
      parentNode: null,
      textContent: '',
      value: '',
      disabled: false,
      scrollTop: 0,
      scrollLeft: 0,
      scrollWidth: 100,
      clientWidth: 100,
      isConnected: true,
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
      },
      classList: {
        add(...xs) { for (const x of xs) if (x) cls.add(x); },
        remove(...xs) { for (const x of xs) cls.delete(x); },
        toggle(x, on) { if (on === undefined) { if (cls.has(x)) cls.delete(x); else cls.add(x); } else if (on) cls.add(x); else cls.delete(x); },
        contains(x) { return cls.has(x); },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') { node.id = String(v); byId.set(node.id, node); }
        if (k === 'hidden') node.hidden = true;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'hidden') node.hidden = false; },
      appendChild(c) {
        if (c.parentNode) {
          const i = c.parentNode.children.indexOf(c);
          if (i >= 0) c.parentNode.children.splice(i, 1);
        }
        c.parentNode = node;
        node.children.push(c);
        return c;
      },
      removeChild(c) {
        const i = node.children.indexOf(c);
        if (i >= 0) node.children.splice(i, 1);
        c.parentNode = null;
        return c;
      },
      replaceChildren(...xs) { node.children.length = 0; for (const c of xs) node.appendChild(c); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      click() { if (!node.disabled) node.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} }); },
      focus() { doc.activeElement = node; },
      blur() { if (doc.activeElement === node) doc.activeElement = doc.body; },
      scrollIntoView() {},
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 64, bottom: 44, width: 64, height: 44 }; },
      querySelector() { return null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
    };
    if (id) byId.set(id, node);
    return node;
  };
  const doc = {
    documentElement: makeNode('html'),
    body: makeNode('body'),
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeNode(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null, children: [] }),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  doc.activeElement = doc.body;
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'sluice-canvas', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'hud-timer-box', 'hud-timer-val',
    'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'hud-hourglass-card',
    'hud-hourglass-compact', 'hud-hourglass-desktop', 'hud-hourglass-label', 'hud-hourglass-time', 'hud-hourglass-pct',
    'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'rival-pip-img', 'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-pause',
    'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-continue-game', 'continue-cta-meta', 'back-note',
    'veil-prestart', 'veil-paused', 'pause-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-daily-save', 'btn-pause-daily-finish',
    'btn-pause-restart', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label',
    'assay-s11-score', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer',
    'assay-replay-bar', 'assay-next-dig', 'assay-word-list', 'assay-tabs', 'assay-heading',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'workbench-rail', 'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
  ];
  const makeCtx = () => {
    const noop = () => {};
    const grad = { addColorStop: noop };
    return {
      save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, transform: noop, setTransform: noop,
      beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
      rect: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
      drawImage: noop, fillText: noop, strokeText: noop, setLineDash: noop,
      measureText: (t) => ({ width: String(t || '').length * 10 }),
      createLinearGradient: () => grad, createRadialGradient: () => grad,
      globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
      lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
      imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
    };
  };
  for (const id of ids) {
    const tag = id === 'sluice-canvas' ? 'canvas' : id.startsWith('btn-') ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (tag === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
    doc.body.appendChild(n);
  }
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const n = origCreate(tag);
    if (String(tag).toLowerCase() === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
    return n;
  };
  const win = {
    innerWidth: 360,
    innerHeight: 560,
    devicePixelRatio: 1,
    location: { search: '?gl=0&art=0', protocol: 'http:' },
    history: {
      state: null,
      pushState(s) { this.state = s; },
      back() { this.state = null; },
    },
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  const createCanvas = (w = 336, h = 336) => {
    const n = makeNode('canvas');
    n.width = w; n.height = h; n.getContext = () => makeCtx();
    return n;
  };
  return { doc, win, byId, createCanvas };
}

let dict = null;
test.before(async () => {
  dict = await loadDict(DICT_B64);
});

test('W1-P-N03 wg-pros-glint-legacy: sanitizeSave and mergeSaves normalize legacy null, missing, non-numeric, out-of-range, and 0 glints while keeping OD1 v2 byte-identical', () => {
  const baseRun = {
    attemptId: 'study-1',
    mode: 'relaxed',
    ruleset: 'quartz',
    gridSize: 4,
    durationSec: 180,
    boardSeed: 42,
    faces: STUDY_FACES,
    veinIndices: [1, 10],
    claimedPaths: [{ word: 'PINE', path: [8, 9, 10, 11] }],
    foundWords: ['PINE'],
    remainingMs: null,
    elapsedMs: 12000,
    glintCube: 0,
    glintLen: 6,
    paused: true,
    lastSavedEpochMs: 1734000000000,
  };
  const validSave = {
    schemaVersion: 1,
    solo_quartz: { '4x4_180s': { bestScore: 145, bestRank: 'cathedral_point', gamesPlayed: 4, bestWords: 22 } },
    specimens: { 'AR-GQ-01': { count: 1, roots: ['QUARTZ'], seal: 'field_assayed' } },
    settings: { handedness: 'left', uiScale: 1.15 },
    activeRun: baseRun,
  };

  // Finite 0..3 preserved verbatim
  for (const n of [3, 2, 1, 0]) {
    const out = sanitizeSave({ ...validSave, activeRun: { ...baseRun, glintsLeft: n } });
    assert.equal(out.activeRun.glintsLeft, n, `finite glintsLeft=${n} preserved`);
    assert.equal(out.activeRun.glintCube, 0, 'active glintCube preserved');
    assert.equal(out.activeRun.glintLen, 6, 'active glintLen preserved');
    assert.equal(out.solo_quartz['4x4_180s'].bestScore, 145, 'unrelated solo progress preserved');
    assert.equal(out.specimens['AR-GQ-01'].seal, 'field_assayed', 'unrelated specimen progress preserved');
    assert.equal(out.settings.handedness, 'left', 'unrelated settings preserved');
  }

  // Legacy null, omitted, NaN, empty string, boolean -> documented fallback 3
  for (const legacy of [null, undefined, Number.NaN, '', false, 'bad']) {
    const ar = { ...baseRun };
    if (legacy === undefined) delete ar.glintsLeft;
    else ar.glintsLeft = legacy;
    const out = sanitizeSave({ ...validSave, activeRun: ar });
    assert.equal(out.activeRun.glintsLeft, 3, `unknown legacy glintsLeft=${JSON.stringify(legacy)} falls back to 3`);
  }

  // Out-of-range finite numbers clamp into 0..3
  assert.equal(sanitizeSave({ ...validSave, activeRun: { ...baseRun, glintsLeft: 99 } }).activeRun.glintsLeft, 3, 'high out-of-range clamps to 3');
  assert.equal(sanitizeSave({ ...validSave, activeRun: { ...baseRun, glintsLeft: -2 } }).activeRun.glintsLeft, 0, 'negative out-of-range clamps to 0');
  assert.equal(sanitizeSave({ ...validSave, activeRun: { ...baseRun, glintsLeft: 1.8 } }).activeRun.glintsLeft, 1, 'fractional finite floors to 1');

  // Same-attempt merge never resurrects a spent glint even if older snapshot had a newer timestamp
  const merged = mergeSaves(
    { ...validSave, activeRun: { ...baseRun, glintsLeft: 2, lastSavedEpochMs: 1734000020000 } },
    { ...validSave, activeRun: { ...baseRun, glintsLeft: 1, lastSavedEpochMs: 1734000010000 } },
  );
  assert.equal(merged.activeRun.glintsLeft, 1, 'mergeSaves keeps the lower remaining glint count across tabs');

  // Newer schema v2 save stays byte-identical under OD1 read-only protection
  const futureRaw = JSON.stringify({
    schemaVersion: 2,
    futureField: { keep: true },
    activeRun: { ...baseRun, glintsLeft: null },
  });
  const od1Backend = makeBackend({ [SAVE_STORAGE_KEY]: futureRaw });
  const sm = createStorageManager({ backend: od1Backend, eventTarget: null });
  sm.load();
  assert.equal(sm.isNewerVersionBlocked(), true);
  sm.saveActiveRun({ ...baseRun, glintsLeft: 1 });
  assert.equal(od1Backend.setCalls, 0, 'OD1 newer schema blocks writes');
  assert.equal(od1Backend.raw(SAVE_STORAGE_KEY), futureRaw, 'OD1 v2 raw JSON stays byte-identical');
});

test('W1-P-N03 wg-pros-glint-resume & qs-s3-glint-count: Study 3->2->1->0 snapshots persist numerically through reload, Continue, legacy fallback, and zero stays disabled', () => {
  const backend = makeBackend();
  const clock = createVirtualClock(1000, 1734000000000);
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock,
    dict,
    cubesData: CUBES,
    specimensData: SPECS,
    storageBackend: backend,
    createCanvas: env.createCanvas,
  });

  ctrl.act('setForcedBoard', {
    mode: 'relaxed', gridSize: 4, ruleset: 'quartz', faces: STUDY_FACES, veinIndices: [1, 10], seed: 42,
  });
  // Claim QUARTZ so existing finds survive across every reload
  ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  assert.deepEqual(ctrl.getState().foundWords, ['QUARTZ']);

  const snapshots = [];
  for (let step = 0; step <= 3; step++) {
    ctrl.act('pause');
    const rawJson = backend.raw(SAVE_STORAGE_KEY);
    const parsed = JSON.parse(rawJson);
    assert.equal(parsed.activeRun.glintsLeft, 3 - step, `raw saved glintsLeft === ${3 - step} after ${step} spend(s)`);
    snapshots.push({ expected: 3 - step, cube: parsed.activeRun.glintCube, rawJson });
    ctrl.act('resume');
    if (step < 3) {
      const res = ctrl.act('triggerGlint');
      assert.equal(res.available, true, `glint spend #${step + 1} succeeds`);
      assert.equal(ctrl.getState().glintsRemaining, 2 - step);
    }
  }
  ctrl.destroy();

  // Reload each saved snapshot (3, 2, 1, 0) in a fresh controller, Continue, inspect HUD/ARIA/selector, then spend if > 0
  for (const snap of snapshots) {
    const b2 = makeBackend({ [SAVE_STORAGE_KEY]: snap.rawJson });
    const e2 = makeFakeDom();
    const c2 = createGameController({
      document: e2.doc, window: e2.win, clock: createVirtualClock(1000, 1734000005000),
      dict, cubesData: CUBES, specimensData: SPECS, storageBackend: b2, createCanvas: e2.createCanvas,
    });
    e2.byId.get('btn-continue-game').click();
    const st = c2.getState();
    assert.equal(st.glintsRemaining, snap.expected, `reloaded Study count === ${snap.expected}`);
    assert.equal(st.glintCellIndex, snap.cube, `reloaded active glint cube (${snap.cube}) survives`);
    assert.deepEqual(st.foundWords, ['QUARTZ'], 'existing Study finds survive Continue');
    const btn = e2.byId.get('btn-glint');
    assert.equal(btn.getAttribute('aria-label'), `Vein Glint, ${snap.expected} remaining`);
    assert.equal(btn.disabled, snap.expected === 0, `glint button disabled === ${snap.expected === 0}`);
    const slot4 = formatSlot4Telemetry({ mode: 'relaxed', ruleset: 'quartz', glintsRemaining: st.glintsRemaining });
    assert.equal(slot4.disabled, snap.expected === 0);

    const next = c2.act('triggerGlint');
    if (snap.expected > 0) {
      assert.equal(next.available, true, `spend from ${snap.expected} succeeds`);
      assert.equal(c2.getState().glintsRemaining, snap.expected - 1);
      assert.equal(JSON.parse(b2.raw(SAVE_STORAGE_KEY)).activeRun.glintsLeft, snap.expected - 1);
    } else {
      assert.equal(next.available, false, 'fourth/zero-charge attempt refuses');
      assert.equal(next.reason, 'no_charges');
      assert.equal(c2.getState().glintsRemaining, 0);
      assert.equal(JSON.parse(b2.raw(SAVE_STORAGE_KEY)).activeRun.glintsLeft, 0);
    }
    c2.destroy();
  }

  // Legacy null & omitted glintsLeft normalize to 3 once and decrement to 2 on first spend, then stay 2 on double reload
  for (const kind of ['null', 'missing']) {
    const parsed = JSON.parse(snapshots[1].rawJson);
    if (kind === 'null') parsed.activeRun.glintsLeft = null;
    else delete parsed.activeRun.glintsLeft;
    const bLeg = makeBackend({ [SAVE_STORAGE_KEY]: JSON.stringify(parsed) });
    const eLeg = makeFakeDom();
    const cLeg = createGameController({
      document: eLeg.doc, window: eLeg.win, clock: createVirtualClock(1000, 1734000010000),
      dict, cubesData: CUBES, specimensData: SPECS, storageBackend: bLeg, createCanvas: eLeg.createCanvas,
    });
    eLeg.byId.get('btn-continue-game').click();
    assert.equal(cLeg.getState().glintsRemaining, 3, `legacy ${kind} first shows 3`);
    assert.equal(JSON.parse(bLeg.raw(SAVE_STORAGE_KEY)).activeRun.glintsLeft, 3, `legacy ${kind} persisted as integer 3`);
    assert.equal(cLeg.act('triggerGlint').available, true);
    assert.equal(cLeg.getState().glintsRemaining, 2, `legacy ${kind} decrements 3 -> 2`);
    cLeg.destroy();

    // Double reload stays 2
    const rawAfter = bLeg.raw(SAVE_STORAGE_KEY);
    assert.equal(JSON.parse(rawAfter).activeRun.glintsLeft, 2);
    const eLeg2 = makeFakeDom();
    const cLeg2 = createGameController({
      document: eLeg2.doc, window: eLeg2.win, clock: createVirtualClock(1000, 1734000020000),
      dict, cubesData: CUBES, specimensData: SPECS, storageBackend: makeBackend({ [SAVE_STORAGE_KEY]: rawAfter }), createCanvas: eLeg2.createCanvas,
    });
    eLeg2.byId.get('btn-continue-game').click();
    assert.equal(cLeg2.getState().glintsRemaining, 2, `legacy ${kind} stays 2 after second reload`);
    cLeg2.destroy();
  }

  const board = createBoardFromFaces(STUDY_FACES, dict, {
    gridSize: 4, ruleset: 'quartz', veinIndices: [1, 10], seed: 42, specimens: SPECS,
  });
  // Study never offers public portal sharing
  assert.equal(finalScore({ mode: 'relaxed', gridSize: 4, durationSec: 0, ruleset: 'quartz', score: 19, active: false, synthetic: false }), null, 'Study never qualifies for portal score submission');
  assert.equal(selectRelaxedGlintTarget(board.solved, ['QUARTZ'], { remainingGlints: 0 }).available, false);
});

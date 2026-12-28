// W4-B07 (W6-P-N04, check qs6p-glint-new-clue):
// Study Glint must exclude the active start cube BEFORE selecting the longest
// eligible everyday-word bucket, return a no-charge response when no different
// visible start exists, and preserve bracket, charge budget, active trace,
// untimed Study state, and zero public posting across rotate & saved resume.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDict } from '../src/js/dict.js';
import { generateBoard, buildSpecimenWordMap } from '../src/js/board.js';
import { selectRelaxedGlintTarget } from '../src/js/scoring.js';
import { createGameController } from '../src/js/main.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { formatTracePreviewModel } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictB64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const dict = await loadDict(dictB64);
const cubesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const specData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));
const specimenMap = buildSpecimenWordMap(specData);

const SEED53_FACES = [
  'I', 'S', 'C', 'E',
  'I', 'B', 'A', 'M',
  'O', 'A', 'S', 'B',
  'P', 'S', 'O', 'R',
];
const SEED53_VEINS = [7, 13];
const FOUR_LONG_PATHS = [
  [3, 7, 11, 14, 10, 13],  // EMBOSS
  [6, 5, 10, 14, 15, 11],  // ABSORB
  [10, 14, 9, 12, 13],     // SOAPS
  [13, 12, 9, 10, 7],      // SPASM
];

function makeFakeDom(store = new Map(), postedMessages = []) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let activeEl = null;

  function makeEl(id, tag = 'div') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    const el = {
      id,
      tagName: tag.toUpperCase(),
      hidden: false,
      disabled: false,
      value: '',
      tabIndex: 0,
      textContent: '',
      innerHTML: '',
      style: { setProperty() {}, removeProperty() {} },
      dataset: {},
      children,
      parentNode: null,
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) {
          if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); }
          else if (f) classes.add(c);
          else classes.delete(c);
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      hasAttribute(k) { return attrs.has(k); },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
      removeEventListener(type, fn) { if (listeners.has(type)) listeners.set(type, listeners.get(type).filter((x) => x !== fn)); },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of [...(listeners.get(ev.type) || [])]) fn(e);
        return true;
      },
      click() { if (!el.disabled) el.dispatchEvent({ type: 'click', pointerType: 'mouse' }); },
      focus() { activeEl = el; },
      blur() { if (activeEl === el) activeEl = null; },
      appendChild(c) { c.parentNode = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) children.splice(i, 1); c.parentNode = null; return c; },
      replaceChildren(...nodes) {
        for (const c of children) c.parentNode = null;
        children.length = 0;
        for (const n of nodes) el.appendChild(n);
      },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(other) { let p = other; while (p) { if (p === el) return true; p = p.parentNode; } return false; },
      querySelector(sel) {
        const stack = [...children];
        while (stack.length) {
          const cur = stack.shift();
          if (sel.startsWith('#') && cur.id === sel.slice(1)) return cur;
          if (cur.children) stack.push(...cur.children);
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const stack = [...children];
        while (stack.length) {
          const cur = stack.shift();
          if (sel === '[role="gridcell"]' && cur.getAttribute?.('role') === 'gridcell') out.push(cur);
          if (cur.children) stack.push(...cur.children);
        }
        return out;
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: 336, bottom: 336, width: 336, height: 336 }; },
      closest() { return null; },
    };
    if (id) byId.set(id, el);
    return el;
  }

  const ids = [
    'app', 'screen-title', 'screen-workbench', 'title-art-img', 'title-art-frame',
    'title-od1-notice', 'title-resume-wrap', 'btn-resume-run', 'btn-continue-game', 'resume-run-meta',
    'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-btn-meta',
    'btn-nav-modes', 'btn-nav-specimens', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto', 'nav-spec-count',
    'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'btn-nk08-clear', 'nk08-filter-text',
    'assay-od1-pill', 'btn-assay-rotate', 'hud-top', 'slot-1', 'slot-2',
    'hud-timer-box', 'hud-lastlight-ico', 'hud-timer-val', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-badge-slot', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'tray-stage', 'tray-wrap', 'sluice-canvas', 'aria-grid-mount',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip',
    'btn-s06-latch', 'btn-s06-latch-label', 's06-classic-row', 'btn-s06-classic', 'btn-s06-back',
    'veil-paused', 'expiry-banner', 'expiry-autobank',
    'hud-deck', 'btn-pause', 'btn-mute', 'ico-mute-use', 'slot-center', 'practice-mark',
    'btn-rival-pip', 'rival-pip-img', 'rival-pip-monogram', 'rival-pip-text', 'rival-pip-count',
    'btn-glint', 'glint-label', 'glint-count', 'nk06-classic-plate',
    'btn-rotate-ccw', 'btn-rotate-cw', 'hud-hourglass-card', 'hud-hourglass-rail', 'hud-hourglass-time',
    'hud-hourglass-compact', 'side-rail', 'rail-active', 'desktop-ledger-count', 'desktop-ledger-list',
    'rail-ledger-count', 'rail-ledger-list',
    'rail-relaxed-confirm', 'btn-relaxed-confirm-go', 'btn-relaxed-confirm-cancel',
    'rail-paused', 'pause-mode-tag', 'pause-save-note', 'btn-pause-resume-rail', 'btn-pause-options',
    'pause-options-body', 'btn-pause-restart', 'btn-pause-quit', 'pause-confirm-box', 'pause-confirm-text',
    'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'rail-assay', 'assay-summary', 'assay-heading', 'assay-rank-label', 'assay-score-big', 'assay-stats-line',
    'assay-rival-showdown', 'assay-rival-avatar-wrap', 'assay-rival-img', 'assay-rival-mono', 'assay-rival-verdict',
    'assay-rival-math', 'assay-beat1-progress', 'assay-contested-note', 'btn-beat1-skip',
    'assay-rank-bar-fill', 'assay-rank-next', 'assay-daily-strip', 'assay-daily-text',
    'btn-copy-daily', 'copy-daily-status', 'assay-nearmiss', 'assay-nearmiss-text', 'btn-assay-nearmiss',
    'assay-specimen-unlocks', 'btn-share-score', 'assay-actions', 'btn-assay-replay', 'btn-assay-next', 'btn-assay-title',
    'assay-next-dig', 'assay-next-dig-text', 'btn-next-dig-go', 'assay-tabs',
    'tab-assay-yours', 'tab-assay-best', 'tab-assay-specimens', 'tab-assay-veins',
    'assay-list-wrap', 'assay-list', 'assay-list-empty', 'sheet-backdrop',
    'sheet-modes', 'btn-modes-close', 'btn-modes-back', 'modes-rival-cards', 'btn-modes-launch', 'btn-drawer-scores',
    'sheet-specimens', 'btn-spec-close', 'spec-banner-img', 'spec-progress', 'spec-cards',
    'sheet-settings', 'btn-settings-close', 'btn-settings-reset', 'settings-reset-confirm',
    'btn-reset-yes', 'btn-reset-no', 'settings-reset-status', 'btn-settings-about',
    'sheet-about', 'btn-about-close', 'btn-about-wordcheck', 'sheet-wordcheck', 'btn-wordcheck-close',
    'wordcheck-input', 'btn-wordcheck-go', 'wordcheck-result', 'sr-live-polite', 'sr-live-assertive',
  ];
  for (const id of ids) makeEl(id, id.startsWith('btn-') ? 'button' : 'div');
  byId.get('btn-share-score').hidden = true;
  const root = makeEl('', 'html');
  const body = makeEl('', 'body');
  const doc = {
    documentElement: root,
    body,
    hidden: false,
    visibilityState: 'visible',
    get activeElement() { return activeEl || body; },
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) { return makeEl('', tag); },
    createTextNode(t) { return { textContent: t }; },
    querySelector(sel) { return sel.startsWith('#') ? byId.get(sel.slice(1)) || null : null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (docListeners.has(type)) docListeners.set(type, docListeners.get(type).filter((x) => x !== fn)); },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) || [])]) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      return true;
    },
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { search: '?quality=25d', protocol: 'http:', hostname: 'localhost', pathname: '/index.html', href: 'http://localhost/index.html?quality=25d' },
    history: { state: null, pushState() {}, replaceState() {}, back() {} },
    navigator: { maxTouchPoints: 0, clipboard: { writeText: async () => {} } },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (winListeners.has(type)) winListeners.set(type, winListeners.get(type).filter((x) => x !== fn)); },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    parent: { postMessage(msg, origin) { postedMessages.push({ msg, origin }); } },
    document: doc,
  };
  const storage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
  const mockCtx = {
    save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, setTransform() {}, resetTransform() {},
    clearRect() {}, fillRect() {}, strokeRect() {}, roundRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, arcTo() {}, ellipse() {},
    fill() {}, stroke() {}, clip() {}, fillText() {}, strokeText() {},
    measureText(s) { return { width: String(s).length * 8 }; },
    drawImage() {}, setLineDash() {}, createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const cv = byId.get('sluice-canvas');
  cv.width = 480; cv.height = 480; cv.getContext = () => mockCtx;
  return { doc, win, storage, byId, mockCtx };
}

test('W6-P-N04 unit: selectRelaxedGlintTarget excludes active start before bucket choice and charges 0 on sole remaining start', () => {
  const b = generateBoard(dict, cubesData, {
    seed: 53,
    gridSize: 4,
    mode: 'relaxed',
    ruleset: 'quartz',
    specimens: specData,
    requireSpecimen: true,
  });
  assert.deepEqual(b.faces, SEED53_FACES, 'Seed 53 faces match ISCE / IBAM / OASB / PSOR');
  assert.deepEqual(b.veinIndices, SEED53_VEINS, 'Seed 53 veins match [7, 13]');

  const foundFour = ['EMBOSS', 'ABSORB', 'SOAPS', 'SPASM'];

  // 1st Glint picks SCABS at logical cell 1 (5+L bucket)
  const g1 = selectRelaxedGlintTarget(b.solved, foundFour, {
    ruleset: 'quartz',
    specimenMap,
    remainingGlints: 3,
    activeGlintCube: null,
  });
  assert.equal(g1.available, true);
  assert.equal(g1.consumeCharge, true);
  assert.equal(g1.targetCube, 1);
  assert.equal(g1.word, 'SCABS');
  assert.equal(g1.lengthBucket, '5+');
  assert.equal(g1.message, 'Glint: 5+ letter word starts here');

  // 2nd Glint with activeGlintCube=1 MUST exclude cell 1 before picking bucket -> moves to 4-letter start != 1
  const g2 = selectRelaxedGlintTarget(b.solved, foundFour, {
    ruleset: 'quartz',
    specimenMap,
    remainingGlints: 2,
    activeGlintCube: g1.targetCube,
  });
  assert.equal(g2.available, true);
  assert.equal(g2.consumeCharge, true);
  assert.notEqual(g2.targetCube, 1, 'Second Glint must mark a different start cube than logical cell 1');
  assert.equal(g2.lengthBucket, '4', 'Falls through to longest eligible bucket (4-letter)');
  assert.equal(g2.message, 'Glint: 4-letter word starts here');
  const g2Entry = b.solved.words.get(g2.word);
  assert.ok(g2Entry && g2Entry.isCommon && !foundFour.includes(g2.word), 'Second Glint targets an unfound everyday word');
  assert.equal(g2Entry.bestPath[0], g2.targetCube, 'Target cube matches bestPath[0]');
  assert.equal(g2.message.includes(g2.word), false, 'Glint clue never reveals the target word');

  // Near completion: claim every everyday word NOT starting at cell 1
  const allCommon = [...b.solved.words.values()].filter((e) => e.isCommon);
  const allNonCell1 = allCommon.filter((e) => e.bestPath[0] !== 1).map((e) => e.word);
  const sole1 = selectRelaxedGlintTarget(b.solved, allNonCell1, {
    ruleset: 'quartz',
    specimenMap,
    remainingGlints: 3,
    activeGlintCube: null,
  });
  assert.equal(sole1.available, true);
  assert.equal(sole1.consumeCharge, true);
  assert.equal(sole1.targetCube, 1);

  const sole2 = selectRelaxedGlintTarget(b.solved, allNonCell1, {
    ruleset: 'quartz',
    specimenMap,
    remainingGlints: 2,
    activeGlintCube: sole1.targetCube,
  });
  assert.equal(sole2.available, false, 'Repeated sole clue reports unavailable');
  assert.equal(sole2.reason, 'already_marked', 'Reason distinguishes sole marked start from 100% completion');
  assert.equal(sole2.consumeCharge, false, 'Repeated sole clue consumes 0 charges');
  assert.equal(sole2.targetCube, 1, 'Preserves currently marked logical cell 1');
  assert.equal(sole2.word, null, 'No word answer returned on already_marked');
  for (const w of allCommon.filter((e) => e.bestPath[0] === 1).map((e) => e.word)) {
    assert.equal(sole2.message.toUpperCase().includes(w), false, `Message never reveals unfound word ${w}`);
  }

  // UI preview formatting aligns 4-letter / 3-letter clues with spoken selector message
  assert.equal(
    formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'quartz', glintActive: true, glintWordLen: 4 }).text,
    'Glint: 4-letter word starts here',
  );
  assert.equal(
    formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'quartz', glintActive: true, glintWordLen: 3 }).text,
    'Glint: 3-letter word starts here',
  );
});

test('W6-P-N04 controller: seed 53 double Glint, sole-clue preservation of bracket/budget/trace, rotate, saved Continue & local-only Study', async () => {
  const store = new Map();
  const posted = [];
  const env = makeFakeDom(store, posted);
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000 });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    createCanvas: (w = 480, h = 480) => ({ width: w, height: h, style: {}, getContext: () => env.mockCtx }),
    clock, dict, cubesData, specimensData: specData, seed: 53,
  });

  try {
    // 1. Seed 53 Study after EMBOSS, ABSORB, SOAPS, SPASM with 3 Glints
    ctrl.hooks.act('setForcedBoard', {
      faces: SEED53_FACES,
      veinIndices: SEED53_VEINS,
      mode: 'relaxed',
      ruleset: 'quartz',
      seed: 53,
    });
    for (const p of FOUR_LONG_PATHS) ctrl.hooks.act('tracePath', { path: p, submit: true });
    const pre = ctrl.hooks.getState();
    assert.equal(pre.mode, 'relaxed', 'Study stays untimed relaxed mode');
    assert.equal(pre.glintsRemaining, 3);
    assert.deepEqual(pre.foundWords, ['EMBOSS', 'ABSORB', 'SOAPS', 'SPASM']);

    const stepMs = (total) => {
      let rem = total;
      while (rem > 0) { const dt = Math.min(rem, 200); clock.step(dt); rem -= dt; }
    };
    stepMs(500);

    // Activate Glint twice without a new claim
    const r1 = ctrl.hooks.act('triggerGlint');
    assert.equal(r1.available, true);
    assert.equal(r1.targetCube, 1);
    assert.equal(ctrl.hooks.getState().glintCellIndex, 1);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2);
    assert.equal(env.byId.get('trace-text').textContent, 'Glint: 5+ letter word starts here');
    stepMs(450);
    assert.equal(env.byId.get('sr-live-polite').textContent, 'Glint: 5+ letter word starts here');

    const r2 = ctrl.hooks.act('triggerGlint');
    assert.equal(r2.available, true);
    assert.equal(r2.consumeCharge, true);
    assert.notEqual(r2.targetCube, 1, 'Second paid Glint marks a different start cube');
    assert.equal(ctrl.hooks.getState().glintCellIndex, r2.targetCube);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 1, 'Second paid Glint leaves 1 charge');
    assert.equal(env.byId.get('trace-text').textContent, 'Glint: 4-letter word starts here');
    assert.equal(env.byId.get('trace-text').textContent.toUpperCase().includes(r2.word), false, 'Preview never reveals answer');
    stepMs(450);
    assert.equal(env.byId.get('sr-live-polite').textContent, 'Glint: 4-letter word starts here');
    assert.equal(env.byId.get('sr-live-polite').textContent.toUpperCase().includes(r2.word), false, 'Spoken clue never reveals answer');

    // Finish scenario 1 cleanly before starting the near-completion Study scenario
    ctrl.hooks.act('finishRound', { immediateAssay: true });

    // 2. Near completion: only logical cell 1 has unfound everyday words
    const b53 = generateBoard(dict, cubesData, {
      seed: 53, gridSize: 4, mode: 'relaxed', ruleset: 'quartz', specimens: specData, requireSpecimen: true,
    });
    const nonCell1Paths = [...b53.solved.words.values()]
      .filter((e) => e.isCommon && e.bestPath[0] !== 1)
      .map((e) => e.bestPath);

    ctrl.hooks.act('setForcedBoard', {
      faces: SEED53_FACES,
      veinIndices: SEED53_VEINS,
      mode: 'relaxed',
      ruleset: 'quartz',
      seed: 53,
    });
    for (const p of nonCell1Paths) ctrl.hooks.act('tracePath', { path: p, submit: true });
    stepMs(500);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 3);
    assert.equal(ctrl.hooks.getState().foundWords.length, nonCell1Paths.length);

    // 1st Glint marks sole remaining start (cell 1), 3 -> 2
    const s1 = ctrl.hooks.act('triggerGlint');
    assert.equal(s1.available, true);
    assert.equal(s1.targetCube, 1);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2);
    assert.equal(ctrl.hooks.getState().glintCellIndex, 1);
    stepMs(450);

    // Start an active trace before repeating sole Glint -> must preserve bracket, budget AND active trace!
    ctrl.hooks.act('tracePath', { path: [2, 6, 5], submit: false }); // CAB
    assert.equal(env.byId.get('trace-text').textContent, 'CAB');
    assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing');

    const s2 = ctrl.hooks.act('triggerGlint');
    assert.equal(s2.available, false);
    assert.equal(s2.reason, 'already_marked');
    assert.equal(s2.consumeCharge, false);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2, 'Sole repeated clue consumes 0 charges');
    assert.equal(ctrl.hooks.getState().glintCellIndex, 1, 'Sole repeated clue preserves bracket on logical cell 1');
    assert.equal(env.byId.get('trace-text').textContent, 'CAB', 'Sole repeated clue preserves active trace text');
    assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing', 'Active trace phase preserved');
    stepMs(450);
    assert.equal(env.byId.get('sr-live-polite').textContent, 'Glint: this cube is the only remaining start');
    assert.equal(env.byId.get('sr-live-polite').textContent.toUpperCase().includes('SCABS'), false);

    // Rotate 90 deg -> no recharge, bracket stays on logical cell 1, repeat Glint still consumes 0 & preserves trace
    ctrl.hooks.act('rotate', 1);
    assert.equal(ctrl.hooks.getState().rotation, 1);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2, 'Rotation never recharges Glints');
    assert.equal(ctrl.hooks.getState().glintCellIndex, 1, 'Rotation preserves logical Glint cell 1');
    const s3 = ctrl.hooks.act('triggerGlint');
    assert.equal(s3.available, false);
    assert.equal(s3.reason, 'already_marked');
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2);
    assert.equal(env.byId.get('trace-text').textContent, 'CAB', 'Active trace survives rotate + sole Glint');

    // Pause to flush save, then continue in a fresh controller over the same storage (simulating reload)
    ctrl.hooks.act('pause');
    const savedRaw = store.get('hsg_word_grid_save_v1');
    assert.ok(savedRaw, 'Study active run saved');
    const savedParsed = JSON.parse(savedRaw);
    assert.equal(savedParsed.activeRun.glintsLeft, 2);
    assert.equal(savedParsed.activeRun.glintCube, 1);
    assert.equal(savedParsed.activeRun.rotation, 1);
  } finally {
    ctrl.destroy();
  }

  // Fresh controller reload + Continue saved Study
  const env2 = makeFakeDom(store, posted);
  const clock2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 5000 });
  const ctrl2 = createGameController({
    document: env2.doc, window: env2.win, storageBackend: env2.storage,
    createCanvas: (w = 480, h = 480) => ({ width: w, height: h, style: {}, getContext: () => env2.mockCtx }),
    clock: clock2, dict, cubesData, specimensData: specData, seed: 53,
  });
  try {
    env2.byId.get('btn-continue-game').click();
    const resumed = ctrl2.hooks.getState();
    assert.equal(resumed.mode, 'relaxed');
    assert.equal(resumed.glintsRemaining, 2, 'Reload + Continue never recharges Glints');
    assert.equal(resumed.glintCellIndex, 1, 'Reload + Continue preserves marked logical cell 1');
    assert.equal(resumed.rotation, 1, 'Reload + Continue preserves rotation');

    const s4 = ctrl2.hooks.act('triggerGlint');
    assert.equal(s4.available, false);
    assert.equal(s4.reason, 'already_marked');
    assert.equal(s4.consumeCharge, false);
    assert.equal(ctrl2.hooks.getState().glintsRemaining, 2, 'Sole Glint after Continue consumes 0 charges');
    assert.equal(ctrl2.hooks.getState().glintCellIndex, 1, 'Sole Glint after Continue preserves logical cell 1');

    // Finish Study -> local only, zero public score posts
    ctrl2.hooks.act('finishRound', { immediateAssay: true });
    assert.equal(env2.byId.get('btn-share-score').hidden, true, 'Study Assay keeps share action hidden');
    const scorePosts = posted.filter((p) => p?.msg && /score|submit/i.test(String(p.msg.type || '')));
    assert.equal(scorePosts.length, 0, 'Study never emits public score postMessage');
  } finally {
    ctrl2.destroy();
  }
});

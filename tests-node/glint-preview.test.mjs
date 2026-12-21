import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGameController } from '../src/js/main.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { formatTracePreviewModel } from '../src/js/ui.js';
import { formatTracePreviewAriaLabel } from '../src/js/aria-grid.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictB64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const dict = await loadDict(dictB64);
const cubesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const specData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));

const QU_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

function makeFakeDom() {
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
        toggle(c, f) { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); },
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
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(other) { let p = other; while (p) { if (p === el) return true; p = p.parentNode; } return false; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 336, bottom: 336, width: 336, height: 336 }; },
      closest() { return null; },
    };
    if (id) byId.set(id, el);
    return el;
  }

  const ids = [
    'app', 'screen-title', 'screen-workbench', 'title-art-img', 'title-art-frame',
    'title-od1-notice', 'title-resume-wrap', 'btn-resume-run', 'resume-run-meta',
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
    'hud-hourglass-compact', 'side-rail', 'rail-active', 'rail-ledger-count', 'rail-ledger-list',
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
    querySelector(sel) {
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (docListeners.has(type)) docListeners.set(type, docListeners.get(type).filter((x) => x !== fn)); },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) || [])]) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
      return true;
    },
  };
  const win = {
    innerWidth: 360,
    innerHeight: 640,
    devicePixelRatio: 1,
    location: { search: '?quality=25d', protocol: 'http:', hostname: 'localhost', pathname: '/index.html', href: 'http://localhost/index.html?quality=25d' },
    history: { state: null, pushState() {}, replaceState() {}, back() {} },
    navigator: { maxTouchPoints: 5, clipboard: { writeText: async () => {} } },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, []); winListeners.get(type).push(fn); },
    removeEventListener(type, fn) { if (winListeners.has(type)) winListeners.set(type, winListeners.get(type).filter((x) => x !== fn)); },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    document: doc,
  };
  const store = new Map();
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
  cv.width = 336; cv.height = 336; cv.getContext = () => mockCtx;
  return { doc, win, storage, byId, mockCtx };
}

test('W2-P-N02: Glint preserves live tapped and typed PINE preview, accessible submit name, peel/clear restore, and zero-charge bounds', async () => {
  const env = makeFakeDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000 });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    createCanvas: (w = 336, h = 336) => ({ width: w, height: h, style: {}, getContext: () => env.mockCtx }),
    clock, dict, cubesData, specimensData: specData, seed: 42,
  });

  try {
    // 1. Tap-chain PINE (8,9,10,11) on Qu fixture with veins at [1, 10] in Relaxed Study
    ctrl.hooks.act('setForcedBoard', { faces: QU_FACES, veinIndices: [1, 10], mode: 'relaxed' });
    ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: false });

    const beforeText = env.byId.get('trace-text').textContent;
    const beforeVein = env.byId.get('trace-vein-badge').textContent;
    const beforeAria = env.byId.get('btn-trace-preview').getAttribute('aria-label');
    assert.equal(beforeText, 'PINE');
    assert.equal(beforeVein, '◇ 2x');
    assert.match(beforeAria, /Submit\s+PINE/i);
    assert.match(beforeAria, /2x Quartz Vein/i);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 3);

    // Trigger Glint while PINE is active -> preview MUST keep PINE, ◇ 2x, and Submit PINE aria-label
    const g1 = ctrl.hooks.act('triggerGlint');
    assert.equal(g1.available, true);
    assert.equal(g1.targetCube, 0, 'Glint targets Qu cube 0');
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2, 'Exactly one charge consumed (3 -> 2)');
    assert.equal(ctrl.hooks.getState().glintCellIndex, 0, 'Starting bracket lights cube 0');
    assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing', 'Preview stays in tracing phase');
    assert.equal(env.byId.get('trace-text').textContent, 'PINE', 'Glint must NOT hide active PINE');
    assert.equal(env.byId.get('trace-vein-badge').textContent, '◇ 2x', 'Glint must preserve active 2x badge');
    assert.equal(env.byId.get('trace-vein-badge').hidden, false);
    const afterGlintAria = env.byId.get('btn-trace-preview').getAttribute('aria-label');
    assert.match(afterGlintAria, /Submit\s+PINE/i, `Accessible name keeps Submit PINE (got "${afterGlintAria}")`);
    assert.match(afterGlintAria, /2x Quartz Vein/i, `Accessible name keeps 2x Quartz Vein (got "${afterGlintAria}")`);
    // Polite announcement carries Glint hint separately
    clock.step(200); clock.step(200); clock.step(50);
    assert.match(env.byId.get('sr-live-polite').textContent, /word starts/i, 'Polite live region announces Glint hint separately');

    // Clicking preview submits ONLY the displayed PINE path for 9 pts (2*2 + 5 specimen)
    env.byId.get('btn-trace-preview').click();
    const afterClaim = ctrl.hooks.getState();
    assert.deepEqual(afterClaim.foundWords, ['PINE']);
    assert.equal(afterClaim.score, 9, 'PINE on vein 10 + specimen awards 9 pts');
    assert.equal(afterClaim.glintsRemaining, 2, 'Submitting preview consumes no extra charge');
    assert.equal(afterClaim.glintCellIndex, 0, 'Glint bracket on Qu persists since PINE did not start at cube 0');

    // 2. Typed chain + peel + clear restores Glint hint without claiming
    ctrl.hooks.act('setForcedBoard', { faces: QU_FACES, veinIndices: [1, 10], mode: 'relaxed' });
    ctrl.hooks.act('typeWord', { word: 'PINE', submit: false });
    assert.equal(env.byId.get('trace-text').textContent, 'PINE');
    const g2 = ctrl.hooks.act('triggerGlint');
    assert.equal(g2.available, true);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 2);
    assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing', 'Typed PINE stays in tracing phase after Glint');
    assert.equal(env.byId.get('trace-text').textContent, 'PINE', 'Typed PINE text preserved after Glint');
    assert.equal(env.byId.get('trace-vein-badge').textContent, '◇ 2x', 'Typed PINE multiplier preserved after Glint');
    const typedAria = env.byId.get('btn-trace-preview').getAttribute('aria-label');
    assert.match(typedAria, /PINE/i);
    assert.match(typedAria, /2x Quartz Vein/i);
    assert.match(typedAria, /submit/i);

    // Peel 1 letter via Backspace -> PIN still visible
    ctrl.input.handleBackspace();
    assert.equal(env.byId.get('trace-text').textContent, 'PIN');
    assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing');

    // Clear chain -> exposes current Glint hint and makes NO claim
    ctrl.input.clearChain('test_clear');
    assert.equal(ctrl.hooks.getState().foundWords.length, 0, 'Clearing chain makes no claim');
    assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'empty');
    assert.match(env.byId.get('trace-text').textContent, /^Glint:/, `Clear restores Glint hint (got "${env.byId.get('trace-text').textContent}")`);
    assert.match(env.byId.get('btn-trace-preview').getAttribute('aria-label') || '', /Glint:/);

    // 3. Last charge & zero-charge boundary
    ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: false });
    const g3 = ctrl.hooks.act('triggerGlint'); // 2 -> 1
    assert.equal(g3.available, true);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 1);
    assert.equal(env.byId.get('trace-text').textContent, 'PINE');

    const g4 = ctrl.hooks.act('triggerGlint'); // 1 -> 0 (last charge)
    assert.equal(g4.available, true);
    assert.equal(ctrl.hooks.getState().glintsRemaining, 0);
    assert.equal(env.byId.get('trace-text').textContent, 'PINE', 'Last charge still preserves active PINE');

    const g5 = ctrl.hooks.act('triggerGlint'); // 0 -> stays 0
    assert.equal(g5.available, false);
    assert.equal(g5.reason, 'no_charges');
    assert.equal(ctrl.hooks.getState().glintsRemaining, 0, 'Zero charges stay zero');
    assert.equal(env.byId.get('trace-text').textContent, 'PINE', 'Zero-charge press still preserves active PINE');

    // 4. Competitive modes remain free of Glints
    for (const m of ['solo', 'daily', 'rival']) {
      ctrl.hooks.act('setForcedBoard', { faces: QU_FACES, veinIndices: [1, 10], mode: m, ...(m === 'daily' ? { dailyDate: '2026-12-21' } : {}) });
      const res = ctrl.hooks.act('triggerGlint');
      assert.equal(res.available, false, `${m} forbids Glints`);
      assert.equal(ctrl.hooks.getState().glintCellIndex, -1);
    }
  } finally {
    ctrl.destroy();
  }
});

test('W2-P-N02: formatTracePreviewModel and formatTracePreviewAriaLabel derive emptyNotice and tracing naming from one model', () => {
  const mEmpty = formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'quartz', emptyNotice: 'All everyday words found!' });
  assert.equal(mEmpty.text, 'All everyday words found!');
  assert.equal(formatTracePreviewAriaLabel(mEmpty), 'Current word trace: All everyday words found!');

  const mGlint = formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'quartz', glintActive: true, glintWordLen: 6 });
  assert.equal(mGlint.text, 'Glint: 5+ letter word starts here');
  assert.equal(formatTracePreviewAriaLabel(mGlint), 'Current word trace: Glint: 5+ letter word starts here');
});

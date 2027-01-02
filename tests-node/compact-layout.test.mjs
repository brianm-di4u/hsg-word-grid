import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGameController } from '../src/js/main.js';
import { createUiController } from '../src/js/ui.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const dictB64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const dict = await loadDict(dictB64);
const cubesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const specData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

const QU_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

function makeFakeDom() {
  const byId = new Map();
  const docListeners = new Map();
  let activeEl = null;

  function makeEl(id, tag = 'div') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    let scrollIntoViewCalls = 0;
    const el = {
      id,
      tagName: tag.toUpperCase(),
      hidden: false,
      disabled: false,
      value: '',
      tabIndex: 0,
      textContent: '',
      innerHTML: '',
      scrollLeft: 0,
      scrollWidth: 0,
      clientWidth: 120,
      style: { setProperty() {}, removeProperty() {} },
      dataset: {},
      children,
      parentNode: null,
      get firstElementChild() { return children[0] || null; },
      get scrollIntoViewCalls() { return scrollIntoViewCalls; },
      scrollIntoView() { scrollIntoViewCalls++; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').trim().split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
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
      focus() { activeEl = el; el.dispatchEvent({ type: 'focus' }); },
      blur() { if (activeEl === el) activeEl = null; },
      appendChild(c) { c.parentNode = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) children.splice(i, 1); c.parentNode = null; return c; },
      replaceChildren(...ns) { children.length = 0; for (const n of ns) el.appendChild(n); },
      remove() { if (el.parentNode) el.parentNode.removeChild(el); },
      contains(other) { let p = other; while (p) { if (p === el) return true; p = p.parentNode; } return false; },
      querySelector(sel) {
        if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
        for (const c of children) {
          if (sel === 'button' && c.tagName === 'BUTTON') return c;
          if (sel.startsWith('.') && c.classList.contains(sel.slice(1))) return c;
          const deep = c.querySelector?.(sel);
          if (deep) return deep;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        for (const c of children) {
          if (sel === '[role="tab"]' && c.getAttribute('role') === 'tab') out.push(c);
          if (sel.startsWith('.') && c.classList.contains(sel.slice(1))) out.push(c);
          if (c.querySelectorAll) out.push(...c.querySelectorAll(sel));
        }
        return out;
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: 256, bottom: 256, width: 256, height: 256 }; },
      closest() { return null; },
    };
    if (id) byId.set(id, el);
    return el;
  }

  const ids = [
    'app', 'screen-title', 'screen-workbench', 'title-art-img', 'title-art-frame',
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip', 'title-specimen-peek', 'title-specimen-peek-text',
    'btn-continue-game', 'continue-cta-main', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-more-modes', 'btn-high-scores', 'link-high-scores',
    'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto',
    'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'assay-s11-score', 'btn-nk08-clear', 'nk08-filter-text',
    'assay-od1-pill', 'assay-od1-footer', 'btn-assay-rotate', 'hud-top', 'slot-1', 'slot-2',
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
    'btn-rotate-ccw', 'btn-rotate-cw', 'hud-hourglass-card', 'hud-hourglass-desktop', 'hud-hourglass-time',
    'hud-hourglass-compact', 'workbench-rail', 'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list',
    'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'pause-rail', 'btn-pause-resume-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-wordcheck',
    'btn-pause-restart', 'btn-pause-quit', 'pause-inline-confirm', 'pause-confirm-text',
    'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest',
    'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text',
    'assay-rival-box', 'rival-showdown-img', 'rival-showdown-monogram', 'rival-showdown-name',
    'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'btn-heartbreaker', 'heartbreaker-text', 'btn-share-score', 'share-score-value', 'assay-specimen-box',
    'btn-s10-inspect', 'btn-copy-daily', 'btn-assay-open-case',
    'assay-forensics', 'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all',
    'assay-word-list', 'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'assay-replay-bar',
    'btn-assay-replay', 'btn-assay-title', 'sheet-backdrop',
    'sheet-modes', 'btn-modes-close', 'modes-rival-cards', 'btn-modes-launch', 'btn-drawer-scores',
    'sheet-specimens', 'btn-spec-close', 'spec-banner-img', 'spec-progress', 'spec-cards',
    'sheet-settings', 'btn-settings-close', 'btn-settings-reset', 'settings-reset-confirm',
    'btn-reset-yes', 'btn-reset-no', 'settings-reset-status', 'btn-settings-about',
    'sheet-about', 'btn-about-close', 'btn-about-wordcheck', 'sheet-wordcheck', 'btn-wordcheck-close',
    'wordcheck-input', 'btn-wordcheck-go', 'wordcheck-result', 'sr-live-polite', 'sr-live-assertive',
  ];
  for (const id of ids) makeEl(id, id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : 'div');
  const root = makeEl('', 'html');
  const body = makeEl('', 'body');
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
  cv.width = 256; cv.height = 256; cv.getContext = () => mockCtx;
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
    innerWidth: 320, innerHeight: 568, devicePixelRatio: 1,
    location: { search: '?quality=25d', protocol: 'http:', hostname: 'localhost', pathname: '/index.html', href: 'http://localhost/index.html?quality=25d' },
    history: { state: null, pushState() {}, replaceState() {}, back() {} },
    navigator: { maxTouchPoints: 5, clipboard: { writeText: async () => {} } },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
    setTimeout, clearTimeout, document: doc,
  };
  const store = new Map();
  const storage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
  return { doc, win, storage, byId, mockCtx };
}

test('W2-S3-04: updateAssayS11Bar preserves summary toggle when filtered and isolates score lane', () => {
  assert.match(HTML, /id="assay-s11-score"/, 'src/index.html mounts independent #assay-s11-score lane');
  const env = makeFakeDom();
  const ui = createUiController({ document: env.doc, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }) });
  ui.applyViewportLayout({ vw: 320, dvh: 568, uiScale: 1.15 });

  // Unfiltered: score populates independent lane
  ui.updateAssayS11Bar({ rank: { label: 'Quartz Seam', shortLabel: 'Seam' }, score: 142, summaryExpanded: false, filterLetter: null, filterCount: 0 });
  assert.equal(env.byId.get('btn-assay-toggle').hasAttribute('hidden'), false);
  assert.equal(env.byId.get('assay-s11-score').textContent, '142');
  assert.equal(env.byId.get('btn-nk08-clear').hasAttribute('hidden'), true);
  assert.equal(env.byId.get('assay-s11-bar').classList.contains('is-filtered'), false);

  // Filtered: #btn-assay-toggle MUST stay visible alongside #btn-nk08-clear with score preserved
  ui.updateAssayS11Bar({ rank: { label: 'Quartz Seam', shortLabel: 'Seam' }, score: 142, summaryExpanded: false, filterLetter: 'Qu', filterCount: 6 });
  assert.equal(env.byId.get('btn-assay-toggle').hasAttribute('hidden'), false, 'Summary toggle remains visible while cube filter is active');
  assert.equal(env.byId.get('btn-nk08-clear').hasAttribute('hidden'), false, 'Filter clear chip is visible');
  assert.equal(env.byId.get('assay-s11-score').textContent, '142', 'Score remains visible while filtered');
  assert.equal(env.byId.get('assay-s11-bar').classList.contains('is-filtered'), true);
  assert.match(env.byId.get('btn-assay-toggle').getAttribute('aria-label') || '', /Summary.*142/i);
});

test('W2-S3-04: updateTracePreview scrolls long traces to expose ending and resets on non-tracing phases', () => {
  const env = makeFakeDom();
  const ui = createUiController({ document: env.doc, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }) });
  const tt = env.byId.get('trace-text');
  tt.scrollWidth = 210;
  tt.clientWidth = 110;

  ui.updateTracePreview({ phase: 'tracing', word: 'COUNTERREVOLUTIONARY', expandedLength: 20, gridSize: 5, ruleset: 'quartz', veinHits: 2, isTapChain: true });
  assert.ok(tt.scrollLeft > 0, `Long trace scrolls to expose ending (got scrollLeft=${tt.scrollLeft})`);

  ui.updateTracePreview({ phase: 'empty', gridSize: 4, ruleset: 'quartz', showRound1Cue: true });
  assert.equal(tt.scrollLeft, 0, 'Empty phase resets scrollLeft to 0');
});

test('W2-S3-04: renderAssayList places empty-state action button FIRST above optional advice with focus-aware scroll', async () => {
  const env = makeFakeDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000 });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    createCanvas: (w = 256, h = 256) => ({ width: w, height: h, style: {}, getContext: () => env.mockCtx }),
    clock, dict, cubesData, specimensData: specData, seed: 42,
  });

  try {
    const noSpec = ['Z','Z','Z','Z','X','X','X','X','V','K','J','W','C','A','T','S'];
    ctrl.hooks.act('setForcedBoard', { faces: noSpec, veinIndices: [1, 10], mode: 'solo', durationSec: 180 });
    ctrl.hooks.act('triggerAutoCommit', { immediateAssay: true });
    ctrl.hooks.act('selectAssayTab', 'finds');

    const list = env.byId.get('assay-word-list');
    const emp = list.children[0];
    assert.ok(emp && emp.classList.contains('assay-empty-state'), 'Empty Finds tab renders .assay-empty-state');
    assert.equal(emp.firstElementChild.tagName, 'BUTTON', 'Empty action button is placed FIRST before advice text');
    assert.equal(emp.children[1].tagName, 'P', 'Optional advice text follows the primary action button');

    // Focus triggers scrollIntoView for focus-aware scrolling
    const btn = emp.firstElementChild;
    assert.equal(btn.scrollIntoViewCalls, 0);
    btn.focus();
    assert.ok(btn.scrollIntoViewCalls >= 1, 'Focusing empty-list action ensures focus-aware scrollIntoView');
  } finally {
    ctrl.destroy();
  }
});

test('W2-S3-04: CSS guards measured wrapping .title-footer, reject wrapping, tracing clip-tail, and scroll-padding on assay list', () => {
  assert.match(CSS, /\.title-footer\{[^}]*flex-wrap:wrap/, 'Base .title-footer wraps naturally across widths');
  assert.doesNotMatch(CSS, /\.title-footer\{display:grid;grid-template-columns:repeat\(6,/, 'Rigid equal-6-column mobile footer grid removed so Specimens never spills at 130%');
  assert.match(CSS, /\.trace-pill\[data-phase="tracing"\] \.trace-pill__text\{[^}]*text-overflow:clip/, 'Long trace text clips instead of ellipsis so scrollLeft exposes ending');
  assert.match(CSS, /\.trace-pill\[data-phase="reject"\] \.trace-pill__text[^}]*white-space:normal/, 'Rejection text wraps cleanly at narrow/130% viewports');
  assert.match(CSS, /\.assay-word-list\{[^}]*scroll-padding:/, 'Assay word list defines scroll-padding for focus-ring visibility');
  assert.match(CSS, /@media\s*\(max-width:\s*359px\)\{[^}]*\.title-footer\{display:grid;/, 'W6-S2-05: narrow <360px Title footer uses balanced two-row 3+2 grid');
  assert.match(CSS, /@media\s*\(max-width:\s*359px\)\{[\s\S]*?#btn-nav-about\{grid-column:1\s*\/\s*3\}[\s\S]*?#btn-nav-howto\{grid-column:3\s*\/\s*4\}/, 'W6-S2-05: About and ? share row 2 so ? is never orphaned on 320px');
  assert.match(CSS, /@media\s*\(min-width:\s*600px\)\s*and\s*\(max-width:\s*959px\)\s*and\s*\(min-height:\s*501px\)\{[\s\S]*?\.title-hero\{flex:0 1 256px;max-height:min\(32dvh,256px\)\}[\s\S]*?\.title-hero__img\{object-position:50% 10%\}/, 'W6-S4-03: tablet-portrait 600-959px breakpoint raises .title-hero and shifts object-position so quartz spire apex clears location badge');
});

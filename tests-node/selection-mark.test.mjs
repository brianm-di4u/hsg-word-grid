// W1-B12 (W5-S2-05 + W6-S4-12) Selection Shape Mark, Forced-Colors & Stable Focus Guard Suite.
// Covers qs-style-current-mark & quartz-visual-selection-shape:
// 1. CSS reserves leading cut-in & geometric check mark on checked radios and current Assay rows,
//    preserves tab underlines, dashed buried/contested borders, strike-through, hover & disabled cues,
//    and defines explicit forced-colors checked/current/selected/pressed rules separate from :focus-visible.
// 2. Compact icon controls carry matching accessible names (including dynamic Lookup <WORD>).
// 3. Rival picker and Assay rows mount .choice-mark (aria-hidden="true") with stable IDs,
//    reserve ✦ strictly for earned Specimen awards (not buried/missed Specimens or selection state),
//    keep one current/checked item, and restore focus & scrollTop by stable identity after Lookup.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createUiController } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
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
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
  };
  return { width: w, height: h, style: {}, getContext: () => ctx };
}

function makeMockDom() {
  const nodes = new Map();
  const docListeners = new Map();
  let activeEl = null;

  function makeNode(tag, id = '') {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    let _id = id;
    const node = {
      tagName: tag.toUpperCase(),
      get id() { return _id; },
      set id(v) {
        if (_id && nodes.get(_id) === node) nodes.delete(_id);
        _id = String(v || '');
        if (_id) nodes.set(_id, node);
      },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [],
      parentNode: null,
      isConnected: true,
      disabled: false,
      value: '',
      scrollTop: 0,
      _text: '',
      get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        this._text = String(v ?? '');
        for (const c of this.children) { c.parentNode = null; c.isConnected = false; }
        this.children.length = 0;
      },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c); },
      classList: {
        add(...cs) { for (const c of cs) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') node.id = String(v);
        if (k === 'class') node.className = String(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        if (c && typeof c === 'object') {
          c.parentNode = node;
          c.isConnected = node.isConnected;
          node.children.push(c);
          if (c.id) nodes.set(c.id, c);
        }
        return c;
      },
      removeChild(c) {
        const i = node.children.indexOf(c);
        if (i >= 0) {
          node.children.splice(i, 1);
          c.parentNode = null;
          c.isConnected = false;
        }
        return c;
      },
      replaceChildren(...cs) {
        for (const old of node.children) {
          old.parentNode = null;
          old.isConnected = false;
          if (old.id && nodes.get(old.id) === old) nodes.delete(old.id);
        }
        node.children.length = 0;
        node._text = '';
        for (const c of cs) node.appendChild(c);
      },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = ev || { type: '' };
        if (!e.target) e.target = node;
        for (const fn of listeners.get(e.type) || []) fn(e);
        return true;
      },
      click() { node.dispatchEvent({ type: 'click', target: node, preventDefault() {}, stopPropagation() {} }); },
      focus() { activeEl = node; },
      closest(sel) {
        const parts = sel.split(',').map((s) => s.trim());
        let cur = node;
        while (cur) {
          for (const p of parts) {
            if (p === '[hidden]' && cur.hasAttribute('hidden')) return cur;
            if (p === '[inert]' && cur.hasAttribute('inert')) return cur;
            if (p === '[aria-hidden="true"]' && cur.getAttribute('aria-hidden') === 'true') return cur;
          }
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const matchOne = (el, s) => {
          s = s.trim();
          if (s.startsWith('.')) return el.classList.contains(s.slice(1));
          const am = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (am) return am[2] === undefined ? el.hasAttribute(am[1]) : el.getAttribute(am[1]) === am[2];
          if (s.startsWith('button')) return el.tagName === 'BUTTON' && !el.disabled && !el.hasAttribute('hidden');
          if (s.startsWith('input')) return el.tagName === 'INPUT' && !el.disabled && !el.hasAttribute('hidden');
          if (s.startsWith('[tabindex]')) return el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1';
          return el.tagName === s.toUpperCase();
        };
        const selectors = sel.split(',').map((s) => s.trim());
        const walk = (el) => {
          for (const ch of el.children) {
            if (selectors.some((s) => matchOne(ch, s))) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    };
    if (id) nodes.set(id, node);
    return node;
  }

  const docEl = makeNode('html');
  const body = makeNode('body');
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'sheet-backdrop',
    'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'aria-grid-mount', 'sluice-canvas',
    'tray-wrap', 'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-pct',
    'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list', 'workbench-rail',
    'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip',
    'btn-s06-latch', 'btn-s06-latch-label', 's06-classic-row', 'btn-s06-classic', 'btn-s06-back',
    'veil-paused', 'expiry-banner', 'expiry-autobank',
    'btn-pause', 'btn-mute', 'ico-mute-use', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-assay-rotate',
    'btn-glint', 'glint-count', 'practice-mark', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram',
    'nk06-classic-plate', 'btn-finish-assay', 'btn-finish-assay-label', 'confirm-relaxed',
    'pause-rail', 'btn-pause-resume-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish',
    'btn-pause-save-exit', 'btn-pause-save-exit-label', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit', 'pause-inline-confirm', 'pause-confirm-text',
    'btn-pause-confirm-yes', 'btn-pause-confirm-no', 'pause-quality-group', 'pause-quality-status',
    'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest',
    'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text',
    'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram', 'rival-outcome-seal', 'btn-beat1-skip',
    'tally-player-gross', 'tally-player-net', 'tally-contested-count', 'tally-rival-lbl', 'tally-rival-gross', 'tally-rival-net',
    'beat1b-list', 'btn-heartbreaker', 'heartbreaker-text', 'btn-share-score', 'share-score-value',
    'assay-specimen-box', 'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label',
    'btn-assay-open-case', 'assay-od1-footer', 'assay-forensics', 'assay-tabs',
    'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body',
    'btn-assay-wordcheck', 'btn-assay-wordcheck-mini', 'assay-word-list',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label',
    'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title',
    's03-mode-tabs', 'mtab-solo', 'mtab-rival', 'mtab-relaxed', 'mtab-daily',
    's03-rival-section', 's03-rival-list', 's03-rival-tag', 's03-rival-boast',
    's03-daily-section', 's03-relaxed-section', 's03-grid-section', 's03-dur-section', 's03-orient-group', 's03-orient-hint',
    'opt-grid-4', 'opt-grid-5', 'opt-dur-120', 'opt-dur-180', 'opt-dur-300',
    'btn-s03-classic', 'btn-s03-launch', 'btn-s03-launch-label', 'btn-s03-close', 'btn-mode-settings',
    'btn-more-modes', 'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue',
    'btn-continue-game', 'continue-cta-meta', 'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'title-specimen-peek', 'title-specimen-peek-text', 'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto',
    's05-tabs', 'rtab-howto', 'rtab-settings', 'rpanel-howto', 'rpanel-settings', 's05-od1-badge',
    'set-motion-group', 'set-scale-group', 'set-hand-group', 'set-orient-group', 'set-quality-group', 'set-quality-status',
    'btn-reset-save', 'reset-inline-confirm', 'btn-reset-confirm-yes', 'btn-reset-confirm-no',
    'btn-s04-back', 'btn-s04-back-label', 's04-telemetry', 's04-tray-tabs', 'specimen-case-body',
    'btn-s05-close', 'btn-s12-close', 'btn-s13-close',
    'wc-form', 'wc-input', 'btn-wc-submit', 'wc-result', 'wc-result-word', 'wc-result-badge', 'wc-result-spec',
    'wc-result-detail', 'wc-result-inflect', 'wc-result-senses', 'about-art-credit', 'btn-nk07-seal',
  ];
  for (const id of ids) makeNode(id.startsWith('btn-') || id.startsWith('ftab-') || id.startsWith('mtab-') || id.startsWith('rtab-') || id.startsWith('opt-') ? 'button' : 'div', id);

  // Wire key parent-child structures for querySelectorAll inside groups/sheets
  const ftabs = nodes.get('assay-tabs');
  for (const t of ['finds', 'near', 'veins', 'all']) {
    const b = nodes.get(`ftab-${t}`);
    b.setAttribute('role', 'tab');
    b.setAttribute('data-tab', t);
    ftabs.appendChild(b);
  }
  const sheetWc = nodes.get('sheet-wordcheck');
  sheetWc.appendChild(nodes.get('btn-s13-close'));
  sheetWc.appendChild(nodes.get('wc-input'));
  sheetWc.setAttribute('hidden', '');

  const doc = {
    documentElement: docEl,
    body,
    get activeElement() { return activeEl; },
    getElementById: (id) => nodes.get(id) || null,
    createElement: (tag) => makeNode(tag),
    createTextNode: (t) => ({ textContent: String(t ?? '') }),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    querySelector: (sel) => body.querySelector(sel),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
  };
  return doc;
}

function makeMockWindow(w = 1280, h = 800) {
  return {
    innerWidth: w, innerHeight: h, devicePixelRatio: 1,
    location: { protocol: 'http:', search: '', href: 'http://localhost/' },
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
  };
}

test('W5-S2-05 CSS contract: non-color check & cut-in markers, forced-colors checked/current separation, hover/disabled cues', () => {
  // 1. Checked segmented radio carries a leading cut-in border + geometric check pseudo-element
  assert.match(CSS, /\.seg-btn\[aria-checked="true"\][^}]*border-left-width:/, '.seg-btn[aria-checked="true"] sets leading cut-in border-left-width');
  assert.match(CSS, /\.seg-btn\[aria-checked="true"\]::before\{[^}]*border-right:[^}]*border-bottom:[^}]*rotate\(45deg\)/, '.seg-btn[aria-checked="true"]::before draws non-color border checkmark');

  // 2. Rival card & Assay current row define .choice-mark check shape + leading cut-in border
  assert.match(CSS, /\.rival-card\[aria-checked="true"\][^}]*border-left-width:/, '.rival-card[aria-checked="true"] sets leading cut-in border-left-width');
  assert.match(CSS, /\.assay-word-row\[aria-current="true"\][^}]*border-left-width:/, '.assay-word-row[aria-current="true"] sets leading cut-in border-left-width');
  assert.match(CSS, /\.choice-mark/, 'CSS styles .choice-mark shape indicator');
  assert.match(CSS, /\.choice-mark::after\{[^}]*border-right:[^}]*border-bottom:[^}]*rotate\(45deg\)/, '.choice-mark::after renders non-color checkmark shape');

  // 3. Forced-colors explicitly handles checked & current, preserves tab underline, and isolates :focus-visible outline
  const fcMatch = CSS.match(/@media \(forced-colors: active\)\{([\s\S]*?)\n\}/);
  assert.ok(fcMatch, 'CSS includes @media (forced-colors: active) block');
  const fc = fcMatch[1];
  assert.match(fc, /\[aria-checked="true"\]/, 'forced-colors styles [aria-checked="true"]');
  assert.match(fc, /\[aria-current="true"\]/, 'forced-colors styles [aria-current="true"]');
  assert.match(fc, /\.tab-btn\[aria-selected="true"\]\{[^}]*border-bottom-width:/, 'forced-colors preserves selected tab bottom underline');
  assert.equal(/focus-visible[^}]*\[aria-selected="true"\]|focus-visible[^}]*\[aria-pressed="true"\]/.test(fc), false, 'forced-colors keeps :focus-visible outline strictly separate from selected/pressed states');
  assert.match(fc, /:focus-visible\{outline:3px solid Highlight/, 'forced-colors gives :focus-visible its own 3px Highlight outline');

  // 4. Preserves contested dashed/strike, buried dashed, disabled (opacity: 1), and hover cues
  assert.match(CSS, /\.assay-word-row--contested\{[^}]*border-style:dashed/, 'Preserves contested dashed border');
  assert.match(CSS, /\.assay-word-row--contested \.assay-word-row__word\{[^}]*line-through/, 'Preserves contested strike-through');
  assert.match(CSS, /\.assay-word-row--specimen-buried\{[^}]*border-style:dashed;[^}]*border-color:var\(--spec2\)/, 'Preserves buried Specimen dashed rose border');
  assert.match(CSS, /\.assay-word-row:hover/, 'Provides hover cue on Assay word rows');
  assert.match(CSS, /\.rival-card:hover/, 'Provides hover cue on Rival picker cards');
  assert.match(CSS, /:disabled\{[^}]*opacity:1/, 'Disabled state preserves opacity: 1 (CD-WF5-05)');
});

test('W5-S2-05 accessible names: compact icon controls match visible labels & update dynamically for Assay Lookup', async () => {
  // Static HTML checks: visible label matches accessible name (WCAG 2.5.3 Label in Name)
  assert.match(HTML, /id="btn-assay-wordcheck"[^>]*aria-label="Lookup[^"]*"/, '#btn-assay-wordcheck aria-label starts with visible "Lookup"');
  assert.match(HTML, /id="btn-assay-wordcheck-mini"[^>]*aria-label="Lookup[^"]*"/, '#btn-assay-wordcheck-mini compact icon aria-label matches "Lookup"');
  assert.match(HTML, /id="btn-od1-chip"[^>]*aria-label="Unsaved[^"]*"/, '#btn-od1-chip aria-label includes visible "Unsaved"');
  assert.match(HTML, /id="btn-s04-back"[^>]*aria-label="Back[^"]*"/, '#btn-s04-back aria-label starts with visible "Back"');
  assert.match(HTML, /id="btn-nav-howto"[^>]*aria-label="How to Play"/, '#btn-nav-howto compact ? icon has accessible name');

  // Dynamic check via game controller: selecting QUARTZ updates both Lookup controls' aria-labels
  const dict = await getDict();
  const doc = makeMockDom();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ claimed; PINE buried
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');

  assert.equal(doc.getElementById('btn-assay-wordcheck').getAttribute('aria-label'), 'Lookup QUARTZ', 'Card Lookup button aria-label tracks selected word');
  assert.equal(doc.getElementById('btn-assay-wordcheck-mini').getAttribute('aria-label'), 'Lookup QUARTZ', 'Compact mini Lookup icon aria-label tracks selected word');
  ctrl.destroy();
});

test('W6-S4-12 DOM & focus contract: Rival .choice-mark, Assay .choice-mark, star reserved for earned awards, and Lookup focus restore by stable ID', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });

  // 1. Rival picker cards mount aria-hidden .choice-mark and keep exactly one checked radio
  const ui = createUiController({ document: doc, window: win, clock: clk });
  ui.openModeDrawer({ rivalId: 'holloway' });
  const rivalCards = doc.getElementById('s03-rival-list').querySelectorAll('.rival-card');
  assert.equal(rivalCards.length, 4, '4 Rival cards rendered');
  for (const card of rivalCards) {
    const mk = card.querySelector('.choice-mark');
    assert.ok(mk, `${card.id} mounts .choice-mark indicator`);
    assert.equal(mk.getAttribute('aria-hidden'), 'true', `${card.id} .choice-mark is aria-hidden="true"`);
  }
  const checkedRivals = rivalCards.filter((c) => c.getAttribute('aria-checked') === 'true');
  assert.equal(checkedRivals.length, 1, 'Exactly one Rival card checked');
  assert.equal(checkedRivals[0].id, 'rival-opt-holloway', 'Holloway checked');
  ui.destroy();

  // 2. Assay word rows mount .choice-mark, stable IDs, reserve ✦ for earned Specimens only, and restore focus/scroll after Lookup
  const doc2 = makeMockDom();
  const ctrl = createGameController({
    document: doc2, window: makeMockWindow(1280, 800), clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ claimed (earned Specimen); PINE buried (unearned)
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  ctrl.hooks.act('selectAssayTab', 'finds');
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');

  const list = doc2.getElementById('assay-word-list');
  const rows = list.querySelectorAll('.assay-word-row');
  const quartzRow = rows.find((r) => r.getAttribute('data-word') === 'QUARTZ');
  const pineRow = rows.find((r) => r.getAttribute('data-word') === 'PINE');

  assert.ok(quartzRow, 'QUARTZ row present');
  assert.equal(quartzRow.id, 'assay-row-QUARTZ', 'Assay row has stable ID assay-row-QUARTZ');
  assert.ok(quartzRow.querySelector('.choice-mark'), 'QUARTZ row mounts .choice-mark');
  assert.equal(quartzRow.querySelector('.choice-mark').getAttribute('aria-hidden'), 'true', 'Assay .choice-mark is aria-hidden="true"');
  assert.equal(quartzRow.getAttribute('aria-current'), 'true', 'QUARTZ marked aria-current="true"');
  assert.equal(rows.filter((r) => r.getAttribute('aria-current') === 'true').length, 1, 'Strictly one current row');
  assert.ok(quartzRow.querySelector('.assay-word-row__word').textContent.includes('✦'), 'Earned claimed Specimen keeps ✦ star');

  assert.ok(pineRow, 'Buried Specimen PINE row present');
  assert.equal(pineRow.id, 'assay-row-PINE', 'Buried row has stable ID assay-row-PINE');
  assert.equal(pineRow.classList.contains('assay-word-row--specimen-buried'), true, 'Buried Specimen preserves dashed class');
  assert.equal(pineRow.querySelector('.assay-word-row__word').textContent.includes('✦'), false, 'Star ✦ is reserved for earned status (not unearned buried Specimen)');

  // Focus #assay-row-QUARTZ, set scrollTop, open Lookup without overriding returnFocusId, then close Lookup -> focus & scroll restore by stable ID
  quartzRow.focus();
  list.scrollTop = 148;
  ctrl.hooks.act('openWordCheck', { word: 'QUARTZ' });
  assert.equal(ctrl.hooks.getState().screen, 'S13_WORD_CHECK', 'Lookup opened');
  ctrl.hooks.act('closeSheet');
  assert.equal(doc2.activeElement?.id, 'assay-row-QUARTZ', 'Closing Lookup restores focus by stable identity to rebuilt #assay-row-QUARTZ');
  assert.equal(doc2.activeElement?.isConnected, true, 'Restored focus node is connected live row');
  assert.equal(list.scrollTop, 148, 'Closing Lookup restores Assay list scrollTop after list rebuild');

  ctrl.destroy();
});

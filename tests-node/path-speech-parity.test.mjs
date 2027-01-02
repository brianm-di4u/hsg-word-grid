// W3-B05 (W5-S5-03 — qs-path-speech):
// Verify preview, tray markers, grid descriptions, and Assay review all derive from ONE
// resolved path:
//  - NEAR through both veins (1 & 10) exposes 3x Vein Bridge ONCE in preview & grid route
//    description, ordered step coordinates at current rotation, step X of Y on cells,
//    available alternate routes (Tab on SEA), and current submit action (drag/tap/type/short),
//    with ZERO per-letter live chatter and ZERO validity/point spoilers.
//  - Classic omits 2x/3x/Vein/Bridge completely across preview, grid description, and cells.
//  - Rotation updates step coordinates synchronously across preview, grid description, and cells.
//  - Pause / stripForVeil synchronously clears grid route description & #sr-tray-route with 0 leaks.
//  - Assay Finds (claimed NEAR) and missed multi-route word (unclaimed PINE) derive every marker,
//    grid description, and review badge from the exact same resolved route across rotations.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { logicalToVisualIndex, normalizeFace } from '../src/js/board.js';
import { formatCellAriaLabel, formatTracePreviewAriaLabel, formatTrayRouteDescription } from '../src/js/aria-grid.js';
import { L3_INPUT_STATES } from '../src/js/input.js';
import { getCellRects } from '../src/js/render.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPEC_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64);
  return CACHED_DICT;
}

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S', 'E', 'Z', 'O',
  'P', 'I', 'N', 'E',
  'C', 'L', 'A', 'S',
];

function expectedStepCoords(pathIdx, faces, gridSize, rotation) {
  return pathIdx.map((lIdx) => {
    const vIdx = logicalToVisualIndex(lIdx, gridSize, rotation);
    const vr = Math.floor(vIdx / gridSize) + 1;
    const vc = (vIdx % gridSize) + 1;
    return `${normalizeFace(faces[lIdx])} row ${vr} col ${vc}`;
  });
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
  const ctx = {
    save() {}, restore() {}, clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, fill() {}, stroke() {}, clip() {},
    translate() {}, scale() {}, rotate() {}, setTransform() {}, drawImage() {}, fillText() {},
    measureText: (s) => ({ width: String(s || '').length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    setLineDash() {},
  };
  return {
    width: w, height: h, style: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }),
    addEventListener() {}, removeEventListener() {},
  };
}

function makeFakeDom() {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let activeElement = null;

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...cs) { for (const c of cs) if (c) set.add(c); el._className = [...set].join(' '); },
      remove(...cs) { for (const c of cs) set.delete(c); el._className = [...set].join(' '); },
      toggle(c, force) {
        const on = force === undefined ? !set.has(c) : Boolean(force);
        if (on) set.add(c); else set.delete(c);
        el._className = [...set].join(' ');
        return on;
      },
      contains: (c) => set.has(c),
    };
  }

  function makeEl(tag, id = '', cls = '') {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      _id: id,
      _className: cls,
      value: '',
      disabled: false,
      inert: false,
      scrollTop: 0,
      style: { setProperty(k, v) { this[k] = v; } },
      dataset: {},
      children,
      parentNode: null,
      textContent: '',
      get id() { return this._id; },
      set id(v) {
        if (this._id && byId.get(this._id) === this) byId.delete(this._id);
        this._id = String(v || '');
        if (this._id) byId.set(this._id, this);
      },
      get className() { return this._className; },
      set className(v) { this._className = String(v || ''); },
      get isConnected() {
        let p = this;
        while (p) {
          if (p === doc.body || p === doc.documentElement) return true;
          p = p.parentNode;
        }
        return false;
      },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get firstChild() { return children[0] || null; },
      setAttribute(k, v) {
        if (k === 'id') this.id = v;
        else if (k === 'class') this.className = v;
        else attrs.set(k, String(v));
      },
      getAttribute(k) {
        if (k === 'id') return this._id || null;
        if (k === 'class') return this._className || null;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) {
        if (!ch) return ch;
        if (ch.parentNode && ch.parentNode.removeChild) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        children.push(ch);
        if (ch._id) byId.set(ch._id, ch);
        return ch;
      },
      removeChild(ch) {
        const idx = children.indexOf(ch);
        if (idx >= 0) { children.splice(idx, 1); ch.parentNode = null; }
        return ch;
      },
      replaceChildren(...ns) {
        for (const c of children) c.parentNode = null;
        children.length = 0;
        for (const n of ns) this.appendChild(n);
      },
      contains(node) {
        if (!node) return false;
        if (node === this) return true;
        return children.some((c) => c.contains?.(node));
      },
      closest(sel) {
        let p = this;
        while (p) {
          if (sel.includes('[hidden]') && p.hasAttribute?.('hidden')) return p;
          if (sel.includes('[inert]') && (p.inert || p.hasAttribute?.('inert'))) return p;
          if (sel.includes('[aria-hidden="true"]') && p.getAttribute?.('aria-hidden') === 'true') return p;
          p = p.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const matchOne = (ch, s) => {
          s = s.trim();
          if (s === '[role="gridcell"]') return ch.getAttribute?.('role') === 'gridcell';
          if (s === '[data-word]') return ch.hasAttribute?.('data-word');
          if (s === '[role="tab"]') return ch.getAttribute?.('role') === 'tab';
          if (s.includes('button') && ch.tagName === 'BUTTON' && !ch.disabled && !ch.hasAttribute?.('hidden')) return true;
          return false;
        };
        const parts = sel.split(',');
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (parts.some((p) => matchOne(ch, p))) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      addEventListener(t, fn) {
        if (!listeners.has(t)) listeners.set(t, new Set());
        listeners.get(t).add(fn);
      },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return e;
      },
      click() { return this.dispatchEvent({ type: 'click', detail: 1 }); },
      focus() { activeElement = this; },
      scrollIntoView() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 }),
    };
    el.classList = makeClassList(el);
    if (cls) for (const c of cls.split(/\s+/)) if (c) el.classList.add(c);
    if (id) byId.set(id, el);
    return el;
  }

  const doc = {
    hidden: false,
    documentElement: null,
    body: null,
    get activeElement() { return activeElement; },
    set activeElement(v) { activeElement = v; },
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t || '') }),
    getElementById: (id) => {
      const el = byId.get(id) || null;
      return el && el.isConnected ? el : null;
    },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { target: activeElement || doc.body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return e;
    },
  };
  doc.documentElement = makeEl('html');
  doc.body = makeEl('body');
  doc.documentElement.appendChild(doc.body);

  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'sheet-backdrop',
    'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'sr-live-polite', 'sr-live-assertive', 'back-note',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'tray-stage', 'tray-wrap', 'aria-grid-mount', 'veil-prestart', 'veil-paused', 'expiry-banner', 'expiry-autobank',
    'btn-pause', 'btn-mute', 'ico-mute-use', 'practice-mark', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-rotate-ccw', 'btn-rotate-cw',
    'workbench-rail', 'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list', 'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'pause-rail', 'btn-pause-resume-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-wordcheck', 'btn-pause-restart', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'assay-s11-score', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'btn-assay-rotate',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-nearmiss-ico',
    'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram', 'rival-outcome-seal', 'btn-beat1-skip',
    'tally-player-gross', 'tally-player-net', 'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'btn-heartbreaker', 'heartbreaker-text', 'btn-share-score', 'share-score-value', 'assay-specimen-box',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case', 'assay-od1-footer',
    'assay-forensics', 'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'assay-word-list',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-wordcheck-mini', 'btn-assay-title',
  ];
  for (const id of ids) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : 'div';
    const el = makeEl(tag, id);
    if (id.startsWith('ftab-')) { el.setAttribute('role', 'tab'); el.setAttribute('data-tab', id.slice(5)); }
    doc.body.appendChild(el);
  }
  const tabsWrap = byId.get('assay-tabs');
  for (const id of ['ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all']) tabsWrap.appendChild(byId.get(id));

  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://127.0.0.1:8765', href: 'http://127.0.0.1:8765/index.html', search: '' },
    navigator: { userAgent: 'MockDesktop' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  };
  win.parent = win;
  return { doc, win, byId, storage: makeMemoryStorage() };
}

test('W5-S5-03 (qs-path-speech): Pure helpers format unified step order, combined 3x Vein Bridge once, submit action without oracle spoilers, and Classic neutrality', () => {
  // Dragging NEAR ([10,5,1,2] on FIXTURE_4X4, rot=0)
  const dragLabel = formatTracePreviewAriaLabel({
    phase: 'tracing',
    text: 'NEAR',
    word: 'NEAR',
    ruleset: 'quartz',
    gridSize: 4,
    expandedLength: 4,
    veinHits: 2,
    isDragChain: true,
    path: [10, 5, 1, 2],
    faces: FIXTURE_4X4,
    rotation: 0,
  });
  assert.match(dragLabel, /NEAR/, 'includes word');
  assert.equal((dragLabel.match(/3x Vein Bridge/gi) || []).length, 1, `mentions 3x Vein Bridge once (got "${dragLabel}")`);
  assert.doesNotMatch(dragLabel, /2x Quartz Vein/i, 'does not contradict 3x bridge with 2x label');
  assert.match(dragLabel, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i, `includes ordered step coordinates (got "${dragLabel}")`);
  assert.match(dragLabel, /lift to submit/i, `includes drag submit action (got "${dragLabel}")`);
  assert.doesNotMatch(dragLabel, /valid|invalid|point|specimen/i, 'zero validity/point/specimen oracle spoilers while tracing');

  // Short tap chain below minLen says need 3+ letters without oracle spoiler
  const shortTapLabel = formatTracePreviewAriaLabel({
    phase: 'tracing',
    text: 'NE',
    word: 'NE',
    ruleset: 'quartz',
    gridSize: 4,
    expandedLength: 2,
    veinHits: 1,
    isTapChain: true,
    showClaimChip: false,
    path: [10, 5],
    faces: FIXTURE_4X4,
    rotation: 0,
  });
  assert.match(shortTapLabel, /2x Quartz Vein/i);
  assert.match(shortTapLabel, /2 steps: N row 3 col 3, E row 2 col 2/i);
  assert.match(shortTapLabel, /need 3\+ letters/i, `short chain states minimum length action (got "${shortTapLabel}")`);
  assert.doesNotMatch(shortTapLabel, /valid|invalid|point|specimen/i);

  // Classic omits multiplier completely
  const classicLabel = formatTracePreviewAriaLabel({
    phase: 'tracing',
    text: 'NEAR',
    word: 'NEAR',
    ruleset: 'classic',
    gridSize: 4,
    expandedLength: 4,
    veinHits: 2,
    isDragChain: true,
    path: [10, 5, 1, 2],
    faces: FIXTURE_4X4,
    rotation: 0,
  });
  assert.doesNotMatch(classicLabel, /2x|3x|vein|bridge/i, `Classic omits multiplier (got "${classicLabel}")`);
  assert.match(classicLabel, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i);

  // Active cell label includes step X of Y while keeping 3x Vein Bridge on bridged vein cell
  const cellBridge = formatCellAriaLabel({
    face: 'N', vr: 2, vc: 2, isAssay: false, isVein: true, isBridge: true,
    ruleset: 'quartz', selectedStep: 1, selectedTotal: 4,
  });
  assert.match(cellBridge, /3x Vein Bridge/);
  assert.doesNotMatch(cellBridge, /2x Quartz Vein/);
  assert.match(cellBridge, /selected step 1 of 4/i, `active cell includes total step count (got "${cellBridge}")`);
});

test('W5-S5-03 (qs-path-speech): Live controller unifies preview, grid route description, cells across drag/tap/type/Tab/rotate/Classic, scrubs 0ms on pause, and matches Assay Finds + rotated missed route', async () => {
  const dict = await getDict();
  const env = makeFakeDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000 });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    canvas: makeMockCanvas(), createCanvas: () => makeMockCanvas(),
    forceWebGL: 'off', syncBoot: true, artOff: true, audioMuted: true, testMode: true,
    clock, dict, cubesData: CUBES_DATA, specimensData: SPEC_DATA, seed: 42,
  });

  try {
    // 1. Quartz 4x4: trace NEAR ([10,5,1,2] across veins 1 & 10) without submitting -> verify unified preview + grid description + cells + zero per-letter live chatter
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
    });
    const polite = env.byId.get('sr-live-polite');
    polite.textContent = '';
    ctrl.act('tracePath', { path: [10, 5, 1, 2], submit: false });
    clock.advance(450);

    const preview = env.byId.get('btn-trace-preview');
    const grid = env.byId.get('aria-grid-mount').children[0];
    assert.ok(grid && grid.getAttribute('role') === 'grid', 'mounted role="grid" element exists');
    const previewLbl = preview.getAttribute('aria-label') || '';
    const gridDesc = grid.getAttribute('aria-description') || '';
    const descId = grid.getAttribute('aria-describedby') || '';
    const descNode = descId ? env.doc.getElementById(descId) : null;

    assert.equal(polite.textContent, '', 'per-step tracing emits ZERO live-region chatter');
    assert.match(previewLbl, /NEAR/);
    assert.equal((previewLbl.match(/3x Vein Bridge/gi) || []).length, 1, `preview exposes 3x Vein Bridge once ("${previewLbl}")`);
    assert.match(previewLbl, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i, `preview lists ordered step coordinates ("${previewLbl}")`);
    assert.doesNotMatch(previewLbl, /valid|invalid|point|specimen/i, 'preview leaks no validity/point spoilers');

    assert.ok(gridDesc.length > 0, 'grid exposes non-empty aria-description for active route');
    assert.equal(descNode?.textContent, gridDesc, '#sr-tray-route linked via aria-describedby matches aria-description');
    assert.equal((gridDesc.match(/3x Vein Bridge/gi) || []).length, 1, `grid description exposes 3x Vein Bridge once ("${gridDesc}")`);
    assert.match(gridDesc, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i, `grid description matches exact same step order ("${gridDesc}")`);

    // Cell labels match exact same ordered path (selected step 1..4 of 4) and distinct 3x Vein Bridge on vein cells 1 & 10
    const cells = grid.querySelectorAll('[role="gridcell"]');
    const selCells = cells.filter((c) => c.getAttribute('aria-selected') === 'true');
    assert.equal(selCells.length, 4, '4 selected gridcells for NEAR');
    const bridgeCells = selCells.filter((c) => /3x Vein Bridge/.test(c.getAttribute('aria-label') || ''));
    assert.equal(bridgeCells.length, 2, 'both bridged vein cells carry 3x Vein Bridge');
    assert.ok(selCells.every((c) => /selected step [1-4] of 4/i.test(c.getAttribute('aria-label') || '')), 'every selected cell states step X of 4');

    // 2. Rotate 90 CW while chain is held -> preview, grid description, AND cells ALL update synchronously to rotated visual coordinates!
    ctrl.act('rotate', 1);
    const rotCoords = expectedStepCoords([10, 5, 1, 2], FIXTURE_4X4, 4, 1);
    const rotPreviewLbl = preview.getAttribute('aria-label') || '';
    const rotGridDesc = grid.getAttribute('aria-description') || '';
    for (const stepTxt of rotCoords) {
      assert.ok(rotPreviewLbl.includes(stepTxt), `rotated preview includes "${stepTxt}" (got "${rotPreviewLbl}")`);
      assert.ok(rotGridDesc.includes(stepTxt), `rotated grid description includes "${stepTxt}" (got "${rotGridDesc}")`);
    }

    // 3. Pause synchronously clears grid route description & #sr-tray-route in 0ms (zero leak under cover!)
    ctrl.act('pause');
    assert.equal(grid.getAttribute('aria-description'), null, 'pause strips aria-description from grid in 0ms');
    assert.equal(grid.getAttribute('aria-describedby'), null, 'pause strips aria-describedby from grid in 0ms');
    assert.equal(descNode?.textContent || '', '', 'pause empties #sr-tray-route in 0ms');
    assert.equal(preview.getAttribute('aria-label'), 'Sluice tray covered', 'pause scrubs preview aria-label');
    ctrl.act('resume');

    // 4. Keyboard typing multi-route SEA -> Tab cycles between 2x vein route [4,5,1] and 1x route [15,11,14]
    ctrl.act('rotate', -1); // back to rot=0
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    for (const k of ['s', 'e', 'a']) env.doc.dispatchEvent({ type: 'keydown', key: k });
    const sea1Preview = preview.getAttribute('aria-label') || '';
    const sea1Grid = grid.getAttribute('aria-description') || '';
    assert.match(sea1Preview, /2x Quartz Vein/i, `SEA path 1 has 2x Quartz Vein ("${sea1Preview}")`);
    assert.match(sea1Preview, /path 1 of 2/i);
    assert.match(sea1Preview, /Enter to submit/i);
    assert.match(sea1Grid, /2x Quartz Vein/i, `SEA grid desc path 1 matches ("${sea1Grid}")`);
    assert.match(sea1Grid, /path 1 of 2/i);

    env.doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    const sea2Preview = preview.getAttribute('aria-label') || '';
    const sea2Grid = grid.getAttribute('aria-description') || '';
    assert.doesNotMatch(sea2Preview, /2x Quartz Vein|3x Vein Bridge/i, `SEA path 2 drops 2x bonus ("${sea2Preview}")`);
    assert.match(sea2Preview, /path 2 of 2/i);
    assert.match(sea2Grid, /path 2 of 2/i);
    assert.match(sea2Grid, /S row 4 col 4, E row 3 col 4, A row 4 col 3/i, `SEA path 2 grid desc tracks cycled route ("${sea2Grid}")`);
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });

    // 5. Claim NEAR (bridged 3x), leave PINE unclaimed -> finish round -> inspect Finds (NEAR) and missed word (PINE) in Assay across rotation
    ctrl.act('tracePath', { path: [10, 5, 1, 2], submit: true }); // Claim NEAR (+6, 3x)
    ctrl.act('finishRound', { immediateAssay: true });
    clock.advance(500);
    ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    ctrl.act('selectAssayTab', 'finds');
    ctrl.act('selectAssayWord', 'NEAR');

    const assayNearDesc = grid.getAttribute('aria-description') || '';
    assert.match(assayNearDesc, /NEAR/, `Assay grid desc names NEAR ("${assayNearDesc}")`);
    assert.equal((assayNearDesc.match(/3x Vein Bridge/gi) || []).length, 1, `Assay grid desc names 3x Vein Bridge once ("${assayNearDesc}")`);
    assert.match(assayNearDesc, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i);

    // Inspect missed multi-route word PINE across rotation 0 -> 1: grid desc, cell Steps, and state.assaySelectedPath MUST derive from ONE resolved path!
    ctrl.act('selectAssayTab', 'all');
    ctrl.act('selectAssayWord', 'PINE');
    for (const rot of [0, 1]) {
      if (rot === 1) ctrl.act('rotate', 1);
      const st = ctrl.getState();
      const expected = expectedStepCoords(st.assaySelectedPath, FIXTURE_4X4, 4, rot);
      const aDesc = grid.getAttribute('aria-description') || '';
      assert.match(aDesc, /PINE/i);
      for (const s of expected) {
        assert.ok(aDesc.includes(s), `Assay missed PINE rot=${rot} grid desc matches resolved path step "${s}" (got "${aDesc}")`);
      }
      const stepCells = grid.querySelectorAll('[role="gridcell"]').filter((c) => /Step \d+ of 4/.test(c.getAttribute('aria-label') || ''));
      assert.equal(stepCells.length, 4, `Assay missed PINE rot=${rot} marks 4 Step cells`);
    }

    // 6. Classic mode on exact same NEAR [10,5,1,2]: omits 2x/3x/Vein/Bridge everywhere!
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic',
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
    });
    ctrl.act('tracePath', { path: [10, 5, 1, 2], submit: false });
    const cPreview = preview.getAttribute('aria-label') || '';
    const cGridDesc = grid.getAttribute('aria-description') || '';
    assert.doesNotMatch(cPreview, /2x|3x|vein|bridge/i, `Classic preview omits multiplier ("${cPreview}")`);
    assert.doesNotMatch(cGridDesc, /2x|3x|vein|bridge/i, `Classic grid desc omits multiplier ("${cGridDesc}")`);
    assert.match(cPreview, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i);
    assert.match(cGridDesc, /4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i);
    const cCells = grid.querySelectorAll('[role="gridcell"]').filter((c) => c.getAttribute('aria-selected') === 'true');
    assert.ok(cCells.every((c) => !/2x|3x|vein|bridge/i.test(c.getAttribute('aria-label') || '')), 'Classic cells omit vein/bridge markers');
  } finally {
    ctrl.destroy();
  }
});

test('W6-S5-01: DRAG_TRACE_ACTIVE emits lift-to-submit and need-N+-letters ARIA cues across preview and tray route, switching cleanly on tap and keyboard', async () => {
  const dict = await getDict();

  // 1. Unit check on formatTrayRouteDescription for 4x4 and 5x5 DRAG_TRACE_ACTIVE
  const faces4 = [
    'P', 'I', 'N', 'E',
    'S', 'A', 'R', 'T',
    'Q', 'U', 'L', 'O',
    'C', 'D', 'M', 'G',
  ];
  const d4Short = formatTrayRouteDescription({
    path: [0, 1], faces: faces4, gridSize: 4, rotation: 0, ruleset: 'quartz',
    expandedLength: 2, traceFsmState: L3_INPUT_STATES.DRAG_TRACE_ACTIVE,
  });
  assert.match(d4Short, /need 3\+ letters/i, `4x4 2L drag route includes need 3+ letters ("${d4Short}")`);
  assert.doesNotMatch(d4Short, /lift to submit|Enter to submit|press Enter or Submit to claim/i);

  const d4Ready = formatTrayRouteDescription({
    path: [0, 1, 2], faces: faces4, gridSize: 4, rotation: 0, ruleset: 'quartz',
    expandedLength: 3, traceFsmState: L3_INPUT_STATES.DRAG_TRACE_ACTIVE,
  });
  assert.match(d4Ready, /lift to submit/i, `4x4 3L drag route includes lift to submit ("${d4Ready}")`);
  assert.doesNotMatch(d4Ready, /need 3\+ letters|Enter to submit|press Enter or Submit to claim/i);

  const faces5 = Array.from({ length: 25 }, (_, i) => 'PINESARTQLOCDMGBHFWKVYUXZ'[i % 25]);
  const d5Short = formatTrayRouteDescription({
    path: [0, 1, 2], faces: faces5, gridSize: 5, rotation: 0, ruleset: 'quartz',
    expandedLength: 3, traceFsmState: L3_INPUT_STATES.DRAG_TRACE_ACTIVE,
  });
  assert.match(d5Short, /need 4\+ letters/i, `5x5 3L drag route includes need 4+ letters ("${d5Short}")`);
  assert.doesNotMatch(d5Short, /lift to submit|Enter to submit/i);

  const d5Ready = formatTrayRouteDescription({
    path: [0, 1, 2, 3], faces: faces5, gridSize: 5, rotation: 0, ruleset: 'quartz',
    expandedLength: 4, traceFsmState: L3_INPUT_STATES.DRAG_TRACE_ACTIVE,
  });
  assert.match(d5Ready, /lift to submit/i, `5x5 4L drag route includes lift to submit ("${d5Ready}")`);

  // 2. Full controller integration: live pointerdown + pointermove drag on 4x4 (and 5x5) without release
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const env = makeFakeDom();
  const ctrl = createGameController({
    document: env.doc, window: env.win, clock,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(336, 336), createCanvas: makeMockCanvas,
    dict, cubesData: CUBES_DATA, specimensData: SPEC_DATA,
  });
  try {
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: [...faces4], veinIndices: [1, 10], seed: 11, startActive: true,
    });
    const grid = env.byId.get('aria-grid-mount')?.querySelector('[role="grid"]') || env.doc.getElementById('aria-grid-mount')?.children?.[0];
    const preview = env.byId.get('btn-trace-preview');
    const routeEl = env.byId.get('sr-tray-route');
    assert.ok(grid && preview && routeEl, 'ARIA grid, trace preview, and #sr-tray-route mounted');

    const cellCenter = (lIdx) => {
      const rects = ctrl.renderer.projectCellRects ? ctrl.renderer.projectCellRects() : getCellRects(ctrl.renderer.getLayout());
      return rects[lIdx];
    };
    const sendPointer = (type, lIdx, pointerId = 9) => {
      const pt = cellCenter(lIdx);
      grid.dispatchEvent({
        type, pointerId, pointerType: 'touch', button: 0, buttons: type === 'pointerup' ? 0 : 1,
        clientX: pt.cx, clientY: pt.cy, localX: pt.cx, localY: pt.cy, timeStamp: clock.now(),
      });
    };

    // First claim PINE so a claim feedback timer is active; when it expires during the held drag,
    // showEmptyPreview() -> syncActiveTracePreview() runs while fsmState === DRAG_TRACE_ACTIVE.
    ctrl.act('tracePath', { path: [0, 1, 2, 3], submit: true });
    assert.ok(ctrl.getState().foundWords.includes('PINE'), 'pre-drag claim PINE succeeds');

    // Start drag on cell 0 ('P') -> move to cell 1 ('I') -> 2-letter active drag chain
    sendPointer('pointerdown', 0);
    clock.advance(16);
    sendPointer('pointermove', 1);
    assert.equal(ctrl.input.getState().fsmState, L3_INPUT_STATES.DRAG_TRACE_ACTIVE, '2L drag is in DRAG_TRACE_ACTIVE');

    const p2Lbl = preview.getAttribute('aria-label') || '';
    const r2Txt = routeEl.textContent || '';
    const g2Desc = grid.getAttribute('aria-description') || '';
    assert.match(p2Lbl, /need 3\+ letters/i, `2L drag preview emits need 3+ letters ("${p2Lbl}")`);
    assert.doesNotMatch(p2Lbl, /lift to submit|Enter to submit|press Enter or Submit to claim/i);
    assert.match(r2Txt, /need 3\+ letters/i, `2L drag #sr-tray-route emits need 3+ letters ("${r2Txt}")`);
    assert.equal(g2Desc, r2Txt, 'grid aria-description matches #sr-tray-route on 2L drag');

    // Extend drag to cell 2 ('N') -> 3-letter active drag chain without releasing pointer
    clock.advance(16);
    sendPointer('pointermove', 2);
    assert.equal(ctrl.input.getState().fsmState, L3_INPUT_STATES.DRAG_TRACE_ACTIVE, '3L drag stays in DRAG_TRACE_ACTIVE');

    const p3Lbl = preview.getAttribute('aria-label') || '';
    const r3Txt = routeEl.textContent || '';
    const g3Desc = grid.getAttribute('aria-description') || '';
    assert.match(p3Lbl, /lift to submit/i, `3L drag preview emits lift to submit ("${p3Lbl}")`);
    assert.doesNotMatch(p3Lbl, /need 3\+ letters|Enter to submit|press Enter or Submit to claim|Submit PIN/i);
    assert.match(r3Txt, /lift to submit/i, `3L drag #sr-tray-route emits lift to submit ("${r3Txt}")`);
    assert.doesNotMatch(r3Txt, /Enter to submit|press Enter or Submit to claim/i);
    assert.equal(g3Desc, r3Txt, 'grid aria-description matches #sr-tray-route on 3L drag');

    // Advance clock past feedback banner expiry so showEmptyPreview() -> syncActiveTracePreview() fires during held drag
    clock.advance(2500);
    const p3AfterSync = preview.getAttribute('aria-label') || '';
    assert.match(p3AfterSync, /lift to submit/i, `syncActiveTracePreview preserves lift to submit ("${p3AfterSync}")`);

    // Release pointer to submit PIN
    clock.advance(16);
    sendPointer('pointerup', 2);
    assert.ok(ctrl.getState().foundWords.includes('PIN'), 'releasing 3L drag claims PIN');

    // Tap-chain switches back to tap phrasing (never 'lift to submit')
    ctrl.act('tracePath', { path: [4, 5], submit: false });
    const tap2Lbl = preview.getAttribute('aria-label') || '';
    const tap2Route = routeEl.textContent || '';
    assert.match(tap2Lbl, /need 3\+ letters/i, `2L tap preview emits need 3+ letters ("${tap2Lbl}")`);
    assert.doesNotMatch(tap2Lbl, /lift to submit/i);
    assert.match(tap2Route, /need 3\+ letters/i, `2L tap route emits need 3+ letters ("${tap2Route}")`);
    assert.doesNotMatch(tap2Route, /lift to submit/i);

    ctrl.act('tracePath', { path: [4, 5, 6], submit: false });
    const tap3Lbl = preview.getAttribute('aria-label') || '';
    const tap3Route = routeEl.textContent || '';
    assert.match(tap3Lbl, /^Submit SAR/i, `3L tap preview uses Submit phrasing ("${tap3Lbl}")`);
    assert.doesNotMatch(tap3Lbl, /lift to submit/i);
    assert.match(tap3Route, /^Submit SAR/i, `3L tap route uses Submit phrasing ("${tap3Route}")`);
    assert.doesNotMatch(tap3Route, /lift to submit/i);

    // Keyboard typing switches to 'Enter to submit' (never 'lift to submit')
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    for (const k of ['p', 'i', 'n', 'e']) env.doc.dispatchEvent({ type: 'keydown', key: k });
    const kbLbl = preview.getAttribute('aria-label') || '';
    const kbRoute = routeEl.textContent || '';
    assert.match(kbLbl, /Enter to submit/i, `keyboard preview emits Enter to submit ("${kbLbl}")`);
    assert.doesNotMatch(kbLbl, /lift to submit/i);
    assert.match(kbRoute, /Enter to submit/i, `keyboard route emits Enter to submit ("${kbRoute}")`);
    assert.doesNotMatch(kbRoute, /lift to submit/i);

    // 5x5 live drag: 3L emits 'need 4+ letters', 4L emits 'lift to submit'
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 5, durationSec: 180, ruleset: 'quartz',
      faces: [...faces5], veinIndices: [1, 13], seed: 12, startActive: true,
    });
    sendPointer('pointerdown', 0, 10);
    clock.advance(16);
    sendPointer('pointermove', 1, 10);
    clock.advance(16);
    sendPointer('pointermove', 2, 10);
    assert.equal(ctrl.input.getState().fsmState, L3_INPUT_STATES.DRAG_TRACE_ACTIVE);
    assert.match(preview.getAttribute('aria-label') || '', /need 4\+ letters/i, '5x5 3L drag preview emits need 4+ letters');
    assert.match(routeEl.textContent || '', /need 4\+ letters/i, '5x5 3L drag route emits need 4+ letters');
    clock.advance(16);
    sendPointer('pointermove', 3, 10);
    assert.match(preview.getAttribute('aria-label') || '', /lift to submit/i, '5x5 4L drag preview emits lift to submit');
    assert.match(routeEl.textContent || '', /lift to submit/i, '5x5 4L drag route emits lift to submit');
    sendPointer('pointerup', 3, 10);
  } finally {
    ctrl.destroy();
  }
});


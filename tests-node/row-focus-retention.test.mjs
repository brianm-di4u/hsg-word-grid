import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createSpecimenCaseController } from '../src/js/specimen-ui.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPEC_DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const MAIN_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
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
      scrollIntoViewCalls: 0,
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
      set className(v) {
        this._className = String(v || '');
      },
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
          if (s === '.specimen-card__toggle') return ch._className.includes('specimen-card__toggle');
          if (s === '.assay-def-card__spec') return ch._className.includes('assay-def-card__spec');
          if (s === '[data-word]') return ch.hasAttribute?.('data-word');
          if (s === '[data-tray]') return ch.hasAttribute?.('data-tray');
          if (s === '[data-tab]') return ch.hasAttribute?.('data-tab');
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
      scrollIntoView() { this.scrollIntoViewCalls++; },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 220, height: 44, right: 220, bottom: 44 }),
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
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-more-modes',
    'title-specimen-peek', 'title-specimen-peek-text',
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
    'btn-s04-back', 'btn-s04-back-label', 's04-telemetry', 's04-tray-tabs', 'specimen-case-body',
    'btn-s13-close', 'wc-form', 'wc-input', 'wc-result', 'wc-result-word', 'wc-result-badge', 'wc-result-spec', 'wc-result-detail', 'wc-result-inflect', 'wc-result-senses',
  ];
  for (const id of ids) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : id === 'wc-input' ? 'input' : 'div';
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

test('W5-S2-14 (qs-style-row-focus): Specimen card expand/collapse updates aria-expanded and detail visibility IN PLACE without detaching the focused button or resetting scroll; CSS uses inset ring on clipped full-width controls', () => {
  const env = makeFakeDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const save = {
    specimens: {
      'AR-GQ-01': { count: 2, seal: 'field_assayed', roots: ['QUARTZ'] },
      'AR-GQ-02': { count: 1, seal: 'field_assayed', roots: ['VEIN'] },
    },
  };
  const ctrl = createSpecimenCaseController({
    document: env.doc, clock: clk, specimensData: SPEC_DATA,
    getSaveState: () => save,
  });

  try {
    ctrl.render({ trayId: 'geology', saveState: save });
    const body = env.byId.get('specimen-case-body');
    body.scrollTop = 180;

    const btn1 = env.byId.get('spec-toggle-AR-GQ-01');
    const det1 = env.byId.get('spec-detail-AR-GQ-01');
    assert.ok(btn1 && det1, 'AR-GQ-01 toggle and detail exist');
    btn1.focus();
    assert.equal(btn1.getAttribute('aria-expanded'), 'false');
    assert.equal(det1.hidden, true);

    // Expand AR-GQ-01 -> MUST keep the exact same connected DOM button node and preserve scrollTop!
    btn1.click();
    assert.ok(env.doc.activeElement === btn1, 'expanding specimen card keeps exact same focused button node (not detached/rebuilt)');
    assert.equal(btn1.isConnected, true, 'activating button remains connected');
    assert.equal(btn1.getAttribute('aria-expanded'), 'true', 'aria-expanded updated in place');
    assert.equal(det1.hidden, false, 'detail panel revealed in place');
    assert.equal(body.scrollTop, 180, 'scrollTop preserved without jumping');

    // Collapse AR-GQ-01 -> still same connected DOM node
    btn1.click();
    assert.ok(env.doc.activeElement === btn1, 'collapsing keeps exact same button node');
    assert.equal(btn1.isConnected, true);
    assert.equal(btn1.getAttribute('aria-expanded'), 'false');
    assert.equal(det1.hidden, true);
    assert.equal(body.scrollTop, 180);

    // CSS inset focus ring check for clipped full-width controls (.specimen-card__toggle, .assay-word-row)
    assert.match(MAIN_CSS, /\.specimen-card__toggle:focus-visible[^}]*outline-offset\s*:\s*-/, 'specimen-card__toggle uses negative inset outline-offset inside overflow:hidden card');
    assert.match(MAIN_CSS, /\.assay-word-row:focus-visible[^}]*outline-offset\s*:\s*-/, 'assay-word-row uses negative inset outline-offset inside scrollable word list');
  } finally {
    ctrl.destroy();
  }
});

test('W5-S2-14 / W5-S5-08 (qs-style-row-focus, qs-review-focus): Assay row selection keeps connected DOM node, reveals row, announces route once, links earned QUARTZ->AR-GQ-01 & PINE->AR-OF-01 from Field Note with exact return focus, and clears empty Finds path', async () => {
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
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
    });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (+19, AR-GQ-01)
    ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE (+9, AR-OF-01)
    ctrl.act('finishRound', { immediateAssay: true });
    clock.advance(500);

    ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    ctrl.act('selectAssayTab', 'all');
    const listEl = env.byId.get('assay-word-list');
    listEl.scrollTop = 140;

    // 1. Selecting QUARTZ keeps the EXACT same connected DOM row node, reveals it, and announces its route politely
    const qRow = env.byId.get('assay-row-QUARTZ');
    assert.ok(qRow, 'QUARTZ row exists in All');
    qRow.focus();
    const polite = env.byId.get('sr-live-polite');
    polite.textContent = '';
    qRow.click();
    clock.advance(450);

    assert.ok(env.doc.activeElement === qRow, 'selecting QUARTZ keeps exact same connected DOM button node');
    assert.equal(qRow.isConnected, true, 'QUARTZ row stays connected');
    assert.equal(qRow.getAttribute('aria-current'), 'true', 'QUARTZ row marked aria-current=true');
    assert.ok(qRow.scrollIntoViewCalls >= 1, 'selected row reveals itself via scrollIntoView');
    assert.match(polite.textContent, /QUARTZ/i, `selecting Assay row announces word politely (got "${polite.textContent}")`);
    assert.match(polite.textContent, /2x Quartz Vein|step/i, `selecting Assay row announces route details (got "${polite.textContent}")`);
    assert.equal(listEl.scrollTop, 140, 'selecting a visible row does not reset list scrollTop');

    // 2. Earned QUARTZ Field Note in #assay-def-card is an interactive button opening Geology AR-GQ-01 and restoring focus & scroll on close!
    const qNoteBtn = env.byId.get('btn-assay-def-note');
    assert.ok(qNoteBtn && qNoteBtn.tagName === 'BUTTON', 'earned QUARTZ exposes interactive #btn-assay-def-note button');
    qNoteBtn.focus();
    qNoteBtn.click();
    assert.equal(ctrl.getState().screen, 'S04_SPECIMEN_CASE', 'Field Note opens Specimen Case');
    assert.equal(env.doc.activeElement?.id, 'spec-toggle-AR-GQ-01', 'QUARTZ opens Geology AR-GQ-01 focused');
    assert.equal(env.byId.get('spec-toggle-AR-GQ-01')?.getAttribute('aria-expanded'), 'true', 'AR-GQ-01 is expanded');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getState().screen, 'S11_ASSAY_BEAT3_FORENSICS', 'closing Specimen Case returns to Forensics');
    assert.equal(env.doc.activeElement?.id, 'btn-assay-def-note', 'closing Specimen Case restores focus to #btn-assay-def-note');
    assert.equal(listEl.scrollTop, 140, 'closing Specimen Case restores list scrollTop');
    assert.equal(ctrl.getState().score, 28, 'ledger score stays immutable');

    // 3. Earned PINE Field Note opens Forest AR-OF-01 and restores focus & selection on close
    const pRow = env.byId.get('assay-row-PINE');
    pRow.focus();
    pRow.click();
    assert.ok(env.doc.activeElement === pRow, 'PINE row stays connected on selection');
    const pNoteBtn = env.byId.get('btn-assay-def-note');
    assert.ok(pNoteBtn, 'earned PINE exposes interactive #btn-assay-def-note');
    pNoteBtn.focus();
    pNoteBtn.click();
    assert.equal(env.doc.activeElement?.id, 'spec-toggle-AR-OF-01', 'PINE opens Forest AR-OF-01 focused');
    assert.equal(env.byId.get('spec-toggle-AR-OF-01')?.getAttribute('aria-expanded'), 'true', 'AR-OF-01 is expanded');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getState().assaySelectedWord, 'PINE', 'PINE selection restored on return');
    assert.equal(env.doc.activeElement?.id, 'btn-assay-def-note', 'focus restored to PINE Field Note button');

    // 4. Rebuilding list via cube filter while a row had focus NEVER strands focus on a detached node
    const curRow = env.byId.get('assay-row-PINE');
    curRow.focus();
    ctrl.act('tapAssayCube', 0); // filter by Qu -> PINE not in Qu-filtered list, QUARTZ is
    assert.equal(env.doc.activeElement?.isConnected, true, 'focus after filter rebuild stays connected (never detached)');
    assert.equal(env.doc.activeElement?.id, `assay-row-${ctrl.getState().assaySelectedWord}`, 'focus moves cleanly to reconciled selected row');

    // 5. Empty Finds state clears assaySelectedPath and moves focus cleanly to empty-state button if focus was in list
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic',
      faces: ['K', 'A', 'T', 'Z', 'C', 'O', 'P', 'X', 'M', 'U', 'D', 'J', 'F', 'I', 'G', 'V'],
      veinIndices: [1, 10], seed: 42, startActive: true,
    });
    ctrl.act('finishRound', { immediateAssay: true });
    clock.advance(500);
    ctrl.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    ctrl.act('selectAssayTab', 'all');
    const anyRow = listEl.querySelector('[data-word]');
    assert.ok(anyRow, 'All tab has rows on zero-find round');
    anyRow.focus();
    ctrl.act('selectAssayTab', 'finds');
    assert.equal(ctrl.getState().assaySelectedWord, null, 'empty Finds clears assaySelectedWord');
    assert.deepEqual(ctrl.getState().assaySelectedPath, [], 'empty Finds clears assaySelectedPath');
    assert.equal(env.doc.activeElement?.isConnected, true, 'switching to empty Finds from focused row keeps focus connected');
    assert.match(env.doc.activeElement?.id || '', /^btn-assay-empty-/, 'empty Finds focuses its recovery CTA instead of detaching');
  } finally {
    ctrl.destroy();
  }
});

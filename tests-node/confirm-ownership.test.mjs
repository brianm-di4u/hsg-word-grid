import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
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
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i >= 0 ? this.parentNode.children[i + 1] || null : null;
      },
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
      insertBefore(ch, ref) {
        if (!ch) return ch;
        if (ch.parentNode && ch.parentNode.removeChild) ch.parentNode.removeChild(ch);
        ch.parentNode = this;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.push(ch);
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
          if (s.startsWith('button') && ch.tagName !== 'BUTTON') return false;
          if (s.includes(':not([disabled])') && ch.disabled) return false;
          if (s.includes(':not([hidden])') && ch.hasAttribute?.('hidden')) return false;
          if (s.includes('[role="tab"]') && ch.getAttribute?.('role') !== 'tab') return false;
          if (s.includes('[role="tablist"]') && ch.getAttribute?.('role') !== 'tablist') return false;
          if (s.includes('[role="radio"]') && ch.getAttribute?.('role') !== 'radio') return false;
          if (s.includes('.pause-actions') && !ch.classList.contains('pause-actions')) return false;
          if (s.includes('.sheet__head') && !ch.classList.contains('sheet__head')) return false;
          if (s.includes('[data-word]') && !ch.hasAttribute?.('data-word')) return false;
          if (s.includes('[data-tab]') && !ch.hasAttribute?.('data-tab')) return false;
          if (s.includes('[tabindex]:not([tabindex="-1"])') && (!ch.hasAttribute?.('tabindex') || ch.getAttribute('tabindex') === '-1')) return false;
          if (s.startsWith('a[href]') && (ch.tagName !== 'A' || !ch.hasAttribute?.('href'))) return false;
          if (s.startsWith('input') && ch.tagName !== 'INPUT') return false;
          if (s.startsWith('select') && ch.tagName !== 'SELECT') return false;
          if (s.startsWith('textarea') && ch.tagName !== 'TEXTAREA') return false;
          return true;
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
      click() {
        if (this.disabled || this.closest?.('[inert]')) return { blockedByInert: true };
        return this.dispatchEvent({ type: 'click', detail: 1 });
      },
      focus() {
        if (this.disabled || this.closest?.('[inert]')) return;
        activeElement = this;
      },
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
    getElementById: (id) => byId.get(id) || null,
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

  // Build hierarchical workbench, pause-rail, and settings structures mirroring src/index.html
  const app = makeEl('div', 'app'); doc.body.appendChild(app);
  for (const id of ['sr-live-polite', 'sr-live-assertive', 'back-note']) doc.body.appendChild(makeEl('div', id));
  const screenBoot = makeEl('section', 'screen-boot'); app.appendChild(screenBoot);
  const screenTitle = makeEl('main', 'screen-title'); app.appendChild(screenTitle);
  for (const id of ['od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip', 'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-more-modes', 'title-specimen-peek', 'title-specimen-peek-text', 'btn-nav-settings']) {
    screenTitle.appendChild(makeEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }

  const wb = makeEl('section', 'screen-workbench'); app.appendChild(wb);
  const hudTop = makeEl('header', 'hud-top'); wb.appendChild(hudTop);
  for (const id of ['hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta']) {
    hudTop.appendChild(makeEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }
  const hudTrace = makeEl('div', 'hud-trace-row'); wb.appendChild(hudTrace);
  const btnPreview = makeEl('button', 'btn-trace-preview'); hudTrace.appendChild(btnPreview);
  const tracePill = makeEl('span', 'trace-pill'); btnPreview.appendChild(tracePill);
  for (const id of ['trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge']) tracePill.appendChild(makeEl('span', id));
  const trayStage = makeEl('div', 'tray-stage'); wb.appendChild(trayStage);
  const trayWrap = makeEl('div', 'tray-wrap'); trayStage.appendChild(trayWrap);
  for (const id of ['aria-grid-mount', 'veil-prestart', 'veil-paused', 'expiry-banner', 'expiry-autobank', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 'btn-s06-latch', 'btn-s06-latch-label', 's06-classic-row', 'btn-s06-classic', 'btn-s06-back']) {
    trayWrap.appendChild(makeEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }
  const hudDeck = makeEl('footer', 'hud-deck'); wb.appendChild(hudDeck);
  for (const id of ['btn-pause', 'btn-mute', 'ico-mute-use', 'practice-mark', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-rotate-ccw', 'btn-rotate-cw']) {
    hudDeck.appendChild(makeEl(id.startsWith('btn-') ? 'button' : 'div', id));
  }

  const rail = makeEl('aside', 'workbench-rail'); wb.appendChild(rail);
  const hgCard = makeEl('div', 'hud-hourglass-card'); rail.appendChild(hgCard);
  for (const id of ['hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct']) hgCard.appendChild(makeEl('span', id));
  const deskLedger = makeEl('div', 'desktop-ledger'); rail.appendChild(deskLedger);
  for (const id of ['desktop-ledger-count', 'desktop-ledger-list']) deskLedger.appendChild(makeEl('div', id));

  const confirmRelaxed = makeEl('div', 'confirm-relaxed', 'inline-confirm');
  confirmRelaxed.setAttribute('hidden', '');
  confirmRelaxed.appendChild(makeEl('button', 'btn-relaxed-confirm-yes'));
  confirmRelaxed.appendChild(makeEl('button', 'btn-relaxed-confirm-no'));
  rail.appendChild(confirmRelaxed);

  const pauseRail = makeEl('div', 'pause-rail'); pauseRail.setAttribute('hidden', ''); rail.appendChild(pauseRail);
  pauseRail.appendChild(makeEl('button', 'btn-pause-resume-rail'));
  const pauseTabs = makeEl('div', '', 'tablist'); pauseTabs.setAttribute('role', 'tablist'); pauseRail.appendChild(pauseTabs);
  for (const [tid, sel] of [['ptab-controls', 'true'], ['ptab-options', 'false'], ['ptab-rules', 'false']]) {
    const t = makeEl('button', tid, 'tab-btn'); t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', sel); pauseTabs.appendChild(t);
  }
  const pControls = makeEl('div', 'ppanel-controls', 'tab-panel'); pauseRail.appendChild(pControls);
  pControls.appendChild(makeEl('div', 'pause-save-status'));
  byId.get('pause-save-status').appendChild(makeEl('span', 'pause-save-status-text'));
  const pActions = makeEl('div', '', 'pause-actions'); pControls.appendChild(pActions);
  for (const id of ['btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-wordcheck', 'btn-pause-restart', 'btn-pause-quit']) {
    pActions.appendChild(makeEl('button', id));
  }
  for (const id of ['btn-pause-daily-save-label', 'btn-pause-save-exit-label', 'btn-pause-wordcheck-label', 'btn-pause-restart-label']) {
    pActions.appendChild(makeEl('span', id));
  }
  const pauseConfirm = makeEl('div', 'pause-inline-confirm', 'inline-confirm'); pauseConfirm.setAttribute('hidden', ''); pControls.appendChild(pauseConfirm);
  pauseConfirm.appendChild(makeEl('p', 'pause-confirm-text'));
  pauseConfirm.appendChild(makeEl('button', 'btn-pause-confirm-yes'));
  pauseConfirm.appendChild(makeEl('button', 'btn-pause-confirm-no'));

  const pOptions = makeEl('div', 'ppanel-options', 'tab-panel'); pOptions.setAttribute('hidden', ''); pauseRail.appendChild(pOptions);
  const pRules = makeEl('div', 'ppanel-rules', 'tab-panel'); pRules.setAttribute('hidden', ''); pauseRail.appendChild(pRules);
  pRules.appendChild(makeEl('li', 'prule-trace')); pRules.appendChild(makeEl('li', 'prule-score'));

  for (const id of ['assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'assay-s11-score', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'btn-assay-rotate',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-nearmiss-ico',
    'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram', 'rival-outcome-seal', 'btn-beat1-skip',
    'tally-player-gross', 'tally-player-net', 'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'btn-heartbreaker', 'heartbreaker-text', 'btn-share-score', 'share-score-value', 'assay-specimen-box',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case', 'assay-od1-footer',
    'assay-forensics', 'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'assay-word-list',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-wordcheck-mini', 'btn-assay-title',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-about', 'sheet-wordcheck', 'btn-s04-back', 'btn-s04-back-label', 's04-telemetry', 's04-tray-tabs', 'specimen-case-body']) {
    rail.appendChild(makeEl(id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : 'div', id));
  }

  // Settings sheet with tabs and reset inline confirm
  const sheetSet = makeEl('section', 'sheet-settings', 'sheet'); sheetSet.setAttribute('hidden', ''); app.appendChild(sheetSet);
  const setHead = makeEl('header', '', 'sheet__head'); sheetSet.appendChild(setHead);
  setHead.appendChild(makeEl('button', 'btn-s05-close'));
  const s05Tabs = makeEl('div', 's05-tabs', 'tablist'); s05Tabs.setAttribute('role', 'tablist'); sheetSet.appendChild(s05Tabs);
  const rtabHowto = makeEl('button', 'rtab-howto', 'tab-btn'); rtabHowto.setAttribute('role', 'tab'); rtabHowto.setAttribute('data-stab', 'howto'); s05Tabs.appendChild(rtabHowto);
  const rtabSettings = makeEl('button', 'rtab-settings', 'tab-btn'); rtabSettings.setAttribute('role', 'tab'); rtabSettings.setAttribute('data-stab', 'settings'); s05Tabs.appendChild(rtabSettings);
  const rHowto = makeEl('div', 'rpanel-howto'); rHowto.setAttribute('hidden', ''); sheetSet.appendChild(rHowto);
  const rSettings = makeEl('div', 'rpanel-settings'); sheetSet.appendChild(rSettings);
  rSettings.appendChild(makeEl('div', 's05-od1-badge'));
  const resetZone = makeEl('div', '', 'reset-zone'); rSettings.appendChild(resetZone);
  resetZone.appendChild(makeEl('button', 'btn-reset-save'));
  const resetConfirm = makeEl('div', 'reset-inline-confirm', 'inline-confirm'); resetConfirm.setAttribute('hidden', ''); resetZone.appendChild(resetConfirm);
  resetConfirm.appendChild(makeEl('button', 'btn-reset-confirm-yes'));
  resetConfirm.appendChild(makeEl('button', 'btn-reset-confirm-no'));

  const hist = { state: null, pushState(s) { this.state = s; }, back() { this.state = null; } };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://127.0.0.1:8765', href: 'http://127.0.0.1:8765/index.html', search: '' },
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' },
    history: hist,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  };
  win.parent = win;

  return { doc, win, byId, storage: makeMemoryStorage() };
}

test('W5-S1-16 (flow_study_cancel): Study Finish focuses Keep Panning, isolates keys/repeat-Enter/pointer, preserves chain & score on cancel/Escape/Back, and enters Assay once on confirm', async () => {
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
      mode: 'relaxed', gridSize: 4, durationSec: 0, ruleset: 'quartz',
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
    });
    // Claim PINE (+9), then buffer unfinished NEAR ([10,5,1,2])
    ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true });
    ctrl.act('tracePath', { path: [10, 5, 1, 2], submit: false });
    assert.equal(ctrl.getState().score, 9);
    assert.deepEqual(ctrl.getState().activeChain, [10, 5, 1, 2]);

    // Open Study Finish confirm from #btn-finish-assay
    const btnFinish = env.byId.get('btn-finish-assay');
    btnFinish.focus();
    btnFinish.click();

    // 1. Safe default is Keep Panning (#btn-relaxed-confirm-no), NOT Finish & Assay
    assert.equal(env.byId.get('confirm-relaxed').hidden, false, 'Study Finish confirm is visible');
    assert.equal(env.doc.activeElement?.id, 'btn-relaxed-confirm-no', 'Keep Panning MUST be initial focused safe default');

    // 2. Surrounding workbench controls are inert while prompt is open
    assert.equal(env.byId.get('tray-stage').inert, true, 'tray-stage is inert while Study Finish confirm is open');
    assert.equal(env.byId.get('hud-deck').inert, true, 'hud-deck is inert while Study Finish confirm is open');
    assert.equal(env.byId.get('hud-top').inert, true, 'hud-top is inert while Study Finish confirm is open');

    // 3. Repeat Enter, typing NEAR, arrows, and pointer tap on tray are blocked while prompt is open
    const repEv = env.doc.dispatchEvent({ type: 'keydown', key: 'Enter', repeat: true });
    assert.equal(repEv.defaultPrevented, true, 'repeat Enter is blocked while inline confirm is open');
    for (const k of ['q', 'u', 'a', 'r', 't', 'z', 'ArrowRight']) env.doc.dispatchEvent({ type: 'keydown', key: k });
    assert.deepEqual(ctrl.getState().activeChain, [10, 5, 1, 2], 'background typing/arrows cannot mutate unfinished chain behind confirm');
    assert.equal(ctrl.getState().score, 9, 'background score stays unchanged');
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'still in Study play');

    // 4. Tab/Shift+Tab stays trapped strictly inside #confirm-relaxed
    env.doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    assert.equal(env.doc.activeElement?.id, 'btn-relaxed-confirm-yes', 'Tab wraps from Keep Panning (last) to Finish & Assay (first)');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
    assert.equal(env.doc.activeElement?.id, 'btn-relaxed-confirm-no', 'Shift+Tab wraps from Finish & Assay (first) back to Keep Panning (last)');

    // 5. Escape cancels, restores focus to #btn-finish-assay, removes inert, and preserves exact chain & score
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(env.byId.get('confirm-relaxed').hidden, true, 'Escape dismisses Study Finish confirm');
    assert.equal(env.byId.get('tray-stage').inert, false, 'tray-stage inert cleared on cancel');
    assert.equal(env.doc.activeElement?.id, 'btn-finish-assay', 'focus restored to #btn-finish-assay');
    assert.deepEqual(ctrl.getState().activeChain, [10, 5, 1, 2], 'unfinished chain preserved intact on cancel');
    assert.equal(ctrl.getState().score, 9);

    // 6. Reopen and cancel via Escape -> also preserves chain & focus
    btnFinish.click();
    assert.equal(env.byId.get('confirm-relaxed').hidden, false);
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(env.byId.get('confirm-relaxed').hidden, true);
    assert.deepEqual(ctrl.getState().activeChain, [10, 5, 1, 2]);

    // 7. Reopen and deliberately confirm once -> enters Assay once
    btnFinish.click();
    assert.equal(env.doc.activeElement?.id, 'btn-relaxed-confirm-no');
    env.byId.get('btn-relaxed-confirm-yes').click();
    assert.equal(env.byId.get('confirm-relaxed').hidden, true, 'confirm hides after deliberate Finish');
    assert.equal(env.byId.get('tray-stage').inert, false, 'inert cleared after Finish');
    assert.ok(ctrl.getState().screen.startsWith('S10_') || ctrl.getState().screen.startsWith('S11_'), 'deliberate Finish enters Assay');
  } finally {
    ctrl.destroy();
  }
});

test('W5-S1-16 (qs-pause-confirm-ownership): Pause Exit/Restart/Daily Finish & Settings Reset isolate siblings, retire cleanly on owner/tab/Daily-owner change, never trap Tab when hidden, and keep single Escape pausing after resume', async () => {
  const dict = await getDict();
  const env = makeFakeDom();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000, epochMs: Date.UTC(2026, 11, 12, 16, 0, 0) });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    canvas: makeMockCanvas(), createCanvas: () => makeMockCanvas(),
    forceWebGL: 'off', syncBoot: true, artOff: true, audioMuted: true, testMode: true,
    clock, dict, cubesData: CUBES_DATA, specimensData: SPEC_DATA, seed: 42,
  });

  try {
    // 1. Timed Solo with 1 claim -> Pause -> open Exit confirm
    ctrl.act('setForcedBoard', {
      mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
    });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
    ctrl.act('pause');
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED');

    const btnQuit = env.byId.get('btn-pause-quit');
    const btnResume = env.byId.get('btn-pause-resume-rail');
    const ptabOpt = env.byId.get('ptab-options');
    btnQuit.focus();
    btnQuit.click();

    assert.equal(env.byId.get('pause-inline-confirm').hidden, false, 'Pause Exit confirm is open');
    assert.equal(env.doc.activeElement?.id, 'btn-pause-confirm-no', 'Cancel is safe initial default');
    assert.equal(btnResume.inert, true, 'Resume Dig button is inert while Exit confirm is open');
    assert.equal(ptabOpt.closest('[inert]') !== null, true, 'Pause tabs are inert while Exit confirm is open');

    // Attempt clicking Resume or Options tab by pointer -> blocked by inert!
    btnResume.click();
    ptabOpt.click();
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED', 'Resume cannot fire behind open Exit confirm');
    assert.equal(env.byId.get('ppanel-controls').hidden, false, 'Options tab cannot steal view behind open Exit confirm');

    // Even if resumeRound() is invoked programmatically (e.g. via hook), confirm MUST retire cleanly so hidden prompt NEVER owns Tab or Escape!
    ctrl.act('resume');
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(env.byId.get('pause-inline-confirm').hidden, true, 'programmatic resume retires pause confirm');
    assert.equal(btnResume.inert, false, 'inert cleared on owner screen change');

    // In resumed idle play, Tab is NOT trapped by hidden pause confirm, and a SINGLE Escape pauses!
    const tabRes = env.doc.dispatchEvent({ type: 'keydown', key: 'Tab' });
    assert.equal(tabRes.defaultPrevented, false, 'hidden pause confirm must NOT trap Tab in resumed play');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED', 'a single Escape from resumed idle play pauses (not swallowed by hidden confirm)');

    // Cancel Restart confirm via Escape -> restores focus to #btn-pause-restart, then resume -> single Escape pauses
    const btnRestart = env.byId.get('btn-pause-restart');
    btnRestart.focus();
    btnRestart.click();
    assert.equal(env.byId.get('pause-inline-confirm').hidden, false);
    assert.equal(env.doc.activeElement?.id, 'btn-pause-confirm-no');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(env.byId.get('pause-inline-confirm').hidden, true);
    assert.equal(env.doc.activeElement?.id, 'btn-pause-restart', 'Escape restores focus to #btn-pause-restart');
    btnResume.click();
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED', 'single Escape pauses cleanly after Cancel + Resume');

    // 2. Real Official Daily Finish Early confirm + simulated owner change -> confirm retires and stale Yes cannot fire!
    ctrl.act('returnToTitle');
    env.byId.get('btn-daily-dig').click();
    env.byId.get('btn-s06-latch').click();
    await new Promise((r) => setTimeout(r, 0));
    clock.advance(800);
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'real Official Daily started');
    assert.equal(ctrl.getState().isPracticeDaily, false, 'Official Daily admitted');
    ctrl.act('pause');
    env.byId.get('btn-pause-daily-finish').click();
    assert.equal(env.byId.get('pause-inline-confirm').hidden, false, 'Daily Finish Early confirm opens');
    assert.equal(env.doc.activeElement?.id, 'btn-pause-confirm-no', 'Cancel focused on Daily Finish Early');

    // Simulate another tab completing today's Official Daily via storage event
    const dailyDate = ctrl.getState().dailyDate;
    const remotePayload = JSON.stringify({
      schemaVersion: 1,
      daily_official: { [dailyDate]: { score: 50, rank: 'pebble', words: 4, specimensFound: 0 } },
    });
    env.storage.setItem('hsg_word_grid_save_v1', remotePayload);
    env.win.dispatchEvent({ type: 'storage', key: 'hsg_word_grid_save_v1', newValue: remotePayload });
    assert.equal(env.byId.get('pause-inline-confirm').hidden, true, 'changed Daily owner retires open Finish Early confirm');
    assert.equal(btnResume.inert, false, 'Pause controls inert cleared when owner change retires confirm');
    // Stale Yes click cannot finish or overwrite Daily
    env.byId.get('btn-pause-confirm-yes').click();
    assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED', 'stale Yes after owner change is rejected');
    assert.equal(ctrl.getState().isPracticeDaily, true, 'run demoted to Practice after owner change');

    // 3. Settings Reset Local Save confirm isolates tabs & close button, restores focus on Cancel, retires on close
    ctrl.act('returnToTitle');
    ctrl.act('openSettings', { tab: 'settings' });
    env.byId.get('btn-reset-save').focus();
    env.byId.get('btn-reset-save').click();
    assert.equal(env.byId.get('reset-inline-confirm').hidden, false);
    assert.equal(env.doc.activeElement?.id, 'btn-reset-confirm-no', 'Keep Save is safe initial default');
    assert.equal(env.byId.get('s05-tabs').inert, true, 'Settings tabs are inert while Reset confirm is open');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(env.byId.get('reset-inline-confirm').hidden, true, 'Escape dismisses Reset confirm without closing Settings sheet');
    assert.equal(env.byId.get('s05-tabs').inert, false, 'Settings tabs inert cleared on Reset cancel');
    assert.equal(env.doc.activeElement?.id, 'btn-reset-save', 'Cancel restores focus to Reset Local Save');
    assert.equal(ctrl.getState().screen, 'S05_RULES_AND_SETTINGS', 'Settings sheet remains open after dismissing Reset confirm');
  } finally {
    ctrl.destroy();
  }
});

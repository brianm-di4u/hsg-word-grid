import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { copyTextOffline, createSpecimenCaseController } from '../src/js/specimen-ui.js';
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

function makeFakeDom({ clipboardImpl = null, execCommandImpl = () => false, parentPostLog = null } = {}) {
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

  function makeEl(tag, id = '') {
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      _id: id,
      _className: '',
      value: '',
      disabled: false,
      style: { setProperty(k, v) { this[k] = v; } },
      dataset: {},
      children,
      parentNode: null,
      textContent: '',
      selectedRange: null,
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
          p = p.parentNode;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (sel === 'textarea' && ch.tagName === 'TEXTAREA') out.push(ch);
            else if (sel === '[role="tab"]' && ch.getAttribute?.('role') === 'tab') out.push(ch);
            else if (sel === '[data-word]' && ch.hasAttribute?.('data-word')) out.push(ch);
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
      select() { this.selectedRange = [0, String(this.value || '').length]; activeElement = this; },
      setSelectionRange(a, b) { this.selectedRange = [a, b]; },
      scrollIntoView() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 120, height: 44, right: 120, bottom: 44 }),
    };
    el.classList = makeClassList(el);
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
    querySelectorAll: (sel) => doc.body ? doc.body.querySelectorAll(sel) : [],
    execCommand: (...args) => execCommandImpl(...args),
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
    'btn-high-scores', 'link-high-scores', 'title-specimen-peek', 'title-specimen-peek-text',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'tray-stage', 'tray-wrap', 'aria-grid-mount', 'veil-prestart', 'veil-paused', 'expiry-banner', 'expiry-autobank',
    's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 'btn-s06-latch', 'btn-s06-latch-label', 's06-classic-row', 'btn-s06-classic', 'btn-s06-back',
    'btn-pause', 'btn-mute', 'ico-mute-use', 'practice-mark', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-rotate-ccw', 'btn-rotate-cw',
    'workbench-rail', 'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list', 'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'pause-rail', 'btn-pause-resume-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-wordcheck', 'btn-pause-wordcheck-label', 'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label', 'assay-s11-score', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'btn-assay-rotate',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-nearmiss-ico',
    'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram', 'rival-outcome-seal', 'btn-beat1-skip',
    'tally-player-gross', 'tally-player-net', 'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'btn-heartbreaker', 'heartbreaker-text', 'btn-share-score', 'share-score-value', 'assay-specimen-box',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case', 'assay-od1-footer',
    'daily-copy-fallback', 'daily-copy-fallback-msg', 'daily-copy-fallback-text', 'btn-copy-daily-select', 'btn-copy-daily-close',
    'assay-forensics', 'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'assay-word-list',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-wordcheck-mini', 'btn-assay-title',
    'btn-s04-back', 'btn-s04-back-label', 's04-telemetry', 's04-tray-tabs', 'specimen-case-body',
  ];
  for (const id of ids) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button'
      : id === 'daily-copy-fallback-text' ? 'textarea'
      : 'div';
    const el = makeEl(tag, id);
    if (id === 'btn-copy-daily-label') el.textContent = 'Copy Daily Result';
    if (id === 'daily-copy-fallback') el.setAttribute('hidden', '');
    doc.body.appendChild(el);
  }
  byId.get('btn-copy-daily').appendChild(byId.get('btn-copy-daily-label'));

  const parentWin = parentPostLog ? {
    postMessage(msg, origin) { parentPostLog.push({ msg, origin }); },
  } : null;

  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'https:', origin: 'https://www.hsargames.com', href: 'https://www.hsargames.com/g/word-grid/', search: '' },
    navigator: clipboardImpl ? { userAgent: 'MockDesktop', clipboard: clipboardImpl } : { userAgent: 'MockDesktop' },
    parent: parentWin || null,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  };
  if (!parentWin) win.parent = win;

  return { doc, win, byId, storage: makeMemoryStorage() };
}

test('W5-S5-05 (qs-style-copy-truth): copyTextOffline cleans up temporary textarea and restores focus even when execCommand throws or returns false', async () => {
  const env = makeFakeDom({
    execCommandImpl: () => { throw new Error('execCommand blocked'); },
  });
  const btn = env.byId.get('btn-copy-daily');
  btn.focus();
  assert.equal(env.doc.activeElement, btn);

  const resThrow = await copyTextOffline('Quartz Scramble · Daily Dig 2026-12-12', {
    document: env.doc,
    navigator: { clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } } },
  });
  assert.equal(resThrow.ok, false, 'denied clipboard + throwing execCommand returns ok:false');
  assert.equal(env.doc.body.querySelectorAll('textarea').filter((t) => t.id !== 'daily-copy-fallback-text').length, 0, 'no abandoned temporary textarea left in doc.body after throw');
  assert.equal(env.doc.activeElement, btn, 'focus stays restored on #btn-copy-daily after fallback throw');

  const envFalse = makeFakeDom({ execCommandImpl: () => false });
  const btn2 = envFalse.byId.get('btn-copy-daily');
  btn2.focus();
  const resFalse = await copyTextOffline('Quartz Scramble · Daily Dig 2026-12-12', {
    document: envFalse.doc,
    navigator: null,
  });
  assert.equal(resFalse.ok, false, 'missing clipboard API + execCommand false returns ok:false');
  assert.equal(envFalse.doc.body.querySelectorAll('textarea').filter((t) => t.id !== 'daily-copy-fallback-text').length, 0, 'no abandoned temporary textarea after execCommand false');
  assert.equal(envFalse.doc.activeElement, btn2, 'focus restored on #btn-copy-daily after execCommand false');
});

test('W5-S5-05 (qs-copy-outcome, flow_copy_truth, qs-style-copy-truth): failure never announces copied, exposes manual selectable fallback + retry, preserves focus & Practice label, suppresses stale delayed callbacks on leave, and emits zero portal postMessages', async () => {
  const dict = await getDict();
  const postLog = [];
  let clipboardMode = 'reject';
  let deferredResolve = null;

  const env = makeFakeDom({
    parentPostLog: postLog,
    execCommandImpl: () => false,
    clipboardImpl: {
      writeText: (txt) => {
        if (clipboardMode === 'reject') return Promise.reject(new Error('Permission denied'));
        if (clipboardMode === 'resolve') return Promise.resolve();
        if (clipboardMode === 'delayed') {
          return new Promise((resolve) => { deferredResolve = () => resolve(txt); });
        }
        return Promise.reject(new Error('unknown'));
      },
    },
  });

  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000, epochMs: Date.UTC(2026, 11, 12, 16, 0, 0) });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    canvas: makeMockCanvas(), createCanvas: () => makeMockCanvas(),
    forceWebGL: 'off', syncBoot: true, artOff: true, audioMuted: true, testMode: true,
    clock, dict, cubesData: CUBES_DATA, specimensData: SPEC_DATA, seed: 42,
  });

  try {
    // 1. Settle a Practice Daily summary on the Qu fixture
    ctrl.act('setForcedBoard', {
      mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz',
      dailyDate: '2026-12-12', isPracticeDaily: true,
      faces: [...FIXTURE_4X4], veinIndices: [1, 10], seed: 42, startActive: true,
    });
    ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
    ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE = +9 -> 28
    ctrl.act('finishRound', { immediateAssay: true });
    clock.advance(700);
    assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
    const scoreBefore = ctrl.getState().score;
    const postCountBefore = postLog.length;

    const btnCopy = env.byId.get('btn-copy-daily');
    const lblCopy = env.byId.get('btn-copy-daily-label');
    const polite = env.byId.get('sr-live-polite');
    const fallbackBox = env.byId.get('daily-copy-fallback');
    const fallbackText = env.byId.get('daily-copy-fallback-text');
    const btnSelect = env.byId.get('btn-copy-daily-select');
    const btnClose = env.byId.get('btn-copy-daily-close');

    // 2. Activate Copy when BOTH clipboard paths fail -> MUST NOT say copied; MUST expose manual fallback + keep focus
    btnCopy.focus();
    polite.textContent = '';
    btnCopy.click();
    await new Promise((r) => setTimeout(r, 0));
    clock.advance(500);

    assert.doesNotMatch(lblCopy.textContent, /copied/i, `failed copy button label must not say copied (got "${lblCopy.textContent}")`);
    assert.doesNotMatch(polite.textContent, /copied/i, `failed copy live speech must not claim copied (got "${polite.textContent}")`);
    assert.equal(fallbackBox.hidden, false, 'manual copy fallback becomes visible on clipboard refusal');
    assert.match(fallbackText.value, /Practice \(Unranked\)/, 'fallback preserves truthful Practice label');
    assert.doesNotMatch(fallbackText.value, /\bPINE\b|https?:\/\//i, 'fallback has zero claimed-word spoilers or URLs');
    assert.doesNotMatch(fallbackText.value, /\bQUARTZ\b/, 'fallback has zero uppercase word spoilers');
    assert.equal(env.doc.activeElement, btnCopy, 'failed copy does not steal focus from Copy button');
    assert.equal(ctrl.getState().score, scoreBefore, 'failed copy leaves score untouched');
    assert.equal(postLog.length, postCountBefore, 'failed local copy never publishes to portal scores');

    // 3. Select Text & Close in manual fallback work and restore focus to Copy button
    btnSelect.click();
    assert.equal(env.doc.activeElement, fallbackText, 'Select Text focuses selectable textarea');
    assert.deepEqual(fallbackText.selectedRange, [0, fallbackText.value.length], 'Select Text selects full summary');
    btnClose.click();
    assert.equal(fallbackBox.hidden, true, 'Close hides manual fallback');
    assert.equal(env.doc.activeElement, btnCopy, 'Close restores focus to Copy button');

    // 4. Retry Copy after allowing clipboard -> announces copied ONCE only after confirmed success
    clipboardMode = 'resolve';
    polite.textContent = '';
    btnCopy.click();
    await new Promise((r) => setTimeout(r, 0));
    clock.advance(500);

    assert.equal(lblCopy.textContent, 'Copied Result!', 'confirmed copy updates visible label');
    assert.match(polite.textContent, /Daily Dig summary copied/i, 'confirmed copy announces politely once');
    assert.equal(fallbackBox.hidden, true, 'confirmed copy keeps fallback hidden');
    assert.equal(postLog.length, postCountBefore, 'confirmed local copy never triggers public share');

    // 5. Delayed clipboard attempt: navigate away to Title before resolve -> zero late speech or stale UI
    clipboardMode = 'delayed';
    polite.textContent = '';
    lblCopy.textContent = 'Copy Daily Result';
    btnCopy.click();
    assert.doesNotMatch(polite.textContent, /copied/i, 'pending clipboard promise must not pre-announce copied');
    assert.equal(typeof deferredResolve, 'function', 'delayed clipboard promise is pending');

    ctrl.act('returnToTitle');
    assert.equal(ctrl.getState().screen, 'S02_TITLE_BENCH');
    polite.textContent = '';

    deferredResolve();
    await new Promise((r) => setTimeout(r, 0));
    clock.advance(500);

    assert.equal(polite.textContent, '', 'delayed callback after leaving summary must emit ZERO speech on Title');
    assert.equal(lblCopy.textContent, 'Copy Daily Result', 'delayed callback must not overwrite reset button label');
    assert.equal(fallbackBox.hidden, true, 'delayed callback must not reveal fallback after leaving');
    assert.equal(postLog.length, postCountBefore, 'zero portal postMessages emitted across entire copy lifecycle');
  } finally {
    ctrl.destroy();
  }
});

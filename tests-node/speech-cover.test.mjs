// W1-B14 (W6-S5-11 / CD-WF6-22 / qs5-speech-cover) Node Guard Suite:
// Verifies synchronous retirement of queued polite announcements and live regions across
// cover (Pause), visibility hide, host opening (scores overlay), departure, skip, and rematch;
// active preview accessible naming (#btn-trace-preview aria-label) and veil scrubbing;
// preview & focus restoration on resume; and one distinct spoken refusal per route
// (too_short, already_claimed, not_in_list, type_mismatch) + one full accepted award.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createAriaGridOverlay, createLiveAnnouncer } from '../src/js/aria-grid.js';
import * as ariaGridMod from '../src/js/aria-grid.js';
import { createGameController } from '../src/js/main.js';
import { computeTrayLayout } from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const FIXTURE_4X4 = Object.freeze([
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
]);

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

function makeMockEnv(clock, { withHost = false } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mutations = [];

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement: createEl,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => doc.body?.querySelector(sel) || null,
    querySelectorAll: (sel) => doc.body?.querySelectorAll(sel) || [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return !e.defaultPrevented;
    },
  };

  function createEl(tag, id = '') {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    let textVal = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      parentNode: null,
      children,
      value: '',
      disabled: false,
      scrollTop: 0,
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
      },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) {
          const next = on === undefined ? !classes.has(c) : Boolean(on);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const old = attrs.get('id');
        if (old && byId.get(old) === el) byId.delete(old);
        attrs.set('id', String(v));
        if (v) byId.set(String(v), el);
      },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get isConnected() {
        let p = el;
        while (p) { if (p === doc.body || p === doc.documentElement) return true; p = p.parentNode; }
        return false;
      },
      get firstChild() { return children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      get textContent() { return textVal; },
      set textContent(v) {
        const next = String(v ?? '');
        const prev = textVal;
        textVal = next;
        if ((el.id === 'sr-live-polite' || el.id === 'sr-live-assertive') && next !== prev) {
          mutations.push({ tMs: clock.now(), region: el.id === 'sr-live-polite' ? 'polite' : 'assertive', text: next });
        }
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') {
          const old = el.id;
          if (old && byId.get(old) === el) byId.delete(old);
          byId.set(String(v), el);
        }
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        if (c.parentNode && c.parentNode.removeChild) c.parentNode.removeChild(c);
        c.parentNode = el;
        children.push(c);
        return c;
      },
      removeChild(c) {
        const idx = children.indexOf(c);
        if (idx >= 0) { children.splice(idx, 1); c.parentNode = null; }
        return c;
      },
      replaceChildren(...ns) {
        while (children.length) el.removeChild(children[0]);
        ns.forEach((n) => el.appendChild(n));
      },
      contains(target) {
        if (target === el) return true;
        return children.some((c) => c.contains && c.contains(target));
      },
      closest(sel) {
        let p = el;
        while (p) {
          if (sel === '[role="grid"]' && p.getAttribute?.('role') === 'grid') return p;
          if (sel === '[hidden],[inert],[aria-hidden="true"]' && (p.hasAttribute?.('hidden') || p.hasAttribute?.('inert') || p.getAttribute?.('aria-hidden') === 'true')) return p;
          p = p.parentNode;
        }
        return null;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const match = (n) => {
          if (sel === '[role="gridcell"]') return n.getAttribute?.('role') === 'gridcell';
          if (sel === '[role="row"]') return n.getAttribute?.('role') === 'row';
          if (sel === '[data-word]') return n.hasAttribute?.('data-word');
          if (sel === '[data-tab]') return n.hasAttribute?.('data-tab');
          if (sel.startsWith('[role="gridcell"][data-vidx="')) {
            const want = sel.slice('[role="gridcell"][data-vidx="'.length, -2);
            return n.getAttribute?.('role') === 'gridcell' && n.getAttribute?.('data-vidx') === want;
          }
          return false;
        };
        const walk = (n) => {
          for (const c of n.children || []) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      addEventListener(t, fn) {
        if (!listeners.has(t)) listeners.set(t, new Set());
        listeners.get(t).add(fn);
      },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        if (e.bubbles && el.parentNode) el.parentNode.dispatchEvent(e);
        return !e.defaultPrevented;
      },
      focus() {
        const prev = doc.activeElement;
        if (prev === el) return;
        doc.activeElement = el;
        if (prev && prev.dispatchEvent) prev.dispatchEvent({ type: 'focusout', bubbles: true, relatedTarget: el });
        el.dispatchEvent({ type: 'focusin', bubbles: true, relatedTarget: prev });
      },
      click() {
        el.focus();
        el.dispatchEvent({ type: 'click', bubbles: true, detail: 1 });
      },
      getBoundingClientRect() {
        const x = parseFloat(el.style.left) || 0;
        const y = parseFloat(el.style.top) || 0;
        const w = parseFloat(el.style.width) || 64;
        const h = parseFloat(el.style.height) || 64;
        return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h };
      },
    };
    if (id) el.id = id;
    return el;
  }

  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    'title-modes', 'btn-more-modes', 'btn-high-scores', 'btn-drawer-scores', 'link-high-scores',
    'btn-share-score', 'share-score-value',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'hud-hourglass-card', 'hud-hourglass-label', 'hud-hourglass-time', 'hud-hourglass-pct',
    'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 's06-classic-row',
    'btn-s06-classic', 'btn-s06-latch', 'btn-s06-latch-label', 'btn-s06-back',
    'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'rival-pip-img',
    'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label', 'btn-pause-daily-finish',
    'btn-pause-save-exit', 'btn-pause-save-exit-label', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge',
    'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram',
    'rival-showdown-img', 'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list', 'btn-heartbreaker', 'heartbreaker-text',
    'assay-specimen-box', 'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label',
    'btn-assay-open-case', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title', 'assay-replay-bar',
    'assay-forensics', 'assay-s11-bar', 'assay-s11-label', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text',
    'assay-od1-pill', 'assay-od1-footer', 'assay-word-list', 'assay-tabs', 'assay-next-dig', 'next-dig-text', 'btn-next-dig',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'btn-nk07-seal', 'nk07-seal-status', 'about-art-credit', 'btn-s12-close', 'btn-s04-back', 'btn-s04-back-label',
    'set-quality-status', 'pause-quality-status', 's05-od1-badge', 'btn-reset-save', 'workbench-rail', 'confirm-relaxed',
  ];
  for (const id of ids) {
    const tag = id.startsWith('btn-') ? 'button' : id.endsWith('-list') ? 'ul' : 'div';
    const el = createEl(tag, id);
    if (id === 'sr-live-polite') { el.setAttribute('aria-live', 'polite'); el.setAttribute('aria-atomic', 'true'); }
    if (id === 'sr-live-assertive') { el.setAttribute('aria-live', 'assertive'); el.setAttribute('aria-atomic', 'true'); }
    if (id === 'btn-trace-preview') el.setAttribute('aria-label', 'Current word trace');
    doc.body.appendChild(el);
  }
  // Keep trace-pill inside btn-trace-preview and pause-rail containing btn-pause-resume-rail
  byId.get('btn-trace-preview').appendChild(byId.get('trace-pill'));
  byId.get('trace-pill').appendChild(byId.get('trace-text'));
  byId.get('pause-rail').appendChild(byId.get('btn-pause-resume-rail'));

  const posted = [];
  const mockParent = {
    postMessage(msg, origin) { posted.push({ msg, origin, tMs: clock.now() }); },
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: withHost
      ? { protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/g/word-grid/', search: '' }
      : { protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', search: '' },
    parent: withHost ? mockParent : null,
    crypto: { randomUUID: () => '11111111-2222-4333-8444-555555555555' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    navigator: { userAgent: 'Mozilla/5.0' },
  };
  if (!withHost) win.parent = win;

  return { doc, win, byId, mutations, posted, mockParent };
}

test('W6-S5-11: createLiveAnnouncer & ariaGrid retire queued polite speech on assertive cover, clear both regions, name active preview, and emit distinct refusals', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const env = makeMockEnv(clock);
  const layout = computeTrayLayout({ outerPx: 336, gridSize: 4, dpr: 1 });

  const overlay = createAriaGridOverlay({
    document: env.doc,
    clock,
    container: env.byId.get('aria-grid-mount'),
    politeEl: env.byId.get('sr-live-polite'),
    assertiveEl: env.byId.get('sr-live-assertive'),
    previewEl: env.byId.get('btn-trace-preview'),
    layout,
    veiled: false,
  });
  const ann = overlay.getAnnouncer();

  // 1. Assertive cover 20ms after queued polite QUARTZ MUST cancel the 400ms timer and leave polite empty through +500ms
  ann.announcePolite('QUARTZ, 19 points, Hot Springs Specimen!');
  clock.advance(20);
  const mutBeforePause = env.mutations.length;
  ann.announceAssertive('Game paused. Tray veiled.');
  clock.advance(500);

  const afterPause = env.mutations.slice(mutBeforePause);
  assert.equal(env.byId.get('sr-live-polite').textContent, '', 'polite region stays empty after assertive pause');
  assert.equal(env.byId.get('sr-live-assertive').textContent, 'Game paused. Tray veiled.');
  assert.equal(ann.getPendingPolite(), null, 'no pending polite text remains');
  assert.equal(afterPause.some((m) => m.region === 'polite' && /QUARTZ/i.test(m.text)), false, 'QUARTZ never enters polite region while covered');

  // 2. stripForVeil() clears both regions, cancels queued polite text, and scrubs #btn-trace-preview aria-label
  overlay.syncState({ faces: [...FIXTURE_4X4], veinIndices: [1, 10], tracePath: [8], veiled: false });
  env.byId.get('btn-trace-preview').setAttribute('aria-label', 'Current word trace: P');
  ann.announcePolite('PINE, 8 points, Hot Springs Specimen!');
  clock.advance(20);
  overlay.stripForVeil();
  clock.advance(500);
  assert.equal(env.byId.get('sr-live-polite').textContent, '', 'stripForVeil clears polite region and cancels queued timer');
  assert.equal(env.byId.get('sr-live-assertive').textContent, '', 'stripForVeil clears assertive region on veil transition');
  assert.equal(env.byId.get('btn-trace-preview').getAttribute('aria-label'), 'Sluice tray covered', 'stripForVeil scrubs preview accessible name');

  // 3. Exported formatTracePreviewAriaLabel names active preview without oracle or pipeline jargon
  assert.equal(typeof ariaGridMod.formatTracePreviewAriaLabel, 'function', 'aria-grid.js exports formatTracePreviewAriaLabel');
  const traceLbl = ariaGridMod.formatTracePreviewAriaLabel({ phase: 'tracing', text: 'QUARTZ', veinHits: 2, ruleset: 'quartz', showTabChip: true });
  assert.match(traceLbl, /QUARTZ/i);
  assert.match(traceLbl, /3x Vein Bridge/i);
  assert.doesNotMatch(traceLbl, /point|specimen|SCOWL|ENABLE|DAWG/i, 'tracing preview label remains oracle-free and jargon-free');
  assert.equal(ariaGridMod.formatTracePreviewAriaLabel({ phase: 'covered', text: 'QUARTZ' }), 'Sluice tray covered');

  // 4. Distinct refusal utterances via announceRejection + full award via announceClaim
  assert.equal(typeof ann.announceRejection, 'function', 'announcer exposes announceRejection');
  assert.equal(typeof ann.announceClaim, 'function', 'announcer exposes announceClaim');
  const rShort = env.mutations.length;
  ann.announceRejection('too_short', { gridSize: 4, word: 'PI' });
  ann.announceRejection('already_claimed', { word: 'QUARTZ' });
  ann.announceRejection('not_in_list', { word: 'QAZ' });
  const refTexts = env.mutations.slice(rShort).filter((m) => m.region === 'polite' && m.text).map((m) => m.text);
  assert.equal(refTexts.length, 3, 'three distinct refusal writes fire cleanly');
  assert.equal(new Set(refTexts).size, 3, 'each refusal reason has a distinct utterance');
  assert.match(refTexts[0], /short|3/i);
  assert.match(refTexts[1], /already claimed/i);
  assert.match(refTexts[2], /not in word list/i);

  ann.announceClaim({ word: 'PINE', totalPoints: 8, veinHits: 1, isBridge: false, isSpecimen: true });
  clock.advance(420);
  const claimText = env.byId.get('sr-live-polite').textContent;
  assert.match(claimText, /PINE/i);
  assert.match(claimText, /8 points/i);
  assert.match(claimText, /Hot Springs Specimen/i);

  overlay.destroy();
});

test('W6-S5-11 (qs5-speech-cover): Pause, Hide, Host Opening, Departure & Rematch never leak queued words; preview, focus, 3 refusals & valid claim all succeed', async () => {
  const dict = await getDict();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000, initialEpochMs: new Date(2026, 11, 12, 12, 0, 0, 0).getTime() });
  const env = makeMockEnv(clock, { withHost: true });
  const backend = makeMemoryStorage();

  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: backend,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    syncBoot: true,
    deferRenderer: false,
  });

  // Handshake host parent so Share Score / High Scores are ready
  env.win.dispatchEvent({
    type: 'message',
    source: env.mockParent,
    origin: 'https://www.hsargames.com',
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
  });

  // ── Part A: Pause after 20ms, wait 500ms, resume, reject 3 ways, valid claim ──
  ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19 pts, Specimen (queued polite 400ms)

  // Start pending typed word "P" so gridcell 8 holds focus & preview shows "P"
  ctrl.input.handleTypeLetter('P');
  assert.equal(env.byId.get('trace-text').textContent, 'P');
  assert.match(env.byId.get('btn-trace-preview').getAttribute('aria-label') || '', /P/);
  assert.equal(env.doc.activeElement?.getAttribute?.('role'), 'gridcell');
  const prePauseVIdx = env.doc.activeElement.getAttribute('data-vidx');

  clock.advance(20);
  const pauseMark = env.mutations.length;
  ctrl.act('pause');
  clock.advance(500);

  const pauseMutations = env.mutations.slice(pauseMark);
  assert.equal(env.byId.get('sr-live-polite').textContent, '', 'polite region is empty during pause');
  assert.equal(env.byId.get('sr-live-assertive').textContent, 'Game paused. Tray veiled.', 'only cover announced while paused');
  assert.equal(pauseMutations.some((m) => m.region === 'polite' && m.text.length > 0), false, 'zero polite text mutated during 500ms cover');
  assert.equal(env.byId.get('btn-trace-preview').getAttribute('aria-label'), 'Sluice tray covered', 'preview accessible name scrubbed while covered');
  assert.equal(env.byId.get('trace-text').textContent, '', 'preview text scrubbed while covered');
  assert.equal(env.doc.activeElement, env.byId.get('btn-pause-resume-rail'), 'pause focuses Resume Dig');

  // Resume -> assertive cover cleared, pending preview "P" & gridcell focus return
  ctrl.act('resume');
  assert.equal(env.byId.get('sr-live-assertive').textContent, '', 'assertive cover cleared on resume');
  assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing', 'active tracing preview restored on resume');
  assert.equal(env.byId.get('trace-text').textContent, 'P', 'pending word P restored on resume');
  assert.match(env.byId.get('btn-trace-preview').getAttribute('aria-label') || '', /P/, 'preview aria-label names P after resume');
  assert.equal(env.doc.activeElement?.getAttribute?.('role'), 'gridcell', 'focus returns to live ARIA gridcell on resume');
  assert.equal(env.doc.activeElement?.getAttribute?.('data-vidx'), prePauseVIdx, 'focus returns to exact prior cell index');

  // Reject three ways: too_short, already_claimed, not_in_list
  const refMark = env.mutations.length;
  ctrl.act('submitChain'); // P -> too_short
  ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ -> already_claimed
  ctrl.act('tracePath', { path: [0, 1, 6], submit: true }); // QUAZ -> not_in_list
  const refPolite = env.mutations.slice(refMark).filter((m) => m.region === 'polite' && m.text).map((m) => m.text);
  assert.equal(refPolite.length, 3, `expected 3 distinct refusal utterances, got ${JSON.stringify(refPolite)}`);
  assert.equal(new Set(refPolite).size, 3, 'all 3 refusal utterances are distinct');
  assert.match(refPolite[0], /too short|need 3/i);
  assert.match(refPolite[1], /already claimed/i);
  assert.equal(/19 points|1 word|claimed words/i.test(refPolite[1]), false, 'duplicate refusal does not repeat the ledger');
  assert.match(refPolite[2], /not in word list/i);

  // Valid claim PINE -> one full accepted award
  const claimMark = env.mutations.length;
  ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  assert.equal(ctrl.getState().foundWords.includes('PINE'), true);
  clock.advance(450);
  const claimPolite = env.mutations.slice(claimMark).filter((m) => m.region === 'polite' && m.text).map((m) => m.text);
  assert.equal(claimPolite.length, 1, 'valid claim emits exactly one full polite award');
  assert.match(claimPolite[0], /PINE/i);
  assert.match(claimPolite[0], /9 points/i); // 4L=2 * 2x Vein(10) = 4 + 5 Specimen = 9 pts
  assert.match(claimPolite[0], /Hot Springs Specimen/i);

  // ── Part B: Repeat across visibilitychange hide ──
  ctrl.act('tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (3x Bridge = 6 pts, queued polite 400ms)
  assert.equal(ctrl.getState().foundWords.includes('NEAR'), true);
  ctrl.input.handleTypeLetter('S');
  const preHideVIdx = env.doc.activeElement?.getAttribute?.('data-vidx');
  clock.advance(20);
  const hideMark = env.mutations.length;
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  clock.advance(500);

  const hideMutations = env.mutations.slice(hideMark);
  assert.equal(ctrl.getState().screen, 'S08_PAUSED_VEILED', 'hide pauses timed tray');
  assert.equal(env.byId.get('sr-live-polite').textContent, '', 'polite region empty while hidden');
  assert.equal(env.byId.get('sr-live-assertive').textContent, 'Game paused. Tray veiled.', 'only cover announced while hidden');
  assert.equal(hideMutations.some((m) => m.region === 'polite' && /NEAR/i.test(m.text)), false, 'NEAR never leaks while hidden');

  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  ctrl.act('resume');
  assert.equal(env.byId.get('trace-text').textContent, 'S', 'pending word S returns after hide + resume');
  assert.equal(env.doc.activeElement?.getAttribute?.('data-vidx'), preHideVIdx, 'gridcell focus returns after hide + resume');

  // ── Part C: Departure (returnToTitle) & Rematch (replay) cancel queued polite speech ──
  ctrl.act('tracePath', { path: [12, 13, 14, 15], submit: true }); // CLAS? Try LINE/CLAN/etc -> use S-A-L-E or P-A-L-E -> [4,1,13,5] SALE
  ctrl.act('tracePath', { path: [4, 1, 13, 5], submit: true }); // SALE (queued polite)
  clock.advance(20);
  const depMark = env.mutations.length;
  ctrl.act('replay');
  clock.advance(500);
  assert.equal(env.mutations.slice(depMark).some((m) => m.region === 'polite' && /SALE/i.test(m.text)), false, 'rematch invalidates queued polite text');

  // ── Part D: Host opening (scores overlay) invalidates queued polite speech & returns focus on closed ──
  ctrl.act('returnToTitle');
  ctrl.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  ctrl.act('finishRound', { immediateAssay: true });
  assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(env.byId.get('btn-share-score').hidden, false, 'Share Score visible in hosted Assay');

  // Queue a polite notice 20ms before opening the host dialog
  ctrl.ariaGrid.getAnnouncer().announcePolite('STALE_WORD, 19 points.');
  clock.advance(20);
  const hostMark = env.mutations.length;
  env.byId.get('btn-share-score').click();
  clock.advance(500);

  const hostMutations = env.mutations.slice(hostMark);
  assert.equal(env.posted.some((p) => p.msg.type === 'share'), true, 'host share opened');
  assert.equal(env.byId.get('sr-live-polite').textContent, '', 'polite region cleared when host opens');
  assert.equal(hostMutations.some((m) => m.region === 'polite' && m.text.length > 0), false, 'zero polite mutations while host is open');

  // Host closes -> focus returns to #btn-share-score without resuming play
  env.win.dispatchEvent({
    type: 'message',
    source: env.mockParent,
    origin: 'https://www.hsargames.com',
    data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
  });
  assert.equal(env.doc.activeElement, env.byId.get('btn-share-score'), 'closing host returns focus to invoking trigger');
  assert.equal(ctrl.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'closing host stays on Assay without resuming');

  ctrl.destroy();
});

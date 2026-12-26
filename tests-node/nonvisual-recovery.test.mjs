// W3-B03 (W4-P-N04 + merged W5-S5-04 / w4p-nonvisual-recovery & qs-veil-speech)
// Node Guard Suite:
//   1. w4p-nonvisual-recovery (prosecutor-model.mjs feedback() + muted/reduced & sounded controls):
//      QUARTZ twice, too-short, invalid, P + impossible B (visible non-color cue on #trace-pill +
//      accessible preview label + bounded polite refusal without dropping P or delaying I-N-E),
//      PINE -> 28 once, pause at +130 ms -> 0 late polite speech after 500 ms, resume clean,
//      empty-tray mismatch & 650 ms bounded auto-clear restoring Tab/Bank chip.
//   2. qs-veil-speech:
//      Submit QUARTZ -> pause at +110 virtual ms -> advance 450 ms (0 late speech); repeat across
//      hide (Timed & Relaxed), expiry, restart and overlay (Word Check, Settings, Relaxed Confirm);
//      resume -> duplicate QUARTZ, PINX + E + Enter -> PINE banked once with 1 brief mismatch reason;
//      Rival round with closely spaced claims -> #btn-rival-pip aria-live="off", strict 10-second
//      Rival live-region throttle, never clobbering pending player claims, and clean round reset.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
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

function makeInstrumentedDom(clock) {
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
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return !e.defaultPrevented;
    },
  };

  function matchesSimple(el, sel) {
    if (!sel) return false;
    const s = sel.trim();
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    const attrM = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attrM) return attrM[2] === undefined ? el.hasAttribute(attrM[1]) : el.getAttribute(attrM[1]) === attrM[2];
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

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
      scrollLeft: 0,
      scrollWidth: 0,
      style: { _props: new Map(), setProperty(k, v) { this._props.set(k, String(v)); }, getPropertyValue(k) { return this._props.get(k) || ''; } },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) { const next = on === undefined ? !classes.has(c) : Boolean(on); if (next) classes.add(c); else classes.delete(c); return next; },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { const old = attrs.get('id'); if (old && byId.get(old) === el) byId.delete(old); attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get isConnected() { let p = el; while (p) { if (p === doc.body || p === doc.documentElement) return true; p = p.parentNode; } return false; },
      get firstChild() { return children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return textVal; },
      set textContent(v) {
        textVal = String(v ?? '');
        if (el.id === 'sr-live-polite' || el.id === 'sr-live-assertive') {
          mutations.push({ tMs: clock.now(), region: el.id === 'sr-live-polite' ? 'polite' : 'assertive', text: textVal });
        }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode?.removeChild) c.parentNode.removeChild(c); c.parentNode = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) { children.splice(i, 1); c.parentNode = null; } return c; },
      replaceChildren(...ns) { while (children.length) el.removeChild(children[0]); ns.forEach((n) => el.appendChild(n)); },
      contains(target) { if (target === el) return true; return children.some((c) => c.contains?.(target)); },
      closest() { return null; },
      querySelector(sel) {
        const parts = sel.split(',').map((p) => p.trim());
        for (const c of children) {
          if (parts.some((p) => matchesSimple(c, p))) return c;
          const sub = c.querySelector?.(sel);
          if (sub) return sub;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const parts = sel.split(',').map((p) => p.trim());
        const walk = (node) => {
          for (const c of node.children) {
            if (parts.some((p) => matchesSimple(c, p))) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return !e.defaultPrevented;
      },
      focus() { doc.activeElement = el; },
      click() { el.focus(); el.dispatchEvent({ type: 'click', bubbles: true, detail: 1 }); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 64, height: 64, right: 64, bottom: 64 }; },
    };
    if (id) el.id = id;
    return el;
  }

  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-modes', 'btn-more-modes', 'btn-high-scores', 'link-high-scores',
    'btn-share-score', 'share-score-value',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'rival-pip-img',
    'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit',
    'btn-pause-wordcheck', 'btn-pause-restart', 'btn-pause-quit', 'pause-inline-confirm', 'pause-confirm-text',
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
    'wordcheck-input', 'wordcheck-result', 'btn-wordcheck-close', 'btn-settings-close',
    'set-quality-status', 'pause-quality-status', 's05-od1-badge', 'btn-reset-save', 'workbench-rail',
    'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
  ]) {
    doc.body.appendChild(createEl(id.startsWith('btn-') ? 'button' : id === 'wordcheck-input' ? 'input' : 'div', id));
  }

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: { protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', search: '' },
    crypto: { randomUUID: () => '22222222-2222-4333-8444-555555555555' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    navigator: { userAgent: 'Mozilla/5.0' },
  };
  win.parent = win;
  return { doc, win, byId, mutations };
}

test('W5-S5-04: #btn-rival-pip keeps role="status" queryable while adding aria-live="off" to prevent unthrottled live mutations, and main.css defines non-color mismatch cues', () => {
  const m = HTML.match(/<div\b[^>]*id="btn-rival-pip"[^>]*>/i);
  assert.ok(m, '#btn-rival-pip exists as <div>');
  assert.match(m[0], /role="status"/, '#btn-rival-pip preserves role="status"');
  assert.match(m[0], /aria-live="off"/, '#btn-rival-pip sets aria-live="off" so rival live notices obey the shared 10-second cadence');
  assert.match(CSS, /\.trace-pill\.is-mismatch\{[^}]*border-style:\s*dashed/i, 'main.css styles .trace-pill.is-mismatch with a non-color dashed border');
  assert.match(CSS, /\.micro-badge--mismatch\{/i, 'main.css styles .micro-badge--mismatch badge');
});

test('W4-P-N04 (w4p-nonvisual-recovery): muted+reduced and sounded controls show visible non-color mismatch cue, live refusal reasons, score 28 once, and zero late speech under cover', async () => {
  const dict = await getDict();

  for (const cfg of [
    { label: 'muted+reduced', muted: true, motion: 'reduced' },
    { label: 'sounded+full', muted: false, motion: 'full' },
  ]) {
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: 1797163200000 });
    const env = makeInstrumentedDom(clk);
    const ctrl = createGameController({
      document: env.doc,
      window: env.win,
      clock: clk,
      dict,
      cubesData: CUBES_JSON,
      specimensData: SPECIMENS_JSON,
      storageBackend: makeMemoryStorage(),
      canvas: makeMockCanvas(),
      createCanvas: makeMockCanvas,
      syncBoot: true,
      deferRenderer: false,
    });

    ctrl.act('setMute', cfg.muted);
    ctrl.act('setMotion', cfg.motion);
    ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });

    const $ = (id) => env.doc.getElementById(id);
    const announcer = ctrl.ariaGrid.getAnnouncer();

    // 1. Claim QUARTZ twice (first succeeds = 19 pts, second shows visible + polite duplicate refusal)
    ctrl.act('typeWord', { word: 'QUARTZ', submit: true });
    clk.advance(550);
    assert.equal(ctrl.getState().score, 19, `[${cfg.label}] QUARTZ scores 19`);

    const dupMark = env.mutations.length;
    ctrl.act('typeWord', { word: 'QUARTZ', submit: true });
    assert.equal($('trace-pill').getAttribute('data-phase'), 'reject', `[${cfg.label}] duplicate shows reject phase`);
    assert.equal($('trace-text').textContent, 'Already claimed', `[${cfg.label}] duplicate visible reason`);
    const dupPolite = env.mutations.slice(dupMark).filter((m) => m.region === 'polite' && m.text);
    assert.equal(dupPolite.length, 1, `[${cfg.label}] duplicate emits 1 polite refusal`);
    assert.match(dupPolite[0].text, /already claimed/i);
    assert.equal(ctrl.getState().score, 19, `[${cfg.label}] duplicate adds 0 pts`);

    // 2. Try too-short (P) and invalid (QUAZ) submissions
    const shortMark = env.mutations.length;
    ctrl.act('typeWord', { word: 'P', submit: true });
    assert.equal($('trace-text').textContent, 'Need 3+ letters');
    assert.match(env.mutations.slice(shortMark).find((m) => m.region === 'polite' && m.text)?.text || '', /too short|need 3/i);

    const invMark = env.mutations.length;
    ctrl.act('typeWord', { word: 'QUAZ', submit: true });
    assert.equal($('trace-text').textContent, 'Not in word list');
    assert.match(env.mutations.slice(invMark).find((m) => m.region === 'polite' && m.text)?.text || '', /not in word list/i);

    // 3. Type P then impossible B (exact prosecutor-model.mjs sequence!)
    clk.advance(450); // clear any cooldown so leading-edge mismatch fires immediately
    ctrl.input.handleTypeLetter('P');
    assert.equal($('trace-text').textContent, 'P');
    assert.equal($('trace-pill').getAttribute('data-phase'), 'tracing');

    const misMark = env.mutations.length;
    const bad = ctrl.input.handleTypeLetter('B');
    assert.equal(bad.action, 'mismatch');

    // P remains usable, visible non-color cue shown immediately, accessible name updated, bounded polite refusal recorded immediately (0ms delay!)
    assert.equal($('trace-text').textContent, 'P', `[${cfg.label}] P retained after impossible B`);
    assert.equal($('trace-pill').getAttribute('data-phase'), 'tracing', `[${cfg.label}] phase remains tracing so P stays usable`);
    assert.equal($('trace-pill').getAttribute('data-mismatch'), 'B', `[${cfg.label}] data-mismatch="B" set on #trace-pill`);
    assert.equal($('trace-pill').classList.contains('is-mismatch'), true, `[${cfg.label}] .is-mismatch non-color class set`);
    assert.equal($('trace-result-badge').hidden, false, `[${cfg.label}] mismatch micro-badge visible`);
    assert.equal($('trace-result-badge').textContent, '✕ B', `[${cfg.label}] mismatch micro-badge displays "✕ B"`);
    assert.equal($('trace-result-badge').classList.contains('micro-badge--mismatch'), true, `[${cfg.label}] mismatch badge class applied`);
    assert.match($('btn-trace-preview').getAttribute('aria-label') || '', /P.*no adjacent B/i, `[${cfg.label}] preview aria-label describes P + no adjacent B`);

    const misPolite = env.mutations.slice(misMark).filter((m) => m.region === 'polite' && m.text);
    assert.equal(misPolite.length, 1, `[${cfg.label}] first mismatch writes bounded polite refusal immediately (got ${JSON.stringify(misPolite)})`);
    assert.match(misPolite[0].text, /no adjacent B after P/i);

    // Rapid retry within 400ms (type impossible K 30ms later) updates visible badge to ✕ K without spamming immediate polite writes
    clk.advance(30);
    const spamMark = env.mutations.length;
    ctrl.input.handleTypeLetter('K');
    assert.equal($('trace-result-badge').textContent, '✕ K', `[${cfg.label}] visible mismatch badge updates to latest refused letter`);
    assert.equal(env.mutations.slice(spamMark).filter((m) => m.region === 'polite' && m.text).length, 0, `[${cfg.label}] rapid second mismatch within 400ms is debounced (zero spam)`);

    // 4. Finish I-N-E immediately (0ms lockout) -> clears mismatch cue on 'I' and banks PINE once (total = 28)
    ctrl.input.handleTypeLetter('I');
    assert.equal($('trace-pill').classList.contains('is-mismatch'), false, `[${cfg.label}] valid next letter I clears .is-mismatch immediately`);
    assert.equal($('trace-pill').getAttribute('data-mismatch'), null, `[${cfg.label}] data-mismatch removed on valid extension`);
    ctrl.input.handleTypeLetter('N');
    ctrl.input.handleTypeLetter('E');
    const claimRes = ctrl.input.claimActiveChain('keyboard');
    assert.equal(claimRes?.word, 'PINE', `[${cfg.label}] PINE submitted`);
    assert.equal(ctrl.getState().foundWords.includes('PINE'), true, `[${cfg.label}] PINE in foundWords`);
    assert.equal(ctrl.getState().score, 28, `[${cfg.label}] PINE brings score to 28 exactly once`);

    // 5. Pause at +130 ms from PINE, advance 500 ms -> NO late PINE award follows or replaces pause notice!
    clk.advance(130);
    const pauseMark = env.mutations.length;
    ctrl.act('pause');
    clk.advance(500);
    const duringPause = env.mutations.slice(pauseMark);
    assert.equal($('sr-live-polite').textContent, '', `[${cfg.label}] polite region empty after 500ms under pause`);
    assert.equal($('sr-live-assertive').textContent, 'Game paused. Tray veiled.', `[${cfg.label}] pause notice intact`);
    assert.equal(announcer.getPendingPolite(), null, `[${cfg.label}] no pending polite timer survives pause`);
    assert.equal(duringPause.some((m) => m.region === 'polite' && m.text.length > 0), false, `[${cfg.label}] zero late play speech under cover`);

    // 6. Resume cleanly -> score still 28, test empty-tray mismatch & bounded auto-clear
    ctrl.act('resume');
    assert.equal(ctrl.getState().score, 28, `[${cfg.label}] score stays 28 after resume`);
    clk.advance(450);
    const emptyMisMark = env.mutations.length;
    ctrl.input.handleTypeLetter('X');
    assert.equal($('trace-pill').getAttribute('data-phase'), 'reject', `[${cfg.label}] empty-tray impossible X enters reject phase`);
    assert.equal($('trace-pill').getAttribute('data-mismatch'), 'X');
    assert.equal($('trace-text').textContent, 'No X on tray');
    assert.match(env.mutations.slice(emptyMisMark).find((m) => m.region === 'polite' && m.text)?.text || '', /no X on tray/i);

    // Type 'A' (multiple paths on fixture) then impossible 'X', wait 700ms -> mismatch cue auto-clears cleanly and restores Tab chip!
    clk.advance(450);
    ctrl.input.handleTypeLetter('A');
    ctrl.input.handleTypeLetter('X');
    assert.equal($('trace-pill').classList.contains('is-mismatch'), true);
    assert.equal($('trace-result-badge').textContent, '✕ X');
    clk.advance(700);
    assert.equal($('trace-pill').classList.contains('is-mismatch'), false, `[${cfg.label}] mismatch badge auto-clears after bounded timer`);
    assert.equal($('trace-text').textContent, 'A', `[${cfg.label}] prefix A remains intact after mismatch auto-clear`);
    assert.equal($('trace-tab-badge').hidden, false, `[${cfg.label}] Tab chip restores after mismatch auto-clear`);

    ctrl.destroy();
  }
});

test('W5-S5-04 (qs-veil-speech): +110ms cover cancels pending QUARTZ across pause, hide, expiry, restart & overlays; PINX+E+Enter banks PINE once; Rival stays on 10s budget', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000, initialEpochMs: 1797163200000 });
  const env = makeInstrumentedDom(clk);
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    syncBoot: true,
    deferRenderer: false,
  });

  const $ = (id) => env.doc.getElementById(id);

  // Helper: submit QUARTZ, advance +110 virtual ms, invoke coverAction, advance 450ms -> 0 late QUARTZ polite writes!
  function assertCoverBlocksLateQuartz(label, setupBoard, coverAction) {
    setupBoard();
    ctrl.act('typeWord', { word: 'QUARTZ', submit: true });
    assert.equal(ctrl.ariaGrid.getAnnouncer().getPendingPolite() !== null, true, `[${label}] QUARTZ polite award queued`);
    clk.advance(110);
    const mark = env.mutations.length;
    coverAction();
    clk.advance(450);
    const late = env.mutations.slice(mark).filter((m) => m.region === 'polite' && /QUARTZ|19 points/i.test(m.text));
    assert.equal(late.length, 0, `[${label}] ZERO late QUARTZ polite writes after cover (got ${JSON.stringify(late)})`);
  }

  const startSoloFixture = () => ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
  const startRelaxedFixture = () => ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42 });

  // 1. Pause at +110ms
  assertCoverBlocksLateQuartz('pause', startSoloFixture, () => ctrl.act('pause'));
  // Resume from Pause -> test duplicate QUARTZ then PINX + E + Enter
  ctrl.act('resume');
  clk.advance(450);
  const dupMark = env.mutations.length;
  ctrl.act('typeWord', { word: 'QUARTZ', submit: true });
  assert.match(env.mutations.slice(dupMark).find((m) => m.region === 'polite' && m.text)?.text || '', /already claimed/i);

  clk.advance(450);
  const pinxMark = env.mutations.length;
  for (const ch of 'PINX') ctrl.input.handleTypeLetter(ch);
  assert.equal($('trace-text').textContent, 'PIN', 'PIN retained after impossible X');
  assert.equal($('trace-vein-badge').hidden, false, 'PIN preserves ◇ 2x Vein badge alongside ✕ X');
  assert.equal($('trace-result-badge').textContent, '✕ X', 'PINX shows visible non-color ✕ X cue');
  const pinxPolite = env.mutations.slice(pinxMark).filter((m) => m.region === 'polite' && m.text);
  assert.equal(pinxPolite.length, 1, 'PINX emits 1 brief polite refusal');
  assert.match(pinxPolite[0].text, /no adjacent X after PIN/i);

  ctrl.input.handleTypeLetter('E');
  assert.equal($('trace-pill').classList.contains('is-mismatch'), false, 'E clears mismatch cue');
  const pineRes = ctrl.input.claimActiveChain('keyboard');
  assert.equal(pineRes?.word, 'PINE', 'PINE submitted after PINX+E+Enter');
  assert.equal(ctrl.getState().foundWords.includes('PINE'), true, 'PINE in foundWords');
  assert.equal(ctrl.getState().score, 28, 'PINE banks cleanly once after PINX+E+Enter');

  // 2. Hide (Timed Solo & Relaxed Study)
  assertCoverBlocksLateQuartz('hide-timed', startSoloFixture, () => {
    env.doc.hidden = true;
    env.doc.dispatchEvent({ type: 'visibilitychange' });
  });
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  assertCoverBlocksLateQuartz('hide-relaxed', startRelaxedFixture, () => {
    env.doc.hidden = true;
    env.doc.dispatchEvent({ type: 'visibilitychange' });
  });
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: 'visibilitychange' });

  // 3. Expiry
  assertCoverBlocksLateQuartz('expiry', startSoloFixture, () => ctrl.act('finishRound', { immediateAssay: false }));

  // 4. Restart / Replay
  assertCoverBlocksLateQuartz('restart', startSoloFixture, () => ctrl.act('replay'));

  // 5. Overlays (Word Check sheet in Study, Settings sheet in Solo, Relaxed Finish Confirm inline overlay)
  assertCoverBlocksLateQuartz('overlay-wordcheck', startRelaxedFixture, () => {
    const res = ctrl.act('openWordCheck', 'QUARTZ');
    assert.equal(res.opened, true, 'Word Check opens during Study');
  });
  ctrl.ui.focus.closeLayer('test');

  assertCoverBlocksLateQuartz('overlay-settings', startSoloFixture, () => ctrl.act('openSettings'));
  ctrl.ui.focus.closeLayer('test');

  assertCoverBlocksLateQuartz('overlay-relaxed-confirm', startRelaxedFixture, () => {
    $('btn-finish-assay').click();
  });

  // 6. Rival round with closely spaced claims:
  //    - strictly obeys 10-second throttle on #sr-live-polite
  //    - peripheral rival claim NEVER overwrites a pending player claim in the 400ms window
  //    - starting a second Rival round resets the 10s rival throttle cleanly
  ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'rival', rivalId: 'mercer', ruleset: 'quartz', durationSec: 180, seed: 77 });
  const ann = ctrl.ariaGrid.getAnnouncer();
  const rivalMark = env.mutations.length;

  // Player claims QUARTZ (queued 400ms) -> Rival fires 50ms later -> Rival MUST NOT clobber player's pending QUARTZ award!
  ctrl.act('typeWord', { word: 'QUARTZ', submit: true });
  clk.advance(50);
  const rvClobber = ann.announceRivalClaims('Arthur Mercer', 1);
  assert.equal(rvClobber, false, 'peripheral rival notice never overwrites a pending player claim');
  clk.advance(400);
  const afterPlayerClaim = env.mutations.slice(rivalMark).filter((m) => m.region === 'polite' && m.text);
  assert.equal(afterPlayerClaim.length, 1);
  assert.match(afterPlayerClaim[0].text, /QUARTZ/i, 'player QUARTZ award survived intact');

  // Now closely spaced Rival claims at +0s, +2s, +5s, +9s, +10.5s -> ONLY +0s and +10.5s write to #sr-live-polite!
  const burstMark = env.mutations.length;
  assert.equal(ann.announceRivalClaims('Arthur Mercer', 2), true, '1st rival claim queued');
  clk.advance(450);
  clk.advance(2000);
  assert.equal(ann.announceRivalClaims('Arthur Mercer', 3), false, 'rival claim at +2.45s throttled (<10s)');
  clk.advance(3000);
  assert.equal(ann.announceRivalClaims('Arthur Mercer', 4), false, 'rival claim at +5.45s throttled (<10s)');
  clk.advance(4000);
  assert.equal(ann.announceRivalClaims('Arthur Mercer', 5), false, 'rival claim at +9.45s throttled (<10s)');
  clk.advance(1100);
  assert.equal(ann.announceRivalClaims('Arthur Mercer', 6), true, 'rival claim at +10.55s allowed (>=10s)');
  clk.advance(450);
  const rivalPolite = env.mutations.slice(burstMark).filter((m) => m.region === 'polite' && m.text);
  assert.equal(rivalPolite.length, 2, `10-second budget admits exactly 2 rival notices across 10.55s (got ${JSON.stringify(rivalPolite)})`);

  // New round resets rival throttle cleanly (does not inherit prior round's 10s timer; 1.45s < 10s!)
  clk.advance(1000);
  ctrl.act('setForcedBoard', { faces: [...FIXTURE_4X4], veinIndices: [1, 10], mode: 'rival', rivalId: 'boone', ruleset: 'quartz', durationSec: 180, seed: 88 });
  clk.advance(450); // flush any saved-tray start notice without waiting 10s
  assert.equal(ann.announceRivalClaims('Caleb Boone', 1), true, 'new round resets rival 10s throttle cleanly');

  ctrl.destroy();
});

// W1-B10 (W5-P-N01) Save & Exit Persistence Verification & Read-Only Preservation Node Suite.
// Covers qs-save-before-leave and qs-exit-preserves-read-only across storage.js, ui.js, and main.js.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { SAVE_STORAGE_KEY } from '../src/js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const FIXTURE_4X4 = Object.freeze({
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  seed: 404,
});
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

function makeFaultStorage({ blockGet = false, blockSet = false } = {}) {
  const map = new Map();
  let failGet = blockGet;
  let failSet = blockSet;
  let setErrorName = 'QuotaExceededError';
  let setCalls = 0;
  return {
    setFailGet(v) { failGet = Boolean(v); },
    setFailSet(v, name = 'QuotaExceededError') { failSet = Boolean(v); setErrorName = name; },
    raw(k = SAVE_STORAGE_KEY) { return map.has(k) ? map.get(k) : null; },
    writeRaw(raw, k = SAVE_STORAGE_KEY) { map.set(k, String(raw)); },
    getSetCalls() { return setCalls; },
    getItem(k) {
      if (failGet) { const e = new Error('blocked'); e.name = 'SecurityError'; throw e; }
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      setCalls++;
      if (failSet) { const e = new Error('quota'); e.name = setErrorName; throw e; }
      map.set(k, String(v));
    },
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
    const node = {
      tagName: tag.toUpperCase(),
      id,
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [],
      parentNode: null,
      textContent: '',
      value: '',
      disabled: false,
      inert: false,
      isConnected: true,
      scrollTop: 0,
      clientWidth: 360,
      clientHeight: 360,
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { this.id = String(v); nodes.set(this.id, this); } },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(ch) { if (ch) { ch.parentNode = node; node.children.push(ch); } return ch; },
      removeChild(ch) { const i = node.children.indexOf(ch); if (i >= 0) { node.children.splice(i, 1); ch.parentNode = null; } return ch; },
      replaceChildren(...chs) { node.children = []; for (const ch of chs) node.appendChild(ch); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
      click() { node.focus(); node.dispatchEvent({ type: 'click', target: node, detail: 1, preventDefault() {}, stopImmediatePropagation() {} }); },
      focus() { activeEl = node; },
      blur() { if (activeEl === node) activeEl = null; },
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      closest(sel) {
        const parts = sel.split(',');
        let cur = node;
        while (cur) {
          for (const p of parts) {
            const s = p.trim();
            if (s === '[hidden]' && cur.hasAttribute('hidden')) return cur;
            if (s === '[inert]' && (cur.inert || cur.hasAttribute('inert'))) return cur;
            if (s === '[aria-hidden="true"]' && cur.getAttribute('aria-hidden') === 'true') return cur;
          }
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel.includes('button') && ch.tagName === 'BUTTON') out.push(ch);
            else if (sel.includes('[role="radio"]') && ch.getAttribute('role') === 'radio') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel.includes('[data-word]') && ch.hasAttribute('data-word')) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 360, right: 360, bottom: 360 }),
    };
    if (id) nodes.set(id, node);
    return node;
  }

  const body = makeNode('body', 'body');
  const html = makeNode('html', 'html');
  const doc = {
    documentElement: html,
    body,
    hidden: false,
    get activeElement() { return activeEl; },
    getElementById(id) { return nodes.get(id) || null; },
    createElement(tag) { return makeNode(tag); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t) }; },
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 's06-classic-row',
    'btn-s06-classic', 'btn-s06-latch', 'btn-s06-latch-label', 'btn-s06-back',
    'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label',
    'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label',
    'btn-pause-wordcheck', 'btn-pause-wordcheck-label', 'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge',
    'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'assay-od1-pill', 'assay-od1-footer', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label',
    'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title',
    'btn-copy-daily', 'btn-share-score', 'share-score-value', 'assay-word-list', 'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label',
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-score-val', 'hud-words-badge', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'btn-finish-assay', 'btn-finish-assay-label', 'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'sheet-backdrop', 'sheet-settings', 's05-od1-badge', 'btn-reset-save', 'reset-inline-confirm', 'btn-reset-confirm-yes', 'btn-reset-confirm-no',
  ]) {
    makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  }
  const confirmBox = doc.getElementById('pause-inline-confirm');
  confirmBox.appendChild(doc.getElementById('pause-confirm-text'));
  confirmBox.appendChild(doc.getElementById('btn-pause-confirm-yes'));
  confirmBox.appendChild(doc.getElementById('btn-pause-confirm-no'));
  confirmBox.setAttribute('hidden', '');
  doc.getElementById('pause-save-status').setAttribute('hidden', '');
  doc.getElementById('btn-pause-save-exit').appendChild(doc.getElementById('btn-pause-save-exit-label'));
  doc.getElementById('btn-pause-daily-save').appendChild(doc.getElementById('btn-pause-daily-save-label'));
  doc.getElementById('s05-od1-badge').setAttribute('hidden', '');
  doc.getElementById('reset-inline-confirm').setAttribute('hidden', '');
  return doc;
}

function makeMockWin(clk) {
  const listeners = new Map();
  return {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/', search: '' },
    setTimeout: (fn, ms) => clk.setTimeout(fn, ms),
    clearTimeout: (id) => clk.clearTimeout(id),
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
}

test('W5-P-N01 (qs-save-before-leave): quota fault on PINE and on exit announces failure, preserves QUARTZ 19, and recovers to 28 on retry', async () => {
  const dict = await getDict();
  const backend = makeFaultStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN, startMs: 1000, startEpochMs: DEC12_NOON });
  const doc = makeMockDom();
  const win = makeMockWin(clk);

  const boot = () => createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: doc, window: win, clock: clk, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });

  // 1. Save QUARTZ (19 pts) cleanly.
  const g1 = boot();
  g1.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo' });
  g1.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  assert.equal(g1.getState().score, 19);
  g1.act('pause');
  doc.getElementById('btn-pause-save-exit').click();
  assert.equal(g1.getState().screen, 'S02_TITLE_BENCH');
  const saved19 = JSON.parse(backend.raw());
  assert.deepEqual(saved19.activeRun.claimedPaths, [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }]);

  // 2. Continue, inject QuotaExceededError on PINE (28 pts), pause, and verify visible status + honest label.
  g1.act('continueGame');
  assert.equal(g1.getState().score, 19);
  backend.setFailSet(true, 'QuotaExceededError');
  g1.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  assert.equal(g1.getState().score, 28);
  g1.act('pause');
  assert.equal(g1.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(doc.getElementById('pause-save-status').hasAttribute('hidden'), false, 'Pause must show visible unsaved status when write failed');
  assert.match(doc.getElementById('pause-save-status-text').textContent, /unsaved|not.*saved|storage/i);
  assert.match(doc.getElementById('btn-pause-save-exit-label').textContent, /retry/i, 'Save button must distinguish retryable unsaved state');

  // 3. Attempt Save & Exit -> visible + announced failure, Cancel focused, prior 19-pt QUARTZ intact.
  doc.getElementById('sr-live-assertive').textContent = '';
  doc.getElementById('btn-pause-save-exit').click();
  assert.equal(g1.getState().screen, 'S08_PAUSED_VEILED', 'Failed Save & Exit must remain veiled on Pause');
  assert.equal(doc.getElementById('pause-inline-confirm').hasAttribute('hidden'), false, 'Failure confirmation must be visible');
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-confirm-no'), 'Cancel must be focused by default');
  assert.match(doc.getElementById('sr-live-assertive').textContent, /not.*saved|unsaved/i, 'Failure must be announced assertively before leaving');
  assert.deepEqual(JSON.parse(backend.raw()).activeRun.foundWords, ['QUARTZ'], 'Prior 19-pt QUARTZ record must remain intact');

  // 4. Cancel -> focus returns to Save & Exit, resume keeps 28, retry on writable store persists both paths.
  doc.getElementById('btn-pause-confirm-no').click();
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-save-exit'), 'Cancel returns focus to Save & Exit');
  g1.act('resume');
  assert.equal(g1.getState().score, 28);

  // Failure ONLY on exit: make writable for pause, fail only when clicking Save & Exit, then recover.
  backend.setFailSet(false);
  g1.act('pause');
  backend.setFailSet(true, 'QuotaExceededError');
  doc.getElementById('sr-live-assertive').textContent = '';
  doc.getElementById('btn-pause-save-exit').click();
  assert.equal(g1.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(doc.getElementById('pause-inline-confirm').hasAttribute('hidden'), false);
  assert.match(doc.getElementById('sr-live-assertive').textContent, /not.*saved|unsaved/i);
  doc.getElementById('btn-pause-confirm-no').click();

  // Writable retry succeeds and controller restart restores both original paths at 28.
  backend.setFailSet(false);
  doc.getElementById('btn-pause-save-exit').click();
  assert.equal(g1.getState().screen, 'S02_TITLE_BENCH');
  g1.destroy();

  const doc2 = makeMockDom();
  const g2 = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: doc2, window: makeMockWin(clk), clock: clk, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });
  g2.act('continueGame');
  assert.equal(g2.getState().score, 28);
  assert.deepEqual(
    g2.getState().claimedPaths.map((c) => ({ word: c.word, path: c.path })),
    [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }, { word: 'PINE', path: [8, 9, 10, 11] }],
  );
  g2.destroy();
});

test('W5-P-N01 (qs-exit-preserves-read-only): blocked backend, newer schema installed while paused, and Daily write fault', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN, startMs: 1000, startEpochMs: DEC12_NOON });

  // A. Completely blocked storage: playable, honest Pause status, no dead Continue after voluntary departure.
  const blockedBackend = makeFaultStorage({ blockGet: true, blockSet: true });
  const docBlocked = makeMockDom();
  const gBlocked = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: docBlocked, window: makeMockWin(clk), clock: clk, storageBackend: blockedBackend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });
  gBlocked.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo' });
  gBlocked.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  assert.equal(gBlocked.getState().score, 19);
  gBlocked.act('pause');
  assert.equal(docBlocked.getElementById('pause-save-status').hasAttribute('hidden'), false);
  docBlocked.getElementById('btn-pause-save-exit').click();
  assert.equal(docBlocked.getElementById('pause-inline-confirm').hasAttribute('hidden'), false);
  docBlocked.getElementById('btn-pause-confirm-yes').click();
  assert.equal(gBlocked.getState().screen, 'S02_TITLE_BENCH');
  assert.equal(docBlocked.getElementById('btn-continue-game').hasAttribute('hidden'), true, 'Blocked backend must not show a broken Continue');
  gBlocked.destroy();

  // B. Newer schema v2 installed while paused on an Official Daily: byte-identical preservation, honest read-only prompt, no stale Resume Daily or Continue on Title.
  const v2Backend = makeFaultStorage();
  const docV2 = makeMockDom();
  const gV2 = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: docV2, window: makeMockWin(clk), clock: clk, storageBackend: v2Backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });
  gV2.act('startDaily', { openSluice: true, skipVeil: true });
  assert.equal(gV2.getState().isPracticeDaily, false);
  gV2.act('pause');

  const futurePayload = JSON.stringify({ schemaVersion: 2, futureFeature: 'preserve-exact-bytes', score: 999 });
  v2Backend.writeRaw(futurePayload);
  docV2.getElementById('sr-live-assertive').textContent = '';
  docV2.getElementById('btn-pause-daily-save').click();
  assert.equal(v2Backend.raw(), futurePayload, 'Newer schema bytes must stay byte-identical');
  assert.equal(gV2.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(docV2.getElementById('pause-inline-confirm').hasAttribute('hidden'), false);
  assert.match(docV2.getElementById('pause-confirm-text').textContent, /newer save|read-only/i, 'Newer-version failure must explain read-only state without promising retry');
  assert.match(docV2.getElementById('sr-live-assertive').textContent, /newer save|read-only/i);
  assert.equal(docV2.activeElement, docV2.getElementById('btn-pause-confirm-no'));

  // Cancel -> stay paused, Pause UI reflects read-only and no longer promises Resume Today.
  docV2.getElementById('btn-pause-confirm-no').click();
  assert.equal(docV2.getElementById('pause-save-status').hasAttribute('hidden'), false);
  assert.equal(/Resume Today/i.test(docV2.getElementById('btn-pause-daily-save-label').textContent), false, 'Read-only Daily must not promise Resume Today');

  // Voluntary departure -> Title shows OD1 notice and NO dead Continue or stale Resume Daily!
  docV2.getElementById('btn-pause-daily-save').click();
  docV2.getElementById('btn-pause-confirm-yes').click();
  assert.equal(gV2.getState().screen, 'S02_TITLE_BENCH');
  assert.equal(v2Backend.raw(), futurePayload, 'Voluntary departure must not overwrite newer schema');
  assert.equal(docV2.getElementById('od1-title-banner').hasAttribute('hidden'), false, 'OD1 notice visible on Title');
  assert.equal(docV2.getElementById('btn-continue-game').hasAttribute('hidden'), true, 'No dead Continue button under newer schema');
  assert.equal(/Resume Daily/i.test(docV2.getElementById('daily-cta-main').textContent), false, 'No stale Resume Daily under newer schema');
  gV2.destroy();

  // C. Official Daily checkpoint write failure (quota): Pause must not promise Resume Today; failure keeps prior durable checkpoint.
  const dailyFailBackend = makeFaultStorage();
  const docDF = makeMockDom();
  const gDF = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: docDF, window: makeMockWin(clk), clock: clk, storageBackend: dailyFailBackend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });
  gDF.act('startDaily', { openSluice: true, skipVeil: true });
  const beforeFailRaw = dailyFailBackend.raw();
  dailyFailBackend.setFailSet(true, 'QuotaExceededError');
  gDF.act('pause');
  assert.equal(docDF.getElementById('pause-save-status').hasAttribute('hidden'), false, 'Failed Daily pause flush must show visible unsaved status');
  assert.equal(/Resume Today/i.test(docDF.getElementById('btn-pause-daily-save-label').textContent), false, 'Failed Daily must not promise Resume Today');
  docDF.getElementById('btn-pause-daily-save').click();
  assert.equal(gDF.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(dailyFailBackend.raw(), beforeFailRaw, 'Prior durable Daily checkpoint bytes preserved on quota error');
  gDF.destroy();
});

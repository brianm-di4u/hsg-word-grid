// W1-B10 (W5-S1-01) Protected Tray & Explicit Replacement Node Suite.
// Covers flow_quick_preserve (including legacy migrated saves, Quick Dig 5x5, pagehide, drawer)
// and flow_save_replace (tab-only status, replacement confirm, Cancel focus trace, fault injection, Next Dig).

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

function makeFaultStorage() {
  const map = new Map();
  let failSet = false;
  return {
    setFailSet(v) { failSet = Boolean(v); },
    raw(k = SAVE_STORAGE_KEY) { return map.has(k) ? map.get(k) : null; },
    writeRaw(raw, k = SAVE_STORAGE_KEY) { map.set(k, String(raw)); },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      if (failSet) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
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

  const doc = {
    documentElement: makeNode('html', 'html'),
    body: makeNode('body', 'body'),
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
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5', 'btn-more-modes',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    'sheet-backdrop', 'sheet-modes', 's03-mode-tabs', 'mtab-solo', 'mtab-rival', 'mtab-relaxed', 'mtab-daily',
    's03-rival-list', 's03-rival-tag', 's03-rival-boast', 's03-grid-section', 's03-dur-section', 's03-orient-group', 's03-orient-hint',
    'btn-s03-launch', 'btn-s03-launch-label', 'btn-s03-close',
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
    dispatchEvent(ev) { for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
}

test('W5-S1-01 (flow_quick_preserve): migrated QUARTZ 19 save survives 1-click 5x5 empty quit, pagehide, and drawer launch', async () => {
  const dict = await getDict();
  const backend = makeFaultStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000, startEpochMs: DEC12_NOON });

  // Seed a migrated pre-wave v1 save (no attemptId!) with QUARTZ 19 pts, custom handedness setting, and specific seed/time.
  const migratedSave = {
    schemaVersion: 1,
    activeRun: {
      synthetic: true,
      mode: 'solo',
      ruleset: 'quartz',
      gridSize: 4,
      durationSec: 180,
      boardSeed: 404,
      orientationMode: 'aligned',
      faces: [...FIXTURE_4X4.faces],
      veinIndices: [1, 10],
      rotation: 2,
      claimedPaths: [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }],
      foundWords: ['QUARTZ'],
      remainingMs: 141200,
      elapsedMs: 38800,
      paused: true,
      lastSavedEpochMs: DEC12_NOON - 5000,
    },
    settings: { handedness: 'left', contrast: 'high' },
  };
  backend.writeRaw(JSON.stringify(migratedSave));

  const boot = () => {
    const doc = makeMockDom();
    const win = makeMockWin(clk);
    const g = createGameController({
      dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
      document: doc, window: win, clock: clk, storageBackend: backend,
      canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
    });
    return { g, doc, win };
  };

  // 1. One-click Quick Dig 5x5 -> immediate empty Quit -> migrated 4x4 QUARTZ intact!
  const s1 = boot();
  s1.doc.getElementById('btn-quick-dig-5').click();
  assert.equal(s1.g.getState().screen, 'S07_ACTIVE_PLAY', 'Quick Dig 5x5 starts immediately in 1 click');
  assert.equal(s1.g.getState().gridSize, 5);
  s1.g.act('pause');
  // Must clearly identify tab-only competing tray (NOT say "browser storage unavailable")!
  assert.equal(s1.doc.getElementById('pause-save-status').hasAttribute('hidden'), false, 'Tab-only status banner visible in Pause');
  assert.match(s1.doc.getElementById('pause-save-status-text').textContent, /this tab only/i, 'Pause status explains this tab only while old save is safe');
  assert.match(s1.doc.getElementById('btn-pause-save-exit-label').textContent, /replace saved tray/i, 'Save button explicitly states Replace Saved Tray & Exit');

  s1.doc.getElementById('btn-pause-quit').click();
  assert.equal(s1.g.getState().screen, 'S02_TITLE_BENCH', 'Empty quit leaves immediately');

  // 2. Quick Dig 5x5 -> pagehide -> migrated 4x4 QUARTZ still intact!
  s1.doc.getElementById('btn-quick-dig-5').click();
  s1.win.dispatchEvent({ type: 'pagehide' });
  s1.g.destroy();

  // 3. Drawer launch -> empty Quit -> migrated 4x4 QUARTZ still intact!
  const s2 = boot();
  s2.g.act('openModeDrawer', { tab: 'solo' });
  s2.doc.getElementById('btn-s03-launch').click();
  assert.equal(s2.g.getState().screen, 'S07_ACTIVE_PLAY');
  s2.g.act('pause');
  s2.doc.getElementById('btn-pause-quit').click();
  s2.g.destroy();

  // 4. Reload / restart and Continue -> exact QUARTZ path, 19 pts, 141200ms, seed 404, rotation 2, settings intact!
  const s3 = boot();
  s3.doc.getElementById('btn-continue-game').click();
  const resumed = s3.g.getState();
  assert.equal(resumed.screen, 'S07_ACTIVE_PLAY');
  assert.equal(resumed.gridSize, 4);
  assert.equal(resumed.score, 19);
  assert.equal(resumed.remainingMs, 141200);
  assert.equal(resumed.seed, 404);
  assert.equal(resumed.rotation, 2);
  assert.equal(resumed.handedness, 'left');
  assert.equal(resumed.contrast, 'high');
  assert.deepEqual(resumed.claimedPaths.map((c) => ({ word: c.word, path: c.path })), [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }]);
  s3.g.destroy();
});

test('W5-S1-01 (flow_save_replace): claiming on competing tray requires consent, preserves focus on Cancel, survives fault injection & Next Dig', async () => {
  const dict = await getDict();
  const backend = makeFaultStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, startMs: 1000, startEpochMs: DEC12_NOON });
  const doc = makeMockDom();
  const win = makeMockWin(clk);

  const g = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: doc, window: win, clock: clk, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });

  // Protect prior 4x4 QUARTZ tray (19 pts)
  g.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo' });
  g.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  g.act('pause');
  doc.getElementById('btn-pause-save-exit').click();
  const protectedActiveRun = JSON.stringify(JSON.parse(backend.raw()).activeRun);

  // Start second tray, claim PINE, pause -> Pause shows tab-only notice + Replace Saved Tray & Exit
  g.act('setForcedBoard', { ...FIXTURE_4X4, mode: 'solo', seed: 909 });
  g.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  assert.equal(g.getState().score, 9);
  g.act('pause');
  assert.match(doc.getElementById('pause-save-status-text').textContent, /this tab only/i);
  assert.match(doc.getElementById('btn-pause-save-exit-label').textContent, /replace saved tray/i);
  const beforeReplaceRaw = backend.raw();

  // Attempt replacement -> announced assertively, Cancel focused -> Cancel preserves prior save & returns focus!
  doc.getElementById('sr-live-assertive').textContent = '';
  doc.getElementById('btn-pause-save-exit').click();
  assert.equal(doc.getElementById('pause-inline-confirm').hasAttribute('hidden'), false);
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-confirm-no'));
  assert.match(doc.getElementById('sr-live-assertive').textContent, /replace your saved tray/i, 'Replacement prompt announced assertively');
  doc.getElementById('btn-pause-confirm-no').click();
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-save-exit'), 'Cancel returns focus to Save & Exit');
  assert.equal(JSON.stringify(JSON.parse(backend.raw()).activeRun), protectedActiveRun, 'Cancel leaves protected activeRun slot intact');
  assert.equal(backend.raw(), beforeReplaceRaw, 'Cancel writes nothing');

  // Confirm replacement while persistence is denied -> failure warning visible + announced, prior durable copy intact, Cancel restores focus!
  backend.setFailSet(true);
  doc.getElementById('btn-pause-save-exit').click();
  doc.getElementById('sr-live-assertive').textContent = '';
  doc.getElementById('btn-pause-confirm-yes').click();
  assert.equal(g.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(doc.getElementById('pause-inline-confirm').hasAttribute('hidden'), false);
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-confirm-no'));
  assert.match(doc.getElementById('pause-confirm-text').textContent, /prior saved tray is still intact/i);
  assert.match(doc.getElementById('sr-live-assertive').textContent, /prior saved tray is still intact/i);
  assert.equal(backend.raw(), beforeReplaceRaw, 'Failed replacement keeps prior durable bytes intact');
  assert.equal(JSON.stringify(JSON.parse(backend.raw()).activeRun), protectedActiveRun, 'Protected activeRun remains untouched');
  doc.getElementById('btn-pause-confirm-no').click();
  assert.equal(doc.activeElement, doc.getElementById('btn-pause-save-exit'), 'Cancel after failed replacement returns focus cleanly');

  // Finish second tray -> start another from Next Dig -> protected tray STILL intact!
  backend.setFailSet(false);
  g.act('resume');
  g.act('finishRound', { immediateAssay: true });
  doc.getElementById('btn-next-dig').click();
  assert.equal(JSON.parse(backend.raw()).activeRun.foundWords.join(','), 'QUARTZ', 'Assay finish and Next Dig never overwrite protected tray');
  g.destroy();
});

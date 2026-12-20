// W1-B10 (W5-S1-03) Local Save Reset & Daily Eligibility Handoff Node Suite.
// Covers flow_daily_reset and qs-reset-date-handoff: confirmation copy, Cancel vs Confirm,
// minimal spentDate retention across both rulesets (interrupted + settled), stale tab rejection,
// mergeSaves preservation, D -> D+1 rollover, and mid-Settings newer schema v2 read-only protection.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { createStorageManager, mergeSaves, SAVE_STORAGE_KEY } from '../src/js/storage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML_SRC = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const DAY_D = '2026-12-12';
const DAY_D_EPOCH = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
const DAY_D1_EPOCH = new Date(2026, 11, 13, 12, 0, 0, 0).getTime();

function makeMemoryStorage() {
  const map = new Map();
  return {
    raw(k = SAVE_STORAGE_KEY) { return map.has(k) ? map.get(k) : null; },
    writeRaw(raw, k = SAVE_STORAGE_KEY) { map.set(k, String(raw)); },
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
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    'btn-nav-settings', 'sheet-backdrop', 'sheet-settings', 's05-tabs', 'rtab-settings', 'rtab-howto',
    'rpanel-settings', 'rpanel-howto', 's05-od1-badge', 'btn-s05-close',
    'btn-reset-save', 'reset-inline-confirm', 'btn-reset-confirm-yes', 'btn-reset-confirm-no',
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
  ]) {
    makeNode(id.startsWith('btn-') ? 'button' : 'div', id);
  }
  const resetBox = doc.getElementById('reset-inline-confirm');
  resetBox.appendChild(doc.getElementById('btn-reset-confirm-yes'));
  resetBox.appendChild(doc.getElementById('btn-reset-confirm-no'));
  resetBox.setAttribute('hidden', '');
  doc.getElementById('s05-od1-badge').setAttribute('hidden', '');
  doc.getElementById('sheet-settings').setAttribute('hidden', '');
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

test('W5-S1-03: Reset confirmation copy names personal data, saved trays, settings, and today’s local date restriction', () => {
  const m = HTML_SRC.match(/id="reset-inline-confirm"[\s\S]*?<p class="inline-confirm__text">([^<]+)<\/p>/);
  assert.ok(m, 'reset-inline-confirm prompt text exists in src/index.html');
  const copy = m[1];
  assert.match(copy, /scores/i, 'Copy mentions scores');
  assert.match(copy, /streaks/i, 'Copy mentions streaks');
  assert.match(copy, /Specimens/i, 'Copy mentions Specimens');
  assert.match(copy, /saved trays|trays/i, 'Copy mentions saved/interrupted trays');
  assert.match(copy, /settings/i, 'Copy mentions settings');
  assert.match(copy, /Daily.*Practice|Practice.*until tomorrow/i, 'Copy explains continuing local Daily date restriction until tomorrow');
  assert.equal(/browser data|clear cookies|incognito/i.test(copy), false, 'Makes no promise across manual browser storage deletion');
});

test('W5-S1-03 (storage): mergeSaves and non-browser handleStorageEvent preserve spentDate/resetId and block stale data revival', () => {
  const backend = makeMemoryStorage();
  const nowEpoch = () => DAY_D_EPOCH;
  const tab1 = createStorageManager({ backend, interactive: true, nowEpoch, eventTarget: null });
  const tab2 = createStorageManager({ backend, interactive: true, nowEpoch, eventTarget: null });
  tab1.load();
  tab2.load();

  tab1.recordCareerWord({ word: 'QUARTZ' });
  tab1.recordSpecimenDiscovery({ cardId: 'AR-GQ-01', rootWord: 'QUARTZ' });
  assert.equal(tab1.startDailyCheckpoint({ startDate: DAY_D, ruleset: 'quartz' }).official, true);
  assert.equal(tab1.completeDailyRun({ startDate: DAY_D, ruleset: 'quartz', score: 19 }).savedAsOfficial, true);

  // Older tab2 loads/syncs pre-reset state
  tab2.handleStorageEvent({ key: SAVE_STORAGE_KEY, newValue: backend.raw() });
  assert.equal(tab2.getState().career.totalWords, 1);

  // Tab1 confirms Reset -> clears personal data and keeps ONLY minimal spentDate
  const resetRes = tab1.resetSave();
  assert.equal(resetRes.persisted, true);
  const afterReset = JSON.parse(backend.raw());
  assert.equal(afterReset.spentDate, DAY_D);
  assert.equal(afterReset.career.totalWords, 0);
  assert.deepEqual(afterReset.specimens, {});
  assert.deepEqual(afterReset.daily_official, {});
  assert.deepEqual(afterReset.daily_classic, {});
  assert.equal(afterReset.dailyStreak.current, 0);

  // mergeSaves itself must retain spentDate and resetId
  const merged = mergeSaves(tab2.getState(), afterReset);
  assert.equal(merged.spentDate, DAY_D, 'mergeSaves must preserve spentDate');
  assert.equal(merged.resetId, afterReset.resetId, 'mergeSaves must preserve resetId');

  // Non-browser storage event into older tab2 must honor reset_elsewhere and NOT revive erased data!
  const evRes = tab2.handleStorageEvent({ key: SAVE_STORAGE_KEY, newValue: backend.raw() });
  assert.equal(evRes.resetElsewhere, true, 'handleStorageEvent recognizes remote resetId');
  assert.equal(tab2.getState().career.totalWords, 0, 'Older tab must not revive erased career words');
  assert.deepEqual(tab2.getState().specimens, {}, 'Older tab must not revive erased specimens');
  assert.equal(tab2.getDailyStatus(DAY_D).isPracticeOnly, true, 'Older tab sees today as Practice-only');

  // Stale settings write from older tab2 must be rejected and must not overwrite disk!
  const beforeStaleRaw = backend.raw();
  const staleWrite = tab2.updateSettings({ tapOnly: true });
  assert.equal(staleWrite.persisted, false, 'Stale tab write after reset is rejected');
  assert.equal(backend.raw(), beforeStaleRaw, 'Stale tab cannot revive erased personal data or mutate disk');
});

test('W5-S1-03 (controller): mid-Settings newer schema v2 stays byte-identical with visible #s05-od1-badge warning', async () => {
  const dict = await getDict();
  const backend = makeMemoryStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: DAY_D_EPOCH });
  const doc = makeMockDom();
  const win = makeMockWin(clk);

  const g = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: doc, window: win, clock: clk, storageBackend: backend,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });

  // Start & complete an official Daily on D, open Settings, cancel Reset once
  g.act('startDaily', { openSluice: true, skipVeil: true });
  g.act('finishRound', { immediateAssay: true });
  g.act('returnToTitle');
  const beforeCancelRaw = backend.raw();

  g.act('openSettings', { tab: 'settings' });
  doc.getElementById('btn-reset-save').click();
  assert.equal(doc.activeElement, doc.getElementById('btn-reset-confirm-no'), 'Keep Save focused by default');
  doc.getElementById('btn-reset-confirm-no').click();
  assert.equal(backend.raw(), beforeCancelRaw, 'Cancel preserves exact record');

  // Install newer schema v2 WHILE Settings is open, then attempt Reset confirmation
  const v2Raw = JSON.stringify({ schemaVersion: 2, futureKey: 'do-not-touch' });
  backend.writeRaw(v2Raw);
  doc.getElementById('sr-live-assertive').textContent = '';
  doc.getElementById('btn-reset-save').click();
  doc.getElementById('btn-reset-confirm-yes').click();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(backend.raw(), v2Raw, 'Newer schema stays byte-identical on Reset attempt');
  assert.equal(doc.getElementById('btn-reset-save').disabled, true, 'Reset button disables on newer schema');
  assert.equal(doc.getElementById('s05-od1-badge').hasAttribute('hidden'), false, 'Visible #s05-od1-badge warning appears inside open Settings');
  assert.match(doc.getElementById('sr-live-assertive').textContent, /newer save/i, 'Newer save warning announced assertively');
  g.destroy();

  // Separate run: confirm Reset on D (interrupted Classic Daily) -> D stays Practice in both rules, D+1 admits once!
  const backend2 = makeMemoryStorage();
  const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: DAY_D_EPOCH });
  const doc2 = makeMockDom();
  const g2 = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: doc2, window: makeMockWin(clk2), clock: clk2, storageBackend: backend2,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });
  g2.act('startDaily', { ruleset: 'classic', openSluice: true, skipVeil: true });
  assert.equal(g2.getState().isPracticeDaily, false, 'Official Classic Daily admitted on D');
  g2.act('pause');
  doc2.getElementById('btn-pause-daily-save').click();
  g2.act('openSettings', { tab: 'settings' });
  doc2.getElementById('btn-reset-save').click();
  doc2.getElementById('btn-reset-confirm-yes').click();
  await Promise.resolve();
  await Promise.resolve();
  g2.act('closeSheet');

  // Same day D: both Quartz and Classic are Practice
  for (const rs of ['quartz', 'classic']) {
    g2.act('startDaily', { ruleset: rs, openSluice: true, skipVeil: true });
    assert.equal(g2.getState().isPracticeDaily, true, `Same-day ${rs} after reset must be Practice`);
    g2.act('finishRound', { immediateAssay: true });
    assert.equal(JSON.parse(backend2.raw()).dailyStreak.current, 0, 'Same-day Practice cannot credit streak');
    g2.act('returnToTitle');
  }
  g2.destroy();

  // Next local day D+1: admits officially exactly once!
  const clkD1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000, initialEpochMs: DAY_D1_EPOCH });
  const docD1 = makeMockDom();
  const gD1 = createGameController({
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    document: docD1, window: makeMockWin(clkD1), clock: clkD1, storageBackend: backend2,
    canvas: makeMockCanvas(), createCanvas: makeMockCanvas, syncBoot: true, deferRenderer: false,
  });
  gD1.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
  assert.equal(gD1.getState().isPracticeDaily, false, 'Tomorrow D+1 admits officially');
  gD1.act('finishRound', { immediateAssay: true });
  assert.equal(JSON.parse(backend2.raw()).dailyStreak.current, 1, 'Tomorrow D+1 credits streak once');
  gD1.destroy();
});

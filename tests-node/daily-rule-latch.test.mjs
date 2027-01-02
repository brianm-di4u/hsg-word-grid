// W2-B01 (W1-S3-02): Daily S06 Draft Rule Latch, Eligibility Notice & Classic Rival Cue Node Suite.
// Covers: w1s1-classic-opponent-cue, qs-daily-rule-latch, quartz-concept-classic-silhouette,
// qs-w2-classic-route, qs_hierarchy_daily_marks, wg-s4-switch-rule-under-cover,
// flow_daily_choice, w5s3-classic-label, qs-s3-rule-switch, bench-one-classic-rule,
// w6s2-daily-rule-commit, qs6qa-covered-rules.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { SAVE_STORAGE_KEY } from '../src/js/storage.js';
import { formatS06PreStartModel, formatTracePreviewModel } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DEC12 = '2026-12-12';
const DEC12_NOON = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64);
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
    const node = {
      tagName: tag.toUpperCase(), id,
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [], parentNode: null, textContent: '', value: '', disabled: false, inert: false,
      isConnected: true, scrollTop: 0, clientWidth: 360, clientHeight: 360,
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
      scrollIntoView() {},
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel.includes('[role="gridcell"]') && ch.getAttribute('role') === 'gridcell') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel.includes('[data-word]') && ch.hasAttribute('data-word')) out.push(ch);
            else if (sel.includes('[data-tab]') && ch.hasAttribute('data-tab')) out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 48, height: 48, right: 48, bottom: 48 }),
    };
    if (id) nodes.set(id, node);
    return node;
  }

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-stage', 'tray-wrap',
    'aria-grid-mount', 'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-count', 'hud-specimen-pip', 'hud-rank-fill', 'hud-rank-delta', 'hud-deck',
    'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip', 's06-classic-row',
    'btn-s06-classic', 'btn-s06-latch', 'btn-s06-latch-label', 'btn-s06-back',
    'veil-paused', 'pause-rail', 'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label',
    'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-save-exit-label', 'btn-pause-restart',
    'btn-pause-restart-label', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'pause-save-status', 'pause-save-status-text', 'pause-inline-confirm', 'pause-confirm-text',
    'expiry-banner', 'expiry-autobank', 'workbench-rail', 'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'assay-s11-bar', 'assay-s11-label', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill',
    'assay-summary', 'assay-forensics', 'assay-replay-bar', 'assay-heading', 'assay-total-score', 'assay-rank-crest',
    'assay-mode-badge', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'assay-specimen-box', 'btn-assay-open-case',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily',
    'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line', 'assay-word-list',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'assay-next-dig', 'next-dig-text',
    'btn-next-dig', 'btn-next-dig-label', 'assay-od1-footer', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue',
    'btn-continue-game', 'continue-cta-meta', 'od1-title-banner', 'od1-title-text', 'btn-od1-chip',
    'title-specimen-peek', 'title-specimen-peek-text', 'nk06-classic-plate', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'btn-glint', 'glint-count', 'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    's03-mode-tabs', 's03-rival-section', 's03-daily-section', 's03-relaxed-section', 's03-grid-section',
    's03-dur-section', 's03-rival-list', 's03-rival-tag', 's03-rival-boast', 's03-contested-rule',
    'btn-s03-classic', 's03-orient-group', 's03-orient-hint', 'btn-s03-launch', 'btn-s03-launch-label',
    'btn-reset-save', 's05-od1-badge', 'btn-high-scores', 'btn-drawer-scores', 'btn-share-score', 'share-score-value',
    'link-high-scores', 'confirm-relaxed', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-pct', 'hud-hourglass-compact', 'hud-hourglass-desktop',
  ]) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (id === 'btn-assay-nearmiss') {
      const svg = makeNode('svg');
      const use = makeNode('use', 'assay-nearmiss-ico');
      use.setAttribute('href', '#ico-bridge');
      svg.appendChild(use);
      n.appendChild(svg);
    }
  }
  const tabs = nodes.get('assay-tabs');
  for (const [id, tab] of [['ftab-finds', 'finds'], ['ftab-near', 'near'], ['ftab-veins', 'veins'], ['ftab-all', 'all']]) {
    const b = nodes.get(id);
    b.setAttribute('role', 'tab');
    b.setAttribute('data-tab', tab);
    tabs.appendChild(b);
  }
  return {
    documentElement: makeNode('html'),
    body: makeNode('body'),
    hidden: false,
    get activeElement() { return activeEl; },
    getElementById: (id) => nodes.get(id) || null,
    createElement: (tag) => makeNode(tag),
    createTextNode: (t) => ({ textContent: String(t) }),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };
}

function makeMockWindow(w = 1280, h = 800) {
  return {
    innerWidth: w, innerHeight: h, devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', search: '?gl=0' },
    navigator: { userAgent: 'Mozilla/5.0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
  };
}

test('W1-S3-02: S06 keeps draft rule isolated until latch, surfaces shared-shot eligibility for Visit 1 & returning players, and Classic Rival cue omits veins', async () => {
  // 1. Unit: w1s1-classic-opponent-cue — Classic Rival trace cue never urges vein hunting
  const cueClassic4 = formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'classic', showRivalRuleCue: true });
  const cueClassic5 = formatTracePreviewModel({ phase: 'empty', gridSize: 5, ruleset: 'classic', showRivalRuleCue: true });
  const cueQuartz4 = formatTracePreviewModel({ phase: 'empty', gridSize: 4, ruleset: 'quartz', showRivalRuleCue: true });
  assert.match(cueClassic4.text, /cancel to 0 pts/i);
  assert.equal(/vein|bridge|2x|3x|2×|3×/i.test(cueClassic4.text), false, `Classic 4x4 rival cue omits veins ("${cueClassic4.text}")`);
  assert.match(cueClassic4.text, /unique/i);
  assert.match(cueClassic5.text, /4\+.*letter/i);
  assert.equal(/vein|bridge/i.test(cueClassic5.text), false, `Classic 5x5 rival cue omits veins ("${cueClassic5.text}")`);
  assert.match(cueQuartz4.text, /cancel to 0 pts/i);
  assert.match(cueQuartz4.text, /vein/i);

  // 2. Unit: formatS06PreStartModel shows shared-shot eligibility notice on Visit 1 & returning visits
  const mV1 = formatS06PreStartModel({ mode: 'daily', gridSize: 4, ruleset: 'quartz', dateStr: DEC12, roundsCompleted: 0 });
  const mRet = formatS06PreStartModel({ mode: 'daily', gridSize: 4, ruleset: 'classic', dateStr: DEC12, roundsCompleted: 4 });
  const mPrac = formatS06PreStartModel({ mode: 'daily', gridSize: 4, ruleset: 'classic', dateStr: DEC12, roundsCompleted: 4, isPracticeDaily: true });
  assert.match(mV1.dailyNotice, /1 official shot/i, 'Visit 1 S06 states shared one-shot rule');
  assert.match(mRet.dailyNotice, /1 official shot/i, 'Returning player S06 states shared one-shot rule');
  assert.match(mRet.dailyNotice, /Pure Classic/i, 'Returning player S06 reflects selected Classic rule');
  assert.match(mPrac.dailyNotice, /Practice/i, 'Practice Daily S06 reflects Practice state');
  assert.equal(mV1.resumeInfo, '', 'Unresumed S06 keeps resumeInfo empty for backward compatibility');

  // 3. Controller: Toggling S06 Classic keeps R.ruleset equal to prepared board until openSluice
  const dict = await getDict();
  const store = makeMemoryStorage();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: DEC12_NOON });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  ctrl.hooks.act('startDaily', { dateStr: DEC12, ruleset: 'quartz' });
  assert.equal(ctrl.hooks.getState().screen, 'S06_PRE_START_VEILED');
  assert.equal(ctrl.hooks.getState().veiled, true);
  assert.equal(ctrl.hooks.getState().ruleset, 'quartz');
  assert.equal(ctrl.hooks.getState().cCommon, 441);
  assert.equal(doc.getElementById('s06-resume-info').hasAttribute('hidden'), false, 'Shared-shot eligibility note visible on S06');
  assert.match(doc.getElementById('s06-resume-info').textContent, /1 official shot/i);

  // Repeated toggles under the lid NEVER mutate mounted R.ruleset or consume today's Daily date
  ctrl.ui.toggleS06Classic();
  assert.equal(ctrl.ui.getS06State().ruleset, 'classic', 'Draft rule in ui.js switched to classic');
  assert.equal(ctrl.hooks.getState().ruleset, 'quartz', 'Mounted board ruleset remains quartz until latch (no split-brain)');
  assert.equal(ctrl.hooks.getState().cCommon, 441, 'Mounted cCommon remains consistent with mounted ruleset');
  assert.match(doc.getElementById('s06-resume-info').textContent, /Pure Classic/i);
  assert.equal(store.getItem(SAVE_STORAGE_KEY), null, 'Toggling S06 never consumes the Daily date');

  ctrl.ui.toggleS06Classic();
  assert.equal(ctrl.ui.getS06State().ruleset, 'quartz');
  ctrl.ui.toggleS06Classic();
  assert.equal(ctrl.ui.getS06State().ruleset, 'classic');

  // Open sluice -> commits Classic atomically (cCommon=204, W6-S3-03 Classic 0.88x Pebble=18, PHAROSES+ARISEN=23 -> Pebble)
  ctrl.hooks.act('openSluice', { skipVeil: true });
  const active = ctrl.hooks.getState();
  assert.equal(active.screen, 'S07_ACTIVE_PLAY');
  assert.equal(active.ruleset, 'classic');
  assert.equal(active.cCommon, 204, '2026-12-12 Classic cCommon === 204');
  assert.equal(doc.getElementById('hud-rank-delta').textContent, '+18 to Pebble', 'Classic Pebble threshold is 18 (round(204*0.10*0.88))');
  const ariaCells = doc.getElementById('aria-grid-mount').querySelectorAll('[role="gridcell"]');
  assert.equal(ariaCells.length, 16);
  assert.equal(ariaCells.some((c) => /vein|2x|3x/i.test(c.getAttribute('aria-label') || '')), false, 'Classic ARIA cells have zero vein badges');

  const ph = ctrl.hooks.act('typeWord', { word: 'PHAROSES', submit: true });
  assert.equal(ph.word, 'PHAROSES');
  assert.equal(ctrl.hooks.getState().score, 16, 'PHAROSES scores 16 in Classic');
  assert.equal(doc.getElementById('hud-rank-delta').textContent, '+2 to Pebble', '16 leaves 2 to Pebble');

  const ar = ctrl.hooks.act('typeWord', { word: 'ARISEN', submit: true });
  assert.equal(ar.word, 'ARISEN');
  const afterClaims = ctrl.hooks.getState();
  assert.equal(afterClaims.score, 23, 'PHAROSES + ARISEN totals 23 in Classic');
  assert.equal(afterClaims.rank, 'pebble', '23 earns Pebble in Classic');
  assert.deepEqual(afterClaims.claimedPaths.find((c) => c.word === 'ARISEN')?.path, [5, 8, 13, 9, 14, 11], 'Classic ARISEN uses [5,8,13,9,14,11]');

  // Pause & reload -> resumed Daily locks classic, keeps 23 pts and Pebble
  ctrl.hooks.act('pause');
  const savedFaces = [...afterClaims.faces];
  const savedOrient = [...afterClaims.cubeOrientations];
  ctrl.destroy();

  const ctrl2 = createGameController({
    document: makeMockDom(), window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  ctrl2.hooks.act('startDaily', { dateStr: DEC12, ruleset: 'quartz' });
  assert.equal(ctrl2.ui.getS06State().ruleset, 'classic', 'Resumed Daily locks Classic even if called with quartz');
  ctrl2.ui.toggleS06Classic();
  assert.equal(ctrl2.ui.getS06State().ruleset, 'classic', 'Locked resumed S06 ignores Classic toggle');
  ctrl2.hooks.act('openSluice', { skipVeil: true });
  const resumed = ctrl2.hooks.getState();
  assert.equal(resumed.ruleset, 'classic');
  assert.equal(resumed.cCommon, 204);
  assert.equal(resumed.score, 23);
  assert.equal(resumed.rank, 'pebble');
  assert.deepEqual(resumed.faces, savedFaces);
  assert.deepEqual(resumed.cubeOrientations, savedOrient);

  ctrl2.hooks.act('finishRound', { immediateAssay: true });
  const saveJson = JSON.parse(store.getItem(SAVE_STORAGE_KEY));
  assert.equal(saveJson.daily_classic[DEC12].score, 23);
  assert.equal(saveJson.daily_classic[DEC12].rank, 'pebble');
  assert.equal(saveJson.daily_official?.[DEC12], undefined);
  ctrl2.destroy();

  // 4. Reverse switch (Classic -> Quartz) on fresh 2026-12-12 + direct Classic comparison
  const storeQ = makeMemoryStorage();
  const docQ = makeMockDom();
  const ctrlQ = createGameController({
    document: docQ, window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: storeQ, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  ctrlQ.hooks.act('startDaily', { dateStr: DEC12, ruleset: 'classic' });
  assert.equal(ctrlQ.hooks.getState().cCommon, 204);
  ctrlQ.ui.toggleS06Classic(); // classic -> quartz draft
  assert.equal(ctrlQ.ui.getS06State().ruleset, 'quartz');
  assert.equal(ctrlQ.hooks.getState().ruleset, 'classic', 'Mounted remains classic until open');
  ctrlQ.hooks.act('openSluice', { skipVeil: true });
  const activeQ = ctrlQ.hooks.getState();
  assert.equal(activeQ.ruleset, 'quartz');
  assert.equal(activeQ.cCommon, 441, 'Switched Quartz cCommon === 441');
  assert.deepEqual(activeQ.veinIndices, [8, 10]);
  assert.deepEqual(activeQ.faces, savedFaces, 'Identical 2026-12-12 faces');
  assert.deepEqual(activeQ.cubeOrientations, savedOrient, 'Identical 2026-12-12 orientations');
  assert.equal(docQ.getElementById('hud-rank-delta').textContent, '+44 to Pebble');
  ctrlQ.hooks.act('typeWord', { word: 'PHAROSES', submit: true });
  assert.equal(ctrlQ.hooks.getState().score, 48, 'PHAROSES scores 48 in Quartz');
  ctrlQ.hooks.act('typeWord', { word: 'ARISEN', submit: true });
  assert.equal(ctrlQ.hooks.getState().score, 69, 'PHAROSES + ARISEN scores 69 in Quartz');
  assert.equal(ctrlQ.hooks.getState().rank, 'pebble');
  assert.deepEqual(ctrlQ.hooks.getState().claimedPaths.find((c) => c.word === 'ARISEN')?.path, [5, 8, 13, 10, 14, 11]);

  // 5. Manual SEA via [15,11,14] on fixed tray stays 1 pt even though [4,5,1] pays 2
  const f4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
  ctrlQ.hooks.act('setForcedBoard', { faces: f4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  const seaRes = ctrlQ.hooks.act('tracePath', { path: [15, 11, 14], submit: true });
  assert.equal(seaRes.word, 'SEA');
  assert.equal(ctrlQ.hooks.getState().score, 1, 'Manual SEA through [15,11,14] scores 1 pt');
  assert.deepEqual(ctrlQ.hooks.getState().claimedPaths[0].path, [15, 11, 14]);
  ctrlQ.destroy();
});

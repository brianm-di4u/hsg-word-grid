// W2-B01 (W1-S3-04): Rule-Legal Rival Guidance, Drawer/Pause Help, Classic Assay Tabs
// (No Unrelated Veins Fallback), and Rule-Consistent Next Dig Node Suite.
// Covers: qs-fair-rival-counter, qs-classic-next, qs-classic-rival-cue,
// tone-classic-identity, w6s2-classic-coaching.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createBoardFromFaces, buildSpecimenWordMap } from '../src/js/board.js';
import { createGameController } from '../src/js/main.js';
import { precommitRivalPlan, settleRivalMatch } from '../src/js/rivals.js';
import { formatRivalDrawerCard, formatSlot4Telemetry } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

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
    let nodeId = id, ownText = '';
    const node = {
      tagName: tag.toUpperCase(),
      get id() { return nodeId; },
      set id(v) { nodeId = String(v || ''); if (nodeId) nodes.set(nodeId, node); },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      children: [], parentNode: null,
      get textContent() { return node.children.length ? node.children.map((c) => c.textContent || '').join('') : ownText; },
      set textContent(v) { ownText = String(v ?? ''); node.children = []; },
      value: '', disabled: false, inert: false, isConnected: true, scrollTop: 0, clientWidth: 360, clientHeight: 360,
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); for (const c of String(v || '').split(/\s+/)) if (c) classes.add(c); },
      classList: {
        add(...cs) { for (const c of cs) if (c) classes.add(c); },
        remove(...cs) { for (const c of cs) classes.delete(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : Boolean(f); if (on) classes.add(c); else classes.delete(c); return on; },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { nodeId = String(v); nodes.set(nodeId, this); } },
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
            if (sel === 'use' && ch.tagName === 'USE') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel.includes('[data-word]') && ch.hasAttribute('data-word')) out.push(ch);
            else if (sel.includes('[data-tab]') && ch.hasAttribute('data-tab')) out.push(ch);
            else if (sel.includes('.assay-word-row') && ch.classList.contains('assay-word-row')) out.push(ch);
            else if (sel.includes('.assay-empty-state') && ch.classList.contains('assay-empty-state')) out.push(ch);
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
    'prule-trace', 'prule-score',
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
    's03-mode-tabs', 's03-rival-section', 's03-daily-section', 's03-relaxed-section', 's03-relaxed-note',
    's03-grid-section', 'opt-grid-4', 'opt-grid-5', 's03-dur-section', 's03-rival-list', 's03-rival-tag',
    's03-rival-boast', 's03-contested-rule', 'btn-s03-classic', 's03-orient-group', 's03-orient-hint',
    'btn-s03-launch', 'btn-s03-launch-label',
    'btn-reset-save', 's05-od1-badge', 'btn-high-scores', 'btn-drawer-scores', 'btn-share-score', 'share-score-value',
    'link-high-scores', 'confirm-relaxed', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-pct', 'hud-hourglass-compact', 'hud-hourglass-desktop',
  ]) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') || id.startsWith('opt-') ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (id === 'btn-assay-nearmiss') {
      const svg = makeNode('svg');
      const use = makeNode('use', 'assay-nearmiss-ico');
      use.setAttribute('href', '#ico-crystal-seal');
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

test('W1-S3-04: Rival drawer tactics, contested rule, pause rules, and Glint label stay legal for 4x4/5x5 and Quartz/Classic without altering rival plan', async () => {
  // 1. All 4 rivals in Classic 4x4 & 5x5 never urge Veins/Bridges/3x, and Boone 5x5 never urges 3-letter words
  for (const id of ['boone', 'holloway', 'vance', 'mercer']) {
    for (const gridSize of [4, 5]) {
      const cls = formatRivalDrawerCard(id, {}, { ruleset: 'classic', gridSize });
      assert.equal(/vein|bridge|2×|3×|2x|3x/i.test(cls.fieldTagLine2), false, `${id} Classic ${gridSize}x${gridSize} cue omits veins/bridges ("${cls.fieldTagLine2}")`);
      if (gridSize === 5) {
        assert.equal(/\b3[\s–-]4\s*letter|\b3-letter/i.test(cls.fieldTagLine2), false, `${id} 5x5 cue never mentions 3-letter finds ("${cls.fieldTagLine2}")`);
      }
      const qz = formatRivalDrawerCard(id, {}, { ruleset: 'quartz', gridSize });
      if (gridSize === 5) {
        assert.equal(/\b3[\s–-]4\s*letter|\b3-letter/i.test(qz.fieldTagLine2), false, `${id} Quartz 5x5 cue never mentions 3-letter finds ("${qz.fieldTagLine2}")`);
      }
    }
  }
  assert.match(formatRivalDrawerCard('vance', {}, { ruleset: 'quartz', gridSize: 4 }).fieldTagLine2, /3× Bridges/i, 'Quartz Vance keeps 3× Bridges cue');
  assert.equal(/vein/i.test(formatSlot4Telemetry({ mode: 'relaxed', ruleset: 'classic', glintsRemaining: 3 }).ariaLabel), false, 'Classic Relaxed Glint label omits Vein');

  // 2. Seeded rival plan & settlement are deterministic & unchanged
  const dict = await getDict();
  const specMap = buildSpecimenWordMap(SPECIMENS_JSON);
  const bClassic = createBoardFromFaces(TRIAL_FACES, dict, { gridSize: 4, veinIndices: [1, 10], ruleset: 'classic', seed: 42, specimens: SPECIMENS_JSON });
  const plan1 = precommitRivalPlan(bClassic, 'vance', { gridSize: 4, durationSec: 180, ruleset: 'classic', boardSeed: 42, specimenMap: specMap });
  const plan2 = precommitRivalPlan(bClassic, 'vance', { gridSize: 4, durationSec: 180, ruleset: 'classic', boardSeed: 42, specimenMap: specMap });
  assert.deepEqual(plan1.claims.map((c) => [c.word, c.points]), plan2.claims.map((c) => [c.word, c.points]));
  assert.equal(plan1.claims.every((c) => c.veinMultiplier === 1 && !c.isBridge), true, 'Classic rival claims remain 1x');
  const settled = settleRivalMatch([{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }], plan1, { board: bClassic, ruleset: 'classic', specimenMap: specMap });
  assert.equal(settled.ruleset, 'classic');
});

test('W1-S3-04: Classic Assay hides Veins tab, never fills Veins with unrelated words, updates Pause Rules, and keeps Next Dig legal & Classic', async () => {
  const dict = await getDict();
  const doc = makeMockDom();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Drawer toggles Classic + 5x5 -> tactics, contested rule & 5x5 label stay legal
  ctrl.hooks.act('openModeDrawer', { tab: 'rival' });
  doc.getElementById('btn-s03-classic').click();
  doc.getElementById('opt-grid-5').click();
  assert.equal(/vein|bridge/i.test(doc.getElementById('s03-contested-rule').textContent), false, `Classic drawer contested rule omits veins ("${doc.getElementById('s03-contested-rule').textContent}")`);
  assert.equal(/vein|bridge|3–4/i.test(doc.getElementById('s03-rival-tag').textContent), false, `Classic 5x5 Boone tag omits veins & 3-letter ("${doc.getElementById('s03-rival-tag').textContent}")`);
  assert.equal(/Big Vein/i.test(doc.getElementById('opt-grid-5').textContent), false, `Classic 5x5 button omits Big Vein ("${doc.getElementById('opt-grid-5').textContent}")`);

  // 2. Classic 5x5 Rival -> Pause rules reflect 4+ letters & Pure Classic 1x
  ctrl.hooks.act('startRival', { rivalId: 'vance', gridSize: 5, durationSec: 180, ruleset: 'classic', skipVeil: true });
  ctrl.hooks.act('pause');
  assert.match(doc.getElementById('prule-trace').textContent, /4\+/, 'Pause rules reflect 5x5 4+ letter minimum');
  assert.match(doc.getElementById('prule-score').textContent, /Pure Classic|1×/i, 'Pause rules reflect Classic 1x scoring');
  assert.equal(/double|triple|◇/i.test(doc.getElementById('prule-score').textContent), false, 'Classic pause rules omit 2x/3x veins');
  ctrl.hooks.act('resume');

  // 3. Classic Daily (empty) -> Assay hides #ftab-veins, Veins tab has 0 unrelated rows, Next Dig 5x5 stays Classic & omits Big Vein / bridges
  ctrl.hooks.act('startDaily', { dateStr: '2026-12-12', ruleset: 'classic', openSluice: true, skipVeil: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('ftab-veins').hasAttribute('hidden'), true, 'Classic Assay hides unavailable #ftab-veins');
  // Even if selectAssayTab('veins') is invoked directly, Classic MUST NEVER populate unrelated rows
  ctrl.hooks.act('selectAssayTab', 'veins');
  assert.equal(doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row').length, 0, 'Classic Veins tab renders 0 unrelated rows');
  assert.equal(doc.getElementById('assay-word-list').querySelectorAll('.assay-empty-state').length, 1, 'Classic Veins tab renders truthful empty state');
  const nextText = doc.getElementById('next-dig-text').textContent;
  assert.equal(/Big Vein|bridge|2×|3×/i.test(nextText), false, `Classic Next Dig omits Big Vein / bridges ("${nextText}")`);
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Try 5×5');
  doc.getElementById('btn-next-dig').click();
  assert.equal(ctrl.hooks.getState().ruleset, 'classic', 'Next Dig from Classic stays Classic');
  assert.equal(ctrl.hooks.getState().gridSize, 5, 'Next Dig Try 5x5 launches 5x5');

  // 4. Quartz comparison restores #ftab-veins, Big Vein, and truthful 2x/3x rows (zero unrelated fallback on empty cube filter)
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180, seed: 42 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('ftab-veins').hasAttribute('hidden'), false, 'Quartz Assay shows #ftab-veins');
  ctrl.hooks.act('selectAssayTab', 'veins');
  const veinRows = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row');
  assert.ok(veinRows.length > 0 && veinRows.every((r) => /2×|3×/.test(r.textContent)), 'Quartz Veins tab contains only true 2x/3x words');

  ctrl.destroy();
});

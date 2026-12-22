// W2-B08 (W1-S5-05 + merged W1-S1-01, W1-S2-11, W1-S4-08, W2-S1-13, W2-S2-10, W2-S4-15,
// W5-S1-10, W6-S1-01, W6-S3-13, W6-S4-09, W6-S5-16, W6-S6-20):
// 1) resolveDefinitionInMap('QUARTZ', map) leads directly with the crystalline mineral sense
//    while preserving the alternate glass sense in Lookup.
// 2) orderContextualSenses prioritizes the mineral sense for QUARTZ/QUARTZES and the stone-extraction
//    sense for QUARRY/QUARRIES while retaining all alternate senses.
// 3) renderAssayDefinition surfaces earned local Specimen card titles cleanly separated from the
//    general dictionary reading for ambiguous earned triggers (VEIN, SPRING, QUARRY, QUARTZ, PINE)
//    in both DOM and text-fallback modes, while keeping unearned/locked Specimen notes hidden.
// 4) Preserves all 28 approved Specimen cards, review flags, 172 triggers, and immutable Assay ledgers.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import {
  evaluateWordCheck,
  loadDefsFromB64,
  orderContextualSenses,
  resolveDefinitionInMap,
} from '../src/js/defs.js';
import { buildSpecimenWordMap } from '../src/js/board.js';
import { createGameController } from '../src/js/main.js';
import { SCREENS } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DEFS_JS = fs.readFileSync(path.join(ROOT, 'assets/defs-data.js'), 'utf8');

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
// Legal 4x4 board containing VEIN [0,1,2,3], SPRING [4,5,6,7,11,10], QUARRY [8,9,13,14,15,12] -> let's use simple row paths!
// Row 0: V E I N (0,1,2,3 -> VEIN)
// Row 1: S P R I (4,5,6,7) + N G at 11,10 -> SPRING = [4,5,6,7,11,10]
// Row 2-3: Qu A R R Y -> Qu(8), A(9), R(13), R(14), Y(15) -> QUARRY = [8,9,13,14,15] (Qu expands to QU -> QUARRY!)
const MULTI_TRIG_FACES = [
  'V', 'E', 'I', 'N',
  'S', 'P', 'R', 'I',
  'Qu', 'A', 'G', 'N',
  'T', 'R', 'R', 'Y',
];

let CACHED = null;
async function getAssets() {
  if (!CACHED) {
    const dict = await loadDict(DICT_B64, { forceNodeZlib: true });
    const ctx = { window: {} };
    vm.runInNewContext(DEFS_JS, ctx);
    const defsB64 = ctx.window.__HSG_DEFS_B64;
    const { map } = await loadDefsFromB64(defsB64, { forceNodeZlib: true });
    CACHED = { dict, defsB64, defsMap: map, specMap: buildSpecimenWordMap(SPECIMENS_JSON) };
  }
  return CACHED;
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

function makeMockDom({ textOnly = false } = {}) {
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
      value: '', disabled: false, inert: false,
      isConnected: true, scrollTop: 0, clientWidth: 360, clientHeight: 360,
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
      contains(other) { let p = other; while (p) { if (p === node) return true; p = p.parentNode; } return false; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            let ok = false;
            if (sel === 'li') ok = ch.tagName === 'LI';
            else if (sel === '[role="tab"]') ok = ch.getAttribute?.('role') === 'tab';
            else if (sel === '.assay-def-card__spec') ok = Boolean(ch.classList?.contains?.('assay-def-card__spec'));
            else if (sel.startsWith('#')) ok = ch.id === sel.slice(1);
            if (ok) out.push(ch);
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

  const ids = [
    'app', 'view-title', 'view-workbench', 'tray-wrap', 'tray-stage', 'sluice-canvas',
    'title-od1-banner', 'title-od1-msg', 'title-od1-chip', 'btn-od1-dismiss',
    'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-label', 'daily-cta-cue',
    'btn-continue-game', 'continue-cta-meta', 'btn-more-modes', 'btn-specimen-peek', 'specimen-peek-text',
    'btn-nav-specimens', 'btn-nav-settings', 'btn-nav-howto', 'btn-nav-about', 'btn-nav-wordcheck',
    'hud-clock', 'hud-clock-sand', 'hud-rail-clock', 'hud-rail-clock-sand',
    'hud-score', 'hud-rank-delta', 'hud-words-badge', 'hud-specimen-pip', 'hud-slot4-classic',
    'btn-rival-pip', 'rival-pip-img', 'rival-pip-mono', 'rival-pip-count', 'btn-glint', 'glint-count',
    'btn-hud-pause', 'btn-hud-mute', 'btn-hud-finish-relaxed', 'btn-hud-finish-label',
    'btn-rotate-ccw', 'btn-rotate-cw', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'desktop-ledger-list',
    'veil-prestart', 'prestart-title', 'prestart-subtitle', 'prestart-strip',
    'btn-prestart-tumble', 'prestart-classic-wrap', 'btn-prestart-classic', 'btn-prestart-back',
    'veil-paused', 'pause-status-msg', 'pause-save-status', 'pause-rail-actions', 'btn-pause-resume-rail',
    'btn-pause-save-exit', 'btn-pause-restart', 'btn-pause-finish-early', 'btn-pause-options', 'btn-pause-quit',
    'pause-confirm-box', 'pause-confirm-msg', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'veil-expiry', 'expiry-msg', 'assay-panel', 'assay-heading', 'assay-s11-bar', 'assay-s11-title',
    'btn-assay-view-toggle', 'assay-summary', 'assay-rank-label', 'assay-rank-bar', 'assay-score-total',
    'assay-rival-box', 'assay-rival-name', 'assay-rival-portrait', 'assay-rival-outcome',
    'assay-rival-net', 'assay-rival-gross', 'assay-rival-list', 'btn-beat1-skip',
    'assay-specimen-box', 'assay-nearmiss-box', 'assay-nearmiss-text', 'btn-assay-nearmiss',
    'btn-assay-open-case', 'assay-forensics', 'assay-filter-chip', 'assay-filter-label', 'btn-assay-clear-filter',
    'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-word-list', 'assay-hint-line',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body',
    'btn-assay-wordcheck', 'btn-assay-wordcheck-mini', 'assay-next-dig', 'next-dig-text', 'btn-next-dig',
    'assay-replay-bar', 'btn-assay-replay', 'btn-assay-title',
    'sheet-modes', 'btn-s03-close', 's03-rival-list', 's03-rival-bio', 'btn-s03-start',
    'sheet-specimens', 'btn-s04-back', 'btn-s04-back-label', 's04-telemetry', 's04-tray-tabs',
    's04-record-toggle', 's04-record-panel', 'specimen-case-body',
    'sheet-settings', 'btn-s05-close', 'sheet-about', 'btn-s12-close',
    'sheet-wordcheck', 'btn-s13-close', 'wc-form', 'wc-input', 'wc-result-word', 'wc-result-badge',
    'wc-result-spec', 'wc-result-detail', 'wc-result-inflect', 'wc-result-senses',
    'aria-live-polite', 'aria-live-assertive', 'back-guard-note',
  ];
  for (const id of ids) makeNode('div', id);
  const tabs = nodes.get('s04-tray-tabs');
  for (const tid of ['geology', 'springs', 'forest', 'history']) {
    const b = makeNode('button', `tray-tab-${tid}`);
    b.setAttribute('role', 'tab'); b.setAttribute('data-tray', tid); b.setAttribute('aria-selected', tid === 'geology' ? 'true' : 'false');
    tabs.appendChild(b);
  }
  const rootEl = makeNode('html', '');
  const doc = {
    documentElement: rootEl, body: makeNode('body', ''), head: makeNode('head', ''),
    hidden: false, visibilityState: 'visible',
    get activeElement() { return activeEl || doc.body; },
    getElementById: (id) => nodes.get(id) || null,
    querySelector: (sel) => (sel.startsWith('#') ? nodes.get(sel.slice(1)) || null : null),
    querySelectorAll: () => [],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };
  if (!textOnly) {
    doc.createElement = (tag) => makeNode(tag);
    doc.createElementNS = (_ns, tag) => makeNode(tag);
    doc.createTextNode = (t) => ({ textContent: String(t ?? ''), parentNode: null, children: [] });
  }
  return doc;
}

function makeMockWindow(defsB64) {
  return {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { protocol: 'http:', search: '' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    __HSG_DEFS_B64: defsB64,
  };
}

test('W1-S5-05 (W1-S1-01): resolveDefinitionInMap leads QUARTZ with crystalline mineral sense & orderContextualSenses handles QUARTZ/QUARRY while keeping all alternate senses', async () => {
  const { dict, defsMap, specMap } = await getAssets();

  // Direct resolveDefinitionInMap('QUARTZ', map) MUST put crystalline mineral sense first, glass second
  const qDirect = resolveDefinitionInMap('QUARTZ', defsMap);
  assert.ok(qDirect && qDirect.senses.length >= 2, 'QUARTZ resolves with >=2 offline senses');
  assert.match(qDirect.senses[0].gloss, /mineral|silicon dioxide/i, `resolveDefinitionInMap('QUARTZ') leads with mineral sense (got "${qDirect.senses[0].gloss}")`);
  assert.ok(qDirect.senses.some((s) => /colorless glass/i.test(s.gloss)), 'resolveDefinitionInMap(\'QUARTZ\') retains glass sense');

  // Inflected QUARTZES resolves to lemma QUARTZ and leads with mineral sense
  const qPlural = resolveDefinitionInMap('QUARTZES', defsMap);
  assert.ok(qPlural && qPlural.lemma === 'QUARTZ' && qPlural.senses.length >= 2);
  assert.match(qPlural.senses[0].gloss, /mineral|silicon dioxide/i, `QUARTZES leads with mineral sense (got "${qPlural.senses[0].gloss}")`);

  // Specimen trigger QUARRY prefers stone-extraction sense over prey/victim sense while retaining both in Lookup
  const quarryRaw = resolveDefinitionInMap('QUARRY', defsMap);
  assert.ok(quarryRaw && quarryRaw.senses.length >= 2, 'QUARRY has >=2 offline senses');
  const quarryOrdered = orderContextualSenses('QUARRY', quarryRaw.senses, { isSpecimen: true, lemma: quarryRaw.lemma });
  assert.match(quarryOrdered[0].gloss, /stone|quarry|extract/i, `QUARRY contextual ordering leads with stone-extraction sense (got "${quarryOrdered[0].gloss}")`);
  assert.equal(quarryOrdered.length, quarryRaw.senses.length, 'QUARRY preserves all alternate senses');

  const quarryWc = evaluateWordCheck('QUARRY', { dict, defsMap, specimenMap: specMap });
  assert.equal(quarryWc.isSpecimen, true);
  assert.ok(quarryWc.senses.length >= 2);
  assert.match(quarryWc.senses[0].gloss, /stone|quarry|extract/i, `Lookup QUARRY leads with stone-extraction sense (got "${quarryWc.senses[0].gloss}")`);
  assert.ok(quarryWc.senses.some((s) => /attack|victim|prey/i.test(s.gloss)), 'Lookup QUARRY retains alternate sense');
});

test('W1-S5-05 (bench-mineral-sense, W6-S1-01): Earned QUARTZ/VEIN/SPRING/QUARRY surface unambiguous local Field Note context; unearned triggers hide locked titles', async () => {
  const { dict, defsB64 } = await getAssets();
  const doc = makeMockDom();
  const win = makeMockWindow(defsB64);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  try {
    // 1. Earn VEIN and QUARRY, leave SPRING UNEARNED on the same legal 4x4 tray
    ctrl.hooks.act('setForcedBoard', {
      faces: MULTI_TRIG_FACES, veinIndices: [0, 15], mode: 'solo', ruleset: 'quartz', durationSec: 180,
    });
    ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3], submit: true });
    ctrl.hooks.act('tracePath', { path: [8, 9, 13, 14, 15], submit: true });
    assert.ok(ctrl.hooks.getState().foundWords.includes('VEIN'), 'VEIN accepted on legal tray');
    assert.ok(ctrl.hooks.getState().foundWords.includes('QUARRY'), 'QUARRY accepted on legal tray');
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    clk.advance(500);
    for (let i = 0; i < 60 && !ctrl.hooks.getState().defsReady; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(ctrl.hooks.getState().defsReady, true);

    ctrl.hooks.act('toggleAssayView', SCREENS.S11_ASSAY_BEAT3_FORENSICS);
    ctrl.hooks.act('selectAssayTab', 'all');

    // Earned VEIN: local Specimen context ('Ouachita Crystal Veins') is explicitly separated from blood-vessel dictionary gloss
    ctrl.hooks.act('selectAssayWord', 'VEIN');
    const veinBody = doc.getElementById('assay-def-body').textContent;
    const veinChip = doc.getElementById('assay-def-body').querySelector('.assay-def-card__spec');
    assert.ok(veinChip, 'Earned VEIN renders dedicated .assay-def-card__spec local context element');
    assert.match(veinChip.textContent, /Ouachita Crystal Veins/i, `Earned VEIN names local card title (got "${veinChip.textContent}")`);
    assert.match(veinBody, /blood vessel/i, 'Earned VEIN preserves dictionary gloss separately');

    // Earned QUARRY: local Specimen context ('Prospector’s Sluice & Quarry' / "Prospector's Sluice & Quarry") + stone-extraction gloss first
    ctrl.hooks.act('selectAssayWord', 'QUARRY');
    const quarryBody = doc.getElementById('assay-def-body').textContent;
    const quarryChip = doc.getElementById('assay-def-body').querySelector('.assay-def-card__spec');
    assert.ok(quarryChip, 'Earned QUARRY renders dedicated .assay-def-card__spec local context element');
    assert.match(quarryChip.textContent, /Sluice & Quarry/i, `Earned QUARRY names local card title (got "${quarryChip.textContent}")`);
    assert.match(quarryBody, /extract.*stones|quarry/i, `Earned QUARRY leads with stone-extraction gloss (got "${quarryBody}")`);
    assert.equal(/victim of ridicule/i.test(quarryBody), false, 'Earned QUARRY inline gloss does not lead with unrelated victim sense');

    // UNEARNED SPRING on the same tray MUST NOT leak locked Specimen card title 'Forty-Seven Thermal Springs'
    ctrl.hooks.act('selectAssayWord', 'SPRING');
    const springChip = doc.getElementById('assay-def-body').querySelector('.assay-def-card__spec');
    const springBody = doc.getElementById('assay-def-body').textContent;
    assert.equal(springChip, null, 'Unearned SPRING must NOT expose locked card title');
    assert.equal(/Forty-Seven Thermal Springs/i.test(springBody), false, 'Unearned SPRING hides locked card title');

    // 2. Now earn SPRING on a fresh round -> shows 'Forty-Seven Thermal Springs' local context cleanly!
    ctrl.hooks.act('setForcedBoard', {
      faces: MULTI_TRIG_FACES, veinIndices: [0, 15], mode: 'solo', ruleset: 'quartz', durationSec: 180,
    });
    ctrl.hooks.act('tracePath', { path: [4, 5, 6, 7, 11, 10], submit: true });
    assert.ok(ctrl.hooks.getState().foundWords.includes('SPRING'), 'SPRING accepted on legal tray');
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    clk.advance(500);
    ctrl.hooks.act('toggleAssayView', SCREENS.S11_ASSAY_BEAT3_FORENSICS);
    ctrl.hooks.act('selectAssayTab', 'all');
    ctrl.hooks.act('selectAssayWord', 'SPRING');
    const earnedSpringChip = doc.getElementById('assay-def-body').querySelector('.assay-def-card__spec');
    assert.ok(earnedSpringChip, 'Earned SPRING renders dedicated .assay-def-card__spec local context element');
    assert.match(earnedSpringChip.textContent, /Forty-Seven Thermal Springs/i, `Earned SPRING names local card title (got "${earnedSpringChip.textContent}")`);

    // 3. Earned QUARTZ on 34-pt trial fixture: shows Clear Mount Ida Quartz + mineral gloss + Lookup retains both
    ctrl.hooks.act('setForcedBoard', {
      faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180,
    });
    ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
    ctrl.hooks.act('tracePath', { path: [10, 5, 1, 2], submit: true });
    assert.equal(ctrl.hooks.getState().score, 34);
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    clk.advance(500);
    ctrl.hooks.act('toggleAssayView', SCREENS.S11_ASSAY_BEAT3_FORENSICS);
    ctrl.hooks.act('selectAssayTab', 'all');
    ctrl.hooks.act('selectAssayWord', 'QUARTZ');
    const qChip = doc.getElementById('assay-def-body').querySelector('.assay-def-card__spec');
    const qBody = doc.getElementById('assay-def-body').textContent;
    assert.ok(qChip && /Clear Mount Ida Quartz/i.test(qChip.textContent));
    assert.match(qBody, /mineral|silicon dioxide/i);
    assert.equal(/colorless glass/i.test(qBody), false);
    assert.equal(ctrl.hooks.getState().score, 34, 'Inspecting Assay definitions never mutates score');
  } finally {
    ctrl.destroy();
  }
});

test('W1-S5-05 (W1-S4-08, W2-S2-10): Text-only fallback in renderAssayDefinition also leads QUARTZ with mineral sense & separates earned card title', async () => {
  const { dict, defsB64 } = await getAssets();
  const doc = makeMockDom({ textOnly: true });
  const win = makeMockWindow(defsB64);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  try {
    ctrl.hooks.act('setForcedBoard', {
      faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180,
    });
    ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    clk.advance(500);
    for (let i = 0; i < 60 && !ctrl.hooks.getState().defsReady; i++) await new Promise((r) => setTimeout(r, 10));
    ctrl.hooks.act('toggleAssayView', SCREENS.S11_ASSAY_BEAT3_FORENSICS);
    ctrl.hooks.act('selectAssayWord', 'QUARTZ');
    const txt = doc.getElementById('assay-def-body').textContent;
    assert.match(txt, /Clear Mount Ida Quartz/i, `Text fallback includes earned card title (got "${txt}")`);
    assert.match(txt, /mineral|silicon dioxide/i, `Text fallback leads with mineral sense (got "${txt}")`);
    assert.equal(/colorless glass/i.test(txt), false, 'Text fallback does not show glass sense');
  } finally {
    ctrl.destroy();
  }
});

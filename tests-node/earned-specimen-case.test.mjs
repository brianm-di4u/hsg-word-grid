// W2-B05 (W2-S5-01 + merged W3-S3-03, W5-S2-08, W6-S2-11, W6-S1-03):
// Earned Specimen notes carry exact trigger word + cardId/trayId into Specimen Case,
// expand & focus the matching card toggle, restore full Assay state on Back/Escape,
// lead QUARTZ inline definition with the mineral sense while preserving all senses in Lookup,
// keep contested finds earned, and never manufacture durable seals when storage is denied.
// Covers: qs-sight-word-to-card, env_claim_to_record, qs-style-earned-note,
// w6s2-earned-detour, bench-named-case.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { loadDefsFromB64 } from '../src/js/defs.js';
import { createGameController } from '../src/js/main.js';
import { SCREENS } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
const DEFS_JS = fs.readFileSync(path.join(ROOT, 'assets/defs-data.js'), 'utf8');

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

let CACHED_DICT = null;
let CACHED_DEFS_B64 = null;
async function getDictAndDefsB64() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64);
  if (!CACHED_DEFS_B64) {
    const ctx = { window: {} };
    vm.runInNewContext(DEFS_JS, ctx);
    CACHED_DEFS_B64 = ctx.window.__HSG_DEFS_B64;
  }
  return { dict: CACHED_DICT, defsB64: CACHED_DEFS_B64 };
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    _map: map,
  };
}

function makeBlockedStorage() {
  let writes = 0;
  return {
    getItem() { const e = new Error('Blocked'); e.name = 'SecurityError'; throw e; },
    setItem() { writes++; const e = new Error('Blocked'); e.name = 'SecurityError'; throw e; },
    removeItem() { writes++; const e = new Error('Blocked'); e.name = 'SecurityError'; throw e; },
    get writes() { return writes; },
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
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel === 'use' && ch.tagName === 'USE') out.push(ch);
            else if (sel === 'li' && ch.tagName === 'LI') out.push(ch);
            else if (sel.includes('[role="gridcell"]') && ch.getAttribute('role') === 'gridcell') out.push(ch);
            else if (sel.includes('[role="tab"]') && ch.getAttribute('role') === 'tab') out.push(ch);
            else if (sel.includes('[data-tray]') && ch.hasAttribute('data-tray')) out.push(ch);
            else if (sel.includes('[data-word]') && ch.hasAttribute('data-word')) out.push(ch);
            else if (sel.includes('[data-tab]') && ch.hasAttribute('data-tab')) out.push(ch);
            else if (sel.includes('[data-card-id]') && ch.hasAttribute('data-card-id')) out.push(ch);
            else if (sel.includes('.assay-word-row') && ch.classList.contains('assay-word-row')) out.push(ch);
            else if (sel.includes('.specimen-unlock-card') && ch.classList.contains('specimen-unlock-card')) out.push(ch);
            else if (sel.includes('.specimen-card__toggle') && ch.classList.contains('specimen-card__toggle')) out.push(ch);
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
    'assay-s11-bar', 'assay-s11-label', 'assay-s11-score', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill',
    'assay-summary', 'assay-forensics', 'assay-replay-bar', 'assay-heading', 'assay-total-score', 'assay-rank-crest',
    'assay-mode-badge', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'beat1b-list', 'tally-player-gross', 'tally-rival-gross',
    'tally-player-net', 'tally-rival-net', 'tally-contested-count', 'rival-outcome-seal', 'btn-beat1-skip',
    'assay-specimen-box', 'btn-assay-open-case', 'btn-s10-inspect', 'btn-s10-inspect-label',
    'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily', 'btn-heartbreaker', 'heartbreaker-text',
    'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all', 'assay-hint-line', 'assay-word-list',
    'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-od1-footer',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-continue-game', 'continue-cta-meta',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'title-specimen-peek', 'title-specimen-peek-text',
    'nk06-classic-plate', 'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    's04-telemetry', 's04-tray-tabs', 'specimen-case-body', 'btn-s04-back', 'btn-s04-back-label', 'btn-field-record-toggle', 'field-record-panel',
    'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-s13-close', 'wc-input', 'wc-result-word', 'wc-result-badge', 'wc-result-spec', 'wc-result-detail', 'wc-result-inflect', 'wc-result-senses',
    'btn-reset-save', 's05-od1-badge', 'btn-high-scores', 'btn-drawer-scores', 'btn-share-score', 'share-score-value',
    'link-high-scores', 'confirm-relaxed', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-hourglass-card', 'hud-hourglass-time', 'hud-hourglass-pct', 'hud-hourglass-compact', 'hud-hourglass-desktop',
  ]) {
    const tag = id.startsWith('btn-') || id.startsWith('ftab-') ? 'button' : id === 'wc-result-senses' ? 'ul' : id === 'wc-input' ? 'input' : 'div';
    makeNode(tag, id);
  }
  const tabs = nodes.get('assay-tabs');
  for (const [id, tab] of [['ftab-finds', 'finds'], ['ftab-near', 'near'], ['ftab-veins', 'veins'], ['ftab-all', 'all']]) {
    const b = nodes.get(id); b.setAttribute('role', 'tab'); b.setAttribute('data-tab', tab); tabs.appendChild(b);
  }
  const trayTabs = nodes.get('s04-tray-tabs');
  for (const tid of ['geology', 'springs', 'forest', 'history']) {
    const b = makeNode('button', `tray-tab-${tid}`);
    b.setAttribute('role', 'tab'); b.setAttribute('data-tray', tid);
    trayTabs.appendChild(b);
  }
  return {
    documentElement: makeNode('html'),
    body: makeNode('body'),
    head: makeNode('head'),
    hidden: false,
    get activeElement() { return activeEl; },
    getElementById: (id) => nodes.get(id) || null,
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    createTextNode: (t) => ({ textContent: String(t) }),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev); },
  };
}

function makeMockWindow(defsB64, w = 1280, h = 800) {
  return {
    innerWidth: w, innerHeight: h, devicePixelRatio: 1,
    __HSG_DEFS_B64: defsB64,
    location: { protocol: 'http:', origin: 'http://localhost', search: '?gl=0' },
    navigator: { userAgent: 'Mozilla/5.0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
  };
}

test('W2-S5-01: Earned notes name PINE & QUARTZ, open Forest AR-OF-01 & Geology AR-GQ-01 focused/expanded, restore exact Assay state on Back/Escape, and lead QUARTZ with mineral sense while Lookup keeps both', async () => {
  const { dict, defsB64 } = await getDictAndDefsB64();
  const doc = makeMockDom();
  const win = makeMockWindow(defsB64);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const storageBackend = makeMemoryStorage();
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  const activeTray = () => doc.getElementById('s04-tray-tabs').querySelectorAll('[role="tab"]').find((b) => b.getAttribute('aria-selected') === 'true')?.getAttribute('data-tray');

  // Pre-browse an unrelated Specimen Case tray (history) so we prove earned notes override remembered tray
  ctrl.hooks.act('openSpecimenCase', { trayId: 'history' });
  assert.equal(activeTray(), 'history');
  doc.getElementById('btn-s04-back').click();

  // Play 34-pt fixture: QUARTZ (AR-GQ-01 geology), PINE (AR-OF-01 forest), NEAR
  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  ctrl.hooks.act('tracePath', { path: [10, 5, 1, 2], submit: true });
  assert.equal(ctrl.hooks.getState().score, 34);
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  clk.advance(500);
  for (let i = 0; i < 60 && !ctrl.hooks.getState().defsReady; i++) await new Promise((r) => setTimeout(r, 15));
  assert.equal(ctrl.hooks.getState().defsReady, true, 'Offline definitions loaded');

  // Earned cards in #assay-specimen-box MUST name both trigger word & approved title and expose named buttons
  const pineBtn = doc.getElementById('btn-spec-note-AR-OF-01');
  const quartzBtn = doc.getElementById('btn-spec-note-AR-GQ-01');
  assert.ok(pineBtn, 'PINE earned note exposes named button #btn-spec-note-AR-OF-01');
  assert.ok(quartzBtn, 'QUARTZ earned note exposes named button #btn-spec-note-AR-GQ-01');
  const specBoxText = doc.getElementById('assay-specimen-box').textContent;
  assert.match(specBoxText, /PINE.*East-West Ouachita Ridges/i, `PINE card names trigger + approved title ("${specBoxText}")`);
  assert.match(specBoxText, /QUARTZ.*Clear Mount Ida Quartz/i, `QUARTZ card names trigger + approved title ("${specBoxText}")`);

  // Save summary scroll & open PINE note -> Forest tray + AR-OF-01 expanded & focused
  doc.getElementById('assay-summary').scrollTop = 92;
  pineBtn.click();
  assert.equal(ctrl.hooks.getState().screen, SCREENS.S04_SPECIMEN_CASE);
  assert.equal(activeTray(), 'forest', 'PINE opens Forest tray, overriding History');
  const pineToggle = doc.getElementById('spec-toggle-AR-OF-01');
  assert.ok(pineToggle, 'Forest card toggle #spec-toggle-AR-OF-01 rendered');
  assert.equal(pineToggle.getAttribute('aria-expanded'), 'true', 'AR-OF-01 is expanded');
  assert.equal(doc.getElementById('spec-detail-AR-OF-01').hasAttribute('hidden'), false, 'AR-OF-01 detail visible');
  assert.equal(doc.activeElement, pineToggle, 'AR-OF-01 toggle is focused');
  assert.match(pineToggle.textContent, /PINE/, 'AR-OF-01 shows earned root PINE');

  // Back restores exact opener, scroll, and score without replay or double credit
  doc.getElementById('btn-s04-back').click();
  assert.equal(ctrl.hooks.getState().screen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(doc.activeElement, pineBtn, 'Back restores focus to PINE opener button');
  assert.equal(doc.getElementById('assay-summary').scrollTop, 92, 'Summary scroll restored');
  assert.equal(ctrl.hooks.getState().score, 34);
  assert.equal(ctrl.hooks.getState().specimenCount, 2);

  // Open QUARTZ note -> Geology tray + AR-GQ-01 expanded & focused; Escape returns cleanly
  quartzBtn.click();
  assert.equal(activeTray(), 'geology', 'QUARTZ opens Geology tray');
  const quartzToggle = doc.getElementById('spec-toggle-AR-GQ-01');
  assert.ok(quartzToggle && quartzToggle.getAttribute('aria-expanded') === 'true');
  assert.equal(doc.activeElement, quartzToggle, 'AR-GQ-01 toggle is focused');
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(ctrl.hooks.getState().screen, SCREENS.S10_ASSAY_BEAT1_2_SUMMARY);
  assert.equal(doc.activeElement, quartzBtn, 'Escape restores focus to QUARTZ opener button');

  // Inspect QUARTZ in Assay All: inline definition MUST lead with mineral sense; Lookup MUST keep both senses
  ctrl.hooks.act('toggleAssayView', SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  ctrl.hooks.act('selectAssayTab', 'all');
  doc.getElementById('btn-assay-show-all')?.click?.();
  ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  const defBody = doc.getElementById('assay-def-body').textContent;
  assert.match(defBody, /mineral|silicon dioxide/i, `Inline QUARTZ definition leads with mineral sense (got "${defBody}")`);
  assert.equal(/colorless glass/i.test(defBody), false, `Inline QUARTZ does not lead with glass sense (got "${defBody}")`);

  // Open Word Check Lookup for QUARTZ -> keeps BOTH senses (mineral + glass) and restores exact Assay context on close
  doc.getElementById('assay-word-list').scrollTop = 180;
  doc.getElementById('btn-assay-wordcheck').click();
  assert.equal(ctrl.hooks.getState().screen, SCREENS.S13_WORD_CHECK);
  const senses = doc.getElementById('wc-result-senses').querySelectorAll('li').map((li) => li.textContent);
  assert.ok(senses.length >= 2, `Lookup keeps both QUARTZ senses (got ${senses.length})`);
  assert.match(senses[0], /mineral|silicon dioxide/i, `Lookup leads with mineral sense (got "${senses[0]}")`);
  assert.ok(senses.some((s) => /colorless glass/i.test(s)), 'Lookup retains glass sense too');
  doc.getElementById('btn-s13-close').click();
  assert.equal(ctrl.hooks.getState().screen, SCREENS.S11_ASSAY_BEAT3_FORENSICS);
  assert.equal(ctrl.hooks.getState().assayTab, 'all');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'QUARTZ');
  assert.equal(doc.getElementById('assay-word-list').scrollTop, 180, 'Assay scroll restored after Lookup');
  assert.equal(doc.activeElement?.id, 'btn-assay-wordcheck', 'Opener focus restored after Lookup');

  ctrl.destroy();
});

test('W2-S5-01: Blocked storage marks session notes temporary (0 Field-Assayed, zero writes) while still allowing Case inspection', async () => {
  const { dict, defsB64 } = await getDictAndDefsB64();
  const doc = makeMockDom();
  const win = makeMockWindow(defsB64);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: 1797076800000 });
  const blocked = makeBlockedStorage();
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: blocked, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  ctrl.hooks.act('setForcedBoard', { faces: TRIAL_FACES, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  clk.advance(500);

  const specText = doc.getElementById('assay-specimen-box').textContent;
  assert.match(specText, /unsaved|session note/i, `Denied persistence is explicit on Assay earned card ("${specText}")`);

  const pineBtn = doc.getElementById('btn-spec-note-AR-OF-01');
  assert.ok(pineBtn);
  pineBtn.click();
  const activeTray = doc.getElementById('s04-tray-tabs').querySelectorAll('[role="tab"]').find((b) => b.getAttribute('aria-selected') === 'true')?.getAttribute('data-tray');
  assert.equal(activeTray, 'forest');
  assert.match(doc.getElementById('s04-telemetry').textContent, /0 Field-Assayed/, `Unsaved session manufactures 0 permanent Field-Assayed seals ("${doc.getElementById('s04-telemetry').textContent}")`);
  assert.equal(ctrl.hooks.getState().specimensFieldAssayed, 0, 'State reports 0 permanent Field-Assayed seals');
  const cardEl = doc.getElementById('spec-toggle-AR-OF-01');
  assert.ok(cardEl && cardEl.getAttribute('aria-expanded') === 'true');
  assert.match(cardEl.textContent, /Session Only/i, `Unsaved card seal states Session Only ("${cardEl.textContent}")`);
  assert.equal(/Field-Assayed/i.test(cardEl.textContent), false, 'Unsaved card never claims Field-Assayed seal');
  assert.equal(blocked.writes, 0, 'Zero writes attempted against blocked storage');

  ctrl.destroy();
});

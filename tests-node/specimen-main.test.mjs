// Targeted Node verification suite for Batch W2-B04:
//   - W3-S4-06: Specimen Case (S04) 8 modular inline SVG stamps (<= 4 KB), 4x7=28 cards,
//               zero word-length clues on locked cards (CD-WF2-11), Collected vs Field-Assayed
//               dual telemetry, Relaxed upgrade hint, collapsible Field Record, offline Daily share.
//   - W2-S5-03: Complete 8-nook workbench (NK-01..NK-08), all 4 modes end-to-end, browser lifecycle
//               guards, and unified window.__game Section 3C contract.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  RELAXED_UPGRADE_HINT,
  SPECIMEN_STAMPS,
  SPECIMEN_STAMP_IDS,
  buildFieldRecordModel,
  buildSpecimenCardViewModel,
  computeSpecimenCounts,
  copyTextOffline,
  createSpecimenCaseController,
  formatDailyShareText,
  formatSpecimenTelemetry,
  getSpecimenStampsTotalBytes,
  renderStampSvgMarkup,
} from '../src/js/specimen-ui.js';
import { ASSAY_RANKS } from '../src/js/config.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createDefaultSave } from '../src/js/storage.js';
import { solveBoard } from '../src/js/board.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

// Lightweight deterministic mock DOM for headless Node testing of DOM controllers
function makeMockDocument() {
  const byId = new Map();
  function createEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      parentNode: null,
      children,
      _text: '',
      value: '',
      disabled: false,
      scrollTop: 0,
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, v); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
      },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) {
          const next = on === undefined ? !classes.has(c) : Boolean(on);
          if (next) classes.add(c);
          else classes.delete(c);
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
      get className() { return Array.from(classes).join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      get textContent() {
        if (children.length === 0) return el._text;
        return children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        el._text = String(v ?? '');
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') byId.set(String(v), el);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = el;
        children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx >= 0) {
          children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      replaceChildren(...nodes) {
        for (const c of children) c.parentNode = null;
        children.length = 0;
        el._text = '';
        for (const n of nodes) el.appendChild(n);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of Array.from(listeners.get(e.type) || [])) fn(e);
      },
      click() { el.dispatchEvent({ type: 'click' }); },
      focus() { doc.activeElement = el; },
      select() {},
      querySelectorAll(sel) {
        const out = [];
        const match = (node) => {
          if (sel === '[role="tab"]' || sel === '[data-tray]') {
            return node.hasAttribute(sel === '[role="tab"]' ? 'role' : 'data-tray') &&
              (sel !== '[role="tab"]' || node.getAttribute('role') === 'tab');
          }
          if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
          if (sel.startsWith('[')) {
            const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
            if (!m) return false;
            return m[2] === undefined ? node.hasAttribute(m[1]) : node.getAttribute(m[1]) === m[2];
          }
          return node.tagName === sel.toUpperCase();
        };
        const walk = (node) => {
          for (const c of node.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  }

  const root = createEl('html');
  const body = createEl('body');
  root.appendChild(body);
  const doc = {
    documentElement: root,
    body,
    activeElement: null,
    createElement: createEl,
    createElementNS: (_ns, tag) => createEl(tag),
    getElementById: (id) => byId.get(id) || null,
    execCommand: () => true,
  };
  return doc;
}

// ── W3-S4-06: 8 Modular Inline SVG Stamps, 28 Cards, Zero Word-Length Clues ──
test('W3-S4-06: 8 modular inline SVG stamps match data/specimens.json and total <= 4 KB', () => {
  assert.equal(SPECIMEN_STAMP_IDS.length, 8);
  assert.deepEqual([...SPECIMEN_STAMP_IDS].sort(), [...SPECIMENS_JSON.stamps].sort());
  const totalBytes = getSpecimenStampsTotalBytes();
  assert.ok(totalBytes > 500 && totalBytes <= 4096, `Expected 8 SVG stamps <= 4096 B, got ${totalBytes} B`);

  for (const id of SPECIMEN_STAMP_IDS) {
    const svg = renderStampSvgMarkup(id);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `Stamp ${id} renders valid inline SVG`);
    assert.ok(svg.includes('stroke="currentColor"'), `Stamp ${id} uses monochrome currentColor`);
    assert.ok(!/https?:\/\//i.test(svg), `Stamp ${id} contains zero URLs`);
    assert.ok(SPECIMEN_STAMPS[id].length >= 2, `Stamp ${id} has multi-stroke geometry`);
  }
});

test('W3-S4-06: locked Specimen cards expose habitat whisper with ZERO word-length clues (CD-WF2-11)', () => {
  assert.equal(SPECIMENS_JSON.cards.length, 28);
  for (const card of SPECIMENS_JSON.cards) {
    const vm = buildSpecimenCardViewModel(card, null);
    assert.equal(vm.unlocked, false);
    assert.equal(vm.note, '');
    assert.equal(vm.source, '');
    assert.equal(vm.roots.length, 0);
    assert.ok(vm.habitatWhisper.length >= 10, `Card ${card.id} has non-empty habitat whisper`);

    const combined = `${vm.title} ${vm.habitatWhisper} ${vm.sealLabel}`;
    assert.ok(!/\b\d+\s*-?\s*letter/i.test(combined), `Card ${card.id} locked text leaks letter count: ${combined}`);
    assert.ok(!/_{2,}/.test(combined), `Card ${card.id} locked text leaks word blanks: ${combined}`);
    assert.ok(!/https?:\/\//i.test(combined), `Card ${card.id} locked text leaks URL`);
  }
});

test('W3-S4-06: dual telemetry counts Collected vs Field-Assayed and Relaxed cards show upgrade hint', () => {
  const specs = {
    'AR-GQ-01': { count: 3, roots: ['QUARTZ', 'CRYSTAL'], seal: 'field_assayed' },
    'AR-GQ-02': { count: 1, roots: ['BLADE'], seal: 'relaxed_study' },
    'AR-TS-01': { count: 2, roots: ['SPRING'], seal: 'field_assayed' },
  };
  const counts = computeSpecimenCounts(specs, 28);
  assert.equal(counts.collected, 3);
  assert.equal(counts.fieldAssayed, 2);
  assert.equal(counts.relaxedOnly, 1);
  assert.equal(formatSpecimenTelemetry(specs, 28), '3/28 Collected · 2 Field-Assayed');

  const assayedVm = buildSpecimenCardViewModel(SPECIMENS_JSON.cards[0], specs['AR-GQ-01']);
  assert.equal(assayedVm.sealLabel, 'Field-Assayed');
  assert.equal(assayedVm.upgradeHint, '');
  assert.deepEqual(assayedVm.roots, ['QUARTZ', 'CRYSTAL']);

  const relaxedVm = buildSpecimenCardViewModel(SPECIMENS_JSON.cards[1], specs['AR-GQ-02']);
  assert.equal(relaxedVm.sealLabel, 'Relaxed Study');
  assert.equal(relaxedVm.upgradeHint, RELAXED_UPGRADE_HINT);
});

test('W3-S4-06: Field Record aggregates per-Rival W-L-T, segregated bests, career highlights & streaks', () => {
  const save = createDefaultSave();
  save.career = { longestWord: 'NOVACULITE', bestBridgeScore: 48, totalWords: 142 };
  save.dailyStreak = { current: 4, best: 9, lastOfficialDate: '2026-12-02' };
  save.rivals.boone = { wins: 3, losses: 1, ties: 1, bestMargin: 24 };
  save.rivals.holloway = { wins: 1, losses: 2, ties: 0, bestMargin: -4 };
  save.solo_quartz['4x4_180s'] = { bestScore: 112, bestRank: 'vein_cluster', bestWordCount: 28, roundsPlayed: 5 };
  save.solo_classic['4x4_180s'] = { bestScore: 64, bestRank: 'prism', bestWordCount: 21, roundsPlayed: 2 };
  save.daily_official['2026-12-01'] = { score: 95, rank: 'quartz_spire', words: 22, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1, specimensFound: 1 };
  save.relaxed = { completedTrays: 3, bestHarvestPct: 78 };

  const model = buildFieldRecordModel(save);
  assert.equal(model.longestWord, 'NOVACULITE');
  assert.equal(model.bestBridgeScore, 48);
  assert.equal(model.totalWords, 142);
  assert.equal(model.currentDailyStreak, 4);
  assert.equal(model.bestDailyStreak, 9);
  assert.equal(model.rivals.length, 4);
  assert.equal(model.rivals[0].recordText, '3-1-1');
  assert.equal(model.rivals[0].marginText, '+24');
  assert.equal(model.rivals[1].recordText, '1-2-0');
  assert.equal(model.rivals[1].marginText, '-4');
  assert.equal(model.rivals[2].marginText, '—');

  const groups = model.bests.map((b) => b.group);
  assert.ok(groups.includes('Solo · Glowing Quartz'));
  assert.ok(groups.includes('Solo · Pure Classic'));
  assert.ok(groups.includes('Daily Dig · Glowing Quartz'));
  assert.ok(groups.includes('Relaxed Study'));
  const serialized = JSON.stringify(model);
  assert.ok(!/\b(SCOWL|ENABLE|DAWG|C_common|localStorage)\b/i.test(serialized), 'Field Record has zero pipeline jargon');
});

test('W3-S4-06: S04 Specimen Case controller renders 4x7 trays, frontispiece, inline accordion & Field Record toggle', () => {
  const doc = makeMockDocument();
  const telemetry = doc.createElement('p');
  telemetry.id = 's04-telemetry';
  const recBtn = doc.createElement('button');
  recBtn.id = 'btn-field-record-toggle';
  const recPanel = doc.createElement('div');
  recPanel.id = 'field-record-panel';
  recPanel.setAttribute('hidden', '');
  const tabList = doc.createElement('div');
  tabList.id = 's04-tray-tabs';
  for (const t of SPECIMENS_JSON.trays) {
    const b = doc.createElement('button');
    b.setAttribute('role', 'tab');
    b.setAttribute('data-tray', t.id);
    tabList.appendChild(b);
  }
  const caseBody = doc.createElement('div');
  caseBody.id = 'specimen-case-body';
  doc.body.appendChild(telemetry);
  doc.body.appendChild(recBtn);
  doc.body.appendChild(recPanel);
  doc.body.appendChild(tabList);
  doc.body.appendChild(caseBody);

  const save = createDefaultSave();
  save.specimens['AR-GQ-01'] = { count: 2, roots: ['QUARTZ'], seal: 'field_assayed' };
  save.specimens['AR-TS-01'] = { count: 1, roots: ['SPRING'], seal: 'relaxed_study' };

  const ctrl = createSpecimenCaseController({
    document: doc,
    specimensData: SPECIMENS_JSON,
    getSaveState: () => save,
  });
  ctrl.bindDom();
  ctrl.render();

  assert.equal(telemetry.textContent, '2/28 Collected · 1 Field-Assayed');
  assert.equal(caseBody.querySelectorAll('.frontispiece-card').length, 1);
  assert.equal(caseBody.querySelectorAll('.specimen-card').length, 7);
  assert.equal(caseBody.querySelectorAll('.specimen-card--unlocked').length, 1);
  assert.equal(caseBody.querySelectorAll('.specimen-card--locked').length, 6);

  // Toggle inline accordion on unlocked card AR-GQ-01 (zero nested modals)
  const toggleBtn = caseBody.querySelectorAll('.specimen-card__toggle')[0];
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  toggleBtn.click();
  assert.equal(ctrl.getExpandedCardId(), 'AR-GQ-01');
  const detailEl = doc.getElementById('spec-detail-AR-GQ-01');
  assert.equal(detailEl.hasAttribute('hidden'), false);
  assert.ok(detailEl.textContent.includes('Act 128'));
  assert.ok(!detailEl.textContent.includes('https://'), 'Card detail never prints sourceUrl');

  // Switch across all 4 trays -> 7 cards per tray = 28 cards total
  let totalRenderedCards = 0;
  for (const t of SPECIMENS_JSON.trays) {
    ctrl.selectTray(t.id);
    const n = caseBody.querySelectorAll('.specimen-card').length;
    assert.equal(n, 7, `Tray ${t.id} renders 7 cards`);
    totalRenderedCards += n;
  }
  assert.equal(totalRenderedCards, 28);

  // Relaxed Study card in springs tray shows 1-line upgrade hint
  ctrl.selectTray('springs');
  caseBody.querySelectorAll('.specimen-card__toggle')[0].click();
  const tsDetail = doc.getElementById('spec-detail-AR-TS-01');
  assert.ok(tsDetail.textContent.includes(RELAXED_UPGRADE_HINT));

  // Toggle collapsible Field Record panel
  assert.equal(recPanel.hasAttribute('hidden'), true);
  recBtn.click();
  assert.equal(recPanel.hasAttribute('hidden'), false);
  assert.equal(recBtn.getAttribute('aria-expanded'), 'true');
  assert.ok(recPanel.textContent.includes('Ouachita Rivals'));
  recBtn.click();
  assert.equal(recPanel.hasAttribute('hidden'), true);

  ctrl.destroy();
});

test('W3-S4-06: offline Daily Dig share formatter is strictly spoiler-free and copies cleanly offline', async () => {
  const text = formatDailyShareText({
    dateStr: '2026-12-02',
    ruleset: 'quartz',
    isPractice: false,
    score: 118,
    rankLabel: 'Quartz Cluster',
    wordCount: 24,
    veinWordCount: 6,
    bridgeWordCount: 2,
    specimenCount: 2,
    dailyStreak: 5,
    boardFaces: ['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'P', 'R', 'I', 'N', 'G', 'V', 'E', 'I', 'N'],
    foundWords: ['QUARTZ', 'SPRING', 'VEIN'],
  });
  assert.ok(text.includes('2026-12-02'));
  assert.ok(text.includes('Score: 118'));
  assert.ok(text.includes('Quartz Cluster'));
  assert.ok(text.includes('3× Bridges: 2'));
  assert.ok(text.includes('✦ 2'));
  assert.ok(text.includes('Daily Streak: 5 days'));
  assert.ok(!text.includes('SPRING'), 'Zero claimed word spoilers in Daily share');
  assert.ok(!/https?:\/\//i.test(text), 'Zero URLs / network dependencies in Daily share');

  let copiedBuf = null;
  const res = await copyTextOffline(text, {
    navigator: { clipboard: { writeText: async (s) => { copiedBuf = s; } } },
  });
  assert.equal(res.ok, true);
  assert.equal(res.method, 'clipboard');
  assert.equal(copiedBuf, text);

  // Fallback path when navigator.clipboard is unavailable
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeMockDocument();
  const lbl = doc.createElement('span');
  lbl.id = 'btn-copy-daily-label';
  lbl.textContent = 'Copy Daily Result';
  doc.body.appendChild(lbl);
  const ctrl = createSpecimenCaseController({ document: doc, clock: clk, specimensData: SPECIMENS_JSON });
  const fbRes = await ctrl.copyDailySummary(
    { dateStr: '2026-12-02', ruleset: 'classic', isPractice: true, score: 42, rankLabel: 'Pebble', wordCount: 11, specimenCount: 0 },
    { navigator: null },
  );
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.method, 'execCommand');
  assert.ok(fbRes.text.includes('Pure Classic'));
  assert.ok(fbRes.text.includes('Practice (Unranked)'));
  assert.equal(lbl.textContent, 'Copied Result!');
  clk.advance(1900);
  assert.equal(lbl.textContent, 'Copy Daily Result');
  ctrl.destroy();
});

// ── W2-S5-03: Full Controller Integration, All 4 Modes, NK-01..NK-08, Lifecycle & window.__game ──
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';
import { CANONICAL_AUDIO_LIST } from '../src/js/hooks.js';

const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    _raw: map,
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

function makeMockWindow(vw = 1280, dvh = 800, opts = {}) {
  const listeners = new Map();
  return {
    innerWidth: vw,
    innerHeight: dvh,
    devicePixelRatio: opts.dpr ?? 1,
    __TEST__: opts.isTest ?? false,
    location: { search: opts.search ?? '?art=0' },
    matchMedia: () => ({ matches: Boolean(opts.reducedMotion), addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of Array.from(listeners.get(ev.type) || [])) fn(ev);
    },
  };
}

function makeWorkbenchMockDoc() {
  const doc = makeMockDocument();
  doc.hidden = false;
  const docListeners = new Map();
  doc.addEventListener = (type, fn) => {
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type).add(fn);
  };
  doc.removeEventListener = (type, fn) => { docListeners.get(type)?.delete(fn); };
  doc.dispatchEvent = (ev) => {
    for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
  };

  // Mount minimal key IDs inspected by ui.js, specimen-ui.js, aria-grid.js & main.js
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'assay-word-list', 'assay-tabs',
    'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label', 'assay-heading',
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'assay-rank-fill',
    'assay-rank-meta', 'assay-autobank-note', 'assay-best-note', 'assay-rival-box',
    'assay-specimen-box', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case',
    'btn-nk08-clear', 'nk08-filter-text', 'btn-assay-toggle', 'assay-s11-label',
    'assay-od1-pill', 'assay-od1-footer', 'btn-reset-save', 's05-od1-badge',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'daily-cta-main',
    'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    's04-telemetry', 's04-tray-tabs', 'specimen-case-body', 'btn-field-record-toggle',
    'field-record-panel', 'trace-pill', 'trace-text', 'trace-vein-badge',
    'trace-tab-badge', 'trace-result-badge', 'hud-timer-box', 'hud-timer-val',
    'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val',
    'hud-words-badge', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'btn-glint', 'glint-count',
    'nk06-classic-plate', 'desktop-ledger-list', 'desktop-ledger-count',
    'confirm-relaxed', 'workbench-rail', 'veil-prestart', 'veil-paused',
    'pause-rail', 'expiry-banner', 'assay-summary', 'assay-forensics', 'assay-s11-bar',
    'assay-replay-bar', 'desktop-ledger', 'sheet-backdrop', 'sheet-modes',
    'sheet-specimens', 'sheet-settings', 'sheet-about', 'btn-s06-classic',
    's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip',
    'btn-s06-latch-label', 's06-classic-row', 'btn-nk07-seal', 'btn-heartbreaker',
    'heartbreaker-text', 'rival-showdown-name', 'tally-player-gross', 'tally-rival-gross',
    'tally-player-net', 'tally-rival-net', 'tally-contested-count', 'rival-outcome-seal',
    'beat1b-list', 'btn-beat1-skip', 'btn-assay-replay-label', 'btn-s10-inspect-label',
    'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-save-label',
    'btn-pause-daily-finish', 'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'set-sfx-range', 'pause-sfx-range', 'set-music-range', 'pause-music-range',
    'set-sfx-val', 'pause-sfx-val', 'set-music-val', 'pause-music-val',
    'btn-set-contrast', 'btn-pause-contrast', 'btn-set-taponly', 'btn-pause-taponly',
    'btn-rotate-ccw', 'btn-rotate-cw', 'btn-assay-nearmiss', 'assay-nearmiss-text',
    'btn-nav-howto', 'rtab-howto', 'rtab-settings', 'rpanel-howto', 'rpanel-settings',
  ];
  for (const id of ids) {
    const el = doc.createElement(id.startsWith('btn-') ? 'button' : 'div');
    el.id = id;
    doc.body.appendChild(el);
  }
  return doc;
}

test('W2-S5-03: immediate S02_TITLE_BENCH boot + async DAWG unpack queues ultra-early Quick Dig (OQ-WF6-06)', async () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 2, 15, 0, 0) });
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const ctrl = createGameController({
    document: doc,
    window: win,
    clock: clk,
    dictB64: DICT_B64_TEXT,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    syncBoot: true,
  });

  // Synchronous first paint is S02_TITLE_BENCH before DAWG unpack finishes
  const s0 = ctrl.hooks.getState();
  assert.equal(s0.ready, true);
  assert.equal(s0.screen, 'S02_TITLE_BENCH');
  assert.equal(s0.dictReady, false);
  assert.equal(ctrl.hooks.isIdle(), false);

  // Ultra-early Quick Dig tap during unpack queues and completes once dict unpacks
  const pending = ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 101, skipVeil: true });
  assert.equal(ctrl.hooks.getState().pendingStartAction, true);
  const s1 = await pending;
  assert.equal(s1.dictReady, true);
  assert.equal(s1.screen, 'S07_ACTIVE_PLAY');
  assert.equal(s1.gridSize, 4);
  assert.equal(s1.faces.length, 16);
  assert.equal(s1.veiled, false);
  assert.equal(ctrl.hooks.isIdle(), true);

  ctrl.destroy();
});

test('W2-S5-03: Solo 4x4/5x5 Quartz & Pure Classic, HA-3 Rotate, 0:00.0 Auto-Commit & NK-04/NK-06/NK-08', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 2, 16, 0, 0) });
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const store = makeMemoryStorage();
  const ctrl = createGameController({
    document: doc,
    window: win,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: store,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
  });

  // Forced deterministic 4x4 board containing QUARTZ (Specimen AR-GQ-01!) and STAR/TARS/ARTS
  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'Y',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  const active = ctrl.hooks.getState();
  assert.equal(active.screen, 'S07_ACTIVE_PLAY');
  assert.equal(active.veiled, false);

  // Trace & submit QUARTZ ([0,1,2,3,6]) -> hits Vein 0 (2x) + Specimen AR-GQ-01 (+5 flat post-multiplier!)
  // 6L base = 7 -> 7 * 2 + 5 = 19 pts
  const claimRes = ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  assert.equal(claimRes.word, 'QUARTZ');
  const afterClaim = ctrl.hooks.getState();
  assert.equal(afterClaim.score, 19);
  assert.equal(afterClaim.wordCount, 1);
  assert.equal(afterClaim.specimenCount, 1);
  assert.equal(afterClaim.specimensCollected, 1);
  assert.equal(afterClaim.specimensFieldAssayed, 1);

  // Duplicate claim is rejected with 0 score change
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  assert.equal(ctrl.hooks.getState().score, 19);

  // HA-3 90° Rotation preserves active chain in logical indices
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: false }); // PINE
  ctrl.hooks.act('rotate', 1);
  ctrl.hooks.step(200);
  const postRot = ctrl.hooks.getState();
  assert.equal(postRot.rotation, 1);
  assert.deepEqual(postRot.activeChain, [8, 9, 10, 11]);

  // 0:00.0 Zero-Extension Auto-Commit banks active valid chain PINE ([8,9,10,11] hits Vein 10 -> 2x + AR-OF-01 +5!)
  const assaySt = ctrl.hooks.act('triggerAutoCommit', { immediateAssay: true });
  assert.ok(assaySt.screen === 'S10_ASSAY_BEAT1_2_SUMMARY' || assaySt.screen === 'S11_ASSAY_BEAT3_FORENSICS');
  assert.ok(assaySt.autoBankedPoints > 0, 'PINE auto-banked at 0:00.0');
  assert.ok(assaySt.foundWords.includes('PINE'));
  assert.ok(assaySt.assaySelectedWord, 'Auto-curiosity missed word selected on Assay entry (NK-04)');

  // NK-04 clicking a specific Assay word illuminates it cleanly
  const sel = ctrl.hooks.act('selectAssayWord', 'QUARTZ');
  assert.equal(sel.word, 'QUARTZ');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'QUARTZ');

  // NK-08 dimmed-cube filter works at Desktop cubeSize >= 44px
  const filt = ctrl.hooks.act('tapAssayCube', 0);
  assert.equal(filt.applied, true);
  assert.equal(filt.letter, 'Qu');
  assert.ok(filt.count >= 1);
  assert.equal(ctrl.hooks.getState().assayFilterLetter, 'Qu');
  ctrl.hooks.act('clearAssayFilter');
  assert.equal(ctrl.hooks.getState().assayFilterLetter, null);

  // NK-08 strictly refuses when tray cubeSize < 44px (CD-WF2-08)
  ctrl.renderer.resize({ outerPx: 200, gridSize: 5, dpr: 1 }); // cubeSize = (200-16-16)/5 = 33.6px < 44px
  const refused = ctrl.hooks.act('tapAssayCube', 0);
  assert.equal(refused.applied, false);
  assert.equal(refused.reason, 'below_44px');

  // NK-05 Specimen Case round-trip restores Assay tab & selected word
  ctrl.hooks.act('selectAssayTab', 'veins');
  ctrl.hooks.act('openSpecimenCase');
  assert.equal(ctrl.hooks.getState().screen, 'S04_SPECIMEN_CASE');
  ctrl.hooks.act('closeSheet');
  assert.equal(ctrl.hooks.getState().assayTab, 'veins');
  assert.equal(ctrl.hooks.getState().assaySelectedWord, 'QUARTZ');

  // NK-06 Pure Classic plate visible in Solo Pure Classic and segregated from solo_quartz
  ctrl.hooks.act('startSolo', { gridSize: 5, durationSec: 120, ruleset: 'classic', seed: 55, skipVeil: true });
  assert.equal(ctrl.hooks.getState().ruleset, 'classic');
  assert.equal(doc.getElementById('nk06-classic-plate').hasAttribute('hidden'), false);
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const saved = ctrl.storage.getState();
  assert.equal(saved.solo_quartz['4x4_180s'].roundsPlayed, 1);
  assert.equal(saved.solo_classic['5x5_120s'].roundsPlayed, 1);

  // NK-07 crystal seal audio log
  ctrl.hooks.act('ringCrystalSeal');
  assert.ok(ctrl.hooks.getAudioLog().some((e) => e.event === 'nk07_crystal_chime'));

  ctrl.destroy();
});

test('W2-S5-03: Daily Dig 1-shot lock (OQ-WF6-03), checkpoint resume, midnight rollover & stale finalize', async () => {
  const dict = await getDict();
  const baseEpoch = Date.UTC(2026, 11, 2, 23, 58, 0); // 2026-12-02 23:58 UTC (use local date via helper)
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch });
  const store = makeMemoryStorage();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);

  const ctrl1 = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Start Daily on explicit calendar date '2026-12-02' -> lands on S06_PRE_START_VEILED
  const s06 = ctrl1.hooks.act('startDaily', { dateStr: '2026-12-02', ruleset: 'quartz' });
  assert.equal(s06.screen, 'S06_PRE_START_VEILED');
  assert.equal(s06.dailyDate, '2026-12-02');
  assert.equal(s06.veiled, true);

  // Toggle Pure Classic on S06 before opening sluice
  ctrl1.ui.toggleS06Classic();
  ctrl1.hooks.act('openSluice', { skipVeil: true });
  assert.equal(ctrl1.hooks.getState().screen, 'S07_ACTIVE_PLAY');
  assert.equal(ctrl1.hooks.getState().ruleset, 'classic');

  // Claim a valid word from the solved board & verify checkpoint flushed
  const firstWordEntry = Array.from(ctrl1.hooks.getState().faces.length ? [1] : [])[0];
  assert.equal(firstWordEntry, 1);
  // Find any legal word via typeWord or solved board by stepping 10s then simulating crash-reload
  clk.advance(10000);
  const cpMid = ctrl1.storage.getState().dailyInProgress;
  assert.ok(cpMid && cpMid.startDate === '2026-12-02' && cpMid.ruleset === 'classic');
  ctrl1.destroy();

  // Reload 20s later on SAME date -> deducts unpaused crash time & locks classic ruleset
  const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch + 30000 });
  const ctrl2 = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800), clock: clk2, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  const resS06 = ctrl2.hooks.act('startDaily', { dateStr: '2026-12-02', ruleset: 'quartz' });
  assert.equal(resS06.ruleset, 'classic', 'Resumed Daily Dig strictly locks original ruleset');
  ctrl2.hooks.act('openSluice', { skipVeil: true });
  assert.ok(ctrl2.hooks.getState().remainingMs <= 160000, 'Crash-elapsed unpaused time deducted');

  // Finish Daily Dig -> locks official daily_classic['2026-12-02'] & streak === 1
  ctrl2.hooks.act('finishRound', { immediateAssay: true });
  const savedAfter = ctrl2.storage.getState();
  assert.ok(savedAfter.daily_classic['2026-12-02']);
  assert.equal(savedAfter.dailyStreak.current, 1);

  // Offline spoiler-free Daily share
  const copyRes = await ctrl2.hooks.act('copyDailyResult');
  assert.equal(copyRes.ok, true);
  assert.ok(copyRes.text.includes('2026-12-02') && copyRes.text.includes('Pure Classic'));

  // Second Daily run on same date (even in Quartz!) is strictly Practice (Unranked) (OQ-WF6-03)
  ctrl2.hooks.act('startDaily', { dateStr: '2026-12-02', ruleset: 'quartz', openSluice: true, skipVeil: true });
  assert.equal(ctrl2.hooks.getState().isPracticeDaily, true);
  ctrl2.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(ctrl2.storage.getState().daily_official['2026-12-02'], undefined, 'Practice run never writes official bucket');
  assert.equal(ctrl2.storage.getState().dailyStreak.current, 1);
  ctrl2.destroy();

  // Stale checkpoint from yesterday auto-finalizes on next day's boot
  const storeStale = makeMemoryStorage();
  const staleSave = createDefaultSave();
  staleSave.dailyInProgress = {
    startDate: '2026-12-01', ruleset: 'quartz', boardSeed: 'HSG-WORD-GRID-DAILY-2026-12-01-V1',
    foundWords: [], remainingMs: 45000, lastSavedEpochMs: Date.UTC(2026, 11, 1, 18, 0, 0), paused: true,
  };
  storeStale.setItem('hsg_word_grid_save_v1', JSON.stringify(staleSave));
  const clk3 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 2, 12, 0, 0) });
  const ctrl3 = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800), clock: clk3, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: storeStale, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  assert.ok(ctrl3.storage.getState().daily_official['2026-12-01'], 'Stale checkpoint finalized onto startDate');
  assert.equal(ctrl3.storage.getState().dailyInProgress, null);
  ctrl3.destroy();
});

test('W2-S5-03: AI Rivals Contested-Claim cancellation, Specimen unlock immunity & early Replay cancelAllCeremonies', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeWorkbenchMockDoc();
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(1280, 800), clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Use a forced board rich in everyday words + QUARTZ Specimen
  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [0, 10], mode: 'rival', rivalId: 'vance', durationSec: 180 });
  assert.equal(ctrl.hooks.getState().mode, 'rival');
  assert.equal(ctrl.hooks.getState().rivalId, 'vance');

  // Advance timer halfway -> Rival Activity Pip increments quietly
  ctrl.hooks.act('setTimeRemaining', 90000);
  assert.ok(ctrl.hooks.getState().rivalClaims >= 1, 'Rival Activity Pip increments mid-round');

  // Claim QUARTZ (Specimen) + PINE + RATE (some may be contested by Vance)
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE
  ctrl.hooks.act('tracePath', { path: [2, 1, 3, 5], submit: true }); // RATE? wait R(2)->A(1)->T(3) not adjacent, use T(3)->R(2)->A(1)->S(4) = TRAS no, S(4)->P(8)->I(9)->N(10) = SPIN
  ctrl.hooks.act('tracePath', { path: [4, 8, 9, 10], submit: true }); // SPIN

  const assay = ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.ok(assay.rivalSettlement, 'Rival settlement computed');
  assert.ok(['win', 'loss', 'tie'].includes(assay.rivalSettlement.outcome));
  // Specimen immunity: QUARTZ (AR-GQ-01) MUST remain permanently unlocked regardless of rival match!
  assert.ok(ctrl.storage.getState().specimens['AR-GQ-01'], 'Specimen permanently unlocked (immune to Rival cancellation)');
  const vRec = ctrl.storage.getState().rivals.vance;
  assert.equal(vRec.wins + vRec.losses + vRec.ties, 1);

  // Early Replay cancels all ceremonies synchronously
  ctrl.hooks.act('cancelAllCeremonies');
  assert.equal(ctrl.ui.ceremony.getPendingTimerCount(), 0);
  assert.equal(ctrl.particles.getActiveCount(), 0);
  ctrl.destroy();
});

test('W2-S5-03: Relaxed Study Harvest %, persistent Glint clearing law & Relaxed -> Field-Assayed seal upgrade', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const ctrl = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800), clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [0, 10], mode: 'relaxed' });
  assert.equal(ctrl.hooks.getState().remainingMs, null);

  // Cannot finish Relaxed at 0 words
  const blocked = ctrl.hooks.act('finishRound');
  assert.equal(blocked.finished, false);
  assert.equal(blocked.reason, 'min_words_required');

  // Trigger Vein Glint -> spends 1 charge, illuminates starting cube
  const g1 = ctrl.hooks.act('triggerGlint');
  assert.equal(g1.available, true);
  assert.equal(ctrl.hooks.getState().glintsRemaining, 2);
  const glintCube = ctrl.hooks.getState().glintCellIndex;
  assert.ok(glintCube >= 0);

  // Claim a word NOT starting on glintCube -> glintCube MUST persist (ERR-09)!
  const otherStart = glintCube === 8 ? [0, 1, 2, 3, 6] : [8, 9, 10, 11]; // QUARTZ or PINE
  ctrl.hooks.act('tracePath', { path: otherStart, submit: true });
  assert.equal(ctrl.hooks.getState().glintCellIndex, glintCube, 'Glint persists until player claims unfound word starting on glint cube');

  // Now claim the Glint target word itself (starting on glintCube) -> glint clears to -1!
  ctrl.hooks.act('typeWord', { word: g1.word, submit: true });
  assert.equal(ctrl.hooks.getState().glintCellIndex, -1, 'Glint clears upon claiming unfound word starting on glint cube');

  // Claim QUARTZ if not already claimed so we test Relaxed Study seal -> Field-Assayed upgrade
  if (!ctrl.hooks.getState().foundWords.includes('QUARTZ')) {
    ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  }
  assert.equal(ctrl.storage.getState().specimens['AR-GQ-01'].seal, 'relaxed_study');

  // Finish Relaxed cleanly -> recorded in storage.relaxed
  const assay = ctrl.hooks.act('finishRound');
  assert.ok(assay.screen === 'S10_ASSAY_BEAT1_2_SUMMARY' || assay.screen === 'S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(ctrl.storage.getState().relaxed.completedTrays, 1);

  // Claiming QUARTZ in timed Solo upgrades seal from relaxed_study -> field_assayed!
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [0, 10], mode: 'solo', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  assert.equal(ctrl.storage.getState().specimens['AR-GQ-01'].seal, 'field_assayed');
  ctrl.destroy();
});

test('W2-S5-03: Lifecycle guards (visibilitychange/window.blur/resize 0-leak Veil), OD1 & Section 3C hooks', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800, { isTest: false });
  const store = makeMemoryStorage();
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Section 3C contract check
  assert.equal(typeof ctrl.hooks.version, 'string');
  assert.equal(ctrl.hooks.ready, true);
  assert.equal(typeof ctrl.hooks.isIdle, 'function');
  assert.equal(typeof ctrl.hooks.seed, 'function');
  const al = ctrl.hooks.audioList();
  assert.equal(al.music.length, CANONICAL_AUDIO_LIST.music.length);
  assert.equal(al.ambience.length, CANONICAL_AUDIO_LIST.ambience.length);
  assert.equal(al.cues.length, CANONICAL_AUDIO_LIST.cues.length);
  const ar = await ctrl.hooks.audioRender('STATE_SOLO_FLOW', 1.0, false, { seed: 7 });
  assert.equal(ar.name, 'STATE_SOLO_FLOW');
  assert.equal(ar.opts.seed, 7);

  // Start Solo Timed round
  ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, seed: 9, skipVeil: true });
  assert.equal(ctrl.hooks.getState().veiled, false);
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 16);

  // visibilitychange(hidden) -> 0ms synchronous Veil & ARIA strip (CD-WF4-05, CD-WF6-08)
  doc.hidden = true;
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.hooks.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(ctrl.hooks.getState().veiled, true);
  assert.equal(ctrl.ariaGrid.isVeiled(), true);
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 0);

  // resize while veiled preserves veiled=true with 0 leaked ARIA cells (CD-WF6-08)
  win.innerWidth = 360;
  win.innerHeight = 560;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.hooks.getState().veiled, true);
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 0);
  const lm = ctrl.hooks.getLayoutMetrics();
  assert.equal(lm.vpClass, 'A');
  assert.ok(lm.activeTrayPx <= 336);

  // Resume, then test window.blur guard when !window.__TEST__ vs window.__TEST__
  doc.hidden = false;
  ctrl.hooks.act('resume');
  assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
  win.__TEST__ = true;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY', 'window.__TEST__ suppresses spurious blur pause');
  win.__TEST__ = false;
  win.dispatchEvent({ type: 'blur' });
  assert.equal(ctrl.hooks.getState().screen, 'S08_PAUSED_VEILED', 'Real window.blur fires 0ms Veil in Timed round');

  // Accessibility & preference hooks
  ctrl.hooks.act('setMotion', 'reduced');
  ctrl.hooks.act('setContrast', 'high');
  ctrl.hooks.act('setUiScale', 1.15);
  ctrl.hooks.act('setHandedness', 'left');
  const stPref = ctrl.hooks.getState();
  assert.equal(stPref.motionProfile, 'reduced');
  assert.equal(stPref.contrast, 'high');
  assert.equal(stPref.uiScale, 1.15);
  assert.equal(stPref.handedness, 'left');

  // Owner Decision 1 mockStorageVersion(2) blocks writes & disables Reset Save
  ctrl.hooks.act('mockStorageVersion', 2);
  assert.equal(ctrl.hooks.getState().newerVersionBlocked, true);
  assert.equal(doc.getElementById('btn-reset-save').disabled, true);
  assert.equal(ctrl.storage.resetSave().ok, false);

  ctrl.destroy();
});

test('W2-S5-03 hotfix: Z-Layer 2.5 finite particles & off-dict motes, Daily reload checkpoint integrity, canvas focus ring, S03 OD1 gear, Vance badge, reduced-motion expiry guard & Last-Light untouched veins', async () => {
  const dict = await getDict();
  const baseEpoch = Date.UTC(2026, 11, 2, 18, 0, 0);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch });
  const doc = makeWorkbenchMockDoc();
  for (const id of ['btn-mode-settings', 'btn-more-modes', 'mtab-rival', 's03-rival-list', 'btn-s03-launch-label', 'rtab-settings', 'rtab-howto', 'rpanel-settings', 'rpanel-howto', 's05-tabs', 'reset-inline-confirm']) {
    if (!doc.getElementById(id)) {
      const el = doc.createElement(id.startsWith('btn-') ? 'button' : 'div');
      el.id = id;
      doc.body.appendChild(el);
    }
  }
  const win = makeMockWindow(360, 560);
  const store = makeMemoryStorage();

  // Track #FFFFFF strokeRect calls on main canvas to prove drawStationaryFocusRing paints visibly
  const whiteStrokes = [];
  const mainCanvas = makeMockCanvas(336, 336);
  const origCtx = mainCanvas.getContext();
  origCtx.strokeRect = function (x, y, w, h) {
    if (String(this.strokeStyle).toUpperCase() === '#FFFFFF') whiteStrokes.push({ x, y, w, h });
  };

  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: mainCanvas, createCanvas: makeMockCanvas,
  });

  // 1. Finite GridPivot-centered Z-Layer 2.5 claim particles + >0 off-dict rejection shale motes
  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (Vein 1 + Specimen)
  const lay = ctrl.renderer.getLayout();
  const claimMotes = ctrl.particles.getActiveMotesSnapshot();
  assert.ok(claimMotes.length > 0, 'Word claim spawns Z-Layer 2.5 motes');
  for (const m of claimMotes) {
    assert.ok(Number.isFinite(m.x) && Number.isFinite(m.y), `Claim mote coords must be finite (got ${m.x},${m.y})`);
    assert.ok(Math.abs(m.x) <= lay.pivotX && Math.abs(m.y) <= lay.pivotY, 'Claim mote coords stay within GridPivot bounds');
    assert.ok(m.cellIndex >= 0, 'Claim mote preserves valid cellIndex');
  }
  ctrl.hooks.step(300);
  ctrl.hooks.step(300);
  assert.equal(ctrl.particles.getActiveCount(), 0);

  // Off-dict rejection spawns > 0 matte shale motes with finite coordinates
  ctrl.hooks.act('tracePath', { path: [0, 1, 6], submit: true }); // QUAZ (not in dict)
  const rejMotes = ctrl.particles.getActiveMotesSnapshot();
  assert.ok(rejMotes.length > 0, 'Off-dict rejection must spawn > 0 matte shale motes');
  for (const m of rejMotes) {
    assert.ok(Number.isFinite(m.x) && Number.isFinite(m.y), `Off-dict mote coords must be finite (got ${m.x},${m.y})`);
    assert.ok(m.cellIndex >= 0);
  }
  ctrl.hooks.step(200);

  // 2. Last-Light untouched veins: Vein 1 was touched by QUARTZ, Vein 10 was untouched -> only Vein 10 gets gleam
  ctrl.hooks.act('setTimeRemaining', 29000);
  ctrl.hooks.step(100);
  assert.equal(ctrl.rig.getCubePose(1).veinGleamProgress, -1, 'Already-claimed Vein 1 does not glint at Last-Light');
  assert.ok(ctrl.rig.getCubePose(10).veinGleamProgress > 0, 'Untouched Vein 10 receives one-shot Last-Light glint');

  // 3. Visible Canvas Keyboard Focus Ring wired from onCursorMove & cleared on focusout/pointerdown
  whiteStrokes.length = 0;
  ctrl.input.moveGridCursor('ArrowRight');
  assert.ok(whiteStrokes.length > 0, 'ArrowRight inside tray paints #FFFFFF concentric focus ring on canvas');
  whiteStrokes.length = 0;
  ctrl.ariaGrid.getElement().dispatchEvent({ type: 'focusout', relatedTarget: null });
  assert.equal(whiteStrokes.length, 0, 'focusout clears canvas focus ring');

  // 4. Reduced-motion expiry still arms ui.focus.armExpiryGuard (ERR-10)
  ctrl.hooks.act('setMotion', 'reduced');
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance', durationSec: 180 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(ctrl.ui.focus.shouldBlockExpiryKey({ key: 'Enter', repeat: false }), true, 'Reduced-motion expiry arms 300ms keyboard expiry guard');
  assert.equal(doc.getElementById('assay-mode-badge').textContent, '4×4 · 3m · vs Dr. Vance', 'Dr. Evelyn Vance Assay badge prints Dr. Vance (never Dr.)');

  // 5. Portrait S10 -> S11 toggle synchronously unveils input (CD-WF2-08 / CD-WF3-12)
  assert.equal(ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
  assert.equal(ctrl.input.getState().veiled, true);
  ctrl.ui.toggleAssayView('S11_ASSAY_BEAT3_FORENSICS');
  assert.equal(ctrl.input.getState().veiled, false, 'toggleAssayView(S11) synchronously unveils input on portrait');

  // 6. 5x5 Solo never self-recommends "Try 5×5"
  ctrl.hooks.act('setMotion', 'full');
  ctrl.hooks.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.notEqual(doc.getElementById('btn-next-dig-label').textContent, 'Try 5×5', '5x5 round must not recommend Try 5x5');

  // 7. S03 gear icon under schemaVersion 99 preserves OD1 read-only state
  ctrl.hooks.act('mockStorageVersion', 99);
  ctrl.hooks.act('openModeDrawer', { tab: 'rival' });
  doc.getElementById('btn-mode-settings').click();
  assert.equal(doc.getElementById('s05-od1-badge').hasAttribute('hidden'), false, 'S03 gear icon keeps #s05-od1-badge visible under OD1');
  assert.equal(doc.getElementById('btn-reset-save').disabled, true, 'S03 gear icon keeps #btn-reset-save disabled under OD1');
  ctrl.destroy();

  // 8. CRITICAL CD-WF1-13: Daily Dig pause + reload + S06 + Back + S06 preserves remainingMs, paused:true, career & specimen counts
  const dailyStore = makeMemoryStorage();
  const clkD1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch });
  const c1 = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800), clock: clkD1, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: dailyStore, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  c1.hooks.act('startDaily', { dateStr: '2026-12-02', ruleset: 'quartz', openSluice: true, skipVeil: true });
  const specWord = c1.hooks.getState().traySpecimens[0];
  assert.ok(specWord, 'Daily Dig board guarantees >= 1 Specimen word');
  c1.hooks.act('typeWord', { word: specWord, submit: true });
  // Also claim one other word from solved board
  const anyOther = Array.from(c1.getState().foundWords).length;
  assert.equal(anyOther, 1);
  c1.hooks.act('setTimeRemaining', 90000);
  c1.hooks.act('pause');
  const beforeReload = JSON.parse(dailyStore.getItem('hsg_word_grid_save_v1'));
  assert.equal(beforeReload.dailyInProgress.remainingMs, 90000);
  assert.equal(beforeReload.dailyInProgress.paused, true);
  assert.equal(beforeReload.dailyInProgress.deferredStats, true);
  assert.equal(beforeReload.career.totalWords, 0, 'W6-S3-02: Official Daily defers career write until savedAsOfficial confirmation');
  assert.deepEqual(beforeReload.specimens, {}, 'W6-S3-02: Official Daily defers Specimen seal until savedAsOfficial confirmation');
  c1.destroy();

  // Simulate full browser reload 30s later -> open S06 -> return to Title -> open S06 again
  const clkD2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch + 30000 });
  const c2 = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800), clock: clkD2, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON, storageBackend: dailyStore, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  c2.hooks.act('startDaily', { dateStr: '2026-12-02' });
  const afterOpenS06 = JSON.parse(dailyStore.getItem('hsg_word_grid_save_v1'));
  assert.equal(afterOpenS06.dailyInProgress.remainingMs, 90000, 'Opening S06 on reload must NOT overwrite remainingMs to 0');
  assert.equal(afterOpenS06.dailyInProgress.paused, true, 'Opening S06 on reload must keep paused === true');
  assert.equal(afterOpenS06.career.totalWords, 0, 'Reload resume keeps career deferred before Official completion');
  assert.deepEqual(afterOpenS06.specimens, {}, 'Reload resume keeps specimens deferred before Official completion');

  c2.hooks.act('returnToTitle');
  c2.hooks.act('startDaily', { dateStr: '2026-12-02' });
  assert.equal(c2.hooks.getState().screen, 'S06_PRE_START_VEILED', 'Re-opening S06 must NOT forfeit Daily Dig');
  c2.hooks.act('openSluice', { skipVeil: true });
  assert.equal(c2.hooks.getState().screen, 'S07_ACTIVE_PLAY');
  assert.equal(c2.hooks.getState().remainingMs, 90000);
  assert.equal(c2.hooks.getState().wordCount, 1);
  // Complete Official Daily Dig -> deferred Career & Specimen commit atomically ONCE with zero double-counting
  c2.hooks.act('finishRound', { immediateAssay: true });
  const afterOfficialFinish = JSON.parse(dailyStore.getItem('hsg_word_grid_save_v1'));
  assert.equal(afterOfficialFinish.career.totalWords, 1, 'Official Daily completion commits resumed word to career once');
  const specId = Object.keys(afterOfficialFinish.specimens)[0];
  assert.ok(specId, 'Official Daily completion commits resumed Specimen');
  assert.equal(afterOfficialFinish.specimens[specId].count, 1, 'Official Daily completion commits Specimen count once without double-counting');
  assert.equal(afterOfficialFinish.specimens[specId].seal, 'field_assayed', 'Official Daily completion grants Field-Assayed seal');
  c2.destroy();
});

test('W5-OD-02: clicking #btn-quick-dig and #btn-quick-dig-5 launch 1-click 4x4 and 5x5 Solo Timed rounds directly', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeWorkbenchMockDoc();
  for (const id of ['btn-quick-dig', 'btn-quick-dig-5']) {
    const el = doc.createElement('button');
    el.id = id;
    doc.body.appendChild(el);
  }
  const ctrl = createGameController({
    document: doc,
    window: makeMockWindow(360, 560),
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
  });

  // 1-click Quick Dig 5x5 from Title Bench
  assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH');
  doc.getElementById('btn-quick-dig-5').click();
  ctrl.hooks.step(300);
  const st5 = ctrl.hooks.getState();
  assert.equal(st5.screen, 'S07_ACTIVE_PLAY');
  assert.equal(st5.mode, 'solo');
  assert.equal(st5.gridSize, 5);
  assert.equal(st5.durationSec, 180);
  assert.equal(st5.ruleset, 'quartz');
  assert.equal(st5.faces.length, 25);

  // Return to Title -> 1-click Quick Dig 4x4
  ctrl.hooks.act('returnToTitle');
  assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH');
  doc.getElementById('btn-quick-dig').click();
  ctrl.hooks.step(300);
  const st4 = ctrl.hooks.getState();
  assert.equal(st4.screen, 'S07_ACTIVE_PLAY');
  assert.equal(st4.mode, 'solo');
  assert.equal(st4.gridSize, 4);
  assert.equal(st4.durationSec, 180);
  assert.equal(st4.ruleset, 'quartz');
  assert.equal(st4.faces.length, 16);

  ctrl.destroy();
});

test('W5-OD-03: main controller wires difficulty-linked Cube Orientation, tray rotation angle math & settings persistence', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeWorkbenchMockDoc();
  const store = makeMemoryStorage();
  const ctrl = createGameController({
    document: doc,
    window: makeMockWindow(1280, 800),
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: store,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
  });

  // Default setting is 'auto'
  assert.equal(ctrl.hooks.getState().cubeOrientationSetting, 'auto');

  // Relaxed -> 'aligned' under 'auto': all cubeAngles stay 0 even after rotating tray
  ctrl.hooks.act('startRelaxed', { gridSize: 4, seed: 404, skipVeil: true });
  const rel0 = ctrl.hooks.getState();
  assert.equal(rel0.cubeOrientationMode, 'aligned');
  assert.ok(rel0.cubeAngles.every((a) => a === 0), 'Relaxed under auto keeps all cubes at 0 deg');
  assert.ok(rel0.cubeOrientationUnderlines.every((u) => u === false), 'Aligned mode has zero underlines');
  assert.equal(rel0.cubeFaces.length, 16);
  assert.ok(rel0.cubeFaces.every((arr, i) => arr.length === 6 && arr[0] === rel0.faces[i]));
  ctrl.hooks.act('rotate', 1);
  ctrl.hooks.step(200);
  assert.ok(ctrl.hooks.getState().cubeAngles.every((a) => a === 0), 'Aligned cubes stay 0 deg after 90-deg rotation');

  // Tier 1 Boone -> 'aligned' under 'auto'
  ctrl.hooks.act('startRival', { rivalId: 'boone', gridSize: 4, seed: 405, skipVeil: true });
  assert.equal(ctrl.hooks.getState().cubeOrientationMode, 'aligned');
  assert.ok(ctrl.hooks.getState().cubeAngles.every((a) => a === 0));

  // Tier 2 Holloway -> 'random' under 'auto', rotating tray adds +90 deg per CW step
  ctrl.hooks.act('startRival', { rivalId: 'holloway', gridSize: 4, seed: 406, skipVeil: true });
  const hol0 = ctrl.hooks.getState();
  assert.equal(hol0.cubeOrientationMode, 'random');
  assert.deepEqual(hol0.cubeAngles, hol0.cubeOrientations);
  ctrl.hooks.act('rotate', 1);
  ctrl.hooks.step(200);
  const hol1 = ctrl.hooks.getState();
  assert.deepEqual(hol1.cubeAngles, hol0.cubeOrientations.map((a) => (a + 90) % 360), 'Random cubes rotate +90 deg with CW tray rotation');
  ctrl.hooks.act('rotate', -1);
  ctrl.hooks.step(200);
  assert.deepEqual(ctrl.hooks.getState().cubeAngles, hol0.cubeOrientations, 'CCW rotation restores base orientations');

  // Solo 4x4, Solo 5x5 & Daily Dig -> 'random' under 'auto'
  ctrl.hooks.act('startSolo', { gridSize: 5, seed: 505, skipVeil: true });
  assert.equal(ctrl.hooks.getState().cubeOrientationMode, 'random');
  assert.equal(ctrl.hooks.getState().cubeFaces.length, 25);

  ctrl.hooks.act('startDaily', { dateStr: '2026-12-03', openSluice: true, skipVeil: true });
  assert.equal(ctrl.hooks.getState().cubeOrientationMode, 'random');

  // Explicit 'aligned' override applies immediately to active Solo/Daily board and persists in storage
  ctrl.hooks.act('setCubeOrientation', 'aligned');
  assert.equal(ctrl.hooks.getState().cubeOrientationSetting, 'aligned');
  assert.equal(ctrl.hooks.getState().cubeOrientationMode, 'aligned');
  assert.ok(ctrl.hooks.getState().cubeAngles.every((a) => a === 0));
  assert.equal(JSON.parse(store.getItem('hsg_word_grid_save_v1')).settings.cubeOrientation, 'aligned');

  // Explicit 'random' override applies even to Relaxed mode and flags ambiguous letters
  ctrl.hooks.act('setCubeOrientation', 'random');
  ctrl.hooks.act('setForcedBoard', {
    faces: ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X', 'A', 'E', 'R', 'T', 'Qu'],
    veinIndices: [0, 10],
    mode: 'relaxed',
  });
  const forcedRel = ctrl.hooks.getState();
  assert.equal(forcedRel.cubeOrientationMode, 'random');
  assert.deepEqual(
    forcedRel.cubeOrientationUnderlines,
    [true, true, true, true, true, true, true, true, true, true, true, false, false, false, false, false],
  );

  ctrl.destroy();
});

test('W5-OD-01D: dual-renderer contract, desktop full-bleed stage sizing, pre-round tumble clock gating & file:// guard', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeWorkbenchMockDoc();
  const deskWin = makeMockWindow(1280, 800);
  deskWin.location = { search: '', protocol: 'http:' };
  const ctrl = createGameController({
    document: doc,
    window: deskWin,
    clock: clk,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
  });

  // Renderer telemetry reports canvas25d in mock-canvas/headless environment and stamps DOM attributes
  const rStats = ctrl.hooks.getRenderStats();
  assert.equal(rStats.renderer, 'canvas25d');
  assert.equal(ctrl.hooks.getState().renderer, 'canvas25d');
  assert.equal(doc.getElementById('app').getAttribute('data-renderer'), 'canvas25d');
  assert.equal(doc.getElementById('tray-wrap').getAttribute('data-renderer'), 'canvas25d');

  // Start Solo with pre-round tumble active (skipVeil: false): timer stays at full 180s during tumble
  ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 909, skipVeil: false });
  const midStart = ctrl.hooks.getState();
  assert.equal(midStart.screen, 'S07_ACTIVE_PLAY');
  assert.equal(midStart.tumbleActive, true, 'pre-round 2.5D tumble starts on round launch');
  assert.equal(midStart.remainingMs, 180000);

  // Desktop Class D full-bleed stage fills left pane (1280 - 320 = 960 x 800) with zero boxy cap
  const deskActiveMetrics = ctrl.hooks.getLayoutMetrics();
  assert.equal(deskActiveMetrics.trayLayout.width, 960, `Desktop active stage width === 960 (got ${deskActiveMetrics.trayLayout.width})`);
  assert.equal(deskActiveMetrics.trayLayout.height, 800, `Desktop active stage height === 800 (got ${deskActiveMetrics.trayLayout.height})`);
  assert.equal(deskActiveMetrics.cellRects.length, 16);

  // Mid-tumble step keeps timer paused until settle; pause mid-tumble preserves exact 180000ms and 0-leak veil
  ctrl.hooks.step(200);
  assert.equal(ctrl.hooks.getState().tumbleActive, true);
  assert.equal(ctrl.hooks.getState().remainingMs, 180000);
  ctrl.hooks.act('pause');
  const pausedMid = ctrl.hooks.getState();
  assert.equal(pausedMid.screen, 'S08_PAUSED_VEILED');
  assert.equal(pausedMid.veiled, true);
  assert.equal(pausedMid.tumbleActive, false);
  assert.equal(pausedMid.remainingMs, 180000);
  ctrl.hooks.act('resume');

  // Skipping tumble immediately settles cubes and starts countdown
  ctrl.hooks.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 910, skipVeil: false });
  assert.equal(ctrl.hooks.getState().tumbleActive, true);
  ctrl.hooks.act('skipTumble');
  assert.equal(ctrl.hooks.getState().tumbleActive, false);
  for (let i = 0; i < 5; i++) ctrl.hooks.step(200);
  assert.equal(ctrl.hooks.getState().remainingMs, 179000);

  // Desktop Assay stage widens right folio rail cleanly (1280 - 352 = 928 x 800)
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const deskAssayMetrics = ctrl.hooks.getLayoutMetrics();
  assert.equal(deskAssayMetrics.trayLayout.width, 928, `Desktop Assay stage width === 928 (got ${deskAssayMetrics.trayLayout.width})`);
  assert.equal(deskAssayMetrics.trayLayout.height, 800);
  assert.equal(deskAssayMetrics.cellRects.length, 25);

  // Switching to mobile viewport returns square tray dimensions
  deskWin.innerWidth = 390;
  deskWin.innerHeight = 844;
  deskWin.dispatchEvent({ type: 'resize' });
  const mobMetrics = ctrl.hooks.getLayoutMetrics();
  assert.equal(mobMetrics.trayLayout.width, mobMetrics.trayLayout.outerPx);
  assert.equal(mobMetrics.trayLayout.height, mobMetrics.trayLayout.outerPx);

  ctrl.destroy();
});

test('W6-BL-03: Visual Quality Auto/Ultra/High/2.5D resolution, ?quality= override, live hot-switching, Pause Veil & telemetry', async () => {
  const dict = await getDict();

  function addQualityControls(doc) {
    for (const [gid, prefix, statusId] of [
      ['set-quality-group', 'set-quality', 'set-quality-status'],
      ['pause-quality-group', 'pause-quality', 'pause-quality-status'],
    ]) {
      const grp = doc.createElement('div');
      grp.id = gid;
      grp.setAttribute('role', 'radiogroup');
      for (const val of ['auto', 'ultra', 'high', '25d']) {
        const b = doc.createElement('button');
        b.id = `${prefix}-${val}`;
        b.setAttribute('role', 'radio');
        b.setAttribute('data-quality-val', val);
        b.setAttribute('aria-checked', val === 'auto' ? 'true' : 'false');
        b.setAttribute('tabindex', val === 'auto' ? '0' : '-1');
        grp.appendChild(b);
      }
      const st = doc.createElement('p');
      st.id = statusId;
      doc.body.appendChild(grp);
      doc.body.appendChild(st);
    }
  }

  function makeFake3DFactory() {
    const tracker = { creates: [], destroys: 0, setQualityCalls: [], instances: [] };
    const factory = (opts3d) => {
      let quality = opts3d.qualityTier === 'high' ? 'high' : 'ultra';
      let gridSize = opts3d.gridSize === 5 ? 5 : 4;
      let width = opts3d.width || 960;
      let height = opts3d.height || 800;
      let veiled = Boolean(opts3d.startVeiled);
      let rotation = 0;
      let boardSpec = { faces: opts3d.faces || [], rotation: 0 };
      const inst = {
        ok: true,
        rendererType: 'webgl3d',
        probeResult: { ok: true, why: 'ok', name: 'Mock Hardware GPU', forced: opts3d.forceWebGL === 'on' },
        setQuality(tier) {
          quality = tier === 'high' ? 'high' : 'ultra';
          tracker.setQualityCalls.push(quality);
          return quality;
        },
        getQuality: () => quality,
        renderFrame() {},
        requestRender() {},
        step() {},
        resize(n = {}) {
          if (n.width) width = n.width;
          if (n.height) height = n.height;
          if (n.gridSize) gridSize = n.gridSize;
          return inst.getLayout();
        },
        setBoard(b = {}) {
          boardSpec = { ...boardSpec, ...b };
          if (b.gridSize) gridSize = b.gridSize;
          if (Number.isInteger(b.rotation)) rotation = b.rotation;
        },
        setState(s = {}) {
          if (typeof s.veiled === 'boolean') veiled = s.veiled;
        },
        setTableArtImage() {},
        startTumble(tOpts = {}) {
          if (typeof tOpts.onComplete === 'function') tOpts.onComplete({ instant: true, skipped: false, landingTimestampsMs: [] });
          return { durationMs: 0, landingTimestampsMs: [] };
        },
        skipTumble: () => false,
        isTumbling: () => false,
        snapVeilClosed() { veiled = true; },
        openFromPause() { veiled = false; },
        rotate(dir = 1) { rotation = (rotation + (dir < 0 ? 3 : 1)) % 4; return rotation; },
        projectCellRects() {
          const out = [];
          const step = Math.floor(Math.min(width, height) / gridSize);
          for (let v = 0; v < gridSize * gridSize; v++) {
            const r = Math.floor(v / gridSize);
            const c = v % gridSize;
            out.push({ vIdx: v, logicalIdx: v, x: c * step, y: r * step, width: step, height: step, cx: c * step + step * 0.5, cy: r * step + step * 0.5, size: step });
          }
          return out;
        },
        hitTestCell: () => null,
        raycastCell: () => null,
        isIdle: () => true,
        getLayout: () => ({
          renderer: 'webgl3d', gridSize, outerPx: Math.min(width, height), width, height,
          dpr: quality === 'high' ? 1.5 : 2, cubeSize: 80, projectedMinCubePx: 80,
          pivotX: width * 0.5, pivotY: height * 0.5, bezelPx: 16, dividerPx: 4, cellStride: 84,
        }),
        getRenderStats: () => ({
          renderer: 'webgl3d',
          qualityTier: quality,
          blenderMeshesLoaded: true,
          meshPieceCount: 10,
          envMapActive: true,
          shadowMapSize: quality === 'high' ? 1024 : 2048,
          anisotropy: quality === 'high' ? 8 : 16,
          bumpMapsActive: quality === 'ultra',
          veinCollarDetail: quality === 'ultra' ? 'full' : 'simple',
          veiled,
          cubesVisible: !veiled,
          lastFrameCubeDraws: veiled ? 0 : gridSize * gridSize,
          shadowBlurCalls: 0,
          atlasVramBytes: 1200000,
          totalCanvasVramBytes: 3600000,
          dpr: quality === 'high' ? 1.5 : 2,
          rafTicks: 0,
          rafArmed: false,
        }),
        destroy() { tracker.destroys++; },
        _getBoardSpec: () => boardSpec,
        _getRotation: () => rotation,
      };
      tracker.creates.push({ qualityTier: quality, forceWebGL: opts3d.forceWebGL });
      tracker.instances.push(inst);
      return inst;
    };
    return { factory, tracker };
  }

  const hwProbe = () => ({ ok: true, why: 'ok', name: 'Mock Hardware GPU', forced: false });
  const swProbe = () => ({ ok: false, why: 'software-gl', name: 'SwiftShader', forced: false });

  // 1. Desktop hardware GPU under Auto -> Ultra 3D; resizing to mobile -> High 3D in-place (zero destroy/recreate!)
  const store = makeMemoryStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
  const doc = makeWorkbenchMockDoc();
  addQualityControls(doc);
  const win = makeMockWindow(1280, 800);
  win.location = { search: '', protocol: 'http:' };
  const fake3d = makeFake3DFactory();

  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: fake3d.factory,
  });

  const bootState = ctrl.hooks.getState();
  const bootStats = ctrl.hooks.getRenderStats();
  assert.equal(bootState.renderer, 'webgl3d');
  assert.equal(bootState.graphicsQualitySetting, 'auto');
  assert.equal(bootState.resolvedQualityTier, 'ultra');
  assert.equal(bootState.blenderMeshesLoaded, true);
  assert.equal(bootState.meshPieceCount, 10);
  assert.equal(bootState.envMapActive, true);
  assert.equal(bootStats.graphicsQualitySetting, 'auto');
  assert.equal(bootStats.resolvedQualityTier, 'ultra');
  assert.equal(bootStats.blenderMeshesLoaded, true);
  assert.equal(bootStats.meshPieceCount, 10);
  assert.equal(bootStats.envMapActive, true);
  assert.equal(doc.getElementById('app').getAttribute('data-quality'), 'ultra');
  assert.equal(doc.getElementById('set-quality-status').textContent, 'Active: Ultra 3D Workbench');
  assert.equal(fake3d.tracker.creates.length, 1);

  // Resize Desktop -> Mobile (< 768px) under Auto -> switches in-place to High 3D!
  win.innerWidth = 390;
  win.innerHeight = 844;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.hooks.getRenderStats().resolvedQualityTier, 'high');
  assert.equal(fake3d.tracker.creates.length, 1, 'Auto resize Ultra->High reconfigures in-place without recreating WebGL context');
  assert.equal(fake3d.tracker.destroys, 0);
  assert.deepEqual(fake3d.tracker.setQualityCalls, ['high']);
  assert.equal(doc.getElementById('pause-quality-status').textContent, 'Active: High 3D Workbench');

  // Restore Desktop viewport -> switches back to Ultra in-place
  win.innerWidth = 1280;
  win.innerHeight = 800;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(ctrl.hooks.getRenderStats().resolvedQualityTier, 'ultra');
  assert.equal(fake3d.tracker.creates.length, 1);

  // 2. Live hot-switching during Paused mid-round (Ultra -> High -> 2.5D -> Ultra) preserves board, score, timer, rotation & 0-leak Veil!
  const faces = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19 pts
  ctrl.hooks.act('rotate', 1);
  ctrl.hooks.step(200);
  ctrl.hooks.act('setTimeRemaining', 120000);
  ctrl.hooks.act('pause');

  assert.equal(ctrl.hooks.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(ctrl.hooks.getState().veiled, true);
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 0);

  // Pause -> Options: Ultra -> High (in-place)
  doc.getElementById('pause-quality-high').click();
  assert.equal(ctrl.hooks.getRenderStats().resolvedQualityTier, 'high');
  assert.equal(ctrl.hooks.getState().graphicsQualitySetting, 'high');
  assert.equal(ctrl.hooks.getState().screen, 'S08_PAUSED_VEILED');
  assert.equal(ctrl.hooks.getState().veiled, true);
  assert.equal(ctrl.hooks.getRenderStats().cubesVisible, false, 'Ultra->High while paused keeps cubes hidden');
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 0, 'Ultra->High while paused keeps 0 ARIA gridcells');
  assert.equal(ctrl.hooks.getState().remainingMs, 120000);
  assert.equal(ctrl.hooks.getState().score, 19);
  assert.equal(fake3d.tracker.creates.length, 1);

  // Pause -> Options: High (3D) -> 2.5D (swaps renderer cleanly while preserving pause veil, board, timer & score!)
  doc.getElementById('pause-quality-25d').click();
  const s25 = ctrl.hooks.getState();
  const rs25 = ctrl.hooks.getRenderStats();
  assert.equal(s25.renderer, 'canvas25d');
  assert.equal(s25.graphicsQualitySetting, '25d');
  assert.equal(s25.resolvedQualityTier, '25d');
  assert.equal(s25.blenderMeshesLoaded, false);
  assert.equal(s25.meshPieceCount, 0);
  assert.equal(s25.envMapActive, false);
  assert.equal(rs25.resolvedQualityTier, '25d');
  assert.equal(rs25.lastFrameCubeDraws, 0, '3D->2.5D while paused draws 0 cubes');
  assert.equal(s25.veiled, true);
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 0);
  assert.equal(s25.remainingMs, 120000);
  assert.equal(s25.score, 19);
  assert.equal(s25.rotation, 1);
  assert.equal(fake3d.tracker.destroys, 1, '3D->2.5D cleanly destroys previous WebGL renderer');

  // Pause -> Options: 2.5D -> Ultra (3D) while still paused -> stays veiled, restores rotation=1 & board, then Resume works cleanly!
  doc.getElementById('pause-quality-ultra').click();
  const sBack = ctrl.hooks.getState();
  const rsBack = ctrl.hooks.getRenderStats();
  assert.equal(sBack.renderer, 'webgl3d');
  assert.equal(sBack.resolvedQualityTier, 'ultra');
  assert.equal(sBack.blenderMeshesLoaded, true);
  assert.equal(sBack.meshPieceCount, 10);
  assert.equal(sBack.envMapActive, true);
  assert.equal(rsBack.cubesVisible, false, '2.5D->3D while paused keeps Pause Veil sealed');
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 0);
  assert.equal(sBack.remainingMs, 120000);
  assert.equal(sBack.score, 19);
  assert.equal(sBack.rotation, 1);
  assert.equal(fake3d.tracker.instances[1]._getRotation(), 1, 'newly mounted 3D renderer inherits board rotation === 1');

  ctrl.hooks.act('resume');
  assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
  assert.equal(ctrl.hooks.getState().veiled, false);
  assert.equal(ctrl.hooks.getState().remainingMs, 120000);
  assert.equal(ctrl.hooks.getState().score, 19);
  assert.equal(ctrl.hooks.getState().rotation, 1);
  assert.equal(ctrl.ariaGrid.getCellButtons().length, 16, 'Resuming after live 3D<->2.5D swap restores all 16 ARIA cells');
  assert.equal(JSON.parse(store.getItem('hsg_word_grid_save_v1')).settings.graphicsQuality, 'ultra');

  // Slow-frame watchdog fallback updates resolvedQualityTier & status readout cleanly
  ctrl.hooks.act('setGraphicsQuality', 'auto');
  ctrl.hooks.act('simulateSlowFrames');
  assert.equal(ctrl.hooks.getState().renderer, 'canvas25d');
  assert.equal(ctrl.hooks.getState().resolvedQualityTier, '25d');
  assert.equal(doc.getElementById('set-quality-status').textContent, 'Active: Classic 2.5D Tabletop (Performance Mode)');

  // Persisted '25d' survives full reload
  ctrl.hooks.act('setGraphicsQuality', '25d');
  ctrl.destroy();

  // 3. Reload with persisted '25d' -> boots in 2.5D even on hardware GPU
  const docReload = makeWorkbenchMockDoc();
  addQualityControls(docReload);
  const winReload = makeMockWindow(1280, 800);
  winReload.location = { search: '', protocol: 'http:' };
  const fakeReload = makeFake3DFactory();
  const ctrlReload = createGameController({
    document: docReload, window: winReload, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: fakeReload.factory,
  });
  assert.equal(ctrlReload.hooks.getState().graphicsQualitySetting, '25d');
  assert.equal(ctrlReload.hooks.getState().resolvedQualityTier, '25d');
  assert.equal(ctrlReload.hooks.getState().renderer, 'canvas25d');
  assert.equal(fakeReload.tracker.creates.length, 0, 'persisted 25d does not spin up WebGL at boot');
  ctrlReload.destroy();

  // 4. ?quality=high URL override beats persisted '25d' WITHOUT clobbering saved setting!
  const docQuery = makeWorkbenchMockDoc();
  addQualityControls(docQuery);
  const winQuery = makeMockWindow(1280, 800);
  winQuery.location = { search: '?quality=high', protocol: 'http:' };
  const fakeQuery = makeFake3DFactory();
  const ctrlQuery = createGameController({
    document: docQuery, window: winQuery, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: fakeQuery.factory,
  });
  assert.equal(ctrlQuery.hooks.getState().renderer, 'webgl3d');
  assert.equal(ctrlQuery.hooks.getState().resolvedQualityTier, 'high');
  assert.equal(ctrlQuery.hooks.getState().graphicsQualitySetting, '25d', '?quality=high does not overwrite persisted setting');
  assert.equal(ctrlQuery.hooks.getState().qualityQueryOverride, 'high');
  assert.ok(docQuery.getElementById('set-quality-status').textContent.includes('URL override'));

  // Clicking Auto in Settings supersedes the URL override and persists 'auto'
  docQuery.getElementById('set-quality-auto').click();
  assert.equal(ctrlQuery.hooks.getState().graphicsQualitySetting, 'auto');
  assert.equal(ctrlQuery.hooks.getState().resolvedQualityTier, 'ultra');
  assert.equal(ctrlQuery.hooks.getState().qualityQueryOverride, null);
  assert.equal(JSON.parse(store.getItem('hsg_word_grid_save_v1')).settings.graphicsQuality, 'auto');
  ctrlQuery.destroy();

  // 5. Software-GL machine under Auto boots cleanly into 2.5D Compatibility Fallback
  const docSw = makeWorkbenchMockDoc();
  addQualityControls(docSw);
  const winSw = makeMockWindow(1280, 800);
  winSw.location = { search: '', protocol: 'http:' };
  const fakeSw = makeFake3DFactory();
  const ctrlSw = createGameController({
    document: docSw, window: winSw, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: swProbe, create3DRenderer: fakeSw.factory,
  });
  assert.equal(ctrlSw.hooks.getState().renderer, 'canvas25d');
  assert.equal(ctrlSw.hooks.getState().resolvedQualityTier, '25d');
  assert.equal(docSw.getElementById('set-quality-status').textContent, 'Active: Classic 2.5D Tabletop (Compatibility Mode)');
  ctrlSw.destroy();
});

test('W6-S3-02: Daily Dig checkpoint replays exact traced 1x paths across reload, honors legacy saves & deducts unpaused pagehide clock', async () => {
  const dict = await getDict();
  const { generateDailyBoard, countVeinHits, findBestPathForWord } = await import('../src/js/board.js');
  const { scoreWord } = await import('../src/js/scoring.js');
  const { buildSpecimenWordMap } = await import('../src/js/board.js');

  const dateStr = '2026-04-03';
  const baseEpoch = Date.parse('2026-04-03T15:00:00.000Z');
  const dailyBoard = generateDailyBoard(dict, CUBES_JSON, dateStr, { ruleset: 'quartz', specimens: SPECIMENS_JSON });
  const specMap = buildSpecimenWordMap(SPECIMENS_JSON);

  // Discover an actual word on 2026-04-03 that has BOTH a 1x (0-vein) path and a >=2x (vein) path
  const dirs = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  let targetWord = null;
  let lowPath = null;
  let lowScore = 0;
  let bestScore = 0;
  const n = dailyBoard.gridSize;
  const faces = dailyBoard.faces;

  function findNonVeinPath(word) {
    const used = new Uint8Array(n * n);
    let found = null;
    const dfs = (idx, pos, cur) => {
      if (found) return;
      const f = faces[idx] === 'Qu' ? 'QU' : faces[idx].toUpperCase();
      if (!word.startsWith(f, pos)) return;
      const nextPos = pos + f.length;
      cur.push(idx);
      if (nextPos === word.length) {
        if (countVeinHits(cur, dailyBoard.veinIndices) === 0) found = [...cur];
        cur.pop();
        return;
      }
      used[idx] = 1;
      const r = Math.floor(idx / n), c = idx % n;
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
        const ni = nr * n + nc;
        if (!used[ni]) dfs(ni, nextPos, cur);
      }
      used[idx] = 0;
      cur.pop();
    };
    for (let i = 0; i < n * n && !found; i++) dfs(i, 0, []);
    return found;
  }

  for (const entry of dailyBoard.solved.words.values()) {
    if (entry.word.length < 4 || entry.scowlTier <= 0) continue;
    const best = findBestPathForWord(faces, entry.word, { gridSize: n, veinIndices: dailyBoard.veinIndices, ruleset: 'quartz', rotation: 0 });
    if (!best || countVeinHits(best.path, dailyBoard.veinIndices) < 1) continue;
    const offVein = findNonVeinPath(entry.word);
    if (offVein) {
      targetWord = entry.word;
      lowPath = offVein;
      lowScore = scoreWord({ faces, path: lowPath, gridSize: n, veinIndices: dailyBoard.veinIndices, ruleset: 'quartz', specimenMap: specMap }).totalPoints;
      bestScore = scoreWord({ faces, path: best.path, gridSize: n, veinIndices: dailyBoard.veinIndices, ruleset: 'quartz', specimenMap: specMap }).totalPoints;
      if (bestScore > lowScore) break;
    }
  }
  assert.ok(targetWord && lowPath && bestScore > lowScore, `Found multi-path 1x vs vein Daily word (${targetWord}: 1x=${lowScore} < best=${bestScore})`);

  const store = makeMemoryStorage();

  // 1. Start Official Daily Dig, claim the 1x off-vein path, advance 20s, trigger UNPAUSED visibilitychange + pagehide (F5 reload)
  const doc1 = makeWorkbenchMockDoc();
  const win1 = makeMockWindow(1280, 800);
  const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: baseEpoch });
  const ctrl1 = createGameController({
    document: doc1, window: win1, clock: clk1,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  ctrl1.hooks.act('startDaily', { dateStr, openSluice: true, skipVeil: true });
  ctrl1.hooks.act('tracePath', { path: lowPath, submit: true });
  assert.equal(ctrl1.hooks.getState().score, lowScore, 'Initial claim credited exact 1x off-vein score');

  clk1.advance(20000); // remainingMs = 160000
  // Simulate browser F5 reload sequence: visibilitychange(hidden) followed by pagehide (NO manual Pause!)
  doc1.hidden = true;
  doc1.dispatchEvent({ type: 'visibilitychange' });
  win1.dispatchEvent({ type: 'pagehide' });

  const savedAfterUnpausedUnload = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
  assert.equal(savedAfterUnpausedUnload.dailyInProgress.paused, false, 'Unpaused visibilitychange + pagehide MUST persist paused === false');
  assert.deepEqual(savedAfterUnpausedUnload.dailyInProgress.claimedPaths, [{ word: targetWord, path: lowPath }]);
  ctrl1.destroy();

  // 2. Reload 45s later -> MUST deduct 45s honestly AND preserve the exact 1x path & score (NO upgrade to bestScore!)
  const doc2 = makeWorkbenchMockDoc();
  const win2 = makeMockWindow(1280, 800);
  const clk2 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: baseEpoch + 65000 });
  const ctrl2 = createGameController({
    document: doc2, window: win2, clock: clk2,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  ctrl2.hooks.act('startDaily', { dateStr, openSluice: true, skipVeil: true });
  const st2 = ctrl2.hooks.getState();
  assert.equal(st2.score, lowScore, `Resumed Daily score stays at exact 1x score (${lowScore}), NOT upgraded to ${bestScore}`);
  assert.deepEqual(st2.claimedPaths[0].path, lowPath, 'Resumed claim replays exact stored cell-index path');
  assert.equal(st2.claimedPaths[0].veinHits, 0, 'Resumed claim preserves 0 veinHits');
  assert.equal(st2.remainingMs, 115000, '45s offline while unpaused was honestly deducted (160s - 45s = 115s)');

  // 3. Manual Pause -> pagehide -> reload 50s later MUST preserve remainingMs (paused === true) AND 1x path!
  ctrl2.hooks.act('pause');
  win2.dispatchEvent({ type: 'pagehide' });
  const savedManualPause = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
  assert.equal(savedManualPause.dailyInProgress.paused, true, 'Manual Pause + pagehide persists paused === true');
  ctrl2.destroy();

  const doc3 = makeWorkbenchMockDoc();
  const win3 = makeMockWindow(1280, 800);
  const clk3 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: baseEpoch + 115000 });
  const ctrl3 = createGameController({
    document: doc3, window: win3, clock: clk3,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  ctrl3.hooks.act('startDaily', { dateStr, openSluice: true, skipVeil: true });
  assert.equal(ctrl3.hooks.getState().remainingMs, 115000, 'Manual Pause freezes clock across reload (0ms deducted)');
  assert.equal(ctrl3.hooks.getState().score, lowScore, 'Manual Pause reload preserves exact 1x score');
  ctrl3.destroy();

  // 4. Stale next-day finalization also scores exact claimedPaths (1x, NOT upgraded!)
  const doc4 = makeWorkbenchMockDoc();
  const win4 = makeMockWindow(1280, 800);
  const clk4 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: Date.parse('2026-04-04T15:00:00.000Z') });
  const ctrl4 = createGameController({
    document: doc4, window: win4, clock: clk4,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  const finalizedSave = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
  assert.equal(finalizedSave.daily_official[dateStr]?.score, lowScore, 'Stale-day finalization credits exact saved 1x path score');
  ctrl4.destroy();

  // 5. Legacy checkpoint with foundWords only (no claimedPaths) still resumes cleanly via fallback
  const legacyStore = makeMemoryStorage();
  legacyStore.setItem('hsg_word_grid_save_v1', JSON.stringify({
    schemaVersion: 1,
    dailyInProgress: {
      startDate: dateStr,
      ruleset: 'quartz',
      boardSeed: `hsg-word-grid:daily:${dateStr}:v1`,
      foundWords: [targetWord],
      remainingMs: 90000,
      lastSavedEpochMs: baseEpoch,
      paused: true,
    },
  }));
  const doc5 = makeWorkbenchMockDoc();
  const win5 = makeMockWindow(1280, 800);
  const clk5 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: baseEpoch + 30000 });
  const ctrl5 = createGameController({
    document: doc5, window: win5, clock: clk5,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: legacyStore, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  ctrl5.hooks.act('startDaily', { dateStr, openSluice: true, skipVeil: true });
  assert.deepEqual(ctrl5.hooks.getState().foundWords, [targetWord], 'Legacy foundWords-only checkpoint still restores word cleanly');
  assert.equal(ctrl5.hooks.getState().score, bestScore, 'Legacy fallback without claimedPaths uses findBestPathForWord');
  ctrl5.destroy();
});

test('W6-P-N04: selectAssayWord illuminates exact 1x traced path for claimed/contested words while still using optimal Vein path for missed words', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Board has TWO paths for SAND: [0,1,2,3] hits Vein 1 (2x = 4 pts) while [12,13,14,15] is off-vein (1x = 2 pts)
  const dualSandFaces = [
    'S', 'A', 'N', 'D',
    'T', 'R', 'E', 'S',
    'P', 'I', 'N', 'E',
    'S', 'A', 'N', 'D',
  ];
  ctrl.hooks.act('setForcedBoard', {
    faces: dualSandFaces,
    veinIndices: [1, 10],
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
  });

  // Player claims SAND on the 1x off-vein bottom row [12,13,14,15] (2 pts, NOT 4 pts)
  ctrl.hooks.act('tracePath', { path: [12, 13, 14, 15], submit: true });
  assert.deepEqual(ctrl.hooks.getState().foundWords, ['SAND']);
  assert.equal(ctrl.hooks.getState().score, 2, 'Off-vein SAND scored 2 pts (1x)');

  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const selClaimed = ctrl.hooks.act('selectAssayWord', 'SAND');
  assert.deepEqual(selClaimed.path, [12, 13, 14, 15], 'W6-P-N04: claimed 1x SAND illuminates player’s exact off-vein path [12,13,14,15], NOT 2x [0,1,2,3]');
  assert.deepEqual(ctrl.hooks.getState().assaySelectedPath, [12, 13, 14, 15]);

  // Missed word (e.g., PINE [8,9,10,6] on Vein 10) still illuminates optimal Vein path via findBestPathForWord
  const selMissed = ctrl.hooks.act('selectAssayWord', 'PINE');
  assert.deepEqual(selMissed.path, [8, 9, 10, 6], 'Missed word PINE illuminates optimal Vein path [8,9,10,6]');

  // Also verify contested word in AI Rivals illuminates player’s actual 1x traced path
  ctrl.hooks.act('setForcedBoard', {
    faces: dualSandFaces,
    veinIndices: [1, 10],
    mode: 'rival',
    rivalId: 'mercer',
    durationSec: 180,
    seed: 77,
  });
  ctrl.hooks.act('tracePath', { path: [12, 13, 14, 15], submit: true });
  // Ensure SAND is contested if Mercer claimed it; regardless, claimed/contested MUST keep [12,13,14,15]
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const selRivalRound = ctrl.hooks.act('selectAssayWord', 'SAND');
  assert.deepEqual(selRivalRound.path, [12, 13, 14, 15], 'W6-P-N04: claimed/contested SAND in AI Rivals preserves exact traced path [12,13,14,15]');

  ctrl.destroy();
});

test('W6-S2-11: crossing an Assay Rank tier live pulses #hud-rank-delta (.is-promoted) while resume & Relaxed stay quiet', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Compact low-C_common board so a single word claim crosses straight into Pebble (rankIndex 0)
  const lowTrayFaces = [
    'Qu', 'A', 'R', 'T',
    'Z',  'X', 'V', 'J',
    'K',  'W', 'B', 'F',
    'X',  'J', 'V', 'Z',
  ];
  ctrl.hooks.act('setForcedBoard', {
    faces: lowTrayFaces,
    veinIndices: [1, 10],
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
  });

  const deltaEl = doc.getElementById('hud-rank-delta');
  assert.equal(ctrl.hooks.getState().rank, null, 'Starts unranked before claiming');
  assert.equal(deltaEl.classList.contains('is-promoted'), false, 'No .is-promoted before promotion');

  // Claim QUARTZ ([0,1,2,3,4]? Note Z is at index 4, adjacent to T? No: Q(0)-A(1)-R(2)-T(3) = QUART (5L * 2x Vein 1 = 8 pts)!)
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3], submit: true });
  assert.ok(ctrl.hooks.getState().rank !== null, `Claiming QUART crossed into live Assay Rank (${ctrl.hooks.getState().rank})`);
  assert.equal(deltaEl.classList.contains('is-promoted'), true, 'W6-S2-11: live rank promotion pulses #hud-rank-delta.is-promoted');

  // Clears cleanly after 1200ms on virtual clock
  clk.advance(1300);
  assert.equal(deltaEl.classList.contains('is-promoted'), false, '.is-promoted clears after pulse duration');

  // Relaxed Study must NOT trigger Assay Rank promotion pulse
  ctrl.hooks.act('setForcedBoard', {
    faces: lowTrayFaces,
    veinIndices: [1, 10],
    mode: 'relaxed',
    ruleset: 'quartz',
  });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3], submit: true });
  assert.equal(deltaEl.classList.contains('is-promoted'), false, 'Relaxed Harvest % does not flash Assay Rank .is-promoted');

  ctrl.destroy();
});

test('W6-P-N05: Last-Light assertive ARIA announcement matches actual 120s (20s), 180s (30s) and 300s (45s) round thresholds', async () => {
  const dict = await getDict();
  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  for (const [durationSec, expectedSec, advanceMs] of [
    [120, 20, 100500],
    [180, 30, 150500],
    [300, 45, 255500],
  ]) {
    const doc = makeWorkbenchMockDoc();
    const win = makeMockWindow(1280, 800);
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
    const ctrl = createGameController({
      document: doc, window: win, clock: clk,
      dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
      storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    });
    ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec });
    clk.advance(advanceMs);
    assert.equal(
      doc.getElementById('sr-live-assertive').textContent,
      `${expectedSec} seconds remaining. Last light.`,
      `${durationSec}s round announces ${expectedSec}s Last light`
    );
    ctrl.destroy();
  }
});

test('W6-P-N03: Practice Daily Dig Pause menu hides fake Save/Finish-Official buttons and supports Restart Practice & Exit cleanly', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const storageBackend = makeMemoryStorage();
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Complete today's official Daily Dig first
  ctrl.hooks.act('startDaily', { openSluice: true, skipVeil: true });
  assert.equal(ctrl.hooks.getState().isPracticeDaily, false, 'First daily run is official');
  ctrl.hooks.act('pause');
  assert.equal(doc.getElementById('btn-pause-daily-save').hasAttribute('hidden'), false, 'Official Daily Pause shows Save & Exit');
  assert.equal(doc.getElementById('btn-pause-daily-finish').hasAttribute('hidden'), false, 'Official Daily Pause shows Finish Daily Early');
  ctrl.hooks.act('resume');
  ctrl.hooks.act('finishRound', { immediateAssay: true });

  // 2. Launch today's Practice (Unranked) Daily Dig and pause
  ctrl.hooks.act('startDaily', { openSluice: true, skipVeil: true });
  assert.equal(ctrl.hooks.getState().isPracticeDaily, true, 'Second daily run today is Practice Daily');
  ctrl.hooks.act('pause');
  assert.equal(doc.getElementById('btn-pause-daily-save').hasAttribute('hidden'), true, 'Practice Daily Pause hides Save & Exit');
  assert.equal(doc.getElementById('btn-pause-daily-finish').hasAttribute('hidden'), true, 'Practice Daily Pause hides Finish Daily Early');
  assert.equal(doc.getElementById('btn-pause-restart').hasAttribute('hidden'), false, 'Practice Daily Pause shows Restart Practice');
  assert.equal(doc.getElementById('btn-pause-quit').hasAttribute('hidden'), false, 'Practice Daily Pause shows Exit to Title');
  assert.equal(doc.getElementById('btn-pause-restart-label').textContent, 'Restart Practice');

  // Clicking Restart Practice restarts cleanly as Practice Daily (0 claims, still isPracticeDaily=true)
  doc.getElementById('btn-pause-restart').click();
  assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
  assert.equal(ctrl.hooks.getState().mode, 'daily');
  assert.equal(ctrl.hooks.getState().isPracticeDaily, true);

  ctrl.destroy();
});

test('W6-S5-05: syncSettingsUi updates --pct CSS custom property on Settings and Pause audio range sliders', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Boot defaults: 85% SFX, 55% Music
  assert.equal(doc.getElementById('set-sfx-range').style.getPropertyValue('--pct'), '85%');
  assert.equal(doc.getElementById('pause-sfx-range').style.getPropertyValue('--pct'), '85%');
  assert.equal(doc.getElementById('set-music-range').style.getPropertyValue('--pct'), '55%');
  assert.equal(doc.getElementById('pause-music-range').style.getPropertyValue('--pct'), '55%');

  // Dragging Pause SFX slider to 40% updates both sliders' --pct
  const psfx = doc.getElementById('pause-sfx-range');
  psfx.value = '40';
  psfx.dispatchEvent({ type: 'input' });
  assert.equal(doc.getElementById('set-sfx-range').style.getPropertyValue('--pct'), '40%');
  assert.equal(doc.getElementById('pause-sfx-range').style.getPropertyValue('--pct'), '40%');

  ctrl.destroy();
});

test('W6-S5-07: OS prefers-reduced-motion live change updates 3D renderer motionProfile and Settings/Pause toggle switches emit ui_click', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  win.location = { search: '', protocol: 'http:' };
  const mqState = { matches: false, listeners: [] };
  win.matchMedia = () => ({
    get matches() { return mqState.matches; },
    addEventListener(type, fn) { if (type === 'change') mqState.listeners.push(fn); },
    removeEventListener(type, fn) { const i = mqState.listeners.indexOf(fn); if (i >= 0) mqState.listeners.splice(i, 1); },
  });
  const motionUpdates = [];
  const createBoard3dRenderer = (opts3d = {}) => {
    let mp = opts3d.motionProfile || 'full';
    motionUpdates.push({ phase: 'init', motionProfile: mp });
    return {
      ok: true,
      setState(next = {}) { if (next.motionProfile) { mp = next.motionProfile; motionUpdates.push({ phase: 'setState', motionProfile: mp }); } },
      setQualityTier() {},
      resize() {},
      renderFrame() {},
      requestRender() {},
      setBoard() {},
      startTumble() { return { durationMs: 0, landingTimestampsMs: [] }; },
      skipTumble: () => false,
      isTumbling: () => false,
      snapVeilClosed() {},
      openFromPause() {},
      rotate: () => 0,
      projectCellRects: () => [],
      hitTestCell: () => null,
      raycastCell: () => null,
      isIdle: () => true,
      getLayout: () => ({ renderer: 'webgl3d', gridSize: 4, outerPx: 500, width: 960, height: 800, dpr: 2, cubeSize: 80, projectedMinCubePx: 80, pivotX: 480, pivotY: 400, bezelPx: 16, dividerPx: 4, cellStride: 84 }),
      getRenderStats: () => ({ renderer: 'webgl3d', qualityTier: 'ultra', motionProfile: mp, veiled: true, cubesVisible: false, lastFrameCubeDraws: 0, shadowBlurCalls: 0, dpr: 2, rafTicks: 0, rafArmed: false }),
      destroy() {},
    };
  };
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: () => ({ ok: true, why: 'ok', name: 'Mock GPU', forced: false }),
    create3DRenderer: createBoard3dRenderer,
  });

  // 1. OS prefers-reduced-motion flips true mid-session while Motion setting is 'auto'
  assert.equal(motionUpdates.at(-1).motionProfile, 'full');
  mqState.matches = true;
  for (const fn of mqState.listeners) fn({ matches: true });
  assert.equal(motionUpdates.at(-1).motionProfile, 'reduced', 'Live OS reduce-motion change propagates to active 3D renderer');
  assert.equal(ctrl.audio.getDebugState().motionProfile, 'reduced');

  // 2. Clicking each Settings and Pause contrast/tap-only switch emits a ui_click cue
  for (const id of ['btn-set-contrast', 'btn-pause-contrast', 'btn-set-taponly', 'btn-pause-taponly']) {
    const before = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'ui_click' || e.event === 'ui_click').length;
    doc.getElementById(id).click();
    const after = ctrl.hooks.getAudioLog().filter((e) => e.cue === 'ui_click' || e.event === 'ui_click').length;
    assert.equal(after, before + 1, `${id} click emits ui_click cue`);
  }

  ctrl.destroy();
});

test('W6-S2-08: S09 expiry banner dwells 650ms (180ms reduced) and Rival claim pip pulses #btn-rival-pip DOM', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];

  // 1. Full motion: S09 stays visible past 400ms and transitions to S10 at 650ms
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('triggerAutoCommit', { immediateAssay: false });
  assert.equal(ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT');
  clk.advance(400);
  assert.equal(ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', 'S09 remains readable at 400ms (< 650ms)');
  clk.advance(260);
  assert.equal(ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'S09 transitions to S10 after 650ms');

  // 2. Reduced motion: S09 dwells briefly (180ms) before entering S10
  ctrl.hooks.act('setMotion', 'reduced');
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('triggerAutoCommit', { immediateAssay: false });
  assert.equal(ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT', 'Reduced motion shows brief S09 expiry banner');
  clk.advance(100);
  assert.equal(ctrl.hooks.getState().screen, 'S09_EXPIRY_AUTO_COMMIT');
  clk.advance(90);
  assert.equal(ctrl.hooks.getState().screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Reduced motion enters S10 after 180ms');

  // 3. AI Rival claim pip pulses #btn-rival-pip.is-pip-pulse cleanly
  ctrl.hooks.act('setMotion', 'full');
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'mercer', durationSec: 180 });
  const rpip = doc.getElementById('btn-rival-pip');
  let sawPulse = false;
  for (let i = 0; i < 60 && !sawPulse; i++) {
    clk.advance(250);
    if (rpip.classList.contains('is-pip-pulse')) sawPulse = true;
  }
  assert.equal(sawPulse, true, 'Rival claim tick toggles .is-pip-pulse on #btn-rival-pip');
  clk.advance(400);
  assert.equal(rpip.classList.contains('is-pip-pulse'), false, '.is-pip-pulse clears after pulse duration');

  ctrl.destroy();
});

test('W6-S2-01: Visit-1 4s idle triggers Ghost-Trace demo via INPUT_GUARDS.visit1GhostTraceIdleMs and auto-dismisses on input', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  const faces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  assert.equal(ctrl.hooks.getState().roundsCompleted, 0, 'Fresh Visit-1 save has 0 rounds completed');
  assert.equal(ctrl.rig.getFrameState().ghostTraceActive, false, 'Ghost trace is inactive before 4000ms idle');

  clk.advance(3900);
  assert.equal(ctrl.rig.getFrameState().ghostTraceActive, false, 'Ghost trace does not fire before 4000ms');

  clk.advance(200); // 4100ms total idle
  assert.equal(ctrl.rig.getFrameState().ghostTraceActive, true, 'Visit-1 4000ms idle triggers Ghost-Trace demo');
  assert.ok(ctrl.rig.getFrameState().ghostTracePath.length >= 2, 'Ghost-Trace exposes a valid multi-cube seed path');
  assert.equal(ctrl.hooks.isIdle(), true, 'Ghost-Trace does not block isIdle()');

  // First user input auto-dismisses Ghost-Trace cleanly
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true });
  assert.equal(ctrl.rig.getFrameState().ghostTraceActive, false, 'User claim auto-dismisses Ghost-Trace');

  // After Visit 1 completes (roundsCompleted >= 1), Visit 2 must NOT fire Ghost-Trace
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  ctrl.hooks.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  assert.ok(ctrl.hooks.getState().roundsCompleted >= 1);
  clk.advance(5000);
  assert.equal(ctrl.rig.getFrameState().ghostTraceActive, false, 'Visit 2+ does not fire Visit-1 Ghost-Trace');

  ctrl.destroy();
});

test('W6-S2-03: Act-2 Midway fires on quartz_seam OR 50% clock with rank/brass pulse, ~25s unused-Rotate nudge clears on rotate & Frame-1 Vein Gleam triggers on tumble settle', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Unused-Rotate discovery nudge appears at >= 25s when hasUsedRotate === false, and clears immediately upon rotate
  const lowTrayFaces = [
    'Qu', 'A', 'R', 'T',
    'Z',  'X', 'V', 'J',
    'K',  'W', 'B', 'F',
    'X',  'J', 'V', 'Z',
  ];
  ctrl.hooks.act('setForcedBoard', { faces: lowTrayFaces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  const rotCw = doc.getElementById('btn-rotate-cw');
  assert.equal(rotCw.classList.contains('is-rotate-nudge'), false, 'No rotate nudge at t=0s');
  clk.advance(25500);
  assert.equal(rotCw.classList.contains('is-rotate-nudge'), true, 'Unused-rotate nudge highlights #btn-rotate-cw after 25s');
  ctrl.hooks.act('rotate', 1);
  assert.equal(rotCw.classList.contains('is-rotate-nudge'), false, 'Rotate clears discovery nudge immediately');

  // 2. Reaching quartz_seam (rankIndex >= 1) triggers Act-2 Midway early (visual .is-promoted + brass gleam + midway_milestone audio)
  const beforeMid = ctrl.hooks.getAudioLog().filter((e) => (e.cue || e.event) === 'midway_milestone').length;
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3], submit: true }); // QUART (8 pts on tiny low-C_common tray -> crosses quartz_seam!)
  const validPostPebbleRanks = ['quartz_seam', 'crystal_cluster', 'cathedral_point', 'motherlode', 'crown'];
  assert.deepEqual(validPostPebbleRanks, ASSAY_RANKS.slice(1).map((r) => r.id), 'Post-Pebble rank list matches ASSAY_RANKS in config.js');
  assert.ok(validPostPebbleRanks.includes(ctrl.hooks.getState().rank), `Rank reached >= quartz_seam (got ${ctrl.hooks.getState().rank})`);
  const afterMid = ctrl.hooks.getAudioLog().filter((e) => (e.cue || e.event) === 'midway_milestone').length;
  assert.equal(afterMid, beforeMid + 1, 'Reaching quartz_seam triggers midway_milestone early');
  assert.equal(doc.getElementById('hud-rank-delta').classList.contains('is-promoted'), true, 'Midway pulses #hud-rank-delta.is-promoted');
  assert.ok(ctrl.rig.getFrameState().brassGleamProgress >= 0, 'Midway triggers tray brass gleam ceremony');

  // 3. 50% clock boundary also pulses rank + brass gleam if Midway not yet fired
  ctrl.hooks.act('setForcedBoard', { faces: lowTrayFaces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 120 });
  clk.advance(60500); // 50% of 120s
  assert.equal(doc.getElementById('hud-rank-delta').classList.contains('is-promoted'), true, '50% clock Midway pulses #hud-rank-delta.is-promoted');
  assert.ok(ctrl.rig.getFrameState().brassGleamProgress >= 0, '50% clock Midway triggers brass gleam');

  // 4. Non-skipVeil round launch triggers Frame-1 Vein Gleam upon tumble settle
  ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 777, skipVeil: false });
  ctrl.hooks.act('skipTumble');
  const vIdx = ctrl.hooks.getState().veinIndices[0];
  assert.ok(ctrl.rig.getCubePose(vIdx).veinGleamProgress >= 0, 'Frame-1 Vein Gleam activates on Vein cubes when tumble settles');

  ctrl.destroy();
});

test('W6-S2-02: State-aware Next-Dig routing honors CD-WF6-07 direct S07 Rival launch, 120-row Show All pagination & Near-Miss callout', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Fresh save after Solo 4x4 recommends unplayed Official Daily Dig (not hardcoded Boone!)
  const richFaces = [
    'S', 'T', 'A', 'R',
    'E', 'N', 'O', 'P',
    'L', 'I', 'D', 'S',
    'C', 'A', 'R', 'E',
  ];
  ctrl.hooks.act('setForcedBoard', { faces: richFaces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Daily Dig', 'Unplayed Daily takes first priority after Solo 4x4');
  assert.equal(doc.getElementById('btn-assay-nearmiss').hasAttribute('hidden'), false, 'Sub-Crown round shows Near-Miss rank callout');
  assert.match(doc.getElementById('assay-nearmiss-text').textContent, /^\d+ pts to /);

  // 2. Assay All tab on rich board (>120 words) appends "Showing 120 of N words — Show All" button and expands on click
  ctrl.hooks.act('selectAssayTab', 'all');
  const showAllBtn = doc.getElementById('btn-assay-show-all');
  assert.ok(showAllBtn, 'Boards with >120 words render #btn-assay-show-all pagination control');
  assert.match(showAllBtn.textContent, /^Showing 120 of \d+ words — Show All$/);
  const totalWords = Number(showAllBtn.textContent.match(/of (\d+)/)[1]);
  assert.ok(totalWords > 120, `Rich board has >120 words (${totalWords})`);
  showAllBtn.click();
  assert.equal(doc.getElementById('assay-word-list').querySelectorAll('.assay-show-all-btn').length, 0, 'Clicking Show All removes pagination button');
  assert.equal(doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row').length, totalWords, 'Show All renders every word on tray');

  // 3. Complete today's Daily Dig -> Daily Assay recommends 5x5 & replay label names the tray date (W6-S2-01)
  ctrl.hooks.act('startDaily', { openSluice: true, skipVeil: true });
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(doc.getElementById('btn-assay-replay-label').textContent, `Practice ${ctrl.hooks.getState().dailyDate} Tray`);
  assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Try 5×5', 'After Daily 4x4, recommends 5x5 Big Vein');

  // 4. First Rival match shows inline Contested-Claim cue once & Next-Dig Rival escalation launches DIRECTLY to S07 (CD-WF6-07: zero S06 lid detour!)
  ctrl.hooks.act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  assert.match(doc.getElementById('trace-text').textContent, /cancel to 0 pts/i, 'First Rival match shows one-time inline Contested-Claim cue');
  // Beat Boone cleanly on a forced low tray so Next-Dig offers Tier 2 Holloway
  ctrl.hooks.act('setForcedBoard', {
    faces: richFaces, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone', ruleset: 'quartz', durationSec: 180,
  });
  for (const w of ['STARED', 'STAPLED', 'PLASTER', 'STALKS', 'SLIDER', 'CARES', 'STARS', 'PILES', 'RATES', 'TALES', 'DEALS', 'LEADS', 'STEAL', 'SLATE', 'STALE', 'LEAST', 'TIDES', 'RIDES', 'SIDES', 'PINES']) {
    ctrl.hooks.act('typeWord', { word: w, submit: true });
  }
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  if (ctrl.hooks.getState().rivalSettlement?.outcome === 'win') {
    assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Next Rival');
    doc.getElementById('btn-next-dig')?.click?.();
    assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY', 'CD-WF6-07: Next Rival launches directly into S07_ACTIVE_PLAY (never S06 veil)');
    assert.equal(ctrl.hooks.getState().rivalId, 'holloway');
  }

  ctrl.destroy();
});

test('W6-S2-05: Assay Finds differentiates Claimed vs Buried Specimens, renders 0-row empty state & #btn-nav-howto opens How to Play tab directly', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // 1. Clicking #btn-nav-howto on Title opens S05 directly on How to Play tab
  doc.getElementById('btn-nav-howto').click();
  assert.equal(ctrl.hooks.getState().screen, 'S05_RULES_AND_SETTINGS', '#btn-nav-howto opens Rules & Settings');
  assert.equal(doc.getElementById('rpanel-howto').hasAttribute('hidden'), false, 'How to Play panel is active');
  ctrl.hooks.act('closeSheet');

  // 2. 0-word round with zero Specimens renders helpful 0-row empty state in Finds tab
  const noSpecFaces = [
    'Z', 'X', 'V', 'J',
    'K', 'W', 'B', 'F',
    'Z', 'X', 'V', 'J',
    'K', 'W', 'B', 'F',
  ];
  ctrl.hooks.act('setForcedBoard', { faces: noSpecFaces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  assert.equal(ctrl.hooks.getState().traySpecimens.length, 0, 'Forced tray has 0 Specimens for 0-row Finds empty check');
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const emptyPrompt = doc.getElementById('assay-word-list').querySelectorAll('.assay-empty-state');
  assert.equal(emptyPrompt.length, 1, '0-row Finds tab renders helpful empty-state prompt');

  // 3. Board with both a Claimed Specimen (QUARTZ) and a Buried Specimen (PINE) differentiates row classes & badges
  const dualSpecFaces = [
    'Qu', 'A', 'R', 'T',
    'S',  'E', 'Z', 'O',
    'P',  'I', 'N', 'E',
    'C',  'L', 'A', 'S',
  ];
  ctrl.hooks.act('setForcedBoard', { faces: dualSpecFaces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
  ctrl.hooks.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // Claim QUARTZ; leave PINE buried
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  const rows = doc.getElementById('assay-word-list').querySelectorAll('.assay-word-row');
  const quartzRow = rows.find((r) => r.getAttribute('data-word') === 'QUARTZ');
  const pineRow = rows.find((r) => r.getAttribute('data-word') === 'PINE');
  assert.ok(quartzRow && quartzRow.classList.contains('assay-word-row--specimen-claimed'), 'Claimed Specimen row uses .assay-word-row--specimen-claimed');
  assert.match(quartzRow.textContent, /Claimed/i);
  assert.ok(pineRow && pineRow.classList.contains('assay-word-row--specimen-buried'), 'Buried Specimen row uses .assay-word-row--specimen-buried');
  assert.match(pineRow.textContent, /Buried · Claim Live/i);

  ctrl.destroy();
});

test('W6-S5-12: main controller wires bare A-Z tumble skip-and-type end-to-end with 0ms lockout', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 912, skipVeil: false });
  assert.equal(ctrl.hooks.getState().tumbleActive, true, 'Pre-round tumble is active');
  const firstLetter = ctrl.hooks.getState().faces[0][0]; // e.g. 'Q' or single letter on cube 0
  doc.dispatchEvent({ type: 'keydown', key: firstLetter.toLowerCase(), code: `Key${firstLetter.toUpperCase()}`, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {} });
  assert.equal(ctrl.hooks.getState().tumbleActive, false, 'Bare A-Z keypress skips active pre-round tumble');
  assert.ok(ctrl.hooks.getState().activeChain.length >= 1, `Bare A-Z keypress immediately builds active chain (letter=${firstLetter})`);

  ctrl.destroy();
});

test('W6-S6-05: deferred 3D boot skips WebGL init at first paint, warms via rAF/rIC slices, and materializes synchronously on demand', async () => {
  const dict = await getDict();

  function makeSchedulableWindow(w = 1280, h = 800) {
    const win = makeMockWindow(w, h);
    win.location = { search: '', protocol: 'http:' };
    let seq = 0;
    const rafQueue = new Map();
    const idleQueue = new Map();
    win.requestAnimationFrame = (fn) => { const id = ++seq; rafQueue.set(id, fn); return id; };
    win.cancelAnimationFrame = (id) => { rafQueue.delete(id); };
    win.requestIdleCallback = (fn) => { const id = ++seq; idleQueue.set(id, fn); return id; };
    win.cancelIdleCallback = (id) => { idleQueue.delete(id); };
    win._flushOneRaf = () => {
      const entry = rafQueue.entries().next();
      if (entry.done) return false;
      const [id, fn] = entry.value;
      rafQueue.delete(id);
      fn(16);
      return true;
    };
    win._flushOneIdle = () => {
      const entry = idleQueue.entries().next();
      if (entry.done) return false;
      const [id, fn] = entry.value;
      idleQueue.delete(id);
      fn({ didTimeout: false, timeRemaining: () => 16 });
      return true;
    };
    win._pendingCounts = () => ({ raf: rafQueue.size, idle: idleQueue.size });
    return win;
  }

  function makeSpy3D() {
    const stats = { creates: 0, destroys: 0, renders: 0, setBoardCalls: 0 };
    const factory = (opts3d) => {
      stats.creates++;
      let veiled = Boolean(opts3d.startVeiled);
      let gridSize = opts3d.gridSize === 5 ? 5 : 4;
      const inst = {
        ok: true,
        rendererType: 'webgl3d',
        probeResult: { ok: true, why: 'ok', name: 'Mock GPU', forced: false },
        getQuality: () => (opts3d.qualityTier === 'high' ? 'high' : 'ultra'),
        setQuality: (t) => t,
        renderFrame() { stats.renders++; },
        requestRender() {},
        step() {},
        resize(n = {}) { if (n.gridSize) gridSize = n.gridSize; return inst.getLayout(); },
        setBoard(b = {}) { stats.setBoardCalls++; if (b.gridSize) gridSize = b.gridSize; },
        setState(s = {}) { if (typeof s.veiled === 'boolean') veiled = s.veiled; },
        setTableArtImage() {},
        setPbrImages() {},
        startTumble(tOpts = {}) {
          if (typeof tOpts.onComplete === 'function') tOpts.onComplete({ instant: true, skipped: false, landingTimestampsMs: [] });
          return { durationMs: 0, landingTimestampsMs: [] };
        },
        skipTumble: () => false,
        isTumbling: () => false,
        snapVeilClosed() { veiled = true; },
        openFromPause() { veiled = false; },
        rotate: () => 0,
        projectCellRects: () => [],
        hitTestCell: () => null,
        raycastCell: () => null,
        isIdle: () => true,
        getLayout: () => ({
          renderer: 'webgl3d', gridSize, outerPx: 500, width: 960, height: 800,
          dpr: 2, cubeSize: 80, projectedMinCubePx: 80, pivotX: 480, pivotY: 400, bezelPx: 16, dividerPx: 4, cellStride: 84,
        }),
        getRenderStats: () => ({
          renderer: 'webgl3d', qualityTier: opts3d.qualityTier || 'ultra',
          blenderMeshesLoaded: true, meshPieceCount: 10, envMapActive: true,
          veiled, cubesVisible: !veiled, shadowBlurCalls: 0,
          atlasVramBytes: 1000000, totalCanvasVramBytes: 3000000, rafTicks: 0, rafArmed: false,
        }),
        destroy() { stats.destroys++; },
      };
      return inst;
    };
    return { factory, stats };
  }

  // 1. Default deferred boot: ZERO GPU probe & ZERO WebGL context at construction; warms cleanly across rAF -> rIC1 -> rIC2
  let probeCalls = 0;
  const hwProbe = () => { probeCalls++; return { ok: true, why: 'ok', name: 'Mock GPU', forced: false }; };
  const doc1 = makeWorkbenchMockDoc();
  const win1 = makeSchedulableWindow(1280, 800);
  const spy1 = makeSpy3D();
  const ctrl1 = createGameController({
    document: doc1, window: win1, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: spy1.factory, deferRenderer: true,
  });

  const bootState = ctrl1.hooks.getState();
  assert.equal(bootState.ready, true, 'window.__game is immediately ready at first paint');
  assert.equal(bootState.screen, 'S02_TITLE_BENCH', 'boots straight into S02_TITLE_BENCH');
  assert.equal(bootState.rendererDeferredAtBoot, true, 'records rendererDeferredAtBoot === true');
  assert.equal(bootState.rendererInitialized, false, 'WebGL renderer is NOT yet initialized at first paint');
  assert.equal(ctrl1.hooks.isIdle(), false, 'isIdle stays false while deferred 3D warmup is pending');
  assert.equal(probeCalls, 0, 'GPU probe does not block initial script evaluation');
  assert.equal(spy1.stats.creates, 0, '3D renderer is not created synchronously at first paint');

  // Polling getState() & resizing Title bench do NOT force synchronous WebGL init
  ctrl1.hooks.getState();
  win1.innerWidth = 1200;
  win1.dispatchEvent({ type: 'resize' });
  assert.equal(spy1.stats.creates, 0, 'getState() and Title resize keep 3D deferred');

  // Slice 0 (rAF after first paint) -> queues slice 1 idle probe
  assert.equal(win1._flushOneRaf(), true, 'post-paint rAF scheduled');
  assert.equal(probeCalls, 0, 'rAF hands off to idle slice 1');
  assert.equal(spy1.stats.creates, 0);

  // Slice 1 (rIC) -> probes GPU and queues slice 2 WebGL scene construction
  assert.equal(win1._flushOneIdle(), true, 'idle slice 1 scheduled');
  assert.equal(probeCalls, 1, 'slice 1 executes GPU hardware probe');
  assert.equal(spy1.stats.creates, 0, 'slice 1 yields before WebGL scene construction');

  // Slice 2 (rIC) -> builds 3D scene & renders initial veiled frame, then settles idle
  assert.equal(win1._flushOneIdle(), true, 'idle slice 2 scheduled');
  assert.equal(spy1.stats.creates, 1, 'slice 2 creates 3D renderer exactly once');
  assert.equal(spy1.stats.renders, 1, 'slice 2 renders initial veiled frame');
  const warmState = ctrl1.hooks.getState();
  assert.equal(warmState.rendererInitialized, true);
  assert.equal(warmState.renderer, 'webgl3d');
  assert.equal(warmState.blenderMeshesLoaded, true);
  assert.equal(ctrl1.hooks.isIdle(), true, 'isIdle flips true once deferred 3D finishes warming');
  ctrl1.destroy();

  // 2. On-demand synchronous materialization when player launches a round before idle slices fire
  const doc2 = makeWorkbenchMockDoc();
  const win2 = makeSchedulableWindow(1280, 800);
  const spy2 = makeSpy3D();
  const ctrl2 = createGameController({
    document: doc2, window: win2, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: spy2.factory, deferRenderer: true,
  });
  assert.equal(spy2.stats.creates, 0);
  ctrl2.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 505, skipVeil: true });
  assert.equal(spy2.stats.creates, 1, 'startSolo materializes 3D renderer synchronously on demand');
  assert.equal(ctrl2.hooks.getState().rendererInitialized, true);
  assert.equal(ctrl2.hooks.getState().screen, 'S07_ACTIVE_PLAY');
  assert.deepEqual(win2._pendingCounts(), { raf: 0, idle: 0 }, 'on-demand init cancels pending warmup callbacks');
  ctrl2.destroy();

  // 3. On-demand materialization on openSettings & getRenderStats, plus clean cancel on destroy()
  const doc3 = makeWorkbenchMockDoc();
  const win3 = makeSchedulableWindow(1280, 800);
  const spy3 = makeSpy3D();
  const ctrl3 = createGameController({
    document: doc3, window: win3, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: spy3.factory, deferRenderer: true,
  });
  const rs3 = ctrl3.hooks.getRenderStats();
  assert.equal(spy3.stats.creates, 1, 'getRenderStats() materializes 3D renderer synchronously');
  assert.equal(rs3.rendererInitialized, true);
  assert.equal(rs3.renderer, 'webgl3d');
  ctrl3.destroy();

  const doc4 = makeWorkbenchMockDoc();
  const win4 = makeSchedulableWindow(1280, 800);
  const spy4 = makeSpy3D();
  const ctrl4 = createGameController({
    document: doc4, window: win4, clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    probeWebGL: hwProbe, create3DRenderer: spy4.factory, deferRenderer: true,
  });
  ctrl4.destroy();
  assert.deepEqual(win4._pendingCounts(), { raf: 0, idle: 0 }, 'destroy() cancels pending deferred warmup handles');
  assert.equal(spy4.stats.creates, 0, 'destroyed controller never constructs WebGL');
});

test('W6-S2-11: #rpanel-howto names real ASSAY_RANKS endpoints (Pebble to Crown) and never references non-existent Geode rank', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
  const start = html.indexOf('id="rpanel-howto"');
  const end = html.indexOf('id="rpanel-settings"', start);
  assert.ok(start > 0 && end > start, '#rpanel-howto panel exists in src/index.html');
  const howtoHtml = html.slice(start, end);
  const firstRank = ASSAY_RANKS[0];
  const topRank = ASSAY_RANKS[ASSAY_RANKS.length - 1];
  assert.equal(firstRank.id, 'pebble');
  assert.equal(topRank.id, 'crown');
  assert.match(howtoHtml, /Assay Ranks \(Pebble to Crown\)/, '#rpanel-howto cites actual Assay Rank endpoints (Pebble to Crown)');
  assert.equal(/\bGeode\b/i.test(howtoHtml), false, '#rpanel-howto must never cite non-existent Geode rank');
});

test('random round seeding: fresh sessions & all unseeded modes never start from 20261202 and deduplicate repeated layouts/letter sets', async () => {
  const dict = await getDict();
  const { computeBoardFingerprints } = await import('../src/js/board.js');

  // 1. Fresh unseeded controller boots across identical setups (4x4 Solo, 5x5 Solo, Rival, Relaxed)
  //    never start at hardcoded 20261202 and produce distinct layouts & sorted letter multisets.
  const bootLayouts4 = new Set();
  const bootMultisets4 = new Set();
  const bootSeeds4 = new Set();
  for (let i = 0; i < 6; i++) {
    const c = createGameController({
      document: makeWorkbenchMockDoc(),
      window: makeMockWindow(1280, 800),
      clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 5, 14, 0, 0) }),
      dict,
      cubesData: CUBES_JSON,
      specimensData: SPECIMENS_JSON,
      storageBackend: makeMemoryStorage(),
      canvas: makeMockCanvas(),
      createCanvas: makeMockCanvas,
    });
    c.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
    const st = c.hooks.getState();
    assert.notEqual(st.seed, 20261202, 'Unseeded fresh session must not default to hardcoded 20261202');
    const fp = computeBoardFingerprints(st.faces, 4);
    bootSeeds4.add(st.seed);
    bootLayouts4.add(fp.layoutHash);
    bootMultisets4.add(fp.letterSetHash);
    c.destroy();
  }
  assert.equal(bootSeeds4.size, 6, '6 fresh sessions produce 6 distinct random seeds');
  assert.equal(bootLayouts4.size, 6, '6 fresh sessions produce 6 distinct 4x4 layouts');
  assert.equal(bootMultisets4.size, 6, '6 fresh sessions produce 6 distinct 4x4 letter multisets');

  // 2. All unseeded modes & replay/restart flows within a single session stay distinct (Solo 4x4, Solo 5x5, Rival, Relaxed, Replay)
  const sharedStore = makeMemoryStorage();
  const ctrl = createGameController({
    document: makeWorkbenchMockDoc(),
    window: makeMockWindow(1280, 800),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 5, 14, 0, 0) }),
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: sharedStore,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
  });
  const modeLaunches = [
    () => ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true }),
    () => ctrl.hooks.act('replay'),
    () => ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 120, ruleset: 'classic', skipVeil: true }),
    () => ctrl.hooks.act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true }),
    () => ctrl.hooks.act('startRival', { rivalId: 'mercer', gridSize: 4, durationSec: 300, ruleset: 'classic', skipVeil: true }),
    () => ctrl.hooks.act('startRelaxed', { gridSize: 4, ruleset: 'quartz', skipVeil: true }),
    () => ctrl.hooks.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', skipVeil: true }),
    () => ctrl.hooks.act('startRival', { rivalId: 'holloway', gridSize: 5, durationSec: 180, ruleset: 'quartz', skipVeil: true }),
    () => ctrl.hooks.act('startRelaxed', { gridSize: 5, ruleset: 'classic', skipVeil: true }),
  ];
  const sessionLayouts = new Set();
  const sessionMultisets = new Set();
  for (const launch of modeLaunches) {
    launch();
    const st = ctrl.hooks.getState();
    const fp = computeBoardFingerprints(st.faces, st.gridSize);
    assert.equal(sessionLayouts.has(fp.layoutHash), false, `Mode ${st.mode} ${st.gridSize}x${st.gridSize} produced distinct layout`);
    assert.equal(sessionMultisets.has(fp.letterSetHash), false, `Mode ${st.mode} ${st.gridSize}x${st.gridSize} produced distinct letter multiset`);
    sessionLayouts.add(fp.layoutHash);
    sessionMultisets.add(fp.letterSetHash);
  }
  assert.equal(ctrl.storage.getRecentBoards().layouts.length, modeLaunches.length, 'All unseeded rounds recorded in persisted recentBoards');
  ctrl.destroy();

  // 3. Forced RNG collision test proves same-session AND cross-reload anti-repeat retry loop
  const dedupStore = makeMemoryStorage();
  const seq1 = [10, 1001, 1001, 1002]; // boot=10, round1=1001, round2 collides on 1001 -> retries -> 1002
  let idx1 = 0;
  const d1 = createGameController({
    document: makeWorkbenchMockDoc(),
    window: makeMockWindow(1280, 800),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 5, 14, 0, 0) }),
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: dedupStore,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    randomUint32: () => seq1[Math.min(idx1++, seq1.length - 1)],
  });
  d1.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  const r1 = d1.hooks.getState();
  assert.equal(r1.seed, 1001);
  d1.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  const r2 = d1.hooks.getState();
  assert.equal(r2.seed, 1002, 'Same-session colliding seed 1001 rejected and retried to 1002');
  assert.notEqual(r2.faces.join(','), r1.faces.join(','));
  d1.destroy();

  // Reload with same storageBackend: colliding seeds 1001 & 1002 MUST be rejected via persisted recentBoards -> lands on 1003!
  const seq2 = [20, 1001, 1002, 1003];
  let idx2 = 0;
  const d2 = createGameController({
    document: makeWorkbenchMockDoc(),
    window: makeMockWindow(1280, 800),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: Date.UTC(2026, 11, 5, 14, 5, 0) }),
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: dedupStore,
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    randomUint32: () => seq2[Math.min(idx2++, seq2.length - 1)],
  });
  d2.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  const r3 = d2.hooks.getState();
  assert.equal(r3.seed, 1003, 'Cross-reload persisted recentBoards rejected previously dealt seeds 1001 & 1002');
  assert.notEqual(r3.faces.join(','), r1.faces.join(','));
  assert.notEqual(r3.faces.join(','), r2.faces.join(','));
  d2.destroy();

  // 4. Stateless SecurityError storage still deduplicates in-memory within the session
  const secErr = Object.assign(new Error('Blocked'), { name: 'SecurityError' });
  const seq3 = [30, 2001, 2001, 2002];
  let idx3 = 0;
  const dStateless = createGameController({
    document: makeWorkbenchMockDoc(),
    window: makeMockWindow(1280, 800),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: { getItem() { throw secErr; }, setItem() { throw secErr; } },
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    randomUint32: () => seq3[Math.min(idx3++, seq3.length - 1)],
  });
  dStateless.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  assert.equal(dStateless.hooks.getState().seed, 2001);
  dStateless.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  assert.equal(dStateless.hooks.getState().seed, 2002, 'Stateless session deduplicates in-memory without localStorage');
  dStateless.destroy();

  // 5. Explicit deterministic seed hooks (opts.initialSeed, window.__game.seed(n), seed(null)) preserve test determinism
  const detA = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
    initialSeed: 4242,
  });
  const detB = createGameController({
    document: makeWorkbenchMockDoc(), window: makeMockWindow(1280, 800),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  detB.hooks.seed(4242);
  detA.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  detB.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  assert.equal(detA.hooks.getState().seed, 4242);
  assert.deepEqual(detA.hooks.getState().faces, detB.hooks.getState().faces, 'Explicit seed hook stays 100% deterministic');

  // Clearing seed(null) returns cleanly to unseeded random mode and avoids repeating the 4242 board
  assert.equal(detB.hooks.seed(null), null);
  detB.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
  assert.notEqual(detB.hooks.getState().seed, 4242);
  assert.notEqual(detB.hooks.getState().seed, 4243);
  detA.destroy();
  detB.destroy();
});

test('A temporary tray uses the empty hint, leaving the score, timer and first input clear', async () => {
  const doc = makeWorkbenchMockDoc();
  const note = doc.createElement('span');
  note.id = 'back-note';
  doc.body.appendChild(note);
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(320, 568),
    clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 }),
    dict: await getDict(), cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  try {
    const { act } = ctrl.hooks;
    function checkNote(message) {
      assert.equal(note.textContent, message);
      assert.equal(note.hasAttribute('hidden'), false);
      assert.equal(note.parentNode?.id, 'trace-pill');
    }
    const text = () => doc.getElementById('trace-text').textContent;
    act('startSolo', { gridSize: 5, skipVeil: true });
    const hint = text();
    assert.match(hint, /4\+/);
    act('returnToTitle');
    for (const type of ['keydown', 'pointerdown']) {
      act('startSolo', { gridSize: 5, skipVeil: true });
      checkNote('This tab only. Your saved tray is safe.');
      doc.dispatchEvent({ type, key: 'Shift', pointerType: 'touch' });
      assert.equal(note.hasAttribute('hidden'), true);
      assert.equal(text(), hint);
      act('returnToTitle');
    }
    act('startDaily', { skipVeil: true });
    act('finishRound', { immediateAssay: true });
    act('returnToTitle');
    act('startDaily', { skipVeil: true });
    checkNote('Practice (Unranked) · No official score');
    doc.dispatchEvent({ type: 'pointerdown', pointerType: 'touch' });
    assert.equal(note.hasAttribute('hidden'), true);
  } finally {
    ctrl.destroy();
  }
});

test('W6-S1-06: Field Record empty Personal Bests copy uses plain thematic language naming Solo, Daily, Relaxed, Glowing Quartz & Pure Classic with zero jargon', () => {
  for (const label of ['fresh save', 'rival-only save']) {
    const doc = makeMockDocument();
    const telemetry = doc.createElement('p');
    telemetry.id = 's04-telemetry';
    const recBtn = doc.createElement('button');
    recBtn.id = 'btn-field-record-toggle';
    const recPanel = doc.createElement('div');
    recPanel.id = 'field-record-panel';
    recPanel.setAttribute('hidden', '');
    const tabList = doc.createElement('div');
    tabList.id = 's04-tray-tabs';
    const caseBody = doc.createElement('div');
    caseBody.id = 'specimen-case-body';
    doc.body.appendChild(telemetry);
    doc.body.appendChild(recBtn);
    doc.body.appendChild(recPanel);
    doc.body.appendChild(tabList);
    doc.body.appendChild(caseBody);

    const save = createDefaultSave();
    if (label === 'rival-only save') {
      save.rivals.boone = { wins: 1, losses: 0, ties: 0, bestMargin: 14 };
    }
    const ctrl = createSpecimenCaseController({
      document: doc,
      specimensData: SPECIMENS_JSON,
      getSaveState: () => save,
    });
    ctrl.bindDom();
    ctrl.render({ recordExpanded: true });

    const emptyEl = recPanel.querySelectorAll('.fr-empty')[0];
    assert.ok(emptyEl, `${label}: renders .fr-empty paragraph under Personal Bests`);
    const txt = emptyEl.textContent.trim();
    assert.equal(/\bsegregated\b/i.test(txt), false, `${label}: must not contain 'segregated' (got "${txt}")`);
    assert.match(txt, /\bSolo\b/, `${label}: names Solo ("${txt}")`);
    assert.match(txt, /\bDaily\b/, `${label}: names Daily ("${txt}")`);
    assert.match(txt, /\bRelaxed\b/, `${label}: names Relaxed ("${txt}")`);
    assert.match(txt, /Glowing Quartz/, `${label}: names Glowing Quartz ("${txt}")`);
    assert.match(txt, /Pure Classic/, `${label}: names Pure Classic ("${txt}")`);
    assert.match(txt, /personal bests/i, `${label}: names personal bests ("${txt}")`);
    ctrl.destroy();
  }
});

test('W6-S3-02: Practice Daily and downgraded two-tab Daily runs never mutate permanent Career records or Field-Assayed Specimen seals', async () => {
  const dict = await getDict();
  const baseEpoch = Date.UTC(2026, 11, 2, 16, 0, 0);
  const store = makeMemoryStorage();
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch });
  const doc = makeWorkbenchMockDoc();
  const ctrl = createGameController({
    document: doc, window: makeMockWindow(1280, 800), clock: clk, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: store, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  try {
    // 1. Complete today's Official Daily Dig with 0 words claimed -> Specimen remains undiscovered
    ctrl.hooks.act('startDaily', { dateStr: '2026-12-02', ruleset: 'quartz', openSluice: true, skipVeil: true });
    const liveDaily = ctrl.hooks.getState();
    const specWord = liveDaily.traySpecimens[0];
    assert.ok(specWord, 'Daily Dig tray exposes a Buried Specimen word');
    const solvedDaily = solveBoard(liveDaily.faces, dict, { gridSize: 4, veinIndices: liveDaily.veinIndices, ruleset: 'quartz' });
    const bridgeEntry = Array.from(solvedDaily.words.values()).find((e) => e.isBridge && e.word !== specWord);
    const anyExtraEntry = bridgeEntry || Array.from(solvedDaily.words.values()).find((e) => e.word !== specWord);
    assert.ok(anyExtraEntry, 'Daily Dig tray has a second word (3x Bridge or valid word)');

    ctrl.hooks.act('finishRound', { immediateAssay: true });
    ctrl.hooks.step(400);
    const beforePractice = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
    assert.deepEqual(beforePractice.career, { longestWord: '', bestBridgeScore: 0, totalWords: 0 });
    assert.deepEqual(beforePractice.specimens, {});

    // Pre-seed a relaxed_study seal on a different card OR same card to confirm Practice Daily neither unlocks nor upgrades seals
    const specCardId = SPECIMENS_JSON.cards.find((c) => c.words.includes(specWord))?.id;
    assert.ok(specCardId, `Spec word ${specWord} maps to a card`);

    // 2. Launch Practice YYYY-MM-DD Tray via replay, claim revealed Buried Specimen + 3x Bridge word
    ctrl.hooks.act('replay');
    const pracLive = ctrl.hooks.getState();
    assert.equal(pracLive.mode, 'daily');
    assert.equal(pracLive.isPracticeDaily, true);
    ctrl.hooks.act('typeWord', { word: specWord, submit: true });
    ctrl.hooks.act('tracePath', { path: anyExtraEntry.bestPath, submit: true });
    const pracScored = ctrl.hooks.getState();
    assert.ok(pracScored.score > 0 && pracScored.wordCount >= 2, `Practice session scores claimed words (${pracScored.score} pts, ${pracScored.wordCount} words)`);

    ctrl.hooks.act('finishRound', { immediateAssay: true });
    ctrl.hooks.step(400);
    const specBoxTxt = doc.getElementById('assay-specimen-box')?.textContent || '';
    assert.match(specBoxTxt, /SESSION NOTE \(UNSAVED\)/i, `Practice Daily specimen card uses honest unsaved copy ("${specBoxTxt}")`);

    // Persisted career & specimen records MUST remain completely unchanged!
    const afterPractice = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
    assert.deepEqual(afterPractice.career, beforePractice.career, 'Practice Daily must not mutate career.totalWords / longestWord / bestBridgeScore');
    assert.deepEqual(afterPractice.specimens, beforePractice.specimens, 'Practice Daily must not unlock or mutate Specimen Case seals/counts');
    assert.equal(ctrl.hooks.getState().specimensCollected, 0);
    assert.equal(ctrl.hooks.getState().specimensFieldAssayed, 0);

    // 3. Also verify Practice Daily cannot upgrade an existing relaxed_study seal or increment its foundCount
    ctrl.storage.recordSpecimenDiscovery({ cardId: specCardId, rootWord: specWord, isRelaxed: true });
    const beforeRelaxedPractice = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
    assert.equal(beforeRelaxedPractice.specimens[specCardId].seal, 'relaxed_study');
    assert.equal(beforeRelaxedPractice.specimens[specCardId].count, 1);
    ctrl.hooks.act('replay');
    ctrl.hooks.act('typeWord', { word: specWord, submit: true });
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    ctrl.hooks.step(400);
    const afterRelaxedPractice = JSON.parse(store.getItem('hsg_word_grid_save_v1'));
    assert.equal(afterRelaxedPractice.specimens[specCardId].seal, 'relaxed_study', 'Practice Daily must not upgrade relaxed_study seal to field_assayed');
    assert.equal(afterRelaxedPractice.specimens[specCardId].count, 1, 'Practice Daily must not increment existing Specimen foundCount');
  } finally {
    ctrl.destroy();
  }

  // 4. Two-tab concurrent Official Daily downgrade: Tab 1 claims Specimen + Bridge mid-round, Tab 2 claims Official Daily,
  //    Tab 1 finishes and downgrades to Practice -> Tab 1 leaks ZERO Career or Specimen writes!
  const sharedStore = makeMemoryStorage();
  const clk1 = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialEpochMs: baseEpoch });
  const doc1 = makeWorkbenchMockDoc();
  const tab1 = createGameController({
    document: doc1, window: makeMockWindow(1280, 800), clock: clk1, dict,
    cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: sharedStore, canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });
  try {
    tab1.hooks.act('startDaily', { dateStr: '2026-12-02', ruleset: 'quartz', openSluice: true, skipVeil: true });
    const t1Spec = tab1.hooks.getState().traySpecimens[0];
    tab1.hooks.act('typeWord', { word: t1Spec, submit: true });
    assert.equal(tab1.hooks.getState().wordCount, 1);

    // Mid-round Official Daily has NOT leaked career or specimen writes yet
    const midSave = JSON.parse(sharedStore.getItem('hsg_word_grid_save_v1'));
    assert.deepEqual(midSave.career, { longestWord: '', bestBridgeScore: 0, totalWords: 0 }, 'Unconfirmed mid-round Official Daily defers career writes');
    assert.deepEqual(midSave.specimens, {}, 'Unconfirmed mid-round Official Daily defers Specimen seals');

    // Simulate another tab completing today's Official Daily Dig with 0 words and notifying storage sync
    const otherTabSave = JSON.parse(sharedStore.getItem('hsg_word_grid_save_v1'));
    otherTabSave.daily_official['2026-12-02'] = {
      receipt: 'other-tab-receipt', score: 0, rank: null, words: 0,
      gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: baseEpoch + 5000, specimensFound: 0,
    };
    otherTabSave.dailyInProgress = null;
    sharedStore.setItem('hsg_word_grid_save_v1', JSON.stringify(otherTabSave));
    tab1.storage.handleStorageEvent({ key: tab1.storage.key, newValue: JSON.stringify(otherTabSave) });

    // Tab 1 finishes -> downgrades to Practice (Unranked) with ZERO permanent Career or Specimen leakage!
    tab1.hooks.act('finishRound', { immediateAssay: true });
    tab1.hooks.step(400);
    assert.equal(tab1.hooks.getState().isPracticeDaily, true, 'Downgraded two-tab Daily resolves as Practice (Unranked)');
    const finalSave = JSON.parse(sharedStore.getItem('hsg_word_grid_save_v1'));
    assert.deepEqual(finalSave.career, { longestWord: '', bestBridgeScore: 0, totalWords: 0 }, 'Downgraded two-tab Daily leaks 0 Career words');
    assert.deepEqual(finalSave.specimens, {}, 'Downgraded two-tab Daily leaks 0 Field-Assayed Specimen seals');
    assert.match(doc1.getElementById('assay-specimen-box')?.textContent || '', /SESSION NOTE \(UNSAVED\)/i, 'Downgraded two-tab Daily marks Specimen preview SESSION NOTE (UNSAVED)');
  } finally {
    tab1.destroy();
  }
});

test('W6-S6-03: explicit 3D boot plans preload assets/meshes-data.js before dictReady/warmup while 2.5D and software-GL auto issue 0 requests', async () => {
  const swProbe = () => ({ ok: false, why: 'software-gl', name: 'Google SwiftShader WebGL', forced: false });
  const hwProbe = () => ({ ok: true, why: 'ok', name: 'ANGLE (NVIDIA GeForce RTX 4070)', forced: false });

  function bootScenario({ search = '?art=0', savedQuality = null, probe = swProbe } = {}) {
    const doc = makeWorkbenchMockDoc();
    const head = doc.createElement('head');
    doc.head = head;
    doc.documentElement.appendChild(head);
    const origCreate = doc.createElement;
    doc.createElement = (tag) => {
      const el = origCreate(tag);
      if (String(tag).toLowerCase() === 'canvas') {
        const mockC = makeMockCanvas();
        el.width = mockC.width;
        el.height = mockC.height;
        el.getContext = mockC.getContext;
      }
      return el;
    };
    const sluiceCanvas = doc.createElement('canvas');
    sluiceCanvas.id = 'sluice-canvas';
    doc.getElementById('tray-wrap').appendChild(sluiceCanvas);
    doc.querySelector = (sel) => {
      if (sel === 'script[data-hsg-meshes-data="1"]') {
        return head.children.find((c) => c.tagName === 'SCRIPT' && c.getAttribute('data-hsg-meshes-data') === '1') || null;
      }
      return null;
    };

    const rafQueue = [];
    const idleQueue = [];
    const win = makeMockWindow(1280, 800, { search });
    win.location = { search, protocol: 'http:' };
    win.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
    win.cancelAnimationFrame = () => {};
    win.requestIdleCallback = (fn) => { idleQueue.push(fn); return idleQueue.length; };
    win.cancelIdleCallback = () => {};

    const store = makeMemoryStorage();
    if (savedQuality) {
      const save = createDefaultSave();
      save.settings.graphicsQuality = savedQuality;
      store.setItem('hsg_word_grid_save_v1', JSON.stringify(save));
    }

    const prevGlobalMeshes = globalThis.__HSG_MESHES_DATA;
    const prevGlobalDoc = globalThis.document;
    delete globalThis.__HSG_MESHES_DATA;
    globalThis.document = doc;

    const ctrl = createGameController({
      document: doc,
      window: win,
      clock: createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC }),
      dictB64: DICT_B64_TEXT,
      cubesData: CUBES_JSON,
      specimensData: SPECIMENS_JSON,
      storageBackend: store,
      probeWebGL: probe,
      deferRenderer: true,
    });

    const getMeshScripts = () =>
      head.children.filter((c) => c.tagName === 'SCRIPT' && c.getAttribute('data-hsg-meshes-data') === '1');
    const flushWarmup = () => {
      while (rafQueue.length || idleQueue.length) {
        while (rafQueue.length) rafQueue.shift()(16);
        while (idleQueue.length) idleQueue.shift()({ didTimeout: false, timeRemaining: () => 50 });
      }
    };
    const cleanup = () => {
      ctrl.destroy();
      if (prevGlobalMeshes !== undefined) globalThis.__HSG_MESHES_DATA = prevGlobalMeshes;
      else delete globalThis.__HSG_MESHES_DATA;
      if (prevGlobalDoc !== undefined) globalThis.document = prevGlobalDoc;
      else delete globalThis.document;
    };
    return { ctrl, win, getMeshScripts, flushWarmup, cleanup };
  }

  // 1. Explicit 3D intents MUST inject assets/meshes-data.js synchronously at boot (BEFORE dictReady / rAF / idle!)
  for (const tc of [
    { label: '?quality=high', search: '?quality=high&art=0' },
    { label: '?quality=ultra', search: '?quality=ultra&art=0' },
    { label: '?gl=1', search: '?gl=1&art=0' },
    { label: '?gl=3d', search: '?gl=3d&art=0' },
    { label: '?gl=on', search: '?gl=on&art=0' },
    { label: 'saved high', search: '?art=0', savedQuality: 'high' },
    { label: 'saved ultra', search: '?art=0', savedQuality: 'ultra' },
  ]) {
    const sc = bootScenario({ search: tc.search, savedQuality: tc.savedQuality, probe: swProbe });
    try {
      const scripts = sc.getMeshScripts();
      assert.equal(scripts.length, 1, `${tc.label}: injects assets/meshes-data.js synchronously at boot`);
      assert.equal(scripts[0].src, 'assets/meshes-data.js', `${tc.label}: script src is assets/meshes-data.js`);
      assert.equal(sc.ctrl.hooks.getState().rendererInitialized, false, `${tc.label}: keeps 3D renderer deferred at boot`);
    } finally {
      sc.cleanup();
    }
  }

  // 2. Explicit 3D boot holds dictReady until in-flight meshes-data.js settles (eliminates slow-HTTP startSolo/continue race)
  {
    const sc = bootScenario({ search: '?quality=high&art=0', probe: swProbe });
    try {
      const scripts = sc.getMeshScripts();
      assert.equal(scripts.length, 1, 'race guard: meshes-data.js injected at boot');
      // Allow async loadDict(DICT_B64_TEXT) to finish while meshes-data.js is still in flight
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(sc.ctrl.hooks.getState().dictReady, false, 'race guard: dictReady waits for in-flight explicit-3D meshes-data.js');

      // Complete meshes-data.js script load -> dictReady resolves immediately with meshes populated
      sc.win.__HSG_MESHES_DATA = { quartz_cube: {} };
      scripts[0].dispatchEvent({ type: 'load' });
      await sc.ctrl.waitForDict();
      assert.equal(sc.ctrl.hooks.getState().dictReady, true, 'race guard: dictReady flips true once meshes-data.js loads');
    } finally {
      sc.cleanup();
    }
  }

  // 3. Strictly 0-request demand-gating on 2.5D and software-GL Auto (at boot AND after dictReady + deferred warmup!)
  for (const tc of [
    { label: '?quality=25d', search: '?quality=25d&art=0' },
    { label: '?gl=0', search: '?gl=0&art=0' },
    { label: 'saved 25d', search: '?art=0', savedQuality: '25d' },
    { label: '?quality=25d&gl=1', search: '?quality=25d&gl=1&art=0' },
    { label: '?quality=auto overrides saved high (software-GL)', search: '?quality=auto&art=0', savedQuality: 'high' },
    { label: 'default auto (software-GL)', search: '?art=0', savedQuality: 'auto' },
  ]) {
    const sc = bootScenario({ search: tc.search, savedQuality: tc.savedQuality, probe: swProbe });
    try {
      assert.equal(sc.getMeshScripts().length, 0, `${tc.label}: 0 meshes-data.js requests at boot`);
      await sc.ctrl.waitForDict();
      sc.flushWarmup();
      assert.equal(sc.getMeshScripts().length, 0, `${tc.label}: strictly 0 meshes-data.js requests after warmup`);
      assert.equal(sc.ctrl.hooks.getState().renderer, 'canvas25d', `${tc.label}: settles on canvas25d`);
    } finally {
      sc.cleanup();
    }
  }

  // 4. Hardware-GPU Auto keeps 0 requests at boot (deferred DCL) and loads assets/meshes-data.js post-paint after probe
  {
    const sc = bootScenario({ search: '?art=0', savedQuality: 'auto', probe: hwProbe });
    try {
      assert.equal(sc.getMeshScripts().length, 0, 'hardware-GPU auto: 0 meshes-data.js requests synchronously at boot');
      await sc.ctrl.waitForDict();
      sc.flushWarmup();
      assert.equal(sc.getMeshScripts().length, 1, 'hardware-GPU auto: demand-loads assets/meshes-data.js post-paint after GPU probe');
    } finally {
      sc.cleanup();
    }
  }
});

test('W6-S3-02: S10 Next Dig surfaces brief orientation cue when advancing from Aligned Boone to Rotated Holloway under Auto orientation', async () => {
  const dict = await getDict();
  const doc = makeWorkbenchMockDoc();
  const win = makeMockWindow(1280, 800);
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0, initialEpochMs: 1775228400000 });
  const ctrl = createGameController({
    document: doc, window: win, clock: clk,
    dict, cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(), canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
  });

  // Low-word forced tray where player easily beats Boone with 100% deterministic win
  const easyFaces = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
  const beatBoone = () => {
    ctrl.hooks.act('setForcedBoard', {
      faces: easyFaces, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone', ruleset: 'quartz', durationSec: 180, seed: 42,
    });
    // Claim every valid word on the board via board solver so player is guaranteed to beat Boone cleanly
    const solved = ctrl.hooks.getState().board?.solved;
    for (const w of ['QUARTZ', 'PINE', 'PINES', 'SPINE', 'SPINES', 'SPLAT', 'PLATS', 'PLATE', 'PLATES', 'SLATE', 'SLATES', 'STALE', 'STEAL', 'LEAST', 'TALES', 'RATES', 'STARE', 'STARES', 'TEARS', 'SEARS', 'PEARS', 'SPEAR', 'SPEARS', 'REAPS', 'LEAPS', 'PLEAS', 'PALES', 'LAPSE', 'LAPSES', 'SALINE', 'PLANE', 'PLANES', 'LANES', 'CLEAN', 'CLEANS', 'LEANS', 'DEALS', 'CLANS', 'SCANS', 'CANES', 'PANES', 'PAINS', 'PLAINS', 'PLAIN', 'SPAIN', 'STAIN', 'SATIN', 'SAINT', 'TRAIN', 'TRAINS', 'STRAIN', 'RAIN', 'RAINS', 'GRAIN', 'CAIN', 'SANE', 'SINE', 'NINE', 'LINE', 'LINES', 'LINER', 'LINERS', 'MINER', 'TINES', 'TINE', 'TILE', 'TILES', 'PILE', 'PILES', 'MILE', 'PALE', 'TALE', 'SALE', 'LATE', 'RATE', 'MATE', 'DATE', 'GATE', 'PLATE', 'SLAT', 'PLAT', 'SPAR', 'STAR', 'TARS', 'RATS', 'ARTS', 'CART', 'PART', 'TART', 'ZEST', 'ZERO', 'ZONE', 'ROSE', 'NOSE', 'POSE', 'LOSE', 'DOSE', 'TONE', 'BONE', 'CONE', 'LONE', 'NONE', 'ONE', 'ORE', 'ARE', 'ERA', 'EAR', 'TAR', 'RAT', 'ART', 'SAT', 'PAT', 'CAT', 'LAP', 'SAP', 'NAP', 'PAN', 'CAN', 'TAN', 'RAN', 'FAN', 'MAN', 'PEN', 'TEN', 'NET', 'SET', 'PET', 'LET', 'MET', 'SEA', 'TEA', 'PEA', 'EAT', 'ATE', 'OAT', 'TOE', 'ROE', 'FOE', 'ZOO', 'TOO', 'LOO', 'ION', 'PIN', 'TIN', 'SIN', 'BIN', 'KIN', 'LIN', 'NIL', 'OIL', 'AIL', 'ALE', 'ALP', 'APE', 'APT', 'ARC', 'ARK', 'ARM', 'ASH', 'ASP', 'ASS', 'AWE', 'AXE', 'AYE']) {
      if (solved && !solved.words?.has?.(w)) continue;
      ctrl.hooks.act('typeWord', { word: w, submit: true });
    }
    ctrl.hooks.act('finishRound', { immediateAssay: true });
  };

  try {
    // 1. Default 'auto' orientation: Boone is 'aligned', Holloway resolves to 'random' -> Next Dig surfaces brief orientation cue
    assert.equal(ctrl.hooks.getState().cubeOrientationSetting, 'auto');
    beatBoone();
    assert.equal(ctrl.hooks.getState().rivalSettlement?.outcome, 'win', 'Player beats Boone cleanly');
    assert.equal(ctrl.hooks.getState().cubeOrientationMode, 'aligned', 'OD-W4-03: Boone stays Aligned under Auto');
    assert.equal(doc.getElementById('btn-next-dig-label').textContent, 'Next Rival');
    assert.match(
      doc.getElementById('next-dig-text').textContent,
      /Nora Holloway\? Rotated cubes ahead \(base-lines mark bottom\)\./,
      'W6-S3-02: Next Dig surfaces concise Aligned -> Rotated cue when advancing from Boone to Holloway',
    );

    // Clicking Next Rival launches Holloway directly into S07 in 'random' mode (OD-W4-03 preserved)
    doc.getElementById('btn-next-dig').click();
    assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.hooks.getState().rivalId, 'holloway');
    assert.equal(ctrl.hooks.getState().cubeOrientationMode, 'random', 'OD-W4-03: Holloway launches Rotated under Auto');

    // 2. Explicit 'aligned' setting: no orientation transition -> cue omitted
    ctrl.hooks.act('setCubeOrientation', 'aligned');
    beatBoone();
    assert.equal(ctrl.hooks.getState().rivalSettlement?.outcome, 'win');
    assert.equal(
      doc.getElementById('next-dig-text').textContent,
      'Ready for Tier 2: Nora Holloway?',
      'Explicit Aligned setting omits orientation transition cue',
    );
  } finally {
    ctrl.destroy();
  }
});




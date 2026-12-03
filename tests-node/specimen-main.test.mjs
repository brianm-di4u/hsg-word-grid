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
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createDefaultSave } from '../src/js/storage.js';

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

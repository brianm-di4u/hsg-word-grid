// W2-B06 (W1-S2-08 + 15 merged findings) Node Verification:
// 1. Live trace, rejection, Glint, turn, pause, expiry, dialog, or second claim synchronously
//    supersedes any pending +95ms Specimen preview/audio callback and balances active DOM anims to 0.
// 2. Uninterrupted paid Specimen receipt keeps total points (+19, +9, +7) visible alongside
//    the included '✦ +5 Specimen!' breakdown across Full and Reduced motion.
// 3. Unpaid same-card alias (Classic BATH -> BATHS -> BATHS) pays 7 -> 11 -> 11 with paid fifth
//    chime, specimen phase, pip flash, star ledger mark, and specimen speech ONLY on BATH.
// 4. Rapid duplicate rejections clear previous ledger row .is-dup-pulse marks.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { KINEMATICS } from '../src/js/config.js';
import { createLayoutHudController, formatTracePreviewModel, SCREENS as S } from '../src/js/ui.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const CUBES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));

const QUARTZ_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'];

function makeBackend() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function makeFakeDom() {
  const byId = new Map();
  const makeNode = (tag = 'div', id = null) => {
    const attrs = new Map();
    const cls = new Set();
    const listeners = new Map();
    const styleProps = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      id: id || '',
      children: [],
      parentNode: null,
      textContent: '',
      value: '',
      disabled: false,
      scrollTop: 0,
      scrollLeft: 0,
      scrollWidth: 100,
      clientWidth: 100,
      isConnected: true,
      style: {
        setProperty(k, v) { styleProps.set(k, String(v)); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
      },
      classList: {
        add(...xs) { for (const x of xs) if (x) cls.add(x); },
        remove(...xs) { for (const x of xs) cls.delete(x); },
        toggle(x, on) { if (on === undefined) { if (cls.has(x)) cls.delete(x); else cls.add(x); } else if (on) cls.add(x); else cls.delete(x); },
        contains(x) { return cls.has(x); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { node.id = String(v); byId.set(node.id, node); } if (k === 'hidden') node.hidden = true; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); if (k === 'hidden') node.hidden = false; },
      appendChild(c) {
        if (c.parentNode) { const i = c.parentNode.children.indexOf(c); if (i >= 0) c.parentNode.children.splice(i, 1); }
        c.parentNode = node; node.children.push(c); return c;
      },
      removeChild(c) { const i = node.children.indexOf(c); if (i >= 0) node.children.splice(i, 1); c.parentNode = null; return c; },
      replaceChildren(...xs) { node.children.length = 0; for (const c of xs) node.appendChild(c); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      click() { if (!node.disabled) node.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} }); },
      focus() { doc.activeElement = node; },
      blur() { if (doc.activeElement === node) doc.activeElement = doc.body; },
      scrollIntoView() {},
      contains(other) { let cur = other; while (cur) { if (cur === node) return true; cur = cur.parentNode; } return false; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 64, bottom: 44, width: 64, height: 44 }; },
      querySelector() { return null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (el) => {
          for (const ch of el.children) {
            if (sel === '[role="gridcell"]' && ch.getAttribute('role') === 'gridcell') out.push(ch);
            walk(ch);
          }
        };
        walk(node);
        return out;
      },
    };
    if (id) byId.set(id, node);
    return node;
  };
  const makeCtx = () => {
    const noop = () => {};
    const grad = { addColorStop: noop };
    return {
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
  };
  const doc = {
    documentElement: makeNode('html'),
    body: makeNode('body'),
    activeElement: null,
    hidden: false,
    visibilityState: 'visible',
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => {
      const n = makeNode(tag);
      if (String(tag).toLowerCase() === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
      return n;
    },
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), parentNode: null, children: [] }),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  doc.activeElement = doc.body;
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'sluice-canvas', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'hud-timer-box', 'hud-timer-val',
    'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'hud-hourglass-card',
    'hud-hourglass-compact', 'hud-hourglass-desktop', 'hud-hourglass-label', 'hud-hourglass-time', 'hud-hourglass-pct',
    'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list', 'btn-rival-pip', 'rival-pip-count',
    'rival-pip-monogram', 'rival-pip-img', 'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-pause',
    'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-continue-game', 'continue-cta-meta', 'back-note',
    'veil-prestart', 'veil-paused', 'pause-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-daily-save', 'btn-pause-daily-finish',
    'btn-pause-restart', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-s11-label',
    'assay-s11-score', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'assay-od1-footer',
    'assay-replay-bar', 'assay-next-dig', 'assay-word-list', 'assay-tabs', 'assay-heading',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'workbench-rail', 'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'btn-s10-inspect-label', 'btn-assay-replay-label',
    'btn-copy-daily', 'ftab-veins', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'assay-nearmiss-text', 'btn-assay-nearmiss', 'assay-rival-box', 'assay-def-card', 'assay-hint-line',
    'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck', 'btn-assay-wordcheck-mini',
  ];
  for (const id of ids) {
    const tag = id === 'sluice-canvas' ? 'canvas' : id.startsWith('btn-') ? 'button' : 'div';
    const n = makeNode(tag, id);
    if (tag === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => makeCtx(); }
    doc.body.appendChild(n);
  }
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { search: '?gl=0&art=0', protocol: 'http:' },
    history: { state: null, pushState(s) { this.state = s; }, back() { this.state = null; } },
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
  };
  const createCanvas = (w = 336, h = 336) => {
    const n = makeNode('canvas');
    n.width = w; n.height = h; n.getContext = () => makeCtx();
    return n;
  };
  return { doc, win, byId, createCanvas };
}

let dict = null;
test.before(async () => {
  dict = await loadDict(DICT_B64);
});

test('W1-S2-08 layoutHud unit: paid Specimen keeps total points visible, screen transitions cancel pending timers, and duplicate pulses clear prior row marks', () => {
  // 1. Model keeps total points +19 with included +5 Specimen badge when paid, and suppresses specimen on unpaid alias
  const paidFlash = formatTracePreviewModel({
    phase: 'claim', word: 'QUARTZ', points: 19, veinHits: 1, isSpecimen: true, specimenBonusAwarded: true, specimenFlashing: true,
  });
  assert.equal(paidFlash.phase, 'specimen');
  assert.equal(paidFlash.text, 'QUARTZ +19', 'paid Specimen receipt preserves full +19 total');
  assert.equal(paidFlash.resultBadge, '✦ +5 Specimen!', 'paid Specimen shows +5 included badge');

  const unpaidAlias = formatTracePreviewModel({
    phase: 'claim', word: 'BATHS', points: 4, veinHits: 0, ruleset: 'classic', isSpecimen: true, specimenBonusAwarded: false, specimenFlashing: true,
  });
  assert.equal(unpaidAlias.phase, 'claim', 'unpaid same-card alias stays in claim phase');
  assert.equal(unpaidAlias.text, 'BATHS');
  assert.equal(unpaidAlias.resultBadge, '+4');
  assert.equal(unpaidAlias.specimenFlash, false);

  // 2. Screen leave (setScreen -> S08/S09/S05) cancels pending +95ms Specimen callback and resets active anims to 0
  const env = makeFakeDom();
  const clk = createVirtualClock(0, 1734000000000);
  const hud = createLayoutHudController({ document: env.doc, window: env.win, clock: clk });
  hud.setScreen(S.S07_ACTIVE_PLAY);
  let flashCalls = 0;
  hud.updateTracePreview({
    phase: 'claim', word: 'QUARTZ', points: 19, veinHits: 1, isSpecimen: true, specimenBonusAwarded: true,
    onSpecimenFlash: () => { flashCalls++; },
  });
  assert.equal(hud.getActiveDomAnims(), 1);
  clk.step(50);
  hud.setScreen(S.S08_PAUSED_VEILED);
  assert.equal(hud.getActiveDomAnims(), 0, 'leaving S07_ACTIVE_PLAY cancels pending Specimen timer and balances anims');
  clk.step(200);
  assert.equal(flashCalls, 0, 'stale Specimen callback never fires after leaving S07');
  assert.equal(env.byId.get('hud-specimen-pip').classList.contains('is-flash'), false);

  // 3. Back-to-back paid Specimen claims 50ms apart balance anims to 0
  hud.setScreen(S.S07_ACTIVE_PLAY);
  hud.updateTracePreview({ phase: 'claim', word: 'QUARTZ', points: 19, veinHits: 1, specimenBonusAwarded: true });
  clk.step(50);
  hud.updateTracePreview({ phase: 'claim', word: 'PINE', points: 9, veinHits: 1, specimenBonusAwarded: true });
  assert.equal(hud.getActiveDomAnims(), 1, 'second claim replaces first without leaking anims');
  clk.step(KINEMATICS.MICRO_STAGGER_MS.specimenFlash + 10);
  assert.equal(hud.getActiveDomAnims(), 0, 'anims returns to 0 after second callback completes');
  assert.equal(env.byId.get('trace-text').textContent, 'PINE +9');

  // 4. Rapid duplicate pulses on two different ledger rows clear the previous row's .is-dup-pulse
  const list = env.byId.get('desktop-ledger-list');
  const liA = env.doc.createElement('li'); liA.setAttribute('data-word', 'QUARTZ'); list.appendChild(liA);
  const liB = env.doc.createElement('li'); liB.setAttribute('data-word', 'PINE'); list.appendChild(liB);
  hud.pulseDuplicateWordFeedback('QUARTZ');
  assert.equal(liA.classList.contains('is-dup-pulse'), true);
  clk.step(50);
  hud.pulseDuplicateWordFeedback('PINE');
  assert.equal(liA.classList.contains('is-dup-pulse'), false, 'second duplicate clears prior row pulse mark');
  assert.equal(liB.classList.contains('is-dup-pulse'), true);
  clk.step(120); clk.step(120);
  assert.equal(liB.classList.contains('is-dup-pulse'), false);
});

test('W1-S2-08 controller integration: new trace P wins over QUARTZ +95ms delay, Classic BATH/BATHS pays +5 once, and expiry/pause cancel delayed audio', () => {
  // Part A: Quartz fixture (QUARTZ +19 -> +50ms start P -> hold through +95ms/+500ms -> complete PINE +9 = 28)
  for (const motion of ['full', 'reduced']) {
    const env = makeFakeDom();
    const clk = createVirtualClock(0, 1734000000000);
    const ctrl = createGameController({
      document: env.doc, window: env.win, clock: clk, dict, cubesData: CUBES, specimensData: SPECS,
      storageBackend: makeBackend(), createCanvas: env.createCanvas,
    });
    try {
      ctrl.act('setMotion', motion);
      ctrl.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: QUARTZ_FACES, veinIndices: [1, 10], seed: 42 });
      ctrl.hooks.clearAudioLog();

      ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
      assert.equal(ctrl.getState().score, 19);
      if (motion === 'reduced') {
        assert.equal(env.byId.get('trace-text').textContent, 'QUARTZ +19', 'Reduced shows QUARTZ +19 immediately');
        assert.equal(env.byId.get('trace-result-badge').textContent, '✦ +5 Specimen!');
      } else {
        assert.equal(env.byId.get('trace-text').textContent, 'QUARTZ');
        assert.equal(env.byId.get('trace-result-badge').textContent, '+19');
        assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length, 0, 'Full delays specimen bonus cue until +95ms');
      }

      // At +50ms start P and hold past +95ms and +500ms
      ctrl.step(50);
      ctrl.act('tracePath', { path: [8], submit: false });
      assert.equal(env.byId.get('trace-text').textContent, 'P');
      ctrl.step(60); // +110ms (past +95ms)
      assert.equal(env.byId.get('trace-text').textContent, 'P', `[${motion}] P stays visible after +95ms`);
      assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'tracing', `[${motion}] phase stays tracing`);
      if (motion === 'full') {
        assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length, 0, 'Superseded QUARTZ never fires stale specimen bonus audio over P');
      }
      ctrl.step(200); ctrl.step(200);
      assert.equal(env.byId.get('trace-text').textContent, 'P', `[${motion}] P survives at +510ms`);

      // Finish PINE -> 28 total, and uninterrupted PINE settles to PINE +9 + ✦ +5 Specimen!
      ctrl.act('tracePath', { path: [8, 9, 10, 11], submit: true });
      assert.equal(ctrl.getState().score, 28);
      assert.equal(ctrl.getState().specimenCount, 2);
      ctrl.step(120);
      assert.equal(env.byId.get('trace-text').textContent, 'PINE +9', `[${motion}] uninterrupted PINE shows +9 total`);
      assert.equal(env.byId.get('trace-result-badge').textContent, '✦ +5 Specimen!');
      assert.equal(ctrl.ui.layoutHud.getActiveDomAnims(), 0, `[${motion}] active DOM anims settled to 0`);
      assert.ok(ctrl.hooks.getAudioLog().some((e) => e.cue === 'claim_specimen_bonus'), `[${motion}] uninterrupted PINE plays specimen bonus`);

      // Duplicate QUARTZ rejects at 28 and clears cleanly
      ctrl.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      assert.equal(ctrl.getState().score, 28);
      assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'reject');
    } finally {
      ctrl.destroy();
    }
  }

  // Part B: Classic BATH / ERAS / POIN / TLXY -> BATH (7), BATHS (11), BATHS (dup 11)
  const envB = makeFakeDom();
  const clkB = createVirtualClock(0, 1734000000000);
  const ctrlB = createGameController({
    document: envB.doc, window: envB.win, clock: clkB, dict, cubesData: CUBES, specimensData: SPECS,
    storageBackend: makeBackend(), createCanvas: envB.createCanvas,
  });
  try {
    ctrlB.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces: BATH_FACES, veinIndices: [], seed: 12 });
    ctrlB.hooks.clearAudioLog();

    // 1. BATH -> +7 (paid Specimen)
    ctrlB.act('tracePath', { path: [0, 1, 2, 3], submit: true });
    ctrlB.step(120);
    ctrlB.step(200); ctrlB.step(200); // flush polite announcer (400ms)
    assert.equal(ctrlB.getState().score, 7);
    assert.equal(ctrlB.getState().specimenCount, 1);
    assert.equal(envB.byId.get('trace-pill').getAttribute('data-phase'), 'specimen');
    assert.equal(envB.byId.get('trace-text').textContent, 'BATH +7');
    assert.equal(envB.byId.get('trace-result-badge').textContent, '✦ +5 Specimen!');
    const bathBonusCount = ctrlB.hooks.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length;
    assert.equal(bathBonusCount, 1, 'BATH plays specimen fifth chime once');
    const bathSpeech = ctrlB.ariaGrid.getAnnouncer().getLog().filter((e) => /BATH\b/i.test(e.text));
    assert.match(bathSpeech[0].text, /7 points.*Hot Springs Specimen/i, 'BATH announces paid Specimen');

    // 2. BATHS -> +4 (total 11, UNPAID same-card alias!)
    ctrlB.act('tracePath', { path: [0, 1, 2, 3, 7], submit: true });
    ctrlB.step(120);
    ctrlB.step(200); ctrlB.step(200);
    assert.equal(ctrlB.getState().score, 11);
    assert.equal(ctrlB.getState().specimenCount, 1, 'still only 1 distinct specimen card');
    assert.equal(envB.byId.get('trace-pill').getAttribute('data-phase'), 'claim', 'unpaid BATHS never enters specimen phase');
    assert.equal(envB.byId.get('trace-text').textContent, 'BATHS');
    assert.equal(envB.byId.get('trace-result-badge').textContent, '+4', 'unpaid BATHS shows +4 without +5 Specimen badge');
    assert.equal(ctrlB.hooks.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length, 1, 'unpaid BATHS does NOT play second specimen chime');
    const bathsSpeech = ctrlB.ariaGrid.getAnnouncer().getLog().filter((e) => /BATHS/i.test(e.text));
    assert.equal(/Hot Springs Specimen/i.test(bathsSpeech[0].text), false, 'unpaid BATHS does NOT announce paid Specimen');
    const ledgerRows = envB.byId.get('desktop-ledger-list').children;
    const bathRow = ledgerRows.find((r) => r.getAttribute('data-word') === 'BATH');
    const bathsRow = ledgerRows.find((r) => r.getAttribute('data-word') === 'BATHS');
    assert.ok(bathRow.children[0].textContent.startsWith('✦ '), 'BATH ledger row carries paid star');
    assert.equal(bathsRow.children[0].textContent.startsWith('✦ '), false, 'BATHS ledger row has no second paid star');

    // 3. Repeat BATHS -> rejected as duplicate, score stays 11
    ctrlB.act('tracePath', { path: [0, 1, 2, 3, 7], submit: true });
    assert.equal(ctrlB.getState().score, 11);
    assert.equal(envB.byId.get('trace-pill').getAttribute('data-phase'), 'reject');
    assert.equal(envB.byId.get('trace-text').textContent, 'Already claimed');
  } finally {
    ctrlB.destroy();
  }

  // Part C: Commit QUARTZ then expire at +50ms -> no stale delayed bonus audio/DOM fires during expiry or Assay
  const envC = makeFakeDom();
  const clkC = createVirtualClock(0, 1734000000000);
  const ctrlC = createGameController({
    document: envC.doc, window: envC.win, clock: clkC, dict, cubesData: CUBES, specimensData: SPECS,
    storageBackend: makeBackend(), createCanvas: envC.createCanvas,
  });
  try {
    ctrlC.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: QUARTZ_FACES, veinIndices: [1, 10], seed: 42 });
    ctrlC.hooks.clearAudioLog();
    ctrlC.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    ctrlC.step(50);
    ctrlC.act('finishRound', { immediateAssay: false });
    ctrlC.step(200);
    assert.equal(ctrlC.hooks.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length, 0, 'Expiry cancels pending delayed specimen audio');
    assert.equal(ctrlC.ui.layoutHud.getActiveDomAnims(), 0, 'Expiry leaves 0 active HUD anims');
    assert.equal(ctrlC.getState().score, 19);
  } finally {
    ctrlC.destroy();
  }
});

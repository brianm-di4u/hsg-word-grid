// W4-B06 (W5-S4-03 / ledger-echo-retirement) Node Verification:
// 1. Retains the exact accented ledger row and tally badge in ui.js and retires both on
//    replacement (40ms apart), removal/detachment, expiry (220ms & round expiry), cover
//    (Pause/Pre-start/Sheet/covered preview), reset (clearHudTimers/Title/fresh round),
//    and new claims / non-duplicate rejections.
// 2. Preserves the single written refusal ('Already claimed') at the preview without
//    accruing extra points and allows the next entry to succeed immediately.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createLayoutHudController, SCREENS as S } from '../src/js/ui.js';
import { createGameController } from '../src/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DICT_B64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
const CUBES = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));
const MAIN_CSS = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');

const QUARTZ_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const QUARTZ_PATH = [0, 1, 2, 3, 6];
const PINE_PATH = [8, 9, 10, 11];
const NEAR_PATH = [10, 5, 1, 2];

function advance(clk, ms) {
  let rem = ms;
  while (rem > 0) {
    const dt = Math.min(rem, 100);
    clk.step(dt);
    rem -= dt;
  }
}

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
        c.parentNode = node; c.isConnected = true; node.children.push(c); return c;
      },
      removeChild(c) {
        const i = node.children.indexOf(c);
        if (i >= 0) node.children.splice(i, 1);
        c.parentNode = null; c.isConnected = false;
        return c;
      },
      replaceChildren(...xs) {
        for (const c of node.children) { c.parentNode = null; c.isConnected = false; }
        node.children.length = 0;
        for (const c of xs) node.appendChild(c);
      },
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
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    location: { search: '?gl=0&art=0', protocol: 'http:', href: 'http://localhost/index.html?gl=0&art=0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  };
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'title-quick-4', 'title-quick-5', 'title-daily',
    'title-daily-label', 'title-daily-cue', 'title-specimen-peek', 'title-continue-wrap', 'btn-continue-game',
    'continue-game-meta', 'od1-title-banner', 'od1-title-msg', 'btn-od1-chip', 'btn-od1-dismiss',
    'btn-more-modes', 'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-hourglass-compact',
    'hud-hourglass-card', 'hud-hourglass-desktop', 'hud-hourglass-time', 'hud-hourglass-label', 'hud-hourglass-pct',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-pip',
    'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta', 'hud-trace-row', 'btn-trace-preview', 'trace-pill',
    'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge', 'tray-stage', 'tray-wrap',
    'sluice-canvas', 'aria-grid-mount', 'tray-cover-mask', 'veil-prestart', 'veil-paused', 'pause-rail',
    'expiry-banner', 'expiry-autobank', 'workbench-rail', 'desktop-ledger', 'desktop-ledger-count',
    'desktop-ledger-list', 'hud-deck', 'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-img', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'btn-pause-resume-rail', 'btn-pause-save-exit', 'btn-pause-daily-save', 'btn-pause-daily-finish',
    'btn-pause-restart', 'btn-pause-quit', 'btn-pause-wordcheck', 'btn-pause-wordcheck-label',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'assay-summary', 'assay-forensics', 'assay-s11-bar', 'assay-replay-bar', 'assay-heading',
    'assay-total-score', 'assay-rank-crest', 'assay-mode-badge', 'assay-rank-fill', 'assay-rank-meta',
    'assay-autobank-note', 'assay-best-note', 'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-nearmiss-ico', 'btn-s10-inspect', 'btn-s10-inspect-label',
    'btn-assay-toggle', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-copy-daily', 'assay-word-list',
    'assay-def-box', 'assay-s11-label', 'assay-s11-score', 'nk08-filter-text', 'btn-nk08-clear',
    'assay-od1-pill', 'assay-od1-footer', 'assay-specimen-box', 'rival-showdown-box', 'rival-outcome-seal',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'practice-mark', 'back-guard-note', 'aria-live-polite', 'aria-live-assertive',
  ];
  for (const id of ids) makeNode('div', id);
  const canvas = makeNode('canvas', 'sluice-canvas');
  canvas.width = 336; canvas.height = 336; canvas.getContext = () => makeCtx();
  byId.set('sluice-canvas', canvas);
  return {
    doc, win, byId, makeNode,
    createCanvas: () => { const c = makeNode('canvas'); c.width = 336; c.height = 336; c.getContext = () => makeCtx(); return c; },
  };
}

const dict = await loadDict(DICT_B64);

test('W5-S4-03 unit: exact dupRow and dupBadge retire on replacement (40ms), removal, expiry, cover, and reset', () => {
  const env = makeFakeDom();
  const clk = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 0, initialEpochMs: 1734000000000 });
  const hud = createLayoutHudController({ document: env.doc, window: env.win, clock: clk });
  hud.setScreen(S.S07_ACTIVE_PLAY);

  const list = env.byId.get('desktop-ledger-list');
  const badge = env.byId.get('hud-words-badge');
  const liQ = env.doc.createElement('li'); liQ.setAttribute('data-word', 'QUARTZ'); list.appendChild(liQ);
  const liP = env.doc.createElement('li'); liP.setAttribute('data-word', 'PINE'); list.appendChild(liP);

  // 1. Back-to-back replacement 40ms apart: only the newest row echoes and timer resets to 220ms from PINE
  hud.pulseDuplicateWordFeedback('QUARTZ');
  assert.equal(liQ.classList.contains('is-dup-pulse'), true, 'QUARTZ row accented initially');
  assert.equal(liP.classList.contains('is-dup-pulse'), false, 'PINE row unaccented initially');
  assert.equal(badge.classList.contains('is-dup-pulse'), true, 'tally badge accented initially');

  advance(clk, 40);
  hud.pulseDuplicateWordFeedback('PINE');
  assert.equal(liQ.classList.contains('is-dup-pulse'), false, 'replacement clears QUARTZ immediately');
  assert.equal(liP.classList.contains('is-dup-pulse'), true, 'replacement accents PINE');
  assert.equal(badge.classList.contains('is-dup-pulse'), true, 'tally badge stays accented for PINE');

  // At +180ms after PINE (220ms since QUARTZ): old QUARTZ timer must not prematurely clear PINE
  advance(clk, 180);
  assert.equal(liQ.classList.contains('is-dup-pulse'), false);
  assert.equal(liP.classList.contains('is-dup-pulse'), true, 'PINE still echoing at +180ms');
  assert.equal(badge.classList.contains('is-dup-pulse'), true, 'tally badge still echoing at +180ms');

  // At +220ms after PINE (+40ms more): both PINE and badge clear cleanly
  advance(clk, 40);
  assert.equal(liQ.classList.contains('is-dup-pulse'), false);
  assert.equal(liP.classList.contains('is-dup-pulse'), false, 'PINE clears at 220ms');
  assert.equal(badge.classList.contains('is-dup-pulse'), false, 'tally badge clears at 220ms');

  // 2. Removal before replacement & removal before clearHudTimers & removal before updateHudSlots
  hud.pulseDuplicateWordFeedback('QUARTZ');
  advance(clk, 20);
  list.removeChild(liQ);
  advance(clk, 20);
  hud.pulseDuplicateWordFeedback('PINE');
  assert.equal(liQ.classList.contains('is-dup-pulse'), false, 'detached QUARTZ row cleared on replacement');
  assert.equal(liP.classList.contains('is-dup-pulse'), true);
  advance(clk, 260);
  assert.equal(liP.classList.contains('is-dup-pulse'), false);
  assert.equal(badge.classList.contains('is-dup-pulse'), false);

  list.appendChild(liQ);
  hud.pulseDuplicateWordFeedback('QUARTZ');
  advance(clk, 20);
  list.removeChild(liQ);
  hud.clearHudTimers();
  assert.equal(liQ.classList.contains('is-dup-pulse'), false, 'detached QUARTZ row cleared on clearHudTimers');
  assert.equal(badge.classList.contains('is-dup-pulse'), false);

  list.appendChild(liQ);
  hud.pulseDuplicateWordFeedback('QUARTZ');
  advance(clk, 20);
  list.removeChild(liQ);
  hud.updateHudSlots({ mode: 'solo', wordCount: 1, score: 9 });
  assert.equal(liQ.classList.contains('is-dup-pulse'), false, 'detached QUARTZ row cleared on updateHudSlots');
  assert.equal(badge.classList.contains('is-dup-pulse'), false, 'tally badge cleared when accented row is removed');

  // Detached/replaced badge element still cleared via retained reference
  list.appendChild(liQ);
  const oldBadge = env.byId.get('hud-words-badge');
  hud.pulseDuplicateWordFeedback('QUARTZ');
  oldBadge.isConnected = false;
  const freshBadge = env.makeNode('span', 'hud-words-badge');
  env.byId.set('hud-words-badge', freshBadge);
  hud.clearHudTimers();
  assert.equal(oldBadge.classList.contains('is-dup-pulse'), false, 'retained old badge cleared even after DOM replacement');
  assert.equal(freshBadge.classList.contains('is-dup-pulse'), false);

  // 3. Cover, expiry, reset, and new-claim / non-duplicate reject transitions
  const transitions = [
    ['pause cover', () => hud.setScreen(S.S08_PAUSED_VEILED)],
    ['prestart cover', () => hud.setScreen(S.S06_PRE_START_VEILED)],
    ['sheet cover', () => hud.setScreen(S.S05_RULES_AND_SETTINGS)],
    ['round expiry', () => hud.setScreen(S.S09_EXPIRY_AUTO_COMMIT)],
    ['assay summary', () => hud.setScreen(S.S10_ASSAY_BEAT1_2_SUMMARY)],
    ['title reset', () => hud.setScreen(S.S02_TITLE_BENCH)],
    ['covered preview', () => hud.updateTracePreview({ phase: 'covered' })],
    ['new claim preview', () => hud.updateTracePreview({ phase: 'claim', word: 'NEAR', points: 6, veinHits: 2 })],
    ['other reject preview', () => hud.updateTracePreview({ phase: 'reject', reason: 'not_in_list', gridSize: 4 })],
  ];
  for (const [label, fn] of transitions) {
    hud.setScreen(S.S07_ACTIVE_PLAY);
    hud.pulseDuplicateWordFeedback('PINE');
    assert.equal(liP.classList.contains('is-dup-pulse'), true, `${label}: pre-state row accented`);
    assert.equal(freshBadge.classList.contains('is-dup-pulse'), true, `${label}: pre-state badge accented`);
    advance(clk, 40);
    fn();
    assert.equal(liP.classList.contains('is-dup-pulse'), false, `${label}: row cleared immediately`);
    assert.equal(freshBadge.classList.contains('is-dup-pulse'), false, `${label}: badge cleared immediately`);
    advance(clk, 260);
    assert.equal(liP.classList.contains('is-dup-pulse'), false, `${label}: no late stale timer`);
    assert.equal(freshBadge.classList.contains('is-dup-pulse'), false, `${label}: badge stays clear`);
  }
});

test('W5-S4-03 controller recovery: 40ms back-to-back QUARTZ/PINE duplicates, mid-echo claim, pause, exit & fresh round', () => {
  for (const motion of ['full', 'reduced']) {
    const env = makeFakeDom();
    const clk = createVirtualClock({ mode: 'frozen_deterministic', initialNowMs: 0, initialEpochMs: 1734000000000 });
    const ctrl = createGameController({
      document: env.doc, window: env.win, clock: clk, dict, cubesData: CUBES, specimensData: SPECS,
      storageBackend: makeBackend(), createCanvas: env.createCanvas,
    });
    try {
      ctrl.act('setMotion', motion);
      ctrl.act('setForcedBoard', {
        mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
        faces: QUARTZ_FACES, veinIndices: [1, 10], seed: 42,
      });

      const list = env.byId.get('desktop-ledger-list');
      const badge = env.byId.get('hud-words-badge');
      const rowFor = (w) => list.children.find((li) => li.getAttribute('data-word') === w) || null;
      const pulsedWords = () => list.children.filter((li) => li.classList.contains('is-dup-pulse')).map((li) => li.getAttribute('data-word'));

      // Seed visible ledger with QUARTZ (19) and PINE (9 -> 28 total)
      ctrl.act('tracePath', { path: QUARTZ_PATH, submit: true });
      ctrl.act('tracePath', { path: PINE_PATH, submit: true });
      advance(clk, 250);
      assert.equal(ctrl.getState().score, 28, `[${motion}] baseline score 28`);
      const qRow = rowFor('QUARTZ');
      const pRow = rowFor('PINE');
      assert.ok(qRow && pRow, `[${motion}] both QUARTZ and PINE present in ledger`);

      // Reject QUARTZ, then PINE 40ms later
      ctrl.hooks.clearAudioLog();
      ctrl.act('tracePath', { path: QUARTZ_PATH, submit: true });
      assert.equal(ctrl.getState().score, 28, `[${motion}] duplicate QUARTZ adds 0 points`);
      assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'reject');
      assert.equal(env.byId.get('trace-text').textContent, 'Already claimed', `[${motion}] single written refusal at preview`);
      assert.deepEqual(pulsedWords(), ['QUARTZ'], `[${motion}] only QUARTZ row echoes`);
      assert.equal(badge.classList.contains('is-dup-pulse'), true, `[${motion}] badge echoes on QUARTZ`);
      assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.cue === 'reject_already_claimed').length, 1);

      advance(clk, 40);
      ctrl.act('tracePath', { path: PINE_PATH, submit: true });
      assert.equal(ctrl.getState().score, 28, `[${motion}] duplicate PINE adds 0 points`);
      assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'reject');
      assert.equal(env.byId.get('trace-text').textContent, 'Already claimed', `[${motion}] written refusal preserved`);
      assert.deepEqual(pulsedWords(), ['PINE'], `[${motion}] only PINE row echoes after 40ms replacement`);
      assert.equal(qRow.classList.contains('is-dup-pulse'), false, `[${motion}] QUARTZ row cleared immediately`);
      assert.equal(badge.classList.contains('is-dup-pulse'), true, `[${motion}] badge echoes on PINE`);
      assert.equal(ctrl.hooks.getAudioLog().filter((e) => e.cue === 'reject_already_claimed').length, 2);

      // +180ms after PINE: still echoing PINE only
      advance(clk, 180);
      assert.deepEqual(pulsedWords(), ['PINE']);
      assert.equal(badge.classList.contains('is-dup-pulse'), true);

      // +40ms more (+220ms after PINE): all cleared
      advance(clk, 40);
      assert.deepEqual(pulsedWords(), [], `[${motion}] no row stays highlighted after echo ends`);
      assert.equal(badge.classList.contains('is-dup-pulse'), false, `[${motion}] badge clears after echo ends`);
      assert.equal(ctrl.getState().score, 28);

      // Mid-echo next entry (NEAR +6 = 34) works immediately and retires detached rows + badge
      ctrl.act('tracePath', { path: QUARTZ_PATH, submit: true });
      advance(clk, 40);
      const detachedQ = rowFor('QUARTZ');
      assert.equal(detachedQ.classList.contains('is-dup-pulse'), true);
      ctrl.act('tracePath', { path: NEAR_PATH, submit: true });
      assert.equal(ctrl.getState().score, 34, `[${motion}] next entry NEAR scores +6 -> 34 immediately`);
      assert.equal(detachedQ.classList.contains('is-dup-pulse'), false, `[${motion}] detached row stripped on renderLedger`);
      assert.equal(badge.classList.contains('is-dup-pulse'), false, `[${motion}] badge cleared on new claim`);
      assert.deepEqual(pulsedWords(), []);

      // Repeat with Pause cover before echo ends
      ctrl.act('tracePath', { path: PINE_PATH, submit: true });
      advance(clk, 40);
      assert.deepEqual(pulsedWords(), ['PINE']);
      ctrl.act('pause');
      assert.deepEqual(pulsedWords(), [], `[${motion}] Pause cover clears row echo immediately`);
      assert.equal(badge.classList.contains('is-dup-pulse'), false, `[${motion}] Pause cover clears badge immediately`);
      advance(clk, 260);
      ctrl.act('resume');
      assert.deepEqual(pulsedWords(), []);
      assert.equal(badge.classList.contains('is-dup-pulse'), false);

      // Repeat with Exit to Title and Fresh Round before echo ends
      ctrl.act('tracePath', { path: QUARTZ_PATH, submit: true });
      advance(clk, 40);
      ctrl.act('tracePath', { path: PINE_PATH, submit: true });
      advance(clk, 40);
      const exitingPineRow = rowFor('PINE');
      assert.equal(exitingPineRow.classList.contains('is-dup-pulse'), true);
      ctrl.act('returnToTitle');
      assert.equal(exitingPineRow.classList.contains('is-dup-pulse'), false, `[${motion}] exit clears exact accented row`);
      assert.equal(badge.classList.contains('is-dup-pulse'), false, `[${motion}] exit clears tally badge`);

      // Fresh round before 220ms would have elapsed -> no stale highlight, next entry works immediately
      ctrl.act('setForcedBoard', {
        mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
        faces: QUARTZ_FACES, veinIndices: [1, 10], seed: 42,
      });
      assert.equal(ctrl.getState().score, 0);
      assert.equal(badge.classList.contains('is-dup-pulse'), false);
      assert.deepEqual(pulsedWords(), []);
      advance(clk, 260);
      assert.equal(badge.classList.contains('is-dup-pulse'), false);
      ctrl.act('tracePath', { path: QUARTZ_PATH, submit: true });
      assert.equal(ctrl.getState().score, 19, `[${motion}] fresh round entry works immediately`);
      assert.equal(badge.classList.contains('is-dup-pulse'), false);
      assert.deepEqual(pulsedWords(), []);
    } finally {
      ctrl.destroy();
    }
  }
});

test('W5-S4-03 CSS: duplicate echo defines static border accent and forced-colors Highlight rule', () => {
  assert.match(MAIN_CSS, /\.hud-words\.is-dup-pulse\{[^}]*border-color:var\(--ink\)/);
  assert.match(MAIN_CSS, /\.ledger-row\.is-dup-pulse\{[^}]*border-color:var\(--ink\)/);
  assert.match(MAIN_CSS, /@media \(forced-colors: active\)\{[\s\S]*\.hud-words\.is-dup-pulse,\.ledger-row\.is-dup-pulse\{border-color:Highlight\}/);
});

// W3-B04 (W5-P-N02 / qs-resume-one-escape)
// Node Guard Suite:
//   1. Single Escape from Pause resumes with typed PINE AND tapped [8,9,10,11] preserved
//      across input, rig, renderer, ARIA, and trace preview, matching Resume Dig parity,
//      and submits once to reach 28 (after QUARTZ=19) across both button pause and blur/hide.
//   2. Separate live Escape clears ONLY the word without pausing; second Escape pauses.
//   3. Held Escape repeats (repeat: true) NEVER cascade across clear -> pause -> resume loops
//      or dismiss-confirm -> clear -> pause.
//   4. Pause veil strips ARIA/preview/clock with zero free peek or hidden speech while covered.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

let CACHED_DICT = null;
async function getDict() {
  if (!CACHED_DICT) CACHED_DICT = await loadDict(DICT_B64_TEXT);
  return CACHED_DICT;
}

const FIXTURE_4X4 = Object.freeze([
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
]);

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

function makeDom(clock, { honorStopImmediate = true } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mutations = [];

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    body: null,
    createElement: createEl,
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => doc.body?.querySelector(sel) || null,
    querySelectorAll: (sel) => doc.body?.querySelectorAll(sel) || [],
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      let stopped = false;
      const e = {
        defaultPrevented: false,
        repeat: false,
        target: doc.activeElement || doc.body,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() { stopped = true; },
        ...ev,
      };
      for (const fn of [...(docListeners.get(e.type) || [])]) {
        if (honorStopImmediate && stopped) break;
        fn(e);
      }
      return e;
    },
  };

  function matchesSimple(el, sel) {
    if (!sel) return false;
    const s = sel.trim();
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    const attrM = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (attrM) return attrM[2] === undefined ? el.hasAttribute(attrM[1]) : el.getAttribute(attrM[1]) === attrM[2];
    return el.tagName.toLowerCase() === s.toLowerCase();
  }

  function createEl(tag, id = '') {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    let textVal = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      parentNode: null,
      children,
      value: '',
      disabled: false,
      scrollTop: 0,
      scrollLeft: 0,
      scrollWidth: 0,
      style: { _props: new Map(), setProperty(k, v) { this._props.set(k, String(v)); }, getPropertyValue(k) { return this._props.get(k) || ''; } },
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) { const next = on === undefined ? !classes.has(c) : Boolean(on); if (next) classes.add(c); else classes.delete(c); return next; },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { const old = attrs.get('id'); if (old && byId.get(old) === el) byId.delete(old); attrs.set(String('id'), String(v)); if (v) byId.set(String(v), el); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get isConnected() { let p = el; while (p) { if (p === doc.body || p === doc.documentElement) return true; p = p.parentNode; } return false; },
      get firstChild() { return children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return textVal; },
      set textContent(v) {
        textVal = String(v ?? '');
        if (el.id === 'sr-live-polite' || el.id === 'sr-live-assertive') {
          mutations.push({ tMs: clock.now(), region: el.id === 'sr-live-polite' ? 'polite' : 'assertive', text: textVal });
        }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode?.removeChild) c.parentNode.removeChild(c); c.parentNode = el; children.push(c); return c; },
      insertBefore(c, ref) {
        if (c.parentNode?.removeChild) c.parentNode.removeChild(c);
        c.parentNode = el;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, c);
        else children.push(c);
        return c;
      },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) { children.splice(i, 1); c.parentNode = null; } return c; },
      replaceChildren(...ns) { while (children.length) el.removeChild(children[0]); ns.forEach((n) => el.appendChild(n)); },
      contains(target) { if (target === el) return true; return children.some((c) => c.contains?.(target)); },
      closest(sel) {
        let p = el;
        while (p) {
          if (sel.split(',').some((s) => matchesSimple(p, s))) return p;
          p = p.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        const parts = sel.split(',').map((p) => p.trim());
        for (const c of children) {
          if (parts.some((p) => matchesSimple(c, p))) return c;
          const sub = c.querySelector?.(sel);
          if (sub) return sub;
        }
        return null;
      },
      querySelectorAll(sel) {
        const parts = sel.split(',').map((p) => p.trim());
        const out = [];
        for (const c of children) {
          if (parts.some((p) => matchesSimple(c, p))) out.push(c);
          if (c.querySelectorAll) out.push(...c.querySelectorAll(sel));
        }
        return out;
      },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { defaultPrevented: false, target: el, currentTarget: el, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return e;
      },
      focus() {
        const prev = doc.activeElement;
        doc.activeElement = el;
        if (prev && prev !== el) prev.dispatchEvent?.({ type: 'focusout', target: prev, relatedTarget: el });
        el.dispatchEvent?.({ type: 'focusin', target: el, relatedTarget: prev });
      },
      click() {
        el.focus();
        return el.dispatchEvent({ type: 'click', detail: 1 });
      },
      getBoundingClientRect() { return { left: 0, top: 0, width: 336, height: 336, right: 336, bottom: 336 }; },
      setPointerCapture() {},
      releasePointerCapture() {},
      scrollIntoView() {},
    };
    if (id) el.id = id;
    return el;
  }

  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);

  const buttonIds = new Set([
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-glint', 'btn-trace-preview',
    'btn-pause-resume-rail', 'btn-pause-quit', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'btn-finish-assay', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
  ]);
  const ids = [
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'app', 'screen-boot', 'screen-title', 'screen-workbench',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-hourglass-compact',
    'hud-hourglass-card', 'hud-hourglass-desktop', 'hud-hourglass-label', 'hud-hourglass-time', 'hud-hourglass-pct',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-badge-slot', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'tray-stage', 'tray-wrap', 'sluice-canvas', 'aria-grid-mount',
    'veil-prestart', 'veil-paused', 'expiry-banner', 'expiry-autobank',
    'hud-deck', 'btn-pause', 'btn-mute', 'ico-mute-use', 'practice-mark',
    'btn-rival-pip', 'rival-pip-img', 'rival-pip-monogram', 'rival-pip-count',
    'btn-glint', 'glint-count', 'nk06-classic-plate', 'btn-rotate-ccw', 'btn-rotate-cw',
    'workbench-rail', 'desktop-ledger', 'desktop-ledger-count', 'desktop-ledger-list',
    'confirm-relaxed', 'btn-relaxed-confirm-yes', 'btn-relaxed-confirm-no',
    'pause-rail', 'btn-pause-resume-rail', 'pause-save-status', 'pause-save-status-text',
    'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit', 'btn-pause-wordcheck',
    'btn-pause-wordcheck-label', 'btn-pause-restart', 'btn-pause-restart-label', 'btn-pause-quit',
    'pause-inline-confirm', 'pause-confirm-text', 'btn-pause-confirm-yes', 'btn-pause-confirm-no',
    'prule-trace', 'prule-score', 'assay-s11-bar', 'btn-assay-toggle', 'assay-s11-label',
    'btn-nk08-clear', 'nk08-filter-text', 'assay-od1-pill', 'btn-assay-rotate',
    'assay-summary', 'assay-heading', 'assay-mode-badge', 'assay-total-score', 'assay-rank-crest',
    'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-ico', 'assay-nearmiss-text',
    'assay-rival-box', 'rival-showdown-img', 'rival-showdown-monogram', 'rival-showdown-name',
    'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list',
    'btn-heartbreaker', 'heartbreaker-text', 'assay-specimen-box',
    'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label', 'btn-assay-open-case',
    'assay-od1-footer', 'assay-forensics', 'assay-tabs', 'ftab-finds', 'ftab-near', 'ftab-veins', 'ftab-all',
    'assay-hint-line', 'assay-def-card', 'assay-def-word', 'assay-def-badge', 'assay-def-body', 'btn-assay-wordcheck',
    'assay-word-list', 'assay-next-dig', 'next-dig-text', 'btn-next-dig', 'btn-next-dig-label',
    'assay-replay-bar', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-wordcheck-mini', 'btn-assay-title',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
  ];
  for (const id of ids) {
    const el = createEl(buttonIds.has(id) ? 'button' : 'div', id);
    doc.body.appendChild(el);
  }
  byId.get('confirm-relaxed').appendChild(byId.get('btn-relaxed-confirm-yes'));
  byId.get('confirm-relaxed').appendChild(byId.get('btn-relaxed-confirm-no'));
  byId.get('pause-inline-confirm').appendChild(byId.get('btn-pause-confirm-yes'));
  byId.get('pause-inline-confirm').appendChild(byId.get('btn-pause-confirm-no'));
  byId.get('pause-rail').appendChild(byId.get('btn-pause-resume-rail'));
  byId.get('pause-rail').appendChild(byId.get('pause-inline-confirm'));

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { search: '?gl=0&art=0', protocol: 'http:', origin: 'http://localhost', host: 'localhost', pathname: '/' },
    navigator: { userAgent: 'Mozilla/5.0' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
  };

  return { doc, win, byId, mutations };
}

async function mountFixture({ honorStopImmediate = true } = {}) {
  const dict = await getDict();
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 10000, initialEpochMs: Date.UTC(2026, 11, 12, 16, 0, 0) });
  const dom = makeDom(clock, { honorStopImmediate });
  const ctrl = createGameController({
    document: dom.doc,
    window: dom.win,
    clock,
    dict,
    cubesData: CUBES_JSON,
    specimensData: SPECIMENS_JSON,
    storageBackend: makeMemoryStorage(),
    canvas: makeMockCanvas(),
    createCanvas: makeMockCanvas,
    forceWebGL: 'off',
    syncBoot: true,
    artOff: true,
  });
  ctrl.act('setForcedBoard', {
    faces: [...FIXTURE_4X4],
    veinIndices: [1, 10],
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    seed: 42,
  });
  ctrl.step(50);
  // Bank QUARTZ once -> 19 points
  for (const ch of 'QUARTZ') dom.doc.dispatchEvent({ type: 'keydown', key: ch, code: `Key${ch}` });
  dom.doc.dispatchEvent({ type: 'keydown', key: 'Enter', code: 'Enter' });
  assert.equal(ctrl.getState().score, 19, 'fixture starts with QUARTZ banked at 19');
  return { ctrl, clock, ...dom };
}

test('W5-P-N02 (qs-resume-one-escape): Escape from Pause preserves typed PINE and tapped [8,9,10,11] across button, blur, and hide', async () => {
  // Run BOTH with real stopImmediatePropagation AND without it (verifying event-consumption defense-in-depth).
  for (const honorStopImmediate of [true, false]) {
    // 1. Typed PINE paused via #btn-pause, resumed via Escape -> Enter reaches 28 once
    {
      const env = await mountFixture({ honorStopImmediate });
      for (const ch of 'PINE') env.doc.dispatchEvent({ type: 'keydown', key: ch, code: `Key${ch}` });
      const before = env.ctrl.getState();
      assert.equal(before.activeWord, 'PINE');
      const expectedRoute = [...before.activeChain];
      assert.equal(expectedRoute.length, 4);

      env.byId.get('btn-pause').click();
      assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED');
      assert.equal(env.ctrl.getState().veiled, true);
      assert.equal(env.byId.get('btn-trace-preview').getAttribute('aria-label'), 'Sluice tray covered');
      assert.equal(env.ctrl.ariaGrid.getElement().querySelectorAll('[role="gridcell"]').length, 0, 'no gridcells leaked while paused');
      const remPaused = env.ctrl.getState().remainingMs;
      const mutCountPaused = env.mutations.length;
      env.ctrl.step(2000);
      assert.equal(env.ctrl.getState().remainingMs, remPaused, 'clock frozen while paused');
      assert.equal(env.mutations.length, mutCountPaused, 'zero hidden speech while paused');

      // Single Escape resumes WITHOUT clearing PINE!
      const esc = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape' });
      assert.equal(esc.defaultPrevented, true, 'Escape consumed once');
      const resumed = env.ctrl.getState();
      assert.equal(resumed.screen, 'S07_ACTIVE_PLAY', `honorStop=${honorStopImmediate}: Escape resumes to active play`);
      assert.equal(resumed.veiled, false);
      assert.equal(resumed.activeWord, 'PINE', `honorStop=${honorStopImmediate}: Escape resume preserves typed PINE`);
      assert.deepEqual(resumed.activeChain, expectedRoute, 'exact route preserved');
      assert.deepEqual(env.ctrl.rig.getFrameState().tracePath, expectedRoute, 'rig visual tracePath restored on resume');
      assert.equal(env.byId.get('trace-text').textContent, 'PINE', 'preview displays PINE after Escape resume');
      assert.notEqual(env.doc.activeElement?.id, 'btn-pause', 'focus returns to active input target, not Pause button');

      // Clock ticks normally once resumed (virtual clock clamps single step to 200ms)
      for (let i = 0; i < 5; i++) env.ctrl.step(200);
      assert.equal(env.ctrl.getState().remainingMs, remPaused - 1000, 'clock starts ticking once after Escape resume');

      // Enter submits PINE once -> 28
      env.doc.dispatchEvent({ type: 'keydown', key: 'Enter', code: 'Enter' });
      assert.equal(env.ctrl.getState().score, 28, 'Enter reaches 28 once after Escape resume');
      assert.equal(env.ctrl.getState().wordCount, 2);
      env.ctrl.destroy();
    }

    // 2. Typed PINE paused via window blur & visibilitychange, resumed via Escape vs Resume Dig parity
    for (const pauseVia of ['blur', 'hidden']) {
      for (const resumeVia of ['escape', 'button']) {
        const env = await mountFixture({ honorStopImmediate });
        for (const ch of 'PINE') env.doc.dispatchEvent({ type: 'keydown', key: ch, code: `Key${ch}` });
        const expectedRoute = [...env.ctrl.getState().activeChain];

        if (pauseVia === 'blur') {
          env.win.dispatchEvent({ type: 'blur' });
        } else {
          env.doc.hidden = true;
          env.doc.dispatchEvent({ type: 'visibilitychange' });
          env.doc.hidden = false;
          env.doc.dispatchEvent({ type: 'visibilitychange' });
        }
        assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED', `${pauseVia} pauses round`);

        if (resumeVia === 'escape') {
          env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape' });
        } else {
          env.byId.get('btn-pause-resume-rail').click();
        }
        const st = env.ctrl.getState();
        assert.equal(st.screen, 'S07_ACTIVE_PLAY', `${pauseVia}->${resumeVia} resumes`);
        assert.equal(st.activeWord, 'PINE', `${pauseVia}->${resumeVia} preserves PINE`);
        assert.deepEqual(st.activeChain, expectedRoute, `${pauseVia}->${resumeVia} preserves exact route`);
        assert.deepEqual(env.ctrl.rig.getFrameState().tracePath, expectedRoute, `${pauseVia}->${resumeVia} restores rig tracePath`);
        assert.equal(env.byId.get('trace-text').textContent, 'PINE', `${pauseVia}->${resumeVia} restores preview`);

        env.doc.dispatchEvent({ type: 'keydown', key: 'Enter', code: 'Enter' });
        assert.equal(env.ctrl.getState().score, 28, `${pauseVia}->${resumeVia} Enter reaches 28 once`);
        assert.equal(env.ctrl.getState().wordCount, 2);
        env.ctrl.destroy();
      }
    }

    // 3. Tapped PINE [8,9,10,11] paused via button & blur, resumed via Escape vs Resume Dig -> preview submit reaches 28 once
    for (const resumeVia of ['escape', 'button']) {
      const env = await mountFixture({ honorStopImmediate });
      for (let i = 0; i < 4; i++) {
        env.ctrl.input.tapCube([8, 9, 10, 11][i], { ts: env.clock.now() + i * 250, source: 'tap' });
      }
      assert.deepEqual(env.ctrl.getState().activeChain, [8, 9, 10, 11]);
      assert.equal(env.ctrl.getState().activeWord, 'PINE');

      env.byId.get('btn-pause').click();
      assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED');

      if (resumeVia === 'escape') {
        env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape' });
      } else {
        env.byId.get('btn-pause-resume-rail').click();
      }
      assert.equal(env.ctrl.getState().screen, 'S07_ACTIVE_PLAY');
      assert.deepEqual(env.ctrl.getState().activeChain, [8, 9, 10, 11], `tapped ${resumeVia} preserves exact [8,9,10,11]`);
      assert.deepEqual(env.ctrl.rig.getFrameState().tracePath, [8, 9, 10, 11], `tapped ${resumeVia} restores rig tracePath`);
      assert.equal(env.byId.get('trace-text').textContent, 'PINE');

      env.byId.get('btn-trace-preview').click();
      assert.equal(env.ctrl.getState().score, 28, `tapped ${resumeVia} submit reaches 28 once`);
      assert.deepEqual(env.ctrl.getState().claimedPaths[1].path, [8, 9, 10, 11]);
      env.ctrl.destroy();
    }
  }
});

test('W5-P-N02 (qs-resume-one-escape): live Escape clears only the word and held Escape repeats cannot cascade', async () => {
  const env = await mountFixture({ honorStopImmediate: true });

  // 1. Live unfinished PINE -> Escape clears ONLY PINE (does NOT pause); repeats do NOT pause!
  for (const ch of 'PINE') env.doc.dispatchEvent({ type: 'keydown', key: ch, code: `Key${ch}` });
  assert.equal(env.ctrl.getState().activeWord, 'PINE');

  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: false });
  assert.equal(env.ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'live Escape stays in active play');
  assert.deepEqual(env.ctrl.getState().activeChain, [], 'live Escape clears only the chain');

  // Held repeats after clearing MUST NOT cascade into Pause!
  for (let i = 0; i < 4; i++) {
    const rep = env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: true });
    assert.equal(rep.defaultPrevented, true, 'repeat Escape prevented');
  }
  assert.equal(env.ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'held Escape repeats never pause after clear');

  // 2. Fresh Escape on empty tray pauses; held repeats NEVER resume in a loop!
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: false });
  assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED', 'fresh Escape on empty tray pauses');
  for (let i = 0; i < 4; i++) {
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: true });
  }
  assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED', 'held Escape repeats never resume in a loop');

  // 3. Fresh Escape from Pause resumes; held repeats NEVER re-pause!
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: false });
  assert.equal(env.ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'fresh Escape resumes from Pause');
  for (let i = 0; i < 4; i++) {
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: true });
  }
  assert.equal(env.ctrl.getState().screen, 'S07_ACTIVE_PLAY', 'held Escape repeats never re-pause after resume');

  // 4. Inline confirm over paused state: Escape dismisses ONLY confirm, repeats do NOT resume!
  env.byId.get('btn-pause').click();
  env.byId.get('btn-pause-quit').click();
  assert.equal(env.ctrl.ui.focus.hasInlineConfirm(), true, 'pause inline confirm opened');
  env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: false });
  assert.equal(env.ctrl.ui.focus.hasInlineConfirm(), false, 'Escape dismissed inline confirm');
  assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED', 'still paused after dismissing confirm');
  for (let i = 0; i < 3; i++) {
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', repeat: true });
  }
  assert.equal(env.ctrl.getState().screen, 'S08_PAUSED_VEILED', 'held Escape repeats never resume after dismissing confirm');

  env.ctrl.destroy();
});

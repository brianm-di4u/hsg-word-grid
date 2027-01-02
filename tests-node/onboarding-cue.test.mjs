// W2-B02 (W1-S5-11) Node Regression: Launch-modality adaptive onboarding cue,
// Tap-Only finish cue (no drag), non-oracle tap/keyboard submission affordance,
// accessible preview submit naming, and Visit-1 ghost trace cancellation on cursor move.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatAdaptiveOnboardingCue, formatTracePreviewModel } from '../src/js/ui.js';
import { formatTracePreviewAriaLabel } from '../src/js/aria-grid.js';
import { createGameController } from '../src/js/main.js';
import { loadDict } from '../src/js/dict.js';
import { createVirtualClock } from '../src/js/clock.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dictB64 = fs.readFileSync(path.join(rootDir, 'data/dict.b64.txt'), 'utf8').trim();
const cubesData = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/cubes.json'), 'utf8'));
const specData = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/specimens.json'), 'utf8'));
const dict = await loadDict(dictB64);

function makeFakeDom() {
  const byId = new Map();
  const docListeners = new Map();
  const mk = (tag = 'div', id = '') => {
    const attrs = new Map();
    const classes = new Set();
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      tabIndex: 0,
      textContent: '',
      value: '',
      children: [],
      parentNode: null,
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, f) { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'hidden') this.hidden = true; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); if (k === 'hidden') this.hidden = false; },
      hasAttribute(k) { return attrs.has(k) || (k === 'hidden' && this.hidden); },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) {
        const e = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of [...(listeners.get(e.type) || [])]) fn(e);
        return true;
      },
      click(ev = {}) { return this.dispatchEvent({ type: 'click', ...ev }); },
      focus() { doc.activeElement = el; },
      contains(o) { if (o === el) return true; return this.children.some((c) => c.contains?.(o)); },
      appendChild(c) { c.parentNode = el; this.children.push(c); return c; },
      removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); if (c) c.parentNode = null; return c; },
      replaceChildren(...ns) { this.children = []; ns.forEach((n) => this.appendChild(n)); },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 320, right: 320, bottom: 320 }; },
      setPointerCapture() {},
      releasePointerCapture() {},
    };
    if (id) byId.set(id, el);
    return el;
  };
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'boot-status',
    'od1-title-banner', 'od1-title-text', 'btn-od1-dismiss', 'btn-od1-chip',
    'title-specimen-peek', 'title-specimen-peek-text', 'btn-continue-game', 'continue-cta-main', 'continue-cta-meta',
    'btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'btn-more-modes',
    'title-modes', 'btn-high-scores', 'btn-drawer-scores', 'link-high-scores', 'btn-share-score', 'share-score-value',
    'btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'hud-hourglass-compact',
    'hud-hourglass-card', 'hud-hourglass-desktop', 'hud-hourglass-label', 'hud-hourglass-time', 'hud-hourglass-pct',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count',
    'hud-rank-fill', 'hud-rank-delta', 'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text',
    'trace-badge-slot', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'tray-stage', 'tray-wrap', 'sluice-canvas', 'aria-grid-mount',
    'veil-prestart', 's06-mode-tag', 's06-date-stamp', 's06-resume-info', 's06-icon-strip',
    'btn-s06-latch', 'btn-s06-latch-label', 's06-classic-row', 'btn-s06-classic', 'btn-s06-back',
    'veil-paused', 'expiry-banner', 'expiry-autobank',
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
    'sheet-backdrop', 'sheet-modes', 'btn-mode-settings', 'btn-s03-close', 's03-mode-tabs',
    'mtab-solo', 'mtab-rival', 'mtab-relaxed', 'mtab-daily',
    's03-rival-section', 's03-rival-list', 's03-rival-tag', 's03-rival-boast', 's03-contested-rule',
    's03-daily-section', 's03-daily-status', 's03-relaxed-section', 's03-relaxed-note',
    's03-grid-section', 'opt-grid-4', 'opt-grid-5', 's03-dur-section', 'opt-dur-120', 'opt-dur-180', 'opt-dur-300',
    's03-classic-section', 'btn-s03-classic', 's03-orient-section', 's03-orient-group', 's03-orient-hint',
    'btn-s03-launch', 'btn-s03-launch-label',
    'sheet-specimens', 'btn-s04-back', 's04-telemetry', 'btn-field-record-toggle', 'field-record-panel',
    's04-tray-tabs', 'specimen-case-body', 'sheet-settings', 'btn-s05-close', 's05-tabs', 'rpanel-howto',
    'rpanel-settings', 's05-od1-badge', 'btn-s05-wordcheck', 'btn-set-taponly', 'btn-pause-taponly',
    'sheet-about', 'sheet-wordcheck', 'wc-form', 'wc-input',
    'sr-live-polite', 'sr-live-assertive', 'back-note',
  ];
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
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
  for (const id of ids) {
    const tag = id === 'sluice-canvas' ? 'canvas' : id.startsWith('btn-') ? 'button' : 'div';
    const node = mk(tag, id);
    if (tag === 'canvas') { node.width = 336; node.height = 336; node.getContext = () => mockCtx; }
  }
  const docEl = mk('html');
  const body = mk('body');
  const doc = {
    hidden: false,
    documentElement: docEl,
    body,
    activeElement: body,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => {
      const n = mk(tag);
      if (String(tag).toLowerCase() === 'canvas') { n.width = 336; n.height = 336; n.getContext = () => mockCtx; }
      return n;
    },
    querySelectorAll: () => [],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      const e = { target: body, currentTarget: doc, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(e.type) || [])]) fn(e);
      return true;
    },
  };
  const win = {
    innerWidth: 360, innerHeight: 560, devicePixelRatio: 1,
    location: { protocol: 'http:', host: '127.0.0.1', origin: 'http://127.0.0.1', pathname: '/index.html', search: '' },
    navigator: { userAgent: 'NodeTest' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    document: doc,
  };
  win.parent = win;
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); },
  };
  return { doc, win, storage, byId, mockCtx };
}

test('W1-S5-11: formatAdaptiveOnboardingCue gives concise modality-specific method, minLen, and finish action', () => {
  const drag4 = formatAdaptiveOnboardingCue(4, 'hybrid', false);
  const drag5 = formatAdaptiveOnboardingCue(5, 'hybrid', false);
  const touch4 = formatAdaptiveOnboardingCue(4, 'touch', false);
  const touch5 = formatAdaptiveOnboardingCue(5, 'touch', false);
  const tap4 = formatAdaptiveOnboardingCue(4, 'touch', true);
  const tap5 = formatAdaptiveOnboardingCue(5, 'hybrid', true);
  const kb4 = formatAdaptiveOnboardingCue(4, 'keyboard', false);
  const kb5 = formatAdaptiveOnboardingCue(5, 'keyboard', true);

  // Every cue specifies minimum letters AND modality action, staying compact <= 34 chars (W6-S2-04 hybrid adds typing)
  for (const [label, cue, minRe, actionRe] of [
    ['drag4', drag4, /3\+/, /\bdrag\b.*\btype\b/i],
    ['drag5', drag5, /4\+/, /\bdrag\b.*\btype\b/i],
    ['touch4', touch4, /3\+/, /lift/i],
    ['touch5', touch5, /4\+/, /lift/i],
    ['tap4', tap4, /3\+/, /tap.*last|again|preview/i],
    ['tap5', tap5, /4\+/, /tap.*last|again|preview/i],
    ['kb4', kb4, /3\+/, /Enter/i],
    ['kb5', kb5, /4\+/, /Enter/i],
  ]) {
    assert.match(cue, minRe, `${label} names min length ("${cue}")`);
    assert.match(cue, actionRe, `${label} names modality action ("${cue}")`);
    assert.ok(cue.length <= 34, `${label} stays compact for 320px/130% ("${cue}", len=${cue.length})`);
  }
  assert.equal(drag4, 'Drag or type 3+ letters', '4x4 hybrid cue names drag and typing');
  assert.equal(drag5, 'Drag or type 4+ letters', '5x5 hybrid cue scales to 4+ letters');

  // Touch uses swipe; Tap-Only omits drag/swipe; Keyboard omits drag/swipe
  assert.match(touch4, /swipe/i, `touch cue uses swipe ("${touch4}")`);
  assert.doesNotMatch(tap4, /drag|swipe/i, `tap-only cue omits drag/swipe ("${tap4}")`);
  assert.doesNotMatch(tap5, /drag|swipe/i, `tap-only 5x5 cue omits drag/swipe ("${tap5}")`);
  assert.doesNotMatch(kb4, /drag|swipe/i, `keyboard cue omits drag/swipe ("${kb4}")`);
});

test('W1-S5-11: tap-chain and keyboard tracing expose non-oracle submission affordance and accessible submit label', () => {
  // Valid vs invalid equal-length tap chains produce identical submission affordance (no dictionary oracle)
  const tapValid = formatTracePreviewModel({
    phase: 'tracing', word: 'CAT', expandedLength: 3, gridSize: 4, ruleset: 'quartz',
    isTapChain: true, veinHits: 0,
  });
  const tapInvalid = formatTracePreviewModel({
    phase: 'tracing', word: 'CXT', expandedLength: 3, gridSize: 4, ruleset: 'quartz',
    isTapChain: true, veinHits: 0,
  });
  const tapShort = formatTracePreviewModel({
    phase: 'tracing', word: 'CA', expandedLength: 2, gridSize: 4, ruleset: 'quartz',
    isTapChain: true, veinHits: 0,
  });

  assert.equal(tapValid.showClaimChip, true, '3+ letter tap chain exposes neutral claim affordance');
  assert.equal(tapInvalid.showClaimChip, true, 'equal-length invalid tap chain exposes identical affordance (non-oracle)');
  assert.equal(tapValid.resultBadge, null, 'pre-release tracing never previews points');
  assert.equal(tapInvalid.resultBadge, null, 'pre-release tracing never previews validity');
  assert.equal(tapShort.showClaimChip, false, 'below-minLen tap chain does not expose submit chip yet');

  // Accessible name names BOTH current word and submit action without predicting acceptance
  const tapAria = formatTracePreviewAriaLabel({ ...tapValid, ruleset: 'quartz', veinHits: 0 });
  const tapInvalidAria = formatTracePreviewAriaLabel({ ...tapInvalid, ruleset: 'quartz', veinHits: 0 });
  assert.match(tapAria, /Submit\s+CAT/i, `tap aria-label names Submit + word ("${tapAria}")`);
  assert.match(tapInvalidAria, /Submit\s+CXT/i, `invalid tap aria-label matches non-oracle pattern ("${tapInvalidAria}")`);
  assert.doesNotMatch(tapAria, /valid|invalid|point|specimen/i, 'tap aria-label has zero oracle words');

  const kbModel = formatTracePreviewModel({
    phase: 'tracing', word: 'QUARTZ', expandedLength: 6, gridSize: 4, ruleset: 'quartz',
    isKeyboardTyping: true, matchedPathCount: 1, veinHits: 1,
  });
  const kbAria = formatTracePreviewAriaLabel({ ...kbModel, ruleset: 'quartz', veinHits: 1 });
  assert.match(kbAria, /QUARTZ/i);
  assert.match(kbAria, /Enter to submit/i, `keyboard aria-label names Enter to submit ("${kbAria}")`);
});

test('W1-S5-11: launch modality propagates to first preview, Tap-Only adapts live, and cursor move cancels Visit-1 ghost', async () => {
  const env = makeFakeDom();
  const clock = createVirtualClock({ startMs: 1000 });
  const ctrl = createGameController({
    document: env.doc, window: env.win, storageBackend: env.storage,
    createCanvas: (w = 336, h = 336) => ({ width: w, height: h, style: {}, getContext: () => env.mockCtx }),
    clock, dict, cubesData, specimensData: specData, seed: 42,
  });

  try {
    // 1. Touch launch on Quick Dig 4x4 immediately shows touch swipe-and-lift cue
    env.doc.dispatchEvent({ type: 'pointerdown', pointerType: 'touch' });
    env.byId.get('btn-quick-dig').click({ pointerType: 'touch' });
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    const touchCue = env.byId.get('trace-text').textContent;
    assert.match(touchCue, /Swipe 3\+ letters and lift/i, `Touch launch shows swipe-and-lift cue (got "${touchCue}")`);

    // 2. Return to title and launch Quick Dig 5x5 via keyboard -> shows keyboard 4+ Enter cue
    ctrl.hooks.act('returnToTitle');
    env.doc.dispatchEvent({ type: 'keydown', key: 'Enter' });
    env.byId.get('btn-quick-dig-5').click({ detail: 0 });
    assert.equal(ctrl.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.getState().gridSize, 5);
    const kbCue = env.byId.get('trace-text').textContent;
    assert.match(kbCue, /Type 4\+ letters, press Enter/i, `Keyboard 5x5 launch shows Type 4+ Enter cue (got "${kbCue}")`);

    // 3. Toggle Tap-Only in-round (pointer modality) -> shows Tap 4+ cue without drag/swipe
    env.doc.dispatchEvent({ type: 'pointerdown', pointerType: 'touch' });
    env.byId.get('btn-pause-taponly').click();
    const tapCue = env.byId.get('trace-text').textContent;
    assert.match(tapCue, /Tap 4\+ letters, tap last again/i, `Tap-Only 5x5 shows tap-last cue (got "${tapCue}")`);
    assert.doesNotMatch(tapCue, /drag|swipe/i, 'Tap-Only omits drag/swipe');

    // 4. Cursor move (ArrowRight) before 4000ms cancels Visit-1 ghost trace cleanly
    ctrl.hooks.act('returnToTitle');
    env.byId.get('btn-set-taponly').click(); // turn tapOnly back off
    env.doc.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse' });
    env.byId.get('btn-quick-dig').click({ pointerType: 'mouse' });
    const dragCue = env.byId.get('trace-text').textContent;
    assert.match(dragCue, /Drag or type 3\+ letters/i, `Mouse launch shows Drag or type 3+ letters cue (got "${dragCue}")`);
    // Advance 1s, press ArrowRight on grid, advance past 4s idle window -> ghost must NOT activate
    ctrl.hooks.step(1000);
    env.doc.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
    ctrl.hooks.step(4000);
    assert.equal(ctrl.getState().ghostTraceActive, false, 'ArrowRight cursor move cancels Visit-1 ghost trace');
  } finally {
    ctrl.destroy();
  }
});

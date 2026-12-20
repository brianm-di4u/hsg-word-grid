// W1-B13 (W5-S4-05, merged W5-S2-12, W5-S3-16) Node Unit & Contract Suite:
// Verifies shared effective motion resolution across main.js, ui.js, rig.js, and main.css:
//   - Auto + OS prefers-reduced-motion matches explicit Reduced identically while Full stays explicit
//   - Live preference changes reconcile active DOM tasks (Specimen stagger, Rival pip, rank, seal,
//     expiry banner dwell, Assay Beat 1/2 showdown & Specimen card flips) cleanly without drift or repeats
//   - Rival pace signatures drive ONLY the inner portrait mark (Boone -1.5px/180ms, Holloway 1.04/120ms,
//     Vance still 100ms edge, Mercer +1.0px/200ms) while keeping outer hit box & count text fixed
//   - Static non-color acknowledgements remain on About crystal seal, Specimen pip, rank promotion,
//     Rival pip, and button presses under effective reduction and forced-colors

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { RIVALS } from '../src/js/config.js';
import { createTrayRig } from '../src/js/rig.js';
import { createUiController } from '../src/js/ui.js';
import * as uiMod from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');

function makeClassList(el) {
  const set = new Set();
  return {
    add: (...cs) => cs.forEach((c) => c && set.add(c)),
    remove: (...cs) => cs.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, f) => {
      if (f === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (f) set.add(c); else set.delete(c);
      return Boolean(f);
    },
    toString: () => [...set].join(' '),
  };
}

function makeStyle() {
  const props = new Map();
  return {
    setProperty: (k, v) => props.set(k, String(v)),
    getPropertyValue: (k) => props.get(k) || '',
    removeProperty: (k) => props.delete(k),
    _props: props,
  };
}

function makeEl(tag, id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    id,
    classList: makeClassList(),
    style: makeStyle(),
    children,
    parentNode: null,
    textContent: '',
    value: '',
    disabled: false,
    offsetWidth: 44,
    scrollTop: 0,
    get className() { return el.classList.toString(); },
    set className(v) {
      el.classList = makeClassList();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'id') el.id = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(c) { c.parentNode = el; children.push(c); return c; },
    replaceChildren(...ns) { children.length = 0; ns.forEach((n) => el.appendChild(n)); },
    addEventListener(t, fn) {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t).add(fn);
    },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    dispatchEvent(ev) {
      for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
    click() { el.dispatchEvent({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} }); },
    focus() {},
    closest: () => null,
    matches: () => false,
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (matchesSimple(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 44, height: 44, right: 44, bottom: 44 }),
  };
  return el;
}

function matchesSimple(el, sel) {
  if (!sel) return false;
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('[') && sel.endsWith(']')) {
    const inner = sel.slice(1, -1);
    const eq = inner.indexOf('=');
    if (eq === -1) return el.hasAttribute(inner);
    const k = inner.slice(0, eq);
    const v = inner.slice(eq + 1).replace(/^["']|["']$/g, '');
    return el.getAttribute(k) === v;
  }
  return el.tagName.toLowerCase() === sel.toLowerCase();
}

function makeMockEnv({ initialReduced = false } = {}) {
  let reducedMedia = initialReduced;
  const mqListeners = new Set();
  const byId = new Map();
  const root = makeEl('html');
  root.setAttribute('data-motion', 'auto');
  const body = makeEl('body');
  const doc = {
    documentElement: root,
    body,
    hidden: false,
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag),
    addEventListener() {},
    removeEventListener() {},
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
  };
  const register = (tag, id, cls = '') => {
    const el = makeEl(tag, id);
    if (cls) el.className = cls;
    byId.set(id, el);
    body.appendChild(el);
    return el;
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    location: { protocol: 'http:', origin: 'http://localhost', search: '' },
    navigator: { userAgent: 'Mozilla/5.0' },
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => '0px' }),
    matchMedia(query) {
      return {
        media: query,
        get matches() { return query.includes('prefers-reduced-motion') ? reducedMedia : false; },
        addEventListener(type, fn) { if (type === 'change' && query.includes('prefers-reduced-motion')) mqListeners.add(fn); },
        removeEventListener(type, fn) { if (type === 'change') mqListeners.delete(fn); },
      };
    },
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id),
  };
  const setReducedMedia = (next) => {
    reducedMedia = Boolean(next);
    for (const fn of [...mqListeners]) fn({ matches: reducedMedia });
  };
  return { doc, win, root, register, byId, setReducedMedia };
}

test('W5-S4-05 static CSS & HTML: Auto + OS reduce mirrors Reduced identically, seal has static acknowledgement, and rival pip moves only inner avatar', () => {
  // 1. Shared resolveEffectiveMotion export in ui.js
  assert.equal(typeof uiMod.resolveEffectiveMotion, 'function', 'ui.js exports shared resolveEffectiveMotion(pref, win)');
  assert.equal(uiMod.resolveEffectiveMotion('auto', { matchMedia: () => ({ matches: true }) }), 'reduced');
  assert.equal(uiMod.resolveEffectiveMotion('auto', { matchMedia: () => ({ matches: false }) }), 'full');
  assert.equal(uiMod.resolveEffectiveMotion('reduced', { matchMedia: () => ({ matches: false }) }), 'reduced');
  assert.equal(uiMod.resolveEffectiveMotion('full', { matchMedia: () => ({ matches: true }) }), 'full');

  // 2. CSS uses effective reduced state AND @media (prefers-reduced-motion: reduce) mirrors every reduced transform suppression
  assert.match(CSS, /html\[data-motion-effective="reduced"\]/, 'main.css styles shared html[data-motion-effective="reduced"]');
  const mediaMatch = CSS.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\{([\s\S]*?)\n\}/);
  assert.ok(mediaMatch, 'main.css has @media (prefers-reduced-motion: reduce) block');
  const mediaBlock = mediaMatch[1];
  for (const sel of [
    '.hud-specimen-pip.is-flash',
    '.rival-pip.is-pip-pulse',
    '.rank-meter__label.is-promoted',
    '.crystal-seal-btn.is-gleam',
    '.specimen-unlock-card.is-flipping',
  ]) {
    assert.ok(mediaBlock.includes(sel), `@media (prefers-reduced-motion: reduce) suppresses ${sel} under html[data-motion="auto"]`);
  }
  assert.ok(mediaBlock.includes('background:var(--fo)'), 'Auto + OS reduce mirrors static button press keyline');

  // 3. Outer .rival-pip.is-pip-pulse must NOT scale the whole status box; inner .rival-pip__avatar carries the pose variables
  const outerPipRule = CSS.match(/\.rival-pip\.is-pip-pulse\{([^}]*)\}/);
  assert.ok(outerPipRule, '.rival-pip.is-pip-pulse rule exists');
  assert.equal(/transform\s*:/i.test(outerPipRule[1]), false, 'Outer .rival-pip.is-pip-pulse must not transform the whole status badge/text');
  assert.match(CSS, /\.rival-pip__avatar\{[^}]*--pip-y/, 'Inner .rival-pip__avatar carries --pip-y / --pip-s motion variables');

  // 4. Crystal seal has non-transform static visual feedback + dedicated static status element in About
  const sealGleamRule = CSS.match(/\.crystal-seal-btn\.is-gleam\{([^}]*)\}/);
  assert.ok(sealGleamRule, '.crystal-seal-btn.is-gleam rule exists');
  assert.match(sealGleamRule[1], /border-(?:width|color)|box-shadow/, 'Crystal seal gleam has non-transform visual keyline');
  assert.match(HTML, /id="nk07-seal-status"/, 'About sheet includes static #nk07-seal-status acknowledgement element');
  assert.equal(/@keyframes\b/i.test(CSS), false, 'Still zero @keyframes in main.css (CD-WF5-09)');
});

test('W5-S4-05 UI & Rig: Rival pace signatures drive inner avatar with exact durations (Vance=100ms) and zero motion in Reduced', () => {
  const env = makeMockEnv({ initialReduced: false });
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const pip = env.register('div', 'btn-rival-pip', 'rival-pip');
  const avatar = makeEl('span', 'rival-pip-avatar');
  avatar.className = 'rival-pip__avatar';
  pip.appendChild(avatar);
  env.register('span', 'rival-pip-count', 'hud-num--mini');
  env.register('button', 'btn-nk07-seal', 'crystal-seal-btn');
  env.register('p', 'nk07-seal-status', 'about-seal-status');
  env.register('span', 'hud-specimen-pip', 'hud-specimen-pip');
  env.register('span', 'hud-rank-delta', 'rank-meter__label');
  for (const id of ['trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge']) {
    env.register('span', id);
  }

  const ui = createUiController({ document: env.doc, window: env.win, clock });
  const rig = createTrayRig({
    clock,
    gridSize: 4,
    cubeSize: 80,
    motionProfile: 'full',
    onRivalPipPose: (pose) => ui.applyRivalPipPose(pose),
  });

  // 1. Vance must be a still 100ms edge (not clamped to 120ms!)
  ui.pulseRivalPip('vance');
  rig.triggerRivalPip('vance');
  assert.equal(pip.classList.contains('is-pip-pulse'), true, 'Vance sets static edge at 0ms');
  clock.step(95);
  rig.step(95);
  assert.equal(pip.classList.contains('is-pip-pulse'), true, 'Vance edge still active at 95ms');
  assert.equal(avatar.style.getPropertyValue('--pip-y'), '0px', 'Vance has 0px Y travel');
  assert.equal(avatar.style.getPropertyValue('--pip-s'), '1', 'Vance has 1.0 scale');
  clock.step(5);
  rig.step(5);
  assert.equal(pip.classList.contains('is-pip-pulse'), false, 'Vance edge clears cleanly at exactly 100ms');

  // 2. Boone rises up to -1.5px over 180ms; Holloway scales up to 1.04 over 120ms; Mercer settles +1.0px over 200ms
  const checkRivalCurve = (id, sampleMs, expectFn) => {
    ui.pulseRivalPip(id);
    rig.triggerRivalPip(id);
    clock.step(sampleMs);
    rig.step(sampleMs);
    const y = parseFloat(avatar.style.getPropertyValue('--pip-y') || '0');
    const s = parseFloat(avatar.style.getPropertyValue('--pip-s') || '1');
    expectFn(y, s);
    const rem = RIVALS[id].pipPulseMs - sampleMs;
    clock.step(rem);
    rig.step(rem);
    assert.equal(pip.classList.contains('is-pip-pulse'), false, `${id} clears at ${RIVALS[id].pipPulseMs}ms`);
    assert.equal(parseFloat(avatar.style.getPropertyValue('--pip-y') || '0'), 0, `${id} resets --pip-y to 0`);
    assert.equal(parseFloat(avatar.style.getPropertyValue('--pip-s') || '1'), 1, `${id} resets --pip-s to 1`);
  };
  checkRivalCurve('boone', 72, (y, s) => {
    assert.ok(y <= -1.4 && y >= -1.51, `Boone rises up to -1.5px (got ${y})`);
    assert.equal(s, 1, 'Boone keeps scale=1');
  });
  checkRivalCurve('holloway', 30, (y, s) => {
    assert.equal(y, 0, 'Holloway keeps offsetY=0');
    assert.ok(s >= 1.03 && s <= 1.041, `Holloway scales up to 1.04 (got ${s})`);
  });
  checkRivalCurve('mercer', 60, (y, s) => {
    assert.ok(y >= 0.9 && y <= 1.01, `Mercer settles +1.0px (got ${y})`);
    assert.equal(s, 1, 'Mercer keeps scale=1');
  });

  // 3. Auto + OS reduce sets data-motion="auto" + data-motion-effective="reduced" and suppresses inner motion immediately
  ui.pulseRivalPip('boone');
  rig.triggerRivalPip('boone');
  clock.step(50);
  rig.step(50);
  assert.ok(parseFloat(avatar.style.getPropertyValue('--pip-y')) < -0.5, 'Boone moving before live OS reduce');

  env.setReducedMedia(true);
  ui.applyPreferences({ motion: 'auto' });
  rig.setMotionProfile('reduced');
  assert.equal(env.root.getAttribute('data-motion'), 'auto', 'Saved preference remains auto');
  assert.equal(env.root.getAttribute('data-motion-effective'), 'reduced', 'Effective motion resolves to reduced');
  assert.equal(parseFloat(avatar.style.getPropertyValue('--pip-y') || '0'), 0, 'Live OS reduce immediately resets Boone --pip-y to 0');
  assert.equal(parseFloat(avatar.style.getPropertyValue('--pip-s') || '1'), 1, 'Live OS reduce immediately resets --pip-s to 1');
  assert.equal(rig.isIdle(), true, 'Live OS reduce stops rivalPip rAF loop immediately');

  // 4. Crystal seal in Auto + OS reduce gives static acknowledgement with zero lingering animation timer
  const seal = env.byId.get('btn-nk07-seal');
  const sealStatus = env.byId.get('nk07-seal-status');
  sealStatus.setAttribute('hidden', '');
  ui.triggerNk07SealGleam();
  assert.equal(seal.getAttribute('data-acknowledged'), 'true', 'Crystal seal sets data-acknowledged in reduced mode');
  assert.equal(sealStatus.hasAttribute('hidden'), false, 'Crystal seal reveals static #nk07-seal-status text');
  assert.ok(sealStatus.textContent.length > 5, `Static seal receipt text populated ("${sealStatus.textContent}")`);
  assert.equal(ui.isIdle(), true, 'Crystal seal in reduced mode leaves zero pending animation timer');

  // 5. Explicit Full overrides OS prefers-reduced-motion: reduce
  ui.applyPreferences({ motion: 'full' });
  assert.equal(env.root.getAttribute('data-motion'), 'full');
  assert.equal(env.root.getAttribute('data-motion-effective'), 'full', 'Explicit Full stays full even when OS reduce is ON');
  ui.triggerNk07SealGleam();
  assert.equal(seal.classList.contains('is-gleam'), true, 'Explicit Full retains finite .is-gleam');
  clock.step(180);
  assert.equal(seal.classList.contains('is-gleam'), false, 'Explicit Full .is-gleam clears after 180ms');
  assert.equal(ui.isIdle(), true);
});

test('W5-S4-05 live preference switch reconciles Specimen stagger, expiry banner dwell, and Assay card flips once without repeats', () => {
  const env = makeMockEnv({ initialReduced: false });
  const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000 });
  const ids = [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'veil-prestart', 'veil-paused',
    'pause-rail', 'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-forensics',
    'assay-s11-bar', 'assay-replay-bar', 'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'hud-hourglass-card', 'hud-hourglass-compact', 'hud-hourglass-desktop', 'hud-hourglass-time',
    'hud-hourglass-label', 'hud-hourglass-pct', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico',
    'btn-finish-assay', 'btn-finish-assay-label', 'hud-score-val', 'hud-words-badge',
    'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'rival-pip-img', 'btn-glint', 'glint-count',
    'nk06-classic-plate', 'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram',
    'rival-showdown-img', 'tally-player-gross', 'tally-rival-gross', 'tally-player-net', 'tally-rival-net',
    'tally-contested-count', 'rival-outcome-seal', 'btn-beat1-skip', 'beat1b-list', 'btn-heartbreaker',
    'heartbreaker-text', 'assay-specimen-box', 'btn-assay-open-case', 'assay-heading', 'assay-total-score',
    'assay-rank-crest', 'assay-mode-badge', 'btn-s10-inspect-label', 'btn-assay-replay-label',
    'btn-copy-daily', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-od1-pill', 'assay-od1-footer',
    'assay-s11-label', 'btn-assay-toggle', 'nk08-filter-text', 'btn-nk08-clear', 'assay-next-dig',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'btn-nk07-seal', 'nk07-seal-status', 'about-art-credit', 'btn-s12-close', 'set-motion-group',
    'btn-mute', 'ico-mute-use', 'btn-rotate-cw', 'btn-reset-save', 's05-od1-badge',
    'od1-title-banner', 'od1-title-text', 'btn-od1-chip', 'btn-continue-game', 'continue-cta-meta',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-specimen-peek', 'title-specimen-peek-text',
    'aria-grid-mount', 'sluice-canvas', 'tray-wrap', 'confirm-relaxed', 'practice-mark',
  ];
  for (const id of ids) env.register('div', id);
  const avatar = makeEl('span');
  avatar.className = 'rival-pip__avatar';
  env.byId.get('btn-rival-pip').appendChild(avatar);

  // 1. Live OS reduce during pending 95ms Specimen trace stagger settles immediately (0 pending anims, static badge + pip)
  let flipCalls = 0;
  let settleCalls = 0;
  const ui = createUiController({
    document: env.doc,
    window: env.win,
    clock,
    callbacks: {
      onSpecimenFlip: () => { flipCalls++; },
      onBeat1Settled: () => { settleCalls++; },
    },
  });
  ui.applyPreferences({ motion: 'auto' });
  ui.updateTracePreview({ phase: 'claim', word: 'QUARTZ', points: 19, isSpecimen: true, veinHits: 1 });
  assert.equal(ui.layoutHud.getActiveDomAnims(), 1, 'Specimen stagger timer pending in Full');
  clock.step(40);
  env.setReducedMedia(true);
  ui.applyPreferences({ motion: 'auto' });
  assert.equal(ui.layoutHud.getActiveDomAnims(), 0, 'Live OS reduce settles pending Specimen stagger synchronously');
  assert.equal(env.byId.get('trace-pill').getAttribute('data-phase'), 'specimen', 'Settled trace pill shows Specimen phase');
  assert.equal(env.byId.get('trace-result-badge').textContent, '✦ +5 Specimen!', 'Settled trace pill preserves Specimen receipt');
  assert.equal(env.byId.get('hud-specimen-pip').classList.contains('is-flash'), true, 'Static Specimen pip edge applied');

  // 2. Live OS reduce mid-Assay showdown & 2-card Specimen reveal settles ONCE with zero repeated callbacks
  env.setReducedMedia(false);
  ui.applyPreferences({ motion: 'auto' });
  flipCalls = 0;
  settleCalls = 0;
  ui.ceremony.startShowdown({
    rivalId: 'holloway',
    rivalName: 'Nora Holloway',
    playerGrossScore: 28,
    playerNetScore: 19,
    rivalGrossScore: 40,
    rivalNetScore: 31,
    contestedCount: 1,
    playerContestedScore: 9,
    contestedWords: [{ word: 'PINE', playerPoints: 9, isSpecimen: true }],
    outcome: 'loss',
    outcomeLabel: 'Rival Win',
  }, { expiryAtMs: clock.now() });
  ui.ceremony.startSpecimenReveal([
    { cardId: 'AR-GQ-01', word: 'QUARTZ', title: 'Clear Quartz', isNew: true },
    { cardId: 'AR-OF-01', word: 'PINE', title: 'Shortleaf Pine', isNew: true },
  ]);
  assert.equal(flipCalls, 1, 'Card 0 started revealing in Full');
  assert.equal(ui.ceremony.isIdle(), false, 'Showdown + Card 1 still active before live reduce');

  clock.step(40);
  env.setReducedMedia(true);
  ui.applyPreferences({ motion: 'auto' });
  assert.equal(ui.ceremony.isIdle(), true, 'Live OS reduce settles showdown and all cards immediately');
  assert.equal(settleCalls, 1, 'onBeat1Settled fired strictly once');
  assert.equal(flipCalls, 1, 'Card 0 does not replay flip audio');
  const cards = env.byId.get('assay-specimen-box').children;
  assert.equal(cards.length, 2, 'Both earned Specimen cards rendered');
  assert.equal(cards.every((c) => c.className === 'specimen-unlock-card is-settled'), true, 'All Specimen cards settled with zero is-flipping');

  // Stepping past old full schedule does not replay settlement or flip
  clock.step(1200);
  assert.equal(settleCalls, 1, 'Zero repeated settlement after old timer window');
  assert.equal(flipCalls, 1, 'Zero repeated flip cue after old timer window');
});

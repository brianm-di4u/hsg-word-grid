// W4-B03 (W4-S3-10 / w4s3-pip) Node Regression Suite:
// Verifies single-owner rival pip pulse envelopes for all 4 rivals (Boone, Holloway, Vance, Mercer)
// across Full, Reduced, and OS Reduce with Auto, double-triggering around a NEAR 3x bridge and cover,
// static border+text accent in Reduced/Auto+OS-Reduce, and zero score comparison / direction clue during play.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RIVALS } from '../src/js/config.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createTrayRig, computeRivalPipPose } from '../src/js/rig.js';
import { createUiController, formatSlot4Telemetry } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
const MAIN_JS = fs.readFileSync(path.join(ROOT, 'src/js/main.js'), 'utf8');

function makeEl(tag = 'div', id = '') {
  const attrs = new Map();
  const classes = new Set();
  const styles = new Map();
  const children = [];
  let classChanges = [];
  const el = {
    tagName: tag.toUpperCase(),
    id,
    children,
    textContent: '',
    disabled: false,
    _classChanges: classChanges,
    style: {
      setProperty(k, v) { styles.set(k, String(v)); },
      getPropertyValue(k) { return styles.get(k) || ''; },
      removeProperty(k) { styles.delete(k); },
    },
    classList: {
      add(...cs) { cs.forEach((c) => { if (!classes.has(c)) { classes.add(c); classChanges.push({ c, on: true }); } }); },
      remove(...cs) { cs.forEach((c) => { if (classes.has(c)) { classes.delete(c); classChanges.push({ c, on: false }); } }); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        const had = classes.has(c);
        if (next) classes.add(c);
        else classes.delete(c);
        if (had !== next) classChanges.push({ c, on: next });
        return next;
      },
      contains(c) { return classes.has(c); },
    },
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) { children.push(child); return child; },
    querySelector(sel) {
      if (sel === '.rival-pip__avatar') return children.find((c) => c.classList.contains('rival-pip__avatar')) || null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  return el;
}

function makeEnv({ initialReduced = false } = {}) {
  let reduced = Boolean(initialReduced);
  const byId = new Map();
  const root = makeEl('html');
  const doc = {
    documentElement: root,
    body: makeEl('body'),
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeEl(tag),
    querySelectorAll: () => [],
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    matchMedia: (q) => ({
      media: q,
      get matches() { return q.includes('prefers-reduced-motion') ? reduced : false; },
      addEventListener() {},
      removeEventListener() {},
    }),
  };
  const pip = makeEl('div', 'btn-rival-pip');
  pip.className = 'rival-pip';
  const avatar = makeEl('span', 'rival-pip-avatar');
  avatar.className = 'rival-pip__avatar';
  pip.appendChild(avatar);
  const text = makeEl('span', 'rival-pip-text');
  text.className = 'rival-pip__text';
  pip.appendChild(text);
  const count = makeEl('span', 'rival-pip-count');
  text.appendChild(count);
  byId.set('btn-rival-pip', pip);
  byId.set('rival-pip-text', text);
  byId.set('rival-pip-count', count);
  return {
    doc,
    win,
    root,
    pip,
    avatar,
    setReduced(v) { reduced = Boolean(v); },
  };
}

test('W4-S3-10: CSS & main.js keep single-owner dispatch, distinct rival accents, zero outer transform, and static Reduced border+text', () => {
  // main.js must not invoke both rig.triggerRivalPip and ui.pulseRivalPip simultaneously on the same event
  assert.equal(/rig\.triggerRivalPip\([^)]*\)\s*;\s*ui\.pulseRivalPip\(/.test(MAIN_JS), false, 'main.js does not dual-fire rig + DOM pip timers');
  assert.match(MAIN_JS, /if\s*\(getMotion\(\)\s*===\s*'reduced'\)\s*ui\.pulseRivalPip\(/, 'main.js routes Reduced to ui.pulseRivalPip and Full to rig.triggerRivalPip');

  // CSS: outer .rival-pip.is-pip-pulse never scales; per-rival edge accents exist; Reduced & OS Auto add static text change
  const outer = CSS.match(/\.rival-pip\.is-pip-pulse\{([^}]*)\}/);
  assert.ok(outer && !/transform\s*:/i.test(outer[1]), 'outer .rival-pip.is-pip-pulse has no transform');
  assert.match(CSS, /\.rival-pip\.is-pip-pulse\[data-rival="vance"\]/, 'Vance crisp stationary edge styled');
  assert.match(CSS, /\.rival-pip\.is-pip-pulse\[data-rival="mercer"\]/, 'Mercer weighted rim styled');
  assert.match(CSS, /:is\(html\[data-motion="reduced"\],html\[data-motion-effective="reduced"\]\)\s*\.rival-pip\.is-pip-pulse\s*\.rival-pip__text\{[^}]*text-decoration:underline/, 'explicit/effective Reduced styles static border + text change');
  const mediaMatch = CSS.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\{([\s\S]*?)\n\}/);
  assert.ok(mediaMatch, 'prefers-reduced-motion media block present');
  assert.match(mediaMatch[1], /html\[data-motion="auto"\]\s*\.rival-pip\.is-pip-pulse\s*\.rival-pip__text\{[^}]*text-decoration:underline/, 'OS Auto reduce mirrors static text change');
  assert.match(mediaMatch[1], /\.rival-pip__avatar[^}]*transform:none!important/, 'OS Auto reduce suppresses inner avatar transform');
});

test('W4-S3-10: all 4 rivals run distinct bounded single-owner envelopes via rig alone, survive double-trigger around 3x bridge, and end strictly once', () => {
  const specs = [
    { id: 'boone', dur: 180, sampleMs: 72, check: (y, s) => { assert.ok(y <= -1.4 && y >= -1.51); assert.equal(s, 1); } },
    { id: 'holloway', dur: 120, sampleMs: 30, check: (y, s) => { assert.equal(y, 0); assert.ok(s >= 1.035 && s <= 1.041); } },
    { id: 'vance', dur: 100, sampleMs: 50, check: (y, s) => { assert.equal(y, 0); assert.equal(s, 1); } },
    { id: 'mercer', dur: 200, sampleMs: 60, check: (y, s) => { assert.ok(y >= 0.9 && y <= 1.01); assert.equal(s, 1); } },
  ];

  for (const sp of specs) {
    const env = makeEnv({ initialReduced: false });
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
    const ui = createUiController({ document: env.doc, window: env.win, clock });
    ui.applyPreferences({ motion: 'full' });
    const rig = createTrayRig({
      clock,
      gridSize: 4,
      cubeSize: 58,
      ruleset: 'quartz',
      veinIndices: [1, 10],
      startVeiled: false,
      motionProfile: 'full',
      onRivalPipPose: (pose) => ui.applyRivalPipPose(pose),
    });

    // Trigger pip #1 right before a NEAR 3x bridge, then re-trigger pip #2 overlapping mid-flight
    rig.triggerRivalPip(sp.id);
    assert.equal(env.pip.classList.contains('is-pip-pulse'), true, `${sp.id} pulse ON via rig alone`);
    assert.equal(env.pip.getAttribute('data-rival'), sp.id, `${sp.id} data-rival set`);

    rig.triggerWordClaim({ path: [10, 5, 1, 2], wordLength: 4, isBridge: true, nowMs: 1000 });
    clock.step(sp.sampleMs);
    rig.step(sp.sampleMs, { clockSynced: true });
    assert.equal(env.pip.classList.contains('is-pip-pulse'), true, `${sp.id} still active at ${sp.sampleMs}ms alongside 3x bridge`);
    sp.check(
      parseFloat(env.avatar.style.getPropertyValue('--pip-y') || '0'),
      parseFloat(env.avatar.style.getPropertyValue('--pip-s') || '1'),
    );

    // Second overlapping trigger resets the single envelope cleanly (must still end strictly ONCE)
    rig.triggerRivalPip(sp.id);
    clock.step(sp.dur - 5);
    rig.step(sp.dur - 5, { clockSynced: true });
    assert.equal(env.pip.classList.contains('is-pip-pulse'), true, `${sp.id} still active 5ms before second end`);

    clock.step(5);
    rig.step(5, { clockSynced: true });
    assert.equal(env.pip.classList.contains('is-pip-pulse'), false, `${sp.id} ends cleanly at ${sp.dur}ms`);
    assert.equal(env.avatar.style.getPropertyValue('--pip-y'), '0px');
    assert.equal(env.avatar.style.getPropertyValue('--pip-s'), '1');

    // Advance well past old first/second windows -> zero second off-transition
    clock.step(400);
    rig.step(400, { clockSynced: true });
    const offTransitions = env.pip._classChanges.filter((e) => e.c === 'is-pip-pulse' && e.on === false);
    assert.equal(offTransitions.length, 1, `${sp.id} double-trigger ended strictly ONCE (got ${offTransitions.length})`);

    // Distinctness sanity against raw computeRivalPipPose
    const peak = computeRivalPipPose(sp.id, sp.sampleMs, 'full');
    assert.equal(peak.durationMs, RIVALS[sp.id].pipPulseMs);
  }
});

test('W4-S3-10: cover (snapVeilClosed) immediately retires rivalPip so idle=true and stepping under cover never resurrects avatar motion', () => {
  for (const id of ['boone', 'holloway', 'vance', 'mercer']) {
    const env = makeEnv({ initialReduced: false });
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 2000 });
    const ui = createUiController({ document: env.doc, window: env.win, clock });
    ui.applyPreferences({ motion: 'full' });
    const rig = createTrayRig({
      clock,
      gridSize: 4,
      cubeSize: 58,
      startVeiled: false,
      motionProfile: 'full',
      onRivalPipPose: (pose) => ui.applyRivalPipPose(pose),
    });

    rig.triggerRivalPip(id);
    clock.step(40);
    rig.step(40, { clockSynced: true });
    assert.equal(env.pip.classList.contains('is-pip-pulse'), true);

    // Pause / cover synchronously
    ui.clearHudTimers();
    rig.snapVeilClosed();
    assert.equal(rig.isIdle(), true, `${id} rig.isIdle() === true immediately on cover`);
    assert.equal(env.pip.classList.contains('is-pip-pulse'), false, `${id} is-pip-pulse cleared immediately on cover`);
    assert.equal(env.avatar.style.getPropertyValue('--pip-y'), '0px', `${id} --pip-y reset on cover`);
    assert.equal(env.avatar.style.getPropertyValue('--pip-s'), '1', `${id} --pip-s reset on cover`);

    // Stepping while covered or triggering while veiled MUST NOT resurrect motion
    clock.step(32);
    rig.step(32, { clockSynced: true });
    const veiledTrig = rig.triggerRivalPip(id);
    assert.equal(veiledTrig.durationMs, 0, `${id} triggerRivalPip while veiled returns durationMs=0`);
    assert.equal(rig.isIdle(), true, `${id} stays idle under cover`);
    assert.equal(env.pip.classList.contains('is-pip-pulse'), false, `${id} stays cleared under cover`);
    assert.equal(env.avatar.style.getPropertyValue('--pip-y'), '0px');
    assert.equal(env.avatar.style.getPropertyValue('--pip-s'), '1');

    const offCount = env.pip._classChanges.filter((e) => e.c === 'is-pip-pulse' && e.on === false).length;
    assert.equal(offCount, 1, `${id} cover ended pip pulse strictly ONCE`);
  }
});

test('W4-S3-10: Reduced and OS Auto+Reduce never scale, keep 0 Hz rig idle, end once on double-trigger/cover, and withhold score comparison', () => {
  for (const mode of [{ motion: 'reduced', osReduce: false }, { motion: 'auto', osReduce: true }]) {
    const env = makeEnv({ initialReduced: mode.osReduce });
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 3000 });
    const ui = createUiController({ document: env.doc, window: env.win, clock });
    ui.applyPreferences({ motion: mode.motion });
    assert.equal(env.root.getAttribute('data-motion-effective'), 'reduced');

    const rig = createTrayRig({
      clock,
      gridSize: 4,
      cubeSize: 58,
      startVeiled: false,
      motionProfile: 'reduced',
      onRivalPipPose: (pose) => ui.applyRivalPipPose(pose),
    });

    // Double-trigger Holloway (which scales to 1.04 in Full) -> must NEVER scale in Reduced / Auto+OS-Reduce
    ui.pulseRivalPip('holloway');
    assert.equal(rig.isIdle(), true, 'Reduced keeps rig idle (0 Hz rAF)');
    assert.equal(env.pip.classList.contains('is-pip-pulse'), true);
    assert.equal(env.avatar.style.getPropertyValue('--pip-s'), '1');
    assert.equal(env.avatar.style.getPropertyValue('--pip-y'), '0px');

    clock.step(50);
    ui.pulseRivalPip('holloway'); // overlapping re-trigger
    clock.step(115);
    assert.equal(env.pip.classList.contains('is-pip-pulse'), true, 're-triggered pulse still active 5ms before end');
    clock.step(5);
    assert.equal(env.pip.classList.contains('is-pip-pulse'), false, 're-triggered Reduced pulse ends at exact duration');

    const offs = env.pip._classChanges.filter((e) => e.c === 'is-pip-pulse' && e.on === false);
    assert.equal(offs.length, 1, 'Reduced double-trigger ends strictly ONCE');

    // Honest Slot 4 telemetry: pace count only, zero direction clue, live comparison, or competing score
    const s4 = formatSlot4Telemetry({ mode: 'rival', ruleset: 'quartz', rivalClaims: 4, compactSlot4: false });
    assert.equal(s4.ariaLabel, 'Claims: 4');
    assert.equal(s4.countText, '4');
    assert.equal(/pts|score|lead|behind|ahead|north|south|east|west|vein|bridge/i.test(`${s4.prefixText}${s4.countText} ${s4.ariaLabel}`), false);
  }
});

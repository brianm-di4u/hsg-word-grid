// W2-B02 (W1-S2-04) Node Regression: Complete portal scores v1 contract (hsg-scores-v1),
// 12 Solo + 48 Rival + 2 Daily tuples, exact 212540/66020 bounds, Rival playerNetScore,
// exclusions, direct /g/word-grid/ link, message security, focus fallback, and audio silence guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { finalScore, connectScores } from '../src/js/scores.js';
import { createAudioEngine } from '../src/js/audio.js';
import { createVirtualClock } from '../src/js/clock.js';
import { RIVAL_IDS } from '../src/js/config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function makeButton(id, doc) {
  const listeners = new Map();
  const classes = new Set();
  const el = {
    id, hidden: true, href: '', textContent: '', focused: false,
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
    click() {
      for (const fn of [...(listeners.get('click') || [])]) fn({ type: 'click', target: el, preventDefault() {} });
    },
    focus() { el.focused = true; doc.activeElement = el; },
  };
  return el;
}

function makeHostEnv(opts = {}) {
  const doc = { activeElement: null };
  const els = new Map();
  const ids = opts.omitDrawer
    ? ['title-modes', 'btn-high-scores', 'link-high-scores', 'btn-share-score', 'share-score-value', 'assay-heading']
    : ['title-modes', 'btn-high-scores', 'btn-drawer-scores', 'link-high-scores', 'btn-share-score', 'share-score-value', 'assay-heading'];
  for (const id of ids) els.set(id, makeButton(id, doc));
  els.get('title-modes').hidden = false;
  els.get('assay-heading').hidden = false;

  const posted = [];
  const parent = opts.standalone ? null : {
    postMessage(msg, targetOrigin) { posted.push({ msg, targetOrigin }); },
  };
  const winListeners = new Map();
  const win = {
    crypto,
    location: {
      protocol: opts.protocol ?? 'https:',
      host: opts.host ?? 'www.hsargames.com',
      origin: opts.origin ?? 'https://www.hsargames.com',
      pathname: opts.pathname ?? '/play/word-grid/',
    },
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchMessage(ev) {
      for (const fn of [...(winListeners.get('message') || [])]) fn(ev);
    },
  };
  win.parent = opts.standalone ? win : parent;
  return {
    doc, els, posted, parent, win,
    $: (id) => els.get(id) || null,
    listenerCount: () => winListeners.get('message')?.size || 0,
  };
}

test('W1-S2-04: finalScore covers all 12 Solo, 48 Rival (playerNetScore), and 2 Daily tuples with exact bounds & exclusions', () => {
  // Null / non-object guard
  assert.equal(finalScore(null), null, 'null round returns null safely');
  assert.equal(finalScore(undefined), null, 'undefined round returns null safely');

  // All 12 Solo tuples: 4x4/5x5 x 120/180/300 x quartz/classic
  let soloCount = 0;
  for (const gridSize of [4, 5]) {
    for (const durationSec of [120, 180, 300]) {
      for (const ruleset of ['quartz', 'classic']) {
        const res = finalScore({ mode: 'solo', gridSize, durationSec, ruleset, score: 120, active: false });
        assert.deepEqual(res, {
          board: 'solo',
          dimensions: { grid: `${gridSize}x${gridSize}`, seconds: String(durationSec), ruleset },
          value: 120,
        });
        assert.deepEqual(Object.keys(res.dimensions).sort(), ['grid', 'ruleset', 'seconds']);
        for (const v of Object.values(res.dimensions)) assert.equal(typeof v, 'string');
        soloCount++;
      }
    }
  }
  assert.equal(soloCount, 12);

  // All 48 Rival tuples: 4x4/5x5 x 120/180/300 x quartz/classic x 4 rivals, using playerNetScore (never gross)
  let rivalCount = 0;
  for (const gridSize of [4, 5]) {
    for (const durationSec of [120, 180, 300]) {
      for (const ruleset of ['quartz', 'classic']) {
        for (const rivalId of RIVAL_IDS) {
          const res = finalScore({
            mode: 'rival', gridSize, durationSec, ruleset, rivalId,
            score: 204, // gross
            rivalSettlement: { playerGrossScore: 204, playerNetScore: 164 },
            active: false,
          });
          assert.deepEqual(res, {
            board: 'rival',
            dimensions: { grid: `${gridSize}x${gridSize}`, seconds: String(durationSec), ruleset, rival: rivalId },
            value: 164,
          });
          rivalCount++;
        }
      }
    }
  }
  assert.equal(rivalCount, 48);

  // Mobile Holloway example: gross 185 -> net 149
  const mobHolloway = finalScore({
    mode: 'rival', gridSize: 4, durationSec: 180, ruleset: 'quartz', rivalId: 'holloway',
    score: 185, rivalSettlement: { playerGrossScore: 185, playerNetScore: 149 }, active: false,
  });
  assert.equal(mobHolloway.value, 149);

  // Both Daily rulesets (YYYY-MM-DD local start date, including midnight-spanning start date)
  for (const ruleset of ['quartz', 'classic']) {
    const res = finalScore(
      { mode: 'daily', gridSize: 4, durationSec: 180, ruleset, dailyDate: '2026-12-12', score: 320, active: false },
      { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 320, ruleset } },
    );
    assert.deepEqual(res, { board: 'daily', dimensions: { date: '2026-12-12', ruleset }, value: 320 });
    assert.deepEqual(Object.keys(res.dimensions).sort(), ['date', 'ruleset']);
  }

  // Exact bounds: Solo/Rival 0..212540; Daily 0..66020
  assert.equal(finalScore({ mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 0 }).value, 0);
  assert.equal(finalScore({ mode: 'solo', gridSize: 5, durationSec: 300, ruleset: 'quartz', score: 212540 }).value, 212540);
  assert.equal(finalScore({ mode: 'solo', gridSize: 5, durationSec: 300, ruleset: 'quartz', score: 212541 }), null);
  assert.equal(finalScore({ mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', score: -1 }), null);
  assert.equal(finalScore({ mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 12.5 }), null);
  assert.equal(finalScore({ mode: 'rival', gridSize: 5, durationSec: 300, ruleset: 'quartz', rivalId: 'mercer', rivalSettlement: { playerNetScore: 212540 } }).value, 212540);
  assert.equal(finalScore({ mode: 'rival', gridSize: 5, durationSec: 300, ruleset: 'quartz', rivalId: 'mercer', rivalSettlement: { playerNetScore: 212541 } }), null);
  assert.equal(
    finalScore(
      { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-12', score: 66020 },
      { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 66020, ruleset: 'quartz' } },
    ).value,
    66020,
  );
  assert.equal(
    finalScore(
      { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-12', score: 66021 },
      { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 66021, ruleset: 'quartz' } },
    ),
    null,
  );

  // Exclusions: Relaxed, Practice Daily, synthetic, active, unsettled Rival, unpersisted Daily, bad calendar date
  assert.equal(finalScore({ mode: 'relaxed', gridSize: 4, durationSec: 0, ruleset: 'quartz', score: 100 }), null);
  assert.equal(finalScore({ mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 100, synthetic: true }), null);
  assert.equal(finalScore({ mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', score: 100, active: true }), null);
  assert.equal(finalScore({ mode: 'rival', gridSize: 4, durationSec: 180, ruleset: 'quartz', rivalId: 'boone', score: 50, rivalSettlement: null }), null);
  assert.equal(finalScore({ mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-12', score: 50, isPracticeDaily: true }, { savedAsOfficial: true, persisted: true, entry: { score: 50, ruleset: 'quartz' } }), null);
  assert.equal(finalScore({ mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-12', score: 50 }, { savedAsOfficial: true, persisted: false, entry: { score: 50, ruleset: 'quartz' } }), null);
  assert.equal(finalScore({ mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-02-30', score: 50 }, { savedAsOfficial: true, persisted: true, entry: { score: 50, ruleset: 'quartz' } }), null);
});

test('W1-S2-04: standalone, file://, and direct www.hsargames.com/g/word-grid/ boundaries', () => {
  const clock = createVirtualClock({ startMs: 0 });
  const noop = () => true;

  // file:// stays completely offline and hidden
  const fileEnv = makeHostEnv({ protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', standalone: true });
  assert.equal(connectScores({ win: fileEnv.win, $: fileEnv.$, clock, onTitle: noop, onModes: noop, onSummary: noop, ownsDailyResult: noop, quiet: () => {} }), null);
  assert.equal(fileEnv.els.get('link-high-scores').hidden, true);
  assert.equal(fileEnv.els.get('btn-high-scores').hidden, true);
  assert.equal(fileEnv.listenerCount(), 0);

  // Standalone non-production localhost hides everything
  const localEnv = makeHostEnv({ protocol: 'http:', origin: 'http://127.0.0.1:8765', host: '127.0.0.1:8765', pathname: '/index.html', standalone: true });
  assert.equal(connectScores({ win: localEnv.win, $: localEnv.$, clock, onTitle: noop, onModes: noop, onSummary: noop, ownsDailyResult: noop, quiet: () => {} }), null);
  assert.equal(localEnv.els.get('link-high-scores').hidden, true);
  assert.equal(localEnv.els.get('btn-high-scores').hidden, true);

  // Direct production /g/word-grid/ and /g/word-grid/index.html show manual view link only (zero submission)
  for (const pathname of ['/g/word-grid/', '/g/word-grid/index.html']) {
    const dirEnv = makeHostEnv({ protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname, standalone: true });
    assert.equal(connectScores({ win: dirEnv.win, $: dirEnv.$, clock, onTitle: noop, onModes: noop, onSummary: noop, ownsDailyResult: noop, quiet: () => {} }), null);
    assert.equal(dirEnv.els.get('link-high-scores').hidden, false, `direct ${pathname} exposes manual view link`);
    assert.equal(dirEnv.els.get('link-high-scores').href, '/scores/?game=word-grid');
    assert.equal(dirEnv.els.get('btn-high-scores').hidden, true, `direct ${pathname} never exposes portal open button`);
    assert.equal(dirEnv.els.get('btn-share-score').hidden, true, `direct ${pathname} never exposes Share Score`);
  }
});

test('W1-S2-04: framed handshake, spoofing rejection, retry-stable runId, drawer-less safety, focus fallback, and audio silence', () => {
  const clock = createVirtualClock({ startMs: 100 });
  let screen = 'title';
  let ownsDaily = true;
  const quietLog = [];

  // Also test omitDrawer: true to confirm drawer null-safety
  const minimalEnv = makeHostEnv({ omitDrawer: true });
  const minCtrl = connectScores({
    win: minimalEnv.win, $: minimalEnv.$, clock,
    onTitle: () => true, onModes: () => false, onSummary: () => false,
    ownsDailyResult: () => true, quiet: () => {},
  });
  minimalEnv.win.dispatchMessage({ source: minimalEnv.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' } });
  assert.equal(minimalEnv.els.get('btn-high-scores').hidden, false, 'ready works cleanly without drawer button');
  minCtrl.destroy();

  const env = makeHostEnv();
  const ctrl = connectScores({
    win: env.win, $: env.$, clock,
    onTitle: () => screen === 'title',
    onModes: () => screen === 'modes',
    onSummary: () => screen === 'summary',
    ownsDailyResult: () => ownsDaily,
    quiet: (a) => quietLog.push(a),
  });

  // 1. Exactly one hello to exact location.origin (never '*')
  assert.equal(env.listenerCount(), 1);
  assert.equal(env.posted.length, 1);
  assert.equal(env.posted[0].targetOrigin, 'https://www.hsargames.com');
  assert.deepEqual(env.posted[0].msg, { channel: 'hsg-scores-v1', game: 'word-grid', type: 'hello' });

  // 2. Spoofed messages (wrong source, origin, channel, game, malformed) must be ignored
  for (const bad of [
    { source: {}, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' } },
    { source: env.parent, origin: 'https://evil.example', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' } },
    { source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'other', game: 'word-grid', type: 'ready' } },
    { source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'other-game', type: 'ready' } },
    { source: env.parent, origin: 'https://www.hsargames.com', data: ['ready'] },
    { source: env.parent, origin: 'https://www.hsargames.com', data: null },
  ]) {
    env.win.dispatchMessage(bad);
  }
  assert.equal(env.els.get('btn-high-scores').hidden, true, 'spoofed ready cannot unlock controls');
  assert.equal(env.els.get('btn-drawer-scores').hidden, true);

  // 3. Valid ready (repeated twice) enables controls idempotently with zero extra hello
  const validReady = { source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' } };
  env.win.dispatchMessage(validReady);
  env.win.dispatchMessage(validReady);
  assert.equal(env.posted.length, 1, 'duplicate ready does not re-send hello');
  assert.equal(env.els.get('btn-high-scores').hidden, false);
  assert.equal(env.els.get('btn-drawer-scores').hidden, false);

  // 4. Open from More Modes drawer: double-click sends only 1 open, spoofed closed ignored, valid closed restores focus
  screen = 'modes';
  env.els.get('btn-drawer-scores').click();
  env.els.get('btn-drawer-scores').click();
  assert.equal(env.posted.length, 2, 'double-click emits only one open');
  assert.deepEqual(env.posted[1].msg, { channel: 'hsg-scores-v1', game: 'word-grid', type: 'open' });
  assert.equal(ctrl.isOpen(), true);
  assert.deepEqual(quietLog, [true]);

  env.win.dispatchMessage({ source: {}, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
  assert.equal(ctrl.isOpen(), true, 'spoofed closed ignored');

  env.win.dispatchMessage({ source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
  assert.equal(ctrl.isOpen(), false);
  assert.equal(env.doc.activeElement, env.els.get('btn-drawer-scores'), 'valid closed returns focus to drawer button');
  assert.deepEqual(quietLog, [true, false]);

  // 5. Settled Daily finish: no auto-share, explicit share sends exact 7-key allowlist, retry reuses runId
  screen = 'summary';
  ctrl.finish(
    { mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz', dailyDate: '2026-12-12', score: 155 },
    { savedAsOfficial: true, persisted: true, practiceUnranked: false, entry: { score: 155, ruleset: 'quartz' } },
  );
  assert.equal(env.posted.length, 2, 'finish never auto-shares');
  assert.equal(env.els.get('btn-share-score').hidden, false);
  assert.equal(env.els.get('share-score-value').textContent, '155 pts');

  env.els.get('btn-share-score').click();
  assert.equal(env.posted.length, 3);
  const share1 = env.posted[2].msg;
  assert.deepEqual(Object.keys(share1).sort(), ['board', 'channel', 'dimensions', 'game', 'runId', 'type', 'value']);
  assert.equal(share1.board, 'daily');
  assert.deepEqual(share1.dimensions, { date: '2026-12-12', ruleset: 'quartz' });
  assert.equal(share1.value, 155);
  assert.equal(typeof share1.runId, 'string');

  env.win.dispatchMessage({ source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
  assert.equal(env.doc.activeElement, env.els.get('btn-share-score'));

  // Retry reuses exact same runId
  env.els.get('btn-share-score').click();
  assert.equal(env.posted.length, 4);
  assert.equal(env.posted[3].msg.runId, share1.runId, 'retry reuses identical runId');

  // If Daily ownership is revoked while host is open, closed hides Share Score and falls back focus to assay-heading
  ownsDaily = false;
  env.win.dispatchMessage({ source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' } });
  assert.equal(env.els.get('btn-share-score').hidden, true);
  assert.equal(env.doc.activeElement, env.els.get('assay-heading'), 'revoked share falls back focus cleanly to assay-heading');

  // New eligible finish mints a fresh distinct runId
  ctrl.finish({ mode: 'solo', gridSize: 5, durationSec: 300, ruleset: 'classic', score: 88 });
  env.els.get('btn-share-score').click();
  assert.notEqual(env.posted[4].msg.runId, share1.runId, 'new finish mints a distinct runId');

  ctrl.destroy();
  assert.equal(env.listenerCount(), 0);
});

test('W1-S2-04: audio stays silenced on window focus while scores modal holds suspendForHidden("scores")', () => {
  const winListeners = new Map();
  const docListeners = new Map();
  const doc = {
    hidden: false,
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
  };
  const win = {
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
  };
  let resumeCalls = 0;
  const fakeParam = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, value: 1 };
  const fakeNode = { gain: fakeParam, frequency: fakeParam, Q: fakeParam, connect() { return fakeNode; }, disconnect() {}, start() {}, stop() {} };
  const fakeCtx = {
    state: 'running', currentTime: 0, sampleRate: 44100, destination: fakeNode,
    createGain: () => ({ ...fakeNode, gain: { ...fakeParam } }),
    createBiquadFilter: () => ({ ...fakeNode, type: 'lowpass', frequency: { ...fakeParam }, Q: { ...fakeParam } }),
    createWaveShaper: () => ({ ...fakeNode, curve: null, oversample: '2x' }),
    createDynamicsCompressor: () => ({ ...fakeNode, threshold: { ...fakeParam }, knee: { ...fakeParam }, ratio: { ...fakeParam }, attack: { ...fakeParam }, release: { ...fakeParam } }),
    createConvolver: () => ({ ...fakeNode, buffer: null }),
    createBuffer: (ch, len, sr) => ({ numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ ...fakeNode, buffer: null, loop: false }),
    createOscillator: () => ({ ...fakeNode, type: 'sine', frequency: { ...fakeParam } }),
    createStereoPanner: () => ({ ...fakeNode, pan: { ...fakeParam } }),
    suspend() { this.state = 'suspended'; return Promise.resolve(); },
    resume() { resumeCalls++; this.state = 'running'; return Promise.resolve(); },
    close() { return Promise.resolve(); },
  };
  const audio = createAudioEngine({
    document: doc, window: win, clock: createVirtualClock({ startMs: 0 }),
    createAudioContext: () => fakeCtx,
  });
  try {
    audio.unlock();
    const before = resumeCalls;
    audio.suspendForHidden('scores');
    fakeCtx.state = 'suspended';
    for (const fn of [...(winListeners.get('focus') || [])]) fn({});
    assert.equal(resumeCalls, before, 'window focus must not resume AudioContext while suspended for scores modal');
  } finally {
    audio.destroy();
  }
});

test('W1-S2-04: built index.html contains zero https:// external links', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.equal(/https:\/\//i.test(html), false, 'built index.html must contain zero https:// URLs');
});

test('W6-P-N03: main.js never calls nonexistent scores.close and scores.destroy() releases quiet latch when open', () => {
  const mainSrc = fs.readFileSync(path.join(rootDir, 'src/js/main.js'), 'utf8');
  assert.equal(/\bscores\s*(?:\?\.|\.)\s*close\b/.test(mainSrc), false, 'src/js/main.js must never invoke nonexistent scores.close()');

  const popIdx = mainSrc.indexOf('function onBackPopState()');
  assert.ok(popIdx >= 0, 'onBackPopState exists in src/js/main.js');
  const popBody = mainSrc.slice(popIdx, popIdx + 1200);
  const scoresOpenIdx = popBody.indexOf('scores?.isOpen?.()');
  const layerIdx = popBody.indexOf('ui.focus.hasActiveLayer()');
  assert.ok(scoresOpenIdx >= 0 && layerIdx >= 0 && scoresOpenIdx < layerIdx, 'onBackPopState checks scores?.isOpen?.() before dismissing underlying active layers');

  // Verify destroy() while open releases quiet(false) cleanly and connectScores exposes no close()
  const clock = createVirtualClock({ startMs: 0 });
  const env = makeHostEnv();
  const quietLog = [];
  const ctrl = connectScores({
    win: env.win, $: env.$, clock,
    onTitle: () => true, onModes: () => false, onSummary: () => false,
    ownsDailyResult: () => true,
    quiet: (active) => quietLog.push(active),
  });
  assert.equal('close' in ctrl, false, 'connectScores returns strict hsg-scores-v1 handle without close()');
  env.win.dispatchMessage({ source: env.parent, origin: 'https://www.hsargames.com', data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' } });
  env.els.get('btn-high-scores').click();
  assert.equal(ctrl.isOpen(), true);
  assert.deepEqual(quietLog, [true]);
  ctrl.destroy();
  assert.equal(ctrl.isOpen(), false);
  assert.deepEqual(quietLog, [true, false], 'destroy() while host dialog is open releases quiet(false)');
});


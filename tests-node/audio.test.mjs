// Targeted Node unit verification suite for W4-S4-01 (0 KB Procedural WebAudio Engine).
// Verifies OD-W2-01 budgets, ±0.86 2x WaveShaper, 0.30s open-air IR, 4-bus EQ, strict 2-sharp
// harmonic lockstep (zero G#), ERR-07 Mercer/Vance exclusivity, all 24 cues + named mixes,
// Beat 1B >= 48ms / <= 16 throttle, Rival Pip cooldown, Pause/Hidden/Mute 0% CPU hibernation,
// slider audition, and iOS 'interrupted' AudioContext recovery.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { AUDIO, ASSET_BUDGETS, KINEMATICS, RIVAL_IDS } from '../src/js/config.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { createGameHooks, CANONICAL_AUDIO_LIST, GAME_HOOKS_VERSION } from '../src/js/hooks.js';
import { createGameController } from '../src/js/main.js';
import { createTumblePlan } from '../src/js/board3d.js';
import { loadDict } from '../src/js/dict.js';
import {
  AMBIENCE_BED_GAINS,
  AUDIO_MANIFEST,
  CUE_TONE_GAIN_SCALE,
  FOLK_STRING_VOICING,
  NAMED_MIXES,
  NK07_ARPEGGIO_MIDI,
  TRACE_PENTATONIC_MIDI,
  TWO_SHARP_PITCH_CLASSES,
  buildSoftLimiterCurve,
  createAudioEngine,
  createAudioGraph,
  createPorchImpulseResponse,
  getMusicScoreConfig,
  isTwoSharpMidi,
  measureStereoBuffer,
  midiToHz,
  playCueOnGraph,
  quantizeToTwoSharp,
  renderAudioOffline,
  resolveAudioTarget,
  scheduleMusicRange,
} from '../src/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Deterministic headless WebAudio mock capturing every node, param ramp, oscillator frequency, and buffer
function makeParam(initial = 0) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push({ op: 'set', v, t }); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'lin', v, t }); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'exp', v, t }); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push({ op: 'target', v, t, tc }); },
    cancelScheduledValues(t) { events.push({ op: 'cancel', t }); },
  };
}

function makeMockAudioContext(opts = {}) {
  const sr = opts.sampleRate || 44100;
  const created = {
    gains: [],
    filters: [],
    oscillators: [],
    sources: [],
    panners: [],
    convolvers: [],
    shapers: [],
    compressors: [],
  };
  let state = opts.initialState || 'running';
  let resumeCalls = 0;
  let suspendCalls = 0;
  let closeCalls = 0;

  const ctx = {
    sampleRate: sr,
    currentTime: opts.currentTime ?? 1.0,
    destination: { kind: 'destination' },
    get state() { return state; },
    set _state(s) { state = s; },
    onstatechange: null,
    get resumeCalls() { return resumeCalls; },
    get suspendCalls() { return suspendCalls; },
    get closeCalls() { return closeCalls; },
    created,
    resume() {
      resumeCalls++;
      state = 'running';
      return Promise.resolve();
    },
    suspend() {
      suspendCalls++;
      state = 'suspended';
      return Promise.resolve();
    },
    close() {
      closeCalls++;
      state = 'closed';
      return Promise.resolve();
    },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(i) { return chs[i]; },
      };
    },
    createGain() {
      const node = {
        kind: 'gain',
        gain: makeParam(1),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; },
      };
      created.gains.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        gain: makeParam(0),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; },
      };
      created.filters.push(node);
      return node;
    },
    createOscillator() {
      const node = {
        kind: 'oscillator',
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        startedAt: null,
        stoppedAt: null,
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; },
        start(t = 0) { this.startedAt = t; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      created.oscillators.push(node);
      return node;
    },
    createBufferSource() {
      const node = {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        startedAt: null,
        offset: 0,
        stoppedAt: null,
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; },
        start(t = 0, off = 0) { this.startedAt = t; this.offset = off; },
        stop(t = 0) { this.stoppedAt = t; },
      };
      created.sources.push(node);
      return node;
    },
    createStereoPanner() {
      const node = {
        kind: 'panner',
        pan: makeParam(0),
        connections: [],
        disconnected: false,
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() { this.disconnected = true; },
      };
      created.panners.push(node);
      return node;
    },
    createConvolver() {
      const node = {
        kind: 'convolver',
        buffer: null,
        normalize: true,
        connections: [],
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() {},
      };
      created.convolvers.push(node);
      return node;
    },
    createDynamicsCompressor() {
      const node = {
        kind: 'compressor',
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        connections: [],
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() {},
      };
      created.compressors.push(node);
      return node;
    },
    createWaveShaper() {
      const node = {
        kind: 'waveshaper',
        curve: null,
        oversample: 'none',
        connections: [],
        connect(dest) { this.connections.push(dest); return dest; },
        disconnect() {},
      };
      created.shapers.push(node);
      return node;
    },
  };
  return ctx;
}

test('W4-S4-01: src/js/audio.js satisfies 0 KB binary audio, inline.mjs hygiene, and OD-W6-01 budgets', () => {
  assert.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 2400 * 1024);
  assert.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 950 * 1024);

  const src = fs.readFileSync(path.join(ROOT, 'src/js/audio.js'), 'utf8');
  assert.ok(!/^\s*export\s+\*/m.test(src), 'no export *');
  assert.ok(!/^\s*export\s+\{[^}]*\}\s+from\b/m.test(src), 'no re-export from');
  assert.ok(!/^\s*export\s+let\b/m.test(src), 'no export let');
  assert.ok(!/from\s+['"]node:/m.test(src), 'no node: imports');
  assert.ok(!/\bMath\.random\s*\(/.test(src), 'zero Math.random in audio.js (uses seeded Mulberry32)');
  assert.ok(!/https?:\/\//i.test(src), 'zero remote URLs');
  assert.ok(!/\bfetch\s*\(/.test(src), 'zero fetch() calls');
  assert.ok(!/\.(mp3|ogg|wav|m4a)\b/i.test(src), 'zero external audio file references');

  assert.equal(AUDIO_MANIFEST.music.length, 6, '6 music states');
  assert.equal(AUDIO_MANIFEST.ambience.length, 4, '4 ambience beds');
  assert.equal(AUDIO_MANIFEST.cues.length, 24, '24 canonical cues');
  assert.deepEqual(NAMED_MIXES, [
    'mix:act3-bridge-specimen',
    'mix:act3-rival-strikethrough',
    'mix:act3-stacked-showdown',
  ]);
});

test('W4-S4-01: ±0.86 2x Master WaveShaper, 0.30s open-air IR, and 4-bus EQ graph match ERR-07 & CD-WF6-06', () => {
  const curve = buildSoftLimiterCurve(1025);
  assert.equal(curve.length, 1025);
  assert.equal(curve[512], 0, 'exact 0 DC offset at center');

  let maxAbs = 0;
  for (let i = 0; i < curve.length; i++) {
    const x = (i * 2) / (curve.length - 1) - 1;
    const y = curve[i];
    if (Math.abs(y) > maxAbs) maxAbs = Math.abs(y);
    if (Math.abs(x) <= AUDIO.waveShaperLinearKnee + 1e-6) {
      assert.ok(Math.abs(y - x) < 1e-5, `1:1 linear below 0.78 at x=${x}, y=${y}`);
    }
    if (i > 0) assert.ok(curve[i] >= curve[i - 1], 'transfer curve is strictly monotonic');
  }
  assert.ok(maxAbs <= AUDIO.waveShaperCeiling + 1e-6, `curve ceiling ${maxAbs} <= 0.86`);
  assert.ok(maxAbs >= 0.85, `curve utilizes headroom up to ~0.86 (got ${maxAbs})`);

  const ctx = makeMockAudioContext();
  const ir1 = createPorchImpulseResponse(ctx, 42);
  const ir2 = createPorchImpulseResponse(ctx, 42);
  assert.equal(ir1.numberOfChannels, 2);
  assert.ok(Math.abs(ir1.duration - 0.30) < 0.002, `IR duration ${ir1.duration}s === 0.30s (<= 0.35s)`);
  assert.deepEqual(Array.from(ir1.getChannelData(0).slice(0, 512)), Array.from(ir2.getChannelData(0).slice(0, 512)), 'deterministic seeded IR');

  // Verify IR tail decays strongly by 0.26s (open-air porch, never cavernous)
  const irL = ir1.getChannelData(0);
  const earlyPeak = Math.max(...Array.from(irL.slice(0, Math.round(0.03 * 44100)), Math.abs));
  const latePeak = Math.max(...Array.from(irL.slice(Math.round(0.25 * 44100)), Math.abs));
  assert.ok(earlyPeak > 0.05 && latePeak < earlyPeak * 0.08, `open-air outdoor decay (early=${earlyPeak.toFixed(4)}, late=${latePeak.toFixed(5)})`);

  // Verify full 4-bus + safety chain wiring
  const g = createAudioGraph(ctx, { sfxVolume: 0.85, musicVolume: 0.55, seed: 7 });
  assert.equal(g.waveShaper.oversample, '2x', 'CD-WF6-06: WaveShaper oversample === 2x');
  assert.equal(g.compressor.threshold.value, -3.0);
  assert.equal(g.compressor.ratio.value, 20.0);
  assert.equal(g.filters.ambHpf.frequency.value, 180);
  assert.equal(g.filters.ambLpf.frequency.value, 750, 'CD-WF4-11: ambience LPF strictly <= 750 Hz');
  assert.equal(g.filters.musicScoop.frequency.value, 2600);
  assert.equal(g.filters.musicScoop.gain.value, -3.0);
  assert.equal(g.filters.masterHpf.frequency.value, 45);
  assert.equal(g.filters.masterPresence.frequency.value, 3600);
  assert.equal(g.filters.masterPresence.gain.value, -1.5);
  assert.equal(g.convolver.normalize, false);

  // Verify musicWetSend is post-musicOutGain (zero reverb leak at musicVolume = 0)
  // AND Porch Music and Ambience volumes are independent channels
  g.setVolumes({ musicVolume: 0, immediate: true });
  assert.equal(g.buses.musicOut.gain.value, 0);
  assert.ok(g.buses.ambienceOut.gain.value > 0, 'setting musicVolume = 0 leaves ambience independent');
  g.setVolumes({ ambienceVolume: 0, immediate: true });
  assert.equal(g.buses.ambienceOut.gain.value, 0);
});

test('W4-S4-01: strict 2-sharp harmonic lockstep (ZERO G# anywhere) & ERR-07 Mercer/Vance separation', () => {
  // Verify helper & scales
  assert.equal(isTwoSharpMidi(68), false, 'G#4 (MIDI 68) is strictly banned');
  assert.equal(isTwoSharpMidi(56), false, 'G#3 (MIDI 56) is strictly banned');
  assert.equal(isTwoSharpMidi(80), false, 'G#5 (MIDI 80) is strictly banned');
  assert.equal(TWO_SHARP_PITCH_CLASSES.includes(8), false);
  for (const m of [...TRACE_PENTATONIC_MIDI, ...NK07_ARPEGGIO_MIDI]) {
    assert.equal(isTwoSharpMidi(m), true, `MIDI ${m} must be in 2-sharp D-Major`);
  }
  assert.equal(isTwoSharpMidi(quantizeToTwoSharp(68)), true, 'quantizer eliminates G#');

  // Verify EVERY music state x EVERY rival preset produces 100% 2-sharp pitches, rich form, and ZERO G#
  const ctx = makeMockAudioContext();
  const graph = createAudioGraph(ctx, { sfxVolume: 1.0, musicVolume: 1.0 });

  for (const stateId of AUDIO_MANIFEST.music) {
    const rivalsToCheck = stateId === 'STATE_SURFACE_PANNING' || stateId === 'STATE_VEIN_DRIVE' || stateId === 'STATE_LAST_LIGHT'
      ? [null, ...RIVAL_IDS]
      : [null];
    for (const rivalId of rivalsToCheck) {
      const cfg = getMusicScoreConfig(stateId, { rivalId, ruleset: 'quartz' });
      assert.equal(cfg.acts12Escapement, false, `${stateId}/${rivalId}: zero escapement in music (ERR-07)`);

      const res = scheduleMusicRange(ctx, graph, 0, 24, stateId, { rivalId, seed: 17 });
      assert.ok(res.formBars >= 16, `${stateId} formBars ${res.formBars} >= 16`);
      assert.ok(res.distinctBars >= 8, `${stateId} distinctBars ${res.distinctBars} >= 8`);
      assert.ok(res.pitches >= 5, `${stateId} pitches ${res.pitches} >= 5`);
      assert.ok(res.notes >= 32, `${stateId} notes ${res.notes} >= 32`);
      for (const midi of res.pitchList) {
        const pc = ((midi % 12) + 12) % 12;
        assert.notEqual(pc, 8, `${stateId}/${rivalId} emitted forbidden G# (MIDI ${midi})`);
        assert.equal(isTwoSharpMidi(midi), true, `${stateId}/${rivalId} emitted out-of-key MIDI ${midi}`);
      }
    }
  }

  // Verify ERR-07 specific Rival rules
  const vanceAct1 = getMusicScoreConfig('STATE_SURFACE_PANNING', { rivalId: 'vance' });
  const vanceAct2 = getMusicScoreConfig('STATE_VEIN_DRIVE', { rivalId: 'vance' });
  const vanceAct3 = getMusicScoreConfig('STATE_LAST_LIGHT', { rivalId: 'vance' });
  assert.equal(vanceAct1.mode, 'D_MAJOR_A_PEDAL', 'ERR-07: Vance Act 1 uses D-Major / A-pedal (not B-Aeolian)');
  assert.equal(vanceAct2.mode, 'D_MAJOR_A_PEDAL', 'ERR-07: Vance Act 2 uses D-Major / A-pedal');
  assert.equal(vanceAct1.pedalBassMidi, 45);
  assert.equal(vanceAct3.mode, 'B_AEOLIAN', 'ERR-07: Act 3 Last-Light pivots unmistakably to B-Aeolian');

  const mercerAct1 = getMusicScoreConfig('STATE_SURFACE_PANNING', { rivalId: 'mercer' });
  const mercerAct2 = getMusicScoreConfig('STATE_VEIN_DRIVE', { rivalId: 'mercer' });
  assert.equal(mercerAct1.mode, 'A_MIXOLYDIAN');
  assert.equal(mercerAct1.acts12Escapement, false, 'CD-WF6-06: Mercer Acts 1-2 have zero brass escapement');
  assert.equal(mercerAct2.acts12Escapement, false);

  // Pure Classic strips airPad; reduced motion holds Act 2 subdivision in Last-Light
  assert.equal(getMusicScoreConfig('STATE_TITLE_PORCH', { ruleset: 'classic' }).airPad, false);
  assert.equal(
    getMusicScoreConfig('STATE_LAST_LIGHT', { motionProfile: 'reduced' }).rhythms,
    getMusicScoreConfig('STATE_VEIN_DRIVE').rhythms,
    'Reduced motion holds Act 2 subdivision in Last-Light',
  );
});

test('W4-S4-01: all 24 cues synthesize cleanly with orthogonal phone-clear rejections, 68ms knock & zero buzzers', () => {
  const ctx = makeMockAudioContext();
  const graph = createAudioGraph(ctx, { sfxVolume: 1.0, musicVolume: 1.0 });

  for (const cue of AUDIO_MANIFEST.cues) {
    const beforeNodes = ctx.created.oscillators.length + ctx.created.sources.length;
    const res = playCueOnGraph(ctx, graph, cue, 1.0, { step: 3, isQu: true, tier: 2, pan: 0.55, finalFive: true });
    const afterNodes = ctx.created.oscillators.length + ctx.created.sources.length;
    assert.ok(afterNodes > beforeNodes, `cue ${cue} must schedule oscillator/noise voices`);
    assert.ok(res && res.bus && res.gain > 0, `cue ${cue} returns telemetry`);
  }

  // Verify ZERO square or sawtooth arcade buzzers across all 3 rejection cues (CD-WF4-10)
  for (const rej of ['reject_too_short', 'reject_already_claimed', 'reject_not_in_dict']) {
    const c = makeMockAudioContext();
    const g = createAudioGraph(c);
    playCueOnGraph(c, g, rej, 1.0, { seed: 5 });
    for (const osc of c.created.oscillators) {
      assert.ok(osc.type !== 'square' && osc.type !== 'sawtooth', `${rej} must never use harsh ${osc.type} buzzer`);
    }
    if (rej === 'reject_already_claimed') {
      const starts = [...new Set(c.created.oscillators.map((o) => Number(o.startedAt.toFixed(4))))].sort((a, b) => a - b);
      assert.equal(starts.length, 2, 'reject_already_claimed emits 2 distinct knocks');
      assert.ok(Math.abs((starts[1] - starts[0]) - KINEMATICS.REJECTION_DOUBLE_KNOCK_MS / 1000) < 0.002, '68ms knock spacing');
    }
    if (rej === 'reject_not_in_dict') {
      // Must include 420-720 Hz (Q=1.4) matte-shale stone-grit bandpass transient (CD-WF4-10)
      const gritFilter = c.created.filters.find((f) => f.type === 'bandpass' && f.frequency.value >= 420 && f.frequency.value <= 720 && Math.abs(f.Q.value - 1.4) < 0.05);
      assert.ok(gritFilter, 'reject_not_in_dict includes 420-720 Hz Q=1.4 matte-shale grit transient');
      const gritSrc = c.created.sources[0];
      assert.ok(gritSrc && (gritSrc.stoppedAt - gritSrc.startedAt) <= 0.045, 'matte-shale grit transient stays brief');
    }
  }

  // Verify NK-07 plays exact 5-note D-Major arpeggio D5-F#5-A5-C#6-D6
  const cNk = makeMockAudioContext();
  const gNk = createAudioGraph(cNk);
  playCueOnGraph(cNk, gNk, 'nk07_crystal_chime', 1.0, { seed: 3 });
  const nkStarts = [...new Set(cNk.created.oscillators.map((o) => Number(o.startedAt.toFixed(3))))].sort((a, b) => a - b);
  assert.equal(nkStarts.length, 5, 'NK-07 plays 5 staggered arpeggio notes');
  const nkBaseFreqs = nkStarts.map((st) => Math.min(...cNk.created.oscillators.filter((o) => Number(o.startedAt.toFixed(3)) === st).map((o) => o.frequency.value)));
  for (let i = 0; i < 5; i++) {
    const expected = midiToHz(NK07_ARPEGGIO_MIDI[i]);
    assert.ok(Math.abs(nkBaseFreqs[i] - expected) / expected < 0.01, `NK-07 note ${i} matches ${expected.toFixed(1)} Hz`);
  }
});

test('W4-S4-01: live engine enforces Beat 1B >=48ms/<=16 throttle, Rival Pip cooldown, 0% idle CPU hibernation, slider audition & iOS recovery', () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  let mockCtx = null;
  const intervals = new Map();
  let intSeq = 1;
  const logs = [];

  const engine = createAudioEngine({
    clock: clk,
    window: null,
    document: null,
    onLog: (ev, meta) => logs.push({ ev, ...meta }),
    createAudioContext: () => {
      mockCtx = makeMockAudioContext({ currentTime: 2.0 });
      return mockCtx;
    },
    setInterval: (fn, ms) => { const id = intSeq++; intervals.set(id, { fn, ms }); return id; },
    clearInterval: (id) => { intervals.delete(id); },
  });

  // Unlock starts 25ms music scheduler & ambience bed
  engine.unlock();
  assert.equal(intervals.size, 1, 'music pump interval armed while active');
  assert.ok(engine.getDebugState().activeAmbienceNodeCount > 0, 'ambience sources active on Title');

  // Trace step >= 22ms retrigger guard
  assert.equal(engine.playCue('trace_step', { step: 1, col: 0, gridSize: 4 }).played, true);
  clk.step(10);
  assert.equal(engine.playCue('trace_step', { step: 2, col: 1, gridSize: 4 }).reason, 'trace_retrigger_guard');
  clk.step(20);
  assert.equal(engine.playCue('trace_step', { step: 2, col: 1, gridSize: 4 }).played, true);

  // Rival Pip >= 2.5s cooldown AND suppression during player claim burst + dynamic stereo pan
  engine.playCue('claim_short_3_4');
  assert.equal(engine.playCue('rival_claim_pip', { pan: -0.55 }).reason, 'rival_pip_throttled', 'suppressed during claim burst');
  clk.advance(300);
  const rv1 = engine.playCue('rival_claim_pip', { pan: -0.55 });
  assert.equal(rv1.played, true);
  assert.equal(rv1.pan, -0.55, 'ERR-07 dynamic left-handed landscape pan -0.55');
  clk.advance(1000);
  assert.equal(engine.playCue('rival_claim_pip', { pan: 0.55 }).reason, 'rival_pip_throttled', '>= 2.5s cooldown');
  clk.advance(1600);
  const rv2 = engine.playCue('rival_claim_pip', { pan: 0.0 });
  assert.equal(rv2.played, true);
  assert.equal(rv2.pan, 0.0, 'ERR-07 portrait center pan 0.0');

  // Beat 1B >= 48ms min interval and <= 16 max ticks per wave (ERR-01)
  engine.resetBeat1BWave();
  let playedTicks = 0;
  for (let i = 0; i < 40; i++) {
    const r = engine.playCue('beat1b_strike_tick');
    if (r.played) playedTicks++;
    clk.step(20); // 20ms visual stride -> audio throttled >= 48ms & capped <= 16!
  }
  assert.ok(playedTicks >= 10 && playedTicks <= AUDIO.beat1BMaxAudioTicks, `Beat 1B ticks ${playedTicks} <= 16`);
  engine.cancelBeat1B(40);
  assert.equal(engine.getDebugState().beat1BTicksThisWave, 0);

  // Voluntary Pause: 0% idle CPU hibernation + slider audition still fires <= 300ms cue (ERR-07)
  engine.suspendForPause('button');
  assert.equal(intervals.size, 0, 'Pause clears music scheduler interval (0% idle CPU)');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'Pause disconnects ambience sources');
  assert.equal(engine.playSliderAudition('sfx').played, true, 'SFX slider audition fires while paused in S08');
  assert.equal(engine.playSliderAudition('music').played, true, 'Music slider audition fires while paused in S08');
  assert.equal(intervals.size, 0, 'Slider audition does NOT restart continuous Pause music loop');

  engine.resumeFromPause('button');
  assert.equal(intervals.size, 1, 'Resume restores music pump');

  // Silent pause-exit via clearPauseState() for non-resume exits from S08_PAUSED_VEILED (W4-S4-01 hotfix)
  engine.suspendForPause('button');
  assert.equal(engine.getDebugState().paused, true);
  assert.equal(intervals.size, 0);
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0);
  assert.equal(engine.playCue('sluice_veil_open').reason, 'paused', 'Gameplay cue blocked while paused');
  const logLenBeforeClear = logs.length;
  assert.equal(engine.clearPauseState(), true, 'clearPauseState returns true when clearing paused state');
  assert.equal(engine.getDebugState().paused, false, 'clearPauseState clears paused flag');
  assert.equal(intervals.size, 1, 'clearPauseState restores music scheduler');
  assert.ok(engine.getDebugState().activeAmbienceNodeCount > 0, 'clearPauseState restores ambience nodes');
  assert.equal(
    logs.slice(logLenBeforeClear).some((e) => e.cue === 'veil_resume_open'),
    false,
    'clearPauseState does NOT play veil_resume_open',
  );
  assert.equal(engine.playCue('sluice_veil_open').played, true, 'Gameplay cues play again after clearPauseState');
  assert.equal(engine.clearPauseState(), false, 'clearPauseState returns false when already unpaused');

  // clearPauseState({ sync: false }) clears paused for round_end_resolve without restarting old loop prematurely
  engine.suspendForPause('button');
  assert.equal(engine.clearPauseState({ sync: false }), true);
  assert.equal(engine.getDebugState().paused, false);
  assert.equal(intervals.size, 0, 'sync:false defers scheduler restart until next screen sets music/ambience');
  assert.equal(engine.playCue('round_end_resolve').played, true, 'round_end_resolve plays after sync:false clear');
  engine.clearPauseState();
  assert.equal(intervals.size, 1, 'follow-up clearPauseState() ensures scheduler restarts when eligible');

  // clearPauseState() respects mute hibernation (clears paused flag without restarting muted loop)
  engine.suspendForPause('button');
  engine.setMuted(true);
  engine.clearPauseState();
  assert.equal(engine.getDebugState().paused, false, 'paused cleared even while muted');
  assert.equal(intervals.size, 0, 'muted scheduler remains halted after clearPauseState');
  engine.setMuted(false);
  assert.equal(intervals.size, 1, 'unmuting after clearPauseState immediately restores music loop');

  // Mute & musicVolume === 0 hibernation (CD-WF4-10)
  engine.setMuted(true);
  assert.equal(intervals.size, 0, 'Mute halts scheduler completely');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'Mute disconnects ambience');
  engine.setMuted(false);
  assert.equal(intervals.size, 1);

  // Independent Porch Music vs Ambience hibernation (CD-WF4-10)
  engine.setVolumes({ musicVolume: 0 });
  assert.equal(intervals.size, 0, 'musicVolume === 0 halts music scheduler (0% music CPU)');
  assert.ok(engine.getDebugState().activeAmbienceNodeCount > 0, 'musicVolume === 0 keeps ambience active when ambienceVolume > 0');
  engine.setVolumes({ ambienceVolume: 0 });
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'ambienceVolume === 0 disconnects ambience nodes');
  engine.setVolumes({ musicVolume: 0.55 });
  assert.equal(intervals.size, 1, 'restoring musicVolume restarts music while ambience stays off');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'ambience remains off when ambienceVolume === 0');
  engine.setVolumes({ ambienceVolume: 0.55 });
  assert.ok(engine.getDebugState().activeAmbienceNodeCount > 0, 'restoring ambienceVolume reconnects ambience');

  // Ambience slider audition works while paused without waking continuous loops
  engine.suspendForPause('button');
  const ambAud = engine.playSliderAudition('ambience');
  assert.equal(ambAud.played, true, 'ambience slider audition plays while paused');
  assert.equal(ambAud.bus, 'ambienceBus');
  assert.equal(intervals.size, 0, 'ambience slider audition does not wake paused scheduler');
  engine.resumeFromPause('button');

  // document.hidden: 15ms ramp + suspend + 0% background CPU
  engine.suspendForHidden('hidden');
  assert.equal(intervals.size, 0);
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0);
  clk.step(20);
  assert.equal(mockCtx.state, 'suspended', 'AudioContext suspended after 15ms ramp on hidden');
  engine.resumeFromVisible();
  assert.equal(mockCtx.state, 'running');

  // iOS Safari 'interrupted' state recovery (CD-WF4-10)
  const resumesBefore = mockCtx.resumeCalls;
  mockCtx._state = 'interrupted';
  mockCtx.onstatechange();
  assert.ok(mockCtx.resumeCalls > resumesBefore, 'iOS interrupted AudioContext triggers automatic resume recovery');
  assert.equal(mockCtx.state, 'running');

  // Active Last-Light fades active_sluice ambience to silence (CD-WF4-11)
  engine.setAmbience('active_sluice');
  assert.ok(engine.getDebugState().activeAmbienceNodeCount > 0);
  engine.setMusicState('STATE_LAST_LIGHT');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'active_sluice silenced in Act 3 Last-Light');

  engine.destroy();
  assert.equal(intervals.size, 0);
  assert.equal(mockCtx.closeCalls, 1);
});

test('W4-S4-01: renderAudioOffline supports all targets, aliases, named mixes, WAV base64 & peak/RMS stats', async () => {
  // Mock OfflineAudioContext returning a deterministic non-silent stereo sine buffer
  class MockOfflineAudioContext {
    constructor(channels, length, sampleRate) {
      const inner = makeMockAudioContext({ sampleRate, currentTime: 0 });
      Object.assign(this, inner);
      this._channels = channels;
      this._length = length;
      this._sampleRate = sampleRate;
    }
    async startRendering() {
      const buf = this.createBuffer(this._channels, this._length, this._sampleRate);
      const L = buf.getChannelData(0);
      const R = buf.getChannelData(1);
      const oscCount = this.created.oscillators.length + this.created.sources.length;
      const amp = Math.min(0.75, 0.1 + oscCount * 0.01);
      for (let i = 0; i < this._length; i++) {
        L[i] = amp * Math.sin((2 * Math.PI * 587.33 * i) / this._sampleRate);
        R[i] = amp * 0.9 * Math.sin((2 * Math.PI * 880 * i) / this._sampleRate);
      }
      return buf;
    }
  }

  const m = await renderAudioOffline('STATE_TITLE_PORCH', 8, true, {
    OfflineAudioContext: MockOfflineAudioContext,
    sampleRate: 8000,
    seed: 11,
  });
  assert.equal(m.ok, true);
  assert.equal(m.seconds, 8);
  assert.ok(m.peak > 0 && m.peak < 0.92);
  assert.equal(m.longestSilence, 0);
  assert.ok(m.stereo > 0);
  assert.ok(typeof m.wav === 'string' && m.wav.length > 100);
  assert.equal(Buffer.from(m.wav, 'base64').subarray(0, 4).toString('ascii'), 'RIFF');
  assert.ok(m.built.formBars >= 16 && m.built.notes > 0);

  // Named Act 3 worst-case mixes & Wave-2 alias resolution
  assert.equal(resolveAudioTarget('STATE_SOLO_FLOW').id, 'STATE_SURFACE_PANNING');
  assert.equal(resolveAudioTarget('reject_not_in_list').id, 'reject_not_in_dict');
  for (const mixName of NAMED_MIXES) {
    const mr = await renderAudioOffline(mixName, 1.5, false, {
      OfflineAudioContext: MockOfflineAudioContext,
      sampleRate: 8000,
      sfxVolume: 1.0,
      musicVolume: 1.0,
      ambienceVolume: 1.0,
      masterVolume: 1.0,
      seed: 21,
    });
    assert.equal(mr.ok, true, `${mixName} renders cleanly`);
    assert.equal(mr.wav, null);
    assert.ok(mr.peak > 0 && mr.peak < 0.92);
  }

  // Measure stereo buffer silence detection
  const quiet = new Float32Array(8000);
  const stats = measureStereoBuffer(quiet, quiet, 8000);
  assert.equal(stats.peak, 0);
  assert.equal(stats.longestSilence, 1);
});

test('W6-S6-02: hooks.js audioList/audioRender merge window.__FV, increment omitted seeds, and emit WF-4 getAudioLog schema', async () => {
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 500 });
  const receivedOpts = [];
  const fakeCtrl = {
    clock: clk,
    isReady: () => true,
    isIdle: () => true,
    setSeed: (n) => n,
    getState: () => ({}),
    getLayoutMetrics: () => ({}),
    getRenderStats: () => ({}),
    step: () => ({}),
    act: () => ({}),
  };
  const hooks = createGameHooks(fakeCtrl, { clock: clk });
  assert.equal(GAME_HOOKS_VERSION, '1.1.0-wave3');
  assert.deepEqual(CANONICAL_AUDIO_LIST, AUDIO_MANIFEST);
  assert.equal(hooks.audioList().music.length, 6);
  assert.equal(hooks.audioList().ambience.length, 4);
  assert.equal(hooks.audioList().cues.length, 24);
  assert.ok(!hooks.audioList().ambience.includes('sluice_water_bed'), 'CD-WF4-11: no active sluice water bed in manifest');

  hooks.attachAudioEngine({
    audioList: () => ({ music: [...AUDIO_MANIFEST.music], ambience: [...AUDIO_MANIFEST.ambience], cues: [...AUDIO_MANIFEST.cues] }),
    audioRender: async (name, seconds, wantWav, opts) => {
      receivedOpts.push({ name, seconds, wantWav, opts });
      return { ok: true, name, seconds, peak: 0.42, opts };
    },
  });

  const prevFv = globalThis.__FV;
  try {
    globalThis.__FV = { sfxVolume: 1.0, musicVolume: 1.0, masterVolume: 1.0 };
    const r1 = await hooks.audioRender('claim_bridge_3x', 1.2, false);
    const r2 = await hooks.audioRender('claim_bridge_3x', 1.2, false);
    const r3 = await hooks.audioRender('claim_bridge_3x', 1.2, false, { seed: 42, sfxVolume: 0.5 });
    assert.equal(r1.opts.sfxVolume, 1.0, '__FV sfxVolume merged');
    assert.equal(r1.opts.musicVolume, 1.0, '__FV musicVolume merged');
    assert.equal(r1.opts.ambienceVolume, 1.0, 'ambienceVolume tracks __FV musicVolume when omitted');
    assert.notEqual(r1.opts.seed, r2.opts.seed, 'omitted seeds auto-increment deterministically for full-volume distinct > 1');
    assert.equal(r3.opts.seed, 42, 'explicit opts.seed takes precedence');
    assert.equal(r3.opts.sfxVolume, 0.5, 'explicit opts override __FV');
  } finally {
    if (prevFv === undefined) delete globalThis.__FV;
    else globalThis.__FV = prevFv;
  }

  // Verify WF-4 getAudioLog schema + backward-compatible event field
  const entry = hooks.logAudio('claim_bridge_3x', {
    bus: 'sfxGameplayBus', cue: 'claim_bridge_3x', state: 'STATE_LAST_LIGHT',
    pan: 0.25, pitchRatio: 1.002, gain: 0.34, muted: false, vfxDriftMs: 3,
  });
  assert.equal(entry.event, 'claim_bridge_3x');
  assert.equal(entry.cue, 'claim_bridge_3x');
  assert.equal(entry.bus, 'sfxGameplayBus');
  assert.equal(entry.state, 'STATE_LAST_LIGHT');
  assert.equal(entry.pan, 0.25);
  assert.equal(entry.pitchRatio, 1.002);
  assert.equal(entry.gain, 0.34);
  assert.equal(entry.muted, false);
  assert.equal(entry.vfxDriftMs, 3);
  assert.equal(entry.tMs, 500);
});

test('W6-S6-02: main.js wires live audio engine across gameplay cues, music states, ambience, pause/hidden & NK-07', async (t) => {
  const dictB64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
  const cubesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
  const specimensData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
  const dict = await loadDict(dictB64);

  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 10000 });
  const map = new Map();
  const storageBackend = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const c2d = {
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
  const mockCanvas = { width: 336, height: 336, style: {}, getContext: () => c2d };
  const docListeners = new Map();
  const doc = {
    hidden: false,
    documentElement: { setAttribute: noop, removeAttribute: noop, style: { setProperty: noop }, scrollWidth: 1280, scrollHeight: 800 },
    body: { classList: { add: noop, remove: noop, toggle: noop } },
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev); },
  };
  const winListeners = new Map();
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, __TEST__: true,
    location: { search: '?art=0' },
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
  };

  let ctxRef = null;
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData, specimensData,
    storageBackend, canvas: mockCanvas, createCanvas: () => ({ ...mockCanvas }),
    createAudioContext: () => { ctxRef = makeMockAudioContext({ currentTime: 1.0 }); return ctxRef; },
  });
  let destroyed = false;
  const safeDestroy = () => { if (!destroyed) { destroyed = true; ctrl.destroy(); } };
  t.after(safeDestroy);
  try {

  // Boot state: STATE_TITLE_PORCH + title_bench
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_TITLE_PORCH');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'title_bench');

  // Unlock & start forced Quartz board with Vein Bridge + Specimen ("QUARTZ" / "PINE")
  ctrl.audio.unlock();
  ctrl.hooks.clearAudioLog();
  ctrl.hooks.act('setForcedBoard', {
    faces: ['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'P', 'P', 'I', 'N', 'E', 'C', 'O', 'V', 'E'],
    veinIndices: [1, 10], // U (row 0 col 1) and N (row 2 col 2) -> Chebyshev distance = 2!
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    startActive: true,
  });
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_SURFACE_PANNING');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'active_sluice');

  // Trace & claim valid words, rejections, rotate, peel, bridge lock
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE (hits vein 10 -> claim_vein_2x)
  clk.advance(50);
  ctrl.hooks.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // duplicate -> reject_already_claimed
  clk.advance(50);
  ctrl.hooks.act('tracePath', { path: [8, 9], submit: true }); // too short -> reject_too_short
  clk.advance(50);
  ctrl.hooks.act('tracePath', { path: [0, 4, 5], submit: true }); // QTZ -> reject_not_in_dict
  clk.advance(50);
  ctrl.hooks.act('rotate', 1); // tray_rotate
  clk.advance(50);
  ctrl.hooks.act('ringCrystalSeal'); // nk07_crystal_chime

  // Trigger Pause & Resume + visibilitychange(hidden)
  ctrl.hooks.act('pause');
  assert.equal(ctrl.audio.getDebugState().paused, true);
  assert.equal(ctrl.audio.getDebugState().schedulerActive, false);
  ctrl.hooks.act('resume');
  assert.equal(ctrl.audio.getDebugState().paused, false);

  // Advance to Last-Light (<= 30s), verify music transition + escapement, then expire to Assay
  ctrl.hooks.act('setTimeRemaining', 15000);
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_LAST_LIGHT');
  ctrl.hooks.act('finishRound', { immediateAssay: true });
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_ASSAY_RESOLUTION');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'assay_porch');

  // Verify logged cues include canonical WF-4 names and complete telemetry schema
  const events = new Set(ctrl.hooks.getAudioLog().map((e) => e.cue));
  for (const expected of [
    'sluice_veil_open', 'trace_step', 'trace_step_vein', 'claim_vein_2x',
    'reject_already_claimed', 'reject_too_short', 'reject_not_in_dict',
    'tray_rotate', 'nk07_crystal_chime', 'sluice_veil_pause_shut',
    'veil_resume_open', 'round_end_resolve',
  ]) {
    assert.ok(events.has(expected), `main.js must fire canonical audio cue ${expected}`);
  }
  const sample = ctrl.hooks.getAudioLog().find((e) => e.cue === 'claim_vein_2x');
  assert.equal(sample.bus, 'sfxGameplayBus');
  assert.equal(typeof sample.pitchRatio, 'number');
  assert.equal(typeof sample.gain, 'number');
  assert.equal(typeof sample.vfxDriftMs, 'number');

  // Relaxed mode switches to STATE_RELAXED_CREEK + relaxed_creek_bed
  ctrl.hooks.act('startRelaxed', { gridSize: 4, seed: 11, skipVeil: true });
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_RELAXED_CREEK');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'relaxed_creek_bed');

  // Return to title restores STATE_TITLE_PORCH + title_bench
  ctrl.hooks.act('returnToTitle');
  assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_TITLE_PORCH');
  assert.equal(ctrl.audio.getDebugState().ambienceState, 'title_bench');

  safeDestroy();
  assert.ok(ctxRef && ctxRef.closeCalls >= 1, 'destroy() cleanly closes AudioContext');
  } finally {
    safeDestroy();
  }
});

test('W6-S6-02 hotfix: Pause -> Quit/Restart/Daily exits clear audio pause and Reset Save syncs live audio engine', async (t) => {
  const dictB64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
  const cubesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
  const specimensData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
  const dict = await loadDict(dictB64);

  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 20000 });
  const map = new Map();
  const storageBackend = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const c2d = {
    save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
    rect: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    drawImage: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    measureText: (txt) => ({ width: String(txt || '').length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
  };
  const mockCanvas = { width: 336, height: 336, style: {}, getContext: () => c2d };
  const els = new Map();
  const makeEl = (id, initVal = '85') => {
    const l = new Map();
    const attrs = new Map();
    const el = {
      id,
      value: initVal,
      disabled: false,
      textContent: '',
      style: { setProperty: noop },
      classList: { add: noop, remove: noop, toggle: noop },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      hasAttribute(k) { return attrs.has(k); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener(type, fn) { if (!l.has(type)) l.set(type, new Set()); l.get(type).add(fn); },
      removeEventListener(type, fn) { l.get(type)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of [...(l.get(ev.type) || [])]) fn(ev); },
      click() { this.dispatchEvent({ type: 'click', target: this, preventDefault: noop, stopPropagation: noop }); },
    };
    els.set(id, el);
    return el;
  };
  for (const id of [
    'btn-pause-quit', 'btn-pause-restart', 'btn-pause-daily-save', 'btn-pause-daily-finish',
    'btn-pause-confirm-yes', 'btn-reset-confirm-yes', 'set-sfx-range', 'set-music-range',
  ]) {
    makeEl(id, id === 'set-music-range' ? '55' : '85');
  }

  const docListeners = new Map();
  const doc = {
    hidden: false,
    documentElement: { setAttribute: noop, removeAttribute: noop, style: { setProperty: noop }, scrollWidth: 1280, scrollHeight: 800 },
    body: { classList: { add: noop, remove: noop, toggle: noop } },
    getElementById: (id) => els.get(id) || null,
    querySelectorAll: () => [],
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev); },
  };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, __TEST__: true,
    location: { search: '?art=0' },
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    addEventListener: noop,
    removeEventListener: noop,
  };

  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData, specimensData,
    storageBackend, canvas: mockCanvas, createCanvas: () => ({ ...mockCanvas }),
    createAudioContext: () => makeMockAudioContext({ currentTime: 1.0 }),
  });
  let destroyed = false;
  const safeDestroy = () => { if (!destroyed) { destroyed = true; ctrl.destroy(); } };
  t.after(safeDestroy);
  try {
    ctrl.audio.unlock();

    // 1. Pause -> Quit to Title -> Quick Dig
    ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 101 });
    ctrl.hooks.act('pause');
    assert.equal(ctrl.audio.getDebugState().paused, true);
    assert.equal(ctrl.audio.getDebugState().schedulerActive, false);
    assert.equal(ctrl.audio.getDebugState().activeAmbienceNodeCount, 0);

    ctrl.hooks.clearAudioLog();
    els.get('btn-pause-quit').click();
    assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH');
    assert.equal(ctrl.audio.getDebugState().paused, false, 'Pause -> Quit clears audio paused state');
    assert.equal(ctrl.audio.getDebugState().schedulerActive, true, 'Pause -> Quit restarts Title music scheduler');
    assert.ok(ctrl.audio.getDebugState().activeAmbienceNodeCount > 0, 'Pause -> Quit restores Title ambience');
    assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_TITLE_PORCH');
    assert.equal(ctrl.audio.getDebugState().ambienceState, 'title_bench');
    assert.equal(ctrl.hooks.getAudioLog().some((e) => e.cue === 'veil_resume_open'), false, 'Quit does not emit veil_resume_open');

    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 102 });
    const postQuitLog = ctrl.hooks.getAudioLog();
    const postQuitOpen = postQuitLog.find((e) => e.cue === 'sluice_veil_open');
    const postQuitTumble = postQuitLog.find((e) => e.cue === 'tray_tumble');
    assert.ok(postQuitOpen && postQuitOpen.gain > 0 && !postQuitOpen.meta?.skipped, 'Post-Quit Quick Dig plays sluice_veil_open with gain > 0');
    assert.ok(postQuitTumble && postQuitTumble.gain > 0 && !postQuitTumble.meta?.skipped, 'Post-Quit Quick Dig plays tray_tumble with gain > 0');

    // 2. Pause -> Restart
    ctrl.hooks.act('pause');
    assert.equal(ctrl.audio.getDebugState().paused, true);
    ctrl.hooks.clearAudioLog();
    els.get('btn-pause-restart').click();
    assert.equal(ctrl.hooks.getState().screen, 'S07_ACTIVE_PLAY');
    assert.equal(ctrl.audio.getDebugState().paused, false, 'Pause -> Restart clears audio paused state');
    assert.equal(ctrl.audio.getDebugState().schedulerActive, true, 'Pause -> Restart restarts active music scheduler');
    assert.ok(ctrl.audio.getDebugState().activeAmbienceNodeCount > 0, 'Pause -> Restart restores active ambience');
    const restartLog = ctrl.hooks.getAudioLog();
    assert.equal(restartLog.some((e) => e.cue === 'veil_resume_open'), false, 'Restart does not emit veil_resume_open');
    const restartOpen = restartLog.find((e) => e.cue === 'sluice_veil_open');
    const restartTumble = restartLog.find((e) => e.cue === 'tray_tumble');
    assert.ok(restartOpen && restartOpen.gain > 0 && !restartOpen.meta?.skipped, 'Pause -> Restart plays sluice_veil_open with gain > 0');
    assert.ok(restartTumble && restartTumble.gain > 0 && !restartTumble.meta?.skipped, 'Pause -> Restart plays tray_tumble with gain > 0');

    // 3. Pause -> Daily Save & Exit + Pause -> Daily Finish Early
    ctrl.hooks.act('startDaily', { dateStr: '2026-12-03', openSluice: true });
    ctrl.hooks.act('pause');
    ctrl.hooks.clearAudioLog();
    els.get('btn-pause-daily-save').click();
    assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH');
    assert.equal(ctrl.audio.getDebugState().paused, false, 'Pause -> Daily Save & Exit clears audio paused state');
    assert.equal(ctrl.audio.getDebugState().schedulerActive, true, 'Pause -> Daily Save & Exit restores Title scheduler');
    assert.ok(ctrl.audio.getDebugState().activeAmbienceNodeCount > 0);
    assert.equal(ctrl.hooks.getAudioLog().some((e) => e.cue === 'veil_resume_open'), false);

    ctrl.hooks.act('startDaily', { dateStr: '2026-12-03', openSluice: true });
    ctrl.hooks.act('pause');
    ctrl.hooks.clearAudioLog();
    els.get('btn-pause-daily-finish').click();
    els.get('btn-pause-confirm-yes').click();
    assert.equal(ctrl.audio.getDebugState().paused, false, 'Pause -> Daily Finish Early clears audio paused state');
    assert.equal(ctrl.audio.getDebugState().schedulerActive, true, 'Pause -> Daily Finish Early starts Assay scheduler');
    assert.ok(ctrl.audio.getDebugState().activeAmbienceNodeCount > 0, 'Pause -> Daily Finish Early starts assay_porch ambience');
    assert.equal(ctrl.audio.getDebugState().musicState, 'STATE_ASSAY_RESOLUTION');
    assert.equal(ctrl.audio.getDebugState().ambienceState, 'assay_porch');
    const finishLog = ctrl.hooks.getAudioLog();
    assert.equal(finishLog.some((e) => e.cue === 'veil_resume_open'), false);
    const resolveEv = finishLog.find((e) => e.cue === 'round_end_resolve');
    assert.ok(resolveEv && resolveEv.gain > 0 && !resolveEv.meta?.skipped, 'Pause -> Daily Finish Early plays round_end_resolve with gain > 0');

    // 4. Custom volumes + Mute -> Settings Reset Save syncs live audio engine
    // (CD-WF6-32: adjusting a slider to v > 0 while muted auto-unmutes, so set custom volumes before muting)
    ctrl.hooks.act('returnToTitle');
    els.get('set-sfx-range').value = '30';
    els.get('set-sfx-range').dispatchEvent({ type: 'change' });
    els.get('set-music-range').value = '20';
    els.get('set-music-range').dispatchEvent({ type: 'change' });
    ctrl.hooks.act('setMute', true);
    assert.equal(ctrl.audio.getDebugState().muted, true);
    assert.equal(ctrl.audio.getDebugState().sfxVolume, 0.3);
    assert.equal(ctrl.audio.getDebugState().musicVolume, 0.2);
    assert.equal(ctrl.audio.getDebugState().schedulerActive, false);

    els.get('btn-reset-confirm-yes').click();
    const postReset = ctrl.hooks.getState();
    assert.equal(postReset.muted, false);
    assert.equal(postReset.audioState.muted, false, 'Reset Save unmutes live audio engine');
    assert.equal(postReset.audioState.sfxVolume, AUDIO.defaultSfxVolume, 'Reset Save restores live sfxVolume === 0.85');
    assert.equal(postReset.audioState.musicVolume, AUDIO.defaultMusicVolume, 'Reset Save restores live musicVolume === 0.55');
    assert.equal(postReset.audioState.schedulerActive, true, 'Reset Save restarts music scheduler when unlocked');
    assert.ok(postReset.audioState.activeAmbienceNodeCount > 0, 'Reset Save restores ambience nodes');

    // Unrelated setting toggle must NOT emit spurious mute logs
    ctrl.hooks.clearAudioLog();
    ctrl.hooks.act('setContrast', 'high');
    assert.equal(
      ctrl.hooks.getAudioLog().some((e) => e.cue === 'audio_muted' || e.cue === 'audio_unmuted'),
      false,
      'Unrelated applySettings toggle does not emit redundant mute logs',
    );

    // Unmuted musicVolume=0 -> Reset Save restores 0.55 and restarts continuous loop
    els.get('set-music-range').value = '0';
    els.get('set-music-range').dispatchEvent({ type: 'change' });
    assert.equal(ctrl.audio.getDebugState().schedulerActive, false);
    els.get('btn-reset-confirm-yes').click();
    assert.equal(ctrl.audio.getDebugState().musicVolume, AUDIO.defaultMusicVolume);
    assert.equal(ctrl.audio.getDebugState().schedulerActive, true);

    safeDestroy();
  } finally {
    safeDestroy();
  }
});

test('W6-S5-04: tray_tumble anchors Vein chime to (max(landingTimestampsMs)+60)/1000 & cancelTumble(25) silences future clatters with 30ms cedar-settle click', async (t) => {
  // 1. Verify board3d createTumblePlan landingTimestampsMs spans inclusively to the true last cube landing (4x4 & 5x5)
  for (const gridSize of [4, 5]) {
    const plan = createTumblePlan({ gridSize, seed: 20261204, veinIndices: [1, 10], ruleset: 'quartz' });
    const trueMaxLand = Math.max(...plan.cubes.map((c) => c.landMs));
    const sampledMax = Math.max(...plan.landingTimestampsMs);
    assert.equal(sampledMax, trueMaxLand, `${gridSize}x${gridSize} 3D landingTimestampsMs includes true final landing (${trueMaxLand}ms)`);
    assert.ok(trueMaxLand > 350, `${gridSize}x${gridSize} 3D last landing (${trueMaxLand}ms) is well past legacy 240ms`);
  }

  // 2. Verify tray_tumble schedules Vein chime at t + (max(rawTs) + 60) / 1000 (NOT hardcoded t + 0.24)
  const landings3d = [358, 385, 412, 440, 468, 492, 510, 520];
  const ctx1 = makeMockAudioContext({ currentTime: 1.0 });
  const graph1 = createAudioGraph(ctx1, { sfxVolume: 0.85, musicVolume: 0.55, seed: 11 });
  const res1 = playCueOnGraph(ctx1, graph1, 'tray_tumble', 1.0, {
    landingTimestampsMs: landings3d,
    ruleset: 'quartz',
    seed: 11,
  });
  assert.equal(res1.maxLandingMs, 520);
  assert.equal(res1.veinChimeDelayMs, 580);
  const expectedChimeAt = 1.0 + 0.58;
  const chimeOscs = ctx1.created.oscillators.filter((o) => Math.abs(o.startedAt - expectedChimeAt) < 0.002);
  const prematureVeinOscs = ctx1.created.oscillators.filter(
    (o) => o.startedAt >= 1.20 && o.startedAt <= 1.30 && (o.frequency.value >= 2000 || (o.frequency.events || []).some((e) => e.v >= 2000)),
  );
  assert.ok(chimeOscs.length >= 2, `Vein chime oscillators scheduled at ${expectedChimeAt}s (found ${chimeOscs.length})`);
  assert.equal(prematureVeinOscs.length, 0, 'ZERO premature high-frequency Vein chime oscillators around legacy t+0.24s');
  // Verify Phase-1 wooden shaker rattle & cube clacks occur before first landing (1.0..1.35s)
  const phase1NoiseHits = ctx1.created.sources.filter((s) => s.startedAt >= 1.0 && s.startedAt < 1.35);
  assert.ok(phase1NoiseHits.length >= 10, `3-phase wooden tray rattle fires clustered cube-on-cube clacks (got ${phase1NoiseHits.length})`);

  // Verify Pure Classic omits Vein chime while still returning maxLandingMs
  const ctxClassic = makeMockAudioContext({ currentTime: 1.0 });
  const graphClassic = createAudioGraph(ctxClassic, { seed: 11 });
  playCueOnGraph(ctxClassic, graphClassic, 'tray_tumble', 1.0, {
    landingTimestampsMs: landings3d,
    ruleset: 'classic',
    seed: 11,
  });
  assert.equal(
    ctxClassic.created.oscillators.filter((o) => Math.abs(o.startedAt - expectedChimeAt) < 0.002).length,
    0,
    'Pure Classic omits Vein chime',
  );

  // 3. Verify live audio engine tracks tray_tumble voice envelopes & cancelTumble(25) cancels all future clatters + emits 30ms settle click
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 5000 });
  let mockCtx = null;
  const logs = [];
  const engine = createAudioEngine({
    clock: clk,
    window: null,
    document: null,
    onLog: (ev, meta) => logs.push({ ev, ...meta }),
    createAudioContext: () => {
      mockCtx = makeMockAudioContext({ currentTime: 2.0 });
      return mockCtx;
    },
    setInterval: () => 1,
    clearInterval: () => {},
  });
  engine.unlock();
  const gainsBeforeTumble = mockCtx.created.gains.length;
  const playRes = engine.playCue('tray_tumble', { landingTimestampsMs: landings3d, ruleset: 'quartz' });
  assert.equal(playRes.played, true);
  assert.equal(playRes.veinChimeDelayMs, 580);
  const tumbleEnvCount = engine.getDebugState().activeTumbleVoiceCount;
  assert.ok(tumbleEnvCount >= 18, `tracks all tray_tumble voice envelopes (got ${tumbleEnvCount})`);

  const tumbleCreatedGains = mockCtx.created.gains.slice(gainsBeforeTumble);
  mockCtx.currentTime = 2.12; // 120ms into tumble — well before 358ms..580ms landings/chime!
  const oscCountBeforeCancel = mockCtx.created.oscillators.length;
  const cancelRes = engine.cancelTumble(25);
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelRes.fadeMs, 25);
  assert.equal(cancelRes.cancelledEnvs, tumbleEnvCount);
  assert.equal(engine.getDebugState().activeTumbleVoiceCount, 0, 'activeTumbleVoiceCount cleared after cancelTumble');

  // Every tracked tumble gain envelope with scheduled ramps must be cancelled & ramped to 0 at 2.12 + 0.025s
  const cancelledGains = tumbleCreatedGains.filter((g) => g.gain.events.some((e) => e.op === 'cancel' && Math.abs(e.t - 2.12) < 0.001));
  assert.equal(cancelledGains.length, tumbleEnvCount, 'every tracked tumble voice envelope receives cancelScheduledValues at skip time');
  for (const g of cancelledGains) {
    const linZero = g.gain.events.find((e) => e.op === 'lin' && Math.abs(e.t - 2.145) < 0.002 && e.v <= 0.0002);
    const hardZero = g.gain.events.find((e) => e.op === 'set' && Math.abs(e.t - 2.146) < 0.002 && e.v === 0);
    assert.ok(linZero, 'envelope ramps to 0.0001 over 25ms');
    assert.ok(hardZero, 'envelope reaches exact 0 silence right after 25ms fade');
  }

  // Single 30ms cedar-settle click scheduled cleanly
  const settleOscs = mockCtx.created.oscillators.slice(oscCountBeforeCancel);
  assert.equal(settleOscs.length, 1, 'cancelTumble emits single cedar-settle click tone');
  assert.ok(settleOscs[0].stoppedAt - settleOscs[0].startedAt <= 0.06, 'cedar-settle click is brief (~30ms + 20ms tail)');
  assert.ok(logs.some((e) => e.cue === 'tumble_cancel' && e.fadeMs === 25 && e.cancelledEnvs === tumbleEnvCount));
  assert.ok(logs.some((e) => e.cue === 'tumble_settle_click' && e.gain > 0));

  // 4. Full main.js controller wiring: skipActiveTumble() invokes audio.cancelTumble(25)
  const dictB64 = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
  const cubesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
  const specimensData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));
  const dict = await loadDict(dictB64);
  const noop = () => {};
  const grad = { addColorStop: noop };
  const c2d = {
    save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
    rect: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    drawImage: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    measureText: (txt) => ({ width: String(txt || '').length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
  };
  const mockCanvas = { width: 336, height: 336, style: {}, getContext: () => c2d };
  const doc = {
    hidden: false,
    documentElement: { setAttribute: noop, removeAttribute: noop, style: { setProperty: noop }, scrollWidth: 1280, scrollHeight: 800 },
    body: { classList: { add: noop, remove: noop, toggle: noop } },
    getElementById: () => null, querySelectorAll: () => [], addEventListener: noop, removeEventListener: noop,
  };
  const win = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, __TEST__: true,
    location: { search: '?art=0' },
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    addEventListener: noop, removeEventListener: noop,
  };
  const map = new Map();
  const ctrl = createGameController({
    document: doc, window: win, clock: clk, dict, cubesData, specimensData,
    storageBackend: { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), clear: () => map.clear() },
    canvas: mockCanvas, createCanvas: () => ({ ...mockCanvas }),
    createAudioContext: () => makeMockAudioContext({ currentTime: 3.0 }),
  });
  t.after(() => ctrl.destroy());
  ctrl.audio.unlock();
  ctrl.hooks.clearAudioLog();
  ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
  assert.equal(ctrl.hooks.getState().tumbleActive, true, 'round starts tumbling');
  const tumbleLogEv = ctrl.hooks.getAudioLog().find((e) => e.cue === 'tray_tumble');
  assert.ok(tumbleLogEv, 'tray_tumble logged');
  assert.equal(tumbleLogEv.meta.veinChimeDelayMs, tumbleLogEv.meta.maxLandingMs + 60, 'Vein chime anchored to maxLandingMs + 60');
  assert.ok(tumbleLogEv.meta.veinChimeDelayMs > 300, `Vein chime delay (${tumbleLogEv.meta.veinChimeDelayMs}ms) > legacy 240ms`);
  assert.ok(ctrl.audio.getDebugState().activeTumbleVoiceCount >= 16, 'live tumble voices tracked');

  ctrl.hooks.clearAudioLog();
  assert.equal(ctrl.hooks.act('skipTumble'), true, 'skipTumble cancels active tumble');
  assert.equal(ctrl.hooks.getState().tumbleActive, false);
  assert.equal(ctrl.audio.getDebugState().activeTumbleVoiceCount, 0, 'zero active tumble voices remain after skip');
  const skipLog = ctrl.hooks.getAudioLog();
  assert.ok(skipLog.some((e) => e.cue === 'tumble_cancel' && e.meta?.fadeMs === 25 && e.meta?.cancelledEnvs >= 16), 'skipActiveTumble invokes audio.cancelTumble(25)');
  assert.ok(skipLog.some((e) => e.cue === 'tumble_settle_click' && e.gain > 0), 'skipActiveTumble plays 30ms cedar-settle click');
  engine.destroy();
});

test('W6-S6-06: cue tone() & ambience bed gains are trimmed ~2-3 dB and mix:act3-stacked-showdown stress-tests full overlap', async () => {
  // 1. Verify ~2-3 dB trim on cue tone() multiplier (2.15 -> 1.56 = -2.79 dB) & ambience noise beds (1.45-1.95 -> 1.09-1.46)
  const toneTrimDb = 20 * Math.log10(CUE_TONE_GAIN_SCALE / 2.15);
  assert.ok(toneTrimDb <= -2.0 && toneTrimDb >= -3.2, `CUE_TONE_GAIN_SCALE trim ${toneTrimDb.toFixed(2)} dB within [-3.2, -2.0] dB`);
  assert.ok(CUE_TONE_GAIN_SCALE <= 1.70 && CUE_TONE_GAIN_SCALE >= 1.48, `CUE_TONE_GAIN_SCALE=${CUE_TONE_GAIN_SCALE}`);

  for (const [bed, pair] of Object.entries(AMBIENCE_BED_GAINS)) {
    assert.equal(pair.length, 2, `${bed} defines 2 noise bands`);
    for (const g of pair) {
      assert.ok(g >= 1.0 && g <= 1.50, `${bed} ambience gain ${g} trimmed below legacy 1.55-1.95 ceiling`);
    }
  }

  // Verify actual tone() gain node scheduling uses trimmed CUE_TONE_GAIN_SCALE (not legacy 2.15x)
  const ctx = makeMockAudioContext({ currentTime: 1.0 });
  const graph = createAudioGraph(ctx, { sfxVolume: 0.85, musicVolume: 0.55, seed: 5 });
  playCueOnGraph(ctx, graph, 'claim_bridge_3x', 1.0, { seed: 5 });
  const maxVoicePeakGain = Math.max(
    ...ctx.created.gains
      .flatMap((g) => g.gain.events.filter((e) => e.op === 'lin').map((e) => e.v)),
  );
  // Highest base tone level in claim_bridge_3x is 0.26 -> 0.26 * 1.56 = 0.4056 (vs legacy 0.26 * 2.15 = 0.559)
  assert.ok(maxVoicePeakGain <= 0.43, `claim_bridge_3x peak tone envelope ${maxVoicePeakGain.toFixed(4)} <= 0.43 (trimmed vs legacy 0.559)`);
  assert.ok(maxVoicePeakGain >= 0.30, `claim_bridge_3x stays clearly audible (${maxVoicePeakGain.toFixed(4)})`);

  // 2. Verify mix:act3-stacked-showdown schedules dense overlapping claims + Beat 1B + music + ambience
  let scheduledOscs = 0;
  let scheduledBufs = 0;
  class InspectOfflineAudioContext {
    constructor(channels, length, sampleRate) {
      Object.assign(this, makeMockAudioContext({ sampleRate, currentTime: 0 }));
      this._channels = channels;
      this._length = length;
      this._sampleRate = sampleRate;
    }
    async startRendering() {
      scheduledOscs = this.created.oscillators.length;
      scheduledBufs = this.created.sources.length;
      const buf = this.createBuffer(this._channels, this._length, this._sampleRate);
      const L = buf.getChannelData(0);
      const R = buf.getChannelData(1);
      for (let i = 0; i < this._length; i++) {
        L[i] = 0.52 * Math.sin((2 * Math.PI * 587.33 * i) / this._sampleRate);
        R[i] = 0.48 * Math.sin((2 * Math.PI * 880 * i) / this._sampleRate);
      }
      return buf;
    }
  }
  const stacked = await renderAudioOffline('mix:act3-stacked-showdown', 2.0, false, {
    OfflineAudioContext: InspectOfflineAudioContext,
    sampleRate: 8000,
    sfxVolume: 1.0,
    musicVolume: 1.0,
    ambienceVolume: 1.0,
    masterVolume: 1.0,
    seed: 301,
  });
  assert.equal(stacked.ok, true);
  assert.equal(stacked.resolvedName, 'mix:act3-stacked-showdown');
  assert.ok(scheduledOscs >= 60, `mix:act3-stacked-showdown exercises dense voice overlap (${scheduledOscs} oscillators)`);
  assert.ok(scheduledBufs >= 18, `mix:act3-stacked-showdown stacks ambience + Beat 1B + bridge noise (${scheduledBufs} buffer sources)`);
});

test('W6-S5-06: all 5 stringed folk voices add restrained (-18 dB) 3ms bandpass pick transient & 210/480 Hz wood-body formants', () => {
  // 1. Verify FOLK_STRING_VOICING parameters
  assert.equal(FOLK_STRING_VOICING.pickGainDb, -18);
  assert.ok(Math.abs(20 * Math.log10(FOLK_STRING_VOICING.pickGainLinear) - (-18)) < 0.2, 'pickGainLinear matches -18 dB');
  assert.equal(FOLK_STRING_VOICING.pickDurationSec, 0.003, '3ms pick transient duration');
  assert.equal(FOLK_STRING_VOICING.bodyLowHz, 210);
  assert.equal(FOLK_STRING_VOICING.bodyMidHz, 480);
  for (const inst of ['dulcimer', 'guitar', 'staccato_guitar', 'clawhammer', 'crosspick']) {
    assert.ok(FOLK_STRING_VOICING.pickBandpassHz[inst] >= 2200 && FOLK_STRING_VOICING.pickBandpassHz[inst] <= 3200, `${inst} pick bandpass frequency set`);
  }

  // 2. Verify shared acoustic wood-body resonance chain in createAudioGraph()
  const ctx0 = makeMockAudioContext();
  const g0 = createAudioGraph(ctx0, { sfxVolume: 0.85, musicVolume: 0.55, seed: 9 });
  assert.equal(g0.filters.stringBodyLow.type, 'peaking');
  assert.equal(g0.filters.stringBodyLow.frequency.value, 210);
  assert.ok(g0.filters.stringBodyLow.gain.value > 0 && g0.filters.stringBodyLow.gain.value <= 3.5);
  assert.equal(g0.filters.stringBodyMid.type, 'peaking');
  assert.equal(g0.filters.stringBodyMid.frequency.value, 480);
  assert.ok(g0.filters.stringBodyMid.gain.value > 0 && g0.filters.stringBodyMid.gain.value <= 3.0);
  assert.ok(g0.buses.musicString.connections.includes(g0.filters.stringBodyLow), 'musicStringBus feeds 210 Hz wood-body formant');
  assert.ok(g0.filters.stringBodyLow.connections.includes(g0.filters.stringBodyMid), '210 Hz formant feeds 480 Hz wood-body formant');
  assert.ok(g0.filters.stringBodyMid.connections.includes(g0.buses.music), '480 Hz formant feeds musicBus');

  // 3. Exercise all 5 stringed folk voices across music states & verify 3ms -18 dB pick bursts + musicStringBus routing
  const cases = [
    { inst: 'dulcimer', state: 'STATE_TITLE_PORCH', rivalId: null },
    { inst: 'guitar', state: 'STATE_SURFACE_PANNING', rivalId: 'boone' },
    { inst: 'staccato_guitar', state: 'STATE_SURFACE_PANNING', rivalId: 'vance' },
    { inst: 'clawhammer', state: 'STATE_VEIN_DRIVE', rivalId: 'mercer' },
    { inst: 'crosspick', state: 'STATE_LAST_LIGHT', rivalId: null },
  ];
  for (const c of cases) {
    const ctx = makeMockAudioContext();
    const graph = createAudioGraph(ctx, { sfxVolume: 0.85, musicVolume: 0.55, seed: 13 });
    const cfg = getMusicScoreConfig(c.state, { rivalId: c.rivalId });
    assert.equal(cfg.leadInst, c.inst, `${c.state}/${c.rivalId} uses leadInst=${c.inst}`);
    const beforeSrcs = ctx.created.sources.length;
    const beforeFilters = ctx.created.filters.length;
    const res = scheduleMusicRange(ctx, graph, 0, 4, c.state, { rivalId: c.rivalId, seed: 13 });
    const addedSrcs = ctx.created.sources.slice(beforeSrcs);
    const addedFilters = ctx.created.filters.slice(beforeFilters);
    const pickHz = FOLK_STRING_VOICING.pickBandpassHz[c.inst];
    const pickBps = addedFilters.filter((f) => f.type === 'bandpass' && Math.abs(f.frequency.value - pickHz) < 1);
    assert.ok(addedSrcs.length >= 6, `${c.inst} emits pick-noise BufferSources (${addedSrcs.length})`);
    assert.ok(pickBps.length >= 6, `${c.inst} filters pick transients via ${pickHz} Hz bandpass (${pickBps.length})`);
    for (const s of addedSrcs) {
      assert.ok(s.stoppedAt - s.startedAt <= 0.015, `${c.inst} pick burst stays brief (${((s.stoppedAt - s.startedAt) * 1000).toFixed(1)}ms <= 15ms)`);
    }
    // Every pick bandpass feeds a restrained (-18 dB) pick envelope
    for (const bp of pickBps) {
      const pickEnv = bp.connections[0];
      const peakLin = Math.max(...pickEnv.gain.events.filter((e) => e.op === 'lin').map((e) => e.v));
      assert.ok(peakLin > 0 && peakLin <= cfg.leadGain * 0.15, `${c.inst} pick level ${peakLin.toFixed(4)} restrained at ~-18 dB`);
    }
    // Zero G# introduced
    for (const midi of res.pitchList) {
      assert.equal(isTwoSharpMidi(midi), true, `${c.inst} preserves strict 2-sharp harmonic lockstep`);
    }
  }
});

test('W6-S5-02: reject_too_short broadens 420-850 Hz mid-band cedar body (Q 1.8-2.4) and trace_peel lifts release clarity with zero buzzers', () => {
  const cShort = makeMockAudioContext();
  const gShort = createAudioGraph(cShort, { sfxVolume: 0.85, musicVolume: 0.55, seed: 7 });
  const resShort = playCueOnGraph(cShort, gShort, 'reject_too_short', 1.0, { seed: 7 });
  assert.ok(resShort.gain >= 0.30, `reject_too_short gain telemetry lifted (${resShort.gain} >= 0.30)`);
  const midBps = cShort.created.filters.filter(
    (f) => f.type === 'bandpass' && f.frequency.value >= 420 && f.frequency.value <= 850 && f.Q.value >= 1.8 && f.Q.value <= 2.4,
  );
  assert.ok(midBps.length >= 2, `reject_too_short mounts >=2 broad 420-850 Hz Q 1.8-2.4 bandpass cedar taps (got ${midBps.length})`);
  for (const osc of cShort.created.oscillators) {
    assert.ok(osc.type !== 'square' && osc.type !== 'sawtooth', `reject_too_short never uses ${osc.type} buzzer`);
    const onsetHz = osc.frequency.events[0]?.v ?? osc.frequency.value;
    assert.ok(onsetHz >= 220, `reject_too_short body onset stays above 185 Hz phone roll-off (${onsetHz.toFixed(1)} Hz)`);
  }

  const cPeel = makeMockAudioContext();
  const gPeel = createAudioGraph(cPeel, { sfxVolume: 0.85, musicVolume: 0.55, seed: 7 });
  const resPeel = playCueOnGraph(cPeel, gPeel, 'trace_peel', 1.0, { seed: 7, step: 3 });
  assert.ok(resPeel.gain >= 0.28, `trace_peel gain lifted above 0.17 baseline (${resPeel.gain} >= 0.28)`);
  const peelLpf = cPeel.created.filters.find((f) => f.type === 'lowpass' && f.frequency.value >= 1950);
  assert.ok(peelLpf, 'trace_peel opens LPF to >= 2 kHz band for clear phone-speaker release');
});

test('W6-S5-04: setAmbience crossfades genuine bed switches, no-ops redundant same-bed calls, and keeps pause retirement <= 15ms', () => {
  const ctx = makeMockAudioContext({ currentTime: 1.0 });
  const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 1000 });
  const engine = createAudioEngine({
    clock: clk,
    musicVolume: 0,
    ambienceVolume: 0.55,
    sfxVolume: 0.85,
    createAudioContext: () => ctx,
    setInterval: () => 1,
    clearInterval: () => {},
  });

  // 1. Unlock starts title_bench with linear attack ramp from near-zero (0.0001) to 1.0 over 40-80ms
  engine.unlock();
  const titleSources = ctx.created.sources.filter((s) => s.loop);
  const titleOscs = [...ctx.created.oscillators];
  const titleGenGain = ctx.created.gains.find((g) => g.gain.events.some((e) => e.op === 'lin' && e.v === 1.0));
  assert.equal(titleSources.length, 2, 'unlock starts 2 title_bench noise sources');
  assert.ok(titleGenGain, 'initial title_bench ambience creates a ramped generation gain node');
  const titleSet = titleGenGain.gain.events.filter((e) => e.op === 'set' && e.v <= 0.001);
  const titleRamp = titleGenGain.gain.events.find((e) => e.op === 'lin' && e.v === 1.0);
  assert.ok(titleSet.length >= 1 && titleRamp, 'title_bench starts near-zero and ramps linearly to 1.0');
  const titleAttackMs = (titleRamp.t - titleSet[titleSet.length - 1].t) * 1000;
  assert.ok(titleAttackMs >= 40 && titleAttackMs <= 80, `title_bench attack ramp ${titleAttackMs.toFixed(1)}ms within 40-80ms`);

  // 2. Genuine switch: title_bench -> active_sluice
  ctx.currentTime = 2.0;
  const beforeSluiceGains = ctx.created.gains.length;
  const beforeSluiceSources = ctx.created.sources.length;
  const beforeSluiceOscs = ctx.created.oscillators.length;
  engine.setAmbience('active_sluice');

  // Retiring title_bench gain ramps to 0 over >=12ms (15-60ms) instead of immediate disconnect
  assert.equal(titleGenGain.disconnected, false, 'retiring title_bench gain is NOT hard-disconnected during crossfade');
  const titleFadeLin = titleGenGain.gain.events.find((e) => e.op === 'lin' && e.v <= 0.001 && e.t > 2.0);
  const titleFadeZero = titleGenGain.gain.events.find((e) => e.op === 'set' && e.v === 0 && e.t > 2.0);
  assert.ok(titleFadeLin && titleFadeZero, 'retiring title_bench gain schedules linear fade-out to 0');
  const titleFadeMs = (titleFadeLin.t - 2.0) * 1000;
  assert.ok(titleFadeMs >= 12 && titleFadeMs <= 60, `title_bench fade-out ${titleFadeMs.toFixed(1)}ms within 12-60ms`);
  for (const n of [...titleSources, ...titleOscs]) {
    assert.equal(n.disconnected, false, 'retiring title_bench source/LFO is not hard-disconnected at t=0');
    assert.ok(n.stoppedAt !== null && n.stoppedAt >= 2.0 + 0.012, `retiring title_bench node stops after fade (${n.stoppedAt})`);
  }

  // Incoming active_sluice gain ramps from near-zero to 1.0 over 40-80ms
  const sluiceGains = ctx.created.gains.slice(beforeSluiceGains);
  const sluiceSources = ctx.created.sources.slice(beforeSluiceSources).filter((s) => s.loop);
  const sluiceOscs = ctx.created.oscillators.slice(beforeSluiceOscs);
  const sluiceGenGain = sluiceGains.find((g) => g.gain.events.some((e) => e.op === 'lin' && e.v === 1.0));
  assert.equal(sluiceSources.length, 2, 'active_sluice creates 2 looping noise sources');
  assert.ok(sluiceGenGain, 'active_sluice creates ramped generation gain');
  const sluiceSet = sluiceGenGain.gain.events.filter((e) => e.op === 'set' && e.v <= 0.001);
  const sluiceRamp = sluiceGenGain.gain.events.find((e) => e.op === 'lin' && e.v === 1.0);
  const sluiceAttackMs = (sluiceRamp.t - sluiceSet[sluiceSet.length - 1].t) * 1000;
  assert.ok(sluiceAttackMs >= 40 && sluiceAttackMs <= 80, `active_sluice attack ramp ${sluiceAttackMs.toFixed(1)}ms within 40-80ms`);

  // 3. Genuine switch: active_sluice -> assay_porch
  ctx.currentTime = 3.0;
  const beforePorchGains = ctx.created.gains.length;
  const beforePorchSources = ctx.created.sources.length;
  const beforePorchOscs = ctx.created.oscillators.length;
  engine.setAmbience('assay_porch');

  assert.equal(sluiceGenGain.disconnected, false, 'retiring active_sluice gain is NOT hard-disconnected');
  const sluiceFadeLin = sluiceGenGain.gain.events.find((e) => e.op === 'lin' && e.v <= 0.001 && e.t > 3.0);
  assert.ok(sluiceFadeLin && (sluiceFadeLin.t - 3.0) * 1000 >= 12, 'active_sluice fades smoothly over >=12ms');
  for (const n of [...sluiceSources, ...sluiceOscs]) {
    assert.ok(n.stoppedAt !== null && n.stoppedAt >= 3.0 + 0.012, 'active_sluice nodes stop after crossfade');
  }

  const porchGains = ctx.created.gains.slice(beforePorchGains);
  const porchSources = ctx.created.sources.slice(beforePorchSources).filter((s) => s.loop);
  const porchOscs = ctx.created.oscillators.slice(beforePorchOscs);
  const porchGenGain = porchGains.find((g) => g.gain.events.some((e) => e.op === 'lin' && e.v === 1.0));
  assert.equal(porchSources.length, 2, 'assay_porch creates 2 looping noise sources');
  assert.ok(porchGenGain, 'assay_porch creates ramped generation gain');

  // 4. Redundant same-bed call: setAmbience('assay_porch') is a complete no-op
  ctx.currentTime = 3.5;
  const gainsBeforeRedundant = ctx.created.gains.length;
  const sourcesBeforeRedundant = ctx.created.sources.length;
  const oscsBeforeRedundant = ctx.created.oscillators.length;
  const porchEventsBefore = porchGenGain.gain.events.length;
  engine.setAmbience('assay_porch');

  assert.equal(ctx.created.gains.length, gainsBeforeRedundant, 'redundant same-bed setAmbience creates 0 new gains');
  assert.equal(ctx.created.sources.length, sourcesBeforeRedundant, 'redundant same-bed setAmbience creates 0 new sources');
  assert.equal(ctx.created.oscillators.length, oscsBeforeRedundant, 'redundant same-bed setAmbience creates 0 new oscillators');
  assert.equal(porchGenGain.gain.events.length, porchEventsBefore, 'redundant same-bed setAmbience does not disturb running gain');
  for (const n of [...porchSources, ...porchOscs]) {
    assert.equal(n.stoppedAt, null, 'redundant same-bed setAmbience does not stop running nodes');
    assert.equal(n.disconnected, false, 'redundant same-bed setAmbience does not disconnect running nodes');
  }

  // 5. Pause retirement remains strictly <= 15ms (and also accelerates any still-retiring crossfade bed!)
  ctx.currentTime = 4.0;
  engine.setAmbience('title_bench'); // starts a 45ms crossfade out of assay_porch
  ctx.currentTime = 4.01; // Pause 10ms later while assay_porch is still mid-crossfade
  engine.suspendForPause('manual');

  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'Pause clears active ambience node count');
  const pauseRetireMs = engine.getDebugState().lastRetireFadeMs;
  assert.ok(pauseRetireMs > 0 && pauseRetireMs <= 15, `Pause retirement fade ${pauseRetireMs}ms <= 15ms`);
  // Both active (title_bench) AND mid-crossfade retiring (assay_porch) nodes must stop within <= 15ms (+2ms stop margin)
  for (const n of [...porchSources, ...porchOscs]) {
    assert.ok(n.stoppedAt !== null && n.stoppedAt <= 4.01 + 0.017, `mid-crossfade retiring node accelerated to <=15ms on Pause (${n.stoppedAt})`);
  }
  const latestSources = ctx.created.sources.slice(-2);
  for (const n of latestSources) {
    assert.ok(n.stoppedAt !== null && n.stoppedAt <= 4.01 + 0.017, `active bed node stops within <=15ms on Pause (${n.stoppedAt})`);
  }

  engine.destroy();
});

test('W7-B02 (W6-S5-02): trace_step_vein with isQu:true synthesizes +28ms secondary 2-sharp quartz ping matching trace_step', () => {
  const ctxNoQu = makeMockAudioContext();
  const gNoQu = createAudioGraph(ctxNoQu, { sfxVolume: 1.0, musicVolume: 1.0, ambienceVolume: 1.0 });
  playCueOnGraph(ctxNoQu, gNoQu, 'trace_step_vein', 1.0, { step: 2, isQu: false, pan: 0 });

  const ctxQu = makeMockAudioContext();
  const gQu = createAudioGraph(ctxQu, { sfxVolume: 1.0, musicVolume: 1.0, ambienceVolume: 1.0 });
  playCueOnGraph(ctxQu, gQu, 'trace_step_vein', 1.0, { step: 2, isQu: true, pan: 0 });

  const lateNoQu = ctxNoQu.created.oscillators.filter((o) => Math.abs((o.startedAt ?? -1) - 1.028) < 0.002);
  const lateQu = ctxQu.created.oscillators.filter((o) => Math.abs((o.startedAt ?? -1) - 1.028) < 0.002);

  assert.equal(lateNoQu.length, 0, 'trace_step_vein without isQu schedules zero oscillators at t + 28ms');
  assert.ok(lateQu.length >= 2, `trace_step_vein with isQu:true schedules +28ms secondary modal ping (${lateQu.length} oscillators)`);
  assert.ok(
    ctxQu.created.oscillators.length > ctxNoQu.created.oscillators.length,
    `isQu:true adds secondary ping voices (${ctxQu.created.oscillators.length} > ${ctxNoQu.created.oscillators.length})`,
  );

  // Verify the secondary ping fundamental frequency stays in strict 2-sharp D-Major lockstep (next pentatonic step)
  const expectedBaseHz = midiToHz(TRACE_PENTATONIC_MIDI[2]); // idx=1 -> idx+1=2
  const fundamental = lateQu[0];
  const ratio = fundamental.frequency.value / expectedBaseHz;
  assert.ok(ratio > 0.99 && ratio < 1.01, `secondary Qu ping frequency (${fundamental.frequency.value.toFixed(2)} Hz) matches step+1 pentatonic pitch (${expectedBaseHz.toFixed(2)} Hz)`);
});

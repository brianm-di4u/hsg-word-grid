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
import {
  AUDIO_MANIFEST,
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

test('W4-S4-01: src/js/audio.js satisfies 0 KB binary audio, inline.mjs hygiene, and OD-W2-01 budgets', () => {
  assert.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 1000 * 1024);
  assert.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 450 * 1024);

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
  assert.deepEqual(NAMED_MIXES, ['mix:act3-bridge-specimen', 'mix:act3-rival-strikethrough']);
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
  g.setVolumes({ musicVolume: 0, immediate: true });
  assert.equal(g.buses.musicOut.gain.value, 0);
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

  // Mute & musicVolume === 0 hibernation (CD-WF4-10)
  engine.setMuted(true);
  assert.equal(intervals.size, 0, 'Mute halts scheduler completely');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, 'Mute disconnects ambience');
  engine.setMuted(false);
  assert.equal(intervals.size, 1);

  engine.setVolumes({ musicVolume: 0 });
  assert.equal(intervals.size, 0, 'musicVolume === 0 halts music scheduler (0% idle CPU)');
  assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0);
  engine.setVolumes({ musicVolume: 0.55 });
  assert.equal(intervals.size, 1);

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

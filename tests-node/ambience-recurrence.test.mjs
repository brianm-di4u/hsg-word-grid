// W4-S5-03 / W6-S5-17 Node Regression: Outdoor ambience bed recurrence guard.
// Verifies dissimilar gentle LFO playbackRate modulation derived from existing ambience LFOs,
// shared 2s noiseBuffer preservation for impacts, <=750 Hz dry active_sluice, clean teardown,
// and deterministic PCM autocorrelation < 0.50 across 1.8-2.2s, 3.8-4.2s, and 5.8-6.2s.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUDIO_MANIFEST,
  AMBIENCE_BED_GAINS,
  AMBIENCE_RATE_MOD,
  createAudioEngine,
  createAudioGraph,
  playCueOnGraph,
} from '../src/js/audio.js';
import { createVirtualClock } from '../src/js/clock.js';
import { createRng, deriveSeed } from '../src/js/rng.js';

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
  const includePlaybackRate = opts.includePlaybackRate !== false;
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
  let state = 'running';
  return {
    sampleRate: sr,
    currentTime: opts.currentTime ?? 1.0,
    destination: { kind: 'destination' },
    get state() { return state; },
    created,
    resume() { state = 'running'; return Promise.resolve(); },
    suspend() { state = 'suspended'; return Promise.resolve(); },
    close() { state = 'closed'; return Promise.resolve(); },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (i) => chs[i] };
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
        ...(includePlaybackRate ? { playbackRate: makeParam(1) } : {}),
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
      const node = { kind: 'panner', pan: makeParam(0), connections: [], disconnected: false, connect(d) { this.connections.push(d); return d; }, disconnect() { this.disconnected = true; } };
      created.panners.push(node);
      return node;
    },
    createConvolver() {
      const node = { kind: 'convolver', buffer: null, connections: [], disconnected: false, connect(d) { this.connections.push(d); return d; }, disconnect() { this.disconnected = true; } };
      created.convolvers.push(node);
      return node;
    },
    createWaveShaper() {
      const node = { kind: 'shaper', curve: null, oversample: 'none', connections: [], disconnected: false, connect(d) { this.connections.push(d); return d; }, disconnect() { this.disconnected = true; } };
      created.shapers.push(node);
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
        disconnected: false,
        connect(d) { this.connections.push(d); return d; },
        disconnect() { this.disconnected = true; },
      };
      created.compressors.push(node);
      return node;
    },
  };
}

function normCorrAtLag(arr, lag) {
  const n = arr.length - lag;
  let dot = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const a = arr[i];
    const b = arr[i + lag];
    dot += a * b;
    s1 += a * a;
    s2 += b * b;
  }
  const denom = Math.sqrt(s1 * s2);
  return denom > 1e-18 ? dot / denom : 0;
}

test('W4-S5-03: AMBIENCE_RATE_MOD defines dissimilar gentle opposite-polarity rate modulation for all 4 beds', () => {
  for (const bed of AUDIO_MANIFEST.ambience) {
    const pair = AMBIENCE_RATE_MOD[bed];
    assert.ok(Array.isArray(pair) && pair.length === 2, `${bed} must specify 2 layer rate configs`);
    const [a, b] = pair;
    assert.ok(a.baseRate >= 0.95 && a.baseRate <= 1.05, `${bed} layer A baseRate gentle: ${a.baseRate}`);
    assert.ok(b.baseRate >= 0.95 && b.baseRate <= 1.05, `${bed} layer B baseRate gentle: ${b.baseRate}`);
    assert.notEqual(a.baseRate, b.baseRate, `${bed} layers must use dissimilar base rates`);
    assert.ok(Math.abs(a.rateDepth) >= 0.015 && Math.abs(a.rateDepth) <= 0.045, `${bed} layer A depth gentle: ${a.rateDepth}`);
    assert.ok(Math.abs(b.rateDepth) >= 0.015 && Math.abs(b.rateDepth) <= 0.045, `${bed} layer B depth gentle: ${b.rateDepth}`);
    assert.ok(a.rateDepth * b.rateDepth < 0, `${bed} layers must modulate with opposite polarity`);
    assert.ok(AMBIENCE_BED_GAINS[bed]?.length === 2, `${bed} preserves 2 quiet gain layers`);
  }
});

test('W4-S5-03: createAmbienceNodes derives rate modulation from existing 2 LFOs only, preserves impacts & teardown', () => {
  const beds = [
    ['title_bench', [0.17, 0.21]],
    ['active_sluice', [0.14, 0.09]],
    ['relaxed_creek_bed', [0.16, 0.24]],
    ['assay_porch', [0.15, 0.11]],
  ];

  for (const [bed, expectedRates] of beds) {
    const ctx = makeMockAudioContext();
    const clock = createVirtualClock({ startMs: 0 });
    const engine = createAudioEngine({
      clock,
      musicVolume: 0, // Isolate ambience beds cleanly (soundtrack-off)
      ambienceVolume: 0, // Initialize audio graph before snapshotting per-bed nodes (W6-S5-04 no-ops redundant same-bed setAmbience)
      sfxVolume: 0.8,
      createAudioContext: () => ctx,
      setInterval: () => 1,
      clearInterval: () => {},
    });
    engine.unlock();
    const beforeSources = ctx.created.sources.length;
    const beforeOscs = ctx.created.oscillators.length;
    const beforeGains = ctx.created.gains.length;
    const beforeFilters = ctx.created.filters.length;

    engine.setAmbience(bed);
    engine.setVolumes({ ambienceVolume: 0.55 });

    const ambSources = ctx.created.sources.slice(beforeSources).filter((s) => s.loop);
    const ambOscs = ctx.created.oscillators.slice(beforeOscs);
    const ambGains = ctx.created.gains.slice(beforeGains);
    const ambFilters = ctx.created.filters.slice(beforeFilters);

    assert.equal(ambSources.length, 2, `${bed}: retains exactly 2 looping noise sources`);
    assert.equal(ambOscs.length, 2, `${bed}: reuses the 2 existing LFO oscillators (0 extra oscillators)`);
    assert.equal(ambSources[0].buffer, ambSources[1].buffer, `${bed}: both layers share the 2s noiseBuffer`);
    assert.equal(ambSources[0].buffer.length, Math.round(44100 * 2.0), `${bed}: shared noiseBuffer stays 2.0s`);
    assert.notEqual(ambSources[0].offset, ambSources[1].offset, `${bed}: seeded start offsets differ`);

    const [specA, specB] = AMBIENCE_RATE_MOD[bed];
    assert.equal(ambSources[0].playbackRate.value, specA.baseRate, `${bed}: layer A baseRate applied`);
    assert.equal(ambSources[1].playbackRate.value, specB.baseRate, `${bed}: layer B baseRate applied`);
    assert.equal(ambOscs[0].frequency.value, expectedRates[0], `${bed}: layer A LFO rate preserved`);
    assert.equal(ambOscs[1].frequency.value, expectedRates[1], `${bed}: layer B LFO rate preserved`);

    // Each existing LFO connects to BOTH level gain and a rate-mod gain feeding src.playbackRate
    for (let i = 0; i < 2; i++) {
      const rateGain = ambOscs[i].connections.find((n) => n?.connections?.includes(ambSources[i].playbackRate));
      assert.ok(rateGain, `${bed}: LFO ${i} must feed src[${i}].playbackRate via a GainNode`);
      const expectedDepth = i === 0 ? specA.rateDepth : specB.rateDepth;
      assert.equal(rateGain.gain.value, expectedDepth, `${bed}: LFO ${i} rate depth matches AMBIENCE_RATE_MOD`);
    }

    // Active-sluice stays strictly dry (<= 380 Hz bandpass, no 520-540 Hz creek layer)
    if (bed === 'active_sluice') {
      const bpFreqs = ambFilters.filter((f) => f.type === 'bandpass').map((f) => f.frequency.value);
      assert.deepEqual(bpFreqs, [380, 260], `active_sluice bandpass stays dry <= 380 Hz: ${bpFreqs}`);
    }

    // Pause teardown cleanly stops & disconnects every ambience node including rate-mod gains
    engine.suspendForPause('manual');
    assert.equal(engine.getDebugState().activeAmbienceNodeCount, 0, `${bed}: Pause clears active ambience nodes`);
    for (const s of ambSources) assert.notEqual(s.stoppedAt, null, `${bed}: BufferSource stopped on Pause`);
    for (const o of ambOscs) assert.notEqual(o.stoppedAt, null, `${bed}: LFO stopped on Pause`);
    assert.ok(ambGains.length >= 4, `${bed}: ambience gains created and tracked`);

    engine.destroy();
  }

  // Last Light excludes active_sluice while Study keeps relaxed_creek_bed running
  const ctx2 = makeMockAudioContext();
  const engine2 = createAudioEngine({
    clock: createVirtualClock({ startMs: 0 }),
    musicVolume: 0,
    ambienceVolume: 0.55,
    createAudioContext: () => ctx2,
    setInterval: () => 1,
    clearInterval: () => {},
  });
  engine2.unlock();
  engine2.setAmbience('active_sluice');
  engine2.setMusicState('STATE_SURFACE_PANNING');
  assert.ok(engine2.getDebugState().activeAmbienceNodeCount > 0, 'active_sluice active in Surface Panning');
  engine2.setMusicState('STATE_LAST_LIGHT');
  assert.equal(engine2.getDebugState().activeAmbienceNodeCount, 0, 'active_sluice cut cleanly in Last Light');
  engine2.setAmbience('relaxed_creek_bed');
  engine2.setMusicState('STATE_RELAXED_CREEK');
  assert.ok(engine2.getDebugState().activeAmbienceNodeCount > 0, 'relaxed_creek_bed stays active in soundtrack-off Study');
  engine2.destroy();

  // Impact cues using shared noiseBuffer MUST keep default playbackRate === 1.0 with zero LFO rate modulation
  const ctx3 = makeMockAudioContext();
  const graph3 = createAudioGraph(ctx3, { seed: 42 });
  const beforeImpact = ctx3.created.sources.length;
  playCueOnGraph(ctx3, graph3, 'tray_tumble', 0.1, { seed: 42 });
  playCueOnGraph(ctx3, graph3, 'reject_not_in_dict', 0.5, { seed: 42 });
  const impactSources = ctx3.created.sources.slice(beforeImpact);
  assert.ok(impactSources.length > 0, 'impact cues use shared noiseBuffer');
  for (const s of impactSources) {
    assert.equal(s.buffer, graph3.noiseBuffer, 'impact cues reuse the shared 2s noiseBuffer');
    assert.equal(s.playbackRate.value, 1, 'impact noise sources preserve playbackRate === 1.0');
    assert.equal(s.playbackRate.events.length, 0, 'impact noise sources receive zero playbackRate modulation');
  }

  // Graceful fallback when mock BufferSource omits playbackRate
  const legacyCtx = makeMockAudioContext({ includePlaybackRate: false });
  const legacyEngine = createAudioEngine({
    clock: createVirtualClock({ startMs: 0 }),
    musicVolume: 0,
    ambienceVolume: 0.55,
    createAudioContext: () => legacyCtx,
    setInterval: () => 1,
    clearInterval: () => {},
  });
  assert.doesNotThrow(() => {
    legacyEngine.unlock();
    legacyEngine.setAmbience('relaxed_creek_bed');
    legacyEngine.destroy();
  }, 'gracefully handles mock BufferSource without playbackRate');
});

test('W4-S5-03: PCM autocorrelation model confirms AMBIENCE_RATE_MOD eliminates 2s/4s/6s repeating peaks (< 0.25 vs > 0.90)', () => {
  // Deterministic 2-layer resampled synthesis of the exact 2.0s cedar-noise buffer with AMBIENCE_RATE_MOD
  const sr = 8000; // 8 kHz easily resolves the 180-750 Hz ambience passband (Nyquist 4 kHz)
  const bufLen = sr * 2;
  const rngNoise = createRng(deriveSeed(1, 'cedar-noise'));
  const noise = new Float32Array(bufLen);
  for (let i = 0; i < bufLen; i++) noise[i] = rngNoise.next() * 2 - 1;

  const bedSpecs = [
    ['active_sluice', [0.14, 0.09], [0.28, 0.22], AMBIENCE_BED_GAINS.active_sluice, AMBIENCE_RATE_MOD.active_sluice],
    ['relaxed_creek_bed', [0.16, 0.24], [0.30, 0.34], AMBIENCE_BED_GAINS.relaxed_creek_bed, AMBIENCE_RATE_MOD.relaxed_creek_bed],
    ['assay_porch', [0.15, 0.11], [0.28, 0.22], AMBIENCE_BED_GAINS.assay_porch, AMBIENCE_RATE_MOD.assay_porch],
    ['title_bench', [0.17, 0.21], [0.30, 0.28], AMBIENCE_BED_GAINS.title_bench, AMBIENCE_RATE_MOD.title_bench],
  ];

  const totalSamples = sr * 30;
  const skip = sr; // Measure from second 1 onward

  for (const [bed, lfoRates, lfoDepths, gains, rateMod] of bedSpecs) {
    const rng = createRng(deriveSeed(1, bed));
    const offA = rng.float(0, 1.8) * sr;
    const offB = rng.float(0, 1.8) * sr;
    const out = new Float64Array(totalSamples - skip);
    let phA = offA;
    let phB = offB;
    let lp = 0;
    const alpha = Math.exp((-2 * Math.PI * 600) / sr);
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sr;
      const sinA = Math.sin(2 * Math.PI * lfoRates[0] * t);
      const sinB = Math.sin(2 * Math.PI * lfoRates[1] * t);
      const idxA = Math.floor(phA) % bufLen;
      const fracA = phA - Math.floor(phA);
      const sA = noise[idxA] * (1 - fracA) + noise[(idxA + 1) % bufLen] * fracA;
      const idxB = Math.floor(phB) % bufLen;
      const fracB = phB - Math.floor(phB);
      const sB = noise[idxB] * (1 - fracB) + noise[(idxB + 1) % bufLen] * fracB;
      const gA = gains[0] * (1 + lfoDepths[0] * sinA);
      const gB = gains[1] * (1 + lfoDepths[1] * sinB);
      lp = lp * alpha + (sA * gA + sB * gB) * (1 - alpha);
      if (i >= skip) out[i - skip] = lp;
      phA = (phA + rateMod[0].baseRate + rateMod[0].rateDepth * sinA) % bufLen;
      phB = (phB + rateMod[1].baseRate + rateMod[1].rateDepth * sinB) % bufLen;
    }

    for (const [lo, hi] of [[1.8, 2.2], [3.8, 4.2], [5.8, 6.2]]) {
      let maxAbs = 0;
      for (let ms = Math.round(lo * 1000); ms <= Math.round(hi * 1000); ms += 10) {
        const c = Math.abs(normCorrAtLag(out, Math.round((ms / 1000) * sr)));
        if (c > maxAbs) maxAbs = c;
      }
      assert.ok(maxAbs < 0.25, `${bed} [${lo}..${hi}s] max |corr|=${maxAbs.toFixed(4)} must stay < 0.25 (< 0.50 target)`);
    }
  }
});

// 0 KB Procedural "Porch-and-Sluice Folk-Glass" WebAudio Engine for Quartz Scramble.
// Authoritative spec: WF-4 §4, WF-6 ERR-01/ERR-07/§3C, CD-WF4-08..12, CD-WF6-06, OQ-WF6-07.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let, zero Math.random).

import { AUDIO, KINEMATICS, RIVALS, computeTumbleContactPan, selectEndpointPreservingSpan } from './config.js';
import { createRng, deriveSeed } from './rng.js';
import { gameClock } from './clock.js';

// ── Strict 2-Sharp Diatonic Collection (D-Major / B-Aeolian / A-Mixolydian, ZERO G#) ──
export const TWO_SHARP_PITCH_CLASSES = Object.freeze([1, 2, 4, 6, 7, 9, 11]);
const TWO_SHARP_SET = new Set(TWO_SHARP_PITCH_CLASSES);

export function isTwoSharpMidi(midi) {
  const pc = ((Math.round(Number(midi)) % 12) + 12) % 12;
  return TWO_SHARP_SET.has(pc);
}

export function quantizeToTwoSharp(midi) {
  const m = Math.round(Number(midi) || 62);
  if (isTwoSharpMidi(m)) return m;
  if (isTwoSharpMidi(m - 1)) return m - 1;
  return m + 1;
}

export function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// D5 (587.33 Hz) -> D7 (2349.32 Hz) D-Major Pentatonic (CD-WF4-09)
export const TRACE_PENTATONIC_MIDI = Object.freeze([74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98, 98]);
export const NK07_ARPEGGIO_MIDI = Object.freeze([74, 78, 81, 85, 86]); // D5-F#5-A5-C#6-D6

const SCALES = Object.freeze({
  D_MAJOR: Object.freeze({ tonic: 62, intervals: [0, 2, 4, 5, 7, 9, 11] }),
  D_MAJOR_A_PEDAL: Object.freeze({ tonic: 62, intervals: [0, 2, 4, 5, 7, 9, 11] }),
  B_AEOLIAN: Object.freeze({ tonic: 59, intervals: [0, 2, 3, 5, 7, 8, 10] }),
  A_MIXOLYDIAN: Object.freeze({ tonic: 57, intervals: [0, 2, 4, 5, 7, 9, 10] }),
});

// ── Canonical Audio Manifest (6 Music, 4 Ambience, 24 Cues) ──────────────────
export const AUDIO_MANIFEST = Object.freeze({
  music: Object.freeze([
    'STATE_TITLE_PORCH',
    'STATE_SURFACE_PANNING',
    'STATE_VEIN_DRIVE',
    'STATE_LAST_LIGHT',
    'STATE_ASSAY_RESOLUTION',
    'STATE_RELAXED_CREEK',
  ]),
  ambience: Object.freeze([
    'title_bench',
    'active_sluice',
    'relaxed_creek_bed',
    'assay_porch',
  ]),
  cues: Object.freeze([
    'trace_step',
    'trace_step_vein',
    'trace_bridge_lock',
    'trace_peel',
    'trace_clear',
    'claim_short_3_4',
    'claim_medium_5_6',
    'claim_long_7_plus',
    'claim_vein_2x',
    'claim_bridge_3x',
    'claim_specimen_bonus',
    'reject_too_short',
    'reject_already_claimed',
    'reject_not_in_dict',
    'sluice_veil_open',
    'sluice_veil_pause_shut',
    'tray_tumble',
    'tray_rotate',
    'assay_rank_up',
    'last_light_entry',
    'last_light_escapement',
    'round_end_resolve',
    'rival_claim_pip',
    'nk07_crystal_chime',
  ]),
});

export const NAMED_MIXES = Object.freeze([
  'mix:act3-bridge-specimen',
  'mix:act3-rival-strikethrough',
  'mix:act3-stacked-showdown',
]);

// W6-S6-06: Pre-limiter headroom trim (~-2.8 dB on cue tone() scale from 2.15 -> 1.56,
// ~-2.5 dB on ambience noise beds from 1.45-1.95 -> 1.09-1.46) so default-volume live peaks
// stay cleanly linear (<= 0.72, below the 0.78 WaveShaper knee).
export const CUE_TONE_GAIN_SCALE = 1.56;
export const AMBIENCE_BED_GAINS = Object.freeze({
  active_sluice: Object.freeze([1.32, 1.09]),
  relaxed_creek_bed: Object.freeze([1.46, 1.24]),
  assay_porch: Object.freeze([1.39, 1.09]),
  title_bench: Object.freeze([1.46, 1.16]),
});

// W4-S5-03 / W6-S5-17: Dissimilar gentle playbackRate base offsets and LFO modulation depths
// derived from each bed's existing low-frequency oscillators (applied ONLY to the two ambience
// BufferSourceNodes so the shared 2s noiseBuffer never repeats an aligned 2s/4s/6s grain).
export const AMBIENCE_RATE_MOD = Object.freeze({
  active_sluice: Object.freeze([
    Object.freeze({ baseRate: 0.973, rateDepth: 0.032 }),
    Object.freeze({ baseRate: 1.029, rateDepth: -0.026 }),
  ]),
  relaxed_creek_bed: Object.freeze([
    Object.freeze({ baseRate: 1.024, rateDepth: 0.030 }),
    Object.freeze({ baseRate: 0.978, rateDepth: -0.034 }),
  ]),
  assay_porch: Object.freeze([
    Object.freeze({ baseRate: 0.979, rateDepth: 0.031 }),
    Object.freeze({ baseRate: 1.027, rateDepth: -0.025 }),
  ]),
  title_bench: Object.freeze([
    Object.freeze({ baseRate: 0.976, rateDepth: 0.030 }),
    Object.freeze({ baseRate: 1.028, rateDepth: -0.033 }),
  ]),
});

// W6-S5-06: Acoustic folk-string pick transient (-18 dB, 3 ms bandpass) & cedar/spruce wood-body formants
export const FOLK_STRING_VOICING = Object.freeze({
  pickGainDb: -18,
  pickGainLinear: 0.126, // ~-18 dB relative to string body
  pickDurationSec: 0.003,
  pickBandpassHz: Object.freeze({
    dulcimer: 3000,
    guitar: 2600,
    staccato_guitar: 2750,
    clawhammer: 2350,
    crosspick: 2500,
  }),
  pickQ: 1.6,
  bodyLowHz: 210,
  bodyLowQ: 1.5,
  bodyLowGainDb: 2.4,
  bodyMidHz: 480,
  bodyMidQ: 1.8,
  bodyMidGainDb: 1.8,
  bodyCompGain: 0.90,
});

const MUSIC_SET = new Set(AUDIO_MANIFEST.music);
const AMBIENCE_SET = new Set(AUDIO_MANIFEST.ambience);

const ALIAS_MAP = Object.freeze({
  title_porch: 'STATE_TITLE_PORCH',
  surface_panning: 'STATE_SURFACE_PANNING',
  STATE_SOLO_FLOW: 'STATE_SURFACE_PANNING',
  vein_drive: 'STATE_VEIN_DRIVE',
  last_light: 'STATE_LAST_LIGHT',
  assay_resolution: 'STATE_ASSAY_RESOLUTION',
  relaxed_creek: 'STATE_RELAXED_CREEK',
  STATE_RELAXED_STUDY: 'STATE_RELAXED_CREEK',
  STATE_RIVAL_BOONE_HOLLOWAY: 'STATE_SURFACE_PANNING',
  STATE_RIVAL_VANCE_MERCER: 'STATE_VEIN_DRIVE',
  porch_creek_soft: 'title_bench',
  sluice_water_bed: 'active_sluice',
  thermal_steam_hush: 'relaxed_creek_bed',
  ouachita_dusk_wind: 'assay_porch',
  sluice_latch_open: 'sluice_veil_open',
  cube_tumble_clatter: 'tray_tumble',
  veil_pause_shut: 'sluice_veil_pause_shut',
  tray_rotate_detent: 'tray_rotate',
  trace_step_1: 'trace_step',
  trace_step_2: 'trace_step',
  claim_tier1: 'claim_short_3_4',
  claim_tier2_vein: 'claim_vein_2x',
  claim_tier3_bridge: 'claim_bridge_3x',
  claim_specimen_chime: 'claim_specimen_bonus',
  reject_not_in_list: 'reject_not_in_dict',
  rival_pip_soft: 'rival_claim_pip',
  expiry_gong: 'round_end_resolve',
});

export function resolveAudioTarget(rawName) {
  const key = String(rawName || '').trim();
  const mapped = ALIAS_MAP[key] || key;
  if (mapped.startsWith('mix:')) return { kind: 'mix', id: mapped, raw: key };
  if (MUSIC_SET.has(mapped)) return { kind: 'music', id: mapped, raw: key };
  if (AMBIENCE_SET.has(mapped)) return { kind: 'ambience', id: mapped, raw: key };
  return { kind: 'cue', id: mapped, raw: key };
}

// ── Shared Pure Soft-Limiter Curve (±0.86 ceiling, 1:1 linear <= 0.78, ERR-07) ──
export function buildSoftLimiterCurve(length = 1025) {
  const n = Math.max(3, length | 1);
  const curve = new Float32Array(n);
  const knee = AUDIO.waveShaperLinearKnee; // 0.78
  const ceil = AUDIO.waveShaperCeiling; // 0.86
  const span = Math.max(0.01, ceil - knee); // 0.08
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const ax = Math.abs(x);
    if (ax <= knee) {
      curve[i] = x;
    } else {
      const s = x < 0 ? -1 : 1;
      curve[i] = s * (knee + span * Math.tanh((ax - knee) / span));
    }
  }
  return curve;
}

// ── Shared Pure 0.30s Open-Air Cedar-Porch Convolver IR (CD-WF4-11) ──────────
export function createPorchImpulseResponse(ctx, seed = 42) {
  const sr = Math.max(8000, Number(ctx.sampleRate) || AUDIO.sampleRate);
  const durSec = Math.min(AUDIO.reverbLengthSec, AUDIO.reverbMaxCapSec); // 0.30s <= 0.35s
  const len = Math.max(64, Math.round(sr * durSec));
  const buf = ctx.createBuffer(2, len, sr);
  const rng = createRng(deriveSeed(seed, 'ouachita-porch-ir'));

  const early = [
    [0.006, 0.631, 0.562], // 6ms (-4 dB)
    [0.011, 0.40, 0.447],  // 11ms (-7 dB)
    [0.019, 0.316, 0.282], // 19ms (-10 dB)
  ];

  // One-pole band-limiting coefficients for outdoor HPF 240 Hz & LPF 2.6 kHz
  const hpAlpha = Math.exp((-2 * Math.PI * 240) / sr);
  const lpAlpha = Math.exp((-2 * Math.PI * 2600) / sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    let hpPrevIn = 0;
    let hpPrevOut = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sample = 0;
      if (t >= 0.012) {
        const white = rng.next() * 2 - 1;
        lp = lp * lpAlpha + white * (1 - lpAlpha);
        const hp = hpAlpha * (hpPrevOut + lp - hpPrevIn);
        hpPrevIn = lp;
        hpPrevOut = hp;
        sample = hp * Math.exp(-t / 0.038) * 0.16; // RT60 ~0.26s
      }
      data[i] = sample;
    }
    for (const [ms, gL, gR] of early) {
      const idx = Math.min(len - 1, Math.round((ms + (ch ? 0.0004 : 0)) * sr));
      data[idx] += (ch === 0 ? gL : gR) * 0.35;
    }
  }
  return buf;
}

function createSharedNoiseBuffer(ctx, seed = 101) {
  const sr = Math.max(8000, Number(ctx.sampleRate) || AUDIO.sampleRate);
  const len = Math.max(1024, Math.round(sr * 2.0));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  const rng = createRng(deriveSeed(seed, 'cedar-noise'));
  for (let i = 0; i < len; i++) data[i] = rng.next() * 2 - 1;
  return buf;
}

function clamp01(v, fallback = 0.5) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function makeGain(ctx, val, dest) {
  const g = ctx.createGain();
  g.gain.value = val;
  if (dest) g.connect(dest);
  return g;
}

function makeFilter(ctx, type, freq, q, gainDb, dest) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  if (q !== undefined) f.Q.value = q;
  if (gainDb !== undefined && f.gain) f.gain.value = gainDb;
  if (dest) f.connect(dest);
  return f;
}

// ── Shared Pure 4-Bus + Convolver + ±0.86 2x Master Graph Factory ────────────
export function createAudioGraph(ctx, opts = {}) {
  const seed = opts.seed ?? 1;
  let sfxVol = clamp01(opts.sfxVolume, AUDIO.defaultSfxVolume);
  let musicVol = clamp01(opts.musicVolume, AUDIO.defaultMusicVolume);
  let ambVol = opts.ambienceVolume !== undefined
    ? clamp01(opts.ambienceVolume, AUDIO.defaultAmbienceVolume)
    : clamp01(AUDIO.defaultAmbienceVolume, 0.55);
  let masterVol = clamp01(opts.masterVolume, 1.0);
  let muted = Boolean(opts.muted);

  // Master safety chain:
  // busSummer (0.72) -> 45Hz HPF -> -1.5dB@3.6kHz presence tamer ->
  // DynamicsCompressor (-3dBFS, 20:1, 1ms/80ms) -> WaveShaper (2x, ±0.86) -> masterMuteGate -> destination
  const masterMuteGate = makeGain(ctx, muted ? 0 : 1, ctx.destination);

  let shaperOut = masterMuteGate;
  let waveShaper = null;
  if (typeof ctx.createWaveShaper === 'function') {
    waveShaper = ctx.createWaveShaper();
    waveShaper.curve = buildSoftLimiterCurve(1025);
    waveShaper.oversample = AUDIO.waveShaperOversample; // '2x' (CD-WF6-06)
    waveShaper.connect(masterMuteGate);
    shaperOut = waveShaper;
  }

  let compOut = shaperOut;
  let compressor = null;
  if (typeof ctx.createDynamicsCompressor === 'function') {
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -3.0;
    compressor.knee.value = 2.0;
    compressor.ratio.value = 20.0;
    compressor.attack.value = 0.001;
    compressor.release.value = 0.08;
    compressor.connect(shaperOut);
    compOut = compressor;
  }

  const masterPresence = makeFilter(ctx, 'peaking', 3600, 1.0, -1.5, compOut);
  const masterHpf = makeFilter(ctx, 'highpass', 45, 0.707, 0, masterPresence);
  const busSummer = makeGain(ctx, AUDIO.buses.masterSummer * masterVol, masterHpf);

  // Shared 0.30s open-air cedar-porch Convolver (replaceable per play generation so cover/pause cuts wet tail <= 15ms)
  const porchIrBuffer = typeof ctx.createConvolver === 'function' ? createPorchImpulseResponse(ctx, seed) : null;
  let activeReverbIn = null;
  let activeConvolver = null;
  let activeReverbWet = null;
  let playReverbRetired = false;
  let reverbRetiredCount = 0;
  let lastRetireFadeMs = 0;

  function buildPlayReverbChain() {
    const revIn = makeGain(ctx, 1.0, null);
    let conv = null;
    const revWet = makeGain(ctx, 0.65, busSummer);
    if (porchIrBuffer && typeof ctx.createConvolver === 'function') {
      conv = ctx.createConvolver();
      conv.normalize = false;
      conv.buffer = porchIrBuffer;
      revIn.connect(conv);
      conv.connect(revWet);
    } else {
      revIn.connect(revWet);
    }
    activeReverbIn = revIn;
    activeConvolver = conv;
    activeReverbWet = revWet;
    playReverbRetired = false;
  }
  buildPlayReverbChain();

  // 1. musicBus (0.28): -3.0 dB @ 2.6 kHz scoop, -4 dB > 6 kHz shelf, dynamic -3.5 dB swipe duck
  const musicOutGain = makeGain(ctx, AUDIO.buses.music * musicVol, busSummer);
  const musicWetSend = makeGain(ctx, 0.18, activeReverbIn);
  musicOutGain.connect(musicWetSend);
  const musicDuckGain = makeGain(ctx, 1.0, musicOutGain);
  const musicDuckFilter = makeFilter(ctx, 'peaking', 1800, 0.85, 0, musicDuckGain);
  const musicHighShelf = makeFilter(ctx, 'highshelf', 6000, 0.707, -4.0, musicDuckFilter);
  const musicScoop = makeFilter(ctx, 'peaking', 2600, 0.9, -3.0, musicHighShelf);
  const musicBus = makeGain(ctx, 1.0, musicScoop);
  // W6-S5-06: Shared acoustic wood-body resonance formants (~210 Hz & ~480 Hz) for stringed folk voices
  const stringBodyMid = makeFilter(ctx, 'peaking', FOLK_STRING_VOICING.bodyMidHz, FOLK_STRING_VOICING.bodyMidQ, FOLK_STRING_VOICING.bodyMidGainDb, musicBus);
  const stringBodyLow = makeFilter(ctx, 'peaking', FOLK_STRING_VOICING.bodyLowHz, FOLK_STRING_VOICING.bodyLowQ, FOLK_STRING_VOICING.bodyLowGainDb, stringBodyMid);
  const musicStringBus = makeGain(ctx, FOLK_STRING_VOICING.bodyCompGain, stringBodyLow);

  // 2. ambienceBus (0.14): HPF 180 Hz + LPF 750 Hz (zero overlap with 850-3200 Hz gameplay corridor)
  const ambOutGain = makeGain(ctx, AUDIO.buses.ambience * ambVol, busSummer);
  const ambLpf = makeFilter(ctx, 'lowpass', 750, 0.707, 0, ambOutGain);
  const ambHpf = makeFilter(ctx, 'highpass', 180, 0.707, 0, ambLpf);
  const ambienceBus = makeGain(ctx, 1.0, ambHpf);

  // 3. sfxGameplayBus (0.62): LPF 10.5 kHz + shared wet master tracking sfxVolume
  const sfxGameplayLpf = makeFilter(ctx, 'lowpass', 10500, 0.707, 0, busSummer);
  const sfxGameplayBus = makeGain(ctx, AUDIO.buses.sfxGameplay * sfxVol, sfxGameplayLpf);
  const sfxGameplayWetMaster = makeGain(ctx, AUDIO.buses.sfxGameplay * sfxVol, activeReverbIn);

  // 4. sfxUiBus (0.48) + dedicated beat1bBus for 40ms skip/cancel fade
  const sfxUiBus = makeGain(ctx, AUDIO.buses.sfxUi * sfxVol, busSummer);
  const sfxUiWetMaster = makeGain(ctx, AUDIO.buses.sfxUi * sfxVol, activeReverbIn);
  const beat1bBus = makeGain(ctx, 1.0, sfxUiBus);

  function retirePlayReverb(atTime = ctx.currentTime, fadeSec = AUDIO.suspendRampMs / 1000) {
    const t = Math.max(0, Number(atTime) || 0);
    const fade = Math.max(0.004, Math.min(AUDIO.suspendRampMs / 1000, Number(fadeSec) || (AUDIO.suspendRampMs / 1000)));
    if (activeReverbWet && !playReverbRetired) {
      const g = activeReverbWet.gain;
      if (g && g.linearRampToValueAtTime) {
        let held = false;
        if (typeof g.cancelAndHoldAtTime === 'function') {
          try { g.cancelAndHoldAtTime(t); held = true; } catch {}
        }
        if (!held && typeof g.cancelScheduledValues === 'function') {
          g.cancelScheduledValues(t);
          if (typeof g.setValueAtTime === 'function') g.setValueAtTime(Math.max(0.0001, Number.isFinite(g.value) ? g.value : 0.65), t);
        }
        g.linearRampToValueAtTime(0.0001, t + fade);
        if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, t + fade + 0.001);
      } else if (g) {
        g.value = 0;
      }
      try { musicWetSend.disconnect(); } catch {}
      try { sfxGameplayWetMaster.disconnect(); } catch {}
      try { sfxUiWetMaster.disconnect(); } catch {}
      playReverbRetired = true;
      reverbRetiredCount += 1;
      lastRetireFadeMs = Number((fade * 1000).toFixed(3));
      return true;
    }
    return false;
  }

  function ensureFreshPlayReverb() {
    if (!playReverbRetired) return false;
    buildPlayReverbChain();
    try { musicWetSend.connect(activeReverbIn); } catch {}
    try { sfxGameplayWetMaster.connect(activeReverbIn); } catch {}
    try { sfxUiWetMaster.connect(activeReverbIn); } catch {}
    return true;
  }

  const noiseBuffer = createSharedNoiseBuffer(ctx, seed);

  function setVolumes(next = {}, atTime = ctx.currentTime) {
    const t = Math.max(0, Number(atTime) || 0);
    if (next.sfxVolume !== undefined) sfxVol = clamp01(next.sfxVolume, sfxVol);
    if (next.musicVolume !== undefined) musicVol = clamp01(next.musicVolume, musicVol);
    if (next.ambienceVolume !== undefined) ambVol = clamp01(next.ambienceVolume, ambVol);
    if (next.masterVolume !== undefined) masterVol = clamp01(next.masterVolume, masterVol);

    const tc = next.immediate ? 0.002 : 0.006;
    if (sfxGameplayBus.gain.setTargetAtTime && !next.immediate) {
      sfxGameplayBus.gain.setTargetAtTime(AUDIO.buses.sfxGameplay * sfxVol, t, tc);
      sfxGameplayWetMaster.gain.setTargetAtTime(AUDIO.buses.sfxGameplay * sfxVol, t, tc);
      sfxUiBus.gain.setTargetAtTime(AUDIO.buses.sfxUi * sfxVol, t, tc);
      sfxUiWetMaster.gain.setTargetAtTime(AUDIO.buses.sfxUi * sfxVol, t, tc);
      musicOutGain.gain.setTargetAtTime(AUDIO.buses.music * musicVol, t, tc);
      ambOutGain.gain.setTargetAtTime(AUDIO.buses.ambience * ambVol, t, tc);
      busSummer.gain.setTargetAtTime(AUDIO.buses.masterSummer * masterVol, t, tc);
    } else {
      sfxGameplayBus.gain.value = AUDIO.buses.sfxGameplay * sfxVol;
      sfxGameplayWetMaster.gain.value = AUDIO.buses.sfxGameplay * sfxVol;
      sfxUiBus.gain.value = AUDIO.buses.sfxUi * sfxVol;
      sfxUiWetMaster.gain.value = AUDIO.buses.sfxUi * sfxVol;
      musicOutGain.gain.value = AUDIO.buses.music * musicVol;
      ambOutGain.gain.value = AUDIO.buses.ambience * ambVol;
      busSummer.gain.value = AUDIO.buses.masterSummer * masterVol;
    }
  }

  function setMuted(nextMuted, atTime = ctx.currentTime, rampSec = AUDIO.suspendRampMs / 1000) {
    muted = Boolean(nextMuted);
    const t = Math.max(0, Number(atTime) || 0);
    const target = muted ? 0 : 1;
    const g = masterMuteGate.gain;
    if (g.cancelScheduledValues && g.linearRampToValueAtTime) {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(target, t + Math.max(0.005, rampSec));
    } else {
      g.value = target;
    }
  }

  // Dynamic -3.5 dB duck across 1.0-2.8 kHz during active trace/claim/rank-up (15ms attack / 220ms release)
  function duckMusic(atTime = ctx.currentTime, holdSec = 0.16) {
    const t = Math.max(0, Number(atTime) || 0);
    const att = AUDIO.swipeDuckAttackMs / 1000;
    const rel = AUDIO.swipeDuckReleaseMs / 1000;
    const duckLin = Math.pow(10, AUDIO.swipeDuckDb / 20); // ~0.668
    const dg = musicDuckGain.gain;
    if (dg.cancelScheduledValues && dg.linearRampToValueAtTime) {
      dg.cancelScheduledValues(t);
      dg.setValueAtTime(dg.value, t);
      dg.linearRampToValueAtTime(duckLin, t + att);
      dg.setValueAtTime(duckLin, t + att + holdSec);
      dg.linearRampToValueAtTime(1.0, t + att + holdSec + rel);
    }
    const fg = musicDuckFilter.gain;
    if (fg && fg.cancelScheduledValues && fg.linearRampToValueAtTime) {
      fg.cancelScheduledValues(t);
      fg.setValueAtTime(fg.value, t);
      fg.linearRampToValueAtTime(AUDIO.swipeDuckDb, t + att);
      fg.setValueAtTime(AUDIO.swipeDuckDb, t + att + holdSec);
      fg.linearRampToValueAtTime(0, t + att + holdSec + rel);
    }
  }

  function fadeBeat1B(atTime = ctx.currentTime, fadeMs = AUDIO.beat1BCancelFadeMs) {
    const t = Math.max(0, Number(atTime) || 0);
    const fadeSec = Math.max(0.01, (Number(fadeMs) || 40) / 1000);
    const g = beat1bBus.gain;
    if (g.cancelScheduledValues && g.linearRampToValueAtTime) {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0.0001, t + fadeSec);
      g.setValueAtTime(1.0, t + fadeSec + 0.02);
    } else {
      g.value = 1.0;
    }
  }

  function routeVoice(sourceNode, opt = {}) {
    const destBus = opt.destBusOverride
      || (opt.bus === 'ui' ? sfxUiBus
        : opt.bus === 'beat1b' ? beat1bBus
        : opt.bus === 'music_string' ? musicStringBus
        : opt.bus === 'music' ? musicBus
        : opt.bus === 'ambience' ? ambienceBus
        : sfxGameplayBus);

    let tail = sourceNode;
    // Top-row subtle -1.5 dB @ 4 kHz distance shelf
    if (opt.row === 0 && opt.gridSize >= 4) {
      const shelf = makeFilter(ctx, 'highshelf', 4000, 0.707, -1.5, null);
      tail.connect(shelf);
      tail = shelf;
    }
    // Feature-guarded StereoPannerNode (CD-WF6-08)
    const pan = Number(opt.pan) || 0;
    if (Math.abs(pan) > 0.001 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      tail.connect(panner);
      tail = panner;
    }
    tail.connect(destBus);

    const wet = Number(opt.wetSend) || 0;
    if (wet > 0 && !opt.forceDry && !playReverbRetired && opt.bus !== 'music' && opt.bus !== 'music_string' && opt.bus !== 'ambience') {
      const wetTarget = opt.bus === 'ui' || opt.bus === 'beat1b' ? sfxUiWetMaster : sfxGameplayWetMaster;
      const send = makeGain(ctx, wet, wetTarget);
      tail.connect(send);
      if (Array.isArray(opt.wetSends)) opt.wetSends.push(send);
    }
    return tail;
  }

  return {
    ctx,
    buses: {
      music: musicBus,
      musicString: musicStringBus,
      musicOut: musicOutGain,
      ambience: ambienceBus,
      ambienceOut: ambOutGain,
      sfxGameplay: sfxGameplayBus,
      sfxUi: sfxUiBus,
      beat1b: beat1bBus,
      get reverbIn() { return activeReverbIn; },
      get reverbWet() { return activeReverbWet; },
      masterSummer: busSummer,
      masterMuteGate,
    },
    filters: {
      musicScoop,
      musicHighShelf,
      musicDuckFilter,
      stringBodyLow,
      stringBodyMid,
      ambHpf,
      ambLpf,
      sfxGameplayLpf,
      masterHpf,
      masterPresence,
    },
    compressor,
    waveShaper,
    get convolver() { return activeConvolver; },
    noiseBuffer,
    setVolumes,
    setMuted,
    duckMusic,
    fadeBeat1B,
    routeVoice,
    retirePlayReverb,
    ensureFreshPlayReverb,
    getReverbStats: () => ({ retired: playReverbRetired, reverbRetiredCount, lastRetireFadeMs }),
    getLevels: () => ({ sfxVolume: sfxVol, musicVolume: musicVol, ambienceVolume: ambVol, masterVolume: masterVol, muted }),
  };
}

// ── Shared Music Score & Rival Timbre Definitions (100% 2-Sharp, ERR-07) ─────
const BASE_SCORES = Object.freeze({
  STATE_TITLE_PORCH: Object.freeze({
    bpm: 84,
    mode: 'D_MAJOR',
    leadInst: 'dulcimer',
    compInst: null,
    bassPattern: 'root',
    airPad: true,
    form: ['A', 'A', 'B', 'A'],
    sections: {
      A: [0, 3, 5, 4], // D - G - Bm - A
      B: [5, 2, 3, 0], // Bm - F#m - G - D
    },
    leadGain: 0.44,
    bassGain: 0.48,
    leadRest: 0.18,
    rhythms: [[0, 3, 6], [0, 4, 6], [0, 2, 5], [2, 4, 7]],
  }),
  STATE_SURFACE_PANNING: Object.freeze({
    bpm: 100,
    mode: 'D_MAJOR',
    leadInst: 'guitar',
    compInst: 'dulcimer',
    bassPattern: 'two',
    airPad: false,
    form: ['A', 'A', 'B', 'A', 'C'],
    sections: {
      A: [0, 3, 4, 0, 5, 3, 1, 4], // 8-bar sections
      B: [3, 0, 5, 4, 3, 1, 4, 4],
      C: [5, 3, 0, 4, 1, 3, 4, 0],
    },
    leadGain: 0.48,
    bassGain: 0.54,
    leadRest: 0.10,
    rhythms: [[0, 2, 4, 6], [0, 3, 4, 6], [0, 2, 5, 7], [1, 3, 4, 6], [0, 4, 6]],
  }),
  STATE_VEIN_DRIVE: Object.freeze({
    bpm: 100,
    mode: 'D_MAJOR',
    leadInst: 'clawhammer',
    compInst: 'dulcimer',
    bassPattern: 'walk',
    airPad: false,
    form: ['A', 'B', 'A', 'C'],
    sections: {
      A: [0, 4, 5, 3, 0, 1, 3, 4],
      B: [5, 3, 0, 4, 2, 5, 1, 4],
      C: [3, 4, 5, 0, 1, 3, 4, 0],
    },
    leadGain: 0.52,
    bassGain: 0.56,
    leadRest: 0.05,
    rhythms: [[0, 1, 3, 4, 6], [0, 2, 3, 5, 6], [0, 2, 4, 5, 7], [0, 3, 4, 6, 7]],
  }),
  STATE_LAST_LIGHT: Object.freeze({
    bpm: 100,
    mode: 'B_AEOLIAN', // 2-sharp minor climax (zero G#)
    leadInst: 'crosspick',
    compInst: 'clawhammer',
    bassPattern: 'walk',
    airPad: false, // drops air pad in Act 3
    form: ['A', 'B', 'A', 'B'],
    sections: {
      A: [0, 5, 6, 3, 0, 2, 5, 6], // Bm - G - A - Em ...
      B: [5, 6, 2, 0, 3, 5, 6, 0],
    },
    leadGain: 0.56,
    bassGain: 0.58,
    leadRest: 0.0,
    rhythms: [[0, 1, 2, 4, 5, 6], [0, 2, 3, 4, 6, 7], [0, 1, 3, 4, 5, 7]],
  }),
  STATE_ASSAY_RESOLUTION: Object.freeze({
    bpm: 78,
    mode: 'D_MAJOR',
    leadInst: 'dulcimer',
    compInst: null,
    bassPattern: 'root',
    airPad: false,
    form: ['A', 'B', 'A', 'B'],
    sections: {
      A: [0, 3, 4, 0],
      B: [5, 3, 1, 0],
    },
    leadGain: 0.42,
    bassGain: 0.46,
    leadRest: 0.25, // gentle breathing gaps without dead silence
    rhythms: [[0, 4], [0, 3, 6], [2, 6], [0, 5]],
  }),
  STATE_RELAXED_CREEK: Object.freeze({
    bpm: 82,
    mode: 'D_MAJOR',
    leadInst: 'dulcimer',
    compInst: null,
    bassPattern: 'root',
    airPad: true,
    form: ['A', 'A', 'B', 'C'],
    sections: {
      A: [0, 3, 0, 4],
      B: [5, 3, 1, 0],
      C: [3, 0, 5, 0],
    },
    leadGain: 0.40,
    bassGain: 0.44,
    leadRest: 0.24,
    rhythms: [[0, 4], [0, 3, 6], [0, 2, 6], [4, 6]],
  }),
});

export function getMusicScoreConfig(stateId, opts = {}) {
  const canonical = resolveAudioTarget(stateId).id;
  const base = BASE_SCORES[canonical] || BASE_SCORES.STATE_SURFACE_PANNING;
  const rivalId = opts.rivalId && RIVALS[opts.rivalId] ? opts.rivalId : null;
  const pureClassic = opts.ruleset === 'classic';
  const reducedMotion = opts.motionProfile === 'reduced';
  const isAct12 = canonical === 'STATE_SURFACE_PANNING' || canonical === 'STATE_VEIN_DRIVE';
  const isLastLight = canonical === 'STATE_LAST_LIGHT';

  let bpm = base.bpm;
  let mode = base.mode;
  let leadInst = base.leadInst;
  let bassPattern = base.bassPattern;
  let pedalBassMidi = null;
  let rhythms = base.rhythms;

  if (rivalId && (isAct12 || isLastLight)) {
    const rv = RIVALS[rivalId];
    bpm = rv.musicBpm;
    if (isAct12) {
      if (rivalId === 'boone') {
        mode = 'D_MAJOR';
        leadInst = 'guitar';
      } else if (rivalId === 'holloway') {
        mode = 'D_MAJOR';
        leadInst = 'dulcimer';
      } else if (rivalId === 'vance') {
        // ERR-07 & CD-WF6-06: Vance Acts 1-2 strictly D-Major / A-pedal (reserves B-Aeolian for Last-Light)
        mode = 'D_MAJOR_A_PEDAL';
        leadInst = 'staccato_guitar';
        pedalBassMidi = 45; // A2 pedal
      } else if (rivalId === 'mercer') {
        // ERR-07 & CD-WF6-06: Mercer Acts 1-2 deep wood bass + dry cedar clawhammer in A-Mixolydian, ZERO escapement
        mode = 'A_MIXOLYDIAN';
        leadInst = 'clawhammer';
        bassPattern = 'walk';
      }
    } else if (isLastLight) {
      mode = rivalId === 'mercer' ? 'A_MIXOLYDIAN' : 'B_AEOLIAN';
    }
  }

  // WF-4 §4D: under reduced motion, Last-Light holds Act 2 subdivision (no frantic doubling)
  if (isLastLight && reducedMotion) {
    rhythms = BASE_SCORES.STATE_VEIN_DRIVE.rhythms;
  }

  return {
    stateId: canonical,
    bpm,
    mode,
    leadInst,
    compInst: base.compInst,
    bassPattern,
    pedalBassMidi,
    airPad: pureClassic ? false : base.airPad,
    form: base.form,
    sections: base.sections,
    leadGain: base.leadGain,
    bassGain: base.bassGain,
    leadRest: base.leadRest,
    rhythms,
    acts12Escapement: false, // ERR-07 invariant: NEVER emit escapement inside music
  };
}

export function resolveActivePlayMusicState(opts = {}) {
  if (opts.mode === 'relaxed') return 'STATE_RELAXED_CREEK';
  const durMs = Math.max(1000, (Number(opts.durationSec) || 180) * 1000);
  const remMs = Number.isFinite(opts.remainingMs) ? Math.max(0, opts.remainingMs) : durMs;
  const llMs = Math.max(1000, (Number(opts.lastLightSec) || 30) * 1000);
  if (opts.isLastLight || remMs <= llMs) return 'STATE_LAST_LIGHT';
  if (opts.midwayFired || remMs <= durMs / 2 || (Number.isInteger(opts.rankIndex) && opts.rankIndex >= 1)) {
    return 'STATE_VEIN_DRIVE';
  }
  return 'STATE_SURFACE_PANNING';
}

function scaleDegreeMidi(mode, degree, octaveShift = 0) {
  const sc = SCALES[mode] || SCALES.D_MAJOR;
  const idx = ((degree % 7) + 7) % 7;
  const oct = Math.floor(degree / 7) + octaveShift;
  return quantizeToTwoSharp(sc.tonic + sc.intervals[idx] + oct * 12);
}

function playMusicVoice(ctx, graph, inst, t, midi, dur, level, pan = 0, track = null) {
  const safeMidi = quantizeToTwoSharp(midi);
  const f = midiToHz(safeMidi);
  const env = makeGain(ctx, 0.0001, null);
  const g = env.gain;
  const recordSource = (node, startSec, endSec, voiceEnv) => {
    if (!track) return;
    if (track.envs && voiceEnv) track.envs.push(voiceEnv);
    if (track.sources) track.sources.push({ node, start: startSec, end: endSec });
    if (track.voices) {
      track.voices.push({
        node,
        env: voiceEnv || env,
        part: track.part || inst,
        startSec,
        endSec,
        playGen: track.playGen ?? 0,
      });
    }
    if (track.bounds) {
      if (startSec < track.bounds.minStartSec) track.bounds.minStartSec = startSec;
      if (endSec > track.bounds.maxEndSec) track.bounds.maxEndSec = endSec;
    }
  };
  const routePlain = track && track.plainDest ? { bus: 'music', pan, destBusOverride: track.plainDest } : { bus: 'music', pan };
  const routeString = track && track.stringDest ? { bus: 'music_string', pan, destBusOverride: track.stringDest } : { bus: 'music_string', pan };

  if (inst === 'wood_bass') {
    const end = t + Math.max(0.16, Math.min(dur * 0.92, 0.95));
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(level, t + 0.008);
    g.exponentialRampToValueAtTime(0.0001, end);
    const lpf = makeFilter(ctx, 'lowpass', 480, 0.8, 0, null);
    env.connect(lpf);
    graph.routeVoice(lpf, routePlain);
    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(f, t);
    o1.connect(env);
    o1.start(t);
    o1.stop(end + 0.03);
    recordSource(o1, t, end + 0.03, env);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(f * 2, t);
    const h2 = makeGain(ctx, 0.22, env);
    o2.connect(h2);
    o2.start(t);
    o2.stop(end + 0.03);
    recordSource(o2, t, end + 0.03, null);
    return;
  }

  if (inst === 'air_pad') {
    const end = t + Math.max(0.6, dur);
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(level, t + 0.35);
    g.setValueAtTime(level * 0.85, Math.max(t + 0.36, end - 0.35));
    g.linearRampToValueAtTime(0.0001, end);
    const lpf = makeFilter(ctx, 'lowpass', 680, 0.7, 0, null);
    env.connect(lpf);
    graph.routeVoice(lpf, routePlain);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    o.connect(env);
    o.start(t);
    o.stop(end + 0.04);
    recordSource(o, t, end + 0.04, env);
    return;
  }

  // Stringed folk voices: dulcimer, guitar, staccato_guitar, clawhammer, crosspick (W6-S5-06)
  const isStaccato = inst === 'staccato_guitar';
  const isClaw = inst === 'clawhammer' || inst === 'crosspick';
  const decay = isStaccato ? 0.16 : isClaw ? 0.24 : inst === 'dulcimer' ? 0.44 : 0.34;
  const end = t + Math.max(0.09, Math.min(dur * 0.95, decay));
  const lpStart = inst === 'dulcimer' ? 2200 : isClaw ? 1850 : 2000;
  const lpEnd = isStaccato ? 520 : 620;

  g.setValueAtTime(0.0001, t);
  g.linearRampToValueAtTime(level, t + 0.003);
  g.exponentialRampToValueAtTime(0.0001, end);

  const voiceSum = makeGain(ctx, 1.0, null);
  const lpf = makeFilter(ctx, 'lowpass', lpStart, 0.8, 0, voiceSum);
  lpf.frequency.setValueAtTime(lpStart, t);
  lpf.frequency.exponentialRampToValueAtTime(lpEnd, end);
  env.connect(lpf);

  // Restrained (-18 dB) 3ms bandpass-filtered pick/nail attack transient (W6-S5-06)
  if (graph.noiseBuffer && typeof ctx.createBufferSource === 'function') {
    const pickHz = FOLK_STRING_VOICING.pickBandpassHz[inst] || 2600;
    const pickLevel = Math.max(0.0005, level * FOLK_STRING_VOICING.pickGainLinear);
    const pickSrc = ctx.createBufferSource();
    pickSrc.buffer = graph.noiseBuffer;
    pickSrc.loop = true;
    const pickBp = makeFilter(ctx, 'bandpass', pickHz, FOLK_STRING_VOICING.pickQ, 0, null);
    const pickEnv = makeGain(ctx, 0.0001, voiceSum);
    pickEnv.gain.setValueAtTime(0.0001, t);
    pickEnv.gain.linearRampToValueAtTime(pickLevel, t + 0.0008);
    pickEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.0008 + FOLK_STRING_VOICING.pickDurationSec);
    pickSrc.connect(pickBp);
    pickBp.connect(pickEnv);
    const pickOff = (((t * 1.37 + safeMidi * 0.13) % 1.4) + 1.4) % 1.4;
    pickSrc.start(t, pickOff);
    pickSrc.stop(t + 0.012);
    recordSource(pickSrc, t, t + 0.012, pickEnv);
  }

  graph.routeVoice(voiceSum, routeString);

  const o1 = ctx.createOscillator();
  o1.type = inst === 'dulcimer' ? 'triangle' : 'sawtooth';
  o1.frequency.setValueAtTime(f, t);
  const g1 = makeGain(ctx, inst === 'dulcimer' ? 0.85 : 0.38, env);
  o1.connect(g1);
  o1.start(t);
  o1.stop(end + 0.03);
  recordSource(o1, t, end + 0.03, env);

  const o2 = ctx.createOscillator();
  o2.type = 'triangle';
  o2.frequency.setValueAtTime(inst === 'dulcimer' ? f * 2 : f, t);
  if (o2.detune) o2.detune.setValueAtTime(inst === 'dulcimer' ? 3 : -4, t);
  const g2 = makeGain(ctx, inst === 'dulcimer' ? 0.22 : 0.62, env);
  o2.connect(g2);
  o2.start(t);
  o2.stop(end + 0.03);
  recordSource(o2, t, end + 0.03, null);
}

function buildBarPlan(cfg) {
  const bars = [];
  for (const label of cfg.form) {
    const sec = cfg.sections[label] || [0, 3, 4, 0];
    for (let i = 0; i < sec.length; i++) {
      bars.push({ label, i, d: sec[i], first: i === 0, end: i === sec.length - 1 });
    }
  }
  return bars;
}

// ── Shared Pure Music Bar Scheduler (Live 25ms Pump + OfflineAudioContext) ───
export function scheduleMusicRange(ctx, graph, startBar, endBar, stateId, opts = {}) {
  const cfg = getMusicScoreConfig(stateId, opts);
  const bars = buildBarPlan(cfg);
  const beatSec = 60 / cfg.bpm;
  const barSec = beatSec * 4;
  const stepSec = beatSec / 2; // 8 eighth-note steps per bar
  const originTime = Number.isFinite(opts.originTime) ? opts.originTime : 0;
  const rng = opts.rng || createRng(deriveSeed(opts.seed ?? 1, cfg.stateId, opts.rivalId || 'solo'));
  const motifCache = opts.motifCache || Object.create(null);
  const baseTrack = opts.musicTracker || null;
  const partTrack = (part) => (baseTrack ? { ...baseTrack, part } : null);

  const pitches = new Set();
  const barSigs = new Set();
  let notes = 0;
  let lastLeadDeg = 2;

  for (let b = startBar; b < endBar; b++) {
    const t0 = originTime + (b - startBar) * barSec;
    if (opts.maxEndTime && t0 >= opts.maxEndTime) break;
    const B = bars[((b % bars.length) + bars.length) % bars.length];
    const nextB = bars[(((b + 1) % bars.length) + bars.length) % bars.length];

    // Voice 1: Upright Wood Bass (strictly 2-sharp, fundamentals < 220 Hz)
    const rootBass = cfg.pedalBassMidi != null ? cfg.pedalBassMidi : scaleDegreeMidi(cfg.mode, B.d, -2);
    const fifthBass = scaleDegreeMidi(cfg.mode, B.d + 4, -2);
    const bassStep = (st, m, gScale = 1) => {
      const at = t0 + st * stepSec;
      if (opts.maxEndTime && at >= opts.maxEndTime) return;
      playMusicVoice(ctx, graph, 'wood_bass', at, m, beatSec * 1.4, cfg.bassGain * gScale, 0, partTrack('bass'));
      pitches.add(m);
      notes++;
    };
    if (cfg.bassPattern === 'root') {
      bassStep(0, rootBass, 1.0);
      if (b % 2 === 1 && cfg.stateId !== 'STATE_ASSAY_RESOLUTION') bassStep(4, fifthBass, 0.72);
    } else if (cfg.bassPattern === 'two') {
      bassStep(0, rootBass, 1.0);
      bassStep(4, fifthBass, 0.85);
    } else {
      // Strictly diatonic 4-beat walking wood bass (zero chromatic passing notes -> zero G#)
      const walkLine = [
        rootBass,
        scaleDegreeMidi(cfg.mode, B.d + 2, -2),
        fifthBass,
        scaleDegreeMidi(cfg.mode, nextB.d + (rng.next() < 0.5 ? 1 : -1), -2),
      ];
      for (let k = 0; k < 4; k++) bassStep(k * 2, walkLine[k], k === 0 ? 1.0 : 0.82);
    }

    // Voice 2 (optional): Subtle Open-D Pine Air Pad (dropped in Act 3 & Pure Classic)
    if (cfg.airPad && B.first && b % 2 === 0) {
      const padNote = scaleDegreeMidi(cfg.mode, B.d, -1);
      playMusicVoice(ctx, graph, 'air_pad', t0, padNote, barSec * 1.8, 0.12, rng.float(-0.2, 0.2), partTrack('pad'));
      pitches.add(padNote);
      notes++;
    }

    // Voice 3: Companion rhythm pluck (strictly <= 4 total simultaneous voices!)
    if (cfg.compInst) {
      const compSteps = cfg.stateId === 'STATE_LAST_LIGHT' ? [2, 6] : [2, 6];
      const compDeg = B.d + (b % 2 === 0 ? 2 : 4);
      const compMidi = scaleDegreeMidi(cfg.mode, compDeg, 0);
      for (const st of compSteps) {
        const at = t0 + st * stepSec;
        if (opts.maxEndTime && at >= opts.maxEndTime) continue;
        playMusicVoice(ctx, graph, cfg.compInst, at, compMidi, stepSec * 1.6, cfg.leadGain * 0.42, -0.22, partTrack('comp'));
        pitches.add(compMidi);
        notes++;
      }
    }

    // Voice 4: Melodic Mountain Dulcimer / Fingerpicked Guitar / Clawhammer Lead
    const cacheKey = `${cfg.stateId}:${B.label}:${B.i}`;
    let motif = motifCache[cacheKey];
    if (!motif) {
      const restRoll = b > 1 && rng.next() < cfg.leadRest;
      const rhy = restRoll ? [4] : rng.pick(cfg.rhythms);
      const chordTones = [B.d, B.d + 2, B.d + 4, B.d + 7];
      motif = [];
      for (let j = 0; j < rhy.length; j++) {
        const st = rhy[j];
        let deg;
        if (st % 2 === 0 || B.end) {
          deg = rng.pick(chordTones);
        } else {
          const stepDir = lastLeadDeg > 7 ? -1 : lastLeadDeg < 0 ? 1 : (rng.next() < 0.5 ? 1 : -1);
          deg = lastLeadDeg + stepDir;
        }
        lastLeadDeg = deg;
        const nextSt = j + 1 < rhy.length ? rhy[j + 1] : 8;
        motif.push({ st, deg, len: Math.max(1, nextSt - st) });
      }
      motifCache[cacheKey] = motif;
    } else if (rng.next() < 0.42 && motif.length >= 2) {
      // Musical variation on section return so form develops without looping identically
      motif = motif.map((n) => ({ ...n }));
      const idx = 1 + rng.randInt(motif.length - 1);
      motif[idx].deg += rng.next() < 0.5 ? 1 : -1;
    }

    const sigParts = [];
    for (const n of motif) {
      const at = t0 + n.st * stepSec;
      if (opts.maxEndTime && at >= opts.maxEndTime) continue;
      // Keep fundamentals primarily < 900 Hz (MIDI <= 81 = A5)
      let midi = scaleDegreeMidi(cfg.mode, n.deg, 0);
      while (midi > 81) midi -= 12;
      while (midi < 57) midi += 12;
      midi = quantizeToTwoSharp(midi);
      playMusicVoice(ctx, graph, cfg.leadInst, at, midi, n.len * stepSec * 0.95, cfg.leadGain * rng.float(0.88, 1.0), 0.18, partTrack('lead'));
      pitches.add(midi);
      sigParts.push(`${n.st}.${midi}`);
      notes++;
    }
    barSigs.add(`${B.label}${B.i}:${sigParts.join(',')}`);
  }

  return {
    bpm: cfg.bpm,
    mode: cfg.mode,
    barSec,
    formBars: bars.length,
    distinctBars: barSigs.size,
    pitches: pitches.size,
    pitchList: Array.from(pitches).sort((a, b) => a - b),
    notes,
  };
}

// ── Shared Open-Air Ambience Bed Builder (Strictly <= 750 Hz, 0% Active Water) ──
function createAmbienceNodes(ctx, graph, ambId, startTime, durationSec, rng, destBusOverride = null) {
  const canonical = resolveAudioTarget(ambId).id;
  const nodes = [];
  const end = durationSec ? startTime + durationSec : null;

  const addNoiseBed = (freq, q, level, lfoRate, lfoDepth, pan, rateSpec = null) => {
    const src = ctx.createBufferSource();
    src.buffer = graph.noiseBuffer;
    src.loop = true;
    const baseRate = Number.isFinite(rateSpec?.baseRate) ? rateSpec.baseRate : 1.0;
    const rateDepth = Number.isFinite(rateSpec?.rateDepth) ? rateSpec.rateDepth : 0;
    if (src.playbackRate) {
      if (typeof src.playbackRate.setValueAtTime === 'function') src.playbackRate.setValueAtTime(baseRate, startTime);
      else src.playbackRate.value = baseRate;
    }
    const flt = makeFilter(ctx, 'bandpass', Math.min(720, freq), q, 0, null);
    const g = makeGain(ctx, level, null);
    src.connect(flt);
    flt.connect(g);
    graph.routeVoice(g, destBusOverride ? { bus: 'ambience', pan, destBusOverride } : { bus: 'ambience', pan });
    src.start(startTime, rng.float(0, 1.8));
    if (end) src.stop(end + 0.05);
    nodes.push(src, flt, g);

    if (lfoRate > 0) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(lfoRate, startTime);
      const lg = makeGain(ctx, level * lfoDepth, g.gain);
      lfo.connect(lg);
      if (rateDepth !== 0 && src.playbackRate) {
        const rg = makeGain(ctx, rateDepth, src.playbackRate);
        lfo.connect(rg);
        nodes.push(rg);
      }
      lfo.start(startTime);
      if (end) lfo.stop(end + 0.05);
      nodes.push(lfo, lg);
    }
  };

  if (canonical === 'active_sluice') {
    // CD-WF4-11: Dry pine canopy hush ONLY (0% creek water, <= 750 Hz); W6-S6-06 trimmed -2.5 dB
    const [gA, gB] = AMBIENCE_BED_GAINS.active_sluice;
    const [rA, rB] = AMBIENCE_RATE_MOD.active_sluice;
    addNoiseBed(380, 0.9, gA, 0.14, 0.28, -0.22, rA);
    addNoiseBed(260, 0.85, gB, 0.09, 0.22, 0.22, rB);
  } else if (canonical === 'relaxed_creek_bed') {
    // Pine canopy + distant <= 750 Hz Ouachita creek murmur
    const [gA, gB] = AMBIENCE_BED_GAINS.relaxed_creek_bed;
    const [rA, rB] = AMBIENCE_RATE_MOD.relaxed_creek_bed;
    addNoiseBed(360, 0.85, gA, 0.16, 0.30, -0.28, rA);
    addNoiseBed(540, 0.95, gB, 0.24, 0.34, 0.30, rB);
  } else if (canonical === 'assay_porch') {
    // Open-porch cedar eaves pine breeze
    const [gA, gB] = AMBIENCE_BED_GAINS.assay_porch;
    const [rA, rB] = AMBIENCE_RATE_MOD.assay_porch;
    addNoiseBed(410, 0.85, gA, 0.15, 0.28, 0.25, rA);
    addNoiseBed(250, 0.8, gB, 0.11, 0.22, -0.25, rB);
  } else {
    // title_bench: pine breeze + very distant <= 750 Hz valley creek horizon
    const [gA, gB] = AMBIENCE_BED_GAINS.title_bench;
    const [rA, rB] = AMBIENCE_RATE_MOD.title_bench;
    addNoiseBed(340, 0.85, gA, 0.17, 0.30, -0.25, rA);
    addNoiseBed(520, 1.0, gB, 0.21, 0.28, 0.26, rB);
  }

  return nodes;
}

// ── Quartz Modal Presets (3 Non-Consecutive Anti-Repetition Presets) ─────────
const MODAL_PRESETS = Object.freeze([
  Object.freeze({ id: 'clear_prism', ratios: [1, 2.76, 5.4], gains: [1.0, 0.24, 0.07] }),
  Object.freeze({ id: 'frosted_facet', ratios: [1, 2.52, 4.82], gains: [1.0, 0.20, 0.05] }),
  Object.freeze({ id: 'cathedral_point', ratios: [1, 2.98, 5.95], gains: [1.0, 0.28, 0.08] }),
]);

function pickModalPreset(rng, lastIdxRef) {
  let idx = rng.randInt(MODAL_PRESETS.length);
  if (lastIdxRef && idx === lastIdxRef.idx) idx = (idx + 1) % MODAL_PRESETS.length;
  if (lastIdxRef) lastIdxRef.idx = idx;
  return MODAL_PRESETS[idx];
}

function jitter(rng, cents, filterPct = 0.08, decayPct = 0.10, gainDb = 0.9) {
  return {
    f: Math.pow(2, rng.float(-cents, cents) / 1200),
    flt: 1 + rng.float(-filterPct, filterPct),
    dec: 1 + rng.float(-decayPct, decayPct),
    g: Math.pow(10, rng.float(-gainDb, 0) / 20),
    off: rng.float(0, 1.5),
  };
}

// ── Shared Pure 24+ Cue Synthesizer ──────────────────────────────────────────
export function playCueOnGraph(ctx, graph, rawName, atTime, opts = {}, rngArg = null, modalRef = null) {
  const target = resolveAudioTarget(rawName);
  const id = target.id;
  const rng = rngArg || createRng(deriveSeed(opts.seed ?? 1, id));
  const t = Math.max(0, Number(atTime) || 0);
  const reduced = opts.motionProfile === 'reduced';
  const pan = Number.isFinite(opts.pan) ? Math.max(-1, Math.min(1, opts.pan)) : 0;
  const row = opts.row;
  const gridSize = opts.gridSize || 4;

  const noteBounds = (start, end) => {
    if (!opts.voiceBounds) return;
    if (start < opts.voiceBounds.minStartSec) opts.voiceBounds.minStartSec = start;
    if (end > opts.voiceBounds.maxEndSec) opts.voiceBounds.maxEndSec = end;
  };

  const tone = (freq, start, aMs, dMs, rMs, level, type = 'sine', route = {}, pitchEnd = null, lpFreq = null) => {
    const a = Math.max(0.001, aMs / 1000);
    const d = Math.max(0.005, dMs / 1000);
    const r = Math.max(0.005, rMs / 1000);
    const end = start + a + d + r;
    const scaledLevel = level * CUE_TONE_GAIN_SCALE;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (pitchEnd && pitchEnd > 0) {
      osc.frequency.exponentialRampToValueAtTime(pitchEnd, start + a + d);
    }
    const env = makeGain(ctx, 0.0001, null);
    if (opts.voiceEnvs) opts.voiceEnvs.push(env);
    if (opts.voiceSources) opts.voiceSources.push({ node: osc, start, end: end + 0.02 });
    noteBounds(start, end);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(scaledLevel, start + a);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0001, scaledLevel * 0.12), start + a + d);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(env);
    let tail = env;
    if (lpFreq) {
      const fl = makeFilter(ctx, 'lowpass', lpFreq, 0.8, 0, null);
      tail.connect(fl);
      tail = fl;
    }
    graph.routeVoice(tail, { pan, row, gridSize, wetSends: opts.voiceWetSends, forceDry: Boolean(opts.forceDry), ...route });
    osc.start(start);
    osc.stop(end + 0.02);
  };

  const noiseHit = (start, aMs, dMs, rMs, level, filterType, freq, q, route = {}, freqEnd = null, offset = 0) => {
    const a = Math.max(0.001, aMs / 1000);
    const d = Math.max(0.004, dMs / 1000);
    const r = Math.max(0.004, rMs / 1000);
    const end = start + a + d + r;
    const src = ctx.createBufferSource();
    src.buffer = graph.noiseBuffer;
    src.loop = true;
    const flt = makeFilter(ctx, filterType, freq, q, 0, null);
    if (freqEnd && freqEnd > 0) {
      flt.frequency.setValueAtTime(freq, start);
      flt.frequency.exponentialRampToValueAtTime(freqEnd, start + a + d);
    }
    const env = makeGain(ctx, 0.0001, null);
    if (opts.voiceEnvs) opts.voiceEnvs.push(env);
    if (opts.voiceSources) opts.voiceSources.push({ node: src, start, end: end + 0.02 });
    noteBounds(start, end);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(level, start + a);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(flt);
    flt.connect(env);
    graph.routeVoice(env, { pan, row, gridSize, wetSends: opts.voiceWetSends, forceDry: Boolean(opts.forceDry), ...route });
    src.start(start, offset);
    src.stop(end + 0.02);
  };

  const quartzPing = (midi, start, aMs, dMs, rMs, level, route = {}) => {
    const j = jitter(rng, 4, 0.06, 0.08, 0.8);
    const preset = pickModalPreset(rng, modalRef);
    const baseHz = midiToHz(quantizeToTwoSharp(midi)) * j.f;
    for (let i = 0; i < preset.ratios.length; i++) {
      const f = baseHz * preset.ratios[i];
      if (f > 11000) continue;
      tone(f, start, aMs, dMs * j.dec * (i === 0 ? 1 : 0.45), rMs * j.dec * (i === 0 ? 1 : 0.4), level * preset.gains[i] * j.g, 'sine', route);
    }
    return j.f;
  };

  // 1. trace_step (D-Major Pentatonic D5..D7 + 4.2 kHz contact click + Qu +28ms tap)
  if (id === 'trace_step') {
    const rawStep = target.raw === 'trace_step_2' ? 4 : Number(opts.step) || 1;
    const idx = Math.max(0, Math.min(TRACE_PENTATONIC_MIDI.length - 1, rawStep - 1));
    const midi = TRACE_PENTATONIC_MIDI[idx];
    const jf = jitter(rng, 18);
    noiseHit(t, 1, 3, 4, 0.14 * jf.g, 'bandpass', 4200 * jf.flt, 2.2, { bus: 'gameplay', wetSend: 0.12 }, null, jf.off);
    const pr = quartzPing(midi, t, 1.5, 38, 25, 0.24, { bus: 'gameplay', wetSend: 0.12 });
    if (opts.isQu) {
      quartzPing(TRACE_PENTATONIC_MIDI[Math.min(idx + 1, TRACE_PENTATONIC_MIDI.length - 1)], t + 0.028, 1.5, 24, 18, 0.12, { bus: 'gameplay', wetSend: 0.12 });
    }
    return { bus: 'sfxGameplayBus', pitchRatio: pr, gain: 0.24, pan };
  }

  // 2. trace_step_vein (base trace + resonant +7 semitone fifth + 2.35 kHz glassy overtone + Qu +28ms tap)
  if (id === 'trace_step_vein') {
    const idx = Math.max(0, Math.min(TRACE_PENTATONIC_MIDI.length - 1, (Number(opts.step) || 2) - 1));
    const baseMidi = TRACE_PENTATONIC_MIDI[idx];
    const fifthMidi = quantizeToTwoSharp(baseMidi + 7);
    const pr = quartzPing(baseMidi, t, 2, 55, 45, 0.24, { bus: 'gameplay', wetSend: 0.16 });
    quartzPing(fifthMidi, t + 0.006, 4, 95, 80, 0.18, { bus: 'gameplay', wetSend: 0.18 });
    tone(2349.32 * jitter(rng, 4).f, t + 0.004, 4, 90, 80, 0.09, 'sine', { bus: 'gameplay', wetSend: 0.18 });
    if (opts.isQu) {
      quartzPing(TRACE_PENTATONIC_MIDI[Math.min(idx + 1, TRACE_PENTATONIC_MIDI.length - 1)], t + 0.028, 1.5, 24, 18, 0.12, { bus: 'gameplay', wetSend: 0.16 });
    }
    return { bus: 'sfxGameplayBus', pitchRatio: pr, gain: 0.26, pan };
  }

  // 3. trace_bridge_lock (2nd Chebyshev>=2 Vein joined: A5+E6 crystalline dyad, stereo ±0.45)
  if (id === 'trace_bridge_lock') {
    const j = jitter(rng, 4);
    quartzPing(81, t, 6, 140, 160, 0.22, { bus: 'gameplay', pan: -0.45, wetSend: 0.22 }); // A5
    quartzPing(88, t + 0.012, 6, 140, 160, 0.20, { bus: 'gameplay', pan: 0.45, wetSend: 0.22 }); // E6
    tone(1324.5 * j.f, t + 0.012, 8, 120, 140, 0.06, 'sine', { bus: 'gameplay', pan: 0.45, wetSend: 0.20 }); // 6 Hz beat
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.26, pan: 0 };
  }

  // 4. trace_peel (descending cedar-quartz release tap, LPF 2.2 kHz, mid-band audible on phone speakers)
  if (id === 'trace_peel') {
    const idx = Math.max(0, Math.min(TRACE_PENTATONIC_MIDI.length - 1, (Number(opts.step) || 2) - 1));
    const j = jitter(rng, 10);
    tone(midiToHz(TRACE_PENTATONIC_MIDI[idx]) * j.f, t, 2, 28 * j.dec, 18, 0.33 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.10 }, null, 2200 * j.flt);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.33, pan };
  }

  // 5. trace_clear (Escape dry cedar brush 240-700 Hz BP, 75ms)
  if (id === 'trace_clear') {
    const j = jitter(rng, 18);
    noiseHit(t, 4, 42 * j.dec, 28, 1.35 * j.g, 'bandpass', 460 * j.flt, 1.3, { bus: 'gameplay', wetSend: 0.08 }, 280, j.off);
    tone(310 * j.f, t, 3, 36 * j.dec, 22, 0.16 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.08 }, 195, 720);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.22, pan };
  }

  // Extra keyboard cues: trace_mismatch (35ms dry wood detent) & trace_path_cycle (40ms -6 dB quartz shift)
  if (id === 'trace_mismatch') {
    const j = jitter(rng, 18);
    tone(320 * j.f, t, 1.5, 22 * j.dec, 12, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.08 }, 190, 900);
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.16, pan: 0 };
  }
  if (id === 'trace_path_cycle') {
    const j = jitter(rng, 6);
    quartzPing(86, t, 1.5, 24, 16, 0.12, { bus: 'ui', wetSend: 0.10 });
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.12, pan: 0 };
  }

  // 6. claim_short_3_4 (2-note D5->A5 arpeggio, 45ms stagger + soft cedar settle)
  if (id === 'claim_short_3_4') {
    const j = jitter(rng, 6);
    quartzPing(74, t, 2, 110, 120, 0.24, { bus: 'gameplay', pan: -0.15, wetSend: 0.22 }); // D5
    quartzPing(81, t + 0.045, 2, 110, 120, 0.26, { bus: 'gameplay', pan: 0.15, wetSend: 0.22 }); // A5
    tone(185 * j.f, t, 2, 48, 30, 0.14 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.08 }, 140);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.28, pan: 0 };
  }

  // 7. claim_medium_5_6 (3-note D5->F#5->A5 + 165 Hz cedar body + sympathetic dulcimer pluck)
  if (id === 'claim_medium_5_6') {
    const j = jitter(rng, 6);
    [74, 78, 81].forEach((m, i) => {
      quartzPing(m, t + i * 0.042, 2, 150, 190, 0.23, { bus: 'gameplay', pan: (i - 1) * 0.22, wetSend: 0.24 });
    });
    tone(165 * j.f, t, 2, 68, 42, 0.20 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.10 }, 122);
    tone(midiToHz(62) * j.f, t + 0.02, 3, 160, 140, 0.13 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.18 }, null, 1800);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.30, pan: 0 };
  }

  // 8. claim_long_7_plus (4-note D5->F#5->A5->D6 cathedral shimmer + 135 Hz deep cedar thump, stereo ±0.40)
  if (id === 'claim_long_7_plus') {
    const j = jitter(rng, 5);
    const pans = [-0.40, -0.14, 0.14, 0.40];
    [74, 78, 81, 86].forEach((m, i) => {
      quartzPing(m, t + i * 0.038, 3, 180, 280, 0.22, { bus: 'gameplay', pan: pans[i], wetSend: 0.25 });
    });
    tone(135 * j.f, t, 3, 85, 60, 0.24 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.10 }, 88);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.32, pan: 0 };
  }

  // 9. claim_vein_2x (base claim + additive thermal-water upper harmonic ring 2.35 + 3.52 kHz)
  if (id === 'claim_vein_2x') {
    const j = jitter(rng, 5);
    quartzPing(74, t, 2, 130, 160, 0.22, { bus: 'gameplay', pan: -0.2, wetSend: 0.24 });
    quartzPing(81, t + 0.04, 2, 150, 180, 0.24, { bus: 'gameplay', pan: 0.2, wetSend: 0.24 });
    tone(2349.32 * j.f, t + 0.01, 8, 180, 240, 0.12 * j.g, 'sine', { bus: 'gameplay', pan: -0.3, wetSend: 0.24 });
    tone(3520.0 * j.f, t + 0.015, 8, 160, 220, 0.09 * j.g, 'sine', { bus: 'gameplay', pan: 0.3, wetSend: 0.24 });
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.30, pan: 0 };
  }

  // 10. claim_bridge_3x (t=0ms tension tick -> t=24ms cathedral D6+F#6+A6 triad + 135 Hz thump, stereo ±0.55)
  if (id === 'claim_bridge_3x') {
    const j = jitter(rng, 5);
    noiseHit(t, 1, 10, 8, 0.16 * j.g, 'bandpass', 2600 * j.flt, 2.5, { bus: 'gameplay', wetSend: 0.12 }, null, j.off);
    const hit = t + 0.024;
    quartzPing(86, hit, 8, 220, 340, 0.22, { bus: 'gameplay', pan: -0.55, wetSend: 0.26 }); // D6
    quartzPing(90, hit + 0.016, 8, 220, 340, 0.20, { bus: 'gameplay', pan: 0.0, wetSend: 0.26 }); // F#6
    quartzPing(93, hit + 0.032, 8, 220, 360, 0.22, { bus: 'gameplay', pan: 0.55, wetSend: 0.26 }); // A6
    tone(135 * j.f, hit, 3, 95, 75, 0.26 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.12 }, 84);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.34, pan: 0 };
  }

  // 11. claim_specimen_bonus (warm novaculite-quartz fifth 1480 + 2220 Hz, D-Major consonant)
  if (id === 'claim_specimen_bonus') {
    const j = jitter(rng, 4);
    const delay = Number(opts.staggerSec) || 0;
    const s = t + delay;
    tone(1479.98 * j.f, s, 5, 140 * j.dec, 320, 0.20 * j.g, 'sine', { bus: 'gameplay', pan: -0.25, wetSend: 0.26 }); // F#6
    tone(2217.46 * j.f, s + 0.018, 5, 140 * j.dec, 320, 0.17 * j.g, 'sine', { bus: 'gameplay', pan: 0.25, wetSend: 0.26 }); // C#7
    tone(midiToHz(74) * j.f, s, 6, 150, 260, 0.11 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.24 }, null, 2400); // D5 warmth
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.26, pan: 0 };
  }

  // 12. reject_too_short (mid-band cedar wood tap: 420-850 Hz body Q=2.0 + 760 Hz knock Q=2.2 + 240->175 Hz cedar resonance)
  if (id === 'reject_too_short') {
    const j = jitter(rng, 18);
    noiseHit(t, 1.5, 32 * j.dec, 20, 0.72 * j.g, 'bandpass', 560 * j.flt, 2.0, { bus: 'gameplay', wetSend: 0.08 }, 450 * j.flt, j.off);
    noiseHit(t, 1.0, 22 * j.dec, 14, 0.48 * j.g, 'bandpass', 760 * j.flt, 2.2, { bus: 'gameplay', wetSend: 0.08 }, null, j.off + 0.1);
    tone(240 * j.f, t, 1.5, 30 * j.dec, 20, 0.36 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.08 }, 175 * j.f, 920 * j.flt);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.36, pan: 0 };
  }

  // 13. reject_already_claimed (crisp 68ms descending double-quartz knock: 1120+2480 -> 980+2190 Hz)
  if (id === 'reject_already_claimed') {
    const j = jitter(rng, 12);
    const gap = KINEMATICS.REJECTION_DOUBLE_KNOCK_MS / 1000; // 0.068s (CD-WF4-10)
    tone(1120 * j.f, t, 1, 24 * j.dec, 18, 0.22 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.08 });
    tone(2480 * j.f, t, 1, 20 * j.dec, 14, 0.12 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.08 });
    tone(980 * j.f, t + gap, 1, 24 * j.dec, 18, 0.20 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.08 });
    tone(2190 * j.f, t + gap, 1, 20 * j.dec, 14, 0.10 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.08 });
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.24, pan: 0 };
  }

  // 14. reject_not_in_dict (damped 190->88 Hz shale thud LPF 520 Hz + 14ms 420-720 Hz Q=1.4 <=0.18 grit transient)
  if (id === 'reject_not_in_dict') {
    const j = jitter(rng, 18);
    tone(190 * j.f, t, 2, 52 * j.dec, 42, 0.28 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.08 }, 88 * j.f, 520 * j.flt);
    // Phone-audible matte-shale stone-grit transient (14ms, 420-720 Hz band centered ~560 Hz, Q=1.4, gain <= 0.18)
    noiseHit(t, 1.5, 12.5, 8, Math.min(0.18, 0.17 * j.g), 'bandpass', 560 * j.flt, 1.4, { bus: 'gameplay', wetSend: 0.08 }, null, j.off);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.28, pan: 0 };
  }

  // 15. sluice_veil_open (24ms matte-brass clasp 1850+4120 Hz -> 136ms slotted cedar slide 450->920 Hz BP)
  if (id === 'sluice_veil_open') {
    const j = jitter(rng, 14);
    tone(1850 * j.f, t, 1, 20 * j.dec, 12, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.10 });
    tone(4120 * j.f, t, 1, 14 * j.dec, 10, 0.08 * j.g, 'sine', { bus: 'ui', wetSend: 0.10 });
    if (!reduced) {
      noiseHit(t + 0.024, 14, 85 * j.dec, 40, 0.22 * j.g, 'bandpass', 450 * j.flt, 1.5, { bus: 'ui', wetSend: 0.12 }, 920 * j.flt, j.off);
      tone(220 * j.f, t + 0.152, 2, 24, 18, 0.14 * j.g, 'sine', { bus: 'ui', wetSend: 0.08 }, 165);
    }
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.22, pan: 0 };
  }

  // 16. sluice_veil_pause_shut (<= 55ms non-blocking cedar-latch shut click)
  if (id === 'sluice_veil_pause_shut') {
    const j = jitter(rng, 16);
    tone(260 * j.f, t, 1, 30 * j.dec, 19, 0.22 * j.g, 'triangle', { bus: 'ui', wetSend: 0.08 }, 150, 1200);
    tone(1420 * j.f, t, 1, 18 * j.dec, 12, 0.11 * j.g, 'sine', { bus: 'ui', wetSend: 0.08 });
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.22, pan: 0 };
  }

  if (id === 'veil_resume_open') {
    const j = jitter(rng, 14);
    noiseHit(t, 4, 24 * j.dec, 16, 0.16 * j.g, 'bandpass', 580 * j.flt, 1.5, { bus: 'ui', wetSend: 0.10 }, 960, j.off);
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.16, pan: 0 };
  }

  // 17. tray_tumble (3-phase physical wooden-tray letter-cube shaker rattle, contact-locked cascade touchdowns,
  //     real diminishing pocket rebounds & optional Quartz Vein shimmer; 0 B samples, deterministic, cancelTumble-safe)
  if (id === 'tray_tumble') {
    const j = jitter(rng, 12);
    if (reduced) {
      // Reduced motion: brief gentle wooden tray settle click + soft cube seat (no vigorous rattle)
      tone(235 * j.f, t, 1.5, 22, 16, 0.14 * j.g, 'triangle', { bus: 'gameplay', pan: -0.1, wetSend: 0.08 }, 155, 850);
      noiseHit(t + 0.012, 1, 16, 12, 0.14 * j.g, 'bandpass', 1850 * j.flt, 2.8, { bus: 'gameplay', pan: 0.08, wetSend: 0.08 }, null, j.off);
      noiseHit(t + 0.042, 1, 14, 10, 0.10 * j.g, 'bandpass', 2600 * j.flt, 3.4, { bus: 'gameplay', pan: -0.05, wetSend: 0.06 }, null, j.off + 0.2);
      return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.16, pan: 0, firstLandingMs: 0, maxLandingMs: 50, veinChimeDelayMs: 0, primaryContacts: [], reboundContacts: [] };
    }

    const rot = ((Math.floor(Number(opts.rotation) || 0) % 4) + 4) % 4;
    const gridSize = opts.gridSize === 5 ? 5 : 4;
    const denom = Math.max(1, gridSize - 1);
    const resolveContactPan = (entry, fallbackIdx, fallbackLen, maxPan) => {
      if (entry && Number.isFinite(entry.normX) && Number.isFinite(entry.normY)) {
        return computeTumbleContactPan(entry.normX, entry.normY, rot, maxPan);
      }
      if (entry && Number.isInteger(entry.row) && Number.isInteger(entry.col)) {
        const nx = (entry.col / denom) * 2 - 1;
        const ny = (entry.row / denom) * 2 - 1;
        return computeTumbleContactPan(nx, ny, rot, maxPan);
      }
      if (entry && Number.isInteger(entry.cellIndex) && entry.cellIndex >= 0) {
        const r = Math.floor(entry.cellIndex / gridSize);
        const c = entry.cellIndex % gridSize;
        return computeTumbleContactPan((c / denom) * 2 - 1, (r / denom) * 2 - 1, rot, maxPan);
      }
      if (entry && Number.isFinite(entry.pan)) {
        return Math.max(-maxPan, Math.min(maxPan, entry.pan));
      }
      return ((fallbackIdx / Math.max(1, fallbackLen - 1)) * 2 - 1) * maxPan;
    };

    let primaryList;
    if (Array.isArray(opts.primaryContacts) && opts.primaryContacts.length) {
      const sorted = opts.primaryContacts
        .filter((c) => c && Number.isFinite(c.timeMs) && c.timeMs >= 0)
        .sort((a, b) => a.timeMs - b.timeMs);
      const capped = selectEndpointPreservingSpan(sorted, AUDIO.maxTumbleClatterVoices);
      primaryList = capped.map((c, idx) => ({
        timeMs: Math.max(0, Number(c.timeMs) || 0),
        cellIndex: Number.isInteger(c.cellIndex) ? c.cellIndex : idx,
        energy: Math.max(0.48, Math.min(1.0, Number(c.energy) || 0.85)),
        pan: resolveContactPan(c, idx, capped.length, 0.44),
      }));
    } else {
      const rawSorted = (Array.isArray(opts.landingTimestampsMs) && opts.landingTimestampsMs.length
        ? opts.landingTimestampsMs
        : [332, 358, 384, 410, 436, 462, 488, 512]
      ).map((v) => Math.max(0, Number(v) || 0)).sort((a, b) => a - b);
      const cappedTs = selectEndpointPreservingSpan(rawSorted, AUDIO.maxTumbleClatterVoices);
      primaryList = cappedTs.map((ms, idx) => ({
        timeMs: ms,
        cellIndex: idx,
        energy: Math.max(0.55, Math.min(1.0, 0.82 + 0.18 * (1 - idx / Math.max(1, cappedTs.length)))),
        pan: resolveContactPan(null, idx, cappedTs.length, 0.38),
      }));
    }

    const firstLandingMs = primaryList[0]?.timeMs || 0;
    const maxLandingMs = primaryList[primaryList.length - 1]?.timeMs || 0;
    const tumbleRng = createRng(deriveSeed(opts.seed ?? 20261204, 'tray_shaker', primaryList.length, Math.round(maxLandingMs)));

    const cubeClack = (atSec, energy, panVal) => {
      const cj = jitter(tumbleRng, 22, 0.12, 0.16, 0.14);
      const hiFreq = (2400 + tumbleRng.next() * 2400) * cj.flt; // hard acrylic/quartz click 2.4–4.8 kHz
      const bodyFreq = (1150 + tumbleRng.next() * 1150) * cj.flt; // dense cube body mode 1.15–2.3 kHz
      noiseHit(atSec, 0.8, (4.2 + tumbleRng.next() * 4.5) * cj.dec, 5.5, 0.56 * energy * cj.g, 'bandpass', hiFreq, 2.4 + tumbleRng.next() * 1.4, { bus: 'gameplay', pan: panVal, wetSend: 0.08 }, null, cj.off);
      noiseHit(atSec, 0.8, (8.0 + tumbleRng.next() * 8.5) * cj.dec, 9.0, 0.44 * energy * cj.g, 'bandpass', bodyFreq, 4.2 + tumbleRng.next() * 2.2, { bus: 'gameplay', pan: panVal, wetSend: 0.09 }, null, (cj.off + 0.37) % 1.4);
    };

    const cedarKnock = (atSec, energy, panVal) => {
      const wj = jitter(tumbleRng, 18, 0.10, 0.15, 0.12);
      const cavityHz = (195 + tumbleRng.next() * 58) * wj.f;
      const slapHz = (480 + tumbleRng.next() * 340) * wj.flt;
      tone(cavityHz, atSec, 1.2, (24 + tumbleRng.next() * 14) * wj.dec, 20, 0.24 * energy * wj.g, 'triangle', { bus: 'gameplay', pan: panVal, wetSend: 0.10 }, cavityHz * 0.68, 860);
      noiseHit(atSec, 1.0, (16 + tumbleRng.next() * 12) * wj.dec, 16, 0.52 * energy * wj.g, 'bandpass', slapHz, 2.8 + tumbleRng.next() * 1.1, { bus: 'gameplay', pan: panVal, wetSend: 0.11 }, null, wj.off);
    };

    // Phase 1: Covered wooden tray double-shake rattle strictly before first touchdown (0 .. firstLandingMs - 30 ms)
    const shakeSpanMs = Math.max(0, firstLandingMs - 30);
    if (shakeSpanMs >= 90) {
      const stroke1End = shakeSpanMs * 0.46;
      const stroke2Start = shakeSpanMs * 0.52;
      const stroke2End = shakeSpanMs * 0.94;
      const strokeDefs = [
        { startMs: 8, endMs: stroke1End, panStart: -0.46, panEnd: 0.32, count: 7, energy: 0.88 },
        { startMs: stroke2Start, endMs: stroke2End, panStart: 0.48, panEnd: -0.34, count: 8, energy: 0.96 },
      ];
      for (let sIdx = 0; sIdx < strokeDefs.length; sIdx++) {
        const st = strokeDefs[sIdx];
        const knockMs = st.startMs + (st.endMs - st.startMs) * 0.34;
        cedarKnock(t + knockMs / 1000, st.energy * 0.92, st.panStart * 0.85);
        if (st.endMs - st.startMs > 85) {
          cedarKnock(t + (st.endMs - 14) / 1000, st.energy * 0.72, st.panEnd * 0.8);
        }
        for (let k = 0; k < st.count; k++) {
          const frac = k / Math.max(1, st.count - 1);
          const jitterMs = (tumbleRng.next() - 0.5) * 14;
          const hitMs = Math.max(st.startMs, Math.min(st.endMs, st.startMs + frac * (st.endMs - st.startMs) + jitterMs));
          const envShape = 0.58 + 0.42 * Math.sin(frac * Math.PI);
          const hitPan = st.panStart + (st.panEnd - st.panStart) * frac;
          cubeClack(t + hitMs / 1000, st.energy * envShape, hitPan);
        }
      }
      // Subtle wood-on-wood tray slide whisper as lid lifts into cascade
      noiseHit(t + (shakeSpanMs * 0.82) / 1000, 10, 48, 28, 0.08, 'bandpass', 620, 1.8, { bus: 'gameplay', pan: 0, wetSend: 0.08 }, 980, tumbleRng.next());
    }

    // Phase 2: Primary cascade touchdowns bound directly to supported contact groups (<=8 incl. first & last, position-panned)
    for (let i = 0; i < primaryList.length; i++) {
      const c = primaryList[i];
      const at = t + c.timeMs / 1000;
      cedarKnock(at, c.energy * 0.86, c.pan);
      cubeClack(at + 0.002, c.energy * 0.95, c.pan);
    }

    // Phase 3: Secondary diminishing pocket rebounds strictly at real return timestamps (W4-S5-07 / W6-S5-04)
    let reboundList = [];
    if (Array.isArray(opts.reboundContacts) && opts.reboundContacts.length) {
      const sortedR = opts.reboundContacts
        .filter((r) => r && Number.isFinite(r.timeMs) && r.timeMs >= firstLandingMs)
        .sort((a, b) => a.timeMs - b.timeMs);
      const cappedR = selectEndpointPreservingSpan(sortedR, 6);
      reboundList = cappedR.map((r, idx) => ({
        timeMs: Math.max(firstLandingMs, Number(r.timeMs) || firstLandingMs),
        cellIndex: Number.isInteger(r.cellIndex) ? r.cellIndex : idx,
        energy: Math.max(0.20, Math.min(0.52, Number(r.energy) || Math.max(0.20, 0.48 - idx * 0.055))),
        pan: resolveContactPan(r, idx, cappedR.length, 0.36),
      }));
    } else if (Array.isArray(opts.bounce2TimestampsMs) && opts.bounce2TimestampsMs.length) {
      const sortedB2 = opts.bounce2TimestampsMs
        .filter((v) => Number.isFinite(v) && v >= firstLandingMs)
        .sort((a, b) => a - b);
      const cappedB2 = selectEndpointPreservingSpan(sortedB2, 6);
      reboundList = cappedB2.map((ms, idx) => ({
        timeMs: ms,
        cellIndex: idx,
        energy: Math.max(0.20, 0.48 - idx * 0.055),
        pan: resolveContactPan(null, idx, cappedB2.length, 0.30),
      }));
    } else {
      // Legacy fallback when caller supplies only bare landingTimestampsMs: anchor strictly AFTER maxLandingMs
      const fallbackSteps = Math.min(4, primaryList.length);
      for (let i = 0; i < fallbackSteps; i++) {
        const src = primaryList[Math.min(primaryList.length - 1, Math.round((i * (primaryList.length - 1)) / Math.max(1, fallbackSteps - 1)))];
        reboundList.push({
          timeMs: maxLandingMs + 56 + i * 22,
          cellIndex: src.cellIndex,
          energy: Math.max(0.20, 0.44 - i * 0.065),
          pan: src.pan * 0.85,
        });
      }
    }

    for (let i = 0; i < reboundList.length; i++) {
      const r = reboundList[i];
      const at = t + r.timeMs / 1000;
      cubeClack(at, r.energy, r.pan);
      if (i >= reboundList.length - 2) {
        noiseHit(at + 0.004, 1, 11, 9, 0.09 * r.energy, 'bandpass', 680 + i * 45, 3.4, { bus: 'gameplay', pan: r.pan, wetSend: 0.06 }, null, tumbleRng.next());
      }
    }

    const earliestReboundMs = reboundList.length ? reboundList[0].timeMs : maxLandingMs;
    const isClassic = opts.ruleset === 'classic';
    const veinChimeDelayMs = isClassic ? 0 : maxLandingMs + 60;
    if (!isClassic) {
      quartzPing(98, t + veinChimeDelayMs / 1000, 4, 95, 90, 0.09, { bus: 'gameplay', wetSend: 0.20 });
    }
    return {
      bus: 'sfxGameplayBus',
      pitchRatio: j.f,
      gain: 0.24,
      pan: 0,
      firstLandingMs,
      maxLandingMs,
      earliestReboundMs,
      veinChimeDelayMs,
      primaryContacts: primaryList,
      reboundContacts: reboundList,
    };
  }

  // W6-S5-04: Crisp 30ms cedar-settle click played when skipping an active tumble
  if (id === 'tumble_settle_click') {
    const j = jitter(rng, 14);
    tone(240 * j.f, t, 1, 18 * j.dec, 11, 0.14 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.08 }, 165, 950);
    noiseHit(t, 1, 12 * j.dec, 8, 0.10 * j.g, 'bandpass', 1450 * j.flt, 2.2, { bus: 'gameplay', wetSend: 0.08 }, null, j.off);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.14, pan: 0 };
  }

  // 18. tray_rotate (110ms dry cedar pivot slide 260-580 Hz + 145ms matte-brass compass detent 2.1 kHz)
  if (id === 'tray_rotate') {
    const j = jitter(rng, 14);
    const phase = opts.phase === 'slide' || opts.phase === 'detent'
      ? opts.phase
      : (target.raw === 'tray_rotate_detent' ? 'detent' : 'full');
    if (!reduced && phase !== 'detent') {
      noiseHit(t, 10, 65 * j.dec, 30, 0.20 * j.g, 'bandpass', 260 * j.flt, 1.4, { bus: 'ui', wetSend: 0.10 }, 580 * j.flt, j.off);
    }
    if (phase !== 'slide') {
      const detAt = t + (reduced || phase === 'detent' ? 0 : 0.145);
      tone(2100 * j.f, detAt, 1, 18 * j.dec, 12, 0.18 * j.g, 'triangle', { bus: 'ui', wetSend: 0.10 });
    }
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: phase === 'detent' ? 0.18 : 0.20, pan: 0, phase };
  }

  // 19. assay_rank_up (+180ms 6-tier ascending brass-and-quartz 2-note D-Major lift)
  if (id === 'assay_rank_up') {
    const j = jitter(rng, 4);
    const tier = Math.max(0, Math.min(5, Math.floor(Number(opts.tier) || 0)));
    const pairs = [[74, 78], [76, 81], [78, 83], [81, 86], [83, 88], [86, 93]];
    const [m1, m2] = pairs[tier];
    const s = t + (Number(opts.staggerSec) || 0);
    quartzPing(m1, s, 4, 120, 180, 0.20, { bus: 'gameplay', pan: -0.2, wetSend: 0.24 });
    quartzPing(m2, s + 0.075, 4, 140, 220, 0.24, { bus: 'gameplay', pan: 0.2, wetSend: 0.26 });
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.24, pan: 0 };
  }

  // 20. last_light_entry (warm dusk brass fifth D4+A4)
  if (id === 'last_light_entry') {
    const j = jitter(rng, 6);
    tone(midiToHz(62) * j.f, t, 10, 160 * j.dec, 240, 0.22 * j.g, 'triangle', { bus: 'gameplay', pan: -0.18, wetSend: 0.22 }, null, 1800);
    tone(midiToHz(69) * j.f, t + 0.015, 10, 160 * j.dec, 240, 0.20 * j.g, 'triangle', { bus: 'gameplay', pan: 0.18, wetSend: 0.22 }, null, 1800);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.24, pan: 0 };
  }

  // 21. last_light_escapement (<= 15s cedar-damped matte-brass pocket-watch escapement tick, ERR-07 exclusive)
  if (id === 'last_light_escapement') {
    const j = jitter(rng, 10);
    const scale = reduced ? 0.708 : 1.0; // -3 dB under reduced motion
    const att = reduced ? 4 : 1.5;
    tone(620 * j.f, t, att, 22 * j.dec, 15, 0.22 * scale * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.10 }, 480);
    tone(1850 * j.f, t, att, 14 * j.dec, 10, 0.12 * scale * j.g, 'sine', { bus: 'gameplay', wetSend: 0.10 });
    if (opts.finalFive) {
      tone(680 * j.f, t + 0.095, att, 16 * j.dec, 12, 0.13 * scale * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.10 });
    }
    return {
      bus: 'sfxGameplayBus',
      pitchRatio: j.f,
      gain: 0.22 * scale,
      pan: 0,
      sec: Number.isFinite(opts.sec) ? opts.sec : null,
      finalFive: Boolean(opts.finalFive),
    };
  }

  // 22. round_end_resolve (0:00.0 resonant cedar knock + warm resolving D-Major chord, +120ms if autoBanked)
  if (id === 'round_end_resolve') {
    const j = jitter(rng, 6);
    const s = t + (opts.autoBanked ? 0.12 : 0);
    tone(165 * j.f, s, 3, 120, 90, 0.25 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.14 }, 110);
    [74, 78, 81, 86].forEach((m, i) => {
      quartzPing(m, s + 0.02 + i * 0.028, 4, 210, 380, 0.18, { bus: 'gameplay', pan: (i - 1.5) * 0.22, wetSend: 0.24 });
    });
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.28, pan: 0 };
  }

  // 23. rival_claim_pip (quiet peripheral dry wooden tally notch, 1.2 kHz BP, LPF 2.2 kHz, dynamic pan)
  if (id === 'rival_claim_pip') {
    const j = jitter(rng, 16);
    noiseHit(t, 1.5, 15 * j.dec, 10, 0.95 * j.g, 'bandpass', 1200 * j.flt, 2.4, { bus: 'ui', pan, wetSend: 0.08 }, null, j.off);
    tone(540 * j.f, t, 1.5, 18 * j.dec, 12, 0.18 * j.g, 'triangle', { bus: 'ui', pan, wetSend: 0.08 }, 420, 2200);
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.20, pan };
  }

  // 24. nk07_crystal_chime (5-note D-Major quartz arpeggio D5-F#5-A5-C#6-D6)
  if (id === 'nk07_crystal_chime') {
    const j = jitter(rng, 4);
    NK07_ARPEGGIO_MIDI.forEach((m, i) => {
      quartzPing(m, t + i * 0.062, 5, 140, 260, 0.20, { bus: 'ui', pan: (i - 2) * 0.16, wetSend: 0.26 });
    });
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.24, pan: 0 };
  }

  // ── Extra UI, Ceremony, Slider Audition & Milestone Cues ───────────────────
  if (id === 'beat1b_strike_tick') {
    const j = jitter(rng, 18);
    noiseHit(t, 1, 16 * j.dec, 10, 0.18 * j.g, 'bandpass', 1650 * j.flt, 2.0, { bus: 'beat1b', wetSend: 0.08 }, null, j.off);
    tone(420 * j.f, t, 1, 14 * j.dec, 10, 0.12 * j.g, 'triangle', { bus: 'beat1b', wetSend: 0.08 }, 310);
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.18, pan: 0 };
  }

  if (id === 'specimen_card_flip') {
    const j = jitter(rng, 14);
    noiseHit(t, 6, 48 * j.dec, 35, 0.18 * j.g, 'bandpass', 950 * j.flt, 1.2, { bus: 'ui', wetSend: 0.10 }, 1800, j.off);
    tone(240 * j.f, t + 0.045, 2, 24, 18, 0.12 * j.g, 'sine', { bus: 'ui', wetSend: 0.08 }, 180);
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.18, pan: 0 };
  }

  if (id === 'assay_outcome_win') {
    const j = jitter(rng, 4);
    [74, 78, 81].forEach((m, i) => quartzPing(m, t + i * 0.055, 4, 160, 240, 0.20, { bus: 'ui', pan: (i - 1) * 0.22, wetSend: 0.22 }));
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.22, pan: 0 };
  }

  if (id === 'assay_outcome_loss') {
    const j = jitter(rng, 4);
    [71, 78, 74].forEach((m, i) => quartzPing(m, t + i * 0.07, 5, 160, 240, 0.16, { bus: 'ui', pan: (i - 1) * 0.18, wetSend: 0.20 }));
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.18, pan: 0 };
  }

  if (id === 'assay_path_ripple') {
    const j = jitter(rng, 6);
    quartzPing(74, t, 2, 65, 70, 0.10, { bus: 'ui', pan: -0.15, wetSend: 0.14 });
    quartzPing(81, t + 0.045, 2, 75, 80, 0.10, { bus: 'ui', pan: 0.15, wetSend: 0.14 });
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.10, pan: 0 };
  }

  if (id === 'midway_milestone') {
    const j = jitter(rng, 6);
    tone(440 * j.f, t, 8, 120 * j.dec, 180, 0.16 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.18 }, null, 1600);
    tone(880 * j.f, t, 8, 90 * j.dec, 140, 0.09 * j.g, 'sine', { bus: 'gameplay', wetSend: 0.18 }, null, 1600);
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.18, pan: 0 };
  }

  if (id === 'relaxed_milestone') {
    const j = jitter(rng, 4);
    [62, 69, 74].forEach((m, i) => tone(midiToHz(m) * j.f, t + i * 0.035, 8, 150, 220, 0.15 * j.g, 'triangle', { bus: 'gameplay', wetSend: 0.22 }, null, 2000));
    return {
      bus: 'sfxGameplayBus',
      pitchRatio: j.f,
      gain: 0.18,
      pan: 0,
      harvestPct: Number.isFinite(opts.harvestPct) ? opts.harvestPct : null,
      isComplete: Boolean(opts.isComplete),
    };
  }

  if (id === 'relaxed_glint') {
    const j = jitter(rng, 4);
    quartzPing(90, t, 4, 110, 140, 0.16, { bus: 'gameplay', wetSend: 0.22 });
    quartzPing(93, t + 0.05, 4, 120, 160, 0.14, { bus: 'gameplay', wetSend: 0.22 });
    return { bus: 'sfxGameplayBus', pitchRatio: j.f, gain: 0.16, pan: 0 };
  }

  if (id === 'nk03_rival_preview') {
    const j = jitter(rng, 6);
    const rv = opts.rivalId || 'boone';
    if (rv === 'mercer') {
      // ERR-07: Mercer's 2-note NK-03 preview keeps matte-brass flavor without Act 1-2 music escapement
      tone(midiToHz(57) * j.f, t, 4, 110, 120, 0.18 * j.g, 'triangle', { bus: 'ui', wetSend: 0.14 }, null, 1400);
      tone(midiToHz(64) * j.f, t + 0.085, 3, 120, 140, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.14 }, null, 1900);
      tone(1850 * j.f, t + 0.085, 2, 24, 18, 0.08 * j.g, 'sine', { bus: 'ui', wetSend: 0.12 });
    } else if (rv === 'vance') {
      tone(midiToHz(69) * j.f, t, 2, 70, 60, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.12 }, null, 1800);
      tone(midiToHz(74) * j.f, t + 0.075, 2, 80, 70, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.12 }, null, 2000);
    } else if (rv === 'holloway') {
      quartzPing(78, t, 3, 90, 100, 0.16, { bus: 'ui', wetSend: 0.16 });
      quartzPing(81, t + 0.07, 3, 100, 120, 0.16, { bus: 'ui', wetSend: 0.16 });
    } else {
      tone(midiToHz(62) * j.f, t, 4, 100, 120, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.14 }, null, 1600);
      tone(midiToHz(69) * j.f, t + 0.09, 4, 110, 130, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.14 }, null, 1600);
    }
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.18, pan: 0 };
  }

  if (id === 'nk06_classic_toggle' || id === 's06_classic_toggle') {
    const j = jitter(rng, 14);
    tone(310 * j.f, t, 1, 24 * j.dec, 14, 0.16 * j.g, 'triangle', { bus: 'ui', wetSend: 0.08 }, 240);
    tone(1180 * j.f, t, 1, 16 * j.dec, 10, 0.10 * j.g, 'sine', { bus: 'ui', wetSend: 0.08 });
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.16, pan: 0 };
  }

  if (id === 'audition_sfx_slider') {
    // ERR-07: <= 300ms clear quartz tap audition
    const pr = quartzPing(86, t, 2, 110, 110, 0.22, { bus: 'gameplay', wetSend: 0.16 });
    return { bus: 'sfxGameplayBus', pitchRatio: pr, gain: 0.22, pan: 0 };
  }

  if (id === 'audition_music_slider') {
    // ERR-07: <= 300ms warm D-Major dulcimer triad audition (works even while paused in S08)
    const j = jitter(rng, 4);
    const audTrack = (opts.voiceEnvs || opts.voiceSources || opts.voiceBounds)
      ? { envs: opts.voiceEnvs, sources: opts.voiceSources, bounds: opts.voiceBounds }
      : null;
    [62, 66, 69].forEach((m, i) => {
      playMusicVoice(ctx, graph, 'dulcimer', t + i * 0.025, m, 0.22, 0.20 * j.g, (i - 1) * 0.18, audTrack);
    });
    return { bus: 'musicBus', pitchRatio: j.f, gain: 0.20, pan: 0 };
  }

  if (id === 'audition_ambience_slider') {
    // <= 260ms soft Ouachita pine-breeze & creek shimmer audition on ambienceBus (works while paused)
    const j = jitter(rng, 8);
    noiseHit(t, 28, 120, 100, 0.92 * j.g, 'bandpass', 420 * j.flt, 1.3, { bus: 'ambience', pan: -0.18 }, 540 * j.flt, j.off);
    noiseHit(t + 0.02, 24, 110, 90, 0.65 * j.g, 'bandpass', 620 * j.flt, 1.6, { bus: 'ambience', pan: 0.18 }, 480 * j.flt, (j.off + 0.4) % 1.4);
    return { bus: 'ambienceBus', pitchRatio: j.f, gain: 0.22, pan: 0 };
  }

  if (id === 'ui_focus_brush') {
    const j = jitter(rng, 18);
    noiseHit(t, 1, 10 * j.dec, 6, 0.07 * j.g, 'bandpass', 650 * j.flt, 1.8, { bus: 'ui', wetSend: 0.04 }, null, j.off);
    return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.07, pan: 0 };
  }

  // Default fallback / ui_click: Cedar-Quartz-Brass peg detent
  const j = jitter(rng, 16);
  tone(480 * j.f, t, 1, 18 * j.dec, 10, 0.13 * j.g, 'triangle', { bus: 'ui', wetSend: 0.08 }, 340);
  tone(1600 * j.f, t, 1, 12 * j.dec, 8, 0.07 * j.g, 'sine', { bus: 'ui', wetSend: 0.08 });
  return { bus: 'sfxUiBus', pitchRatio: j.f, gain: 0.13, pan: 0 };
}

// ── OfflineAudioContext Renderer & 16-bit Stereo WAV Encoder ─────────────────
function encodeStereoWavBase64(L, R, sampleRate) {
  const n = L.length;
  const bytes = new Uint8Array(44 + n * 4);
  const v = new DataView(bytes.buffer);
  const str = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, L[i]));
    const r = Math.max(-1, Math.min(1, R[i]));
    v.setInt16(44 + i * 4, Math.round(l * 32767), true);
    v.setInt16(46 + i * 4, Math.round(r * 32767), true);
  }
  if (typeof btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x4000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x4000));
    }
    return btoa(bin);
  }
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  return null;
}

export function measureStereoBuffer(L, R, sampleRate) {
  const n = L.length;
  let peak = 0;
  let clippedSamples = 0;
  let midSq = 0;
  let sideSq = 0;
  let runSilence = 0;
  let longestSilence = 0;
  const secs = [];
  for (let s = 0; s * sampleRate < n; s++) {
    const start = s * sampleRate;
    const end = Math.min(n, start + sampleRate);
    let e = 0;
    for (let i = start; i < end; i++) {
      const l = L[i];
      const r = R[i];
      const p = Math.max(Math.abs(l), Math.abs(r));
      if (p > peak) peak = p;
      if (p >= 0.999) clippedSamples++;
      const m = (l + r) * 0.5;
      const d = (l - r) * 0.5;
      e += m * m;
      sideSq += d * d;
    }
    midSq += e;
    const secRms = Math.sqrt(e / Math.max(1, end - start));
    secs.push(Number(secRms.toFixed(5)));
    if (secRms < 0.001) {
      runSilence++;
      if (runSilence > longestSilence) longestSilence = runSilence;
    } else {
      runSilence = 0;
    }
  }
  const rms = Math.sqrt(midSq / Math.max(1, n));
  const toDb = (x) => Number((20 * Math.log10(Math.max(x, 1e-9))).toFixed(1));
  return {
    peak: Number(peak.toFixed(4)),
    clippedSamples,
    rms: Number(rms.toFixed(4)),
    peakDb: toDb(peak),
    rmsDb: toDb(rms),
    longestSilence,
    stereo: Number((Math.sqrt(sideSq / Math.max(1, n)) / Math.max(rms, 1e-6)).toFixed(3)),
    secs,
  };
}

export async function renderAudioOffline(name, seconds = 2.0, wantWav = false, opts = {}) {
  const durSec = Math.max(0.25, Math.min(120, Number(seconds) || 2.0));
  const sr = Math.max(8000, Number(opts.sampleRate) || AUDIO.sampleRate);
  const OC = opts.OfflineAudioContext
    || (typeof globalThis !== 'undefined' && (globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext));

  const target = resolveAudioTarget(name);
  const seed = Number.isFinite(Number(opts.seed)) ? Number(opts.seed) : 1;
  const mergedOpts = {
    sfxVolume: clamp01(opts.sfxVolume, AUDIO.defaultSfxVolume),
    musicVolume: clamp01(opts.musicVolume, AUDIO.defaultMusicVolume),
    ambienceVolume: clamp01(opts.ambienceVolume ?? opts.musicVolume, AUDIO.defaultAmbienceVolume),
    masterVolume: clamp01(opts.masterVolume, 1.0),
    muted: Boolean(opts.muted),
    seed,
    rivalId: opts.rivalId || (name === 'STATE_RIVAL_BOONE_HOLLOWAY' ? 'holloway' : name === 'STATE_RIVAL_VANCE_MERCER' ? 'mercer' : null),
    ruleset: opts.ruleset === 'classic' ? 'classic' : 'quartz',
    motionProfile: opts.motionProfile === 'reduced' ? 'reduced' : 'full',
  };

  if (typeof OC !== 'function') {
    return {
      ok: false,
      reason: 'offline_audio_context_unavailable',
      name: String(name || ''),
      resolvedName: target.id,
      seconds: durSec,
      peak: 0,
      rms: 0,
      peakDb: -180,
      rmsDb: -180,
      longestSilence: Math.ceil(durSec),
      stereo: 0,
      wav: null,
      built: { formBars: 0, distinctBars: 0, pitches: 0, notes: 0 },
      opts: mergedOpts,
    };
  }

  const oc = new OC(2, Math.ceil(sr * durSec), sr);
  const graph = createAudioGraph(oc, mergedOpts);
  const rng = createRng(deriveSeed(seed, target.id));
  const modalRef = { idx: -1 };
  let built = { formBars: 0, distinctBars: 0, pitches: 0, notes: 0 };

  const cutAtSec = Number.isFinite(Number(opts.cutAtSec)) && Number(opts.cutAtSec) > 0 && Number(opts.cutAtSec) < durSec
    ? Number(opts.cutAtSec)
    : null;
  const cutFadeSec = Math.max(0.004, Math.min(AUDIO.suspendRampMs / 1000, Number(opts.cutFadeSec) || 0.009));
  const offlineVoices = [];
  const offlineAmbNodes = [];
  const genPlain = cutAtSec !== null ? makeGain(oc, 1.0, graph.buses.music) : null;
  const genString = cutAtSec !== null ? makeGain(oc, 1.0, graph.buses.musicString) : null;
  const genAmb = cutAtSec !== null ? makeGain(oc, 1.0, graph.buses.ambience) : null;
  const offlineTracker = cutAtSec !== null
    ? { voices: offlineVoices, playGen: 1, plainDest: genPlain, stringDest: genString }
    : null;

  if (target.kind === 'mix') {
    if (target.id === 'mix:act3-bridge-specimen') {
      const cfg = getMusicScoreConfig('STATE_LAST_LIGHT', mergedOpts);
      const bars = Math.max(1, Math.ceil(durSec / ((60 / cfg.bpm) * 4)) + 1);
      built = scheduleMusicRange(oc, graph, 0, bars, 'STATE_LAST_LIGHT', { ...mergedOpts, rng, maxEndTime: durSec, musicTracker: offlineTracker });
      offlineAmbNodes.push(...createAmbienceNodes(oc, graph, 'active_sluice', 0, Math.min(0.4, durSec), rng, genAmb));
      playCueOnGraph(oc, graph, 'claim_bridge_3x', 0.05, mergedOpts, rng, modalRef);
      playCueOnGraph(oc, graph, 'claim_specimen_bonus', 0.145, mergedOpts, rng, modalRef);
      playCueOnGraph(oc, graph, 'assay_rank_up', 0.23, { ...mergedOpts, tier: 5 }, rng, modalRef);
      playCueOnGraph(oc, graph, 'last_light_escapement', 0.08, { ...mergedOpts, finalFive: true }, rng, modalRef);
      if (durSec > 1.15) playCueOnGraph(oc, graph, 'last_light_escapement', 1.08, { ...mergedOpts, finalFive: true }, rng, modalRef);
      playCueOnGraph(oc, graph, 'trace_step_vein', 0.42, { ...mergedOpts, step: 6, pan: -0.32 }, rng, modalRef);
      playCueOnGraph(oc, graph, 'trace_bridge_lock', 0.52, mergedOpts, rng, modalRef);
    } else if (target.id === 'mix:act3-rival-strikethrough') {
      const cfg = getMusicScoreConfig('STATE_LAST_LIGHT', { ...mergedOpts, rivalId: mergedOpts.rivalId || 'mercer' });
      const bars = Math.max(1, Math.ceil(durSec / ((60 / cfg.bpm) * 4)) + 1);
      built = scheduleMusicRange(oc, graph, 0, bars, 'STATE_LAST_LIGHT', { ...mergedOpts, rivalId: mergedOpts.rivalId || 'mercer', rng, maxEndTime: durSec, musicTracker: offlineTracker });
      offlineAmbNodes.push(...createAmbienceNodes(oc, graph, 'assay_porch', 0, durSec, rng, genAmb));
      playCueOnGraph(oc, graph, 'round_end_resolve', 0.02, mergedOpts, rng, modalRef);
      playCueOnGraph(oc, graph, 'rival_claim_pip', 0.06, { ...mergedOpts, pan: 0.55 }, rng, modalRef);
      for (let i = 0; i < AUDIO.beat1BMaxAudioTicks; i++) {
        const at = 0.12 + i * (AUDIO.beat1BAudioMinIntervalMs / 1000 + 0.004);
        if (at >= durSec - 0.08) break;
        playCueOnGraph(oc, graph, 'beat1b_strike_tick', at, mergedOpts, rng, modalRef);
      }
      if (durSec > 0.45) playCueOnGraph(oc, graph, 'specimen_card_flip', 0.35, mergedOpts, rng, modalRef);
      if (durSec > 1.05) playCueOnGraph(oc, graph, 'assay_outcome_win', 0.98, mergedOpts, rng, modalRef);
    } else if (target.id === 'mix:act3-stacked-showdown') {
      // W6-S6-06: Worst-case stacked live showdown stress mix (rapid overlapping claims + 3x bridge +
      // specimen + rank-up + escapement + rival showdown + Beat 1B + music + ambience)
      const cfg = getMusicScoreConfig('STATE_LAST_LIGHT', { ...mergedOpts, rivalId: mergedOpts.rivalId || 'mercer' });
      const bars = Math.max(1, Math.ceil(durSec / ((60 / cfg.bpm) * 4)) + 1);
      built = scheduleMusicRange(oc, graph, 0, bars, 'STATE_LAST_LIGHT', { ...mergedOpts, rivalId: mergedOpts.rivalId || 'mercer', rng, maxEndTime: durSec, musicTracker: offlineTracker });
      offlineAmbNodes.push(...createAmbienceNodes(oc, graph, 'active_sluice', 0, Math.min(0.6, durSec), rng, genAmb));
      offlineAmbNodes.push(...createAmbienceNodes(oc, graph, 'assay_porch', 0, durSec, rng, genAmb));
      playCueOnGraph(oc, graph, 'claim_vein_2x', 0.04, mergedOpts, rng, modalRef);
      playCueOnGraph(oc, graph, 'claim_specimen_bonus', 0.055, mergedOpts, rng, modalRef);
      playCueOnGraph(oc, graph, 'claim_bridge_3x', 0.06, mergedOpts, rng, modalRef);
      playCueOnGraph(oc, graph, 'assay_rank_up', 0.085, { ...mergedOpts, tier: 5 }, rng, modalRef);
      playCueOnGraph(oc, graph, 'last_light_escapement', 0.07, { ...mergedOpts, finalFive: true }, rng, modalRef);
      playCueOnGraph(oc, graph, 'rival_claim_pip', 0.08, { ...mergedOpts, pan: 0.55 }, rng, modalRef);
      playCueOnGraph(oc, graph, 'round_end_resolve', 0.095, mergedOpts, rng, modalRef);
      for (let i = 0; i < AUDIO.beat1BMaxAudioTicks; i++) {
        const at = 0.11 + i * (AUDIO.beat1BAudioMinIntervalMs / 1000 + 0.004);
        if (at >= durSec - 0.08) break;
        playCueOnGraph(oc, graph, 'beat1b_strike_tick', at, mergedOpts, rng, modalRef);
      }
      if (durSec > 0.35) playCueOnGraph(oc, graph, 'specimen_card_flip', 0.22, mergedOpts, rng, modalRef);
      if (durSec > 0.50) playCueOnGraph(oc, graph, 'assay_outcome_win', 0.32, mergedOpts, rng, modalRef);
    } else {
      // Generic '+'-delimited mix specification: 'mix:STATE_LAST_LIGHT+claim_bridge_3x@0.05'
      const parts = target.id.slice(4).split('+').filter(Boolean);
      for (const p of parts) {
        const [partName, atStr] = p.split('@');
        const at = Math.max(0.015, Number(atStr) || 0.015);
        const sub = resolveAudioTarget(partName);
        if (sub.kind === 'music') {
          const cfg = getMusicScoreConfig(sub.id, mergedOpts);
          const bars = Math.max(1, Math.ceil(durSec / ((60 / cfg.bpm) * 4)) + 1);
          built = scheduleMusicRange(oc, graph, 0, bars, sub.id, { ...mergedOpts, rng, maxEndTime: durSec, musicTracker: offlineTracker });
        } else if (sub.kind === 'ambience') {
          offlineAmbNodes.push(...createAmbienceNodes(oc, graph, sub.id, 0, durSec, rng, genAmb));
        } else {
          playCueOnGraph(oc, graph, sub.id, at, mergedOpts, rng, modalRef);
        }
      }
    }
  } else if (target.kind === 'music') {
    const cfg = getMusicScoreConfig(target.id, mergedOpts);
    const barSec = (60 / cfg.bpm) * 4;
    const totalBars = Math.max(1, Math.ceil(durSec / barSec) + 1);
    built = scheduleMusicRange(oc, graph, 0, totalBars, target.id, { ...mergedOpts, rng, originTime: 0.02, maxEndTime: durSec, musicTracker: offlineTracker });
  } else if (target.kind === 'ambience') {
    offlineAmbNodes.push(...createAmbienceNodes(oc, graph, target.id, 0, durSec, rng, genAmb));
  } else {
    const step = Number.isFinite(Number(opts.step)) ? Number(opts.step) : (1 + (Math.abs(seed) % 8));
    const tier = Number.isFinite(Number(opts.tier)) ? Number(opts.tier) : (Math.abs(seed) % 6);
    playCueOnGraph(oc, graph, target.raw, 0.015, { ...mergedOpts, ...opts, step, tier }, rng, modalRef);
  }

  let cutFutureStopped = 0;
  if (cutAtSec !== null) {
    for (const v of offlineVoices) {
      if (!v) continue;
      if (v.startSec > cutAtSec + 1e-6) {
        cutFutureStopped++;
        if (v.env?.gain) {
          v.env.gain.cancelScheduledValues(cutAtSec);
          v.env.gain.setValueAtTime(0, cutAtSec);
        }
        try { v.node?.stop?.(cutAtSec); } catch {}
        try { v.node?.disconnect?.(); } catch {}
      } else if (v.endSec > cutAtSec + 1e-6) {
        try { v.node?.stop?.(cutAtSec + cutFadeSec + 0.002); } catch {}
      }
    }
    for (const gNode of [genPlain, genString, genAmb]) {
      if (!gNode?.gain) continue;
      gNode.gain.setValueAtTime(1.0, cutAtSec);
      gNode.gain.linearRampToValueAtTime(0.0001, cutAtSec + cutFadeSec);
      gNode.gain.setValueAtTime(0, cutAtSec + cutFadeSec + 0.001);
    }
    graph.retirePlayReverb(cutAtSec, cutFadeSec);
    if (opts.postCutCue) {
      const cueAt = Number.isFinite(Number(opts.postCutCueAtSec)) ? Number(opts.postCutCueAtSec) : (cutAtSec + 0.002);
      playCueOnGraph(oc, graph, opts.postCutCue, cueAt, { ...mergedOpts, forceDry: true }, rng, modalRef);
    }
  }

  const buf = await oc.startRendering();
  const L = buf.getChannelData(0);
  const R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const actualSr = buf.sampleRate || sr;
  const stats = measureStereoBuffer(L, R, actualSr);
  const wav = wantWav ? encodeStereoWavBase64(L, R, actualSr) : null;

  let postCutStats = null;
  if (cutAtSec !== null) {
    // Allow 15ms beyond ramp end for Chromium's 6ms DynamicsCompressor pre-delay + 40Hz HPF impulse decay
    const postFadeStartSec = Number((cutAtSec + cutFadeSec + 0.015).toFixed(4));
    const startIdx = Math.min(L.length, Math.ceil(postFadeStartSec * actualSr));
    let postPeak = 0;
    let postSq = 0;
    let postClips = 0;
    const postLen = Math.max(1, L.length - startIdx);
    for (let i = startIdx; i < L.length; i++) {
      const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (p > postPeak) postPeak = p;
      if (p >= 0.999) postClips++;
      const m = (L[i] + R[i]) * 0.5;
      postSq += m * m;
    }
    const windowRms1s = [];
    for (let w = startIdx; w < L.length; w += actualSr) {
      const wEnd = Math.min(L.length, w + actualSr);
      let we = 0;
      for (let i = w; i < wEnd; i++) {
        const m = (L[i] + R[i]) * 0.5;
        we += m * m;
      }
      windowRms1s.push(Number(Math.sqrt(we / Math.max(1, wEnd - w)).toFixed(6)));
    }
    postCutStats = {
      cutAtSec,
      fadeSec: cutFadeSec,
      postFadeStartSec,
      cutFutureStopped,
      postFadePeak: Number(postPeak.toFixed(6)),
      postFadeRms: Number(Math.sqrt(postSq / postLen).toFixed(6)),
      postFadeClips: postClips,
      windowRms1s,
    };
  }

  return {
    ok: true,
    name: String(name || ''),
    resolvedName: target.id,
    seconds: durSec,
    peak: stats.peak,
    clippedSamples: stats.clippedSamples,
    rms: stats.rms,
    peakDb: stats.peakDb,
    rmsDb: stats.rmsDb,
    longestSilence: stats.longestSilence,
    stereo: stats.stereo,
    secs: stats.secs,
    wav,
    ...(postCutStats ? { postCutStats } : {}),
    built: {
      formBars: built.formBars || 0,
      distinctBars: built.distinctBars || 0,
      pitches: built.pitches || 0,
      notes: built.notes || 0,
    },
    opts: mergedOpts,
  };
}

const TRACE_CUES = new Set([
  'trace_step',
  'trace_step_vein',
  'trace_bridge_lock',
  'trace_peel',
  'trace_clear',
]);

function classifyCuePriority(id, cueOpts = {}) {
  if (id === 'round_end_resolve' || id === 'sluice_veil_pause_shut' || id === 'veil_resume_open') return 4.0;
  if (id === 'reject_too_short' || id === 'reject_already_claimed' || id === 'reject_not_in_dict' || id === 'trace_mismatch') return 3.2;
  if (id === 'last_light_entry') return 3.0;
  if (id === 'last_light_escapement') return cueOpts.finalFive ? 3.0 : 0.5;
  if (id.startsWith('claim_') && id !== 'claim_specimen_bonus') return 3.0;
  if (id === 'rival_claim_pip' || id === 'assay_path_ripple' || id === 'ui_focus_brush') return 0.5;
  if (id === 'trace_bridge_lock') return 1.5;
  if (id === 'trace_step_vein') return 1.2;
  if (id === 'trace_step' || id === 'trace_peel' || id === 'trace_clear' || id === 'beat1b_strike_tick') return 1.0;
  return 2.0;
}

// ── Live Runtime Audio Engine (Hibernation, iOS 'interrupted' Recovery, Unified Voice Budget) ──
export function createAudioEngine(options = {}) {
  const clock = options.clock || gameClock;
  const win = options.window !== undefined ? options.window : (typeof window !== 'undefined' ? window : null);
  const doc = options.document !== undefined ? options.document : (typeof document !== 'undefined' ? document : null);
  const onLog = typeof options.onLog === 'function' ? options.onLog : null;
  const ctxFactory = typeof options.createAudioContext === 'function'
    ? options.createAudioContext
    : () => {
        const AC = win && (win.AudioContext || win.webkitAudioContext);
        return typeof AC === 'function' ? new AC() : null;
      };
  const setIntervalFn = typeof options.setInterval === 'function' ? options.setInterval : (fn, ms) => globalThis.setInterval(fn, ms);
  const clearIntervalFn = typeof options.clearInterval === 'function' ? options.clearInterval : (id) => globalThis.clearInterval(id);

  let ctx = null;
  let graph = null;
  let unlocked = false;
  let destroyed = false;

  let muted = Boolean(options.muted ?? AUDIO.defaultMuted);
  let sfxVolume = clamp01(options.sfxVolume, AUDIO.defaultSfxVolume);
  let musicVolume = clamp01(options.musicVolume, AUDIO.defaultMusicVolume);
  let ambienceVolume = options.ambienceVolume !== undefined
    ? clamp01(options.ambienceVolume, AUDIO.defaultAmbienceVolume)
    : clamp01(AUDIO.defaultAmbienceVolume, 0.55);
  let motionProfile = options.motionProfile === 'reduced' ? 'reduced' : 'full';
  let paused = false;
  let tabHidden = Boolean(doc && doc.hidden);
  let hostQuiet = false;
  const isHidden = () => tabHidden || hostQuiet;
  let settlementCut = false;

  let musicState = 'STATE_TITLE_PORCH';
  let musicMeta = { rivalId: null, ruleset: 'quartz' };
  let ambienceState = 'title_bench';

  let schedulerTimer = null;
  let suspendTimerId = null;
  let nextBarIndex = 0;
  let nextBarTime = 0;
  let playGeneration = 1;
  let musicGenSeq = 0;
  let activeMusicGen = null;
  const retiringMusicGens = [];
  let retiredMusicGenCount = 0;
  let lastBarOriginSec = 0;
  let lastBarSec = 0;
  let lastBeatSec = 0;
  let lastTransitionCutSec = null;
  let lastTransitionMode = 'init';
  let motifCache = Object.create(null);
  let activeAmbNodes = [];
  let activeAmbGenGain = null;
  let activeAmbRunningId = null;
  const retiringAmbGens = [];
  const cosmeticRng = createRng(deriveSeed(options.seed ?? 20261202, 'live-audio'));
  const modalRef = { idx: -1 };

  // Unified single-identity SFX/trace & music voice budget state (<= 4 music + <= 8 SFX incl. <= 4 trace)
  const activeSfxGroups = [];
  const activeMusicVoices = [];
  const budgetLedger = [];
  let nextGroupId = 1;
  let concurrentPeakSfxGroups = 0;
  let concurrentPeakTraceGroups = 0;
  let concurrentPeakMusicParts = 0;
  let stealCount = 0;
  let cancelCount = 0;
  let suppressedCount = 0;
  let lastRetireFadeMs = 0;

  let lastTraceStepMs = -Infinity;
  let lastTraceVeinMs = -Infinity;
  let lastRivalPipMs = -Infinity;
  let lastClaimBurstMs = -Infinity;
  let lastBeat1BTickMs = -Infinity;
  let beat1BTicksThisWave = 0;

  const unbinds = [];

  function emitLog(event, cue, meta = {}) {
    if (!onLog) return;
    onLog(event, {
      bus: meta.bus || 'sfxUiBus',
      cue: cue || event,
      state: musicState,
      pan: Number.isFinite(meta.pan) ? meta.pan : 0,
      pitchRatio: Number.isFinite(meta.pitchRatio) ? Number(meta.pitchRatio.toFixed(4)) : 1,
      gain: Number.isFinite(meta.gain) ? Number(meta.gain.toFixed(3)) : 0,
      muted,
      vfxDriftMs: Number.isFinite(meta.vfxDriftMs) ? meta.vfxDriftMs : 0,
      playGeneration,
      ...meta,
    });
  }

  function recordBudgetEvent(entry) {
    budgetLedger.push(entry);
    if (budgetLedger.length > 200) budgetLedger.shift();
  }

  function ensureContext() {
    if (destroyed) return null;
    if (!ctx) {
      try {
        ctx = ctxFactory();
      } catch {
        ctx = null;
      }
      if (!ctx) return null;
      graph = createAudioGraph(ctx, { sfxVolume, musicVolume, ambienceVolume, muted, seed: options.seed ?? 20261202 });
      if ('onstatechange' in ctx) {
        ctx.onstatechange = () => {
          if (!destroyed && ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted') && !muted && !isHidden() && !paused && unlocked) {
            // Re-arm gesture recovery automatically on iOS interruptions (CD-WF4-10)
            recoverContext();
          }
        };
      }
    }
    return ctx;
  }

  function fadeGainNodeToZero(node, nowSec, fadeSec, immediateSilence = false) {
    const g = node && node.gain;
    if (!g) return false;
    if (immediateSilence) {
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(nowSec);
      else if (typeof g.cancelAndHoldAtTime === 'function') { try { g.cancelAndHoldAtTime(nowSec); } catch {} }
      if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, nowSec);
      else g.value = 0;
      return true;
    }
    if (!g.linearRampToValueAtTime) {
      g.value = 0;
      return true;
    }
    let held = false;
    if (typeof g.cancelAndHoldAtTime === 'function') {
      try {
        g.cancelAndHoldAtTime(nowSec);
        held = true;
      } catch {}
    }
    if (!held && typeof g.cancelScheduledValues === 'function') {
      g.cancelScheduledValues(nowSec);
      const cur = Number.isFinite(g.value) ? Math.max(0.0001, g.value) : 0.0001;
      if (typeof g.setValueAtTime === 'function') g.setValueAtTime(cur, nowSec);
    }
    g.linearRampToValueAtTime(0.0001, nowSec + fadeSec);
    if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, nowSec + fadeSec + 0.001);
    return true;
  }

  function pruneSfxGroups(nowSec) {
    let write = 0;
    for (let i = 0; i < activeSfxGroups.length; i++) {
      if (activeSfxGroups[i].endSec > nowSec + 1e-6) activeSfxGroups[write++] = activeSfxGroups[i];
    }
    activeSfxGroups.length = write;
  }

  function pruneMusicVoices(nowSec) {
    let write = 0;
    for (let i = 0; i < activeMusicVoices.length; i++) {
      if (activeMusicVoices[i].endSec > nowSec + 1e-6) activeMusicVoices[write++] = activeMusicVoices[i];
    }
    activeMusicVoices.length = write;
  }

  function retireGroup(group, nowSec, fadeSec, action = 'cancel', reason = 'retire') {
    if (!group) return { cancelledEnvs: 0, endSec: nowSec, unstarted: true };
    const clampedFade = Math.max(0.004, Number(fadeSec) || 0.008);
    const targetEnd = nowSec + clampedFade + 0.001;

    // If already retiring and already finishing at or before targetEnd, keep existing retirement
    if (group.retiring && group.endSec <= targetEnd + 1e-6) {
      return { cancelledEnvs: 0, endSec: group.endSec, unstarted: group.endSec <= nowSec + 1e-6 };
    }

    const unstarted = group.firstStartSec > nowSec + 1e-6;
    let cancelledEnvs = 0;

    for (const env of group.envs) {
      if (fadeGainNodeToZero(env, nowSec, clampedFade, unstarted)) cancelledEnvs++;
    }
    for (const wet of group.wetSends) {
      const wg = wet && wet.gain;
      if (unstarted) {
        if (wg) wg.value = 0;
        try { if (typeof wet.disconnect === 'function') wet.disconnect(); } catch {}
      } else if (wg && typeof wg.setValueAtTime === 'function' && typeof wg.linearRampToValueAtTime === 'function') {
        wg.setValueAtTime(Math.max(0.0001, Number.isFinite(wg.value) ? wg.value : 0.0001), nowSec);
        wg.linearRampToValueAtTime(0.0001, nowSec + clampedFade);
        wg.setValueAtTime(0, nowSec + clampedFade + 0.001);
      } else if (wg) {
        wg.value = 0;
      }
    }
    for (const item of group.sources) {
      const srcNode = item && item.node;
      if (!srcNode) continue;
      if (unstarted || item.start > nowSec + 1e-6) {
        try { if (typeof srcNode.stop === 'function') srcNode.stop(nowSec); } catch {}
        try { if (typeof srcNode.disconnect === 'function') srcNode.disconnect(); } catch {}
      } else {
        try { if (typeof srcNode.stop === 'function') srcNode.stop(nowSec + clampedFade + 0.002); } catch {}
      }
    }

    group.retiring = true;
    group.retiredAtSec = nowSec;
    group.endSec = unstarted ? nowSec : targetEnd;
    if (unstarted) {
      const idx = activeSfxGroups.indexOf(group);
      if (idx >= 0) activeSfxGroups.splice(idx, 1);
    }

    if (action === 'steal') stealCount++;
    else cancelCount++;

    recordBudgetEvent({
      action,
      reason,
      cue: group.cue,
      groupId: group.id,
      priority: group.priority,
      unstarted,
      atSec: Number(nowSec.toFixed(6)),
      endSec: Number(group.endSec.toFixed(6)),
      fadeMs: Number((unstarted ? 0 : clampedFade * 1000).toFixed(3)),
    });
    return { cancelledEnvs, endSec: group.endSec, unstarted };
  }

  function retireMatchingGroups(predicate, nowSec, fadeSec, action = 'cancel', reason = 'cancel', includeRetiring = false) {
    let totalEnvs = 0;
    const snapshot = [...activeSfxGroups];
    for (const group of snapshot) {
      if (!predicate(group)) continue;
      if (group.retiring && !includeRetiring) continue;
      totalEnvs += retireGroup(group, nowSec, fadeSec, action, reason).cancelledEnvs;
    }
    let write = 0;
    for (let i = 0; i < activeSfxGroups.length; i++) {
      const g = activeSfxGroups[i];
      if (!predicate(g) || g.endSec > nowSec + 1e-6) activeSfxGroups[write++] = g;
    }
    activeSfxGroups.length = write;
    return totalEnvs;
  }

  function ensureActiveMusicGen() {
    if (!ctx || !graph) return null;
    const cfg = getMusicScoreConfig(musicState, { ...musicMeta, motionProfile });
    if (
      activeMusicGen &&
      !activeMusicGen.retiring &&
      activeMusicGen.playGen === playGeneration &&
      activeMusicGen.state === musicState &&
      activeMusicGen.rivalId === musicMeta.rivalId &&
      activeMusicGen.ruleset === musicMeta.ruleset
    ) {
      return activeMusicGen;
    }
    const plainGain = makeGain(ctx, 1.0, graph.buses.music);
    const stringGain = makeGain(ctx, 1.0, graph.buses.musicString);
    activeMusicGen = {
      id: ++musicGenSeq,
      playGen: playGeneration,
      state: musicState,
      rivalId: musicMeta.rivalId,
      ruleset: musicMeta.ruleset,
      bpm: cfg.bpm,
      plainGain,
      stringGain,
      voices: [],
      retiring: false,
      retiredAtSec: null,
      pendingCutSec: null,
      fadeEndSec: Infinity,
    };
    return activeMusicGen;
  }

  function pruneRetiringMusicGens(nowSec) {
    let write = 0;
    for (let i = 0; i < retiringMusicGens.length; i++) {
      const gen = retiringMusicGens[i];
      if (gen && gen.fadeEndSec > nowSec + 1e-6) {
        retiringMusicGens[write++] = gen;
      } else if (gen) {
        try { gen.plainGain?.disconnect?.(); } catch {}
        try { gen.stringGain?.disconnect?.(); } catch {}
        gen.voices.length = 0;
      }
    }
    retiringMusicGens.length = write;
  }

  function retireMusicGeneration(gen, nowSec, fadeSec = 0.012, cutAtSec = nowSec) {
    if (!gen) return;
    const clampedFade = Math.max(0.004, Math.min(AUDIO.suspendRampMs / 1000, Number(fadeSec) || 0.012));
    const effectiveCut = Math.max(nowSec, Number.isFinite(cutAtSec) ? cutAtSec : nowSec);
    const isDeferred = effectiveCut > nowSec + 1e-6;
    const wasAlreadyRetiring = gen.retiring;
    let hasSoundingBeforeCut = false;

    for (const v of gen.voices) {
      if (!v) continue;
      if (v.startSec >= effectiveCut - 1e-6) {
        if (v.env) fadeGainNodeToZero(v.env, nowSec, clampedFade, true);
        if (v.node) {
          try { if (typeof v.node.stop === 'function') v.node.stop(nowSec); } catch {}
          try { if (typeof v.node.disconnect === 'function') v.node.disconnect(); } catch {}
        }
        v.endSec = nowSec;
      } else if (v.endSec > effectiveCut + 1e-6) {
        hasSoundingBeforeCut = true;
        if (!isDeferred) {
          if (v.env) fadeGainNodeToZero(v.env, nowSec, clampedFade, false);
          if (v.node) {
            try { if (typeof v.node.stop === 'function') v.node.stop(nowSec + clampedFade + 0.002); } catch {}
          }
          v.endSec = nowSec + clampedFade + 0.002;
        } else {
          if (v.node) {
            try { if (typeof v.node.stop === 'function') v.node.stop(effectiveCut + clampedFade + 0.002); } catch {}
          }
          v.endSec = effectiveCut + clampedFade + 0.002;
        }
      }
    }

    for (const sub of [gen.plainGain, gen.stringGain]) {
      if (!sub || !sub.gain) continue;
      if (!hasSoundingBeforeCut && !isDeferred) {
        fadeGainNodeToZero(sub, nowSec, clampedFade, true);
        try { sub.disconnect?.(); } catch {}
      } else if (!isDeferred) {
        fadeGainNodeToZero(sub, nowSec, clampedFade, false);
      } else {
        const g = sub.gain;
        if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(effectiveCut);
        if (typeof g.setValueAtTime === 'function') g.setValueAtTime(1.0, effectiveCut);
        if (typeof g.linearRampToValueAtTime === 'function') g.linearRampToValueAtTime(0.0001, effectiveCut + clampedFade);
        if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, effectiveCut + clampedFade + 0.001);
      }
    }

    gen.retiring = true;
    gen.retiredAtSec = nowSec;
    gen.pendingCutSec = isDeferred ? effectiveCut : null;
    gen.fadeEndSec = (!hasSoundingBeforeCut && !isDeferred) ? nowSec : (effectiveCut + clampedFade + 0.004);
    if (!wasAlreadyRetiring) retiredMusicGenCount++;
    if (gen === activeMusicGen) activeMusicGen = null;
    if (gen.fadeEndSec > nowSec + 1e-6) {
      if (!retiringMusicGens.includes(gen)) retiringMusicGens.push(gen);
    } else {
      const idx = retiringMusicGens.indexOf(gen);
      if (idx >= 0) retiringMusicGens.splice(idx, 1);
      gen.voices.length = 0;
    }
  }

  function retireMusicVoices(nowSec, fadeSec = 0.012, opts = {}) {
    const clampedFade = Math.max(0.004, Math.min(AUDIO.suspendRampMs / 1000, Number(fadeSec) || 0.012));
    if (activeMusicGen) {
      retireMusicGeneration(activeMusicGen, nowSec, clampedFade, nowSec);
    }
    for (const gen of [...retiringMusicGens]) {
      retireMusicGeneration(gen, nowSec, clampedFade, nowSec);
    }
    for (const v of activeMusicVoices) {
      if (!v) continue;
      const isFuture = v.startSec > nowSec + 1e-6;
      if (v.env) fadeGainNodeToZero(v.env, nowSec, clampedFade, isFuture);
      if (v.node) {
        if (isFuture) {
          try { if (typeof v.node.stop === 'function') v.node.stop(nowSec); } catch {}
          try { if (typeof v.node.disconnect === 'function') v.node.disconnect(); } catch {}
        } else if (v.endSec > nowSec + 1e-6) {
          try { if (typeof v.node.stop === 'function') v.node.stop(nowSec + clampedFade + 0.002); } catch {}
        }
      }
    }
    activeMusicVoices.length = 0;
    nextBarTime = 0;
    lastBarOriginSec = 0;
    lastBarSec = 0;
    lastBeatSec = 0;
    if (opts.resetBarIndex !== false) nextBarIndex = 0;
    pruneRetiringMusicGens(nowSec);
  }

  function findMaxOverlap(groups, candStart, candEnd, predicate) {
    const times = [candStart];
    for (const g of groups) {
      if (!predicate(g)) continue;
      if (g.bookedAtSec > candStart + 1e-6 && g.bookedAtSec < candEnd - 1e-6) times.push(g.bookedAtSec);
    }
    let maxCount = 0;
    let maxAt = candStart;
    for (const t of times) {
      let c = 0;
      for (const g of groups) {
        if (!predicate(g)) continue;
        if (g.bookedAtSec <= t + 1e-6 && g.endSec > t + 1e-6) c++;
      }
      if (c > maxCount) {
        maxCount = c;
        maxAt = t;
      }
    }
    return { maxCount, maxAt };
  }

  function updateSfxPeakTelemetry() {
    if (activeSfxGroups.length === 0) return;
    let peakAll = 0;
    let peakTrace = 0;
    for (const anchor of activeSfxGroups) {
      const t = anchor.bookedAtSec;
      let cAll = 0;
      let cTrace = 0;
      for (const g of activeSfxGroups) {
        if (g.bookedAtSec <= t + 1e-6 && g.endSec > t + 1e-6) {
          cAll++;
          if (g.isTrace) cTrace++;
        }
      }
      if (cAll > peakAll) peakAll = cAll;
      if (cTrace > peakTrace) peakTrace = cTrace;
    }
    if (peakAll > concurrentPeakSfxGroups) concurrentPeakSfxGroups = peakAll;
    if (peakTrace > concurrentPeakTraceGroups) concurrentPeakTraceGroups = peakTrace;
  }

  function updateMusicPartPeakTelemetry(sampleTimes) {
    let peakParts = 0;
    for (const t of sampleTimes) {
      const parts = new Set();
      for (const v of activeMusicVoices) {
        if (v.startSec <= t + 1e-6 && v.endSec > t + 1e-6) parts.add(v.part);
      }
      if (parts.size > peakParts) peakParts = parts.size;
    }
    if (peakParts > concurrentPeakMusicParts) concurrentPeakMusicParts = peakParts;
  }

  const AMB_CROSSFADE_OUT_SEC = 0.045;
  const AMB_CROSSFADE_IN_SEC = 0.055;

  function pruneRetiringAmbGens(nowSec) {
    let write = 0;
    for (let i = 0; i < retiringAmbGens.length; i++) {
      if (retiringAmbGens[i].endSec > nowSec + 1e-6) retiringAmbGens[write++] = retiringAmbGens[i];
    }
    retiringAmbGens.length = write;
  }

  function retireAmbienceGen(genGain, nodes, nowSec, clampedFade) {
    if (genGain) {
      if (clampedFade > 0 && ctx) {
        fadeGainNodeToZero(genGain, nowSec, clampedFade, false);
      } else {
        fadeGainNodeToZero(genGain, nowSec, 0.004, true);
        try { genGain.disconnect?.(); } catch {}
      }
    }
    for (const n of nodes) {
      try {
        if (typeof n.stop === 'function') {
          if (clampedFade > 0 && ctx) n.stop(nowSec + clampedFade + 0.002);
          else n.stop();
        }
      } catch {}
      if (clampedFade <= 0) {
        try { if (typeof n.disconnect === 'function') n.disconnect(); } catch {}
      }
    }
  }

  function stopAmbienceSources(fadeSec = 0, opts = {}) {
    const nowSec = ctx ? ctx.currentTime : 0;
    pruneRetiringAmbGens(nowSec);
    const allowCrossfade = Boolean(opts && opts.allowCrossfade);
    const maxFadeSec = allowCrossfade ? 0.060 : (AUDIO.suspendRampMs / 1000);
    const clampedFade = fadeSec > 0 ? Math.max(0.004, Math.min(maxFadeSec, fadeSec)) : 0;
    if (!allowCrossfade && retiringAmbGens.length > 0) {
      for (const gen of retiringAmbGens) {
        retireAmbienceGen(gen.gain, gen.nodes, nowSec, clampedFade);
      }
      retiringAmbGens.length = 0;
    }
    const prevGain = activeAmbGenGain;
    const prevNodes = activeAmbNodes;
    activeAmbGenGain = null;
    activeAmbNodes = [];
    activeAmbRunningId = null;
    if (prevGain || prevNodes.length > 0) {
      retireAmbienceGen(prevGain, prevNodes, nowSec, clampedFade);
      if (allowCrossfade && clampedFade > 0 && ctx) {
        retiringAmbGens.push({ gain: prevGain, nodes: prevNodes, endSec: nowSec + clampedFade + 0.005 });
      }
    }
  }

  function haltMusicLoop() {
    if (schedulerTimer !== null) {
      clearIntervalFn(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function haltContinuousLoop(fadeSec = 0) {
    haltMusicLoop();
    stopAmbienceSources(fadeSec);
  }

  function retirePlayGeneration(reason = 'cover', fadeSec = Math.min(0.012, AUDIO.suspendRampMs / 1000)) {
    const clampedFade = Math.max(0.004, Math.min(AUDIO.suspendRampMs / 1000, Number(fadeSec) || 0.012));
    playGeneration += 1;
    haltContinuousLoop(clampedFade);
    const nowSec = ctx ? ctx.currentTime : 0;
    if (ctx) {
      retireMusicVoices(nowSec, clampedFade, { resetBarIndex: true });
      retireMatchingGroups(() => true, nowSec, clampedFade, 'cancel', reason, true);
    } else {
      activeMusicVoices.length = 0;
      activeSfxGroups.length = 0;
      activeMusicGen = null;
      retiringMusicGens.length = 0;
      nextBarTime = 0;
      nextBarIndex = 0;
      lastBarOriginSec = 0;
      lastBarSec = 0;
      lastBeatSec = 0;
    }
    if (graph && ctx) {
      graph.retirePlayReverb(nowSec, clampedFade);
    }
    lastRetireFadeMs = Number((clampedFade * 1000).toFixed(3));
  }

  function shouldRunMusic() {
    return !destroyed && unlocked && !muted && !paused && !isHidden() && !settlementCut && musicVolume > 0;
  }

  function shouldRunAmbience() {
    return !destroyed && unlocked && !muted && !paused && !isHidden() && !settlementCut && ambienceVolume > 0;
  }

  function startAmbienceIfEligible(opts = {}) {
    const crossfade = Boolean(opts && opts.crossfade);
    const eligible = shouldRunAmbience() && Boolean(ctx) && Boolean(graph)
      && !(musicState === 'STATE_LAST_LIGHT' && ambienceState === 'active_sluice');
    if (!eligible) {
      const fadeOutSec = crossfade && shouldRunAmbience()
        ? AMB_CROSSFADE_OUT_SEC
        : Math.min(0.012, AUDIO.suspendRampMs / 1000);
      stopAmbienceSources(fadeOutSec, { allowCrossfade: crossfade && shouldRunAmbience() });
      return;
    }
    if (activeAmbNodes.length > 0 && activeAmbGenGain && activeAmbRunningId === ambienceState) {
      return;
    }
    const hadRunning = activeAmbNodes.length > 0 && Boolean(activeAmbGenGain);
    if (hadRunning) {
      stopAmbienceSources(crossfade ? AMB_CROSSFADE_OUT_SEC : Math.min(0.012, AUDIO.suspendRampMs / 1000), { allowCrossfade: crossfade });
    } else {
      stopAmbienceSources(0);
    }
    const nowSec = ctx.currentTime;
    const startSec = nowSec + 0.02;
    const genGain = makeGain(ctx, 0.0001, graph.buses.ambience);
    if (genGain?.gain?.setValueAtTime && genGain?.gain?.linearRampToValueAtTime) {
      genGain.gain.setValueAtTime(0.0001, nowSec);
      genGain.gain.setValueAtTime(0.0001, startSec);
      genGain.gain.linearRampToValueAtTime(1.0, startSec + AMB_CROSSFADE_IN_SEC);
    } else if (genGain?.gain) {
      genGain.gain.value = 1.0;
    }
    activeAmbGenGain = genGain;
    activeAmbRunningId = ambienceState;
    activeAmbNodes = createAmbienceNodes(ctx, graph, ambienceState, startSec, null, cosmeticRng, activeAmbGenGain);
  }

  function pumpMusic() {
    if (!shouldRunMusic() || !ctx || !graph || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    pruneMusicVoices(now);
    pruneRetiringMusicGens(now);
    // Clamp nextBarTime on resume so throttled/suspended intervals NEVER bunch notes (CD-WF4-10)
    if (nextBarTime < now + 0.02) nextBarTime = now + 0.02;
    const lookahead = now + 0.10; // 100ms lookahead
    let guard = 0;
    while (nextBarTime < lookahead && guard++ < 4) {
      const gen = ensureActiveMusicGen();
      if (!gen) break;
      const barOrigin = nextBarTime;
      const barVoices = [];
      const res = scheduleMusicRange(ctx, graph, nextBarIndex, nextBarIndex + 1, musicState, {
        ...musicMeta,
        motionProfile,
        rng: cosmeticRng,
        motifCache,
        originTime: barOrigin,
        musicTracker: {
          voices: barVoices,
          playGen: playGeneration,
          musicGenId: gen.id,
          plainDest: gen.plainGain,
          stringDest: gen.stringGain,
        },
      });
      if (barVoices.length > 0) {
        for (const v of barVoices) {
          activeMusicVoices.push(v);
          gen.voices.push(v);
        }
        const onsets = [...new Set(barVoices.map((v) => v.startSec))];
        updateMusicPartPeakTelemetry(onsets);
      }
      lastBarOriginSec = barOrigin;
      lastBarSec = res.barSec;
      lastBeatSec = res.barSec / 4;
      nextBarTime += res.barSec;
      nextBarIndex++;
    }
  }

  function syncContinuousLoop() {
    const runMusic = shouldRunMusic();
    const runAmb = shouldRunAmbience();
    if (!runMusic && !runAmb) {
      haltContinuousLoop();
      return;
    }
    if (!ensureContext()) return;
    if (graph && !paused && !muted && !isHidden()) {
      graph.ensureFreshPlayReverb();
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      try { ctx.resume?.().catch?.(() => {}); } catch {}
    }
    if (runMusic) {
      nextBarTime = Math.max(nextBarTime, ctx.currentTime + 0.02);
      if (schedulerTimer === null) {
        schedulerTimer = setIntervalFn(pumpMusic, 25);
        if (schedulerTimer && typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
      }
      pumpMusic();
    } else {
      haltMusicLoop();
    }
    if (runAmb) {
      if (activeAmbNodes.length === 0) startAmbienceIfEligible();
    } else {
      stopAmbienceSources();
    }
  }

  function recoverContext() {
    if (destroyed || !ctx || muted || isHidden() || paused) return false;
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      try {
        const p = ctx.resume?.();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (!destroyed && ctx && !muted && !isHidden() && !paused) {
              nextBarTime = Math.max(nextBarTime, ctx.currentTime + 0.02);
              syncContinuousLoop();
            }
          }).catch(() => {});
        }
      } catch {}
      return true;
    }
    return false;
  }

  function unlock() {
    if (destroyed) return false;
    unlocked = true;
    if (!ensureContext()) return false;
    if (!paused && !isHidden() && !settlementCut) {
      recoverContext();
      syncContinuousLoop();
    }
    return true;
  }

  function playCue(rawName, cueOpts = {}) {
    const target = resolveAudioTarget(rawName);
    const id = target.id;
    const nowMs = clock.now();
    const isAudition = id === 'audition_sfx_slider' || id === 'audition_music_slider' || id === 'audition_ambience_slider';
    const allowedWhilePaused = isAudition || id === 'sluice_veil_pause_shut' || id === 'veil_resume_open' || id === 'ui_click';

    // Beat 1B >= 48ms & <= 16 ticks guard (ERR-01)
    if (id === 'beat1b_strike_tick') {
      if (beat1BTicksThisWave >= AUDIO.beat1BMaxAudioTicks || nowMs - lastBeat1BTickMs < AUDIO.beat1BAudioMinIntervalMs) {
        return { played: false, reason: 'beat1b_throttled' };
      }
      lastBeat1BTickMs = nowMs;
      beat1BTicksThisWave++;
    }

    // Rival Pip >= 2.5s cooldown & suppression during active player claim bursts (WF-4 §4B/C)
    if (id === 'rival_claim_pip') {
      if (nowMs - lastRivalPipMs < AUDIO.rivalPipCooldownMs || nowMs - lastClaimBurstMs < 280) {
        return { played: false, reason: 'rival_pip_throttled' };
      }
      lastRivalPipMs = nowMs;
    }

    // trace_step >= 22ms retrigger guard (WF-4 §4B); never swallow a distinct Vein hit right after a regular cube
    if (id === 'trace_step') {
      if (nowMs - lastTraceStepMs < AUDIO.traceRetriggerGuardMs) {
        return { played: false, reason: 'trace_retrigger_guard' };
      }
      lastTraceStepMs = nowMs;
    } else if (id === 'trace_step_vein') {
      if (nowMs - lastTraceVeinMs < AUDIO.traceRetriggerGuardMs) {
        return { played: false, reason: 'trace_retrigger_guard' };
      }
      lastTraceVeinMs = nowMs;
    }

    if (id.startsWith('claim_')) lastClaimBurstMs = nowMs;

    const col = Number(cueOpts.col);
    const gSize = Number(cueOpts.gridSize) || 4;
    const computedPan = Number.isFinite(cueOpts.pan)
      ? cueOpts.pan
      : (Number.isFinite(col) && gSize > 1 ? ((col / (gSize - 1)) * 2 - 1) * 0.32 : 0);

    const cueMeta = {
      ...(id === 'relaxed_milestone'
        ? { harvestPct: Number.isFinite(cueOpts.harvestPct) ? cueOpts.harvestPct : null, isComplete: Boolean(cueOpts.isComplete) }
        : {}),
      ...(id === 'last_light_escapement'
        ? { sec: Number.isFinite(cueOpts.sec) ? cueOpts.sec : null, finalFive: Boolean(cueOpts.finalFive) }
        : {}),
      ...(Number.isInteger(cueOpts.turnGen) ? { turnGen: cueOpts.turnGen } : {}),
      ...(id === 'ui_click' && cueOpts.id ? { controlId: String(cueOpts.id) } : {}),
    };

    const allowHostContact = Boolean(cueOpts.allowHostContact && id === 'ui_click' && hostQuiet && !tabHidden);
    if (muted || (isHidden() && !allowHostContact) || (paused && !allowedWhilePaused)) {
      emitLog(target.raw, id, { ...cueMeta, pan: computedPan, gain: 0, skipped: true });
      return { played: false, reason: muted ? 'muted' : isHidden() ? 'hidden' : 'paused' };
    }

    if (isAudition) unlocked = true;
    const c = ensureContext();
    if (!c || !graph) {
      emitLog(target.raw, id, { ...cueMeta, pan: computedPan, gain: 0, noContext: true });
      return { played: false, reason: 'no_context' };
    }
    if (!muted && (!isHidden() || allowHostContact)) {
      if (graph.getLevels().muted) graph.setMuted(false, c.currentTime, 0.005);
      if (c.state === 'suspended' || c.state === 'interrupted') {
        try { c.resume?.().catch?.(() => {}); } catch {}
      }
    }

    const nowSec = c.currentTime;
    pruneSfxGroups(nowSec);
    pruneMusicVoices(nowSec);

    const isTrace = TRACE_CUES.has(id);
    const priority = classifyCuePriority(id, cueOpts);
    let scheduledAtSec = nowSec + 0.002;
    const maxOnsetSec = nowSec + 0.012; // Strictly <= 15ms onset error budget

    // Retire obsolete singleton accents (cancels unstarted staggered bonus at 0ms before launch!)
    if (id === 'tray_tumble') {
      retireMatchingGroups((g) => g.cue === 'tray_tumble', nowSec, 0.010, 'cancel', 'superseded');
    } else if (id === 'tray_rotate') {
      retireMatchingGroups((g) => g.cue === 'tray_rotate', nowSec, 0.008, 'cancel', 'superseded');
    } else if (id === 'claim_specimen_bonus') {
      retireMatchingGroups((g) => g.cue === 'claim_specimen_bonus', nowSec, 0.008, 'cancel', 'superseded');
    }

    // Reserve 2 slots for high-priority resolve / rejection / earned claims by suppressing optional layers under load
    if (priority < 1.0) {
      const ov = findMaxOverlap(activeSfxGroups, scheduledAtSec, scheduledAtSec + 0.25, () => true);
      if (ov.maxCount >= Math.max(1, AUDIO.maxSfxVoices - 2)) {
        suppressedCount++;
        recordBudgetEvent({
          action: 'suppress',
          reason: 'priority_reserve',
          cue: id,
          priority,
          atSec: Number(nowSec.toFixed(6)),
          activeCount: ov.maxCount,
        });
        emitLog(target.raw, id, { ...cueMeta, pan: computedPan, gain: 0, skipped: true, reason: 'voice_budget_suppressed' });
        return { played: false, reason: 'voice_budget_suppressed' };
      }
    }

    const ensureBudgetSlot = (cap, predicate, isTraceCap) => {
      for (let guard = 0; guard < 12; guard++) {
        const { maxCount, maxAt } = findMaxOverlap(activeSfxGroups, scheduledAtSec, scheduledAtSec + 1.0, predicate);
        if (maxCount < cap) return true;

        // First check if waiting briefly for an already-retiring group within <= 12ms solves the overlap
        let earliestRetiringEnd = Infinity;
        for (const g of activeSfxGroups) {
          if (!predicate(g) || !g.retiring) continue;
          if (g.bookedAtSec <= maxAt + 1e-6 && g.endSec > maxAt + 1e-6 && g.endSec > scheduledAtSec + 1e-6 && g.endSec <= maxOnsetSec + 1e-6) {
            if (g.endSec < earliestRetiringEnd) earliestRetiringEnd = g.endSec;
          }
        }
        if (Number.isFinite(earliestRetiringEnd)) {
          scheduledAtSec = earliestRetiringEnd;
          continue;
        }

        // Otherwise pick lowest-priority non-retiring victim (prefer unstarted first for 0ms cancel-before-launch!)
        const candidates = activeSfxGroups.filter((g) => (
          predicate(g) &&
          !g.retiring &&
          g.bookedAtSec <= maxAt + 1e-6 &&
          g.endSec > maxAt + 1e-6 &&
          (isTraceCap || g.priority <= priority)
        ));
        if (candidates.length === 0) return false;

        candidates.sort((a, b) => {
          const aUnstarted = a.firstStartSec > nowSec + 1e-6 ? 0 : 1;
          const bUnstarted = b.firstStartSec > nowSec + 1e-6 ? 0 : 1;
          if (aUnstarted !== bUnstarted) return aUnstarted - bUnstarted;
          if (a.priority !== b.priority) return a.priority - b.priority;
          if (a.bookedAtSec !== b.bookedAtSec) return a.bookedAtSec - b.bookedAtSec;
          return a.id - b.id;
        });

        const victim = candidates[0];
        const res = retireGroup(victim, nowSec, 0.006, 'steal', isTraceCap ? 'trace_cap' : 'sfx_cap');
        if (!res.unstarted && res.endSec > scheduledAtSec) {
          scheduledAtSec = Math.min(maxOnsetSec, res.endSec);
        }
      }
      return findMaxOverlap(activeSfxGroups, scheduledAtSec, scheduledAtSec + 1.0, predicate).maxCount < cap;
    };

    if (isTrace && !ensureBudgetSlot(AUDIO.maxTraceStepVoices, (g) => g.isTrace, true)) {
      suppressedCount++;
      recordBudgetEvent({ action: 'suppress', reason: 'trace_cap_full', cue: id, priority, atSec: Number(nowSec.toFixed(6)) });
      emitLog(target.raw, id, { ...cueMeta, pan: computedPan, gain: 0, skipped: true, reason: 'voice_budget_suppressed' });
      return { played: false, reason: 'voice_budget_suppressed' };
    }
    if (!ensureBudgetSlot(AUDIO.maxSfxVoices, () => true, false)) {
      suppressedCount++;
      recordBudgetEvent({ action: 'suppress', reason: 'sfx_cap_full', cue: id, priority, atSec: Number(nowSec.toFixed(6)) });
      emitLog(target.raw, id, { ...cueMeta, pan: computedPan, gain: 0, skipped: true, reason: 'voice_budget_suppressed' });
      return { played: false, reason: 'voice_budget_suppressed' };
    }

    // Dynamic -3.5 dB music duck during active trace / claim / rank-up
    if (!paused && (id.startsWith('trace_step') || id === 'trace_bridge_lock' || id.startsWith('claim_') || id === 'assay_rank_up')) {
      graph.duckMusic(nowSec, id.startsWith('claim_') ? 0.24 : 0.14);
    }

    const schedulingOffsetMs = Number(((scheduledAtSec - nowSec) * 1000).toFixed(3));
    const eventTimeMs = Number.isFinite(cueOpts.eventTimeMs) ? Number(cueOpts.eventTimeMs) : null;
    const overshootMs = Number.isFinite(cueOpts.overshootMs) ? Number(cueOpts.overshootMs) : 0;
    const measuredDriftMs = Number.isFinite(cueOpts.vfxDriftMs)
      ? Number(cueOpts.vfxDriftMs)
      : (eventTimeMs !== null
          ? Number(((nowMs - eventTimeMs) + overshootMs + schedulingOffsetMs).toFixed(3))
          : schedulingOffsetMs);

    const voiceEnvs = [];
    const voiceWetSends = [];
    const voiceSources = [];
    const voiceBounds = { minStartSec: Infinity, maxEndSec: 0 };
    const forceDry = Boolean(cueOpts.forceDry) || (paused && allowedWhilePaused);

    const res = playCueOnGraph(
      c,
      graph,
      target.raw,
      scheduledAtSec,
      { ...cueOpts, pan: computedPan, motionProfile, voiceEnvs, voiceWetSends, voiceSources, voiceBounds, forceDry },
      cosmeticRng,
      modalRef,
    );

    const firstStartSec = Number.isFinite(voiceBounds.minStartSec) ? voiceBounds.minStartSec : scheduledAtSec;
    const actualEndSec = Math.max(firstStartSec + 0.02, voiceBounds.maxEndSec || 0);
    const group = {
      id: nextGroupId++,
      cue: id,
      isTrace,
      priority,
      bookedAtSec: scheduledAtSec,
      firstStartSec,
      endSec: actualEndSec,
      retiring: false,
      retiredAtSec: null,
      playGen: playGeneration,
      envs: voiceEnvs,
      wetSends: voiceWetSends,
      sources: voiceSources,
    };
    activeSfxGroups.push(group);
    updateSfxPeakTelemetry();

    emitLog(target.raw, id, {
      ...cueMeta,
      ...res,
      groupId: group.id,
      audioCtxNowSec: Number(nowSec.toFixed(6)),
      scheduledAtSec: Number(scheduledAtSec.toFixed(6)),
      endSec: Number(actualEndSec.toFixed(6)),
      schedulingOffsetMs,
      vfxDriftMs: measuredDriftMs,
      ...(eventTimeMs !== null ? { eventTimeMs } : {}),
    });
    return { played: true, id, groupId: group.id, ...res, schedulingOffsetMs, vfxDriftMs: measuredDriftMs };
  }

  const ACTIVE_PLAY_STATES = new Set([
    'STATE_SURFACE_PANNING',
    'STATE_VEIN_DRIVE',
    'STATE_LAST_LIGHT',
  ]);

  function setMusicState(nextState, meta = {}) {
    const resolved = resolveAudioTarget(nextState).id;
    const targetState = MUSIC_SET.has(resolved) ? resolved : 'STATE_SURFACE_PANNING';
    const nextRival = meta.rivalId !== undefined ? (meta.rivalId || null) : musicMeta.rivalId;
    const nextRuleset = meta.ruleset !== undefined ? (meta.ruleset === 'classic' ? 'classic' : 'quartz') : musicMeta.ruleset;
    const prevState = musicState;
    const prevRival = musicMeta.rivalId;
    const prevRuleset = musicMeta.ruleset;
    const rebase = Boolean(meta.rebase);
    const changed = targetState !== prevState || nextRival !== prevRival || nextRuleset !== prevRuleset;

    if (!meta.keepSettlementCut) settlementCut = false;
    musicState = targetState;
    musicMeta = { rivalId: nextRival, ruleset: nextRuleset };

    if (changed || rebase) {
      const nowSec = ctx ? ctx.currentTime : 0;
      const canCommonBeat = !rebase
        && changed
        && ctx
        && graph
        && ctx.state === 'running'
        && shouldRunMusic()
        && ACTIVE_PLAY_STATES.has(prevState)
        && ACTIVE_PLAY_STATES.has(targetState)
        && prevState !== targetState
        && prevRival === nextRival
        && activeMusicGen
        && !activeMusicGen.retiring
        && lastBarSec > 0
        && lastBeatSec > 0
        && nextBarTime > nowSec + 0.02;

      motifCache = Object.create(null);

      if (canCommonBeat) {
        const minCut = nowSec + 0.02;
        const steps = Math.max(1, Math.ceil((minCut - lastBarOriginSec - 1e-6) / lastBeatSec));
        const cutSec = Math.min(nextBarTime, Number((lastBarOriginSec + steps * lastBeatSec).toFixed(6)));
        retireMusicGeneration(activeMusicGen, nowSec, Math.min(0.012, AUDIO.suspendRampMs / 1000), cutSec);
        pruneMusicVoices(nowSec);
        nextBarTime = cutSec;
        nextBarIndex = 0;
        lastTransitionCutSec = cutSec;
        lastTransitionMode = 'common_beat';
        ensureActiveMusicGen();
        if (musicState === 'STATE_LAST_LIGHT' && ambienceState === 'active_sluice') {
          stopAmbienceSources(Math.min(0.012, AUDIO.suspendRampMs / 1000));
        }
        if (shouldRunMusic() || shouldRunAmbience()) syncContinuousLoop();
      } else {
        lastTransitionCutSec = ctx ? Number(nowSec.toFixed(6)) : null;
        lastTransitionMode = rebase ? 'rebase' : 'hard_cut';
        if (ctx) retireMusicVoices(nowSec, Math.min(0.012, AUDIO.suspendRampMs / 1000), { resetBarIndex: true });
        else {
          activeMusicVoices.length = 0;
          activeMusicGen = null;
          retiringMusicGens.length = 0;
          nextBarTime = 0;
          nextBarIndex = 0;
        }
        if (musicState === 'STATE_LAST_LIGHT' && ambienceState === 'active_sluice') {
          stopAmbienceSources(Math.min(0.012, AUDIO.suspendRampMs / 1000));
        }
        if (shouldRunMusic() || shouldRunAmbience()) syncContinuousLoop();
      }
    } else if (shouldRunMusic() && schedulerTimer === null) {
      syncContinuousLoop();
    }
    return musicState;
  }

  function setAmbience(nextAmb) {
    const resolved = resolveAudioTarget(nextAmb).id;
    const targetBed = AMBIENCE_SET.has(resolved) ? resolved : 'title_bench';
    const unchanged = targetBed === ambienceState;
    ambienceState = targetBed;
    if (shouldRunAmbience()) {
      if (unchanged && activeAmbNodes.length > 0 && activeAmbGenGain && activeAmbRunningId === ambienceState) {
        return ambienceState;
      }
      startAmbienceIfEligible({ crossfade: true });
    } else {
      stopAmbienceSources(Math.min(0.012, AUDIO.suspendRampMs / 1000));
    }
    return ambienceState;
  }

  function setVolumes(next = {}) {
    if (next.sfxVolume !== undefined) sfxVolume = clamp01(next.sfxVolume, sfxVolume);
    if (next.musicVolume !== undefined) musicVolume = clamp01(next.musicVolume, musicVolume);
    if (next.ambienceVolume !== undefined) ambienceVolume = clamp01(next.ambienceVolume, ambienceVolume);
    if (graph && ctx) graph.setVolumes({ sfxVolume, musicVolume, ambienceVolume, immediate: Boolean(next.immediate) }, ctx.currentTime);
    syncContinuousLoop();
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (muted) {
      retirePlayGeneration('mute', AUDIO.suspendRampMs / 1000);
      if (graph && ctx) graph.setMuted(true, ctx.currentTime, AUDIO.suspendRampMs / 1000);
    } else {
      if (!paused && !isHidden()) {
        if (graph && ctx) {
          graph.ensureFreshPlayReverb();
          graph.setMuted(false, ctx.currentTime, AUDIO.suspendRampMs / 1000);
        }
        recoverContext();
        syncContinuousLoop();
      }
    }
    emitLog(muted ? 'audio_muted' : 'audio_unmuted', muted ? 'audio_muted' : 'audio_unmuted', { gain: muted ? 0 : 1 });
    return muted;
  }

  function cancelTrayRotate(fadeMs = 12) {
    const clampedMs = Math.max(4, Number(fadeMs) || 12);
    const cancelledEnvs = ctx
      ? retireMatchingGroups((g) => g.cue === 'tray_rotate', ctx.currentTime, clampedMs / 1000, 'cancel', 'cancel_tray_rotate')
      : 0;
    return { cancelled: cancelledEnvs > 0, cancelledEnvs, fadeMs: Math.round(clampedMs) };
  }

  function setMotionProfile(next) {
    motionProfile = next === 'reduced' ? 'reduced' : 'full';
    if (motionProfile === 'reduced') {
      cancelTrayRotate(10);
      if (ctx) retireMatchingGroups((g) => g.cue === 'tray_tumble', ctx.currentTime, 0.015, 'cancel', 'reduced_motion');
    }
  }

  function resetBeat1BWave() {
    beat1BTicksThisWave = 0;
    lastBeat1BTickMs = -Infinity;
  }

  function cancelBeat1B(fadeMs = AUDIO.beat1BCancelFadeMs) {
    beat1BTicksThisWave = 0;
    const clampedMs = Math.max(4, Number(fadeMs) || AUDIO.beat1BCancelFadeMs);
    if (ctx) {
      retireMatchingGroups(
        (g) => g.cue === 'beat1b_strike_tick' || g.cue === 'specimen_card_flip' || g.cue.startsWith('assay_outcome_'),
        ctx.currentTime,
        clampedMs / 1000,
        'cancel',
        'cancel_beat1b',
      );
    }
    if (graph && ctx) graph.fadeBeat1B(ctx.currentTime, clampedMs);
    emitLog('beat1b_cancel_fade', 'beat1b_cancel_fade', { fadeMs: clampedMs });
  }

  // W6-S5-04: Cancel future-scheduled tray_tumble clatters/Vein chime and play crisp 30ms cedar-settle click
  function cancelTumble(fadeMs = 25, cancelOpts = {}) {
    const clampedMs = Math.max(5, Number(fadeMs) || 25);
    const cancelledEnvs = ctx
      ? retireMatchingGroups((g) => g.cue === 'tray_tumble', ctx.currentTime, clampedMs / 1000, 'cancel', 'cancel_tumble')
      : 0;
    const emitClick = cancelOpts.silent !== true && cancelOpts.settleClick !== false;
    emitLog('tumble_cancel', 'tumble_cancel', {
      bus: 'sfxGameplayBus',
      fadeMs: Math.round(clampedMs),
      cancelledEnvs,
      settleClick: emitClick,
      gain: 0,
    });
    if (emitClick) {
      playCue('tumble_settle_click', { reason: 'skip_tumble' });
    }
    return { cancelled: cancelledEnvs > 0, cancelledEnvs, fadeMs: Math.round(clampedMs) };
  }

  function cancelSpecimenBonus(fadeMs = 12) {
    const ms = Math.max(4, Number(fadeMs) || 12);
    const n = ctx
      ? retireMatchingGroups((g) => g.cue === 'claim_specimen_bonus', ctx.currentTime, ms / 1000, 'cancel', 'cancel_specimen_bonus')
      : 0;
    return { cancelled: n > 0, cancelledEnvs: n, fadeMs: Math.round(ms) };
  }

  function cancelAllCeremonies() {
    cancelBeat1B(AUDIO.beat1BCancelFadeMs);
    cancelTrayRotate(12);
    cancelSpecimenBonus(12);
    if (ctx) retireMatchingGroups((g) => g.cue === 'tray_tumble', ctx.currentTime, 0.015, 'cancel', 'cancel_all_ceremonies');
  }

  // W4-S5-01: Immediate state cut on round expiry / mount cover so zero outgoing attacks bleed through 650/180ms dwell
  function cutForSettlement(reason = 'settlement') {
    settlementCut = true;
    paused = false;
    const fadeSec = Math.min(0.012, AUDIO.suspendRampMs / 1000);
    retirePlayGeneration(reason, fadeSec);
    if (graph && ctx && !muted && !isHidden()) {
      graph.ensureFreshPlayReverb();
      if (graph.getLevels().muted) graph.setMuted(false, ctx.currentTime, 0.005);
    }
    return true;
  }

  // Voluntary Pause: <= 15ms dry+wet retirement + 0% idle CPU hibernation + deliberate <= 55ms manual latch (W6-S5-10 / ERR-07)
  function suspendForPause(reason = 'manual') {
    const isManual = reason !== 'visibilitychange' && reason !== 'window_blur' && reason !== 'silent';
    paused = true;
    retirePlayGeneration('pause', Math.min(0.012, AUDIO.suspendRampMs / 1000));
    if (isManual) {
      playCue('sluice_veil_pause_shut', { reason, forceDry: true });
    }
    return true;
  }

  function resumeFromPause(reason = 'manual') {
    paused = false;
    if (!muted && !isHidden()) {
      if (graph && ctx) {
        graph.ensureFreshPlayReverb();
        if (graph.getLevels().muted) graph.setMuted(false, ctx.currentTime, 0.006);
      }
      recoverContext();
    }
    playCue('veil_resume_open', { reason });
    syncContinuousLoop();
    return true;
  }

  // Silent pause-exit for non-resume exits from S08_PAUSED_VEILED (Quit, Restart, Daily Save/Finish)
  function clearPauseState(opts = {}) {
    const wasPaused = paused;
    paused = false;
    if (!muted && !isHidden() && graph && ctx) {
      graph.ensureFreshPlayReverb();
      if (graph.getLevels().muted) graph.setMuted(false, ctx.currentTime, 0.006);
    }
    if (
      opts.sync !== false &&
      (wasPaused || (shouldRunMusic() && schedulerTimer === null) || (shouldRunAmbience() && activeAmbNodes.length === 0))
    ) {
      recoverContext();
      syncContinuousLoop();
    }
    return wasPaused;
  }

  // document.hidden / pagehide / hosted dialog: <= 15ms dry+wet retirement + ctx.suspend() + 0% idle CPU (W6-S5-10 / ERR-07)
  function suspendForHidden(reason = 'hidden', opts = {}) {
    const isHost = reason === 'scores' || reason === 'host';
    if (isHost) hostQuiet = true;
    else tabHidden = true;
    retirePlayGeneration(reason, AUDIO.suspendRampMs / 1000);
    if (suspendTimerId !== null) { clock.clearTimeout(suspendTimerId); suspendTimerId = null; }
    let contactDelayMs = 0;
    if (isHost && opts?.contactId && !tabHidden) {
      const res = playCue('ui_click', { id: opts.contactId, forceDry: true, allowHostContact: true });
      if (res?.played) contactDelayMs = 36;
    }
    if (graph && ctx) {
      graph.setMuted(true, ctx.currentTime + contactDelayMs / 1000, AUDIO.suspendRampMs / 1000);
      if (reason === 'pagehide') {
        try { ctx.suspend?.().catch?.(() => {}); } catch {}
      } else {
        suspendTimerId = clock.setTimeout(() => {
          suspendTimerId = null;
          if (isHidden() && ctx) {
            try { ctx.suspend?.().catch?.(() => {}); } catch {}
          }
        }, contactDelayMs + AUDIO.suspendRampMs + 1);
      }
    }
    emitLog(reason === 'pagehide' ? 'audio_suspend_pagehide' : 'audio_suspend_hidden', 'audio_suspend', { reason, gain: 0 });
    return true;
  }

  function resumeFromVisible(reason = 'visible') {
    if (reason === 'scores' || reason === 'host') hostQuiet = false;
    else tabHidden = false;
    if (isHidden()) return true;
    if (suspendTimerId !== null) { clock.clearTimeout(suspendTimerId); suspendTimerId = null; }
    // Keep play audio, reverb & AudioContext completely shut while still paused (W6-S5-10)
    if (paused) return true;
    if (graph && ctx && !muted) {
      graph.ensureFreshPlayReverb();
      graph.setMuted(false, ctx.currentTime, AUDIO.suspendRampMs / 1000);
      recoverContext();
    }
    syncContinuousLoop();
    return true;
  }

  function playSliderAudition(channel = 'sfx') {
    const cue = channel === 'music'
      ? 'audition_music_slider'
      : channel === 'ambience'
        ? 'audition_ambience_slider'
        : 'audition_sfx_slider';
    return playCue(cue, { forceDry: paused });
  }

  // Attach persistent gesture & iOS 'interrupted' recovery listeners (CD-WF4-10)
  function bindLifecycleListeners() {
    const on = (t, ev, fn, opt) => {
      if (!t?.addEventListener) return;
      t.addEventListener(ev, fn, opt);
      unbinds.push(() => t.removeEventListener(ev, fn, opt));
    };
    const onGesture = () => {
      if (!unlocked) unlock();
      else if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted') && !muted && !isHidden() && !paused) recoverContext();
    };
    if (doc) {
      on(doc, 'pointerdown', onGesture, { passive: true });
      on(doc, 'keydown', onGesture, { passive: true });
    }
    if (win) {
      on(win, 'pageshow', () => { if (!doc?.hidden) resumeFromVisible('visible'); });
      on(win, 'focus', () => { if (!doc?.hidden && !isHidden() && !paused && unlocked && !muted) recoverContext(); });
    }
  }
  bindLifecycleListeners();

  function audioList() {
    return {
      music: [...AUDIO_MANIFEST.music],
      ambience: [...AUDIO_MANIFEST.ambience],
      cues: [...AUDIO_MANIFEST.cues],
    };
  }

  function countScheduledFutureMusic(nowSec) {
    let future = 0;
    for (const v of activeMusicVoices) {
      if (v && v.startSec > nowSec + 1e-6 && v.endSec > nowSec + 1e-6) future++;
    }
    return future;
  }

  function getVoiceBudgetState() {
    const nowSec = ctx ? ctx.currentTime : 0;
    pruneSfxGroups(nowSec);
    pruneMusicVoices(nowSec);
    pruneRetiringMusicGens(nowSec);
    const activeGroups = activeSfxGroups.map((g) => ({
      id: g.id,
      cue: g.cue,
      isTrace: g.isTrace,
      priority: g.priority,
      bookedAtSec: g.bookedAtSec,
      startSec: g.firstStartSec,
      endSec: g.endSec,
      retiring: g.retiring,
      playGen: g.playGen,
      envCount: g.envs.length,
      wetSendCount: g.wetSends.length,
      sourceCount: g.sources.length,
    }));
    const revStats = graph ? graph.getReverbStats() : { retired: false, reverbRetiredCount: 0, lastRetireFadeMs: 0 };
    const activeParts = new Set();
    for (const v of activeMusicVoices) {
      if (v.startSec <= nowSec + 1e-6 && v.endSec > nowSec + 1e-6) activeParts.add(v.part);
    }
    return {
      playGeneration,
      musicGenId: activeMusicGen ? activeMusicGen.id : musicGenSeq,
      retiredMusicGenCount,
      scheduledFutureMusicCount: countScheduledFutureMusic(nowSec),
      maxSfxGroups: AUDIO.maxSfxVoices,
      maxTraceGroups: AUDIO.maxTraceStepVoices,
      maxMusicParts: AUDIO.maxMusicVoices,
      activeSfxGroups: activeSfxGroups.length,
      activeTraceGroups: activeSfxGroups.filter((g) => g.isTrace).length,
      activeMusicVoices: activeMusicVoices.length,
      activeMusicParts: activeParts.size,
      concurrentPeakSfxGroups,
      concurrentPeakTraceGroups,
      concurrentPeakMusicParts,
      stealCount,
      cancelCount,
      suppressedCount,
      reverbRetired: revStats.retired,
      reverbRetiredCount: revStats.reverbRetiredCount,
      lastRetireFadeMs: lastRetireFadeMs || revStats.lastRetireFadeMs,
      activeGroups,
      ledger: budgetLedger.slice(),
    };
  }

  function getDebugState() {
    const nowSec = ctx ? ctx.currentTime : 0;
    if (ctx) {
      pruneSfxGroups(nowSec);
      pruneMusicVoices(nowSec);
      pruneRetiringMusicGens(nowSec);
    }
    let activeTumbleVoiceCount = 0;
    let activeTraceGroupCount = 0;
    for (const g of activeSfxGroups) {
      if (g.isTrace) activeTraceGroupCount++;
      if (!g.retiring && g.cue === 'tray_tumble') activeTumbleVoiceCount += g.envs.length;
    }
    const revStats = graph ? graph.getReverbStats() : { retired: false, reverbRetiredCount: 0, lastRetireFadeMs: 0 };
    return {
      unlocked,
      muted,
      paused,
      hidden: isHidden(),
      tabHidden,
      hostQuiet,
      settlementCut,
      sfxVolume,
      musicVolume,
      ambienceVolume,
      motionProfile,
      musicState,
      musicMeta: { ...musicMeta },
      ambienceState,
      rivalId: musicMeta.rivalId,
      ruleset: musicMeta.ruleset,
      playGeneration,
      musicGenId: activeMusicGen ? activeMusicGen.id : musicGenSeq,
      retiredMusicGenCount,
      scheduledFutureMusicCount: countScheduledFutureMusic(nowSec),
      lastTransitionCutSec,
      lastTransitionMode,
      nextBarIndex,
      nextBarTime,
      schedulerActive: schedulerTimer !== null,
      activeAmbienceNodeCount: activeAmbNodes.length,
      activeTumbleVoiceCount,
      activeSfxGroupCount: activeSfxGroups.length,
      activeTraceGroupCount,
      activeMusicVoiceCount: activeMusicVoices.length,
      concurrentPeakSfxGroups,
      concurrentPeakTraceGroups,
      concurrentPeakMusicParts,
      stealCount,
      cancelCount,
      suppressedCount,
      reverbRetired: revStats.retired,
      reverbRetiredCount: revStats.reverbRetiredCount,
      lastRetireFadeMs: lastRetireFadeMs || revStats.lastRetireFadeMs,
      ctxState: ctx ? ctx.state : 'uninitialized',
      beat1BTicksThisWave,
    };
  }

  function destroy() {
    destroyed = true;
    if (suspendTimerId !== null) { clock.clearTimeout(suspendTimerId); suspendTimerId = null; }
    retirePlayGeneration('destroy', 0.01);
    while (unbinds.length) { try { unbinds.pop()(); } catch {} }
    if (ctx) {
      try { ctx.onstatechange = null; } catch {}
      try { ctx.close?.().catch?.(() => {}); } catch {}
    }
    ctx = null;
    graph = null;
  }

  return {
    unlock,
    playCue,
    setMusicState,
    setAmbience,
    setVolumes,
    setMuted,
    setMotionProfile,
    resetBeat1BWave,
    cancelBeat1B,
    cancelTumble,
    cancelTrayRotate,
    cancelSpecimenBonus,
    cancelAllCeremonies,
    cutForSettlement,
    suspendForPause,
    resumeFromPause,
    clearPauseState,
    suspendForHidden,
    resumeFromVisible,
    playSliderAudition,
    recoverContext,
    audioList,
    audioRender: (name, seconds, wantWav, opts) => renderAudioOffline(name, seconds, wantWav, opts),
    getVoiceBudgetState,
    getDebugState,
    destroy,
  };
}

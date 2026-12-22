// Unified window.__game Inspection, Deterministic Clock & HSAR Audio Probe Contract.
// Authoritative spec: WF-6 CONTRACT.md §3C, WF-3 §5C, W2-S5-03, W6-S6-02.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { AUDIO, GRAPHICS_QUALITY } from './config.js';
import { gameClock } from './clock.js';
import { AUDIO_MANIFEST, renderAudioOffline } from './audio.js';
import { evaluatePhaseCoverageGate } from './rig.js';

export const GAME_HOOKS_VERSION = '1.1.0-wave3';

// Canonical WF-4 / WF-6 §3C audio target manifest (6 music states, 4 ambience beds, 24 cues).
export const CANONICAL_AUDIO_LIST = AUDIO_MANIFEST;

export function createGameHooks(controller, options = {}) {
  if (!controller || typeof controller !== 'object') {
    throw new TypeError('createGameHooks requires a game controller object');
  }
  const clock = options.clock || controller.clock || gameClock;
  const audioLog = [];
  let audioEngine = options.audioEngine || null;
  let renderCallSeq = 0;

  function logAudio(event, meta = {}) {
    const m = meta && typeof meta === 'object' ? { ...meta } : {};
    const entry = {
      event: String(event || ''),
      cue: String(m.cue || event || ''),
      tMs: Number(clock.now().toFixed(2)),
      bus: String(m.bus || 'sfxUiBus'),
      state: String(m.state || ''),
      pan: Number.isFinite(m.pan) ? m.pan : 0,
      pitchRatio: Number.isFinite(m.pitchRatio) ? m.pitchRatio : 1,
      gain: Number.isFinite(m.gain) ? m.gain : 0,
      muted: Boolean(m.muted),
      vfxDriftMs: Number.isFinite(m.vfxDriftMs) ? m.vfxDriftMs : 0,
      meta: m,
    };
    audioLog.push(entry);
    if (audioLog.length > 256) audioLog.shift();
    return entry;
  }

  function clearAudioLog() {
    audioLog.length = 0;
  }

  function attachAudioEngine(engine) {
    audioEngine = engine || null;
  }

  function getAudioList() {
    if (audioEngine && typeof audioEngine.audioList === 'function') {
      return audioEngine.audioList();
    }
    return {
      music: [...CANONICAL_AUDIO_LIST.music],
      ambience: [...CANONICAL_AUDIO_LIST.ambience],
      cues: [...CANONICAL_AUDIO_LIST.cues],
    };
  }

  function mergeAudioRenderOpts(opts = {}) {
    const fv = typeof globalThis !== 'undefined' && globalThis.__FV && typeof globalThis.__FV === 'object'
      ? globalThis.__FV
      : {};
    const ov = opts && typeof opts === 'object' ? opts : {};
    const explicitSeed = ov.seed !== undefined ? ov.seed : fv.seed;
    const seed = explicitSeed !== undefined ? explicitSeed : ++renderCallSeq;
    const merged = {
      sfxVolume: AUDIO.defaultSfxVolume,
      musicVolume: AUDIO.defaultMusicVolume,
      masterVolume: 1.0,
      ...fv,
      ...ov,
      seed,
    };
    if (merged.ambienceVolume === undefined) {
      merged.ambienceVolume = merged.musicVolume ?? AUDIO.defaultAmbienceVolume;
    }
    return merged;
  }

  async function audioRender(name, seconds = 2.0, wantWav = false, opts = {}) {
    const merged = mergeAudioRenderOpts(opts);
    if (audioEngine && typeof audioEngine.audioRender === 'function') {
      return audioEngine.audioRender(name, seconds, wantWav, merged);
    }
    return renderAudioOffline(name, seconds, wantWav, merged);
  }

  const hooks = {
    version: GAME_HOOKS_VERSION,
    get ready() {
      return Boolean(controller.isReady());
    },
    isIdle() {
      return Boolean(controller.isIdle());
    },
    seed(n) {
      return controller.setSeed(n);
    },
    getState() {
      return controller.getState();
    },
    getLayoutMetrics() {
      return controller.getLayoutMetrics();
    },
    getRenderStats() {
      const st = controller.getRenderStats();
      if (!st || typeof st !== 'object') {
        return {
          renderer: 'canvas25d',
          graphicsQualitySetting: GRAPHICS_QUALITY.defaultMode,
          resolvedQualityTier: '25d',
          blenderMeshesLoaded: false,
          meshPieceCount: 0,
          envMapActive: false,
        };
      }
      const rendererName = st.renderer || 'canvas25d';
      const resolvedQualityTier =
        st.resolvedQualityTier || (rendererName === 'webgl3d' ? (st.qualityTier || 'ultra') : '25d');
      return {
        renderer: rendererName,
        graphicsQualitySetting: st.graphicsQualitySetting || GRAPHICS_QUALITY.defaultMode,
        resolvedQualityTier,
        blenderMeshesLoaded: Boolean(st.blenderMeshesLoaded),
        meshPieceCount: Number.isFinite(st.meshPieceCount) ? st.meshPieceCount : 0,
        envMapActive: Boolean(st.envMapActive),
        ...st,
      };
    },
    getAudioLog() {
      return audioLog.map((e) => ({ ...e, meta: { ...e.meta } }));
    },
    clearAudioLog,
    logAudio,
    attachAudioEngine,
    audioList: getAudioList,
    audioRender,
    step(ms) {
      return controller.step(ms);
    },
    act(verb, payload) {
      return controller.act(verb, payload);
    },
    evaluatePhaseCoverageGate,
  };

  return hooks;
}

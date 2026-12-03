// Unified window.__game Inspection, Deterministic Clock & HSAR Audio Probe Contract.
// Authoritative spec: WF-6 CONTRACT.md §3C, WF-3 §5C, W2-S5-03, W6-S6-02.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { AUDIO } from './config.js';
import { gameClock } from './clock.js';

export const GAME_HOOKS_VERSION = '1.0.0-wave2';

// Canonical WF-4 / WF-6 §3C audio target manifest (6 music states, 4 ambience beds, 24 cues).
// Wave 3's src/js/audio.js binds directly into these exact names via attachAudioEngine().
export const CANONICAL_AUDIO_LIST = Object.freeze({
  music: Object.freeze([
    'STATE_TITLE_PORCH',
    'STATE_SOLO_FLOW',
    'STATE_RELAXED_STUDY',
    'STATE_RIVAL_BOONE_HOLLOWAY',
    'STATE_RIVAL_VANCE_MERCER',
    'STATE_LAST_LIGHT',
  ]),
  ambience: Object.freeze([
    'porch_creek_soft',
    'sluice_water_bed',
    'thermal_steam_hush',
    'ouachita_dusk_wind',
  ]),
  cues: Object.freeze([
    'sluice_latch_open',
    'cube_tumble_clatter',
    'veil_pause_shut',
    'veil_resume_open',
    'tray_rotate_detent',
    'trace_step_1',
    'trace_step_2',
    'trace_step_vein',
    'trace_peel',
    'claim_tier1',
    'claim_tier2_vein',
    'claim_tier3_bridge',
    'claim_specimen_chime',
    'reject_too_short',
    'reject_already_claimed',
    'reject_not_in_list',
    'rival_pip_soft',
    'last_light_entry',
    'last_light_escapement',
    'expiry_gong',
    'beat1b_strike_tick',
    'assay_outcome_win',
    'assay_outcome_loss',
    'nk07_crystal_chime',
  ]),
});

export function createGameHooks(controller, options = {}) {
  if (!controller || typeof controller !== 'object') {
    throw new TypeError('createGameHooks requires a game controller object');
  }
  const clock = options.clock || controller.clock || gameClock;
  const audioLog = [];
  let audioEngine = options.audioEngine || null;

  function logAudio(event, meta = {}) {
    const entry = {
      event: String(event || ''),
      tMs: Number(clock.now().toFixed(2)),
      meta: meta && typeof meta === 'object' ? { ...meta } : {},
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
    const merged = {
      sfxVolume: AUDIO.defaultSfxVolume,
      musicVolume: AUDIO.defaultMusicVolume,
      ambienceVolume: AUDIO.defaultMusicVolume,
      masterVolume: 1.0,
      seed: 1,
      ...fv,
      ...(opts && typeof opts === 'object' ? opts : {}),
    };
    return merged;
  }

  async function audioRender(name, seconds = 2.0, wantWav = false, opts = {}) {
    const merged = mergeAudioRenderOpts(opts);
    if (audioEngine && typeof audioEngine.audioRender === 'function') {
      return audioEngine.audioRender(name, seconds, wantWav, merged);
    }
    return {
      ok: false,
      phase: 'wave2_audio_pending',
      name: String(name || ''),
      seconds: Number(seconds) || 0,
      wantWav: Boolean(wantWav),
      opts: merged,
      peak: 0,
      rms: 0,
    };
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
      return controller.getRenderStats();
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
  };

  return hooks;
}

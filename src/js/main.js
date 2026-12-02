// Quartz Scramble scaffold entrypoint (replaced across WF-7 Waves 1-4).
const state = {
  screen: 'S02_TITLE_BENCH',
  seed: 1,
  ready: true,
};

window.__game = {
  version: '0.1.0-scaffold',
  ready: true,
  isIdle: () => true,
  seed(n) { state.seed = Number(n) || 1; return state.seed; },
  getState: () => ({ ...state }),
  getLayoutMetrics: () => ({ vw: window.innerWidth, vh: window.innerHeight }),
  getRenderStats: () => ({ atlasVramBytes: 0, totalCanvasVramBytes: 0, shadowBlurCalls: 0, activeMotes: 0, rafTicks: 0 }),
  getAudioLog: () => [],
  audioList: () => ({ music: [], ambience: [], cues: [] }),
  step: () => true,
  act: () => ({ ok: true }),
};

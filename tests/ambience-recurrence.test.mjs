// W4-S5-03 / W6-S5-17 Playwright Regression: porch-bed-recurrence & qs5-water-repeat.
// Renders all 4 outdoor ambience beds (plus soundtrack-off Study) in 30s 44.1 kHz stereo
// via Chromium OfflineAudioContext, checks normalized per-channel overlap autocorrelation
// across 1.8-2.2s, 3.8-4.2s, and 5.8-6.2s, verifies RMS/headroom/determinism, and exercises
// live soundtrack-off Study + Timed Solo Last Light cut on desktop & mobile.

function decodeStereoWav(base64) {
  const buf = Buffer.from(base64, 'base64');
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bits = buf.readUInt16LE(34);
  if (channels !== 2 || bits !== 16) throw new Error(`Unexpected WAV format: ${channels}ch ${bits}bit`);
  let pos = 12;
  let dataStart = -1;
  let dataLen = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const sz = buf.readUInt32LE(pos + 4);
    if (id === 'data') { dataStart = pos + 8; dataLen = sz; break; }
    pos += 8 + sz;
  }
  if (dataStart < 0) throw new Error('WAV missing data chunk');
  const n = Math.floor(dataLen / 4);
  const L = new Float64Array(n);
  const R = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = buf.readInt16LE(dataStart + i * 4) / 32768;
    R[i] = buf.readInt16LE(dataStart + i * 4 + 2) / 32768;
  }
  return { sampleRate, L, R };
}

function normCorr(arr, startOffset, lag) {
  const n = arr.length - startOffset - lag;
  let dot = 0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const a = arr[startOffset + i];
    const b = arr[startOffset + i + lag];
    dot += a * b;
    s1 += a * a;
    s2 += b * b;
  }
  const denom = Math.sqrt(s1 * s2);
  return denom > 1e-18 ? dot / denom : 0;
}

function sweepBand(L, R, sr, loSec, hiSec, stepMs) {
  let maxAbs = 0;
  let atSec = loSec;
  let bestLR = [0, 0];
  for (let ms = Math.round(loSec * 1000); ms <= Math.round(hiSec * 1000); ms += stepMs) {
    const lag = Math.round((ms / 1000) * sr);
    const cL = normCorr(L, sr, lag);
    const cR = normCorr(R, sr, lag);
    const m = Math.max(Math.abs(cL), Math.abs(cR));
    if (m > maxAbs) {
      maxAbs = m;
      atSec = ms / 1000;
      bestLR = [Number(cL.toFixed(5)), Number(cR.toFixed(5))];
    }
  }
  return { maxAbs: Number(maxAbs.toFixed(5)), atSec, lr: bestLR };
}

export const tests = [
  {
    name: 'W4-S5-03: 30s stereo ambience beds break 2s/4s/6s recurrence (<0.50) with preserved RMS, determinism, and headroom',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
      const beds = [
        { name: 'title_bench', opts: { seed: 1 } },
        { name: 'active_sluice', opts: { seed: 1 } },
        { name: 'relaxed_creek_bed', opts: { seed: 1 } },
        { name: 'relaxed_creek_bed', label: 'relaxed_creek_bed (musicVolume=0)', opts: { seed: 1, musicVolume: 0, ambienceVolume: 0.55 } },
        { name: 'assay_porch', opts: { seed: 1 } },
      ];

      let creekWav1 = null;
      for (const spec of beds) {
        const lbl = spec.label || spec.name;
        const r = await t.game('audioRender', spec.name, 30, true, spec.opts);
        t.equal(r.ok, true, `${lbl}: offline 30s render succeeded`);
        t.expect(typeof r.wav === 'string' && r.wav.length > 1000, `${lbl}: returned stereo WAV`);
        t.equal(r.clippedSamples, 0, `${lbl}: zero clipped samples`);
        t.equal(r.longestSilence, 0, `${lbl}: continuous non-silent bed`);
        t.expect(r.rmsDb >= -43.5 && r.rmsDb <= -38.5, `${lbl}: comparable quiet RMS (${r.rmsDb} dB in [-43.5, -38.5])`);
        t.expect(r.peak > 0.015 && r.peak < 0.08, `${lbl}: quiet headroom preserved (peak=${r.peak})`);
        t.expect(r.stereo >= 0.14, `${lbl}: stereo separation preserved (${r.stereo})`);

        const { sampleRate: sr, L, R } = decodeStereoWav(r.wav);
        t.equal(sr, 44100, `${lbl}: 44100 Hz render`);

        const at2L = Math.abs(normCorr(L, sr, Math.round(2.0 * sr)));
        const at2R = Math.abs(normCorr(R, sr, Math.round(2.0 * sr)));
        const at4L = Math.abs(normCorr(L, sr, Math.round(4.0 * sr)));
        const at4R = Math.abs(normCorr(R, sr, Math.round(4.0 * sr)));
        const at6L = Math.abs(normCorr(L, sr, Math.round(6.0 * sr)));
        const at6R = Math.abs(normCorr(R, sr, Math.round(6.0 * sr)));

        const band2 = sweepBand(L, R, sr, 1.80, 2.20, 10);
        const band4 = sweepBand(L, R, sr, 3.80, 4.20, 20);
        const band6 = sweepBand(L, R, sr, 5.80, 6.20, 20);

        t.log(`${lbl}: rms=${r.rmsDb}dB peak=${r.peak} @2s=${at2L.toFixed(4)}/${at2R.toFixed(4)} max1.8-2.2=${band2.maxAbs}@${band2.atSec}s max3.8-4.2=${band4.maxAbs}@${band4.atSec}s max5.8-6.2=${band6.maxAbs}@${band6.atSec}s`);

        t.expect(Math.max(at2L, at2R) < 0.15, `${lbl}: exact 2.00s lag |corr| < 0.15 (got L=${at2L.toFixed(4)}, R=${at2R.toFixed(4)})`);
        t.expect(band2.maxAbs < 0.50, `${lbl}: 1.8-2.2s sweep max |corr| < 0.50 (got ${band2.maxAbs} @ ${band2.atSec}s)`);
        t.expect(Math.max(at4L, at4R) < 0.25 && band4.maxAbs < 0.50, `${lbl}: 4s region max |corr| < 0.50 (got ${band4.maxAbs})`);
        t.expect(Math.max(at6L, at6R) < 0.25 && band6.maxAbs < 0.50, `${lbl}: 6s region max |corr| < 0.50 (got ${band6.maxAbs})`);

        if (spec.name === 'relaxed_creek_bed' && !spec.label) creekWav1 = r.wav;
      }

      // Deterministic seeded rerender check
      const creekRepeat = await t.game('audioRender', 'relaxed_creek_bed', 30, true, { seed: 1 });
      t.equal(creekRepeat.wav, creekWav1, 'seeded offline ambience render is bit-identical across rerenders');
    },
  },
  {
    name: 'W4-S5-03: live soundtrack-off Study continuity, active water exclusion, Last Light cut & Pause teardown',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
      await p.evaluate(() => { window.__game.step(0); });

      // Open Settings, set musicVolume=0 while keeping ambienceVolume=0.55 (soundtrack-off Study)
      await p.click('#btn-nav-settings');
      await p.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS', null, { timeout: 5000 });
      await p.evaluate(() => {
        const m = document.getElementById('set-music-range');
        m.value = '0';
        m.dispatchEvent(new Event('input', { bubbles: true }));
        const a = document.getElementById('set-ambience-range');
        a.value = '55';
        a.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await p.click('#btn-s05-close');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });

      // Start Relaxed Study and simulate a long untimed session (120 s stepped cleanly)
      await p.evaluate(() => {
        window.__game.act('startRelaxed', { gridSize: 4, ruleset: 'quartz', seed: 42, skipVeil: true });
        for (let i = 0; i < 6; i++) window.__game.step(20000);
      });
      await t.waitFrames(2);
      await t.shot(`w4-b04-study-soundtrack-off-${t.viewport}`);
      const studySt = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(studySt.unlocked, true, `[${t.viewport}] Study audio unlocked`);
      t.equal(studySt.musicVolume, 0, `[${t.viewport}] soundtrack-off musicVolume=0`);
      t.equal(studySt.schedulerActive, false, `[${t.viewport}] soundtrack-off Study keeps music scheduler halted`);
      t.equal(studySt.ambienceState, 'relaxed_creek_bed', `[${t.viewport}] Study selects relaxed_creek_bed`);
      t.expect(studySt.activeAmbienceNodeCount > 0, `[${t.viewport}] Study creek bed stays active across long untimed session`);

      // Pause cleanly stops all ambience nodes
      await p.click('#btn-pause');
      await p.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED', null, { timeout: 5000 });
      const studyPaused = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(studyPaused.activeAmbienceNodeCount, 0, `[${t.viewport}] Pause cuts Study ambience cleanly`);

      // Start Timed Solo -> active_sluice runs dry, then Last Light cuts active_sluice to 0
      await p.evaluate(() => {
        window.__game.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
      });
      const soloActive = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(soloActive.ambienceState, 'active_sluice', `[${t.viewport}] Timed Solo uses dry active_sluice`);
      t.expect(soloActive.activeAmbienceNodeCount > 0, `[${t.viewport}] active_sluice active before Last Light`);

      await p.evaluate(() => { window.__game.act('setTimeRemaining', 25000); });
      const soloLL = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(soloLL.musicState, 'STATE_LAST_LIGHT', `[${t.viewport}] Timed Solo entered Last Light`);
      t.equal(soloLL.activeAmbienceNodeCount, 0, `[${t.viewport}] Last Light cuts active_sluice cleanly to 0`);
    },
  },
];

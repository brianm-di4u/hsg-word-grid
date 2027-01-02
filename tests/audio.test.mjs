// Playwright Chromium Audio Verification Suite for W6-S6-02-PROBE (W4-S4-01, W6-S6-02).
// Verifies live first-gesture WebAudio unlock, mute & musicVolume=0 CPU hibernation,
// voluntary Pause halt + <=300ms slider audition (without restarting Pause music),
// visibilitychange(hidden) 15ms suspend, Beat 1B >= 48ms / <= 16 tick throttle & 40ms cancel fade,
// deterministic OfflineAudioContext render + RIFF WAV export, window.__FV merge, and
// zero clipping (< 0.92 target / < 0.95 gate) at full 1.0/1.0 volume across all targets & mixes.

const WAIT_DICT_TIMEOUT = 10000;

async function waitBootReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady && window.__game.getState().headingFontSettled),
    null,
    { timeout: WAIT_DICT_TIMEOUT },
  );
  await t.waitForStable();
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

// Rich vowel/consonant 4x4 tray producing 382 ENABLE words & 62 deterministic Mercer claims at seed 707
// (synced after W5-B01 / W6-S3-03 rebalanced rival length-weights and capture curves),
// driving Beat 1B visual stride down to ~21ms (< 48ms audio throttle) and > 16 visual ticks.
const DENSE_RIVAL_4X4 = [
  'S', 'T', 'A', 'R',
  'E', 'N', 'D', 'I',
  'P', 'O', 'L', 'S',
  'C', 'A', 'R', 'E',
];

const MERCER_SHARED_WORDS = [
  'SLOE', 'IRATE', 'DOPES', 'DOLES', 'DOLE', 'COPES', 'ENDS', 'CAPON', 'POLES', 'ARES',
  'SNAILS', 'ELOPE', 'ELOPES', 'CAROL', 'ALES', 'PENS', 'SLOPE', 'SLOPES', 'APES', 'PETS',
  'TANS', 'DONATES', 'COLS', 'SNORE', 'SNORES', 'ANTES', 'COLA', 'PORES', 'IDOLS', 'NEST',
  'ALOES', 'COALS', 'RELIANT', 'STAID', 'ROES', 'IDLER',
];

export const tests = [
  {
    name: 'audio: first-gesture unlock, mute/zero-music hibernation, Pause halt + slider audition & visibility suspend',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);

      // 1. Pre-gesture state: AudioContext uninitialized & scheduler inactive (0% idle pre-gesture CPU)
      const before = await t.state();
      t.equal(before.muted, false, 'Audio starts unmuted');
      t.equal(before.sfxVolume, 0.85, 'Default SFX volume === 0.85 (OQ-WF6-07)');
      t.equal(before.musicVolume, 0.55, 'Default Music volume === 0.55 (OQ-WF6-07)');
      t.equal(before.audioState.unlocked, false, 'Audio remains locked prior to first user gesture');
      t.equal(before.audioState.schedulerActive, false, 'Music scheduler inactive prior to gesture');
      t.equal(before.audioState.ctxState, 'uninitialized', 'AudioContext not created before gesture');

      // 2. Real user click gesture (#btn-quick-dig) unlocks WebAudio, starts music & dry active_sluice ambience
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 5000 },
      );
      await t.waitForStable();

      const active = await t.state();
      t.equal(active.audioState.unlocked, true, 'First click unlocks WebAudio');
      t.equal(active.audioState.ctxState, 'running', 'Live AudioContext enters running state');
      t.equal(active.audioState.schedulerActive, true, 'Music scheduler runs during active unmuted play');
      t.equal(active.audioState.musicState, 'STATE_SURFACE_PANNING', 'Active play uses STATE_SURFACE_PANNING');
      t.equal(active.audioState.ambienceState, 'active_sluice', 'Active play uses dry active_sluice ambience (CD-WF4-11)');
      t.expect(active.audioState.activeAmbienceNodeCount > 0, 'Ambience nodes active during unmuted play');

      const bootLog = await t.game('getAudioLog');
      const openEv = bootLog.find((e) => e.cue === 'sluice_veil_open');
      t.expect(Boolean(openEv), 'sluice_veil_open logged on sluice launch');
      t.expect(
        typeof openEv.tMs === 'number' && typeof openEv.bus === 'string' && typeof openEv.pitchRatio === 'number' && typeof openEv.gain === 'number',
        'getAudioLog() emits complete WF-4 telemetry fields',
      );

      // 3. Mute hibernation: halts music scheduler & disconnects ambience completely (0% muted CPU, CD-WF4-10)
      await t.page.click('#btn-mute');
      await t.waitFrames(1);
      const mutedSt = await t.state();
      t.equal(mutedSt.muted, true, 'Mute button toggles muted === true');
      t.equal(mutedSt.audioState.schedulerActive, false, 'Mute stops 25ms music scheduler completely');
      t.equal(mutedSt.audioState.activeAmbienceNodeCount, 0, 'Mute disconnects all ambience nodes');

      // Unmute restores music scheduler & ambience
      await t.page.click('#btn-mute');
      await t.waitFrames(1);
      const unmutedSt = await t.state();
      t.equal(unmutedSt.muted, false, 'Second Mute click restores muted === false');
      t.equal(unmutedSt.audioState.schedulerActive, true, 'Unmute restarts music scheduler');
      t.expect(unmutedSt.audioState.activeAmbienceNodeCount > 0, 'Unmute reconnects ambience nodes');

      // 4. Voluntary Pause halt + <= 300ms slider audition without restarting continuous Pause music (ERR-07)
      await t.game('clearAudioLog');
      await t.page.click('#btn-pause');
      await t.waitFrames(1);
      const pausedSt = await t.state();
      t.equal(pausedSt.screen, 'S08_PAUSED_VEILED', 'Pause enters S08_PAUSED_VEILED');
      t.equal(pausedSt.audioState.paused, true, 'Audio engine enters paused state');
      t.equal(pausedSt.audioState.schedulerActive, false, 'ERR-07: Pause halts continuous music scheduler (0% Pause CPU)');
      t.equal(pausedSt.audioState.activeAmbienceNodeCount, 0, 'ERR-07: Pause disconnects ambience sources');
      const pauseLog = await t.game('getAudioLog');
      t.expect(pauseLog.some((e) => e.cue === 'sluice_veil_pause_shut'), 'Pause plays non-blocking 55ms shut foley');

      // Open Pause Options tab and adjust SFX + Music + Ambience sliders -> audition cues fire while scheduler stays halted!
      await t.page.click('#ptab-options');
      await t.waitFrames(1);
      await t.game('clearAudioLog');
      await t.page.evaluate(() => {
        const sfx = document.getElementById('pause-sfx-range');
        sfx.value = '70';
        sfx.dispatchEvent(new Event('change', { bubbles: true }));
        const mus = document.getElementById('pause-music-range');
        mus.value = '40';
        mus.dispatchEvent(new Event('change', { bubbles: true }));
        const amb = document.getElementById('pause-ambience-range');
        amb.value = '65';
        amb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.waitFrames(1);

      const afterPauseSliders = await t.state();
      const audLog = await t.game('getAudioLog');
      const sfxAud = audLog.find((e) => e.cue === 'audition_sfx_slider');
      const musAud = audLog.find((e) => e.cue === 'audition_music_slider');
      const ambAud = audLog.find((e) => e.cue === 'audition_ambience_slider');
      t.expect(Boolean(sfxAud && sfxAud.gain > 0), 'ERR-07: SFX slider fires <= 300ms audition cue in S08 Pause');
      t.expect(Boolean(musAud && musAud.gain > 0), 'ERR-07: Music slider fires <= 300ms audition cue in S08 Pause');
      t.expect(Boolean(ambAud && ambAud.gain > 0), 'Ambience slider fires <= 300ms audition cue in S08 Pause');
      t.equal(afterPauseSliders.sfxVolume, 0.7, 'SFX slider persisted 0.70');
      t.equal(afterPauseSliders.musicVolume, 0.4, 'Music slider persisted 0.40');
      t.equal(afterPauseSliders.ambienceVolume, 0.65, 'Ambience slider persisted 0.65');
      t.equal(afterPauseSliders.audioState.schedulerActive, false, 'Slider audition does NOT restart continuous Pause music');
      t.equal(afterPauseSliders.audioState.activeAmbienceNodeCount, 0, 'Slider audition leaves Pause ambience disconnected');

      // Independent Music vs Ambience hibernation: music=0 keeps ambience active; both 0 hibernates both!
      await t.page.evaluate(() => {
        const mus = document.getElementById('pause-music-range');
        mus.value = '0';
        mus.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      const zeroMusSt = await t.state();
      t.equal(zeroMusSt.screen, 'S07_ACTIVE_PLAY', 'Resumed to S07_ACTIVE_PLAY');
      t.equal(zeroMusSt.audioState.schedulerActive, false, 'musicVolume === 0 keeps music scheduler halted');
      t.expect(zeroMusSt.audioState.activeAmbienceNodeCount > 0, 'musicVolume === 0 keeps Ambience active when ambienceVolume > 0');

      await t.page.click('#btn-pause');
      await t.page.click('#ptab-options');
      await t.page.evaluate(() => {
        const amb = document.getElementById('pause-ambience-range');
        amb.value = '0';
        amb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      const bothZeroSt = await t.state();
      t.equal(bothZeroSt.audioState.schedulerActive, false, 'Both 0% keeps music scheduler halted');
      t.equal(bothZeroSt.audioState.activeAmbienceNodeCount, 0, 'ambienceVolume === 0 disconnects ambience');

      // Restore music & ambience volumes to 55% via Pause Options and resume -> both return cleanly
      await t.page.click('#btn-pause');
      await t.page.click('#ptab-options');
      await t.page.evaluate(() => {
        const mus = document.getElementById('pause-music-range');
        mus.value = '55';
        mus.dispatchEvent(new Event('change', { bubbles: true }));
        const amb = document.getElementById('pause-ambience-range');
        amb.value = '55';
        amb.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      const restoredSt = await t.state();
      t.equal(restoredSt.audioState.schedulerActive, true, 'Restoring musicVolume > 0 restarts scheduler cleanly');
      t.expect(restoredSt.audioState.activeAmbienceNodeCount > 0, 'Restoring ambienceVolume > 0 restarts ambience cleanly');

      // 5. document.visibilitychange(hidden) suspends AudioContext after 15ms ramp + 0% background CPU
      await t.game('act', 'freezeFx', true);
      await t.game('clearAudioLog');
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await stepMs(t, 25, 25);
      await t.page.waitForFunction(
        () => window.__game.getState().audioState.ctxState === 'suspended',
        null,
        { timeout: 3000 },
      );
      const hiddenSt = await t.state();
      t.equal(hiddenSt.audioState.hidden, true, 'visibilitychange(hidden) sets hidden === true');
      t.equal(hiddenSt.audioState.schedulerActive, false, 'visibilitychange(hidden) halts scheduler');
      t.equal(hiddenSt.audioState.activeAmbienceNodeCount, 0, 'visibilitychange(hidden) disconnects ambience');
      t.equal(hiddenSt.audioState.ctxState, 'suspended', 'visibilitychange(hidden) suspends live AudioContext');
      t.expect((await t.game('getAudioLog')).some((e) => e.event === 'audio_suspend_hidden'), 'audio_suspend_hidden logged');

      // Restore document.hidden
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    },
  },
  {
    name: 'audio: Beat 1B >= 48ms minimum interval (<= 16 ticks) & 40ms cancel fade on early Replay (ERR-01, CD-WF6-06)',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);

      // Unlock WebAudio with a real click before freezing clock
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().audioState.unlocked, null, { timeout: 5000 });
      await t.game('act', 'freezeFx', true);

      // Mount dense 4x4 Rival board vs Arthur "Old Seam" Mercer (Tier 4 -> high overlap!)
      await t.game('act', 'setForcedBoard', {
        faces: DENSE_RIVAL_4X4,
        veinIndices: [0, 10],
        mode: 'rival',
        rivalId: 'mercer',
        durationSec: 180,
        seed: 707,
      });

      // Claim 36 exact words shared with Mercer's deterministic seed-707 plan ->
      // visual stride = min(45, floor(760/36)) = 21ms (< 48ms audio throttle) & 36 visual ticks (> 16 cap)!
      const claimStats = await t.page.evaluate((words) => {
        let claimed = 0;
        let sawRankUpCue = false;
        for (const word of words) {
          const beforeCount = window.__game.getState().wordCount;
          const prevRank = window.__game.getState().rank;
          window.__game.act('typeWord', { word, submit: true });
          const after = window.__game.getState();
          if (after.wordCount > beforeCount) {
            claimed++;
            if (after.rank && after.rank !== prevRank) {
              if (window.__game.getAudioLog().some((e) => e.cue === 'assay_rank_up')) sawRankUpCue = true;
            }
          }
        }
        return { claimed, score: window.__game.getState().score, rank: window.__game.getState().rank, sawRankUpCue };
      }, MERCER_SHARED_WORDS);
      t.equal(claimStats.claimed, MERCER_SHARED_WORDS.length, `Claimed all ${MERCER_SHARED_WORDS.length} shared words (score=${claimStats.score}, rank=${claimStats.rank})`);
      t.expect(Boolean(claimStats.rank), `Crossing Assay Rank threshold succeeds cleanly without crash (rank=${claimStats.rank})`);
      t.equal(claimStats.sawRankUpCue, true, 'assay_rank_up cue fires when crossing Pebble rank');

      // Finish round into S10 Beat 1A -> Beat 1B -> Beat 1C and step in fine 10ms increments
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound', { immediateAssay: true });
      const s10 = await t.state();
      const contestedCount = s10.rivalSettlement?.contestedCount || 0;
      t.expect(contestedCount >= 24, `Dense Rival match produced ${contestedCount} >= 24 contested words (visual stride < 48ms)`);

      await stepMs(t, 1600, 10);
      const log = await t.game('getAudioLog');
      const ticks = log.filter((e) => e.cue === 'beat1b_strike_tick');

      t.log(`Beat 1B throttle: contested=${contestedCount} (stride=21ms) -> audioTicks=${ticks.length} (cap=16)`);
      t.expect(ticks.length >= 10, `Beat 1B emitted ${ticks.length} >= 10 audible graphite ticks`);
      t.expect(ticks.length <= 16, `ERR-01: Beat 1B audio ticks (${ticks.length}) strictly <= 16 cap`);
      for (let i = 1; i < ticks.length; i++) {
        const dt = +(ticks[i].tMs - ticks[i - 1].tMs).toFixed(2);
        t.expect(dt >= 47.9, `ERR-01: Beat 1B tick spacing[${i}] = ${dt}ms >= 48ms`);
      }

      // Now verify early Replay mid-Beat 1B fires 40ms cancel fade & leaks ZERO ticks into Round 2
      await t.game('act', 'setForcedBoard', {
        faces: DENSE_RIVAL_4X4,
        veinIndices: [0, 10],
        mode: 'rival',
        rivalId: 'mercer',
        durationSec: 180,
        seed: 707,
      });
      await t.page.evaluate((words) => {
        for (const word of words) window.__game.act('typeWord', { word, submit: true });
      }, MERCER_SHARED_WORDS.slice(0, 24));

      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 650, 50); // right inside Beat 1B strike wave!
      await t.game('clearAudioLog');
      await t.page.click('#btn-assay-replay');
      await stepMs(t, 1200, 50);

      const postCancelLog = await t.game('getAudioLog');
      const fadeEv = postCancelLog.find((e) => e.cue === 'beat1b_cancel_fade');
      const leakedTicks = postCancelLog.filter((e) => e.cue === 'beat1b_strike_tick');
      t.expect(Boolean(fadeEv && fadeEv.meta?.fadeMs === 40), 'ERR-01: early Replay triggers 40ms beat1b_cancel_fade');
      t.equal(leakedTicks.length, 0, 'ERR-01: zero leaked Beat 1B ticks after early Replay');
    },
  },
  {
    name: 'audio: deterministic OfflineAudioContext render, RIFF WAV export, window.__FV merge & zero clipping at 1.0/1.0',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);

      // 1. Verify canonical audioList() manifest
      const list = await t.game('audioList');
      t.equal(list.music.length, 6, 'audioList().music has 6 states');
      t.equal(list.ambience.length, 4, 'audioList().ambience has 4 beds');
      t.equal(list.cues.length, 24, 'audioList().cues has 24 canonical cues');
      t.equal(list.ambience.includes('sluice_water_bed'), false, 'CD-WF4-11: no active sluice_water_bed');

      // 2. Verify deterministic OfflineAudioContext synthesis + RIFF WAV base64 export
      const det = await t.page.evaluate(async () => {
        const a = await window.__game.audioRender('STATE_TITLE_PORCH', 3.0, true, { seed: 42 });
        const b = await window.__game.audioRender('STATE_TITLE_PORCH', 3.0, true, { seed: 42 });
        const c = await window.__game.audioRender('STATE_TITLE_PORCH', 3.0, true, { seed: 43 });
        // Measure max 16-bit PCM sample delta between identical-seed renders (allows <= 1 LSB Convolver FFT rounding)
        const decodePcm = (b64) => {
          const bin = atob(b64);
          const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          return new Int16Array(u8.buffer, 44);
        };
        const pcmA = decodePcm(a.wav);
        const pcmB = decodePcm(b.wav);
        let maxSampleDiff = 0;
        let diffSamples = 0;
        for (let i = 0; i < pcmA.length; i++) {
          const d = Math.abs(pcmA[i] - pcmB[i]);
          if (d > 0) diffSamples++;
          if (d > maxSampleDiff) maxSampleDiff = d;
        }
        return {
          aOk: a.ok,
          aPeak: a.peak,
          bPeak: b.peak,
          cPeak: c.peak,
          aRms: a.rms,
          bRms: b.rms,
          samePeak: a.peak === b.peak,
          sameRms: a.rms === b.rms,
          sameStereo: a.stereo === b.stereo,
          sameBuilt: JSON.stringify(a.built) === JSON.stringify(b.built),
          sameSecs: JSON.stringify(a.secs) === JSON.stringify(b.secs),
          differentSeedDiffers: a.wav !== c.wav && (a.peak !== c.peak || a.rms !== c.rms || JSON.stringify(a.built) !== JSON.stringify(c.built)),
          maxSampleDiff,
          diffSamples,
          totalSamples: pcmA.length,
          wavPrefix: typeof a.wav === 'string' ? a.wav.slice(0, 5) : '',
          wavLen: typeof a.wav === 'string' ? a.wav.length : 0,
          built: a.built,
          longestSilence: a.longestSilence,
        };
      });
      t.log(`det check: peak=${det.aPeak}/${det.bPeak} (seed43=${det.cPeak}), rms=${det.aRms}/${det.bRms}, maxSampleDiff=${det.maxSampleDiff} LSB (${det.diffSamples}/${det.totalSamples}), sameBuilt=${det.sameBuilt}`);
      t.equal(det.aOk, true, 'OfflineAudioContext STATE_TITLE_PORCH render ok');
      t.equal(det.samePeak && det.sameRms && det.sameStereo && det.sameBuilt && det.sameSecs, true, 'Identical seed produces identical metrics, per-second RMS & built score');
      t.expect(det.maxSampleDiff <= 2, `Identical seed PCM waveform deterministic within <= 2 LSB Convolver FFT tolerance (got ${det.maxSampleDiff} LSB)`);
      t.equal(det.differentSeedDiffers, true, 'Different seed produces distinct musical realization');
      t.equal(det.wavPrefix, 'UklGR', 'WAV base64 begins with RIFF header (UklGR)');
      t.expect(det.wavLen > 100000, `3s stereo 44.1kHz WAV base64 length ${det.wavLen} > 100k`);
      t.expect(det.built.formBars >= 16 && det.built.notes > 0, `Built metadata populated (${JSON.stringify(det.built)})`);

      // 3. Full-volume (1.0/1.0 via window.__FV) zero-clipping audit across all 24 cues, 6 music, 4 ambience & 2 Act 3 mixes
      const fvAudit = await t.page.evaluate(async () => {
        window.__FV = { sfxVolume: 1.0, musicVolume: 1.0, ambienceVolume: 1.0, masterVolume: 1.0 };
        try {
          const manifest = window.__game.audioList();
          const issues = [];
          let worstPeak = 0;
          let worstName = '';

          // Anti-repetition distinct > 1 check with omitted seeds (tests hooks.js auto-incrementing seed + __FV merge)
          const repPeaks = [];
          for (let k = 0; k < 8; k++) {
            const r = await window.__game.audioRender('claim_bridge_3x', 1.2, false);
            if (!r || !r.ok) issues.push(`repeat ${k} failed`);
            repPeaks.push(r.peak);
          }
          const distinctRepeats = new Set(repPeaks).size;

          const checkTarget = async (name, secs, minPeak, seed) => {
            const r = await window.__game.audioRender(name, secs, false, { seed });
            if (!r || !r.ok || !Number.isFinite(r.peak)) {
              issues.push(`${name}: invalid render result`);
              return;
            }
            if (r.peak > worstPeak) { worstPeak = r.peak; worstName = name; }
            if (r.peak < minPeak) issues.push(`${name}: peak ${r.peak} < ${minPeak} (too quiet/silent)`);
            if (r.peak >= 0.92) issues.push(`${name}: peak ${r.peak} >= 0.92 ERR-07 target ceiling`);
            if (r.peak >= 0.95) issues.push(`${name}: peak ${r.peak} >= 0.95 full-volume gate`);
          };

          for (const cue of manifest.cues) await checkTarget(cue, 1.0, 0.02, 101);
          for (const amb of manifest.ambience) await checkTarget(amb, 2.0, 0.02, 201);
          for (const mus of manifest.music) await checkTarget(mus, 3.0, 0.05, 301);
          for (const mix of ['mix:act3-bridge-specimen', 'mix:act3-rival-strikethrough', 'mix:act3-stacked-showdown']) {
            for (let k = 0; k < 4; k++) await checkTarget(mix, 2.0, 0.1, 401 + k);
          }

          return {
            checkedCount: manifest.cues.length + manifest.ambience.length + manifest.music.length + 12,
            distinctRepeats,
            worstPeak: +worstPeak.toFixed(4),
            worstName,
            issues,
          };
        } finally {
          delete window.__FV;
        }
      });

      t.log(`full-volume 1.0/1.0 audit: ${fvAudit.checkedCount} renders, worst=${fvAudit.worstPeak} (${fvAudit.worstName}), distinctRepeats=${fvAudit.distinctRepeats}`);
      t.expect(fvAudit.distinctRepeats > 1, `Omitted-seed anti-repetition distinct=${fvAudit.distinctRepeats} > 1`);
      t.expect(fvAudit.worstPeak > 0.1 && fvAudit.worstPeak < 0.92, `Worst full-volume peak ${fvAudit.worstPeak} (${fvAudit.worstName}) < 0.92 target (< 0.95 gate)`);
      for (const issue of fvAudit.issues) t.fail(issue);
    },
  },
  {
    name: 'audio: non-resume Pause exits (Quit, Restart, Daily Save/Finish) clear pause & Reset Save syncs live audio (W4-S4-01, W6-S6-02)',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);

      // Helper: confirm Pause inline dialog if shown (e.g. elapsed >= soloQuitConfirmElapsedMs)
      async function confirmPauseIfPrompted() {
        const prompted = await t.page.evaluate(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'));
        if (prompted) await t.page.click('#btn-pause-confirm-yes');
      }

      // 1. Launch Quick Dig to unlock live WebAudio, then Pause -> Quit to Title -> Quick Dig
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 5000 },
      );
      await t.waitForStable();

      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED', null, { timeout: 3000 });
      const pausedBeforeQuit = await t.state();
      t.equal(pausedBeforeQuit.audioState.paused, true, 'Pause sets audioState.paused === true');
      t.equal(pausedBeforeQuit.audioState.schedulerActive, false, 'Pause halts music scheduler');
      t.equal(pausedBeforeQuit.audioState.activeAmbienceNodeCount, 0, 'Pause disconnects ambience');

      await t.game('clearAudioLog');
      await t.page.click('#btn-pause-quit');
      await confirmPauseIfPrompted();
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 3000 });

      const titleAfterQuit = await t.state();
      const quitLog = await t.game('getAudioLog');
      t.equal(titleAfterQuit.audioState.paused, false, 'Pause -> Quit clears audioState.paused');
      t.equal(titleAfterQuit.audioState.schedulerActive, true, 'Pause -> Quit restarts Title music scheduler');
      t.expect(titleAfterQuit.audioState.activeAmbienceNodeCount > 0, 'Pause -> Quit restores Title ambience');
      t.equal(titleAfterQuit.audioState.musicState, 'STATE_TITLE_PORCH', 'Pause -> Quit restores STATE_TITLE_PORCH');
      t.equal(titleAfterQuit.audioState.ambienceState, 'title_bench', 'Pause -> Quit restores title_bench ambience');
      t.equal(quitLog.some((e) => e.cue === 'veil_resume_open'), false, 'Pause -> Quit does NOT play veil_resume_open');

      await t.game('clearAudioLog');
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 3000 });
      await t.waitForStable();

      const activeAfterQuit = await t.state();
      const relaunchLog = await t.game('getAudioLog');
      const relaunchOpen = relaunchLog.find((e) => e.cue === 'sluice_veil_open');
      const relaunchTumble = relaunchLog.find((e) => e.cue === 'tray_tumble');
      t.equal(activeAfterQuit.audioState.paused, false, 'Quick Dig after Pause -> Quit stays unpaused');
      t.equal(activeAfterQuit.audioState.schedulerActive, true, 'Quick Dig after Pause -> Quit runs scheduler');
      t.expect(activeAfterQuit.audioState.activeAmbienceNodeCount > 0, 'Quick Dig after Pause -> Quit runs ambience');
      t.expect(Boolean(relaunchOpen && relaunchOpen.gain > 0 && !relaunchOpen.meta?.skipped), 'Quick Dig after Pause -> Quit plays sluice_veil_open (gain > 0)');
      t.expect(Boolean(relaunchTumble && relaunchTumble.gain > 0 && !relaunchTumble.meta?.skipped), 'Quick Dig after Pause -> Quit plays tray_tumble (gain > 0)');

      // 2. Pause -> Restart
      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED', null, { timeout: 3000 });
      await t.game('clearAudioLog');
      await t.page.click('#btn-pause-restart');
      await confirmPauseIfPrompted();
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 3000 });
      await t.waitForStable();

      const afterRestart = await t.state();
      const restartLog = await t.game('getAudioLog');
      const restartOpen = restartLog.find((e) => e.cue === 'sluice_veil_open');
      const restartTumble = restartLog.find((e) => e.cue === 'tray_tumble');
      t.equal(afterRestart.audioState.paused, false, 'Pause -> Restart clears audioState.paused');
      t.equal(afterRestart.audioState.schedulerActive, true, 'Pause -> Restart restores active music scheduler');
      t.expect(afterRestart.audioState.activeAmbienceNodeCount > 0, 'Pause -> Restart restores active ambience');
      t.equal(restartLog.some((e) => e.cue === 'veil_resume_open'), false, 'Pause -> Restart does NOT play veil_resume_open');
      t.expect(Boolean(restartOpen && restartOpen.gain > 0 && !restartOpen.meta?.skipped), 'Pause -> Restart plays sluice_veil_open (gain > 0)');
      t.expect(Boolean(restartTumble && restartTumble.gain > 0 && !restartTumble.meta?.skipped), 'Pause -> Restart plays tray_tumble (gain > 0)');

      // 3. Daily Dig: Pause -> Daily Save & Exit, then Resume -> Pause -> Daily Finish Early
      await t.game('act', 'returnToTitle');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 3000 });
      await t.page.click('#btn-daily-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S06_PRE_START_VEILED', null, { timeout: 3000 });
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 3000 });
      await t.waitForStable();

      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED', null, { timeout: 3000 });
      await t.game('clearAudioLog');
      await t.page.click('#btn-pause-daily-save');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 3000 });

      const afterDailySave = await t.state();
      const dailySaveLog = await t.game('getAudioLog');
      t.equal(afterDailySave.audioState.paused, false, 'Pause -> Daily Save & Exit clears audioState.paused');
      t.equal(afterDailySave.audioState.schedulerActive, true, 'Pause -> Daily Save & Exit restarts Title scheduler');
      t.expect(afterDailySave.audioState.activeAmbienceNodeCount > 0, 'Pause -> Daily Save & Exit restores Title ambience');
      t.equal(dailySaveLog.some((e) => e.cue === 'veil_resume_open'), false, 'Daily Save & Exit does NOT play veil_resume_open');

      // Re-open Daily Dig from Title and test Pause -> Daily Finish Early
      await t.page.click('#btn-daily-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S06_PRE_START_VEILED', null, { timeout: 3000 });
      await t.game('clearAudioLog');
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 3000 });
      await t.waitForStable();
      const dailyResumeOpen = (await t.game('getAudioLog')).find((e) => e.cue === 'sluice_veil_open');
      t.expect(Boolean(dailyResumeOpen && dailyResumeOpen.gain > 0 && !dailyResumeOpen.meta?.skipped), 'Daily resume after Save & Exit plays sluice_veil_open (gain > 0)');

      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED', null, { timeout: 3000 });
      await t.game('clearAudioLog');
      await t.page.click('#btn-pause-daily-finish');
      await t.page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'), null, { timeout: 3000 });
      await t.page.click('#btn-pause-confirm-yes');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY' || window.__game.getState().screen === 'S11_ASSAY_BEAT3_FORENSICS',
        null,
        { timeout: 3000 },
      );
      await t.waitForStable();

      const afterDailyFinish = await t.state();
      const finishLog = await t.game('getAudioLog');
      const resolveEv = finishLog.find((e) => e.cue === 'round_end_resolve');
      t.equal(afterDailyFinish.audioState.paused, false, 'Pause -> Daily Finish Early clears audioState.paused');
      t.equal(afterDailyFinish.audioState.schedulerActive, true, 'Pause -> Daily Finish Early starts Assay music scheduler');
      t.expect(afterDailyFinish.audioState.activeAmbienceNodeCount > 0, 'Pause -> Daily Finish Early starts assay_porch ambience');
      t.equal(afterDailyFinish.audioState.musicState, 'STATE_ASSAY_RESOLUTION', 'Daily Finish Early enters STATE_ASSAY_RESOLUTION');
      t.equal(afterDailyFinish.audioState.ambienceState, 'assay_porch', 'Daily Finish Early enters assay_porch ambience');
      t.equal(finishLog.some((e) => e.cue === 'veil_resume_open'), false, 'Daily Finish Early does NOT play veil_resume_open');
      t.expect(Boolean(resolveEv && resolveEv.gain > 0 && !resolveEv.meta?.skipped), 'Daily Finish Early plays round_end_resolve (gain > 0)');

      // 4. Custom Volumes + Mute -> Settings -> Reset Save restores live audio engine state
      // (CD-WF6-32: adjusting a slider to v > 0 while muted auto-unmutes, so set custom volumes before muting)
      await t.page.click('#btn-assay-title');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 3000 });
      await t.page.click('#btn-nav-settings');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS', null, { timeout: 3000 });
      await t.page.evaluate(() => {
        const sfx = document.getElementById('set-sfx-range');
        sfx.value = '30';
        sfx.dispatchEvent(new Event('change', { bubbles: true }));
        const mus = document.getElementById('set-music-range');
        mus.value = '20';
        mus.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.game('act', 'setMute', true);
      await t.waitFrames(1);

      const beforeReset = await t.state();
      t.equal(beforeReset.muted, true, 'Pre-reset state muted === true');
      t.equal(beforeReset.audioState.muted, true, 'Pre-reset live audioState.muted === true');
      t.equal(beforeReset.audioState.sfxVolume, 0.3, 'Pre-reset live sfxVolume === 0.30');
      t.equal(beforeReset.audioState.musicVolume, 0.2, 'Pre-reset live musicVolume === 0.20');
      t.equal(beforeReset.audioState.schedulerActive, false, 'Pre-reset muted scheduler halted');

      await t.page.click('#btn-reset-save');
      await t.page.waitForFunction(() => !document.getElementById('reset-inline-confirm').hasAttribute('hidden'), null, { timeout: 3000 });
      await t.page.click('#btn-reset-confirm-yes');
      await t.page.waitForFunction(() => document.getElementById('reset-inline-confirm').hasAttribute('hidden'), null, { timeout: 3000 });
      await t.waitFrames(1);

      const afterReset = await t.state();
      t.equal(afterReset.muted, false, 'Reset Save restores state.muted === false');
      t.equal(afterReset.audioState.muted, false, 'Reset Save syncs live audioState.muted === false');
      t.equal(afterReset.sfxVolume, 0.85, 'Reset Save restores state.sfxVolume === 0.85');
      t.equal(afterReset.audioState.sfxVolume, 0.85, 'Reset Save syncs live audioState.sfxVolume === 0.85');
      t.equal(afterReset.musicVolume, 0.55, 'Reset Save restores state.musicVolume === 0.55');
      t.equal(afterReset.audioState.musicVolume, 0.55, 'Reset Save syncs live audioState.musicVolume === 0.55');
      t.equal(afterReset.audioState.schedulerActive, true, 'Reset Save restarts live music scheduler');
      t.expect(afterReset.audioState.activeAmbienceNodeCount > 0, 'Reset Save reconnects live ambience');

      // Also verify unmuted musicVolume === 0 -> Reset Save restores 0.55 & restarts scheduler
      await t.page.evaluate(() => {
        const mus = document.getElementById('set-music-range');
        mus.value = '0';
        mus.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.waitFrames(1);
      t.equal((await t.state()).audioState.schedulerActive, false, 'musicVolume=0 halts scheduler before second Reset Save');
      await t.page.click('#btn-reset-save');
      await t.page.waitForFunction(() => !document.getElementById('reset-inline-confirm').hasAttribute('hidden'), null, { timeout: 3000 });
      await t.page.click('#btn-reset-confirm-yes');
      await t.page.waitForFunction(() => document.getElementById('reset-inline-confirm').hasAttribute('hidden'), null, { timeout: 3000 });
      await t.waitFrames(1);
      const afterZeroReset = await t.state();
      t.equal(afterZeroReset.audioState.musicVolume, 0.55, 'Second Reset Save restores live musicVolume === 0.55');
      t.equal(afterZeroReset.audioState.schedulerActive, true, 'Second Reset Save restarts music scheduler from 0%');
    },
  },
  {
    name: 'audio: W6-S5-04 3D/2.5D tumble Vein chime syncs to max landing + 60ms & skipTumble cancels future clatters cleanly',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);

      // Unlock WebAudio with a real Title click
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 5000 },
      );
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'skipTumble');

      // Launch fresh Quartz 4x4 round and inspect tumble audio scheduling mid-air
      await t.game('clearAudioLog');
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 20261204 });
      await stepMs(t, 120, 60);

      const midSt = await t.state();
      const midLog = await t.game('getAudioLog');
      const tumbleEv = midLog.find((e) => e.cue === 'tray_tumble');
      t.equal(midSt.tumbleActive, true, 'Tumble is active at 120ms');
      t.expect(Boolean(tumbleEv), 'tray_tumble cue logged');
      t.equal(
        tumbleEv.meta.veinChimeDelayMs,
        tumbleEv.meta.maxLandingMs + 60,
        `Vein chime anchored to maxLandingMs (${tumbleEv.meta.maxLandingMs}ms) + 60ms === ${tumbleEv.meta.veinChimeDelayMs}ms`,
      );
      t.expect(
        tumbleEv.meta.veinChimeDelayMs > 340,
        `Vein chime (${tumbleEv.meta.veinChimeDelayMs}ms) fires after cube landings, never at premature 240ms`,
      );
      t.expect(
        midSt.audioState.activeTumbleVoiceCount >= 16,
        `Active tumble envelopes tracked (${midSt.audioState.activeTumbleVoiceCount} >= 16)`,
      );

      // Skip tumble via real Space keypress -> cancels future clatters (25ms fade) + plays single 30ms settle click
      await t.game('clearAudioLog');
      await t.page.keyboard.press('Space');
      await t.waitFrames(1);

      const postSkipSt = await t.state();
      const skipLog = await t.game('getAudioLog');
      const cancelEv = skipLog.find((e) => e.cue === 'tumble_cancel');
      const clickEv = skipLog.find((e) => e.cue === 'tumble_settle_click');
      t.equal(postSkipSt.tumbleActive, false, 'Space skips active tumble immediately');
      t.equal(postSkipSt.audioState.activeTumbleVoiceCount, 0, 'Zero phantom tumble voice envelopes remain after skip');
      t.expect(
        Boolean(cancelEv && cancelEv.meta?.fadeMs === 25 && cancelEv.meta?.cancelledEnvs >= 16),
        `tumble_cancel cancelled ${cancelEv?.meta?.cancelledEnvs} envelopes over ${cancelEv?.meta?.fadeMs}ms`,
      );
      t.expect(Boolean(clickEv && clickEv.gain > 0), 'Single 30ms cedar-settle click emitted on skip');
    },
  },
  {
    name: 'audio: W6-S6-06 default-volume live showdown & offline stacked mix stay cleanly linear (<= 0.72, below 0.78 knee) and full 1.0/1.0 < 0.92',
    viewports: ['desktop'],
    initScript: function initPeakTap() {
      // Tap live ctx.destination through an AnalyserNode (same methodology as probe-lib.mjs audioTraceInit)
      if (window.__peakTap) return;
      const tap = (window.__peakTap = { maxPeak: 0, samples: 0, taps: [] });
      const origConnect = AudioNode.prototype.connect;
      const seen = new WeakMap();
      AudioNode.prototype.connect = function (dest, ...rest) {
        const res = origConnect.call(this, dest, ...rest);
        try {
          if (dest && this.context && dest === this.context.destination && !this.__isPeakTap) {
            let analyser = seen.get(this.context);
            if (!analyser) {
              analyser = this.context.createAnalyser();
              analyser.fftSize = 2048;
              analyser.__isPeakTap = true;
              seen.set(this.context, analyser);
              tap.taps.push(analyser);
            }
            origConnect.call(this, analyser);
          }
        } catch {}
        return res;
      };
      const buf = new Float32Array(2048);
      setInterval(() => {
        for (const a of tap.taps) {
          a.getFloatTimeDomainData(buf);
          tap.samples++;
          for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i]);
            if (v > tap.maxPeak) tap.maxPeak = v;
          }
        }
      }, 25);
    },
    async run(t) {
      await waitBootReady(t);

      // 1. Offline stacked stress mix at default (0.85/0.55) <= 0.72 linear knee AND at full (1.00/1.00) < 0.92
      const offline = await t.page.evaluate(async () => {
        let defaultWorst = 0;
        let fullWorst = 0;
        for (let k = 0; k < 4; k++) {
          const def = await window.__game.audioRender('mix:act3-stacked-showdown', 2.0, false, {
            sfxVolume: 0.85,
            musicVolume: 0.55,
            ambienceVolume: 0.55,
            masterVolume: 1.0,
            seed: 501 + k,
          });
          if (def.peak > defaultWorst) defaultWorst = def.peak;
          const ful = await window.__game.audioRender('mix:act3-stacked-showdown', 2.0, false, {
            sfxVolume: 1.0,
            musicVolume: 1.0,
            ambienceVolume: 1.0,
            masterVolume: 1.0,
            seed: 501 + k,
          });
          if (ful.peak > fullWorst) fullWorst = ful.peak;
        }
        return { defaultWorst: +defaultWorst.toFixed(4), fullWorst: +fullWorst.toFixed(4) };
      });
      t.log(`W6-S6-06 offline mix:act3-stacked-showdown: default(0.85/0.55)=${offline.defaultWorst}, full(1.00/1.00)=${offline.fullWorst}`);
      t.expect(offline.defaultWorst > 0.15 && offline.defaultWorst <= 0.72, `Offline default stacked peak ${offline.defaultWorst} <= 0.72 (below 0.78 knee)`);
      t.expect(offline.fullWorst > 0.20 && offline.fullWorst < 0.92, `Offline full 1.0/1.0 stacked peak ${offline.fullWorst} < 0.92 ERR-07 target`);

      // 2. Live Chromium default-volume rapid 4-claim Rival Holloway Showdown (mirroring play.test.mjs:221-238)
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 5000 },
      );
      await t.waitForStable();
      await t.page.evaluate(() => { window.__peakTap.maxPeak = 0; });

      await t.game('act', 'setForcedBoard', {
        faces: [
          'Qu', 'A', 'R', 'T',
          'S',  'E', 'Z', 'O',
          'P',  'I', 'N', 'E',
          'C',  'L', 'A', 'S',
        ],
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'holloway',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 707,
      });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (2x Vein + Specimen)
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE (2x Vein + Specimen)
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (3x Bridge)
      await t.game('act', 'tracePath', { path: [4, 5, 1, 2], submit: true }); // SEAR (2x Vein)
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.waitForStable();

      const live = await t.page.evaluate(() => ({
        maxPeak: +window.__peakTap.maxPeak.toFixed(4),
        samples: window.__peakTap.samples,
        taps: window.__peakTap.taps.length,
      }));
      t.log(`W6-S6-06 live default-volume Holloway rapid 4-claim + showdown peak=${live.maxPeak} (${live.samples} samples, taps=${live.taps})`);
      t.expect(live.taps >= 1 && live.maxPeak > 0.05, `Live AudioContext output detected (peak=${live.maxPeak})`);
      t.expect(live.maxPeak <= 0.72, `Live default-volume peak ${live.maxPeak} <= 0.72 (strictly linear below 0.78 WaveShaper knee, down from 0.811/0.822)`);
    },
  },
  {
    name: 'audio: W6-S5-06 folk-string pick transient & wood-body warmth preserve OfflineAudioContext determinism & < 0.92 headroom',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);
      const res = await t.page.evaluate(async () => {
        const states = [
          { id: 'STATE_TITLE_PORCH', rivalId: null },
          { id: 'STATE_SURFACE_PANNING', rivalId: 'boone' },
          { id: 'STATE_SURFACE_PANNING', rivalId: 'vance' },
          { id: 'STATE_VEIN_DRIVE', rivalId: 'mercer' },
          { id: 'STATE_LAST_LIGHT', rivalId: null },
        ];
        const rows = [];
        for (const s of states) {
          const a = await window.__game.audioRender(s.id, 3.0, false, {
            seed: 77,
            rivalId: s.rivalId,
            sfxVolume: 1.0,
            musicVolume: 1.0,
            ambienceVolume: 1.0,
          });
          const b = await window.__game.audioRender(s.id, 3.0, false, {
            seed: 77,
            rivalId: s.rivalId,
            sfxVolume: 1.0,
            musicVolume: 1.0,
            ambienceVolume: 1.0,
          });
          rows.push({
            label: `${s.id}/${s.rivalId || 'solo'}`,
            ok: a.ok && b.ok,
            peak: a.peak,
            rms: a.rms,
            deterministic: a.peak === b.peak && a.rms === b.rms && a.stereo === b.stereo,
            notes: a.built?.notes || 0,
          });
        }
        return rows;
      });
      for (const r of res) {
        t.log(`W6-S5-06 ${r.label}: peak=${r.peak}, rms=${r.rms}, notes=${r.notes}, det=${r.deterministic}`);
        t.equal(r.ok, true, `${r.label} renders cleanly`);
        t.equal(r.deterministic, true, `${r.label} pick transient + wood-body render is deterministic`);
        t.expect(r.peak >= 0.05 && r.peak < 0.92, `${r.label} peak ${r.peak} in [0.05, 0.92)`);
      }
    },
  },
];

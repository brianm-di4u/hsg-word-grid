// W3-B03 (W4-S4-03 + merged W6-S5-10 / qs_adsr_voice_pressure, qs5-audio-cover, qs5-audio-density)
// Lean Chromium Playwright Verification Suite (?quality=25d&art=0 for fast SwiftShader execution).
// Exercises real Chromium WebAudio & OfflineAudioContext:
//   1. 85s/180s Vein Drive -> Pause -> Slider Auditions -> Hide -> Return-while-paused -> Explicit Resume
//      -> Mute -> Last Light dry bed cut -> qs_adsr_voice_pressure + 9-event live voice budget stress
//      (<= 8 SFX, <= 4 trace, <= 4 music parts, real steals, <= 15 ms onset) -> Study creek parity.
//   2. Real OfflineAudioContext renders of the exact qs_adsr_voice_pressure sequence (full + reduced,
//      multiple seeds) and all 4 rivals across default & full mixes: peak < 0.92 (< 0.95 gate), 0 clips.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitBootReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady),
    null,
    { timeout: 10000 },
  );
  await t.waitFrames(1);
}

export const tests = [
  {
    name: 'W4-S4-03 / W6-S5-10: live Chromium voice pressure (<=8/<=4/<=4, <=15ms onset), cover retirement & 85s Vein Drive resume',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      await waitBootReady(t);

      // 1. Real user click unlocks WebAudio cleanly
      await p.click('#btn-quick-dig');
      await p.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 5000 },
      );

      // Set full 100% sliders and jump to 85s of 180s Solo -> STATE_VEIN_DRIVE
      await p.evaluate(() => {
        window.__game.act('setForcedBoard', {
          faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
        });
        window.__game.act('setTimeRemaining', 85000);
      });
      await p.click('#btn-pause');
      await p.click('#ptab-options');
      await p.evaluate(() => {
        for (const id of ['pause-sfx-range', 'pause-music-range', 'pause-ambience-range']) {
          const el = document.getElementById(id);
          if (el) {
            el.value = '100';
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      });
      await p.click('#btn-pause-resume-rail');
      await t.waitFrames(2);

      const st85 = await t.state();
      t.equal(st85.audioState.musicState, 'STATE_VEIN_DRIVE', `[${t.viewport}] 85s/180s active Solo plays STATE_VEIN_DRIVE`);
      t.equal(st85.audioState.ambienceState, 'active_sluice', `[${t.viewport}] active Solo uses active_sluice ambience`);
      t.equal(st85.audioState.schedulerActive, true, `[${t.viewport}] music scheduler active in Vein Drive`);
      t.equal(st85.audioState.reverbRetired, false, `[${t.viewport}] play reverb active during play`);
      await t.shot(`w3-b03-vein-drive-85s-${t.viewport}`, { wait: false });

      // Fire rapid strokes + paid staggered cue before pausing
      await p.evaluate(() => {
        window.__game.playAudioCue('trace_step_vein', { step: 1, col: 0, gridSize: 4 });
        window.__game.playAudioCue('claim_bridge_3x', { word: 'NEAR', points: 6 });
        window.__game.playAudioCue('claim_specimen_bonus', { word: 'QUARTZ', staggerSec: 0.095 });
      });

      // 2. Pause -> retires dry+wet within <=15ms, stops scheduler/ambience, plays deliberate manual latch
      const genBeforePause = (await t.state()).audioState.playGeneration;
      await t.game('clearAudioLog');
      await p.click('#btn-pause');
      await t.waitFrames(1);
      const stPaused = await t.state();
      t.equal(stPaused.screen, 'S08_PAUSED_VEILED', `[${t.viewport}] Pause opens S08_PAUSED_VEILED`);
      t.equal(stPaused.audioState.paused, true, `[${t.viewport}] audio paused`);
      t.equal(stPaused.audioState.schedulerActive, false, `[${t.viewport}] Pause halts music scheduler`);
      t.equal(stPaused.audioState.activeAmbienceNodeCount, 0, `[${t.viewport}] Pause stops ambience`);
      t.equal(stPaused.audioState.reverbRetired, true, `[${t.viewport}] Pause retires play reverb wet chain`);
      t.expect(stPaused.audioState.playGeneration > genBeforePause, `[${t.viewport}] Pause advances playGeneration`);
      t.expect(stPaused.audioState.lastRetireFadeMs <= 15, `[${t.viewport}] Pause retire fade ${stPaused.audioState.lastRetireFadeMs}ms <= 15ms`);
      const pauseLog = await t.game('getAudioLog');
      t.expect(pauseLog.some((e) => e.cue === 'sluice_veil_pause_shut' && e.gain > 0), `[${t.viewport}] manual pause latch logged`);
      await t.shot(`w3-b03-paused-cover-${t.viewport}`, { wait: false });

      // Manual slider auditions work while paused without restarting loops
      await p.click('#ptab-options');
      await t.game('clearAudioLog');
      await p.evaluate(() => {
        for (const [id, val] of [['pause-sfx-range', '95'], ['pause-music-range', '95'], ['pause-ambience-range', '95']]) {
          const el = document.getElementById(id);
          el.value = val;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
      await t.waitFrames(1);
      const audLog = await t.game('getAudioLog');
      t.expect(audLog.some((e) => e.cue === 'audition_sfx_slider' && e.gain > 0), `[${t.viewport}] SFX audition plays while paused`);
      t.expect(audLog.some((e) => e.cue === 'audition_music_slider' && e.gain > 0), `[${t.viewport}] Music audition plays while paused`);
      t.expect(audLog.some((e) => e.cue === 'audition_ambience_slider' && e.gain > 0), `[${t.viewport}] Ambience audition plays while paused`);
      const afterAud = await t.state();
      t.equal(afterAud.audioState.schedulerActive, false, `[${t.viewport}] auditions do not wake music scheduler`);
      t.equal(afterAud.audioState.reverbRetired, true, `[${t.viewport}] auditions keep play reverb retired while paused`);

      // 3. Hide while paused -> Return while STILL paused -> stays silent with zero leaked play audio
      await t.game('clearAudioLog');
      await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.waitFrames(2);
      await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.waitFrames(2);
      const afterReturn = await t.state();
      t.equal(afterReturn.audioState.paused, true, `[${t.viewport}] remains paused after hide/return`);
      t.equal(afterReturn.audioState.schedulerActive, false, `[${t.viewport}] scheduler stays off on return while paused`);
      t.equal(afterReturn.audioState.reverbRetired, true, `[${t.viewport}] play reverb stays retired on return while paused`);

      // 4. Explicit Resume restores STATE_VEIN_DRIVE cleanly without replaying midway_milestone
      await t.game('clearAudioLog');
      await p.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const afterResume = await t.state();
      t.equal(afterResume.audioState.paused, false, `[${t.viewport}] explicit resume clears paused`);
      t.equal(afterResume.audioState.musicState, 'STATE_VEIN_DRIVE', `[${t.viewport}] explicit resume restores STATE_VEIN_DRIVE`);
      t.equal(afterResume.audioState.schedulerActive, true, `[${t.viewport}] explicit resume restarts scheduler`);
      t.equal(afterResume.audioState.reverbRetired, false, `[${t.viewport}] explicit resume restores fresh play reverb`);
      const resLog = await t.game('getAudioLog');
      t.equal(resLog.some((e) => e.cue === 'midway_milestone'), false, `[${t.viewport}] explicit resume never replays midway_milestone`);

      // 5. Mute retires active generation cleanly; Unmute restores
      const genBeforeMute = afterResume.audioState.playGeneration;
      await p.click('#btn-mute');
      await t.waitFrames(1);
      const stMuted = await t.state();
      t.equal(stMuted.muted, true, `[${t.viewport}] Mute sets muted=true`);
      t.equal(stMuted.audioState.schedulerActive, false, `[${t.viewport}] Mute stops scheduler`);
      t.equal(stMuted.audioState.reverbRetired, true, `[${t.viewport}] Mute retires play reverb`);
      t.expect(stMuted.audioState.playGeneration > genBeforeMute, `[${t.viewport}] Mute advances playGeneration`);
      await p.click('#btn-mute');
      await t.waitFrames(1);

      // 6. Last Light dry active_sluice bed cut + tight 9-event live voice budget stress on real Chromium AudioContext
      await act('setTimeRemaining', 25000);
      await t.waitFrames(2);
      const stLL = await t.state();
      t.equal(stLL.audioState.musicState, 'STATE_LAST_LIGHT', `[${t.viewport}] <=30s enters STATE_LAST_LIGHT`);
      t.equal(stLL.audioState.activeAmbienceNodeCount, 0, `[${t.viewport}] Last Light cuts dry active_sluice bed`);

      const liveBurst = await p.evaluate(() => {
        const res = [];
        // Tight 9-event simultaneous burst + rejection + optional tick
        res.push(window.__game.playAudioCue('trace_step_vein', { step: 1, col: 0, gridSize: 4 }));
        res.push(window.__game.playAudioCue('trace_bridge_lock', { step: 2, col: 1, gridSize: 4 }));
        res.push(window.__game.playAudioCue('trace_peel', { step: 3, col: 2, gridSize: 4 }));
        res.push(window.__game.playAudioCue('trace_bridge_lock', { step: 4, col: 3, gridSize: 4 }));
        res.push(window.__game.playAudioCue('trace_clear', { step: 5, col: 0, gridSize: 4 }));
        res.push(window.__game.playAudioCue('claim_bridge_3x', { word: 'NEAR', points: 6 }));
        res.push(window.__game.playAudioCue('claim_specimen_bonus', { word: 'QUARTZ', staggerSec: 0.095 }));
        res.push(window.__game.playAudioCue('assay_rank_up', { tier: 4, staggerSec: 0.180 }));
        res.push(window.__game.playAudioCue('last_light_escapement', { sec: 5, finalFive: true }));
        res.push(window.__game.playAudioCue('round_end_resolve', { mode: 'solo' }));
        res.push(window.__game.playAudioCue('reject_not_in_dict', { word: 'QUAZ' }));
        const opt = window.__game.playAudioCue('last_light_escapement', { sec: 12, finalFive: false });
        return { res, opt, budget: window.__game.getAudioBudget() };
      });
      t.expect(liveBurst.budget.concurrentPeakSfxGroups <= 8, `[${t.viewport}] live peak SFX ${liveBurst.budget.concurrentPeakSfxGroups} <= 8`);
      t.expect(liveBurst.budget.concurrentPeakTraceGroups <= 4, `[${t.viewport}] live peak trace ${liveBurst.budget.concurrentPeakTraceGroups} <= 4`);
      t.expect(liveBurst.budget.concurrentPeakMusicParts <= 4, `[${t.viewport}] live peak music parts ${liveBurst.budget.concurrentPeakMusicParts} <= 4`);
      t.expect(liveBurst.budget.stealCount >= 1, `[${t.viewport}] live tight burst triggers real steals (stealCount=${liveBurst.budget.stealCount})`);
      for (const r of liveBurst.res) {
        if (r.played) {
          t.expect(r.schedulingOffsetMs <= 15, `[${t.viewport}] live ${r.id} onset ${r.schedulingOffsetMs}ms <= 15ms`);
        }
      }
      t.equal(liveBurst.res[liveBurst.res.length - 2].played, true, `[${t.viewport}] round_end_resolve survives at capacity`);
      t.equal(liveBurst.res[liveBurst.res.length - 1].played, true, `[${t.viewport}] reject_not_in_dict survives at capacity`);
      t.equal(liveBurst.opt.played, false, `[${t.viewport}] optional non-final-five tick suppressed cleanly under full load`);
      t.equal(liveBurst.opt.reason, 'voice_budget_suppressed', `[${t.viewport}] suppression reason recorded`);

      // 7. Study mode keeps STATE_RELAXED_CREEK + relaxed_creek_bed across Pause/Resume
      await act('setForcedBoard', { faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz' });
      await t.waitFrames(2);
      const stStudy = await t.state();
      t.equal(stStudy.audioState.musicState, 'STATE_RELAXED_CREEK', `[${t.viewport}] Study uses STATE_RELAXED_CREEK`);
      t.equal(stStudy.audioState.ambienceState, 'relaxed_creek_bed', `[${t.viewport}] Study uses relaxed_creek_bed`);
      t.expect(stStudy.audioState.activeAmbienceNodeCount > 0, `[${t.viewport}] Study creek bed active`);
      await p.click('#btn-pause');
      await p.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      const stStudyRes = await t.state();
      t.equal(stStudyRes.audioState.musicState, 'STATE_RELAXED_CREEK', `[${t.viewport}] Study resume stays STATE_RELAXED_CREEK`);
      t.equal(stStudyRes.audioState.ambienceState, 'relaxed_creek_bed', `[${t.viewport}] Study resume restores relaxed_creek_bed`);
    },
  },
  {
    name: 'W4-S4-03 (qs_adsr_voice_pressure & qs5-audio-density): real OfflineAudioContext <0.92 peak & 0 clips across full pressure sequence and all 4 rivals',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);
      const pressureMix = 'mix:STATE_LAST_LIGHT+trace_step_vein@0.02+trace_step@0.055+trace_bridge_lock@0.09+trace_step@0.125+claim_bridge_3x@0.137+claim_specimen_bonus@0.232+assay_rank_up@0.317+last_light_escapement@0.138+round_end_resolve@0.14';

      const results = await t.page.evaluate(async (mixSpec) => {
        const out = [];
        for (const motionProfile of ['full', 'reduced']) {
          for (const seed of [42, 137]) {
            const r = await window.__game.audioRender(mixSpec, 1.5, false, {
              sfxVolume: 1.0,
              musicVolume: 1.0,
              ambienceVolume: 1.0,
              masterVolume: 1.0,
              motionProfile,
              seed,
            });
            out.push({ label: `pressure/${motionProfile}/s${seed}`, peak: r.peak, clippedSamples: r.clippedSamples, rms: r.rms });
          }
        }
        for (const rivalId of ['boone', 'holloway', 'vance', 'mercer']) {
          for (const [tag, lv] of [
            ['default', { sfxVolume: 0.85, musicVolume: 0.55, ambienceVolume: 0.55 }],
            ['full', { sfxVolume: 1.0, musicVolume: 1.0, ambienceVolume: 1.0 }],
          ]) {
            const r = await window.__game.audioRender('mix:act3-stacked-showdown', 1.4, false, {
              ...lv,
              masterVolume: 1.0,
              rivalId,
              seed: 77,
            });
            out.push({ label: `stacked/${rivalId}/${tag}`, peak: r.peak, clippedSamples: r.clippedSamples, rms: r.rms });
          }
        }
        return out;
      }, pressureMix);

      for (const item of results) {
        t.expect(item.peak > 0.05 && item.peak < 0.92, `${item.label}: peak ${item.peak} < 0.92 target (< 0.95 gate)`);
        t.equal(item.clippedSamples, 0, `${item.label}: 0 clipped samples`);
        t.expect(item.rms > 0.01, `${item.label}: non-silent RMS ${item.rms}`);
      }
    },
  },
];

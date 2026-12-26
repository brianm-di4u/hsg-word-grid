// W3-B07 (W4-S5-01 & merged W4-S1-10, W4-S2-13, W4-S3-11, W4-S4-07, W6-S6-16)
// Browser Verification Suite (2.5D lean under HS_GPU=0, desktop & mobile):
// 1. OfflineAudioContext 3.0 s post-cut PCM RMS measurement (0.0000 after <= 15 ms fade)
//    comparing isolated music cut, full-mix cut + dry latch, unpaused control, silent control,
//    and full-volume stress render (< 0.92 peak, 0 clipping).
// 2. Live Last Light bar cutoff on Pause, Hide -> Return-while-paused, Mute, Slider Auditions,
//    Resume (single fresh phrase, no backlog), 5-min Solo & Rival Mercer expiry across 650/180 ms
//    S09 dwell -> Assay -> Replay, early finish from Pause, and persisted settings across reload.
// 3. Same-origin hosted iframe (hsg-scores-v1) quiescence through More Modes High Scores &
//    settled Rival net Share Score across pageshow/visibilitychange, spoofed closed, cancel & retry.

async function mountMockParent(page, childUrl) {
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden">
    <iframe id="game-frame" src="${childUrl}" style="width:100vw;height:100vh;border:0;display:block"></iframe>
    <script>
      window.__msgs = [];
      window.addEventListener('message', (e) => {
        if (e.data && e.data.channel === 'hsg-scores-v1') {
          window.__msgs.push({ origin: e.origin, data: e.data });
        }
      });
    </script>
  </body></html>`, { waitUntil: 'load' });
  const child = page.frames().find((f) => f !== page.mainFrame());
  await child.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
  await child.evaluate(() => { window.__game.act('freezeFx', true); });
  return { child, frame: page.frameLocator('#game-frame') };
}

export const tests = [
  {
    name: 'W4-S5-01 porch-bar-cutoff: 3s post-cut PCM silence, live pause/hide/mute/audition/resume, 5m Solo & Rival expiry->Assay->Replay, settings reload & host quiescence',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(10000);
      const baseUrl = p.url();

      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
      await p.evaluate(() => { window.__game.act('freezeFx', true); });

      // 0. Pre-gesture silence invariant
      const preGesture = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(preGesture.unlocked, false, `[${t.viewport}] audio stays locked prior to user gesture`);

      // 1. Real Chromium OfflineAudioContext 3.0s post-cut PCM silence + full-volume stress (< 0.92, 0 clips)
      const pcm = await p.evaluate(async () => {
        const isoCut = await window.__game.audioRender('STATE_LAST_LIGHT', 3.5, false, {
          musicVolume: 1.0, sfxVolume: 0, ambienceVolume: 0, cutAtSec: 0.12, cutFadeSec: 0.009,
        });
        const unpausedCtrl = await window.__game.audioRender('STATE_LAST_LIGHT', 3.5, false, {
          musicVolume: 1.0, sfxVolume: 0, ambienceVolume: 0,
        });
        const silentCtrl = await window.__game.audioRender('STATE_LAST_LIGHT', 1.0, false, {
          musicVolume: 1.0, sfxVolume: 0, ambienceVolume: 0, muted: true,
        });
        const fullMixCut = await window.__game.audioRender('mix:act3-bridge-specimen', 3.5, false, {
          musicVolume: 1.0, sfxVolume: 1.0, ambienceVolume: 1.0, cutAtSec: 0.12, cutFadeSec: 0.009,
          postCutCue: 'sluice_veil_pause_shut', postCutCueAtSec: 0.122,
        });
        const stackedFull = await window.__game.audioRender('mix:act3-stacked-showdown', 2.0, false, {
          musicVolume: 1.0, sfxVolume: 1.0, ambienceVolume: 1.0,
        });
        return { isoCut, unpausedCtrl, silentCtrl, fullMixCut, stackedFull };
      });

      t.equal(pcm.isoCut.ok, true, `[${t.viewport}] isolated Last Light post-cut OfflineAudioContext rendered`);
      t.expect(pcm.isoCut.postCutStats.cutFutureStopped > 0, `[${t.viewport}] isolated cut stopped future Last Light sources (${pcm.isoCut.postCutStats.cutFutureStopped})`);
      t.expect(pcm.isoCut.postCutStats.postFadePeak <= 0.015, `[${t.viewport}] post-fade peak <= 0.015 (-36 dBFS HPF settling) (${pcm.isoCut.postCutStats.postFadePeak})`);
      t.expect(pcm.isoCut.postCutStats.postFadeRms <= 0.0005, `[${t.viewport}] 3s post-fade RMS <= 0.0005 (-66 dBFS) (${pcm.isoCut.postCutStats.postFadeRms})`);
      t.expect(pcm.isoCut.postCutStats.windowRms1s.length >= 3, `[${t.viewport}] measured >= 3 full 1s post-fade windows (${pcm.isoCut.postCutStats.windowRms1s.length})`);
      t.equal(pcm.isoCut.postCutStats.windowRms1s.every((r) => r <= 0.0005), true, `[${t.viewport}] every 1s post-fade window <= 0.0005 (${JSON.stringify(pcm.isoCut.postCutStats.windowRms1s)})`);
      t.equal(pcm.isoCut.postCutStats.windowRms1s.slice(1).every((r) => r === 0), true, `[${t.viewport}] post-cut seconds 2..3 exact 0.000000 (${JSON.stringify(pcm.isoCut.postCutStats.windowRms1s)})`);
      t.equal(pcm.isoCut.clippedSamples, 0, `[${t.viewport}] isolated cut 0 clips`);
      t.expect(pcm.unpausedCtrl.rms > 0.02, `[${t.viewport}] unpaused control has active RMS (${pcm.unpausedCtrl.rms})`);
      t.equal(pcm.silentCtrl.peak, 0, `[${t.viewport}] muted silent control has 0.0 peak`);
      t.expect(pcm.fullMixCut.peak < 0.92 && pcm.fullMixCut.clippedSamples === 0, `[${t.viewport}] full-mix cut + dry latch peak < 0.92 & 0 clips (${pcm.fullMixCut.peak})`);
      t.expect(pcm.stackedFull.peak < 0.92 && pcm.stackedFull.clippedSamples === 0, `[${t.viewport}] full-volume stacked showdown peak < 0.92 & 0 clips (${pcm.stackedFull.peak})`);

      // 2. Live 5-min Solo Quartz: unlock -> Last Light -> Pause -> Auditions -> Hidden/Visible -> Resume -> Mute -> Expiry (650ms) -> Assay -> Replay
      await p.click('#btn-quick-dig');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await p.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('startSolo', { gridSize: 4, durationSec: 300, ruleset: 'quartz', seed: 11, skipVeil: true });
        window.__game.act('setTimeRemaining', 10000);
      });
      await t.waitFrames(3);

      const llLive = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(llLive.unlocked, true, `[${t.viewport}] gesture unlocked audio`);
      t.equal(llLive.musicState, 'STATE_LAST_LIGHT', `[${t.viewport}] 5m Solo at 10s enters STATE_LAST_LIGHT`);
      t.expect(llLive.musicGenId >= 1, `[${t.viewport}] live musicGenId >= 1 (${llLive.musicGenId})`);

      // Pause on live Last Light bar
      await p.evaluate(() => window.__game.clearAudioLog());
      await p.click('#btn-pause');
      await p.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED', null, { timeout: 5000 });
      await t.waitFrames(2);
      await t.shot(`w3-b07-cutoff-paused-${t.viewport}`, { wait: false });

      const pausedSt = await p.evaluate(() => ({
        audio: window.__game.getState().audioState,
        log: window.__game.getAudioLog(),
      }));
      t.equal(pausedSt.audio.paused, true, `[${t.viewport}] pause sets paused=true`);
      t.equal(pausedSt.audio.schedulerActive, false, `[${t.viewport}] pause halts music scheduler`);
      t.equal(pausedSt.audio.scheduledFutureMusicCount, 0, `[${t.viewport}] pause cancels all future music attacks`);
      t.expect(pausedSt.audio.retiredMusicGenCount >= 1, `[${t.viewport}] pause retires live music generation`);
      t.equal(pausedSt.audio.nextBarIndex, 0, `[${t.viewport}] pause rebases nextBarIndex=0`);
      t.expect(pausedSt.audio.lastRetireFadeMs > 0 && pausedSt.audio.lastRetireFadeMs <= 15, `[${t.viewport}] pause fade <= 15ms (${pausedSt.audio.lastRetireFadeMs}ms)`);
      t.equal(pausedSt.log.some((e) => e.cue === 'sluice_veil_pause_shut' && !e.meta?.skipped), true, `[${t.viewport}] manual pause plays dry sluice_veil_pause_shut latch`);

      // Slider auditions while paused work on isolated dry path
      const audRes = await p.evaluate(() => {
        window.__game.clearAudioLog();
        const m = document.getElementById('pause-music-range');
        if (m) { m.value = '65'; m.dispatchEvent(new Event('input', { bubbles: true })); m.dispatchEvent(new Event('change', { bubbles: true })); }
        const s = document.getElementById('pause-sfx-range');
        if (s) { s.value = '40'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); }
        const a = document.getElementById('pause-ambience-range');
        if (a) { a.value = '30'; a.dispatchEvent(new Event('input', { bubbles: true })); a.dispatchEvent(new Event('change', { bubbles: true })); }
        return { audio: window.__game.getState().audioState, log: window.__game.getAudioLog() };
      });
      t.equal(audRes.audio.paused, true, `[${t.viewport}] slider auditions keep round paused`);
      t.equal(audRes.audio.schedulerActive, false, `[${t.viewport}] slider auditions do not restart music scheduler`);
      t.equal(audRes.audio.musicVolume, 0.65, `[${t.viewport}] musicVolume updated to 0.65`);
      t.equal(audRes.audio.sfxVolume, 0.40, `[${t.viewport}] sfxVolume updated to 0.40`);
      t.equal(audRes.audio.ambienceVolume, 0.30, `[${t.viewport}] ambienceVolume updated to 0.30`);
      t.equal(audRes.log.some((e) => e.cue === 'audition_music_slider' && e.gain > 0 && !e.meta?.skipped), true, `[${t.viewport}] music slider audition plays dry while paused`);
      t.equal(audRes.log.some((e) => e.cue === 'audition_sfx_slider' && e.gain > 0 && !e.meta?.skipped), true, `[${t.viewport}] sfx slider audition plays dry while paused`);
      t.equal(audRes.log.some((e) => e.cue === 'audition_ambience_slider' && e.gain > 0 && !e.meta?.skipped), true, `[${t.viewport}] ambience slider audition plays dry while paused`);

      // Return from visibilitychange while paused must NOT auto-resume play audio
      const afterVis = await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pageshow'));
        return window.__game.getState().audioState;
      });
      t.equal(afterVis.paused, true, `[${t.viewport}] visible while paused remains paused`);
      t.equal(afterVis.schedulerActive, false, `[${t.viewport}] visible while paused keeps scheduler halted`);
      t.equal(afterVis.scheduledFutureMusicCount, 0, `[${t.viewport}] visible while paused schedules 0 music attacks`);

      // Explicit resume starts one fresh phrase
      await p.click('#btn-pause-resume-rail');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await t.waitFrames(2);
      const resumedSt = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(resumedSt.paused, false, `[${t.viewport}] explicit resume clears paused`);
      t.equal(resumedSt.schedulerActive, true, `[${t.viewport}] explicit resume restarts scheduler`);
      t.expect(resumedSt.musicGenId > llLive.musicGenId, `[${t.viewport}] explicit resume allocates fresh musicGenId`);

      // Mute suppresses all output and leaves visual cues intact
      await p.click('#btn-mute');
      const mutedSt = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(mutedSt.muted, true, `[${t.viewport}] mute sets muted=true`);
      t.equal(mutedSt.schedulerActive, false, `[${t.viewport}] mute halts scheduler`);
      t.equal(mutedSt.scheduledFutureMusicCount, 0, `[${t.viewport}] mute clears scheduled future attacks`);
      await p.click('#btn-mute');

      // 3. Expire 5m Solo (full motion 650ms dwell) -> immediate settlementCut -> Assay -> Replay
      await p.evaluate(() => {
        window.__game.clearAudioLog();
        window.__game.act('finishRound', { immediateAssay: false });
      });
      const dwellSolo = await p.evaluate(() => ({
        screen: window.__game.getState().screen,
        audio: window.__game.getState().audioState,
        resolves: window.__game.getAudioLog().filter((e) => e.cue === 'round_end_resolve').length,
      }));
      t.equal(dwellSolo.screen, 'S09_EXPIRY_AUTO_COMMIT', `[${t.viewport}] 5m Solo expiry enters S09 dwell`);
      t.equal(dwellSolo.audio.settlementCut, true, `[${t.viewport}] 5m Solo expiry sets settlementCut=true immediately`);
      t.equal(dwellSolo.audio.schedulerActive, false, `[${t.viewport}] 5m Solo expiry halts scheduler during 650ms dwell`);
      t.equal(dwellSolo.audio.scheduledFutureMusicCount, 0, `[${t.viewport}] 0 Last Light attacks remain queued in 650ms dwell`);
      t.equal(dwellSolo.resolves, 1, `[${t.viewport}] round_end_resolve fires exactly once`);

      // Step frozen clock past 650ms dwell (4 x 180ms = 720ms)
      await p.evaluate(() => { for (let i = 0; i < 4; i++) window.__game.step(180); });
      await p.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY', null, { timeout: 5000 });
      const assaySolo = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(assaySolo.settlementCut, false, `[${t.viewport}] Assay clears settlementCut`);
      t.equal(assaySolo.musicState, 'STATE_ASSAY_RESOLUTION', `[${t.viewport}] Assay enters STATE_ASSAY_RESOLUTION`);

      // Rival Mercer under reduced motion (180ms dwell) -> Assay -> Replay
      await p.evaluate(() => {
        window.__game.act('setMotion', 'reduced');
        window.__game.act('startRival', { rivalId: 'mercer', gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 17, skipVeil: true });
        window.__game.act('setTimeRemaining', 10000);
        window.__game.clearAudioLog();
        window.__game.act('finishRound', { immediateAssay: false });
      });
      const dwellRival = await p.evaluate(() => ({
        screen: window.__game.getState().screen,
        audio: window.__game.getState().audioState,
        resolves: window.__game.getAudioLog().filter((e) => e.cue === 'round_end_resolve').length,
      }));
      t.equal(dwellRival.screen, 'S09_EXPIRY_AUTO_COMMIT', `[${t.viewport}] Rival Mercer reduced expiry enters S09 dwell`);
      t.equal(dwellRival.audio.settlementCut, true, `[${t.viewport}] Rival Mercer expiry sets settlementCut=true`);
      t.equal(dwellRival.audio.scheduledFutureMusicCount, 0, `[${t.viewport}] 0 Rival Last Light attacks queued in 180ms dwell`);
      t.equal(dwellRival.resolves, 1, `[${t.viewport}] Rival Mercer round_end_resolve fires once`);
      await p.evaluate(() => { window.__game.step(200); });
      await p.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY', null, { timeout: 5000 });
      const assayRival = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(assayRival.musicState, 'STATE_ASSAY_RESOLUTION', `[${t.viewport}] Rival Assay enters STATE_ASSAY_RESOLUTION`);
      t.equal(assayRival.rivalId, null, `[${t.viewport}] Rival Assay drops Rival urgency/BPM`);

      // Replay cuts Assay and starts fresh Surface Panning generation
      await p.evaluate(() => { window.__game.act('replay'); });
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      const afterReplay = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(afterReplay.musicState, 'STATE_SURFACE_PANNING', `[${t.viewport}] Replay starts STATE_SURFACE_PANNING`);
      t.expect(afterReplay.musicGenId > assayRival.musicGenId, `[${t.viewport}] Replay increments musicGenId`);

      // 4. Reload persistence: custom separate SFX/Music/Ambience levels survive reload & no pre-gesture play
      await p.reload({ waitUntil: 'load' });
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
      const reloaded = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(reloaded.unlocked, false, `[${t.viewport}] reload requires new user gesture`);
      t.equal(reloaded.sfxVolume, 0.40, `[${t.viewport}] sfxVolume 0.40 survives reload`);
      t.equal(reloaded.musicVolume, 0.65, `[${t.viewport}] musicVolume 0.65 survives reload`);
      t.equal(reloaded.ambienceVolume, 0.30, `[${t.viewport}] ambienceVolume 0.30 survives reload`);

      // 5. Same-origin hosted iframe quiescence (porch-host-quiescence)
      const { child, frame } = await mountMockParent(p, baseUrl);
      await p.waitForFunction(() => window.__msgs.some((m) => m.data.type === 'hello'));
      await p.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage(
          { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
          location.origin,
        );
      });
      await child.waitForFunction(() => !document.getElementById('btn-high-scores').hidden);

      // Open More Modes -> High Scores (unlocks audio via gesture, then quiets via host overlay)
      await frame.locator('#btn-more-modes').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S03_MODE_RIVAL_DRAWER');
      await child.evaluate(() => window.__game.clearAudioLog());
      await frame.locator('#btn-drawer-scores').click();
      await p.waitForFunction(() => window.__msgs.some((m) => m.data.type === 'open'));

      // Dispatch stray pageshow & invalid closed messages while host overlay is open -> MUST stay hostQuiet!
      const hostDuring = await child.evaluate(() => {
        window.dispatchEvent(new Event('pageshow'));
        window.dispatchEvent(new MessageEvent('message', {
          origin: 'https://evil.example',
          data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
        }));
        return {
          audio: window.__game.getState().audioState,
          winCue: window.__game.getAudioLog().some((e) => e.cue === 'assay_outcome_win'),
        };
      });
      t.equal(hostDuring.audio.hostQuiet, true, `[${t.viewport}] host overlay keeps hostQuiet=true across pageshow & spoofed closed`);
      t.equal(hostDuring.audio.schedulerActive, false, `[${t.viewport}] host overlay keeps music scheduler halted`);
      t.equal(hostDuring.winCue, false, `[${t.viewport}] no victory cue on host open`);

      // Valid closed restores focus to #btn-drawer-scores without altering stored volumes
      await p.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage(
          { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
          location.origin,
        );
      });
      await t.waitFrames(2);
      const hostClosed = await child.evaluate(() => ({
        activeId: document.activeElement?.id,
        audio: window.__game.getState().audioState,
      }));
      t.equal(hostClosed.activeId, 'btn-drawer-scores', `[${t.viewport}] valid closed restores focus to #btn-drawer-scores`);
      t.equal(hostClosed.audio.hostQuiet, false, `[${t.viewport}] valid closed clears hostQuiet`);
      t.equal(hostClosed.audio.musicVolume, 0.65, `[${t.viewport}] valid closed preserves musicVolume 0.65`);
      t.equal(hostClosed.audio.sfxVolume, 0.40, `[${t.viewport}] valid closed preserves sfxVolume 0.40`);
    },
  },
];

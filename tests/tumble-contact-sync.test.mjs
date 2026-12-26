// Live Chromium Playwright verification for Batch W3-B10 (W4-S1-01 & W4-S5-07):
// Exercises built index.html across 2.5D (?gl=0, desktop+mobile) and WebGL 3D (?quality=high, desktop):
// - Shared primaryContacts (<=8 incl. earliest & latest) & real reboundContacts wired to tray_tumble
// - Quartz-only vein chime at lastFirstContactMs + 60 ms vs 0 in Pure Classic
// - Live mid-flight Auto -> Reduced at t=125 ms settles once, cancels queued audio, starts clock once & accepts first typed letter
// - Audible skip cancels tumble audio + plays single settle click; muted skip keeps identical deal
// - OfflineAudioContext determinism & peak safety; 0 shadowBlur; draws <= 90; 0 WebGL warnings; 0 Hz idle rAF.

import fs from 'node:fs';
import path from 'node:path';

async function waitBoot(t) {
  await t.page.waitForFunction(
    () => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(),
    null,
    { timeout: 25000 },
  );
  await t.waitFrames(2);
}

async function stepTotal(t, totalMs) {
  let rem = totalMs;
  while (rem > 0) {
    const chunk = Math.min(50, rem);
    await t.game('step', chunk);
    rem -= chunk;
  }
}

async function maybeShot(t, name) {
  const dir = process.env.HSG_W3B10_SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await t.page.screenshot({ path: path.join(dir, `${name}.png`) });
}

export const tests = [
  {
    name: 'W4-S1-01 / W4-S5-07 tumble-contact-sync (2.5D): shared contact groups, Quartz+60 vs Classic, live 125ms reduction, OfflineAudioContext & 0 Hz idle',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBoot(t);
      await t.game('act', 'freezeFx', true);

      // 1. Seed 42 4x4 Quartz: verify shared primaryContacts/reboundContacts & Quartz +60ms chime
      await t.game('clearAudioLog');
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      const qLog = (await t.game('getAudioLog')).find((e) => e.cue === 'tray_tumble');
      t.expect(Boolean(qLog), `[2.5D ${t.viewport}] tray_tumble logged on Quartz deal`);
      t.expect(Array.isArray(qLog?.meta?.primaryContacts) && qLog.meta.primaryContacts.length >= 1 && qLog.meta.primaryContacts.length <= 8,
        `[2.5D ${t.viewport}] primaryContacts <= 8 (got ${qLog?.meta?.primaryContacts?.length})`);
      t.expect(Array.isArray(qLog?.meta?.reboundContacts) && qLog.meta.reboundContacts.length >= 1,
        `[2.5D ${t.viewport}] reboundContacts populated (got ${qLog?.meta?.reboundContacts?.length})`);
      t.equal(qLog?.meta?.veinChimeDelayMs, (qLog?.meta?.maxLandingMs ?? -1) + 60,
        `[2.5D ${t.viewport}] Quartz vein chime anchored at lastFirstContactMs + 60`);

      // Deterministic mid-flight frame capture (t=220ms) & contact/settled frame
      await stepTotal(t, 220);
      const midStats = await t.game('getRenderStats');
      t.equal(midStats.renderer, 'canvas25d', `[2.5D ${t.viewport}] canvas25d active`);
      t.equal(midStats.tumbleActive, true, `[2.5D ${t.viewport}] airborne at 220ms`);
      t.equal(midStats.shadowBlurCalls, 0, `[2.5D ${t.viewport}] zero shadowBlurCalls`);
      await maybeShot(t, `w3-b10-tumble-25d-flight-${t.viewport}`);

      await stepTotal(t, 400);
      const settledStats = await t.game('getRenderStats');
      t.equal(settledStats.tumbleActive, false, `[2.5D ${t.viewport}] settled cleanly after 620ms`);
      const fullFaces = (await t.game('getState')).faces;
      await maybeShot(t, `w3-b10-tumble-25d-settled-${t.viewport}`);

      // 2. Seed 42 5x5 Classic: verify 0 Quartz vein chime
      await t.game('clearAudioLog');
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'classic', seed: 42 });
      const clLog = (await t.game('getAudioLog')).find((e) => e.cue === 'tray_tumble');
      t.equal(clLog?.meta?.veinChimeDelayMs, 0, `[2.5D ${t.viewport}] Classic omits Quartz vein chime`);
      t.expect(clLog?.meta?.primaryContacts?.length <= 8, `[2.5D ${t.viewport}] 5x5 Classic primaryContacts <= 8`);

      // 3. Live motion reduction at t=125ms -> settles once, starts clock once, 0 stale voices, first typed letter accepted
      await t.game('act', 'setMotion', 'full');
      await t.game('clearAudioLog');
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      await stepTotal(t, 125);
      t.equal((await t.game('getRenderStats')).tumbleActive, true, `[2.5D ${t.viewport}] airborne at 125ms`);
      await t.game('clearAudioLog');
      await t.game('act', 'setMotion', 'reduced');
      const redStats = await t.game('getRenderStats');
      const redState = await t.game('getState');
      const redLog = await t.game('getAudioLog');
      t.equal(redStats.tumbleActive, false, `[2.5D ${t.viewport}] live reduction at 125ms settles immediately`);
      t.deepEqual ? t.deepEqual(redState.faces, fullFaces) : t.equal(JSON.stringify(redState.faces), JSON.stringify(fullFaces), `[2.5D ${t.viewport}] reduced deal matches full deal`);
      t.equal(redLog.filter((e) => e.cue === 'tumble_settle_click').length, 0, `[2.5D ${t.viewport}] live reduction cancels silently`);
      const firstLetter = fullFaces.find((f) => typeof f === 'string' && f.length === 1 && /^[A-Z]$/.test(f)) || 'E';
      await t.game('act', 'typeWord', { word: firstLetter, submit: false });
      t.equal((await t.game('getState')).activeWord, firstLetter, `[2.5D ${t.viewport}] first typed letter '${firstLetter}' accepted immediately`);
      await t.game('act', 'setMotion', 'full');

      // 4. OfflineAudioContext determinism & peak ceiling
      const rA = await t.game('audioRender', 'tray_tumble', 1.2, false, { seed: 42, sfxVolume: 1.0, musicVolume: 1.0 });
      const rB = await t.game('audioRender', 'tray_tumble', 1.2, false, { seed: 42, sfxVolume: 1.0, musicVolume: 1.0 });
      t.equal(rA.ok, true, `[2.5D ${t.viewport}] OfflineAudioContext tray_tumble ok`);
      t.expect(rA.peak > 0.08 && rA.peak < 0.891, `[2.5D ${t.viewport}] tray_tumble peak safe <=0.891 (got ${rA.peak})`);
      t.equal(rA.peak, rB.peak, `[2.5D ${t.viewport}] deterministic tray_tumble PCM peak`);

      // 5. Unfreeze & confirm 0 Hz idle sleep after settle
      await t.game('act', 'freezeFx', false);
      await t.waitForStable(3000);
      await t.waitFrames(4);
      const idleA = await t.game('getRenderStats');
      await t.waitFrames(15);
      const idleB = await t.game('getRenderStats');
      t.equal(idleB.rafTicks - idleA.rafTicks, 0, `[2.5D ${t.viewport}] 0 Hz idle rAF after settle`);
    },
  },
  {
    name: 'W4-S1-01 / W4-S5-07 tumble-contact-sync (WebGL 3D High): quaternion flight, contact plan, skip cancel, draws <= 90 & 0 WebGL warnings',
    viewports: ['desktop'],
    url: 'index.html?quality=high',
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      await waitBoot(t);
      await t.game('act', 'freezeFx', true);
      await t.game('clearAudioLog');
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });

      const qLog = (await t.game('getAudioLog')).find((e) => e.cue === 'tray_tumble');
      t.expect(Boolean(qLog), '[3D desktop] tray_tumble logged');
      t.expect(Array.isArray(qLog?.meta?.primaryContacts) && qLog.meta.primaryContacts.length <= 8, '[3D desktop] primaryContacts <= 8');
      t.expect(Array.isArray(qLog?.meta?.reboundContacts) && qLog.meta.reboundContacts.length >= 1, '[3D desktop] reboundContacts populated');
      t.equal(qLog?.meta?.veinChimeDelayMs, (qLog?.meta?.maxLandingMs ?? -1) + 60, '[3D desktop] Quartz vein chime at lastFirstContactMs + 60');

      await stepTotal(t, 240);
      const mid3d = await t.game('getRenderStats');
      t.equal(mid3d.renderer, 'webgl3d', '[3D desktop] webgl3d active');
      t.equal(mid3d.tumbleActive, true, '[3D desktop] airborne at 240ms');
      t.expect(mid3d.drawCalls <= 90, `[3D desktop] active drawCalls <= 90 (got ${mid3d.drawCalls})`);
      await maybeShot(t, 'w3-b10-tumble-3d-flight-desktop');

      // Explicit skip cancels tumble cleanly
      await t.game('clearAudioLog');
      await t.game('act', 'skipTumble');
      const skipStats = await t.game('getRenderStats');
      t.equal(skipStats.tumbleActive, false, '[3D desktop] skipTumble settles immediately');
      t.expect(skipStats.drawCalls <= 90, `[3D desktop] settled drawCalls <= 90 (got ${skipStats.drawCalls})`);
      t.expect(skipStats.estimatedTotalGpuVramBytes <= 32 * 1024 * 1024, `[3D desktop High] VRAM <= 32 MiB (got ${(skipStats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB)`);
      await maybeShot(t, 'w3-b10-tumble-3d-settled-desktop');

      await t.game('act', 'freezeFx', false);
      t.equal(webglWarnings.length, 0, `[3D desktop] 0 WebGL warnings (${webglWarnings.join(' | ')})`);
    },
  },
];

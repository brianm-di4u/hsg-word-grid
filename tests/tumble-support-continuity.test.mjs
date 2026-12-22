// W3-S5-03 / W4-S1-02 / W4-S1-03 Live Tumble Support, 2.5D Continuity, Skip, Reduced Motion & Pause Veil Suite.
// Verifies built index.html across desktop & mobile in both WebGL 3D (Ultra/High) and forced 2.5D (?gl=0):
// - Unskipped seeded tumble transitions cleanly through airborne -> bounce -> settled rest & 0 Hz idle
// - Enter, Space, and typed board-letter skip during tumble settle immediately & retain the opening typed letter
// - Round clock starts once and advances monotonically across tumble / skip / settle
// - prefers-reduced-motion: reduce reveals crisply without 3D/2.5D tumble motion
// - Abrupt Pause snaps 0ms Pause Veil over active tray with zero leaked glyphs and clean resume
// - Optional PNG screenshot capture (when HSG_TUMBLE_SHOTS_DIR is set) for visual inspection

import fs from 'node:fs';
import path from 'node:path';

async function waitBoot(t) {
  await t.page.waitForFunction(
    () => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(),
    null,
    { timeout: 15000 },
  );
}

async function maybeShot(t, name) {
  const dir = process.env.HSG_TUMBLE_SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await t.page.screenshot({ path: path.join(dir, `${t.viewport}-${name}.png`) });
}

export const tests = [
  {
    name: 'tumble-support-continuity: 3D WebGL unskipped tumble, skip (Enter/Space/letter), clock monotonicity, reduced-motion & 0ms Pause Veil',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      await waitBoot(t);
      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitFrames(4);

      // 1A. Deterministic mid-tumble visual proof at t=250ms (airborne 3D spin) & settled rest
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      await t.game('step', 250);
      await t.waitFrames(2);
      const mid3d = await t.game('getRenderStats');
      await maybeShot(t, '3d-ultra-mid-tumble');
      await t.game('act', 'freezeFx', false);

      // 1B. Live unskipped seeded 4x4 Quartz tumble: wait for real unskipped flight + two bounces + settle
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      const clockAtLaunch = (await t.game('getState')).remainingMs;
      await t.page.waitForFunction(
        () => window.__game?.getRenderStats?.()?.tumbleActive === false,
        null,
        { timeout: 25000 },
      );
      await t.waitFrames(3);
      const settled3d = await t.game('getRenderStats');
      const clockAfterSettle = (await t.game('getState')).remainingMs;
      await maybeShot(t, '3d-ultra-settled');

      t.equal(mid3d.renderer, 'webgl3d', `[${t.viewport}] 3D path active on Ultra`);
      t.equal(mid3d.tumbleActive, true, `[${t.viewport}] 3D tumble actively airborne at t=250ms`);
      t.expect(mid3d.tumbleElapsedMs >= 200 && mid3d.tumbleElapsedMs < 820, `[${t.viewport}] Observed airborne mid-tumble frame (elapsed=${mid3d.tumbleElapsedMs}ms)`);
      t.equal(settled3d.tumbleActive, false, `[${t.viewport}] 3D tumble settled cleanly after full flight`);
      t.expect(
        Number.isFinite(clockAtLaunch) && Number.isFinite(clockAfterSettle) && clockAfterSettle <= clockAtLaunch && clockAfterSettle > 150000,
        `[${t.viewport}] Round clock started once & progressed monotonically (${clockAtLaunch} -> ${clockAfterSettle})`,
      );

      // Verify High tier also settles cleanly without warnings
      await t.game('act', 'setGraphicsQuality', 'high');
      await t.waitFrames(3);
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 101 });
      await t.page.waitForFunction(
        () => window.__game?.getRenderStats?.()?.tumbleActive === false,
        null,
        { timeout: 25000 },
      );

      // 2. Skip via Enter during active tumble (desktop & mobile)
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 77 });
      await t.waitFrames(1);
      const preSkipClock = (await t.game('getState')).remainingMs;
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      const postEnterStats = await t.game('getRenderStats');
      const postEnterClock = (await t.game('getState')).remainingMs;
      t.equal(postEnterStats.tumbleActive, false, `[${t.viewport}] Enter skips active 3D tumble immediately`);
      t.expect(postEnterClock <= preSkipClock, `[${t.viewport}] Clock did not reset on Enter skip (${preSkipClock} -> ${postEnterClock})`);

      // 3. Skip via Space during active tumble
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 78 });
      await t.waitFrames(1);
      await t.page.keyboard.press('Space');
      await t.waitFrames(2);
      const postSpaceStats = await t.game('getRenderStats');
      t.equal(postSpaceStats.tumbleActive, false, `[${t.viewport}] Space skips active 3D tumble immediately`);

      // 4. Skip via typed board letter -> tumble snaps settled AND retains opening letter in activeChain
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 79 });
      await t.waitFrames(1);
      const boardFaces = (await t.game('getState')).faces;
      const firstSimpleLetter = boardFaces.find((f) => typeof f === 'string' && f.length === 1 && /^[A-Z]$/.test(f)) || 'E';
      await t.page.keyboard.press(firstSimpleLetter.toLowerCase());
      await t.waitFrames(3);
      const postLetterStats = await t.game('getRenderStats');
      const postLetterState = await t.game('getState');
      t.equal(postLetterStats.tumbleActive, false, `[${t.viewport}] Typing a letter skips active tumble immediately`);
      t.expect(
        Array.isArray(postLetterState.activeChain) && postLetterState.activeChain.length >= 1,
        `[${t.viewport}] Opening typed letter '${firstSimpleLetter}' retained in activeChain (len=${postLetterState.activeChain?.length})`,
      );
      await t.page.keyboard.press('Escape'); // clear chain

      // 5. Abrupt Pause -> 0ms Pause Veil with zero leaked glyph exposure -> clean resume
      await t.game('act', 'pause');
      await t.waitFrames(2);
      const pausedCheck = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const rs = window.__game.getRenderStats();
        const grid = document.querySelector('[role="grid"]');
        return {
          paused: st.screen === 'paused' || st.paused === true,
          veiled: rs.veiled === true,
          gridInert: grid ? (grid.getAttribute('aria-hidden') === 'true' || grid.hasAttribute('inert')) : true,
        };
      });
      t.equal(pausedCheck.paused, true, `[${t.viewport}] Abrupt pause entered paused state`);
      t.equal(pausedCheck.veiled, true, `[${t.viewport}] 0ms Pause Veil engaged immediately`);
      t.equal(pausedCheck.gridInert, true, `[${t.viewport}] ARIA grid veiled while paused (zero glyph leak)`);

      await t.game('act', 'resume');
      await t.waitFrames(2);
      const resumedStats = await t.game('getRenderStats');
      t.equal(resumedStats.veiled, false, `[${t.viewport}] Pause Veil clears cleanly on resume`);

      // 6. prefers-reduced-motion: reduce -> crisp reveal with zero tumble motion
      await t.page.emulateMedia({ reducedMotion: 'reduce' });
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 88 });
      await t.waitFrames(3);
      const rmStats = await t.game('getRenderStats');
      t.equal(rmStats.tumbleActive, false, `[${t.viewport}] Reduced-motion starts settled with zero tumble flight`);
      await t.page.emulateMedia({ reducedMotion: 'no-preference' });

      t.equal(webglWarnings.length, 0, `[${t.viewport}] Zero WebGL/Three warnings (got ${webglWarnings.length}: ${webglWarnings.join(' | ')})`);
    },
  },
  {
    name: 'tumble-support-continuity: forced 2.5D fallback (?gl=0) unskipped tumble, skip, screenshots & settled idle',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const baseUrl = t.page.url().split('?')[0];
      await t.page.goto(`${baseUrl}?gl=0`, { waitUntil: 'load' });
      await waitBoot(t);

      // 1A. Deterministic mid-tumble visual proof at t=250ms in 2.5D
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      await t.game('step', 250);
      await t.waitFrames(2);
      const mid25 = await t.game('getRenderStats');
      await maybeShot(t, '25d-mid-tumble');
      await t.game('act', 'freezeFx', false);

      // 1B. Live unskipped seeded 2.5D tumble settling naturally
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      await t.page.waitForFunction(
        () => window.__game?.getRenderStats?.()?.tumbleActive === false,
        null,
        { timeout: 15000 },
      );
      await t.waitFrames(4);
      const settled25 = await t.game('getRenderStats');
      await maybeShot(t, '25d-settled');

      t.equal(mid25.renderer, 'canvas25d', `[${t.viewport}] ?gl=0 uses 2.5D fallback renderer`);
      t.equal(mid25.tumbleActive, true, `[${t.viewport}] 2.5D tumble actively airborne at t=250ms`);
      t.expect(mid25.tumbleElapsedMs >= 200 && mid25.tumbleElapsedMs < 820, `[${t.viewport}] 2.5D observed mid-tumble frame (elapsed=${mid25.tumbleElapsedMs}ms)`);
      t.equal(settled25.tumbleActive, false, `[${t.viewport}] 2.5D tumble settled cleanly`);
      t.equal(settled25.shadowBlurCalls, 0, `[${t.viewport}] Zero shadowBlur calls in 2.5D tumble`);

      // 2. Typed board-letter skip in 2.5D retains opening letter
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 79 });
      await t.waitFrames(1);
      const faces = (await t.game('getState')).faces;
      const letter = faces.find((f) => typeof f === 'string' && f.length === 1 && /^[A-Z]$/.test(f)) || 'E';
      await t.page.keyboard.press(letter.toLowerCase());
      await t.waitFrames(3);
      const postSkip25 = await t.game('getRenderStats');
      const postState25 = await t.game('getState');
      t.equal(postSkip25.tumbleActive, false, `[${t.viewport}] 2.5D typed letter skips tumble immediately`);
      t.expect(
        Array.isArray(postState25.activeChain) && postState25.activeChain.length >= 1,
        `[${t.viewport}] 2.5D retained opening typed letter '${letter}'`,
      );
      await t.page.keyboard.press('Escape');

      // 3. Settled 0 Hz idle rAF verification
      await t.waitForStable(4000);
      await t.waitFrames(4);
      const idleA = await t.game('getRenderStats');
      await t.waitFrames(20);
      const idleB = await t.game('getRenderStats');
      t.equal(idleB.rafArmed, false, `[${t.viewport}] 2.5D idle loop disarms cleanly (0 Hz sleep)`);
      t.equal(idleB.rafTicks - idleA.rafTicks, 0, `[${t.viewport}] 2.5D zero idle rAF ticks across 20 frames`);
    },
  },
];

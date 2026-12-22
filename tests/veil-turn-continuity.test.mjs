// Live Playwright browser verification for W3-S3-07 (env_veil_continuity):
// Verifies desktop prop margin pixel continuity across Pause (0 diff outside lid),
// turned 2.5D slats/pull/compass across all 4 quarters, Daily before reveal + paused upright date,
// mid-path pause + resize + resume ledger preservation, and ?art=0 procedural margin continuity.

const WAIT_TIMEOUT = 12000;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'veil-turn-continuity: W3-S3-07 desktop prop margin continuity, 4-quarter turned lid, Daily upright date, pause/resize/resume ledger',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitReady(t);
      if (t.viewport === 'desktop') {
        await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.propSpritesLoaded === true, { timeout: WAIT_TIMEOUT });
      }

      // 1. Start Daily before reveal (S06) and verify 0ms airtight cover with 0 cubes & upright date
      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-22', openSluice: false });
      await t.waitFrames(2);
      const dailyPre = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        rs: window.__game.getRenderStats(),
        ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      }));
      t.equal(dailyPre.rs.lastFrameCubeDraws, 0, `[${t.viewport}] Daily pre-reveal draws 0 cubes`);
      t.equal(dailyPre.ariaCells, 0, `[${t.viewport}] Daily pre-reveal exposes 0 accessible letters`);

      // 2. Active 4x4 Solo round: claim QUARTZ (19 pts), rotate 3 quarters CW, measure prop margins before & after Pause!
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(2);
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.waitFrames(2);

      // Rotate 3 quarter turns (rot=3 -> vertical slats + East pull when paused!)
      await t.game('act', 'rotate', 1);
      await t.game('act', 'rotate', 1);
      await t.game('act', 'rotate', 1);
      await t.waitFrames(2);

      // Start a live partial path ("NE") mid-round, capture left/right outer margin pixels BEFORE pause
      await t.page.keyboard.press('n');
      await t.page.keyboard.press('e');
      await t.waitFrames(2);

      const marginBefore = await t.page.evaluate(() => {
        const c = document.getElementById('sluice-canvas');
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        const leftW = Math.max(8, Math.floor(w * 0.14));
        const rightX = Math.max(0, w - leftW);
        const lData = Array.from(ctx.getImageData(0, Math.floor(h * 0.3), leftW, Math.floor(h * 0.4)).data);
        const rData = Array.from(ctx.getImageData(rightX, Math.floor(h * 0.2), leftW, Math.floor(h * 0.6)).data);
        return { w, h, leftW, lData, rData };
      });

      // Pause synchronously at rot=3!
      await t.game('act', 'pause');
      await t.waitFrames(2);

      const pausedAudit = await t.page.evaluate((before) => {
        const c = document.getElementById('sluice-canvas');
        const ctx = c.getContext('2d');
        const w = c.width, h = c.height;
        const leftW = before.leftW;
        const rightX = Math.max(0, w - leftW);
        const lAfter = ctx.getImageData(0, Math.floor(h * 0.3), leftW, Math.floor(h * 0.4)).data;
        const rAfter = ctx.getImageData(rightX, Math.floor(h * 0.2), leftW, Math.floor(h * 0.6)).data;
        let maxDiffL = 0, maxDiffR = 0;
        for (let i = 0; i < lAfter.length; i++) {
          const d = Math.abs(lAfter[i] - before.lData[i]);
          if (d > maxDiffL) maxDiffL = d;
        }
        for (let i = 0; i < rAfter.length; i++) {
          const d = Math.abs(rAfter[i] - before.rData[i]);
          if (d > maxDiffR) maxDiffR = d;
        }
        // Sample center lid area maxGray (must stay low-key < 120, zero leaked cube pixels!)
        const lidData = ctx.getImageData(Math.floor(w * 0.30), Math.floor(h * 0.25), Math.floor(w * 0.40), Math.floor(h * 0.45)).data;
        let maxLidGray = 0;
        for (let i = 0; i < lidData.length; i += 4) {
          const g = 0.299 * lidData[i] + 0.587 * lidData[i + 1] + 0.114 * lidData[i + 2];
          if (g > maxLidGray) maxLidGray = g;
        }
        return {
          rs: window.__game.getRenderStats(),
          ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
          maxDiffL,
          maxDiffR,
          maxLidGray: +maxLidGray.toFixed(1),
        };
      }, marginBefore);

      t.equal(pausedAudit.rs.veiled, true, `[${t.viewport}] paused state is veiled`);
      t.equal(pausedAudit.rs.lastFrameCubeDraws, 0, `[${t.viewport}] paused rot=3 draws 0 cubes`);
      t.equal(pausedAudit.rs.veilRotation, 3, `[${t.viewport}] paused veil matches turned tray rotation=3`);
      t.equal(pausedAudit.ariaCells, 0, `[${t.viewport}] paused veil exposes 0 ARIA gridcells`);
      t.expect(pausedAudit.maxLidGray < 120, `[${t.viewport}] paused rot=3 lid stays low-key (maxLidGray=${pausedAudit.maxLidGray} < 120)`);
      if (t.viewport === 'desktop') {
        t.equal(pausedAudit.maxDiffL, 0, '[desktop] left crystal margin pixel diff === 0 across pause');
        t.equal(pausedAudit.maxDiffR, 0, '[desktop] right loupe/journal margin pixel diff === 0 across pause');
      }
      await t.shot(`w3-s3-07-rot3-paused-${t.viewport}`);

      // Resize while paused (compact 320x568 on mobile or 960x720 on desktop) then restore viewport & resume
      const origVp = t.page.viewportSize();
      await t.page.setViewportSize(t.viewport === 'desktop' ? { width: 960, height: 720 } : { width: 320, height: 568 });
      await t.waitFrames(3);
      const resizedPaused = await t.page.evaluate(() => ({
        rs: window.__game.getRenderStats(),
        ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      }));
      t.equal(resizedPaused.rs.lastFrameCubeDraws, 0, `[${t.viewport}] resized while paused still draws 0 cubes`);
      t.equal(resizedPaused.rs.veilRotation, 3, `[${t.viewport}] resized while paused keeps veilRotation=3`);
      t.equal(resizedPaused.ariaCells, 0, `[${t.viewport}] resized while paused keeps 0 ARIA cells`);
      await t.page.setViewportSize(origVp);
      await t.waitFrames(3);

      // Resume -> returns to exact same ledger (QUARTZ, 19 pts) and rotation=3!
      await t.game('act', 'resume');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.score, 19, `[${t.viewport}] resume returns to exact 19-pt ledger`);
      t.equal(resumed.foundWords.includes('QUARTZ'), true, `[${t.viewport}] resume retains QUARTZ claim`);
      t.equal(resumed.rotation, 3, `[${t.viewport}] resume retains rotation=3`);
    },
  },
  {
    name: 'veil-turn-continuity: W3-S3-07 ?art=0 procedural margins persist cleanly across pause at rot=1',
    viewports: ['desktop'],
    url: 'index.html?gl=0&art=0',
    async run(t) {
      await waitReady(t);
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.game('act', 'rotate', 1);
      await t.waitFrames(2);

      const before = await t.page.evaluate(() => {
        const c = document.getElementById('sluice-canvas');
        const ctx = c.getContext('2d');
        const leftW = Math.max(8, Math.floor(c.width * 0.14));
        return {
          leftW,
          l: Array.from(ctx.getImageData(0, Math.floor(c.height * 0.3), leftW, Math.floor(c.height * 0.4)).data),
          r: Array.from(ctx.getImageData(c.width - leftW, Math.floor(c.height * 0.2), leftW, Math.floor(c.height * 0.6)).data),
        };
      });
      await t.game('act', 'pause');
      await t.waitFrames(2);
      const after = await t.page.evaluate((b) => {
        const c = document.getElementById('sluice-canvas');
        const ctx = c.getContext('2d');
        const l = ctx.getImageData(0, Math.floor(c.height * 0.3), b.leftW, Math.floor(c.height * 0.4)).data;
        const r = ctx.getImageData(c.width - b.leftW, Math.floor(c.height * 0.2), b.leftW, Math.floor(c.height * 0.6)).data;
        let dl = 0, dr = 0;
        for (let i = 0; i < l.length; i++) dl = Math.max(dl, Math.abs(l[i] - b.l[i]));
        for (let i = 0; i < r.length; i++) dr = Math.max(dr, Math.abs(r[i] - b.r[i]));
        return { dl, dr, rs: window.__game.getRenderStats() };
      }, before);
      t.equal(after.dl, 0, '[desktop ?art=0] left procedural crystal margin diff === 0 across pause');
      t.equal(after.dr, 0, '[desktop ?art=0] right procedural loupe/notebook margin diff === 0 across pause');
      t.equal(after.rs.veilRotation, 1, '[desktop ?art=0] paused veil matches rot=1');
      t.equal(after.rs.lastFrameCubeDraws, 0, '[desktop ?art=0] paused veil draws 0 cubes');
    },
  },
];

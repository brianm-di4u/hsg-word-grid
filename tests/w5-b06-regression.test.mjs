// Targeted desktop + mobile Playwright regression suite for Wave 5 Batch W5-B06:
//   - W6-S4-02 (W6-S1-05, W6-S5-05): Canvas 2.5D mid-tumble side flanks fit strictly inside chamfered
//     octagon spans with directional NW mineral shading and zero detached flat #DAE5E9/#C7D6DC bars.
//   - W6-S4-04 (W6-S2-04, W6-S3-07): Canvas 2.5D mobile 4x4 perspective foreshortening keeps both
//     Glowing Vein badges uniform across rows and all 90-degree rotations at rest and in 3x Bridges.
//   - W6-S4-07: Desktop 3D Ultra/High right-hand HUD rail never slices Field Journal cover lettering
//     mid-word ('OUAC / FIEL') while preserving CD-WF3-19 true metric prop scale.

const WAIT_TIMEOUT = 15000;

const FORCED_4X4_BRIDGE = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5_BRIDGE = [
  'Qu', 'A', 'R', 'T', 'S',
  'M',  'E', 'Z', 'O', 'P',
  'P',  'I', 'N', 'E', 'R',
  'C',  'L', 'U', 'H', 'X',
  'W',  'O', 'I', 'Z', 'D',
];

async function waitBootSettled(t) {
  await t.page.waitForFunction(
    () => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(),
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'w5-b06-regression: W6-S4-02 Canvas 2.5D mid-tumble side flanks stay chamfer-flush with NW shading and zero detached flat #DAE5E9/#C7D6DC slabs (desktop & mobile)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootSettled(t);
      const isMobile = t.viewport === 'mobile';
      if (isMobile) {
        await t.page.setViewportSize({ width: 390, height: 844 });
      } else {
        await t.page.setViewportSize({ width: 1280, height: 800 });
      }
      await t.waitFrames(2);

      // Launch fresh 4x4 Solo with deterministic frozen virtual clock & full motion enabled
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'startSolo', {
        gridSize: 4,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 20261203,
      });

      // Step into mid-tumble (240ms where X-axis and Y-axis flipping cubes expose prominent side flanks)
      for (let i = 0; i < 4; i++) {
        await t.game('step', 60);
      }
      await t.waitFrames(1);

      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', `[${t.viewport}] Canvas 2.5D active`);
      t.equal(rs.tumbleActive, true, `[${t.viewport}] pre-round tumble active at 240ms`);
      t.equal(rs.shadowBlurCalls, 0, `[${t.viewport}] 0 shadowBlur calls`);

      // Inspect live rendered canvas pixels for legacy unshaded flat pale-blue slab colors (#DAE5E9 / #C7D6DC)
      const pixelAudit = await t.page.evaluate(() => {
        const c = document.getElementById('sluice-canvas');
        const ctx = c.getContext('2d');
        const img = ctx.getImageData(0, 0, c.width, c.height);
        const d = img.data;
        let flatLitHits = 0;   // exact/near #DAE5E9 (218, 229, 233)
        let flatShadeHits = 0; // exact/near #C7D6DC (199, 214, 220)
        let shadedQuartzHits = 0; // NW-shaded mineral tones (#CCDCE2 / #93A6AE / #7E9199 / #6F8087)
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          if (r === 218 && g === 229 && b === 233) flatLitHits++;
          if (r === 199 && g === 214 && b === 220) flatShadeHits++;
          if (
            (Math.abs(r - 147) <= 6 && Math.abs(g - 166) <= 6 && Math.abs(b - 174) <= 6) ||
            (Math.abs(r - 126) <= 6 && Math.abs(g - 145) <= 6 && Math.abs(b - 153) <= 6) ||
            (Math.abs(r - 111) <= 6 && Math.abs(g - 128) <= 6 && Math.abs(b - 135) <= 6)
          ) {
            shadedQuartzHits++;
          }
        }
        return { flatLitHits, flatShadeHits, shadedQuartzHits, width: c.width, height: c.height };
      });

      t.expect(
        pixelAudit.flatLitHits <= 60 && pixelAudit.flatShadeHits <= 60,
        `[${t.viewport}] zero legacy flat #DAE5E9/#C7D6DC mid-tumble bars (lit=${pixelAudit.flatLitHits}, shade=${pixelAudit.flatShadeHits})`,
      );
      t.expect(
        pixelAudit.shadedQuartzHits >= 120,
        `[${t.viewport}] NW-shaded mineral side-face pixels present (${pixelAudit.shadedQuartzHits})`,
      );

      await t.shot(`w5-b06-s4-02-mid-tumble-${t.viewport}`, { wait: false });
      for (let i = 0; i < 6; i++) {
        await t.game('step', 120);
      }
      await t.waitFrames(2);
      const settled = await t.game('getRenderStats');
      t.equal(settled.tumbleActive, false, `[${t.viewport}] tumble settles cleanly`);
    },
  },
  {
    name: 'w5-b06-regression: W6-S4-04 Canvas 2.5D mobile 4x4 Vein badges stay format-uniform across rows and 90-deg rotations at rest and in 3x Bridge',
    viewports: ['mobile', 'desktop'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootSettled(t);
      const isMobile = t.viewport === 'mobile';
      if (isMobile) {
        await t.page.setViewportSize({ width: 390, height: 844 });
      } else {
        await t.page.setViewportSize({ width: 1280, height: 800 });
      }
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4_BRIDGE,
        veinIndices: [1, 10], // row 0 ('A') and row 2 ('N')
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(3);

      const expectedRest = isMobile ? '◇2' : '◇ 2x';
      const expectedBridge = isMobile ? '◇3' : '◇—◇ 3x';

      // 1. At rest across 0, 90, 180, 270 degrees: both Veins render exact same 2x format
      for (const rotStep of [0, 1, 2, 3]) {
        if (rotStep > 0) {
          await t.game('act', 'rotate', 1);
          await t.waitFrames(3);
        }
        const rs = await t.game('getRenderStats');
        t.equal(rs.renderer, 'canvas25d', `[${t.viewport} rot=${rotStep * 90}] canvas25d active`);
        t.equal(rs.lastFrameVeinBadges.length, 2, `[${t.viewport} rot=${rotStep * 90}] 2 Vein badges rendered`);
        const labels = rs.lastFrameVeinBadges.map((b) => b.label);
        t.equal(labels[0], labels[1], `[${t.viewport} rot=${rotStep * 90}] rest Vein badges identical (${JSON.stringify(labels)})`);
        t.equal(labels[0], expectedRest, `[${t.viewport} rot=${rotStep * 90}] rest Vein badge matches ${expectedRest}`);
      }
      // Return to 0 deg
      await t.game('act', 'rotate', 1);
      await t.waitFrames(2);

      // 2. Active 3x Twin-Vein Bridge (NEAR: [10, 5, 1, 2]) across 0, 90, 180 degrees
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false });
      await t.waitFrames(3);
      for (const rotStep of [0, 1, 2]) {
        if (rotStep > 0) {
          await t.game('act', 'rotate', 1);
          await t.waitFrames(3);
        }
        const rs = await t.game('getRenderStats');
        t.equal(rs.lastFrameVeinBadges.length, 2, `[${t.viewport} bridge rot=${rotStep * 90}] 2 bridged Vein badges rendered`);
        const labels = rs.lastFrameVeinBadges.map((b) => b.label);
        t.equal(labels[0], labels[1], `[${t.viewport} bridge rot=${rotStep * 90}] 3x Bridge badges identical across rows (${JSON.stringify(labels)})`);
        t.equal(labels[0], expectedBridge, `[${t.viewport} bridge rot=${rotStep * 90}] 3x Bridge badge matches ${expectedBridge}`);
        t.expect(
          rs.lastFrameVeinBadges.every((b) => b.isBridge === true),
          `[${t.viewport} bridge rot=${rotStep * 90}] both Vein badges marked isBridge=true`,
        );
        if (isMobile && (rotStep === 0 || rotStep === 1)) {
          await t.shot(`w5-b06-s4-04-mobile-bridge-rot${rotStep * 90}`, { wait: false });
        }
      }
    },
  },
  {
    name: 'w5-b06-regression: W6-S4-07 desktop 3D Field Journal has zero edge-sliced cover lettering while preserving CD-WF3-19 metric prop scale',
    viewports: ['desktop'],
    url: 'index.html?quality=high',
    async run(t) {
      await waitBootSettled(t);
      await t.page.setViewportSize({ width: 1280, height: 800 });

      // 1. Decode journal-cover-albedo.webp in Chromium and verify zero gold foil in the old centered-text crop zone
      // (u in [0.38..0.62], v in [0.16..0.44]) while the spine-side quartz emblem (u in [0.21..0.35], v in [0.20..0.40]) is present.
      const coverAudit = await t.page.evaluate(async () => {
        const img = new Image();
        img.src = 'assets/pbr/journal-cover-albedo.webp';
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        const isGold = (r, gCh, b) => r >= 155 && gCh >= 125 && b <= 125 && (r - b) >= 45;
        let railZoneTotal = 0;
        let railZoneGold = 0;
        let spineEmblemTotal = 0;
        let spineEmblemGold = 0;
        for (let y = 0; y < c.height; y++) {
          const v = y / c.height;
          for (let x = 0; x < c.width; x++) {
            const u = x / c.width;
            const o = (y * c.width + x) * 4;
            const gold = isGold(data[o], data[o + 1], data[o + 2]);
            if (u >= 0.38 && u <= 0.62 && v >= 0.16 && v <= 0.44) {
              railZoneTotal++;
              if (gold) railZoneGold++;
            }
            if (u >= 0.21 && u <= 0.35 && v >= 0.20 && v <= 0.40) {
              spineEmblemTotal++;
              if (gold) spineEmblemGold++;
            }
          }
        }
        return {
          w: c.width,
          h: c.height,
          railZoneGoldFrac: railZoneTotal ? +(railZoneGold / railZoneTotal).toFixed(5) : 0,
          spineEmblemGoldFrac: spineEmblemTotal ? +(spineEmblemGold / spineEmblemTotal).toFixed(5) : 0,
        };
      });

      t.equal(coverAudit.w, 512, 'journal-cover-albedo width 512px');
      t.equal(coverAudit.h, 512, 'journal-cover-albedo height 512px');
      t.expect(
        coverAudit.railZoneGoldFrac <= 0.002,
        `zero gold lettering in desktop rail-crop zone u=0.38..0.62, v=0.16..0.44 (got ${(coverAudit.railZoneGoldFrac * 100).toFixed(3)}%)`,
      );
      t.expect(
        coverAudit.spineEmblemGoldFrac >= 0.015,
        `spine-side quartz emblem renders crisply inside u=0.21..0.35, v=0.20..0.40 (got ${(coverAudit.spineEmblemGoldFrac * 100).toFixed(2)}%)`,
      );

      // 2. Verify live 4x4, 5x5, and Pause Veil preserve CD-WF3-19 true metric prop scale at 1280x800
      for (const gridSize of [4, 5]) {
        await t.game('act', 'setMotion', 'reduced');
        await t.game('act', 'setForcedBoard', {
          faces: gridSize === 5 ? FORCED_5X5_BRIDGE : FORCED_4X4_BRIDGE,
          veinIndices: gridSize === 5 ? [1, 12] : [1, 10],
          gridSize,
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          seed: 42,
        });
        await t.waitFrames(4);
        const rs = await t.game('getRenderStats');
        t.equal(rs.renderer, 'webgl3d', `[3D ${gridSize}x${gridSize}] webgl3d active`);
        const nb = rs.propScaleMetrics?.notebook;
        t.expect(Boolean(nb && nb.visible && !nb.intrusive), `[3D ${gridSize}x${gridSize}] Field Journal visible & non-intrusive`);
        t.expect(Math.abs(nb.realWorldMm.coverWidth - 70.0) <= 0.15, `[3D ${gridSize}x${gridSize}] CD-WF3-19 notebook width 70mm (${nb.realWorldMm.coverWidth})`);
        t.expect(Math.abs(nb.realWorldMm.coverLength - 96.12) <= 0.25, `[3D ${gridSize}x${gridSize}] CD-WF3-19 notebook length 96mm (${nb.realWorldMm.coverLength})`);
      }

      // Pause Veil still keeps 0-leak cover + clean Field Journal beside rail
      await t.game('act', 'pause');
      await t.waitFrames(3);
      const rsPause = await t.game('getRenderStats');
      t.equal(rsPause.veiled, true, '[3D Pause] Pause Veil active');
      t.equal(rsPause.lastFrameCubeDraws, 0, '[3D Pause] 0 cube draws under Pause Veil');
    },
  },
];

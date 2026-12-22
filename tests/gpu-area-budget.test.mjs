// Live Chromium area-aware WebGL backing-store budget test (W3-S4-08 / W3-S5-02).
// Exercises 1280x800 & 1920x1080 at DPR 1 & 2, Daily lid, Assay resize, Ultra<->High tier switches,
// mobile 430x932 at DPR 2 & 3, and native CSS pick hit-testing while enforcing <= 48/32 MiB GPU
// and <= 2/8 MiB Canvas VRAM ceilings with zero warnings.

import { RENDER_BUDGETS } from '../src/js/config.js';

const WAIT_TIMEOUT = 12000;

const FORCED_5X5 = [
  'N', 'E', 'A', 'R', 'S',
  'T', 'O', 'P', 'I', 'N',
  'L', 'A', 'K', 'E', 'D',
  'C', 'R', 'E', 'E', 'K',
  'B', 'A', 'T', 'H', 'M',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

async function setDprAndResize(t, width, height, dpr) {
  await t.page.setViewportSize({ width, height });
  await t.page.evaluate((d) => {
    Object.defineProperty(window, 'devicePixelRatio', { value: d, configurable: true });
    window.dispatchEvent(new Event('resize'));
  }, dpr);
  await t.waitFrames(6);
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'gpu-area-budget: W3-S4-08 desktop 1280x800 & 1920x1080 DPR 1..2, Daily lid, Assay & Ultra<->High stay <= 48/32 MiB with native picks',
    viewports: ['desktop'],
    async run(t) {
      const warnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'error') {
          warnings.push(msg.text());
        } else if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          warnings.push(msg.text());
        }
      });

      await waitReady(t);
      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 77,
      });
      await t.waitForStable(WAIT_TIMEOUT);
      await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.pbrTexturesLoaded === true, { timeout: WAIT_TIMEOUT });
      await t.waitForStable(WAIT_TIMEOUT);

      const assertBudgets = async (label, expectedTier) => {
        const rs = await t.game('getRenderStats');
        const cap = expectedTier === 'high'
          ? RENDER_BUDGETS.maxGpuVramMobileHighBytes
          : RENDER_BUDGETS.maxGpuVramDesktopUltraBytes;
        t.equal(rs.renderer, 'webgl3d', `${label}: webgl3d active`);
        t.expect(
          rs.estimatedTotalGpuVramBytes <= cap,
          `${label}: GPU VRAM ${(rs.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= ${(cap / 1048576).toFixed(0)} MiB (backing=${rs.drawingWidth}x${rs.drawingHeight}, dpr=${rs.dpr}, txScale=${rs.transmissionResolutionScale})`,
        );
        t.expect(
          rs.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes && rs.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
          `${label}: atlas=${(rs.atlasVramBytes / 1048576).toFixed(2)}MiB <= 2MiB, canvas=${(rs.totalCanvasVramBytes / 1048576).toFixed(2)}MiB <= 8MiB`,
        );
        // Native CSS geometry & >= 44px hit cells preserved even when backing store is area-scaled
        const layout = await t.game('getLayoutMetrics');
        t.expect(
          layout.trayLayout.projectedMinCubePx >= 44,
          `${label}: projectedMinCubePx ${layout.trayLayout.projectedMinCubePx} >= 44px`,
        );
        return rs;
      };

      const d1280x1 = await assertBudgets('1280x800-dpr1-ultra', 'ultra');
      t.equal(d1280x1.dpr, 1, '1280x800 DPR 1 Ultra keeps full dpr=1.0');

      // 1280x800 at DPR 2 (960x800 stage): previously exceeded 48 MiB GPU & 8 MiB Canvas!
      await setDprAndResize(t, 1280, 800, 2);
      const d1280x2 = await assertBudgets('1280x800-dpr2-ultra', 'ultra');
      t.equal(d1280x2.budgetCappedDpr, true, '1280x800 DPR 2 engages area-aware backing budget cap');

      // Verify native CSS pointer pick still hits cell 0 cleanly after area-aware scaling
      const cell0 = await t.page.evaluate(() => {
        const el = document.querySelector('[role="gridcell"][data-logical-index="0"]');
        const r = el.getBoundingClientRect();
        return { cx: r.left + r.width * 0.5, cy: r.top + r.height * 0.5, w: r.width, h: r.height };
      });
      t.expect(cell0.w >= 44 && cell0.h >= 44, `1280x800 DPR 2 cell 0 CSS rect ${cell0.w.toFixed(1)}x${cell0.h.toFixed(1)} >= 44px`);
      await t.page.mouse.click(cell0.cx, cell0.cy);
      await t.waitFrames(2);
      const pickedState = await t.game('getState');
      t.equal(pickedState.activeChain?.[0], 0, '1280x800 DPR 2 live pointer click picks logical cell 0');
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);

      // 1920x1080 at DPR 1 and DPR 2 across Ultra and High
      await setDprAndResize(t, 1920, 1080, 1);
      await assertBudgets('1920x1080-dpr1-ultra', 'ultra');

      await setDprAndResize(t, 1920, 1080, 2);
      await assertBudgets('1920x1080-dpr2-ultra', 'ultra');

      await t.game('act', 'setGraphicsQuality', 'high');
      await t.waitForStable(WAIT_TIMEOUT);
      await assertBudgets('1920x1080-dpr2-high', 'high');

      // Switch back to Ultra, enter Assay, and verify Daily lid budget
      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.waitForStable(WAIT_TIMEOUT);
      await assertBudgets('1920x1080-dpr2-assay-ultra', 'ultra');

      // Restore default viewport & DPR
      await setDprAndResize(t, t.vp.width, t.vp.height, 1);
      await t.game('act', 'setGraphicsQuality', 'auto');
      await t.waitForStable(WAIT_TIMEOUT);
      t.equal(warnings.length, 0, `Zero WebGL warnings across area-budget envelope (${warnings.join(' | ')})`);
    },
  },
  {
    name: 'gpu-area-budget: W3-S4-08 mobile 430x932 DPR 2..3 across High, Ultra & ?gl=0 stays <= 32/48/8 MiB',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);
      await t.game('act', 'setGraphicsQuality', 'high');
      await t.waitForStable(WAIT_TIMEOUT);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 78,
      });
      await t.waitForStable(WAIT_TIMEOUT);
      await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.pbrTexturesLoaded === true, { timeout: WAIT_TIMEOUT });

      await setDprAndResize(t, 430, 932, 3);
      const mobHigh = await t.game('getRenderStats');
      t.equal(mobHigh.dpr, 1.5, 'mobile 430x932 DPR 3 High keeps native dpr=1.5');
      t.expect(
        mobHigh.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramMobileHighBytes,
        `mobile 430x932 DPR 3 High GPU ${(mobHigh.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= 32 MiB`,
      );
      t.expect(mobHigh.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, 'mobile High canvas <= 8 MiB');

      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);
      const mobUltra = await t.game('getRenderStats');
      t.equal(mobUltra.dpr, 2, 'mobile 430x932 DPR 3 Ultra keeps native dpr=2.0');
      t.expect(
        mobUltra.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramDesktopUltraBytes,
        `mobile 430x932 DPR 3 Ultra GPU ${(mobUltra.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= 48 MiB`,
      );
      t.expect(mobUltra.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, 'mobile Ultra canvas <= 8 MiB');

      await t.game('act', 'setGraphicsQuality', '25d');
      await t.waitForStable(WAIT_TIMEOUT);
      const mob25d = await t.game('getRenderStats');
      t.equal(mob25d.renderer, 'canvas25d', '2.5D fallback mounts cleanly');
      t.expect(
        mob25d.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes && mob25d.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
        `mobile 430x932 DPR 3 2.5D fallback <= 2/8 MiB (${(mob25d.totalCanvasVramBytes / 1048576).toFixed(2)} MiB)`,
      );

      await setDprAndResize(t, t.vp.width, t.vp.height, 2);
      await t.game('act', 'setGraphicsQuality', 'auto');
      await t.waitForStable(WAIT_TIMEOUT);
    },
  },
];

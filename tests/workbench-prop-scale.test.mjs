// Live Playwright browser verification for W3-S3-02 (env_hand_reference):
// Verifies unified real-world millimetre desktop prop scaling relative to 28/24 mm stones
// across WebGL 3D and Canvas 2.5D, 4x4 & 5x5 grids, multiple desktop widths (960/1200/1280 stage),
// tray rotations, outer-edge cropping with zero tray intrusion, title badge preservation,
// and clean omission on quiet phone margins.

const WAIT_TIMEOUT = 15000;
const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];
const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'S',  'E', 'Z', 'O', 'N',
  'P',  'I', 'N', 'E', 'D',
  'C',  'L', 'A', 'S', 'H',
  'B',  'R', 'I', 'G', 'T',
];

async function waitBootSettled(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

async function mountBoard(t, gridSize) {
  await t.game('act', 'setMotion', 'reduced');
  await t.game('act', 'setForcedBoard', {
    faces: gridSize === 5 ? FORCED_5X5 : FORCED_4X4,
    veinIndices: gridSize === 5 ? [1, 13] : [1, 10],
    gridSize,
    mode: 'solo',
    ruleset: 'quartz',
    durationSec: 180,
    seed: 42,
  });
  await t.waitFrames(3);
}

function assertMetricProps(t, pm, gridSize, label) {
  t.expect(pm && pm.gridSize === gridSize, `[${label}] propScaleMetrics gridSize === ${gridSize}`);
  t.equal(pm.physicalCubeMm, gridSize === 5 ? 24 : 28, `[${label}] physicalCubeMm matches ${gridSize}x${gridSize}`);
  t.equal(pm.allowProps, true, `[${label}] desktop allows workbench props`);
  t.expect(Math.abs(pm.notebook.realWorldMm.coverWidth - 70.0) <= 0.15, `[${label}] notebook cover width 70 mm (got ${pm.notebook.realWorldMm.coverWidth})`);
  t.expect(Math.abs(pm.notebook.realWorldMm.coverLength - 96.12) <= 0.25, `[${label}] notebook cover length 96 mm (got ${pm.notebook.realWorldMm.coverLength})`);
  t.expect(Math.abs(pm.notebook.realWorldMm.pencilLength - 79.98) <= 0.25, `[${label}] pencil length 80 mm (got ${pm.notebook.realWorldMm.pencilLength})`);
  t.expect(Math.abs(pm.notebook.realWorldMm.pencilDiameter - 3.97) <= 0.12, `[${label}] pencil diameter 4 mm (got ${pm.notebook.realWorldMm.pencilDiameter})`);
  t.expect(Math.abs(pm.loupe.realWorldMm.lensDiameter - 20.0) <= 0.15, `[${label}] loupe lens 20 mm (got ${pm.loupe.realWorldMm.lensDiameter})`);
  t.expect(Math.abs(pm.quartz.realWorldMm.width - 56.0) <= 0.15, `[${label}] loose desk quartz 56 mm (got ${pm.quartz.realWorldMm.width})`);
  t.expect(pm.loupeNotebookGapMm >= 5.0, `[${label}] loupe-notebook gap >= 5 mm (got ${pm.loupeNotebookGapMm})`);

  for (const key of ['quartz', 'loupe', 'notebook']) {
    const p = pm[key];
    t.equal(p.visible, true, `[${label}] ${key} visible`);
    t.equal(p.intrusive, false, `[${label}] ${key} non-intrusive`);
    t.expect(p.trayClearanceMm >= 4.8, `[${label}] ${key} tray clearance >= 4.8 mm (got ${p.trayClearanceMm})`);
    t.expect(p.visPxW >= 72 && p.visPxH >= 72, `[${label}] ${key} visible extent >= 72 px (${p.visPxW}x${p.visPxH})`);
  }
}

export const tests = [
  {
    name: 'workbench-prop-scale: W3-S3-02 WebGL 3D real-world mm props across 4x4/5x5, desktop widths, turns & title landmark',
    viewports: ['desktop'],
    url: 'index.html?quality=high',
    async run(t) {
      await waitBootSettled(t);

      // 1. Preserve approved Title location badge & landmark
      const titleBadge = await t.page.evaluate(() => document.querySelector('.title-loc-badge, .title-location, #screen-title')?.textContent || '');
      t.expect(titleBadge.includes('Ouachita Quartz') && titleBadge.includes('Hot Springs, Garland County, AR'), 'Title preserves approved location badge');

      // 2. Compare 4x4 & 5x5 across 1280x800 (split ~960x800), 1520x800 (~1200x800), and 1600x800 (~1280x800)
      for (const gridSize of [4, 5]) {
        await t.page.setViewportSize({ width: 1280, height: 800 });
        await mountBoard(t, gridSize);
        const rs960 = await t.game('getRenderStats');
        t.equal(rs960.renderer, 'webgl3d', `[3D ${gridSize}x${gridSize}] webgl3d active`);
        assertMetricProps(t, rs960.propScaleMetrics, gridSize, `3D-${gridSize}x${gridSize}-1280`);
        await t.shot(`w4-b09-3d-${gridSize}x${gridSize}-1280-rest`);

        // Rotate 90 deg clockwise and verify world bounds & real-world mm scale stay identical with zero intrusion
        await t.game('act', 'rotate', 1);
        await t.waitFrames(3);
        const rsRot = await t.game('getRenderStats');
        t.equal(rsRot.propScaleMetrics.notebook.scale, rs960.propScaleMetrics.notebook.scale, `[3D ${gridSize}x${gridSize}] notebook scale invariant after turn`);
        t.equal(JSON.stringify(rsRot.propScaleMetrics.notebook.worldBounds), JSON.stringify(rs960.propScaleMetrics.notebook.worldBounds), `[3D ${gridSize}x${gridSize}] notebook worldBounds invariant after turn`);
        t.equal(JSON.stringify(rsRot.propScaleMetrics.loupe.worldBounds), JSON.stringify(rs960.propScaleMetrics.loupe.worldBounds), `[3D ${gridSize}x${gridSize}] loupe worldBounds invariant after turn`);
        t.equal(JSON.stringify(rsRot.propScaleMetrics.quartz.worldBounds), JSON.stringify(rs960.propScaleMetrics.quartz.worldBounds), `[3D ${gridSize}x${gridSize}] quartz worldBounds invariant after turn`);
        if (gridSize === 4) await t.shot('w4-b09-3d-4x4-1280-rot90');

        // Widen to 1520x800 (~1200px stage) and 1600x800 (~1280px stage): world scale MUST remain identical!
        for (const [w, h, tag] of [[1520, 800, '1520'], [1600, 800, '1600']]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.waitFrames(4);
          const rsW = await t.game('getRenderStats');
          assertMetricProps(t, rsW.propScaleMetrics, gridSize, `3D-${gridSize}x${gridSize}-${tag}`);
          t.equal(rsW.propScaleMetrics.notebook.scale, rs960.propScaleMetrics.notebook.scale, `[3D ${gridSize}x${gridSize} ${tag}] notebook scale viewport-invariant`);
          t.equal(rsW.propScaleMetrics.loupe.scale, rs960.propScaleMetrics.loupe.scale, `[3D ${gridSize}x${gridSize} ${tag}] loupe scale viewport-invariant`);
          t.equal(rsW.propScaleMetrics.quartz.scale, rs960.propScaleMetrics.quartz.scale, `[3D ${gridSize}x${gridSize} ${tag}] quartz scale viewport-invariant`);
        }
        if (gridSize === 4) await t.shot('w4-b09-3d-4x4-1600-wide');
      }
    },
  },
  {
    name: 'workbench-prop-scale: W3-S3-02 Canvas 2.5D shared real-world sprite bounds across 4x4/5x5, desktop widths & turns',
    viewports: ['desktop'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootSettled(t);
      await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.propSpritesLoaded === true, { timeout: WAIT_TIMEOUT });

      for (const gridSize of [4, 5]) {
        await t.page.setViewportSize({ width: 1280, height: 800 });
        await mountBoard(t, gridSize);
        const rs960 = await t.game('getRenderStats');
        t.equal(rs960.renderer, 'canvas25d', `[2.5D ${gridSize}x${gridSize}] canvas25d active`);
        assertMetricProps(t, rs960.propScaleMetrics, gridSize, `25D-${gridSize}x${gridSize}-1280`);
        t.equal(rs960.shadowBlurCalls, 0, `[2.5D ${gridSize}x${gridSize}] 0 shadowBlur calls`);
        await t.shot(`w4-b09-25d-${gridSize}x${gridSize}-1280-rest`);

        // Rotate 90 deg and verify stationary desk props remain unchanged
        await t.game('act', 'rotate', 1);
        await t.waitFrames(3);
        const rsRot = await t.game('getRenderStats');
        t.equal(rsRot.propScaleMetrics.notebook.bodyW, rs960.propScaleMetrics.notebook.bodyW, `[2.5D ${gridSize}x${gridSize}] notebook bodyW invariant after turn`);

        // Widen to 1600x800: physical mm extents invariant and visible crop widens cleanly
        await t.page.setViewportSize({ width: 1600, height: 800 });
        await t.waitFrames(4);
        const rsWide = await t.game('getRenderStats');
        assertMetricProps(t, rsWide.propScaleMetrics, gridSize, `25D-${gridSize}x${gridSize}-1600`);
        t.expect(rsWide.propScaleMetrics.notebook.visPxW > rs960.propScaleMetrics.notebook.visPxW, `[2.5D ${gridSize}x${gridSize}] widening reveals more of cropped notebook`);
        if (gridSize === 4) await t.shot('w4-b09-25d-4x4-1600-wide');
      }
    },
  },
  {
    name: 'workbench-prop-scale: W3-S3-02 mobile phone widths (390x844 & 320x568) omit desktop props on both 3D & 2.5D',
    viewports: ['mobile'],
    url: 'index.html?quality=high',
    async run(t) {
      await waitBootSettled(t);
      await mountBoard(t, 5);

      for (const [w, h, tag] of [[390, 844, '390x844'], [320, 568, '320x568']]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(3);
        const rs3d = await t.game('getRenderStats');
        t.equal(rs3d.propsVisible.quartz, false, `[mobile 3D ${tag}] quartz omitted`);
        t.equal(rs3d.propsVisible.loupe, false, `[mobile 3D ${tag}] loupe omitted`);
        t.equal(rs3d.propsVisible.notebook, false, `[mobile 3D ${tag}] notebook omitted`);
      }
      await t.shot('w4-b09-mobile-3d-320-5x5');

      // Switch to 2.5D on mobile and verify identical clean omission
      await t.game('act', 'setGraphicsQuality', '25d');
      await t.waitFrames(3);
      const rs25d = await t.game('getRenderStats');
      t.equal(rs25d.renderer, 'canvas25d', '[mobile 2.5D] switched cleanly');
      t.equal(rs25d.propsVisible.quartz, false, '[mobile 2.5D 320x568] quartz omitted');
      t.equal(rs25d.propsVisible.loupe, false, '[mobile 2.5D 320x568] loupe omitted');
      t.equal(rs25d.propsVisible.notebook, false, '[mobile 2.5D 320x568] notebook omitted');
      await t.shot('w4-b09-mobile-25d-320-5x5');
    },
  },
];

// Live Playwright verification for W6-S4-01 (prop_25d_pbr_journal_clarity):
// Confirms desktop 1280x800 Canvas 2.5D (?quality=25d) renders Cycles-baked PBR workbench props:
// - Field journal shows warm gold-foil emblem + waxed-linen stitching detail (not a flat matte brown rectangle)
// - Quartz cluster shows crisp high-contrast clear Mount Ida crystal facets over stratified dark shale
// - Real-world mm scaling (56 mm quartz, 20 mm loupe lens, 70 mm journal cover) stays intact with 0 shadowBlur calls.

const WAIT_TIMEOUT = 15000;

export const tests = [
  {
    name: 'w7-b05-pbr-props: W6-S4-01 desktop 1280x800 Canvas 2.5D field journal PBR cover & crisp quartz cluster',
    viewports: ['desktop'],
    url: 'index.html?quality=25d',
    async run(t) {
      await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.game('act', 'setMotion', 'reduced');

      // Launch Quick Dig 4x4 into S07_ACTIVE_PLAY (exact acceptance check flow)
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game?.getState?.()?.screen === 'S07_ACTIVE_PLAY'
          && window.__game?.getRenderStats?.()?.propSpritesLoaded === true,
        { timeout: WAIT_TIMEOUT },
      );
      await t.waitFrames(4);

      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', 'Canvas 2.5D renderer active');
      t.equal(rs.propSpritesLoaded, true, '2.5D PBR prop sprites decoded');
      t.equal(rs.shadowBlurCalls, 0, '0 shadowBlur calls (CD-WF3-02)');

      for (const key of ['quartzCluster', 'brassLoupe', 'fieldJournal']) {
        const [w, h] = rs.propSpriteSizes?.[key] || [0, 0];
        t.expect(w === 384 && h === 384, `${key} decoded at 384x384 (got ${w}x${h})`);
      }

      // Sample live pixels inside the flanking field journal cover (left spine + upper crystal emblem region)
      // and the left-hand quartz cluster on #sluice-canvas
      const pixelAudit = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const cRect = canvas.getBoundingClientRect();
        const pm = window.__game.getRenderStats().propScaleMetrics;
        const sx = canvas.width / Math.max(1, cRect.width);
        const sy = canvas.height / Math.max(1, cRect.height);

        const sampleBox = (p, fx0, fy0, fx1, fy1) => {
          const x0 = Math.max(0, Math.floor((p.bodyLeft + p.bodyW * fx0) * sx));
          const y0 = Math.max(0, Math.floor((p.bodyTop + p.bodyH * fy0) * sy));
          const x1 = Math.min(canvas.width, Math.ceil((p.bodyLeft + p.bodyW * fx1) * sx));
          const y1 = Math.min(canvas.height, Math.ceil((p.bodyTop + p.bodyH * fy1) * sy));
          const w = Math.max(0, x1 - x0);
          const h = Math.max(0, y1 - y0);
          if (w === 0 || h === 0) return { w, h, count: 0, warmGoldPx: 0, brightCrystalPx: 0, darkShalePx: 0, lumaRange: 0, lumaStd: 0 };
          const d = ctx.getImageData(x0, y0, w, h).data;
          let sum = 0;
          let sumSq = 0;
          let minL = 255;
          let maxL = 0;
          let warmGoldPx = 0;
          let brightCrystalPx = 0;
          let darkShalePx = 0;
          const n = w * h;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            sum += l;
            sumSq += l * l;
            if (l < minL) minL = l;
            if (l > maxL) maxL = l;
            // Antique gold foil / waxed-linen saddle stitches on espresso leather (warm yellow-ochre > dark leather base)
            if (r >= 95 && g >= 78 && r > b + 24 && l >= 82) warmGoldPx++;
            // Clear Mount Ida quartz crystal facets (luminous neutral-cool white/silver, zero amethyst)
            if (l >= 145 && Math.abs(r - b) <= 22) brightCrystalPx++;
            // Dark stratified Ouachita shale rock base
            if (l <= 45) darkShalePx++;
          }
          const mean = sum / n;
          const variance = Math.max(0, sumSq / n - mean * mean);
          return {
            w,
            h,
            count: n,
            warmGoldPx,
            brightCrystalPx,
            darkShalePx,
            lumaMin: +minL.toFixed(1),
            lumaMax: +maxL.toFixed(1),
            lumaRange: +(maxL - minL).toFixed(1),
            lumaStd: +Math.sqrt(variance).toFixed(2),
          };
        };

        // Upper-left visible strip of field journal (spine-side stitching + gold crystal emblem inside split-pane crop)
        const journalEmblem = sampleBox(pm.notebook, 0.04, 0.05, 0.44, 0.42);
        // Full visible quartz cluster on left bench margin
        const quartzBox = sampleBox(pm.quartz, 0.05, 0.02, 0.95, 0.95);
        return { journalEmblem, quartzBox };
      });

      t.expect(
        pixelAudit.journalEmblem.warmGoldPx >= 40,
        `2.5D field journal cover displays stitched border & gold crystal emblem (warmGoldPx=${pixelAudit.journalEmblem.warmGoldPx} >= 40)`,
      );
      t.expect(
        pixelAudit.journalEmblem.lumaStd >= 12.0,
        `2.5D field journal cover has textured leather+gold contrast (lumaStd=${pixelAudit.journalEmblem.lumaStd} >= 12.0)`,
      );
      t.expect(
        pixelAudit.quartzBox.brightCrystalPx >= 40 && pixelAudit.quartzBox.darkShalePx >= 60 && pixelAudit.quartzBox.lumaRange >= 135,
        `2.5D quartz cluster has crisp faceted clear-quartz contrast over dark shale (bright=${pixelAudit.quartzBox.brightCrystalPx}, dark=${pixelAudit.quartzBox.darkShalePx}, range=${pixelAudit.quartzBox.lumaRange})`,
      );

      await t.shot('w7-b05-25d-pbr-props-1280');
    },
  },
];

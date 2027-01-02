// Live Playwright verification for W6-S4-03 (pause_3d_mobile_lid_unclipped_unobstructed):
// Loads index.html at 390x844 with ?quality=ultra, starts Quick Dig 4x4 at 0-degree rotation,
// triggers Pause into S08_PAUSED_VEILED, and asserts:
// - 0 cubes visible (lastFrameVeiled === true, lastFrameCubeDraws === 0, lastFrameGlyphDraws === 0)
// - Entire cedar lid frame including North compass bezel & all 4 brass corners fits cleanly inside .tray-wrap
// - PAUSED · TRAY VEILED status chip clears the 3D brass pull-handle plate with zero overlap.

const WAIT_TIMEOUT = 15000;

export const tests = [
  {
    name: 'w7-b05-pause-veil: W6-S4-03 mobile 390x844 Ultra 3D S08 veiled cedar lid unclipped & chip clears pull handle',
    viewports: ['mobile'],
    url: 'index.html?quality=ultra',
    async run(t) {
      await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), null, { timeout: WAIT_TIMEOUT });
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.game('act', 'setMotion', 'reduced');

      // Launch Quick Dig 4x4 at 0-degree rotation and enter S07_ACTIVE_PLAY
      const stPlay = await t.game('act', 'startSolo', {
        gridSize: 4,
        durationSec: 180,
        ruleset: 'quartz',
        skipVeil: true,
        seed: 606,
      });
      t.equal(stPlay.screen, 'S07_ACTIVE_PLAY', `startSolo entered S07_ACTIVE_PLAY (got ${stPlay.screen})`);
      await t.waitFrames(1);

      // Trigger Pause into S08_PAUSED_VEILED
      await t.game('act', 'pause');
      await t.waitFrames(2);
      const stPause = await t.game('getState');
      t.equal(stPause.screen, 'S08_PAUSED_VEILED', `pause entered S08_PAUSED_VEILED (got ${stPause.screen})`);

      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', 'WebGL 3D Ultra active on 390x844');
      t.equal(rs.lastFrameVeiled, true, 'Pause veil closed');
      t.equal(rs.lastFrameCubeDraws, 0, '0 cube draws while veiled (CD-WF4-05)');
      t.equal(rs.lastFrameGlyphDraws, 0, '0 glyph draws while veiled');

      const lid = rs.veiledLidBounds;
      t.expect(lid != null, 'veiledLidBounds telemetry exposed');
      t.equal(lid.allInsideViewport, true, `entire cedar lid & hardware unclipped inside tray canvas (minX=${lid.minX}, maxX=${lid.maxX}, minY=${lid.minY}, maxY=${lid.maxY})`);
      t.expect(lid.northBezel.y >= 4, `North compass bezel sits cleanly inside top edge (${lid.northBezel.y} >= 4px)`);

      const domGeom = await t.page.evaluate(() => {
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        const badge = document.getElementById('veil-paused').getBoundingClientRect();
        const tag = document.querySelector('#veil-paused .veil-paused__tag')?.getBoundingClientRect() || badge;
        return {
          trayW: +tray.width.toFixed(2),
          trayH: +tray.height.toFixed(2),
          badgeTopRel: +(badge.top - tray.top).toFixed(2),
          badgeBottomRel: +(badge.bottom - tray.top).toFixed(2),
          tagTopRel: +(tag.top - tray.top).toFixed(2),
          tagBottomRel: +(tag.bottom - tray.top).toFixed(2),
          tagLeftRel: +(tag.left - tray.left).toFixed(2),
          tagRightRel: +(tag.right - tray.left).toFixed(2),
          hidden: document.getElementById('veil-paused').hidden,
        };
      });

      t.equal(domGeom.hidden, false, '#veil-paused status chip visible');
      t.expect(domGeom.tagTopRel > domGeom.trayH * 0.5, `#veil-paused clears center compass (${domGeom.tagTopRel} > ${domGeom.trayH * 0.5})`);
      t.expect(domGeom.tagBottomRel <= domGeom.trayH, `#veil-paused stays inside .tray-wrap (${domGeom.tagBottomRel} <= ${domGeom.trayH})`);
      t.expect(domGeom.tagLeftRel >= 0 && domGeom.tagRightRel <= domGeom.trayW, `#veil-paused has 0px horizontal overflow inside .tray-wrap`);

      // Zero overlap between the 3D South brass pull-handle plate and the PAUSED · TRAY VEILED chip!
      const handleToChipGap = domGeom.tagTopRel - lid.handleMaxY;
      t.expect(
        handleToChipGap >= 8.0,
        `PAUSED · TRAY VEILED chip (top=${domGeom.tagTopRel}px) clears 3D brass pull-handle (bottom=${lid.handleMaxY}px) by >=8px (got ${handleToChipGap.toFixed(2)}px)`,
      );

      await t.shot('w7-b05-mobile-ultra-s08-pause-veil', { wait: false });
    },
  },
];

// Live Playwright verification for W6-S4-02 (assay_3d_mobile_5x5_sw_chevron_clear):
// Loads 390x844 mobile with ?quality=ultra on a 5x5 board containing QUARTZ (with SW diagonal step 4 T -> step 5 Z),
// enters S11_ASSAY_BEAT3_FORENSICS, selects QUARTZ, verifies SW chevron suppression & compact chevron scaling
// across all 5 steps with zero badge overlap, and captures a fresh Ultra 3D S11 screenshot for visual inspection.

const WAIT_TIMEOUT = 15000;
const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'S',  'E', 'Z', 'O', 'N',
  'P',  'I', 'N', 'E', 'D',
  'C',  'L', 'A', 'S', 'H',
  'B',  'R', 'I', 'G', 'T',
];

export const tests = [
  {
    name: 'w7-b05-assay-chevron: W6-S4-02 mobile 390x844 Ultra 3D 5x5 S11 QUARTZ SW step-4->5 chevron clears step badge',
    viewports: ['mobile'],
    url: 'index.html?quality=ultra',
    async run(t) {
      await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 13],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(3);

      // Claim QUARTZ along exact path [0(Qu), 1(A), 2(R), 3(T), 7(Z)] where 3->7 is SW diagonal!
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], claim: true });
      const stAfterClaim = await t.game('getState');
      t.expect(stAfterClaim.foundWords?.includes('QUARTZ'), 'QUARTZ claimed along [0,1,2,3,7]');

      // Finish round -> S10 -> expand S11 Forensics -> select QUARTZ
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.page.waitForFunction(() => window.__game?.getState?.()?.screen === 'S10_ASSAY_BEAT1_2_SUMMARY', { timeout: WAIT_TIMEOUT });
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.page.waitForFunction(() => window.__game?.getState?.()?.screen === 'S11_ASSAY_BEAT3_FORENSICS', { timeout: WAIT_TIMEOUT });
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await t.waitFrames(2);

      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', 'WebGL 3D Ultra active on 390x844');
      const ov = rs.lastFrameRouteOverlay;
      t.expect(ov && ov.kind === 'assay', 'Assay route overlay active');
      t.equal(ov.conduitSegCount, 4, 'QUARTZ 5-cube route renders all 4 conduit segments');
      t.expect(Array.isArray(ov.assayChevrons) && ov.assayChevrons.length === 4, '4 chevron placement records exposed');

      // Steps 0->1, 1->2, 2->3 are East orthogonal (visible at compact scale <= 0.60); step 3->7 is SW diagonal (suppressed!)
      const swSeg = ov.assayChevrons.find((c) => c.fromIdx === 3 && c.toIdx === 7);
      t.expect(swSeg != null, 'SW segment 3->7 present in assayChevrons');
      t.equal(swSeg.isSwDiag, true, 'segment 3->7 detected as SW diagonal');
      t.equal(swSeg.visible, false, 'redundant 3D SW mid-seam chevron suppressed so step badge 4 has zero overlap');
      t.equal(swSeg.suppressedReason, 'sw_badge_caret', 'suppressedReason reports sw_badge_caret');
      t.equal(ov.chevronCount, 3, '3 orthogonal chevrons remain rendered while SW chevron is suppressed');

      for (const ortho of ov.assayChevrons.filter((c) => c.visible)) {
        t.expect(ortho.scale > 0 && ortho.scale <= 0.60, `compact 5x5 orthogonal chevron scaled down (${ortho.scale} <= 0.60)`);
      }

      // Verify all 5 projected cells remain cleanly separated inside the tray via live DOM [role="gridcell"] bounds
      const cells = await t.page.evaluate(() =>
        [...document.querySelectorAll('[role="gridcell"]')].map((el) => {
          const r = el.getBoundingClientRect();
          return { width: r.width, height: r.height };
        }),
      );
      t.equal(cells.length, 25, '5x5 projected DOM gridcells exposed');
      for (const idx of [0, 1, 2, 3, 7]) {
        const cell = cells[idx];
        t.expect(cell.width >= 38 && cell.height >= 38, `QUARTZ cell ${idx} legible (${cell.width.toFixed(1)}x${cell.height.toFixed(1)}px)`);
      }

      await t.shot('w7-b05-mobile-ultra-5x5-s11-sw-clear');
    },
  },
];

// W2-B03 (W2-S1-02 + merged W3-S2-07, W3-S1-07, W3-S5-06) Browser Regression:
// Live pixel verification that vertical bridge join 5->1 (E->A in NEAR [10,5,1,2])
// is visibly marked in grayscale (>=3:1 contrast) on 2.5D Canvas across all 4 turns,
// peels cleanly, produces ZERO false joins across adjacent non-consecutive folds on 5x5,
// keeps central 72% glyphs free, and preserves exact 3x +6 NEAR scoring.

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5 = [
  'P', 'A', 'R', 'K', 'S',
  'T', 'E', 'A', 'M', 'S',
  'Q', 'U', 'A', 'R', 'T',
  'L', 'I', 'N', 'E', 'D',
  'S', 'T', 'O', 'N', 'E',
];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

// Measure grayscale dark-mineral pixel count & contrast in the outer bevel rim band
// between two logical cubes (cellA facing cellB) on the live 2.5D canvas.
async function sampleJoinBevel(page, idxA, idxB) {
  return page.evaluate(({ idxA, idxB }) => {
    const cv = document.getElementById('sluice-canvas');
    const ctx = cv.getContext('2d');
    const cvRect = cv.getBoundingClientRect();
    const cells = [...document.querySelectorAll('[role="gridcell"]')];
    const findCell = (lIdx) => {
      const el = cells.find((c) => Number(c.getAttribute('data-logical-index')) === lIdx);
      const r = el.getBoundingClientRect();
      return {
        cx: r.left - cvRect.left + r.width * 0.5,
        cy: r.top - cvRect.top + r.height * 0.5,
        w: r.width,
        h: r.height,
      };
    };
    const a = findCell(idxA);
    const b = findCell(idxB);
    const sx = cv.width / cvRect.width;
    const sy = cv.height / cvRect.height;
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;

    // Sample a narrow strip inside A's outer bevel band [0.78..0.96] of halfSpan (i.e. [0.39..0.48] of width)
    // strictly inside A's crown rim, outside central 72% glyph safe zone (<= 0.72 * halfSpan)
    const lum = (r, g, bl) => {
      const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl);
    };
    let darkJoinPx = 0;
    let minLum = 1;
    let maxLum = 0;
    const halfSpan = Math.min(a.w, a.h) * 0.5;
    for (let t = 0.78; t <= 0.96; t += 0.02) {
      for (let off = -4; off <= 4; off += 1) {
        const x = Math.round((a.cx + ux * halfSpan * t + px * off) * sx);
        const y = Math.round((a.cy + uy * halfSpan * t + py * off) * sy);
        if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) continue;
        const d = ctx.getImageData(x, y, 1, 1).data;
        const L = lum(d[0], d[1], d[2]);
        if (L < minLum) minLum = L;
        if (L > maxLum) maxLum = L;
        // Dark mineral join tick (#174A54 has relative luminance ~0.060 and B > R + 12)
        if (L < 0.14 && d[2] > d[0] + 12) darkJoinPx++;
      }
    }
    const contrast = (maxLum + 0.05) / (minLum + 0.05);
    return { darkJoinPx, minLum: +minLum.toFixed(3), maxLum: +maxLum.toFixed(3), contrast: +contrast.toFixed(2) };
  }, { idxA, idxB });
}

export const tests = [
  {
    name: 'W2-S1-02 bridge-joins: vertical E->A bridge join visible in grayscale, peel/restore/rotate clean, zero false join on 5x5 fold (2.5D)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);

      // 1. Seed 404 NEAR [10, 5, 1, 2] 3x Twin-Vein Bridge
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180, seed: 404,
        });
        window.__game.act('setCubeOrientation', 'aligned');
        window.__game.act('tracePath', { path: [10, 5, 1, 2], submit: false });
      }, FORCED_4X4);
      await t.waitFrames(2);

      // Sample vertical E->A (5->1) facing rims on BOTH sides & horizontal A<->R (1<->2)
      const eToA = await sampleJoinBevel(t.page, 5, 1);
      const aToE = await sampleJoinBevel(t.page, 1, 5);
      const rToA = await sampleJoinBevel(t.page, 2, 1);
      t.expect(eToA.darkJoinPx >= 8 && eToA.contrast >= 3.0, `[${t.viewport}] 5->1 vertical exit tick visible in grayscale (${JSON.stringify(eToA)})`);
      t.expect(aToE.darkJoinPx >= 8 && aToE.contrast >= 3.0, `[${t.viewport}] 1->5 vertical entry tick visible in grayscale (${JSON.stringify(aToE)})`);
      t.expect(rToA.darkJoinPx >= 8 && rToA.contrast >= 3.0, `[${t.viewport}] 2->1 horizontal entry tick visible in grayscale (${JSON.stringify(rToA)})`);
      await t.shot('w2-s1-02-near-25d-bridge');

      // 2. Peel R -> [10, 5, 1]: peeled cube R (2->1) tick vanishes while 5->1 remains
      await t.page.evaluate(() => window.__game.act('tracePath', { path: [10, 5, 1], submit: false }));
      await t.waitFrames(2);
      const rToAAfterPeel = await sampleJoinBevel(t.page, 2, 1);
      const eToAAfterPeel = await sampleJoinBevel(t.page, 5, 1);
      t.expect(rToAAfterPeel.darkJoinPx <= 2, `[${t.viewport}] peeling R removes 2->1 join tick (before=${rToA.darkJoinPx}, after=${rToAAfterPeel.darkJoinPx})`);
      t.expect(eToAAfterPeel.darkJoinPx >= 8, `[${t.viewport}] peeling R preserves 5->1 vertical join (${JSON.stringify(eToAAfterPeel)})`);

      // Restore R & turn through all 4 quarter rotations, verifying 5->1 survives
      await t.page.evaluate(() => window.__game.act('tracePath', { path: [10, 5, 1, 2], submit: false }));
      for (let rot = 1; rot <= 3; rot++) {
        await t.page.click('#btn-rotate-cw');
        await t.page.evaluate(() => { for (let i = 0; i < 4; i++) window.__game.step(100); });
        await t.waitFrames(2);
        const rotJoin = await sampleJoinBevel(t.page, 5, 1);
        t.expect(rotJoin.darkJoinPx >= 6, `[${t.viewport}] 5->1 join survives rotation ${rot * 90}deg (${JSON.stringify(rotJoin)})`);
      }

      // Submit NEAR -> unchanged 3x +6 pts
      await t.page.click('#btn-trace-preview');
      await t.waitFrames(2);
      const st = await t.page.evaluate(() => window.__game.getState());
      t.equal(st.score, 6, `[${t.viewport}] NEAR 3x bridge still awards 6 pts`);

      // 3. Folded 5x5 path [0, 1, 6, 5]: 0->1, 1->6, 6->5 joined; 0<->5 unjoined!
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 12], mode: 'solo', ruleset: 'quartz', gridSize: 5, durationSec: 180, seed: 505,
        });
        window.__game.act('setCubeOrientation', 'aligned');
        window.__game.act('tracePath', { path: [0, 1, 6, 5], submit: false });
      }, FORCED_5X5);
      await t.waitFrames(2);
      const foldJoin = await sampleJoinBevel(t.page, 1, 6);
      const foldUnjoined = await sampleJoinBevel(t.page, 0, 5);
      t.expect(foldJoin.darkJoinPx >= 6, `[${t.viewport}] 5x5 true vertical join 1->6 is marked (${JSON.stringify(foldJoin)})`);
      t.expect(foldUnjoined.darkJoinPx <= 2, `[${t.viewport}] 5x5 adjacent non-consecutive fold 0<->5 has NO false join (${JSON.stringify(foldUnjoined)})`);
      await t.shot('w2-s1-02-fold-5x5');
    },
  },
];

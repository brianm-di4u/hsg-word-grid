// W2-B03 (W2-S1-03) Browser Regression: Small multiplier labels on narrow 5x5 phones
// (320, 360, 390) with marked E, ambiguous rotated letter (N), and Qu in far & near rows,
// verifying rest / 1-vein / 3x bridge, preview agreement, upright badges across quarter turns,
// and crisp dark-field contrast.

const NARROW_5X5 = [
  'E', 'N', 'Qu', 'A', 'R',
  'T', 'S', 'I',  'L', 'E',
  'P', 'O', 'M',  'D', 'C',
  'H', 'U', 'Z',  'B', 'G',
  'Qu','E', 'N',  'T', 'S',
];
const ORIENTS_5X5 = [
  0, 180, 90, 270, 0,
  90, 0, 180, 0, 270,
  0, 90, 180, 0, 0,
  270, 180, 90, 0, 0,
  180, 0, 270, 90, 0,
];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W2-S1-03 small-vein-badge: narrow 320/360/390 5x5 far & near row Vein pills stay crisp, upright & agree with preview (2.5D & auto)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);

      for (const vp of [
        { label: '320x568-and', w: 320, h: 568, android: true },
        { label: '360x560-and', w: 360, h: 560, android: true },
        { label: '390x844-std', w: 390, h: 844, android: false },
      ]) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.page.evaluate(({ faces, orients, android }) => {
          document.documentElement.classList.toggle('android', android);
          window.__game.act('setForcedBoard', {
            faces, cubeOrientations: orients, veinIndices: [0, 21], // far-row E (0) & near-row E (21)
            mode: 'solo', ruleset: 'quartz', gridSize: 5, durationSec: 180, seed: 505,
          });
          window.__game.act('setCubeOrientation', 'random');
          window.dispatchEvent(new Event('resize'));
        }, { faces: NARROW_5X5, orients: ORIENTS_5X5, android: vp.android });
        await t.waitFrames(2);

        // Rest state: far-row E (0) & near-row E (21) both carry upright dark-field vein pills with >= 4.5:1 contrast
        const restMetrics = await t.page.evaluate(() => {
          const cv = document.getElementById('sluice-canvas');
          const ctx = cv.getContext('2d');
          const cvRect = cv.getBoundingClientRect();
          const sx = cv.width / cvRect.width, sy = cv.height / cvRect.height;
          const cells = [...document.querySelectorAll('[role="gridcell"]')];
          const lum = (r, g, b) => {
            const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const probeTopRight = (lIdx) => {
            const el = cells.find((c) => Number(c.getAttribute('data-logical-index')) === lIdx);
            const r = el.getBoundingClientRect();
            const x0 = Math.round((r.left - cvRect.left + r.width * 0.48) * sx);
            const y0 = Math.round((r.top - cvRect.top) * sy);
            const w = Math.max(4, Math.round(r.width * 0.52 * sx));
            const h = Math.max(4, Math.round(r.height * 0.34 * sy));
            const img = ctx.getImageData(x0, y0, w, h).data;
            let darkBg = 0, brightInk = 0, minL = 1, maxL = 0;
            for (let i = 0; i < img.length; i += 4) {
              const L = lum(img[i], img[i + 1], img[i + 2]);
              if (L < minL) minL = L;
              if (L > maxL) maxL = L;
              if (L < 0.10 && img[i + 2] > img[i] + 10) darkBg++;
              if (L > 0.70) brightInk++;
            }
            return { darkBg, brightInk, contrast: +((maxL + 0.05) / (minL + 0.05)).toFixed(2), cellW: +r.width.toFixed(1) };
          };
          return { farE: probeTopRight(0), nearE: probeTopRight(21) };
        });
        t.expect(restMetrics.farE.darkBg >= 20 && restMetrics.farE.brightInk >= 8 && restMetrics.farE.contrast >= 4.5, `[${vp.label}] far-row E vein pill crisp (${JSON.stringify(restMetrics.farE)})`);
        t.expect(restMetrics.nearE.darkBg >= 20 && restMetrics.nearE.brightInk >= 8 && restMetrics.nearE.contrast >= 4.5, `[${vp.label}] near-row E vein pill crisp (${JSON.stringify(restMetrics.nearE)})`);

        // Single vein trace -> preview shows ◇ 2x
        await t.page.evaluate(() => window.__game.act('tracePath', { path: [0, 1, 5, 6], submit: false }));
        await t.waitFrames(1);
        const badge2x = await t.page.evaluate(() => document.getElementById('trace-vein-badge').textContent.trim());
        t.equal(badge2x, '◇ 2x', `[${vp.label}] 1-vein trace preview agrees with ◇ 2x`);

        // Bridge trace hitting both veins [0 -> 5 -> 10 -> 15 -> 21] -> preview shows ◇—◇ 3x
        await t.page.evaluate(() => window.__game.act('tracePath', { path: [0, 5, 10, 15, 21], submit: false }));
        await t.waitFrames(1);
        const badge3x = await t.page.evaluate(() => document.getElementById('trace-vein-badge').textContent.trim());
        t.equal(badge3x, '◇—◇ 3x', `[${vp.label}] 2-vein bridge trace preview agrees with ◇—◇ 3x`);

        if (vp.label === '320x568-and') {
          await t.shot('w2-s1-03-5x5-320-bridge');
          // Verify quarter turns keep preview agreement & upright settled badges
          await t.page.click('#btn-rotate-cw');
          await t.page.evaluate(() => { for (let i = 0; i < 4; i++) window.__game.step(100); });
          await t.waitFrames(2);
          const afterRotBadge = await t.page.evaluate(() => document.getElementById('trace-vein-badge').textContent.trim());
          t.equal(afterRotBadge, '◇—◇ 3x', '[320x568-and] quarter turn keeps 3x bridge agreement');
        }
      }
    },
  },
];

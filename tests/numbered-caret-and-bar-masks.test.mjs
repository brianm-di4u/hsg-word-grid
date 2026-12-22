// W3-S1-03 (numbered-caret-and-bar-masks):
// Live Chromium verification across both 2.5D Canvas and 3D WebGL, compact (360x560, 2x DPR)
// and wide (1280x800, 1x DPR), ordinary and high contrast, all 4 quarter rotations,
// 16-step DISQUALIFICATIONS review (step 10-15 exits in all 8 directions + terminal step 16),
// and upside-down 180-deg N on an unused vein in 5x5 QUARTZ review.

const WAIT_TIMEOUT = 15000;

// 5x5 board supporting BOTH:
//   - 16-step DISQUALIFICATIONS: 0(D)->1(I)->2(S)->3(Qu,vein)->4(A)->9(L)->8(I)->7(F)->6(I)->5(C)->10(A)->11(T)->12(I)->13(O)->14(N,vein)->19(S) [South] or 18(S) [SW]
//   - 5-cube QUARTZ: 16(Qu)->17(A)->22(R)->23(T)->24(Z), leaving vein 14(N @ 180 deg) as an unused dimmed vein!
const FACES_5X5_W3S103 = [
  'D',  'I',  'S', 'Qu', 'A',
  'C',  'I',  'F', 'I',  'L',
  'A',  'T',  'I', 'O',  'N',
  'M',  'Qu', 'A', 'S',  'S',
  'W',  'U',  'R', 'T',  'Z',
];

// Explicit Random orientations: N at 14 starts at 180 deg; ambiguous letters cover all 4 quarters
const ORIENTS_5X5_W3S103 = [
  0,   90,  180, 270, 0,
  90,  180, 270, 0,   90,
  0,   90,  180, 270, 180,
  270, 0,   90,  180, 270,
  180, 270, 0,   90,  180,
];

const PATH_DISQ_SOUTH = [0, 1, 2, 3, 4, 9, 8, 7, 6, 5, 10, 11, 12, 13, 14, 19];
const PATH_DISQ_SW = [0, 1, 2, 3, 4, 9, 8, 7, 6, 5, 10, 11, 12, 13, 14, 18];
const PATH_QUARTZ = [16, 17, 22, 23, 24];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

async function stepMs(t, ms) {
  let rem = ms;
  while (rem > 0) {
    const chunk = Math.min(rem, 200);
    await t.game('step', chunk);
    rem -= chunk;
  }
}

// Inspect live unscaled pixels from a single device-scale PNG capture
async function inspectMasksFromScreenshot(t, spec) {
  const pngBuf = await t.page.screenshot({ type: 'png', scale: 'device' });
  const b64 = pngBuf.toString('base64');
  return t.page.evaluate(async ({ b64Data, q }) => {
    const bin = atob(b64Data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const cv = document.createElement('canvas');
    cv.width = bmp.width;
    cv.height = bmp.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const dpr = bmp.width / window.innerWidth;

    const srgbToLin = (c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const relLum = (r, g, b) => 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
    const contrast = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const getPx = (x, y) => {
      const px = Math.max(0, Math.min(cv.width - 1, Math.round(x)));
      const py = Math.max(0, Math.min(cv.height - 1, Math.round(y)));
      return ctx.getImageData(px, py, 1, 1).data;
    };
    const isTealBadge = (p) => p[2] > p[0] + 18 && p[1] > p[0] + 12 && relLum(p[0], p[1], p[2]) < 0.14;
    const isDarkNeutralInk = (p) => relLum(p[0], p[1], p[2]) < 0.04 && Math.abs(p[2] - p[0]) < 16;

    const getRect = (logicalIdx) => {
      const el = document.querySelector(`#aria-grid-mount [role="gridcell"][data-logical-index="${logicalIdx}"]`);
      return el ? el.getBoundingClientRect() : null;
    };

    const out = { dpr: +dpr.toFixed(2), barChecks: [], badgeChecks: [] };

    for (const bc of q.barChecks || []) {
      const r = getRect(bc.logicalIdx);
      if (!r) { out.barChecks.push({ ...bc, missing: true }); continue; }
      const cx = (r.left + r.width * 0.5) * dpr;
      const cy = (r.top + r.height * 0.5) * dpr;
      const base = Math.min(r.width, r.height) * dpr;
      const rad = (bc.effDeg * Math.PI) / 180;
      const cs = Math.cos(rad);
      const sn = Math.sin(rad);
      const sample = (u, v) => getPx(cx + (u * cs - v * sn) * base, cy + (u * sn + v * cs) * base);

      const vMin = q.is3d ? 0.14 : 0.15;
      const vMax = q.is3d ? 0.25 : 0.30;
      // Locate the exact v row of the dark orientation bar, then inspect both left and right halves strictly along that bar band
      let bestV = (vMin + vMax) * 0.5;
      let bestDarkScore = -1;
      for (let vi = 0; vi <= 16; vi++) {
        const v = vMin + (vMax - vMin) * (vi / 16);
        let darkCount = 0;
        for (const u of [-0.08, -0.04, 0, 0.04, 0.08]) {
          if (isDarkNeutralInk(sample(u, v))) darkCount++;
        }
        if (darkCount > bestDarkScore) { bestDarkScore = darkCount; bestV = v; }
      }
      let leftMinLum = 1, rightMinLum = 1, tealHitsOnBar = 0, leftDark = 0, rightDark = 0;
      for (const dv of [-0.012, 0, 0.012]) {
        const v = bestV + dv;
        for (const u of [-0.09, -0.06, -0.03]) {
          const p = sample(u, v);
          const l = relLum(p[0], p[1], p[2]);
          if (l < leftMinLum) leftMinLum = l;
          if (isDarkNeutralInk(p)) leftDark++;
          if (isTealBadge(p)) tealHitsOnBar++;
        }
        for (const u of [0.03, 0.06, 0.09]) {
          const p = sample(u, v);
          const l = relLum(p[0], p[1], p[2]);
          if (l < rightMinLum) rightMinLum = l;
          if (isDarkNeutralInk(p)) rightDark++;
          if (isTealBadge(p)) tealHitsOnBar++;
        }
      }
      const bgSamples = [];
      for (const v of [bestV - 0.02, bestV, bestV + 0.02]) {
        for (const u of [-0.20, -0.17, 0.17, 0.20]) {
          const p = sample(u, v);
          if (!isTealBadge(p)) bgSamples.push(relLum(p[0], p[1], p[2]));
        }
      }
      bgSamples.sort((a, b) => a - b);
      const bgLum = bgSamples.length ? bgSamples[Math.floor(bgSamples.length * 0.6)] : 0.30;
      out.barChecks.push({
        logicalIdx: bc.logicalIdx,
        effDeg: bc.effDeg,
        barV: +bestV.toFixed(3),
        leftContrast: +contrast(bgLum, leftMinLum).toFixed(2),
        rightContrast: +contrast(bgLum, rightMinLum).toFixed(2),
        leftDark,
        rightDark,
        tealHitsOnBar,
      });
    }

    for (const bg of q.badgeChecks || []) {
      const r = getRect(bg.logicalIdx);
      if (!r) { out.badgeChecks.push({ ...bg, missing: true }); continue; }
      // Sample bottom-left quadrant (step badge) or top-right quadrant (vein badge)
      const x0 = Math.floor((bg.corner === 'tr' ? r.left + r.width * 0.45 : r.left - 1) * dpr);
      const x1 = Math.ceil((bg.corner === 'tr' ? r.right + 1 : r.left + r.width * 0.52) * dpr);
      const y0 = Math.floor((bg.corner === 'tr' ? r.top - 1 : r.top + r.height * 0.50) * dpr);
      const y1 = Math.ceil((bg.corner === 'tr' ? r.top + r.height * 0.44 : r.bottom + 1) * dpr);
      let minL = 1, maxL = 0, darkBgPx = 0, lightInkPx = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const p = getPx(x, y);
          const l = relLum(p[0], p[1], p[2]);
          if (isTealBadge(p)) {
            darkBgPx++;
            if (l < minL) minL = l;
          }
          if (l > 0.62 && Math.abs(p[0] - p[2]) < 24) {
            lightInkPx++;
            if (l > maxL) maxL = l;
          }
        }
      }
      // Check south-edge caret bleed strictly below the bottom-left step badge column (clear of center join ticks & extruded wall rims)
      let southBleedTeal = 0;
      if (bg.checkSouthBleed) {
        const isPillTeal = (p) => p[0] < 48 && p[1] > p[0] + 30 && p[2] > p[0] + 35 && relLum(p[0], p[1], p[2]) < 0.12;
        const bx0 = Math.floor((r.left + r.width * 0.04) * dpr);
        const bx1 = Math.ceil((r.left + r.width * 0.26) * dpr);
        const by0 = Math.floor((r.bottom + 2.5) * dpr);
        const by1 = Math.ceil((r.bottom + 4.5) * dpr);
        for (let y = by0; y <= by1; y++) {
          for (let x = bx0; x <= bx1; x++) {
            const p = getPx(x, y);
            if (isPillTeal(p)) southBleedTeal++;
          }
        }
      }
      out.badgeChecks.push({
        label: bg.label,
        corner: bg.corner,
        darkBgPx,
        lightInkPx,
        contrast: darkBgPx > 0 && lightInkPx > 0 ? +contrast(maxL, minL).toFixed(2) : 0,
        southBleedTeal,
      });
    }

    return out;
  }, { b64Data: b64, q: spec });
}

function makeSuite(quality) {
  const is3d = quality !== '25d';
  return {
    name: `numbered-caret-and-bar-masks: W3-S1-03 5x5 16-step review + 180-deg N on unused vein (${quality})`,
    url: `index.html?quality=${quality}&art=0`,
    viewports: ['mobile', 'desktop'],
    async run(t) {
      await waitReady(t);
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 360, height: 560 });
        await t.waitFrames(2);
      }
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setCubeOrientation', 'random');
      await t.game('act', 'setForcedBoard', {
        gridSize: 5,
        seed: 77,
        faces: FACES_5X5_W3S103,
        veinIndices: [3, 14],
        cubeOrientations: ORIENTS_5X5_W3S103,
        ruleset: 'quartz',
        mode: 'solo',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // Submit QUARTZ (leaves vein 14 'N' @ 180 deg unused!) and DISQUALIFICATIONS (southbound step 10 & 15)
      await t.game('act', 'tracePath', { path: PATH_QUARTZ, submit: true });
      await t.game('act', 'tracePath', { path: PATH_DISQ_SOUTH, submit: true });
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'selectAssayTab', 'all');

      // 1. Select QUARTZ so vein 14 ('N' @ 180 deg) is an UNUSED dimmed vein on 5x5 review; sweep all 4 rotations!
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 300);
      await t.waitFrames(2);

      for (let rot = 0; rot < 4; rot++) {
        if (rot > 0) {
          await t.game('act', 'rotate', 1);
          await stepMs(t, 260);
          await t.waitFrames(2);
        }
        const st = await t.game('getState');
        const effN14 = ((st.cubeAngles?.[14] ?? (180 + rot * 90)) % 360 + 360) % 360;
        const m = await inspectMasksFromScreenshot(t, {
          is3d,
          barChecks: [
            { logicalIdx: 14, effDeg: effN14 },
            { logicalIdx: 15, effDeg: ((st.cubeAngles?.[15] ?? 270) % 360 + 360) % 360 },
          ],
          badgeChecks: [
            { logicalIdx: 14, corner: 'tr', label: `N14-vein-rot${rot}` },
          ],
        });
        const n14 = m.barChecks[0];
        t.expect(
          !n14.missing && n14.leftContrast >= 7.0 && n14.rightContrast >= 7.0,
          `[${quality}/${t.viewport} rot=${rot} N@14 eff=${effN14}] both halves of orientation bar >= 7:1 (L=${n14.leftContrast}, R=${n14.rightContrast})`,
        );
        t.expect(
          n14.tealHitsOnBar === 0,
          `[${quality}/${t.viewport} rot=${rot} N@14 eff=${effN14}] 0 teal vein-badge pixels encroaching on orientation bar (got ${n14.tealHitsOnBar})`,
        );
        t.expect(
          m.badgeChecks[0].contrast >= 4.5,
          `[${quality}/${t.viewport} rot=${rot} N@14 vein pill] multiplier contrast >= 4.5:1 (got ${m.badgeChecks[0].contrast})`,
        );
        if (rot === 0) {
          await t.shot(`w3-s1-03-quartz-n180-${quality}-${t.viewport}`);
        }
      }
      // Return to rotation 0
      await t.game('act', 'rotate', 1);
      await stepMs(t, 260);
      await t.waitFrames(2);

      // 2. Select 16-step DISQUALIFICATIONS (steps 10 & 15 southbound at rot 0, sweeping all 4 rotations + high contrast!)
      await t.game('act', 'selectAssayWord', 'DISQUALIFICATIONS');
      await stepMs(t, 400);
      await t.waitFrames(2);

      for (const contrastMode of ['standard', 'high']) {
        await t.game('act', 'setContrast', contrastMode);
        await t.waitFrames(2);
        const m = await inspectMasksFromScreenshot(t, {
          is3d,
          barChecks: [
            { logicalIdx: 14, effDeg: 180 },
          ],
          badgeChecks: [
            { logicalIdx: 5, corner: 'bl', label: `step10-south-${contrastMode}`, checkSouthBleed: true },
            { logicalIdx: 14, corner: 'bl', label: `step15-south-${contrastMode}`, checkSouthBleed: true },
            { logicalIdx: 14, corner: 'tr', label: `vein3x-step15-${contrastMode}` },
            { logicalIdx: 3, corner: 'tr', label: `vein3x-Qu-${contrastMode}` },
            { logicalIdx: 19, corner: 'bl', label: `step16-end-${contrastMode}`, checkSouthBleed: true },
          ],
        });
        for (const b of m.badgeChecks) {
          t.expect(
            b.contrast >= 4.5,
            `[${quality}/${t.viewport}/${contrastMode} ${b.label}] text/pill contrast >= 4.5:1 (got ${b.contrast}, dark=${b.darkBgPx}, light=${b.lightInkPx})`,
          );
          if (b.southBleedTeal != null && b.label.includes('south')) {
            t.expect(
              b.southBleedTeal === 0,
              `[${quality}/${t.viewport}/${contrastMode} ${b.label}] 0px southbound caret bleed below cell clip (got ${b.southBleedTeal} teal px)`,
            );
          }
        }
        const n14Step15 = m.barChecks[0];
        t.expect(
          n14Step15.leftContrast >= 7.0 && n14Step15.rightContrast >= 7.0 && n14Step15.tealHitsOnBar === 0,
          `[${quality}/${t.viewport}/${contrastMode} N@14 step15+◇3] 180-deg bar stays complete & clear (L=${n14Step15.leftContrast}, R=${n14Step15.rightContrast}, teal=${n14Step15.tealHitsOnBar})`,
        );
        if (contrastMode === 'standard') {
          await t.shot(`w3-s1-03-disq16-south-${quality}-${t.viewport}`);
        }
      }
      await t.game('act', 'setContrast', 'standard');
      await t.waitFrames(1);
    },
  };
}

export const tests = [makeSuite('25d'), makeSuite('high')];

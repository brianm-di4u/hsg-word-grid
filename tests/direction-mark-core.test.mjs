// W3-S2-06 (qs-surface-direction-core): Live Chromium unscaled pixel-readback verification
// that orientation base-lines on ambiguous letters (N, S, M, W, Z, U, H, I, O, X) across all
// 4 rotations (0/90/180/270 deg) retain a resolved dark core >= 7.0:1 against local quartz
// backing on compact 320x568 and 360x560 5x5 boards in both 3D WebGL (High DPR) and 2.5D Canvas
// across ordinary, vein, bridge, Assay, normal/high contrast, and Random/Auto/Aligned states.

const WAIT_TIMEOUT = 12000;

// 5x5 board packed with ambiguous letters across all 4 rotations + clean NEAR/SUNS/MOONS words
// Veins at 6 (S, 90 deg) and 12 (N, 180 deg) -> Chebyshev dist = 1? Wait: use veins 5 (N, 0 deg) and 12 (N, 180 deg) (Chebyshev = 2!)
const FACES_5X5_AMB = [
  'N', 'E', 'A', 'R', 'S',
  'N', 'S', 'M', 'W', 'Z',
  'U', 'H', 'N', 'O', 'X',
  'I', 'C', 'S', 'Z', 'M',
  'Qu','A', 'R', 'T', 'S',
];
// Assign all 4 rotations explicitly across rows/cols so every orientation is sampled in ordinary, vein, bridge & Assay states
const ORIENTS_5X5_AMB = [
  0,   90,  180, 270, 0,
  0,   90,  180, 270, 90,
  180, 270, 180, 90,  270,
  90,  0,   270, 0,   180,
  0,   90,  180, 270, 0,
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

// Measure isolated orientation mark peak core contrast vs local quartz backing from native unscaled PNG pixels
async function measureUnderlineCores(t, targets) {
  const pngBuf = await t.page.screenshot({ type: 'png', scale: 'device' });
  const b64 = pngBuf.toString('base64');
  return t.page.evaluate(async ({ b64Data, sampleTargets }) => {
    const bin = atob(b64Data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'image/png' });
    const bmp = await createImageBitmap(blob);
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

    const results = [];
    for (const tgt of sampleTargets) {
      const btn = document.querySelector(`#aria-grid-mount [role="gridcell"][data-logical-index="${tgt.logicalIdx}"]`);
      if (!btn) {
        results.push({ ...tgt, missing: true, coreContrast: 0 });
        continue;
      }
      const rect = btn.getBoundingClientRect();
      const cx = (rect.left + rect.width * 0.5) * dpr;
      const cy = (rect.top + rect.height * 0.5) * dpr;
      const rw = rect.width * dpr;
      const rh = rect.height * dpr;
      const base = Math.min(rw, rh);
      const rad = (tgt.effDeg * Math.PI) / 180;
      const cs = Math.cos(rad);
      const sn = Math.sin(rad);

      const sampleLocalLum = (u, v) => {
        const dx = (u * cs - v * sn) * base;
        const dy = (u * sn + v * cs) * base;
        const px = Math.max(0, Math.min(cv.width - 1, Math.round(cx + dx)));
        const py = Math.max(0, Math.min(cv.height - 1, Math.round(cy + dy)));
        const p = ctx.getImageData(px, py, 1, 1).data;
        return relLum(p[0], p[1], p[2]);
      };

      // Isolate orientation bar band (strictly below glyph body) and adjacent crown backing to its left/right
      // 3D crown spans ~0.78 of projected cell footprint; 2.5D spans full cell face.
      const vMin = tgt.engine === '3d' ? 0.14 : 0.16;
      const vMax = tgt.engine === '3d' ? 0.24 : 0.30;
      const markLums = [];
      for (let vi = 0; vi <= 10; vi++) {
        const v = vMin + (vMax - vMin) * (vi / 10);
        for (let ui = -4; ui <= 4; ui++) {
          const u = (ui / 4) * 0.085;
          markLums.push(sampleLocalLum(u, v));
        }
      }
      markLums.sort((a, b) => a - b);
      // Dark core = 10th percentile darkest pixels inside isolated mark window (at least several solid core pixels)
      const coreLum = markLums[Math.min(markLums.length - 1, 3)];

      const bgLums = [];
      for (const v of [vMin, (vMin + vMax) * 0.5, vMax]) {
        for (const u of [-0.20, -0.18, 0.18, 0.20]) {
          bgLums.push(sampleLocalLum(u, v));
        }
      }
      bgLums.sort((a, b) => a - b);
      const bgLum = bgLums[Math.floor(bgLums.length * 0.65)];
      results.push({
        logicalIdx: tgt.logicalIdx,
        face: tgt.face,
        effDeg: tgt.effDeg,
        role: tgt.role,
        coreLum: +coreLum.toFixed(4),
        bgLum: +bgLum.toFixed(4),
        coreContrast: +contrast(bgLum, coreLum).toFixed(2),
      });
    }
    return results;
  }, { b64Data: b64, sampleTargets: targets });
}

export const tests = [
  {
    name: 'direction-mark-core: W3-S2-06 3D WebGL 320x568 5x5 orientation mark >=7:1 core across 4 rotations, ordinary/vein/bridge/Assay, contrast & Aligned zero-mark',
    url: 'index.html?quality=high&art=0',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.waitFrames(2);

      // Random mode 5x5 on 320x568 with veins on 5 (N @ 0 deg) and 12 (N @ 180 deg)
      await t.game('act', 'setCubeOrientation', 'random');
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 5,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 91,
        faces: FACES_5X5_AMB,
        cubeOrientations: ORIENTS_5X5_AMB,
        veinIndices: [5, 12],
      });
      await t.waitFrames(2);

      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', '[3D 320] WebGL active');
      t.expect(rs.dpr <= 2, `[3D 320] DPR capped <= 2 (${rs.dpr})`);

      // Active idle: check ordinary + vein across all 4 rotations (0, 90, 180, 270)
      const activeTargets = [
        { logicalIdx: 5, face: 'N', effDeg: 0, role: 'vein_0', engine: '3d' },
        { logicalIdx: 6, face: 'S', effDeg: 90, role: 'ordinary_90', engine: '3d' },
        { logicalIdx: 12, face: 'N', effDeg: 180, role: 'vein_180', engine: '3d' },
        { logicalIdx: 8, face: 'W', effDeg: 270, role: 'ordinary_270', engine: '3d' },
      ];
      const activeSamples = await measureUnderlineCores(t, activeTargets);
      for (const s of activeSamples) {
        t.expect(s.coreContrast >= 7.0, `[3D 320 active ${s.role} ${s.face}@${s.effDeg}] core contrast ${s.coreContrast}:1 >= 7.0:1 (core=${s.coreLum}, bg=${s.bgLum})`);
      }

      // Hold a bridge chain through vein 5 (N) -> 6 (S) -> 12 (N) and verify active bridge face mark contrast
      await t.game('act', 'tracePath', { path: [5, 6, 12] });
      await t.waitFrames(2);
      await t.shot('w3-s2-06-320-5x5-random-3d', { wait: false });
      const bridgeSamples = await measureUnderlineCores(t, [
        { logicalIdx: 5, face: 'N', effDeg: 0, role: 'bridge_0', engine: '3d' },
        { logicalIdx: 12, face: 'N', effDeg: 180, role: 'bridge_180', engine: '3d' },
      ]);
      for (const s of bridgeSamples) {
        t.expect(s.coreContrast >= 7.0, `[3D 320 bridge ${s.role}] core contrast ${s.coreContrast}:1 >= 7.0:1`);
      }

      // Rotate 90 deg CW + settle and verify rotated marks (effDeg + 90) & High Contrast
      await t.game('act', 'setContrast', 'high');
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'rotate', 1);
      await t.waitFrames(2);
      const rotSamples = await measureUnderlineCores(t, [
        { logicalIdx: 5, face: 'N', effDeg: 90, role: 'hc_rot90', engine: '3d' },
        { logicalIdx: 6, face: 'S', effDeg: 180, role: 'hc_rot180', engine: '3d' },
        { logicalIdx: 12, face: 'N', effDeg: 270, role: 'hc_rot270', engine: '3d' },
        { logicalIdx: 8, face: 'W', effDeg: 0, role: 'hc_rot0', engine: '3d' },
      ]);
      for (const s of rotSamples) {
        t.expect(s.coreContrast >= 7.0, `[3D 320 rotated HC ${s.role}] core contrast ${s.coreContrast}:1 >= 7.0:1`);
      }
      await t.game('act', 'setContrast', 'standard');
      await t.game('act', 'setMotion', 'full');

      // Aligned mode: verify ZERO orientation marks on N/S/W!
      await t.game('act', 'setCubeOrientation', 'aligned');
      await t.waitFrames(2);
      const alignedSamples = await measureUnderlineCores(t, [
        { logicalIdx: 6, face: 'S', effDeg: 0, role: 'aligned_no_mark', engine: '3d' },
        { logicalIdx: 8, face: 'W', effDeg: 0, role: 'aligned_no_mark', engine: '3d' },
      ]);
      for (const s of alignedSamples) {
        t.expect(s.coreContrast < 2.2, `[3D 320 Aligned ${s.face}] no extra orientation mark (contrast=${s.coreContrast}:1 < 2.2:1)`);
      }
    },
  },
  {
    name: 'direction-mark-core: W3-S2-06 2.5D Canvas 320x568 & 360x560 5x5 orientation mark >=7:1 core across active/bridge/Assay/contrast/Aligned',
    url: 'index.html?gl=0&art=0',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.waitFrames(2);

      await t.game('act', 'setCubeOrientation', 'random');
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 5,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 91,
        faces: FACES_5X5_AMB,
        cubeOrientations: ORIENTS_5X5_AMB,
        veinIndices: [5, 12],
      });
      await t.waitFrames(2);

      await t.game('act', 'tracePath', { path: [5, 6, 12] });
      await t.waitFrames(1);
      await t.shot('w3-s2-06-320-5x5-random-25d', { wait: false });
      const active25d = await measureUnderlineCores(t, [
        { logicalIdx: 5, face: 'N', effDeg: 0, role: '25d_bridge_0', engine: '25d' },
        { logicalIdx: 6, face: 'S', effDeg: 90, role: '25d_ord_90', engine: '25d' },
        { logicalIdx: 12, face: 'N', effDeg: 180, role: '25d_bridge_180', engine: '25d' },
        { logicalIdx: 8, face: 'W', effDeg: 270, role: '25d_ord_270', engine: '25d' },
      ]);
      for (const s of active25d) {
        t.expect(s.coreContrast >= 7.0, `[2.5D 320 ${s.role}] core contrast ${s.coreContrast}:1 >= 7.0:1`);
      }

      // Claim NEAR [0,1,2,3], finish round, inspect in Assay at 360x560 (44.8px Assay face)
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3], claim: true });
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.waitFrames(2);
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('step', 400);
      await t.waitFrames(2);
      await t.game('act', 'selectAssayWord', 'NEAR');
      await t.game('step', 300);
      await t.waitFrames(2);

      const assay25d = await measureUnderlineCores(t, [
        { logicalIdx: 0, face: 'N', effDeg: 0, role: '25d_assay_hit_0', engine: '25d' },
        { logicalIdx: 6, face: 'S', effDeg: 90, role: '25d_assay_dim_90', engine: '25d' },
        { logicalIdx: 12, face: 'N', effDeg: 180, role: '25d_assay_vein_180', engine: '25d' },
      ]);
      for (const s of assay25d) {
        t.expect(s.coreContrast >= 7.0, `[2.5D 360 Assay ${s.role}] core contrast ${s.coreContrast}:1 >= 7.0:1`);
      }

      // Aligned check on 2.5D
      await t.game('act', 'setCubeOrientation', 'aligned');
      await t.waitFrames(1);
      const aligned25d = await measureUnderlineCores(t, [
        { logicalIdx: 0, face: 'N', effDeg: 0, role: '25d_aligned_no_mark', engine: '25d' },
      ]);
      t.expect(aligned25d[0].coreContrast < 2.2, `[2.5D Aligned N] no extra orientation mark (${aligned25d[0].coreContrast}:1)`);
    },
  },
];

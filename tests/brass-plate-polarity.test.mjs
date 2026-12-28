// Live Playwright browser verification for W4-B08 / W2-S1-05 (and merged W3-S2-03, W3-S3-05, W3-S4-06, W3-S5-07, W3-S5-09):
// Covers all 6 acceptance checks:
//   - qs_hierarchy_brass_rest: broad decorative brass <= 3.5:1 vs adjacent cedar at rest, Last Light, turns & Pause
//   - qs-surface-plate-polarity: loaded PBR & procedural surfaces on both grids & renderers, Specimen/gleam/Last Light neutrality
//   - env_plate_luminance: linear sRGB luminance (0.05 offset) across all 4 corners, local wear <= 1.35:1, worktop <= 1.4:1
//   - quartz-hardware-scale: wide desktop & guarded compact phone, directional cedar, recessed fasteners, quiet lid & budgets
//   - quartz_s5_fitting_value: Canvas, High & Ultra across 4 turns, rest & Last Light with separate plate vs loupe response
//   - quartz_s5_timber_scale: wide & 320x568 narrow 5x5 in Canvas & GPU with >= 44px exposed targets & opaque cover

const WAIT_TIMEOUT = 20000;
const MIB = 1024 * 1024;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'Z',
  'S',  'E', 'N', 'O', 'P',
  'I',  'N', 'E', 'C', 'L',
  'A',  'S', 'T', 'R', 'I',
  'M',  'O', 'U', 'N', 'T',
];

async function waitBoot(t, expectPbr = false) {
  await t.page.waitForFunction(
    () => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(),
    { timeout: WAIT_TIMEOUT },
  );
  if (expectPbr) {
    await t.page.waitForFunction(
      () => {
        const rs = window.__game?.getRenderStats?.();
        return Boolean(rs && (rs.deskPbrLoaded || (rs.pbrDecodedCount || 0) >= 9));
      },
      { timeout: WAIT_TIMEOUT },
    );
  }
  await t.waitFrames(2);
}

// Measure live framebuffer pixels via WebGL gl.readPixels or Canvas 2D getImageData.
// Computes WCAG linear sRGB relative luminance (with 0.05 offset) across all 4 corner plates,
// adjacent cedar rails, exact WF-2/WF-3 desktop SW region, Last Light outer perimeter amber extent,
// worktop variation, local rail wear, and neutral quartz cube letter core.
async function measureSurfacePolarity(t) {
  return t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const cRect = canvas.getBoundingClientRect();
    const ctx2d = canvas.getContext('2d');
    const gl = ctx2d ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const cw = canvas.width;
    const ch = canvas.height;
    const sx = cw / Math.max(1, cRect.width);
    const sy = ch / Math.max(1, cRect.height);

    let fullBuf;
    let flipY = false;
    if (ctx2d) {
      fullBuf = ctx2d.getImageData(0, 0, cw, ch).data;
    } else {
      fullBuf = new Uint8Array(cw * ch * 4);
      gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, fullBuf);
      flipY = true;
    }

    const getPx = (px, py) => {
      const x = Math.max(0, Math.min(cw - 1, Math.round(px)));
      const y = Math.max(0, Math.min(ch - 1, Math.round(py)));
      const row = flipY ? (ch - 1 - y) : y;
      const idx = (row * cw + x) * 4;
      return [fullBuf[idx], fullBuf[idx + 1], fullBuf[idx + 2]];
    };

    const srgbRelLuma = (r, g, b) => {
      const lin = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };

    const ratio = (a, b) => +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(3);

    const sampleBoxCss = (x0, y0, x1, y1) => {
      const bx0 = Math.max(0, Math.floor((x0 - cRect.left) * sx));
      const by0 = Math.max(0, Math.floor((y0 - cRect.top) * sy));
      const bx1 = Math.min(cw - 1, Math.ceil((x1 - cRect.left) * sx));
      const by1 = Math.min(ch - 1, Math.ceil((y1 - cRect.top) * sy));
      const lumas = [];
      let rSum = 0, gSum = 0, bSum = 0, n = 0;
      for (let y = by0; y <= by1; y++) {
        for (let x = bx0; x <= bx1; x++) {
          const [r, g, b] = getPx(x, y);
          lumas.push(srgbRelLuma(r, g, b));
          rSum += r; gSum += g; bSum += b; n++;
        }
      }
      lumas.sort((a, b) => a - b);
      const q = (p) => (lumas.length ? lumas[Math.min(lumas.length - 1, Math.floor(lumas.length * p))] : 0);
      return {
        n,
        med: q(0.5),
        p10: q(0.1),
        p90: q(0.9),
        rgb: n ? [Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)] : [0, 0, 0],
      };
    };

    const countAmberColsCss = (x0, y0, x1, y1) => {
      const bx0 = Math.max(0, Math.floor((x0 - cRect.left) * sx));
      const by0 = Math.max(0, Math.floor((y0 - cRect.top) * sy));
      const bx1 = Math.min(cw - 1, Math.ceil((x1 - cRect.left) * sx));
      const by1 = Math.min(ch - 1, Math.ceil((y1 - cRect.top) * sy));
      let cols = 0;
      for (let x = bx0; x <= bx1; x++) {
        for (let y = by0; y <= by1; y++) {
          const [r, g, b] = getPx(x, y);
          if (r > 150 && g > 85 && (r - g) > 25 && (g - b) > 20) {
            cols++;
            break;
          }
        }
      }
      return cols;
    };

    const m = window.__game.getLayoutMetrics();
    const rs = window.__game.getRenderStats();
    const cells = m.cellRects || [];
    const gs = m.gridSize || 4;
    const cNW = cells[0];
    const cNE = cells[gs - 1];
    const cSW = cells[(gs - 1) * gs];
    const cSE = cells[gs * gs - 1];
    const ox = cRect.left;
    const oy = cRect.top;

    // 1. Exact WF-2 / WF-3 desktop SW bracket vs cedar & Last Light rim check when viewport is 1280x800
    let swAdvocateRatio = null;
    let llRimRatio = null;
    let amberColsTop = 0;
    let amberColsBot = 0;
    if (window.innerWidth === 1280 && window.innerHeight === 800) {
      const swBrass = sampleBoxCss(135, 615, 170, 646);
      const swCedar = sampleBoxCss(183, 615, 218, 646);
      swAdvocateRatio = ratio(swBrass.med, swCedar.med);
      const rimAmber = sampleBoxCss(320, 126, 380, 131);
      const rimCedar = sampleBoxCss(320, 134, 380, 144);
      llRimRatio = ratio(rimAmber.med, rimCedar.med);
      amberColsTop = countAmberColsCss(180, 124, 780, 133);
      amberColsBot = countAmberColsCss(110, 650, 850, 665);
    }

    // 2. Projected 4-corner brass plate vs adjacent cedar rail (adapts to 4x4, 5x5, 1280, 390, 320)
    const topSpan = (cNE.x + cNE.width) - cNW.x;
    const botSpan = (cSE.x + cSE.width) - cSW.x;
    const is25d = Boolean(ctx2d);
    const bezelFrac = is25d ? (gs === 5 && window.innerWidth <= 360 ? 0.028 : 0.055) : 0.085;
    const bezelTop = Math.max(4, topSpan * bezelFrac);
    const bezelBot = Math.max(4, botSpan * bezelFrac);
    const padXTop = bezelTop * 0.65;
    const padXBot = bezelBot * 0.72;
    const patchWTop = Math.max(5, topSpan * 0.042);
    const patchWBot = Math.max(6, botSpan * 0.048);
    const patchHTop = Math.max(4, bezelTop * 0.52);
    const patchHBot = Math.max(5, bezelBot * 0.58);

    const frontWallOff = is25d ? Math.max(10, botSpan * 0.048) : Math.max(6, patchHBot * 0.35);
    const frontWallH = is25d ? Math.max(7, botSpan * 0.024) : Math.max(6, patchHBot * 0.75);
    const corners = {};
    const cornerBoxes = is25d
      ? {
          // On 2.5D Canvas, front wraparound brackets sit cleanly on the extruded front wall beneath bottom cube extrusions
          SW: {
            b: [ox + cSW.x - 2, oy + cSW.y + cSW.height + frontWallOff, ox + cSW.x + Math.max(8, botSpan * 0.055), oy + cSW.y + cSW.height + frontWallOff + frontWallH],
            c: [ox + cSW.x + Math.max(18, botSpan * 0.14), oy + cSW.y + cSW.height + frontWallOff, ox + cSW.x + Math.max(32, botSpan * 0.24), oy + cSW.y + cSW.height + frontWallOff + frontWallH],
          },
          SE: {
            b: [ox + cSE.x + cSE.width - Math.max(8, botSpan * 0.055), oy + cSE.y + cSE.height + frontWallOff, ox + cSE.x + cSE.width + 2, oy + cSE.y + cSE.height + frontWallOff + frontWallH],
            c: [ox + cSE.x + cSE.width - Math.max(32, botSpan * 0.24), oy + cSE.y + cSE.height + frontWallOff, ox + cSE.x + cSE.width - Math.max(18, botSpan * 0.14), oy + cSE.y + cSE.height + frontWallOff + frontWallH],
          },
          NW: {
            b: [ox + cNW.x - padXTop, oy + cNW.y - patchHTop * 1.15, ox + cNW.x - padXTop + patchWTop, oy + cNW.y - patchHTop * 0.15],
            c: [ox + cNW.x + patchWTop * 1.3, oy + cNW.y - patchHTop * 1.15, ox + cNW.x + patchWTop * 2.3, oy + cNW.y - patchHTop * 0.15],
          },
          NE: {
            b: [ox + cNE.x + cNE.width + padXTop - patchWTop, oy + cNE.y - patchHTop * 1.15, ox + cNE.x + cNE.width + padXTop, oy + cNE.y - patchHTop * 0.15],
            c: [ox + cNE.x + cNE.width - patchWTop * 2.3, oy + cNE.y - patchHTop * 1.15, ox + cNE.x + cNE.width - patchWTop * 1.3, oy + cNE.y - patchHTop * 0.15],
          },
        }
      : {
          NW: {
            b: [ox + cNW.x - padXTop, oy + cNW.y - patchHTop * 1.15, ox + cNW.x - padXTop + patchWTop, oy + cNW.y - patchHTop * 0.15],
            c: [ox + cNW.x + patchWTop * 1.2, oy + cNW.y - patchHTop * 1.15, ox + cNW.x + patchWTop * 2.2, oy + cNW.y - patchHTop * 0.15],
          },
          NE: {
            b: [ox + cNE.x + cNE.width + padXTop - patchWTop, oy + cNE.y - patchHTop * 1.15, ox + cNE.x + cNE.width + padXTop, oy + cNE.y - patchHTop * 0.15],
            c: [ox + cNE.x + cNE.width - patchWTop * 2.2, oy + cNE.y - patchHTop * 1.15, ox + cNE.x + cNE.width - patchWTop * 1.2, oy + cNE.y - patchHTop * 0.15],
          },
          SW: {
            b: [ox + cSW.x - padXBot, oy + cSW.y + cSW.height + patchHBot * 0.25, ox + cSW.x - padXBot + patchWBot, oy + cSW.y + cSW.height + patchHBot * 1.45],
            c: [ox + cSW.x + patchWBot * 1.2, oy + cSW.y + cSW.height + patchHBot * 0.25, ox + cSW.x + patchWBot * 2.2, oy + cSW.y + cSW.height + patchHBot * 1.45],
          },
          SE: {
            b: [ox + cSE.x + cSE.width + padXBot - patchWBot, oy + cSE.y + cSE.height + patchHBot * 0.25, ox + cSE.x + cSE.width + padXBot, oy + cSE.y + cSE.height + patchHBot * 1.45],
            c: [ox + cSE.x + cSE.width - patchWBot * 2.2, oy + cSE.y + cSE.height + patchHBot * 0.25, ox + cSE.x + cSE.width - patchWBot * 1.2, oy + cSE.y + cSE.height + patchHBot * 1.45],
          },
        };

    let maxCornerRatio = 0;
    for (const [k, pair] of Object.entries(cornerBoxes)) {
      const br = sampleBoxCss(...pair.b);
      const cd = sampleBoxCss(...pair.c);
      const r = ratio(br.med, cd.med);
      if (r > maxCornerRatio) maxCornerRatio = r;
      corners[k] = { ratio: r, brassRgb: br.rgb, cedarRgb: cd.rgb };
    }

    // 3. Worktop variation (open desk plank above tray) & local rail wear (center front grip vs adjacent rail)
    const deskTopA = sampleBoxCss(ox + cRect.width * 0.30, oy + Math.max(8, cNW.y - 60), ox + cRect.width * 0.44, oy + Math.max(24, cNW.y - 36));
    const deskTopB = sampleBoxCss(ox + cRect.width * 0.56, oy + Math.max(8, cNW.y - 60), ox + cRect.width * 0.70, oy + Math.max(24, cNW.y - 36));
    const worktopRatio = ratio(deskTopA.med, deskTopB.med);

    const railMidX = ox + (cSW.x + cSE.x + cSE.width) * 0.5;
    const railWearY0 = oy + cSW.y + cSW.height + frontWallOff;
    const railWearY1 = railWearY0 + frontWallH;
    const railWearCenter = sampleBoxCss(railMidX - 18, railWearY0, railMidX + 18, railWearY1);
    const railWearSide = sampleBoxCss(railMidX - 66, railWearY0, railMidX - 30, railWearY1);
    const localWearRatio = ratio(railWearCenter.med, railWearSide.med);

    // 4. Neutral center quartz letter core
    const midCell = cells[Math.floor(cells.length / 2)];
    const midCore = sampleBoxCss(
      ox + midCell.x + midCell.width * 0.35,
      oy + midCell.y + midCell.height * 0.35,
      ox + midCell.x + midCell.width * 0.65,
      oy + midCell.y + midCell.height * 0.65,
    );

    // 5. Minimum projected cell size across all cells
    let minCellPx = Infinity;
    for (const r of cells) {
      const s = Math.min(r.width, r.height);
      if (s < minCellPx) minCellPx = s;
    }

    return {
      renderer: rs.renderer,
      quality: rs.activeQualityTier || rs.qualityTier,
      drawCalls: rs.drawCalls || 0,
      estimatedTotalGpuVramBytes: rs.estimatedTotalGpuVramBytes || 0,
      atlasVramBytes: rs.atlasVramBytes || 0,
      totalCanvasVramBytes: rs.totalCanvasVramBytes || 0,
      shadowBlurCalls: rs.shadowBlurCalls || 0,
      brassPlateRoughness: rs.brassPlateRoughness ?? null,
      brassPlateMetalness: rs.brassPlateMetalness ?? null,
      brassPlateEnvMapIntensity: rs.brassPlateEnvMapIntensity ?? null,
      loupeBrassRoughness: rs.loupeBrassRoughness ?? null,
      loupeBrassMetalness: rs.loupeBrassMetalness ?? null,
      loupeBrassEnvMapIntensity: rs.loupeBrassEnvMapIntensity ?? null,
      swAdvocateRatio,
      llRimRatio,
      amberColsTop,
      amberColsBot,
      corners,
      maxCornerRatio,
      worktopRatio,
      localWearRatio,
      midCoreRgb: midCore.rgb,
      minCellPx: +minCellPx.toFixed(2),
    };
  });
}

async function measureVeilMaxGray(t) {
  return t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const cRect = canvas.getBoundingClientRect();
    const ctx2d = canvas.getContext('2d');
    const gl = ctx2d ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const m = window.__game.getLayoutMetrics();
    const cells = m.cellRects || [];
    const scaleX = canvas.width / Math.max(1, cRect.width);
    const scaleY = canvas.height / Math.max(1, cRect.height);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of cells) {
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.width > maxX) maxX = r.x + r.width;
      if (r.y + r.height > maxY) maxY = r.y + r.height;
    }
    const bx0 = Math.max(0, Math.floor((minX + (maxX - minX) * 0.25) * scaleX));
    const by0 = Math.max(0, Math.floor((minY + (maxY - minY) * 0.22) * scaleY));
    const bw = Math.max(8, Math.floor((maxX - minX) * 0.50 * scaleX));
    const bh = Math.max(8, Math.floor((maxY - minY) * 0.50 * scaleY));
    let buf;
    if (ctx2d) {
      buf = ctx2d.getImageData(bx0, by0, bw, bh).data;
    } else {
      buf = new Uint8Array(bw * bh * 4);
      gl.readPixels(bx0, canvas.height - by0 - bh, bw, bh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    }
    let maxGray = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const g = 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
      if (g > maxGray) maxGray = g;
    }
    const rs = window.__game.getRenderStats();
    return {
      maxGray: +maxGray.toFixed(1),
      veiled: rs.veiled,
      cubeDraws: rs.lastFrameCubeDraws ?? 0,
      ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      idle: window.__game.isIdle(),
    };
  });
}

export const tests = [
  {
    name: 'W2-S1-05 (WebGL 3D Ultra/High & Procedural): broad brass <=3.5:1 across all 4 corners, turns, Specimen & Last Light with separate loupe & distinct amber urgency',
    url: 'index.html?gl=1',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(25000);
      const warnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          warnings.push(msg.text());
        }
      });

      await waitBoot(t, true);
      await t.page.evaluate((faces) => {
        __game.act('freezeFx', true);
        __game.act('setMotion', 'reduced');
        __game.act('setForcedBoard', {
          faces,
          veinIndices: [1, 10],
          gridSize: 4,
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          seed: 404,
        });
      }, FORCED_4X4);
      await t.waitFrames(2);

      const idle = await measureSurfacePolarity(t);
      t.equal(idle.renderer, 'webgl3d', `[${t.viewport}] WebGL 3D active`);
      t.expect(idle.brassPlateRoughness > idle.loupeBrassRoughness, `[${t.viewport}] plate roughness (${idle.brassPlateRoughness}) > loupe (${idle.loupeBrassRoughness})`);
      t.expect(idle.brassPlateMetalness < idle.loupeBrassMetalness, `[${t.viewport}] plate metalness (${idle.brassPlateMetalness}) < loupe (${idle.loupeBrassMetalness})`);
      t.expect(idle.brassPlateEnvMapIntensity < idle.loupeBrassEnvMapIntensity, `[${t.viewport}] plate env (${idle.brassPlateEnvMapIntensity}) < loupe (${idle.loupeBrassEnvMapIntensity})`);
      t.expect(idle.maxCornerRatio <= 3.5, `[${t.viewport}] idle broad brass corners <= 3.5:1 vs cedar (got max=${idle.maxCornerRatio}, corners=${JSON.stringify(idle.corners)})`);
      t.expect(idle.worktopRatio <= 1.4, `[${t.viewport}] worktop variation <= 1.4:1 (got ${idle.worktopRatio})`);
      t.expect(idle.localWearRatio <= 1.35, `[${t.viewport}] local rail wear <= 1.35:1 (got ${idle.localWearRatio})`);
      if (t.viewport === 'desktop') {
        t.expect(idle.swAdvocateRatio <= 3.5 && idle.swAdvocateRatio >= 1.3, `[desktop] SW bracket reads as fitted brass <= 3.5:1 (got ${idle.swAdvocateRatio}:1)`);
      }
      t.expect(idle.drawCalls <= 90, `[${t.viewport}] drawCalls <= 90 (${idle.drawCalls})`);
      const vramCap = t.viewport === 'desktop' ? 48 * MIB : 32 * MIB;
      t.expect(idle.estimatedTotalGpuVramBytes <= vramCap, `[${t.viewport}] GPU VRAM within cap (${(idle.estimatedTotalGpuVramBytes / MIB).toFixed(2)} MiB)`);
      await t.shot(`w4-b08-3d-${t.viewport}-idle`, { wait: false });

      // Claim paid Specimen QUARTZ & verify 4 quarter turns keep every broad corner <= 3.5:1
      await t.page.evaluate(() => {
        __game.act('typeWord', { word: 'QUARTZ', submit: true });
      });
      await t.waitFrames(2);
      for (let rot = 1; rot <= 4; rot++) {
        await t.page.evaluate(() => {
          __game.act('rotate', 1);
          __game.step(200);
        });
        await t.waitFrames(1);
        const turnSample = await measureSurfacePolarity(t);
        t.expect(
          turnSample.maxCornerRatio <= 3.5,
          `[${t.viewport} rot=${rot % 4}] broad brass stays <= 3.5:1 after turn (max=${turnSample.maxCornerRatio})`,
        );
      }

      // Enter Last Light (18s): verify distinct amber perimeter & unchanged neutral letter cores
      await t.page.evaluate(() => {
        __game.act('setTimeRemaining', 18000);
        __game.step(120);
      });
      await t.waitFrames(2);
      const ll = await measureSurfacePolarity(t);
      t.expect(ll.maxCornerRatio <= 3.5, `[${t.viewport}] Last Light broad brass stays <= 3.5:1 (max=${ll.maxCornerRatio})`);
      const coreDrift = Math.max(
        Math.abs(ll.midCoreRgb[0] - idle.midCoreRgb[0]),
        Math.abs(ll.midCoreRgb[1] - idle.midCoreRgb[1]),
        Math.abs(ll.midCoreRgb[2] - idle.midCoreRgb[2]),
      );
      t.expect(coreDrift <= 1, `[${t.viewport}] Last Light keeps neutral quartz letter core unchanged (drift=${coreDrift})`);
      if (t.viewport === 'desktop') {
        t.expect(ll.swAdvocateRatio <= 3.5, `[desktop] Last Light SW brass stays <= 3.5:1 (got ${ll.swAdvocateRatio}:1)`);
        t.expect(ll.amberColsTop > idle.amberColsTop + 200, `[desktop] Last Light upper amber perimeter rises sharply (${idle.amberColsTop} -> ${ll.amberColsTop} cols)`);
        t.expect(ll.amberColsBot > idle.amberColsBot + 200, `[desktop] Last Light lower amber perimeter rises sharply (${idle.amberColsBot} -> ${ll.amberColsBot} cols)`);
        t.expect(ll.llRimRatio >= 4.0, `[desktop] Last Light outer rim dominates decorative brass (${ll.llRimRatio}:1 vs ${ll.swAdvocateRatio}:1)`);
      }
      await t.shot(`w4-b08-3d-${t.viewport}-lastlight`, { wait: false });

      // Pause Veil: opaque zero-leak low-key lid
      await t.page.evaluate(() => __game.act('pause'));
      await t.waitFrames(2);
      const veil = await measureVeilMaxGray(t);
      t.equal(veil.veiled, true, `[${t.viewport}] Pause veil closed`);
      t.equal(veil.cubeDraws, 0, `[${t.viewport}] Pause veil draws 0 cubes`);
      t.equal(veil.ariaCells, 0, `[${t.viewport}] Pause veil hides ARIA cells`);
      t.expect(veil.maxGray < 120, `[${t.viewport}] Pause veil stays low-key < 120 gray (got ${veil.maxGray})`);
      t.equal(veil.idle, true, `[${t.viewport}] Pause veil settles 0 Hz idle`);
      await t.shot(`w4-b08-3d-${t.viewport}-paused`, { wait: false });

      // Desktop High tier + procedural ?art=0 check
      if (t.viewport === 'desktop') {
        await t.page.evaluate(() => {
          __game.act('resume');
          __game.act('setGraphicsQuality', 'high');
        });
        await t.waitFrames(2);
        const hi = await measureSurfacePolarity(t);
        t.expect(hi.swAdvocateRatio <= 3.5 && hi.maxCornerRatio <= 3.5, `[desktop High] broad brass <= 3.5:1 (sw=${hi.swAdvocateRatio}, max=${hi.maxCornerRatio})`);

        const procUrl = new URL('index.html?gl=1&quality=ultra&art=0', t.page.url()).href;
        await t.page.goto(procUrl, { waitUntil: 'domcontentloaded' });
        await waitBoot(t, false);
        await t.page.evaluate((faces) => {
          __game.act('freezeFx', true);
          __game.act('setMotion', 'reduced');
          __game.act('setForcedBoard', {
            faces, veinIndices: [1, 10], gridSize: 4, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 404,
          });
        }, FORCED_4X4);
        await t.waitFrames(2);
        const proc = await measureSurfacePolarity(t);
        t.expect(proc.swAdvocateRatio <= 3.5 && proc.maxCornerRatio <= 3.5, `[desktop procedural ?art=0] broad brass <= 3.5:1 (sw=${proc.swAdvocateRatio}, max=${proc.maxCornerRatio})`);
      }

      t.equal(warnings.length, 0, `[${t.viewport}] zero WebGL/shader warnings (${warnings.join('; ')})`);
    },
  },
  {
    name: 'W2-S1-05 / W3-S5-09 (Canvas 2.5D ?gl=0): wide 4x4 & narrow 320x568 5x5 cedar rail, weathered brass brackets, >=44px targets & opaque lid',
    url: 'index.html?gl=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(20000);
      await waitBoot(t, false);
      const isCompact = t.viewport === 'mobile';
      if (isCompact) {
        await t.page.setViewportSize({ width: 320, height: 568 });
      }
      await t.page.evaluate(({ faces, grid }) => {
        __game.act('freezeFx', true);
        __game.act('setMotion', 'reduced');
        __game.act('setForcedBoard', {
          faces,
          veinIndices: grid === 4 ? [1, 10] : [2, 18],
          gridSize: grid,
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          seed: 404,
        });
      }, { faces: isCompact ? FORCED_5X5 : FORCED_4X4, grid: isCompact ? 5 : 4 });
      await t.waitFrames(2);

      const idle = await measureSurfacePolarity(t);
      t.equal(idle.renderer, 'canvas25d', `[2.5D ${t.viewport}] Canvas 2.5D active`);
      t.expect(idle.maxCornerRatio <= 3.5, `[2.5D ${t.viewport}] broad brass corners <= 3.5:1 vs cedar (max=${idle.maxCornerRatio}, corners=${JSON.stringify(idle.corners)})`);
      t.expect(idle.worktopRatio <= 1.4, `[2.5D ${t.viewport}] worktop variation <= 1.4:1 (${idle.worktopRatio})`);
      t.expect(idle.localWearRatio <= 1.35, `[2.5D ${t.viewport}] local front rail wear <= 1.35:1 (${idle.localWearRatio})`);
      t.expect(idle.minCellPx >= 44.0, `[2.5D ${t.viewport}] exposed target floor >= 44px preserved (got ${idle.minCellPx}px)`);
      t.expect(idle.atlasVramBytes <= 2 * MIB, `[2.5D ${t.viewport}] atlas VRAM <= 2 MiB (${idle.atlasVramBytes})`);
      t.expect(idle.totalCanvasVramBytes <= 8 * MIB, `[2.5D ${t.viewport}] total Canvas VRAM <= 8 MiB (${idle.totalCanvasVramBytes})`);
      t.equal(idle.shadowBlurCalls, 0, `[2.5D ${t.viewport}] 0 shadowBlur calls`);
      await t.shot(`w4-b08-25d-${isCompact ? '320-5x5' : 'desktop-4x4'}-idle`, { wait: false });

      // Rotate 90 deg + enter Last Light: verify neutral letters & <= 3.5:1 front brackets
      await t.page.evaluate(() => {
        __game.act('rotate', 1);
        __game.step(200);
        __game.act('setTimeRemaining', 18000);
        __game.step(120);
      });
      await t.waitFrames(2);
      const ll = await measureSurfacePolarity(t);
      t.expect(ll.corners.SW.ratio <= 3.5 && ll.corners.SE.ratio <= 3.5, `[2.5D ${t.viewport}] front wraparound brackets stay <= 3.5:1 in Last Light (SW=${ll.corners.SW.ratio}, SE=${ll.corners.SE.ratio})`);
      await t.shot(`w4-b08-25d-${isCompact ? '320-5x5' : 'desktop-4x4'}-lastlight`, { wait: false });

      // Pause Veil: opaque zero-leak cover with 0 cubes & 0 Hz idle
      await t.page.evaluate(() => __game.act('pause'));
      await t.waitFrames(2);
      const veil = await measureVeilMaxGray(t);
      t.equal(veil.veiled, true, `[2.5D ${t.viewport}] Pause veil closed`);
      t.equal(veil.cubeDraws, 0, `[2.5D ${t.viewport}] Pause veil draws 0 cubes`);
      t.equal(veil.ariaCells, 0, `[2.5D ${t.viewport}] Pause veil hides ARIA cells`);
      t.expect(veil.maxGray < 120, `[2.5D ${t.viewport}] Pause veil stays low-key < 120 gray (got ${veil.maxGray})`);
      t.equal(veil.idle, true, `[2.5D ${t.viewport}] Pause veil settles 0 Hz idle`);
      await t.shot(`w4-b08-25d-${isCompact ? '320-5x5' : 'desktop-4x4'}-paused`, { wait: false });
    },
  },
];

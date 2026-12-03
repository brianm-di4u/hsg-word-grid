// Plan-Orthographic 2.5D Cedar Sluice & Procedural Octagonal Clear Quartz Renderer.
// Authoritative spec: WF-2 §1-§4, WF-3 §1-§5, WF-4 §1/§3, WF-6 §3A & ERR-02/ERR-06,
// CD-WF1-11/13, CD-WF2-01..06, CD-WF3-01..04/06/07/10.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import {
  GRID_CONFIGS,
  KINEMATICS,
  MICRO_ANATOMY,
  RENDER_BUDGETS,
  getEffectiveDpr,
} from './config.js';
import {
  BRASS_DECORATIVE,
  CEDAR,
  CUBE_STATES,
  LIGHTING,
  MATERIAL_PARAMS,
  ON_QUARTZ_SIGNALS,
  QUARTZ_STATES,
  SEMANTIC_CHANNELS,
  drawOctagonBevel,
  octagonVertices,
  rotationScale,
} from './materials.js';
import { logicalToVisualCoords, normalizeFace } from './board.js';
import { createRng } from './rng.js';
import { gameClock } from './clock.js';
import { RENDER_MODES } from './rig.js';

export const GLYPH_FACES = Object.freeze([
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'Qu',
]);

export const GLYPH_INDEX = Object.freeze(
  Object.fromEntries(GLYPH_FACES.map((face, idx) => [face, idx])),
);

export const CUBE_STATE_INDEX = Object.freeze(
  Object.fromEntries(CUBE_STATES.map((st, idx) => [st, idx])),
);

const GLYPH_FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function snapPx(v, dpr = 1) {
  const scale = dpr > 0 ? dpr : 1;
  return Math.round(v * scale) / scale;
}

// Plan-Orthographic 2.5D Tray Layout Geometry (0px visual cube inset: Sv = S)
export function computeTrayLayout(opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const outerPx = Math.max(180, Number(opts.outerPx) || 336);
  const dpr = getEffectiveDpr(opts.dpr ?? 1);
  const dividerPx = Number.isFinite(opts.dividerPx)
    ? opts.dividerPx
    : outerPx >= 400
      ? 6
      : 4;
  let bezelPx;
  if (Number.isFinite(opts.bezelPx)) {
    bezelPx = opts.bezelPx;
  } else if (outerPx <= 310) {
    bezelPx = 8; // yields 44.8px on 256px 5x5 Assay and 54.4px on 304px 667x320dvh 5x5
  } else if (outerPx <= 399) {
    bezelPx = gridSize === 5 ? 12 : 20; // yields 58px on 330px 5x5, 60px on 340px 5x5, 71px on 336px 4x4
  } else {
    bezelPx = 18; // yields 88px on 500px 5x5, 111.5px on 500px 4x4
  }

  const innerSize = Math.max(40, outerPx - 2 * bezelPx);
  const cubeSize = (innerSize - (gridSize - 1) * dividerPx) / gridSize;
  const cellStride = cubeSize + dividerPx;
  const pivotX = outerPx * 0.5;
  const pivotY = outerPx * 0.5;

  return Object.freeze({
    gridSize,
    outerPx,
    dpr,
    bezelPx,
    dividerPx,
    innerSize,
    cubeSize, // 0px visual inset: Sv === S (CD-WF3-04)
    cellStride,
    pivotX,
    pivotY,
    microDebossEnabled: cubeSize >= KINEMATICS.microDebossMinCubePx,
    compactAssay: cubeSize < MICRO_ANATOMY.compactAssayMaxCubePx,
  });
}

// 1:1 physical CellSocket rects for ARIA Grid Overlay (ERR-04) & Phase-1 hit testing (T1)
export function getCellRects(layout) {
  const n = layout.gridSize;
  const rects = new Array(n * n);
  for (let vr = 0; vr < n; vr++) {
    for (let vc = 0; vc < n; vc++) {
      const x = layout.bezelPx + vc * layout.cellStride;
      const y = layout.bezelPx + vr * layout.cellStride;
      rects[vr * n + vc] = {
        vr,
        vc,
        vIdx: vr * n + vc,
        x,
        y,
        width: layout.cubeSize,
        height: layout.cubeSize,
        size: layout.cubeSize,
        cx: x + layout.cubeSize * 0.5,
        cy: y + layout.cubeSize * 0.5,
      };
    }
  }
  return rects;
}

// Compute 2-tier DPR<=2 offscreen atlas dimensions strictly enforcing:
//   atlasVramBytes <= 2.0 MiB AND totalCanvasVramBytes <= 8.0 MiB (CD-WF3-10).
export function computeAtlasPlan(layout) {
  const dpr = getEffectiveDpr(layout.dpr);
  const mainPx = Math.max(1, Math.round(layout.outerPx * dpr));
  const mainVramBytes = mainPx * mainPx * 4;

  // 7 cube states in cubeAtlasCanvas (1x7 strip), 27 glyphs in active & assay strips
  const cubeTilePx = Math.max(32, Math.min(Math.ceil(layout.cubeSize * dpr), 156));
  const activeGlyphPx = Math.max(24, Math.min(Math.ceil(layout.cubeSize * 0.72 * dpr), 92));
  const assayGlyphPx = Math.max(20, Math.min(Math.ceil(layout.cubeSize * 0.56 * dpr), 64));

  const cubeAtlasW = cubeTilePx * CUBE_STATES.length;
  const cubeAtlasH = cubeTilePx;
  const cubeAtlasBytes = cubeAtlasW * cubeAtlasH * 4;

  const glyphCols = 9;
  const glyphRows = 3; // 9 * 3 = 27 faces
  const activeGlyphAtlasW = activeGlyphPx * glyphCols;
  const activeGlyphAtlasH = activeGlyphPx * glyphRows;
  const activeGlyphBytes = activeGlyphAtlasW * activeGlyphAtlasH * 4;

  const assayGlyphAtlasW = assayGlyphPx * glyphCols;
  const assayGlyphAtlasH = assayGlyphPx * glyphRows;
  const assayGlyphBytes = assayGlyphAtlasW * assayGlyphAtlasH * 4;

  const atlasVramBytes = cubeAtlasBytes + activeGlyphBytes + assayGlyphBytes;

  // Size trayBaseCanvas to full dpr on mobile/standard, scaling cleanly on large Retina desktop
  // so main + trayBase + atlases stay strictly <= 8.0 MiB (CD-WF3-10).
  const remainingForTray = Math.max(
    64 * 64 * 4,
    RENDER_BUDGETS.maxTotalCanvasVramBytes - mainVramBytes - atlasVramBytes,
  );
  const maxTrayPx = Math.floor(Math.sqrt(remainingForTray / 4));
  const trayBasePx = Math.max(64, Math.min(mainPx, maxTrayPx));
  const trayBaseDpr = trayBasePx / layout.outerPx;
  const trayBaseVramBytes = trayBasePx * trayBasePx * 4;

  const totalCanvasVramBytes = mainVramBytes + trayBaseVramBytes + atlasVramBytes;

  return Object.freeze({
    dpr,
    mainPx,
    trayBasePx,
    trayBaseDpr,
    cubeTilePx,
    cubeAtlasW,
    cubeAtlasH,
    glyphCols,
    glyphRows,
    activeGlyphPx,
    activeGlyphAtlasW,
    activeGlyphAtlasH,
    assayGlyphPx,
    assayGlyphAtlasW,
    assayGlyphAtlasH,
    mainVramBytes,
    trayBaseVramBytes,
    cubeAtlasBytes,
    activeGlyphBytes,
    assayGlyphBytes,
    atlasVramBytes,
    totalCanvasVramBytes,
  });
}

// Deterministic 4-neighbor-unique assignment of 32 outer-rim crystal inclusion variants
// (4 patterns x 4 rotations x 2 flips, strictly outside central 72% glyph safe zone — WF-3 §4A).
export function assignCubeInclusions(gridSize, seed = 1) {
  const n = gridSize === 5 ? 5 : 4;
  const rng = createRng(seed);
  const out = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const used = new Set();
      if (r > 0) used.add(out[(r - 1) * n + c]);
      if (c > 0) used.add(out[r * n + (c - 1)]);
      let v = rng.randInt(32);
      while (used.has(v)) v = (v + 1) & 31;
      out[r * n + c] = v;
    }
  }
  return out;
}

// Pure outer-rim quartz inclusion hairlines rotated WITH cube polygon (0% inside 72% safe zone, CD-WF3-06).
export function drawInclusionOverlay(ctx, cx, cy, size, thetaRad, variantId, isDimmed = false) {
  if (isDimmed || size < 24) return;
  const pattern = variantId & 3;
  const rotQ = (variantId >> 2) & 3;
  const flip = (variantId >> 4) & 1 ? -1 : 1;
  const baseAngle = thetaRad + rotQ * (Math.PI * 0.5);
  const cos = Math.cos(baseAngle);
  const sin = Math.sin(baseAngle);
  const rInner = size * 0.39; // strictly > 0.36 (= 72% safe zone radius)
  const rOuter = size * 0.455;

  const segs =
    pattern === 0
      ? [[-0.42, -0.39, -0.39, -0.44], [0.39, 0.41, 0.44, 0.38]]
      : pattern === 1
        ? [[-0.44, 0.38, -0.39, 0.43], [0.40, -0.43, 0.44, -0.39]]
        : pattern === 2
          ? [[-0.43, -0.38, -0.38, -0.44], [0.38, 0.44, 0.44, 0.39]]
          : [[0.42, -0.38, 0.38, -0.44], [-0.40, 0.43, -0.44, 0.39]];

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = Math.max(0.75, size * 0.012);
  ctx.beginPath();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const x0 = Math.sign(s[0]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[0]) * size)) * flip;
    const y0 = Math.sign(s[1]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[1]) * size));
    const x1 = Math.sign(s[2]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[2]) * size)) * flip;
    const y1 = Math.sign(s[3]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[3]) * size));
    ctx.moveTo(cx + x0 * cos - y0 * sin, cy + x0 * sin + y0 * cos);
    ctx.lineTo(cx + x1 * cos - y1 * sin, cy + x1 * sin + y1 * cos);
  }
  ctx.stroke();
  ctx.restore();
}

// Pure geometric verifier proving 0px outer clip & 0px cube-on-cube overlap at any rotation angle thetaRad.
export function verifyRotationNoOverlap(layout, thetaRad = Math.PI / 4) {
  const n = layout.gridSize;
  const s = rotationScale(thetaRad);
  const cos = Math.cos(thetaRad);
  const sin = Math.sin(thetaRad);
  const scaledS = layout.cubeSize * s;
  const minBound = layout.bezelPx - 1e-4;
  const maxBound = layout.outerPx - layout.bezelPx + 1e-4;

  const centers = new Array(n * n);
  let maxOuterClipPx = 0;

  for (let vr = 0; vr < n; vr++) {
    for (let vc = 0; vc < n; vc++) {
      const bx = layout.bezelPx + vc * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotX;
      const by = layout.bezelPx + vr * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotY;
      const rx = layout.pivotX + s * (bx * cos - by * sin);
      const ry = layout.pivotY + s * (bx * sin + by * cos);
      centers[vr * n + vc] = { x: rx, y: ry };
      const verts = octagonVertices(rx, ry, scaledS, thetaRad, MICRO_ANATOMY.chamferRatio);
      for (let k = 0; k < verts.length; k++) {
        const vx = verts[k].x;
        const vy = verts[k].y;
        if (vx < minBound) maxOuterClipPx = Math.max(maxOuterClipPx, minBound - vx);
        if (vx > maxBound) maxOuterClipPx = Math.max(maxOuterClipPx, vx - maxBound);
        if (vy < minBound) maxOuterClipPx = Math.max(maxOuterClipPx, minBound - vy);
        if (vy > maxBound) maxOuterClipPx = Math.max(maxOuterClipPx, vy - maxBound);
      }
    }
  }

  // Separating axis along rotated grid axes (cos, sin) and (-sin, cos)
  let minAdjacentGapPx = Infinity;
  for (let vr = 0; vr < n; vr++) {
    for (let vc = 0; vc < n; vc++) {
      const a = centers[vr * n + vc];
      if (vc + 1 < n) {
        const b = centers[vr * n + (vc + 1)];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        minAdjacentGapPx = Math.min(minAdjacentGapPx, dist - scaledS);
      }
      if (vr + 1 < n) {
        const b = centers[(vr + 1) * n + vc];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        minAdjacentGapPx = Math.min(minAdjacentGapPx, dist - scaledS);
      }
    }
  }

  return {
    thetaRad,
    scale: s,
    scaledCubeSize: scaledS,
    maxOuterClipPx: +maxOuterClipPx.toFixed(4),
    minAdjacentGapPx: +minAdjacentGapPx.toFixed(4),
    overlapPx: minAdjacentGapPx < 0 ? +(-minAdjacentGapPx).toFixed(4) : 0,
    ok: maxOuterClipPx <= 0.01 && minAdjacentGapPx > 0,
  };
}

// ── Tier-1 Offscreen Cedar Sluice Tray Baker (KIT-02, CD-WF2-02, CD-WF3-07) ──
export function drawCedarTrayBase(ctx, layout, opts = {}) {
  const { outerPx, bezelPx, gridSize, cubeSize, cellStride, dividerPx } = layout;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const rng = createRng(opts.seed ?? `cedar:${gridSize}:${outerPx}`);

  ctx.save();
  // 1. Outer weathered Ouachita cedar frame (#3A2C21)
  ctx.fillStyle = CEDAR.frame;
  ctx.fillRect(0, 0, outerPx, outerPx);

  // Subtle NW bevel lip & SE shadow lip on frame perimeter (<= 1.35:1 patina)
  ctx.fillStyle = CEDAR.bevelLip;
  ctx.fillRect(0, 0, outerPx, 2);
  ctx.fillRect(0, 0, 2, outerPx);
  ctx.fillStyle = CEDAR.well;
  ctx.fillRect(0, outerPx - 2, outerPx, 2);
  ctx.fillRect(outerPx - 2, 0, 2, outerPx);

  // 2. Deterministic low-contrast cedar wood grain (<= 1.35:1 local contrast)
  ctx.strokeStyle = CEDAR.grain;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const grainCount = Math.max(12, Math.floor(outerPx / 18));
  for (let i = 0; i < grainCount; i++) {
    const gy = (i + 0.5) * (outerPx / grainCount) + rng.float(-2, 2);
    ctx.moveTo(2, gy);
    ctx.lineTo(outerPx - 2, gy + rng.float(-1.2, 1.2));
  }
  ctx.stroke();

  // Subtle warm accent fiber & thumb-burnished lower rail touchpoint patina (<= 1.35:1)
  ctx.save();
  ctx.globalAlpha = 0.08; // strictly <= 0.15 CEDAR.grainAccentMaxAlpha
  ctx.fillStyle = CEDAR.grainAccent;
  ctx.fillRect(bezelPx, outerPx - bezelPx + 1, outerPx - 2 * bezelPx, Math.max(2, bezelPx - 3));
  ctx.restore();

  // 3. Recessed circular dark-iron corner pins (<= 4px diameter, <= 1.8:1 vs cedar; never bright square rivets)
  const pinOff = Math.max(3.5, Math.min(6, bezelPx * 0.45));
  const pinR = Math.min(2.0, Math.max(1.2, bezelPx * 0.16));
  const pinCorners = [
    [pinOff, pinOff],
    [outerPx - pinOff, pinOff],
    [pinOff, outerPx - pinOff],
    [outerPx - pinOff, outerPx - pinOff],
  ];
  ctx.fillStyle = '#2A2018';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(pinCorners[i][0], pinCorners[i][1], pinR, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Elongated low-glare matte aged-brass side-rail lid tracks (<= 3.5:1 vs cedar)
  const trackW = Math.max(2, Math.min(3.5, bezelPx * 0.25));
  const trackTop = bezelPx + 4;
  const trackH = outerPx - 2 * (bezelPx + 4);
  const leftTrackX = Math.max(2, bezelPx * 0.35);
  const rightTrackX = outerPx - leftTrackX - trackW;
  for (const tx of [leftTrackX, rightTrackX]) {
    ctx.fillStyle = BRASS_DECORATIVE.crevice;
    ctx.fillRect(tx - 0.5, trackTop, trackW + 1, trackH);
    ctx.fillStyle = BRASS_DECORATIVE.base;
    ctx.fillRect(tx, trackTop + 0.5, trackW, trackH - 1);
    ctx.fillStyle = BRASS_DECORATIVE.highlight;
    ctx.fillRect(tx, trackTop + 0.5, Math.max(0.8, trackW * 0.35), trackH - 1);
  }

  // 5. Strictly METRIC engraved rail scale ticks (10mm minor / 28mm or 24mm cube-center major — CD-WF3-07)
  const physMm = GRID_CONFIGS[gridSize].physicalCubeMm; // 28mm (4x4) or 24mm (5x5)
  const pxPerMm = cubeSize / physMm;
  const minorStepPx = 10 * pxPerMm;
  ctx.strokeStyle = BRASS_DECORATIVE.base;
  ctx.lineWidth = 1;
  ctx.beginPath();
  // Top rail major cube-center ticks
  for (let c = 0; c < gridSize; c++) {
    const cx = bezelPx + c * cellStride + cubeSize * 0.5;
    ctx.moveTo(cx, 2);
    ctx.lineTo(cx, Math.min(bezelPx - 2, 5.5));
  }
  // Top rail 10mm minor ticks
  for (let x = bezelPx; x <= outerPx - bezelPx; x += minorStepPx) {
    ctx.moveTo(x, 2);
    ctx.lineTo(x, Math.min(bezelPx - 3, 4));
  }
  ctx.stroke();

  // 6. NK-06 Pure Classic inlaid nameplate (ERR-02 verified #EDEAE2 on #3A2C21 = 11.18:1 + 1px #8C7652 bevel)
  if (ruleset === 'classic' && bezelPx >= 8) {
    const plateW = Math.min(110, outerPx * 0.38);
    const plateH = Math.max(7, bezelPx - 2);
    const plateX = (outerPx - plateW) * 0.5;
    const plateY = outerPx - plateH - 1;
    ctx.fillStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.bg; // #3A2C21
    ctx.fillRect(plateX, plateY, plateW, plateH);
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.brassBevel; // #8C7652
    ctx.lineWidth = 1;
    ctx.strokeRect(plateX + 0.5, plateY + 0.5, plateW - 1, plateH - 1);
    if (plateH >= 10) {
      ctx.fillStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.ink; // #EDEAE2
      ctx.font = `700 ${Math.min(9, Math.floor(plateH - 2))}px ${GLYPH_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CLEAR QUARTZ', outerPx * 0.5, plateY + plateH * 0.5 + 0.5);
    }
  }

  // 7. Recessed inner cavity & N*N cedar riffle pockets (#231B15)
  ctx.fillStyle = CEDAR.well;
  ctx.fillRect(bezelPx - 1, bezelPx - 1, layout.innerSize + 2, layout.innerSize + 2);

  // Cedar riffle dividers between pockets (±1.5% seeded micro-variation)
  ctx.fillStyle = CEDAR.frame;
  for (let r = 1; r < gridSize; r++) {
    const dy = bezelPx + r * cellStride - dividerPx + rng.float(-0.15, 0.15);
    ctx.fillRect(bezelPx, dy, layout.innerSize, dividerPx);
  }
  for (let c = 1; c < gridSize; c++) {
    const dx = bezelPx + c * cellStride - dividerPx + rng.float(-0.15, 0.15);
    ctx.fillRect(dx, bezelPx, dividerPx, layout.innerSize);
  }

  // Individual pocket NW recessed shadows, SE catch-lights, and 4%-8% outer-corner quartz settling dust
  const dustAlpha = CEDAR.pocketDustMinAlpha + rng.float(0, CEDAR.pocketDustMaxAlpha - CEDAR.pocketDustMinAlpha);
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const px = bezelPx + c * cellStride;
      const py = bezelPx + r * cellStride;

      // 2-3px NW recessed pocket shadow (#140F0B 70% alpha)
      ctx.save();
      ctx.globalAlpha = CEDAR.pocketShadowAlpha;
      ctx.fillStyle = CEDAR.pocketShadow;
      ctx.fillRect(px, py, cubeSize, 2.5);
      ctx.fillRect(px, py, 2.5, cubeSize);
      ctx.restore();

      // 1px SE recessed pocket catch-light (#6B5642 30% alpha)
      ctx.save();
      ctx.globalAlpha = CEDAR.pocketCatchLightAlpha;
      ctx.fillStyle = CEDAR.pocketCatchLight;
      ctx.fillRect(px, py + cubeSize - 1, cubeSize, 1);
      ctx.fillRect(px + cubeSize - 1, py, 1, cubeSize);
      ctx.restore();

      // 4%-8% alpha quartz settling dust tucked strictly in 4 outer corners (0% in central seam channel)
      const dustLeg = cubeSize * 0.12;
      ctx.save();
      ctx.globalAlpha = dustAlpha;
      ctx.fillStyle = CEDAR.pocketDustColor;
      ctx.beginPath();
      // NW corner triangle
      ctx.moveTo(px, py);
      ctx.lineTo(px + dustLeg, py);
      ctx.lineTo(px, py + dustLeg);
      ctx.closePath();
      // NE corner triangle
      ctx.moveTo(px + cubeSize, py);
      ctx.lineTo(px + cubeSize - dustLeg, py);
      ctx.lineTo(px + cubeSize, py + dustLeg);
      ctx.closePath();
      // SE corner triangle
      ctx.moveTo(px + cubeSize, py + cubeSize);
      ctx.lineTo(px + cubeSize - dustLeg, py + cubeSize);
      ctx.lineTo(px + cubeSize, py + cubeSize - dustLeg);
      ctx.closePath();
      // SW corner triangle
      ctx.moveTo(px, py + cubeSize);
      ctx.lineTo(px + dustLeg, py + cubeSize);
      ctx.lineTo(px, py + cubeSize - dustLeg);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}

// Low-glare matte aged-brass rim compass-pip stepping 90° at t=145ms (CD-WF2-10, WF-4 §1D)
export function drawBrassCompassPip(ctx, layout, compassOrientation = 0) {
  const { outerPx, bezelPx } = layout;
  const orient = ((Math.trunc(compassOrientation) % 4) + 4) % 4;
  const r = Math.max(2.5, Math.min(4.2, bezelPx * 0.32));
  let cx = outerPx * 0.5;
  let cy = bezelPx * 0.5;
  if (orient === 1) {
    cx = outerPx - bezelPx * 0.5;
    cy = outerPx * 0.5;
  } else if (orient === 2) {
    cx = outerPx * 0.5;
    cy = outerPx - bezelPx * 0.5;
  } else if (orient === 3) {
    cx = bezelPx * 0.5;
    cy = outerPx * 0.5;
  }

  ctx.save();
  ctx.fillStyle = BRASS_DECORATIVE.crevice;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r - 0.8);
  ctx.lineTo(cx + r + 0.8, cy);
  ctx.lineTo(cx, cy + r + 0.8);
  ctx.lineTo(cx - r - 0.8, cy);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = BRASS_DECORATIVE.highlight; // #8C7652 (3.09:1 <= 3.5:1)
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// 100%-Opaque Slatted Cedar Sluice Veil (T5 Zero-Leak Gate — CD-WF1-13, NK-02)
export function drawVeilShutter(ctx, layout, opts = {}) {
  const { outerPx, bezelPx } = layout;
  const openProgress = Math.max(0, Math.min(1, Number(opts.openProgress) || 0));
  if (openProgress >= 0.999) return;
  const latchOffsetY = Number(opts.latchOffsetY) || 0;
  const dailyDateStr = opts.dailyDateStr || '';
  const slideY = -openProgress * outerPx;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, outerPx, outerPx);
  ctx.clip();
  ctx.translate(0, slideY);

  // 100%-opaque base backing (0 cube pixels can ever bleed through)
  ctx.globalAlpha = 1.0;
  ctx.fillStyle = CEDAR.frame;
  ctx.fillRect(0, 0, outerPx, outerPx);

  // Horizontal cedar slats with subtle seeded luminance jitter (±2%)
  const slatCount = 7;
  const slatH = outerPx / slatCount;
  const slatColors = ['#3A2C21', '#3E3024', '#37291E', '#3D2E23', '#392B20', '#3F3025', '#382A1F'];
  for (let i = 0; i < slatCount; i++) {
    const sy = i * slatH;
    ctx.fillStyle = slatColors[i % slatColors.length];
    ctx.fillRect(bezelPx * 0.5, sy, outerPx - bezelPx, slatH);
    ctx.fillStyle = CEDAR.well;
    ctx.fillRect(bezelPx * 0.5, sy + slatH - 1.5, outerPx - bezelPx, 1.5);
  }

  // Matte aged-brass side-rail tracks (<= 3.5:1 vs cedar)
  const trackW = Math.max(3, bezelPx * 0.35);
  ctx.fillStyle = BRASS_DECORATIVE.base;
  ctx.fillRect(Math.max(2, bezelPx * 0.25), 4, trackW, outerPx - 8);
  ctx.fillRect(outerPx - Math.max(2, bezelPx * 0.25) - trackW, 4, trackW, outerPx - 8);

  // Engraved matte-brass Ouachita compass rose emblem (NK-02)
  const cx = outerPx * 0.5;
  const cy = outerPx * 0.44;
  const compassR = Math.min(34, outerPx * 0.11);
  ctx.strokeStyle = BRASS_DECORATIVE.highlight;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, compassR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - compassR * 1.15);
  ctx.lineTo(cx, cy + compassR * 1.15);
  ctx.moveTo(cx - compassR * 1.15, cy);
  ctx.lineTo(cx + compassR * 1.15, cy);
  ctx.stroke();

  // Optional Daily Dig YYYY-MM-DD archival stamp (NK-02)
  if (dailyDateStr) {
    ctx.fillStyle = '#EDEAE2';
    ctx.font = `700 ${Math.max(11, Math.round(outerPx * 0.038))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`DAILY · ${dailyDateStr}`, cx, cy + compassR + 18);
  }

  // Centered matte-brass pull latch (38x14mm human-thumb proportion, rides latchOffsetY)
  const latchW = Math.max(44, outerPx * 0.24);
  const latchH = Math.max(14, outerPx * 0.065);
  const latchX = cx - latchW * 0.5;
  const latchY = outerPx - bezelPx - latchH - 12 + latchOffsetY;
  ctx.fillStyle = BRASS_DECORATIVE.crevice;
  ctx.fillRect(latchX - 2, latchY - 2, latchW + 4, latchH + 4);
  ctx.fillStyle = BRASS_DECORATIVE.base;
  ctx.fillRect(latchX, latchY, latchW, latchH);
  ctx.fillStyle = BRASS_DECORATIVE.highlight;
  ctx.fillRect(latchX + 1, latchY + 1, latchW - 2, Math.max(2, latchH * 0.32));

  ctx.restore();
}

// ── Tier-2 Offscreen Atlases (KIT-01: Shared drawOctagonBevel + Dual-Scale Glyphs) ──
export function bakeCubeAtlas(ctx, plan, layout) {
  const tile = plan.cubeTilePx;
  ctx.save();
  ctx.clearRect(0, 0, plan.cubeAtlasW, plan.cubeAtlasH);
  for (let i = 0; i < CUBE_STATES.length; i++) {
    const state = CUBE_STATES[i];
    const cx = i * tile + tile * 0.5;
    const cy = tile * 0.5;
    // CRITICAL (CD-WF3-03): Identical pure drawOctagonBevel() at theta=0 as mid-rotation frames
    drawOctagonBevel(ctx, cx, cy, tile, 0, state, MATERIAL_PARAMS);
  }
  ctx.restore();
  return { statesBaked: CUBE_STATES.length, tilePx: tile, cubeSize: layout.cubeSize };
}

function drawSingleGlyph(ctx, face, cx, cy, boxPx, opts) {
  const isAssay = Boolean(opts.isAssay);
  const isCompactAssay = Boolean(opts.isCompactAssay);
  const microDeboss = Boolean(opts.microDeboss);
  const ink = QUARTZ_STATES.idle.glyphInk; // #2B2A27

  // Convert cube-relative scale ratios to glyph box coordinates (glyph box spans 0.72*S active / 0.56*S assay)
  const cubeSpanRatio = isAssay ? 0.56 : 0.72;
  const equivCubePx = boxPx / cubeSpanRatio;
  const debossShift = opts.cubeSize > 0 ? 0.5 * (equivCubePx / opts.cubeSize) : 0.5;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (face === 'Qu') {
    const qSpec = isAssay ? MICRO_ANATOMY.quAssayCompact : MICRO_ANATOMY.quActive;
    const qPx = equivCubePx * qSpec.qScale;
    const uPx = equivCubePx * qSpec.uScale;
    const ox = equivCubePx * qSpec.offsetX;
    const oy = equivCubePx * qSpec.offsetY;
    const qX = cx + ox - uPx * 0.36;
    const uX = cx + ox + qPx * 0.42;
    const qY = cy + oy;
    const uY = cy + oy + (qPx - uPx) * 0.14;

    if (microDeboss) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.font = `800 ${qPx.toFixed(2)}px ${GLYPH_FONT_STACK}`;
      ctx.fillText('Q', qX + debossShift, qY + debossShift);
      ctx.font = `800 ${uPx.toFixed(2)}px ${GLYPH_FONT_STACK}`;
      ctx.fillText('u', uX + debossShift, uY + debossShift);
    }
    ctx.fillStyle = ink;
    ctx.font = `800 ${qPx.toFixed(2)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('Q', qX, qY);
    ctx.font = `800 ${uPx.toFixed(2)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('u', uX, uY);
  } else {
    const scale = isAssay
      ? (isCompactAssay ? MICRO_ANATOMY.assayCompactSingleGlyphScale : MICRO_ANATOMY.assayLargeSingleGlyphScale)
      : MICRO_ANATOMY.activeSingleGlyphScale;
    const fontPx = equivCubePx * scale;
    ctx.font = `800 ${fontPx.toFixed(2)}px ${GLYPH_FONT_STACK}`;
    if (microDeboss) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillText(face, cx + debossShift, cy + debossShift);
    }
    ctx.fillStyle = ink;
    ctx.fillText(face, cx, cy);
  }
  ctx.restore();
}

export function bakeGlyphAtlases(activeCtx, assayCtx, plan, layout) {
  const microDeboss = layout.microDebossEnabled; // strictly >= 68px (CD-WF3-04)

  activeCtx.save();
  activeCtx.clearRect(0, 0, plan.activeGlyphAtlasW, plan.activeGlyphAtlasH);
  for (let i = 0; i < GLYPH_FACES.length; i++) {
    const col = i % plan.glyphCols;
    const row = Math.floor(i / plan.glyphCols);
    const cx = col * plan.activeGlyphPx + plan.activeGlyphPx * 0.5;
    const cy = row * plan.activeGlyphPx + plan.activeGlyphPx * 0.5;
    drawSingleGlyph(activeCtx, GLYPH_FACES[i], cx, cy, plan.activeGlyphPx, {
      isAssay: false,
      isCompactAssay: false,
      microDeboss,
      cubeSize: layout.cubeSize,
    });
  }
  activeCtx.restore();

  assayCtx.save();
  assayCtx.clearRect(0, 0, plan.assayGlyphAtlasW, plan.assayGlyphAtlasH);
  for (let i = 0; i < GLYPH_FACES.length; i++) {
    const col = i % plan.glyphCols;
    const row = Math.floor(i / plan.glyphCols);
    const cx = col * plan.assayGlyphPx + plan.assayGlyphPx * 0.5;
    const cy = row * plan.assayGlyphPx + plan.assayGlyphPx * 0.5;
    drawSingleGlyph(assayCtx, GLYPH_FACES[i], cx, cy, plan.assayGlyphPx, {
      isAssay: true,
      isCompactAssay: layout.compactAssay,
      microDeboss,
      cubeSize: layout.cubeSize,
    });
  }
  assayCtx.restore();

  return { glyphsBaked: GLYPH_FACES.length, microDeboss };
}

function defaultCreateCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  throw new Error('No canvas factory available; pass createCanvas option in headless environments');
}

function disposeCanvas(c) {
  if (!c) return;
  c.width = 0;
  c.height = 0;
}

// ── Main Plan-Orthographic 2.5D Tray Renderer (Sleeping 0 Hz rAF, Zero shadowBlur) ──
export function createTrayRenderer(options = {}) {
  const clock = options.clock || gameClock;
  const createCanvas = typeof options.createCanvas === 'function' ? options.createCanvas : defaultCreateCanvas;
  const requestRaf =
    typeof options.raf === 'function'
      ? options.raf
      : (cb) => (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame(cb) : 0);
  const cancelRaf =
    typeof options.cancelRaf === 'function'
      ? options.cancelRaf
      : (id) => {
          if (typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(id);
        };

  let rig = options.rig || null;
  let particles = options.particles || null;
  const mainCanvas = options.canvas || createCanvas(1, 1);
  const mainCtx = mainCanvas.getContext('2d');

  let layout = computeTrayLayout({
    outerPx: options.outerPx || 336,
    gridSize: options.gridSize || 4,
    dpr: options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1),
    bezelPx: options.bezelPx,
    dividerPx: options.dividerPx,
  });
  let plan = computeAtlasPlan(layout);
  let bakedPlan = plan;

  let board = {
    faces: Array.isArray(options.faces) ? options.faces.map(normalizeFace) : new Array(layout.gridSize * layout.gridSize).fill('A'),
    veinIndices: Array.isArray(options.veinIndices) ? [...options.veinIndices] : [],
    ruleset: options.ruleset === 'classic' ? 'classic' : 'quartz',
    dailyDateStr: options.dailyDateStr || '',
    seed: options.seed ?? 1,
  };
  let inclusions = assignCubeInclusions(layout.gridSize, board.seed);

  let viewState = {
    tracePath: [],
    assayPath: [],
    assayPathIsSpecimen: false,
    focusedVisualIndex: -1,
    glintCellIndex: -1,
    highContrast: false,
  };

  let trayBaseCanvas = null;
  let cubeAtlasCanvas = null;
  let activeGlyphCanvas = null;
  let assayGlyphCanvas = null;

  let resizeTimerId = null;
  let rafId = null;
  let inFrame = false;
  let needsNextFrame = false;
  let lastRafTs = null;
  let destroyed = false;

  const stats = {
    atlasVramBytes: 0,
    totalCanvasVramBytes: 0,
    mainVramBytes: 0,
    trayBaseVramBytes: 0,
    shadowBlurCalls: 0, // strictly 0 (CD-WF3-02)
    rafTicks: 0, // strictly 0 when idle
    renderFrames: 0,
    atlasRebuilds: 0,
    lastFrameCubeDraws: 0,
    lastFrameGlyphDraws: 0,
    lastFrameVeiled: false,
  };

  function syncMainCanvasSize() {
    mainCanvas.width = plan.mainPx;
    mainCanvas.height = plan.mainPx;
    if (mainCanvas.style) {
      mainCanvas.style.width = `${layout.outerPx}px`;
      mainCanvas.style.height = `${layout.outerPx}px`;
    }
  }

  function rebuildAtlases() {
    if (destroyed) return;
    disposeCanvas(trayBaseCanvas);
    disposeCanvas(cubeAtlasCanvas);
    disposeCanvas(activeGlyphCanvas);
    disposeCanvas(assayGlyphCanvas);

    plan = computeAtlasPlan(layout);
    bakedPlan = plan;
    syncMainCanvasSize();

    trayBaseCanvas = createCanvas(plan.trayBasePx, plan.trayBasePx);
    const tbCtx = trayBaseCanvas.getContext('2d');
    tbCtx.save();
    tbCtx.scale(plan.trayBaseDpr, plan.trayBaseDpr);
    drawCedarTrayBase(tbCtx, layout, { ruleset: board.ruleset, seed: board.seed });
    tbCtx.restore();

    cubeAtlasCanvas = createCanvas(plan.cubeAtlasW, plan.cubeAtlasH);
    bakeCubeAtlas(cubeAtlasCanvas.getContext('2d'), plan, layout);

    activeGlyphCanvas = createCanvas(plan.activeGlyphAtlasW, plan.activeGlyphAtlasH);
    assayGlyphCanvas = createCanvas(plan.assayGlyphAtlasW, plan.assayGlyphAtlasH);
    bakeGlyphAtlases(
      activeGlyphCanvas.getContext('2d'),
      assayGlyphCanvas.getContext('2d'),
      plan,
      layout,
    );

    stats.mainVramBytes = plan.mainVramBytes;
    stats.trayBaseVramBytes = plan.trayBaseVramBytes;
    stats.atlasVramBytes = plan.atlasVramBytes;
    stats.totalCanvasVramBytes = plan.totalCanvasVramBytes;
    stats.atlasRebuilds++;
  }

  function resolveCubeState(logicalIdx, frame, veinSet, traceSet, assaySet) {
    if (frame.renderMode === RENDER_MODES.ASSAY_REVIEW) {
      return assaySet.has(logicalIdx) ? 'assay_path_lit' : 'assay_dim';
    }
    if (traceSet.has(logicalIdx)) {
      if (logicalIdx === frame.headIdx) return 'active_head';
      const veinHitsInChain =
        board.ruleset === 'classic'
          ? 0
          : frame.tracePath.reduce((acc, idx) => acc + (veinSet.has(idx) ? 1 : 0), 0);
      if (veinHitsInChain >= 2) return 'bridge_3x';
      return 'active_body';
    }
    if (board.ruleset !== 'classic' && veinSet.has(logicalIdx)) {
      return 'vein_2x';
    }
    return 'idle';
  }

  function drawCubeAndGlyph(ctx, logicalIdx, cx, cy, scaledS, thetaRad, state, pose, isAssay) {
    const face = normalizeFace(board.faces[logicalIdx] || 'A');
    const glyphIdx = GLYPH_INDEX[face] ?? 0;
    const isDimmed = state === 'assay_dim';
    const cubeDrawX = snapPx(cx + pose.offsetX, layout.dpr);
    const cubeDrawY = snapPx(cy + pose.offsetY - pose.zLift, layout.dpr);

    // Contact shadow for lifted/tumbling cubes (315° NW light -> SE shadow)
    if (pose.zLift > 0.05 || pose.shadowOffsetX > 0.05) {
      const shVerts = octagonVertices(
        cubeDrawX + pose.shadowOffsetX,
        cubeDrawY + pose.shadowOffsetY,
        scaledS,
        thetaRad,
        MICRO_ANATOMY.chamferRatio,
      );
      ctx.save();
      ctx.globalAlpha = 0.32 * pose.shadowAlpha;
      ctx.fillStyle = CEDAR.pocketShadow;
      ctx.beginPath();
      ctx.moveTo(shVerts[0].x, shVerts[0].y);
      for (let k = 1; k < shVerts.length; k++) ctx.lineTo(shVerts[k].x, shVerts[k].y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Dual-Path Cube Body (CD-WF3-03):
    //   theta === 0 & un-compressed -> blit pre-baked cubeAtlas tile
    //   theta !== 0 OR bevel-only compression -> invoke shared pure drawOctagonBevel()
    const isCompressed = Math.abs(pose.bevelScaleX - 1) > 1e-4 || Math.abs(pose.bevelScaleY - 1) > 1e-4;
    if (Math.abs(thetaRad) < 1e-5 && !isCompressed && cubeAtlasCanvas) {
      const stIdx = CUBE_STATE_INDEX[state] ?? 0;
      const sx = stIdx * bakedPlan.cubeTilePx;
      const half = scaledS * 0.5;
      ctx.drawImage(
        cubeAtlasCanvas,
        sx, 0, bakedPlan.cubeTilePx, bakedPlan.cubeTilePx,
        snapPx(cubeDrawX - half, layout.dpr),
        snapPx(cubeDrawY - half, layout.dpr),
        scaledS,
        scaledS,
      );
    } else {
      ctx.save();
      if (isCompressed) {
        ctx.translate(cubeDrawX, cubeDrawY);
        ctx.scale(pose.bevelScaleX, pose.bevelScaleY);
        drawOctagonBevel(ctx, 0, 0, scaledS, thetaRad, state, MATERIAL_PARAMS);
      } else {
        drawOctagonBevel(ctx, cubeDrawX, cubeDrawY, scaledS, thetaRad, state, MATERIAL_PARAMS);
      }
      ctx.restore();
    }

    // Outer-rim crystal inclusion overlay rotated WITH cube polygon (0% in central 72% safe zone)
    drawInclusionOverlay(ctx, cubeDrawX, cubeDrawY, scaledS, thetaRad, inclusions[logicalIdx] || 0, isDimmed);
    stats.lastFrameCubeDraws++;

    // Z-Layer 4: Upright un-distorted GlyphMount (0% squash/skew, uniform s(t) scaling, integer DPR snapped)
    const gCanvas = isAssay ? assayGlyphCanvas : activeGlyphCanvas;
    const gCellPx = isAssay ? bakedPlan.assayGlyphPx : bakedPlan.activeGlyphPx;
    const gSpanRatio = isAssay ? 0.56 : 0.72;
    const gDrawSize = scaledS * gSpanRatio;
    const gHalf = gDrawSize * 0.5;
    const col = glyphIdx % bakedPlan.glyphCols;
    const row = Math.floor(glyphIdx / bakedPlan.glyphCols);

    if (gCanvas) {
      ctx.drawImage(
        gCanvas,
        col * gCellPx,
        row * gCellPx,
        gCellPx,
        gCellPx,
        snapPx(cubeDrawX - gHalf, layout.dpr),
        snapPx(cubeDrawY - gHalf, layout.dpr),
        gDrawSize,
        gDrawSize,
      );
    }
    stats.lastFrameGlyphDraws++;
  }

  function renderFrame() {
    if (destroyed) return;
    const frame = rig
      ? rig.getFrameState()
      : {
          renderMode: board.ruleset === 'classic' ? RENDER_MODES.PURE_CLASSIC : RENDER_MODES.ACTIVE,
          motionProfile: 'full',
          veiled: false,
          veilOpenProgress: 1,
          latchOffsetY: 0,
          rotation: 0,
          compassOrientation: 0,
          thetaRad: 0,
          gridScale: 1,
          cornerRigAlpha: 1,
          lastLightEnabled: false,
          lastLightRimAlpha: 0,
          tracePath: viewState.tracePath,
          headIdx: viewState.tracePath.length ? viewState.tracePath[viewState.tracePath.length - 1] : -1,
          assayCascadePath: viewState.assayPath,
          assayCascadeIsSpecimen: viewState.assayPathIsSpecimen,
        };

    stats.renderFrames++;
    stats.lastFrameCubeDraws = 0;
    stats.lastFrameGlyphDraws = 0;
    stats.lastFrameVeiled = Boolean(frame.veiled);

    const ctx = mainCtx;
    ctx.save();
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    ctx.clearRect(0, 0, layout.outerPx, layout.outerPx);

    // Hard Zero-Leak Veil Render Gate (CD-WF1-13, T5):
    // Skips GridPivot, CubeBody, GlyphMount, CornerRig, and Particles -> 0 cube pixels painted!
    if (frame.veiled) {
      drawVeilShutter(ctx, layout, {
        openProgress: 0,
        latchOffsetY: frame.latchOffsetY,
        dailyDateStr: board.dailyDateStr,
      });
      ctx.restore();
      return;
    }

    // Z-Layer 1: Stationary weathered cedar tray base + compass pip + off-cube Last-Light rim
    if (trayBaseCanvas) {
      ctx.drawImage(trayBaseCanvas, 0, 0, bakedPlan.trayBasePx, bakedPlan.trayBasePx, 0, 0, layout.outerPx, layout.outerPx);
    }
    drawBrassCompassPip(ctx, layout, frame.compassOrientation);

    if (frame.lastLightEnabled && frame.lastLightRimAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = frame.lastLightRimAlpha;
      ctx.strokeStyle = SEMANTIC_CHANNELS.duskOchre.accent; // #F0B24A strictly off cube faces
      ctx.lineWidth = 2.5;
      ctx.strokeRect(1.5, 1.5, layout.outerPx - 3, layout.outerPx - 3);
      if (frame.motionProfile === 'reduced') {
        ctx.lineWidth = 1.5;
        ctx.strokeRect(5.5, 5.5, layout.outerPx - 11, layout.outerPx - 11);
      }
      ctx.restore();
    }

    // Enter GridPivot Transform Space (0px active shake — CD-WF4-03)
    const thetaRad = frame.thetaRad || 0;
    const gridScale = frame.gridScale || 1;
    const cos = Math.cos(thetaRad);
    const sin = Math.sin(thetaRad);
    const n = layout.gridSize;
    const activePath = frame.tracePath && frame.tracePath.length ? frame.tracePath : viewState.tracePath;
    const assayPath = frame.assayCascadePath && frame.assayCascadePath.length ? frame.assayCascadePath : viewState.assayPath;
    const veinSet = new Set(board.ruleset === 'classic' ? [] : board.veinIndices);
    const traceSet = new Set(activePath);
    const assaySet = new Set(assayPath);
    const isAssay = frame.renderMode === RENDER_MODES.ASSAY_REVIEW;

    // Z-Layer 2.5: Pocket-confined burst shards in GridPivot space (0% neighbor-glyph occlusion)
    if (particles && particles.getActiveCount() > 0) {
      ctx.save();
      ctx.translate(layout.pivotX, layout.pivotY);
      if (Math.abs(thetaRad) > 1e-5) {
        ctx.rotate(thetaRad);
        ctx.scale(gridScale, gridScale);
      }
      particles.render(ctx);
      ctx.restore();
    }

    // Z-Layer 3 & 4: Chamfered Octagonal Quartz Cubes + Upright Un-Distorted Glyphs
    const scaledS = layout.cubeSize * gridScale;
    const cellCount = n * n;
    for (let i = 0; i < cellCount; i++) {
      const r = Math.floor(i / n);
      const c = i % n;
      const vis = logicalToVisualCoords(r, c, n, frame.rotation || 0);
      const bx = layout.bezelPx + vis.c * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotX;
      const by = layout.bezelPx + vis.r * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotY;
      const rx = layout.pivotX + gridScale * (bx * cos - by * sin);
      const ry = layout.pivotY + gridScale * (bx * sin + by * cos);
      const pose = rig
        ? rig.getCubePose(i)
        : { offsetX: 0, offsetY: 0, zLift: 0, bevelScaleX: 1, bevelScaleY: 1, shadowOffsetX: 0, shadowOffsetY: 0, shadowAlpha: 1 };
      const st = resolveCubeState(i, frame, veinSet, traceSet, assaySet);
      drawCubeAndGlyph(ctx, i, rx, ry, scaledS, thetaRad, st, pose, isAssay);
    }

    // Sliding Veil overlay during 24..160ms of VEIL_OPEN_AND_TUMBLE
    if (frame.veilOpenProgress < 0.999) {
      drawVeilShutter(ctx, layout, {
        openProgress: frame.veilOpenProgress,
        latchOffsetY: frame.latchOffsetY,
        dailyDateStr: board.dailyDateStr,
      });
    }

    ctx.restore();
  }

  function needsAnimation() {
    if (destroyed) return false;
    if (rig && !rig.isIdle()) return true;
    if (particles && particles.getActiveCount() > 0) return true;
    return false;
  }

  function scheduleRaf() {
    if (destroyed || clock.isDeterministic()) return;
    if (rafId !== null || inFrame) {
      needsNextFrame = true;
      return;
    }
    rafId = requestRaf(onRafFrame);
  }

  // Re-entry-guarded sleeping 0 Hz rAF loop (shared/LESSONS.md:154, CD-WF3-02)
  function onRafFrame(ts) {
    rafId = null;
    if (destroyed) return;
    inFrame = true;
    needsNextFrame = false;
    stats.rafTicks++;

    const rawDt = lastRafTs === null ? 16.67 : ts - lastRafTs;
    lastRafTs = ts;
    const frameDt = clock.clampFrameDt(rawDt);

    if (rig && frameDt > 0) {
      rig.step(frameDt);
    } else if (particles && frameDt > 0) {
      particles.step(frameDt);
    }

    renderFrame();
    inFrame = false;

    if (needsAnimation() || needsNextFrame) {
      needsNextFrame = false;
      rafId = requestRaf(onRafFrame);
    } else {
      lastRafTs = null; // sleep cleanly at 0 Hz!
    }
  }

  function requestRender() {
    if (destroyed) return;
    if (clock.isDeterministic()) {
      renderFrame();
      return;
    }
    if (!needsAnimation()) {
      // Render once synchronously without arming a continuous rAF loop (0 Hz idle)
      renderFrame();
      return;
    }
    scheduleRaf();
  }

  function resize(next = {}) {
    if (destroyed) return layout;
    layout = computeTrayLayout({
      outerPx: next.outerPx ?? layout.outerPx,
      gridSize: next.gridSize ?? layout.gridSize,
      dpr: next.dpr ?? layout.dpr,
      bezelPx: next.bezelPx,
      dividerPx: next.dividerPx,
    });
    if (rig) rig.configure({ gridSize: layout.gridSize, cubeSize: layout.cubeSize });
    plan = computeAtlasPlan(layout);
    syncMainCanvasSize();

    // Immediate redraw preserving veiled=true (0 leaked pixels), debounce atlas rebuild 100ms (WF-6 §3C)
    renderFrame();
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
    }
    resizeTimerId = clock.setTimeout(() => {
      resizeTimerId = null;
      rebuildAtlases();
      renderFrame();
    }, RENDER_BUDGETS.resizeAtlasDebounceMs);

    return layout;
  }

  function setBoard(next = {}) {
    const prevGrid = layout.gridSize;
    const prevRuleset = board.ruleset;
    if (Array.isArray(next.faces)) board.faces = next.faces.map(normalizeFace);
    if (Array.isArray(next.veinIndices)) board.veinIndices = [...next.veinIndices];
    if (next.ruleset === 'classic' || next.ruleset === 'quartz') board.ruleset = next.ruleset;
    if (typeof next.dailyDateStr === 'string') board.dailyDateStr = next.dailyDateStr;
    if (next.seed !== undefined) board.seed = next.seed;
    const nextGrid = next.gridSize === 5 ? 5 : next.gridSize === 4 ? 4 : layout.gridSize;
    inclusions = assignCubeInclusions(nextGrid, board.seed);

    if (nextGrid !== prevGrid || board.ruleset !== prevRuleset) {
      layout = computeTrayLayout({
        outerPx: layout.outerPx,
        gridSize: nextGrid,
        dpr: layout.dpr,
      });
      if (rig) {
        rig.configure({
          gridSize: nextGrid,
          cubeSize: layout.cubeSize,
          ruleset: board.ruleset,
          veinIndices: board.veinIndices,
        });
      }
      rebuildAtlases();
    } else if (rig) {
      rig.configure({ veinIndices: board.veinIndices, ruleset: board.ruleset });
    }
    requestRender();
  }

  function setState(next = {}) {
    if (Array.isArray(next.tracePath)) viewState.tracePath = [...next.tracePath];
    if (Array.isArray(next.assayPath)) viewState.assayPath = [...next.assayPath];
    if (typeof next.assayPathIsSpecimen === 'boolean') viewState.assayPathIsSpecimen = next.assayPathIsSpecimen;
    if (Number.isInteger(next.focusedVisualIndex)) viewState.focusedVisualIndex = next.focusedVisualIndex;
    if (Number.isInteger(next.glintCellIndex)) viewState.glintCellIndex = next.glintCellIndex;
    if (typeof next.highContrast === 'boolean') viewState.highContrast = next.highContrast;
    requestRender();
  }

  function getRenderStats() {
    return {
      dpr: plan.dpr,
      atlasVramBytes: stats.atlasVramBytes,
      totalCanvasVramBytes: stats.totalCanvasVramBytes,
      mainVramBytes: stats.mainVramBytes,
      trayBaseVramBytes: stats.trayBaseVramBytes,
      shadowBlurCalls: stats.shadowBlurCalls,
      activeMotes: particles ? particles.getActiveCount() : 0,
      rafTicks: stats.rafTicks,
      rafArmed: rafId !== null,
      renderFrames: stats.renderFrames,
      atlasRebuilds: stats.atlasRebuilds,
      lastFrameCubeDraws: stats.lastFrameCubeDraws,
      lastFrameGlyphDraws: stats.lastFrameGlyphDraws,
      lastFrameVeiled: stats.lastFrameVeiled,
      microDebossEnabled: layout.microDebossEnabled,
    };
  }

  function destroy() {
    destroyed = true;
    if (rafId !== null) {
      cancelRaf(rafId);
      rafId = null;
    }
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }
    disposeCanvas(trayBaseCanvas);
    disposeCanvas(cubeAtlasCanvas);
    disposeCanvas(activeGlyphCanvas);
    disposeCanvas(assayGlyphCanvas);
    trayBaseCanvas = null;
    cubeAtlasCanvas = null;
    activeGlyphCanvas = null;
    assayGlyphCanvas = null;
  }

  // Initial atlas bake
  rebuildAtlases();

  return {
    renderFrame,
    requestRender,
    resize,
    rebuildAtlases,
    setBoard,
    setState,
    getLayout: () => layout,
    getAtlasPlan: () => plan,
    getCellRects: () => getCellRects(layout),
    getRenderStats,
    destroy,
  };
}

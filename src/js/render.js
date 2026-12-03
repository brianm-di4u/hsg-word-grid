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

// ── ERR-06 Micro-Anatomy & 44.8px Docked 5x5 Assay Geometry (CD-WF6-04) ──────
function boxSignedGap2D(a, b) {
  const dx = Math.max(0, Math.max(a.x - b.right, b.x - a.right));
  const dy = Math.max(0, Math.max(a.y - b.bottom, b.y - a.bottom));
  if (dx === 0 && dy === 0) {
    const penX = Math.min(a.right - b.x, b.right - a.x);
    const penY = Math.min(a.bottom - b.y, b.bottom - a.y);
    return -Math.min(penX, penY);
  }
  return Math.hypot(dx, dy);
}

export function computeCubeMicroAnatomy(cubeSize, opts = {}) {
  const S = Math.max(24, Number(cubeSize) || 58);
  const isAssay = Boolean(opts.isAssay);
  const isQu = Boolean(opts.isQu);
  const hasVein = Boolean(opts.hasVein);
  const isBridge = Boolean(opts.isBridge);
  const stepNum = opts.stepNum != null ? Number(opts.stepNum) : null;
  const dividerPx = Number.isFinite(opts.dividerPx) ? opts.dividerPx : S < 70 ? 4 : 6;
  const compactAssay = isAssay && S < MICRO_ANATOMY.compactAssayMaxCubePx;

  // Glyph visual ink box inside local [0, S] x [0, S]
  let glyphW;
  let glyphH;
  let glyphCx = S * 0.5;
  let glyphCy = S * 0.5;
  if (isQu) {
    const qSpec = isAssay ? MICRO_ANATOMY.quAssayCompact : MICRO_ANATOMY.quActive;
    glyphH = S * qSpec.qScale;
    glyphW = S * (qSpec.qScale * 0.62 + qSpec.uScale * 0.56);
    glyphCx = S * 0.5 + S * qSpec.offsetX;
    glyphCy = S * 0.5 + S * qSpec.offsetY;
  } else {
    const scale = isAssay
      ? (compactAssay ? MICRO_ANATOMY.assayCompactSingleGlyphScale : MICRO_ANATOMY.assayLargeSingleGlyphScale)
      : MICRO_ANATOMY.activeSingleGlyphScale;
    glyphH = S * scale;
    glyphW = S * scale * 0.72;
  }
  const glyphBox = {
    x: glyphCx - glyphW * 0.5,
    y: glyphCy - glyphH * 0.5,
    width: glyphW,
    height: glyphH,
    right: glyphCx + glyphW * 0.5,
    bottom: glyphCy + glyphH * 0.5,
  };

  // Top-Right Vein pill (1px pocket straddle strictly on <56px Assay per ERR-06)
  const pillStraddlePx = compactAssay ? MICRO_ANATOMY.assayCompactPillStraddlePx : 0; // 1px
  let veinPill = null;
  if (hasVein) {
    if (compactAssay) {
      const vp = MICRO_ANATOMY.assayCompactVeinPill;
      const x = S + pillStraddlePx - vp.width; // S - 21
      const y = -pillStraddlePx; // -1
      veinPill = {
        x,
        y,
        width: vp.width,
        height: vp.height,
        right: x + vp.width, // S + 1
        bottom: y + vp.height, // 11
        straddlePx: pillStraddlePx,
        label: SEMANTIC_CHANNELS.thermalTeal.symbol2xCompact, // ◇2
      };
    } else {
      const label = isBridge
        ? SEMANTIC_CHANNELS.thermalTeal.symbol3x
        : S >= MICRO_ANATOMY.veinFullLabelMinCubePx
          ? SEMANTIC_CHANNELS.thermalTeal.symbol2x
          : SEMANTIC_CHANNELS.thermalTeal.symbol2xCompact;
      const w = isBridge
        ? Math.max(46, Math.round(S * 0.54))
        : S >= MICRO_ANATOMY.veinFullLabelMinCubePx
          ? Math.max(32, Math.round(S * 0.36))
          : MICRO_ANATOMY.activeVeinPillMinWidth;
      const h = S >= MICRO_ANATOMY.veinFullLabelMinCubePx ? 15 : MICRO_ANATOMY.activeVeinPillMinHeight;
      veinPill = {
        x: S - w,
        y: 0,
        width: w,
        height: h,
        right: S,
        bottom: h,
        straddlePx: 0,
        label,
      };
    }
  }

  // Bottom-Left Assay Step pill (1px pocket straddle strictly on <56px Assay per ERR-06)
  let stepPill = null;
  if (isAssay && stepNum != null) {
    if (compactAssay) {
      const sp = MICRO_ANATOMY.assayCompactStepPill;
      const x = -pillStraddlePx; // -1
      const y = S + pillStraddlePx - sp.height; // S - 12
      stepPill = {
        x,
        y,
        width: sp.width,
        height: sp.height,
        right: x + sp.width, // 12
        bottom: y + sp.height, // S + 1
        straddlePx: pillStraddlePx,
        label: String(stepNum),
      };
    } else {
      const sp = MICRO_ANATOMY.assayLargeStepPill;
      stepPill = {
        x: 0,
        y: S - sp.height,
        width: sp.width,
        height: sp.height,
        right: sp.width,
        bottom: S,
        straddlePx: 0,
        label: String(stepNum),
      };
    }
  }

  // Diagonal neighbor pill clearance across dividerPx:
  // Neighbor (r+1, c-1) TR pill top-right corner vs current (r, c) BL pill bottom-left corner
  const axisGapPx = dividerPx - 2 * pillStraddlePx; // 4 - 2*1 = +2.0px at 44.8px
  const diagonalNeighborPillGapPx = axisGapPx >= 0 ? +(axisGapPx * Math.SQRT2).toFixed(3) : +axisGapPx.toFixed(3);
  const focusRingGapPx = +(dividerPx - 2 - pillStraddlePx).toFixed(3); // 4 - 2 - 1 = +1.0px

  const glyphVeinClearancePx = veinPill ? +boxSignedGap2D(glyphBox, veinPill).toFixed(3) : null;
  const glyphStepClearancePx = stepPill ? +boxSignedGap2D(glyphBox, stepPill).toFixed(3) : null;
  const glyphOverlap = Boolean(
    (glyphVeinClearancePx !== null && glyphVeinClearancePx < 0) ||
    (glyphStepClearancePx !== null && glyphStepClearancePx < 0),
  );

  return {
    cubeSize: S,
    compactAssay,
    pillStraddlePx,
    glyphBox,
    veinPill,
    stepPill,
    axisNeighborPillGapPx: +axisGapPx.toFixed(3),
    diagonalNeighborPillGapPx,
    focusRingGapPx,
    glyphVeinClearancePx,
    glyphStepClearancePx,
    glyphOverlap,
    cascadeScale: compactAssay ? KINEMATICS.ASSAY_CASCADE_SCALE_COMPACT : KINEMATICS.ASSAY_CASCADE_SCALE_LARGE,
    microDebossEnabled: S >= KINEMATICS.microDebossMinCubePx,
  };
}

// Pure 2D segment intersection for Assay Review halo-gapped X-crossings (WF-2 §1C, WF-4 §1D)
export function segmentsCross(a, b, c, d) {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95) {
    return { x: a.x + t * rX, y: a.y + t * rY, t, u };
  }
  return null;
}

// ── Z-Layer 2: Under-Face Conduits Strictly in Dark #231B15 Pockets (CD-WF2-04) ──
function strokePolyline(ctx, pts, maxDistFrac = 1) {
  if (pts.length < 2) return;
  const totalSegs = pts.length - 1;
  const limit = Math.max(0, Math.min(totalSegs, maxDistFrac * totalSegs));
  const whole = Math.floor(limit);
  const rem = limit - whole;

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i <= whole; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  if (rem > 1e-4 && whole < totalSegs) {
    const p0 = pts[whole];
    const p1 = pts[whole + 1];
    ctx.lineTo(p0.x + (p1.x - p0.x) * rem, p0.y + (p1.y - p0.y) * rem);
  }
  ctx.stroke();
}

function drawTwoPassTealSeam(ctx, pts, opts = {}) {
  if (pts.length < 2) return;
  const scale = opts.gridScale || 1;
  const alpha = opts.alpha != null ? opts.alpha : 1;
  const isBridge = Boolean(opts.isBridge);
  const color = opts.color || SEMANTIC_CHANNELS.thermalTeal.seam; // #4CE3D0 (10.66:1 on #231B15)
  const frac = opts.progress != null ? opts.progress : 1;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Pass 1: 10px 28% translucent halo (ZERO ctx.shadowBlur — CD-WF3-02)
  ctx.globalAlpha = SEMANTIC_CHANNELS.thermalTeal.seamHaloAlpha * alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = SEMANTIC_CHANNELS.thermalTeal.seamHaloWidthPx * scale;
  strokePolyline(ctx, pts, frac);

  // Pass 2: 5px luminous core
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = SEMANTIC_CHANNELS.thermalTeal.seamCoreWidthPx * scale;
  strokePolyline(ctx, pts, frac);

  // Pass 3: 3x Twin-Vein Bridge adds crisp 2px #FFFFFF double-rail inner core (CD-WF2-04)
  if (isBridge) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = SEMANTIC_CHANNELS.thermalTeal.bridgeCore; // #FFFFFF
    ctx.lineWidth = SEMANTIC_CHANNELS.thermalTeal.bridgeCoreWidthPx * scale;
    strokePolyline(ctx, pts, frac);
  }
  ctx.restore();
}

function drawAssayDirectionalPath(ctx, pts, opts = {}) {
  if (pts.length < 2) return;
  const scale = opts.gridScale || 1;
  const isSpecimen = Boolean(opts.isSpecimen);
  const isBridge = Boolean(opts.isBridge);
  const progress = opts.progress != null ? opts.progress : 1;
  const beamColor = isSpecimen
    ? SEMANTIC_CHANNELS.novaculiteRose.darkSurfaceAccent // #C99A92 strictly for Specimens
    : SEMANTIC_CHANNELS.thermalTeal.seam; // #4CE3D0
  const totalSegs = pts.length - 1;
  const limit = Math.max(0, Math.min(totalSegs, progress * totalSegs));
  const segCount = Math.ceil(limit);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let k = 0; k < segCount; k++) {
    const p0 = pts[k];
    const frac = k < Math.floor(limit) ? 1 : limit - Math.floor(limit);
    const p1 = {
      x: p0.x + (pts[k + 1].x - p0.x) * frac,
      y: p0.y + (pts[k + 1].y - p0.y) * frac,
    };

    // Halo-gapped X-crossing check against all earlier non-adjacent segments
    for (let j = 0; j < k - 1; j++) {
      const hit = segmentsCross(pts[j], pts[j + 1], p0, p1);
      if (hit) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = (dx / len) * 7 * scale;
        const uy = (dy / len) * 7 * scale;
        ctx.strokeStyle = CEDAR.well; // #231B15 dark pocket halo gap
        ctx.lineWidth = 11 * scale;
        ctx.beginPath();
        ctx.moveTo(hit.x - ux, hit.y - uy);
        ctx.lineTo(hit.x + ux, hit.y + uy);
        ctx.stroke();
      }
    }

    const segPts = [p0, p1];
    drawTwoPassTealSeam(ctx, segPts, {
      gridScale: scale,
      color: beamColor,
      isBridge: isBridge && !isSpecimen,
      alpha: 1,
    });
  }
  ctx.restore();
}

// ERR-02 Signal #6: Relaxed [ ] Dashed Glint Bracket in dark #231B15 pocket groove (#3AD4C2 = 9.18:1)
function drawRelaxedPocketGlintBracket(ctx, cx, cy, scaledS, gridScale) {
  const half = scaledS * 0.5 + 1.5 * gridScale;
  const arm = Math.max(5, scaledS * 0.2);
  ctx.save();
  ctx.strokeStyle = ON_QUARTZ_SIGNALS.relaxedGlintPocketBracket; // #3AD4C2 in dark #231B15 pocket
  ctx.lineWidth = Math.max(1.5, 2 * gridScale);
  ctx.setLineDash([4 * gridScale, 3 * gridScale]);
  ctx.beginPath();
  // Top-Left corner bracket
  ctx.moveTo(cx - half, cy - half + arm);
  ctx.lineTo(cx - half, cy - half);
  ctx.lineTo(cx - half + arm, cy - half);
  // Top-Right corner bracket
  ctx.moveTo(cx + half - arm, cy - half);
  ctx.lineTo(cx + half, cy - half);
  ctx.lineTo(cx + half, cy - half + arm);
  // Bottom-Right corner bracket
  ctx.moveTo(cx + half, cy + half - arm);
  ctx.lineTo(cx + half, cy + half);
  ctx.lineTo(cx + half - arm, cy + half);
  // Bottom-Left corner bracket
  ctx.moveTo(cx - half + arm, cy + half);
  ctx.lineTo(cx - half, cy + half);
  ctx.lineTo(cx - half, cy + half - arm);
  ctx.stroke();
  ctx.restore();
}

// ── Z-Layer 3.5: Exhaustive 7-Signal Dark Mineral On-Quartz Overlays (ERR-02) ──
function traceOctagon(ctx, cx, cy, size, thetaRad) {
  const verts = octagonVertices(cx, cy, size, thetaRad, MICRO_ANATOMY.chamferRatio);
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
  ctx.closePath();
  return verts;
}

function drawOnQuartzSignals(ctx, cx, cy, scaledS, thetaRad, opts, recordColor) {
  const { pose, isPairedVeinFocus, isGlintCell } = opts;

  ctx.save();
  // Signal #2 companion: sharpen paired distant Vein cube corner diamond in dark #1F5F6B (WF-2 §6)
  if (isPairedVeinFocus) {
    const col = ON_QUARTZ_SIGNALS.veinInnerPrismRingAlt; // #1F5F6B (6.13:1-6.65:1)
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.5, scaledS * 0.032);
    traceOctagon(ctx, cx, cy, scaledS * 0.9, thetaRad);
    ctx.stroke();
    recordColor(col);
  }

  // Signal #6 on-quartz bevel complement in dark #174A54 (8.15:1)
  if (isGlintCell) {
    const col = ON_QUARTZ_SIGNALS.relaxedGlintBevelBracket; // #174A54
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.25, scaledS * 0.025);
    ctx.setLineDash([4, 3]);
    traceOctagon(ctx, cx, cy, scaledS * 0.94, thetaRad);
    ctx.stroke();
    ctx.setLineDash([]);
    recordColor(col);
  }

  // Pose-driven ERR-02 dark mineral rim signals (Signals #1, #3, #4, #5, plus Off-Dict)
  if (pose && pose.rimSignal) {
    const sig = pose.rimSignal;
    ctx.globalAlpha = sig.alpha != null ? sig.alpha : 1.0;
    if (sig.kind === 'already_claimed_double') {
      // ERR-02 Signal #5: dark #2B2A27 inner double-outline on quartz (11.94:1-12.19:1)
      const col = ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline; // #2B2A27
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, scaledS * 0.03);
      traceOctagon(ctx, cx, cy, scaledS * 0.88, thetaRad);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.0, scaledS * 0.02);
      traceOctagon(ctx, cx, cy, scaledS * 0.78, thetaRad);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'specimen_rim') {
      // ERR-02 Signal #3: dark Novaculite Rose #7A3B34 outer-bevel rim pulse (6.98:1-7.73:1)
      const col = ON_QUARTZ_SIGNALS.specimenOuterBevelPulse; // #7A3B34
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, scaledS * 0.042);
      traceOctagon(ctx, cx, cy, scaledS * 0.93, thetaRad);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'too_short_rim') {
      // ERR-02 Signal #4: dark cedar #574332 reduced-motion rim (7.75:1)
      const col = ON_QUARTZ_SIGNALS.tooShortReducedMotionRim; // #574332
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, scaledS * 0.04);
      traceOctagon(ctx, cx, cy, scaledS * 0.92, thetaRad);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'reduced_claim_inner') {
      // ERR-02 Signal #1: dark thermal-teal #174A54 reduced-motion inner-bevel flash (8.15:1-9.02:1)
      const col = ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel; // #174A54
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, scaledS * 0.042);
      traceOctagon(ctx, cx, cy, scaledS * 0.84, thetaRad);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'off_dict_rim') {
      const col = SEMANTIC_CHANNELS.offDictShale.seamColor; // #6E726B
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.75, scaledS * 0.036);
      traceOctagon(ctx, cx, cy, scaledS * 0.92, thetaRad);
      ctx.stroke();
      recordColor(col);
    }
  }

  // Z-Layer 5 Rim-Locked Specular Vein Gleam Tick (<= 0.12*S strictly on outer 12% NW chamfer)
  if (pose && pose.veinGleamProgress >= 0 && pose.veinGleamProgress < 1) {
    const u = pose.veinGleamProgress;
    const gleamAlpha = Math.sin(Math.PI * u) * 0.85;
    const verts = octagonVertices(cx, cy, scaledS * 0.96, thetaRad, MICRO_ANATOMY.chamferRatio);
    // NW chamfer edge is vertices 7 -> 0
    ctx.globalAlpha = gleamAlpha;
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.veinInnerPrismRing; // #174A54 crisp mineral gleam edge
    ctx.lineWidth = Math.max(1.5, scaledS * 0.035);
    ctx.beginPath();
    ctx.moveTo(verts[7].x, verts[7].y);
    ctx.lineTo(verts[0].x, verts[0].y);
    ctx.stroke();
    recordColor(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
  }
  ctx.restore();
}

// ── Z-Layer 5: Screen-Pinned CornerRig Pills (RC-04 s(t)-scaled, ERR-06 1px Straddle) ──
function drawCornerRigPills(ctx, cx, cy, cubeSize, gridScale, cornerAlpha, opts) {
  const { isAssay, isQu, hasVein, isBridge, stepNum, stepTotal, isSpecimenPath, dividerPx } = opts;
  if (!hasVein && stepNum == null) return;

  const micro = computeCubeMicroAnatomy(cubeSize, {
    isAssay,
    isQu,
    hasVein,
    isBridge,
    stepNum,
    dividerPx,
  });

  const s = gridScale || 1;
  const originX = cx - (cubeSize * s) * 0.5;
  const originY = cy - (cubeSize * s) * 0.5;

  ctx.save();
  ctx.globalAlpha = cornerAlpha != null ? cornerAlpha : 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Top-Right Vein Pill (#174A54 / #F4F6F5 = 9.02:1 AAA)
  if (micro.veinPill) {
    const vp = micro.veinPill;
    const px = originX + vp.x * s;
    const py = originY + vp.y * s;
    const pw = vp.width * s;
    const ph = vp.height * s;
    ctx.fillStyle = SEMANTIC_CHANNELS.thermalTeal.pillBg; // #174A54
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = SEMANTIC_CHANNELS.thermalTeal.pillInk; // #F4F6F5
    const fontPx = isBridge
      ? Math.max(7, Math.min(9.5, ph * 0.62))
      : Math.max(7, Math.min(11, ph * 0.72));
    ctx.font = `700 ${fontPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText(vp.label, px + pw * 0.5, py + ph * 0.5 + 0.5);
  }

  // Bottom-Left Assay Step Pill (#174A54 or #7A3B34 Specimen / #F4F6F5 >= 7.73:1 AAA)
  if (micro.stepPill) {
    const sp = micro.stepPill;
    const px = originX + sp.x * s;
    const py = originY + sp.y * s;
    const pw = sp.width * s;
    const ph = sp.height * s;
    const pcx = px + pw * 0.5;
    const pcy = py + ph * 0.5;
    const bg = isSpecimenPath
      ? SEMANTIC_CHANNELS.novaculiteRose.pillBg // #7A3B34
      : SEMANTIC_CHANNELS.thermalTeal.pillBg; // #174A54

    ctx.fillStyle = bg;
    if (stepNum === 1) {
      // Start Circle marker strictly inscribed inside [px, py, pw, ph] (WF-2 §1C, WF-4 §1D)
      ctx.beginPath();
      ctx.arc(pcx, pcy, Math.min(pw, ph) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (stepTotal > 1 && stepNum === stepTotal) {
      // Chamfered Diamond End badge strictly inscribed inside [px, py, pw, ph] (zero extra straddle)
      const hw = pw * 0.5;
      const hh = ph * 0.5;
      const cut = Math.min(hw, hh) * 0.55;
      ctx.beginPath();
      ctx.moveTo(pcx - hw + cut, py);
      ctx.lineTo(pcx + hw - cut, py);
      ctx.lineTo(px + pw, pcy - hh + cut);
      ctx.lineTo(px + pw, pcy + hh - cut);
      ctx.lineTo(pcx + hw - cut, py + ph);
      ctx.lineTo(pcx - hw + cut, py + ph);
      ctx.lineTo(px, pcy + hh - cut);
      ctx.lineTo(px, pcy - hh + cut);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(px, py, pw, ph);
    }

    ctx.fillStyle = SEMANTIC_CHANNELS.thermalTeal.pillInk; // #F4F6F5
    const twoDigits = sp.label.length >= 2;
    const fontPx = Math.max(6.5, Math.min(10, ph * (twoDigits ? 0.56 : 0.68)));
    ctx.font = `800 ${fontPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText(sp.label, pcx, pcy + 0.5);
  }

  ctx.restore();
}

// ── Z-Layer 5: Stationary CellSocket Concentric Dual-Ring Focus (RC-02, WF-2 §3) ──
function drawStationaryFocusRing(ctx, layout, focusedVisualIndex) {
  if (!Number.isInteger(focusedVisualIndex)) return;
  const n = layout.gridSize;
  if (focusedVisualIndex < 0 || focusedVisualIndex >= n * n) return;
  const vr = Math.floor(focusedVisualIndex / n);
  const vc = focusedVisualIndex % n;
  const x = layout.bezelPx + vc * layout.cellStride;
  const y = layout.bezelPx + vr * layout.cellStride;
  const s = layout.cubeSize;
  const w = SEMANTIC_CHANNELS.neutralFocus.ringWidthPx; // 2px

  ctx.save();
  // Outer 2px #FFFFFF straddling outer 2px of 4px cedar divider ([-2, 0] and [S, S+2])
  ctx.strokeStyle = SEMANTIC_CHANNELS.neutralFocus.outer; // #FFFFFF
  ctx.lineWidth = w;
  ctx.strokeRect(x - 1, y - 1, s + 2, s + 2);
  // Inner 2px #2B2A27 hugging outer 2px of cube chamfer rim ([0, 2] and [S-2, S])
  ctx.strokeStyle = SEMANTIC_CHANNELS.neutralFocus.inner; // #2B2A27
  ctx.lineWidth = w;
  ctx.strokeRect(x + 1, y + 1, s - 2, s - 2);
  ctx.restore();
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
  let bakedLayout = layout;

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
    lastFrameOnQuartzColors: [],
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
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }
    disposeCanvas(trayBaseCanvas);
    disposeCanvas(cubeAtlasCanvas);
    disposeCanvas(activeGlyphCanvas);
    disposeCanvas(assayGlyphCanvas);

    plan = computeAtlasPlan(layout);
    bakedPlan = plan;
    bakedLayout = layout;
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
    const onQuartzColorSet = new Set();
    const recordOnQuartzColor = (hex) => {
      if (hex) onQuartzColorSet.add(String(hex).toUpperCase());
    };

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
      stats.lastFrameOnQuartzColors = [];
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
    const cellCount = n * n;
    const activePath = frame.tracePath && frame.tracePath.length ? frame.tracePath : viewState.tracePath;
    const assayPath = frame.assayCascadePath && frame.assayCascadePath.length ? frame.assayCascadePath : viewState.assayPath;
    const assayIsSpecimen = Boolean(
      (frame.assayCascadePath && frame.assayCascadePath.length ? frame.assayCascadeIsSpecimen : viewState.assayPathIsSpecimen),
    );
    const veinSet = new Set(board.ruleset === 'classic' ? [] : board.veinIndices);
    const traceSet = new Set(activePath);
    const assaySet = new Set(assayPath);
    const assayStepMap = new Map();
    for (let k = 0; k < assayPath.length; k++) assayStepMap.set(assayPath[k], k + 1);
    const isAssay = frame.renderMode === RENDER_MODES.ASSAY_REVIEW;
    const scaledS = layout.cubeSize * gridScale;

    // Precompute screen-space centers & poses for all N*N cubes
    const centers = new Array(cellCount);
    const poses = new Array(cellCount);
    for (let i = 0; i < cellCount; i++) {
      const r = Math.floor(i / n);
      const c = i % n;
      const vis = logicalToVisualCoords(r, c, n, frame.rotation || 0);
      const bx = layout.bezelPx + vis.c * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotX;
      const by = layout.bezelPx + vis.r * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotY;
      centers[i] = {
        x: layout.pivotX + gridScale * (bx * cos - by * sin),
        y: layout.pivotY + gridScale * (bx * sin + by * cos),
      };
      poses[i] = rig
        ? rig.getCubePose(i)
        : { offsetX: 0, offsetY: 0, zLift: 0, bevelScaleX: 1, bevelScaleY: 1, shadowOffsetX: 0, shadowOffsetY: 0, shadowAlpha: 1 };
    }

    const activeVeinHits =
      board.ruleset === 'classic'
        ? 0
        : activePath.reduce((acc, idx) => acc + (veinSet.has(idx) ? 1 : 0), 0);
    const assayVeinHits =
      board.ruleset === 'classic'
        ? 0
        : assayPath.reduce((acc, idx) => acc + (veinSet.has(idx) ? 1 : 0), 0);

    // Z-Layer 2: Under-Face Conduits & Dark-Pocket Cues (strictly BELOW cube faces — CD-WF2-04)
    if (!isAssay) {
      // Relaxed [ ] dashed glint bracket in dark #231B15 pocket groove (#3AD4C2 = 9.18:1, ERR-02 #6)
      if (viewState.glintCellIndex >= 0 && viewState.glintCellIndex < cellCount) {
        const gc = centers[viewState.glintCellIndex];
        drawRelaxedPocketGlintBracket(ctx, gc.x, gc.y, scaledS, gridScale);
      }

      // Visit-1 idle ghost-trace (Solo/Relaxed only; excluded from isIdle)
      if (frame.ghostTraceActive && frame.ghostTracePath && frame.ghostTracePath.length >= 2) {
        const gPts = frame.ghostTracePath.map((idx) => centers[idx]).filter(Boolean);
        ctx.save();
        ctx.strokeStyle = SEMANTIC_CHANNELS.thermalTeal.seam;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 4 * gridScale;
        ctx.setLineDash([6 * gridScale, 4 * gridScale]);
        strokePolyline(ctx, gPts, 1);
        ctx.restore();
      }

      // Claim confirm seam brilliance hold (keeps Vein seam strictly Teal/White even w/ Specimen)
      if (frame.seamClaimFx && frame.seamClaimFx.path.length >= 2) {
        const cPts = frame.seamClaimFx.path.map((idx) => centers[idx]).filter(Boolean);
        const cfAlpha = Math.max(0, 1 - frame.seamClaimFx.elapsedMs / Math.max(1, frame.seamClaimFx.durationMs));
        drawTwoPassTealSeam(ctx, cPts, {
          gridScale,
          isBridge: frame.seamClaimFx.isBridge,
          alpha: cfAlpha,
        });
      }

      // Rejection under-face seams: Off-Dict broken shale dash OR Already-Claimed #EDEAE2 pocket echo (ERR-02 #5)
      if (frame.seamRejectionFx && frame.seamRejectionFx.path.length > 0) {
        const rPath = frame.seamRejectionFx.path;
        if (frame.seamRejectionFx.kind === 'not_in_dict' && rPath.length >= 2) {
          const rPts = rPath.map((idx) => centers[idx]).filter(Boolean);
          ctx.save();
          ctx.strokeStyle = SEMANTIC_CHANNELS.offDictShale.seamColor;
          ctx.lineWidth = 4 * gridScale;
          ctx.setLineDash([5 * gridScale, 4 * gridScale]);
          strokePolyline(ctx, rPts, 1);
          ctx.restore();
        } else if (frame.seamRejectionFx.kind === 'already_claimed') {
          ctx.save();
          ctx.strokeStyle = ON_QUARTZ_SIGNALS.alreadyClaimedPocketEcho; // #EDEAE2 strictly in #231B15 pocket (14.10:1)
          ctx.lineWidth = Math.max(1.5, 2 * gridScale);
          for (let k = 0; k < rPath.length; k++) {
            const cPt = centers[rPath[k]];
            if (!cPt) continue;
            traceOctagon(ctx, cPt.x, cPt.y, scaledS + 3 * gridScale, thetaRad);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Active trace seam (#4CE3D0 2-pass + #FFFFFF 3x Twin-Vein double rail) + elastic lead-stub
      if (activePath.length >= 2) {
        const tPts = activePath.map((idx) => centers[idx]).filter(Boolean);
        drawTwoPassTealSeam(ctx, tPts, {
          gridScale,
          isBridge: activeVeinHits >= 2,
          alpha: 1,
        });
      }
      if (frame.leadStub && activePath.length >= 1) {
        const headPt = centers[activePath[activePath.length - 1]];
        if (headPt) {
          drawTwoPassTealSeam(
            ctx,
            [headPt, { x: headPt.x + frame.leadStub.dx * gridScale, y: headPt.y + frame.leadStub.dy * gridScale }],
            { gridScale, alpha: 0.72 },
          );
        }
      }
    } else if (assayPath.length >= 2) {
      // Assay Review Z-Layer 2 directional path beam with halo-gapped X-crossings
      const aPts = assayPath.map((idx) => centers[idx]).filter(Boolean);
      const prog = frame.assayCascadePath && frame.assayCascadePath.length ? (frame.assayCascadeProgress || 1) : 1;
      drawAssayDirectionalPath(ctx, aPts, {
        gridScale,
        isSpecimen: assayIsSpecimen,
        isBridge: assayVeinHits >= 2,
        progress: prog,
      });
    }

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

    // Z-Layer 3, 3.5 & 4: Chamfered Octagonal Quartz Cubes + ERR-02 Dark Signals + Upright Glyphs
    const cubeStatesFrame = new Array(cellCount);
    for (let i = 0; i < cellCount; i++) {
      const st = resolveCubeState(i, frame, veinSet, traceSet, assaySet);
      cubeStatesFrame[i] = st;
      if (st === 'vein_2x' || st === 'bridge_3x') {
        recordOnQuartzColor(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
      }
      if (st === 'active_head') {
        recordOnQuartzColor(ON_QUARTZ_SIGNALS.activeHeadCollar);
      }
      const pt = centers[i];
      const pose = poses[i];
      drawCubeAndGlyph(ctx, i, pt.x, pt.y, scaledS, thetaRad, st, pose, isAssay);

      const cubeDrawX = snapPx(pt.x + pose.offsetX, layout.dpr);
      const cubeDrawY = snapPx(pt.y + pose.offsetY - pose.zLift, layout.dpr);
      const isPairedVeinFocus =
        !isAssay &&
        board.ruleset !== 'classic' &&
        activeVeinHits === 1 &&
        veinSet.has(i) &&
        !traceSet.has(i);
      const isGlintCell = !isAssay && viewState.glintCellIndex === i;
      drawOnQuartzSignals(
        ctx,
        cubeDrawX,
        cubeDrawY,
        scaledS,
        thetaRad,
        { pose, isPairedVeinFocus, isGlintCell },
        recordOnQuartzColor,
      );
    }

    // Z-Layer 5: Screen-pinned CornerRig pills (s(t)-scaled, 0.65 mid-spin alpha per RC-04)
    const cornerAlpha = frame.cornerRigAlpha != null ? frame.cornerRigAlpha : 1;
    for (let i = 0; i < cellCount; i++) {
      const hasVein = board.ruleset !== 'classic' && veinSet.has(i);
      const stepNum = isAssay && assayStepMap.has(i) ? assayStepMap.get(i) : null;
      if (!hasVein && stepNum == null) continue;
      const pt = centers[i];
      const pose = poses[i];
      const cubeDrawX = snapPx(pt.x + pose.offsetX, layout.dpr);
      const cubeDrawY = snapPx(pt.y + pose.offsetY - pose.zLift, layout.dpr);
      const isBridgeCube =
        (cubeStatesFrame[i] === 'bridge_3x' || (isAssay && assayVeinHits >= 2 && assaySet.has(i))) && hasVein;
      drawCornerRigPills(ctx, cubeDrawX, cubeDrawY, layout.cubeSize, gridScale, cornerAlpha, {
        isAssay,
        isQu: normalizeFace(board.faces[i] || 'A') === 'Qu',
        hasVein,
        isBridge: isBridgeCube,
        stepNum,
        stepTotal: assayPath.length,
        isSpecimenPath: assayIsSpecimen,
        dividerPx: layout.dividerPx,
      });
    }

    // Z-Layer 5: Stationary CellSocket Concentric Dual-Ring Keyboard Focus (RC-02)
    if (viewState.focusedVisualIndex >= 0 && Math.abs(thetaRad) < 1e-5) {
      drawStationaryFocusRing(ctx, layout, viewState.focusedVisualIndex);
    }

    // Sliding Veil overlay during 24..160ms of VEIL_OPEN_AND_TUMBLE
    if (frame.veilOpenProgress < 0.999) {
      drawVeilShutter(ctx, layout, {
        openProgress: frame.veilOpenProgress,
        latchOffsetY: frame.latchOffsetY,
        dailyDateStr: board.dailyDateStr,
      });
    }

    stats.lastFrameOnQuartzColors = Array.from(onQuartzColorSet);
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
    const prevGrid = layout.gridSize;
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

    const layoutChangedFromBaked =
      !bakedLayout ||
      layout.gridSize !== bakedLayout.gridSize ||
      layout.outerPx !== bakedLayout.outerPx ||
      layout.dpr !== bakedLayout.dpr ||
      layout.bezelPx !== bakedLayout.bezelPx ||
      layout.dividerPx !== bakedLayout.dividerPx;

    if (next.immediate === true || layout.gridSize !== prevGrid) {
      if (resizeTimerId !== null) {
        clock.clearTimeout(resizeTimerId);
        resizeTimerId = null;
      }
      if (layoutChangedFromBaked) {
        rebuildAtlases();
      }
      renderFrame();
      return layout;
    }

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

    if (nextGrid !== prevGrid || board.ruleset !== prevRuleset || !bakedLayout || bakedLayout.gridSize !== nextGrid) {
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
      lastFrameOnQuartzColors: [...stats.lastFrameOnQuartzColors],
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

// Angled 2.5D Projected Cedar Sluice & Procedural Octagonal Clear Quartz Renderer (Fallback & ?gl=0).
// Authoritative spec: OD-W4-01..03, W5-OD-01C, WF-2 §1-§4, WF-3 §1-§5, WF-4 §1/§3, WF-6 §3A & ERR-02/ERR-06,
// CD-WF1-11/13, CD-WF2-01..06, CD-WF3-01..04/06/07/10.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import {
  CUBE_ORIENTATION,
  GRID_CONFIGS,
  KINEMATICS,
  MICRO_ANATOMY,
  RENDER_BUDGETS,
  WORKBENCH_PROP_METRICS_MM,
  buildTumbleContactPlan,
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
  drawBatchedProjectedOctagonBevels,
  drawOctagonBevel,
  drawProjectedOctagonBevel,
  octagonVertices,
  resolveVeinBridgeMarker,
  rotationScale,
} from './materials.js';
import {
  continuousCubeAngleRad,
  effectiveCubeAngle,
  logicalToVisualCoords,
  needsOrientationUnderline,
  normalizeFace,
  normalizeOrientationAngle,
  normalizeRotation,
  visualToLogicalIndex,
} from './board.js';
import { createRng, deriveSeed, normalizeSeed } from './rng.js';
import { gameClock } from './clock.js';
import {
  EASING,
  RENDER_MODES,
  inverseGridPivotPoint,
  createTumblePhaseTracker,
  resolveActiveRouteOverlay,
  resolveCellVeinGleamIntensity,
} from './rig.js';
import { PROP_SPRITES_25D } from './prop-sprites-data.js';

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

export const PERSPECTIVE_25D = Object.freeze({
  topTaper: 0.88, // 12% top taper (within 10-14% angled tabletop spec)
  wallFrontSquareRatio: 0.036,
  wallFrontFullRatio: 0.056,
  shadowDropSquareRatio: 0.010,
  shadowDropFullRatio: 0.024,
  recessDropRatio: 0.016,
  cubeExtrudeRatio: 0.092,
  hoverLiftPx: 2.4,
});

export const TUMBLE_25D_DURATION_MS = 540;

const GLYPH_FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function snapPx(v, dpr = 1) {
  const scale = dpr > 0 ? dpr : 1;
  return Math.round(v * scale) / scale;
}

// Tray Layout Geometry (preserves exact 0px visual cube inset Sv = S + optional full-bleed stage width/height)
export function computeTrayLayout(opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const outerPx = Math.max(180, Number(opts.outerPx) || 336);
  const width = Math.max(outerPx, Math.round(Number(opts.width) || outerPx));
  const height = Math.max(outerPx, Math.round(Number(opts.height) || outerPx));
  const dpr = getEffectiveDpr(opts.dpr ?? 1);
  // Spend a little of the rim and the perspective on the back row of a narrow
  // live tray. A docked review at the same width keeps its normal projection.
  const playTray = !!opts.playTray;
  const tight = playTray && gridSize === 5 ? clamp((304 - outerPx) / 48, 0, 1) : 0;
  const trim = playTray && gridSize === 5 ? clamp(outerPx <= 310 ? (304 - outerPx) / 20 : (324 - outerPx) / 13, 0, 1) : 0;
  const dividerPx = Number.isFinite(opts.dividerPx)
    ? opts.dividerPx
    : outerPx >= 400
      ? 6
      : 4 - 1.5 * tight - .5 * trim;
  let bezelPx;
  if (Number.isFinite(opts.bezelPx)) {
    bezelPx = opts.bezelPx;
  } else if (outerPx <= 310) {
    bezelPx = 8 - 4 * tight;
  } else if (outerPx <= 399) {
    bezelPx = gridSize === 5 ? 12 : 20; // yields 58px on 330px 5x5, 60px on 340px 5x5, 71px on 336px 4x4
  } else {
    bezelPx = 18; // yields 88px on 500px 5x5, 111.5px on 500px 4x4
  }

  if (!Number.isFinite(opts.bezelPx)) bezelPx -= trim;
  const innerSize = Math.max(40, outerPx - 2 * bezelPx);
  const cubeSize = (innerSize - (gridSize - 1) * dividerPx) / gridSize;
  const cellStride = cubeSize + dividerPx;
  const pivotX = outerPx * 0.5;
  const pivotY = outerPx * 0.5;

  const baseLayout = {
    renderer: 'canvas25d',
    playTray,
    tight,
    gridSize,
    outerPx,
    width,
    height,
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
  };
  const projRects = projectCellRects25D(baseLayout, 0, null);
  let minProj = Infinity;
  let sumProj = 0;
  for (let i = 0; i < projRects.length; i++) {
    const sz = projRects[i].size;
    if (sz < minProj) minProj = sz;
    sumProj += sz;
  }
  const projectedMinCubePx = Number.isFinite(minProj) ? minProj : cubeSize;
  const projectedAvgCubePx = projRects.length ? +(sumProj / projRects.length).toFixed(2) : projectedMinCubePx;

  return Object.freeze({
    ...baseLayout,
    // The corner diagonal of a tapered crown must clear all four corners
    // of a centered touch square. Leave subpixel room for rasterization.
    outerCut: playTray ? Math.max(.01, Math.min(MICRO_ANATOMY.chamferRatio,
      ...projRects.map(r => 1 - 22.35 * (1 / r.width + 1 / r.height)))) : MICRO_ANATOMY.chamferRatio,
    projectedMinCubePx,
    projectedAvgCubePx,
  });
}

// Flat 1:1 CellSocket rects in logical [0, outerPx] space (retained for pure unit-test & geometric compatibility)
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

// ── Angled 2.5D Projective Homography & Stage Framing (W5-OD-01C) ────────────
export function compute25DStageMetrics(layout) {
  const outerPx = layout.outerPx;
  const stageW = Math.max(outerPx, Number(layout.width) || outerPx);
  const stageH = Math.max(outerPx, Number(layout.height) || outerPx);
  const isFullStage = stageW > outerPx + 1 || stageH > outerPx + 1;
  const tight = layout.tight || 0;
  const topTaper = PERSPECTIVE_25D.topTaper + 0.092 * tight;

  let bottomW;
  let topY;
  let bottomY;
  let wallFrontH;
  let shadowDrop;
  let recessDropPx;
  let cubeExtrudeBasePx;

  if (!isFullStage) {
    bottomW = outerPx - 4;
    wallFrontH = Math.max(8, Math.round(outerPx * PERSPECTIVE_25D.wallFrontSquareRatio));
    shadowDrop = Math.max(3, Math.round(outerPx * PERSPECTIVE_25D.shadowDropSquareRatio));
    wallFrontH -= 4 * tight;
    shadowDrop -= 2 * tight;
    const padTop = Math.max(2, Math.round(outerPx * 0.008)) - tight;
    topY = padTop;
    bottomY = outerPx - wallFrontH - shadowDrop;
    recessDropPx = Math.max(3.5, Math.round(outerPx * PERSPECTIVE_25D.recessDropRatio));
    cubeExtrudeBasePx = Math.max(4, layout.cubeSize * PERSPECTIVE_25D.cubeExtrudeRatio);
  } else {
    const maxSpan = Math.min(stageW * 0.80, stageH * 0.86);
    const desired = Math.min(620, Math.max(outerPx * 1.08, Math.min(stageW * 0.70, stageH * 0.80)));
    const traySpan = Math.max(240, Math.min(maxSpan, desired));
    bottomW = traySpan;
    const planeH = traySpan * 0.875;
    wallFrontH = Math.max(15, Math.round(traySpan * PERSPECTIVE_25D.wallFrontFullRatio));
    shadowDrop = Math.max(8, Math.round(traySpan * PERSPECTIVE_25D.shadowDropFullRatio));
    topY = Math.max(14, (stageH - (planeH + wallFrontH)) * 0.47);
    bottomY = topY + planeH;
    recessDropPx = Math.max(5.5, Math.round(traySpan * 0.019));
    cubeExtrudeBasePx = Math.max(5.5, (traySpan / layout.gridSize) * PERSPECTIVE_25D.cubeExtrudeRatio);
  }

  const planeH = Math.max(80, bottomY - topY);
  const topW = bottomW * topTaper;
  const centerX = stageW * 0.5;
  const cubeTopZ = Math.max(1.5, cubeExtrudeBasePx - recessDropPx);

  return Object.freeze({
    stageW,
    stageH,
    isFullStage,
    topTaper,
    centerX,
    topY,
    bottomY,
    planeH,
    bottomW,
    topW,
    wallFrontH,
    shadowDrop,
    recessDropPx,
    cubeExtrudeBasePx,
    cubeTopZ,
    scaleSpan: bottomW / outerPx,
  });
}

// Exact rational 1-point perspective projection: flat tray [0, outerPx]^2 -> angled screen coords
export function project25DPoint(lx, ly, layout, zLift = 0, metrics = null) {
  const m = metrics || compute25DStageMetrics(layout);
  const taper = m.topTaper;
  const nu = (lx / layout.outerPx) * 2 - 1;
  const nv = ly / layout.outerPx;
  const denom = Math.max(0.12, 1 - nv * (1 - taper));
  const nvProj = (nv * taper) / denom;
  const rowScale = taper + (1 - taper) * nvProj;
  const x = m.centerX + nu * (m.bottomW * 0.5) * rowScale;
  const y = m.topY + nvProj * m.planeH - zLift * rowScale;
  const scaleX = (m.bottomW / layout.outerPx) * rowScale;
  const scaleY = (m.planeH / layout.outerPx) * (taper / (denom * denom));
  return { x, y, rowScale, scaleX, scaleY, nvProj };
}

// Exact per-mote rational 1-point perspective projection for cell-local normalized coordinates (W4-S3-05).
// Matches projectCellRects25D & floorCenters signed (trayRot, thetaRad, gridScale) continuously across
// mid-turn, reversal, and detent boundaries, clamping strictly inside the tray inner well. Zero allocations when `out` is passed.
export function projectCellLocal25DPoint(
  cellIndex,
  localX,
  localY,
  layout,
  trayRot = 0,
  thetaRad = 0,
  gridScale = 1,
  zLift = 0,
  metrics = null,
  out = null,
) {
  const res = out || { x: 0, y: 0, rowScale: 1, scaleX: 1, scaleY: 1 };
  const n = layout.gridSize;
  const r = Math.floor(cellIndex / n);
  const c = cellIndex % n;
  const rot = ((trayRot % 4) + 4) % 4;
  let vr;
  let vc;
  let vlx;
  let vly;
  if (rot === 1) {
    vr = c;
    vc = n - 1 - r;
    vlx = -localY;
    vly = localX;
  } else if (rot === 2) {
    vr = n - 1 - r;
    vc = n - 1 - c;
    vlx = -localX;
    vly = -localY;
  } else if (rot === 3) {
    vr = n - 1 - c;
    vc = r;
    vlx = localY;
    vly = -localX;
  } else {
    vr = r;
    vc = c;
    vlx = localX;
    vly = localY;
  }
  const minWell = layout.bezelPx + 1.5;
  const maxWell = layout.outerPx - layout.bezelPx - 1.5;
  let flatX = layout.bezelPx + vc * layout.cellStride + layout.cubeSize * (0.5 + vlx);
  let flatY = layout.bezelPx + vr * layout.cellStride + layout.cubeSize * (0.5 + vly);
  if (flatX < minWell) flatX = minWell;
  else if (flatX > maxWell) flatX = maxWell;
  if (flatY < minWell) flatY = minWell;
  else if (flatY > maxWell) flatY = maxWell;

  let lx = flatX;
  let ly = flatY;
  if (Math.abs(thetaRad) > 1e-6 || Math.abs(gridScale - 1) > 1e-6) {
    const bx = flatX - layout.pivotX;
    const by = flatY - layout.pivotY;
    const cos = Math.cos(thetaRad);
    const sin = Math.sin(thetaRad);
    lx = layout.pivotX + gridScale * (bx * cos - by * sin);
    ly = layout.pivotY + gridScale * (bx * sin + by * cos);
  }

  const m = metrics || compute25DStageMetrics(layout);
  const taper = m.topTaper;
  const nu = (lx / layout.outerPx) * 2 - 1;
  const nv = ly / layout.outerPx;
  const denom = Math.max(0.12, 1 - nv * (1 - taper));
  const nvProj = (nv * taper) / denom;
  const rowScale = taper + (1 - taper) * nvProj;
  res.x = m.centerX + nu * (m.bottomW * 0.5) * rowScale;
  res.y = m.topY + nvProj * m.planeH - zLift * rowScale;
  res.rowScale = rowScale;
  res.scaleX = (m.bottomW / layout.outerPx) * rowScale;
  res.scaleY = (m.planeH / layout.outerPx) * (taper / (denom * denom));
  return res;
}

// Exact closed-form inverse of project25DPoint (machine-precision round-trip for hitTestCell)
export function unproject25DPoint(sx, sy, layout, zLift = 0, metrics = null) {
  const m = metrics || compute25DStageMetrics(layout);
  const taper = m.topTaper;
  const denomY = m.planeH - zLift * (1 - taper);
  if (Math.abs(denomY) < 1e-5) return null;
  const nvProj = (sy - m.topY + zLift * taper) / denomY;
  const rowScale = taper + (1 - taper) * nvProj;
  if (rowScale <= 0.08) return null;
  const nu = (sx - m.centerX) / (m.bottomW * 0.5 * rowScale);
  const nv = nvProj / rowScale;
  return {
    x: (nu + 1) * 0.5 * layout.outerPx,
    y: nv * layout.outerPx,
    nu,
    nv,
    rowScale,
  };
}

function projectSingleCell25D(vr, vc, layout, rotation, rotTransform, metrics, preLocalOuter = null, preLocalInner = null) {
  const m = metrics || compute25DStageMetrics(layout);
  const n = layout.gridSize;
  const vIdx = vr * n + vc;
  const logicalIdx = visualToLogicalIndex(vIdx, n, rotation);

  const lx0 = layout.bezelPx + vc * layout.cellStride;
  const ly0 = layout.bezelPx + vr * layout.cellStride;
  const lx1 = lx0 + layout.cubeSize;
  const ly1 = ly0 + layout.cubeSize;
  const lcx = (lx0 + lx1) * 0.5;
  const lcy = (ly0 + ly1) * 0.5;

  const hasRot = rotTransform && Math.abs(rotTransform.thetaRad) > 1e-5;
  const theta = hasRot ? rotTransform.thetaRad : 0;
  const gs = hasRot ? (rotTransform.gridScale || rotationScale(theta)) : 1;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  const mapPt = (px, py) => {
    if (!hasRot) return project25DPoint(px, py, layout, m.cubeTopZ, m);
    const dx = px - layout.pivotX;
    const dy = py - layout.pivotY;
    const rx = layout.pivotX + gs * (dx * cos - dy * sin);
    const ry = layout.pivotY + gs * (dx * sin + dy * cos);
    return project25DPoint(rx, ry, layout, m.cubeTopZ, m);
  };

  const cNW = mapPt(lx0, ly0);
  const cNE = mapPt(lx1, ly0);
  const cSE = mapPt(lx1, ly1);
  const cSW = mapPt(lx0, ly1);
  const center = mapPt(lcx, lcy);

  const outerCut = layout.outerCut ?? MICRO_ANATOMY.chamferRatio;
  const topScale = Math.max(MICRO_ANATOMY.glyphSafeZoneRatio, 1 - 2 * MICRO_ANATOMY.chamferRatio);
  const localOuter = preLocalOuter || octagonVertices(0, 0, layout.cubeSize, 0, outerCut);
  const localInner = preLocalInner || octagonVertices(0, 0, layout.cubeSize * topScale, 0, MICRO_ANATOMY.chamferRatio);
  const topPoly = new Array(8);
  const innerPoly = new Array(8);
  for (let k = 0; k < 8; k++) {
    const op = mapPt(lcx + localOuter[k].x, lcy + localOuter[k].y);
    topPoly[k] = { x: op.x, y: op.y };
    const ip = mapPt(lcx + localInner[k].x, lcy + localInner[k].y);
    innerPoly[k] = { x: ip.x, y: ip.y };
  }

  const topSpanX = Math.hypot(cNE.x - cNW.x, cNE.y - cNW.y);
  const botSpanX = Math.hypot(cSE.x - cSW.x, cSE.y - cSW.y);
  const leftSpanY = Math.hypot(cSW.x - cNW.x, cSW.y - cNW.y);
  const rightSpanY = Math.hypot(cSE.x - cNE.x, cSE.y - cNE.y);
  const sideU = Math.max(1, (topSpanX + botSpanX) * 0.5);
  const sideV = Math.max(1, (leftSpanY + rightSpanY) * 0.5);
  const minY = Math.min(cNW.y, cNE.y, cSE.y, cSW.y);
  const maxY = Math.max(cNW.y, cNE.y, cSE.y, cSW.y);
  const rawHeight = Math.max(1, maxY - minY);
  const width = sideU;
  const height = hasRot
    ? sideV
    : Math.max(1, rawHeight * (0.97 + 0.015 * (layout.tight || 0)));
  const cx = snapPx(center.x, layout.dpr);
  const x = cx - width * 0.5;
  const cy = hasRot
    ? snapPx(center.y, layout.dpr)
    : snapPx(center.y - rawHeight * 0.012, layout.dpr);
  const y = cy - height * 0.5;

  return {
    vr,
    vc,
    vIdx,
    logicalIdx,
    x,
    y,
    width,
    height,
    size: Math.min(width, height),
    cx,
    cy,
    rowScale: center.rowScale,
    topPoly,
    innerPoly,
    corners: [
      { x: cNW.x, y: cNW.y },
      { x: cNE.x, y: cNE.y },
      { x: cSE.x, y: cSE.y },
      { x: cSW.x, y: cSW.y },
    ],
  };
}

// Unified projected CellSocket rects matching board3d.js projectCellRects() schema
export function projectCellRects25D(layout, rotation = 0, rotTransform = null) {
  const m = compute25DStageMetrics(layout);
  const n = layout.gridSize;
  const rot = normalizeRotation(rotation);
  const outerCut = layout.outerCut ?? MICRO_ANATOMY.chamferRatio;
  const topScale = Math.max(MICRO_ANATOMY.glyphSafeZoneRatio, 1 - 2 * MICRO_ANATOMY.chamferRatio);
  const localOuter = octagonVertices(0, 0, layout.cubeSize, 0, outerCut);
  const localInner = octagonVertices(0, 0, layout.cubeSize * topScale, 0, MICRO_ANATOMY.chamferRatio);
  const rects = new Array(n * n);
  for (let vr = 0; vr < n; vr++) {
    for (let vc = 0; vc < n; vc++) {
      rects[vr * n + vc] = projectSingleCell25D(vr, vc, layout, rot, rotTransform, m, localOuter, localInner);
    }
  }
  return rects;
}

// Exact inverse-homography cell picker matching board3d.js hitTestCell() schema
export function hitTestCell25D(localX, localY, layout, rotation = 0, rotTransform = null) {
  if (!layout) return null;
  const m = compute25DStageMetrics(layout);
  const unp = unproject25DPoint(localX, localY, layout, m.cubeTopZ, m);
  if (!unp) return null;

  let pt = { x: unp.x, y: unp.y };
  if (rotTransform && Math.abs(rotTransform.thetaRad) > 1e-5) {
    pt = inverseGridPivotPoint(
      pt.x,
      pt.y,
      layout.pivotX,
      layout.pivotY,
      rotTransform.thetaRad,
      rotTransform.gridScale,
    );
  }

  const n = layout.gridSize;
  const rot = normalizeRotation(rotation);
  // The painted center is snapped in CSS space. The unsnapped inverse
  // locates its pocket, then the very same rectangle as the grid decides
  // whether a settled touch is on the face or in the divider.
  if (layout.playTray && !rotTransform) {
    const c = Math.round((pt.x - layout.bezelPx - layout.cubeSize / 2) / layout.cellStride);
    const r = Math.round((pt.y - layout.bezelPx - layout.cubeSize / 2) / layout.cellStride);
    if (c < 0 || c >= n || r < 0 || r >= n) return null;
    const face = projectSingleCell25D(r || 0,c || 0,layout,rot,null,m);
    return Math.abs(localX - face.cx) <= face.width / 2 &&
           Math.abs(localY - face.cy) <= face.height / 2 ? face : null;
  }
  const relX = pt.x - layout.bezelPx;
  const relY = pt.y - layout.bezelPx;
  if (relX < -layout.dividerPx * 0.4 || relY < -layout.dividerPx * 0.4) return null;
  if (relX > layout.innerSize + layout.dividerPx * 0.4 || relY > layout.innerSize + layout.dividerPx * 0.4) return null;

  const vc = clamp(Math.floor(relX / layout.cellStride), 0, n - 1);
  const vr = clamp(Math.floor(relY / layout.cellStride), 0, n - 1);
  const cellX = layout.bezelPx + vc * layout.cellStride;
  const cellY = layout.bezelPx + vr * layout.cellStride;
  const pad = Math.min(2.5, layout.dividerPx * 0.35);
  if (
    pt.x < cellX - pad || pt.x > cellX + layout.cubeSize + pad ||
    pt.y < cellY - pad || pt.y > cellY + layout.cubeSize + pad
  ) {
    return null;
  }

  const rect = projectSingleCell25D(vr, vc, layout, rot, rotTransform, m);
  return {
    vr: rect.vr,
    vc: rect.vc,
    vIdx: rect.vIdx,
    logicalIdx: rect.logicalIdx,
    cx: rect.cx,
    cy: rect.cy,
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    size: rect.size,
  };
}

// ── Deterministic 2.5D Pre-Round Cube Shake/Hop/Tumble-Flip Planner ──────────
export function create25DTumblePlan(opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const count = gridSize * gridSize;
  const seed = normalizeSeed(opts.seed ?? 1);
  const durationMs = Math.max(240, Number(opts.durationMs) || TUMBLE_25D_DURATION_MS);
  const veinSet = new Set(opts.ruleset === 'classic' ? [] : (opts.veinIndices || []));
  const rng = createRng(deriveSeed(seed, 'tumble25d', gridSize));

  const lidOpenEndMs = Math.round(durationMs * 0.28);
  const cubes = new Array(count);
  const rawLandings = [];
  const rawBounce2 = [];

  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / gridSize);
    const c = i % gridSize;
    const diagFrac = (r + c) / Math.max(1, (gridSize - 1) * 2);
    const delayMs = Math.round(28 + diagFrac * 74 + rng.float(0, 26) + (veinSet.has(i) ? 14 : 0));
    const maxRem = Math.max(180, durationMs - delayMs);
    const airMs = Math.round(maxRem * rng.float(0.62, 0.68));
    const bounce1Ms = Math.round(maxRem * 0.21);
    const bounce2Ms = Math.max(24, maxRem - airMs - bounce1Ms);
    const landMs = delayMs + airMs;
    const bounce2AtMs = landMs + bounce1Ms;
    rawLandings.push(landMs);
    rawBounce2.push(bounce2AtMs);

    cubes[i] = Object.freeze({
      delayMs,
      airMs,
      bounce1Ms,
      bounce2Ms,
      landMs,
      bounce2AtMs,
      settleMs: bounce2AtMs + bounce2Ms,
      peakLiftRatio: rng.float(0.52, 0.72),
      startOffsetX: rng.float(-0.22, 0.22),
      startOffsetY: rng.float(-0.20, 0.16),
      flipHalfTurns: rng.randInt(2) === 0 ? 2 : 3,
      flipAxis: rng.randInt(2) === 0 ? 'x' : 'y',
      spinStartDeg: (rng.randInt(2) === 0 ? 1 : -1) * rng.float(95, 220),
      siblingStride: 1 + rng.randInt(4),
    });
  }

  const contactInputs = cubes.map((c, idx) => {
    const row = Math.floor(idx / gridSize);
    const col = idx % gridSize;
    const energy = clamp(0.56 + ((c.peakLiftRatio - 0.45) / 0.30) * 0.38, 0.52, 0.96);
    const reboundEnergy = clamp(energy * 0.48, 0.24, 0.48);
    return {
      cellIndex: idx,
      row,
      col,
      primaryMs: c.landMs,
      reboundMs: c.bounce2AtMs,
      settleMs: c.settleMs,
      energy,
      reboundEnergy,
    };
  });
  const contacts = buildTumbleContactPlan(contactInputs, {
    gridSize,
    rotation: opts.rotation ?? 0,
    maxPrimary: 8,
    maxRebound: 6,
  });

  return Object.freeze({
    gridSize,
    seed,
    durationMs,
    lidOpenEndMs,
    cubes,
    primaryContacts: contacts.primaryContacts,
    reboundContacts: contacts.reboundContacts,
    firstContactMs: contacts.firstContactMs,
    lastFirstContactMs: contacts.lastFirstContactMs,
    earliestReboundMs: contacts.earliestReboundMs,
    latestReboundMs: contacts.latestReboundMs,
    landingTimestampsMs: contacts.landingTimestampsMs,
    bounce2TimestampsMs: contacts.bounce2TimestampsMs,
  });
}

function resolve25DSiblingFace(halfTurnIdx, cube, siblingFaces, finalFace) {
  if (!siblingFaces || halfTurnIdx >= cube.flipHalfTurns) return finalFace;
  if (siblingFaces.length <= 1) return finalFace;
  const sibIdx = 1 + ((halfTurnIdx + cube.siblingStride) % (siblingFaces.length - 1));
  return normalizeFace(siblingFaces[sibIdx] || finalFace);
}

export function evaluate25DTumbleCube(plan, idx, elapsedMs, opts = {}) {
  const cube = plan.cubes[idx];
  const targetAngleDeg = Number(opts.targetAngleDeg) || 0;
  const cubeSize = Number(opts.cubeSize) || 58;
  const siblingFaces = Array.isArray(opts.cubeFaces) && opts.cubeFaces.length > 0 ? opts.cubeFaces : null;
  const finalFace = normalizeFace(opts.finalFace || (siblingFaces ? siblingFaces[0] : 'A'));

  if (!cube || elapsedMs >= cube.settleMs) {
    return {
      offsetX: 0,
      offsetY: 0,
      zLift: 0,
      scaleX: 1,
      scaleY: 1,
      bevelScaleX: 1,
      bevelScaleY: 1,
      cheekGlint: 0,
      cosFlip: 1,
      sinFlip: 0,
      flipAxis: cube ? cube.flipAxis : 'x',
      angleDeg: targetAngleDeg,
      face: finalFace,
      shadowShift: 0,
      shadowAlpha: 1,
      settled: true,
    };
  }

  // Shared launch keypose (u = 0) guarantees exact C0 continuity across elapsedMs === cube.delayMs
  if (elapsedMs <= cube.delayMs) {
    return {
      offsetX: cube.startOffsetX * cubeSize,
      offsetY: cube.startOffsetY * cubeSize,
      zLift: 0,
      scaleX: 1,
      scaleY: 1,
      bevelScaleX: 1,
      bevelScaleY: 1,
      cheekGlint: 0,
      cosFlip: 1,
      sinFlip: 0,
      flipAxis: cube.flipAxis,
      angleDeg: targetAngleDeg + cube.spinStartDeg,
      face: resolve25DSiblingFace(0, cube, siblingFaces, finalFace),
      shadowShift: 0,
      shadowAlpha: 1,
      settled: false,
    };
  }

  const local = elapsedMs - cube.delayMs;

  if (local < cube.airMs) {
    const u = clamp(local / cube.airMs, 0, 1);
    const arc = 4 * u * (1 - u); // smooth gravity parabola
    const zLift = arc * cube.peakLiftRatio * cubeSize;
    const easePos = EASING.easeOutCubic(u);
    const offsetX = cube.startOffsetX * cubeSize * (1 - easePos);
    const offsetY = cube.startOffsetY * cubeSize * (1 - easePos);

    // Rigid perspective foreshortening around shared edge + edge-on sibling face handoff at cosFlip === 0
    const flipPhase = u * cube.flipHalfTurns * Math.PI;
    const cosFlip = Math.cos(flipPhase);
    const sinFlip = Math.sin(flipPhase);
    const absCos = Math.abs(cosFlip);
    const scaleX = cube.flipAxis === 'x' ? absCos : 1;
    const scaleY = cube.flipAxis === 'y' ? absCos : 1;

    const halfTurnIdx = Math.floor(u * cube.flipHalfTurns + 0.5);
    const face = resolve25DSiblingFace(halfTurnIdx, cube, siblingFaces, finalFace);

    const angleDeg = targetAngleDeg + cube.spinStartDeg * (1 - EASING.easeOutQuart(u));
    return {
      offsetX,
      offsetY,
      zLift,
      scaleX,
      scaleY,
      bevelScaleX: 1,
      bevelScaleY: 1,
      cheekGlint: 0,
      cosFlip,
      sinFlip,
      flipAxis: cube.flipAxis,
      angleDeg,
      face,
      shadowShift: zLift * 0.28,
      shadowAlpha: clamp(1 - arc * 0.35, 0.55, 1),
      settled: false,
    };
  }

  const recoilSign = cube.spinStartDeg >= 0 ? -1 : 1;
  const b1 = local - cube.airMs;
  if (b1 < cube.bounce1Ms) {
    const u = clamp(b1 / cube.bounce1Ms, 0, 1);
    const hop = 4 * u * (1 - u);
    const zLift = hop * 0.16 * cubeSize;
    // Bevel-only micro-response strictly <= 3.0% for <= 33ms (CD-WF4-01, WF-4 CONTRACT), 0% glyph squeeze
    const bevelComp = b1 < 33 ? Math.sin((b1 / 33) * Math.PI) * 0.028 : 0;
    const cheekGlint = b1 < 90 ? Math.sin((b1 / 90) * Math.PI) : 0;
    return {
      offsetX: 0,
      offsetY: 0,
      zLift,
      scaleX: 1,
      scaleY: 1,
      bevelScaleX: 1 + bevelComp,
      bevelScaleY: 1 - bevelComp,
      cheekGlint,
      cosFlip: 1,
      sinFlip: 0,
      flipAxis: cube.flipAxis,
      angleDeg: targetAngleDeg + recoilSign * 2.4 * Math.sin(Math.PI * u),
      face: finalFace,
      shadowShift: zLift * 0.28,
      shadowAlpha: clamp(1 - hop * 0.14, 0.86, 1),
      settled: false,
    };
  }

  const b2 = b1 - cube.bounce1Ms;
  const u = clamp(b2 / Math.max(1, cube.bounce2Ms), 0, 1);
  const hop = 4 * u * (1 - u);
  const zLift = hop * 0.045 * cubeSize;
  const bevelComp2 = b2 < 24 ? Math.sin((b2 / 24) * Math.PI) * 0.012 : 0;
  const cheekGlint2 = b2 < 60 ? Math.sin((b2 / 60) * Math.PI) * 0.5 : 0;
  return {
    offsetX: 0,
    offsetY: 0,
    zLift,
    scaleX: 1,
    scaleY: 1,
    bevelScaleX: 1 + bevelComp2,
    bevelScaleY: 1 - bevelComp2,
    cheekGlint: cheekGlint2,
    cosFlip: 1,
    sinFlip: 0,
    flipAxis: cube.flipAxis,
    angleDeg: targetAngleDeg - recoilSign * 0.8 * Math.sin(Math.PI * u),
    face: finalFace,
    shadowShift: zLift * 0.28,
    shadowAlpha: clamp(1 - hop * 0.05, 0.95, 1),
    settled: false,
  };
}

// Compute 2-tier DPR<=2 offscreen atlas dimensions strictly enforcing:
//   atlasVramBytes <= 2.0 MiB AND totalCanvasVramBytes <= 8.0 MiB (CD-WF3-10).
export function computeAtlasPlan(layout) {
  const dpr = getEffectiveDpr(layout.dpr);
  const stageW = Math.max(layout.outerPx, Number(layout.width) || layout.outerPx);
  const stageH = Math.max(layout.outerPx, Number(layout.height) || layout.outerPx);
  const isFullStage = stageW > layout.outerPx + 1 || stageH > layout.outerPx + 1;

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

  // W3-S4-03 / W3-S2-08 / W3-S5-04 / W3-S2-05: Bounded pre-baked quartz wall + weathered cedar grain atlas
  // (4x3x4px quartz columns = 48x32 + 80x32 cedar plank/end-grain strip = 128x32 = 16,384 B <= 16 KiB)
  const wallStripColW = 4;
  const quartzStripW = 4 * 3 * wallStripColW;
  const cedarGrainX = quartzStripW;
  const cedarGrainW = 80;
  const cedarPlankCount = 4;
  const cedarPlankH = 6;
  const cedarEndGrainY = cedarPlankCount * cedarPlankH;
  const cedarEndGrainH = 8;
  const wallStripW = quartzStripW + cedarGrainW;
  const wallStripH = cedarEndGrainY + cedarEndGrainH;
  const wallStripBytes = wallStripW * wallStripH * 4;

  const atlasVramBytes = cubeAtlasBytes + activeGlyphBytes + assayGlyphBytes + wallStripBytes;

  let mainW;
  let mainH;
  let mainScaleX;
  let mainScaleY;
  if (!isFullStage) {
    mainW = Math.max(1, Math.round(layout.outerPx * dpr));
    mainH = mainW;
    mainScaleX = mainW / layout.outerPx;
    mainScaleY = mainH / layout.outerPx;
  } else {
    const maxMainBytes = Math.max(
      256 * 256 * 4,
      RENDER_BUDGETS.maxTotalCanvasVramBytes - atlasVramBytes - 1600 * 1024,
    );
    const desiredBytes = Math.round(stageW * dpr) * Math.round(stageH * dpr) * 4;
    const effScale = desiredBytes > maxMainBytes
      ? Math.min(dpr, Math.sqrt(maxMainBytes / (stageW * stageH * 4)))
      : dpr;
    mainW = Math.max(1, Math.round(stageW * effScale));
    mainH = Math.max(1, Math.round(stageH * effScale));
    mainScaleX = mainW / stageW;
    mainScaleY = mainH / stageH;
  }
  const mainPx = mainW;
  const mainVramBytes = mainW * mainH * 4;

  // Size trayBaseCanvas cleanly within remaining 8.0 MiB budget preserving aspect ratio
  const remainingForTray = Math.max(
    64 * 64 * 4,
    RENDER_BUDGETS.maxTotalCanvasVramBytes - mainVramBytes - atlasVramBytes,
  );
  let trayBaseW;
  let trayBaseH;
  if (!isFullStage) {
    const maxTrayPx = Math.floor(Math.sqrt(remainingForTray / 4));
    trayBaseW = Math.max(64, Math.min(mainW, maxTrayPx));
    trayBaseH = trayBaseW;
  } else {
    const trayScale = Math.min(mainScaleX, Math.sqrt(remainingForTray / (stageW * stageH * 4)));
    trayBaseW = Math.max(64, Math.floor(stageW * trayScale));
    trayBaseH = Math.max(64, Math.floor(stageH * trayScale));
  }
  const trayBasePx = trayBaseW;
  const trayBaseDpr = trayBaseW / stageW;
  const trayBaseDprY = trayBaseH / stageH;
  const trayBaseVramBytes = trayBaseW * trayBaseH * 4;

  const totalCanvasVramBytes = mainVramBytes + trayBaseVramBytes + atlasVramBytes;

  return Object.freeze({
    dpr,
    mainPx,
    mainW,
    mainH,
    mainScaleX,
    mainScaleY,
    trayBasePx,
    trayBaseW,
    trayBaseH,
    trayBaseDpr,
    trayBaseDprY,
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
    wallStripColW,
    wallStripW,
    wallStripH,
    wallStripBytes,
    cedarGrainX,
    cedarGrainW,
    cedarPlankCount,
    cedarPlankH,
    cedarEndGrainY,
    cedarEndGrainH,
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

const INCLUSION_PATTERNS = Object.freeze([
  [[-0.42, -0.39, -0.39, -0.44], [0.39, 0.41, 0.44, 0.38]],
  [[-0.44, 0.38, -0.39, 0.43], [0.40, -0.43, 0.44, -0.39]],
  [[-0.43, -0.38, -0.38, -0.44], [0.38, 0.44, 0.44, 0.39]],
  [[0.42, -0.38, 0.38, -0.44], [-0.40, 0.43, -0.44, 0.39]],
]);

function appendInclusionSegments(ctx, cx, cy, size, thetaRad, variantId) {
  const segs = INCLUSION_PATTERNS[variantId & 3];
  const rotQ = (variantId >> 2) & 3;
  const flip = (variantId >> 4) & 1 ? -1 : 1;
  const baseAngle = thetaRad + rotQ * (Math.PI * 0.5);
  const cos = Math.cos(baseAngle);
  const sin = Math.sin(baseAngle);
  const rInner = size * 0.39;
  const rOuter = size * 0.455;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const x0 = Math.sign(s[0]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[0]) * size)) * flip;
    const y0 = Math.sign(s[1]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[1]) * size));
    const x1 = Math.sign(s[2]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[2]) * size)) * flip;
    const y1 = Math.sign(s[3]) * Math.max(rInner, Math.min(rOuter, Math.abs(s[3]) * size));
    ctx.moveTo(cx + x0 * cos - y0 * sin, cy + x0 * sin + y0 * cos);
    ctx.lineTo(cx + x1 * cos - y1 * sin, cy + x1 * sin + y1 * cos);
  }
}

// Pure outer-rim quartz inclusion hairlines rotated WITH cube polygon (0% inside 72% safe zone, CD-WF3-06).
export function drawInclusionOverlay(ctx, cx, cy, size, thetaRad, variantId, isDimmed = false) {
  if (isDimmed || size < 24) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = Math.max(0.75, size * 0.012);
  ctx.beginPath();
  appendInclusionSegments(ctx, cx, cy, size, thetaRad, variantId);
  ctx.stroke();
  ctx.restore();
}

function drawBatchedInclusions(ctx, items, thetaRad) {
  if (!items || !items.length) return;
  let sumSize = 0;
  let count = 0;
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (!it.isDimmed && it.size >= 24) {
      sumSize += it.size;
      count++;
    }
  }
  if (!count) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = Math.max(0.75, (sumSize / count) * 0.012);
  ctx.beginPath();
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (!it.isDimmed && it.size >= 24) {
      appendInclusionSegments(ctx, it.cx, it.cy, it.size, thetaRad, it.variantId);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function satConvexPenetration(polyA, polyB) {
  let minOverlap = Infinity;
  let maxSeparation = -Infinity;
  const testAxes = (poly) => {
    for (let i = 0; i < poly.length; i++) {
      const p0 = poly[i];
      const p1 = poly[(i + 1) % poly.length];
      const ex = p1.x - p0.x;
      const ey = p1.y - p0.y;
      const len = Math.hypot(ex, ey);
      if (len < 1e-9) continue;
      const ax = ey / len;
      const ay = -ex / len;
      let minA = Infinity;
      let maxA = -Infinity;
      for (let k = 0; k < polyA.length; k++) {
        const d = polyA[k].x * ax + polyA[k].y * ay;
        if (d < minA) minA = d;
        if (d > maxA) maxA = d;
      }
      let minB = Infinity;
      let maxB = -Infinity;
      for (let k = 0; k < polyB.length; k++) {
        const d = polyB[k].x * ax + polyB[k].y * ay;
        if (d < minB) minB = d;
        if (d > maxB) maxB = d;
      }
      const sep = Math.max(minA - maxB, minB - maxA);
      if (sep > maxSeparation) maxSeparation = sep;
      if (sep >= 0) return true;
      const ov = -sep;
      if (ov < minOverlap) minOverlap = ov;
    }
    return false;
  };
  if (testAxes(polyA) || testAxes(polyB)) {
    return { separated: true, gapPx: Math.max(0, maxSeparation), penetrationPx: 0 };
  }
  return { separated: false, gapPx: -minOverlap, penetrationPx: minOverlap };
}

// Pure geometric verifier proving 0px outer clip & 0px cube-on-cube overlap at any rotation angle thetaRad
// in BOTH flat lattice space AND actual 2.5D projected screen-space octagons (W3-S4-02).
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
      const verts = octagonVertices(rx, ry, scaledS, thetaRad, layout.outerCut ?? MICRO_ANATOMY.chamferRatio);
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

  // Verify actual 2.5D projected top-face octagons against every distinct stone and inner cavity edges
  const rotTransform = Math.abs(thetaRad) > 1e-5 ? { thetaRad, gridScale: s } : null;
  const projCells = projectCellRects25D(layout, 0, rotTransform);
  const m = compute25DStageMetrics(layout);
  const cavity = [
    project25DPoint(layout.bezelPx, layout.bezelPx, layout, m.cubeTopZ, m),
    project25DPoint(layout.outerPx - layout.bezelPx, layout.bezelPx, layout, m.cubeTopZ, m),
    project25DPoint(layout.outerPx - layout.bezelPx, layout.outerPx - layout.bezelPx, layout, m.cubeTopZ, m),
    project25DPoint(layout.bezelPx, layout.outerPx - layout.bezelPx, layout, m.cubeTopZ, m),
  ];

  let projectedOverlapPairs = 0;
  let maxProjectedPenetrationPx = 0;
  let minProjectedGapPx = Infinity;
  let maxProjectedOuterClipPx = 0;

  for (let i = 0; i < projCells.length; i++) {
    const polyA = projCells[i].topPoly;
    for (let v = 0; v < polyA.length; v++) {
      const pt = polyA[v];
      for (let e = 0; e < 4; e++) {
        const a = cavity[e];
        const b = cavity[(e + 1) % 4];
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const len = Math.hypot(ex, ey) || 1;
        // Signed inward distance for clockwise cavity in Y-down space
        const distIn = (ex * (pt.y - a.y) - ey * (pt.x - a.x)) / len;
        if (distIn < -1e-4) {
          maxProjectedOuterClipPx = Math.max(maxProjectedOuterClipPx, -distIn);
        }
      }
    }
    for (let j = i + 1; j < projCells.length; j++) {
      const res = satConvexPenetration(polyA, projCells[j].topPoly);
      if (!res.separated && res.penetrationPx > 1e-4) {
        projectedOverlapPairs++;
        if (res.penetrationPx > maxProjectedPenetrationPx) {
          maxProjectedPenetrationPx = res.penetrationPx;
        }
      }
      if (res.gapPx < minProjectedGapPx) minProjectedGapPx = res.gapPx;
    }
  }

  return {
    thetaRad,
    scale: s,
    scaledCubeSize: scaledS,
    maxOuterClipPx: +maxOuterClipPx.toFixed(4),
    minAdjacentGapPx: +minAdjacentGapPx.toFixed(4),
    overlapPx: minAdjacentGapPx < 0 ? +(-minAdjacentGapPx).toFixed(4) : 0,
    projectedOverlapPairs,
    maxProjectedPenetrationPx: +maxProjectedPenetrationPx.toFixed(4),
    minProjectedGapPx: +minProjectedGapPx.toFixed(4),
    maxProjectedOuterClipPx: +maxProjectedOuterClipPx.toFixed(4),
    ok:
      maxOuterClipPx <= 0.01 &&
      minAdjacentGapPx > 0 &&
      projectedOverlapPairs === 0 &&
      maxProjectedOuterClipPx <= 0.01,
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

function rotateBoxCentered2D(box, deg) {
  const rad = ((Number(deg) || 0) * Math.PI) / 180;
  if (Math.abs(rad) < 1e-6) return { ...box };
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  const pts = [
    [box.minX, box.minY],
    [box.maxX, box.minY],
    [box.maxX, box.maxY],
    [box.minX, box.maxY],
  ];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    const rx = x * cs - y * sn;
    const ry = x * sn + y * cs;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
  }
  return { minX, maxX, minY, maxY };
}

function boxesOverlapCentered2D(a, b, eps = 0) {
  return a.minX < b.maxX + eps && a.maxX > b.minX - eps && a.minY < b.maxY + eps && a.maxY > b.minY - eps;
}

function triOverlapsBoxCentered2D(pts, box, pad = 0) {
  const b = { minX: box.minX - pad, maxX: box.maxX + pad, minY: box.minY - pad, maxY: box.maxY + pad };
  let tMinX = Infinity, tMaxX = -Infinity, tMinY = Infinity, tMaxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < tMinX) tMinX = x;
    if (x > tMaxX) tMaxX = x;
    if (y < tMinY) tMinY = y;
    if (y > tMaxY) tMaxY = y;
  }
  if (tMaxX <= b.minX || tMinX >= b.maxX || tMaxY <= b.minY || tMinY >= b.maxY) return false;
  const bPts = [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.maxX, b.maxY],
    [b.minX, b.maxY],
  ];
  for (let i = 0; i < 3; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % 3];
    const nx = -(y2 - y1);
    const ny = x2 - x1;
    let pMin = Infinity, pMax = -Infinity, qMin = Infinity, qMax = -Infinity;
    for (const [x, y] of pts) { const d = x * nx + y * ny; if (d < pMin) pMin = d; if (d > pMax) pMax = d; }
    for (const [x, y] of bPts) { const d = x * nx + y * ny; if (d < qMin) qMin = d; if (d > qMax) qMax = d; }
    if (pMax <= qMin || qMax <= pMin) return false;
  }
  return true;
}

function compute25DVeinPillDims(S, isAssay, veinMarker) {
  const compactAssay = isAssay && S < MICRO_ANATOMY.compactAssayMaxCubePx;
  const strad = compactAssay ? MICRO_ANATOMY.assayCompactPillStraddlePx : 0;
  if (!veinMarker.active) return { width: 0, height: 0, strad };
  if (compactAssay) {
    const vp = MICRO_ANATOMY.assayCompactVeinPill;
    // Preserve byte-exact 12px height at <=46px (44.8px docked 5x5) while keeping 47..55.99px
    // 11px tall so rotated 180-deg orientation bars stay strictly clear of the badge and inside assay-ink band.
    const height = S > 46 ? 11 : vp.height;
    return { width: vp.width, height, strad };
  }
  if (veinMarker.compact) {
    const width = MICRO_ANATOMY.activeVeinPillMinWidth;
    const height = isAssay
      ? 12
      : S < MICRO_ANATOMY.compactAssayMaxCubePx
        ? Math.max(11, Math.min(MICRO_ANATOMY.activeVeinPillMinHeight, Math.floor(S * 0.27)))
        : MICRO_ANATOMY.activeVeinPillMinHeight;
    return { width, height, strad: 0 };
  }
  const width = veinMarker.isBridge
    ? Math.min(Math.round(S * 0.62), Math.max(46, Math.round(S * 0.54)))
    : Math.max(32, Math.round(S * 0.36));
  const height = S < 80 ? 14 : (veinMarker.isBridge ? 14 : 15);
  return { width, height, strad: 0 };
}

// W6-S4-04 (W6-S2-04, W6-S3-07): Single tray-uniform projected cube metric for Vein badge format
// resolution across all foreshortened 2.5D rows and 0/90/180/270-degree rotations.
export function resolveTrayVeinBadgeCubePx(layout) {
  if (!layout) return 72;
  const base = Number(layout.cubeSize) || 72;
  const minProj = Number(layout.projectedMinCubePx);
  return Number.isFinite(minProj) && minProj > 0 ? Math.min(base, minProj) : base;
}

// W3-S2-06 & W3-S1-03: Single-source 2.5D Canvas orientation base-line sizing by projected output & DPR.
// Snaps to device pixels for a >= 7:1 unblended core, suppresses micro-deboss strictly below 68px,
// and keeps the full rotated bar strictly clear of glyphs, ◇3/◇2 vein pills, and step badges across all 4 rotations.
export function compute25DUnderlineLayout(baseDim, opts = {}) {
  const S = Math.max(16, Number(baseDim) || 44.8);
  const drawH = Math.max(S, Number(opts.drawH) || S);
  const isAssay = Boolean(opts.isAssay);
  const dpr = Math.max(1, Number(opts.dpr) || 1);
  const veinBadgeS = Number.isFinite(Number(opts.veinBadgeCubeSize)) && Number(opts.veinBadgeCubeSize) > 0
    ? Number(opts.veinBadgeCubeSize)
    : S;
  const microDeboss = !isAssay && opts.microDeboss !== false && S >= KINEMATICS.microDebossMinCubePx;
  const compactAssay = isAssay && S < MICRO_ANATOMY.compactAssayMaxCubePx;
  const minCssBarH = Math.max(2.6, 3.0 / dpr);
  const rawH = Math.max(minCssBarH, S * (isAssay ? 0.058 : 0.056));
  const h = Math.max(2.5, Math.round(rawH * dpr) / dpr);
  const w = Math.max(6, Math.round(S * (isAssay ? 0.25 : 0.27) * dpr) / dpr);
  const targetCenterY = S * (isAssay ? (S >= 60 ? 0.295 : S >= 47 ? 0.282 : 0.205) : 0.212);
  let y = Math.round((targetCenterY - h * 0.5) * dpr) / dpr;

  const hasVein = opts.hasVein !== false;
  if (hasVein) {
    const veinMarker = resolveVeinBridgeMarker({
      ruleset: opts.ruleset || 'quartz',
      hasVein: true,
      isBridge: Boolean(opts.isBridge),
      cubeSize: veinBadgeS,
      isAssay,
    });
    const vpDims = compute25DVeinPillDims(S, isAssay, veinMarker);
    if (vpDims.height > 0) {
      const clearGap = Math.max(0.5, 1 / dpr);
      const veinClearY = drawH * 0.5 + vpDims.strad - vpDims.height;
      const maxBot = Math.floor((veinClearY - clearGap) * dpr) / dpr;
      if (y + h > maxBot) {
        y = Math.floor((maxBot - h) * dpr) / dpr;
      }
    }
  }

  const x = Math.round((-w * 0.5) * dpr) / dpr;
  const halfCap = S * (isAssay ? (compactAssay ? 0.137 : 0.144) : 0.202);
  const glyphLift = Math.min(-S * (isAssay ? 0.020 : 0.026), y - halfCap - 0.8);
  return { x, y, w, h, glyphLift, microDeboss };
}

export function computeCubeMicroAnatomy(cubeSize, opts = {}) {
  const S = Math.max(24, Number(cubeSize) || 58);
  const veinBadgeS = Number.isFinite(Number(opts.veinBadgeCubeSize)) && Number(opts.veinBadgeCubeSize) > 0
    ? Math.max(24, Number(opts.veinBadgeCubeSize))
    : S;
  const drawW = Math.max(S, Number(opts.drawW) || S);
  const drawH = Math.max(S, Number(opts.drawH) || S);
  const dpr = Math.max(1, Number(opts.dpr) || 1);
  const isAssay = Boolean(opts.isAssay);
  const isQu = Boolean(opts.isQu);
  const hasVein = Boolean(opts.hasVein);
  const isBridge = Boolean(opts.isBridge);
  const stepNum = opts.stepNum != null ? Number(opts.stepNum) : null;
  const stepTotal = opts.stepTotal != null ? Number(opts.stepTotal) : 0;
  const dividerPx = Number.isFinite(opts.dividerPx) ? opts.dividerPx : S < 70 ? 4 : 6;
  const compactAssay = isAssay && S < MICRO_ANATOMY.compactAssayMaxCubePx;
  const showUnderline = Boolean(opts.showUnderline) && !isQu;
  const glyphAngleDeg = Number(opts.glyphAngleDeg) || 0;

  const underline = compute25DUnderlineLayout(S, {
    isAssay,
    dpr,
    drawH,
    hasVein: hasVein && opts.ruleset !== 'classic',
    isBridge,
    ruleset: opts.ruleset,
    microDeboss: opts.microDeboss,
    veinBadgeCubeSize: veinBadgeS,
  });

  let glyphW;
  let glyphH;
  let glyphCx = drawW * 0.5;
  let glyphCy = drawH * 0.5;
  if (isQu) {
    const qSpec = isAssay ? MICRO_ANATOMY.quAssayCompact : MICRO_ANATOMY.quActive;
    glyphH = S * qSpec.qScale;
    glyphW = S * (qSpec.qScale * 0.62 + qSpec.uScale * 0.56);
    glyphCx = drawW * 0.5 + S * qSpec.offsetX;
    glyphCy = drawH * 0.5 + S * qSpec.offsetY;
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

  const pillStraddlePx = compactAssay ? MICRO_ANATOMY.assayCompactPillStraddlePx : 0;
  const veinMarker = resolveVeinBridgeMarker({
    ruleset: opts.ruleset,
    hasVein,
    isBridge,
    cubeSize: veinBadgeS,
    isAssay,
  });
  let veinPill = null;
  if (veinMarker.active) {
    const vpDims = compute25DVeinPillDims(S, isAssay, veinMarker);
    const x = drawW + vpDims.strad - vpDims.width;
    const y = -vpDims.strad;
    veinPill = {
      x,
      y,
      width: vpDims.width,
      height: vpDims.height,
      right: x + vpDims.width,
      bottom: y + vpDims.height,
      straddlePx: vpDims.strad,
      label: veinMarker.label,
      compact: veinMarker.compact,
      isBridge: veinMarker.isBridge,
      multiplier: veinMarker.multiplier,
    };
  }

  let stepPill = null;
  if (isAssay && stepNum != null) {
    if (compactAssay) {
      const sp = MICRO_ANATOMY.assayCompactStepPill;
      const x = -pillStraddlePx;
      const y = drawH + pillStraddlePx - sp.height;
      stepPill = {
        x, y, width: sp.width, height: sp.height,
        right: x + sp.width, bottom: y + sp.height,
        straddlePx: pillStraddlePx, label: String(stepNum),
      };
    } else {
      const sp = MICRO_ANATOMY.assayLargeStepPill;
      stepPill = {
        x: 0, y: drawH - sp.height, width: sp.width, height: sp.height,
        right: sp.width, bottom: drawH, straddlePx: 0, label: String(stepNum),
      };
    }
  }

  // Centered-coordinate exclusion boxes (actual rotated glyph + full underline + veinPill)
  const glyphBoxCentered = rotateBoxCentered2D(
    {
      minX: glyphBox.x - drawW * 0.5,
      maxX: glyphBox.right - drawW * 0.5,
      minY: glyphBox.y - drawH * 0.5 + (showUnderline ? underline.glyphLift : 0),
      maxY: glyphBox.bottom - drawH * 0.5 + (showUnderline ? underline.glyphLift : 0),
    },
    glyphAngleDeg,
  );
  const ulRawCentered = { minX: underline.x, maxX: underline.x + underline.w, minY: underline.y, maxY: underline.y + underline.h };
  const underlineRotBox = rotateBoxCentered2D(ulRawCentered, glyphAngleDeg);
  const veinBoxCentered = veinPill
    ? { minX: veinPill.x - drawW * 0.5, maxX: veinPill.right - drawW * 0.5, minY: veinPill.y - drawH * 0.5, maxY: veinPill.bottom - drawH * 0.5 }
    : null;
  const stepBoxCentered = stepPill
    ? { minX: stepPill.x - drawW * 0.5, maxX: stepPill.right - drawW * 0.5, minY: stepPill.y - drawH * 0.5, maxY: stepPill.bottom - drawH * 0.5 }
    : null;

  const underlineOverlap = Boolean(
    showUnderline && (
      (veinBoxCentered && boxesOverlapCentered2D(underlineRotBox, veinBoxCentered, 0)) ||
      (stepBoxCentered && boxesOverlapCentered2D(underlineRotBox, stepBoxCentered, 0))
    ),
  );

  // W3-S1-03: Shared clip/glyph/underline-safe directional step caret solver
  let stepCaret = null;
  const isEndStep = stepTotal > 1 && stepNum === stepTotal;
  const dir = opts.stepOutDir;
  if (stepPill && !isEndStep && dir && Number.isFinite(dir.ux) && Number.isFinite(dir.uy)) {
    const ux = dir.ux;
    const uy = dir.uy;
    const perpX = -uy;
    const perpY = ux;
    const spW = stepPill.width;
    const spH = stepPill.height;
    const strad = stepPill.straddlePx;
    const clip = {
      minX: -drawW * 0.5 - strad,
      maxX: drawW * 0.5 + strad,
      minY: -drawH * 0.5 - strad,
      maxY: drawH * 0.5 + strad,
    };
    const haloLw = Math.max(1, 1.2);
    const haloPad = haloLw * 0.5 + 0.15;
    const basePx = stepPill.x - drawW * 0.5;
    const basePy = stepPill.y - drawH * 0.5;
    const isCircle = stepNum === 1;
    const edgeR = isCircle
      ? Math.min(spW, spH) * 0.5
      : Math.min(
          Math.abs(ux) > 1e-6 ? (spW * 0.5) / Math.abs(ux) : Infinity,
          Math.abs(uy) > 1e-6 ? (spH * 0.5) / Math.abs(uy) : Infinity,
        );
    const baseR = Math.max(0, edgeR - 0.8);
    const desiredOut = Math.max(3.4, Math.min(5.5, Math.min(spW, spH) * 0.36));
    const minExternalOut = 2.5;
    const desiredWing = Math.min(spW, spH) * 0.26;
    const exclusions = [glyphBoxCentered];
    if (showUnderline) exclusions.push(underlineRotBox);
    if (veinBoxCentered) exclusions.push(veinBoxCentered);

    // On wide cubes (>=56px), allow gentle inward badge shift within free slack so S/W/SW fit external carets inside clip
    const shifts = compactAssay
      ? [[0, 0]]
      : [
          [0, 0],
          [ux < -0.1 ? 5.0 : 0, uy > 0.1 ? -5.0 : 0],
          [ux < -0.1 ? 3.5 : 0, uy > 0.1 ? -3.5 : 0],
        ];
    let bestExt = null;
    for (let si = 0; si < shifts.length; si++) {
      const [shX, shY] = shifts[si];
      const bpx = basePx + shX;
      const bpy = basePy + shY;
      const bBox = { minX: bpx, maxX: bpx + spW, minY: bpy, maxY: bpy + spH };
      if (shX !== 0 || shY !== 0) {
        let hits = false;
        for (let k = 0; k < exclusions.length; k++) {
          if (boxesOverlapCentered2D(bBox, exclusions[k], 1.0)) { hits = true; break; }
        }
        if (hits) continue;
      }
      const pcx = bpx + spW * 0.5;
      const pcy = bpy + spH * 0.5;
      const testExt = (tipOut, wing, tOff) => {
        const ox = pcx + perpX * tOff;
        const oy = pcy + perpY * tOff;
        const tipR = edgeR + tipOut;
        const pts = [
          [ox + ux * tipR, oy + uy * tipR],
          [ox + ux * baseR + perpX * wing, oy + uy * baseR + perpY * wing],
          [ox + ux * baseR - perpX * wing, oy + uy * baseR - perpY * wing],
        ];
        for (const [vx, vy] of pts) {
          if (vx - haloPad < clip.minX || vx + haloPad > clip.maxX || vy - haloPad < clip.minY || vy + haloPad > clip.maxY) {
            return null;
          }
        }
        for (let k = 0; k < exclusions.length; k++) {
          if (triOverlapsBoxCentered2D(pts, exclusions[k], haloPad)) return null;
        }
        return {
          mode: 'external',
          tipX: pts[0][0], tipY: pts[0][1],
          baseLX: pts[1][0], baseLY: pts[1][1],
          baseRX: pts[2][0], baseRY: pts[2][1],
          haloLw, tipOut,
          badgeOffsetX: shX, badgeOffsetY: shY,
          labelShiftX: 0, labelShiftY: 0,
          glyphOverlap: false, underlineOverlap: false,
        };
      };
      for (const tOff of [0, -1.5, 1.5, -3.0, 3.0]) {
        let lo = 0, hi = desiredOut, found = null;
        for (let it = 0; it < 10; it++) {
          const mid = (lo + hi) * 0.5;
          const w = Math.min(desiredWing, Math.max(1.8, mid * 0.72));
          const c = testExt(mid, w, tOff);
          if (c) { found = c; lo = mid; } else { hi = mid; }
        }
        if (found && (!bestExt || found.tipOut > bestExt.tipOut)) bestExt = found;
      }
      if (bestExt && bestExt.tipOut >= desiredOut * 0.9) break;
    }

    if (bestExt && bestExt.tipOut >= minExternalOut) {
      stepCaret = bestExt;
    } else {
      // Redirect pointer cleanly within the badge perimeter so clip, glyph, underline & number stay intact
      const pcx = basePx + spW * 0.5;
      const pcy = basePy + spH * 0.5;
      const tipIn = Math.max(2.6, edgeR - 1.0);
      const baseIn = Math.max(1.0, tipIn - 2.4);
      const wingIn = 2.0;
      stepCaret = {
        mode: 'in_badge',
        tipX: pcx + ux * tipIn, tipY: pcy + uy * tipIn,
        baseLX: pcx + ux * baseIn + perpX * wingIn, baseLY: pcy + uy * baseIn + perpY * wingIn,
        baseRX: pcx + ux * baseIn - perpX * wingIn, baseRY: pcy + uy * baseIn - perpY * wingIn,
        haloLw: 0, tipOut: 0,
        badgeOffsetX: 0, badgeOffsetY: 0,
        labelShiftX: -ux * 1.4, labelShiftY: -uy * 1.4,
        glyphOverlap: false, underlineOverlap: false,
      };
    }
  }

  const axisGapPx = dividerPx - 2 * pillStraddlePx;
  const diagonalNeighborPillGapPx = axisGapPx >= 0 ? +(axisGapPx * Math.SQRT2).toFixed(3) : +axisGapPx.toFixed(3);
  const focusRingGapPx = +(dividerPx - 2 - pillStraddlePx).toFixed(3);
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
    underline,
    underlineRotBox,
    underlineOverlap,
    stepCaret,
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

// Pure 2D segment intersection for Assay Review halo-gapped X-crossings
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

// ── Polygon & Quad Drawing Helpers ───────────────────────────────────────────
function fillQuad(ctx, p0, p1, p2, p3, fillStyle) {
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
  ctx.fill();
}

function makeLinearGrad(ctx, x0, y0, x1, y1, stops, fallback) {
  if (typeof ctx.createLinearGradient !== 'function') return fallback;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
  return g;
}

function makeRadialGrad(ctx, x0, y0, r0, x1, y1, r1, stops, fallback) {
  if (typeof ctx.createRadialGradient !== 'function') return fallback;
  const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
  return g;
}

function traceEllipseSafe(ctx, cx, cy, rx, ry, rot = 0) {
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), rot, 0, Math.PI * 2);
  } else {
    ctx.arc(cx, cy, Math.max(0.5, Math.min(rx, ry)), 0, Math.PI * 2);
  }
}

function strokeQuad(ctx, p0, p1, p2, p3, strokeStyle, lineWidth = 1) {
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
  ctx.stroke();
}

function projectRectQuad(x0, y0, x1, y1, layout, zLift, m) {
  return [
    project25DPoint(x0, y0, layout, zLift, m),
    project25DPoint(x1, y0, layout, zLift, m),
    project25DPoint(x1, y1, layout, zLift, m),
    project25DPoint(x0, y1, layout, zLift, m),
  ];
}

// ── Z-Layer 2: Under-Face Conduits Strictly in Dark #231B15 Pockets ──────────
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
  const color = opts.color || SEMANTIC_CHANNELS.thermalTeal.seam;
  const frac = opts.progress != null ? opts.progress : 1;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Pass 1: translucent halo (ZERO ctx.shadowBlur — CD-WF3-02)
  ctx.globalAlpha = SEMANTIC_CHANNELS.thermalTeal.seamHaloAlpha * alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = SEMANTIC_CHANNELS.thermalTeal.seamHaloWidthPx * scale;
  strokePolyline(ctx, pts, frac);

  // Pass 2: luminous core
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = SEMANTIC_CHANNELS.thermalTeal.seamCoreWidthPx * scale;
  strokePolyline(ctx, pts, frac);

  // Pass 3: 3x Twin-Vein Bridge adds crisp 2px #FFFFFF double-rail inner core
  if (isBridge) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = SEMANTIC_CHANNELS.thermalTeal.bridgeCore;
    ctx.lineWidth = SEMANTIC_CHANNELS.thermalTeal.bridgeCoreWidthPx * scale;
    strokePolyline(ctx, pts, frac);
  }
  ctx.restore();
}

function rayPolyDist(poly, cx, cy, ux, uy) {
  if (!Array.isArray(poly) || poly.length < 3) return null;
  let bestT = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denom = ux * ey - uy * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const rx = a.x - cx;
    const ry = a.y - cy;
    const t = (rx * ey - ry * ex) / denom;
    const u = (rx * uy - ry * ux) / denom;
    if (t > 1e-4 && u >= -1e-4 && u <= 1 + 1e-4 && t < bestT) {
      bestT = t;
    }
  }
  return Number.isFinite(bestT) ? bestT : null;
}

function shiftScalePoly(poly, cx, cy, dx, dy, sx = 1, sy = 1) {
  const out = new Array(poly.length);
  for (let i = 0; i < poly.length; i++) {
    out[i] = {
      x: cx + dx + (poly[i].x - cx) * sx,
      y: cy + dy + (poly[i].y - cy) * sy,
    };
  }
  return out;
}

function tracePolyScaled(ctx, poly, cx, cy, scale = 1) {
  const pts = scale === 1 ? poly : shiftScalePoly(poly, cx, cy, 0, 0, scale, scale);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  return pts;
}

export function computePathEdgeTicks(path, drawnPos, thetaRad = 0) {
  if (!Array.isArray(path) || path.length < 2 || !drawnPos) return [];
  const cos = Math.cos(thetaRad), sin = Math.sin(thetaRad), cut = MICRO_ANATOMY.chamferRatio;
  const edgeDist = (p, ux, uy) => {
    if (Array.isArray(p.topPoly) && p.topPoly.length === 8) {
      const hit = rayPolyDist(p.topPoly, p.cubeDrawX, p.cubeDrawY, ux, uy);
      if (hit !== null) return hit;
    }
    const hw = Math.max(1, p.drawW * 0.5), hh = Math.max(1, p.drawH * 0.5);
    const lx = ux * cos + uy * sin, ly = -ux * sin + uy * cos;
    const ax = Math.abs(lx) / hw, ay = Math.abs(ly) / hh;
    return 1 / Math.max(1e-4, ax, ay, (ax + ay) / (2 - 2 * cut));
  };
  const out = [];
  for (let k = 0; k < path.length - 1; k++) {
    const a = path[k], b = path[k + 1], pa = drawnPos[a], pb = drawnPos[b];
    if (!pa || !pb) continue;
    const dx = pb.cubeDrawX - pa.cubeDrawX, dy = pb.cubeDrawY - pa.cubeDrawY;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) continue;
    const ux = dx / len, uy = dy / len;
    const dA = edgeDist(pa, ux, uy);
    const dB = edgeDist(pb, -ux, -uy);
    out.push({
      from: a, to: b, ux, uy,
      fromOuter: { x: pa.cubeDrawX + ux * dA * 0.96, y: pa.cubeDrawY + uy * dA * 0.96 },
      fromInner: { x: pa.cubeDrawX + ux * dA * 0.78, y: pa.cubeDrawY + uy * dA * 0.78 },
      toOuter: { x: pb.cubeDrawX - ux * dB * 0.96, y: pb.cubeDrawY - uy * dB * 0.96 },
      toInner: { x: pb.cubeDrawX - ux * dB * 0.78, y: pb.cubeDrawY - uy * dB * 0.78 },
      span: Math.min(pa.drawW, pa.drawH, pb.drawW, pb.drawH),
    });
  }
  return out;
}

function drawPathJoinTicksAndHead(ctx, path, drawnPos, thetaRad, opts, recordColor) {
  if (!Array.isArray(path) || !path.length) return;
  const isAssay = Boolean(opts.isAssay);
  const isBridge = Boolean(opts.isBridge);
  const col = isAssay && opts.isSpecimen ? ON_QUARTZ_SIGNALS.specimenOuterBevelPulse : ON_QUARTZ_SIGNALS.activeHeadCollar;
  const ticks = computePathEdgeTicks(path, drawnPos, thetaRad);
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  if (ticks.length) {
    for (let k = 0; k < ticks.length; k++) {
      const t = ticks[k], px = -t.uy, py = t.ux;
      const bw = Math.max(4.5, t.span * (isBridge ? 0.12 : 0.095));
      const drawEnd = (o, inn, dir) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(o.x + px * bw, o.y + py * bw);
        ctx.lineTo(o.x - px * bw, o.y - py * bw);
        ctx.lineTo(inn.x - px * bw * 0.45, inn.y - py * bw * 0.45);
        ctx.lineTo(inn.x - dir * t.ux * 1.4, inn.y - dir * t.uy * 1.4);
        ctx.lineTo(inn.x + px * bw * 0.45, inn.y + py * bw * 0.45);
        ctx.closePath();
        ctx.fill();
        if (isBridge) {
          ctx.strokeStyle = SEMANTIC_CHANNELS.thermalTeal.bridgeCore;
          ctx.lineWidth = Math.max(1.2, t.span * 0.022);
          ctx.beginPath();
          ctx.moveTo(o.x, o.y);
          ctx.lineTo(inn.x, inn.y);
          ctx.stroke();
        }
      };
      drawEnd(t.fromOuter, t.fromInner, 1);
      drawEnd(t.toOuter, t.toInner, -1);
    }
    recordColor(col);
  }
  if (!isAssay) {
    const hd = drawnPos[path[path.length - 1]];
    if (hd) {
      const minS = Math.min(hd.drawW, hd.drawH);
      ctx.strokeStyle = ON_QUARTZ_SIGNALS.activeHeadCollar;
      ctx.lineWidth = Math.max(2, minS * 0.04);
      const verts = Array.isArray(hd.topPoly) && hd.topPoly.length === 8 && Math.abs(thetaRad) >= 1e-5
        ? tracePolyScaled(ctx, hd.topPoly, hd.cubeDrawX, hd.cubeDrawY, 0.88)
        : traceScaledOctagon(ctx, hd.cubeDrawX, hd.cubeDrawY, hd.drawW * 0.88, hd.drawH * 0.88, thetaRad);
      ctx.stroke();
      ctx.fillStyle = ON_QUARTZ_SIGNALS.activeHeadCollar;
      const pr = Math.max(2, minS * 0.036);
      for (let v = 0; v < 8; v += 2) {
        const mx = (verts[v].x + verts[(v + 7) & 7].x) * 0.5;
        const my = (verts[v].y + verts[(v + 7) & 7].y) * 0.5;
        ctx.beginPath(); ctx.arc(mx, my, pr, 0, Math.PI * 2); ctx.fill();
      }
      recordColor(ON_QUARTZ_SIGNALS.activeHeadCollar);
    }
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
    ? SEMANTIC_CHANNELS.novaculiteRose.darkSurfaceAccent
    : SEMANTIC_CHANNELS.thermalTeal.seam;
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

    for (let j = 0; j < k - 1; j++) {
      const hit = segmentsCross(pts[j], pts[j + 1], p0, p1);
      if (hit) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = (dx / len) * 7 * scale;
        const uy = (dy / len) * 7 * scale;
        ctx.strokeStyle = CEDAR.well;
        ctx.lineWidth = 11 * scale;
        ctx.beginPath();
        ctx.moveTo(hit.x - ux, hit.y - uy);
        ctx.lineTo(hit.x + ux, hit.y + uy);
        ctx.stroke();
      }
    }

    drawTwoPassTealSeam(ctx, [p0, p1], {
      gridScale: scale,
      color: beamColor,
      isBridge: isBridge && !isSpecimen,
      alpha: 1,
    });
  }
  ctx.restore();
}

// ERR-02 Signal #6: Relaxed [ ] Dashed Glint Bracket in dark #231B15 pocket groove
function drawRelaxedPocketGlintBracket(ctx, cx, cy, halfW, halfH, gridScale) {
  const hw = halfW + 1.5 * gridScale;
  const hh = halfH + 1.5 * gridScale;
  const arm = Math.max(5, Math.min(halfW, halfH) * 0.42);
  ctx.save();
  ctx.strokeStyle = ON_QUARTZ_SIGNALS.relaxedGlintPocketBracket;
  ctx.lineWidth = Math.max(1.5, 2 * gridScale);
  ctx.setLineDash([4 * gridScale, 3 * gridScale]);
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy - hh + arm);
  ctx.lineTo(cx - hw, cy - hh);
  ctx.lineTo(cx - hw + arm, cy - hh);
  ctx.moveTo(cx + hw - arm, cy - hh);
  ctx.lineTo(cx + hw, cy - hh);
  ctx.lineTo(cx + hw, cy - hh + arm);
  ctx.moveTo(cx + hw, cy + hh - arm);
  ctx.lineTo(cx + hw, cy + hh);
  ctx.lineTo(cx + hw - arm, cy + hh);
  ctx.moveTo(cx - hw + arm, cy + hh);
  ctx.lineTo(cx - hw, cy + hh);
  ctx.lineTo(cx - hw, cy + hh - arm);
  ctx.stroke();
  ctx.restore();
}

// ── Z-Layer 3.5: Exhaustive 7-Signal Dark Mineral On-Quartz Overlays (ERR-02) ──
function traceScaledOctagon(ctx, cx, cy, w, h, thetaRad) {
  const s = Math.min(w, h);
  const verts = octagonVertices(0, 0, s, thetaRad, MICRO_ANATOMY.chamferRatio);
  const sx = s > 0 ? w / s : 1;
  const sy = s > 0 ? h / s : 1;
  ctx.beginPath();
  ctx.moveTo(cx + verts[0].x * sx, cy + verts[0].y * sy);
  for (let i = 1; i < verts.length; i++) {
    ctx.lineTo(cx + verts[i].x * sx, cy + verts[i].y * sy);
  }
  ctx.closePath();
  return verts.map((v) => ({ x: cx + v.x * sx, y: cy + v.y * sy }));
}

function drawOnQuartzSignals(ctx, cx, cy, drawW, drawH, thetaRad, opts, recordColor) {
  const { pose, isPairedVeinFocus, isGlintCell, isHovered, topPoly, veinGleamIntensity } = opts;
  const hasRim = Boolean(pose && pose.rimSignal);
  const gleamVal = veinGleamIntensity != null
    ? veinGleamIntensity
    : resolveCellVeinGleamIntensity({ hasVein: true, veinGleamProgress: pose ? pose.veinGleamProgress : -1 });
  const hasGleam = gleamVal > 0;
  if (!isHovered && !isPairedVeinFocus && !isGlintCell && !hasRim && !hasGleam) return;
  const minS = Math.min(drawW, drawH);
  const usePoly = Array.isArray(topPoly) && topPoly.length === 8 && Math.abs(thetaRad) >= 1e-5;
  const traceRim = (scale) => (
    usePoly
      ? tracePolyScaled(ctx, topPoly, cx, cy, scale)
      : traceScaledOctagon(ctx, cx, cy, drawW * scale, drawH * scale, thetaRad)
  );

  ctx.save();
  if (isHovered) {
    const col = ON_QUARTZ_SIGNALS.veinInnerPrismRingAlt;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.5, minS * 0.03);
    traceRim(0.94);
    ctx.stroke();
    recordColor(col);
  }

  if (isPairedVeinFocus) {
    const col = ON_QUARTZ_SIGNALS.veinInnerPrismRingAlt;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.5, minS * 0.032);
    traceRim(0.9);
    ctx.stroke();
    recordColor(col);
  }

  if (isGlintCell) {
    const col = ON_QUARTZ_SIGNALS.relaxedGlintBevelBracket;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.25, minS * 0.025);
    ctx.setLineDash([4, 3]);
    traceRim(0.94);
    ctx.stroke();
    ctx.setLineDash([]);
    recordColor(col);
  }

  if (pose && pose.rimSignal) {
    const sig = pose.rimSignal;
    ctx.globalAlpha = sig.alpha != null ? sig.alpha : 1.0;
    if (sig.kind === 'already_claimed_double') {
      const col = ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, minS * 0.03);
      traceRim(0.88);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.0, minS * 0.02);
      traceRim(0.78);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'specimen_rim') {
      const col = ON_QUARTZ_SIGNALS.specimenOuterBevelPulse;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, minS * 0.042);
      traceRim(0.93);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'too_short_rim') {
      const col = ON_QUARTZ_SIGNALS.tooShortReducedMotionRim;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, minS * 0.04);
      traceRim(0.92);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'reduced_claim_inner') {
      const col = ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, minS * 0.042);
      traceRim(0.84);
      ctx.stroke();
      recordColor(col);
    } else if (sig.kind === 'off_dict_rim') {
      const col = SEMANTIC_CHANNELS.offDictShale.seamColor;
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.75, minS * 0.036);
      traceRim(0.92);
      ctx.stroke();
      recordColor(col);
    }
  }

  if (hasGleam) {
    const gleamAlpha = gleamVal * 0.85;
    const verts = traceRim(0.96);
    ctx.globalAlpha = gleamAlpha;
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.veinInnerPrismRing;
    ctx.lineWidth = Math.max(1.5, minS * 0.035);
    ctx.beginPath();
    ctx.moveTo(verts[7].x, verts[7].y);
    ctx.lineTo(verts[0].x, verts[0].y);
    ctx.stroke();
    recordColor(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
  }
  ctx.restore();
}

// ── Z-Layer 5: Screen-Pinned Upright CornerRig Pills ─────────────────────────
function drawCornerRigPills(ctx, cx, cy, drawW, drawH, layoutCubeSize, gridScale, cornerAlpha, opts) {
  const {
    isAssay, isQu, hasVein, isBridge, stepNum, stepTotal, stepOutDir, isSpecimenPath,
    dividerPx, ruleset, dpr, showUnderline, glyphAngleDeg, highContrast, veinBadgeCubeSize,
  } = opts;
  if (!hasVein && stepNum == null) return null;

  const projectedCubePx = Math.min(layoutCubeSize, drawW, drawH);
  const micro = computeCubeMicroAnatomy(projectedCubePx, {
    ruleset,
    isAssay,
    isQu,
    hasVein,
    isBridge,
    stepNum,
    stepTotal,
    stepOutDir,
    dividerPx,
    drawW,
    drawH,
    dpr: dpr || 1,
    showUnderline: Boolean(showUnderline),
    glyphAngleDeg: glyphAngleDeg || 0,
    highContrast: Boolean(highContrast),
    veinBadgeCubeSize,
  });

  const s = gridScale || 1;
  const rx = cx - drawW * 0.5;
  const ry = cy - drawH * 0.5;
  const pillInk = highContrast ? '#FFFFFF' : SEMANTIC_CHANNELS.thermalTeal.pillInk;

  ctx.save();
  ctx.globalAlpha = cornerAlpha != null ? cornerAlpha : 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (micro.veinPill) {
    const vp = micro.veinPill;
    const strad = vp.straddlePx * s;
    const maxPw = Math.max(16, drawW + strad * 2);
    const pw = Math.min(maxPw, Math.max(16, vp.width * s));
    const ph = Math.max(11, vp.height * s);
    const px = Math.max(rx - strad, rx + drawW + strad - pw);
    const py = ry - strad;
    ctx.fillStyle = SEMANTIC_CHANNELS.thermalTeal.pillBg;
    ctx.fillRect(px, py, pw, ph);
    if (vp.isBridge) {
      // Non-color grayscale structural distinction for 3x Twin-Vein Bridge corner pills
      ctx.strokeStyle = pillInk;
      ctx.lineWidth = Math.max(1, 1.15 * s);
      ctx.strokeRect(px + 0.5, py + 0.5, Math.max(1, pw - 1), Math.max(1, ph - 1));
    }
    ctx.fillStyle = pillInk;
    const basePh = Math.max(11, vp.height);
    const baseFontPx = vp.label.length > 3 ? Math.max(7, Math.min(10, basePh * 0.62)) : Math.max(7.5, Math.min(11, basePh * 0.74));
    ctx.font = `800 ${baseFontPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    if (Math.abs(s - 1) > 1e-3) {
      ctx.save();
      ctx.translate(px + pw * 0.5, py + ph * 0.5 + 0.5);
      ctx.scale(s, s);
      ctx.fillText(vp.label, 0, 0, (pw / s) * 0.92);
      ctx.restore();
    } else {
      ctx.fillText(vp.label, px + pw * 0.5, py + ph * 0.5 + 0.5, pw * 0.92);
    }
  }

  if (micro.stepPill) {
    const sp = micro.stepPill;
    const caret = micro.stepCaret;
    const pw = Math.max(12, sp.width * s);
    const ph = Math.max(12, sp.height * s);
    const strad = sp.straddlePx * s;
    const offX = caret ? (caret.badgeOffsetX || 0) * s : 0;
    const offY = caret ? (caret.badgeOffsetY || 0) * s : 0;
    const px = rx - strad + offX;
    const py = ry + drawH + strad - ph + offY;
    const pcx = px + pw * 0.5;
    const pcy = py + ph * 0.5;
    const bg = isSpecimenPath
      ? SEMANTIC_CHANNELS.novaculiteRose.pillBg
      : SEMANTIC_CHANNELS.thermalTeal.pillBg;
    const isEndStep = stepTotal > 1 && stepNum === stepTotal;

    // W6-S4-12 & W3-S1-03: Clip/glyph/underline-safe outgoing directional caret on non-terminal Assay step badges
    if (!isEndStep && caret && caret.mode === 'external') {
      ctx.beginPath();
      ctx.moveTo(cx + caret.tipX * s, cy + caret.tipY * s);
      ctx.lineTo(cx + caret.baseLX * s, cy + caret.baseLY * s);
      ctx.lineTo(cx + caret.baseRX * s, cy + caret.baseRY * s);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = pillInk;
      ctx.lineWidth = Math.max(1, caret.haloLw * s);
      ctx.stroke();
      ctx.fillStyle = bg;
      ctx.fill();
    }

    let labelCx = pcx;
    let labelCy = pcy;
    ctx.fillStyle = bg;
    if (stepNum === 1) {
      ctx.beginPath();
      ctx.arc(pcx, pcy, Math.min(pw, ph) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (isEndStep) {
      const twoDigits = sp.label.length >= 2;
      const ew = twoDigits ? pw * 1.16 : pw * 1.08;
      const eh = ph * 1.08;
      const hw = ew * 0.5;
      const hh = eh * 0.5;
      const haloLw = Math.max(1.25, 1.5 * s);
      const epcx = Math.max(rx - strad + hw + haloLw * 0.5, pcx);
      const epcy = Math.min(ry + drawH + strad - hh - haloLw * 0.5, pcy);
      labelCx = epcx;
      labelCy = epcy;
      const cut = Math.min(hw, hh) * (twoDigits ? 0.44 : 0.55);
      ctx.beginPath();
      ctx.moveTo(epcx - hw + cut, epcy - hh);
      ctx.lineTo(epcx + hw - cut, epcy - hh);
      ctx.lineTo(epcx + hw, epcy - hh + cut);
      ctx.lineTo(epcx + hw, epcy + hh - cut);
      ctx.lineTo(epcx + hw - cut, epcy + hh);
      ctx.lineTo(epcx - hw + cut, epcy + hh);
      ctx.lineTo(epcx - hw, epcy + hh - cut);
      ctx.lineTo(epcx - hw, epcy - hh + cut);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(20, 15, 11, 0.58)';
      ctx.lineWidth = haloLw;
      ctx.stroke();
      ctx.fill();
    } else {
      ctx.fillRect(px, py, pw, ph);
    }

    if (!isEndStep && caret && caret.mode === 'in_badge') {
      ctx.beginPath();
      ctx.moveTo(cx + caret.tipX * s, cy + caret.tipY * s);
      ctx.lineTo(cx + caret.baseLX * s, cy + caret.baseLY * s);
      ctx.lineTo(cx + caret.baseRX * s, cy + caret.baseRY * s);
      ctx.closePath();
      ctx.fillStyle = pillInk;
      ctx.fill();
      labelCx += (caret.labelShiftX || 0) * s;
      labelCy += (caret.labelShiftY || 0) * s;
    }

    ctx.fillStyle = pillInk;
    const twoDigits = sp.label.length >= 2;
    const inBadgeTight = Boolean(!isEndStep && caret && caret.mode === 'in_badge');
    const fontPx = Math.max(
      6.5,
      Math.min(10.5, ph * (twoDigits ? (inBadgeTight ? 0.52 : 0.58) : (inBadgeTight ? 0.62 : 0.68))),
    );
    ctx.font = `800 ${fontPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    const maxTextW = inBadgeTight ? Math.max(6, pw - 3.6 * s) : pw * 0.90;
    ctx.fillText(sp.label, labelCx, labelCy + 0.5, maxTextW);
  }

  ctx.restore();
  return micro.veinPill || null;
}

// ── Z-Layer 5: Stationary CellSocket Concentric Dual-Ring Focus (RC-02) ──────
function drawStationaryFocusRing(ctx, rect) {
  if (!rect) return;
  const sx = Math.round(rect.x);
  const sy = Math.round(rect.y);
  const sw = Math.max(4, Math.round(rect.width));
  const sh = Math.max(4, Math.round(rect.height));
  const w = SEMANTIC_CHANNELS.neutralFocus.ringWidthPx; // 2px

  ctx.save();
  ctx.strokeStyle = SEMANTIC_CHANNELS.neutralFocus.outer; // #FFFFFF
  ctx.lineWidth = w;
  ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2);
  ctx.strokeStyle = SEMANTIC_CHANNELS.neutralFocus.inner; // #2B2A27
  ctx.lineWidth = w;
  ctx.strokeRect(sx + 1, sy + 1, Math.max(2, sw - 2), Math.max(2, sh - 2));
  ctx.restore();
}

// Unified real-world millimetre 2.5D workbench prop layout & sprite crop bounds (W3-S3-02).
// Mirrors board3d.js computeDesktopPropLayout against GRID_CONFIGS[n].physicalCubeMm (28/24 mm stones).
export function compute25DPropLayout(layout, metrics = null) {
  const m = metrics || compute25DStageMetrics(layout);
  const gridSize = layout.gridSize === 5 ? 5 : 4;
  const physicalCubeMm = GRID_CONFIGS[gridSize].physicalCubeMm;
  const pm = WORKBENCH_PROP_METRICS_MM;
  const aspect = m.stageW / Math.max(1, m.stageH);
  const allowProps = Boolean(m.isFullStage && aspect >= 1.08 && m.stageW >= 540);
  const cubeToTrayRatio = layout.cubeSize / Math.max(1, layout.outerPx);
  const yForeshorten = m.planeH / Math.max(1, m.bottomW);

  const rowAt = (t) => {
    const trayW = m.topW + (m.bottomW - m.topW) * t;
    const cubePx = trayW * cubeToTrayRatio;
    const pxPerMm = cubePx / physicalCubeMm;
    return {
      y: m.topY + m.planeH * t,
      trayW,
      trayLeftX: m.centerX - trayW * 0.5,
      trayRightX: m.centerX + trayW * 0.5,
      cubePx,
      pxPerMm,
    };
  };

  const evaluateBox = (side, trayEdgeX, bodyLeft, bodyTop, bodyW, bodyH, pxPerMm, drawSz, spriteCenterFracX, spriteCenterFracY, extraMm) => {
    const bodyRight = bodyLeft + bodyW;
    const bodyBottom = bodyTop + bodyH;
    const cx = (bodyLeft + bodyRight) * 0.5;
    const cy = (bodyTop + bodyBottom) * 0.5;
    const clearancePx = side === 'left' ? (trayEdgeX - bodyRight) : (bodyLeft - trayEdgeX);
    const visLeft = Math.max(0, bodyLeft);
    const visRight = Math.min(m.stageW, bodyRight);
    const visTop = Math.max(0, bodyTop);
    const visBottom = Math.min(m.stageH, bodyBottom);
    const visPxW = Math.max(0, visRight - visLeft);
    const visPxH = Math.max(0, visBottom - visTop);
    const visFracX = bodyW > 1e-4 ? visPxW / bodyW : 0;
    const visFracY = bodyH > 1e-4 ? visPxH / bodyH : 0;
    const cropped = bodyLeft < 0 || bodyRight > m.stageW || bodyTop < 0 || bodyBottom > m.stageH;
    const intrusive = clearancePx < 2;
    const visible = allowProps && !intrusive && visFracX >= 0.26 && visFracY >= 0.45 && visPxW >= 72 && visPxH >= 72;
    const drawX = cx - spriteCenterFracX * drawSz;
    const drawY = cy - spriteCenterFracY * drawSz;
    const snappedDrawX = Math.round(drawX);
    const snappedDrawY = Math.round(drawY);
    const snappedDrawSz = Math.round(drawSz);
    return {
      visible,
      cropped,
      intrusive,
      cx: +cx.toFixed(2),
      cy: +cy.toFixed(2),
      pxPerMm: +pxPerMm.toFixed(4),
      bodyLeft: +bodyLeft.toFixed(2),
      bodyTop: +bodyTop.toFixed(2),
      bodyRight: +bodyRight.toFixed(2),
      bodyBottom: +bodyBottom.toFixed(2),
      bodyW: +bodyW.toFixed(2),
      bodyH: +bodyH.toFixed(2),
      drawX: snappedDrawX,
      drawY: snappedDrawY,
      drawSz: snappedDrawSz,
      snapResidualPxX: +Math.abs(drawX - snappedDrawX).toFixed(3),
      snapResidualPxY: +Math.abs(drawY - snappedDrawY).toFixed(3),
      snapResidualSzPx: +Math.abs(drawSz - snappedDrawSz).toFixed(3),
      visPxW: +visPxW.toFixed(2),
      visPxH: +visPxH.toFixed(2),
      visFracX: +visFracX.toFixed(4),
      visFracY: +visFracY.toFixed(4),
      trayClearancePx: +clearancePx.toFixed(2),
      trayClearanceMm: +(clearancePx / Math.max(1e-4, pxPerMm)).toFixed(2),
      realWorldMm: extraMm,
    };
  };

  // 1) Left bench: Loose Mount Ida desk quartz sample (56 x 40.5 x 44.9 mm, distinct from ~400 mm Title outcrop)
  const rQ = rowAt(0.45);
  const qBodyW = pm.quartz.widthMm * rQ.pxPerMm;
  const qDrawSz = qBodyW / pm.quartz.spriteSolidWidthFrac;
  const qBodyH = qDrawSz * pm.quartz.spriteSolidHeightFrac;
  const qClearPx = pm.quartz.trayClearanceMm * rQ.pxPerMm;
  const quartz = evaluateBox(
    'left',
    rQ.trayLeftX,
    rQ.trayLeftX - qClearPx - qBodyW,
    rQ.y - qBodyH * 0.5,
    qBodyW,
    qBodyH,
    rQ.pxPerMm,
    qDrawSz,
    pm.quartz.spriteCenterXFrac,
    pm.quartz.spriteCenterYFrac,
    { width: pm.quartz.widthMm, depth: pm.quartz.depthMm, height: pm.quartz.heightMm },
  );

  // 2) Upper-right bench: Folding brass prospector's loupe (20 mm triplet lens, 67.2 x 41.6 mm unfolded)
  const rL = rowAt(0.14);
  const lBodyW = pm.loupe.widthMm * rL.pxPerMm;
  const lDrawSz = lBodyW / pm.loupe.spriteSolidWidthFrac;
  const lBodyH = lDrawSz * pm.loupe.spriteSolidHeightFrac;
  const lClearPx = pm.loupe.trayClearanceMm * rL.pxPerMm;
  const loupe = evaluateBox(
    'right',
    rL.trayRightX,
    rL.trayRightX + lClearPx,
    rL.y - lBodyH * 0.5,
    lBodyW,
    lBodyH,
    rL.pxPerMm,
    lDrawSz,
    pm.loupe.spriteCenterXFrac,
    pm.loupe.spriteCenterYFrac,
    { lensDiameter: pm.loupe.lensDiameterMm, width: pm.loupe.widthMm, depth: pm.loupe.depthMm, height: pm.loupe.heightMm },
  );

  // 3) Lower-right bench: 70 x 96 mm pocket field notebook & 80 x 4 mm cedar drafting pencil
  const rJ = rowAt(0.84);
  const jBodyW = pm.notebook.widthMm * rJ.pxPerMm;
  const jDrawSz = jBodyW / pm.notebook.spriteSolidWidthFrac;
  const jBodyH = jDrawSz * pm.notebook.spriteSolidHeightFrac;
  const jClearPx = pm.notebook.trayClearanceMm * rJ.pxPerMm;
  const jMinTop = loupe.bodyBottom + 6.0 * rJ.pxPerMm;
  const jBodyTop = Math.max(rJ.y - jBodyH * 0.5, jMinTop);
  const notebook = evaluateBox(
    'right',
    rJ.trayRightX,
    rJ.trayRightX + jClearPx,
    jBodyTop,
    jBodyW,
    jBodyH,
    rJ.pxPerMm,
    jDrawSz,
    pm.notebook.spriteCenterXFrac,
    pm.notebook.spriteCenterYFrac,
    {
      coverWidth: pm.notebook.coverWidthMm,
      coverLength: pm.notebook.coverLengthMm,
      pencilLength: pm.notebook.pencilLengthMm,
      pencilDiameter: pm.notebook.pencilDiameterMm,
      width: pm.notebook.widthMm,
      depth: pm.notebook.depthMm,
      height: pm.notebook.heightMm,
    },
  );
  notebook.coverW = +(pm.notebook.coverWidthMm * rJ.pxPerMm).toFixed(2);
  notebook.coverH = +(pm.notebook.coverLengthMm * rJ.pxPerMm * yForeshorten).toFixed(2);
  notebook.pencilLenPx = +(pm.notebook.pencilLengthMm * rJ.pxPerMm).toFixed(2);
  notebook.pencilDiaPx = +(pm.notebook.pencilDiameterMm * rJ.pxPerMm).toFixed(2);

  const midRow = rowAt(0.5);
  return {
    gridSize,
    physicalCubeMm,
    allowProps,
    midPxPerMm: +midRow.pxPerMm.toFixed(4),
    trayOuterMm: +(midRow.trayW / Math.max(1e-4, midRow.pxPerMm)).toFixed(2),
    loupeNotebookGapMm: +((notebook.bodyTop - loupe.bodyBottom) / Math.max(1e-4, rJ.pxPerMm)).toFixed(2),
    propsVisible: {
      quartz: quartz.visible,
      loupe: loupe.visible,
      notebook: notebook.visible,
    },
    quartz,
    loupe,
    notebook,
  };
}

// ── Sunlit / Lamp-Lit Full-Bleed Ouachita Cedar Workbench Backdrop ───────────
function drawWorkbenchBackdrop25D(ctx, layout, m, opts = {}) {
  const { stageW, stageH, isFullStage } = m;
  const rng = createRng(opts.seed ?? `bench:${stageW}x${stageH}`);

  if (isFullStage) {
    const img = opts.tableArtImage;
    if (img && (img.naturalWidth || img.width) > 0) {
      // Cover-crop cedar tabletop art seamlessly
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const sc = Math.max(stageW / iw, stageH / ih);
      const dw = iw * sc;
      const dh = ih * sc;
      ctx.drawImage(img, (stageW - dw) * 0.5, (stageH - dh) * 0.5, dw, dh);
    } else {
      // Warm procedural Arkansas cedar workbench planks (untainted on file:// & ?art=0!)
      const plankCount = 8;
      const plankH = stageH / plankCount;
      const plankTones = ['#31241B', '#2C2018', '#35271D', '#2E2219', '#33261C', '#2B1F17', '#32251B', '#2A1E16'];
      for (let p = 0; p < plankCount; p++) {
        const py = p * plankH;
        ctx.fillStyle = plankTones[p % plankTones.length];
        ctx.fillRect(0, py, stageW, plankH + 1);
        ctx.fillStyle = '#1B130E';
        ctx.fillRect(0, py + plankH - 2, stageW, 2);
        ctx.fillStyle = 'rgba(145, 116, 82, 0.08)';
        ctx.fillRect(0, py + 1, stageW, 1.5);
      }
      for (let k = 0; k < 220; k++) {
        const gx = rng.float(0, stageW);
        const gy = rng.float(0, stageH);
        const gw = rng.float(36, 170);
        ctx.fillStyle = rng.next() < 0.62 ? 'rgba(18, 12, 7, 0.16)' : 'rgba(155, 124, 90, 0.06)';
        ctx.fillRect(gx, gy, gw, 1.5);
      }
    }

    // Warm NW desk-lamp radial light pool + cool SE Ouachita sky fill + pine-shadow vignette framing edges
    ctx.fillStyle = makeRadialGrad(
      ctx,
      m.centerX - m.bottomW * 0.12,
      m.topY + m.planeH * 0.35,
      m.bottomW * 0.08,
      m.centerX,
      stageH * 0.5,
      Math.max(stageW, stageH) * 0.68,
      [
        [0.0, 'rgba(255, 224, 172, 0.13)'],
        [0.45, 'rgba(255, 206, 148, 0.035)'],
        [0.78, 'rgba(18, 28, 20, 0.30)'],
        [1.0, 'rgba(13, 22, 16, 0.62)'],
      ],
      'rgba(18, 28, 20, 0.18)',
    );
    ctx.fillRect(0, 0, stageW, stageH);
    ctx.fillStyle = makeRadialGrad(
      ctx,
      m.centerX + m.bottomW * 0.34,
      m.topY + m.planeH * 0.72,
      m.bottomW * 0.05,
      m.centerX + m.bottomW * 0.28,
      m.topY + m.planeH * 0.68,
      Math.max(stageW, stageH) * 0.42,
      [
        [0.0, 'rgba(176, 214, 226, 0.036)'],
        [1.0, 'rgba(176, 214, 226, 0.0)'],
      ],
      'rgba(176, 214, 226, 0.0)',
    );
    ctx.fillRect(0, 0, stageW, stageH);

    // W3-S3-02: Tabletop ambient workbench props scaled from shared real-world WORKBENCH_PROP_METRICS_MM
    // Outer edges crop naturally at the canvas boundary; narrow layouts omit cleanly without shrinking the tray.
    const sprites = opts.propSpriteImages || null;
    const propLay = compute25DPropLayout(layout, m);
    if (propLay.quartz.visible) {
      draw25DAmbientQuartzCluster(ctx, propLay.quartz, sprites?.quartzCluster || null);
    }
    if (propLay.loupe.visible) {
      draw25DAmbientBrassLoupe(ctx, propLay.loupe, sprites?.brassLoupe || null);
    }
    if (propLay.notebook.visible) {
      draw25DAmbientFieldNotebook(ctx, propLay.notebook, sprites?.fieldJournal || null);
    }
  } else {
    // Square fallback stage: warm deep cedar shadow backdrop + restrained SE cool sky fill matching wide bench
    ctx.fillStyle = '#221913';
    ctx.fillRect(0, 0, stageW, stageH);
    ctx.fillStyle = makeRadialGrad(
      ctx,
      m.centerX, m.topY + m.planeH * 0.4, stageW * 0.08,
      m.centerX, stageH * 0.5, stageW * 0.75,
      [
        [0, 'rgba(92, 70, 50, 0.24)'],
        [1, 'rgba(20, 14, 10, 0.72)'],
      ],
      'rgba(20, 14, 10, 0.2)',
    );
    ctx.fillRect(0, 0, stageW, stageH);
    ctx.fillStyle = makeRadialGrad(
      ctx,
      m.centerX + m.bottomW * 0.32, m.topY + m.planeH * 0.72, stageW * 0.04,
      m.centerX + m.bottomW * 0.28, m.topY + m.planeH * 0.68, stageW * 0.52,
      [
        [0, 'rgba(176, 214, 226, 0.036)'],
        [1, 'rgba(176, 214, 226, 0.0)'],
      ],
      'rgba(176, 214, 226, 0.0)',
    );
    ctx.fillRect(0, 0, stageW, stageH);
  }
}

function isSpriteReady(img) {
  return Boolean(img && ((img.naturalWidth || img.width) > 0) && ((img.naturalHeight || img.height) > 0));
}

// Clear Mount Ida quartz loose desk specimen on left bench margin (56 mm physical scale, Cycles alpha sprite or ?art=0 fallback)
function draw25DAmbientQuartzCluster(ctx, propSpec, spriteImg = null) {
  if (isSpriteReady(spriteImg)) {
    ctx.drawImage(spriteImg, propSpec.drawX, propSpec.drawY, propSpec.drawSz, propSpec.drawSz);
    return;
  }
  const cx = propSpec.cx;
  const cy = propSpec.cy;
  const scale = propSpec.bodyW * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  // Soft tabletop shadow
  ctx.fillStyle = 'rgba(12, 8, 5, 0.38)';
  ctx.beginPath();
  traceEllipseSafe(ctx, scale * 0.12, scale * 0.32, scale * 0.88, scale * 0.40, 0.08);
  ctx.fill();
  // Dark Ouachita shale matrix base (56 x 40.5 mm)
  ctx.fillStyle = '#333632';
  ctx.beginPath();
  ctx.moveTo(-scale * 0.92, scale * 0.28);
  ctx.lineTo(-scale * 0.62, -scale * 0.08);
  ctx.lineTo(scale * 0.68, -scale * 0.04);
  ctx.lineTo(scale * 0.92, scale * 0.32);
  ctx.lineTo(0, scale * 0.52);
  ctx.closePath();
  ctx.fill();
  // Three clear faceted hexagonal quartz crystal points
  const drawPoint = (ox, oy, w, h, ang) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(ang);
    ctx.fillStyle = '#E6E3DA';
    ctx.beginPath();
    ctx.moveTo(0, -h);
    ctx.lineTo(w * 0.55, -h * 0.62);
    ctx.lineTo(w * 0.46, 0);
    ctx.lineTo(-w * 0.46, 0);
    ctx.lineTo(-w * 0.55, -h * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#F7F8F5';
    ctx.beginPath();
    ctx.moveTo(0, -h);
    ctx.lineTo(0, 0);
    ctx.lineTo(-w * 0.46, 0);
    ctx.lineTo(-w * 0.55, -h * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#C9C6BC';
    ctx.beginPath();
    ctx.moveTo(0, -h);
    ctx.lineTo(w * 0.55, -h * 0.62);
    ctx.lineTo(w * 0.46, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawPoint(-scale * 0.34, scale * 0.22, scale * 0.42, scale * 0.82, -0.34);
  drawPoint(scale * 0.34, scale * 0.24, scale * 0.38, scale * 0.74, 0.32);
  drawPoint(0, scale * 0.18, scale * 0.52, scale * 1.18, -0.04);
  ctx.restore();
}

// Folding brass prospector's loupe (20 mm triplet lens on inward tray-facing side, 67.2 x 41.6 mm unfolded)
function draw25DAmbientBrassLoupe(ctx, propSpec, spriteImg = null) {
  if (isSpriteReady(spriteImg)) {
    // Flip horizontally around body center so the 20 mm glass lens faces inward toward the tray, matching 3D rotY
    ctx.save();
    ctx.translate(propSpec.cx, propSpec.cy);
    ctx.scale(-1, 1);
    const ox = Math.round(-(WORKBENCH_PROP_METRICS_MM.loupe.spriteCenterXFrac * propSpec.drawSz));
    const oy = Math.round(-(WORKBENCH_PROP_METRICS_MM.loupe.spriteCenterYFrac * propSpec.drawSz));
    ctx.drawImage(spriteImg, ox, oy, propSpec.drawSz, propSpec.drawSz);
    ctx.restore();
    return;
  }
  const cx = propSpec.cx;
  const cy = propSpec.cy;
  const pxPerMm = propSpec.pxPerMm;
  const lensR = 10.0 * pxPerMm; // 20 mm lens diameter
  const lensCx = -propSpec.bodyW * 0.26;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(12, 8, 5, 0.42)';
  ctx.beginPath();
  traceEllipseSafe(ctx, 4, 6, propSpec.bodyW * 0.48, propSpec.bodyH * 0.48, 0.08);
  ctx.fill();
  // Folded matte-brass shroud teardrop extending outward to the right
  ctx.fillStyle = BRASS_DECORATIVE.plateBase;
  ctx.beginPath();
  traceEllipseSafe(ctx, propSpec.bodyW * 0.16, 0, propSpec.bodyW * 0.30, lensR * 1.05, 0.12);
  ctx.fill();
  // Brass barrel & clear 20 mm optical glass lens on inward side
  ctx.fillStyle = BRASS_DECORATIVE.plateLit;
  ctx.beginPath();
  ctx.arc(lensCx, 0, lensR * 1.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#243430';
  ctx.beginPath();
  ctx.arc(lensCx, 0, lensR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(235, 246, 244, 0.24)';
  ctx.beginPath();
  traceEllipseSafe(ctx, lensCx - lensR * 0.28, -lensR * 0.28, lensR * 0.36, lensR * 0.18, -0.6);
  ctx.fill();
  ctx.restore();
}

// Pocket field notebook (70 x 96 mm cover) & hexagonal cedar drafting pencil (80 x 4 mm)
function draw25DAmbientFieldNotebook(ctx, propSpec, spriteImg = null) {
  if (isSpriteReady(spriteImg)) {
    ctx.drawImage(spriteImg, propSpec.drawX, propSpec.drawY, propSpec.drawSz, propSpec.drawSz);
    return;
  }
  const cw = propSpec.coverW || propSpec.bodyW * 0.86;
  const ch = propSpec.coverH || propSpec.bodyH * 0.81;
  const pLen = propSpec.pencilLenPx || (80.0 * propSpec.pxPerMm);
  const pDia = Math.max(3, propSpec.pencilDiaPx || (4.0 * propSpec.pxPerMm));
  const x0 = propSpec.bodyLeft + (propSpec.bodyW - cw) * 0.28;
  const y0 = propSpec.bodyTop;
  const cx = x0 + cw * 0.5;
  const cy = y0 + ch * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.05);
  ctx.fillStyle = 'rgba(12, 8, 5, 0.44)';
  ctx.fillRect(-cw * 0.5 + 6, -ch * 0.5 + 8, cw, ch);
  // Saddle-leather cover (70 x 96 mm)
  ctx.fillStyle = '#2B2118';
  ctx.fillRect(-cw * 0.5, -ch * 0.5, cw, ch);
  ctx.strokeStyle = BRASS_DECORATIVE.plateBase;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-cw * 0.44, -ch * 0.45, cw * 0.88, ch * 0.90);
  // Brass clasp tab
  ctx.fillStyle = BRASS_DECORATIVE.plateLit;
  ctx.fillRect(cw * 0.44, -ch * 0.08, cw * 0.08, ch * 0.16);
  // Hexagonal cedar drafting pencil (80 x 4 mm) resting diagonally across cover
  ctx.save();
  ctx.translate(-cw * 0.04, -ch * 0.05);
  ctx.rotate(-0.42);
  ctx.fillStyle = '#754F30';
  ctx.fillRect(-pLen * 0.44, -pDia * 0.5, pLen * 0.78, pDia);
  ctx.fillStyle = '#C8A87E';
  ctx.beginPath();
  ctx.moveTo(-pLen * 0.50, 0);
  ctx.lineTo(-pLen * 0.44, -pDia * 0.5);
  ctx.lineTo(-pLen * 0.44, pDia * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = BRASS_DECORATIVE.plateLit;
  ctx.fillRect(pLen * 0.34, -pDia * 0.52, pLen * 0.09, pDia * 1.04);
  ctx.fillStyle = '#A85848';
  ctx.fillRect(pLen * 0.43, -pDia * 0.48, pLen * 0.07, pDia * 0.96);
  ctx.restore();
  ctx.restore();
}

// W3-S2-05: Affine quad blitter for pre-baked cedar plank / cut end-grain strip (zero per-frame gradients!)
// Aligns texture U strictly along the quad's long edge (q0->q1 / q3->q2) and clips cleanly to (q0,q1,q2,q3).
function blitGrainQuad(ctx, stripCanvas, sx, sy, sw, sh, q0, q1, q2, q3, alpha = 0.88) {
  if (!stripCanvas || typeof ctx.drawImage !== 'function' || typeof ctx.transform !== 'function') {
    return false;
  }
  const ux0 = (q1.x - q0.x) + (q2.x - q3.x);
  const uy0 = (q1.y - q0.y) + (q2.y - q3.y);
  const uLen = Math.hypot(ux0, uy0);
  if (uLen < 1e-3) return false;
  const uHx = ux0 / uLen;
  const uHy = uy0 / uLen;
  const vHx = -uHy;
  const vHy = uHx;

  const pts = [q0, q1, q2, q3];
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < 4; i++) {
    const p = pts[i];
    const u = p.x * uHx + p.y * uHy;
    const v = p.x * vHx + p.y * vHy;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  const du = uMax - uMin;
  const dv = vMax - vMin;
  if (du < 0.5 || dv < 0.5) return false;

  const ox = uMin * uHx + vMin * vHx;
  const oy = uMin * uHy + vMin * vHy;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(q0.x, q0.y);
  ctx.lineTo(q1.x, q1.y);
  ctx.lineTo(q2.x, q2.y);
  ctx.lineTo(q3.x, q3.y);
  ctx.closePath();
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.transform(uHx * du, uHy * du, vHx * dv, vHy * dv, ox, oy);
  ctx.drawImage(stripCanvas, sx, sy, sw, sh, 0, 0, 1, 1);
  ctx.restore();
  return true;
}

// ── Tier-1 Offscreen Angled 2.5D Cedar Sluice Tray Baker ──────────────────────
export function drawCedarTrayBase(ctx, layout, opts = {}) {
  const { outerPx, bezelPx, gridSize, cubeSize, cellStride, dividerPx } = layout;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const m = compute25DStageMetrics(layout);
  const rng = createRng(opts.seed ?? `cedar:${gridSize}:${outerPx}`);
  const wallStripCanvas = opts.wallStripCanvas || null;
  const stripPlan = opts.wallStripPlan || null;
  const canBlitGrain = Boolean(
    wallStripCanvas &&
    stripPlan &&
    stripPlan.cedarGrainW > 0 &&
    typeof ctx.drawImage === 'function' &&
    typeof ctx.transform === 'function',
  );
  const cgX = stripPlan ? stripPlan.cedarGrainX : 48;
  const cgW = stripPlan ? stripPlan.cedarGrainW : 80;
  const cpH = stripPlan ? stripPlan.cedarPlankH : 6;
  const egY = stripPlan ? stripPlan.cedarEndGrainY : 24;
  const egH = stripPlan ? stripPlan.cedarEndGrainH : 8;

  ctx.save();

  // 1. Sunlit / lamp-lit Ouachita cedar workbench tabletop background
  drawWorkbenchBackdrop25D(ctx, layout, m, opts);

  const pNW = project25DPoint(0, 0, layout, 0, m);
  const pNE = project25DPoint(outerPx, 0, layout, 0, m);
  const pSE = project25DPoint(outerPx, outerPx, layout, 0, m);
  const pSW = project25DPoint(0, outerPx, layout, 0, m);

  const wf = m.wallFrontH;
  const sideDropNW = wf * m.topTaper * 0.52;
  const sideDropNE = wf * m.topTaper * 0.52;
  const bSW = { x: pSW.x, y: pSW.y + wf };
  const bSE = { x: pSE.x, y: pSE.y + wf };
  const bNW = { x: pNW.x, y: pNW.y + sideDropNW };
  const bNE = { x: pNE.x, y: pNE.y + sideDropNE };

  // 2. Grounded SE Tabletop Cast Shadow (layered soft/crisp polygons — ZERO ctx.shadowBlur!)
  const shX = m.shadowDrop * 0.9;
  const shY = m.shadowDrop * 1.05;
  ctx.save();
  ctx.fillStyle = 'rgba(10, 7, 4, 0.30)';
  ctx.beginPath();
  ctx.moveTo(bNW.x + shX * 0.5, bNW.y + shY * 0.6);
  ctx.lineTo(bNE.x + shX * 1.4, bNE.y + shY * 0.9);
  ctx.lineTo(bSE.x + shX * 1.5, bSE.y + shY * 1.3);
  ctx.lineTo(bSW.x + shX * 0.3, bSW.y + shY * 1.3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(12, 8, 5, 0.52)';
  ctx.beginPath();
  ctx.moveTo(bSW.x - 1, bSW.y);
  ctx.lineTo(bSE.x + shX * 0.75, bSE.y + shY * 0.65);
  ctx.lineTo(bNE.x + shX * 0.65, bNE.y + shY * 0.45);
  ctx.lineTo(bNE.x, bNE.y);
  ctx.lineTo(bSE.x, bSE.y);
  ctx.lineTo(bSW.x, bSW.y + shY * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 3. Visible 3D Extruded Outer Side & Front Cedar Container Walls
  // Left angled outer wall (catches warm NW studio lamp; cut end-grain of N/S timber walls)
  const leftGrad = makeLinearGrad(ctx, pNW.x, pNW.y, bSW.x, bSW.y, [[0, '#54402F'], [1, '#36281D']], '#443326');
  fillQuad(ctx, pNW, pSW, bSW, bNW, leftGrad);
  if (canBlitGrain) {
    blitGrainQuad(ctx, wallStripCanvas, cgX + 4, egY, Math.max(16, cgW - 12), egH, pNW, pSW, bSW, bNW, 0.38);
  }

  // Right angled outer wall (cool shaded SE wood; cut end-grain)
  const rightGrad = makeLinearGrad(ctx, pNE.x, pNE.y, bSE.x, bSE.y, [[0, '#33251B'], [1, '#211711']], '#2A1F17');
  fillQuad(ctx, pNE, bNE, bSE, pSE, rightGrad);
  if (canBlitGrain) {
    blitGrainQuad(ctx, wallStripCanvas, cgX + 10, egY, Math.max(16, cgW - 16), egH, pNE, pSE, bSE, bNE, 0.36);
  }

  // Thick extruded front outer cedar wall (longitudinal horizontal timber grain + cut stile end-grain tenons)
  const frontGrad = makeLinearGrad(
    ctx, 0, pSW.y, 0, bSW.y,
    [[0, '#4F3C2C'], [0.18, '#413124'], [0.75, '#33251B'], [1, '#221811']],
    '#382A1F',
  );
  fillQuad(ctx, pSW, pSE, bSE, bSW, frontGrad);
  const brW = Math.max(10, m.bottomW * 0.065);
  const frontSpanX = Math.max(1, pSE.x - pSW.x);
  const tenonW = Math.max(6, Math.min(frontSpanX * 0.075, bezelPx * 0.95));
  if (canBlitGrain) {
    const midLTop = { x: pSW.x + brW + tenonW, y: pSW.y };
    const midRTop = { x: pSE.x - brW - tenonW, y: pSE.y };
    const midLBot = { x: bSW.x + brW + tenonW, y: bSW.y };
    const midRBot = { x: bSE.x - brW - tenonW, y: bSE.y };
    // Continuous longitudinal cedar grain along center front rail
    blitGrainQuad(ctx, wallStripCanvas, cgX + 2, 2 * cpH, Math.max(24, cgW - 8), cpH, pSW, pSE, bSE, bSW, 0.56);
    // Restrained cut cedar end-grain crossing the exposed SW & SE stile tenon ends beside the fitted brackets
    if (midRTop.x > midLTop.x + 8) {
      blitGrainQuad(ctx, wallStripCanvas, cgX + 4, egY, Math.max(16, Math.floor(cgW * 0.46)), egH, { x: pSW.x + brW, y: pSW.y }, midLTop, midLBot, { x: bSW.x + brW, y: bSW.y }, 0.60);
      blitGrainQuad(ctx, wallStripCanvas, cgX + 24, egY, Math.max(16, Math.floor(cgW * 0.46)), egH, midRTop, { x: pSE.x - brW, y: pSE.y }, { x: bSE.x - brW, y: bSE.y }, midRBot, 0.58);
    }
  }

  // Organic varied-length front cedar fibers (replaces 3 rigid ruled stripes), eased upper lip, local grip wear & compressed contact seam
  ctx.save();
  // Subtle eased upper shoulder catch & compressed dark lower tabletop contact seam
  ctx.strokeStyle = 'rgba(138, 110, 82, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pSW.x + brW, pSW.y + 0.8);
  ctx.lineTo(pSE.x - brW, pSE.y + 0.8);
  ctx.stroke();
  // Varied organic grain streaks strictly <= 1.35:1 local contrast
  const frontInnerX0 = pSW.x + brW + 2;
  const frontInnerW = Math.max(12, (pSE.x - brW - 2) - frontInnerX0);
  ctx.lineWidth = 0.9;
  for (let k = 0; k < 7; k++) {
    const fx0 = frontInnerX0 + rng.float(0, frontInnerW * 0.65);
    const fx1 = Math.min(pSE.x - brW - 2, fx0 + rng.float(frontInnerW * 0.16, frontInnerW * 0.42));
    const fy = pSW.y + wf * rng.float(0.18, 0.82);
    ctx.strokeStyle = k % 3 === 0 ? 'rgba(132, 106, 78, 0.14)' : 'rgba(20, 14, 9, 0.26)';
    ctx.beginPath();
    ctx.moveTo(fx0, fy);
    ctx.lineTo((fx0 + fx1) * 0.5, fy + rng.float(-0.45, 0.45));
    ctx.lineTo(fx1, fy + rng.float(-0.35, 0.35));
    ctx.stroke();
  }
  // Restrained dull thumb-rub wear near front latch/grip center (<= 1.35:1)
  ctx.fillStyle = 'rgba(104, 82, 58, 0.12)';
  ctx.beginPath();
  traceEllipseSafe(ctx, m.centerX, pSW.y + wf * 0.38, Math.min(34, frontInnerW * 0.16), Math.max(2, wf * 0.28), 0);
  ctx.fill();
  // Compressed dark cedar contact fibers along miter tenon joints & bottom bench seam
  ctx.strokeStyle = 'rgba(16, 11, 7, 0.44)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(pSW.x + brW + tenonW, pSW.y + 1);
  ctx.lineTo(bSW.x + brW + tenonW, bSW.y - 1);
  ctx.moveTo(pSE.x - brW - tenonW, pSE.y + 1);
  ctx.lineTo(bSE.x - brW - tenonW, bSE.y - 1);
  ctx.moveTo(bSW.x, bSW.y - 0.8);
  ctx.lineTo(bSE.x, bSE.y - 0.8);
  ctx.stroke();
  ctx.restore();

  // Weathered brushed-brass wraparound front L-corner brackets on SW & SE outer walls (<= 3.5:1 vs cedar; thin NW catch, no broad highlight block)
  // Compressed cedar contact seams tucked tightly beside each fitted corner plate
  fillQuad(ctx, { x: pSW.x + brW, y: pSW.y }, { x: pSW.x + brW + 1.5, y: pSW.y }, { x: bSW.x + brW + 1.5, y: bSW.y }, { x: bSW.x + brW, y: bSW.y }, 'rgba(16, 11, 7, 0.46)');
  fillQuad(ctx, { x: pSE.x - brW - 1.5, y: pSE.y }, { x: pSE.x - brW, y: pSE.y }, { x: bSE.x - brW, y: bSE.y }, { x: bSE.x - brW - 1.5, y: bSE.y }, 'rgba(16, 11, 7, 0.46)');
  // Broad matte fitted bracket interiors (SW lit matte plateBase, SE shaded plateShaded)
  fillQuad(ctx, pSW, { x: pSW.x + brW, y: pSW.y }, { x: bSW.x + brW, y: bSW.y }, bSW, BRASS_DECORATIVE.plateBase);
  fillQuad(ctx, { x: pSE.x - brW, y: pSE.y }, pSE, bSE, { x: bSE.x - brW, y: bSE.y }, BRASS_DECORATIVE.plateShaded);
  // Subtle directional brushing, thin NW chamfer edge catch & countersunk individually angled slotted fasteners
  ctx.save();
  // Thin 1.1px NW chamfer rim catch along upper & outer corner edges only
  ctx.strokeStyle = BRASS_DECORATIVE.plateEdgeCatch;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(pSW.x + 0.6, bSW.y - 1);
  ctx.lineTo(pSW.x + 0.6, pSW.y + 0.7);
  ctx.lineTo(pSW.x + brW - 0.8, pSW.y + 0.7);
  ctx.moveTo(pSE.x - brW + 0.8, pSE.y + 0.7);
  ctx.lineTo(pSE.x - 0.6, pSE.y + 0.7);
  ctx.stroke();
  // Fine horizontal directional brushed hairlines across broad plates (<= 1.35:1)
  ctx.strokeStyle = 'rgba(26, 19, 11, 0.28)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (const frac of [0.28, 0.56, 0.78]) {
    const by = pSW.y + wf * frac;
    ctx.moveTo(pSW.x + 1.2, by);
    ctx.lineTo(pSW.x + brW - 1.2, by);
    ctx.moveTo(pSE.x - brW + 1.2, by);
    ctx.lineTo(pSE.x - 1.2, by);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(166, 142, 102, 0.18)';
  ctx.beginPath();
  ctx.moveTo(pSW.x + 1.5, pSW.y + wf * 0.42);
  ctx.lineTo(pSW.x + brW - 1.5, pSW.y + wf * 0.42);
  ctx.stroke();
  const frontScrR = Math.max(1.5, Math.min(2.6, wf * 0.16));
  const frontScrews = [
    [pSW.x + brW * 0.5, pSW.y + wf * 0.52, 0.22, BRASS_DECORATIVE.plateLit],
    [pSE.x - brW * 0.5, pSE.y + wf * 0.52, 0.87, BRASS_DECORATIVE.plateBase],
  ];
  for (const [sx, sy, slotAng, headCol] of frontScrews) {
    // Countersunk recessed contact ring darkening
    ctx.fillStyle = BRASS_DECORATIVE.screwRecess;
    ctx.beginPath();
    ctx.arc(sx, sy, frontScrR * 1.22, 0, Math.PI * 2);
    ctx.fill();
    // Recessed brass screw head
    ctx.fillStyle = headCol;
    ctx.beginPath();
    ctx.arc(sx, sy, frontScrR * 0.88, 0, Math.PI * 2);
    ctx.fill();
    // Individually angled dark milled screw slot (matching Blender pieces.py)
    const ca = Math.cos(slotAng) * frontScrR * 0.76;
    const sa = Math.sin(slotAng) * frontScrR * 0.76;
    ctx.strokeStyle = BRASS_DECORATIVE.screwSlot;
    ctx.lineWidth = Math.max(0.8, frontScrR * 0.36);
    ctx.beginPath();
    ctx.moveTo(sx - ca, sy - sa);
    ctx.lineTo(sx + ca, sy + sa);
    ctx.stroke();
  }
  ctx.restore();

  // NK-06 Pure Classic brass-framed nameplate mounted on the 3D front cedar wall
  if (ruleset === 'classic') {
    const plateW = Math.min(138, m.bottomW * 0.34);
    const plateH = Math.max(8, Math.min(wf - 3, 16));
    const plateX = m.centerX - plateW * 0.5;
    const plateY = pSW.y + (wf - plateH) * 0.5;
    ctx.fillStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.bg;
    ctx.fillRect(plateX, plateY, plateW, plateH);
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.brassBevel;
    ctx.lineWidth = 1;
    ctx.strokeRect(plateX + 0.5, plateY + 0.5, plateW - 1, plateH - 1);
    if (plateH >= 8) {
      ctx.fillStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.ink;
      ctx.font = `700 ${Math.max(7, Math.min(9.5, Math.floor(plateH - 2)))}px ${GLYPH_FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CLEAR QUARTZ', m.centerX, plateY + plateH * 0.5 + 0.5);
    }
  }

  // 4. Trapezoidal Top Rim of Weathered Ouachita Cedar Frame (#3A2C21)
  const rimGrad = makeLinearGrad(
    ctx, pNW.x, pNW.y, pSE.x, pSE.y,
    [[0, '#4B3A2B'], [0.5, CEDAR.frame], [1, '#31241B']],
    CEDAR.frame,
  );
  fillQuad(ctx, pNW, pNE, pSE, pSW, rimGrad);

  // W3-S2-05: Aligned longitudinal cedar grain along all 4 mitered rim rails (N/S horizontal, E/W vertical)
  if (canBlitGrain) {
    const iNW = project25DPoint(bezelPx, bezelPx, layout, 0, m);
    const iNE = project25DPoint(outerPx - bezelPx, bezelPx, layout, 0, m);
    const iSE = project25DPoint(outerPx - bezelPx, outerPx - bezelPx, layout, 0, m);
    const iSW = project25DPoint(bezelPx, outerPx - bezelPx, layout, 0, m);
    const railSw = Math.max(24, cgW - 16);
    blitGrainQuad(ctx, wallStripCanvas, cgX + 0, 0 * cpH, railSw, cpH, pNW, pNE, iNE, iNW, 0.56);
    blitGrainQuad(ctx, wallStripCanvas, cgX + 12, 1 * cpH, railSw, cpH, iSW, iSE, pSE, pSW, 0.56);
    blitGrainQuad(ctx, wallStripCanvas, cgX + 6, 2 * cpH, railSw, cpH, pNW, pSW, iSW, iNW, 0.54);
    blitGrainQuad(ctx, wallStripCanvas, cgX + 14, 3 * cpH, railSw, cpH, pNE, pSE, iSE, iNE, 0.54);
  }

  // Subtle NW bevel catch-light & SE shadow lip along top rim perimeter
  ctx.save();
  ctx.strokeStyle = CEDAR.bevelLip;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(pSW.x, pSW.y);
  ctx.lineTo(pNW.x, pNW.y);
  ctx.lineTo(pNE.x, pNE.y);
  ctx.stroke();
  ctx.strokeStyle = '#241A13';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(pNE.x, pNE.y);
  ctx.lineTo(pSE.x, pSE.y);
  ctx.lineTo(pSW.x, pSW.y);
  ctx.stroke();
  ctx.restore();

  // W1-S5-07 / W3-S3-05: Directional low-contrast cedar grain along rails + compressed miter seams + South latch rub wear (<= 1.35:1)
  ctx.save();
  ctx.strokeStyle = CEDAR.grain;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const nsFibers = 3;
  for (let i = 0; i < nsFibers; i++) {
    const off = (i + 0.5) * (bezelPx / nsFibers);
    const nA = project25DPoint(bezelPx * 0.5, off, layout, 0, m);
    const nB = project25DPoint(outerPx - bezelPx * 0.5, off + rng.float(-0.4, 0.4), layout, 0, m);
    ctx.moveTo(nA.x, nA.y); ctx.lineTo(nB.x, nB.y);
    const sA = project25DPoint(bezelPx * 0.5, outerPx - off, layout, 0, m);
    const sB = project25DPoint(outerPx - bezelPx * 0.5, outerPx - off + rng.float(-0.4, 0.4), layout, 0, m);
    ctx.moveTo(sA.x, sA.y); ctx.lineTo(sB.x, sB.y);
    const wA = project25DPoint(off, bezelPx * 0.5, layout, 0, m);
    const wB = project25DPoint(off + rng.float(-0.4, 0.4), outerPx - bezelPx * 0.5, layout, 0, m);
    ctx.moveTo(wA.x, wA.y); ctx.lineTo(wB.x, wB.y);
    const eA = project25DPoint(outerPx - off, bezelPx * 0.5, layout, 0, m);
    const eB = project25DPoint(outerPx - off + rng.float(-0.4, 0.4), outerPx - bezelPx * 0.5, layout, 0, m);
    ctx.moveTo(eA.x, eA.y); ctx.lineTo(eB.x, eB.y);
  }
  ctx.stroke();
  // Dull localized thumb-rub patina near South rail latch grip (strictly <= 1.35:1)
  const sRub = project25DPoint(outerPx * 0.5, outerPx - bezelPx * 0.52, layout, 0, m);
  ctx.fillStyle = 'rgba(104, 82, 58, 0.12)';
  ctx.beginPath();
  traceEllipseSafe(ctx, sRub.x, sRub.y, Math.max(10, m.bottomW * 0.08), Math.max(1.5, bezelPx * 0.34), 0);
  ctx.fill();
  // Subtle compressed miter corner joints
  ctx.strokeStyle = 'rgba(18, 12, 7, 0.54)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  for (const [ox, oy, ix, iy] of [
    [0, 0, bezelPx, bezelPx],
    [outerPx, 0, outerPx - bezelPx, bezelPx],
    [0, outerPx, bezelPx, outerPx - bezelPx],
    [outerPx, outerPx, outerPx - bezelPx, outerPx - bezelPx],
  ]) {
    const a = project25DPoint(ox, oy, layout, 0, m);
    const b = project25DPoint(ix, iy, layout, 0, m);
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  ctx.restore();

  // Weathered brushed-brass top corner L-plates with compressed cedar seat, thin NW rim catch & individually angled recessed slotted screws (<= 3.5:1)
  const capSpan = Math.max(8, Math.min(18, bezelPx * 1.15));
  const pinOff = Math.max(3.5, Math.min(7, bezelPx * 0.48));
  const pinR = Math.min(2.3, Math.max(1.4, bezelPx * 0.17));
  const topCornerSpecs = [
    [0, 0, 1, 1, 0.35, BRASS_DECORATIVE.plateLit],
    [outerPx, 0, -1, 1, 0.87, BRASS_DECORATIVE.plateBase],
    [0, outerPx, 1, -1, 1.39, BRASS_DECORATIVE.plateBase],
    [outerPx, outerPx, -1, -1, 1.91, BRASS_DECORATIVE.plateShaded],
  ];
  for (const [cx0, cy0, sx, sy, slotAng, plateFill] of topCornerSpecs) {
    const xA = sx > 0 ? cx0 : cx0 - capSpan;
    const xB = sx > 0 ? cx0 + capSpan : cx0;
    const yA = sy > 0 ? cy0 : cy0 - capSpan * 0.58;
    const yB = sy > 0 ? cy0 + capSpan * 0.58 : cy0;
    const cq = projectRectQuad(xA, yA, xB, yB, layout, 0, m);
    // Compressed dark contact outline where fitted brass meets cedar rail
    strokeQuad(ctx, cq[0], cq[1], cq[2], cq[3], 'rgba(16, 11, 7, 0.52)', 1.2);
    fillQuad(ctx, cq[0], cq[1], cq[2], cq[3], plateFill);
    // Thin 1px NW chamfer edge catch + faint brush line
    ctx.strokeStyle = BRASS_DECORATIVE.plateEdgeCatch;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(cq[3].x, cq[3].y);
    ctx.lineTo(cq[0].x, cq[0].y);
    ctx.lineTo(cq[1].x, cq[1].y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(26, 19, 11, 0.24)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo((cq[0].x + cq[3].x) * 0.5, (cq[0].y + cq[3].y) * 0.5);
    ctx.lineTo((cq[1].x + cq[2].x) * 0.5, (cq[1].y + cq[2].y) * 0.5);
    ctx.stroke();
    // Recessed countersunk slotted screw with individual slot orientation (matching pieces.py:1035)
    const pt = project25DPoint(cx0 + sx * pinOff, cy0 + sy * pinOff, layout, 0, m);
    const sr = pinR * pt.rowScale;
    ctx.fillStyle = BRASS_DECORATIVE.screwRecess;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, sr * 1.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = plateFill;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, sr * 0.82, 0, Math.PI * 2);
    ctx.fill();
    const ca = Math.cos(slotAng) * sr * 0.72;
    const sa = Math.sin(slotAng) * sr * 0.72;
    ctx.strokeStyle = BRASS_DECORATIVE.screwSlot;
    ctx.lineWidth = Math.max(0.75, sr * 0.34);
    ctx.beginPath();
    ctx.moveTo(pt.x - ca, pt.y - sa);
    ctx.lineTo(pt.x + ca, pt.y + sa);
    ctx.stroke();
  }

  // Quiet top-north brushed brass surveyor's compass ring centered in recessed cedar mortise seat on north bezel rail
  const nc = project25DPoint(outerPx * 0.5, bezelPx * 0.46, layout, 0, m);
  const nR = Math.max(2.6, Math.min(5.2, bezelPx * 0.36)) * nc.rowScale;
  ctx.fillStyle = 'rgba(16, 11, 7, 0.52)';
  ctx.beginPath();
  ctx.arc(nc.x + 0.4, nc.y + 0.5, nR * 1.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = BRASS_DECORATIVE.plateBase;
  ctx.beginPath();
  ctx.arc(nc.x, nc.y, nR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2B221A';
  ctx.beginPath();
  ctx.arc(nc.x, nc.y, nR * 0.66, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = BRASS_DECORATIVE.plateEdgeCatch;
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(nc.x, nc.y - nR * 0.55); ctx.lineTo(nc.x, nc.y + nR * 0.55);
  ctx.moveTo(nc.x - nR * 0.55, nc.y); ctx.lineTo(nc.x + nR * 0.55, nc.y);
  ctx.stroke();

  // Elongated low-glare matte aged-brass fluted side-rail lid tracks along left & right bezels
  const trackW = Math.max(2, Math.min(3.5, bezelPx * 0.28));
  const trackTop = bezelPx + 4;
  const trackBot = outerPx - bezelPx - 4;
  const leftTrackX = Math.max(2, bezelPx * 0.34);
  const rightTrackX = outerPx - leftTrackX - trackW;
  for (const tx of [leftTrackX, rightTrackX]) {
    const q = projectRectQuad(tx, trackTop, tx + trackW, trackBot, layout, 0, m);
    fillQuad(ctx, q[0], q[1], q[2], q[3], BRASS_DECORATIVE.plateBase);
    const qFlute = projectRectQuad(tx + trackW * 0.34, trackTop, tx + trackW * 0.66, trackBot, layout, 0, m);
    fillQuad(ctx, qFlute[0], qFlute[1], qFlute[2], qFlute[3], BRASS_DECORATIVE.screwRecess);
    const qHi = projectRectQuad(tx, trackTop, tx + trackW * 0.24, trackBot, layout, 0, m);
    fillQuad(ctx, qHi[0], qHi[1], qHi[2], qHi[3], BRASS_DECORATIVE.plateEdgeCatch);
  }

  // Strictly METRIC engraved top-rail scale ticks (10mm minor / cube-center major — CD-WF3-07)
  const physMm = GRID_CONFIGS[gridSize].physicalCubeMm;
  const pxPerMm = cubeSize / physMm;
  const minorStepPx = 10 * pxPerMm;
  ctx.save();
  ctx.strokeStyle = BRASS_DECORATIVE.base;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c < gridSize; c++) {
    const cx = bezelPx + c * cellStride + cubeSize * 0.5;
    const p0 = project25DPoint(cx, 2, layout, 0, m);
    const p1 = project25DPoint(cx, Math.min(bezelPx - 2, 6), layout, 0, m);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  for (let x = bezelPx; x <= outerPx - bezelPx; x += minorStepPx) {
    const p0 = project25DPoint(x, 2, layout, 0, m);
    const p1 = project25DPoint(x, Math.min(bezelPx - 3, 4.2), layout, 0, m);
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
  }
  ctx.stroke();
  ctx.restore();

  // 5. Recessed 3D Inner Cavity Depth & N*N Cedar Riffle Pockets (#231B15)
  const inMin = bezelPx - 1;
  const inMax = outerPx - bezelPx + 1;
  const rimIn = projectRectQuad(inMin, inMin, inMax, inMax, layout, 0, m);
  const floorIn = projectRectQuad(inMin, inMin, inMax, inMax, layout, -m.recessDropPx, m);

  // Dark recessed pocket floor
  fillQuad(ctx, floorIn[0], floorIn[1], floorIn[2], floorIn[3], CEDAR.well);
  // Visible recessed inner NORTH (far) wall, WEST (shaded) wall, and EAST (warm catch-lit) wall!
  fillQuad(ctx, rimIn[0], rimIn[1], floorIn[1], floorIn[0], '#2B1F16'); // North recessed inner wall (routed cut face)
  if (canBlitGrain) {
    blitGrainQuad(ctx, wallStripCanvas, cgX + 8, egY, Math.max(24, cgW - 16), egH, rimIn[0], rimIn[1], floorIn[1], floorIn[0], 0.34);
  }
  fillQuad(ctx, rimIn[0], floorIn[0], floorIn[3], rimIn[3], '#1D150F'); // West shaded inner wall
  fillQuad(ctx, rimIn[1], rimIn[2], floorIn[2], floorIn[1], '#463526'); // East warm catch-lit inner wall

  // Projected 3D cedar riffle pocket dividers (raised top ridge + visible south vertical face!)
  const divZTop = -m.recessDropPx * 0.25;
  const divZBot = -m.recessDropPx;
  for (let r = 1; r < gridSize; r++) {
    const dy = bezelPx + r * cellStride - dividerPx + rng.float(-0.12, 0.12);
    const qTop = projectRectQuad(bezelPx, dy, outerPx - bezelPx, dy + dividerPx, layout, divZTop, m);
    const qBot = projectRectQuad(bezelPx, dy, outerPx - bezelPx, dy + dividerPx, layout, divZBot, m);
    fillQuad(ctx, qTop[3], qTop[2], qBot[2], qBot[3], '#2A1F17'); // front extruded divider thickness
    fillQuad(ctx, qTop[0], qTop[1], qTop[2], qTop[3], CEDAR.frame);
  }
  for (let c = 1; c < gridSize; c++) {
    const dx = bezelPx + c * cellStride - dividerPx + rng.float(-0.12, 0.12);
    const qTop = projectRectQuad(dx, bezelPx, dx + dividerPx, outerPx - bezelPx, layout, divZTop, m);
    const qBot = projectRectQuad(dx, bezelPx, dx + dividerPx, outerPx - bezelPx, layout, divZBot, m);
    fillQuad(ctx, qTop[1], qTop[2], qBot[2], qBot[1], '#493829'); // east catch edge
    fillQuad(ctx, qTop[0], qTop[1], qTop[2], qTop[3], CEDAR.frame);
  }

  // Subtle pocket NW shadows + 4%-8% corner quartz settling dust inside each recessed pocket
  const dustAlpha = CEDAR.pocketDustMinAlpha + rng.float(0, CEDAR.pocketDustMaxAlpha - CEDAR.pocketDustMinAlpha);
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const px = bezelPx + c * cellStride;
      const py = bezelPx + r * cellStride;
      const pq = projectRectQuad(px, py, px + cubeSize, py + cubeSize, layout, divZBot, m);

      ctx.save();
      ctx.globalAlpha = CEDAR.pocketShadowAlpha * 0.7;
      ctx.strokeStyle = CEDAR.pocketShadow;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pq[3].x, pq[3].y);
      ctx.lineTo(pq[0].x, pq[0].y);
      ctx.lineTo(pq[1].x, pq[1].y);
      ctx.stroke();
      ctx.restore();

      // Corner quartz settling dust strictly tucked in 4 pocket corners
      const dustLeg = cubeSize * 0.12;
      ctx.save();
      ctx.globalAlpha = dustAlpha;
      ctx.fillStyle = CEDAR.pocketDustColor;
      const drawTri = (ax, ay, bx, by, cx2, cy2) => {
        const a = project25DPoint(ax, ay, layout, divZBot, m);
        const b = project25DPoint(bx, by, layout, divZBot, m);
        const cc = project25DPoint(cx2, cy2, layout, divZBot, m);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(cc.x, cc.y);
        ctx.closePath();
        ctx.fill();
      };
      drawTri(px, py, px + dustLeg, py, px, py + dustLeg);
      drawTri(px + cubeSize, py, px + cubeSize - dustLeg, py, px + cubeSize, py + dustLeg);
      drawTri(px + cubeSize, py + cubeSize, px + cubeSize - dustLeg, py + cubeSize, px + cubeSize, py + cubeSize - dustLeg);
      drawTri(px, py + cubeSize, px + dustLeg, py + cubeSize, px, py + cubeSize - dustLeg);
      ctx.restore();
    }
  }

  ctx.restore();
}

// Low-glare matte aged-brass rim compass-pip projected cleanly onto the angled cedar rim
export function drawBrassCompassPip(ctx, layout, compassOrientation = 0) {
  const { outerPx, bezelPx } = layout;
  const m = compute25DStageMetrics(layout);
  const orient = ((Math.trunc(compassOrientation) % 4) + 4) % 4;
  let lx = outerPx * 0.5;
  let ly = bezelPx * 0.5;
  if (orient === 1) {
    lx = outerPx - bezelPx * 0.5;
    ly = outerPx * 0.5;
  } else if (orient === 2) {
    lx = outerPx * 0.5;
    ly = outerPx - bezelPx * 0.5;
  } else if (orient === 3) {
    lx = bezelPx * 0.5;
    ly = outerPx * 0.5;
  }

  const pt = project25DPoint(lx, ly, layout, 0.5, m);
  const r = Math.max(2.6, Math.min(4.8, bezelPx * 0.34)) * pt.rowScale;

  ctx.save();
  ctx.fillStyle = BRASS_DECORATIVE.crevice;
  ctx.beginPath();
  ctx.moveTo(pt.x, pt.y - r - 0.8);
  ctx.lineTo(pt.x + r + 0.8, pt.y);
  ctx.lineTo(pt.x, pt.y + r + 0.8);
  ctx.lineTo(pt.x - r - 0.8, pt.y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = BRASS_DECORATIVE.highlight;
  ctx.beginPath();
  ctx.moveTo(pt.x, pt.y - r);
  ctx.lineTo(pt.x + r, pt.y);
  ctx.lineTo(pt.x, pt.y + r);
  ctx.lineTo(pt.x - r, pt.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// 100%-Opaque Angled 2.5D Slatted Cedar Sluice Veil (T5 Zero-Leak Gate — CD-WF1-13, NK-02, W3-S3-07, W3-S2-05)
export function drawVeilShutter(ctx, layout, opts = {}) {
  const { outerPx, bezelPx } = layout;
  const m = compute25DStageMetrics(layout);
  const openProgress = Math.max(0, Math.min(1, Number(opts.openProgress) || 0));
  if (openProgress >= 0.999) return null;
  const latchOffsetY = Number(opts.latchOffsetY) || 0;
  const dailyDateStr = opts.dailyDateStr || '';
  const rot = normalizeRotation(opts.rotation ?? 0);
  const wallStripCanvas = opts.wallStripCanvas || null;
  const stripPlan = opts.wallStripPlan || null;
  const canBlitGrain = Boolean(
    openProgress <= 0.001 &&
    wallStripCanvas &&
    stripPlan &&
    stripPlan.cedarGrainW > 0 &&
    typeof ctx.drawImage === 'function' &&
    typeof ctx.transform === 'function',
  );
  const cgX = stripPlan ? stripPlan.cedarGrainX : 48;
  const cgW = stripPlan ? stripPlan.cedarGrainW : 80;
  const cpH = stripPlan ? stripPlan.cedarPlankH : 6;
  const egY = stripPlan ? stripPlan.cedarEndGrainY : 24;
  const egH = stripPlan ? stripPlan.cedarEndGrainH : 8;

  // When fully closed (openProgress === 0) and not reusing clean cached trayBaseCanvas,
  // paint the exact cube-free cedar workbench + props + extruded tray walls behind the flush lid.
  if (openProgress <= 0.001 && !opts.skipBackdrop) {
    drawCedarTrayBase(ctx, layout, {
      ruleset: opts.ruleset || 'quartz',
      seed: opts.seed,
      tableArtImage: opts.tableArtImage,
      propSpriteImages: opts.propSpriteImages,
      wallStripCanvas,
      wallStripPlan: stripPlan,
    });
  }

  const slideLift = openProgress * (m.planeH * 0.95);
  const lidZ = 2.0 + openProgress * 22;
  const pad = Math.max(2, bezelPx * 0.25);
  const frameW = Math.max(7, Math.min(16, outerPx * 0.044));
  const innerPad = pad + frameW;
  const half = outerPx * 0.5;
  const rotAng = rot * (Math.PI * 0.5);
  const cosR = Math.round(Math.cos(rotAng));
  const sinR = Math.round(Math.sin(rotAng));

  const projectLidPt = (lx, ly) => {
    const dx = lx - half;
    const dy = ly - half;
    const rx = half + dx * cosR - dy * sinR;
    const ry = half + dx * sinR + dy * cosR;
    const p = project25DPoint(rx, ry, layout, lidZ, m);
    return { x: p.x, y: p.y - slideLift, rowScale: p.rowScale };
  };
  const projectLidQuad = (x0, y0, x1, y1) => [
    projectLidPt(x0, y0),
    projectLidPt(x1, y0),
    projectLidPt(x1, y1),
    projectLidPt(x0, y1),
  ];

  const qTop = projectRectQuad(pad, pad, outerPx - pad, outerPx - pad, layout, lidZ, m);
  const shifted = qTop.map((p) => ({ x: p.x, y: p.y - slideLift }));
  const lidThick = Math.max(5, m.wallFrontH * 0.36);

  let usedGrainStrip = false;

  ctx.save();
  ctx.globalAlpha = 1.0;

  // 1. Extruded front lip of sliding cedar shaker lid with cut end-grain strictly at exposed wood cuts
  const lipSW = shifted[3];
  const lipSE = shifted[2];
  const lipBSW = { x: lipSW.x, y: lipSW.y + lidThick };
  const lipBSE = { x: lipSE.x, y: lipSE.y + lidThick };
  fillQuad(ctx, lipSW, lipSE, lipBSE, lipBSW, '#261B13');
  if (canBlitGrain) {
    if (rot % 2 === 1) {
      // Vertical slats meet the front lip as exposed cut end-grain
      if (blitGrainQuad(ctx, wallStripCanvas, cgX + 6, egY, Math.max(24, cgW - 12), egH, lipSW, lipSE, lipBSE, lipBSW, 0.72)) {
        usedGrainStrip = true;
      }
    } else {
      // Horizontal front rail face between two exposed cut stile end-tenons at SW & SE corners
      const lipSpanX = lipSE.x - lipSW.x;
      const stileLipPx = Math.max(6, Math.min(lipSpanX * 0.12, frameW * 1.1));
      const tL = Math.min(0.2, stileLipPx / Math.max(1, lipSpanX));
      const midLTop = { x: lipSW.x + lipSpanX * tL, y: lipSW.y + (lipSE.y - lipSW.y) * tL };
      const midRTop = { x: lipSE.x - lipSpanX * tL, y: lipSE.y - (lipSE.y - lipSW.y) * tL };
      const midLBot = { x: midLTop.x, y: midLTop.y + lidThick };
      const midRBot = { x: midRTop.x, y: midRTop.y + lidThick };
      if (blitGrainQuad(ctx, wallStripCanvas, cgX + 4, 2 * cpH, Math.max(24, cgW - 8), cpH, midLTop, midRTop, midRBot, midLBot, 0.62)) {
        usedGrainStrip = true;
      }
      blitGrainQuad(ctx, wallStripCanvas, cgX + 4, egY, Math.max(16, Math.floor(cgW * 0.45)), egH, lipSW, midLTop, midLBot, lipBSW, 0.75);
      blitGrainQuad(ctx, wallStripCanvas, cgX + 28, egY, Math.max(16, Math.floor(cgW * 0.45)), egH, midRTop, lipSE, lipBSE, midRBot, 0.75);
    }
  }
  ctx.strokeStyle = '#150E09';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(lipBSW.x, lipBSW.y - 0.5);
  ctx.lineTo(lipBSE.x, lipBSE.y - 0.5);
  ctx.stroke();

  // 2. 100%-opaque trapezoidal cedar lid body clipped cleanly so turned slats & mitered frame follow perspective
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(shifted[0].x, shifted[0].y);
  ctx.lineTo(shifted[1].x, shifted[1].y);
  ctx.lineTo(shifted[2].x, shifted[2].y);
  ctx.lineTo(shifted[3].x, shifted[3].y);
  ctx.closePath();
  ctx.fillStyle = CEDAR.frame;
  ctx.fill();
  ctx.clip();

  // 2a. 7 individual cedar slats rotated with the turned tray — staggered plank lanes, smooth tonal figure & crisp continuous fibers
  const slatCount = 7;
  const slatColors = ['#3B2D21', '#423326', '#35281D', '#3F3024', '#382A1F', '#433426', '#36291E'];
  const slatPlankOrder = [0, 1, 2, 3, 0, 1, 2];
  const slatSxOffs = [0, 14, 6, 18, 10, 4, 16];
  const slatSw = Math.max(24, cgW - 22);
  const innerSpan = outerPx - 2 * innerPad;
  const slatH = innerSpan / slatCount;
  const slatQuads = new Array(slatCount);
  for (let i = 0; i < slatCount; i++) {
    const ly0 = innerPad + i * slatH;
    const ly1 = innerPad + (i + 1) * slatH;
    const sq = projectLidQuad(innerPad, ly0, outerPx - innerPad, ly1);
    slatQuads[i] = sq;
    fillQuad(ctx, sq[0], sq[1], sq[2], sq[3], slatColors[i % slatColors.length]);
    if (canBlitGrain) {
      const pIdx = slatPlankOrder[i % slatPlankOrder.length];
      const sx = cgX + slatSxOffs[i % slatSxOffs.length];
      if (blitGrainQuad(ctx, wallStripCanvas, sx, pIdx * cpH, slatSw, cpH, sq[0], sq[1], sq[2], sq[3], 0.68)) {
        usedGrainStrip = true;
      }
    }
  }
  // Batched crisp continuous longitudinal cedar fibers (2 strokes instead of 21, 0 gradients!)
  ctx.strokeStyle = 'rgba(22, 15, 9, 0.26)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  for (let i = 0; i < slatCount; i++) {
    const ly0 = innerPad + i * slatH;
    const phase = (i * 1.73 + 0.4) % (Math.PI * 2);
    for (const f of [0, 2]) {
      const fyBase = ly0 + slatH * (0.22 + f * 0.27);
      const amp = slatH * 0.055;
      for (let s = 0; s <= 4; s++) {
        const u = s / 4;
        const pt = projectLidPt(innerPad + u * innerSpan, fyBase + Math.sin(u * Math.PI * 2.0 + phase + f * 1.4) * amp);
        if (s === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
    }
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(96, 76, 56, 0.20)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let i = 0; i < slatCount; i++) {
    const ly0 = innerPad + i * slatH;
    const phase = (i * 1.73 + 0.4) % (Math.PI * 2);
    const fyBase = ly0 + slatH * 0.49;
    const amp = slatH * 0.085;
    for (let s = 0; s <= 4; s++) {
      const u = s / 4;
      const pt = projectLidPt(innerPad + u * innerSpan, fyBase + Math.sin(u * Math.PI * 2.0 + phase + 1.4) * amp);
      if (s === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
  }
  ctx.stroke();

  // Batched subtle NW slat bevel shoulder highlights & recessed tongue-and-groove V-bevel seams
  ctx.strokeStyle = 'rgba(86, 67, 50, 0.42)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let i = 0; i < slatCount; i++) {
    const sq = slatQuads[i];
    ctx.moveTo(sq[0].x, sq[0].y);
    ctx.lineTo(sq[1].x, sq[1].y);
  }
  ctx.stroke();

  ctx.strokeStyle = CEDAR.well;
  ctx.lineWidth = 1.65;
  if (openProgress <= 0.001) {
    for (let i = 0; i < slatCount; i++) {
      const sq = slatQuads[i];
      ctx.beginPath();
      ctx.moveTo(sq[3].x, sq[3].y);
      ctx.lineTo(sq[2].x, sq[2].y);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    for (let i = 0; i < slatCount; i++) {
      const sq = slatQuads[i];
      ctx.moveTo(sq[3].x, sq[3].y);
      ctx.lineTo(sq[2].x, sq[2].y);
    }
    ctx.stroke();
  }

  // 2b. Mitered outer cedar lid frame (4 distinct rails with grain strictly aligned along each rail + 45° miters)
  const oNW = projectLidPt(pad, pad);
  const oNE = projectLidPt(outerPx - pad, pad);
  const oSE = projectLidPt(outerPx - pad, outerPx - pad);
  const oSW = projectLidPt(pad, outerPx - pad);
  const iNW = projectLidPt(innerPad, innerPad);
  const iNE = projectLidPt(outerPx - innerPad, innerPad);
  const iSE = projectLidPt(outerPx - innerPad, outerPx - innerPad);
  const iSW = projectLidPt(innerPad, outerPx - innerPad);

  const frameRails = [
    { quad: [oNW, oNE, iNE, iNW], base: '#433326', plank: 1, sxOff: 4 },
    { quad: [oSW, oSE, iSE, iSW], base: '#34271D', plank: 2, sxOff: 12 },
    { quad: [oNW, oSW, iSW, iNW], base: '#3F3023', plank: 3, sxOff: 8 },
    { quad: [oNE, oSE, iSE, iNE], base: '#31241B', plank: 0, sxOff: 16 },
  ];
  for (let r = 0; r < frameRails.length; r++) {
    const fr = frameRails[r];
    fillQuad(ctx, fr.quad[0], fr.quad[1], fr.quad[2], fr.quad[3], fr.base);
    if (canBlitGrain) {
      if (blitGrainQuad(ctx, wallStripCanvas, cgX + fr.sxOff, fr.plank * cpH, slatSw, cpH, fr.quad[0], fr.quad[1], fr.quad[2], fr.quad[3], 0.65)) {
        usedGrainStrip = true;
      }
    }
  }
  // Recessed inner panel groove framing the 7 slats + 45° miter join seams
  strokeQuad(ctx, iNW, iNE, iSE, iSW, '#1C140E', 1.35);
  ctx.strokeStyle = 'rgba(18, 12, 8, 0.62)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(oNW.x, oNW.y); ctx.lineTo(iNW.x, iNW.y);
  ctx.moveTo(oNE.x, oNE.y); ctx.lineTo(iNE.x, iNE.y);
  ctx.moveTo(oSE.x, oSE.y); ctx.lineTo(iSE.x, iSE.y);
  ctx.moveTo(oSW.x, oSW.y); ctx.lineTo(iSW.x, iSW.y);
  ctx.stroke();

  // Matte aged-brass side-rail tracks nested inside mitered lid stiles following the turned tray
  const trackW = Math.max(2.5, Math.min(4.2, bezelPx * 0.34));
  for (const tx of [pad + 2, outerPx - pad - 2 - trackW]) {
    const tq = projectLidQuad(tx, innerPad, tx + trackW, outerPx - innerPad);
    fillQuad(ctx, tq[0], tq[1], tq[2], tq[3], '#63533A');
  }

  // 3. Four-Point Dark Fired-Enamel Compass Medallion (W3-S2-05, NK-02, W3-S3-07)
  // Deep enameled slate dial + recessed dark inset rim + engraved chapter ring + two-tone faceted brass needle + tiny NW glazed glint
  const compassDialHex = '#181E1C';
  const compassDialRimHex = '#101514';
  const compassBrassRimHex = '#746243';
  const compassBrassShadeHex = '#4E402B';
  const compassNeedleHex = '#84704C'; // grayLuma = 113.9 < 120; 3.54:1 vs #181E1C; 2.81:1 <= 3.5:1 vs cedar

  const compassLocalY = outerPx * 0.43;
  const cp = projectLidPt(half, compassLocalY);
  const cx = cp.x;
  const cy = cp.y;
  const compassR = Math.max(17, Math.min(48, m.bottomW * 0.118)) * cp.rowScale;
  const compassRy = compassR * 0.88;
  const northDirPt = projectLidPt(half, compassLocalY - outerPx * 0.11);
  const eastDirPt = projectLidPt(half + outerPx * 0.11, compassLocalY);
  const ndx = northDirPt.x - cx;
  const ndy = northDirPt.y - cy;
  const nLen = Math.hypot(ndx, ndy) || 1;
  const nux = ndx / nLen;
  const nuy = ndy / nLen;
  const edx = eastDirPt.x - cx;
  const edy = eastDirPt.y - cy;
  const eLen = Math.hypot(edx, edy) || 1;
  const eux = edx / eLen;
  const euy = edy / eLen;

  // Recessed dark cedar mortise seat immediately beneath brass compass bezel
  ctx.fillStyle = 'rgba(14, 9, 5, 0.58)';
  ctx.beginPath();
  traceEllipseSafe(ctx, cx + 1.0, cy + 1.4, compassR * 1.08, compassRy * 1.08, 0);
  ctx.fill();

  // Outer brushed-brass bezel casing
  ctx.fillStyle = compassBrassRimHex;
  ctx.beginPath();
  traceEllipseSafe(ctx, cx, cy, compassR * 1.02, compassRy * 1.02, 0);
  ctx.fill();

  // Dark recessed inset bezel shadow ring separating brass frame from fired enamel dial
  ctx.fillStyle = '#1B140E';
  ctx.beginPath();
  traceEllipseSafe(ctx, cx, cy, compassR * 0.90, compassRy * 0.90, 0);
  ctx.fill();

  // Outer dark enameled rim band + deep slate fired-enamel dial plate (maxGray << 120)
  ctx.fillStyle = compassDialRimHex;
  ctx.beginPath();
  traceEllipseSafe(ctx, cx, cy, compassR * 0.84, compassRy * 0.84, 0);
  ctx.fill();
  ctx.fillStyle = compassDialHex;
  ctx.beginPath();
  traceEllipseSafe(ctx, cx, cy, compassR * 0.72, compassRy * 0.72, 0);
  ctx.fill();

  // Fine engraved chapter ring & 12 hairline radial ticks inside the inset bezel
  ctx.strokeStyle = 'rgba(116, 98, 67, 0.52)';
  ctx.lineWidth = Math.max(0.75, compassR * 0.032);
  ctx.beginPath();
  traceEllipseSafe(ctx, cx, cy, compassR * 0.78, compassRy * 0.78, 0);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(130, 112, 78, 0.48)';
  ctx.lineWidth = Math.max(0.7, compassR * 0.028);
  ctx.beginPath();
  for (let t = 0; t < 12; t++) {
    const a = (t * Math.PI) / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const innerMul = t % 3 === 0 ? 0.67 : 0.73;
    ctx.moveTo(cx + ca * compassR * innerMul, cy + sa * compassRy * innerMul);
    ctx.lineTo(cx + ca * compassR * 0.82, cy + sa * compassRy * 0.82);
  }
  ctx.stroke();

  // Tiny low-key glazed reflection strictly inside NW quadrant of the fired enamel dome
  ctx.save();
  ctx.strokeStyle = 'rgba(196, 214, 208, 0.24)';
  ctx.lineWidth = Math.max(1.2, compassR * 0.068);
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(cx, cy, compassR * 0.58, compassRy * 0.58, 0, -Math.PI * 0.82, -Math.PI * 0.58);
  } else {
    ctx.arc(cx, cy, compassR * 0.56, -Math.PI * 0.82, -Math.PI * 0.58);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(208, 222, 216, 0.22)';
  ctx.beginPath();
  ctx.arc(cx - compassR * 0.42, cy - compassRy * 0.36, Math.max(1.0, compassR * 0.048), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4-point faceted cardinal star rays following tray turn (two-tone bevel spine reads sharply at 320px)
  const northTip = { x: cx + nux * compassR * 1.06, y: cy + nuy * compassR * 1.06 };
  const southTip = { x: cx - nux * compassR * 0.84, y: cy - nuy * compassR * 0.84 };
  const eastTip = { x: cx + eux * compassR * 0.84, y: cy + euy * compassR * 0.84 };
  const westTip = { x: cx - eux * compassR * 0.84, y: cy - euy * compassR * 0.84 };
  const wRay = compassR * 0.16;

  // Shaded half of S/E/W rays
  ctx.fillStyle = compassBrassShadeHex;
  ctx.beginPath();
  ctx.moveTo(southTip.x, southTip.y); ctx.lineTo(cx, cy); ctx.lineTo(cx - eux * wRay, cy - euy * wRay); ctx.closePath();
  ctx.moveTo(eastTip.x, eastTip.y); ctx.lineTo(cx, cy); ctx.lineTo(cx - nux * wRay, cy - nuy * wRay); ctx.closePath();
  ctx.moveTo(westTip.x, westTip.y); ctx.lineTo(cx, cy); ctx.lineTo(cx - nux * wRay, cy - nuy * wRay); ctx.closePath();
  ctx.fill();

  // Lit half of S/E/W rays
  ctx.fillStyle = '#7A6848';
  ctx.beginPath();
  ctx.moveTo(southTip.x, southTip.y); ctx.lineTo(cx, cy); ctx.lineTo(cx + eux * wRay, cy + euy * wRay); ctx.closePath();
  ctx.moveTo(eastTip.x, eastTip.y); ctx.lineTo(cx, cy); ctx.lineTo(cx + nux * wRay, cy + nuy * wRay); ctx.closePath();
  ctx.moveTo(westTip.x, westTip.y); ctx.lineTo(cx, cy); ctx.lineTo(cx + nux * wRay, cy + nuy * wRay); ctx.closePath();
  ctx.fill();

  // Distinct faceted North index arrowhead/diamond silhouette (burnished brass catch keeping maxGray < 120)
  const nShoulderR = {
    x: cx + eux * wRay * 1.32 + nux * compassR * 0.14,
    y: cy + euy * wRay * 1.32 + nuy * compassR * 0.14,
  };
  const nShoulderL = {
    x: cx - eux * wRay * 1.32 + nux * compassR * 0.14,
    y: cy - euy * wRay * 1.32 + nuy * compassR * 0.14,
  };
  ctx.fillStyle = compassBrassShadeHex;
  ctx.beginPath();
  ctx.moveTo(northTip.x, northTip.y);
  ctx.lineTo(nShoulderR.x, nShoulderR.y);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = compassNeedleHex;
  ctx.beginPath();
  ctx.moveTo(northTip.x, northTip.y);
  ctx.lineTo(nShoulderL.x, nShoulderL.y);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fill();

  // Center jewel pivot socket + burnished pin
  ctx.fillStyle = '#1E1710';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(2.1, compassR * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = compassNeedleHex;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1.1, compassR * 0.065), 0, Math.PI * 2);
  ctx.fill();

  // 4. Matte-Brass Pull Latch with Dull Thumb-Rub Patina & Compressed Contact Shade (W3-S2-05, W3-S3-05, W3-S4-06)
  const pullLocalW = Math.max(40, outerPx * 0.24);
  const pullLocalH = Math.max(11, outerPx * 0.056);
  const pullLocalY = outerPx - bezelPx - 14 + latchOffsetY;
  // Subtle dull thumb-rub patina on cedar slat immediately above/around latch (<= 1.35:1, zero gradients)
  const rubQ = projectLidQuad(
    half - pullLocalW * 0.62,
    pullLocalY - pullLocalH * 1.15,
    half + pullLocalW * 0.62,
    pullLocalY + pullLocalH * 0.75,
  );
  fillQuad(ctx, rubQ[0], rubQ[1], rubQ[2], rubQ[3], 'rgba(92, 72, 52, 0.11)');
  // Tight compressed contact shadow grounded on the cedar slat directly under/SE of the pull escutcheon
  const pullShadowQ = projectLidQuad(
    half - pullLocalW * 0.5 - 3,
    pullLocalY - pullLocalH * 0.5 + 1.5,
    half + pullLocalW * 0.5 + 3.5,
    pullLocalY + pullLocalH * 0.5 + 5.5,
  );
  const pullCreviceQ = projectLidQuad(
    half - pullLocalW * 0.5 - 1.5,
    pullLocalY + pullLocalH * 0.15,
    half + pullLocalW * 0.5 + 2.0,
    pullLocalY + pullLocalH * 0.5 + 3.2,
  );
  fillQuad(ctx, pullShadowQ[0], pullShadowQ[1], pullShadowQ[2], pullShadowQ[3], 'rgba(14, 9, 5, 0.52)');
  fillQuad(ctx, pullCreviceQ[0], pullCreviceQ[1], pullCreviceQ[2], pullCreviceQ[3], 'rgba(10, 6, 3, 0.72)');

  const pullOuterQ = projectLidQuad(
    half - pullLocalW * 0.5 - 2,
    pullLocalY - pullLocalH * 0.5 - 2,
    half + pullLocalW * 0.5 + 2,
    pullLocalY + pullLocalH * 0.5 + 2,
  );
  const pullBodyQ = projectLidQuad(
    half - pullLocalW * 0.5,
    pullLocalY - pullLocalH * 0.5,
    half + pullLocalW * 0.5,
    pullLocalY + pullLocalH * 0.5,
  );
  const pullArchUnderQ = projectLidQuad(
    half - pullLocalW * 0.34,
    pullLocalY - pullLocalH * 0.04,
    half + pullLocalW * 0.34,
    pullLocalY + pullLocalH * 0.38,
  );
  // Narrowed upper pull bevel ridge catch (18% height instead of 40% broad bar)
  const pullHiQ = projectLidQuad(
    half - pullLocalW * 0.36,
    pullLocalY - pullLocalH * 0.40,
    half + pullLocalW * 0.36,
    pullLocalY - pullLocalH * 0.22,
  );
  fillQuad(ctx, pullOuterQ[0], pullOuterQ[1], pullOuterQ[2], pullOuterQ[3], BRASS_DECORATIVE.screwRecess);
  fillQuad(ctx, pullBodyQ[0], pullBodyQ[1], pullBodyQ[2], pullBodyQ[3], BRASS_DECORATIVE.plateBase);
  fillQuad(ctx, pullArchUnderQ[0], pullArchUnderQ[1], pullArchUnderQ[2], pullArchUnderQ[3], '#2B2116');
  fillQuad(ctx, pullHiQ[0], pullHiQ[1], pullHiQ[2], pullHiQ[3], compassNeedleHex);
  // Two recessed countersunk slotted escutcheon fasteners flanking the pull arch
  const rivetOff = pullLocalW * 0.42;
  const rivetR = Math.max(1.2, Math.min(2.1, pullLocalH * 0.15));
  for (const [rx, rAng] of [[half - rivetOff, 0.42], [half + rivetOff, 1.26]]) {
    const rp = projectLidPt(rx, pullLocalY);
    const rr = rivetR * rp.rowScale;
    ctx.fillStyle = BRASS_DECORATIVE.screwRecess;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rr * 1.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = BRASS_DECORATIVE.plateShaded;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rr * 0.78, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = BRASS_DECORATIVE.screwSlot;
    ctx.lineWidth = Math.max(0.7, rr * 0.35);
    ctx.beginPath();
    ctx.moveTo(rp.x - Math.cos(rAng) * rr * 0.68, rp.y - Math.sin(rAng) * rr * 0.68);
    ctx.lineTo(rp.x + Math.cos(rAng) * rr * 0.68, rp.y + Math.sin(rAng) * rr * 0.68);
    ctx.stroke();
  }
  const pullCenter = projectLidPt(half, pullLocalY);

  // Upright Daily nameplate plaque positioned cleanly in lower-center clear of turned compass & pull (W3-S3-07)
  if (dailyDateStr) {
    const dpY = rot === 2 ? outerPx * 0.77 : outerPx * 0.73;
    const dp = project25DPoint(half, dpY, layout, lidZ, m);
    const px = dp.x;
    const py = dp.y - slideLift;
    const fontPx = Math.max(10, Math.round(m.bottomW * 0.032));
    const plaqueW = Math.min(m.bottomW * 0.58, Math.max(126, fontPx * 13.5));
    const plaqueH = Math.max(18, fontPx + 8);
    ctx.fillStyle = '#2A1F16';
    ctx.fillRect(px - plaqueW * 0.5, py - plaqueH * 0.5, plaqueW, plaqueH);
    ctx.strokeStyle = 'rgba(122, 102, 68, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(px - plaqueW * 0.5 + 0.5, py - plaqueH * 0.5 + 0.5, plaqueW - 1, plaqueH - 1);
    ctx.fillStyle = 'rgba(176, 162, 134, 0.92)';
    ctx.font = `700 ${fontPx}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`DAILY · ${dailyDateStr}`, px, py + 0.5);
  }

  ctx.restore();
  // Quiet NW timber bevel + SE shadow along mitered lid outer perimeter
  ctx.strokeStyle = '#53402F';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(shifted[3].x, shifted[3].y);
  ctx.lineTo(shifted[0].x, shifted[0].y);
  ctx.lineTo(shifted[1].x, shifted[1].y);
  ctx.stroke();
  ctx.strokeStyle = '#1E150F';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(shifted[1].x, shifted[1].y);
  ctx.lineTo(shifted[2].x, shifted[2].y);
  ctx.lineTo(shifted[3].x, shifted[3].y);
  ctx.stroke();
  ctx.restore();

  return {
    rotation: rot,
    slatOrientation: rot % 2 === 0 ? 'horizontal' : 'vertical',
    compassCenter: { x: cx, y: cy },
    northTip,
    pullCenter: { x: pullCenter.x, y: pullCenter.y },
    usedGrainStrip,
    hasMiteredFrame: true,
    hasCutEndGrain: true,
    hasPullContactShade: true,
    hasInsetCompassRing: true,
    hasEnamelGlint: true,
    compassDialHex,
    compassNeedleHex,
  };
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
    drawOctagonBevel(ctx, cx, cy, tile, 0, state, { ...MATERIAL_PARAMS, outerCut:layout.outerCut });
  }
  ctx.restore();
  return { statesBaked: CUBE_STATES.length, tilePx: tile, cubeSize: layout.cubeSize };
}

function drawSingleGlyph(ctx, face, cx, cy, boxPx, opts) {
  const isAssay = Boolean(opts.isAssay);
  const isCompactAssay = Boolean(opts.isCompactAssay);
  const microDeboss = Boolean(opts.microDeboss) && !isAssay;
  const ink = isAssay ? QUARTZ_STATES.assay_dim.glyphInk : QUARTZ_STATES.idle.glyphInk;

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
  const microDeboss = layout.microDebossEnabled;

  activeCtx.save();
  activeCtx.clearRect(0, 0, plan.activeGlyphAtlasW, plan.activeGlyphAtlasH);
  for (let i = 0; i < GLYPH_FACES.length; i++) {
    const col = i % plan.glyphCols;
    const row = Math.floor(i / plan.glyphCols);
    const cx = col * plan.activeGlyphPx + plan.activeGlyphPx * 0.5;
    const cy = row * plan.activeGlyphPx + plan.activeGlyphPx * 0.5;
    drawSingleGlyph(activeCtx, GLYPH_FACES[i], cx, cy, plan.activeGlyphPx, {
      isAssay: false, isCompactAssay: false, microDeboss, cubeSize: layout.cubeSize,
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
      isAssay: true, isCompactAssay: layout.compactAssay, microDeboss, cubeSize: layout.cubeSize,
    });
  }
  assayCtx.restore();

  return { glyphsBaked: GLYPH_FACES.length, microDeboss };
}

// W3-S4-03 / W3-S2-08 / W3-S5-04: Bounded pre-baked quartz wall strip palettes (0.00% amethyst)
export const WALL_STRIP_PALETTES = Object.freeze([
  // 0: clear Mount Ida quartz (idle)
  { id: 'clear', frontTop: '#CCDCE2', frontBot: '#93A6AE', leftBevel: '#E0EDF2', rightBevel: '#7E9199', rimEdge: '#5B6D74' },
  // 1: thermal teal vein / active / bridge
  { id: 'vein', frontTop: '#C5E0DB', frontBot: '#8EB8B2', leftBevel: '#DDF0EC', rightBevel: '#76A09A', rimEdge: '#174A54' },
  // 2: assay_path_lit
  { id: 'assay_lit', frontTop: '#DCECE8', frontBot: '#AEC6C1', leftBevel: '#EDF6F4', rightBevel: '#94AEA8', rimEdge: '#516662' },
  // 3: assay_dim (strictly flat matte)
  { id: 'assay_dim', frontTop: '#7E837B', frontBot: '#686D66', leftBevel: '#878C84', rightBevel: '#6E736C', rimEdge: '#5B605A' },
]);

export function resolveWallStripClass(state) {
  if (state === 'assay_dim') return 3;
  if (state === 'assay_path_lit') return 2;
  if (
    state === 'vein_2x' ||
    state === 'active_body' ||
    state === 'active_head' ||
    state === 'bridge_3x' ||
    state === 'bridge_3x_head'
  ) {
    return 1;
  }
  return 0;
}

// Bake 4 quartz surface classes x 3 NW lighting columns + 4 weathered cedar plank lanes + 1 cut end-grain lane once during rebuildAtlases()
export function bakeWallStripAtlas(ctx, plan) {
  const colW = plan.wallStripColW || 4;
  const h = plan.wallStripH || 32;
  ctx.save();
  ctx.clearRect(0, 0, plan.wallStripW, h);
  for (let c = 0; c < WALL_STRIP_PALETTES.length; c++) {
    const p = WALL_STRIP_PALETTES[c];
    const baseX = c * 3 * colW;
    // Column 0: NW sunlit bevel wall
    const gSun = makeLinearGrad(ctx, 0, 0, 0, h, [[0, p.leftBevel], [0.65, p.frontTop], [1, p.rimEdge]], p.leftBevel);
    ctx.fillStyle = gSun;
    ctx.fillRect(baseX, 0, colW, h);
    // Column 1: Front mineral body wall
    const gFront = makeLinearGrad(ctx, 0, 0, 0, h, [[0, p.frontTop], [0.55, p.frontBot], [1, p.rimEdge]], p.frontTop);
    ctx.fillStyle = gFront;
    ctx.fillRect(baseX + colW, 0, colW, h);
    // Column 2: SE shaded crystal depth wall
    const gShade = makeLinearGrad(ctx, 0, 0, 0, h, [[0, p.rightBevel], [0.65, p.frontBot], [1, p.rimEdge]], p.rightBevel);
    ctx.fillStyle = gShade;
    ctx.fillRect(baseX + colW * 2, 0, colW, h);

    // W1-S5-07 + W3-S4-03: Bake subtle internal refraction bands directly into active quartz columns (0 per-frame strokes!)
    // assay_dim (c === 3) stays strictly flat-matte per CD-WF3-06.
    if (c < 3) {
      // Crisp cool-sky upper catch sliver along NW & front shoulder crease
      ctx.fillStyle = 'rgba(245, 252, 255, 0.52)';
      ctx.fillRect(baseX, 0, colW * 2, Math.max(2, Math.round(h * 0.08)));
      // Warm cedar pocket-base bounce along seated lower wall band
      const bounceH = Math.max(3, Math.round(h * 0.16));
      ctx.fillStyle = 'rgba(72, 50, 32, 0.24)';
      ctx.fillRect(baseX + colW, Math.max(0, h - bounceH - 2), colW, bounceH);
    }
    // Lower separation rim baked directly into bottom edge of all 3 columns
    ctx.fillStyle = p.rimEdge;
    ctx.fillRect(baseX, Math.max(0, h - 2), colW * 3, 2);
  }

  // W3-S2-05: 4 weathered Ouachita cedar plank lanes (longitudinal fiber grain) + 1 cut end-grain lane (0 shadowBlur!)
  const cgX = plan.cedarGrainX || 48;
  const cgW = plan.cedarGrainW || Math.max(0, (plan.wallStripW || 128) - cgX);
  const plankCount = plan.cedarPlankCount || 4;
  const plankH = plan.cedarPlankH || 6;
  const endY = plan.cedarEndGrainY || plankCount * plankH;
  const endH = plan.cedarEndGrainH || Math.max(0, h - endY);
  let cedarPlanksBaked = 0;
  let endGrainBaked = false;

  if (cgW > 0) {
    const plankPalettes = [
      { stops: [[0, '#382A1F'], [0.28, '#453426'], [0.58, '#3A2C20'], [0.82, '#473628'], [1, '#36291E']], early: 'rgba(92, 72, 54, 0.24)', late: 'rgba(24, 16, 10, 0.28)' },
      { stops: [[0, '#443426'], [0.24, '#3B2D21'], [0.54, '#4A392A'], [0.78, '#3E2F23'], [1, '#433325']], early: 'rgba(98, 76, 56, 0.22)', late: 'rgba(28, 19, 12, 0.26)' },
      { stops: [[0, '#33261B'], [0.32, '#3D2E22'], [0.64, '#302319'], [0.88, '#3F3024'], [1, '#34271C']], early: 'rgba(84, 65, 48, 0.24)', late: 'rgba(20, 14, 9, 0.30)' },
      { stops: [[0, '#3F3124'], [0.22, '#493829'], [0.50, '#382A1F'], [0.76, '#463527'], [1, '#3B2D21']], early: 'rgba(94, 73, 55, 0.22)', late: 'rgba(24, 16, 10, 0.26)' },
    ];
    for (let p = 0; p < plankCount; p++) {
      const py = p * plankH;
      if (py + plankH > h) break;
      const pal = plankPalettes[p % plankPalettes.length];
      const plankGrad = makeLinearGrad(ctx, cgX, py, cgX + cgW, py, pal.stops, pal.stops[0][1]);
      ctx.fillStyle = plankGrad;
      ctx.fillRect(cgX, py, cgW, plankH);

      // Soft continuous earlywood/latewood longitudinal ribbons (zero blocky pixel steps when upscaled!)
      ctx.fillStyle = pal.early;
      ctx.fillRect(cgX, py + 1, cgW, 1);
      ctx.fillStyle = pal.late;
      ctx.fillRect(cgX, py + Math.min(plankH - 1, 3), cgW, 1);
      if (plankH >= 6) {
        ctx.fillStyle = pal.early;
        ctx.fillRect(cgX, py + 4, cgW, 1);
      }
      cedarPlanksBaked++;
    }

    // Cut end-grain lane (smooth cross-cut growth-ring modulation strictly for cut timber faces)
    if (endH > 0 && endY < h) {
      const endGrad = makeLinearGrad(
        ctx, cgX, endY, cgX + cgW, endY,
        [[0, '#271C13'], [0.25, '#35271C'], [0.5, '#241A12'], [0.75, '#37281D'], [1, '#261B13']],
        '#281D14',
      );
      ctx.fillStyle = endGrad;
      ctx.fillRect(cgX, endY, cgW, endH);
      for (let x = 0; x < cgW; x += 2) {
        const wave = Math.sin((x + 3) * 0.42);
        const yOff = Math.floor(((wave + 1) * 0.5) * Math.max(1, endH - 2));
        ctx.fillStyle = x % 4 === 0 ? 'rgba(72, 54, 39, 0.45)' : 'rgba(20, 13, 8, 0.48)';
        ctx.fillRect(cgX + x, endY + yOff, 2, 1);
      }
      endGrainBaked = true;
    }
  }

  ctx.restore();
  return {
    classesBaked: WALL_STRIP_PALETTES.length,
    cedarPlanksBaked,
    endGrainBaked,
    width: plan.wallStripW,
    height: h,
  };
}

function appendCubeShadowPath(ctx, cx, cy, drawW, drawH, extrudeH, outerCut, liftOffset, topPoly) {
  const shDx = Math.max(1.8, extrudeH * 0.32) + liftOffset * 0.9;
  const shDy = extrudeH + Math.max(1.4, extrudeH * 0.26) + liftOffset * 1.1;
  if (topPoly) {
    ctx.moveTo(topPoly[0].x + shDx, topPoly[0].y + shDy);
    for (let i = 1; i < 8; i++) {
      ctx.lineTo(topPoly[i].x + shDx, topPoly[i].y + shDy);
    }
  } else {
    const chamferX = drawW * outerCut;
    const chamferY = drawH * outerCut;
    const hw = drawW * 0.5;
    const hh = drawH * 0.5;
    ctx.moveTo(cx - hw + chamferX + shDx, cy - hh + shDy);
    ctx.lineTo(cx + hw - chamferX + shDx, cy - hh + shDy);
    ctx.lineTo(cx + hw + shDx, cy - hh + chamferY + shDy);
    ctx.lineTo(cx + hw + shDx, cy + hh - chamferY + shDy);
    ctx.lineTo(cx + hw - chamferX + shDx, cy + hh + shDy);
    ctx.lineTo(cx - hw + chamferX + shDx, cy + hh + shDy);
    ctx.lineTo(cx - hw + shDx, cy + hh - chamferY + shDy);
    ctx.lineTo(cx - hw + shDx, cy - hh + chamferY + shDy);
  }
  ctx.closePath();
}

// Batched floor-plane drop shadow pass (replaces 25 per-cube save/fill/restore ops with 1-3 batched fills)
function drawBatchedCubeShadows(ctx, items, outerCut) {
  if (!items || !items.length) return;
  ctx.save();
  ctx.fillStyle = CEDAR.pocketShadow;
  // Quantize shadow alpha to 0.04 steps so all settled/rotating cubes share 1 single fill()
  const buckets = new Map();
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const liftOffset = it.shadowShift || 0;
    const settledTightness = Math.max(0, 1 - Math.min(1, Math.abs(liftOffset) / 6));
    const rawAlpha = (0.38 + 0.12 * settledTightness) * (it.shadowAlpha != null ? it.shadowAlpha : 1);
    const qKey = Math.round(rawAlpha * 25);
    let list = buckets.get(qKey);
    if (!list) {
      list = [];
      buckets.set(qKey, list);
    }
    list.push(it);
  }
  for (const [qKey, group] of buckets) {
    ctx.globalAlpha = qKey / 25;
    ctx.beginPath();
    for (let k = 0; k < group.length; k++) {
      const it = group[k];
      appendCubeShadowPath(ctx, it.cx, it.cy, it.drawW, it.drawH, it.extrudeH, outerCut, it.shadowShift || 0, it.topPoly);
    }
    ctx.fill();
  }
  ctx.restore();
}

// Batched mid-turn topPoly extruded quartz walls (0 per-edge affine drawImage, 0 gradients, screen-fixed 315° NW light!)
function drawBatchedRotatedWalls(ctx, items) {
  if (!items || !items.length) return;
  const light = LIGHTING.dir;
  // Buckets per wall class (0..3): NW leftBevel, front body, SE rightBevel (3 clean batched fills, 0 full-board strokes)
  const byClass = [null, null, null, null];

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const topPoly = it.topPoly;
    const extrudeH = it.extrudeH;
    if (!topPoly || extrudeH <= 0.5) continue;
    const clsIdx = resolveWallStripClass(it.state);
    let b = byClass[clsIdx];
    if (!b) {
      b = { left: [], front: [], right: [] };
      byClass[clsIdx] = b;
    }

    for (let i = 0; i < 8; i++) {
      const p0 = topPoly[i];
      const p1 = topPoly[(i + 1) & 7];
      const ex = p1.x - p0.x;
      const ey = p1.y - p0.y;
      // Clockwise Y-down polygon: outward normal is (ey, -ex) / elen; check front-facing ny > 0.05 before hypot
      if (-ex <= 0) continue;
      const elen = Math.hypot(ex, ey);
      if (elen < 1e-4) continue;
      const ny = -ex / elen;
      if (ny <= 0.05) continue;
      const nx = ey / elen;
      const lit = nx * light.x + ny * light.y;

      const target = lit > 0.25 ? b.left : (lit < -0.25 ? b.right : b.front);
      target.push(p0.x, p0.y, p1.x, p1.y, p1.x, p1.y + extrudeH, p0.x, p0.y + extrudeH);
    }
  }

  const fillQuadBatch = (arr, color) => {
    if (!arr.length) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i += 8) {
      ctx.moveTo(arr[i], arr[i + 1]);
      ctx.lineTo(arr[i + 2], arr[i + 3]);
      ctx.lineTo(arr[i + 4], arr[i + 5]);
      ctx.lineTo(arr[i + 6], arr[i + 7]);
      ctx.closePath();
    }
    ctx.fill();
  };

  for (let c = 0; c < 4; c++) {
    const b = byClass[c];
    if (!b) continue;
    const pal = WALL_STRIP_PALETTES[c];
    fillQuadBatch(b.left, pal.leftBevel);
    fillQuadBatch(b.front, pal.frontBot);
    fillQuadBatch(b.right, pal.rightBevel);
  }
}

// Batched non-rotating (settled/rest/Assay) extruded quartz walls reusing pre-baked wallStripCanvas (0 per-frame gradients!)
function drawBatchedSettledWalls(ctx, items, outerCut, wallStripCanvas, wallStripColW, wallStripH) {
  if (!items || !items.length) return;
  const byClass = [null, null, null, null];
  const centerStrips = [];

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    const extrudeH = it.extrudeH;
    if (extrudeH <= 0.5) continue;
    const clsIdx = resolveWallStripClass(it.state);
    let b = byClass[clsIdx];
    if (!b) {
      b = { left: [], right: [], frontTop: [], frontBot: [], rim: [] };
      byClass[clsIdx] = b;
    }
    const hw = it.drawW * 0.5;
    const hh = it.drawH * 0.5;
    const chX = it.drawW * outerCut;
    const chY = it.drawH * outerCut;
    const xSW = it.cx - hw;
    const ySW = it.cy + hh - chY;
    const xBL = xSW + chX;
    const yBot = it.cy + hh;
    const xBR = it.cx + hw - chX;
    const xSE = it.cx + hw;

    b.left.push(xSW, ySW, xBL, yBot, xBL, yBot + extrudeH, xSW, ySW + extrudeH);
    b.right.push(xBR, yBot, xSE, ySW, xSE, ySW + extrudeH, xBR, yBot + extrudeH);
    const frontW = Math.max(0.5, xBR - xBL);
    if (wallStripCanvas) {
      centerStrips.push(clsIdx, xBL, yBot, frontW, extrudeH);
    } else {
      const midY = yBot + extrudeH * 0.55;
      b.frontTop.push(xBL, yBot, xBR, yBot, xBR, midY, xBL, midY);
      b.frontBot.push(xBL, midY, xBR, midY, xBR, yBot + extrudeH, xBL, yBot + extrudeH);
    }
    b.rim.push(xSW, ySW + extrudeH, xBL, yBot + extrudeH, xBR, yBot + extrudeH, xSE, ySW + extrudeH);
  }

  const fillQuadBatch = (arr, color) => {
    if (!arr.length) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i += 8) {
      ctx.moveTo(arr[i], arr[i + 1]);
      ctx.lineTo(arr[i + 2], arr[i + 3]);
      ctx.lineTo(arr[i + 4], arr[i + 5]);
      ctx.lineTo(arr[i + 6], arr[i + 7]);
      ctx.closePath();
    }
    ctx.fill();
  };

  ctx.save();
  for (let c = 0; c < 4; c++) {
    const b = byClass[c];
    if (!b) continue;
    const pal = WALL_STRIP_PALETTES[c];
    fillQuadBatch(b.left, pal.leftBevel);
    fillQuadBatch(b.right, pal.rightBevel);
    if (!wallStripCanvas) {
      fillQuadBatch(b.frontTop, pal.frontTop);
      fillQuadBatch(b.frontBot, pal.frontBot);
    }
  }
  // Axis-aligned wallStripCanvas blits (baked sky-catch + cedar pocket bounce + rim; nearest-neighbor avoids 2x32 bilinear stall)
  if (wallStripCanvas && centerStrips.length) {
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < centerStrips.length; i += 5) {
      const sx = (centerStrips[i] * 3 + 1) * wallStripColW + 1;
      ctx.drawImage(
        wallStripCanvas,
        sx, 0, 2, wallStripH,
        centerStrips[i + 1], centerStrips[i + 2], centerStrips[i + 3], centerStrips[i + 4],
      );
    }
  } else {
    ctx.lineWidth = 0.85;
    for (let c = 0; c < 4; c++) {
      const b = byClass[c];
      if (!b || !b.rim.length) continue;
      ctx.strokeStyle = WALL_STRIP_PALETTES[c].rimEdge;
      ctx.beginPath();
      for (let i = 0; i < b.rim.length; i += 8) {
        ctx.moveTo(b.rim[i], b.rim[i + 1]);
        ctx.lineTo(b.rim[i + 2], b.rim[i + 3]);
        ctx.lineTo(b.rim[i + 4], b.rim[i + 5]);
        ctx.lineTo(b.rim[i + 6], b.rim[i + 7]);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Extruded 3D quartz cube side walls + grounded SE pocket cast shadow (zero shadowBlur, zero per-frame gradients!)
function drawCubeExtrusionAndShadow(ctx, cx, cy, drawW, drawH, extrudeH, state, opts = {}) {
  const outerCut = opts.outerCut ?? MICRO_ANATOMY.chamferRatio;
  const chamferX = drawW * outerCut;
  const chamferY = drawH * outerCut;
  const hw = drawW * 0.5;
  const hh = drawH * 0.5;
  const liftOffset = Number(opts.shadowShift) || 0;
  const shAlpha = opts.shadowAlpha != null ? opts.shadowAlpha : 1;
  const topPoly = Array.isArray(opts.topPoly) && opts.topPoly.length === 8 ? opts.topPoly : null;
  const wallStripCanvas = opts.wallStripCanvas || null;
  const wallStripColW = opts.wallStripColW || 4;
  const wallStripH = opts.wallStripH || 32;

  // 1. Soft grounded SE drop shadow in pocket well (ZERO ctx.shadowBlur; tightens crisply on landing)
  if (!opts.skipShadow) {
    const settledTightness = Math.max(0, 1 - Math.min(1, Math.abs(liftOffset) / 6));
    ctx.save();
    ctx.globalAlpha = (0.38 + 0.12 * settledTightness) * shAlpha;
    ctx.fillStyle = CEDAR.pocketShadow;
    ctx.beginPath();
    appendCubeShadowPath(ctx, cx, cy, drawW, drawH, extrudeH, outerCut, liftOffset, topPoly);
    ctx.fill();
    ctx.restore();
  }

  if (extrudeH <= 0.5) return;

  const clsIdx = resolveWallStripClass(state);
  const pal = WALL_STRIP_PALETTES[clsIdx];
  const { frontTop, frontBot, leftBevel, rightBevel, rimEdge } = pal;

  // W3-S4-02 + W3-S4-03: Polygon-attached camera-facing walls using flat NW bands + batched strokes (0 sheared drawImage!)
  if (topPoly) {
    drawBatchedRotatedWalls(ctx, [{ topPoly, extrudeH, state }]);
    return;
  }

  // Lower 3 beveled segments of the octagon extruded downward by extrudeH
  const pSWTop = { x: cx - hw, y: cy + hh - chamferY };
  const pBotLeftTop = { x: cx - hw + chamferX, y: cy + hh };
  const pBotRightTop = { x: cx + hw - chamferX, y: cy + hh };
  const pSETop = { x: cx + hw, y: cy + hh - chamferY };

  const pSWBot = { x: pSWTop.x, y: pSWTop.y + extrudeH };
  const pBotLeftBot = { x: pBotLeftTop.x, y: pBotLeftTop.y + extrudeH };
  const pBotRightBot = { x: pBotRightTop.x, y: pBotRightTop.y + extrudeH };
  const pSEBot = { x: pSETop.x, y: pSETop.y + extrudeH };

  // Left-front chamfer facet (catches NW sky light)
  fillQuad(ctx, pSWTop, pBotLeftTop, pBotLeftBot, pSWBot, leftBevel);
  // Center front quartz body wall: blit pre-baked wall strip (carries baked sky catch, cedar bounce & rim, 0 gradients!)
  const frontW = Math.max(0.5, pBotRightTop.x - pBotLeftTop.x);
  if (wallStripCanvas) {
    const sx = (clsIdx * 3 + 1) * wallStripColW + 1;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wallStripCanvas, sx, 0, 2, wallStripH, pBotLeftTop.x, pBotLeftTop.y, frontW, extrudeH);
    ctx.imageSmoothingEnabled = prevSmooth;
  } else {
    const midY = pBotLeftTop.y + extrudeH * 0.55;
    fillQuad(ctx, pBotLeftTop, pBotRightTop, { x: pBotRightTop.x, y: midY }, { x: pBotLeftTop.x, y: midY }, frontTop);
    fillQuad(ctx, { x: pBotLeftTop.x, y: midY }, { x: pBotRightTop.x, y: midY }, pBotRightBot, pBotLeftBot, frontBot);
  }
  // Right-front chamfer facet (shaded SE crystal depth)
  fillQuad(ctx, pBotRightTop, pSETop, pSEBot, pBotRightBot, rightBevel);

  // Subtle lower quartz rim outline separating crystal base from dark cedar pocket
  if (!opts.skipRim) {
    ctx.strokeStyle = rimEdge;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(pSWBot.x, pSWBot.y);
    ctx.lineTo(pBotLeftBot.x, pBotLeftBot.y);
    ctx.lineTo(pBotRightBot.x, pBotRightBot.y);
    ctx.lineTo(pSEBot.x, pSEBot.y);
    ctx.stroke();
  }
}

// W6-S4-02 (W6-S1-05, W6-S5-05): Pure chamfer-constrained 2.5D mid-tumble side-face geometry & NW-lit mineral shading.
// Anchors strictly within the octagon's chamfered flat-edge span (halfW = drawW * (0.5 - outerCutRatio)),
// caps slabDepth <= 0.14 * min(cellProjW, cellProjH) * absSin, and splits into 2 directional mineral bands
// plus a subtle contour stroke with ZERO per-frame createLinearGradient allocations (CD-WF3-02).
export function compute25DTumbleSideFace(opts = {}) {
  const sinFlip = Number(opts.sinFlip) || 0;
  const absSin = Math.abs(sinFlip);
  if (absSin <= 0.06) return null;

  const cx = Number(opts.cx) || 0;
  const cy = Number(opts.cy) || 0;
  const drawW = Math.max(4, Number(opts.drawW) || 4);
  const drawH = Math.max(4, Number(opts.drawH) || 4);
  const cellW = Math.max(4, Number(opts.cellWidth) || drawW);
  const cellH = Math.max(4, Number(opts.cellHeight) || drawH);
  const flipAxis = opts.flipAxis === 'x' ? 'x' : 'y';
  const outerCutRatio = Math.max(0.01, Math.min(MICRO_ANATOMY.chamferRatio, Number(opts.outerCut) || MICRO_ANATOMY.chamferRatio));

  const maxSlabDepth = Math.min(cellW, cellH) * 0.14 * absSin;
  const slabDepth = maxSlabDepth;
  if (slabDepth < 0.75) return null;

  const sideSign = sinFlip >= 0 ? 1 : -1;
  const chamferX = drawW * outerCutRatio;
  const chamferY = drawH * outerCutRatio;
  const clsIdx = resolveWallStripClass(opts.state || 'idle');
  const pal = WALL_STRIP_PALETTES[clsIdx] || WALL_STRIP_PALETTES[0];

  // Directional NW (315 deg) key-light mineral shading matched to WALL_STRIP_PALETTES (0% amethyst)
  const isNwLit = sideSign < 0;
  const nearFill = isNwLit ? pal.frontTop : pal.frontBot;
  const farFill = isNwLit ? pal.frontBot : pal.rightBevel;
  const strokeColor = isNwLit ? (clsIdx === 0 ? '#6F8087' : pal.rimEdge) : pal.rimEdge;

  let halfSpan;
  let outerCutPx;
  let outerVerts;
  let nearVerts;
  let farVerts;

  if (flipAxis === 'x') {
    halfSpan = Math.max(1, drawH * 0.5 - chamferY);
    const seamOverlap = Math.min(0.75, drawW * 0.04);
    const edgeX = cx + sideSign * Math.max(0, drawW * 0.5 - seamOverlap);
    const outerX = cx + sideSign * (drawW * 0.5 + slabDepth);
    outerCutPx = Math.min(chamferY * 0.55, slabDepth * 0.42, halfSpan * 0.35);
    const midX = edgeX + (outerX - edgeX) * 0.52;
    const midCut = outerCutPx * 0.52;

    outerVerts = [
      { x: edgeX, y: cy - halfSpan },
      { x: outerX, y: cy - halfSpan + outerCutPx },
      { x: outerX, y: cy + halfSpan - outerCutPx },
      { x: edgeX, y: cy + halfSpan },
    ];
    nearVerts = [
      outerVerts[0],
      { x: midX, y: cy - halfSpan + midCut },
      { x: midX, y: cy + halfSpan - midCut },
      outerVerts[3],
    ];
    farVerts = [
      nearVerts[1],
      outerVerts[1],
      outerVerts[2],
      nearVerts[2],
    ];
  } else {
    halfSpan = Math.max(1, drawW * 0.5 - chamferX);
    const seamOverlap = Math.min(0.75, drawH * 0.04);
    const edgeY = cy + sideSign * Math.max(0, drawH * 0.5 - seamOverlap);
    const outerY = cy + sideSign * (drawH * 0.5 + slabDepth);
    outerCutPx = Math.min(chamferX * 0.55, slabDepth * 0.42, halfSpan * 0.35);
    const midY = edgeY + (outerY - edgeY) * 0.52;
    const midCut = outerCutPx * 0.52;

    outerVerts = [
      { x: cx - halfSpan, y: edgeY },
      { x: cx - halfSpan + outerCutPx, y: outerY },
      { x: cx + halfSpan - outerCutPx, y: outerY },
      { x: cx + halfSpan, y: edgeY },
    ];
    nearVerts = [
      outerVerts[0],
      { x: cx - halfSpan + midCut, y: midY },
      { x: cx + halfSpan - midCut, y: midY },
      outerVerts[3],
    ];
    farVerts = [
      nearVerts[1],
      outerVerts[1],
      outerVerts[2],
      nearVerts[2],
    ];
  }

  return {
    flipAxis,
    sideSign,
    slabDepth,
    maxSlabDepth,
    outerCutRatio,
    chamferX,
    chamferY,
    halfSpan,
    outerCutPx,
    nearFill,
    farFill,
    strokeColor,
    outerVerts,
    nearVerts,
    farVerts,
  };
}

function draw25DTumbleSideFace(ctx, flank) {
  if (!flank) return;
  const n = flank.nearVerts;
  const f = flank.farVerts;
  const o = flank.outerVerts;

  ctx.fillStyle = flank.nearFill;
  ctx.beginPath();
  ctx.moveTo(n[0].x, n[0].y);
  ctx.lineTo(n[1].x, n[1].y);
  ctx.lineTo(n[2].x, n[2].y);
  ctx.lineTo(n[3].x, n[3].y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = flank.farFill;
  ctx.beginPath();
  ctx.moveTo(f[0].x, f[0].y);
  ctx.lineTo(f[1].x, f[1].y);
  ctx.lineTo(f[2].x, f[2].y);
  ctx.lineTo(f[3].x, f[3].y);
  ctx.closePath();
  ctx.fill();

  const prevLw = ctx.lineWidth;
  ctx.strokeStyle = flank.strokeColor;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(o[0].x, o[0].y);
  ctx.lineTo(o[1].x, o[1].y);
  ctx.lineTo(o[2].x, o[2].y);
  ctx.lineTo(o[3].x, o[3].y);
  ctx.stroke();
  ctx.lineWidth = prevLw;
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

let cachedDecodedPropSprites = null;

// ── Main Angled 2.5D Tray Renderer (Sleeping 0 Hz rAF, Zero shadowBlur) ──────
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
  const mainCtx = mainCanvas.getContext('2d', { alpha: false });

  let layout = computeTrayLayout({
    playTray: options.playTray,
    outerPx: options.outerPx || 336,
    width: options.width,
    height: options.height,
    gridSize: options.gridSize || 4,
    dpr: options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1),
    bezelPx: options.bezelPx,
    dividerPx: options.dividerPx,
  });
  let stageMetrics = compute25DStageMetrics(layout);
  let plan = computeAtlasPlan(layout);
  let bakedPlan = plan;
  let bakedLayout = layout;
  let bakedTrayBasePlan = plan;
  let bakedTrayBaseLayout = layout;
  const initRawDpr = Number(options.rawDpr ?? options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1));
  let currentRawDpr = Number.isFinite(initRawDpr) && initRawDpr > 0 ? initRawDpr : layout.dpr;
  let bakedRawDpr = currentRawDpr;
  let tableArtImage = options.tableArtImage || null;
  const artDisabled =
    options.artDisabled === true ||
    (typeof window !== 'undefined' && /(?:^|[?&])art=0(?:&|$)/i.test(window?.location?.search || ''));
  let propSpriteImages = options.propSpriteImages || (!artDisabled ? cachedDecodedPropSprites : null) || null;
  let propSpritesLoaded = Boolean(
    propSpriteImages &&
    isSpriteReady(propSpriteImages.quartzCluster) &&
    isSpriteReady(propSpriteImages.brassLoupe) &&
    isSpriteReady(propSpriteImages.fieldJournal),
  );

  const initCount = layout.gridSize * layout.gridSize;
  let board = {
    faces: Array.isArray(options.faces) ? options.faces.map(normalizeFace) : new Array(initCount).fill('A'),
    cubeFaces: Array.isArray(options.cubeFaces) ? options.cubeFaces.map((f) => f.map(normalizeFace)) : [],
    cubeOrientations: Array.isArray(options.cubeOrientations)
      ? options.cubeOrientations.map(normalizeOrientationAngle)
      : new Array(initCount).fill(0),
    orientationMode: options.orientationMode === 'aligned' ? 'aligned' : (options.orientationMode === 'random' ? 'random' : 'aligned'),
    veinIndices: Array.isArray(options.veinIndices) ? [...options.veinIndices] : [],
    ruleset: options.ruleset === 'classic' ? 'classic' : 'quartz',
    dailyDateStr: options.dailyDateStr || '',
    seed: normalizeSeed(options.seed ?? 1),
    rotation: normalizeRotation(options.rotation || 0),
  };
  let inclusions = assignCubeInclusions(layout.gridSize, board.seed);

  let viewState = {
    tracePath: [],
    assayPath: [],
    assayPathIsSpecimen: false,
    focusedVisualIndex: -1,
    glintCellIndex: -1,
    hoverLogicalIndex: -1,
    highContrast: false,
    motionProfile: options.motionProfile === 'reduced' ? 'reduced' : 'full',
    isAssay: false,
  };

  let forceVeiled = Boolean(options.startVeiled);

  // Independent 2.5D Pre-Round Shake/Hop/Tumble-Flip Animation State
  const tumble = {
    active: false,
    elapsedMs: 0,
    durationMs: TUMBLE_25D_DURATION_MS,
    plan: null,
    onComplete: null,
    completeFired: false,
  };
  const tumblePhaseTracker = createTumblePhaseTracker();

  let trayBaseCanvas = null;
  let cubeAtlasCanvas = null;
  let wallStripCanvas = null;
  let activeGlyphCanvas = null;
  let assayGlyphCanvas = null;
  const restProjCache = {
    layout: null,
    trayRot: -1,
    projRects: null,
    byLogical: null,
    floorCenters: null,
    drawOrder: null,
  };
  const frameCache = {
    valid: false,
    layout: null,
    trayRot: -1,
    ruleset: null,
    seed: null,
    facesRef: null,
    orientationMode: null,
    glintCellIndex: -1,
    focusedVisualIndex: -1,
    hoverLogicalIndex: -1,
    highContrast: false,
    lastLightEnabled: false,
    lastLightRimAlpha: 0,
    compassOrientation: -1,
    prevDirty: null,
  };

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
    wallStripVramBytes: 0,
    shadowBlurCalls: 0,
    rafTicks: 0,
    renderFrames: 0,
    atlasRebuilds: 0,
    trayBaseRebuilds: 0,
    lastFrameCubeDraws: 0,
    lastFrameGlyphDraws: 0,
    lastFrameVeiled: false,
    lastFrameVeilRotation: 0,
    lastFrameFocusRingVisualIndex: -1,
    ghostTraceVisible: false,
    lastFrameRouteOverlay: resolveActiveRouteOverlay({ veiled: false }),
    lastFrameMotePasses: 0,
    lastFrameOnQuartzColors: [],
    lastFrameVeinBadges: [],
    lastFrameVeinGleamPeak: 0,
    lastFrameVeinGleamCells: {},
  };

  // Pre-allocated zero-GC per-mote projection state for Z-Layer 2.5 (W4-S3-05)
  const _moteProjPt = { x: 0, y: 0, rowScale: 1, scaleX: 1, scaleY: 1 };
  const _moteRenderOpts = { strideRatio: 1.12 };
  const _frameVeinSet = new Set();
  const _frameTraceSet = new Set();
  const _frameAssaySet = new Set();
  const _frameAssayStepMap = new Map();
  const _frameOnQuartzColors = new Set();
  let _moteFrameRot = 0;
  let _moteFrameTheta = 0;
  let _moteFrameGridScale = 1;
  let _moteFrameZLift = 0;
  function projectMote25D(cellIdx, localX, localY, radRatio, ang, out) {
    const maxCells = layout.gridSize * layout.gridSize;
    if (cellIdx < 0 || cellIdx >= maxCells) return false;
    projectCellLocal25DPoint(
      cellIdx,
      localX,
      localY,
      layout,
      _moteFrameRot,
      _moteFrameTheta,
      _moteFrameGridScale,
      _moteFrameZLift,
      stageMetrics,
      _moteProjPt,
    );
    out.x = _moteProjPt.x;
    out.y = _moteProjPt.y;
    const projCubeSpan = layout.cubeSize * ((_moteProjPt.scaleX + _moteProjPt.scaleY) * 0.5) * _moteFrameGridScale;
    out.radius = Math.max(0.8, Math.min(5.5, projCubeSpan * radRatio));
    out.angle = ang + _moteFrameRot * (Math.PI * 0.5) + _moteFrameTheta;
    return true;
  }

  function getCurrentRotation() {
    return rig ? normalizeRotation(rig.getRotation()) : board.rotation;
  }

  function getActiveRotTransform() {
    if (rig && rig.isRotating && rig.isRotating()) {
      const f = rig.getFrameState();
      return { thetaRad: f.thetaRad || 0, gridScale: f.gridScale || 1 };
    }
    return null;
  }

  function syncMainCanvasSize() {
    mainCanvas.width = plan.mainW;
    mainCanvas.height = plan.mainH;
    if (mainCanvas.style) {
      mainCanvas.style.width = `${layout.width}px`;
      mainCanvas.style.height = `${layout.height}px`;
    }
  }

  function rebuildTrayBase() {
    if (destroyed) return;
    frameCache.valid = false;
    frameCache.prevDirty = null;
    if (!trayBaseCanvas) {
      trayBaseCanvas = createCanvas(plan.trayBaseW, plan.trayBaseH);
    } else if (trayBaseCanvas.width !== plan.trayBaseW || trayBaseCanvas.height !== plan.trayBaseH) {
      trayBaseCanvas.width = plan.trayBaseW;
      trayBaseCanvas.height = plan.trayBaseH;
    }
    const tbCtx = trayBaseCanvas.getContext('2d', { alpha: false });
    tbCtx.save();
    tbCtx.setTransform(1, 0, 0, 1, 0, 0);
    tbCtx.scale(plan.trayBaseDpr, plan.trayBaseDprY);
    drawCedarTrayBase(tbCtx, layout, {
      ruleset: board.ruleset,
      seed: board.seed,
      tableArtImage,
      propSpriteImages,
      wallStripCanvas,
      wallStripPlan: bakedPlan,
    });
    tbCtx.restore();
    bakedTrayBasePlan = plan;
    bakedTrayBaseLayout = layout;
    stats.mainVramBytes = plan.mainVramBytes;
    stats.trayBaseVramBytes = plan.trayBaseVramBytes;
    stats.totalCanvasVramBytes = plan.mainVramBytes + plan.trayBaseVramBytes + stats.atlasVramBytes;
    stats.trayBaseRebuilds++;
  }

  function rebuildAtlases() {
    if (destroyed) return;
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }
    disposeCanvas(trayBaseCanvas);
    disposeCanvas(cubeAtlasCanvas);
    disposeCanvas(wallStripCanvas);
    disposeCanvas(activeGlyphCanvas);
    disposeCanvas(assayGlyphCanvas);

    restProjCache.layout = null;
    frameCache.valid = false;
    frameCache.prevDirty = null;
    stageMetrics = compute25DStageMetrics(layout);
    plan = computeAtlasPlan(layout);
    bakedPlan = plan;
    bakedLayout = layout;
    bakedTrayBasePlan = plan;
    bakedTrayBaseLayout = layout;
    bakedRawDpr = currentRawDpr;
    syncMainCanvasSize();

    // Preserve trayBaseCanvas as canvases[1] allocation while baking wallStripCanvas before painting cedar grain
    trayBaseCanvas = createCanvas(plan.trayBaseW, plan.trayBaseH);
    cubeAtlasCanvas = createCanvas(plan.cubeAtlasW, plan.cubeAtlasH);
    wallStripCanvas = createCanvas(plan.wallStripW, plan.wallStripH);

    bakeWallStripAtlas(wallStripCanvas.getContext('2d', { alpha: false }), plan);
    bakeCubeAtlas(cubeAtlasCanvas.getContext('2d'), plan, layout);

    const tbCtx = trayBaseCanvas.getContext('2d', { alpha: false });
    tbCtx.save();
    tbCtx.scale(plan.trayBaseDpr, plan.trayBaseDprY);
    drawCedarTrayBase(tbCtx, layout, {
      ruleset: board.ruleset,
      seed: board.seed,
      tableArtImage,
      propSpriteImages,
      wallStripCanvas,
      wallStripPlan: plan,
    });
    tbCtx.restore();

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
    stats.wallStripVramBytes = plan.wallStripBytes;
    stats.atlasVramBytes = plan.atlasVramBytes;
    stats.totalCanvasVramBytes = plan.totalCanvasVramBytes;
    stats.atlasRebuilds++;
    stats.trayBaseRebuilds++;
  }

  function resolveCubeState(logicalIdx, frame, veinSet, traceSet, assaySet, activePathOverride = null, activeHeadOverride = -1) {
    if ((frame.renderMode === RENDER_MODES.ASSAY_REVIEW && frame.assayTrayDimmed !== false) || viewState.isAssay) {
      return assaySet.has(logicalIdx) ? 'assay_path_lit' : 'assay_dim';
    }
    if (traceSet.has(logicalIdx)) {
      const livePath = Array.isArray(activePathOverride) ? activePathOverride : (frame.tracePath || []);
      const liveHead = activePathOverride ? activeHeadOverride : frame.headIdx;
      const veinHitsInChain =
        board.ruleset === 'classic'
          ? 0
          : livePath.reduce((acc, idx) => acc + (veinSet.has(idx) ? 1 : 0), 0);
      if (logicalIdx === liveHead) {
        return veinHitsInChain >= 2 ? 'bridge_3x_head' : 'active_head';
      }
      if (veinHitsInChain >= 2) return 'bridge_3x';
      return 'active_body';
    }
    if (board.ruleset !== 'classic' && veinSet.has(logicalIdx)) {
      return 'vein_2x';
    }
    return 'idle';
  }

  function drawCubeGlyph25D(ctx, logicalIdx, cellProj, cubeDrawX, cubeDrawY, baseSideH, thetaRad, isRotating, tumblePose, isAssay, trayRot, veinCtx, fastScaleX = 0, fastScaleY = 0) {
    const face = tumblePose ? tumblePose.face : normalizeFace(board.faces[logicalIdx] || 'A');
    const glyphIdx = GLYPH_INDEX[face] ?? 0;
    const faceVisible = !tumblePose || Math.min(tumblePose.scaleX, tumblePose.scaleY) > 0.08;
    const gCanvas = isAssay ? assayGlyphCanvas : activeGlyphCanvas;
    const gCellPx = isAssay ? bakedPlan.assayGlyphPx : bakedPlan.activeGlyphPx;
    const gSpanRatio = isAssay ? 0.56 : 0.72;
    const baseDim = Math.min(cellProj.width, cellProj.height);
    const gSize = baseDim * gSpanRatio;
    const col = glyphIdx % bakedPlan.glyphCols;
    const row = Math.floor(glyphIdx / bakedPlan.glyphCols);

    const glyphRad = tumblePose
      ? (tumblePose.angleDeg * Math.PI) / 180
      : continuousCubeAngleRad(logicalIdx, trayRot, thetaRad, board.orientationMode, board.cubeOrientations);
    const showUnderline = needsOrientationUnderline(face, board.orientationMode);
    const trayVeinBadgeCubeSize = resolveTrayVeinBadgeCubePx(layout);

    if (gCanvas && faceVisible) {
      if (fastScaleX > 0 && !tumblePose && typeof ctx.setTransform === 'function') {
        const halfG = gSize * 0.5;
        const absRad = Math.abs(glyphRad);
        const ul = showUnderline
          ? compute25DUnderlineLayout(baseDim, {
              isAssay,
              dpr: layout.dpr,
              drawH: baseSideH,
              hasVein: Boolean(veinCtx && veinCtx.hasVein),
              isBridge: Boolean(veinCtx && veinCtx.isBridge),
              ruleset: board.ruleset,
              microDeboss: layout.microDebossEnabled,
              veinBadgeCubeSize: trayVeinBadgeCubeSize,
            })
          : null;
        if (!isRotating && absRad < 1e-5 && !ul) {
          ctx.setTransform(fastScaleX, 0, 0, fastScaleY, 0, 0);
          ctx.drawImage(
            gCanvas,
            col * gCellPx,
            row * gCellPx,
            gCellPx,
            gCellPx,
            snapPx(cubeDrawX - halfG, layout.dpr),
            snapPx(cubeDrawY - halfG, layout.dpr),
            gSize,
            gSize,
          );
        } else {
          let cos = 1;
          let sin = 0;
          if (absRad >= 1e-5) {
            const qSteps = Math.round(glyphRad / (Math.PI * 0.5));
            if (Math.abs(glyphRad - qSteps * (Math.PI * 0.5)) < 1e-4) {
              const q = ((qSteps % 4) + 4) % 4;
              if (q === 1) { cos = 0; sin = 1; }
              else if (q === 2) { cos = -1; sin = 0; }
              else if (q === 3) { cos = 0; sin = -1; }
            } else {
              cos = Math.cos(glyphRad);
              sin = Math.sin(glyphRad);
            }
          }
          ctx.setTransform(
            cos * fastScaleX,
            sin * fastScaleY,
            -sin * fastScaleX,
            cos * fastScaleY,
            cubeDrawX * fastScaleX,
            cubeDrawY * fastScaleY,
          );
          const gLift = ul ? ul.glyphLift : 0;
          ctx.drawImage(
            gCanvas,
            col * gCellPx,
            row * gCellPx,
            gCellPx,
            gCellPx,
            -halfG,
            -halfG + gLift,
            gSize,
            gSize,
          );
          if (ul) {
            ctx.fillRect(ul.x, ul.y, ul.w, ul.h);
          }
        }
      } else if (!isRotating && Math.abs(glyphRad) < 1e-5 && !showUnderline && (!tumblePose || (tumblePose.scaleX === 1 && tumblePose.scaleY === 1))) {
        ctx.drawImage(
          gCanvas,
          col * gCellPx,
          row * gCellPx,
          gCellPx,
          gCellPx,
          snapPx(cubeDrawX - gSize * 0.5, layout.dpr),
          snapPx(cubeDrawY - gSize * 0.5, layout.dpr),
          gSize,
          gSize,
        );
      } else {
        ctx.save();
        ctx.translate(cubeDrawX, cubeDrawY);
        if (tumblePose && (tumblePose.scaleX < 0.999 || tumblePose.scaleY < 0.999)) {
          // Pure perspective projection along flip axis only (orthogonal axis stays 1.0)
          ctx.scale(tumblePose.scaleX, tumblePose.scaleY);
        }
        if (Math.abs(glyphRad) >= 1e-5) {
          const qSteps = Math.round(glyphRad / (Math.PI * 0.5));
          if (Math.abs(glyphRad - qSteps * (Math.PI * 0.5)) < 1e-4 && typeof ctx.transform === 'function') {
            const q = ((qSteps % 4) + 4) % 4;
            if (q === 1) ctx.transform(0, 1, -1, 0, 0, 0);
            else if (q === 2) ctx.transform(-1, 0, 0, -1, 0, 0);
            else if (q === 3) ctx.transform(0, -1, 1, 0, 0, 0);
          } else {
            ctx.rotate(glyphRad);
          }
        }
        const ul = showUnderline
          ? compute25DUnderlineLayout(baseDim, {
              isAssay,
              dpr: layout.dpr,
              drawH: baseSideH,
              hasVein: Boolean(veinCtx && veinCtx.hasVein),
              isBridge: Boolean(veinCtx && veinCtx.isBridge),
              ruleset: board.ruleset,
              microDeboss: layout.microDebossEnabled,
              veinBadgeCubeSize: trayVeinBadgeCubeSize,
            })
          : null;
        const gLift = ul ? ul.glyphLift : 0;
        ctx.drawImage(
          gCanvas,
          col * gCellPx,
          row * gCellPx,
          gCellPx,
          gCellPx,
          -gSize * 0.5,
          -gSize * 0.5 + gLift,
          gSize,
          gSize,
        );
        // Engraved mineral orientation base-line strictly under ambiguous letters in Random mode (W3-S2-06, W3-S1-03)
        if (ul) {
          ctx.fillStyle = isAssay ? QUARTZ_STATES.assay_dim.glyphInk : QUARTZ_STATES.idle.glyphInk;
          ctx.fillRect(ul.x, ul.y, ul.w, ul.h);
        }
        ctx.restore();
      }
    }
    stats.lastFrameGlyphDraws++;
    return { glyphRad, showUnderline };
  }

  function drawCubeAndGlyph25D(ctx, logicalIdx, cellProj, thetaRad, state, pose, tumblePose, isAssay, isHovered, trayRot, veinCtx, opts = {}) {
    const isDimmed = state === 'assay_dim';
    const isRotating = Math.abs(thetaRad) >= 1e-5;

    const hoverLift = isHovered && !tumblePose
      ? (isAssay ? Math.min(1.5, PERSPECTIVE_25D.hoverLiftPx) : PERSPECTIVE_25D.hoverLiftPx)
      : 0;
    const extraLift = (pose.zLift || 0) + (tumblePose ? tumblePose.zLift : 0) + hoverLift;
    const rowScale = cellProj.rowScale || 1;
    const drawW = cellProj.width * (tumblePose ? tumblePose.scaleX : 1);
    const drawH = cellProj.height * (tumblePose ? tumblePose.scaleY : 1);

    const cubeDrawX = snapPx(
      cellProj.cx + (pose.offsetX || 0) * rowScale + (tumblePose ? tumblePose.offsetX * rowScale : 0),
      layout.dpr,
    );
    const cubeDrawY = snapPx(
      cellProj.cy + (pose.offsetY || 0) * rowScale + (tumblePose ? tumblePose.offsetY * rowScale : 0) - extraLift * rowScale,
      layout.dpr,
    );

    const extrudeH = stageMetrics.cubeExtrudeBasePx * rowScale * (isDimmed ? 0.65 : 1.0);
    const shadowShift = (pose.shadowOffsetX || 0) + (tumblePose ? tumblePose.shadowShift : extraLift * 0.25);
    const shadowAlpha = tumblePose ? tumblePose.shadowAlpha : (pose.shadowAlpha ?? 1);

    const bevelSx = (pose.bevelScaleX || 1) * (tumblePose ? (tumblePose.bevelScaleX || 1) : 1);
    const bevelSy = (pose.bevelScaleY || 1) * (tumblePose ? (tumblePose.bevelScaleY || 1) : 1);
    const isCompressed = Math.abs(bevelSx - 1) > 1e-4 || Math.abs(bevelSy - 1) > 1e-4;

    const shiftDx = cubeDrawX - cellProj.cx;
    const shiftDy = cubeDrawY - cellProj.cy;
    const drawTopPoly = isRotating && Array.isArray(cellProj.topPoly) && cellProj.topPoly.length === 8
      ? shiftScalePoly(cellProj.topPoly, cellProj.cx, cellProj.cy, shiftDx, shiftDy, bevelSx, bevelSy)
      : null;
    const drawInnerPoly = isRotating && Array.isArray(cellProj.innerPoly) && cellProj.innerPoly.length === 8
      ? shiftScalePoly(cellProj.innerPoly, cellProj.cx, cellProj.cy, shiftDx, shiftDy, bevelSx, bevelSy)
      : null;

    // 1. Extruded 3D beveled quartz front/side walls (+ grounded SE pocket shadow unless pre-batched)
    const baseSideW = Math.max(4, drawW);
    const baseSideH = Math.max(4, drawH);
    drawCubeExtrusionAndShadow(ctx, cubeDrawX, cubeDrawY, baseSideW, baseSideH, extrudeH, state, {
      outerCut: layout.outerCut,
      shadowShift,
      shadowAlpha,
      topPoly: drawTopPoly,
      wallStripCanvas,
      wallStripColW: bakedPlan.wallStripColW,
      wallStripH: bakedPlan.wallStripH,
      skipShadow: Boolean(opts.skipShadow),
    });

    // 1B. Projected rotating adjacent quartz side face along the shared flip edge (W4-S1-03, W3-S5-03, W6-S4-02)
    if (tumblePose && Math.abs(tumblePose.sinFlip || 0) > 0.06) {
      const flank = compute25DTumbleSideFace({
        cx: cubeDrawX,
        cy: cubeDrawY,
        drawW,
        drawH,
        cellWidth: cellProj.width,
        cellHeight: cellProj.height,
        outerCut: layout.outerCut,
        sinFlip: tumblePose.sinFlip,
        flipAxis: tumblePose.flipAxis,
        state,
      });
      if (flank) draw25DTumbleSideFace(ctx, flank);
    }

    // 2. Frosted octagonal top crown (pre-baked cubeAtlasCanvas blit at rest/tumble/compression)
    const hasBakedTile = Boolean(cubeAtlasCanvas && CUBE_STATE_INDEX[state] != null);
    if (drawTopPoly && drawInnerPoly && drawW > 1.5 && drawH > 1.5) {
      drawProjectedOctagonBevel(ctx, drawTopPoly, drawInnerPoly, state, {
        ...MATERIAL_PARAMS,
        cx: cubeDrawX,
        cy: cubeDrawY,
        refSize: Math.min(drawW, drawH),
      });
    } else if (!isRotating && hasBakedTile && drawW > 1.5 && drawH > 1.5) {
      const stIdx = CUBE_STATE_INDEX[state];
      const sx = stIdx * bakedPlan.cubeTilePx;
      const bw = isCompressed ? drawW * bevelSx : drawW;
      const bh = isCompressed ? drawH * bevelSy : drawH;
      ctx.drawImage(
        cubeAtlasCanvas,
        sx, 0, bakedPlan.cubeTilePx, bakedPlan.cubeTilePx,
        cubeDrawX - bw * 0.5,
        cubeDrawY - bh * 0.5,
        bw,
        bh,
      );
    } else if (drawW > 1.5 && drawH > 1.5) {
      ctx.save();
      ctx.translate(cubeDrawX, cubeDrawY);
      if (isRotating) ctx.rotate(thetaRad);
      if (hasBakedTile) {
        const stIdx = CUBE_STATE_INDEX[state];
        const sx = stIdx * bakedPlan.cubeTilePx;
        const bw = drawW * bevelSx;
        const bh = drawH * bevelSy;
        ctx.drawImage(
          cubeAtlasCanvas,
          sx, 0, bakedPlan.cubeTilePx, bakedPlan.cubeTilePx,
          -bw * 0.5, -bh * 0.5, bw, bh,
        );
      } else {
        const minD = Math.max(1, Math.min(drawW, drawH));
        ctx.scale(bevelSx * (drawW / minD), bevelSy * (drawH / minD));
        drawOctagonBevel(ctx, 0, 0, minD, 0, state, { ...MATERIAL_PARAMS, outerCut: layout.outerCut });
      }
      ctx.restore();
    }

    if (!opts.skipInclusion && drawW > 4 && drawH > 4) {
      drawInclusionOverlay(ctx, cubeDrawX, cubeDrawY, Math.min(drawW, drawH), thetaRad, inclusions[logicalIdx] || 0, isDimmed);
    }
    if (tumblePose && tumblePose.cheekGlint > 0.02 && !isDimmed && drawW > 12 && drawH > 12) {
      // Brief contact-bound NW bevel rim catch strictly outside the central 72% glyph safe zone
      const bw = isCompressed ? drawW * bevelSx : drawW;
      const bh = isCompressed ? drawH * bevelSy : drawH;
      const hw = bw * 0.5;
      const hh = bh * 0.5;
      const cut = Math.min(layout.outerCut, Math.min(bw, bh) * 0.16);
      ctx.save();
      ctx.globalAlpha = clamp(tumblePose.cheekGlint * 0.28, 0, 0.28);
      ctx.strokeStyle = '#F8F9F7';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cubeDrawX - hw, cubeDrawY + hh * 0.35);
      ctx.lineTo(cubeDrawX - hw, cubeDrawY - hh + cut);
      ctx.lineTo(cubeDrawX - hw + cut, cubeDrawY - hh);
      ctx.lineTo(cubeDrawX + hw * 0.35, cubeDrawY - hh);
      ctx.stroke();
      ctx.restore();
    }
    stats.lastFrameCubeDraws++;

    // 3. Z-Layer 4: GlyphMount
    const { glyphRad, showUnderline } = drawCubeGlyph25D(
      ctx, logicalIdx, cellProj, cubeDrawX, cubeDrawY, baseSideH, thetaRad, isRotating, tumblePose, isAssay, trayRot, veinCtx,
    );

    return { cubeDrawX, cubeDrawY, drawW: baseSideW, drawH: baseSideH, topPoly: drawTopPoly, glyphRad, showUnderline };
  }

  function renderFrame() {
    if (destroyed) return;
    const frame = rig
      ? rig.getFrameState()
      : {
          renderMode: viewState.isAssay
            ? RENDER_MODES.ASSAY_REVIEW
            : board.ruleset === 'classic'
              ? RENDER_MODES.PURE_CLASSIC
              : RENDER_MODES.ACTIVE,
          motionProfile: viewState.motionProfile,
          veiled: forceVeiled,
          veilOpenProgress: forceVeiled ? 0 : 1,
          latchOffsetY: 0,
          rotation: board.rotation,
          compassOrientation: board.rotation,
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

    const isVeiled = forceVeiled || Boolean(frame.veiled);
    stats.renderFrames++;
    stats.lastFrameCubeDraws = 0;
    stats.lastFrameGlyphDraws = 0;
    stats.lastFrameVeiled = isVeiled;
    stats.lastFrameFocusRingVisualIndex = -1;
    _frameOnQuartzColors.clear();
    const onQuartzColorSet = _frameOnQuartzColors;
    const recordOnQuartzColor = (hex) => {
      if (hex) onQuartzColorSet.add(String(hex).toUpperCase());
    };

    const ctx = mainCtx;
    ctx.save();
    const canFastCopyTrayBase = Boolean(
      trayBaseCanvas &&
      bakedTrayBasePlan &&
      bakedTrayBasePlan.trayBaseW === plan.mainW &&
      bakedTrayBasePlan.trayBaseH === plan.mainH &&
      (!bakedTrayBaseLayout || (
        bakedTrayBaseLayout.width === layout.width &&
        bakedTrayBaseLayout.height === layout.height &&
        bakedTrayBaseLayout.outerPx === layout.outerPx &&
        bakedTrayBaseLayout.gridSize === layout.gridSize
      )),
    );

    const blitTrayBaseUnstretched = () => {
      ctx.setTransform(plan.mainScaleX, 0, 0, plan.mainScaleY, 0, 0);
      ctx.fillStyle = '#221913';
      ctx.fillRect(0, 0, layout.width, layout.height);
      if (trayBaseCanvas && bakedTrayBasePlan) {
        const srcW = bakedTrayBasePlan.trayBaseW;
        const srcH = bakedTrayBasePlan.trayBaseH;
        const srcLogicalW = bakedTrayBaseLayout ? bakedTrayBaseLayout.width : layout.width;
        const srcLogicalH = bakedTrayBaseLayout ? bakedTrayBaseLayout.height : layout.height;
        const uniformScale = Math.min(layout.width / Math.max(1, srcLogicalW), layout.height / Math.max(1, srcLogicalH));
        const dw = srcLogicalW * uniformScale;
        const dh = srcLogicalH * uniformScale;
        const dx = (layout.width - dw) * 0.5;
        const dy = (layout.height - dh) * 0.5;
        ctx.drawImage(trayBaseCanvas, 0, 0, srcW, srcH, dx, dy, dw, dh);
      }
    };

    // Hard Zero-Leak Veil Render Gate (CD-WF1-13, T5, W3-S3-07): 0 cube pixels painted!
    // Reuses ONLY the clean cube-free trayBaseCanvas (desk + props + cedar frame, never a prior board frame!)
    if (isVeiled) {
      frameCache.valid = false;
      frameCache.prevDirty = null;
      if (canFastCopyTrayBase) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(trayBaseCanvas, 0, 0);
        ctx.setTransform(plan.mainScaleX, 0, 0, plan.mainScaleY, 0, 0);
      } else {
        blitTrayBaseUnstretched();
      }
      const veilRot = normalizeRotation(frame.rotation ?? board.rotation);
      drawVeilShutter(ctx, layout, {
        openProgress: 0,
        latchOffsetY: frame.latchOffsetY,
        dailyDateStr: board.dailyDateStr,
        ruleset: board.ruleset,
        seed: board.seed,
        rotation: veilRot,
        tableArtImage,
        propSpriteImages,
        wallStripCanvas,
        wallStripPlan: bakedPlan,
        skipBackdrop: Boolean(trayBaseCanvas),
      });
      stats.lastFrameVeilRotation = veilRot;
      stats.lastFrameOnQuartzColors = [];
      stats.lastFrameVeinBadges = [];
      stats.lastFrameVeinGleamPeak = 0;
      stats.lastFrameVeinGleamCells = {};
      stats.ghostTraceVisible = false;
      stats.lastFrameMotePasses = 0;
      stats.lastFrameRouteOverlay = resolveActiveRouteOverlay({
        veiled: true,
        traceGeneration: frame.traceGeneration || 0,
      });
      ctx.restore();
      return;
    }

    const thetaRad = frame.thetaRad || 0;
    const gridScale = frame.gridScale || 1;
    const isRotating = Math.abs(thetaRad) > 1e-5;
    const rotTransform = isRotating ? { thetaRad, gridScale } : null;
    const trayRot = normalizeRotation(frame.rotation ?? board.rotation);
    const n = layout.gridSize;
    const cellCount = n * n;
    const isAssay = (frame.renderMode === RENDER_MODES.ASSAY_REVIEW && frame.assayTrayDimmed !== false) || viewState.isAssay;
    const rigOwnsTrace = Boolean(
      rig && ((frame.tracePath && frame.tracePath.length > 0) || frame.seamClaimFx || frame.seamRejectionFx),
    );
    const activePath = isAssay
      ? []
      : rigOwnsTrace
        ? (frame.tracePath || [])
        : (viewState.tracePath.length ? viewState.tracePath : (frame.tracePath || []));
    const activeHeadIdx = activePath.length ? activePath[activePath.length - 1] : -1;
    const assayPath = frame.assayCascadePath && frame.assayCascadePath.length ? frame.assayCascadePath : viewState.assayPath;
    const assayIsSpecimen = Boolean(
      (frame.assayCascadePath && frame.assayCascadePath.length ? frame.assayCascadeIsSpecimen : viewState.assayPathIsSpecimen),
    );
    _frameVeinSet.clear();
    if (board.ruleset !== 'classic') {
      for (let k = 0; k < board.veinIndices.length; k++) _frameVeinSet.add(board.veinIndices[k]);
    }
    _frameTraceSet.clear();
    for (let k = 0; k < activePath.length; k++) _frameTraceSet.add(activePath[k]);
    _frameAssaySet.clear();
    _frameAssayStepMap.clear();
    for (let k = 0; k < assayPath.length; k++) {
      _frameAssaySet.add(assayPath[k]);
      _frameAssayStepMap.set(assayPath[k], k + 1);
    }
    const veinSet = _frameVeinSet;
    const traceSet = _frameTraceSet;
    const assaySet = _frameAssaySet;
    const assayStepMap = _frameAssayStepMap;

    // Precompute or reuse cached static projected pocket floor centers (Z2) & cube top-face rects (Z3..Z5)
    const m = stageMetrics;
    const outerCut = layout.outerCut ?? MICRO_ANATOMY.chamferRatio;
    let projRects;
    let byLogical;
    let floorCenters;
    let drawOrder;
    if (!rotTransform && restProjCache.layout === layout && restProjCache.trayRot === trayRot) {
      projRects = restProjCache.projRects;
      byLogical = restProjCache.byLogical;
      floorCenters = restProjCache.floorCenters;
      drawOrder = restProjCache.drawOrder;
    } else {
      projRects = projectCellRects25D(layout, trayRot, rotTransform);
      byLogical = new Array(cellCount);
      floorCenters = new Array(cellCount);
      const cos = Math.cos(thetaRad);
      const sin = Math.sin(thetaRad);
      for (let vIdx = 0; vIdx < cellCount; vIdx++) {
        const pr = projRects[vIdx];
        byLogical[pr.logicalIdx] = pr;
      }
      for (let i = 0; i < cellCount; i++) {
        const r = Math.floor(i / n);
        const c = i % n;
        const vis = logicalToVisualCoords(r, c, n, trayRot);
        const bx = layout.bezelPx + vis.c * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotX;
        const by = layout.bezelPx + vis.r * layout.cellStride + layout.cubeSize * 0.5 - layout.pivotY;
        const lx = layout.pivotX + gridScale * (bx * cos - by * sin);
        const ly = layout.pivotY + gridScale * (bx * sin + by * cos);
        floorCenters[i] = project25DPoint(lx, ly, layout, -m.recessDropPx * 0.35, m);
      }
      drawOrder = Array.from({ length: cellCount }, (_, i) => i).sort(
        (a, b) => (byLogical[a]?.cy || 0) - (byLogical[b]?.cy || 0),
      );
      if (!rotTransform) {
        restProjCache.layout = layout;
        restProjCache.trayRot = trayRot;
        restProjCache.projRects = projRects;
        restProjCache.byLogical = byLogical;
        restProjCache.floorCenters = floorCenters;
        restProjCache.drawOrder = drawOrder;
      }
    }

    const poses = new Array(cellCount);
    for (let i = 0; i < cellCount; i++) {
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

    // Z-Layer 2: Single-owner Under-Face Conduits & Dark-Pocket Cues (strictly BELOW cube faces; W4-S3-03)
    const routeOverlay = resolveActiveRouteOverlay({
      veiled: false,
      tumbleActive: tumble.active,
      isAssay,
      activePath,
      activeVeinHits,
      assayPath,
      assayVeinHits,
      assayIsSpecimen,
      seamClaimFx: frame.seamClaimFx,
      seamRejectionFx: frame.seamRejectionFx,
      ghostTraceActive: Boolean(frame.ghostTraceActive),
      ghostTracePath: frame.ghostTracePath || [],
      traceGeneration: frame.traceGeneration || 0,
    });

    const isAnimating = isRotating || tumble.active || (needsAnimation() && !frame.lastLightGlintOnly);
    const frameLastLightRim = frame.lastLightEnabled ? (frame.lastLightRimAlpha || 0) : 0;
    const frameCompass = frame.compassOrientation ?? board.rotation;
    const canTryDirtyClip = Boolean(
      frameCache.valid &&
      isAnimating &&
      !isRotating &&
      !tumble.active &&
      !isAssay &&
      canFastCopyTrayBase &&
      typeof ctx.transform === 'function' &&
      (frame.veilOpenProgress == null || frame.veilOpenProgress >= 0.999) &&
      routeOverlay.kind !== 'ghost' &&
      !frame.leadStub &&
      frameCache.layout === layout &&
      frameCache.trayRot === trayRot &&
      frameCache.ruleset === board.ruleset &&
      frameCache.seed === board.seed &&
      frameCache.facesRef === board.faces &&
      frameCache.orientationMode === board.orientationMode &&
      frameCache.glintCellIndex === viewState.glintCellIndex &&
      frameCache.focusedVisualIndex === viewState.focusedVisualIndex &&
      frameCache.hoverLogicalIndex === viewState.hoverLogicalIndex &&
      frameCache.highContrast === viewState.highContrast &&
      frameCache.lastLightEnabled === Boolean(frame.lastLightEnabled) &&
      frameCache.lastLightRimAlpha === frameLastLightRim &&
      frameCache.compassOrientation === frameCompass,
    );

    let dirtyClip = null;
    if (canTryDirtyClip) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const pad = Math.ceil(layout.cellStride * 0.30 + 6);
      const markCellDirty = (idx) => {
        const pr = byLogical[idx];
        if (!pr) return;
        const x0 = pr.cx - pr.width * 0.5 - pad;
        const y0 = pr.cy - pr.height * 0.5 - pad;
        const x1 = pr.cx + pr.width * 0.5 + pad;
        const y1 = pr.cy + pr.height * 0.5 + pad + stageMetrics.cubeExtrudeBasePx + 10;
        if (x0 < minX) minX = x0;
        if (y0 < minY) minY = y0;
        if (x1 > maxX) maxX = x1;
        if (y1 > maxY) maxY = y1;
      };
      for (let i = 0; i < cellCount; i++) {
        const p = poses[i];
        if (
          traceSet.has(i) ||
          (p && (
            p.offsetX || p.offsetY || p.zLift ||
            (p.bevelScaleX != null && Math.abs(p.bevelScaleX - 1) > 1e-4) ||
            (p.bevelScaleY != null && Math.abs(p.bevelScaleY - 1) > 1e-4) ||
            p.shadowOffsetX ||
            (p.shadowAlpha != null && p.shadowAlpha !== 1) ||
            p.rimSignal ||
            (p.veinGleamProgress != null && p.veinGleamProgress >= 0 && p.veinGleamProgress < 1)
          ))
        ) {
          markCellDirty(i);
        }
      }
      if (routeOverlay.path && routeOverlay.path.length) {
        for (let k = 0; k < routeOverlay.path.length; k++) markCellDirty(routeOverlay.path[k]);
      }
      if (routeOverlay.echoIndices && routeOverlay.echoIndices.length) {
        for (let k = 0; k < routeOverlay.echoIndices.length; k++) markCellDirty(routeOverlay.echoIndices[k]);
      }
      if (particles && particles.getActiveCount() > 0 && particles._buffers) {
        const act = particles._buffers.active;
        const cIdx = particles._buffers.cellIndex;
        for (let j = 0; j < act.length; j++) {
          if (act[j]) markCellDirty(cIdx[j]);
        }
      }

      const curBox = minX < maxX
        ? {
            x0: Math.max(0, minX),
            y0: Math.max(0, minY),
            x1: Math.min(layout.width, maxX),
            y1: Math.min(layout.height, maxY),
          }
        : null;
      const prev = frameCache.prevDirty;
      let ux0 = curBox ? curBox.x0 : Infinity;
      let uy0 = curBox ? curBox.y0 : Infinity;
      let ux1 = curBox ? curBox.x1 : -Infinity;
      let uy1 = curBox ? curBox.y1 : -Infinity;
      if (prev) {
        if (prev.x0 < ux0) ux0 = prev.x0;
        if (prev.y0 < uy0) uy0 = prev.y0;
        if (prev.x1 > ux1) ux1 = prev.x1;
        if (prev.y1 > uy1) uy1 = prev.y1;
      }
      if (ux0 < ux1 && uy0 < uy1) {
        const dx0 = Math.max(0, Math.floor(ux0 * plan.mainScaleX));
        const dy0 = Math.max(0, Math.floor(uy0 * plan.mainScaleY));
        const dx1 = Math.min(plan.mainW, Math.ceil(ux1 * plan.mainScaleX));
        const dy1 = Math.min(plan.mainH, Math.ceil(uy1 * plan.mainScaleY));
        const dw = dx1 - dx0;
        const dh = dy1 - dy0;
        if (dw > 0 && dh > 0 && dw * dh < plan.mainW * plan.mainH * 0.78) {
          dirtyClip = {
            dx0, dy0, dw, dh,
            x0: dx0 / plan.mainScaleX,
            y0: dy0 / plan.mainScaleY,
            x1: dx1 / plan.mainScaleX,
            y1: dy1 / plan.mainScaleY,
          };
          frameCache.prevDirty = curBox;
        }
      }
    }

    if (dirtyClip) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      ctx.rect(dirtyClip.dx0, dirtyClip.dy0, dirtyClip.dw, dirtyClip.dh);
      ctx.clip();
      ctx.drawImage(
        trayBaseCanvas,
        dirtyClip.dx0, dirtyClip.dy0, dirtyClip.dw, dirtyClip.dh,
        dirtyClip.dx0, dirtyClip.dy0, dirtyClip.dw, dirtyClip.dh,
      );
      ctx.setTransform(plan.mainScaleX, 0, 0, plan.mainScaleY, 0, 0);
    } else if (canFastCopyTrayBase) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(trayBaseCanvas, 0, 0);
      ctx.setTransform(plan.mainScaleX, 0, 0, plan.mainScaleY, 0, 0);
    } else {
      blitTrayBaseUnstretched();
    }

    // Z-Layer 1: Pre-baked angled 2.5D cedar workbench & extruded cedar sluice tray base (already blitted above)
    drawBrassCompassPip(ctx, layout, frame.compassOrientation);

    // Off-cube Last-Light ochre rim around outer angled cedar top frame (0% quartz tint)
    if (frame.lastLightEnabled && frame.lastLightRimAlpha > 0) {
      const q = projectRectQuad(1.5, 1.5, layout.outerPx - 1.5, layout.outerPx - 1.5, layout, 0.5, m);
      ctx.save();
      ctx.globalAlpha = frame.lastLightRimAlpha;
      strokeQuad(ctx, q[0], q[1], q[2], q[3], SEMANTIC_CHANNELS.duskOchre.accent, 2.5);
      if (frame.motionProfile === 'reduced') {
        const q2 = projectRectQuad(5.5, 5.5, layout.outerPx - 5.5, layout.outerPx - 5.5, layout, 0.5, m);
        strokeQuad(ctx, q2[0], q2[1], q2[2], q2[3], SEMANTIC_CHANNELS.duskOchre.accent, 1.5);
      }
      ctx.restore();
    }

    const seamScale = gridScale * m.scaleSpan;
    let ghostVisible = false;
    if (!isAssay && !tumble.active) {
      if (viewState.glintCellIndex >= 0 && viewState.glintCellIndex < cellCount) {
        const gp = byLogical[viewState.glintCellIndex];
        const fc = floorCenters[viewState.glintCellIndex];
        drawRelaxedPocketGlintBracket(ctx, fc.x, fc.y, gp.width * 0.52, gp.height * 0.52, seamScale);
      }

      if (routeOverlay.kind === 'ghost' && routeOverlay.path.length >= 2) {
        const gPts = routeOverlay.path.map((idx) => floorCenters[idx]).filter(Boolean);
        ctx.save();
        ctx.strokeStyle = SEMANTIC_CHANNELS.thermalTeal.seam;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 4 * seamScale;
        ctx.setLineDash([6 * seamScale, 4 * seamScale]);
        strokePolyline(ctx, gPts, 1);
        ctx.restore();
        ghostVisible = true;
      } else if (routeOverlay.kind === 'claim' && routeOverlay.path.length >= 2) {
        const cPts = routeOverlay.path.map((idx) => floorCenters[idx]).filter(Boolean);
        drawTwoPassTealSeam(ctx, cPts, { gridScale: seamScale, isBridge: routeOverlay.isBridge, alpha: routeOverlay.alpha });
      } else if (routeOverlay.kind === 'reject_not_in_dict' && routeOverlay.path.length >= 2) {
        const rPts = routeOverlay.path.map((idx) => floorCenters[idx]).filter(Boolean);
        ctx.save();
        ctx.strokeStyle = SEMANTIC_CHANNELS.offDictShale.seamColor;
        ctx.lineWidth = 4 * seamScale;
        ctx.setLineDash([5 * seamScale, 4 * seamScale]);
        strokePolyline(ctx, rPts, 1);
        ctx.restore();
      } else if (routeOverlay.kind === 'reject_already_claimed' && routeOverlay.echoIndices.length > 0) {
        const rPath = routeOverlay.echoIndices;
        ctx.save();
        ctx.strokeStyle = ON_QUARTZ_SIGNALS.alreadyClaimedPocketEcho;
        ctx.lineWidth = Math.max(1.5, 2 * seamScale);
        for (let k = 0; k < rPath.length; k++) {
          const cPt = floorCenters[rPath[k]];
          const pr = byLogical[rPath[k]];
          if (!cPt || !pr) continue;
          if (isRotating && Array.isArray(pr.topPoly) && pr.topPoly.length === 8) {
            const shifted = shiftScalePoly(pr.topPoly, pr.cx, pr.cy, cPt.x - pr.cx, cPt.y - pr.cy, 1.05, 1.05);
            tracePolyScaled(ctx, shifted, cPt.x, cPt.y, 1);
          } else {
            traceScaledOctagon(ctx, cPt.x, cPt.y, pr.width + 3 * seamScale, pr.height + 3 * seamScale, thetaRad);
          }
          ctx.stroke();
        }
        ctx.restore();
      } else if (routeOverlay.kind === 'active' && routeOverlay.path.length >= 2) {
        const tPts = routeOverlay.path.map((idx) => floorCenters[idx]).filter(Boolean);
        drawTwoPassTealSeam(ctx, tPts, { gridScale: seamScale, isBridge: routeOverlay.isBridge, alpha: 1 });
      }

      if (frame.leadStub && (routeOverlay.kind === 'active' || routeOverlay.kind === 'active_head_only') && routeOverlay.headIdx >= 0) {
        const headPt = floorCenters[routeOverlay.headIdx];
        if (headPt) {
          drawTwoPassTealSeam(
            ctx,
            [headPt, { x: headPt.x + frame.leadStub.dx * seamScale, y: headPt.y + frame.leadStub.dy * seamScale }],
            { gridScale: seamScale, alpha: 0.72 },
          );
        }
      }
    } else if (routeOverlay.kind === 'assay' && routeOverlay.path.length >= 2) {
      const aPts = routeOverlay.path.map((idx) => floorCenters[idx]).filter(Boolean);
      const prog = frame.assayCascadePath && frame.assayCascadePath.length ? (frame.assayCascadeProgress || 1) : 1;
      drawAssayDirectionalPath(ctx, aPts, {
        gridScale: seamScale,
        isSpecimen: routeOverlay.isSpecimen,
        isBridge: routeOverlay.isBridge,
        progress: prog,
      });
    }

    // Z-Layer 2.5: Per-mote projected pocket-confined burst shards (strictly AFTER Z2 seams & BEFORE Z3 cubes; W4-S3-05)
    if (particles && particles.getActiveCount() > 0 && !tumble.active) {
      if (typeof particles.renderProjected === 'function') {
        _moteFrameRot = trayRot;
        _moteFrameTheta = thetaRad;
        _moteFrameGridScale = gridScale;
        _moteFrameZLift = -m.recessDropPx * 0.2;
        _moteRenderOpts.strideRatio = layout.cellStride / Math.max(1, layout.cubeSize);
        stats.lastFrameMotePasses = particles.renderProjected(ctx, projectMote25D, _moteRenderOpts);
      } else {
        const midProj = project25DPoint(layout.pivotX, layout.pivotY, layout, -m.recessDropPx * 0.2, m);
        ctx.save();
        ctx.translate(midProj.x, midProj.y);
        ctx.scale(midProj.scaleX, midProj.scaleY);
        if (isRotating) {
          ctx.rotate(thetaRad);
          ctx.scale(gridScale, gridScale);
        }
        stats.lastFrameMotePasses = particles.render(ctx);
        ctx.restore();
      }
    } else {
      stats.lastFrameMotePasses = 0;
    }

    // Z-Layer 3, 3.5 & 4: Painter-ordered back-to-front 3D Beveled Quartz Cubes + Dark Signals + Oriented Glyphs
    const cubeStatesFrame = new Array(cellCount);
    const drawnPos = new Array(cellCount);
    let peakVeinGleam = 0;
    const veinGleamByCell = {};

    if (tumble.active && tumble.plan) {
      // Pre-round tumble path: batch ALL pocket-floor shadows first, then draw airborne/bouncing stones back-to-front
      const tumbleEntries = new Array(cellCount);
      const shadowItems = new Array(cellCount);
      const incItems = [];
      for (let k = 0; k < drawOrder.length; k++) {
        const i = drawOrder[k];
        const st = resolveCubeState(i, frame, veinSet, traceSet, assaySet, activePath, activeHeadIdx);
        cubeStatesFrame[i] = st;
        if (st === 'vein_2x' || st === 'bridge_3x' || st === 'bridge_3x_head') {
          recordOnQuartzColor(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
        }
        if (st === 'active_head' || st === 'bridge_3x_head') {
          recordOnQuartzColor(ON_QUARTZ_SIGNALS.activeHeadCollar);
        }
        const cellProj = byLogical[i];
        const pose = poses[i];
        const tumblePose = evaluate25DTumbleCube(tumble.plan, i, tumble.elapsedMs, {
          cubeSize: layout.cubeSize,
          finalFace: board.faces[i],
          cubeFaces: board.cubeFaces[i],
          targetAngleDeg: effectiveCubeAngle(i, trayRot, board.orientationMode, board.cubeOrientations),
        });
        const rowScale = cellProj.rowScale || 1;
        const drawW = Math.max(4, cellProj.width * tumblePose.scaleX);
        const drawH = Math.max(4, cellProj.height * tumblePose.scaleY);
        const extraLift = (pose.zLift || 0) + tumblePose.zLift;
        const cx = snapPx(cellProj.cx + ((pose.offsetX || 0) + tumblePose.offsetX) * rowScale, layout.dpr);
        const cy = snapPx(cellProj.cy + ((pose.offsetY || 0) + tumblePose.offsetY - extraLift) * rowScale, layout.dpr);
        const extrudeH = stageMetrics.cubeExtrudeBasePx * rowScale * (st === 'assay_dim' ? 0.65 : 1.0);
        shadowItems[k] = {
          cx,
          cy,
          drawW,
          drawH,
          extrudeH,
          shadowShift: (pose.shadowOffsetX || 0) + tumblePose.shadowShift,
          shadowAlpha: tumblePose.shadowAlpha,
          topPoly: null,
        };
        tumbleEntries[k] = { i, st, cellProj, pose, tumblePose };
        if (drawW > 4 && drawH > 4) {
          incItems.push({ cx, cy, size: Math.min(drawW, drawH), variantId: inclusions[i] || 0, isDimmed: st === 'assay_dim' });
        }
      }
      drawBatchedCubeShadows(ctx, shadowItems, outerCut);
      // Fast nearest-neighbor sprite blits strictly while stones are tumbling/spinning in mid-air (restored immediately after!)
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      for (let k = 0; k < tumbleEntries.length; k++) {
        const e = tumbleEntries[k];
        const hasVeinCube = board.ruleset !== 'classic' && veinSet.has(e.i);
        const isBridgeDraw =
          hasVeinCube &&
          (e.st === 'bridge_3x' ||
            e.st === 'bridge_3x_head' ||
            (isAssay && assayVeinHits >= 2 && assaySet.has(e.i)));
        drawnPos[e.i] = drawCubeAndGlyph25D(
          ctx, e.i, e.cellProj, thetaRad, e.st, e.pose, e.tumblePose, isAssay, false, trayRot,
          { hasVein: hasVeinCube, isBridge: isBridgeDraw },
          { skipShadow: true, skipInclusion: true },
        );
      }
      ctx.restore();
      drawBatchedInclusions(ctx, incItems, thetaRad);
    } else {
      // Layer-batched settled & mid-turn path (0 top-face overlap -> mathematically exact painter's order, ~24x fewer Skia calls!)
      // During transient 60fps animations (rotation/claim burst/tumble), nearest-neighbor sprite blits
      // eliminate Skia CPU bilinear resampling overhead; pure Last-Light glint frames keep smooth settled crowns so non-gleaming stones have 0 pixel drift!
      const cubeItems = [];
      const bevelItems = isRotating ? [] : null;
      const incItems = isAnimating ? null : [];

      for (let k = 0; k < drawOrder.length; k++) {
        const i = drawOrder[k];
        const st = resolveCubeState(i, frame, veinSet, traceSet, assaySet, activePath, activeHeadIdx);
        cubeStatesFrame[i] = st;
        if (st === 'vein_2x' || st === 'bridge_3x' || st === 'bridge_3x_head') {
          recordOnQuartzColor(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
        }
        if (st === 'active_head' || st === 'bridge_3x_head') {
          recordOnQuartzColor(ON_QUARTZ_SIGNALS.activeHeadCollar);
        }
        const cellProj = byLogical[i];
        const pose = poses[i];
        const isDimmed = st === 'assay_dim';
        const isHovered = viewState.hoverLogicalIndex === i;
        const hoverLift = isHovered
          ? (isAssay ? Math.min(1.5, PERSPECTIVE_25D.hoverLiftPx) : PERSPECTIVE_25D.hoverLiftPx)
          : 0;
        const extraLift = (pose.zLift || 0) + hoverLift;
        const rowScale = cellProj.rowScale || 1;
        const drawW = cellProj.width;
        const drawH = cellProj.height;
        const baseSideW = Math.max(4, drawW);
        const baseSideH = Math.max(4, drawH);
        const cx = snapPx(cellProj.cx + (pose.offsetX || 0) * rowScale, layout.dpr);
        const cy = snapPx(cellProj.cy + (pose.offsetY || 0) * rowScale - extraLift * rowScale, layout.dpr);
        const extrudeH = stageMetrics.cubeExtrudeBasePx * rowScale * (isDimmed ? 0.65 : 1.0);
        if (dirtyClip) {
          const halfW = baseSideW * 0.65;
          const halfH = baseSideH * 0.65;
          if (
            cx + halfW < dirtyClip.x0 ||
            cx - halfW > dirtyClip.x1 ||
            cy + halfH + extrudeH + 14 < dirtyClip.y0 ||
            cy - halfH - 8 > dirtyClip.y1
          ) {
            continue;
          }
        }
        const shadowShift = (pose.shadowOffsetX || 0) + extraLift * 0.25;
        const shadowAlpha = pose.shadowAlpha ?? 1;
        const bevelSx = pose.bevelScaleX || 1;
        const bevelSy = pose.bevelScaleY || 1;
        const isCompressed = Math.abs(bevelSx - 1) > 1e-4 || Math.abs(bevelSy - 1) > 1e-4;
        const shiftDx = cx - cellProj.cx;
        const shiftDy = cy - cellProj.cy;
        const hasShiftOrScale = Math.abs(shiftDx) > 1e-4 || Math.abs(shiftDy) > 1e-4 || isCompressed;
        const drawTopPoly = isRotating && Array.isArray(cellProj.topPoly) && cellProj.topPoly.length === 8
          ? (hasShiftOrScale ? shiftScalePoly(cellProj.topPoly, cellProj.cx, cellProj.cy, shiftDx, shiftDy, bevelSx, bevelSy) : cellProj.topPoly)
          : null;
        const drawInnerPoly = isRotating && Array.isArray(cellProj.innerPoly) && cellProj.innerPoly.length === 8
          ? (hasShiftOrScale ? shiftScalePoly(cellProj.innerPoly, cellProj.cx, cellProj.cy, shiftDx, shiftDy, bevelSx, bevelSy) : cellProj.innerPoly)
          : null;

        const hasVeinCube = board.ruleset !== 'classic' && veinSet.has(i);
        const isBridgeDraw =
          hasVeinCube &&
          (st === 'bridge_3x' ||
            st === 'bridge_3x_head' ||
            (isAssay && assayVeinHits >= 2 && assaySet.has(i)));

        const item = {
          i,
          state: st,
          cellProj,
          pose,
          isDimmed,
          isHovered,
          cx,
          cy,
          drawW: baseSideW,
          drawH: baseSideH,
          rawW: drawW,
          rawH: drawH,
          extrudeH,
          shadowShift,
          shadowAlpha,
          bevelSx,
          bevelSy,
          isCompressed,
          topPoly: drawTopPoly,
          innerPoly: drawInnerPoly,
          veinCtx: { hasVein: hasVeinCube, isBridge: isBridgeDraw },
        };
        cubeItems.push(item);
        if (bevelItems && drawTopPoly && drawInnerPoly && drawW > 1.5 && drawH > 1.5) {
          bevelItems.push({
            outer: drawTopPoly,
            inner: drawInnerPoly,
            state: st,
            cx,
            cy,
            refSize: Math.min(drawW, drawH),
          });
        }
        if (incItems) {
          incItems.push({
            cx,
            cy,
            size: Math.min(drawW, drawH),
            variantId: inclusions[i] || 0,
            isDimmed,
          });
        }
      }

      // Layer 3A: All visible floor shadows in 1 batched fill
      drawBatchedCubeShadows(ctx, cubeItems, outerCut);

      // Layer 3B: All visible extruded quartz walls (batched flat NW bands mid-turn/burst; baked wallStripCanvas blits at rest)
      if (isRotating) {
        drawBatchedRotatedWalls(ctx, cubeItems);
      } else {
        drawBatchedSettledWalls(
          ctx,
          cubeItems,
          outerCut,
          isAnimating ? null : wallStripCanvas,
          bakedPlan.wallStripColW,
          bakedPlan.wallStripH,
        );
      }

      // Layer 3C: All visible frosted octagonal top crowns
      // Mid-turn: batched projected analytic bevels; Settled: pre-baked cubeAtlasCanvas (0 per-frame bevel fills/strokes!)
      if (isRotating) {
        if (bevelItems && bevelItems.length) {
          drawBatchedProjectedOctagonBevels(ctx, bevelItems, thetaRad, MATERIAL_PARAMS);
        }
      } else {
        if (isAnimating) {
          ctx.save();
          ctx.imageSmoothingEnabled = false;
        }
        for (let k = 0; k < cubeItems.length; k++) {
          const it = cubeItems[k];
          const hasBakedTile = Boolean(cubeAtlasCanvas && CUBE_STATE_INDEX[it.state] != null);
          if (hasBakedTile && it.rawW > 1.5 && it.rawH > 1.5) {
            const stIdx = CUBE_STATE_INDEX[it.state];
            const sx = stIdx * bakedPlan.cubeTilePx;
            const bw = it.isCompressed ? it.rawW * it.bevelSx : it.rawW;
            const bh = it.isCompressed ? it.rawH * it.bevelSy : it.rawH;
            ctx.drawImage(
              cubeAtlasCanvas,
              sx, 0, bakedPlan.cubeTilePx, bakedPlan.cubeTilePx,
              it.cx - bw * 0.5,
              it.cy - bh * 0.5,
              bw,
              bh,
            );
          } else if (it.rawW > 1.5 && it.rawH > 1.5) {
            ctx.save();
            ctx.translate(it.cx, it.cy);
            const minD = Math.max(1, Math.min(it.rawW, it.rawH));
            ctx.scale(it.bevelSx * (it.rawW / minD), it.bevelSy * (it.rawH / minD));
            drawOctagonBevel(ctx, 0, 0, minD, 0, it.state, { ...MATERIAL_PARAMS, outerCut });
            ctx.restore();
          }
        }
        if (isAnimating) {
          ctx.restore();
        }
      }
      stats.lastFrameCubeDraws += cubeItems.length;

      if (isAssay && viewState.hoverLogicalIndex >= 0) {
        const hIt = cubeItems.find((it) => it.isHovered && it.rawW > 1.5 && it.rawH > 1.5);
        if (hIt) {
          ctx.save();
          ctx.strokeStyle = BRASS_DECORATIVE.plateLit;
          ctx.lineWidth = 1.8;
          ctx.lineJoin = 'round';
          if (hIt.topPoly && hIt.topPoly.length === 8) {
            ctx.beginPath();
            ctx.moveTo(hIt.topPoly[0].x, hIt.topPoly[0].y);
            for (let p = 1; p < 8; p++) ctx.lineTo(hIt.topPoly[p].x, hIt.topPoly[p].y);
            ctx.closePath();
            ctx.stroke();
          } else {
            const bw = hIt.isCompressed ? hIt.rawW * hIt.bevelSx : hIt.rawW;
            const bh = hIt.isCompressed ? hIt.rawH * hIt.bevelSy : hIt.rawH;
            const hw = bw * 0.5;
            const hh = bh * 0.5;
            const cutX = bw * outerCut;
            const cutY = bh * outerCut;
            ctx.beginPath();
            ctx.moveTo(hIt.cx - hw + cutX, hIt.cy - hh);
            ctx.lineTo(hIt.cx + hw - cutX, hIt.cy - hh);
            ctx.lineTo(hIt.cx + hw, hIt.cy - hh + cutY);
            ctx.lineTo(hIt.cx + hw, hIt.cy + hh - cutY);
            ctx.lineTo(hIt.cx + hw - cutX, hIt.cy + hh);
            ctx.lineTo(hIt.cx - hw + cutX, hIt.cy + hh);
            ctx.lineTo(hIt.cx - hw, hIt.cy + hh - cutY);
            ctx.lineTo(hIt.cx - hw, hIt.cy - hh + cutY);
            ctx.closePath();
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Layer 3D: All 25 outer-rim crystal inclusion hairlines in 1 batched stroke on settled frames
      if (incItems && incItems.length) {
        drawBatchedInclusions(ctx, incItems, thetaRad);
      }

      // Layer 3E-1: All visible oriented glyphs via direct setTransform (0 per-cube save/restore stack churn!)
      if (isAnimating) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
      }
      const canFastTransform = typeof ctx.setTransform === 'function' && typeof ctx.transform === 'function';
      const fastScaleX = canFastTransform ? plan.mainScaleX : 0;
      const fastScaleY = canFastTransform ? plan.mainScaleY : 0;
      if (fastScaleX > 0) {
        ctx.fillStyle = isAssay ? QUARTZ_STATES.assay_dim.glyphInk : QUARTZ_STATES.idle.glyphInk;
      }
      for (let k = 0; k < cubeItems.length; k++) {
        const it = cubeItems[k];
        const { glyphRad, showUnderline } = drawCubeGlyph25D(
          ctx, it.i, it.cellProj, it.cx, it.cy, it.drawH, thetaRad, isRotating, null, isAssay, trayRot, it.veinCtx,
          fastScaleX, fastScaleY,
        );
        drawnPos[it.i] = {
          cubeDrawX: it.cx,
          cubeDrawY: it.cy,
          drawW: it.drawW,
          drawH: it.drawH,
          topPoly: it.topPoly,
          glyphRad,
          showUnderline,
        };
      }
      if (fastScaleX > 0) {
        ctx.setTransform(fastScaleX, 0, 0, fastScaleY, 0, 0);
      }
      if (isAnimating) {
        ctx.restore();
      }

      // Layer 3E-2: Guarded on-quartz signals (0 object allocations or calls on quiescent stones)
      const checkPairedVein = !isAssay && board.ruleset !== 'classic' && activeVeinHits === 1;
      const glintIdx = isAssay ? -1 : viewState.glintCellIndex;
      const canGleam = !isAssay && !tumble.active && board.ruleset !== 'classic';
      for (let k = 0; k < cubeItems.length; k++) {
        const it = cubeItems[k];
        const pose = it.pose;
        const isPairedVeinFocus = checkPairedVein && it.veinCtx.hasVein && !traceSet.has(it.i);
        const isGlintCell = glintIdx === it.i;
        const hasRim = Boolean(pose && pose.rimSignal);
        const cellVeinGleam =
          canGleam && it.veinCtx.hasVein && pose && pose.veinGleamProgress >= 0 && pose.veinGleamProgress < 1
            ? resolveCellVeinGleamIntensity({
                ruleset: board.ruleset,
                hasVein: true,
                isAssay: false,
                tumbleActive: false,
                veinGleamProgress: pose.veinGleamProgress,
              })
            : 0;
        if (cellVeinGleam > 0) {
          veinGleamByCell[it.i] = +cellVeinGleam.toFixed(3);
          if (cellVeinGleam > peakVeinGleam) peakVeinGleam = cellVeinGleam;
        }
        if (it.isHovered || isPairedVeinFocus || isGlintCell || hasRim || cellVeinGleam > 0) {
          drawOnQuartzSignals(
            ctx,
            it.cx,
            it.cy,
            it.drawW,
            it.drawH,
            thetaRad,
            {
              pose,
              isPairedVeinFocus,
              isGlintCell,
              isHovered: it.isHovered,
              topPoly: it.topPoly,
              veinGleamIntensity: cellVeinGleam,
            },
            recordOnQuartzColor,
          );
        }
      }
    }

    if (!tumble.active) {
      if (!isAssay && (routeOverlay.kind === 'active' || routeOverlay.kind === 'active_head_only')) {
        drawPathJoinTicksAndHead(ctx, routeOverlay.path, drawnPos, thetaRad, { isAssay: false, isBridge: routeOverlay.isBridge }, recordOnQuartzColor);
      } else if (routeOverlay.kind === 'assay' && routeOverlay.path.length >= 2) {
        drawPathJoinTicksAndHead(ctx, routeOverlay.path, drawnPos, thetaRad, { isAssay: true, isBridge: routeOverlay.isBridge, isSpecimen: routeOverlay.isSpecimen }, recordOnQuartzColor);
      }
    }

    // Z-Layer 5: Screen-pinned upright CornerRig pills (s(t)-scaled, 0.65 mid-spin alpha)
    const cornerAlpha = tumble.active
      ? clamp((tumble.elapsedMs - tumble.durationMs * 0.72) / (tumble.durationMs * 0.25), 0, 1)
      : (frame.cornerRigAlpha != null ? frame.cornerRigAlpha : 1);
    const frameVeinBadges = [];
    if (cornerAlpha > 0.02) {
      const trayVeinCubePx = resolveTrayVeinBadgeCubePx(layout);
      for (let k = 0; k < drawOrder.length; k++) {
        const i = drawOrder[k];
        const hasVein = board.ruleset !== 'classic' && veinSet.has(i);
        const stepNum = isAssay && assayStepMap.has(i) ? assayStepMap.get(i) : null;
        if (!hasVein && stepNum == null) continue;
        const drawn = drawnPos[i];
        if (!drawn) continue;
        const isBridgeCube =
          (cubeStatesFrame[i] === 'bridge_3x' ||
            cubeStatesFrame[i] === 'bridge_3x_head' ||
            (isAssay && assayVeinHits >= 2 && assaySet.has(i))) && hasVein;
        let stepOutDir = null;
        if (stepNum != null && stepNum < assayPath.length) {
          const nextIdx = assayPath[stepNum];
          const curP = byLogical[i];
          const nxtP = byLogical[nextIdx];
          if (curP && nxtP) {
            const dx = nxtP.cx - curP.cx;
            const dy = nxtP.cy - curP.cy;
            const len = Math.hypot(dx, dy) || 1;
            stepOutDir = { ux: dx / len, uy: dy / len };
          }
        }
        const renderedVeinPill = drawCornerRigPills(ctx, drawn.cubeDrawX, drawn.cubeDrawY, drawn.drawW, drawn.drawH, layout.cubeSize, gridScale, cornerAlpha, {
          ruleset: board.ruleset,
          isAssay,
          isQu: normalizeFace(board.faces[i] || 'A') === 'Qu',
          hasVein,
          isBridge: isBridgeCube,
          stepNum,
          stepTotal: assayPath.length,
          stepOutDir,
          isSpecimenPath: assayIsSpecimen,
          dividerPx: layout.dividerPx,
          dpr: layout.dpr,
          showUnderline: drawn.showUnderline,
          glyphAngleDeg: ((drawn.glyphRad || 0) * 180) / Math.PI,
          highContrast: viewState.highContrast,
          veinBadgeCubeSize: trayVeinCubePx,
        });
        if (renderedVeinPill) {
          frameVeinBadges.push({
            logicalIndex: i,
            label: renderedVeinPill.label,
            compact: Boolean(renderedVeinPill.compact),
            isBridge: Boolean(renderedVeinPill.isBridge),
          });
        }
      }
    }
    stats.lastFrameVeinBadges = frameVeinBadges;

    // Z-Layer 5: Stationary CellSocket Concentric Dual-Ring Keyboard Focus (RC-02)
    if (!tumble.active && viewState.focusedVisualIndex >= 0 && viewState.focusedVisualIndex < cellCount && Math.abs(thetaRad) < 1e-5) {
      drawStationaryFocusRing(ctx, projRects[viewState.focusedVisualIndex]);
      stats.lastFrameFocusRingVisualIndex = viewState.focusedVisualIndex;
    }

    // Sliding Cedar Sluice Veil during 2.5D pre-round tumble opening OR rig VEIL_OPEN_AND_TUMBLE
    let veilOpen = frame.veilOpenProgress;
    if (tumble.active && tumble.plan) {
      const lidU = clamp(tumble.elapsedMs / Math.max(1, tumble.plan.lidOpenEndMs), 0, 1);
      veilOpen = Math.min(veilOpen, EASING.easeOutCubic(lidU));
    }
    if (veilOpen < 0.999) {
      drawVeilShutter(ctx, layout, {
        openProgress: veilOpen,
        latchOffsetY: frame.latchOffsetY,
        dailyDateStr: board.dailyDateStr,
        ruleset: board.ruleset,
        seed: board.seed,
        rotation: trayRot,
        wallStripCanvas,
        wallStripPlan: bakedPlan,
        skipBackdrop: true,
      });
      stats.lastFrameVeilRotation = trayRot;
    }

    if (!dirtyClip) {
      if (
        !isRotating &&
        !tumble.active &&
        !isAssay &&
        !isAnimating &&
        !ghostVisible &&
        canFastCopyTrayBase &&
        (veilOpen == null || veilOpen >= 0.999)
      ) {
        frameCache.valid = true;
        frameCache.layout = layout;
        frameCache.trayRot = trayRot;
        frameCache.ruleset = board.ruleset;
        frameCache.seed = board.seed;
        frameCache.facesRef = board.faces;
        frameCache.orientationMode = board.orientationMode;
        frameCache.glintCellIndex = viewState.glintCellIndex;
        frameCache.focusedVisualIndex = viewState.focusedVisualIndex;
        frameCache.hoverLogicalIndex = viewState.hoverLogicalIndex;
        frameCache.highContrast = viewState.highContrast;
        frameCache.lastLightEnabled = Boolean(frame.lastLightEnabled);
        frameCache.lastLightRimAlpha = frameLastLightRim;
        frameCache.compassOrientation = frameCompass;
        frameCache.prevDirty = null;
      } else {
        frameCache.valid = false;
        frameCache.prevDirty = null;
      }
    }

    stats.lastFrameOnQuartzColors = Array.from(onQuartzColorSet);
    stats.lastFrameVeinGleamPeak = +peakVeinGleam.toFixed(3);
    stats.lastFrameVeinGleamCells = veinGleamByCell;
    stats.ghostTraceVisible = ghostVisible;
    stats.lastFrameRouteOverlay = routeOverlay;
    ctx.restore();
  }

  function step(dtMs) {
    const dt = Math.max(0, Math.min(Number(dtMs) || 0, 200));
    if (dt <= 0) return;

    if (tumble.active && tumble.plan) {
      const prevElapsed = tumble.elapsedMs;
      tumble.elapsedMs += dt;
      tumblePhaseTracker.observe(prevElapsed, tumble.elapsedMs, clock.now());
      if (tumble.elapsedMs >= tumble.durationMs) {
        tumble.elapsedMs = tumble.durationMs;
        tumble.active = false;
        tumblePhaseTracker.complete(clock.now(), { skipped: false, reducedMotion: false });
        const cb = tumble.onComplete;
        tumble.onComplete = null;
        if (!tumble.completeFired) {
          tumble.completeFired = true;
          if (cb) cb({ skipped: false, landingTimestampsMs: [...tumble.plan.landingTimestampsMs] });
        }
      }
    }
  }

  function needsAnimation() {
    if (destroyed) return false;
    if (tumble.active) return true;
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

  function onRafFrame(ts) {
    rafId = null;
    if (destroyed) return;
    inFrame = true;
    needsNextFrame = false;
    stats.rafTicks++;

    const rawDt = lastRafTs === null ? 16.67 : ts - lastRafTs;
    lastRafTs = ts;
    const frameDt = clock.clampSimDt(rawDt);

    if (frameDt > 0) {
      step(frameDt);
      if (rig) rig.step(frameDt);
      else if (particles) particles.step(frameDt);
    }

    renderFrame();
    inFrame = false;

    if (needsAnimation() || needsNextFrame) {
      needsNextFrame = false;
      rafId = requestRaf(onRafFrame);
    } else {
      lastRafTs = null;
    }
  }

  function isCurrentlyVeiled() {
    return forceVeiled || Boolean(rig && rig.isVeiled());
  }

  function stopIdleRaf() {
    if (rafId !== null && !inFrame && !needsAnimation()) {
      cancelRaf(rafId);
      rafId = null;
      lastRafTs = null;
    }
  }

  function requestRender() {
    if (destroyed) return;
    if (clock.isDeterministic()) {
      renderFrame();
      stopIdleRaf();
      return;
    }
    if (!needsAnimation()) {
      renderFrame();
      stopIdleRaf();
      return;
    }
    scheduleRaf();
  }

  function startTumble(opts = {}) {
    forceVeiled = false;
    const tumblePlan = create25DTumblePlan({
      gridSize: layout.gridSize,
      seed: opts.seed !== undefined ? opts.seed : board.seed,
      veinIndices: board.veinIndices,
      ruleset: board.ruleset,
      rotation: opts.rotation !== undefined ? opts.rotation : getCurrentRotation(),
      durationMs: opts.durationMs || TUMBLE_25D_DURATION_MS,
    });
    tumble.plan = tumblePlan;
    tumble.durationMs = tumblePlan.durationMs;
    tumble.completeFired = false;
    tumblePhaseTracker.begin(tumblePlan, clock.now());

    const contactPayload = {
      primaryContacts: [...(tumblePlan.primaryContacts || [])],
      reboundContacts: [...(tumblePlan.reboundContacts || [])],
      firstContactMs: tumblePlan.firstContactMs,
      lastFirstContactMs: tumblePlan.lastFirstContactMs,
      earliestReboundMs: tumblePlan.earliestReboundMs,
      landingTimestampsMs: [...tumblePlan.landingTimestampsMs],
      bounce2TimestampsMs: [...(tumblePlan.bounce2TimestampsMs || [])],
    };

    const reduced = (opts.motionProfile || viewState.motionProfile) === 'reduced' || Boolean(opts.instant);
    if (reduced) {
      tumble.active = false;
      tumble.elapsedMs = tumblePlan.durationMs;
      tumble.onComplete = null;
      tumble.completeFired = true;
      tumblePhaseTracker.complete(clock.now(), { skipped: false, reducedMotion: true });
      renderFrame();
      stopIdleRaf();
      if (typeof opts.onComplete === 'function') {
        opts.onComplete({
          skipped: false,
          instant: true,
          ...contactPayload,
        });
      }
      return {
        durationMs: 0,
        ...contactPayload,
      };
    }

    tumble.active = true;
    tumble.elapsedMs = 0;
    tumble.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    requestRender();
    return {
      durationMs: tumblePlan.durationMs,
      ...contactPayload,
    };
  }

  function skipTumble() {
    if (!tumble.active) return false;
    tumble.elapsedMs = tumble.durationMs;
    tumble.active = false;
    tumblePhaseTracker.complete(clock.now(), { skipped: true, reducedMotion: false });
    const cb = tumble.onComplete;
    tumble.onComplete = null;
    renderFrame();
    stopIdleRaf();
    if (isCurrentlyVeiled()) {
      tumble.completeFired = true;
      return true;
    }
    if (!tumble.completeFired) {
      tumble.completeFired = true;
      if (cb) cb({ skipped: true, landingTimestampsMs: tumble.plan ? [...tumble.plan.landingTimestampsMs] : [] });
    }
    return true;
  }

  function snapVeilClosed(opts = {}) {
    tumble.active = false;
    tumble.elapsedMs = tumble.durationMs;
    tumble.onComplete = null;
    tumble.completeFired = true;
    forceVeiled = true;
    frameCache.valid = false;
    frameCache.prevDirty = null;
    if (!opts?.deferRender) renderFrame();
    stopIdleRaf();
  }

  function openFromPause(opts = {}) {
    tumble.active = false;
    forceVeiled = false;
    frameCache.valid = false;
    frameCache.prevDirty = null;
    if (!opts?.deferRender) renderFrame();
  }

  function rotate(dir = 1, opts = {}) {
    const stepDir = dir < 0 ? -1 : 1;
    board.rotation = normalizeRotation(getCurrentRotation() + stepDir);
    if (rig && typeof rig.rotate === 'function') {
      rig.rotate(stepDir, opts);
    }
    requestRender();
    return board.rotation;
  }

  function setTableArtImage(img) {
    if (destroyed) return;
    tableArtImage = img || null;
    rebuildAtlases();
    requestRender();
  }

  function resize(next = {}) {
    if (destroyed) return layout;
    frameCache.valid = false;
    frameCache.prevDirty = null;
    const prevGrid = layout.gridSize;
    const nextOuter = next.outerPx ?? layout.outerPx;
    const nextWidth = next.width !== undefined ? next.width : (next.outerPx !== undefined ? next.outerPx : layout.width);
    const nextHeight = next.height !== undefined ? next.height : (next.outerPx !== undefined ? next.outerPx : layout.height);

    layout = computeTrayLayout({
      playTray: next.playTray ?? layout.playTray,
      outerPx: nextOuter,
      width: nextWidth,
      height: nextHeight,
      gridSize: next.gridSize ?? layout.gridSize,
      dpr: next.dpr ?? layout.dpr,
      bezelPx: next.bezelPx,
      dividerPx: next.dividerPx,
    });
    stageMetrics = compute25DStageMetrics(layout);
    if (rig) rig.configure({ gridSize: layout.gridSize, cubeSize: layout.cubeSize });
    plan = computeAtlasPlan(layout);
    syncMainCanvasSize();

    const nextRawDpr = next.rawDpr !== undefined
      ? Number(next.rawDpr)
      : (next.dpr !== undefined ? Number(next.dpr) : currentRawDpr);
    if (Number.isFinite(nextRawDpr) && nextRawDpr > 0) {
      currentRawDpr = nextRawDpr;
    }
    const rawDprChanged = currentRawDpr !== bakedRawDpr;

    const layoutChangedFromBaked =
      !bakedLayout ||
      layout.gridSize !== bakedLayout.gridSize ||
      layout.outerPx !== bakedLayout.outerPx ||
      layout.width !== bakedLayout.width ||
      layout.height !== bakedLayout.height ||
      layout.dpr !== bakedLayout.dpr ||
      layout.bezelPx !== bakedLayout.bezelPx ||
      layout.dividerPx !== bakedLayout.dividerPx;

    const trayBaseChanged =
      !bakedTrayBaseLayout ||
      layout.gridSize !== bakedTrayBaseLayout.gridSize ||
      layout.outerPx !== bakedTrayBaseLayout.outerPx ||
      layout.width !== bakedTrayBaseLayout.width ||
      layout.height !== bakedTrayBaseLayout.height ||
      layout.dpr !== bakedTrayBaseLayout.dpr ||
      layout.bezelPx !== bakedTrayBaseLayout.bezelPx ||
      layout.dividerPx !== bakedTrayBaseLayout.dividerPx;

    if (next.immediate === true || layout.gridSize !== prevGrid) {
      if (resizeTimerId !== null) {
        clock.clearTimeout(resizeTimerId);
        resizeTimerId = null;
      }
      if (layoutChangedFromBaked) {
        rebuildAtlases();
      } else if (trayBaseChanged) {
        rebuildTrayBase();
      }
      renderFrame();
      return layout;
    }

    if (trayBaseChanged) {
      rebuildTrayBase();
    }
    renderFrame();
    if (!layoutChangedFromBaked && !rawDprChanged) {
      return layout;
    }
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
    frameCache.valid = false;
    frameCache.prevDirty = null;
    const prevGrid = layout.gridSize;
    const prevRuleset = board.ruleset;
    if (Array.isArray(next.faces)) board.faces = next.faces.map(normalizeFace);
    if (Array.isArray(next.cubeFaces)) board.cubeFaces = next.cubeFaces.map((f) => f.map(normalizeFace));
    else if (Array.isArray(next.faces)) board.cubeFaces = [];
    if (Array.isArray(next.cubeOrientations)) {
      board.cubeOrientations = next.cubeOrientations.map(normalizeOrientationAngle);
    } else if (next.seed !== undefined && next.seed !== board.seed) {
      const cnt = (next.gridSize === 5 ? 5 : next.gridSize === 4 ? 4 : layout.gridSize) ** 2;
      board.cubeOrientations = new Array(cnt).fill(0);
    }
    if (next.orientationMode === 'aligned' || next.orientationMode === 'random') {
      board.orientationMode = next.orientationMode;
    }
    if (Array.isArray(next.veinIndices)) board.veinIndices = [...next.veinIndices];
    if (next.ruleset === 'classic' || next.ruleset === 'quartz') board.ruleset = next.ruleset;
    if (typeof next.dailyDateStr === 'string') board.dailyDateStr = next.dailyDateStr;
    if (next.seed !== undefined) board.seed = normalizeSeed(next.seed);
    if (Number.isInteger(next.rotation)) board.rotation = normalizeRotation(next.rotation);
    const nextGrid = next.gridSize === 5 ? 5 : next.gridSize === 4 ? 4 : layout.gridSize;
    inclusions = assignCubeInclusions(nextGrid, board.seed);

    if (nextGrid !== prevGrid || board.ruleset !== prevRuleset || !bakedLayout || bakedLayout.gridSize !== nextGrid) {
      layout = computeTrayLayout({
        playTray: layout.playTray,
        outerPx: layout.outerPx,
        width: layout.width,
        height: layout.height,
        gridSize: nextGrid,
        dpr: layout.dpr,
      });
      stageMetrics = compute25DStageMetrics(layout);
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

  function setState(next = {}, opts = {}) {
    if (Array.isArray(next.tracePath)) viewState.tracePath = [...next.tracePath];
    if (Array.isArray(next.assayPath)) viewState.assayPath = [...next.assayPath];
    if (typeof next.assayPathIsSpecimen === 'boolean') viewState.assayPathIsSpecimen = next.assayPathIsSpecimen;
    if (Number.isInteger(next.focusedVisualIndex)) viewState.focusedVisualIndex = next.focusedVisualIndex;
    if (Number.isInteger(next.glintCellIndex)) viewState.glintCellIndex = next.glintCellIndex;
    if (Number.isInteger(next.hoverLogicalIndex)) viewState.hoverLogicalIndex = next.hoverLogicalIndex;
    if (typeof next.highContrast === 'boolean') viewState.highContrast = next.highContrast;
    if (typeof next.isAssay === 'boolean') viewState.isAssay = next.isAssay;
    if (typeof next.veiled === 'boolean') forceVeiled = next.veiled;
    if (next.motionProfile === 'reduced' || next.motionProfile === 'full') {
      viewState.motionProfile = next.motionProfile;
      if (viewState.motionProfile === 'reduced' && tumble.active) {
        skipTumble();
      }
    }
    if (next.orientationMode === 'aligned' || next.orientationMode === 'random') {
      board.orientationMode = next.orientationMode;
    }
    if (!opts?.deferRender) requestRender();
  }

  function projectCellRects() {
    return projectCellRects25D(layout, getCurrentRotation(), getActiveRotTransform());
  }

  function hitTestCell(localX, localY) {
    return hitTestCell25D(localX, localY, layout, getCurrentRotation(), getActiveRotTransform());
  }

  function raycastCell(clientX, clientY) {
    if (!mainCanvas || typeof mainCanvas.getBoundingClientRect !== 'function') {
      return hitTestCell(clientX, clientY);
    }
    const r = mainCanvas.getBoundingClientRect();
    return hitTestCell(clientX - r.left, clientY - r.top);
  }

  function getRenderStats() {
    const propLayout = compute25DPropLayout(layout, stageMetrics);
    return {
      renderer: 'canvas25d',
      dpr: plan.dpr,
      width: layout.width,
      height: layout.height,
      atlasVramBytes: stats.atlasVramBytes,
      totalCanvasVramBytes: stats.totalCanvasVramBytes,
      mainVramBytes: stats.mainVramBytes,
      trayBaseVramBytes: stats.trayBaseVramBytes,
      wallStripVramBytes: stats.wallStripVramBytes,
      shadowBlurCalls: stats.shadowBlurCalls,
      activeMotes: particles ? particles.getActiveCount() : 0,
      lastFrameMotePasses: stats.lastFrameMotePasses,
      particleRenderAllocations: 0,
      rafTicks: stats.rafTicks,
      rafArmed: rafId !== null,
      renderFrames: stats.renderFrames,
      atlasRebuilds: stats.atlasRebuilds,
      trayBaseRebuilds: stats.trayBaseRebuilds,
      trayBaseW: bakedTrayBasePlan ? bakedTrayBasePlan.trayBaseW : 0,
      trayBaseH: bakedTrayBasePlan ? bakedTrayBasePlan.trayBaseH : 0,
      trayBaseMatchesLayout: Boolean(
        trayBaseCanvas &&
        bakedTrayBasePlan &&
        bakedTrayBaseLayout &&
        bakedTrayBasePlan.trayBaseW === plan.trayBaseW &&
        bakedTrayBasePlan.trayBaseH === plan.trayBaseH &&
        bakedTrayBaseLayout.width === layout.width &&
        bakedTrayBaseLayout.height === layout.height &&
        bakedTrayBaseLayout.outerPx === layout.outerPx &&
        bakedTrayBaseLayout.gridSize === layout.gridSize,
      ),
      lastFrameCubeDraws: stats.lastFrameCubeDraws,
      lastFrameGlyphDraws: stats.lastFrameGlyphDraws,
      lastFrameVeiled: stats.lastFrameVeiled,
      veilRotation: stats.lastFrameVeilRotation,
      focusedVisualIndex: viewState.focusedVisualIndex,
      focusRingVisualIndex: stats.lastFrameFocusRingVisualIndex,
      hoverLogicalIndex: viewState.hoverLogicalIndex,
      isAssay: Boolean(viewState.isAssay),
      assayPath: Array.isArray(viewState.assayPath) ? [...viewState.assayPath] : [],
      ghostTraceVisible: stats.ghostTraceVisible,
      lastFrameRouteOverlay: stats.lastFrameRouteOverlay
        ? {
            ...stats.lastFrameRouteOverlay,
            path: [...(stats.lastFrameRouteOverlay.path || [])],
            echoIndices: [...(stats.lastFrameRouteOverlay.echoIndices || [])],
          }
        : null,
      veiled: forceVeiled || Boolean(rig && rig.isVeiled()),
      tumbleActive: tumble.active,
      tumbleElapsedMs: Math.round(tumble.elapsedMs),
      tumbleDurationMs: tumble.durationMs,
      tumbleProgress: tumble.durationMs > 0 ? +(Math.min(1, Math.max(0, tumble.elapsedMs / tumble.durationMs))).toFixed(3) : 1,
      tumblePhaseMarkers: tumblePhaseTracker.snapshot(),
      orientationMode: board.orientationMode,
      topTaper: stageMetrics.topTaper,
      tableArtLoaded: Boolean(tableArtImage),
      propSpritesLoaded,
      propSpriteSizes: propSpriteImages
        ? {
            quartzCluster: [propSpriteImages.quartzCluster?.naturalWidth || propSpriteImages.quartzCluster?.width || 0, propSpriteImages.quartzCluster?.naturalHeight || propSpriteImages.quartzCluster?.height || 0],
            brassLoupe: [propSpriteImages.brassLoupe?.naturalWidth || propSpriteImages.brassLoupe?.width || 0, propSpriteImages.brassLoupe?.naturalHeight || propSpriteImages.brassLoupe?.height || 0],
            fieldJournal: [propSpriteImages.fieldJournal?.naturalWidth || propSpriteImages.fieldJournal?.width || 0, propSpriteImages.fieldJournal?.naturalHeight || propSpriteImages.fieldJournal?.height || 0],
          }
        : null,
      propsVisible: propLayout.propsVisible,
      propScaleMetrics: propLayout,
      lastFrameOnQuartzColors: [...stats.lastFrameOnQuartzColors],
      lastFrameVeinBadges: stats.lastFrameVeinBadges.map((b) => ({ ...b })),
      lastFrameVeinGleamPeak: stats.lastFrameVeinGleamPeak,
      lastFrameVeinGleamCells: { ...stats.lastFrameVeinGleamCells },
      microDebossEnabled: layout.microDebossEnabled,
    };
  }

  function destroy() {
    destroyed = true;
    tumble.active = false;
    tumble.onComplete = null;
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
    disposeCanvas(wallStripCanvas);
    disposeCanvas(activeGlyphCanvas);
    disposeCanvas(assayGlyphCanvas);
    trayBaseCanvas = null;
    cubeAtlasCanvas = null;
    wallStripCanvas = null;
    activeGlyphCanvas = null;
    assayGlyphCanvas = null;
  }

  // Initial atlas bake
  rebuildAtlases();

  // Lazily decode embedded Cycles alpha prop sprites (0 network, 100% file:// untainted, skipped under ?art=0)
  if (!artDisabled && !propSpriteImages && typeof Image === 'function') {
    const keys = ['quartzCluster', 'brassLoupe', 'fieldJournal'];
    const loaded = {};
    let remaining = keys.length;
    const onSettle = () => {
      remaining--;
      if (remaining > 0 || destroyed) return;
      if (keys.every((k) => isSpriteReady(loaded[k]))) {
        cachedDecodedPropSprites = loaded;
        propSpriteImages = loaded;
        propSpritesLoaded = true;
        rebuildAtlases();
        renderFrame();
      }
    };
    for (const k of keys) {
      const uri = PROP_SPRITES_25D[k];
      if (typeof uri !== 'string' || !uri.startsWith('data:image/webp;base64,')) {
        onSettle();
        continue;
      }
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        loaded[k] = img;
        onSettle();
      };
      img.onerror = () => onSettle();
      img.src = uri;
    }
  }

  return {
    ok: true,
    rendererType: 'canvas25d',
    renderFrame,
    requestRender,
    step,
    resize,
    rebuildAtlases,
    setBoard,
    setState,
    setTableArtImage,
    startTumble,
    skipTumble,
    snapVeilClosed,
    openFromPause,
    rotate,
    projectCellRects,
    getCellRects: projectCellRects,
    hitTestCell,
    raycastCell,
    isTumbling: () => tumble.active,
    isIdle: () => !tumble.active && (!rig || rig.isIdle()) && (!particles || particles.getActiveCount() === 0),
    getLayout: () => layout,
    getStageMetrics: () => stageMetrics,
    getAtlasPlan: () => plan,
    getRenderStats,
    destroy,
  };
}

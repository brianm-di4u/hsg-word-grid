// Angled 3D Ouachita Cedar Workbench, Deep Cedar Sluice Container, 10 Blender 5.2 Sculpted
// Tabletop Pieces, Offline Studio Reflection Probe, Micro-Detail PBR, Recessed Trace Conduits
// & Deterministic Physical Pre-Round 3D Cube Tumble (OD-W4-01..03, OD-W5-01..03, W6-BL-02).
// Pure ESM compatible with shared/tools/inline.mjs (named const/function exports only, deterministic PRNG).

import { THREE } from './three-lib.js';
import {
  CUBE_ORIENTATION,
  GRID_CONFIGS,
  KINEMATICS,
  MICRO_ANATOMY,
  PARTICLES,
  RENDER_BUDGETS,
  WORKBENCH_PROP_METRICS_MM,
  buildTumbleContactPlan,
  getEffectiveDpr,
} from './config.js';
import { computeTrayLayout } from './render.js';
import {
  BRASS_DECORATIVE,
  CEDAR,
  ON_QUARTZ_SIGNALS,
  QUARTZ_STATES,
  SEMANTIC_CHANNELS,
  resolveVeinBridgeMarker,
  rotationScale,
} from './materials.js';
import {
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
  MOTE_PALETTE,
  MOTE_SHAPES,
  evalRockInLakeInto,
  computePocketClampedLocalPos,
} from './particles.js';
import {
  EASING,
  RENDER_MODES,
  createTumblePhaseTracker,
  resolveActiveRouteOverlay,
  resolveCellVeinGleamIntensity,
} from './rig.js';

export const TUMBLE_3D_DURATION_MS = 780;
export const VEIL_LIFT_DURATION_MS = 190;

export const QUALITY_TIERS = Object.freeze({
  ultra: Object.freeze({
    id: 'ultra',
    shadowMapSize: 2048,
    maxAnisotropy: 16,
    dprCap: 2.0,
    envScale: 1.0,
    shadowRadius: 3.4,
    useBumpMaps: true,
    veinCollarDetail: 'full',
  }),
  high: Object.freeze({
    id: 'high',
    shadowMapSize: 1024,
    maxAnisotropy: 8,
    dprCap: 1.5,
    envScale: 0.58,
    shadowRadius: 2.2,
    useBumpMaps: false,
    veinCollarDetail: 'simple',
  }),
});

// Per-material Studio Reflection Probe intensities (W6-BL-02, Wave 6 Ruling 21):
// quartz_top stays strictly <= 0.10 so flat letter crowns retain glare-free >= 7:1 contrast,
// while clearcoat quartz bevels/cluster, brushed brass, and optical loupe glass gleam richly.
export const ENV_INTENSITIES = Object.freeze({
  quartzTop: 0.08,
  quartzBevel: 1.15,
  quartzSides: 0.78,
  quartzCluster: 1.15,
  veinPip: 1.15,
  veinMineral: 0.04,
  brassAntique: 0.95,
  brassPlate: 0.42,
  loupeBrass: 0.64,
  loupeGlass: 1.25,
  brassDark: 0.24,
  cedarFrame: 0.20,
  cedarFloor: 0.14,
  tableCedar: 0.18,
  leather: 0.22,
  veilCedar: 0.11,
  veilBrass: 0.22,
  matteDim: 0.0,
  moteQuartz: 1.05,
});

// W2-S1-05 / W3-S2-03 / W3-S3-05 / W3-S4-06 / W3-S5-07: Plate-specific weathered brushed brass
// response separating broad fitted tray brackets/escutcheon (<= 3.5:1 vs adjacent cedar across
// all 4 corners, Ultra/High, loaded PBR & procedural) from the handheld loupe casing and Last Light.
export const BRASS_PLATE_SURFACE = Object.freeze({
  procPlateColor: 0x9b8258,
  procEscutcheonColor: 0x947c54,
  procPlateRoughness: 0.56,
  procPlateMetalness: 0.52,
  procLoupeColor: 0xb49c6f,
  procLoupeRoughness: 0.32,
  procLoupeMetalness: 0.78,
  pbrPlateColor: 0x988054,
  pbrEscutcheonColor: 0x917a50,
  pbrPlateRoughness: 1.72,
  pbrPlateMetalness: 0.62,
  pbrPlateAoIntensity: 0.72,
  pbrPlateNormalScale: 0.80,
  pbrLoupeColor: 0xa48c60,
  pbrLoupeRoughness: 1.30,
  pbrLoupeMetalness: 0.82,
  pbrLoupeAoIntensity: 0.58,
  pbrLoupeNormalScale: 0.72,
  darkSlotColor: 0x20170e,
  darkSlotRoughness: 0.68,
  darkSlotMetalness: 0.30,
  gleamEmissiveHex: 0x866c3e,
  gleamMaxIntensity: 0.14,
  maxPlateCedarContrast: BRASS_DECORATIVE.maxContrastOnCedar,
});

// W3-S2-05: Low-key Pause Veil / Daily cover surface calibration (keeps maxGray < 120 & broad brass <= 3.5:1
// while separating 4-point brass star, inset ring, dark fired-enamel dial, clear glazed dome & cedar boards).
export const LID_COVER_SURFACE = Object.freeze({
  dialCenterHex: '#181E1C',
  dialMidHex: '#131816',
  dialEdgeHex: '#0D100F',
  dialRingMain: 'rgba(154, 132, 88, 0.88)',
  dialRingSub: 'rgba(122, 104, 72, 0.60)',
  dialNorthInk: 'rgba(182, 154, 100, 0.94)',
  dialRoughness: 0.34,
  dialMetalness: 0.08,
  dialEnvIntensity: 0.16,
  glassColor: 0xd8e4e1,
  glassOpacity: 0.09,
  glassRoughness: 0.06,
  glassClearcoat: 0.90,
  glassClearcoatRoughness: 0.06,
  glassEnvIntensity: 0.36,
  veilBrassColor: 0x947c52,
  veilBrassRoughness: 0.46,
  veilBrassMetalness: 0.34,
  veilSlatColor: 0x8e745c,
  veilFrameColor: 0x7e6650,
  veilCedarRoughness: 0.86,
  slatUOffsets: Object.freeze([0.00, 0.37, 0.71, 0.19, 0.58, 0.83, 0.44]),
  slatVScales: Object.freeze([1.00, 1.06, 0.95, 1.04, 0.97, 1.05, 0.96]),
  slatTones: Object.freeze([0.85, 1.02, 0.92, 1.04, 0.90, 1.01, 0.95]),
  frameRailUOffsets: Object.freeze([0.13, 0.47, 0.79, 0.31]),
});

// W1-S5-07: Clear Mount Ida quartz shoulder & flank optics (IOR 1.544, 0.00% amethyst, matte central 72% untouched)
export const QUARTZ_SHOULDER_OPTICS = Object.freeze({
  bevelColor: 0xdce9ee,
  bevelTransmission: 0.60,
  bevelIor: 1.544,
  bevelThickness: 0.46,
  bevelRoughness: 0.038,
  bevelClearcoat: 1.0,
  bevelClearcoatRoughness: 0.022,
  bevelAttenuationColor: 0xc2d8e0,
  bevelAttenuationDistance: 0.78,
  sideIor: 1.544,
  sideRoughness: 0.14,
  sideClearcoat: 0.90,
  sideClearcoatRoughness: 0.06,
  sideTransmission: 0.20,
  sideThickness: 0.28,
  sideAttenuationColor: 0xc8dce2,
  sideAttenuationDistance: 0.95,
});

// Upper inter-cube bevel-channel trace, Assay, glint & echo heights (W6-S1-03: cubeTopY - 0.08..+0.004,
// strictly outside the central 72% top-face glyph safe zone per CD-WF2-04 & CD-WF6-11).
// Conduit cylinders seat cleanly beneath the 5x5 upper lapidary shoulder (-0.0516 at |x|=0.491)
// so glowing beams flow through the open inter-cube bevel valley without poking through cube rims
// or occluding the WCAG focus ring at cubeTopY + 0.002..0.003.
export const CONDUIT_3D_METRICS = Object.freeze({
  nodePadTopOffset: -0.068,
  sheathTopOffset: -0.074,
  coreTopOffset: -0.064,
  chevronTopOffset: 0.003,
  glintTopOffset: 0.003,
  echoTopOffset: -0.010,
  orthoTrimRatio: 0.435,
  diagTrimRatio: 0.535,
  sheathRadius: 0.050,
  bridgeSheathRadius: 0.064,
  coreRadius: 0.022,
  bridgeCoreRadius: 0.028,
  riffleHeight4x4: 0.084,
  riffleHeight5x5: 0.078,
  riffleTenonHeight: 0.445,
  riffleTenonLength: 0.22,
});

export function computeConduitSegmentSpan(spec, idxA, idxB) {
  const a = spec?.cells?.[idxA];
  const b = spec?.cells?.[idxB];
  if (!a || !b) return null;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const fullLen = Math.hypot(dx, dz);
  if (fullLen < 1e-4) return null;
  const ux = dx / fullLen;
  const uz = dz / fullLen;
  const isDiag = Math.abs(ux) > 0.25 && Math.abs(uz) > 0.25;
  const trim = spec.cubeSpan * (isDiag ? CONDUIT_3D_METRICS.diagTrimRatio : CONDUIT_3D_METRICS.orthoTrimRatio);
  const segLen = Math.max(0.08, fullLen - trim * 2);
  const startX = a.x + ux * trim;
  const startZ = a.z + uz * trim;
  const endX = b.x - ux * trim;
  const endZ = b.z - uz * trim;
  return {
    startX,
    startZ,
    endX,
    endZ,
    midX: (startX + endX) * 0.5,
    midZ: (startZ + endZ) * 0.5,
    len: segLen,
    fullLen,
    angle: Math.atan2(dx, dz),
    isDiag,
    trim,
  };
}

// W6-S4-02: Scale 3D Assay chevrons cleanly on compact projected cells and suppress the redundant
// mid-seam SW diagonal chevron when paintQuartzBadgeSlot() already draws an external SW caret on
// the source step pill (preventing step badge overlap on 320-390px 5x5 trays).
export function computeAssayChevronPlacement(spec, idxA, idxB, opts = {}) {
  const seg = opts.seg || computeConduitSegmentSpan(spec, idxA, idxB);
  if (!seg) return null;
  const gridSize = spec?.gridSize === 5 ? 5 : 4;
  const baseRot = Number.isInteger(opts.baseRot) ? (((opts.baseRot % 4) + 4) % 4) : 0;
  const estCubePx = Number.isFinite(opts.estCubePx) && opts.estCubePx > 0 ? opts.estCubePx : 88;
  const stepOutDir = computeAssayStepDirection(idxA, idxB, gridSize, baseRot);
  const isSwDiag = Boolean(stepOutDir && stepOutDir.dx === -1 && stepOutDir.dy === 1);
  const isNeDiag = Boolean(stepOutDir && stepOutDir.dx === 1 && stepOutDir.dy === -1);
  const isCompact = gridSize === 5 ? estCubePx < 74 : estCubePx < 60;

  // Compact SW diagonal crosses the exact SW chamfer occupied by the source step badge + external SW caret
  if (isSwDiag && isCompact) {
    return {
      visible: false,
      suppressedReason: 'sw_badge_caret',
      x: seg.midX,
      z: seg.midZ,
      scale: 0,
      angle: seg.angle,
      isSwDiag: true,
      isNeDiag: false,
      isDiag: seg.isDiag,
    };
  }

  const chevScale = gridSize === 5
    ? clamp(0.46 + ((estCubePx - 32) / 56) * 0.34, 0.46, 0.80)
    : clamp(0.60 + ((estCubePx - 40) / 56) * 0.36, 0.60, 0.96);

  // On compact NE diagonals, bias chevron slightly toward source cube (idxA) to clear destination's SW step badge
  let x = seg.midX;
  let z = seg.midZ;
  if (isNeDiag && isCompact && seg.len > 1e-4) {
    const ux = (seg.endX - seg.startX) / seg.len;
    const uz = (seg.endZ - seg.startZ) / seg.len;
    const shift = Math.min(0.085, seg.len * 0.22);
    x -= ux * shift;
    z -= uz * shift;
  }

  return {
    visible: true,
    suppressedReason: null,
    x,
    z,
    scale: +chevScale.toFixed(4),
    angle: seg.angle,
    isSwDiag,
    isNeDiag,
    isDiag: seg.isDiag,
  };
}

export const WATCHDOG_CONFIG = Object.freeze({
  submitMs: 34,
  frameMs: 28,
  minSamples: 60,
  maxSamples: 90,
});

// Camera pitch measured from horizontal tabletop plane (56-62 deg desktop/landscape; slightly
// steeper on narrow portrait phones to keep 5x5 touch cells >= 44px while staying angled).
export const CAMERA_CONFIG = Object.freeze({
  fovDesktop: 30,
  fovPortrait: 28,
  pitchDesktopDeg: 58,
  pitchLandscapeCompactDeg: 60,
  pitchPortraitDeg: 65,
  near: 0.25,
  far: 120,
  marginDesktop: 0.088,
  marginPortrait: 0.025,
  marginLandscapeCompact: 0.045,
});

export const DESKTOP_PROP_MIN_ASPECT = 1.08;

// Exact Three.js local bounds (Blender x,z,-y) of the 3 sculpted workbench props (verified vs pieces-mesh.js).
export const PROP_LOCAL_BOUNDS_3D = Object.freeze({
  quartz: Object.freeze({ minX: -0.8694, maxX: 0.9474, minY: 0, maxY: 1.4555, minZ: -0.6807, maxZ: 0.6329 }),
  loupe: Object.freeze({ minX: -0.6695, maxX: 0.9429, minY: 0, maxY: 0.2940, minZ: -0.3407, maxZ: 0.6587 }),
  notebook: Object.freeze({ minX: -0.7393, maxX: 0.8224, minY: 0, maxY: 0.2774, minZ: -0.9300, maxZ: 1.3500 }),
});

export function computePropRotatedWorldBounds(local, scale, rotY, posX = 0, posZ = 0) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const xs = [local.minX, local.maxX];
  const ys = [local.minY, local.maxY];
  const zs = [local.minZ, local.maxZ];
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let iz = 0; iz < 2; iz++) {
        const sx = xs[ix] * scale;
        const sy = ys[iy] * scale;
        const sz = zs[iz] * scale;
        const wx = posX + sx * c + sz * s;
        const wz = posZ - sx * s + sz * c;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }
  }
  return {
    minX: +minX.toFixed(4),
    maxX: +maxX.toFixed(4),
    minY: +minY.toFixed(4),
    maxY: +maxY.toFixed(4),
    minZ: +minZ.toFixed(4),
    maxZ: +maxZ.toFixed(4),
  };
}

// Evaluate outer-edge cropping & zero tray intrusion for a real-scale 3D prop (W3-S3-02).
export function evaluatePropCrop3D(bounds, camera, viewW, viewH, halfOuter = TRAY_3D_METRICS.outerSpan * 0.5) {
  if (!bounds || !camera) {
    return { visible: false, cropped: false, intrusive: true, trayClearanceWorld: 0, visFracX: 0, visFracY: 0, visPxW: 0, visPxH: 0, fullPxW: 0, fullPxH: 0 };
  }
  const trayClearanceWorld = bounds.maxX < 0 ? (-halfOuter - bounds.maxX) : (bounds.minX - halfOuter);
  const intrusive = trayClearanceWorld < 0.08;
  const v = new THREE.Vector3();
  let minNx = Infinity, maxNx = -Infinity, minNy = Infinity, maxNy = -Infinity;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [bounds.minY, bounds.maxY];
  const zs = [bounds.minZ, bounds.maxZ];
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let iz = 0; iz < 2; iz++) {
        v.set(xs[ix], ys[iy], zs[iz]).project(camera);
        if (v.x < minNx) minNx = v.x;
        if (v.x > maxNx) maxNx = v.x;
        if (v.y < minNy) minNy = v.y;
        if (v.y > maxNy) maxNy = v.y;
      }
    }
  }
  const fullW = Math.max(1e-5, maxNx - minNx);
  const fullH = Math.max(1e-5, maxNy - minNy);
  const visW = Math.max(0, Math.min(1, maxNx) - Math.max(-1, minNx));
  const visH = Math.max(0, Math.min(1, maxNy) - Math.max(-1, minNy));
  const visFracX = visW / fullW;
  const visFracY = visH / fullH;
  const fullPxW = fullW * 0.5 * viewW;
  const fullPxH = fullH * 0.5 * viewH;
  const visPxW = visW * 0.5 * viewW;
  const visPxH = visH * 0.5 * viewH;
  const cropped = minNx < -1 || maxNx > 1 || minNy < -1 || maxNy > 1;
  const visible = !intrusive && visFracX >= 0.26 && visFracY >= 0.45 && visPxW >= 72 && visPxH >= 72;
  return {
    visible,
    cropped,
    intrusive,
    trayClearanceWorld: +trayClearanceWorld.toFixed(4),
    minNx: +minNx.toFixed(4),
    maxNx: +maxNx.toFixed(4),
    minNy: +minNy.toFixed(4),
    maxNy: +maxNy.toFixed(4),
    visFracX: +visFracX.toFixed(4),
    visFracY: +visFracY.toFixed(4),
    fullPxW: +fullPxW.toFixed(2),
    fullPxH: +fullPxH.toFixed(2),
    visPxW: +visPxW.toFixed(2),
    visPxH: +visPxH.toFixed(2),
    snapResidualPxW: +Math.abs(visPxW - Math.round(visPxW)).toFixed(3),
    snapResidualPxH: +Math.abs(visPxH - Math.round(visPxH)).toFixed(3),
  };
}

// Responsive 3D ambient prop layout anchored to ONE real-world millimetre scale relative to computeTray3DGridSpec (W3-S3-02).
// Crops outer edges or omits props on narrow layouts before ever shrinking the playing field.
export function computeDesktopPropLayout(viewW, viewH, gridSize = 4) {
  const n = gridSize === 5 ? 5 : 4;
  const spec = computeTray3DGridSpec(n);
  const physicalCubeMm = GRID_CONFIGS[n].physicalCubeMm;
  const unitsPerMm = spec.cubeSpan / physicalCubeMm;
  const mmPerUnit = physicalCubeMm / spec.cubeSpan;
  const trayOuterMm = +(spec.outerSpan * mmPerUnit).toFixed(2);

  const aspect = viewW / Math.max(1, viewH);
  const isPortrait = aspect < 0.94;
  const isCompactSquare = !isPortrait && aspect <= 1.08 && Math.min(viewW, viewH) <= 640;
  const isCompactLandscape = !isPortrait && !isCompactSquare && viewH <= 460;
  const isSplitDesktop =
    !isPortrait &&
    !isCompactSquare &&
    !isCompactLandscape &&
    aspect >= DESKTOP_PROP_MIN_ASPECT &&
    aspect < 1.48 &&
    viewW >= 540;
  const allowProps = !isPortrait && !isCompactSquare && aspect >= DESKTOP_PROP_MIN_ASPECT && viewW >= 540;
  const halfOuter = TRAY_3D_METRICS.outerSpan * 0.5;
  const tightT = isSplitDesktop ? clamp01((1.24 - aspect) / (1.24 - DESKTOP_PROP_MIN_ASPECT)) : 0;
  const margin = isCompactSquare
    ? 0.006
    : isPortrait
      ? CAMERA_CONFIG.marginPortrait
      : isCompactLandscape
        ? CAMERA_CONFIG.marginLandscapeCompact
        : isSplitDesktop
          ? +(0.215 + tightT * 0.055).toFixed(4)
          : CAMERA_CONFIG.marginDesktop;

  const pm = WORKBENCH_PROP_METRICS_MM;
  // Single viewport-invariant world scale per prop relative to the 28/24 mm stone ruler
  const quartzScale = +((pm.quartz.widthMm / pm.quartz.meshWidthUnits) * unitsPerMm).toFixed(5);
  const loupeScale = +((pm.loupe.lensDiameterMm / pm.loupe.meshLensDiameterUnits) * unitsPerMm).toFixed(5);
  const notebookScale = +((pm.notebook.coverWidthMm / pm.notebook.meshCoverWidthUnits) * unitsPerMm).toFixed(5);

  const quartzRotY = 0;
  const loupeRotY = +(Math.PI - 0.32).toFixed(4);
  const notebookRotY = 0.05;

  const uQ = computePropRotatedWorldBounds(PROP_LOCAL_BOUNDS_3D.quartz, quartzScale, quartzRotY, 0, 0);
  const uL = computePropRotatedWorldBounds(PROP_LOCAL_BOUNDS_3D.loupe, loupeScale, loupeRotY, 0, 0);
  const uJ = computePropRotatedWorldBounds(PROP_LOCAL_BOUNDS_3D.notebook, notebookScale, notebookRotY, 0, 0);

  // Place tray-facing edges strictly outside halfOuter + ~5 mm clearance so props never intrude at rest or 0..360 deg turn
  const clearanceQ = Math.max(0.16, pm.quartz.trayClearanceMm * unitsPerMm);
  const clearanceL = Math.max(0.16, pm.loupe.trayClearanceMm * unitsPerMm);
  const clearanceJ = Math.max(0.16, pm.notebook.trayClearanceMm * unitsPerMm);

  const xQ = +(-(halfOuter + clearanceQ) - uQ.maxX).toFixed(4);
  const zQ = -0.35;
  const xL = +((halfOuter + clearanceL) - uL.minX).toFixed(4);
  const zL = -1.68;
  const wbL = computePropRotatedWorldBounds(PROP_LOCAL_BOUNDS_3D.loupe, loupeScale, loupeRotY, xL, zL);
  const xJ = +((halfOuter + clearanceJ) - uJ.minX).toFixed(4);
  const zJ = +Math.max(0.86, wbL.maxZ + 0.22 - uJ.minZ).toFixed(4);

  const wbQ = computePropRotatedWorldBounds(PROP_LOCAL_BOUNDS_3D.quartz, quartzScale, quartzRotY, xQ, zQ);
  const wbJ = computePropRotatedWorldBounds(PROP_LOCAL_BOUNDS_3D.notebook, notebookScale, notebookRotY, xJ, zJ);

  const props = {
    quartz: {
      x: xQ,
      z: zQ,
      scale: quartzScale,
      rotY: quartzRotY,
      bounds: wbQ,
      realWorldMm: {
        width: +(quartzScale * pm.quartz.meshWidthUnits * mmPerUnit).toFixed(2),
        depth: +(quartzScale * pm.quartz.meshDepthUnits * mmPerUnit).toFixed(2),
        height: +(quartzScale * pm.quartz.meshHeightUnits * mmPerUnit).toFixed(2),
      },
    },
    loupe: {
      x: xL,
      z: zL,
      scale: loupeScale,
      rotY: loupeRotY,
      bounds: wbL,
      realWorldMm: {
        lensDiameter: +(loupeScale * pm.loupe.meshLensDiameterUnits * mmPerUnit).toFixed(2),
        width: +(loupeScale * pm.loupe.meshWidthUnits * mmPerUnit).toFixed(2),
        depth: +(loupeScale * pm.loupe.meshDepthUnits * mmPerUnit).toFixed(2),
        height: +(loupeScale * pm.loupe.meshHeightUnits * mmPerUnit).toFixed(2),
      },
    },
    notebook: {
      x: xJ,
      z: zJ,
      scale: notebookScale,
      rotY: notebookRotY,
      bounds: wbJ,
      realWorldMm: {
        coverWidth: +(notebookScale * pm.notebook.meshCoverWidthUnits * mmPerUnit).toFixed(2),
        coverLength: +(notebookScale * pm.notebook.meshCoverLengthUnits * mmPerUnit).toFixed(2),
        pencilLength: +(notebookScale * pm.notebook.meshPencilLengthUnits * mmPerUnit).toFixed(2),
        pencilDiameter: +(notebookScale * pm.notebook.meshPencilDiameterUnits * mmPerUnit).toFixed(2),
        width: +(notebookScale * pm.notebook.meshWidthUnits * mmPerUnit).toFixed(2),
        depth: +(notebookScale * pm.notebook.meshDepthUnits * mmPerUnit).toFixed(2),
        height: +(notebookScale * pm.notebook.meshHeightUnits * mmPerUnit).toFixed(2),
      },
    },
    fitScale: 1.0,
    loupeNotebookGapMm: +((wbJ.minZ - wbL.maxZ) * mmPerUnit).toFixed(2),
  };

  return {
    gridSize: n,
    physicalCubeMm,
    unitsPerMm: +unitsPerMm.toFixed(6),
    mmPerUnit: +mmPerUnit.toFixed(4),
    trayOuterMm,
    aspect,
    isPortrait,
    isCompactSquare,
    isCompactLandscape,
    isSplitDesktop,
    allowProps,
    tightT,
    margin,
    props,
  };
}

// Smooth trigonometric s(theta) scale-down during 3D board rotation preventing 45-deg corner clipping (W6-S4-05, CD-WF2-06)
export function computeTrayRotationScale(angleRad = 0, opts = {}) {
  const baseS = rotationScale(angleRad);
  const rotFrac = Math.abs(Math.sin(2 * angleRad));
  if (rotFrac < 1e-5) return 1.0;
  const isCompactSquare = Boolean(opts.isCompactSquare);
  const isPortrait = Boolean(opts.isPortrait);
  const outerHalf = TRAY_3D_METRICS.outerSpan * 0.5 + 0.08;
  const fitHalf = Number(opts.fitHalf) > 0 ? Number(opts.fitHalf) : outerHalf;
  let extraFit = 1.0;
  if (isCompactSquare) {
    extraFit = clamp(fitHalf / outerHalf, 0.78, 0.96);
  } else if (isPortrait) {
    extraFit = 0.94;
  }
  return baseS * (1 - rotFrac * (1 - extraFit));
}

// Fit once per resize (or veil toggle). One camera serves drawing, touch rays and the ARIA grid.
export function fitTrayCamera(camera, viewW, viewH, spec, playTray = false, veiled = false) {
  function applyCameraPose(dist, pitchDeg, tz) {
    const tiltRad = ((90 - pitchDeg) * Math.PI) / 180;
    camera.position.set(0, Math.cos(tiltRad) * dist, tz + Math.sin(tiltRad) * dist);
    camera.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, tz);
    camera.updateMatrixWorld(true);
  }

  function fitCameraDistance(pitchDeg, margin, tz, pad = 0.08, fitHalfOverride = null, topYOverride = null, minYOverride = null) {
    const half = fitHalfOverride !== null ? fitHalfOverride : TRAY_3D_METRICS.outerSpan * 0.5 + pad;
    const minY = minYOverride !== null ? minYOverride : (tight ? spec.cubeTopY : fitHalfOverride !== null ? TRAY_3D_METRICS.floorY : 0);
    const topY = topYOverride !== null ? topYOverride : TRAY_3D_METRICS.wallHeight + Math.min(0.14, pad + 0.04);
    const corners = [
      [-half, minY, -half], [half, minY, -half], [-half, minY, half], [half, minY, half],
      [-half, topY, -half], [half, topY, -half], [-half, topY, half], [half, topY, half],
    ];
    const v = new THREE.Vector3();
    const fits = (dist) => {
      applyCameraPose(dist, pitchDeg, tz);
      for (let i = 0; i < corners.length; i++) {
        const c = corners[i];
        v.set(c[0], c[1], c[2]).project(camera);
        if (Math.abs(v.x) > 1 - margin || Math.abs(v.y) > 1 - margin) return false;
      }
      return true;
    };
    let lo = 4;
    let hi = tight ? 64 : 40;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) * 0.5;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  const framing = computeDesktopPropLayout(viewW, viewH, spec.gridSize);
  const { aspect, isPortrait, isCompactSquare, isCompactLandscape, margin } = framing;
  const side = Math.min(viewW, viewH);
  const veiledCompact = Boolean(veiled) && isCompactSquare;
  // A longer lens and steeper view reduce foreshortening while retaining
  // perspective. Fit the working surface instead of the lower walls during active play,
  // but expand to the full cedar frame + lid height when veiled (W6-S4-03).
  const tight = !veiledCompact && isCompactSquare && playTray && spec.gridSize === 5 ? clamp01((304 - side) / 48) : 0;
  let camDist;

  camera.aspect = aspect;
  camera.fov = isCompactSquare ? 18 - 12.5 * tight : isPortrait ? CAMERA_CONFIG.fovPortrait : CAMERA_CONFIG.fovDesktop;
  camera.updateProjectionMatrix();

  const camPitchDeg = isCompactSquare
    ? 74 + 8 * tight
    : isPortrait
      ? CAMERA_CONFIG.pitchPortraitDeg
      : isCompactLandscape
        ? CAMERA_CONFIG.pitchLandscapeCompactDeg
        : CAMERA_CONFIG.pitchDesktopDeg;
  // Shift veiled compact square target slightly south so the closed cedar lid + North compass bezel
  // sit cleanly unclipped in the upper/middle frame with clear separation above bottom .veil-paused__tag.
  const camTargetZ = veiledCompact
    ? 0.24
    : (isPortrait || isCompactSquare ? 0.01 - 0.05 * tight : 0.14);

  let activeFitHalf = TRAY_3D_METRICS.outerSpan * 0.5 + 0.08;
  if (veiledCompact) {
    const veiledMargin = Math.max(margin, 0.045);
    camDist = fitCameraDistance(
      camPitchDeg,
      veiledMargin,
      camTargetZ,
      0.08,
      activeFitHalf,
      TRAY_3D_METRICS.veilBaseY + 0.14,
      0,
    );
  } else if (isCompactSquare) {
    const lay2d = computeTrayLayout({
      outerPx: Math.min(viewW, viewH),
      width: viewW,
      height: viewH,
      gridSize: spec.gridSize,
    });
    const innerFrac = Math.max(0.86, 1 - 2 * (lay2d.bezelPx / Math.max(120, lay2d.outerPx)));
    activeFitHalf = clamp((TRAY_3D_METRICS.innerSpan * 0.5) / innerFrac, 2.08, 2.22);
    activeFitHalf += (2.007 - activeFitHalf) * tight;
    camDist = fitCameraDistance(camPitchDeg, margin, camTargetZ, 0.0, activeFitHalf, spec.cubeTopY + 0.02);
  } else {
    camDist = fitCameraDistance(camPitchDeg, margin, camTargetZ, 0.08);
  }
  applyCameraPose(camDist, camPitchDeg, camTargetZ);
  return { framing, camPitchDeg, camDist, fitHalf: activeFitHalf, veiled: Boolean(veiled) };
}

// W6-S4-03: Project the closed cedar sluice lid envelope (4 brass corners, North compass bezel,
// and South brass pull-handle plate) into viewport pixels for deterministic unclipped/unobstructed checks.
export function projectVeiledLidBounds(camera, viewW, viewH, trayAngleRad = 0, trayScale = 1) {
  if (!camera || !Number.isFinite(viewW) || !Number.isFinite(viewH) || viewW <= 0 || viewH <= 0) return null;
  camera.updateMatrixWorld(true);
  const cosA = Math.cos(trayAngleRad);
  const sinA = Math.sin(trayAngleRad);
  const v = new THREE.Vector3();
  const proj = (lx, ly, lz) => {
    const sx = lx * trayScale;
    const sz = lz * trayScale;
    // Tray rotates by -trayAngleRad around Y (matches trayGroup.rotation.y = -trayAngleRad)
    const wx = sx * cosA - sz * sinA;
    const wz = sx * sinA + sz * cosA;
    v.set(wx, ly, wz).project(camera);
    return {
      x: +(((v.x * 0.5 + 0.5) * viewW)).toFixed(2),
      y: +(((-v.y * 0.5 + 0.5) * viewH)).toFixed(2),
    };
  };
  const northBezel = proj(0, 0.626, -2.398);
  const corners = [
    proj(-2.386, 0.626, -2.398),
    proj(2.386, 0.626, -2.398),
    proj(-2.386, 0.626, 2.398),
    proj(2.386, 0.626, 2.398),
  ];
  const baseCorners = [
    proj(-2.386, 0.048, -2.398),
    proj(2.386, 0.048, -2.398),
    proj(-2.386, 0.048, 2.398),
    proj(2.386, 0.048, 2.398),
  ];
  // South brass pull-handle plate (Blender y=-1.62 +/- 0.14 -> Three.js z=+1.48..+1.76, x=+/-0.58)
  const handlePts = [
    proj(-0.58, TRAY_3D_METRICS.veilBaseY + 0.091, 1.76),
    proj(0.58, TRAY_3D_METRICS.veilBaseY + 0.091, 1.76),
    proj(0, TRAY_3D_METRICS.veilBaseY + 0.091, 1.76),
    proj(-0.58, TRAY_3D_METRICS.veilBaseY + 0.117, 1.48),
    proj(0.58, TRAY_3D_METRICS.veilBaseY + 0.117, 1.48),
  ];
  const allPts = [northBezel, ...corners, ...baseCorners];
  const minX = Math.min(...allPts.map((p) => p.x));
  const maxX = Math.max(...allPts.map((p) => p.x));
  const minY = Math.min(...allPts.map((p) => p.y));
  const maxY = Math.max(...allPts.map((p) => p.y));
  const handleMinY = Math.min(...handlePts.map((p) => p.y));
  const handleMaxY = Math.max(...handlePts.map((p) => p.y));
  return {
    northBezel,
    corners,
    minX: +minX.toFixed(2),
    maxX: +maxX.toFixed(2),
    minY: +minY.toFixed(2),
    maxY: +maxY.toFixed(2),
    handleMinY: +handleMinY.toFixed(2),
    handleMaxY: +handleMaxY.toFixed(2),
    allInsideViewport: minX >= 0 && maxX <= viewW && minY >= 0 && maxY <= viewH,
  };
}

export const TRAY_3D_METRICS = Object.freeze({
  innerSpan: 4.0,
  wallThick: 0.36,
  outerSpan: 4.72, // innerSpan + 2 * wallThick
  floorY: 0.08,
  dividerHeight: 0.21,
  wallHeight: 0.56,
  veilBaseY: 0.61,
  veilThickness: 0.09,
});

const GLYPH_FACES = Object.freeze([
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'Qu',
]);
const GLYPH_INDEX = Object.freeze(Object.fromEntries(GLYPH_FACES.map((f, i) => [f, i])));
const GLYPH_FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const SIDE_ATLAS_COLS = 8;
const SIDE_ATLAS_ROWS = 4;
const SIDE_ATLAS_CELL = 64;
const SIDE_ATLAS_W = SIDE_ATLAS_COLS * SIDE_ATLAS_CELL; // 512
const SIDE_ATLAS_H = SIDE_ATLAS_ROWS * SIDE_ATLAS_CELL; // 256 (0.50 MiB)
const SIDE_ATLAS_BYTES = SIDE_ATLAS_W * SIDE_ATLAS_H * 4;

// Dynamically size top face atlases (rigid crown base + masked ink + upright badges) per (gridSize, cubeSize, dpr, isAssay)
// strictly within CD-WF3-10 <= 2.0 MiB (W3-S1-01)
export function computeTopAtlasSpec(gridSize = 4, estCubePx = 72, dpr = 1, isAssay = false) {
  const cols = gridSize === 5 ? 5 : 4;
  const rows = cols;
  const crownBaseCellPx = isAssay ? 40 : 48;
  const badgeCellPx = isAssay ? (cols === 5 ? 60 : 64) : (cols === 5 ? 64 : 72);
  const crownBaseWidth = cols * crownBaseCellPx;
  const crownBaseHeight = rows * crownBaseCellPx;
  const crownBaseBytes = crownBaseWidth * crownBaseHeight * 4;
  const badgeWidth = cols * badgeCellPx;
  const badgeHeight = rows * badgeCellPx;
  const badgeBytes = badgeWidth * badgeHeight * 4;
  const fixedOverlayBytes = SIDE_ATLAS_BYTES + crownBaseBytes + badgeBytes;
  const maxTopBytes = Math.max(262144, RENDER_BUDGETS.maxAtlasVramBytes - fixedOverlayBytes);
  const maxSidePx = Math.floor(Math.sqrt(maxTopBytes / 4));
  const maxCell = Math.max(48, Math.floor(maxSidePx / cols / 4) * 4);
  const assayCap = cols === 5 ? 84 : 108;
  const ceiling = isAssay ? Math.min(maxCell, assayCap) : maxCell;
  const floorCell = isAssay ? 48 : 56;
  const rawCell = Math.round((Math.max(36, estCubePx) * Math.max(1, dpr) * (isAssay ? 0.88 : 1.12)) / 4) * 4;
  let cellPx = clamp(rawCell, floorCell, ceiling);
  // Keep 4x4 atlas width non-divisible by 5 so 4x4 and 5x5 atlas byte sizes never coincide
  if (cols === 4 && cellPx % 5 === 0) cellPx = Math.max(52, cellPx - 4);
  let width = cols * cellPx;
  let height = rows * cellPx;
  while (width * height * 4 + fixedOverlayBytes > RENDER_BUDGETS.maxAtlasVramBytes && cellPx > 48) {
    cellPx -= 4;
    if (cols === 4 && cellPx % 5 === 0) cellPx -= 4;
    width = cols * cellPx;
    height = rows * cellPx;
  }
  const bytes = width * height * 4;
  return Object.freeze({
    cols,
    rows,
    cellPx,
    width,
    height,
    bytes,
    crownBaseCellPx,
    crownBaseWidth,
    crownBaseHeight,
    crownBaseBytes,
    badgeCellPx,
    badgeWidth,
    badgeHeight,
    badgeBytes,
    totalAtlasBytes: bytes + fixedOverlayBytes,
  });
}

const SOFTWARE_GL_RE = /swiftshader|llvmpipe|software|basic render/i;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

const TEX_PROPS = [
  'map', 'emissiveMap', 'roughnessMap', 'metalnessMap',
  'normalMap', 'aoMap', 'alphaMap', 'bumpMap',
  'clearcoatMap', 'clearcoatRoughnessMap', 'envMap',
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function medianOf(arr) {
  if (!arr.length) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

// ── 1. WebGL Capability Probe & Slow-Frame Watchdog ──────────────────────────
export function probe(force, win = typeof window !== 'undefined' ? window : null) {
  const search = typeof win?.location?.search === 'string' ? win.location.search : '';
  const queryOff = /(?:^|[?&])gl=0(?:&|$)/i.test(search);
  const queryOn = /(?:^|[?&])gl=(?:1|3d|on)(?:&|$)/i.test(search);

  if (force === 'off' || force === '0' || force === false || (queryOff && force !== 'on' && force !== '1' && force !== '3d' && force !== true)) {
    return { ok: false, why: 'off', name: '', forced: false };
  }
  const forceOn = force === 'on' || force === '1' || force === '3d' || force === true || queryOn;
  const doc = win?.document || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.createElement !== 'function') {
    return { ok: false, why: 'no-dom', name: '', forced: forceOn };
  }

  try {
    const c = doc.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { ok: false, why: 'no-webgl', name: '', forced: forceOn };
    let name = '';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    } catch {}
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {}
    if (SOFTWARE_GL_RE.test(name) && !forceOn) {
      return { ok: false, why: 'software-gl', name, forced: false };
    }
    return { ok: true, why: 'ok', name, forced: forceOn };
  } catch (e) {
    return { ok: false, why: 'error', name: '', forced: forceOn, error: String(e?.message || e) };
  }
}

export function createFrameWatchdog(cfg = WATCHDOG_CONFIG) {
  const submitMs = Number(cfg.submitMs) || WATCHDOG_CONFIG.submitMs;
  const frameMs = Number(cfg.frameMs) || WATCHDOG_CONFIG.frameMs;
  const minSamples = Number(cfg.minSamples) || WATCHDOG_CONFIG.minSamples;
  const maxSamples = Number(cfg.maxSamples) || WATCHDOG_CONFIG.maxSamples;
  const frames = [];
  const intervals = [];

  return {
    noteSubmit(ms) {
      if (!Number.isFinite(ms) || ms < 0) return;
      frames.push(ms);
      if (frames.length > maxSamples) frames.shift();
    },
    noteInterval(ms) {
      if (!Number.isFinite(ms) || ms < 0) return;
      intervals.push(ms);
      if (intervals.length > maxSamples) intervals.shift();
    },
    isSlow() {
      if (frames.length >= minSamples && medianOf(frames) > submitMs) return true;
      if (intervals.length >= minSamples && medianOf(intervals) > frameMs) return true;
      return false;
    },
    reset() {
      frames.length = 0;
      intervals.length = 0;
    },
    getStats() {
      return {
        frameSamples: frames.length,
        intervalSamples: intervals.length,
        medianSubmitMs: +medianOf(frames).toFixed(2),
        medianIntervalMs: +medianOf(intervals).toFixed(2),
        slow: (frames.length >= minSamples && medianOf(frames) > submitMs) ||
          (intervals.length >= minSamples && medianOf(intervals) > frameMs),
      };
    },
  };
}

// ── 2. Pure 3D Tray Grid Geometry & Chamfered Clear-Quartz Cube Builder ──────
export function computeTray3DGridSpec(gridSize = 4) {
  const n = gridSize === 5 ? 5 : 4;
  const inner = TRAY_3D_METRICS.innerSpan;
  const dividerSpan = n === 5 ? 0.062 : 0.076;
  const totalDividers = (n - 1) * dividerSpan;
  const cellSpan = (inner - totalDividers) / n;
  const cubeSpan = cellSpan * 0.96; // snug cedar pocket fit with crisp dark crevice around each cube
  const cubeHeight = n === 5 ? 0.50 : 0.56;
  const stride = cellSpan + dividerSpan;
  const halfInner = inner * 0.5;
  const restCenterY = TRAY_3D_METRICS.floorY + cubeHeight * 0.5;
  const cubeTopY = TRAY_3D_METRICS.floorY + cubeHeight;

  const cells = new Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = -halfInner + c * stride + cellSpan * 0.5;
      const z = -halfInner + r * stride + cellSpan * 0.5;
      cells[r * n + c] = { r, c, idx: r * n + c, x, z };
    }
  }

  return Object.freeze({
    gridSize: n,
    innerSpan: inner,
    outerSpan: TRAY_3D_METRICS.outerSpan,
    wallThick: TRAY_3D_METRICS.wallThick,
    wallHeight: TRAY_3D_METRICS.wallHeight,
    floorY: TRAY_3D_METRICS.floorY,
    dividerHeight: TRAY_3D_METRICS.dividerHeight,
    dividerSpan,
    cellSpan,
    cubeSpan,
    cubeHeight,
    stride,
    restCenterY,
    cubeTopY,
    cells,
  });
}

// Creates a chamfered clear-quartz 6-face cube BufferGeometry mapping all 6 distinct sibling
// cube faces (+X, -X, +Y top, -Y bottom, +Z front, -Z back) while repacking indices into 2
// contiguous draw groups (group 0 = 5 side faces, group 1 = +Y top face) for 3x fewer draw calls.
export function createChamferedCubeGeometry(width = 1, height = 0.62, depth = 1, bevelRatio = MICRO_ANATOMY.chamferRatio) {
  const geo = new THREE.BoxGeometry(width, height, depth, 6, 6, 6);
  const pos = geo.attributes.position;
  const hw = width * 0.5;
  const hh = height * 0.5;
  const hd = depth * 0.5;
  const r = Math.min(width, height, depth) * clamp(bevelRatio, 0.08, 0.2);
  const cx = Math.max(0.001, hw - r);
  const cy = Math.max(0.001, hh - r);
  const cz = Math.max(0.001, hd - r);
  const nrm = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const q = new THREE.Vector3();
  const d = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    q.set(clamp(v.x, -cx, cx), clamp(v.y, -cy, cy), clamp(v.z, -cz, cz));
    d.subVectors(v, q);
    const len = d.length();
    if (len > 1e-6) {
      // Crystal-faceted chamfered profile: keeps flat faces planar while beveling edges cleanly
      d.divideScalar(len);
      v.copy(q).addScaledVector(d, r);
      pos.setXYZ(i, v.x, v.y, v.z);
      nrm[i * 3] = d.x;
      nrm[i * 3 + 1] = d.y;
      nrm[i * 3 + 2] = d.z;
    } else {
      // Strictly interior flat face vertex — preserve exact box face normal
      const origN = geo.attributes.normal;
      nrm[i * 3] = origN.getX(i);
      nrm[i * 3 + 1] = origN.getY(i);
      nrm[i * 3 + 2] = origN.getZ(i);
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));

  // Repack BoxGeometry index buffer: 5 side faces first (material 0), +Y top face last (material 1)
  // Original BoxGeometry group order: 0=+X(face 3), 1=-X(face 4), 2=+Y(face 0), 3=-Y(face 5), 4=+Z(face 1), 5=-Z(face 2)
  const origIdx = geo.index.array;
  const origGroups = geo.groups.slice();
  const repackOrder = [
    { boxGroup: 0, faceIdx: 3, isTop: false },
    { boxGroup: 1, faceIdx: 4, isTop: false },
    { boxGroup: 3, faceIdx: 5, isTop: false },
    { boxGroup: 4, faceIdx: 1, isTop: false },
    { boxGroup: 5, faceIdx: 2, isTop: false },
    { boxGroup: 2, faceIdx: 0, isTop: true },
  ];
  const packed = new Uint16Array(origIdx.length);
  const faceGroups = [];
  let cursor = 0;
  let sideTotal = 0;
  let topStart = 0;
  let topCount = 0;
  for (const entry of repackOrder) {
    const grp = origGroups[entry.boxGroup];
    if (entry.isTop) {
      topStart = cursor;
      topCount = grp.count;
    }
    packed.set(origIdx.subarray(grp.start, grp.start + grp.count), cursor);
    faceGroups.push({ start: cursor, count: grp.count, faceIdx: entry.faceIdx, isTop: entry.isTop });
    cursor += grp.count;
    if (!entry.isTop) sideTotal += grp.count;
  }
  geo.setIndex(new THREE.BufferAttribute(packed, 1));
  geo.clearGroups();
  geo.addGroup(0, sideTotal, 0);
  geo.addGroup(topStart, topCount, 1);
  geo.userData.faceGroups = faceGroups;
  geo.computeBoundingSphere();
  return geo;
}

// Clockwise screen-space yaw in degrees around +Y: negative rotation around +Y turns North (-Z) toward East (+X).
export function computeTargetCubeQuaternion(targetAngleDeg = 0) {
  const deg = normalizeOrientationAngle(targetAngleDeg);
  const rad = -(deg * Math.PI) / 180;
  return new THREE.Quaternion().setFromAxisAngle(UP_AXIS, rad);
}

// ── 2B. Blender 5.2 Quantized Mesh Decoder (Z-up -> Three.js Y-up, Cached) ──
const _decodedPieceCache = new WeakMap();
const BLENDER_CUBE_CANON_H = 0.62;
const BLENDER_VEIN_COLLAR_SEAT_Z = 0.585; // seats collar skirt flush on upper bevel slope (0.542..0.620)
const BLENDER_RIFFLE_CANON_W = 0.076;
const BLENDER_RIFFLE_CANON_H = 0.36;

function decodeBase64Typed(b64, TypedCtor) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TypedCtor(bytes.buffer);
}

function getMeshCatalog() {
  if (typeof window !== 'undefined' && window.__HSG_MESHES_DATA && typeof window.__HSG_MESHES_DATA === 'object') {
    return window.__HSG_MESHES_DATA;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__HSG_MESHES_DATA && typeof globalThis.__HSG_MESHES_DATA === 'object') {
    return globalThis.__HSG_MESHES_DATA;
  }
  return null;
}

function getMeshPieceNames() {
  if (typeof window !== 'undefined' && Array.isArray(window.__HSG_MESH_PIECE_NAMES)) {
    return window.__HSG_MESH_PIECE_NAMES;
  }
  if (typeof globalThis !== 'undefined' && Array.isArray(globalThis.__HSG_MESH_PIECE_NAMES)) {
    return globalThis.__HSG_MESH_PIECE_NAMES;
  }
  const catalog = getMeshCatalog();
  return catalog ? Object.keys(catalog) : [];
}

// Decodes MESHES[name] from Blender Z-up (bx, by, bz) to Three.js Y-up (bx, bz, -by) [det=+1],
// preserving split normals, mitred/planar UVs, and baked Uint8 RGB vertex-color crevice AO.
export function decodePiece(name) {
  const catalog = getMeshCatalog();
  const piece = catalog && catalog[name];
  if (!piece || !Array.isArray(piece.g)) {
    throw new Error(`Unknown Blender mesh piece: ${name}`);
  }
  const { lo, hi, g } = piece;
  let byName = _decodedPieceCache.get(catalog);
  if (byName) {
    const hit = byName.get(name);
    if (
      hit
      && hit.piece === piece
      && hit.decoded.tris === piece.tris
      && hit.decoded.lo[0] === lo[0] && hit.decoded.lo[1] === lo[1] && hit.decoded.lo[2] === lo[2]
      && hit.decoded.hi[0] === hi[0] && hit.decoded.hi[1] === hi[1] && hit.decoded.hi[2] === hi[2]
    ) {
      return hit.decoded;
    }
  } else {
    byName = new Map();
    _decodedPieceCache.set(catalog, byName);
  }
  const spanX = hi[0] - lo[0] || 1;
  const spanY = hi[1] - lo[1] || 1;
  const spanZ = hi[2] - lo[2] || 1;

  const groups = g.map((grp) => {
    const pq = decodeBase64Typed(grp.p, Int16Array);
    const nq = decodeBase64Typed(grp.n, Int8Array);
    const uq = decodeBase64Typed(grp.u, Uint16Array);
    const cq = decodeBase64Typed(grp.c, Uint8Array);
    const idx = decodeBase64Typed(grp.i, Uint16Array);
    const vertCount = pq.length / 3;

    const pos = new Float32Array(pq.length);
    const nor = new Float32Array(nq.length);
    const uv = new Float32Array(vertCount * 2);
    const col = new Float32Array(cq.length);

    for (let i = 0, j = 0; i < vertCount; i++, j += 2) {
      const i3 = i * 3;
      const bx = lo[0] + ((pq[i3] + 32768) / 65535) * spanX;
      const by = lo[1] + ((pq[i3 + 1] + 32768) / 65535) * spanY;
      const bz = lo[2] + ((pq[i3 + 2] + 32768) / 65535) * spanZ;
      // Blender Z-up (x, y, z) -> Three.js Y-up (x, z, -y)
      pos[i3] = bx;
      pos[i3 + 1] = bz;
      pos[i3 + 2] = -by;

      const bnx = nq[i3] / 127;
      const bny = nq[i3 + 1] / 127;
      const bnz = nq[i3 + 2] / 127;
      const nLen = Math.hypot(bnx, bny, bnz) || 1;
      nor[i3] = bnx / nLen;
      nor[i3 + 1] = bnz / nLen;
      nor[i3 + 2] = -bny / nLen;

      uv[j] = uq[j] / 65535;
      uv[j + 1] = uq[j + 1] / 65535;

      col[i3] = cq[i3] / 255;
      col[i3 + 1] = cq[i3 + 1] / 255;
      col[i3 + 2] = cq[i3 + 2] / 255;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();

    return Object.freeze({
      name: grp.mat?.name || 'none',
      mat: grp.mat,
      fg: grp.fg ? grp.fg.map((f) => Object.freeze({ ...f })) : null,
      vertCount,
      triCount: idx.length / 3,
      geo,
      baseUv: new Float32Array(uv),
    });
  });

  const decoded = Object.freeze({
    name,
    tris: piece.tris,
    lo: Object.freeze([...lo]),
    hi: Object.freeze([...hi]),
    boundsMin: Object.freeze([lo[0], lo[2], -hi[1]]),
    boundsMax: Object.freeze([hi[0], hi[2], -lo[1]]),
    groups: Object.freeze(groups),
  });
  byName.set(name, { piece, decoded });
  return decoded;
}

function cloneDecodedGeo(geo) {
  return geo.clone();
}

function buildPieceGroup(name, resolveMaterial, opts = {}) {
  const dec = decodePiece(name);
  const group = new THREE.Group();
  group.name = `blender-${name}`;
  for (const grp of dec.groups) {
    const mat = resolveMaterial(grp.mat, grp);
    const mesh = new THREE.Mesh(cloneDecodedGeo(grp.geo), mat);
    mesh.name = grp.name;
    mesh.castShadow = typeof opts.castShadow === 'function'
      ? Boolean(opts.castShadow(grp.name))
      : (opts.castShadow !== undefined ? Boolean(opts.castShadow) : (grp.name !== 'loupe_glass' && grp.name !== 'cedar_floor' && grp.name !== 'felt_foot'));
    mesh.receiveShadow = typeof opts.receiveShadow === 'function'
      ? Boolean(opts.receiveShadow(grp.name))
      : (opts.receiveShadow !== undefined ? Boolean(opts.receiveShadow) : grp.name !== 'loupe_glass');
    group.add(mesh);
  }
  return group;
}

// W3-S2-05: Stagger 7 cedar slat UVs & board tones, align mitered frame rail grain & cut end-grain,
// shade 45-deg miter joints, and separate lid compass star / inset bezel ring / pull contact shade
// via cloned geometry UV & vertex-color attributes (0 extra draw calls, 0 extra textures, 0 mesh hash edits).
export function applySluiceLidSurfaceVariation(lidGroup) {
  if (!lidGroup || !Array.isArray(lidGroup.children)) {
    return { slatCount: 0, frameVerts: 0, brassVerts: 0 };
  }
  let slatCount = 0;
  let frameVerts = 0;
  let brassVerts = 0;

  for (const ch of lidGroup.children) {
    const geo = ch?.geometry;
    if (!geo) continue;
    const pos = geo.getAttribute?.('position');
    const norm = geo.getAttribute?.('normal');
    const uv = geo.getAttribute?.('uv');
    const col = geo.getAttribute?.('color');
    if (!pos) continue;

    if (ch.name === 'cedar_lid' && uv && col) {
      // 7 slats x 4 vertices per slat; stagger U along length & vary subtle natural cedar board tones (<= 1.35:1)
      const count = Math.floor(pos.count / 4);
      slatCount = count;
      for (let si = 0; si < count; si++) {
        const uOff = LID_COVER_SURFACE.slatUOffsets[si % LID_COVER_SURFACE.slatUOffsets.length];
        const vScale = LID_COVER_SURFACE.slatVScales[si % LID_COVER_SURFACE.slatVScales.length];
        const tone = LID_COVER_SURFACE.slatTones[si % LID_COVER_SURFACE.slatTones.length];
        const flipU = si % 2 === 1;
        const i0 = si * 4;
        const vCenter = (uv.getY(i0) + uv.getY(i0 + 1) + uv.getY(i0 + 2) + uv.getY(i0 + 3)) * 0.25;
        const vHalfBand = 0.062;
        for (let k = 0; k < 4; k++) {
          const vi = i0 + k;
          const uRaw = uv.getX(vi);
          const uNext = (flipU ? 1.0 - uRaw : uRaw) * (0.94 + (si % 3) * 0.04) + uOff;
          const vNext = clamp(vCenter + (uv.getY(vi) - vCenter) * vScale, vCenter - vHalfBand, vCenter + vHalfBand);
          uv.setXY(vi, uNext, vNext);

          // Restrained warm/cool board heartwood tint keeping local variation <= 1.35:1
          const warmShift = si % 2 === 0 ? 1.015 : 0.985;
          const r = clamp(col.getX(vi) * tone * warmShift, 0.30, 1.15);
          const g = clamp(col.getY(vi) * tone, 0.30, 1.15);
          const b = clamp(col.getZ(vi) * tone * (2 - warmShift), 0.30, 1.15);
          col.setXYZ(vi, r, g, b);
        }
      }
      uv.needsUpdate = true;
      col.needsUpdate = true;
    } else if (ch.name === 'cedar_lid_frame' && uv && col) {
      frameVerts = pos.count;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const ny = norm ? Math.abs(norm.getY(i)) : 1;
        // Identify which of the 4 mitered rails (0=S, 1=E, 2=N, 3=W) owns this vertex
        const isNS = Math.abs(z) >= Math.abs(x);
        const railIdx = isNS ? (z >= 0 ? 0 : 2) : (x >= 0 ? 1 : 3);
        const uOff = LID_COVER_SURFACE.frameRailUOffsets[railIdx];
        const uRaw = uv.getX(i);
        const vRaw = uv.getY(i);
        if (ny < 0.45) {
          // Steep cut/outer bevel edge: compress UV crosswise for subtle cut end-grain texture
          uv.setXY(i, uRaw * 0.45 + uOff, vRaw * 2.2);
        } else {
          // Top mitered rail face: align grain along rail length with per-rail offset
          uv.setXY(i, uRaw + uOff, vRaw);
        }
        // Subtle 45-deg miter seam darkening & inner rabbet contact shade
        const miterDist = Math.abs(Math.abs(x) - Math.abs(z));
        let shade = 1.0;
        if (miterDist < 0.08) shade *= 0.84;
        if (y < 0.03) shade *= 0.86;
        if (shade < 0.999) {
          col.setXYZ(
            i,
            clamp(col.getX(i) * shade, 0.25, 1.10),
            clamp(col.getY(i) * shade, 0.25, 1.10),
            clamp(col.getZ(i) * shade, 0.25, 1.10),
          );
        }
      }
      uv.needsUpdate = true;
      col.needsUpdate = true;
    } else if (ch.name === 'brass_veil' && col) {
      brassVerts = pos.count;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const nx = norm ? norm.getX(i) : 0;
        const ny = norm ? norm.getY(i) : 1;
        const nz = norm ? norm.getZ(i) : 0;
        const rComp = Math.hypot(x, z + 0.22);
        let mulR = 0.84;
        let mulG = 0.82;
        let mulB = 0.78;
        if (Math.abs(x) > 2.15) {
          // Restrained matte side runner glides (<= 3.5:1 vs cedar)
          mulR = 0.78; mulG = 0.76; mulB = 0.72;
        } else if (z > 1.35) {
          // Pull handle escutcheon & curved grip: compressed dark contact shade along base skirt, rubbed top grip
          if (y <= 0.106) {
            mulR = 0.42; mulG = 0.39; mulB = 0.35;
          } else if (y > 0.22) {
            mulR = 1.02; mulG = 0.98; mulB = 0.90;
          } else if (y > 0.135) {
            mulR = 0.72 + clamp((y - 0.135) / 0.09, 0, 1) * 0.24;
            mulG = mulR * 0.97;
            mulB = mulR * 0.92;
          } else {
            mulR = 0.82; mulG = 0.80; mulB = 0.75;
          }
        } else if (rComp <= 0.385 && y >= 0.098) {
          // Four-point compass star & central faceted diamond: crisp separation above dark enamel dial
          const isNorth = z < -0.22 - 0.14 && Math.abs(x) < 0.14;
          const nwCatch = clamp((-nx * 0.52 + ny * 0.72 - nz * 0.45 + 0.4) * 0.55, 0.0, 1.0);
          const baseBoost = isNorth ? 1.18 : 1.04;
          const facetScale = baseBoost * (0.82 + 0.28 * nwCatch);
          mulR = facetScale * 1.04;
          mulG = facetScale * 1.00;
          mulB = facetScale * 0.90;
        } else if (rComp <= 0.52) {
          // Compass medallion outer bezel ring with distinct darkened inner inset rim
          if (rComp < 0.428) {
            mulR = 0.58; mulG = 0.55; mulB = 0.50;
          } else if (y >= 0.115) {
            mulR = 0.96; mulG = 0.93; mulB = 0.86;
          } else {
            mulR = 0.76; mulG = 0.73; mulB = 0.68;
          }
        }
        col.setXYZ(
          i,
          clamp(col.getX(i) * mulR, 0.25, 1.25),
          clamp(col.getY(i) * mulG, 0.25, 1.25),
          clamp(col.getZ(i) * mulB, 0.25, 1.25),
        );
      }
      col.needsUpdate = true;
    }
  }
  return { slatCount, frameVerts, brassVerts };
}

// Builds a vertically centered, grid-scaled 3-group BufferGeometry from Blender `quartz_cube`:
// group 0 = quartz_sides (5 sibling faces w/ fg ranges), group 1 = quartz_bevel, group 2 = quartz_top.
export function createBlenderQuartzCubeGeometry(cubeSpan = 1, cubeHeight = BLENDER_CUBE_CANON_H) {
  const dec = decodePiece('quartz_cube');
  const byName = Object.fromEntries(dec.groups.map((g) => [g.name, g]));
  const ordered = [byName.quartz_sides, byName.quartz_bevel, byName.quartz_top];
  if (!ordered[0] || !ordered[1] || !ordered[2]) {
    throw new Error('quartz_cube missing required material groups (quartz_sides, quartz_bevel, quartz_top)');
  }

  const sy = cubeHeight / BLENDER_CUBE_CANON_H;
  const sx = cubeSpan;
  const sz = cubeSpan;
  const yShift = -cubeHeight * 0.5;
  const invSx = 1 / (sx || 1);
  const invSy = 1 / (sy || 1);
  const invSz = 1 / (sz || 1);

  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of ordered) {
    totalVerts += g.vertCount;
    totalIdx += g.geo.index.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const idx = new Uint16Array(totalIdx);

  const geo = new THREE.BufferGeometry();
  const faceGroups = [];
  let vCursor = 0;
  let iCursor = 0;

  for (let matIdx = 0; matIdx < ordered.length; matIdx++) {
    const g = ordered[matIdx];
    const gPos = g.geo.attributes.position.array;
    const gNor = g.geo.attributes.normal.array;
    const gUv = g.geo.attributes.uv.array;
    const gCol = g.geo.attributes.color.array;
    const gIdx = g.geo.index.array;

    for (let i = 0; i < g.vertCount; i++) {
      const src3 = i * 3;
      const dst3 = (vCursor + i) * 3;
      pos[dst3] = gPos[src3] * sx;
      pos[dst3 + 1] = gPos[src3 + 1] * sy + yShift;
      pos[dst3 + 2] = gPos[src3 + 2] * sz;

      const nx = gNor[src3] * invSx;
      const ny = gNor[src3 + 1] * invSy;
      const nz = gNor[src3 + 2] * invSz;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nor[dst3] = nx / nLen;
      nor[dst3 + 1] = ny / nLen;
      nor[dst3 + 2] = nz / nLen;

      col[dst3] = gCol[src3];
      col[dst3 + 1] = gCol[src3 + 1];
      col[dst3 + 2] = gCol[src3 + 2];

      const src2 = i * 2;
      const dst2 = (vCursor + i) * 2;
      uv[dst2] = gUv[src2];
      uv[dst2 + 1] = gUv[src2 + 1];
    }

    for (let k = 0; k < gIdx.length; k++) {
      idx[iCursor + k] = gIdx[k] + vCursor;
    }

    geo.addGroup(iCursor, gIdx.length, matIdx);
    if (matIdx === 0 && Array.isArray(g.fg)) {
      for (const f of g.fg) {
        faceGroups.push({ start: iCursor + f.s, count: f.n, faceIdx: f.f, isTop: false });
      }
    } else if (matIdx === 2) {
      faceGroups.push({ start: iCursor, count: gIdx.length, faceIdx: 0, isTop: true });
    }

    vCursor += g.vertCount;
    iCursor += gIdx.length;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.userData.faceGroups = faceGroups;
  geo.userData.baseUv = new Float32Array(uv);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

// W6-S6-01: Lightweight InstancedBufferAttribute factory (zero three-lib.js rebuild required)
function makeInstancedAttr(arr, itemSize) {
  const attr = new THREE.BufferAttribute(arr, itemSize);
  attr.isInstancedBufferAttribute = true;
  attr.meshPerAttribute = 1;
  return attr;
}

// W6-S6-01: Merge multiple static decoded Blender BufferGeometries into one draw call,
// optionally baking each part's linear sRGB diffuse hex directly into vertex colors.
export function mergeBakedGeometries(items) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const it of items) {
    const g = it.geo;
    if (!g || !g.attributes?.position) continue;
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const idx = new Uint32Array(totalIdx);
  const tmpCol = new THREE.Color();
  let vCur = 0;
  let iCur = 0;

  for (const it of items) {
    const g = it.geo;
    if (!g || !g.attributes?.position) continue;
    const gPos = g.attributes.position.array;
    const gNor = g.attributes.normal?.array;
    const gUv = g.attributes.uv?.array;
    const gCol = g.attributes.color?.array;
    const vCount = g.attributes.position.count;
    let cr = 1;
    let cg = 1;
    let cb = 1;
    if (it.bakeColorHex != null) {
      tmpCol.setHex(it.bakeColorHex);
      cr = tmpCol.r;
      cg = tmpCol.g;
      cb = tmpCol.b;
    }
    for (let i = 0; i < vCount; i++) {
      const s3 = i * 3;
      const d3 = (vCur + i) * 3;
      pos[d3] = gPos[s3];
      pos[d3 + 1] = gPos[s3 + 1];
      pos[d3 + 2] = gPos[s3 + 2];
      nor[d3] = gNor ? gNor[s3] : 0;
      nor[d3 + 1] = gNor ? gNor[s3 + 1] : 1;
      nor[d3 + 2] = gNor ? gNor[s3 + 2] : 0;
      const br = gCol ? gCol[s3] : 1;
      const bg = gCol ? gCol[s3 + 1] : 1;
      const bb = gCol ? gCol[s3 + 2] : 1;
      col[d3] = br * cr;
      col[d3 + 1] = bg * cg;
      col[d3 + 2] = bb * cb;
      const s2 = i * 2;
      const d2 = (vCur + i) * 2;
      uv[d2] = gUv ? gUv[s2] : 0;
      uv[d2 + 1] = gUv ? gUv[s2 + 1] : 0;
    }
    if (g.index) {
      const gIdx = g.index.array;
      for (let k = 0; k < gIdx.length; k++) idx[iCur + k] = gIdx[k] + vCur;
      iCur += gIdx.length;
    } else {
      for (let k = 0; k < vCount; k++) idx[iCur + k] = k + vCur;
      iCur += vCount;
    }
    vCur += vCount;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(totalVerts <= 65535 ? new Uint16Array(idx) : idx, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

// W6-S6-01: Build 3 immutable shared sub-geometries (sides, bevel, top) for instanced quartz cubes (0 clones/cube!).
// Unshares the 8 cross-face vertices on quartz_sides so every vertex carries an exact aSideFace (0..4 or -1 skirt).
export function createBlenderQuartzCubeSubGeometries(cubeSpan = 1, cubeHeight = BLENDER_CUBE_CANON_H) {
  const dec = decodePiece('quartz_cube');
  const byName = Object.fromEntries(dec.groups.map((g) => [g.name, g]));
  if (!byName.quartz_sides || !byName.quartz_bevel || !byName.quartz_top) {
    throw new Error('quartz_cube missing required material groups (quartz_sides, quartz_bevel, quartz_top)');
  }
  const sy = cubeHeight / BLENDER_CUBE_CANON_H;
  const sx = cubeSpan;
  const sz = cubeSpan;
  const yShift = -cubeHeight * 0.5;
  const invSx = 1 / (sx || 1);
  const invSy = 1 / (sy || 1);
  const invSz = 1 / (sz || 1);

  const scaleGroupGeo = (g) => {
    const gPos = g.geo.attributes.position.array;
    const gNor = g.geo.attributes.normal.array;
    const gUv = g.geo.attributes.uv.array;
    const gCol = g.geo.attributes.color.array;
    const gIdx = g.geo.index.array;
    const pos = new Float32Array(g.vertCount * 3);
    const nor = new Float32Array(g.vertCount * 3);
    const uv = new Float32Array(g.vertCount * 2);
    const col = new Float32Array(g.vertCount * 3);
    for (let i = 0; i < g.vertCount; i++) {
      const i3 = i * 3;
      const i2 = i * 2;
      pos[i3] = gPos[i3] * sx;
      pos[i3 + 1] = gPos[i3 + 1] * sy + yShift;
      pos[i3 + 2] = gPos[i3 + 2] * sz;
      const nx = gNor[i3] * invSx;
      const ny = gNor[i3 + 1] * invSy;
      const nz = gNor[i3 + 2] * invSz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nor[i3] = nx / nl;
      nor[i3 + 1] = ny / nl;
      nor[i3 + 2] = nz / nl;
      col[i3] = gCol[i3];
      col[i3 + 1] = gCol[i3 + 1];
      col[i3 + 2] = gCol[i3 + 2];
      uv[i2] = gUv[i2];
      uv[i2 + 1] = gUv[i2 + 1];
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(new Uint16Array(gIdx), 1));
    out.computeBoundingSphere();
    out.computeBoundingBox();
    return out;
  };

  // Build quartz_sides with unshared vertices per sibling face group (exact aSideFace in {0..4} or -1 skirt)
  const sg = byName.quartz_sides;
  const sgPos = sg.geo.attributes.position.array;
  const sgNor = sg.geo.attributes.normal.array;
  const sgUv = sg.geo.attributes.uv.array;
  const sgCol = sg.geo.attributes.color.array;
  const sgIdx = sg.geo.index.array;
  const indexFaceTag = new Int8Array(sgIdx.length).fill(-1);
  if (Array.isArray(sg.fg)) {
    for (const f of sg.fg) {
      const tag = Math.max(0, Math.min(4, (f.f || 1) - 1));
      for (let k = f.s; k < f.s + f.n && k < sgIdx.length; k++) {
        indexFaceTag[k] = tag;
      }
    }
  }
  const keyToNew = new Map();
  const sPos = [];
  const sNor = [];
  const sUv = [];
  const sCol = [];
  const sFace = [];
  const sIdx = new Uint16Array(sgIdx.length);
  for (let k = 0; k < sgIdx.length; k++) {
    const oldV = sgIdx[k];
    const tag = indexFaceTag[k];
    const mapKey = `${oldV}:${tag}`;
    let nv = keyToNew.get(mapKey);
    if (nv === undefined) {
      nv = sFace.length;
      keyToNew.set(mapKey, nv);
      const i3 = oldV * 3;
      const i2 = oldV * 2;
      sPos.push(sgPos[i3] * sx, sgPos[i3 + 1] * sy + yShift, sgPos[i3 + 2] * sz);
      const nx = sgNor[i3] * invSx;
      const ny = sgNor[i3 + 1] * invSy;
      const nz = sgNor[i3 + 2] * invSz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      sNor.push(nx / nl, ny / nl, nz / nl);
      sUv.push(sgUv[i2], sgUv[i2 + 1]);
      sCol.push(sgCol[i3], sgCol[i3 + 1], sgCol[i3 + 2]);
      sFace.push(tag);
    }
    sIdx[k] = nv;
  }
  const sidesGeo = new THREE.BufferGeometry();
  sidesGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sPos), 3));
  sidesGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(sNor), 3));
  sidesGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(sUv), 2));
  sidesGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sCol), 3));
  sidesGeo.setAttribute('aSideFace', new THREE.BufferAttribute(new Float32Array(sFace), 1));
  sidesGeo.setIndex(new THREE.BufferAttribute(sIdx, 1));
  sidesGeo.computeBoundingSphere();
  sidesGeo.computeBoundingBox();

  return {
    sidesGeo,
    bevelGeo: scaleGroupGeo(byName.quartz_bevel),
    topGeo: scaleGroupGeo(byName.quartz_top),
  };
}

// In a tight pocket, move the upper shoulder outward continuously across
// the three material seams. Always start from the sculpt, even after resize.
const profileSource = new WeakMap();
export function fitQuartzShoulder(geometry, spec, side, crown = false) {
  const five = spec.gridSize === 5;
  const amount = clamp01(((five ? 410 : 330) - side) / (five ? 82 : 65));
  const { position, normal } = geometry.attributes;
  let original = profileSource.get(geometry);
  if (!original) {
    if (!amount) return 0;
    original = { xyz:position.array.slice(), normals:normal.array.slice(), amount:0,
      uv:crown ? geometry.attributes.uv.array.slice() : null };
    profileSource.set(geometry,original);
  }
  if (amount === original.amount) return amount;
  const { xyz } = original;
  for (let i=0; i<xyz.length; i++) {
    if (i % 3 === 1) continue;
    const v = xyz[i];
    const distance = Math.max(0, 1 - 2 * Math.abs(v) / spec.cubeSpan);
    const fitted = Math.sign(v) * .497 * spec.cellSpan * (1 - distance ** 2.4);
    position.array[i] = v + amount * (fitted - v);
  }
  if (amount) geometry.computeVertexNormals();
  else normal.array.set(original.normals);
  // The sculpt uses a planar projection on its top. Its inner contour moves
  // farther than its edge. Remap the atlas too or the rim crushes step numbers.
  if (original.uv) {
    const { uv } = geometry.attributes;
    if (amount) {
      let span = 0;
      for (let i=0; i<position.count; i++) span = Math.max(span, 2 * Math.abs(position.getX(i)));
      for (let i=0; i<position.count; i++) {
        uv.setXY(i, .5 + position.getX(i)/span, .5 - position.getZ(i)/span);
      }
    } else uv.array.set(original.uv);
    uv.needsUpdate = true;
  }
  original.amount = amount;
  position.needsUpdate = normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return amount;
}

function computeTopAtlasUvRect(slotIndex, topSpec) {
  const topCols = topSpec ? topSpec.cols : 5;
  const topCell = topSpec ? topSpec.cellPx : 112;
  const topW = topSpec ? topSpec.width : topCols * topCell;
  const topH = topSpec ? topSpec.height : topCols * topCell;
  const col = slotIndex % topCols;
  const row = Math.floor(slotIndex / topCols);
  const pad = Math.max(1, topCell * 0.008);
  const u0 = (col * topCell + pad) / topW;
  const u1 = ((col + 1) * topCell - pad) / topW;
  const v1 = 1 - (row * topCell + pad) / topH;
  const v0 = 1 - ((row + 1) * topCell - pad) / topH;
  return [u1 - u0, v1 - v0, u0, v0];
}

function computeGridSlotUvRect(slotIndex, cols, cellPx, width, height) {
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);
  const pad = Math.max(1, cellPx * 0.008);
  const u0 = (col * cellPx + pad) / width;
  const u1 = ((col + 1) * cellPx - pad) / width;
  const v1 = 1 - (row * cellPx + pad) / height;
  const v0 = 1 - ((row + 1) * cellPx - pad) / height;
  return [u1 - u0, v1 - v0, u0, v0];
}

// W3-S1-01: Keep physical 3D stone bodies, bevels, crowns & vein collars strictly rigid in their tray pockets.
// Aligned stones stay axis-aligned (0 rad); Random stones stay at their seeded 90-deg multiple (-deg).
export function computeCubeRigidBodyYawRad(orientationMode = 'aligned', cubeOrientationDeg = 0) {
  if (orientationMode === 'random') {
    const deg = normalizeOrientationAngle(cubeOrientationDeg || 0);
    return deg === 0 ? 0 : -(deg * Math.PI) / 180;
  }
  return 0;
}

// W3-S1-01: Compute screen-upright masked ink and badge UV counter-rotation angles against rigid stone bodies.
// Returns clockwise screen-space UV angles relative to the rigid stone's local crown:
//   - Aligned: ink & badges both counter-rotate by +trayAngleRad (staying 0 deg upright in screen space).
//   - Random: ink stays 0 relative to the stone face (rotating smoothly with the tray), while badges
//     counter-rotate by trayAngleRad - bodyYawRad to stay 0 deg upright in screen space.
export function computeCubeInkAndBadgeAngles(orientationMode = 'aligned', trayAngleRad = 0, cubeOrientationDeg = 0) {
  const bodyYawRad = computeCubeRigidBodyYawRad(orientationMode, cubeOrientationDeg);
  const inkUvCwRad = orientationMode === 'aligned' ? trayAngleRad : 0;
  const badgeUvCwRad = trayAngleRad - bodyYawRad;
  const badgeMidScale = rotationScale(trayAngleRad);
  return {
    bodyYawRad,
    inkUvCwRad,
    badgeUvCwRad,
    badgeMidScale,
  };
}

function convexHull2D(points) {
  if (points.length <= 3) return points;
  const pts = points.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.z - b.z));
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function satSignedDistance2D(polyA, polyB) {
  let maxSep = -Infinity;
  const testAxes = (poly) => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len = Math.hypot(ex, ez);
      if (len < 1e-9) continue;
      const nx = -ez / len;
      const nz = ex / len;
      let minA = Infinity;
      let maxA = -Infinity;
      for (const p of polyA) {
        const d = p.x * nx + p.z * nz;
        if (d < minA) minA = d;
        if (d > maxA) maxA = d;
      }
      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of polyB) {
        const d = p.x * nx + p.z * nz;
        if (d < minB) minB = d;
        if (d > maxB) maxB = d;
      }
      const sep = Math.max(minB - maxA, minA - maxB);
      if (sep > maxSep) maxSep = sep;
    }
  };
  testAxes(polyA);
  testAxes(polyB);
  return maxSep;
}

const _rigidHullCache = new Map();
function getLocalStoneFootprintHull(gridSize, includeVeinCollar) {
  const key = `${gridSize}:${includeVeinCollar ? 1 : 0}`;
  if (_rigidHullCache.has(key)) return _rigidHullCache.get(key);
  const spec = computeTray3DGridSpec(gridSize);
  const sub = createBlenderQuartzCubeSubGeometries(spec.cubeSpan, spec.cubeHeight);
  const pts = [];
  const collectGeo = (geo) => {
    const pos = geo?.attributes?.position;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      pts.push({ x: pos.getX(i), z: pos.getZ(i) });
    }
  };
  collectGeo(sub.sidesGeo);
  collectGeo(sub.bevelGeo);
  collectGeo(sub.topGeo);
  sub.sidesGeo?.dispose();
  sub.bevelGeo?.dispose();
  sub.topGeo?.dispose();
  if (includeVeinCollar) {
    const vc = buildScaledVeinCollarGeos(spec);
    for (const g of Object.values(vc)) {
      collectGeo(g);
      g?.dispose();
    }
  }
  const hull = convexHull2D(pts);
  _rigidHullCache.set(key, { spec, hull });
  return { spec, hull };
}

// W3-S1-01: Test transformed decoded quartz_cube (+ optional vein_collar) footprints across
// adjacent tray pockets at any turn angle (deg). Supports legacyInverseBodyTurn: true as a
// negative control reproducing the original Aligned 45-deg overlap (0.16386 on 4x4, 0.12887 on 5x5).
export function evaluateRigid3DTurnClearance(gridSize = 4, angleDeg = 45, opts = {}) {
  const n = gridSize === 5 ? 5 : 4;
  const orientationMode = opts.orientationMode === 'random' ? 'random' : 'aligned';
  const legacyInverse = Boolean(opts.legacyInverseBodyTurn);
  const includeVeinCollar = Boolean(opts.includeVeinCollar);
  const trayAngleRad = (angleDeg * Math.PI) / 180;
  const { spec, hull } = getLocalStoneFootprintHull(n, includeVeinCollar);

  const count = n * n;
  const worldHulls = new Array(count);
  for (let i = 0; i < count; i++) {
    const cell = spec.cells[i];
    const seedDeg = ((i * 90) % 360);
    const bodyYawRad = legacyInverse && orientationMode === 'aligned'
      ? trayAngleRad
      : computeCubeRigidBodyYawRad(orientationMode, seedDeg);
    const cos = Math.cos(bodyYawRad);
    const sin = Math.sin(bodyYawRad);
    worldHulls[i] = hull.map((p) => ({
      x: cell.x + p.x * cos + p.z * sin,
      z: cell.z - p.x * sin + p.z * cos,
    }));
  }

  let overlapPairs = 0;
  let maxOverlap = 0;
  let minClearance = Infinity;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const idx = r * n + c;
      const neighbors = [];
      if (c + 1 < n) neighbors.push(r * n + (c + 1));
      if (r + 1 < n) neighbors.push((r + 1) * n + c);
      if (r + 1 < n && c + 1 < n) neighbors.push((r + 1) * n + (c + 1));
      if (r + 1 < n && c - 1 >= 0) neighbors.push((r + 1) * n + (c - 1));
      for (const nb of neighbors) {
        const sep = satSignedDistance2D(worldHulls[idx], worldHulls[nb]);
        if (sep < -1e-6) {
          overlapPairs++;
          const pen = -sep;
          if (pen > maxOverlap) maxOverlap = pen;
        }
        if (sep < minClearance) minClearance = sep;
      }
    }
  }
  return {
    gridSize: n,
    angleDeg,
    orientationMode,
    legacyInverseBodyTurn: legacyInverse,
    overlapPairs,
    maxOverlap: +maxOverlap.toFixed(6),
    minClearance: +Math.max(0, minClearance).toFixed(6),
  };
}

function applyInstancedTopUvShader(mat, cacheKey) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aUvRect;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = vMapUv * aUvRect.xy + aUvRect.zw;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = vEmissiveMapUv * aUvRect.xy + aUvRect.zw;
        #endif`,
      );
  };
  return mat;
}

// W3-S1-01: Instanced masked top-crown overlay shader for separated ink & upright badges.
// Samples an atlas slot rotated around (0.5, 0.5) by aUvRot = vec2(cos*invS, sin*invS)
// while physically masked to the rigid octagonal stone crown geometry.
function applyInstancedRotatedOverlayShader(mat, cacheKey) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aUvRect;\nattribute vec2 aUvRot;\nvarying vec2 vLocalCrownUv;\nvarying vec4 vCrownUvRect;\nvarying vec2 vCrownUvRot;',
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vLocalCrownUv = uv;
        vCrownUvRect = aUvRect;
        vCrownUvRot = aUvRot;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vLocalCrownUv;\nvarying vec4 vCrownUvRect;\nvarying vec2 vCrownUvRot;',
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec2 crownP = vLocalCrownUv - 0.5;
          vec2 crownRotUv = vec2(
            crownP.x * vCrownUvRot.x + crownP.y * vCrownUvRot.y,
            -crownP.x * vCrownUvRot.y + crownP.y * vCrownUvRot.x
          ) + 0.5;
          vec2 atlasUv = clamp(crownRotUv, 0.0, 1.0) * vCrownUvRect.xy + vCrownUvRect.zw;
          vec4 sampledDiffuseColor = texture2D( map, atlasUv );
          if (crownRotUv.x < 0.0 || crownRotUv.x > 1.0 || crownRotUv.y < 0.0 || crownRotUv.y > 1.0) {
            discard;
          }
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      );
  };
  return mat;
}

function applyInstancedSideUvShader(mat, cacheKey) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aSideFace;\nattribute vec4 aSideSlotsA;\nattribute float aSideSlotB;',
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
          if (aSideFace < -0.5) {
            vMapUv = vec2(0.9375, 0.125);
          } else {
            float sIdx = aSideSlotB;
            if (aSideFace < 0.5) sIdx = aSideSlotsA.x;
            else if (aSideFace < 1.5) sIdx = aSideSlotsA.y;
            else if (aSideFace < 2.5) sIdx = aSideSlotsA.z;
            else if (aSideFace < 3.5) sIdx = aSideSlotsA.w;
            float sCol = mod(sIdx, 8.0);
            float sRow = floor(sIdx * 0.125);
            vMapUv = vec2(
              (sCol * 64.0 + 1.0 + vMapUv.x * 62.0) / 512.0,
              ((3.0 - sRow) * 64.0 + 1.0 + vMapUv.y * 62.0) / 256.0
            );
          }
        #endif`,
      );
  };
  return mat;
}

// W4-P-N05: Per-instance vein collar/pip gleam shader preserving shared common materials
// (0 extra materials, 0 extra draw calls). When aVeinGleam == 0, resting radiance is unchanged.
function applyInstancedVeinGleamShader(mat, cacheKey, boostScale, accentRgb) {
  const [ar, ag, ab] = accentRgb;
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aVeinGleam;\nvarying float vVeinGleam;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVeinGleam = aVeinGleam;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vVeinGleam;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vVeinGleam > 0.0001) {
          totalEmissiveRadiance = totalEmissiveRadiance * (1.0 + vVeinGleam * ${boostScale.toFixed(4)}) + vec3(${ar.toFixed(4)}, ${ag.toFixed(4)}, ${ab.toFixed(4)}) * vVeinGleam;
        }`,
      );
  };
  return mat;
}

// Single-mesh 4-corner [ ] Relaxed Glint bracket in unit cubeSpan coordinates (+Y normal)
function createCornerBracketGeometry(half = 0.525, leg = 0.24, thick = 0.064) {
  const pos = [];
  const nrm = [];
  const idx = [];
  let vOff = 0;
  const addQuad = (cx, cz, w, d) => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    pos.push(
      cx - hw, 0, cz - hd,
      cx - hw, 0, cz + hd,
      cx + hw, 0, cz + hd,
      cx + hw, 0, cz - hd,
    );
    nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  };
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addQuad(sx * (half - leg * 0.5), sz * half, leg, thick);
      addQuad(sx * half, sz * (half - leg * 0.5), thick, leg);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
  geo.setIndex(idx);
  return geo;
}

function buildScaledVeinCollarGeos(spec) {
  const dec = decodePiece('vein_collar');
  const sy = spec.cubeHeight / BLENDER_CUBE_CANON_H;
  const sx = spec.cubeSpan;
  const sz = spec.cubeSpan;
  const yOffset = (BLENDER_VEIN_COLLAR_SEAT_Z - BLENDER_CUBE_CANON_H * 0.5) * sy;

  const out = {};
  for (const grp of dec.groups) {
    const geo = cloneDecodedGeo(grp.geo);
    const p = geo.attributes.position;
    const n = geo.attributes.normal;
    const invSx = 1 / (sx || 1);
    const invSy = 1 / (sy || 1);
    const invSz = 1 / (sz || 1);
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(i, p.getX(i) * sx, p.getY(i) * sy + yOffset, p.getZ(i) * sz);
      const nx = n.getX(i) * invSx;
      const ny = n.getY(i) * invSy;
      const nz = n.getZ(i) * invSz;
      const len = Math.hypot(nx, ny, nz) || 1;
      n.setXYZ(i, nx / len, ny / len, nz / len);
    }
    p.needsUpdate = true;
    n.needsUpdate = true;
    geo.computeBoundingSphere();
    out[grp.name] = geo;
  }
  return out;
}

// Authoritative 3D pocket-confined mote anchor inside trayGroup local space (W4-S3-05).
// Places each mote at exact cell-local chamfer displacement clamped inside the tray inner well
// and strictly below spec.cubeTopY (upper inter-cube bevel valley, 0% glyph overlap). Zero allocations.
export function computeMoteWorldPos3D(spec, cellIndex, localX, localY, rCurve = 0, out = null) {
  const res = out || { x: 0, y: 0, z: 0 };
  const cell = spec && spec.cells ? spec.cells[cellIndex] : null;
  if (!cell) {
    res.x = 0;
    res.y = spec ? spec.cubeTopY - 0.064 : 0;
    res.z = 0;
    return res;
  }
  const halfWell = spec.innerSpan * 0.5 - 0.03;
  let wx = cell.x + localX * spec.cubeSpan;
  let wz = cell.z + localY * spec.cubeSpan;
  if (wx > halfWell) wx = halfWell;
  else if (wx < -halfWell) wx = -halfWell;
  if (wz > halfWell) wz = halfWell;
  else if (wz < -halfWell) wz = -halfWell;
  const lift = Math.max(0, Number(rCurve) || 0) * 0.020;
  res.x = wx;
  res.y = spec.cubeTopY - 0.064 + lift;
  res.z = wz;
  return res;
}

function buildCenteredMoteGeometry() {
  const dec = decodePiece('crystal_mote');
  const geo = cloneDecodedGeo(dec.groups[0].geo);
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const yMid = (dec.boundsMin[1] + dec.boundsMax[1]) * 0.5;
  // Center and lay double-terminated crystal along +X in XZ plane so tabletop camera reads
  // a crisp faceted chamfered rhombus while keeping vertical thickness compact below cubeTopY.
  for (let i = 0; i < p.count; i++) {
    const ox = p.getX(i);
    const oy = p.getY(i) - yMid;
    const oz = p.getZ(i);
    p.setXYZ(i, oy, oz * 0.55, ox);
    if (n) {
      const nx = n.getX(i);
      const ny = n.getY(i);
      const nz = n.getZ(i);
      const len = Math.hypot(ny, nz, nx) || 1;
      n.setXYZ(i, ny / len, nz / len, nx / len);
    }
  }
  p.needsUpdate = true;
  if (n) n.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

// Sculpted sharp 4-point Novaculite Rose Specimen star (MOTE_SHAPES.SPARK_4PT; W4-S3-05)
function buildSpark4PtMoteGeometry() {
  const outer = 0.056;
  const inner = 0.017;
  const halfY = 0.014;
  const ring = [];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) * 0.25;
    const r = (k & 1) === 0 ? outer : inner;
    ring.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const top = [0, halfY, 0];
  const bot = [0, -halfY, 0];
  for (let k = 0; k < 8; k++) {
    const p0 = [ring[k][0], 0, ring[k][1]];
    const p1 = [ring[(k + 1) & 7][0], 0, ring[(k + 1) & 7][1]];
    pushTri(top, p1, p0);
    pushTri(bot, p0, p1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Flat faceted matte Ouachita shale chip (MOTE_SHAPES.MATTE_SPECK; W4-S3-05)
function buildMatteSpeckMoteGeometry() {
  const geo = new THREE.BoxGeometry(0.072, 0.018, 0.048);
  geo.computeBoundingSphere();
  return geo;
}

// Sculpted low-profile directional 3D Assay chevron pointing toward +Z (replaces chunky cone)
export function createAssayChevronGeometry() {
  const h = 0.011;
  // 6 outline points of a crisp beveled V-chevron in XZ plane
  const pts = [
    [0.0, 0.095],     // 0: forward apex
    [0.088, -0.048],  // 1: right wing tip
    [0.056, -0.072],  // 2: right inner notch corner
    [0.0, 0.018],     // 3: rear V-cleft
    [-0.056, -0.072], // 4: left inner notch corner
    [-0.088, -0.048], // 5: left wing tip
  ];
  const positions = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };
  // Top face (+Y normal, CCW when viewed from +Y) & bottom face (-Y normal) split into 4 crisp triangles
  const topTris = [
    [0, 3, 5], [5, 3, 4],
    [0, 1, 3], [1, 2, 3],
  ];
  for (const [a, b, c] of topTris) {
    pushTri(pts[a][0], h, pts[a][1], pts[b][0], h, pts[b][1], pts[c][0], h, pts[c][1]);
    pushTri(pts[a][0], -h, pts[a][1], pts[c][0], -h, pts[c][1], pts[b][0], -h, pts[b][1]);
  }
  // Vertical beveled perimeter walls
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[j];
    pushTri(x0, -h, z0, x1, -h, z1, x1, h, z1);
    pushTri(x0, -h, z0, x1, h, z1, x0, h, z0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// ── 2C. Offline CPU-Synthesized HalfFloatType HDR Ouachita Studio Reflection Probe (Zero-Warning CubeUV) ──
// Synthesizes an exact Three.js r186 CubeUVReflectionMapping linear HDR HalfFloat atlas directly on CPU
// (NO PMREMGenerator shader compilation -> guaranteed ZERO ANGLE D3D11 HLSL X4122 warnings, 100% file://-safe!).
const STUDIO_ENV_PANELS = Object.freeze([
  // [dx, dy, dz, angularRadiusRad, rLin, gLin, bLin, hdrIntensity]
  // 1. Warm NW Sunlit Porch Key Softbox (HDR peak > 4.0 -> crisp clear-quartz & brass catchlights!)
  [-0.52, 0.72, -0.46, 0.28, 1.0, 0.91, 0.76, 5.6],
  // 2. Broken Mountain-Sky Overhead Strip (cool-white zenith catchlight across curved 1.544 quartz shoulders)
  [-0.14, 0.94, 0.30, 0.26, 0.92, 0.98, 1.0, 3.2],
  // 3. Cool SE Ouachita Mountain-Sky Daylight Window (crisp clear-quartz facet separation, 0.00% amethyst!)
  [0.62, 0.48, 0.62, 0.36, 0.62, 0.88, 0.98, 2.05],
  // 4. Warm NE Lantern Brass Rim Strip (illuminates antique brass brackets & 36-flute loupe barrel)
  [0.55, 0.48, -0.68, 0.28, 1.0, 0.85, 0.58, 3.6],
].map((p) => {
  const len = Math.hypot(p[0], p[1], p[2]) || 1;
  return Object.freeze([p[0] / len, p[1] / len, p[2] / len, p[3], p[4], p[5], p[6], p[7]]);
}));

const CUBEUV_MIP_ROUGHNESS = Object.freeze({
  6: 0.06,
  5: 0.13,
  4: 0.21,
  3: 0.305,
  2: 0.40,
  1: 0.53,
  0: 0.67,
  '-1': 0.80,
  '-2': 1.0,
});

function sampleStudioEnvLinear(dx, dy, dz, roughness) {
  // Base Ouachita open-air porch hemisphere dome: crisp cool sky -> dark pine silhouette horizon -> warm cedar bench bounce
  const upT = clamp01((dy - 0.12) / 0.88);
  const dnT = clamp01((-dy + 0.04) / 1.04);
  const pineBand = Math.exp(-Math.pow((dy - 0.04) * 5.2, 2));
  const pineDip = 1.0 - 0.55 * pineBand;

  let r = (0.022 * dnT + 0.028 * upT) * pineDip + 0.007 * pineBand;
  let g = (0.015 * dnT + 0.052 * upT) * pineDip + 0.018 * pineBand;
  let b = (0.008 * dnT + 0.070 * upT) * pineDip + 0.011 * pineBand;

  const isDiffuse = roughness >= 0.99;
  for (let i = 0; i < STUDIO_ENV_PANELS.length; i++) {
    const p = STUDIO_ENV_PANELS[i];
    const dot = dx * p[0] + dy * p[1] + dz * p[2];
    if (isDiffuse) {
      // Soft cosine-weighted hemisphere irradiance normalized for HDR panel scale so matte shadows stay deep
      const hemi = Math.max(0, dot * 0.55 + 0.45);
      const w = (hemi * hemi) * p[7] * 0.022;
      r += p[4] * w;
      g += p[5] * w;
      b += p[6] * w;
    } else {
      const ang = Math.acos(clamp(dot, -1, 1));
      const spread = p[3] + roughness * 1.42;
      const sharp = Math.max(1.6, 4.4 - roughness * 3.1);
      const lobe = Math.exp(-Math.pow(ang / spread, sharp));
      const norm = 1 / (1 + roughness * 3.8);
      const w = lobe * p[7] * norm;
      r += p[4] * w;
      g += p[5] * w;
      b += p[6] * w;
    }
  }
  return [clamp(r, 0, 12.0), clamp(g, 0, 12.0), clamp(b, 0, 12.0)];
}

export function buildOuachitaStudioEnvTexture() {
  const maxMip = 6;
  const cubeSize = 1 << maxMip; // 64
  const minMip = 4;
  const minTile = 16;
  const width = 3 * Math.max(cubeSize, 7 * minTile); // 336
  const height = 4 * cubeSize; // 256
  const data = new Uint16Array(width * height * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;
  const halfOne = toHalf(1.0);

  // Fill baseline alpha=1.0 (half-float 0x3c00)
  for (let i = 3; i < data.length; i += 4) data[i] = halfOne;

  for (let mipInt = maxMip; mipInt >= -2; mipInt--) {
    const filterInt = Math.max(minMip - mipInt, 0);
    const effMip = Math.max(mipInt, minMip);
    const faceSize = 1 << effMip;
    const xBase = filterInt * 3 * minTile;
    const yBase = 4 * (cubeSize - faceSize);
    const roughness = CUBEUV_MIP_ROUGHNESS[mipInt] ?? 0.5;
    const invSpan = 1 / Math.max(1, faceSize - 2);

    for (let face = 0; face < 6; face++) {
      const fx = (face % 3) * faceSize + xBase;
      const fy = (face > 2 ? faceSize : 0) + yBase;

      for (let py = 0; py < faceSize; py++) {
        const vNorm = ((py + 0.5) - 1.0) * invSpan;
        const v = vNorm * 2 - 1;
        const rowOff = (fy + py) * width;

        for (let px = 0; px < faceSize; px++) {
          const uNorm = ((px + 0.5) - 1.0) * invSpan;
          const u = uNorm * 2 - 1;
          let dx, dy, dz;
          if (face === 0) { dx = 1; dy = v; dz = u; }
          else if (face === 1) { dx = -u; dy = 1; dz = -v; }
          else if (face === 2) { dx = -u; dy = v; dz = 1; }
          else if (face === 3) { dx = -1; dy = v; dz = -u; }
          else if (face === 4) { dx = -u; dy = -1; dz = v; }
          else { dx = u; dy = v; dz = -1; }
          const invL = 1 / (Math.hypot(dx, dy, dz) || 1);
          const [lr, lg, lb] = sampleStudioEnvLinear(dx * invL, dy * invL, dz * invL, roughness);

          const off = (rowOff + fx + px) * 4;
          data[off] = toHalf(lr);
          data[off + 1] = toHalf(lg);
          data[off + 2] = toHalf(lb);
          data[off + 3] = halfOne;
        }
      }
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.CubeUVReflectionMapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.name = 'ouachita-studio-cubeuv-hdr';
  tex.needsUpdate = true;
  return tex;
}

// ── 3. Deterministic Physical Pre-Round 3D Cube Tumble Engine ────────────────
export function evaluateVeilLift(elapsedMs, durationMs = VEIL_LIFT_DURATION_MS) {
  const dur = Math.max(1, Number(durationMs) || VEIL_LIFT_DURATION_MS);
  if (elapsedMs <= 0) {
    return { openProgress: 0, yOffset: 0, zOffset: 0, visible: true };
  }
  if (elapsedMs >= dur) {
    return { openProgress: 1, yOffset: 0.45, zOffset: -5.8, visible: false };
  }
  const u = clamp01(elapsedMs / dur);
  const liftU = clamp01(u / 0.24);
  const slideU = clamp01((u - 0.16) / 0.84);
  const yOffset = 0.42 * EASING.easeOutQuad(liftU);
  const zOffset = -5.8 * EASING.easeOutCubic(slideU);
  return {
    openProgress: u,
    yOffset,
    zOffset,
    visible: u < 0.98,
  };
}

export const TUMBLE_CONSTRAINTS = Object.freeze({
  maxScatterRatio: 0.16, // <= +/-0.16 cell spans (W6-S4-07)
  minPairwiseClearanceRatio: 1.15, // >= 1.15 * cubeSpan 3D airborne clearance (W6-S4-07)
  topFrustumMargin: 0.06, // 6% top-viewport safe margin (ndc.y <= 0.88)
});

export function shouldShowVeinCollar({
  hasVein = false,
  ruleset = 'quartz',
  tumbleActive = false,
  elapsedMs = 0,
  cubeLandMs = 0,
} = {}) {
  if (!hasVein || ruleset !== 'quartz') return false;
  if (tumbleActive && elapsedMs < cubeLandMs) return false;
  return true;
}

function computeCameraSafeApexY(cell, spec, maxScatter, camera, topMargin = TUMBLE_CONSTRAINTS.topFrustumMargin) {
  const rowFrac = cell.r / Math.max(1, spec.gridSize - 1);
  // Default row-tapered physical ceiling (back row stays lower to clear top viewport edge)
  const defaultCap = spec.restCenterY + 1.56 + rowFrac * 0.36;
  if (!camera || typeof camera.updateMatrixWorld !== 'function') return defaultCap;

  const cubeRadius = Math.hypot(spec.cubeSpan, spec.cubeHeight, spec.cubeSpan) * 0.5;
  const maxNdcY = 1 - 2 * clamp(topMargin, 0.02, 0.25);
  const v = new THREE.Vector3();
  const minPeak = spec.restCenterY + 0.56;
  const hiStart = Math.max(minPeak, defaultCap);
  const fitsY = (peakY) => {
    for (const sx of [-maxScatter, 0, maxScatter]) {
      v.set(cell.x + sx, peakY + cubeRadius, cell.z - maxScatter).project(camera);
      if (v.y > maxNdcY) return false;
    }
    return true;
  };
  if (fitsY(hiStart)) return hiStart;
  let lo = minPeak;
  let hi = hiStart;
  for (let k = 0; k < 16; k++) {
    const mid = (lo + hi) * 0.5;
    if (fitsY(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

const _cubeHullCache = new Map();

function getQuartzCubeHullVerts(cubeSpan, cubeHeight) {
  const hasCatalog = Boolean(getMeshCatalog()?.quartz_cube);
  const key = `${hasCatalog ? 'm' : 'f'}:${cubeSpan.toFixed(4)}:${cubeHeight.toFixed(4)}`;
  const cached = _cubeHullCache.get(key);
  if (cached) return cached;

  const verts = [];
  if (hasCatalog) {
    const geo = createBlenderQuartzCubeGeometry(cubeSpan, cubeHeight);
    const pos = geo.attributes.position;
    const seen = new Set();
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const k = `${Math.round(vx * 2000)},${Math.round(vy * 2000)},${Math.round(vz * 2000)}`;
      if (!seen.has(k)) {
        seen.add(k);
        verts.push(vx, vy, vz);
      }
    }
    geo.dispose();
  } else {
    // Exact 8-corner bounding fallback when Blender mesh payload is not yet attached
    const hx = cubeSpan * 0.5;
    const hy = cubeHeight * 0.5;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          verts.push(sx * hx, sy * hy, sz * hx);
        }
      }
    }
  }
  const arr = new Float32Array(verts);
  _cubeHullCache.set(key, arr);
  return arr;
}

export function computeOrientedCubeBounds(qx, qy, qz, qw, cubeSpan, cubeHeight) {
  const hull = getQuartzCubeHullVerts(cubeSpan, cubeHeight);
  const xx = qx * qx, yy = qy * qy, zz = qz * qz;
  const xy = qx * qy, xz = qx * qz, yz = qy * qz;
  const wx = qw * qx, wy = qw * qy, wz = qw * qz;
  const r00 = 1 - 2 * (yy + zz), r01 = 2 * (xy - wz), r02 = 2 * (xz + wy);
  const r10 = 2 * (xy + wz), r11 = 1 - 2 * (xx + zz), r12 = 2 * (yz - wx);
  const r20 = 2 * (xz - wy), r21 = 2 * (yz + wx), r22 = 1 - 2 * (xx + yy);

  let supportDown = cubeHeight * 0.5;
  let halfExtX = cubeSpan * 0.5;
  let halfExtZ = cubeSpan * 0.5;
  let minY = Infinity;
  let maxAbsX = 0;
  let maxAbsZ = 0;
  for (let i = 0; i < hull.length; i += 3) {
    const vx = hull[i];
    const vy = hull[i + 1];
    const vz = hull[i + 2];
    const px = r00 * vx + r01 * vy + r02 * vz;
    const py = r10 * vx + r11 * vy + r12 * vz;
    const pz = r20 * vx + r21 * vy + r22 * vz;
    if (py < minY) minY = py;
    const ax = Math.abs(px);
    const az = Math.abs(pz);
    if (ax > maxAbsX) maxAbsX = ax;
    if (az > maxAbsZ) maxAbsZ = az;
  }
  if (Number.isFinite(minY)) supportDown = -minY;
  if (maxAbsX > 0) halfExtX = maxAbsX;
  if (maxAbsZ > 0) halfExtZ = maxAbsZ;
  return { supportDown, halfExtX, halfExtZ };
}

function obbPairOverlap(poseA, halfX, halfY, halfZ, poseB, margin = 0.002) {
  const ax = poseA.qx, ay = poseA.qy, az = poseA.qz, aw = poseA.qw;
  const bx = poseB.qx, by = poseB.qy, bz = poseB.qz, bw = poseB.qw;
  const a00 = 1 - 2 * (ay * ay + az * az), a01 = 2 * (ax * ay - aw * az), a02 = 2 * (ax * az + aw * ay);
  const a10 = 2 * (ax * ay + aw * az), a11 = 1 - 2 * (ax * ax + az * az), a12 = 2 * (ay * az - aw * ax);
  const a20 = 2 * (ax * az - aw * ay), a21 = 2 * (ay * az + aw * ax), a22 = 1 - 2 * (ax * ax + ay * ay);
  const b00 = 1 - 2 * (by * by + bz * bz), b01 = 2 * (bx * by - bw * bz), b02 = 2 * (bx * bz + bw * by);
  const b10 = 2 * (bx * by + bw * bz), b11 = 1 - 2 * (bx * bx + bz * bz), b12 = 2 * (by * bz - bw * bx);
  const b20 = 2 * (bx * bz - bw * by), b21 = 2 * (by * bz + bw * bx), b22 = 1 - 2 * (bx * bx + by * by);

  const axesA = [[a00, a10, a20], [a01, a11, a21], [a02, a12, a22]];
  const axesB = [[b00, b10, b20], [b01, b11, b21], [b02, b12, b22]];
  const dx = poseB.x - poseA.x;
  const dy = poseB.y - poseA.y;
  const dz = poseB.z - poseA.z;

  const overlapOn = (ux, uy, uz) => {
    const len = Math.hypot(ux, uy, uz);
    if (len < 1e-6) return true;
    const inv = 1 / len;
    const nx = ux * inv, ny = uy * inv, nz = uz * inv;
    const dist = Math.abs(dx * nx + dy * ny + dz * nz);
    const rA = halfX * Math.abs(axesA[0][0] * nx + axesA[0][1] * ny + axesA[0][2] * nz)
      + halfY * Math.abs(axesA[1][0] * nx + axesA[1][1] * ny + axesA[1][2] * nz)
      + halfZ * Math.abs(axesA[2][0] * nx + axesA[2][1] * ny + axesA[2][2] * nz);
    const rB = halfX * Math.abs(axesB[0][0] * nx + axesB[0][1] * ny + axesB[0][2] * nz)
      + halfY * Math.abs(axesB[1][0] * nx + axesB[1][1] * ny + axesB[1][2] * nz)
      + halfZ * Math.abs(axesB[2][0] * nx + axesB[2][1] * ny + axesB[2][2] * nz);
    return dist < (rA + rB + margin);
  };

  for (let i = 0; i < 3; i++) if (!overlapOn(axesA[i][0], axesA[i][1], axesA[i][2])) return false;
  for (let j = 0; j < 3; j++) if (!overlapOn(axesB[j][0], axesB[j][1], axesB[j][2])) return false;
  for (let i = 0; i < 3; i++) {
    const u = axesA[i];
    for (let j = 0; j < 3; j++) {
      const v = axesB[j];
      if (!overlapOn(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])) {
        return false;
      }
    }
  }
  return true;
}

export function createTumblePlan(opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const spec = computeTray3DGridSpec(gridSize);
  const durationMs = Number.isFinite(opts.durationMs) && opts.durationMs > 0
    ? opts.durationMs
    : TUMBLE_3D_DURATION_MS;
  const seed = normalizeSeed(opts.seed ?? 1);
  const rng = createRng(deriveSeed(seed, 'tumble3d', gridSize));
  const veinSet = new Set(opts.ruleset === 'classic' ? [] : (opts.veinIndices || []));
  const count = gridSize * gridSize;
  const maxDiag = (gridSize - 1) * 2;
  const halfInner = spec.innerSpan * 0.5;
  const wallLimit = halfInner - spec.cubeSpan * 0.52;
  const maxScatter = spec.cellSpan * TUMBLE_CONSTRAINTS.maxScatterRatio;
  const topMargin = Number.isFinite(opts.topFrustumMargin)
    ? opts.topFrustumMargin
    : TUMBLE_CONSTRAINTS.topFrustumMargin;
  const cam = opts.camera || null;
  if (cam && typeof cam.updateMatrixWorld === 'function') cam.updateMatrixWorld(true);

  const maxOrientedHalf = Math.hypot(spec.cubeSpan, spec.cubeHeight) * 0.54;
  const cubes = new Array(count);
  const maxClearCaps = new Float32Array(count);
  const minClearFloors = new Float32Array(count);
  const rawLandings = [];
  const rawBounce2 = [];

  for (let i = 0; i < count; i++) {
    const cell = spec.cells[i];
    const diagFrac = maxDiag > 0 ? (cell.r + cell.c) / maxDiag : 0;
    const rowFrac = cell.r / Math.max(1, gridSize - 1);
    const parity = (cell.r + cell.c) & 1;
    const isVein = veinSet.has(i);

    // Odd-parity cubes launch first into a higher, longer canopy arc while even-parity cubes hop cleanly underneath
    // (strictly nested flight window -> adjacent vertical parabolas never cross on ascent or descent).
    const startMs = Math.round((parity ? 16 : 96) + diagFrac * 24 + rng.float(0, 8) + (isVein ? 5 : 0));
    const flightDurMs = Math.round((parity ? 388 : 258) + rng.float(0, 20));
    const bounce1AtMs = startMs + flightDurMs;
    const bounce1DurMs = Math.round(130 + rng.float(0, 28));
    const bounce2AtMs = bounce1AtMs + bounce1DurMs;
    const rawBounce2DurMs = Math.round(76 + rng.float(0, 20));
    const settleAtMs = Math.min(durationMs, bounce2AtMs + rawBounce2DurMs);
    const bounce2DurMs = Math.max(1, settleAtMs - bounce2AtMs);

    // Pocket-safe launch (t <= startMs) sits flush at (targetX, targetZ); horizontal scatter occurs only above dividers
    const launchX = cell.x;
    const launchZ = cell.z;
    const midX = clamp(cell.x + rng.float(-maxScatter * 0.55, maxScatter * 0.55), -wallLimit, wallLimit);
    const midZ = clamp(cell.z + rng.float(-maxScatter * 0.55, maxScatter * 0.55), -wallLimit, wallLimit);

    const safeCapY = computeCameraSafeApexY(cell, spec, maxScatter, cam, topMargin);
    const maxClearY = Math.max(0.44, safeCapY - spec.floorY - maxOrientedHalf);
    maxClearCaps[i] = maxClearY;
    minClearFloors[i] = 0.27 + rng.float(0, 0.02);

    const desiredClear = parity
      ? 1.08 + rowFrac * 0.14 + rng.float(0, 0.10) + (isVein ? 0.04 : 0)
      : 0.36 + rowFrac * 0.08 + rng.float(0, 0.05) + (isVein ? 0.02 : 0);
    const flightApexClear = Math.min(maxClearY, desiredClear);
    const peakY = Math.min(safeCapY, spec.floorY + maxOrientedHalf + flightApexClear);
    const bounce1Clear = 0.17 + rng.float(0, 0.06);
    const bounce2Clear = 0.045 + rng.float(0, 0.022);
    const bounce1PeakY = spec.restCenterY + bounce1Clear;
    const bounce2PeakY = spec.restCenterY + bounce2Clear;

    // Orthogonal checkerboard tumble axes: even-parity cubes pitch (X) while odd-parity neighbors roll (Z),
    // keeping adjacent combined horizontal envelopes strictly < cellSpan on both 4x4 and 5x5 while showing sibling faces.
    const spinTurns = (rng.randInt(2) === 0 ? 1 : -1) * (1 + rng.randInt(2));
    const spinTurnsX = parity === 0 ? spinTurns : 0;
    const spinTurnsY = 0;
    const spinTurnsZ = parity === 1 ? spinTurns : 0;
    const spinRadX = spinTurnsX * Math.PI * 2;
    const spinRadY = spinTurnsY * Math.PI * 2;
    const spinRadZ = spinTurnsZ * Math.PI * 2;
    const { spinKeys, spinEndSign } = buildTumbleSpinKeyframes(spinRadX, spinRadY, spinRadZ);
    const rockDirX = rng.randInt(2) === 0 ? 1 : -1;
    const rockDirZ = rng.randInt(2) === 0 ? 1 : -1;

    cubes[i] = {
      idx: i,
      gridSize,
      targetX: cell.x,
      targetZ: cell.z,
      restY: spec.restCenterY,
      floorY: spec.floorY,
      cubeSpan: spec.cubeSpan,
      cubeHeight: spec.cubeHeight,
      cellSpan: spec.cellSpan,
      dividerHeight: spec.dividerHeight,
      wallHeight: spec.wallHeight,
      halfInner,
      wallLimit,
      maxScatter,
      startMs,
      landMs: bounce1AtMs, // exact first-contact timestamp
      seatMs: settleAtMs,  // exact final pocket-seat timestamp (collar & side-frost swap)
      bounce1AtMs,
      bounce2AtMs,
      settleAtMs,
      flightDurMs,
      bounce1DurMs,
      bounce2DurMs,
      launchX,
      launchZ,
      midX,
      midZ,
      flightApexClear,
      bounce1Clear,
      bounce2Clear,
      peakY,
      bounce1PeakY,
      bounce2PeakY,
      spinRadX,
      spinRadY,
      spinRadZ,
      spinKeys,
      spinEndSign,
      rockDirX,
      rockDirZ,
      initPitch: 0,
      initYaw: 0,
      initRoll: 0,
    };
  }

  // Deterministic pairwise 3D OBB SAT + airborne clearance relaxation (W6-S4-07 & W3-S5-03)
  const minSep = spec.cubeSpan * TUMBLE_CONSTRAINTS.minPairwiseClearanceRatio;
  const minSepSq = minSep * minSep;
  const halfX = spec.cubeSpan * 0.5;
  const halfY = spec.cubeHeight * 0.5;
  const sampleTimes = [];
  for (let t = 30; t <= 600; t += 10) sampleTimes.push(t);

  for (let iter = 0; iter < 36; iter++) {
    let anyAdjusted = false;
    const damp = iter < 16 ? 1 : 0.5;
    for (let s = 0; s < sampleTimes.length; s++) {
      const t = sampleTimes[s];
      const poses = new Array(count);
      for (let i = 0; i < count; i++) poses[i] = evaluateTumbleCube(cubes[i], t, 0);

      for (let i = 0; i < count; i++) {
        const ci = cubes[i];
        const pi = poses[i];
        const iAir = t > ci.startMs && t < ci.bounce1AtMs;
        for (let j = i + 1; j < count; j++) {
          const cj = cubes[j];
          const pj = poses[j];
          const jAir = t > cj.startMs && t < cj.bounce1AtMs;
          if (!iAir && !jAir) continue;

          const dx = pj.x - pi.x;
          const dy = pj.y - pi.y;
          const dz = pj.z - pi.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          const bothHigh = pi.y > ci.restY + 0.22 && pj.y > cj.restY + 0.22;
          const needAirSep = bothHigh && dSq < minSepSq;
          const obbHit = dSq < (spec.cubeSpan * 2.2) * (spec.cubeSpan * 2.2)
            && obbPairOverlap(pi, halfX, halfY, halfX, pj, 0.004);
          if (!needAirSep && !obbHit) continue;

          anyAdjusted = true;
          const dist = Math.sqrt(dSq) || 1e-4;
          const push = Math.max(0.032, (minSep - dist) * 0.6) * damp;

          // Push airborne horizontal midpoints apart within <= +/-0.16 * cellSpan
          const hLen = Math.hypot(dx, dz);
          if (hLen > 1e-4) {
            const nx = (dx / hLen) * push * 0.65;
            const nz = (dz / hLen) * push * 0.65;
            ci.midX = clamp(ci.midX - nx, Math.max(-wallLimit, ci.targetX - maxScatter), Math.min(wallLimit, ci.targetX + maxScatter));
            ci.midZ = clamp(ci.midZ - nz, Math.max(-wallLimit, ci.targetZ - maxScatter), Math.min(wallLimit, ci.targetZ + maxScatter));
            cj.midX = clamp(cj.midX + nx, Math.max(-wallLimit, cj.targetX - maxScatter), Math.min(wallLimit, cj.targetX + maxScatter));
            cj.midZ = clamp(cj.midZ + nz, Math.max(-wallLimit, cj.targetZ - maxScatter), Math.min(wallLimit, cj.targetZ + maxScatter));
          }

          // Separate vertical flight arcs (lifting higher cube first within camera top-frustum cap)
          const yPush = Math.max(0.045, push * 0.85);
          const lowIdx = ci.flightApexClear <= cj.flightApexClear ? i : j;
          const highIdx = lowIdx === i ? j : i;
          const cLow = cubes[lowIdx];
          const cHigh = cubes[highIdx];
          const nextHigh = Math.min(maxClearCaps[highIdx], cHigh.flightApexClear + yPush);
          const rem = yPush - (nextHigh - cHigh.flightApexClear);
          cHigh.flightApexClear = nextHigh;
          cHigh.peakY = Math.min(maxClearCaps[highIdx] + spec.floorY + maxOrientedHalf, spec.floorY + maxOrientedHalf + cHigh.flightApexClear);
          if (rem > 0.005) {
            cLow.flightApexClear = Math.max(minClearFloors[lowIdx], cLow.flightApexClear - rem * 0.75);
            cLow.peakY = Math.min(maxClearCaps[lowIdx] + spec.floorY + maxOrientedHalf, spec.floorY + maxOrientedHalf + cLow.flightApexClear);
            if (obbHit && cLow.flightDurMs > 200) {
              const midT = (cLow.startMs + cLow.bounce1AtMs) * 0.5;
              if (t < midT) {
                cLow.startMs += 4;
                cLow.flightDurMs -= 4;
              } else {
                cLow.flightDurMs -= 4;
                cLow.bounce1AtMs = cLow.startMs + cLow.flightDurMs;
                cLow.landMs = cLow.bounce1AtMs;
                cLow.bounce2AtMs = cLow.bounce1AtMs + cLow.bounce1DurMs;
                cLow.settleAtMs = Math.min(durationMs, cLow.bounce2AtMs + cLow.bounce2DurMs);
                cLow.bounce2DurMs = Math.max(1, cLow.settleAtMs - cLow.bounce2AtMs);
                cLow.seatMs = cLow.settleAtMs;
              }
            }
          }
        }
      }
    }
    if (!anyAdjusted) break;
  }

  const maxApex = Math.max(0.5, ...cubes.map((c) => c.flightApexClear || 0.5));
  const contactInputs = cubes.map((c, idx) => {
    const row = Math.floor(idx / gridSize);
    const col = idx % gridSize;
    const energy = clamp(0.56 + (c.flightApexClear / maxApex) * 0.40, 0.52, 0.98);
    const reboundEnergy = clamp(0.24 + (c.bounce1Clear / 0.25) * 0.24, 0.22, 0.50);
    return {
      cellIndex: idx,
      row,
      col,
      primaryMs: c.bounce1AtMs,
      reboundMs: c.bounce2AtMs,
      settleMs: c.settleAtMs,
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

  return {
    gridSize,
    seed,
    durationMs,
    veilLiftDurationMs: VEIL_LIFT_DURATION_MS,
    maxScatter,
    minClearance: minSep,
    cubes,
    primaryContacts: contacts.primaryContacts,
    reboundContacts: contacts.reboundContacts,
    firstContactMs: contacts.firstContactMs,
    lastFirstContactMs: contacts.lastFirstContactMs,
    earliestReboundMs: contacts.earliestReboundMs,
    latestReboundMs: contacts.latestReboundMs,
    landingTimestampsMs: contacts.landingTimestampsMs,
    bounce2TimestampsMs: contacts.bounce2TimestampsMs,
  };
}

// Precompute continuous signed quaternion keyframes strictly short of a half-turn apart (<= 60 deg)
// with consistent hemisphere (signed dot >= cos(30 deg) ~= 0.866) along the full multi-turn spin (W4-S1-01).
function buildTumbleSpinKeyframes(spinRadX = 0, spinRadY = 0, spinRadZ = 0) {
  const totalRad = Math.hypot(spinRadX, spinRadY, spinRadZ);
  if (totalRad < 1e-6) {
    const id = Object.freeze({ t: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    return {
      spinKeys: Object.freeze([id, Object.freeze({ t: 1, qx: 0, qy: 0, qz: 0, qw: 1 })]),
      spinEndSign: 1,
    };
  }
  const ax = spinRadX / totalRad;
  const ay = spinRadY / totalRad;
  const az = spinRadZ / totalRad;
  const steps = Math.max(6, Math.ceil(totalRad / (Math.PI / 3))); // <= 60 deg per segment (< 180 deg)
  const keys = new Array(steps + 1);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const half = 0.5 * totalRad * t;
    const s = Math.sin(half);
    const c = Math.cos(half);
    let qx = ax * s;
    let qy = ay * s;
    let qz = az * s;
    let qw = c;
    if (k > 0) {
      const prev = keys[k - 1];
      const dot = prev.qx * qx + prev.qy * qy + prev.qz * qz + prev.qw * qw;
      if (dot < 0) {
        qx = -qx; qy = -qy; qz = -qz; qw = -qw;
      }
    }
    keys[k] = Object.freeze({ t, qx, qy, qz, qw });
  }
  const last = keys[steps];
  const spinEndSign = last.qw < 0 ? -1 : 1;
  return { spinKeys: Object.freeze(keys), spinEndSign };
}

function sampleSpinKeyframes(keys, p, outQ) {
  const n = keys.length - 1;
  if (n <= 0) {
    outQ.set(0, 0, 0, 1);
    return outQ;
  }
  const u = clamp01(p);
  const scaled = u * n;
  const idx = Math.min(n - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const a = keys[idx];
  const b = keys[idx + 1];
  // Adjacent keys are pre-aligned (< 60 deg, dot >= 0.866 > 0): analytical unit SLERP with zero sign flip
  const dot = clamp(a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw, -1, 1);
  if (dot > 0.999995) {
    const x = a.qx + (b.qx - a.qx) * localT;
    const y = a.qy + (b.qy - a.qy) * localT;
    const z = a.qz + (b.qz - a.qz) * localT;
    const w = a.qw + (b.qw - a.qw) * localT;
    const inv = 1 / (Math.hypot(x, y, z, w) || 1);
    outQ.set(x * inv, y * inv, z * inv, w * inv);
    return outQ;
  }
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const w0 = Math.sin((1 - localT) * theta) / sinTheta;
  const w1 = Math.sin(localT * theta) / sinTheta;
  outQ.set(
    a.qx * w0 + b.qx * w1,
    a.qy * w0 + b.qy * w1,
    a.qz * w0 + b.qz * w1,
    a.qw * w0 + b.qw * w1,
  );
  return outQ;
}

const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpQSpin = new THREE.Quaternion();
const _tmpQTarget = new THREE.Quaternion();
const _tmpQOut = new THREE.Quaternion();

export function evaluateTumbleCube(item, elapsedMs, targetAngleDeg = 0) {
  const targetQ = _tmpQTarget.copy(computeTargetCubeQuaternion(targetAngleDeg));
  const endSign = item.spinEndSign === -1 ? -1 : 1;
  const floorY = Number.isFinite(item.floorY) ? item.floorY : TRAY_3D_METRICS.floorY;
  const cubeSpan = Number.isFinite(item.cubeSpan) ? item.cubeSpan : 0.905;
  const cubeHeight = Number.isFinite(item.cubeHeight) ? item.cubeHeight : 0.56;
  const dividerHeight = Number.isFinite(item.dividerHeight) ? item.dividerHeight : TRAY_3D_METRICS.dividerHeight;
  const wallHeight = Number.isFinite(item.wallHeight) ? item.wallHeight : TRAY_3D_METRICS.wallHeight;
  const halfInner = Number.isFinite(item.halfInner) ? item.halfInner : TRAY_3D_METRICS.innerSpan * 0.5;

  if (elapsedMs <= item.startMs) {
    // Pocket-seated launch pose beneath lifting shaker lid (C0 continuous with u=0 of flight, 0 floor/divider penetration)
    return {
      x: item.targetX,
      y: item.restY,
      z: item.targetZ,
      qx: targetQ.x,
      qy: targetQ.y,
      qz: targetQ.z,
      qw: targetQ.w,
      bevelScaleX: 1,
      bevelScaleY: 1,
      cheekGlint: 0,
      landed: false,
      settled: false,
      bounceCount: 0,
      clearHeight: 0,
    };
  }

  if (elapsedMs >= item.settleAtMs) {
    return {
      x: item.targetX,
      y: item.restY,
      z: item.targetZ,
      qx: targetQ.x * endSign,
      qy: targetQ.y * endSign,
      qz: targetQ.z * endSign,
      qw: targetQ.w * endSign,
      bevelScaleX: 1,
      bevelScaleY: 1,
      cheekGlint: 0,
      landed: true,
      settled: true,
      bounceCount: 2,
      clearHeight: 0,
    };
  }

  let x = item.targetX;
  let z = item.targetZ;
  let clearHeight = 0;
  let bounceCount = 0;
  let bevelComp = 0;
  let cheekGlint = 0;

  if (elapsedMs < item.bounce1AtMs) {
    // Airborne parabolic launch with oriented-hull floor support & precomputed hemisphere-consistent quaternion spin
    const u = clamp01((elapsedMs - item.startMs) / Math.max(1, item.flightDurMs));
    const arc = 4 * u * (1 - u);
    const apexClear = Number.isFinite(item.flightApexClear)
      ? item.flightApexClear
      : Math.max(0.45, item.peakY - item.restY);
    clearHeight = apexClear * arc;

    // Spin & scatter only while lowest vertex clears the pocket dividers (minVertexY > floorY + dividerHeight)
    const divRatio = clamp01((dividerHeight + 0.015) / Math.max(0.25, apexClear));
    const uClear = 0.5 * (1 - Math.sqrt(Math.max(0, 1 - divRatio)));
    const uSpinStart = Math.min(0.45, Math.max(0.08, uClear + 0.02));
    const uSpinEnd = 1 - uSpinStart;

    if (u > uSpinStart && u < uSpinEnd) {
      const s = (u - uSpinStart) / Math.max(1e-4, uSpinEnd - uSpinStart);
      const p = s * s * (3 - 2 * s); // C1 Hermite 0 -> 1 with zero end slopes
      if (Array.isArray(item.spinKeys) && item.spinKeys.length >= 2) {
        sampleSpinKeyframes(item.spinKeys, p, _tmpQSpin);
      } else {
        _tmpEuler.set(item.spinRadX * p, item.spinRadY * p, item.spinRadZ * p, 'YXZ');
        _tmpQSpin.setFromEuler(_tmpEuler);
      }
      _tmpQOut.copy(_tmpQSpin).multiply(targetQ);

      const hBell = Math.sin(Math.PI * s);
      x = item.targetX + (item.midX - item.targetX) * hBell;
      z = item.targetZ + (item.midZ - item.targetZ) * hBell;
    } else if (u >= uSpinEnd) {
      _tmpQOut.set(targetQ.x * endSign, targetQ.y * endSign, targetQ.z * endSign, targetQ.w * endSign);
    } else {
      _tmpQOut.copy(targetQ);
    }
  } else if (elapsedMs < item.bounce2AtMs) {
    // First diminishing pocket hop with pocket-safe micro-rock (<= 2.06 deg) & contact-bound bevel compression (<= 2.8%, 33ms)
    bounceCount = 1;
    const localB1 = elapsedMs - item.bounce1AtMs;
    const u = clamp01(localB1 / Math.max(1, item.bounce1DurMs));
    const b1Clear = Number.isFinite(item.bounce1Clear) ? item.bounce1Clear : Math.max(0.14, item.bounce1PeakY - item.restY);
    clearHeight = b1Clear * 4 * u * (1 - u);
    const rock = Math.sin(Math.PI * u) * 0.036; // <= 2.06 deg fits strictly inside 5x5 pocket gap
    _tmpEuler.set((item.rockDirX || 1) * rock, 0, (item.rockDirZ || 1) * rock * 0.7, 'YXZ');
    _tmpQSpin.setFromEuler(_tmpEuler);
    _tmpQOut.copy(_tmpQSpin).multiply(targetQ);
    if (endSign < 0) _tmpQOut.set(-_tmpQOut.x, -_tmpQOut.y, -_tmpQOut.z, -_tmpQOut.w);
    if (localB1 < 33) bevelComp = Math.sin((localB1 / 33) * Math.PI) * 0.028;
    if (localB1 < 90) cheekGlint = Math.sin((localB1 / 90) * Math.PI);
  } else {
    // Second diminishing micro-chatter hop locking cleanly onto exact pocket & target orientation
    bounceCount = 2;
    const localB2 = elapsedMs - item.bounce2AtMs;
    const u = clamp01(localB2 / Math.max(1, item.bounce2DurMs));
    const b2Clear = Number.isFinite(item.bounce2Clear) ? item.bounce2Clear : Math.max(0.04, item.bounce2PeakY - item.restY);
    clearHeight = b2Clear * 4 * u * (1 - u);
    const rock = Math.sin(Math.PI * u) * 0.015; // <= 0.86 deg damped counter-rock
    _tmpEuler.set(-(item.rockDirX || 1) * rock, 0, -(item.rockDirZ || 1) * rock * 0.6, 'YXZ');
    _tmpQSpin.setFromEuler(_tmpEuler);
    _tmpQOut.copy(_tmpQSpin).multiply(targetQ);
    if (endSign < 0) _tmpQOut.set(-_tmpQOut.x, -_tmpQOut.y, -_tmpQOut.z, -_tmpQOut.w);
    if (localB2 < 24) bevelComp = Math.sin((localB2 / 24) * Math.PI) * 0.012;
    if (localB2 < 60) cheekGlint = Math.sin((localB2 / 60) * Math.PI) * 0.5;
  }

  const bounds = computeOrientedCubeBounds(_tmpQOut.x, _tmpQOut.y, _tmpQOut.z, _tmpQOut.w, cubeSpan, cubeHeight);
  // Clamp horizontally whenever lowest vertex is below the outer cedar rail top
  if (clearHeight < wallHeight) {
    const railMaxX = Math.max(0, halfInner - bounds.halfExtX - 0.002);
    const railMaxZ = Math.max(0, halfInner - bounds.halfExtZ - 0.002);
    x = clamp(x, -railMaxX, railMaxX);
    z = clamp(z, -railMaxZ, railMaxZ);
  } else {
    x = clamp(x, -item.wallLimit, item.wallLimit);
    z = clamp(z, -item.wallLimit, item.wallLimit);
  }

  const y = floorY + bounds.supportDown + clearHeight;
  return {
    x,
    y,
    z,
    qx: _tmpQOut.x,
    qy: _tmpQOut.y,
    qz: _tmpQOut.z,
    qw: _tmpQOut.w,
    bevelScaleX: 1 + bevelComp,
    bevelScaleY: 1 - bevelComp,
    cheekGlint,
    landed: bounceCount >= 1,
    settled: false,
    bounceCount,
    clearHeight,
  };
}

// ── 4. Procedural PBR Canvas Textures (Cedar, Matte Brass, Clear Quartz Faces) ─
function makeCanvas(doc, w, h) {
  const c = doc.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ── 4B. WebGL GPU VRAM Telemetry Helpers (W6-S6-03 / OQ-WF6-09) ─────────────
const THREE_FLOAT_TYPE = 1015;
const THREE_HALF_FLOAT_TYPE = 1016;

export function estimateTextureGpuBytes(tex) {
  if (!tex || !tex.image) return 0;
  const img = tex.image;
  const w = Math.max(0, Math.round(Number(img.naturalWidth || img.width) || 0));
  const h = Math.max(0, Math.round(Number(img.naturalHeight || img.height) || 0));
  if (w <= 0 || h <= 0) return 0;
  const bpp = tex.type === THREE_FLOAT_TYPE
    ? 16
    : tex.type === THREE_HALF_FLOAT_TYPE
      ? 8
      : 4;
  const mipMul = tex.generateMipmaps === false ? 1 : (4 / 3);
  return Math.round(w * h * bpp * mipMul);
}

export function estimateWebglGpuVram({
  textures = [],
  atlasTextures = [],
  shadowMapSize = 0,
  shadowColorFormat = 'R8',
  shadowColorBpp = null,
  shadowDepthBits = 24,
  drawingWidth = 0,
  drawingHeight = 0,
  transmissionScale = 0,
  transmissionSamples = 4,
  transmissionHalfFloat = true,
} = {}) {
  const seenTex = new Set();
  const seenImages = new Set();
  const trackUniqueTex = (t) => {
    if (!t || seenTex.has(t)) return false;
    seenTex.add(t);
    const img = t.image;
    if (img && typeof img === 'object') {
      if (seenImages.has(img)) return false;
      seenImages.add(img);
    }
    return true;
  };

  let atlasGpuVramBytes = 0;
  let trackedAtlasCount = 0;
  for (const t of atlasTextures) {
    if (!trackUniqueTex(t)) continue;
    trackedAtlasCount++;
    atlasGpuVramBytes += estimateTextureGpuBytes(t);
  }
  let pbrTextureVramBytes = 0;
  let trackedPbrCount = 0;
  for (const t of textures) {
    if (!trackUniqueTex(t)) continue;
    trackedPbrCount++;
    pbrTextureVramBytes += estimateTextureGpuBytes(t);
  }

  const sm = Math.max(0, Math.round(Number(shadowMapSize) || 0));
  const depthBitsNum = Number(shadowDepthBits);
  if (sm > 0 && (!Number.isFinite(depthBitsNum) || depthBitsNum <= 0)) {
    throw new Error('W3-P-N02: active shadow map must include non-zero depth attachment (shadowDepthBits > 0)');
  }
  const colorFmtNorm = typeof shadowColorFormat === 'string' ? shadowColorFormat.toUpperCase() : 'R8';
  const resolvedShadowColorBpp = Number.isFinite(Number(shadowColorBpp)) && shadowColorBpp !== null
    ? Math.max(0, Number(shadowColorBpp))
    : (colorFmtNorm === 'RGBA8' ? 4 : colorFmtNorm === 'RG8' ? 2 : colorFmtNorm === 'NONE' ? 0 : 1);
  const resolvedShadowDepthBpp = sm > 0 ? Math.max(2, depthBitsNum / 8) : 0;
  const shadowMapColorVramBytes = sm > 0 ? Math.round(sm * sm * resolvedShadowColorBpp) : 0;
  const shadowMapDepthVramBytes = sm > 0 ? Math.round(sm * sm * resolvedShadowDepthBpp) : 0;
  const shadowMapVramBytes = shadowMapColorVramBytes + shadowMapDepthVramBytes;

  const dw = Math.max(0, Math.round(Number(drawingWidth) || 0));
  const dh = Math.max(0, Math.round(Number(drawingHeight) || 0));
  // Backbuffer RGBA8 (4B) + Depth24/Stencil8 (4B) + MSAA resolve working attachment (4B) = 12 B/px
  const backbufferColorBytes = dw > 0 && dh > 0 ? dw * dh * 4 : 0;
  const backbufferDepthStencilBytes = dw > 0 && dh > 0 ? dw * dh * 4 : 0;
  const backbufferMsaaResolveBytes = dw > 0 && dh > 0 ? dw * dh * 4 : 0;
  const renderbufferVramBytes = backbufferColorBytes + backbufferDepthStencilBytes + backbufferMsaaResolveBytes;

  // Three.js WebGLRenderer transmissionRenderTarget (three.module.js:18053-18064, 13122-13157):
  // mipped RGBA16F resolve texture (8 B/px * 4/3) + samples * (color renderbuffer + D24S8 depth renderbuffer).
  const tScale = Math.max(0, Number(transmissionScale) || 0);
  const tSamples = Math.max(0, Math.round(Number(transmissionSamples) ?? 4));
  const tColorBpp = transmissionHalfFloat === false ? 4 : 8;
  const tw = tScale > 0 && dw > 0 ? Math.max(1, Math.floor(dw * tScale)) : 0;
  const th = tScale > 0 && dh > 0 ? Math.max(1, Math.floor(dh * tScale)) : 0;
  const transmissionResolveVramBytes = tw > 0 && th > 0 ? Math.round(tw * th * tColorBpp * (4 / 3)) : 0;
  const transmissionMsaaColorVramBytes = tw > 0 && th > 0 && tSamples > 0 ? tw * th * tColorBpp * tSamples : 0;
  const transmissionMsaaDepthVramBytes = tw > 0 && th > 0 && tSamples > 0 ? tw * th * 4 * tSamples : 0;
  const transmissionVramBytes =
    transmissionResolveVramBytes + transmissionMsaaColorVramBytes + transmissionMsaaDepthVramBytes;

  const attachments = [];
  if (dw > 0 && dh > 0) {
    attachments.push(
      { name: 'backbuffer_color', width: dw, height: dh, format: 'RGBA8', samples: 1, mips: false, bytes: backbufferColorBytes },
      { name: 'backbuffer_depth_stencil', width: dw, height: dh, format: 'DEPTH24_STENCIL8', samples: 1, mips: false, bytes: backbufferDepthStencilBytes },
      { name: 'backbuffer_msaa_resolve', width: dw, height: dh, format: 'RGBA8_RESOLVE', samples: 1, mips: false, bytes: backbufferMsaaResolveBytes },
    );
  }
  if (sm > 0) {
    attachments.push(
      { name: 'shadow_color', width: sm, height: sm, format: colorFmtNorm, samples: 1, mips: false, bytes: shadowMapColorVramBytes },
      { name: 'shadow_depth', width: sm, height: sm, format: `DEPTH_COMPONENT${Math.round(depthBitsNum)}`, samples: 1, mips: false, bytes: shadowMapDepthVramBytes },
    );
  }
  if (tw > 0 && th > 0) {
    const tFmt = transmissionHalfFloat === false ? 'RGBA8' : 'RGBA16F';
    attachments.push(
      { name: 'transmission_resolve', width: tw, height: th, format: tFmt, samples: 1, mips: true, bytes: transmissionResolveVramBytes },
    );
    if (tSamples > 0) {
      attachments.push(
        { name: 'transmission_msaa_color', width: tw, height: th, format: tFmt, samples: tSamples, mips: false, bytes: transmissionMsaaColorVramBytes },
        { name: 'transmission_msaa_depth', width: tw, height: th, format: 'DEPTH24_STENCIL8', samples: tSamples, mips: false, bytes: transmissionMsaaDepthVramBytes },
      );
    }
  }
  if (atlasGpuVramBytes > 0) {
    attachments.push({ name: 'glyph_atlases', count: trackedAtlasCount, format: 'RGBA8', samples: 1, mips: true, bytes: atlasGpuVramBytes });
  }
  if (pbrTextureVramBytes > 0) {
    attachments.push({ name: 'pbr_and_env_textures', count: trackedPbrCount, format: 'MIXED_RGBA8_RGBA16F', samples: 1, mips: true, bytes: pbrTextureVramBytes });
  }

  return {
    atlasGpuVramBytes,
    pbrTextureVramBytes,
    shadowMapColorFormat: sm > 0 ? colorFmtNorm : 'NONE',
    shadowMapColorVramBytes,
    shadowMapDepthVramBytes,
    shadowMapVramBytes,
    renderbufferVramBytes,
    transmissionResolveVramBytes,
    transmissionMsaaColorVramBytes,
    transmissionMsaaDepthVramBytes,
    transmissionVramBytes,
    trackedTextureCount: trackedAtlasCount + trackedPbrCount,
    attachments,
    estimatedTotalGpuVramBytes:
      atlasGpuVramBytes + pbrTextureVramBytes + shadowMapVramBytes + renderbufferVramBytes + transmissionVramBytes,
  };
}

// W3-S4-08 / W3-S5-02: Shared area-aware backing-store & transmission solver.
// Scales background transmission cost first, then solves exact integer backing dimensions so
// BOTH estimatedTotalGpuVramBytes (<= 48/32 MiB) AND totalCanvasVramBytes (<= 8 MiB) hold
// before WebGL allocates or resizes any buffer, while preserving native CSS layout & hit boxes.
export function solveAreaAwareRenderScale({
  viewW = 360,
  viewH = 360,
  rawDpr = 1,
  tier = 'ultra',
  textures = [],
  atlasTextures = [],
  canvasAtlasVramBytes = 0,
  shadowMapSize = 0,
  shadowColorFormat = 'R8',
  shadowDepthBits = 24,
  hasTransmission = true,
  baseTransmissionScale = null,
  minTransmissionScale = 0.16,
  transmissionSamples = 4,
  transmissionHalfFloat = true,
  gpuBudgetBytes = null,
  canvasBudgetBytes = RENDER_BUDGETS.maxTotalCanvasVramBytes,
} = {}) {
  const normTier = tier === 'high' ? 'high' : 'ultra';
  const tierCfg = QUALITY_TIERS[normTier];
  const w = Math.max(120, Math.round(Number(viewW) || 360));
  const h = Math.max(120, Math.round(Number(viewH) || 360));
  const requestedDpr = Math.min(getEffectiveDpr(rawDpr), tierCfg.dprCap);
  const gpuCap = Number.isFinite(Number(gpuBudgetBytes)) && gpuBudgetBytes > 0
    ? Number(gpuBudgetBytes)
    : (normTier === 'high'
      ? RENDER_BUDGETS.maxGpuVramMobileHighBytes
      : RENDER_BUDGETS.maxGpuVramDesktopUltraBytes);
  const canvasCap = Number.isFinite(Number(canvasBudgetBytes)) && canvasBudgetBytes > 0
    ? Number(canvasBudgetBytes)
    : RENDER_BUDGETS.maxTotalCanvasVramBytes;
  const atlasCanvasBytes = Math.max(0, Math.round(Number(canvasAtlasVramBytes) || 0));
  const baseTScale = hasTransmission
    ? Math.max(minTransmissionScale, Number(baseTransmissionScale) || (normTier === 'ultra' ? 0.28 : 0.24))
    : 0;
  const minTScale = hasTransmission ? Math.min(baseTScale, Math.max(0.12, Number(minTransmissionScale) || 0.16)) : 0;

  const evalCandidate = (candDpr, candTScale) => {
    const dw = Math.max(1, Math.round(w * candDpr));
    const dh = Math.max(1, Math.round(h * candDpr));
    const vram = estimateWebglGpuVram({
      textures,
      atlasTextures,
      shadowMapSize,
      shadowColorFormat,
      shadowDepthBits,
      drawingWidth: dw,
      drawingHeight: dh,
      transmissionScale: candTScale,
      transmissionSamples,
      transmissionHalfFloat,
    });
    const canvasTotal = atlasCanvasBytes + dw * dh * 4;
    const fits = vram.estimatedTotalGpuVramBytes <= gpuCap && canvasTotal <= canvasCap;
    return {
      dpr: candDpr,
      requestedDpr,
      budgetCappedDpr: candDpr < requestedDpr - 1e-4,
      transmissionScale: candTScale,
      drawingWidth: dw,
      drawingHeight: dh,
      gpuBudgetBytes: gpuCap,
      gpuBudgetHeadroomBytes: gpuCap - vram.estimatedTotalGpuVramBytes,
      totalCanvasVramBytes: canvasTotal,
      vram,
      fits,
    };
  };

  // 1. Check native requestedDpr at full baseTransmissionScale first
  const nativeHit = evalCandidate(requestedDpr, baseTScale);
  if (nativeHit.fits) return nativeHit;

  // 2. Scale background transmission cost first before trimming backing DPR
  if (hasTransmission) {
    const steps = [0.24, 0.20, 0.18, minTScale].filter((s) => s < baseTScale - 1e-4 && s >= minTScale - 1e-4);
    for (let i = 0; i < steps.length; i++) {
      const hit = evalCandidate(requestedDpr, steps[i]);
      if (hit.fits) return hit;
    }
  }

  // 3. Analytical area-aware solve for backing DPR at minTScale, then exact integer verification
  const fixedVram = estimateWebglGpuVram({
    textures,
    atlasTextures,
    shadowMapSize,
    shadowColorFormat,
    shadowDepthBits,
    drawingWidth: 0,
    drawingHeight: 0,
    transmissionScale: 0,
    transmissionSamples,
    transmissionHalfFloat,
  });
  const fixedGpuBytes = fixedVram.estimatedTotalGpuVramBytes;
  const tColorBpp = transmissionHalfFloat === false ? 4 : 8;
  const tSamples = Math.max(0, Math.round(Number(transmissionSamples) ?? 4));
  const txPerDrawPx = minTScale > 0
    ? (minTScale * minTScale) * (tColorBpp * (4 / 3) + tSamples * (tColorBpp + 4))
    : 0;
  const gpuBpp = 12 + txPerDrawPx;
  const remGpu = Math.max(65536, gpuCap - fixedGpuBytes);
  const remCanvas = Math.max(65536, canvasCap - atlasCanvasBytes);
  const maxPixels = Math.min(remGpu / gpuBpp, remCanvas / 4);
  const rawSolvedDpr = Math.min(requestedDpr, Math.sqrt(Math.max(1, maxPixels) / Math.max(1, w * h)));
  let dpr = Math.max(0.25, Math.min(requestedDpr, Math.floor(rawSolvedDpr * 200) / 200));

  let res = evalCandidate(dpr, minTScale);
  let guard = 0;
  while (!res.fits && dpr > 0.25 && guard < 200) {
    dpr = Math.max(0.25, +(dpr - 0.005).toFixed(3));
    res = evalCandidate(dpr, minTScale);
    guard++;
  }
  return res;
}

function makeTexture(canvas, renderer, srgb = true, maxAnisoCap = 16) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
  t.anisotropy = Math.min(maxAnisoCap, maxAniso);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

// W6-S4-01: Direct THREE.Texture wrapper for Cycles-baked PBR WebP images (no intermediate 2D canvas!)
function makeImagePbrTexture(img, renderer, {
  srgb = true,
  repeatX = 1,
  repeatY = 1,
  clampEdge = false,
  anisoCap = 16,
} = {}) {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (!clampEdge && (repeatX !== 1 || repeatY !== 1)) {
    t.repeat.set(repeatX, repeatY);
  }
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
  t.anisotropy = Math.min(anisoCap, maxAniso);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.channel = 0;
  t.needsUpdate = true;
  return t;
}

// W6-S4-01: Radial vertex-colored lantern-pool-to-Ouachita-pine-shadow bench plane (harmonized with Title & #18271C HUD!)
function createHarmonizedBenchGeometry(w = 20, h = 14, segW = 24, segH = 18) {
  const geo = new THREE.PlaneGeometry(w, h, segW, segH);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    // PlaneGeometry is in XY before rotation.x = -PI/2 (y maps to -z in world)
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Elliptical distance centered on the sluice tray + flanking hero props
    const r = Math.hypot(x / 5.4, (y - 0.1) / 4.4);
    const t = clamp01((r - 0.52) / 0.92);
    const smoothT = t * t * (3 - 2 * t);
    // Warm sunlit walnut pool under tray -> deep Ouachita pine-canopy shadow (#18271C) around outer margins
    const cr = 1.00 * (1 - smoothT) + 0.30 * smoothT;
    const cg = 0.97 * (1 - smoothT) + 0.44 * smoothT;
    const cb = 0.92 * (1 - smoothT) + 0.34 * smoothT;
    colors[i * 3] = cr;
    colors[i * 3 + 1] = cg;
    colors[i * 3 + 2] = cb;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function buildCedarTableDiffuse(doc, renderer, artImg = null, anisoCap = 16) {
  const w = 1024;
  const h = 682;
  const c = makeCanvas(doc, w, h);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:table-cedar:v1');

  if (artImg && (artImg.naturalWidth || artImg.width) > 0) {
    g.drawImage(artImg, 0, 0, w, h);
  } else {
    // Rich weathered Arkansas cedar planks (L <= 25%, low contrast <= 1.35:1)
    const plankCount = 7;
    const plankH = h / plankCount;
    const tones = ['#31241B', '#2C2018', '#35271D', '#2E2219', '#33261C', '#2B1F17', '#32251B'];
    for (let p = 0; p < plankCount; p++) {
      const py = p * plankH;
      g.fillStyle = tones[p % tones.length];
      g.fillRect(0, py, w, plankH);
      g.fillStyle = '#1B130E';
      g.fillRect(0, py + plankH - 2, w, 2);
      g.fillStyle = 'rgba(130, 102, 74, 0.08)';
      g.fillRect(0, py + 1, w, 1.5);
    }
    for (let k = 0; k < 480; k++) {
      const gx = rng.float(0, w);
      const gy = rng.float(0, h);
      const gw = rng.float(40, 210);
      g.fillStyle = rng.next() < 0.62 ? 'rgba(20, 13, 8, 0.16)' : 'rgba(148, 118, 86, 0.06)';
      g.fillRect(gx, gy, gw, 1.5);
    }
  }

  // Subtle warm NW desk-lamp center glow + soft Ouachita pine-shadow vignette framing edges
  const lamp = g.createRadialGradient(w * 0.44, h * 0.44, h * 0.06, w * 0.5, h * 0.5, w * 0.58);
  lamp.addColorStop(0.0, 'rgba(255, 224, 172, 0.10)');
  lamp.addColorStop(0.45, 'rgba(255, 210, 150, 0.03)');
  lamp.addColorStop(0.78, 'rgba(18, 28, 20, 0.28)');
  lamp.addColorStop(1.0, 'rgba(14, 24, 17, 0.62)');
  g.fillStyle = lamp;
  g.fillRect(0, 0, w, h);

  const tex = makeTexture(c, renderer, true, anisoCap);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// W6-S4-05: Radial edge feather mask blending portrait/mobile 3D tabletop surround smoothly into #1F3324 Ouachita pine
function buildPortraitFeatherTex(doc, renderer) {
  const s = 64;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');
  if (g) {
    g.clearRect(0, 0, s, s);
    const half = s * 0.5;
    const grad = g.createRadialGradient(half, half, s * 0.24, half, half, s * 0.48);
    grad.addColorStop(0.0, 'rgba(31, 51, 36, 0.0)');
    grad.addColorStop(0.54, 'rgba(31, 51, 36, 0.0)');
    grad.addColorStop(0.82, 'rgba(31, 51, 36, 0.72)');
    grad.addColorStop(1.0, 'rgba(31, 51, 36, 1.0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  const tex = makeTexture(c, renderer, true, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function buildCedarRoughnessTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 256, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:cedar-rough:v2');
  // Smooth oiled matte cedar grain roughness mapped cleanly along square_lathe UVs
  g.fillStyle = 'rgb(192,192,192)';
  g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y++) {
    const wave = Math.sin(y * 0.24) * 9 + Math.sin(y * 0.57 + 0.9) * 5;
    const v = clamp(Math.round(192 + wave + rng.float(-4, 4)), 166, 224);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, y, 256, 1);
  }
  for (let k = 0; k < 280; k++) {
    const x = rng.float(0, 256);
    const y = rng.float(0, 128);
    const w = rng.float(22, 82);
    const v = Math.round(182 + rng.float(0, 32));
    g.fillStyle = `rgba(${v},${v},${v},0.28)`;
    g.fillRect(x, y, w, 1.25);
    if (x + w > 256) g.fillRect(x - 256, y, w, 1.25);
  }
  const tex = makeTexture(c, renderer, false, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function buildCedarBumpTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 256, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:cedar-bump:v1');
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y++) {
    const ridge = Math.sin(y * 0.28) * 14 + Math.sin(y * 0.71 + 0.6) * 8;
    const v = clamp(Math.round(128 + ridge), 92, 168);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, y, 256, 1);
  }
  // Fine horizontal cedar grain vessels & subtle chisel tool pores (wrapping cleanly across U)
  for (let k = 0; k < 380; k++) {
    const x = rng.float(0, 256);
    const y = rng.float(0, 128);
    const w = rng.float(14, 64);
    const dark = rng.next() < 0.65;
    g.fillStyle = dark ? 'rgba(68,68,68,0.34)' : 'rgba(196,196,196,0.22)';
    g.fillRect(x, y, w, 1);
    if (x + w > 256) g.fillRect(x - 256, y, w, 1);
  }
  const tex = makeTexture(c, renderer, false, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function buildCedarWallDiffuse(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 512, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:cedar-rail:v2');
  // Seamless along-rail Ouachita cedar grain matching square_lathe UVs (<= 1.35:1 local contrast)
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0.0, '#5A4533');
  gr.addColorStop(0.24, '#4B392B');
  gr.addColorStop(0.55, '#423225');
  gr.addColorStop(0.82, '#3A2C21');
  gr.addColorStop(1.0, '#31241B');
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 128);

  for (let y = 0; y < 128; y += 2) {
    const band = Math.sin(y * 0.21) * 0.5 + Math.sin(y * 0.59 + 0.7) * 0.5;
    g.fillStyle = band > 0
      ? `rgba(162, 134, 98, ${(0.045 + band * 0.055).toFixed(3)})`
      : `rgba(24, 16, 10, ${(0.07 - band * 0.075).toFixed(3)})`;
    g.fillRect(0, y, 512, 2);
  }
  for (let k = 0; k < 440; k++) {
    const x = rng.float(0, 512);
    const y = rng.float(0, 128);
    const w = rng.float(22, 98);
    g.fillStyle = rng.next() < 0.65 ? 'rgba(24, 16, 10, 0.16)' : 'rgba(170, 140, 102, 0.085)';
    g.fillRect(x, y, w, 1.4);
    if (x + w > 512) g.fillRect(x - 512, y, w, 1.4);
  }
  // Compressed darker cedar fibers along inner/outer miter seams + dull local thumb-rub wear (<= 1.35:1)
  g.fillStyle = 'rgba(18, 12, 7, 0.24)';
  g.fillRect(0, 0, 512, 6);
  g.fillRect(0, 122, 512, 6);
  g.fillStyle = 'rgba(104, 82, 58, 0.08)';
  g.beginPath();
  g.ellipse(256, 64, 58, 18, 0, 0, Math.PI * 2);
  g.fill();
  const tex = makeTexture(c, renderer, true, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

// Brushed-brass directional hairline + antique seam patina adapted from hsg-word-tiles W3-S3-02,
// tuned strictly to low-glare Ouachita matte aged brass (CD-WF3-06 / W2-S1-05 <= 3.5:1 on cedar).
function buildMatteBrassTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 256, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:brushed-brass-patina:v3');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0.0, '#44351E');
  gr.addColorStop(0.18, BRASS_DECORATIVE.plateBase); // #6C593D
  gr.addColorStop(0.5, '#826E4D'); // restrained brushed satin crown muted by vertex crevice AO
  gr.addColorStop(0.82, BRASS_DECORATIVE.plateBase);
  gr.addColorStop(1.0, '#3F301B');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 128);

  // Subtle horizontal brushed-metal tonal bands wrapping across U=0/1
  for (let y = 0; y < 128; y++) {
    const wave = Math.sin(y * 0.43) * 0.5 + Math.sin(y * 1.13 + 0.7) * 0.5;
    const crown = 1 - Math.abs(y / 127 - 0.5) * 2;
    if (wave > 0) {
      g.fillStyle = `rgba(222, 204, 166, ${(0.018 + wave * 0.032 * (0.5 + 0.5 * crown)).toFixed(3)})`;
    } else {
      g.fillStyle = `rgba(42, 30, 13, ${(0.035 - wave * 0.055 * (1 - 0.35 * crown)).toFixed(3)})`;
    }
    g.fillRect(0, y, 256, 1);
  }
  // Fine horizontal brushed milling hairlines
  for (let k = 0; k < 380; k++) {
    const x = rng.float(0, 256);
    const y = Math.floor(rng.float(0, 128));
    const w = rng.float(18, 72);
    const crown = 1 - Math.abs(y / 127 - 0.5) * 2;
    const bright = rng.next() < (0.32 + 0.30 * crown);
    g.fillStyle = bright
      ? `rgba(228, 210, 172, ${(0.042 + rng.float(0, 0.052) * crown).toFixed(3)})`
      : `rgba(44, 31, 13, ${(0.072 + rng.float(0, 0.095) * (1 - 0.30 * crown)).toFixed(3)})`;
    g.fillRect(x, y, w, 1);
    if (x + w > 256) g.fillRect(x - 256, y, w, 1);
  }
  // Restrained antique bronze-umber patina mottling tucked along upper/lower crevice seams (<= 1.35:1)
  for (let k = 0; k < 140; k++) {
    const x = rng.float(0, 256);
    const topEdge = rng.next() < 0.5;
    const y = topEdge ? rng.float(0, 24) : 104 + rng.float(0, 24);
    const r = rng.float(1.5, 4.5);
    g.fillStyle = `rgba(40, 28, 12, ${(0.08 + rng.float(0, 0.09)).toFixed(3)})`;
    g.beginPath();
    g.ellipse(x, y, r * 2.2, r * 0.7, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = makeTexture(c, renderer, true, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function buildBrassRoughnessTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 128, 64);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:brass-rough:v2');
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0.0, 'rgb(198,198,198)');
  gr.addColorStop(0.22, 'rgb(158,158,158)');
  gr.addColorStop(0.5, 'rgb(138,138,138)');
  gr.addColorStop(0.78, 'rgb(158,158,158)');
  gr.addColorStop(1.0, 'rgb(198,198,198)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 64);
  for (let k = 0; k < 180; k++) {
    const x = rng.float(0, 128);
    const y = rng.float(0, 64);
    const w = rng.float(12, 42);
    const v = Math.round(134 + rng.float(0, 52));
    g.fillStyle = `rgba(${v},${v},${v},0.36)`;
    g.fillRect(x, y, w, 1);
    if (x + w > 128) g.fillRect(x - 128, y, w, 1);
  }
  const tex = makeTexture(c, renderer, false, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function buildLeatherBumpTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 128, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:saddle-leather-bump:v1');
  g.fillStyle = 'rgb(122,122,122)';
  g.fillRect(0, 0, 128, 128);
  // Organic pebbled saddle-leather grain cells
  for (let k = 0; k < 720; k++) {
    const x = rng.float(0, 128);
    const y = rng.float(0, 128);
    const r = rng.float(1.2, 3.2);
    const v = Math.round(138 + rng.float(0, 46));
    g.fillStyle = `rgba(${v},${v},${v},0.48)`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(64,64,64,0.30)';
    g.lineWidth = 0.8;
    g.stroke();
  }
  // Subtle natural saddle-hide crease veins
  g.strokeStyle = 'rgba(72,72,72,0.22)';
  g.lineWidth = 1;
  for (let k = 0; k < 28; k++) {
    const x0 = rng.float(0, 128);
    const y0 = rng.float(0, 128);
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(x0 + rng.float(-16, 16), y0 + rng.float(-16, 16), x0 + rng.float(-26, 26), y0 + rng.float(-26, 26));
    g.stroke();
  }
  const tex = makeTexture(c, renderer, false, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  return tex;
}

function buildPocketFloorTex(doc, renderer, gridSize, anisoCap = 16) {
  const s = 512;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');
  const rng = createRng(`hsg-word-grid:well-floor-v2:${gridSize}`);
  g.fillStyle = CEDAR.well; // #231B15
  g.fillRect(0, 0, s, s);

  // Subtle weathered grain on dark cedar floor
  for (let k = 0; k < 240; k++) {
    const x = rng.float(0, s);
    const y = rng.float(0, s);
    g.fillStyle = rng.next() < 0.6 ? 'rgba(16, 11, 8, 0.35)' : 'rgba(92, 72, 54, 0.12)';
    g.fillRect(x, y, rng.float(24, 96), 2);
  }

  // Carved recessed conduit groove network connecting pocket centers (orthogonal + diagonal channels)
  const step = s / gridSize;
  g.lineCap = 'round';
  g.strokeStyle = '#140F0B';
  g.lineWidth = Math.max(8, step * 0.105);
  for (let r = 0; r < gridSize; r++) {
    for (let col = 0; col < gridSize; col++) {
      const cx = (col + 0.5) * step;
      const cy = (r + 0.5) * step;
      if (col + 1 < gridSize) {
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + step, cy);
        g.stroke();
      }
      if (r + 1 < gridSize) {
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx, cy + step);
        g.stroke();
      }
      if (col + 1 < gridSize && r + 1 < gridSize) {
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + step, cy + step);
        g.stroke();
      }
      if (col > 0 && r + 1 < gridSize) {
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx - step, cy + step);
        g.stroke();
      }
    }
  }
  // Recessed circular pocket well basins at every cube center
  for (let r = 0; r < gridSize; r++) {
    for (let col = 0; col < gridSize; col++) {
      const cx = (col + 0.5) * step;
      const cy = (r + 0.5) * step;
      g.fillStyle = '#18120D';
      g.beginPath();
      g.arc(cx, cy, step * 0.34, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(90, 70, 52, 0.18)';
      g.lineWidth = 2;
      g.stroke();
    }
  }

  // 4-8% quartz settling dust strictly tucked into outer corners of each pocket (CD-WF3-07, 0% in center seam path)
  const dustLeg = step * 0.14;
  g.fillStyle = 'rgba(160, 138, 106, 0.068)';
  for (let r = 0; r < gridSize; r++) {
    for (let col = 0; col < gridSize; col++) {
      const px = col * step;
      const py = r * step;
      const corners = [
        [[px, py], [px + dustLeg, py], [px, py + dustLeg]],
        [[px + step, py], [px + step - dustLeg, py], [px + step, py + dustLeg]],
        [[px + step, py + step], [px + step - dustLeg, py + step], [px + step, py + step - dustLeg]],
        [[px, py + step], [px + dustLeg, py + step], [px, py + step - dustLeg]],
      ];
      for (const tri of corners) {
        g.beginPath();
        g.moveTo(tri[0][0], tri[0][1]);
        g.lineTo(tri[1][0], tri[1][1]);
        g.lineTo(tri[2][0], tri[2][1]);
        g.closePath();
        g.fill();
      }
    }
  }
  return makeTexture(c, renderer, true, anisoCap);
}

function buildPocketFloorBumpTex(doc, renderer, gridSize, anisoCap = 16) {
  const s = 256;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(168,168,168)';
  g.fillRect(0, 0, s, s);
  const step = s / gridSize;
  g.lineCap = 'round';
  g.strokeStyle = 'rgb(64,64,64)';
  g.lineWidth = Math.max(5, step * 0.11);
  for (let r = 0; r < gridSize; r++) {
    for (let col = 0; col < gridSize; col++) {
      const cx = (col + 0.5) * step;
      const cy = (r + 0.5) * step;
      if (col + 1 < gridSize) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + step, cy); g.stroke(); }
      if (r + 1 < gridSize) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy + step); g.stroke(); }
      if (col + 1 < gridSize && r + 1 < gridSize) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + step, cy + step); g.stroke(); }
      if (col > 0 && r + 1 < gridSize) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx - step, cy + step); g.stroke(); }
    }
  }
  for (let r = 0; r < gridSize; r++) {
    for (let col = 0; col < gridSize; col++) {
      const cx = (col + 0.5) * step;
      const cy = (r + 0.5) * step;
      g.fillStyle = 'rgb(88,88,88)';
      g.beginPath();
      g.arc(cx, cy, step * 0.34, 0, Math.PI * 2);
      g.fill();
    }
  }
  return makeTexture(c, renderer, false, anisoCap);
}

function buildClassicNameplateTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 256, 48);
  const g = c.getContext('2d');
  // ERR-02 verified NK-06 plate: #EDEAE2 on #3A2C21 (11.18:1) + #8C7652 matte-brass bevel
  g.fillStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.bg;
  g.fillRect(0, 0, 256, 48);
  g.strokeStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.brassBevel;
  g.lineWidth = 4;
  g.strokeRect(3, 3, 250, 42);
  g.fillStyle = ON_QUARTZ_SIGNALS.nk06CedarPlate.ink;
  g.font = `700 22px ${GLYPH_FONT_STACK}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('CLEAR QUARTZ', 128, 25);
  return makeTexture(c, renderer, true, anisoCap);
}

// Low-key weathered cedar grain strictly for Blender sluice_lid interior slats (W6-S4-04: NEVER carries text!).
// Keeps all Pause Veil pixels strictly < 120 gray (CD-WF1-13 / CD-WF4-05) while giving each slat distinct grain & pull contact shade (W3-S2-05).
export function buildVeilCoverTex(doc, renderer, anisoCap = 16) {
  const s = 512;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:veil-slats:v3');
  const slats = 7;
  const slatH = s / slats;
  const slatColors = ['#3B2D22', '#443528', '#382A1F', '#423326', '#3A2C21', '#453629', '#3D2E23'];
  for (let i = 0; i < slats; i++) {
    const y0 = i * slatH;
    const gr = g.createLinearGradient(0, y0, 0, y0 + slatH);
    gr.addColorStop(0.0, '#271D15');
    gr.addColorStop(0.10, slatColors[i % slatColors.length]);
    gr.addColorStop(0.88, slatColors[i % slatColors.length]);
    gr.addColorStop(1.0, '#221912');
    g.fillStyle = gr;
    g.fillRect(0, y0, s, slatH);
    // Subtle NW upper bevel catch-edge along each tongue-and-groove slat
    g.fillStyle = 'rgba(136, 110, 82, 0.14)';
    g.fillRect(0, y0 + 4, s, 2);
  }
  // Aligned horizontal cedar grain fibers staggered per slat (<= 1.35:1 local contrast)
  for (let k = 0; k < 420; k++) {
    const x = rng.float(0, s);
    const y = rng.float(0, s);
    g.fillStyle = rng.next() < 0.62 ? 'rgba(20, 14, 9, 0.24)' : 'rgba(148, 122, 92, 0.09)';
    g.fillRect(x, y, rng.float(34, 140), rng.float(1.1, 2.0));
  }
  // Compressed dark contact shadow band tucked tightly beneath South pull escutcheon (slat 0, y ~= 0.91*s)
  const pullY = s * 0.88;
  const pullH = s * 0.075;
  const pullGr = g.createLinearGradient(0, pullY, 0, pullY + pullH);
  pullGr.addColorStop(0.0, 'rgba(14, 9, 6, 0.0)');
  pullGr.addColorStop(0.42, 'rgba(14, 9, 6, 0.44)');
  pullGr.addColorStop(1.0, 'rgba(14, 9, 6, 0.0)');
  g.fillStyle = pullGr;
  g.fillRect(s * 0.30, pullY, s * 0.40, pullH);

  const tex = makeTexture(c, renderer, true, anisoCap);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// W6-S4-04: Dedicated upright center inlaid Daily nameplate texture mapped ONLY onto sluice_lid's `cedar_lid_plate`.
// Strictly low-key dark cedar & antique brass ink keeping Pause Veil rendered maxGray < 120 (CD-WF1-13 / CD-WF4-05).
export function buildDailyLidPlateTex(doc, renderer, dailyDateStr = '', anisoCap = 16) {
  const w = 512;
  const h = 96;
  const c = makeCanvas(doc, w, h);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:veil-daily-plate:v1');

  // Deep dark inlaid weathered cedar ground
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0.0, '#32251B');
  gr.addColorStop(0.5, '#2A1F16');
  gr.addColorStop(1.0, '#241A12');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);

  // Fine horizontal cedar grain fibers
  for (let k = 0; k < 90; k++) {
    const x = rng.float(0, w);
    const y = rng.float(0, h);
    g.fillStyle = rng.next() < 0.65 ? 'rgba(16, 11, 7, 0.24)' : 'rgba(116, 94, 68, 0.07)';
    g.fillRect(x, y, rng.float(24, 96), 1.2);
  }

  // Subtle inlaid antique-brass inner hairline border
  g.strokeStyle = 'rgba(122, 102, 68, 0.62)';
  g.lineWidth = 2;
  g.strokeRect(10, 10, w - 20, h - 20);

  if (dailyDateStr) {
    // Low-key engraved antique-brass lettering (rendered luminance stays < 110 gray under Pause Veil lights)
    g.fillStyle = 'rgba(156, 142, 116, 0.86)';
    g.font = '700 32px ui-monospace, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`DAILY · ${dailyDateStr}`, w * 0.5, h * 0.52);
  }
  return makeTexture(c, renderer, true, anisoCap);
}

function buildNotebookCoverTex(doc, renderer, anisoCap = 16) {
  const c = makeCanvas(doc, 256, 384);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:notebook:v2');
  const gr = g.createLinearGradient(0, 0, 256, 384);
  gr.addColorStop(0, '#443325');
  gr.addColorStop(0.5, '#37281D');
  gr.addColorStop(1, '#2B1F16');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 384);
  for (let k = 0; k < 620; k++) {
    g.fillStyle = rng.next() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(186,154,116,0.055)';
    g.fillRect(rng.float(0, 256), rng.float(0, 384), 3, 3);
  }
  // Stitched saddle-leather perimeter border
  g.strokeStyle = 'rgba(164, 138, 100, 0.48)';
  g.lineWidth = 2;
  g.setLineDash([7, 5]);
  g.strokeRect(16, 16, 224, 352);
  g.setLineDash([]);
  // Subtle foil-debossed field title (seated clear of diagonal pencil across lower cover)
  g.fillStyle = 'rgba(192, 164, 118, 0.72)';
  g.font = `700 18px ${GLYPH_FONT_STACK}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('OUACHITA', 128, 104);
  g.font = `600 13px ${GLYPH_FONT_STACK}`;
  g.fillText('FIELD ASSAY', 128, 130);
  g.strokeStyle = 'rgba(192, 164, 118, 0.48)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(68, 148);
  g.lineTo(188, 148);
  g.stroke();
  return makeTexture(c, renderer, true, anisoCap);
}

// W6-S4-02 / W3-S2-05: Enameled surveyor's compass dial texture (warm ivory for North tray rail;
// deep fired obsidian-slate enamel with crisp inset antique-brass chapter ring for Pause Veil lid).
export function buildCompassDialTex(doc, renderer, lowKey = false, anisoCap = 16) {
  const s = 256;
  const cx = s * 0.5;
  const cy = s * 0.5;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');

  const gr = g.createRadialGradient(cx - s * 0.08, cy - s * 0.08, 6, cx, cy, s * 0.5);
  if (lowKey) {
    gr.addColorStop(0.0, LID_COVER_SURFACE.dialCenterHex);
    gr.addColorStop(0.70, LID_COVER_SURFACE.dialMidHex);
    gr.addColorStop(1.0, LID_COVER_SURFACE.dialEdgeHex);
  } else {
    gr.addColorStop(0.0, '#F3ECDC');
    gr.addColorStop(0.74, '#E5DAC2');
    gr.addColorStop(1.0, '#B8A686');
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, s, s);

  // Outer degree chapter ring, inset dark groove & 36 fine surveyor ticks
  const inkMain = lowKey ? LID_COVER_SURFACE.dialRingMain : 'rgba(42, 34, 24, 0.88)';
  const inkSub = lowKey ? LID_COVER_SURFACE.dialRingSub : 'rgba(66, 52, 34, 0.56)';
  if (lowKey) {
    // Deep recessed inset bezel shadow ring right inside the outer brass rim
    g.strokeStyle = 'rgba(6, 8, 7, 0.86)';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, s * 0.472, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = inkMain;
  g.lineWidth = lowKey ? 3.0 : 2.5;
  g.beginPath();
  g.arc(cx, cy, s * 0.445, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = inkSub;
  g.lineWidth = 1.4;
  g.beginPath();
  g.arc(cx, cy, s * 0.375, 0, Math.PI * 2);
  g.stroke();

  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI * 2) / 36 - Math.PI * 0.5;
    const major = i % 9 === 0;
    const mid = i % 3 === 0;
    const r0 = s * (major ? 0.34 : mid ? 0.385 : 0.412);
    const r1 = s * 0.444;
    g.strokeStyle = major ? inkMain : inkSub;
    g.lineWidth = major ? 2.6 : 1.15;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.stroke();
  }

  // Subtle intercardinal enamel crosshairs on the low-key lid dial to ground the raised 3D 4-point star
  if (lowKey) {
    g.strokeStyle = 'rgba(126, 108, 76, 0.34)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * 0.25 + i * Math.PI * 0.5;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * s * 0.14, cy + Math.sin(a) * s * 0.14);
      g.lineTo(cx + Math.cos(a) * s * 0.36, cy + Math.sin(a) * s * 0.36);
      g.stroke();
    }
  }

  // Cardinal letters (N at top -> canvas y < cy, matching Blender +Y North -> v=1!)
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const cardinals = [
    ['N', 0, -s * 0.265, lowKey ? LID_COVER_SURFACE.dialNorthInk : '#8A2B1D'],
    ['E', s * 0.265, 0, inkMain],
    ['S', 0, s * 0.265, inkMain],
    ['W', -s * 0.265, 0, inkMain],
  ];
  for (const [lbl, ox, oy, col] of cardinals) {
    g.fillStyle = col;
    g.font = `800 ${lbl === 'N' ? 28 : 22}px ${GLYPH_FONT_STACK}`;
    g.fillText(lbl, cx + ox, cy + oy);
  }
  return makeTexture(c, renderer, true, anisoCap);
}

// ── 5. Quartz Cube Face Painters (256px Top Atlas + 128px Sibling Side Atlas) ─
// Single-source top-crown layout math for glyph, orientation underline & Vein pill (W6-P-N02).
// Guarantees 0px AABB overlap across all 4 cube rotations (0/90/180/270 deg) for all ambiguous
// letters (M, W, N, Z, U, C, H, I, O, S, X, Qu) while pinning the pill strictly outside |dy| <= 0.31.
export function compute3DTopCrownLayout(cellPx, opts = {}) {
  const norm = normalizeFace(opts.face || 'A');
  const isAssay = Boolean(opts.isAssay);
  const showUnderline = Boolean(opts.showUnderline);
  const isTopCrown = opts.isTopCrown !== false;
  const veinLabel = typeof opts.veinLabel === 'string' ? opts.veinLabel : '';
  const effAngleDeg = normalizeOrientationAngle(opts.effAngleDeg ?? opts.badgeCounterDeg ?? 0);
  const projPx = Number(opts.projectedCubePx) || 0;
  const renderDpr = Math.max(1, Number(opts.renderDpr) || 1);
  const allowDeboss = !isAssay && opts.microDeboss !== false && !(projPx > 0 && projPx < KINEMATICS.microDebossMinCubePx);
  const half = cellPx * 0.5;
  const glyphLift = showUnderline ? -cellPx * 0.042 : 0;

  // Conservative central glyph bounding box (relative to crown center (0, 0))
  const glyphScale = isAssay ? 0.78 : 1.0;
  const glyphHalfW = cellPx * (norm === 'Qu' ? 0.29 : 0.27) * glyphScale;
  const glyphHalfH = cellPx * 0.215 * glyphScale;
  const glyphBox = {
    minX: -glyphHalfW,
    maxX: glyphHalfW,
    minY: glyphLift - glyphHalfH,
    maxY: glyphLift + glyphHalfH,
  };

  // W3-S2-06: Size & integer-align orientation base-line against smallest projected crown & tier DPR
  // so filtered WebGL output retains a >= 7:1 unblended core while staying strictly clear of glyph & badges.
  const projectedCrownPx = projPx > 0 ? Math.max(24, projPx * 0.78) : 0;
  const minCssBarH = Math.max(2.9, 3.6 / renderDpr);
  const barHRatio = projectedCrownPx > 0
    ? clamp(minCssBarH / projectedCrownPx, 0.058, 0.084)
    : 0.058;
  const barW = Math.max(4, Math.round(cellPx * 0.275));
  const barH = Math.max(3, Math.round(cellPx * barHRatio));
  const debH = allowDeboss ? Math.max(1, Math.round(barH * 0.30)) : 0;
  const barX = Math.round(-barW * 0.5);
  const barY = Math.round(cellPx * (isAssay ? 0.180 : 0.188));
  const underline = {
    x: barX,
    y: barY,
    w: barW,
    h: barH,
    debH,
    microDeboss: allowDeboss,
    minX: barX,
    maxX: barX + barW,
    minY: barY,
    maxY: debH > 0 ? barY + Math.round(barH * 0.7) + debH : barY + barH,
  };

  let veinPill = null;
  let veinPillGlyphLocal = null;
  if (veinLabel) {
    const compact = projPx > 0 && projPx < 62;
    const isBridgeLabel = veinLabel.includes('3');
    const displayLabel = compact ? (isBridgeLabel ? '◇3' : '◇2') : veinLabel;
    const maxPh = norm === 'Qu' ? 0.196 : 0.216;
    const phRatio = compact ? Math.max(0.162, Math.min(maxPh, 10.5 / projPx)) : (isTopCrown ? 0.162 : 0.160);
    const pwRatio = compact
      ? (phRatio > 0.182 ? 0.34 : 0.42)
      : (displayLabel.length >= 6 ? 0.54 : displayLabel === '◇2' || displayLabel === '◇3' ? 0.42 : displayLabel.length > 3 ? 0.38 : 0.34);
    const pw = cellPx * pwRatio;
    const ph = cellPx * phRatio;
    const marginX = cellPx * (compact ? 0.012 : isTopCrown ? 0.026 : 0.016);
    const marginY = cellPx * (compact ? 0.010 : isTopCrown ? 0.016 : 0.014);
    const px = half - pw - marginX;
    const py = -half + marginY;
    veinPill = {
      x: px, y: py, w: pw, h: ph,
      minX: px, maxX: px + pw, minY: py, maxY: py + ph,
      compactBadge: compact, displayLabel, isBridge: isBridgeLabel,
      projectedPillH: projPx > 0 ? +(phRatio * projPx).toFixed(2) : null,
    };
    const rad = -(effAngleDeg * Math.PI) / 180;
    const cs = Math.cos(rad);
    const sn = Math.sin(rad);
    const pts = [
      [px, py],
      [px + pw, py],
      [px + pw, py + ph],
      [px, py + ph],
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of pts) {
      const gx = x * cs - y * sn;
      const gy = x * sn + y * cs;
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
    }
    veinPillGlyphLocal = { minX, maxX, minY, maxY };
  }

  return { cellPx, glyphLift, glyphBox, underline, veinPill, veinPillGlyphLocal };
}

function paintGlyphAndUnderline(ctx, face, cx, cy, cellPx, opts = {}) {
  const isAssay = Boolean(opts.isAssay);
  const showUnderline = Boolean(opts.showUnderline);
  const projPx = Number(opts.projectedCubePx) || 0;
  const ink = opts.glyphInk || (isAssay ? QUARTZ_STATES.assay_dim.glyphInk : QUARTZ_STATES.idle.glyphInk);
  const microDeboss = opts.microDeboss !== false && !isAssay && !(projPx > 0 && projPx < KINEMATICS.microDebossMinCubePx);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const norm = normalizeFace(face || 'A');
  const crown = compute3DTopCrownLayout(cellPx, {
    face: norm,
    isAssay,
    showUnderline,
    projectedCubePx: projPx,
    renderDpr: opts.renderDpr,
    microDeboss,
  });
  const glyphLift = crown.glyphLift;

  if (norm === 'Qu') {
    const qScale = isAssay ? 0.39 : 0.46;
    const uScale = isAssay ? 0.33 : 0.36;
    const qPx = cellPx * qScale;
    const uPx = cellPx * uScale;
    const ox = isAssay ? 0 : -cellPx * 0.02;
    const oy = (isAssay ? 0 : cellPx * 0.01) + glyphLift;
    const qX = cx + ox - uPx * 0.36;
    const uX = cx + ox + qPx * 0.42;
    const qY = cy + oy;
    const uY = cy + oy + (qPx - uPx) * 0.14;

    // Subtle crisp mineral deboss highlight (suppressed on Assay and below 68px projected crowns)
    if (microDeboss) {
      const debOff = Math.max(0.5, cellPx * 0.005);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.font = `800 ${qPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
      ctx.fillText('Q', qX + debOff, qY + debOff);
      ctx.font = `800 ${uPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
      ctx.fillText('u', uX + debOff, uY + debOff);
    }

    ctx.fillStyle = ink;
    ctx.font = `800 ${qPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('Q', qX, qY);
    ctx.font = `${isAssay ? 900 : 800} ${uPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    if (isAssay && typeof ctx.strokeText === 'function') {
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(1.2, uPx * 0.065);
      ctx.lineJoin = 'round';
      ctx.strokeText('u', uX, uY);
    }
    ctx.fillText('u', uX, uY);
  } else {
    const scale = isAssay ? 0.43 : 0.56;
    const fontPx = cellPx * scale;
    ctx.font = `800 ${fontPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    if (microDeboss) {
      const debOff = Math.max(0.5, cellPx * 0.005);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillText(norm, cx + debOff, cy + glyphLift + debOff);
    }
    ctx.fillStyle = ink;
    ctx.fillText(norm, cx, cy + glyphLift);
  }

  // Engraved orientation base-line strictly under ambiguous letters in Random mode (OD-W4-03, W6-P-N02, W3-S2-06)
  if (showUnderline) {
    const ul = crown.underline;
    const rx = Math.round(cx + ul.x);
    const ry = Math.round(cy + ul.y);
    const rw = Math.round(ul.w);
    const rh = Math.round(ul.h);
    if (microDeboss && ul.debH > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(rx, ry + Math.round(rh * 0.7), rw, ul.debH);
    }
    ctx.fillStyle = ink;
    ctx.fillRect(rx, ry, rw, rh);
  }

  ctx.restore();
}

function traceOctagonSlot(ctx, x0, y0, size, cutRatio = 0.111) {
  const cut = size * cutRatio;
  ctx.beginPath();
  ctx.moveTo(x0 + cut, y0);
  ctx.lineTo(x0 + size - cut, y0);
  ctx.lineTo(x0 + size, y0 + cut);
  ctx.lineTo(x0 + size, y0 + size - cut);
  ctx.lineTo(x0 + size - cut, y0 + size);
  ctx.lineTo(x0 + cut, y0 + size);
  ctx.lineTo(x0, y0 + size - cut);
  ctx.lineTo(x0, y0 + cut);
  ctx.closePath();
}

export const SETTLED_SIDE_QUARTZ = Object.freeze({
  highlight: '#E3EBEE',
  mid: '#D4E0E4',
  shadow: '#C2CED3',
  sizePx: 64,
});

export function selectSideWallMode({ tumbleActive = false, cubeLanded = true, isAssayDim = false } = {}) {
  if (isAssayDim) return 'assay_dim';
  if (tumbleActive && !cubeLanded) return 'tumble_glyphs';
  return 'settled_frosted';
}

export function buildSettledQuartzSideCanvas(doc) {
  const s = SETTLED_SIDE_QUARTZ.sizePx;
  const c = makeCanvas(doc, s, s);
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  // W1-S5-07: Translucent cool-neutral Mount Ida clear-quartz vertical walls (<= 1.35:1, zero decoy glyphs, 0.00% amethyst)
  const gr = ctx.createLinearGradient(0, 0, 0, s);
  gr.addColorStop(0.0, SETTLED_SIDE_QUARTZ.highlight);
  gr.addColorStop(0.50, SETTLED_SIDE_QUARTZ.mid);
  gr.addColorStop(1.0, SETTLED_SIDE_QUARTZ.shadow);
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, s, s);
  // Subtle upper mountain-sky shoulder catch band
  ctx.fillStyle = 'rgba(246, 252, 255, 0.22)';
  ctx.fillRect(0, 2, s, 7);
  // Subtle mid-height pine-horizon internal return band
  ctx.fillStyle = 'rgba(42, 62, 68, 0.08)';
  ctx.fillRect(0, Math.round(s * 0.42), s, 9);
  // Restrained warm cedar pocket-well bounce near seated lower edge
  ctx.fillStyle = 'rgba(102, 78, 56, 0.14)';
  ctx.fillRect(0, s - 12, s, 10);
  return c;
}

function rotateBox2D(box, deg) {
  const rad = ((normalizeOrientationAngle(deg || 0)) * Math.PI) / 180;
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

function triOverlapsBox2D(pts, box, pad = 0) {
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

export function computeAssayStepBadgeMetrics(cellPx, stepLabel, stepIsEnd = false, isTopCrown = true, opts = {}) {
  const label = String(stepLabel || '');
  const twoDigits = label.length >= 2;
  const stepNum = Number(opts.stepNum ?? label) || 0;
  const isCircle = !stepIsEnd && stepNum === 1;
  // W6-S4-06 & W3-S1-03: Preserve expanded End-Diamond (1.22x single-digit; 0.31x0.244 chamfered
  // pill-diamond for 2-digit) while keeping intermediate badges inset enough for unclipped 8-way
  // carets + round halos strictly inside the tile/UV clip, octagon chamfer, glyph & underline.
  const sw = cellPx * (stepIsEnd ? (twoDigits ? 0.31 : 0.244) : (twoDigits ? 0.236 : 0.194));
  const sh = cellPx * (stepIsEnd ? 0.244 : 0.192);
  const pad = cellPx * (stepIsEnd ? 0.044 : (isTopCrown ? 0.088 : 0.072));
  const half = cellPx * 0.5;
  const sx = -half + pad;
  const sy = half - sh - pad;
  const scx = sx + sw * 0.5;
  const scy = sy + sh * 0.5;
  const usableMidWidth = stepIsEnd && !twoDigits ? sw * 0.72 : sw * 0.90;

  let caret = null;
  const dir = opts.stepOutDir;
  if (!stepIsEnd && dir && Number.isFinite(dir.ux) && Number.isFinite(dir.uy)) {
    const ux = dir.ux;
    const uy = dir.uy;
    const px = -uy;
    const py = ux;
    const uvPad = Math.max(1, cellPx * 0.008);
    const haloLw = Math.max(1.2, cellPx * 0.014);
    const haloPad = haloLw * 0.5 + 0.2;
    const clipHalf = half - uvPad - haloPad;
    const octLimit = isTopCrown ? cellPx * 0.922 - haloPad * Math.SQRT2 : Infinity;
    const inkDeg = normalizeOrientationAngle(opts.inkAngleDeg ?? opts.effAngleDeg ?? 0);

    const crown = compute3DTopCrownLayout(cellPx, {
      face: opts.face || 'Qu',
      isAssay: true,
      showUnderline: Boolean(opts.showUnderline),
      isTopCrown,
      veinLabel: opts.veinLabel || '',
      effAngleDeg: inkDeg,
      projectedCubePx: opts.projectedCubePx,
      renderDpr: opts.renderDpr,
    });
    const exclusions = [rotateBox2D(crown.glyphBox, inkDeg)];
    if (opts.showUnderline) exclusions.push(rotateBox2D(crown.underline, inkDeg));
    if (crown.veinPill) exclusions.push(crown.veinPill);

    const edgeR = isCircle
      ? Math.min(sw, sh) * 0.5
      : Math.min(
          Math.abs(ux) > 1e-6 ? (sw * 0.5) / Math.abs(ux) : Infinity,
          Math.abs(uy) > 1e-6 ? (sh * 0.5) / Math.abs(uy) : Infinity,
        );
    const baseR = Math.max(0, edgeR - cellPx * 0.012);
    const desiredOut = cellPx * 0.062;
    const minExternalOut = cellPx * 0.028;
    const desiredWing = Math.min(sw, sh) * 0.26;

    const testExternal = (tipOut, wing, tangentOff) => {
      const ox = scx + px * tangentOff;
      const oy = scy + py * tangentOff;
      const tipR = edgeR + tipOut;
      const pts = [
        [ox + ux * tipR, oy + uy * tipR],
        [ox + ux * baseR + px * wing, oy + uy * baseR + py * wing],
        [ox + ux * baseR - px * wing, oy + uy * baseR - py * wing],
      ];
      for (const [vx, vy] of pts) {
        if (Math.abs(vx) > clipHalf || Math.abs(vy) > clipHalf) return null;
        if (Math.abs(vx) + Math.abs(vy) > octLimit) return null;
      }
      for (let k = 0; k < exclusions.length; k++) {
        if (triOverlapsBox2D(pts, exclusions[k], haloPad)) return null;
      }
      return {
        mode: 'external',
        tipX: pts[0][0], tipY: pts[0][1],
        baseLX: pts[1][0], baseLY: pts[1][1],
        baseRX: pts[2][0], baseRY: pts[2][1],
        haloLw, tipOut, tangentOff, labelShiftX: 0, labelShiftY: 0,
      };
    };

    let best = testExternal(desiredOut, desiredWing, 0);
    if (!best) {
      const tangentFracs = [0, -0.02, 0.02, -0.04, 0.04, -0.06, 0.06];
      for (let ti = 0; ti < tangentFracs.length; ti++) {
        const tOff = tangentFracs[ti] * cellPx;
        let lo = 0, hi = desiredOut, found = null;
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) * 0.5;
          const w = Math.min(desiredWing, Math.max(cellPx * 0.026, mid * 0.72));
          const c = testExternal(mid, w, tOff);
          if (c) { found = c; lo = mid; } else { hi = mid; }
        }
        if (found && (!best || found.tipOut > best.tipOut)) best = found;
        if (best && best.tipOut >= desiredOut * 0.95) break;
      }
    }

    if (best && best.tipOut >= minExternalOut) {
      caret = best;
    } else {
      // Fallback: redirect pointer cleanly inside the badge perimeter without encroaching on ink/clip
      const tipIn = Math.max(cellPx * 0.04, edgeR - cellPx * 0.018);
      const baseIn = Math.max(cellPx * 0.015, tipIn - cellPx * 0.036);
      const wingIn = Math.min(sw, sh) * 0.16;
      caret = {
        mode: 'in_badge',
        tipX: scx + ux * tipIn, tipY: scy + uy * tipIn,
        baseLX: scx + ux * baseIn + px * wingIn, baseLY: scy + uy * baseIn + py * wingIn,
        baseRX: scx + ux * baseIn - px * wingIn, baseRY: scy + uy * baseIn - py * wingIn,
        haloLw: 0, tipOut: 0, tangentOff: 0,
        labelShiftX: -ux * cellPx * 0.02, labelShiftY: -uy * cellPx * 0.02,
      };
    }
  }

  return {
    sx,
    sy,
    sw,
    sh,
    scx,
    scy,
    twoDigits,
    shape: stepIsEnd ? (twoDigits ? 'chamfer_pill_diamond' : 'diamond') : (isCircle ? 'circle' : 'standard'),
    usableMidWidth,
    minX: sx,
    maxX: sx + sw,
    minY: sy,
    maxY: sy + sh,
    caret,
  };
}

export function computeAssayStepDirection(fromIdx, toIdx, gridSize = 4, baseRot = 0) {
  const n = gridSize === 5 ? 5 : 4;
  if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx) || fromIdx === toIdx) return null;
  if (fromIdx < 0 || fromIdx >= n * n || toIdx < 0 || toIdx >= n * n) return null;
  const visA = logicalToVisualCoords(Math.floor(fromIdx / n), fromIdx % n, n, baseRot);
  const visB = logicalToVisualCoords(Math.floor(toIdx / n), toIdx % n, n, baseRot);
  const dx = visB.c - visA.c;
  const dy = visB.r - visA.r;
  if (dx === 0 && dy === 0) return null;
  const len = Math.hypot(dx, dy) || 1;
  return { dx, dy, ux: dx / len, uy: dy / len, angleRad: Math.atan2(dy, dx) };
}

export function computePathJoinDirs(cubeIdx, path, gridSize = 4, baseRot = 0) {
  if (!Array.isArray(path) || path.length < 2) return [];
  const pos = path.indexOf(cubeIdx);
  if (pos < 0) return [];
  const out = [];
  if (pos > 0) {
    const d = computeAssayStepDirection(cubeIdx, path[pos - 1], gridSize, baseRot);
    if (d) out.push(d);
  }
  if (pos < path.length - 1) {
    const d = computeAssayStepDirection(cubeIdx, path[pos + 1], gridSize, baseRot);
    if (d) out.push(d);
  }
  return out;
}

export function resolve3DCubeState({
  isAssay = false,
  assayHit = false,
  tumbleActive = false,
  activeVeinHits = 0,
  inTrace = false,
  isHead = false,
  hasVein = false,
} = {}) {
  if (isAssay) return assayHit ? 'assay_path_lit' : 'assay_dim';
  if (!tumbleActive) {
    if (activeVeinHits >= 2 && inTrace) {
      return isHead ? 'bridge_3x_head' : 'bridge_3x';
    }
    if (isHead) return 'active_head';
    if (inTrace) return 'active_body';
    if (hasVein) return 'vein_2x';
    return 'idle';
  }
  return hasVein ? 'vein_2x' : 'idle';
}

// W3-S1-01: Paint ONLY the rigid stone crown base (matte fill, NW catch-light, prism rings,
// active collars, rim signals & bevel join ticks) — never glyph ink or screen-upright badges.
export function paintQuartzCrownBaseSlot(ctx, x0, y0, cellPx, spec) {
  const state = QUARTZ_STATES[spec.state] ? spec.state : 'idle';
  const mat = QUARTZ_STATES[state];
  const cx = x0 + cellPx * 0.5;
  const cy = y0 + cellPx * 0.5;
  const isDim = state === 'assay_dim';
  const isTopCrown = spec.isTopCrown !== false;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, cellPx, cellPx);
  ctx.clip();

  if (isTopCrown) {
    // Blender quartz_cube maps quartz_top UVs strictly to the flat octagonal crown [-0.415..+0.415],
    // while the 45-deg refractive rim is real sculpted 3D quartz_bevel geometry (zero bevel bleed!).
    // W6-S1-03: Compensate warm 0xfff1d8 key light on active_body / bridge_3x crowns so cool-mint
    // traced tiles read distinctly (#D8F2EC perceived) against warm ivory (#EDEAE2) idle cubes.
    const topFill = state === 'active_body'
      ? '#BCEAE0'
      : state === 'bridge_3x'
        ? '#CBEFE7'
        : state === 'bridge_3x_head'
          ? '#D8F5EE'
          : mat.face;
    ctx.fillStyle = topFill;
    ctx.fillRect(x0, y0, cellPx, cellPx);
    if (!isDim) {
      // Whisper-subtle frosted NW crown rim catch-light strictly outside 72% glyph safe zone
      const pad = cellPx * 0.025;
      const span = cellPx - pad * 2;
      const cut = span * 0.112;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = Math.max(1.2, cellPx * 0.012);
      ctx.beginPath();
      ctx.moveTo(x0 + pad, y0 + pad + span - cut);
      ctx.lineTo(x0 + pad, y0 + pad + cut);
      ctx.lineTo(x0 + pad + cut, y0 + pad);
      ctx.lineTo(x0 + pad + span - cut, y0 + pad);
      ctx.stroke();
    }
  } else if (isDim) {
    ctx.fillStyle = mat.face; // 100%-opaque #969B93 (CD-WF2-03, CD-WF3-06)
    ctx.fillRect(x0, y0, cellPx, cellPx);
    ctx.strokeStyle = mat.bevelHighlight; // #9FA49C <= 1.15:1 flat-matte rim
    ctx.lineWidth = Math.max(2, cellPx * 0.03);
    ctx.strokeRect(x0 + cellPx * 0.09, y0 + cellPx * 0.09, cellPx * 0.82, cellPx * 0.82);
  } else {
    // Sibling vertical side face for mid-air 3D tumble
    const gr = ctx.createLinearGradient(x0, y0, x0 + cellPx, y0 + cellPx);
    gr.addColorStop(0.0, mat.bevelHighlight);
    gr.addColorStop(0.45, mat.bevelMid);
    gr.addColorStop(1.0, mat.bevelShadow);
    ctx.fillStyle = gr;
    ctx.fillRect(x0, y0, cellPx, cellPx);

    const pad = cellPx * 0.09;
    ctx.fillStyle = mat.face;
    ctx.fillRect(x0 + pad, y0 + pad, cellPx - pad * 2, cellPx - pad * 2);
  }

  // ERR-02 verified dark mineral on-quartz prism rings & collars (strictly >= 4.5:1)
  const rec = typeof spec.recordColor === 'function' ? spec.recordColor : null;
  if (state === 'vein_2x' || state === 'bridge_3x' || state === 'bridge_3x_head') {
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.veinInnerPrismRing; // #174A54
    if (isTopCrown) {
      const p1 = cellPx * 0.048;
      const p2 = cellPx * 0.088;
      ctx.lineWidth = Math.max(1.5, cellPx * 0.022);
      traceOctagonSlot(ctx, x0 + p1, y0 + p1, cellPx - p1 * 2, 0.115);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.0, cellPx * 0.012);
      traceOctagonSlot(ctx, x0 + p2, y0 + p2, cellPx - p2 * 2, 0.115);
      ctx.stroke();
    } else {
      const rOut = cellPx * 0.405;
      const rIn = cellPx * 0.365;
      ctx.lineWidth = Math.max(1.5, cellPx * 0.022);
      ctx.strokeRect(cx - rOut, cy - rOut, rOut * 2, rOut * 2);
      ctx.lineWidth = Math.max(1.0, cellPx * 0.012);
      ctx.strokeRect(cx - rIn, cy - rIn, rIn * 2, rIn * 2);
    }
    if (rec) rec(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
  }
  if (state === 'active_body') {
    // W6-S1-03: Distinct mid-strength #174A54 perimeter collar separating active_body from idle cubes
    const inset = cellPx * (isTopCrown ? 0.056 : 0.098);
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.activeHeadCollar; // #174A54 (ERR-02 verified dark mineral)
    ctx.lineWidth = Math.max(1.6, cellPx * 0.022);
    if (isTopCrown) {
      traceOctagonSlot(ctx, x0 + inset, y0 + inset, cellPx - inset * 2, 0.115);
      ctx.stroke();
    } else {
      ctx.strokeRect(x0 + inset, y0 + inset, cellPx - inset * 2, cellPx - inset * 2);
    }
    if (rec) rec(ON_QUARTZ_SIGNALS.activeHeadCollar);
  }
  if (state === 'active_head' || state === 'bridge_3x_head') {
    const isBridgeHead = state === 'bridge_3x_head';
    const inset = cellPx * (isTopCrown ? (isBridgeHead ? 0.036 : 0.052) : 0.095);
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.activeHeadCollar; // #174A54
    ctx.lineWidth = Math.max(2, cellPx * (isBridgeHead ? 0.042 : 0.034));
    if (isTopCrown) {
      traceOctagonSlot(ctx, x0 + inset, y0 + inset, cellPx - inset * 2, 0.115);
      ctx.stroke();
      ctx.fillStyle = ON_QUARTZ_SIGNALS.activeHeadCollar;
      const pr = Math.max(2.5, cellPx * 0.03), cOff = cellPx * 0.405;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath(); ctx.arc(cx + sx * cOff, cy + sy * cOff, pr, 0, Math.PI * 2); ctx.fill();
      }
      if (isBridgeHead) {
        const innerInset = cellPx * 0.118;
        ctx.strokeStyle = ON_QUARTZ_SIGNALS.activeHeadCollarAlt; // #1F5F6B
        ctx.lineWidth = Math.max(1.5, cellPx * 0.018);
        traceOctagonSlot(ctx, x0 + innerInset, y0 + innerInset, cellPx - innerInset * 2, 0.115);
        ctx.stroke();
        if (rec) rec(ON_QUARTZ_SIGNALS.activeHeadCollarAlt);
      }
    } else {
      ctx.strokeRect(x0 + inset, y0 + inset, cellPx - inset * 2, cellPx - inset * 2);
    }
    if (rec) rec(ON_QUARTZ_SIGNALS.activeHeadCollar);
  }
  if (spec.rimColor) {
    const inset = cellPx * (isTopCrown ? 0.052 : 0.085);
    ctx.strokeStyle = spec.rimColor;
    ctx.lineWidth = Math.max(2, cellPx * 0.032);
    if (isTopCrown) {
      traceOctagonSlot(ctx, x0 + inset, y0 + inset, cellPx - inset * 2, 0.115);
      ctx.stroke();
      if (spec.rimKind === 'already_claimed_double') {
        const inset2 = cellPx * 0.098;
        ctx.lineWidth = Math.max(1.5, cellPx * 0.018);
        traceOctagonSlot(ctx, x0 + inset2, y0 + inset2, cellPx - inset2 * 2, 0.115);
        ctx.stroke();
      }
    } else {
      ctx.strokeRect(x0 + inset, y0 + inset, cellPx - inset * 2, cellPx - inset * 2);
      if (spec.rimKind === 'already_claimed_double') {
        const inset2 = cellPx * 0.13;
        ctx.lineWidth = Math.max(1.5, cellPx * 0.018);
        ctx.strokeRect(x0 + inset2, y0 + inset2, cellPx - inset2 * 2, cellPx - inset2 * 2);
      }
    }
    if (rec) rec(spec.rimColor);
  }

  // Paired bevel join ticks belong to the rigid pocket geometry (directed toward physical neighbors)
  if (spec.joinDirs && spec.joinDirs.length && isTopCrown) {
    const joinDeg = normalizeOrientationAngle(spec.joinCounterDeg ?? spec.badgeCounterDeg ?? 0);
    const joinRad = (joinDeg * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    if (joinRad !== 0) ctx.rotate(-joinRad);
    const half = cellPx * 0.5;
    const jCol = spec.joinIsSpecimen ? ON_QUARTZ_SIGNALS.specimenOuterBevelPulse : ON_QUARTZ_SIGNALS.activeHeadCollar;
    const bw = Math.max(4, cellPx * (spec.joinIsBridge ? 0.095 : 0.075));
    const rOut = half * 0.97, rIn = half * 0.80;
    for (let k = 0; k < spec.joinDirs.length; k++) {
      const d = spec.joinDirs[k];
      const ax = Math.abs(d.ux), ay = Math.abs(d.uy);
      const edge = 1 / Math.max(1e-4, ax, ay, (ax + ay) / 1.77);
      const ox = d.ux * rOut * edge, oy = d.uy * rOut * edge;
      const ix = d.ux * rIn * edge, iy = d.uy * rIn * edge;
      const px = -d.uy, py = d.ux;
      ctx.fillStyle = jCol;
      ctx.beginPath();
      ctx.moveTo(ox + px * bw, oy + py * bw);
      ctx.lineTo(ox - px * bw, oy - py * bw);
      ctx.lineTo(ix - px * bw * 0.45, iy - py * bw * 0.45);
      ctx.lineTo(ix - d.ux * 2, iy - d.uy * 2);
      ctx.lineTo(ix + px * bw * 0.45, iy + py * bw * 0.45);
      ctx.closePath();
      ctx.fill();
      if (spec.joinIsBridge) {
        ctx.strokeStyle = SEMANTIC_CHANNELS.thermalTeal.bridgeCore;
        ctx.lineWidth = Math.max(1.2, cellPx * 0.018);
        ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ix, iy); ctx.stroke();
      }
    }
    if (rec) rec(jCol);
    ctx.restore();
  }

  ctx.restore();
}

// W3-S1-01: Paint ONLY the transparent glyph ink + orientation base-line slot (rotated independently in Aligned mode).
export function paintQuartzInkSlot(ctx, x0, y0, cellPx, spec) {
  const state = QUARTZ_STATES[spec.state] ? spec.state : 'idle';
  const mat = QUARTZ_STATES[state];
  const isDim = state === 'assay_dim';
  const cx = x0 + cellPx * 0.5;
  const cy = y0 + cellPx * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, cellPx, cellPx);
  ctx.clip();
  if (spec.clearSlot !== false && typeof ctx.clearRect === 'function') {
    ctx.clearRect(x0, y0, cellPx, cellPx);
  }
  paintGlyphAndUnderline(ctx, spec.face, cx, cy, cellPx * (spec.mountScale || 1), {
    isAssay: Boolean(spec.isAssay),
    showUnderline: Boolean(spec.showUnderline),
    glyphInk: mat.glyphInk,
    microDeboss: spec.microDeboss !== false && !isDim && !spec.isAssay,
    projectedCubePx: spec.projectedCubePx,
    renderDpr: spec.renderDpr,
  });
  ctx.restore();
}

// W3-S1-01: Paint ONLY the transparent upright screen badges (vein multiplier pill + Assay step pill/caret).
export function paintQuartzBadgeSlot(ctx, x0, y0, cellPx, spec) {
  const isTopCrown = spec.isTopCrown !== false;
  const cx = x0 + cellPx * 0.5;
  const cy = y0 + cellPx * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, cellPx, cellPx);
  ctx.clip();
  if (spec.clearSlot !== false && typeof ctx.clearRect === 'function') {
    ctx.clearRect(x0, y0, cellPx, cellPx);
  }

  if (spec.veinLabel || spec.stepLabel) {
    const counterRad = ((normalizeOrientationAngle(spec.badgeCounterDeg || 0)) * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    if (counterRad !== 0) ctx.rotate(-counterRad);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const inkAngleDeg = normalizeOrientationAngle(spec.inkAngleDeg ?? spec.badgeCounterDeg ?? 0);
    const pillInk = spec.highContrast ? '#FFFFFF' : SEMANTIC_CHANNELS.thermalTeal.pillInk;

    if (spec.veinLabel) {
      const crown = compute3DTopCrownLayout(cellPx, {
        face: spec.face,
        isAssay: Boolean(spec.isAssay),
        showUnderline: Boolean(spec.showUnderline),
        isTopCrown,
        veinLabel: spec.veinLabel,
        effAngleDeg: inkAngleDeg,
        projectedCubePx: spec.projectedCubePx,
        renderDpr: spec.renderDpr,
      });
      const vp = crown.veinPill;
      ctx.fillStyle = '#063B50';
      ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
      if (vp.isBridge) {
        // Non-color grayscale structural frame distinguishing 3x Twin-Vein Bridge from 2x single vein
        const bw = Math.max(0.75, vp.h * 0.055);
        ctx.strokeStyle = pillInk;
        ctx.lineWidth = bw;
        ctx.strokeRect(vp.x + bw * 0.5, vp.y + bw * 0.5, Math.max(1, vp.w - bw), Math.max(1, vp.h - bw));
      }
      ctx.fillStyle = pillInk;
      if (vp.compactBadge) {
        const dCx = vp.x + vp.w * 0.28, dCy = vp.y + vp.h * 0.5, dR = vp.h * 0.23;
        ctx.strokeStyle = pillInk;
        ctx.lineWidth = Math.max(1.0, vp.h * 0.095);
        ctx.beginPath();
        ctx.moveTo(dCx, dCy - dR); ctx.lineTo(dCx + dR, dCy);
        ctx.lineTo(dCx, dCy + dR); ctx.lineTo(dCx - dR, dCy);
        ctx.closePath(); ctx.stroke();
        const dig = vp.isBridge ? '3' : '2';
        const digScale = vp.h >= 24 ? 0.84 : 0.72;
        ctx.font = `900 ${Math.max(8, Math.round(vp.h * digScale))}px ${GLYPH_FONT_STACK}`;
        ctx.fillText(dig, vp.x + vp.w * 0.72, vp.y + vp.h * 0.54);
      } else {
        const fpx = Math.max(8, Math.round(vp.h * (vp.displayLabel.length <= 2 ? 1.0 : vp.displayLabel.length >= 6 ? 0.74 : 0.90)));
        ctx.font = `800 ${fpx}px ${GLYPH_FONT_STACK}`;
        ctx.fillText(vp.displayLabel, vp.x + vp.w * 0.50, vp.y + vp.h * 0.54, vp.w * 0.90);
      }
    }

    if (spec.stepLabel) {
      const bm = computeAssayStepBadgeMetrics(cellPx, spec.stepLabel, Boolean(spec.stepIsEnd), isTopCrown, {
        stepNum: spec.stepNum,
        stepOutDir: spec.stepOutDir,
        face: spec.face,
        showUnderline: Boolean(spec.showUnderline),
        inkAngleDeg,
        veinLabel: spec.veinLabel,
        projectedCubePx: spec.projectedCubePx,
        renderDpr: spec.renderDpr,
      });
      const { sx, sy, sw, sh, scx, scy, twoDigits, caret } = bm;
      const badgeBg = spec.stepIsSpecimen
        ? SEMANTIC_CHANNELS.novaculiteRose.pillBg // #7A3B34
        : SEMANTIC_CHANNELS.thermalTeal.pillBg; // #174A54
      if (!spec.stepIsEnd && caret && caret.mode === 'external') {
        ctx.beginPath();
        ctx.moveTo(caret.tipX, caret.tipY);
        ctx.lineTo(caret.baseLX, caret.baseLY);
        ctx.lineTo(caret.baseRX, caret.baseRY);
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = pillInk;
        ctx.lineWidth = caret.haloLw;
        ctx.stroke();
        ctx.fillStyle = badgeBg;
        ctx.fill();
      }
      if (spec.stepNum === 1) {
        ctx.fillStyle = badgeBg;
        ctx.beginPath();
        ctx.arc(scx, scy, Math.min(sw, sh) * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (spec.stepIsEnd) {
        ctx.beginPath();
        if (twoDigits) {
          const cut = Math.min(sw, sh) * 0.30;
          ctx.moveTo(sx + cut, sy);
          ctx.lineTo(sx + sw - cut, sy);
          ctx.lineTo(sx + sw, sy + cut);
          ctx.lineTo(sx + sw, sy + sh - cut);
          ctx.lineTo(sx + sw - cut, sy + sh);
          ctx.lineTo(sx + cut, sy + sh);
          ctx.lineTo(sx, sy + sh - cut);
          ctx.lineTo(sx, sy + cut);
        } else {
          ctx.moveTo(scx, sy);
          ctx.lineTo(sx + sw, scy);
          ctx.lineTo(scx, sy + sh);
          ctx.lineTo(sx, scy);
        }
        ctx.closePath();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(20, 15, 11, 0.58)';
        ctx.lineWidth = Math.max(1.5, cellPx * 0.016);
        ctx.stroke();
        ctx.fillStyle = badgeBg;
        ctx.fill();
      } else {
        ctx.fillStyle = badgeBg;
        ctx.fillRect(sx, sy, sw, sh);
      }
      if (!spec.stepIsEnd && caret && caret.mode === 'in_badge') {
        ctx.beginPath();
        ctx.moveTo(caret.tipX, caret.tipY);
        ctx.lineTo(caret.baseLX, caret.baseLY);
        ctx.lineTo(caret.baseRX, caret.baseRY);
        ctx.closePath();
        ctx.fillStyle = pillInk;
        ctx.fill();
      }
      ctx.fillStyle = pillInk;
      const fpx = Math.max(8, Math.round(sh * (twoDigits ? 0.60 : 0.68)));
      ctx.font = `800 ${fpx}px ${GLYPH_FONT_STACK}`;
      const lx = scx + (caret ? caret.labelShiftX : 0);
      const ly = scy + 0.5 + (caret ? caret.labelShiftY : 0);
      if (spec.stepTextCounterRad) {
        ctx.save(); ctx.translate(lx, ly - 0.5); ctx.rotate(-spec.stepTextCounterRad);
        ctx.fillText(spec.stepLabel, 0, 0.5, sw * 0.88);
        ctx.restore();
      } else {
        ctx.fillText(spec.stepLabel, lx, ly, sw * 0.88);
      }
    }

    ctx.restore();
  }

  ctx.restore();
}

export function paintQuartzFaceSlot(ctx, x0, y0, cellPx, spec) {
  paintQuartzCrownBaseSlot(ctx, x0, y0, cellPx, spec);
  paintQuartzInkSlot(ctx, x0, y0, cellPx, { ...spec, clearSlot: false });
  paintQuartzBadgeSlot(ctx, x0, y0, cellPx, { ...spec, clearSlot: false });
}

// Remap repacked 6-face UVs onto (sideAtlas for 5 side faces) and (topAtlas slot for +Y top face)
function assignCubeFaceUvs(geo, topSlotIndex, sixFaces, topSpec) {
  const baseUv = geo.userData.baseUv;
  const faceGroups = geo.userData.faceGroups || [];
  const uvAttr = geo.attributes.uv;
  const idxAttr = geo.index;

  const topCols = topSpec ? topSpec.cols : 5;
  const topCell = topSpec ? topSpec.cellPx : 112;
  const topW = topSpec ? topSpec.width : topCols * topCell;
  const topH = topSpec ? topSpec.height : topCols * topCell;

  for (let g = 0; g < faceGroups.length; g++) {
    const grp = faceGroups[g];
    let u0, u1, v0, v1;
    if (grp.isTop) {
      const col = topSlotIndex % topCols;
      const row = Math.floor(topSlotIndex / topCols);
      const pad = Math.max(1, topCell * 0.008);
      u0 = (col * topCell + pad) / topW;
      u1 = ((col + 1) * topCell - pad) / topW;
      v1 = 1 - (row * topCell + pad) / topH;
      v0 = 1 - ((row + 1) * topCell - pad) / topH;
    } else {
      const faceStr = normalizeFace((sixFaces && sixFaces[grp.faceIdx]) || 'E');
      const slot = GLYPH_INDEX[faceStr] != null ? GLYPH_INDEX[faceStr] : 0;
      const col = slot % SIDE_ATLAS_COLS;
      const row = Math.floor(slot / SIDE_ATLAS_COLS);
      const pad = 1.0;
      u0 = (col * SIDE_ATLAS_CELL + pad) / SIDE_ATLAS_W;
      u1 = ((col + 1) * SIDE_ATLAS_CELL - pad) / SIDE_ATLAS_W;
      v1 = 1 - (row * SIDE_ATLAS_CELL + pad) / SIDE_ATLAS_H;
      v0 = 1 - ((row + 1) * SIDE_ATLAS_CELL - pad) / SIDE_ATLAS_H;
    }

    const seen = new Set();
    for (let k = grp.start; k < grp.start + grp.count; k++) {
      const vi = idxAttr.getX(k);
      if (seen.has(vi)) continue;
      seen.add(vi);
      const bu = baseUv[vi * 2];
      const bv = baseUv[vi * 2 + 1];
      uvAttr.setXY(vi, u0 + bu * (u1 - u0), v0 + bv * (v1 - v0));
    }
  }
  uvAttr.needsUpdate = true;
}

// ── 6. 3D Ambient Workbench Props (Blender 5.2 Sculpted Quartz Cluster, Brass Loupe, Field Journal) ─
function buildAmbientProps(materials, loadedPieces) {
  const propsGroup = new THREE.Group();
  propsGroup.name = 'workbench-props';

  // 1) Sculpted Clear Mount Ida Quartz Crystal Cluster (14 asymmetric spires + inner milky root phantoms on shale, 0.00% amethyst!)
  const quartzGroup = buildPieceGroup(
    'quartz_cluster',
    (m) => {
      if (m.name === 'quartz_crystal') return materials.clearQuartzCrystalMat;
      if (m.name === 'quartz_milky_base') return materials.quartzMilkyBaseMat;
      return materials.shaleMatrixMat;
    },
    { castShadow: (matName) => matName !== 'quartz_milky_base' },
  );
  quartzGroup.name = 'prop-quartz-cluster';
  quartzGroup.position.set(-TRAY_3D_METRICS.outerSpan * 0.5 - 0.92, 0, -0.38);
  propsGroup.add(quartzGroup);
  loadedPieces.add('quartz_cluster');

  // 2) Sculpted Folding Brass Prospector's Loupe (teardrop casing, slotted pivot pin, 18-flute barrel, biconvex lens)
  const loupeGroup = buildPieceGroup(
    'brass_loupe',
    (m) => {
      if (m.name === 'loupe_glass') return materials.loupeGlassMat;
      if (m.name === 'brass_dark') return materials.brassDarkMat;
      return materials.loupeBrassMat;
    },
    { castShadow: (matName) => matName !== 'loupe_glass', receiveShadow: (matName) => matName !== 'loupe_glass' },
  );
  loupeGroup.name = 'prop-brass-loupe';
  loupeGroup.position.set(TRAY_3D_METRICS.outerSpan * 0.5 + 1.50, 0, -1.68);
  loupeGroup.rotation.y = Math.PI - 0.32;
  propsGroup.add(loupeGroup);
  loadedPieces.add('brass_loupe');

  // 3) Sculpted Saddle-Leather Field Journal & Hexagonal Cedar Drafting Pencil
  // W6-S6-01: Merge 7 static flat-colored matte/detail sub-parts into 1 vertex-colored BufferGeometry
  // (cutting field_journal from 10 meshes / 30 draw calls down to 4 meshes / 12 draw calls!).
  const journalDec = decodePiece('field_journal');
  const notebookGroup = new THREE.Group();
  notebookGroup.name = 'prop-field-notebook';
  const detailMergeColors = {
    journal_pages: 0xd8d0be,
    ribbon_teal: 0x1f5f6b,
    pencil_cedar: 0x754f30,
    pencil_wood: 0xc8a87e,
    pencil_eraser: 0xa85848,
    pencil_graphite: 0x232220,
    brass_dark: 0x3d3120,
  };
  const detailMergeItems = [];
  for (const grp of journalDec.groups) {
    if (grp.name === 'leather_top' || grp.name === 'leather_cover' || grp.name === 'brass_antique') {
      const mat = grp.name === 'leather_top'
        ? materials.journalTopMat
        : grp.name === 'leather_cover'
          ? materials.journalLeatherMat
          : materials.brassMat;
      const m = new THREE.Mesh(cloneDecodedGeo(grp.geo), mat);
      m.name = grp.name;
      m.castShadow = true;
      m.receiveShadow = true;
      notebookGroup.add(m);
    } else {
      detailMergeItems.push({
        geo: grp.geo,
        bakeColorHex: detailMergeColors[grp.name] ?? 0x3d2d20,
      });
    }
  }
  if (detailMergeItems.length > 0) {
    const mergedDetails = new THREE.Mesh(mergeBakedGeometries(detailMergeItems), materials.journalDetailsMat);
    mergedDetails.name = 'journal_details_merged';
    mergedDetails.castShadow = true;
    mergedDetails.receiveShadow = true;
    notebookGroup.add(mergedDetails);
  }
  notebookGroup.position.set(TRAY_3D_METRICS.outerSpan * 0.5 + 1.48, 0, 0.90);
  notebookGroup.scale.setScalar(1.689);
  notebookGroup.rotation.y = 0.05;
  propsGroup.add(notebookGroup);
  loadedPieces.add('field_journal');

  return {
    propsGroup,
    quartzGroup,
    loupeGroup,
    notebookGroup,
  };
}

// ── 7. Main 3D Tabletop Renderer Factory ─────────────────────────────────────
export function createBoard3DRenderer(options = {}) {
  const canvas = options.canvas || null;
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const win = options.window || (typeof window !== 'undefined' ? window : null);
  const clock = options.clock || gameClock;
  const rig = options.rig || null;
  const particles = options.particles || null;
  const onContextLost = typeof options.onContextLost === 'function' ? options.onContextLost : null;
  const onContextRestored = typeof options.onContextRestored === 'function' ? options.onContextRestored : null;
  const onSlowFrames = typeof options.onSlowFrames === 'function' ? options.onSlowFrames : null;

  const probeResult = probe(options.forceWebGL, win);
  if (!canvas || !doc || !probeResult.ok) {
    return {
      ok: false,
      reason: !canvas ? 'no-canvas' : !doc ? 'no-dom' : probeResult.why,
      probeResult,
    };
  }
  if (!getMeshCatalog()) {
    return {
      ok: false,
      reason: 'meshes-not-loaded',
      probeResult,
    };
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
    });
  } catch (e) {
    return { ok: false, reason: 'context', probeResult, error: String(e?.message || e) };
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  let currentQualityTier = options.qualityTier === 'high' ? 'high' : 'ultra';
  const baseTransmissionScaleForTier = (tier) => (tier === 'ultra' ? 0.28 : 0.24);
  renderer.transmissionResolutionScale = baseTransmissionScaleForTier(currentQualityTier);
  const getQualityConfig = () => QUALITY_TIERS[currentQualityTier];
  const maxGpuAniso = renderer?.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
  const currentAniso = () => Math.min(getQualityConfig().maxAnisotropy, maxGpuAniso);

  const watchdog = createFrameWatchdog();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x142117); // deep Ouachita pine-shadow outer backdrop

  // Offline Zero-Warning Ouachita Porch Studio Reflection Probe (CubeUV DataTexture — zero PMREM/X4122!)
  const studioEnvTex = buildOuachitaStudioEnvTexture();
  scene.environment = studioEnvTex;
  scene.environmentIntensity = getQualityConfig().envScale;

  // Material & texture registries for live quality switching and leak-free disposal
  const envMaterialBindings = [];
  const bumpBindings = [];
  const anisoTextures = new Set();
  const loadedPieces = new Set();

  const registerEnvMat = (mat, baseEnv) => {
    mat.envMap = studioEnvTex;
    mat.envMapIntensity = baseEnv * getQualityConfig().envScale;
    envMaterialBindings.push({ mat, baseEnv });
    return mat;
  };
  const registerBumpMat = (mat, getTex, bumpScale) => {
    const binding = { mat, getTex, bumpScale };
    bumpBindings.push(binding);
    mat.bumpScale = bumpScale;
    mat.bumpMap = getQualityConfig().useBumpMaps ? getTex() : null;
    return mat;
  };
  const trackTex = (tex) => {
    if (tex) anisoTextures.add(tex);
    return tex;
  };
  const swapTex = (oldTex, newTex) => {
    if (oldTex) {
      anisoTextures.delete(oldTex);
      oldTex.dispose();
    }
    if (newTex) anisoTextures.add(newTex);
    return newTex;
  };

  // W3-P-N02: Pre-allocate compact R8 (1 B/px) + DEPTH_COMPONENT24 (3 B/px) shadow render target
  // instead of stock WebGLShadowMap's unused RGBA8 (4 B/px) + DEPTH_COMPONENT24 (3 B/px), saving
  // 12 MiB real GPU VRAM on Ultra 2048^2 and 3 MiB on High 1024^2 with identical PCF shadows.
  const disposeShadowTarget = (shadow) => {
    if (!shadow) return;
    if (shadow.map) {
      if (shadow.map.depthTexture) {
        shadow.map.depthTexture.dispose();
        shadow.map.depthTexture = null;
      }
      shadow.map.dispose();
      shadow.map = null;
    }
    if (shadow.mapPass) {
      if (shadow.mapPass.depthTexture) {
        shadow.mapPass.depthTexture.dispose();
        shadow.mapPass.depthTexture = null;
      }
      shadow.mapPass.dispose();
      shadow.mapPass = null;
    }
  };
  const allocateCompactShadowMap = (light, size) => {
    const sm = Math.max(1, Math.round(Number(size) || 1024));
    disposeShadowTarget(light.shadow);
    const rt = new THREE.WebGLRenderTarget(sm, sm, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
    });
    const dt = new THREE.DepthTexture(sm, sm, THREE.UnsignedIntType);
    dt.name = `${light.name || 'keyLight'}.shadowMap`;
    dt.format = THREE.DepthFormat;
    dt.compareFunction = THREE.LessEqualCompare;
    dt.minFilter = THREE.LinearFilter;
    dt.magFilter = THREE.LinearFilter;
    rt.depthTexture = dt;
    light.shadow.mapSize.set(sm, sm);
    light.shadow.map = rt;
    light.shadow.needsUpdate = true;
    return rt;
  };

  // Camera
  const camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.fovDesktop, 1, CAMERA_CONFIG.near, CAMERA_CONFIG.far);

  // Title-Harmonized 4-Light Ouachita Workbench Rig paired with CPU HalfFloat HDR CubeUV Probe (W6-S4-01):
  // 1) Dappled Ouachita porch sky-to-pine-shadow HemisphereLight (clean daylight sky + deep pine bench bounce)
  const hemiLight = new THREE.HemisphereLight(0xf6f6ee, 0x1a261c, 0.80);
  scene.add(hemiLight);

  // 2) Warm 315-deg NW golden lantern/sunbeam SpotLight centered on sluice tray & props with natural pool falloff
  const keyLight = new THREE.SpotLight(0xfff1dc, 4.05, 28, 0.50, 0.80, 0.42);
  keyLight.name = 'keyLight';
  keyLight.position.set(-4.2, 13.4, -4.4);
  keyLight.target.position.set(0.08, 0.1, 0.10);
  keyLight.castShadow = true;
  const smInit = getQualityConfig().shadowMapSize;
  allocateCompactShadowMap(keyLight, smInit);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 32;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.022;
  keyLight.shadow.radius = getQualityConfig().shadowRadius;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // 3) Crisp Cool SE Ouachita Mountain-Sky Fill (clear-quartz facet depth & true #174A54 Vein teal, 0.00% amethyst)
  const fillLight = new THREE.DirectionalLight(0xccebf6, 0.68);
  fillLight.position.set(6.5, 6.2, 6.8);
  scene.add(fillLight);

  // 4) Warm NE Lantern Rim Light (makes brushed antique brass brackets, 36-flute loupe & crystal tips gleam)
  const rimLight = new THREE.DirectionalLight(0xffe0ad, 0.56);
  rimLight.position.set(4.8, 7.5, -6.2);
  scene.add(rimLight);

  // Shared Procedural PBR Micro-Textures (fallback prior to Cycles assets/pbr/* hydration & ?art=0 graybox)
  const aniso0 = currentAniso();
  let cedarRoughTex = trackTex(buildCedarRoughnessTex(doc, renderer, aniso0));
  let cedarBumpTex = trackTex(buildCedarBumpTex(doc, renderer, aniso0));
  let cedarWallTex = trackTex(buildCedarWallDiffuse(doc, renderer, aniso0));
  let brassTex = trackTex(buildMatteBrassTex(doc, renderer, aniso0));
  let brassRoughTex = trackTex(buildBrassRoughnessTex(doc, renderer, aniso0));
  let leatherBumpTex = trackTex(buildLeatherBumpTex(doc, renderer, aniso0));
  const classicPlateTex = trackTex(buildClassicNameplateTex(doc, renderer, aniso0));
  let notebookCoverTex = trackTex(buildNotebookCoverTex(doc, renderer, aniso0));
  let compassDialTex = trackTex(buildCompassDialTex(doc, renderer, false, aniso0));
  const lidCompassDialTex = trackTex(buildCompassDialTex(doc, renderer, true, aniso0));
  let floorBumpTex = getQualityConfig().useBumpMaps
    ? trackTex(buildPocketFloorBumpTex(doc, renderer, 4, aniso0))
    : null;

  const tableMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: trackTex(buildCedarTableDiffuse(doc, renderer, options.tableArtImage || null, aniso0)),
        roughnessMap: cedarRoughTex,
        roughness: 0.84,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.tableCedar,
    ),
    () => cedarBumpTex,
    0.012,
  );
  const tableMesh = new THREE.Mesh(createHarmonizedBenchGeometry(20, 14, 24, 18), tableMat);
  tableMesh.rotation.x = -Math.PI * 0.5;
  tableMesh.receiveShadow = true;
  scene.add(tableMesh);

  // W6-S4-05 / W3-P-N02: Lazily allocate portrait edge-feather vignette ONLY when portrait/compact feather is active
  let portraitFeatherTex = null;
  const portraitFeatherMat = new THREE.MeshBasicMaterial({
    map: null,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const portraitFeatherMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 9.6), portraitFeatherMat);
  portraitFeatherMesh.rotation.x = -Math.PI * 0.5;
  portraitFeatherMesh.position.y = 0.002;
  portraitFeatherMesh.visible = false;
  scene.add(portraitFeatherMesh);

  // Handcrafted Mitered Ouachita Cedar, Brushed Brass & Prop PBR Materials (all vertexColors: true for baked crevice AO!)
  const cedarFrameMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: cedarWallTex,
        roughnessMap: cedarRoughTex,
        roughness: 0.78,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.cedarFrame,
    ),
    () => cedarBumpTex,
    0.014,
  );
  const cedarLipMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: cedarWallTex,
        color: 0xdcc4aa,
        roughnessMap: cedarRoughTex,
        roughness: 0.70,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.cedarFrame,
    ),
    () => cedarBumpTex,
    0.011,
  );
  const feltFootMat = new THREE.MeshStandardMaterial({
    color: 0x1f1813,
    roughness: 0.96,
    metalness: 0.0,
    vertexColors: true,
  });
  const brassMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: brassTex,
      roughnessMap: brassRoughTex,
      color: BRASS_PLATE_SURFACE.procPlateColor,
      roughness: BRASS_PLATE_SURFACE.procPlateRoughness,
      metalness: BRASS_PLATE_SURFACE.procPlateMetalness,
      vertexColors: true,
    }),
    ENV_INTENSITIES.brassPlate,
  );
  const brassEscutcheonMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: brassTex,
      roughnessMap: brassRoughTex,
      color: BRASS_PLATE_SURFACE.procEscutcheonColor,
      roughness: BRASS_PLATE_SURFACE.procPlateRoughness,
      metalness: BRASS_PLATE_SURFACE.procPlateMetalness,
      vertexColors: true,
    }),
    ENV_INTENSITIES.brassPlate,
  );
  const brassDarkMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      color: BRASS_PLATE_SURFACE.darkSlotColor,
      roughness: BRASS_PLATE_SURFACE.darkSlotRoughness,
      metalness: BRASS_PLATE_SURFACE.darkSlotMetalness,
      vertexColors: true,
    }),
    ENV_INTENSITIES.brassDark,
  );
  // Warm oiled cedar riffle divider ridge (renders warm cedar R=54..66 / gray<=58 across 4x4 & 5x5)
  const cedarDividerMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: cedarWallTex,
        color: 0x947458,
        emissive: 0x261910,
        emissiveIntensity: 0.54,
        roughness: 0.80,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.cedarFloor,
    ),
    () => cedarBumpTex,
    0.010,
  );
  const cedarDividerLipMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: cedarWallTex,
        color: 0x9c7c5e,
        emissive: 0x22160e,
        emissiveIntensity: 0.46,
        roughness: 0.76,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.cedarFloor,
    ),
    () => cedarBumpTex,
    0.008,
  );

  // Ambient Workbench Prop PBR Materials (W6-S4-01: leatherBumpTex permanently retired from shaleMatrixMat!)
  const shaleMatrixMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f302c,
      roughness: 0.90,
      metalness: 0.03,
      vertexColors: true,
    }),
    ENV_INTENSITIES.cedarFloor,
  );
  // W6-S4-02: Physical IOR 1.544 Mount Ida clear quartz outer crystal shell (strictly 0.00% amethyst!)
  const clearQuartzCrystalMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xfcfeff,
      emissive: 0x182625,
      emissiveIntensity: 0.24,
      roughness: 0.05,
      metalness: 0.0,
      transmission: 0.78,
      ior: 1.544,
      thickness: 0.65,
      attenuationColor: new THREE.Color(0xf8fdfc),
      attenuationDistance: 1.8,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      specularIntensity: 1.0,
      transparent: false,
      vertexColors: true,
    }),
    ENV_INTENSITIES.quartzCluster,
  );
  // W6-S4-02: Inner translucent milky-white quartz root phantom core refracted through clearQuartzCrystalMat
  const quartzMilkyBaseMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf2f8f6,
      emissive: 0x22302e,
      emissiveIntensity: 0.28,
      roughness: 0.24,
      metalness: 0.0,
      ior: 1.544,
      clearcoat: 0.85,
      clearcoatRoughness: 0.10,
      vertexColors: true,
    }),
    0.58,
  );
  const loupeBrassMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: brassTex,
      roughnessMap: brassRoughTex,
      color: BRASS_PLATE_SURFACE.procLoupeColor,
      roughness: BRASS_PLATE_SURFACE.procLoupeRoughness,
      metalness: BRASS_PLATE_SURFACE.procLoupeMetalness,
      vertexColors: true,
    }),
    ENV_INTENSITIES.loupeBrass,
  );
  // W6-S4-02: Physical optical crown-glass biconvex lens (transmission >= 0.90, ior: 1.52) refracting dark bench planks!
  const loupeGlassMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4fbf9,
      roughness: 0.03,
      metalness: 0.0,
      transmission: 0.94,
      ior: 1.52,
      thickness: 0.36,
      attenuationColor: new THREE.Color(0xf2faf8),
      attenuationDistance: 2.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      specularIntensity: 1.0,
      transparent: false,
      opacity: 1.0,
    }),
    ENV_INTENSITIES.loupeGlass,
  );
  // W6-S4-02: Enameled North compass dial & domed watch-glass crystal
  const compassDialMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      map: compassDialTex,
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.78,
      clearcoatRoughness: 0.08,
      vertexColors: true,
    }),
    0.35,
  );
  const compassGlassMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xf0f8f6,
      roughness: 0.03,
      metalness: 0.0,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    }),
    ENV_INTENSITIES.loupeGlass,
  );
  const journalLeatherMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        color: 0x3d2d20,
        roughness: 0.78,
        metalness: 0.03,
        vertexColors: true,
      }),
      ENV_INTENSITIES.leather,
    ),
    () => leatherBumpTex,
    0.018,
  );
  const journalTopMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: notebookCoverTex,
        roughness: 0.74,
        metalness: 0.03,
        vertexColors: true,
      }),
      ENV_INTENSITIES.leather,
    ),
    () => leatherBumpTex,
    0.015,
  );
  // W6-S6-01: Single shared material for merged field_journal pages/ribbon/pencil vertex-colored geometry
  const journalDetailsMat = registerEnvMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.76, metalness: 0.05, vertexColors: true }),
    0.16,
  );

  // Ambient Workbench Props (3 Blender pieces: quartz_cluster, brass_loupe, field_journal)
  const { propsGroup, quartzGroup, loupeGroup, notebookGroup } = buildAmbientProps(
    {
      shaleMatrixMat,
      clearQuartzCrystalMat,
      quartzMilkyBaseMat,
      loupeBrassMat,
      loupeGlassMat,
      brassMat,
      brassDarkMat,
      journalLeatherMat,
      journalTopMat,
      journalDetailsMat,
    },
    loadedPieces,
  );
  scene.add(propsGroup);

  // ── Deep 3D Handcrafted Cedar Sluice Container (Blender `sluice_tray` + `sluice_hardware`) ──
  const trayGroup = new THREE.Group();
  trayGroup.name = 'cedar-sluice-tray';
  scene.add(trayGroup);

  const outerSpan = TRAY_3D_METRICS.outerSpan;
  const wallH = TRAY_3D_METRICS.wallHeight;
  const halfOuter = outerSpan * 0.5;

  // Inner pocket floor slab material (recessed conduit grooves + 4-8% corner settling dust)
  const floorMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: trackTex(buildPocketFloorTex(doc, renderer, 4, aniso0)),
        roughness: 0.88,
        metalness: 0.0,
        vertexColors: true,
      }),
      ENV_INTENSITIES.cedarFloor,
    ),
    () => floorBumpTex,
    0.022,
  );

  // Piece 3: Blender mitered cedar sluice_tray (frame, lip, pocket floor, 4 felt-tipped brass feet)
  const sluiceTrayMesh = buildPieceGroup('sluice_tray', (m) => {
    switch (m.name) {
      case 'cedar_floor': return floorMat;
      case 'cedar_lip': return cedarLipMat;
      case 'brass_antique': return brassMat;
      case 'felt_foot': return feltFootMat;
      default: return cedarFrameMat;
    }
  });
  trayGroup.add(sluiceTrayMesh);
  loadedPieces.add('sluice_tray');

  // Piece 4: Blender sluice_hardware (4 corner L-brackets, 8 slotted screws, fluted lid tracks, 36-seg glazed compass, South escutcheon)
  const sluiceHardwareMesh = buildPieceGroup(
    'sluice_hardware',
    (m) => {
      if (m.name === 'brass_dark') return brassDarkMat;
      if (m.name === 'brass_escutcheon') return brassEscutcheonMat;
      if (m.name === 'compass_dial') return compassDialMat;
      if (m.name === 'compass_glass') return compassGlassMat;
      return brassMat;
    },
    {
      castShadow: (matName) => matName !== 'compass_glass',
      receiveShadow: (matName) => matName !== 'compass_glass',
    },
  );
  let escutcheonMesh = null;
  for (const ch of sluiceHardwareMesh.children) {
    if (ch.name === 'brass_escutcheon') {
      escutcheonMesh = ch;
      escutcheonMesh.visible = false;
    }
  }
  trayGroup.add(sluiceHardwareMesh);
  loadedPieces.add('sluice_hardware');

  // NK-06 Pure Classic 'CLEAR QUARTZ' recessed nameplate seated cleanly inside Blender brass_escutcheon
  const classicPlateMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: classicPlateTex,
      roughness: 0.44,
      metalness: 0.20,
    }),
    0.25,
  );
  const classicPlate = new THREE.Mesh(new THREE.PlaneGeometry(1.54, 0.22), classicPlateMat);
  classicPlate.position.set(0, 0.315, halfOuter + 0.012);
  classicPlate.visible = false;
  trayGroup.add(classicPlate);

  // Off-Cube Last-Light Outer Dusk Ochre Rim Strip (CD-WF3-06: strictly off-cube, 0% quartz tint)
  const lastLightRimMat = new THREE.MeshBasicMaterial({
    color: 0xf0b24a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const lastLightGroup = new THREE.Group();
  lastLightGroup.visible = false;
  const llThick = 0.045;
  const llY = wallH + 0.048;
  for (const [w, d, x, z] of [
    [outerSpan + 0.04, llThick, 0, -halfOuter - 0.01],
    [outerSpan + 0.04, llThick, 0, halfOuter + 0.01],
    [llThick, outerSpan + 0.04, -halfOuter - 0.01, 0],
    [llThick, outerSpan + 0.04, halfOuter + 0.01, 0],
  ]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lastLightRimMat);
    strip.rotation.x = -Math.PI * 0.5;
    strip.position.set(x, llY, z);
    lastLightGroup.add(strip);
  }
  trayGroup.add(lastLightGroup);

  // Dynamic Sub-Groups inside trayGroup
  const dividersGroup = new THREE.Group();
  const conduitsGroup = new THREE.Group();
  const cubesGroup = new THREE.Group();
  const focusRingGroup = new THREE.Group();
  const glintBracketGroup = new THREE.Group();
  const pocketEchoGroup = new THREE.Group();
  trayGroup.add(dividersGroup, conduitsGroup, glintBracketGroup, pocketEchoGroup, cubesGroup, focusRingGroup);

  // Piece 6: Sliding/Lifting 100%-Opaque Blender `sluice_lid` (7 physical slats, dedicated unlettered mitered frame,
  // upright inlaid Daily nameplate on slat #1, brass glides, compass medallion, arched pull handle).
  // Low-key roughness & minimal envMapIntensity strictly keep Pause Veil maxGray < 120 (CD-WF1-13 / CD-WF4-05).
  const initDailyDateStr = typeof options.dailyDateStr === 'string' ? options.dailyDateStr : '';
  const veilGroup = new THREE.Group();
  veilGroup.name = 'sluice-veil-cover';
  const veilTopMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: trackTex(buildVeilCoverTex(doc, renderer, aniso0)),
        roughnessMap: cedarRoughTex,
        roughness: 0.88,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.veilCedar,
    ),
    () => cedarBumpTex,
    0.010,
  );
  // W6-S4-04: Dedicated unlettered mitered outer frame material (cedar_lid_frame — never carries Daily text!)
  const veilFrameMat = registerBumpMat(
    registerEnvMat(
      new THREE.MeshStandardMaterial({
        map: cedarWallTex,
        color: 0x9c8e80,
        roughnessMap: cedarRoughTex,
        roughness: 0.88,
        metalness: 0.02,
        vertexColors: true,
      }),
      ENV_INTENSITIES.veilCedar,
    ),
    () => cedarBumpTex,
    0.010,
  );
  // W6-S4-04 / W3-P-N02: Dedicated upright center inlaid Daily nameplate material (allocated ONLY for Daily Dig!)
  const veilDailyPlateMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: initDailyDateStr ? trackTex(buildDailyLidPlateTex(doc, renderer, initDailyDateStr, aniso0)) : null,
      roughness: 0.82,
      metalness: 0.04,
      vertexColors: true,
    }),
    ENV_INTENSITIES.veilCedar,
  );
  const veilGrooveMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      color: 0x201812,
      roughness: 0.94,
      metalness: 0.0,
      vertexColors: true,
    }),
    0.05,
  );
  const veilBrassMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: brassTex,
      color: LID_COVER_SURFACE.veilBrassColor,
      roughness: LID_COVER_SURFACE.veilBrassRoughness,
      metalness: LID_COVER_SURFACE.veilBrassMetalness,
      vertexColors: true,
    }),
    ENV_INTENSITIES.veilBrass,
  );
  const veilDailyFrameMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: brassTex,
      color: 0x766142,
      roughness: 0.62,
      metalness: 0.28,
      vertexColors: true,
    }),
    ENV_INTENSITIES.veilBrass,
  );
  const veilDarkBrassMat = new THREE.MeshStandardMaterial({
    color: 0x261d12,
    roughness: 0.78,
    metalness: 0.25,
    vertexColors: true,
  });
  // W6-S4-02 / W3-S2-05: Deep fired-enamel compass dial & clear low-veil optical dome on sluice_lid (strictly maxGray < 120!)
  const lidCompassDialMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      map: lidCompassDialTex,
      roughness: LID_COVER_SURFACE.dialRoughness,
      metalness: LID_COVER_SURFACE.dialMetalness,
      vertexColors: true,
    }),
    LID_COVER_SURFACE.dialEnvIntensity,
  );
  const lidCompassGlassMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      color: LID_COVER_SURFACE.glassColor,
      roughness: LID_COVER_SURFACE.glassRoughness,
      metalness: 0.0,
      ior: 1.52,
      clearcoat: LID_COVER_SURFACE.glassClearcoat,
      clearcoatRoughness: LID_COVER_SURFACE.glassClearcoatRoughness,
      transparent: true,
      opacity: LID_COVER_SURFACE.glassOpacity,
      depthWrite: false,
    }),
    LID_COVER_SURFACE.glassEnvIntensity,
  );
  const sluiceLidMesh = buildPieceGroup(
    'sluice_lid',
    (m) => {
      switch (m.name) {
        case 'cedar_lid': return veilTopMat;
        case 'cedar_lid_frame': return veilFrameMat;
        case 'cedar_lid_plate': return veilDailyPlateMat;
        case 'cedar_lid_groove': return veilGrooveMat;
        case 'brass_veil': return veilBrassMat;
        case 'brass_veil_plate': return veilDailyFrameMat;
        case 'brass_dark': return veilDarkBrassMat;
        case 'lid_compass_dial': return lidCompassDialMat;
        case 'lid_compass_glass': return lidCompassGlassMat;
        default: return veilTopMat;
      }
    },
    {
      castShadow: (matName) => matName !== 'lid_compass_glass',
      receiveShadow: (matName) => matName !== 'lid_compass_glass',
    },
  );
  applySluiceLidSurfaceVariation(sluiceLidMesh);
  let lidDailyPlateMesh = null;
  let lidDailyFrameMesh = null;
  for (const ch of sluiceLidMesh.children) {
    if (ch.name === 'cedar_lid_plate') {
      lidDailyPlateMesh = ch;
      lidDailyPlateMesh.visible = Boolean(initDailyDateStr);
    } else if (ch.name === 'brass_veil_plate') {
      lidDailyFrameMesh = ch;
      lidDailyFrameMesh.visible = Boolean(initDailyDateStr);
    }
  }
  // Seat lid bottom cleanly inside sluice_tray's recessed 0.542 rabbet (veilBaseY 0.61 - 0.065 = 0.545)
  sluiceLidMesh.position.y = -0.065;
  veilGroup.add(sluiceLidMesh);
  // W3-S3-07: Counter-rotating upright pivot keeps Daily nameplate legible upright at all 4 tray rotations
  // while slats, pull handle, and compass medallion follow the turned tray!
  const veilDailyUprightPivot = new THREE.Group();
  veilDailyUprightPivot.name = 'sluice-veil-daily-upright';
  veilDailyUprightPivot.position.y = -0.065;
  if (lidDailyPlateMesh) veilDailyUprightPivot.add(lidDailyPlateMesh);
  if (lidDailyFrameMesh) veilDailyUprightPivot.add(lidDailyFrameMesh);
  veilGroup.add(veilDailyUprightPivot);
  veilGroup.position.set(0, TRAY_3D_METRICS.veilBaseY, 0);
  trayGroup.add(veilGroup);
  loadedPieces.add('sluice_lid');

  // Piece 10: 3D Z-Layer 2.5 Pocket-Confined Shimmer Motes (3 distinct silhouettes matching particles.js MOTE_SHAPES; W4-S3-05)
  //   0: CHAMFERED_RHOMBUS — Blender double-terminated hexagonal `crystal_mote` laid in XZ plane
  //   1: SPARK_4PT         — sculpted 4-point Novaculite Rose Specimen star
  //   2: MATTE_SPECK       — flat matte Ouachita shale chip
  const moteRhombusGeo = buildCenteredMoteGeometry();
  const moteSparkGeo = buildSpark4PtMoteGeometry();
  const moteSpeckGeo = buildMatteSpeckMoteGeometry();
  const moteRhombusMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x243434,
      emissiveIntensity: 0.45,
      roughness: 0.16,
      metalness: 0.05,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
    ENV_INTENSITIES.moteQuartz,
  );
  const moteSparkMat = registerEnvMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x3b2422,
      emissiveIntensity: 0.48,
      roughness: 0.18,
      metalness: 0.06,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
    ENV_INTENSITIES.moteQuartz,
  );
  const moteSpeckMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x161816,
    emissiveIntensity: 0.08,
    roughness: 0.90,
    metalness: 0.02,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const moteRhombusInst = new THREE.InstancedMesh(moteRhombusGeo, moteRhombusMat, PARTICLES.poolSize);
  const moteSparkInst = new THREE.InstancedMesh(moteSparkGeo, moteSparkMat, PARTICLES.poolSize);
  const moteSpeckInst = new THREE.InstancedMesh(moteSpeckGeo, moteSpeckMat, PARTICLES.poolSize);
  for (const mi of [moteRhombusInst, moteSparkInst, moteSpeckInst]) {
    mi.count = 0;
    mi.visible = false;
    mi.castShadow = false;
    mi.receiveShadow = false;
    mi.frustumCulled = false;
    trayGroup.add(mi);
  }
  loadedPieces.add('crystal_mote');

  // Dual Quartz Face Atlases (2 GPU textures total, strictly <= 2.0 MiB CD-WF3-10!)
  const sideAtlasCanvas = makeCanvas(doc, SIDE_ATLAS_W, SIDE_ATLAS_H);
  const sideAtlasCtx = sideAtlasCanvas.getContext('2d');
  const sideAtlasTex = trackTex(makeTexture(sideAtlasCanvas, renderer, true, aniso0));
  // W6-S1-04: Tiny 64x64 frosted translucent quartz side texture for settled cubes (<= 1.35:1, zero bold decoy letters)
  const settledSideCanvas = buildSettledQuartzSideCanvas(doc);
  const settledSideTex = trackTex(makeTexture(settledSideCanvas, renderer, true, aniso0));

  const initGridSize = options.gridSize === 5 ? 5 : 4;
  let rawDpr = Number(options.dpr ?? (win?.devicePixelRatio || 1));
  if (!Number.isFinite(rawDpr) || rawDpr <= 0) rawDpr = 1;
  const computeQualityDpr = (d) => Math.min(getEffectiveDpr(d), getQualityConfig().dprCap);
  const initDpr = computeQualityDpr(rawDpr);

  let topAtlasSpec = computeTopAtlasSpec(initGridSize, 72, initDpr, false);
  let crownBaseCanvas = makeCanvas(doc, topAtlasSpec.crownBaseWidth, topAtlasSpec.crownBaseHeight);
  let crownBaseCtx = crownBaseCanvas.getContext('2d');
  let crownBaseTex = trackTex(makeTexture(crownBaseCanvas, renderer, true, aniso0));

  let topAtlasCanvas = makeCanvas(doc, topAtlasSpec.width, topAtlasSpec.height);
  let topAtlasCtx = topAtlasCanvas.getContext('2d');
  let topAtlasTex = trackTex(makeTexture(topAtlasCanvas, renderer, true, aniso0));

  let badgeAtlasCanvas = makeCanvas(doc, topAtlasSpec.badgeWidth, topAtlasSpec.badgeHeight);
  let badgeAtlasCtx = badgeAtlasCanvas.getContext('2d');
  let badgeAtlasTex = trackTex(makeTexture(badgeAtlasCanvas, renderer, true, aniso0));

  // Blender `quartz_cube` 3-material-slot setup (W6-S6-01 instanced with per-instance atlas UV shaders):
  // [0] quartz_sides (full 6-face sibling letters mid-tumble -> frosted translucent quartz once seated per W6-S1-04)
  // [1] quartz_bevel (refractive clearcoat rim), [2] quartz_top (glare-free crown)
  const sideQuartzMat = applyInstancedSideUvShader(
    registerEnvMat(
      new THREE.MeshPhysicalMaterial({
        map: sideAtlasTex,
        roughness: 0.34,
        metalness: 0.02,
        clearcoat: 0.48,
        clearcoatRoughness: 0.22,
        vertexColors: true,
      }),
      ENV_INTENSITIES.quartzSides,
    ),
    'hsg-inst-side-tumble-uv-v1',
  );
  const sideQuartzSettledMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      map: settledSideTex,
      roughness: QUARTZ_SHOULDER_OPTICS.sideRoughness,
      metalness: 0.0,
      transmission: QUARTZ_SHOULDER_OPTICS.sideTransmission,
      ior: QUARTZ_SHOULDER_OPTICS.sideIor,
      thickness: QUARTZ_SHOULDER_OPTICS.sideThickness,
      attenuationColor: new THREE.Color(QUARTZ_SHOULDER_OPTICS.sideAttenuationColor),
      attenuationDistance: QUARTZ_SHOULDER_OPTICS.sideAttenuationDistance,
      clearcoat: QUARTZ_SHOULDER_OPTICS.sideClearcoat,
      clearcoatRoughness: QUARTZ_SHOULDER_OPTICS.sideClearcoatRoughness,
      specularIntensity: 1.0,
      transparent: false,
      vertexColors: true,
    }),
    ENV_INTENSITIES.quartzSides,
  );
  const sideQuartzDimMat = new THREE.MeshStandardMaterial({
    map: settledSideTex,
    color: 0x9ea39b,
    roughness: 0.94,
    metalness: 0.0,
    envMap: studioEnvTex,
    envMapIntensity: ENV_INTENSITIES.matteDim,
    vertexColors: true,
  });
  // W6-S4-02 & W1-S5-07: Physical IOR 1.544 refractive lapidary clear-quartz cube shoulders (NOT top letter crown; 0.00% amethyst!)
  const bevelQuartzMat = registerEnvMat(
    new THREE.MeshPhysicalMaterial({
      color: QUARTZ_SHOULDER_OPTICS.bevelColor,
      roughness: QUARTZ_SHOULDER_OPTICS.bevelRoughness,
      metalness: 0.0,
      transmission: 0.60,
      ior: 1.544,
      thickness: QUARTZ_SHOULDER_OPTICS.bevelThickness,
      attenuationColor: new THREE.Color(QUARTZ_SHOULDER_OPTICS.bevelAttenuationColor),
      attenuationDistance: QUARTZ_SHOULDER_OPTICS.bevelAttenuationDistance,
      clearcoat: QUARTZ_SHOULDER_OPTICS.bevelClearcoat,
      clearcoatRoughness: QUARTZ_SHOULDER_OPTICS.bevelClearcoatRoughness,
      specularIntensity: 1.0,
      transparent: false,
      vertexColors: true,
    }),
    ENV_INTENSITIES.quartzBevel,
  );
  // CD-WF2-03 & CD-WF3-06: strictly flat-matte #969B93/#9FA49C Assay-Dim bevel (zero specular rim brightness!)
  const bevelQuartzDimMat = new THREE.MeshStandardMaterial({
    color: 0x989d95,
    roughness: 0.96,
    metalness: 0.0,
    envMap: studioEnvTex,
    envMapIntensity: ENV_INTENSITIES.matteDim,
  });
  // Ruling 21 + W3-S1-01: quartz_top rigid crown base (envMapIntensity <= 0.10 -> zero glare washout)
  const topQuartzMat = applyInstancedTopUvShader(
    registerEnvMat(
      new THREE.MeshPhysicalMaterial({
        map: crownBaseTex,
        emissive: 0xffffff,
        emissiveMap: crownBaseTex,
        emissiveIntensity: 0.28,
        roughness: 0.66,
        metalness: 0.0,
        clearcoat: 0.10,
        clearcoatRoughness: 0.48,
        vertexColors: true,
      }),
      ENV_INTENSITIES.quartzTop,
    ),
    'hsg-inst-top-active-uv-v1',
  );
  // Flat-matte 100%-opaque #969B93 inactive Assay top crown base (CD-WF2-03, exact rgb(150,155,147))
  const topQuartzDimMat = applyInstancedTopUvShader(
    new THREE.MeshBasicMaterial({
      map: crownBaseTex,
      toneMapped: false,
    }),
    'hsg-inst-top-dim-uv-v1',
  );
  // W3-S1-01: Separated masked ink layer (glyph + orientation underline) rotated independently in Aligned mode
  const topInkActiveMat = applyInstancedRotatedOverlayShader(
    new THREE.MeshBasicMaterial({
      map: topAtlasTex,
      transparent: true,
      alphaTest: 0.01,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    }),
    'hsg-inst-top-ink-active-v1',
  );
  const topInkDimMat = applyInstancedRotatedOverlayShader(
    new THREE.MeshBasicMaterial({
      map: topAtlasTex,
      transparent: true,
      alphaTest: 0.01,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    }),
    'hsg-inst-top-ink-dim-v1',
  );
  // W3-S1-01: Separated masked screen-upright badge layer (vein multiplier + Assay step pills)
  const topBadgeMat = applyInstancedRotatedOverlayShader(
    new THREE.MeshBasicMaterial({
      map: badgeAtlasTex,
      transparent: true,
      alphaTest: 0.01,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      toneMapped: false,
    }),
    'hsg-inst-top-badge-v1',
  );

  // Piece 2 (`vein_collar`) PBR Materials: faceted translucent-sheen mineral-jade bezel (#174A54 warm-light compensated, IOR 1.544, >= 4.5:1) + brilliant corner pips
  const veinMineralMat = applyInstancedVeinGleamShader(
    registerEnvMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x044454,
        emissive: 0x022c38,
        emissiveIntensity: 0.36,
        roughness: 0.36,
        metalness: 0.0,
        ior: 1.544,
        clearcoat: 0.35,
        clearcoatRoughness: 0.24,
        vertexColors: true,
      }),
      ENV_INTENSITIES.veinMineral,
    ),
    'hsg-inst-vein-mineral-gleam-v1',
    1.7222,
    [0.032, 0.21, 0.24],
  );
  const veinMineralDimMat = new THREE.MeshStandardMaterial({
    color: 0x5d6766,
    roughness: 0.95,
    metalness: 0.0,
    envMap: studioEnvTex,
    envMapIntensity: ENV_INTENSITIES.matteDim,
  });
  const veinPipMat = applyInstancedVeinGleamShader(
    registerEnvMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf4f8f7,
        emissive: 0x183c40,
        emissiveIntensity: 0.26,
        roughness: 0.09,
        metalness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        reflectivity: 0.96,
        vertexColors: true,
      }),
      ENV_INTENSITIES.veinPip,
    ),
    'hsg-inst-vein-pip-gleam-v1',
    4.4231,
    [0.12, 0.48, 0.52],
  );

  // ── Internal State ─────────────────────────────────────────────────────────
  const state = {
    gridSize: options.gridSize === 5 ? 5 : 4,
    spec: computeTray3DGridSpec(options.gridSize === 5 ? 5 : 4),
    faces: Array.isArray(options.faces) ? options.faces.map(normalizeFace) : [],
    cubeFaces: Array.isArray(options.cubeFaces) ? options.cubeFaces.map((f) => f.map(normalizeFace)) : [],
    cubeOrientations: Array.isArray(options.cubeOrientations) ? options.cubeOrientations.map(normalizeOrientationAngle) : [],
    orientationMode: options.orientationMode === 'aligned' ? 'aligned' : 'random',
    veinIndices: Array.isArray(options.veinIndices) ? [...options.veinIndices] : [],
    ruleset: options.ruleset === 'classic' ? 'classic' : 'quartz',
    dailyDateStr: typeof options.dailyDateStr === 'string' ? options.dailyDateStr : '',
    seed: normalizeSeed(options.seed ?? 1),
    rotation: 0,
    tracePath: [],
    assayPath: [],
    assayPathIsSpecimen: false,
    focusedVisualIndex: -1,
    glintCellIndex: -1,
    hoverLogicalIndex: -1,
    highContrast: false,
    isAssay: false,
    veiled: Boolean(options.startVeiled ?? true),
    motionProfile: options.motionProfile === 'reduced' ? 'reduced' : 'full',
  };

  let sideAtlasUnderlineMode = null;
  const crownSlotKeys = new Array(25).fill('');
  const topSlotKeys = new Array(25).fill('');
  const badgeSlotKeys = new Array(25).fill('');
  const crownUvRects = Array.from({ length: 25 }, () => [0.2, 0.2, 0, 0]);
  const topUvRects = Array.from({ length: 25 }, () => [0.2, 0.2, 0, 0]);
  const badgeUvRects = Array.from({ length: 25 }, () => [0.2, 0.2, 0, 0]);
  const clearAllTopSlotKeys = () => {
    crownSlotKeys.fill('');
    topSlotKeys.fill('');
    badgeSlotKeys.fill('');
  };
  const cubeSideSlotTable = Array.from({ length: 25 }, () => [0, 0, 0, 0, 0]);
  const MAX_CUBES = 25;
  const MAX_VEINS = 4;
  const MAX_RIFFLES = 24;
  let cubeSubGeos = null;
  let cubeTopActiveGeo = null;
  let cubeTopDimGeo = null;
  let cubeInkActiveGeo = null;
  let cubeInkDimGeo = null;
  let cubeBadgeGeo = null;
  let cubeSidesTumbleGeo = null;
  let cubeTopActiveUvAttr = null;
  let cubeTopDimUvAttr = null;
  let cubeInkActiveUvAttr = null;
  let cubeInkActiveRotAttr = null;
  let cubeInkDimUvAttr = null;
  let cubeInkDimRotAttr = null;
  let cubeBadgeUvAttr = null;
  let cubeBadgeRotAttr = null;
  let cubeSidesTumbleSlotsA = null;
  let cubeSidesTumbleSlotB = null;
  let cubeSidesSettledInst = null;
  let cubeSidesTumbleInst = null;
  let cubeSidesDimInst = null;
  let cubeBevelActiveInst = null;
  let cubeBevelDimInst = null;
  let cubeTopActiveInst = null;
  let cubeTopDimInst = null;
  let cubeInkActiveInst = null;
  let cubeInkDimInst = null;
  let cubeBadgeInst = null;
  let veinRingActiveInst = null;
  let veinRingDimInst = null;
  let veinPipInst = null;
  let veinRingActiveGleamAttr = null;
  let veinPipGleamAttr = null;
  let veinCollarGeos = null;
  let riffleFrameInst = null;
  let riffleLipInst = null;
  let riffleFrameGeo = null;
  let riffleLipGeo = null;
  let lastConduitKey = '';
  let lastFocusVIdx = -2;
  let lastGlintIdx = -2;
  let lastEchoKey = '';
  const _instMat4 = new THREE.Matrix4();
  const _instPos = new THREE.Vector3();
  const _instQuat = new THREE.Quaternion();
  const _instScale = new THREE.Vector3();
  const _instBodyMat4 = new THREE.Matrix4();
  const _instBodyPos = new THREE.Vector3();
  const _instBodyScale = new THREE.Vector3();

  // Independent 3D Tumble & Rotation Animation State (deterministic under step(ms)!)
  const tumble = {
    active: false,
    elapsedMs: 0,
    durationMs: TUMBLE_3D_DURATION_MS,
    plan: null,
    onComplete: null,
    completeFired: false,
  };
  const tumblePhaseTracker = createTumblePhaseTracker();

  const rotAnim = {
    active: false,
    elapsedMs: 0,
    durationMs: KINEMATICS.TRAY_ROTATE_90_MS,
    startAngle: 0,
    targetAngle: 0,
    currentAngle: 0,
    nextRotation: 0,
    onComplete: null,
  };

  // Camera framing state
  let viewW = Math.max(1, Number(options.width) || canvas.clientWidth || 640);
  let viewH = Math.max(1, Number(options.height) || canvas.clientHeight || 480);
  let viewDpr = initDpr;
  let camPitchDeg = CAMERA_CONFIG.pitchDesktopDeg;
  let camDist = 12;
  let playTray = !!options.playTray;
  let shoulder = 0;
  let lastFraming = { isCompactSquare: false, isPortrait: false, fitHalf: TRAY_3D_METRICS.outerSpan * 0.5 + 0.08 };
  let lastTrayRotScale = 1.0;
  let propsVisibility = { quartz: true, loupe: true, notebook: true };
  let lastPropScaleMetrics = null;

  // Sleeping 0 Hz rAF & telemetry
  let destroyed = false;
  let rafId = null;
  let resizeTimerId = null;
  let bakedAtlasSig = '';
  let inFrame = false;
  let needsNextFrame = false;
  let lastRafTs = null;
  let slowNotified = false;
  let tableArtLoaded = Boolean(options.tableArtImage);
  let pbrTexturesLoaded = false;
  let pbrTextureCount = 0;
  let activeGpuPbrTextureCount = 0;
  let reclaimedHiddenTextureCount = 0;
  let cachedPbrMap = null;
  let deskPbrLoaded = false;
  let pbrCatalogCount = Number.isFinite(options.pbrCatalogCount) && options.pbrCatalogCount > 0 ? Math.round(options.pbrCatalogCount) : 18;
  let pbrGeneration = 1;
  let pbrUploadCount = 0;
  let pbrReleaseCount = 0;
  let pbrStaleIgnoredCount = 0;
  const boundPbrRecords = new Map();
  const stats = {
    renderFrames: 0,
    rafTicks: 0,
    atlasRebuilds: 0,
    shadowBlurCalls: 0,
    lastFrameCubeDraws: 0,
    lastFrameGlyphDraws: 0,
    lastFrameOnQuartzColors: [],
    lastFrameVeiled: true,
    lastFrameFocusRingVisualIndex: -1,
    ghostTraceVisible: false,
    lastFrameRouteOverlay: { ...resolveActiveRouteOverlay({ veiled: true }), conduitSegCount: 0 },
    lastFrameVeinGleamPeak: 0,
    lastFrameVeinGleamCells: {},
    lastFrameBrassGleamPeak: 0,
    lastSubmitMs: 0,
  };

  const requestRaf = (cb) => (win && typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(cb) : null);
  const cancelRaf = (id) => {
    if (id !== null && win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id);
  };

  function getLiveTransmissionConfig() {
    const hasTransmission = Boolean(
      (clearQuartzCrystalMat && clearQuartzCrystalMat.transmission > 0)
      || (loupeGlassMat && loupeGlassMat.transmission > 0)
      || (bevelQuartzMat && bevelQuartzMat.transmission > 0)
      || (sideQuartzSettledMat && sideQuartzSettledMat.transmission > 0),
    );
    const hasMsaaRtt = Boolean(renderer.extensions?.has?.('WEBGL_multisampled_render_to_texture'));
    const transmissionSamples = hasMsaaRtt ? 0 : Math.max(4, Number(renderer.capabilities?.samples) || 4);
    const transmissionHalfFloat = Boolean(
      renderer.extensions?.has?.('EXT_color_buffer_half_float')
      || renderer.extensions?.has?.('EXT_color_buffer_float')
      || true,
    );
    return { hasTransmission, transmissionSamples, transmissionHalfFloat };
  }

  function applyAreaAwareBackingBudget({ forceResize = false } = {}) {
    if (destroyed) return null;
    const smSize = keyLight.shadow?.mapSize?.x || getQualityConfig().shadowMapSize;
    const liveShadowColorFormat = keyLight.shadow?.map?.texture?.format === THREE.RedFormat ? 'R8' : 'RGBA8';
    const txCfg = getLiveTransmissionConfig();
    const solved = solveAreaAwareRenderScale({
      viewW,
      viewH,
      rawDpr,
      tier: currentQualityTier,
      textures: [...anisoTextures, studioEnvTex],
      atlasTextures: [crownBaseTex, topAtlasTex, badgeAtlasTex, sideAtlasTex],
      canvasAtlasVramBytes: topAtlasSpec.totalAtlasBytes,
      shadowMapSize: smSize,
      shadowColorFormat: liveShadowColorFormat,
      shadowDepthBits: 24,
      hasTransmission: txCfg.hasTransmission,
      baseTransmissionScale: baseTransmissionScaleForTier(currentQualityTier),
      transmissionSamples: txCfg.transmissionSamples,
      transmissionHalfFloat: txCfg.transmissionHalfFloat,
    });
    const dprChanged = Math.abs(solved.dpr - viewDpr) > 1e-4;
    viewDpr = solved.dpr;
    renderer.transmissionResolutionScale = solved.transmissionScale;
    if (forceResize || dprChanged || canvas.width !== solved.drawingWidth || canvas.height !== solved.drawingHeight) {
      renderer.setPixelRatio(viewDpr);
      renderer.setSize(viewW, viewH, false);
    }
    return solved;
  }

  // WebGL Context Loss/Restore Guards
  const handleContextLost = (e) => {
    try { e.preventDefault(); } catch {}
    if (destroyed) return;
    pbrGeneration++;
    if (onContextLost) onContextLost(e);
  };
  const handleContextRestored = (e) => {
    if (destroyed) return;
    pbrGeneration++;
    boundPbrRecords.clear();
    allocateCompactShadowMap(keyLight, getQualityConfig().shadowMapSize);
    for (const tex of anisoTextures) tex.needsUpdate = true;
    studioEnvTex.needsUpdate = true;
    applyAreaAwareBackingBudget({ forceResize: true });
    if (cachedPbrMap) setPbrImages(cachedPbrMap, { generation: pbrGeneration });
    renderFrame();
    if (onContextRestored) onContextRestored(e);
  };
  canvas.addEventListener?.('webglcontextlost', handleContextLost, false);
  canvas.addEventListener?.('webglcontextrestored', handleContextRestored, false);

  function estimateCubePx(gridSize, w, h) {
    const minDim = Math.max(120, Math.min(w, h));
    const n = gridSize === 5 ? 5 : 4;
    return (minDim * 0.86) / n;
  }

  function rebuildTopAtlas(force = false) {
    if (destroyed) return false;
    const atlasDpr = computeQualityDpr(rawDpr);
    const nextSpec = computeTopAtlasSpec(state.gridSize, estimateCubePx(state.gridSize, viewW, viewH), atlasDpr, state.isAssay);
    const sig = `${shoulder}|${state.gridSize}|${viewW}x${viewH}|${atlasDpr}|${state.isAssay ? 1 : 0}|${nextSpec.width}x${nextSpec.height}|${nextSpec.crownBaseWidth}|${nextSpec.badgeWidth}`;
    if (!force && sig === bakedAtlasSig) return false;

    const oldCrownTex = crownBaseTex;
    const oldTex = topAtlasTex;
    const oldBadgeTex = badgeAtlasTex;
    topAtlasSpec = nextSpec;

    crownBaseCanvas = makeCanvas(doc, nextSpec.crownBaseWidth, nextSpec.crownBaseHeight);
    crownBaseCtx = crownBaseCanvas.getContext('2d');
    crownBaseTex = swapTex(oldCrownTex, makeTexture(crownBaseCanvas, renderer, true, currentAniso()));

    topAtlasCanvas = makeCanvas(doc, nextSpec.width, nextSpec.height);
    topAtlasCtx = topAtlasCanvas.getContext('2d');
    topAtlasTex = swapTex(oldTex, makeTexture(topAtlasCanvas, renderer, true, currentAniso()));

    badgeAtlasCanvas = makeCanvas(doc, nextSpec.badgeWidth, nextSpec.badgeHeight);
    badgeAtlasCtx = badgeAtlasCanvas.getContext('2d');
    badgeAtlasTex = swapTex(oldBadgeTex, makeTexture(badgeAtlasCanvas, renderer, true, currentAniso()));

    topQuartzMat.map = crownBaseTex;
    topQuartzMat.emissiveMap = crownBaseTex;
    topQuartzMat.needsUpdate = true;
    topQuartzDimMat.map = crownBaseTex;
    topQuartzDimMat.needsUpdate = true;
    topInkActiveMat.map = topAtlasTex;
    topInkActiveMat.needsUpdate = true;
    topInkDimMat.map = topAtlasTex;
    topInkDimMat.needsUpdate = true;
    topBadgeMat.map = badgeAtlasTex;
    topBadgeMat.needsUpdate = true;

    bakedAtlasSig = sig;
    clearAllTopSlotKeys();
    stats.atlasRebuilds++;
    syncCubeFaceUvs();
    return true;
  }

  function repaintSideAtlas(showUnderlines) {
    if (sideAtlasUnderlineMode === showUnderlines) return;
    sideAtlasUnderlineMode = showUnderlines;
    sideAtlasCtx.fillStyle = QUARTZ_STATES.idle.face;
    sideAtlasCtx.fillRect(0, 0, SIDE_ATLAS_W, SIDE_ATLAS_H);
    for (let i = 0; i < GLYPH_FACES.length; i++) {
      const f = GLYPH_FACES[i];
      const col = i % SIDE_ATLAS_COLS;
      const row = Math.floor(i / SIDE_ATLAS_COLS);
      paintQuartzFaceSlot(sideAtlasCtx, col * SIDE_ATLAS_CELL, row * SIDE_ATLAS_CELL, SIDE_ATLAS_CELL, {
        face: f,
        state: 'idle',
        isAssay: false,
        isTopCrown: false,
        showUnderline: showUnderlines && needsOrientationUnderline(f, 'random'),
      });
    }
    sideAtlasTex.needsUpdate = true;
  }

  function applyVeinCollarQuality() {
    const isUltra = getQualityConfig().veinCollarDetail === 'full';
    if (veinRingActiveInst) veinRingActiveInst.castShadow = isUltra;
    if (veinRingDimInst) veinRingDimInst.castShadow = isUltra;
    if (veinPipInst) veinPipInst.castShadow = isUltra;
  }

  function disposeGridInstancedPools() {
    const rmInst = (grp, inst) => {
      if (!inst) return;
      grp.remove(inst);
      if (typeof inst.dispose === 'function') inst.dispose();
    };
    rmInst(dividersGroup, riffleFrameInst);
    rmInst(dividersGroup, riffleLipInst);
    riffleFrameGeo?.dispose();
    riffleLipGeo?.dispose();
    riffleFrameInst = null;
    riffleLipInst = null;
    riffleFrameGeo = null;
    riffleLipGeo = null;

    rmInst(cubesGroup, cubeSidesSettledInst);
    rmInst(cubesGroup, cubeSidesTumbleInst);
    rmInst(cubesGroup, cubeSidesDimInst);
    rmInst(cubesGroup, cubeBevelActiveInst);
    rmInst(cubesGroup, cubeBevelDimInst);
    rmInst(cubesGroup, cubeTopActiveInst);
    rmInst(cubesGroup, cubeTopDimInst);
    rmInst(cubesGroup, cubeInkActiveInst);
    rmInst(cubesGroup, cubeInkDimInst);
    rmInst(cubesGroup, cubeBadgeInst);
    rmInst(cubesGroup, veinRingActiveInst);
    rmInst(cubesGroup, veinRingDimInst);
    rmInst(cubesGroup, veinPipInst);
    cubeSidesSettledInst = null;
    cubeSidesTumbleInst = null;
    cubeSidesDimInst = null;
    cubeBevelActiveInst = null;
    cubeBevelDimInst = null;
    cubeTopActiveInst = null;
    cubeTopDimInst = null;
    cubeInkActiveInst = null;
    cubeInkDimInst = null;
    cubeBadgeInst = null;
    veinRingActiveInst = null;
    veinRingDimInst = null;
    veinPipInst = null;

    cubeTopActiveGeo?.dispose();
    cubeTopDimGeo?.dispose();
    cubeInkActiveGeo?.dispose();
    cubeInkDimGeo?.dispose();
    cubeBadgeGeo?.dispose();
    cubeSidesTumbleGeo?.dispose();
    cubeTopActiveGeo = null;
    cubeTopDimGeo = null;
    cubeInkActiveGeo = null;
    cubeInkDimGeo = null;
    cubeBadgeGeo = null;
    cubeSidesTumbleGeo = null;
    cubeTopActiveUvAttr = null;
    cubeTopDimUvAttr = null;
    cubeInkActiveUvAttr = null;
    cubeInkActiveRotAttr = null;
    cubeInkDimUvAttr = null;
    cubeInkDimRotAttr = null;
    cubeBadgeUvAttr = null;
    cubeBadgeRotAttr = null;
    cubeSidesTumbleSlotsA = null;
    cubeSidesTumbleSlotB = null;
    veinRingActiveGleamAttr = null;
    veinPipGleamAttr = null;

    if (cubeSubGeos) {
      cubeSubGeos.sidesGeo?.dispose();
      cubeSubGeos.bevelGeo?.dispose();
      cubeSubGeos.topGeo?.dispose();
      cubeSubGeos = null;
    }
    if (veinCollarGeos) {
      for (const g of Object.values(veinCollarGeos)) g?.dispose();
      veinCollarGeos = null;
    }
  }

  function rebuildGridGeometry() {
    const spec = computeTray3DGridSpec(state.gridSize);
    state.spec = spec;
    const aniso = currentAniso();

    // 1. Rebuild pocket floor diffuse & recessed groove bump textures for N x N grid
    floorMat.map = swapTex(floorMat.map, buildPocketFloorTex(doc, renderer, state.gridSize, aniso));
    if (getQualityConfig().useBumpMaps) {
      floorBumpTex = swapTex(floorBumpTex, buildPocketFloorBumpTex(doc, renderer, state.gridSize, aniso));
      floorMat.bumpMap = floorBumpTex;
    } else {
      floorBumpTex = swapTex(floorBumpTex, null);
      floorMat.bumpMap = null;
    }
    floorMat.needsUpdate = true;

    disposeGridInstancedPools();

    // 2. Piece 5 (W6-S6-01): Batch all static Blender `riffle_bar` dividers + wall tenons into 2 InstancedMesh objects!
    const riffleDec = decodePiece('riffle_bar');
    const rfFrameGrp = riffleDec.groups.find((g) => g.name !== 'cedar_lip') || riffleDec.groups[0];
    const rfLipGrp = riffleDec.groups.find((g) => g.name === 'cedar_lip') || null;
    riffleFrameGeo = cloneDecodedGeo(rfFrameGrp.geo);
    riffleLipGeo = rfLipGrp ? cloneDecodedGeo(rfLipGrp.geo) : null;
    riffleFrameInst = new THREE.InstancedMesh(riffleFrameGeo, cedarDividerMat, MAX_RIFFLES);
    riffleFrameInst.castShadow = true;
    riffleFrameInst.receiveShadow = false;
    riffleFrameInst.frustumCulled = false;
    dividersGroup.add(riffleFrameInst);
    if (riffleLipGeo) {
      riffleLipInst = new THREE.InstancedMesh(riffleLipGeo, cedarDividerLipMat, MAX_RIFFLES);
      riffleLipInst.castShadow = true;
      riffleLipInst.receiveShadow = false;
      riffleLipInst.frustumCulled = false;
      dividersGroup.add(riffleLipInst);
    }

    const riffleH = spec.gridSize === 5 ? CONDUIT_3D_METRICS.riffleHeight5x5 : CONDUIT_3D_METRICS.riffleHeight4x4;
    const riffleScaleY = riffleH / BLENDER_RIFFLE_CANON_H;
    const riffleScaleZ = spec.dividerSpan / BLENDER_RIFFLE_CANON_W;
    const tenonScaleX = CONDUIT_3D_METRICS.riffleTenonLength / TRAY_3D_METRICS.innerSpan;
    const tenonScaleY = CONDUIT_3D_METRICS.riffleTenonHeight / BLENDER_RIFFLE_CANON_H;
    const half = spec.innerSpan * 0.5;
    const tenonInset = half - CONDUIT_3D_METRICS.riffleTenonLength * 0.5;
    const tenonScaleZ = riffleScaleZ * 1.12;

    let rCount = 0;
    const pushRiffle = (px, py, pz, rotY, sx, sy, sz) => {
      if (rCount >= MAX_RIFFLES) return;
      _instPos.set(px, py, pz);
      _instQuat.setFromAxisAngle(UP_AXIS, rotY);
      _instScale.set(sx, sy, sz);
      _instMat4.compose(_instPos, _instQuat, _instScale);
      riffleFrameInst.setMatrixAt(rCount, _instMat4);
      if (riffleLipInst) riffleLipInst.setMatrixAt(rCount, _instMat4);
      rCount++;
    };
    for (let i = 1; i < spec.gridSize; i++) {
      const pos = -half + i * spec.stride - spec.dividerSpan * 0.5;
      pushRiffle(0, spec.floorY, pos, 0, 1, riffleScaleY, riffleScaleZ);
      pushRiffle(pos, spec.floorY, 0, Math.PI * 0.5, 1, riffleScaleY, riffleScaleZ);
      for (const side of [-1, 1]) {
        pushRiffle(pos, spec.floorY, side * tenonInset, Math.PI * 0.5, tenonScaleX, tenonScaleY, tenonScaleZ);
        pushRiffle(side * tenonInset, spec.floorY, pos, 0, tenonScaleX, tenonScaleY, tenonScaleZ);
      }
    }
    riffleFrameInst.count = rCount;
    riffleFrameInst.instanceMatrix.needsUpdate = true;
    if (riffleLipInst) {
      riffleLipInst.count = rCount;
      riffleLipInst.instanceMatrix.needsUpdate = true;
    }
    loadedPieces.add('riffle_bar');

    // 3. Pieces 1 & 2 (W6-S6-01): Shared immutable sub-geometries + InstancedMesh pools for all 16/25 quartz cubes & vein collars!
    cubeSubGeos = createBlenderQuartzCubeSubGeometries(spec.cubeSpan, spec.cubeHeight);
    veinCollarGeos = buildScaledVeinCollarGeos(spec);
    loadedPieces.add('quartz_cube');
    loadedPieces.add('vein_collar');

    cubeTopActiveGeo = cubeSubGeos.topGeo.clone();
    cubeTopActiveUvAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 4), 4);
    cubeTopActiveGeo.setAttribute('aUvRect', cubeTopActiveUvAttr);

    cubeTopDimGeo = cubeSubGeos.topGeo.clone();
    cubeTopDimUvAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 4), 4);
    cubeTopDimGeo.setAttribute('aUvRect', cubeTopDimUvAttr);

    const cloneLiftedCrown = (yLift) => {
      const g = cubeSubGeos.topGeo.clone();
      const pos = g.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        pos.setY(vi, pos.getY(vi) + yLift);
      }
      pos.needsUpdate = true;
      return g;
    };

    cubeInkActiveGeo = cloneLiftedCrown(0.0022);
    cubeInkActiveUvAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 4), 4);
    cubeInkActiveRotAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 2), 2);
    cubeInkActiveGeo.setAttribute('aUvRect', cubeInkActiveUvAttr);
    cubeInkActiveGeo.setAttribute('aUvRot', cubeInkActiveRotAttr);

    cubeInkDimGeo = cloneLiftedCrown(0.0022);
    cubeInkDimUvAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 4), 4);
    cubeInkDimRotAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 2), 2);
    cubeInkDimGeo.setAttribute('aUvRect', cubeInkDimUvAttr);
    cubeInkDimGeo.setAttribute('aUvRot', cubeInkDimRotAttr);

    cubeBadgeGeo = cloneLiftedCrown(0.0040);
    cubeBadgeUvAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 4), 4);
    cubeBadgeRotAttr = makeInstancedAttr(new Float32Array(MAX_CUBES * 2), 2);
    cubeBadgeGeo.setAttribute('aUvRect', cubeBadgeUvAttr);
    cubeBadgeGeo.setAttribute('aUvRot', cubeBadgeRotAttr);

    cubeSidesTumbleGeo = cubeSubGeos.sidesGeo.clone();
    cubeSidesTumbleSlotsA = makeInstancedAttr(new Float32Array(MAX_CUBES * 4), 4);
    cubeSidesTumbleSlotB = makeInstancedAttr(new Float32Array(MAX_CUBES), 1);
    cubeSidesTumbleGeo.setAttribute('aSideSlotsA', cubeSidesTumbleSlotsA);
    cubeSidesTumbleGeo.setAttribute('aSideSlotB', cubeSidesTumbleSlotB);

    veinRingActiveGleamAttr = makeInstancedAttr(new Float32Array(MAX_VEINS), 1);
    veinPipGleamAttr = makeInstancedAttr(new Float32Array(MAX_VEINS), 1);
    if (veinCollarGeos.vein_mineral) veinCollarGeos.vein_mineral.setAttribute('aVeinGleam', veinRingActiveGleamAttr);
    if (veinCollarGeos.vein_pip) veinCollarGeos.vein_pip.setAttribute('aVeinGleam', veinPipGleamAttr);

    const makeCubeInst = (geo, mat, cap, castShadow, receiveShadow, renderOrder = 0) => {
      const im = new THREE.InstancedMesh(geo, mat, cap);
      im.count = 0;
      im.visible = false;
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      im.frustumCulled = false;
      if (renderOrder) im.renderOrder = renderOrder;
      cubesGroup.add(im);
      return im;
    };

    const isUltra = getQualityConfig().veinCollarDetail === 'full';
    cubeSidesSettledInst = makeCubeInst(cubeSubGeos.sidesGeo, sideQuartzSettledMat, MAX_CUBES, true, true);
    cubeSidesTumbleInst = makeCubeInst(cubeSidesTumbleGeo, sideQuartzMat, MAX_CUBES, true, true);
    cubeSidesDimInst = makeCubeInst(cubeSubGeos.sidesGeo, sideQuartzDimMat, MAX_CUBES, true, true);
    cubeBevelActiveInst = makeCubeInst(cubeSubGeos.bevelGeo, bevelQuartzMat, MAX_CUBES, true, true);
    cubeBevelDimInst = makeCubeInst(cubeSubGeos.bevelGeo, bevelQuartzDimMat, MAX_CUBES, true, true);
    cubeTopActiveInst = makeCubeInst(cubeTopActiveGeo, topQuartzMat, MAX_CUBES, false, true);
    cubeTopDimInst = makeCubeInst(cubeTopDimGeo, topQuartzDimMat, MAX_CUBES, false, false);
    cubeInkActiveInst = makeCubeInst(cubeInkActiveGeo, topInkActiveMat, MAX_CUBES, false, false, 2);
    cubeInkDimInst = makeCubeInst(cubeInkDimGeo, topInkDimMat, MAX_CUBES, false, false, 2);
    cubeBadgeInst = makeCubeInst(cubeBadgeGeo, topBadgeMat, MAX_CUBES, false, false, 3);
    veinRingActiveInst = makeCubeInst(veinCollarGeos.vein_mineral, veinMineralMat, MAX_VEINS, isUltra, true);
    veinRingDimInst = makeCubeInst(veinCollarGeos.vein_mineral, veinMineralDimMat, MAX_VEINS, isUltra, true);
    veinPipInst = makeCubeInst(veinCollarGeos.vein_pip, veinPipMat, MAX_VEINS, isUltra, true);

    clearAllTopSlotKeys();
    repaintSideAtlas(state.orientationMode === 'random');
    syncCubeFaceUvs();
    lastConduitKey = '';
    lastFocusVIdx = -2;
    lastGlintIdx = -2;
    lastEchoKey = '';
  }

  function ensureBoardArrays() {
    const count = state.gridSize * state.gridSize;
    if (state.faces.length !== count) {
      const fallback = ['Q', 'U', 'A', 'R', 'T', 'Z', 'S', 'P', 'R', 'I', 'N', 'G', 'V', 'E', 'I', 'N', 'C', 'R', 'Y', 'S', 'T', 'A', 'L', 'O', 'U'];
      state.faces = Array.from({ length: count }, (_, i) => normalizeFace(state.faces[i] || fallback[i % fallback.length]));
    }
    if (state.cubeFaces.length !== count) {
      const sibs = ['E', 'A', 'R', 'T', 'S', 'O', 'I', 'N', 'L', 'D'];
      state.cubeFaces = state.faces.map((f, i) => [
        f,
        sibs[(i + 1) % sibs.length],
        sibs[(i + 3) % sibs.length],
        sibs[(i + 5) % sibs.length],
        sibs[(i + 7) % sibs.length],
        sibs[(i + 9) % sibs.length],
      ]);
    }
    if (state.cubeOrientations.length !== count) {
      const rng = createRng(deriveSeed(state.seed, 'orient3d', state.gridSize));
      const angs = CUBE_ORIENTATION.anglesDeg;
      state.cubeOrientations = Array.from({ length: count }, () => angs[rng.randInt(angs.length)]);
    }
  }

  function syncCubeFaceUvs() {
    ensureBoardArrays();
    const count = state.gridSize * state.gridSize;
    for (let i = 0; i < count; i++) {
      crownUvRects[i] = computeGridSlotUvRect(i, topAtlasSpec.cols, topAtlasSpec.crownBaseCellPx, topAtlasSpec.crownBaseWidth, topAtlasSpec.crownBaseHeight);
      topUvRects[i] = computeTopAtlasUvRect(i, topAtlasSpec);
      badgeUvRects[i] = computeGridSlotUvRect(i, topAtlasSpec.cols, topAtlasSpec.badgeCellPx, topAtlasSpec.badgeWidth, topAtlasSpec.badgeHeight);
      const six = state.cubeFaces[i];
      const slots = cubeSideSlotTable[i];
      for (let f = 0; f < 5; f++) {
        const faceStr = normalizeFace((six && six[f + 1]) || 'E');
        slots[f] = GLYPH_INDEX[faceStr] != null ? GLYPH_INDEX[faceStr] : 0;
      }
    }
  }

  let lastFramedVeiled = null;

  // ── Camera Framing & Responsive Viewport Fit ───────────────────────────────
  function updateCameraFraming(veiledOverride) {
    const veiled = typeof veiledOverride === 'boolean' ? veiledOverride : isCurrentlyVeiled();
    lastFramedVeiled = veiled;
    const fit = fitTrayCamera(camera, viewW, viewH, state.spec, playTray, veiled);
    if (cubeSubGeos) {
      const side = playTray && fit.framing.isCompactSquare ? Math.min(viewW,viewH) : Infinity;
      // The mineral ring and studs share the same sculpt. Leaving them at
      // the old radius cuts straight through the text on the enlarged crown.
      for (const geometry of [cubeSubGeos.sidesGeo,cubeSubGeos.bevelGeo,cubeSubGeos.topGeo,
        cubeTopActiveGeo,cubeTopDimGeo,cubeInkActiveGeo,cubeInkDimGeo,cubeBadgeGeo,cubeSidesTumbleGeo,veinCollarGeos.vein_mineral,veinCollarGeos.vein_pip]) {
        const crown = geometry === cubeSubGeos.topGeo || geometry === cubeTopActiveGeo || geometry === cubeTopDimGeo ||
          geometry === cubeInkActiveGeo || geometry === cubeInkDimGeo || geometry === cubeBadgeGeo;
        shoulder = fitQuartzShoulder(geometry,state.spec,side,crown);
      }
    }
    const { isCompactSquare, isPortrait, allowProps, props, gridSize, physicalCubeMm, mmPerUnit, trayOuterMm } = fit.framing;
    camPitchDeg = fit.camPitchDeg;
    camDist = fit.camDist;
    lastFraming = { isCompactSquare, isPortrait, fitHalf: fit.fitHalf, veiled };
    const usePortraitFeather = isCompactSquare || isPortrait;
    if (usePortraitFeather) {
      if (!portraitFeatherTex) {
        portraitFeatherTex = trackTex(buildPortraitFeatherTex(doc, renderer));
        portraitFeatherMat.map = portraitFeatherTex;
        portraitFeatherMat.needsUpdate = true;
      }
    } else if (portraitFeatherTex) {
      portraitFeatherTex = swapTex(portraitFeatherTex, null);
      portraitFeatherMat.map = null;
      portraitFeatherMat.needsUpdate = true;
    }
    portraitFeatherMesh.visible = usePortraitFeather;
    scene.background.setHex(usePortraitFeather ? 0x1f3324 : 0x142117);

    // W3-S3-02: Apply single real-world millimetre scale relative to computeTray3DGridSpec (28/24 mm stones).
    // Outer edges crop naturally at the desk edge or omit cleanly without ever shrinking the playing field.
    quartzGroup.position.set(props.quartz.x, 0, props.quartz.z);
    quartzGroup.scale.setScalar(props.quartz.scale);
    quartzGroup.rotation.y = props.quartz.rotY;
    loupeGroup.position.set(props.loupe.x, 0, props.loupe.z);
    loupeGroup.scale.setScalar(props.loupe.scale);
    loupeGroup.rotation.y = props.loupe.rotY;
    notebookGroup.position.set(props.notebook.x, 0, props.notebook.z);
    notebookGroup.scale.setScalar(props.notebook.scale);
    notebookGroup.rotation.y = props.notebook.rotY;

    const halfOuter = TRAY_3D_METRICS.outerSpan * 0.5;
    const cropQ = evaluatePropCrop3D(props.quartz.bounds, camera, viewW, viewH, halfOuter);
    const cropL = evaluatePropCrop3D(props.loupe.bounds, camera, viewW, viewH, halfOuter);
    const cropJ = evaluatePropCrop3D(props.notebook.bounds, camera, viewW, viewH, halfOuter);

    propsVisibility = {
      quartz: allowProps && cropQ.visible,
      loupe: allowProps && cropL.visible,
      notebook: allowProps && cropJ.visible,
    };
    const packMetric = (specP, cropP, vis) => ({
      visible: vis,
      cropped: cropP.cropped,
      intrusive: cropP.intrusive,
      scale: specP.scale,
      rotY: specP.rotY,
      realWorldMm: { ...specP.realWorldMm },
      trayClearanceMm: +(cropP.trayClearanceWorld * mmPerUnit).toFixed(2),
      worldBounds: { ...specP.bounds },
      fullPxW: cropP.fullPxW,
      fullPxH: cropP.fullPxH,
      visPxW: cropP.visPxW,
      visPxH: cropP.visPxH,
      visFracX: cropP.visFracX,
      visFracY: cropP.visFracY,
      snapResidualPxW: cropP.snapResidualPxW,
      snapResidualPxH: cropP.snapResidualPxH,
    });
    lastPropScaleMetrics = {
      gridSize,
      physicalCubeMm,
      mmPerUnit,
      trayOuterMm,
      allowProps,
      loupeNotebookGapMm: props.loupeNotebookGapMm,
      quartz: packMetric(props.quartz, cropQ, propsVisibility.quartz),
      loupe: packMetric(props.loupe, cropL, propsVisibility.loupe),
      notebook: packMetric(props.notebook, cropJ, propsVisibility.notebook),
    };
    quartzGroup.visible = propsVisibility.quartz;
    loupeGroup.visible = propsVisibility.loupe;
    notebookGroup.visible = propsVisibility.notebook;
    syncVisiblePropPbrTextures();
  }

  // ── Pre-Allocated Zero-Allocation Pools: Conduits, Focus Ring, Glint & Echo (W6-S6-01) ──
  // Hollow single-mesh XZ bevel perimeter collar (8 verts, 8 tris, +Y normal)
  function createSquareFrameGeometry(innerHalf, outerHalf) {
    const o = outerHalf;
    const i = innerHalf;
    const pos = new Float32Array([
      -o, 0, -o,  o, 0, -o,  o, 0, o,  -o, 0, o,
      -i, 0, -i,  i, 0, -i,  i, 0, i,  -i, 0, i,
    ]);
    const nrm = new Float32Array([
      0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0,
      0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0,
    ]);
    const idx = [
      0, 4, 5,  0, 5, 1,
      1, 5, 6,  1, 6, 2,
      2, 6, 7,  2, 7, 3,
      3, 7, 4,  3, 4, 0,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setIndex(idx);
    return geo;
  }

  const MAX_CONDUIT_SEGS = 24;
  const MAX_CONDUIT_NODES = 25;
  const conduitSheathGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  const conduitCoreGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
  const conduitChevronGeo = createAssayChevronGeometry();
  const conduitPadGeo = createSquareFrameGeometry(0.482, 0.532);

  const conduitMats = {
    sheathTeal: new THREE.MeshBasicMaterial({ color: 0x4ce3d0, transparent: true, opacity: 0.66, depthWrite: false, toneMapped: false }),
    sheathBridge: new THREE.MeshBasicMaterial({ color: 0x4ce3d0, transparent: true, opacity: 0.76, depthWrite: false, toneMapped: false }),
    sheathRose: new THREE.MeshBasicMaterial({ color: 0xc99a92, transparent: true, opacity: 0.74, depthWrite: false, toneMapped: false }),
    sheathGhost: new THREE.MeshBasicMaterial({ color: 0x4ce3d0, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }),
    sheathShale: new THREE.MeshBasicMaterial({ color: 0x6e726b, transparent: true, opacity: 0.56, depthWrite: false, toneMapped: false }),
    coreTeal: new THREE.MeshStandardMaterial({ color: 0x3ad4c2, emissive: 0x4ce3d0, emissiveIntensity: 0.85, roughness: 0.22, metalness: 0.04, toneMapped: false }),
    coreBridge: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xd8fff9, emissiveIntensity: 1.15, roughness: 0.20, metalness: 0.04, toneMapped: false }),
    coreRose: new THREE.MeshStandardMaterial({ color: 0xa05a52, emissive: 0xc99a92, emissiveIntensity: 0.76, roughness: 0.22, metalness: 0.04, toneMapped: false }),
    coreGhost: new THREE.MeshBasicMaterial({ color: 0xb8fff5, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false }),
    coreShale: new THREE.MeshBasicMaterial({ color: 0x8a8e87, transparent: true, opacity: 0.78, depthWrite: false, toneMapped: false }),
    padTeal: new THREE.MeshBasicMaterial({ color: 0x4ce3d0, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false }),
    padBridge: new THREE.MeshBasicMaterial({ color: 0x4ce3d0, transparent: true, opacity: 0.84, depthWrite: false, toneMapped: false }),
    padRose: new THREE.MeshBasicMaterial({ color: 0xd0887e, transparent: true, opacity: 0.80, depthWrite: false, toneMapped: false }),
    padGhost: new THREE.MeshBasicMaterial({ color: 0x4ce3d0, transparent: true, opacity: 0.48, depthWrite: false, toneMapped: false }),
    padShale: new THREE.MeshBasicMaterial({ color: 0x6e726b, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }),
    chevronTeal: new THREE.MeshStandardMaterial({ color: 0x174a54, emissive: 0x3ad4c2, emissiveIntensity: 0.78, roughness: 0.24, metalness: 0.08, toneMapped: false }),
    chevronRose: new THREE.MeshStandardMaterial({ color: 0x7a3b34, emissive: 0xb8685e, emissiveIntensity: 0.72, roughness: 0.24, metalness: 0.08, toneMapped: false }),
  };

  // Pre-allocated Visit-1 Ghost-Trace head bead (W6-S2-01, 0 per-frame allocations, reuses conduitSheathGeo)
  const GHOST_GLIDE_MS = 1200;
  const ghostBeadMat = new THREE.MeshBasicMaterial({ color: 0xd8fff9, transparent: true, opacity: 0.84, depthWrite: false, toneMapped: false });
  const ghostBeadMesh = new THREE.Mesh(conduitSheathGeo, ghostBeadMat);
  ghostBeadMesh.scale.set(0.115, 0.055, 0.115);
  ghostBeadMesh.visible = false;
  ghostBeadMesh.castShadow = false;
  ghostBeadMesh.receiveShadow = false;
  conduitsGroup.add(ghostBeadMesh);

  const conduitSheathInst = new THREE.InstancedMesh(conduitSheathGeo, conduitMats.sheathTeal, MAX_CONDUIT_SEGS);
  const conduitCoreInst = new THREE.InstancedMesh(conduitCoreGeo, conduitMats.coreTeal, MAX_CONDUIT_SEGS);
  const conduitChevronInst = new THREE.InstancedMesh(conduitChevronGeo, conduitMats.chevronTeal, MAX_CONDUIT_SEGS);
  const conduitPadInst = new THREE.InstancedMesh(conduitPadGeo, conduitMats.padTeal, MAX_CONDUIT_NODES);
  for (const im of [conduitSheathInst, conduitCoreInst, conduitChevronInst, conduitPadInst]) {
    im.count = 0;
    im.visible = false;
    im.castShadow = false;
    im.receiveShadow = false;
    im.frustumCulled = false;
    conduitsGroup.add(im);
  }

  // Pre-allocated Focus Ring (2 cached single-mesh square frames, 0 per-step allocations)
  const focusOuterGeo = createSquareFrameGeometry(0.496, 0.568);
  const focusInnerGeo = createSquareFrameGeometry(0.430, 0.494);
  const focusOuterMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const focusInnerMat = new THREE.MeshBasicMaterial({ color: 0x2b2a27, toneMapped: false });
  const focusOuterMesh = new THREE.Mesh(focusOuterGeo, focusOuterMat);
  const focusInnerMesh = new THREE.Mesh(focusInnerGeo, focusInnerMat);
  focusOuterMesh.visible = false;
  focusInnerMesh.visible = false;
  focusRingGroup.add(focusOuterMesh, focusInnerMesh);

  // Pre-allocated Relaxed Glint Bracket (1 cached merged 4-corner [ ] geometry, toneMapped: false, 0 allocations)
  const glintBracketGeo = createCornerBracketGeometry(0.525, 0.24, 0.064);
  const glintBracketMat = new THREE.MeshBasicMaterial({ color: 0x3ad4c2, toneMapped: false });
  const glintBracketMesh = new THREE.Mesh(glintBracketGeo, glintBracketMat);
  glintBracketMesh.visible = false;
  glintBracketGroup.add(glintBracketMesh);

  // Pre-allocated Pocket Echo Pool (1 InstancedMesh up to 25 cells, 0 per-step allocations)
  const pocketEchoGeo = createSquareFrameGeometry(0.495, 0.540);
  const pocketEchoMat = new THREE.MeshBasicMaterial({ color: 0xedeae2, toneMapped: false });
  const pocketEchoInst = new THREE.InstancedMesh(pocketEchoGeo, pocketEchoMat, MAX_CUBES);
  pocketEchoInst.count = 0;
  pocketEchoInst.visible = false;
  pocketEchoInst.frustumCulled = false;
  pocketEchoGroup.add(pocketEchoInst);

  let lastAssayChevronPlacements = [];

  function syncConduits(path, opts = {}) {
    const spec = state.spec;
    const isAssay = opts.kind === 'assay';
    const rotQ = Number.isInteger(opts.baseRot) ? (((opts.baseRot % 4) + 4) % 4) : 0;
    const estCubePx = (Math.min(viewW, viewH) / Math.max(4, spec.gridSize)) * 0.72;
    const key = `${state.gridSize}:${opts.kind || 'none'}:${opts.isBridge ? 1 : 0}:${opts.isSpecimen ? 1 : 0}:${isAssay ? rotQ : 0}:${isAssay ? Math.round(estCubePx) : 0}:${path.join(',')}`;
    if (key === lastConduitKey) return;
    lastConduitKey = key;
    if (!Array.isArray(path) || path.length < 2) {
      lastAssayChevronPlacements = [];
      conduitSheathInst.count = 0;
      conduitCoreInst.count = 0;
      conduitChevronInst.count = 0;
      conduitPadInst.count = 0;
      conduitSheathInst.visible = false;
      conduitCoreInst.visible = false;
      conduitChevronInst.visible = false;
      conduitPadInst.visible = false;
      return;
    }

    const isGhost = opts.kind === 'ghost';
    const isShale = opts.kind === 'reject_not_in_dict';
    const isBridge = Boolean(opts.isBridge);
    const isSpecimen = Boolean(opts.isSpecimen);
    const useRose = isAssay && isSpecimen;

    // W6-S1-03: Upper inter-cube bevel channel (cubeTopY - 0.08..+0.004), strictly outside 72% top-face safe zone!
    const padY = spec.cubeTopY + CONDUIT_3D_METRICS.nodePadTopOffset;
    const sheathY = spec.cubeTopY + CONDUIT_3D_METRICS.sheathTopOffset;
    const coreY = spec.cubeTopY + CONDUIT_3D_METRICS.coreTopOffset;
    const chevronY = spec.cubeTopY + CONDUIT_3D_METRICS.chevronTopOffset;

    conduitSheathInst.material = isGhost ? conduitMats.sheathGhost : isShale ? conduitMats.sheathShale : useRose ? conduitMats.sheathRose : (isBridge ? conduitMats.sheathBridge : conduitMats.sheathTeal);
    conduitCoreInst.material = isGhost ? conduitMats.coreGhost : isShale ? conduitMats.coreShale : useRose ? conduitMats.coreRose : (isBridge ? conduitMats.coreBridge : conduitMats.coreTeal);
    conduitPadInst.material = isGhost ? conduitMats.padGhost : isShale ? conduitMats.padShale : useRose ? conduitMats.padRose : (isBridge ? conduitMats.padBridge : conduitMats.padTeal);
    conduitChevronInst.material = useRose ? conduitMats.chevronRose : conduitMats.chevronTeal;

    const sheathR = isBridge ? CONDUIT_3D_METRICS.bridgeSheathRadius : CONDUIT_3D_METRICS.sheathRadius;
    const coreR = isBridge ? CONDUIT_3D_METRICS.bridgeCoreRadius : CONDUIT_3D_METRICS.coreRadius;

    let segN = 0;
    let chevN = 0;
    const chevMeta = isAssay ? [] : null;
    for (let i = 0; i < path.length - 1 && segN < MAX_CONDUIT_SEGS; i++) {
      const seg = computeConduitSegmentSpan(spec, path[i], path[i + 1]);
      if (!seg) continue;

      _tmpEuler.set(Math.PI * 0.5, seg.angle, 0, 'YXZ');
      _instQuat.setFromEuler(_tmpEuler);

      _instPos.set(seg.midX, sheathY, seg.midZ);
      _instScale.set(sheathR, seg.len, sheathR * 0.34);
      _instMat4.compose(_instPos, _instQuat, _instScale);
      conduitSheathInst.setMatrixAt(segN, _instMat4);

      _instPos.set(seg.midX, coreY, seg.midZ);
      _instScale.set(coreR, seg.len, coreR * 0.42);
      _instMat4.compose(_instPos, _instQuat, _instScale);
      conduitCoreInst.setMatrixAt(segN, _instMat4);

      if (isAssay) {
        const cp = computeAssayChevronPlacement(spec, path[i], path[i + 1], {
          estCubePx,
          baseRot: rotQ,
          seg,
        });
        if (cp) {
          chevMeta.push({ fromIdx: path[i], toIdx: path[i + 1], ...cp });
          if (cp.visible && chevN < MAX_CONDUIT_SEGS) {
            _instPos.set(cp.x, chevronY, cp.z);
            _instQuat.setFromAxisAngle(UP_AXIS, cp.angle);
            _instScale.set(cp.scale, 1, cp.scale);
            _instMat4.compose(_instPos, _instQuat, _instScale);
            conduitChevronInst.setMatrixAt(chevN, _instMat4);
            chevN++;
          }
        }
      }
      segN++;
    }
    lastAssayChevronPlacements = chevMeta || [];

    let padN = 0;
    _instQuat.identity();
    _instScale.set(spec.cubeSpan, 1, spec.cubeSpan);
    for (let i = 0; i < path.length && padN < MAX_CONDUIT_NODES; i++) {
      const cell = spec.cells[path[i]];
      if (!cell) continue;
      _instPos.set(cell.x, padY, cell.z);
      _instMat4.compose(_instPos, _instQuat, _instScale);
      conduitPadInst.setMatrixAt(padN, _instMat4);
      padN++;
    }

    conduitSheathInst.count = segN;
    conduitSheathInst.visible = segN > 0;
    conduitCoreInst.count = segN;
    conduitCoreInst.visible = segN > 0;
    conduitChevronInst.count = isAssay ? chevN : 0;
    conduitChevronInst.visible = isAssay && chevN > 0;
    conduitPadInst.count = padN;
    conduitPadInst.visible = padN > 0;
    if (segN > 0) {
      conduitSheathInst.instanceMatrix.needsUpdate = true;
      conduitCoreInst.instanceMatrix.needsUpdate = true;
    }
    if (isAssay && chevN > 0) {
      conduitChevronInst.instanceMatrix.needsUpdate = true;
    }
    if (padN > 0) {
      conduitPadInst.instanceMatrix.needsUpdate = true;
    }
  }

  function syncFocusRing(focusedVisualIndex, currentRot) {
    const key = focusedVisualIndex >= 0 ? `${state.gridSize}:${focusedVisualIndex}:${currentRot}` : '-1';
    if (key === lastFocusVIdx) return;
    lastFocusVIdx = key;
    if (focusedVisualIndex < 0 || focusedVisualIndex >= state.gridSize * state.gridSize) {
      focusOuterMesh.visible = false;
      focusInnerMesh.visible = false;
      return;
    }
    const logicalIdx = visualToLogicalIndex(focusedVisualIndex, state.gridSize, currentRot);
    const cell = state.spec.cells[logicalIdx];
    if (!cell) {
      focusOuterMesh.visible = false;
      focusInnerMesh.visible = false;
      return;
    }
    const s = state.spec.cubeSpan;
    const y = state.spec.cubeTopY + 0.002;
    focusOuterMesh.position.set(cell.x, y, cell.z);
    focusOuterMesh.scale.set(s, 1, s);
    focusOuterMesh.visible = true;
    focusInnerMesh.position.set(cell.x, y + 0.001, cell.z);
    focusInnerMesh.scale.set(s, 1, s);
    focusInnerMesh.visible = true;
  }

  function syncGlintBracket(glintIdx) {
    const key = `${state.gridSize}:${glintIdx}`;
    if (key === lastGlintIdx) return;
    lastGlintIdx = key;
    if (glintIdx < 0 || glintIdx >= state.gridSize * state.gridSize) {
      glintBracketMesh.visible = false;
      return;
    }
    const cell = state.spec.cells[glintIdx];
    if (!cell) {
      glintBracketMesh.visible = false;
      return;
    }
    // W6-S1-03 + W6-S6-01: Pre-allocated Relaxed [ ] Glint bracket at cubeTopY + 0.003 (toneMapped: false)
    const s = state.spec.cubeSpan;
    glintBracketMesh.position.set(cell.x, state.spec.cubeTopY + CONDUIT_3D_METRICS.glintTopOffset, cell.z);
    glintBracketMesh.scale.set(s, 1, s);
    glintBracketMesh.visible = true;
  }

  function syncPocketEcho(echoIndices) {
    const key = `${state.gridSize}:${echoIndices.join(',')}`;
    if (key === lastEchoKey) return;
    lastEchoKey = key;
    if (!echoIndices.length) {
      pocketEchoInst.count = 0;
      pocketEchoInst.visible = false;
      return;
    }
    const s = state.spec.cubeSpan;
    const y = state.spec.cubeTopY + CONDUIT_3D_METRICS.echoTopOffset;
    let n = 0;
    _instQuat.identity();
    _instScale.set(s, 1, s);
    for (const idx of echoIndices) {
      const cell = state.spec.cells[idx];
      if (!cell || n >= MAX_CUBES) continue;
      _instPos.set(cell.x, y, cell.z);
      _instMat4.compose(_instPos, _instQuat, _instScale);
      pocketEchoInst.setMatrixAt(n, _instMat4);
      n++;
    }
    pocketEchoInst.count = n;
    pocketEchoInst.visible = n > 0;
    if (n > 0) pocketEchoInst.instanceMatrix.needsUpdate = true;
  }

  // Sync 3D pocket-confined shimmer motes directly from particles._buffers (ZERO per-mote allocations; W4-S3-05)
  const _moteMat4 = new THREE.Matrix4();
  const _motePos = new THREE.Vector3();
  const _moteQuat = new THREE.Quaternion();
  const _moteScale = new THREE.Vector3();
  const _moteColor = new THREE.Color();
  const _moteCurve = { r: 0, scale: 0, alpha: 0 };
  const _moteLocal = { x: 0, y: 0 };
  const _moteWorld = { x: 0, y: 0, z: 0 };
  const _moteCounts = { rhombus: 0, spark: 0, speck: 0, total: 0 };

  function hideAllMotePools() {
    moteRhombusInst.count = 0;
    moteRhombusInst.visible = false;
    moteSparkInst.count = 0;
    moteSparkInst.visible = false;
    moteSpeckInst.count = 0;
    moteSpeckInst.visible = false;
    _moteCounts.rhombus = 0;
    _moteCounts.spark = 0;
    _moteCounts.speck = 0;
    _moteCounts.total = 0;
  }

  function syncParticles3D() {
    if (!particles || isCurrentlyVeiled() || state.motionProfile === 'reduced' || tumble.active) {
      hideAllMotePools();
      return;
    }
    const buf = particles._buffers || null;
    if (!buf || particles.getActiveCount() === 0) {
      hideAllMotePools();
      return;
    }

    const spec = state.spec;
    const strideRatio = spec.stride / Math.max(0.01, spec.cubeSpan);
    const activeArr = buf.active;
    const delayArr = buf.delayMs;
    const ageArr = buf.ageMs;
    const lifeArr = buf.lifeMs;
    const cellArr = buf.cellIndex;
    const shapeArr = buf.shape;
    const colorArr = buf.colorIdx;
    const sizeRatioArr = buf.sizeRatio;
    const angleArr = buf.angle;
    const spinArr = buf.spin;

    let nRh = 0;
    let nSp = 0;
    let nSk = 0;
    let aRh = 0;
    let aSp = 0;
    let aSk = 0;

    for (let i = 0; i < PARTICLES.poolSize; i++) {
      if (activeArr[i] === 0 || delayArr[i] > 0) continue;
      const cellIdx = cellArr[i];
      if (cellIdx < 0 || cellIdx >= spec.cells.length) continue;
      const life = lifeArr[i];
      const t = life > 0 ? ageArr[i] / life : 1;
      evalRockInLakeInto(t, _moteCurve);
      if (_moteCurve.alpha <= 0.01 || _moteCurve.scale <= 0.01) continue;

      computePocketClampedLocalPos(i, buf, _moteCurve.r, strideRatio, _moteLocal);
      computeMoteWorldPos3D(spec, cellIdx, _moteLocal.x, _moteLocal.y, _moteCurve.r, _moteWorld);

      const szRatio = sizeRatioArr ? sizeRatioArr[i] : 0.06;
      const sc = Math.max(0.01, ((szRatio * spec.cubeSpan) / 0.044) * _moteCurve.scale);
      const ang = angleArr[i] + spinArr[i] * (ageArr[i] * 0.001);
      _motePos.set(_moteWorld.x, _moteWorld.y, _moteWorld.z);
      _moteQuat.setFromAxisAngle(UP_AXIS, -ang);
      _moteColor.set(MOTE_PALETTE[colorArr[i] & 3] || MOTE_PALETTE[0]);

      const sh = shapeArr[i];
      if (sh === MOTE_SHAPES.SPARK_4PT) {
        _moteScale.set(sc, sc, sc);
        _moteMat4.compose(_motePos, _moteQuat, _moteScale);
        moteSparkInst.setMatrixAt(nSp, _moteMat4);
        moteSparkInst.setColorAt(nSp, _moteColor);
        aSp += _moteCurve.alpha;
        nSp++;
      } else if (sh === MOTE_SHAPES.MATTE_SPECK) {
        _moteScale.set(sc, sc, sc);
        _moteMat4.compose(_motePos, _moteQuat, _moteScale);
        moteSpeckInst.setMatrixAt(nSk, _moteMat4);
        moteSpeckInst.setColorAt(nSk, _moteColor);
        aSk += _moteCurve.alpha;
        nSk++;
      } else {
        _moteScale.set(sc, sc * 0.85, sc);
        _moteMat4.compose(_motePos, _moteQuat, _moteScale);
        moteRhombusInst.setMatrixAt(nRh, _moteMat4);
        moteRhombusInst.setColorAt(nRh, _moteColor);
        aRh += _moteCurve.alpha;
        nRh++;
      }
    }

    moteRhombusInst.count = nRh;
    moteRhombusInst.visible = nRh > 0;
    if (nRh > 0) {
      moteRhombusMat.opacity = clamp01((aRh / nRh) * 0.94);
      moteRhombusInst.instanceMatrix.needsUpdate = true;
      if (moteRhombusInst.instanceColor) moteRhombusInst.instanceColor.needsUpdate = true;
    }

    moteSparkInst.count = nSp;
    moteSparkInst.visible = nSp > 0;
    if (nSp > 0) {
      moteSparkMat.opacity = clamp01((aSp / nSp) * 0.94);
      moteSparkInst.instanceMatrix.needsUpdate = true;
      if (moteSparkInst.instanceColor) moteSparkInst.instanceColor.needsUpdate = true;
    }

    moteSpeckInst.count = nSk;
    moteSpeckInst.visible = nSk > 0;
    if (nSk > 0) {
      moteSpeckMat.opacity = clamp01((aSk / nSk) * 0.88);
      moteSpeckInst.instanceMatrix.needsUpdate = true;
      if (moteSpeckInst.instanceColor) moteSpeckInst.instanceColor.needsUpdate = true;
    }

    _moteCounts.rhombus = nRh;
    _moteCounts.spark = nSp;
    _moteCounts.speck = nSk;
    _moteCounts.total = nRh + nSp + nSk;
  }

  function isCurrentlyVeiled() {
    if (tumble.active) return false;
    if (rig && rig.isVeiled()) return true;
    return state.veiled;
  }

  // Current total clockwise tray angle in radians around -Y (matches logicalToVisualCoords!)
  function currentTrayAngleRad() {
    if (rotAnim.active) return rotAnim.currentAngle;
    const baseRot = rig ? rig.getRotation() : state.rotation;
    const deltaTheta = rig ? rig.getRotationRad() : 0;
    return baseRot * (Math.PI * 0.5) + deltaTheta;
  }

  // ── Core Per-Frame Scene Sync & WebGL Render ───────────────────────────────
  function renderFrame() {
    if (destroyed) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    stats.renderFrames++;

    ensureBoardArrays();
    const spec = state.spec;
    const count = spec.gridSize * spec.gridSize;
    const frame = rig ? rig.getFrameState() : null;
    const veiledNow = isCurrentlyVeiled();
    if (veiledNow !== lastFramedVeiled) {
      updateCameraFraming(veiledNow);
    }
    const isAssay = frame
      ? ((frame.renderMode === RENDER_MODES.ASSAY_REVIEW && frame.assayTrayDimmed !== false) || state.isAssay)
      : state.isAssay;
    const baseRot = frame ? frame.rotation : state.rotation;
    const trayAngleRad = currentTrayAngleRad();

    // Update tray physical 3D rotation around Y (clockwise = negative Y rotation) + dynamic s(theta) scale (W6-S4-05)
    lastTrayRotScale = computeTrayRotationScale(trayAngleRad, lastFraming);
    trayGroup.rotation.y = -trayAngleRad;
    veilDailyUprightPivot.rotation.y = trayAngleRad;
    trayGroup.scale.setScalar(lastTrayRotScale);
    classicPlate.visible = state.ruleset === 'classic';
    if (escutcheonMesh) escutcheonMesh.visible = state.ruleset === 'classic';

    // Last-Light off-cube outer rim (CD-WF3-06: zero quartz cube tint)
    const llAlpha = frame && frame.lastLightEnabled ? frame.lastLightRimAlpha : 0;
    lastLightGroup.visible = llAlpha > 0.01;
    lastLightRimMat.opacity = llAlpha * 0.85;

    // 1. Veil State & 0ms Zero-Leak Anti-Peek Guarantee (CD-WF1-13, CD-WF4-05)
    if (tumble.active) {
      const vl = evaluateVeilLift(tumble.elapsedMs, tumble.plan?.veilLiftDurationMs || VEIL_LIFT_DURATION_MS);
      veilGroup.visible = vl.visible;
      veilGroup.position.set(0, TRAY_3D_METRICS.veilBaseY + vl.yOffset, vl.zOffset);
      cubesGroup.visible = true;
      stats.lastFrameVeiled = false;
    } else if (isCurrentlyVeiled()) {
      veilGroup.visible = true;
      veilGroup.position.set(0, TRAY_3D_METRICS.veilBaseY, 0);
      cubesGroup.visible = false; // ZERO cube pixels can leak even at grazing angles!
      conduitsGroup.visible = false;
      focusRingGroup.visible = false;
      glintBracketGroup.visible = false;
      pocketEchoGroup.visible = false;
      syncConduits([], { kind: 'none' });
      syncPocketEcho([]);
      hideAllMotePools();
      ghostBeadMesh.visible = false;
      stats.ghostTraceVisible = false;
      stats.lastFrameRouteOverlay = {
        ...resolveActiveRouteOverlay({ veiled: true, traceGeneration: frame?.traceGeneration || 0 }),
        conduitSegCount: 0,
      };
      stats.lastFrameVeinGleamPeak = 0;
      stats.lastFrameVeinGleamCells = {};
      stats.lastFrameBrassGleamPeak = 0;
      brassMat.emissive.setHex(0x000000);
      brassMat.emissiveIntensity = 0;
      stats.lastFrameVeiled = true;
      stats.lastFrameFocusRingVisualIndex = -1;
      stats.lastFrameCubeDraws = 0;
      stats.lastFrameGlyphDraws = 0;
      stats.lastFrameOnQuartzColors = [];
      renderer.render(scene, camera);
      const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      stats.lastSubmitMs = +dt.toFixed(2);
      watchdog.noteSubmit(dt);
      return;
    } else {
      const openProg = frame ? frame.veilOpenProgress : 1;
      if (openProg < 0.999) {
        veilGroup.visible = true;
        veilGroup.position.set(0, TRAY_3D_METRICS.veilBaseY + 0.25 * openProg, -5.6 * openProg);
      } else {
        veilGroup.visible = false;
      }
      cubesGroup.visible = true;
      conduitsGroup.visible = true;
      focusRingGroup.visible = true;
      glintBracketGroup.visible = true;
      pocketEchoGroup.visible = true;
      stats.lastFrameVeiled = false;
    }

    // 2. Resolve active paths, vein hits & cube visual states
    const veinSet = new Set(state.ruleset === 'classic' ? [] : state.veinIndices);
    const rigOwnsTrace = Boolean(
      rig && frame && ((frame.tracePath && frame.tracePath.length > 0) || frame.seamClaimFx || frame.seamRejectionFx),
    );
    const activePath = isAssay
      ? []
      : rigOwnsTrace
        ? (frame.tracePath || [])
        : (state.tracePath.length ? state.tracePath : (frame?.tracePath || []));
    const traceSet = new Set(activePath);
    const headIdx = activePath.length ? activePath[activePath.length - 1] : -1;
    const assayPath = isAssay ? state.assayPath : [];
    const assaySet = new Set(assayPath);
    const assayStepMap = new Map();
    for (let k = 0; k < assayPath.length; k++) assayStepMap.set(assayPath[k], k + 1);

    const activeVeinHits = state.ruleset === 'classic'
      ? 0
      : activePath.reduce((acc, idx) => acc + (veinSet.has(idx) ? 1 : 0), 0);
    const assayVeinHits = state.ruleset === 'classic'
      ? 0
      : assayPath.reduce((acc, idx) => acc + (veinSet.has(idx) ? 1 : 0), 0);

    // Conduits, ghost-trace demo, focus ring & glint bracket (single-owner routeOverlay; W4-S3-03)
    const routeOverlay = resolveActiveRouteOverlay({
      veiled: false,
      tumbleActive: tumble.active,
      isAssay,
      activePath,
      activeVeinHits,
      assayPath,
      assayVeinHits,
      assayIsSpecimen: state.assayPathIsSpecimen,
      seamClaimFx: frame?.seamClaimFx || null,
      seamRejectionFx: frame?.seamRejectionFx || null,
      ghostTraceActive: Boolean(frame?.ghostTraceActive),
      ghostTracePath: frame?.ghostTracePath || [],
      traceGeneration: frame?.traceGeneration || 0,
    });
    const acceptedRot = frame && frame.acceptedRotation !== undefined ? frame.acceptedRotation : baseRot;
    let ghostVisible = false;
    if (tumble.active) {
      syncConduits([], { kind: 'none' });
      ghostBeadMesh.visible = false;
      syncFocusRing(-1, acceptedRot);
      syncGlintBracket(-1);
    } else if (isAssay) {
      syncConduits(routeOverlay.kind === 'assay' ? routeOverlay.path : [], {
        kind: routeOverlay.kind === 'assay' ? 'assay' : 'none',
        isBridge: routeOverlay.isBridge,
        isSpecimen: routeOverlay.isSpecimen,
        baseRot,
      });
      ghostBeadMesh.visible = false;
      syncFocusRing(state.focusedVisualIndex, acceptedRot);
      syncGlintBracket(-1);
    } else {
      if (routeOverlay.kind === 'ghost' && routeOverlay.path.length >= 2) {
        const ghostPath = routeOverlay.path;
        syncConduits(ghostPath, { kind: 'ghost' });
        const segCount = ghostPath.length - 1;
        const gElapsed = Math.max(0, Number(frame?.ghostTraceElapsedMs) || 0);
        const u = state.motionProfile === 'reduced' ? 1 : clamp01(gElapsed / GHOST_GLIDE_MS);
        const segPos = u * segCount;
        const segIdx = Math.min(segCount - 1, Math.floor(segPos));
        const localT = clamp01(segPos - segIdx);
        const cA = spec.cells[ghostPath[segIdx]];
        const cB = spec.cells[ghostPath[segIdx + 1]];
        if (cA && cB) {
          ghostBeadMesh.position.set(
            cA.x + (cB.x - cA.x) * localT,
            spec.cubeTopY + CONDUIT_3D_METRICS.chevronTopOffset + 0.025,
            cA.z + (cB.z - cA.z) * localT,
          );
          ghostBeadMat.opacity = state.motionProfile === 'reduced' ? 0.78 : (0.72 + 0.22 * Math.sin(u * Math.PI));
          ghostBeadMesh.visible = true;
          ghostVisible = true;
        } else {
          ghostBeadMesh.visible = false;
        }
      } else if (routeOverlay.kind === 'active' || routeOverlay.kind === 'claim' || routeOverlay.kind === 'reject_not_in_dict') {
        syncConduits(routeOverlay.path, {
          kind: routeOverlay.kind,
          isBridge: routeOverlay.isBridge,
        });
        ghostBeadMesh.visible = false;
      } else {
        // active_head_only (1-letter live contact), reject_already_claimed, or none -> strictly 0 conduit segments!
        syncConduits([], { kind: 'none' });
        ghostBeadMesh.visible = false;
      }
      syncFocusRing(state.focusedVisualIndex, acceptedRot);
      syncGlintBracket(state.glintCellIndex);
    }
    stats.lastFrameFocusRingVisualIndex =
      focusRingGroup.visible && focusOuterMesh.visible ? state.focusedVisualIndex : -1;
    stats.ghostTraceVisible = ghostVisible;
    stats.lastFrameRouteOverlay = {
      ...routeOverlay,
      conduitSegCount: conduitSheathInst.count,
      chevronCount: conduitChevronInst.count,
      assayChevrons: lastAssayChevronPlacements.map((c) => ({ ...c })),
    };

    // 3. Update each 6-sided 3D Quartz Cube (rigid crown base + separated masked ink + upright badges; W3-S1-01)
    let crownAtlasDirty = false;
    let topAtlasDirty = false;
    let badgeAtlasDirty = false;
    const echoIndices = [];
    const onQuartzSet = new Set();
    const recordOnQuartzColor = (col) => { if (col) onQuartzSet.add(String(col).toUpperCase()); };

    let sideSettledN = 0;
    let sideTumbleN = 0;
    let sideDimN = 0;
    let bevelActN = 0;
    let bevelDimN = 0;
    let topActN = 0;
    let topDimN = 0;
    let inkActN = 0;
    let inkDimN = 0;
    let badgeN = 0;
    let veinRingActN = 0;
    let veinRingDimN = 0;
    let veinPipN = 0;
    let peakVeinGleam = 0;
    const veinGleamByCell = {};
    let maxBodyYawErr = 0;
    const showFullPips = getQualityConfig().veinCollarDetail === 'full';
    const topActUvArr = cubeTopActiveUvAttr ? cubeTopActiveUvAttr.array : null;
    const topDimUvArr = cubeTopDimUvAttr ? cubeTopDimUvAttr.array : null;
    const inkActUvArr = cubeInkActiveUvAttr ? cubeInkActiveUvAttr.array : null;
    const inkActRotArr = cubeInkActiveRotAttr ? cubeInkActiveRotAttr.array : null;
    const inkDimUvArr = cubeInkDimUvAttr ? cubeInkDimUvAttr.array : null;
    const inkDimRotArr = cubeInkDimRotAttr ? cubeInkDimRotAttr.array : null;
    const badgeUvArr = cubeBadgeUvAttr ? cubeBadgeUvAttr.array : null;
    const badgeRotArr = cubeBadgeRotAttr ? cubeBadgeRotAttr.array : null;
    const sideSlotsAArr = cubeSidesTumbleSlotsA ? cubeSidesTumbleSlotsA.array : null;
    const sideSlotBArr = cubeSidesTumbleSlotB ? cubeSidesTumbleSlotB.array : null;
    const veinRingGleamArr = veinRingActiveGleamAttr ? veinRingActiveGleamAttr.array : null;
    const veinPipGleamArr = veinPipGleamAttr ? veinPipGleamAttr.array : null;

    for (let i = 0; i < count && i < MAX_CUBES; i++) {
      const cell = spec.cells[i];
      const face = state.faces[i] || 'A';
      const hasVein = veinSet.has(i);
      const pose = rig ? rig.getCubePose(i) : null;
      if (routeOverlay.kind === 'reject_already_claimed' && pose?.pocketEcho) echoIndices.push(i);
      const cellVeinGleam = resolveCellVeinGleamIntensity({
        ruleset: state.ruleset,
        hasVein,
        isAssay,
        tumbleActive: tumble.active,
        veinGleamProgress: pose ? pose.veinGleamProgress : -1,
      });
      if (cellVeinGleam > 0) {
        veinGleamByCell[i] = +cellVeinGleam.toFixed(3);
        if (cellVeinGleam > peakVeinGleam) peakVeinGleam = cellVeinGleam;
      }

      const cubeState = resolve3DCubeState({
        isAssay,
        assayHit: assaySet.has(i),
        tumbleActive: tumble.active,
        activeVeinHits,
        inTrace: traceSet.has(i),
        isHead: headIdx === i,
        hasVein,
      });

      const stepNum = isAssay && assayStepMap.has(i) ? assayStepMap.get(i) : null;
      const stepIsEnd = stepNum != null && assayPath.length > 1 && stepNum === assayPath.length;
      const stepOutDir = (stepNum != null && !stepIsEnd && stepNum < assayPath.length)
        ? computeAssayStepDirection(i, assayPath[stepNum], state.gridSize, baseRot)
        : null;
      const isBridgeCube = hasVein && (
        cubeState === 'bridge_3x' ||
        cubeState === 'bridge_3x_head' ||
        (isAssay && assayVeinHits >= 2 && assaySet.has(i))
      );
      const estCubePx = Math.min(viewW, viewH) / Math.max(4, state.gridSize) * 0.72;
      const projBucket = estCubePx < 62 ? Math.max(28, Math.round(estCubePx / 2) * 2) : 0;
      const veinMarker = resolveVeinBridgeMarker({
        ruleset: state.ruleset,
        hasVein,
        isBridge: isBridgeCube,
        cubeSize: estCubePx,
        isAssay,
        gridSize: state.gridSize,
      });
      const veinLabel = veinMarker.label;
      const stepLabel = stepNum != null ? String(stepNum) : '';
      const stepDirKey = stepOutDir ? `${stepOutDir.dx},${stepOutDir.dy}` : '';
      const showUnderline = needsOrientationUnderline(face, state.orientationMode);
      const crownScreenDeg = normalizeOrientationAngle(
        (state.orientationMode === 'random' ? (state.cubeOrientations[i] || 0) : 0) + baseRot * 90,
      );
      const joinPath = isAssay
        ? (routeOverlay.kind === 'assay' ? routeOverlay.path : [])
        : (routeOverlay.kind === 'active' ? routeOverlay.path : []);
      const joinDirs = !tumble.active ? computePathJoinDirs(i, joinPath, state.gridSize, baseRot) : [];
      const joinIsBridge = isAssay ? (assayVeinHits >= 2 && !state.assayPathIsSpecimen) : activeVeinHits >= 2;
      const joinIsSpecimen = isAssay && Boolean(state.assayPathIsSpecimen);
      const joinKey = joinDirs.length ? `${joinIsBridge ? 1 : 0}:${joinIsSpecimen ? 1 : 0}:${joinDirs.map((d) => `${d.dx},${d.dy}`).join(';')}` : '';
      const rimColor = pose?.rimSignal?.color || '';
      const rimKind = pose?.rimSignal?.kind || '';
      if (rimColor) recordOnQuartzColor(rimColor);

      const allowMicroDeboss = !isAssay && estCubePx >= KINEMATICS.microDebossMinCubePx;
      const col = i % topAtlasSpec.cols;
      const row = Math.floor(i / topAtlasSpec.cols);

      // 3A. Rigid stone crown base slot (only repaints when cube state/rim/joins change)
      const crownKey = `${cubeState}|${rimColor}|${rimKind}|${joinKey}|${crownScreenDeg}`;
      if (crownSlotKeys[i] !== crownKey) {
        crownSlotKeys[i] = crownKey;
        paintQuartzCrownBaseSlot(
          crownBaseCtx,
          col * topAtlasSpec.crownBaseCellPx,
          row * topAtlasSpec.crownBaseCellPx,
          topAtlasSpec.crownBaseCellPx,
          {
            state: cubeState,
            isTopCrown: true,
            joinDirs,
            joinIsBridge,
            joinIsSpecimen,
            joinCounterDeg: crownScreenDeg,
            rimColor,
            rimKind,
            recordColor: recordOnQuartzColor,
          },
        );
        crownAtlasDirty = true;
      }

      // 3B. Transparent glyph ink + orientation base-line slot (zero repaints during turns!)
      const inkKey = `${shoulder}|${face}|${cubeState === 'assay_dim' ? 1 : 0}|${isAssay ? 1 : 0}|${showUnderline ? 1 : 0}|${allowMicroDeboss ? 1 : 0}|${projBucket}|${Math.round(viewDpr * 10)}`;
      if (topSlotKeys[i] !== inkKey) {
        topSlotKeys[i] = inkKey;
        paintQuartzInkSlot(
          topAtlasCtx,
          col * topAtlasSpec.cellPx,
          row * topAtlasSpec.cellPx,
          topAtlasSpec.cellPx,
          {
            face,
            state: cubeState,
            isAssay,
            microDeboss: allowMicroDeboss,
            mountScale: 1 / (1 + 0.226 * shoulder),
            showUnderline,
            projectedCubePx: projBucket || Math.round(estCubePx),
            renderDpr: viewDpr,
          },
        );
        topAtlasDirty = true;
      }

      // 3C. Transparent screen-upright badge slot (vein pill + Assay step pill/caret)
      const hasBadge = Boolean(veinLabel || stepLabel);
      const badgeInkAngleDeg = state.orientationMode === 'random' ? crownScreenDeg : 0;
      const badgeKey = hasBadge
        ? `${face}|${isAssay ? 1 : 0}|${showUnderline ? 1 : 0}|${badgeInkAngleDeg}|${veinLabel}|${stepLabel}|${stepIsEnd ? 1 : 0}|${stepDirKey}|${state.assayPathIsSpecimen ? 1 : 0}|${state.highContrast ? 1 : 0}|${projBucket}|${Math.round(viewDpr * 10)}`
        : '';
      if (badgeSlotKeys[i] !== badgeKey) {
        badgeSlotKeys[i] = badgeKey;
        if (hasBadge) {
          paintQuartzBadgeSlot(
            badgeAtlasCtx,
            col * topAtlasSpec.badgeCellPx,
            row * topAtlasSpec.badgeCellPx,
            topAtlasSpec.badgeCellPx,
            {
              face,
              isAssay,
              isTopCrown: true,
              showUnderline,
              inkAngleDeg: badgeInkAngleDeg,
              veinLabel,
              projectedCubePx: projBucket || Math.round(estCubePx),
              renderDpr: viewDpr,
              highContrast: state.highContrast,
              stepLabel,
              stepNum,
              stepIsEnd,
              stepOutDir,
              stepIsSpecimen: state.assayPathIsSpecimen,
              badgeCounterDeg: 0,
            },
          );
          badgeAtlasDirty = true;
        }
      }

      const isDimCube = cubeState === 'assay_dim';
      const cubeSeatMs = tumble.plan?.cubes?.[i]?.seatMs ?? tumble.plan?.cubes?.[i]?.landMs ?? 0;
      const cubeLanded = !tumble.active || (tumble.plan && tumble.elapsedMs >= cubeSeatMs);
      const sideMode = selectSideWallMode({ tumbleActive: tumble.active, cubeLanded, isAssayDim: isDimCube });
      const showCollar = shouldShowVeinCollar({
        hasVein,
        ruleset: state.ruleset,
        tumbleActive: tumble.active,
        elapsedMs: tumble.elapsedMs,
        cubeLandMs: cubeSeatMs,
      });

      // W3-S1-01: Keep physical stone body, bevel, crown & vein collar strictly rigid in the tray!
      //   - 'random': body sits at seeded 90-deg multiple (-cubeOrientations[i]), rotating with trayGroup.
      //   - 'aligned': body stays axis-aligned (0 rad) in its pocket; only the masked ink & badge layers counter-rotate!
      const cubeOrientDeg = normalizeOrientationAngle(state.cubeOrientations[i] || 0);
      const restLocalAngleDeg = state.orientationMode === 'random' ? cubeOrientDeg : 0;
      const layerAngles = computeCubeInkAndBadgeAngles(state.orientationMode, trayAngleRad, cubeOrientDeg);

      let bodyMat = _instMat4;
      if (tumble.active && tumble.plan) {
        const tb = evaluateTumbleCube(tumble.plan.cubes[i], tumble.elapsedMs, restLocalAngleDeg);
        _instPos.set(tb.x, tb.y, tb.z);
        _instQuat.set(tb.qx, tb.qy, tb.qz, tb.qw);
        _instScale.set(1, 1, 1);
        _instMat4.compose(_instPos, _instQuat, _instScale);
        if (Math.abs((tb.bevelScaleX || 1) - 1) > 1e-4 || Math.abs((tb.bevelScaleY || 1) - 1) > 1e-4) {
          const bsx = tb.bevelScaleX || 1;
          const bsy = tb.bevelScaleY || 1;
          _instBodyPos.set(tb.x, tb.y - spec.cubeHeight * 0.5 * (1 - bsy), tb.z);
          _instBodyScale.set(bsx, bsy, bsx);
          _instBodyMat4.compose(_instBodyPos, _instQuat, _instBodyScale);
          bodyMat = _instBodyMat4;
        }
      } else {
        // Resting / Active-Play / Assay physical 3D micro-pose
        let liftY = 0;
        let tiltX = 0;
        let sx = 1;
        let sy = 1;
        let ox = 0;
        let oz = 0;

        if (isAssay) {
          if (assaySet.has(i)) liftY += 0.085;
          if (state.hoverLogicalIndex === i) liftY += assaySet.has(i) ? 0.024 : 0.036;
        } else {
          if (headIdx === i) {
            liftY += cubeState === 'bridge_3x_head' ? 0.132 : 0.115;
            tiltX = cubeState === 'bridge_3x_head' ? 0.062 : 0.055; // crisp subtle tilt toward player on active head
          } else if (traceSet.has(i)) {
            liftY += 0.062;
          } else if (state.hoverLogicalIndex === i) {
            liftY += 0.036;
          }
        }

        if (pose) {
          // Translate rig micro-excursions safely into world units (<= 0.04 units)
          const pxToWorld = spec.cubeSpan / 58;
          ox += (pose.offsetX || 0) * pxToWorld;
          oz += (pose.offsetY || 0) * pxToWorld * 0.45;
          liftY += Math.max(0, (pose.zLift || 0) * pxToWorld * 0.65);
          sx = clamp(pose.bevelScaleX || 1, 0.96, 1.035);
          sy = clamp(pose.bevelScaleY || 1, 0.96, 1.035);
        }

        _instPos.set(cell.x + ox, spec.restCenterY + liftY, cell.z + oz);
        const localYawRad = layerAngles.bodyYawRad;
        const quarterErr = Math.abs(localYawRad - Math.round(localYawRad / (Math.PI * 0.5)) * (Math.PI * 0.5));
        if (quarterErr > maxBodyYawErr) maxBodyYawErr = quarterErr;
        _tmpEuler.set(tiltX, localYawRad, 0, 'YXZ');
        _instQuat.setFromEuler(_tmpEuler);
        _instScale.set(sx, sy, sx);
        _instMat4.compose(_instPos, _instQuat, _instScale);
      }

      // Route cube i into shared InstancedMesh pools (rigid crown + masked ink + screen-upright badges)
      const crownUvR = crownUvRects[i];
      const inkUvR = topUvRects[i];
      const inkCos = Math.cos(layerAngles.inkUvCwRad);
      const inkSin = Math.sin(layerAngles.inkUvCwRad);

      if (isDimCube) {
        if (cubeSidesDimInst) cubeSidesDimInst.setMatrixAt(sideDimN++, _instMat4);
        if (cubeBevelDimInst) cubeBevelDimInst.setMatrixAt(bevelDimN++, _instMat4);
        if (cubeTopDimInst && topDimUvArr) {
          cubeTopDimInst.setMatrixAt(topDimN, _instMat4);
          const o = topDimN * 4;
          topDimUvArr[o] = crownUvR[0];
          topDimUvArr[o + 1] = crownUvR[1];
          topDimUvArr[o + 2] = crownUvR[2];
          topDimUvArr[o + 3] = crownUvR[3];
          topDimN++;
        }
        if (cubeInkDimInst && inkDimUvArr && inkDimRotArr) {
          cubeInkDimInst.setMatrixAt(inkDimN, _instMat4);
          const o = inkDimN * 4;
          inkDimUvArr[o] = inkUvR[0];
          inkDimUvArr[o + 1] = inkUvR[1];
          inkDimUvArr[o + 2] = inkUvR[2];
          inkDimUvArr[o + 3] = inkUvR[3];
          const r2 = inkDimN * 2;
          inkDimRotArr[r2] = inkCos;
          inkDimRotArr[r2 + 1] = inkSin;
          inkDimN++;
        }
      } else {
        if (sideMode === 'tumble_glyphs') {
          if (cubeSidesTumbleInst && sideSlotsAArr && sideSlotBArr) {
            cubeSidesTumbleInst.setMatrixAt(sideTumbleN, bodyMat);
            const slots = cubeSideSlotTable[i];
            const o = sideTumbleN * 4;
            sideSlotsAArr[o] = slots[0];
            sideSlotsAArr[o + 1] = slots[1];
            sideSlotsAArr[o + 2] = slots[2];
            sideSlotsAArr[o + 3] = slots[3];
            sideSlotBArr[sideTumbleN] = slots[4];
            sideTumbleN++;
          }
        } else if (cubeSidesSettledInst) {
          cubeSidesSettledInst.setMatrixAt(sideSettledN++, bodyMat);
        }
        if (cubeBevelActiveInst) cubeBevelActiveInst.setMatrixAt(bevelActN++, bodyMat);
        if (cubeTopActiveInst && topActUvArr) {
          cubeTopActiveInst.setMatrixAt(topActN, _instMat4);
          const o = topActN * 4;
          topActUvArr[o] = crownUvR[0];
          topActUvArr[o + 1] = crownUvR[1];
          topActUvArr[o + 2] = crownUvR[2];
          topActUvArr[o + 3] = crownUvR[3];
          topActN++;
        }
        if (cubeInkActiveInst && inkActUvArr && inkActRotArr) {
          cubeInkActiveInst.setMatrixAt(inkActN, _instMat4);
          const o = inkActN * 4;
          inkActUvArr[o] = inkUvR[0];
          inkActUvArr[o + 1] = inkUvR[1];
          inkActUvArr[o + 2] = inkUvR[2];
          inkActUvArr[o + 3] = inkUvR[3];
          const r2 = inkActN * 2;
          inkActRotArr[r2] = inkCos;
          inkActRotArr[r2 + 1] = inkSin;
          inkActN++;
        }
      }

      if (hasBadge && cubeBadgeInst && badgeUvArr && badgeRotArr) {
        const bUvR = badgeUvRects[i];
        const invBadgeS = 1 / Math.max(0.5, layerAngles.badgeMidScale);
        cubeBadgeInst.setMatrixAt(badgeN, _instMat4);
        const o = badgeN * 4;
        badgeUvArr[o] = bUvR[0];
        badgeUvArr[o + 1] = bUvR[1];
        badgeUvArr[o + 2] = bUvR[2];
        badgeUvArr[o + 3] = bUvR[3];
        const r2 = badgeN * 2;
        badgeRotArr[r2] = Math.cos(layerAngles.badgeUvCwRad) * invBadgeS;
        badgeRotArr[r2 + 1] = Math.sin(layerAngles.badgeUvCwRad) * invBadgeS;
        badgeN++;
      }

      if (showCollar) {
        if (isDimCube) {
          if (veinRingDimInst && veinRingDimN < MAX_VEINS) veinRingDimInst.setMatrixAt(veinRingDimN++, _instMat4);
        } else {
          if (veinRingActiveInst && veinRingActN < MAX_VEINS) {
            veinRingActiveInst.setMatrixAt(veinRingActN, _instMat4);
            if (veinRingGleamArr) veinRingGleamArr[veinRingActN] = cellVeinGleam;
            veinRingActN++;
          }
          if (showFullPips && veinPipInst && veinPipN < MAX_VEINS) {
            veinPipInst.setMatrixAt(veinPipN, _instMat4);
            if (veinPipGleamArr) veinPipGleamArr[veinPipN] = cellVeinGleam;
            veinPipN++;
          }
        }
      }
    }

    const commitInst = (inst, n) => {
      if (!inst) return;
      inst.count = n;
      inst.visible = n > 0;
      if (n > 0) inst.instanceMatrix.needsUpdate = true;
    };
    commitInst(cubeSidesSettledInst, sideSettledN);
    commitInst(cubeSidesTumbleInst, sideTumbleN);
    commitInst(cubeSidesDimInst, sideDimN);
    commitInst(cubeBevelActiveInst, bevelActN);
    commitInst(cubeBevelDimInst, bevelDimN);
    commitInst(cubeTopActiveInst, topActN);
    commitInst(cubeTopDimInst, topDimN);
    commitInst(cubeInkActiveInst, inkActN);
    commitInst(cubeInkDimInst, inkDimN);
    commitInst(cubeBadgeInst, badgeN);
    commitInst(veinRingActiveInst, veinRingActN);
    commitInst(veinRingDimInst, veinRingDimN);
    commitInst(veinPipInst, veinPipN);
    if (topActN > 0 && cubeTopActiveUvAttr) cubeTopActiveUvAttr.needsUpdate = true;
    if (topDimN > 0 && cubeTopDimUvAttr) cubeTopDimUvAttr.needsUpdate = true;
    if (inkActN > 0 && cubeInkActiveUvAttr && cubeInkActiveRotAttr) {
      cubeInkActiveUvAttr.needsUpdate = true;
      cubeInkActiveRotAttr.needsUpdate = true;
    }
    if (inkDimN > 0 && cubeInkDimUvAttr && cubeInkDimRotAttr) {
      cubeInkDimUvAttr.needsUpdate = true;
      cubeInkDimRotAttr.needsUpdate = true;
    }
    if (badgeN > 0 && cubeBadgeUvAttr && cubeBadgeRotAttr) {
      cubeBadgeUvAttr.needsUpdate = true;
      cubeBadgeRotAttr.needsUpdate = true;
    }
    if (sideTumbleN > 0 && cubeSidesTumbleSlotsA && cubeSidesTumbleSlotB) {
      cubeSidesTumbleSlotsA.needsUpdate = true;
      cubeSidesTumbleSlotB.needsUpdate = true;
    }
    if (veinRingActN > 0 && veinRingActiveGleamAttr) veinRingActiveGleamAttr.needsUpdate = true;
    if (veinPipN > 0 && veinPipGleamAttr) veinPipGleamAttr.needsUpdate = true;

    if (crownAtlasDirty) crownBaseTex.needsUpdate = true;
    if (topAtlasDirty) topAtlasTex.needsUpdate = true;
    if (badgeAtlasDirty) badgeAtlasTex.needsUpdate = true;
    stats.lastTurnBodyMaxYawErrorRad = +maxBodyYawErr.toFixed(6);

    stats.lastFrameCubeDraws = count;
    stats.lastFrameGlyphDraws = count;
    stats.lastFrameOnQuartzColors = [...onQuartzSet];
    stats.lastFrameVeinGleamPeak = +peakVeinGleam.toFixed(3);
    stats.lastFrameVeinGleamCells = veinGleamByCell;
    const brassGleamVal = (frame && frame.brassGleamProgress >= 0 && frame.brassGleamProgress < 1)
      ? Math.sin(frame.brassGleamProgress * Math.PI)
      : 0;
    stats.lastFrameBrassGleamPeak = +brassGleamVal.toFixed(3);
    brassMat.emissive.setHex(brassGleamVal > 0.001 ? BRASS_PLATE_SURFACE.gleamEmissiveHex : 0x000000);
    brassMat.emissiveIntensity = brassGleamVal * BRASS_PLATE_SURFACE.gleamMaxIntensity;

    syncPocketEcho(echoIndices);
    syncParticles3D();

    renderer.render(scene, camera);

    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    stats.lastSubmitMs = +dt.toFixed(2);
    watchdog.noteSubmit(dt);
    if (!slowNotified && watchdog.isSlow()) {
      slowNotified = true;
      if (onSlowFrames) onSlowFrames(watchdog.getStats());
    }
  }

  // ── 8. Exact Perspective Projection & Raycast Hit-Testing (Shared Interface) ─
  const _projV = new THREE.Vector3();
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _hitWorld = new THREE.Vector3();
  const _hitLocal = new THREE.Vector3();
  const _invTray = new THREE.Matrix4();
  const _cubePlane = new THREE.Plane();

  function toScreenPoint(lx, ly, lz) {
    _projV.set(lx, ly, lz).applyMatrix4(trayGroup.matrixWorld).project(camera);
    return {
      x: (_projV.x + 1) * 0.5 * viewW,
      y: (1 - _projV.y) * 0.5 * viewH,
    };
  }

  function projectSingleCell(logicalIdx, rot) {
    const spec = state.spec;
    const n = spec.gridSize;
    const cell = spec.cells[logicalIdx];
    const half = spec.cubeSpan * 0.5;
    const topY = spec.cubeTopY;
    const vis = logicalToVisualCoords(cell.r, cell.c, n, rot);
    const vIdx = vis.r * n + vis.c;

    const center = toScreenPoint(cell.x, topY, cell.z);
    const cNW = toScreenPoint(cell.x - half, topY, cell.z - half);
    const cNE = toScreenPoint(cell.x + half, topY, cell.z - half);
    const cSE = toScreenPoint(cell.x + half, topY, cell.z + half);
    const cSW = toScreenPoint(cell.x - half, topY, cell.z + half);

    // Compute clean inscribed/tight screen rect centered on projected top face across ALL 4 rotations
    // (pair screen-topmost & screen-bottommost corners so 90/270 deg rotations measure horizontal X span!)
    const corners = [cNW, cNE, cSE, cSW];
    const minX = Math.min(cNW.x, cNE.x, cSE.x, cSW.x);
    const maxX = Math.max(cNW.x, cNE.x, cSE.x, cSW.x);
    const minY = Math.min(cNW.y, cNE.y, cSE.y, cSW.y);
    const maxY = Math.max(cNW.y, cNE.y, cSE.y, cSW.y);
    const byY = corners.slice().sort((a, b) => a.y - b.y);
    const topSpanX = Math.abs(byY[1].x - byY[0].x);
    const botSpanX = Math.abs(byY[3].x - byY[2].x);
    const width = Math.max(1, (topSpanX + botSpanX) * 0.5);
    const height = Math.max(1, maxY - minY);
    const x = center.x - width * 0.5;
    const y = center.y - height * 0.5;

    return {
      vr: vis.r,
      vc: vis.c,
      vIdx,
      logicalIdx,
      x,
      y,
      width,
      height,
      size: Math.min(width, height),
      cx: center.x,
      cy: center.y,
      bbox: { minX, maxX, minY, maxY },
      corners: [cNW, cNE, cSE, cSW],
    };
  }

  function syncTrayTransformForProjection() {
    const trayAngleRad = currentTrayAngleRad();
    lastTrayRotScale = computeTrayRotationScale(trayAngleRad, lastFraming);
    trayGroup.rotation.y = -trayAngleRad;
    trayGroup.scale.setScalar(lastTrayRotScale);
    trayGroup.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
  }

  function projectCellRects() {
    syncTrayTransformForProjection();
    const n = state.spec.gridSize;
    const rot = rig ? rig.getRotation() : state.rotation;
    const rects = new Array(n * n);
    for (let logicalIdx = 0; logicalIdx < n * n; logicalIdx++) {
      const rect = projectSingleCell(logicalIdx, rot);
      rects[rect.vIdx] = rect;
    }
    return rects;
  }

  function hitTestCell(localX, localY) {
    if (viewW <= 0 || viewH <= 0) return null;
    syncTrayTransformForProjection();

    const spec = state.spec;
    const n = spec.gridSize;
    const rot = rig ? rig.getRotation() : state.rotation;
    _ndc.set((localX / viewW) * 2 - 1, -(localY / viewH) * 2 + 1);
    _raycaster.setFromCamera(_ndc, camera);

    // Intersect top-face plane y = cubeTopY * scale in world space, then transform into trayGroup local space
    // (works smoothly even mid-90-degree rotation with dynamic s(theta) scaling!).
    _cubePlane.set(UP_AXIS, -(spec.cubeTopY * (trayGroup.scale.y || 1)));
    if (!_raycaster.ray.intersectPlane(_cubePlane, _hitWorld)) return null;

    _invTray.copy(trayGroup.matrixWorld).invert();
    _hitLocal.copy(_hitWorld).applyMatrix4(_invTray);

    const halfInner = spec.innerSpan * 0.5;
    if (
      _hitLocal.x < -halfInner || _hitLocal.x > halfInner ||
      _hitLocal.z < -halfInner || _hitLocal.z > halfInner
    ) {
      return null;
    }

    const colF = (_hitLocal.x + halfInner) / spec.stride;
    const rowF = (_hitLocal.z + halfInner) / spec.stride;
    const c = clamp(Math.floor(colF), 0, n - 1);
    const r = clamp(Math.floor(rowF), 0, n - 1);
    const logicalIdx = r * n + c;
    const cell = spec.cells[logicalIdx];
    const localU = (_hitLocal.x - cell.x) / spec.cellSpan;
    const localV = (_hitLocal.z - cell.z) / spec.cellSpan;

    // Outside physical pocket cell (divider gap check kept generous for Phase-1 100% cell bounds)
    if (Math.abs(localU) > 0.56 || Math.abs(localV) > 0.56) return null;

    const rect = projectSingleCell(logicalIdx, rot);
    // Keep a finger in the cedar channel neutral, even on the fitted lens.
    if (playTray && (Math.abs(localX - rect.cx) > rect.width * .5 ||
                     Math.abs(localY - rect.cy) > rect.height * .5)) return null;

    return {
      vr: rect.vr,
      vc: rect.vc,
      vIdx: rect.vIdx,
      logicalIdx,
      cx: rect.cx,
      cy: rect.cy,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      size: rect.size,
      localU,
      localV,
      worldPoint: { x: _hitWorld.x, y: _hitWorld.y, z: _hitWorld.z },
    };
  }

  function raycastCell(clientX, clientY) {
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') {
      return hitTestCell(clientX, clientY);
    }
    const r = canvas.getBoundingClientRect();
    return hitTestCell(clientX - r.left, clientY - r.top);
  }

  // ── 9. Animation Stepping, Tumble, Rotation & Sleeping 0 Hz rAF Loop ───────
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

    if (rotAnim.active) {
      rotAnim.elapsedMs += dt;
      if (rotAnim.elapsedMs >= rotAnim.durationMs) {
        rotAnim.active = false;
        rotAnim.currentAngle = rotAnim.targetAngle;
        state.rotation = rotAnim.nextRotation;
        const cb = rotAnim.onComplete;
        rotAnim.onComplete = null;
        if (cb) cb(state.rotation);
      } else {
        const u = EASING.easeSluiceRotate(rotAnim.elapsedMs / rotAnim.durationMs);
        rotAnim.currentAngle = rotAnim.startAngle + (rotAnim.targetAngle - rotAnim.startAngle) * u;
      }
    }
  }

  function needsAnimation() {
    if (destroyed) return false;
    if (tumble.active || rotAnim.active) return true;
    if (rig && !rig.isIdle()) return true;
    if (rig && state.motionProfile === 'full' && !isCurrentlyVeiled() && !state.isAssay) {
      const gf = rig.getFrameState();
      if (gf.ghostTraceActive && (gf.ghostTraceElapsedMs || 0) < GHOST_GLIDE_MS) return true;
    }
    if (particles && particles.getActiveCount() > 0) return true;
    return false;
  }

  function onRafFrame(ts) {
    rafId = null;
    if (destroyed) return;
    inFrame = true;
    needsNextFrame = false;
    stats.rafTicks++;

    const rawDt = lastRafTs === null ? 16.67 : ts - lastRafTs;
    lastRafTs = ts;
    if (rawDt > 0 && rawDt < 500) watchdog.noteInterval(rawDt);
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
      lastRafTs = null; // sleep cleanly at 0 Hz when idle!
    }
  }

  function scheduleRaf() {
    if (destroyed || clock.isDeterministic()) return;
    if (rafId !== null || inFrame) {
      needsNextFrame = true;
      return;
    }
    rafId = requestRaf(onRafFrame);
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
    state.veiled = false;
    if (lastFramedVeiled !== false) updateCameraFraming(false);
    const plan = createTumblePlan({
      gridSize: state.gridSize,
      seed: opts.seed !== undefined ? opts.seed : state.seed,
      veinIndices: state.veinIndices,
      ruleset: state.ruleset,
      rotation: opts.rotation !== undefined ? opts.rotation : state.rotation,
      durationMs: opts.durationMs || TUMBLE_3D_DURATION_MS,
      camera,
      topFrustumMargin: TUMBLE_CONSTRAINTS.topFrustumMargin,
    });
    tumble.plan = plan;
    tumble.durationMs = plan.durationMs;
    tumble.completeFired = false;
    tumblePhaseTracker.begin(plan, clock.now());

    const contactPayload = {
      primaryContacts: [...(plan.primaryContacts || [])],
      reboundContacts: [...(plan.reboundContacts || [])],
      firstContactMs: plan.firstContactMs,
      lastFirstContactMs: plan.lastFirstContactMs,
      earliestReboundMs: plan.earliestReboundMs,
      landingTimestampsMs: [...plan.landingTimestampsMs],
      bounce2TimestampsMs: [...(plan.bounce2TimestampsMs || [])],
    };

    const reduced = (opts.motionProfile || state.motionProfile) === 'reduced' || Boolean(opts.instant);
    if (reduced) {
      tumble.active = false;
      tumble.elapsedMs = plan.durationMs;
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
      durationMs: plan.durationMs,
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
    rotAnim.active = false;
    state.veiled = true;
    if (lastFramedVeiled !== true) updateCameraFraming(true);
    if (!opts?.deferRender) renderFrame();
    stopIdleRaf();
  }

  function openFromPause(opts = {}) {
    tumble.active = false;
    state.veiled = false;
    if (lastFramedVeiled !== false) updateCameraFraming(false);
    if (!opts?.deferRender) renderFrame();
  }

  function rotate(dir = 1, opts = {}) {
    const stepDir = dir < 0 ? -1 : 1;
    const nextRot = normalizeRotation(state.rotation + stepDir);
    if (state.motionProfile === 'reduced' || opts.instant) {
      rotAnim.active = false;
      state.rotation = nextRot;
      rotAnim.currentAngle = nextRot * (Math.PI * 0.5);
      renderFrame();
      if (typeof opts.onComplete === 'function') opts.onComplete(nextRot);
      return nextRot;
    }
    const startAngle = currentTrayAngleRad();
    rotAnim.active = true;
    rotAnim.elapsedMs = 0;
    rotAnim.durationMs = KINEMATICS.TRAY_ROTATE_90_MS;
    rotAnim.startAngle = startAngle;
    rotAnim.targetAngle = startAngle + stepDir * (Math.PI * 0.5);
    rotAnim.currentAngle = startAngle;
    rotAnim.nextRotation = nextRot;
    rotAnim.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    requestRender();
    return nextRot;
  }

  function resize(next = {}) {
    if (destroyed) return getLayout();
    const prevW = viewW;
    const prevH = viewH;
    const prevRawDpr = rawDpr;
    const w = Math.max(120, Math.round(Number(next.width ?? next.outerPx ?? viewW) || 360));
    const h = Math.max(120, Math.round(Number(next.height ?? next.outerPx ?? viewH) || 360));
    if (next.dpr !== undefined) {
      const nextRaw = Number(next.dpr);
      if (Number.isFinite(nextRaw) && nextRaw > 0) rawDpr = nextRaw;
    }
    const gridChanged = (next.gridSize === 4 || next.gridSize === 5) && next.gridSize !== state.gridSize;
    if (gridChanged) state.gridSize = next.gridSize;
    const sizeChanged = w !== prevW || h !== prevH || Math.abs(rawDpr - prevRawDpr) > 1e-4;

    viewW = w;
    viewH = h;
    playTray = next.playTray ?? playTray;
    if (canvas.style) {
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    if (gridChanged) rebuildGridGeometry();
    updateCameraFraming();

    if (next.immediate === true || gridChanged) {
      if (resizeTimerId !== null) {
        clock.clearTimeout(resizeTimerId);
        resizeTimerId = null;
      }
      rebuildTopAtlas(gridChanged);
      applyAreaAwareBackingBudget({ forceResize: sizeChanged || gridChanged });
      renderFrame();
      return getLayout();
    }

    applyAreaAwareBackingBudget({ forceResize: sizeChanged });
    renderFrame();
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
    }
    resizeTimerId = clock.setTimeout(() => {
      resizeTimerId = null;
      if (destroyed) return;
      rebuildTopAtlas(true);
      applyAreaAwareBackingBudget({ forceResize: false });
      renderFrame();
    }, RENDER_BUDGETS.resizeAtlasDebounceMs);
    return getLayout();
  }

  function setQuality(tier) {
    const norm = typeof tier === 'string' ? tier.toLowerCase() : '';
    const nextTier = norm === 'high' ? 'high' : norm === 'ultra' ? 'ultra' : null;
    if (!nextTier || destroyed) return currentQualityTier;
    if (nextTier === currentQualityTier) return currentQualityTier;

    currentQualityTier = nextTier;
    const qCfg = getQualityConfig();

    // 1. Live compact R8+Depth24 shadow map switch (disposes old color + depthTexture cleanly -> zero GPU leaks!)
    if (keyLight.shadow.mapSize.x !== qCfg.shadowMapSize || keyLight.shadow.mapSize.y !== qCfg.shadowMapSize || !keyLight.shadow.map) {
      allocateCompactShadowMap(keyLight, qCfg.shadowMapSize);
    }
    keyLight.shadow.radius = qCfg.shadowRadius;

    // 2. Anisotropy cap (16x Ultra vs 8x High) across all active surface textures
    const aniso = currentAniso();
    for (const tex of anisoTextures) {
      tex.anisotropy = aniso;
      tex.needsUpdate = true;
    }

    // 3. Studio reflection probe intensity scaling across all registered PBR materials
    scene.environmentIntensity = qCfg.envScale;
    for (let i = 0; i < envMaterialBindings.length; i++) {
      const b = envMaterialBindings[i];
      b.mat.envMapIntensity = b.baseEnv * qCfg.envScale;
    }

    // 4. Procedural bump maps toggle & hidden floorBumpTex reclamation (before area-aware budget solve!)
    if (qCfg.useBumpMaps) {
      if (!floorBumpTex) {
        floorBumpTex = trackTex(buildPocketFloorBumpTex(doc, renderer, state.gridSize, aniso));
      }
    } else if (floorBumpTex) {
      floorBumpTex = swapTex(floorBumpTex, null);
    }
    for (let i = 0; i < bumpBindings.length; i++) {
      const b = bumpBindings[i];
      const targetBump = (!b.mat.normalMap && qCfg.useBumpMaps) ? b.getTex() : null;
      if (b.mat.bumpMap !== targetBump) {
        b.mat.bumpMap = targetBump;
        b.mat.bumpScale = b.bumpScale;
        b.mat.needsUpdate = true;
      }
    }

    // 5. Top atlas sizing & shared area-aware backing-store budget solve (W3-S4-08)
    rebuildTopAtlas(false);
    applyAreaAwareBackingBudget({ forceResize: true });

    // 6. Sculpted vein_collar detail (full crystal corner pips + shadows on Ultra; clean ring on High)
    applyVeinCollarQuality();

    renderFrame();
    return currentQualityTier;
  }

  function getQuality() {
    return currentQualityTier;
  }

  function setBoard(next = {}) {
    const nextGrid = next.gridSize === 5 ? 5 : next.gridSize === 4 ? 4 : state.gridSize;
    const gridChanged = nextGrid !== state.gridSize;
    state.gridSize = nextGrid;
    if (Array.isArray(next.faces)) state.faces = next.faces.map(normalizeFace);
    if (Array.isArray(next.cubeFaces)) state.cubeFaces = next.cubeFaces.map((f) => f.map(normalizeFace));
    else if (Array.isArray(next.faces)) state.cubeFaces = [];
    if (Array.isArray(next.cubeOrientations)) state.cubeOrientations = next.cubeOrientations.map(normalizeOrientationAngle);
    else if (next.seed !== undefined && next.seed !== state.seed) state.cubeOrientations = [];
    if (next.orientationMode === 'aligned' || next.orientationMode === 'random') {
      state.orientationMode = next.orientationMode;
    }
    if (Array.isArray(next.veinIndices)) state.veinIndices = [...next.veinIndices];
    if (next.ruleset === 'classic' || next.ruleset === 'quartz') state.ruleset = next.ruleset;
    if (next.seed !== undefined) state.seed = normalizeSeed(next.seed);
    if (Number.isInteger(next.rotation)) {
      state.rotation = normalizeRotation(next.rotation);
      rotAnim.active = false;
      rotAnim.currentAngle = state.rotation * (Math.PI * 0.5);
    }
    let plateChanged = false;
    if (typeof next.dailyDateStr === 'string' && next.dailyDateStr !== state.dailyDateStr) {
      state.dailyDateStr = next.dailyDateStr;
      // W6-S4-04 / W3-P-N02: allocate Daily lid plate texture ONLY while Daily Dig is active; reclaim otherwise!
      const showPlate = Boolean(state.dailyDateStr);
      veilDailyPlateMat.map = swapTex(
        veilDailyPlateMat.map,
        showPlate ? buildDailyLidPlateTex(doc, renderer, state.dailyDateStr, currentAniso()) : null,
      );
      veilDailyPlateMat.needsUpdate = true;
      if (lidDailyPlateMesh) lidDailyPlateMesh.visible = showPlate;
      if (lidDailyFrameMesh) lidDailyFrameMesh.visible = showPlate;
      plateChanged = true;
    }

    if (gridChanged || !cubeSubGeos) {
      rebuildTopAtlas(true);
      rebuildGridGeometry();
      updateCameraFraming();
      applyAreaAwareBackingBudget({ forceResize: false });
    } else {
      repaintSideAtlas(state.orientationMode === 'random');
      syncCubeFaceUvs();
      clearAllTopSlotKeys();
      if (plateChanged) applyAreaAwareBackingBudget({ forceResize: false });
    }
    requestRender();
  }

  function setState(next = {}, opts = {}) {
    const prevAssay = state.isAssay;
    if (Array.isArray(next.tracePath)) state.tracePath = [...next.tracePath];
    if (Array.isArray(next.assayPath)) state.assayPath = [...next.assayPath];
    if (typeof next.assayPathIsSpecimen === 'boolean') state.assayPathIsSpecimen = next.assayPathIsSpecimen;
    if (Number.isInteger(next.focusedVisualIndex)) state.focusedVisualIndex = next.focusedVisualIndex;
    if (Number.isInteger(next.glintCellIndex)) state.glintCellIndex = next.glintCellIndex;
    if (Number.isInteger(next.hoverLogicalIndex)) state.hoverLogicalIndex = next.hoverLogicalIndex;
    if (typeof next.highContrast === 'boolean') state.highContrast = next.highContrast;
    if (typeof next.isAssay === 'boolean') state.isAssay = next.isAssay;
    if (typeof next.veiled === 'boolean') {
      state.veiled = next.veiled;
      const veiledNow = isCurrentlyVeiled();
      if (veiledNow !== lastFramedVeiled) updateCameraFraming(veiledNow);
    }
    if (next.motionProfile === 'reduced' || next.motionProfile === 'full') {
      state.motionProfile = next.motionProfile;
      if (state.motionProfile === 'reduced') {
        if (rotAnim.active) {
          rotAnim.active = false;
          state.rotation = rotAnim.nextRotation;
          rotAnim.currentAngle = state.rotation * (Math.PI * 0.5);
          const rcb = rotAnim.onComplete;
          rotAnim.onComplete = null;
          if (rcb && !isCurrentlyVeiled()) rcb(state.rotation);
        }
        if (tumble.active) skipTumble();
      }
    }
    if (next.orientationMode === 'aligned' || next.orientationMode === 'random') {
      if (state.orientationMode !== next.orientationMode) {
        state.orientationMode = next.orientationMode;
        repaintSideAtlas(state.orientationMode === 'random');
        clearAllTopSlotKeys();
      }
    }
    if (state.isAssay !== prevAssay) {
      rebuildTopAtlas(false);
      applyAreaAwareBackingBudget({ forceResize: false });
    }
    if (!opts?.deferRender) requestRender();
  }

  function setTableArtImage(img) {
    if (destroyed || !img) return;
    tableArtLoaded = true;
    // W6-S4-01: Preserve higher-res Cycles-baked desk-albedo PBR planks when already hydrated!
    if (!deskPbrLoaded) {
      tableMat.map = swapTex(tableMat.map, buildCedarTableDiffuse(doc, renderer, img, currentAniso()));
      tableMat.needsUpdate = true;
      applyAreaAwareBackingBudget({ forceResize: false });
      requestRender();
    }
  }

  // W3-S4-04 / W6-S6-11: Visible PBR material-consumer list for this renderer instance.
  function getVisiblePbrConsumers() {
    const consumers = ['core'];
    if (propsVisibility.loupe) consumers.push('loupe');
    if (propsVisibility.notebook) consumers.push('notebook');
    if (propsVisibility.quartz) consumers.push('quartz');
    return consumers;
  }

  function getPbrGeneration() {
    return pbrGeneration;
  }

  function pbrSamplerSig(opts, aniso) {
    return `${opts.srgb ? 'srgb' : 'lin'}:${opts.repeatX ?? 1}x${opts.repeatY ?? 1}:${opts.clampEdge ? 'clamp' : 'rep'}:${aniso}`;
  }

  function bindOrReusePbr(pbrId, img, opts, aniso, retireFn, consumer = 'core') {
    if (!img) return null;
    const sig = pbrSamplerSig(opts, aniso);
    const prev = boundPbrRecords.get(pbrId);
    if (prev && prev.img === img && prev.samplerSig === sig && prev.tex) {
      return { tex: prev.tex, reused: true };
    }
    const tex = trackTex(makeImagePbrTexture(img, renderer, { ...opts, anisoCap: aniso }));
    if (!tex) return null;
    if (prev && prev.tex && prev.tex !== tex) {
      retireFn(prev.tex);
      pbrReleaseCount++;
    }
    boundPbrRecords.set(pbrId, { img, samplerSig: sig, tex, consumer });
    pbrUploadCount++;
    return { tex, reused: false };
  }

  function releaseBoundPbr(pbrId, retireFn) {
    const prev = boundPbrRecords.get(pbrId);
    if (!prev) return false;
    boundPbrRecords.delete(pbrId);
    if (prev.tex) {
      retireFn(prev.tex);
      pbrReleaseCount++;
    }
    return true;
  }

  function refreshPbrCounters() {
    const hiddenPropSlots = (!propsVisibility.notebook ? 4 : 0) + (!propsVisibility.quartz ? 4 : 0);
    reclaimedHiddenTextureCount = hiddenPropSlots
      + (!floorBumpTex ? 1 : 0)
      + (!portraitFeatherTex ? 1 : 0)
      + (!veilDailyPlateMat.map ? 1 : 0);
    activeGpuPbrTextureCount = boundPbrRecords.size;
    pbrTextureCount = boundPbrRecords.size;
    pbrTexturesLoaded = boundPbrRecords.size > 0;
  }

  // W6-S4-01 / OD-W6-01 / W3-S4-04 / W6-S6-11: Hydrate Cycles-baked seamless PBR maps
  // with monotonic generation guard, core-preserving accumulation, sampler-keyed reuse (0 duplicate uploads),
  // and clean disposal of replaced placeholders.
  function setPbrImages(pbrMap, meta = {}) {
    if (destroyed) {
      pbrStaleIgnoredCount++;
      return false;
    }
    if (meta && meta.generation !== undefined && meta.generation !== null && meta.generation !== pbrGeneration) {
      pbrStaleIgnoredCount++;
      return false;
    }
    if (!pbrMap || typeof pbrMap !== 'object') return false;

    // Accumulate monotonically so partial prop arrivals never overwrite/drop core images.
    cachedPbrMap = cachedPbrMap ? { ...cachedPbrMap, ...pbrMap } : { ...pbrMap };
    const aniso = currentAniso();
    const toDispose = new Set();
    const retire = (oldTex) => {
      if (oldTex) {
        anisoTextures.delete(oldTex);
        toDispose.add(oldTex);
      }
    };
    let changed = false;

    // 1. Deep hand-planed Ouachita aged walnut workbench planks (desk-albedo / desk-normal / desk-orm)
    const deskAlb = bindOrReusePbr('desk-albedo', cachedPbrMap['desk-albedo'], { srgb: true, repeatX: 2.2, repeatY: 2.4 }, aniso, retire, 'core');
    const deskNrm = bindOrReusePbr('desk-normal', cachedPbrMap['desk-normal'], { srgb: false, repeatX: 2.2, repeatY: 2.4 }, aniso, retire, 'core');
    const deskOrm = bindOrReusePbr('desk-orm', cachedPbrMap['desk-orm'], { srgb: false, repeatX: 2.2, repeatY: 2.4 }, aniso, retire, 'core');
    let deskDirty = false;
    if (deskAlb && (!deskAlb.reused || tableMat.map !== deskAlb.tex)) {
      if (tableMat.map && tableMat.map !== deskAlb.tex) retire(tableMat.map);
      tableMat.map = deskAlb.tex;
      tableMat.color.setHex(0xffffff);
      deskPbrLoaded = true;
      tableArtLoaded = true;
      deskDirty = true;
      changed = true;
    }
    if (deskNrm && (!deskNrm.reused || tableMat.normalMap !== deskNrm.tex)) {
      if (tableMat.normalMap && tableMat.normalMap !== deskNrm.tex) retire(tableMat.normalMap);
      tableMat.normalMap = deskNrm.tex;
      tableMat.normalScale.set(0.95, 0.95);
      tableMat.bumpMap = null;
      deskDirty = true;
      changed = true;
    }
    if (deskOrm && (!deskOrm.reused || tableMat.roughnessMap !== deskOrm.tex)) {
      if (tableMat.roughnessMap && tableMat.roughnessMap !== cedarRoughTex && tableMat.roughnessMap !== deskOrm.tex) retire(tableMat.roughnessMap);
      tableMat.roughnessMap = deskOrm.tex;
      tableMat.aoMap = deskOrm.tex;
      tableMat.aoMapIntensity = 0.72;
      tableMat.roughness = 1.0;
      deskDirty = true;
      changed = true;
    }
    if (deskDirty) tableMat.needsUpdate = true;

    // 2. Warm oiled aromatic red-cedar (sluice frame, lip, dividers & low-key dark Veil lid/frame)
    const cedarAlb = bindOrReusePbr('cedar-albedo', cachedPbrMap['cedar-albedo'], { srgb: true, repeatX: 2, repeatY: 1 }, aniso, retire, 'core');
    const cedarNrm = bindOrReusePbr('cedar-normal', cachedPbrMap['cedar-normal'], { srgb: false, repeatX: 2, repeatY: 1 }, aniso, retire, 'core');
    const cedarOrm = bindOrReusePbr('cedar-orm', cachedPbrMap['cedar-orm'], { srgb: false, repeatX: 2, repeatY: 1 }, aniso, retire, 'core');
    const cedarMats = [cedarFrameMat, cedarLipMat, cedarDividerMat, cedarDividerLipMat, veilFrameMat, veilTopMat];
    let cedarDirty = false;
    if (cedarAlb && (!cedarAlb.reused || cedarFrameMat.map !== cedarAlb.tex)) {
      if (cedarWallTex && cedarWallTex !== cedarAlb.tex) retire(cedarWallTex);
      if (veilTopMat.map && veilTopMat.map !== cedarAlb.tex) retire(veilTopMat.map);
      cedarWallTex = cedarAlb.tex;
      cedarFrameMat.map = cedarAlb.tex;
      cedarLipMat.map = cedarAlb.tex;
      cedarDividerMat.map = cedarAlb.tex;
      cedarDividerLipMat.map = cedarAlb.tex;
      veilFrameMat.map = cedarAlb.tex;
      veilFrameMat.color.setHex(LID_COVER_SURFACE.veilFrameColor); // low-key dark Pause Veil frame (maxGray < 110)
      veilTopMat.map = cedarAlb.tex;
      veilTopMat.color.setHex(LID_COVER_SURFACE.veilSlatColor);    // low-key dark Pause Veil slats (maxGray < 110)
      cedarDirty = true;
      changed = true;
    }
    if (cedarNrm && (!cedarNrm.reused || cedarFrameMat.normalMap !== cedarNrm.tex)) {
      if (cedarBumpTex) { retire(cedarBumpTex); cedarBumpTex = null; }
      for (const m of cedarMats) {
        if (m.normalMap && m.normalMap !== cedarNrm.tex) retire(m.normalMap);
        m.normalMap = cedarNrm.tex;
        m.normalScale.set(0.86, 0.86);
        m.bumpMap = null;
      }
      cedarDirty = true;
      changed = true;
    }
    if (cedarOrm && (!cedarOrm.reused || cedarFrameMat.roughnessMap !== cedarOrm.tex)) {
      if (cedarRoughTex && cedarRoughTex !== cedarOrm.tex) retire(cedarRoughTex);
      cedarRoughTex = cedarOrm.tex;
      for (const m of cedarMats) {
        m.roughnessMap = cedarOrm.tex;
        m.aoMap = cedarOrm.tex;
        m.aoMapIntensity = 0.55;
      }
      cedarFrameMat.roughness = 0.92;
      cedarLipMat.roughness = 0.84;
      cedarDividerMat.roughness = 0.92;
      cedarDividerLipMat.roughness = 0.88;
      veilFrameMat.roughness = LID_COVER_SURFACE.veilCedarRoughness;
      veilTopMat.roughness = LID_COVER_SURFACE.veilCedarRoughness;
      cedarDirty = true;
      changed = true;
    }
    if (cedarDirty) {
      for (const m of cedarMats) m.needsUpdate = true;
    }

    // 3. Directional lathe-brushed antique brass (separate broad tray plates vs handheld loupe vs low-key Veil brass)
    const brassAlb = bindOrReusePbr('brass-albedo', cachedPbrMap['brass-albedo'], { srgb: true, repeatX: 2, repeatY: 1 }, aniso, retire, 'core');
    const brassNrm = bindOrReusePbr('brass-normal', cachedPbrMap['brass-normal'], { srgb: false, repeatX: 2, repeatY: 1 }, aniso, retire, 'core');
    const brassOrm = bindOrReusePbr('brass-orm', cachedPbrMap['brass-orm'], { srgb: false, repeatX: 2, repeatY: 1 }, aniso, retire, 'core');
    const brassMats = [brassMat, brassEscutcheonMat, loupeBrassMat, veilBrassMat, veilDailyFrameMat];
    let brassDirty = false;
    if (brassAlb && (!brassAlb.reused || brassMat.map !== brassAlb.tex)) {
      if (brassTex && brassTex !== brassAlb.tex) retire(brassTex);
      brassTex = brassAlb.tex;
      for (const m of brassMats) m.map = brassAlb.tex;
      brassMat.color.setHex(BRASS_PLATE_SURFACE.pbrPlateColor);
      brassEscutcheonMat.color.setHex(BRASS_PLATE_SURFACE.pbrEscutcheonColor);
      loupeBrassMat.color.setHex(BRASS_PLATE_SURFACE.pbrLoupeColor);
      brassDirty = true;
      changed = true;
    }
    if (brassNrm && (!brassNrm.reused || brassMat.normalMap !== brassNrm.tex)) {
      for (const m of brassMats) {
        if (m.normalMap && m.normalMap !== brassNrm.tex) retire(m.normalMap);
        m.normalMap = brassNrm.tex;
        if (m === brassMat || m === brassEscutcheonMat) {
          m.normalScale.set(BRASS_PLATE_SURFACE.pbrPlateNormalScale, BRASS_PLATE_SURFACE.pbrPlateNormalScale);
        } else if (m === loupeBrassMat) {
          m.normalScale.set(BRASS_PLATE_SURFACE.pbrLoupeNormalScale, BRASS_PLATE_SURFACE.pbrLoupeNormalScale);
        } else {
          m.normalScale.set(0.68, 0.68);
        }
      }
      brassDirty = true;
      changed = true;
    }
    if (brassOrm && (!brassOrm.reused || brassMat.roughnessMap !== brassOrm.tex)) {
      if (brassRoughTex && brassRoughTex !== brassOrm.tex) retire(brassRoughTex);
      brassRoughTex = brassOrm.tex;
      for (const m of [brassMat, brassEscutcheonMat]) {
        m.roughnessMap = brassOrm.tex;
        m.metalnessMap = brassOrm.tex;
        m.aoMap = brassOrm.tex;
        m.aoMapIntensity = BRASS_PLATE_SURFACE.pbrPlateAoIntensity;
        m.roughness = BRASS_PLATE_SURFACE.pbrPlateRoughness;
        m.metalness = BRASS_PLATE_SURFACE.pbrPlateMetalness;
      }
      loupeBrassMat.roughnessMap = brassOrm.tex;
      loupeBrassMat.metalnessMap = brassOrm.tex;
      loupeBrassMat.aoMap = brassOrm.tex;
      loupeBrassMat.aoMapIntensity = BRASS_PLATE_SURFACE.pbrLoupeAoIntensity;
      loupeBrassMat.roughness = BRASS_PLATE_SURFACE.pbrLoupeRoughness;
      loupeBrassMat.metalness = BRASS_PLATE_SURFACE.pbrLoupeMetalness;
      brassDirty = true;
      changed = true;
    }
    if (brassDirty) {
      for (const m of brassMats) m.needsUpdate = true;
    }

    // 4. Glazed warm-ivory antique surveyor's compass dial (North rail medallion)
    const dialAlb = bindOrReusePbr('compass-dial-albedo', cachedPbrMap['compass-dial-albedo'], { srgb: true, clampEdge: true }, aniso, retire, 'core');
    if (dialAlb && (!dialAlb.reused || compassDialMat.map !== dialAlb.tex)) {
      if (compassDialTex && compassDialTex !== dialAlb.tex) retire(compassDialTex);
      compassDialTex = dialAlb.tex;
      compassDialMat.map = dialAlb.tex;
      compassDialMat.needsUpdate = true;
      changed = true;
    }

    // Dispose all replaced procedural placeholder textures cleanly once
    for (const oldT of toDispose) {
      if (!anisoTextures.has(oldT)) {
        try { oldT.dispose(); } catch {}
      }
    }

    const propChanged = syncVisiblePropPbrTextures();
    applyAreaAwareBackingBudget({ forceResize: false });

    if (changed || propChanged || boundPbrRecords.size > 0) {
      requestRender();
      return true;
    }
    return false;
  }

  function syncVisiblePropPbrTextures() {
    if (destroyed) return false;
    const aniso = currentAniso();
    const toDispose = new Set();
    const retire = (oldTex) => {
      if (oldTex) {
        anisoTextures.delete(oldTex);
        toDispose.add(oldTex);
      }
    };
    let changed = false;

    // Group 5: Field journal leather + gold-foil cover (uploaded strictly while propsVisibility.notebook === true)
    if (propsVisibility.notebook) {
      if (cachedPbrMap) {
        const leaAlb = bindOrReusePbr('leather-albedo', cachedPbrMap['leather-albedo'], { srgb: true, repeatX: 2, repeatY: 2 }, aniso, retire, 'notebook');
        if (leaAlb && (!leaAlb.reused || journalLeatherMat.map !== leaAlb.tex)) {
          if (journalLeatherMat.map && journalLeatherMat.map !== leaAlb.tex) retire(journalLeatherMat.map);
          journalLeatherMat.map = leaAlb.tex;
          journalLeatherMat.color.setHex(0xffffff);
          journalLeatherMat.needsUpdate = true;
          changed = true;
        }
        const covAlb = bindOrReusePbr('journal-cover-albedo', cachedPbrMap['journal-cover-albedo'], { srgb: true, clampEdge: true }, aniso, retire, 'notebook');
        if (covAlb && (!covAlb.reused || journalTopMat.map !== covAlb.tex)) {
          if (notebookCoverTex && notebookCoverTex !== covAlb.tex) retire(notebookCoverTex);
          if (journalTopMat.map && journalTopMat.map !== covAlb.tex) retire(journalTopMat.map);
          notebookCoverTex = covAlb.tex;
          journalTopMat.map = covAlb.tex;
          journalTopMat.color.setHex(0xffffff);
          journalTopMat.needsUpdate = true;
          changed = true;
        }
        const leaNrm = bindOrReusePbr('leather-normal', cachedPbrMap['leather-normal'], { srgb: false, repeatX: 2, repeatY: 2 }, aniso, retire, 'notebook');
        if (leaNrm && (!leaNrm.reused || journalLeatherMat.normalMap !== leaNrm.tex)) {
          if (leatherBumpTex) { retire(leatherBumpTex); leatherBumpTex = null; }
          for (const m of [journalLeatherMat, journalTopMat]) {
            if (m.normalMap && m.normalMap !== leaNrm.tex) retire(m.normalMap);
            m.normalMap = leaNrm.tex;
            m.normalScale.set(0.75, 0.75);
            m.bumpMap = null;
            m.needsUpdate = true;
          }
          changed = true;
        }
        const leaOrm = bindOrReusePbr('leather-orm', cachedPbrMap['leather-orm'], { srgb: false, repeatX: 2, repeatY: 2 }, aniso, retire, 'notebook');
        if (leaOrm && (!leaOrm.reused || journalLeatherMat.roughnessMap !== leaOrm.tex)) {
          for (const m of [journalLeatherMat, journalTopMat]) {
            if (m.roughnessMap && m.roughnessMap !== leaOrm.tex) retire(m.roughnessMap);
            m.roughnessMap = leaOrm.tex;
            m.aoMap = leaOrm.tex;
            m.aoMapIntensity = 0.55;
            m.roughness = 1.0;
            m.needsUpdate = true;
          }
          changed = true;
        }
      } else if (!journalTopMat.map) {
        notebookCoverTex = trackTex(buildNotebookCoverTex(doc, renderer, aniso));
        journalTopMat.map = notebookCoverTex;
        journalTopMat.needsUpdate = true;
        changed = true;
      }
    } else {
      const relAlb = releaseBoundPbr('leather-albedo', retire);
      const relCov = releaseBoundPbr('journal-cover-albedo', retire);
      const relNrm = releaseBoundPbr('leather-normal', retire);
      const relOrm = releaseBoundPbr('leather-orm', retire);
      if (relAlb || relCov || relNrm || relOrm) changed = true;
      if (journalLeatherMat.map) { retire(journalLeatherMat.map); journalLeatherMat.map = null; journalLeatherMat.needsUpdate = true; changed = true; }
      if (journalTopMat.map) { retire(journalTopMat.map); journalTopMat.map = null; journalTopMat.needsUpdate = true; changed = true; }
      if (notebookCoverTex) { retire(notebookCoverTex); notebookCoverTex = null; }
      if (journalLeatherMat.normalMap || journalTopMat.normalMap) {
        retire(journalLeatherMat.normalMap);
        retire(journalTopMat.normalMap);
        journalLeatherMat.normalMap = null;
        journalTopMat.normalMap = null;
        journalLeatherMat.needsUpdate = true;
        journalTopMat.needsUpdate = true;
        changed = true;
      }
      if (journalLeatherMat.roughnessMap || journalTopMat.roughnessMap) {
        retire(journalLeatherMat.roughnessMap);
        retire(journalTopMat.roughnessMap);
        journalLeatherMat.roughnessMap = null;
        journalLeatherMat.aoMap = null;
        journalTopMat.roughnessMap = null;
        journalTopMat.aoMap = null;
        journalLeatherMat.needsUpdate = true;
        journalTopMat.needsUpdate = true;
        changed = true;
      }
      if (leatherBumpTex) {
        retire(leatherBumpTex);
        leatherBumpTex = null;
        journalLeatherMat.bumpMap = null;
        journalTopMat.bumpMap = null;
        if (!propsVisibility.quartz) shaleMatrixMat.bumpMap = null;
      }
    }

    // Groups 6 & 7: Quartz cluster + Bigfork Chert shale matrix (uploaded strictly while propsVisibility.quartz === true)
    if (propsVisibility.quartz) {
      if (cachedPbrMap) {
        const shAlb = bindOrReusePbr('shale-albedo', cachedPbrMap['shale-albedo'], { srgb: true, repeatX: 2, repeatY: 2 }, aniso, retire, 'quartz');
        if (shAlb && (!shAlb.reused || shaleMatrixMat.map !== shAlb.tex)) {
          if (shaleMatrixMat.map && shaleMatrixMat.map !== shAlb.tex) retire(shaleMatrixMat.map);
          shaleMatrixMat.map = shAlb.tex;
          shaleMatrixMat.color.setHex(0xffffff);
          shaleMatrixMat.needsUpdate = true;
          changed = true;
        }
        const shNrm = bindOrReusePbr('shale-normal', cachedPbrMap['shale-normal'], { srgb: false, repeatX: 2, repeatY: 2 }, aniso, retire, 'quartz');
        if (shNrm && (!shNrm.reused || shaleMatrixMat.normalMap !== shNrm.tex)) {
          if (shaleMatrixMat.normalMap && shaleMatrixMat.normalMap !== shNrm.tex) retire(shaleMatrixMat.normalMap);
          shaleMatrixMat.normalMap = shNrm.tex;
          shaleMatrixMat.normalScale.set(1.15, 1.15);
          shaleMatrixMat.bumpMap = null;
          shaleMatrixMat.needsUpdate = true;
          changed = true;
        }
        const shOrm = bindOrReusePbr('shale-orm', cachedPbrMap['shale-orm'], { srgb: false, repeatX: 2, repeatY: 2 }, aniso, retire, 'quartz');
        if (shOrm && (!shOrm.reused || shaleMatrixMat.roughnessMap !== shOrm.tex)) {
          if (shaleMatrixMat.roughnessMap && shaleMatrixMat.roughnessMap !== shOrm.tex) retire(shaleMatrixMat.roughnessMap);
          shaleMatrixMat.roughnessMap = shOrm.tex;
          shaleMatrixMat.aoMap = shOrm.tex;
          shaleMatrixMat.aoMapIntensity = 0.65;
          shaleMatrixMat.roughness = 1.0;
          shaleMatrixMat.needsUpdate = true;
          changed = true;
        }
        const qNrm = bindOrReusePbr('quartz-normal', cachedPbrMap['quartz-normal'], { srgb: false, repeatX: 1, repeatY: 2 }, aniso, retire, 'quartz');
        if (qNrm && (!qNrm.reused || clearQuartzCrystalMat.normalMap !== qNrm.tex)) {
          if (clearQuartzCrystalMat.normalMap && clearQuartzCrystalMat.normalMap !== qNrm.tex) retire(clearQuartzCrystalMat.normalMap);
          clearQuartzCrystalMat.normalMap = qNrm.tex;
          clearQuartzCrystalMat.normalScale.set(0.26, 0.26);
          clearQuartzCrystalMat.needsUpdate = true;
          changed = true;
        }
      }
    } else {
      const relShAlb = releaseBoundPbr('shale-albedo', retire);
      const relShNrm = releaseBoundPbr('shale-normal', retire);
      const relShOrm = releaseBoundPbr('shale-orm', retire);
      const relQNrm = releaseBoundPbr('quartz-normal', retire);
      if (relShAlb || relShNrm || relShOrm || relQNrm) changed = true;
      if (shaleMatrixMat.map) { retire(shaleMatrixMat.map); shaleMatrixMat.map = null; shaleMatrixMat.needsUpdate = true; changed = true; }
      if (shaleMatrixMat.normalMap) { retire(shaleMatrixMat.normalMap); shaleMatrixMat.normalMap = null; shaleMatrixMat.needsUpdate = true; changed = true; }
      if (shaleMatrixMat.roughnessMap) {
        retire(shaleMatrixMat.roughnessMap);
        shaleMatrixMat.roughnessMap = null;
        shaleMatrixMat.aoMap = null;
        shaleMatrixMat.needsUpdate = true;
        changed = true;
      }
      if (clearQuartzCrystalMat.normalMap) {
        retire(clearQuartzCrystalMat.normalMap);
        clearQuartzCrystalMat.normalMap = null;
        clearQuartzCrystalMat.needsUpdate = true;
        changed = true;
      }
    }

    for (const oldT of toDispose) {
      if (!anisoTextures.has(oldT)) {
        try { oldT.dispose(); } catch {}
      }
    }

    refreshPbrCounters();
    return changed;
  }

  function getLayout() {
    const rects = projectCellRects();
    let minCubeSize = Infinity;
    let sumCubeSize = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (r.size < minCubeSize) minCubeSize = r.size;
      sumCubeSize += r.size;
      if (r.x < minX) minX = r.x;
      if (r.x + r.width > maxX) maxX = r.x + r.width;
      if (r.y < minY) minY = r.y;
      if (r.y + r.height > maxY) maxY = r.y + r.height;
    }
    const projectedMinCubePx = Number.isFinite(minCubeSize) ? minCubeSize : 52;
    const projectedAvgCubePx = rects.length ? +(sumCubeSize / rects.length).toFixed(2) : projectedMinCubePx;
    const outerPx = Math.min(viewW, viewH);
    const isSquareTray = Math.abs(viewW - viewH) <= 2;

    if (isSquareTray) {
      const lay2d = computeTrayLayout({
        outerPx,
        width: viewW,
        height: viewH,
        gridSize: state.gridSize,
        dpr: viewDpr,
      });
      return Object.freeze({
        renderer: 'webgl3d',
        gridSize: state.gridSize,
        outerPx: lay2d.outerPx,
        width: viewW,
        height: viewH,
        dpr: viewDpr,
        cubeSize: projectedMinCubePx,
        flatCubeSize: lay2d.cubeSize,
        projectedMinCubePx,
        projectedAvgCubePx,
        innerSize: lay2d.innerSize,
        pivotX: Number.isFinite(minX) ? (minX + maxX) * 0.5 : viewW * 0.5,
        pivotY: Number.isFinite(minY) ? (minY + maxY) * 0.5 : viewH * 0.5,
        bezelPx: lay2d.bezelPx,
        dividerPx: lay2d.dividerPx,
        cellStride: lay2d.cellStride,
        microDebossEnabled: projectedMinCubePx >= KINEMATICS.microDebossMinCubePx,
        compactAssay: projectedMinCubePx < MICRO_ANATOMY.compactAssayMaxCubePx,
      });
    }

    const cubeSize = projectedMinCubePx;
    return Object.freeze({
      renderer: 'webgl3d',
      gridSize: state.gridSize,
      outerPx,
      width: viewW,
      height: viewH,
      dpr: viewDpr,
      cubeSize,
      flatCubeSize: cubeSize,
      projectedMinCubePx,
      projectedAvgCubePx,
      innerSize: Math.max(40, Math.min(maxX - minX, maxY - minY)),
      pivotX: (minX + maxX) * 0.5,
      pivotY: (minY + maxY) * 0.5,
      bezelPx: Math.max(8, Math.min(minX, minY)),
      dividerPx: 4,
      cellStride: cubeSize + 4,
      microDebossEnabled: cubeSize >= KINEMATICS.microDebossMinCubePx,
      compactAssay: cubeSize < MICRO_ANATOMY.compactAssayMaxCubePx,
    });
  }

  function getRenderStats() {
    const mem = renderer.info?.memory || { textures: 0, geometries: 0 };
    const ren = renderer.info?.render || { calls: 0, triangles: 0 };
    const canvasAtlasVramBytes = topAtlasSpec.totalAtlasBytes;
    const drawW = Math.max(1, Math.round(viewW * viewDpr));
    const drawH = Math.max(1, Math.round(viewH * viewDpr));
    const mainBytes = drawW * drawH * 4;
    const smSize = keyLight.shadow?.mapSize?.x || getQualityConfig().shadowMapSize;
    const liveShadowColorFormat = keyLight.shadow?.map?.texture?.format === THREE.RedFormat ? 'R8' : 'RGBA8';
    const txCfg = getLiveTransmissionConfig();
    const requestedDpr = computeQualityDpr(rawDpr);
    const gpuBudgetBytes = currentQualityTier === 'high'
      ? RENDER_BUDGETS.maxGpuVramMobileHighBytes
      : RENDER_BUDGETS.maxGpuVramDesktopUltraBytes;
    const gpuVram = estimateWebglGpuVram({
      textures: [...anisoTextures, studioEnvTex],
      atlasTextures: [crownBaseTex, topAtlasTex, badgeAtlasTex, sideAtlasTex],
      shadowMapSize: smSize,
      shadowColorFormat: liveShadowColorFormat,
      shadowDepthBits: 24,
      drawingWidth: drawW,
      drawingHeight: drawH,
      transmissionScale: txCfg.hasTransmission ? (renderer.transmissionResolutionScale ?? 1) : 0,
      transmissionSamples: txCfg.transmissionSamples,
      transmissionHalfFloat: txCfg.transmissionHalfFloat,
    });
    return {
      renderer: 'webgl3d',
      webglRendererName: probeResult.name || '',
      dpr: viewDpr,
      requestedDpr,
      budgetCappedDpr: viewDpr < requestedDpr - 1e-4,
      width: viewW,
      height: viewH,
      drawingWidth: drawW,
      drawingHeight: drawH,
      drawCalls: ren.calls,
      triangles: ren.triangles,
      gpuTextures: mem.textures,
      gpuGeometries: mem.geometries,
      atlasVramBytes: canvasAtlasVramBytes,
      canvasAtlasVramBytes,
      atlasGpuVramBytes: gpuVram.atlasGpuVramBytes,
      pbrTextureVramBytes: gpuVram.pbrTextureVramBytes,
      shadowMapColorFormat: gpuVram.shadowMapColorFormat,
      shadowMapColorVramBytes: gpuVram.shadowMapColorVramBytes,
      shadowMapDepthVramBytes: gpuVram.shadowMapDepthVramBytes,
      shadowMapVramBytes: gpuVram.shadowMapVramBytes,
      renderbufferVramBytes: gpuVram.renderbufferVramBytes,
      transmissionResolveVramBytes: gpuVram.transmissionResolveVramBytes,
      transmissionMsaaColorVramBytes: gpuVram.transmissionMsaaColorVramBytes,
      transmissionMsaaDepthVramBytes: gpuVram.transmissionMsaaDepthVramBytes,
      transmissionVramBytes: gpuVram.transmissionVramBytes,
      transmissionResolutionScale: +(renderer.transmissionResolutionScale ?? 0).toFixed(3),
      gpuAttachments: gpuVram.attachments,
      gpuBudgetBytes,
      gpuBudgetHeadroomBytes: gpuBudgetBytes - gpuVram.estimatedTotalGpuVramBytes,
      estimatedTotalGpuVramBytes: gpuVram.estimatedTotalGpuVramBytes,
      trackedTextureCount: gpuVram.trackedTextureCount,
      activeGpuPbrTextureCount,
      reclaimedHiddenTextureCount,
      mainVramBytes: mainBytes,
      totalCanvasVramBytes: canvasAtlasVramBytes + mainBytes,
      topAtlasWidth: topAtlasSpec.width,
      topAtlasHeight: topAtlasSpec.height,
      atlasRebuilds: stats.atlasRebuilds,
      shadowBlurCalls: stats.shadowBlurCalls,
      activeMotes: particles ? particles.getActiveCount() : 0,
      lastFrameMoteCounts: { ..._moteCounts },
      particleRenderAllocations: 0,
      rafTicks: stats.rafTicks,
      rafArmed: rafId !== null,
      renderFrames: stats.renderFrames,
      lastFrameCubeDraws: stats.lastFrameCubeDraws,
      lastFrameGlyphDraws: stats.lastFrameGlyphDraws,
      lastFrameOnQuartzColors: [...stats.lastFrameOnQuartzColors],
      lastSubmitMs: stats.lastSubmitMs,
      lastFrameVeiled: stats.lastFrameVeiled,
      veiledLidBounds: stats.lastFrameVeiled
        ? projectVeiledLidBounds(camera, viewW, viewH, currentTrayAngleRad(), lastTrayRotScale)
        : null,
      focusedVisualIndex: state.focusedVisualIndex,
      focusRingVisualIndex: stats.lastFrameFocusRingVisualIndex,
      hoverLogicalIndex: state.hoverLogicalIndex,
      isAssay: Boolean(state.isAssay),
      assayPath: Array.isArray(state.assayPath) ? [...state.assayPath] : [],
      ghostTraceVisible: stats.ghostTraceVisible,
      lastFrameRouteOverlay: stats.lastFrameRouteOverlay
        ? {
            ...stats.lastFrameRouteOverlay,
            path: [...(stats.lastFrameRouteOverlay.path || [])],
            echoIndices: [...(stats.lastFrameRouteOverlay.echoIndices || [])],
          }
        : null,
      lastFrameVeinGleamPeak: stats.lastFrameVeinGleamPeak,
      lastFrameVeinGleamCells: { ...stats.lastFrameVeinGleamCells },
      veinCollarSharedMaterial: Boolean(
        (!veinRingActiveInst || veinRingActiveInst.material === veinMineralMat) &&
        (!veinPipInst || veinPipInst.material === veinPipMat),
      ),
      veinMineralEmissiveIntensity: +veinMineralMat.emissiveIntensity.toFixed(3),
      veinPipEmissiveIntensity: +veinPipMat.emissiveIntensity.toFixed(3),
      lastFrameBrassGleamPeak: stats.lastFrameBrassGleamPeak,
      brassPlateRoughness: +brassMat.roughness.toFixed(3),
      brassPlateMetalness: +brassMat.metalness.toFixed(3),
      brassPlateEnvMapIntensity: +brassMat.envMapIntensity.toFixed(3),
      brassPlateEmissiveIntensity: +brassMat.emissiveIntensity.toFixed(3),
      loupeBrassRoughness: +loupeBrassMat.roughness.toFixed(3),
      loupeBrassMetalness: +loupeBrassMat.metalness.toFixed(3),
      loupeBrassEnvMapIntensity: +loupeBrassMat.envMapIntensity.toFixed(3),
      alignedBodyRigid: true,
      lastTurnBodyMaxYawErrorRad: stats.lastTurnBodyMaxYawErrorRad || 0,
      veiled: isCurrentlyVeiled(),
      veilVisible: veilGroup.visible,
      veilRotation: normalizeRotation(rig ? rig.getRotation() : state.rotation),
      veilDailyUprightRad: +veilDailyUprightPivot.rotation.y.toFixed(4),
      cubesVisible: cubesGroup.visible,
      tumbleActive: tumble.active,
      tumbleElapsedMs: Math.round(tumble.elapsedMs),
      tumbleDurationMs: tumble.durationMs,
      tumbleProgress: tumble.durationMs > 0 ? +(clamp01(tumble.elapsedMs / tumble.durationMs)).toFixed(3) : 1,
      tumblePhaseMarkers: tumblePhaseTracker.snapshot(),
      sideWallMode: tumble.active ? 'tumble_glyphs' : 'settled_frosted',
      rotation: rig ? rig.getRotation() : state.rotation,
      rotating: rotAnim.active || Boolean(rig && rig.isRotating()),
      trayRotationScale: +lastTrayRotScale.toFixed(4),
      portraitEdgeFeatherActive: portraitFeatherMesh.visible,
      gridSize: state.gridSize,
      orientationMode: state.orientationMode,
      tableArtLoaded,
      pbrTexturesLoaded,
      pbrTextureCount,
      pbrCatalogCount,
      pbrDecodedCount: cachedPbrMap ? Object.keys(cachedPbrMap).filter((k) => Boolean(cachedPbrMap[k])).length : 0,
      pbrLiveBoundCount: boundPbrRecords.size,
      pbrDeferredCount: Math.max(0, pbrCatalogCount - (cachedPbrMap ? Object.keys(cachedPbrMap).filter((k) => Boolean(cachedPbrMap[k])).length : 0)),
      pbrUploadCount,
      pbrReleaseCount,
      pbrStaleIgnoredCount,
      pbrGeneration,
      visiblePbrConsumers: getVisiblePbrConsumers(),
      artDataBundleActive: Boolean(typeof window !== 'undefined' && window.__HSG_ART_DATA),
      meshesDataBundleActive: Boolean(getMeshCatalog()),
      propsVisible: { ...propsVisibility },
      propScaleMetrics: lastPropScaleMetrics,
      cameraPitchDeg: camPitchDeg,
      cameraFov: camera.fov,
      cameraDistance: +camDist.toFixed(3),
      qualityTier: currentQualityTier,
      blenderMeshesLoaded: loadedPieces.size > 0 && loadedPieces.size === (getMeshPieceNames().length || 10),
      meshPieceCount: loadedPieces.size,
      envMapActive: Boolean(scene.environment),
      shadowMapSize: getQualityConfig().shadowMapSize,
      anisotropy: currentAniso(),
      bumpMapsActive: getQualityConfig().useBumpMaps,
      veinCollarDetail: getQualityConfig().veinCollarDetail,
      topQuartzEnvMapIntensity: +topQuartzMat.envMapIntensity.toFixed(3),
      quartzIor: clearQuartzCrystalMat.ior,
      quartzTransmission: clearQuartzCrystalMat.transmission,
      bevelIor: bevelQuartzMat.ior,
      bevelTransmission: bevelQuartzMat.transmission,
      loupeIor: loupeGlassMat.ior,
      loupeTransmission: loupeGlassMat.transmission,
      watchdog: watchdog.getStats(),
    };
  }

  function destroy(opts = {}) {
    if (destroyed) return;
    destroyed = true;
    pbrGeneration++;
    pbrReleaseCount += boundPbrRecords.size;
    boundPbrRecords.clear();
    if (rafId !== null) {
      cancelRaf(rafId);
      rafId = null;
    }
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }
    canvas.removeEventListener?.('webglcontextlost', handleContextLost);
    canvas.removeEventListener?.('webglcontextrestored', handleContextRestored);

    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    const collectMat = (m) => {
      if (!m) return;
      if (Array.isArray(m)) {
        m.forEach(collectMat);
        return;
      }
      mats.add(m);
      for (const p of TEX_PROPS) {
        if (m[p] && typeof m[p].dispose === 'function') texs.add(m[p]);
      }
    };

    scene.traverse((obj) => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') geos.add(obj.geometry);
      if (obj.material) collectMat(obj.material);
      if (obj.isInstancedMesh && typeof obj.dispose === 'function') obj.dispose();
      if (obj.isLight) {
        if (obj.shadow?.map) {
          if (obj.shadow.map.depthTexture) {
            obj.shadow.map.depthTexture.dispose();
            obj.shadow.map.depthTexture = null;
          }
          obj.shadow.map.dispose();
          obj.shadow.map = null;
        }
        if (obj.shadow?.mapPass) {
          if (obj.shadow.mapPass.depthTexture) {
            obj.shadow.mapPass.depthTexture.dispose();
            obj.shadow.mapPass.depthTexture = null;
          }
          obj.shadow.mapPass.dispose();
          obj.shadow.mapPass = null;
        }
        if (typeof obj.dispose === 'function') obj.dispose();
      }
    });
    disposeGridInstancedPools();
    geos.add(conduitSheathGeo);
    geos.add(conduitCoreGeo);
    geos.add(conduitChevronGeo);
    geos.add(conduitPadGeo);
    geos.add(focusOuterGeo);
    geos.add(focusInnerGeo);
    geos.add(glintBracketGeo);
    geos.add(pocketEchoGeo);
    geos.add(moteRhombusGeo);
    geos.add(moteSparkGeo);
    geos.add(moteSpeckGeo);
    for (const t of anisoTextures) if (t) texs.add(t);
    if (studioEnvTex) texs.add(studioEnvTex);

    collectMat(sideQuartzMat);
    collectMat(sideQuartzSettledMat);
    collectMat(sideQuartzDimMat);
    collectMat(bevelQuartzMat);
    collectMat(bevelQuartzDimMat);
    collectMat(topQuartzMat);
    collectMat(topQuartzDimMat);
    collectMat(topInkActiveMat);
    collectMat(topInkDimMat);
    collectMat(topBadgeMat);
    collectMat(veinMineralMat);
    collectMat(veinMineralDimMat);
    collectMat(veinPipMat);
    collectMat(tableMat);
    collectMat(portraitFeatherMat);
    collectMat(cedarFrameMat);
    collectMat(cedarLipMat);
    collectMat(feltFootMat);
    collectMat(cedarDividerMat);
    collectMat(cedarDividerLipMat);
    collectMat(brassMat);
    collectMat(brassEscutcheonMat);
    collectMat(brassDarkMat);
    collectMat(floorMat);
    collectMat(veilTopMat);
    collectMat(veilFrameMat);
    collectMat(veilDailyPlateMat);
    collectMat(veilGrooveMat);
    collectMat(veilBrassMat);
    collectMat(veilDailyFrameMat);
    collectMat(veilDarkBrassMat);
    collectMat(lidCompassDialMat);
    collectMat(lidCompassGlassMat);
    collectMat(compassDialMat);
    collectMat(compassGlassMat);
    collectMat(classicPlateMat);
    collectMat(lastLightRimMat);
    collectMat(moteRhombusMat);
    collectMat(moteSparkMat);
    collectMat(moteSpeckMat);
    collectMat(shaleMatrixMat);
    collectMat(clearQuartzCrystalMat);
    collectMat(quartzMilkyBaseMat);
    collectMat(loupeBrassMat);
    collectMat(loupeGlassMat);
    collectMat(journalLeatherMat);
    collectMat(journalTopMat);
    collectMat(journalDetailsMat);
    for (const cm of Object.values(conduitMats)) collectMat(cm);
    collectMat(ghostBeadMat);
    collectMat(focusOuterMat);
    collectMat(focusInnerMat);
    collectMat(glintBracketMat);
    collectMat(pocketEchoMat);

    scene.environment = null;
    for (const t of texs) t.dispose();
    for (const m of mats) if (typeof m.dispose === 'function') m.dispose();
    for (const g of geos) g.dispose();

    anisoTextures.clear();
    envMaterialBindings.length = 0;
    bumpBindings.length = 0;

    renderer.dispose();
    if (!opts.fromContextLoss) {
      try { renderer.forceContextLoss?.(); } catch {}
    }
  }

  // Initial setup, layout/props visibility determination, then optional constructor PBR hydration
  rebuildGridGeometry();
  resize({ width: viewW, height: viewH, dpr: rawDpr, gridSize: state.gridSize, immediate: true });
  if (options.pbrImages) setPbrImages(options.pbrImages, { generation: pbrGeneration });

  return {
    ok: true,
    rendererType: 'webgl3d',
    probeResult,
    renderFrame,
    requestRender,
    step,
    resize,
    setQuality,
    getQuality,
    setBoard,
    setState,
    setTableArtImage,
    setPbrImages,
    getVisiblePbrConsumers,
    getPbrGeneration,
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
    isIdle: () => !tumble.active && !rotAnim.active && (!rig || rig.isIdle()) && (!particles || particles.getActiveCount() === 0),
    isSlow: () => watchdog.isSlow(),
    getLayout,
    getRenderStats,
    destroy,
  };
}

// Angled 3D Ouachita Cedar Workbench, Deep Cedar Sluice Container, 6-Sided Chamfered
// Clear-Quartz Cubes, Ambient Props & Deterministic Physical Pre-Round 3D Cube Tumble.
// Inspired by Bathhouse Barons (hsg-property-game) & Bathhouse Letters (hsg-word-tiles)
// dual-renderer architecture (OD-W4-01, OD-W4-03, Reopened CD-WF2-01/CD-WF3-01/CD-WF1-11).
// Pure ESM compatible with shared/tools/inline.mjs (named const/function exports only, deterministic PRNG).

import { THREE } from './three-lib.js';
import {
  CUBE_ORIENTATION,
  KINEMATICS,
  MICRO_ANATOMY,
  PARTICLES,
  RENDER_BUDGETS,
  getEffectiveDpr,
} from './config.js';
import { computeTrayLayout } from './render.js';
import {
  BRASS_DECORATIVE,
  CEDAR,
  ON_QUARTZ_SIGNALS,
  QUARTZ_STATES,
  SEMANTIC_CHANNELS,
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
import { MOTE_PALETTE } from './particles.js';
import { EASING, RENDER_MODES } from './rig.js';

export const TUMBLE_3D_DURATION_MS = 780;
export const VEIL_LIFT_DURATION_MS = 190;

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

// Dynamically size top face atlas per (gridSize, cubeSize, dpr, isAssay) strictly within CD-WF3-10 <= 2.0 MiB
export function computeTopAtlasSpec(gridSize = 4, estCubePx = 72, dpr = 1, isAssay = false) {
  const cols = gridSize === 5 ? 5 : 4;
  const rows = cols;
  const maxTopBytes = Math.max(262144, RENDER_BUDGETS.maxAtlasVramBytes - SIDE_ATLAS_BYTES);
  const maxSidePx = Math.floor(Math.sqrt(maxTopBytes / 4));
  const maxCell = Math.max(48, Math.floor(maxSidePx / cols / 4) * 4);
  const assayCap = cols === 5 ? 96 : 124;
  const ceiling = isAssay ? Math.min(maxCell, assayCap) : maxCell;
  const floorCell = isAssay ? 48 : 56;
  const rawCell = Math.round((Math.max(36, estCubePx) * Math.max(1, dpr) * (isAssay ? 0.88 : 1.12)) / 4) * 4;
  let cellPx = clamp(rawCell, floorCell, ceiling);
  // Keep 4x4 atlas width non-divisible by 5 so 4x4 and 5x5 atlas byte sizes never coincide
  if (cols === 4 && cellPx % 5 === 0) cellPx = Math.max(52, cellPx - 4);
  let width = cols * cellPx;
  let height = rows * cellPx;
  while (width * height * 4 + SIDE_ATLAS_BYTES > RENDER_BUDGETS.maxAtlasVramBytes && cellPx > 48) {
    cellPx -= 4;
    if (cols === 4 && cellPx % 5 === 0) cellPx -= 4;
    width = cols * cellPx;
    height = rows * cellPx;
  }
  return Object.freeze({
    cols,
    rows,
    cellPx,
    width,
    height,
    bytes: width * height * 4,
    totalAtlasBytes: width * height * 4 + SIDE_ATLAS_BYTES,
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
  const wallLimit = spec.innerSpan * 0.5 - spec.cubeSpan * 0.52;

  const cubes = new Array(count);
  const rawLandings = [];

  for (let i = 0; i < count; i++) {
    const cell = spec.cells[i];
    const diagFrac = maxDiag > 0 ? (cell.r + cell.c) / maxDiag : 0;
    const isVein = veinSet.has(i);

    const startMs = Math.round(28 + diagFrac * 58 + rng.float(0, 26) + (isVein ? 16 : 0));
    const flightDurMs = Math.round(330 + rng.float(0, 75));
    const bounce1AtMs = startMs + flightDurMs;
    const bounce1DurMs = Math.round(135 + rng.float(0, 35));
    const bounce2AtMs = bounce1AtMs + bounce1DurMs;
    const bounce2DurMs = Math.round(78 + rng.float(0, 24));
    const settleAtMs = Math.min(durationMs, bounce2AtMs + bounce2DurMs);

    // Bounded initial lateral scatter inside the cedar walls
    const launchX = clamp(cell.x + rng.float(-0.42, 0.42), -wallLimit, wallLimit);
    const launchZ = clamp(cell.z + rng.float(-0.42, 0.42), -wallLimit, wallLimit);
    const midX = clamp(cell.x + rng.float(-0.18, 0.18), -wallLimit, wallLimit);
    const midZ = clamp(cell.z + rng.float(-0.18, 0.18), -wallLimit, wallLimit);

    const peakY = spec.restCenterY + 1.35 + rng.float(0, 0.85) + (isVein ? 0.15 : 0);
    const bounce1PeakY = spec.restCenterY + 0.34 + rng.float(0, 0.22);
    const bounce2PeakY = spec.restCenterY + 0.08 + rng.float(0, 0.07);

    // Multi-axis 3D spin showing multiple sibling faces before slerping onto exact rolled face
    const spinTurnsX = (rng.randInt(2) === 0 ? 1 : -1) * (1.25 + rng.float(0.35, 1.35));
    const spinTurnsY = (rng.randInt(2) === 0 ? 1 : -1) * (0.75 + rng.float(0.25, 1.15));
    const spinTurnsZ = (rng.randInt(2) === 0 ? 1 : -1) * (1.0 + rng.float(0.25, 1.15));
    const initPitch = rng.float(-Math.PI, Math.PI);
    const initYaw = rng.float(-Math.PI, Math.PI);
    const initRoll = rng.float(-Math.PI, Math.PI);

    cubes[i] = {
      idx: i,
      targetX: cell.x,
      targetZ: cell.z,
      restY: spec.restCenterY,
      wallLimit,
      startMs,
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
      peakY,
      bounce1PeakY,
      bounce2PeakY,
      spinRadX: spinTurnsX * Math.PI * 2,
      spinRadY: spinTurnsY * Math.PI * 2,
      spinRadZ: spinTurnsZ * Math.PI * 2,
      initPitch,
      initYaw,
      initRoll,
    };
    rawLandings.push(bounce1AtMs);
  }

  rawLandings.sort((a, b) => a - b);
  const maxClatters = 8;
  const landingTimestampsMs = [];
  const stride = Math.max(1, Math.floor(rawLandings.length / maxClatters));
  for (let k = 0; k < rawLandings.length && landingTimestampsMs.length < maxClatters; k += stride) {
    landingTimestampsMs.push(rawLandings[k]);
  }

  return {
    gridSize,
    seed,
    durationMs,
    veilLiftDurationMs: VEIL_LIFT_DURATION_MS,
    cubes,
    landingTimestampsMs,
  };
}

const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpQSpin = new THREE.Quaternion();
const _tmpQTarget = new THREE.Quaternion();
const _tmpQOut = new THREE.Quaternion();

export function evaluateTumbleCube(item, elapsedMs, targetAngleDeg = 0) {
  const targetQ = _tmpQTarget.copy(computeTargetCubeQuaternion(targetAngleDeg));

  if (elapsedMs <= item.startMs) {
    // Before launch: tucked beneath lifting shaker cover inside pocket at initial tumbled tilt
    _tmpEuler.set(item.initPitch * 0.25, item.initYaw, item.initRoll * 0.25, 'YXZ');
    _tmpQOut.setFromEuler(_tmpEuler);
    return {
      x: item.launchX,
      y: item.restY,
      z: item.launchZ,
      qx: _tmpQOut.x,
      qy: _tmpQOut.y,
      qz: _tmpQOut.z,
      qw: _tmpQOut.w,
      landed: false,
      settled: false,
      bounceCount: 0,
    };
  }

  if (elapsedMs >= item.settleAtMs) {
    return {
      x: item.targetX,
      y: item.restY,
      z: item.targetZ,
      qx: targetQ.x,
      qy: targetQ.y,
      qz: targetQ.z,
      qw: targetQ.w,
      landed: true,
      settled: true,
      bounceCount: 2,
    };
  }

  let x = item.targetX;
  let y = item.restY;
  let z = item.targetZ;
  let bounceCount = 0;
  let spinDecay = 1;
  let alignBlend = 0;

  if (elapsedMs < item.bounce1AtMs) {
    // Airborne parabolic launch & multi-axis spin
    const u = clamp01((elapsedMs - item.startMs) / Math.max(1, item.flightDurMs));
    const arc = 4 * u * (1 - u); // 0 -> 1 -> 0 smooth ballistic arc
    y = item.restY + (item.peakY - item.restY) * arc;
    const hBlend = EASING.easeOutQuad(u);
    x = clamp(item.launchX + (item.midX - item.launchX) * hBlend, -item.wallLimit, item.wallLimit);
    z = clamp(item.launchZ + (item.midZ - item.launchZ) * hBlend, -item.wallLimit, item.wallLimit);
    spinDecay = u;
    alignBlend = u > 0.72 ? EASING.easeInQuad((u - 0.72) / 0.28) * 0.55 : 0;
  } else if (elapsedMs < item.bounce2AtMs) {
    // First quartz bounce inside cedar pocket walls
    bounceCount = 1;
    const u = clamp01((elapsedMs - item.bounce1AtMs) / Math.max(1, item.bounce1DurMs));
    const arc = 4 * u * (1 - u);
    y = item.restY + (item.bounce1PeakY - item.restY) * arc;
    const hBlend = EASING.easeOutCubic(u);
    x = clamp(item.midX + (item.targetX - item.midX) * hBlend, -item.wallLimit, item.wallLimit);
    z = clamp(item.midZ + (item.targetZ - item.midZ) * hBlend, -item.wallLimit, item.wallLimit);
    spinDecay = 1 + u * 0.22;
    alignBlend = 0.55 + 0.37 * EASING.easeOutQuad(u);
  } else {
    // Final damped micro-chatter drop locking onto exact pocket & target orientation
    bounceCount = 2;
    const u = clamp01((elapsedMs - item.bounce2AtMs) / Math.max(1, item.bounce2DurMs));
    const arc = Math.sin(Math.PI * u);
    y = item.restY + (item.bounce2PeakY - item.restY) * arc;
    x = item.targetX;
    z = item.targetZ;
    spinDecay = 1.22 + u * 0.04;
    alignBlend = 0.92 + 0.08 * EASING.easeOutCubic(u);
  }

  _tmpEuler.set(
    item.initPitch + item.spinRadX * spinDecay,
    item.initYaw + item.spinRadY * spinDecay,
    item.initRoll + item.spinRadZ * spinDecay,
    'YXZ',
  );
  _tmpQSpin.setFromEuler(_tmpEuler);
  _tmpQOut.copy(_tmpQSpin).slerp(targetQ, clamp01(alignBlend));

  return {
    x,
    y: Math.max(item.restY, y),
    z,
    qx: _tmpQOut.x,
    qy: _tmpQOut.y,
    qz: _tmpQOut.z,
    qw: _tmpQOut.w,
    landed: bounceCount >= 1,
    settled: false,
    bounceCount,
  };
}

// ── 4. Procedural PBR Canvas Textures (Cedar, Matte Brass, Clear Quartz Faces) ─
function makeCanvas(doc, w, h) {
  const c = doc.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeTexture(canvas, renderer, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1;
  t.anisotropy = Math.min(8, maxAniso);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

function buildCedarTableDiffuse(doc, renderer, artImg = null) {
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

  const tex = makeTexture(c, renderer, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function buildCedarRoughnessTex(doc, renderer) {
  const c = makeCanvas(doc, 256, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:cedar-rough:v1');
  // Smooth matte cedar grain roughness (low spatial variance prevents blocky highlight artifacts)
  g.fillStyle = 'rgb(196,196,196)';
  g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y++) {
    const wave = Math.sin(y * 0.22) * 8 + Math.sin(y * 0.53 + 0.9) * 5;
    const v = clamp(Math.round(196 + wave + rng.float(-4, 4)), 172, 224);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, y, 256, 1);
  }
  for (let k = 0; k < 180; k++) {
    const x = rng.float(0, 256);
    const y = rng.float(0, 128);
    const w = rng.float(28, 86);
    const v = Math.round(186 + rng.float(0, 22));
    g.fillStyle = `rgba(${v},${v},${v},0.22)`;
    g.fillRect(x, y, w, 1.5);
    if (x + w > 256) g.fillRect(x - 256, y, w, 1.5);
  }
  const tex = makeTexture(c, renderer, false);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function buildCedarWallDiffuse(doc, renderer) {
  const c = makeCanvas(doc, 512, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:cedar-rail:v1');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#5A4533');
  gr.addColorStop(0.28, '#463527');
  gr.addColorStop(0.75, '#3A2C21');
  gr.addColorStop(1, '#2D2219');
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 128);

  for (let y = 0; y < 128; y += 2) {
    const band = Math.sin(y * 0.21) * 0.5 + Math.sin(y * 0.61 + 0.7) * 0.5;
    g.fillStyle = band > 0
      ? `rgba(160, 138, 106, ${(0.04 + band * 0.05).toFixed(3)})`
      : `rgba(26, 18, 12, ${(0.07 - band * 0.07).toFixed(3)})`;
    g.fillRect(0, y, 512, 2);
  }
  for (let k = 0; k < 320; k++) {
    const x = rng.float(0, 512);
    const y = rng.float(0, 128);
    const w = rng.float(24, 96);
    g.fillStyle = rng.next() < 0.65 ? 'rgba(24, 16, 10, 0.16)' : 'rgba(168, 140, 104, 0.08)';
    g.fillRect(x, y, w, 1.5);
    if (x + w > 512) g.fillRect(x - 512, y, w, 1.5);
  }
  const tex = makeTexture(c, renderer, true);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function buildMatteBrassTex(doc, renderer) {
  const c = makeCanvas(doc, 256, 128);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:matte-brass:v1');
  // Strictly matte aged brass (CD-WF3-06 / CD-WF2-10: low-glare, antique patina)
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0.0, '#4F4028');
  gr.addColorStop(0.22, BRASS_DECORATIVE.base); // #7A6646
  gr.addColorStop(0.5, BRASS_DECORATIVE.highlight); // #8C7652
  gr.addColorStop(0.78, BRASS_DECORATIVE.base);
  gr.addColorStop(1.0, '#4A3B24');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 128);
  for (let k = 0; k < 260; k++) {
    const x = rng.float(0, 256);
    const y = rng.float(0, 128);
    const w = rng.float(16, 56);
    g.fillStyle = rng.next() < 0.5 ? 'rgba(235, 215, 170, 0.06)' : 'rgba(42, 32, 18, 0.09)';
    g.fillRect(x, y, w, 1);
    if (x + w > 256) g.fillRect(x - 256, y, w, 1);
  }
  const tex = makeTexture(c, renderer, true);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function buildPocketFloorTex(doc, renderer, gridSize) {
  const s = 512;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');
  const rng = createRng(`hsg-word-grid:well-floor:${gridSize}`);
  g.fillStyle = CEDAR.well; // #231B15
  g.fillRect(0, 0, s, s);

  // Subtle weathered grain on dark cedar floor
  for (let k = 0; k < 220; k++) {
    const x = rng.float(0, s);
    const y = rng.float(0, s);
    g.fillStyle = rng.next() < 0.6 ? 'rgba(16, 11, 8, 0.35)' : 'rgba(92, 72, 54, 0.12)';
    g.fillRect(x, y, rng.float(24, 96), 2);
  }

  // 4-8% quartz settling dust strictly tucked into outer corners of each pocket (CD-WF3-07)
  const step = s / gridSize;
  const dustLeg = step * 0.14;
  g.fillStyle = 'rgba(160, 138, 106, 0.07)';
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
  return makeTexture(c, renderer, true);
}

function buildClassicNameplateTex(doc, renderer) {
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
  return makeTexture(c, renderer, true);
}

function buildVeilCoverTex(doc, renderer, dailyDateStr = '') {
  const s = 512;
  const c = makeCanvas(doc, s, s);
  const g = c.getContext('2d');
  const slats = 7;
  const slatH = s / slats;
  const slatColors = ['#3B2D22', '#403125', '#37291F', '#3F3024', '#392B20', '#413226', '#382A1F'];
  for (let i = 0; i < slats; i++) {
    g.fillStyle = slatColors[i % slatColors.length];
    g.fillRect(0, i * slatH, s, slatH);
    g.fillStyle = '#201812';
    g.fillRect(0, (i + 1) * slatH - 3, s, 3);
    g.fillStyle = 'rgba(160, 138, 106, 0.08)';
    g.fillRect(0, i * slatH + 1, s, 2);
  }
  // Matte-brass runner tracks (burnished dark brass so Veil keeps 0 bright pixels < 120)
  g.fillStyle = 'rgba(138, 114, 74, 0.55)';
  g.fillRect(14, 10, 12, s - 20);
  g.fillRect(s - 26, 10, 12, s - 20);
  g.fillStyle = 'rgba(164, 138, 92, 0.48)';
  g.fillRect(16, 10, 4, s - 20);
  g.fillRect(s - 24, 10, 4, s - 20);

  // Engraved Ouachita compass rose emblem (NK-02 — burnished low-key brass in dark cedar)
  const cx = s * 0.5;
  const cy = s * 0.45;
  const r = 56;
  g.strokeStyle = 'rgba(162, 136, 92, 0.52)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(cx, cy - r * 1.28);
  g.lineTo(cx, cy + r * 1.28);
  g.moveTo(cx - r * 1.28, cy);
  g.lineTo(cx + r * 1.28, cy);
  g.stroke();
  // 4-point quartz diamond center
  g.fillStyle = 'rgba(156, 131, 86, 0.55)';
  g.beginPath();
  g.moveTo(cx, cy - 22);
  g.lineTo(cx + 12, cy);
  g.lineTo(cx, cy + 22);
  g.lineTo(cx - 12, cy);
  g.closePath();
  g.fill();

  if (dailyDateStr) {
    g.fillStyle = 'rgba(186, 174, 152, 0.72)';
    g.font = '700 22px ui-monospace, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`DAILY · ${dailyDateStr}`, cx, cy + r + 38);
  }
  return makeTexture(c, renderer, true);
}

function buildNotebookCoverTex(doc, renderer) {
  const c = makeCanvas(doc, 256, 384);
  const g = c.getContext('2d');
  const rng = createRng('hsg-word-grid:notebook:v1');
  const gr = g.createLinearGradient(0, 0, 256, 384);
  gr.addColorStop(0, '#3D2E22');
  gr.addColorStop(0.5, '#32251B');
  gr.addColorStop(1, '#261C14');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 384);
  for (let k = 0; k < 500; k++) {
    g.fillStyle = rng.next() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(180,150,115,0.05)';
    g.fillRect(rng.float(0, 256), rng.float(0, 384), 3, 3);
  }
  // Stitched leather border
  g.strokeStyle = 'rgba(155, 132, 96, 0.45)';
  g.lineWidth = 2;
  g.setLineDash([7, 5]);
  g.strokeRect(16, 16, 224, 352);
  g.setLineDash([]);
  // Subtle debossed title
  g.fillStyle = 'rgba(180, 155, 114, 0.65)';
  g.font = `700 18px ${GLYPH_FONT_STACK}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('OUACHITA', 128, 120);
  g.font = `600 13px ${GLYPH_FONT_STACK}`;
  g.fillText('FIELD ASSAY', 128, 146);
  g.strokeStyle = 'rgba(180, 155, 114, 0.45)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(68, 166);
  g.lineTo(188, 166);
  g.stroke();
  return makeTexture(c, renderer, true);
}

// ── 5. Quartz Cube Face Painters (256px Top Atlas + 128px Sibling Side Atlas) ─
function paintGlyphAndUnderline(ctx, face, cx, cy, cellPx, opts = {}) {
  const isAssay = Boolean(opts.isAssay);
  const showUnderline = Boolean(opts.showUnderline);
  const ink = QUARTZ_STATES.idle.glyphInk; // #2B2A27

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const norm = normalizeFace(face || 'A');
  const glyphLift = showUnderline ? -cellPx * 0.025 : 0;

  if (norm === 'Qu') {
    const qScale = isAssay ? 0.39 : 0.46;
    const uScale = isAssay ? 0.31 : 0.36;
    const qPx = cellPx * qScale;
    const uPx = cellPx * uScale;
    const ox = isAssay ? 0 : -cellPx * 0.02;
    const oy = (isAssay ? 0 : cellPx * 0.01) + glyphLift;
    const qX = cx + ox - uPx * 0.36;
    const uX = cx + ox + qPx * 0.42;
    const qY = cy + oy;
    const uY = cy + oy + (qPx - uPx) * 0.14;

    // Subtle crisp mineral deboss highlight
    const debOff = Math.max(0.5, cellPx * 0.005);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.font = `800 ${qPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('Q', qX + debOff, qY + debOff);
    ctx.font = `800 ${uPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('u', uX + debOff, uY + debOff);

    ctx.fillStyle = ink;
    ctx.font = `800 ${qPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('Q', qX, qY);
    ctx.font = `800 ${uPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillText('u', uX, uY);
  } else {
    const scale = isAssay ? 0.43 : 0.56;
    const fontPx = cellPx * scale;
    const debOff = Math.max(0.5, cellPx * 0.005);
    ctx.font = `800 ${fontPx.toFixed(1)}px ${GLYPH_FONT_STACK}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillText(norm, cx + debOff, cy + glyphLift + debOff);
    ctx.fillStyle = ink;
    ctx.fillText(norm, cx, cy + glyphLift);
  }

  // Engraved orientation base-line strictly under ambiguous letters in Random mode (OD-W4-03)
  if (showUnderline) {
    const barW = cellPx * 0.30;
    const barH = Math.max(2, cellPx * 0.028);
    const barY = cy + cellPx * 0.275;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(cx - barW * 0.5, barY + barH * 0.7, barW, Math.max(1, barH * 0.55));
    ctx.fillStyle = ink;
    ctx.fillRect(cx - barW * 0.5, barY, barW, barH);
  }

  ctx.restore();
}

function paintQuartzFaceSlot(ctx, x0, y0, cellPx, spec) {
  const state = QUARTZ_STATES[spec.state] ? spec.state : 'idle';
  const mat = QUARTZ_STATES[state];
  const cx = x0 + cellPx * 0.5;
  const cy = y0 + cellPx * 0.5;
  const isDim = state === 'assay_dim';

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, cellPx, cellPx);
  ctx.clip();

  // Base chamfered rim bevel gradient (315 deg NW light -> SE shadow; flat-matte on assay_dim)
  if (isDim) {
    ctx.fillStyle = mat.face; // 100%-opaque #969B93 (CD-WF2-03, CD-WF3-06)
    ctx.fillRect(x0, y0, cellPx, cellPx);
    ctx.strokeStyle = mat.bevelHighlight; // #9FA49C <= 1.15:1 flat-matte rim
    ctx.lineWidth = Math.max(2, cellPx * 0.03);
    ctx.strokeRect(x0 + cellPx * 0.09, y0 + cellPx * 0.09, cellPx * 0.82, cellPx * 0.82);
  } else {
    const gr = ctx.createLinearGradient(x0, y0, x0 + cellPx, y0 + cellPx);
    gr.addColorStop(0.0, mat.bevelHighlight);
    gr.addColorStop(0.45, mat.bevelMid);
    gr.addColorStop(1.0, mat.bevelShadow);
    ctx.fillStyle = gr;
    ctx.fillRect(x0, y0, cellPx, cellPx);

    // Flat frosted clear Mount Ida quartz central crown (>= 74% safe zone, 0% cracks inside)
    const pad = cellPx * 0.11;
    const crown = cellPx - pad * 2;
    const cut = crown * 0.12;
    ctx.fillStyle = mat.face;
    ctx.beginPath();
    ctx.moveTo(x0 + pad + cut, y0 + pad);
    ctx.lineTo(x0 + pad + crown - cut, y0 + pad);
    ctx.lineTo(x0 + pad + crown, y0 + pad + cut);
    ctx.lineTo(x0 + pad + crown, y0 + pad + crown - cut);
    ctx.lineTo(x0 + pad + crown - cut, y0 + pad + crown);
    ctx.lineTo(x0 + pad + cut, y0 + pad + crown);
    ctx.lineTo(x0 + pad, y0 + pad + crown - cut);
    ctx.lineTo(x0 + pad, y0 + pad + cut);
    ctx.closePath();
    ctx.fill();

    // Subtle crisp NW inner crown specular rim (outside 72% safe zone)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = Math.max(1.5, cellPx * 0.014);
    ctx.beginPath();
    ctx.moveTo(x0 + pad, y0 + pad + crown - cut);
    ctx.lineTo(x0 + pad, y0 + pad + cut);
    ctx.lineTo(x0 + pad + cut, y0 + pad);
    ctx.lineTo(x0 + pad + crown - cut, y0 + pad);
    ctx.stroke();
  }

  // ERR-02 verified dark mineral on-quartz prism rings & collars (strictly >= 4.5:1)
  const rec = typeof spec.recordColor === 'function' ? spec.recordColor : null;
  if (state === 'vein_2x' || state === 'bridge_3x') {
    const rOut = cellPx * 0.405;
    const rIn = cellPx * 0.365;
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.veinInnerPrismRing; // #174A54
    ctx.lineWidth = Math.max(1.5, cellPx * 0.022);
    ctx.strokeRect(cx - rOut, cy - rOut, rOut * 2, rOut * 2);
    ctx.lineWidth = Math.max(1.0, cellPx * 0.012);
    ctx.strokeRect(cx - rIn, cy - rIn, rIn * 2, rIn * 2);
    if (rec) rec(ON_QUARTZ_SIGNALS.veinInnerPrismRing);
  }
  if (state === 'active_head') {
    const inset = cellPx * 0.095;
    ctx.strokeStyle = ON_QUARTZ_SIGNALS.activeHeadCollar; // #174A54
    ctx.lineWidth = Math.max(2, cellPx * 0.028);
    ctx.strokeRect(x0 + inset, y0 + inset, cellPx - inset * 2, cellPx - inset * 2);
    if (rec) rec(ON_QUARTZ_SIGNALS.activeHeadCollar);
  }
  if (spec.rimColor) {
    const inset = cellPx * 0.085;
    ctx.strokeStyle = spec.rimColor;
    ctx.lineWidth = Math.max(2, cellPx * 0.032);
    ctx.strokeRect(x0 + inset, y0 + inset, cellPx - inset * 2, cellPx - inset * 2);
    if (spec.rimKind === 'already_claimed_double') {
      const inset2 = cellPx * 0.13;
      ctx.lineWidth = Math.max(1.5, cellPx * 0.018);
      ctx.strokeRect(x0 + inset2, y0 + inset2, cellPx - inset2 * 2, cellPx - inset2 * 2);
    }
    if (rec) rec(spec.rimColor);
  }

  // Paint the bold upright glyph (+ engraved orientation underline when Random mode + ambiguous letter)
  paintGlyphAndUnderline(ctx, spec.face, cx, cy, cellPx, {
    isAssay: Boolean(spec.isAssay),
    showUnderline: Boolean(spec.showUnderline),
  });

  // Counter-rotate corner badges inside the top-face canvas so ◇2 / ◇ 2x and Assay Step numbers
  // always sit upright in visual screen space even when the cube letter is rotated 90/180/270 deg!
  if (spec.veinLabel || spec.stepLabel) {
    const counterRad = ((normalizeOrientationAngle(spec.badgeCounterDeg || 0)) * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    if (counterRad !== 0) ctx.rotate(-counterRad);
    const half = cellPx * 0.5;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (spec.veinLabel) {
      const pw = cellPx * (spec.veinLabel.length > 3 ? 0.42 : 0.36);
      const ph = cellPx * 0.21;
      const px = half - pw - cellPx * 0.015;
      const py = -half + cellPx * 0.015;
      // Compensate warm 0xfff3e2 key light so rendered GPU pixel lands squarely on #174A54 (rgb 23,74,84)
      ctx.fillStyle = '#0C3E58';
      ctx.fillRect(px, py, pw, ph);
      ctx.fillStyle = SEMANTIC_CHANNELS.thermalTeal.pillInk; // #F4F6F5
      const fpx = Math.max(8, Math.round(ph * 0.56));
      ctx.font = `700 ${fpx}px ${GLYPH_FONT_STACK}`;
      ctx.fillText(spec.veinLabel, px + pw * 0.5, py + ph * 0.52);
    }

    if (spec.stepLabel) {
      const sw = cellPx * 0.19;
      const sh = cellPx * 0.19;
      const sx = -half + cellPx * 0.075;
      const sy = half - sh - cellPx * 0.075;
      const scx = sx + sw * 0.5;
      const scy = sy + sh * 0.5;
      ctx.fillStyle = spec.stepIsSpecimen
        ? SEMANTIC_CHANNELS.novaculiteRose.pillBg // #7A3B34
        : SEMANTIC_CHANNELS.thermalTeal.pillBg; // #174A54
      if (spec.stepNum === 1) {
        ctx.beginPath();
        ctx.arc(scx, scy, sw * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (spec.stepIsEnd) {
        ctx.beginPath();
        ctx.moveTo(scx, sy);
        ctx.lineTo(sx + sw, scy);
        ctx.lineTo(scx, sy + sh);
        ctx.lineTo(sx, scy);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(sx, sy, sw, sh);
      }
      ctx.fillStyle = SEMANTIC_CHANNELS.thermalTeal.pillInk; // #F4F6F5
      const fpx = Math.max(8, Math.round(sh * (spec.stepLabel.length >= 2 ? 0.56 : 0.66)));
      ctx.font = `800 ${fpx}px ${GLYPH_FONT_STACK}`;
      ctx.fillText(spec.stepLabel, scx, scy + 0.5);
    }

    ctx.restore();
  }

  ctx.restore();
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

// ── 6. 3D Ambient Workbench Props (Clear Mount Ida Quartz, Brass Loupe, Field Notebook) ─
function buildAmbientProps(doc, renderer, brassMat) {
  const propsGroup = new THREE.Group();
  propsGroup.name = 'workbench-props';

  // 1) Faceted Clear Mount Ida Quartz Crystal Cluster (Left of tray, strictly CLEAR — zero amethyst!)
  const quartzGroup = new THREE.Group();
  quartzGroup.name = 'prop-quartz-cluster';
  const matrixMat = new THREE.MeshStandardMaterial({ color: 0x2f2a24, roughness: 0.92, metalness: 0.04 });
  const matrixGeo = new THREE.OctahedronGeometry(0.68, 1);
  const mp = matrixGeo.attributes.position;
  for (let i = 0; i < mp.count; i++) {
    const x = mp.getX(i);
    const y = mp.getY(i);
    const z = mp.getZ(i);
    mp.setXYZ(i, x * 1.12, Math.max(0, y * 0.42 + 0.14), z * 0.92);
  }
  matrixGeo.computeVertexNormals();
  const matrixMesh = new THREE.Mesh(matrixGeo, matrixMat);
  matrixMesh.castShadow = true;
  matrixMesh.receiveShadow = true;
  quartzGroup.add(matrixMesh);

  const clearQuartzMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f8f7,
    emissive: 0x162221,
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    reflectivity: 0.92,
  });
  const crystalSpecs = [
    { x: 0.0, z: 0.0, r: 0.19, h: 0.96, tip: 0.34, rx: -0.06, rz: 0.08, ry: 0.2 },
    { x: -0.26, z: 0.12, r: 0.13, h: 0.66, tip: 0.24, rx: 0.14, rz: 0.34, ry: 0.7 },
    { x: 0.25, z: -0.08, r: 0.14, h: 0.74, tip: 0.26, rx: -0.18, rz: -0.28, ry: 1.1 },
    { x: 0.08, z: 0.26, r: 0.11, h: 0.54, tip: 0.20, rx: 0.32, rz: -0.12, ry: 0.4 },
    { x: -0.16, z: -0.24, r: 0.12, h: 0.62, tip: 0.22, rx: -0.34, rz: 0.22, ry: 1.5 },
    { x: 0.32, z: 0.22, r: 0.09, h: 0.42, tip: 0.16, rx: 0.28, rz: -0.40, ry: 0.9 },
  ];
  for (const cs of crystalSpecs) {
    const spire = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(cs.r * 0.92, cs.r * 1.08, cs.h, 6), clearQuartzMat);
    shaft.position.y = cs.h * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(cs.r * 0.92, cs.tip, 6), clearQuartzMat);
    tip.position.y = cs.h + cs.tip * 0.5;
    tip.castShadow = true;
    tip.receiveShadow = true;
    spire.add(shaft, tip);
    spire.position.set(cs.x, 0.12, cs.z);
    spire.rotation.set(cs.rx, cs.ry, cs.rz);
    quartzGroup.add(spire);
  }
  quartzGroup.position.set(-TRAY_3D_METRICS.outerSpan * 0.5 - 0.88, 0, -0.38);
  propsGroup.add(quartzGroup);

  // 2) Folded Brass Prospector's Loupe (Right-Back of tray)
  const loupeGroup = new THREE.Group();
  loupeGroup.name = 'prop-brass-loupe';
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.24, 24), brassMat);
  housing.position.set(0, 0.12, 0);
  housing.scale.set(1.22, 1, 0.94);
  housing.castShadow = true;
  housing.receiveShadow = true;
  loupeGroup.add(housing);

  const swingArm = new THREE.Group();
  swingArm.position.set(0.24, 0.14, 0.06);
  swingArm.rotation.y = -0.68;
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.048, 12, 24), brassMat);
  bezel.rotation.x = Math.PI * 0.5;
  bezel.position.set(0.26, 0, 0);
  bezel.castShadow = true;
  bezel.receiveShadow = true;
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f2ef,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.52,
  });
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.035, 24), glassMat);
  lens.position.set(0.26, 0, 0);
  swingArm.add(bezel, lens);
  loupeGroup.add(swingArm);

  const pivotPin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 12), brassMat);
  pivotPin.position.set(0.24, 0.14, 0.06);
  pivotPin.castShadow = true;
  loupeGroup.add(pivotPin);

  const lanyardRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 18), brassMat);
  lanyardRing.rotation.x = Math.PI * 0.5;
  lanyardRing.position.set(-0.46, 0.04, -0.02);
  lanyardRing.castShadow = true;
  loupeGroup.add(lanyardRing);

  loupeGroup.position.set(TRAY_3D_METRICS.outerSpan * 0.5 + 0.86, 0, -1.16);
  loupeGroup.rotation.y = 0.24;
  propsGroup.add(loupeGroup);

  // 3) Weathered Leather Field Notebook (Right-Front of tray)
  const notebookGroup = new THREE.Group();
  notebookGroup.name = 'prop-field-notebook';
  const coverTex = buildNotebookCoverTex(doc, renderer);
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x34261c, roughness: 0.82, metalness: 0.04 });
  const coverTopMat = new THREE.MeshStandardMaterial({ map: coverTex, roughness: 0.78, metalness: 0.04 });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.92, metalness: 0 });

  const pages = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.12, 1.76), paperMat);
  pages.position.set(0.02, 0.08, 0);
  pages.castShadow = true;
  pages.receiveShadow = true;
  const backCover = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.03, 1.84), leatherMat);
  backCover.position.set(0, 0.015, 0);
  backCover.castShadow = true;
  backCover.receiveShadow = true;
  const frontCover = new THREE.Mesh(
    new THREE.BoxGeometry(1.34, 0.03, 1.84),
    [leatherMat, leatherMat, coverTopMat, leatherMat, leatherMat, leatherMat],
  );
  frontCover.position.set(0, 0.155, 0);
  frontCover.castShadow = true;
  frontCover.receiveShadow = true;
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.17, 1.84), leatherMat);
  spine.position.set(-0.65, 0.085, 0);
  spine.castShadow = true;
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.26), brassMat);
  clasp.position.set(0.66, 0.09, 0.04);
  clasp.castShadow = true;

  // Slim cedar-and-brass field pencil resting across notebook corner
  const pencilShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 1.45, 6),
    new THREE.MeshStandardMaterial({ color: 0x5c4128, roughness: 0.72, metalness: 0.02 }),
  );
  pencilShaft.rotation.z = Math.PI * 0.5;
  pencilShaft.rotation.y = 0.32;
  pencilShaft.position.set(0.08, 0.205, 0.42);
  pencilShaft.castShadow = true;
  const pencilFerrule = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.14, 10), brassMat);
  pencilFerrule.rotation.z = Math.PI * 0.5;
  pencilFerrule.rotation.y = 0.32;
  pencilFerrule.position.set(0.75, 0.205, 0.20);
  pencilFerrule.castShadow = true;

  notebookGroup.add(backCover, pages, frontCover, spine, clasp, pencilShaft, pencilFerrule);
  notebookGroup.position.set(TRAY_3D_METRICS.outerSpan * 0.5 + 0.78, 0, 0.62);
  notebookGroup.scale.setScalar(0.76);
  notebookGroup.rotation.y = -0.18;
  propsGroup.add(notebookGroup);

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
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const watchdog = createFrameWatchdog();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x142117); // deep Ouachita pine-shadow outer backdrop

  // Camera
  const camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.fovDesktop, 1, CAMERA_CONFIG.near, CAMERA_CONFIG.far);

  // Balanced 4-Light Studio Rig (zero PMREMGenerator -> zero D3D11 HLSL X4122 warnings, zero glyph glare):
  // 1) Warm Ouachita porch sky-to-cedar bounce HemisphereLight
  const hemiLight = new THREE.HemisphereLight(0xfff4e0, 0x3b2c20, 1.05);
  scene.add(hemiLight);

  // 2) Warm 315-deg NW directional SpotLight casting soft PCF shadows SE across cedar tray & pockets
  const keyLight = new THREE.SpotLight(0xfff1d8, 3.3, 0, 0.66, 0.76, 0);
  keyLight.position.set(-4.3, 13.6, -4.6);
  keyLight.target.position.set(0.1, 0.1, 0.12);
  keyLight.castShadow = true;
  const smInit = Math.min(win?.innerWidth || 1280, win?.innerHeight || 800) < 600 ? 1024 : 2048;
  keyLight.shadow.mapSize.set(smInit, smInit);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 32;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.radius = 3.5;
  scene.add(keyLight);
  scene.add(keyLight.target);

  // 3) Soft Cool SE Sky Fill (gives clear quartz facets natural thermal-spring highlight depth)
  const fillLight = new THREE.DirectionalLight(0xd4e6ee, 0.62);
  fillLight.position.set(6.5, 6.2, 6.8);
  scene.add(fillLight);

  // 4) Subtle Warm NE Rim Light (catches matte-brass corner brackets, loupe rim & chamfer bevels)
  const rimLight = new THREE.DirectionalLight(0xffe6bd, 0.48);
  rimLight.position.set(4.8, 7.5, -6.2);
  scene.add(rimLight);

  // Shared PBR Materials
  const cedarRoughTex = buildCedarRoughnessTex(doc, renderer);
  const cedarWallTex = buildCedarWallDiffuse(doc, renderer);
  const brassTex = buildMatteBrassTex(doc, renderer);
  const classicPlateTex = buildClassicNameplateTex(doc, renderer);

  const tableMat = new THREE.MeshStandardMaterial({
    map: buildCedarTableDiffuse(doc, renderer, options.tableArtImage || null),
    roughnessMap: cedarRoughTex,
    bumpMap: cedarRoughTex,
    bumpScale: 0.012,
    roughness: 0.84,
    metalness: 0.02,
  });
  const tableMesh = new THREE.Mesh(new THREE.PlaneGeometry(20, 14), tableMat);
  tableMesh.rotation.x = -Math.PI * 0.5;
  tableMesh.receiveShadow = true;
  scene.add(tableMesh);

  const cedarWallMat = new THREE.MeshStandardMaterial({
    map: cedarWallTex,
    roughnessMap: cedarRoughTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const cedarBevelMat = new THREE.MeshStandardMaterial({
    color: 0x574332,
    roughnessMap: cedarRoughTex,
    roughness: 0.72,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    map: brassTex,
    color: 0xe6cf9e,
    roughness: 0.36,
    metalness: 0.42,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x2a2018,
    roughness: 0.58,
    metalness: 0.45,
  });
  // Warm oiled cedar riffle divider ridge (renders #3A2C21 cedar R=56..66 / gray<=56 without dark shadow occlusion)
  const cedarDividerMat = new THREE.MeshStandardMaterial({
    map: cedarWallTex,
    color: 0x82654c,
    emissive: 0x160f09,
    emissiveIntensity: 0.32,
    roughness: 0.82,
    metalness: 0.02,
  });

  // Ambient Workbench Props
  const { propsGroup, quartzGroup, loupeGroup, notebookGroup } = buildAmbientProps(doc, renderer, brassMat);
  scene.add(propsGroup);

  // ── Deep 3D Handcrafted Cedar Sluice Container (rotates smoothly on 90 deg turns) ──
  const trayGroup = new THREE.Group();
  trayGroup.name = 'cedar-sluice-tray';
  scene.add(trayGroup);

  const outerSpan = TRAY_3D_METRICS.outerSpan;
  const innerSpan = TRAY_3D_METRICS.innerSpan;
  const wallThick = TRAY_3D_METRICS.wallThick;
  const wallH = TRAY_3D_METRICS.wallHeight;
  const floorY = TRAY_3D_METRICS.floorY;

  // Base floor slab
  const floorMat = new THREE.MeshStandardMaterial({
    map: buildPocketFloorTex(doc, renderer, 4),
    roughness: 0.88,
    metalness: 0.0,
  });
  const baseSlab = new THREE.Mesh(
    new THREE.BoxGeometry(outerSpan, floorY, outerSpan),
    [cedarWallMat, cedarWallMat, floorMat, cedarWallMat, cedarWallMat, cedarWallMat],
  );
  baseSlab.position.y = floorY * 0.5;
  baseSlab.castShadow = true;
  baseSlab.receiveShadow = true;
  trayGroup.add(baseSlab);

  // Four mitered outer cedar walls (N, S, W, E) + stepped inner catch-light bevel lip
  const halfInner = innerSpan * 0.5;
  const wallOffset = halfInner + wallThick * 0.5;
  const addWall = (w, h, d, x, y, z, mat = cedarWallMat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    trayGroup.add(m);
    return m;
  };
  const wallBodyH = wallH - floorY;
  const wallMidY = floorY + wallBodyH * 0.5;
  addWall(outerSpan, wallBodyH, wallThick, 0, wallMidY, -wallOffset); // North
  addWall(outerSpan, wallBodyH, wallThick, 0, wallMidY, wallOffset); // South
  addWall(wallThick, wallBodyH, innerSpan, -wallOffset, wallMidY, 0); // West
  addWall(wallThick, wallBodyH, innerSpan, wallOffset, wallMidY, 0); // East

  // Subtle top bevel trim around rim catching NW spotlight
  const lipH = 0.032;
  const lipY = wallH + lipH * 0.5;
  addWall(outerSpan - 0.06, lipH, 0.08, 0, lipY, -halfInner - 0.06, cedarBevelMat);
  addWall(outerSpan - 0.06, lipH, 0.08, 0, lipY, halfInner + 0.06, cedarBevelMat);
  addWall(0.08, lipH, innerSpan + 0.08, -halfInner - 0.06, lipY, 0, cedarBevelMat);
  addWall(0.08, lipH, innerSpan + 0.08, halfInner + 0.06, lipY, 0, cedarBevelMat);

  // 4 Brushed Matte-Brass L-shaped Corner Brackets & Recessed Dark-Iron Pins
  const halfOuter = outerSpan * 0.5;
  const bracketLen = 0.52;
  const bracketW = 0.08;
  const bracketH = wallH + 0.04;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = new THREE.Mesh(new THREE.BoxGeometry(bracketLen, bracketH, bracketW), brassMat);
      bx.position.set(sx * (halfOuter - bracketLen * 0.5 + 0.01), bracketH * 0.5, sz * (halfOuter - bracketW * 0.35));
      bx.castShadow = true;
      bx.receiveShadow = true;
      const bz = new THREE.Mesh(new THREE.BoxGeometry(bracketW, bracketH, bracketLen), brassMat);
      bz.position.set(sx * (halfOuter - bracketW * 0.35), bracketH * 0.5, sz * (halfOuter - bracketLen * 0.5 + 0.01));
      bz.castShadow = true;
      bz.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.02, 0.025, wallThick + 0.02), brassMat);
      cap.position.set(sx * wallOffset, wallH + 0.02, sz * wallOffset);
      cap.receiveShadow = true;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 12), darkIronMat);
      pin.position.set(sx * wallOffset, wallH + 0.035, sz * wallOffset);
      trayGroup.add(bx, bz, cap, pin);
    }
  }

  // Brushed Matte-Brass Side Lid Tracks (East & West rails)
  for (const sx of [-1, 1]) {
    const track = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.032, innerSpan - 0.16), brassMat);
    track.position.set(sx * (halfInner + wallThick * 0.55), wallH + 0.022, 0);
    track.receiveShadow = true;
    trayGroup.add(track);
  }

  // Brushed Matte-Brass Compass Pip Diamond on North Rail
  const compassPip = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), brassMat);
  compassPip.scale.set(1.0, 0.35, 1.0);
  compassPip.position.set(0, wallH + 0.036, -wallOffset);
  trayGroup.add(compassPip);

  // NK-06 Pure Classic 'CLEAR QUARTZ' Brass-Trimmed Plate on South Front Rail
  const classicPlateMat = new THREE.MeshStandardMaterial({
    map: classicPlateTex,
    roughness: 0.42,
    metalness: 0.25,
  });
  const classicPlate = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.24, 0.04), [
    brassMat, brassMat, brassMat, brassMat, classicPlateMat, brassMat,
  ]);
  classicPlate.position.set(0, wallH * 0.55, halfOuter + 0.015);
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
  const llY = wallH + 0.042;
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

  // Sliding/Lifting 100%-Opaque Cedar & Brass Sluice Veil Cover (CD-WF1-13 / CD-WF4-05)
  const veilGroup = new THREE.Group();
  veilGroup.name = 'sluice-veil-cover';
  const veilTopMat = new THREE.MeshStandardMaterial({
    map: buildVeilCoverTex(doc, renderer, ''),
    roughnessMap: cedarRoughTex,
    roughness: 0.84,
    metalness: 0.04,
  });
  const veilLid = new THREE.Mesh(
    new THREE.BoxGeometry(outerSpan - 0.14, TRAY_3D_METRICS.veilThickness, outerSpan - 0.14),
    [cedarWallMat, cedarWallMat, veilTopMat, cedarWallMat, cedarWallMat, cedarWallMat],
  );
  veilLid.castShadow = true;
  veilLid.receiveShadow = true;
  const veilBrassMat = new THREE.MeshStandardMaterial({
    map: brassTex,
    color: 0x6f5b3d,
    roughness: 0.76,
    metalness: 0.18,
  });
  const veilLatch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.24), veilBrassMat);
  veilLatch.position.set(0, TRAY_3D_METRICS.veilThickness * 0.5 + 0.03, halfInner - 0.16);
  veilLatch.castShadow = true;
  veilGroup.add(veilLid, veilLatch);
  veilGroup.position.set(0, TRAY_3D_METRICS.veilBaseY, 0);
  trayGroup.add(veilGroup);

  // 3D Z-Layer Crystalline Shimmer Motes (32-instance pooled InstancedMesh)
  const moteGeo = new THREE.OctahedronGeometry(0.055, 0);
  const moteMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
  const moteInst = new THREE.InstancedMesh(moteGeo, moteMat, PARTICLES.poolSize);
  moteInst.count = 0;
  moteInst.visible = false;
  moteInst.frustumCulled = false;
  trayGroup.add(moteInst);

  // Dual Quartz Face Atlases (2 GPU textures total, strictly <= 2.0 MiB CD-WF3-10!)
  const sideAtlasCanvas = makeCanvas(doc, SIDE_ATLAS_W, SIDE_ATLAS_H);
  const sideAtlasCtx = sideAtlasCanvas.getContext('2d');
  const sideAtlasTex = makeTexture(sideAtlasCanvas, renderer, true);

  const initGridSize = options.gridSize === 5 ? 5 : 4;
  const initDpr = getEffectiveDpr(options.dpr ?? (win?.devicePixelRatio || 1));
  let topAtlasSpec = computeTopAtlasSpec(initGridSize, 72, initDpr, false);
  let topAtlasCanvas = makeCanvas(doc, topAtlasSpec.width, topAtlasSpec.height);
  let topAtlasCtx = topAtlasCanvas.getContext('2d');
  let topAtlasTex = makeTexture(topAtlasCanvas, renderer, true);

  const sideQuartzMat = new THREE.MeshPhysicalMaterial({
    map: sideAtlasTex,
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.48,
    clearcoatRoughness: 0.22,
  });
  const sideQuartzDimMat = new THREE.MeshStandardMaterial({
    map: sideAtlasTex,
    color: 0xa4a9a1,
    roughness: 0.94,
    metalness: 0.0,
  });
  const topQuartzMat = new THREE.MeshPhysicalMaterial({
    map: topAtlasTex,
    emissive: 0xffffff,
    emissiveMap: topAtlasTex,
    emissiveIntensity: 0.14,
    roughness: 0.64,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.44,
  });
  // Flat-matte 100%-opaque #969B93 inactive Assay top face (CD-WF2-03, <= 1.15:1 rim contrast)
  // while 5 side walls keep 3D lit shading via sideQuartzDimMat
  const topQuartzDimMat = new THREE.MeshBasicMaterial({
    map: topAtlasTex,
    toneMapped: false,
  });
  const matsActive = [sideQuartzMat, topQuartzMat];
  const matsDim = [sideQuartzDimMat, topQuartzDimMat];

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
  const topSlotKeys = new Array(25).fill('');
  let cubeMeshes = [];
  let cubeBaseGeo = null;
  let lastConduitKey = '';
  let lastFocusVIdx = -2;
  let lastGlintIdx = -2;
  let lastEchoKey = '';

  // Independent 3D Tumble & Rotation Animation State (deterministic under step(ms)!)
  const tumble = {
    active: false,
    elapsedMs: 0,
    durationMs: TUMBLE_3D_DURATION_MS,
    plan: null,
    onComplete: null,
    completeFired: false,
  };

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
  let viewDpr = getEffectiveDpr(options.dpr ?? (win?.devicePixelRatio || 1));
  let camPitchDeg = CAMERA_CONFIG.pitchDesktopDeg;
  let camDist = 12;
  let camTargetZ = 0.08;
  let propsVisibility = { quartz: true, loupe: true, notebook: true };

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
  const stats = {
    renderFrames: 0,
    rafTicks: 0,
    atlasRebuilds: 0,
    shadowBlurCalls: 0,
    lastFrameCubeDraws: 0,
    lastFrameGlyphDraws: 0,
    lastFrameOnQuartzColors: [],
    lastFrameVeiled: true,
    lastSubmitMs: 0,
  };

  const requestRaf = (cb) => (win && typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(cb) : null);
  const cancelRaf = (id) => {
    if (id !== null && win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id);
  };

  // WebGL Context Loss/Restore Guards
  const handleContextLost = (e) => {
    try { e.preventDefault(); } catch {}
    if (destroyed) return;
    if (onContextLost) onContextLost(e);
  };
  const handleContextRestored = (e) => {
    if (destroyed) return;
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
    const nextSpec = computeTopAtlasSpec(state.gridSize, estimateCubePx(state.gridSize, viewW, viewH), viewDpr, state.isAssay);
    const sig = `${state.gridSize}|${viewW}x${viewH}|${viewDpr}|${state.isAssay ? 1 : 0}|${nextSpec.width}x${nextSpec.height}`;
    if (!force && sig === bakedAtlasSig) return false;

    const oldTex = topAtlasTex;
    topAtlasSpec = nextSpec;
    topAtlasCanvas = makeCanvas(doc, nextSpec.width, nextSpec.height);
    topAtlasCtx = topAtlasCanvas.getContext('2d');
    topAtlasTex = makeTexture(topAtlasCanvas, renderer, true);

    topQuartzMat.map = topAtlasTex;
    topQuartzMat.emissiveMap = topAtlasTex;
    topQuartzMat.needsUpdate = true;
    topQuartzDimMat.map = topAtlasTex;
    topQuartzDimMat.needsUpdate = true;
    oldTex?.dispose();

    bakedAtlasSig = sig;
    topSlotKeys.fill('');
    stats.atlasRebuilds++;
    if (cubeMeshes.length > 0) {
      syncCubeFaceUvs();
    }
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
        showUnderline: showUnderlines && needsOrientationUnderline(f, 'random'),
      });
    }
    sideAtlasTex.needsUpdate = true;
  }

  function rebuildGridGeometry() {
    const spec = computeTray3DGridSpec(state.gridSize);
    state.spec = spec;

    // 1. Rebuild pocket floor texture for N x N settling dust corners
    const oldFloorMap = floorMat.map;
    floorMat.map = buildPocketFloorTex(doc, renderer, state.gridSize);
    floorMat.needsUpdate = true;
    oldFloorMap?.dispose();

    // 2. Rebuild cedar riffle pocket dividers
    while (dividersGroup.children.length > 0) {
      const ch = dividersGroup.children.pop();
      ch.geometry?.dispose();
    }
    const divH = 0.42;
    const divY = spec.floorY + divH * 0.5;
    const half = spec.innerSpan * 0.5;
    for (let i = 1; i < spec.gridSize; i++) {
      const pos = -half + i * spec.stride - spec.dividerSpan * 0.5;
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(spec.innerSpan, divH, spec.dividerSpan), cedarDividerMat);
      hBar.position.set(0, divY, pos);
      hBar.castShadow = true;
      hBar.receiveShadow = false;
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(spec.dividerSpan, divH, spec.innerSpan), cedarDividerMat);
      vBar.position.set(pos, divY, 0);
      vBar.castShadow = true;
      vBar.receiveShadow = false;
      dividersGroup.add(hBar, vBar);
    }

    // 3. Rebuild 16 / 25 6-sided chamfered clear-quartz cube meshes
    for (const m of cubeMeshes) {
      cubesGroup.remove(m);
      m.geometry?.dispose();
    }
    cubeBaseGeo?.dispose();
    cubeMeshes = [];

    cubeBaseGeo = createChamferedCubeGeometry(spec.cubeSpan, spec.cubeHeight, spec.cubeSpan, MICRO_ANATOMY.chamferRatio);
    const baseUvCopy = new Float32Array(cubeBaseGeo.attributes.uv.array);
    const faceGroupsCopy = cubeBaseGeo.userData.faceGroups;
    const count = spec.gridSize * spec.gridSize;

    for (let i = 0; i < count; i++) {
      const geo = cubeBaseGeo.clone();
      geo.userData.baseUv = baseUvCopy;
      geo.userData.faceGroups = faceGroupsCopy;
      const mesh = new THREE.Mesh(geo, matsActive);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `quartz-cube-${i}`;
      mesh.userData.logicalIdx = i;
      const cell = spec.cells[i];
      mesh.position.set(cell.x, spec.restCenterY, cell.z);
      cubesGroup.add(mesh);
      cubeMeshes.push(mesh);
      topSlotKeys[i] = '';
    }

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
    for (let i = 0; i < cubeMeshes.length; i++) {
      assignCubeFaceUvs(cubeMeshes[i].geometry, i, state.cubeFaces[i], topAtlasSpec);
    }
  }

  // ── Camera Framing & Responsive Viewport Fit ───────────────────────────────
  function applyCameraPose(dist, pitchDeg, tz) {
    const tiltRad = ((90 - pitchDeg) * Math.PI) / 180;
    camera.position.set(0, Math.cos(tiltRad) * dist, tz + Math.sin(tiltRad) * dist);
    camera.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, tz);
    camera.updateMatrixWorld(true);
  }

  function fitCameraDistance(pitchDeg, margin, tz, pad = 0.08, fitHalfOverride = null, topYOverride = null) {
    const half = fitHalfOverride !== null ? fitHalfOverride : TRAY_3D_METRICS.outerSpan * 0.5 + pad;
    const minY = fitHalfOverride !== null ? TRAY_3D_METRICS.floorY : 0;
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
    let hi = 40;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) * 0.5;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return hi;
  }

  function propFitsInView(grp, halfW, halfD) {
    if (!grp) return false;
    const p = grp.position;
    const v = new THREE.Vector3();
    const pts = [
      [p.x - halfW, 0, p.z - halfD],
      [p.x + halfW, 0, p.z - halfD],
      [p.x - halfW, 0.3, p.z + halfD],
      [p.x + halfW, 0.3, p.z + halfD],
    ];
    for (const pt of pts) {
      v.set(pt[0], pt[1], pt[2]).project(camera);
      if (Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.96) return false;
    }
    return true;
  }

  function updateCameraFraming() {
    const aspect = viewW / Math.max(1, viewH);
    const isPortrait = aspect < 0.94;
    const isCompactSquare = !isPortrait && aspect <= 1.08 && Math.min(viewW, viewH) <= 640;
    const isCompactLandscape = !isPortrait && !isCompactSquare && viewH <= 460;
    const isSplitDesktop = !isPortrait && !isCompactSquare && !isCompactLandscape && aspect >= 1.18 && aspect < 1.48 && viewW >= 540;

    camera.aspect = aspect;
    camera.fov = isCompactSquare ? 18 : isPortrait ? CAMERA_CONFIG.fovPortrait : CAMERA_CONFIG.fovDesktop;
    camera.updateProjectionMatrix();

    camPitchDeg = isCompactSquare
      ? 74
      : isPortrait
        ? CAMERA_CONFIG.pitchPortraitDeg
        : isCompactLandscape
          ? CAMERA_CONFIG.pitchLandscapeCompactDeg
          : CAMERA_CONFIG.pitchDesktopDeg;
    const margin = isCompactSquare
      ? 0.006
      : isPortrait
        ? CAMERA_CONFIG.marginPortrait
        : isCompactLandscape
          ? CAMERA_CONFIG.marginLandscapeCompact
          : isSplitDesktop
            ? 0.215
            : CAMERA_CONFIG.marginDesktop;
    camTargetZ = isPortrait || isCompactSquare ? 0.01 : 0.14;

    if (isCompactSquare) {
      const lay2d = computeTrayLayout({
        outerPx: Math.min(viewW, viewH),
        width: viewW,
        height: viewH,
        gridSize: state.gridSize,
        dpr: viewDpr,
      });
      const innerFrac = Math.max(0.86, 1 - 2 * (lay2d.bezelPx / Math.max(120, lay2d.outerPx)));
      const fitHalf = clamp((TRAY_3D_METRICS.innerSpan * 0.5) / innerFrac, 2.08, 2.22);
      camDist = fitCameraDistance(camPitchDeg, margin, camTargetZ, 0.0, fitHalf, state.spec.cubeTopY + 0.02);
    } else {
      camDist = fitCameraDistance(camPitchDeg, margin, camTargetZ, 0.08);
    }
    applyCameraPose(camDist, camPitchDeg, camTargetZ);

    // Position 3D ambient workbench props responsively so desktop split-pane (1280x800 -> 960x800)
    // and ultrawide viewports both frame clear Mount Ida quartz, brass loupe & field notebook cleanly
    const halfOuter = TRAY_3D_METRICS.outerSpan * 0.5;
    if (isSplitDesktop) {
      quartzGroup.position.set(-halfOuter - 0.62, 0, -0.30);
      quartzGroup.scale.setScalar(0.80);
      loupeGroup.position.set(halfOuter + 0.62, 0, -1.00);
      loupeGroup.scale.setScalar(0.82);
      notebookGroup.position.set(halfOuter + 0.58, 0, 0.40);
      notebookGroup.scale.setScalar(0.62);
    } else {
      quartzGroup.position.set(-halfOuter - 0.88, 0, -0.38);
      quartzGroup.scale.setScalar(1.0);
      loupeGroup.position.set(halfOuter + 0.86, 0, -1.16);
      loupeGroup.scale.setScalar(1.0);
      notebookGroup.position.set(halfOuter + 0.78, 0, 0.62);
      notebookGroup.scale.setScalar(0.76);
    }

    // Show 3D ambient workbench props strictly when viewport margins fit cleanly (wide screens)
    const allowProps = !isPortrait && !isCompactSquare && aspect >= 1.18 && viewW >= 540;
    const ps = isSplitDesktop ? 0.82 : 1.0;
    propsVisibility = {
      quartz: allowProps && propFitsInView(quartzGroup, 0.44 * ps, 0.44 * ps),
      loupe: allowProps && propFitsInView(loupeGroup, 0.42 * ps, 0.38 * ps),
      notebook: allowProps && propFitsInView(notebookGroup, 0.44 * ps, 0.56 * ps),
    };
    quartzGroup.visible = propsVisibility.quartz;
    loupeGroup.visible = propsVisibility.loupe;
    notebookGroup.visible = propsVisibility.notebook;
  }

  // ── Pocket-Floor Glowing Conduits, Focus Ring, Glint Bracket & Pocket Echo ──
  function clearGroupMeshes(grp) {
    while (grp.children.length > 0) {
      const ch = grp.children.pop();
      ch.geometry?.dispose();
      ch.material?.dispose();
    }
  }

  function syncConduits(path, opts = {}) {
    const key = `${opts.kind || 'none'}:${opts.isBridge ? 1 : 0}:${opts.isSpecimen ? 1 : 0}:${path.join(',')}`;
    if (key === lastConduitKey) return;
    lastConduitKey = key;
    clearGroupMeshes(conduitsGroup);
    if (!Array.isArray(path) || path.length < 2) return;

    const spec = state.spec;
    const isAssay = opts.kind === 'assay';
    const isBridge = Boolean(opts.isBridge);
    const isSpecimen = Boolean(opts.isSpecimen);
    const baseY = isAssay
      ? spec.floorY + 0.38
      : spec.floorY + 0.36;
    const mainHex = isAssay && isSpecimen
      ? 0xc99a92 // Novaculite Rose strictly for Buried Specimens
      : 0x4ce3d0; // Thermal-Water Teal for Traces & Veins

    const glowMat = new THREE.MeshBasicMaterial({ color: mainHex, transparent: true, opacity: 0.92 });
    const coreMat = isBridge
      ? new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98 })
      : null;

    for (let i = 0; i < path.length - 1; i++) {
      const a = spec.cells[path[i]];
      const b = spec.cells[path[i + 1]];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      const angle = Math.atan2(dx, dz);
      const midX = (a.x + b.x) * 0.5;
      const midZ = (a.z + b.z) * 0.5;

      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(isBridge ? 0.075 : 0.056, isBridge ? 0.075 : 0.056, len, 8),
        glowMat,
      );
      beam.rotation.order = 'YXZ';
      beam.rotation.y = angle;
      beam.rotation.x = Math.PI * 0.5;
      beam.position.set(midX, baseY, midZ);
      conduitsGroup.add(beam);

      if (coreMat) {
        const core = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, len, 6), coreMat);
        core.rotation.order = 'YXZ';
        core.rotation.y = angle;
        core.rotation.x = Math.PI * 0.5;
        core.position.set(midX, baseY + 0.032, midZ);
        conduitsGroup.add(core);
      }

      if (isAssay) {
        // Directional 3D chevron cone at segment midpoint pointing toward next cube
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.16, 4), glowMat);
        arrow.rotation.order = 'YXZ';
        arrow.rotation.y = angle;
        arrow.rotation.x = Math.PI * 0.5;
        arrow.position.set(midX, baseY + 0.04, midZ);
        conduitsGroup.add(arrow);
      }
    }

    // Glowing node caps at vertices inside pockets
    for (let i = 0; i < path.length; i++) {
      const cell = spec.cells[path[i]];
      if (!cell) continue;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 12), glowMat);
      cap.position.set(cell.x, baseY, cell.z);
      conduitsGroup.add(cap);
    }
  }

  function syncFocusRing(focusedVisualIndex, currentRot) {
    const key = focusedVisualIndex >= 0 ? `${focusedVisualIndex}:${currentRot}` : '-1';
    if (key === lastFocusVIdx) return;
    lastFocusVIdx = key;
    clearGroupMeshes(focusRingGroup);
    if (focusedVisualIndex < 0 || focusedVisualIndex >= state.gridSize * state.gridSize) return;

    const logicalIdx = visualToLogicalIndex(focusedVisualIndex, state.gridSize, currentRot);
    const cell = state.spec.cells[logicalIdx];
    if (!cell) return;
    const s = state.spec.cubeSpan;
    const y = state.spec.cubeTopY + 0.002;
    const addSquareFrame = (span, thick, hex, yOff) => {
      const mat = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
      const half = span * 0.5;
      for (const [w, d, x, z] of [
        [span + thick, thick, 0, -half],
        [span + thick, thick, 0, half],
        [thick, span + thick, -half, 0],
        [thick, span + thick, half, 0],
      ]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        m.rotation.x = -Math.PI * 0.5;
        m.position.set(cell.x + x, y + yOff, cell.z + z);
        focusRingGroup.add(m);
      }
    };
    addSquareFrame(s + 0.056, 0.064, 0xffffff, 0);
    addSquareFrame(s - 0.066, 0.056, 0x2b2a27, 0.001);
  }

  function syncGlintBracket(glintIdx) {
    if (glintIdx === lastGlintIdx) return;
    lastGlintIdx = glintIdx;
    clearGroupMeshes(glintBracketGroup);
    if (glintIdx < 0 || glintIdx >= state.gridSize * state.gridSize) return;
    const cell = state.spec.cells[glintIdx];
    if (!cell) return;
    const half = state.spec.cellSpan * 0.50;
    const leg = state.spec.cellSpan * 0.24;
    const thick = 0.05;
    const y = state.spec.floorY + 0.435;
    const mat = new THREE.MeshBasicMaterial({ color: 0x3ad4c2 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const hBar = new THREE.Mesh(new THREE.PlaneGeometry(leg, thick), mat);
        hBar.rotation.x = -Math.PI * 0.5;
        hBar.position.set(cell.x + sx * (half - leg * 0.5), y, cell.z + sz * half);
        const vBar = new THREE.Mesh(new THREE.PlaneGeometry(thick, leg), mat);
        vBar.rotation.x = -Math.PI * 0.5;
        vBar.position.set(cell.x + sx * half, y, cell.z + sz * (half - leg * 0.5));
        glintBracketGroup.add(hBar, vBar);
      }
    }
  }

  function syncPocketEcho(echoIndices) {
    const key = echoIndices.join(',');
    if (key === lastEchoKey) return;
    lastEchoKey = key;
    clearGroupMeshes(pocketEchoGroup);
    if (!echoIndices.length) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0xedeae2 }); // #EDEAE2 strictly in dark pocket (ERR-02)
    const half = state.spec.cellSpan * 0.49;
    const y = state.spec.floorY + 0.43;
    for (const idx of echoIndices) {
      const cell = state.spec.cells[idx];
      if (!cell) continue;
      for (const [w, d, x, z] of [
        [half * 2, 0.036, 0, -half],
        [half * 2, 0.036, 0, half],
        [0.036, half * 2, -half, 0],
        [0.036, half * 2, half, 0],
      ]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
        m.rotation.x = -Math.PI * 0.5;
        m.position.set(cell.x + x, y, cell.z + z);
        pocketEchoGroup.add(m);
      }
    }
  }

  // Sync 3D shimmer motes from particles.js state (pocket-confined Z-Layer 2.5)
  const _moteMat4 = new THREE.Matrix4();
  const _motePos = new THREE.Vector3();
  const _moteQuat = new THREE.Quaternion();
  const _moteScale = new THREE.Vector3();
  const _moteColor = new THREE.Color();

  function syncParticles3D() {
    if (!particles || isCurrentlyVeiled()) {
      moteInst.count = 0;
      moteInst.visible = false;
      return;
    }
    const motes = typeof particles.getActiveMotesSnapshot === 'function'
      ? particles.getActiveMotesSnapshot()
      : typeof particles.getActiveMotes === 'function'
        ? particles.getActiveMotes()
        : null;
    if (!motes || !motes.length) {
      moteInst.count = 0;
      moteInst.visible = false;
      return;
    }
    const spec = state.spec;
    const buf = particles._buffers || null;
    let n = 0;
    for (let i = 0; i < motes.length && n < PARTICLES.poolSize; i++) {
      const m = motes[i];
      if ((m.delayMs || 0) > 0 || (m.alpha !== undefined && m.alpha <= 0.01)) continue;
      const cell = spec.cells[m.cellIndex];
      if (!cell) continue;
      let ox = 0;
      let oz = 0;
      let sc = 1;
      let ang = 0;
      if (buf && Number.isInteger(m.slot) && m.slot >= 0 && m.slot < buf.maxDist.length) {
        const s = m.slot;
        const maxD = buf.maxDist[s] > 0 ? buf.maxDist[s] : 1;
        const dx = (m.x - buf.originX[s]) / maxD;
        const dy = (m.y - buf.originY[s]) / maxD;
        ox = clamp(dx, -1.2, 1.2) * spec.cellSpan * 0.54;
        oz = clamp(dy, -1.2, 1.2) * spec.cellSpan * 0.54;
        const baseSz = buf.baseSize[s] > 0 ? buf.baseSize[s] : 1;
        sc = Math.max(0.01, (m.radius / baseSz) * 1.15);
        ang = buf.angle[s] + buf.spin[s] * ((m.ageMs || 0) * 0.001);
      } else {
        const distUnits = (m.distRatio || 0) * spec.cellSpan * 0.52;
        ang = m.angle || 0;
        ox = Math.cos(ang) * distUnits;
        oz = Math.sin(ang) * distUnits;
        sc = Math.max(0.01, (m.scale || 1) * 1.15);
      }
      const wx = cell.x + ox;
      const wz = cell.z + oz;
      const wy = spec.floorY + spec.dividerHeight + 0.12 + (m.progress || 0) * 0.34;
      _motePos.set(wx, wy, wz);
      _moteQuat.setFromAxisAngle(UP_AXIS, ang + (m.progress || 0) * 2.4);
      _moteScale.setScalar(sc);
      _moteMat4.compose(_motePos, _moteQuat, _moteScale);
      moteInst.setMatrixAt(n, _moteMat4);
      _moteColor.set(m.color || MOTE_PALETTE[m.colorIdx] || MOTE_PALETTE[0]);
      moteInst.setColorAt(n, _moteColor);
      n++;
    }
    moteInst.count = n;
    moteInst.visible = n > 0;
    if (n > 0) {
      moteInst.instanceMatrix.needsUpdate = true;
      if (moteInst.instanceColor) moteInst.instanceColor.needsUpdate = true;
    }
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
    const isAssay = frame ? frame.renderMode === RENDER_MODES.ASSAY_REVIEW : state.isAssay;
    const baseRot = frame ? frame.rotation : state.rotation;
    const trayAngleRad = currentTrayAngleRad();

    // Update tray physical 3D rotation around Y (clockwise = negative Y rotation)
    trayGroup.rotation.y = -trayAngleRad;
    classicPlate.visible = state.ruleset === 'classic';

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
      moteInst.visible = false;
      stats.lastFrameVeiled = true;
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
    const activePath = isAssay ? [] : (state.tracePath.length ? state.tracePath : (frame?.tracePath || []));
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

    // Conduits, focus ring & glint bracket
    if (tumble.active) {
      syncConduits([], { kind: 'none' });
      syncFocusRing(-1, baseRot);
      syncGlintBracket(-1);
    } else if (isAssay) {
      syncConduits(assayPath, {
        kind: 'assay',
        isBridge: assayVeinHits >= 2,
        isSpecimen: state.assayPathIsSpecimen,
      });
      syncFocusRing(state.focusedVisualIndex, baseRot);
      syncGlintBracket(-1);
    } else {
      const claimPath = frame?.seamClaimFx?.path?.length >= 2 ? frame.seamClaimFx.path : null;
      const showPath = activePath.length >= 2 ? activePath : (claimPath || []);
      syncConduits(showPath, {
        kind: 'active',
        isBridge: activePath.length >= 2 ? activeVeinHits >= 2 : Boolean(frame?.seamClaimFx?.isBridge),
      });
      syncFocusRing(state.focusedVisualIndex, baseRot);
      syncGlintBracket(state.glintCellIndex);
    }

    // 3. Update each 6-sided 3D Quartz Cube (top-atlas slot repaint if dirty + 3D transform!)
    let topAtlasDirty = false;
    const echoIndices = [];
    const onQuartzSet = new Set();
    const recordOnQuartzColor = (col) => { if (col) onQuartzSet.add(String(col).toUpperCase()); };

    for (let i = 0; i < count && i < cubeMeshes.length; i++) {
      const mesh = cubeMeshes[i];
      const cell = spec.cells[i];
      const face = state.faces[i] || 'A';
      const hasVein = veinSet.has(i);
      const pose = rig ? rig.getCubePose(i) : null;
      if (pose?.pocketEcho) echoIndices.push(i);

      let cubeState = 'idle';
      if (isAssay) {
        cubeState = assaySet.has(i) ? 'assay_path_lit' : 'assay_dim';
      } else if (!tumble.active) {
        if (activeVeinHits >= 2 && traceSet.has(i)) cubeState = 'bridge_3x';
        else if (headIdx === i) cubeState = 'active_head';
        else if (traceSet.has(i)) cubeState = 'active_body';
        else if (hasVein) cubeState = 'vein_2x';
      } else if (hasVein) {
        cubeState = 'vein_2x';
      }

      const stepNum = isAssay && assayStepMap.has(i) ? assayStepMap.get(i) : null;
      const isBridgeCube = hasVein && (cubeState === 'bridge_3x' || (isAssay && assayVeinHits >= 2 && assaySet.has(i)));
      const veinLabel = hasVein ? (isBridgeCube ? '◇3x' : (state.gridSize === 5 ? '◇2' : '◇ 2x')) : '';
      const stepLabel = stepNum != null ? String(stepNum) : '';
      const showUnderline = needsOrientationUnderline(face, state.orientationMode);
      const effAngleDeg = effectiveCubeAngle(i, baseRot, state.orientationMode, state.cubeOrientations);
      const rimColor = pose?.rimSignal?.color || '';
      const rimKind = pose?.rimSignal?.kind || '';
      if (rimColor) recordOnQuartzColor(rimColor);

      const slotKey = `${face}|${cubeState}|${isAssay ? 1 : 0}|${showUnderline ? 1 : 0}|${veinLabel}|${stepLabel}|${state.assayPathIsSpecimen ? 1 : 0}|${effAngleDeg}|${rimColor}|${rimKind}`;
      if (topSlotKeys[i] !== slotKey) {
        topSlotKeys[i] = slotKey;
        const col = i % topAtlasSpec.cols;
        const row = Math.floor(i / topAtlasSpec.cols);
        paintQuartzFaceSlot(topAtlasCtx, col * topAtlasSpec.cellPx, row * topAtlasSpec.cellPx, topAtlasSpec.cellPx, {
          face,
          state: cubeState,
          isAssay,
          showUnderline,
          veinLabel,
          stepLabel,
          stepNum,
          stepIsEnd: stepNum != null && assayPath.length > 1 && stepNum === assayPath.length,
          stepIsSpecimen: state.assayPathIsSpecimen,
          badgeCounterDeg: effAngleDeg,
          rimColor,
          rimKind,
          recordColor: recordOnQuartzColor,
        });
        topAtlasDirty = true;
      }

      mesh.material = cubeState === 'assay_dim' ? matsDim : matsActive;

      // Local cube orientation inside trayGroup:
      // - 'random': cube sits at its own physical seeded orientation -cubeOrientations[i], rotating with trayGroup!
      // - 'aligned': cube counter-rotates by +trayAngleRad so letters stay upright facing the player!
      const restLocalAngleDeg = state.orientationMode === 'random'
        ? normalizeOrientationAngle(state.cubeOrientations[i] || 0)
        : normalizeOrientationAngle(-baseRot * 90);

      if (tumble.active && tumble.plan) {
        const tb = evaluateTumbleCube(tumble.plan.cubes[i], tumble.elapsedMs, restLocalAngleDeg);
        mesh.position.set(tb.x, tb.y, tb.z);
        mesh.quaternion.set(tb.qx, tb.qy, tb.qz, tb.qw);
        mesh.scale.set(1, 1, 1);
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
        } else {
          if (headIdx === i) {
            liftY += 0.115;
            tiltX = 0.055; // crisp subtle 3 deg tilt toward player on active head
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

        mesh.position.set(cell.x + ox, spec.restCenterY + liftY, cell.z + oz);
        const localYawRad = state.orientationMode === 'aligned'
          ? trayAngleRad
          : -(restLocalAngleDeg * Math.PI) / 180;
        _tmpEuler.set(tiltX, localYawRad, 0, 'YXZ');
        mesh.quaternion.setFromEuler(_tmpEuler);
        mesh.scale.set(sx, sy, sx);
      }
    }

    if (topAtlasDirty) {
      topAtlasTex.needsUpdate = true;
    }

    stats.lastFrameCubeDraws = count;
    stats.lastFrameGlyphDraws = count;
    stats.lastFrameOnQuartzColors = [...onQuartzSet];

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

  function projectCellRects() {
    trayGroup.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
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
    trayGroup.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    const spec = state.spec;
    const n = spec.gridSize;
    const rot = rig ? rig.getRotation() : state.rotation;
    _ndc.set((localX / viewW) * 2 - 1, -(localY / viewH) * 2 + 1);
    _raycaster.setFromCamera(_ndc, camera);

    // Intersect top-face plane y = cubeTopY in world space, then transform into trayGroup local space
    // (works smoothly even mid-90-degree rotation!).
    _cubePlane.set(UP_AXIS, -spec.cubeTopY);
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
      tumble.elapsedMs += dt;
      if (tumble.elapsedMs >= tumble.durationMs) {
        tumble.elapsedMs = tumble.durationMs;
        tumble.active = false;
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
    const frameDt = clock.clampFrameDt(rawDt);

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

  function requestRender() {
    if (destroyed) return;
    if (clock.isDeterministic()) {
      renderFrame();
      return;
    }
    if (!needsAnimation()) {
      renderFrame();
      return;
    }
    scheduleRaf();
  }

  function startTumble(opts = {}) {
    state.veiled = false;
    const plan = createTumblePlan({
      gridSize: state.gridSize,
      seed: opts.seed !== undefined ? opts.seed : state.seed,
      veinIndices: state.veinIndices,
      ruleset: state.ruleset,
      durationMs: opts.durationMs || TUMBLE_3D_DURATION_MS,
    });
    tumble.plan = plan;
    tumble.durationMs = plan.durationMs;
    tumble.completeFired = false;

    const reduced = (opts.motionProfile || state.motionProfile) === 'reduced' || Boolean(opts.instant);
    if (reduced) {
      tumble.active = false;
      tumble.elapsedMs = plan.durationMs;
      tumble.onComplete = null;
      tumble.completeFired = true;
      renderFrame();
      if (typeof opts.onComplete === 'function') {
        opts.onComplete({ skipped: false, instant: true, landingTimestampsMs: [...plan.landingTimestampsMs] });
      }
      return { durationMs: 0, landingTimestampsMs: [...plan.landingTimestampsMs] };
    }

    tumble.active = true;
    tumble.elapsedMs = 0;
    tumble.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    requestRender();
    return {
      durationMs: plan.durationMs,
      landingTimestampsMs: [...plan.landingTimestampsMs],
    };
  }

  function skipTumble() {
    if (!tumble.active) return false;
    tumble.elapsedMs = tumble.durationMs;
    tumble.active = false;
    const cb = tumble.onComplete;
    tumble.onComplete = null;
    renderFrame();
    if (!tumble.completeFired) {
      tumble.completeFired = true;
      if (cb) cb({ skipped: true, landingTimestampsMs: tumble.plan ? [...tumble.plan.landingTimestampsMs] : [] });
    }
    return true;
  }

  function snapVeilClosed() {
    tumble.active = false;
    tumble.onComplete = null;
    rotAnim.active = false;
    state.veiled = true;
    renderFrame();
  }

  function openFromPause() {
    tumble.active = false;
    state.veiled = false;
    renderFrame();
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
    const w = Math.max(120, Math.round(Number(next.width ?? next.outerPx ?? viewW) || 360));
    const h = Math.max(120, Math.round(Number(next.height ?? next.outerPx ?? viewH) || 360));
    const dpr = getEffectiveDpr(next.dpr ?? viewDpr);
    const gridChanged = (next.gridSize === 4 || next.gridSize === 5) && next.gridSize !== state.gridSize;
    if (gridChanged) state.gridSize = next.gridSize;

    viewW = w;
    viewH = h;
    viewDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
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
      renderFrame();
      return getLayout();
    }

    renderFrame();
    if (resizeTimerId !== null) {
      clock.clearTimeout(resizeTimerId);
    }
    resizeTimerId = clock.setTimeout(() => {
      resizeTimerId = null;
      if (destroyed) return;
      rebuildTopAtlas(true);
      renderFrame();
    }, RENDER_BUDGETS.resizeAtlasDebounceMs);
    return getLayout();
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
    if (typeof next.dailyDateStr === 'string' && next.dailyDateStr !== state.dailyDateStr) {
      state.dailyDateStr = next.dailyDateStr;
      const oldMap = veilTopMat.map;
      veilTopMat.map = buildVeilCoverTex(doc, renderer, state.dailyDateStr);
      veilTopMat.needsUpdate = true;
      oldMap?.dispose();
    }

    if (gridChanged || cubeMeshes.length !== state.gridSize * state.gridSize) {
      rebuildTopAtlas(true);
      rebuildGridGeometry();
    } else {
      repaintSideAtlas(state.orientationMode === 'random');
      syncCubeFaceUvs();
      topSlotKeys.fill('');
    }
    requestRender();
  }

  function setState(next = {}) {
    const prevAssay = state.isAssay;
    if (Array.isArray(next.tracePath)) state.tracePath = [...next.tracePath];
    if (Array.isArray(next.assayPath)) state.assayPath = [...next.assayPath];
    if (typeof next.assayPathIsSpecimen === 'boolean') state.assayPathIsSpecimen = next.assayPathIsSpecimen;
    if (Number.isInteger(next.focusedVisualIndex)) state.focusedVisualIndex = next.focusedVisualIndex;
    if (Number.isInteger(next.glintCellIndex)) state.glintCellIndex = next.glintCellIndex;
    if (Number.isInteger(next.hoverLogicalIndex)) state.hoverLogicalIndex = next.hoverLogicalIndex;
    if (typeof next.highContrast === 'boolean') state.highContrast = next.highContrast;
    if (typeof next.isAssay === 'boolean') state.isAssay = next.isAssay;
    if (typeof next.veiled === 'boolean') state.veiled = next.veiled;
    if (next.motionProfile === 'reduced' || next.motionProfile === 'full') state.motionProfile = next.motionProfile;
    if (next.orientationMode === 'aligned' || next.orientationMode === 'random') {
      if (state.orientationMode !== next.orientationMode) {
        state.orientationMode = next.orientationMode;
        repaintSideAtlas(state.orientationMode === 'random');
        topSlotKeys.fill('');
      }
    }
    if (state.isAssay !== prevAssay) {
      rebuildTopAtlas(false);
    }
    requestRender();
  }

  function setTableArtImage(img) {
    if (destroyed || !img) return;
    const oldMap = tableMat.map;
    tableMat.map = buildCedarTableDiffuse(doc, renderer, img);
    tableMat.needsUpdate = true;
    oldMap?.dispose();
    tableArtLoaded = true;
    requestRender();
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
    const projectedMinCubePx = Number.isFinite(minCubeSize) ? +minCubeSize.toFixed(2) : 52;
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
    const topAtlasBytes = topAtlasSpec.bytes;
    const sideAtlasBytes = SIDE_ATLAS_BYTES;
    const mainBytes = Math.round(viewW * viewDpr) * Math.round(viewH * viewDpr) * 4;
    return {
      renderer: 'webgl3d',
      webglRendererName: probeResult.name || '',
      dpr: viewDpr,
      width: viewW,
      height: viewH,
      drawCalls: ren.calls,
      triangles: ren.triangles,
      gpuTextures: mem.textures,
      gpuGeometries: mem.geometries,
      atlasVramBytes: topAtlasBytes + sideAtlasBytes,
      mainVramBytes: mainBytes,
      totalCanvasVramBytes: topAtlasBytes + sideAtlasBytes + mainBytes,
      topAtlasWidth: topAtlasSpec.width,
      topAtlasHeight: topAtlasSpec.height,
      atlasRebuilds: stats.atlasRebuilds,
      shadowBlurCalls: stats.shadowBlurCalls,
      activeMotes: particles ? particles.getActiveCount() : 0,
      rafTicks: stats.rafTicks,
      rafArmed: rafId !== null,
      renderFrames: stats.renderFrames,
      lastFrameCubeDraws: stats.lastFrameCubeDraws,
      lastFrameGlyphDraws: stats.lastFrameGlyphDraws,
      lastFrameOnQuartzColors: [...stats.lastFrameOnQuartzColors],
      lastSubmitMs: stats.lastSubmitMs,
      lastFrameVeiled: stats.lastFrameVeiled,
      veiled: isCurrentlyVeiled(),
      veilVisible: veilGroup.visible,
      cubesVisible: cubesGroup.visible,
      tumbleActive: tumble.active,
      tumbleElapsedMs: Math.round(tumble.elapsedMs),
      tumbleDurationMs: tumble.durationMs,
      tumbleProgress: tumble.durationMs > 0 ? +(clamp01(tumble.elapsedMs / tumble.durationMs)).toFixed(3) : 1,
      rotation: rig ? rig.getRotation() : state.rotation,
      rotating: rotAnim.active || Boolean(rig && rig.isRotating()),
      gridSize: state.gridSize,
      orientationMode: state.orientationMode,
      tableArtLoaded,
      propsVisible: { ...propsVisibility },
      cameraPitchDeg: camPitchDeg,
      cameraFov: camera.fov,
      cameraDistance: +camDist.toFixed(3),
      watchdog: watchdog.getStats(),
    };
  }

  function destroy(opts = {}) {
    if (destroyed) return;
    destroyed = true;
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
      if (obj.isLight && typeof obj.dispose === 'function') obj.dispose();
    });
    if (cubeBaseGeo) geos.add(cubeBaseGeo);
    collectMat(sideQuartzMat);
    collectMat(sideQuartzDimMat);
    collectMat(topQuartzMat);
    collectMat(topQuartzDimMat);
    collectMat(tableMat);
    collectMat(cedarWallMat);
    collectMat(cedarBevelMat);
    collectMat(cedarDividerMat);
    collectMat(brassMat);
    collectMat(darkIronMat);
    collectMat(floorMat);
    collectMat(veilTopMat);
    collectMat(veilBrassMat);
    collectMat(classicPlateMat);
    collectMat(lastLightRimMat);
    collectMat(moteMat);
    if (typeof moteInst.dispose === 'function') moteInst.dispose();

    scene.environment = null;
    for (const t of texs) t.dispose();
    for (const m of mats) if (typeof m.dispose === 'function') m.dispose();
    for (const g of geos) g.dispose();

    renderer.dispose();
    if (!opts.fromContextLoss) {
      try { renderer.forceContextLoss?.(); } catch {}
    }
    cubeMeshes = [];
    cubeBaseGeo = null;
  }

  // Initial setup & first frame
  rebuildGridGeometry();
  resize({ width: viewW, height: viewH, dpr: viewDpr, gridSize: state.gridSize, immediate: true });

  return {
    ok: true,
    rendererType: 'webgl3d',
    probeResult,
    renderFrame,
    requestRender,
    step,
    resize,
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
    isIdle: () => !tumble.active && !rotAnim.active && (!rig || rig.isIdle()) && (!particles || particles.getActiveCount() === 0),
    isSlow: () => watchdog.isSlow(),
    getLayout,
    getRenderStats,
    destroy,
  };
}

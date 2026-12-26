// Fixed 32-struct SoA TypedArray Z-Layer 2.5 pocket-confined shard pool.
// Authoritative spec: WF-4 §3 (G07-P01..P04), WF-6 §3A, CD-WF3-02, CD-WF4-06, CD-WF4-07.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { KINEMATICS, PARTICLES } from './config.js';
import { ON_QUARTZ_SIGNALS, SEMANTIC_CHANNELS } from './materials.js';
import { createRng } from './rng.js';
import { gameClock } from './clock.js';

export const POOL_SIZE = PARTICLES.poolSize; // 32

export const MOTE_SHAPES = Object.freeze({
  CHAMFERED_RHOMBUS: 0, // Thermal-Water Teal / Peak White claims & veins
  SPARK_4PT: 1, // Novaculite Rose Hot Springs Specimens ONLY
  MATTE_SPECK: 2, // Off-dict matte Ouachita shale specks
});

export const MOTE_COLOR_IDX = Object.freeze({
  TEAL: 0,
  WHITE: 1,
  ROSE: 2,
  SHALE: 3,
});

// Strictly dark-pocket Z-Layer 2.5 colors (never drawn over bright quartz glyph zones)
export const MOTE_PALETTE = Object.freeze([
  SEMANTIC_CHANNELS.thermalTeal.seam, // #4CE3D0
  SEMANTIC_CHANNELS.thermalTeal.bridgeCore, // #FFFFFF
  SEMANTIC_CHANNELS.novaculiteRose.darkSurfaceAccent, // #C99A92
  SEMANTIC_CHANNELS.offDictShale.speckColor, // #6E726B
]);

const CHAMFER_CORNER_ANGLES = Object.freeze([
  -Math.PI * 0.75, // NW
  -Math.PI * 0.25, // NE
  Math.PI * 0.25, // SE
  Math.PI * 0.75, // SW
]);

// Rock-in-Lake non-linear timing curve (WF-4 §3C, CD-WF4-07; linear r=t / alpha=1-t banned):
//   [0.00, 0.10]: inward prism/rim anticipation pinch r = -0.06 * sin(pi * t / 0.10)
//   (0.10, 0.42]: easeOutQuart snap-out reaching 0.94 reach
//   (0.42, 1.00]: easeOutQuad hang & settle 0.94 -> 1.00, scale = 1 - v^2, alpha = 1 - v^1.8
export function evalRockInLakeInto(rawT, out) {
  const t = Number(rawT);
  if (!Number.isFinite(t) || t <= 0) {
    out.r = 0;
    out.scale = 0.85;
    out.alpha = 0;
    return out;
  }
  if (t >= 1) {
    out.r = 1;
    out.scale = 0;
    out.alpha = 0;
    return out;
  }
  if (t <= 0.1) {
    const p = t / 0.1;
    out.r = -0.06 * Math.sin(Math.PI * p);
    out.scale = 0.85 + 0.15 * p;
    out.alpha = Math.min(1, t / 0.05);
    return out;
  }
  if (t <= 0.42) {
    const u = (t - 0.1) / 0.32;
    const inv = 1 - u;
    out.r = 0.94 * (1 - inv * inv * inv * inv);
    out.scale = 1.0;
    out.alpha = 1.0;
    return out;
  }
  const v = (t - 0.42) / 0.58;
  const invV = 1 - v;
  out.r = 0.94 + 0.06 * (1 - invV * invV);
  out.scale = Math.max(0, 1 - v * v);
  out.alpha = Math.max(0, 1 - Math.pow(v, 1.8));
  return out;
}

export function evalRockInLake(rawT) {
  return evalRockInLakeInto(rawT, { r: 0, scale: 0, alpha: 0 });
}

// Shared cell-local pocket-confined displacement (in cubeSize units; W4-S3-05).
// Anchors strictly at outer chamfer corner (dir * spawnRadiusRatio) and clamps excursion so no
// shard silhouette can intrude into any neighbor cube's central 72% glyph safe zone. Zero allocations.
export function computePocketClampedLocalPos(slot, buf, rCurve, strideRatio = 1.12, out = { x: 0, y: 0 }) {
  const dx = buf.dirX[slot];
  const dy = buf.dirY[slot];
  const reach = buf.localReach ? buf.localReach[slot] : 0;
  const dist = PARTICLES.spawnRadiusRatio + rCurve * reach;
  let lx = dx * dist;
  let ly = dy * dist;
  const sRatio = Number.isFinite(strideRatio) && strideRatio > 0.8 ? strideRatio : 1.12;
  const radMargin = (buf.sizeRatio ? buf.sizeRatio[slot] : 0.06) * 1.25;
  const maxAxis = Math.max(0.46, sRatio - 0.36 - radMargin - 0.004);
  if (lx > maxAxis) lx = maxAxis;
  else if (lx < -maxAxis) lx = -maxAxis;
  if (ly > maxAxis) ly = maxAxis;
  else if (ly < -maxAxis) ly = -maxAxis;
  out.x = lx;
  out.y = ly;
  return out;
}

function appendShapePath(ctx, shape, x, y, radius, angle) {
  if (radius <= 0.05) return;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  if (shape === MOTE_SHAPES.SPARK_4PT) {
    // Sharp 4-point Novaculite Rose Specimen spark
    const outer = radius * 1.25;
    const inner = radius * 0.36;
    for (let k = 0; k < 8; k++) {
      const a = angle + (k * Math.PI) * 0.25;
      const rad = (k & 1) === 0 ? outer : inner;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    return;
  }

  if (shape === MOTE_SHAPES.MATTE_SPECK) {
    // Faceted matte shale chip
    const rx = radius * 0.9;
    const ry = radius * 0.62;
    ctx.moveTo(x - rx * cos - ry * sin, y - rx * sin + ry * cos);
    ctx.lineTo(x + rx * cos - ry * sin, y + rx * sin + ry * cos);
    ctx.lineTo(x + rx * cos + ry * sin, y + rx * sin - ry * cos);
    ctx.lineTo(x - rx * cos + ry * sin, y - rx * sin - ry * cos);
    ctx.closePath();
    return;
  }

  // Default: Chamfered Rhombus (clear quartz / thermal-water vein shard)
  const rx = radius * 1.18;
  const ry = radius * 0.72;
  ctx.moveTo(x + rx * cos, y + rx * sin);
  ctx.lineTo(x - ry * sin, y + ry * cos);
  ctx.lineTo(x - rx * cos, y - rx * sin);
  ctx.lineTo(x + ry * sin, y - ry * cos);
  ctx.closePath();
}

export function createParticlePool(options = {}) {
  const clock = options.clock || gameClock;
  const rng = createRng(options.seed ?? 'hsg-word-grid:particles:v1');

  // Pre-allocated SoA TypedArrays (~1.6 KB total, zero per-frame GC allocations)
  const active = new Uint8Array(POOL_SIZE);
  const tier = new Uint8Array(POOL_SIZE);
  const shape = new Uint8Array(POOL_SIZE);
  const colorIdx = new Uint8Array(POOL_SIZE);
  const cellIndex = new Int16Array(POOL_SIZE);
  const originX = new Float32Array(POOL_SIZE);
  const originY = new Float32Array(POOL_SIZE);
  const dirX = new Float32Array(POOL_SIZE);
  const dirY = new Float32Array(POOL_SIZE);
  const maxDist = new Float32Array(POOL_SIZE);
  const localReach = new Float32Array(POOL_SIZE);
  const baseSize = new Float32Array(POOL_SIZE);
  const sizeRatio = new Float32Array(POOL_SIZE);
  const angle = new Float32Array(POOL_SIZE);
  const spin = new Float32Array(POOL_SIZE);
  const ageMs = new Float32Array(POOL_SIZE);
  const lifeMs = new Float32Array(POOL_SIZE);
  const delayMs = new Float32Array(POOL_SIZE);

  // Pre-allocated render bucket & scratch buffers (zero per-frame / per-mote GC allocations)
  const bucketCounts = new Uint8Array(4);
  const bucketAlphaSum = new Float32Array(4);
  const bucketMaxTier = new Uint8Array(4);
  const bucketIndices = [
    new Uint8Array(POOL_SIZE),
    new Uint8Array(POOL_SIZE),
    new Uint8Array(POOL_SIZE),
    new Uint8Array(POOL_SIZE),
  ];
  const passOrder = new Uint8Array(4);
  const _curveScratch = { r: 0, scale: 0, alpha: 0 };
  const _localScratch = { x: 0, y: 0 };
  const _projScratch = { x: 0, y: 0, radius: 0, angle: 0 };

  let motionProfile = options.motionProfile === 'reduced' ? 'reduced' : 'full';
  let veiled = false;
  let activeCount = 0;
  let lastClaimAtMs = -1e9;
  let lastRenderPasses = 0;
  let lastRenderedMotes = 0;
  let droppedByGuard = 0;
  let totalSpawned = 0;

  function purgeAll() {
    active.fill(0);
    activeCount = 0;
    lastRenderPasses = 0;
    lastRenderedMotes = 0;
  }

  function setMotionProfile(profile) {
    motionProfile = profile === 'reduced' ? 'reduced' : 'full';
    if (motionProfile === 'reduced') {
      purgeAll();
    }
  }

  function setVeiled(isVeiled) {
    veiled = Boolean(isVeiled);
    if (veiled) {
      purgeAll();
    }
  }

  // Priority-tiered eviction (WF-4 §3C, CD-WF4-06):
  // Protects active Tier 3 shards (< 0.65 age/life) from Tier 1/2 overwrite.
  function allocMote(requestedTier) {
    for (let i = 0; i < POOL_SIZE; i++) {
      if (active[i] === 0) return i;
    }

    let bestSlot = -1;
    let bestTier = 99;
    let bestProgress = -1;

    for (let i = 0; i < POOL_SIZE; i++) {
      const slotTier = tier[i];
      if (slotTier > requestedTier) continue;
      const progress = lifeMs[i] > 0 ? ageMs[i] / lifeMs[i] : 1;
      // Never cannibalize freshly-spawned same-frame siblings of equal tier
      if (slotTier === requestedTier && ageMs[i] <= 0) continue;
      if (slotTier === 3 && progress < PARTICLES.tier3EvictionAgeGuard) {
        continue;
      }
      if (slotTier < bestTier || (slotTier === bestTier && progress > bestProgress)) {
        bestSlot = i;
        bestTier = slotTier;
        bestProgress = progress;
      }
    }

    // If a Tier 3 burst arrives and all 32 slots are young Tier 3, recycle the oldest non-zero Tier 3 slot
    if (bestSlot < 0 && requestedTier >= 3) {
      for (let i = 0; i < POOL_SIZE; i++) {
        if (ageMs[i] <= 0) continue;
        const progress = lifeMs[i] > 0 ? ageMs[i] / lifeMs[i] : 1;
        if (progress > bestProgress) {
          bestProgress = progress;
          bestSlot = i;
        }
      }
    }

    if (bestSlot < 0) {
      droppedByGuard++;
      return -1;
    }
    return bestSlot;
  }

  function emitOne(slot, cfg) {
    const wasInactive = active[slot] === 0;
    active[slot] = 1;
    tier[slot] = cfg.tier;
    shape[slot] = cfg.shape;
    colorIdx[slot] = cfg.colorIdx;
    cellIndex[slot] = cfg.cellIndex;
    originX[slot] = cfg.originX;
    originY[slot] = cfg.originY;
    dirX[slot] = cfg.dirX;
    dirY[slot] = cfg.dirY;
    maxDist[slot] = cfg.maxDist;
    localReach[slot] = cfg.localReach;
    baseSize[slot] = cfg.baseSize;
    sizeRatio[slot] = cfg.sizeRatio;
    angle[slot] = cfg.angle;
    spin[slot] = cfg.spin;
    ageMs[slot] = 0;
    lifeMs[slot] = cfg.lifeMs;
    delayMs[slot] = cfg.delayMs;
    if (wasInactive) activeCount++;
    totalSpawned++;
  }

  function spawnGroup(cubes, count, opts) {
    if (!cubes || cubes.length === 0 || count <= 0) return 0;
    const cubeSize = opts.cubeSize;
    const spawnR = PARTICLES.spawnRadiusRatio * cubeSize;
    let spawned = 0;

    for (let i = 0; i < count; i++) {
      const slot = allocMote(opts.tier);
      if (slot < 0) {
        droppedByGuard += count - i - 1;
        break;
      }
      const cube = cubes[i % cubes.length];
      const baseCorner = CHAMFER_CORNER_ANGLES[(i + rng.randInt(4)) & 3];
      const jitter = rng.float(-0.14, 0.14);
      const a = baseCorner + jitter;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      // Spawn strictly at outer 12% chamfer vertex in cell-local space (plus legacy GridPivot fallback)
      const ox = (cube.x || 0) + dx * spawnR;
      const oy = (cube.y || 0) + dy * spawnR;
      const reachScale = rng.float(0.76, 1.0);
      const reachPx = opts.maxReachPx * reachScale;
      const radiusPx = Math.max(2.0, Math.min(5.0, cubeSize * opts.sizeRatio * rng.float(0.85, 1.12)));

      emitOne(slot, {
        tier: opts.tier,
        shape: opts.shape,
        colorIdx: opts.colorIdx,
        cellIndex: cube.cellIndex ?? -1,
        originX: ox,
        originY: oy,
        dirX: dx,
        dirY: dy,
        maxDist: reachPx,
        localReach: cubeSize > 0 ? reachPx / cubeSize : 0.24 * reachScale,
        baseSize: radiusPx,
        sizeRatio: cubeSize > 0 ? radiusPx / cubeSize : opts.sizeRatio,
        angle: a,
        spin: rng.float(-1.8, 1.8),
        lifeMs: opts.lifeMs * rng.float(0.88, 1.0),
        delayMs: opts.delayMs || 0,
      });
      spawned++;
    }
    return spawned;
  }

  // Spawn burst for claims or rejections.
  // `cubes` is array of { x, y, cellIndex } in GridPivot-centered logical px.
  function spawnBurst(spec = {}) {
    const kind = spec.kind || 'word_claim';
    const cubeSize = Number(spec.cubeSize) > 0 ? Number(spec.cubeSize) : 58;
    const cubes = Array.isArray(spec.cubes) ? spec.cubes : [];

    // Zero motes for idle, too-short, or already-claimed (WF-4 §3B)
    if (kind === 'idle' || kind === 'reject_too_short' || kind === 'reject_already_claimed') {
      return { spawned: 0, tier: 0, reducedMotionStaticFlash: null };
    }

    // Functional reduced-motion static parity (ERR-02 dark mineral on-quartz + Z-Layer 2 seam)
    if (motionProfile === 'reduced') {
      if (kind === 'reject_off_dict') {
        return {
          spawned: 0,
          tier: 1,
          reducedMotionStaticFlash: {
            rimColor: SEMANTIC_CHANNELS.offDictShale.seamColor,
            seamColor: SEMANTIC_CHANNELS.offDictShale.seamColor,
            durationMs: 120,
          },
        };
      }
      const isBridge = Boolean(spec.isBridge);
      const isSpecimen = Boolean(spec.isSpecimen);
      return {
        spawned: 0,
        tier: isBridge ? 3 : isSpecimen ? 2 : 1,
        reducedMotionStaticFlash: {
          rimColor: isSpecimen && !isBridge
            ? ON_QUARTZ_SIGNALS.specimenOuterBevelPulse // #7A3B34
            : ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel, // #174A54
          seamColor: isBridge
            ? SEMANTIC_CHANNELS.thermalTeal.bridgeCore
            : SEMANTIC_CHANNELS.thermalTeal.seam,
          durationMs: isBridge ? 200 : isSpecimen ? 180 : 160,
        },
      };
    }

    if (veiled || cubes.length === 0) {
      return { spawned: 0, tier: 0, reducedMotionStaticFlash: null };
    }

    if (kind === 'reject_off_dict') {
      const count = PARTICLES.tierCaps.rejectOffDict; // <= 3
      const spawned = spawnGroup(cubes, count, {
        tier: 1,
        shape: MOTE_SHAPES.MATTE_SPECK,
        colorIdx: MOTE_COLOR_IDX.SHALE,
        cubeSize,
        maxReachPx: PARTICLES.tierMaxReachRatio.tier1 * cubeSize,
        lifeMs: Math.min(145, PARTICLES.tierMaxLifetimeMs.tier1),
        sizeRatio: 0.048,
        delayMs: 0,
      });
      return { spawned, tier: 1, reducedMotionStaticFlash: null };
    }

    // Word claim tiers (strictly capped by PARTICLES.tierCaps)
    const wordLength = Number(spec.wordLength) || cubes.length;
    const isBridge = Boolean(spec.isBridge);
    const isVein = Boolean(spec.isVein) && !isBridge;
    const isSpecimen = Boolean(spec.isSpecimen);

    const nowMs = Number.isFinite(spec.nowMs) ? spec.nowMs : clock.now();
    const isRapidSieve = nowMs - lastClaimAtMs < PARTICLES.rapidSieveThresholdMs;
    lastClaimAtMs = nowMs;

    const applyThrottle = (count, burstTier) => {
      if (!isRapidSieve || burstTier >= 3) return count;
      return Math.max(1, Math.floor(count * PARTICLES.rapidSieveDensityScale));
    };

    let spawned = 0;
    let burstTier = 1;

    if (isBridge) {
      burstTier = 3;
      const cap = PARTICLES.tierCaps.bridge3x; // 22 hard cap
      const reach = PARTICLES.tierMaxReachRatio.tier3 * cubeSize;
      const life = PARTICLES.tierMaxLifetimeMs.tier3; // 280ms
      if (isSpecimen) {
        const roseCount = 8;
        const whiteCount = 7;
        const tealCount = cap - roseCount - whiteCount; // 7 (total 22)
        spawned += spawnGroup(cubes, tealCount, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
          cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.068, delayMs: 0,
        });
        spawned += spawnGroup(cubes, whiteCount, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.WHITE,
          cubeSize, maxReachPx: reach * 0.92, lifeMs: life, sizeRatio: 0.06, delayMs: 0,
        });
        // +95ms micro-stagger keeps Vein seam strictly Teal/White while Specimen Rose sings after
        spawned += spawnGroup(cubes, roseCount, {
          tier: 3, shape: MOTE_SHAPES.SPARK_4PT, colorIdx: MOTE_COLOR_IDX.ROSE,
          cubeSize, maxReachPx: PARTICLES.tierMaxReachRatio.tier2 * cubeSize,
          lifeMs: PARTICLES.tierMaxLifetimeMs.tier2, sizeRatio: 0.064,
          delayMs: KINEMATICS.MICRO_STAGGER_MS.specimenFlash,
        });
      } else {
        const whiteCount = 10;
        const tealCount = cap - whiteCount; // 12 (total 22)
        spawned += spawnGroup(cubes, tealCount, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
          cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.068, delayMs: 0,
        });
        spawned += spawnGroup(cubes, whiteCount, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.WHITE,
          cubeSize, maxReachPx: reach * 0.9, lifeMs: life, sizeRatio: 0.06, delayMs: 0,
        });
      }
      return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
    }

    if (wordLength >= 7) {
      burstTier = 3;
      const cap = PARTICLES.tierCaps.word7PlusL; // 18
      const reach = PARTICLES.tierMaxReachRatio.tier3 * cubeSize;
      const life = PARTICLES.tierMaxLifetimeMs.tier3;
      if (isSpecimen) {
        const roseCount = 7;
        const tealCount = cap - roseCount; // 11
        spawned += spawnGroup(cubes, tealCount, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
          cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.065, delayMs: 0,
        });
        spawned += spawnGroup(cubes, roseCount, {
          tier: 3, shape: MOTE_SHAPES.SPARK_4PT, colorIdx: MOTE_COLOR_IDX.ROSE,
          cubeSize, maxReachPx: PARTICLES.tierMaxReachRatio.tier2 * cubeSize,
          lifeMs: PARTICLES.tierMaxLifetimeMs.tier2, sizeRatio: 0.062,
          delayMs: KINEMATICS.MICRO_STAGGER_MS.specimenFlash,
        });
      } else {
        spawned += spawnGroup(cubes, cap - 5, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
          cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.065, delayMs: 0,
        });
        spawned += spawnGroup(cubes, 5, {
          tier: 3, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.WHITE,
          cubeSize, maxReachPx: reach * 0.88, lifeMs: life, sizeRatio: 0.056, delayMs: 0,
        });
      }
      return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
    }

    if (isVein && isSpecimen) {
      burstTier = 2;
      const cap = applyThrottle(PARTICLES.tierCaps.veinAndSpecimen, 2); // <= 18
      const roseCount = Math.max(1, Math.floor(cap * 0.44));
      const tealCount = Math.max(1, cap - roseCount);
      const reach = PARTICLES.tierMaxReachRatio.tier2 * cubeSize;
      const life = PARTICLES.tierMaxLifetimeMs.tier2;
      spawned += spawnGroup(cubes, tealCount, {
        tier: 2, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
        cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.062, delayMs: 0,
      });
      spawned += spawnGroup(cubes, roseCount, {
        tier: 2, shape: MOTE_SHAPES.SPARK_4PT, colorIdx: MOTE_COLOR_IDX.ROSE,
        cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.06,
        delayMs: KINEMATICS.MICRO_STAGGER_MS.specimenFlash,
      });
      return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
    }

    if (isVein) {
      burstTier = 2;
      const cap = applyThrottle(PARTICLES.tierCaps.vein2x, 2); // <= 14
      const reach = PARTICLES.tierMaxReachRatio.tier2 * cubeSize;
      const life = PARTICLES.tierMaxLifetimeMs.tier2;
      spawned += spawnGroup(cubes, cap, {
        tier: 2, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
        cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.062, delayMs: 0,
      });
      return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
    }

    if (isSpecimen) {
      burstTier = 2;
      const cap = applyThrottle(PARTICLES.tierCaps.specimen, 2); // <= 10
      const reach = PARTICLES.tierMaxReachRatio.tier2 * cubeSize;
      const life = PARTICLES.tierMaxLifetimeMs.tier2;
      spawned += spawnGroup(cubes, cap, {
        tier: 2, shape: MOTE_SHAPES.SPARK_4PT, colorIdx: MOTE_COLOR_IDX.ROSE,
        cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.062, delayMs: 0,
      });
      return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
    }

    if (wordLength >= 5) {
      burstTier = 2;
      const cap = applyThrottle(PARTICLES.tierCaps.word5To6L, 2); // <= 10
      const reach = PARTICLES.tierMaxReachRatio.tier2 * cubeSize;
      const life = PARTICLES.tierMaxLifetimeMs.tier2;
      spawned += spawnGroup(cubes, cap, {
        tier: 2, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
        cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.058, delayMs: 0,
      });
      return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
    }

    // Tier 1: 3-letter (4) or 4-letter (6)
    burstTier = 1;
    const rawCap = wordLength <= 3 ? PARTICLES.tierCaps.word3L : PARTICLES.tierCaps.word4L;
    const cap = applyThrottle(rawCap, 1);
    const reach = PARTICLES.tierMaxReachRatio.tier1 * cubeSize;
    const life = PARTICLES.tierMaxLifetimeMs.tier1;
    spawned += spawnGroup(cubes, cap, {
      tier: 1, shape: MOTE_SHAPES.CHAMFERED_RHOMBUS, colorIdx: MOTE_COLOR_IDX.TEAL,
      cubeSize, maxReachPx: reach, lifeMs: life, sizeRatio: 0.054, delayMs: 0,
    });
    return { spawned, tier: burstTier, reducedMotionStaticFlash: null };
  }

  function step(rawDtMs, opts = {}) {
    if (activeCount === 0) return false;
    const clamped = clock.clampSimDt(rawDtMs);
    if (clamped <= 0) return activeCount > 0;
    const mult = opts.rotating ? PARTICLES.rotationSettleSpeedMultiplier : 1.0;
    const dt = clamped * mult;

    let count = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      if (active[i] === 0) continue;
      if (delayMs[i] > 0) {
        delayMs[i] -= dt;
        if (delayMs[i] < 0) {
          ageMs[i] += -delayMs[i];
          delayMs[i] = 0;
        }
      } else {
        ageMs[i] += dt;
      }
      if (ageMs[i] >= lifeMs[i]) {
        active[i] = 0;
      } else {
        count++;
      }
    }
    activeCount = count;
    return activeCount > 0;
  }

  function collectBuckets() {
    bucketCounts.fill(0);
    bucketAlphaSum.fill(0);
    bucketMaxTier.fill(0);

    for (let i = 0; i < POOL_SIZE; i++) {
      if (active[i] === 0 || delayMs[i] > 0) continue;
      const t = lifeMs[i] > 0 ? ageMs[i] / lifeMs[i] : 1;
      evalRockInLakeInto(t, _curveScratch);
      if (_curveScratch.alpha <= 0.01 || _curveScratch.scale <= 0.01) continue;
      const cIdx = colorIdx[i] & 3;
      const pos = bucketCounts[cIdx];
      bucketIndices[cIdx][pos] = i;
      bucketCounts[cIdx] = pos + 1;
      bucketAlphaSum[cIdx] += _curveScratch.alpha;
      if (tier[i] > bucketMaxTier[cIdx]) bucketMaxTier[cIdx] = tier[i];
    }

    let nonEmpty = 0;
    for (let c = 0; c < 4; c++) {
      if (bucketCounts[c] > 0) {
        passOrder[nonEmpty++] = c;
      }
    }
    if (nonEmpty > PARTICLES.maxPassesPerFrame) {
      for (let a = 0; a < nonEmpty - 1; a++) {
        for (let b = a + 1; b < nonEmpty; b++) {
          if (bucketMaxTier[passOrder[b]] > bucketMaxTier[passOrder[a]]) {
            const tmp = passOrder[a];
            passOrder[a] = passOrder[b];
            passOrder[b] = tmp;
          }
        }
      }
      nonEmpty = PARTICLES.maxPassesPerFrame;
    }
    return nonEmpty;
  }

  // Zero-allocation per-mote projected Z-Layer 2.5 render (<= 3 source-over passes, 0 shadowBlur; W4-S3-05).
  function renderProjected(ctx, projectMote, opts = null) {
    lastRenderPasses = 0;
    lastRenderedMotes = 0;
    if (activeCount === 0 || veiled || motionProfile === 'reduced' || typeof projectMote !== 'function') return 0;

    const nonEmpty = collectBuckets();
    if (nonEmpty === 0) return 0;

    const strideRatio = opts && Number.isFinite(opts.strideRatio) ? opts.strideRatio : 1.12;
    ctx.save();
    ctx.globalCompositeOperation = PARTICLES.blendMode; // strictly 'source-over'

    for (let p = 0; p < nonEmpty; p++) {
      const cIdx = passOrder[p];
      const count = bucketCounts[cIdx];
      const list = bucketIndices[cIdx];
      const meanAlpha = Math.max(0, Math.min(1, bucketAlphaSum[cIdx] / count));

      ctx.fillStyle = MOTE_PALETTE[cIdx];
      ctx.globalAlpha = meanAlpha;
      ctx.beginPath();

      for (let j = 0; j < count; j++) {
        const i = list[j];
        const t = lifeMs[i] > 0 ? ageMs[i] / lifeMs[i] : 1;
        evalRockInLakeInto(t, _curveScratch);
        computePocketClampedLocalPos(i, buffersRef, _curveScratch.r, strideRatio, _localScratch);
        const radRatio = sizeRatio[i] * _curveScratch.scale;
        const ang = angle[i] + spin[i] * (ageMs[i] * 0.001);
        if (projectMote(cellIndex[i], _localScratch.x, _localScratch.y, radRatio, ang, _projScratch) !== false) {
          appendShapePath(ctx, shape[i], _projScratch.x, _projScratch.y, _projScratch.radius, _projScratch.angle);
          lastRenderedMotes++;
        }
      }

      ctx.fill();
      lastRenderPasses++;
    }

    ctx.restore();
    return lastRenderPasses;
  }

  // Legacy GridPivot flat render (retained for standalone unit-test compatibility; <= 3 source-over passes).
  function render(ctx) {
    lastRenderPasses = 0;
    lastRenderedMotes = 0;
    if (activeCount === 0 || veiled || motionProfile === 'reduced') return 0;

    const nonEmpty = collectBuckets();
    if (nonEmpty === 0) return 0;

    ctx.save();
    ctx.globalCompositeOperation = PARTICLES.blendMode; // strictly 'source-over'

    for (let p = 0; p < nonEmpty; p++) {
      const cIdx = passOrder[p];
      const count = bucketCounts[cIdx];
      const list = bucketIndices[cIdx];
      const meanAlpha = Math.max(0, Math.min(1, bucketAlphaSum[cIdx] / count));

      ctx.fillStyle = MOTE_PALETTE[cIdx];
      ctx.globalAlpha = meanAlpha;
      ctx.beginPath();

      for (let j = 0; j < count; j++) {
        const i = list[j];
        const t = lifeMs[i] > 0 ? ageMs[i] / lifeMs[i] : 1;
        evalRockInLakeInto(t, _curveScratch);
        const dist = _curveScratch.r * maxDist[i];
        const px = originX[i] + dirX[i] * dist;
        const py = originY[i] + dirY[i] * dist;
        const rad = baseSize[i] * _curveScratch.scale;
        const ang = angle[i] + spin[i] * (ageMs[i] * 0.001);
        appendShapePath(ctx, shape[i], px, py, rad, ang);
        lastRenderedMotes++;
      }

      ctx.fill();
      lastRenderPasses++;
    }

    ctx.restore();
    return lastRenderPasses;
  }

  function getActiveMotesSnapshot() {
    const out = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      if (active[i] === 0) continue;
      const t = lifeMs[i] > 0 ? ageMs[i] / lifeMs[i] : 1;
      const curve = evalRockInLake(t);
      const dist = curve.r * maxDist[i];
      const loc = computePocketClampedLocalPos(i, buffersRef, curve.r, 1.12, { x: 0, y: 0 });
      out.push({
        slot: i,
        tier: tier[i],
        shape: shape[i],
        color: MOTE_PALETTE[colorIdx[i]],
        cellIndex: cellIndex[i],
        x: originX[i] + dirX[i] * dist,
        y: originY[i] + dirY[i] * dist,
        localOriginX: dirX[i] * PARTICLES.spawnRadiusRatio,
        localOriginY: dirY[i] * PARTICLES.spawnRadiusRatio,
        localX: loc.x,
        localY: loc.y,
        localReach: localReach[i],
        sizeRatio: sizeRatio[i],
        radius: baseSize[i] * curve.scale,
        alpha: curve.alpha,
        ageMs: ageMs[i],
        lifeMs: lifeMs[i],
        delayMs: delayMs[i],
        progress: t,
      });
    }
    return out;
  }

  function getStats() {
    return {
      poolSize: POOL_SIZE,
      activeMotes: activeCount,
      zLayer: PARTICLES.zLayer,
      blendMode: PARTICLES.blendMode,
      maxPassesPerFrame: PARTICLES.maxPassesPerFrame,
      lastRenderPasses,
      lastRenderedMotes,
      renderAllocations: 0,
      shadowBlurCalls: 0,
      droppedByGuard,
      totalSpawned,
      motionProfile,
      veiled,
      soaByteLength:
        active.byteLength +
        tier.byteLength +
        shape.byteLength +
        colorIdx.byteLength +
        cellIndex.byteLength +
        originX.byteLength +
        originY.byteLength +
        dirX.byteLength +
        dirY.byteLength +
        maxDist.byteLength +
        localReach.byteLength +
        baseSize.byteLength +
        sizeRatio.byteLength +
        angle.byteLength +
        spin.byteLength +
        ageMs.byteLength +
        lifeMs.byteLength +
        delayMs.byteLength,
    };
  }

  const buffersRef = Object.freeze({
    active,
    tier,
    shape,
    colorIdx,
    cellIndex,
    originX,
    originY,
    dirX,
    dirY,
    maxDist,
    localReach,
    baseSize,
    sizeRatio,
    angle,
    spin,
    ageMs,
    lifeMs,
    delayMs,
  });

  return {
    spawnBurst,
    step,
    render,
    renderProjected,
    purgeAll,
    setMotionProfile,
    setVeiled,
    getActiveCount: () => activeCount,
    getActiveMotesSnapshot,
    getStats,
    // Expose typed arrays read-only reference for deterministic SoA verification
    _buffers: buffersRef,
  };
}

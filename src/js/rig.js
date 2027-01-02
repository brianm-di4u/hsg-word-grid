// Mohs-7 Mineral Kinematics Rig & Four-Layer Interruptible "Sluice-Lock" Animation FSM.
// Authoritative spec: WF-3 §5A, WF-4 §1-§2, WF-6 ERR-01/ERR-02/ERR-06/ERR-08,
// CD-WF2-06, CD-WF4-01..07, CD-WF5-10, CD-WF6-01.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import {
  KINEMATICS,
  MICRO_ANATOMY,
  RIVALS,
  computeBeat1BStrideMs,
} from './config.js';
import {
  LIGHTING,
  ON_QUARTZ_SIGNALS,
  SEMANTIC_CHANNELS,
  rotationScale,
} from './materials.js';
import { normalizeRotation } from './board.js';
import { gameClock } from './clock.js';

// L2 Tray Kinematics FSM states (NO VEIL_SLIDING_CLOSED state — CD-WF4-05 0ms Pause snap)
export const L2_STATES = Object.freeze({
  VEILED_CLOSED: 'VEILED_CLOSED',
  VEIL_OPENING_AND_TUMBLING: 'VEIL_OPENING_AND_TUMBLING',
  RESTING_ALIGNED: 'RESTING_ALIGNED',
  ROTATING_CW: 'ROTATING_CW',
  ROTATING_CCW: 'ROTATING_CCW',
});

export const RENDER_MODES = Object.freeze({
  ACTIVE: 'active',
  ASSAY_REVIEW: 'assay_review',
  VEILED: 'veiled',
  PURE_CLASSIC: 'pure_classic',
});

export const ANIM_SEQUENCES = Object.freeze({
  VEIL_OPEN_AND_TUMBLE: 'VEIL_OPEN_AND_TUMBLE',
  VEIL_PAUSE_CLOSE: 'VEIL_PAUSE_CLOSE',
  CUBE_TRACE_SELECT: 'CUBE_TRACE_SELECT',
  CUBE_BACKTRACK_PEEL: 'CUBE_BACKTRACK_PEEL',
  WORD_CLAIM_CONFIRM: 'WORD_CLAIM_CONFIRM',
  REJECTION_MICRO_POSES: 'REJECTION_MICRO_POSES',
  TRAY_ROTATE_90: 'TRAY_ROTATE_90',
  LAST_LIGHT_ENTRY_GLINT: 'LAST_LIGHT_ENTRY_GLINT',
  RIVAL_PIP_CLAIM_PULSE: 'RIVAL_PIP_CLAIM_PULSE',
  ASSAY_SHOWDOWN_AND_CARD_FLIP: 'ASSAY_SHOWDOWN_AND_CARD_FLIP',
  ASSAY_PATH_CASCADE: 'ASSAY_PATH_CASCADE',
});

// ── Non-Linear Mineral Easing Curves (CD-WF4-01: zero linear outside reduced motion) ──
function clamp01(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

export function easeInQuad(t) {
  const u = clamp01(t);
  return u * u;
}

export function easeOutQuad(t) {
  const u = clamp01(t);
  return 1 - (1 - u) * (1 - u);
}

export function easeOutCubic(t) {
  const u = clamp01(t);
  const inv = 1 - u;
  return 1 - inv * inv * inv;
}

export function easeOutQuart(t) {
  const u = clamp01(t);
  const inv = 1 - u;
  return 1 - inv * inv * inv * inv;
}

// Exact cubic-bezier(x1, y1, x2, y2) solver for TRAY_ROTATE_90: cubic-bezier(0.22, 1.0, 0.36, 1.0)
function sampleBezier(a, b, t) {
  return ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
}

function sampleBezierSlope(a, b, t) {
  return 3 * (1 - 3 * b + 3 * a) * t * t + 2 * (3 * b - 6 * a) * t + 3 * a;
}

export function cubicBezier(x1, y1, x2, y2, rawX) {
  const x = clamp01(rawX);
  if (x === 0 || x === 1) return x;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleBezier(x1, x2, t) - x;
    if (Math.abs(err) < 1e-6) break;
    const slope = sampleBezierSlope(x1, x2, t);
    if (Math.abs(slope) < 1e-6) break;
    t = clamp01(t - err / slope);
  }
  return sampleBezier(y1, y2, t);
}

export function easeSluiceRotate(t) {
  return cubicBezier(0.22, 1.0, 0.36, 1.0, t);
}

export const EASING = Object.freeze({
  easeInQuad,
  easeOutQuad,
  easeOutCubic,
  easeOutQuart,
  cubicBezier,
  easeSluiceRotate,
});

// RC-04: CornerRig mid-spin alpha dips to 0.65 across [15 deg, 75 deg]
export function computeRotationCornerAlpha(thetaRad) {
  const deg = (Math.abs(thetaRad) * 180) / Math.PI;
  const minDeg = MICRO_ANATOMY.cornerRigMidSpinMinDeg; // 15
  const maxDeg = MICRO_ANATOMY.cornerRigMidSpinMaxDeg; // 75
  const dipAlpha = MICRO_ANATOMY.cornerRigMidSpinAlpha; // 0.65
  if (deg <= 0.01 || deg >= 89.99) return 1.0;
  if (deg >= minDeg && deg <= maxDeg) return dipAlpha;
  if (deg < minDeg) {
    const k = deg / minDeg;
    return 1.0 - (1.0 - dipAlpha) * easeOutQuad(k);
  }
  const k = (deg - maxDeg) / (90 - maxDeg);
  return dipAlpha + (1.0 - dipAlpha) * easeInQuad(k);
}

// Inverse GridPivot coordinate mapping for zero-drop hit-testing during 160ms rotation (CD-WF4-04)
export function inverseGridPivotPoint(px, py, pivotX, pivotY, thetaRad = 0, scale = null) {
  const s = scale != null && scale > 0 ? scale : rotationScale(thetaRad);
  const dx = (px - pivotX) / s;
  const dy = (py - pivotY) / s;
  const cos = Math.cos(-thetaRad);
  const sin = Math.sin(-thetaRad);
  return {
    x: pivotX + dx * cos - dy * sin,
    y: pivotY + dx * sin + dy * cos,
  };
}

// ZDI-06 Original-Shen Rival HUD Pip Motion (strictly <= 1.5px inside 44x44px)
export function computeRivalPipPose(rivalId, elapsedMs, motionProfile = 'full') {
  const profile = RIVALS[rivalId] || RIVALS.boone;
  if (motionProfile === 'reduced') {
    const dur = 180;
    const active = elapsedMs >= 0 && elapsedMs < dur;
    const u = active ? clamp01(elapsedMs / dur) : 1;
    return {
      rivalId: profile.id,
      active,
      durationMs: dur,
      offsetX: 0,
      offsetY: 0,
      scale: 1.0,
      borderGlow: active ? 1 - u * 0.5 : 0,
    };
  }

  const dur = profile.pipPulseMs || 180;
  const active = elapsedMs >= 0 && elapsedMs < dur;
  if (!active) {
    return {
      rivalId: profile.id,
      active: false,
      durationMs: dur,
      offsetX: 0,
      offsetY: 0,
      scale: 1.0,
      borderGlow: 0,
    };
  }
  const u = clamp01(elapsedMs / dur);

  if (profile.id === 'boone') {
    // 180ms jaunty -1.5px Y easeOutQuad bob + warm border glint
    const env = u < 0.4 ? easeOutQuad(u / 0.4) : 1 - easeOutQuad((u - 0.4) / 0.6);
    return {
      rivalId: 'boone',
      active: true,
      durationMs: dur,
      offsetX: 0,
      offsetY: -1.5 * env,
      scale: 1.0,
      borderGlow: env,
    };
  }
  if (profile.id === 'holloway') {
    // 120ms brisk 1.00 -> 1.04 -> 1.00 double-tick pulse
    const tick = u < 0.5 ? Math.sin(Math.PI * (u / 0.5)) : 0.75 * Math.sin(Math.PI * ((u - 0.5) / 0.5));
    return {
      rivalId: 'holloway',
      active: true,
      durationMs: dur,
      offsetX: 0,
      offsetY: 0,
      scale: 1.0 + 0.04 * tick,
      borderGlow: tick,
    };
  }
  if (profile.id === 'vance') {
    // 100ms 0px-translation clinical border snap flash
    return {
      rivalId: 'vance',
      active: true,
      durationMs: dur,
      offsetX: 0,
      offsetY: 0,
      scale: 1.0,
      borderGlow: 1 - easeOutQuad(u),
    };
  }
  // Mercer: 200ms weighted +1.0px Y downward stamp settle + matte-brass rim glow
  const stamp = u < 0.3 ? easeInQuad(u / 0.3) : 1 - easeOutCubic((u - 0.3) / 0.7);
  return {
    rivalId: 'mercer',
    active: true,
    durationMs: dur,
    offsetX: 0,
    offsetY: 1.0 * stamp,
    scale: 1.0,
    borderGlow: stamp,
  };
}

// Compute Mohs-7 gravity tumble curve for a single cube (2 damped micro-chatters, <= 3% bevel compression)
function evalCubeTumble(localElapsedMs) {
  const dropDur = 54; // initial gravity descent
  const compDur = KINEMATICS.bevelCompressionDurationMs; // 33ms (2 frames)
  const hop1Dur = 36; // 0.9px first micro-chatter (~30%)
  const hop2Dur = 20; // 0.2px second damped settle
  const totalDur = dropDur + hop1Dur + hop2Dur;

  if (localElapsedMs <= 0) {
    return {
      zLift: 3.0,
      bevelScaleX: 1.0,
      bevelScaleY: 1.0,
      settled: false,
      landed: false,
    };
  }
  if (localElapsedMs >= totalDur) {
    return {
      zLift: 0,
      bevelScaleX: 1.0,
      bevelScaleY: 1.0,
      settled: true,
      landed: true,
    };
  }

  let zLift = 0;
  if (localElapsedMs < dropDur) {
    const u = localElapsedMs / dropDur;
    zLift = 3.0 * (1 - easeInQuad(u));
  } else if (localElapsedMs < dropDur + hop1Dur) {
    const u = (localElapsedMs - dropDur) / hop1Dur;
    zLift = u < 0.5
      ? 0.9 * easeOutQuad(u * 2)
      : 0.9 * (1 - easeInQuad((u - 0.5) * 2));
  } else {
    const u = (localElapsedMs - dropDur - hop1Dur) / hop2Dur;
    zLift = u < 0.5
      ? 0.2 * easeOutQuad(u * 2)
      : 0.2 * (1 - easeInQuad((u - 0.5) * 2));
  }

  let bevelScaleX = 1.0;
  let bevelScaleY = 1.0;
  if (localElapsedMs >= dropDur && localElapsedMs < dropDur + compDur) {
    const cu = (localElapsedMs - dropDur) / compDur;
    const k = Math.sin(Math.PI * cu);
    bevelScaleX = 1 + (KINEMATICS.bevelCompressionSx - 1) * k; // <= 1.030
    bevelScaleY = 1 + (KINEMATICS.bevelCompressionSy - 1) * k; // >= 0.971
  }

  return {
    zLift,
    bevelScaleX,
    bevelScaleY,
    settled: false,
    landed: localElapsedMs >= dropDur,
  };
}

// RC-01 strict excursion clamp during active play (<= 1.5px/side on 5x5, <= 2.2px/side on 4x4)
export function enforceRc01Pose(pose, gridSize, cubeSize) {
  const maxEx = gridSize === 5 ? KINEMATICS.rc01MaxExcursionPx5x5 : KINEMATICS.rc01MaxExcursionPx4x4;
  const halfS = Math.max(1, cubeSize) * 0.5;

  // Enforce 0% glyph distortion unconditionally (CD-WF4-01, RC-05)
  pose.glyphScaleX = 1.0;
  pose.glyphScaleY = 1.0;

  // Clamp lateral/vertical offsets + zLift so total translation stays <= maxEx
  if (pose.offsetX > maxEx) pose.offsetX = maxEx;
  if (pose.offsetX < -maxEx) pose.offsetX = -maxEx;
  if (pose.offsetY > maxEx) pose.offsetY = maxEx;
  if (pose.offsetY < -maxEx) pose.offsetY = -maxEx;
  if (pose.zLift > 0 && Math.abs(pose.offsetY) + pose.zLift > maxEx) {
    pose.zLift = Math.max(0, maxEx - Math.abs(pose.offsetY));
  }

  // Clamp combined translation + half-scale bevel expansion <= maxEx per side
  const remX = Math.max(0, maxEx - Math.abs(pose.offsetX));
  const maxScaleX = 1 + remX / halfS;
  if (pose.bevelScaleX > maxScaleX) pose.bevelScaleX = maxScaleX;

  const remY = Math.max(0, maxEx - Math.abs(pose.offsetY) - Math.max(0, pose.zLift));
  const maxScaleY = 1 + remY / halfS;
  if (pose.bevelScaleY > maxScaleY) pose.bevelScaleY = maxScaleY;

  return pose;
}

// Shared single-owner route overlay selector consumed by both 2.5D Canvas and 3D WebGL (W4-S3-03 / W4-S2-10 / W6-S5-08).
// Guarantees strictly one visible route owner per frame and 0 route edges on a 1-letter active head.
export function resolveActiveRouteOverlay(params = {}) {
  const {
    veiled = false,
    tumbleActive = false,
    isAssay = false,
    activePath = [],
    activeVeinHits = 0,
    assayPath = [],
    assayVeinHits = 0,
    assayIsSpecimen = false,
    seamClaimFx = null,
    seamRejectionFx = null,
    ghostTraceActive = false,
    ghostTracePath = [],
    traceGeneration = 0,
  } = params || {};

  const gen = Number.isInteger(traceGeneration) ? traceGeneration : 0;
  if (veiled || tumbleActive) {
    return {
      kind: 'none',
      path: [],
      segmentCount: 0,
      headIdx: -1,
      isBridge: false,
      isSpecimen: false,
      alpha: 0,
      echoIndices: [],
      generation: gen,
    };
  }

  if (isAssay) {
    const aPath = Array.isArray(assayPath) ? assayPath : [];
    const segs = aPath.length >= 2 ? aPath.length - 1 : 0;
    return {
      kind: segs > 0 ? 'assay' : 'none',
      path: segs > 0 ? [...aPath] : [],
      segmentCount: segs,
      headIdx: -1,
      isBridge: segs > 0 && assayVeinHits >= 2,
      isSpecimen: segs > 0 && Boolean(assayIsSpecimen),
      alpha: segs > 0 ? 1 : 0,
      echoIndices: [],
      generation: gen,
    };
  }

  const live = Array.isArray(activePath) ? activePath : [];
  if (live.length >= 2) {
    return {
      kind: 'active',
      path: [...live],
      segmentCount: live.length - 1,
      headIdx: live[live.length - 1],
      isBridge: activeVeinHits >= 2,
      isSpecimen: false,
      alpha: 1,
      echoIndices: [],
      generation: gen,
    };
  }
  if (live.length === 1) {
    return {
      kind: 'active_head_only',
      path: [live[0]],
      segmentCount: 0,
      headIdx: live[0],
      isBridge: false,
      isSpecimen: false,
      alpha: 1,
      echoIndices: [],
      generation: gen,
    };
  }

  if (seamRejectionFx && Array.isArray(seamRejectionFx.path) && seamRejectionFx.path.length > 0) {
    const rPath = seamRejectionFx.path;
    const fxGen = Number.isInteger(seamRejectionFx.generation) ? seamRejectionFx.generation : gen;
    const alpha = Math.max(0, 1 - (Number(seamRejectionFx.elapsedMs) || 0) / Math.max(1, Number(seamRejectionFx.durationMs) || 1));
    if (seamRejectionFx.kind === 'not_in_dict' && rPath.length >= 2) {
      return {
        kind: 'reject_not_in_dict',
        path: [...rPath],
        segmentCount: rPath.length - 1,
        headIdx: -1,
        isBridge: false,
        isSpecimen: false,
        alpha,
        echoIndices: [],
        generation: fxGen,
      };
    }
    if (seamRejectionFx.kind === 'already_claimed') {
      return {
        kind: 'reject_already_claimed',
        path: [],
        segmentCount: 0,
        headIdx: -1,
        isBridge: false,
        isSpecimen: false,
        alpha,
        echoIndices: [...rPath],
        generation: fxGen,
      };
    }
  }

  if (seamClaimFx && Array.isArray(seamClaimFx.path) && seamClaimFx.path.length >= 2) {
    const fxGen = Number.isInteger(seamClaimFx.generation) ? seamClaimFx.generation : gen;
    const alpha = Math.max(0, 1 - (Number(seamClaimFx.elapsedMs) || 0) / Math.max(1, Number(seamClaimFx.durationMs) || 1));
    return {
      kind: 'claim',
      path: [...seamClaimFx.path],
      segmentCount: seamClaimFx.path.length - 1,
      headIdx: -1,
      isBridge: Boolean(seamClaimFx.isBridge),
      isSpecimen: Boolean(seamClaimFx.isSpecimen),
      alpha,
      echoIndices: [],
      generation: fxGen,
    };
  }

  if (ghostTraceActive && Array.isArray(ghostTracePath) && ghostTracePath.length >= 2) {
    return {
      kind: 'ghost',
      path: [...ghostTracePath],
      segmentCount: ghostTracePath.length - 1,
      headIdx: -1,
      isBridge: false,
      isSpecimen: false,
      alpha: 0.55,
      echoIndices: [],
      generation: gen,
    };
  }

  return {
    kind: 'none',
    path: [],
    segmentCount: 0,
    headIdx: -1,
    isBridge: false,
    isSpecimen: false,
    alpha: 0,
    echoIndices: [],
    generation: gen,
  };
}

/**
 * Single-source vein-gleam intensity for one physical cell (W4-P-N05).
 * Shared identically by WebGL (board3d.js) and Canvas 2.5D (render.js).
 * Returns 0 when ineligible (Classic, Assay, tumbling, non-vein, reduced, used vein, or finished),
 * and sin(pi * u) in (0, 1] during the active one-shot gleam (Frame-1 240ms or Last-Light 450ms).
 */
export function resolveCellVeinGleamIntensity({
  ruleset = 'quartz',
  hasVein = false,
  isAssay = false,
  tumbleActive = false,
  veinGleamProgress = -1,
} = {}) {
  if (ruleset === 'classic' || !hasVein || isAssay || tumbleActive) return 0;
  if (!Number.isFinite(veinGleamProgress) || veinGleamProgress < 0 || veinGleamProgress >= 1) return 0;
  const g = Math.sin(veinGleamProgress * Math.PI);
  return g > 1e-4 ? g : 0;
}

export function createTrayRig(options = {}) {
  const clock = options.clock || gameClock;
  let particles = options.particles || null;
  const onRivalPipPose = typeof options.onRivalPipPose === 'function' ? options.onRivalPipPose : null;

  let gridSize = options.gridSize === 5 ? 5 : 4;
  let cubeSize = Number(options.cubeSize) > 0 ? Number(options.cubeSize) : 58;
  let ruleset = options.ruleset === 'classic' ? 'classic' : 'quartz';
  let veinIndices = Array.isArray(options.veinIndices) ? [...options.veinIndices] : [];

  // Animator Context Toggles (WF-3 §5A Stage 3)
  let motionProfile = options.motionProfile === 'reduced' ? 'reduced' : 'full';
  const lightLock = LIGHTING.lightLock; // 'screen_315_nw'
  let renderMode = options.renderMode || RENDER_MODES.ACTIVE;
  let clockMode = options.clockMode || clock.getMode();
  let artFallback = options.artFallback || 'procedural_only';

  // L2 Tray Kinematics FSM
  let l2State = options.startVeiled ? L2_STATES.VEILED_CLOSED : L2_STATES.RESTING_ALIGNED;
  let rotation = normalizeRotation(options.rotation || 0);
  let acceptedRotation = rotation;
  let compassOrientation = rotation;
  let lastDetentOrientation = rotation;
  let turnGen = 0;

  // Rotation state (160ms canonical, 145ms compass detent, queue depth 1)
  const rotAnim = {
    active: false,
    dir: 0,
    elapsedMs: 0,
    durationMs: KINEMATICS.TRAY_ROTATE_90_MS,
    startTheta: 0,
    targetTheta: 0,
    currentTheta: 0,
    queuedTurns: 0,
    queuedOptions: null,
    compassDetentFired: false,
    turnGen: 0,
    onDetent: null,
    onComplete: null,
  };

  // Veil opening & tumble state (240ms canonical)
  const veilAnim = {
    active: false,
    elapsedMs: 0,
    durationMs: KINEMATICS.VEIL_OPEN_AND_TUMBLE_MS,
    latchOffsetY: 0,
    openProgress: options.startVeiled ? 0 : 1,
    inputBufferOpen: false,
    cubeStartMs: new Float32Array(25),
    landingTimestampsMs: [],
    onComplete: null,
  };

  // Frame-1 Twin-Vein gleam (non-blocking 240ms after tumble)
  const frame1VeinGleam = {
    active: false,
    elapsedMs: 0,
    durationMs: KINEMATICS.FRAME1_VEIN_GLEAM_MS,
  };

  // One-shot Last-Light Entry Glint (zero 1.0 Hz canvas strobe — CD-WF4-07)
  const lastLight = {
    active: false, // true only during the one-shot transition
    enabled: false, // true while in Last-Light phase (static outer rim)
    rimAlpha: 0,
    elapsedMs: 0,
    rimFadeMs: KINEMATICS.LAST_LIGHT_RIM_FADE_MS, // 220ms
    glintDurationMs: KINEMATICS.LAST_LIGHT_ENTRY_GLINT_MS, // 450ms
    activeDurationMs: KINEMATICS.LAST_LIGHT_ENTRY_GLINT_MS,
    untouchedVeins: new Set(),
  };

  // Active trace kinematics (Head -1.5px Y lift, prior Head settle, peel settle, lead-stub)
  const trace = {
    path: [],
    headIdx: -1,
    headElapsedMs: 0,
    // Map<logicalIdx, { startOffsetY, elapsedMs, durationMs }>
    settling: new Map(),
    leadStub: null, // { dx, dy } clamped <= 0.42 * cubeSize
  };

  // Per-cube L4 additive feedback FX (strictly non-blocking, 0ms lockout)
  // Each entry: { kind, elapsedMs, delayMs, durationMs, tier, isSpecimen, isBridge,
  //               brillianceHoldMs, specimenPulseElapsedMs, specimenPulseActive,
  //               preemptFromX, preemptFromY, preemptElapsedMs }
  const cubeFx = new Map();
  let seamRejectionFx = null; // { kind, path, elapsedMs, durationMs, generation }
  let seamClaimFx = null; // { path, isVein, isBridge, isSpecimen, elapsedMs, durationMs, holdMs, generation }
  let traceGeneration = 0;

  function retireAttemptMarks({ clearSettling = false } = {}) {
    seamClaimFx = null;
    seamRejectionFx = null;
    cubeFx.clear();
    ghostTrace.active = false;
    ghostTrace.path = [];
    ghostTrace.elapsedMs = 0;
    if (clearSettling) {
      trace.settling.clear();
    }
  }

  // Rival HUD Pip pulse state (single-owner envelope + clock-backed expiry guard)
  const rivalPip = {
    active: false,
    rivalId: 'boone',
    elapsedMs: 0,
    durationMs: 180,
    lastClockNow: 0,
    endTimerId: null,
    gen: 0,
  };
  function emitRivalPipPose() {
    if (!onRivalPipPose) return;
    onRivalPipPose(rivalPip.active
      ? computeRivalPipPose(rivalPip.rivalId, rivalPip.elapsedMs, motionProfile)
      : computeRivalPipPose(rivalPip.rivalId, -1, motionProfile));
  }
  function stopRivalPip({ emit = true, elapsedMs = 0 } = {}) {
    if (rivalPip.endTimerId !== null) {
      clock.clearTimeout(rivalPip.endTimerId);
      rivalPip.endTimerId = null;
    }
    rivalPip.gen++;
    rivalPip.active = false;
    rivalPip.elapsedMs = elapsedMs;
    if (emit) emitRivalPipPose();
  }

  // Post-round Assay state (ERR-01, ERR-06, CD-WF5-10)
  const assay = {
    trayDimmed: true,
    dimActive: false,
    dimElapsedMs: 0,
    dimDurationMs: KINEMATICS.ASSAY_DIM_TRANSITION_MS,
    dimProgress: 0,
    showdownActive: false,
    showdownElapsedMs: 0,
    showdownContestedCount: 0,
    showdownStrideMs: 45,
    showdownDurationMs: 0,
    cascadeActive: false,
    cascadePath: [],
    cascadeIsSpecimen: false,
    cascadeElapsedMs: 0,
    cascadeDurationMs: 0,
    cascadeProgress: 0,
  };

  // Ambient Visit-1 idle ghost-trace (explicitly excluded from isIdle() per WF-4 §2A)
  const ghostTrace = {
    active: false,
    path: [],
    elapsedMs: 0,
  };

  // W6-S2-03: One-shot Act-2 Midway tray brass gleam (420ms full, 0ms reduced)
  const brassGleam = {
    active: false,
    elapsedMs: 0,
    durationMs: 420,
  };

  function attachParticles(pool) {
    particles = pool;
    if (particles) {
      particles.setMotionProfile(motionProfile);
      particles.setVeiled(isVeiled());
    }
  }

  function isVeiled() {
    if (renderMode === RENDER_MODES.VEILED) return true;
    if (l2State === L2_STATES.VEILED_CLOSED) return true;
    if (
      l2State === L2_STATES.VEIL_OPENING_AND_TUMBLING &&
      veilAnim.elapsedMs < KINEMATICS.VEIL_LATCH_BREAKAWAY_MS
    ) {
      return true;
    }
    return false;
  }

  function configure(cfg = {}) {
    const nextGridSize = (cfg.gridSize === 4 || cfg.gridSize === 5) ? cfg.gridSize : gridSize;
    const resetMarks = nextGridSize !== gridSize || cfg.reset === true;
    gridSize = nextGridSize;
    if (Number(cfg.cubeSize) > 0) cubeSize = Number(cfg.cubeSize);
    if (cfg.ruleset === 'classic' || cfg.ruleset === 'quartz') {
      ruleset = cfg.ruleset;
      if (ruleset === 'classic' && renderMode === RENDER_MODES.ACTIVE) {
        renderMode = RENDER_MODES.PURE_CLASSIC;
      } else if (ruleset === 'quartz' && renderMode === RENDER_MODES.PURE_CLASSIC) {
        renderMode = RENDER_MODES.ACTIVE;
      }
    }
    if (Array.isArray(cfg.veinIndices)) veinIndices = [...cfg.veinIndices];
    if (cfg.rotation !== undefined) {
      rotation = normalizeRotation(cfg.rotation);
      acceptedRotation = rotation;
      compassOrientation = rotation;
      lastDetentOrientation = rotation;
      turnGen++;
    }
    if (resetMarks) {
      retireAttemptMarks({ clearSettling: true });
      trace.path = [];
      trace.headIdx = -1;
      trace.leadStub = null;
      traceGeneration++;
      turnGen++;
    }
  }

  function settleRotation({ silent = false } = {}) {
    const hadActive = rotAnim.active;
    const detentFired = rotAnim.compassDetentFired;
    const prevDetent = lastDetentOrientation;
    const activeTurnGen = rotAnim.turnGen || turnGen;
    const onDetent = rotAnim.onDetent;
    const onComplete = rotAnim.onComplete;
    const changed = hadActive || rotation !== acceptedRotation || compassOrientation !== acceptedRotation;

    rotation = acceptedRotation;
    compassOrientation = acceptedRotation;
    lastDetentOrientation = acceptedRotation;
    if (silent || !hadActive) turnGen++;
    rotAnim.active = false;
    rotAnim.dir = 0;
    rotAnim.elapsedMs = 0;
    rotAnim.startTheta = 0;
    rotAnim.targetTheta = 0;
    rotAnim.currentTheta = 0;
    rotAnim.queuedTurns = 0;
    rotAnim.queuedOptions = null;
    rotAnim.compassDetentFired = false;
    rotAnim.turnGen = turnGen;
    rotAnim.onDetent = null;
    rotAnim.onComplete = null;
    if (!isVeiled()) l2State = L2_STATES.RESTING_ALIGNED;

    if (!silent && hadActive) {
      const changedNotch = compassOrientation !== prevDetent;
      if (!detentFired && changedNotch && !isVeiled() && typeof onDetent === 'function') {
        onDetent(compassOrientation, {
          turnGen: activeTurnGen,
          immediate: true,
          notchTimeMs: clock.now(),
          overshootMs: 0,
        });
      }
      if (typeof onComplete === 'function') {
        onComplete(rotation);
      }
    }
    return { settled: changed, rotation, compassOrientation };
  }

  function setMotionProfile(next) {
    motionProfile = next === 'reduced' ? 'reduced' : 'full';
    if (particles) particles.setMotionProfile(motionProfile);
    if (motionProfile === 'reduced') {
      // Snap in-flight sweeps cleanly to settled endpoints while preserving opaque cover & static reduced feedback
      const covered = renderMode === RENDER_MODES.VEILED || l2State === L2_STATES.VEILED_CLOSED;
      if (rotAnim.active) {
        settleRotation({ silent: covered });
      }
      if (veilAnim.active) {
        veilAnim.active = false;
        veilAnim.elapsedMs = veilAnim.durationMs;
        veilAnim.openProgress = 1;
        veilAnim.latchOffsetY = 0;
        veilAnim.inputBufferOpen = false;
        if (!covered) l2State = L2_STATES.RESTING_ALIGNED;
        if (particles) particles.setVeiled(isVeiled());
        const cb = veilAnim.onComplete;
        veilAnim.onComplete = null;
        if (cb && !covered) cb({ landingTimestampsMs: veilAnim.landingTimestampsMs });
      }
      frame1VeinGleam.active = false;
      brassGleam.active = false;
      trace.settling.clear();
      for (const [idx, fx] of cubeFx.entries()) {
        fx.initialDelayMs = 0;
        fx.delayMs = 0;
        fx.elapsedMs = Math.max(fx.elapsedMs, fx.eventAgeMs || 0);
        if (fx.kind === 'claim_confirm') {
          fx.durationMs = Math.min(fx.durationMs, fx.isBridge ? 200 : fx.isSpecimen ? 180 : 160);
          fx.holdMs = 0;
        }
        const totalSpan = fx.specimenPulseDurationMs
          ? Math.max(fx.durationMs, (fx.specimenPulseDelayMs || 0) + fx.specimenPulseDurationMs)
          : fx.durationMs;
        if (fx.elapsedMs >= totalSpan) cubeFx.delete(idx);
      }
      if (seamClaimFx) {
        seamClaimFx.durationMs = Math.min(seamClaimFx.durationMs, seamClaimFx.isBridge ? 200 : seamClaimFx.isSpecimen ? 180 : 160);
        if (seamClaimFx.elapsedMs >= seamClaimFx.durationMs) seamClaimFx = null;
      }
      if (lastLight.active) {
        lastLight.active = false;
        lastLight.rimAlpha = lastLight.enabled ? 1 : 0;
      }
      if (assay.dimActive) {
        assay.dimActive = false;
        assay.dimProgress = 1;
      }
      if (assay.showdownActive) {
        assay.showdownActive = false;
      }
      if (assay.cascadeActive) {
        assay.cascadeActive = false;
        assay.cascadeProgress = 1;
      }
      stopRivalPip({ emit: true, elapsedMs: rivalPip.durationMs });
    }
  }

  function setRenderMode(next) {
    if (Object.values(RENDER_MODES).includes(next)) {
      renderMode = next;
      if (particles) particles.setVeiled(isVeiled());
    }
  }

  function setClockMode(next) {
    clockMode = next;
  }

  function setArtFallback(next) {
    artFallback = next === 'webp' ? 'webp' : 'procedural_only';
  }

  function clearLeadStub() {
    trace.leadStub = null;
  }

  function setLeadStub(dx, dy) {
    if (isVeiled() || rotAnim.active) {
      trace.leadStub = null;
      return;
    }
    const maxLen = 0.42 * cubeSize;
    const len = Math.hypot(dx, dy);
    if (!Number.isFinite(len) || len <= 0.5) {
      trace.leadStub = null;
      return;
    }
    const scale = len > maxLen ? maxLen / len : 1;
    trace.leadStub = { dx: dx * scale, dy: dy * scale };
  }

  // Sequence 1: Canonical 240ms VEIL_OPEN_AND_TUMBLE (CD-WF4-12)
  function openSluiceAndTumble(opts = {}) {
    if (Array.isArray(opts.veinIndices)) veinIndices = [...opts.veinIndices];
    if (renderMode === RENDER_MODES.VEILED) {
      renderMode = ruleset === 'classic' ? RENDER_MODES.PURE_CLASSIC : RENDER_MODES.ACTIVE;
    }
    const veinSet = new Set(ruleset === 'classic' ? [] : veinIndices);
    const cellCount = gridSize * gridSize;

    // Build deterministic NW->SE diagonal wave start times (40..120ms, +15ms Vein lag)
    const maxDiag = (gridSize - 1) * 2;
    const rawLandings = [];
    for (let i = 0; i < cellCount; i++) {
      const r = Math.floor(i / gridSize);
      const c = i % gridSize;
      const diagFrac = maxDiag > 0 ? (r + c) / maxDiag : 0;
      const startMs = 40 + diagFrac * 70 + (veinSet.has(i) ? KINEMATICS.VEIN_SETTLE_LAG_MS : 0);
      veilAnim.cubeStartMs[i] = startMs;
      // Primary gravity impact occurs 54ms after cube drop start
      rawLandings.push(Math.round(startMs + 54));
    }

    // Export <= 8 sorted landing timestamps for synchronized audio clatters
    rawLandings.sort((a, b) => a - b);
    const maxClatters = 8;
    const exportedLandings = [];
    const stride = Math.max(1, Math.floor(rawLandings.length / maxClatters));
    for (let k = 0; k < rawLandings.length && exportedLandings.length < maxClatters; k += stride) {
      exportedLandings.push(rawLandings[k]);
    }
    veilAnim.landingTimestampsMs = exportedLandings;

    if (motionProfile === 'reduced') {
      l2State = L2_STATES.RESTING_ALIGNED;
      veilAnim.active = false;
      veilAnim.elapsedMs = KINEMATICS.VEIL_OPEN_AND_TUMBLE_MS;
      veilAnim.openProgress = 1;
      veilAnim.latchOffsetY = 0;
      veilAnim.inputBufferOpen = false;
      frame1VeinGleam.active = false;
      if (particles) particles.setVeiled(false);
      if (typeof opts.onComplete === 'function') opts.onComplete({ landingTimestampsMs: exportedLandings });
      return { durationMs: 0, landingTimestampsMs: exportedLandings };
    }

    l2State = L2_STATES.VEIL_OPENING_AND_TUMBLING;
    veilAnim.active = true;
    veilAnim.elapsedMs = 0;
    veilAnim.durationMs = KINEMATICS.VEIL_OPEN_AND_TUMBLE_MS; // 240ms
    veilAnim.latchOffsetY = 0;
    veilAnim.openProgress = 0;
    veilAnim.inputBufferOpen = false;
    veilAnim.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    if (particles) particles.setVeiled(true); // stays veiled during 0..24ms latch breakaway

    return {
      durationMs: KINEMATICS.VEIL_OPEN_AND_TUMBLE_MS,
      landingTimestampsMs: exportedLandings,
    };
  }

  // Sequence 2: 0ms synchronous VEIL_PAUSE_CLOSE (CD-WF4-05, CD-WF1-13)
  function snapVeilClosed() {
    l2State = L2_STATES.VEILED_CLOSED;
    veilAnim.active = false;
    veilAnim.openProgress = 0;
    veilAnim.latchOffsetY = 0;
    veilAnim.inputBufferOpen = false;
    // Commit the accepted quarter silently under the lid (zero detent sound, zero pose drift on resume).
    settleRotation({ silent: true });
    retireAttemptMarks({ clearSettling: true });
    trace.path = [];
    trace.headIdx = -1;
    trace.leadStub = null;
    traceGeneration++;
    frame1VeinGleam.active = false;
    brassGleam.active = false;
    if (rivalPip.active) stopRivalPip({ emit: true, elapsedMs: 0 });
    if (particles) {
      particles.setVeiled(true);
      particles.purgeAll();
    }
  }

  // 0ms synchronous Pause -> Resume reveal (zero free-peek overhang per CD-WF4-05)
  function openFromPause() {
    if (renderMode === RENDER_MODES.VEILED) {
      renderMode = ruleset === 'classic' ? RENDER_MODES.PURE_CLASSIC : RENDER_MODES.ACTIVE;
    }
    l2State = L2_STATES.RESTING_ALIGNED;
    veilAnim.active = false;
    veilAnim.openProgress = 1;
    veilAnim.latchOffsetY = 0;
    if (particles) particles.setVeiled(false);
  }

  // Sequence 7: 160ms TRAY_ROTATE_90 with 145ms compass detent & bounded continuous retargeting (CD-WF6-01, W3-P-N01)
  function rotate(dir, opts = {}) {
    const stepDir = dir < 0 ? -1 : 1;
    trace.leadStub = null; // purge lead-stub cleanly on rotation

    if (isVeiled()) return false;

    acceptedRotation = normalizeRotation(acceptedRotation + stepDir);
    turnGen++;
    const nextDetent = typeof opts.onDetent === 'function' ? opts.onDetent : rotAnim.onDetent;
    const nextComplete = typeof opts.onComplete === 'function' ? opts.onComplete : rotAnim.onComplete;

    if (motionProfile === 'reduced') {
      const changedNotch = acceptedRotation !== lastDetentOrientation;
      rotation = acceptedRotation;
      compassOrientation = rotation;
      lastDetentOrientation = rotation;
      rotAnim.active = false;
      rotAnim.dir = 0;
      rotAnim.elapsedMs = 0;
      rotAnim.startTheta = 0;
      rotAnim.targetTheta = 0;
      rotAnim.currentTheta = 0;
      rotAnim.queuedTurns = 0;
      rotAnim.queuedOptions = null;
      rotAnim.compassDetentFired = false;
      rotAnim.turnGen = turnGen;
      rotAnim.onDetent = null;
      rotAnim.onComplete = null;
      l2State = L2_STATES.RESTING_ALIGNED;
      if (changedNotch && typeof nextDetent === 'function') {
        nextDetent(compassOrientation, { turnGen, immediate: true, notchTimeMs: clock.now(), overshootMs: 0 });
      }
      if (typeof nextComplete === 'function') nextComplete(rotation);
      return true;
    }

    if (rotAnim.active) {
      if (!rotAnim.queuedTurns && stepDir === -rotAnim.dir) {
        // Opposite direction retargets smoothly from current live angle (both initial reverse & double-reversal)
        const prevCurrent = rotAnim.currentTheta;
        const nextTarget = rotAnim.targetTheta !== 0 ? 0 : stepDir * Math.PI * 0.5;
        rotAnim.dir = stepDir;
        rotAnim.onComplete = nextComplete || null;
        rotAnim.onDetent = nextDetent || null;
        rotAnim.startTheta = prevCurrent;
        rotAnim.targetTheta = nextTarget;
        rotAnim.elapsedMs = 0;
        rotAnim.durationMs = Math.max(
          40,
          Math.round(KINEMATICS.TRAY_ROTATE_90_MS * (Math.abs(nextTarget - prevCurrent) / (Math.PI * 0.5))),
        );
        rotAnim.queuedTurns = 0;
        rotAnim.queuedOptions = null;
        rotAnim.compassDetentFired = false;
        rotAnim.turnGen = turnGen;
        l2State = stepDir > 0 ? L2_STATES.ROTATING_CW : L2_STATES.ROTATING_CCW;
        return true;
      }
      // Preserve accepted modulo-4 intent across rapid bursts; 3 remaining quarters fold to 1 in reverse.
      const turns = rotAnim.queuedTurns + stepDir;
      rotAnim.queuedTurns = Math.abs(turns) === 3 ? -Math.sign(turns) : turns;
      rotAnim.queuedOptions = null;
      rotAnim.turnGen = turnGen;
      rotAnim.onDetent = nextDetent || null;
      rotAnim.onComplete = nextComplete || null;
      return true;
    }

    rotAnim.active = true;
    rotAnim.dir = stepDir;
    rotAnim.elapsedMs = 0;
    rotAnim.durationMs = KINEMATICS.TRAY_ROTATE_90_MS; // 160ms
    rotAnim.startTheta = 0;
    rotAnim.targetTheta = stepDir * Math.PI * 0.5;
    rotAnim.currentTheta = 0;
    rotAnim.queuedTurns = 0;
    rotAnim.queuedOptions = null;
    rotAnim.compassDetentFired = false;
    rotAnim.turnGen = turnGen;
    rotAnim.onDetent = typeof opts.onDetent === 'function' ? opts.onDetent : null;
    rotAnim.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    l2State = stepDir > 0 ? L2_STATES.ROTATING_CW : L2_STATES.ROTATING_CCW;
    return true;
  }

  // Sequences 3 & 4: CUBE_TRACE_SELECT (60ms) & CUBE_BACKTRACK_PEEL (50ms)
  function setTraceChain(nextPath = []) {
    const prevPath = trace.path;
    const prevHead = trace.headIdx;
    const clean = Array.isArray(nextPath) ? [...nextPath] : [];
    const nextHead = clean.length > 0 ? clean[clean.length - 1] : -1;
    const changed = clean.length !== prevPath.length || clean.some((v, idx) => v !== prevPath[idx]);

    // W4-S3-03 / W4-S2-10 / W6-S5-08: First new contact immediately retires spent claim/refusal marks & ghost trace
    if (clean.length > 0) {
      retireAttemptMarks({ clearSettling: prevPath.length === 0 });
    }

    // Detect peeled or replaced head cube -> settle smoothly from -1.5px Y to 0px
    if (prevHead >= 0 && prevHead !== nextHead && motionProfile === 'full') {
      const wasPeel = clean.length === prevPath.length - 1 && prevPath[prevPath.length - 1] === prevHead;
      trace.settling.set(prevHead, {
        startOffsetY: KINEMATICS.activeHeadLiftPx, // -1.5px
        elapsedMs: 0,
        durationMs: wasPeel ? KINEMATICS.CUBE_BACKTRACK_PEEL_MS : KINEMATICS.CUBE_TRACE_SETTLE_MS,
      });
    }

    if (nextHead >= 0 && nextHead !== prevHead) {
      trace.settling.delete(nextHead);
      trace.headElapsedMs = 0;
    }

    trace.path = clean;
    trace.headIdx = nextHead;
    if (clean.length === 0) {
      trace.leadStub = null;
    }
    if (changed) {
      traceGeneration++;
    }
  }

  // Sequence 5: WORD_CLAIM_CONFIRM (160/240/280ms, 0ms lockout, 0px shake, Act 3 micro-stagger)
  function triggerWordClaim(spec = {}) {
    const path = Array.isArray(spec.path) ? [...spec.path] : [];
    const wordLength = Number(spec.wordLength) || path.length;
    const isBridge = Boolean(spec.isBridge);
    const isVein = Boolean(spec.isVein) && !isBridge;
    const isSpecimen = Boolean(spec.isSpecimen);

    retireAttemptMarks({ clearSettling: true });
    traceGeneration++;

    const tier = isBridge || wordLength >= 7 ? 3 : isVein || isSpecimen || wordLength >= 5 ? 2 : 1;
    const durationMs =
      tier === 3
        ? KINEMATICS.WORD_CLAIM_CONFIRM_MS.tier3
        : tier === 2
          ? KINEMATICS.WORD_CLAIM_CONFIRM_MS.tier2
          : KINEMATICS.WORD_CLAIM_CONFIRM_MS.tier1;
    const holdMs =
      tier === 3
        ? KINEMATICS.CLAIM_BRILLIANCE_HOLD_MS.tier3
        : tier === 2
          ? KINEMATICS.CLAIM_BRILLIANCE_HOLD_MS.tier2
          : KINEMATICS.CLAIM_BRILLIANCE_HOLD_MS.tier1;

    const staggerStep = path.length > 1 ? Math.min(22, Math.floor((durationMs * 0.32) / (path.length - 1))) : 0;

    for (let i = 0; i < path.length; i++) {
      const idx = path[i];
      trace.settling.delete(idx);
      const initialDelayMs = motionProfile === 'reduced' ? 0 : i * staggerStep;
      cubeFx.set(idx, {
        kind: 'claim_confirm',
        tier,
        isVein,
        isBridge,
        isSpecimen,
        initialDelayMs,
        delayMs: initialDelayMs,
        eventAgeMs: 0,
        elapsedMs: 0,
        durationMs: motionProfile === 'reduced' ? (isBridge ? 200 : isSpecimen ? 180 : 160) : durationMs,
        holdMs: motionProfile === 'reduced' ? 0 : holdMs,
        specimenPulseDelayMs: isSpecimen && (isVein || isBridge)
          ? KINEMATICS.MICRO_STAGGER_MS.specimenFlash
          : 0,
        specimenPulseDurationMs: isSpecimen ? KINEMATICS.MICRO_STAGGER_MS.specimenFlashDuration : 0,
        preempting: false,
        preemptElapsedMs: 0,
      });
    }

    seamClaimFx = {
      path,
      isVein,
      isBridge,
      isSpecimen,
      elapsedMs: 0,
      durationMs: motionProfile === 'reduced' ? (isBridge ? 200 : isSpecimen ? 180 : 160) : durationMs,
      holdMs,
      generation: traceGeneration,
    };

    if (particles && Array.isArray(spec.cubes) && spec.cubes.length > 0) {
      particles.spawnBurst({
        kind: 'word_claim',
        cubes: spec.cubes,
        cubeSize,
        wordLength,
        isVein,
        isBridge,
        isSpecimen,
        nowMs: spec.nowMs,
      });
    }

    trace.path = [];
    trace.headIdx = -1;
    trace.leadStub = null;

    return { tier, durationMs, lockoutMs: KINEMATICS.postClaimLockoutMs, shakePx: KINEMATICS.activeTrayShakePx };
  }

  // Sequence 6: REJECTION_MICRO_POSES (80/110/115ms, <= ±1.5px, 1.00x scale, 0ms lockout)
  function triggerRejection(kind, path = [], cubes = []) {
    const cleanPath = Array.isArray(path) ? [...path] : [];
    const durMap = {
      too_short: KINEMATICS.REJECTION_MS.tooShort, // 80ms
      already_claimed: KINEMATICS.REJECTION_MS.alreadyClaimed, // 110ms
      not_in_dict: KINEMATICS.REJECTION_MS.notInDict, // 115ms
    };
    const normKind = durMap[kind] ? kind : 'not_in_dict';
    const durationMs = motionProfile === 'reduced' ? 120 : durMap[normKind];

    retireAttemptMarks({ clearSettling: true });
    traceGeneration++;

    for (let i = 0; i < cleanPath.length; i++) {
      trace.settling.delete(cleanPath[i]);
      cubeFx.set(cleanPath[i], {
        kind: `reject_${normKind}`,
        initialDelayMs: 0,
        delayMs: 0,
        eventAgeMs: 0,
        elapsedMs: 0,
        durationMs,
        preempting: false,
        preemptElapsedMs: 0,
      });
    }

    if (normKind === 'not_in_dict' || normKind === 'already_claimed') {
      seamRejectionFx = {
        kind: normKind,
        path: cleanPath,
        elapsedMs: 0,
        durationMs,
        generation: traceGeneration,
      };
    } else {
      seamRejectionFx = null;
    }

    if (normKind === 'not_in_dict' && particles && cubes.length > 0) {
      particles.spawnBurst({
        kind: 'reject_off_dict',
        cubes,
        cubeSize,
      });
    }

    trace.path = [];
    trace.headIdx = -1;
    trace.leadStub = null;

    return { kind: normKind, durationMs, lockoutMs: KINEMATICS.postRejectionLockoutMs };
  }

  // Sequence 8: One-Shot LAST_LIGHT_ENTRY_GLINT (450ms with untouched veins / 220ms rim-only -> 0 Hz sleep)
  function triggerLastLightEntry(untouchedVeinIndices = []) {
    lastLight.enabled = true;
    lastLight.untouchedVeins = new Set(
      ruleset === 'classic' || !Array.isArray(untouchedVeinIndices)
        ? []
        : untouchedVeinIndices.filter((idx) => veinIndices.includes(idx)),
    );
    if (motionProfile === 'reduced') {
      lastLight.active = false;
      lastLight.rimAlpha = 1.0;
      lastLight.elapsedMs = lastLight.glintDurationMs;
      lastLight.activeDurationMs = 0;
      return { durationMs: 0 };
    }
    const activeDurationMs = lastLight.untouchedVeins.size > 0 ? lastLight.glintDurationMs : lastLight.rimFadeMs;
    lastLight.active = true;
    lastLight.elapsedMs = 0;
    lastLight.rimAlpha = 0;
    lastLight.activeDurationMs = activeDurationMs;
    return { durationMs: activeDurationMs };
  }

  function clearLastLight() {
    lastLight.active = false;
    lastLight.enabled = false;
    lastLight.rimAlpha = 0;
    lastLight.elapsedMs = 0;
    lastLight.activeDurationMs = lastLight.glintDurationMs;
    lastLight.untouchedVeins.clear();
  }

  // Sequence 9: RIVAL_PIP_CLAIM_PULSE (single-owner envelope + clock-backed expiry guard)
  function triggerRivalPip(rivalId) {
    const profile = RIVALS[rivalId] || RIVALS.boone;
    rivalPip.rivalId = profile.id;
    rivalPip.lastClockNow = clock.now();
    if (isVeiled() || motionProfile === 'reduced') {
      rivalPip.durationMs = 0;
      stopRivalPip({ emit: true, elapsedMs: 0 });
      return { rivalId: profile.id, durationMs: 0 };
    }
    stopRivalPip({ emit: false, elapsedMs: 0 });
    rivalPip.durationMs = profile.pipPulseMs;
    rivalPip.active = true;
    const gen = rivalPip.gen;
    rivalPip.endTimerId = clock.setTimeout(() => {
      if (rivalPip.gen !== gen) return;
      rivalPip.endTimerId = null;
      if (!rivalPip.active) return;
      rivalPip.active = false;
      rivalPip.elapsedMs = rivalPip.durationMs;
      emitRivalPipPose();
    }, rivalPip.durationMs);
    emitRivalPipPose();
    return { rivalId: profile.id, durationMs: rivalPip.durationMs };
  }

  function setAssayTrayDimmed(dimmed) {
    assay.trayDimmed = Boolean(dimmed);
    if (!assay.trayDimmed) {
      assay.dimActive = false;
      assay.dimProgress = 0;
      assay.dimElapsedMs = 0;
    } else if (motionProfile === 'reduced') {
      assay.dimActive = false;
      assay.dimProgress = 1;
      assay.dimElapsedMs = assay.dimDurationMs;
    }
  }

  // Sequence 10 & 11: ASSAY_SHOWDOWN_AND_CARD_FLIP & ASSAY_PATH_CASCADE (ERR-01, ERR-06)
  function startAssayReview(opts = {}) {
    renderMode = RENDER_MODES.ASSAY_REVIEW;
    assay.trayDimmed = opts.dimTray !== false;
    clearLastLight();
    retireAttemptMarks({ clearSettling: true });
    trace.path = [];
    trace.headIdx = -1;
    trace.leadStub = null;
    traceGeneration++;

    const contestedCount = Math.max(0, Math.floor(Number(opts.contestedCount) || 0));
    const strideMs = computeBeat1BStrideMs(contestedCount); // <= 45ms, total <= 800ms

    if (motionProfile === 'reduced' || opts.dimImmediate) {
      assay.dimActive = false;
      assay.dimProgress = 1;
      assay.dimElapsedMs = assay.dimDurationMs;
    } else {
      assay.dimActive = true;
      assay.dimElapsedMs = 0;
      assay.dimProgress = 0;
    }

    if (contestedCount > 0 && motionProfile !== 'reduced' && !opts.skipShowdown) {
      assay.showdownActive = true;
      assay.showdownElapsedMs = 0;
      assay.showdownContestedCount = contestedCount;
      assay.showdownStrideMs = strideMs;
      assay.showdownDurationMs = Math.min(KINEMATICS.ASSAY_BEAT1B_MAX_MS, contestedCount * strideMs);
    } else {
      assay.showdownActive = false;
      assay.showdownContestedCount = contestedCount;
      assay.showdownStrideMs = strideMs;
      assay.showdownDurationMs = 0;
    }

    return {
      strideMs,
      beat1BDurationMs: assay.showdownDurationMs,
    };
  }

  function startAssayPathCascade(path = [], opts = {}) {
    const clean = Array.isArray(path) ? [...path] : [];
    assay.cascadePath = clean;
    assay.cascadeIsSpecimen = Boolean(opts.isSpecimen);
    if (clean.length === 0) {
      assay.cascadeActive = false;
      assay.cascadeProgress = 0;
      assay.cascadeDurationMs = 0;
      return { durationMs: 0, cascadeScale: 1.0 };
    }
    const dur = Math.min(KINEMATICS.ASSAY_PATH_CASCADE_MAX_MS, 90 + 35 * Math.max(0, clean.length - 1));
    const cascadeScale = cubeSize < MICRO_ANATOMY.compactAssayMaxCubePx
      ? KINEMATICS.ASSAY_CASCADE_SCALE_COMPACT // 1.00x on <56px (ERR-06)
      : KINEMATICS.ASSAY_CASCADE_SCALE_LARGE; // 1.025x on >=56px

    if (motionProfile === 'reduced' || opts.instant) {
      assay.cascadeActive = false;
      assay.cascadeElapsedMs = dur;
      assay.cascadeDurationMs = dur;
      assay.cascadeProgress = 1;
      return { durationMs: 0, cascadeScale: 1.0 };
    }

    assay.cascadeActive = true;
    assay.cascadeElapsedMs = 0;
    assay.cascadeDurationMs = dur;
    assay.cascadeProgress = 0;
    return { durationMs: dur, cascadeScale };
  }

  // Synchronous teardown on early Replay or mode exit (ERR-01, CD-WF5-10)
  function cancelAllCeremonies() {
    assay.showdownActive = false;
    assay.showdownElapsedMs = 0;
    assay.showdownDurationMs = 0;
    assay.cascadeActive = false;
    assay.cascadePath = [];
    assay.cascadeElapsedMs = 0;
    assay.cascadeDurationMs = 0;
    assay.cascadeProgress = 0;
    assay.dimActive = false;
    assay.dimProgress = 0;
    retireAttemptMarks({ clearSettling: true });
    trace.path = [];
    trace.headIdx = -1;
    trace.leadStub = null;
    traceGeneration++;
    frame1VeinGleam.active = false;
    brassGleam.active = false;
    stopRivalPip({ emit: true, elapsedMs: 0 });
    clearLastLight();
    if (particles) particles.purgeAll();
  }

  function triggerFrame1VeinGleam() {
    if (ruleset !== 'classic' && veinIndices.length > 0 && motionProfile === 'full') {
      frame1VeinGleam.active = true;
      frame1VeinGleam.elapsedMs = 0;
      return true;
    }
    return false;
  }

  function triggerBrassGleam() {
    if (motionProfile === 'reduced') return false;
    brassGleam.active = true;
    brassGleam.elapsedMs = 0;
    return true;
  }

  function setGhostTrace(path = []) {
    if (Array.isArray(path) && path.length >= 2) {
      ghostTrace.active = true;
      ghostTrace.path = [...path];
      ghostTrace.elapsedMs = 0;
    } else {
      ghostTrace.active = false;
      ghostTrace.path = [];
    }
  }

  // Advance L2 + L4 + particles by clamped dtMs (<= 200ms)
  function step(rawDtMs, stepOpts = null) {
    const dt = clock.clampSimDt(rawDtMs);
    if (dt <= 0) return !isIdle();

    // 1. VEIL_OPEN_AND_TUMBLE (240ms)
    if (veilAnim.active) {
      const prevElapsed = veilAnim.elapsedMs;
      veilAnim.elapsedMs += dt;
      const t = veilAnim.elapsedMs;

      if (t < KINEMATICS.VEIL_LATCH_BREAKAWAY_MS) {
        veilAnim.latchOffsetY = -2 * easeOutQuad(t / KINEMATICS.VEIL_LATCH_BREAKAWAY_MS);
        veilAnim.openProgress = 0;
      } else {
        if (prevElapsed < KINEMATICS.VEIL_LATCH_BREAKAWAY_MS && particles) {
          particles.setVeiled(false);
        }
        veilAnim.latchOffsetY = -2;
        const slideSpan = KINEMATICS.VEIL_SLIDE_END_MS - KINEMATICS.VEIL_LATCH_BREAKAWAY_MS; // 136ms
        veilAnim.openProgress = easeOutCubic((t - KINEMATICS.VEIL_LATCH_BREAKAWAY_MS) / slideSpan);
      }

      veilAnim.inputBufferOpen = t >= KINEMATICS.VEIL_INPUT_BUFFER_START_MS && t < veilAnim.durationMs;

      if (t >= veilAnim.durationMs) {
        veilAnim.active = false;
        veilAnim.openProgress = 1;
        veilAnim.latchOffsetY = 0;
        veilAnim.inputBufferOpen = false;
        l2State = L2_STATES.RESTING_ALIGNED;
        // Start non-blocking 240ms Frame-1 Twin-Vein gleam (if Glowing Quartz)
        if (ruleset !== 'classic' && veinIndices.length > 0 && motionProfile === 'full') {
          frame1VeinGleam.active = true;
          frame1VeinGleam.elapsedMs = 0;
        }
        const cb = veilAnim.onComplete;
        veilAnim.onComplete = null;
        if (cb) cb({ landingTimestampsMs: veilAnim.landingTimestampsMs });
      }
    }

    // 2. TRAY_ROTATE_90 (160ms, 145ms compass detent on final visible arrival; carry overflow dt across queued segments)
    if (rotAnim.active) {
      let remDt = dt;
      let guard = 0;
      while (rotAnim.active && remDt > 0 && guard++ < 8) {
        const need = Math.max(0, rotAnim.durationMs - rotAnim.elapsedMs);
        const take = Math.min(remDt, need);
        rotAnim.elapsedMs += take;
        remDt -= take;

        const u = clamp01(rotAnim.elapsedMs / rotAnim.durationMs);
        const eased = easeSluiceRotate(u);
        rotAnim.currentTheta = rotAnim.startTheta + (rotAnim.targetTheta - rotAnim.startTheta) * eased;

        const detentAtMs = rotAnim.durationMs >= KINEMATICS.COMPASS_DETENT_MS
          ? KINEMATICS.COMPASS_DETENT_MS
          : Math.max(0, rotAnim.durationMs - 15);
        if (!rotAnim.compassDetentFired && rotAnim.queuedTurns === 0 && rotAnim.elapsedMs >= detentAtMs) {
          rotAnim.compassDetentFired = true;
          compassOrientation = acceptedRotation;
          const changedNotch = compassOrientation !== lastDetentOrientation;
          lastDetentOrientation = compassOrientation;
          if (changedNotch && !isVeiled() && rotAnim.onDetent) {
            rotAnim.onDetent(compassOrientation, {
              turnGen: rotAnim.turnGen,
              immediate: false,
              notchTimeMs: clock.now(),
              overshootMs: Math.max(0, rotAnim.elapsedMs - detentAtMs),
            });
          }
        }

        if (rotAnim.elapsedMs >= rotAnim.durationMs) {
          if (rotAnim.targetTheta !== 0) {
            rotation = normalizeRotation(rotation + rotAnim.dir);
          }
          compassOrientation = rotation;
          if (rotAnim.queuedTurns !== 0) {
            const stepDir = rotAnim.queuedTurns < 0 ? -1 : 1;
            rotAnim.queuedTurns -= stepDir;
            rotAnim.dir = stepDir;
            rotAnim.elapsedMs = 0;
            rotAnim.durationMs = KINEMATICS.TRAY_ROTATE_90_MS;
            rotAnim.startTheta = 0;
            rotAnim.targetTheta = stepDir * Math.PI * 0.5;
            rotAnim.currentTheta = 0;
            rotAnim.compassDetentFired = false;
            l2State = stepDir > 0 ? L2_STATES.ROTATING_CW : L2_STATES.ROTATING_CCW;
          } else {
            rotation = acceptedRotation;
            compassOrientation = acceptedRotation;
            const prevDetent = lastDetentOrientation;
            lastDetentOrientation = compassOrientation;
            const onDetent = rotAnim.onDetent;
            const detentFired = rotAnim.compassDetentFired;
            const activeTurnGen = rotAnim.turnGen;
            const overshootMs = Math.max(0, rotAnim.elapsedMs - detentAtMs);
            const cb = rotAnim.onComplete;
            rotAnim.active = false;
            rotAnim.dir = 0;
            rotAnim.elapsedMs = 0;
            rotAnim.startTheta = 0;
            rotAnim.targetTheta = 0;
            rotAnim.currentTheta = 0;
            rotAnim.queuedTurns = 0;
            rotAnim.queuedOptions = null;
            rotAnim.compassDetentFired = false;
            rotAnim.onDetent = null;
            rotAnim.onComplete = null;
            l2State = L2_STATES.RESTING_ALIGNED;
            if (!detentFired && compassOrientation !== prevDetent && !isVeiled() && onDetent) {
              onDetent(compassOrientation, {
                turnGen: activeTurnGen,
                immediate: false,
                notchTimeMs: clock.now(),
                overshootMs,
              });
            }
            if (cb) cb(rotation);
          }
        }
      }
    }

    // 3. Frame-1 Vein Gleam & Midway Brass Gleam
    if (frame1VeinGleam.active) {
      frame1VeinGleam.elapsedMs += dt;
      if (frame1VeinGleam.elapsedMs >= frame1VeinGleam.durationMs) {
        frame1VeinGleam.active = false;
      }
    }
    if (brassGleam.active) {
      brassGleam.elapsedMs += dt;
      if (brassGleam.elapsedMs >= brassGleam.durationMs) {
        brassGleam.active = false;
      }
    }

    // 4. One-shot Last-Light Entry Glint (450ms with untouched veins / 220ms rim-only -> 0 Hz sleep)
    if (lastLight.active) {
      lastLight.elapsedMs += dt;
      lastLight.rimAlpha = easeOutQuad(lastLight.elapsedMs / lastLight.rimFadeMs);
      const endMs = lastLight.activeDurationMs || lastLight.glintDurationMs;
      if (lastLight.elapsedMs >= endMs) {
        lastLight.active = false;
        lastLight.rimAlpha = 1.0;
      }
    }

    // 5. Trace head & settling cubes
    if (trace.headIdx >= 0 && trace.headElapsedMs < KINEMATICS.CUBE_TRACE_SELECT_MS) {
      trace.headElapsedMs = Math.min(KINEMATICS.CUBE_TRACE_SELECT_MS, trace.headElapsedMs + dt);
    }
    for (const [idx, s] of trace.settling.entries()) {
      s.elapsedMs += dt;
      if (s.elapsedMs >= s.durationMs) {
        trace.settling.delete(idx);
      }
    }

    // 6. Per-cube L4 additive feedback FX (common event age minus per-stone delay; step-partition invariant)
    for (const [idx, fx] of cubeFx.entries()) {
      if (fx.preempting) {
        fx.preemptElapsedMs += dt;
        if (fx.preemptElapsedMs >= KINEMATICS.PREEMPT_BLEND_MS) {
          cubeFx.delete(idx);
          continue;
        }
      }
      fx.eventAgeMs = (fx.eventAgeMs || 0) + dt;
      const initDelay = fx.initialDelayMs || 0;
      fx.delayMs = Math.max(0, initDelay - fx.eventAgeMs);
      fx.elapsedMs = Math.max(0, fx.eventAgeMs - initDelay);
      const totalSpan = fx.specimenPulseDurationMs
        ? Math.max(fx.durationMs, (fx.specimenPulseDelayMs || 0) + fx.specimenPulseDurationMs)
        : fx.durationMs;
      if (fx.elapsedMs >= totalSpan) {
        cubeFx.delete(idx);
      }
    }

    if (seamClaimFx) {
      seamClaimFx.elapsedMs += dt;
      if (seamClaimFx.elapsedMs >= seamClaimFx.durationMs) {
        seamClaimFx = null;
      }
    }
    if (seamRejectionFx) {
      seamRejectionFx.elapsedMs += dt;
      if (seamRejectionFx.elapsedMs >= seamRejectionFx.durationMs) {
        seamRejectionFx = null;
      }
    }

    // 7. Rival Pip pulse
    if (rivalPip.active) {
      const nowMs = clock.now();
      const pipDt = stepOpts && stepOpts.clockSynced ? Math.max(0, nowMs - rivalPip.lastClockNow) : dt;
      rivalPip.lastClockNow = nowMs;
      rivalPip.elapsedMs += pipDt;
      if (rivalPip.elapsedMs >= rivalPip.durationMs) {
        stopRivalPip({ emit: true, elapsedMs: rivalPip.durationMs });
      } else {
        emitRivalPipPose();
      }
    }

    // 8. Assay Dim, Showdown & Path Cascade
    if (assay.dimActive) {
      assay.dimElapsedMs += dt;
      assay.dimProgress = easeOutQuad(assay.dimElapsedMs / assay.dimDurationMs);
      if (assay.dimElapsedMs >= assay.dimDurationMs) {
        assay.dimActive = false;
        assay.dimProgress = 1;
      }
    }
    if (assay.showdownActive) {
      assay.showdownElapsedMs += dt;
      if (assay.showdownElapsedMs >= assay.showdownDurationMs) {
        assay.showdownActive = false;
      }
    }
    if (assay.cascadeActive) {
      assay.cascadeElapsedMs += dt;
      assay.cascadeProgress = assay.cascadeDurationMs > 0
        ? easeOutQuad(assay.cascadeElapsedMs / assay.cascadeDurationMs)
        : 1;
      if (assay.cascadeElapsedMs >= assay.cascadeDurationMs) {
        assay.cascadeActive = false;
        assay.cascadeProgress = 1;
      }
    }

    // 9. Ambient Ghost-Trace (excluded from isIdle)
    if (ghostTrace.active) {
      ghostTrace.elapsedMs += dt;
    }

    // 10. Step Z-Layer 2.5 particle pool (2.0x settle during 160ms rotation)
    if (particles) {
      particles.step(dt, { rotating: rotAnim.active });
    }

    return !isIdle();
  }

  // Deterministic animAt(sequenceName, ms, payload) checkpoint evaluator (WF-4 §1D)
  function animAt(sequenceName, ms = 0, payload = {}) {
    const t = Math.max(0, Number(ms) || 0);
    switch (sequenceName) {
      case ANIM_SEQUENCES.VEIL_OPEN_AND_TUMBLE:
        openSluiceAndTumble(payload);
        if (t > 0 && motionProfile === 'full') {
          let rem = t;
          while (rem > 0) {
            const slice = Math.min(rem, 16);
            step(slice);
            rem -= slice;
          }
        }
        return getFrameState();
      case ANIM_SEQUENCES.VEIL_PAUSE_CLOSE:
        snapVeilClosed();
        return getFrameState();
      case ANIM_SEQUENCES.TRAY_ROTATE_90:
        if (rotAnim.active) {
          rotAnim.active = false;
          rotAnim.currentTheta = 0;
        }
        l2State = L2_STATES.RESTING_ALIGNED;
        rotate(payload.dir ?? 1);
        if (Number.isFinite(payload.thetaRad) && motionProfile === 'full') {
          rotAnim.currentTheta = payload.thetaRad;
          rotAnim.elapsedMs = Math.round(KINEMATICS.TRAY_ROTATE_90_MS * (Math.abs(payload.thetaRad) / (Math.PI * 0.5)));
        } else if (t > 0 && motionProfile === 'full') {
          step(Math.min(t, KINEMATICS.TRAY_ROTATE_90_MS));
        }
        return getFrameState();
      case ANIM_SEQUENCES.LAST_LIGHT_ENTRY_GLINT:
        triggerLastLightEntry(payload.untouchedVeins || veinIndices);
        if (t > 0 && motionProfile === 'full') {
          let rem = t;
          while (rem > 0) {
            const slice = Math.min(rem, 50);
            step(slice);
            rem -= slice;
          }
        }
        return getFrameState();
      case ANIM_SEQUENCES.WORD_CLAIM_CONFIRM:
        triggerWordClaim(payload);
        if (t > 0) {
          let rem = t;
          while (rem > 0) {
            const slice = Math.min(rem, 20);
            step(slice);
            rem -= slice;
          }
        }
        return getFrameState();
      case ANIM_SEQUENCES.REJECTION_MICRO_POSES:
        triggerRejection(payload.kind || 'not_in_dict', payload.path || [0, 1], payload.cubes || []);
        if (t > 0) step(Math.min(t, 120));
        return getFrameState();
      case ANIM_SEQUENCES.ASSAY_PATH_CASCADE:
        startAssayPathCascade(payload.path || [0, 1, 2], payload);
        if (t > 0) {
          let rem = t;
          while (rem > 0) {
            const slice = Math.min(rem, 20);
            step(slice);
            rem -= slice;
          }
        }
        return getFrameState();
      default:
        return getFrameState();
    }
  }

  // Compute exact pose for logical cube index `idx` (strictly RC-01 & 0% glyph distortion enforced)
  function getCubePose(idx) {
    const pose = {
      offsetX: 0,
      offsetY: 0,
      zLift: 0,
      bevelScaleX: 1.0,
      bevelScaleY: 1.0,
      glyphScaleX: 1.0, // ALWAYS 1.0 (CD-WF4-01)
      glyphScaleY: 1.0, // ALWAYS 1.0 (CD-WF4-01)
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      shadowAlpha: 1.0,
      rimSignal: null, // ERR-02 dark mineral on-quartz signal override
      pocketEcho: false, // ERR-02 #EDEAE2 dark-pocket echo for Already Claimed
      brillianceHold: false,
      veinGleamProgress: -1,
    };

    // 1. Tumble descent (pre-play, not constrained to active-play 1.5px altitude)
    if (veilAnim.active && motionProfile === 'full') {
      const localElapsed = veilAnim.elapsedMs - veilAnim.cubeStartMs[idx];
      const tb = evalCubeTumble(localElapsed);
      pose.zLift = tb.zLift;
      pose.bevelScaleX = tb.bevelScaleX;
      pose.bevelScaleY = tb.bevelScaleY;
      // 315° NW key light casts SE shadow (+0.707*z, +0.707*z, alpha 1.0 -> 0.72 at z=3px)
      pose.shadowOffsetX = 0.707 * tb.zLift;
      pose.shadowOffsetY = 0.707 * tb.zLift;
      pose.shadowAlpha = 1.0 - 0.28 * (tb.zLift / 3.0);
      return pose;
    }

    // 2. Active-Head -1.5px Y lift & prior-head / peel settle (ERR-06, RC-01)
    if (trace.headIdx === idx) {
      pose.offsetY = KINEMATICS.activeHeadLiftPx; // strictly -1.5px Y at 1.00x scale
      pose.shadowOffsetX = 0.45;
      pose.shadowOffsetY = 0.45;
    } else if (trace.settling.has(idx)) {
      const s = trace.settling.get(idx);
      const u = clamp01(s.elapsedMs / s.durationMs);
      const eased = s.durationMs === KINEMATICS.CUBE_BACKTRACK_PEEL_MS ? easeOutQuad(u) : easeOutCubic(u);
      pose.offsetY = s.startOffsetY * (1 - eased);
    }

    // 3. Per-cube L4 additive feedback FX
    const fx = cubeFx.get(idx);
    if (fx && fx.delayMs <= 0) {
      const preemptWeight = fx.preempting ? 1 - clamp01(fx.preemptElapsedMs / KINEMATICS.PREEMPT_BLEND_MS) : 1;

      if (fx.kind === 'claim_confirm') {
        const u = clamp01(fx.elapsedMs / fx.durationMs);
        if (motionProfile === 'reduced') {
          pose.rimSignal = {
            kind: fx.isSpecimen && !fx.isBridge ? 'specimen_rim' : 'reduced_claim_inner',
            color: fx.isSpecimen && !fx.isBridge
              ? ON_QUARTZ_SIGNALS.specimenOuterBevelPulse // #7A3B34
              : ON_QUARTZ_SIGNALS.reducedMotionClaimInnerBevel, // #174A54
          };
        } else {
          // Anticipation -> Crest pop (<= 1.03x + <= 0.6px lift <= 1.47px) -> Brilliance Hold -> Settle
          const antFrac = fx.tier === 3 ? 0.086 : fx.tier === 2 ? 0.083 : 0.1;
          const crestEnd = antFrac + 0.26;
          const holdEnd = crestEnd + (fx.holdMs / fx.durationMs);
          if (u < antFrac) {
            const p = u / antFrac;
            const pinch = 1 - 0.015 * Math.sin(Math.PI * p) * preemptWeight;
            pose.bevelScaleX = pinch;
            pose.bevelScaleY = pinch;
          } else if (u < crestEnd) {
            const p = easeOutQuad((u - antFrac) / (crestEnd - antFrac));
            const s = 1 + 0.028 * p * preemptWeight;
            pose.bevelScaleX = s;
            pose.bevelScaleY = s;
            pose.zLift = 0.6 * p * preemptWeight;
          } else if (u < holdEnd) {
            const s = 1 + 0.028 * preemptWeight;
            pose.bevelScaleX = s;
            pose.bevelScaleY = s;
            pose.zLift = 0.6 * preemptWeight;
            pose.brillianceHold = true;
          } else {
            const p = easeOutQuad((u - holdEnd) / Math.max(0.01, 1 - holdEnd));
            const s = 1 + 0.028 * (1 - p) * preemptWeight;
            pose.bevelScaleX = s;
            pose.bevelScaleY = s;
            pose.zLift = 0.6 * (1 - p) * preemptWeight;
          }
        }

        // Specimen dark mineral outer-bevel rim pulse (#7A3B34, staggered +95ms on combined Vein+Specimen)
        if (fx.isSpecimen && fx.elapsedMs >= fx.specimenPulseDelayMs) {
          const spElapsed = fx.elapsedMs - fx.specimenPulseDelayMs;
          if (spElapsed < fx.specimenPulseDurationMs) {
            pose.rimSignal = {
              kind: 'specimen_rim',
              color: ON_QUARTZ_SIGNALS.specimenOuterBevelPulse, // #7A3B34
              alpha: 1 - easeOutQuad(spElapsed / fx.specimenPulseDurationMs) * 0.45,
            };
          }
        }
      } else if (fx.kind === 'reject_too_short') {
        const u = clamp01(fx.elapsedMs / fx.durationMs);
        if (motionProfile === 'reduced') {
          pose.rimSignal = {
            kind: 'too_short_rim',
            color: ON_QUARTZ_SIGNALS.tooShortReducedMotionRim, // #574332
          };
        } else {
          // 80ms +1.5px Y cedar tap at 1.00x scale
          pose.offsetY += 1.5 * Math.sin(Math.PI * u) * preemptWeight;
        }
      } else if (fx.kind === 'reject_already_claimed') {
        const u = clamp01(fx.elapsedMs / fx.durationMs);
        // ERR-02 Signal #5: dark #2B2A27 inner double-outline + #EDEAE2 dark-pocket echo
        pose.rimSignal = {
          kind: 'already_claimed_double',
          color: ON_QUARTZ_SIGNALS.alreadyClaimedInnerOutline, // #2B2A27
        };
        pose.pocketEcho = true;
        if (motionProfile === 'full') {
          // 0px horizontal + twin vertical hop at 0ms (-1.0px) and +68ms (-0.7px)
          const tMs = fx.elapsedMs;
          let hop = 0;
          if (tMs < 46) {
            hop = -1.0 * Math.sin(Math.PI * (tMs / 46));
          } else if (tMs >= KINEMATICS.REJECTION_DOUBLE_KNOCK_MS && tMs < 110) {
            hop = -0.7 * Math.sin(Math.PI * ((tMs - KINEMATICS.REJECTION_DOUBLE_KNOCK_MS) / 42));
          }
          pose.offsetY += hop * preemptWeight;
        }
      } else if (fx.kind === 'reject_not_in_dict') {
        const u = clamp01(fx.elapsedMs / fx.durationMs);
        if (motionProfile === 'reduced') {
          pose.rimSignal = {
            kind: 'off_dict_rim',
            color: SEMANTIC_CHANNELS.offDictShale.seamColor, // #6E726B
          };
        } else {
          // 115ms <= ±1.5px damped horizontal shale shake at strictly 1.00x scale (RC-05)
          const damp = Math.exp(-3.0 * u);
          pose.offsetX += 1.5 * damp * Math.sin(2.5 * Math.PI * u) * preemptWeight;
          pose.bevelScaleX = 1.0;
          pose.bevelScaleY = 1.0;
        }
      }
    }

    // 4. Assay path cascade pop (strictly 1.00x on <56px Assay cubes per ERR-06)
    if (renderMode === RENDER_MODES.ASSAY_REVIEW && assay.cascadeActive && assay.cascadePath.length > 0) {
      const pathPos = assay.cascadePath.indexOf(idx);
      if (pathPos >= 0 && cubeSize >= MICRO_ANATOMY.compactAssayMaxCubePx && motionProfile === 'full') {
        const segStart = pathPos / Math.max(1, assay.cascadePath.length);
        const localU = clamp01((assay.cascadeProgress - segStart) * assay.cascadePath.length);
        const pop = Math.sin(Math.PI * localU);
        const extra = (KINEMATICS.ASSAY_CASCADE_SCALE_LARGE - 1) * pop;
        pose.bevelScaleX = 1 + extra;
        pose.bevelScaleY = 1 + extra;
      }
    }

    // 5. Frame-1 Vein Gleam & One-Shot Last-Light Vein Glint (Z-Layer 5 rim-locked)
    if (ruleset !== 'classic' && veinIndices.includes(idx) && motionProfile === 'full') {
      if (frame1VeinGleam.active) {
        pose.veinGleamProgress = clamp01(frame1VeinGleam.elapsedMs / frame1VeinGleam.durationMs);
      } else if (lastLight.active && lastLight.untouchedVeins.has(idx)) {
        pose.veinGleamProgress = clamp01(lastLight.elapsedMs / lastLight.glintDurationMs);
      }
    }

    return enforceRc01Pose(pose, gridSize, cubeSize);
  }

  // Explicitly excludes ambient Title sun-dapple & Visit-1 idle ghost-trace (WF-4 §2A, LESSONS.md:61)
  function isIdle() {
    if (veilAnim.active || rotAnim.active) return false;
    if (frame1VeinGleam.active) return false;
    if (brassGleam.active) return false;
    if (lastLight.active) return false;
    if (trace.settling.size > 0) return false;
    if (cubeFx.size > 0 || seamClaimFx !== null || seamRejectionFx !== null) return false;
    if (rivalPip.active) return false;
    if (assay.dimActive || assay.showdownActive || assay.cascadeActive) return false;
    if (particles && particles.getActiveCount() > 0) return false;
    return true;
  }

  function getRotationRad() {
    return rotAnim.active ? rotAnim.currentTheta : 0;
  }

  function getRotationScale() {
    return rotAnim.active ? rotationScale(rotAnim.currentTheta) : 1.0;
  }

  function getCornerRigAlpha() {
    return rotAnim.active ? computeRotationCornerAlpha(rotAnim.currentTheta) : 1.0;
  }

  function getFrameState() {
    const thetaRad = getRotationRad();
    const isAssay = renderMode === RENDER_MODES.ASSAY_REVIEW;
    const activeVeinHits = ruleset === 'classic'
      ? 0
      : trace.path.reduce((acc, idx) => acc + (veinIndices.includes(idx) ? 1 : 0), 0);
    const assayVeinHits = ruleset === 'classic'
      ? 0
      : assay.cascadePath.reduce((acc, idx) => acc + (veinIndices.includes(idx) ? 1 : 0), 0);
    const veiledNow = isVeiled();
    const routeOverlay = resolveActiveRouteOverlay({
      veiled: veiledNow,
      isAssay,
      activePath: trace.path,
      activeVeinHits,
      assayPath: assay.cascadePath,
      assayVeinHits,
      assayIsSpecimen: assay.cascadeIsSpecimen,
      seamClaimFx,
      seamRejectionFx,
      ghostTraceActive: ghostTrace.active,
      ghostTracePath: ghostTrace.path,
      traceGeneration,
    });
    return {
      l2State,
      renderMode,
      motionProfile,
      lightLock,
      clockMode,
      artFallback,
      ruleset,
      gridSize,
      cubeSize,
      veiled: veiledNow,
      veilOpenProgress: veilAnim.openProgress,
      latchOffsetY: veilAnim.latchOffsetY,
      inputBufferOpen: veilAnim.inputBufferOpen,
      rotation,
      acceptedRotation,
      compassOrientation,
      turnGen,
      rotating: rotAnim.active,
      thetaRad,
      gridScale: rotationScale(thetaRad),
      cornerRigAlpha: computeRotationCornerAlpha(thetaRad),
      trayShakeX: KINEMATICS.activeTrayShakePx, // strictly 0 (CD-WF4-03)
      trayShakeY: KINEMATICS.activeTrayShakePx, // strictly 0 (CD-WF4-03)
      lastLightEnabled: lastLight.enabled,
      lastLightRimAlpha: lastLight.enabled ? lastLight.rimAlpha : 0,
      lastLightCubeTint: LIGHTING.lastLightCubeTint, // strictly 0.0 (CD-WF3-06)
      lastLightUntouchedVeins: lastLight.enabled ? [...lastLight.untouchedVeins] : [],
      lastLightGlintOnly: Boolean(
        lastLight.active &&
        !veilAnim.active &&
        !rotAnim.active &&
        !frame1VeinGleam.active &&
        !brassGleam.active &&
        trace.settling.size === 0 &&
        cubeFx.size === 0 &&
        seamClaimFx === null &&
        seamRejectionFx === null &&
        !rivalPip.active &&
        !assay.dimActive &&
        !assay.showdownActive &&
        !assay.cascadeActive &&
        (!particles || particles.getActiveCount() === 0),
      ),
      tracePath: [...trace.path],
      headIdx: trace.headIdx,
      leadStub: trace.leadStub ? { ...trace.leadStub } : null,
      traceGeneration,
      routeOverlay,
      seamClaimFx: seamClaimFx ? { ...seamClaimFx } : null,
      seamRejectionFx: seamRejectionFx ? { ...seamRejectionFx } : null,
      rivalPip: rivalPip.active
        ? computeRivalPipPose(rivalPip.rivalId, rivalPip.elapsedMs, motionProfile)
        : computeRivalPipPose(rivalPip.rivalId, -1, motionProfile),
      assayTrayDimmed: assay.trayDimmed,
      assayDimProgress: assay.dimProgress,
      assayShowdownActive: assay.showdownActive,
      assayShowdownStrideMs: assay.showdownStrideMs,
      assayCascadePath: [...assay.cascadePath],
      assayCascadeProgress: assay.cascadeProgress,
      assayCascadeIsSpecimen: assay.cascadeIsSpecimen,
      ghostTraceActive: ghostTrace.active,
      ghostTracePath: [...ghostTrace.path],
      ghostTraceElapsedMs: ghostTrace.elapsedMs,
      brassGleamProgress: brassGleam.active ? clamp01(brassGleam.elapsedMs / brassGleam.durationMs) : -1,
      idle: isIdle(),
    };
  }

  return {
    configure,
    attachParticles,
    setMotionProfile,
    setRenderMode,
    setClockMode,
    setArtFallback,
    openSluiceAndTumble,
    snapVeilClosed,
    openFromPause,
    rotate,
    settleRotation,
    setTraceChain,
    setLeadStub,
    clearLeadStub,
    retireAttemptMarks,
    triggerWordClaim,
    triggerRejection,
    triggerLastLightEntry,
    clearLastLight,
    triggerFrame1VeinGleam,
    triggerBrassGleam,
    triggerRivalPip,
    startAssayReview,
    setAssayTrayDimmed,
    startAssayPathCascade,
    cancelAllCeremonies,
    setGhostTrace,
    step,
    animAt,
    getCubePose,
    getFrameState,
    isVeiled,
    isRotating: () => rotAnim.active,
    isIdle,
    getRotation: () => rotation,
    getAcceptedRotation: () => acceptedRotation,
    getCompassOrientation: () => compassOrientation,
    getTurnGen: () => turnGen,
    getRotationRad,
    getRotationScale,
    getCornerRigAlpha,
    getLandingTimestamps: () => [...veilAnim.landingTimestampsMs],
  };
}

// ── W3-S2-09 / W6-S6-13 Tumble Phase Telemetry & Benchmark Coverage Gate ──────
export function createTumblePhaseTracker() {
  let state = {
    airborneObserved: false,
    firstImpactObserved: false,
    secondBounceObserved: false,
    settledObserved: false,
    skipped: false,
    reducedMotion: false,
    airborneFrameCount: 0,
    impactFrameCount: 0,
    bounce2FrameCount: 0,
    launchTimestampMs: null,
    firstImpactTimestampMs: null,
    secondBounceTimestampMs: null,
    settledTimestampMs: null,
  };
  let minStartMs = 0;
  let minBounce1Ms = 0;
  let minBounce2Ms = 0;
  let maxSettleMs = 0;

  function begin(plan, nowMs = 0) {
    const cubes = Array.isArray(plan?.cubes) ? plan.cubes : [];
    let sMin = Infinity;
    let b1Min = Infinity;
    let b2Min = Infinity;
    let endMax = 0;
    for (let i = 0; i < cubes.length; i++) {
      const c = cubes[i];
      const st = Number.isFinite(c.startMs) ? c.startMs : (Number.isFinite(c.delayMs) ? c.delayMs : 0);
      const b1 = Number.isFinite(c.bounce1AtMs) ? c.bounce1AtMs : (Number.isFinite(c.landMs) ? c.landMs : 350);
      const b2 = Number.isFinite(c.bounce2AtMs) ? c.bounce2AtMs : (b1 + 120);
      const se = Number.isFinite(c.settleAtMs) ? c.settleAtMs : (Number.isFinite(c.settleMs) ? c.settleMs : (plan?.durationMs || 820));
      if (st < sMin) sMin = st;
      if (b1 < b1Min) b1Min = b1;
      if (b2 < b2Min) b2Min = b2;
      if (se > endMax) endMax = se;
    }
    minStartMs = Number.isFinite(sMin) ? sMin : 0;
    minBounce1Ms = Number.isFinite(b1Min) ? b1Min : 300;
    minBounce2Ms = Number.isFinite(b2Min) ? b2Min : 480;
    maxSettleMs = endMax > 0 ? endMax : (plan?.durationMs || 820);
    const ts = Number.isFinite(nowMs) ? Math.round(nowMs) : 0;
    state = {
      airborneObserved: false,
      firstImpactObserved: false,
      secondBounceObserved: false,
      settledObserved: false,
      skipped: false,
      reducedMotion: false,
      airborneFrameCount: 0,
      impactFrameCount: 0,
      bounce2FrameCount: 0,
      launchTimestampMs: ts,
      firstImpactTimestampMs: null,
      secondBounceTimestampMs: null,
      settledTimestampMs: null,
    };
  }

  function observe(prevElapsedMs, currElapsedMs, nowMs = 0) {
    const prev = Math.max(0, Number(prevElapsedMs) || 0);
    const curr = Math.max(prev, Number(currElapsedMs) || 0);
    const ts = Number.isFinite(nowMs) ? Math.round(nowMs) : 0;

    // Airborne window: interval intersects (minStartMs, minBounce1Ms)
    if (curr > minStartMs && prev < minBounce1Ms) {
      state.airborneObserved = true;
      state.airborneFrameCount++;
    }
    // First impact window: interval reaches or crosses minBounce1Ms before minBounce2Ms (or spans across minBounce1Ms)
    if (curr >= minBounce1Ms && prev < minBounce2Ms) {
      if (!state.firstImpactObserved) state.firstImpactTimestampMs = ts;
      state.firstImpactObserved = true;
      state.impactFrameCount++;
    }
    // Second bounce window: interval reaches or crosses minBounce2Ms before full settle
    if (curr >= minBounce2Ms && prev < maxSettleMs) {
      if (!state.secondBounceObserved) state.secondBounceTimestampMs = ts;
      state.secondBounceObserved = true;
      state.bounce2FrameCount++;
    }
  }

  function complete(nowMs = 0, { skipped = false, reducedMotion = false } = {}) {
    const ts = Number.isFinite(nowMs) ? Math.round(nowMs) : 0;
    state.skipped = Boolean(skipped);
    state.reducedMotion = Boolean(reducedMotion);
    if (skipped) {
      state.settledObserved = false;
      state.settledTimestampMs = ts;
      return;
    }
    state.settledObserved = true;
    state.settledTimestampMs = ts;
  }

  function snapshot() {
    return { ...state };
  }

  return { begin, observe, complete, snapshot };
}

export function evaluatePhaseCoverageGate(record, opts = {}) {
  const missingPhases = [];
  const r = record && typeof record === 'object' ? record : {};
  const requireTiming = opts.requireTiming !== false;
  const maxSteadyTaskMs = Number.isFinite(opts.maxSteadyTaskMs) ? opts.maxSteadyTaskMs : 4.0;
  const maxPeakTaskMs = Number.isFinite(opts.maxPeakTaskMs) ? opts.maxPeakTaskMs : 8.0;
  const maxActiveDraws = Number.isFinite(opts.maxActiveDraws) ? opts.maxActiveDraws : 90;

  const ul = r.unskippedLaunch;
  if (!ul || typeof ul !== 'object') {
    missingPhases.push('unskippedLaunch');
  } else {
    if (!ul.airborneObserved) missingPhases.push('unskippedLaunch:airborne');
    if (!ul.firstImpactObserved) missingPhases.push('unskippedLaunch:firstImpact');
    if (!ul.secondBounceObserved) missingPhases.push('unskippedLaunch:secondBounce');
    if (!ul.settledObserved) missingPhases.push('unskippedLaunch:settled');
    if (ul.skipped !== false) missingPhases.push('unskippedLaunch:not_skipped');
    if (
      Number.isFinite(ul.launchTimestampMs)
      && Number.isFinite(ul.firstImpactTimestampMs)
      && Number.isFinite(ul.secondBounceTimestampMs)
      && Number.isFinite(ul.settledTimestampMs)
    ) {
      if (
        !(ul.launchTimestampMs <= ul.firstImpactTimestampMs
          && ul.firstImpactTimestampMs <= ul.secondBounceTimestampMs
          && ul.secondBounceTimestampMs <= ul.settledTimestampMs)
      ) {
        missingPhases.push('unskippedLaunch:timestampOrder');
      }
    } else {
      missingPhases.push('unskippedLaunch:timestamps');
    }
  }

  const es = r.explicitSkip;
  if (!es || typeof es !== 'object') {
    missingPhases.push('explicitSkip');
  } else {
    if (!es.skipped) missingPhases.push('explicitSkip:skipped');
    if (!es.settledImmediate) missingPhases.push('explicitSkip:settledImmediate');
    if (!es.openingInputRetained) missingPhases.push('explicitSkip:openingInputRetained');
  }

  const hw = r.hintWindow;
  if (!hw || typeof hw !== 'object') {
    missingPhases.push('hintWindow');
  } else {
    if (!hw.triggered) missingPhases.push('hintWindow:triggered');
    if (!hw.finite) missingPhases.push('hintWindow:finite');
    if (!(Number.isFinite(hw.cueStartMs) && Number.isFinite(hw.cueEndMs) && hw.cueEndMs >= hw.cueStartMs)) {
      missingPhases.push('hintWindow:timestamps');
    }
  }

  const br = r.bridgeRelease;
  if (!br || typeof br !== 'object') {
    missingPhases.push('bridgeRelease');
  } else {
    if (!br.held3xBridge) missingPhases.push('bridgeRelease:held3xBridge');
    if (!br.directionReversal) missingPhases.push('bridgeRelease:directionReversal');
    if (br.singleReleasePoints !== 6) missingPhases.push('bridgeRelease:singleReleasePoints');
    if (br.claimedCount !== 1) missingPhases.push('bridgeRelease:claimedCount');
    if (br.duplicateIgnored === false) missingPhases.push('bridgeRelease:duplicateIgnored');
  }

  const ac = r.abruptCover;
  if (!ac || typeof ac !== 'object') {
    missingPhases.push('abruptCover');
  } else {
    if (!ac.veiledImmediate) missingPhases.push('abruptCover:veiledImmediate');
    if (!ac.resumedCleanly) missingPhases.push('abruptCover:resumedCleanly');
    if (!ac.assayInspected) missingPhases.push('abruptCover:assayInspected');
  }

  const si = r.settledIdle;
  if (!si || typeof si !== 'object') {
    missingPhases.push('settledIdle');
  } else {
    if (si.rafTicksDelta !== 0) missingPhases.push('settledIdle:rafTicksZero');
    if (si.rafArmed !== false) missingPhases.push('settledIdle:rafDisarmed');
  }

  const timingFailures = [];
  if (requireTiming) {
    if (Number.isFinite(r.steadyTaskMs) && r.steadyTaskMs > maxSteadyTaskMs) {
      timingFailures.push(`steadyTaskMs:${r.steadyTaskMs}>${maxSteadyTaskMs}`);
    }
    if (Number.isFinite(r.peakTaskMs) && r.peakTaskMs > maxPeakTaskMs) {
      timingFailures.push(`peakTaskMs:${r.peakTaskMs}>${maxPeakTaskMs}`);
    }
  }
  if (Number.isFinite(r.drawCalls) && r.drawCalls > maxActiveDraws) {
    timingFailures.push(`drawCalls:${r.drawCalls}>${maxActiveDraws}`);
  }
  if (Number.isFinite(r.webglWarnings) && r.webglWarnings > 0) {
    timingFailures.push(`webglWarnings:${r.webglWarnings}`);
  }
  if (Number.isFinite(r.contextLostCount) && r.contextLostCount > 0) {
    timingFailures.push(`contextLostCount:${r.contextLostCount}`);
  }

  return {
    ok: missingPhases.length === 0 && timingFailures.length === 0,
    missingPhases,
    timingFailures,
  };
}


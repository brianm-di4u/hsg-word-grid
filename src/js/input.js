// Dual-Phase Swept Pointer Input, Tap-Only Tremor Assist, Touch Dedup & 0:00.0 Expiry Guards.
// Authoritative spec: WF-1 §5, WF-4 §2, WF-5 §5A, WF-6 ERR-04/ERR-08/ERR-10,
// CD-WF1-12/13, CD-WF3-12, CD-WF4-04, CD-WF6-03, CD-WF6-07.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { GRID_CONFIGS, INPUT_GUARDS, LAYOUT } from './config.js';
import { gameClock } from './clock.js';
import {
  areAdjacent,
  expandedPathLength,
  getNeighbors,
  logicalToVisualIndex,
  normalizeFace,
  normalizeRotation,
  pathToWord,
  visualToLogicalIndex,
} from './board.js';
import { getCellRects } from './render.js';
import { inverseGridPivotPoint } from './rig.js';

export const L3_INPUT_STATES = Object.freeze({
  INPUT_IDLE: 'INPUT_IDLE',
  POINTER_DOWN_PENDING: 'POINTER_DOWN_PENDING',
  DRAG_TRACE_ACTIVE: 'DRAG_TRACE_ACTIVE',
  TAP_CHAIN_ACTIVE: 'TAP_CHAIN_ACTIVE',
  KEYBOARD_TYPE_ACTIVE: 'KEYBOARD_TYPE_ACTIVE',
  KEYBOARD_CURSOR_ACTIVE: 'KEYBOARD_CURSOR_ACTIVE',
  ASSAY_INSPECT_ONLY: 'ASSAY_INSPECT_ONLY',
});

const COS_DIAG_CONE = Math.cos((INPUT_GUARDS.dragDiagonalConeHalfDeg * Math.PI) / 180); // cos(20 deg)

// ── Feature-Guarded Coalesced Pointer Events (WF-6 §3C.4, CD-WF6-08) ─────────
export function getCoalescedPointerEvents(evt) {
  if (!evt) return [];
  if (typeof evt.getCoalescedEvents === 'function') {
    const list = evt.getCoalescedEvents();
    if (list && list.length > 0) return Array.from(list);
  }
  return [evt];
}

// ── Geometry Helpers ─────────────────────────────────────────────────────────
export function computeDragDeadzonePx(cubeSize) {
  const s = Math.max(1, Number(cubeSize) || 58);
  return Math.max(
    INPUT_GUARDS.dragDeadzoneMinPx,
    Math.min(INPUT_GUARDS.dragDeadzoneMaxPx, s * INPUT_GUARDS.dragDeadzoneRatio),
  );
}

export function pointToSegmentInfo(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    return { dist: Math.hypot(px - ax, py - ay), t: 0, cx: ax, cy: ay };
  }
  const rawT = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { dist: Math.hypot(px - cx, py - cy), t, cx, cy };
}

function toUnrotatedLocal(x, y, layout, rotTransform) {
  if (rotTransform && Math.abs(rotTransform.thetaRad) > 1e-5) {
    return inverseGridPivotPoint(
      x,
      y,
      layout.pivotX,
      layout.pivotY,
      rotTransform.thetaRad,
      rotTransform.gridScale,
    );
  }
  return { x, y };
}

// Phase 1 — Initial pointerdown / Tap-to-Chain: 100% cell bounds, 0px dead margin (WF-1 §5, WF-4 §2D)
export function hitTestPhase1Cell(localX, localY, layout, rotation = 0, rotTransform = null) {
  if (!layout) return null;
  const pt = toUnrotatedLocal(localX, localY, layout, rotTransform);
  const rects = getCellRects(layout);
  const rot = normalizeRotation(rotation);
  const n = layout.gridSize;

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (pt.x >= r.x && pt.x <= r.x + r.width && pt.y >= r.y && pt.y <= r.y + r.height) {
      return {
        vr: r.vr,
        vc: r.vc,
        vIdx: r.vIdx,
        logicalIdx: visualToLogicalIndex(r.vIdx, n, rot),
        cx: r.cx,
        cy: r.cy,
        x: r.x,
        y: r.y,
        size: r.size,
      };
    }
  }
  return null;
}

// Phase 2 — Swept Coalesced Diagonal Corridor & 45ms PointerEvent.timeStamp Peel Hysteresis
// Instantaneous step vector ONLY (zero smoothed-velocity lag, zero cos>=0.78 lock — CD-WF4-04).
export function evaluateSweptDragStep(params = {}) {
  const {
    prevPos,
    currPos,
    chain,
    layout,
    rotation = 0,
    rotTransform = null,
    sampleTs = 0,
    lastChainChangeTs = -Infinity,
  } = params;

  if (!layout || !Array.isArray(chain) || chain.length === 0 || !prevPos || !currPos) {
    return { action: 'none' };
  }

  const n = layout.gridSize;
  const rot = normalizeRotation(rotation);
  const rects = getCellRects(layout);
  const S = layout.cubeSize;

  const prev = toUnrotatedLocal(prevPos.x, prevPos.y, layout, rotTransform);
  const curr = toUnrotatedLocal(currPos.x, currPos.y, layout, rotTransform);
  const vx = curr.x - prev.x;
  const vy = curr.y - prev.y;
  const vLen = Math.hypot(vx, vy);

  const headLogical = chain[chain.length - 1];
  const headVIdx = logicalToVisualIndex(headLogical, n, rot);
  const headRect = rects[headVIdx];
  if (!headRect) return { action: 'none' };

  // 1. Check 1-step backtrack peel onto penultimate cube (r_peel = 0.33 * S, 45ms PointerEvent.timeStamp debounce)
  if (chain.length >= 2) {
    const penLogical = chain[chain.length - 2];
    const penVIdx = logicalToVisualIndex(penLogical, n, rot);
    const penRect = rects[penVIdx];
    const peelRadius = INPUT_GUARDS.dragPeelRadiusRatio * S; // 0.33 * S
    const currDistToPen = Math.hypot(curr.x - penRect.cx, curr.y - penRect.cy);
    const segToPen = pointToSegmentInfo(penRect.cx, penRect.cy, prev.x, prev.y, curr.x, curr.y);
    const movingTowardPen =
      vLen > 0.5 && (vx * (penRect.cx - headRect.cx) + vy * (penRect.cy - headRect.cy)) > 0;

    if (currDistToPen <= peelRadius || (movingTowardPen && segToPen.dist <= peelRadius)) {
      const elapsedSinceChange = sampleTs - lastChainChangeTs;
      if (elapsedSinceChange < INPUT_GUARDS.dragPeelHysteresisMs) {
        return { action: 'peel_debounced', elapsedSinceChange };
      }
      return {
        action: 'peel',
        removedLogical: headLogical,
        nextHeadLogical: penLogical,
        t: segToPen.t,
        hitPoint: { x: segToPen.cx, y: segToPen.cy },
      };
    }
  }

  // 2. Collect unused 8-way neighbors of headLogical
  const usedSet = new Set(chain);
  const adj = getNeighbors(n)[headLogical];
  const candidates = [];
  let diagonalBiasActive = false;

  for (let i = 0; i < adj.length; i++) {
    const nbLogical = adj[i];
    if (usedSet.has(nbLogical)) continue;
    const nbVIdx = logicalToVisualIndex(nbLogical, n, rot);
    const nbRect = rects[nbVIdx];
    const isDiagonal = nbRect.vr !== headRect.vr && nbRect.vc !== headRect.vc;
    candidates.push({ nbLogical, nbVIdx, nbRect, isDiagonal });

    // Check instantaneous direction within ±20 deg of an unused diagonal neighbor (WF-4 §2D)
    if (isDiagonal && vLen > 0.5) {
      const toDiagFromHeadX = nbRect.cx - headRect.cx;
      const toDiagFromHeadY = nbRect.cy - headRect.cy;
      const dHeadLen = Math.hypot(toDiagFromHeadX, toDiagFromHeadY);
      const cosHead = dHeadLen > 1e-6 ? (vx * toDiagFromHeadX + vy * toDiagFromHeadY) / (vLen * dHeadLen) : -1;

      const toDiagFromPrevX = nbRect.cx - prev.x;
      const toDiagFromPrevY = nbRect.cy - prev.y;
      const dPrevLen = Math.hypot(toDiagFromPrevX, toDiagFromPrevY);
      const cosPrev = dPrevLen > 1e-6 ? (vx * toDiagFromPrevX + vy * toDiagFromPrevY) / (vLen * dPrevLen) : -1;

      if (cosHead >= COS_DIAG_CONE || cosPrev >= COS_DIAG_CONE) {
        diagonalBiasActive = true;
      }
    }
  }

  // 3. Evaluate swept segment hits inside ~72% inset corridor:
  //    - Diagonal bias active -> orthogonal narrows to 0.31*S core, diagonal stays 0.38*S
  //    - Otherwise -> orthogonal 0.36*S (72% diameter), diagonal 0.38*S
  //    - NEVER rejects direct entry into any adjacent cell's 0.31*S core disk (CD-WF4-04)
  const orthoRadius =
    (diagonalBiasActive
      ? INPUT_GUARDS.dragOrthogonalRadiusRatio // 0.31 * S
      : INPUT_GUARDS.dragMidInsetRatio * 0.5) * S; // 0.36 * S
  const diagRadius = INPUT_GUARDS.dragDiagonalRadiusRatio * S; // 0.38 * S

  const hits = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const radius = c.isDiagonal ? diagRadius : orthoRadius;
    const seg = pointToSegmentInfo(c.nbRect.cx, c.nbRect.cy, prev.x, prev.y, curr.x, curr.y);
    if (seg.dist <= radius) {
      hits.push({
        logicalIdx: c.nbLogical,
        vIdx: c.nbVIdx,
        isDiagonal: c.isDiagonal,
        dist: seg.dist,
        normDist: seg.dist / radius,
        t: seg.t,
        hitPoint: { x: seg.cx, y: seg.cy },
      });
    }
  }

  if (hits.length === 0) return { action: 'none', diagonalBiasActive };

  hits.sort((a, b) => {
    if (Math.abs(a.t - b.t) > 0.04) return a.t - b.t;
    return a.normDist - b.normDist;
  });

  const best = hits[0];
  return {
    action: 'append',
    logicalIdx: best.logicalIdx,
    vIdx: best.vIdx,
    isDiagonal: best.isDiagonal,
    diagonalBiasActive,
    t: best.t,
    hitPoint: best.hitPoint,
  };
}

// ── Event-Scoped 350ms Click-Only Touch Dedup for DOM Buttons (ERR-04, CD-WF3-12) ──
// Suppresses ONLY synthesized follow-up 'click' within 350ms of touch 'pointerup'.
// NEVER throttles genuine consecutive 'pointerup' taps (instant 180° double-tap Rotate).
export function bindTouchDedupButton(buttonEl, handler, options = {}) {
  if (!buttonEl || typeof handler !== 'function') {
    return () => {};
  }
  const clock = options.clock || gameClock;
  const dedupMs =
    Number.isFinite(options.dedupMs) && options.dedupMs >= 0
      ? options.dedupMs
      : INPUT_GUARDS.touchClickDedupMs; // 350ms
  const shouldBlock = typeof options.shouldBlock === 'function' ? options.shouldBlock : null;
  const pressClass = options.pressClass === false ? null : (options.pressClass || 'is-pressed');

  let lastTouchUpMs = -Infinity;

  function setPressed(active) {
    if (!pressClass || !buttonEl.classList) return;
    if (active) buttonEl.classList.add(pressClass);
    else buttonEl.classList.remove(pressClass);
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setPressed(true);
  }

  function onPointerUp(e) {
    setPressed(false);
    const pt = e.pointerType || '';
    if (pt !== 'touch' && pt !== 'pen') return;
    if (shouldBlock && shouldBlock(e)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    lastTouchUpMs = clock.now();
    handler(e);
  }

  function onPointerCancel() {
    setPressed(false);
  }

  function onClick(e) {
    if (shouldBlock && shouldBlock(e)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    if (clock.now() - lastTouchUpMs < dedupMs) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    handler(e);
  }

  buttonEl.addEventListener('pointerdown', onPointerDown);
  buttonEl.addEventListener('pointerup', onPointerUp);
  buttonEl.addEventListener('pointercancel', onPointerCancel);
  buttonEl.addEventListener('click', onClick);

  return function unbind() {
    setPressed(false);
    buttonEl.removeEventListener('pointerdown', onPointerDown);
    buttonEl.removeEventListener('pointerup', onPointerUp);
    buttonEl.removeEventListener('pointercancel', onPointerCancel);
    buttonEl.removeEventListener('click', onClick);
  };
}

// ── Main L3 InputTraceFSM Controller ─────────────────────────────────────────
export function createInputController(options = {}) {
  const clock = options.clock || gameClock;
  const gridElement = options.gridElement || null;
  const ariaGrid = options.ariaGrid || null;
  const rig = options.rig || null;
  const callbacks = options.callbacks || {};

  let layout = options.layout || {
    gridSize: 4,
    outerPx: 336,
    bezelPx: 20,
    dividerPx: 4,
    innerSize: 296,
    cubeSize: 71,
    cellStride: 75,
    pivotX: 168,
    pivotY: 168,
  };
  let faces = Array.isArray(options.faces) ? options.faces.map(normalizeFace) : [];
  let veinIndices = Array.isArray(options.veinIndices) ? [...options.veinIndices] : [];
  let ruleset = options.ruleset === 'classic' ? 'classic' : 'quartz';
  let rotation = normalizeRotation(options.rotation || 0);
  let minLen = Number(options.minLen) || (GRID_CONFIGS[layout.gridSize]?.minLen ?? 3);

  let veiled = Boolean(options.veiled);
  let isAssay = Boolean(options.isAssay);
  let tapOnly = Boolean(options.tapOnly);

  let fsmState = isAssay ? L3_INPUT_STATES.ASSAY_INSPECT_ONLY : L3_INPUT_STATES.INPUT_IDLE;
  let prePointerDownFsmState = fsmState;
  let chain = [];

  // Pointer & Tap-Only tracking
  let activePointerId = null;
  let activePointerType = '';
  let downLogicalIdx = -1;
  let pointerDownPos = null;
  let lastDragPos = null;
  let lastChainChangeTs = -Infinity;
  let lastTapLogicalIdx = -1;
  let lastTapTs = -Infinity;
  let headAddedTs = -Infinity;
  let lastWrapperPointerUpMs = -Infinity;

  // Rotation & Tumble buffers (WF-4 §2C P1 & P4)
  let rotationStartedAtMs = -Infinity;
  let pendingRotatePointer = null;
  let pendingOpeningInput = null;

  // Symmetrical 0:00.0 Expiry Guard (ERR-10, CD-WF6-07)
  const expiryHeldPointerIds = new Set();
  let expiryTimestampMs = -Infinity;
  let lastExpiryPointerUpMs = -Infinity;
  let destroyed = false;

  function eventTimestamp(evt) {
    if (evt && Number.isFinite(evt.timeStamp) && evt.timeStamp > 0) {
      return evt.timeStamp;
    }
    return clock.now();
  }

  function getLocalCoords(evt) {
    if (Number.isFinite(evt.localX) && Number.isFinite(evt.localY)) {
      return { x: evt.localX, y: evt.localY };
    }
    if (gridElement && typeof gridElement.getBoundingClientRect === 'function') {
      const rect = gridElement.getBoundingClientRect();
      return {
        x: (Number(evt.clientX) || 0) - rect.left,
        y: (Number(evt.clientY) || 0) - rect.top,
      };
    }
    return { x: Number(evt.clientX) || 0, y: Number(evt.clientY) || 0 };
  }

  function getActiveRotTransform() {
    if (!rig || !rig.isRotating || !rig.isRotating()) return null;
    const frame = rig.getFrameState();
    return { thetaRad: frame.thetaRad || 0, gridScale: frame.gridScale || 1 };
  }

  function getRotationElapsedMs(rotTransform) {
    if (Number.isFinite(rotationStartedAtMs)) {
      return Math.max(0, clock.now() - rotationStartedAtMs);
    }
    if (rotTransform && Math.abs(rotTransform.thetaRad) > 0) {
      // easeSluiceRotate(100/160) ~= 0.933 -> map theta ratio cleanly when rig rotated externally
      const frac = Math.abs(rotTransform.thetaRad) / (Math.PI * 0.5);
      return frac >= 0.933 ? INPUT_GUARDS.rotatePointerBufferStartMs : 50;
    }
    return 0;
  }

  function emitChainChange(meta = {}) {
    const word = pathToWord(faces, chain);
    const expandedLen = expandedPathLength(faces, chain);
    if (rig && typeof rig.setTraceChain === 'function') {
      rig.setTraceChain(chain);
    }
    if (typeof callbacks.onChainChange === 'function') {
      callbacks.onChainChange({
        path: [...chain],
        word,
        expandedLength: expandedLen,
        fsmState,
        ...meta,
      });
    }
  }

  function releaseCaptureSafe(pointerId) {
    if (pointerId === null || pointerId === undefined) return;
    if (gridElement && typeof gridElement.releasePointerCapture === 'function') {
      try {
        gridElement.releasePointerCapture(pointerId);
      } catch {
        // Ignore if pointer capture was already released by browser
      }
    }
  }

  function resetPointerTracking() {
    activePointerId = null;
    activePointerType = '';
    downLogicalIdx = -1;
    pointerDownPos = null;
    lastDragPos = null;
  }

  function clearChain(reason = 'clear') {
    const hadChain = chain.length > 0;
    chain = [];
    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    if (!isAssay) fsmState = L3_INPUT_STATES.INPUT_IDLE;
    if (hadChain) {
      emitChainChange({ action: 'clear', reason });
      if (typeof callbacks.onClear === 'function') callbacks.onClear({ reason });
    }
    return hadChain;
  }

  // Claims active chain synchronously -> immediately re-arms INPUT_IDLE (0ms lockout!)
  function claimActiveChain(source = 'tap') {
    if (isAssay || veiled || chain.length === 0) return null;
    const submittedPath = [...chain];
    const word = pathToWord(faces, submittedPath);
    const expandedLength = expandedPathLength(faces, submittedPath);
    const validLength = expandedLength >= minLen;

    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    chain = [];
    fsmState = L3_INPUT_STATES.INPUT_IDLE;
    lastTapLogicalIdx = -1;
    headAddedTs = -Infinity;

    const payload = {
      path: submittedPath,
      word,
      expandedLength,
      minLen,
      validLength,
      source,
    };
    if (typeof callbacks.onClaim === 'function') {
      callbacks.onClaim(payload);
    }
    emitChainChange({ action: 'post_claim', source });
    return payload;
  }

  function claimFromTracePreview() {
    return claimActiveChain('trace_preview');
  }

  // Conflict-Free Tap-to-Chain & Tap-Only Tremor Assist (WF-4 §2D, ERR-04, ERR-08)
  function tapCube(logicalIdx, opts = {}) {
    if (veiled) return { action: 'ignored_veiled' };
    const n = layout.gridSize;
    if (!Number.isInteger(logicalIdx) || logicalIdx < 0 || logicalIdx >= n * n) {
      return { action: 'invalid_index' };
    }

    if (isAssay) {
      if (layout.cubeSize < LAYOUT.minAssayInteractiveCubePx) {
        return { action: 'assay_filter_below_44px' };
      }
      if (typeof callbacks.onAssayCubeFilter === 'function') {
        callbacks.onAssayCubeFilter(logicalIdx);
      }
      return { action: 'assay_filter', logicalIdx };
    }

    const ts = Number.isFinite(opts.ts) ? opts.ts : clock.now();
    const source = opts.source || 'tap';

    // ERR-04 Tap-Only 160ms same-cell tremor bounce dedup
    if (tapOnly && logicalIdx === lastTapLogicalIdx && ts - lastTapTs < INPUT_GUARDS.tapOnlyBounceDedupMs) {
      return { action: 'tap_only_bounce_dedup', logicalIdx, elapsedMs: ts - lastTapTs };
    }
    lastTapLogicalIdx = logicalIdx;
    lastTapTs = ts;

    // 1. Empty chain -> start 1-cube chain
    if (chain.length === 0) {
      chain = [logicalIdx];
      fsmState = source === 'keyboard_cursor' ? L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE : L3_INPUT_STATES.TAP_CHAIN_ACTIVE;
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'start', logicalIdx, source });
      return { action: 'start', path: [...chain] };
    }

    const head = chain[chain.length - 1];

    // 2. Tapping current head cube
    if (logicalIdx === head) {
      const expandedLen = expandedPathLength(faces, chain); // Qu = 2 (ERR-08)
      if (expandedLen >= minLen) {
        // ERR-04 Tap-Only requires >= 220ms settle before head-cube tap claims
        // (Primary Claim routes via >= 44px Trace Preview pill with 0ms settle)
        if (tapOnly && source !== 'keyboard_cursor' && ts - headAddedTs < INPUT_GUARDS.tapOnlyHeadClaimSettleMs) {
          return { action: 'tap_only_head_settle_wait', elapsedMs: ts - headAddedTs };
        }
        const claim = claimActiveChain(source);
        return { action: 'claim', claim };
      }
      // Under minLen -> peel 1 step (or clear if 1-cube chain)
      if (chain.length === 1) {
        clearChain('head_tap_under_minlen');
        return { action: 'clear' };
      }
      const removed = chain.pop();
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'peel', removedLogical: removed, source });
      if (typeof callbacks.onPeel === 'function') callbacks.onPeel({ removedLogical: removed, path: [...chain], source });
      return { action: 'peel', removedLogical: removed, path: [...chain] };
    }

    // 3. Tapping penultimate cube -> peel back 1 step
    if (chain.length >= 2 && logicalIdx === chain[chain.length - 2]) {
      const removed = chain.pop();
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'peel', removedLogical: removed, source });
      if (typeof callbacks.onPeel === 'function') callbacks.onPeel({ removedLogical: removed, path: [...chain], source });
      return { action: 'peel', removedLogical: removed, path: [...chain] };
    }

    // 4. Tapping unused 8-way adjacent cube -> append
    if (areAdjacent(head, logicalIdx, n) && !chain.includes(logicalIdx)) {
      chain.push(logicalIdx);
      fsmState = source === 'keyboard_cursor' ? L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE : L3_INPUT_STATES.TAP_CHAIN_ACTIVE;
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'append', logicalIdx, source });
      return { action: 'append', logicalIdx, path: [...chain] };
    }

    // 5. Tapping non-adjacent (or earlier non-penultimate) cube -> clear & anchor fresh 1-cube chain
    chain = [logicalIdx];
    fsmState = source === 'keyboard_cursor' ? L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE : L3_INPUT_STATES.TAP_CHAIN_ACTIVE;
    headAddedTs = ts;
    lastChainChangeTs = ts;
    emitChainChange({ action: 'reanchor', logicalIdx, source });
    return { action: 'reanchor', logicalIdx, path: [...chain] };
  }

  // ── Pointer Event Handlers (Attached to Permanent pointer-events: auto ARIA Grid) ──
  function beginPointerAt(localPos, pointerId, pointerType, evtTs) {
    const rotTransform = getActiveRotTransform();
    const hit = hitTestPhase1Cell(localPos.x, localPos.y, layout, rotation, rotTransform);
    if (!hit) return false;

    activePointerId = pointerId;
    activePointerType = pointerType || 'mouse';
    downLogicalIdx = hit.logicalIdx;
    pointerDownPos = { x: localPos.x, y: localPos.y };
    lastDragPos = { x: localPos.x, y: localPos.y };

    if (gridElement && typeof gridElement.setPointerCapture === 'function' && pointerId != null) {
      try {
        gridElement.setPointerCapture(pointerId);
      } catch {
        // Ignore synthetic event without active browser pointer
      }
    }

    if (!isAssay) {
      prePointerDownFsmState =
        fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING ? prePointerDownFsmState : fsmState;
      fsmState = L3_INPUT_STATES.POINTER_DOWN_PENDING;
    }
    return true;
  }

  function handlePointerDown(e) {
    if (destroyed) return;
    // Right-click clears active chain cleanly (WF-5 §5A.1)
    if (e.pointerType === 'mouse' && e.button === 2) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      clearChain('right_click');
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const localPos = getLocalCoords(e);
    const evtTs = eventTimestamp(e);

    // 190..240ms VEIL_OPEN_AND_TUMBLE input buffer (WF-4 §2C P4)
    if (veiled) {
      if (rig && rig.getFrameState && rig.getFrameState().inputBufferOpen) {
        pendingOpeningInput = {
          kind: 'pointerdown',
          localPos,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          evtTs,
        };
      }
      return;
    }

    // Only single-owner pointer at a time
    if (activePointerId !== null && activePointerId !== e.pointerId) return;

    if (typeof callbacks.onAnyUserInput === 'function') {
      callbacks.onAnyUserInput({ type: 'pointerdown', pointerType: e.pointerType });
    }

    // Mid-rotation [0..160ms] arbitration (CD-WF4-04):
    // [0..100ms] resolves via inverse-GridPivot immediately; [100..160ms] buffers 1 tap to snap on completion.
    const rotTransform = getActiveRotTransform();
    if (rotTransform && !isAssay) {
      const rotElapsed = getRotationElapsedMs(rotTransform);
      if (rotElapsed >= INPUT_GUARDS.rotatePointerBufferStartMs) {
        pendingRotatePointer = {
          localPos,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          evtTs,
        };
        return;
      }
    }

    beginPointerAt(localPos, e.pointerId, e.pointerType, evtTs);
  }

  function handlePointerMove(e) {
    if (destroyed || veiled || isAssay) return;
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    // Tap-Only tremor assist disables pointermove drag extension completely (WF-5 §5A.3)
    if (tapOnly) return;

    const samples = getCoalescedPointerEvents(e);
    const rotTransform = getActiveRotTransform();
    const deadzone = computeDragDeadzonePx(layout.cubeSize);

    for (let s = 0; s < samples.length; s++) {
      const sample = samples[s];
      const currPos = getLocalCoords(sample);
      const sampleTs = eventTimestamp(sample);

      if (fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING) {
        const distFromDown = Math.hypot(currPos.x - pointerDownPos.x, currPos.y - pointerDownPos.y);
        const hoverHit = hitTestPhase1Cell(currPos.x, currPos.y, layout, rotation, rotTransform);
        const enteredAdjacent =
          hoverHit && hoverHit.logicalIdx !== downLogicalIdx && areAdjacent(downLogicalIdx, hoverHit.logicalIdx, layout.gridSize);

        if (distFromDown >= deadzone || enteredAdjacent) {
          fsmState = L3_INPUT_STATES.DRAG_TRACE_ACTIVE;
          chain = [downLogicalIdx];
          lastChainChangeTs = sampleTs;
          headAddedTs = sampleTs;
          emitChainChange({ action: 'drag_start', logicalIdx: downLogicalIdx, source: 'drag' });
        } else {
          lastDragPos = currPos;
          continue;
        }
      }

      if (fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE) {
        // Iteratively evaluate swept segment in case a fast swipe crosses multiple cells in one coalesced sample
        let segStart = lastDragPos || pointerDownPos;
        for (let iter = 0; iter < 4; iter++) {
          const res = evaluateSweptDragStep({
            prevPos: segStart,
            currPos,
            chain,
            layout,
            rotation,
            rotTransform,
            sampleTs,
            lastChainChangeTs,
          });
          if (res.action === 'append') {
            chain.push(res.logicalIdx);
            lastChainChangeTs = sampleTs;
            headAddedTs = sampleTs;
            emitChainChange({ action: 'append', logicalIdx: res.logicalIdx, source: 'drag', isDiagonal: res.isDiagonal });
            segStart = res.hitPoint || currPos;
          } else if (res.action === 'peel') {
            chain.pop();
            lastChainChangeTs = sampleTs;
            headAddedTs = sampleTs;
            emitChainChange({ action: 'peel', removedLogical: res.removedLogical, source: 'drag' });
            if (typeof callbacks.onPeel === 'function') {
              callbacks.onPeel({ removedLogical: res.removedLogical, path: [...chain], source: 'drag' });
            }
            segStart = res.hitPoint || currPos;
          } else {
            break;
          }
        }

        // Update elastic Z-Layer 2 under-face lead-stub (clamped <= 0.42*S inside rig)
        if (rig && typeof rig.setLeadStub === 'function' && chain.length > 0) {
          const headVIdx = logicalToVisualIndex(chain[chain.length - 1], layout.gridSize, rotation);
          const headRect = getCellRects(layout)[headVIdx];
          if (headRect) {
            const unrot = toUnrotatedLocal(currPos.x, currPos.y, layout, rotTransform);
            rig.setLeadStub(unrot.x - headRect.cx, unrot.y - headRect.cy);
          }
        }
        lastDragPos = currPos;
      }
    }
  }

  function handlePointerUp(e) {
    if (destroyed) return;

    // ERR-10: Ignore pointerup from a pointer held across 0:00.0 expiry!
    if (e.pointerId != null && expiryHeldPointerIds.has(e.pointerId)) {
      expiryHeldPointerIds.delete(e.pointerId);
      lastExpiryPointerUpMs = clock.now();
      releaseCaptureSafe(e.pointerId);
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }

    lastWrapperPointerUpMs = clock.now();

    if (activePointerId === null || e.pointerId !== activePointerId) {
      // Handle tap buffered at end of rotation or opening if released immediately
      if (pendingRotatePointer && pendingRotatePointer.pointerId === e.pointerId) {
        pendingRotatePointer.released = true;
      }
      if (pendingOpeningInput && pendingOpeningInput.pointerId === e.pointerId) {
        pendingOpeningInput.released = true;
      }
      return;
    }

    const localPos = getLocalCoords(e);
    const evtTs = eventTimestamp(e);
    const prevDownIdx = downLogicalIdx;
    const wasDrag = fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE;

    releaseCaptureSafe(activePointerId);
    resetPointerTracking();

    if (veiled) {
      if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
      return;
    }

    if (isAssay) {
      if (shouldBlockPostExpiryEvent(e)) return;
      const hit = hitTestPhase1Cell(localPos.x, localPos.y, layout, rotation, null);
      const targetIdx = hit ? hit.logicalIdx : prevDownIdx;
      if (targetIdx >= 0) {
        tapCube(targetIdx, { ts: evtTs, source: 'pointer' });
      }
      return;
    }

    if (wasDrag) {
      claimActiveChain('drag');
      return;
    }

    // Discrete tap (mouse click, touch tap, or Tap-Only)
    const rotTransform = getActiveRotTransform();
    const upHit = hitTestPhase1Cell(localPos.x, localPos.y, layout, rotation, rotTransform);
    const chosenIdx = upHit ? upHit.logicalIdx : prevDownIdx;
    if (chosenIdx >= 0) {
      tapCube(chosenIdx, { ts: evtTs, source: 'tap' });
    }
  }

  function handlePointerCancel(e) {
    if (destroyed) return;
    if (e && e.pointerId != null && expiryHeldPointerIds.has(e.pointerId)) {
      expiryHeldPointerIds.delete(e.pointerId);
    }
    if (activePointerId === null || (e && e.pointerId !== activePointerId)) return;
    abortActiveDrag('pointercancel');
  }

  // ERR-04: Bind click on gridcell buttons calling tapCube strictly when NOT preceded by wrapper pointerup within 350ms
  function handleWrapperClick(e) {
    if (destroyed || veiled) return;
    if (shouldBlockPostExpiryEvent(e)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    const now = clock.now();
    if (now - lastWrapperPointerUpMs < INPUT_GUARDS.touchClickDedupMs) {
      return;
    }
    const target = e.target;
    if (!target || typeof target.getAttribute !== 'function') return;
    if (target.getAttribute('role') !== 'gridcell') return;
    const rawIdx = target.getAttribute('data-logical-index');
    if (rawIdx === null || rawIdx === '') return;
    const logicalIdx = Number(rawIdx);
    if (Number.isInteger(logicalIdx)) {
      tapCube(logicalIdx, { ts: now, source: 'at_click' });
    }
  }

  function handleContextMenu(e) {
    if (typeof e.preventDefault === 'function') e.preventDefault();
  }

  // Abort active drag cleanly on resize / orientationchange / window.blur / Pause / pointercancel (WF-6 §3C.4)
  function abortActiveDrag(reason = 'abort') {
    const wasDragActive = fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE;
    const wasPending = fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING;
    releaseCaptureSafe(activePointerId);
    resetPointerTracking();
    pendingRotatePointer = null;
    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    if (wasDragActive) {
      chain = [];
      if (!isAssay) fsmState = L3_INPUT_STATES.INPUT_IDLE;
      emitChainChange({ action: 'drag_abort', reason });
    } else if (wasPending && !isAssay) {
      fsmState = chain.length > 0 ? prePointerDownFsmState : L3_INPUT_STATES.INPUT_IDLE;
    }
    return wasDragActive || wasPending;
  }

  // Synchronous 0:00.0 Expiry Auto-Commit & Pointer Release Guard (ERR-10, CD-WF1-06, CD-WF6-07)
  function onRoundExpire() {
    const autoCommitPath = [...chain];
    const autoCommitWord = pathToWord(faces, autoCommitPath);
    const expandedLength = expandedPathLength(faces, autoCommitPath);
    const validLength = autoCommitPath.length > 0 && expandedLength >= minLen;

    let releasedPointerId = null;
    if (activePointerId !== null) {
      releasedPointerId = activePointerId;
      releaseCaptureSafe(activePointerId);
      expiryHeldPointerIds.add(activePointerId);
    }
    resetPointerTracking();
    pendingRotatePointer = null;
    pendingOpeningInput = null;

    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    chain = [];
    isAssay = true;
    fsmState = L3_INPUT_STATES.ASSAY_INSPECT_ONLY;
    expiryTimestampMs = clock.now();

    emitChainChange({ action: 'round_expire' });
    return {
      autoCommitPath,
      autoCommitWord,
      expandedLength,
      validLength,
      releasedPointerId,
    };
  }

  function shouldBlockPostExpiryEvent(evt) {
    if (!Number.isFinite(expiryTimestampMs)) return false;
    const now = clock.now();
    const type = evt && evt.type ? evt.type : '';
    if (evt && evt.pointerId != null && expiryHeldPointerIds.has(evt.pointerId)) {
      return true;
    }
    if (type === 'click' && now - lastExpiryPointerUpMs < INPUT_GUARDS.touchClickDedupMs) {
      return true;
    }
    if (now - expiryTimestampMs < INPUT_GUARDS.expiryGuardMs) {
      return true;
    }
    return false;
  }

  function isPostExpiryGuarded() {
    if (!Number.isFinite(expiryTimestampMs)) return false;
    return expiryHeldPointerIds.size > 0 || clock.now() - expiryTimestampMs < INPUT_GUARDS.expiryGuardMs;
  }

  function onRotationStart() {
    rotationStartedAtMs = clock.now();
  }

  function onRotationComplete(nextRotation) {
    if (nextRotation !== undefined) {
      rotation = normalizeRotation(nextRotation);
    }
    rotationStartedAtMs = -Infinity;
    if (pendingRotatePointer) {
      const buf = pendingRotatePointer;
      pendingRotatePointer = null;
      if (!veiled && !isAssay) {
        if (buf.released) {
          const hit = hitTestPhase1Cell(buf.localPos.x, buf.localPos.y, layout, rotation, null);
          if (hit) tapCube(hit.logicalIdx, { ts: buf.evtTs, source: 'tap' });
        } else {
          beginPointerAt(buf.localPos, buf.pointerId, buf.pointerType, buf.evtTs);
        }
      }
    }
  }

  function onTumbleComplete() {
    veiled = false;
    if (pendingOpeningInput) {
      const buf = pendingOpeningInput;
      pendingOpeningInput = null;
      if (!isAssay && buf.kind === 'pointerdown') {
        if (buf.released) {
          const hit = hitTestPhase1Cell(buf.localPos.x, buf.localPos.y, layout, rotation, null);
          if (hit) tapCube(hit.logicalIdx, { ts: buf.evtTs, source: 'tap' });
        } else {
          beginPointerAt(buf.localPos, buf.pointerId, buf.pointerType, buf.evtTs);
        }
      }
    }
  }

  function setBoardState(next = {}) {
    if (Array.isArray(next.faces)) faces = next.faces.map(normalizeFace);
    if (Array.isArray(next.veinIndices)) veinIndices = [...next.veinIndices];
    if (next.ruleset === 'classic' || next.ruleset === 'quartz') ruleset = next.ruleset;
    if (next.rotation !== undefined) rotation = normalizeRotation(next.rotation);
    if (Number.isInteger(next.minLen) && next.minLen > 0) {
      minLen = next.minLen;
    } else if (next.gridSize === 4 || next.gridSize === 5) {
      minLen = GRID_CONFIGS[next.gridSize].minLen;
    }
  }

  function setLayout(nextLayout) {
    if (nextLayout) {
      layout = nextLayout;
      minLen = GRID_CONFIGS[layout.gridSize]?.minLen ?? minLen;
    }
  }

  function setVeiled(nextVeiled) {
    const v = Boolean(nextVeiled);
    if (v && !veiled) {
      abortActiveDrag('veil_close');
    }
    veiled = v;
  }

  function setAssayMode(nextAssay) {
    isAssay = Boolean(nextAssay);
    if (isAssay) {
      abortActiveDrag('enter_assay');
      chain = [];
      fsmState = L3_INPUT_STATES.ASSAY_INSPECT_ONLY;
    } else {
      expiryTimestampMs = -Infinity;
      expiryHeldPointerIds.clear();
      lastExpiryPointerUpMs = -Infinity;
      fsmState = L3_INPUT_STATES.INPUT_IDLE;
    }
  }

  function setTapOnly(enabled) {
    tapOnly = Boolean(enabled);
    if (tapOnly && fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE) {
      abortActiveDrag('tap_only_enabled');
    }
  }

  if (gridElement && typeof gridElement.addEventListener === 'function') {
    gridElement.addEventListener('pointerdown', handlePointerDown);
    gridElement.addEventListener('pointermove', handlePointerMove);
    gridElement.addEventListener('pointerup', handlePointerUp);
    gridElement.addEventListener('pointercancel', handlePointerCancel);
    gridElement.addEventListener('click', handleWrapperClick);
    gridElement.addEventListener('contextmenu', handleContextMenu);
  }

  function destroy() {
    destroyed = true;
    abortActiveDrag('destroy');
    if (gridElement && typeof gridElement.removeEventListener === 'function') {
      gridElement.removeEventListener('pointerdown', handlePointerDown);
      gridElement.removeEventListener('pointermove', handlePointerMove);
      gridElement.removeEventListener('pointerup', handlePointerUp);
      gridElement.removeEventListener('pointercancel', handlePointerCancel);
      gridElement.removeEventListener('click', handleWrapperClick);
      gridElement.removeEventListener('contextmenu', handleContextMenu);
    }
  }

  return {
    getState: () => ({
      fsmState,
      chain: [...chain],
      word: pathToWord(faces, chain),
      expandedLength: expandedPathLength(faces, chain),
      rotation,
      veiled,
      isAssay,
      tapOnly,
      activePointerId,
      expiryHeldPointerIds: Array.from(expiryHeldPointerIds),
      postExpiryGuarded: isPostExpiryGuarded(),
    }),
    setBoardState,
    setLayout,
    setVeiled,
    setAssayMode,
    setTapOnly,
    tapCube,
    claimActiveChain,
    claimFromTracePreview,
    clearChain,
    abortActiveDrag,
    onRoundExpire,
    shouldBlockPostExpiryEvent,
    isPostExpiryGuarded,
    onRotationStart,
    onRotationComplete,
    onTumbleComplete,
    getAriaGrid: () => ariaGrid,
    destroy,
  };
}

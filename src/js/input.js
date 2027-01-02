// Dual-Phase Swept Pointer Input, Tap-Only Tremor Assist, Touch Dedup & 0:00.0 Expiry Guards.
// Authoritative spec: WF-1 §5, WF-4 §2, WF-5 §5A, WF-6 ERR-04/ERR-08/ERR-10,
// CD-WF1-12/13, CD-WF3-12, CD-WF4-04, CD-WF6-03, CD-WF6-07.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { GRID_CONFIGS, INPUT_GUARDS, LAYOUT } from './config.js';
import { CLOCK_MODES, gameClock } from './clock.js';
import {
  areAdjacent,
  expandedPathLength,
  findWordPaths,
  getNeighbors,
  isValidPath,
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
    cellRects = null,
    sampleTs = 0,
    lastChainChangeTs = -Infinity,
  } = params;

  if (!layout || !Array.isArray(chain) || chain.length === 0 || !prevPos || !currPos) {
    return { action: 'none' };
  }

  const n = layout.gridSize;
  const rot = normalizeRotation(rotation);
  const useProjected = Array.isArray(cellRects) && cellRects.length === n * n;
  const rects = useProjected ? cellRects : getCellRects(layout);

  const prev = useProjected ? prevPos : toUnrotatedLocal(prevPos.x, prevPos.y, layout, rotTransform);
  const curr = useProjected ? currPos : toUnrotatedLocal(currPos.x, currPos.y, layout, rotTransform);
  const vx = curr.x - prev.x;
  const vy = curr.y - prev.y;
  const vLen = Math.hypot(vx, vy);

  const headLogical = chain[chain.length - 1];
  const headVIdx = logicalToVisualIndex(headLogical, n, rot);
  const headRect = rects[headVIdx];
  if (!headRect) return { action: 'none' };
  const S = useProjected ? (headRect.size || layout.cubeSize) : layout.cubeSize;

  // 1. Check 1-step backtrack peel onto penultimate cube (r_peel = 0.33 * S, 45ms PointerEvent.timeStamp debounce)
  if (chain.length >= 2) {
    const penLogical = chain[chain.length - 2];
    const penVIdx = logicalToVisualIndex(penLogical, n, rot);
    const penRect = rects[penVIdx];
    const penS = useProjected ? (penRect.size || S) : S;
    const peelRadius = INPUT_GUARDS.dragPeelRadiusRatio * penS; // 0.33 * S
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
  const orthoRatio = diagonalBiasActive
    ? INPUT_GUARDS.dragOrthogonalRadiusRatio // 0.31
    : INPUT_GUARDS.dragMidInsetRatio * 0.5; // 0.36
  const diagRatio = INPUT_GUARDS.dragDiagonalRadiusRatio; // 0.38

  const hits = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const cellS = useProjected ? (c.nbRect.size || S) : S;
    const radius = (c.isDiagonal ? diagRatio : orthoRatio) * cellS;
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

// ── Press-Owned Compatibility-Click Dedup for DOM Buttons (ERR-04, CD-WF3-12, W5-S4-04) ──
// Tracks press identity and bounds; retires cleanly on leave, cancellation, lost capture,
// blur, visibility hide, disable, removal, and off-target release. Suppresses ONLY the
// related touch/pen compatibility click while preserving independent keyboard, mouse, and
// assistive activations (including rapid 180° double-tap Rotate).
export function bindTouchDedupButton(buttonEl, handler, options = {}) {
  if (!buttonEl || typeof handler !== 'function') {
    return () => {};
  }
  const clock = options.clock || gameClock;
  const dedupMs =
    Number.isFinite(options.dedupMs) && options.dedupMs >= 0
      ? options.dedupMs
      : INPUT_GUARDS.touchClickDedupMs; // 350ms
  const matchSlopPx =
    Number.isFinite(options.matchSlopPx) && options.matchSlopPx >= 0
      ? options.matchSlopPx
      : (INPUT_GUARDS.touchClickMatchSlopPx ?? 48);
  const shouldBlock = typeof options.shouldBlock === 'function' ? options.shouldBlock : null;
  const pressClass = options.pressClass === false ? null : (options.pressClass || 'is-pressed');
  const doc = options.document || buttonEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = options.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);

  let activePress = null;
  const retiredPressIds = new Map();
  const pendingCompatClicks = [];
  let lastMouseGestureMs = -Infinity;
  let lastKeyboardGestureMs = -Infinity;
  let globalListenersAttached = false;
  let pressObserver = null;

  if (pressClass && typeof buttonEl.setAttribute === 'function') {
    buttonEl.setAttribute('data-press-owned', 'true');
  }

  function setPressed(active) {
    if (!pressClass || !buttonEl.classList) return;
    if (active) buttonEl.classList.add(pressClass);
    else buttonEl.classList.remove(pressClass);
  }

  function isButtonInactive() {
    if (buttonEl.disabled || buttonEl.hidden) return true;
    if (typeof buttonEl.getAttribute === 'function' && buttonEl.getAttribute('aria-disabled') === 'true') return true;
    if (typeof buttonEl.hasAttribute === 'function' && (buttonEl.hasAttribute('disabled') || buttonEl.hasAttribute('hidden'))) return true;
    return false;
  }

  function isButtonDetached(press) {
    if (buttonEl.isConnected === false) return true;
    if (press?.wasConnected && buttonEl.isConnected !== true) return true;
    if (press?.hadParent && !buttonEl.parentNode) return true;
    return false;
  }

  function getButtonRect() {
    if (typeof buttonEl.getBoundingClientRect !== 'function') return null;
    const r = buttonEl.getBoundingClientRect();
    if (!r || !Number.isFinite(r.left) || !Number.isFinite(r.top)) return null;
    const width = Number.isFinite(r.width) ? r.width : (Number.isFinite(r.right) ? r.right - r.left : 0);
    const height = Number.isFinite(r.height) ? r.height : (Number.isFinite(r.bottom) ? r.bottom - r.top : 0);
    if (width <= 0 || height <= 0) return null;
    return { left: r.left, top: r.top, right: r.left + width, bottom: r.top + height, width, height };
  }

  function isPointInRect(x, y, rect) {
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function hasFiniteCoords(e) {
    return Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY);
  }

  function isEventOutsideBounds(e, boundsTracked) {
    const rect = getButtonRect();
    if (!rect || !hasFiniteCoords(e)) return false;
    if (!boundsTracked && e.clientX === 0 && e.clientY === 0) return false;
    return !isPointInRect(e.clientX, e.clientY, rect);
  }

  function matchesActivePointer(e) {
    if (!activePress || activePress.kind !== 'pointer') return false;
    const pid = Number.isFinite(e?.pointerId) ? e.pointerId : null;
    if (activePress.pointerId !== null && pid !== null) {
      return pid === activePress.pointerId;
    }
    return true;
  }

  function pruneRetiredIds(now) {
    for (const [pid, exp] of retiredPressIds.entries()) {
      if (exp <= now) retiredPressIds.delete(pid);
    }
  }

  function pruneCompatClicks(now) {
    for (let i = pendingCompatClicks.length - 1; i >= 0; i--) {
      if (pendingCompatClicks[i].expiresAtMs <= now) {
        pendingCompatClicks.splice(i, 1);
      }
    }
  }

  function pushCompatClick(entry) {
    const now = entry.atMs;
    pruneCompatClicks(now);
    pendingCompatClicks.push(entry);
    while (pendingCompatClicks.length > 4) pendingCompatClicks.shift();
  }

  function detachActiveMonitors() {
    if (globalListenersAttached) {
      globalListenersAttached = false;
      win?.removeEventListener?.('pointermove', onGlobalPointerMove);
      win?.removeEventListener?.('pointerup', onGlobalPointerUp);
      win?.removeEventListener?.('pointercancel', onGlobalPointerCancel);
      win?.removeEventListener?.('blur', onWindowBlur);
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
    }
    if (pressObserver) {
      try { pressObserver.disconnect(); } catch {}
      pressObserver = null;
    }
  }

  function attachActiveMonitors() {
    if (!globalListenersAttached) {
      globalListenersAttached = true;
      win?.addEventListener?.('pointermove', onGlobalPointerMove);
      win?.addEventListener?.('pointerup', onGlobalPointerUp);
      win?.addEventListener?.('pointercancel', onGlobalPointerCancel);
      win?.addEventListener?.('blur', onWindowBlur);
      doc?.addEventListener?.('visibilitychange', onVisibilityChange);
    }
    if (!pressObserver && typeof win?.MutationObserver === 'function' && buttonEl.isConnected === true) {
      try {
        pressObserver = new win.MutationObserver(() => {
          if (activePress && (isButtonDetached(activePress) || isButtonInactive())) {
            retirePress('removed_or_inactive', { recordRetired: true });
          }
        });
        pressObserver.observe(buttonEl, { attributes: true, attributeFilter: ['disabled', 'hidden', 'aria-disabled'] });
        const root = doc?.body || buttonEl.parentNode;
        if (root) pressObserver.observe(root, { childList: true, subtree: true });
      } catch {
        pressObserver = null;
      }
    }
  }

  function retirePress(reason, opts = {}) {
    if (activePress?.kind === 'pointer' && opts.recordRetired && activePress.pointerId !== null) {
      const now = clock.now();
      pruneRetiredIds(now);
      retiredPressIds.set(activePress.pointerId, now + 2000);
    }
    activePress = null;
    setPressed(false);
    detachActiveMonitors();
  }

  function onGlobalPointerMove(e) {
    if (!activePress || activePress.kind !== 'pointer' || !matchesActivePointer(e)) return;
    if (isButtonDetached(activePress) || isButtonInactive() || isEventOutsideBounds(e, activePress.boundsTracked)) {
      retirePress('move_outside', { recordRetired: true });
    }
  }

  function onGlobalPointerUp(e) {
    if (!activePress || activePress.kind !== 'pointer' || !matchesActivePointer(e)) return;
    retirePress('outside_release', { recordRetired: true });
  }

  function onGlobalPointerCancel(e) {
    if (!activePress || activePress.kind !== 'pointer' || !matchesActivePointer(e)) return;
    retirePress('pointercancel', { recordRetired: true });
  }

  function onWindowBlur() {
    if (activePress) retirePress('window_blur', { recordRetired: true });
  }

  function onVisibilityChange() {
    if (doc?.hidden && activePress) retirePress('hidden', { recordRetired: true });
  }

  function onPointerDown(e) {
    if (!e) return;
    if (isButtonInactive() || buttonEl.isConnected === false) return;
    const pt = typeof e.pointerType === 'string' ? e.pointerType : '';
    if (pt === 'mouse' && e.button !== 0) return;
    if (e.isPrimary === false) return;
    if (e.target && !isInsideElement(e.target, buttonEl)) return;

    const rect = getButtonRect();
    let boundsTracked = false;
    if (rect && hasFiniteCoords(e)) {
      if (isPointInRect(e.clientX, e.clientY, rect)) {
        boundsTracked = true;
      } else if (!(e.clientX === 0 && e.clientY === 0 && e.isTrusted !== true)) {
        return;
      }
    }

    const pid = Number.isFinite(e.pointerId) ? e.pointerId : null;
    if (pid !== null) retiredPressIds.delete(pid);
    if (activePress) retirePress('replaced', { recordRetired: true });

    activePress = {
      kind: 'pointer',
      pointerId: pid,
      pointerType: pt,
      clientX: hasFiniteCoords(e) ? e.clientX : NaN,
      clientY: hasFiniteCoords(e) ? e.clientY : NaN,
      boundsTracked,
      wasConnected: buttonEl.isConnected === true,
      hadParent: Boolean(buttonEl.parentNode),
      downAtMs: clock.now(),
    };
    setPressed(true);
    attachActiveMonitors();
  }

  function onPointerMove(e) {
    if (!activePress || activePress.kind !== 'pointer' || !matchesActivePointer(e)) return;
    if (isButtonDetached(activePress) || isButtonInactive() || isEventOutsideBounds(e, activePress.boundsTracked)) {
      retirePress('move_outside', { recordRetired: true });
    }
  }

  function onPointerLeave(e) {
    if (!activePress || activePress.kind !== 'pointer' || !matchesActivePointer(e)) return;
    retirePress('pointerleave', { recordRetired: true });
  }

  function onPointerCancel(e) {
    if (!activePress || activePress.kind !== 'pointer') {
      setPressed(false);
      return;
    }
    if (!matchesActivePointer(e)) return;
    retirePress('pointercancel', { recordRetired: true });
  }

  function onLostPointerCapture(e) {
    if (!activePress || activePress.kind !== 'pointer' || !matchesActivePointer(e)) return;
    retirePress('lostpointercapture', { recordRetired: true });
  }

  function onBlur() {
    if (activePress) retirePress('blur', { recordRetired: true });
  }

  function onKeyDown(e) {
    if (!e || isButtonInactive() || buttonEl.isConnected === false) return;
    const key = e.key || '';
    if (key === 'Enter') {
      lastKeyboardGestureMs = clock.now();
      return;
    }
    if (key === ' ' || key === 'Spacebar') {
      lastKeyboardGestureMs = clock.now();
      if (e.repeat) return;
      if (activePress) retirePress('replaced', { recordRetired: true });
      activePress = {
        kind: 'keyboard',
        key,
        wasConnected: buttonEl.isConnected === true,
        hadParent: Boolean(buttonEl.parentNode),
        downAtMs: clock.now(),
      };
      setPressed(true);
      attachActiveMonitors();
    }
  }

  function onKeyUp(e) {
    const key = e?.key || '';
    if (key === ' ' || key === 'Spacebar' || key === 'Enter') {
      lastKeyboardGestureMs = clock.now();
      if (activePress?.kind === 'keyboard') retirePress('keyup');
    }
  }

  function onPointerUp(e) {
    if (!e) return;
    const pt = typeof e.pointerType === 'string' ? e.pointerType : '';
    const pid = Number.isFinite(e.pointerId) ? e.pointerId : null;
    const now = clock.now();

    if (activePress?.kind === 'pointer') {
      if (!matchesActivePointer(e)) return;
      const press = activePress;
      const detached = isButtonDetached(press);
      const inactive = isButtonInactive();
      const targetOutside = Boolean(e.target && !isInsideElement(e.target, buttonEl));
      const offTarget = targetOutside || isEventOutsideBounds(e, press.boundsTracked);
      retirePress(offTarget ? 'off_target_release' : 'pointerup', { recordRetired: offTarget || detached || inactive });
      if (detached || inactive || offTarget) return;

      if (pt === 'mouse') {
        lastMouseGestureMs = now;
        return;
      }
      if (pt !== 'touch' && pt !== 'pen') return;
      if (press.pointerType && press.pointerType !== pt) return;

      if (shouldBlock && shouldBlock(e)) {
        pushCompatClick({
          pointerId: press.pointerId,
          pointerType: pt,
          clientX: hasFiniteCoords(e) ? e.clientX : press.clientX,
          clientY: hasFiniteCoords(e) ? e.clientY : press.clientY,
          boundsTracked: press.boundsTracked,
          syntheticUnpaired: false,
          atMs: now,
          expiresAtMs: now + dedupMs,
        });
        if (typeof e.preventDefault === 'function') e.preventDefault();
        return;
      }

      pushCompatClick({
        pointerId: press.pointerId,
        pointerType: pt,
        clientX: hasFiniteCoords(e) ? e.clientX : press.clientX,
        clientY: hasFiniteCoords(e) ? e.clientY : press.clientY,
        boundsTracked: press.boundsTracked,
        syntheticUnpaired: false,
        atMs: now,
        expiresAtMs: now + dedupMs,
      });
      handler(e);
      return;
    }

    // No owned activePress (retired earlier by leave/cancel/blur/lostcapture, or unpaired event)
    if (!activePress) setPressed(false);
    if (pt !== 'touch' && pt !== 'pen') return;
    pruneRetiredIds(now);
    if (pid !== null && retiredPressIds.has(pid)) {
      retiredPressIds.delete(pid);
      return;
    }
    if (e.isTrusted === true) return;
    if (isButtonInactive() || buttonEl.isConnected === false) return;
    if (e.target && !isInsideElement(e.target, buttonEl)) return;
    if (isEventOutsideBounds(e, false)) return;

    if (shouldBlock && shouldBlock(e)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    pushCompatClick({
      pointerId: pid,
      pointerType: pt,
      clientX: hasFiniteCoords(e) ? e.clientX : NaN,
      clientY: hasFiniteCoords(e) ? e.clientY : NaN,
      boundsTracked: false,
      syntheticUnpaired: true,
      atMs: now,
      expiresAtMs: now + dedupMs,
    });
    handler(e);
  }

  function isRelatedCompatibilityClick(e, now) {
    pruneCompatClicks(now);
    if (pendingCompatClicks.length === 0) return false;
    const pt = typeof e?.pointerType === 'string' ? e.pointerType : '';
    const pid = Number.isFinite(e?.pointerId) ? e.pointerId : null;
    const detail = Number.isFinite(e?.detail) ? e.detail : null;
    const hasCoords = hasFiniteCoords(e);
    const rect = getButtonRect();
    const slop = rect ? Math.max(matchSlopPx, rect.width, rect.height) : matchSlopPx;

    // Non-pointer clicks (Chromium keyboard, assistive, programmatic el.click() set pointerId = -1)
    if (pid !== null && pid < 0) return false;

    if (pt.length > 0) {
      if (pt !== 'touch' && pt !== 'pen') return false;
      if (detail === 0) return false;
      for (let i = 0; i < pendingCompatClicks.length; i++) {
        const entry = pendingCompatClicks[i];
        if (entry.pointerType !== pt) continue;
        if (entry.pointerId !== null && pid !== null && entry.pointerId !== pid) continue;
        if (entry.boundsTracked && hasCoords && Number.isFinite(entry.clientX) && Number.isFinite(entry.clientY)) {
          if (Math.hypot(e.clientX - entry.clientX, e.clientY - entry.clientY) > slop) continue;
        }
        pendingCompatClicks.splice(i, 1);
        return true;
      }
      return false;
    }

    for (let i = 0; i < pendingCompatClicks.length; i++) {
      const entry = pendingCompatClicks[i];
      if (lastKeyboardGestureMs >= entry.atMs || lastMouseGestureMs > entry.atMs) continue;
      if (detail === 0) {
        // Keyboard, assistive, and programmatic clicks carry detail === 0; only suppress an
        // immediate synchronous legacy MouseEvent following an unpaired synthetic touch pointerup.
        const isImmediateUnpairedLegacy =
          e?.isTrusted === false &&
          entry.syntheticUnpaired === true &&
          !('pointerId' in e) &&
          now - entry.atMs < 16;
        if (!isImmediateUnpairedLegacy) continue;
      }
      if (entry.boundsTracked && hasCoords && Number.isFinite(entry.clientX) && Number.isFinite(entry.clientY)) {
        if (e.clientX === 0 && e.clientY === 0 && (entry.clientX !== 0 || entry.clientY !== 0)) continue;
        if (Math.hypot(e.clientX - entry.clientX, e.clientY - entry.clientY) > slop) continue;
      }
      pendingCompatClicks.splice(i, 1);
      return true;
    }
    return false;
  }

  function onClick(e) {
    if (!e || isButtonInactive() || buttonEl.isConnected === false) return;
    if (shouldBlock && shouldBlock(e)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    if (isRelatedCompatibilityClick(e, clock.now())) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    if (activePress?.kind === 'keyboard') retirePress('click');
    handler(e);
  }

  buttonEl.addEventListener('pointerdown', onPointerDown);
  buttonEl.addEventListener('pointermove', onPointerMove);
  buttonEl.addEventListener('pointerup', onPointerUp);
  buttonEl.addEventListener('pointerleave', onPointerLeave);
  buttonEl.addEventListener('pointercancel', onPointerCancel);
  buttonEl.addEventListener('lostpointercapture', onLostPointerCapture);
  buttonEl.addEventListener('blur', onBlur);
  buttonEl.addEventListener('keydown', onKeyDown);
  buttonEl.addEventListener('keyup', onKeyUp);
  buttonEl.addEventListener('click', onClick);

  function unbind() {
    retirePress('unbind');
    retiredPressIds.clear();
    pendingCompatClicks.length = 0;
    if (pressClass && typeof buttonEl.removeAttribute === 'function') {
      buttonEl.removeAttribute('data-press-owned');
    }
    buttonEl.removeEventListener('pointerdown', onPointerDown);
    buttonEl.removeEventListener('pointermove', onPointerMove);
    buttonEl.removeEventListener('pointerup', onPointerUp);
    buttonEl.removeEventListener('pointerleave', onPointerLeave);
    buttonEl.removeEventListener('pointercancel', onPointerCancel);
    buttonEl.removeEventListener('lostpointercapture', onLostPointerCapture);
    buttonEl.removeEventListener('blur', onBlur);
    buttonEl.removeEventListener('keydown', onKeyDown);
    buttonEl.removeEventListener('keyup', onKeyUp);
    buttonEl.removeEventListener('click', onClick);
  }
  unbind.retire = () => retirePress('manual');
  return unbind;
}

// ── Conflict-Free Non-Alpha Control Validator (CD-WF1-12) ────────────────────
export function isValidNonAlphaControlKey(key) {
  if (typeof key !== 'string' || key.length === 0) return false;
  if (/^[a-zA-Z]$/.test(key)) return false; // A-Z reserved 100% for live word typing
  if (key === ' ' || key === 'Space' || key === 'Spacebar') return false; // Space reserved for WCAG activation
  return true;
}

function normalizeKeyId(evt) {
  if (!evt) return '';
  if (typeof evt.code === 'string' && evt.code) return evt.code;
  if (typeof evt.key === 'string') return evt.key;
  return '';
}

function isEditableFormTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (typeof target.getAttribute === 'function') {
    const ce = target.getAttribute('contenteditable');
    if (ce === '' || ce === 'true') return true;
  }
  return false;
}

function isInsideElement(node, ancestor) {
  let cur = node;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parentNode || null;
  }
  return false;
}

function samePath(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// ── Main L3 InputTraceFSM Controller ─────────────────────────────────────────
export function createInputController(options = {}) {
  const clock = options.clock || gameClock;
  const gridElement = options.gridElement || null;
  const keyTarget =
    options.keyTarget !== undefined
      ? options.keyTarget
      : (typeof document !== 'undefined' ? document : null);
  const ariaGrid = options.ariaGrid || null;
  const rig = options.rig || null;
  const callbacks = options.callbacks || {};
  const geometry = {
    hitTestCell: typeof options.hitTestCell === 'function' ? options.hitTestCell : null,
    getCellRects: typeof options.getCellRects === 'function' ? options.getCellRects : null,
  };
  let hoverLogicalIdx = -1;
  const controls = {
    rotateCcw: isValidNonAlphaControlKey(options.controls?.rotateCcw)
      ? options.controls.rotateCcw
      : INPUT_GUARDS.defaultControls.rotateCcw,
    rotateCw: isValidNonAlphaControlKey(options.controls?.rotateCw)
      ? options.controls.rotateCw
      : INPUT_GUARDS.defaultControls.rotateCw,
  };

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

  // Keyboard Live Typing + Atomic Qu + Tab Path Cycling + WCAG Roving Cursor (ERR-08)
  let typedTokens = []; // Array<{ text: string, isQu: boolean }>
  let swallowNextU = false; // Zero-timeout atomic Qu U-absorber (CD-WF4-04)
  let matchedPaths = [];
  let pathCycleIndex = 0;
  let focusedVisualIndex = Number.isInteger(options.focusedVisualIndex) ? options.focusedVisualIndex : 0;

  // Pointer & Tap-Only tracking
  let activePointerId = null;
  let activePointerType = '';
  let downLogicalIdx = -1;
  let pointerDownPos = null;
  let lastDragPos = null;
  let gestureTsClockAligned = false;
  let lastChainChangeTs = -Infinity;
  let lastTapLogicalIdx = -1;
  let lastTapTs = -Infinity;
  let headAddedTs = -Infinity;
  let lastWrapperPointerUpMs = -Infinity;

  // Rotation & Tumble buffers (WF-4 §2C P1 & P4)
  let rotationStartedAtMs = -Infinity;
  let pendingRotatePointer = null;
  let turnContact = false;
  let deferTap = false;
  let beforeDrag = null;
  let pendingOpeningInput = null;

  // Symmetrical 0:00.0 Expiry Guard — Pointer & Keyboard (ERR-10, CD-WF5-10, CD-WF6-07)
  const expiryHeldPointerIds = new Set();
  const retiredPointers = new Map();
  const pressedKeys = new Set();
  const consumedKeyEvents = new WeakSet();
  const heldKeysAtExpiry = new Set();
  let expiryTimestampMs = -Infinity;
  let lastExpiryPointerUpMs = -Infinity;
  let pendingRetiredClick = null;
  let roundId = options.roundId !== undefined && options.roundId !== null ? options.roundId : 1;
  let chainRoundId = roundId;
  let destroyed = false;

  function nextRoundIdentity(explicitId) {
    if (explicitId !== undefined && explicitId !== null) return explicitId;
    return typeof roundId === 'number' ? roundId + 1 : 1;
  }

  function hasOwnedValidChain() {
    const n = layout.gridSize;
    return (
      chainRoundId === roundId &&
      chain.length > 0 &&
      faces.length === n * n &&
      isValidPath(chain, n)
    );
  }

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

  function getHitTestRotation(rotTransform) {
    if (rotTransform && rig && typeof rig.getRotation === 'function') {
      return normalizeRotation(rig.getRotation());
    }
    return rotation;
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

  function getTypedBufferString() {
    let out = '';
    for (let i = 0; i < typedTokens.length; i++) out += typedTokens[i].text;
    return out;
  }

  function resetTypingBuffer() {
    typedTokens = [];
    swallowNextU = false;
    matchedPaths = [];
    pathCycleIndex = 0;
  }

  function emitChainChange(meta = {}) {
    const word = pathToWord(faces, chain);
    const expandedLen = expandedPathLength(faces, chain);
    const blocked = typeof callbacks.isInputBlocked === 'function' && Boolean(callbacks.isInputBlocked());
    const shouldTransferGridFocus = Boolean(
      chain.length &&
      !veiled &&
      !isAssay &&
      !blocked &&
      fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE &&
      (meta.action === 'type' || meta.action === 'path_cycle' || meta.action === 'peel'),
    );
    if (shouldTransferGridFocus) {
      focusedVisualIndex = logicalToVisualIndex(chain[chain.length - 1], layout.gridSize, rotation);
    }
    if (rig && typeof rig.setTraceChain === 'function') {
      rig.setTraceChain(chain);
    }
    if (typeof callbacks.onChainChange === 'function') {
      callbacks.onChainChange({
        path: [...chain],
        word,
        expandedLength: expandedLen,
        fsmState,
        roundId,
        pathIndex: fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE ? pathCycleIndex : 0,
        pathCount: fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE ? matchedPaths.length : (chain.length > 0 ? 1 : 0),
        focusedVisualIndex,
        focusTransferredToGrid: shouldTransferGridFocus,
        ...meta,
      });
    }
    // Once a letter, alternate path, or typed peel is accepted, Enter belongs to the tray.
    // Move DOM focus after labels update so screen readers announce the selected endpoint.
    if (shouldTransferGridFocus) {
      ariaGrid?.setFocusedVisualIndex?.(focusedVisualIndex, { focusDom: true });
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
    if (turnContact) setHoverLogical(-1);
    turnContact = deferTap = false;
    beforeDrag = null;
    pointerDownPos = null;
    lastDragPos = null;
    gestureTsClockAligned = false;
  }

  function retireOwnedPointerGesture(reason = 'override') {
    if (activePointerId === null || activePointerId === undefined) return null;
    const pointerId = activePointerId;
    const pointerType = activePointerType;
    const downIdx = downLogicalIdx;
    retiredPointers.set(pointerId, {
      reason,
      pointerType,
      downLogicalIdx: downIdx,
      retiredAtMs: clock.now(),
    });
    resetPointerTracking();
    releaseCaptureSafe(pointerId);
    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    return { pointerId, pointerType, downLogicalIdx: downIdx };
  }

  function clearTransientState(opts = {}) {
    retireOwnedPointerGesture('clear_transient');
    if (pendingOpeningInput && pendingOpeningInput.pointerId != null && !pendingOpeningInput.released) {
      retiredPointers.set(pendingOpeningInput.pointerId, {
        reason: 'clear_transient',
        pointerType: pendingOpeningInput.pointerType || '',
        downLogicalIdx: -1,
        retiredAtMs: clock.now(),
      });
    }
    pendingRetiredClick = null;
    setHoverLogical(-1);
    pendingRotatePointer = null;
    pendingOpeningInput = null;
    rotationStartedAtMs = -Infinity;
    chain = [];
    chainRoundId = roundId;
    resetTypingBuffer();
    lastTapLogicalIdx = -1;
    lastTapTs = -Infinity;
    headAddedTs = -Infinity;
    lastChainChangeTs = -Infinity;
    lastWrapperPointerUpMs = -Infinity;
    expiryTimestampMs = -Infinity;
    expiryHeldPointerIds.clear();
    heldKeysAtExpiry.clear();
    pressedKeys.clear();
    lastExpiryPointerUpMs = -Infinity;
    if (opts.resetCursor !== false) {
      focusedVisualIndex = 0;
      ariaGrid?.setFocusedVisualIndex?.(0, { focusDom: false });
    }
    if (opts.veiled !== undefined) {
      veiled = Boolean(opts.veiled);
    }
    isAssay = false;
    fsmState = L3_INPUT_STATES.INPUT_IDLE;
    prePointerDownFsmState = L3_INPUT_STATES.INPUT_IDLE;
    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    if (rig && typeof rig.setTraceChain === 'function') rig.setTraceChain([]);
  }

  function resetForNewRound(opts = {}) {
    roundId = nextRoundIdentity(opts.roundId);
    clearTransientState({
      veiled: opts.veiled !== undefined ? opts.veiled : true,
      resetCursor: opts.resetCursor !== false,
    });
    return { roundId };
  }

  function checkDeadline() {
    return !isAssay && typeof callbacks.onCheckDeadline === 'function' && Boolean(callbacks.onCheckDeadline());
  }

  function clearChain(reason = 'clear') {
    if (checkDeadline()) return false;
    retireOwnedPointerGesture(reason);
    pendingRotatePointer = null;
    const hadChain = chain.length > 0 || typedTokens.length > 0;
    chain = [];
    chainRoundId = roundId;
    resetTypingBuffer();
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
    if (checkDeadline()) return null;
    if (isAssay || veiled || chain.length === 0) return null;
    if (!hasOwnedValidChain()) {
      retireOwnedPointerGesture('invalid_owner');
      chain = [];
      chainRoundId = roundId;
      resetTypingBuffer();
      fsmState = L3_INPUT_STATES.INPUT_IDLE;
      if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
      emitChainChange({ action: 'clear', reason: 'invalid_owner' });
      return null;
    }
    // Snapshot accepted path first before retiring any held pointer gesture (W4-S2-02)
    const submittedPath = [...chain];
    const word = pathToWord(faces, submittedPath);
    const expandedLength = expandedPathLength(faces, submittedPath);
    const validLength = expandedLength >= minLen;

    retireOwnedPointerGesture(`claim_${source}`);
    pendingRotatePointer = null;
    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    chain = [];
    chainRoundId = roundId;
    resetTypingBuffer();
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
      roundId,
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
    if (checkDeadline()) return { action: 'expired' };
    if (veiled) return { action: 'ignored_veiled' };
    const n = layout.gridSize;
    if (!Number.isInteger(logicalIdx) || logicalIdx < 0 || logicalIdx >= n * n) {
      return { action: 'invalid_index' };
    }

    if (isAssay) {
      const interactiveCubePx = Number.isFinite(layout.projectedMinCubePx)
        ? Math.min(layout.cubeSize, layout.projectedMinCubePx)
        : layout.cubeSize;
      if (interactiveCubePx < LAYOUT.minAssayInteractiveCubePx) {
        return { action: 'assay_filter_below_44px' };
      }
      if (typeof callbacks.onAssayCubeFilter === 'function') {
        callbacks.onAssayCubeFilter(logicalIdx);
      }
      return { action: 'assay_filter', logicalIdx };
    }

    // Single-owner arbitration: switching from keyboard typing to tap/cursor clears typing metadata
    if (fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE) {
      resetTypingBuffer();
    }

    const ts = Number.isFinite(opts.ts) ? opts.ts : clock.now();
    const source = opts.source || 'tap';
    if (typeof callbacks.onAnyUserInput === 'function') {
      callbacks.onAnyUserInput({ type: source === 'keyboard_cursor' ? 'keydown' : 'tap', source, logicalIdx });
    }

    // ERR-04 Tap-Only 160ms same-cell tremor bounce dedup
    if (tapOnly && logicalIdx === lastTapLogicalIdx && ts - lastTapTs < INPUT_GUARDS.tapOnlyBounceDedupMs) {
      return { action: 'tap_only_bounce_dedup', logicalIdx, elapsedMs: ts - lastTapTs };
    }
    lastTapLogicalIdx = logicalIdx;
    lastTapTs = ts;

    // 1. Empty chain -> start 1-cube chain
    if (chain.length === 0) {
      chain = [logicalIdx];
      chainRoundId = roundId;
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
      chainRoundId = roundId;
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'peel', removedLogical: removed, source });
      if (typeof callbacks.onPeel === 'function') callbacks.onPeel({ removedLogical: removed, path: [...chain], source });
      return { action: 'peel', removedLogical: removed, path: [...chain] };
    }

    // 3. Tapping penultimate cube -> peel back 1 step
    if (chain.length >= 2 && logicalIdx === chain[chain.length - 2]) {
      const removed = chain.pop();
      chainRoundId = roundId;
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'peel', removedLogical: removed, source });
      if (typeof callbacks.onPeel === 'function') callbacks.onPeel({ removedLogical: removed, path: [...chain], source });
      return { action: 'peel', removedLogical: removed, path: [...chain] };
    }

    // 4. Tapping unused 8-way adjacent cube -> append
    if (areAdjacent(head, logicalIdx, n) && !chain.includes(logicalIdx)) {
      chain.push(logicalIdx);
      chainRoundId = roundId;
      fsmState = source === 'keyboard_cursor' ? L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE : L3_INPUT_STATES.TAP_CHAIN_ACTIVE;
      headAddedTs = ts;
      lastChainChangeTs = ts;
      emitChainChange({ action: 'append', logicalIdx, source });
      return { action: 'append', logicalIdx, path: [...chain] };
    }

    // 5. Tapping non-adjacent (or earlier non-penultimate) cube -> clear & anchor fresh 1-cube chain
    chain = [logicalIdx];
    chainRoundId = roundId;
    fsmState = source === 'keyboard_cursor' ? L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE : L3_INPUT_STATES.TAP_CHAIN_ACTIVE;
    headAddedTs = ts;
    lastChainChangeTs = ts;
    emitChainChange({ action: 'reanchor', logicalIdx, source });
    return { action: 'reanchor', logicalIdx, path: [...chain] };
  }

  function resolveHitTest(localX, localY, hitRot, rotTransform) {
    if (geometry.hitTestCell) {
      return geometry.hitTestCell(localX, localY);
    }
    return hitTestPhase1Cell(localX, localY, layout, hitRot, rotTransform);
  }

  function resolveProjectedRects() {
    if (geometry.getCellRects) {
      const r = geometry.getCellRects();
      if (Array.isArray(r) && r.length === layout.gridSize * layout.gridSize) return r;
    }
    return null;
  }

  function setHoverLogical(nextIdx) {
    const clean = Number.isInteger(nextIdx) ? nextIdx : -1;
    if (clean === hoverLogicalIdx) return;
    hoverLogicalIdx = clean;
    if (typeof callbacks.onHoverCell === 'function') {
      callbacks.onHoverCell(hoverLogicalIdx);
    }
  }

  // ── Pointer Event Handlers (Attached to Permanent pointer-events: auto ARIA Grid) ──
  function beginPointerAt(localPos, pointerId, pointerType, evtTs) {
    const rotTransform = getActiveRotTransform();
    const hitRot = getHitTestRotation(rotTransform);
    const late = !isAssay && rotTransform && getRotationElapsedMs(rotTransform) >= INPUT_GUARDS.rotatePointerBufferStartMs;
    let hit = resolveHitTest(localPos.x, localPos.y, hitRot, rotTransform);
    // A standalone layout without a renderer can also supply an external turn
    // whose landing rotation is unknown until onRotationComplete.
    if (!hit && late && !geometry.hitTestCell) {
      hit = hitTestPhase1Cell(localPos.x, localPos.y, layout);
      if (hit) hit.logicalIdx = -1;
    }
    if (!hit) return false;
    turnContact = Boolean(rotTransform && !isAssay);
    deferTap = Boolean(late);
    if (turnContact) setHoverLogical(hit.logicalIdx);

    activePointerId = pointerId;
    activePointerType = pointerType || 'mouse';
    downLogicalIdx = hit.logicalIdx;
    pointerDownPos = { x: localPos.x, y: localPos.y };
    lastDragPos = { x: localPos.x, y: localPos.y };
    gestureTsClockAligned = Number.isFinite(evtTs) && evtTs > 0 && Math.abs(evtTs - clock.now()) <= 50;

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
    if (typeof callbacks.isHostDialogOpen === 'function' && callbacks.isHostDialogOpen()) return;
    if (typeof callbacks.isInputBlocked === 'function' && callbacks.isInputBlocked()) return;
    if (checkDeadline()) {
      if (e.pointerId != null) expiryHeldPointerIds.add(e.pointerId);
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    // Right-click clears active chain cleanly (WF-5 §5A.1) without clearing retiredPointers for a still-held primary button
    if (e.pointerType === 'mouse' && e.button === 2) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      clearChain('right_click');
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // A fresh independent primary pointerdown clears any retired entry for this ID and any residual retired click immediately
    if (e.pointerId != null && retiredPointers.has(e.pointerId)) {
      retiredPointers.delete(e.pointerId);
    }
    pendingRetiredClick = null;

    const localPos = getLocalCoords(e);
    const evtTs = eventTimestamp(e);

    // Allow tap during pre-round 3D/2.5D cube tumble to skip tumble cleanly;
    // in the late settle window (>= 360ms), skip-and-start tracing immediately (W6-S5-12).
    if (typeof callbacks.isTumbling === 'function' && callbacks.isTumbling()) {
      const tumbleElapsed = typeof callbacks.getTumbleElapsedMs === 'function' ? Number(callbacks.getTumbleElapsedMs()) || 0 : 0;
      if (typeof callbacks.onSkipTumble === 'function') callbacks.onSkipTumble();
      if (tumbleElapsed < 360 || veiled) return;
    }

    // 190..240ms VEIL_OPEN_AND_TUMBLE input buffer (WF-4 §2C P4)
    if (veiled) {
      if (rig && rig.getFrameState && rig.getFrameState().inputBufferOpen) {
        pendingOpeningInput = {
          kind: 'pointerdown',
          roundId,
          localPos,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          evtTs,
        };
      }
      return;
    }

    // Only single-owner pointer at a time
    if (activePointerId !== null) return;
    flushTurnTap();

    if (typeof callbacks.onAnyUserInput === 'function') {
      callbacks.onAnyUserInput({ type: 'pointerdown', pointerType: e.pointerType });
    }

    // Capture at down, including the final 60 ms. Only a released tap waits.
    beginPointerAt(localPos, e.pointerId, e.pointerType, evtTs);
  }

  function getDeadlineInfo() {
    if (isAssay || typeof callbacks.getDeadlineInfo !== 'function') return null;
    const info = callbacks.getDeadlineInfo();
    return info && info.active && Number.isFinite(info.cutoffMs) ? info : null;
  }

  function isSamplePastCutoff(sampleTs, samples, deadlineInfo) {
    if (!deadlineInfo || !deadlineInfo.active || !Number.isFinite(deadlineInfo.cutoffMs)) return false;
    if (deadlineInfo.remainingMs <= 1e-6) return true;
    if (!Number.isFinite(sampleTs) || sampleTs <= 0) return false;
    // Multi-sample coalesced batch straddling the authoritative cutoff: clip samples past cutoffMs
    if (Array.isArray(samples) && samples.length > 1) {
      const firstTs = eventTimestamp(samples[0]);
      if (Number.isFinite(firstTs) && firstTs <= deadlineInfo.cutoffMs + 1e-6) {
        return sampleTs > deadlineInfo.cutoffMs + 1e-6;
      }
      return false;
    }
    // Single-sample monotonic virtual-clock trace aligned with clock.now()
    if (deadlineInfo.clockMode === CLOCK_MODES.FROZEN_DETERMINISTIC && gestureTsClockAligned) {
      return sampleTs > deadlineInfo.cutoffMs + 1e-6;
    }
    return false;
  }

  // Shared swept-step routine for both handlePointerMove and final in-time handlePointerUp (W4-S2-03, W6-S5-07)
  function sweepActiveDragSamples(samples, opts = {}) {
    const {
      rotTransform = null,
      hitRot = rotation,
      projectedRects = null,
      updateLeadStub = false,
      allowPendingPromotion = false,
    } = opts;
    const deadzone = allowPendingPromotion ? computeDragDeadzonePx(layout.cubeSize) : 0;
    const deadlineInfo = getDeadlineInfo();
    let clippedLate = false;

    for (let s = 0; s < samples.length; s++) {
      if (checkDeadline()) {
        return { expired: true, clippedLate };
      }
      const sample = samples[s];
      const currPos = getLocalCoords(sample);
      const sampleTs = eventTimestamp(sample);

      if (
        gestureTsClockAligned &&
        samples.length === 1 &&
        Number.isFinite(sampleTs) &&
        Math.abs(sampleTs - clock.now()) > 50
      ) {
        // Synthetic virtual-clock test advancing event.timeStamp independently of frozen clock
        gestureTsClockAligned = false;
      }
      // Clip coalesced or terminal samples strictly past the authoritative monotonic round cutoff
      if (isSamplePastCutoff(sampleTs, samples, deadlineInfo)) {
        clippedLate = true;
        break;
      }

      if (allowPendingPromotion && fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING) {
        const distFromDown = Math.hypot(currPos.x - pointerDownPos.x, currPos.y - pointerDownPos.y);
        const hoverHit = resolveHitTest(currPos.x, currPos.y, hitRot, rotTransform);
        const enteredAdjacent =
          hoverHit && hoverHit.logicalIdx !== downLogicalIdx && areAdjacent(downLogicalIdx, hoverHit.logicalIdx, layout.gridSize);

        if (distFromDown >= deadzone || enteredAdjacent) {
          if (chain.length) beforeDrag = { chain, typedTokens, matchedPaths, pathCycleIndex, swallowNextU };
          resetTypingBuffer();
          fsmState = L3_INPUT_STATES.DRAG_TRACE_ACTIVE;
          chain = [downLogicalIdx];
          chainRoundId = roundId;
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
            rotation: hitRot,
            rotTransform,
            cellRects: projectedRects,
            sampleTs,
            lastChainChangeTs,
          });
          if (res.action === 'append') {
            chain.push(res.logicalIdx);
            chainRoundId = roundId;
            lastChainChangeTs = sampleTs;
            headAddedTs = sampleTs;
            emitChainChange({ action: 'append', logicalIdx: res.logicalIdx, source: 'drag', isDiagonal: res.isDiagonal });
            segStart = res.hitPoint || currPos;
          } else if (res.action === 'peel') {
            chain.pop();
            chainRoundId = roundId;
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

        // Update elastic Z-Layer 2 under-face lead-stub ONLY during live pointermove (never on terminal release)
        if (updateLeadStub && rig && typeof rig.setLeadStub === 'function' && chain.length > 0) {
          const headVIdx = logicalToVisualIndex(chain[chain.length - 1], layout.gridSize, hitRot);
          const rectsForStub = projectedRects || getCellRects(layout);
          const headRect = rectsForStub[headVIdx];
          if (headRect) {
            if (projectedRects) {
              rig.setLeadStub(currPos.x - headRect.cx, currPos.y - headRect.cy);
            } else {
              const unrot = toUnrotatedLocal(currPos.x, currPos.y, layout, rotTransform);
              rig.setLeadStub(unrot.x - headRect.cx, unrot.y - headRect.cy);
            }
          }
        }
        lastDragPos = currPos;
      }
    }
    return { expired: false, clippedLate };
  }

  function handlePointerMove(e) {
    if (destroyed || veiled) return;
    if (isAssay) {
      if (activePointerId === null && e.pointerType === 'mouse' && typeof callbacks.onHoverCell === 'function') {
        const interactiveCubePx = layout && Number.isFinite(layout.projectedMinCubePx)
          ? Math.min(layout.cubeSize, layout.projectedMinCubePx)
          : (layout?.cubeSize || 0);
        if (interactiveCubePx >= LAYOUT.minAssayInteractiveCubePx) {
          const hoverPos = getLocalCoords(e);
          const rotT = getActiveRotTransform();
          const hit = resolveHitTest(hoverPos.x, hoverPos.y, getHitTestRotation(rotT), rotT);
          setHoverLogical(hit ? hit.logicalIdx : -1);
        } else {
          setHoverLogical(-1);
        }
      }
      return;
    }
    if (e.pointerId != null && retiredPointers.has(e.pointerId)) return;
    if (checkDeadline()) return;
    if (activePointerId === null || e.pointerId !== activePointerId) {
      if (activePointerId === null && e.pointerType === 'mouse' && typeof callbacks.onHoverCell === 'function') {
        const hoverPos = getLocalCoords(e);
        const rotT = getActiveRotTransform();
        const hit = resolveHitTest(hoverPos.x, hoverPos.y, getHitTestRotation(rotT), rotT);
        setHoverLogical(hit ? hit.logicalIdx : -1);
      }
      return;
    }
    // Chorded mouse right-click while primary button is held clears & retires the drag cleanly (W4-S2-02)
    if (e.pointerType === 'mouse' && (e.button === 2 || ((Number(e.buttons) || 0) & 2) !== 0)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      clearChain('right_click');
      return;
    }
    // Tap-Only tremor assist disables pointermove drag extension completely (WF-5 §5A.3)
    if (tapOnly || downLogicalIdx < 0) return;

    const samples = getCoalescedPointerEvents(e);
    const rotTransform = getActiveRotTransform();
    const hitRot = getHitTestRotation(rotTransform);
    const projectedRects = resolveProjectedRects();
    sweepActiveDragSamples(samples, {
      rotTransform,
      hitRot,
      projectedRects,
      updateLeadStub: true,
      allowPendingPromotion: true,
    });
  }

  function handlePointerLeave() {
    setHoverLogical(-1);
  }

  function handlePointerUp(e) {
    if (destroyed) return;
    // Secondary mouse button lift never consumes a retired primary pointer or starts a tap
    if (e.pointerType === 'mouse' && e.button === 2) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    if (e.pointerId != null && retiredPointers.has(e.pointerId)) {
      const retired = retiredPointers.get(e.pointerId);
      retiredPointers.delete(e.pointerId);
      releaseCaptureSafe(e.pointerId);
      const upPos = getLocalCoords(e);
      const rotT = getActiveRotTransform();
      const upHit = resolveHitTest(upPos.x, upPos.y, getHitTestRotation(rotT), rotT);
      pendingRetiredClick = {
        expiresAtMs: clock.now() + INPUT_GUARDS.touchClickDedupMs,
        downLogicalIdx: retired ? retired.downLogicalIdx : -1,
        upLogicalIdx: upHit ? upHit.logicalIdx : -1,
      };
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    if (checkDeadline()) {
      if (e.pointerId != null && expiryHeldPointerIds.has(e.pointerId)) {
        expiryHeldPointerIds.delete(e.pointerId);
        lastExpiryPointerUpMs = clock.now();
        releaseCaptureSafe(e.pointerId);
      }
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }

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
      if (pendingOpeningInput && pendingOpeningInput.pointerId === e.pointerId) {
        pendingOpeningInput.released = true;
      }
      return;
    }

    const localPos = getLocalCoords(e);
    const evtTs = eventTimestamp(e);
    const prevDownIdx = downLogicalIdx;
    const wasDrag = fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE;
    const pinned = turnContact, waitForStop = deferTap;
    const releasedId = activePointerId;

    // Share the exact swept-step routine on the final in-time pointerup sample of an active drag (W4-S2-03, W6-S5-07)
    if (wasDrag && !tapOnly && !veiled && !isAssay && prevDownIdx >= 0) {
      const upSamples = getCoalescedPointerEvents(e);
      const hasMovement =
        upSamples.length > 1 ||
        !lastDragPos ||
        localPos.x !== lastDragPos.x ||
        localPos.y !== lastDragPos.y;
      if (hasMovement) {
        const rotTransform = getActiveRotTransform();
        const hitRot = getHitTestRotation(rotTransform);
        const projectedRects = resolveProjectedRects();
        const sweepRes = sweepActiveDragSamples(upSamples, {
          rotTransform,
          hitRot,
          projectedRects,
          updateLeadStub: false,
          allowPendingPromotion: false,
        });
        if (sweepRes.expired || isAssay) {
          if (releasedId != null && expiryHeldPointerIds.has(releasedId)) {
            expiryHeldPointerIds.delete(releasedId);
            lastExpiryPointerUpMs = clock.now();
          }
          resetPointerTracking();
          releaseCaptureSafe(releasedId);
          if (typeof e.preventDefault === 'function') e.preventDefault();
          return;
        }
      }
    }

    resetPointerTracking();
    releaseCaptureSafe(releasedId);

    if (veiled) {
      if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
      return;
    }

    if (isAssay) {
      if (shouldBlockPostExpiryEvent(e)) return;
      const hit = resolveHitTest(localPos.x, localPos.y, rotation, null);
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

    fsmState = prePointerDownFsmState;
    if (waitForStop) {
      pendingRotatePointer = { pointerId: releasedId, logicalIdx: prevDownIdx, evtTs, localPos, roundId };
      return;
    }
    // Discrete tap (mouse click, touch tap, or Tap-Only)
    const rotTransform = getActiveRotTransform();
    const hitRot = getHitTestRotation(rotTransform);
    const upHit = resolveHitTest(localPos.x, localPos.y, hitRot, rotTransform);
    const chosenIdx = !pinned && upHit ? upHit.logicalIdx : prevDownIdx;
    if (chosenIdx >= 0) {
      tapCube(chosenIdx, { ts: evtTs, source: 'tap' });
    }
  }

  function handlePointerCancel(e) {
    if (destroyed) return;
    if (e && e.pointerId != null && retiredPointers.has(e.pointerId)) {
      if (e.type !== 'lostpointercapture') retiredPointers.delete(e.pointerId);
      return;
    }
    if (e && e.pointerId != null) {
      if (
        pendingOpeningInput &&
        pendingOpeningInput.pointerId === e.pointerId &&
        (e.type !== 'lostpointercapture' || !pendingOpeningInput.released)
      ) {
        pendingOpeningInput = null;
      }
      if (
        pendingRotatePointer &&
        pendingRotatePointer.pointerId === e.pointerId &&
        e.type !== 'lostpointercapture'
      ) {
        pendingRotatePointer = null;
      }
    }
    if (checkDeadline()) {
      if (e && e.type !== 'lostpointercapture' && e.pointerId != null && expiryHeldPointerIds.has(e.pointerId)) {
        expiryHeldPointerIds.delete(e.pointerId);
      }
      return;
    }
    if (e && e.type !== 'lostpointercapture' && e.pointerId != null && expiryHeldPointerIds.has(e.pointerId)) {
      expiryHeldPointerIds.delete(e.pointerId);
    }
    if (activePointerId === null || (e && e.pointerId !== activePointerId)) return;
    if (e?.type === 'lostpointercapture' && e.target && e.target !== gridElement) return;
    abortActiveDrag(e?.type || 'pointercancel');
  }

  // ERR-04: Bind click on gridcell buttons calling tapCube strictly when NOT preceded by wrapper pointerup within 350ms
  function handleWrapperClick(e) {
    if (destroyed || veiled) return;
    if (checkDeadline()) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    const now = clock.now();
    if (pendingRetiredClick) {
      if (now < pendingRetiredClick.expiresAtMs) {
        const target = e.target;
        const rawIdx =
          target && typeof target.getAttribute === 'function' && target.getAttribute('role') === 'gridcell'
            ? target.getAttribute('data-logical-index')
            : null;
        const clickIdx = rawIdx !== null && rawIdx !== '' ? Number(rawIdx) : -1;
        const matchesRetired =
          clickIdx < 0 ||
          clickIdx === pendingRetiredClick.upLogicalIdx ||
          clickIdx === pendingRetiredClick.downLogicalIdx ||
          (pendingRetiredClick.upLogicalIdx < 0 && pendingRetiredClick.downLogicalIdx < 0);
        pendingRetiredClick = null;
        if (matchesRetired) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          return;
        }
      } else {
        pendingRetiredClick = null;
      }
    }
    if (shouldBlockPostExpiryEvent(e)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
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
    if (!destroyed && !veiled && !isAssay && (chain.length > 0 || activePointerId !== null)) {
      clearChain('right_click');
    }
  }

  // Abort active drag cleanly on resize / orientationchange / window.blur / Pause / pointercancel (WF-6 §3C.4)
  function abortActiveDrag(reason = 'abort') {
    const wasDragActive = fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE;
    const wasPending = fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING;
    const previous = beforeDrag;
    if (reason === 'pointercancel' || reason === 'lostpointercapture' || reason === 'destroy') {
      const releasedId = activePointerId;
      resetPointerTracking();
      releaseCaptureSafe(releasedId);
    } else {
      retireOwnedPointerGesture(reason);
    }
    pendingRotatePointer = null;
    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    if (wasDragActive) {
      if (previous && !isAssay) {
        ({ chain, typedTokens, matchedPaths, pathCycleIndex, swallowNextU } = previous);
        fsmState = prePointerDownFsmState;
      } else {
        chain = [];
        if (!isAssay) fsmState = L3_INPUT_STATES.INPUT_IDLE;
      }
      emitChainChange({ action: 'drag_abort', reason });
    } else if (wasPending && !isAssay) {
      fsmState = chain.length > 0 ? prePointerDownFsmState : L3_INPUT_STATES.INPUT_IDLE;
    }
    return wasDragActive || wasPending;
  }

  // ── W6-S3-03: Conflict-Free Keyboard Live Typing, Atomic Qu, Tab Cycle, WCAG Cursor & HA-3 Rotation ──
  function handleTypeLetter(rawLetter) {
    if (checkDeadline()) return { action: 'expired' };
    if (veiled || isAssay) return { action: 'ignored' };
    if (typeof callbacks.isInputBlocked === 'function' && callbacks.isInputBlocked()) return { action: 'ignored' };
    flushTurnTap();
    const letter = String(rawLetter || '').toUpperCase();
    if (!/^[A-Z]$/.test(letter)) return { action: 'ignored' };

    // Single-owner arbitration: typing cancels any active pointer drag or tap/cursor chain
    if (fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE || fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING) {
      abortActiveDrag('keyboard_override');
    } else if (fsmState !== L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE && chain.length > 0) {
      chain = [];
      resetTypingBuffer();
    }

    // Zero-timeout atomic Qu U-absorber (ERR-08, CD-WF4-04): swallowed 'U' emits 0 audio
    if (letter === 'U' && swallowNextU && fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE) {
      swallowNextU = false;
      const res = {
        action: 'swallow_u',
        letter: 'U',
        swallowedU: true,
        silent: true,
        word: getTypedBufferString(),
        path: [...chain],
        pathIndex: pathCycleIndex,
        pathCount: matchedPaths.length,
      };
      if (typeof callbacks.onTypeStep === 'function') callbacks.onTypeStep(res);
      return res;
    }

    const prevBuf = getTypedBufferString();
    const n = layout.gridSize;
    const pathOpts = { gridSize: n, veinIndices, ruleset, rotation };

    if (letter === 'Q') {
      // Match all Qu faces (both Qu faces on 5x5!), ranked 3x > 2x > 1x then visual rotated row-major start index
      const candQu = findWordPaths(faces, prevBuf + 'QU', pathOpts).filter(
        (entry) => entry.path.length > 0 && faces[entry.path[entry.path.length - 1]] === 'Qu',
      );
      if (candQu.length > 0) {
        typedTokens.push({ text: 'QU', isQu: true });
        swallowNextU = true; // zero-timeout atomic Qu
        matchedPaths = candQu;
        pathCycleIndex = 0;
        chain = [...matchedPaths[0].path];
        chainRoundId = roundId;
        fsmState = L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE;
        emitChainChange({ action: 'type', letter: 'Q', isQu: true, source: 'keyboard' });
        const res = {
          action: 'type',
          letter: 'Q',
          isQu: true,
          swallowedU: false,
          silent: false,
          word: getTypedBufferString(),
          path: [...chain],
          pathIndex: 0,
          pathCount: matchedPaths.length,
        };
        if (typeof callbacks.onTypeStep === 'function') callbacks.onTypeStep(res);
        return res;
      }
      // Fallback for hypothetical single-letter Q face
      const candSingleQ = findWordPaths(faces, prevBuf + 'Q', pathOpts);
      if (candSingleQ.length > 0) {
        typedTokens.push({ text: 'Q', isQu: false });
        swallowNextU = false;
        matchedPaths = candSingleQ;
        pathCycleIndex = 0;
        chain = [...matchedPaths[0].path];
        chainRoundId = roundId;
        fsmState = L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE;
        emitChainChange({ action: 'type', letter: 'Q', isQu: false, source: 'keyboard' });
        const res = {
          action: 'type',
          letter: 'Q',
          isQu: false,
          swallowedU: false,
          silent: false,
          word: getTypedBufferString(),
          path: [...chain],
          pathIndex: 0,
          pathCount: matchedPaths.length,
        };
        if (typeof callbacks.onTypeStep === 'function') callbacks.onTypeStep(res);
        return res;
      }
      // Mismatch preserves existing valid prefix (0ms lockout, WF-4 §2D)
      const mis = { action: 'mismatch', letter: 'Q', prefix: prevBuf, path: [...chain] };
      if (typeof callbacks.onTypeMismatch === 'function') callbacks.onTypeMismatch(mis);
      return mis;
    }

    // Standard A-Z letter (non-Q, or non-swallowed U)
    swallowNextU = false;
    const paths = findWordPaths(faces, prevBuf + letter, pathOpts);
    if (paths.length === 0) {
      const mis = { action: 'mismatch', letter, prefix: prevBuf, path: [...chain] };
      if (typeof callbacks.onTypeMismatch === 'function') callbacks.onTypeMismatch(mis);
      return mis;
    }

    typedTokens.push({ text: letter, isQu: false });
    matchedPaths = paths;
    pathCycleIndex = 0;
    chain = [...matchedPaths[0].path];
    chainRoundId = roundId;
    fsmState = L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE;
    emitChainChange({ action: 'type', letter, isQu: false, source: 'keyboard' });
    const res = {
      action: 'type',
      letter,
      isQu: false,
      swallowedU: false,
      silent: false,
      word: getTypedBufferString(),
      path: [...chain],
      pathIndex: 0,
      pathCount: matchedPaths.length,
    };
    if (typeof callbacks.onTypeStep === 'function') callbacks.onTypeStep(res);
    return res;
  }

  function handleBackspace() {
    if (checkDeadline()) return { action: 'expired' };
    if (veiled || isAssay) return { action: 'ignored' };

    if (fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE && typedTokens.length > 0) {
      // Atomic Qu peel: pops entire { text: 'QU', isQu: true } token as 1 cube!
      const popped = typedTokens.pop();
      swallowNextU = false;
      const removedLogical = chain.length > 0 ? chain[chain.length - 1] : -1;

      if (typedTokens.length === 0) {
        matchedPaths = [];
        pathCycleIndex = 0;
        chain = [];
        chainRoundId = roundId;
        fsmState = L3_INPUT_STATES.INPUT_IDLE;
      } else {
        const remBuf = getTypedBufferString();
        matchedPaths = findWordPaths(faces, remBuf, {
          gridSize: layout.gridSize,
          veinIndices,
          ruleset,
          rotation,
        });
        pathCycleIndex = 0;
        chain = matchedPaths.length > 0 ? [...matchedPaths[0].path] : [];
        chainRoundId = roundId;
        if (chain.length === 0) fsmState = L3_INPUT_STATES.INPUT_IDLE;
      }

      emitChainChange({ action: 'peel', removedLogical, peeledQu: popped.isQu, source: 'keyboard' });
      if (typeof callbacks.onPeel === 'function') {
        callbacks.onPeel({ removedLogical, peeledQu: popped.isQu, path: [...chain], source: 'keyboard' });
      }
      return { action: 'peel', peeledQu: popped.isQu, word: getTypedBufferString(), path: [...chain] };
    }

    if (chain.length > 0) {
      const removedLogical = chain.pop();
      chainRoundId = roundId;
      if (chain.length === 0) fsmState = L3_INPUT_STATES.INPUT_IDLE;
      emitChainChange({ action: 'peel', removedLogical, source: 'keyboard' });
      if (typeof callbacks.onPeel === 'function') {
        callbacks.onPeel({ removedLogical, path: [...chain], source: 'keyboard' });
      }
      return { action: 'peel', removedLogical, path: [...chain] };
    }

    return { action: 'none' };
  }

  // Tab cycles alternate valid paths ONLY while typing buffer is non-empty (CD-WF4-04, ERR-08)
  function handleTabCycle(reverse = false) {
    if (checkDeadline()) return { handled: false, expired: true };
    if (veiled || isAssay) return { handled: false };
    if (fsmState !== L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE || typedTokens.length === 0) {
      return { handled: false };
    }
    if (matchedPaths.length <= 1) {
      return { handled: false, cycled: false, index: pathCycleIndex, total: matchedPaths.length, path: [...chain] };
    }
    const delta = reverse ? -1 : 1;
    pathCycleIndex = (pathCycleIndex + delta + matchedPaths.length) % matchedPaths.length;
    chain = [...matchedPaths[pathCycleIndex].path];
    chainRoundId = roundId;
    emitChainChange({ action: 'path_cycle', pathIndex: pathCycleIndex, pathCount: matchedPaths.length, source: 'keyboard' });
    if (typeof callbacks.onPathCycle === 'function') {
      callbacks.onPathCycle({ path: [...chain], index: pathCycleIndex, total: matchedPaths.length });
    }
    if (ariaGrid && typeof ariaGrid.getAnnouncer === 'function') {
      ariaGrid.getAnnouncer().announcePathCycle(pathCycleIndex, matchedPaths.length);
    }
    return { handled: true, cycled: true, index: pathCycleIndex, total: matchedPaths.length, path: [...chain] };
  }

  function acceptGridFocus(index) {
    if (veiled || !Number.isInteger(index) || index < 0 || index >= layout.gridSize ** 2) return;
    if (index !== focusedVisualIndex) {
      focusedVisualIndex = index;
      ariaGrid?.setFocusedVisualIndex?.(index, { focusDom: false });
    }
  }

  function moveGridCursor(key, ctrlKey = false) {
    if (checkDeadline()) return null;
    if (veiled) return null;
    const n = layout.gridSize;
    let vr = Math.floor(focusedVisualIndex / n);
    let vc = focusedVisualIndex % n;

    if (key === 'ArrowUp') vr = Math.max(0, vr - 1);
    else if (key === 'ArrowDown') vr = Math.min(n - 1, vr + 1);
    else if (key === 'ArrowLeft') vc = Math.max(0, vc - 1);
    else if (key === 'ArrowRight') vc = Math.min(n - 1, vc + 1);
    else if (key === 'Home') {
      vr = ctrlKey ? 0 : vr;
      vc = 0;
    } else if (key === 'End') {
      vr = ctrlKey ? n - 1 : vr;
      vc = n - 1;
    } else {
      return null;
    }

    focusedVisualIndex = vr * n + vc;
    const logicalIdx = visualToLogicalIndex(focusedVisualIndex, n, rotation);
    if (ariaGrid && typeof ariaGrid.setFocusedVisualIndex === 'function') {
      ariaGrid.setFocusedVisualIndex(focusedVisualIndex, { focusDom: true });
    }
    if (typeof callbacks.onAnyUserInput === 'function') {
      callbacks.onAnyUserInput({ type: 'keydown', key });
    }
    if (typeof callbacks.onCursorMove === 'function') {
      callbacks.onCursorMove({ vr, vc, vIdx: focusedVisualIndex, logicalIdx });
    }
    return { vr, vc, vIdx: focusedVisualIndex, logicalIdx };
  }

  function activateGridCursor() {
    if (checkDeadline()) return { action: 'expired' };
    if (veiled) return { action: 'ignored_veiled' };
    const n = layout.gridSize;
    const logicalIdx = visualToLogicalIndex(focusedVisualIndex, n, rotation);
    return tapCube(logicalIdx, { ts: clock.now(), source: 'keyboard_cursor' });
  }

  // HA-3 Chain-Preserving 90-Degree Rotation (ERR-08, CD-WF4-04):
  // - Cancels continuous DRAG_TRACE_ACTIVE cleanly
  // - Preserves & remaps TAP_CHAIN_ACTIVE, KEYBOARD_TYPE_ACTIVE, and KEYBOARD_CURSOR_ACTIVE in logical indices
  // - Moves roving CellSocket cursor to rotated visual coords when chain.length > 0; keeps visual (r,c) when chain empty
  function rotateTray(dir) {
    if (checkDeadline()) return null;
    if (veiled) return null;
    flushTurnTap();
    const stepDir = dir < 0 ? -1 : 1;
    if (typeof callbacks.onAnyUserInput === 'function') {
      callbacks.onAnyUserInput({ type: 'rotate', dir: stepDir });
    }
    const n = layout.gridSize;
    const prevRotation = rotation;
    const nextRotation = normalizeRotation(prevRotation + stepDir);
    const prevFocusedLogical = visualToLogicalIndex(focusedVisualIndex, n, prevRotation);

    let chainPreserved = false;
    if (fsmState === L3_INPUT_STATES.DRAG_TRACE_ACTIVE || fsmState === L3_INPUT_STATES.POINTER_DOWN_PENDING) {
      abortActiveDrag('rotate');
      chainPreserved = chain.length > 0;
    } else if (chain.length > 0) {
      chainPreserved = true;
    }

    rotation = nextRotation;
    rotationStartedAtMs = clock.now();

    // Re-rank matchedPaths under nextRotation while locking onto the preserved logical chain
    if (fsmState === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE && typedTokens.length > 0 && chain.length > 0) {
      const preservedChain = [...chain];
      const buf = getTypedBufferString();
      const reranked = findWordPaths(faces, buf, {
        gridSize: n,
        veinIndices,
        ruleset,
        rotation: nextRotation,
      });
      matchedPaths = reranked;
      const matchIdx = reranked.findIndex((entry) => samePath(entry.path, preservedChain));
      if (matchIdx >= 0) {
        pathCycleIndex = matchIdx;
        chain = [...reranked[matchIdx].path];
      } else {
        pathCycleIndex = 0;
      }
    }

    // ERR-08 roving cursor focus rule
    if (chain.length > 0) {
      focusedVisualIndex = logicalToVisualIndex(prevFocusedLogical, n, nextRotation);
    }
    if (ariaGrid && typeof ariaGrid.setFocusedVisualIndex === 'function') {
      ariaGrid.setFocusedVisualIndex(focusedVisualIndex, { focusDom: false });
    }

    const turnRoundId = roundId;
    if (rig && typeof rig.rotate === 'function') {
      rig.rotate(stepDir, {
        onDetent: (orient, meta) => {
          if (turnRoundId !== roundId) return;
          callbacks.onTurnDetent?.(orient, turnRoundId, meta);
        },
        onComplete: () => {
          if (turnRoundId !== roundId) return;
          onRotationComplete(undefined, turnRoundId);
        },
      });
    }

    if (ariaGrid && typeof ariaGrid.getAnnouncer === 'function') {
      ariaGrid.getAnnouncer().announceRotation(stepDir);
    }

    const turnGen = typeof rig?.getTurnGen === 'function' ? rig.getTurnGen() : 0;
    emitChainChange({ action: 'rotate', dir: stepDir, rotation: nextRotation, chainPreserved, turnGen });
    const result = {
      dir: stepDir,
      prevRotation,
      nextRotation,
      chainPreserved,
      chain: [...chain],
      focusedVisualIndex,
      turnGen,
    };
    if (typeof callbacks.onRotate === 'function') {
      callbacks.onRotate(result);
    }
    return result;
  }

  function clearPressedKeys() {
    pressedKeys.clear();
    heldKeysAtExpiry.clear();
  }

  function consumeKeyEvent(ev) {
    if (ev && typeof ev === 'object') consumedKeyEvents.add(ev);
  }

  function handleKeyDown(e) {
    // The summary and grid share a document listener. Skip, hosted dialogs, active sheets, and UI Escape own their keys.
    if (destroyed || !e || consumedKeyEvents.has(e) || (isAssay && e.defaultPrevented)) return;
    if (typeof callbacks.isHostDialogOpen === 'function' && callbacks.isHostDialogOpen()) return;
    if (isEditableFormTarget(e.target)) return;
    pendingRetiredClick = null;

    const key = typeof e.key === 'string' ? e.key : '';
    const keyId = normalizeKeyId(e);
    if (keyId) pressedKeys.add(keyId);

    // Symmetrical 0:00.0 Keyboard Expiry Guard (ERR-10, CD-WF5-10):
    // Block held repeats, pre-expiry held keys until keyup, and Enter/Space inside 300ms window
    if (isAssay && (key === 'Enter' || key === ' ' || key === 'Spacebar')) {
      if (shouldBlockPostExpiryEvent(e)) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        return;
      }
    }

    // Alt+M -> Master Mute (CD-WF4-10: NEVER bare 'M'!)
    if (e.altKey && !e.ctrlKey && !e.metaKey && (key === 'm' || key === 'M')) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof callbacks.onToggleMute === 'function') callbacks.onToggleMute();
      return;
    }

    // Active sheets (Lookup, Specimen Case, Settings, About, Mode Drawer) and inline confirms own keyboard input (W5-P-N03).
    if (typeof callbacks.isInputBlocked === 'function' && callbacks.isInputBlocked()) return;

    // Enforce monotonic 0:00.0 deadline before any gameplay key mutates, clears, rotates, or submits (W1-P-N01).
    if (!isAssay && key !== 'Shift' && key !== 'Control' && key !== 'Alt' && key !== 'Meta' && checkDeadline()) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }

    // Conflict-free 90° Rotation: [ / ] or Alt+ArrowLeft / Alt+ArrowRight (Active Play & Assay HA-5)
    if (!veiled && !e.ctrlKey && !e.metaKey) {
      if (e.altKey && key === 'ArrowLeft') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        rotateTray(-1);
        return;
      }
      if (e.altKey && key === 'ArrowRight') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        rotateTray(1);
        return;
      }
      if (!e.altKey && key === controls.rotateCcw) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        rotateTray(-1);
        return;
      }
      if (!e.altKey && key === controls.rotateCw) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        rotateTray(1);
        return;
      }
    }

    // Escape: Clear active non-empty chain, else delegate to Pause/drawer precedence (W5-P-N02: single-owner & anti-repeat)
    if (key === 'Escape') {
      if (e.defaultPrevented || consumedKeyEvents.has(e)) return;
      if (e.repeat) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        return;
      }
      if (!veiled && !isAssay && chain.length > 0) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        clearChain('escape');
        return;
      }
      if (typeof callbacks.onEscapeEmpty === 'function') {
        callbacks.onEscapeEmpty({ isAssay, veiled });
      }
      return;
    }

    if (veiled) {
      // Allow Space/Enter or bare A-Z to skip an active pre-round 3D/2.5D cube tumble cleanly (W6-S5-12)
      if (typeof callbacks.isTumbling === 'function' && callbacks.isTumbling()) {
        if (key === ' ' || key === 'Spacebar' || key === 'Enter') {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof callbacks.onSkipTumble === 'function') callbacks.onSkipTumble();
          return;
        }
        if (!isAssay && !e.altKey && !e.ctrlKey && !e.metaKey && /^[a-zA-Z]$/.test(key)) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof callbacks.onSkipTumble === 'function') callbacks.onSkipTumble();
          if (!veiled) {
            if (typeof callbacks.onAnyUserInput === 'function') {
              callbacks.onAnyUserInput({ type: 'keydown', key });
            }
            handleTypeLetter(key);
          }
          return;
        }
      }
      return;
    }

    // Tab: cycles alternate valid paths ONLY while keyboard typing buffer has >=2 paths AND focus is on the tray/preview/body.
    // When empty, single-path, or focused on an external HUD control, NEVER preventDefault -> zero WCAG trap!
    if (key === 'Tab') {
      const targetTag = String(e.target?.tagName || '').toUpperCase();
      const externalFocus =
        Boolean(e.target) &&
        e.target !== keyTarget &&
        targetTag !== 'BODY' &&
        targetTag !== 'HTML' &&
        e.target.id !== 'btn-trace-preview' &&
        (!gridElement || !isInsideElement(e.target, gridElement));
      if (externalFocus) return;
      const res = handleTabCycle(Boolean(e.shiftKey));
      if (res.handled && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      return;
    }

    // WCAG Roving Grid Cursor navigation (Arrows without Alt, Home/End, Ctrl+Home/End)
    // In Assay Review, only handle grid arrows when focus is inside the grid (never hijack Assay tablist arrows)
    if (
      !e.altKey &&
      !e.metaKey &&
      (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End')
    ) {
      if (isAssay && gridElement && !isInsideElement(e.target, gridElement)) {
        return;
      }
      if (!e.ctrlKey || key === 'Home' || key === 'End') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        moveGridCursor(key, Boolean(e.ctrlKey));
      }
      return;
    }

    const targetIsExternalButton =
      e.target &&
      String(e.target.tagName || '').toUpperCase() === 'BUTTON' &&
      (!gridElement || !isInsideElement(e.target, gridElement));

    // Space: WCAG gridcell activation (never hijacks Space on external HUD buttons — CD-WF1-12)
    if ((key === ' ' || key === 'Spacebar') && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (targetIsExternalButton) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      activateGridCursor();
      return;
    }

    // Enter: claims active chain (Active Play) or triggers NK-08 Assay cube filter when focused in grid
    if (key === 'Enter' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (targetIsExternalButton) return;
      if (isAssay) {
        if (gridElement && isInsideElement(e.target, gridElement)) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          activateGridCursor();
        }
        return;
      }
      if (chain.length > 0) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        claimActiveChain('keyboard');
      }
      return;
    }

    // Backspace: atomic Qu peel / 1-step chain peel
    if (key === 'Backspace' && !isAssay && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (chain.length > 0 || typedTokens.length > 0) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        handleBackspace();
      }
      return;
    }

    // Bare A-Z strictly reserved for live word typing (CD-WF1-12)
    if (!isAssay && !e.altKey && !e.ctrlKey && !e.metaKey && /^[a-zA-Z]$/.test(key)) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof callbacks.onAnyUserInput === 'function') {
        callbacks.onAnyUserInput({ type: 'keydown', key });
      }
      handleTypeLetter(key);
    }
  }

  function handleKeyUp(e) {
    if (!e) return;
    const keyId = normalizeKeyId(e);
    if (keyId) {
      pressedKeys.delete(keyId);
      heldKeysAtExpiry.delete(keyId);
    }
    if (typeof e.key === 'string' && e.key) {
      pressedKeys.delete(e.key);
      heldKeysAtExpiry.delete(e.key);
    }
  }

  // Synchronous 0:00.0 Expiry Auto-Commit & Symmetrical Pointer+Keyboard Guard (ERR-10, CD-WF1-06, CD-WF6-07)
  function onRoundExpire(expectedRoundId) {
    if (expectedRoundId !== undefined && expectedRoundId !== roundId) {
      return {
        autoCommitPath: [],
        autoCommitWord: '',
        expandedLength: 0,
        validLength: false,
        releasedPointerId: null,
        heldKeysAtExpiry: [],
        staleRound: true,
      };
    }
    const autoCommitPath = hasOwnedValidChain() ? [...chain] : [];
    const autoCommitWord = autoCommitPath.length > 0 ? pathToWord(faces, autoCommitPath) : '';
    const expandedLength = autoCommitPath.length > 0 ? expandedPathLength(faces, autoCommitPath) : 0;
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

    // Snapshot all keys held across 0:00.0 so held Enter/Space/repeats cannot skip Beat 1 or Replay
    heldKeysAtExpiry.clear();
    for (const k of pressedKeys) heldKeysAtExpiry.add(k);

    if (rig && typeof rig.clearLeadStub === 'function') rig.clearLeadStub();
    chain = [];
    chainRoundId = roundId;
    resetTypingBuffer();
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
      heldKeysAtExpiry: Array.from(heldKeysAtExpiry),
    };
  }

  function shouldBlockPostExpiryEvent(evt) {
    if (!Number.isFinite(expiryTimestampMs)) return false;
    const now = clock.now();
    const type = evt && evt.type ? evt.type : '';

    if (type === 'keydown') {
      if (evt.repeat) return true;
      const keyId = normalizeKeyId(evt);
      if ((keyId && heldKeysAtExpiry.has(keyId)) || (evt.key && heldKeysAtExpiry.has(evt.key))) {
        return true;
      }
      if (now - expiryTimestampMs < INPUT_GUARDS.expiryGuardMs) {
        return true;
      }
      return false;
    }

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
    return (
      expiryHeldPointerIds.size > 0 ||
      heldKeysAtExpiry.size > 0 ||
      clock.now() - expiryTimestampMs < INPUT_GUARDS.expiryGuardMs
    );
  }

  function onRotationStart() {
    rotationStartedAtMs = clock.now();
  }

  function onRotationComplete(nextRotation, expectedRoundId) {
    if (expectedRoundId !== undefined && expectedRoundId !== roundId) return;
    if (nextRotation !== undefined) {
      rotation = normalizeRotation(nextRotation);
    }
    rotationStartedAtMs = -Infinity;
    deferTap = false;
    flushTurnTap();
    callbacks.onTurnSettled?.();
  }

  function flushTurnTap() {
    if (checkDeadline()) {
      pendingRotatePointer = null;
      return;
    }
    const tap = pendingRotatePointer;
    pendingRotatePointer = null;
    if (!tap || tap.roundId !== roundId || veiled || isAssay || destroyed) return;
    const idx = tap.logicalIdx >= 0 ? tap.logicalIdx :
      hitTestPhase1Cell(tap.localPos.x, tap.localPos.y, layout, rotation)?.logicalIdx;
    if (idx != null) tapCube(idx, { ts: tap.evtTs, source: 'tap' });
  }

  function onTumbleComplete(expectedRoundId) {
    if (expectedRoundId !== undefined && expectedRoundId !== roundId) return;
    veiled = false;
    if (pendingOpeningInput) {
      const buf = pendingOpeningInput;
      pendingOpeningInput = null;
      if (buf.roundId === roundId && !isAssay && buf.kind === 'pointerdown') {
        if (buf.released) {
          const hit = resolveHitTest(buf.localPos.x, buf.localPos.y, rotation, null);
          if (hit) tapCube(hit.logicalIdx, { ts: buf.evtTs, source: 'tap' });
        } else {
          beginPointerAt(buf.localPos, buf.pointerId, buf.pointerType, buf.evtTs);
        }
      }
    }
  }

  function setBoardState(next = {}) {
    if (Array.isArray(next.faces)) {
      roundId = nextRoundIdentity(next.roundId);
      clearTransientState({
        resetCursor: next.resetCursor !== false,
        veiled: next.veiled,
      });
      faces = next.faces.map(normalizeFace);
      chainRoundId = roundId;
    }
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
      if (focusedVisualIndex >= layout.gridSize * layout.gridSize) focusedVisualIndex = 0;
    }
  }

  function setGeometryProvider(provider = {}) {
    geometry.hitTestCell = typeof provider?.hitTestCell === 'function' ? provider.hitTestCell : null;
    geometry.getCellRects = typeof provider?.getCellRects === 'function' ? provider.getCellRects : null;
  }

  function setVeiled(nextVeiled) {
    const v = Boolean(nextVeiled);
    if (v && !veiled) {
      abortActiveDrag('veil_close');
      setHoverLogical(-1);
    }
    veiled = v;
  }

  function setAssayMode(nextAssay) {
    const next = Boolean(nextAssay);
    if (next !== isAssay) setHoverLogical(-1);
    isAssay = next;
    if (isAssay) {
      abortActiveDrag('enter_assay');
      chain = [];
      chainRoundId = roundId;
      resetTypingBuffer();
      fsmState = L3_INPUT_STATES.ASSAY_INSPECT_ONLY;
    } else {
      expiryTimestampMs = -Infinity;
      expiryHeldPointerIds.clear();
      heldKeysAtExpiry.clear();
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

  function setControls(nextControls = {}) {
    if (isValidNonAlphaControlKey(nextControls.rotateCcw)) {
      controls.rotateCcw = nextControls.rotateCcw;
    }
    if (isValidNonAlphaControlKey(nextControls.rotateCw)) {
      controls.rotateCw = nextControls.rotateCw;
    }
  }

  if (gridElement && typeof gridElement.addEventListener === 'function') {
    gridElement.addEventListener('pointerdown', handlePointerDown);
    gridElement.addEventListener('pointermove', handlePointerMove);
    gridElement.addEventListener('pointerup', handlePointerUp);
    gridElement.addEventListener('pointercancel', handlePointerCancel);
    gridElement.addEventListener('lostpointercapture', handlePointerCancel);
    gridElement.addEventListener('pointerleave', handlePointerLeave);
    gridElement.addEventListener('click', handleWrapperClick);
    gridElement.addEventListener('contextmenu', handleContextMenu);
  }
  if (keyTarget && typeof keyTarget.addEventListener === 'function') {
    keyTarget.addEventListener('keydown', handleKeyDown);
    keyTarget.addEventListener('keyup', handleKeyUp);
  }

  function destroy() {
    destroyed = true;
    setHoverLogical(-1);
    abortActiveDrag('destroy');
    clearPressedKeys();
    retiredPointers.clear();
    pendingRetiredClick = null;
    if (gridElement && typeof gridElement.removeEventListener === 'function') {
      gridElement.removeEventListener('pointerdown', handlePointerDown);
      gridElement.removeEventListener('pointermove', handlePointerMove);
      gridElement.removeEventListener('pointerup', handlePointerUp);
      gridElement.removeEventListener('pointercancel', handlePointerCancel);
      gridElement.removeEventListener('lostpointercapture', handlePointerCancel);
      gridElement.removeEventListener('pointerleave', handlePointerLeave);
      gridElement.removeEventListener('click', handleWrapperClick);
      gridElement.removeEventListener('contextmenu', handleContextMenu);
    }
    if (keyTarget && typeof keyTarget.removeEventListener === 'function') {
      keyTarget.removeEventListener('keydown', handleKeyDown);
      keyTarget.removeEventListener('keyup', handleKeyUp);
    }
  }

  return {
    getState: () => ({
      roundId,
      chainRoundId,
      fsmState,
      chain: [...chain],
      word: pathToWord(faces, chain),
      typedBuffer: getTypedBufferString(),
      swallowNextU,
      pathIndex: pathCycleIndex,
      pathCount: matchedPaths.length,
      focusedVisualIndex,
      expandedLength: expandedPathLength(faces, chain),
      rotation,
      veiled,
      isAssay,
      tapOnly,
      activePointerId,
      expiryHeldPointerIds: Array.from(expiryHeldPointerIds),
      heldKeysAtExpiry: Array.from(heldKeysAtExpiry),
      postExpiryGuarded: isPostExpiryGuarded(),
    }),
    resetForNewRound,
    setBoardState,
    setLayout,
    setGeometryProvider,
    setVeiled,
    setAssayMode,
    setTapOnly,
    setControls,
    tapCube,
    claimActiveChain,
    claimFromTracePreview,
    clearChain,
    abortActiveDrag,
    handleTypeLetter,
    handleBackspace,
    handleTabCycle,
    acceptGridFocus,
    moveGridCursor,
    activateGridCursor,
    rotateTray,
    handleKeyDown,
    handleKeyUp,
    consumeKeyEvent,
    clearPressedKeys,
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

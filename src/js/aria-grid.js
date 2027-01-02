// Permanent pointer-events: auto 1:1 Physical-Rect ARIA Grid Overlay & 3-Tier aria-live Announcer.
// Authoritative spec: WF-5 §5B, WF-6 ERR-04, CD-WF1-13, CD-WF5-02, CD-WF5-12, CD-WF6-03.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { INPUT_GUARDS, LAYOUT } from './config.js';
import { gameClock } from './clock.js';
import { logicalToVisualIndex, normalizeFace, normalizeRotation, visualToLogicalIndex } from './board.js';
import { resolveVeinBridgeMarker } from './materials.js';
import { getCellRects } from './render.js';
import { L3_INPUT_STATES } from './input.js';

export const ARIA_GRID_STYLES = Object.freeze({
  pointerEvents: 'auto', // permanent pointer-events: auto (CD-WF6-03, supersedes WF-5 §5B)
  touchAction: 'none',
  opacity: '0.001',
});

const SR_ONLY_STYLE =
  'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;pointer-events:none;';

// ── Label Builders (Zero Pipeline Jargon — CD-WF5-02) ────────────────────────
export function formatRouteStepsSummary({ path = [], faces = [], gridSize = 4, rotation = 0 } = {}) {
  if (!Array.isArray(path) || !path.length || !Array.isArray(faces) || !faces.length) return '';
  const n = gridSize === 5 ? 5 : 4;
  const rot = normalizeRotation(rotation);
  const steps = [];
  for (let i = 0; i < path.length; i++) {
    const lIdx = path[i];
    if (!Number.isInteger(lIdx) || lIdx < 0 || lIdx >= faces.length) continue;
    const vIdx = logicalToVisualIndex(lIdx, n, rot);
    const vr = Math.floor(vIdx / n) + 1;
    const vc = (vIdx % n) + 1;
    const face = normalizeFace(faces[lIdx] || 'A');
    steps.push(`${face} row ${vr} col ${vc}`);
  }
  if (!steps.length) return '';
  return `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}: ${steps.join(', ')}`;
}

export function formatCellAriaLabel(opts = {}) {
  const face = normalizeFace(opts.face || 'A');
  const vr = Math.max(0, Math.trunc(Number(opts.vr) || 0));
  const vc = Math.max(0, Math.trunc(Number(opts.vc) || 0));
  const rowNum = vr + 1;
  const colNum = vc + 1;
  const isAssay = Boolean(opts.isAssay);
  const veinMarker = resolveVeinBridgeMarker({
    ruleset: opts.ruleset,
    hasVein: Boolean(opts.isVein),
    isBridge: Boolean(opts.isBridge),
    isAssay,
  });

  const parts = [face];

  if (isAssay) {
    const stepNum = Number.isInteger(opts.assayStep) && opts.assayStep > 0 ? opts.assayStep : 0;
    const stepTotal = Number.isInteger(opts.assayStepTotal) && opts.assayStepTotal > 0 ? opts.assayStepTotal : 0;
    if (stepNum > 0) {
      parts.push(stepTotal > 0 ? `Step ${stepNum} of ${stepTotal}` : `Step ${stepNum}`);
    } else {
      parts.push('dimmed');
    }
    if (veinMarker.ariaLabel) parts.push(veinMarker.ariaLabel);
    if (stepNum === 0 && Boolean(opts.canAssayFilter)) {
      parts.push('filter words using this cube');
    }
  } else {
    if (veinMarker.ariaLabel) parts.push(veinMarker.ariaLabel);
    const selectedStep = Number.isInteger(opts.selectedStep) && opts.selectedStep > 0 ? opts.selectedStep : 0;
    const selectedTotal = Number.isInteger(opts.selectedTotal) && opts.selectedTotal > 0 ? opts.selectedTotal : 0;
    if (selectedStep > 0) {
      parts.push(selectedTotal > 0 ? `selected step ${selectedStep} of ${selectedTotal}` : `selected step ${selectedStep}`);
    }
    if (Boolean(opts.isGlint)) parts.push('Glint starting letter');
  }

  parts.push(`row ${rowNum} col ${colNum}`);
  return parts.join(', ');
}

export function formatTracePreviewAriaLabel(model = {}) {
  const ph = model.phase || 'empty';
  if (ph === 'covered' || model.veiled) return 'Sluice tray covered';
  const text = String(model.text || model.word || '').trim();
  const rs = model.ruleset === 'classic' ? 'classic' : 'quartz';
  const vh = rs === 'classic' ? 0 : Math.max(0, Math.floor(Number(model.veinHits) || 0));
  const veinPart = vh >= 2 ? '3x Vein Bridge' : vh === 1 ? '2x Quartz Vein' : '';
  const mm = String(model.mismatchLetter || '').trim().toUpperCase();
  if (ph === 'tracing' && text) {
    const parts = [model.showClaimChip ? `Submit ${text}` : `Current word trace: ${text}`];
    if (mm) parts.push(`no adjacent ${mm}`);
    if (veinPart) parts.push(veinPart);
    const routeSteps = typeof model.routeSteps === 'string' && model.routeSteps
      ? model.routeSteps
      : formatRouteStepsSummary({
          path: model.path,
          faces: model.faces,
          gridSize: model.gridSize,
          rotation: model.rotation,
        });
    if (routeSteps) parts.push(routeSteps);
    if (model.showTabChip) {
      const pc = Math.max(2, Math.floor(Number(model.pathCount ?? model.matchedPathCount) || 2));
      const pi = Math.max(0, Math.min(pc - 1, Math.floor(Number(model.pathIndex ?? model.matchedPathIndex) || 0)));
      parts.push(`path ${pi + 1} of ${pc}, Tab for alternate path, Escape to clear`);
    }
    const minLen = model.gridSize === 5 ? 4 : 3;
    const expLen = Math.max(0, Math.floor(Number(model.expandedLength) || text.length));
    if (model.isKeyboardTyping) {
      parts.push('Enter to submit');
    } else if (model.isDragChain) {
      parts.push(expLen >= minLen ? 'lift to submit' : `need ${minLen}+ letters`);
    } else if (model.isTapChain && !model.showClaimChip && expLen < minLen) {
      parts.push(`need ${minLen}+ letters`);
    }
    return parts.join(', ');
  }
  if ((ph === 'claim' || ph === 'specimen') && (model.word || text)) {
    const w = String(model.word || text).trim().toUpperCase();
    const pts = Math.max(0, Math.floor(Number(model.points) || 0));
    const sp = model.specimenBonusAwarded !== undefined ? Boolean(model.specimenBonusAwarded) : Boolean(model.isSpecimen || ph === 'specimen');
    const parts = [`Claimed ${w}`, `${pts} ${pts === 1 ? 'point' : 'points'}`];
    if (veinPart) parts.push(veinPart);
    if (sp) parts.push('Hot Springs Specimen, +5 included');
    return parts.join(', ');
  }
  if (ph === 'reject' && text) return `Trace rejected: ${text}`;
  return text ? `Current word trace: ${text}` : 'Current word trace';
}

export function formatTrayRouteDescription(opts = {}) {
  if (opts.veiled) return '';
  const path = Array.isArray(opts.path) ? opts.path : [];
  const faces = Array.isArray(opts.faces) ? opts.faces : [];
  if (!path.length || !faces.length) return '';
  const n = opts.gridSize === 5 ? 5 : 4;
  const rot = normalizeRotation(opts.rotation || 0);
  const rs = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const vh = rs === 'classic' ? 0 : Math.max(0, Math.floor(Number(opts.veinHits) || 0));
  const veinPart = vh >= 2 ? '3x Vein Bridge' : vh === 1 ? '2x Quartz Vein' : '';
  const word = String(opts.word || path.map((i) => normalizeFace(faces[i] || '')).join('')).trim().toUpperCase();
  const routeSteps = formatRouteStepsSummary({ path, faces, gridSize: n, rotation: rot });
  const parts = [];
  if (opts.isAssay) {
    parts.push(`Assay route ${word}`);
    if (opts.assayStatus) {
      const st = String(opts.assayStatus).toLowerCase();
      parts.push(st === 'claimed' ? 'Claimed' : st === 'contested' ? 'Contested' : st === 'rival' ? 'Rival' : 'Missed');
    }
    if (veinPart) parts.push(veinPart);
    if (routeSteps) parts.push(routeSteps);
    return parts.join(', ');
  }
  const minLen = n === 5 ? 4 : 3;
  const expLen = Math.max(0, Math.floor(Number(opts.expandedLength) || word.length));
  const fsm = String(opts.traceFsmState || '');
  const isKb = fsm === L3_INPUT_STATES.KEYBOARD_TYPE_ACTIVE;
  const isTap = fsm === L3_INPUT_STATES.TAP_CHAIN_ACTIVE || fsm === L3_INPUT_STATES.KEYBOARD_CURSOR_ACTIVE;
  const isDrag = fsm === L3_INPUT_STATES.DRAG_TRACE_ACTIVE;
  const showClaim = isTap && expLen >= minLen;
  parts.push(showClaim ? `Submit ${word}` : `Active route ${word}`);
  if (veinPart) parts.push(veinPart);
  if (routeSteps) parts.push(routeSteps);
  const pc = Math.max(1, Math.floor(Number(opts.matchedPathCount) || 1));
  const pi = Math.max(0, Math.min(pc - 1, Math.floor(Number(opts.matchedPathIndex) || 0)));
  if (pc > 1) parts.push(`path ${pi + 1} of ${pc}, Tab for alternate path, Escape to clear`);
  if (isKb) parts.push('Enter to submit');
  else if (isDrag) parts.push(expLen >= minLen ? 'lift to submit' : `need ${minLen}+ letters`);
  else if (isTap && !showClaim && expLen < minLen) parts.push(`need ${minLen}+ letters`);
  return parts.join(', ');
}

// ── 3-Tier Debounced aria-live Announcer (WF-5 §5B, CD-WF5-12, CD-WF6-22) ───
// Tier 1 (Silent): per-cube mouse/touch drag steps & 1s timer ticks -> NEVER announced.
// Tier 2 (Polite): debounced >= 400ms coalescing queue; rival claims throttled >= 10s.
// Tier 3 (Assertive): immediate Last-Light milestones (30s/15s/5s), 0:00.0 expiry, Pause Veil, OD1 warning.
export function createLiveAnnouncer(options = {}) {
  const clock = options.clock || gameClock;
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const politeDebounceMs =
    Number.isFinite(options.politeDebounceMs) && options.politeDebounceMs >= 0
      ? options.politeDebounceMs
      : INPUT_GUARDS.ariaLivePoliteDebounceMs; // 400ms
  const rivalThrottleMs =
    Number.isFinite(options.rivalThrottleMs) && options.rivalThrottleMs >= 0
      ? options.rivalThrottleMs
      : INPUT_GUARDS.ariaLiveRivalThrottleMs; // 10000ms

  let politeEl = options.politeEl || null;
  let assertiveEl = options.assertiveEl || null;
  let ownsPoliteEl = false;
  let ownsAssertiveEl = false;

  if (!politeEl && doc) {
    politeEl = doc.getElementById ? doc.getElementById('sr-live-polite') : null;
    if (!politeEl && doc.createElement) {
      politeEl = doc.createElement('div');
      politeEl.id = 'sr-live-polite';
      politeEl.setAttribute('aria-live', 'polite');
      politeEl.setAttribute('aria-atomic', 'true');
      politeEl.setAttribute('style', SR_ONLY_STYLE);
      if (options.container && options.container.appendChild) {
        options.container.appendChild(politeEl);
      } else if (doc.body && doc.body.appendChild) {
        doc.body.appendChild(politeEl);
      }
      ownsPoliteEl = true;
    }
  }

  if (!assertiveEl && doc) {
    assertiveEl = doc.getElementById ? doc.getElementById('sr-live-assertive') : null;
    if (!assertiveEl && doc.createElement) {
      assertiveEl = doc.createElement('div');
      assertiveEl.id = 'sr-live-assertive';
      assertiveEl.setAttribute('aria-live', 'assertive');
      assertiveEl.setAttribute('aria-atomic', 'true');
      assertiveEl.setAttribute('style', SR_ONLY_STYLE);
      if (options.container && options.container.appendChild) {
        options.container.appendChild(assertiveEl);
      } else if (doc.body && doc.body.appendChild) {
        doc.body.appendChild(assertiveEl);
      }
      ownsAssertiveEl = true;
    }
  }

  let pendingPoliteText = null;
  let pendingPoliteKind = null;
  let politeTimerId = null;
  let politeGen = 0;
  let lastRivalAnnounceMs = -Infinity;
  let lastMismatchAnnounceMs = -Infinity;
  const log = [];

  function writeRegion(el, text) {
    if (!el) return;
    // Clear then assign so identical back-to-back notices still trigger AT speech
    if (el.textContent === text) el.textContent = '';
    el.textContent = text;
  }

  function clearPolite() {
    politeGen += 1;
    if (politeTimerId !== null) {
      clock.clearTimeout(politeTimerId);
      politeTimerId = null;
    }
    pendingPoliteText = null;
    pendingPoliteKind = null;
    lastMismatchAnnounceMs = -Infinity;
    if (politeEl) politeEl.textContent = '';
  }

  function flushPolite(expectedGen = politeGen) {
    if (expectedGen !== politeGen) return null;
    if (politeTimerId !== null) {
      clock.clearTimeout(politeTimerId);
      politeTimerId = null;
    }
    if (pendingPoliteText === null) return null;
    const msg = pendingPoliteText;
    pendingPoliteText = null;
    pendingPoliteKind = null;
    writeRegion(politeEl, msg);
    log.push({ tier: 'polite', text: msg, tMs: clock.now() });
    return msg;
  }

  function announcePolite(message, opts = {}) {
    const clean = String(message || '').trim();
    if (!clean) return false;
    const kind = opts.kind || 'general';

    if (kind === 'rival') {
      // Never let a peripheral rival tally overwrite a pending player claim or refusal in the debounce window (W5-S5-04).
      if (pendingPoliteText !== null && pendingPoliteKind !== 'rival') {
        return false;
      }
      const now = clock.now();
      if (now - lastRivalAnnounceMs < rivalThrottleMs) {
        return false;
      }
      lastRivalAnnounceMs = now;
    }

    // Coalesce/replace any stale queued polite message within the 400ms debounce window
    politeGen += 1;
    const gen = politeGen;
    pendingPoliteText = clean;
    pendingPoliteKind = kind;
    if (politeTimerId !== null) {
      clock.clearTimeout(politeTimerId);
      politeTimerId = null;
    }
    if (opts.immediate || politeDebounceMs === 0) {
      flushPolite(gen);
      return true;
    }
    politeTimerId = clock.setTimeout(() => {
      politeTimerId = null;
      flushPolite(gen);
    }, politeDebounceMs);
    return true;
  }

  function announceAssertive(message, opts = {}) {
    const clean = String(message || '').trim();
    if (!clean) return false;
    // Prioritize the new assertive surface/alert by cancelling queued polite speech first (W6-S5-11, CD-WF6-22).
    if (opts.preservePolite !== true) clearPolite();
    writeRegion(assertiveEl, clean);
    log.push({ tier: 'assertive', text: clean, tMs: clock.now() });
    return true;
  }

  // Tier 1 Silent Drag / 1s Tick guard: explicit no-op so callers cannot spam AT
  function announceDragStep() {
    return false;
  }

  function announceClaim(sc = {}) {
    const word = String(sc.word || '').trim().toUpperCase();
    if (!word) return false;
    const pts = Math.max(0, Math.floor(Number(sc.totalPoints ?? sc.points) || 0));
    const parts = [`${word}, ${pts} ${pts === 1 ? 'point' : 'points'}`];
    if (sc.isBridge) parts.push('3x Vein Bridge');
    else if (Number(sc.veinHits) === 1) parts.push('2x Quartz Vein');
    const sp = sc.specimenBonusAwarded !== undefined ? Boolean(sc.specimenBonusAwarded) : Boolean(sc.isSpecimen);
    if (sp) parts.push('Hot Springs Specimen, +5 included');
    return announcePolite(`${parts.join(', ')}${sp ? '!' : '.'}`, { kind: 'claim' });
  }

  function announceRejection(reason, opts = {}) {
    const g = opts.gridSize === 5 ? 5 : 4;
    const word = String(opts.word || '').trim().toUpperCase();
    let msg = '';
    if (reason === 'too_short') {
      const min = g === 5 ? 4 : 3;
      const suffix = g === 5 ? ' on 5 by 5' : '';
      msg = word ? `${word} is too short. Need ${min} or more letters${suffix}.` : `Too short. Need ${min} or more letters${suffix}.`;
    } else if (reason === 'already_claimed') {
      msg = word ? `${word}, already claimed.` : 'Already claimed.';
    } else if (reason === 'not_in_list') {
      msg = word ? `${word}, not in word list.` : 'Not in word list.';
    } else if (reason === 'type_mismatch') {
      const letter = String(opts.letter || '').trim().toUpperCase();
      const prefix = String(opts.prefix || '').trim().toUpperCase();
      msg = letter ? (prefix ? `No adjacent ${letter} after ${prefix}.` : `No ${letter} on tray.`) : 'Letter not available on tray.';
      // Leading-edge bounded throttle (400ms): first refused extension announces immediately so fast recovery
      // (e.g., PINX + E + Enter) never drops the refusal, while rapid repeated mismatches coalesce (W4-P-N04).
      const now = clock.now();
      const isLeading = now - lastMismatchAnnounceMs >= politeDebounceMs;
      if (isLeading) lastMismatchAnnounceMs = now;
      return announcePolite(msg, { kind: 'rejection', immediate: isLeading });
    }
    if (!msg) return false;
    return announcePolite(msg, { kind: 'rejection', immediate: true });
  }

  function announceTimerMilestone(remainingSec, opts = {}) {
    const sec = Math.max(0, Math.round(Number(remainingSec) || 0));
    if (opts && opts.isLastLight && sec > 0) {
      return announceAssertive(`${sec} seconds remaining. Last light.`);
    }
    if (sec === 30) return announceAssertive('30 seconds remaining. Last light.');
    if (sec === 15) return announceAssertive('15 seconds remaining.');
    if (sec === 5) return announceAssertive('5 seconds remaining.');
    return false;
  }

  function announceRivalClaims(rivalName, claimCount) {
    const count = Math.max(0, Math.floor(Number(claimCount) || 0));
    const label = `${rivalName || 'Rival'} claims filed: ${count}`;
    return announcePolite(label, { kind: 'rival' });
  }

  function announceRotation(dir) {
    return announcePolite(dir < 0 ? 'Tray rotated 90 degrees counter-clockwise.' : 'Tray rotated 90 degrees clockwise.');
  }

  function announcePathCycle(index, total) {
    if (total <= 1) return false;
    return announcePolite(`Alternate path ${index + 1} of ${total}.`);
  }

  function clearAll() {
    clearPolite();
    if (assertiveEl) assertiveEl.textContent = '';
  }

  function destroy() {
    clearAll();
    if (ownsPoliteEl && politeEl && politeEl.parentNode) {
      politeEl.parentNode.removeChild(politeEl);
    }
    if (ownsAssertiveEl && assertiveEl && assertiveEl.parentNode) {
      assertiveEl.parentNode.removeChild(assertiveEl);
    }
    politeEl = null;
    assertiveEl = null;
  }

  return {
    announcePolite,
    announceAssertive,
    announceDragStep,
    announceClaim,
    announceRejection,
    announceTimerMilestone,
    announceRivalClaims,
    announceRotation,
    announcePathCycle,
    flushPolite,
    clearPolite,
    clearAll,
    getPoliteElement: () => politeEl,
    getAssertiveElement: () => assertiveEl,
    getPendingPolite: () => pendingPoliteText,
    getLog: () => [...log],
    resetRivalThrottle: () => { lastRivalAnnounceMs = -Infinity; lastMismatchAnnounceMs = -Infinity; },
    destroy,
  };
}

// ── Soft-Keyboard Ban Audit Helper (CD-WF5-12) ───────────────────────────────
// Verifies zero hidden <input>, <textarea>, or [contenteditable] exist inside the tray subtree.
export function findForbiddenSoftKeyboardInputs(rootEl) {
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return [];
  return Array.from(rootEl.querySelectorAll('input, textarea, [contenteditable]')).filter((el) => {
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT' && String(el.type || '').toLowerCase() === 'range') return false;
    const ce = el.getAttribute ? el.getAttribute('contenteditable') : null;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && ce === 'false') return false;
    return true;
  });
}

// ── Permanent 1:1 Physical-Rect ARIA Grid Overlay (ERR-04, CD-WF6-03) ────────
function applyWrapperStyles(el, widthPx, heightPx = widthPx) {
  if (!el || !el.style) return;
  const w = Math.max(1, Number(widthPx) || 336);
  const h = Math.max(1, Number(heightPx) || w);
  el.style.position = 'absolute';
  el.style.left = '0px';
  el.style.top = '0px';
  el.style.width = `${w}px`;
  el.style.height = `${h}px`;
  el.style.margin = '0';
  el.style.padding = '0';
  el.style.border = '0';
  el.style.boxSizing = 'border-box';
  el.style.pointerEvents = ARIA_GRID_STYLES.pointerEvents; // 'auto' permanently!
  el.style.touchAction = ARIA_GRID_STYLES.touchAction; // 'none'
  el.style.opacity = ARIA_GRID_STYLES.opacity; // '0.001'
  el.style.userSelect = 'none';
  el.style.webkitUserSelect = 'none';
  el.style.zIndex = '2';
}

function applyRowStylesFromRects(rowEl, rowRects) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < rowRects.length; i++) {
    const r = rowRects[i];
    if (!r) continue;
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0 };
  if (rowEl && rowEl.style) {
    rowEl.style.position = 'absolute';
    rowEl.style.left = `${minX}px`;
    rowEl.style.top = `${minY}px`;
    rowEl.style.width = `${Math.max(1, maxX - minX)}px`;
    rowEl.style.height = `${Math.max(1, maxY - minY)}px`;
    rowEl.style.margin = '0';
    rowEl.style.padding = '0';
    rowEl.style.border = '0';
    rowEl.style.boxSizing = 'border-box';
    rowEl.style.pointerEvents = ARIA_GRID_STYLES.pointerEvents;
    rowEl.style.touchAction = ARIA_GRID_STYLES.touchAction;
  }
  return { minX, minY };
}

function applyCellStylesFromRect(btn, rect, rowOrigin) {
  if (!btn || !btn.style || !rect) return;
  const ox = rowOrigin ? rowOrigin.minX : 0;
  const oy = rowOrigin ? rowOrigin.minY : 0;
  btn.style.position = 'absolute';
  btn.style.left = `${rect.x - ox}px`;
  btn.style.top = `${rect.y - oy}px`;
  btn.style.width = `${rect.width}px`;
  btn.style.height = `${rect.height}px`;
  btn.style.margin = '0';
  btn.style.padding = '0';
  btn.style.border = '0';
  btn.style.boxSizing = 'border-box';
  btn.style.background = 'transparent';
  btn.style.color = 'transparent';
  btn.style.fontSize = '1px';
  btn.style.lineHeight = '1';
  btn.style.cursor = 'pointer';
  btn.style.appearance = 'none';
  btn.style.webkitAppearance = 'none';
  // Permanent pointer-events: auto + touch-action: none + opacity: 0.001 (CD-WF6-03)
  // NEVER apply clip-path to interactive gridcell buttons (CD-WF5-06)
  btn.style.pointerEvents = ARIA_GRID_STYLES.pointerEvents;
  btn.style.touchAction = ARIA_GRID_STYLES.touchAction;
  btn.style.opacity = ARIA_GRID_STYLES.opacity;
  btn.style.userSelect = 'none';
  btn.style.webkitUserSelect = 'none';
}

export function createAriaGridOverlay(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const clock = options.clock || gameClock;
  const announcer = options.announcer || createLiveAnnouncer({
    document: doc,
    clock,
    container: options.liveRegionContainer || options.container || null,
    politeEl: options.politeEl,
    assertiveEl: options.assertiveEl,
  });
  const ownsAnnouncer = !options.announcer;

  const previewEl = options.previewEl || (doc && doc.getElementById ? doc.getElementById('btn-trace-preview') : null);

  let gridEl = options.gridEl || null;
  let ownsGridEl = false;
  if (!gridEl && doc && doc.createElement) {
    gridEl = doc.createElement('div');
    gridEl.className = 'tray-aria-grid';
    if (options.container && options.container.appendChild) {
      options.container.appendChild(gridEl);
    }
    ownsGridEl = true;
  }

  let routeDescEl = options.routeDescEl || (doc && doc.getElementById ? doc.getElementById('sr-tray-route') : null);
  let ownsRouteDescEl = false;
  if (!routeDescEl && doc && doc.createElement) {
    routeDescEl = doc.createElement('div');
    routeDescEl.id = 'sr-tray-route';
    routeDescEl.setAttribute('style', SR_ONLY_STYLE);
    if (options.liveRegionContainer && options.liveRegionContainer.appendChild) {
      options.liveRegionContainer.appendChild(routeDescEl);
    } else if (doc.body && doc.body.appendChild) {
      doc.body.appendChild(routeDescEl);
    }
    ownsRouteDescEl = true;
  }

  function syncRouteDescription(text) {
    const clean = String(text || '').trim();
    if (routeDescEl) routeDescEl.textContent = clean;
    if (!gridEl) return;
    if (clean) {
      gridEl.setAttribute('aria-description', clean);
      if (routeDescEl && routeDescEl.id) gridEl.setAttribute('aria-describedby', routeDescEl.id);
    } else {
      gridEl.removeAttribute?.('aria-description');
      gridEl.removeAttribute?.('aria-describedby');
    }
  }

  let layout = options.layout || {
    gridSize: 4,
    outerPx: 336,
    bezelPx: 20,
    dividerPx: 4,
    innerSize: 296,
    cubeSize: 71,
    cellStride: 75,
  };
  let veiled = Boolean(options.veiled);
  let mountedGridSize = 0;
  let focusedVisualIndex = 0;
  let isAssayMode = false;
  let rowEls = [];
  let cellButtons = [];
  let cellRectCache = [];
  let customCellRects = null;
  let lastState = {
    faces: [],
    veinIndices: [],
    ruleset: 'quartz',
    rotation: 0,
    tracePath: [],
    assayPath: [],
    glintCellIndex: -1,
    isAssay: false,
  };

  if (gridEl) {
    gridEl.setAttribute('role', 'grid');
    gridEl.setAttribute('aria-label', 'Quartz Sluice Tray');
    gridEl.setAttribute('data-pointer-mode', 'permanent-auto');
    applyWrapperStyles(gridEl, layout.width || layout.outerPx, layout.height || layout.outerPx);
  }

  function clearNodeChildren(el) {
    if (!el) return;
    if (typeof el.replaceChildren === 'function') {
      el.replaceChildren();
    } else {
      while (el.firstChild) el.removeChild(el.firstChild);
    }
  }

  function syncPreviewLabel(model = {}) {
    if (!previewEl) return '';
    const label = formatTracePreviewAriaLabel(veiled ? { phase: 'covered', veiled: true } : model);
    previewEl.setAttribute('aria-label', label);
    return label;
  }

  // Hard 0ms Veil Strip Law (CD-WF1-13, WF-5 §5B, CD-WF6-22):
  // Synchronously strips all cached button labels, retires queued speech, scrubs preview name, AND empties gridEl in 0ms.
  function stripForVeil(opts = {}) {
    const wasVeiled = veiled;
    veiled = true;
    if (opts.clearAnnouncer !== false) {
      if (opts.preserveAssertive || (wasVeiled && opts.preserveAssertive !== false)) {
        announcer.clearPolite();
      } else {
        announcer.clearAll();
      }
    }
    if (previewEl) {
      previewEl.setAttribute('aria-label', 'Sluice tray covered');
    }
    syncRouteDescription('');
    for (let i = 0; i < cellButtons.length; i++) {
      const btn = cellButtons[i];
      if (!btn) continue;
      btn.setAttribute('aria-label', 'Covered sluice cell');
      btn.setAttribute('aria-hidden', 'true');
      btn.setAttribute('aria-selected', 'false');
      btn.setAttribute('tabindex', '-1');
      if (btn.removeAttribute) {
        btn.removeAttribute('data-logical-index');
        btn.removeAttribute('data-face');
      }
      if (btn.dataset) {
        delete btn.dataset.logicalIndex;
        delete btn.dataset.face;
      }
      btn.textContent = '';
    }
    rowEls = [];
    cellButtons = [];
    mountedGridSize = 0;
    if (gridEl) {
      clearNodeChildren(gridEl);
      gridEl.setAttribute('aria-hidden', 'true');
      gridEl.setAttribute('data-veiled', 'true');
      gridEl.setAttribute('aria-label', 'Sluice tray covered');
      // Keep wrapper pointer-events: auto / touch-action: none / opacity: 0.001 intact
      applyWrapperStyles(gridEl, layout.width || layout.outerPx, layout.height || layout.outerPx);
    }
  }

  function mountCells(nextLayout, rects) {
    if (!gridEl || !doc || !doc.createElement) return;
    const n = nextLayout.gridSize === 5 ? 5 : 4;
    const activeRects = Array.isArray(rects) && rects.length === n * n ? rects : getCellRects(nextLayout);
    clearNodeChildren(gridEl);
    rowEls = [];
    cellButtons = new Array(n * n);

    for (let vr = 0; vr < n; vr++) {
      const rowEl = doc.createElement('div');
      rowEl.setAttribute('role', 'row');
      rowEl.setAttribute('aria-rowindex', String(vr + 1));
      const rowSlice = activeRects.slice(vr * n, (vr + 1) * n);
      const rowOrigin = applyRowStylesFromRects(rowEl, rowSlice);

      for (let vc = 0; vc < n; vc++) {
        const vIdx = vr * n + vc;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'tray-aria-cell';
        btn.setAttribute('role', 'gridcell');
        btn.setAttribute('aria-colindex', String(vc + 1));
        btn.setAttribute('aria-selected', 'false');
        btn.setAttribute('tabindex', vIdx === focusedVisualIndex ? '0' : '-1');
        btn.setAttribute('data-vr', String(vr));
        btn.setAttribute('data-vc', String(vc));
        btn.setAttribute('data-vidx', String(vIdx));
        btn.textContent = '';
        applyCellStylesFromRect(btn, activeRects[vIdx], rowOrigin);
        rowEl.appendChild(btn);
        cellButtons[vIdx] = btn;
      }

      gridEl.appendChild(rowEl);
      rowEls.push(rowEl);
    }

    mountedGridSize = n;
    gridEl.removeAttribute('aria-hidden');
    gridEl.setAttribute('data-veiled', 'false');
    gridEl.setAttribute('aria-rowcount', String(n));
    gridEl.setAttribute('aria-colcount', String(n));
    gridEl.setAttribute('aria-label', isAssayMode ? 'Assay Review Quartz Tray' : 'Quartz Sluice Tray');
  }

  function syncLayout(nextLayout, nextCellRects = null) {
    if (!nextLayout) return cellRectCache;
    layout = nextLayout;
    const n = layout.gridSize === 5 ? 5 : 4;
    if (Array.isArray(nextCellRects) && nextCellRects.length === n * n) {
      customCellRects = nextCellRects;
      cellRectCache = nextCellRects;
    } else if (nextCellRects === false) {
      customCellRects = null;
      cellRectCache = getCellRects(layout);
    } else {
      customCellRects = null;
      cellRectCache = getCellRects(layout);
    }
    if (focusedVisualIndex >= n * n) focusedVisualIndex = 0;

    if (gridEl) {
      applyWrapperStyles(gridEl, layout.width || layout.outerPx, layout.height || layout.outerPx);
    }

    if (veiled) {
      // Preserve 0-leak veiled state across resize/orientationchange (WF-6 §3C.4)
      stripForVeil({ preserveAssertive: true });
      return cellRectCache;
    }

    if (mountedGridSize !== n || cellButtons.length !== n * n) {
      mountCells(layout, cellRectCache);
    } else {
      for (let vr = 0; vr < n; vr++) {
        const rowSlice = cellRectCache.slice(vr * n, (vr + 1) * n);
        const rowOrigin = applyRowStylesFromRects(rowEls[vr], rowSlice);
        for (let vc = 0; vc < n; vc++) {
          applyCellStylesFromRect(cellButtons[vr * n + vc], cellRectCache[vr * n + vc], rowOrigin);
        }
      }
    }
    return cellRectCache;
  }

  function syncState(state = {}) {
    const providedRects = Array.isArray(state.cellRects) ? state.cellRects : null;
    if (state.layout) {
      layout = state.layout;
      cellRectCache = providedRects && providedRects.length === layout.gridSize * layout.gridSize
        ? providedRects
        : getCellRects(layout);
    } else if (providedRects && providedRects.length === layout.gridSize * layout.gridSize) {
      cellRectCache = providedRects;
    }
    const nextVeiled = Boolean(state.veiled);
    if (nextVeiled) {
      stripForVeil();
      return;
    }

    veiled = false;
    const n = layout.gridSize === 5 ? 5 : 4;
    isAssayMode = Boolean(state.isAssay);
    const faces = Array.isArray(state.faces) ? state.faces : lastState.faces;
    const veinIndices = Array.isArray(state.veinIndices) ? state.veinIndices : lastState.veinIndices;
    const ruleset = state.ruleset === 'classic' ? 'classic' : (state.ruleset || lastState.ruleset || 'quartz');
    const rotation = normalizeRotation(state.rotation !== undefined ? state.rotation : lastState.rotation);
    const tracePath = Array.isArray(state.tracePath) ? state.tracePath : lastState.tracePath;
    const assayPath = Array.isArray(state.assayPath) ? state.assayPath : lastState.assayPath;
    const glintCellIndex =
      state.glintCellIndex !== undefined ? state.glintCellIndex : lastState.glintCellIndex;

    if (Number.isInteger(state.focusedVisualIndex) && state.focusedVisualIndex >= 0 && state.focusedVisualIndex < n * n) {
      focusedVisualIndex = state.focusedVisualIndex;
    } else if (focusedVisualIndex >= n * n) {
      focusedVisualIndex = 0;
    }

    lastState = {
      faces,
      veinIndices,
      ruleset,
      rotation,
      tracePath,
      assayPath,
      glintCellIndex,
      isAssay: isAssayMode,
    };

    syncLayout(layout, providedRects || (customCellRects && customCellRects.length === n * n && !state.layout ? customCellRects : null));

    if (gridEl) {
      gridEl.removeAttribute('aria-hidden');
      gridEl.setAttribute('data-veiled', 'false');
      gridEl.setAttribute('aria-label', isAssayMode ? 'Assay Review Quartz Tray' : 'Quartz Sluice Tray');
      if (isAssayMode) {
        gridEl.setAttribute('aria-readonly', 'true');
      } else {
        gridEl.removeAttribute('aria-readonly');
      }
    }

    const veinSet = new Set(ruleset === 'classic' ? [] : veinIndices);
    const tracePosMap = new Map();
    let activeVeinHits = 0;
    for (let i = 0; i < tracePath.length; i++) {
      tracePosMap.set(tracePath[i], i + 1);
      if (veinSet.has(tracePath[i])) activeVeinHits++;
    }
    const assayPosMap = new Map();
    let assayVeinHits = 0;
    for (let i = 0; i < assayPath.length; i++) {
      assayPosMap.set(assayPath[i], i + 1);
      if (veinSet.has(assayPath[i])) assayVeinHits++;
    }
    const interactiveCubePx = Number.isFinite(layout.projectedMinCubePx)
      ? Math.min(layout.cubeSize, layout.projectedMinCubePx)
      : layout.cubeSize;
    const canAssayFilter = isAssayMode && interactiveCubePx >= LAYOUT.minAssayInteractiveCubePx;

    for (let vr = 0; vr < n; vr++) {
      for (let vc = 0; vc < n; vc++) {
        const vIdx = vr * n + vc;
        const btn = cellButtons[vIdx];
        if (!btn) continue;
        const logicalIdx = visualToLogicalIndex(vIdx, n, rotation);
        const face = normalizeFace(faces[logicalIdx] || 'A');
        const selectedStep = isAssayMode ? 0 : (tracePosMap.get(logicalIdx) || 0);
        const assayStep = isAssayMode ? (assayPosMap.get(logicalIdx) || 0) : 0;
        const isSelected = isAssayMode ? assayStep > 0 : selectedStep > 0;
        const isVein = veinSet.has(logicalIdx);
        const isBridge = isVein && (isAssayMode ? (assayVeinHits >= 2 && assayStep > 0) : (activeVeinHits >= 2 && selectedStep > 0));

        btn.setAttribute('data-logical-index', String(logicalIdx));
        btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        btn.setAttribute('tabindex', vIdx === focusedVisualIndex ? '0' : '-1');
        if (btn.style) btn.style.cursor = isAssayMode && !canAssayFilter ? 'default' : 'pointer';
        btn.setAttribute(
          'aria-label',
          formatCellAriaLabel({
            face,
            vr,
            vc,
            isAssay: isAssayMode,
            isVein,
            isBridge,
            ruleset,
            selectedStep,
            selectedTotal: tracePath.length,
            assayStep,
            assayStepTotal: assayPath.length,
            isGlint: !isAssayMode && glintCellIndex === logicalIdx,
            canAssayFilter,
          }),
        );
      }
    }

    syncRouteDescription(
      formatTrayRouteDescription({
        veiled: false,
        isAssay: isAssayMode,
        path: isAssayMode ? assayPath : tracePath,
        faces,
        gridSize: n,
        rotation,
        ruleset,
        veinHits: isAssayMode ? assayVeinHits : activeVeinHits,
        word: isAssayMode ? state.assayWord : state.traceWord,
        assayStatus: isAssayMode ? state.assayStatus : null,
        traceFsmState: isAssayMode ? null : state.traceFsmState,
        matchedPathCount: isAssayMode ? 1 : state.matchedPathCount,
        matchedPathIndex: isAssayMode ? 0 : state.matchedPathIndex,
        expandedLength: isAssayMode ? 0 : state.expandedLength,
      }),
    );
  }

  function setFocusedVisualIndex(nextVIdx, opts = {}) {
    const n = layout.gridSize === 5 ? 5 : 4;
    if (!Number.isInteger(nextVIdx) || nextVIdx < 0 || nextVIdx >= n * n) return focusedVisualIndex;
    focusedVisualIndex = nextVIdx;
    if (veiled) return focusedVisualIndex;

    for (let i = 0; i < cellButtons.length; i++) {
      const btn = cellButtons[i];
      if (!btn) continue;
      btn.setAttribute('tabindex', i === focusedVisualIndex ? '0' : '-1');
    }
    const targetBtn = cellButtons[focusedVisualIndex];
    if (
      opts.focusDom &&
      targetBtn &&
      !targetBtn.disabled &&
      targetBtn.getAttribute('aria-hidden') !== 'true' &&
      typeof targetBtn.focus === 'function'
    ) {
      targetBtn.focus({ preventScroll: true });
    }
    return focusedVisualIndex;
  }

  function getCellButton(vIdx) {
    return cellButtons[vIdx] || null;
  }

  function getCellButtonByLogical(logicalIdx) {
    for (let i = 0; i < cellButtons.length; i++) {
      const btn = cellButtons[i];
      if (btn && Number(btn.getAttribute('data-logical-index')) === logicalIdx) {
        return btn;
      }
    }
    return null;
  }

  function destroy() {
    stripForVeil();
    if (ownsGridEl && gridEl && gridEl.parentNode) {
      gridEl.parentNode.removeChild(gridEl);
    }
    if (ownsRouteDescEl && routeDescEl && routeDescEl.parentNode) {
      routeDescEl.parentNode.removeChild(routeDescEl);
    }
    if (ownsAnnouncer) {
      announcer.destroy();
    }
    gridEl = null;
    routeDescEl = null;
  }

  // Initialize synchronously
  if (veiled) {
    stripForVeil();
  } else {
    syncLayout(layout);
  }

  return {
    getElement: () => gridEl,
    getAnnouncer: () => announcer,
    getLayout: () => layout,
    getCellRects: () => cellRectCache,
    getCellButtons: () => [...cellButtons],
    getCellButton,
    getCellButtonByLogical,
    getFocusedVisualIndex: () => focusedVisualIndex,
    isVeiled: () => veiled,
    syncLayout,
    syncState,
    syncPreviewLabel,
    stripForVeil,
    setFocusedVisualIndex,
    destroy,
  };
}

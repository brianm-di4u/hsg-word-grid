// Unified injectable virtual-clock adapter & decoupled wall-clock RoundClockScheduler.
// Authoritative source: WF-6 CONTRACT.md §3C, WF-4 §2B, CD-WF4-05.
// Consumed exclusively by RoundClockScheduler, rig.js, particles.js, and ui.js DOM ceremonies.
// Zero rAF dependency (guarantees 0 Hz idle Canvas sleep).
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { INPUT_GUARDS, getLastLightSec } from './config.js';

export const CLOCK_MODES = Object.freeze({
  REALTIME: 'realtime',
  FROZEN_DETERMINISTIC: 'frozen_deterministic',
});

const defaultPerfNow = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const defaultWallEpochNow = () => Date.now();

const defaultSetTimer = (fn, ms) => globalThis.setTimeout(fn, ms);
const defaultClearTimer = (id) => globalThis.clearTimeout(id);

// ── Single Injectable Virtual Clock Adapter ──────────────────────────────────
export function createVirtualClock(options = {}) {
  const maxStepDtMs =
    Number.isFinite(options.maxStepDtMs) && options.maxStepDtMs > 0
      ? options.maxStepDtMs
      : INPUT_GUARDS.clockMaxDtMs; // 200ms canonical clamp
  const perfNow = typeof options.perfNow === 'function' ? options.perfNow : defaultPerfNow;
  const wallEpochNow = typeof options.wallEpochNow === 'function' ? options.wallEpochNow : defaultWallEpochNow;
  const setLiveTimer = typeof options.setTimer === 'function' ? options.setTimer : defaultSetTimer;
  const clearLiveTimer = typeof options.clearTimer === 'function' ? options.clearTimer : defaultClearTimer;

  let mode =
    options.mode === CLOCK_MODES.FROZEN_DETERMINISTIC
      ? CLOCK_MODES.FROZEN_DETERMINISTIC
      : CLOCK_MODES.REALTIME;

  let virtualNowMs = Number.isFinite(options.initialNowMs) ? options.initialNowMs : perfNow();
  let virtualEpochMs = Number.isFinite(options.initialEpochMs) ? options.initialEpochMs : wallEpochNow();

  let nextTimerId = 1;
  let nextSeq = 1;
  // Map<id, { id, dueAt, fn, seq, liveHandle }>
  const timers = new Map();
  const stepListeners = new Set();

  function now() {
    return mode === CLOCK_MODES.FROZEN_DETERMINISTIC ? virtualNowMs : perfNow();
  }

  function epochNow() {
    return mode === CLOCK_MODES.FROZEN_DETERMINISTIC ? virtualEpochMs : wallEpochNow();
  }

  function armLiveEntry(entry) {
    const delay = Math.max(0, entry.dueAt - perfNow());
    entry.liveHandle = setLiveTimer(() => {
      if (!timers.has(entry.id)) return;
      timers.delete(entry.id);
      entry.liveHandle = null;
      entry.fn();
    }, delay);
  }

  function disarmLiveEntry(entry) {
    if (entry.liveHandle !== null && entry.liveHandle !== undefined) {
      clearLiveTimer(entry.liveHandle);
      entry.liveHandle = null;
    }
  }

  function freeze(atMs, atEpochMs) {
    const currentNow = Number.isFinite(atMs) ? atMs : now();
    const currentEpoch = Number.isFinite(atEpochMs) ? atEpochMs : epochNow();
    if (mode !== CLOCK_MODES.FROZEN_DETERMINISTIC) {
      for (const entry of timers.values()) {
        disarmLiveEntry(entry);
      }
    }
    mode = CLOCK_MODES.FROZEN_DETERMINISTIC;
    virtualNowMs = currentNow;
    virtualEpochMs = currentEpoch;
    return virtualNowMs;
  }

  function unfreeze() {
    if (mode === CLOCK_MODES.REALTIME) return now();
    const liveBase = perfNow();
    const frozenBase = virtualNowMs;
    mode = CLOCK_MODES.REALTIME;
    for (const entry of timers.values()) {
      const remaining = Math.max(0, entry.dueAt - frozenBase);
      entry.dueAt = liveBase + remaining;
      armLiveEntry(entry);
    }
    return liveBase;
  }

  function setMode(nextMode, atMs, atEpochMs) {
    if (nextMode === CLOCK_MODES.FROZEN_DETERMINISTIC) {
      return freeze(atMs, atEpochMs);
    }
    return unfreeze();
  }

  function setTimeoutFn(fn, delayMs = 0) {
    if (typeof fn !== 'function') {
      throw new TypeError('clock.setTimeout requires a callback function');
    }
    const safeDelay = Math.max(0, Number.isFinite(Number(delayMs)) ? Number(delayMs) : 0);
    const id = nextTimerId++;
    const entry = {
      id,
      dueAt: now() + safeDelay,
      fn,
      seq: nextSeq++,
      liveHandle: null,
    };
    timers.set(id, entry);
    if (mode === CLOCK_MODES.REALTIME) {
      armLiveEntry(entry);
    }
    return id;
  }

  function clearTimeoutFn(id) {
    const entry = timers.get(id);
    if (!entry) return false;
    disarmLiveEntry(entry);
    timers.delete(id);
    return true;
  }

  function clampSimDt(rawDtMs) {
    const n = Number(rawDtMs);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(n, maxStepDtMs);
  }

  // Runtime quality/frame governors ignore long dt > 200ms (shared/LESSONS.md:148, WF-3 §5C)
  function clampFrameDt(rawDtMs) {
    const n = Number(rawDtMs);
    if (!Number.isFinite(n) || n <= 0 || n > maxStepDtMs) return 0;
    return n;
  }

  function pickNextDueTimer(targetNow) {
    let best = null;
    for (const entry of timers.values()) {
      if (entry.dueAt <= targetNow) {
        if (!best || entry.dueAt < best.dueAt || (entry.dueAt === best.dueAt && entry.seq < best.seq)) {
          best = entry;
        }
      }
    }
    return best;
  }

  function step(requestedMs) {
    if (mode !== CLOCK_MODES.FROZEN_DETERMINISTIC) {
      freeze();
    }
    const raw = Number(requestedMs);
    if (!Number.isFinite(raw) || raw <= 0) {
      return {
        dt: 0,
        requestedMs: raw,
        clamped: false,
        now: virtualNowMs,
        epochNow: virtualEpochMs,
        firedTimers: 0,
      };
    }

    const dt = Math.min(raw, maxStepDtMs);
    const clamped = raw > maxStepDtMs;
    const startNow = virtualNowMs;
    const startEpoch = virtualEpochMs;
    const targetNow = startNow + dt;
    const targetEpoch = startEpoch + dt;

    let firedTimers = 0;
    const MAX_FIRES_PER_STEP = 1000;
    while (firedTimers < MAX_FIRES_PER_STEP) {
      const next = pickNextDueTimer(targetNow);
      if (!next) break;
      timers.delete(next.id);
      const fireAt = Math.max(virtualNowMs, next.dueAt);
      virtualNowMs = fireAt;
      virtualEpochMs = startEpoch + (fireAt - startNow);
      firedTimers++;
      next.fn();
    }

    virtualNowMs = targetNow;
    virtualEpochMs = targetEpoch;

    for (const listener of Array.from(stepListeners)) {
      listener(dt, virtualNowMs);
    }

    return {
      dt,
      requestedMs: raw,
      clamped,
      now: virtualNowMs,
      epochNow: virtualEpochMs,
      firedTimers,
    };
  }

  // Deterministic multi-step helper honoring <= maxStepDtMs per individual step
  function advance(totalMs, chunkMs = maxStepDtMs) {
    if (mode !== CLOCK_MODES.FROZEN_DETERMINISTIC) {
      freeze();
    }
    const rawTotal = Number(totalMs);
    if (!Number.isFinite(rawTotal) || rawTotal <= 0) {
      return { totalDt: 0, steps: 0, firedTimers: 0, now: virtualNowMs, epochNow: virtualEpochMs };
    }
    const safeChunk = Math.max(1, Math.min(Number(chunkMs) || maxStepDtMs, maxStepDtMs));
    let remaining = rawTotal;
    let totalDt = 0;
    let steps = 0;
    let firedTimers = 0;
    while (remaining > 1e-9) {
      const slice = Math.min(remaining, safeChunk);
      const res = step(slice);
      totalDt += res.dt;
      firedTimers += res.firedTimers;
      steps++;
      remaining -= slice;
    }
    return { totalDt, steps, firedTimers, now: virtualNowMs, epochNow: virtualEpochMs };
  }

  function onStep(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('clock.onStep requires a listener function');
    }
    stepListeners.add(listener);
    return () => {
      stepListeners.delete(listener);
    };
  }

  function reset(atMs = 0, atEpochMs = 0) {
    for (const entry of timers.values()) {
      disarmLiveEntry(entry);
    }
    timers.clear();
    if (mode === CLOCK_MODES.FROZEN_DETERMINISTIC) {
      virtualNowMs = Number.isFinite(atMs) ? atMs : 0;
      virtualEpochMs = Number.isFinite(atEpochMs) ? atEpochMs : 0;
    }
  }

  return {
    get maxStepDtMs() { return maxStepDtMs; },
    getMode: () => mode,
    isDeterministic: () => mode === CLOCK_MODES.FROZEN_DETERMINISTIC,
    shouldResolveCssImmediately: () => mode === CLOCK_MODES.FROZEN_DETERMINISTIC,
    now,
    epochNow,
    freeze,
    unfreeze,
    setMode,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    getPendingTimerCount: () => timers.size,
    clampSimDt,
    clampFrameDt,
    step,
    advance,
    onStep,
    reset,
  };
}

// ── Decoupled Wall-Clock RoundClockScheduler (WF-4 §2B, CD-WF4-05) ───────────
// Arms at most ONE precision setTimeout for min(nextWholeSecondMs, nextRivalPipMs,
// nextActBoundaryMs, nextGhostTraceMs, exactExpiryMs). Completely independent of rAF.
export class RoundClockScheduler {
  constructor(clock = gameClock) {
    this._clock = clock;
    this._timerId = null;
    this._running = false;
    this._paused = false;
    this._expired = false;
    this._untimed = false;

    this._durationMs = 0;
    this._startedAtMs = 0;
    this._initialElapsedOffsetMs = 0;
    this._accumulatedPausedMs = 0;
    this._pauseStartedAtMs = null;

    this._rivalTimestampsMs = [];
    this._nextRivalIndex = 0;
    this._actBoundaries = [];
    this._nextBoundaryIndex = 0;
    this._ghostTraceAtMs = null;
    this._ghostTraceFired = false;
    this._lastDisplayedWholeSec = null;

    this._callbacks = {};
    this._sessionId = 0;
  }

  getSessionId() {
    return this._sessionId;
  }

  _clearTimer() {
    if (this._timerId !== null) {
      this._clock.clearTimeout(this._timerId);
      this._timerId = null;
    }
  }

  getElapsedMs() {
    if (!this._running && !this._expired) {
      return this._initialElapsedOffsetMs;
    }
    if (this._expired && !this._untimed) {
      return this._durationMs;
    }
    const effectiveNow = this._paused && this._pauseStartedAtMs !== null
      ? this._pauseStartedAtMs
      : this._clock.now();
    const rawElapsed = this._initialElapsedOffsetMs + (effectiveNow - this._startedAtMs - this._accumulatedPausedMs);
    if (this._untimed) {
      return Math.max(0, rawElapsed);
    }
    return Math.max(0, Math.min(this._durationMs, rawElapsed));
  }

  getRemainingMs() {
    if (this._untimed) return Infinity;
    if (this._expired) return 0;
    return Math.max(0, this._durationMs - this.getElapsedMs());
  }

  // Atomic monotonic cutoff snapshot for coalesced pointer sample clipping (W6-S5-07)
  getDeadlineInfo() {
    const clockMode = typeof this._clock.getMode === 'function' ? this._clock.getMode() : 'virtual';
    const now = this._clock.now();
    if (!this._running || this._paused || this._expired || this._untimed) {
      return {
        active: false,
        remainingMs: this._untimed ? Infinity : 0,
        cutoffMs: this._untimed ? Infinity : now,
        clockNow: now,
        clockMode,
      };
    }
    const snap = this._snapshotAt(now);
    return {
      active: true,
      remainingMs: snap.remainingMs,
      cutoffMs: snap.nowMs + snap.remainingMs,
      clockNow: snap.nowMs,
      clockMode,
    };
  }

  getAccumulatedPausedMs() {
    if (this._paused && this._pauseStartedAtMs !== null) {
      return this._accumulatedPausedMs + Math.max(0, this._clock.now() - this._pauseStartedAtMs);
    }
    return this._accumulatedPausedMs;
  }

  isRunning() {
    return this._running;
  }

  isPaused() {
    return this._paused;
  }

  isExpired() {
    return this._expired;
  }

  hasPendingTimer() {
    return this._timerId !== null;
  }

  start(config = {}) {
    this._clearTimer();
    this._sessionId += 1;

    const untimed = Boolean(config.untimed) || !Number.isFinite(config.durationMs) || config.durationMs <= 0;
    this._untimed = untimed;
    this._durationMs = untimed ? Infinity : Number(config.durationMs);
    this._startedAtMs = this._clock.now();
    this._accumulatedPausedMs = 0;
    this._pauseStartedAtMs = null;
    this._paused = false;
    this._expired = false;
    this._running = true;

    const initElapsed = Math.max(0, Number(config.initialElapsedMs) || 0);
    this._initialElapsedOffsetMs = untimed ? initElapsed : Math.min(this._durationMs, initElapsed);

    this._callbacks = {
      onSecondTick: typeof config.onSecondTick === 'function' ? config.onSecondTick : null,
      onRivalPip: typeof config.onRivalPip === 'function' ? config.onRivalPip : null,
      onActBoundary: typeof config.onActBoundary === 'function' ? config.onActBoundary : null,
      onGhostTrace: typeof config.onGhostTrace === 'function' ? config.onGhostTrace : null,
      onExpire: typeof config.onExpire === 'function' ? config.onExpire : null,
    };

    // Sort pre-committed rival timestamps deterministically
    const rawRivals = Array.isArray(config.rivalTimestampsMs) ? config.rivalTimestampsMs : [];
    this._rivalTimestampsMs = rawRivals
      .map((t) => Number(t))
      .filter((t) => Number.isFinite(t) && t >= 0 && (untimed || t < this._durationMs))
      .sort((a, b) => a - b);
    this._nextRivalIndex = 0;
    while (
      this._initialElapsedOffsetMs > 0 &&
      this._nextRivalIndex < this._rivalTimestampsMs.length &&
      this._rivalTimestampsMs[this._nextRivalIndex] <= this._initialElapsedOffsetMs
    ) {
      this._nextRivalIndex++;
    }

    // Build chronological act boundaries for timed rounds
    this._actBoundaries = [];
    if (!untimed) {
      const durationSec = Math.round(this._durationMs / 1000);
      const lastLightMs =
        Number.isFinite(config.lastLightMs) && config.lastLightMs > 0
          ? config.lastLightMs
          : getLastLightSec(durationSec) * 1000;
      const final15sMs = Number.isFinite(config.final15sMs) ? config.final15sMs : 15000;
      const final5sMs = Number.isFinite(config.final5sMs) ? config.final5sMs : 5000;

      const candidates = [
        { id: 'midway', atElapsedMs: this._durationMs * 0.5 },
        { id: 'last_light', atElapsedMs: this._durationMs - lastLightMs },
        { id: 'final_15s', atElapsedMs: this._durationMs - final15sMs },
        { id: 'final_5s', atElapsedMs: this._durationMs - final5sMs },
      ];
      for (const b of candidates) {
        if (b.atElapsedMs > 0 && b.atElapsedMs < this._durationMs) {
          this._actBoundaries.push(b);
        }
      }
      this._actBoundaries.sort((a, b) => a.atElapsedMs - b.atElapsedMs);
    }
    this._nextBoundaryIndex = 0;
    while (
      this._nextBoundaryIndex < this._actBoundaries.length &&
      this._actBoundaries[this._nextBoundaryIndex].atElapsedMs <= this._initialElapsedOffsetMs
    ) {
      this._nextBoundaryIndex++;
    }

    // Optional Visit-1 idle ghost-trace milestone (strictly Solo/Relaxed; caller gates mode)
    const ghostDelay = Number(config.ghostTraceDelayMs);
    if (Number.isFinite(ghostDelay) && ghostDelay > 0) {
      this._ghostTraceAtMs = this._initialElapsedOffsetMs + ghostDelay;
      this._ghostTraceFired = false;
    } else {
      this._ghostTraceAtMs = null;
      this._ghostTraceFired = true;
    }

    this._lastDisplayedWholeSec = untimed ? null : Math.ceil(this.getRemainingMs() / 1000);

    // Handle immediate expiry (e.g., resumed Daily Dig with 0ms remaining)
    if (!untimed && this._initialElapsedOffsetMs >= this._durationMs) {
      this._triggerExpiry();
      return;
    }

    this._scheduleNext();
  }

  isExpiryDue() {
    return Boolean(
      this._running &&
      !this._paused &&
      !this._expired &&
      !this._untimed &&
      this.getRemainingMs() <= 1e-6,
    );
  }

  _advanceDueMilestonesForExpiry() {
    while (
      this._nextRivalIndex < this._rivalTimestampsMs.length &&
      this._rivalTimestampsMs[this._nextRivalIndex] <= this._durationMs + 1e-6
    ) {
      this._nextRivalIndex++;
    }
    while (
      this._nextBoundaryIndex < this._actBoundaries.length &&
      this._actBoundaries[this._nextBoundaryIndex].atElapsedMs <= this._durationMs + 1e-6
    ) {
      this._nextBoundaryIndex++;
    }
    this._ghostTraceFired = true;
    this._ghostTraceAtMs = null;
  }

  // Idempotent synchronous check for a due running timed round (W1-P-N01, W6-S3-04).
  settleIfDue() {
    if (!this.isExpiryDue()) return false;
    this._advanceDueMilestonesForExpiry();
    this._triggerExpiry();
    return true;
  }

  pause() {
    if (!this._running || this._paused || this._expired) return false;
    if (this.settleIfDue()) return false;
    this._pauseStartedAtMs = this._clock.now();
    this._paused = true;
    this._clearTimer();
    return true;
  }

  // Called synchronously on exact first visible cube frame (CD-WF4-05 zero overhang)
  resume() {
    if (!this._running || !this._paused || this._expired) return false;
    if (this._pauseStartedAtMs !== null) {
      this._accumulatedPausedMs += Math.max(0, this._clock.now() - this._pauseStartedAtMs);
    }
    this._pauseStartedAtMs = null;
    this._paused = false;
    this._tickAndReschedule();
    return true;
  }

  cancelGhostTrace() {
    if (this._ghostTraceAtMs === null) return false;
    this._ghostTraceAtMs = null;
    this._ghostTraceFired = true;
    if (this._running && !this._paused && !this._expired) {
      this._scheduleNext();
    }
    return true;
  }

  // Test-hook support for window.__game.act('setTimeRemaining', ms)
  setRemainingMs(targetRemainingMs) {
    if (!this._running || this._untimed || this._expired) return false;
    const clampedRem = Math.max(0, Math.min(this._durationMs, Number(targetRemainingMs) || 0));
    const desiredElapsed = this._durationMs - clampedRem;
    const effectiveNow = this._paused && this._pauseStartedAtMs !== null
      ? this._pauseStartedAtMs
      : this._clock.now();

    this._startedAtMs = effectiveNow;
    this._accumulatedPausedMs = 0;
    this._initialElapsedOffsetMs = desiredElapsed;
    this._lastDisplayedWholeSec = Math.ceil(clampedRem / 1000);

    this._nextRivalIndex = 0;
    while (
      this._nextRivalIndex < this._rivalTimestampsMs.length &&
      this._rivalTimestampsMs[this._nextRivalIndex] < desiredElapsed
    ) {
      this._nextRivalIndex++;
    }
    this._nextBoundaryIndex = 0;
    while (
      this._nextBoundaryIndex < this._actBoundaries.length &&
      this._actBoundaries[this._nextBoundaryIndex].atElapsedMs <= desiredElapsed
    ) {
      this._nextBoundaryIndex++;
    }

    if (clampedRem <= 0) {
      this._advanceDueMilestonesForExpiry();
      this._triggerExpiry();
      return true;
    }

    if (!this._paused) {
      this._scheduleNext();
    }
    return true;
  }

  stop() {
    this._clearTimer();
    this._sessionId += 1;
    this._running = false;
    this._paused = false;
    this._pauseStartedAtMs = null;
    this._callbacks = {};
  }

  destroy() {
    this.stop();
  }

  _triggerExpiry() {
    if (this._expired) return;
    this._clearTimer();
    const sid = this._sessionId;
    const onExpire = this._callbacks.onExpire;
    this._expired = true;
    this._running = false;
    this._paused = false;
    this._lastDisplayedWholeSec = 0;
    if (onExpire) {
      onExpire({
        elapsedMs: this._durationMs,
        remainingMs: 0,
      });
    }
  }

  _snapshotAt(nowMs = this._clock.now()) {
    const effectiveNow = this._paused && this._pauseStartedAtMs !== null
      ? this._pauseStartedAtMs
      : nowMs;
    const rawElapsed = this._initialElapsedOffsetMs + (effectiveNow - this._startedAtMs - this._accumulatedPausedMs);
    const elapsedMs = this._untimed
      ? Math.max(0, rawElapsed)
      : Math.max(0, Math.min(this._durationMs, rawElapsed));
    const remainingMs = this._untimed ? Infinity : Math.max(0, this._durationMs - elapsedMs);
    const wholeSec = this._untimed ? Infinity : Math.ceil(remainingMs / 1000);
    return { nowMs: effectiveNow, elapsedMs, remainingMs, wholeSec };
  }

  _tickAndReschedule() {
    if (!this._running || this._paused || this._expired) return;

    // Common atomic snapshot for expiry, phase catch-up, warnings, and second ticks (W4-P-N03).
    const snap = this._snapshotAt(this._clock.now());
    const { nowMs, elapsedMs, remainingMs, wholeSec } = snap;
    const EPS = 1e-6;

    // 0. Exact 0:00.0 expiry takes precedence over catch-up cues (W1-P-N01, W4-P-N03, W6-S6-05).
    if (!this._untimed && remainingMs <= EPS) {
      this._advanceDueMilestonesForExpiry();
      this._triggerExpiry();
      return;
    }

    // 1. Advance due Rival pips; collapse delayed/multi-pip wakes so authoritative count updates without stale cues.
    const firstRivalIdx = this._nextRivalIndex;
    while (
      this._nextRivalIndex < this._rivalTimestampsMs.length &&
      this._rivalTimestampsMs[this._nextRivalIndex] <= elapsedMs + EPS
    ) {
      this._nextRivalIndex++;
    }
    if (this._nextRivalIndex > firstRivalIdx && this._running && !this._paused && !this._expired) {
      const lastIdx = this._nextRivalIndex - 1;
      const timestampMs = this._rivalTimestampsMs[lastIdx];
      const collapsedCount = this._nextRivalIndex - firstRivalIdx;
      const lagMs = Math.max(0, elapsedMs - timestampMs);
      const stale = lagMs >= 500 || collapsedCount > 1;
      if (this._callbacks.onRivalPip) {
        this._callbacks.onRivalPip({
          index: lastIdx,
          timestampMs,
          elapsedMs,
          remainingMs,
          nowMs,
          collapsedCount,
          catchUp: stale,
          stale,
        });
      }
    }

    // 2. Advance due Act boundaries; collapse elapsed boundaries to the current phase and suppress overdue countdown warnings (W4-P-N03).
    const dueBoundaries = [];
    while (
      this._nextBoundaryIndex < this._actBoundaries.length &&
      this._actBoundaries[this._nextBoundaryIndex].atElapsedMs <= elapsedMs + EPS
    ) {
      dueBoundaries.push(this._actBoundaries[this._nextBoundaryIndex++]);
    }
    if (dueBoundaries.length > 0 && this._running && !this._paused && !this._expired) {
      for (let i = 0; i < dueBoundaries.length; i++) {
        const boundary = dueBoundaries[i];
        const isLatest = i === dueBoundaries.length - 1;
        const lagMs = Math.max(0, elapsedMs - boundary.atElapsedMs);
        const lastLightSec = boundary.id === 'last_light'
          ? Math.round((this._durationMs - boundary.atElapsedMs) / 1000)
          : 0;
        const staleBySec =
          (boundary.id === 'final_15s' && wholeSec < 15) ||
          (boundary.id === 'final_5s' && wholeSec < 5) ||
          (boundary.id === 'last_light' && (!isLatest || wholeSec < lastLightSec)) ||
          (boundary.id === 'midway' && !isLatest);
        const superseded = !isLatest || staleBySec;
        const catchUp = superseded || lagMs >= 1000;
        // Pure countdown warnings (final_15s, final_5s) carry no persistent logical phase:
        // suppress missed/superseded emissions right at the scheduler boundary.
        if (superseded && (boundary.id === 'final_15s' || boundary.id === 'final_5s')) {
          continue;
        }
        if (this._callbacks.onActBoundary) {
          this._callbacks.onActBoundary({
            id: boundary.id,
            atElapsedMs: boundary.atElapsedMs,
            elapsedMs,
            remainingMs,
            wholeSec,
            nowMs,
            catchUp,
            superseded,
          });
        }
        if (!this._running || this._paused || this._expired) return;
      }
    }

    // 3. Fire optional Visit-1 idle ghost-trace milestone (skip stale wakes)
    if (
      this._running &&
      !this._paused &&
      !this._expired &&
      !this._ghostTraceFired &&
      this._ghostTraceAtMs !== null &&
      this._ghostTraceAtMs <= elapsedMs + EPS
    ) {
      const lagMs = Math.max(0, elapsedMs - this._ghostTraceAtMs);
      this._ghostTraceFired = true;
      this._ghostTraceAtMs = null;
      if (lagMs < 1000 && this._callbacks.onGhostTrace) {
        this._callbacks.onGhostTrace({ elapsedMs, remainingMs, nowMs });
      }
    }

    if (!this._running || this._paused || this._expired) return;

    // 4. Fire whole-second countdown tick from the same atomic snapshot when displayed integer second changes
    if (!this._untimed) {
      if (this._lastDisplayedWholeSec === null || wholeSec < this._lastDisplayedWholeSec) {
        this._lastDisplayedWholeSec = wholeSec;
        if (this._callbacks.onSecondTick) {
          this._callbacks.onSecondTick({
            wholeSec,
            remainingMs,
            elapsedMs,
            nowMs,
          });
        }
      }
    }

    if (!this._running || this._paused || this._expired) return;
    this._scheduleNext();
  }

  _computeNextDelayMs() {
    const elapsedMs = this.getElapsedMs();
    const remainingMs = this.getRemainingMs();
    let minDelay = Infinity;

    if (!this._untimed) {
      // Exact expiry delay
      minDelay = Math.min(minDelay, Math.max(0, remainingMs));

      // Next displayed whole-second boundary (when Math.ceil(rem/1000) drops by 1)
      const currentWholeSec = Math.ceil(remainingMs / 1000);
      if (currentWholeSec > 1) {
        const nextWholeSecDelay = remainingMs - (currentWholeSec - 1) * 1000;
        if (nextWholeSecDelay > 0) {
          minDelay = Math.min(minDelay, nextWholeSecDelay);
        }
      }
    }

    if (this._nextRivalIndex < this._rivalTimestampsMs.length) {
      minDelay = Math.min(minDelay, Math.max(0, this._rivalTimestampsMs[this._nextRivalIndex] - elapsedMs));
    }

    if (this._nextBoundaryIndex < this._actBoundaries.length) {
      minDelay = Math.min(minDelay, Math.max(0, this._actBoundaries[this._nextBoundaryIndex].atElapsedMs - elapsedMs));
    }

    if (!this._ghostTraceFired && this._ghostTraceAtMs !== null) {
      minDelay = Math.min(minDelay, Math.max(0, this._ghostTraceAtMs - elapsedMs));
    }

    return minDelay;
  }

  _scheduleNext() {
    this._clearTimer();
    if (!this._running || this._paused || this._expired) return;

    const nextDelayMs = this._computeNextDelayMs();
    if (!Number.isFinite(nextDelayMs)) {
      return; // Untimed mode with no pending milestones -> 0 active timers
    }

    const sid = this._sessionId;
    const tid = this._clock.setTimeout(() => {
      if (sid !== this._sessionId) return;
      if (this._timerId === tid) this._timerId = null;
      this._tickAndReschedule();
    }, Math.max(0, nextDelayMs));
    this._timerId = tid;
  }

  getDebugState() {
    return {
      sessionId: this._sessionId,
      running: this._running,
      paused: this._paused,
      expired: this._expired,
      untimed: this._untimed,
      durationMs: this._durationMs,
      elapsedMs: this.getElapsedMs(),
      remainingMs: this.getRemainingMs(),
      accumulatedPausedMs: this.getAccumulatedPausedMs(),
      hasPendingTimer: this._timerId !== null,
      nextRivalIndex: this._nextRivalIndex,
      nextBoundaryIndex: this._nextBoundaryIndex,
    };
  }
}

export function createRoundClockScheduler(clock = gameClock) {
  return new RoundClockScheduler(clock);
}

// Shared default virtual clock instance consumed across the app
export const gameClock = createVirtualClock();

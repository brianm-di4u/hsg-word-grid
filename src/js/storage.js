// Canonical hsg_word_grid_save_v1 persistence layer for Quartz Scramble.
// Authoritative source: WF-6 CONTRACT.md §3B, Owner Decisions 1 & 14, OQ-WF6-03, OQ-WF6-07, CD-WF6-08.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import {
  AUDIO, ASSAY_RANKS, CUBE_ORIENTATION, DAILY_DIG_CONFIG, GRAPHICS_QUALITY, INPUT_GUARDS,
  LAYOUT, RELAXED_CONFIG, RIVAL_IDS, SPECIMEN_CONFIG, STORAGE_CONFIG, getLastLightSec,
} from './config.js';

export const SAVE_STORAGE_KEY = STORAGE_CONFIG.key; // 'hsg_word_grid_save_v1'
export const SAVE_SCHEMA_VERSION = STORAGE_CONFIG.schemaVersion; // 1
export const RECENT_BOARDS_LIMIT = 128;
export const STALE_DAILY_NOTICE = "Yesterday's unfinished Daily Dig closed — today's tray is ready!";
export const PRACTICE_UNRANKED_LABEL = 'Practice (Unranked)';

const OD1_NOTICE = 'A newer version of Quartz Scramble saved data here. This visit will not overwrite it.';
const VALID_MOTION = new Set(['auto', 'reduced', 'full']);
const VALID_CONTRAST = new Set(['standard', 'high']);
const VALID_HANDEDNESS = new Set(['right', 'left']);
const VALID_CUBE_ORIENTATION = new Set(CUBE_ORIENTATION.modes);
const VALID_GRAPHICS_QUALITY = new Set(GRAPHICS_QUALITY.modes);
const VALID_RULESETS = new Set(['quartz', 'classic']);
const VALID_RUN_MODES = new Set(['solo', 'rival', 'relaxed', 'daily']);
const VALID_RIVAL_IDS = new Set(RIVAL_IDS);
const VALID_DURATIONS = new Set([120, 180, 300]);
const VALID_FACE_RE = /^(?:[A-Z]|Qu)$/;
const VALID_SEALS = new Set([SPECIMEN_CONFIG.seals.fieldAssayed, SPECIMEN_CONFIG.seals.relaxedStudy]);
const VALID_UI_SCALES = new Set(LAYOUT.uiScaleOptions);
const RANK_ORDER = Object.freeze(ASSAY_RANKS.reduce((a, r, i) => ((a[r.id] = i), a), {}));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SOLO_BUCKET_RE = /^(4x4|5x5)_(120|180|300)s$/;

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const cloneJson = (v) => JSON.parse(JSON.stringify(v));
const nonNegInt = (v, fb = 0) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fb; };
const finiteNum = (v, fb = 0) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };
const clampUnit = (v, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fb; };
const rankIdx = (id) => (typeof id === 'string' && hasOwn(RANK_ORDER, id) ? RANK_ORDER[id] : -1);
const higherRank = (a, b) => (rankIdx(a) < 0 && rankIdx(b) < 0 ? null : rankIdx(b) > rankIdx(a) ? b : a);

function isValidDateString(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function getLocalDateString(dateOrEpochMs = Date.now()) {
  const d = dateOrEpochMs instanceof Date ? dateOrEpochMs : new Date(Number(dateOrEpochMs));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addLocalCalendarDays(dateStr, deltaDays) {
  if (!isValidDateString(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return getLocalDateString(new Date(y, m - 1, d + deltaDays, 12, 0, 0, 0));
}

function inspectWordList(arr) {
  if (arr === undefined || arr === null) return { words: [], hadInvalidWords: false };
  if (!Array.isArray(arr)) return { words: [], hadInvalidWords: true };
  const seen = new Set();
  const words = [];
  let hadInvalidWords = false;
  for (const item of arr) {
    if (typeof item !== 'string') { hadInvalidWords = true; continue; }
    const w = item.trim().toUpperCase();
    if (!w || !/^[A-Z]{2,25}$/.test(w)) { hadInvalidWords = true; continue; }
    if (seen.has(w)) continue;
    seen.add(w);
    words.push(w);
  }
  return { words, hadInvalidWords };
}

function normalizeWordList(arr) {
  return inspectWordList(arr).words;
}

// W6-S3-02 / W6-P-N01: Sanitize exact traced cell-index paths and track rejected explicit entries
// so a damaged explicit claim cannot silently fall back to legacy word-only reconstruction.
function inspectClaimedPaths(arr, maxCells = DAILY_DIG_CONFIG.gridSize * DAILY_DIG_CONFIG.gridSize) {
  if (arr === undefined || arr === null) {
    return { claimedPaths: [], rejectedClaimWords: [], hadInvalidClaimedPaths: false };
  }
  if (!Array.isArray(arr)) {
    return { claimedPaths: [], rejectedClaimWords: [], hadInvalidClaimedPaths: true };
  }
  const cap = Math.max(16, Math.min(25, Math.floor(Number(maxCells) || 16)));
  const seenWords = new Set();
  const rejectedSet = new Set();
  const claimedPaths = [];
  let hadInvalidClaimedPaths = false;
  for (const item of arr) {
    if (!isObj(item)) { hadInvalidClaimedPaths = true; continue; }
    const word = typeof item.word === 'string' ? item.word.trim().toUpperCase() : '';
    const wordOk = Boolean(word && /^[A-Z]{2,25}$/.test(word));
    if (!wordOk) { hadInvalidClaimedPaths = true; continue; }
    if (seenWords.has(word)) continue;
    if (!Array.isArray(item.path) || item.path.length < 2 || item.path.length > cap) {
      hadInvalidClaimedPaths = true;
      rejectedSet.add(word);
      continue;
    }
    const seenCells = new Set();
    const cleanPath = [];
    let valid = true;
    for (let i = 0; i < item.path.length; i++) {
      const idx = item.path[i];
      if (!Number.isInteger(idx) || idx < 0 || idx >= cap || seenCells.has(idx)) {
        valid = false;
        break;
      }
      seenCells.add(idx);
      cleanPath.push(idx);
    }
    if (!valid) {
      hadInvalidClaimedPaths = true;
      rejectedSet.add(word);
      continue;
    }
    seenWords.add(word);
    rejectedSet.delete(word);
    claimedPaths.push({ word, path: cleanPath });
  }
  return {
    claimedPaths,
    rejectedClaimWords: Array.from(rejectedSet),
    hadInvalidClaimedPaths,
  };
}

function normalizeClaimedPaths(arr, maxCells = DAILY_DIG_CONFIG.gridSize * DAILY_DIG_CONFIG.gridSize) {
  return inspectClaimedPaths(arr, maxCells).claimedPaths;
}

function mergeClaimedPaths(primary, secondary, maxCells = DAILY_DIG_CONFIG.gridSize * DAILY_DIG_CONFIG.gridSize) {
  return normalizeClaimedPaths([
    ...(Array.isArray(primary) ? primary : []),
    ...(Array.isArray(secondary) ? secondary : []),
  ], maxCells);
}

function sanitizeHashList(arr, limit = RECENT_BOARDS_LIMIT) {
  if (!Array.isArray(arr)) return [];
  const cap = Math.max(1, Math.floor(Number(limit) || RECENT_BOARDS_LIMIT));
  const out = [];
  const seen = new Set();
  for (let i = arr.length - 1; i >= 0 && out.length < cap; i--) {
    const raw = arr[i];
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 0xffffffff) continue;
    const h = raw >>> 0;
    if (seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  out.reverse();
  return out;
}

function sanitizeRecentBoards(raw) {
  if (!isObj(raw)) return { layouts: [], letterSets: [] };
  return {
    layouts: sanitizeHashList(raw.layouts, RECENT_BOARDS_LIMIT),
    letterSets: sanitizeHashList(raw.letterSets, RECENT_BOARDS_LIMIT),
  };
}

export function isNewerSchemaVersion(rawObj) {
  if (!isObj(rawObj)) return false;
  const v = rawObj.schemaVersion;
  if (typeof v === 'number') return Number.isFinite(v) && v > SAVE_SCHEMA_VERSION;
  if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim()) > SAVE_SCHEMA_VERSION;
  return false;
}

export function createDefaultSave() {
  const rivals = {};
  for (const id of RIVAL_IDS) rivals[id] = { wins: 0, losses: 0, ties: 0, bestMargin: null };
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    solo_quartz: {},
    solo_classic: {},
    daily_official: {},
    daily_classic: {},
    dailyStreak: { current: 0, best: 0, lastOfficialDate: null },
    dailyInProgress: null,
    activeRun: null,
    recentBoards: { layouts: [], letterSets: [] },
    rivals,
    relaxed: { completedTrays: 0, bestHarvestPct: 0 },
    specimens: {},
    career: { longestWord: '', bestBridgeScore: 0, totalWords: 0 },
    onboarding: {
      roundsCompleted: 0,
      round1CueDismissed: false,
      hasUsedRotate: false,
      rivalRuleSeen: false,
      hasUnlockedSpecimen: false,
    },
    settings: {
      audio: {
        muted: AUDIO.defaultMuted,
        sfxVolume: AUDIO.defaultSfxVolume,
        musicVolume: AUDIO.defaultMusicVolume,
        ambienceVolume: AUDIO.defaultAmbienceVolume,
        lowTimeAlert: AUDIO.defaultLowTimeAlert,
      },
      motion: 'auto',
      contrast: 'standard',
      uiScale: 1.0,
      tapOnly: false,
      handedness: 'right',
      cubeOrientation: CUBE_ORIENTATION.defaultMode,
      graphicsQuality: GRAPHICS_QUALITY.defaultMode,
      controls: {
        rotateCcw: INPUT_GUARDS.defaultControls.rotateCcw,
        rotateCw: INPUT_GUARDS.defaultControls.rotateCw,
        mute: INPUT_GUARDS.defaultControls.mute,
      },
    },
  };
}

function sanitizeSoloMap(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!SOLO_BUCKET_RE.test(k) || !isObj(v)) continue;
    out[k] = {
      bestScore: nonNegInt(v.bestScore),
      bestRank: rankIdx(v.bestRank) >= 0 ? v.bestRank : null,
      bestWordCount: nonNegInt(v.bestWordCount),
      roundsPlayed: nonNegInt(v.roundsPlayed),
    };
  }
  return out;
}

function sanitizeDailyMap(raw, ruleset) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [d, v] of Object.entries(raw)) {
    if (!isValidDateString(d) || !isObj(v)) continue;
    if (v.isPractice === true || v.practiceUnranked === true) continue;
    out[d] = {
      ...(typeof v.receipt === 'string' ? {receipt:v.receipt} : {}),
      ...(v.verificationUncertain ? { verificationUncertain: true } : {}),
      score: nonNegInt(v.score),
      rank: rankIdx(v.rank) >= 0 ? v.rank : null,
      words: nonNegInt(v.words),
      gridSize: DAILY_DIG_CONFIG.gridSize,
      durationSec: DAILY_DIG_CONFIG.durationSec,
      ruleset,
      completedAtEpochMs: nonNegInt(v.completedAtEpochMs),
      specimensFound: nonNegInt(v.specimensFound),
    };
  }
  return out;
}

// W6-P-N02 (CD-WF6-17): Reconcile dailyStreak from deduplicated verified local calendar dates
// across daily_official and daily_classic, preserving supported legacy pre-history and greater best.
export function reconcileDailyStreak(dailyOfficial, dailyClassic, priorStreaks = [], opts = {}) {
  const allowLegacyPrefix = opts.allowLegacyPrefix !== false;
  const dateSet = new Set();
  if (isObj(dailyOfficial)) {
    for (const d of Object.keys(dailyOfficial)) {
      const v = dailyOfficial[d];
      if (isValidDateString(d) && isObj(v) && v.isPractice !== true && v.practiceUnranked !== true) dateSet.add(d);
    }
  }
  if (isObj(dailyClassic)) {
    for (const d of Object.keys(dailyClassic)) {
      const v = dailyClassic[d];
      if (isValidDateString(d) && isObj(v) && v.isPractice !== true && v.practiceUnranked !== true) dateSet.add(d);
    }
  }
  const dates = Array.from(dateSet).sort();
  if (dates.length === 0) {
    return { current: 0, best: 0, lastOfficialDate: null };
  }

  const runEndLen = new Map();
  const runStartAt = new Map();
  let runLen = 0;
  let runStart = dates[0];
  let maxRun = 0;
  let firstRunRecordedLen = 1;
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i];
    if (i > 0 && addLocalCalendarDays(dates[i - 1], 1) === d) {
      runLen += 1;
    } else {
      runLen = 1;
      runStart = d;
    }
    runEndLen.set(d, runLen);
    runStartAt.set(d, runStart);
    if (runStart === dates[0]) firstRunRecordedLen = runLen;
    if (runLen > maxRun) maxRun = runLen;
  }

  const earliestDate = dates[0];
  const latestDate = dates[dates.length - 1];
  const tailRun = runEndLen.get(latestDate) || 1;
  const tailStart = runStartAt.get(latestDate);

  const priors = Array.isArray(priorStreaks) ? priorStreaks : [priorStreaks];
  let legacyPrefix = 0;
  let historicalBest = 0;
  for (const raw of priors) {
    if (!isObj(raw)) continue;
    const pCur = nonNegInt(raw.current);
    const pBest = Math.max(pCur, nonNegInt(raw.best));
    if (pBest > historicalBest) historicalBest = pBest;
    if (!allowLegacyPrefix) continue;
    const pLast = isValidDateString(raw.lastOfficialDate) ? raw.lastOfficialDate : null;
    if (!pLast || pCur <= 0) continue;
    if (runEndLen.has(pLast) && runStartAt.get(pLast) === earliestDate) {
      const ext = pCur - runEndLen.get(pLast);
      if (ext > legacyPrefix) legacyPrefix = ext;
    } else if (addLocalCalendarDays(pLast, 1) === earliestDate) {
      if (pCur > legacyPrefix) legacyPrefix = pCur;
    }
  }

  const current = tailStart === earliestDate ? tailRun + legacyPrefix : tailRun;
  const best = Math.max(historicalBest, maxRun, firstRunRecordedLen + legacyPrefix, current);
  return { current, best, lastOfficialDate: latestDate };
}

// W6-S3-06 / W6-S6-03: Single shared running-clock settlement calculation used across
// storage.js checkpoint reads (Daily + activeRun) and main.js resume/expiry paths.
export function resolveCheckpointClock(checkpoint, { durationSec, untimed = false, nowEpochMs = Date.now() } = {}) {
  if (!isObj(checkpoint)) {
    return {
      untimed: Boolean(untimed),
      paused: false,
      fullMs: untimed ? Infinity : 0,
      savedRemainingMs: untimed ? null : 0,
      remainingMs: untimed ? null : 0,
      elapsedMs: 0,
      deductedMs: 0,
      expired: !untimed,
      action: 'none',
    };
  }
  const paused = Boolean(checkpoint.paused);
  if (untimed || checkpoint.mode === 'relaxed') {
    return {
      untimed: true,
      paused,
      fullMs: Infinity,
      savedRemainingMs: null,
      remainingMs: null,
      elapsedMs: Math.max(0, finiteNum(checkpoint.elapsedMs, 0)),
      deductedMs: 0,
      expired: false,
      action: 'resume',
    };
  }
  const durSec = Number.isFinite(Number(durationSec)) && Number(durationSec) > 0
    ? Number(durationSec)
    : Number.isFinite(Number(checkpoint.durationSec)) && Number(checkpoint.durationSec) > 0
      ? Number(checkpoint.durationSec)
      : DAILY_DIG_CONFIG.durationSec;
  const fullMs = durSec * 1000;
  const savedRem = Math.max(0, Math.min(fullMs, finiteNum(checkpoint.remainingMs, 0)));
  const savedStamp = nonNegInt(checkpoint.lastSavedEpochMs);
  const nowMs = nonNegInt(nowEpochMs, savedStamp);
  let deductedMs = 0;
  let remainingMs = savedRem;
  if (!paused && savedStamp > 0) {
    deductedMs = Math.max(0, nowMs - savedStamp);
    remainingMs = Math.max(0, savedRem - deductedMs);
  }
  const elapsedMs = Math.max(0, Math.min(fullMs, fullMs - remainingMs));
  const expired = remainingMs <= 0;
  return {
    untimed: false,
    paused,
    fullMs,
    savedRemainingMs: savedRem,
    remainingMs,
    elapsedMs,
    deductedMs,
    expired,
    action: expired ? 'expired_to_assay' : 'resume',
  };
}

// W6-S3-07: Separate quarter-turn index (0..3) from per-cube face angle degrees (0|90|180|270).
// Damaged legacy modulo-4 arrays (e.g. [0,2,0,0,...]) return null so main.js can recover them
// unambiguously from matching generated faces & seed rather than silently zeroing every cube.
function normalizeQuarterTurn(v) {
  const n = Math.trunc(Number(v) || 0);
  return ((n % 4) + 4) % 4;
}

function sanitizeCubeOrientations(rawArr, cellCount, { orientationUnit, orientationMode, synthetic } = {}) {
  if (!Array.isArray(rawArr) || rawArr.length !== cellCount) {
    return { degrees: null, unit: null };
  }
  const degrees = new Array(cellCount);
  let hasNonZero = false;
  for (let i = 0; i < cellCount; i++) {
    const v = rawArr[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v % 90 !== 0) {
      return { degrees: null, unit: null };
    }
    const deg = ((v % 360) + 360) % 360;
    if (deg !== 0) hasNonZero = true;
    degrees[i] = deg;
  }
  const unit = (hasNonZero || orientationUnit === 'deg' || orientationMode === 'aligned' || synthetic) ? 'deg' : null;
  return { degrees, unit };
}

function sanitizeDailyCp(raw) {
  if (!isObj(raw) || !isValidDateString(raw.startDate)) return null;
  const maxMs = DAILY_DIG_CONFIG.durationSec * 1000;
  const dailyCells = DAILY_DIG_CONFIG.gridSize * DAILY_DIG_CONFIG.gridSize;
  const seed =
    typeof raw.boardSeed === 'string' || (typeof raw.boardSeed === 'number' && Number.isFinite(raw.boardSeed))
      ? raw.boardSeed
      : `${DAILY_DIG_CONFIG.seedPrefix}${raw.startDate}${DAILY_DIG_CONFIG.seedSuffix}`;
  const pathInfo = inspectClaimedPaths(raw.claimedPaths);
  const claimedPaths = pathInfo.claimedPaths;
  const acceptedWords = new Set(claimedPaths.map((c) => c.word));
  const priorRejected = normalizeWordList(raw.rejectedClaimWords);
  const rejectedSet = new Set([...priorRejected, ...pathInfo.rejectedClaimWords].filter((w) => !acceptedWords.has(w)));
  const rejectedClaimWords = Array.from(rejectedSet);
  const wordInfo = inspectWordList(raw.foundWords);
  const foundWords = normalizeWordList([
    ...wordInfo.words.filter((w) => !rejectedSet.has(w)),
    ...claimedPaths.map((c) => c.word),
  ]);
  const hadInvalidClaimedPaths = Boolean(raw.hadInvalidClaimedPaths || pathInfo.hadInvalidClaimedPaths || rejectedClaimWords.length > 0);
  const verificationUncertain = Boolean(raw.verificationUncertain || hadInvalidClaimedPaths || wordInfo.hadInvalidWords);
  const orientationMode = raw.orientationMode === 'aligned' ? 'aligned' : raw.orientationMode === 'random' ? 'random' : null;
  const orientInfo = sanitizeCubeOrientations(raw.cubeOrientations, dailyCells, {
    orientationUnit: raw.orientationUnit,
    orientationMode: orientationMode || 'random',
    synthetic: false,
  });
  return {
    owner: typeof raw.owner === 'string' ? raw.owner : '',
    rotation: normalizeQuarterTurn(raw.rotation),
    ...(orientationMode ? { orientationMode } : {}),
    ...(orientInfo.degrees ? { cubeOrientations: orientInfo.degrees } : {}),
    ...(orientInfo.unit ? { orientationUnit: orientInfo.unit } : {}),
    startDate: raw.startDate,
    ruleset: VALID_RULESETS.has(raw.ruleset) ? raw.ruleset : 'quartz',
    boardSeed: seed,
    foundWords,
    claimedPaths,
    ...(rejectedClaimWords.length ? { rejectedClaimWords } : {}),
    ...(hadInvalidClaimedPaths ? { hadInvalidClaimedPaths: true } : {}),
    ...(verificationUncertain ? { verificationUncertain: true } : {}),
    ...(raw.deferredStats ? { deferredStats: true } : {}),
    remainingMs: Math.max(0, Math.min(maxMs, finiteNum(raw.remainingMs, 0))),
    lastSavedEpochMs: nonNegInt(raw.lastSavedEpochMs),
    paused: Boolean(raw.paused),
  };
}

// New attempts are independent even for identical faces, seeds and rules.
function attemptToken() {
  return Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4))).join('-');
}

function sanitizeActiveRun(raw) {
  if (!isObj(raw) || !VALID_RUN_MODES.has(raw.mode)) return null;
  const mode = raw.mode;
  const gridSize = raw.gridSize === 5 ? 5 : 4;
  const cellCount = gridSize * gridSize;
  if (!Array.isArray(raw.faces) || raw.faces.length !== cellCount) return null;
  const faces = [];
  for (let i = 0; i < cellCount; i++) {
    const f = typeof raw.faces[i] === 'string' ? raw.faces[i].trim() : '';
    const norm = f.toUpperCase() === 'QU' ? 'Qu' : f.toUpperCase();
    if (!VALID_FACE_RE.test(norm)) return null;
    faces.push(norm);
  }
  const durationSec = mode === 'relaxed'
    ? 180
    : mode === 'daily'
      ? DAILY_DIG_CONFIG.durationSec
      : VALID_DURATIONS.has(Number(raw.durationSec))
        ? Number(raw.durationSec)
        : 180;
  const maxMs = durationSec * 1000;
  const remainingMs = mode === 'relaxed'
    ? null
    : Math.max(0, Math.min(maxMs, finiteNum(raw.remainingMs, 0)));
  if (mode !== 'relaxed' && remainingMs <= 0) return null;

  const ruleset = VALID_RULESETS.has(raw.ruleset) ? raw.ruleset : 'quartz';
  const rivalId = mode === 'rival' ? (VALID_RIVAL_IDS.has(raw.rivalId) ? raw.rivalId : RIVAL_IDS[0]) : null;
  const dailyDate = mode === 'daily' ? (isValidDateString(raw.dailyDate) ? raw.dailyDate : null) : null;
  if (mode === 'daily' && !dailyDate) return null;

  const orientationMode = raw.orientationMode === 'random' ? 'random' : raw.orientationMode === 'aligned' ? 'aligned' : null;
  const orientInfo = sanitizeCubeOrientations(raw.cubeOrientations, cellCount, {
    orientationUnit: raw.orientationUnit,
    orientationMode,
    synthetic: Boolean(raw.synthetic),
  });
  const cubeOrientations = orientInfo.degrees;

  let cubeFaces = null;
  if (Array.isArray(raw.cubeFaces) && raw.cubeFaces.length === cellCount) {
    let okCf = true;
    const cleanedCf = [];
    for (let i = 0; i < cellCount; i++) {
      const arr = raw.cubeFaces[i];
      if (!Array.isArray(arr) || arr.length !== 6) { okCf = false; break; }
      const six = [];
      for (let j = 0; j < 6; j++) {
        const t = typeof arr[j] === 'string' ? arr[j].trim() : '';
        const norm = t.toUpperCase() === 'QU' ? 'Qu' : t.toUpperCase();
        if (!VALID_FACE_RE.test(norm)) { okCf = false; break; }
        six.push(norm);
      }
      if (!okCf) break;
      cleanedCf.push(six);
    }
    if (okCf) cubeFaces = cleanedCf;
  }

  const veinIndices = [];
  if (Array.isArray(raw.veinIndices)) {
    const seenV = new Set();
    for (const v of raw.veinIndices) {
      if (Number.isInteger(v) && v >= 0 && v < cellCount && !seenV.has(v)) {
        seenV.add(v);
        veinIndices.push(v);
      }
    }
  }

  const pathInfo = inspectClaimedPaths(raw.claimedPaths, cellCount);
  const claimedPaths = pathInfo.claimedPaths;
  const acceptedWords = new Set(claimedPaths.map((c) => c.word));
  const priorRejected = normalizeWordList(raw.rejectedClaimWords);
  const rejectedSet = new Set([...priorRejected, ...pathInfo.rejectedClaimWords].filter((w) => !acceptedWords.has(w)));
  const rejectedClaimWords = Array.from(rejectedSet);
  const wordInfo = inspectWordList(raw.foundWords);
  const foundWords = normalizeWordList([
    ...wordInfo.words.filter((w) => !rejectedSet.has(w)),
    ...claimedPaths.map((c) => c.word),
  ]);
  const hadInvalidClaimedPaths = Boolean(raw.hadInvalidClaimedPaths || pathInfo.hadInvalidClaimedPaths || rejectedClaimWords.length > 0);
  const verificationUncertain = Boolean(raw.verificationUncertain || hadInvalidClaimedPaths || wordInfo.hadInvalidWords);

  return {
    synthetic: !!raw.synthetic,
    attemptId: typeof raw.attemptId === 'string' ? raw.attemptId : '',
    mode,
    ruleset,
    gridSize,
    durationSec,
    rivalId,
    dailyDate,
    isPracticeDaily: mode === 'daily' ? Boolean(raw.isPracticeDaily) : false,
    boardSeed: nonNegInt(raw.boardSeed, 1),
    orientationMode,
    faces,
    cubeFaces,
    cubeOrientations,
    ...(orientInfo.unit ? { orientationUnit: orientInfo.unit } : {}),
    veinIndices,
    rotation: normalizeQuarterTurn(raw.rotation),
    claimedPaths,
    foundWords,
    ...(rejectedClaimWords.length ? { rejectedClaimWords } : {}),
    ...(hadInvalidClaimedPaths ? { hadInvalidClaimedPaths: true } : {}),
    ...(verificationUncertain ? { verificationUncertain: true } : {}),
    remainingMs,
    elapsedMs: Math.max(0, finiteNum(raw.elapsedMs, 0)),
    // Older v1 wrote null for an unknown charge count. Numeric zero is exhaustion.
    glintsLeft: Number.isFinite(raw.glintsLeft) ? Math.max(0, Math.min(RELAXED_CONFIG.maxGlints, Math.floor(raw.glintsLeft))) : RELAXED_CONFIG.maxGlints,
    glintCube: Number.isInteger(raw.glintCube) && raw.glintCube >= 0 && raw.glintCube < cellCount ? raw.glintCube : -1,
    glintLen: nonNegInt(raw.glintLen, 0),
    midwayFired: Boolean(raw.midwayFired),
    isLastLight: Boolean(raw.isLastLight),
    paused: Boolean(raw.paused),
    lastSavedEpochMs: nonNegInt(raw.lastSavedEpochMs),
  };
}

function sanitizeSettings(raw, def) {
  if (!isObj(raw)) return cloneJson(def);
  const a = isObj(raw.audio) ? raw.audio : {};
  const c = isObj(raw.controls) ? raw.controls : {};
  const scale = Number(raw.uiScale);
  const key = (v, fb) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 24 ? v.trim() : fb);
  const musicVolume = clampUnit(a.musicVolume, def.audio.musicVolume);
  // Lossless v1 migration: older saves without ambienceVolume inherit their saved musicVolume
  const ambienceVolume = hasOwn(a, 'ambienceVolume')
    ? clampUnit(a.ambienceVolume, def.audio.ambienceVolume)
    : musicVolume;
  const lowTimeAlert = hasOwn(a, 'lowTimeAlert') ? Boolean(a.lowTimeAlert) : def.audio.lowTimeAlert;
  return {
    audio: {
      muted: Boolean(a.muted),
      sfxVolume: clampUnit(a.sfxVolume, def.audio.sfxVolume),
      musicVolume,
      ambienceVolume,
      lowTimeAlert,
    },
    motion: VALID_MOTION.has(raw.motion) ? raw.motion : def.motion,
    contrast: VALID_CONTRAST.has(raw.contrast) ? raw.contrast : def.contrast,
    uiScale: VALID_UI_SCALES.has(scale) ? scale : def.uiScale,
    tapOnly: Boolean(raw.tapOnly),
    handedness: VALID_HANDEDNESS.has(raw.handedness) ? raw.handedness : def.handedness,
    cubeOrientation: VALID_CUBE_ORIENTATION.has(raw.cubeOrientation) ? raw.cubeOrientation : def.cubeOrientation,
    graphicsQuality: VALID_GRAPHICS_QUALITY.has(raw.graphicsQuality) ? raw.graphicsQuality : def.graphicsQuality,
    controls: {
      rotateCcw: key(c.rotateCcw, def.controls.rotateCcw),
      rotateCw: key(c.rotateCw, def.controls.rotateCw),
      mute: key(c.mute, def.controls.mute),
    },
  };
}

export function sanitizeSave(raw) {
  const def = createDefaultSave();
  if (!isObj(raw)) return def;

  // Strictly canonical keys only — deprecated 'daily_quartz' alias is never emitted (CD-WF6-01)
  const solo_quartz = sanitizeSoloMap(raw.solo_quartz);
  const solo_classic = sanitizeSoloMap(raw.solo_classic);
  const daily_official = sanitizeDailyMap(raw.daily_official, 'quartz');
  const daily_classic = sanitizeDailyMap(raw.daily_classic, 'classic');

  // Enforce OQ-WF6-03: at most one official entry per calendar date across both buckets
  let hadDuplicateDate = false;
  for (const d of Object.keys(daily_classic)) {
    if (hasOwn(daily_official, d)) {
      hadDuplicateDate = true;
      const offTs = daily_official[d].completedAtEpochMs || 0;
      const clsTs = daily_classic[d].completedAtEpochMs || 0;
      if (clsTs > 0 && (offTs === 0 || clsTs < offTs)) delete daily_official[d];
      else delete daily_classic[d];
    }
  }

  const dailyStreak = reconcileDailyStreak(daily_official, daily_classic, [raw.dailyStreak], {
    allowLegacyPrefix: !hadDuplicateDate,
  });

  const rivals = {};
  const rr = isObj(raw.rivals) ? raw.rivals : {};
  for (const id of RIVAL_IDS) {
    const r = isObj(rr[id]) ? rr[id] : {};
    const m = r.bestMargin == null ? null : finiteNum(r.bestMargin, null);
    rivals[id] = {
      wins: nonNegInt(r.wins),
      losses: nonNegInt(r.losses),
      ties: nonNegInt(r.ties),
      bestMargin: m === null ? null : Math.trunc(m),
    };
  }

  const rx = isObj(raw.relaxed) ? raw.relaxed : {};
  const hp = Number(rx.bestHarvestPct);
  const relaxed = {
    completedTrays: nonNegInt(rx.completedTrays),
    bestHarvestPct: Number.isFinite(hp) ? Math.max(0, Math.min(100, hp)) : 0,
  };

  const specimens = {};
  if (isObj(raw.specimens)) {
    for (const [id, v] of Object.entries(raw.specimens)) {
      if (typeof id !== 'string' || !id.trim() || !isObj(v)) continue;
      const roots = normalizeWordList(v.roots);
      const count = Math.max(roots.length, nonNegInt(v.count));
      if (count <= 0) continue;
      specimens[id.trim()] = {
        count,
        roots,
        seal: VALID_SEALS.has(v.seal) ? v.seal : SPECIMEN_CONFIG.seals.relaxedStudy,
      };
    }
  }

  const rc = isObj(raw.career) ? raw.career : {};
  const lw = typeof rc.longestWord === 'string' ? rc.longestWord.trim().toUpperCase() : '';
  const career = {
    longestWord: /^[A-Z]{3,25}$/.test(lw) ? lw : '',
    bestBridgeScore: nonNegInt(rc.bestBridgeScore),
    totalWords: nonNegInt(rc.totalWords),
  };

  const ro = isObj(raw.onboarding) ? raw.onboarding : {};
  const onboarding = {
    roundsCompleted: nonNegInt(ro.roundsCompleted),
    round1CueDismissed: Boolean(ro.round1CueDismissed),
    hasUsedRotate: Boolean(ro.hasUsedRotate),
    rivalRuleSeen: Boolean(ro.rivalRuleSeen),
    hasUnlockedSpecimen: Boolean(ro.hasUnlockedSpecimen) || Object.keys(specimens).length > 0,
  };

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    ...(typeof raw.resetId === 'string' ? { resetId: raw.resetId } : {}),
    ...(isValidDateString(raw.spentDate) ? { spentDate: raw.spentDate } : {}),
    solo_quartz,
    solo_classic,
    daily_official,
    daily_classic,
    dailyStreak,
    dailyInProgress: sanitizeDailyCp(raw.dailyInProgress),
    activeRun: sanitizeActiveRun(raw.activeRun),
    recentBoards: sanitizeRecentBoards(raw.recentBoards),
    rivals,
    relaxed,
    specimens,
    career,
    onboarding,
    settings: sanitizeSettings(raw.settings, def.settings),
  };
}

function mergeSoloMaps(a, b) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const va = a[k];
    const vb = b[k];
    out[k] = va && vb
      ? {
          bestScore: Math.max(va.bestScore, vb.bestScore),
          bestRank: higherRank(va.bestRank, vb.bestRank),
          bestWordCount: Math.max(va.bestWordCount, vb.bestWordCount),
          roundsPlayed: Math.max(va.roundsPlayed, vb.roundsPlayed),
        }
      : cloneJson(va || vb);
  }
  return out;
}

function pickEarlierDaily(a, b) {
  if (!a && !b) return null;
  if (!a) return cloneJson(b);
  if (!b) return cloneJson(a);
  if (a.completedAtEpochMs && b.completedAtEpochMs && b.completedAtEpochMs < a.completedAtEpochMs) {
    return cloneJson(b);
  }
  return cloneJson(a);
}

// Monotonic two-tab merge (WF-6 §3B.2, Owner Decision 14, OQ-WF6-03)
export function mergeSaves(localRaw, remoteRaw) {
  const local = sanitizeSave(localRaw);
  const remote = sanitizeSave(remoteRaw);

  const daily_official = {};
  const daily_classic = {};
  const dates = new Set([
    ...Object.keys(local.daily_official),
    ...Object.keys(remote.daily_official),
    ...Object.keys(local.daily_classic),
    ...Object.keys(remote.daily_classic),
  ]);
  for (const d of dates) {
    const off = pickEarlierDaily(local.daily_official[d], remote.daily_official[d]);
    const cls = pickEarlierDaily(local.daily_classic[d], remote.daily_classic[d]);
    if (off && cls) {
      const offTs = off.completedAtEpochMs || 0;
      const clsTs = cls.completedAtEpochMs || 0;
      if (clsTs > 0 && (offTs === 0 || clsTs < offTs)) daily_classic[d] = cls;
      else daily_official[d] = off;
    } else if (off) daily_official[d] = off;
    else if (cls) daily_classic[d] = cls;
  }

  const dailyStreak = reconcileDailyStreak(daily_official, daily_classic, [local.dailyStreak, remote.dailyStreak]);

  let dailyInProgress = null;
  const doneDate = (d) => Boolean(d && (daily_official[d] || daily_classic[d]));
  const lcp = local.dailyInProgress && !doneDate(local.dailyInProgress.startDate) ? local.dailyInProgress : null;
  const rcp = remote.dailyInProgress && !doneDate(remote.dailyInProgress.startDate) ? remote.dailyInProgress : null;
  if (lcp && rcp) {
    const newer = rcp.lastSavedEpochMs >= lcp.lastSavedEpochMs ? rcp : lcp;
    const older = newer === rcp ? lcp : rcp;
    if (lcp.startDate === rcp.startDate && lcp.ruleset === rcp.ruleset) {
      const mergedPaths = mergeClaimedPaths(older.claimedPaths, newer.claimedPaths);
      const acceptedW = new Set(mergedPaths.map((c) => c.word));
      const mergedRej = normalizeWordList([...(older.rejectedClaimWords || []), ...(newer.rejectedClaimWords || [])]).filter((w) => !acceptedW.has(w));
      const mergedRejSet = new Set(mergedRej);
      const hadInv = Boolean(older.hadInvalidClaimedPaths || newer.hadInvalidClaimedPaths || mergedRej.length > 0);
      const unc = Boolean(older.verificationUncertain || newer.verificationUncertain || hadInv);
      dailyInProgress = {
        ...cloneJson(newer),
        claimedPaths: mergedPaths,
        foundWords: normalizeWordList([...lcp.foundWords, ...rcp.foundWords, ...mergedPaths.map((c) => c.word)]).filter((w) => !mergedRejSet.has(w)),
        ...(mergedRej.length ? { rejectedClaimWords: mergedRej } : {}),
        ...(hadInv ? { hadInvalidClaimedPaths: true } : {}),
        ...(unc ? { verificationUncertain: true } : {}),
        remainingMs: Math.min(lcp.remainingMs, rcp.remainingMs),
      };
    } else {
      dailyInProgress = cloneJson(newer);
    }
  } else if (lcp || rcp) {
    dailyInProgress = cloneJson(lcp || rcp);
  }

  const rivals = {};
  for (const id of RIVAL_IDS) {
    const a = local.rivals[id];
    const b = remote.rivals[id];
    rivals[id] = {
      wins: Math.max(a.wins, b.wins),
      losses: Math.max(a.losses, b.losses),
      ties: Math.max(a.ties, b.ties),
      bestMargin:
        a.bestMargin !== null && b.bestMargin !== null
          ? Math.max(a.bestMargin, b.bestMargin)
          : a.bestMargin !== null
            ? a.bestMargin
            : b.bestMargin,
    };
  }

  const specimens = {};
  const fieldSeal = SPECIMEN_CONFIG.seals.fieldAssayed;
  for (const id of new Set([...Object.keys(local.specimens), ...Object.keys(remote.specimens)])) {
    const a = local.specimens[id];
    const b = remote.specimens[id];
    if (a && b) {
      const roots = normalizeWordList([...a.roots, ...b.roots]).sort();
      specimens[id] = {
        count: Math.max(a.count, b.count, roots.length),
        roots,
        seal: a.seal === fieldSeal || b.seal === fieldSeal ? fieldSeal : SPECIMEN_CONFIG.seals.relaxedStudy,
      };
    } else {
      specimens[id] = cloneJson(a || b);
    }
  }

  let activeRun = null;
  const lar = local.activeRun;
  const rar = remote.activeRun;
  if (lar && rar) {
    const newer = rar.lastSavedEpochMs >= lar.lastSavedEpochMs ? rar : lar;
    const older = newer === rar ? lar : rar;
    if (lar.attemptId && lar.attemptId === rar.attemptId && lar.ruleset === rar.ruleset && lar.mode === rar.mode && lar.gridSize === rar.gridSize && lar.boardSeed === rar.boardSeed && lar.faces.join(',') === rar.faces.join(',')) {
      const mergedPaths = mergeClaimedPaths(older.claimedPaths, newer.claimedPaths, lar.gridSize * lar.gridSize);
      const acceptedW = new Set(mergedPaths.map((c) => c.word));
      const mergedRej = normalizeWordList([...(older.rejectedClaimWords || []), ...(newer.rejectedClaimWords || [])]).filter((w) => !acceptedW.has(w));
      const mergedRejSet = new Set(mergedRej);
      const hadInv = Boolean(older.hadInvalidClaimedPaths || newer.hadInvalidClaimedPaths || mergedRej.length > 0);
      const unc = Boolean(older.verificationUncertain || newer.verificationUncertain || hadInv);
      activeRun = {
        ...cloneJson(newer),
        claimedPaths: mergedPaths,
        foundWords: normalizeWordList([...lar.foundWords, ...rar.foundWords, ...mergedPaths.map((c) => c.word)]).filter((w) => !mergedRejSet.has(w)),
        ...(mergedRej.length ? { rejectedClaimWords: mergedRej } : {}),
        ...(hadInv ? { hadInvalidClaimedPaths: true } : {}),
        ...(unc ? { verificationUncertain: true } : {}),
        remainingMs: lar.mode === 'relaxed' ? null : Math.min(lar.remainingMs, rar.remainingMs),
        elapsedMs: Math.max(lar.elapsedMs, rar.elapsedMs),
        glintsLeft: Math.min(lar.glintsLeft, rar.glintsLeft),
      };
    } else {
      activeRun = cloneJson(newer);
    }
  } else if (lar || rar) {
    activeRun = cloneJson(lar || rar);
  }

  const spentDate = local.spentDate && remote.spentDate
    ? (remote.spentDate > local.spentDate ? remote.spentDate : local.spentDate)
    : (remote.spentDate || local.spentDate || null);
  const resetId = remote.resetId || local.resetId || null;

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    ...(resetId ? { resetId } : {}),
    ...(spentDate ? { spentDate } : {}),
    solo_quartz: mergeSoloMaps(local.solo_quartz, remote.solo_quartz),
    solo_classic: mergeSoloMaps(local.solo_classic, remote.solo_classic),
    daily_official,
    daily_classic,
    dailyStreak,
    dailyInProgress,
    activeRun,
    recentBoards: {
      layouts: sanitizeHashList([...local.recentBoards.layouts, ...remote.recentBoards.layouts], RECENT_BOARDS_LIMIT),
      letterSets: sanitizeHashList([...local.recentBoards.letterSets, ...remote.recentBoards.letterSets], RECENT_BOARDS_LIMIT),
    },
    rivals,
    relaxed: {
      completedTrays: Math.max(local.relaxed.completedTrays, remote.relaxed.completedTrays),
      bestHarvestPct: Math.max(local.relaxed.bestHarvestPct, remote.relaxed.bestHarvestPct),
    },
    specimens,
    career: {
      longestWord:
        remote.career.longestWord.length > local.career.longestWord.length
          ? remote.career.longestWord
          : local.career.longestWord,
      bestBridgeScore: Math.max(local.career.bestBridgeScore, remote.career.bestBridgeScore),
      totalWords: Math.max(local.career.totalWords, remote.career.totalWords),
    },
    onboarding: {
      roundsCompleted: Math.max(local.onboarding.roundsCompleted, remote.onboarding.roundsCompleted),
      round1CueDismissed: local.onboarding.round1CueDismissed || remote.onboarding.round1CueDismissed,
      hasUsedRotate: local.onboarding.hasUsedRotate || remote.onboarding.hasUsedRotate,
      rivalRuleSeen: local.onboarding.rivalRuleSeen || remote.onboarding.rivalRuleSeen,
      hasUnlockedSpecimen:
        local.onboarding.hasUnlockedSpecimen || remote.onboarding.hasUnlockedSpecimen || Object.keys(specimens).length > 0,
    },
    settings: cloneJson(remote.settings),
  };
}

function getDefaultBackend() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

// ── Stateful Storage Manager (Owner Decision 1 + Two-Tab Sync + Checkpoints) ─
export function createStorageManager(options = {}) {
  const key = typeof options.key === 'string' && options.key ? options.key : SAVE_STORAGE_KEY;
  const hasBackend = hasOwn(options, 'backend');
  const getBackend = () => (hasBackend ? options.backend : getDefaultBackend());
  const nowEpoch = typeof options.nowEpoch === 'function' ? options.nowEpoch : () => Date.now();
  const defaultTarget =
    typeof globalThis !== 'undefined' && typeof globalThis.addEventListener === 'function' ? globalThis : null;
  const eventTarget = hasOwn(options, 'eventTarget') ? options.eventTarget : defaultTarget;

  let state = createDefaultSave();
  let storageAvailable = true;
  let statelessReason = null;
  let newerVersionBlocked = false;
  let detectedSchemaVersion = null;
  let repairedFromCorruption = false;
  let activeDailyRun = null;
  let concurrentDailyPractice = false;

  const listeners = new Set();
  let storageListenerBound = null;

  const emit = (ev) => {
    for (const fn of Array.from(listeners)) {
      try { fn(ev); } catch { /* isolate listener failure */ }
    }
  };

  function subscribe(fn) {
    if (typeof fn !== 'function') throw new TypeError('storage.subscribe requires a function');
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function flagNewerVersion(version) {
    newerVersionBlocked = true;
    detectedSchemaVersion = Number(version);
    leaveDaily();
    emit({ type: 'newer_version_blocked', detectedSchemaVersion, notice: OD1_NOTICE });
  }

  function readRawSafe() {
    let backend = null;
    try {
      backend = getBackend();
    } catch (err) {
      storageAvailable = false;
      statelessReason = (err && err.name) || 'SecurityError';
      return { ok: false, raw: null, error: err };
    }
    if (!backend || typeof backend.getItem !== 'function' || typeof backend.setItem !== 'function') {
      storageAvailable = false;
      statelessReason = 'storage_unavailable';
      return { ok: false, raw: null, error: null };
    }
    try {
      return { ok: true, raw: backend.getItem(key), backend, error: null };
    } catch (err) {
      storageAvailable = false;
      statelessReason = (err && err.name) || 'SecurityError';
      return { ok: false, raw: null, error: err };
    }
  }

  // One short writer lock for the whole v1 record, including non-gameplay
  // writes. Never hold it across a frame, user choice, or another lock request.
  const browser = !hasBackend && typeof window !== 'undefined';
  let locks;
  try { if (browser) locks = globalThis.navigator?.locks; } catch { /* sandbox */ }
  let inside = false, preview = false, denied = false, resetSeen = false;
  let releaseDate = null;
  const operations = [];
  function refresh() {
    const disk = readRawSafe();
    if (!disk.ok || newerVersionBlocked) return false;
    let record;
    try { record = JSON.parse(disk.raw || '{}'); } catch { return false; }
    if (isNewerSchemaVersion(record)) { flagNewerVersion(record.schemaVersion); return false; }
    if (!isObj(record)) return false;
    const fresh = sanitizeSave(record);
    if (fresh.resetId !== state.resetId) {
      // A page loaded before Reset must not copy an old tray, setting or
      // award into the new profile. A reload selects the new generation.
      resetSeen = true;
      state = fresh;
      emit({ type:'reset_elsewhere' });
      flagConflict('reset');
      return false;
    }
    if (!resetSeen) state = fresh;
    return !resetSeen;
  }

  function transaction(work) {
    if (inside) return work();
    const perform = (allowed, run = work) => {
      inside = true;
      denied = !allowed;
      try {
        if (allowed && !refresh()) denied = true;
        return run();
      } finally {
        denied = inside = false;
      }
    };
    if (!locks) return perform(!browser);
    return new Promise((resolve, reject) => {
      operations.push({work,resolve,reject});
      if (operations.length > 1) return;
      const drain = (lock) => {
        const batch = operations.splice(0);
        for (const op of batch) {
          try { op.resolve(perform(!!lock,op.work)); } catch (err) { op.reject(err); }
        }
      };
      try { locks.request(key, drain).catch(() => drain(null)); }
      catch { drain(null); }
    });
  }

  // Optimistic local effects keep controls and word feedback synchronous.
  // Replay operations, never a stale full snapshot, under the writer lock.
  const mutation = fn => (...args) => {
    if (inside || !browser) return transaction(() => fn(...args));
    let result;
    preview = true;
    try { result = fn(...args); } finally { preview = false; }
    transaction(() => { if (!denied) fn(...args); });
    return result;
  };

  function leaveDaily() {
    releaseDate?.();
    releaseDate = activeDailyRun = null;
    concurrentDailyPractice = false;
  }

  // The date lease outlives individual writes. A second page cannot steal a
  // live attempt even if it opened the exact same paused checkpoint.
  function reserveDate(date, work) {
    if (!locks) return transaction(() => work(!browser));
    if (releaseDate) return transaction(() => work(false));
    return queueReservation(date,work);
  }

  // A midnight cleanup can overlap the first request for the new day.
  // Finish admission (never the whole game) before asking for the next lease.
  let admitting = Promise.resolve();
  function queueReservation(date,work) {
    const enter = () => releaseDate ? transaction(() => work(false)) : acquire(date,work);
    return admitting = admitting.then(enter,enter);
  }

  function acquire(date,work) {
    return new Promise((resolve, reject) => {
      const enter = lock => {
        let release;
        const held = lock && new Promise(done => { release = done; });
        if (lock) releaseDate = release;
        transaction(() => work(!!lock)).then(resolve,reject).finally(() => {
          if (lock && !activeDailyRun && releaseDate === release) leaveDaily();
        });
        return held;
      };
      try { locks.request(key + ':' + date, { ifAvailable: true }, enter).catch(() => enter(null)); }
      catch { enter(null); }
    });
  }

  function flagConflict(reason) {
    if (!activeDailyRun || concurrentDailyPractice) return;
    concurrentDailyPractice = true;
    emit({ type: 'concurrent_daily_flagged', startDate: activeDailyRun.startDate, reason,
      label: PRACTICE_UNRANKED_LABEL, notice: 'Daily changed in another tab. This tray is Practice (Unranked).' });
  }

  // Owner Decision 1 & CD-WF6-08: Pre-write re-read of schemaVersion before EVERY setItem
  function persist(trayChange = null) {
    if (preview || resetSeen || (browser && (!inside || denied))) {
      return { ok:false, persisted:false, reason: resetSeen ? 'reset_elsewhere' : 'unconfirmed' };
    }
    if (newerVersionBlocked) {
      return { ok: false, persisted: false, reason: 'newer_version_blocked', detectedSchemaVersion };
    }
    let durableTray = null;
    const readRes = readRawSafe();
    if (!readRes.ok) {
      emit({ type: 'storage_unavailable', reason: statelessReason });
      return { ok: false, persisted: false, reason: statelessReason || 'storage_unavailable' };
    }
    if (typeof readRes.raw === 'string' && readRes.raw.length > 0) {
      try {
        const stored = JSON.parse(readRes.raw);
        durableTray = sanitizeActiveRun(stored?.activeRun);
        if (isNewerSchemaVersion(stored)) {
          flagNewerVersion(stored.schemaVersion);
          return { ok: false, persisted: false, reason: 'newer_version_blocked', detectedSchemaVersion };
        }
      } catch { /* corrupt existing JSON is repaired on write per Owner Decision 1 */ }
    }
    state.activeRun = durableTray;
    if (trayChange && !trayChange.reset && JSON.stringify(trayChange.expected) !== JSON.stringify(durableTray)) {
      return { ok: false, persisted: false, reason: 'tray_changed' };
    }
    state = sanitizeSave(state);
    const next = trayChange ? { ...state, activeRun: trayChange.next } : state;
    try {
      const raw = JSON.stringify(next);
      readRes.backend.setItem(key, raw);
      if (readRes.backend.getItem(key) !== raw) throw new Error('Save unconfirmed');
      state = next;
      storageAvailable = true;
      statelessReason = null;
      return { ok: true, persisted: true, reason: null };
    } catch (err) {
      storageAvailable = false;
      statelessReason = (err && err.name) || 'QuotaExceededError';
      emit({ type: 'storage_unavailable', reason: statelessReason });
      return { ok: false, persisted: false, reason: statelessReason, error: err };
    }
  }

  const loadSnapshot = (persisted) => ({
    ok: true,
    persisted,
    storageAvailable,
    newerVersionBlocked,
    detectedSchemaVersion,
    repairedFromCorruption,
    state: cloneJson(state),
  });

  function load() {
    repairedFromCorruption = false;
    newerVersionBlocked = false;
    detectedSchemaVersion = null;
    const readRes = readRawSafe();
    if (!readRes.ok) {
      state = createDefaultSave();
      emit({ type: 'storage_unavailable', reason: statelessReason });
      return loadSnapshot(false);
    }
    storageAvailable = true;
    statelessReason = null;
    if (!readRes.raw) {
      state = createDefaultSave();
      return loadSnapshot(false);
    }
    let parsed;
    try { parsed = JSON.parse(readRes.raw); } catch { /* unusable */ }
    if (!isObj(parsed)) {
      // A corrupt save cannot prove that today's shot was unused.
      state = createDefaultSave();
      state.spentDate = getLocalDateString(nowEpoch());
      repairedFromCorruption = true;
      const repair = () => {
        if (readRawSafe().raw !== readRes.raw) return {persisted:false};
        denied = false;
        return persist();
      };
      const w = browser ? transaction(repair) : repair();
      emit({ type:'repaired_from_corruption' });
      return loadSnapshot(Boolean(w.persisted));
    }
    if (isNewerSchemaVersion(parsed)) {
      state = createDefaultSave();
      flagNewerVersion(parsed.schemaVersion);
      return loadSnapshot(false);
    }
    state = sanitizeSave(parsed);
    return loadSnapshot(false);
  }

  function handleStorageEvent(ev) {
    if (!ev || ev.key !== key) return { handled: false };
    if (!ev.newValue) return { handled: true, merged: false, cleared: true };
    let parsed;
    try { parsed = JSON.parse(ev.newValue); } catch { return { handled: true, merged: false, invalidJson: true }; }
    if (!isObj(parsed)) return { handled: true, merged: false, invalidJson: true };
    if (isNewerSchemaVersion(parsed)) {
      flagNewerVersion(parsed.schemaVersion);
      return { handled: true, merged: false, newerVersionBlocked: true, detectedSchemaVersion };
    }

    const remote = sanitizeSave(parsed);
    if (browser) {
      // A delayed storage event is only a notification. Disk is authoritative.
      if (!refresh()) return { handled:true, merged:false };
      if (activeDailyRun && state.dailyInProgress?.owner !== activeDailyRun.owner) flagConflict('changed');
      emit({ type:'external_merge' });
      return { handled:true, merged:true, concurrentDailyPractice };
    }
    if (remote.resetId && remote.resetId !== state.resetId) {
      resetSeen = true;
      state = remote;
      emit({ type: 'reset_elsewhere' });
      flagConflict('reset');
      return { handled: true, merged: false, resetElsewhere: true, concurrentDailyPractice, state: cloneJson(state) };
    }
    let flagReason = null;
    if (activeDailyRun) {
      const d = activeDailyRun.startDate;
      if (remote.daily_official[d] || remote.daily_classic[d]) flagReason = 'completed_in_other_tab';
      else if (remote.dailyInProgress && remote.dailyInProgress.startDate === d && remote.dailyInProgress.owner !== activeDailyRun.owner) flagReason = 'active_in_other_tab';
      if (flagReason) concurrentDailyPractice = true;
    }

    state = mergeSaves(state, remote);
    refreshActiveRun();
    if (flagReason) {
      emit({
        type: 'concurrent_daily_flagged',
        startDate: activeDailyRun.startDate,
        reason: flagReason,
        label: PRACTICE_UNRANKED_LABEL,
        notice: 'Another tab is playing today’s Daily Dig — this run continues as Practice (Unranked).',
      });
    } else {
      emit({ type: 'external_merge', notice: 'Synced newer progress from another open tab.' });
    }
    return { handled: true, merged: true, concurrentDailyPractice, flagReason, state: cloneJson(state) };
  }

  function attachStorageSync(target = eventTarget) {
    if (!target || typeof target.addEventListener !== 'function') return false;
    if (storageListenerBound) detachStorageSync();
    const fn = (ev) => handleStorageEvent(ev);
    target.addEventListener('storage', fn);
    storageListenerBound = { target, fn };
    return true;
  }

  function detachStorageSync() {
    if (!storageListenerBound) return false;
    if (typeof storageListenerBound.target.removeEventListener === 'function') {
      storageListenerBound.target.removeEventListener('storage', storageListenerBound.fn);
    }
    storageListenerBound = null;
    return true;
  }

  const hasOfficialDaily = (d) => isValidDateString(d) && Boolean(state.daily_official[d] || state.daily_classic[d]);

  function getDailyStatus(dateStr = getLocalDateString(nowEpoch())) {
    if (newerVersionBlocked) {
      return {
        date: dateStr,
        completed: false,
        officialRuleset: null,
        entry: null,
        inProgress: false,
        checkpoint: null,
        isPracticeOnly: true,
      };
    }
    const off = state.daily_official[dateStr] || null;
    const cls = state.daily_classic[dateStr] || null;
    const completed = Boolean(off || cls || state.spentDate === dateStr);
    const cp = !completed && state.dailyInProgress && state.dailyInProgress.startDate === dateStr
      ? state.dailyInProgress
      : null;
    return {
      date: dateStr,
      completed,
      officialRuleset: off ? 'quartz' : cls ? 'classic' : null,
      entry: off || cls ? cloneJson(off || cls) : null,
      inProgress: Boolean(cp),
      checkpoint: cp ? cloneJson(cp) : null,
      isPracticeOnly: completed || concurrentDailyPractice,
    };
  }

  function startDailyCheckpoint({
    startDate = getLocalDateString(nowEpoch()),
    ruleset = 'quartz',
    boardSeed,
    durationMs = DAILY_DIG_CONFIG.durationSec * 1000,
    resume, orientationMode, rotation, cubeOrientations,
    nowEpochMs = nowEpoch(),
  } = {}) {
    if (!isValidDateString(startDate)) throw new Error(`Invalid Daily Dig startDate: ${startDate}`);
    const cp = state.dailyInProgress;
    const practice = { official:false, practiceUnranked:true, label:PRACTICE_UNRANKED_LABEL, checkpoint:null, persisted:false };
    const eligible = !denied && !newerVersionBlocked && !resetSeen && !hasOfficialDaily(startDate)
      && state.spentDate !== startDate && (!browser || (inside && releaseDate))
      && (cp ? resume && cp.startDate === startDate && cp.ruleset === ruleset && cp.owner === resume.owner
        && cp.lastSavedEpochMs === resume.lastSavedEpochMs : !resume);
    if (!eligible) {
      concurrentDailyPractice = !hasOfficialDaily(startDate);
      return practice;
    }
    const ttl = cp ? resolveDailyCheckpointOnLoad(startDate,nowEpochMs).checkpoint.remainingMs : DAILY_DIG_CONFIG.durationSec*1000;
    const owner = attemptToken();
    const dailyCells = DAILY_DIG_CONFIG.gridSize * DAILY_DIG_CONFIG.gridSize;
    const orientInfo = sanitizeCubeOrientations(cubeOrientations, dailyCells, { orientationUnit: 'deg', orientationMode });
    const baseCp = cp
      ? {
          ...cp,
          ...(!cp.cubeOrientations && orientInfo.degrees ? { cubeOrientations: orientInfo.degrees, orientationUnit: 'deg' } : {}),
        }
      : {
          startDate, ruleset, boardSeed, foundWords: [], claimedPaths: [],
          deferredStats: true,
          rotation: normalizeQuarterTurn(rotation),
          ...(orientationMode === 'aligned' || orientationMode === 'random' ? { orientationMode } : {}),
          ...(orientInfo.degrees ? { cubeOrientations: orientInfo.degrees, orientationUnit: 'deg' } : {}),
        };
    state.dailyInProgress = {
      ...baseCp,
      owner, remainingMs: Math.max(0, Math.min(ttl, durationMs)), lastSavedEpochMs: nonNegInt(nowEpochMs), paused:false,
    };
    if (!persist().persisted) {
      state.dailyInProgress = cp;
      concurrentDailyPractice = true;
      return practice;
    }
    activeDailyRun = {startDate, ruleset, owner};
    concurrentDailyPractice = false;
    return {official:true, practiceUnranked:false, checkpoint:cloneJson(state.dailyInProgress), persisted:true};
  }

  function flushDailyCheckpoint({ foundWords, claimedPaths, pruneWords, verificationUncertain, remainingMs, rotation, cubeOrientations, orientationMode, paused, nowEpochMs = nowEpoch() } = {}) {
    if (newerVersionBlocked) return { ok: false, reason: 'newer_version_blocked', persisted: false, checkpoint: null };
    if (!state.dailyInProgress) return { ok: false, reason: 'no_active_checkpoint', persisted: false, checkpoint: null };
    if (concurrentDailyPractice) return { ok: false, reason: 'concurrent_daily_practice', persisted: false, checkpoint: null };
    const cp = state.dailyInProgress;
    if (denied || !activeDailyRun || cp.owner !== activeDailyRun.owner) {
      if (!denied) flagConflict('changed');
      return { ok: false, persisted: false, reason: newerVersionBlocked ? 'newer_version_blocked' : 'not_owner', checkpoint: cloneJson(cp) };
    }
    const previous = cloneJson(cp);
    if (rotation !== undefined) cp.rotation = normalizeQuarterTurn(rotation);
    if (orientationMode === 'aligned' || orientationMode === 'random') cp.orientationMode = orientationMode;
    if (cubeOrientations !== undefined) {
      const dailyCells = DAILY_DIG_CONFIG.gridSize * DAILY_DIG_CONFIG.gridSize;
      const orientInfo = sanitizeCubeOrientations(cubeOrientations, dailyCells, { orientationUnit: 'deg', orientationMode: cp.orientationMode });
      if (orientInfo.degrees) {
        cp.cubeOrientations = orientInfo.degrees;
        cp.orientationUnit = 'deg';
      }
    }
    if (!Array.isArray(cp.claimedPaths)) cp.claimedPaths = [];
    if (Array.isArray(pruneWords) && pruneWords.length > 0) {
      const pruned = new Set(normalizeWordList(pruneWords));
      cp.claimedPaths = cp.claimedPaths.filter((c) => !pruned.has(c.word));
      cp.foundWords = normalizeWordList(cp.foundWords).filter((w) => !pruned.has(w));
      const priorRej = normalizeWordList(cp.rejectedClaimWords);
      cp.rejectedClaimWords = normalizeWordList([...priorRej, ...pruned]);
      cp.hadInvalidClaimedPaths = true;
      cp.verificationUncertain = true;
    }
    if (Array.isArray(claimedPaths)) {
      cp.claimedPaths = mergeClaimedPaths(cp.claimedPaths, claimedPaths);
      cp.foundWords = normalizeWordList([...cp.foundWords, ...cp.claimedPaths.map((c) => c.word)]);
    }
    if (Array.isArray(foundWords)) cp.foundWords = normalizeWordList([...cp.foundWords, ...foundWords]);
    if (verificationUncertain) cp.verificationUncertain = true;
    if (remainingMs !== undefined) {
      cp.remainingMs = Math.max(0, Math.min(DAILY_DIG_CONFIG.durationSec * 1000, finiteNum(remainingMs, cp.remainingMs)));
    }
    if (paused !== undefined) cp.paused = Boolean(paused);
    cp.lastSavedEpochMs = nonNegInt(nowEpochMs, cp.lastSavedEpochMs);
    const res = persist();
    if (!res.persisted) state.dailyInProgress = previous;
    return { ok: res.persisted, checkpoint: cloneJson(state.dailyInProgress), persisted: res.persisted, reason: res.reason || null };
  }

  function resolveDailyCheckpointOnLoad(today = getLocalDateString(nowEpoch()), nowEpochMs = nowEpoch()) {
    const cp = state.dailyInProgress;
    if (!cp || !isValidDateString(today)) return { action: 'none', checkpoint: null };
    if (hasOfficialDaily(cp.startDate) || state.spentDate === cp.startDate) {
      return { action: 'already_completed', checkpoint: null };
    }
    if (cp.startDate < today) {
      return { action: 'finalize_stale', checkpoint: cloneJson(cp), lockedRuleset: cp.ruleset, notice: STALE_DAILY_NOTICE };
    }
    if (cp.startDate > today) {
      return { action: 'none', checkpoint: null };
    }
    const clock = resolveCheckpointClock(cp, {
      durationSec: DAILY_DIG_CONFIG.durationSec,
      untimed: false,
      nowEpochMs,
    });
    const resolved = { ...cloneJson(cp), remainingMs: clock.remainingMs };
    return {
      action: clock.action,
      checkpoint: resolved,
      lockedRuleset: cp.ruleset,
      deductedMs: clock.deductedMs,
      expired: clock.expired,
    };
  }

  function completeDailyRun({
    startDate = getLocalDateString(nowEpoch()),
    ruleset = 'quartz',
    score = 0,
    rank = null,
    words = 0,
    specimensFound = 0,
    nowEpochMs = nowEpoch(),
    isPractice = false, stale = null,
    verificationUncertain = false,
  } = {}) {
    if (!isValidDateString(startDate)) throw new Error(`Invalid Daily Dig completion date: ${startDate}`);
    const safeRuleset = VALID_RULESETS.has(ruleset) ? ruleset : 'quartz';
    const currentLocalDate = getLocalDateString(nowEpoch());
    const cp = state.dailyInProgress;
    const ownedLive = Boolean(activeDailyRun && cp && activeDailyRun.startDate === cp.startDate && activeDailyRun.owner === cp.owner);
    const staleValid = Boolean(stale && cp && cp.startDate < currentLocalDate && !ownedLive && JSON.stringify(cp) === JSON.stringify(stale));
    const accepted = cp && cp.startDate === startDate && cp.ruleset === safeRuleset &&
      (stale ? staleValid : Boolean(cp.owner && cp.owner === activeDailyRun?.owner));
    // Injected legacy ledger callers may import an already finished historical
    // entry. Interactive play always needs a live lease and an exact checkpoint.
    const imported = hasBackend && !options.interactive && !cp && !activeDailyRun && !concurrentDailyPractice;
    const wasPractice = denied || newerVersionBlocked || resetSeen || isPractice || (concurrentDailyPractice && !imported) ||
      (!accepted && !imported) || hasOfficialDaily(startDate) || state.spentDate === startDate || (browser && !releaseDate);
    if (!stale && activeDailyRun && activeDailyRun.startDate === startDate) leaveDaily();
    if (wasPractice) {
      return {
        savedAsOfficial: false,
        practiceUnranked: true,
        label: PRACTICE_UNRANKED_LABEL,
        bucket: null,
        streak: cloneJson(state.dailyStreak),
        persisted: false,
      };
    }

    const bucket = safeRuleset === 'classic' ? STORAGE_CONFIG.buckets.dailyClassic : STORAGE_CONFIG.buckets.dailyOfficial;
    const before = cloneJson(state);
    const uncertain = Boolean(verificationUncertain || cp?.verificationUncertain);
    state[bucket][startDate] = {
      receipt: attemptToken(),
      ...(uncertain ? { verificationUncertain: true } : {}),
      score: nonNegInt(score),
      rank: rankIdx(rank) >= 0 ? rank : null,
      words: nonNegInt(words),
      gridSize: DAILY_DIG_CONFIG.gridSize,
      durationSec: DAILY_DIG_CONFIG.durationSec,
      ruleset: safeRuleset,
      completedAtEpochMs: nonNegInt(nowEpochMs),
      specimensFound: nonNegInt(specimensFound),
    };

    state.dailyStreak = reconcileDailyStreak(state.daily_official, state.daily_classic, [state.dailyStreak]);
    state.onboarding.roundsCompleted += 1;
    if (state.dailyInProgress && state.dailyInProgress.startDate === startDate) state.dailyInProgress = null;

    const res = persist();
    if (!res.persisted) {
      state = before;
      return {savedAsOfficial:false, practiceUnranked:true, persisted:false, streak:cloneJson(state.dailyStreak)};
    }
    return {
      savedAsOfficial: true,
      practiceUnranked: false,
      bucket,
      entry: cloneJson(state[bucket][startDate]),
      streak: cloneJson(state.dailyStreak),
      persisted: res.persisted,
    };
  }

  function clearDailyCheckpoint() {
    if (!activeDailyRun || state.dailyInProgress?.owner !== activeDailyRun.owner) return { persisted:false };
    state.spentDate = state.dailyInProgress.startDate;
    state.dailyInProgress = null;
    leaveDaily();
    return persist();
  }

  function ownsDailyResult(date, entry) {
    if (!entry?.receipt || resetSeen || newerVersionBlocked) return false;
    const disk = readRawSafe();
    if (!disk.ok) return false;
    try {
      const raw = JSON.parse(disk.raw);
      if (!isObj(raw) || isNewerSchemaVersion(raw)) return false;
      const saved = sanitizeSave(raw);
      return saved.resetId === state.resetId &&
        JSON.stringify(saved.daily_official[date] || saved.daily_classic[date]) === JSON.stringify(entry);
    } catch { return false; }
  }

  function refreshActiveRun() {
    const read = readRawSafe();
    if (!read.ok || newerVersionBlocked) return false;
    let fresh;
    try { fresh = JSON.parse(read.raw || '{}'); } catch { return false; }
    if (isNewerSchemaVersion(fresh)) { flagNewerVersion(fresh.schemaVersion); return false; }
    state.activeRun = sanitizeActiveRun(fresh?.activeRun);
    return true;
  }

  function saveActiveRun(runSnapshot, { nowEpochMs = nowEpoch(), expected = null } = {}) {
    if (!runSnapshot) return clearActiveRun(expected);
    const stamp = runSnapshot.lastSavedEpochMs != null
      ? nonNegInt(runSnapshot.lastSavedEpochMs, nowEpochMs)
      : nonNegInt(nowEpochMs);
    const clean = sanitizeActiveRun({
      ...runSnapshot, attemptId: runSnapshot.attemptId || attemptToken(),
      lastSavedEpochMs: stamp,
    });
    if (!clean) return { ok: false, persisted: false, reason: 'invalid_run' };
    const res = persist({ expected, next: clean });
    return { ...res, activeRun: res.persisted ? cloneJson(clean) : null };
  }

  function clearActiveRun(expected = state.activeRun) {
    if (!expected) return { ok: true, persisted: false, unchanged: true };
    return persist({ expected, next: null });
  }

  function recordRecentBoard({ layoutHash, letterSetHash } = {}) {
    if (!isObj(state.recentBoards)) state.recentBoards = { layouts: [], letterSets: [] };
    let changed = false;
    if (typeof layoutHash === 'number' && Number.isInteger(layoutHash) && layoutHash >= 0 && layoutHash <= 0xffffffff) {
      state.recentBoards.layouts = sanitizeHashList([...state.recentBoards.layouts, layoutHash >>> 0], RECENT_BOARDS_LIMIT);
      changed = true;
    }
    if (typeof letterSetHash === 'number' && Number.isInteger(letterSetHash) && letterSetHash >= 0 && letterSetHash <= 0xffffffff) {
      state.recentBoards.letterSets = sanitizeHashList([...state.recentBoards.letterSets, letterSetHash >>> 0], RECENT_BOARDS_LIMIT);
      changed = true;
    }
    if (!changed) return { ok: false, persisted: false, recentBoards: cloneJson(state.recentBoards) };
    const res = persist();
    return { ok: true, persisted: res.persisted, recentBoards: cloneJson(state.recentBoards) };
  }

  function refreshFromDisk() {
    const disk = readRawSafe();
    if (!disk.ok || newerVersionBlocked) return false;
    if (!disk.raw) {
      if (state.resetId) {
        resetSeen = true;
        state = createDefaultSave();
        emit({ type: 'reset_elsewhere' });
        flagConflict('reset');
        return false;
      }
      state = createDefaultSave();
      storageAvailable = true;
      statelessReason = null;
      return true;
    }
    return refresh();
  }

  function resolveActiveRunOnLoad(today = getLocalDateString(nowEpoch()), nowEpochMs = nowEpoch()) {
    if (newerVersionBlocked) return { action: 'none', activeRun: null, rawActiveRun: null, deductedMs: 0, expired: false };
    const rawAr = state.activeRun ? sanitizeActiveRun(state.activeRun) : null;
    if (!rawAr || (rawAr.mode === 'daily' && rawAr.dailyDate !== today)) {
      return { action: 'none', activeRun: null, rawActiveRun: null, deductedMs: 0, expired: false };
    }
    const untimed = rawAr.mode === 'relaxed';
    const clock = resolveCheckpointClock(rawAr, {
      durationSec: rawAr.durationSec,
      untimed,
      nowEpochMs,
    });
    const resolved = {
      ...cloneJson(rawAr),
      remainingMs: clock.remainingMs,
      elapsedMs: clock.elapsedMs,
      midwayFired: untimed ? false : (Boolean(rawAr.midwayFired) || clock.remainingMs <= clock.fullMs / 2),
      isLastLight: untimed ? false : (Boolean(rawAr.isLastLight) || clock.remainingMs <= getLastLightSec(rawAr.durationSec) * 1000),
    };
    return {
      action: clock.action,
      activeRun: resolved,
      rawActiveRun: cloneJson(rawAr),
      deductedMs: clock.deductedMs,
      expired: clock.expired,
    };
  }

  function getResumableActiveRun(today = getLocalDateString(nowEpoch()), nowEpochMs = nowEpoch()) {
    const res = resolveActiveRunOnLoad(today, nowEpochMs);
    if (res.action === 'none' || !res.activeRun) return null;
    const ar = res.activeRun;
    return {
      kind: 'active_run', action: res.action, expired: res.expired, deductedMs: res.deductedMs,
      mode: ar.mode, ruleset: ar.ruleset, gridSize: ar.gridSize,
      durationSec: ar.durationSec, rivalId: ar.rivalId, dailyDate: ar.dailyDate,
      isPracticeDaily: ar.isPracticeDaily, remainingMs: ar.remainingMs, elapsedMs: ar.elapsedMs,
      wordCount: ar.foundWords.length, lastSavedEpochMs: ar.lastSavedEpochMs,
      attemptId: ar.attemptId, activeRun: cloneJson(ar), rawActiveRun: cloneJson(res.rawActiveRun),
    };
  }

  function getResumableRun(today = getLocalDateString(nowEpoch()), nowEpochMs = nowEpoch()) {
    if (newerVersionBlocked) return null;
    const ar = getResumableActiveRun(today, nowEpochMs);
    if (ar) return ar;
    const d = resolveDailyCheckpointOnLoad(today, nowEpochMs);
    if ((d.action === 'resume' || d.action === 'expired_to_assay') && d.checkpoint && d.checkpoint.startDate === today) {
      const cp = d.checkpoint;
      return {
        kind: 'daily_official', action: d.action, expired: d.action === 'expired_to_assay',
        deductedMs: d.deductedMs || 0, mode: 'daily', ruleset: cp.ruleset,
        gridSize: DAILY_DIG_CONFIG.gridSize, durationSec: DAILY_DIG_CONFIG.durationSec,
        rivalId: null, dailyDate: cp.startDate, isPracticeDaily: false,
        remainingMs: cp.remainingMs, wordCount: cp.foundWords.length,
        lastSavedEpochMs: cp.lastSavedEpochMs, owner: cp.owner,
      };
    }
    return null;
  }

  function recordSoloRound({ gridSize = 4, durationSec = 180, ruleset = 'quartz', score = 0, rank = null, wordCount = 0 } = {}) {
    const bucket = ruleset === 'classic' ? STORAGE_CONFIG.buckets.soloClassic : STORAGE_CONFIG.buckets.soloQuartz;
    const keyName = `${gridSize}x${gridSize}_${durationSec}s`;
    if (!SOLO_BUCKET_RE.test(keyName)) throw new Error(`Invalid solo ledger bucket: ${keyName}`);
    const prev = state[bucket][keyName] || { bestScore: 0, bestRank: null, bestWordCount: 0, roundsPlayed: 0 };
    const nextScore = nonNegInt(score);
    const isNewBest = nextScore > prev.bestScore;
    state[bucket][keyName] = {
      bestScore: Math.max(prev.bestScore, nextScore),
      bestRank: higherRank(prev.bestRank, rank),
      bestWordCount: Math.max(prev.bestWordCount, nonNegInt(wordCount)),
      roundsPlayed: prev.roundsPlayed + 1,
    };
    state.onboarding.roundsCompleted += 1;
    const res = persist();
    return { bucket, key: keyName, isNewBest: isNewBest && res.persisted, record: cloneJson(state[bucket][keyName]), persisted: res.persisted };
  }

  function recordRivalMatch({ rivalId, outcome, margin = 0 } = {}) {
    if (!hasOwn(state.rivals, rivalId)) throw new Error(`Unknown rivalId: ${rivalId}`);
    const rec = state.rivals[rivalId];
    if (outcome === 'win') rec.wins += 1;
    else if (outcome === 'loss') rec.losses += 1;
    else if (outcome === 'tie') rec.ties += 1;
    else throw new Error(`Invalid rival outcome: ${outcome}`);
    const m = Math.trunc(finiteNum(margin, 0));
    rec.bestMargin = rec.bestMargin === null ? m : Math.max(rec.bestMargin, m);
    state.onboarding.roundsCompleted += 1;
    const res = persist();
    return { rivalId, record: cloneJson(rec), persisted: res.persisted };
  }

  function recordRelaxedTray({ harvestPct = 0 } = {}) {
    state.relaxed.completedTrays += 1;
    state.relaxed.bestHarvestPct = Math.max(state.relaxed.bestHarvestPct, Math.max(0, Math.min(100, finiteNum(harvestPct, 0))));
    state.onboarding.roundsCompleted += 1;
    const res = persist();
    return { record: cloneJson(state.relaxed), persisted: res.persisted };
  }

  function recordSpecimenDiscovery({ cardId, rootWord, isRelaxed = false } = {}) {
    if (typeof cardId !== 'string' || !cardId.trim()) throw new Error('recordSpecimenDiscovery requires non-empty cardId');
    const id = cardId.trim();
    const root = typeof rootWord === 'string' ? rootWord.trim().toUpperCase() : '';
    const seal = isRelaxed ? SPECIMEN_CONFIG.seals.relaxedStudy : SPECIMEN_CONFIG.seals.fieldAssayed;
    const prev = state.specimens[id];
    const isNewCard = !prev;
    let upgradedSeal = false;
    if (!prev) {
      state.specimens[id] = { count: 1, roots: root ? [root] : [], seal };
    } else {
      prev.count += 1;
      if (root && !prev.roots.includes(root)) {
        prev.roots.push(root);
        prev.roots.sort();
      }
      if (prev.seal === SPECIMEN_CONFIG.seals.relaxedStudy && seal === SPECIMEN_CONFIG.seals.fieldAssayed) {
        prev.seal = SPECIMEN_CONFIG.seals.fieldAssayed;
        upgradedSeal = true;
      }
    }
    state.onboarding.hasUnlockedSpecimen = true;
    const res = persist();
    return { cardId: id, isNewCard, upgradedSeal, record: cloneJson(state.specimens[id]), persisted: res.persisted };
  }

  function recordCareerWord({ word, bridgeScore = 0 } = {}) {
    const w = typeof word === 'string' ? word.trim().toUpperCase() : '';
    if (/^[A-Z]{3,25}$/.test(w) && w.length > state.career.longestWord.length) state.career.longestWord = w;
    state.career.bestBridgeScore = Math.max(state.career.bestBridgeScore, nonNegInt(bridgeScore));
    state.career.totalWords += 1;
    return persist();
  }

  function updateSettings(partial = {}) {
    if (!isObj(partial)) return { ok: false, persisted: false };
    state.settings = sanitizeSettings(
      {
        ...state.settings,
        ...partial,
        audio: isObj(partial.audio) ? { ...state.settings.audio, ...partial.audio } : state.settings.audio,
        controls: isObj(partial.controls) ? { ...state.settings.controls, ...partial.controls } : state.settings.controls,
      },
      createDefaultSave().settings,
    );
    return persist();
  }

  function updateOnboarding(partial = {}) {
    if (!isObj(partial)) return { ok: false, persisted: false };
    if (partial.roundsCompleted !== undefined) {
      state.onboarding.roundsCompleted = Math.max(state.onboarding.roundsCompleted, nonNegInt(partial.roundsCompleted));
    }
    for (const flag of ['round1CueDismissed', 'hasUsedRotate', 'rivalRuleSeen', 'hasUnlockedSpecimen']) {
      if (partial[flag]) state.onboarding[flag] = true;
    }
    return persist();
  }

  function resetSave() {
    if (newerVersionBlocked) {
      return { ok: false, persisted: false, reason: 'newer_version_blocked', detectedSchemaVersion };
    }
    const readRes = readRawSafe();
    if (readRes.ok && typeof readRes.raw === 'string' && readRes.raw.length > 0) {
      try {
        const stored = JSON.parse(readRes.raw);
        if (isNewerSchemaVersion(stored)) {
          flagNewerVersion(stored.schemaVersion);
          return { ok: false, persisted: false, reason: 'newer_version_blocked', detectedSchemaVersion };
        }
      } catch { /* corrupt save can be reset */ }
    }
    const today = getLocalDateString(nowEpoch());
    const spent = hasOfficialDaily(today) || state.dailyInProgress?.startDate === today || state.spentDate === today;
    const previous = state;
    state = createDefaultSave();
    state.resetId = attemptToken();
    if (spent) state.spentDate = today;
    leaveDaily();
    const res = persist({ reset:true, next:null });
    if (!res.persisted) state = previous;
    return res;
  }

  return {
    key,
    schemaVersion: SAVE_SCHEMA_VERSION,
    load,
    save: () => transaction(() => persist()),
    transaction, reserveDate, leaveDaily, ownsDailyResult,
    getState: () => cloneJson(state),
    getStatus: () => ({
      storageAvailable,
      statelessReason,
      newerVersionBlocked,
      detectedSchemaVersion,
      repairedFromCorruption,
      canPersist: storageAvailable && !newerVersionBlocked,
      canResetSave: storageAvailable && !newerVersionBlocked,
      concurrentDailyPractice,
    }),
    canPersist: () => storageAvailable && !newerVersionBlocked,
    canResetSave: () => storageAvailable && !newerVersionBlocked,
    isNewerVersionBlocked: () => newerVersionBlocked,
    isStorageAvailable: () => storageAvailable,
    isConcurrentDailyPractice: () => concurrentDailyPractice,
    subscribe,
    attachStorageSync,
    detachStorageSync,
    handleStorageEvent,
    getDailyStatus,
    startDailyCheckpoint: args => {
      const resume = hasBackend && !options.interactive ? state.dailyInProgress : null;
      return transaction(() => startDailyCheckpoint({ resume, ...args }));
    },
    flushDailyCheckpoint: args => {
      const loaded = state.dailyInProgress, attempt = activeDailyRun;
      return transaction(() => {
        if (browser && attempt !== activeDailyRun) return {persisted:false, reason:'stale_attempt'};
        if (hasBackend && !options.interactive && !activeDailyRun && loaded && loaded.owner === state.dailyInProgress?.owner) {
          activeDailyRun = {startDate:loaded.startDate,owner:loaded.owner};
        }
        return flushDailyCheckpoint(args);
      });
    },
    resolveDailyCheckpointOnLoad,
    resolveActiveRunOnLoad,
    completeDailyRun: args => hasBackend && concurrentDailyPractice && activeDailyRun
      ? completeDailyRun(args) : transaction(() => completeDailyRun(args)),
    clearDailyCheckpoint: () => transaction(clearDailyCheckpoint),
    saveActiveRun: (...args) => transaction(() => saveActiveRun(...args)),
    refreshActiveRun,
    refreshFromDisk,
    clearActiveRun: (expected = state.activeRun) => transaction(() => clearActiveRun(expected)),
    getActiveRun: () => (state.activeRun ? cloneJson(state.activeRun) : null),
    getResumableActiveRun,
    getResumableRun,
    recordRecentBoard: mutation(recordRecentBoard),
    getRecentBoards: () => cloneJson(state.recentBoards),
    recordSoloRound: mutation(recordSoloRound),
    recordRivalMatch: mutation(recordRivalMatch),
    recordRelaxedTray: mutation(recordRelaxedTray),
    recordSpecimenDiscovery: mutation(recordSpecimenDiscovery),
    recordCareerWord: mutation(recordCareerWord),
    updateSettings: mutation(updateSettings),
    updateOnboarding: mutation(updateOnboarding),
    resetSave: () => transaction(resetSave),
  };
}

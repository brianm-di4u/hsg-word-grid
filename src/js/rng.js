// Deterministic seeded PRNG (32-bit Mulberry32 + FNV-1a string hashing) and local-date Daily Dig seeds.
// Authoritative spec: WF-1 §4, WF-3 §5C, src/js/config.js (DAILY_DIG_CONFIG).
// Strictly deterministic seeded streams for gameplay, board rolling, and AI rivals.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { DAILY_DIG_CONFIG } from './config.js';

const FNV_OFFSET_BASIS = 2166136261;
const FNV_PRIME = 16777619;
const DEFAULT_SEED = 0x9e3779b9;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function fnv1a32(input) {
  const str = typeof input === 'string' ? input : String(input ?? '');
  let h = FNV_OFFSET_BASIS;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

export function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  if (typeof seed === 'string') {
    return fnv1a32(seed);
  }
  if (seed && typeof seed === 'object' && typeof seed.seedInt === 'number') {
    return seed.seedInt >>> 0;
  }
  return DEFAULT_SEED;
}

export function deriveSeed(baseSeed, ...parts) {
  let key = String(normalizeSeed(baseSeed));
  for (let i = 0; i < parts.length; i++) {
    key += '\x1f' + String(parts[i] ?? '');
  }
  return fnv1a32(key);
}

export function mulberry32(seed) {
  let a = normalizeSeed(seed);
  return function nextFloat() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed) {
  const initialSeed = normalizeSeed(seed);
  let state = initialSeed;

  function nextUint32() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  function next() {
    return nextUint32() / 4294967296;
  }

  function randInt(maxExclusive) {
    const n = Math.floor(Number(maxExclusive));
    if (!Number.isFinite(n) || n <= 1) return 0;
    return Math.floor(next() * n);
  }

  function rangeInt(minInclusive, maxInclusive) {
    const lo = Math.ceil(Number(minInclusive));
    const hi = Math.floor(Number(maxInclusive));
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return lo;
    return lo + randInt(hi - lo + 1);
  }

  function float(min = 0, max = 1) {
    return min + next() * (max - min);
  }

  function pick(list) {
    if (!list || list.length === 0) return undefined;
    return list[randInt(list.length)];
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function fork(...parts) {
    return createRng(deriveSeed(state >>> 0, ...parts));
  }

  function getState() {
    return state >>> 0;
  }

  function setState(nextState) {
    state = normalizeSeed(nextState);
  }

  return {
    initialSeed,
    nextUint32,
    next,
    randInt,
    rangeInt,
    float,
    pick,
    shuffle,
    fork,
    getState,
    setState,
  };
}

export function formatLocalDate(dateOrMs = Date.now()) {
  if (typeof dateOrMs === 'string') {
    const m = DATE_RE.exec(dateOrMs.trim());
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      const probe = new Date(y, mo - 1, d);
      if (probe.getFullYear() === y && probe.getMonth() === mo - 1 && probe.getDate() === d) {
        return `${m[1]}-${m[2]}-${m[3]}`;
      }
    }
    throw new Error(`Invalid local calendar date string: "${dateOrMs}"`);
  }
  const dt = dateOrMs instanceof Date ? dateOrMs : new Date(Number(dateOrMs));
  if (!Number.isFinite(dt.getTime())) {
    throw new Error('Invalid date value for local Daily Dig seed');
  }
  const y = dt.getFullYear();
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function getDailySeedString(dateOrMs = Date.now()) {
  const dateStr = formatLocalDate(dateOrMs);
  return `${DAILY_DIG_CONFIG.seedPrefix}${dateStr}${DAILY_DIG_CONFIG.seedSuffix}`;
}

export function getDailySeed(dateOrMs = Date.now()) {
  const dateStr = formatLocalDate(dateOrMs);
  const seedString = `${DAILY_DIG_CONFIG.seedPrefix}${dateStr}${DAILY_DIG_CONFIG.seedSuffix}`;
  return {
    dateStr,
    seedString,
    seedInt: fnv1a32(seedString),
  };
}

// Deterministic Tray Generator, Vein-Bridge Placement, <1.5ms DAWG DFS Solver & Rotation/Path Geometry.
// Authoritative spec: WF-1 §3/§5, WF-3 §5C, WF-6 ERR-05/ERR-08/ERR-09, CD-WF1-04/CD-WF1-05/CD-WF1-14.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { CUBE_ORIENTATION, DAILY_DIG_CONFIG, GRID_CONFIGS, RIVALS, SCORING, SPECIMEN_CONFIG } from './config.js';
import {
  BLOCKED,
  CHILD_SHIFT,
  EOW,
  LAST,
  SCOWL_CODE_TO_TIER,
  SCOWL_MASK,
  SCOWL_SHIFT,
  expandCubeFace,
  expandCubePath,
  expandedLetterLength,
  normalizeWord,
} from './dict.js';
import { createRng, deriveSeed, fnv1a32, getDailySeed, normalizeSeed } from './rng.js';

export const VOWEL_SET = new Set(['A', 'E', 'I', 'O', 'U']);
export const RARE_SET = new Set(['Qu', 'QU', 'J', 'X', 'Z']);
export const AMBIGUOUS_ORIENTATION_LETTERS = new Set(CUBE_ORIENTATION.ambiguousLetters);
const FALLBACK_SIBLING_ALPHABET = Object.freeze(['E', 'A', 'R', 'T', 'S', 'O', 'I', 'N', 'L', 'D', 'C', 'H', 'P', 'M', 'U', 'G']);

function buildNeighbors(n) {
  const table = new Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const list = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < n && nc >= 0 && nc < n) {
            list.push(nr * n + nc);
          }
        }
      }
      table[r * n + c] = new Uint8Array(list);
    }
  }
  return Object.freeze(table);
}

const NEIGHBORS_BY_GRID = Object.freeze({
  4: buildNeighbors(4),
  5: buildNeighbors(5),
});

export function getNeighbors(gridSize) {
  const table = NEIGHBORS_BY_GRID[gridSize];
  if (!table) throw new Error(`Unsupported gridSize: ${gridSize}`);
  return table;
}

export function normalizeRotation(rotation = 0) {
  const r = Math.trunc(Number(rotation) || 0);
  return ((r % 4) + 4) % 4;
}

export function chebyshevDistance(idxA, idxB, gridSize) {
  const rA = Math.floor(idxA / gridSize);
  const cA = idxA % gridSize;
  const rB = Math.floor(idxB / gridSize);
  const cB = idxB % gridSize;
  return Math.max(Math.abs(rA - rB), Math.abs(cA - cB));
}

export function areAdjacent(idxA, idxB, gridSize) {
  if (idxA === idxB) return false;
  const max = gridSize * gridSize;
  if (idxA < 0 || idxA >= max || idxB < 0 || idxB >= max) return false;
  return chebyshevDistance(idxA, idxB, gridSize) === 1;
}

// 90-degree clockwise quarter-turn mapping between logical board coords and visual tray coords.
export function logicalToVisualCoords(r, c, gridSize, rotation = 0) {
  const rot = normalizeRotation(rotation);
  if (rot === 1) return { r: c, c: gridSize - 1 - r };
  if (rot === 2) return { r: gridSize - 1 - r, c: gridSize - 1 - c };
  if (rot === 3) return { r: gridSize - 1 - c, c: r };
  return { r, c };
}

export function visualToLogicalCoords(vr, vc, gridSize, rotation = 0) {
  const rot = normalizeRotation(rotation);
  if (rot === 1) return { r: gridSize - 1 - vc, c: vr };
  if (rot === 2) return { r: gridSize - 1 - vr, c: gridSize - 1 - vc };
  if (rot === 3) return { r: vc, c: gridSize - 1 - vr };
  return { r: vr, c: vc };
}

export function logicalToVisualIndex(idx, gridSize, rotation = 0) {
  const r = Math.floor(idx / gridSize);
  const c = idx % gridSize;
  const v = logicalToVisualCoords(r, c, gridSize, rotation);
  return v.r * gridSize + v.c;
}

export function visualToLogicalIndex(vIdx, gridSize, rotation = 0) {
  const vr = Math.floor(vIdx / gridSize);
  const vc = vIdx % gridSize;
  const l = visualToLogicalCoords(vr, vc, gridSize, rotation);
  return l.r * gridSize + l.c;
}

export function normalizeFace(raw) {
  if (typeof raw !== 'string') return '';
  const t = raw.trim();
  if (t === 'Qu' || t === 'QU' || t === 'qu' || t === 'qU') return 'Qu';
  return t.toUpperCase();
}

// Canonical rotation-invariant layout hash (0/90/180/270 deg) + sorted letter-multiset hash
// used by main.js to ensure unseeded rounds never repeat a layout or identical letter set.
export function computeBoardFingerprints(faces, gridSize) {
  const n = gridSize === 5 ? 5 : (Array.isArray(faces) && faces.length === 25 ? 5 : 4);
  const expected = n * n;
  if (!Array.isArray(faces) || faces.length !== expected) {
    return { layoutHash: 0, letterSetHash: 0, canonicalLayout: '', letterSetKey: '' };
  }
  const norm = faces.map(normalizeFace);
  let canonicalLayout = null;
  for (let rot = 0; rot < 4; rot++) {
    const rotated = new Array(expected);
    for (let vIdx = 0; vIdx < expected; vIdx++) {
      rotated[vIdx] = norm[visualToLogicalIndex(vIdx, n, rot)];
    }
    const key = `${n}:${rotated.join(',')}`;
    if (canonicalLayout === null || key < canonicalLayout) {
      canonicalLayout = key;
    }
  }
  const letterSetKey = `${n}:${[...norm].sort().join(',')}`;
  return {
    layoutHash: fnv1a32(canonicalLayout),
    letterSetHash: fnv1a32(letterSetKey),
    canonicalLayout,
    letterSetKey,
  };
}

// ── Difficulty-Linked Cube Letter Orientation Helpers (OD-W4-03, Reopened CD-WF1-11, W6-S3-07) ──
export function normalizeOrientationAngle(angleDeg = 0) {
  const step = Math.round((Number(angleDeg) || 0) / 90);
  return (((step % 4) + 4) % 4) * 90;
}

export function isValidCubeOrientations(arr, gridSize = 4) {
  const cfg = GRID_CONFIGS[gridSize];
  if (!cfg || !Array.isArray(arr) || arr.length !== cfg.cubes) return false;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v % 90 !== 0) return false;
  }
  return true;
}

export function normalizeCubeOrientations(arr, gridSize = 4) {
  if (!isValidCubeOrientations(arr, gridSize)) return null;
  return arr.map((v) => (((v % 360) + 360) % 360));
}

export function isAmbiguousOrientationLetter(face) {
  return AMBIGUOUS_ORIENTATION_LETTERS.has(normalizeFace(face));
}

export function needsOrientationUnderline(face, resolvedMode = 'random') {
  return resolvedMode === 'random' && isAmbiguousOrientationLetter(face);
}

// Resolves settings.cubeOrientation ('auto'|'aligned'|'random') for a given round context:
//   'aligned' -> 'aligned'
//   'random'  -> 'random'
//   'auto'    -> Relaxed & Tier 1 Easy Rival (Boone) => 'aligned';
//                Solo Timed (4x4 & 5x5), Daily Dig, & Tiers 2-4 Rivals => 'random'.
export function resolveCubeOrientationMode(setting = CUBE_ORIENTATION.defaultMode, ctx = {}) {
  if (setting === 'aligned') return 'aligned';
  if (setting === 'random') return 'random';
  const mode = typeof ctx?.mode === 'string' ? ctx.mode.toLowerCase() : 'solo';
  const rivalId = typeof ctx?.rivalId === 'string' ? ctx.rivalId.toLowerCase() : null;
  if (CUBE_ORIENTATION.autoAlignedModes.includes(mode)) return 'aligned';
  if (
    (mode === 'rival' || mode === 'rivals') &&
    (CUBE_ORIENTATION.autoAlignedRivals.includes(rivalId) || RIVALS[rivalId]?.tier === 1)
  ) {
    return 'aligned';
  }
  return 'random';
}

// Deterministic per-cube shuffle orientation (0|90|180|270 deg) seeded from boardSeed on an
// independent derived stream so existing rollRng/veinRng trays stay bit-for-bit identical.
export function generateCubeOrientations(baseSeed, gridSize, nonce = 0) {
  const cfg = GRID_CONFIGS[gridSize] || GRID_CONFIGS[4];
  const rng = createRng(deriveSeed(normalizeSeed(baseSeed), 'orient', cfg.size, nonce));
  const angles = CUBE_ORIENTATION.anglesDeg;
  const out = new Array(cfg.cubes);
  for (let i = 0; i < cfg.cubes; i++) {
    out[i] = angles[rng.randInt(angles.length)];
  }
  return out;
}

// W6-S3-07: Recover damaged legacy cubeOrientations arrays from matching generated faces and seed
// across generateBoard's nonce range where unambiguous. Documented safe fallback when unmatchable
// or ambiguous: all upright (0 deg) so no synthetic random face rotations are invented while saved
// quarter turn, faces, paths, and user preferences stay intact.
export function recoverCubeOrientationsFromSeed({
  faces,
  gridSize = 4,
  seed,
  cubeSets,
  maxNonces = SCORING.maxNonceAttempts,
} = {}) {
  const cfg = GRID_CONFIGS[gridSize];
  const count = cfg ? cfg.cubes : 16;
  const fallback = new Array(count).fill(0);
  if (!cfg || !Array.isArray(faces) || faces.length !== count || !cubeSets || seed === undefined || seed === null) {
    return { recovered: false, nonce: null, cubeOrientations: fallback, cubeFaces: null, reason: 'invalid_inputs' };
  }
  const target = faces.map(normalizeFace);
  const baseSeed = normalizeSeed(seed);
  const limit = Math.max(1, Math.min(SCORING.maxNonceAttempts, Math.floor(Number(maxNonces) || SCORING.maxNonceAttempts)));
  let matchedNonce = null;
  let matchedCubeFaces = null;
  let matchCount = 0;
  for (let nonce = 0; nonce < limit; nonce++) {
    const rollRng = createRng(deriveSeed(baseSeed, 'roll', gridSize, nonce));
    const rolled = rollRawCubes(gridSize, cubeSets, rollRng);
    let same = rolled.faces.length === count;
    for (let i = 0; same && i < count; i++) {
      if (rolled.faces[i] !== target[i]) same = false;
    }
    if (same) {
      matchCount += 1;
      if (matchCount === 1) {
        matchedNonce = nonce;
        matchedCubeFaces = rolled.cubeFaces;
      } else {
        return { recovered: false, nonce: null, cubeOrientations: fallback, cubeFaces: null, reason: 'ambiguous_seed_match' };
      }
    }
  }
  if (matchCount === 1 && matchedNonce !== null) {
    return {
      recovered: true,
      nonce: matchedNonce,
      cubeOrientations: generateCubeOrientations(baseSeed, gridSize, matchedNonce),
      cubeFaces: matchedCubeFaces,
      reason: 'matched_seed_faces',
    };
  }
  return { recovered: false, nonce: null, cubeOrientations: fallback, cubeFaces: null, reason: 'no_seed_match' };
}

// Returns effective clockwise orientation angle (0|90|180|270 deg) for logical cube `logicalIdx`:
//   - 'aligned' stays upright (0 deg) regardless of tray rotation.
//   - 'random' adds trayRotSteps * 90 deg to the cube's seeded orientation so rotating the physical
//     tray rotates letters with the board just like real life.
export function effectiveCubeAngle(logicalIdx, trayRotSteps = 0, mode = 'aligned', cubeOrientations = null) {
  if (mode === 'aligned') return 0;
  let baseAngle = 0;
  if (Array.isArray(cubeOrientations)) {
    baseAngle = cubeOrientations[logicalIdx] ?? 0;
  } else if (cubeOrientations && Array.isArray(cubeOrientations.cubeOrientations)) {
    baseAngle = cubeOrientations.cubeOrientations[logicalIdx] ?? 0;
  } else if (typeof cubeOrientations === 'number' && Number.isFinite(cubeOrientations)) {
    baseAngle = cubeOrientations;
  }
  const rotSteps = normalizeRotation(trayRotSteps);
  return normalizeOrientationAngle(normalizeOrientationAngle(baseAngle) + rotSteps * 90);
}

// W3-P-N03: Continuous clockwise print angle in radians combining seeded orientation,
// settled tray quarter, and signed continuous in-turn thetaRad (0 rad in Aligned).
export function continuousCubeAngleRad(logicalIdx, trayRotSteps = 0, thetaRad = 0, mode = 'aligned', cubeOrientations = null) {
  if (mode === 'aligned') return 0;
  const settledDeg = effectiveCubeAngle(logicalIdx, trayRotSteps, mode, cubeOrientations);
  return (settledDeg * Math.PI) / 180 + (Number.isFinite(thetaRad) ? thetaRad : 0);
}

export function getEffectiveCubeAngles(boardOrOrientations, trayRotSteps = 0, mode = 'aligned') {
  const arr = Array.isArray(boardOrOrientations)
    ? boardOrOrientations
    : Array.isArray(boardOrOrientations?.cubeOrientations)
      ? boardOrOrientations.cubeOrientations
      : [];
  const out = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    out[i] = effectiveCubeAngle(i, trayRotSteps, mode, arr);
  }
  return out;
}

function buildRolledSixFaces(rawFaces, rolledIdx) {
  const norm = new Array(rawFaces.length);
  for (let i = 0; i < rawFaces.length; i++) norm[i] = normalizeFace(rawFaces[i]);
  const top = norm[rolledIdx] ?? norm[0] ?? 'E';
  const out = [top];
  for (let i = 0; i < norm.length; i++) {
    if (i !== rolledIdx) out.push(norm[i]);
  }
  while (out.length < 6) out.push(top);
  return out.slice(0, 6);
}

function buildFallbackCubeFaces(faces, baseSeed, gridSize) {
  const rng = createRng(deriveSeed(normalizeSeed(baseSeed), 'forcedCubeFaces', gridSize));
  const out = new Array(faces.length);
  for (let i = 0; i < faces.length; i++) {
    const top = normalizeFace(faces[i]);
    const six = [top];
    for (let k = 1; k < 6; k++) {
      six.push(FALLBACK_SIBLING_ALPHABET[rng.randInt(FALLBACK_SIBLING_ALPHABET.length)]);
    }
    out[i] = six;
  }
  return out;
}

export function isValidPath(path, gridSize) {
  if (!Array.isArray(path) || path.length === 0) return false;
  const max = gridSize * gridSize;
  let seenMask = 0;
  for (let i = 0; i < path.length; i++) {
    const idx = path[i];
    if (!Number.isInteger(idx) || idx < 0 || idx >= max) return false;
    const bit = 1 << idx;
    if ((seenMask & bit) !== 0) return false;
    seenMask |= bit;
    if (i > 0 && !areAdjacent(path[i - 1], idx, gridSize)) return false;
  }
  return true;
}

export function pathToWord(faces, path) {
  if (!Array.isArray(faces) || !Array.isArray(path)) return '';
  let out = '';
  for (let i = 0; i < path.length; i++) {
    out += expandCubeFace(faces[path[i]]);
  }
  return out;
}

export function expandedPathLength(faces, path) {
  if (!Array.isArray(faces) || !Array.isArray(path)) return 0;
  const picked = new Array(path.length);
  for (let i = 0; i < path.length; i++) picked[i] = faces[path[i]];
  return expandedLetterLength(picked);
}

export function countVeinHits(path, veinIndices) {
  if (!Array.isArray(path) || !Array.isArray(veinIndices) || veinIndices.length === 0) return 0;
  let veinMask = 0;
  for (let i = 0; i < veinIndices.length; i++) {
    const v = veinIndices[i];
    if (Number.isInteger(v) && v >= 0 && v < 31) veinMask |= 1 << v;
  }
  if (!veinMask) return 0;
  let hits = 0;
  let seen = 0;
  for (let i = 0; i < path.length; i++) {
    const idx = path[i];
    const bit = 1 << idx;
    if ((veinMask & bit) !== 0 && (seen & bit) === 0) {
      seen |= bit;
      hits++;
    }
  }
  return hits;
}

export function hasValidVeinSpacing(veinIndices, gridSize) {
  if (!Array.isArray(veinIndices)) return false;
  const cfg = GRID_CONFIGS[gridSize];
  const minDist = cfg ? cfg.veinChebyshevMin : 2;
  for (let i = 0; i < veinIndices.length; i++) {
    const a = veinIndices[i];
    if (!Number.isInteger(a) || a < 0 || a >= gridSize * gridSize) return false;
    for (let j = i + 1; j < veinIndices.length; j++) {
      const b = veinIndices[j];
      if (chebyshevDistance(a, b, gridSize) < minDist) return false;
    }
  }
  return true;
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function getEffectiveMultiplier(veinHits, isClassic) {
  if (isClassic) return SCORING.veinMultipliers.pureClassic;
  if (veinHits >= 2) return SCORING.veinMultipliers.bridge;
  if (veinHits === 1) return SCORING.veinMultipliers.single;
  return SCORING.veinMultipliers.none;
}

function isVisualPathBetter(candBuf, candLen, candMult, bestPath, bestMult, gridSize, rot) {
  if (candMult !== bestMult) return candMult > bestMult;
  const minLen = candLen < bestPath.length ? candLen : bestPath.length;
  for (let i = 0; i < minLen; i++) {
    const vA = logicalToVisualIndex(candBuf[i], gridSize, rot);
    const vB = logicalToVisualIndex(bestPath[i], gridSize, rot);
    if (vA !== vB) return vA < vB;
  }
  return candLen < bestPath.length;
}

// Synchronous <1.5ms DAWG DFS board solver.
export function solveBoard(faces, dict, opts = {}) {
  const gridSize = opts.gridSize || (faces.length === 25 ? 5 : 4);
  const cfg = GRID_CONFIGS[gridSize];
  if (!cfg || faces.length !== cfg.cubes) {
    throw new Error(`Invalid board faces length ${faces.length} for gridSize ${gridSize}`);
  }
  const minLen = opts.minLen ?? cfg.minLen;
  const veinIndices = Array.isArray(opts.veinIndices) ? opts.veinIndices : [];
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const isClassic = ruleset === 'classic';
  const rot = normalizeRotation(opts.rotation || 0);
  const trackBridgeMasks = Boolean(opts.trackBridgeMasks);

  const cellCount = cfg.cubes;
  const adj = getNeighbors(gridSize);
  const faceCodes = new Int8Array(cellCount);
  const faceStrs = new Array(cellCount);
  const isVein = new Uint8Array(cellCount);

  for (let i = 0; i < cellCount; i++) {
    const f = normalizeFace(faces[i]);
    if (f === 'Qu') {
      faceCodes[i] = -1;
      faceStrs[i] = 'QU';
    } else {
      const cc = f.charCodeAt(0) - 65;
      faceCodes[i] = cc >= 0 && cc <= 25 ? cc : -2;
      faceStrs[i] = f;
    }
  }
  for (let i = 0; i < veinIndices.length; i++) {
    const v = veinIndices[i];
    if (Number.isInteger(v) && v >= 0 && v < cellCount) isVein[v] = 1;
  }

  const E = dict.edges;
  const root = dict.root;
  const words = new Map();
  const pathBuf = new Uint8Array(cellCount);
  const t0 = nowMs();

  function findEdge(node, letter) {
    if (!node) return -1;
    for (let i = node; ; i++) {
      const e = E[i];
      const l = e & 31;
      if (l === letter) return i;
      if (l > letter || (e & LAST) !== 0) return -1;
    }
  }

  function dfs(idx, node, prefix, depth, mask, veinHits) {
    const code = faceCodes[idx];
    let edge = -1;
    if (code >= 0) {
      edge = findEdge(node, code);
    } else if (code === -1) {
      const eQ = findEdge(node, 16); // Q
      if (eQ < 0) return;
      const nU = E[eQ] >>> CHILD_SHIFT;
      if (!nU) return;
      edge = findEdge(nU, 20); // U
    }
    if (edge < 0) return;

    const ev = E[edge];
    const nextWord = prefix + faceStrs[idx];
    const nextMask = mask | (1 << idx);
    const nextVeinHits = veinHits + isVein[idx];
    pathBuf[depth] = idx;

    if ((ev & EOW) !== 0 && nextWord.length >= minLen && !BLOCKED.has(nextWord)) {
      const effMult = getEffectiveMultiplier(nextVeinHits, isClassic);
      let entry = words.get(nextWord);
      if (!entry) {
        const scowlCode = (ev >>> SCOWL_SHIFT) & SCOWL_MASK;
        const scowlTier = SCOWL_CODE_TO_TIER[scowlCode] || 0;
        const isCommon = scowlCode >= 1 && scowlCode <= 3;
        const bestPath = new Array(depth + 1);
        for (let k = 0; k <= depth; k++) bestPath[k] = pathBuf[k];
        entry = {
          word: nextWord,
          length: nextWord.length,
          scowlCode,
          scowlTier,
          isCommon,
          maxVeinHits: nextVeinHits,
          bestMult: effMult,
          bestPath,
          unionMask: nextMask,
          bridgeMasks: trackBridgeMasks && isCommon && nextWord.length >= 5 ? [nextMask] : null,
        };
        words.set(nextWord, entry);
      } else {
        entry.unionMask |= nextMask;
        if (nextVeinHits > entry.maxVeinHits) entry.maxVeinHits = nextVeinHits;
        if (entry.bridgeMasks && entry.bridgeMasks.indexOf(nextMask) < 0) {
          entry.bridgeMasks.push(nextMask);
        }
        if (isVisualPathBetter(pathBuf, depth + 1, effMult, entry.bestPath, entry.bestMult, gridSize, rot)) {
          const nextBest = new Array(depth + 1);
          for (let k = 0; k <= depth; k++) nextBest[k] = pathBuf[k];
          entry.bestPath = nextBest;
          entry.bestMult = effMult;
        }
      }
    }

    const child = ev >>> CHILD_SHIFT;
    if (!child) return;

    const nbrs = adj[idx];
    for (let i = 0; i < nbrs.length; i++) {
      const nb = nbrs[i];
      if ((nextMask & (1 << nb)) === 0) {
        dfs(nb, child, nextWord, depth + 1, nextMask, nextVeinHits);
      }
    }
  }

  if (root) {
    for (let idx = 0; idx < cellCount; idx++) {
      dfs(idx, root, '', 0, 0, 0);
    }
  }

  const cubeWordCounts = new Uint16Array(cellCount);
  let commonCount = 0;
  let words6PlusCount = 0;
  let words7PlusCount = 0;

  for (const entry of words.values()) {
    if (entry.isCommon) commonCount++;
    if (entry.length >= 6) words6PlusCount++;
    if (entry.length >= 7) words7PlusCount++;
    let m = entry.unionMask;
    while (m) {
      const lsb = m & -m;
      const bitIdx = 31 - Math.clz32(lsb);
      cubeWordCounts[bitIdx]++;
      m ^= lsb;
    }
  }

  const solveMs = +(nowMs() - t0).toFixed(3);
  return {
    gridSize,
    minLen,
    faces: faces.map(normalizeFace),
    veinIndices: [...veinIndices],
    ruleset,
    rotation: rot,
    words,
    wordCount: words.size,
    commonCount,
    words6PlusCount,
    words7PlusCount,
    cubeWordCounts,
    solveMs,
  };
}

// Deterministic optimal path finder & Tab-cycle disambiguator (ERR-08):
// Ranks all legal 8-way paths matching a word/prefix by 3x > 2x > 1x (1x in Pure Classic),
// then lowest VISUAL rotated row-major start index, then visual lexicographical path order.
export function findWordPaths(faces, wordOrPrefix, opts = {}) {
  const target = normalizeWord(wordOrPrefix);
  if (!target) return [];
  const gridSize = opts.gridSize || (faces.length === 25 ? 5 : 4);
  const cellCount = gridSize * gridSize;
  const veinIndices = Array.isArray(opts.veinIndices) ? opts.veinIndices : [];
  const isClassic = opts.ruleset === 'classic';
  const rot = normalizeRotation(opts.rotation || 0);
  const allowTrailingQ = Boolean(opts.allowTrailingQ);
  const maxPaths = opts.maxPaths ?? 128;
  const reqBit = Number.isInteger(opts.mustInclude) && opts.mustInclude >= 0 ? 1 << opts.mustInclude : 0;
  const adj = getNeighbors(gridSize);

  const normFaces = faces.map(normalizeFace);
  const results = [];
  const pathBuf = new Uint8Array(cellCount);

  function matchStep(idx, pos) {
    const f = normFaces[idx];
    if (f === 'Qu') {
      if (target[pos] === 'Q' && target[pos + 1] === 'U') return 2;
      if (allowTrailingQ && pos === target.length - 1 && target[pos] === 'Q') return 1;
      return 0;
    }
    return f.length === 1 && target[pos] === f ? 1 : 0;
  }

  function dfs(idx, pos, depth, mask) {
    if (results.length >= maxPaths) return;
    const step = matchStep(idx, pos);
    if (!step) return;
    const nextPos = pos + step;
    const nextMask = mask | (1 << idx);
    pathBuf[depth] = idx;

    if (nextPos === target.length) {
      if (reqBit && (nextMask & reqBit) === 0) return;
      const path = new Array(depth + 1);
      for (let k = 0; k <= depth; k++) path[k] = pathBuf[k];
      const veinHits = countVeinHits(path, veinIndices);
      const veinMultiplier = getEffectiveMultiplier(veinHits, isClassic);
      const expandedWord = expandCubePath(path.map((ci) => normFaces[ci]));
      results.push({
        path,
        word: expandedWord,
        expandedLength: expandedWord.length,
        veinHits,
        veinMultiplier,
        visualStart: logicalToVisualIndex(path[0], gridSize, rot),
      });
      return;
    }

    const nbrs = adj[idx];
    for (let i = 0; i < nbrs.length; i++) {
      const nb = nbrs[i];
      if ((nextMask & (1 << nb)) === 0) {
        dfs(nb, nextPos, depth + 1, nextMask);
      }
    }
  }

  for (let idx = 0; idx < cellCount; idx++) {
    dfs(idx, 0, 0, 0);
  }

  results.sort((a, b) => {
    if (a.veinMultiplier !== b.veinMultiplier) return b.veinMultiplier - a.veinMultiplier;
    if (a.visualStart !== b.visualStart) return a.visualStart - b.visualStart;
    const minLen = a.path.length < b.path.length ? a.path.length : b.path.length;
    for (let i = 1; i < minLen; i++) {
      const va = logicalToVisualIndex(a.path[i], gridSize, rot);
      const vb = logicalToVisualIndex(b.path[i], gridSize, rot);
      if (va !== vb) return va - vb;
    }
    return a.path.length - b.path.length;
  });

  return results;
}

export function findBestPathForWord(faces, word, opts = {}) {
  const all = findWordPaths(faces, word, opts);
  return all.length ? all[0] : null;
}

// Select 2 non-adjacent (Chebyshev >= 2) Vein Cubes meeting per-cube participation & >= 2 5+L SCOWL-35 bridges.
export function selectVeinIndices(solved, gridSize, rng) {
  const cfg = GRID_CONFIGS[gridSize];
  const cellCount = cfg.cubes;
  const minDist = cfg.veinChebyshevMin;
  const minCubeWords = cfg.veinMinCubeWords;
  const minBridges = cfg.minBridges5Plus;
  const cubeCounts = solved.cubeWordCounts;

  const bridgeWordMasks = [];
  for (const entry of solved.words.values()) {
    if (entry.isCommon && entry.length >= 5 && entry.bridgeMasks && entry.bridgeMasks.length > 0) {
      bridgeWordMasks.push(entry.bridgeMasks);
    }
  }

  const strictPairs = [];
  const relaxedPairs = [];

  for (let a = 0; a < cellCount; a++) {
    const bitA = 1 << a;
    for (let b = a + 1; b < cellCount; b++) {
      if (chebyshevDistance(a, b, gridSize) < minDist) continue;
      const pairMask = bitA | (1 << b);
      let bridges = 0;
      for (let w = 0; w < bridgeWordMasks.length; w++) {
        const masks = bridgeWordMasks[w];
        for (let m = 0; m < masks.length; m++) {
          if ((masks[m] & pairMask) === pairMask) {
            bridges++;
            break;
          }
        }
      }
      const bothParticipate = cubeCounts[a] >= minCubeWords && cubeCounts[b] >= minCubeWords;
      if (bothParticipate && bridges >= minBridges) {
        strictPairs.push({ a, b, bridges, sumWords: cubeCounts[a] + cubeCounts[b] });
      } else if (bridges >= 1) {
        relaxedPairs.push({ a, b, bridges, bothParticipate, sumWords: cubeCounts[a] + cubeCounts[b] });
      }
    }
  }

  if (strictPairs.length > 0) {
    const chosen = rng ? rng.pick(strictPairs) : strictPairs[0];
    return {
      veinIndices: [chosen.a, chosen.b],
      bridges5Plus: chosen.bridges,
      strict: true,
      fallback: false,
    };
  }

  if (relaxedPairs.length > 0) {
    relaxedPairs.sort((x, y) => {
      if (x.bothParticipate !== y.bothParticipate) return x.bothParticipate ? -1 : 1;
      if (x.bridges !== y.bridges) return y.bridges - x.bridges;
      return y.sumWords - x.sumWords;
    });
    const chosen = relaxedPairs[0];
    return {
      veinIndices: [chosen.a, chosen.b],
      bridges5Plus: chosen.bridges,
      strict: false,
      fallback: true,
    };
  }

  // Graceful fallback to 1 high-connectivity Vein Cube when rare topology prevents any non-adjacent bridge pair (WF-1 §3).
  let bestIdx = -1;
  let bestCount = 0;
  for (let i = 0; i < cellCount; i++) {
    if (cubeCounts[i] > bestCount) {
      bestCount = cubeCounts[i];
      bestIdx = i;
    }
  }
  return {
    veinIndices: bestIdx >= 0 ? [bestIdx] : [],
    bridges5Plus: 0,
    strict: false,
    fallback: true,
  };
}

function extractCubeArray(cubeSets, gridSize) {
  if (Array.isArray(cubeSets)) return cubeSets;
  if (cubeSets && cubeSets.sets && cubeSets.sets[gridSize] && Array.isArray(cubeSets.sets[gridSize].cubes)) {
    return cubeSets.sets[gridSize].cubes;
  }
  if (cubeSets && cubeSets[gridSize] && Array.isArray(cubeSets[gridSize].cubes)) {
    return cubeSets[gridSize].cubes;
  }
  throw new Error(`Missing cube set for gridSize ${gridSize}`);
}

// Build a normalized Map<WORD, cardId> from data/specimens.json ({ cards }), card array, Map, or plain object.
export function buildSpecimenWordMap(specimensInput) {
  const out = new Map();
  if (!specimensInput) return out;
  if (specimensInput instanceof Map) {
    for (const [k, v] of specimensInput.entries()) {
      const w = normalizeWord(k);
      const cid = typeof v === 'string' ? v : v && typeof v === 'object' ? (v.cardId || v.id || '') : '';
      if (w && cid) out.set(w, cid);
    }
    return out;
  }
  const cards = Array.isArray(specimensInput)
    ? specimensInput
    : typeof specimensInput === 'object' && Array.isArray(specimensInput.cards)
      ? specimensInput.cards
      : null;
  if (cards) {
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (!card || typeof card !== 'object' || typeof card.id !== 'string' || !Array.isArray(card.words)) continue;
      for (let j = 0; j < card.words.length; j++) {
        const w = normalizeWord(card.words[j]);
        if (w) out.set(w, card.id);
      }
    }
    return out;
  }
  if (typeof specimensInput === 'object' && !(specimensInput instanceof Set)) {
    for (const [k, v] of Object.entries(specimensInput)) {
      const w = normalizeWord(k);
      const cid = typeof v === 'string' ? v : v && typeof v === 'object' ? (v.cardId || v.id || '') : '';
      if (w && cid) out.set(w, cid);
    }
  }
  return out;
}

// Extract a normalized Set<WORD> from any supported specimen collection format.
export function extractSpecimenWords(specimensInput) {
  const out = new Set();
  if (!specimensInput) return out;
  if (specimensInput instanceof Set) {
    for (const w of specimensInput) {
      const nw = normalizeWord(w);
      if (nw) out.add(nw);
    }
    return out;
  }
  if (specimensInput instanceof Map) {
    for (const k of specimensInput.keys()) {
      const nw = normalizeWord(k);
      if (nw) out.add(nw);
    }
    return out;
  }
  if (Array.isArray(specimensInput)) {
    for (let i = 0; i < specimensInput.length; i++) {
      const item = specimensInput[i];
      if (typeof item === 'string') {
        const nw = normalizeWord(item);
        if (nw) out.add(nw);
      } else if (item && typeof item === 'object' && Array.isArray(item.words)) {
        for (let j = 0; j < item.words.length; j++) {
          const nw = normalizeWord(item.words[j]);
          if (nw) out.add(nw);
        }
      }
    }
    return out;
  }
  if (typeof specimensInput === 'object') {
    if (Array.isArray(specimensInput.cards)) {
      return extractSpecimenWords(specimensInput.cards);
    }
    for (const k of Object.keys(specimensInput)) {
      const nw = normalizeWord(k);
      if (nw) out.add(nw);
    }
  }
  return out;
}

// WF-6 ERR-05 / CD-WF6-05 deterministic Specimen sampling gate:
// Strictly guarantees >= 1 Specimen on:
//   (1) Daily Dig (100%)
//   (2) Visit-1 Round 1 (completedRounds === 0, 100%)
//   (3) Solo/Relaxed anti-drought after >= 2 consecutive zero-Specimen completed rounds.
export function shouldRequireSpecimen(opts = {}) {
  if (!opts || typeof opts !== 'object') return false;
  const mode = typeof opts.mode === 'string' ? opts.mode.toLowerCase() : 'solo';
  if (opts.isDaily === true || mode === 'daily') return true;
  if (opts.isVisit1 === true) return true;
  if (Number.isInteger(opts.completedRounds) && opts.completedRounds === 0) return true;
  const droughtCount = Number(opts.consecutiveZeroSpecimenRounds) || 0;
  if (
    (mode === 'solo' || mode === 'relaxed') &&
    droughtCount >= SPECIMEN_CONFIG.antiDroughtZeroRoundsThreshold
  ) {
    return true;
  }
  return false;
}

function resolveSpecimenLookup(opts) {
  const src = opts.specimens ?? opts.specimenMap ?? opts.specimenWords;
  if (!src) return { wordSet: null, wordMap: null };
  if (src instanceof Set) {
    const wordSet = extractSpecimenWords(src);
    return { wordSet, wordMap: null };
  }
  if (Array.isArray(src) && src.every((x) => typeof x === 'string')) {
    const wordSet = extractSpecimenWords(src);
    return { wordSet, wordMap: null };
  }
  const wordMap = buildSpecimenWordMap(src);
  if (wordMap.size > 0) {
    return { wordSet: wordMap, wordMap };
  }
  const wordSet = extractSpecimenWords(src);
  return { wordSet: wordSet.size > 0 ? wordSet : null, wordMap: null };
}

function countSpecimenMatches(wordsMap, specimenLookup) {
  if (!specimenLookup || specimenLookup.size === 0) return 0;
  let hits = 0;
  for (const w of wordsMap.keys()) {
    if (specimenLookup.has(w)) hits++;
  }
  return hits;
}

export function findTraySpecimens(wordsMap, specimensInput) {
  const { wordSet, wordMap } =
    specimensInput && specimensInput.wordSet !== undefined
      ? specimensInput
      : resolveSpecimenLookup({ specimens: specimensInput });
  if (!wordSet || wordSet.size === 0 || !wordsMap) {
    return { specimenHits: 0, specimenWordsFound: [], specimenCardIds: [] };
  }
  const foundWords = [];
  const cardIds = new Set();
  const iter = wordsMap instanceof Map ? wordsMap.keys() : wordsMap;
  for (const w of iter) {
    if (wordSet.has(w)) {
      foundWords.push(w);
      if (wordMap) {
        const cid = wordMap.get(w);
        if (cid) cardIds.add(cid);
      }
    }
  }
  foundWords.sort();
  return {
    specimenHits: foundWords.length,
    specimenWordsFound: foundWords,
    specimenCardIds: Array.from(cardIds).sort(),
  };
}

export function rollRawCubes(gridSize, cubeSets, rng) {
  const cubes = extractCubeArray(cubeSets, gridSize);
  const n = cubes.length;
  const order = new Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  rng.shuffle(order);
  const faces = new Array(n);
  const cubeFaces = new Array(n);
  const cubeIds = new Array(n);
  for (let i = 0; i < n; i++) {
    const cube = cubes[order[i]];
    const fArr = cube.faces;
    const faceIdx = rng.randInt(fArr.length);
    faces[i] = normalizeFace(fArr[faceIdx]);
    cubeFaces[i] = buildRolledSixFaces(fArr, faceIdx);
    cubeIds[i] = cube.id ?? order[i];
  }
  return { faces, cubeFaces, cubeIds };
}

export function rollRawFaces(gridSize, cubeSets, rng) {
  return rollRawCubes(gridSize, cubeSets, rng).faces;
}

export function countTrayFaceStats(faces) {
  let vowelCount = 0;
  let rareCount = 0;
  for (let i = 0; i < faces.length; i++) {
    const f = normalizeFace(faces[i]);
    if (VOWEL_SET.has(f)) vowelCount++;
    if (RARE_SET.has(f)) rareCount++;
  }
  return { vowelCount, rareCount };
}

export function generateBoard(dict, cubeSets, opts = {}) {
  const gridSize = opts.gridSize === 5 ? 5 : 4;
  const cfg = GRID_CONFIGS[gridSize];
  const gates = cfg.gates;
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const rotation = normalizeRotation(opts.rotation || 0);
  const rawSeed = opts.seed ?? 1;
  const baseSeed = normalizeSeed(rawSeed);
  const maxNonces = Math.max(1, Math.min(SCORING.maxNonceAttempts, opts.maxNonces ?? SCORING.maxNonceAttempts));
  const specimenLookup = resolveSpecimenLookup(opts);
  const hasSpecimens = Boolean(specimenLookup.wordSet && specimenLookup.wordSet.size > 0);
  const wantsSpecimen =
    typeof opts.requireSpecimen === 'boolean' ? opts.requireSpecimen : shouldRequireSpecimen(opts);
  const requireSpecimen = Boolean(wantsSpecimen && hasSpecimens);

  let bestFallback = null;

  for (let nonce = 0; nonce < maxNonces; nonce++) {
    const rollRng = createRng(deriveSeed(baseSeed, 'roll', gridSize, nonce));
    const rolled = rollRawCubes(gridSize, cubeSets, rollRng);
    const faces = rolled.faces;
    const { vowelCount, rareCount } = countTrayFaceStats(faces);
    const vowelOk = vowelCount >= gates.minVowels && vowelCount <= gates.maxVowels;
    const rareOk = rareCount <= gates.maxRare;

    if ((!vowelOk || !rareOk) && (bestFallback !== null || nonce < maxNonces - 1)) {
      continue;
    }

    const rawSolve = solveBoard(faces, dict, { gridSize, trackBridgeMasks: true });
    const enableOk = rawSolve.wordCount >= gates.minEnableWords;
    const commonOk = rawSolve.commonCount >= gates.minScowl35Words;
    const w6Ok = rawSolve.words6PlusCount >= gates.minWords6Plus;
    const w7Ok = !gates.minWords7Plus || rawSolve.words7PlusCount >= gates.minWords7Plus;
    const specimenHits = countSpecimenMatches(rawSolve.words, specimenLookup.wordSet);
    const specimenOk = !requireSpecimen || specimenHits >= 1;

    const veinRng = createRng(deriveSeed(baseSeed, 'vein', gridSize, nonce));
    const veinRes = selectVeinIndices(rawSolve, gridSize, veinRng);
    const veinOk = veinRes.strict;

    const allPassed = vowelOk && rareOk && enableOk && commonOk && w6Ok && w7Ok && specimenOk && veinOk;
    if (allPassed) {
      const solved = solveBoard(faces, dict, {
        gridSize,
        veinIndices: veinRes.veinIndices,
        ruleset,
        rotation,
      });
      const traySpec = findTraySpecimens(solved.words, specimenLookup);
      const cubeOrientations = generateCubeOrientations(baseSeed, gridSize, nonce);
      return {
        gridSize,
        minLen: cfg.minLen,
        seed: rawSeed,
        baseSeed,
        nonce,
        rerolls: nonce,
        passedAllGates: true,
        faces,
        cubeFaces: rolled.cubeFaces,
        cubeOrientations,
        orientationUnderlines: faces.map((f) => isAmbiguousOrientationLetter(f)),
        veinIndices: veinRes.veinIndices,
        bridges5Plus: veinRes.bridges5Plus,
        vowelCount,
        rareCount,
        specimenRequired: requireSpecimen,
        specimenHits: traySpec.specimenHits,
        specimenWordsFound: traySpec.specimenWordsFound,
        specimenCardIds: traySpec.specimenCardIds,
        ruleset,
        rotation,
        solved,
      };
    }

    const score =
      (specimenOk ? 10000 : 0) +
      (veinOk ? 5000 : veinRes.veinIndices.length === 2 ? 2500 : 0) +
      (vowelOk ? 1000 : 0) +
      (rareOk ? 1000 : 0) +
      (enableOk ? 400 : 0) +
      (commonOk ? 400 : 0) +
      (w6Ok ? 200 : 0) +
      (w7Ok ? 200 : 0) +
      rawSolve.commonCount;

    if (!bestFallback || score > bestFallback.score) {
      bestFallback = {
        score,
        nonce,
        faces,
        cubeFaces: rolled.cubeFaces,
        veinRes,
        vowelCount,
        rareCount,
        specimenHits,
      };
    }
  }

  const fb = bestFallback;
  const solved = solveBoard(fb.faces, dict, {
    gridSize,
    veinIndices: fb.veinRes.veinIndices,
    ruleset,
    rotation,
  });
  const traySpec = findTraySpecimens(solved.words, specimenLookup);
  const cubeOrientations = generateCubeOrientations(baseSeed, gridSize, fb.nonce);
  return {
    gridSize,
    minLen: cfg.minLen,
    seed: rawSeed,
    baseSeed,
    nonce: fb.nonce,
    rerolls: maxNonces,
    passedAllGates: false,
    faces: fb.faces,
    cubeFaces: fb.cubeFaces,
    cubeOrientations,
    orientationUnderlines: fb.faces.map((f) => isAmbiguousOrientationLetter(f)),
    veinIndices: fb.veinRes.veinIndices,
    bridges5Plus: fb.veinRes.bridges5Plus,
    vowelCount: fb.vowelCount,
    rareCount: fb.rareCount,
    specimenRequired: requireSpecimen,
    specimenHits: traySpec.specimenHits,
    specimenWordsFound: traySpec.specimenWordsFound,
    specimenCardIds: traySpec.specimenCardIds,
    ruleset,
    rotation,
    solved,
  };
}

export function generateDailyBoard(dict, cubeSets, dateOrMs = Date.now(), opts = {}) {
  const daily = getDailySeed(dateOrMs);
  const specimenLookup = resolveSpecimenLookup(opts);
  const hasSpecimens = Boolean(specimenLookup.wordSet && specimenLookup.wordSet.size > 0);
  const board = generateBoard(dict, cubeSets, {
    ...opts,
    mode: 'daily',
    isDaily: true,
    gridSize: DAILY_DIG_CONFIG.gridSize,
    seed: daily.seedString,
    requireSpecimen: opts.requireSpecimen ?? hasSpecimens,
  });
  return {
    ...board,
    dailyDate: daily.dateStr,
    dailySeedString: daily.seedString,
    dailySeedInt: daily.seedInt,
  };
}

export function createBoardFromFaces(rawFaces, dict, opts = {}) {
  const faces = rawFaces.map(normalizeFace);
  const gridSize = opts.gridSize || (faces.length === 25 ? 5 : 4);
  const cfg = GRID_CONFIGS[gridSize];
  if (!cfg || faces.length !== cfg.cubes) {
    throw new Error(`Invalid forced board length ${faces.length} for gridSize ${gridSize}`);
  }
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const rotation = normalizeRotation(opts.rotation || 0);
  const baseSeed = normalizeSeed(opts.seed ?? 1);
  const specimenLookup = resolveSpecimenLookup(opts);

  let veinIndices;
  let bridges5Plus = 0;
  if (Array.isArray(opts.veinIndices)) {
    veinIndices = [...opts.veinIndices];
    if (!opts.allowAdjacentVeins && !hasValidVeinSpacing(veinIndices, gridSize)) {
      throw new Error(`Vein indices [${veinIndices.join(', ')}] violate Chebyshev >= ${cfg.veinChebyshevMin} spacing`);
    }
  } else {
    const preSolve = solveBoard(faces, dict, { gridSize, trackBridgeMasks: true });
    const veinRes = selectVeinIndices(preSolve, gridSize, createRng(deriveSeed(baseSeed, 'vein', gridSize)));
    veinIndices = veinRes.veinIndices;
    bridges5Plus = veinRes.bridges5Plus;
  }

  const solved = solveBoard(faces, dict, { gridSize, veinIndices, ruleset, rotation });
  const { vowelCount, rareCount } = countTrayFaceStats(faces);
  const traySpec = findTraySpecimens(solved.words, specimenLookup);
  const cubeOrientations =
    Array.isArray(opts.cubeOrientations) && opts.cubeOrientations.length === cfg.cubes
      ? opts.cubeOrientations.map(normalizeOrientationAngle)
      : generateCubeOrientations(baseSeed, gridSize, 0);
  const cubeFaces =
    Array.isArray(opts.cubeFaces) &&
    opts.cubeFaces.length === cfg.cubes &&
    opts.cubeFaces.every((arr) => Array.isArray(arr) && arr.length === 6)
      ? opts.cubeFaces.map((arr) => arr.map(normalizeFace))
      : buildFallbackCubeFaces(faces, baseSeed, gridSize);

  return {
    gridSize,
    minLen: cfg.minLen,
    seed: opts.seed ?? 'forced',
    baseSeed,
    nonce: 0,
    rerolls: 0,
    passedAllGates: true,
    faces,
    cubeFaces,
    cubeOrientations,
    orientationUnderlines: faces.map((f) => isAmbiguousOrientationLetter(f)),
    veinIndices,
    bridges5Plus,
    vowelCount,
    rareCount,
    specimenRequired: false,
    specimenHits: traySpec.specimenHits,
    specimenWordsFound: traySpec.specimenWordsFound,
    specimenCardIds: traySpec.specimenCardIds,
    ruleset,
    rotation,
    solved,
  };
}

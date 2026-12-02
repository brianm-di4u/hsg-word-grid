// 3..25L 3-bit Multi-Tier SCOWL DAWG Dictionary for Quartz Scramble (hsg-word-grid).
// Authoritative spec: WF-3 §5B.7, CD-WF1-05, CD-WF3-09, OQ-WF6-06, src/js/config.js (DICT_CONFIG).
//
// Packed wire format (data/dict.b64.txt, built by tools/build-dict.mjs):
//   Raw-deflated (RFC 1951) base64 stream containing two sections separated by a 0x00 byte:
//     1. Front-coded sorted uppercase words (3..25 letters, A-Z):
//        Each word starts with a 1-byte shared prefix length marker (32 + p, where p in 0..25),
//        followed by its new uppercase ASCII suffix bytes (65..90).
//     2. A 0x00 separator byte followed by one 3-bit SCOWL tier code byte (0..5) per word:
//        0 = raw ENABLE, 1 = SCOWL-10, 2 = SCOWL-20, 3 = SCOWL-35, 4 = SCOWL-40, 5 = SCOWL-50.
//
// Runtime DAWG Uint32 edge layout (100% minimal DAWG built in a single pass):
//   bits 0..4   letter index 0..25 (A-Z)
//   bit  5      EOW (a legal word ends at this edge)
//   bit  6      LAST (last edge of its node)
//   bits 7..9   3-bit SCOWL tier code (0..5; non-zero only on EOW edges)
//   bits 10..31 child node's first edge index (childOf = e >>> 10; 22-bit = 4,194,304 edge capacity)
// edges[0] stores the root node's first edge index (0 when empty).
//
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let, no static node: imports).

import { DICT_CONFIG } from './config.js';

export const EOW = 1 << 5;
export const LAST = 1 << 6;
export const SCOWL_SHIFT = DICT_CONFIG.scowlTierShift; // 7
export const SCOWL_MASK = DICT_CONFIG.scowlTierMask; // 0x7
export const CHILD_SHIFT = DICT_CONFIG.childBitShift; // 10
export const MIN_WORD_LEN = DICT_CONFIG.minWordLength; // 3
export const MAX_WORD_LEN = DICT_CONFIG.maxWordLength; // 25

export const SCOWL_CODE_TO_TIER = Object.freeze([0, 10, 20, 35, 40, 50]);
export const SCOWL_TIER_TO_CODE = Object.freeze({
  0: 0,
  10: 1,
  20: 2,
  35: 3,
  40: 4,
  50: 5,
});

// Defensive runtime guard mirroring the wave-1 additions in data/blocklist.txt.
// tools/build-dict.mjs strips the entire data/blocklist.txt at build time; this set stays as defense-in-depth.
export const BLOCKED = new Set([
  'RETARD', 'RETARDS', 'RETARDED', 'RETARDATE', 'RETARDATES',
  'SPASTIC', 'SPASTICS', 'WHITEY', 'WHITEYS', 'MONGOLOID', 'MONGOLOIDS',
  'JEWED', 'JEWING', 'POOFTER', 'POOFTERS',
  'TURD', 'TURDS', 'PENIS', 'PENISES',
  'VAGINA', 'VAGINAE', 'VAGINAS', 'SEMEN', 'SEMENS',
]);

const PREFIX_MARKER_BASE = 32;
const MAX_STACK_DEPTH = MAX_WORD_LEN + 2; // 27
const MAX_CHILD_EDGES = 1 << (32 - CHILD_SHIFT); // 4,194,304

// ── Low-Level Bit Extractors ─────────────────────────────────────────────────
export function letterOf(e) {
  return e & 31;
}

export function isEow(e) {
  return (e & EOW) !== 0;
}

export function isLast(e) {
  return (e & LAST) !== 0;
}

export function scowlCodeOf(e) {
  return (e >>> SCOWL_SHIFT) & SCOWL_MASK;
}

export function scowlTierOf(e) {
  return SCOWL_CODE_TO_TIER[(e >>> SCOWL_SHIFT) & SCOWL_MASK] || 0;
}

export function childOf(e) {
  return e >>> CHILD_SHIFT;
}

// ── Cube Face & Qu Normalization Helpers (ERR-08) ────────────────────────────
export function normalizeWord(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase();
}

export function expandCubeFace(face) {
  if (typeof face !== 'string') return '';
  const trimmed = face.trim();
  if (trimmed === 'Qu' || trimmed === 'QU' || trimmed === 'qu' || trimmed === 'qU') return 'QU';
  return trimmed.toUpperCase();
}

export function expandCubePath(faces) {
  if (!Array.isArray(faces)) return '';
  let out = '';
  for (let i = 0; i < faces.length; i++) {
    out += expandCubeFace(faces[i]);
  }
  return out;
}

export function expandedLetterLength(faces) {
  if (!Array.isArray(faces)) return 0;
  let total = 0;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (f === 'Qu' || f === 'QU' || f === 'qu' || f === 'qU') total += 2;
    else if (typeof f === 'string') total += f.trim().length;
  }
  return total;
}

// ── Front-Coded Wire Codec ───────────────────────────────────────────────────
export function encodeWordList(words, tierOf) {
  const isFn = typeof tierOf === 'function';
  const wordBytes = [];
  const tierBytes = new Uint8Array(words.length);
  let prev = '';

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (typeof w !== 'string' || w.length < MIN_WORD_LEN || w.length > MAX_WORD_LEN) {
      throw new Error(`invalid word length at index ${i}: "${w}" (expected ${MIN_WORD_LEN}..${MAX_WORD_LEN})`);
    }
    if (i > 0 && w <= prev) {
      throw new Error(`words must be strictly sorted and unique at index ${i}: "${w}" after "${prev}"`);
    }
    const rawTier = isFn ? tierOf(w, i) : (tierOf ? tierOf[i] : 0);
    const code = rawTier >= 10 ? (SCOWL_TIER_TO_CODE[rawTier] ?? -1) : rawTier;
    if (!Number.isInteger(code) || code < 0 || code > 5) {
      throw new Error(`invalid SCOWL tier code at index ${i} (${w}): ${rawTier}`);
    }
    tierBytes[i] = code;

    let p = 0;
    const minL = w.length < prev.length ? w.length : prev.length;
    while (p < minL && w.charCodeAt(p) === prev.charCodeAt(p)) p++;
    wordBytes.push(PREFIX_MARKER_BASE + p);
    for (let k = p; k < w.length; k++) {
      const cc = w.charCodeAt(k);
      if (cc < 65 || cc > 90) {
        throw new Error(`word must contain uppercase A-Z only at index ${i}: "${w}"`);
      }
      wordBytes.push(cc);
    }
    prev = w;
  }

  const out = new Uint8Array(wordBytes.length + 1 + tierBytes.length);
  out.set(wordBytes, 0);
  out[wordBytes.length] = 0;
  out.set(tierBytes, wordBytes.length + 1);
  return out;
}

export function decodeWordList(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sep = buf.indexOf(0);
  if (sep < 0) throw new Error('corrupt dictionary stream: missing tier separator');

  const words = [];
  let prev = '';
  let pos = 0;
  while (pos < sep) {
    const p = buf[pos++] - PREFIX_MARKER_BASE;
    if (p < 0 || p > prev.length) {
      throw new Error(`corrupt dictionary prefix length ${p} after "${prev}"`);
    }
    let suffix = '';
    while (pos < sep && buf[pos] >= 65) {
      suffix += String.fromCharCode(buf[pos++]);
    }
    prev = prev.slice(0, p) + suffix;
    words.push(prev);
  }

  const tiers = buf.slice(sep + 1);
  if (tiers.length !== words.length) {
    throw new Error(`corrupt dictionary stream: ${words.length} words vs ${tiers.length} tier bytes`);
  }
  return { words, tiers };
}

// ── Async Decompression (OQ-WF6-06: DecompressionStream + Node zlib fallback)
function decodeBase64ToBytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  throw new Error('No base64 decoder available in this environment');
}

export async function inflateB64(b64, opts = {}) {
  const bytes = decodeBase64ToBytes(b64);
  const forceNodeZlib = !!(opts && opts.forceNodeZlib);

  if (
    !forceNodeZlib &&
    typeof DecompressionStream === 'function' &&
    typeof Blob === 'function' &&
    typeof Response === 'function'
  ) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const zlibMod = 'node:' + 'zlib';
    const zlib = await import(zlibMod);
    const out = zlib.inflateRawSync(bytes);
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  }

  throw new Error('deflate-raw decompression unavailable (missing DecompressionStream and Node zlib)');
}

// ── Single-Pass Flat TypedArray Minimal DAWG Builder (Daciuk et al. 2000) ────
function createDawgAssembler(initialEdgeCap = 200000, initialHashBits = 18) {
  const stkVal = new Uint32Array(MAX_STACK_DEPTH * 26);
  const stkChild = new Uint32Array(MAX_STACK_DEPTH * 26);
  const stkLen = new Uint8Array(MAX_STACK_DEPTH);

  let cap = initialEdgeCap;
  let edges = new Uint32Array(cap);
  let edgeLen = 1; // edges[0] holds root first-edge offset

  let hMask = (1 << initialHashBits) - 1;
  let hTab = new Uint32Array(hMask + 1);
  let hCount = 0;
  let curDepth = 0;
  let hasWords = false;

  function growEdges(need) {
    while (edgeLen + need > cap) {
      cap <<= 1;
      const next = new Uint32Array(cap);
      next.set(edges);
      edges = next;
    }
  }

  function growHash() {
    const old = hTab;
    hMask = ((hMask + 1) << 1) - 1;
    hTab = new Uint32Array(hMask + 1);
    for (let i = 0; i < old.length; i++) {
      const off = old[i];
      if (!off) continue;
      let h = 2166136261;
      for (let j = off; ; j++) {
        const e = edges[j];
        h = Math.imul(h ^ e, 16777619);
        if (e & LAST) break;
      }
      let slot = h & hMask;
      while (hTab[slot]) slot = (slot + 1) & hMask;
      hTab[slot] = off;
    }
  }

  function finalizeLevel(k) {
    const len = stkLen[k];
    if (len === 0) return 0;
    const base = k * 26;
    let h = 2166136261;
    for (let i = 0; i < len; i++) {
      const e = (stkVal[base + i] | (i === len - 1 ? LAST : 0) | (stkChild[base + i] << CHILD_SHIFT)) >>> 0;
      h = Math.imul(h ^ e, 16777619);
    }
    let slot = h & hMask;
    while (true) {
      const off = hTab[slot];
      if (off === 0) break;
      let match = true;
      for (let i = 0; i < len; i++) {
        const e = (stkVal[base + i] | (i === len - 1 ? LAST : 0) | (stkChild[base + i] << CHILD_SHIFT)) >>> 0;
        if (edges[off + i] !== e) {
          match = false;
          break;
        }
      }
      if (match) {
        stkLen[k] = 0;
        return off;
      }
      slot = (slot + 1) & hMask;
    }
    if (edgeLen + len >= MAX_CHILD_EDGES) {
      throw new Error('DAWG exceeds 22-bit child index capacity (4,194,304 edges)');
    }
    if (edgeLen + len > cap) growEdges(len);
    const off = edgeLen;
    for (let i = 0; i < len; i++) {
      edges[edgeLen++] = (stkVal[base + i] | (i === len - 1 ? LAST : 0) | (stkChild[base + i] << CHILD_SHIFT)) >>> 0;
    }
    hTab[slot] = off;
    hCount++;
    if (hCount * 2 > hMask) growHash();
    stkLen[k] = 0;
    return off;
  }

  function addWordLetters(letterBuf, p, len, tierCode) {
    if (len <= p) return;
    if (hasWords) {
      for (let k = curDepth; k > p; k--) {
        const childOff = finalizeLevel(k);
        const pLen = stkLen[k - 1];
        if (pLen > 0) stkChild[(k - 1) * 26 + (pLen - 1)] = childOff;
      }
    }
    const tierBits = (tierCode & SCOWL_MASK) << SCOWL_SHIFT;
    for (let i = p; i < len; i++) {
      const end = i === len - 1;
      const base = i * 26;
      const idx = stkLen[i]++;
      stkVal[base + idx] = letterBuf[i] | (end ? (EOW | tierBits) : 0);
      stkChild[base + idx] = 0;
    }
    curDepth = len - 1;
    hasWords = true;
  }

  function finish() {
    if (!hasWords) {
      const empty = new Uint32Array(1);
      empty[0] = 0;
      return empty;
    }
    for (let k = curDepth; k > 0; k--) {
      const childOff = finalizeLevel(k);
      const pLen = stkLen[k - 1];
      if (pLen > 0) stkChild[(k - 1) * 26 + (pLen - 1)] = childOff;
    }
    const rootOff = finalizeLevel(0);
    edges[0] = rootOff;
    return edges.slice(0, edgeLen);
  }

  return { addWordLetters, finish };
}

export function buildDawgFromEncoded(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const sep = buf.indexOf(0);
  if (sep < 0) throw new Error('corrupt dictionary stream: missing tier separator');

  const expectedWords = buf.length - (sep + 1);
  const initCap = expectedWords > 20000 ? 180000 : Math.max(256, expectedWords * 2);
  const initHashBits = expectedWords > 20000 ? 18 : 11;
  const asm = createDawgAssembler(initCap, initHashBits);

  const letterBuf = new Uint8Array(MAX_STACK_DEPTH);
  const tierBase = sep + 1;
  let pos = 0;
  let wIdx = 0;

  while (pos < sep) {
    const p = buf[pos++] - PREFIX_MARKER_BASE;
    let len = p;
    while (pos < sep && buf[pos] >= 65) {
      letterBuf[len++] = buf[pos++] - 65;
    }
    const tierCode = buf[tierBase + wIdx++];
    asm.addWordLetters(letterBuf, p, len, tierCode);
  }

  if (wIdx !== expectedWords) {
    throw new Error(`corrupt dictionary stream: decoded ${wIdx} words vs ${expectedWords} tier bytes`);
  }
  return { edges: asm.finish(), count: wIdx };
}

export function buildDawg(words, tiers) {
  const initCap = words.length > 20000 ? 180000 : Math.max(256, words.length * 2);
  const initHashBits = words.length > 20000 ? 18 : 11;
  const asm = createDawgAssembler(initCap, initHashBits);
  const letterBuf = new Uint8Array(MAX_STACK_DEPTH);
  let prev = '';

  for (let w = 0; w < words.length; w++) {
    const word = words[w];
    if (w > 0 && word <= prev) {
      throw new Error(`buildDawg requires strictly sorted unique words (at ${w}: "${word}" after "${prev}")`);
    }
    let p = 0;
    const minL = word.length < prev.length ? word.length : prev.length;
    while (p < minL && word.charCodeAt(p) === prev.charCodeAt(p)) p++;
    for (let i = p; i < word.length; i++) {
      letterBuf[i] = word.charCodeAt(i) - 65;
    }
    const rawTier = tiers ? tiers[w] : 0;
    const tierCode = rawTier >= 10 ? (SCOWL_TIER_TO_CODE[rawTier] || 0) : (rawTier || 0);
    asm.addWordLetters(letterBuf, p, word.length, tierCode);
    prev = word;
  }

  return asm.finish();
}

export function makeDict(edges, count = 0) {
  return {
    edges,
    root: edges.length ? edges[0] : 0,
    count,
  };
}

export async function loadDict(b64, opts = {}) {
  const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  const inflated = await inflateB64(b64, opts);
  const { edges, count } = buildDawgFromEncoded(inflated);
  const t1 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  const d = makeDict(edges, count);
  d.decodeMs = +(t1 - t0).toFixed(2);
  return d;
}

// ── Prefix Walking, Lookup & SCOWL Tier Queries ──────────────────────────────
// Returns edge index in d.edges for letter (0..25) leaving node, or -1.
export function edgeFor(d, node, letter) {
  if (!node || letter < 0 || letter > 25) return -1;
  const E = d.edges;
  for (let i = node; ; i++) {
    const e = E[i];
    const l = e & 31;
    if (l === letter) return i;
    if (l > letter || (e & LAST) !== 0) return -1;
  }
}

// Walks a single cube face ('A'..'Z' or 'Qu'/'QU') from node; returns ending edge index or -1.
export function walkFace(d, node, face) {
  if (!node || typeof face !== 'string' || !face.length) return -1;
  if (face.length === 1) {
    let c = face.charCodeAt(0);
    if (c >= 97 && c <= 122) c -= 32;
    if (c < 65 || c > 90) return -1;
    return edgeFor(d, node, c - 65);
  }
  if (face === 'Qu' || face === 'QU' || face === 'qu' || face === 'qU') {
    const eQ = edgeFor(d, node, 16); // 'Q'
    if (eQ < 0) return -1;
    const nU = d.edges[eQ] >>> CHILD_SHIFT;
    if (!nU) return -1;
    return edgeFor(d, nU, 20); // 'U'
  }
  return walk(d, face, node);
}

// Walks an A-Z word/prefix (case-insensitive) from node; returns last edge index or -1.
export function walk(d, word, node = d.root) {
  if (!d || !node || typeof word !== 'string' || !word.length) return -1;
  const E = d.edges;
  let edge = -1;
  for (let k = 0; k < word.length; k++) {
    if (k > 0) {
      node = E[edge] >>> CHILD_SHIFT;
      if (!node) return -1;
    }
    let c = word.charCodeAt(k);
    if (c >= 97 && c <= 122) c -= 32;
    if (c < 65 || c > 90) return -1;
    edge = edgeFor(d, node, c - 65);
    if (edge < 0) return -1;
  }
  return edge;
}

export function hasPrefix(d, prefix) {
  return walk(d, prefix) >= 0;
}

export function has(d, word) {
  if (typeof word !== 'string' || word.length < MIN_WORD_LEN || word.length > MAX_WORD_LEN) return false;
  const edge = walk(d, word);
  if (edge < 0 || (d.edges[edge] & EOW) === 0) return false;
  return !BLOCKED.has(word.toUpperCase());
}

export function getScowlCode(d, word) {
  if (typeof word !== 'string' || word.length < MIN_WORD_LEN || word.length > MAX_WORD_LEN) return -1;
  const edge = walk(d, word);
  if (edge < 0 || (d.edges[edge] & EOW) === 0) return -1;
  if (BLOCKED.has(word.toUpperCase())) return -1;
  return scowlCodeOf(d.edges[edge]);
}

export function getScowlTier(d, word) {
  const code = getScowlCode(d, word);
  return code < 0 ? -1 : SCOWL_CODE_TO_TIER[code];
}

// True iff word is valid in ENABLE AND belongs to SCOWL tier 10..maxTier (excludes raw ENABLE tier 0).
export function isScowlAtMost(d, word, maxTier) {
  const tier = getScowlTier(d, word);
  return tier > 0 && tier <= maxTier;
}

// Everyday SCOWL-35 intersect ENABLE predicate (used for C_common Assay Ranks & Relaxed Harvest).
export function isCommon(d, word) {
  return isScowlAtMost(d, word, 35);
}

// ── Enumeration Generators (Tools & Verification) ────────────────────────────
export function* words(d, node = d.root, prefix = '') {
  if (!node) return;
  const E = d.edges;
  for (let i = node; ; i++) {
    const e = E[i];
    const w = prefix + String.fromCharCode(65 + (e & 31));
    if ((e & EOW) !== 0) yield w;
    const child = e >>> CHILD_SHIFT;
    if (child) yield* words(d, child, w);
    if ((e & LAST) !== 0) break;
  }
}

export function* wordsWithTiers(d, node = d.root, prefix = '') {
  if (!node) return;
  const E = d.edges;
  for (let i = node; ; i++) {
    const e = E[i];
    const w = prefix + String.fromCharCode(65 + (e & 31));
    if ((e & EOW) !== 0) {
      const code = scowlCodeOf(e);
      yield { word: w, code, tier: SCOWL_CODE_TO_TIER[code] };
    }
    const child = e >>> CHILD_SHIFT;
    if (child) yield* wordsWithTiers(d, child, w);
    if ((e & LAST) !== 0) break;
  }
}

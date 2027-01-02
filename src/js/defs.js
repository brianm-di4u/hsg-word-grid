// Lazy-loaded offline English word definitions & word viability checker for Quartz Scramble.
// Loads assets/defs-data.js via dynamic <script defer> on first demand (0 B at boot, 100% file:// safe, zero fetch).
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let, zero Math.random).

import { GRID_CONFIGS } from './config.js';
import { has as dictHas, inflateB64, normalizeWord } from './dict.js';

const POS_LABELS = Object.freeze({
  n: 'noun',
  v: 'verb',
  a: 'adj.',
  r: 'adv.',
});

// Compact table of common irregular English inflections -> [baseLemma, note]
const IRREGULAR_FORMS = Object.freeze({
  MICE: ['MOUSE', 'plural of MOUSE'],
  GEESE: ['GOOSE', 'plural of GOOSE'],
  FEET: ['FOOT', 'plural of FOOT'],
  TEETH: ['TOOTH', 'plural of TOOTH'],
  MEN: ['MAN', 'plural of MAN'],
  WOMEN: ['WOMAN', 'plural of WOMAN'],
  CHILDREN: ['CHILD', 'plural of CHILD'],
  OXEN: ['OX', 'plural of OX'],
  LICE: ['LOUSE', 'plural of LOUSE'],
  CACTI: ['CACTUS', 'plural of CACTUS'],
  FUNGI: ['FUNGUS', 'plural of FUNGUS'],
  ALUMNI: ['ALUMNUS', 'plural of ALUMNUS'],
  FOCI: ['FOCUS', 'plural of FOCUS'],
  RADII: ['RADIUS', 'plural of RADIUS'],
  STRATA: ['STRATUM', 'plural of STRATUM'],
  DATA: ['DATUM', 'plural of DATUM'],
  MEDIA: ['MEDIUM', 'plural of MEDIUM'],
  CRITERIA: ['CRITERION', 'plural of CRITERION'],
  PHENOMENA: ['PHENOMENON', 'plural of PHENOMENON'],
  RAN: ['RUN', 'past tense of RUN'],
  WENT: ['GO', 'past tense of GO'],
  GONE: ['GO', 'past participle of GO'],
  WAS: ['BE', 'past tense of BE'],
  WERE: ['BE', 'past tense of BE'],
  BEEN: ['BE', 'past participle of BE'],
  HAD: ['HAVE', 'past tense of HAVE'],
  HAS: ['HAVE', 'third-person singular of HAVE'],
  DID: ['DO', 'past tense of DO'],
  DONE: ['DO', 'past participle of DO'],
  DOES: ['DO', 'third-person singular of DO'],
  SAID: ['SAY', 'past tense of SAY'],
  MADE: ['MAKE', 'past tense of MAKE'],
  TOLD: ['TELL', 'past tense of TELL'],
  HELD: ['HOLD', 'past tense of HOLD'],
  FELT: ['FEEL', 'past tense of FEEL'],
  KEPT: ['KEEP', 'past tense of KEEP'],
  LEFT: ['LEAVE', 'past tense of LEAVE'],
  LOST: ['LOSE', 'past tense of LOSE'],
  PAID: ['PAY', 'past tense of PAY'],
  MET: ['MEET', 'past tense of MEET'],
  SAT: ['SIT', 'past tense of SIT'],
  STOOD: ['STAND', 'past tense of STAND'],
  LED: ['LEAD', 'past tense of LEAD'],
  SOLD: ['SELL', 'past tense of SELL'],
  SENT: ['SEND', 'past tense of SEND'],
  BUILT: ['BUILD', 'past tense of BUILD'],
  SPENT: ['SPEND', 'past tense of SPEND'],
  CAUGHT: ['CATCH', 'past tense of CATCH'],
  TAUGHT: ['TEACH', 'past tense of TEACH'],
  BOUGHT: ['BUY', 'past tense of BUY'],
  BROUGHT: ['BRING', 'past tense of BRING'],
  THOUGHT: ['THINK', 'past tense of THINK'],
  FOUGHT: ['FIGHT', 'past tense of FIGHT'],
  SOUGHT: ['SEEK', 'past tense of SEEK'],
  KNEW: ['KNOW', 'past tense of KNOW'],
  KNOWN: ['KNOW', 'past participle of KNOW'],
  GREW: ['GROW', 'past tense of GROW'],
  GROWN: ['GROW', 'past participle of GROW'],
  THREW: ['THROW', 'past tense of THROW'],
  THROWN: ['THROW', 'past participle of THROW'],
  FLEW: ['FLY', 'past tense of FLY'],
  FLOWN: ['FLY', 'past participle of FLY'],
  DREW: ['DRAW', 'past tense of DRAW'],
  DRAWN: ['DRAW', 'past participle of DRAW'],
  BLEW: ['BLOW', 'past tense of BLOW'],
  BLOWN: ['BLOW', 'past participle of BLOW'],
  SAW: ['SEE', 'past tense of SEE'],
  SEEN: ['SEE', 'past participle of SEE'],
  CAME: ['COME', 'past tense of COME'],
  GAVE: ['GIVE', 'past tense of GIVE'],
  GIVEN: ['GIVE', 'past participle of GIVE'],
  TOOK: ['TAKE', 'past tense of TAKE'],
  TAKEN: ['TAKE', 'past participle of TAKE'],
  WROTE: ['WRITE', 'past tense of WRITE'],
  WRITTEN: ['WRITE', 'past participle of WRITE'],
  RODE: ['RIDE', 'past tense of RIDE'],
  RIDDEN: ['RIDE', 'past participle of RIDE'],
  RISEN: ['RISE', 'past participle of RISE'],
  DROVE: ['DRIVE', 'past tense of DRIVE'],
  DRIVEN: ['DRIVE', 'past participle of DRIVE'],
  SPOKE: ['SPEAK', 'past tense of SPEAK'],
  SPOKEN: ['SPEAK', 'past participle of SPEAK'],
  BROKE: ['BREAK', 'past tense of BREAK'],
  BROKEN: ['BREAK', 'past participle of BREAK'],
  CHOSE: ['CHOOSE', 'past tense of CHOOSE'],
  CHOSEN: ['CHOOSE', 'past participle of CHOOSE'],
  STOLE: ['STEAL', 'past tense of STEAL'],
  STOLEN: ['STEAL', 'past participle of STEAL'],
  WORE: ['WEAR', 'past tense of WEAR'],
  WORN: ['WEAR', 'past participle of WEAR'],
  TORE: ['TEAR', 'past tense of TEAR'],
  TORN: ['TEAR', 'past participle of TEAR'],
  SWORE: ['SWEAR', 'past tense of SWEAR'],
  SWORN: ['SWEAR', 'past participle of SWEAR'],
  BEGAN: ['BEGIN', 'past tense of BEGIN'],
  BEGUN: ['BEGIN', 'past participle of BEGIN'],
  DRANK: ['DRINK', 'past tense of DRINK'],
  DRUNK: ['DRINK', 'past participle of DRINK'],
  SANG: ['SING', 'past tense of SING'],
  SUNG: ['SING', 'past participle of SING'],
  SANK: ['SINK', 'past tense of SINK'],
  SUNK: ['SINK', 'past participle of SINK'],
  SWAM: ['SWIM', 'past tense of SWIM'],
  SWUM: ['SWIM', 'past participle of SWIM'],
  RANG: ['RING', 'past tense of RING'],
  RUNG: ['RING', 'past participle of RING'],
  HUNG: ['HANG', 'past tense of HANG'],
  DUG: ['DIG', 'past tense of DIG'],
  STUCK: ['STICK', 'past tense of STICK'],
  STRUCK: ['STRIKE', 'past tense of STRIKE'],
  WON: ['WIN', 'past tense of WIN'],
  FOUND: ['FIND', 'past tense of FIND'],
  BOUND: ['BIND', 'past tense of BIND'],
  SHONE: ['SHINE', 'past tense of SHINE'],
  ATE: ['EAT', 'past tense of EAT'],
  EATEN: ['EAT', 'past participle of EAT'],
  FELL: ['FALL', 'past tense of FALL'],
  FALLEN: ['FALL', 'past participle of FALL'],
  FORGOT: ['FORGET', 'past tense of FORGET'],
  FORGOTTEN: ['FORGET', 'past participle of FORGET'],
  GOT: ['GET', 'past tense of GET'],
  GOTTEN: ['GET', 'past participle of GET'],
  HID: ['HIDE', 'past tense of HIDE'],
  HIDDEN: ['HIDE', 'past participle of HIDE'],
  BIT: ['BITE', 'past tense of BITE'],
  BITTEN: ['BITE', 'past participle of BITE'],
  FROZE: ['FREEZE', 'past tense of FREEZE'],
  FROZEN: ['FREEZE', 'past participle of FREEZE'],
  WOKE: ['WAKE', 'past tense of WAKE'],
  WOKEN: ['WAKE', 'past participle of WAKE'],
  SHOOK: ['SHAKE', 'past tense of SHAKE'],
  SHAKEN: ['SHAKE', 'past participle of SHAKE'],
  BETTER: ['GOOD', 'comparative of GOOD'],
  BEST: ['GOOD', 'superlative of GOOD'],
  WORSE: ['BAD', 'comparative of BAD'],
  WORST: ['BAD', 'superlative of BAD'],
  SPRINGS: ['SPRING', 'plural of SPRING'],
  FAULTS: ['FAULT', 'plural of FAULT'],
  BATHS: ['BATH', 'plural of BATH'],
  OAKS: ['OAK', 'plural of OAK'],
  LOGS: ['LOG', 'plural of LOG'],
  JUGS: ['JUG', 'plural of JUG'],
  TUBS: ['TUB', 'plural of TUB'],
});

export function parseSenses(encoded) {
  if (!encoded || typeof encoded !== 'string') return [];
  const parts = encoded.split('\x1f');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const bar = p.indexOf('|');
    if (bar <= 0) continue;
    const code = p.slice(0, bar);
    const gloss = p.slice(bar + 1).trim();
    if (!gloss) continue;
    out.push({ posCode: code, pos: POS_LABELS[code] || 'word', gloss });
  }
  return out;
}

export function decodeDefsText(text) {
  const map = new Map();
  if (!text || typeof text !== 'string') return map;
  const lines = text.split('\n');
  let prev = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const tab = line.indexOf('\t');
    if (tab <= 1) continue;
    const lcp = parseInt(line[0], 36);
    if (!Number.isFinite(lcp) || lcp < 0 || lcp > prev.length) continue;
    const word = prev.slice(0, lcp) + line.slice(1, tab);
    map.set(word, line.slice(tab + 1));
    prev = word;
  }
  return map;
}

export async function loadDefsFromB64(b64, opts = {}) {
  const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const bytes = await inflateB64(b64, opts);
  const text = new TextDecoder('utf-8').decode(bytes);
  const map = decodeDefsText(text);
  const t1 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  return { map, count: map.size, decodeMs: +(t1 - t0).toFixed(1) };
}

function tryCandidates(candidates, map) {
  for (let i = 0; i < candidates.length; i++) {
    const [base, note] = candidates[i];
    if (base.length >= 2 && map.has(base)) {
      return { lemma: base, inflectionNote: note, raw: map.get(base) };
    }
  }
  return null;
}

export function resolveDefinitionInMap(rawWord, map) {
  const word = normalizeWord(rawWord);
  if (!word || !map || !(map instanceof Map)) return null;

  if (map.has(word)) {
    return { word, lemma: word, inflectionNote: null, senses: orderContextualSenses(word, parseSenses(map.get(word)), { lemma: word, isSpecimen: word === 'QUARTZ' }) };
  }

  const irr = IRREGULAR_FORMS[word];
  if (irr && map.has(irr[0])) {
    return { word, lemma: irr[0], inflectionNote: irr[1], senses: orderContextualSenses(word, parseSenses(map.get(irr[0])), { lemma: irr[0], isSpecimen: irr[0] === 'QUARTZ' }) };
  }

  const candidates = [];
  const n = word.length;

  // Plurals & 3rd-person singular verbs
  if (n > 4 && word.endsWith('IES')) {
    const stem = `${word.slice(0, -3)}Y`;
    candidates.push([stem, `form of ${stem}`]);
  }
  if (n > 4 && word.endsWith('VES')) {
    candidates.push([`${word.slice(0, -3)}F`, `plural of ${word.slice(0, -3)}F`]);
    candidates.push([`${word.slice(0, -3)}FE`, `plural of ${word.slice(0, -3)}FE`]);
  }
  if (n > 4 && word.endsWith('ES')) {
    const stem = word.slice(0, -2);
    candidates.push([stem, `form of ${stem}`]);
  }
  if (n > 3 && word.endsWith('S') && !word.endsWith('SS')) {
    const stem = word.slice(0, -1);
    candidates.push([stem, `form of ${stem}`]);
  }

  // Past tense & participles (-ed, -ied, doubled consonant)
  if (n > 4 && word.endsWith('IED')) {
    const stem = `${word.slice(0, -3)}Y`;
    candidates.push([stem, `past form of ${stem}`]);
  }
  if (n > 4 && word.endsWith('ED')) {
    const stem = word.slice(0, -2);
    candidates.push([stem, `past form of ${stem}`]);
    candidates.push([`${stem}E`, `past form of ${stem}E`]);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      const undoubled = stem.slice(0, -1);
      candidates.push([undoubled, `past form of ${undoubled}`]);
    }
  }
  if (n > 3 && word.endsWith('D')) {
    const stem = word.slice(0, -1);
    candidates.push([stem, `past form of ${stem}`]);
  }

  // Present participles (-ing, doubled consonant, dropped -e)
  if (n > 5 && word.endsWith('ING')) {
    const stem = word.slice(0, -3);
    candidates.push([stem, `form of ${stem}`]);
    candidates.push([`${stem}E`, `form of ${stem}E`]);
    if (stem.endsWith('Y')) candidates.push([`${stem.slice(0, -1)}IE`, `form of ${stem.slice(0, -1)}IE`]);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      const undoubled = stem.slice(0, -1);
      candidates.push([undoubled, `form of ${undoubled}`]);
    }
  }

  // Comparatives & superlatives (-er, -est, -ier, -iest)
  if (n > 4 && word.endsWith('IER')) {
    const stem = `${word.slice(0, -3)}Y`;
    candidates.push([stem, `comparative of ${stem}`]);
  }
  if (n > 5 && word.endsWith('IEST')) {
    const stem = `${word.slice(0, -4)}Y`;
    candidates.push([stem, `superlative of ${stem}`]);
  }
  if (n > 4 && word.endsWith('ER')) {
    const stem = word.slice(0, -2);
    candidates.push([stem, `form of ${stem}`]);
    candidates.push([`${stem}E`, `form of ${stem}E`]);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      const undoubled = stem.slice(0, -1);
      candidates.push([undoubled, `form of ${undoubled}`]);
    }
  }
  if (n > 5 && word.endsWith('EST')) {
    const stem = word.slice(0, -3);
    candidates.push([stem, `superlative of ${stem}`]);
    candidates.push([`${stem}E`, `superlative of ${stem}E`]);
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      const undoubled = stem.slice(0, -1);
      candidates.push([undoubled, `superlative of ${undoubled}`]);
    }
  }

  // Adverbs & common derivations (-ly, -ness, -ment, -ful, -less)
  if (n > 5 && word.endsWith('ILY')) {
    const stem = `${word.slice(0, -3)}Y`;
    candidates.push([stem, `adverb of ${stem}`]);
  }
  if (n > 4 && word.endsWith('LY')) {
    const stem = word.slice(0, -2);
    candidates.push([stem, `adverb of ${stem}`]);
  }
  if (n > 6 && word.endsWith('INESS')) {
    const stem = `${word.slice(0, -5)}Y`;
    candidates.push([stem, `state of being ${stem}`]);
  }
  if (n > 5 && word.endsWith('NESS')) {
    const stem = word.slice(0, -4);
    candidates.push([stem, `state of being ${stem}`]);
  }

  const hit = tryCandidates(candidates, map);
  if (!hit) return null;
  return {
    word,
    lemma: hit.lemma,
    inflectionNote: hit.inflectionNote,
    senses: orderContextualSenses(word, parseSenses(hit.raw), { lemma: hit.lemma, isSpecimen: hit.lemma === 'QUARTZ' }),
  };
}

export function orderContextualSenses(word, senses, opts = {}) {
  if (!Array.isArray(senses) || senses.length < 2) return Array.isArray(senses) ? senses : [];
  const w = normalizeWord(word);
  const lem = normalizeWord(opts?.lemma || w);
  let rx = null;
  if (w === 'QUARTZ' || lem === 'QUARTZ') {
    rx = /\b(?:mineral|crystal|silicon dioxide)\b/i;
  } else if (opts?.isSpecimen && (w === 'QUARRY' || lem === 'QUARRY')) {
    rx = /\b(?:stone|stones|mineral|extract|rock|quarry)\b/i;
  }
  if (!rx) return senses;
  const i = senses.findIndex((s) => rx.test(s.gloss || ''));
  return i > 0 ? [senses[i], ...senses.slice(0, i), ...senses.slice(i + 1)] : senses;
}

export function evaluateWordCheck(rawInput, { dict, defsMap, specimenMap } = {}) {
  const cleaned = String(rawInput || '').replace(/[^a-zA-Z]/g, '').toUpperCase();
  if (!cleaned) {
    return {
      word: '',
      status: 'empty',
      viable: false,
      viable4x4: false,
      viable5x5: false,
      verdictLabel: 'Enter a word to check',
      verdictDetail: 'See if a word counts on 4×4 or 5×5 trays and read its meaning.',
      isSpecimen: false,
      lemma: null,
      inflectionNote: null,
      senses: [],
    };
  }

  const min4 = GRID_CONFIGS[4].minLen; // 3
  const min5 = GRID_CONFIGS[5].minLen; // 4
  if (cleaned.length < min4) {
    return {
      word: cleaned,
      status: 'too_short',
      viable: false,
      viable4x4: false,
      viable5x5: false,
      verdictLabel: 'Too short',
      verdictDetail: `Needs at least ${min4} letters on 4×4 trays (${min5}+ letters on 5×5).`,
      isSpecimen: false,
      lemma: null,
      inflectionNote: null,
      senses: [],
    };
  }

  const inDict = Boolean(dict && dictHas(dict, cleaned));
  if (!inDict) {
    return {
      word: cleaned,
      status: 'not_in_list',
      viable: false,
      viable4x4: false,
      viable5x5: false,
      verdictLabel: 'Not a valid word',
      verdictDetail: 'Not accepted in Quartz Scramble (proper names and unlisted terms do not count).',
      isSpecimen: false,
      lemma: null,
      inflectionNote: null,
      senses: [],
    };
  }

  const viable4x4 = cleaned.length >= min4;
  const viable5x5 = cleaned.length >= min5;
  const status = viable5x5 ? 'valid_all' : 'valid_4x4_only';
  const verdictLabel = viable5x5 ? 'Valid on 4×4 & 5×5' : 'Valid on 4×4 only (3 letters)';
  const verdictDetail = viable5x5
    ? 'Counts on both standard 4×4 and 5×5 Big Vein trays.'
    : 'Counts on 4×4 trays (5×5 Big Vein requires 4+ letters).';
  const isSpecimen = Boolean(specimenMap && specimenMap.has(cleaned));
  const def = defsMap ? resolveDefinitionInMap(cleaned, defsMap) : null;
  const senses = def ? orderContextualSenses(cleaned, def.senses, { isSpecimen, lemma: def.lemma }) : [];
  return {
    word: cleaned,
    status,
    viable: true,
    viable4x4,
    viable5x5,
    verdictLabel,
    verdictDetail,
    isSpecimen,
    lemma: def ? def.lemma : null,
    inflectionNote: def ? def.inflectionNote : null,
    senses,
  };
}

export const DEFAULT_DEFS_SETTLE_TIMEOUT_MS = 15000;

export function createDefsController(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const win = options.window || (typeof window !== 'undefined' ? window : null);
  const scriptPath = options.scriptPath || 'assets/defs-data.js';
  const settleTimeoutMs = Number.isFinite(options.settleTimeoutMs)
    ? Math.max(10, options.settleTimeoutMs)
    : DEFAULT_DEFS_SETTLE_TIMEOUT_MS;

  let defsMap = null;
  let decodeMs = null;
  let decodePromise = null;
  let loadPromise = null;
  let loadError = null;
  let scriptRequested = false;
  let activeScriptNode = null;
  let activeScriptCleanup = null;
  let pendingWaiters = [];
  const readyListeners = new Set();

  function removeScriptNode(node) {
    if (!node) return;
    try {
      if (node.parentNode && typeof node.parentNode.removeChild === 'function') {
        node.parentNode.removeChild(node);
      } else if (typeof node.remove === 'function') {
        node.remove();
      }
    } catch {}
  }

  function readPayload() {
    return win && typeof win.__HSG_DEFS_B64 === 'string' && win.__HSG_DEFS_B64.length > 0
      ? win.__HSG_DEFS_B64
      : '';
  }

  function notifyReady(res) {
    for (const fn of [...readyListeners]) {
      try { fn(res); } catch {}
    }
  }

  function hydrateFromB64(b64) {
    if (defsMap) return Promise.resolve({ map: defsMap, count: defsMap.size, decodeMs });
    if (decodePromise) return decodePromise;
    decodePromise = loadDefsFromB64(b64)
      .then((res) => {
        defsMap = res.map;
        decodeMs = res.decodeMs;
        loadError = null;
        loadPromise = null;
        decodePromise = null;
        notifyReady(res);
        return res;
      })
      .catch((err) => {
        loadError = err;
        loadPromise = null;
        decodePromise = null;
        throw err;
      });
    return decodePromise;
  }

  function detachActiveScript({ removeNode = false } = {}) {
    const node = activeScriptNode;
    const cleanup = activeScriptCleanup;
    activeScriptNode = null;
    activeScriptCleanup = null;
    if (typeof cleanup === 'function') {
      try { cleanup(); } catch {}
    }
    if (removeNode && node) removeScriptNode(node);
  }

  function settleWaiters(ok, val) {
    const waiters = pendingWaiters;
    pendingWaiters = [];
    for (const w of waiters) {
      w.clearTimer();
      if (ok) w.resolve(val);
      else w.reject(val);
    }
    return waiters.length;
  }

  function loadClassicScript({ forceRetry = false } = {}) {
    const preloaded = readPayload();
    if (preloaded) {
      return Promise.resolve(preloaded);
    }
    if (!doc || !doc.createElement) {
      return Promise.reject(new Error('No document available to lazy-load assets/defs-data.js'));
    }

    if (forceRetry) {
      const existingOnRetry = activeScriptNode || (doc.querySelector && doc.querySelector('script[data-hsg-defs="1"]'));
      detachActiveScript({ removeNode: true });
      if (existingOnRetry) removeScriptNode(existingOnRetry);
    }

    scriptRequested = true;
    return new Promise((resolve, reject) => {
      if (!activeScriptNode) {
        const existing = doc.querySelector && doc.querySelector('script[data-hsg-defs="1"]');
        const node = existing || doc.createElement('script');
        if (existing) {
          const ready = readPayload();
          if (ready) {
            resolve(ready);
            return;
          }
        }

        const onLoad = () => {
          detachActiveScript({ removeNode: false });
          const b64 = readPayload();
          if (b64) {
            const count = settleWaiters(true, b64);
            if (count === 0) {
              // Late arrival after a caller timeout: hydrate silently and refresh active UI listeners (CD-WF6-31).
              hydrateFromB64(b64).catch(() => {});
            }
          } else {
            removeScriptNode(node);
            const err = new Error('assets/defs-data.js loaded without window.__HSG_DEFS_B64');
            loadError = err;
            settleWaiters(false, err);
          }
        };

        const onError = () => {
          detachActiveScript({ removeNode: true });
          const err = new Error('Failed to load assets/defs-data.js');
          loadError = err;
          settleWaiters(false, err);
        };

        activeScriptNode = node;
        activeScriptCleanup = () => {
          if (existing) {
            try { node.removeEventListener?.('load', onLoad); } catch {}
            try { node.removeEventListener?.('error', onError); } catch {}
          } else {
            try { node.onload = null; node.onerror = null; } catch {}
          }
        };

        if (existing) {
          node.addEventListener?.('load', onLoad, { once: true });
          node.addEventListener?.('error', onError, { once: true });
        } else {
          node.defer = true;
          node.src = scriptPath;
          node.setAttribute?.('data-hsg-defs', '1');
          node.onload = onLoad;
          node.onerror = onError;
          (doc.head || doc.documentElement).appendChild(node);
        }
      }

      let timerId = null;
      const waiter = {
        resolve,
        reject,
        clearTimer() {
          if (timerId !== null) {
            try { globalThis.clearTimeout(timerId); } catch {}
            timerId = null;
          }
        },
      };
      pendingWaiters.push(waiter);

      const onTimeout = () => {
        timerId = null;
        const idx = pendingWaiters.indexOf(waiter);
        if (idx < 0) return;
        pendingWaiters.splice(idx, 1);
        const b64 = readPayload();
        if (b64) {
          detachActiveScript({ removeNode: false });
          resolve(b64);
          return;
        }
        // Leave the in-flight <script> and onLoad intact so late hydration still succeeds (CD-WF6-31).
        reject(new Error('Timed out loading assets/defs-data.js'));
      };

      if (typeof globalThis.setTimeout === 'function') {
        timerId = globalThis.setTimeout(onTimeout, settleTimeoutMs);
        if (timerId && typeof timerId.unref === 'function') timerId.unref();
      }
    });
  }

  function ensureLoaded(opts = {}) {
    if (defsMap) return Promise.resolve({ map: defsMap, count: defsMap.size, decodeMs });
    if (decodePromise) return decodePromise;
    const preloaded = readPayload();
    if (preloaded) return hydrateFromB64(preloaded);
    const forceRetry = Boolean(opts && opts.forceRetry);
    if (loadPromise && !forceRetry) return loadPromise;
    if (forceRetry) {
      loadError = null;
      loadPromise = null;
    }
    const p = loadClassicScript({ forceRetry })
      .then((b64) => hydrateFromB64(b64))
      .catch((err) => {
        loadError = err;
        if (loadPromise === p) loadPromise = null;
        throw err;
      });
    loadPromise = p;
    return p;
  }

  function onReady(listener) {
    if (typeof listener !== 'function') return () => {};
    readyListeners.add(listener);
    return () => { readyListeners.delete(listener); };
  }

  function lookup(word) {
    if (!defsMap) return null;
    return resolveDefinitionInMap(word, defsMap);
  }

  function checkWord(rawInput, ctx = {}) {
    return evaluateWordCheck(rawInput, {
      dict: ctx.dict || null,
      defsMap,
      specimenMap: ctx.specimenMap || null,
    });
  }

  return {
    ensureLoaded,
    onReady,
    isReady: () => Boolean(defsMap),
    isLoading: () => Boolean(loadPromise || decodePromise),
    isRequested: () => scriptRequested || Boolean(defsMap),
    getTimeoutMs: () => settleTimeoutMs,
    getCount: () => (defsMap ? defsMap.size : 0),
    getDecodeMs: () => decodeMs,
    getError: () => loadError,
    lookup,
    checkWord,
  };
}

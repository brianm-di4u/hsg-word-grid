#!/usr/bin/env node
// Comprehensive local-authenticity, ENABLE-validity, conflict-ban, and Owner Decision 52
// release-gate checker for Quartz Scramble (hsg-word-grid).
// Authoritative spec: WF-1 §2/§5, WF-3 §3, WF-6 ERR-05 & OQ-WF6-02, CD-WF1-05/11, CD-WF2-11.
// Runs 100% repo-locally (offline, zero external network calls, works with HSG_WORKSPACE unset).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPECIMEN_CONFIG } from '../src/js/config.js';
import { BLOCKED, has, loadDict } from '../src/js/dict.js';

export const ALLOWED_STAMPS = Object.freeze([
  'quartz-point',
  'druse-cluster',
  'novaculite-blade',
  'tufa-terrace',
  'steam-plume',
  'pine-cone',
  'sluice-box',
  'stone-arch',
]);

export const EXPECTED_TRAY_VIGNETTES = Object.freeze({
  geology: 'tray-geology.webp',
  springs: 'tray-springs.webp',
  forest: 'tray-forest.webp',
  history: 'tray-history.webp',
});

export const BANNED_GENERIC_FILLER = Object.freeze(
  new Set(['HOT', 'MUD', 'WET', 'SUN', 'DRY', 'BIG', 'OLD', 'RED', 'TOP', 'LOW', 'SPA', 'OAK', 'DAM', 'FOG']),
);

const WHISPER_LENGTH_CLUE_PATTERNS = [
  /\b\d+\s*-?\s*letter\b/i,
  /\bletters?\b/i,
  /\b\d+\s*-?\s*char(?:acter)?s?\b/i,
  /_{2,}/,
  /\b[A-Z]\s*_\s*[A-Z]\b/,
];

const BANNED_COPY_RULES = [
  { id: 'creek_arch_1882_83', re: /\b1882\s*[-–—]\s*8[34]\b/i, reason: 'unhedged Hot Springs Creek Arch conflict year (use "enclosed under Central Avenue in the 1880s")' },
  { id: 'creek_arch_1886', re: /\b1886\b/, reason: 'unhedged Hot Springs Creek Arch conflict year 1886 (use "enclosed under Central Avenue in the 1880s")' },
  { id: 'music_mtn_1405', re: /\b1,?405\b/, reason: 'unhedged Music Mountain conflict elevation 1,405 ft (use "Sunset Trail\'s high ridge on Music Mountain")' },
  { id: 'music_mtn_1418', re: /\b1,?418\b/, reason: 'unhedged Music Mountain conflict elevation 1,418 ft (use "Sunset Trail\'s high ridge on Music Mountain")' },
  { id: 'wrong_state_mineral_1976', re: /\b1976\b/, reason: 'erroneous 1976 state mineral year (official Act 128 was signed Feb. 22, 1967)' },
  { id: 'false_amethyst', re: /\bamethyst\b/i, reason: 'CD-WF1-11 forbids claiming natural Arkansas amethyst (Mount Ida yields clear quartz)' },
  { id: 'commercial_trademark', re: /\b(boggle|scrabble|wordle)\b/i, reason: 'CD-WF1-01 forbids commercial game names' },
  {
    id: 'mount_ida_garland_county',
    re: /(?:Mount\s+Ida[^.<>\n;!?]{0,60}Garland\s+County|Garland\s+County[^.<>\n;!?]{0,60}Mount\s+Ida)/i,
    reason: 'Mount Ida is the county seat of Montgomery County, AR (not Garland County; OQ-WF6-08)',
  },
];

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function hasUnnegatedVolcanic(text) {
  const s = String(text || '');
  const re = /\bvolcanic\b/gi;
  let m;
  while ((m = re.exec(s)) !== null) {
    const before = s.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
    if (!/(non-|not\s+|never\s+)$/.test(before)) {
      return true;
    }
  }
  return false;
}

export function isBlocklisted(word, blocklist) {
  const w = String(word || '').trim().toUpperCase();
  if (!w || !blocklist) return false;
  if (blocklist instanceof Set) return blocklist.has(w);
  if (blocklist.exact?.has?.(w)) return true;
  const stems = blocklist.stems;
  if (Array.isArray(stems)) {
    for (let i = 0; i < stems.length; i++) {
      if (w.startsWith(stems[i])) return true;
    }
  }
  return false;
}

export function loadBlocklist(rootDir) {
  const blPath = path.join(rootDir, 'data/blocklist.txt');
  const exact = new Set(BLOCKED);
  const stemSet = new Set();
  if (fs.existsSync(blPath)) {
    for (const rawLine of fs.readFileSync(blPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (/^stem\s*:/i.test(line)) {
        const stem = line.slice(line.indexOf(':') + 1).trim().toUpperCase();
        if (stem) stemSet.add(stem);
      } else {
        exact.add(line.toUpperCase());
      }
    }
  }
  const stems = [...stemSet];
  return {
    exact,
    stems,
    isBlocked(word) {
      return isBlocklisted(word, { exact, stems });
    },
  };
}

function stripHtmlNonCopy(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');
}

function stripJsComments(source) {
  const s = String(source || '');
  let out = '';
  let i = 0;
  let quote = null;
  while (i < s.length) {
    const ch = s[i];
    const next = s[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < s.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export function auditUiRegionalCopy(rootDir, opts = {}) {
  const errors = [];
  const files = Array.isArray(opts.uiFiles)
    ? opts.uiFiles
    : [
        { label: 'src/index.html', relPath: 'src/index.html', kind: 'html' },
        { label: 'src/js/ui.js', relPath: 'src/js/ui.js', kind: 'js' },
      ];

  let auditedCount = 0;
  for (const entry of files) {
    let raw = entry.text;
    const label = entry.label || entry.relPath || 'ui-copy';
    if (raw == null && entry.relPath) {
      const fullPath = path.join(rootDir, entry.relPath);
      if (!fs.existsSync(fullPath)) {
        errors.push(`${label}: missing UI copy file for regional locality audit`);
        continue;
      }
      raw = fs.readFileSync(fullPath, 'utf8');
    }
    if (typeof raw !== 'string') continue;
    auditedCount++;

    const kind = entry.kind || (label.endsWith('.html') ? 'html' : 'js');
    const clean = kind === 'html' ? stripHtmlNonCopy(raw) : stripJsComments(raw);
    for (const rule of BANNED_COPY_RULES) {
      if (rule.re.test(clean)) {
        errors.push(`${label}: banned regional/copy pattern [${rule.id}] — ${rule.reason}`);
      }
    }
    if (hasUnnegatedVolcanic(clean)) {
      errors.push(`${label}: un-negated "volcanic" claim (Hot Springs thermal springs are non-volcanic)`);
    }
    if (kind === 'html' && /<head\b/i.test(raw)) {
      if (!/<meta\s+name=["']description["']\s+content=["'][^"']{12,}["']/i.test(raw)) {
        errors.push(`${label}: missing non-empty <meta name="description"> tag in <head> (W6-S6-07)`);
      }
    }
  }
  return { ok: errors.length === 0, errors, auditedCount };
}

export async function checkFacts(opts = {}) {
  const rootDir = opts.rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const release = Boolean(opts.release);
  const errors = [];
  const warnings = [];

  const specPath = path.join(rootDir, 'data/specimens.json');
  let specData = opts.specData;
  if (!specData) {
    if (!fs.existsSync(specPath)) {
      errors.push('data/specimens.json is missing');
      return { ok: false, errors, warnings, stats: null };
    }
    try {
      specData = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    } catch (e) {
      errors.push(`data/specimens.json failed to parse: ${e.message}`);
      return { ok: false, errors, warnings, stats: null };
    }
  }

  let dict = opts.dict;
  if (!dict) {
    const dictPath = path.join(rootDir, 'data/dict.b64.txt');
    if (!fs.existsSync(dictPath)) {
      errors.push('data/dict.b64.txt is missing — run node tools/build-dict.mjs');
      return { ok: false, errors, warnings, stats: null };
    }
    dict = await loadDict(fs.readFileSync(dictPath, 'utf8').trim());
  }

  const blocklist = opts.blocklist || loadBlocklist(rootDir);

  // 1. Top-level format, stamps, and 4 trays parity with SPECIMEN_CONFIG
  if (specData.format !== 'hsg-word-grid-specimens-v1') {
    errors.push(`specimens.json format must be "hsg-word-grid-specimens-v1", got "${specData.format}"`);
  }

  const allowedStampSet = new Set(ALLOWED_STAMPS);
  if (!Array.isArray(specData.stamps) || specData.stamps.length !== ALLOWED_STAMPS.length) {
    errors.push(`specimens.json must declare exactly ${ALLOWED_STAMPS.length} monochrome stamps`);
  } else {
    for (const s of ALLOWED_STAMPS) {
      if (!specData.stamps.includes(s)) errors.push(`specimens.json missing canonical stamp "${s}"`);
    }
  }

  const trays = Array.isArray(specData.trays) ? specData.trays : [];
  if (trays.length !== SPECIMEN_CONFIG.traysCount) {
    errors.push(`Expected ${SPECIMEN_CONFIG.traysCount} trays, got ${trays.length}`);
  }
  const trayById = new Map();
  for (const cfgTray of SPECIMEN_CONFIG.trays) {
    const found = trays.find((t) => t && t.id === cfgTray.id);
    if (!found) {
      errors.push(`Missing tray "${cfgTray.id}" in data/specimens.json`);
      continue;
    }
    trayById.set(found.id, found);
    if (found.serialPrefix !== cfgTray.serialPrefix) {
      errors.push(`Tray "${found.id}" serialPrefix "${found.serialPrefix}" !== "${cfgTray.serialPrefix}"`);
    }
    if (found.vignette !== EXPECTED_TRAY_VIGNETTES[cfgTray.id]) {
      errors.push(`Tray "${found.id}" vignette "${found.vignette}" !== "${EXPECTED_TRAY_VIGNETTES[cfgTray.id]}"`);
    }
  }

  // 2. Cards count (28 = 4 x 7), IDs, notes, habitatWhispers, sources, words, conflict bans
  const cards = Array.isArray(specData.cards) ? specData.cards : [];
  if (cards.length !== SPECIMEN_CONFIG.totalCards) {
    errors.push(`Expected exactly ${SPECIMEN_CONFIG.totalCards} Specimen cards, got ${cards.length}`);
  }

  const cardsByTray = new Map(SPECIMEN_CONFIG.trays.map((t) => [t.id, []]));
  const cardById = new Map();
  const wordToCard = new Map();
  const stampsUsed = new Set();
  let maxNoteWords = 0;
  let unreviewedCount = 0;

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!c || typeof c !== 'object') {
      errors.push(`Card index ${i} is not an object`);
      continue;
    }
    const cid = c.id || `card[${i}]`;
    if (cardById.has(cid)) {
      errors.push(`Duplicate card id "${cid}"`);
    } else {
      cardById.set(cid, c);
    }

    if (!cardsByTray.has(c.trayId)) {
      errors.push(`${cid}: unknown trayId "${c.trayId}"`);
    } else {
      cardsByTray.get(c.trayId).push(c);
    }

    if (typeof c.title !== 'string' || c.title.trim().length < 3 || c.title.trim().length > 60) {
      errors.push(`${cid}: invalid title "${c.title}"`);
    }

    const noteWC = countWords(c.note);
    if (noteWC > maxNoteWords) maxNoteWords = noteWC;
    if (noteWC === 0 || noteWC > SPECIMEN_CONFIG.cardMaxWords) {
      errors.push(`${cid}: note must be 1..${SPECIMEN_CONFIG.cardMaxWords} words, got ${noteWC}`);
    }

    const whisperWC = countWords(c.habitatWhisper);
    if (whisperWC < 5 || whisperWC > 8) {
      errors.push(`${cid}: habitatWhisper must be 5..8 words, got ${whisperWC} ("${c.habitatWhisper}")`);
    }
    for (const pat of WHISPER_LENGTH_CLUE_PATTERNS) {
      if (pat.test(String(c.habitatWhisper || ''))) {
        errors.push(`${cid}: habitatWhisper leaks word-length clue ("${c.habitatWhisper}") (CD-WF2-11)`);
      }
    }

    if (!allowedStampSet.has(c.stampId)) {
      errors.push(`${cid}: invalid stampId "${c.stampId}"`);
    } else {
      stampsUsed.add(c.stampId);
    }

    if (typeof c.source !== 'string' || c.source.trim().length < 4) {
      errors.push(`${cid}: missing verified source citation`);
    }
    if (typeof c.sourceUrl !== 'string' || !/^https:\/\/[^\s]+$/i.test(c.sourceUrl.trim())) {
      errors.push(`${cid}: sourceUrl must be a valid https:// URL, got "${c.sourceUrl}"`);
    }

    if (typeof c.ownerReviewed !== 'boolean') {
      errors.push(`${cid}: ownerReviewed must be boolean`);
    } else if (c.ownerReviewed !== true) {
      unreviewedCount++;
    }

    // Conflict-figure, falsehood & trademark scan across title + note + habitatWhisper
    const copyText = `${c.title || ''}\n${c.note || ''}\n${c.habitatWhisper || ''}`;
    for (const rule of BANNED_COPY_RULES) {
      if (rule.re.test(copyText)) {
        errors.push(`${cid}: banned copy pattern [${rule.id}] — ${rule.reason}`);
      }
    }
    if (hasUnnegatedVolcanic(copyText)) {
      errors.push(`${cid}: un-negated "volcanic" claim (Hot Springs thermal springs are non-volcanic)`);
    }

    // Word triggers check: 100% ENABLE, zero blocklist, zero 3L/generic filler, >= 1 4-5L trigger
    if (!Array.isArray(c.words) || c.words.length === 0) {
      errors.push(`${cid}: words array must be non-empty`);
    } else {
      let hasAccessible4or5L = false;
      for (const rawW of c.words) {
        if (typeof rawW !== 'string' || !/^[A-Z]+$/.test(rawW)) {
          errors.push(`${cid}: word "${rawW}" must be uppercase ASCII A-Z`);
          continue;
        }
        if (rawW.length < 4 || BANNED_GENERIC_FILLER.has(rawW)) {
          errors.push(`${cid}: word "${rawW}" violates zero 3L/generic-filler rule (ERR-05)`);
        }
        if (rawW.length === 4 || rawW.length === 5) {
          hasAccessible4or5L = true;
        }
        if (wordToCard.has(rawW)) {
          errors.push(`${cid}: duplicate Specimen trigger word "${rawW}" (already on ${wordToCard.get(rawW)})`);
        } else {
          wordToCard.set(rawW, cid);
        }
        if (!has(dict, rawW)) {
          errors.push(`${cid}: trigger word "${rawW}" is NOT in packed ENABLE DAWG (CD-WF1-05)`);
        }
        if (isBlocklisted(rawW, blocklist)) {
          errors.push(`${cid}: trigger word "${rawW}" is in data/blocklist.txt / BLOCKED`);
        }
      }
      if (!hasAccessible4or5L) {
        errors.push(`${cid}: card lacks an accessible 4-5 letter regional trigger word (ERR-05)`);
      }
    }
  }

  // Exact 4 trays x 7 sequential IDs check
  for (const cfgTray of SPECIMEN_CONFIG.trays) {
    const list = cardsByTray.get(cfgTray.id) || [];
    if (list.length !== SPECIMEN_CONFIG.cardsPerTray) {
      errors.push(`Tray "${cfgTray.id}" must have exactly ${SPECIMEN_CONFIG.cardsPerTray} cards, got ${list.length}`);
    }
    for (let n = 1; n <= SPECIMEN_CONFIG.cardsPerTray; n++) {
      const expectedId = `${cfgTray.serialPrefix}-${String(n).padStart(2, '0')}`;
      if (!cardById.has(expectedId)) {
        errors.push(`Missing expected sequential Specimen card ID "${expectedId}"`);
      }
    }
  }

  // All 8 monochrome stamps must be utilized across the 28 cards
  for (const s of ALLOWED_STAMPS) {
    if (!stampsUsed.has(s)) {
      errors.push(`Monochrome stamp "${s}" is unused across the 28 Specimen cards`);
    }
  }

  // Unique word count within canonical 140..180 envelope (ERR-05)
  if (
    wordToCard.size < SPECIMEN_CONFIG.lexiconMinWords ||
    wordToCard.size > SPECIMEN_CONFIG.lexiconMaxWords
  ) {
    errors.push(
      `Unique Specimen word count ${wordToCard.size} outside required ${SPECIMEN_CONFIG.lexiconMinWords}..${SPECIMEN_CONFIG.lexiconMaxWords} range`,
    );
  }

  // Anchored verified local claims (OQ-WF6-02)
  const gq01 = cardById.get('AR-GQ-01');
  if (gq01) {
    const t = String(gq01.note || '');
    if (!/Act\s+128/i.test(t) || !/\b1967\b/.test(t) || !/clear\s+quartz/i.test(t)) {
      errors.push('AR-GQ-01 must cite Act 128, 1967, and clear quartz');
    }
  }
  const vh01 = cardById.get('AR-VH-01');
  if (vh01 && !String(vh01.note || '').includes('enclosed under Central Avenue in the 1880s')) {
    errors.push('AR-VH-01 must use non-conflicted phrasing "enclosed under Central Avenue in the 1880s" (OQ-WF6-02)');
  }
  const of02 = cardById.get('AR-OF-02');
  if (of02 && !String(of02.note || '').includes("Sunset Trail's high ridge on Music Mountain")) {
    errors.push('AR-OF-02 must use non-conflicted phrasing "Sunset Trail\'s high ridge on Music Mountain" (OQ-WF6-02)');
  }
  const ts02 = cardById.get('AR-TS-02');
  if (ts02 && !/non-volcanic/i.test(String(ts02.note || ''))) {
    errors.push('AR-TS-02 must explicitly state that the thermal springs are non-volcanic');
  }
  const vh07 = cardById.get('AR-VH-07');
  if (vh07 && !/\blegend\b/i.test(String(vh07.note || ''))) {
    errors.push('AR-VH-07 must explicitly label de Soto tales as legend');
  }

  // 3. Verify research/town-content.md exists and indexes all 28 card IDs
  let townText = opts.townContentText;
  if (townText == null) {
    const townPath = path.join(rootDir, 'research/town-content.md');
    if (!fs.existsSync(townPath)) {
      errors.push('research/town-content.md is missing');
    } else {
      townText = fs.readFileSync(townPath, 'utf8');
    }
  }
  if (typeof townText === 'string') {
    for (const cid of cardById.keys()) {
      if (!townText.includes(cid)) {
        errors.push(`research/town-content.md does not reference Specimen card "${cid}"`);
      }
    }
  }

  // 3b. Regional locality & banned-copy audit across shipped HTML/UI copy (W6-S6-07, OQ-WF6-08)
  const uiAudit = auditUiRegionalCopy(rootDir, { uiFiles: opts.uiFiles });
  for (const e of uiAudit.errors) errors.push(e);

  // 4. Owner Decision 52 pre-ship release gate
  if (release && unreviewedCount > 0) {
    errors.push(`--release gate FAILED (Owner Decision 52): ${unreviewedCount}/${cards.length} cards lack ownerReviewed: true`);
  } else if (!release && unreviewedCount > 0) {
    warnings.push(`${unreviewedCount}/${cards.length} cards pending owner review (ownerReviewed: false; --release will block until approved)`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      cards: cards.length,
      trays: trays.length,
      uniqueWords: wordToCard.size,
      maxNoteWords,
      stampsUsed: stampsUsed.size,
      unreviewedCount,
      blocklistExact: blocklist instanceof Set ? blocklist.size : (blocklist.exact?.size || 0),
      blocklistStems: blocklist instanceof Set ? 0 : (blocklist.stems?.length || 0),
      uiFilesAudited: uiAudit.auditedCount,
      release,
    },
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const release = process.argv.includes('--release');
  const res = await checkFacts({ release });
  if (!res.ok) {
    for (const e of res.errors) console.error('FAIL check-facts:', e);
    process.exit(1);
  }
  const s = res.stats;
  console.log(
    `ok check-facts (${s.cards} cards, ${s.trays} trays, ${s.uniqueWords} unique ENABLE words, maxNote=${s.maxNoteWords}w, stamps=${s.stampsUsed}/8, blocklist=${s.blocklistExact}exact+${s.blocklistStems}stems, uiFiles=${s.uiFilesAudited}, unreviewed=${s.unreviewedCount}${release ? ', release mode' : ''})`,
  );
}

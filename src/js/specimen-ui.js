// 4-Tray Wooden Specimen Case (S04), 8 Modular Inline SVG Stamps (<= 4 KB total),
// Collapsible Field Record Career Ledger & Offline Spoiler-Free Daily Share (W3-S4-06).
// Authoritative spec: WF-2 §4/§5, WF-5 §2/§4, WF-6 ERR-10, CD-WF1-14, CD-WF2-11, CD-WF5-04/05/06.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { ASSAY_RANKS, RIVAL_IDS, RIVALS, SPECIMEN_CONFIG } from './config.js';
import { gameClock } from './clock.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// 8 Bold Monochrome Inline SVG Crystal & Ouachita Landmark Stamps (strictly <= 4 KB combined).
// IDs match data/specimens.json `stamps[]` 1:1.
export const SPECIMEN_STAMPS = Object.freeze({
  'quartz-point': Object.freeze([
    ['polygon', { points: '12,2 17,8 16,21 8,21 7,8' }],
    ['line', { x1: '12', y1: '2', x2: '12', y2: '21' }],
    ['polyline', { points: '7,8 12,11 17,8' }],
  ]),
  'druse-cluster': Object.freeze([
    ['polygon', { points: '12,3 15,8 14,19 10,19 9,8' }],
    ['polygon', { points: '6,9 9,11 9,19 5,19 4,13' }],
    ['polygon', { points: '18,8 20,12 19,19 15,19 15,11' }],
    ['line', { x1: '3', y1: '21', x2: '21', y2: '21' }],
  ]),
  'novaculite-blade': Object.freeze([
    ['path', { d: 'M12 2L17 9L15 19L12 22L9 19L7 9Z' }],
    ['line', { x1: '12', y1: '4', x2: '12', y2: '19' }],
    ['path', { d: 'M9 11L12 13L15 11' }],
  ]),
  'tufa-terrace': Object.freeze([
    ['path', { d: 'M4 8Q12 6 20 8' }],
    ['path', { d: 'M3 13Q12 11 21 13' }],
    ['path', { d: 'M4 18Q12 16 20 18' }],
    ['path', { d: 'M7 8V13M17 8V13M9 13V18M15 13V18' }],
  ]),
  'steam-plume': Object.freeze([
    ['path', { d: 'M4 19Q12 16 20 19' }],
    ['path', { d: 'M8 15C6.5 12 9.5 10 8 6' }],
    ['path', { d: 'M12 14C10.5 11 13.5 8.5 12 4' }],
    ['path', { d: 'M16 15C14.5 12 17.5 10 16 6' }],
  ]),
  'pine-cone': Object.freeze([
    ['path', { d: 'M12 3C16 6 17.5 11 16 17C14.8 20 13.2 21 12 21C10.8 21 9.2 20 8 17C6.5 11 8 6 12 3Z' }],
    ['path', { d: 'M8.5 10L12 13L15.5 10M8 14.5L12 17.5L16 14.5' }],
    ['line', { x1: '12', y1: '3', x2: '12', y2: '21' }],
  ]),
  'sluice-box': Object.freeze([
    ['polygon', { points: '3,7 19,11 19,18 3,14' }],
    ['line', { x1: '8', y1: '8.3', x2: '8', y2: '15.2' }],
    ['line', { x1: '13', y1: '9.5', x2: '13', y2: '16.5' }],
    ['path', { d: 'M19 14L22 15.5' }],
  ]),
  'stone-arch': Object.freeze([
    ['path', { d: 'M3 20H21' }],
    ['path', { d: 'M5 20V11A7 7 0 0 1 19 11V20' }],
    ['path', { d: 'M9 20V13A3 3 0 0 1 15 13V20' }],
    ['line', { x1: '12', y1: '4', x2: '12', y2: '7' }],
  ]),
});

export const SPECIMEN_STAMP_IDS = Object.freeze(Object.keys(SPECIMEN_STAMPS));

export const RELAXED_UPGRADE_HINT = 'Claim live in a timed dig to upgrade to a Field-Assayed seal.';

const TRAY_VIGNETTE_SHAPES = Object.freeze({
  geology: 'M0 78L52 46L108 62L168 32L232 58L320 40V90H0Z',
  springs: 'M0 74Q80 56 160 70T320 64V90H0Z',
  forest: 'M0 80L38 48L72 68L116 36L164 66L212 40L264 66L320 44V90H0Z',
  history: 'M0 80H50V46A34 34 0 0 1 118 46V80H194V44A34 34 0 0 1 262 44V80H320V90H0Z',
});

const SOLO_BUCKET_LABELS = Object.freeze([
  ['4x4_120s', '4×4 · 2m'],
  ['4x4_180s', '4×4 · 3m'],
  ['4x4_300s', '4×4 · 5m'],
  ['5x5_120s', '5×5 · 2m'],
  ['5x5_180s', '5×5 · 3m'],
  ['5x5_300s', '5×5 · 5m'],
]);

const RANK_LABEL_BY_ID = Object.freeze(
  Object.fromEntries(ASSAY_RANKS.map((r) => [r.id, r.label])),
);

export function renderStampSvgMarkup(stampId, opts = {}) {
  const id = SPECIMEN_STAMPS[stampId] ? stampId : 'quartz-point';
  const shapes = SPECIMEN_STAMPS[id];
  const cls = opts.className ? ` class="${opts.className}"` : '';
  const body = shapes
    .map(([tag, attrs]) => {
      const pairs = Object.entries(attrs)
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ');
      return `<${tag} ${pairs}/>`;
    })
    .join('');
  return `<svg${cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function getSpecimenStampsTotalBytes() {
  let total = 0;
  for (let i = 0; i < SPECIMEN_STAMP_IDS.length; i++) {
    total += renderStampSvgMarkup(SPECIMEN_STAMP_IDS[i]).length;
  }
  return total;
}

function buildStampSvgElement(doc, stampId, className = 'specimen-stamp') {
  const id = SPECIMEN_STAMPS[stampId] ? stampId : 'quartz-point';
  const shapes = SPECIMEN_STAMPS[id];
  const mkSvg = (tag) => (doc.createElementNS ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag));
  const svg = mkSvg('svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-stamp-id', id);
  for (let i = 0; i < shapes.length; i++) {
    const [tag, attrs] = shapes[i];
    const el = mkSvg(tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

function buildSpriteUse(doc, href, className = 'ico ico--xs') {
  const mkSvg = (tag) => (doc.createElementNS ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag));
  const svg = mkSvg('svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = mkSvg('use');
  use.setAttribute('href', href);
  svg.appendChild(use);
  return svg;
}

function buildTrayVignetteFallback(doc, trayId) {
  const mkSvg = (tag) => (doc.createElementNS ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag));
  const svg = mkSvg('svg');
  svg.setAttribute('class', 'tray-banner__svg');
  svg.setAttribute('viewBox', '0 0 320 90');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.setAttribute('aria-hidden', 'true');
  const bg = mkSvg('rect');
  bg.setAttribute('width', '320');
  bg.setAttribute('height', '90');
  bg.setAttribute('fill', '#18291D');
  svg.appendChild(bg);
  const path = mkSvg('path');
  path.setAttribute('d', TRAY_VIGNETTE_SHAPES[trayId] || TRAY_VIGNETTE_SHAPES.geology);
  path.setAttribute('fill', '#263B28');
  svg.appendChild(path);
  const line = mkSvg('line');
  line.setAttribute('x1', '0');
  line.setAttribute('y1', '82');
  line.setAttribute('x2', '320');
  line.setAttribute('y2', '82');
  line.setAttribute('stroke', '#8C7652');
  line.setAttribute('stroke-width', '1.5');
  svg.appendChild(line);
  return svg;
}

// ── Pure Telemetry & Model Helpers (Tested in Node) ──────────────────────────
export function computeSpecimenCounts(specimensMap = {}, totalCards = SPECIMEN_CONFIG.totalCards, filterIds = null) {
  const src = specimensMap && typeof specimensMap === 'object' ? specimensMap : {};
  let collected = 0;
  let fieldAssayed = 0;
  let relaxedOnly = 0;
  const keys = filterIds ? filterIds : Object.keys(src);
  for (let i = 0; i < keys.length; i++) {
    const rec = src[keys[i]];
    if (!rec || (Number(rec.count) || 0) <= 0) continue;
    collected++;
    if (rec.seal === SPECIMEN_CONFIG.seals.fieldAssayed) fieldAssayed++;
    else relaxedOnly++;
  }
  const total = Math.max(1, Math.floor(Number(totalCards) || SPECIMEN_CONFIG.totalCards));
  return Object.freeze({ collected, fieldAssayed, relaxedOnly, total });
}

export function formatSpecimenTelemetry(specimensMap = {}, totalCards = SPECIMEN_CONFIG.totalCards) {
  const c = computeSpecimenCounts(specimensMap, totalCards);
  return `${c.collected}/${c.total} Collected · ${c.fieldAssayed} Field-Assayed`;
}

// Strictly builds card display data guaranteeing ZERO word-length clues / ZERO trigger words on locked cards (CD-WF2-11).
export function buildSpecimenCardViewModel(card, saveRecord = null) {
  const unlocked = Boolean(saveRecord && (Number(saveRecord.count) || 0) > 0);
  const stampId = SPECIMEN_STAMPS[card?.stampId] ? card.stampId : 'quartz-point';
  if (!unlocked) {
    return Object.freeze({
      id: String(card?.id || ''),
      trayId: String(card?.trayId || 'geology'),
      stampId,
      unlocked: false,
      title: 'Undiscovered Specimen',
      habitatWhisper: String(card?.habitatWhisper || 'Hidden inside Ouachita quartz seams'),
      seal: null,
      sealLabel: 'Locked',
      count: 0,
      roots: Object.freeze([]),
      note: '',
      source: '',
      upgradeHint: '',
    });
  }
  const isFieldAssayed = saveRecord.seal === SPECIMEN_CONFIG.seals.fieldAssayed;
  const roots = Array.isArray(saveRecord.roots) ? Object.freeze([...saveRecord.roots]) : Object.freeze([]);
  return Object.freeze({
    id: String(card?.id || ''),
    trayId: String(card?.trayId || 'geology'),
    stampId,
    unlocked: true,
    title: String(card?.title || card?.id || ''),
    habitatWhisper: String(card?.habitatWhisper || ''),
    seal: isFieldAssayed ? SPECIMEN_CONFIG.seals.fieldAssayed : SPECIMEN_CONFIG.seals.relaxedStudy,
    sealLabel: isFieldAssayed ? 'Field-Assayed' : 'Relaxed Study',
    count: Math.max(1, Math.floor(Number(saveRecord.count) || 1)),
    roots,
    note: String(card?.note || ''),
    source: String(card?.source || ''),
    upgradeHint: isFieldAssayed ? '' : RELAXED_UPGRADE_HINT,
  });
}

function summarizeDailyBucket(bucket) {
  const entries = bucket && typeof bucket === 'object' ? Object.values(bucket) : [];
  let bestScore = 0;
  let bestRank = null;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e) continue;
    const sc = Math.max(0, Math.floor(Number(e.score) || 0));
    if (sc >= bestScore) {
      bestScore = sc;
      if (e.rank) bestRank = e.rank;
    }
  }
  return { count: entries.length, bestScore, bestRank };
}

export function buildFieldRecordModel(saveState = {}) {
  const s = saveState && typeof saveState === 'object' ? saveState : {};
  const career = s.career || {};
  const streak = s.dailyStreak || {};
  const rivalsState = s.rivals || {};
  const soloQuartz = s.solo_quartz || {};
  const soloClassic = s.solo_classic || {};
  const dailyOff = summarizeDailyBucket(s.daily_official);
  const dailyCls = summarizeDailyBucket(s.daily_classic);
  const relaxed = s.relaxed || {};

  const rivals = RIVAL_IDS.map((id) => {
    const meta = RIVALS[id];
    const rec = rivalsState[id] || {};
    const wins = Math.max(0, Math.floor(Number(rec.wins) || 0));
    const losses = Math.max(0, Math.floor(Number(rec.losses) || 0));
    const ties = Math.max(0, Math.floor(Number(rec.ties) || 0));
    const hasMargin = rec.bestMargin !== null && rec.bestMargin !== undefined && Number.isFinite(Number(rec.bestMargin));
    const bestMargin = hasMargin ? Math.trunc(Number(rec.bestMargin)) : null;
    return Object.freeze({
      id,
      name: meta.name,
      tier: meta.tier,
      wins,
      losses,
      ties,
      recordText: `${wins}-${losses}-${ties}`,
      marginText: bestMargin === null ? '—' : `${bestMargin >= 0 ? '+' : ''}${bestMargin}`,
    });
  });

  const bests = [];
  for (const [bucketKey, label] of SOLO_BUCKET_LABELS) {
    const q = soloQuartz[bucketKey];
    if (q && q.roundsPlayed > 0) {
      bests.push(Object.freeze({
        group: 'Solo · Glowing Quartz',
        label,
        scoreText: `${q.bestScore} pts`,
        detailText: q.bestRank ? (RANK_LABEL_BY_ID[q.bestRank] || q.bestRank) : `${q.bestWordCount} words`,
      }));
    }
    const c = soloClassic[bucketKey];
    if (c && c.roundsPlayed > 0) {
      bests.push(Object.freeze({
        group: 'Solo · Pure Classic',
        label,
        scoreText: `${c.bestScore} pts`,
        detailText: c.bestRank ? (RANK_LABEL_BY_ID[c.bestRank] || c.bestRank) : `${c.bestWordCount} words`,
      }));
    }
  }
  if (dailyOff.count > 0) {
    bests.push(Object.freeze({
      group: 'Daily Dig · Glowing Quartz',
      label: `${dailyOff.count} ${dailyOff.count === 1 ? 'day' : 'days'}`,
      scoreText: `${dailyOff.bestScore} pts`,
      detailText: dailyOff.bestRank ? (RANK_LABEL_BY_ID[dailyOff.bestRank] || dailyOff.bestRank) : 'Official',
    }));
  }
  if (dailyCls.count > 0) {
    bests.push(Object.freeze({
      group: 'Daily Dig · Pure Classic',
      label: `${dailyCls.count} ${dailyCls.count === 1 ? 'day' : 'days'}`,
      scoreText: `${dailyCls.bestScore} pts`,
      detailText: dailyCls.bestRank ? (RANK_LABEL_BY_ID[dailyCls.bestRank] || dailyCls.bestRank) : 'Official',
    }));
  }
  if ((Number(relaxed.completedTrays) || 0) > 0) {
    bests.push(Object.freeze({
      group: 'Relaxed Study',
      label: `${Math.floor(Number(relaxed.completedTrays) || 0)} trays`,
      scoreText: `${Math.round(Number(relaxed.bestHarvestPct) || 0)}%`,
      detailText: 'Best Harvest',
    }));
  }

  return Object.freeze({
    longestWord: typeof career.longestWord === 'string' && career.longestWord ? career.longestWord : '—',
    bestBridgeScore: Math.max(0, Math.floor(Number(career.bestBridgeScore) || 0)),
    totalWords: Math.max(0, Math.floor(Number(career.totalWords) || 0)),
    currentDailyStreak: Math.max(0, Math.floor(Number(streak.current) || 0)),
    bestDailyStreak: Math.max(0, Math.floor(Number(streak.best) || 0)),
    rivals: Object.freeze(rivals),
    bests: Object.freeze(bests),
  });
}

// ── 1-Tap Offline Spoiler-Free Daily Dig Share Formatter (ERR-10) ────────────
// Zero board letters, zero claimed/missed word spoilers, zero URLs / zero network calls.
export function formatDailyShareText(summary = {}) {
  const dateStr = String(summary.dateStr || '').trim() || 'Today';
  const ruleset = summary.ruleset === 'classic' ? 'classic' : 'quartz';
  const rulesetLabel = ruleset === 'classic' ? 'Pure Classic (1×)' : 'Glowing Quartz';
  const statusTag = summary.isPractice ? 'Practice (Unranked)' : 'Official';
  const score = Math.max(0, Math.floor(Number(summary.score) || 0));
  const rankLabel =
    typeof summary.rankLabel === 'string' && summary.rankLabel
      ? summary.rankLabel
      : summary.rank && summary.rank.label
        ? summary.rank.label
        : 'Unranked';
  const wordsCount = Math.max(0, Math.floor(Number(summary.wordCount) || 0));
  const veinWords = Math.max(0, Math.floor(Number(summary.veinWordCount) || 0));
  const bridgeWords = Math.max(0, Math.floor(Number(summary.bridgeWordCount) || 0));
  const specimens = Math.max(0, Math.floor(Number(summary.specimenCount) || 0));
  const streak = Math.max(0, Math.floor(Number(summary.dailyStreak) || 0));

  const lines = [
    `Quartz Scramble · Daily Dig ${dateStr}`,
    `4×4 · 3m · ${rulesetLabel} · ${statusTag}`,
    `Score: ${score} · Assay Rank: ${rankLabel}`,
  ];
  const statParts = [`Words: ${wordsCount}`];
  if (ruleset !== 'classic') {
    statParts.push(`Veins: ${veinWords}`);
    statParts.push(`3× Bridges: ${bridgeWords}`);
  }
  statParts.push(`Specimens: ✦ ${specimens}`);
  lines.push(statParts.join(' · '));
  if (!summary.isPractice && streak > 0) {
    lines.push(`Daily Streak: ${streak} ${streak === 1 ? 'day' : 'days'}`);
  }
  return lines.join('\n');
}

export async function copyTextOffline(text, env = {}) {
  const payload = String(text || '');
  const nav = env.navigator !== undefined ? env.navigator : (typeof navigator !== 'undefined' ? navigator : null);
  const doc = env.document !== undefined ? env.document : (typeof document !== 'undefined' ? document : null);

  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(payload);
      return { ok: true, method: 'clipboard', text: payload };
    } catch {
      // Fall through to offline textarea fallback
    }
  }
  if (doc && doc.createElement && doc.body && typeof doc.body.appendChild === 'function') {
    try {
      const ta = doc.createElement('textarea');
      ta.value = payload;
      ta.setAttribute('readonly', '');
      ta.setAttribute('style', 'position:fixed;left:-9999px;top:0;opacity:0');
      doc.body.appendChild(ta);
      if (typeof ta.select === 'function') ta.select();
      const copied = typeof doc.execCommand === 'function' ? Boolean(doc.execCommand('copy')) : false;
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return { ok: copied, method: 'execCommand', text: payload };
    } catch {
      return { ok: false, method: 'unavailable', text: payload };
    }
  }
  return { ok: false, method: 'unavailable', text: payload };
}

// ── DOM Controller for S04 Specimen Case & Collapsible Field Record ──────────
export function createSpecimenCaseController(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  const clk = options.clock || gameClock;
  const specimensData = options.specimensData || { trays: [], cards: [], stamps: SPECIMEN_STAMP_IDS };
  const getSaveState = typeof options.getSaveState === 'function' ? options.getSaveState : () => ({});
  const onTrayChange = typeof options.onTrayChange === 'function' ? options.onTrayChange : null;

  const trays = Array.isArray(specimensData.trays) ? specimensData.trays : [];
  const cards = Array.isArray(specimensData.cards) ? specimensData.cards : [];
  const cardsByTray = new Map();
  for (let i = 0; i < trays.length; i++) {
    cardsByTray.set(trays[i].id, []);
  }
  for (let i = 0; i < cards.length; i++) {
    const tid = cards[i].trayId || 'geology';
    if (!cardsByTray.has(tid)) cardsByTray.set(tid, []);
    cardsByTray.get(tid).push(cards[i]);
  }

  let activeTrayId = trays[0]?.id || 'geology';
  let recordExpanded = false;
  let expandedCardId = null;
  let copyTimerId = null;
  const unbinds = [];

  const $ = (id) => (doc?.getElementById ? doc.getElementById(id) : null);
  const mk = (tag, cls, text) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  };
  const clearKids = (el) => {
    if (!el) return;
    if (typeof el.replaceChildren === 'function') el.replaceChildren();
    else el.textContent = '';
  };

  function renderFieldRecord(save) {
    const panel = $('field-record-panel');
    const toggle = $('btn-field-record-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', recordExpanded ? 'true' : 'false');
    if (!panel) return;
    if (!recordExpanded) {
      panel.setAttribute('hidden', '');
      return;
    }
    panel.removeAttribute('hidden');
    if (!doc?.createElement) return;
    clearKids(panel);

    const model = buildFieldRecordModel(save);
    const kpiRow = mk('div', 'field-record__kpis');
    const kpis = [
      ['Longest Word', model.longestWord],
      ['Best 3× Bridge', model.bestBridgeScore > 0 ? `${model.bestBridgeScore} pts` : '—'],
      ['Total Words', String(model.totalWords)],
      ['Daily Streak', `${model.currentDailyStreak} (Best ${model.bestDailyStreak})`],
    ];
    for (let i = 0; i < kpis.length; i++) {
      const box = mk('div', 'fr-kpi');
      box.appendChild(mk('span', 'fr-kpi__lbl', kpis[i][0]));
      box.appendChild(mk('span', 'fr-kpi__val', kpis[i][1]));
      kpiRow.appendChild(box);
    }
    panel.appendChild(kpiRow);

    const rivalSec = mk('div', 'field-record__section');
    rivalSec.appendChild(mk('h3', 'field-record__title', 'Ouachita Rivals (W-L-T · Best Margin)'));
    const rivalList = mk('div', 'fr-rival-grid');
    for (let i = 0; i < model.rivals.length; i++) {
      const r = model.rivals[i];
      const row = mk('div', 'fr-rival-row');
      row.appendChild(mk('span', 'fr-rival-row__name', r.name));
      row.appendChild(mk('span', 'fr-rival-row__stat', `${r.recordText} · ${r.marginText}`));
      rivalList.appendChild(row);
    }
    rivalSec.appendChild(rivalList);
    panel.appendChild(rivalSec);

    const bestSec = mk('div', 'field-record__section');
    bestSec.appendChild(mk('h3', 'field-record__title', 'Personal Bests'));
    if (model.bests.length === 0) {
      bestSec.appendChild(mk('p', 'fr-empty', 'Complete a dig to record segregated personal bests here.'));
    } else {
      const bestList = mk('div', 'fr-best-list');
      for (let i = 0; i < model.bests.length; i++) {
        const b = model.bests[i];
        const row = mk('div', 'fr-best-row');
        row.appendChild(mk('span', 'fr-best-row__grp', `${b.group} · ${b.label}`));
        row.appendChild(mk('span', 'fr-best-row__val', `${b.scoreText} (${b.detailText})`));
        bestList.appendChild(row);
      }
      bestSec.appendChild(bestList);
    }
    panel.appendChild(bestSec);
  }

  function renderTrayCards(save) {
    const body = $('specimen-case-body');
    if (!body || !doc?.createElement) return;
    clearKids(body);

    const specSave = (save && save.specimens) || {};
    const trayMeta = trays.find((t) => t.id === activeTrayId) || trays[0] || { id: 'geology', label: 'Geology & Quartz', vignette: 'tray-geology.webp' };
    const trayCards = cardsByTray.get(trayMeta.id) || [];
    const trayCounts = computeSpecimenCounts(specSave, trayCards.length || 7, trayCards.map((c) => c.id));

    // Tray header banner with 16:9 vignette frame (Wave 3 lazy WebP slot + ?art=0 procedural SVG)
    const banner = mk('div', 'tray-banner');
    const vigWrap = mk('div', 'tray-banner__vignette');
    const img = mk('img', 'tray-banner__img');
    img.setAttribute('alt', '');
    img.setAttribute('data-art-vignette', trayMeta.vignette || '');
    img.setAttribute('hidden', '');
    vigWrap.appendChild(img);
    vigWrap.appendChild(buildTrayVignetteFallback(doc, trayMeta.id));
    banner.appendChild(vigWrap);

    const bInfo = mk('div', 'tray-banner__info');
    bInfo.appendChild(mk('h3', 'tray-banner__title', trayMeta.label));
    bInfo.appendChild(
      mk('p', 'tray-banner__sub', `${trayCounts.collected}/${trayCounts.total} Collected · ${trayCounts.fieldAssayed} Field-Assayed`),
    );
    banner.appendChild(bInfo);
    body.appendChild(banner);

    // Starter 1967 State Mineral frontispiece (NK-01) inside Geology tray
    if (trayMeta.id === 'geology') {
      const fp = mk('div', 'frontispiece-card');
      fp.appendChild(mk('span', 'mono-stamp', 'AR-STATE-1967'));
      fp.appendChild(mk('h3', 'frontispiece-card__title', 'Arkansas Clear Quartz — State Mineral'));
      fp.appendChild(
        mk(
          'p',
          'frontispiece-card__note',
          'Act 128 of Feb. 22, 1967 named clear Mount Ida quartz Arkansas’s official state mineral. Claim regional words live in timed digs to earn octagonal Field-Assayed seals.',
        ),
      );
      body.appendChild(fp);
    }

    const grid = mk('div', 'specimen-grid');
    for (let i = 0; i < trayCards.length; i++) {
      const card = trayCards[i];
      const vm = buildSpecimenCardViewModel(card, specSave[card.id] || null);
      const art = mk('article', vm.unlocked ? 'specimen-card specimen-card--unlocked' : 'specimen-card specimen-card--locked');
      art.setAttribute('data-card-id', vm.id);
      art.setAttribute('data-unlocked', vm.unlocked ? 'true' : 'false');

      if (!vm.unlocked) {
        const head = mk('div', 'specimen-card__head');
        const stampBox = mk('span', 'specimen-card__stamp specimen-card__stamp--silhouette');
        stampBox.appendChild(buildStampSvgElement(doc, vm.stampId, 'specimen-stamp'));
        head.appendChild(stampBox);

        const meta = mk('div', 'specimen-card__meta');
        const topRow = mk('div', 'specimen-card__toprow');
        topRow.appendChild(mk('span', 'mono-stamp', vm.id));
        const lockPill = mk('span', 'specimen-seal specimen-seal--locked');
        lockPill.appendChild(buildSpriteUse(doc, '#ico-lock', 'ico ico--xs'));
        lockPill.appendChild(mk('span', '', 'Locked'));
        topRow.appendChild(lockPill);
        meta.appendChild(topRow);
        meta.appendChild(mk('h4', 'specimen-card__title', vm.title));
        meta.appendChild(mk('p', 'specimen-card__whisper', vm.habitatWhisper));
        head.appendChild(meta);
        art.appendChild(head);
      } else {
        const isOpen = expandedCardId === vm.id;
        const btn = mk('button', 'specimen-card__toggle');
        btn.type = 'button';
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        btn.setAttribute('aria-controls', `spec-detail-${vm.id}`);

        const stampBox = mk('span', 'specimen-card__stamp');
        stampBox.appendChild(buildStampSvgElement(doc, vm.stampId, 'specimen-stamp'));
        btn.appendChild(stampBox);

        const meta = mk('div', 'specimen-card__meta');
        const topRow = mk('div', 'specimen-card__toprow');
        topRow.appendChild(mk('span', 'mono-stamp', vm.id));
        const sealCls =
          vm.seal === SPECIMEN_CONFIG.seals.fieldAssayed
            ? 'specimen-seal specimen-seal--assayed'
            : 'specimen-seal specimen-seal--relaxed';
        const sealPill = mk('span', sealCls);
        sealPill.appendChild(
          buildSpriteUse(
            doc,
            vm.seal === SPECIMEN_CONFIG.seals.fieldAssayed ? '#ico-seal-assayed' : '#ico-seal-relaxed',
            'ico ico--xs',
          ),
        );
        sealPill.appendChild(mk('span', '', vm.sealLabel));
        topRow.appendChild(sealPill);
        meta.appendChild(topRow);

        meta.appendChild(mk('h4', 'specimen-card__title', vm.title));
        meta.appendChild(
          mk('p', 'specimen-card__roots', `Found ${vm.count}×${vm.roots.length ? ` · ${vm.roots.join(', ')}` : ''}`),
        );
        btn.appendChild(meta);
        btn.appendChild(buildSpriteUse(doc, '#ico-chevron', 'ico ico--xs specimen-card__chev'));
        btn.addEventListener('click', () => {
          expandedCardId = expandedCardId === vm.id ? null : vm.id;
          renderTrayCards(getSaveState());
        });
        art.appendChild(btn);

        const detail = mk('div', 'specimen-card__detail');
        detail.id = `spec-detail-${vm.id}`;
        if (!isOpen) detail.setAttribute('hidden', '');
        detail.appendChild(mk('p', 'specimen-card__note', vm.note));
        if (vm.source) detail.appendChild(mk('p', 'specimen-card__source', `Source: ${vm.source}`));
        if (vm.upgradeHint) detail.appendChild(mk('p', 'specimen-card__upgrade', vm.upgradeHint));
        art.appendChild(detail);
      }

      grid.appendChild(art);
    }
    body.appendChild(grid);
  }

  function syncTrayTabs() {
    const tabList = $('s04-tray-tabs');
    if (!tabList?.querySelectorAll) return;
    for (const btn of tabList.querySelectorAll('[role="tab"]')) {
      const on = btn.getAttribute('data-tray') === activeTrayId;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.setAttribute('tabindex', on ? '0' : '-1');
    }
  }

  function render(opts = {}) {
    if (opts.trayId && cardsByTray.has(opts.trayId)) {
      activeTrayId = opts.trayId;
    }
    if (typeof opts.recordExpanded === 'boolean') {
      recordExpanded = opts.recordExpanded;
    }
    if (opts.expandCardId !== undefined) {
      expandedCardId = opts.expandCardId;
    }
    const save = opts.saveState || getSaveState() || {};
    const tel = $('s04-telemetry');
    if (tel) {
      tel.textContent = formatSpecimenTelemetry(save.specimens || {}, cards.length || SPECIMEN_CONFIG.totalCards);
    }
    syncTrayTabs();
    renderFieldRecord(save);
    renderTrayCards(save);
  }

  function selectTray(trayId) {
    if (!cardsByTray.has(trayId)) return activeTrayId;
    activeTrayId = trayId;
    expandedCardId = null;
    render();
    onTrayChange?.(activeTrayId);
    return activeTrayId;
  }

  function toggleFieldRecord(forceState) {
    recordExpanded = typeof forceState === 'boolean' ? forceState : !recordExpanded;
    renderFieldRecord(getSaveState() || {});
    return recordExpanded;
  }

  async function copyDailySummary(summary, env = {}) {
    const text = formatDailyShareText(summary);
    const res = await copyTextOffline(text, { document: doc, ...env });
    const lbl = $('btn-copy-daily-label');
    if (lbl) {
      lbl.textContent = res.ok ? 'Copied Result!' : 'Result Ready';
      if (copyTimerId !== null) clk.clearTimeout(copyTimerId);
      copyTimerId = clk.setTimeout(() => {
        copyTimerId = null;
        if (lbl) lbl.textContent = 'Copy Daily Result';
      }, 1800);
    }
    return { ...res, text };
  }

  function bindDom() {
    if (!doc) return;
    const on = (el, type, fn) => {
      if (!el?.addEventListener) return;
      el.addEventListener(type, fn);
      unbinds.push(() => el.removeEventListener(type, fn));
    };
    const recBtn = $('btn-field-record-toggle');
    on(recBtn, 'click', () => toggleFieldRecord());

    const tabList = $('s04-tray-tabs');
    if (tabList?.querySelectorAll) {
      for (const btn of tabList.querySelectorAll('[data-tray]')) {
        on(btn, 'click', () => selectTray(btn.getAttribute('data-tray')));
      }
    }
  }

  function destroy() {
    if (copyTimerId !== null) {
      clk.clearTimeout(copyTimerId);
      copyTimerId = null;
    }
    while (unbinds.length) {
      try { unbinds.pop()(); } catch {}
    }
  }

  return {
    render,
    selectTray,
    toggleFieldRecord,
    copyDailySummary,
    getActiveTrayId: () => activeTrayId,
    isFieldRecordExpanded: () => recordExpanded,
    getExpandedCardId: () => expandedCardId,
    bindDom,
    destroy,
  };
}

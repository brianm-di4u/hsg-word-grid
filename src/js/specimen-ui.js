// 4-Tray Wooden Specimen Case (S04), 8 Modular Inline SVG Stamps (<= 4 KB total),
// Collapsible Field Record Career Ledger & Offline Spoiler-Free Daily Share (W3-S4-06).
// Authoritative spec: WF-2 §4/§5, WF-5 §2/§4, WF-6 ERR-10, CD-WF1-14, CD-WF2-11.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { ASSAY_RANKS, RIVAL_IDS, RIVALS, SPECIMEN_CONFIG } from './config.js';
import { gameClock } from './clock.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// 8 Bold Monochrome Inline SVG Crystal & Ouachita Landmark Stamps (<= 4 KB combined; matches data/specimens.json).
export const SPECIMEN_STAMPS = Object.freeze({
  'quartz-point': Object.freeze([['polygon', { points: '12,2 17,8 16,21 8,21 7,8' }], ['path', { d: 'M12 2V21M7 8L12 11L17 8' }]]),
  'druse-cluster': Object.freeze([['polygon', { points: '12,3 15,8 14,19 10,19 9,8' }], ['path', { d: 'M6 9L9 11V19H5L4 13ZM18 8L20 12L19 19H15V11ZM3 21H21' }]]),
  'novaculite-blade': Object.freeze([['path', { d: 'M12 2L17 9L15 19L12 22L9 19L7 9Z' }], ['path', { d: 'M12 4V19M9 11L12 13L15 11' }]]),
  'tufa-terrace': Object.freeze([['path', { d: 'M4 8Q12 6 20 8M3 13Q12 11 21 13M4 18Q12 16 20 18' }], ['path', { d: 'M7 8V13M17 8V13M9 13V18M15 13V18' }]]),
  'steam-plume': Object.freeze([['path', { d: 'M4 19Q12 16 20 19' }], ['path', { d: 'M8 15C6.5 12 9.5 10 8 6M12 14C10.5 11 13.5 8.5 12 4M16 15C14.5 12 17.5 10 16 6' }]]),
  'pine-cone': Object.freeze([['path', { d: 'M12 3C16 6 17.5 11 16 17C14.8 20 13.2 21 12 21C10.8 21 9.2 20 8 17C6.5 11 8 6 12 3Z' }], ['path', { d: 'M8.5 10L12 13L15.5 10M8 14.5L12 17.5L16 14.5M12 3V21' }]]),
  'sluice-box': Object.freeze([['polygon', { points: '3,7 19,11 19,18 3,14' }], ['path', { d: 'M8 8.3V15.2M13 9.5V16.5M19 14L22 15.5' }]]),
  'stone-arch': Object.freeze([['path', { d: 'M3 20H21M5 20V11A7 7 0 0 1 19 11V20' }], ['path', { d: 'M9 20V13A3 3 0 0 1 15 13V20M12 4V7' }]]),
});

export const SPECIMEN_STAMP_IDS = Object.freeze(Object.keys(SPECIMEN_STAMPS));
export const RELAXED_UPGRADE_HINT = 'Claim live in a timed dig to upgrade to a Field-Assayed seal.';

const VIG_D = Object.freeze({
  geology: 'M0 78L52 46L108 62L168 32L232 58L320 40V90H0Z',
  springs: 'M0 74Q80 56 160 70T320 64V90H0Z',
  forest: 'M0 80L38 48L72 68L116 36L164 66L212 40L264 66L320 44V90H0Z',
  history: 'M0 80H50V46A34 34 0 0 1 118 46V80H194V44A34 34 0 0 1 262 44V80H320V90H0Z',
});
const SOLO_KEYS = Object.freeze([
  ['4x4_120s', '4×4 · 2m'], ['4x4_180s', '4×4 · 3m'], ['4x4_300s', '4×4 · 5m'],
  ['5x5_120s', '5×5 · 2m'], ['5x5_180s', '5×5 · 3m'], ['5x5_300s', '5×5 · 5m'],
]);
const RANK_LBL = Object.freeze(Object.fromEntries(ASSAY_RANKS.map((r) => [r.id, r.label])));

export function renderStampSvgMarkup(stampId, o = {}) {
  const shapes = SPECIMEN_STAMPS[SPECIMEN_STAMPS[stampId] ? stampId : 'quartz-point'];
  const cls = o.className ? ` class="${o.className}"` : '';
  const body = shapes.map(([t, a]) => `<${t} ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  return `<svg${cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function getSpecimenStampsTotalBytes() {
  return SPECIMEN_STAMP_IDS.reduce((n, id) => n + renderStampSvgMarkup(id).length, 0);
}

function mkSvgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function buildStampEl(doc, stampId) {
  const id = SPECIMEN_STAMPS[stampId] ? stampId : 'quartz-point';
  const svg = mkSvgEl(doc, 'svg', {
    class: 'specimen-stamp', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', 'data-stamp-id': id,
  });
  for (const [t, a] of SPECIMEN_STAMPS[id]) svg.appendChild(mkSvgEl(doc, t, a));
  return svg;
}

function buildUseEl(doc, href, cls = 'ico ico--xs') {
  const svg = mkSvgEl(doc, 'svg', { class: cls, 'aria-hidden': 'true' });
  svg.appendChild(mkSvgEl(doc, 'use', { href }));
  return svg;
}

export function computeSpecimenCounts(map = {}, totalCards = SPECIMEN_CONFIG.totalCards, ids = null, sessionOnlyIds = null) {
  const src = map && typeof map === 'object' ? map : {};
  let collected = 0, fieldAssayed = 0, relaxedOnly = 0;
  for (const k of ids || Object.keys(src)) {
    const r = src[k];
    if (!r || (Number(r.count) || 0) <= 0) continue;
    collected++;
    if (r.seal === SPECIMEN_CONFIG.seals.fieldAssayed && !sessionOnlyIds?.has?.(k)) fieldAssayed++;
    else relaxedOnly++;
  }
  return Object.freeze({ collected, fieldAssayed, relaxedOnly, total: Math.max(1, Math.floor(Number(totalCards) || SPECIMEN_CONFIG.totalCards)) });
}

export function formatSpecimenTelemetry(map = {}, totalCards = SPECIMEN_CONFIG.totalCards, sessionOnlyIds = null) {
  const c = computeSpecimenCounts(map, totalCards, null, sessionOnlyIds);
  return `${c.collected}/${c.total} Collected · ${c.fieldAssayed} Field-Assayed`;
}

// Locked cards strictly expose habitat whisper with ZERO word-length clues (CD-WF2-11).
export function buildSpecimenCardViewModel(card, rec = null, opts = {}) {
  const hasPerm = Boolean(rec && (Number(rec.count) || 0) > 0);
  const preview = !hasPerm && opts.sessionPreview && (Number(opts.sessionPreview.count) || 0) > 0
    ? opts.sessionPreview
    : null;
  const effRec = hasPerm ? rec : preview;
  const unlocked = Boolean(effRec);
  const stampId = SPECIMEN_STAMPS[card?.stampId] ? card.stampId : 'quartz-point';
  if (!unlocked) {
    return Object.freeze({
      id: String(card?.id || ''), trayId: String(card?.trayId || 'geology'), stampId, unlocked: false,
      title: 'Undiscovered Specimen', habitatWhisper: String(card?.habitatWhisper || 'Hidden inside Ouachita quartz seams'),
      seal: null, sealLabel: 'Locked', count: 0, roots: Object.freeze([]), note: '', source: '', upgradeHint: '',
    });
  }
  const sess = Boolean(preview || opts.sessionOnly);
  const fa = !sess && effRec.seal === SPECIMEN_CONFIG.seals.fieldAssayed;
  return Object.freeze({
    id: String(card?.id || ''), trayId: String(card?.trayId || 'geology'), stampId, unlocked: true,
    title: String(card?.title || card?.id || ''), habitatWhisper: String(card?.habitatWhisper || ''),
    seal: sess ? 'session_only' : fa ? SPECIMEN_CONFIG.seals.fieldAssayed : SPECIMEN_CONFIG.seals.relaxedStudy,
    sealLabel: sess ? 'Session Only' : fa ? 'Field-Assayed' : 'Relaxed Study', count: Math.max(1, Math.floor(Number(effRec.count) || 1)),
    roots: Object.freeze(Array.isArray(effRec.roots) ? [...effRec.roots] : []),
    note: String(card?.note || ''), source: String(card?.source || ''),
    upgradeHint: sess ? 'Unsaved session — this temporary note was not permanently saved.' : fa ? '' : RELAXED_UPGRADE_HINT,
  });
}

function sumDaily(bucket) {
  let bestScore = 0, bestRank = null, count = 0;
  for (const e of Object.values(bucket || {})) {
    if (!e) continue;
    count++;
    const sc = Math.max(0, Math.floor(Number(e.score) || 0));
    if (sc >= bestScore) { bestScore = sc; if (e.rank) bestRank = e.rank; }
  }
  return { count, bestScore, bestRank };
}

export function buildFieldRecordModel(s = {}) {
  const car = s?.career || {}, str = s?.dailyStreak || {}, rs = s?.rivals || {}, rel = s?.relaxed || {};
  const rivals = RIVAL_IDS.map((id) => {
    const r = rs[id] || {}, w = Math.max(0, Math.floor(Number(r.wins) || 0));
    const l = Math.max(0, Math.floor(Number(r.losses) || 0)), t = Math.max(0, Math.floor(Number(r.ties) || 0));
    const hasM = r.bestMargin != null && Number.isFinite(Number(r.bestMargin));
    const bm = hasM ? Math.trunc(Number(r.bestMargin)) : null;
    return Object.freeze({ id, name: RIVALS[id].name, tier: RIVALS[id].tier, wins: w, losses: l, ties: t, recordText: `${w}-${l}-${t}`, marginText: bm === null ? '—' : `${bm >= 0 ? '+' : ''}${bm}` });
  });
  const bests = [];
  for (const [k, lbl] of SOLO_KEYS) {
    for (const [grp, src] of [['Solo · Glowing Quartz', s?.solo_quartz], ['Solo · Pure Classic', s?.solo_classic]]) {
      const b = src?.[k];
      if (b?.roundsPlayed > 0) bests.push(Object.freeze({ group: grp, label: lbl, scoreText: `${b.bestScore} pts`, detailText: b.bestRank ? (RANK_LBL[b.bestRank] || b.bestRank) : `${b.bestWordCount} words` }));
    }
  }
  for (const [grp, d] of [['Daily Dig · Glowing Quartz', sumDaily(s?.daily_official)], ['Daily Dig · Pure Classic', sumDaily(s?.daily_classic)]]) {
    if (d.count > 0) bests.push(Object.freeze({ group: grp, label: `${d.count} ${d.count === 1 ? 'day' : 'days'}`, scoreText: `${d.bestScore} pts`, detailText: d.bestRank ? (RANK_LBL[d.bestRank] || d.bestRank) : 'Official' }));
  }
  if ((Number(rel.completedTrays) || 0) > 0) {
    bests.push(Object.freeze({ group: 'Relaxed Study', label: `${Math.floor(Number(rel.completedTrays))} trays`, scoreText: `${Math.round(Number(rel.bestHarvestPct) || 0)}%`, detailText: 'Best Harvest' }));
  }
  return Object.freeze({
    longestWord: typeof car.longestWord === 'string' && car.longestWord ? car.longestWord : '—',
    bestBridgeScore: Math.max(0, Math.floor(Number(car.bestBridgeScore) || 0)),
    totalWords: Math.max(0, Math.floor(Number(car.totalWords) || 0)),
    currentDailyStreak: Math.max(0, Math.floor(Number(str.current) || 0)),
    bestDailyStreak: Math.max(0, Math.floor(Number(str.best) || 0)),
    rivals: Object.freeze(rivals), bests: Object.freeze(bests),
  });
}

// 1-Tap Offline Spoiler-Free Daily Dig Share Formatter (ERR-10: zero board letters, zero words, zero URLs).
export function formatDailyShareText(sm = {}) {
  const rs = sm.ruleset === 'classic' ? 'classic' : 'quartz';
  const rk = typeof sm.rankLabel === 'string' && sm.rankLabel ? sm.rankLabel : (sm.rank?.label || 'Unranked');
  const lines = [
    `Quartz Scramble · Daily Dig ${String(sm.dateStr || '').trim() || 'Today'}`,
    `4×4 · 3m · ${rs === 'classic' ? 'Pure Classic (1×)' : 'Glowing Quartz'} · ${sm.isPractice ? 'Practice (Unranked)' : 'Official'}`,
    `Score: ${Math.max(0, Math.floor(Number(sm.score) || 0))} · Assay Rank: ${rk}`,
  ];
  const st = [`Words: ${Math.max(0, Math.floor(Number(sm.wordCount) || 0))}`];
  if (rs !== 'classic') st.push(`Veins: ${Math.max(0, Math.floor(Number(sm.veinWordCount) || 0))}`, `3× Bridges: ${Math.max(0, Math.floor(Number(sm.bridgeWordCount) || 0))}`);
  st.push(`Specimens: ✦ ${Math.max(0, Math.floor(Number(sm.specimenCount) || 0))}`);
  lines.push(st.join(' · '));
  const sk = Math.max(0, Math.floor(Number(sm.dailyStreak) || 0));
  if (!sm.isPractice && sk > 0) lines.push(`Daily Streak: ${sk} ${sk === 1 ? 'day' : 'days'}`);
  return lines.join('\n');
}

export async function copyTextOffline(text, env = {}) {
  const s = String(text || '');
  const nav = env.navigator !== undefined ? env.navigator : (typeof navigator !== 'undefined' ? navigator : null);
  const doc = env.document !== undefined ? env.document : (typeof document !== 'undefined' ? document : null);
  if (nav?.clipboard?.writeText) {
    try { await nav.clipboard.writeText(s); return { ok: true, method: 'clipboard', text: s }; } catch {}
  }
  if (doc?.createElement && doc.body?.appendChild) {
    const prevFocus = doc.activeElement || null;
    let ta = null;
    try {
      ta = doc.createElement('textarea');
      ta.value = s;
      ta.setAttribute('readonly', '');
      ta.setAttribute('aria-hidden', 'true');
      ta.setAttribute('tabindex', '-1');
      ta.setAttribute('style', 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none');
      doc.body.appendChild(ta);
      ta.select?.();
      const ok = typeof doc.execCommand === 'function' ? Boolean(doc.execCommand('copy')) : false;
      return { ok, method: 'execCommand', text: s };
    } catch {
      return { ok: false, method: 'execCommand', text: s };
    } finally {
      try { ta?.parentNode?.removeChild(ta); } catch {}
      if (prevFocus && prevFocus !== doc.activeElement && prevFocus.isConnected !== false) {
        try { prevFocus.focus?.({ preventScroll: true }); } catch { try { prevFocus.focus?.(); } catch {} }
      }
    }
  }
  return { ok: false, method: 'unavailable', text: s };
}

export function createSpecimenCaseController(o = {}) {
  const doc = o.document || (typeof document !== 'undefined' ? document : null);
  const clk = o.clock || gameClock;
  const data = o.specimensData || { trays: [], cards: [], stamps: SPECIMEN_STAMP_IDS };
  const getSave = typeof o.getSaveState === 'function' ? o.getSaveState : () => ({});
  const getSess = typeof o.getSessionOnlyCards === 'function' ? o.getSessionOnlyCards : () => null;
  const getPreviews = typeof o.getSessionPreviews === 'function' ? o.getSessionPreviews : () => null;
  const onTray = typeof o.onTrayChange === 'function' ? o.onTrayChange : null;
  const onVignetteSlot = typeof o.onVignetteSlot === 'function' ? o.onVignetteSlot : null;
  const onUiClick = typeof o.onUiClick === 'function' ? o.onUiClick : null;
  const trays = Array.isArray(data.trays) ? data.trays : [], cards = Array.isArray(data.cards) ? data.cards : [];
  const byTray = new Map(trays.map((t) => [t.id, []]));
  for (const c of cards) { const k = c.trayId || 'geology'; if (!byTray.has(k)) byTray.set(k, []); byTray.get(k).push(c); }

  let activeTray = trays[0]?.id || 'geology', recOpen = false, expCard = null, cpTimer = null, cpGen = 0;
  const unbinds = [];
  const $ = (id) => (doc?.getElementById ? doc.getElementById(id) : null);
  const mk = (t, c, tx) => { const e = doc.createElement(t); if (c) e.className = c; if (tx != null) e.textContent = tx; return e; };
  const clr = (e) => { if (!e) return; if (e.replaceChildren) e.replaceChildren(); else e.textContent = ''; };

  function renderRecord(sv) {
    const p = $('field-record-panel'), btn = $('btn-field-record-toggle');
    btn?.setAttribute('aria-expanded', recOpen ? 'true' : 'false');
    if (!p) return;
    if (!recOpen) { p.setAttribute('hidden', ''); return; }
    p.removeAttribute('hidden');
    if (!doc?.createElement) return;
    clr(p);
    const m = buildFieldRecordModel(sv);
    const kRow = mk('div', 'field-record__kpis');
    for (const [l, v] of [['Longest Word', m.longestWord], ['Best 3× Bridge', m.bestBridgeScore ? `${m.bestBridgeScore} pts` : '—'], ['Total Words', String(m.totalWords)], ['Daily Streak', `${m.currentDailyStreak} (Best ${m.bestDailyStreak})`]]) {
      const b = mk('div', 'fr-kpi'); b.appendChild(mk('span', 'fr-kpi__lbl', l)); b.appendChild(mk('span', 'fr-kpi__val', v)); kRow.appendChild(b);
    }
    p.appendChild(kRow);

    const rSec = mk('div', 'field-record__section'), rGrid = mk('div', 'fr-rival-grid');
    rSec.appendChild(mk('h3', 'field-record__title', 'Ouachita Rivals (W-L-T · Best Margin)'));
    for (const r of m.rivals) { const row = mk('div', 'fr-rival-row'); row.appendChild(mk('span', 'fr-rival-row__name', r.name)); row.appendChild(mk('span', 'fr-rival-row__stat', `${r.recordText} · ${r.marginText}`)); rGrid.appendChild(row); }
    rSec.appendChild(rGrid); p.appendChild(rSec);

    const bSec = mk('div', 'field-record__section');
    bSec.appendChild(mk('h3', 'field-record__title', 'Personal Bests'));
    if (!m.bests.length) bSec.appendChild(mk('p', 'fr-empty', 'Complete a Solo, Daily, or Relaxed dig to log separate Glowing Quartz and Pure Classic personal bests here.'));
    else {
      const bl = mk('div', 'fr-best-list');
      for (const b of m.bests) { const row = mk('div', 'fr-best-row'); row.appendChild(mk('span', 'fr-best-row__grp', `${b.group} · ${b.label}`)); row.appendChild(mk('span', 'fr-best-row__val', `${b.scoreText} (${b.detailText})`)); bl.appendChild(row); }
      bSec.appendChild(bl);
    }
    p.appendChild(bSec);
  }

  function syncExpandedCardsInPlace(body) {
    if (!body) return;
    for (const toggle of body.querySelectorAll?.('.specimen-card__toggle') || []) {
      const cid = toggle.getAttribute?.('data-card-id') || '';
      const isOpen = Boolean(cid && expCard === cid);
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      const det = $(`spec-detail-${cid}`);
      if (det) {
        if (isOpen) det.removeAttribute('hidden');
        else det.setAttribute('hidden', '');
      }
    }
  }

  function renderTray(sv, sessIds = getSess(), sessPreviews = getPreviews()) {
    const body = $('specimen-case-body');
    if (!body || !doc?.createElement) return;
    const prevFocus = doc?.activeElement || null;
    const hadFocusInBody = Boolean(prevFocus && body.contains?.(prevFocus));
    const prevCardId = hadFocusInBody ? (prevFocus.getAttribute?.('data-card-id') || null) : null;
    const prevScroll = body.scrollTop || 0;
    clr(body);
    const sp = sv?.specimens || {}, tm = trays.find((t) => t.id === activeTray) || trays[0] || { id: 'geology', label: 'Geology & Quartz', vignette: 'tray-geology.webp' };
    const tCards = byTray.get(tm.id) || [], tc = computeSpecimenCounts(sp, tCards.length || 7, tCards.map((c) => c.id), sessIds);

    const ban = mk('div', 'tray-banner'), vw = mk('div', 'tray-banner__vignette');
    const img = mk('img', 'tray-banner__img'); img.setAttribute('alt', ''); img.setAttribute('width', '320'); img.setAttribute('height', '180'); img.setAttribute('decoding', 'async'); img.setAttribute('data-art-vignette', tm.vignette || ''); img.setAttribute('hidden', '');
    const vSvg = mkSvgEl(doc, 'svg', { class: 'tray-banner__svg', viewBox: '0 0 320 90', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' });
    vSvg.appendChild(mkSvgEl(doc, 'rect', { width: '320', height: '90', fill: '#18291D' }));
    vSvg.appendChild(mkSvgEl(doc, 'path', { d: VIG_D[tm.id] || VIG_D.geology, fill: '#263B28' }));
    vSvg.appendChild(mkSvgEl(doc, 'line', { x1: '0', y1: '82', x2: '320', y2: '82', stroke: '#8C7652', 'stroke-width': '1.5' }));
    vw.appendChild(img); vw.appendChild(vSvg); ban.appendChild(vw);
    const bi = mk('div', 'tray-banner__info');
    bi.appendChild(mk('h3', 'tray-banner__title', tm.label));
    bi.appendChild(mk('p', 'tray-banner__sub', `${tc.collected}/${tc.total} Collected · ${tc.fieldAssayed} Field-Assayed`));
    ban.appendChild(bi); body.appendChild(ban);
    onVignetteSlot?.(img, tm.id, tm.vignette);

    if (tm.id === 'geology') {
      const fp = mk('div', 'frontispiece-card');
      fp.appendChild(mk('span', 'mono-stamp', 'AR-STATE-1967'));
      fp.appendChild(mk('h3', 'frontispiece-card__title', 'Arkansas Clear Quartz — State Mineral'));
      fp.appendChild(mk('p', 'frontispiece-card__note', 'Act 128 of Feb. 22, 1967 named clear Mount Ida quartz Arkansas’s official state mineral. Claim regional words live in timed digs to earn octagonal Field-Assayed seals.'));
      body.appendChild(fp);
    }

    const grid = mk('div', 'specimen-grid');
    for (const card of tCards) {
      const permRec = sp[card.id] || null;
      const prevRec = !permRec && sessPreviews && typeof sessPreviews === 'object' ? (sessPreviews[card.id] || null) : null;
      const vm = buildSpecimenCardViewModel(card, permRec, {
        sessionOnly: Boolean((permRec && sessIds?.has?.(card.id)) || prevRec),
        sessionPreview: prevRec,
      });
      const art = mk('article', vm.unlocked ? 'specimen-card specimen-card--unlocked' : 'specimen-card specimen-card--locked');
      art.setAttribute('data-card-id', vm.id); art.setAttribute('data-unlocked', vm.unlocked ? 'true' : 'false');
      const sb = mk('span', vm.unlocked ? 'specimen-card__stamp' : 'specimen-card__stamp specimen-card__stamp--silhouette');
      sb.appendChild(buildStampEl(doc, vm.stampId));
      const meta = mk('div', 'specimen-card__meta'), top = mk('div', 'specimen-card__toprow');
      top.appendChild(mk('span', 'mono-stamp', vm.id));
      const fa = vm.seal === SPECIMEN_CONFIG.seals.fieldAssayed;
      const seal = mk('span', !vm.unlocked ? 'specimen-seal specimen-seal--locked' : fa ? 'specimen-seal specimen-seal--assayed' : 'specimen-seal specimen-seal--relaxed');
      seal.appendChild(buildUseEl(doc, !vm.unlocked ? '#ico-lock' : fa ? '#ico-seal-assayed' : vm.seal === 'session_only' ? '#ico-warn' : '#ico-seal-relaxed'));
      seal.appendChild(mk('span', '', vm.sealLabel));
      top.appendChild(seal); meta.appendChild(top);
      meta.appendChild(mk('h4', 'specimen-card__title', vm.title));
      if (!vm.unlocked) {
        meta.appendChild(mk('p', 'specimen-card__whisper', vm.habitatWhisper));
        const hd = mk('div', 'specimen-card__head'); hd.appendChild(sb); hd.appendChild(meta); art.appendChild(hd);
      } else {
        const open = expCard === vm.id, btn = mk('button', 'specimen-card__toggle');
        btn.id = `spec-toggle-${vm.id}`; btn.type = 'button';
        btn.setAttribute('data-card-id', vm.id);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.setAttribute('aria-controls', `spec-detail-${vm.id}`);
        meta.appendChild(mk('p', 'specimen-card__roots', `Found ${vm.count}×${vm.roots.length ? ` · ${vm.roots.join(', ')}` : ''}`));
        btn.appendChild(sb); btn.appendChild(meta); btn.appendChild(buildUseEl(doc, '#ico-chevron', 'ico ico--xs specimen-card__chev'));
        btn.addEventListener('click', () => {
          onUiClick?.(btn.id || `spec-toggle-${vm.id}`);
          expCard = expCard === vm.id ? null : vm.id;
          syncExpandedCardsInPlace(body);
        });
        art.appendChild(btn);
        const det = mk('div', 'specimen-card__detail'); det.id = `spec-detail-${vm.id}`;
        if (!open) det.setAttribute('hidden', '');
        det.appendChild(mk('p', 'specimen-card__note', vm.note));
        if (vm.source) det.appendChild(mk('p', 'specimen-card__source', `Source: ${vm.source}`));
        if (vm.upgradeHint) det.appendChild(mk('p', 'specimen-card__upgrade', vm.upgradeHint));
        art.appendChild(det);
      }
      grid.appendChild(art);
    }
    body.appendChild(grid);
    if (prevScroll) body.scrollTop = prevScroll;
    if (hadFocusInBody) {
      const target = (prevCardId && $(`spec-toggle-${prevCardId}`)) || $('btn-s04-back');
      target?.focus?.({ preventScroll: true });
    }
  }

  function render(p = {}) {
    if (p.trayId && byTray.has(p.trayId)) activeTray = p.trayId;
    if (typeof p.recordExpanded === 'boolean') recOpen = p.recordExpanded;
    if (p.expandCardId !== undefined) expCard = p.expandCardId;
    const sv = p.saveState || getSave() || {}, sessIds = p.sessionOnlyIds || getSess();
    const sessPreviews = p.sessionPreviews !== undefined ? p.sessionPreviews : getPreviews();
    if ($('s04-telemetry')) $('s04-telemetry').textContent = formatSpecimenTelemetry(sv.specimens || {}, cards.length || SPECIMEN_CONFIG.totalCards, sessIds);
    for (const b of $('s04-tray-tabs')?.querySelectorAll?.('[role="tab"]') || []) {
      const on = b.getAttribute('data-tray') === activeTray;
      b.setAttribute('aria-selected', on ? 'true' : 'false'); b.setAttribute('tabindex', on ? '0' : '-1');
    }
    renderRecord(sv); renderTray(sv, sessIds, sessPreviews);
  }

  function selectTray(id) { if (!byTray.has(id)) return activeTray; activeTray = id; expCard = null; render(); onTray?.(id); return id; }
  function toggleFieldRecord(f) { recOpen = typeof f === 'boolean' ? f : !recOpen; renderRecord(getSave() || {}); return recOpen; }

  function resetDailyCopyUi({ restoreFocus = false } = {}) {
    cpGen++;
    if (cpTimer !== null) { clk.clearTimeout(cpTimer); cpTimer = null; }
    const lbl = $('btn-copy-daily-label');
    if (lbl) lbl.textContent = 'Copy Daily Result';
    const fb = $('daily-copy-fallback');
    if (fb) fb.setAttribute('hidden', '');
    const ta = $('daily-copy-fallback-text');
    if (ta) { ta.textContent = ''; if ('value' in ta) ta.value = ''; }
    if (restoreFocus) {
      const btn = $('btn-copy-daily');
      if (btn && !btn.disabled && !btn.hasAttribute?.('hidden')) btn.focus?.({ preventScroll: true });
    }
  }

  async function copyDailySummary(sm, env = {}) {
    const gen = ++cpGen;
    const isActive = typeof env.isActive === 'function' ? env.isActive : () => true;
    const text = formatDailyShareText(sm);
    const res = await copyTextOffline(text, { document: doc, ...env });
    if (gen !== cpGen || !isActive()) {
      return { ...res, text, stale: true };
    }
    const lbl = $('btn-copy-daily-label');
    const fb = $('daily-copy-fallback');
    const ta = $('daily-copy-fallback-text');
    if (cpTimer !== null) { clk.clearTimeout(cpTimer); cpTimer = null; }
    if (res.ok) {
      if (fb) fb.setAttribute('hidden', '');
      if (ta) { ta.textContent = ''; if ('value' in ta) ta.value = ''; }
      if (lbl) {
        lbl.textContent = 'Copied Result!';
        cpTimer = clk.setTimeout(() => {
          cpTimer = null;
          if (gen === cpGen && isActive() && lbl) lbl.textContent = 'Copy Daily Result';
        }, 1800);
      }
    } else {
      if (lbl) lbl.textContent = 'Copy Failed · Retry';
      if (ta) { ta.textContent = text; if ('value' in ta) ta.value = text; }
      if (fb) {
        fb.removeAttribute('hidden');
        fb.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    }
    return { ...res, text, stale: false };
  }

  function bindDom() {
    if (!doc) return;
    const on = (e, t, fn) => { if (!e?.addEventListener) return; e.addEventListener(t, fn); unbinds.push(() => e.removeEventListener(t, fn)); };
    on($('btn-field-record-toggle'), 'click', () => { onUiClick?.('btn-field-record-toggle'); toggleFieldRecord(); });
    for (const b of $('s04-tray-tabs')?.querySelectorAll?.('[data-tray]') || []) on(b, 'click', () => { onUiClick?.(b.id || `stab-${b.getAttribute('data-tray')}`); selectTray(b.getAttribute('data-tray')); });
    on($('btn-copy-daily-select'), 'click', () => {
      onUiClick?.('btn-copy-daily-select');
      const ta = $('daily-copy-fallback-text');
      if (!ta) return;
      ta.focus?.({ preventScroll: true });
      if (typeof ta.select === 'function') {
        ta.select();
      } else {
        const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
        const sel = win?.getSelection?.();
        if (sel && typeof doc.createRange === 'function') {
          const range = doc.createRange();
          range.selectNodeContents(ta);
          sel.removeAllRanges();
          sel.addRange(range);
        } else {
          ta.setSelectionRange?.(0, String(ta.textContent || ta.value || '').length);
        }
      }
    });
    on($('btn-copy-daily-close'), 'click', () => { onUiClick?.('btn-copy-daily-close'); resetDailyCopyUi({ restoreFocus: true }); });
  }

  function destroy() { resetDailyCopyUi(); while (unbinds.length) { try { unbinds.pop()(); } catch {} } }

  return { render, selectTray, toggleFieldRecord, copyDailySummary, resetDailyCopyUi, getActiveTrayId: () => activeTray, isFieldRecordExpanded: () => recOpen, getExpandedCardId: () => expCard, bindDom, destroy };
}

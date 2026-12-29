// The parent owns initials, confirmation and publication. Only an explicit press
// can send a finished result. This module retains no names, words or board data.
import { DAILY_DIG_CONFIG, RIVAL_IDS } from './config.js';
import { bindTouchDedupButton } from './input.js';
import { addLocalCalendarDays } from './storage.js';

const channel = 'hsg-scores-v1';
const game = 'word-grid';

export function finalScore(round, daily) {
  if (!round || typeof round !== 'object') return null;
  const { mode: board, gridSize, durationSec, ruleset, rivalId, dailyDate } = round;
  if (round.synthetic || round.active || round.isPracticeDaily || round.verificationUncertain || !['quartz', 'classic'].includes(ruleset)) return null;
  const value = board === 'rival' ? round.rivalSettlement?.playerNetScore : round.score;
  if (!Number.isSafeInteger(value) || value < 0 || value > (board === 'daily' ? 66020 : 212540)) return null;
  if (board === 'daily') {
    if (!daily?.savedAsOfficial || !daily.persisted || daily.practiceUnranked ||
        daily.verificationUncertain || daily.entry?.verificationUncertain ||
        daily.entry?.score !== value || daily.entry.ruleset !== ruleset ||
        gridSize !== DAILY_DIG_CONFIG.gridSize || durationSec !== DAILY_DIG_CONFIG.durationSec ||
        !addLocalCalendarDays(dailyDate, 0)) return null;
    return { board, dimensions: { date: dailyDate, ruleset }, value };
  }
  if (!['solo', 'rival'].includes(board) || ![4, 5].includes(gridSize) || ![120, 180, 300].includes(durationSec)) return null;
  const dimensions = { grid: gridSize + 'x' + gridSize, seconds: String(durationSec), ruleset };
  if (board === 'rival') {
    if (!RIVAL_IDS.includes(rivalId)) return null;
    dimensions.rival = rivalId;
  }
  return { board, dimensions, value };
}

function newRunId(crypto) {
  try {
    if (crypto.randomUUID) return crypto.randomUUID();
    // crypto.randomUUID may be absent on HTTP.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    return Array.from(bytes, (v, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + v.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

export function connectScores({ win, $, clock, onTitle, onModes, onSummary, ownsDailyResult, quiet }) {
  const loc = win?.location;
  if (!loc || !['http:', 'https:'].includes(loc.protocol) || !loc.origin || loc.origin === 'null') return null;
  const parent = win.parent;
  const row = $('title-modes');
  const open = $('btn-high-scores');
  const drawer = $('btn-drawer-scores');
  const link = $('link-high-scores');
  const share = $('btn-share-score');
  if (!row || !open || !share || !link || !parent) return null;
  if (parent === win) {
    if (loc.host === 'www.hsargames.com' && /^\/g\/word-grid\/(?:index\.html)?$/.test(loc.pathname)) {
      link.href = '/scores/?game=word-grid';
      link.hidden = false;
      row.classList.add('with-scores');
    }
    return null;
  }

  let ready = false, result = null, receipt = null, returnTo = null;
  const send = (type, payload = {}) => {
    try {
      if (returnTo) quiet(true, returnTo.id || type);
      parent.postMessage({ channel, game, type, ...payload }, loc.origin);
    } catch { if (returnTo) quiet(false); returnTo = null; }
  };
  const render = () => {
    if (result?.board === 'daily' && !ownsDailyResult(result.dimensions.date, receipt)) result = null;
    share.hidden = !ready || !result;
    const label = $('share-score-value');
    if (label) label.textContent = result ? result.value + (result.board === 'rival' ? ' pts net' : ' pts') : '';
  };
  const message = (event) => {
    const d = event.data;
    if (!d || Array.isArray(d) || typeof d !== 'object' || event.source !== parent || event.origin !== loc.origin || d?.channel !== channel || d.game !== game) return;
    if (d.type === 'ready') {
      ready = true;
      open.hidden = false;
      if (drawer) drawer.hidden = false;
      row.classList.add('with-scores');
      render();
    } else if (d.type === 'closed' && returnTo) {
      const el = returnTo;
      returnTo = null;
      quiet(false);
      render();
      if (!el.hidden && (el === open ? onTitle() : el === drawer ? onModes() : onSummary())) el.focus();
      else if (el === share && onSummary()) $('assay-heading')?.focus?.();
    }
  };
  const pressOpts = { clock, window: win, document: win?.document || null };
  const unbindOpen = bindTouchDedupButton(open, () => {
    if (!ready || returnTo || !onTitle()) return;
    returnTo = open;
    send('open');
  }, pressOpts);
  const unbindDrawer = drawer ? bindTouchDedupButton(drawer, () => {
    if (!ready || !onModes() || returnTo) return;
    returnTo = drawer;
    send('open');
  }, pressOpts) : () => {};
  const unbindShare = bindTouchDedupButton(share, () => {
    if (!ready || returnTo || !result || !onSummary()) return;
    render();
    if (!result) return;
    returnTo = share;
    send('share', result);
  }, pressOpts);
  win.addEventListener('message', message);
  send('hello');
  return {
    finish(round, daily) {
      const data = finalScore(round, daily);
      const runId = data && newRunId(win.crypto);
      result = runId ? { ...data, runId } : null;
      receipt = daily?.entry;
      render();
    },
    clear() {
      if (returnTo) quiet(false);
      result = receipt = returnTo = null;
      render();
    },
    refresh: render,
    isOpen: () => !!returnTo,
    destroy() {
      if (returnTo) quiet(false);
      returnTo = null;
      win.removeEventListener('message', message);
      unbindOpen();
      unbindShare();
      unbindDrawer();
      open.hidden = share.hidden = true;
      if (drawer) drawer.hidden = true;
      row.classList.remove('with-scores');
    },
  };
}

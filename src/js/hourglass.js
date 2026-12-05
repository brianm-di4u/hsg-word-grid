// Pure deterministic SVG animated draining hourglass for Quartz Scramble.
// Zero CSS @keyframes (CD-WF5/ui.test.mjs guard) and 0 Hz idle rAF: sand geometry
// and falling-grain stream update strictly from active round clock state.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

const TOP_SAND_BOTTOM_Y = 48.5;
const TOP_SAND_MAX_H = 35.5;
const BOT_SAND_BASE_Y = 87.5;
const BOT_SAND_MAX_PEAK_H = 33.5;

export function computeHourglassGeometry({
  remainingMs = 180000,
  totalMs = 180000,
  isLastLight = false,
  running = false,
  reducedMotion = false,
  nowMs = 0,
} = {}) {
  const safeTotal = Math.max(1000, Number(totalMs) || 180000);
  const safeRem = Number.isFinite(remainingMs) ? Math.max(0, Math.min(safeTotal, remainingMs)) : safeTotal;
  const frac = Math.max(0, Math.min(1, safeRem / safeTotal));
  const drained = 1 - frac;

  // Bulb-volume curve: sand surface drops slower when bulb is wide, accelerates near neck
  const topHeight = frac <= 0.0005 ? 0 : Math.max(1.2, Math.pow(frac, 0.72) * TOP_SAND_MAX_H);
  const topY = TOP_SAND_BOTTOM_Y - topHeight;

  // Conical bottom sand mound rises steeply at center, spreading outward as bulb fills
  const peakRise = drained <= 0.0005 ? 0 : Math.max(1.2, Math.pow(drained, 0.66) * BOT_SAND_MAX_PEAK_H);
  const peakY = BOT_SAND_BASE_Y - peakRise;
  const sideRise = drained <= 0.06 ? 0 : Math.pow(Math.max(0, (drained - 0.06) / 0.94), 0.95) * (BOT_SAND_MAX_PEAK_H - 5.5);
  const sideY = BOT_SAND_BASE_Y - sideRise;
  const moundPoints = drained <= 0.0005
    ? '15,88 49,88 49,88 15,88'
    : `15,88 15,${sideY.toFixed(2)} 32,${peakY.toFixed(2)} 49,${sideY.toFixed(2)} 49,88`;

  const showStream = Boolean(running) && frac > 0.002;
  const streamEndY = Math.max(51.5, Math.min(BOT_SAND_BASE_Y, peakY + 1.2));
  const dashOffset = showStream && !reducedMotion
    ? -(((Math.max(0, Number(nowMs) || 0) * 0.016) % 4.8)).toFixed(2)
    : '0';

  return {
    frac: Number(frac.toFixed(4)),
    pctRemaining: Math.round(frac * 100),
    topY: Number(topY.toFixed(2)),
    topHeight: Number(topHeight.toFixed(2)),
    peakY: Number(peakY.toFixed(2)),
    sideY: Number(sideY.toFixed(2)),
    moundPoints,
    showStream,
    streamEndY: Number(streamEndY.toFixed(2)),
    dashOffset: String(dashOffset),
    isLastLight: Boolean(isLastLight),
  };
}

export function updateHourglassSvg(svgEl, params = {}) {
  const g = computeHourglassGeometry(params);
  if (!svgEl || typeof svgEl.querySelector !== 'function') return g;

  const topRect = svgEl.querySelector('.hg-top-sand');
  if (topRect) {
    topRect.setAttribute('y', String(g.topY));
    topRect.setAttribute('height', String(g.topHeight));
  }

  const botMound = svgEl.querySelector('.hg-bot-sand');
  if (botMound) {
    botMound.setAttribute('points', g.moundPoints);
  }

  const stream = svgEl.querySelector('.hg-stream');
  if (stream) {
    stream.setAttribute('y2', String(g.streamEndY));
    stream.setAttribute('stroke-dashoffset', g.dashOffset);
    stream.setAttribute('opacity', g.showStream ? '0.92' : '0');
  }

  if (svgEl.classList) {
    svgEl.classList.toggle('is-last-light', g.isLastLight);
    svgEl.classList.toggle('is-running', Boolean(params.running));
  }
  svgEl.setAttribute('data-pct', String(g.pctRemaining));
  return g;
}

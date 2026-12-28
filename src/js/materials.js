// Single-source material taxonomy, WCAG-verified tokens, 7-signal dark on-quartz
// polarity (ERR-02), and shared pure analytic 315° NW octagon bevel renderer.
// Authoritative source: WF-6 CONTRACT.md §2 (ERR-01, ERR-02, ERR-06) & WF-3 §2B.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let).

import { MICRO_ANATOMY } from './config.js';

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val && typeof val === 'object' && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

// ── Fixed Screen-Space 315° NW Directional Light (WF-2 §1B, WF-3 §2B) ────────
const LIGHT_RAW_X = -1;
const LIGHT_RAW_Y = -1;
const LIGHT_RAW_Z = 0.7;
const LIGHT_LEN = Math.hypot(LIGHT_RAW_X, LIGHT_RAW_Y, LIGHT_RAW_Z);

export const LIGHTING = deepFreeze({
  angleDeg: 315,
  kelvin: 4800,
  dir: {
    x: LIGHT_RAW_X / LIGHT_LEN,
    y: LIGHT_RAW_Y / LIGHT_LEN,
    z: LIGHT_RAW_Z / LIGHT_LEN,
  },
  lastLightCubeTint: 0.0, // CD-WF3-06: strictly zero warm tint on L2 quartz cubes
  lightLock: 'screen_315_nw',
});

// ── 7-State Clear Mount Ida Quartz Taxonomy (M1, WF-3 §2B) ───────────────────
export const CUBE_STATES = deepFreeze([
  'idle',
  'vein_2x',
  'active_body',
  'active_head',
  'bridge_3x',
  'assay_dim',
  'assay_path_lit',
]);

export const QUARTZ_STATES = deepFreeze({
  idle: {
    face: '#EDEAE2',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#DCD7CC',
    bevelShadow: '#B9B3A6',
    glyphInk: '#2B2A27',
    globalAlpha: 1.0,
  },
  vein_2x: {
    face: '#E3F3F0',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#C5E1DC',
    bevelShadow: '#93BDB6',
    glyphInk: '#2B2A27',
    globalAlpha: 1.0,
  },
  active_body: {
    face: '#D8F2EC',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#B9E2D9',
    bevelShadow: '#88BCB1',
    glyphInk: '#2B2A27',
    globalAlpha: 1.0,
  },
  active_head: {
    face: '#F4F6F5',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#DCE7E4',
    bevelShadow: '#A7C3BD',
    glyphInk: '#2B2A27',
    globalAlpha: 1.0,
  },
  bridge_3x: {
    face: '#F4F6F5',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#D2ECE7',
    bevelShadow: '#8EC4BA',
    glyphInk: '#2B2A27',
    globalAlpha: 1.0,
  },
  bridge_3x_head: {
    face: '#E6F7F2',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#C7ECE4',
    bevelShadow: '#7AB8AE',
    glyphInk: '#2B2A27',
    globalAlpha: 1.0,
  },
  assay_dim: {
    // CD-WF2-03, CD-WF3-06 & W2-S5-04: 100%-opaque #969B93 with #000000 ink (7.41:1 AAA), flat-matte bevel max #9FA49C (<= 1.15:1)
    face: '#969B93',
    bevelHighlight: '#9FA49C',
    bevelMid: '#969B93',
    bevelShadow: '#949991',
    glyphInk: '#000000',
    globalAlpha: 1.0,
  },
  assay_path_lit: {
    face: '#F4F6F5',
    bevelHighlight: '#FFFFFF',
    bevelMid: '#E2E6E4',
    bevelShadow: '#BDC4C0',
    glyphInk: '#000000',
    globalAlpha: 1.0,
  },
});

// ── Exhaustive 7-Signal On-Quartz Dark Mineral Palette (ERR-02, CD-WF6-02) ───
// Bright L3 accents stay strictly inside dark #231B15 pockets; ALL on-quartz cues
// invert to verified dark mineral tones (>= 4.5:1 / >= 3.0:1 SC 1.4.11).
export const ON_QUARTZ_SIGNALS = deepFreeze({
  // 1. Reduced-Motion Inner-Bevel Claim Flash (paired with #4CE3D0 under-face seam)
  reducedMotionClaimInnerBevel: '#174A54',
  // 2. Glowing 2x Vein Inner Prism Ring & 2px Inset Active-Head Collar
  veinInnerPrismRing: '#174A54',
  veinInnerPrismRingAlt: '#1F5F6B',
  activeHeadCollar: '#174A54',
  activeHeadCollarAlt: '#1F5F6B',
  activeHeadCollarWidthPx: 2,
  // 3. Specimen Outer-Bevel Rim Pulse (exclusively Hot Springs Specimens)
  specimenOuterBevelPulse: '#7A3B34',
  // 4. Too-Short Reduced-Motion Rim
  tooShortReducedMotionRim: '#574332',
  // 5. Already Claimed Twin Rim Echo (dark outline on quartz + #EDEAE2 echo strictly in dark pocket)
  alreadyClaimedInnerOutline: '#2B2A27',
  alreadyClaimedPocketEcho: '#EDEAE2',
  // 6. Relaxed [ ] Dashed Glint Bracket (dark pocket groove OR dark on-quartz bevel)
  relaxedGlintPocketBracket: '#3AD4C2',
  relaxedGlintBevelBracket: '#174A54',
  // 7. NK-06 Pure Classic Nameplate / DOM Chip contrast pairs
  nk06CedarPlate: {
    ink: '#EDEAE2',
    bg: '#3A2C21',
    brassBevel: '#8C7652',
    interactiveOuterRim: '#BFC7B0',
  },
  nk06BrassPlate: {
    ink: '#F4F6F5',
    bg: '#7A6646',
    brassBevel: '#8C7652',
    interactiveOuterRim: '#BFC7B0',
  },
});

// ── M2 Cedar, M3 Decorative Matte Brass, M4 Dark-Folio Chrome, M5 Semantic ───
export const CEDAR = deepFreeze({
  frame: '#3A2C21',
  bevelLip: '#574332',
  grain: '#4B3A2B',
  grainAccent: '#A08A6A',
  grainAccentMaxAlpha: 0.15,
  well: '#231B15',
  pocketShadow: '#140F0B',
  pocketShadowAlpha: 0.7,
  pocketCatchLight: '#6B5642',
  pocketCatchLightAlpha: 0.3,
  pocketDustColor: '#A08A6A',
  pocketDustMinAlpha: 0.04,
  pocketDustMaxAlpha: 0.08,
  maxLocalContrastRatio: 1.35,
  cedarTableMaxContrastRatio: 1.4,
});

// CD-WF5-05 & CD-WF3-06: Decorative cedar hardware/dividers ONLY (<= 3.5:1 on cedar).
// NEVER use matte brass as interactive DOM button/tab/track borders.
export const BRASS_DECORATIVE = deepFreeze({
  base: '#7A6646', // 2.44:1 vs #3A2C21
  highlight: '#8C7652', // 3.09:1 <= 3.5:1 vs #3A2C21 (thin chamfer edge catch only)
  crevice: '#3D3120',
  plateBase: '#6C593D', // 2.06:1 vs #3A2C21 — broad weathered fitted plate interior (W2-S1-05 / W3-S2-03)
  plateLit: '#756142', // 2.31:1 vs #3A2C21 — NW-angled fitted plate interior
  plateShaded: '#584830', // 1.61:1 vs #3A2C21 — shaded SE front/side bracket face
  plateEdgeCatch: '#8C7652', // thin 1px NW chamfer rim catch only (never a broad block)
  screwRecess: '#231A11', // deepened countersunk contact darkening around slotted fastener
  screwSlot: '#18110B', // crisp dark milled screw slot
  maxContrastOnCedar: 3.5,
  maxLocalWearRatio: 1.35,
  maxWorktopContrastRatio: 1.4,
});

export const CHROME = deepFreeze({
  bgBench: '#1F3324',
  bgScrim: '#142117',
  surfaceFolio: '#263B28',
  surfaceChrome: '#2F4A2C',
  surfaceChromeHover: '#395935',
  surfaceChromePress: '#233821',
  surfaceCaution: '#2B2A27',
  surfaceDisabled: '#253726',

  ctaPrimary: '#174A54',
  ctaPrimaryHover: '#1F5F6B',
  ctaPrimaryPress: '#113840',

  textPrimary: '#EDEAE2',
  textPeak: '#F4F6F5',
  textSecondary: '#BFC7B0',
  textCancelled: '#ADB3A8', // ERR-01, CD-WF5-05: opaque Graphite Contested Cancellations
  textDisabled: '#A5B09B', // zero opacity < 1.0 text dimming (CD-WF5-05)

  // WCAG 2.1 SC 1.4.11 verified >= 3.0:1 interactive control boundaries
  borderPrimaryCta: '#4CE3D0',
  borderControl: '#BFC7B0',
  borderSliderFill: '#2A9D8F',
  borderCaution: '#F0B24A',
  borderHighContrast: '#EDEAE2',
});

// Three strictly disjoint color+shape semantic channels + neutral focus + graphite cancel
export const SEMANTIC_CHANNELS = deepFreeze({
  thermalTeal: {
    // Traces & Veins ONLY
    seam: '#4CE3D0', // under-face Z-Layer 2 seam on #231B15 (10.66:1)
    seamHaloAlpha: 0.28,
    seamHaloWidthPx: 10,
    seamCoreWidthPx: 5,
    bridgeCore: '#FFFFFF',
    bridgeCoreWidthPx: 2,
    pocketAccent: '#3AD4C2',
    sliderFillNonText: '#2A9D8F',
    pillBg: '#174A54',
    pillInk: '#F4F6F5',
    symbol2x: '◇ 2x',
    symbol2xCompact: '◇2',
    symbol3x: '◇—◇ 3x',
    symbol3xCompact: '◇3',
    symbol3xShort: '◇3x',
  },
  novaculiteRose: {
    // EXCLUSIVELY Hot Springs Specimens & Buried Specimen Forensics (CD-WF2-04, CD-WF5-05)
    pillBg: '#7A3B34',
    pillInk: '#F4F6F5',
    darkSurfaceAccent: '#C99A92', // strictly non-text or paired with #2B2A27 on dark surfaces
    onQuartzRim: '#7A3B34',
    symbol: '✦',
  },
  duskOchre: {
    // EXCLUSIVELY off-cube: Last-Light Timer, outer cedar rim, Assay Rank pips, caution border
    accent: '#F0B24A',
    symbol: '⌛',
    allowedOnCubeFace: false,
  },
  contestedGraphite: {
    // ERR-01, ENC-15: AI Rivals Contested Cancellations (never Novaculite Rose)
    text: '#ADB3A8',
    strikePx: 1.5,
    symbol: '✕',
  },
  neutralFocus: {
    outer: '#FFFFFF',
    inner: '#2B2A27',
    ringWidthPx: 2,
  },
  offDictShale: {
    speckColor: '#6E726B',
    seamColor: '#6E726B',
  },
});

export const BANNED_TOKENS = deepFreeze({
  bathhouseCreamParchment: ['#E6D7B5', '#EFE8DA', '#F2EFE8'],
  highGlareBrass: ['#9B855E'],
  brightAssayDimBevel: ['#A9AEA6'],
  lightOnQuartzRims: ['#4CE3D0', '#3AD4C2', '#C99A92', '#A08A6A', '#EDEAE2', '#2A9D8F'],
});

export const MATERIAL_PARAMS = deepFreeze({
  LIGHTING,
  CUBE_STATES,
  QUARTZ_STATES,
  ON_QUARTZ_SIGNALS,
  CEDAR,
  BRASS_DECORATIVE,
  CHROME,
  SEMANTIC_CHANNELS,
  BANNED_TOKENS,
  chamferRatio: MICRO_ANATOMY.chamferRatio,
  glyphSafeZoneRatio: MICRO_ANATOMY.glyphSafeZoneRatio,
});

// ── sRGB Parsing, Blending & WCAG Luminance Helpers ──────────────────────────
export function parseHexRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }) {
  const ch = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

export function relativeLuminance(hex) {
  const { r, g, b } = typeof hex === 'string' ? parseHexRgb(hex) : hex;
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function lerpHex(hexA, hexB, t) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex({
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  });
}

// ── Single-Source Vein & 3x Bridge Marker Resolution (W3-S1-02) ──────────────
// Resolves multiplier semantics (ruleset -> vein -> bridge) BEFORE sizing compact vs wide labels
// so Canvas 2.5D, WebGL 3D, and ARIA cell descriptions always agree across all cube sizes.
export function resolveVeinBridgeMarker(opts = {}) {
  const ruleset = opts.ruleset === 'classic' ? 'classic' : 'quartz';
  const hasVein = Boolean(opts.hasVein);
  if (ruleset === 'classic' || !hasVein) {
    return {
      active: false,
      multiplier: 1,
      isBridge: false,
      compact: false,
      label: '',
      ariaLabel: '',
    };
  }
  const isBridge = Boolean(opts.isBridge);
  const isAssay = Boolean(opts.isAssay);
  const S = Number.isFinite(Number(opts.cubeSize)) && Number(opts.cubeSize) > 0 ? Number(opts.cubeSize) : 72;
  const compactAssay = isAssay && S < MICRO_ANATOMY.compactAssayMaxCubePx;
  const useFullLabel = !compactAssay && S >= MICRO_ANATOMY.veinFullLabelMinCubePx;
  const label = isBridge
    ? (useFullLabel ? SEMANTIC_CHANNELS.thermalTeal.symbol3x : SEMANTIC_CHANNELS.thermalTeal.symbol3xCompact)
    : (useFullLabel ? SEMANTIC_CHANNELS.thermalTeal.symbol2x : SEMANTIC_CHANNELS.thermalTeal.symbol2xCompact);
  return {
    active: true,
    multiplier: isBridge ? 3 : 2,
    isBridge,
    compact: !useFullLabel,
    label,
    ariaLabel: isBridge ? '3x Vein Bridge' : '2x Quartz Vein',
  };
}

// ── Bounded Scale-Compensated Rotation & Octagon Geometry (CD-WF2-06, CD-WF3-03)
export function rotationScale(thetaRad) {
  const denom = Math.abs(Math.cos(thetaRad)) + Math.abs(Math.sin(thetaRad));
  return denom > 0 ? 1 / denom : 1;
}

export function octagonVertices(cx, cy, size, thetaRad = 0, chamferRatio = MICRO_ANATOMY.chamferRatio) {
  const h = size * 0.5;
  const cut = size * chamferRatio;
  const a = h - cut;
  // 8 vertices clockwise starting from top-left chamfer top edge
  const local = [
    [-a, -h],
    [a, -h],
    [h, -a],
    [h, a],
    [a, h],
    [-a, h],
    [-h, a],
    [-h, -a],
  ];
  const cos = Math.cos(thetaRad);
  const sin = Math.sin(thetaRad);
  const verts = new Array(8);
  for (let i = 0; i < 8; i++) {
    const lx = local[i][0];
    const ly = local[i][1];
    verts[i] = {
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    };
  }
  return verts;
}

function tracePoly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function scalePolyFromCenter(poly, cx, cy, factor) {
  const out = new Array(poly.length);
  for (let i = 0; i < poly.length; i++) {
    out[i] = {
      x: cx + (poly[i].x - cx) * factor,
      y: cy + (poly[i].y - cy) * factor,
    };
  }
  return out;
}

// ── Single Pure Analytic Rotation Bevel Renderer (WF-3 §2B, CD-WF3-03, W3-S4-02) ─
// Shades an already-projected 8-vertex convex outer/inner octagon pair against
// fixed screen-space 315° NW light (used identically for atlas baking and mid-turn draws).
export function drawProjectedOctagonBevel(ctx, outer, inner, state = 'idle', params = MATERIAL_PARAMS) {
  const spec = (params.QUARTZ_STATES && params.QUARTZ_STATES[state]) || QUARTZ_STATES.idle;
  const light = (params.LIGHTING && params.LIGHTING.dir) || LIGHTING.dir;
  const signals = params.ON_QUARTZ_SIGNALS || ON_QUARTZ_SIGNALS;

  let cx = params.cx;
  let cy = params.cy;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < outer.length; i++) {
      sx += outer[i].x;
      sy += outer[i].y;
    }
    cx = sx / outer.length;
    cy = sy / outer.length;
  }
  let refSize = params.refSize;
  if (!Number.isFinite(refSize) || refSize <= 0) {
    const spanA = Math.hypot(outer[2].x - outer[7].x, outer[2].y - outer[7].y);
    const spanB = Math.hypot(outer[4].x - outer[1].x, outer[4].y - outer[1].y);
    refSize = Math.max(1, Math.min(spanA, spanB));
  }

  ctx.save();
  ctx.globalAlpha = spec.globalAlpha != null ? spec.globalAlpha : 1.0;

  // Shade each of the 8 trapezoidal bevel facets against fixed screen-space 315° NW light
  const facetColors = new Array(8);
  const skyEdges = [];
  const warmEdges = [];
  const pineEdges = [];
  const innerEdges = [];
  const drawOptics = state !== 'assay_dim';
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const p0 = outer[i];
    const p1 = outer[j];
    const ex = p1.x - p0.x;
    const ey = p1.y - p0.y;
    const elen = Math.hypot(ex, ey) || 1;
    // Clockwise polygon in canvas Y-down space: outward normal is (ey, -ex) / len
    const nx = ey / elen;
    const ny = -ex / elen;
    // Dot against directional light coming FROM (-1, -1, 0.7): a facet facing NW has nx<0, ny<0 -> positive dot
    const dot = nx * light.x + ny * light.y + 0.35 * light.z;
    const t = Math.max(-1, Math.min(1, dot));
    const color =
      t >= 0
        ? lerpHex(spec.bevelMid, spec.bevelHighlight, t)
        : lerpHex(spec.bevelMid, spec.bevelShadow, -t);
    facetColors[i] = color;

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(inner[j].x, inner[j].y);
    ctx.lineTo(inner[i].x, inner[i].y);
    ctx.closePath();
    ctx.fill();

    // W1-S5-07: Directional clear Mount Ida quartz shoulder optics strictly on the outer bevel ring
    // (0% intrusion into central 72% matte face; assay_dim stays strictly flat-matte per CD-WF3-06).
    if (drawOptics) {
      if (t > 0.32) skyEdges.push(i);
      else if (t < -0.18) warmEdges.push(i);
      else pineEdges.push(i);
      if (t < 0.15) innerEdges.push(i);
    }
  }

  // Emit batched clear-quartz shoulder optical strokes (at most 4 passes instead of 12 per-edge strokes)
  if (drawOptics) {
    if (skyEdges.length) {
      ctx.strokeStyle = 'rgba(244, 251, 255, 0.72)';
      ctx.lineWidth = Math.max(0.9, refSize * 0.022);
      ctx.beginPath();
      for (let k = 0; k < skyEdges.length; k++) {
        const i = skyEdges[k];
        const j = (i + 1) & 7;
        ctx.moveTo(outer[i].x, outer[i].y);
        ctx.lineTo(outer[j].x, outer[j].y);
      }
      ctx.stroke();
    }
    if (warmEdges.length) {
      ctx.strokeStyle = 'rgba(74, 52, 34, 0.26)';
      ctx.lineWidth = Math.max(0.85, refSize * 0.020);
      ctx.beginPath();
      for (let k = 0; k < warmEdges.length; k++) {
        const i = warmEdges[k];
        const j = (i + 1) & 7;
        ctx.moveTo(outer[i].x, outer[i].y);
        ctx.lineTo(outer[j].x, outer[j].y);
      }
      ctx.stroke();
    }
    if (pineEdges.length) {
      ctx.strokeStyle = 'rgba(28, 46, 52, 0.26)';
      ctx.lineWidth = Math.max(0.85, refSize * 0.020);
      ctx.beginPath();
      for (let k = 0; k < pineEdges.length; k++) {
        const i = pineEdges[k];
        const j = (i + 1) & 7;
        ctx.moveTo(outer[i].x, outer[i].y);
        ctx.lineTo(outer[j].x, outer[j].y);
      }
      ctx.stroke();
    }
    if (innerEdges.length) {
      ctx.strokeStyle = 'rgba(26, 44, 50, 0.22)';
      ctx.lineWidth = Math.max(0.75, refSize * 0.014);
      ctx.beginPath();
      for (let k = 0; k < innerEdges.length; k++) {
        const i = innerEdges[k];
        const j = (i + 1) & 7;
        ctx.moveTo(inner[i].x, inner[i].y);
        ctx.lineTo(inner[j].x, inner[j].y);
      }
      ctx.stroke();
    }
  }

  // Flat frosted central top-table face (0% texture/cracks inside 72% glyph safe zone)
  ctx.fillStyle = spec.face;
  tracePoly(ctx, inner);
  ctx.fill();

  // Glowing 2x Vein & 3x Bridge: dark mineral inner prism ring + 4 diagonal corner ticks (ERR-02)
  if (state === 'vein_2x' || state === 'bridge_3x' || state === 'bridge_3x_head') {
    const prismOuter = params.prismOuter || scalePolyFromCenter(outer, cx, cy, 0.84);
    const prismInner = params.prismInner || scalePolyFromCenter(outer, cx, cy, 0.76);
    ctx.strokeStyle = signals.veinInnerPrismRing;
    ctx.lineWidth = Math.max(1, refSize * 0.024);
    tracePoly(ctx, prismOuter);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, refSize * 0.016);
    tracePoly(ctx, prismInner);
    ctx.stroke();

    // 4 outward diagonal micro-ticks on the 4 chamfer edges (indices 1, 3, 5, 7)
    ctx.beginPath();
    for (const edgeIdx of [1, 3, 5, 7]) {
      const nextIdx = (edgeIdx + 1) % 8;
      const mxInner = (inner[edgeIdx].x + inner[nextIdx].x) * 0.5;
      const myInner = (inner[edgeIdx].y + inner[nextIdx].y) * 0.5;
      const mxOuter = (outer[edgeIdx].x + outer[nextIdx].x) * 0.5;
      const myOuter = (outer[edgeIdx].y + outer[nextIdx].y) * 0.5;
      ctx.moveTo(mxInner, myInner);
      ctx.lineTo(mxOuter, myOuter);
    }
    ctx.stroke();
  }

  // Active-Head (including composite 3x Bridge Head): strictly inset 2px dark mineral collar inside outer chamfer rim (RC-03, ERR-02, W6-S4-13)
  if (state === 'active_head' || state === 'bridge_3x_head') {
    const collarWidth = signals.activeHeadCollarWidthPx || 2;
    const insetFrac = refSize > 0 ? Math.max(0, (refSize - collarWidth) / refSize) : 0.94;
    const collarPoly = params.collarPoly || scalePolyFromCenter(outer, cx, cy, insetFrac);
    ctx.strokeStyle = signals.activeHeadCollar;
    ctx.lineWidth = collarWidth;
    tracePoly(ctx, collarPoly);
    ctx.stroke();
  }

  ctx.restore();
  return { state, face: spec.face, facetColors, outer, inner };
}

// Batched mid-turn analytic 315° NW bevel renderer (W3-S4-02, W1-S5-07, CD-WF3-03, CD-WF0-22):
// Preserves exact projected zero-overlap outer/inner octagon polygons and screen-fixed NW lighting
// while reducing 25-cube raster calls from ~525 ops/frame to ~22 batched fills & strokes.
export function drawBatchedProjectedOctagonBevels(ctx, items, thetaRad = 0, params = MATERIAL_PARAMS) {
  if (!items || !items.length) return;
  const statesMap = params.QUARTZ_STATES || QUARTZ_STATES;
  const light = (params.LIGHTING && params.LIGHTING.dir) || LIGHTING.dir;
  const signals = params.ON_QUARTZ_SIGNALS || ON_QUARTZ_SIGNALS;

  // Compute the 8 analytic outward normals for the shared tray rotation angle once per frame
  // Group into 4 NW-lighting shading bands over a base bevelMid outer octagon fill (halves Skia fills, 0 seam cracks!)
  const bandHi = [];
  const bandLit = [];
  const bandShade = [];
  const bandDeep = [];
  let sumHi = 0, sumLit = 0, sumShade = 0, sumDeep = 0;
  const skyEdges = [];
  for (let i = 0; i < 8; i++) {
    const ang = -Math.PI * 0.5 + i * (Math.PI * 0.25) + thetaRad;
    const dot = Math.cos(ang) * light.x + Math.sin(ang) * light.y + 0.35 * light.z;
    const t = Math.max(-1, Math.min(1, dot));
    if (t > 0.55) { bandHi.push(i); sumHi += t; }
    else if (t > 0.12) { bandLit.push(i); sumLit += t; }
    else if (t < -0.45) { bandDeep.push(i); sumDeep += -t; }
    else if (t < -0.12) { bandShade.push(i); sumShade += -t; }
    if (t > 0.45) skyEdges.push(i);
  }
  const avgHi = bandHi.length ? sumHi / bandHi.length : 0;
  const avgLit = bandLit.length ? sumLit / bandLit.length : 0;
  const avgShade = bandShade.length ? sumShade / bandShade.length : 0;
  const avgDeep = bandDeep.length ? sumDeep / bandDeep.length : 0;

  // Group cubes by state (typically 1-3 active states across 25 cubes)
  const byState = new Map();
  let sumRefSize = 0;
  let opticCount = 0;
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    let list = byState.get(it.state);
    if (!list) {
      list = [];
      byState.set(it.state, list);
    }
    list.push(it);
    if (it.state !== 'assay_dim') {
      sumRefSize += it.refSize || 50;
      opticCount++;
    }
  }

  const fillFacetBand = (group, edges, color) => {
    if (!edges.length) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let k = 0; k < group.length; k++) {
      const outer = group[k].outer;
      const inner = group[k].inner;
      for (let e = 0; e < edges.length; e++) {
        const i = edges[e];
        const j = (i + 1) & 7;
        ctx.moveTo(outer[i].x, outer[i].y);
        ctx.lineTo(outer[j].x, outer[j].y);
        ctx.lineTo(inner[j].x, inner[j].y);
        ctx.lineTo(inner[i].x, inner[i].y);
        ctx.closePath();
      }
    }
    ctx.fill();
  };

  ctx.save();
  for (const [state, group] of byState) {
    const spec = statesMap[state] || QUARTZ_STATES.idle;
    ctx.globalAlpha = spec.globalAlpha != null ? spec.globalAlpha : 1.0;

    // 1. Base outer octagon fill in bevelMid (covers neutral-lit facets seamlessly with 0 inter-facet hairline gaps)
    ctx.fillStyle = spec.bevelMid;
    ctx.beginPath();
    for (let k = 0; k < group.length; k++) {
      const outer = group[k].outer;
      ctx.moveTo(outer[0].x, outer[0].y);
      for (let v = 1; v < 8; v++) ctx.lineTo(outer[v].x, outer[v].y);
      ctx.closePath();
    }
    ctx.fill();

    // 2. At most 4 directional NW-lit & SE-shaded bevel facet bands
    fillFacetBand(group, bandHi, lerpHex(spec.bevelMid, spec.bevelHighlight, avgHi));
    fillFacetBand(group, bandLit, lerpHex(spec.bevelMid, spec.bevelHighlight, avgLit));
    fillFacetBand(group, bandShade, lerpHex(spec.bevelMid, spec.bevelShadow, avgShade));
    fillFacetBand(group, bandDeep, lerpHex(spec.bevelMid, spec.bevelShadow, avgDeep));

    // 3. Batched flat frosted central top-table face (0% intrusion into 72% glyph safe zone)
    ctx.fillStyle = spec.face;
    ctx.beginPath();
    for (let k = 0; k < group.length; k++) {
      const inner = group[k].inner;
      ctx.moveTo(inner[0].x, inner[0].y);
      for (let v = 1; v < 8; v++) ctx.lineTo(inner[v].x, inner[v].y);
      ctx.closePath();
    }
    ctx.fill();

    // Glowing 2x Vein & 3x Bridge: batched inner prism rings + 4 diagonal corner ticks (ERR-02)
    if (state === 'vein_2x' || state === 'bridge_3x' || state === 'bridge_3x_head') {
      let grpRef = 0;
      for (let k = 0; k < group.length; k++) grpRef += group[k].refSize || 50;
      grpRef /= group.length;
      ctx.strokeStyle = signals.veinInnerPrismRing;
      ctx.lineWidth = Math.max(1, grpRef * 0.024);
      ctx.beginPath();
      for (let k = 0; k < group.length; k++) {
        const it = group[k];
        const o = it.outer;
        const cx = it.cx;
        const cy = it.cy;
        ctx.moveTo(cx + (o[0].x - cx) * 0.84, cy + (o[0].y - cy) * 0.84);
        for (let v = 1; v < 8; v++) {
          ctx.lineTo(cx + (o[v].x - cx) * 0.84, cy + (o[v].y - cy) * 0.84);
        }
        ctx.closePath();
      }
      ctx.stroke();

      ctx.lineWidth = Math.max(1, grpRef * 0.016);
      ctx.beginPath();
      for (let k = 0; k < group.length; k++) {
        const it = group[k];
        const o = it.outer;
        const inn = it.inner;
        const cx = it.cx;
        const cy = it.cy;
        ctx.moveTo(cx + (o[0].x - cx) * 0.76, cy + (o[0].y - cy) * 0.76);
        for (let v = 1; v < 8; v++) {
          ctx.lineTo(cx + (o[v].x - cx) * 0.76, cy + (o[v].y - cy) * 0.76);
        }
        ctx.closePath();
        for (let e = 1; e < 8; e += 2) {
          const nxt = (e + 1) & 7;
          ctx.moveTo((inn[e].x + inn[nxt].x) * 0.5, (inn[e].y + inn[nxt].y) * 0.5);
          ctx.lineTo((o[e].x + o[nxt].x) * 0.5, (o[e].y + o[nxt].y) * 0.5);
        }
      }
      ctx.stroke();
    }

    // Active-Head (including composite 3x Bridge Head): strictly inset 2px dark mineral collar (RC-03)
    if (state === 'active_head' || state === 'bridge_3x_head') {
      const collarWidth = signals.activeHeadCollarWidthPx || 2;
      ctx.strokeStyle = signals.activeHeadCollar;
      ctx.lineWidth = collarWidth;
      ctx.beginPath();
      for (let k = 0; k < group.length; k++) {
        const it = group[k];
        const o = it.outer;
        const cx = it.cx;
        const cy = it.cy;
        const refS = it.refSize || 50;
        const insetFrac = refS > 0 ? Math.max(0, (refS - collarWidth) / refS) : 0.94;
        ctx.moveTo(cx + (o[0].x - cx) * insetFrac, cy + (o[0].y - cy) * insetFrac);
        for (let v = 1; v < 8; v++) {
          ctx.lineTo(cx + (o[v].x - cx) * insetFrac, cy + (o[v].y - cy) * insetFrac);
        }
        ctx.closePath();
      }
      ctx.stroke();
    }
  }

  // Crisp NW sky-catch shoulder glint across all active stones (single lightweight stroke)
  if (opticCount > 0 && skyEdges.length) {
    const avgRef = sumRefSize / opticCount;
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = 'rgba(244, 251, 255, 0.72)';
    ctx.lineWidth = Math.max(0.9, avgRef * 0.022);
    ctx.beginPath();
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      if (it.state === 'assay_dim') continue;
      const pts = it.outer;
      for (let e = 0; e < skyEdges.length; e++) {
        const i = skyEdges[e];
        const j = (i + 1) & 7;
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[j].x, pts[j].y);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawOctagonBevel(ctx, cx, cy, size, theta = 0, state = 'idle', params = MATERIAL_PARAMS) {
  const chamferRatio = params.chamferRatio != null ? params.chamferRatio : MICRO_ANATOMY.chamferRatio;
  const safeRatio = params.glyphSafeZoneRatio != null ? params.glyphSafeZoneRatio : MICRO_ANATOMY.glyphSafeZoneRatio;
  const signals = params.ON_QUARTZ_SIGNALS || ON_QUARTZ_SIGNALS;
  const outer = octagonVertices(cx, cy, size, theta, params.outerCut ?? chamferRatio);
  // Inner top-table spans >= 72% flat safe zone (outer 12% rim on each side -> 76% top table)
  const topScale = Math.max(safeRatio, 1 - 2 * chamferRatio);
  const inner = octagonVertices(cx, cy, size * topScale, theta, chamferRatio);
  const collarWidth = signals.activeHeadCollarWidthPx || 2;
  const insetSize = Math.max(0, size - collarWidth);
  return drawProjectedOctagonBevel(ctx, outer, inner, state, {
    ...params,
    cx,
    cy,
    refSize: size,
    prismOuter: octagonVertices(cx, cy, size * 0.84, theta, chamferRatio),
    prismInner: octagonVertices(cx, cy, size * 0.76, theta, chamferRatio),
    collarPoly: octagonVertices(cx, cy, insetSize, theta, chamferRatio),
  });
}

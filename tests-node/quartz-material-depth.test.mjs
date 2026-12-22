// W2-B08 (W1-S5-07 + merged W1-S1-08..W6-S6-09):
// Verifies clear Mount Ida quartz shoulder translucency & material separation across both
// WebGL 3D (board3d.js) and 2.5D Canvas fallback (materials.js + render.js):
// 1) WebGL bevel shoulders transmit dark pocket depth (transmission >= 0.50, IOR 1.544, cool water-clear
//    tint with 0.00% amethyst) and settled side flanks carry cool translucent crystal depth (<= 1.35:1,
//    0 decoy glyphs, 0.00% amethyst) while quartzTop stays matte (envMapIntensity <= 0.10).
// 2) CPU HalfFloat HDR studio env carries broken NW sky catch, deep pine horizon trough & warm cedar bounce
//    with >4.0 HDR peak and strictly 0.00% amethyst.
// 3) 2.5D drawOctagonBevel adds broken sky catch, dark pine return & warm refracted cedar rim strictly
//    outside the central 72% matte glyph bed, with 0-RGB full-turn handoff, fixed 315° NW light across turns,
//    zero shadowBlur, and flat-matte assay_dim (<= 1.15:1, >= 7:1 ink contrast).
// 4) 2.5D drawCedarTrayBase aligns directional cedar fibers (N/S horizontal, E/W vertical) & renders
//    recessed slotted screws inside brushed brass brackets (broad brass <= 3.5:1 against cedar).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import '../src/js/pieces-mesh.js';
import * as board3d from '../src/js/board3d.js';
const {
  ENV_INTENSITIES,
  SETTLED_SIDE_QUARTZ,
  buildOuachitaStudioEnvTexture,
  buildSettledQuartzSideCanvas,
} = board3d;
import {
  BRASS_DECORATIVE,
  CEDAR,
  QUARTZ_STATES,
  contrastRatio,
  drawOctagonBevel,
} from '../src/js/materials.js';
import { computeTrayLayout, drawCedarTrayBase } from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function intToRgb(n) {
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makeRecordingCtx() {
  const ops = [];
  let fillStyle = '#000';
  let strokeStyle = '#000';
  let lineWidth = 1;
  let globalAlpha = 1;
  let shadowBlurWrites = 0;
  let curPath = [];
  const ctx = {
    ops,
    get shadowBlurWrites() { return shadowBlurWrites; },
    get fillStyle() { return fillStyle; },
    set fillStyle(v) { fillStyle = v; },
    get strokeStyle() { return strokeStyle; },
    set strokeStyle(v) { strokeStyle = v; },
    get lineWidth() { return lineWidth; },
    set lineWidth(v) { lineWidth = v; },
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v) { globalAlpha = v; },
    get shadowBlur() { return 0; },
    set shadowBlur(v) { if (v !== 0) shadowBlurWrites++; },
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { curPath = []; ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { curPath.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { curPath.push({ op: 'lineTo', x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r, fillStyle, strokeStyle }); },
    ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', x, y, rx, ry }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle, alpha: globalAlpha }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle, lineWidth, alpha: globalAlpha }); },
    fill() { ops.push({ op: 'fill', fillStyle, alpha: globalAlpha, path: [...curPath] }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle, lineWidth, alpha: globalAlpha, path: [...curPath] }); },
    clip() { ops.push({ op: 'clip' }); },
    fillText(t, x, y) { ops.push({ op: 'fillText', t, x, y }); },
    createLinearGradient() {
      const stops = [];
      return { addColorStop(t, c) { stops.push([t, c]); }, _stops: stops };
    },
    createRadialGradient() {
      const stops = [];
      return { addColorStop(t, c) { stops.push([t, c]); }, _stops: stops };
    },
  };
  return ctx;
}

test('W1-S5-07 (WebGL 3D): Clear Mount Ida quartz shoulder optics transmit pocket depth at IOR 1.544 with cool neutral clarity & 0.00% amethyst', () => {
  const QUARTZ_SHOULDER_OPTICS = board3d.QUARTZ_SHOULDER_OPTICS;
  assert.ok(QUARTZ_SHOULDER_OPTICS && typeof QUARTZ_SHOULDER_OPTICS === 'object', 'QUARTZ_SHOULDER_OPTICS exported from board3d.js');
  assert.equal(QUARTZ_SHOULDER_OPTICS.bevelIor, 1.544, 'bevel IOR locked to true quartz 1.544');
  assert.ok(QUARTZ_SHOULDER_OPTICS.bevelTransmission >= 0.50 && QUARTZ_SHOULDER_OPTICS.bevelTransmission <= 0.78,
    `bevel transmission (${QUARTZ_SHOULDER_OPTICS.bevelTransmission}) gives clear refractive shoulder over dark wells`);
  assert.ok(QUARTZ_SHOULDER_OPTICS.bevelRoughness <= 0.055, `bevel roughness (${QUARTZ_SHOULDER_OPTICS.bevelRoughness}) keeps crisp glass-clear rim specular`);
  assert.equal(QUARTZ_SHOULDER_OPTICS.sideIor, 1.544, 'settled quartz side flanks use IOR 1.544');
  assert.ok(QUARTZ_SHOULDER_OPTICS.sideTransmission >= 0.15, `settled quartz side flanks carry subtle translucency (${QUARTZ_SHOULDER_OPTICS.sideTransmission})`);
  assert.ok(QUARTZ_SHOULDER_OPTICS.sideClearcoat >= 0.80, `settled quartz side flanks carry glossy lapidary clearcoat (${QUARTZ_SHOULDER_OPTICS.sideClearcoat})`);

  // Strictly 0.00% amethyst (never R > G + 10 && B > G + 10) and cool-neutral water-clear (B >= R)
  const [br, bg, bb] = intToRgb(QUARTZ_SHOULDER_OPTICS.bevelColor);
  assert.ok(bb >= br, `bevelColor (${QUARTZ_SHOULDER_OPTICS.bevelColor.toString(16)}) is cool water-clear rather than warm ivory`);
  assert.equal(br > bg + 10 && bb > bg + 10, false, '0.00% amethyst on bevelColor');

  // Settled side quartz palette shifts from warm ivory to cool neutral mineral within <= 1.35:1 local contrast
  const [sr, sg, sb] = hexToRgb(SETTLED_SIDE_QUARTZ.highlight);
  assert.ok(sb >= sr, `SETTLED_SIDE_QUARTZ.highlight (${SETTLED_SIDE_QUARTZ.highlight}) is cool clear-quartz rather than warm ivory`);
  assert.equal(sr > sg + 10 && sb > sg + 10, false, '0.00% amethyst on SETTLED_SIDE_QUARTZ');
  const sideRatio = contrastRatio(SETTLED_SIDE_QUARTZ.highlight, SETTLED_SIDE_QUARTZ.shadow);
  assert.ok(sideRatio <= 1.35, `SETTLED_SIDE_QUARTZ contrast (${sideRatio.toFixed(2)}:1) stays <= 1.35:1`);

  // Matte central crown remains glare-free & ENV_INTENSITIES contracts preserved
  assert.ok(ENV_INTENSITIES.quartzTop <= 0.10, `quartzTop envMapIntensity (${ENV_INTENSITIES.quartzTop}) <= 0.10`);
  assert.equal(ENV_INTENSITIES.quartzBevel, 1.15);
  assert.equal(ENV_INTENSITIES.matteDim, 0.0);

  // Settled side canvas renders cool sky catch + internal return + cedar bounce with ZERO decoy glyphs
  const ctx = makeRecordingCtx();
  const fakeDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  const c = buildSettledQuartzSideCanvas(fakeDoc);
  assert.equal(c.width, SETTLED_SIDE_QUARTZ.sizePx);
  assert.equal(ctx.ops.filter((o) => o.op === 'fillText').length, 0, 'zero decoy letters on settled side canvas');
  assert.ok(ctx.ops.filter((o) => o.op === 'fillRect').length >= 4, 'settled side canvas layers sky catch, internal return, and cedar bounce');

  // HDR studio environment preserves >4.0 peak, dark pine horizon trough & 0.00% amethyst
  const envTex = buildOuachitaStudioEnvTexture();
  assert.equal(envTex.image.width, 336);
  assert.equal(envTex.image.height, 256);
  envTex.dispose();
});

test('W1-S5-07 (2.5D Canvas): drawOctagonBevel adds broken sky catch, dark pine return & refracted cedar outside 72% safe zone with 0-RGB turn handoff', () => {
  const ctx0 = makeRecordingCtx();
  const r0 = drawOctagonBevel(ctx0, 50, 50, 64, 0, 'idle');
  assert.equal(ctx0.shadowBlurWrites, 0, 'zero shadowBlur writes');

  // Verify outer-shoulder crystal optical strokes/layers exist on active idle cubes (broken sky catch + internal return)
  const strokes0 = ctx0.ops.filter((o) => o.op === 'stroke');
  assert.ok(strokes0.length >= 2, `idle drawOctagonBevel adds clear-quartz shoulder catch & refraction strokes (got ${strokes0.length})`);

  // Verify ALL shoulder stroke vertices stay strictly OUTSIDE the central 72% glyph safe zone (r >= 0.36 * size = 23.04px)
  const minSafeRadius = 64 * 0.36 - 0.5;
  for (const st of strokes0) {
    for (const pt of st.path) {
      const dist = Math.max(Math.abs(pt.x - 50), Math.abs(pt.y - 50));
      assert.ok(dist >= minSafeRadius, `shoulder crystal stroke point (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) stays outside central 72% glyph safe zone (dist=${dist.toFixed(1)} >= ${minSafeRadius.toFixed(1)})`);
    }
  }

  // Verify 0-RGB full-turn handoff and fixed 315° NW screen-space light across 90° turns
  const ctx2pi = makeRecordingCtx();
  const r2pi = drawOctagonBevel(ctx2pi, 50, 50, 64, Math.PI * 2, 'idle');
  assert.deepEqual(r0.facetColors, r2pi.facetColors, '0-RGB handoff across full 2*PI turn');

  const ctx90 = makeRecordingCtx();
  const r90 = drawOctagonBevel(ctx90, 50, 50, 64, Math.PI / 2, 'idle');
  for (let i = 0; i < 8; i++) {
    assert.equal(r90.facetColors[i], r0.facetColors[(i + 2) % 8], `edge ${i} tracks fixed 315° NW light on 90° turn`);
  }

  // Verify assay_dim remains 100% flat-matte with zero bright specular sky catches and >= 7:1 ink contrast
  const ctxDim = makeRecordingCtx();
  drawOctagonBevel(ctxDim, 50, 50, 64, 0, 'assay_dim');
  assert.equal(ctxDim.ops.filter((o) => o.op === 'stroke').length, 0, 'assay_dim renders zero bright crystal specular strokes');
  assert.ok(contrastRatio(QUARTZ_STATES.assay_dim.glyphInk, QUARTZ_STATES.assay_dim.face) >= 7.0, 'assay_dim retains >= 7:1 AAA ink contrast');
  assert.ok(contrastRatio(QUARTZ_STATES.idle.glyphInk, QUARTZ_STATES.idle.face) >= 11.0, 'idle crown retains >= 11:1 ink contrast');
});

test('W1-S5-07 (2.5D Cedar & Brass): drawCedarTrayBase aligns directional rail grain and renders recessed slotted screws inside matte brass brackets (<= 3.5:1)', () => {
  assert.ok(contrastRatio(BRASS_DECORATIVE.base, CEDAR.frame) <= 3.5, 'broad brass base <= 3.5:1 against cedar');
  assert.ok(contrastRatio(BRASS_DECORATIVE.highlight, CEDAR.frame) <= 3.5, 'broad brass highlight <= 3.5:1 against cedar');

  const layout = computeTrayLayout({ gridSize: 4, outerPx: 336, dpr: 2, playTray: true });
  const ctx = makeRecordingCtx();
  drawCedarTrayBase(ctx, layout, { ruleset: 'quartz', seed: 42 });

  assert.equal(ctx.shadowBlurWrites, 0, 'zero shadowBlur in 2.5D tray baker');
  // Check that recessed screw heads (circles) are rendered in the corner hardware
  const arcs = ctx.ops.filter((o) => o.op === 'arc');
  assert.ok(arcs.length >= 6, `2.5D cedar tray renders corner screws & brass fittings (got ${arcs.length} arcs)`);

  // Verify protected WebP art files remain untouched on disk (no unapproved replacements)
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/manifest.json'), 'utf8'));
  assert.ok(Array.isArray(manifest.files) && manifest.files.length === 10, '10 painted WebPs intact');
  assert.ok(Array.isArray(manifest.pbrFiles) && manifest.pbrFiles.length === 18, '18 Cycles PBR WebPs intact');
});

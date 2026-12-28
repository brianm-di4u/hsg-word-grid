import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BRASS_DECORATIVE,
  CEDAR,
  SEMANTIC_CHANNELS,
  contrastRatio,
} from '../src/js/materials.js';
import {
  BRASS_PLATE_SURFACE,
  ENV_INTENSITIES,
} from '../src/js/board3d.js';
import {
  computeAtlasPlan,
  computeTrayLayout,
  drawCedarTrayBase,
  drawVeilShutter,
} from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeRecording2DContext() {
  const fills = [];
  const strokes = [];
  const arcs = [];
  const blits = [];
  const lines = [];
  let pathOps = [];
  let fillStyle = '';
  let strokeStyle = '';
  let lineWidth = 1;
  let globalAlpha = 1;
  let linearGradWrites = 0;
  let radialGradWrites = 0;
  let shadowBlurWrites = 0;

  return {
    get fills() { return fills; },
    get strokes() { return strokes; },
    get arcs() { return arcs; },
    get blits() { return blits; },
    get lines() { return lines; },
    get linearGradWrites() { return linearGradWrites; },
    get radialGradWrites() { return radialGradWrites; },
    get shadowBlurWrites() { return shadowBlurWrites; },
    get fillStyle() { return fillStyle; },
    set fillStyle(v) { fillStyle = v; },
    get strokeStyle() { return strokeStyle; },
    set strokeStyle(v) { strokeStyle = v; },
    get lineWidth() { return lineWidth; },
    set lineWidth(v) { lineWidth = v; },
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v) { globalAlpha = v; },
    set shadowBlur(v) { if (v) shadowBlurWrites++; },
    set font(_v) {},
    set textAlign(_v) {},
    set textBaseline(_v) {},
    save() {},
    restore() {},
    clip() {},
    transform() {},
    translate() {},
    rotate() {},
    scale() {},
    setLineDash() {},
    clearRect() {},
    fillRect(x, y, w, h) { fills.push({ kind: 'rect', x, y, w, h, fillStyle, globalAlpha }); },
    strokeRect(x, y, w, h) { strokes.push({ kind: 'rect', x, y, w, h, strokeStyle, lineWidth }); },
    fillText() {},
    beginPath() { pathOps = []; },
    closePath() {},
    moveTo(x, y) { pathOps.push({ op: 'M', x, y }); },
    lineTo(x, y) { pathOps.push({ op: 'L', x, y }); },
    arc(x, y, r) { arcs.push({ x, y, r, fillStyle, strokeStyle }); },
    ellipse(x, y, rx, ry) { arcs.push({ x, y, r: Math.min(rx, ry), fillStyle, strokeStyle }); },
    fill() { fills.push({ kind: 'path', ops: [...pathOps], fillStyle, globalAlpha }); },
    stroke() {
      strokes.push({ kind: 'path', ops: [...pathOps], strokeStyle, lineWidth });
      for (let i = 0; i < pathOps.length - 1; i++) {
        if (pathOps[i].op === 'M' && pathOps[i + 1].op === 'L') {
          lines.push({
            x0: pathOps[i].x,
            y0: pathOps[i].y,
            x1: pathOps[i + 1].x,
            y1: pathOps[i + 1].y,
            strokeStyle,
            lineWidth,
          });
        }
      }
    },
    drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
      blits.push({ img, sx, sy, sw, sh, dx, dy, dw, dh, globalAlpha });
    },
    createLinearGradient() {
      linearGradWrites++;
      return { addColorStop() {} };
    },
    createRadialGradient() {
      radialGradWrites++;
      return { addColorStop() {} };
    },
  };
}

test('W2-S1-05 / W3-S2-03 / W3-S5-07: BRASS_DECORATIVE & BRASS_PLATE_SURFACE separate broad tray plates from loupe & Last Light', () => {
  // 1. Plate-specific matte tokens stay strictly <= 3.5:1 against cedar frame
  for (const key of ['base', 'highlight', 'plateBase', 'plateLit', 'plateShaded', 'plateEdgeCatch']) {
    assert.equal(typeof BRASS_DECORATIVE[key], 'string', `BRASS_DECORATIVE.${key} defined`);
    const cr = contrastRatio(BRASS_DECORATIVE[key], CEDAR.frame);
    assert.ok(cr <= BRASS_DECORATIVE.maxContrastOnCedar, `BRASS_DECORATIVE.${key} (${cr.toFixed(2)}:1) <= 3.5:1 vs CEDAR.frame`);
  }
  assert.equal(BRASS_DECORATIVE.maxContrastOnCedar, 3.5);
  assert.equal(BRASS_DECORATIVE.maxLocalWearRatio, 1.35);
  assert.equal(BRASS_DECORATIVE.maxWorktopContrastRatio, 1.4);
  assert.ok(
    contrastRatio(BRASS_DECORATIVE.plateBase, CEDAR.frame) < contrastRatio(BRASS_DECORATIVE.highlight, CEDAR.frame),
    'broad plate interior stays quieter than thin chamfer edge catch',
  );
  assert.ok(
    contrastRatio(BRASS_DECORATIVE.plateBase, BRASS_DECORATIVE.screwSlot) >= 1.8,
    'dark recessed screw slot separates clearly against broad plate',
  );

  // 2. WebGL BRASS_PLATE_SURFACE separates broad tray fittings from handheld loupe & preserves locked invariants
  assert.ok(BRASS_PLATE_SURFACE && typeof BRASS_PLATE_SURFACE === 'object', 'board3d exports BRASS_PLATE_SURFACE');
  assert.equal(ENV_INTENSITIES.brassAntique, 0.95, 'existing ENV_INTENSITIES.brassAntique contract preserved');
  assert.ok(ENV_INTENSITIES.quartzTop <= 0.10, 'glare-free quartzTop env intensity preserved');
  assert.ok(
    ENV_INTENSITIES.brassPlate > 0 && ENV_INTENSITIES.brassPlate < ENV_INTENSITIES.loupeBrass,
    `broad brassPlate env (${ENV_INTENSITIES.brassPlate}) stays strictly below loupeBrass (${ENV_INTENSITIES.loupeBrass})`,
  );
  assert.ok(
    ENV_INTENSITIES.loupeBrass < ENV_INTENSITIES.brassAntique,
    `tempered loupeBrass env (${ENV_INTENSITIES.loupeBrass}) stays below raw brassAntique (${ENV_INTENSITIES.brassAntique})`,
  );
  assert.ok(
    BRASS_PLATE_SURFACE.pbrPlateRoughness > BRASS_PLATE_SURFACE.pbrLoupeRoughness,
    'broad plates have higher effective PBR roughness than handheld loupe',
  );
  assert.ok(
    BRASS_PLATE_SURFACE.pbrPlateMetalness < BRASS_PLATE_SURFACE.pbrLoupeMetalness,
    'broad plates have lower effective PBR metalness than handheld loupe',
  );
  assert.ok(
    BRASS_PLATE_SURFACE.pbrPlateAoIntensity > BRASS_PLATE_SURFACE.pbrLoupeAoIntensity,
    'broad plates apply stronger crevice AO darkening than handheld loupe',
  );
  assert.ok(
    BRASS_PLATE_SURFACE.gleamMaxIntensity <= 0.18,
    `transient Midway brass gleam intensity (${BRASS_PLATE_SURFACE.gleamMaxIntensity}) stays restrained`,
  );

  // 3. Static wiring check in board3d.js: setPbrImages separates [brassMat, brassEscutcheonMat] from loupeBrassMat
  const b3dSrc = fs.readFileSync(path.join(ROOT, 'src/js/board3d.js'), 'utf8');
  assert.match(
    b3dSrc,
    /const brassMat = registerEnvMat\([\s\S]*?ENV_INTENSITIES\.brassPlate/,
    'brassMat uses dedicated ENV_INTENSITIES.brassPlate',
  );
  assert.match(
    b3dSrc,
    /const brassEscutcheonMat = registerEnvMat\([\s\S]*?ENV_INTENSITIES\.brassPlate/,
    'brassEscutcheonMat uses dedicated ENV_INTENSITIES.brassPlate',
  );
  assert.match(
    b3dSrc,
    /for \(const m of \[brassMat, brassEscutcheonMat\]\) \{[\s\S]*?pbrPlateRoughness[\s\S]*?pbrPlateMetalness/,
    'setPbrImages applies plate-specific roughness & metalness separately from loupeBrassMat',
  );
  assert.match(
    b3dSrc,
    /loupeBrassMat\.roughness = BRASS_PLATE_SURFACE\.pbrLoupeRoughness;[\s\S]*?loupeBrassMat\.metalness = BRASS_PLATE_SURFACE\.pbrLoupeMetalness;/,
    'setPbrImages applies distinct handheld loupe profile to loupeBrassMat',
  );
  assert.equal(SEMANTIC_CHANNELS.duskOchre.allowedOnCubeFace, false, 'Last Light Dusk Ochre remains strictly off-cube');
});

test('W3-S3-05 / W3-S4-06 / W3-S5-09 (2.5D Canvas): front cedar end-grain, varied fibers, weathered brass brackets, distinct screw slot angles & zero-gradient Veil latch', () => {
  const lay320Plan = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2, stageWidth: 320, stageHeight: 568 });
  const plan320 = computeAtlasPlan(lay320Plan);
  assert.ok(plan320.wallStripBytes <= 16 * 1024, `wallStripCanvas (${plan320.wallStripBytes} B) <= 16 KiB`);
  assert.ok(plan320.atlasVramBytes <= 2 * 1024 * 1024, `atlas VRAM (${plan320.atlasVramBytes} B) <= 2 MiB`);

  const wallStripCanvas = { width: plan320.wallStripW, height: plan320.wallStripH, tag: 'wallStrip' };

  for (const cfg of [
    { label: 'desktop-4x4', outerPx: 500, gridSize: 4, stageWidth: 960, stageHeight: 800 },
    { label: 'compact-320-5x5', outerPx: 256, gridSize: 5, stageWidth: 320, stageHeight: 568 },
  ]) {
    const layout = computeTrayLayout({
      outerPx: cfg.outerPx,
      gridSize: cfg.gridSize,
      dpr: 2,
      stageWidth: cfg.stageWidth,
      stageHeight: cfg.stageHeight,
    });
    const ctx = makeRecording2DContext();
    drawCedarTrayBase(ctx, layout, {
      ruleset: 'quartz',
      seed: 404,
      wallStripCanvas,
      wallStripPlan: plan320,
    });

    // 1. Reuses cached wallStripCanvas for longitudinal rail grain AND cut end-grain (including front tenons)
    const grainBlits = ctx.blits.filter((b) => b.img === wallStripCanvas);
    const endGrainBlits = grainBlits.filter((b) => b.sy === plan320.cedarEndGrainY);
    assert.ok(
      endGrainBlits.length >= 4,
      `${cfg.label}: drawCedarTrayBase blits cut cedar end-grain across side walls & front tenons (got ${endGrainBlits.length})`,
    );

    // 2. Broad fitted brackets use plateBase/plateShaded rather than broad solid highlight blocks (thin <=1px chamfer catches allowed)
    const plateBaseFills = ctx.fills.filter((f) => f.fillStyle === BRASS_DECORATIVE.plateBase);
    const broadHighlightFills = ctx.fills.filter((f) => {
      if (f.fillStyle !== BRASS_DECORATIVE.highlight || f.kind !== 'path' || !Array.isArray(f.ops) || f.ops.length < 4) return false;
      let minEdge = Infinity;
      for (let i = 0; i < 4; i++) {
        const a = f.ops[i];
        const b = f.ops[(i + 1) % 4];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d < minEdge) minEdge = d;
      }
      return minEdge >= 4;
    });
    assert.ok(plateBaseFills.length >= 4, `${cfg.label}: weathered plateBase fills used for broad brass brackets (${plateBaseFills.length})`);
    assert.equal(broadHighlightFills.length, 0, `${cfg.label}: zero broad solid highlight blocks on brass brackets`);

    // 3. Recessed countersunk dark screw sockets & individually angled dark milled screw slots
    const recessArcs = ctx.arcs.filter((a) => a.fillStyle === BRASS_DECORATIVE.screwRecess);
    assert.ok(recessArcs.length >= 6, `${cfg.label}: countersunk dark screw recesses on 2 front + 4 top corners (got ${recessArcs.length})`);
    const slotLines = ctx.lines.filter((l) => l.strokeStyle === BRASS_DECORATIVE.screwSlot);
    assert.ok(slotLines.length >= 6, `${cfg.label}: dark milled screw slots drawn on 2 front + 4 top corners (got ${slotLines.length})`);
    const uniqueAngles = new Set(slotLines.map((l) => Math.round((Math.atan2(l.y1 - l.y0, l.x1 - l.x0) * 180) / Math.PI)));
    assert.ok(
      uniqueAngles.size >= 4,
      `${cfg.label}: screw slot angles vary individually rather than repeating one fixed diagonal (got ${uniqueAngles.size} distinct angles)`,
    );

    // 4. Zero shadowBlur anywhere in tray bake
    assert.equal(ctx.shadowBlurWrites, 0, `${cfg.label}: zero shadowBlur writes`);
  }

  // 5. drawVeilShutter across all 4 rotations: zero gradients, zero shadowBlur, recessed slotted pull rivets
  const lay320 = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2, stageWidth: 320, stageHeight: 568 });
  for (let rot = 0; rot < 4; rot++) {
    const vCtx = makeRecording2DContext();
    drawVeilShutter(vCtx, lay320, {
      openProgress: 0,
      rotation: rot,
      skipBackdrop: true,
      wallStripCanvas,
      wallStripPlan: plan320,
    });
    assert.equal(vCtx.linearGradWrites, 0, `rot=${rot} drawVeilShutter allocates 0 linear gradients`);
    assert.equal(vCtx.radialGradWrites, 0, `rot=${rot} drawVeilShutter allocates 0 radial gradients`);
    assert.equal(vCtx.shadowBlurWrites, 0, `rot=${rot} drawVeilShutter allocates 0 shadowBlur`);
    const rivetSlots = vCtx.lines.filter((l) => l.strokeStyle === BRASS_DECORATIVE.screwSlot);
    assert.equal(rivetSlots.length, 2, `rot=${rot} drawVeilShutter renders 2 dark slotted pull fasteners`);
  }
});

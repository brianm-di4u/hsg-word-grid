// W2-B13 (W3-S2-05 / qs-surface-timber-lid):
// Verifies cedar grain alignment, slat/frame UV variation, cut end-grain placement,
// pull contact shading, four-point enameled compass separation (inset rim + tiny NW glazed reflection),
// low-key Pause Veil luminance ceiling (< 120 gray), broad brass <= 3.5:1 vs cedar,
// bounded cedar grain atlas VRAM (<= 16 KiB within <= 2 MiB atlas / <= 8 MiB total),
// and zero per-frame gradients or shadowBlur across both WebGL 3D (board3d.js) and 2.5D Canvas (render.js).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import '../src/js/pieces-mesh.js';
import { THREE } from '../src/js/three-lib.js';
import * as board3d from '../src/js/board3d.js';
import {
  BRASS_DECORATIVE,
  CEDAR,
  contrastRatio,
} from '../src/js/materials.js';
import { RENDER_BUDGETS } from '../src/js/config.js';
import {
  bakeWallStripAtlas,
  computeAtlasPlan,
  computeTrayLayout,
  drawCedarTrayBase,
  drawVeilShutter,
} from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function intToHex(n) {
  return `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
}

function grayLuma(hex) {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function makeInstrumentedCtx() {
  const ops = [];
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  let lineWidth = 1;
  let globalAlpha = 1;
  let shadowBlurWrites = 0;
  let linearGradWrites = 0;
  let radialGradWrites = 0;
  let curPath = [];
  const ctx = {
    ops,
    get shadowBlurWrites() { return shadowBlurWrites; },
    get linearGradWrites() { return linearGradWrites; },
    get radialGradWrites() { return radialGradWrites; },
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
    setTransform(...a) { ops.push({ op: 'setTransform', a }); },
    transform(...a) { ops.push({ op: 'transform', a }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    rotate(r) { ops.push({ op: 'rotate', r }); },
    scale(x, y) { ops.push({ op: 'scale', x, y }); },
    clearRect(x, y, w, h) { ops.push({ op: 'clearRect', x, y, w, h }); },
    beginPath() { curPath = []; ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { curPath.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { curPath.push({ op: 'lineTo', x, y }); },
    arc(x, y, r, sa, ea) { ops.push({ op: 'arc', x, y, r, sa, ea, fillStyle, strokeStyle }); },
    ellipse(x, y, rx, ry, rot, sa, ea) { ops.push({ op: 'ellipse', x, y, rx, ry, rot, sa, ea, fillStyle, strokeStyle }); },
    rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
    clip() { ops.push({ op: 'clip' }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle, alpha: globalAlpha }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle, lineWidth, alpha: globalAlpha }); },
    fill() { ops.push({ op: 'fill', fillStyle, alpha: globalAlpha, path: [...curPath] }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle, lineWidth, alpha: globalAlpha, path: [...curPath] }); },
    fillText(text, x, y) { ops.push({ op: 'fillText', text, x, y, fillStyle }); },
    drawImage(img, ...args) { ops.push({ op: 'drawImage', img, args }); },
    createLinearGradient(...args) {
      linearGradWrites++;
      const stops = [];
      return { addColorStop(t, c) { stops.push([t, c]); }, _stops: stops, _args: args };
    },
    createRadialGradient(...args) {
      radialGradWrites++;
      const stops = [];
      return { addColorStop(t, c) { stops.push([t, c]); }, _stops: stops, _args: args };
    },
  };
  return ctx;
}

test('W3-S2-05 (WebGL 3D): LID_COVER_SURFACE separates dark enameled dial, clear glazed dome & burnished brass star within low-key cover bounds', () => {
  const cfg = board3d.LID_COVER_SURFACE;
  assert.ok(cfg && typeof cfg === 'object', 'board3d exports LID_COVER_SURFACE config');

  // Deep fired-enamel dial ground must separate cleanly (>= 2.2:1) from burnished lid brass
  const dialCenterHex = cfg.dialCenterHex;
  const dialEdgeHex = cfg.dialEdgeHex;
  const brassHex = intToHex(cfg.veilBrassColor);
  const cedarHex = intToHex(cfg.veilSlatColor);
  assert.ok(grayLuma(dialCenterHex) <= 36, `low-key enamel dial stays deep dark slate (${dialCenterHex}, luma=${grayLuma(dialCenterHex).toFixed(1)} <= 36)`);
  assert.ok(grayLuma(dialEdgeHex) < grayLuma(dialCenterHex), 'enamel dial shades deeper toward bezel rim');
  assert.ok(contrastRatio(brassHex, dialCenterHex) >= 2.2, `lid brass vs dark enamel dial contrast >= 2.2:1 (got ${contrastRatio(brassHex, dialCenterHex).toFixed(2)}:1)`);
  assert.ok(contrastRatio(brassHex, cedarHex) <= BRASS_DECORATIVE.maxContrastOnCedar, `lid broad brass vs cedar stays <= 3.5:1 (got ${contrastRatio(brassHex, cedarHex).toFixed(2)}:1)`);

  // Optical dome must be clear glazing (not milky smoked 0x48524f @ 0.24 opacity) with tiny reflection
  assert.ok(cfg.glassOpacity <= 0.14 && cfg.glassOpacity >= 0.05, `glass dome opacity stays clear low-veil (got ${cfg.glassOpacity})`);
  assert.ok(cfg.glassClearcoat >= 0.75, `glass dome keeps crisp clearcoat sheen (${cfg.glassClearcoat})`);
  assert.ok(cfg.glassEnvIntensity >= 0.26 && cfg.glassEnvIntensity <= 0.48, `glass dome envMapIntensity delivers tiny specular glint (${cfg.glassEnvIntensity})`);
  assert.ok(cfg.dialRoughness <= 0.40, `enamel dial roughness stays glazed (${cfg.dialRoughness})`);

  // Verify buildCompassDialTex(lowKey=true) uses deep slate enamel & chapter ring with 0 text errors
  const dialCtx = makeInstrumentedCtx();
  const fakeDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => dialCtx }) };
  const fakeRenderer = { capabilities: { getMaxAnisotropy: () => 8 } };
  assert.equal(typeof board3d.buildCompassDialTex, 'function', 'board3d exports buildCompassDialTex');
  const dialTex = board3d.buildCompassDialTex(fakeDoc, fakeRenderer, true, 8);
  assert.ok(dialCtx.ops.some((o) => o.op === 'fillText' && o.text === 'N'), 'low-key compass dial paints N cardinal mark');
  assert.ok(dialCtx.ops.filter((o) => o.op === 'arc').length >= 2, 'low-key compass dial paints inset chapter rings');
  dialTex.dispose();

  // Verify buildVeilCoverTex paints 7 distinct slats, zero text, and dark pull contact shade
  const slatCtx = makeInstrumentedCtx();
  const slatDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => slatCtx }) };
  const slatTex = board3d.buildVeilCoverTex(slatDoc, fakeRenderer, 8);
  assert.equal(slatCtx.ops.filter((o) => o.op === 'fillText').length, 0, 'buildVeilCoverTex stays strictly unlettered');
  assert.ok(slatCtx.ops.filter((o) => o.op === 'fillRect').length >= 300, 'buildVeilCoverTex paints multi-slat fibers & contact shade');
  slatTex.dispose();
});

test('W3-S2-05 (WebGL 3D): applySluiceLidSurfaceVariation staggers 7 cedar slat UVs, aligns frame rails, shades miters & differentiates compass/pull brass', () => {
  assert.equal(typeof board3d.applySluiceLidSurfaceVariation, 'function', 'board3d exports applySluiceLidSurfaceVariation');
  const dec = board3d.decodePiece('sluice_lid');
  const group = new THREE.Group();
  for (const grp of dec.groups) {
    const mesh = new THREE.Mesh(grp.geo.clone(), new THREE.MeshStandardMaterial({ vertexColors: true }));
    mesh.name = grp.name;
    group.add(mesh);
  }
  const summary = board3d.applySluiceLidSurfaceVariation(group);
  assert.ok(summary && summary.slatCount === 7, 'modulates all 7 cedar_lid slats');

  // Verify 7 slats no longer share identical [0,1] U ranges (distinct board UV stagger!)
  const slatMesh = group.children.find((c) => c.name === 'cedar_lid');
  const uv = slatMesh.geometry.getAttribute('uv');
  const col = slatMesh.geometry.getAttribute('color');
  const uMins = [];
  const slatTones = [];
  for (let si = 0; si < 7; si++) {
    const i0 = si * 4;
    const us = [uv.getX(i0), uv.getX(i0 + 1), uv.getX(i0 + 2), uv.getX(i0 + 3)];
    uMins.push(+Math.min(...us).toFixed(3));
    slatTones.push(+col.getX(i0).toFixed(3));
  }
  assert.ok(new Set(uMins).size >= 6, `all 7 cedar slats have staggered grain U offsets (got ${uMins.join(',')})`);
  for (let si = 1; si < 7; si++) {
    assert.notEqual(uMins[si], uMins[si - 1], `adjacent slats ${si - 1} and ${si} never repeat identical UV phase`);
  }
  assert.ok(Math.max(...slatTones) - Math.min(...slatTones) >= 0.08, `slats carry restrained board-to-board tone variation (${slatTones.join(',')})`);
  assert.ok(Math.max(...slatTones) / Math.min(...slatTones) <= 1.35, 'slat tone variation stays strictly <= 1.35:1');

  // Verify brass_veil distinguishes star/North tip above inset ring groove and darkens pull escutcheon contact skirt
  const brassMesh = group.children.find((c) => c.name === 'brass_veil');
  const bp = brassMesh.geometry.getAttribute('position');
  const bc = brassMesh.geometry.getAttribute('color');
  let starMax = 0;
  let innerRingMin = 9;
  let pullBaseMin = 9;
  let pullArchMax = 0;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i);
    const rComp = Math.hypot(x, z + 0.22);
    const l = bc.getX(i);
    if (rComp <= 0.385 && y >= 0.098) starMax = Math.max(starMax, l);
    else if (rComp > 0.385 && rComp <= 0.435) innerRingMin = Math.min(innerRingMin, l);
    if (z > 1.35 && y <= 0.106) pullBaseMin = Math.min(pullBaseMin, l);
    if (z > 1.35 && y > 0.22) pullArchMax = Math.max(pullArchMax, l);
  }
  assert.ok(starMax > innerRingMin + 0.25, `compass star highlights cleanly above inset ring groove (${starMax.toFixed(2)} vs ${innerRingMin.toFixed(2)})`);
  assert.ok(pullArchMax > pullBaseMin + 0.25, `pull handle arch separates above compressed escutcheon contact shade (${pullArchMax.toFixed(2)} vs ${pullBaseMin.toFixed(2)})`);
});

test('W3-S2-05 (2.5D Canvas): bounded baked cedar grain strip fits <= 16 KiB wallStripCanvas and powers drawCedarTrayBase + drawVeilShutter with 0 hot-path gradients', () => {
  // 1. Verify computeAtlasPlan fits bounded cedar grain + end-grain strip inside <= 16,384 B wallStripCanvas
  for (const cfg of [
    { outerPx: 256, gridSize: 5, dpr: 2, label: '320-compact-5x5' },
    { outerPx: 336, gridSize: 4, dpr: 2, label: '390-mobile-4x4' },
    { outerPx: 500, width: 960, height: 800, gridSize: 5, dpr: 1, label: 'desktop-5x5' },
  ]) {
    const lay = computeTrayLayout(cfg);
    const plan = computeAtlasPlan(lay);
    assert.ok(plan.cedarGrainX >= 48, `[${cfg.label}] cedar grain strip placed cleanly after quartz columns`);
    assert.ok(plan.cedarGrainW >= 64, `[${cfg.label}] cedar grain strip has >= 64px horizontal fiber span`);
    assert.ok(plan.cedarPlankCount >= 4, `[${cfg.label}] bakes >= 4 distinct cedar plank lanes`);
    assert.ok(plan.cedarEndGrainH >= 6, `[${cfg.label}] bakes dedicated cut end-grain lane`);
    assert.ok(plan.wallStripBytes <= 16384, `[${cfg.label}] wallStripBytes (${plan.wallStripBytes}) <= 16,384 B`);
    assert.ok(plan.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes, `[${cfg.label}] atlasVramBytes <= 2 MiB`);
    assert.ok(plan.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `[${cfg.label}] totalCanvasVramBytes <= 8 MiB`);
  }

  // 2. Bake wallStripAtlas (quartz + cedar grain + cut end-grain) once
  const lay320 = computeTrayLayout({ outerPx: 256, gridSize: 5, dpr: 2, playTray: true });
  const plan320 = computeAtlasPlan(lay320);
  const stripCtx = makeInstrumentedCtx();
  const stripCanvas = { width: plan320.wallStripW, height: plan320.wallStripH, _tag: 'wallStripCanvas' };
  const bakeInfo = bakeWallStripAtlas(stripCtx, plan320);
  assert.equal(stripCtx.shadowBlurWrites, 0, 'bakeWallStripAtlas writes 0 shadowBlur');
  assert.ok(bakeInfo.cedarPlanksBaked >= 4 && bakeInfo.endGrainBaked === true, 'bakeWallStripAtlas bakes cedar planks & cut end-grain');

  // 3. drawCedarTrayBase reuses the baked cedar grain strip on rails & cut walls
  const trayCtx = makeInstrumentedCtx();
  drawCedarTrayBase(trayCtx, lay320, {
    ruleset: 'quartz',
    seed: 42,
    wallStripCanvas: stripCanvas,
    wallStripPlan: plan320,
  });
  const trayGrainBlits = trayCtx.ops.filter((o) => o.op === 'drawImage' && o.img === stripCanvas);
  assert.ok(trayGrainBlits.length >= 6, `drawCedarTrayBase reuses baked cedar grain strip on rails & walls (got ${trayGrainBlits.length} blits)`);
  assert.ok(
    trayGrainBlits.some((b) => b.args[1] >= plan320.cedarEndGrainY),
    'drawCedarTrayBase uses cut end-grain lane strictly on cut outer faces',
  );

  // 4. drawVeilShutter reuses baked grain strip across all 4 rotations with 0 per-frame gradients & 0 shadowBlur!
  for (const rot of [0, 1, 2, 3]) {
    const veilCtx = makeInstrumentedCtx();
    const meta = drawVeilShutter(veilCtx, lay320, {
      openProgress: 0,
      rotation: rot,
      dailyDateStr: '2026-12-25',
      skipBackdrop: true,
      wallStripCanvas: stripCanvas,
      wallStripPlan: plan320,
    });
    assert.equal(veilCtx.linearGradWrites, 0, `rot=${rot} drawVeilShutter allocates 0 linear gradients`);
    assert.equal(veilCtx.radialGradWrites, 0, `rot=${rot} drawVeilShutter allocates 0 radial gradients`);
    assert.equal(veilCtx.shadowBlurWrites, 0, `rot=${rot} drawVeilShutter writes 0 shadowBlur`);

    const grainBlits = veilCtx.ops.filter((o) => o.op === 'drawImage' && o.img === stripCanvas);
    assert.ok(grainBlits.length >= 11, `rot=${rot} drawVeilShutter blits baked grain on 7 slats + 4 mitered rails + cut lip (got ${grainBlits.length})`);
    const endGrainBlits = grainBlits.filter((b) => b.args[1] >= plan320.cedarEndGrainY);
    const longGrainBlits = grainBlits.filter((b) => b.args[1] < plan320.cedarEndGrainY);
    assert.ok(endGrainBlits.length >= 1 && endGrainBlits.length <= 2, `rot=${rot} shows end grain ONLY at exposed cuts (got ${endGrainBlits.length})`);
    assert.ok(longGrainBlits.length >= 10, `rot=${rot} aligns longitudinal grain along rails and slats (got ${longGrainBlits.length})`);

    assert.equal(meta.usedGrainStrip, true, `rot=${rot} reports usedGrainStrip=true`);
    assert.equal(meta.hasMiteredFrame, true, `rot=${rot} draws mitered cedar lid frame`);
    assert.equal(meta.hasCutEndGrain, true, `rot=${rot} renders cut end grain on front lip`);
    assert.equal(meta.hasPullContactShade, true, `rot=${rot} compresses contact shade below pull`);
    assert.equal(meta.hasInsetCompassRing, true, `rot=${rot} renders inset compass bezel ring`);
    assert.equal(meta.hasEnamelGlint, true, `rot=${rot} renders tiny glazed enamel reflection`);
    assert.ok(meta.compassDialHex && meta.compassNeedleHex, `rot=${rot} exposes compass surface tokens`);
    assert.ok(
      contrastRatio(meta.compassNeedleHex, meta.compassDialHex) >= 2.4,
      `rot=${rot} 2.5D compass needle vs dark enamel dial contrast >= 2.4:1 (got ${contrastRatio(meta.compassNeedleHex, meta.compassDialHex).toFixed(2)}:1)`,
    );
    assert.ok(
      grayLuma(meta.compassNeedleHex) < 120 && grayLuma(meta.compassDialHex) < 40,
      `rot=${rot} 2.5D compass stays within low-key Pause Veil ceiling (<120 gray)`,
    );
  }
});

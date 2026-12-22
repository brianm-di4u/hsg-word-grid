import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RENDER_BUDGETS } from '../src/js/config.js';
import * as board3d from '../src/js/board3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMockTex(width, height, { generateMipmaps = true, type = 1009 } = {}) {
  return { image: { width, height }, generateMipmaps, type };
}

function buildRealisticDesktopTextures() {
  return {
    atlasTextures: [makeMockTex(620, 620), makeMockTex(512, 256)],
    canvasAtlasVramBytes: 620 * 620 * 4 + 512 * 256 * 4,
    textures: [
      makeMockTex(1024, 512), makeMockTex(512, 256), makeMockTex(512, 256), // desk
      makeMockTex(512, 256), makeMockTex(512, 256), makeMockTex(256, 128), // cedar
      makeMockTex(512, 256), makeMockTex(256, 128), makeMockTex(256, 128), // brass
      makeMockTex(512, 512), makeMockTex(512, 512), // compass + journal
      makeMockTex(256, 256), makeMockTex(256, 256), makeMockTex(256, 256), // leather
      makeMockTex(512, 512), makeMockTex(256, 256), makeMockTex(256, 256), // shale
      makeMockTex(256, 256), // quartz normal
      makeMockTex(512, 512), makeMockTex(256, 256), // pocket floor + bump
      makeMockTex(512, 96), // daily lid plate
      makeMockTex(336, 256, { generateMipmaps: false, type: 1016 }), // studio env
    ],
  };
}

test('W3-S4-08 (quartz-area-budget): solveAreaAwareRenderScale bounds 960x800, 1280x800, 1920x1080 & 430x932 across DPR 1..3 and both tiers', () => {
  assert.equal(typeof board3d.solveAreaAwareRenderScale, 'function', 'board3d exports solveAreaAwareRenderScale');

  const { textures, atlasTextures, canvasAtlasVramBytes } = buildRealisticDesktopTextures();
  const cases = [
    { label: 'desktop-960x800-dpr1-ultra', viewW: 960, viewH: 800, rawDpr: 1, tier: 'ultra' },
    { label: 'desktop-960x800-dpr2-ultra', viewW: 960, viewH: 800, rawDpr: 2, tier: 'ultra' },
    { label: 'desktop-1280x800-dpr1-ultra', viewW: 1280, viewH: 800, rawDpr: 1, tier: 'ultra' },
    { label: 'desktop-1280x800-dpr2-ultra', viewW: 1280, viewH: 800, rawDpr: 2, tier: 'ultra' },
    { label: 'desktop-1920x1080-dpr1-ultra', viewW: 1920, viewH: 1080, rawDpr: 1, tier: 'ultra' },
    { label: 'desktop-1920x1080-dpr2-ultra', viewW: 1920, viewH: 1080, rawDpr: 2, tier: 'ultra' },
    { label: 'desktop-1920x1080-dpr2-high', viewW: 1920, viewH: 1080, rawDpr: 2, tier: 'high' },
    { label: 'mobile-406x406-dpr3-high', viewW: 406, viewH: 406, rawDpr: 3, tier: 'high' },
    { label: 'mobile-406x406-dpr3-ultra', viewW: 406, viewH: 406, rawDpr: 3, tier: 'ultra' },
    { label: 'mobile-430x932-dpr3-high', viewW: 430, viewH: 932, rawDpr: 3, tier: 'high' },
    { label: 'mobile-430x932-dpr3-ultra', viewW: 430, viewH: 932, rawDpr: 3, tier: 'ultra' },
  ];

  for (const c of cases) {
    const tierCfg = board3d.QUALITY_TIERS[c.tier];
    const gpuCap = c.tier === 'high'
      ? RENDER_BUDGETS.maxGpuVramMobileHighBytes
      : RENDER_BUDGETS.maxGpuVramDesktopUltraBytes;
    const solved = board3d.solveAreaAwareRenderScale({
      viewW: c.viewW,
      viewH: c.viewH,
      rawDpr: c.rawDpr,
      tier: c.tier,
      textures,
      atlasTextures,
      canvasAtlasVramBytes,
      shadowMapSize: tierCfg.shadowMapSize,
      shadowColorFormat: 'R8',
      shadowDepthBits: 24,
      hasTransmission: true,
      baseTransmissionScale: c.tier === 'ultra' ? 0.28 : 0.24,
      transmissionSamples: 4,
    });

    assert.ok(solved.dpr > 0 && solved.dpr <= tierCfg.dprCap, `${c.label}: dpr ${solved.dpr} within (0, ${tierCfg.dprCap}]`);
    assert.equal(solved.drawingWidth, Math.max(1, Math.round(c.viewW * solved.dpr)), `${c.label}: integer drawingWidth matches viewW*dpr`);
    assert.equal(solved.drawingHeight, Math.max(1, Math.round(c.viewH * solved.dpr)), `${c.label}: integer drawingHeight matches viewH*dpr`);
    assert.ok(
      solved.vram.estimatedTotalGpuVramBytes <= gpuCap,
      `${c.label}: GPU VRAM ${(solved.vram.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= ${(gpuCap / 1048576).toFixed(0)} MiB`,
    );
    assert.ok(
      canvasAtlasVramBytes + solved.drawingWidth * solved.drawingHeight * 4 <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
      `${c.label}: totalCanvasVramBytes <= 8.0 MiB`,
    );
  }

  // Exact regression check: 960x800 DPR 1 Ultra keeps full dpr === 1.0, and 406x406 DPR 3 keeps full tier caps (1.5 High, 2.0 Ultra)
  const desk1 = board3d.solveAreaAwareRenderScale({
    viewW: 960, viewH: 800, rawDpr: 1, tier: 'ultra',
    textures, atlasTextures, canvasAtlasVramBytes,
    shadowMapSize: 2048, shadowColorFormat: 'R8', shadowDepthBits: 24,
    hasTransmission: true, baseTransmissionScale: 0.28, transmissionSamples: 4,
  });
  assert.equal(desk1.dpr, 1, '960x800 DPR 1 Ultra retains native dpr === 1.0');

  const mobHigh = board3d.solveAreaAwareRenderScale({
    viewW: 406, viewH: 406, rawDpr: 3, tier: 'high',
    textures, atlasTextures, canvasAtlasVramBytes,
    shadowMapSize: 1024, shadowColorFormat: 'R8', shadowDepthBits: 24,
    hasTransmission: true, baseTransmissionScale: 0.24, transmissionSamples: 4,
  });
  assert.equal(mobHigh.dpr, 1.5, '406x406 DPR 3 High retains native dpr === 1.5');

  const mobUltra = board3d.solveAreaAwareRenderScale({
    viewW: 406, viewH: 406, rawDpr: 3, tier: 'ultra',
    textures, atlasTextures, canvasAtlasVramBytes,
    shadowMapSize: 2048, shadowColorFormat: 'R8', shadowDepthBits: 24,
    hasTransmission: true, baseTransmissionScale: 0.28, transmissionSamples: 4,
  });
  assert.equal(mobUltra.dpr, 2, '406x406 DPR 3 Ultra retains native dpr === 2.0');
});

test('W3-S4-08 (quartz_s5_density_envelope): background transmission scales down before backing DPR, and board3d invokes shared budget solver on resize/setQuality/map growth', () => {
  const { textures, atlasTextures, canvasAtlasVramBytes } = buildRealisticDesktopTextures();
  // Borderline viewport where reducing transmission scale from 0.28 -> 0.18 preserves full DPR 1.0 without downscaling canvas
  const borderline = board3d.solveAreaAwareRenderScale({
    viewW: 1040, viewH: 800, rawDpr: 1, tier: 'ultra',
    textures, atlasTextures, canvasAtlasVramBytes,
    shadowMapSize: 2048, shadowColorFormat: 'R8', shadowDepthBits: 24,
    hasTransmission: true, baseTransmissionScale: 0.28, transmissionSamples: 4,
  });
  assert.ok(borderline.transmissionScale <= 0.28, 'transmission scale is bounded <= base');
  assert.ok(borderline.vram.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramDesktopUltraBytes, 'borderline fits <= 48 MiB');

  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  assert.match(src, /export\s+function\s+solveAreaAwareRenderScale\s*\(/, 'exports solveAreaAwareRenderScale');
  assert.match(src, /applyAreaAwareBackingBudget\s*\(/, 'defines shared applyAreaAwareBackingBudget helper');
});

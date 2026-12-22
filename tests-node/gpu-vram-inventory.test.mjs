import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RENDER_BUDGETS } from '../src/js/config.js';
import { estimateWebglGpuVram, QUALITY_TIERS } from '../src/js/board3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMockTex(width, height, { generateMipmaps = true, type = 1009, image = null } = {}) {
  return {
    image: image || { width, height },
    generateMipmaps,
    type,
  };
}

test('W3-P-N02 (gpu-shadow-attachment-sum): stock RGBA8+depth24 shadow target charges >= 29,360,128 B at 2048^2 and >= 7,340,032 B at 1024^2, and missing-depth control throws', () => {
  const stockUltra = estimateWebglGpuVram({
    shadowMapSize: 2048,
    shadowColorFormat: 'RGBA8',
    shadowDepthBits: 24,
    drawingWidth: 960,
    drawingHeight: 800,
    transmissionScale: 0,
  });
  assert.equal(stockUltra.shadowMapColorVramBytes, 2048 * 2048 * 4, 'stock 2048^2 RGBA8 shadow color = 16,777,216 B');
  assert.equal(stockUltra.shadowMapDepthVramBytes, 2048 * 2048 * 3, 'stock 2048^2 DEPTH_COMPONENT24 = 12,582,912 B');
  assert.ok(
    stockUltra.shadowMapVramBytes >= 29360128,
    `stock 2048^2 RGBA8+depth24 >= 29,360,128 B (got ${stockUltra.shadowMapVramBytes})`,
  );

  const stockHigh = estimateWebglGpuVram({
    shadowMapSize: 1024,
    shadowColorFormat: 'RGBA8',
    shadowDepthBits: 24,
    drawingWidth: 549,
    drawingHeight: 549,
    transmissionScale: 0,
  });
  assert.equal(stockHigh.shadowMapColorVramBytes, 1024 * 1024 * 4, 'stock 1024^2 RGBA8 shadow color = 4,194,304 B');
  assert.equal(stockHigh.shadowMapDepthVramBytes, 1024 * 1024 * 3, 'stock 1024^2 DEPTH_COMPONENT24 = 3,145,728 B');
  assert.ok(
    stockHigh.shadowMapVramBytes >= 7340032,
    `stock 1024^2 RGBA8+depth24 >= 7,340,032 B (got ${stockHigh.shadowMapVramBytes})`,
  );

  // Negative control: omitting or zeroing shadow depth term while shadowMapSize > 0 MUST fail
  assert.throws(
    () => estimateWebglGpuVram({ shadowMapSize: 2048, shadowColorFormat: 'RGBA8', shadowDepthBits: 0 }),
    /depth/i,
    'deleting shadow depth attachment term must fail validation',
  );
  assert.throws(
    () => estimateWebglGpuVram({ shadowMapSize: 1024, shadowColorFormat: 'R8', shadowDepthBits: 0 }),
    /depth/i,
    'deleting R8 shadow depth attachment term must fail validation',
  );
});

test('W3-P-N02 (qs6qa-live-allocation): compact R8+depth24 shadow target, 4x MSAA HalfFloat transmission inventory, shared-image dedup & 48/32 MiB fit', () => {
  const sharedDeskImg = { width: 1024, height: 512 };
  const topAtlas = makeMockTex(620, 620);
  const sideAtlas = makeMockTex(512, 256);
  const studioEnv = makeMockTex(336, 256, { generateMipmaps: false, type: 1016 });
  // Realistic 18 PBR maps + procedural deck (~14.5 MiB) + duplicate reference sharing same image
  const pbrTextures = [
    makeMockTex(1024, 512, { image: sharedDeskImg }),
    makeMockTex(1024, 512, { image: sharedDeskImg }), // shared image must NOT be double counted
    makeMockTex(512, 256), makeMockTex(512, 256), // desk normal/orm
    makeMockTex(512, 256), makeMockTex(512, 256), makeMockTex(256, 128), // cedar
    makeMockTex(512, 256), makeMockTex(256, 128), makeMockTex(256, 128), // brass
    makeMockTex(512, 512), makeMockTex(512, 512), // compass + journal
    makeMockTex(256, 256), makeMockTex(256, 256), makeMockTex(256, 256), // leather
    makeMockTex(512, 512), makeMockTex(256, 256), makeMockTex(256, 256), // shale
    makeMockTex(256, 256), // quartz normal
    makeMockTex(512, 512), // pocket floor
    studioEnv,
  ];

  // Stock RGBA8+depth24 at recorded 960x800 desktop DPR 1 exceeds 48 MiB when all attachments are counted honestly
  const stockDesktop = estimateWebglGpuVram({
    textures: pbrTextures,
    atlasTextures: [topAtlas, sideAtlas],
    shadowMapSize: 2048,
    shadowColorFormat: 'RGBA8',
    shadowDepthBits: 24,
    drawingWidth: 960,
    drawingHeight: 800,
    transmissionScale: 0.5,
    transmissionSamples: 4,
  });
  assert.ok(
    stockDesktop.estimatedTotalGpuVramBytes > RENDER_BUDGETS.maxGpuVramDesktopUltraBytes,
    `stock RGBA8+depth24 + 0.5x MSAA transmission exceeds 48 MiB (${stockDesktop.estimatedTotalGpuVramBytes} > ${RENDER_BUDGETS.maxGpuVramDesktopUltraBytes})`,
  );

  // Revised compact R8+depth24 + lean 0.25x 4x MSAA transmission fits strictly <= 48 MiB Ultra
  const revisedUltra = estimateWebglGpuVram({
    textures: pbrTextures,
    atlasTextures: [topAtlas, sideAtlas],
    shadowMapSize: QUALITY_TIERS.ultra.shadowMapSize,
    shadowColorFormat: 'R8',
    shadowDepthBits: 24,
    drawingWidth: 960,
    drawingHeight: 800,
    transmissionScale: 0.25,
    transmissionSamples: 4,
  });
  assert.equal(revisedUltra.shadowMapColorVramBytes, 2048 * 2048 * 1, 'R8 color attachment = 4 MiB');
  assert.equal(revisedUltra.shadowMapDepthVramBytes, 2048 * 2048 * 3, 'DEPTH_COMPONENT24 attachment = 12 MiB');
  assert.equal(revisedUltra.shadowMapVramBytes, 2048 * 2048 * 4, 'R8+depth24 shadow pair = 16 MiB');
  assert.ok(revisedUltra.transmissionResolveVramBytes > 0, 'tracks transmission RGBA16F mipped resolve texture');
  assert.ok(revisedUltra.transmissionMsaaColorVramBytes > 0, 'tracks transmission 4x MSAA color renderbuffer');
  assert.ok(revisedUltra.transmissionMsaaDepthVramBytes > 0, 'tracks transmission 4x MSAA depth/stencil renderbuffer');
  assert.equal(
    revisedUltra.transmissionVramBytes,
    revisedUltra.transmissionResolveVramBytes
      + revisedUltra.transmissionMsaaColorVramBytes
      + revisedUltra.transmissionMsaaDepthVramBytes,
    'transmission total equals resolve + MSAA color + MSAA depth',
  );
  assert.ok(Array.isArray(revisedUltra.attachments) && revisedUltra.attachments.length >= 6, 'exposes per-attachment inventory table');
  assert.equal(
    revisedUltra.trackedTextureCount,
    pbrTextures.length - 1 + 2, // 1 duplicate shared image deduplicated + 2 atlases
    'deduplicates shared image references across textures',
  );
  assert.ok(
    revisedUltra.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramDesktopUltraBytes,
    `revised Ultra fits <= 48 MiB (${(revisedUltra.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB)`,
  );

  // Revised High 1024^2 at 609x609 fits strictly <= 32 MiB
  const revisedHigh = estimateWebglGpuVram({
    textures: pbrTextures,
    atlasTextures: [topAtlas, sideAtlas],
    shadowMapSize: QUALITY_TIERS.high.shadowMapSize,
    shadowColorFormat: 'R8',
    shadowDepthBits: 24,
    drawingWidth: 609,
    drawingHeight: 609,
    transmissionScale: 0.24,
    transmissionSamples: 4,
  });
  assert.equal(revisedHigh.shadowMapVramBytes, 1024 * 1024 * 4, 'High 1024^2 R8+depth24 shadow pair = 4 MiB');
  assert.ok(
    revisedHigh.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramMobileHighBytes,
    `revised High fits <= 32 MiB (${(revisedHigh.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB)`,
  );
});

test('W3-P-N02 source contract: board3d pre-allocates compact R8+DepthTexture shadow target without editing vendor Three.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  assert.match(src, /new\s+THREE\.WebGLRenderTarget\(/, 'pre-allocates explicit shadow WebGLRenderTarget');
  assert.match(src, /THREE\.RedFormat/, 'uses 1-byte R8 color attachment on PCF shadow target');
  assert.match(src, /new\s+THREE\.DepthTexture\(/, 'attaches explicit DEPTH_COMPONENT24 DepthTexture');
  assert.match(src, /shadowMapDepthVramBytes/, 'reports explicit shadow depth attachment bytes in telemetry');
});

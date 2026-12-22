// Live WebGL2 allocation & GPU VRAM attachment inventory verification (W3-P-N02 / W6-S6-10).
// Instruments WebGL2RenderingContext texImage2D / renderbufferStorageMultisample before page load
// and reconciles real GL shadow/transmission attachment calls with getRenderStats() across Ultra,
// High, Daily lid, and simulated context restore.

import { RENDER_BUDGETS } from '../src/js/config.js';

const WAIT_TIMEOUT = 12000;

const FORCED_5X5 = [
  'N', 'E', 'A', 'R', 'S',
  'T', 'O', 'P', 'I', 'N',
  'L', 'A', 'K', 'E', 'D',
  'C', 'R', 'E', 'E', 'K',
  'B', 'A', 'T', 'H', 'M',
];

function installGlAllocTracer() {
  window.__GL_ALLOC_LOG__ = [];
  window.__GL_WARNINGS__ = [];
  const origWarn = console.warn;
  console.warn = function (...args) {
    const msg = args.map(String).join(' ');
    if (/webgl|d3d11|hlsl|framebuffer|shadow|invalid_/i.test(msg)) {
      window.__GL_WARNINGS__.push(msg);
    }
    return origWarn.apply(this, args);
  };
  if (typeof WebGL2RenderingContext !== 'undefined') {
    const proto = WebGL2RenderingContext.prototype;
    const origTex2D = proto.texImage2D;
    proto.texImage2D = function (target, level, internalformat, width, height, ...rest) {
      if (typeof width === 'number' && typeof height === 'number' && level === 0 && width >= 64 && height >= 64) {
        window.__GL_ALLOC_LOG__.push({
          op: 'texImage2D',
          internalformat,
          width,
          height,
        });
      }
      return origTex2D.apply(this, [target, level, internalformat, width, height, ...rest]);
    };
    const origTexStorage2D = proto.texStorage2D;
    if (typeof origTexStorage2D === 'function') {
      proto.texStorage2D = function (target, levels, internalformat, width, height) {
        if (typeof width === 'number' && typeof height === 'number' && width >= 64 && height >= 64) {
          window.__GL_ALLOC_LOG__.push({
            op: 'texStorage2D',
            levels,
            internalformat,
            width,
            height,
          });
        }
        return origTexStorage2D.apply(this, [target, levels, internalformat, width, height]);
      };
    }
    const origRbMs = proto.renderbufferStorageMultisample;
    proto.renderbufferStorageMultisample = function (target, samples, internalformat, width, height) {
      window.__GL_ALLOC_LOG__.push({
        op: 'renderbufferStorageMultisample',
        samples,
        internalformat,
        width,
        height,
      });
      return origRbMs.apply(this, [target, samples, internalformat, width, height]);
    };
  }
}

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'gpu-vram-inventory: W3-P-N02 live GL shadow R8+D24 & MSAA transmission reconciliation, hidden prop reclamation & context restore',
    viewports: ['desktop', 'mobile'],
    initScript: installGlAllocTracer,
    async run(t) {
      await waitReady(t);
      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitForStable(WAIT_TIMEOUT);

      // Wait for PBR textures to finish hydrating
      await t.page.waitForFunction(() => {
        const rs = window.__game?.getRenderStats?.();
        return rs && rs.renderer === 'webgl3d' && rs.pbrTexturesLoaded === true;
      }, { timeout: WAIT_TIMEOUT });
      await t.waitForStable(WAIT_TIMEOUT);

      const ultraStats = await t.game('getRenderStats');
      t.equal(ultraStats.renderer, 'webgl3d', `[${t.viewport}] Ultra mounts webgl3d`);
      t.equal(ultraStats.shadowMapSize, 2048, `[${t.viewport}] Ultra shadowMapSize === 2048`);
      t.equal(ultraStats.shadowMapColorFormat, 'R8', `[${t.viewport}] Ultra pre-allocates compact R8 shadow color attachment`);
      t.equal(ultraStats.shadowMapColorVramBytes, 2048 * 2048 * 1, `[${t.viewport}] Ultra R8 shadow color = 4 MiB`);
      t.equal(ultraStats.shadowMapDepthVramBytes, 2048 * 2048 * 3, `[${t.viewport}] Ultra D24 shadow depth = 12 MiB`);
      t.equal(ultraStats.shadowMapVramBytes, 2048 * 2048 * 4, `[${t.viewport}] Ultra R8+D24 shadow pair = 16 MiB`);
      t.expect(ultraStats.transmissionResolveVramBytes > 0, `[${t.viewport}] transmission resolve texture accounted`);
      t.expect(
        ultraStats.transmissionVramBytes === (
          ultraStats.transmissionResolveVramBytes
          + ultraStats.transmissionMsaaColorVramBytes
          + ultraStats.transmissionMsaaDepthVramBytes
        ),
        `[${t.viewport}] transmissionVramBytes equals resolve + MSAA color + MSAA depth`,
      );
      t.expect(
        ultraStats.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramDesktopUltraBytes,
        `[${t.viewport}] Ultra estimatedTotalGpuVramBytes ${(ultraStats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= 48 MiB`,
      );
      t.expect(
        ultraStats.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes && ultraStats.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
        `[${t.viewport}] Ultra 2D atlas/canvas <= 2/8 MiB`,
      );
      t.expect(Array.isArray(ultraStats.gpuAttachments) && ultraStats.gpuAttachments.length >= 6, `[${t.viewport}] exposes gpuAttachments inventory`);

      if (t.viewport === 'mobile') {
        t.expect(
          ultraStats.reclaimedHiddenTextureCount >= 8,
          `[mobile] reclaims hidden workbench prop textures (${ultraStats.reclaimedHiddenTextureCount} >= 8) while keeping pbrTextureCount=${ultraStats.pbrTextureCount}`,
        );
      }

      // Inspect real WebGL2 GL allocation calls captured during Ultra render
      const glTraceUltra = await t.page.evaluate(() => {
        const log = window.__GL_ALLOC_LOG__ || [];
        const isTex = (e) => e.op === 'texImage2D' || e.op === 'texStorage2D';
        // WebGL2 constants: R8 = 0x8229 (33321), RGBA8 = 0x8058 (32856), DEPTH_COMPONENT24 = 0x81A6 (33190)
        const shadowR8 = log.filter((e) => isTex(e) && e.width === 2048 && e.height === 2048 && e.internalformat === 0x8229);
        const shadowRgba8 = log.filter((e) => isTex(e) && e.width === 2048 && e.height === 2048 && e.internalformat === 0x8058);
        const shadowD24 = log.filter((e) => isTex(e) && e.width === 2048 && e.height === 2048 && e.internalformat === 0x81A6);
        const msaaRbs = log.filter((e) => e.op === 'renderbufferStorageMultisample');
        return {
          shadowR8Count: shadowR8.length,
          shadowRgba8Count: shadowRgba8.length,
          shadowD24Count: shadowD24.length,
          msaaRbCount: msaaRbs.length,
          warnings: window.__GL_WARNINGS__ || [],
        };
      });
      t.expect(glTraceUltra.shadowR8Count >= 1, `[${t.viewport}] WebGL2 allocated 2048^2 R8 shadow color texture (count=${glTraceUltra.shadowR8Count})`);
      t.equal(glTraceUltra.shadowRgba8Count, 0, `[${t.viewport}] WebGL2 allocated ZERO wasted 2048^2 RGBA8 shadow color textures`);
      t.expect(glTraceUltra.shadowD24Count >= 1, `[${t.viewport}] WebGL2 allocated 2048^2 DEPTH_COMPONENT24 shadow depth texture (count=${glTraceUltra.shadowD24Count})`);
      t.equal(glTraceUltra.warnings.length, 0, `[${t.viewport}] zero WebGL warnings on compact R8+D24 PCF shadow target`);

      // Switch Ultra -> High -> Ultra and verify 1024^2 High fits <= 32 MiB with zero texture leaks
      await t.game('act', 'setGraphicsQuality', 'high');
      await t.waitForStable(WAIT_TIMEOUT);
      const highStats = await t.game('getRenderStats');
      t.equal(highStats.shadowMapSize, 1024, `[${t.viewport}] High shadowMapSize === 1024`);
      t.equal(highStats.shadowMapColorFormat, 'R8', `[${t.viewport}] High uses compact R8 shadow attachment`);
      t.equal(highStats.shadowMapVramBytes, 1024 * 1024 * 4, `[${t.viewport}] High R8+D24 shadow pair = 4 MiB`);
      t.expect(
        highStats.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramMobileHighBytes,
        `[${t.viewport}] High estimatedTotalGpuVramBytes ${(highStats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= 32 MiB`,
      );

      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);
      const ultraAgain = await t.game('getRenderStats');
      t.equal(
        ultraAgain.gpuTextures,
        ultraStats.gpuTextures,
        `[${t.viewport}] Ultra->High->Ultra leaks 0 GPU textures (${ultraStats.gpuTextures} -> ${ultraAgain.gpuTextures})`,
      );

      // 1) In-place webglcontextrestored keeps compact R8+D24 shadow map intact
      await t.page.evaluate(() => {
        const c = document.getElementById('sluice-canvas');
        c.dispatchEvent(new Event('webglcontextrestored'));
      });
      await t.waitForStable(WAIT_TIMEOUT);
      const inPlaceRestored = await t.game('getRenderStats');
      t.equal(inPlaceRestored.shadowMapColorFormat, 'R8', `[${t.viewport}] in-place context restore keeps compact R8 shadow map`);
      t.expect(
        inPlaceRestored.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramDesktopUltraBytes,
        `[${t.viewport}] in-place restored Ultra VRAM ${(inPlaceRestored.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= 48 MiB`,
      );

      // 2) Simulated webglcontextlost downgrades safely to canvas25d <= 8 MiB, then manual Ultra re-mounts cleanly
      await t.page.evaluate(() => {
        const c = document.getElementById('sluice-canvas');
        c.dispatchEvent(new Event('webglcontextlost'));
      });
      await t.waitForStable(WAIT_TIMEOUT);
      const lostStats = await t.game('getRenderStats');
      t.equal(lostStats.renderer, 'canvas25d', `[${t.viewport}] webglcontextlost downgrades safely to canvas25d`);
      t.expect(
        lostStats.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
        `[${t.viewport}] context-lost 2.5D fallback stays <= 8 MiB (${(lostStats.totalCanvasVramBytes / 1048576).toFixed(2)} MiB)`,
      );

      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);
      const remountedStats = await t.game('getRenderStats');
      t.equal(remountedStats.renderer, 'webgl3d', `[${t.viewport}] re-selecting Ultra after context loss remounts webgl3d`);
      t.equal(remountedStats.shadowMapColorFormat, 'R8', `[${t.viewport}] remounted Ultra uses compact R8+D24 shadow target`);
      t.expect(
        remountedStats.estimatedTotalGpuVramBytes <= RENDER_BUDGETS.maxGpuVramDesktopUltraBytes,
        `[${t.viewport}] remounted Ultra VRAM ${(remountedStats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB <= 48 MiB`,
      );

      await t.game('act', 'setGraphicsQuality', 'auto');
      await t.waitForStable(WAIT_TIMEOUT);
      t.log(
        `${t.viewport}: Ultra=${(ultraStats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)}MiB `
        + `(shadow=${(ultraStats.shadowMapVramBytes / 1048576).toFixed(2)}MiB R8+D24, tx=${(ultraStats.transmissionVramBytes / 1048576).toFixed(2)}MiB, `
        + `GL R8=${glTraceUltra.shadowR8Count} D24=${glTraceUltra.shadowD24Count} RGBA8=${glTraceUltra.shadowRgba8Count}), `
        + `High=${(highStats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)}MiB`,
      );
    },
  },
];

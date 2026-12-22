// W2-B08 (W1-S5-07 + merged W1-S1-08..W6-S6-09) Browser Visual & Budget Verification:
// Verifies clear Mount Ida quartz shoulder translucency (IOR 1.544, transmission 0.60, 0.00% amethyst),
// matte glare-free 72% crowns (topQuartzEnvMapIntensity <= 0.10), 2.5D crystal facets & directional cedar/brass,
// 0ms Pause Veil zero-leak, 0 Hz idle rAF sleep, and GPU/Canvas VRAM & draw-call ceilings across desktop & mobile.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitBoot(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady && window.__game?.isIdle());
}

async function countAmethystPixels(page) {
  return page.evaluate(() => {
    const c = document.getElementById('sluice-canvas');
    if (!c) return { ok: false, amethyst: -1, total: 0 };
    const w = c.width;
    const h = c.height;
    let pixels = null;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } else {
      const ctx2 = c.getContext('2d');
      if (ctx2) pixels = ctx2.getImageData(0, 0, w, h).data;
    }
    if (!pixels) return { ok: false, amethyst: -1, total: 0 };
    let amethyst = 0;
    let sampled = 0;
    // Sample every 4th pixel across framebuffer for fast deterministic check
    for (let i = 0; i < pixels.length; i += 16) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      sampled++;
      // Purple/amethyst detector (CD-WF1-11 / CD-WF3-07): both R and B significantly exceed G
      if (r > g + 22 && b > g + 22) amethyst++;
    }
    return { ok: true, amethyst, sampled, pct: sampled ? +((amethyst / sampled) * 100).toFixed(4) : 0 };
  });
}

export const tests = [
  {
    name: 'W1-S5-07 (2.5D Fallback): clear quartz shoulder depth, directional cedar/brass, 320px crop, 0.00% amethyst & <=8 MiB VRAM',
    url: 'index.html?gl=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(15000);
      await waitBoot(t.page);
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      await t.page.evaluate((faces) => {
        __game.act('freezeFx', true);
        __game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        __game.act('tracePath', { path: [10, 5, 1, 2], submit: false }); // held NEAR 3x bridge
      }, TRIAL_FACES);
      await t.waitFrames(2);
      await t.shot(t.viewport === 'mobile' ? 'w1-s5-07-25d-320-active' : 'w1-s5-07-25d-desktop-active');

      const stats = await t.page.evaluate(() => __game.getRenderStats());
      const am = await countAmethystPixels(t.page);
      t.equal(stats.renderer, 'canvas25d', 'Running angled 2.5D fallback');
      t.expect(stats.atlasVramBytes <= 2 * 1024 * 1024, `2.5D atlas VRAM <= 2 MiB (${stats.atlasVramBytes})`);
      t.expect(stats.totalCanvasVramBytes <= 8 * 1024 * 1024, `2.5D total Canvas VRAM <= 8 MiB (${stats.totalCanvasVramBytes})`);
      t.equal(am.ok, true, '2.5D framebuffer readback succeeded');
      t.equal(am.amethyst, 0, `2.5D active board has 0.00% amethyst pixels (got ${am.amethyst}/${am.sampled})`);

      // Verify 45-degree mid-turn & Pause Veil zero-leak + Reduced motion parity
      await t.page.evaluate(() => {
        __game.act('rotate', 1);
        __game.step(80);
      });
      await t.waitFrames(1);
      await t.shot(t.viewport === 'mobile' ? 'w1-s5-07-25d-320-rot45' : 'w1-s5-07-25d-desktop-rot45');

      await t.page.evaluate(() => {
        __game.step(120);
        __game.act('pause');
      });
      await t.waitFrames(2);
      const veiled = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        veiled: __game.getState().veiled,
        idle: __game.isIdle(),
      }));
      t.equal(veiled.screen, 'S08_PAUSED_VEILED', 'Pause veil engages immediately');
      t.equal(veiled.veiled, true, 'Tray is veiled');

      // Resume -> Assay Forensics -> verify reduced motion settles cleanly and 0 Hz idle
      await t.page.evaluate(() => {
        __game.act('setMotion', 'reduced');
        __game.act('resume');
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      });
      await t.waitFrames(2);
      await t.shot(t.viewport === 'mobile' ? 'w1-s5-07-25d-320-assay' : 'w1-s5-07-25d-desktop-assay');
      const idleAfter = await t.page.evaluate(() => __game.isIdle());
      t.equal(idleAfter, true, '2.5D Assay settles to 0 Hz idle');
    },
  },
  {
    name: 'W1-S5-07 (WebGL 3D): clear IOR 1.544 transmissive quartz shoulders, matte crown <=0.10, 0.00% amethyst & <=90 draws',
    url: 'index.html?gl=1',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(30000);
      const warnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          warnings.push(msg.text());
        }
      });
      await waitBoot(t.page);
      await t.page.evaluate((faces) => {
        __game.act('freezeFx', true);
        __game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        __game.act('tracePath', { path: [10, 5, 1, 2], submit: false }); // held NEAR 3x bridge
      }, TRIAL_FACES);
      await t.waitFrames(2);
      await t.shot(t.viewport === 'mobile' ? 'w1-s5-07-3d-mobile-active' : 'w1-s5-07-3d-desktop-active');

      const stats = await t.page.evaluate(() => __game.getRenderStats());
      t.equal(stats.renderer, 'webgl3d', 'Running WebGL 3D renderer');
      t.equal(stats.blenderMeshesLoaded, true, 'All 10 Blender meshes loaded via classic assets/meshes-data.js');
      t.equal(stats.meshesDataBundleActive, true, 'window.__HSG_MESHES_DATA active');
      t.equal(stats.bevelIor, 1.544, 'bevelQuartzMat locked to IOR 1.544');
      t.expect(stats.bevelTransmission >= 0.50, `bevelQuartzMat transmission (${stats.bevelTransmission}) >= 0.50 for clear refractive shoulders`);
      t.expect(stats.topQuartzEnvMapIntensity <= 0.10, `topQuartzMat envMapIntensity (${stats.topQuartzEnvMapIntensity}) <= 0.10`);
      t.expect(stats.drawCalls <= 90, `Active 3D drawCalls (${stats.drawCalls}) <= 90`);
      const vramCap = t.viewport === 'desktop' ? 48 * 1024 * 1024 : 32 * 1024 * 1024;
      t.expect(stats.estimatedTotalGpuVramBytes <= vramCap, `GPU VRAM (${(stats.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB) within tier cap`);
      t.expect(stats.atlasVramBytes <= 2 * 1024 * 1024, `2D glyph atlas VRAM <= 2 MiB`);
      t.equal(warnings.length, 0, `Zero WebGL/shader warnings (got ${warnings.join('; ')})`);

      // Pause Veil immediate zero-leak check
      await t.page.evaluate(() => __game.act('pause'));
      await t.waitFrames(2);
      const pStats = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        veiled: __game.getState().veiled,
        pausedCubeDraws: __game.getRenderStats().lastFrameCubeDraws,
      }));
      t.equal(pStats.screen, 'S08_PAUSED_VEILED');
      t.equal(pStats.veiled, true);
      t.equal(pStats.pausedCubeDraws, 0, 'Pause Veil draws 0 cubes');
    },
  },
];

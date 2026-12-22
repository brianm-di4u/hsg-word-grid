// Live Playwright browser verification for W3-S4-03 / W3-S2-08 / W3-S5-04
// (quartz-canvas-wall-cost, qs-surface-wall-cache, quartz_s5_canvas_draw_reuse):
// Instruments CanvasRenderingContext2D.prototype.createLinearGradient, createRadialGradient,
// and shadowBlur in live 2.5D fallback (?gl=0), proving 0 hot-path gradient allocations
// across rest, hover, trace, claim burst, 45-deg turn, Assay, pause/resume & post-resize
// on 4x4 & 5x5 grids, within <= 2 MiB atlas / <= 8 MiB total fallback VRAM and <= 4ms/8ms frameCost.

const WAIT_TIMEOUT = 12000;
const MAX_ATLAS_VRAM = 2 * 1024 * 1024;
const MAX_TOTAL_VRAM = 8 * 1024 * 1024;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5 = [
  'Q', 'U', 'A', 'R', 'T',
  'S', 'T', 'O', 'N', 'E',
  'C', 'R', 'I', 'S', 'P',
  'V', 'E', 'I', 'N', 'S',
  'G', 'L', 'I', 'N', 'T',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'canvas-wall-cache: W3-S4-03 0 hot-path gradients across 4x4/5x5 states, bounded wallStrip VRAM, 0 Hz idle & <=4ms/8ms frameCost',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitReady(t);

      // Install live Canvas2D prototype instrumentation after initial boot bake
      await t.page.evaluate(() => {
        if (!window.__wallGradProbe) {
          const proto = CanvasRenderingContext2D.prototype;
          const origLinear = proto.createLinearGradient;
          const origRadial = proto.createRadialGradient;
          const descShadow = Object.getOwnPropertyDescriptor(proto, 'shadowBlur');
          const probe = { linear: 0, radial: 0, shadowBlur: 0 };
          proto.createLinearGradient = function (...args) {
            probe.linear++;
            return origLinear.apply(this, args);
          };
          proto.createRadialGradient = function (...args) {
            probe.radial++;
            return origRadial.apply(this, args);
          };
          if (descShadow && descShadow.set) {
            Object.defineProperty(proto, 'shadowBlur', {
              configurable: true,
              get: descShadow.get,
              set(v) {
                if (v !== 0) probe.shadowBlur++;
                return descShadow.set.call(this, v);
              },
            });
          }
          window.__wallGradProbe = probe;
        }
      });

      // 1. 4x4 active board (set up board, then zero probe counters AFTER setup bake)
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(3);

      const before4x4 = await t.page.evaluate(() => {
        window.__wallGradProbe.linear = 0;
        window.__wallGradProbe.radial = 0;
        window.__wallGradProbe.shadowBlur = 0;
        return window.__game.getRenderStats().atlasRebuilds;
      });

      // Rest + hover + active trace + word claim burst + 45-deg turn + settle (ZERO atlas rebuilds, ZERO gradients!)
      await t.waitFrames(2);
      await t.page.keyboard.press('q');
      await t.waitFrames(2);
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.waitFrames(4);
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, dir: 1, thetaRad: Math.PI / 4 });
      await t.waitFrames(2);
      await t.game('act', 'rotate', 1);
      await t.waitFrames(4);

      const afterActive4x4 = await t.page.evaluate(() => ({
        probe: { ...window.__wallGradProbe },
        rs: window.__game.getRenderStats(),
      }));
      t.equal(afterActive4x4.rs.atlasRebuilds, before4x4, `[${t.viewport}] active 4x4 play triggers 0 atlas rebuilds`);
      t.equal(afterActive4x4.probe.linear, 0, `[${t.viewport}] 4x4 hot-path allocates 0 linear gradients (got ${afterActive4x4.probe.linear})`);
      t.equal(afterActive4x4.probe.radial, 0, `[${t.viewport}] 4x4 hot-path allocates 0 radial gradients (got ${afterActive4x4.probe.radial})`);
      t.equal(afterActive4x4.probe.shadowBlur, 0, `[${t.viewport}] 4x4 hot-path has 0 shadowBlur writes`);

      // Pause & resume: desktop keeps identical outerPx (0 rebuilds, 0 gradients); portrait mobile legitimately
      // resizes between activeTrayPx and pauseTrayPx once on transition, then 0 gradients on steady paused/resumed frames.
      await t.game('act', 'pause');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') {
        await t.page.evaluate(() => { window.__wallGradProbe.linear = 0; window.__wallGradProbe.radial = 0; });
        await t.waitFrames(3);
      }
      const duringPause = await t.page.evaluate(() => ({
        probe: { ...window.__wallGradProbe },
        rs: window.__game.getRenderStats(),
      }));
      t.equal(duringPause.rs.lastFrameCubeDraws, 0, `[${t.viewport}] paused veil draws 0 stones`);
      t.equal(duringPause.probe.linear, 0, `[${t.viewport}] paused veil frames allocate 0 linear gradients`);
      t.equal(duringPause.probe.radial, 0, `[${t.viewport}] paused veil frames allocate 0 radial gradients`);

      await t.game('act', 'resume');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') {
        await t.page.evaluate(() => { window.__wallGradProbe.linear = 0; window.__wallGradProbe.radial = 0; });
        await t.waitFrames(3);
      }
      const after4x4 = await t.page.evaluate(() => ({
        probe: { ...window.__wallGradProbe },
        rs: window.__game.getRenderStats(),
      }));
      t.equal(after4x4.probe.linear, 0, `[${t.viewport}] resumed 4x4 frames allocate 0 linear gradients (got ${after4x4.probe.linear})`);
      t.equal(after4x4.probe.radial, 0, `[${t.viewport}] resumed 4x4 frames allocate 0 radial gradients (got ${after4x4.probe.radial})`);
      t.equal(after4x4.probe.shadowBlur, 0, `[${t.viewport}] 4x4 hot-path has 0 shadowBlur writes`);
      t.expect(after4x4.rs.wallStripVramBytes > 0 && after4x4.rs.wallStripVramBytes <= 16384, `[${t.viewport}] bounded wallStripVramBytes (${after4x4.rs.wallStripVramBytes} B)`);
      t.expect(after4x4.rs.atlasVramBytes <= MAX_ATLAS_VRAM, `[${t.viewport}] 4x4 atlasVramBytes <= 2 MiB (${after4x4.rs.atlasVramBytes})`);
      t.expect(after4x4.rs.totalCanvasVramBytes <= MAX_TOTAL_VRAM, `[${t.viewport}] 4x4 totalCanvasVramBytes <= 8 MiB (${after4x4.rs.totalCanvasVramBytes})`);

      // 2. 5x5 active board + 3x bridge + Assay review + post-resize zero-gradient check
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 13],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 77,
      });
      await t.waitFrames(3);

      // Measure uncaptured steady & peak frameCost on 2.5D 5x5 (ZERO screenshots inside window)
      const steadyCost = await t.frameCost(700);
      t.expect(steadyCost.taskMs <= 4.0, `[${t.viewport}] 5x5 steady 2.5D taskMs <= 4.0ms (got ${steadyCost.taskMs.toFixed(2)}ms)`);

      const peakPromise = t.frameCost(900);
      await t.game('act', 'rotate', 1);
      await t.game('act', 'typeWord', { word: 'STONE', submit: true });
      const peakCost = await peakPromise;
      t.expect(peakCost.taskMs <= 8.0, `[${t.viewport}] 5x5 peak 2.5D taskMs <= 8.0ms (got ${peakCost.taskMs.toFixed(2)}ms)`);
      await t.waitFrames(4);

      // Zero probe counters AFTER 5x5 board bake, test hot-path + Assay + post-resize
      await t.page.evaluate(() => {
        window.__wallGradProbe.linear = 0;
        window.__wallGradProbe.radial = 0;
        window.__wallGradProbe.shadowBlur = 0;
      });

      await t.game('act', 'typeWord', { word: 'CRISP', submit: true });
      await t.waitFrames(3);
      const after5x5Play = await t.page.evaluate(() => ({ ...window.__wallGradProbe }));
      t.equal(after5x5Play.linear, 0, `[${t.viewport}] 5x5 active play allocates 0 linear gradients`);
      t.equal(after5x5Play.radial, 0, `[${t.viewport}] 5x5 active play allocates 0 radial gradients`);

      await t.game('act', 'finishRound');
      await t.waitFrames(3);
      // After Assay layout switch settles (assayTrayPx may legitimately resize once on mobile),
      // steady Assay review frames & word selections must allocate 0 gradients.
      await t.page.evaluate(() => {
        window.__wallGradProbe.linear = 0;
        window.__wallGradProbe.radial = 0;
        window.__wallGradProbe.shadowBlur = 0;
      });
      await t.game('act', 'selectAssayWord', 'STONE');
      await t.waitFrames(3);

      const afterAssay = await t.page.evaluate(() => ({
        probe: { ...window.__wallGradProbe },
        rs: window.__game.getRenderStats(),
      }));
      t.equal(afterAssay.probe.linear, 0, `[${t.viewport}] 5x5 Assay frames allocate 0 linear gradients (got ${afterAssay.probe.linear})`);
      t.equal(afterAssay.probe.radial, 0, `[${t.viewport}] 5x5 Assay frames allocate 0 radial gradients (got ${afterAssay.probe.radial})`);
      t.equal(afterAssay.probe.shadowBlur, 0, `[${t.viewport}] 5x5 Assay has 0 shadowBlur writes`);
      t.expect(afterAssay.rs.atlasVramBytes <= MAX_ATLAS_VRAM, `[${t.viewport}] 5x5 atlasVramBytes <= 2 MiB`);
      t.expect(afterAssay.rs.totalCanvasVramBytes <= MAX_TOTAL_VRAM, `[${t.viewport}] 5x5 totalCanvasVramBytes <= 8 MiB`);

      // Resize -> allow debounced re-bake -> zero counters -> verify 0 gradients on post-resize frames
      const origVp = t.page.viewportSize();
      await t.page.setViewportSize({ width: origVp.width + 24, height: origVp.height });
      await t.page.waitForTimeout(180);
      await t.waitFrames(2);
      await t.page.evaluate(() => {
        window.__wallGradProbe.linear = 0;
        window.__wallGradProbe.radial = 0;
      });
      await t.page.setViewportSize(origVp);
      await t.page.waitForTimeout(180);
      await t.waitFrames(2);
      await t.page.evaluate(() => {
        window.__wallGradProbe.linear = 0;
        window.__wallGradProbe.radial = 0;
      });
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(3);
      await t.page.evaluate(() => {
        window.__wallGradProbe.linear = 0;
        window.__wallGradProbe.radial = 0;
      });
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, dir: 1, thetaRad: 0 });
      await t.waitFrames(2);
      const postResize = await t.page.evaluate(() => ({
        probe: { ...window.__wallGradProbe },
        rs: window.__game.getRenderStats(),
      }));
      t.equal(postResize.probe.linear, 0, `[${t.viewport}] post-resize settled frames allocate 0 linear gradients`);
      t.equal(postResize.probe.radial, 0, `[${t.viewport}] post-resize settled frames allocate 0 radial gradients`);

      // Visual check screenshot of cached wall strip shading at rest
      await t.shot(`w3-s4-03-wall-strip-${t.viewport}`);

      // Verify idle 0 Hz rAF sleep
      await t.game('act', 'setMotion', 'reduced');
      await t.waitForStable(WAIT_TIMEOUT);
      const idleStats = await t.page.evaluate(() => window.__game.getRenderStats());
      t.equal(idleStats.rafArmed, false, `[${t.viewport}] idle 2.5D sleeps at 0 Hz`);
    },
  },
];

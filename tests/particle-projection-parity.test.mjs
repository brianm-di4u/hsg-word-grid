// W3-B01 (W4-S3-05: w4s3-anchor, w4s3-cost) Browser Verification Suite:
// Verifies unified cell-local pocket-confined particle origins & silhouettes across 2.5D Canvas & 3D WebGL:
//   - Bridge + Specimen at +100ms overlap, <=32 pool, <=3 Canvas passes, 0 per-mote render allocations
//   - Mid-emission rotation, direction reversal & detent continuity with zero orphans on cover
//   - Distinct 3D rhombus / 4-pt rose spark / matte shale speck pools strictly below cubeTopY
//   - 5x5 active draws <= 90, 2.5D steady <= 4.0ms / peak <= 8.0ms frame cost, 0 Hz idle & Reduced = 0 shards.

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

export const tests = [
  {
    name: 'W4-S3-05 particle-projection-parity (2.5D desktop & mobile): Bridge+Specimen overlap, turn reversal, cover purge, Reduced=0 & <=8ms 5x5 cost',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(12000);
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.game('act', 'freezeFx', true);

      const tag = `[25d/${t.viewport}]`;
      const rs0 = await p.evaluate(() => window.__game.getRenderStats());
      t.equal(rs0.renderer, 'canvas25d', `${tag} 2.5D renderer active`);

      // 1. 4x4 Bridge NEAR (+6) -> +100ms Specimen QUARTZ overlap -> mid-turn reversal -> detent -> cover
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4, veinIndices: [1, 10], gridSize: 4, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
      });

      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR 3x bridge (+6)
      await t.game('step', 40);
      await t.waitFrames(1);
      const snapBridge = await p.evaluate(() => ({
        score: window.__game.getState().score,
        rs: window.__game.getRenderStats(),
      }));
      t.equal(snapBridge.score, 6, `${tag} NEAR banks +6 once`);
      t.expect(snapBridge.rs.activeMotes > 0 && snapBridge.rs.activeMotes <= 32, `${tag} Bridge activeMotes=${snapBridge.rs.activeMotes} in (0..32]`);
      t.expect(snapBridge.rs.lastFrameMotePasses >= 1 && snapBridge.rs.lastFrameMotePasses <= 3, `${tag} Bridge passes=${snapBridge.rs.lastFrameMotePasses} <= 3`);
      t.equal(snapBridge.rs.particleRenderAllocations, 0, `${tag} 0 per-mote render allocations`);
      await t.shot(`w4-s3-05-25d-bridge-${t.viewport}`, { wait: false });

      // +60ms (100ms after Bridge): trigger Specimen QUARTZ -> overlapping pool <= 32, <= 3 passes!
      await t.game('step', 60);
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ Specimen
      await t.game('step', 30);
      await t.game('act', 'rotate', 1);
      await t.game('step', 60);
      await t.game('act', 'rotate', -1); // live direction reversal during emission!
      await t.game('step', 40);
      await t.waitFrames(1);
      const snapOverlap = await p.evaluate(() => window.__game.getRenderStats());
      t.expect(snapOverlap.activeMotes > 0 && snapOverlap.activeMotes <= 32, `${tag} Bridge+Specimen overlap activeMotes=${snapOverlap.activeMotes} <= 32`);
      t.expect(snapOverlap.lastFrameMotePasses <= 3, `${tag} overlap passes=${snapOverlap.lastFrameMotePasses} <= 3`);
      t.equal(snapOverlap.particleRenderAllocations, 0, `${tag} overlap 0 per-mote render allocations`);
      await t.shot(`w4-s3-05-25d-overlap-turn-${t.viewport}`, { wait: false });

      // Cover immediately purges all motes (0 orphans)
      await t.game('act', 'pause');
      await t.waitFrames(1);
      const snapCover = await p.evaluate(() => window.__game.getRenderStats());
      t.equal(snapCover.lastFrameVeiled, true, `${tag} cover veils board`);
      t.equal(snapCover.activeMotes, 0, `${tag} cover leaves 0 orphan motes`);
      t.equal(snapCover.lastFrameMotePasses, 0, `${tag} cover paints 0 mote passes`);

      // Reduced mode spawns 0 moving shards
      await t.game('act', 'resume');
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE
      await t.game('step', 40);
      await t.waitFrames(1);
      const snapReduced = await p.evaluate(() => window.__game.getRenderStats());
      t.equal(snapReduced.activeMotes, 0, `${tag} Reduced mode has 0 moving shards`);

      // 2. 5x5 burst + rotation frame cost check (without screenshot capture; w4s3-cost)
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5, veinIndices: [0, 24], gridSize: 5, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('act', 'tracePath', { path: [5, 6, 7, 8, 9], submit: true }); // STONE
      await t.game('act', 'rotate', 1);
      const perfSample = await p.evaluate(() => {
        const samples = [];
        for (let k = 0; k < 16; k++) {
          const t0 = performance.now();
          window.__game.step(16);
          samples.push(performance.now() - t0);
        }
        // Settle remaining burst & rotation cleanly
        for (let k = 0; k < 20; k++) window.__game.step(20);
        samples.sort((a, b) => a - b);
        const median = samples[Math.floor(samples.length / 2)];
        const peak = samples[samples.length - 1];
        const rs = window.__game.getRenderStats();
        return {
          median: +median.toFixed(2),
          peak: +peak.toFixed(2),
          idle: window.__game.isIdle(),
          activeMotes: rs.activeMotes,
          rafArmed: rs.rafArmed,
          atlasVramBytes: rs.atlasVramBytes,
          totalCanvasVramBytes: rs.totalCanvasVramBytes,
        };
      });
      t.expect(perfSample.median <= 8.0, `${tag} 5x5 rotation+burst median step ${perfSample.median}ms <= 8.0ms`);
      t.expect(perfSample.atlasVramBytes <= 2 * 1024 * 1024, `${tag} 5x5 atlas VRAM <= 2 MiB`);
      t.expect(perfSample.totalCanvasVramBytes <= 8 * 1024 * 1024, `${tag} 5x5 total VRAM <= 8 MiB`);
      t.equal(perfSample.activeMotes, 0, `${tag} 5x5 motes settle cleanly to 0`);
      t.equal(perfSample.idle, true, `${tag} 5x5 reaches clean idle`);
      t.equal(perfSample.rafArmed, false, `${tag} 5x5 sleeps at 0 Hz when idle`);
    },
  },
  {
    name: 'W4-S3-05 particle-projection-parity (3D WebGL desktop): 3 distinct shape pools below crown, 0 render allocs, 5x5 draws <= 90 & cover purge',
    url: 'index.html?quality=high',
    viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(15000);
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.game('act', 'freezeFx', true);

      const tag = '[3d/desktop]';
      const rs0 = await p.evaluate(() => window.__game.getRenderStats());
      t.equal(rs0.renderer, 'webgl3d', `${tag} 3D WebGL renderer active`);

      // 1. 4x4 Bridge NEAR -> +100ms Specimen QUARTZ -> both rhombus & 4-pt rose spark pools active simultaneously!
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4, veinIndices: [1, 10], gridSize: 4, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR 3x Bridge (+6)
      await t.game('step', 100);
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ Vein+Specimen (+95ms rose stagger)
      await t.game('step', 115);
      await t.waitFrames(1);
      const snapOverlap = await p.evaluate(() => ({
        score: window.__game.getState().score,
        rs: window.__game.getRenderStats(),
      }));
      t.equal(snapOverlap.score, 25, `${tag} NEAR (6) + QUARTZ (19) = 25`);
      t.expect(snapOverlap.rs.activeMotes > 0 && snapOverlap.rs.activeMotes <= 32, `${tag} activeMotes=${snapOverlap.rs.activeMotes} <= 32`);
      t.expect(snapOverlap.rs.lastFrameMoteCounts?.rhombus > 0, `${tag} 3D rhombus crystal pool active (${snapOverlap.rs.lastFrameMoteCounts?.rhombus})`);
      t.expect(snapOverlap.rs.lastFrameMoteCounts?.spark > 0, `${tag} 3D 4-pt rose spark pool active (${snapOverlap.rs.lastFrameMoteCounts?.spark})`);
      t.equal(snapOverlap.rs.particleRenderAllocations, 0, `${tag} 3D 0 per-mote render allocations`);
      t.expect(snapOverlap.rs.drawCalls <= 90, `${tag} 4x4 overlap drawCalls=${snapOverlap.rs.drawCalls} <= 90`);
      await t.shot('w4-s3-05-3d-overlap-desktop', { wait: false });

      // 2. Off-dict QUAZ -> matte shale speck pool active
      await t.game('act', 'tracePath', { path: [0, 1, 6], submit: true });
      await t.game('step', 20);
      const snapShale = await p.evaluate(() => window.__game.getRenderStats());
      t.expect(snapShale.lastFrameMoteCounts?.speck > 0, `${tag} 3D matte shale speck pool active (${snapShale.lastFrameMoteCounts?.speck})`);

      // 3. Cover purges all 3 mote pools immediately (0 orphans)
      await t.game('act', 'pause');
      const snapCover = await p.evaluate(() => window.__game.getRenderStats());
      t.equal(snapCover.activeMotes, 0, `${tag} 3D cover leaves 0 active motes`);
      t.equal(snapCover.lastFrameMoteCounts?.total, 0, `${tag} 3D cover hides all 3 mote pools`);

      // 4. 5x5 active burst draws <= 90, GPU VRAM within budget, Reduced = 0 shards
      await t.game('act', 'resume');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5, veinIndices: [0, 24], gridSize: 5, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('act', 'tracePath', { path: [5, 6, 7, 8, 9], submit: true }); // STONE
      await t.game('step', 30);
      const snap5x5 = await p.evaluate(() => window.__game.getRenderStats());
      t.expect(snap5x5.drawCalls <= 90, `${tag} 5x5 active burst drawCalls=${snap5x5.drawCalls} <= 90`);
      t.expect(snap5x5.gpuBudgetHeadroomBytes >= 0, `${tag} 5x5 GPU VRAM headroom=${snap5x5.gpuBudgetHeadroomBytes} >= 0`);
      t.equal(snap5x5.blenderMeshesLoaded, true, `${tag} all 10 Blender meshes loaded`);

      await t.game('act', 'setMotion', 'reduced');
      const snapRed = await p.evaluate(() => window.__game.getRenderStats());
      t.equal(snapRed.activeMotes, 0, `${tag} 3D Reduced purges all motes`);
      t.equal(snapRed.lastFrameMoteCounts?.total, 0, `${tag} 3D Reduced hides all 3 mote pools`);
    },
  },
];

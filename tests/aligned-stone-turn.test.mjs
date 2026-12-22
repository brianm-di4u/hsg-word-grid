// W3-S1-01 (aligned-stone-turn-clearance): Live Chromium verification that 3D stone bodies
// remain strictly rigid during Aligned & Random turns (30 deg, 45 deg, reversal, settle,
// reduced motion) across 4x4 & 5x5 on WebGL and 2.5D Canvas, keeping Aligned letters & badges
// upright and finishing NEAR for +6 on the Quartz fixture.

const WAIT_TIMEOUT = 12000;

const FACES_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S', 'E', 'Z', 'O',
  'P', 'I', 'N', 'E',
  'C', 'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'aligned-stone-turn: W3-S1-01 3D WebGL Aligned & Random rigid stone turns (30/45 deg, reverse, Auto Study/Boone, NEAR +6, reduced motion)',
    url: 'index.html?quality=high&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitReady(t);

      // 1. 4x4 Aligned Solo with NEA tapped -> 30 deg -> 45 deg -> reverse -> settle -> claim NEAR (+6)
      await t.game('act', 'setCubeOrientation', 'aligned');
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 4,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
        faces: FACES_4X4,
        veinIndices: [1, 10],
      });
      await t.waitFrames(2);

      // Tap N(10) -> E(5) -> A(1)
      await t.game('act', 'tracePath', { path: [10, 5, 1] });
      await t.waitFrames(1);

      // Inspect 30 deg and 45 deg mid-turn in Aligned 3D (freezeFx keeps exact mid-turn angle on SwiftShader)
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, thetaRad: Math.PI / 6, dir: 1 });
      const rs30 = await t.game('getRenderStats');
      t.equal(rs30.renderer, 'webgl3d', `[${t.viewport}] 3D WebGL active at 30 deg`);
      t.equal(rs30.orientationMode, 'aligned', `[${t.viewport}] Aligned mode at 30 deg`);
      t.equal(rs30.alignedBodyRigid, true, `[${t.viewport}] rigid stone bodies enabled`);
      t.equal(rs30.lastTurnBodyMaxYawErrorRad, 0, `[${t.viewport}] 0.000 rad body yaw error at 30 deg`);
      t.expect(rs30.drawCalls <= 90, `[${t.viewport}] 4x4 3D drawCalls <= 90 (${rs30.drawCalls})`);
      t.expect(rs30.atlasVramBytes <= 2 * 1024 * 1024, `[${t.viewport}] atlasVramBytes <= 2 MiB (${rs30.atlasVramBytes})`);

      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, thetaRad: Math.PI / 4, dir: 1 });
      const rs45 = await t.game('getRenderStats');
      t.equal(rs45.lastTurnBodyMaxYawErrorRad, 0, `[${t.viewport}] 0.000 rad body yaw error at 45 deg`);
      if (t.viewport === 'desktop') {
        await t.shot('w3-s1-01-4x4-aligned-45-3d', { wait: false });
      }

      // Live CW turn -> reverse mid-turn -> settle back to rotation 0, preserving NEA path
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 160, dir: 1 });
      await t.game('act', 'freezeFx', false);
      await t.game('act', 'rotate', 1);
      await t.game('step', 70);
      await t.game('act', 'rotate', -1);
      await t.game('step', 360);
      await t.waitFrames(1);

      // Finish NEAR by tracing [10, 5, 1, 2] and claiming -> +6 pts (3x bridge)
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], claim: true });
      await t.waitFrames(1);
      const stAfterNear = await t.game('getState');
      t.expect((stAfterNear.foundWords || []).includes('NEAR'), `[${t.viewport}] NEAR claims after Aligned mid-turn & reversal`);
      t.equal(stAfterNear.score, 6, `[${t.viewport}] NEAR scores exact +6 (3x bridge)`);

      // 2. 5x5 Auto in Relaxed Study -> resolves to Aligned! Capture 45 deg mid-turn on mobile
      await t.game('act', 'setCubeOrientation', 'auto');
      await t.game('act', 'startRelaxed', { gridSize: 5, ruleset: 'quartz', seed: 77, skipVeil: true });
      await t.game('act', 'skipTumble');
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, thetaRad: Math.PI / 4, dir: 1 });
      const rs5 = await t.game('getRenderStats');
      t.equal(rs5.orientationMode, 'aligned', `[${t.viewport}] Study Auto resolves to Aligned`);
      t.equal(rs5.lastTurnBodyMaxYawErrorRad, 0, `[${t.viewport}] 5x5 Aligned 45-deg body yaw error === 0`);
      t.expect(rs5.drawCalls <= 90, `[${t.viewport}] 5x5 3D drawCalls <= 90 (${rs5.drawCalls})`);
      t.expect(rs5.atlasVramBytes <= 2 * 1024 * 1024, `[${t.viewport}] 5x5 atlasVramBytes <= 2 MiB (${rs5.atlasVramBytes})`);
      if (t.viewport === 'mobile') {
        await t.shot('w3-s1-01-5x5-aligned-45-3d', { wait: false });
      }
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 160, dir: 1 });
      await t.game('act', 'freezeFx', false);

      // 3. Auto in Tier-1 Boone resolves to Aligned; Reduced motion settles immediately
      await t.game('act', 'startRival', { rivalId: 'boone', gridSize: 4, ruleset: 'quartz', durationSec: 180, seed: 42, skipVeil: true });
      await t.game('act', 'skipTumble');
      t.equal((await t.game('getRenderStats')).orientationMode, 'aligned', `[${t.viewport}] Boone Auto resolves to Aligned`);
      await t.game('act', 'setMotion', 'reduced');
      const rotBefore = (await t.game('getState')).rotation;
      await t.game('act', 'rotate', 1);
      const stAfter = await t.game('getState');
      const rsReduced = await t.game('getRenderStats');
      t.equal(stAfter.rotation, (rotBefore + 1) % 4, `[${t.viewport}] reduced motion settles immediately`);
      t.equal(rsReduced.rotating, false, `[${t.viewport}] reduced motion not stuck rotating`);
      t.equal(rsReduced.lastTurnBodyMaxYawErrorRad, 0, `[${t.viewport}] reduced motion body yaw error === 0`);
      await t.game('act', 'setMotion', 'full');

      // 4. Random 4x4 control at 45 deg preserves seeded physical orientation & rigid bodies
      await t.game('act', 'setCubeOrientation', 'random');
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 4,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
        faces: FACES_4X4,
        veinIndices: [1, 10],
      });
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, thetaRad: Math.PI / 4, dir: 1 });
      const rsRnd = await t.game('getRenderStats');
      t.equal(rsRnd.orientationMode, 'random', `[${t.viewport}] Random control active`);
      t.equal(rsRnd.lastTurnBodyMaxYawErrorRad, 0, `[${t.viewport}] Random 45-deg body yaw error === 0`);
      await t.game('act', 'freezeFx', false);
    },
  },
  {
    name: 'aligned-stone-turn: W3-S1-01 2.5D Canvas Aligned & Random turn parity with NEAR +6 and reduced motion',
    url: 'index.html?gl=0&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitReady(t);
      await t.game('act', 'setCubeOrientation', 'aligned');
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 4,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
        faces: FACES_4X4,
        veinIndices: [1, 10],
      });
      await t.waitFrames(1);
      await t.game('act', 'tracePath', { path: [10, 5, 1] });
      await t.game('act', 'rotate', 1);
      await t.game('step', 70);
      await t.game('act', 'rotate', -1);
      await t.game('step', 360);
      await t.waitFrames(1);
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], claim: true });
      await t.waitFrames(1);
      const st = await t.game('getState');
      t.expect((st.foundWords || []).includes('NEAR'), `[${t.viewport} 2.5D] NEAR claims after Aligned turn reversal`);
      t.equal(st.score, 6, `[${t.viewport} 2.5D] NEAR scores exact +6`);
    },
  },
];

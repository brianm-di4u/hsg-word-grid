// W4-B03 (W4-S1-04 / stone_claim_step_partition) Browser Regression Suite:
// Verifies NEAR [10,5,1,2] bridge claim motion agrees to <= 0.0001 across 1x96ms, 6x16ms, 3x32ms,
// and mixed step partitions in real Chromium on both Canvas 2.5D and WebGL (desktop & mobile),
// with immediate head-replacement on cell 2 during the burst, <=35ms preemption, and static Reduced mode.

const FIXTURE_4X4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const NEAR_PATH = [10, 5, 1, 2];
const TOL = 0.0001;

function makeClaimPartitionTest(quality) {
  return {
    name: `W4-S1-04 claim step-partition invariance & head preemption (${quality})`,
    url: `index.html?quality=${quality}`,
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const step = (ms) => t.game('step', ms);

      await p.waitForFunction(() => window.__game?.getState().dictReady);
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('freezeFx', true);
      await act('setMotion', 'full');

      const runNearPartition = async (steps, { motion = 'full', touchFinalAtIdx = -1 } = {}) => {
        await act('setMotion', motion);
        await act('setForcedBoard', {
          faces: FIXTURE_4X4,
          veinIndices: [1, 10],
          gridSize: 4,
          seed: 42,
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          startActive: true,
        });
        await t.waitFrames(1);
        await act('tracePath', { path: NEAR_PATH, submit: true });

        let immAfterTouch = null;
        for (let i = 0; i < steps.length; i++) {
          await step(steps[i]);
          if (i === touchFinalAtIdx) {
            // Real pointer/tap contact on cell 2 (the final head of NEAR) during the burst
            const pt = await p.evaluate(() => {
              const cells = [...document.querySelectorAll('[role="gridcell"]')];
              const el = cells.find((c) => Number(c.dataset.logicalIndex) === 2);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            });
            t.expect(Boolean(pt), 'located cell 2 rect for real head-replacement tap');
            await p.mouse.click(pt.x, pt.y);
            await t.waitFrames(1);
            immAfterTouch = await p.evaluate((path) => ({
              state: window.__game.getState(),
              poses: Object.fromEntries(path.map((idx) => [idx, window.__game.getCubePose(idx)])),
            }), NEAR_PATH);
          }
        }

        const out = await p.evaluate((path) => {
          const s = window.__game.getState();
          const poses = Object.fromEntries(path.map((idx) => [idx, window.__game.getCubePose(idx)]));
          return {
            score: s.score,
            activeChain: s.activeChain,
            motionProfile: s.motionProfile,
            poses,
          };
        }, NEAR_PATH);
        return { ...out, immAfterTouch };
      };

      const assertMatch = (a, b, label) => {
        for (const idx of NEAR_PATH) {
          const pa = a.poses[idx];
          const pb = b.poses[idx];
          for (const k of ['offsetX', 'offsetY', 'zLift', 'bevelScaleX', 'bevelScaleY', 'glyphScaleX', 'glyphScaleY']) {
            t.expect(Math.abs(pa[k] - pb[k]) <= TOL, `${label} stone ${idx} ${k}: ${pa[k]} vs ${pb[k]}`);
          }
          t.equal(pa.brillianceHold, pb.brillianceHold, `${label} stone ${idx} brillianceHold`);
          t.equal(pa.glyphScaleX, 1.0, `${label} stone ${idx} glyphScaleX === 1`);
          t.equal(pa.glyphScaleY, 1.0, `${label} stone ${idx} glyphScaleY === 1`);
        }
      };

      const fullMatrix = quality === '25d';

      // 1. Full motion: 1x96 vs multi-step partitions (all 4 on 25d; 1x96 vs 3x32 on WebGL high for fast software-GL full suite)
      const rOne = await runNearPartition([96]);
      if (t.viewport === 'desktop') await t.shot(`w4-b03-${quality}-claim-1x96`, { wait: false });
      const rMulti = await runNearPartition(fullMatrix ? [16, 16, 16, 16, 16, 16] : [32, 32, 32]);
      if (t.viewport === 'desktop') await t.shot(`w4-b03-${quality}-claim-multi96`, { wait: false });
      t.equal(rOne.score, 6, 'NEAR 3x bridge scores 6 points');
      assertMatch(rOne, rMulti, `${quality} 1x96 vs ${fullMatrix ? '6x16' : '3x32'}`);
      if (fullMatrix) {
        const rThree = await runNearPartition([32, 32, 32]);
        const rMixed = await runNearPartition([10, 17, 41, 28]);
        assertMatch(rOne, rThree, `${quality} 1x96 vs 3x32`);
        assertMatch(rOne, rMixed, `${quality} 1x96 vs mixed`);
      }
      t.expect(rOne.poses[2].bevelScaleX > 1.003 && rOne.poses[2].zLift > 0.05, `${quality} 4th stone active in crest ramp at 96ms (sx=${rOne.poses[2].bevelScaleX.toFixed(5)})`);

      // 2. Brilliance hold parity at 120ms (full matrix on 25d)
      if (fullMatrix) {
        const hOne = await runNearPartition([120]);
        const hSix = await runNearPartition([20, 20, 20, 20, 20, 20]);
        assertMatch(hOne, hSix, `${quality} 120ms brillianceHold 1x120 vs 6x20`);
        t.equal(hOne.poses[10].brillianceHold, true, `${quality} stone 10 in brillianceHold at 120ms`);
        t.equal(hOne.poses[5].brillianceHold, true, `${quality} stone 5 in brillianceHold at 120ms`);
      }

      // 3. Touch final head (2) again during burst (at 96ms) -> immediate head response + old movement ends within <=35ms
      const tOne = await runNearPartition([96, 35], { touchFinalAtIdx: 0 });
      if (t.viewport === 'desktop') await t.shot(`w4-b03-${quality}-claim-touch-head2`, { wait: false });
      const touchRuns = [['1x96+touch', tOne]];
      if (fullMatrix) {
        const tSix = await runNearPartition([16, 16, 16, 16, 16, 16, 35], { touchFinalAtIdx: 5 });
        touchRuns.push(['6x16+touch', tSix]);
      }

      for (const [label, res] of touchRuns) {
        t.equal(JSON.stringify(res.immAfterTouch.state.activeChain), '[2]', `${quality} ${label}: cell 2 selected immediately`);
        t.equal(res.immAfterTouch.poses[2].offsetY, -1.5, `${quality} ${label}: cell 2 takes immediate -1.5px head lift`);
        t.equal(res.poses[2].bevelScaleX, 1.0, `${quality} ${label}: old claim scale ended within 35ms`);
        t.equal(res.poses[2].zLift, 0, `${quality} ${label}: old claim zLift ended within 35ms`);
        for (const idx of [10, 5, 1]) {
          t.equal(res.poses[idx].bevelScaleX, 1.0, `${quality} ${label}: stone ${idx} settled within 35ms`);
          t.equal(res.poses[idx].brillianceHold, false, `${quality} ${label}: stone ${idx} hold cleared`);
        }
      }
      if (touchRuns.length > 1) assertMatch(touchRuns[0][1], touchRuns[1][1], `${quality} post-touch 1x96 vs 6x16`);

      // 4. Reduced motion gives identical static response across partitions
      const redOne = await runNearPartition([96], { motion: 'reduced' });
      if (fullMatrix) {
        const redSix = await runNearPartition([16, 16, 16, 16, 16, 16], { motion: 'reduced' });
        assertMatch(redOne, redSix, `${quality} reduced 1x96 vs 6x16`);
      }
      for (const idx of NEAR_PATH) {
        t.equal(redOne.poses[idx].bevelScaleX, 1.0, `${quality} reduced stone ${idx} static scale`);
        t.equal(redOne.poses[idx].zLift, 0, `${quality} reduced stone ${idx} static zLift`);
        t.equal(redOne.poses[idx].brillianceHold, false, `${quality} reduced stone ${idx} static hold`);
        t.equal(redOne.poses[idx].rimSignal?.kind, 'reduced_claim_inner', `${quality} reduced stone ${idx} static rim`);
      }

      await act('setMotion', 'auto');
      await act('freezeFx', false);
    },
  };
}

export const tests = [
  makeClaimPartitionTest('25d'),
  makeClaimPartitionTest('high'),
];

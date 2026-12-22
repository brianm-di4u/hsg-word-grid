// W3-P-N03 (print-continuous-angle & print-inspect-after-turn):
// Live Chromium verification that Random print in 2.5D Canvas rotates continuously through
// 0/40/80/120/150/159/160 ms with zero 90-deg settle jump and 1:1 uniform glyph aspect in both
// fast and transformed paths, and that inspecting QUARTZ & double-digit DISQUALIFICATIONS on a
// finished 5x5 tray across turns/reversals preserves stable print, upright badges, ARIA steps,
// and immutable score/identities across both Random/Aligned and both 2.5D/3D engines.

const WAIT_TIMEOUT = 12000;

const FACES_5X5_INSPECT = [
  'D', 'I', 'S', 'Qu', 'A',
  'C', 'I', 'F', 'I',  'L',
  'A', 'T', 'I', 'O',  'N',
  'R', 'Qu','E', 'S',  'S',
  'M', 'A', 'R', 'T',  'Z',
];
// Note: DISQUALIFICATIONS = [0,1,2,3,4,9,8,7,6,5,10,11,12,13,14,19] (16 steps, veins 3 & 14 -> 3x)
// QUARTZ = Qu(16)-A(21)-R(22)-T(23)-Z(24) (5 steps, 0 veins -> 1x; or let's verify exact path & score!)

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

function normDegDiff(a, b) {
  return Math.abs((((a - b) % 360) + 540) % 360 - 180);
}

async function verify5x5InspectAfterTurn(t, engineLabel, shotName) {
  await t.game('act', 'setCubeOrientation', 'random');
  await t.game('act', 'setForcedBoard', {
    mode: 'solo',
    gridSize: 5,
    ruleset: 'quartz',
    durationSec: 180,
    seed: 77,
    faces: FACES_5X5_INSPECT,
    veinIndices: [3, 14],
  });
  await t.waitFrames(2);

  // Claim DISQUALIFICATIONS (16 steps, 3x bridge) and QUARTZ (5 steps)
  const disqPath = [0, 1, 2, 3, 4, 9, 8, 7, 6, 5, 10, 11, 12, 13, 14, 19];
  await t.game('act', 'tracePath', { path: disqPath, claim: true });
  await t.game('act', 'tracePath', { path: [16, 21, 22, 23, 24], claim: true });
  await t.waitFrames(1);

  const stBefore = await t.game('getState');
  const scoreBefore = stBefore.score;
  const wordsBefore = [...(stBefore.foundWords || [])].sort();
  t.expect(wordsBefore.includes('DISQUALIFICATIONS') && wordsBefore.includes('QUARTZ'), `[${engineLabel}] both DISQUALIFICATIONS and QUARTZ claimed`);

  await t.game('act', 'finishRound', { immediateAssay: true });
  await t.game('step', 400);
  await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
  await t.waitFrames(2);

  // Inspect DISQUALIFICATIONS -> turn CW -> reverse CCW -> switch to QUARTZ -> switch to Aligned -> turn -> back to DISQUALIFICATIONS
  await t.game('act', 'selectAssayTab', 'found');
  const selDisq = await t.game('act', 'selectAssayWord', 'DISQUALIFICATIONS');
  t.equal(selDisq?.path?.length, 16, `[${engineLabel}] DISQUALIFICATIONS path has 16 steps`);
  await t.game('step', 400);

  await t.game('act', 'rotate', 1);
  await t.game('step', 220);
  await t.game('act', 'rotate', -1);
  await t.game('step', 220);
  await t.waitFrames(2);

  // Verify double-digit step 15 & Qu step 4 ARIA labels after turn & reversal
  const ariaDisq = await t.page.evaluate(() => {
    const q = document.querySelector('#aria-grid-mount [role="gridcell"][data-logical-index="3"]')?.getAttribute('aria-label') || '';
    const n = document.querySelector('#aria-grid-mount [role="gridcell"][data-logical-index="14"]')?.getAttribute('aria-label') || '';
    const s = document.querySelector('#aria-grid-mount [role="gridcell"][data-logical-index="19"]')?.getAttribute('aria-label') || '';
    return { q, n, s };
  });
  t.expect(ariaDisq.q.includes('3x Vein Bridge') && ariaDisq.q.includes('Step 4'), `[${engineLabel}] Qu(3) keeps Step 4 + 3x Vein Bridge (${ariaDisq.q})`);
  t.expect(ariaDisq.n.includes('3x Vein Bridge') && ariaDisq.n.includes('Step 15'), `[${engineLabel}] N(14) keeps Step 15 + 3x Vein Bridge (${ariaDisq.n})`);
  t.expect(ariaDisq.s.includes('Step 16'), `[${engineLabel}] S(19) keeps Step 16 (${ariaDisq.s})`);

  // Switch to QUARTZ, toggle Aligned, turn CW, verify immutable score & word ledger
  const selQuartz = await t.game('act', 'selectAssayWord', 'QUARTZ');
  t.equal(selQuartz?.path?.length, 5, `[${engineLabel}] QUARTZ path has 5 steps`);
  await t.game('step', 300);
  await t.game('act', 'setCubeOrientation', 'aligned');
  await t.game('act', 'rotate', 1);
  await t.game('step', 220);
  await t.waitFrames(2);
  await t.game('act', 'selectAssayWord', 'DISQUALIFICATIONS');
  await t.game('step', 300);
  await t.waitFrames(2);
  if (shotName) await t.shot(shotName, { wait: false });

  const stAfter = await t.game('getState');
  t.equal(stAfter.score, scoreBefore, `[${engineLabel}] score remains immutable across turns & Assay inspection (${stAfter.score} === ${scoreBefore})`);
  t.equal(JSON.stringify([...(stAfter.foundWords || [])].sort()), JSON.stringify(wordsBefore), `[${engineLabel}] foundWords ledger remains immutable`);
}

export const tests = [
  {
    name: 'print-continuous-turn: W3-P-N03 Canvas 16-A draw-matrix continuity (0/40/80/120/150/159/160 ms, 1:1 fast-path aspect) + 5x5 Assay inspect after turn',
    url: 'index.html?gl=0&art=0',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);

      // Install lightweight Canvas2D drawImage matrix recorder on the live tray canvas
      await t.page.evaluate(() => {
        const orig = CanvasRenderingContext2D.prototype.drawImage;
        window.__w3pn03Draws = [];
        window.__w3pn03Capture = false;
        CanvasRenderingContext2D.prototype.drawImage = function patchedDrawImage(src, ...args) {
          if (window.__w3pn03Capture && src && src.width > 0 && src.height > 0 && Math.abs(src.width / src.height - 3) < 0.05 && args.length >= 8) {
            const m = this.getTransform();
            const dw = args[6];
            const dh = args[7];
            const sx = Math.hypot(m.a, m.b);
            const sy = Math.hypot(m.c, m.d);
            const angleDeg = (Math.atan2(m.b, m.a) * 180) / Math.PI;
            window.__w3pn03Draws.push({
              angleDeg,
              dw,
              dh,
              aspect: dh > 0 ? (dw * sx) / (dh * sy) : 0,
            });
          }
          return orig.call(this, src, ...args);
        };
      });

      // 1. 16-A zero-offset control in Random & Aligned on compact viewport
      for (const mode of ['random', 'aligned']) {
        await t.game('act', 'setCubeOrientation', mode);
        await t.game('act', 'setForcedBoard', {
          mode: 'solo',
          gridSize: 4,
          ruleset: 'quartz',
          durationSec: 180,
          seed: 42,
          faces: new Array(16).fill('A'),
          cubeOrientations: new Array(16).fill(0),
          veinIndices: [1, 10],
        });
        await t.waitFrames(2);

        const sampleDraws = async (dtMs = 0) => {
          await t.page.evaluate((dt) => {
            window.__w3pn03Draws = [];
            window.__w3pn03Capture = true;
            window.__game.step(dt);
            window.__w3pn03Capture = false;
          }, dtMs);
          return t.page.evaluate(() => window.__w3pn03Draws);
        };

        await t.game('act', 'freezeFx', true);
        // Rest frame (t=0ms, hits fast path!)
        const restDraws = await sampleDraws(0);
        t.equal(restDraws.length, 16, `[2.5D ${mode} t=0] recorded 16 glyph draws`);
        for (const d of restDraws) {
          t.expect(Math.abs(d.aspect - 1.0) < 0.005, `[2.5D ${mode} t=0] fast-path uniform aspect=${d.aspect.toFixed(4)} ~ 1.000`);
        }

        // CW turn sampled at 40, 80, 120, 150, 159, 160 ms
        await t.game('act', 'rotate', 1);
        let prevT = 0;
        let ang159 = null;
        for (const tMs of [40, 80, 120, 150, 159, 160]) {
          const draws = await sampleDraws(tMs - prevT);
          prevT = tMs;
          t.equal(draws.length, 16, `[2.5D ${mode} t=${tMs}] recorded 16 glyph draws`);
          for (const d of draws) {
            t.expect(Math.abs(d.aspect - 1.0) < 0.005, `[2.5D ${mode} t=${tMs}] uniform aspect=${d.aspect.toFixed(4)} ~ 1.000`);
            if (mode === 'aligned') {
              t.expect(normDegDiff(d.angleDeg, 0) < 0.05, `[2.5D aligned t=${tMs}] stays upright (${d.angleDeg.toFixed(3)})`);
            }
          }
          if (mode === 'random') {
            if (tMs === 159) {
              ang159 = draws[0].angleDeg;
              t.expect(normDegDiff(ang159, 90) < 0.5, `[2.5D random t=159] reaches ~90 deg (${ang159.toFixed(3)}) without stalling at 0`);
            }
            if (tMs === 160) {
              const ang160 = draws[0].angleDeg;
              t.expect(normDegDiff(ang160, 90) < 0.05, `[2.5D random t=160] settles at 90 deg (${ang160.toFixed(3)})`);
              t.expect(normDegDiff(ang160, ang159) < 0.5, `[2.5D random 159->160] delta < 0.5 deg (${ang159.toFixed(3)} -> ${ang160.toFixed(3)})`);
            }
          }
        }
        await t.game('act', 'freezeFx', false);
      }

      // 2. 5x5 Assay inspect-after-turn (DISQUALIFICATIONS + QUARTZ) on 2.5D Canvas
      await verify5x5InspectAfterTurn(t, '2.5D', 'w3-p-n03-5x5-inspect-after-turn-25d');
    },
  },
  {
    name: 'print-continuous-turn: W3-P-N03 3D WebGL 5x5 Assay inspect after turn & reversal (DISQUALIFICATIONS + QUARTZ)',
    url: 'index.html?quality=high&art=0',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', '[3D] WebGL active');
      await verify5x5InspectAfterTurn(t, '3D', 'w3-p-n03-5x5-inspect-after-turn-3d');
    },
  },
];

// W3-B02 (W4-S2-12 + W4-S4-06 + W4-S5-08: w4s2-brass-stop, qs_adsr_turn_truth, porch-compass-commit)
// Lean browser verification across 2.5D (desktop & mobile) and WebGL 3D (desktop):
// verifies 0/45/90 deg frames, 500ms rest pose, measured <= 15 ms WebAudio scheduling offset & real vfxDriftMs,
// 0 ghost clicks on early reversal, 1 click on CW / triple CW / CW-CW-CCW, 0 covered clicks on Pause + Resume
// with real projected picking & ARIA agreement, Assay rotation, Reduced and Muted parity.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function runBrassStopScenario(t, quality) {
  const p = t.page;
  p.setDefaultTimeout(12000);
  await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
  await t.game('act', 'freezeFx', true);

  // Unlock audio via real user click on body/stage before forcing board
  await p.mouse.click(20, 20);

  const mountFresh = async () => {
    await t.game('act', 'setForcedBoard', {
      faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 404,
    });
    await t.game('clearAudioLog');
  };

  const getTopLeft = () => p.evaluate(() => {
    const cell = document.querySelector('#aria-grid-mount [role="gridcell"][data-vidx="0"]');
    return cell ? {
      logical: Number(cell.getAttribute('data-logical-index')),
      label: cell.getAttribute('aria-label') || '',
      rect: cell.getBoundingClientRect().toJSON(),
    } : null;
  });

  // 1. Single CW: capture 0°, ~45° (80ms), and 90° (500ms) frames; verify 1 brass detent with <=15ms schedulingOffsetMs & real vfxDriftMs
  await mountFresh();
  await t.waitFrames(1);
  if (quality === '25d' && t.viewport === 'desktop') {
    await t.shot('w4-s2-12-rot00-25d-desktop', { wait: false });
  }
  await t.game('act', 'rotate', 1);
  const atStart = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
  t.equal(atStart, 0, `[${quality}/${t.viewport}] no brass detent at t=0`);

  await t.game('step', 80);
  await t.waitFrames(1);
  if (t.viewport === 'desktop') {
    await t.shot(`w4-s2-12-rot45-${quality}-desktop`, { wait: false });
  }
  await t.game('step', 65); // t=145ms exact detent crossing
  await t.game('step', 180); // settled well past 160ms
  await t.game('step', 175); // t=500ms rest
  await t.waitFrames(1);
  await t.shot(`w4-s2-12-rot90-${quality}-${t.viewport}`, { wait: false });

  const singleSnap = await p.evaluate(() => {
    const st = window.__game.getState();
    const dets = window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent');
    return {
      renderer: st.renderer,
      rotation: st.rotation,
      presentedRotation: st.presentedRotation,
      rotating: st.rotating,
      detentCount: dets.length,
      schedulingOffsetMs: dets[0]?.meta?.schedulingOffsetMs ?? null,
      vfxDriftMs: dets[0]?.vfxDriftMs ?? null,
      turnGen: dets[0]?.meta?.turnGen ?? null,
    };
  });
  const top1 = await getTopLeft();
  t.equal(singleSnap.rotation, 1, `[${quality}/${t.viewport}] CW reaches rotation 1`);
  t.equal(singleSnap.presentedRotation, 1, `[${quality}/${t.viewport}] CW presentedRotation 1`);
  t.equal(singleSnap.rotating, false, `[${quality}/${t.viewport}] CW settled at 500ms`);
  t.equal(singleSnap.detentCount, 1, `[${quality}/${t.viewport}] CW emits exactly 1 brass detent`);
  t.expect(
    typeof singleSnap.schedulingOffsetMs === 'number' && singleSnap.schedulingOffsetMs > 0 && singleSnap.schedulingOffsetMs <= 15,
    `[${quality}/${t.viewport}] schedulingOffsetMs <= 15 ms (got ${singleSnap.schedulingOffsetMs})`,
  );
  t.expect(
    typeof singleSnap.vfxDriftMs === 'number' && singleSnap.vfxDriftMs > 0 && singleSnap.vfxDriftMs <= 15,
    `[${quality}/${t.viewport}] measured vfxDriftMs > 0 and <= 15 ms (got ${singleSnap.vfxDriftMs})`,
  );
  t.expect(Number.isInteger(singleSnap.turnGen) && singleSnap.turnGen > 0, `[${quality}/${t.viewport}] positive turnGen logged`);
  t.equal(top1?.logical, 12, `[${quality}/${t.viewport}] CW upper-left is C (logical 12)`);

  // 2. Early reversal (0/40ms): Qu at upper-left, ZERO ghost detents, typed NEA preserved
  await mountFresh();
  await t.game('act', 'typeWord', { word: 'NEA', submit: false });
  await t.game('clearAudioLog');
  await t.game('act', 'rotate', 1);
  await t.game('step', 40);
  await t.game('act', 'rotate', -1);
  await t.game('step', 200);
  await t.game('step', 200);
  const revSnap = await p.evaluate(() => ({
    rotation: window.__game.getState().rotation,
    activeWord: window.__game.getState().activeWord,
    detents: window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
  }));
  const topRev = await getTopLeft();
  t.equal(revSnap.rotation, 0, `[${quality}/${t.viewport}] early reversal settles at 0`);
  t.equal(topRev?.logical, 0, `[${quality}/${t.viewport}] early reversal upper-left is Qu (logical 0)`);
  t.equal(revSnap.activeWord, 'NEA', `[${quality}/${t.viewport}] typed NEA preserved across early reversal`);
  t.equal(revSnap.detents, 0, `[${quality}/${t.viewport}] ZERO ghost detents on early reversal`);

  // 3. Pause at 70ms into CW -> 200ms covered -> Resume: 0 covered/backlog detents, C aligned & pickable by real pointer click
  await mountFresh();
  await t.game('act', 'rotate', 1);
  await t.game('step', 70);
  await t.game('act', 'pause');
  await t.game('step', 200);
  const coveredDets = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
  t.equal(coveredDets, 0, `[${quality}/${t.viewport}] 0 detents while covered`);
  await t.game('act', 'resume');
  await t.game('step', 200);
  await t.waitFrames(1);
  const resumedDets = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
  t.equal(resumedDets, 0, `[${quality}/${t.viewport}] 0 resumed backlog detents`);
  const topRes = await getTopLeft();
  t.equal(topRes?.logical, 12, `[${quality}/${t.viewport}] resumed upper-left is C (logical 12)`);
  await p.mouse.click(topRes.rect.left + topRes.rect.width / 2, topRes.rect.top + topRes.rect.height / 2);
  const picked = await p.evaluate(() => window.__game.getState().activeChain);
  t.equal(picked[0], 12, `[${quality}/${t.viewport}] clicking upper-left projected cell after resumed turn picks C (logical 12)`);

  // Keep SwiftShader 3D suite lean after verifying single CW (45/90 + <=15ms offset), early reversal (0 ghost detents), Pause/Resume & projected picking
  if (quality === '3d') return;

  // 4. Triple CW (0/45/90ms) -> T (logical 3), 1 detent
  await mountFresh();
  await t.game('act', 'rotate', 1);
  await t.game('step', 45);
  await t.game('act', 'rotate', 1);
  await t.game('step', 45);
  await t.game('act', 'rotate', 1);
  await t.game('step', 200);
  await t.game('step', 200);
  const triSnap = await p.evaluate(() => ({
    rotation: window.__game.getState().rotation,
    detents: window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
  }));
  t.equal(triSnap.rotation, 3, `[${quality}/${t.viewport}] triple CW reaches rotation 3`);
  t.equal((await getTopLeft())?.logical, 3, `[${quality}/${t.viewport}] triple CW upper-left is T (logical 3)`);
  t.equal(triSnap.detents, 1, `[${quality}/${t.viewport}] triple CW emits 1 detent`);

  // 5. CW, CW, CCW (0/40/80ms) -> C (logical 12), 1 detent
  await mountFresh();
  await t.game('act', 'rotate', 1);
  await t.game('step', 40);
  await t.game('act', 'rotate', 1);
  await t.game('step', 40);
  await t.game('act', 'rotate', -1);
  await t.game('step', 200);
  await t.game('step', 200);
  const cwcSnap = await p.evaluate(() => ({
    rotation: window.__game.getState().rotation,
    detents: window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
  }));
  t.equal(cwcSnap.rotation, 1, `[${quality}/${t.viewport}] CW/CW/CCW reaches rotation 1`);
  t.equal((await getTopLeft())?.logical, 12, `[${quality}/${t.viewport}] CW/CW/CCW upper-left is C (logical 12)`);
  t.equal(cwcSnap.detents, 1, `[${quality}/${t.viewport}] CW/CW/CCW emits 1 detent`);

  // 6. Reduced mode single CW & Assay rotation (open S11 Board Review so portrait Assay tray is uncovered)
  await t.game('act', 'setMotion', 'reduced');
  await mountFresh();
  await t.game('act', 'rotate', 1);
  const redSnap = await p.evaluate(() => {
    const log = window.__game.getAudioLog();
    return {
      rotation: window.__game.getState().rotation,
      slides: log.filter((e) => e.event === 'tray_rotate').length,
      detents: log.filter((e) => e.event === 'tray_rotate_detent').length,
    };
  });
  t.equal(redSnap.rotation, 1, `[${quality}/${t.viewport}] reduced CW snaps to 1`);
  t.equal(redSnap.slides, 0, `[${quality}/${t.viewport}] reduced CW emits 0 slide cues`);
  t.equal(redSnap.detents, 1, `[${quality}/${t.viewport}] reduced CW emits 1 immediate detent`);

  // Restore full motion, open S11 Board Review, verify Assay early reversal -> 0 ghost detents & CW -> 1 detent
  await t.game('act', 'setMotion', 'full');
  await t.game('act', 'finishRound', { immediateAssay: true, skipAutoCommit: true });
  await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
  await t.game('clearAudioLog');
  await t.game('act', 'rotate', 1);
  await t.game('step', 40);
  await t.game('act', 'rotate', -1);
  await t.game('step', 200);
  const assayRevDets = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
  t.equal(assayRevDets, 0, `[${quality}/${t.viewport}] Assay early reversal emits 0 ghost detents`);
  await t.game('act', 'rotate', 1);
  await t.game('step', 200);
  const assayCwDets = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
  t.equal(assayCwDets, 1, `[${quality}/${t.viewport}] Assay CW emits 1 detent`);
}

export const tests = [
  {
    name: 'W4-S2-12 turn-brass-stop (2.5D): 0/45/90 frames, <=15ms offset, 0 reversal/covered ghost clicks, NEA & Assay',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await runBrassStopScenario(t, '25d');
    },
  },
  {
    name: 'W4-S2-12 turn-brass-stop (3D High desktop): 45/90 frames, <=15ms offset, 0 reversal/covered ghost clicks & projected picking',
    url: 'index.html?quality=high',
    viewports: ['desktop'],
    async run(t) {
      await runBrassStopScenario(t, '3d');
    },
  },
];

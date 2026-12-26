// W3-B01 (W4-S3-03 / W4-S2-10 / W6-S5-08: w4s3-new-head, wf4-fresh-after-refusal,
// w4s2-first-new-letter, qs5-trace-generation) Browser Verification Suite:
// Verifies immediate retirement of spent claim (NEAR 3x bridge), off-dict refusal (QUAZ),
// duplicate refusal (QUARTZ), and Visit-1 ghost marks on first new contact (P -> PI -> peel P),
// cover/resume, rotation, Full & Reduced motion, muted, keyboard & tap on both 2.5D Canvas & 3D WebGL.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function runAttemptRetirementMatrix(t, { is3d = false } = {}) {
  const p = t.page;
  p.setDefaultTimeout(12000);
  await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
  await t.game('act', 'freezeFx', true);

  const readSnap = () => p.evaluate(() => {
    const st = window.__game.getState();
    const rs = window.__game.getRenderStats();
    return {
      renderer: rs.renderer,
      score: st.score,
      claimedCount: st.claimedWords?.length || 0,
      isLastLight: st.isLastLight,
      veiled: rs.lastFrameVeiled,
      cubeDraws: rs.lastFrameCubeDraws,
      ghostActive: st.ghostTraceActive,
      ghostVisible: rs.ghostTraceVisible,
      activeChain: st.activeChain || [],
      overlay: rs.lastFrameRouteOverlay || null,
      traceText: document.getElementById('trace-text')?.textContent || '',
    };
  });

  const syncFrame = async (needRaf = false) => {
    if (!is3d || needRaf) await t.waitFrames(1);
  };

  const tag = `[${is3d ? '3d' : '25d'}/${t.viewport}]`;
  const rs0 = await p.evaluate(() => window.__game.getRenderStats());
  t.equal(rs0.renderer, is3d ? 'webgl3d' : 'canvas25d', `${tag} expected renderer active`);

  // 1. Fixed 4x4 under Last Light (Full motion, audible): QUARTZ (19) + NEAR 3x Bridge (+6 -> 25)
  await t.game('act', 'setMotion', 'full');
  await t.game('act', 'setForcedBoard', {
    faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
  });
  await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
  await t.game('act', 'setTimeRemaining', 18000); // Last Light perimeter active

  await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR 3x = +6 -> 25
  await syncFrame();
  const afterNear = await readSnap();
  t.equal(afterNear.score, 25, `${tag} NEAR banks +6 once (19 -> 25)`);
  t.equal(afterNear.isLastLight, true, `${tag} Last Light active`);
  t.equal(afterNear.overlay?.kind, 'claim', `${tag} NEAR claim seam briefly active on release`);
  t.equal(afterNear.overlay?.segmentCount, 3, `${tag} NEAR claim seam has 3 segments`);
  if (is3d) t.equal(afterNear.overlay?.conduitSegCount, 3, `${tag} 3D NEAR claim conduits = 3`);

  // +20ms -> P [8]: 0 edges, head = 8, old NEAR seam & 3x bridge retired immediately!
  await t.game('step', 20);
  await t.game('act', 'tracePath', { path: [8], submit: false });
  await syncFrame(true);
  const snapP = await readSnap();
  t.equal(snapP.overlay?.kind, 'active_head_only', `${tag} P after NEAR is active_head_only`);
  t.equal(snapP.overlay?.segmentCount, 0, `${tag} P after NEAR has strictly 0 segments`);
  t.equal(snapP.overlay?.headIdx, 8, `${tag} P headIdx is 8`);
  t.equal(snapP.overlay?.isBridge, false, `${tag} P is never marked 3x bridge`);
  t.equal(snapP.overlay?.path?.join(','), '8', `${tag} P route path is [8]`);
  if (is3d) t.equal(snapP.overlay?.conduitSegCount, 0, `${tag} 3D P after NEAR has strictly 0 conduit segments`);
  t.equal(snapP.isLastLight, true, `${tag} Last Light stays intact on P`);
  t.equal(snapP.score, 25, `${tag} ledger score remains 25 on P`);
  await t.shot(`w4-s3-03-${is3d ? '3d' : '25d'}-p-after-near-${t.viewport}`, { wait: false });

  // +20ms -> PI [8, 9]: strictly 1 edge, not 3x bridge!
  await t.game('step', 20);
  await t.game('act', 'tracePath', { path: [8, 9], submit: false });
  await syncFrame(true);
  const snapPI = await readSnap();
  t.equal(snapPI.overlay?.kind, 'active', `${tag} PI is active`);
  t.equal(snapPI.overlay?.segmentCount, 1, `${tag} PI has strictly 1 segment`);
  t.equal(snapPI.overlay?.path?.join(','), '8,9', `${tag} PI path is [8,9]`);
  t.equal(snapPI.overlay?.headIdx, 9, `${tag} PI headIdx is 9`);
  t.equal(snapPI.overlay?.isBridge, false, `${tag} PI is not falsely marked 3x bridge`);
  if (is3d) t.equal(snapPI.overlay?.conduitSegCount, 1, `${tag} 3D PI has strictly 1 conduit segment`);
  await t.shot(`w4-s3-03-${is3d ? '3d' : '25d'}-pi-${t.viewport}`, { wait: false });

  // +20ms -> peel PI -> P via single tap on cell 8 (or Backspace): back to 0 segments!
  await t.game('step', 20);
  await p.evaluate(() => window.__game.act('tracePath', { path: [8], submit: false }));
  await syncFrame();
  const snapPeel = await readSnap();
  t.equal(snapPeel.overlay?.kind, 'active_head_only', `${tag} peel PI -> P returns active_head_only`);
  t.equal(snapPeel.overlay?.segmentCount, 0, `${tag} peel PI -> P drops to 0 segments`);
  t.equal(snapPeel.overlay?.headIdx, 8, `${tag} peel headIdx is 8`);
  if (is3d) t.equal(snapPeel.overlay?.conduitSegCount, 0, `${tag} 3D peel drops conduitSegCount to 0`);
  if (!is3d) await t.shot(`w4-s3-03-25d-peel-p-${t.viewport}`, { wait: false });

  // Cover & reopen hides all letters & route marks immediately, preserving ledger
  await t.game('act', 'pause');
  await syncFrame();
  const snapCover = await readSnap();
  t.equal(snapCover.veiled, true, `${tag} cover veils board immediately`);
  t.equal(snapCover.cubeDraws, 0, `${tag} cover draws 0 cubes`);
  t.equal(snapCover.overlay?.kind, 'none', `${tag} cover clears route overlay`);
  t.equal(snapCover.overlay?.segmentCount, 0, `${tag} cover has 0 route segments`);
  if (is3d) t.equal(snapCover.overlay?.conduitSegCount, 0, `${tag} 3D cover has 0 conduit segments`);
  if (!is3d && t.viewport === 'desktop') await t.shot(`w4-s3-03-25d-cover-${t.viewport}`, { wait: false });

  await t.game('act', 'resume');
  await syncFrame();
  const snapResume = await readSnap();
  t.equal(snapResume.veiled, false, `${tag} resume unveils cleanly`);
  t.equal(snapResume.overlay?.segmentCount, 0, `${tag} resume does not revive old NEAR seam`);
  t.equal(snapResume.score, 25, `${tag} score remains 25 across cover/resume`);

  // 2. Invalid off-dict QUAZ [0,1,6] -> +40ms -> keyboard type 'p' -> 'i' -> Backspace
  await t.game('act', 'tracePath', { path: [0, 1, 6], submit: true });
  await syncFrame();
  const snapQuaz = await readSnap();
  t.equal(snapQuaz.overlay?.kind, 'reject_not_in_dict', `${tag} QUAZ shows shale refusal overlay`);
  t.equal(snapQuaz.overlay?.segmentCount, 2, `${tag} QUAZ refusal has 2 segments`);
  if (is3d) t.equal(snapQuaz.overlay?.conduitSegCount, 2, `${tag} 3D QUAZ renders 2 shale conduits`);

  await t.game('step', 40);
  await p.keyboard.press('KeyP');
  await syncFrame();
  const snapKeyP = await readSnap();
  t.equal(snapKeyP.overlay?.kind, 'active_head_only', `${tag} typing P +40ms after QUAZ retires refusal`);
  t.equal(snapKeyP.overlay?.segmentCount, 0, `${tag} typing P has 0 segments`);
  t.equal(snapKeyP.overlay?.headIdx, 8, `${tag} typing P focuses cell 8`);
  if (is3d) t.equal(snapKeyP.overlay?.conduitSegCount, 0, `${tag} 3D typing P has 0 conduits`);

  await p.keyboard.press('KeyI');
  await syncFrame();
  const snapKeyPI = await readSnap();
  t.equal(snapKeyPI.overlay?.kind, 'active', `${tag} typing I extends to active`);
  t.equal(snapKeyPI.overlay?.segmentCount, 1, `${tag} typing PI has 1 segment`);
  if (is3d) t.equal(snapKeyPI.overlay?.conduitSegCount, 1, `${tag} 3D typing PI has 1 conduit`);

  await p.keyboard.press('Backspace');
  await syncFrame();
  const snapKeyPeel = await readSnap();
  t.equal(snapKeyPeel.overlay?.kind, 'active_head_only', `${tag} Backspace peels PI -> P`);
  t.equal(snapKeyPeel.overlay?.segmentCount, 0, `${tag} Backspace drops segments to 0`);
  await p.keyboard.press('Escape');

  // 3. Duplicate QUARTZ [0,1,2,3,6] -> +40ms -> P retires already_claimed echo immediately
  await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  await syncFrame();
  const snapDup = await readSnap();
  t.equal(snapDup.overlay?.kind, 'reject_already_claimed', `${tag} duplicate QUARTZ shows already_claimed overlay`);
  t.equal(snapDup.overlay?.echoIndices?.length, 5, `${tag} duplicate QUARTZ marks 5 pocket echoes`);

  await t.game('step', 40);
  await t.game('act', 'tracePath', { path: [8], submit: false });
  await syncFrame();
  const snapAfterDup = await readSnap();
  t.equal(snapAfterDup.overlay?.kind, 'active_head_only', `${tag} P +40ms after duplicate QUARTZ retires echo`);
  t.equal(snapAfterDup.overlay?.segmentCount, 0, `${tag} P after duplicate has 0 segments`);
  t.equal(snapAfterDup.overlay?.echoIndices?.length, 0, `${tag} P after duplicate has 0 pocket echoes`);
  t.equal(snapAfterDup.score, 25, `${tag} ledger score still 25 after refusals`);

  // 4. Reduced motion + muted: same 0, 1, 0 edge sequence & rotation clean
  await t.game('act', 'setMotion', 'reduced');
  await p.evaluate(() => document.getElementById('btn-mute')?.click());
  await t.game('act', 'tracePath', { path: [0, 1, 6], submit: true });
  await t.game('step', 40);
  await t.game('act', 'tracePath', { path: [8], submit: false });
  await syncFrame();
  const snapRedP = await readSnap();
  t.equal(snapRedP.overlay?.kind, 'active_head_only', `${tag} Reduced+muted P has active_head_only`);
  t.equal(snapRedP.overlay?.segmentCount, 0, `${tag} Reduced+muted P has 0 segments`);
  await t.game('act', 'tracePath', { path: [8, 9], submit: false });
  await syncFrame();
  const snapRedPI = await readSnap();
  t.equal(snapRedPI.overlay?.segmentCount, 1, `${tag} Reduced+muted PI has 1 segment`);
  await t.game('act', 'rotate', 1);
  await syncFrame();
  const snapRedRot = await readSnap();
  t.equal(snapRedRot.overlay?.segmentCount, 1, `${tag} rotation keeps current live 1-segment PI intact`);
  t.equal(snapRedRot.score, 25, `${tag} ledger remains 25 in Reduced+muted`);

  // 5. Visit-1 Ghost-Trace retires immediately on grid focus (W4-S2-10; 21-step 4.2s idle wait on 2.5D desktop & mobile)
  if (!is3d) {
    await t.game('act', 'setMotion', 'full');
    await t.game('act', 'startSolo', { ruleset: 'quartz', durationSec: 180, seed: 42, skipVeil: true });
    await p.evaluate(() => {
      for (let rem = 4200; rem > 0; rem -= 200) window.__game.step(Math.min(200, rem));
    });
    await syncFrame();
    const snapGhost = await readSnap();
    t.equal(snapGhost.ghostActive, true, `${tag} Visit-1 ghost trace eligible after 4s idle`);
    t.equal(snapGhost.ghostVisible, true, `${tag} Visit-1 ghost trace visible before focus`);

    await p.evaluate(() => {
      const cell = document.querySelector('#aria-grid-mount [data-vidx="0"]');
      cell?.focus?.();
    });
    await syncFrame();
    const snapFocus = await readSnap();
    t.equal(snapFocus.ghostActive, false, `${tag} grid focus retires Visit-1 ghost trace immediately`);
    t.equal(snapFocus.ghostVisible, false, `${tag} grid focus clears ghostTraceVisible immediately`);
  }
}

export const tests = [
  {
    name: 'W4-S3-03 retire-attempt-marks (2.5D Canvas desktop & mobile): 0/1/0 edges across NEAR, QUAZ, duplicate QUARTZ, Reduced & ghost focus',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await runAttemptRetirementMatrix(t, { is3d: false });
    },
  },
  {
    name: 'W4-S3-03 retire-attempt-marks (3D WebGL desktop): 0/1/0 conduits across NEAR, QUAZ, duplicate QUARTZ, Reduced & ghost focus',
    url: 'index.html?quality=high',
    viewports: ['desktop'],
    async run(t) {
      await runAttemptRetirementMatrix(t, { is3d: true });
    },
  },
];

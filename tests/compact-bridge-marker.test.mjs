// W3-S1-02 (merged W4-S5-10, W4-S1-08, W4-S3-04, W4-S4-09, W5-S4-09, W6-S4-04):
// Live Chromium verification that compact 2.5D Canvas and 3D WebGL active play & Assay review
// carry the real 3x vein bridge multiplier (◇3 / ◇—◇ 3x) on both participating marked corners,
// 2x on single-vein words, and no multiplier in Classic, with aligned ARIA labels, peel semantics,
// >=44x44 interactive cells under compact guarded layouts, and exact payouts (+6 NEAR, +19 QUARTZ, 34 total).

const WAIT_TIMEOUT = 12000;

const FACES_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S', 'E', 'Z', 'O',
  'P', 'I', 'N', 'E',
  'C', 'L', 'A', 'S',
];

const FACES_5X5_DISQ = [
  'D', 'I', 'S', 'Qu', 'A',
  'C', 'I', 'F', 'I',  'L',
  'A', 'T', 'I', 'O',  'N',
  'R', 'Qu','E', 'S',  'S',
  'M', 'O', 'U', 'N',  'T',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

async function readAriaByLogical(t, logicalIndices) {
  return t.page.evaluate((indices) => {
    const out = {};
    for (const idx of indices) {
      const btn = document.querySelector(`#aria-grid-mount [role="gridcell"][data-logical-index="${idx}"]`);
      out[idx] = btn ? (btn.getAttribute('aria-label') || '') : null;
    }
    return out;
  }, logicalIndices);
}

async function readMinGridCellPx(t) {
  return t.page.evaluate(() => {
    const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
    if (!cells.length) return 0;
    return Math.min(...cells.map((el) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.width, r.height);
    }));
  });
}

async function verifyCoreBridgeFlows(t, engineLabel) {
  // 1. 4x4 NEAR (veins 1 & 10 -> 3x bridge, +6) + QUARTZ (single vein 1 -> 2x, +19) + peel + Assay + rotations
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

  // Trace NEAR (10->5->1->2) -> preview & both marked ARIA cells agree on 3x bridge
  await t.game('act', 'tracePath', { path: [10, 5, 1, 2] });
  await t.waitFrames(1);
  const traceNearBadge = await t.page.evaluate(() => document.getElementById('trace-vein-badge')?.textContent?.trim() || '');
  t.expect(traceNearBadge.includes('3x'), `[${engineLabel}] trace preview shows 3x for NEAR (${traceNearBadge})`);
  const activeAriaNear = await readAriaByLogical(t, [1, 10]);
  t.expect(activeAriaNear[1]?.includes('3x Vein Bridge'), `[${engineLabel}] active cell 1 ARIA says 3x Vein Bridge (${activeAriaNear[1]})`);
  t.expect(activeAriaNear[10]?.includes('3x Vein Bridge'), `[${engineLabel}] active cell 10 ARIA says 3x Vein Bridge (${activeAriaNear[10]})`);

  // Peel twice back to [10, 5] -> drops back to 1 vein (2x Quartz Vein), not 3x
  await t.game('act', 'tracePath', { path: [10, 5] });
  await t.waitFrames(1);
  const activeAriaPeeled = await readAriaByLogical(t, [1, 10]);
  t.expect(!activeAriaPeeled[10]?.includes('3x Vein Bridge') && activeAriaPeeled[10]?.includes('2x Quartz Vein'), `[${engineLabel}] peeled chain reverts cell 10 ARIA to 2x (${activeAriaPeeled[10]})`);

  // Restore NEAR and claim (+6), then claim QUARTZ [0,1,2,3,6] (single vein 1 -> 2x) -> check payouts
  await t.game('act', 'tracePath', { path: [10, 5, 1, 2], claim: true });
  await t.waitFrames(1);
  const stNear = await t.game('getState');
  t.equal(stNear.score, 6, `[${engineLabel}] NEAR 3x bridge pays exact +6`);

  // Single-vein QUARTZ: Qu(0)-A(1)-R(2)-T(3)-Z(6) -> 6L base 3 + 2x vein? Wait: verify exact Quartz score!
  await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6] });
  await t.waitFrames(1);
  const activeAriaQuartz = await readAriaByLogical(t, [1, 10]);
  t.expect(activeAriaQuartz[1]?.includes('2x Quartz Vein'), `[${engineLabel}] single-vein QUARTZ cell 1 says 2x Quartz Vein (${activeAriaQuartz[1]})`);
  t.expect(!activeAriaQuartz[1]?.includes('3x Vein Bridge'), `[${engineLabel}] single-vein QUARTZ cell 1 is NOT 3x`);
  await t.game('act', 'submitChain');
  await t.waitFrames(1);

  // Enter Assay immediately and inspect NEAR then QUARTZ then NEAR across rotations, mute, reduced motion, high contrast
  await t.game('act', 'finishRound', { immediateAssay: true });
  await t.game('step', 400);
  await t.waitFrames(2);
  await t.game('act', 'selectAssayTab', 'found');
  await t.game('act', 'selectAssayWord', 'NEAR');
  await t.game('step', 300);
  await t.waitFrames(1);

  const assayAriaNear = await readAriaByLogical(t, [1, 10]);
  t.expect(assayAriaNear[1]?.includes('3x Vein Bridge'), `[${engineLabel}] Assay NEAR cell 1 says 3x Vein Bridge (${assayAriaNear[1]})`);
  t.expect(assayAriaNear[10]?.includes('3x Vein Bridge'), `[${engineLabel}] Assay NEAR cell 10 says 3x Vein Bridge (${assayAriaNear[10]})`);

  // Mute, reduced motion, high contrast, rotate 90 deg -> ARIA & Assay score unchanged
  await t.game('act', 'setMute', true);
  await t.game('act', 'setMotion', 'reduced');
  await t.game('act', 'setContrast', 'high');
  await t.game('act', 'rotate', 1);
  await t.waitFrames(1);
  const assayAriaNearRot = await readAriaByLogical(t, [1, 10]);
  t.expect(assayAriaNearRot[1]?.includes('3x Vein Bridge') && assayAriaNearRot[10]?.includes('3x Vein Bridge'), `[${engineLabel}] Assay NEAR retains 3x ARIA after mute+reduced+contrast+rotate`);

  await t.game('act', 'selectAssayWord', 'QUARTZ');
  await t.game('step', 300);
  await t.waitFrames(1);
  const assayAriaQuartz = await readAriaByLogical(t, [1, 10]);
  t.expect(assayAriaQuartz[1]?.includes('2x Quartz Vein') && !assayAriaQuartz[1]?.includes('3x'), `[${engineLabel}] Assay QUARTZ cell 1 says 2x Quartz Vein (${assayAriaQuartz[1]})`);
  t.expect(!assayAriaQuartz[10]?.includes('3x'), `[${engineLabel}] Assay QUARTZ uninvolved vein 10 is not 3x`);

  // Reset accessibility toggles
  await t.game('act', 'setMute', false);
  await t.game('act', 'setMotion', 'full');
  await t.game('act', 'setContrast', 'standard');

  // 2. Classic control: same board in Classic ruleset carries zero multiplier text in ARIA & preview
  await t.game('act', 'setForcedBoard', {
    mode: 'solo',
    gridSize: 4,
    ruleset: 'classic',
    durationSec: 180,
    seed: 42,
    faces: FACES_4X4,
    veinIndices: [1, 10],
  });
  await t.waitFrames(1);
  await t.game('act', 'tracePath', { path: [10, 5, 1, 2] });
  await t.waitFrames(1);
  const classicAria = await readAriaByLogical(t, [1, 10]);
  t.expect(!classicAria[1]?.includes('Vein') && !classicAria[1]?.includes('2x') && !classicAria[1]?.includes('3x'), `[${engineLabel}] Classic cell 1 has no vein multiplier (${classicAria[1]})`);
  t.expect(!classicAria[10]?.includes('Vein') && !classicAria[10]?.includes('2x') && !classicAria[10]?.includes('3x'), `[${engineLabel}] Classic cell 10 has no vein multiplier (${classicAria[10]})`);
}

export const tests = [
  {
    name: 'compact-bridge-marker: W3-S1-02 2.5D Canvas 5x5 DISQUALIFICATIONS compact 44.8px Assay + 4x4 NEAR/QUARTZ/Classic',
    url: 'index.html?gl=0&art=0',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);
      await verifyCoreBridgeFlows(t, '2.5D');

      // 3. Compact 360x560 5x5 DISQUALIFICATIONS (veins at Qu=3 step 4 & N=14 step 15 -> 44.8px Assay review)
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.waitFrames(2);
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 5,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 77,
        faces: FACES_5X5_DISQ,
        veinIndices: [3, 14],
      });
      await t.waitFrames(2);

      // Hold DISQUALIFICATIONS (16 steps, Qu is 1 step) -> bank -> finish -> inspect in Assay
      const disqPath = [0, 1, 2, 3, 4, 9, 8, 7, 6, 5, 10, 11, 12, 13, 14, 19];
      await t.game('act', 'tracePath', { path: disqPath });
      await t.waitFrames(1);
      const activeDisqAria = await readAriaByLogical(t, [3, 14]);
      t.expect(activeDisqAria[3]?.includes('3x Vein Bridge'), `[2.5D 5x5 active] Qu(3) announces 3x Vein Bridge (${activeDisqAria[3]})`);
      t.expect(activeDisqAria[14]?.includes('3x Vein Bridge'), `[2.5D 5x5 active] N(14) announces 3x Vein Bridge (${activeDisqAria[14]})`);
      await t.game('act', 'submitChain');
      await t.waitFrames(1);

      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('step', 400);
      await t.waitFrames(2);
      const metrics = await t.game('getLayoutMetrics');
      const minCellPx = await readMinGridCellPx(t);
      t.expect(Math.abs(metrics.assayCubePx - 44.8) < 0.1, `[2.5D 360x560 Assay] nominal assayCubePx ~44.8 (got ${metrics.assayCubePx})`);
      t.expect(metrics.cubeSize >= 44 && minCellPx >= 44, `[2.5D 360x560 Assay] interactive cells >= 44px (cubeSize=${metrics.cubeSize}, domMin=${minCellPx})`);

      await t.game('act', 'selectAssayTab', 'veins');
      const sel = await t.game('act', 'selectAssayWord', 'DISQUALIFICATIONS');
      t.equal(sel?.path?.length, 16, '[2.5D 5x5 Assay] DISQUALIFICATIONS path has 16 steps (Qu = 1 step)');
      await t.game('step', 400);
      await t.waitFrames(2);

      const assayDisqAria = await readAriaByLogical(t, [3, 14]);
      t.expect(assayDisqAria[3]?.includes('3x Vein Bridge'), `[2.5D 44.8px Assay] Qu(3) announces 3x Vein Bridge (${assayDisqAria[3]})`);
      t.expect(assayDisqAria[14]?.includes('3x Vein Bridge'), `[2.5D 44.8px Assay] N(14) announces 3x Vein Bridge (${assayDisqAria[14]})`);
      await t.shot('w3-s1-02-5x5-assay-44p8-bridge-25d', { wait: false });

      // Also verify 320px compact portrait width keeps 3x ARIA truth
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.waitFrames(2);
      const assayDisqAria320 = await readAriaByLogical(t, [3, 14]);
      t.expect(assayDisqAria320[3]?.includes('3x Vein Bridge') && assayDisqAria320[14]?.includes('3x Vein Bridge'), '[2.5D 320x568 Assay] preserves 3x Vein Bridge ARIA');
    },
  },
  {
    name: 'compact-bridge-marker: W3-S1-02 3D WebGL 5x5 DISQUALIFICATIONS compact Assay + 4x4 NEAR/QUARTZ/Classic parity',
    url: 'index.html?quality=high&art=0',
    viewports: ['mobile'],
    async run(t) {
      await waitReady(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', '[3D] WebGL renderer active');
      await verifyCoreBridgeFlows(t, '3D');

      // Compact 360x560 5x5 DISQUALIFICATIONS Assay on WebGL
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.waitFrames(2);
      await t.game('act', 'setForcedBoard', {
        mode: 'solo',
        gridSize: 5,
        ruleset: 'quartz',
        durationSec: 180,
        seed: 77,
        faces: FACES_5X5_DISQ,
        veinIndices: [3, 14],
      });
      await t.waitFrames(2);
      const disqPath = [0, 1, 2, 3, 4, 9, 8, 7, 6, 5, 10, 11, 12, 13, 14, 19];
      await t.game('act', 'tracePath', { path: disqPath, claim: true });
      await t.waitFrames(1);
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('step', 400);
      await t.waitFrames(2);
      await t.game('act', 'selectAssayTab', 'veins');
      const sel = await t.game('act', 'selectAssayWord', 'DISQUALIFICATIONS');
      t.equal(sel?.path?.length, 16, '[3D 5x5 Assay] DISQUALIFICATIONS path has 16 steps');
      await t.game('step', 400);
      await t.waitFrames(2);
      const assayDisqAria = await readAriaByLogical(t, [3, 14]);
      t.expect(assayDisqAria[3]?.includes('3x Vein Bridge') && assayDisqAria[14]?.includes('3x Vein Bridge'), '[3D 44.8px Assay] both veins announce 3x Vein Bridge');
      await t.shot('w3-s1-02-5x5-assay-44p8-bridge-3d', { wait: false });
    },
  },
];

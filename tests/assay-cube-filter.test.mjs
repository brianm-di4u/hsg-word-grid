// W2-B07 (W1-S4-05 + merged W2-S3-06, W6-S3-11, W6-S1-04, W6-S2-10, W6-S6-18) Browser Regression:
// Exercises live DOM, ARIA gridcell step labels, keyboard/pointer cube filtering, Veins/All/Finds
// filter counts, Clear Filter resync, Lookup round-trip, Boone Rival exploratory vs settled value,
// Holloway contested PINE, and Buried Specimen / Near-Miss direct links clearing incompatible filters.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const BIG_5X5 = 'D E A R T L N E S G J A R I N E D O R S T A L E S'.split(' ');

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function openForensics(t) {
  if (t.viewport === 'desktop') await t.page.click('#btn-assay-toggle');
  else await t.page.click('#btn-s10-inspect');
  await t.waitFrames(2);
}

async function readAssaySnap(page) {
  return page.evaluate(() => {
    const st = __game.getState();
    const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
    const steps = cells
      .filter((c) => c.getAttribute('aria-selected') === 'true')
      .map((c) => {
        const idx = Number(c.getAttribute('data-logical-index'));
        const lbl = c.getAttribute('aria-label') || '';
        const m = lbl.match(/Step (\d+) of (\d+)/i);
        return { idx, step: m ? Number(m[1]) : 0, total: m ? Number(m[2]) : 0, lbl };
      })
      .sort((a, b) => a.step - b.step);
    const rows = Array.from(document.querySelectorAll('#assay-word-list [data-word]')).map((r) => ({
      word: r.getAttribute('data-word'),
      status: r.getAttribute('data-status'),
      current: r.getAttribute('aria-current') === 'true',
      text: r.textContent || '',
    }));
    return {
      rot: st.rotation,
      score: st.score,
      tab: st.assayTab,
      word: st.assaySelectedWord,
      path: st.assaySelectedPath,
      filterLetter: st.assayFilterLetter,
      filterCount: st.assayFilterCount,
      filterText: document.getElementById('nk08-filter-text')?.textContent || '',
      defBadge: document.getElementById('assay-def-badge')?.textContent || '',
      steps,
      rows,
      activeId: document.activeElement?.id || null,
      rivalSettlement: st.rivalSettlement,
    };
  });
}

async function activateCubeByLogical(page, logicalIdx, useKeyboard) {
  const sel = `#aria-grid-mount [role="gridcell"][data-logical-index="${logicalIdx}"]`;
  if (useKeyboard) {
    await page.focus(sel);
    await page.keyboard.press('Enter');
  } else {
    const box = await page.locator(sel).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
}

export const tests = [
  {
    name: 'W1-S4-05 assay-cube-filter: reciprocal E5/E11 PINE, SEA 15 vs 4 + Veins + Clear Filter + Lookup + Boone Rival + Holloway contested',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);
      const useKb = t.viewport === 'desktop';

      // 1. Desktop claims PINE via E5 [8,9,10,5], mobile claims PINE via E11 [8,9,10,11] (paired fixture!)
      const pineEnd = t.viewport === 'desktop' ? 5 : 11;
      const otherEnd = pineEnd === 5 ? 11 : 5;
      const pinePath = [8, 9, 10, pineEnd];

      await t.page.evaluate(({ faces, path }) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path, submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, { faces: TRIAL_FACES, path: pinePath });

      await openForensics(t);
      await t.page.click('#ftab-all');
      await t.waitFrames(1);

      // Verify >= 44px projected cube cells in Assay 4x4
      const minCubePx = await t.page.evaluate(() => __game.getLayoutMetrics().cubeSize);
      t.expect(minCubePx >= 44, `4x4 Assay cells reach >= 44px (${minCubePx.toFixed(1)}px)`);

      // Filter by ACTUAL endpoint (E5 desktop / E11 mobile) -> PINE present with exact recorded path
      await activateCubeByLogical(t.page, pineEnd, useKb);
      await t.waitFrames(2);
      if (await t.page.locator('#btn-assay-show-all').count()) {
        await t.page.click('#btn-assay-show-all');
        await t.waitFrames(1);
      }
      let snap = await readAssaySnap(t.page);
      t.equal(snap.filterLetter, 'E', 'Cube filter active on E');
      t.equal(snap.filterCount, snap.rows.length, 'Filter count matches exact All list count');
      t.expect(snap.filterText.includes(`(${snap.rows.length})`), `Filter chip shows (${snap.rows.length}) ("${snap.filterText}")`);
      t.expect(snap.rows.some((r) => r.word === 'PINE'), `Claimed PINE appears under actual endpoint E${pineEnd}`);
      await t.page.click('#assay-row-PINE');
      await t.waitFrames(1);
      snap = await readAssaySnap(t.page);
      t.equal(JSON.stringify(snap.path), JSON.stringify(pinePath), 'Claimed PINE keeps exact path');
      t.equal(JSON.stringify(snap.steps.map((s) => s.idx)), JSON.stringify(pinePath), 'ARIA steps match claimed PINE path');

      // Filter by OTHER endpoint -> claimed PINE MUST be excluded; unclaimed SEA uses exact filtered route!
      await activateCubeByLogical(t.page, otherEnd, useKb);
      await t.waitFrames(2);
      if (await t.page.locator('#btn-assay-show-all').count()) {
        await t.page.click('#btn-assay-show-all');
        await t.waitFrames(1);
      }
      snap = await readAssaySnap(t.page);
      t.equal(snap.filterCount, snap.rows.length, `E${otherEnd} filter count matches exact All list count`);
      t.expect(!snap.rows.some((r) => r.word === 'PINE'), `Claimed PINE excluded under unused twin E${otherEnd}`);
      await t.page.click('#assay-row-SEA');
      await t.waitFrames(1);
      snap = await readAssaySnap(t.page);
      const expectedSeaPath = otherEnd === 11 ? [15, 11, 14] : [4, 5, 1];
      const expectedSeaPts = otherEnd === 11 ? 1 : 2;
      t.equal(JSON.stringify(snap.path), JSON.stringify(expectedSeaPath), `Unclaimed SEA under E${otherEnd} uses ${JSON.stringify(expectedSeaPath)}`);
      t.equal(JSON.stringify(snap.steps.map((s) => s.idx)), JSON.stringify(expectedSeaPath), 'ARIA steps match filtered SEA path');
      t.expect(snap.defBadge.includes(`+${expectedSeaPts}`), `SEA def badge shows +${expectedSeaPts} ("${snap.defBadge}")`);

      // Rotate twice while filtered, open Lookup, close Lookup -> path, ARIA, value & count preserved!
      await t.page.evaluate(() => {
        __game.act('rotate', 1); __game.step(200); __game.step(200);
        __game.act('rotate', 1); __game.step(200); __game.step(200);
      });
      await t.waitFrames(1);
      await t.page.click('#btn-assay-wordcheck');
      await t.waitFrames(1);
      await t.page.click('#btn-s13-close');
      await t.waitFrames(2);
      snap = await readAssaySnap(t.page);
      t.equal(snap.rot, 2, 'Rotation preserved across Lookup return');
      t.equal(snap.word, 'SEA', 'Selected word SEA preserved across Lookup return');
      t.equal(JSON.stringify(snap.path), JSON.stringify(expectedSeaPath), 'Filtered SEA path preserved across Lookup return');
      t.equal(JSON.stringify(snap.steps.map((s) => s.idx)), JSON.stringify(expectedSeaPath), 'ARIA steps preserved across Lookup return');
      t.equal(snap.score, 9, 'Score strictly immutable at 9');

      // Filter by S15 -> SEA [15,11,14] (1 pt, excluded from Veins), then Clear Filter -> immediately resyncs to [4,5,1] (+2, 2x)!
      await activateCubeByLogical(t.page, 15, useKb);
      await t.waitFrames(2);
      await t.page.click('#ftab-veins');
      await t.waitFrames(1);
      snap = await readAssaySnap(t.page);
      t.expect(!snap.rows.some((r) => r.word === 'SEA'), 'Unclaimed SEA under S15 (1x) excluded from Veins tab');
      t.equal(snap.filterCount, snap.rows.length, 'Veins tab filter count equals visible Veins rows');

      await t.page.click('#ftab-all');
      if (await t.page.locator('#btn-assay-show-all').count()) {
        await t.page.click('#btn-assay-show-all');
        await t.waitFrames(1);
      }
      await t.page.click('#assay-row-SEA');
      await t.waitFrames(1);
      await t.shot(`w1-s4-05-sea-s15-${t.viewport}`, { wait: false });
      await t.page.click('#btn-nk08-clear');
      await t.waitFrames(2);
      snap = await readAssaySnap(t.page);
      t.equal(snap.filterLetter, null, 'Clear Filter clears cube filter');
      t.equal(snap.word, 'SEA', 'SEA remains selected after Clear Filter');
      t.equal(JSON.stringify(snap.path), JSON.stringify([4, 5, 1]), 'Clear Filter immediately re-resolves SEA to [4,5,1]');
      t.equal(JSON.stringify(snap.steps.map((s) => s.idx)), JSON.stringify([4, 5, 1]), 'ARIA immediately re-resolves to [4,5,1]');
      t.expect(snap.defBadge.includes('+2'), `Clear Filter updates def badge to +2 ("${snap.defBadge}")`);

      // 2. Boone Rival SEA ([4,5,1] Rival +2) filtered by S15 -> distinguishes exploratory (1) from actual Rival +2
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'rival', rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, TRIAL_FACES);
      await openForensics(t);
      await t.page.click('#ftab-all');
      await activateCubeByLogical(t.page, 15, useKb);
      await t.waitFrames(1);
      if (await t.page.locator('#btn-assay-show-all').count()) {
        await t.page.click('#btn-assay-show-all');
        await t.waitFrames(1);
      }
      await t.page.click('#assay-row-SEA');
      await t.waitFrames(2);
      snap = await readAssaySnap(t.page);
      const seaRivRow = snap.rows.find((r) => r.word === 'SEA');
      t.equal(JSON.stringify(snap.path), JSON.stringify([15, 11, 14]), 'Boone Rival SEA filtered by S15 highlights [15,11,14]');
      t.expect(seaRivRow && !seaRivRow.text.includes('2×') && seaRivRow.text.includes('(1)') && /Rival \+2\b/.test(seaRivRow.text), `Boone exploratory SEA row distinguishes (1) from Rival +2 ("${seaRivRow?.text}")`);
      t.expect(/Route \+1.*Rival \+2\b/.test(snap.defBadge), `Boone exploratory SEA def badge shows Route +1 · Rival +2 ("${snap.defBadge}")`);
      await t.shot(`w1-s4-05-boone-sea-s15-${t.viewport}`, { wait: false });

      // 3. Holloway contested PINE [8,9,10,11] (seed 42) -> excluded under E5, present under E11, Buried QUARTZ link clears incompatible filter
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'rival', rivalId: 'holloway', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, TRIAL_FACES);
      await openForensics(t);
      await t.page.click('#ftab-all');
      await activateCubeByLogical(t.page, 5, useKb);
      await t.waitFrames(1);
      if (await t.page.locator('#btn-assay-show-all').count()) {
        await t.page.click('#btn-assay-show-all');
        await t.waitFrames(1);
      }
      snap = await readAssaySnap(t.page);
      t.expect(!snap.rows.some((r) => r.word === 'PINE'), 'Contested PINE [8,9,10,11] excluded under E5');
      await activateCubeByLogical(t.page, 11, useKb);
      await t.waitFrames(1);
      snap = await readAssaySnap(t.page);
      t.expect(snap.rows.some((r) => r.word === 'PINE'), 'Contested PINE [8,9,10,11] present under E11');
      t.equal(snap.rivalSettlement.playerNetScore, 0, 'Contested PINE net stays 0');

      // 4. Classic 5x5 direct summary Near-Miss link clears incompatible filter & never implies veins
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 5, durationSec: 180, ruleset: 'classic', faces, veinIndices: [], seed: 11 });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, BIG_5X5);
      await t.page.evaluate(() => __game.act('tapAssayCube', 10));
      await t.waitFrames(1);
      // Return to S10 Summary to click #btn-assay-nearmiss
      await t.page.click('#btn-assay-toggle');
      await t.waitFrames(1);
      const nmWord = await t.page.getAttribute('#btn-assay-nearmiss', 'data-word');
      await t.page.click('#btn-assay-nearmiss');
      await t.waitFrames(2);
      snap = await readAssaySnap(t.page);
      t.equal(snap.filterLetter, null, 'Near-miss direct link clears incompatible cube filter');
      t.equal(snap.word, nmWord, `Near-miss direct link selects ${nmWord}`);
      t.equal(snap.activeId, `assay-row-${nmWord}`, 'Near-miss direct link focuses the visible row');
      t.equal(snap.score, 0, 'Review inspection adds 0 points');
    },
  },
];

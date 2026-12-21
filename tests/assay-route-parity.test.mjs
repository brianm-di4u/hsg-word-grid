// W2-B06 (W1-S2-09) Browser Regression:
// Rotated Assay inspection keeps ARIA gridcell labels, aria-selected indices, and drawn route
// in 1:1 parity for unclaimed PINE (ending at 11 at rot 2/3, 5 at rot 0/1) and claimed PINE
// (pinned to player's traced endpoint 5 across all 4 rotations and Specimen Case return).

const INTAKE_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W1-S2-09 assay-route-parity: unclaimed PINE tracks visual route (11 at half-turn) and claimed PINE stays pinned to 5 across all turns & Case return',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);

      const readAriaSteps = () => t.page.evaluate(() => {
        const st = __game.getState();
        const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
        const selected = cells
          .filter((c) => c.getAttribute('aria-selected') === 'true')
          .map((c) => {
            const idx = Number(c.getAttribute('data-logical-index'));
            const lbl = c.getAttribute('aria-label') || '';
            const m = lbl.match(/Step (\d+) of (\d+)/i);
            return { idx, step: m ? Number(m[1]) : 0, total: m ? Number(m[2]) : 0, lbl };
          })
          .sort((a, b) => a.step - b.step);
        return { rot: st.rotation, word: st.assaySelectedWord, path: st.assaySelectedPath, selected };
      });

      // 1. Unclaimed PINE: claim QUARTZ only, open All, rotate twice, select PINE -> ends at 11, then verify every turn & Case return
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, INTAKE_FACES);

      if (t.viewport === 'desktop') await t.page.click('#btn-assay-toggle');
      else await t.page.click('#btn-s10-inspect');
      await t.page.click('#ftab-all');
      await t.page.evaluate(() => {
        __game.act('rotate', 1); __game.step(200); __game.step(200);
        __game.act('rotate', 1); __game.step(200); __game.step(200);
      });
      await t.page.click('#assay-row-PINE');
      await t.waitFrames(2);

      const atRot2 = await readAriaSteps();
      t.equal(atRot2.rot, 2, 'Half-turn rotation is 2');
      t.equal(JSON.stringify(atRot2.path), JSON.stringify([8, 9, 10, 11]), 'Missed PINE path ends at 11 at rot 2');
      t.equal(JSON.stringify(atRot2.selected.map((s) => s.idx)), JSON.stringify([8, 9, 10, 11]), 'ARIA gridcell labels match [8,9,10,11] at rot 2');
      t.equal(JSON.stringify(atRot2.selected.map((s) => s.step)), JSON.stringify([1, 2, 3, 4]), 'ARIA steps are 1..4');
      await t.shot(`w1-s2-09-missed-rot2-${t.viewport}`, { wait: false });

      // Step through rot 3 -> 0 -> 1 -> 2 and assert parity at every turn
      for (const expectedRot of [3, 0, 1, 2]) {
        await t.page.evaluate(() => { __game.act('rotate', 1); __game.step(200); __game.step(200); });
        await t.waitFrames(1);
        const snap = await readAriaSteps();
        const expPath = expectedRot === 2 || expectedRot === 3 ? [8, 9, 10, 11] : [8, 9, 10, 5];
        t.equal(snap.rot, expectedRot, `Rotation updated to ${expectedRot}`);
        t.equal(JSON.stringify(snap.path), JSON.stringify(expPath), `Missed PINE path matches rot=${expectedRot}`);
        t.equal(JSON.stringify(snap.selected.map((s) => s.idx)), JSON.stringify(expPath), `ARIA matches drawn route at rot=${expectedRot}`);
      }

      // Open Specimen Case and return at rot=2 -> parity preserved
      await t.page.evaluate(() => { __game.act('openSpecimenCase', { trayId: 'geology' }); __game.act('closeSheet'); });
      await t.waitFrames(2);
      const afterCaseMissed = await readAriaSteps();
      t.equal(JSON.stringify(afterCaseMissed.path), JSON.stringify([8, 9, 10, 11]), 'Case return preserves rot=2 missed PINE path');
      t.equal(JSON.stringify(afterCaseMissed.selected.map((s) => s.idx)), JSON.stringify([8, 9, 10, 11]), 'Case return preserves ARIA step 4 on 11');

      // 2. Claimed PINE via [8,9,10,5] -> endpoint 5 stays pinned across every rotation and Case return
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [8, 9, 10, 5], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, INTAKE_FACES);

      if (t.viewport === 'desktop') await t.page.click('#btn-assay-toggle');
      else await t.page.click('#btn-s10-inspect');
      await t.page.click('#ftab-all');
      await t.page.click('#assay-row-PINE');
      await t.waitFrames(2);

      for (const expectedRot of [0, 1, 2, 3]) {
        const snap = await readAriaSteps();
        t.equal(snap.rot, expectedRot);
        t.equal(JSON.stringify(snap.path), JSON.stringify([8, 9, 10, 5]), `Claimed PINE keeps endpoint 5 at rot=${expectedRot}`);
        t.equal(JSON.stringify(snap.selected.map((s) => s.idx)), JSON.stringify([8, 9, 10, 5]), `ARIA keeps step 4 on claimed 5 at rot=${expectedRot}`);
        if (expectedRot < 3) {
          await t.page.evaluate(() => { __game.act('rotate', 1); __game.step(200); __game.step(200); });
          await t.waitFrames(1);
        }
      }

      await t.page.evaluate(() => { __game.act('openSpecimenCase', { trayId: 'forest' }); __game.act('closeSheet'); });
      await t.waitFrames(2);
      const afterCaseClaimed = await readAriaSteps();
      t.equal(JSON.stringify(afterCaseClaimed.path), JSON.stringify([8, 9, 10, 5]), 'Case return keeps claimed endpoint 5');
      t.equal(JSON.stringify(afterCaseClaimed.selected.map((s) => s.idx)), JSON.stringify([8, 9, 10, 5]), 'Case return keeps ARIA step 4 on claimed 5');
    },
  },
];

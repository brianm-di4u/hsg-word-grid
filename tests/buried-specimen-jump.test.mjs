// W2-B05 (W2-S5-02 + merged W5-S4-13, W6-S2-07) Browser Regression:
// Trace Buried Specimen resolves TONIC [3,7,10,9,12] on every visit across desktop & mobile,
// after browsing All -> QUARTZ, conflicting cube filter, and 90-deg tray rotation,
// while plain #btn-assay-toggle preserves prior context and paid aliases / contested cards
// never trigger false buried prompts or duplicate awards.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'X', 'X', 'X', 'S', 'V', 'K', 'J', 'W', 'X', 'V', 'K', 'J'];
const SINGLE_QUARTZ_FACES = ['Qu', 'A', 'R', 'T', 'X', 'X', 'Z', 'X', 'V', 'K', 'J', 'W', 'X', 'V', 'K', 'J'];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W2-S5-02 buried-specimen-jump: Trace Buried Specimen re-selects TONIC across All/filter/rotation while toggle stays reversible & exhausted cards stay honest',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });

      // 1. 34-point fixture with QUARTZ, PINE, NEAR claimed and TONIC buried on [3,7,10,9,12]
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('tracePath', { path: [10, 5, 1, 2], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, TRIAL_FACES);

      const initBtn = await t.page.evaluate(() => document.getElementById('btn-s10-inspect-label').textContent.trim());
      t.equal(initBtn, 'Trace Buried Specimen ✦', 'Summary shows named Trace Buried Specimen button');

      // Inspect -> switch to All -> select QUARTZ -> scroll down -> apply conflicting Qu filter -> rotate -> toggle to Summary
      await t.page.click('#btn-s10-inspect');
      await t.page.click('#ftab-all');
      await t.page.click('#assay-row-QUARTZ');
      await t.page.evaluate(() => {
        document.getElementById('assay-word-list').scrollTop = 360;
        __game.act('tapAssayCube', 0);
        __game.act('rotate', 1);
        __game.step(240);
      });
      await t.page.click('#btn-assay-toggle');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => __game.getState().screen), 'S10_ASSAY_BEAT1_2_SUMMARY', 'Returned to Summary');

      // Plain toggle preserves All + QUARTZ (on portrait mobile S10, S11 bar is collapsed so exercise toggleAssayView directly)
      if (t.viewport === 'desktop') await t.page.click('#btn-assay-toggle');
      else await t.page.evaluate(() => __game.act('toggleAssayView'));
      await t.waitFrames(2);
      const afterPlain = await t.page.evaluate(() => ({
        tab: __game.getState().assayTab,
        word: __game.getState().assaySelectedWord,
      }));
      t.equal(afterPlain.tab, 'all', 'Plain toggle preserves All tab');
      t.equal(afterPlain.word, 'QUARTZ', 'Plain toggle preserves QUARTZ selection');

      // Return to Summary via #btn-assay-toggle (visible in S11 on both desktop & mobile) and click Trace Buried Specimen again
      await t.page.click('#btn-assay-toggle');
      await t.waitFrames(2);
      await t.page.click('#btn-s10-inspect');
      await t.waitFrames(2);

      const afterBuried = await t.page.evaluate(() => {
        const st = __game.getState();
        const list = document.getElementById('assay-word-list');
        const row = document.getElementById('assay-row-TONIC');
        const lr = list.getBoundingClientRect();
        const rr = row?.getBoundingClientRect();
        const spoken = [3, 7, 10, 9, 12].map((lidx, i) => {
          const cell = document.querySelector(`#aria-grid-mount [role="gridcell"][data-logical-index="${lidx}"]`);
          const lbl = cell?.getAttribute('aria-label') || '';
          return new RegExp(`Step ${i + 1} of 5`, 'i').test(lbl);
        });
        return {
          screen: st.screen,
          tab: st.assayTab,
          word: st.assaySelectedWord,
          path: st.assaySelectedPath,
          filterLetter: st.assayFilterLetter,
          score: st.score,
          specimenCount: st.specimenCount,
          focusedId: document.activeElement?.id || null,
          rowCurrent: row?.getAttribute('aria-current'),
          rowVisible: Boolean(rr && rr.top >= lr.top - 1 && rr.bottom <= lr.bottom + 1),
          allSpoken: spoken.every(Boolean),
        };
      });
      t.equal(afterBuried.screen, 'S11_ASSAY_BEAT3_FORENSICS', 'Opens S11 Forensics');
      t.equal(afterBuried.tab, 'finds', 'Opens Finds tab');
      t.equal(afterBuried.word, 'TONIC', 'Selects buried TONIC');
      t.equal(JSON.stringify(afterBuried.path), JSON.stringify([3, 7, 10, 9, 12]), 'Illuminates TONIC path [3,7,10,9,12]');
      t.equal(afterBuried.filterLetter, null, 'Clears conflicting cube filter');
      t.equal(afterBuried.focusedId, 'assay-row-TONIC', 'Focus lands on TONIC row');
      t.equal(afterBuried.rowCurrent, 'true', 'TONIC row marked aria-current=true');
      t.equal(afterBuried.rowVisible, true, 'TONIC row is visible inside scroller');
      t.equal(afterBuried.allSpoken, true, 'All 5 rotated ARIA cells speak steps 1..5 of 5');
      t.equal(afterBuried.score, 34, 'Score remains 34');
      t.equal(afterBuried.specimenCount, 2, 'Specimen award count stays 2');
      await t.shot(`w2-s5-02-buried-${t.viewport}`);

      // 2. Exhausted paid alias (BATH claimed -> BATHS excluded) -> generic label, no buried prompt
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
        __game.act('typeWord', { word: 'BATH', submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, BATH_FACES);
      const bathLabel = await t.page.evaluate(() => document.getElementById('btn-s10-inspect-label').textContent.trim());
      t.expect(!/Buried/i.test(bathLabel), `Exhausted paid-alias tray uses generic review label ("${bathLabel}")`);

      // 3. Contested Specimen card (only QUARTZ on tray) -> excluded from buried prompt
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'mercer', ruleset: 'quartz', durationSec: 180, seed: 42 });
        __game.act('typeWord', { word: 'QUARTZ', submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 12; i++) __game.step(200);
      }, SINGLE_QUARTZ_FACES);
      const contestedLabel = await t.page.evaluate(() => document.getElementById('btn-s10-inspect-label').textContent.trim());
      t.expect(!/Buried/i.test(contestedLabel), `Contested-only specimen tray uses generic label ("${contestedLabel}")`);
    },
  },
];

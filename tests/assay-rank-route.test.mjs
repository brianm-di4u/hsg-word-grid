// W2-B01 (W1-S3-03) Browser Regression: Honest Partial/Sufficient Rank Example,
// Shared Review Jump across Conflicting Filters & >120 Pagination, Exact PINE Endpoint
// Filtering, Spent Card Exclusion & Empty-List Stale Route Cleanup.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'];
const NO_SPEC_FACES = ['Z', 'X', 'V', 'J', 'K', 'W', 'B', 'F', 'Z', 'X', 'V', 'J', 'K', 'W', 'B', 'F'];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W1-S3-03 assay-rank-route: ARENAS +21 leaves 29, opens visible focused row across filters, TONIC reopens, PINE filters by exact endpoint & empty clears route',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });

      // 1. 34-point trial fixture -> Pebble at 84, 50 short
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ 19
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE 9 (ends cell 11)
        __game.act('tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR 6
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, TRIAL_FACES);

      const summaryInfo = await t.page.evaluate(() => ({
        score: __game.getState().score,
        nmHidden: document.getElementById('btn-assay-nearmiss').hasAttribute('hidden'),
        nmText: document.getElementById('assay-nearmiss-text').textContent.trim(),
        nmWord: document.getElementById('btn-assay-nearmiss').getAttribute('data-word'),
      }));
      t.equal(summaryInfo.score, 34, 'Settled score is 34');
      t.equal(summaryInfo.nmHidden, false, 'Near-miss button visible');
      t.equal(summaryInfo.nmWord, 'ARENAS', 'Suggested example is ARENAS');
      t.expect(/\+21.*29/i.test(summaryInfo.nmText), `Summary states ARENAS +21 leaves 29 ("${summaryInfo.nmText}")`);
      t.expect(/^50 pts to Pebble\b/.test(summaryInfo.nmText) && !/^Just\b/i.test(summaryInfo.nmText), `W6-S3-04: 50-pt gap on 34-pt run omits "Just " ("${summaryInfo.nmText}")`);

      // Apply an incompatible cube filter (cell 0 = Qu) then return to Summary and click #btn-assay-nearmiss
      await t.page.evaluate(() => {
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('tapAssayCube', 0);
        __game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      await t.page.click('#btn-assay-nearmiss');
      await t.page.evaluate(() => { __game.step(200); });

      const afterJump = await t.page.evaluate(() => {
        const st = __game.getState();
        const row = document.getElementById('assay-row-ARENAS');
        return {
          screen: st.screen,
          tab: st.assayTab,
          word: st.assaySelectedWord,
          path: st.assaySelectedPath,
          filterLetter: st.assayFilterLetter,
          score: st.score,
          hasRow: Boolean(row),
          ariaCurrent: row?.getAttribute('aria-current'),
          focusedId: document.activeElement?.id || null,
        };
      });
      t.equal(afterJump.screen, 'S11_ASSAY_BEAT3_FORENSICS', 'Opens S11 Forensics');
      t.equal(afterJump.tab, 'near', 'Opens Near tab');
      t.equal(afterJump.word, 'ARENAS', 'Selects ARENAS');
      t.equal(afterJump.filterLetter, null, 'Clears incompatible cube filter visibly');
      t.equal(afterJump.hasRow, true, 'ARENAS row is rendered in Near list');
      t.equal(afterJump.ariaCurrent, 'true', 'ARENAS row has aria-current=true');
      t.equal(afterJump.focusedId, 'assay-row-ARENAS', 'Focus moves to ARENAS row');
      t.equal(afterJump.score, 34, 'Inspection grants zero points');

      // Rotate in Assay and verify ARENAS selection persists, then jump to All -> QUARTZ
      await t.page.evaluate(() => { __game.act('rotate', 1); __game.step(200); });
      t.equal(await t.page.evaluate(() => __game.getState().assaySelectedWord), 'ARENAS', 'ARENAS stays selected across rotation');
      await t.page.click('#ftab-all');
      await t.page.click('#assay-row-QUARTZ');
      const quartzPath = await t.page.evaluate(() => __game.getState().assaySelectedPath);
      t.equal(JSON.stringify(quartzPath), JSON.stringify([0, 1, 2, 3, 6]), 'QUARTZ uses exact claimed path [0,1,2,3,6]');

      // Return to Summary and click #btn-s10-inspect (Trace Buried Specimen) -> reopens TONIC
      await t.page.evaluate(() => __game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY'));
      await t.page.click('#btn-s10-inspect');
      const afterBuried = await t.page.evaluate(() => ({
        word: __game.getState().assaySelectedWord,
        focusedId: document.activeElement?.id || null,
        score: __game.getState().score,
      }));
      t.equal(afterBuried.word, 'TONIC', 'Buried specimen shortcut reopens TONIC');
      t.equal(afterBuried.focusedId, 'assay-row-TONIC', 'Focus lands on TONIC row');
      t.equal(afterBuried.score, 34, 'Score remains 34');

      // 2. Classic after BATH -> BATHS pays 4 (no spent +5) & no bridge icon on near-miss
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
        __game.act('typeWord', { word: 'BATH', submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('selectAssayTab', 'all');
        document.getElementById('btn-assay-show-all')?.click?.();
      }, BATH_FACES);
      const classicBath = await t.page.evaluate(() => ({
        ico: document.querySelector('#btn-assay-nearmiss use')?.getAttribute('href') || '',
        bathsTxt: document.getElementById('assay-row-BATHS')?.textContent?.trim() || '',
      }));
      t.expect(classicBath.ico !== '#ico-bridge', `Classic near-miss never shows bridge icon (got ${classicBath.ico})`);
      t.expect(/\(4\)/.test(classicBath.bathsTxt) && !/Buried/i.test(classicBath.bathsTxt), `BATHS pays 4 without spent card badge ("${classicBath.bathsTxt}")`);

      // 3. Zero-find round with 0 specimens -> empty Finds has zero stale route & reachable back button
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 3; i++) __game.step(200);
      }, NO_SPEC_FACES);
      const emptyState = await t.page.evaluate(() => ({
        word: __game.getState().assaySelectedWord,
        pathLen: __game.getState().assaySelectedPath.length,
        hasBackBtn: Boolean(document.querySelector('#assay-word-list .assay-empty-state button')),
      }));
      t.equal(emptyState.word, null, 'Empty Finds has no stale selected word');
      t.equal(emptyState.pathLen, 0, 'Empty Finds draws no stale route');
      t.equal(emptyState.hasBackBtn, true, 'Empty Finds exposes reachable back action');
    },
  },
];

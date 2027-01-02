// W7-B04 Browser Regression Suite:
// - W6-S2-02: AI Rival S11 Finds tab prioritizes player claimed, contested, and unearned buried Specimens ahead of rival-only words

const FACES_RIVAL = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await t.game('act', 'freezeFx', true);
  await t.game('act', 'setMotion', 'reduced');
}

export const tests = [
  {
    name: 'W6-S2-02: Rival S11 Finds tab lists player claimed, contested & buried Specimens ahead of rival-only words on desktop & mobile',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      // Tier 3 Vance (seed 1): QUARTZ contested (19), PINE claimed (9), ARE claimed (low score), TONIC buried Specimen, Vance claims >=15 exclusive words
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance',
          ruleset: 'quartz', durationSec: 180, seed: 1,
        });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (contested)
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });  // PINE (claimed)
        __game.act('tracePath', { path: [1, 2, 5], submit: true });       // ARE (claimed low-score)
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 8; i++) __game.step(250);
        __game.act('toggleAssayView');
        __game.act('selectAssayTab', 'finds');
      }, FACES_RIVAL);
      await t.waitFrames(3);

      const res = await t.page.evaluate(() => {
        const list = document.getElementById('assay-word-list');
        const rows = Array.from(list.querySelectorAll('.assay-word-row')).map((r) => ({
          word: r.getAttribute('data-word'),
          status: r.getAttribute('data-status'),
          buried: r.classList.contains('assay-word-row--specimen-buried'),
          text: (r.textContent || '').trim(),
          top: +r.getBoundingClientRect().top.toFixed(1),
        }));
        const st = __game.getState();
        return {
          screen: st.screen,
          tab: st.assayTab,
          rows,
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          listScrollTop: list.scrollTop,
        };
      });

      t.equal(res.screen, 'S11_ASSAY_BEAT3_FORENSICS', `${t.viewport}: on S11 Forensics`);
      t.equal(res.tab, 'finds', `${t.viewport}: on Finds tab`);
      t.equal(res.docOverflowX, false, `${t.viewport}: zero horizontal overflow`);

      const isPlayerGroup = (r) => r.status === 'claimed' || r.status === 'contested' || r.buried;
      const firstRivalOnlyIdx = res.rows.findIndex((r) => !isPlayerGroup(r));
      const playerRows = res.rows.filter(isPlayerGroup);
      const rivalOnlyRows = res.rows.filter((r) => !isPlayerGroup(r));

      t.expect(firstRivalOnlyIdx >= 4, `${t.viewport}: >=4 player/buried rows appear ahead of rival-only words (firstRivalOnlyIdx=${firstRivalOnlyIdx})`);
      t.expect(rivalOnlyRows.length >= 15, `${t.viewport}: >=15 rival-only words remain accessible below (got ${rivalOnlyRows.length})`);

      const partitionClean = res.rows.every((r, i) => (i < firstRivalOnlyIdx ? isPlayerGroup(r) : r.status === 'rival' && !r.buried));
      t.equal(partitionClean, true, `${t.viewport}: strict partition with all player claimed/contested/buried rows ahead of rival-only rows`);

      const pWords = playerRows.map((r) => r.word);
      t.expect(pWords.includes('QUARTZ'), `${t.viewport}: contested QUARTZ in top section`);
      t.expect(pWords.includes('PINE'), `${t.viewport}: claimed PINE in top section`);
      t.expect(pWords.includes('ARE'), `${t.viewport}: low-scoring claimed ARE ahead of rival-only rows`);
      t.expect(pWords.includes('TONIC'), `${t.viewport}: buried Specimen TONIC in top section`);

      // Verify rival-only rows are descending by Rival +N
      const rPts = rivalOnlyRows.map((r) => Number(r.text.match(/Rival \+(\d+)/)?.[1] ?? -1));
      const rivalDesc = rPts.every((v, i) => i === 0 || rPts[i - 1] >= v);
      t.equal(rivalDesc, true, `${t.viewport}: rival-only rows sorted descending by rivalPoints`);

      await t.shot(`w7-b04-rival-finds-${t.viewport}`);
    },
  },
];

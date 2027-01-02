// W2-B06 (W1-S4-04 + merged W1-S5-09, W6-S3-09) Browser Regression:
// 1. Spent Specimen aliases (PEAK->TRAIL on Classic & Quartz, BATH->BATHS) price remaining
//    opportunity without a second +5, display Card Banked (never Buried), and match replay score.
// 2. Rival Assay rows use actual settled rival points (Mercer seed 79: MOSS +9, POOL +4, sum 203;
//    Vance fixed: 28/9 vs 341 with contested QUARTZ showing ✦ Kept + 19 gross + ✕ 0; Boone fixed: 28 vs 167).

const PEAK_FACES = [...'TSNIAKPEOTAIERLB'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'];
const INTAKE_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const SINGLE_SPEC_FACES = ['Qu', 'A', 'R', 'T', 'X', 'E', 'Z', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X'];

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function openForensics(t) {
  if (t.viewport === 'desktop') await t.page.click('#btn-assay-toggle');
  else await t.page.click('#btn-s10-inspect');
  await t.waitFrames(2);
}

export const tests = [
  {
    name: 'W1-S4-04 spent-specimen-assay: PEAK->TRAIL, BATH->BATHS, Mercer 79 (203), Vance (28/9 vs 341), Boone (28 vs 167)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);

      // 1. Classic PEAK (7) -> missed TRAIL (4) Card Banked; replay claiming both -> 11
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces, veinIndices: [], seed: 18 });
        __game.act('tracePath', { path: [6, 7, 10, 5], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, PEAK_FACES);
      await openForensics(t);
      await t.page.click('#ftab-all');
      await t.page.click('#assay-row-TRAIL');
      await t.waitFrames(2);
      const trailInfo = await t.page.evaluate(() => ({
        row: document.getElementById('assay-row-TRAIL')?.textContent || '',
        badge: document.getElementById('assay-def-badge')?.textContent || '',
      }));
      t.expect(trailInfo.row.includes('(4)'), `Classic spent TRAIL shows (4), got "${trailInfo.row}"`);
      t.expect(/Card Banked/i.test(trailInfo.row), `Classic spent TRAIL shows Card Banked ("${trailInfo.row}")`);
      t.expect(!/Buried/i.test(trailInfo.row), 'Spent TRAIL never shows Buried');
      t.expect(/Card Banked.*\+4/i.test(trailInfo.badge), `Definition badge shows Card Banked +4 ("${trailInfo.badge}")`);
      await t.shot(`w1-s4-04-spent-trail-${t.viewport}`, { wait: false });

      // 2. Classic BATH (7) -> missed BATHS (4) Card Banked
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces, veinIndices: [], seed: 12 });
        __game.act('tracePath', { path: [0, 1, 2, 3], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, BATH_FACES);
      await openForensics(t);
      await t.page.click('#ftab-all');
      await t.page.click('#assay-row-BATHS');
      await t.waitFrames(2);
      const bathsRow = await t.page.textContent('#assay-row-BATHS');
      t.expect(bathsRow.includes('(4)'), `Spent BATHS shows (4), got "${bathsRow}"`);
      t.expect(/Card Banked/i.test(bathsRow), `Spent BATHS shows Card Banked ("${bathsRow}")`);

      // 3. Mercer 4x4 Quartz seed 79 at 180s (empty player): MOSS +9, POOL +4, sum of Rival rows === 203
      await t.page.evaluate(() => {
        __game.act('startRival', { rivalId: 'mercer', gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 79, skipVeil: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      });
      await openForensics(t);
      await t.page.click('#ftab-finds');
      await t.page.click('#assay-row-POOL');
      await t.waitFrames(2);
      const mercerSnap = await t.page.evaluate(() => {
        const st = __game.getState();
        const rows = Array.from(document.querySelectorAll('#assay-word-list [data-status="rival"]'));
        const sum = rows.reduce((acc, el) => {
          const m = (el.textContent || '').match(/Rival \+(\d+)/);
          return acc + (m ? Number(m[1]) : 0);
        }, 0);
        return {
          rGross: st.rivalSettlement.rivalGrossScore,
          rNet: st.rivalSettlement.rivalNetScore,
          count: rows.length,
          sum,
          moss: document.getElementById('assay-row-MOSS')?.textContent || '',
          pool: document.getElementById('assay-row-POOL')?.textContent || '',
          poolBadge: document.getElementById('assay-def-badge')?.textContent || '',
        };
      });
      t.equal(mercerSnap.rGross, 203, 'Mercer gross 203');
      t.equal(mercerSnap.rNet, 203, 'Mercer net 203');
      t.equal(mercerSnap.count, 34, 'Mercer 34 clear rival claims');
      t.expect(/Rival \+9\b/.test(mercerSnap.moss), `Mercer MOSS shows Rival +9 ("${mercerSnap.moss}")`);
      t.expect(/Rival \+4\b/.test(mercerSnap.pool), `Mercer POOL shows Rival +4 ("${mercerSnap.pool}")`);
      t.expect(/Rival \+4\b/.test(mercerSnap.poolBadge), `Mercer POOL definition badge shows Rival +4 ("${mercerSnap.poolBadge}")`);
      t.equal(mercerSnap.sum, 203, `Mercer Finds rival sum (${mercerSnap.sum}) === 203`);
      await t.shot(`w1-s4-04-mercer-moss-${t.viewport}`, { wait: false });

      // 4. Fixed Vance (seed 1): player QUARTZ + PINE -> 28 gross / 9 net vs 341, both cards kept, contested shows gross + ✕ 0
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'rival', rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 1 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, INTAKE_FACES);
      await openForensics(t);
      await t.page.click('#ftab-finds');
      await t.page.click('#assay-row-QUARTZ');
      await t.waitFrames(2);
      const vanceSnap = await t.page.evaluate(() => {
        const st = __game.getState();
        const rows = Array.from(document.querySelectorAll('#assay-word-list [data-status="rival"]'));
        const sum = rows.reduce((acc, el) => {
          const m = (el.textContent || '').match(/Rival \+(\d+)/);
          return acc + (m ? Number(m[1]) : 0);
        }, 0);
        return {
          pGross: st.rivalSettlement.playerGrossScore,
          pNet: st.rivalSettlement.playerNetScore,
          rNet: st.rivalSettlement.rivalNetScore,
          specs: [...st.unlockedSpecimens].sort(),
          qRow: document.getElementById('assay-row-QUARTZ')?.textContent || '',
          qBadge: document.getElementById('assay-def-badge')?.textContent || '',
          sum,
        };
      });
      t.equal(vanceSnap.pGross, 28, 'Vance player gross 28');
      t.equal(vanceSnap.pNet, 9, 'Vance player net 9');
      t.equal(vanceSnap.rNet, 341, 'Vance rival net 341');
      t.equal(JSON.stringify(vanceSnap.specs), JSON.stringify(['AR-GQ-01', 'AR-OF-01']), 'Both contested & clear Specimen cards kept');
      t.expect(/✦ Kept/.test(vanceSnap.qRow) && /19 gross/i.test(vanceSnap.qRow) && /✕ 0/.test(vanceSnap.qRow), `Contested QUARTZ row shows Kept + 19 gross + ✕ 0 ("${vanceSnap.qRow}")`);
      t.expect(/Contested\s+✕ 0.*19 gross/i.test(vanceSnap.qBadge), `Contested QUARTZ def badge shows Contested ✕ 0 (19 gross) ("${vanceSnap.qBadge}")`);
      t.equal(vanceSnap.sum, 341, `Vance clear rival rows sum (${vanceSnap.sum}) === 341`);
      await t.shot(`w1-s4-04-vance-contested-${t.viewport}`, { wait: false });

      // 5. Sole Specimen contested on single-Specimen tray -> no buried prompt; plus Boone 28 vs 167
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'rival', rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, SINGLE_SPEC_FACES);
      const soleContested = await t.page.evaluate(() => ({
        specs: __game.getState().unlockedSpecimens,
        cta: document.getElementById('btn-s10-inspect-label')?.textContent || '',
        tray: document.getElementById('specimen-reveal-tray')?.textContent || '',
      }));
      t.equal(JSON.stringify(soleContested.specs), JSON.stringify(['AR-GQ-01']), 'Contested sole Specimen AR-GQ-01 stays unlocked');
      t.expect(!/Buried/i.test(soleContested.cta), `Summary CTA does not advertise Buried ("${soleContested.cta}")`);
      t.expect(!/Buried/i.test(soleContested.tray), `Reveal tray does not advertise Buried ("${soleContested.tray}")`);

      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'rival', rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, INTAKE_FACES);
      await openForensics(t);
      await t.page.click('#ftab-finds');
      await t.waitFrames(2);
      const booneSnap = await t.page.evaluate(() => {
        const st = __game.getState();
        const rows = Array.from(document.querySelectorAll('#assay-word-list [data-status="rival"]'));
        const sum = rows.reduce((acc, el) => {
          const m = (el.textContent || '').match(/Rival \+(\d+)/);
          return acc + (m ? Number(m[1]) : 0);
        }, 0);
        return { pNet: st.rivalSettlement.playerNetScore, rNet: st.rivalSettlement.rivalNetScore, sum };
      });
      t.equal(booneSnap.pNet, 28, 'Boone player net 28');
      t.equal(booneSnap.rNet, 167, 'Boone rival net 167');
      t.equal(booneSnap.sum, 167, 'Boone clear rival rows sum === 167');
    },
  },
];

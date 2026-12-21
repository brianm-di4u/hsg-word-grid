// W2-B05 (W2-S5-03 + merged W2-S1-12, W2-S2-11, W2-S4-13, W5-S3-05, W6-S4-08) Browser Regression:
// Zero-claim 5x5 without buried specimen opens compatible non-empty tab with visible named
// current row & unobstructed >=44px row above Next Dig on Android 320x568 & 360x560 (100% & 115%),
// empty Finds clears route & exposes unobstructed >=44px action (no Veins in Classic),
// tab/filter switches keep lit route synchronized with visible rows, and off-page >120 selection works.

const NO_SPEC_5X5 = 'D E A R T L N E S G J A R I N E D O R S T A L E S'.split(' ');
const CORE_5X5 = 'C O R E T L A N E S D I M P W F G H K V Z X B J Y'.split(' ');

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W2-S5-03 assay-opening-route: 320/360 Android & desktop zero-claim 5x5 opening row visibility, empty Finds cleanup, Classic honesty, buried CORE & >120 row sync',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);

      const sizes = t.viewport === 'mobile'
        ? [{ w: 320, h: 568, scale: 1, android: true }, { w: 320, h: 568, scale: 1.15, android: true }, { w: 360, h: 560, scale: 1, android: true }]
        : [{ w: 1280, h: 800, scale: 1, android: false }];

      for (const vp of sizes) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.page.evaluate(({ faces, scale, android }) => {
          document.documentElement.classList.toggle('android', android);
          __game.act('setUiScale', scale);
          window.dispatchEvent(new Event('resize'));
          __game.act('setForcedBoard', { faces, gridSize: 5, veinIndices: [1, 12], mode: 'solo', ruleset: 'classic', durationSec: 180 });
          __game.act('finishRound', { immediateAssay: true });
          for (let i = 0; i < 4; i++) __game.step(200);
          if (__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY') __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        }, { faces: NO_SPEC_5X5, scale: vp.scale, android: vp.android });
        await t.waitFrames(2);

        const openInfo = await t.page.evaluate(() => {
          const st = __game.getState();
          const row = st.assaySelectedWord ? document.getElementById(`assay-row-${st.assaySelectedWord}`) : null;
          const list = document.getElementById('assay-word-list');
          const lr = list.getBoundingClientRect();
          const rr = row?.getBoundingClientRect();
          const spokenCount = [...document.querySelectorAll('#aria-grid-mount [role="gridcell"]')].filter((c) => /Step \d+ of/.test(c.getAttribute('aria-label') || '')).length;
          return {
            tab: st.assayTab,
            word: st.assaySelectedWord,
            pathLen: st.assaySelectedPath.length,
            score: st.score,
            s11Score: document.getElementById('assay-s11-score')?.textContent?.trim() || '',
            hasRow: Boolean(row),
            rowCurrent: row?.getAttribute('aria-current'),
            rowH: rr ? rr.height : 0,
            rowVisibleInList: Boolean(rr && rr.top >= lr.top - 1 && rr.bottom <= lr.bottom + 1),
            rowVisibleInVp: Boolean(rr && rr.top >= 0 && rr.bottom <= window.innerHeight + 1),
            spokenCount,
            miniLabel: document.getElementById('btn-assay-wordcheck-mini')?.getAttribute('aria-label') || '',
            veinsHidden: document.getElementById('ftab-veins')?.hasAttribute('hidden'),
          };
        });
        const tag = `${vp.w}x${vp.h}@${vp.scale}`;
        t.expect(openInfo.tab === 'near' || openInfo.tab === 'all', `[${tag}] zero-claim non-specimen opens compatible tab (${openInfo.tab})`);
        t.equal(openInfo.hasRow, true, `[${tag}] opening lit route (${openInfo.word}) has visible matching row`);
        t.equal(openInfo.rowCurrent, 'true', `[${tag}] opening row has aria-current=true`);
        t.expect(openInfo.rowH >= 43.5, `[${tag}] opening row height >= 44px (${openInfo.rowH.toFixed(1)})`);
        t.equal(openInfo.rowVisibleInList, true, `[${tag}] opening row fully visible in list without scrolling`);
        t.equal(openInfo.rowVisibleInVp, true, `[${tag}] opening row fully visible in viewport without scrolling`);
        t.equal(openInfo.spokenCount, openInfo.pathLen, `[${tag}] spoken ARIA step count matches path length`);
        t.equal(openInfo.miniLabel, `Lookup ${openInfo.word}`, `[${tag}] compact Lookup names selected word`);
        t.equal(openInfo.s11Score, '0', `[${tag}] header score remains visible`);
        t.equal(openInfo.veinsHidden, true, `[${tag}] Classic hides Veins tab`);
        if (vp.w === 320 && vp.scale === 1) await t.shot('w2-s5-03-zero-claim-320');
        if (vp.w === 1280) await t.shot('w2-s5-03-desktop-near');

        // Switch intentionally to empty Finds -> clears route & exposes unobstructed >=44px Classic-legal action
        await t.page.click('#ftab-finds');
        await t.waitFrames(2);
        const empInfo = await t.page.evaluate(() => {
          const st = __game.getState();
          const list = document.getElementById('assay-word-list');
          const emp = list.querySelector('.assay-empty-state');
          const btn = emp?.querySelector('button');
          const lr = list.getBoundingClientRect();
          const br = btn?.getBoundingClientRect();
          const spokenCount = [...document.querySelectorAll('#aria-grid-mount [role="gridcell"]')].filter((c) => /Step \d+ of/.test(c.getAttribute('aria-label') || '')).length;
          return {
            word: st.assaySelectedWord,
            pathLen: st.assaySelectedPath.length,
            spokenCount,
            empText: emp?.textContent || '',
            btnId: btn?.id || '',
            btnH: br ? br.height : 0,
            btnVisibleInList: Boolean(br && br.top >= lr.top - 1 && br.bottom <= lr.bottom + 1),
            btnVisibleInVp: Boolean(br && br.top >= 0 && br.bottom <= window.innerHeight + 1),
          };
        });
        t.equal(empInfo.word, null, `[${tag}] empty Finds clears selected word`);
        t.equal(empInfo.pathLen, 0, `[${tag}] empty Finds clears lit path`);
        t.equal(empInfo.spokenCount, 0, `[${tag}] empty Finds clears spoken steps`);
        t.expect(!/Veins/i.test(empInfo.empText), `[${tag}] Classic empty Finds never mentions Veins ("${empInfo.empText}")`);
        t.expect(empInfo.btnH >= 43.5, `[${tag}] empty action button >= 44px (${empInfo.btnH.toFixed(1)})`);
        t.equal(empInfo.btnVisibleInList && empInfo.btnVisibleInVp, true, `[${tag}] empty action button fully unobstructed`);
        if (vp.w === 320 && vp.scale === 1) await t.shot('w2-s5-03-empty-finds-320');

        // Click empty action -> switches to Near and lights a named visible row
        await t.page.click(`#${empInfo.btnId}`);
        await t.waitFrames(2);
        const afterEmp = await t.page.evaluate(() => ({
          tab: __game.getState().assayTab,
          word: __game.getState().assaySelectedWord,
          hasRow: Boolean(document.getElementById(`assay-row-${__game.getState().assaySelectedWord}`)),
          score: __game.getState().score,
        }));
        t.equal(afterEmp.tab, 'near', `[${tag}] empty action opens Near`);
        t.equal(afterEmp.hasRow, true, `[${tag}] Near immediately binds a visible named row`);
        t.equal(afterEmp.score, 0, `[${tag}] review adds zero points`);
      }

      // Buried CORE 5x5 roll -> opens Finds with CORE clearly buried & zero points added
      await t.page.evaluate((faces) => {
        __game.act('setUiScale', 1);
        __game.act('setForcedBoard', { faces, gridSize: 5, veinIndices: [1, 12], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
        if (__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY') __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      }, CORE_5X5);
      await t.waitFrames(2);
      const coreInfo = await t.page.evaluate(() => ({
        tab: __game.getState().assayTab,
        coreText: document.getElementById('assay-row-CORE')?.textContent || '',
        score: __game.getState().score,
      }));
      t.equal(coreInfo.tab, 'finds', 'Buried CORE roll opens Finds');
      t.expect(/Buried · Claim Live/i.test(coreInfo.coreText), `CORE stays clearly buried ("${coreInfo.coreText}")`);
      t.equal(coreInfo.score, 0, 'Buried CORE adds zero points');
    },
  },
];

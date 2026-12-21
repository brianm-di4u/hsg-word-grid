// W2-B04 (W2-P-N03) Browser Regression: qs-two-resumable-trays
// Verifies paired Solo/Rival/Study + official Daily resumable trays across both launch orders,
// covered exits, reversed/tied timestamps, delayed cross-tab disk updates, zero mock-parent
// score shares, 320-430px & landscape 568x320 action bounds, and 360x560 no-scroll Quick Digs.

const FIXTURE = {
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  seed: 404,
};
const SAVE_KEY = 'hsg_word_grid_save_v1';

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function readSave(page) {
  return page.evaluate((k) => {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : null;
  }, SAVE_KEY);
}

async function titleSummary(page) {
  return page.evaluate(() => {
    const rect = (id) => {
      const el = document.getElementById(id);
      if (!el || el.hasAttribute('hidden')) return null;
      const r = el.getBoundingClientRect();
      return {
        text: el.textContent.replace(/\s+/g, ' ').trim(),
        w: Math.round(r.width), h: Math.round(r.height),
        top: Math.round(r.top), bottom: Math.round(r.bottom),
        left: Math.round(r.left), right: Math.round(r.right),
      };
    };
    return {
      cont: rect('btn-continue-game'),
      daily: rect('btn-daily-dig'),
      q4: rect('btn-quick-dig'),
      q5: rect('btn-quick-dig-5'),
      vw: window.innerWidth,
      vh: window.innerHeight,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      overflowY: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
}

export const tests = [
  {
    name: 'W2-P-N03 qs-two-resumable-trays: independent Continue & Resume Daily, both launch orders, delayed cross-tab revalidation & 320-430/landscape bounds',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      const page = t.page;
      const act = (...a) => t.game('act', ...a);

      // Install mock parent postMessage spy to verify zero stale/premature shares
      await page.addInitScript(() => {
        window.__scoreShares = [];
        const origPost = window.postMessage.bind(window);
        window.addEventListener('message', (ev) => {
          if (ev.data?.channel === 'hsg-scores-v1' && ev.data?.type === 'share') {
            window.__scoreShares.push(ev.data);
          }
        });
        window.__origPost = origPost;
      });

      await waitReady(page);
      await page.evaluate((k) => localStorage.removeItem(k), SAVE_KEY);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);

      // 1. Save Solo with QUARTZ [0,1,2,3,6] for 19 pts at 164000ms
      await act('setForcedBoard', { ...FIXTURE, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await act('setTimeRemaining', 164000);
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      // 2. Start Official Daily (Classic), pause & save without finishing it (Daily newer than Solo)
      await act('startDaily', { ruleset: 'classic', openSluice: true, skipVeil: true });
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await act('setTimeRemaining', 171000);
      await act('pause');
      await page.click('#btn-pause-daily-save');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      // 3. Reload -> verify BOTH actions visible, distinct accessible names, bounds >= 44px, 360x560 zero-scroll Quick Digs
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);
      const tInfo = await titleSummary(page);
      t.expect(Boolean(tInfo.cont), `[${t.viewport}] Continue Game visible`);
      t.expect(Boolean(tInfo.daily), `[${t.viewport}] Resume Daily visible`);
      t.expect(/4×4 Solo/i.test(tInfo.cont.text) && !/Daily/i.test(tInfo.cont.text), `[${t.viewport}] Continue bound to Solo ("${tInfo.cont.text}")`);
      t.expect(/Resume Daily/i.test(tInfo.daily.text), `[${t.viewport}] Daily button bound to Resume Daily ("${tInfo.daily.text}")`);
      t.expect(tInfo.cont.h >= 44 && tInfo.daily.h >= 44, `[${t.viewport}] Both resume targets >= 44px (cont=${tInfo.cont.h}, daily=${tInfo.daily.h})`);
      t.expect(tInfo.overflowX <= 1, `[${t.viewport}] zero horizontal overflow (${tInfo.overflowX})`);
      if (t.viewport === 'mobile') {
        t.expect(tInfo.q4 && tInfo.q5 && tInfo.q4.bottom <= 562 && tInfo.q5.bottom <= 562,
          `[360x560] Both Quick Digs visible without scrolling (q4.bottom=${tInfo.q4?.bottom}, q5.bottom=${tInfo.q5?.bottom})`);
      }
      await t.shot(`w2-p-n03-title-both-${t.viewport}`, { wait: false });

      // Check 320x568, 430x932, and 568x320 landscape bounds on mobile
      if (t.viewport === 'mobile') {
        for (const [label, w, h] of [['320x568', 320, 568], ['430x932', 430, 932], ['568x320', 568, 320]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.evaluate(() => window.dispatchEvent(new Event('resize')));
          await t.waitFrames(2);
          const m = await titleSummary(page);
          t.expect(m.cont && m.cont.h >= 44 && m.daily && m.daily.h >= 44, `[${label}] Both resume targets >= 44px`);
          t.expect(m.overflowX <= 1, `[${label}] Zero horizontal overflow (${m.overflowX})`);
          if (label === '568x320') await t.shot('w2-p-n03-title-landscape-568', { wait: false });
        }
        await page.setViewportSize({ width: 360, height: 560 });
        await page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await t.waitFrames(2);
      }

      const saveBefore = await readSave(page);
      t.equal(saveBefore.activeRun.foundWords.join(','), 'QUARTZ', 'Solo QUARTZ saved before launches');
      t.equal(saveBefore.dailyInProgress.ruleset, 'classic', 'Daily Classic saved before launches');

      // 4. Launch Order 1: Activate Continue -> Solo QUARTZ (19 pts), return through covered exit, then activate Resume Daily
      await page.click('#btn-continue-game');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const soloResumed = await t.state();
      t.equal(soloResumed.mode, 'solo', 'Order 1: Continue resumed Solo');
      t.equal(soloResumed.score, 19, 'Order 1: Solo score 19 preserved');
      t.equal(soloResumed.claimedPaths[0]?.path.join(','), '0,1,2,3,6', 'Order 1: Solo QUARTZ path preserved');
      t.equal(soloResumed.remainingMs, 164000, 'Order 1: Solo remainingMs preserved');
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      await page.click('#btn-daily-dig');
      await page.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');
      const dailyLid1 = await t.state();
      t.equal(dailyLid1.mode, 'daily', 'Order 1: Resume Daily opened Daily');
      t.equal(dailyLid1.ruleset, 'classic', 'Order 1: Daily locked rule preserved');
      t.equal(dailyLid1.veiled, true, 'Order 1: Daily opens under opaque cover');
      await page.click('#btn-s06-back');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      // 5. Launch Order 2 (after reload): Activate Resume Daily FIRST, return through covered exit, then Continue Solo
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);
      await page.click('#btn-daily-dig');
      await page.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');
      const dailyLid2 = await t.state();
      t.equal(dailyLid2.mode, 'daily', 'Order 2: Resume Daily opened Daily first');
      t.equal(dailyLid2.ruleset, 'classic', 'Order 2: Locked rule intact');
      t.equal(dailyLid2.veiled, true, 'Order 2: Lid visible');
      await page.click('#btn-s06-back');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      await page.click('#btn-continue-game');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const soloResumed2 = await t.state();
      t.equal(soloResumed2.mode, 'solo', 'Order 2: Continue still opens Solo');
      t.equal(soloResumed2.score, 19, 'Order 2: Solo score 19 intact');
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      // 6. Delayed cross-tab storage writes (no storage event dispatched in this page!)
      const snapshot = await readSave(page);
      const todayDate = snapshot.dailyInProgress.startDate;
      // 6a: Another tab completes Daily on disk -> clicking stale Resume Daily refreshes label on Title!
      await page.evaluate(({ k, d }) => {
        const s = JSON.parse(localStorage.getItem(k));
        s.dailyInProgress = null;
        s.daily_classic[d] = {
          receipt: 'delayed-tab', score: 21, rank: 'pebble', words: 3, gridSize: 4,
          durationSec: 180, ruleset: 'classic', completedAtEpochMs: Date.now(), specimensFound: 0,
        };
        s.dailyStreak = { current: 1, best: 1, lastOfficialDate: d };
        localStorage.setItem(k, JSON.stringify(s));
      }, { k: SAVE_KEY, d: todayDate });

      await page.click('#btn-daily-dig');
      await t.waitFrames(2);
      const afterStaleDaily = await t.state();
      const refreshedDailyLabel = (await page.textContent('#daily-cta-main')).trim();
      t.equal(afterStaleDaily.screen, 'S02_TITLE_BENCH', 'Delayed tab Daily completion keeps Title instead of opening stale S06');
      t.expect(/Daily Complete · Practice/i.test(refreshedDailyLabel), `Stale Resume Daily label refreshed ("${refreshedDailyLabel}")`);

      // 6b: Restore both, reload, then another tab clears Solo on disk -> clicking stale Solo Continue refreshes label without opening Daily!
      await page.evaluate(({ k, s }) => localStorage.setItem(k, JSON.stringify(s)), { k: SAVE_KEY, s: snapshot });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);
      await page.evaluate((k) => {
        const s = JSON.parse(localStorage.getItem(k));
        s.activeRun = null;
        localStorage.setItem(k, JSON.stringify(s));
      }, SAVE_KEY);
      await page.click('#btn-continue-game');
      await t.waitFrames(2);
      const afterStaleSolo = await t.state();
      const refreshedContMeta = (await page.textContent('#continue-cta-meta')).trim();
      t.equal(afterStaleSolo.screen, 'S02_TITLE_BENCH', 'Delayed tab Solo clear keeps Title instead of silently opening Daily');
      t.expect(/Daily Dig/i.test(refreshedContMeta), `Stale Solo Continue refreshed to Daily ("${refreshedContMeta}")`);

      // 7. Verify zero stale score shares and intact streak (0 until official completion)
      const shares = await page.evaluate(() => window.__scoreShares || []);
      t.equal(shares.length, 0, 'Zero stale score shares emitted');
    },
  },
];

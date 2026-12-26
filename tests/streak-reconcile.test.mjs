// W3-B08 (W6-P-N02) Live Chromium verification for Daily Streak reconciliation (qs6p-streak-date-order).
// Exercises cold reload of serialized v1 histories, delayed-middle completion, real gap + historical best,
// Field Record display, Assay result streak banner, and Practice non-credit on built index.html (?quality=25d&art=0).

const SAVE_KEY = 'hsg_word_grid_save_v1';

async function waitBoot(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 15000 });
}

export const tests = [
  {
    name: 'W6-P-N02 (qs6p-streak-date-order): cold reload, Field Record & Assay result streaks reconcile across Quartz/Classic buckets',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      // Pin browser Date to local 2026-12-14 noon on subsequent reloads so live Daily Dig targets 2026-12-14 cleanly
      await page.addInitScript(() => {
        const FIXED_MS = new Date(2026, 11, 14, 12, 0, 0, 0).getTime();
        const RealDate = Date;
        class MockDate extends RealDate {
          constructor(...args) {
            if (args.length === 0) super(FIXED_MS);
            else super(...args);
          }
          static now() { return FIXED_MS; }
        }
        window.Date = MockDate;
      });
      await waitBoot(page);

      // 1. Seed a serialized v1 history with all 3 adjacent dates (12 Quartz, 13 Classic, 14 Quartz)
      //    but a STALE pre-fix cached streak { current: 1, best: 2, lastOfficialDate: '2026-12-14' } -> cold reload!
      await page.evaluate((k) => {
        const save = {
          schemaVersion: 1,
          daily_official: {
            '2026-12-12': { receipt: 'r12', score: 22, rank: 'pebble', words: 5, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1797100000000, specimensFound: 0 },
            '2026-12-14': { receipt: 'r14', score: 31, rank: 'pebble', words: 7, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1797272800000, specimensFound: 0 },
          },
          daily_classic: {
            '2026-12-13': { receipt: 'r13', score: 18, rank: 'pebble', words: 4, gridSize: 4, durationSec: 180, ruleset: 'classic', completedAtEpochMs: 1797186400000, specimensFound: 0 },
          },
          dailyStreak: { current: 1, best: 2, lastOfficialDate: '2026-12-14' },
          onboarding: { roundsCompleted: 3 },
        };
        localStorage.setItem(k, JSON.stringify(save));
      }, SAVE_KEY);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);

      // Open Specimen Case -> Field Record and assert reconciled 3 (Best 3)
      await page.click('#btn-nav-specimens');
      await page.waitForSelector('#btn-field-record-toggle', { state: 'visible', timeout: 5000 });
      await page.click('#btn-field-record-toggle');
      const fieldText3 = await page.locator('#field-record-panel').textContent();
      t.equal(fieldText3.includes('3 (Best 3)'), true, `[${t.viewport}] Cold reload Field Record shows reconciled 3 (Best 3), got: ${fieldText3}`);
      await t.shot(`w3-b08-streak-field-record-${t.viewport}`, { wait: false });

      // 2. Real gap (missing 13th) with historical best 7 -> cold reload must show 1 (Best 7)
      await page.evaluate((k) => {
        const save = {
          schemaVersion: 1,
          daily_official: {
            '2026-12-12': { receipt: 'r12', score: 22, rank: 'pebble', words: 5, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1797100000000, specimensFound: 0 },
            '2026-12-14': { receipt: 'r14', score: 31, rank: 'pebble', words: 7, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1797272800000, specimensFound: 0 },
          },
          daily_classic: {},
          dailyStreak: { current: 3, best: 7, lastOfficialDate: '2026-12-14' },
          onboarding: { roundsCompleted: 2 },
        };
        localStorage.setItem(k, JSON.stringify(save));
      }, SAVE_KEY);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      await page.click('#btn-nav-specimens');
      await page.waitForSelector('#btn-field-record-toggle', { state: 'visible', timeout: 5000 });
      await page.click('#btn-field-record-toggle');
      const fieldTextGap = await page.locator('#field-record-panel').textContent();
      t.equal(fieldTextGap.includes('1 (Best 7)'), true, `[${t.viewport}] Real gap shows 1 (Best 7), got: ${fieldTextGap}`);

      // 3. Seed Dec 12 Quartz + Dec 13 Classic (cached stale 1/1), then complete Dec 14 live -> Assay shows Streak: 3 days
      await page.evaluate((k) => {
        const save = {
          schemaVersion: 1,
          daily_official: {
            '2026-12-12': { receipt: 'r12', score: 22, rank: 'pebble', words: 5, gridSize: 4, durationSec: 180, ruleset: 'quartz', completedAtEpochMs: 1797100000000, specimensFound: 0 },
          },
          daily_classic: {
            '2026-12-13': { receipt: 'r13', score: 18, rank: 'pebble', words: 4, gridSize: 4, durationSec: 180, ruleset: 'classic', completedAtEpochMs: 1797186400000, specimensFound: 0 },
          },
          dailyStreak: { current: 1, best: 1, lastOfficialDate: '2026-12-13' },
          onboarding: { roundsCompleted: 2 },
        };
        localStorage.setItem(k, JSON.stringify(save));
      }, SAVE_KEY);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      await page.evaluate(() => window.__game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true }));
      await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 8000 });
      await page.evaluate(() => window.__game.act('finishRound', { immediateAssay: true, skipAutoCommit: true }));
      await page.waitForFunction(() => {
        const sc = window.__game.getState().screen;
        return sc === 'S10_ASSAY_BEAT1_2_SUMMARY' || sc === 'S11_ASSAY_BEAT3_FORENSICS';
      }, null, { timeout: 8000 });

      const afterOfficial = await page.evaluate((k) => {
        const saved = JSON.parse(localStorage.getItem(k) || '{}');
        const note = document.getElementById('assay-best-note')?.textContent || '';
        return { streak: saved.dailyStreak, note };
      }, SAVE_KEY);
      t.equal(afterOfficial.streak?.current, 3, `[${t.viewport}] Live completion of Dec 14 reconciles streak.current === 3`);
      t.equal(afterOfficial.streak?.best, 3, `[${t.viewport}] Live completion of Dec 14 reconciles streak.best === 3`);
      t.equal(afterOfficial.streak?.lastOfficialDate, '2026-12-14', `[${t.viewport}] lastOfficialDate === 2026-12-14`);
      t.equal(afterOfficial.note.includes('Streak: 3 days'), true, `[${t.viewport}] Assay result note shows Streak: 3 days, got: ${afterOfficial.note}`);
      await t.shot(`w3-b08-streak-assay-result-${t.viewport}`, { wait: false });

      // 4. Same-day Practice replay must NOT alter streak or add duplicate classic entry for Dec 14
      await page.evaluate(() => window.__game.act('startDaily', { ruleset: 'classic', openSluice: true, skipVeil: true }));
      await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 8000 });
      await page.evaluate(() => window.__game.act('finishRound', { immediateAssay: true, skipAutoCommit: true }));
      await page.waitForFunction(() => {
        const sc = window.__game.getState().screen;
        return sc === 'S10_ASSAY_BEAT1_2_SUMMARY' || sc === 'S11_ASSAY_BEAT3_FORENSICS';
      }, null, { timeout: 8000 });

      const afterPractice = await page.evaluate((k) => {
        const saved = JSON.parse(localStorage.getItem(k) || '{}');
        return { streak: saved.dailyStreak, classicHas14: Boolean(saved.daily_classic?.['2026-12-14']) };
      }, SAVE_KEY);
      t.equal(afterPractice.streak?.current, 3, `[${t.viewport}] Practice replay keeps streak === 3`);
      t.equal(afterPractice.classicHas14, false, `[${t.viewport}] Practice replay does not add duplicate official entry for Dec 14`);
    },
  },
];

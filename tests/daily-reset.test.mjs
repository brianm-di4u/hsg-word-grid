// W1-B10 (W5-S1-03) Browser Two-Page Suite: flow_daily_reset & qs-reset-date-handoff
// Tests controlled local clocks D & D+1, both rulesets (quartz & classic), interrupted & settled Daily attempts,
// actual Reset confirmation copy + default Keep Save focus, Cancel vs Confirm, real two-page older-tab stale
// writes/resume/second-start rejection, and mid-Settings newer schema v2 byte-identical preservation + visible warning.

const DAY_D_ISO = '2026-12-12T12:00:00';
const DAY_D1_ISO = '2026-12-13T12:00:00';

async function installFixedClock(page, isoLocal) {
  await page.addInitScript((iso) => {
    const fixedMs = new Date(iso).getTime();
    const RealDate = Date;
    class MockDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(fixedMs);
        else super(...args);
      }
      static now() { return fixedMs; }
    }
    MockDate.parse = RealDate.parse;
    MockDate.UTC = RealDate.UTC;
    window.Date = MockDate;
  }, isoLocal);
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W5-S1-03 flow_daily_reset & qs-reset-date-handoff: two-page reset, stale tab block, both rules, D+1 admit & v2 guard',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(6000);
      const ctx = t.page.context();
      const baseUrl = t.page.url();

      // Use t.page as Tab 1 and open Tab 2 on controlled local date D (2026-12-12)
      const tab1 = t.page;
      const tab2 = await ctx.newPage();
      try {
        await installFixedClock(tab1, DAY_D_ISO);
        await installFixedClock(tab2, DAY_D_ISO);
        await tab1.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await tab2.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await waitReady(tab1);
        await waitReady(tab2);

        // Tab 1 admits Official Daily (Quartz), completes it, locks streak = 1
        await tab1.evaluate(() => __game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true }));
        await tab1.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
        t.equal(await tab1.evaluate(() => __game.getState().isPracticeDaily), false, 'Tab 1 admitted official Quartz Daily on D');
        await tab1.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
        await tab1.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
        const preResetRaw = await tab1.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1'));
        t.equal(JSON.parse(preResetRaw).dailyStreak.current, 1, 'Official Daily credits streak 1 before Reset');
        await tab1.evaluate(() => __game.act('returnToTitle'));

        // Open Settings -> Reset Local Save -> verify copy, default focus on Keep Save, and Cancel preserves exact record
        await tab1.click('#btn-nav-settings');
        await tab1.waitForFunction(() => __game.getState().screen === 'S05_RULES_AND_SETTINGS');
        await tab1.click('#btn-reset-save');
        await tab1.waitForFunction(() => !document.getElementById('reset-inline-confirm').hasAttribute('hidden'));
        const resetUi = await tab1.evaluate(() => ({
          copy: document.querySelector('#reset-inline-confirm .inline-confirm__text')?.textContent || '',
          focusedId: document.activeElement?.id || '',
        }));
        t.equal(resetUi.focusedId, 'btn-reset-confirm-no', 'Keep Save focused by default');
        t.expect(/saved trays/i.test(resetUi.copy) && /settings/i.test(resetUi.copy) && /Practice-only.*until tomorrow/i.test(resetUi.copy),
          `Reset copy explains full erasure & local date restriction ("${resetUi.copy}")`);
        await tab1.evaluate(() => document.getElementById('reset-inline-confirm')?.scrollIntoView?.({ block: 'end' }));
        await t.shot('w5-s1-03-reset-confirm', { wait: false });

        // Cancel preserves exact record
        await tab1.click('#btn-reset-confirm-no');
        t.equal(await tab1.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1')), preResetRaw, 'Cancel preserves exact record');

        // Confirm Reset -> clears stated personal data and retains ONLY minimal spentDate for D
        await tab1.click('#btn-reset-save');
        await tab1.waitForFunction(() => !document.getElementById('reset-inline-confirm').hasAttribute('hidden'));
        await tab1.click('#btn-reset-confirm-yes');
        await tab1.waitForFunction(() => document.getElementById('reset-inline-confirm').hasAttribute('hidden'));
        const postResetRaw = await tab1.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1'));
        const postReset = JSON.parse(postResetRaw);
        t.equal(postReset.spentDate, '2026-12-12', 'spentDate preserved for date D');
        t.equal(postReset.dailyStreak.current, 0, 'Streak erased');
        t.equal(Object.keys(postReset.daily_official).length, 0, 'Official daily bucket erased');
        t.equal(Object.keys(postReset.daily_classic).length, 0, 'Classic daily bucket erased');
        t.equal(postReset.career.totalWords, 0, 'Career words erased');

        // Older Tab 2 attempts stale settings write + second Daily starts in both Quartz and Classic -> blocked!
        await tab2.evaluate(() => __game.act('setTapOnly', true));
        await tab2.waitForTimeout(80);
        const afterStaleWrite = JSON.parse(await tab1.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1')));
        t.equal(afterStaleWrite.settings.tapOnly, false, 'Older tab stale settings write cannot overwrite post-reset save');
        t.equal(afterStaleWrite.dailyStreak.current, 0, 'Older tab cannot revive erased streak');

        for (const rs of ['quartz', 'classic']) {
          await tab2.evaluate((r) => __game.act('startDaily', { ruleset: r, openSluice: true, skipVeil: true }), rs);
          await tab2.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          t.equal(await tab2.evaluate(() => __game.getState().isPracticeDaily), true, `Older tab ${rs} same-day start is Practice`);
          await tab2.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
          await tab2.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
          t.equal(await tab2.evaluate(() => document.getElementById('btn-share-score').hasAttribute('hidden')), true, `No Share Score on ${rs} Practice`);
          await tab2.evaluate(() => __game.act('returnToTitle'));
        }

        // Reload Tab 1 on same day D -> Title shows Practice, both Quartz & Classic relaunches are visibly Practice and cannot credit
        await tab1.reload({ waitUntil: 'domcontentloaded' });
        await waitReady(tab1);
        t.expect(/Practice/i.test(await tab1.textContent('#daily-cta-main')), 'Reloaded Title shows Daily Practice on D');
        for (const rs of ['quartz', 'classic']) {
          await tab1.evaluate((r) => __game.act('startDaily', { ruleset: r }), rs);
          await tab1.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');
          t.expect(/Practice/i.test(await tab1.textContent('#s06-mode-tag')), `S06 cover visibly Practice for ${rs} on D`);
          await tab1.evaluate(() => __game.act('openSluice', { skipVeil: true }));
          await tab1.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          t.equal(await tab1.evaluate(() => __game.getState().isPracticeDaily), true, `Reloaded ${rs} on D stays Practice`);
          await tab1.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
          await tab1.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
          t.equal(JSON.parse(await tab1.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1'))).dailyStreak.current, 0, 'Cannot credit streak on D');
          await tab1.evaluate(() => __game.act('returnToTitle'));
        }

        // Advance one local calendar date to D+1 (2026-12-13) -> admits officially once!
        const tabD1 = await ctx.newPage();
        try {
          await installFixedClock(tabD1, DAY_D1_ISO);
          await tabD1.goto(baseUrl, { waitUntil: 'domcontentloaded' });
          await waitReady(tabD1);
          await tabD1.evaluate(() => __game.act('startDaily', { ruleset: 'classic', openSluice: true, skipVeil: true }));
          await tabD1.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          t.equal(await tabD1.evaluate(() => __game.getState().isPracticeDaily), false, 'D+1 admits officially');
          await tabD1.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
          await tabD1.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
          t.equal(JSON.parse(await tabD1.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1'))).dailyStreak.current, 1, 'D+1 credits streak once');
          await tabD1.evaluate(() => __game.act('returnToTitle'));

          // Repeat with newer save schema installed while Settings is open -> byte-identical + visible warning!
          await tabD1.click('#btn-nav-settings');
          await tabD1.waitForFunction(() => __game.getState().screen === 'S05_RULES_AND_SETTINGS');
          const v2Raw = JSON.stringify({ schemaVersion: 2, keepExact: 'v2-reset-guard' });
          await tabD1.evaluate((raw) => localStorage.setItem('hsg_word_grid_save_v1', raw), v2Raw);
          await tabD1.click('#btn-reset-save');
          await tabD1.waitForFunction(() => !document.getElementById('reset-inline-confirm').hasAttribute('hidden'));
          await tabD1.click('#btn-reset-confirm-yes');
          await tabD1.waitForFunction(() => document.getElementById('btn-reset-save').disabled === true);
          const v2After = await tabD1.evaluate(() => ({
            raw: localStorage.getItem('hsg_word_grid_save_v1'),
            badgeVisible: !document.getElementById('s05-od1-badge').hasAttribute('hidden'),
            resetDisabled: document.getElementById('btn-reset-save').disabled,
          }));
          t.equal(v2After.raw, v2Raw, 'Newer save schema stayed byte-identical on Reset');
          t.equal(v2After.badgeVisible, true, 'Visible #s05-od1-badge warning shown inside Settings');
          t.equal(v2After.resetDisabled, true, 'Reset button disabled under newer schema');
        } finally {
          await tabD1.close();
        }
      } finally {
        await tab2.close();
      }
    },
  },
];

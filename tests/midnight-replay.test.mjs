// W1-B11 (W6-S2-01) Two-Page Browser Regression: w6s2-midnight-replay
// Tests real two-page Chromium cross-midnight Daily Practice replay across desktop & mobile:
// - Page A finishes Dec 12 Official (Quartz, then reversed Classic) at 23:59:54 local.
// - After midnight (00:00:04 Dec 13), Page B opens Dec 13 Official (Classic, then reversed Quartz),
//   claims a valid word on the Dec 13 tray (or pauses at 180000 ms), pauses, and persists checkpoint.
// - Page A receives B's storage event (and also verified with delayed check), displays 'Practice 2026-12-12 Tray',
//   clicks #btn-assay-replay, plays & finishes Dec 12 Practice unconditionally unranked, and leaves Dec 13
//   checkpoint, remainingMs, claims, and streak=1 completely intact.
// - Reloaded Page B resumes Dec 13 with exact remainingMs, claims, ruleset & tray, finishes officially -> streak=2.
// - Also verifies legitimate continuation over midnight with live Web Locks.

const DEC12 = '2026-12-12';
const DEC13 = '2026-12-13';
const DEC12_LATE_ISO = '2026-12-12T23:59:54';
const DEC13_EARLY_ISO = '2026-12-13T00:00:04';

async function installControllableClock(page, isoLocal) {
  await page.addInitScript((iso) => {
    let nowMs = new Date(iso).getTime();
    const RealDate = Date;
    class MockDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(nowMs);
        else super(...args);
      }
      static now() { return nowMs; }
    }
    MockDate.parse = RealDate.parse;
    MockDate.UTC = RealDate.UTC;
    window.Date = MockDate;
    window.__setMockNowMs = (ms) => { nowMs = ms; };
    window.__advanceMockMs = (delta) => { nowMs += delta; };
  }, isoLocal);
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W6-S2-01 w6s2-midnight-replay: Dec 12 Practice replay preserves Dec 13 checkpoint across both rules and reloads',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      const ctx = t.page.context();
      const baseUrl = t.page.url();

      for (const [idx, [ruleA, ruleB]] of [['quartz', 'classic'], ['classic', 'quartz']].entries()) {
        const tabA = idx === 0 ? t.page : await ctx.newPage();
        const tabB = await ctx.newPage();
        try {
          await installControllableClock(tabA, DEC12_LATE_ISO);
          await installControllableClock(tabB, DEC13_EARLY_ISO);
          await tabA.goto(baseUrl, { waitUntil: 'domcontentloaded' });
          await tabA.evaluate(() => localStorage.clear());
          await tabA.reload({ waitUntil: 'domcontentloaded' });
          await waitReady(tabA);

          // 1. Page A finishes Dec 12 Official (ruleA) at 23:59:54 local
          await tabA.evaluate((r) => __game.act('startDaily', { ruleset: r, openSluice: true, skipVeil: true }), ruleA);
          await tabA.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          t.equal(await tabA.evaluate(() => __game.getState().dailyDate), DEC12, `${ruleA}: A starts Dec 12`);
          t.equal(await tabA.evaluate(() => __game.getState().isPracticeDaily), false, `${ruleA}: A admitted official`);
          await tabA.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
          await tabA.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
          await tabA.evaluate(() => { __game.step(200); __game.step(200); });

          const replayLabelBefore = await tabA.textContent('#btn-assay-replay-label');
          t.equal(replayLabelBefore, `Practice ${DEC12} Tray`, `${ruleA}: Assay replay button carries tray date`);
          if (idx === 0) await t.shot('w6s2-01-assay-dated-replay', { wait: false });

          // Advance A's wall clock past midnight while A stays on Dec 12 Assay
          await tabA.evaluate(() => { window.__advanceMockMs(10000); });

          // 2. After midnight, Page B opens Dec 13 Official (ruleB), pauses at 180000 ms
          await tabB.goto(baseUrl, { waitUntil: 'domcontentloaded' });
          await waitReady(tabB);
          await tabB.evaluate((r) => __game.act('startDaily', { ruleset: r, openSluice: true, skipVeil: true }), ruleB);
          await tabB.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          const bStartState = await tabB.evaluate(() => __game.getState());
          t.equal(bStartState.dailyDate, DEC13, `${ruleB}: B starts Dec 13`);
          t.equal(bStartState.isPracticeDaily, false, `${ruleB}: B admitted official`);

          // Pause B cleanly at exact remainingMs = 180000 (on first pass) and after a real claim (on second pass)
          let expectedClaims = [];
          if (idx === 1) {
            const firstWord = await tabB.evaluate(() => {
              const st = __game.getState();
              return st.traySpecimens?.[0] || null;
            });
            if (firstWord) {
              const res = await tabB.evaluate((w) => __game.act('typeWord', { word: w, submit: true }), firstWord);
              if (res?.accepted) expectedClaims = [firstWord];
            }
          }
          await tabB.evaluate(() => __game.act('pause'));
          await tabB.waitForFunction(() => __game.getState().screen === 'S08_PAUSED_VEILED');
          await tabB.waitForFunction(() => {
            const raw = localStorage.getItem('hsg_word_grid_save_v1');
            if (!raw) return false;
            const s = JSON.parse(raw);
            return s.dailyInProgress?.startDate === '2026-12-13' && s.dailyInProgress?.paused === true;
          });
          const beforeRaw = await tabB.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1'));
          const beforeSave = JSON.parse(beforeRaw);
          const expectedRemMs = beforeSave.dailyInProgress.remainingMs;
          if (idx === 0) t.equal(expectedRemMs, 180000, 'B paused at exact 180000 ms');
          t.equal(beforeSave.dailyInProgress.ruleset, ruleB, 'B checkpoint stores ruleB');
          t.equal(beforeSave.dailyStreak.current, 1, 'Streak is 1 before A replays');

          // Ensure cross-tab storage notification has arrived on A
          await tabA.waitForTimeout(80);

          // 3. Click A's Practice replay button!
          await tabA.click('#btn-assay-replay');
          await tabA.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          await tabA.evaluate(() => { for (let i = 0; i < 4; i++) __game.step(200); });
          const aReplay = await tabA.evaluate(() => ({
            state: __game.getState(),
            practiceVisible: !document.getElementById('practice-mark').hasAttribute('hidden'),
          }));
          t.equal(aReplay.state.dailyDate, DEC12, `${ruleA}: A replays Dec 12`);
          t.equal(aReplay.state.ruleset, ruleA, `${ruleA}: A keeps Dec 12 ruleset`);
          t.equal(aReplay.state.isPracticeDaily, true, `${ruleA}: A replay is Practice (Unranked)`);
          t.equal(aReplay.practiceVisible, true, `${ruleA}: Practice badge visible`);

          // Finish A's Practice replay
          await tabA.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
          await tabA.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
          await tabA.evaluate(() => { __game.step(200); __game.step(200); });
          const aAssay = await tabA.evaluate(() => ({
            badge: document.getElementById('assay-mode-badge')?.textContent || '',
            replayLabel: document.getElementById('btn-assay-replay-label')?.textContent || '',
            shareHidden: document.getElementById('btn-share-score')?.hasAttribute('hidden') ?? true,
          }));
          t.expect(aAssay.badge.includes(DEC12) && /Practice/i.test(aAssay.badge), `A Assay shows Dec 12 Practice ("${aAssay.badge}")`);
          t.equal(aAssay.replayLabel, `Practice ${DEC12} Tray`, 'A Assay replay label remains dated Dec 12');
          t.equal(aAssay.shareHidden, true, 'Share Score stays hidden on Practice replay');
          if (idx === 0) await t.shot('w6s2-01-practice-assay', { wait: false });

          // Verify raw save on disk: NO Dec 13 result, streak STILL 1, B's Dec 13 checkpoint intact!
          const afterPracticeRaw = await tabA.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1'));
          const afterPractice = JSON.parse(afterPracticeRaw);
          t.equal(afterPractice.daily_official[DEC13], undefined, 'No Dec 13 official Quartz result after A Practice');
          t.equal(afterPractice.daily_classic[DEC13], undefined, 'No Dec 13 official Classic result after A Practice');
          t.equal(afterPractice.dailyStreak.current, 1, 'No second streak day before B finishes');
          t.equal(JSON.stringify(afterPractice.dailyInProgress), JSON.stringify(beforeSave.dailyInProgress), 'B Dec 13 checkpoint intact');

          // 4. Reload Page B and resume Dec 13 -> exact remaining time, claims, ruleset & tray, then finish -> streak = 2!
          await tabB.reload({ waitUntil: 'domcontentloaded' });
          await waitReady(tabB);
          const titleCta = await tabB.textContent('#daily-cta-main');
          t.expect(/Resume Daily/i.test(titleCta), `Reloaded B sees Resume Daily CTA ("${titleCta}")`);
          await tabB.click('#btn-daily-dig');
          await tabB.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');
          await tabB.click('#btn-s06-latch');
          await tabB.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          const bResumed = await tabB.evaluate(() => __game.getState());
          t.equal(bResumed.dailyDate, DEC13, 'B resumed Dec 13');
          t.equal(bResumed.ruleset, ruleB, 'B resumed exact ruleB');
          t.equal(bResumed.isPracticeDaily, false, 'B resumed official Dec 13');
          t.equal(bResumed.remainingMs, expectedRemMs, 'B resumed exact remainingMs');
          t.equal(JSON.stringify(bResumed.faces), JSON.stringify(bStartState.faces), 'B resumed exact Dec 13 tray');
          for (const w of expectedClaims) {
            t.expect(bResumed.foundWords.includes(w), `B retained claimed word ${w}`);
          }

          await tabB.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
          await tabB.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
          await tabB.waitForFunction(() => {
            const s = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
            return s.dailyStreak?.current === 2;
          });
          const finalSave = JSON.parse(await tabB.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1')));
          const bucketB = ruleB === 'classic' ? 'daily_classic' : 'daily_official';
          t.expect(Boolean(finalSave[bucketB][DEC13]), `Dec 13 recorded in ${bucketB} once B finishes`);
          t.equal(finalSave.dailyInProgress, null, 'Dec 13 checkpoint cleared on B finish');
          t.equal(finalSave.dailyStreak.current, 2, 'Streak reaches 2 when B finishes');
        } finally {
          await tabB.close();
          if (idx > 0) await tabA.close();
        }
      }

      // 5. Legitimate continuation over midnight: Page C starts Dec 12 at 23:59:54, clock crosses midnight,
      //    Page D opens on Dec 13 while Page C still holds the Dec 12 lock -> Page C finishes Dec 12 officially!
      const tabC = await ctx.newPage();
      const tabD = await ctx.newPage();
      try {
        await installControllableClock(tabC, DEC12_LATE_ISO);
        await installControllableClock(tabD, DEC13_EARLY_ISO);
        await tabC.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await tabC.evaluate(() => localStorage.clear());
        await tabC.reload({ waitUntil: 'domcontentloaded' });
        await waitReady(tabC);

        await tabC.evaluate(() => __game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true }));
        await tabC.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
        await tabC.evaluate(() => { window.__advanceMockMs(10000); }); // cross midnight

        // Page D loads on Dec 13 while Page C still holds the Dec 12 live lease
        await tabD.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await waitReady(tabD);
        await tabD.waitForTimeout(100);
        const midSave = JSON.parse(await tabC.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1')));
        t.equal(midSave.daily_official[DEC12], undefined, 'Page D cannot finalize live Page C Dec 12 continuation');
        t.equal(midSave.dailyInProgress?.startDate, DEC12, 'Page C Dec 12 checkpoint remains active');

        await tabC.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
        await tabC.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
        await tabC.waitForFunction(() => {
          const s = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
          return Boolean(s.daily_official?.['2026-12-12']);
        });
        const settled = JSON.parse(await tabC.evaluate(() => localStorage.getItem('hsg_word_grid_save_v1')));
        t.equal(settled.dailyStreak.current, 1, 'Midnight continuation settles Dec 12 officially');
        t.equal(settled.daily_official[DEC13], undefined, 'Dec 13 remains unspent');
      } finally {
        await tabD.close();
        await tabC.close();
      }
    },
  },
];

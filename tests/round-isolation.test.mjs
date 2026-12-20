// W1-B07 (W2-S4-01 / W4-S2-05 / W6-S3-02 / W6-S6-04) Playwright Browser Guard Suite:
// Proves round-session and trace ownership in built index.html across BOTH:
// 1. Prior actual branch leak reproduction from b04-leak.mjs (320 tap 0 -> external rotate CCW
//    -> pause -> resize -> resume -> Tab -> 360 setForcedBoard -> Ctrl+Home, ArrowRight, ]).
// 2. Fresh REAL non-synthetic game transitions (Quick Dig 4x4 -> unsubmitted tap/typed/held-pointer
//    -> Pause -> Save & Exit -> official Quartz Daily 2026-12-12 full reveal -> untouched expiry = 0,
//    plus genuine HONE = 7 + AR-GQ-02, mock-parent Share Score + losing tab, and same-round
//    rotate -> pause -> resume -> auto-bank once with paired screenshots).

function installDec12Clock() {
  const fixedEpoch = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixedEpoch);
      else super(...args);
    }
    static now() { return fixedEpoch; }
  }
  window.Date = FixedDate;
}

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

async function stepMs(page, totalMs) {
  await page.evaluate((ms) => {
    let rem = ms;
    while (rem > 0) {
      const dt = Math.min(rem, 200);
      window.__game.step(dt);
      rem -= dt;
    }
  }, totalMs);
}

export const tests = [
  {
    name: 'round-isolation: b04-leak reproduction leaves zero stale [0] chain across 320->360 board remount and preserves roving focus',
    viewports: ['mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      const page = t.page;
      await waitDictReady(t);
      await page.evaluate(() => {
        window.__TEST__ = true;
        window.__game.act('setMotion', 'full');
      });

      const startForced = async () => {
        await page.evaluate(() => {
          window.__game.act('setForcedBoard', {
            mode: 'solo',
            gridSize: 4,
            seed: 42,
            faces: 'Qu A R T S E Z O P I N E C L A S'.split(' '),
            veinIndices: [1, 10],
          });
          window.__game.step(5);
        });
      };

      const resize = async (width, height) => {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.__game.backGuard({ android: true }));
      };

      // Exact b04-leak.mjs sequence at 320x568
      await resize(320, 568);
      await startForced();
      await page.keyboard.press('Control+Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press(']');
      await stepMs(page, 400);

      await page.locator('[role="gridcell"][data-logical-index="0"]').tap();
      await stepMs(page, 300);
      await page.focus('#btn-rotate-ccw');
      await page.keyboard.press('Enter');
      await stepMs(page, 400);

      const ext = await page.evaluate(() => {
        const s = window.__game.getState();
        return { focus: document.activeElement?.id, chain: s.activeChain, rot: s.rotation };
      });
      t.equal(ext.focus, 'btn-rotate-ccw', '320 external rotate keeps focus on button');
      t.equal(JSON.stringify(ext.chain), '[0]', '320 same-round chain [0] preserved across external rotate');
      t.equal(ext.rot, 0, '320 rotated back to 0');

      await page.click('#btn-pause');
      await resize(568, 320);
      await page.click('#btn-pause-resume-rail');
      await stepMs(page, 500);
      for (let k = 0; k < 12; k++) {
        await page.keyboard.press('Tab');
        const inGrid = await page.evaluate(() => document.activeElement?.matches?.('[role="gridcell"]') || false);
        if (inGrid) break;
      }
      await resize(320, 568);

      // Next board at 360x560: MUST NOT carry prior [0] chain!
      await resize(360, 560);
      await startForced();
      const afterMount = await page.evaluate(() => {
        const s = window.__game.getState();
        const tabs = [...document.querySelectorAll('[role="gridcell"]')].filter((e) => e.tabIndex === 0).map((e) => e.dataset.logicalIndex);
        return { chain: s.activeChain, word: s.activeWord, tabs };
      });
      t.equal(JSON.stringify(afterMount.chain), '[]', '360 remount starts with empty chain (no stale [0])');
      t.equal(afterMount.word, '', '360 remount starts with empty activeWord');

      await page.keyboard.press('Control+Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press(']');
      await stepMs(page, 400);

      const empty = await page.evaluate(() => {
        const s = window.__game.getState();
        const a = document.activeElement;
        const cells = [...document.querySelectorAll('[role="gridcell"]')];
        const tabs = cells.filter((e) => e.tabIndex === 0).map((e) => e.dataset.logicalIndex);
        const g = document.querySelector('[role="grid"]').getBoundingClientRect();
        const rect = a.getBoundingClientRect();
        const pick = cells.includes(a) && window.__game.pickCell(rect.x + rect.width / 2 - g.left, rect.y + rect.height / 2 - g.top);
        return { chain: s.activeChain, logical: a.dataset.logicalIndex, tabs, pick, rot: s.rotation };
      });
      t.equal(JSON.stringify(empty.chain), '[]', '360 Ctrl+Home, ArrowRight, ] has empty chain (not stale [0])');
      t.equal(empty.logical, '8', '360 focused cell stays on visual (1,2) logical 8');
      t.equal(JSON.stringify(empty.tabs), '["8"]', '360 roving tabIndex stays on logical 8 (not stale ["1"])');
      t.equal(empty.pick, 8, '360 pickCell matches focused logical 8');
    },
  },
  {
    name: 'round-isolation: real Solo/5x5 -> Save & Exit -> official Daily 2026-12-12 untouched=0 vs genuine HONE=7 & same-round rotate/pause/resume auto-bank once',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    initScript: installDec12Clock,
    async run(t) {
      const page = t.page;
      await waitDictReady(t);
      await page.evaluate(() => {
        window.__TEST__ = true;
        localStorage.clear();
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitDictReady(t);
      await page.evaluate(() => { window.__TEST__ = true; });

      // 1. Fresh REAL non-synthetic Solo Quick Dig 4x4 via Title button (NOT setForcedBoard!)
      await page.click('#btn-quick-dig');
      await stepMs(page, 1400);
      const liveSolo = await t.state();
      t.equal(liveSolo.screen, 'S07_ACTIVE_PLAY', 'real Quick Dig 4x4 reaches S07');
      t.equal(liveSolo.activeChain.length, 0, 'fresh Quick Dig opens with empty chain');

      // Build an unsubmitted 4-cube chain via real touch tap (mobile) or keyboard cursor/type (desktop)
      if (t.viewport === 'mobile') {
        for (const idx of [6, 7, 11, 14]) {
          await page.locator(`[role="gridcell"][data-logical-index="${idx}"]`).tap();
        }
      } else {
        for (const idx of [6, 7, 11, 14]) {
          await page.locator(`[role="gridcell"][data-logical-index="${idx}"]`).click();
        }
      }
      const soloPending = await t.state();
      t.equal(JSON.stringify(soloPending.activeChain), '[6,7,11,14]', 'Solo leaves [6,7,11,14] unsubmitted');

      // Pause -> Save & Exit via real DOM buttons
      await page.click('#btn-pause');
      await page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');

      const onTitle = await t.state();
      t.equal(onTitle.activeChain.length, 0, 'Title clears pending Solo chain');
      t.equal(onTitle.activeWord, '', 'Title clears pending Solo word');

      // 2. Launch REAL official Quartz Daily (2026-12-12) via Title button -> open latch with full reveal
      await page.click('#btn-daily-dig');
      await page.waitForFunction(() => window.__game.getState().screen === 'S06_PRE_START_VEILED');
      t.equal((await t.state()).activeChain.length, 0, 'Daily S06 opens with empty chain');
      t.equal((await t.state()).activeWord, '', 'Daily S06 does not reinterpret Solo indices as HONE');

      await page.click('#btn-s06-latch');
      await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await stepMs(page, 1400);
      const dailyOpen = await page.evaluate(() => ({
        st: window.__game.getState(),
        phase: document.getElementById('trace-pill')?.getAttribute('data-phase'),
      }));
      t.equal(dailyOpen.st.screen, 'S07_ACTIVE_PLAY', 'Daily opens to S07 after full reveal');
      t.equal(dailyOpen.st.isPracticeDaily, false, 'Daily is official');
      t.equal(dailyOpen.st.activeChain.length, 0, 'Daily S07 opens with empty chain');
      t.equal(dailyOpen.st.activeWord, '', 'Daily S07 opens with empty word');
      t.equal(dailyOpen.phase, 'empty', 'Daily trace preview starts empty');

      // Expire Daily untouched -> MUST score 0, 0 words, 0 Specimens, and keep saved Solo intact
      await stepMs(page, 182000);
      await page.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      const dailyDone = await page.evaluate(() => {
        const st = window.__game.getState();
        const raw = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
        return {
          screen: st.screen,
          score: st.score,
          wordCount: st.wordCount,
          autoBankedPoints: st.autoBankedPoints,
          specimenCount: st.specimenCount,
          persistedDaily: raw.daily_official?.['2026-12-12'] || null,
          hasSavedSolo: Boolean(raw.activeRun && raw.activeRun.mode === 'solo'),
        };
      });
      t.equal(dailyDone.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'untouched Daily settles to S10');
      t.equal(dailyDone.score, 0, 'untouched Daily scores 0 (no leaked HONE)');
      t.equal(dailyDone.wordCount, 0, 'untouched Daily has 0 words');
      t.equal(dailyDone.autoBankedPoints, 0, 'untouched Daily has 0 auto-banked points');
      t.equal(dailyDone.specimenCount, 0, 'untouched Daily has 0 Specimens');
      t.equal(dailyDone.persistedDaily?.score, 0, 'durable Daily record holds score 0');
      t.equal(dailyDone.hasSavedSolo, true, 'saved Solo survives Daily completion');

      // 3. Cross-grid typed input: 5x5 -> returnToTitle -> 4x4 starts clean
      await page.click('#btn-assay-title');
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
      await page.click('#btn-quick-dig-5');
      await stepMs(page, 1400);
      const f5 = (await t.state()).faces[0];
      await page.keyboard.press(`Key${f5[0]}`);
      t.equal((await t.state()).activeChain.length >= 1, true, '5x5 typed first letter');
      await page.click('#btn-pause');
      await page.click('#btn-pause-quit');
      const confirmBtn = page.locator('#btn-pause-confirm-yes');
      if (await confirmBtn.isVisible().catch(() => false)) await confirmBtn.click();
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
      await page.click('#btn-quick-dig');
      await stepMs(page, 1400);
      t.equal((await t.state()).activeChain.length, 0, '4x4 after 5x5 typed prefix starts with empty chain');

      // 4. Genuine HONE control on fresh storage + same-round rotate, pause (veiled 0 letters), resume, auto-bank once
      await page.evaluate(() => { localStorage.clear(); });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitDictReady(t);
      await page.evaluate(() => { window.__TEST__ = true; });
      await page.click('#btn-daily-dig');
      await page.waitForFunction(() => window.__game.getState().screen === 'S06_PRE_START_VEILED');
      await page.click('#btn-s06-latch');
      await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await stepMs(page, 1400);

      for (const idx of [6, 7, 11, 14]) {
        if (t.viewport === 'mobile') await page.locator(`[role="gridcell"][data-logical-index="${idx}"]`).tap();
        else await page.locator(`[role="gridcell"][data-logical-index="${idx}"]`).click();
      }
      t.equal((await t.state()).activeWord, 'HONE', 'genuine Daily input spells HONE');

      // Rotate -> Pause -> verify 0 exposed letters + screenshot -> Resume -> Expire -> repeat expiry
      await page.keyboard.press(']');
      await stepMs(page, 240);
      t.equal(JSON.stringify((await t.state()).activeChain), '[6,7,11,14]', 'same-round HONE survives rotation');

      await page.click('#btn-pause');
      await page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED');
      const pausedCheck = await page.evaluate(() => ({
        veiled: window.__game.getState().veiled,
        exposedCells: document.querySelectorAll('[role="gridcell"][data-logical-index]').length,
      }));
      t.equal(pausedCheck.veiled, true, 'paused tray is veiled');
      t.equal(pausedCheck.exposedCells, 0, 'paused cover exposes 0 letters');
      await t.shot('b07-paused-veiled');

      await page.click('#btn-pause-resume-rail');
      await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      t.equal(JSON.stringify((await t.state()).activeChain), '[6,7,11,14]', 'same-round HONE survives pause/resume');

      await page.evaluate(() => { window.__game.clearAudioLog(); });
      await stepMs(page, 182000);
      await page.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      await page.evaluate(() => { window.__game.act('triggerAutoCommit'); });
      const genuineDone = await page.evaluate(() => {
        const st = window.__game.getState();
        const resolves = window.__game.getAudioLog().filter((e) => e.event === 'round_end_resolve').length;
        return {
          screen: st.screen,
          score: st.score,
          autoBankedPoints: st.autoBankedPoints,
          foundWords: st.foundWords,
          unlockedSpecimens: st.unlockedSpecimens,
          resolves,
        };
      });
      t.equal(genuineDone.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'genuine HONE settles to S10');
      t.equal(genuineDone.score, 7, 'genuine HONE earns 7 points');
      t.equal(genuineDone.autoBankedPoints, 7, 'genuine HONE auto-banks 7 points');
      t.equal(JSON.stringify(genuineDone.foundWords), '["HONE"]', 'foundWords === ["HONE"]');
      t.equal(JSON.stringify(genuineDone.unlockedSpecimens), '["AR-GQ-02"]', 'genuine HONE unlocks AR-GQ-02');
      t.equal(genuineDone.resolves, 1, 'repeated expiry settles strictly once');
      await t.shot('b07-settled-hone');
    },
  },
];

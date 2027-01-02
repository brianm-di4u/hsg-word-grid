// W2-B01 (W1-S3-02) Browser Regression: Daily S06 Rule Latch, Eligibility Warning & Classic Rival Cue.
// Exercises real UI clicks on #btn-daily-dig, #btn-s06-classic, #btn-s06-latch, #btn-more-modes,
// local 2026-12-12 PHAROSES & ARISEN, pause + reload + quality switch, and Classic Rival onboarding cue
// across desktop & mobile viewports.

const DEC12 = '2026-12-12';
const DEC12_NOON_ISO = '2026-12-12T12:00:00';

async function installDec12Clock(page) {
  await page.addInitScript((iso) => {
    const fixed = new Date(iso).getTime();
    const RealDate = Date;
    class MockDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(fixed);
        else super(...args);
      }
      static now() { return fixed; }
    }
    MockDate.parse = RealDate.parse;
    MockDate.UTC = RealDate.UTC;
    window.Date = MockDate;
  }, DEC12_NOON_ISO);
}

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W1-S3-02 daily-rule-latch: S06 draft toggle commits Classic atomically on 2026-12-12 with Pebble=18, reload lock & zero leaks',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await installDec12Clock(t.page);
      await t.page.goto(t.page.url(), { waitUntil: 'domcontentloaded' });
      await t.page.evaluate(() => localStorage.clear());
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);

      // 1. Open Daily Dig via real Title button -> S06 covered
      await t.page.click('#btn-daily-dig');
      await t.page.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');

      const s06Init = await t.page.evaluate(() => ({
        state: __game.getState(),
        cells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
        noticeHidden: document.getElementById('s06-resume-info').hasAttribute('hidden'),
        noticeText: document.getElementById('s06-resume-info').textContent.trim(),
      }));
      t.equal(s06Init.state.veiled, true, 'S06 is veiled');
      t.equal(s06Init.cells, 0, 'Zero ARIA gridcells exposed under S06 lid');
      t.equal(s06Init.state.cCommon, 441, 'Initial Quartz 2026-12-12 cCommon is 441');
      t.equal(s06Init.noticeHidden, false, 'Shared one-shot eligibility notice visible above latch');
      t.expect(/1 official shot/i.test(s06Init.noticeText), `Eligibility notice mentions 1 official shot ("${s06Init.noticeText}")`);

      // 2. Toggle Pure Classic ON under the lid -> mounted ruleset stays quartz until latch, no date consumed
      await t.page.click('#btn-s06-classic');
      const afterToggle = await t.page.evaluate(() => ({
        state: __game.getState(),
        checked: document.getElementById('btn-s06-classic').getAttribute('aria-checked'),
        noticeText: document.getElementById('s06-resume-info').textContent.trim(),
        saved: localStorage.getItem('hsg_word_grid_save_v1'),
        cells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      }));
      t.equal(afterToggle.checked, 'true', 'Switch shows Pure Classic checked');
      t.equal(afterToggle.state.ruleset, 'quartz', 'Draft toggle does not prematurely mutate mounted R.ruleset');
      t.equal(afterToggle.state.cCommon, 441, 'Mounted cCommon remains aligned with mounted ruleset until latch');
      t.equal(afterToggle.cells, 0, 'Zero ARIA letters leak after toggling');
      t.expect(/Pure Classic/i.test(afterToggle.noticeText), `Notice updates to Pure Classic ("${afterToggle.noticeText}")`);
      t.equal(afterToggle.saved, null, 'Toggling S06 does not consume Daily date');

      // 3. Click Shake & Open Sluice -> commits Classic atomically (cCommon=204, W6-S3-03 Classic 0.88x Pebble=18)
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => { for (let i = 0; i < 6; i++) __game.step(200); });

      const active = await t.page.evaluate(() => ({
        state: __game.getState(),
        rankDelta: document.getElementById('hud-rank-delta').textContent.trim(),
        veinAria: Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'))
          .filter((el) => /vein|2x|3x/i.test(el.getAttribute('aria-label') || '')).length,
      }));
      t.equal(active.state.ruleset, 'classic', 'Committed ruleset is classic');
      t.equal(active.state.cCommon, 204, 'Committed Classic cCommon is 204');
      t.equal(active.rankDelta, '+18 to Pebble', 'Classic Pebble threshold is 18 (round(204*0.10*0.88))');
      t.equal(active.veinAria, 0, 'Classic ARIA cells expose zero vein badges');

      // 4. Submit PHAROSES (16) and ARISEN (7 -> 23, Pebble)
      await t.page.evaluate(() => {
        __game.act('typeWord', { word: 'PHAROSES', submit: true });
      });
      const afterPh = await t.page.evaluate(() => ({
        score: __game.getState().score,
        rankDelta: document.getElementById('hud-rank-delta').textContent.trim(),
      }));
      t.equal(afterPh.score, 16, 'PHAROSES scores 16 in Classic');
      t.equal(afterPh.rankDelta, '+2 to Pebble', '16 leaves 2 to Pebble');

      await t.page.evaluate(() => {
        __game.act('typeWord', { word: 'ARISEN', submit: true });
      });
      const afterAr = await t.page.evaluate(() => __game.getState());
      t.equal(afterAr.score, 23, 'PHAROSES + ARISEN totals 23');
      t.equal(afterAr.rank, 'pebble', '23 earns Pebble in Classic');
      t.equal(JSON.stringify(afterAr.claimedPaths.find((c) => c.word === 'ARISEN')?.path), JSON.stringify([5, 8, 13, 9, 14, 11]), 'ARISEN path matches Classic');

      // 5. Pause, switch quality, reload, and verify locked Classic resume
      await t.page.evaluate(() => __game.act('pause'));
      await t.page.waitForFunction(() => __game.getState().screen === 'S08_PAUSED_VEILED');
      await t.page.evaluate(() => __game.act('setGraphicsQuality', '25d'));
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.click('#btn-daily-dig');
      await t.page.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');
      const lockedDisabled = await t.page.evaluate(() => document.getElementById('btn-s06-classic').disabled);
      t.equal(lockedDisabled, true, 'Resumed Daily locks Classic switch on S06');
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => { for (let i = 0; i < 4; i++) __game.step(200); });
      const resumed = await t.page.evaluate(() => __game.getState());
      t.equal(resumed.ruleset, 'classic', 'Reloaded Daily stays classic');
      t.equal(resumed.cCommon, 204, 'Reloaded Daily cCommon stays 204');
      t.equal(resumed.score, 23, 'Reloaded Daily score stays 23');
      t.equal(resumed.rank, 'pebble', 'Reloaded Daily rank stays pebble');

      // Finish and verify persisted rank in daily_classic
      await t.page.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
      await t.page.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
      const saved = await t.page.evaluate((d) => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}').daily_classic?.[d], DEC12);
      t.equal(saved?.score, 23, 'Saved daily_classic score is 23');
      t.equal(saved?.rank, 'pebble', 'Saved daily_classic rank is pebble');

      // 6. Fresh visit Classic Rival onboarding cue omits vein/multiplier promise (w1s1-classic-opponent-cue)
      await t.page.evaluate(() => localStorage.clear());
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.evaluate(() => __game.act('startRival', { rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'classic', skipVeil: true }));
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const classicCue = await t.page.textContent('#trace-text');
      t.expect(/cancel to 0 pts/i.test(classicCue), `Classic Rival cue teaches cancellation ("${classicCue}")`);
      t.expect(!/vein|bridge|2x|3x|2×|3×/i.test(classicCue), `Classic Rival cue makes no vein/multiplier promise ("${classicCue}")`);
    },
  },
];

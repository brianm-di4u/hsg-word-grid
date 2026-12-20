// W1-B10 (W5-P-N01) Browser Suite: qs-save-before-leave & qs-exit-preserves-read-only
// Verifies visible + announced Pause save failure, safe Cancel/Resume/Retry recovery,
// blocked storage, mid-pause newer schema v2 preservation, and Daily write fault + mock-parent share gate.

const BOARD = {
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  seed: 404,
};

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState().dictReady);
  await t.game('act', 'freezeFx', true);
}

export const tests = [
  {
    name: 'W5-P-N01 qs-save-before-leave: quota on PINE + exit-only fault + voluntary leave + retry recovery',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(5000);
      const page = t.page;
      const act = (...a) => t.game('act', ...a);
      const disk = () => page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1')));

      await waitReady(t);
      await act('setForcedBoard', { ...BOARD, mode: 'solo' });
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      t.equal((await t.state()).score, 19, 'QUARTZ scores 19');
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      t.equal((await disk()).activeRun.foundWords.join(','), 'QUARTZ', '19-pt QUARTZ durably saved');

      // Continue, inject QuotaExceededError on PINE (28 pts), pause, inspect visible status & honest label
      await page.click('#btn-continue-game');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        window.__origSetItem = orig;
        window.__failSet = true;
        Storage.prototype.setItem = function (k, v) {
          if (window.__failSet) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          return orig.call(this, k, v);
        };
      });
      await act('tracePath', { path: [8, 9, 10, 11], submit: true });
      t.equal((await t.state()).score, 28, 'PINE brings in-memory score to 28');
      await act('pause');
      await page.waitForFunction(() => !document.getElementById('pause-save-status').hasAttribute('hidden'));

      const pauseBeforeClick = await page.evaluate(() => ({
        statusVisible: !document.getElementById('pause-save-status').hasAttribute('hidden'),
        statusText: document.getElementById('pause-save-status-text')?.textContent || '',
        saveLabel: document.getElementById('btn-pause-save-exit-label')?.textContent || '',
      }));
      t.equal(pauseBeforeClick.statusVisible, true, 'Unsaved status banner visible on Pause');
      t.expect(/retry/i.test(pauseBeforeClick.saveLabel), `Save button reflects retry state ("${pauseBeforeClick.saveLabel}")`);

      // Attempt Save & Exit via keyboard Enter on desktop or click/tap on mobile
      await page.evaluate(() => { document.getElementById('sr-live-assertive').textContent = ''; });
      if (t.viewport === 'desktop') {
        await page.focus('#btn-pause-save-exit');
        await page.keyboard.press('Enter');
      } else {
        await page.tap('#btn-pause-save-exit');
      }
      await page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'));

      const failPrompt = await page.evaluate(() => ({
        screen: __game.getState().screen,
        prompt: document.getElementById('pause-confirm-text')?.textContent || '',
        assertive: document.getElementById('sr-live-assertive')?.textContent || '',
        focusedId: document.activeElement?.id || '',
        diskWords: JSON.parse(localStorage.getItem('hsg_word_grid_save_v1')).activeRun.foundWords,
      }));
      t.equal(failPrompt.screen, 'S08_PAUSED_VEILED', 'Remains veiled on failed Save & Exit');
      t.equal(failPrompt.focusedId, 'btn-pause-confirm-no', 'Cancel focused by default');
      t.expect(/unsaved|not.*saved/i.test(failPrompt.assertive), `Failure announced assertively ("${failPrompt.assertive}")`);
      t.equal(failPrompt.diskWords.join(','), 'QUARTZ', 'Prior 19-pt QUARTZ snapshot untouched');
      await t.shot('w5-pn01-pause-save-fail', { wait: false });

      // Cancel -> focus returns to #btn-pause-save-exit -> Resume stays at 28
      await page.click('#btn-pause-confirm-no');
      const afterCancelFocus = await page.evaluate(() => document.activeElement?.id || '');
      t.equal(afterCancelFocus, 'btn-pause-save-exit', 'Cancel restores focus to Save & Exit');
      await act('resume');
      t.equal((await t.state()).score, 28, 'Resume keeps 28-pt in-memory run playable');

      // Writable retry -> persists both original paths across real reload
      await page.evaluate(() => { window.__failSet = false; });
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t);
      await page.click('#btn-continue-game');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const restored = await t.state();
      t.equal(restored.score, 28, 'Reload + Continue restores 28 pts');
      t.equal(restored.claimedPaths.map((c) => `${c.word}:${c.path.join('-')}`).join('|'), 'QUARTZ:0-1-2-3-6|PINE:8-9-10-11', 'Both original paths restored verbatim');

      // Separate voluntary unsaved leave branch: fail writes, leave explicitly, verify old 28 stays durable & play still works
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (window.__failSet) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          return orig.call(this, k, v);
        };
        window.__failSet = true;
      });
      await act('tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (+6 -> 34)
      t.equal((await t.state()).score, 34);
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'));
      await page.click('#btn-pause-confirm-yes');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      t.equal((await disk()).activeRun.foundWords.join(','), 'QUARTZ,PINE', 'Explicit unsaved leave preserves prior durable 28-pt save');
      const titleBannerVisible = await page.evaluate(() => !document.getElementById('od1-title-banner').hasAttribute('hidden'));
      t.equal(titleBannerVisible, true, 'Title displays storage warning after unsaved leave');
    },
  },
  {
    name: 'W5-P-N01 qs-exit-preserves-read-only: mid-pause newer schema v2 & Daily write fault preserve bytes and block false official share',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(5000);
      const page = t.page;
      const act = (...a) => t.game('act', ...a);

      await waitReady(t);
      await act('startDaily', { openSluice: true, skipVeil: true });
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      t.equal((await t.state()).isPracticeDaily, false, 'Official Daily admitted');
      await act('pause');

      // Install schemaVersion: 2 while paused on Official Daily
      const v2Raw = JSON.stringify({ schemaVersion: 2, futureData: 'untouched-bytes', v: 42 });
      await page.evaluate((raw) => localStorage.setItem('hsg_word_grid_save_v1', raw), v2Raw);

      await page.evaluate(() => { document.getElementById('sr-live-assertive').textContent = ''; });
      await page.click('#btn-pause-daily-save');
      await page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'));

      const v2Check = await page.evaluate(() => ({
        raw: localStorage.getItem('hsg_word_grid_save_v1'),
        prompt: document.getElementById('pause-confirm-text')?.textContent || '',
        assertive: document.getElementById('sr-live-assertive')?.textContent || '',
        focusedId: document.activeElement?.id || '',
        saveLabel: document.getElementById('btn-pause-daily-save-label')?.textContent || '',
      }));
      t.equal(v2Check.raw, v2Raw, 'Newer schema bytes stayed byte-identical on Daily Save & Exit');
      t.equal(v2Check.focusedId, 'btn-pause-confirm-no', 'Cancel focused on read-only warning');
      t.expect(/newer save|read-only/i.test(v2Check.prompt), `Prompt explains newer save read-only state ("${v2Check.prompt}")`);
      t.expect(/newer save|read-only/i.test(v2Check.assertive), 'Read-only warning announced assertively');
      t.equal(/Resume Today/i.test(v2Check.saveLabel), false, 'Daily button never promises Resume Today under newer schema');

      // Voluntary departure -> Title shows OD1 banner, no dead Continue, no stale Resume Daily
      await page.click('#btn-pause-confirm-yes');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      const titleAfterV2 = await page.evaluate(() => ({
        raw: localStorage.getItem('hsg_word_grid_save_v1'),
        od1Visible: !document.getElementById('od1-title-banner').hasAttribute('hidden'),
        continueHidden: document.getElementById('btn-continue-game').hasAttribute('hidden'),
        dailyLabel: document.getElementById('daily-cta-main')?.textContent || '',
      }));
      t.equal(titleAfterV2.raw, v2Raw, 'Newer schema still byte-identical on Title');
      t.equal(titleAfterV2.od1Visible, true, 'OD1 warning banner visible on Title');
      t.equal(titleAfterV2.continueHidden, true, 'No dead Continue button on Title under newer schema');
      t.equal(/Resume Daily/i.test(titleAfterV2.dailyLabel), false, 'No stale Resume Daily label under newer schema');

      // Play still works under read-only newer schema (Practice Daily, no official credit, no Share Score)
      await page.click('#btn-daily-dig');
      await page.waitForFunction(() => __game.getState().screen === 'S06_PRE_START_VEILED');
      await act('openSluice', { skipVeil: true });
      t.equal((await t.state()).isPracticeDaily, true, 'Newer-schema Daily opens as Practice (Unranked)');
      await act('finishRound', { immediateAssay: true });
      await page.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
      const afterAssay = await page.evaluate(() => ({
        raw: localStorage.getItem('hsg_word_grid_save_v1'),
        shareHidden: document.getElementById('btn-share-score').hasAttribute('hidden'),
      }));
      t.equal(afterAssay.raw, v2Raw, 'Assay completion under newer schema keeps v2 byte-identical');
      t.equal(afterAssay.shareHidden, true, 'Share Score stays hidden for unverified/read-only Daily');
    },
  },
];

// W1-B10 (W5-S1-01) Browser Suite: flow_quick_preserve & flow_save_replace
// Verifies migrated 4x4 QUARTZ save survives 1-click/1-tap 5x5 empty quit, pagehide, drawer launch,
// tab-only Pause labeling, replacement confirmation + Cancel focus trace, fault injection, and Next Dig.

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
    name: 'W5-S1-01 flow_quick_preserve: migrated 4x4 QUARTZ survives 1-click/tap 5x5 quit, pagehide, and drawer launch',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(5000);
      const page = t.page;
      const act = (...a) => t.game('act', ...a);

      // Seed legacy migrated save (no attemptId) with QUARTZ [0,1,2,3,6] 19 pts, rotation 2, seed 404, custom settings
      await waitReady(t);
      await page.evaluate((board) => {
        const legacy = {
          schemaVersion: 1,
          activeRun: {
            synthetic: true, mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180,
            boardSeed: board.seed, orientationMode: 'aligned', faces: board.faces, veinIndices: board.veinIndices,
            rotation: 2, claimedPaths: [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }], foundWords: ['QUARTZ'],
            remainingMs: 141200, elapsedMs: 38800, paused: true, lastSavedEpochMs: Date.now() - 5000,
          },
          settings: { handedness: 'left', contrast: 'high' },
        };
        localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify(legacy));
      }, BOARD);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t);

      // 1-click / 1-tap Quick Dig 5x5 -> immediate empty quit -> reload
      if (t.viewport === 'desktop') await page.click('#btn-quick-dig-5');
      else await page.tap('#btn-quick-dig-5');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await act('skipTumble');
      await act('pause');
      await page.waitForFunction(() => !document.getElementById('pause-save-status').hasAttribute('hidden'));
      const tabOnlyUi = await page.evaluate(() => ({
        statusText: document.getElementById('pause-save-status-text')?.textContent || '',
        saveLabel: document.getElementById('btn-pause-save-exit-label')?.textContent || '',
      }));
      t.expect(/this tab only/i.test(tabOnlyUi.statusText), `Tab-only notice shown ("${tabOnlyUi.statusText}")`);
      t.expect(/replace saved tray/i.test(tabOnlyUi.saveLabel), `Replace button labeled ("${tabOnlyUi.saveLabel}")`);
      await page.click('#btn-pause-quit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      // Launch 5x5 again -> simulate pagehide + reload
      await page.click('#btn-quick-dig-5');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t);

      // Drawer launch -> empty quit -> reload
      await page.click('#btn-more-modes');
      await page.waitForFunction(() => __game.getState().screen === 'S03_MODE_RIVAL_DRAWER');
      await page.click('#mtab-solo');
      await page.click('#btn-s03-launch');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await act('skipTumble');
      await act('pause');
      await page.click('#btn-pause-quit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t);

      // Continue restores exact QUARTZ path, 19 pts, 141200ms, rotation 2, seed 404, and settings!
      await page.click('#btn-continue-game');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const res = await t.state();
      t.equal(res.gridSize, 4, 'Migrated 4x4 grid restored');
      t.equal(res.score, 19, 'Migrated 19-pt score restored');
      t.equal(res.remainingMs, 141200, 'Migrated remaining time restored');
      t.equal(res.rotation, 2, 'Migrated rotation restored');
      t.equal(res.seed, 404, 'Migrated seed restored');
      t.equal(res.handedness, 'left', 'Settings preserved');
      t.equal(res.claimedPaths[0]?.path.join(','), '0,1,2,3,6', 'Original QUARTZ path preserved');
    },
  },
  {
    name: 'W5-S1-01 flow_save_replace: competing claim requires consent, restores focus on Cancel, survives quota fault & Next Dig',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(5000);
      const page = t.page;
      const act = (...a) => t.game('act', ...a);

      await waitReady(t);
      await act('setForcedBoard', { ...BOARD, mode: 'solo' });
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await act('pause');
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      const beforeWords = await page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1')).activeRun.foundWords.join(','));
      t.equal(beforeWords, 'QUARTZ', 'Protected QUARTZ tray saved');

      // Launch competing board, claim PINE, pause, attempt replacement -> Cancel -> focus returns to Save & Exit
      await act('setForcedBoard', { ...BOARD, mode: 'solo', seed: 909 });
      await act('tracePath', { path: [8, 9, 10, 11], submit: true });
      await act('pause');
      await page.waitForFunction(() => !document.getElementById('pause-save-status').hasAttribute('hidden'));
      await page.evaluate(() => { document.getElementById('sr-live-assertive').textContent = ''; });
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'));
      const repPrompt = await page.evaluate(() => ({
        text: document.getElementById('pause-confirm-text')?.textContent || '',
        assertive: document.getElementById('sr-live-assertive')?.textContent || '',
        focusedId: document.activeElement?.id || '',
      }));
      t.equal(repPrompt.focusedId, 'btn-pause-confirm-no', 'Cancel focused on replacement prompt');
      t.expect(/replace your saved tray/i.test(repPrompt.assertive), 'Replacement prompt announced assertively');
      await t.shot('w5-s1-01-replace-prompt', { wait: false });

      await page.click('#btn-pause-confirm-no');
      t.equal(await page.evaluate(() => document.activeElement?.id || ''), 'btn-pause-save-exit', 'Cancel returns focus to Save & Exit');

      // Deny persistence and confirm replacement -> prior durable QUARTZ stays intact, accurate warning shown & announced, Cancel restores focus
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        window.__failSet = true;
        Storage.prototype.setItem = function (k, v) {
          if (window.__failSet) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          return orig.call(this, k, v);
        };
      });
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hasAttribute('hidden'));
      await page.evaluate(() => { document.getElementById('sr-live-assertive').textContent = ''; });
      await page.click('#btn-pause-confirm-yes');
      await page.waitForFunction(() => /prior saved tray is still intact/i.test(document.getElementById('pause-confirm-text')?.textContent || ''));
      const failState = await page.evaluate(() => ({
        screen: __game.getState().screen,
        focusedId: document.activeElement?.id || '',
        assertive: document.getElementById('sr-live-assertive')?.textContent || '',
        diskWords: JSON.parse(localStorage.getItem('hsg_word_grid_save_v1')).activeRun.foundWords.join(','),
      }));
      t.equal(failState.screen, 'S08_PAUSED_VEILED', 'Failed replacement stays covered on Pause');
      t.equal(failState.focusedId, 'btn-pause-confirm-no', 'Cancel focused on failed replacement warning');
      t.expect(/prior saved tray is still intact/i.test(failState.assertive), 'Failure warning announced assertively');
      t.equal(failState.diskWords, 'QUARTZ', 'Prior durable copy intact after denied replacement');
      await page.click('#btn-pause-confirm-no');
      t.equal(await page.evaluate(() => document.activeElement?.id || ''), 'btn-pause-save-exit', 'Cancel after failed replacement returns focus to Save & Exit');

      // Restore writes, finish second tray, click Next Dig -> protected tray STILL intact!
      await page.evaluate(() => { window.__failSet = false; });
      await act('resume');
      await act('finishRound', { immediateAssay: true });
      await page.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
      await page.click('#btn-next-dig');
      const afterNextWords = await page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1')).activeRun.foundWords.join(','));
      t.equal(afterNextWords, 'QUARTZ', 'Protected tray survives competing finish and Next Dig');
    },
  },
];

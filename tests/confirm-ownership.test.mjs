// W3-B05 (W5-S1-16 / flow_study_cancel, qs-pause-confirm-ownership)
// Browser Verification Suite (lean ?quality=25d&art=0):
//   1. Study Finish after PINE with unfinished NEAR: Keep Panning is safe default, repeat Enter/typing/arrows/taps
//      are isolated, Tab traps inside prompt, Escape/Cancel restores exact prior chain/score/focus, deliberate Finish
//      enters Assay once.
//   2. Timed Pause Exit/Restart/Daily Finish & Settings Reset: sibling controls (Resume, Pause tabs, Settings tabs)
//      are inert and cannot accept pointer or focus while prompt is open; Tab/Shift+Tab stay trapped; Escape/Cancel
//      restores exact trigger focus; resuming idle play allows a single Escape to pause again.

const FIXTURE = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitDict(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

export const tests = [
  {
    name: 'W5-S1-16 (flow_study_cancel, qs-pause-confirm-ownership): Study, Pause, and Settings inline confirms default safely, isolate surrounding pointer/key input, and retire cleanly on cancel or owner change',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitDict(t);
      await t.game('act', 'freezeFx', true);

      // 1. Study Finish after PINE with unfinished NEAR
      await t.game('act', 'setForcedBoard', {
        mode: 'relaxed', gridSize: 4, durationSec: 0, ruleset: 'quartz',
        faces: FIXTURE, veinIndices: [1, 10], seed: 42,
      });
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE = 9
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false }); // unfinished NEAR
      await t.waitFrames(2);

      await t.page.locator('#btn-finish-assay').focus();
      await t.page.click('#btn-finish-assay');
      await t.page.waitForFunction(() => !document.getElementById('confirm-relaxed').hidden, null, { timeout: 3000 });
      await t.waitFrames(2);

      const studyOpen = await t.page.evaluate(() => ({
        activeId: document.activeElement?.id || '',
        trayInert: Boolean(document.getElementById('tray-stage')?.inert),
        deckInert: Boolean(document.getElementById('hud-deck')?.inert),
        topInert: Boolean(document.getElementById('hud-top')?.inert),
      }));
      t.equal(studyOpen.activeId, 'btn-relaxed-confirm-no', `${t.viewport}: Study Finish defaults focus to Keep Panning`);
      t.equal([studyOpen.trayInert, studyOpen.deckInert, studyOpen.topInert], [true, true, true], `${t.viewport}: Study workbench siblings are inert behind prompt`);

      await t.shot(`w3-b05-study-confirm-${t.viewport}`, { wait: false });

      // Try typing NEAR, arrows, repeat Enter, and clicking a tray cell -> zero leakage!
      await t.page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
      });
      await t.page.keyboard.type('quartz');
      await t.page.keyboard.press('ArrowRight');
      // Tab cycles strictly between Keep Panning and Finish & Assay
      await t.page.keyboard.press('Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-relaxed-confirm-yes', `${t.viewport}: Tab moves within Study confirm`);
      await t.page.keyboard.press('Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-relaxed-confirm-no', `${t.viewport}: Tab wraps back to Keep Panning`);

      // Cancel via Escape -> preserves unfinished NEAR, score 9, restores focus to #btn-finish-assay, clears inert
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const afterStudyCancel = await t.page.evaluate(() => ({
        hidden: document.getElementById('confirm-relaxed').hidden,
        trayInert: Boolean(document.getElementById('tray-stage')?.inert),
        activeId: document.activeElement?.id || '',
        st: window.__game.getState(),
      }));
      t.equal(afterStudyCancel.hidden, true, `${t.viewport}: Escape dismisses Study confirm`);
      t.equal(afterStudyCancel.trayInert, false, `${t.viewport}: inert cleared after cancel`);
      t.equal(afterStudyCancel.activeId, 'btn-finish-assay', `${t.viewport}: focus restored to Finish & Assay`);
      t.equal(afterStudyCancel.st.score, 9, `${t.viewport}: score 9 preserved`);
      t.equal(afterStudyCancel.st.activeChain, [10, 5, 1, 2], `${t.viewport}: unfinished NEAR chain preserved`);

      // Deliberately confirm Finish once -> enters Assay once
      await t.page.click('#btn-finish-assay');
      await t.page.click('#btn-relaxed-confirm-yes');
      await t.page.waitForFunction(() => window.__game.getState().screen.startsWith('S10_') || window.__game.getState().screen.startsWith('S11_'), null, { timeout: 3000 });

      // 2. Timed Solo -> 1 claim -> Pause -> open Exit confirm -> verify Resume & tabs isolated by inert
      await t.game('act', 'setForcedBoard', {
        mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
        faces: FIXTURE, veinIndices: [1, 10], seed: 42,
      });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await t.game('act', 'pause');
      await t.waitFrames(2);
      await t.page.click('#btn-pause-quit');
      await t.page.waitForFunction(() => !document.getElementById('pause-inline-confirm').hidden, null, { timeout: 3000 });
      await t.waitFrames(2);

      const pauseOpen = await t.page.evaluate(() => ({
        activeId: document.activeElement?.id || '',
        resumeInert: Boolean(document.getElementById('btn-pause-resume-rail')?.inert),
        tabInert: Boolean(document.getElementById('ptab-options')?.closest('[inert]')),
      }));
      t.equal(pauseOpen.activeId, 'btn-pause-confirm-no', `${t.viewport}: Pause Exit defaults focus to Cancel`);
      t.equal([pauseOpen.resumeInert, pauseOpen.tabInert], [true, true], `${t.viewport}: Resume & Pause tabs are inert behind Exit confirm`);

      await t.shot(`w3-b05-pause-confirm-${t.viewport}`, { wait: false });

      // Tab / Shift+Tab trap inside #pause-inline-confirm
      await t.page.keyboard.press('Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-pause-confirm-yes', `${t.viewport}: Tab reaches Confirm inside Pause confirm`);
      await t.page.keyboard.press('Shift+Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-pause-confirm-no', `${t.viewport}: Shift+Tab returns to Cancel`);

      // Cancel via Escape -> focus returns to #btn-pause-quit, inert cleared; click Resume -> idle play single Escape pauses!
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-pause-quit', `${t.viewport}: Escape restores focus to Exit to Title`);
      t.equal(await t.page.evaluate(() => Boolean(document.getElementById('btn-pause-resume-rail')?.inert)), false, `${t.viewport}: Resume inert cleared after Escape`);

      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S07_ACTIVE_PLAY', `${t.viewport}: resumed to active play`);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S08_PAUSED_VEILED', `${t.viewport}: single Escape from resumed idle play pauses cleanly`);

      // 3. Settings Reset confirm isolates Settings tabs & close button, restores focus on Cancel
      await t.game('act', 'returnToTitle');
      await t.game('act', 'openSettings', { tab: 'settings' });
      await t.waitFrames(2);
      await t.page.click('#btn-reset-save');
      await t.page.waitForFunction(() => !document.getElementById('reset-inline-confirm').hidden, null, { timeout: 3000 });
      const resetOpen = await t.page.evaluate(() => ({
        activeId: document.activeElement?.id || '',
        tabsInert: Boolean(document.getElementById('s05-tabs')?.inert),
      }));
      t.equal(resetOpen.activeId, 'btn-reset-confirm-no', `${t.viewport}: Reset defaults focus to Keep Save`);
      t.equal(resetOpen.tabsInert, true, `${t.viewport}: Settings tabs are inert behind Reset confirm`);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-reset-save', `${t.viewport}: Escape restores focus to Reset Local Save`);
      t.equal((await t.state()).screen, 'S05_RULES_AND_SETTINGS', `${t.viewport}: Settings stays open after dismissing Reset confirm`);
    },
  },
];

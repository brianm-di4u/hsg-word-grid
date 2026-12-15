// Exercise the working page, including a real navigation across both save slots.
const board = {
  faces: ['Qu','A','R','T','S','E','Z','O','P','I','N','E','C','L','A','Y'],
  veinIndices: [1,10], seed: 1212,
};
export const tests = ['solo','rival','relaxed','quota'].map(scenario => ({
  name: 'Protected tray and covered exit · ' + scenario,
  url: 'index.html?quality=25d',
  viewports: scenario === 'solo' ? ['desktop','mobile'] : ['mobile'],
  async run(t) {
    t.page.setDefaultTimeout(4500);
    const mode = scenario === 'quota' ? 'solo' : scenario, page = t.page;
    const act = (...args) => t.game('act', ...args);
    const disk = () => page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1')));
    const ready = async () => {
      await page.waitForFunction(() => window.__game?.getState().dictReady);
      await act('freezeFx', true);
    };
    const title = () => page.waitForFunction(() => __game.getState().screen.startsWith('S02'));
    const save = async () => {
      await act('pause');
      await page.click('#btn-pause-save-exit');
    };
    await ready();
    await act('setForcedBoard', { ...board, mode });
    await act('tracePath', { path: [0,1,2,3,6], submit: true });
    if (mode === 'relaxed') for (let i=0; i<3; i++) await act('triggerGlint');
    await act('rotate',1);
    await t.game('step',200);
    if (mode !== 'relaxed') await act('setTimeRemaining',176400);
    await save();
    await title();
    const before = (await disk()).activeRun;
    t.equal(before.claimedPaths[0].path.join(), '0,1,2,3,6', 'parked route');
    if (mode === 'relaxed') t.equal(before.glintsLeft,0,'no glints left');
    t.log('parked', JSON.stringify(before));
    if (scenario === 'quota') {
      await page.click('#btn-continue-game');
      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k,v) {
          if (window.full) throw new DOMException('full','QuotaExceededError');
          set.call(this,k,v);
        };
        window.full = true;
      });
      await act('tracePath',{path:[8,9,10,11],submit:true});
      await save();
      t.expect((await t.state()).screen.startsWith('S08'), 'failure stays covered');
      await page.waitForSelector('#pause-inline-confirm');
      await t.shot('save-failure', { wait:false });
      t.equal((await disk()).activeRun.foundWords.join(),'QUARTZ','old save intact');
      await page.click('#btn-pause-confirm-no');
      await act('resume');
      t.equal((await t.state()).score,28,'unsaved route remains playable');
      await page.evaluate(() => { window.full = false; });
      await save();
      await title();
      t.equal((await disk()).activeRun.foundWords.join(),'QUARTZ,PINE','retry stores both');
    } else {
      await act('startDaily',{skipVeil:true});
      await act('pause');
      await page.click('#btn-pause-daily-save');
      await title();
      if (mode === 'solo') await t.shot('separate-choices', { wait:false });
      t.expect(!(await page.textContent('#continue-cta-meta')).includes('Daily'),'ordinary Continue identified separately');
      await page.click('#btn-daily-dig');
      await act('openSluice',{skipVeil:true});
      if (mode === 'solo') {
        await act('setTimeRemaining',100);
        await page.evaluate(() => { for(let i=0;i<15;i++) __game.step(100); });
      } else {
        await act('pause');
        await page.click('#btn-pause-daily-finish');
        await page.click('#btn-pause-confirm-yes');
      }
      await page.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
      t.equal((await disk()).dailyStreak.current,1,'one Daily result');
      t.equal(JSON.stringify((await disk()).activeRun),JSON.stringify(before),'Daily leaves independent tray intact');
      await act('returnToTitle');
      await act('startDaily',{skipVeil:true});
      t.expect((await t.state()).isPracticeDaily,'replay unranked');
      await act('finishRound',{immediateAssay:true});
      await act('returnToTitle');
      for (const id of ['btn-quick-dig','btn-quick-dig-5']) {
        await page.click('#'+id);
        await act('skipTumble');
        await act('returnToTitle');
        t.equal(JSON.stringify((await disk()).activeRun),JSON.stringify(before),'no implicit replacement');
      }
    }
    await page.reload();
    await ready();
    await page.click('#btn-continue-game');
    const resumed = await t.state();
    t.log('resumed',JSON.stringify([resumed.screen,resumed.mode,resumed.score,resumed.remainingMs,resumed.rotation]));
    t.equal(resumed.mode,mode,'restored mode');
    t.equal(resumed.score,scenario === 'quota' ? 28 : 19,'restored exact points');
    t.equal(resumed.rotation,before.rotation,'restored turn');
    if(mode === 'relaxed') t.equal(resumed.glintsRemaining,0,'exhaustion persists');
    else t.equal(resumed.remainingMs,before.remainingMs,'paused clock exact');
    await act('finishRound',{immediateAssay:true});
    t.equal((await disk()).activeRun,null,'matching tray retired');
  },
}));

// The browser writer is deliberately occupied while the Daily latch opens.
export const tests=[{
  name:'Daily admission is pending until the writer grants entry',
  viewports:['desktop'],url:'index.html?art=0',
  async run(t){
    const p=t.page;
    await p.waitForFunction(()=>window.__game?.getState().dictReady);
    await t.game('act','freezeFx',true);
    await p.click('#btn-daily-dig');
    await p.waitForFunction(()=>__game.getState().screen.startsWith('S06'));
    await p.evaluate(()=>new Promise(acquired=>{
      navigator.locks.request('hsg_word_grid_save_v1',()=>new Promise(release=>{
        window.releaseWriter=release;
        acquired();
      }));
    }));
    await p.click('#btn-s06-latch');
    const row=await p.evaluate(async()=>{
      const s=__game.getState();
      const step=__game.step(200);
      const blocked={screen:s.screen, pending:s.pendingStartAction,idle:__game.isIdle(),asyncStep:!!step?.then};
      window.releaseWriter();
      const settled=await step;
      return {blocked,after:scene(settled)};
      function scene(st){return {screen:st.screen,pending:st.pendingStartAction,practice:st.isPracticeDaily}}
    });
    t.log('writer',JSON.stringify(row));
    t.expect(row.blocked.screen.startsWith('S06') && row.blocked.pending && !row.blocked.idle,
      'the closed tray identifies a pending admission');
    t.expect(row.blocked.asyncStep && row.after.screen.startsWith('S07') && !row.after.pending && !row.after.practice,
      'advancing a frozen round waits for confirmed Daily ownership');
    await p.waitForFunction(()=>__game.getState().screen.startsWith('S07'));
    const saved=await p.evaluate(()=>JSON.parse(localStorage.hsg_word_grid_save_v1).dailyInProgress);
    t.expect(saved?.startDate && saved.ruleset==='quartz','one dated Quartz checkpoint');
  }
}];

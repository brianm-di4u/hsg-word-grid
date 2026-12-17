const fixed = ['Qu','A','R','T','S','E','Z','O','P','I','N','E','C','L','A','S'];
const five = ['Qu','A','R','T','D','S','E','Z','O','B','P','I','N','E','G','C','L','A','S','U','H','F','V','O','W'];

export const tests = ['high','25d'].map(quality=>({
  name:'Turn preserves the focused letter and its next Space '+quality, url:'index.html?quality='+quality,
  async run(t) {
    const p=t.page, press=key=>p.keyboard.press(key), act=(...args)=>t.game('act',...args);
    if (t.viewport==='mobile') await p.setViewportSize({width:320,height:568});
    await p.waitForFunction(()=>window.__game?.getState().dictReady);
    await act('freezeFx',true);
    await p.evaluate(()=>{
      window.turnFocusKeys=[];
      document.addEventListener('keydown',e=>queueMicrotask(()=>window.turnFocusKeys.push([e.key,e.defaultPrevented])));
    });
    const setup=async (n=4)=>{
      if ((await t.state()).activeChain.length) await press('Escape');
      await act('setForcedBoard',{faces:n===4?fixed:five,gridSize:n,seed:42,veinIndices:n===4?[1,10]:[1,12]});
      await t.waitFrames(2);
      t.expect(!(await t.state()).activeChain.length,'fresh round with empty chain');
      await press('Control+Home');
    };
    const inspect=async label=>{
      const sample=await p.evaluate(()=>{
        const s=window.__game.getState(), a=document.activeElement;
        const all=[...document.querySelectorAll('[role=gridcell]')];
        const tabs=all.filter(e=>e.tabIndex===0);
        return {active:a.id,logical:a.dataset.logicalIndex,visual:all.indexOf(a),tab:tabs.map(e=>all.indexOf(e)),
          focused:a.matches(':focus-visible'),name:a.ariaLabel,turn:s.rotation,shown:s.presentedRotation,engine:s.renderer,
          moving:s.rotating,path:s.activeChain,word:s.activeWord,score:s.score,ms:s.remainingMs,bounds:a.getBoundingClientRect().toJSON(),
          keys:window.turnFocusKeys.splice(0),ledger:s.claimedPaths};
      });
      const ax=await p.locator(':focus').count() ? await p.locator(':focus').ariaSnapshot() : '(unfocused document)';
      t.log(label,JSON.stringify({...sample,ax}));
      if (sample.logical && sample.name) t.expect(ax.includes(sample.name),'accessible name exposed for '+label);
      return sample;
    };
    const active=(r,logical,v,label)=>{
      t.expect(r.focused && r.logical===String(logical) && r.visual===v && String(r.tab)===String(v),label+' focus '+r.visual+' tab '+r.tab+' logical '+r.logical);
      t.expect(Math.min(r.bounds.width,r.bounds.height)>=44,label+' visible target');
    };
    for (const n of [4,5]) for (const motion of ['auto','full','reduced']) {
      await act('setMotion',motion);
      for (const [key,v] of [[']',2*n-1],['[',(n-2)*n],['Alt+ArrowRight',2*n-1],['Alt+ArrowLeft',(n-2)*n]]) {
        const label=[n,motion,key].join('/');
        await setup(n);
        await press('Space'); await press('ArrowRight');
        active(await inspect(label+' before'),1,1,'before');
        await press(key);
        const during=await inspect(label+' turn');
        active(during,1,v,label+' turn');
        await t.game('step',350);
        const after=await inspect(label+' rest');
        active(after,1,v,label+' rest');
        t.expect(after.name?.startsWith('A,') && after.name.endsWith('row '+(Math.floor(v/n)+1)+' col '+(v%n+1)),'A announced at accepted slot');
        t.expect(after.engine===(quality==='25d'?'canvas25d':'webgl3d') && !after.moving,'requested engine settled');
        if (key===']' && motion==='full') await t.shot('held-'+quality+'-'+n,{wait:false});
        await press('Space');
        const picked=await inspect(label+' pick');
        t.expect(String(picked.path)==='0,1' && picked.word==='QUA' && !picked.score,'Space appends A once');
        t.expect(picked.ms===after.ms,'Space preserves the clock');
        await press('Backspace');
        t.expect(String((await t.state()).activeChain)==='0','undo only A');
        if (motion==='reduced' && (key===']' || key==='[')) {
          const positions=[1,2*n-1,n*n-2,(n-2)*n];
          for (let k=2;k<=4;k++) {
            await press(key);
            await t.game('step',200);
            const pos=positions[(key===']'?k:4-k)%4];
            active(await inspect(label+' quarter '+k),1,pos,label+' next');
            await press('Space');
            t.expect(String((await t.state()).activeChain)==='0,1','Space follows A through all quarters');
            await press('Backspace');
          }
        }
      }
    }
    await act('setMotion','full');
    await setup();
    await press('Home'); await press('Space'); await press('ArrowRight');
    for (let turn=0;turn<3;turn++) {
      if (turn) await t.game('step',45);
      await press(']');
    }
    for (let elapsed=0;elapsed<900;elapsed+=200) await t.game('step',Math.min(200,900-elapsed));
    const triple=await inspect('three rights settled');
    active(triple,1,8,'rapid turn');
    t.expect(triple.shown===3 && !triple.moving,'three rights present the third quarter');
    const mismatches=await p.evaluate(()=>{
      const g=document.querySelector('[role=grid]').getBoundingClientRect();
      return [...document.querySelectorAll('[role=gridcell]')].filter(el=>{
        const r=el.getBoundingClientRect();
        return __game.pickCell(r.left+r.width/2-g.left,r.top+r.height/2-g.top)!==Number(el.dataset.logicalIndex);
      }).map(el=>el.dataset.logicalIndex);
    });
    t.equal(mismatches.length,0,'settled hit tests and all named cells agree before the next key');
    await press('Space');
    t.expect(String((await t.state()).activeChain)==='0,1','rapid turn preserves the pending letter');
    await act('setMotion','reduced');
    await setup();
    await press('ArrowRight'); await press(']'); await t.game('step',350);
    const slot=await inspect('empty');
    active(slot,8,1,'empty');
    t.expect(slot.name.startsWith('P,'),'visual slot now P');
    await setup();
    await press('Space');
    await p.focus('#btn-rotate-cw'); await press('Enter'); await t.game('step',350);
    const external=await inspect('external');
    t.expect(external.active==='btn-rotate-cw' && String(external.path)==='0','Rotate keeps focus and selection');
    await setup();
    await p.focus('#btn-rotate-cw');
    await p.keyboard.type('quartz');
    const typed=await inspect('typed');
    t.expect(typed.visual>=0,'typed selection owns keyboard');
    await press('Enter');
    const claimed=await inspect('banked');
    t.expect(claimed.score===19 && !claimed.path.length && claimed.turn===0 && claimed.ledger.length===1,'one claim, no accidental turn');
    await setup();
    await p.keyboard.type('quartz'); await press('Tab');
    t.expect((await inspect('single Tab')).visual===-1,'one route allows native traversal');
    await setup();
    await p.keyboard.type('quartz'); await press('Shift+Tab');
    t.expect((await inspect('single reverse')).visual===-1,'one route allows reverse traversal');
    await setup();
    await p.keyboard.type('pine');
    const first=await inspect('first');
    await press('Tab');
    const next=await inspect('alternate');
    await press('Shift+Tab');
    const back=await inspect('restored');
    t.expect(String(first.path)!==String(next.path) && String(first.path)===String(back.path),'alternate cycles both ways');
    await press('Escape'); await press('Tab');
    t.expect((await inspect('after Escape')).visual===-1,'Escape then Tab leaves grid');
  }
}));

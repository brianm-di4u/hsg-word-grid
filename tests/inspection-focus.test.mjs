// A seed with 352 words, including QUARTZ on 0,1,2,3,7. Show All replaces a focused button.
const faces='Qu A R T D S E Z O B P I N E G C L A S U H F V O W'.split(' ');
export const tests=['high','25d'].map(quality=>({
  name:'Inspection focus survives selection, Show All and Lookup '+quality,
  url:'index.html?quality='+quality,viewports:['mobile'],
  async run(t) {
    const p=t.page,act=(...a)=>t.game('act',...a);
    await p.setViewportSize({width:320,height:568});
    await p.waitForFunction(()=>window.__game?.getState().dictReady);
    await t.game('backGuard',{android:true});
    await act('setMotion','reduced');
    await act('freezeFx',true);
    const press=async sel=>{
      await p.focus(sel);
      await p.keyboard.press('Enter');
      await t.waitFrames(1);
    };
    const capture=async label=>{
      const row=await p.evaluate(()=>{
        const a=document.activeElement, list=document.getElementById('assay-word-list');
        const b=a.getBoundingClientRect();
        let L=0,T=0,R=innerWidth,B=innerHeight;
        for (let el=a.parentElement;el;el=el.parentElement) {
          const s=getComputedStyle(el), r=el.getBoundingClientRect();
          if (s.overflowY!=='visible') {T=Math.max(T,r.top); B=Math.min(B,r.bottom);}
          if (s.overflowX!=='visible') {L=Math.max(L,r.left); R=Math.min(R,r.right);}
        }
        return {focus:a.id||a.tagName,word:a.dataset.word,chosen:a.ariaCurrent,box:b.toJSON(),clip:[L,T,R,B],
          visible:a.isConnected&&a!==document.body&&a.matches(':focus-visible')&&a.checkVisibility()&&
            b.width>=44&&b.height>=44&&b.left>=L&&b.right<=R&&b.top>=T&&b.bottom<=B,
          listTop:list.scrollTop,rows:list.querySelectorAll('[data-word]').length,screen:__game.getState().screen,
          selected:list.querySelector('[aria-current=true]')?.dataset.word};
      });
      const tree=await p.locator(':focus').count() ? await p.locator(':focus').ariaSnapshot() : '(unfocused document)';
      t.log(label,JSON.stringify({...row,tree:tree.slice(0,220)}));
      t.expect(row.visible,'visible keyboard focus at '+label);
      return row;
    };
    for (const claimed of [false,true]) {
      await act('setForcedBoard',{faces,gridSize:5,seed:42,veinIndices:[1,12]});
      if (claimed) {
        await p.keyboard.type('quartz'); await p.keyboard.press('Enter');
        t.expect((await t.state()).score>0,'earned QUARTZ');
      }
      await act('finishRound',{immediateAssay:true});
      // Let the virtual post-expiry key guard complete before new input.
      for(let ms=1500;ms>0;ms-=200) await t.game('step',Math.min(200,ms));
      if ((await t.state()).screen.startsWith('S10')) await press('#btn-s10-inspect');
      const first=await capture('first '+claimed);
      t.expect(first.screen.startsWith('S11'),'entered inspection');
      await t.shot('inspection-'+quality+'-'+claimed,{wait:false});
      await press('#ftab-all');
      await press('.assay-word-row[data-word="QUARTZ"]');
      const chosen=await capture('select '+claimed);
      t.expect(chosen.word==='QUARTZ' && chosen.chosen==='true','focused selected row');
      await t.shot('row-'+quality+'-'+claimed,{wait:false});
      t.equal(chosen.rows,120,'paginated');
      await press('#btn-assay-show-all');
      const more=await capture('more '+claimed);
      t.expect(more.rows===352 && more.selected==='QUARTZ','list expanded with same selection');
      await press('#btn-assay-wordcheck-mini');
      await p.waitForFunction(()=>!document.querySelector('#sheet-wordcheck').hidden);
      await p.keyboard.press('Escape');
      await p.waitForFunction(()=>document.querySelector('#sheet-wordcheck').hidden);
      const back=await capture('return '+claimed);
      t.expect(back.listTop===more.listTop && back.selected==='QUARTZ' && back.focus==='btn-assay-wordcheck-mini','Lookup returns to opener and preserves list');
      await t.shot('returned-'+quality+'-'+claimed,{wait:false});
    }
  },
}));

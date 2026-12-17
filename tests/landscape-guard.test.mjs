// Compact Android orientation changes with asymmetric system strips.
const sizes = [[320,568],[568,320],[667,320],[863,256],[915,412],[320,568]];
const board5 = ['D','I','S','Qu','A','C','I','F','I','L','A','T','I','O','N','P','I','N','E','S','A','X','Y','Z','B'];
const board4 = ['Qu','A','R','T','S','E','Z','O','P','I','N','E','C','L','A','S'];

function measure() {
  const root = document.documentElement;
  const side = id => Math.max(32, parseFloat(root.style.getPropertyValue('--'+id)));
  const minL = side('sl-i'), minR = side('sr');
  const state = window.__game.getState();
  const targets = [], bad = [];
  const visible = el => el.checkVisibility() && !el.closest('[hidden],[inert]');
  const controls = document.querySelectorAll('button,input,select,a[href],#tray-wrap');
  const cells = [];
  for (const el of controls) {
    if (!visible(el)) continue;
    const {left,top,right,bottom,width,height} = el.getBoundingClientRect();
    const id = el.id || el.className || el.tagName;
    let L=left, R=right, T=top, B=bottom, scroll = false;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const css = getComputedStyle(p), r = p.getBoundingClientRect();
      if (css.overflowX !== 'visible') { L=Math.max(L,r.left); R=Math.min(R,r.right); }
      if (css.overflowY !== 'visible') {
        if (/auto|scroll/.test(css.overflowY) && p.scrollHeight > p.clientHeight) scroll = true;
        T=Math.max(T,r.top); B=Math.min(B,r.bottom);
      }
    }
    const row = [id,left,innerWidth-right,top,width,height,R-L,B-T,scroll];
    targets.push(row);
    if (el.getAttribute('role') === 'gridcell') cells.push(el);
    if (left < minL || innerWidth-right < minR || Math.min(width,height,R-L)<44 ||
        (!scroll && (top<0 || bottom>innerHeight || B-T<44))) bad.push(row);
  }
  const turn = document.getElementById('btn-rotate-ccw');
  let spacing;
  if (visible(turn)) {
    const rect = id => document.getElementById(id).getBoundingClientRect();
    spacing = Math.min(...['btn-rotate-ccw','btn-rotate-cw'].flatMap(a => ['btn-mute','btn-pause'].map(b => {
      const A=rect(a),B=rect(b);
      return Math.max(A.left-B.right,B.left-A.right,A.top-B.bottom,B.top-A.bottom);
    })));
    if (spacing<16) bad.push(['turn spacing',spacing]);
  }
  const grid = document.querySelector('[role=grid]').getBoundingClientRect();
  if (state.screen.startsWith('S07') || state.screen.startsWith('S11')) {
    for (const el of cells) {
      const r = el.getBoundingClientRect(), idx=Number(el.dataset.logicalIndex);
      for (const x of [-21.5,21.5]) for (const y of [-21.5,21.5]) {
        const pick=window.__game.pickCell(r.x+r.width/2-grid.left+x,r.y+r.height/2-grid.top+y);
        if (pick!==idx) bad.push(['corner',idx,x,y,pick]);
      }
    }
    if (cells.length!==state.gridSize**2) bad.push(['cells',cells.length]);
  }
  return {w:innerWidth,h:innerHeight,minL,minR,screen:state.screen,hand:root.dataset.hand,engine:state.renderer,
    angle:state.rotation,score:state.score,chain:state.activeChain,focus:document.activeElement.id,spacing,
    overflow:root.scrollWidth-innerWidth,targets,bad};
}

export const tests = ['high','25d'].map(quality=>({
  name:'Landscape safe strips with a pending word '+quality,
  viewports:['mobile'], url:'index.html?quality='+quality,
  async run(t) {
    const p=t.page, act=(...args)=>t.game('act',...args);
    await p.waitForFunction(()=>window.__game?.getState().dictReady);
    await act('freezeFx',true);
    await act('setMotion','reduced');
    const sample=async (label,hand) => {
      const r=await p.evaluate(measure);
      t.log(label,JSON.stringify(r));
      t.expect(r.engine===(quality==='25d'?'canvas25d':'webgl3d'),quality+' active');
      t.expect(!r.bad.length && r.overflow<=0,label+' '+hand+' '+r.w+' '+r.screen+' '+JSON.stringify(r.bad.slice(0,3)));
      return r;
    };
    for (const hand of ['left','right']) for (const n of [5,4]) {
      const resize=async ([w,h])=>{
        await p.setViewportSize({width:w,height:h});
        await p.evaluate(({w,h,hand})=>{
          const outer=w>h?40:0, insets=[h===256?0:6,hand==='left'?outer:12,h===256?0:8,hand==='right'?outer:12];
          for (const [i,k] of ['st','sr','sb','sl-i'].entries()) document.documentElement.style.setProperty('--'+k,insets[i]+'px','important');
          window.__game.backGuard({android:true});
          window.dispatchEvent(new Event('resize'));
        },{w,h,hand});
        await t.waitFrames(2);
      };
      await act('returnToTitle');
      await resize(sizes[0]);
      await act('setUiScale',n===4?1.15:1.3);
      await act('setHandedness',hand);
      await act('setForcedBoard',{faces:n===5?board5:board4,gridSize:n,mode:'solo',veinIndices:n===5?[3,14]:[1,10],seed:42});
      await act('tracePath',{path:n===5?[15,16,17,18]:[8,9,10,11],submit:true});
      await t.game('step',700);
      const claim=(await t.state()).score;
      t.expect(claim>0,'PINE banked');
      await p.locator('[role=gridcell][data-logical-index="0"]').tap();
      await t.game('step',250);
      for (let i=0;i<3;i++) {
        await p.locator('#btn-rotate-cw').tap();
        await t.game('step',350);
      }
      for (const size of sizes) {
        await resize(size);
        const r = await sample('held',hand);
        t.expect(r.angle===3 && r.score===claim && String(r.chain)==='0','chain, turn and ledger survive '+size);
        if (size[0]===568 && n===5) await t.shot('turn-'+quality+'-'+hand,{wait:false});
      }
      await act('finishRound',{immediateAssay:true}); await t.game('step',1500);
      if ((await t.state()).screen.startsWith('S10')) await act('toggleAssayView');
      await t.game('step',400);
      for (const size of sizes.slice(1,5)) {
        await resize(size);
        const r = await sample('inspection',hand);
        t.expect(r.screen.startsWith('S11'),'inspection entered');
        if (size[0]===568 && n===5) await t.shot('review-'+quality+'-'+hand,{wait:false});
      }
    }
  }
}));

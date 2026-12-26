// The virtual clock controls turn boundaries. Chromium owns the real contacts.
export const tests = ['25d','high'].map(quality => ({
  name: 'Owned turn contact ' + quality,
  url: 'index.html?quality=' + quality,
  viewports: ['mobile','desktop'],
  async run(t) {
    const page = t.page;
    await page.waitForFunction(() => window.__game?.getState().dictReady);
    const cdp = await page.context().newCDPSession(page);
    const act = (...args) => t.game('act', ...args);
    await act('freezeFx', true);
    await act('setMotion', 'full');
    const tick = ms => t.game('step',ms);
    const turn = () => act('rotate', 1);
    const touch = (type, id, pos) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: pos ? [{ id, x: pos.x, y: pos.y, radiusX: 2, radiusY: 2, force: 1 }] : [],
    });
    const cell = idx => page.evaluate(idx => {
      const r = document.querySelector('[role=grid]').getBoundingClientRect();
      const c = window.__game.getLayoutMetrics().cellRects.find(v => v.logicalIdx === idx);
      return { x: r.left + c.cx, y: r.top + c.cy, logical: c.logicalIdx, size: c.size };
    },idx);
    const log = async label => {
      const sample = await page.evaluate(() => {
        const g = window.__game, s = g.getState();
        return { engine: s.renderer, ms: s.elapsedMs, angle: s.thetaRad, shown: s.presentedRotation,
          moving: s.rotating, owner: s.activePointerId, chain: s.activeChain, word: s.activeWord,
          events: window.turnEvents.splice(0),
          cues: g.getAudioLog().filter(e => /tray_rotate|trace_step/.test(e.event)).map(e => [e.event,e.tMs]) };
      });
      t.log(label, JSON.stringify(sample));
      return sample;
    };
    for (const kind of ['cancel','lost','outside','double','reduced']) {
      await act('setMotion', kind === 'reduced' ? 'auto' : 'full');
      await act('setForcedBoard',{ mode: 'solo', seed: 42, gridSize: 4,
        faces: ['Qu','A','R','T','S','E','Z','O','P','I','N','E','C','L','A','S'], veinIndices:[1,10] });
      await act('setTapOnly',kind === 'outside');
      await t.waitFrames(2);
      await page.evaluate(() => {
        window.__game.clearAudioLog();
        const grid = document.querySelector('[role=grid]');
        window.turnEvents = [];
        if (grid.dataset.logging) return;
        grid.dataset.logging = '1';
        for (const type of ['pointerdown','pointerup','pointercancel','gotpointercapture','lostpointercapture']) {
          grid.addEventListener(type, e => window.turnEvents.push([type,e.pointerId,grid.hasPointerCapture(e.pointerId),
            e.clientX,e.clientY,e.timeStamp]));
        }
      });
      const doubled = kind === 'double' || kind === 'reduced';
      await turn();
      if (doubled) { await tick(45); await turn(); await tick(115); }
      await tick(110);
      const idx = doubled ? 15 : 12, point = await cell(idx);
      t.log(kind,JSON.stringify(point));
      await touch('touchStart',11,point);
      const held = await log(kind + ':down');
      t.expect(held.owner != null && held.moving, 'captured the visible letter before rest');
      if (kind === 'double' || kind === 'cancel') await t.shot('turn-' + quality + '-' + kind,{wait:false});
      if (kind === 'cancel') await touch('touchCancel',11);
      else {
        if (kind === 'lost') {
          await touch('touchMove',11,{x:point.x + 1,y:point.y});
          await page.evaluate(() => {
            const grid = document.querySelector('[role=grid]');
            grid.releasePointerCapture(window.__game.getState().activePointerId);
          });
          await touch('touchMove',11,{x:point.x + 2,y:point.y});
        }
        if (kind === 'outside') {
          await touch('touchMove',11,{x:1,y:1});
        }
        await touch('touchEnd',11);
      }
      await log(kind + ':release');
      if (kind === 'reduced') {
        await page.emulateMedia({reducedMotion:'reduce'});
        await page.waitForFunction(() => !window.__game.getState().rotating, null, {timeout:t.gpu?3000:12000});
      } else await tick(50);
      const landed = await log(kind + ':stop');
      t.expect(landed.owner == null && !landed.moving, 'no held input at rest');
      if (kind === 'cancel' || kind === 'lost') {
        t.equal(landed.chain.length,0,'no touch replay');
        await touch('touchStart',22,await cell(8));
        await touch('touchEnd',22);
        t.equal((await log('fresh')).chain.join(','),'8','first new touch works');
      } else {
        t.equal(landed.chain.join(','),String(idx),'one intended letter by the stop');
        await turn(); await tick(160);
        t.equal((await log('third')).chain.join(','),String(idx),'no delayed duplicate');
      }
      if (kind === 'reduced') await page.emulateMedia({reducedMotion:'no-preference'});
      await act('tracePath', {path:[]});
    }
    await cdp.detach();
  },
}));

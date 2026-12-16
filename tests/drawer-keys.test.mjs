async function ready(t) {
  if (t.viewport === 'mobile') await t.page.setViewportSize({width:320, height:568});
  await t.page.waitForFunction(() => window.__game.getState().dictReady);
  await t.game('act', 'setMotion', 'reduced');
}

async function tabTo(page, id, backwards = false) {
  for (let n = 0; n < 20; n++) {
    if (await page.evaluate(() => document.activeElement.id) === id) return;
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab');
  }
  throw Error('Tab did not reach ' + id);
}

async function open(page) {
  await tabTo(page, 'btn-more-modes');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.id.startsWith('mtab-'));
}

async function trace(t, key, id) {
  const page = t.page;
  await page.keyboard.press(key);
  const row = await page.evaluate(() => {
    const e = document.activeElement, group = e.closest('[role=radiogroup]');
    const bounds = el => {
      const {left, top, right, bottom} = el.getBoundingClientRect();
      return [left, top, right, bottom];
    };
    const radios = [...group.querySelectorAll('[role=radio]')];
    return {focus:e.id, checked:radios.filter(r => r.ariaChecked === 'true').map(r => r.id),
      tab:radios.filter(r => r.tabIndex === 0).map(r => r.id), clicks:window.drawerClicks.splice(0),
      ring:e.matches(':focus-visible') && getComputedStyle(e).outlineStyle === 'solid',
      bounds:bounds(e), clip:bounds(e.closest('.sheet__body'))};
  });
  const ax = await page.locator('#' + row.focus).ariaSnapshot();
  t.log(JSON.stringify({key, ...row, ax}));
  t.equal(row.focus, id, key + ' moves focus to ' + id);
  for (const k of ['checked','tab','clicks']) t.equal(row[k].join(), id, k + ' only ' + id);
  t.expect(row.ring && ax.includes('[checked]') && ax.includes('radio "'), 'Named, checked radio with visible ring');
  const [l,y,r,b] = row.bounds, [L,Y,R,B] = row.clip;
  t.expect(l >= L+4 && y >= Y+4 && r <= R-4 && b <= B-4, 'Entire focus outline inside scrollport at ' + id);
}

export const tests = [{
  name:'More Modes radio movement, activation and scroll reveal',
  async run(t) {
    await ready(t);
    const p = t.page;
    await open(p);
    await p.evaluate(() => {
      window.drawerClicks = [];
      document.querySelector('#sheet-modes').addEventListener('click', e => window.drawerClicks.push(e.target.id));
    });
    for (const [prefix, start, last, first] of [['grid',4,5,4],['dur',180,300,120]]) {
      const id = 'opt-' + prefix + '-';
      await tabTo(p, id + start);
      // Reproduce a scrolled-away selection before roving to the next option.
      await p.locator('#sheet-modes .sheet__body').evaluate(el => el.scrollTop = 0);
      await trace(t, 'End', id + last);
      await t.shot('drawer-' + prefix + '-end');
      await trace(t, 'ArrowRight', id + first);
      await trace(t, 'ArrowUp', id + last);
      await trace(t, 'Home', id + first);
      await trace(t, 'ArrowLeft', id + last);
      await trace(t, 'ArrowDown', id + first);
    }
    await tabTo(p,'opt-grid-4',true);
    await p.keyboard.press('Escape');
    t.equal(await p.evaluate(() => document.activeElement.id),'btn-more-modes','Escape restores opener');
  },
}];

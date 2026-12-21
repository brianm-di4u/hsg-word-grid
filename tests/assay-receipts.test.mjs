const fixture = {
  faces: ['Qu','A','R','T','S','E','Z','O','P','I','N','E','C','L','A','S'],
  veinIndices: [1,10], mode: 'rival', rivalId: 'vance', durationSec: 180, seed: 42,
};

async function advance(t, ms) {
  await t.page.evaluate(ms => {
    while (ms > 0) { const dt = Math.min(ms, 200); window.__game.step(dt); ms -= dt; }
  }, ms);
}

async function receipt(t, beat) {
  const sample = await t.page.evaluate(() => {
    const g = window.__game, s = g.getState(), seal = document.querySelector('#rival-outcome-seal');
    return {
      renderer: s.renderer, screen: s.screen, muted: s.muted, timing: s.ceremony, rank: s.rank,
      score: s.rivalSettlement, ids: s.unlockedSpecimens, ledger: s.specimensCollected,
      focus: document.activeElement.id, seal: seal.textContent, outcome: seal.dataset.outcome,
      status: seal.getAttribute('role'), rows: document.querySelector('#beat1b-list').textContent,
      cues: g.getAudioLog().filter(x => /specimen_card_flip|assay_outcome|strike_tick/.test(x.event))
        .map(x => [x.event, x.tMs, x.gain, x.muted]),
      cards: [...document.querySelectorAll('.specimen-unlock-card')].map(c =>
        [c.querySelector('strong')?.textContent, c.className, c.getBoundingClientRect().width,
          c.offsetWidth, getComputedStyle(c).transform, c.getAnimations().map(a => a.currentTime)]),
    };
  });
  t.log(beat, JSON.stringify(sample));
  return sample;
}

export const tests = ['high','25d'].map(quality => ({
  name: 'Rival receipts and rematch guard ' + quality,
  url: 'index.html?quality=' + quality,
  viewports: ['desktop','mobile'],
  async run(t) {
    const phone = t.viewport === 'mobile', page = t.page;
    await page.waitForFunction(() => window.__game?.getState().dictReady);
    const act = (...args) => t.game('act', ...args);
    await act('freezeFx', true);
    for (const delay of [40,250,610,'normal','reduced','auto','mute','inspect','rematch']) {
      const reduced = delay === 'reduced';
      if (phone) await page.setViewportSize({ width: delay === 40 ? 320 : 430, height: 844 });
      await act('setMotion', reduced ? 'reduced' : delay === 'auto' ? 'auto' : 'full');
      await act('setMute', delay === 'mute');
      await act('setForcedBoard', fixture);
      await t.waitFrames(2);
      if (delay === 40 && phone) {
        const points = await page.evaluate(() => {
          const r = document.querySelector('[role=grid]').getBoundingClientRect();
          return window.__game.getLayoutMetrics().cellRects.map(c => [r.left+c.cx, r.top+c.cy]);
        });
        for (const i of [0,1,2,3,6,6,8,9,10,11,11]) await t.tap(points[i]);
      } else if (delay === 40) {
        for (const word of ['quartz','pine']) { await page.keyboard.type(word); await page.keyboard.press('Enter'); }
      } else {
        for (const word of ['QUARTZ','PINE']) await act('typeWord', { word, submit: true });
      }
      t.equal((await t.state()).score, 28, 'two words banked');
      await t.game('clearAudioLog');
      await act('setTimeRemaining', 100);
      await advance(t, 100);
      await advance(t, reduced ? 180 : 650);
      const first = await receipt(t, delay + ':first');
      t.equal(first.outcome, reduced ? 'loss' : 'pending', 'no stale result');
      if (delay === 'normal') {
        await advance(t,90);
        await receipt(t,'+90');
        await advance(t,130);
        await receipt(t,'+220');
      }
      if (typeof delay === 'number') {
        await advance(t, delay);
        if (phone) await page.tap('#btn-beat1-skip',{timeout:15000});
        else if (delay === 250) await page.click('#btn-beat1-skip',{timeout:15000});
        else await page.keyboard.press(delay === 40 ? 'Enter' : 'Space');
        await page.evaluate(() => document.getElementById('btn-assay-replay').click());
      }
      if (delay === 'auto') {
        await advance(t,40);
        await page.emulateMedia({ reducedMotion:'reduce' });
        await page.waitForFunction(() => window.__game.getState().ceremony.idle, null, {timeout:15000});
        await page.emulateMedia({ reducedMotion:'no-preference' });
      }
      if (delay === 'inspect') {
        await advance(t,40);
        await act('toggleAssayView');
        await act('toggleAssayView');
      }
      if (delay === 'rematch') {
        await page.evaluate(() => document.getElementById('btn-assay-replay').click());
        await advance(t, 2400);
        const replay = await t.state();
        t.expect(replay.ceremony.idle && !replay.rivalSettlement, 'direct rematch owns no old tasks');
        t.log('rematch', JSON.stringify(replay.ceremony));
        continue;
      }
      if (delay === 'normal' || delay === 'mute') await advance(t,2200);
      const end = await receipt(t, delay + ':end');
      t.expect(end.timing.idle && !end.timing.pending && end.outcome === 'loss' && end.status === 'status', 'one accessible loss');
      t.expect(end.score?.playerNetScore === 9 && end.score?.rivalNetScore === 470, 'correct net');
      t.expect(end.cards.length === 2 && end.cards.every(c => c[2] > 0 && Math.abs(c[2]-c[3]) < 1), 'two full faces');
      t.expect(end.ids.length === 2 && end.ledger >= 2 && end.rows.includes('QUARTZ'), 'contested specimen kept');
      if (delay === 40 || delay === 250 || delay === 'normal') {
        await page.evaluate(() => document.querySelector('#assay-specimen-box').scrollIntoView({block:'center'}));
        await t.waitFrames(2);
        await t.shot('receipt-' + quality + '-' + delay, {wait:false});
      }
      await advance(t,2500);
      t.equal((await receipt(t,delay + ':late')).cues.length,end.cues.length,'no delayed cues');
    }
  },
}));

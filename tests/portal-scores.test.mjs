// W2-B02 (W1-S2-04) Browser Regression: Same-origin iframe parent mock for hsg-scores-v1,
// 2-action More Modes -> High Scores flow, >=44px controls on 320px/360px/desktop,
// Solo, Rival (playerNetScore, hidden while pending), Official vs Practice Daily,
// Relaxed exclusion, Copy Daily isolation, retry runId reuse, and standalone isolation.

async function mountMockParent(page, childUrl) {
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden">
    <iframe id="game-frame" src="${childUrl}" style="width:100vw;height:100vh;border:0;display:block"></iframe>
    <script>
      window.__msgs = [];
      window.__autoReady = false;
      window.addEventListener('message', (e) => {
        if (e.data && e.data.channel === 'hsg-scores-v1') {
          window.__msgs.push({ origin: e.origin, data: e.data });
          if (window.__autoReady && e.data.type === 'hello') {
            e.source.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' }, location.origin);
          }
        }
      });
    </script>
  </body></html>`, { waitUntil: 'load' });
  const child = page.frames().find((f) => f !== page.mainFrame());
  await child.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
  await child.evaluate(() => { window.__game.act('freezeFx', true); });
  return { child, frame: page.frameLocator('#game-frame') };
}

export const tests = [
  {
    name: 'W1-S2-04 portal-scores: framed handshake, spoofing, 2-action open, Solo/Rival net/Daily share, exclusions & standalone',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      const baseUrl = t.page.url();

      // 1. Standalone non-framed localhost keeps all hosted controls hidden
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      const standalone = await t.page.evaluate(() => ({
        openHidden: document.getElementById('btn-high-scores').hidden,
        drawerHidden: document.getElementById('btn-drawer-scores').hidden,
        linkHidden: document.getElementById('link-high-scores').hidden,
        shareHidden: document.getElementById('btn-share-score').hidden,
      }));
      t.equal(standalone.openHidden && standalone.drawerHidden && standalone.linkHidden && standalone.shareHidden, true, `[${t.viewport}] standalone hides all hosted controls`);

      // 2. Same-origin iframe host: verify 1 hello, spoofed ready rejected, valid ready enables >=44px controls
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      const { child, frame } = await mountMockParent(t.page, baseUrl);
      await t.page.waitForFunction(() => window.__msgs.length === 1);
      const hello = await t.page.evaluate(() => window.__msgs[0]);
      t.equal(hello.data.type, 'hello', `[${t.viewport}] child emits hello`);
      t.equal(hello.data.game, 'word-grid', `[${t.viewport}] hello targets word-grid`);

      // Spoofed ready (wrong channel & wrong game) ignored
      await t.page.evaluate(() => {
        const cw = document.getElementById('game-frame').contentWindow;
        cw.postMessage({ channel: 'wrong', game: 'word-grid', type: 'ready' }, location.origin);
        cw.postMessage({ channel: 'hsg-scores-v1', game: 'other', type: 'ready' }, location.origin);
      });
      await t.waitFrames(2);
      t.equal(await child.evaluate(() => document.getElementById('btn-high-scores').hidden), true, `[${t.viewport}] spoofed ready stays hidden`);

      // Valid ready (sent twice) unlocks controls idempotently
      await t.page.evaluate(() => {
        const cw = document.getElementById('game-frame').contentWindow;
        cw.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' }, location.origin);
        cw.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' }, location.origin);
      });
      await child.waitForFunction(() => !document.getElementById('btn-high-scores').hidden);

      const titleGeo = await child.evaluate(() => {
        const r1 = document.getElementById('btn-high-scores').getBoundingClientRect();
        return { h: Math.round(r1.height), overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
      });
      t.expect(titleGeo.h >= 44, `[${t.viewport}] #btn-high-scores height >= 44px (${titleGeo.h})`);
      t.equal(titleGeo.overflowX, false, `[${t.viewport}] Title zero horizontal overflow with High Scores`);

      // 3. 2-action flow from Title: More Modes -> High Scores emits 1 open, returns focus on valid closed
      await frame.locator('#btn-more-modes').click();
      await child.waitForFunction(() => __game.getState().screen === 'S03_MODE_RIVAL_DRAWER');
      const drawerH = await child.evaluate(() => Math.round(document.getElementById('btn-drawer-scores').getBoundingClientRect().height));
      t.expect(drawerH >= 44, `[${t.viewport}] #btn-drawer-scores height >= 44px (${drawerH})`);
      await frame.locator('#btn-drawer-scores').click();
      await frame.locator('#btn-drawer-scores').click(); // double-click while open ignored
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'open').length === 1);
      t.equal(await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'open').length), 1, `[${t.viewport}] double click emits exactly 1 open`);

      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });
      await t.waitFrames(2);
      t.equal(await child.evaluate(() => document.activeElement?.id), 'btn-drawer-scores', `[${t.viewport}] closed restores focus to #btn-drawer-scores`);
      await frame.locator('#btn-s03-close').click();
      await child.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');

      // 4. Real Timed Solo finish: zero auto-share, explicit Share Score sends allowlisted payload, retry reuses runId
      await frame.locator('#btn-quick-dig').click();
      await child.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await child.evaluate(() => {
        for (let i = 0; i < 6; i++) __game.step(200);
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      await child.waitForFunction(() => !document.getElementById('btn-share-score').hidden);
      t.equal(await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length), 0, `[${t.viewport}] no automatic share on Solo finish`);

      const shareH = await child.evaluate(() => Math.round(document.getElementById('btn-share-score').getBoundingClientRect().height));
      t.expect(shareH >= 44, `[${t.viewport}] #btn-share-score height >= 44px (${shareH})`);

      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 1);
      const soloShare1 = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share')[0].data);
      t.equal(Object.keys(soloShare1).sort().join(','), 'board,channel,dimensions,game,runId,type,value', `[${t.viewport}] Solo share payload allowlist exact`);
      t.equal(soloShare1.board, 'solo');
      t.equal(soloShare1.dimensions.grid, '4x4');
      t.equal(soloShare1.dimensions.seconds, '180');
      t.equal(soloShare1.dimensions.ruleset, 'quartz');
      t.equal(Number.isSafeInteger(soloShare1.value) && soloShare1.value >= 0 && soloShare1.value <= 212540, true);

      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });
      await t.waitFrames(2);
      t.equal(await child.evaluate(() => document.activeElement?.id), 'btn-share-score', `[${t.viewport}] closed restores focus to #btn-share-score`);

      // Retry reuses identical runId
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 2);
      const soloShare2 = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share')[1].data);
      t.equal(soloShare2.runId, soloShare1.runId, `[${t.viewport}] retry reuses identical runId`);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });

      // 5. Real Rival match (Holloway): hidden while pending, uses playerNetScore once settled
      await child.evaluate(() => {
        __game.act('startRival', { rivalId: 'holloway', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      });
      await child.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await child.evaluate(() => {
        for (let i = 0; i < 6; i++) __game.step(200);
        __game.act('finishRound', { immediateAssay: true });
      });
      await child.waitForFunction(() => __game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      const rivalBeforeSettle = await child.evaluate(() => ({
        outcome: document.getElementById('rival-outcome-seal').getAttribute('data-outcome'),
        shareHidden: document.getElementById('btn-share-score').hidden,
      }));
      if (rivalBeforeSettle.outcome === 'pending') {
        t.equal(rivalBeforeSettle.shareHidden, true, `[${t.viewport}] Rival hides Share Score while pending`);
      }
      await child.evaluate(() => { for (let i = 0; i < 12; i++) __game.step(250); });
      await child.waitForFunction(() => !document.getElementById('btn-share-score').hidden);
      const rivalSt = await child.evaluate(() => __game.getState().rivalSettlement);
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 3);
      const rivalShare = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share')[2].data);
      t.equal(rivalShare.board, 'rival');
      t.equal(rivalShare.dimensions.rival, 'holloway');
      t.equal(rivalShare.value, rivalSt.playerNetScore, `[${t.viewport}] Rival share sends playerNetScore (${rivalSt.playerNetScore})`);
      t.expect(rivalShare.runId !== soloShare1.runId, `[${t.viewport}] Rival finish mints fresh runId`);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });

      // 6. Official Daily -> Copy Daily stays local (0 postMessage), Share Score works; Practice Daily & Relaxed hide Share Score
      await child.evaluate(() => {
        __game.act('startDaily', { ruleset: 'classic', openSluice: true, skipVeil: true });
      });
      await child.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const dailyDate = await child.evaluate(() => {
        const d = __game.getState().dailyDate;
        __game.act('finishRound', { immediateAssay: true });
        return d;
      });
      await child.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
      await child.evaluate(() => {
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      await child.waitForFunction(() => !document.getElementById('btn-share-score').hidden && !document.getElementById('btn-copy-daily').hidden);
      const sharesBeforeCopy = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length);
      await frame.locator('#btn-copy-daily').click();
      t.equal(await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length), sharesBeforeCopy, `[${t.viewport}] Copy Daily never sends share`);

      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction((n) => window.__msgs.filter((m) => m.data.type === 'share').length === n + 1, sharesBeforeCopy);
      const dailyShare = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').at(-1).data);
      t.equal(dailyShare.board, 'daily');
      t.equal(dailyShare.dimensions.date, dailyDate);
      t.expect(/^\d{4}-\d{2}-\d{2}$/.test(dailyShare.dimensions.date), `[${t.viewport}] Daily date is YYYY-MM-DD (${dailyShare.dimensions.date})`);
      t.equal(dailyShare.dimensions.ruleset, 'classic');
      t.equal(Object.keys(dailyShare.dimensions).sort().join(','), 'date,ruleset');
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });

      // Practice Daily same day hides Share Score
      await child.evaluate(() => {
        __game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
      });
      await child.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await child.evaluate(() => {
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      t.equal(await child.evaluate(() => document.getElementById('btn-share-score').hidden), true, `[${t.viewport}] Practice Daily hides Share Score`);

      // Relaxed hides Share Score
      await child.evaluate(() => {
        __game.act('startRelaxed', { gridSize: 4, ruleset: 'quartz', skipVeil: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      t.equal(await child.evaluate(() => document.getElementById('btn-share-score').hidden), true, `[${t.viewport}] Relaxed hides Share Score`);
    },
  },
];

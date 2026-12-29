// WF-7 Wave 5 Batch W5-B02 Browser Regressions:
// - W6-S1-06: Field Record empty Personal Bests copy (fresh & Rival-only profiles, desktop & mobile)
// - W6-S2-02: Next Dig funnel surfaces undefeated AI Rivals & Relaxed Study for 4x4 players
// - W6-P-N03: Android Back with open portal High Scores / Share Score host dialog (zero dangling close)
// - W6-S3-02: Practice Daily & downgraded Daily runs never mutate Career or Field-Assayed Specimen seals

export const tests = [
  {
    name: 'W6-S1-06: Specimen Case Field Record empty Personal Bests uses plain thematic copy on fresh and Rival-only profiles',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      // 1. Fresh save: open Specimen Case -> expand Field Record -> inspect Personal Bests empty copy
      await t.page.click('#btn-nav-specimens');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE');
      await t.page.click('#btn-field-record-toggle');
      await t.page.waitForFunction(() => !document.getElementById('field-record-panel').hasAttribute('hidden'));

      const freshTxt = await t.page.evaluate(() => {
        const el = document.querySelector('#field-record-panel .fr-empty');
        return el ? el.textContent.trim() : '';
      });
      t.expect(freshTxt.length > 0, `[${t.viewport}] fresh save renders .fr-empty in #field-record-panel`);
      t.equal(/\bsegregated\b/i.test(freshTxt), false, `[${t.viewport}] fresh save omits 'segregated' ("${freshTxt}")`);
      t.expect(/\bSolo\b/.test(freshTxt) && /\bDaily\b/.test(freshTxt) && /\bRelaxed\b/.test(freshTxt), `[${t.viewport}] fresh save names Solo, Daily & Relaxed ("${freshTxt}")`);
      t.expect(/Glowing Quartz/.test(freshTxt) && /Pure Classic/.test(freshTxt), `[${t.viewport}] fresh save names Glowing Quartz & Pure Classic ("${freshTxt}")`);
      await t.shot(`w5-b02-s1-06-field-record-${t.viewport}`, { wait: false });
      await t.page.click('#btn-s04-back');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');

      // 2. Complete one AI Rival match (0 Solo/Daily/Relaxed completions) -> Field Record still shows plain empty Personal Bests copy
      await t.page.evaluate(() => {
        window.__game.act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 12; i++) window.__game.step(250);
      });
      await t.page.waitForFunction(() => /^S1[01]/.test(window.__game.getState().screen));
      await t.page.evaluate(() => window.__game.act('returnToTitle'));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');

      await t.page.click('#btn-nav-specimens');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE');
      await t.page.waitForFunction(() => !document.getElementById('field-record-panel').hasAttribute('hidden'));
      const rivalOnlyTxt = await t.page.evaluate(() => {
        const el = document.querySelector('#field-record-panel .fr-empty');
        return el ? el.textContent.trim() : '';
      });
      t.equal(/\bsegregated\b/i.test(rivalOnlyTxt), false, `[${t.viewport}] Rival-only profile omits 'segregated' ("${rivalOnlyTxt}")`);
      t.expect(/\bSolo\b/.test(rivalOnlyTxt) && /\bDaily\b/.test(rivalOnlyTxt) && /\bRelaxed\b/.test(rivalOnlyTxt), `[${t.viewport}] Rival-only profile clarifies Solo, Daily, Relaxed scope ("${rivalOnlyTxt}")`);
    },
  },
  {
    name: 'W6-S2-02: Next Dig card on 4x4 Solo Assay surfaces undefeated AI Rival after completed Daily and prior 5x5 and launches directly',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      // 1. Complete today's Daily Dig and one 5x5 Solo round (0 AI Rival wins)
      await t.page.evaluate(() => {
        window.__game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
      });
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
      });
      await t.page.waitForFunction(() => /^S1[01]/.test(window.__game.getState().screen));

      await t.page.evaluate(() => {
        window.__game.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
      });
      await t.page.waitForFunction(() => /^S1[01]/.test(window.__game.getState().screen));

      // 2. Complete a 4x4 Solo round and inspect #assay-next-dig
      await t.page.evaluate(() => {
        window.__game.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
        window.__game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      await t.page.waitForFunction(() => !document.getElementById('assay-next-dig').hasAttribute('hidden'));

      const card = await t.page.evaluate(() => ({
        text: document.getElementById('next-dig-text')?.textContent?.trim() || '',
        label: document.getElementById('btn-next-dig-label')?.textContent?.trim() || '',
      }));
      t.equal(card.label, 'Try Rivals', `[${t.viewport}] 4x4 Solo recommends Try Rivals instead of Try 5x5 (got "${card.label}")`);
      t.expect(/Boone/i.test(card.text), `[${t.viewport}] Next Dig text names Tier 1 Caleb Boone ("${card.text}")`);

      // 3. Clicking #btn-next-dig launches Caleb Boone directly into S07_ACTIVE_PLAY
      await t.page.click('#btn-next-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      const launched = await t.page.evaluate(() => {
        const s = window.__game.getState();
        return { screen: s.screen, mode: s.mode, rivalId: s.rivalId };
      });
      t.equal(launched.mode, 'rival', `[${t.viewport}] Next Dig launches rival mode`);
      t.equal(launched.rivalId, 'boone', `[${t.viewport}] Next Dig launches Tier 1 Boone directly`);
    },
  },
  {
    name: 'W6-P-N03: Android Back with open same-origin portal High Scores / Share Score dialog invokes zero dangling calls and recovers audio, focus & input on closed',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      const baseUrl = t.page.url();
      await t.page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden">
        <iframe id="game-frame" src="${baseUrl}" style="width:100vw;height:100vh;border:0;display:block"></iframe>
        <script>
          window.__msgs = [];
          window.addEventListener('message', (e) => {
            if (e.data && e.data.channel === 'hsg-scores-v1') window.__msgs.push({ origin: e.origin, data: e.data });
          });
        </script>
      </body></html>`, { waitUntil: 'load' });
      const child = t.page.frames().find((f) => f !== t.page.mainFrame());
      const frame = t.page.frameLocator('#game-frame');
      await child.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
      await child.evaluate(() => {
        window.__game.act('freezeFx', true);
        window.__game.backGuard({ android: true });
      });

      // Complete same-origin hsg-scores-v1 ready handshake
      await t.page.waitForFunction(() => window.__msgs.some((m) => m.data.type === 'hello'));
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' }, location.origin);
      });
      await child.waitForFunction(() => !document.getElementById('btn-high-scores').hidden);

      // 1. Open High Scores from S03 Mode Drawer -> audio hostQuiet=true; trigger Android Back (popstate) while open
      await frame.locator('#btn-more-modes').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S03_MODE_RIVAL_DRAWER');
      await frame.locator('#btn-drawer-scores').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'open').length === 1);
      t.equal(await child.evaluate(() => window.__game.getState().audioState.hostQuiet), true, `[${t.viewport}] hostQuiet=true while High Scores open`);

      // Dispatch popstate inside Android iframe while portal dialog is open
      await child.evaluate(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
      await t.waitFrames(2);
      const midDrawer = await child.evaluate(() => ({
        screen: window.__game.getState().screen,
        hostQuiet: window.__game.getState().audioState.hostQuiet,
      }));
      t.equal(midDrawer.screen, 'S03_MODE_RIVAL_DRAWER', `[${t.viewport}] popstate while host dialog is open does not dismiss underlying S03 sheet`);
      t.equal(midDrawer.hostQuiet, true, `[${t.viewport}] audio stays quiet until host sends closed`);

      // Host closes dialog via valid same-origin closed -> audio resumes, focus returns to #btn-drawer-scores, Escape closes S03
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });
      await child.waitForFunction(() => window.__game.getState().audioState.hostQuiet === false);
      const afterDrawerClosed = await child.evaluate(() => ({
        hostQuiet: window.__game.getState().audioState.hostQuiet,
        activeId: document.activeElement?.id || '',
      }));
      t.equal(afterDrawerClosed.hostQuiet, false, `[${t.viewport}] hostQuiet clears on closed`);
      t.equal(afterDrawerClosed.activeId, 'btn-drawer-scores', `[${t.viewport}] focus restores to #btn-drawer-scores`);

      await frame.locator('#btn-s03-close').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');

      // 2. Finish a Solo round, open Share Score on S10 Summary -> trigger Android Back popstate -> close via host -> replay works cleanly
      await frame.locator('#btn-quick-dig').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await child.evaluate(() => {
        for (let i = 0; i < 6; i++) window.__game.step(200);
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
        window.__game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      await child.waitForFunction(() => !document.getElementById('btn-share-score').hidden);
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 1);
      t.equal(await child.evaluate(() => window.__game.getState().audioState.hostQuiet), true, `[${t.viewport}] hostQuiet=true while Share Score open`);

      await child.evaluate(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
      await t.waitFrames(2);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });
      await child.waitForFunction(() => window.__game.getState().audioState.hostQuiet === false);
      const afterShareClosed = await child.evaluate(() => ({
        hostQuiet: window.__game.getState().audioState.hostQuiet,
        activeId: document.activeElement?.id || '',
      }));
      t.equal(afterShareClosed.hostQuiet, false, `[${t.viewport}] audio resumes cleanly after Share Score closed`);
      t.equal(afterShareClosed.activeId, 'btn-share-score', `[${t.viewport}] focus restores to #btn-share-score`);

      // Subsequent gameplay resumes normally (Replay launches live S07_ACTIVE_PLAY)
      await frame.locator('#btn-assay-replay').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      t.equal(await child.evaluate(() => window.__game.getState().screen), 'S07_ACTIVE_PLAY', `[${t.viewport}] subsequent gameplay launches cleanly after host dialog recovery`);

      // Verify zero undocumented message types sent to portal host
      const msgTypes = await t.page.evaluate(() => Array.from(new Set(window.__msgs.map((m) => m.data.type))).sort());
      t.equal(msgTypes.every((mt) => ['hello', 'open', 'share'].includes(mt)), true, `[${t.viewport}] only SCORES.md permitted message types emitted (${msgTypes.join(',')})`);
    },
  },
];

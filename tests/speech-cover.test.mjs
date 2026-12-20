// W1-B14 (W6-S5-11 / CD-WF6-22 / qs5-speech-cover) Browser Verification Suite:
// Timestamps live-region DOM mutations on #sr-live-polite and #sr-live-assertive across
// desktop and mobile viewports:
//   1. Pending word + queued polite QUARTZ award -> Pause after 20ms -> wait 500ms ->
//      ONLY cover announced while hidden, zero polite leak, scrubbed preview & ARIA grid.
//   2. Resume -> cover cleared, pending word preview & accessible name restored, focus returns.
//   3. Reject 3 ways (too_short, already_claimed, not_in_list) -> 3 distinct polite reasons
//      without repeating the ledger -> valid claim PINE -> 1 full accepted award.
//   4. Repeat across document.hidden visibilitychange hide & rematch.
//   5. Repeat across same-origin HTTP parent host opening (hsg-scores-v1 Share Score & High Scores).

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
}

async function stepMs(t, totalMs, chunkMs = 50) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

export const tests = [
  {
    name: 'W6-S5-11: speech cover across pause, hide, rematch, active preview name, focus return & 3 distinct refusals',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const isDesk = t.viewport === 'desktop';

      await waitDictReady(t);
      await act('freezeFx', true);
      await act('setMute', true);

      // Install timestamped MutationObserver on both live regions
      await p.evaluate(() => {
        window.__liveLog = [];
        for (const [id, region] of [['sr-live-polite', 'polite'], ['sr-live-assertive', 'assertive']]) {
          const el = document.getElementById(id);
          const obs = new MutationObserver(() => {
            window.__liveLog.push({
              tMs: Math.round(performance.now()),
              region,
              text: el.textContent || '',
            });
          });
          obs.observe(el, { childList: true, characterData: true, subtree: true });
        }
      });

      const readLive = () => p.evaluate(() => ({
        polite: document.getElementById('sr-live-polite')?.textContent || '',
        assertive: document.getElementById('sr-live-assertive')?.textContent || '',
        previewText: document.getElementById('trace-text')?.textContent || '',
        previewPhase: document.getElementById('trace-pill')?.getAttribute('data-phase') || '',
        previewAria: document.getElementById('btn-trace-preview')?.getAttribute('aria-label') || '',
        gridCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
        activeId: document.activeElement?.id || '',
        activeRole: document.activeElement?.getAttribute?.('role') || '',
        activeVIdx: document.activeElement?.getAttribute?.('data-vidx') || '',
        activeTag: document.activeElement?.tagName || '',
        logLen: window.__liveLog.length,
      }));
      const sliceLog = (from) => p.evaluate((i) => window.__liveLog.slice(i), from);

      // 1. Setup: live grid with pending word ("P") and queued polite QUARTZ award (400ms timer)
      await act('setForcedBoard', { faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19 pts, Specimen

      if (isDesk) {
        await p.keyboard.press('p');
      } else {
        await p.locator('[role="gridcell"][data-logical-index="8"]').tap();
      }
      await t.waitFrames(1);
      const beforePause = await readLive();
      t.equal(beforePause.previewText, 'P', `[${t.viewport}] pending preview shows P`);
      t.expect(/P/.test(beforePause.previewAria), `[${t.viewport}] #btn-trace-preview aria-label names active preview P (got "${beforePause.previewAria}")`);

      // 2. Pause after 20ms, wait 500ms -> ONLY cover announced while hidden
      await stepMs(t, 20, 20);
      const pauseMark = (await readLive()).logLen;
      if (isDesk) {
        await act('pause');
      } else {
        await p.click('#btn-pause');
      }
      await stepMs(t, 500, 100);
      await t.waitFrames(1);

      const duringPause = await readLive();
      const pauseMut = await sliceLog(pauseMark);
      t.equal(duringPause.polite, '', `[${t.viewport}] polite region empty after 500ms while paused`);
      t.equal(duringPause.assertive, 'Game paused. Tray veiled.', `[${t.viewport}] assertive cover present while paused`);
      t.equal(pauseMut.some((m) => m.region === 'polite' && m.text.length > 0), false, `[${t.viewport}] zero polite mutations during 500ms pause (got ${JSON.stringify(pauseMut)})`);
      t.equal(duringPause.gridCells, 0, `[${t.viewport}] 0 ARIA gridcells while veiled`);
      t.equal(duringPause.previewText, '', `[${t.viewport}] preview text scrubbed while covered`);
      t.equal(duringPause.previewAria, 'Sluice tray covered', `[${t.viewport}] preview aria-label scrubbed while covered`);

      // 3. Resume -> cover cleared, pending preview P & focus return cleanly
      await p.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      const afterResume = await readLive();
      t.equal(afterResume.assertive, '', `[${t.viewport}] assertive cover cleared on resume`);
      t.equal(afterResume.previewPhase, 'tracing', `[${t.viewport}] preview returns to tracing phase`);
      t.equal(afterResume.previewText, 'P', `[${t.viewport}] pending word P returns on resume`);
      t.expect(/P/.test(afterResume.previewAria), `[${t.viewport}] preview aria-label restores P (got "${afterResume.previewAria}")`);
      t.expect(afterResume.activeTag !== 'BODY', `[${t.viewport}] focus does not drop to BODY on resume (got ${afterResume.activeTag}#${afterResume.activeId} role=${afterResume.activeRole})`);
      if (isDesk) {
        t.equal(afterResume.activeRole, 'gridcell', '[desktop] focus returns to active gridcell on resume');
        t.equal(afterResume.activeVIdx, beforePause.activeVIdx, '[desktop] focus returns to exact cell index');
      }

      // 4. Reject three ways (too_short, already_claimed, not_in_list) -> 3 distinct reasons without ledger repeat
      const refMark = (await readLive()).logLen;
      await act('submitChain'); // P -> too_short
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ -> already_claimed
      await act('tracePath', { path: [0, 1, 6], submit: true }); // QUAZ -> not_in_list
      await t.waitFrames(1);
      const refLog = (await sliceLog(refMark)).filter((m) => m.region === 'polite' && m.text);
      const refTexts = refLog.map((m) => m.text);
      t.equal(refTexts.length, 3, `[${t.viewport}] 3 refusal writes recorded (got ${JSON.stringify(refTexts)})`);
      t.equal(new Set(refTexts).size, 3, `[${t.viewport}] 3 distinct refusal utterances`);
      t.expect(/too short|need 3/i.test(refTexts[0]), `[${t.viewport}] refusal 1 explains too short ("${refTexts[0]}")`);
      t.expect(/already claimed/i.test(refTexts[1]) && !/19 points|1 word/i.test(refTexts[1]), `[${t.viewport}] refusal 2 explains duplicate without ledger repeat ("${refTexts[1]}")`);
      t.expect(/not in word list/i.test(refTexts[2]), `[${t.viewport}] refusal 3 explains invalid word ("${refTexts[2]}")`);

      // 5. Issue valid claim PINE -> one full accepted award
      const claimMark = (await readLive()).logLen;
      await act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE = 9 pts (2x Vein + 5 Specimen)
      await stepMs(t, 450, 150);
      const claimTexts = (await sliceLog(claimMark)).filter((m) => m.region === 'polite' && m.text).map((m) => m.text);
      t.equal(claimTexts.length, 1, `[${t.viewport}] valid claim emits 1 full polite award (got ${JSON.stringify(claimTexts)})`);
      t.expect(/PINE/i.test(claimTexts[0]) && /9 points/i.test(claimTexts[0]) && /Hot Springs Specimen/i.test(claimTexts[0]), `[${t.viewport}] full PINE award text ("${claimTexts[0]}")`);

      // 6. Repeat across visibilitychange hide
      await act('tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR = 6 pts (3x Bridge, queued 400ms)
      if (isDesk) {
        await p.keyboard.press('s');
      } else {
        await p.locator('[role="gridcell"][data-logical-index="4"]').tap();
      }
      await stepMs(t, 20, 20);
      const hideMark = (await readLive()).logLen;
      await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await stepMs(t, 500, 100);
      const duringHide = await readLive();
      const hideMut = await sliceLog(hideMark);
      t.equal(duringHide.polite, '', `[${t.viewport}] polite region empty during visibility hide`);
      t.equal(duringHide.assertive, 'Game paused. Tray veiled.', `[${t.viewport}] cover announced during visibility hide`);
      t.equal(hideMut.some((m) => m.region === 'polite' && /NEAR/i.test(m.text)), false, `[${t.viewport}] NEAR never leaks during hide`);

      await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await p.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      const afterHideResume = await readLive();
      t.equal(afterHideResume.previewText, 'S', `[${t.viewport}] pending S returns after hide + resume`);
      t.expect(afterHideResume.activeTag !== 'BODY', `[${t.viewport}] focus returns cleanly after hide + resume`);

      // 7. Rematch cancels queued polite speech
      await act('tracePath', { path: [4, 1, 13, 5], submit: true }); // SALE (queued polite)
      await stepMs(t, 20, 20);
      const rematchMark = (await readLive()).logLen;
      await act('replay');
      await stepMs(t, 500, 100);
      const rematchMut = await sliceLog(rematchMark);
      t.equal(rematchMut.some((m) => m.region === 'polite' && /SALE/i.test(m.text)), false, `[${t.viewport}] rematch cancels stale queued polite speech`);
    },
  },
  {
    name: 'W6-S5-11: host opening (hsg-scores-v1 iframe) retires queued polite speech and returns focus on closed',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const baseUrl = p.url();

      // Mount a same-origin parent host page hosting the built game in an iframe
      await p.setContent(`<!doctype html><html><body>
        <iframe id="game-frame" src="${baseUrl}" style="width:100vw;height:100vh;border:0"></iframe>
        <script>
          window.__hostMsgs = [];
          window.addEventListener('message', (e) => {
            if (e.data && e.data.channel === 'hsg-scores-v1') {
              window.__hostMsgs.push(e.data);
              if (e.data.type === 'hello') {
                e.source.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' }, location.origin);
              }
            }
          });
        </script>
      </body></html>`, { waitUntil: 'load' });

      const frame = p.frameLocator('#game-frame');
      const childFrame = p.frames().find((f) => f !== p.mainFrame());
      t.expect(Boolean(childFrame), 'child game iframe mounted');
      await childFrame.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
      await p.waitForFunction(() => window.__hostMsgs.some((m) => m.type === 'hello'), null, { timeout: 5000 });
      await childFrame.waitForFunction(() => !document.getElementById('btn-high-scores').hidden, null, { timeout: 5000 });

      await childFrame.evaluate(() => {
        window.__game.act('freezeFx', true);
        window.__game.act('setMute', true);
        window.__liveLog = [];
        for (const [id, region] of [['sr-live-polite', 'polite'], ['sr-live-assertive', 'assertive']]) {
          const el = document.getElementById(id);
          new MutationObserver(() => {
            window.__liveLog.push({ tMs: Math.round(performance.now()), region, text: el.textContent || '' });
          }).observe(el, { childList: true, characterData: true, subtree: true });
        }
      });

      // Start a real Official Daily Dig and finish into S10 Assay so both Copy Daily Result and Share Score are live
      await childFrame.evaluate(() => {
        window.__game.act('startDaily', { openSluice: true, skipVeil: true });
      });
      await childFrame.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await childFrame.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true });
      });
      await childFrame.waitForFunction(() => !document.getElementById('btn-share-score').hidden && !document.getElementById('btn-copy-daily').hidden, null, { timeout: 5000 });

      // Click Copy Daily Result (queues polite "Daily Dig summary copied." 400ms) 20ms before opening Share Score host
      await frame.locator('#btn-copy-daily').click();
      const beforeHost = await childFrame.evaluate(() => {
        window.__game.step(20);
        return window.__liveLog.length;
      });

      await frame.locator('#btn-share-score').click();
      await p.waitForFunction(() => window.__hostMsgs.some((m) => m.type === 'share'), null, { timeout: 5000 });

      await childFrame.evaluate(() => {
        for (let i = 0; i < 5; i++) window.__game.step(100);
      });

      const whileHostOpen = await childFrame.evaluate((mark) => ({
        polite: document.getElementById('sr-live-polite')?.textContent || '',
        assertive: document.getElementById('sr-live-assertive')?.textContent || '',
        mutations: window.__liveLog.slice(mark),
      }), beforeHost);

      t.equal(whileHostOpen.polite, '', `[${t.viewport}] polite region empty while host open`);
      t.equal(whileHostOpen.mutations.some((m) => m.region === 'polite' && m.text.length > 0), false, `[${t.viewport}] zero polite mutations while host open`);

      // Parent closes host -> focus returns to #btn-share-score without resuming
      await p.evaluate(() => {
        const f = document.getElementById('game-frame');
        f.contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });
      await t.waitFrames(2);

      const afterClose = await childFrame.evaluate(() => ({
        activeId: document.activeElement?.id || '',
        screen: window.__game.getState().screen,
      }));
      t.equal(afterClose.activeId, 'btn-share-score', `[${t.viewport}] host closed returns focus to #btn-share-score`);
      t.equal(afterClose.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `[${t.viewport}] host closed stays on Assay without resuming`);
    },
  },
];

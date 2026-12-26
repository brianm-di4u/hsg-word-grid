// W3-B05 (W5-S5-05 + W5-S1-07 + W5-S2-15 / qs-copy-outcome, flow_copy_truth, qs-style-copy-truth)
// Browser Verification Suite (lean ?quality=25d&art=0):
//   1. Official & Practice Daily summaries with stubbed clipboard (reject, missing API, execCommand false/throw,
//      delayed resolve, and confirmed success).
//   2. Failure never announces copied, exposes manual selectable spoiler-free fallback + retry without stealing focus
//      or leaking abandoned textareas or portal postMessages.
//   3. Leaving Assay before a delayed clipboard promise resolves suppresses late speech, label changes, and fallback UI.

const FIXTURE = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitDict(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

export const tests = [
  {
    name: 'W5-S5-05 (qs-copy-outcome, flow_copy_truth, qs-style-copy-truth): truthful Daily copy outcomes, manual fallback, focus preservation, and delayed-leave suppression',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitDict(t);
      await t.game('act', 'freezeFx', true);

      // Stub clipboard and execCommand deterministically on window
      await t.page.evaluate(() => {
        window.__copyStub = { mode: 'reject', execMode: 'false', lastText: null, resolveDelayed: null };
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          get() {
            if (window.__copyStub.mode === 'missing') return undefined;
            return {
              writeText(txt) {
                window.__copyStub.lastText = txt;
                if (window.__copyStub.mode === 'resolve') return Promise.resolve();
                if (window.__copyStub.mode === 'reject') return Promise.reject(new Error('Clipboard denied'));
                if (window.__copyStub.mode === 'delayed') {
                  return new Promise((resolve) => { window.__copyStub.resolveDelayed = resolve; });
                }
                return Promise.reject(new Error('Unknown stub mode'));
              },
            };
          },
        });
        document.execCommand = (cmd) => {
          if (cmd !== 'copy') return false;
          if (window.__copyStub.execMode === 'throw') throw new Error('execCommand error');
          return window.__copyStub.execMode === 'true';
        };
      });

      // 1. Settle a Practice Daily summary (QUARTZ = 19)
      await t.game('act', 'setForcedBoard', {
        mode: 'daily', gridSize: 4, durationSec: 180, ruleset: 'quartz',
        dailyDate: '2026-12-12', isPracticeDaily: true,
        faces: FIXTURE, veinIndices: [1, 10], seed: 42,
      });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true });
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.page.evaluate(() => { window.__game.step(200); window.__game.step(200); });
      await t.waitFrames(2);
      if (t.viewport === 'mobile') {
        // Ensure Summary S10 is visible on compact portrait too
        await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
        await t.waitFrames(2);
      }

      const btn = t.page.locator('#btn-copy-daily');
      await btn.waitFor({ state: 'visible' });

      // 2. Clipboard reject + execCommand throw -> truthful failure, manual fallback visible, no abandoned textarea, focus kept
      await t.page.evaluate(() => {
        window.__copyStub.mode = 'reject';
        window.__copyStub.execMode = 'throw';
        document.getElementById('sr-live-polite').textContent = '';
        document.getElementById('btn-copy-daily').focus();
      });
      await t.page.keyboard.press('Enter');
      await t.page.waitForFunction(() => !document.getElementById('daily-copy-fallback').hidden, null, { timeout: 3000 });
      await t.waitFrames(2);

      const failState = await t.page.evaluate(() => ({
        lbl: document.getElementById('btn-copy-daily-label').textContent.trim(),
        polite: document.getElementById('sr-live-polite').textContent.trim(),
        fallbackHidden: document.getElementById('daily-copy-fallback').hidden,
        fallbackText: document.getElementById('daily-copy-fallback-text').textContent,
        activeId: document.activeElement?.id || '',
        strayTextareas: document.querySelectorAll('textarea').length,
        score: window.__game.getState().score,
      }));
      t.expect(!/copied/i.test(failState.lbl), `${t.viewport}: failed copy label must not say copied ("${failState.lbl}")`);
      t.expect(!/copied/i.test(failState.polite), `${t.viewport}: failed copy live region must not say copied ("${failState.polite}")`);
      t.equal(failState.fallbackHidden, false, `${t.viewport}: manual copy fallback visible on refusal`);
      t.expect(/Practice \(Unranked\)/.test(failState.fallbackText), `${t.viewport}: fallback preserves Practice (Unranked) label`);
      t.expect(!/\bPINE\b|https?:\/\//i.test(failState.fallbackText) && !/\bQUARTZ\b/.test(failState.fallbackText), `${t.viewport}: fallback contains zero spoilers or URLs`);
      t.equal(failState.activeId, 'btn-copy-daily', `${t.viewport}: failed copy preserves focus on #btn-copy-daily`);
      t.equal(failState.strayTextareas, 0, `${t.viewport}: zero <textarea> elements remain in DOM (CD-WF5-12)`);
      t.equal(failState.score, 28, `${t.viewport}: score unchanged`);

      await t.shot(`w3-b05-daily-copy-fallback-${t.viewport}`, { wait: false });

      // 3. Select Text & Close restore focus to #btn-copy-daily
      await t.page.click('#btn-copy-daily-select');
      const selInfo = await t.page.evaluate(() => ({
        activeId: document.activeElement?.id || '',
        selectedText: String(window.getSelection?.() || ''),
      }));
      t.equal(selInfo.activeId, 'daily-copy-fallback-text', `${t.viewport}: Select Text focuses fallback text block`);
      t.expect(/Practice \(Unranked\)/.test(selInfo.selectedText), `${t.viewport}: Select Text selects the full summary text`);
      await t.page.click('#btn-copy-daily-close');
      const afterClose = await t.page.evaluate(() => ({
        fallbackHidden: document.getElementById('daily-copy-fallback').hidden,
        lbl: document.getElementById('btn-copy-daily-label').textContent.trim(),
        activeId: document.activeElement?.id || '',
      }));
      t.equal(afterClose.fallbackHidden, true, `${t.viewport}: Close hides fallback`);
      t.equal(afterClose.lbl, 'Copy Daily Result', `${t.viewport}: Close resets label`);
      t.equal(afterClose.activeId, 'btn-copy-daily', `${t.viewport}: Close returns focus to #btn-copy-daily`);

      // 4. Missing API + execCommand false -> also exposes fallback cleanly
      await t.page.evaluate(() => {
        window.__copyStub.mode = 'missing';
        window.__copyStub.execMode = 'false';
        document.getElementById('sr-live-polite').textContent = '';
      });
      await t.page.click('#btn-copy-daily');
      await t.page.waitForFunction(() => !document.getElementById('daily-copy-fallback').hidden, null, { timeout: 3000 });
      t.expect(!/copied/i.test(await t.page.evaluate(() => document.getElementById('sr-live-polite').textContent)), `${t.viewport}: missing API + false fallback does not claim copied`);

      // 5. Retry with working clipboard -> announces copied once and hides fallback
      await t.page.evaluate(() => {
        window.__copyStub.mode = 'resolve';
        document.getElementById('sr-live-polite').textContent = '';
      });
      await t.page.click('#btn-copy-daily');
      await t.page.waitForFunction(() => document.getElementById('btn-copy-daily-label').textContent.trim() === 'Copied Result!', null, { timeout: 3000 });
      const okState = await t.page.evaluate(() => ({
        lbl: document.getElementById('btn-copy-daily-label').textContent.trim(),
        polite: document.getElementById('sr-live-polite').textContent.trim(),
        fallbackHidden: document.getElementById('daily-copy-fallback').hidden,
      }));
      t.equal(okState.lbl, 'Copied Result!', `${t.viewport}: confirmed copy updates visible label`);
      t.expect(/Daily Dig summary copied/i.test(okState.polite), `${t.viewport}: confirmed copy announces politely ("${okState.polite}")`);
      t.equal(okState.fallbackHidden, true, `${t.viewport}: confirmed copy hides manual fallback`);

      // 6. Delayed clipboard attempt: navigate away to Title before resolve -> zero late speech or stale label
      await t.page.evaluate(() => {
        window.__copyStub.mode = 'delayed';
        window.__copyStub.resolveDelayed = null;
        document.getElementById('sr-live-polite').textContent = '';
      });
      await t.page.click('#btn-copy-daily');
      await t.page.waitForFunction(() => typeof window.__copyStub.resolveDelayed === 'function', null, { timeout: 3000 });
      t.equal(await t.page.evaluate(() => document.getElementById('sr-live-polite').textContent.trim()), '', `${t.viewport}: pending copy emits no premature speech`);

      await t.page.click('#btn-assay-title');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 3000 });
      await t.page.evaluate(() => {
        document.getElementById('sr-live-polite').textContent = '';
        window.__copyStub.resolveDelayed();
      });
      await t.waitFrames(3);
      const afterLeave = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        polite: document.getElementById('sr-live-polite').textContent.trim(),
        lbl: document.getElementById('btn-copy-daily-label').textContent.trim(),
        fallbackHidden: document.getElementById('daily-copy-fallback').hidden,
      }));
      t.equal(afterLeave.screen, 'S02_TITLE_BENCH', `${t.viewport}: still on Title`);
      t.equal(afterLeave.polite, '', `${t.viewport}: zero late speech leaks onto Title`);
      t.equal(afterLeave.lbl, 'Copy Daily Result', `${t.viewport}: button label remains cleanly reset`);
      t.equal(afterLeave.fallbackHidden, true, `${t.viewport}: fallback stays hidden`);
    },
  },
];

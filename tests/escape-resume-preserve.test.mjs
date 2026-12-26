// W3-B04 (W5-P-N02 / qs-resume-one-escape) Browser Regression Suite:
// Verifies in live Chromium (desktop & mobile) that:
//   - Typing PINE or tapping [8,9,10,11] after QUARTZ (19), pausing via #btn-pause or focus loss,
//     and resuming via a single Escape matches Resume Dig identically (preserving chain, preview,
//     visual tracePath, and clock start once, with 0 hidden speech/gridcells while paused),
//     and submitting reaches 28 once.
//   - Live Escape clears only the word without pausing.
//   - Held Escape repeats (repeat: true) never loop pause <-> resume or clear -> pause.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function setupQuartz19(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await page.evaluate((faces) => {
    window.__game.act('freezeFx', true);
    window.__game.act('setForcedBoard', {
      faces,
      veinIndices: [1, 10],
      mode: 'solo',
      ruleset: 'quartz',
      durationSec: 180,
      seed: 42,
    });
    window.__game.step(50);
  }, FIXTURE_4X4);
  await page.keyboard.type('QUARTZ');
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.__game.step(250));
}

export const tests = [
  {
    name: 'W5-P-N02 escape-resume-preserve: single Escape resume preserves typed & tapped PINE, matches Resume Dig, and blocks repeat cascade',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);

      // 1. Typed PINE paused via #btn-pause -> resumed via single Escape -> Enter reaches 28 once
      await setupQuartz19(t.page);
      t.equal((await t.state()).score, 19, `[${t.viewport}] QUARTZ banked at 19`);

      await t.page.keyboard.type('PINE');
      await t.waitFrames(1);
      const beforeTyped = await t.state();
      t.equal(beforeTyped.activeWord, 'PINE', `[${t.viewport}] PINE buffered before pause`);
      const typedRoute = [...beforeTyped.activeChain];

      await t.page.click('#btn-pause');
      await t.waitFrames(1);
      const pausedState = await t.page.evaluate(() => ({
        st: window.__game.getState(),
        cells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
        previewAria: document.getElementById('btn-trace-preview')?.getAttribute('aria-label') || '',
      }));
      t.equal(pausedState.st.screen, 'S08_PAUSED_VEILED', `[${t.viewport}] paused veiled`);
      t.equal(pausedState.cells, 0, `[${t.viewport}] zero ARIA cells leaked under pause veil`);
      t.equal(pausedState.previewAria, 'Sluice tray covered', `[${t.viewport}] preview covered under pause veil`);
      const remAtPause = pausedState.st.remainingMs;
      await t.page.evaluate(() => { for (let i = 0; i < 5; i++) window.__game.step(200); });
      t.equal((await t.state()).remainingMs, remAtPause, `[${t.viewport}] clock frozen while paused`);

      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const afterEsc = await t.page.evaluate(() => ({
        st: window.__game.getState(),
        preview: document.getElementById('trace-text')?.textContent?.trim() || '',
        activeId: document.activeElement?.id || '',
        activeRole: document.activeElement?.getAttribute?.('role') || '',
      }));
      t.equal(afterEsc.st.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] Escape resumes active play`);
      t.equal(afterEsc.st.activeWord, 'PINE', `[${t.viewport}] Escape resume preserves typed PINE`);
      t.equal(JSON.stringify(afterEsc.st.activeChain), JSON.stringify(typedRoute), `[${t.viewport}] Escape resume preserves exact typed route`);
      t.equal(afterEsc.preview, 'PINE', `[${t.viewport}] trace preview restored to PINE`);
      t.expect(afterEsc.activeId !== 'btn-pause', `[${t.viewport}] focus not stranded on Pause button (${afterEsc.activeId})`);
      await t.shot(`w3-b04-escape-resume-pine-${t.viewport}`, { wait: false });

      await t.page.evaluate(() => { for (let i = 0; i < 5; i++) window.__game.step(200); });
      t.equal((await t.state()).remainingMs, remAtPause - 1000, `[${t.viewport}] clock runs once after Escape resume`);

      await t.page.keyboard.press('Enter');
      await t.waitFrames(1);
      const afterSubmitTyped = await t.state();
      t.equal(afterSubmitTyped.score, 28, `[${t.viewport}] Enter submits preserved PINE once -> 28`);
      t.equal(afterSubmitTyped.wordCount, 2, `[${t.viewport}] wordCount === 2`);

      // 2. Tapped PINE [8,9,10,11] paused via visibilitychange -> resumed via Escape vs Resume Dig parity
      for (const resumeVia of ['escape', 'button']) {
        await setupQuartz19(t.page);
        for (const vIdx of [8, 9, 10, 11]) {
          await t.page.click(`#aria-grid-mount [role="gridcell"][data-vidx="${vIdx}"]`);
        }
        await t.waitFrames(1);
        t.equal(JSON.stringify((await t.state()).activeChain), JSON.stringify([8, 9, 10, 11]), `[${t.viewport}] tapped [8,9,10,11]`);

        await t.page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
          document.dispatchEvent(new Event('visibilitychange'));
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        t.equal((await t.state()).screen, 'S08_PAUSED_VEILED', `[${t.viewport}] visibilitychange pauses tapped PINE`);

        if (resumeVia === 'escape') {
          await t.page.keyboard.press('Escape');
        } else {
          await t.page.click('#btn-pause-resume-rail');
        }
        await t.waitFrames(1);
        const res = await t.page.evaluate(() => ({
          st: window.__game.getState(),
          preview: document.getElementById('trace-text')?.textContent?.trim() || '',
        }));
        t.equal(res.st.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] tapped ${resumeVia} resumed`);
        t.equal(JSON.stringify(res.st.activeChain), JSON.stringify([8, 9, 10, 11]), `[${t.viewport}] tapped ${resumeVia} preserves [8,9,10,11]`);
        t.equal(res.preview, 'PINE', `[${t.viewport}] tapped ${resumeVia} preview shows PINE`);

        await t.page.click('#btn-trace-preview');
        await t.waitFrames(1);
        const sub = await t.state();
        t.equal(sub.score, 28, `[${t.viewport}] tapped ${resumeVia} submit reaches 28 once`);
        t.equal(JSON.stringify(sub.claimedPaths[1].path), JSON.stringify([8, 9, 10, 11]), `[${t.viewport}] claimed path stays [8,9,10,11]`);
      }

      // 3. Separate live Escape clears ONLY the word, and held Escape repeats cannot cascade!
      await setupQuartz19(t.page);
      await t.page.keyboard.type('PINE');
      await t.waitFrames(1);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(1);
      const afterClear = await t.state();
      t.equal(afterClear.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] live Escape keeps active play`);
      t.equal(afterClear.activeChain.length, 0, `[${t.viewport}] live Escape clears only the chain`);

      const repeatResult = await t.page.evaluate(() => {
        const screens = [];
        for (let i = 0; i < 3; i++) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', repeat: true, bubbles: true, cancelable: true }));
          screens.push(window.__game.getState().screen);
        }
        // Now fresh Escape pauses, followed by 3 repeats which must NOT resume
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', repeat: false, bubbles: true, cancelable: true }));
        const pausedScr = window.__game.getState().screen;
        const pausedRepeats = [];
        for (let i = 0; i < 3; i++) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', repeat: true, bubbles: true, cancelable: true }));
          pausedRepeats.push(window.__game.getState().screen);
        }
        return { screens, pausedScr, pausedRepeats };
      });
      t.equal(repeatResult.screens.every((s) => s === 'S07_ACTIVE_PLAY'), true, `[${t.viewport}] held Escape repeats after clear never pause`);
      t.equal(repeatResult.pausedScr, 'S08_PAUSED_VEILED', `[${t.viewport}] fresh Escape pauses empty tray`);
      t.equal(repeatResult.pausedRepeats.every((s) => s === 'S08_PAUSED_VEILED'), true, `[${t.viewport}] held Escape repeats while paused never resume`);
    },
  },
];

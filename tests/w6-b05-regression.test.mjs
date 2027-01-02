// WF-7 Wave 6 Batch W6-B05 Browser Regressions:
// - W6-S2-04: Desktop Visit-1 active-play onboarding cue mentions direct keyboard typing
//   ('Drag or type 3+ letters' on 4x4, 'Drag or type 4+ letters' on 5x5) and fits cleanly
//   inside #btn-trace-preview at 100%/115%/130% text scale while mobile touch keeps
//   'Swipe 3+ letters and lift' and Tap-Only keeps 'Tap 3+ letters, tap last again'.

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function measureTraceCue(page) {
  return page.evaluate(() => {
    const btn = document.getElementById('btn-trace-preview');
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const br = btn.getBoundingClientRect();
    const pr = pill.getBoundingClientRect();
    const tr = txt.getBoundingClientRect();
    return {
      phase: pill.getAttribute('data-phase'),
      text: (txt.textContent || '').trim(),
      clippedX: txt.scrollWidth > txt.clientWidth + 1.5,
      clippedY: txt.scrollHeight > txt.clientHeight + 2.5,
      overflowRight: Number((tr.right - pr.right).toFixed(2)),
      btnH: Number(br.height.toFixed(2)),
      pillH: Number(pr.height.toFixed(2)),
      pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-04: desktop Visit-1 mouse launch shows "Drag or type 3+/4+ letters" across 100%/115%/130% while mobile touch keeps "Swipe 3+ letters and lift"',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      const page = t.page;
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);

      if (t.viewport === 'desktop') {
        await page.setViewportSize({ width: 1280, height: 800 });
        await t.waitFrames(2);

        // Fresh Visit-1 mouse click on Quick Dig 4x4
        await page.click('#btn-quick-dig');
        await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => window.__game.act('skipTumble'));
        await t.waitFrames(2);

        for (const scale of [1.0, 1.15, 1.3]) {
          await page.evaluate((sc) => {
            window.__game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, scale);
          await t.waitFrames(2);
          const m = await measureTraceCue(page);
          t.equal(m.text, 'Drag or type 3+ letters', `[desktop 4x4 @${Math.round(scale * 100)}%] exact hybrid cue`);
          t.equal(m.clippedX, false, `[desktop 4x4 @${Math.round(scale * 100)}%] zero horizontal clip`);
          t.equal(m.clippedY, false, `[desktop 4x4 @${Math.round(scale * 100)}%] zero vertical clip`);
          t.expect(m.overflowRight <= 1.5, `[desktop 4x4 @${Math.round(scale * 100)}%] text fits inside #trace-pill (${m.overflowRight})`);
          t.expect(m.btnH >= 44, `[desktop 4x4 @${Math.round(scale * 100)}%] #btn-trace-preview >= 44px (${m.btnH})`);
          t.equal(m.pageOverflowX, false, `[desktop 4x4 @${Math.round(scale * 100)}%] zero horizontal page overflow`);
          if (scale === 1.0) await t.shot('w6-s2-04-desktop-4x4-100', { wait: false });
          if (scale === 1.3) await t.shot('w6-s2-04-desktop-4x4-130', { wait: false });
        }

        // Fresh Visit-1 mouse click on Quick Dig 5x5 scales dynamically to 4+
        await page.evaluate(() => {
          window.__game.act('setUiScale', 1.0);
          window.__game.act('returnToTitle');
        });
        await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
        await page.click('#btn-quick-dig-5');
        await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => window.__game.act('skipTumble'));
        await t.waitFrames(2);

        for (const scale of [1.0, 1.15, 1.3]) {
          await page.evaluate((sc) => {
            window.__game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, scale);
          await t.waitFrames(2);
          const m = await measureTraceCue(page);
          t.equal(m.text, 'Drag or type 4+ letters', `[desktop 5x5 @${Math.round(scale * 100)}%] exact 5x5 hybrid cue`);
          t.equal(m.clippedX, false, `[desktop 5x5 @${Math.round(scale * 100)}%] zero horizontal clip`);
          t.equal(m.clippedY, false, `[desktop 5x5 @${Math.round(scale * 100)}%] zero vertical clip`);
          t.expect(m.btnH >= 44, `[desktop 5x5 @${Math.round(scale * 100)}%] #btn-trace-preview >= 44px (${m.btnH})`);
        }

        await page.evaluate(() => window.__game.act('setUiScale', 1.0));
      } else {
        await page.setViewportSize({ width: 390, height: 844 });
        await t.waitFrames(2);

        // Fresh Visit-1 touch tap on Quick Dig 4x4 keeps touch copy unchanged
        await page.tap('#btn-quick-dig');
        await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => window.__game.act('skipTumble'));
        await t.waitFrames(2);

        for (const scale of [1.0, 1.15, 1.3]) {
          await page.evaluate((sc) => {
            window.__game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, scale);
          await t.waitFrames(2);
          const m = await measureTraceCue(page);
          t.equal(m.text, 'Swipe 3+ letters and lift', `[mobile 4x4 @${Math.round(scale * 100)}%] touch cue unchanged`);
          t.equal(m.clippedX, false, `[mobile 4x4 @${Math.round(scale * 100)}%] zero horizontal clip`);
          t.equal(m.clippedY, false, `[mobile 4x4 @${Math.round(scale * 100)}%] zero vertical clip`);
          t.expect(m.btnH >= 44, `[mobile 4x4 @${Math.round(scale * 100)}%] #btn-trace-preview >= 44px (${m.btnH})`);
          t.equal(m.pageOverflowX, false, `[mobile 4x4 @${Math.round(scale * 100)}%] zero horizontal page overflow`);
          if (scale === 1.0) await t.shot('w6-s2-04-mobile-4x4-100', { wait: false });
        }

        // Tap-Only cue also remains unchanged
        await page.evaluate(() => {
          window.__game.act('setUiScale', 1.0);
          window.__game.act('setTapOnly', true);
        });
        await t.waitFrames(2);
        const tapM = await measureTraceCue(page);
        t.equal(tapM.text, 'Tap 3+ letters, tap last again', '[mobile Tap-Only 4x4] cue unchanged');
        await page.evaluate(() => window.__game.act('setTapOnly', false));
      }
    },
  },
];

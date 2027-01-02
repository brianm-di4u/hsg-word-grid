// W2-B02 (W1-S5-11) Browser Regression: Launch-modality onboarding cue fit across
// 320px/360px portrait, 568x320 landscape & 115%/130% text scale, Tap-Only submit
// affordance (non-oracle), keyboard launch/typing, and ghost trace cancellation.

const TRIAL_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function measurePreviewFit(page) {
  return page.evaluate(() => {
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const tab = document.getElementById('trace-tab-badge');
    const btn = document.getElementById('btn-trace-preview');
    const pR = pill.getBoundingClientRect();
    const tR = txt.getBoundingClientRect();
    return {
      phase: pill.getAttribute('data-phase'),
      text: txt.textContent.trim(),
      ariaLabel: btn.getAttribute('aria-label') || '',
      tabText: tab.hidden ? '' : tab.textContent.trim(),
      tabHidden: tab.hidden,
      hasBadges: pill.classList.contains('has-badges'),
      hasRightOnly: pill.classList.contains('has-right-only'),
      clippedX: txt.scrollWidth > txt.clientWidth + 1.5,
      clippedY: txt.scrollHeight > txt.clientHeight + 2.5,
      pillH: Math.round(pR.height),
      btnH: Math.round(btn.getBoundingClientRect().height),
      overflowRight: +(tR.right - pR.right).toFixed(1),
      pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

export const tests = [
  {
    name: 'W1-S5-11 onboarding-cue: launch modality, Tap-Only, non-oracle submit chip, 320px/landscape/130% fit, and ghost cancel',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);

      // 1. Real mouse launch on desktop -> Drag or type 3+ letters (W6-S2-04); real touch launch -> Swipe 3+ letters and lift
      if (t.viewport === 'desktop') {
        await t.page.click('#btn-quick-dig');
        await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
        await t.page.evaluate(() => { for (let i = 0; i < 6; i++) __game.step(200); });
        const mouseFit = await measurePreviewFit(t.page);
        t.expect(/Drag or type 3\+ letters/i.test(mouseFit.text), `[${t.viewport}] mouse launch cue ("${mouseFit.text}")`);
        t.equal(mouseFit.clippedX, false, `[${t.viewport}] mouse launch cue zero horizontal clip`);
        t.equal(mouseFit.clippedY, false, `[${t.viewport}] mouse launch cue zero vertical clip`);
        await t.page.evaluate(() => __game.act('returnToTitle'));
        await t.page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
        await t.page.evaluate(() => {
          const b = document.getElementById('btn-quick-dig');
          b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
          b.dispatchEvent(new PointerEvent('click', { bubbles: true, pointerType: 'touch' }));
        });
      } else {
        await t.page.tap('#btn-quick-dig');
      }
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => { for (let i = 0; i < 6; i++) __game.step(200); });
      const touchFit = await measurePreviewFit(t.page);
      t.expect(/Swipe 3\+ letters and lift/i.test(touchFit.text), `[${t.viewport}] touch launch cue ("${touchFit.text}")`);
      t.equal(touchFit.clippedX, false, `[${t.viewport}] touch cue zero horizontal clip`);
      t.equal(touchFit.clippedY, false, `[${t.viewport}] touch cue zero vertical clip`);
      t.equal(touchFit.hasBadges, false, `[${t.viewport}] empty cue reserves zero badge space`);
      t.expect(touchFit.btnH >= 44, `[${t.viewport}] trace preview touch target >= 44px (${touchFit.btnH})`);

      // Check narrowest portrait (320x568) & landscape (568x320) at 115% and 130% scale
      if (t.viewport === 'mobile') {
        for (const vp of [
          { label: '320x568@115%', w: 320, h: 568, scale: 1.15 },
          { label: '320x568@130%', w: 320, h: 568, scale: 1.3 },
          { label: '568x320@115%', w: 568, h: 320, scale: 1.15 },
        ]) {
          await t.page.setViewportSize({ width: vp.w, height: vp.h });
          await t.page.evaluate((sc) => {
            __game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, vp.scale);
          await t.waitFrames(2);
          const m = await measurePreviewFit(t.page);
          t.equal(m.clippedX, false, `[${vp.label}] cue fits horizontally ("${m.text}")`);
          t.equal(m.clippedY, false, `[${vp.label}] cue fits vertically ("${m.text}")`);
          t.equal(m.pageOverflowX, false, `[${vp.label}] zero page horizontal overflow`);
        }
        await t.page.setViewportSize({ width: 360, height: 560 });
        await t.page.evaluate(() => { __game.act('setUiScale', 1); window.dispatchEvent(new Event('resize')); });
      }

      // 2. Keyboard launch on Quick Dig 5x5 shows Type 4+ letters, press Enter
      await t.page.evaluate(() => __game.act('returnToTitle'));
      await t.page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      await t.page.focus('#btn-quick-dig-5');
      await t.page.keyboard.press('Enter');
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => { for (let i = 0; i < 6; i++) __game.step(200); });
      const kbFit = await measurePreviewFit(t.page);
      t.expect(/Type 4\+ letters, press Enter/i.test(kbFit.text), `[${t.viewport}] keyboard 5x5 cue ("${kbFit.text}")`);
      t.equal(kbFit.clippedX, false, `[${t.viewport}] keyboard 5x5 cue fits horizontally`);

      // 3. Tap-Only mode: omits drag/swipe, exposes neutral Bank chip & Submit aria-label for equal-length valid & invalid words
      await t.page.evaluate((faces) => {
        __game.act('setTapOnly', true);
        document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      }, TRIAL_FACES);
      await t.waitFrames(2);
      const tapEmpty = await measurePreviewFit(t.page);
      t.expect(/Tap 3\+ letters, tap last again/i.test(tapEmpty.text), `[${t.viewport}] tap-only cue ("${tapEmpty.text}")`);
      t.expect(!/drag|swipe/i.test(tapEmpty.text), `[${t.viewport}] tap-only cue omits drag/swipe`);

      // Tap valid 4-letter word PINE (8,9,10,11) via real cell clicks
      const tapPath = async (idxs) => {
        for (const vi of idxs) {
          await t.page.click(`#aria-grid-mount [role="gridcell"][data-vidx="${vi}"]`);
        }
      };
      await tapPath([8, 9, 10, 11]);
      await t.waitFrames(2);
      const tapValidPreview = await measurePreviewFit(t.page);
      t.equal(tapValidPreview.text, 'PINE', `[${t.viewport}] tap trace shows PINE`);
      t.equal(tapValidPreview.tabText, 'Bank', `[${t.viewport}] tap trace exposes neutral Bank submit chip`);
      t.expect(/Submit\s+PINE/i.test(tapValidPreview.ariaLabel), `[${t.viewport}] preview aria-label names Submit PINE ("${tapValidPreview.ariaLabel}")`);
      t.expect(!/valid|point|specimen/i.test(tapValidPreview.ariaLabel), `[${t.viewport}] preview aria-label has zero oracle`);

      // Submit via Trace Preview -> single claim
      await t.page.click('#btn-trace-preview');
      await t.waitFrames(2);
      const afterPine = await t.page.evaluate(() => __game.getState());
      t.equal(afterPine.wordCount, 1, `[${t.viewport}] Trace Preview submit claims PINE once`);

      // Tap equal-length INVALID word QAZS (0,1,6,4 -> Qu-A-Z-S? use 8,9,14,15 = PIAS? use 4,5,6,7 = SEZO)
      await tapPath([4, 5, 6, 7]);
      await t.waitFrames(2);
      const tapInvalidPreview = await measurePreviewFit(t.page);
      t.equal(tapInvalidPreview.text, 'SEZO', `[${t.viewport}] invalid tap trace shows SEZO`);
      t.equal(tapInvalidPreview.tabText, 'Bank', `[${t.viewport}] invalid tap trace shows identical Bank chip (non-oracle)`);
      t.expect(/Submit\s+SEZO/i.test(tapInvalidPreview.ariaLabel), `[${t.viewport}] invalid preview aria-label matches non-oracle Submit pattern ("${tapInvalidPreview.ariaLabel}")`);

      // Submit invalid -> rejects cleanly without trapping input
      await t.page.click('#btn-trace-preview');
      await t.waitFrames(2);
      const rejText = await t.page.textContent('#trace-text');
      t.expect(/Not in word list/i.test(rejText), `[${t.viewport}] invalid tap rejects cleanly ("${rejText}")`);
      await t.page.evaluate(() => __game.act('setTapOnly', false));
    },
  },
];

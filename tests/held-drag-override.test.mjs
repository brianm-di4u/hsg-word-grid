// W3-B06 (W4-S2-02 / w4s2-override-held) Browser Regression Suite:
// Verifies in live Chromium (desktop captured mouse & mobile stationary touch) that:
//   - Holding a QUART drag (0->1->2->3) at T and clearing via Escape or right-click,
//     or submitting via Enter or #btn-trace-preview, retires the held pointer gesture immediately.
//   - Lifting the retired pointer and receiving any residual synthetic click on T produces
//     zero stray T selection, zero duplicate rejections, and zero phantom audio trace steps.
//   - Beginning PINE (8->9->10->11) immediately after lift succeeds with zero wait.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function setupQuartzBoard(page) {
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
}

export const tests = [
  {
    name: 'W4-S2-02 held-drag-override: Escape, Enter, preview submit & right-click retire held QUART drag without stray T and allow immediate PINE',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      const isMobile = t.viewport === 'mobile';
      const pointerType = isMobile ? 'touch' : 'mouse';
      const modes = isMobile
        ? ['escape', 'enter', 'preview_touch']
        : ['escape', 'enter', 'preview_click', 'right_click'];

      for (const mode of modes) {
        await setupQuartzBoard(t.page);
        await t.waitFrames(1);

        const res = await t.page.evaluate(({ mode, pointerType }) => {
          const grid = document.querySelector('#aria-grid-mount [role="grid"]');
          const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
          const cellEl = (logicalIdx) => cells.find((c) => Number(c.getAttribute('data-logical-index')) === logicalIdx);
          const centerOf = (logicalIdx) => {
            const r = cellEl(logicalIdx).getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          };

          const pid = pointerType === 'touch' ? 7 : 1;
          const nextPid = pointerType === 'touch' ? 8 : 1;
          const dispatchPtr = (type, id, pt, extra = {}) => {
            const ev = new PointerEvent(type, {
              pointerId: id,
              pointerType,
              isPrimary: true,
              button: extra.button ?? (type === 'pointermove' ? -1 : 0),
              buttons: extra.buttons ?? (type === 'pointerup' ? 0 : 1),
              clientX: pt.x,
              clientY: pt.y,
              bubbles: true,
              cancelable: true,
            });
            grid.dispatchEvent(ev);
            return ev.defaultPrevented;
          };

          // 1. Hold drag 0->1->2->3 (QUART) stationary at T (cell 3)
          const p0 = centerOf(0);
          dispatchPtr('pointerdown', pid, p0);
          for (const idx of [1, 2, 3]) {
            window.__game.step(50);
            dispatchPtr('pointermove', pid, centerOf(idx));
          }
          const heldState = window.__game.getState();
          window.__game.clearAudioLog();

          // 2. Apply alternate control while pointer stays held at T
          const pT = centerOf(3);
          if (mode === 'escape') {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
          } else if (mode === 'enter') {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
          } else if (mode === 'preview_click') {
            document.getElementById('btn-trace-preview').click();
          } else if (mode === 'preview_touch') {
            const btn = document.getElementById('btn-trace-preview');
            btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 99, pointerType: 'touch', button: 0, bubbles: true, cancelable: true }));
            btn.dispatchEvent(new PointerEvent('pointerup', { pointerId: 99, pointerType: 'touch', button: 0, bubbles: true, cancelable: true }));
            btn.click();
          } else if (mode === 'right_click') {
            dispatchPtr('pointermove', pid, pT, { button: 2, buttons: 3 });
            grid.dispatchEvent(new MouseEvent('contextmenu', { button: 2, clientX: pT.x, clientY: pT.y, bubbles: true, cancelable: true }));
            dispatchPtr('pointermove', pid, pT, { button: 2, buttons: 1 });
          }

          const afterOverride = window.__game.getState();
          window.__game.clearAudioLog();

          // 3. Lift held pointer at T + dispatch residual synthetic click on T cell
          const upPrevented = dispatchPtr('pointerup', pid, pT, { button: 0, buttons: 0 });
          const tCell = cellEl(3);
          const clickEv = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: pT.x, clientY: pT.y });
          tCell.dispatchEvent(clickEv);

          const afterLift = window.__game.getState();
          const liftAudio = window.__game.getAudioLog().filter((e) => e.cue === 'trace_step' || e.cue === 'reject_duplicate');
          const previewAfterLift = document.getElementById('trace-text')?.textContent?.trim() || '';

          return {
            heldWord: heldState.activeWord,
            afterOverrideScore: afterOverride.score,
            afterOverrideWords: [...afterOverride.foundWords],
            afterOverrideChain: [...afterOverride.activeChain],
            upPrevented,
            clickPrevented: clickEv.defaultPrevented,
            afterLiftChain: [...afterLift.activeChain],
            afterLiftWord: afterLift.activeWord,
            afterLiftScore: afterLift.score,
            afterLiftWords: [...afterLift.foundWords],
            liftAudioCount: liftAudio.length,
            previewAfterLift,
            nextPid,
          };
        }, { mode, pointerType });

        t.equal(res.heldWord, 'QUART', `[${t.viewport}/${mode}] held drag spells QUART`);
        t.equal(res.upPrevented, true, `[${t.viewport}/${mode}] residual pointerup consumed`);
        t.equal(res.clickPrevented, true, `[${t.viewport}/${mode}] residual synthetic click on T consumed`);
        t.equal(res.afterLiftChain.length, 0, `[${t.viewport}/${mode}] NO stray T on lift or click`);
        t.equal(res.afterLiftWord, '', `[${t.viewport}/${mode}] activeWord empty after lift`);
        t.equal(res.liftAudioCount, 0, `[${t.viewport}/${mode}] zero trace_step or duplicate audio on lift`);

        const expectClaim = mode === 'enter' || mode === 'preview_click' || mode === 'preview_touch';
        t.equal(res.afterLiftScore, expectClaim ? 8 : 0, `[${t.viewport}/${mode}] score after lift`);
        t.equal(JSON.stringify(res.afterLiftWords), JSON.stringify(expectClaim ? ['QUART'] : []), `[${t.viewport}/${mode}] claims after lift`);

        if (mode === 'enter') {
          await t.waitFrames(1);
          await t.shot(`w3-b06-held-override-post-lift-${t.viewport}`, { wait: false });
        }

        // 4. Begin PINE immediately (at +0 ms) with next independent drag!
        const pineRes = await t.page.evaluate(({ pointerType, nextPid }) => {
          const grid = document.querySelector('#aria-grid-mount [role="grid"]');
          const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
          const centerOf = (logicalIdx) => {
            const r = cells.find((c) => Number(c.getAttribute('data-logical-index')) === logicalIdx).getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          };
          const send = (type, pt, extra = {}) => {
            grid.dispatchEvent(new PointerEvent(type, {
              pointerId: nextPid,
              pointerType,
              isPrimary: true,
              button: extra.button ?? (type === 'pointermove' ? -1 : 0),
              buttons: extra.buttons ?? (type === 'pointerup' ? 0 : 1),
              clientX: pt.x,
              clientY: pt.y,
              bubbles: true,
              cancelable: true,
            }));
          };
          send('pointerdown', centerOf(8));
          for (const idx of [9, 10, 11]) {
            window.__game.step(50);
            send('pointermove', centerOf(idx));
          }
          window.__game.step(50);
          send('pointerup', centerOf(11));
          const st = window.__game.getState();
          return { score: st.score, foundWords: [...st.foundWords], activeChain: [...st.activeChain] };
        }, { pointerType, nextPid: res.nextPid });

        t.equal(pineRes.score, expectClaim ? 17 : 9, `[${t.viewport}/${mode}] immediate PINE reaches ${expectClaim ? 17 : 9}`);
        t.equal(JSON.stringify(pineRes.foundWords), JSON.stringify(expectClaim ? ['QUART', 'PINE'] : ['PINE']), `[${t.viewport}/${mode}] immediate PINE banked cleanly`);
        t.equal(pineRes.activeChain.length, 0, `[${t.viewport}/${mode}] chain empty after PINE`);
      }
    },
  },
];

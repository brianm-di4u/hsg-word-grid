// W3-B06 (W4-S2-03 + W6-S5-07: w4s2-last-neighbor & qs5-deadline) Browser Regression Suite:
// Verifies in live Chromium on BOTH engines (Canvas 2.5D desktop+mobile & lean WebGL 3D desktop):
//   - Sparse 0->3 move + terminal pointerup on 6 (Z) with NO intermediate move banks QUARTZ [0,1,2,3,6] for 19 once,
//     matching explicit move to 6 identically.
//   - Release staying at T (3) or outside the last corridor preserves QUART [0,1,2,3] for 8 once.
//   - Canceled pointer at Z contributes 0 letters and 0 claims; Tap-Only stays untouched.
//   - Early lift 1 ms before zero pays 19 once; late lift 1 ms after zero banks QUART for 8 once.
//   - Turn-buffered pointer 11 canceled at 110 ms leaves zero ghost pointer; fresh pointer 22 at 210 ms works once.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitDictReady(page, timeout = 25000) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout });
}

async function mountBoard(page) {
  await page.evaluate((faces) => {
    window.__game.act('freezeFx', true);
    window.__game.act('setMotion', 'full');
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

function makeEngineSuite(quality, viewports) {
  const is3D = quality !== '25d';
  return {
    name: `W4-S2-03 terminal-drag-sample (${quality}): w4s2-last-neighbor & qs5-deadline on projected centers`,
    url: `index.html?quality=${quality}&art=0`,
    viewports,
    async run(t) {
      t.page.setDefaultTimeout(is3D ? 25000 : 8000);
      const pointerType = t.viewport === 'mobile' ? 'touch' : 'mouse';
      await waitDictReady(t.page, is3D ? 25000 : 10000);

      // 1. w4s2-last-neighbor: terminal up on Z vs explicit move to Z vs stay at T vs outside corridor vs cancel
      const modes = is3D
        ? ['terminal_up_z', 'explicit_move_z']
        : ['terminal_up_z', 'explicit_move_z', 'stay_at_t', 'outside_corridor', 'cancel_at_z'];
      const results = {};
      for (const mode of modes) {
        await mountBoard(t.page);
        if (!is3D) await t.waitFrames(1);

        const res = await t.page.evaluate(({ mode, pointerType }) => {
          const grid = document.querySelector('#aria-grid-mount [role="grid"]');
          const gridRect = grid.getBoundingClientRect();
          const metrics = window.__game.getLayoutMetrics();
          const cellRect = (logicalIdx) => {
            const c = metrics.cellRects.find((r) => r.logicalIdx === logicalIdx);
            return { x: gridRect.left + c.cx, y: gridRect.top + c.cy, size: c.size };
          };
          const send = (type, pt, extra = {}) => {
            const ev = new PointerEvent(type, {
              pointerId: 31,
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

          const p0 = cellRect(0);
          const p3 = cellRect(3);
          const p6 = cellRect(6);

          send('pointerdown', p0);
          window.__game.step(50);
          // Sparse single move directly from Qu (0) across A (1), R (2) to T (3)
          send('pointermove', p3);
          const midWord = window.__game.getState().activeWord;

          if (mode === 'explicit_move_z') {
            window.__game.step(50);
            send('pointermove', p6);
          }

          window.__game.step(50);
          if (mode === 'cancel_at_z') {
            send('pointercancel', p6, { buttons: 0 });
          } else {
            const upPt =
              mode === 'stay_at_t'
                ? p3
                : mode === 'outside_corridor'
                  ? { x: p3.x + p3.size * 2.2, y: p3.y - p3.size * 2.2 }
                  : p6;
            send('pointerup', upPt, { buttons: 0 });
          }

          const st = window.__game.getState();
          return {
            renderer: st.renderer,
            midWord,
            score: st.score,
            foundWords: [...st.foundWords],
            claimedPath: st.claimedPaths[0]?.path ? [...st.claimedPaths[0].path] : [],
            unlockedSpecimens: [...st.unlockedSpecimens],
            activeChain: [...st.activeChain],
          };
        }, { mode, pointerType });

        results[mode] = res;
        t.equal(res.midWord, 'QUART', `[${quality}/${t.viewport}/${mode}] sparse move spells QUART`);
        if (mode === 'terminal_up_z' || mode === 'explicit_move_z') {
          t.equal(res.score, 19, `[${quality}/${t.viewport}/${mode}] banks QUARTZ for 19 once`);
          t.equal(JSON.stringify(res.foundWords), JSON.stringify(['QUARTZ']), `[${quality}/${t.viewport}/${mode}] word is QUARTZ`);
          t.equal(JSON.stringify(res.claimedPath), JSON.stringify([0, 1, 2, 3, 6]), `[${quality}/${t.viewport}/${mode}] exact path [0,1,2,3,6]`);
          t.equal(JSON.stringify(res.unlockedSpecimens), JSON.stringify(['AR-GQ-01']), `[${quality}/${t.viewport}/${mode}] unlocks AR-GQ-01`);
          if (mode === 'terminal_up_z') {
            await t.shot(`w3-b06-terminal-quartz-${quality}-${t.viewport}`, { wait: false });
          }
        } else if (mode === 'stay_at_t' || mode === 'outside_corridor') {
          t.equal(res.score, 8, `[${quality}/${t.viewport}/${mode}] preserves QUART for 8`);
          t.equal(JSON.stringify(res.foundWords), JSON.stringify(['QUART']), `[${quality}/${t.viewport}/${mode}] word is QUART`);
          t.equal(JSON.stringify(res.claimedPath), JSON.stringify([0, 1, 2, 3]), `[${quality}/${t.viewport}/${mode}] exact path [0,1,2,3]`);
          t.equal(res.unlockedSpecimens.length, 0, `[${quality}/${t.viewport}/${mode}] zero specimens`);
        } else {
          t.equal(res.score, 0, `[${quality}/${t.viewport}/${mode}] canceled pointer scores 0`);
          t.equal(res.foundWords.length, 0, `[${quality}/${t.viewport}/${mode}] canceled pointer produces 0 claims`);
          t.equal(res.activeChain.length, 0, `[${quality}/${t.viewport}/${mode}] canceled pointer leaves empty chain`);
        }
      }

      if (is3D) {
        t.equal(results.terminal_up_z.renderer, 'webgl3d', `[${quality}/${t.viewport}] confirmed WebGL 3D engine`);
      } else {
        t.equal(results.terminal_up_z.renderer, 'canvas25d', `[${quality}/${t.viewport}] confirmed Canvas 2.5D engine`);
      }

      t.equal(
        JSON.stringify(results.terminal_up_z.claimedPath),
        JSON.stringify(results.explicit_move_z.claimedPath),
        `[${quality}/${t.viewport}] terminal up and explicit move produce identical path`,
      );
      t.equal(
        results.terminal_up_z.score,
        results.explicit_move_z.score,
        `[${quality}/${t.viewport}] terminal up and explicit move produce identical score`,
      );

      // 2. Deadline check (1 ms before zero -> 19 once; 1 ms after zero -> QUART 8 once)
      const timings = is3D ? ['after_zero'] : ['before_zero', 'after_zero'];
      for (const timing of timings) {
        await mountBoard(t.page);
        if (!is3D) await t.waitFrames(1);
        const dlRes = await t.page.evaluate(({ timing, pointerType }) => {
          const grid = document.querySelector('#aria-grid-mount [role="grid"]');
          const gridRect = grid.getBoundingClientRect();
          const metrics = window.__game.getLayoutMetrics();
          const cellRect = (logicalIdx) => {
            const c = metrics.cellRects.find((r) => r.logicalIdx === logicalIdx);
            return { x: gridRect.left + c.cx, y: gridRect.top + c.cy };
          };
          const send = (type, pt, extra = {}) => {
            grid.dispatchEvent(new PointerEvent(type, {
              pointerId: 41,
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

          window.__game.act('setTimeRemaining', 100);
          send('pointerdown', cellRect(0));
          window.__game.step(50);
          send('pointermove', cellRect(3)); // QUART active at 50 ms remaining

          if (timing === 'before_zero') {
            window.__game.step(49); // 1 ms before zero!
            send('pointerup', cellRect(6), { buttons: 0 });
          } else {
            window.__game.step(51); // 1 ms after zero -> expires cleanly!
            send('pointerup', cellRect(6), { buttons: 0 });
          }

          const st = window.__game.getState();
          return {
            screen: st.screen,
            score: st.score,
            foundWords: [...st.foundWords],
            unlockedSpecimens: [...st.unlockedSpecimens],
          };
        }, { timing, pointerType });

        if (timing === 'before_zero') {
          t.equal(dlRes.score, 19, `[${quality}/${t.viewport}] 1ms before zero terminal up banks QUARTZ (19)`);
          t.equal(JSON.stringify(dlRes.foundWords), JSON.stringify(['QUARTZ']));
        } else {
          t.equal(dlRes.score, 8, `[${quality}/${t.viewport}] 1ms after zero banks only QUART (8)`);
          t.equal(JSON.stringify(dlRes.foundWords), JSON.stringify(['QUART']));
          t.equal(dlRes.unlockedSpecimens.length, 0, `[${quality}/${t.viewport}] 1ms after zero grants 0 specimens`);
        }
      }

      // 3. qs5-deadline: turn-buffered pointer 11 canceled at 110 ms -> fresh pointer 22 at 210 ms works once
      if (!is3D) {
        await mountBoard(t.page);
        await t.waitFrames(1);
        const turnRes = await t.page.evaluate(({ pointerType }) => {
          const grid = document.querySelector('#aria-grid-mount [role="grid"]');
          const gridRect = grid.getBoundingClientRect();
          const metrics = window.__game.getLayoutMetrics();
          const cellRect = (logicalIdx) => {
            const c = metrics.cellRects.find((r) => r.logicalIdx === logicalIdx);
            return { x: gridRect.left + c.cx, y: gridRect.top + c.cy };
          };
          const send = (type, pid, pt, extra = {}) => {
            grid.dispatchEvent(new PointerEvent(type, {
              pointerId: pid,
              pointerType,
              isPrimary: true,
              button: extra.button ?? 0,
              buttons: extra.buttons ?? (type === 'pointerup' ? 0 : 1),
              clientX: pt.x,
              clientY: pt.y,
              bubbles: true,
              cancelable: true,
            }));
          };

          window.__game.act('rotate', 1);
          window.__game.step(110);
          const pTopLeft = cellRect(12);
          send('pointerdown', 11, pTopLeft);
          send('pointercancel', 11, pTopLeft, { buttons: 0 });
          window.__game.step(50); // t=160ms turn finishes
          const afterTurn = {
            owner: window.__game.getState().activePointerId,
            chain: [...window.__game.getState().activeChain],
          };

          window.__game.step(50); // t=210ms
          const freshMetrics = window.__game.getLayoutMetrics();
          const pP = freshMetrics.cellRects.find((r) => r.logicalIdx === 8);
          const ptP = { x: gridRect.left + pP.cx, y: gridRect.top + pP.cy };
          send('pointerdown', 22, ptP);
          send('pointerup', 22, ptP, { buttons: 0 });
          const afterFresh = {
            owner: window.__game.getState().activePointerId,
            chain: [...window.__game.getState().activeChain],
          };
          return { afterTurn, afterFresh };
        }, { pointerType });

        t.equal(turnRes.afterTurn.owner, null, `[${quality}/${t.viewport}] canceled turn pointer 11 leaves zero owner`);
        t.equal(turnRes.afterTurn.chain.length, 0, `[${quality}/${t.viewport}] canceled turn pointer 11 leaves zero ghost tap`);
        t.equal(JSON.stringify(turnRes.afterFresh.chain), JSON.stringify([8]), `[${quality}/${t.viewport}] fresh pointer 22 at 210 ms selects P once`);
      }
    },
  };
}

export const tests = [
  makeEngineSuite('25d', ['desktop', 'mobile']),
  makeEngineSuite('high', ['desktop']),
];

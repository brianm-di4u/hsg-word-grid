// W1-B06 (W1-P-N01 / W6-S3-04 / W6-S6-05) Playwright Browser Guard Suite:
// Verifies monotonic deadline enforcement in built index.html across desktop keyboard
// and mobile touch paths, held-pointer release safety, and 15.1s -> 4.9s / 0s wakes.

const QUARTZ_FIXTURE = {
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'Y'],
  veinIndices: [1, 10],
  seed: 1212,
};

function installDeadlineClockGate() {
  const realPerfNow = performance.now.bind(performance);
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);

  let holdActive = false;
  let frozenPerfMs = null;
  let nextHeldId = 900000;
  const heldTimers = new Map();

  Object.defineProperty(performance, 'now', {
    configurable: true,
    value: () => (holdActive && frozenPerfMs !== null ? frozenPerfMs : realPerfNow()),
  });

  window.setTimeout = function patchedSetTimeout(fn, delay, ...args) {
    if (holdActive && typeof fn === 'function') {
      const id = nextHeldId++;
      heldTimers.set(id, { at: (frozenPerfMs ?? realPerfNow()) + Math.max(0, Number(delay) || 0), fn, args });
      return id;
    }
    return realSetTimeout(fn, delay, ...args);
  };

  window.clearTimeout = function patchedClearTimeout(id) {
    if (heldTimers.delete(id)) return;
    return realClearTimeout(id);
  };

  window.__deadlineGate = {
    arm() {
      frozenPerfMs = realPerfNow();
      holdActive = true;
      heldTimers.clear();
      return frozenPerfMs;
    },
    advanceMs(dt) {
      if (frozenPerfMs === null) frozenPerfMs = realPerfNow();
      frozenPerfMs += Number(dt) || 0;
      return frozenPerfMs;
    },
    flushDue() {
      let fired = 0;
      let progressed = true;
      while (progressed && fired < 200) {
        progressed = false;
        for (const [id, entry] of [...heldTimers]) {
          if (entry.at <= frozenPerfMs && heldTimers.delete(id)) {
            fired++;
            progressed = true;
            entry.fn(...entry.args);
          }
        }
      }
      return fired;
    },
    pendingCount() {
      return heldTimers.size;
    },
    disarm() {
      holdActive = false;
      frozenPerfMs = null;
      heldTimers.clear();
    },
  };
}

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

async function getCellPagePoint(t, vIdx) {
  return t.page.evaluate((idx) => {
    const grid = document.querySelector('[role="grid"]');
    const rect = grid.getBoundingClientRect();
    const cell = window.__game.getLayoutMetrics().cellRects[idx];
    return { x: rect.left + cell.cx, y: rect.top + cell.cy };
  }, vIdx);
}

export const tests = [
  {
    name: 'deadline: delayed timer cannot accept late Z, drag extension, erase, preview, turn or pause; timely Z still earns 19',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0&gl=0',
    initScript: installDeadlineClockGate,
    async run(t) {
      const page = t.page;
      await waitDictReady(t);

      // 1. Delayed timer vs prompt timer with keyboard Z (desktop) and touch drag onto cell 6 (desktop & mobile)
      const outcomes = {};
      for (const delayed of [false, true]) {
        await page.evaluate((fx) => {
          window.__deadlineGate.disarm();
          window.__game.act('setForcedBoard', { ...fx, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
          window.__deadlineGate.arm();
          window.__game.act('setTimeRemaining', 1);
          window.__game.clearAudioLog();
        }, QUARTZ_FIXTURE);

        for (const ch of ['KeyQ', 'KeyA', 'KeyR', 'KeyT']) {
          await page.keyboard.press(ch);
        }
        t.equal((await t.state()).activeWord, 'QUART', `${delayed ? 'delayed' : 'prompt'}: QUART staged at 1ms`);

        await page.evaluate((isDelayed) => {
          window.__deadlineGate.advanceMs(2);
          if (!isDelayed) window.__deadlineGate.flushDue();
        }, delayed);

        await page.keyboard.press('KeyZ');

        const afterKey = await page.evaluate(() => {
          window.__deadlineGate.flushDue();
          window.__deadlineGate.advanceMs(700);
          window.__deadlineGate.flushDue();
          const st = window.__game.getState();
          const resolveCount = window.__game.getAudioLog().filter((e) => e.event === 'round_end_resolve').length;
          window.__deadlineGate.disarm();
          return {
            screen: st.screen,
            score: st.score,
            autoBankedPoints: st.autoBankedPoints,
            foundWords: st.foundWords,
            claimedPaths: st.claimedPaths.map((c) => c.path),
            unlockedSpecimens: st.unlockedSpecimens,
            resolveCount,
          };
        });

        t.equal(afterKey.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${delayed ? 'delayed' : 'prompt'}: settled to S10`);
        t.equal(afterKey.score, 8, `${delayed ? 'delayed' : 'prompt'}: QUART scores 8 (not 19)`);
        t.equal(afterKey.autoBankedPoints, 8, `${delayed ? 'delayed' : 'prompt'}: autoBankedPoints === 8`);
        t.equal(JSON.stringify(afterKey.foundWords), '["QUART"]', `${delayed ? 'delayed' : 'prompt'}: foundWords === ['QUART']`);
        t.equal(JSON.stringify(afterKey.claimedPaths), '[[0,1,2,3]]', `${delayed ? 'delayed' : 'prompt'}: path === [0,1,2,3]`);
        t.equal(afterKey.unlockedSpecimens.length, 0, `${delayed ? 'delayed' : 'prompt'}: zero Specimen cards`);
        t.equal(afterKey.resolveCount, 1, `${delayed ? 'delayed' : 'prompt'}: single settlement`);
        outcomes[delayed ? 'delayed' : 'prompt'] = JSON.stringify(afterKey);
      }
      t.equal(outcomes.delayed, outcomes.prompt, 'delayed and prompt expiry produce identical results');

      // 2. Pointer drag QUART across zero: late pointermove onto cell 6 + pointerup (Rival Vance)
      await page.evaluate((fx) => {
        window.__deadlineGate.disarm();
        window.__game.act('setForcedBoard', { ...fx, mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180 });
      }, QUARTZ_FIXTURE);
      await t.waitFrames(2);
      const pts = [];
      for (const idx of [0, 1, 2, 3, 6]) pts.push(await getCellPagePoint(t, idx));

      const dragRes = await page.evaluate(([p0, p1, p2, p3, p6]) => {
        const grid = document.querySelector('[role="grid"]');
        window.__deadlineGate.arm();
        window.__game.act('setTimeRemaining', 1);
        window.__game.clearAudioLog();

        grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: p0.x, clientY: p0.y, button: 0 }));
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: p1.x, clientY: p1.y, buttons: 1 }));
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: p2.x, clientY: p2.y, buttons: 1 }));
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: p3.x, clientY: p3.y, buttons: 1 }));
        const preWord = window.__game.getState().activeWord;

        // Pass zero while expiry timer stays delayed
        window.__deadlineGate.advanceMs(2);
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: p6.x, clientY: p6.y, buttons: 1 }));
        const afterMoveScreen = window.__game.getState().screen;
        const upEvt = new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: p6.x, clientY: p6.y, button: 0 });
        grid.dispatchEvent(upEvt);

        window.__deadlineGate.flushDue();
        window.__deadlineGate.advanceMs(700);
        window.__deadlineGate.flushDue();
        const settled = window.__game.getState();
        const resolveCount = window.__game.getAudioLog().filter((e) => e.event === 'round_end_resolve').length;
        window.__deadlineGate.disarm();
        return {
          preWord,
          afterMoveScreen,
          upPrevented: upEvt.defaultPrevented,
          screen: settled.screen,
          score: settled.score,
          foundWords: settled.foundWords,
          unlockedSpecimens: settled.unlockedSpecimens,
          ceremonyPhase: settled.ceremony.phase,
          resolveCount,
        };
      }, pts);

      t.equal(dragRes.preWord, 'QUART', 'touch drag built QUART before zero');
      t.equal(dragRes.afterMoveScreen, 'S09_EXPIRY_AUTO_COMMIT', 'late pointermove onto cell 6 triggers expiry synchronously');
      t.equal(dragRes.upPrevented, true, 'held pointerup release across zero consumed');
      t.equal(dragRes.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'settled to Rival Assay S10');
      t.equal(dragRes.score, 8, 'pointer move/release across zero pays 8 for QUART (not 19)');
      t.equal(JSON.stringify(dragRes.foundWords), '["QUART"]', 'only QUART claimed');
      t.equal(dragRes.unlockedSpecimens.length, 0, 'no Specimen unlocked on late drag');
      t.equal(dragRes.ceremonyPhase, 'beat1a', 'held pointer release did not skip Rival tally or replay');
      t.equal(dragRes.resolveCount, 1, 'exactly one expiry resolution');

      // 3. Late Pause & Trace Preview click after zero cannot pause or extend
      const raceRes = await page.evaluate((fx) => {
        const out = {};
        for (const action of ['pause', 'preview', 'rotate', 'backspace']) {
          window.__deadlineGate.disarm();
          window.__game.act('setForcedBoard', { ...fx, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
          window.__deadlineGate.arm();
          window.__game.act('setTimeRemaining', 1);
          window.__game.act('typeWord', { word: 'QUART', submit: false });
          window.__deadlineGate.advanceMs(3);
          if (action === 'pause') document.getElementById('btn-pause').click();
          else if (action === 'preview') document.getElementById('btn-trace-preview').click();
          else if (action === 'rotate') document.getElementById('btn-rotate-cw').click();
          else if (action === 'backspace') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', bubbles: true, cancelable: true }));
          const imm = window.__game.getState();
          window.__deadlineGate.flushDue();
          window.__deadlineGate.advanceMs(700);
          window.__deadlineGate.flushDue();
          const fin = window.__game.getState();
          out[action] = { immScreen: imm.screen, finScreen: fin.screen, score: fin.score, words: fin.foundWords };
        }
        window.__deadlineGate.disarm();
        return out;
      }, QUARTZ_FIXTURE);

      for (const action of ['pause', 'preview', 'rotate', 'backspace']) {
        t.equal(raceRes[action].immScreen, 'S09_EXPIRY_AUTO_COMMIT', `${action}: late input settles immediately`);
        t.equal(raceRes[action].finScreen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${action}: settles cleanly to S10`);
        t.equal(raceRes[action].score, 8, `${action}: preserves QUART for 8`);
      }

      // 4. Control: timely Z BEFORE zero earns QUARTZ (19 pts + Specimen AR-GQ-01)
      await page.evaluate((fx) => {
        window.__deadlineGate.disarm();
        window.__game.act('setForcedBoard', { ...fx, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        window.__deadlineGate.arm();
        window.__game.act('setTimeRemaining', 1);
      }, QUARTZ_FIXTURE);
      for (const ch of ['KeyQ', 'KeyA', 'KeyR', 'KeyT', 'KeyZ']) {
        await page.keyboard.press(ch);
      }
      const timely = await page.evaluate(() => {
        window.__deadlineGate.advanceMs(2);
        window.__deadlineGate.flushDue();
        window.__deadlineGate.advanceMs(700);
        window.__deadlineGate.flushDue();
        const st = window.__game.getState();
        window.__deadlineGate.disarm();
        return { score: st.score, foundWords: st.foundWords, unlockedSpecimens: st.unlockedSpecimens };
      });
      t.equal(timely.score, 19, 'timely Z before zero earns 19');
      t.equal(JSON.stringify(timely.foundWords), '["QUARTZ"]', 'timely Z banks QUARTZ');
      t.equal(JSON.stringify(timely.unlockedSpecimens), '["AR-GQ-01"]', 'timely Z unlocks Clear Mount Ida Quartz');
    },
  },
];

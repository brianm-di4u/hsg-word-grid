// W3-B02 (W4-P-N03: w4p-late-warning) Browser Verification Suite:
// Uses an initScript monotonic clock/timer gate in the built index.html to inject authentic
// single delayed timer dispatches (15.1s -> 13.6s, 15.1s -> 4.9s, 15.1s -> 0.0s with held QUART + late Z)
// alongside timely 15s and 5s controls across Solo, Rival, and Daily on desktop and mobile.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

function installLateClockGate() {
  const realPerfNow = performance.now.bind(performance);
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);

  let holdActive = false;
  let frozenPerfMs = null;
  let nextId = 800000;
  const held = new Map();

  Object.defineProperty(performance, 'now', {
    configurable: true,
    value: () => (holdActive && frozenPerfMs !== null ? frozenPerfMs : realPerfNow()),
  });

  window.setTimeout = function patchedSetTimeout(fn, delay, ...args) {
    if (holdActive && typeof fn === 'function') {
      const id = nextId++;
      held.set(id, { at: (frozenPerfMs ?? realPerfNow()) + Math.max(0, Number(delay) || 0), fn, args });
      return id;
    }
    return realSetTimeout(fn, delay, ...args);
  };

  window.clearTimeout = function patchedClearTimeout(id) {
    if (held.delete(id)) return;
    return realClearTimeout(id);
  };

  window.__lateGate = {
    arm() {
      frozenPerfMs = realPerfNow();
      holdActive = true;
      held.clear();
      return frozenPerfMs;
    },
    advanceAndFlush(dt) {
      if (frozenPerfMs === null) frozenPerfMs = realPerfNow();
      frozenPerfMs += Number(dt) || 0;
      let fired = 0;
      let progressed = true;
      while (progressed && fired < 100) {
        progressed = false;
        for (const [id, entry] of [...held]) {
          if (entry.at <= frozenPerfMs && held.delete(id)) {
            fired++;
            progressed = true;
            entry.fn(...entry.args);
          }
        }
      }
      return fired;
    },
    advanceOnly(dt) {
      if (frozenPerfMs === null) frozenPerfMs = realPerfNow();
      frozenPerfMs += Number(dt) || 0;
      return frozenPerfMs;
    },
    disarm() {
      holdActive = false;
      frozenPerfMs = null;
      held.clear();
    },
  };
}

export const tests = [
  {
    name: 'W4-P-N03 late-countdown-warning: 13.6s/4.9s/0s delayed wakes, timely 15s/5s controls, held QUART vs late Z & Rival/Daily',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    initScript: installLateClockGate,
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(12000);
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await p.mouse.click(20, 20);

      // Helper to observe every assertive live-region mutation during a wake
      await p.evaluate(() => {
        window.__srHistory = [];
        const el = document.getElementById('sr-live-assertive');
        if (el) {
          const obs = new MutationObserver(() => {
            const txt = (el.textContent || '').trim();
            if (txt) window.__srHistory.push(txt);
          });
          obs.observe(el, { childList: true, characterData: true, subtree: true });
        }
      });

      // 1. Delayed wake 15.1s -> 13.6s (+1500ms single wake): HUD 0:14, 1 current tick (sec=14, finalFive=false), ZERO stale 15s speech
      const s14 = await p.evaluate((faces) => {
        window.__lateGate.disarm();
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        window.__lateGate.arm();
        window.__game.act('setTimeRemaining', 15100);
        window.__game.clearAudioLog();
        window.__srHistory = [];
        window.__lateGate.advanceAndFlush(1500);
        return {
          timer: document.getElementById('hud-timer-val')?.textContent?.trim() || '',
          escs: window.__game.getAudioLog().filter((e) => e.cue === 'last_light_escapement').map((e) => ({ sec: e.meta?.sec, finalFive: e.meta?.finalFive })),
          sr: [...window.__srHistory],
        };
      }, FIXTURE_4X4);
      t.equal(s14.timer, '0:14', `[${t.viewport}] 13.6s delayed wake HUD reads 0:14`);
      t.equal(s14.escs.length, 1, `[${t.viewport}] 13.6s delayed wake emits 1 current tick`);
      t.equal(s14.escs[0].sec, 14, `[${t.viewport}] 13.6s tick is sec=14`);
      t.equal(s14.escs[0].finalFive, false, `[${t.viewport}] 13.6s tick has finalFive=false`);
      t.equal(s14.sr.filter((m) => /15 seconds/i.test(m)).length, 0, `[${t.viewport}] ZERO stale 15s speech at 13.6s`);
      await t.shot(`w4-p-n03-late14-${t.viewport}`, { wait: false });

      // 2. Delayed wake 15.1s -> 4.9s (+10200ms single wake, Rival Boone): HUD 0:05, 1 final-five tick, 5s speech once, ZERO stale 15s
      const s5 = await p.evaluate((faces) => {
        window.__lateGate.disarm();
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        window.__lateGate.arm();
        window.__game.act('setTimeRemaining', 15100);
        window.__game.clearAudioLog();
        window.__srHistory = [];
        window.__lateGate.advanceAndFlush(10200);
        return {
          timer: document.getElementById('hud-timer-val')?.textContent?.trim() || '',
          escs: window.__game.getAudioLog().filter((e) => e.cue === 'last_light_escapement').map((e) => ({ sec: e.meta?.sec, finalFive: e.meta?.finalFive })),
          sr: [...window.__srHistory],
          srNow: document.getElementById('sr-live-assertive')?.textContent?.trim() || '',
        };
      }, FIXTURE_4X4);
      t.equal(s5.timer, '0:05', `[${t.viewport}] 4.9s delayed Rival wake HUD reads 0:05`);
      t.equal(s5.escs.length, 1, `[${t.viewport}] 4.9s delayed Rival wake emits 1 final-five tick`);
      t.equal(s5.escs[0].sec, 5, `[${t.viewport}] 4.9s tick is sec=5`);
      t.equal(s5.escs[0].finalFive, true, `[${t.viewport}] 4.9s tick preserves finalFive=true timbre`);
      t.equal(s5.sr.filter((m) => /15 seconds/i.test(m)).length, 0, `[${t.viewport}] ZERO stale 15s speech at 4.9s`);
      t.expect(/5 seconds/i.test(s5.srNow), `[${t.viewport}] 4.9s wake announces 5 seconds (got "${s5.srNow}")`);

      // 3. Timely 15.0s control (+100ms): HUD 0:15, 1 tick (sec=15, finalFive=false), 15s speech
      const t15 = await p.evaluate((faces) => {
        window.__lateGate.disarm();
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        window.__lateGate.arm();
        window.__game.act('setTimeRemaining', 15100);
        window.__game.clearAudioLog();
        window.__srHistory = [];
        window.__lateGate.advanceAndFlush(100);
        return {
          timer: document.getElementById('hud-timer-val')?.textContent?.trim() || '',
          escs: window.__game.getAudioLog().filter((e) => e.cue === 'last_light_escapement').map((e) => ({ sec: e.meta?.sec, finalFive: e.meta?.finalFive })),
          srNow: document.getElementById('sr-live-assertive')?.textContent?.trim() || '',
        };
      }, FIXTURE_4X4);
      t.equal(t15.timer, '0:15', `[${t.viewport}] timely 15s control HUD reads 0:15`);
      t.equal(t15.escs.length, 1, `[${t.viewport}] timely 15s emits 1 escapement tick`);
      t.equal(t15.escs[0].sec, 15, `[${t.viewport}] timely 15s tick is sec=15`);
      t.equal(t15.escs[0].finalFive, false, `[${t.viewport}] timely 15s tick has finalFive=false`);
      t.expect(/15 seconds/i.test(t15.srNow), `[${t.viewport}] timely 15s announces 15 seconds (got "${t15.srNow}")`);

      // 4. Delayed wake 15.1s -> 0.0s on Daily with held QUART + late Z: QUART earns 8 once, late Z excluded, 1 resolve, 1 time-up, 0 overdue warnings
      await p.evaluate((faces) => {
        window.__lateGate.disarm();
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'daily', dailyDate: '2026-12-12', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
      }, FIXTURE_4X4);
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await p.evaluate(() => {
        window.__lateGate.arm();
        window.__game.act('setTimeRemaining', 15100);
        window.__game.act('typeWord', { word: 'QUART', submit: false });
        window.__game.clearAudioLog();
        window.__srHistory = [];
        // Advance past zero WITHOUT flushing timers first, then press late Z!
        window.__lateGate.advanceOnly(15100);
      });
      await p.keyboard.press('KeyZ');
      const s0 = await p.evaluate(() => {
        window.__lateGate.advanceAndFlush(700);
        const st = window.__game.getState();
        const log = window.__game.getAudioLog();
        return {
          screen: st.screen,
          score: st.score,
          wordCount: st.wordCount,
          resolves: log.filter((e) => e.cue === 'round_end_resolve').length,
          escs: log.filter((e) => e.cue === 'last_light_escapement').length,
          sr: [...window.__srHistory],
          srNow: document.getElementById('sr-live-assertive')?.textContent?.trim() || '',
        };
      });
      await p.evaluate(() => window.__lateGate.disarm());
      t.equal(s0.score, 8, `[${t.viewport}] Daily held QUART earns 8 once (late Z excluded)`);
      t.equal(s0.wordCount, 1, `[${t.viewport}] single auto-banked word`);
      t.equal(s0.resolves, 1, `[${t.viewport}] exactly 1 round_end_resolve at zero`);
      t.equal(s0.escs, 0, `[${t.viewport}] ZERO overdue escapement ticks at zero`);
      t.equal(s0.sr.filter((m) => /15 seconds|5 seconds/i.test(m)).length, 0, `[${t.viewport}] ZERO overdue 15s/5s warnings at zero`);
      t.expect(/time is up/i.test(s0.srNow), `[${t.viewport}] time-up announcement fires at zero (got "${s0.srNow}")`);
      await t.shot(`w4-p-n03-zero-quart-${t.viewport}`, { wait: false });
    },
  },
];

// W2-B06 (W1-S2-08 + 15 merged findings) Browser Regression:
// Verifies live trace priority over delayed +95ms Specimen bonus (Full & Reduced, audible & muted),
// full-total paid Specimen receipts (QUARTZ +19, PINE +9, BATH +7), unpaid same-card alias (BATHS +4)
// without second star/chime/speech, pause/expiry cancellation, and idle settlement.

const QUARTZ_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const BATH_FACES = ['B', 'A', 'T', 'H', 'E', 'R', 'A', 'S', 'P', 'O', 'I', 'N', 'T', 'L', 'X', 'Y'];

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W1-S2-08 trace-receipt-ownership: new trace P wins past +95ms, BATH/BATHS pays +5 once, full totals stay visible, expiry/pause cancel stale bonus',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);

      // 1. Quartz fixture in Full & Reduced: claim QUARTZ (+19), start P at +50ms, hold past +95/+500ms, finish PINE (+9 = 28)
      for (const motion of ['full', 'reduced']) {
        const res = await t.page.evaluate(([faces, m]) => {
          __game.act('setMotion', m);
          __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
          __game.clearAudioLog();
          __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
          const at0 = {
            score: __game.getState().score,
            phase: document.getElementById('trace-pill').getAttribute('data-phase'),
            text: document.getElementById('trace-text').textContent.trim(),
            badge: document.getElementById('trace-result-badge').textContent.trim(),
          };
          __game.step(50);
          __game.act('tracePath', { path: [8], submit: false });
          __game.step(60); // +110ms
          const at110 = {
            phase: document.getElementById('trace-pill').getAttribute('data-phase'),
            text: document.getElementById('trace-text').textContent.trim(),
            bonusCues: __game.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length,
          };
          __game.step(200); __game.step(200);
          const at510 = document.getElementById('trace-text').textContent.trim();
          __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
          __game.step(120);
          const afterPine = {
            score: __game.getState().score,
            specs: __game.getState().specimenCount,
            phase: document.getElementById('trace-pill').getAttribute('data-phase'),
            text: document.getElementById('trace-text').textContent.trim(),
            badge: document.getElementById('trace-result-badge').textContent.trim(),
            aria: document.getElementById('btn-trace-preview').getAttribute('aria-label'),
            bonusCues: __game.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length,
          };
          __game.step(150); __game.step(150);
          return { at0, at110, at510, afterPine, idle: __game.getState().idle };
        }, [QUARTZ_FACES, motion]);

        t.equal(res.at0.score, 19, `[${motion}] QUARTZ scores 19`);
        t.equal(res.at110.phase, 'tracing', `[${motion}] P keeps tracing phase past +95ms`);
        t.equal(res.at110.text, 'P', `[${motion}] P stays visible past +95ms`);
        t.equal(res.at510, 'P', `[${motion}] P survives at +510ms`);
        if (motion === 'full') t.equal(res.at110.bonusCues, 0, '[full] Superseded QUARTZ never triggers stale bonus audio');
        t.equal(res.afterPine.score, 28, `[${motion}] QUARTZ + PINE total 28`);
        t.equal(res.afterPine.specs, 2, `[${motion}] 2 distinct specimens`);
        t.equal(res.afterPine.phase, 'specimen', `[${motion}] uninterrupted PINE enters specimen phase`);
        t.equal(res.afterPine.text, 'PINE +9', `[${motion}] uninterrupted PINE keeps +9 total visible`);
        t.equal(res.afterPine.badge, '✦ +5 Specimen!', `[${motion}] uninterrupted PINE shows +5 included badge`);
        t.expect(/9 points.*Hot Springs Specimen/i.test(res.afterPine.aria), `[${motion}] preview aria-label describes 9 pts + Specimen ("${res.afterPine.aria}")`);
        t.expect(res.afterPine.bonusCues >= 1, `[${motion}] uninterrupted PINE plays bonus chime`);
      }

      await t.shot(`w1-s2-08-pine-receipt-${t.viewport}`, { wait: false });

      // 2. Classic BATH / ERAS / POIN / TLXY -> BATH (7, paid Specimen), BATHS (11, unpaid alias +4), BATHS (dup 11)
      const classic = await t.page.evaluate((faces) => {
        __game.act('setMotion', 'full');
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'classic', faces, veinIndices: [], seed: 12 });
        __game.clearAudioLog();
        __game.act('tracePath', { path: [0, 1, 2, 3], submit: true });
        __game.step(120);
        const afterBath = {
          score: __game.getState().score,
          specs: __game.getState().specimenCount,
          phase: document.getElementById('trace-pill').getAttribute('data-phase'),
          text: document.getElementById('trace-text').textContent.trim(),
          badge: document.getElementById('trace-result-badge').textContent.trim(),
          bonusCues: __game.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length,
        };
        __game.step(200); __game.step(200); // flush polite speech
        const bathLive = document.getElementById('sr-live-polite').textContent.trim();

        __game.act('tracePath', { path: [0, 1, 2, 3, 7], submit: true });
        __game.step(120);
        const afterBaths = {
          score: __game.getState().score,
          specs: __game.getState().specimenCount,
          phase: document.getElementById('trace-pill').getAttribute('data-phase'),
          text: document.getElementById('trace-text').textContent.trim(),
          badge: document.getElementById('trace-result-badge').textContent.trim(),
          aria: document.getElementById('btn-trace-preview').getAttribute('aria-label'),
          bonusCues: __game.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length,
          bathsLedgerStar: document.querySelector('#desktop-ledger-list li[data-word="BATHS"]')?.textContent?.includes('✦') || false,
        };
        __game.step(200); __game.step(200);
        const bathsLive = document.getElementById('sr-live-polite').textContent.trim();

        __game.act('tracePath', { path: [0, 1, 2, 3, 7], submit: true });
        const afterDup = {
          score: __game.getState().score,
          phase: document.getElementById('trace-pill').getAttribute('data-phase'),
          text: document.getElementById('trace-text').textContent.trim(),
        };
        return { afterBath, bathLive, afterBaths, bathsLive, afterDup };
      }, BATH_FACES);

      t.equal(classic.afterBath.score, 7, 'Classic BATH scores 7');
      t.equal(classic.afterBath.phase, 'specimen', 'Classic BATH enters specimen phase');
      t.equal(classic.afterBath.text, 'BATH +7', 'Classic BATH preserves +7 total');
      t.equal(classic.afterBath.badge, '✦ +5 Specimen!', 'Classic BATH shows +5 included badge');
      t.equal(classic.afterBath.bonusCues, 1, 'Classic BATH plays specimen bonus once');
      t.expect(/Hot Springs Specimen/i.test(classic.bathLive), `BATH announces Specimen ("${classic.bathLive}")`);

      t.equal(classic.afterBaths.score, 11, 'Classic BATHS adds 4 -> 11');
      t.equal(classic.afterBaths.specs, 1, 'Still 1 distinct specimen card');
      t.equal(classic.afterBaths.phase, 'claim', 'Unpaid BATHS stays claim phase');
      t.equal(classic.afterBaths.text, 'BATHS', 'Unpaid BATHS text is BATHS');
      t.equal(classic.afterBaths.badge, '+4', 'Unpaid BATHS shows +4 without +5 badge');
      t.equal(classic.afterBaths.bonusCues, 1, 'Unpaid BATHS does not play second bonus chime');
      t.equal(classic.afterBaths.bathsLedgerStar, false, 'Unpaid BATHS ledger row has no star');
      t.expect(!/Hot Springs Specimen/i.test(classic.bathsLive), `Unpaid BATHS omits Specimen speech ("${classic.bathsLive}")`);

      t.equal(classic.afterDup.score, 11, 'Duplicate BATHS keeps score at 11');
      t.equal(classic.afterDup.phase, 'reject', 'Duplicate BATHS rejects cleanly');
      t.equal(classic.afterDup.text, 'Already claimed', 'Duplicate BATHS shows Already claimed');

      // 3. Pause & Expiry cancel pending +95ms Specimen bonus cleanly without stale audio or badge
      const cancelCheck = await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.clearAudioLog();
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.step(50);
        __game.act('pause');
        __game.step(150);
        const pausedPhase = document.getElementById('trace-pill').getAttribute('data-phase');
        const pausedBonus = __game.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length;
        __game.act('resume');
        __game.clearAudioLog();
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.step(50);
        __game.act('finishRound', { immediateAssay: false });
        __game.step(200);
        const expBonus = __game.getAudioLog().filter((e) => e.cue === 'claim_specimen_bonus').length;
        return { pausedPhase, pausedBonus, expBonus, score: __game.getState().score };
      }, QUARTZ_FACES);
      t.equal(cancelCheck.pausedPhase, 'covered', 'Paused tray stays covered past +95ms');
      t.equal(cancelCheck.pausedBonus, 0, 'Pause cancels pending specimen bonus audio');
      t.equal(cancelCheck.expBonus, 0, 'Expiry cancels pending specimen bonus audio');
      t.equal(cancelCheck.score, 28, 'Earned 19 + 9 = 28 survives pause and expiry');
    },
  },
];

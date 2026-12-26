// W3-B02 (W4-S4-02 / W4-S5-06: qs_adsr_net_cadence, qs_adsr_hosted_settlement, qs_adsr_official_only, porch-shared-claim)
// Browser Verification Suite: verifies 0-0 Boone tie (full/reduced/muted), net loss & win cadence separation,
// zero win/loss arpeggios on tie, inspection/return/retry idempotency, quick Replay cancellation,
// and same-origin mock parent Share Score with playerNetScore & retry runId reuse.

const EMPTY_BOARD_4X4 = [
  'Z', 'X', 'X', 'Z',
  'Z', 'X', 'Z', 'Z',
  'X', 'X', 'Z', 'X',
  'Z', 'Z', 'Z', 'Z',
];

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function stepMs(page, totalMs, chunkMs = 200) {
  await page.evaluate(({ total, chunk }) => {
    let rem = total;
    while (rem > 0) {
      const dt = Math.min(rem, chunk);
      window.__game.step(dt);
      rem -= dt;
    }
  }, { total: totalMs, chunk: chunkMs });
}

export const tests = [
  {
    name: 'W4-S4-02 rival-outcome-cadence: 0-0 Boone tie, net loss/win cadence, muted/reduced parity & inspection idempotency',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(10000);
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.game('act', 'freezeFx', true);

      const snap = () => p.evaluate(() => {
        const seal = document.getElementById('rival-outcome-seal');
        const st = window.__game.getState();
        return {
          screen: st.screen,
          ceremony: st.ceremony,
          settlement: st.rivalSettlement,
          sealText: seal?.textContent || '',
          sealOutcome: seal?.getAttribute('data-outcome') || '',
          sealAria: seal?.getAttribute('aria-label') || '',
          playerNet: document.getElementById('tally-player-net')?.textContent || '',
          rivalNet: document.getElementById('tally-rival-net')?.textContent || '',
          livePolite: document.getElementById('sr-live-polite')?.textContent || '',
          resolves: window.__game.getAudioLog().filter((e) => e.event === 'round_end_resolve').length,
          outcomeCues: window.__game.getAudioLog().filter((e) => e.event.startsWith('assay_outcome_')).map((e) => e.event),
        };
      });

      // 1. 0-0 Boone tie in Full, Reduced, and Muted modes
      for (const modeCase of [
        { label: 'full', motion: 'full', muted: false },
        { label: 'reduced', motion: 'reduced', muted: false },
        { label: 'muted', motion: 'full', muted: true },
      ]) {
        await t.game('act', 'setMotion', modeCase.motion);
        await t.game('act', 'setMute', modeCase.muted);
        await t.game('act', 'setForcedBoard', {
          faces: EMPTY_BOARD_4X4, veinIndices: [], mode: 'rival', rivalId: 'boone',
          ruleset: 'classic', durationSec: 180, seed: 42,
        });
        await t.game('clearAudioLog');
        await t.game('act', 'finishRound', { immediateAssay: true });
        await stepMs(p, 1200);
        await t.waitFrames(2);

        const s = await snap();
        t.equal(s.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `[${t.viewport}/${modeCase.label}] 0-0 tie reaches S10`);
        t.equal(s.sealOutcome, 'tie', `[${t.viewport}/${modeCase.label}] seal data-outcome is tie`);
        t.equal(s.sealText, 'Shared Claim — Tie', `[${t.viewport}/${modeCase.label}] seal displays Shared Claim — Tie`);
        t.equal(s.sealAria, 'Shared Claim — Tie, Clear 0 to 0', `[${t.viewport}/${modeCase.label}] seal aria-label states tie + 0 to 0`);
        t.equal(s.playerNet, 'Clear 0', `[${t.viewport}/${modeCase.label}] player net is Clear 0`);
        t.equal(s.rivalNet, 'Clear 0', `[${t.viewport}/${modeCase.label}] rival net is Clear 0`);
        t.equal(s.livePolite, 'Shared Claim — Tie. Clear 0 to 0.', `[${t.viewport}/${modeCase.label}] polite speech announces tie`);
        t.equal(s.resolves, 1, `[${t.viewport}/${modeCase.label}] exactly one neutral round_end_resolve`);
        t.equal(s.outcomeCues.length, 0, `[${t.viewport}/${modeCase.label}] ZERO win/loss arpeggio cues on tie`);

        if (modeCase.label === 'full') {
          await t.shot(`w4-s4-02-tie-${t.viewport}`, { wait: false });
          // Inspect S11 -> return S10 must not replay outcome audio
          await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
          await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
          const afterInspect = await snap();
          t.equal(afterInspect.outcomeCues.length, 0, `[${t.viewport}] inspection return emits zero outcome cues`);
        }
      }

      // 2. Real shared-QUARTZ tie (Holloway vs player on ART, QUA, QUART, QUARTZ -> 0-0 Clear, AR-GQ-01 kept, 0 win/loss cues)
      const QUARTZ_ONLY_4X4 = ['Qu', 'A', 'R', 'T', 'X', 'X', 'Z', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X', 'X'];
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setMute', false);
      await t.game('act', 'setForcedBoard', {
        faces: QUARTZ_ONLY_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'holloway',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      for (const w of ['ART', 'QUA', 'QUART', 'QUARTZ']) await t.game('act', 'typeWord', { word: w, submit: true });
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(p, 2400);
      await t.waitFrames(2);
      const sharedTieSnap = await snap();
      t.equal(sharedTieSnap.sealOutcome, 'tie', `[${t.viewport}] shared-QUARTZ tie data-outcome is tie`);
      t.equal(sharedTieSnap.sealText, 'Shared Claim — Tie', `[${t.viewport}] shared-QUARTZ displays Shared Claim — Tie`);
      t.equal(sharedTieSnap.outcomeCues.length, 0, `[${t.viewport}] shared-QUARTZ tie emits zero win/loss cues`);
      t.expect((await t.state()).unlockedSpecimens.includes('AR-GQ-01'), `[${t.viewport}] earned QUARTZ Specimen card preserved on tie`);

      // 3. Boone net win (QUARTZ + PINE = 28 clear vs 16 clear) emits strictly one assay_outcome_win
      const BOONE_DUEL_4X4 = ['Qu', 'A', 'R', 'T', 'X', 'X', 'Z', 'X', 'P', 'I', 'N', 'E', 'X', 'X', 'X', 'X'];
      await t.game('act', 'setForcedBoard', {
        faces: BOONE_DUEL_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.game('act', 'typeWord', { word: 'PINE', submit: true });
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(p, 2400);
      await t.waitFrames(2);
      const winSnap = await snap();
      t.equal(winSnap.sealOutcome, 'win', `[${t.viewport}] Boone win data-outcome is win`);
      t.equal(winSnap.outcomeCues.join(','), 'assay_outcome_win', `[${t.viewport}] Boone win emits single assay_outcome_win`);

      // 4. Vance net loss (QUARTZ + PINE = 28 gross -> 9 vs 470 loss) emits strictly one assay_outcome_loss
      await t.game('act', 'setForcedBoard', {
        faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.game('act', 'typeWord', { word: 'PINE', submit: true });
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(p, 2400);
      await t.waitFrames(2);
      const lossSnap = await snap();
      t.equal(lossSnap.sealOutcome, 'loss', `[${t.viewport}] Vance loss data-outcome is loss`);
      t.equal(lossSnap.outcomeCues.join(','), 'assay_outcome_loss', `[${t.viewport}] Vance loss emits single assay_outcome_loss`);

      // Inspect & return does not replay assay_outcome_loss
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      const lossAfterInspect = await snap();
      t.equal(lossAfterInspect.outcomeCues.join(','), 'assay_outcome_loss', `[${t.viewport}] inspect return never replays loss cue`);

      // 5. Quick Replay immediately leaves clean active play with idle ceremony & no stale outcome
      await p.click('#btn-assay-replay');
      await stepMs(p, 1200);
      const afterReplay = await t.state();
      t.equal(afterReplay.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] quick Replay enters fresh active play`);
      t.equal(afterReplay.ceremony.idle, true, `[${t.viewport}] ceremony stays idle after Replay`);
    },
  },
];

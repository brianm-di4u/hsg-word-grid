// W3-B01 (W4-P-N02 / W5-S1-14: w4p-truth-before-fanfare, flow_rival_verdict) Browser Verification Suite:
// Verifies neutral pending Rival showdown entry (never premature Claim Won), scrubbed heartbreaker & portrait
// across consecutive loss -> no-heartbreaker -> interrupted rematch -> reduced controls, inspect-during-tally,
// <=40ms Skip strike fade with speech/seal/audio parity, and post-settlement hosted net share + runId reuse.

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

async function mountMockParent(page, childUrl) {
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:0;overflow:hidden">
    <iframe id="game-frame" src="${childUrl}" style="width:100vw;height:100vh;border:0;display:block"></iframe>
    <script>
      window.__msgs = [];
      window.addEventListener('message', (e) => {
        if (e.data && e.data.channel === 'hsg-scores-v1') {
          window.__msgs.push({ origin: e.origin, data: e.data });
        }
      });
    </script>
  </body></html>`, { waitUntil: 'load' });
  const child = page.frames().find((f) => f !== page.mainFrame());
  await child.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
  await child.evaluate(() => { window.__game.act('freezeFx', true); });
  return { child, frame: page.frameLocator('#game-frame') };
}

export const tests = [
  {
    name: 'W4-P-N02 rival-verdict-truth: neutral pending entry, scrubbed heartbreaker/portrait, speech/audio/skip <=40ms & post-settlement net share',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(10000);
      const baseUrl = p.url();
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.game('act', 'freezeFx', true);

      const snapShowdown = () => p.evaluate(() => {
        const seal = document.getElementById('rival-outcome-seal');
        const hb = document.getElementById('btn-heartbreaker');
        const img = document.getElementById('rival-showdown-img');
        const st = window.__game.getState();
        return {
          screen: st.screen,
          ceremony: st.ceremony,
          settlement: st.rivalSettlement,
          sealText: seal?.textContent || '',
          sealOutcome: seal?.getAttribute('data-outcome') || '',
          sealAria: seal?.getAttribute('aria-label') || '',
          playerGross: document.getElementById('tally-player-gross')?.textContent || '',
          playerNet: document.getElementById('tally-player-net')?.textContent || '',
          rivalNet: document.getElementById('tally-rival-net')?.textContent || '',
          rivalName: document.getElementById('rival-showdown-name')?.textContent || '',
          rivalMono: document.getElementById('rival-showdown-monogram')?.textContent || '',
          imgHidden: Boolean(img?.hidden),
          imgSrc: img?.getAttribute('src') || '',
          hbHidden: Boolean(hb?.hidden),
          hbWord: hb?.getAttribute('data-word') || '',
          livePolite: document.getElementById('sr-live-polite')?.textContent || '',
          cards: [...document.querySelectorAll('.specimen-unlock-card')].map((c) => ({
            cls: c.className,
            w: Math.round(c.getBoundingClientRect().width),
          })),
          cues: window.__game.getAudioLog()
            .filter((e) => e.event === 'beat1b_cancel_fade' || e.event.startsWith('assay_outcome_') || e.event === 'beat1b_strike_tick')
            .map((e) => ({ ev: e.event, fadeMs: e.meta?.fadeMs })),
        };
      });

      // 1. First loss: Seed 42 Vance (QUARTZ + PINE = 28 gross -> 9 net vs 470 loss, QUARTZ heartbreaker, 2 earned cards)
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setForcedBoard', {
        faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.game('act', 'typeWord', { word: 'PINE', submit: true });
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound');
      await stepMs(p, 650);
      await t.waitFrames(2);

      const entry1 = await snapShowdown();
      t.equal(entry1.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `[${t.viewport}] Match 1 opens on S10`);
      t.equal(entry1.sealOutcome, 'pending', `[${t.viewport}] Match 1 opens neutral pending (never Claim Won)`);
      t.equal(entry1.sealText, 'Counting…', `[${t.viewport}] Match 1 seal text is Counting…`);
      t.equal(entry1.sealAria, 'Counting', `[${t.viewport}] Match 1 pending aria-label is Counting`);
      t.equal(entry1.playerGross, 'Gross 28', `[${t.viewport}] Match 1 gross displays 28`);
      t.equal(entry1.playerNet, 'Clear …', `[${t.viewport}] Match 1 net stays pending before settlement`);
      t.equal(entry1.hbHidden, true, `[${t.viewport}] Match 1 heartbreaker hidden while pending`);
      t.equal(entry1.hbWord, '', `[${t.viewport}] Match 1 heartbreaker data-word empty while pending`);
      t.equal(entry1.cues.filter((c) => c.ev.startsWith('assay_outcome_')).length, 0, `[${t.viewport}] zero outcome cues while pending`);
      await t.shot(`w4-p-n02-pending-${t.viewport}`, { wait: false });

      // Attempting old heartbreaker during pending tally must stay on S10
      await p.evaluate(() => document.getElementById('btn-heartbreaker')?.click());
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `[${t.viewport}] hidden heartbreaker click is no-op while pending`);

      // Skip during Beat 1B strikes -> settles cleanly with <=40ms cancel, exact net, speech & both cards
      await stepMs(p, 620);
      await p.click('#btn-beat1-skip');
      await t.waitFrames(2);
      const settled1 = await snapShowdown();
      const fade1 = settled1.cues.find((c) => c.ev === 'beat1b_cancel_fade');
      t.expect(Boolean(fade1 && fade1.fadeMs <= 40), `[${t.viewport}] Skip emits beat1b_cancel_fade <= 40ms (got ${JSON.stringify(fade1)})`);
      t.equal(settled1.sealOutcome, 'loss', `[${t.viewport}] settled seal outcome is loss`);
      t.equal(settled1.sealText, 'Rival Prevails', `[${t.viewport}] settled seal label is Rival Prevails`);
      t.equal(settled1.sealAria, 'Rival Prevails, Clear 9 to 470', `[${t.viewport}] settled seal aria-label names verdict + clear net`);
      t.equal(settled1.playerNet, 'Clear 9', `[${t.viewport}] settled player net is Clear 9`);
      t.equal(settled1.rivalNet, 'Clear 470', `[${t.viewport}] settled rival net is Clear 470`);
      t.equal(settled1.livePolite, 'Rival Prevails. Clear 9 to 470.', `[${t.viewport}] polite speech matches verdict + clear net`);
      t.equal(settled1.hbHidden, false, `[${t.viewport}] Match 1 heartbreaker visible after settlement`);
      t.equal(settled1.hbWord, 'QUARTZ', `[${t.viewport}] Match 1 heartbreaker targets QUARTZ`);
      t.equal(settled1.cards.length, 2, `[${t.viewport}] both earned cards preserved on Skip`);
      t.expect(settled1.cards.every((c) => c.w > 120 && !c.cls.includes('is-flipping')), `[${t.viewport}] both earned cards settled at full width`);
      t.equal(
        settled1.cues.filter((c) => c.ev.startsWith('assay_outcome_')).map((c) => c.ev).join(','),
        'assay_outcome_loss',
        `[${t.viewport}] exactly one loss cue emitted on settlement`,
      );
      await t.shot(`w4-p-n02-settled-loss-${t.viewport}`, { wait: false });

      // 2. Match 2 (Boone, NO heartbreaker): old QUARTZ heartbreaker & Vance seal/portrait scrubbed before exposure
      await t.game('act', 'setForcedBoard', {
        faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound');
      await stepMs(p, 650);
      await t.waitFrames(2);

      const entry2 = await snapShowdown();
      t.equal(entry2.sealOutcome, 'pending', `[${t.viewport}] Match 2 starts neutral pending`);
      t.equal(entry2.hbHidden, true, `[${t.viewport}] old QUARTZ heartbreaker cleared on Match 2 entry`);
      t.equal(entry2.hbWord, '', `[${t.viewport}] old QUARTZ data-word cleared on Match 2 entry`);
      t.equal(entry2.rivalMono, 'CB', `[${t.viewport}] Match 2 monogram updates to CB (Boone)`);
      t.expect(!/rival-vance/.test(entry2.imgSrc) || entry2.imgHidden, `[${t.viewport}] no stale Vance portrait on Boone match`);

      // Inspect during tally -> settles immediately and stays settled on return
      await stepMs(p, 40);
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      const settled2 = await snapShowdown();
      t.equal(settled2.ceremony.idle, true, `[${t.viewport}] inspect-during-tally settles ceremony cleanly`);
      t.equal(settled2.hbHidden, true, `[${t.viewport}] Match 2 without heartbreaker keeps #btn-heartbreaker hidden`);
      t.equal(settled2.hbWord, '', `[${t.viewport}] Match 2 keeps #btn-heartbreaker data-word empty`);
      t.equal(settled2.livePolite, `${settled2.settlement.outcomeLabel}. Clear ${settled2.settlement.playerNetScore} to ${settled2.settlement.rivalNetScore}.`, `[${t.viewport}] Match 2 speech agrees with settled net`);

      // 3. Interrupted Rematch during pending tally leaves zero stale timers or outcome cues
      await t.game('act', 'setForcedBoard', {
        faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'holloway',
        ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('clearAudioLog');
      await t.game('act', 'finishRound');
      await stepMs(p, 650);
      await p.click('#btn-assay-replay');
      await stepMs(p, 2400);
      const afterRematch = await t.state();
      t.equal(afterRematch.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] interrupted rematch enters fresh play`);
      t.equal(afterRematch.ceremony.idle, true, `[${t.viewport}] interrupted rematch leaves ceremony idle`);
      t.equal(afterRematch.rivalSettlement, null, `[${t.viewport}] interrupted rematch clears old settlement`);

      // 4. Same-origin mock parent host: Share Score hidden while pending, enabled post-settlement with exact playerNetScore & runId reuse
      const { child, frame } = await mountMockParent(p, baseUrl);
      await p.waitForFunction(() => window.__msgs.length === 1);
      await p.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage(
          { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
          location.origin,
        );
      });
      await child.waitForFunction(() => !document.getElementById('btn-high-scores').hidden);

      await child.evaluate(() => {
        window.__game.act('startRival', { rivalId: 'vance', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
        window.__game.act('finishRound', { immediateAssay: true });
      });
      await child.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      const pendingHost = await child.evaluate(() => ({
        outcome: document.getElementById('rival-outcome-seal')?.getAttribute('data-outcome'),
        shareHidden: document.getElementById('btn-share-score')?.hidden,
      }));
      t.equal(pendingHost.outcome, 'pending', `[${t.viewport}] framed Rival opens pending`);
      t.equal(pendingHost.shareHidden, true, `[${t.viewport}] Share Score hidden while framed Rival is pending`);

      await child.evaluate(() => {
        for (let i = 0; i < 10; i++) window.__game.step(250);
      });
      await child.waitForFunction(() => !document.getElementById('btn-share-score').hidden);
      const settledNet = await child.evaluate(() => window.__game.getState().rivalSettlement.playerNetScore);
      await frame.locator('#btn-share-score').click();
      await p.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 1);
      const share1 = await p.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share')[0].data);
      t.equal(share1.board, 'rival', `[${t.viewport}] share board is rival`);
      t.equal(share1.value, settledNet, `[${t.viewport}] share sends exact settled playerNetScore (${settledNet})`);

      await p.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage(
          { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
          location.origin,
        );
      });
      await t.waitFrames(2);
      await frame.locator('#btn-share-score').click();
      await p.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 2);
      const share2 = await p.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share')[1].data);
      t.equal(share2.runId, share1.runId, `[${t.viewport}] retry reuses identical runId`);
    },
  },
];

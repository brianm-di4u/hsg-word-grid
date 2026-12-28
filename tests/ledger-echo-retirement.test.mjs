// W4-B06 (W5-S4-03 / ledger-echo-retirement) Browser Regression Suite:
// Verifies desktop and mobile DOM class & receipt behavior when QUARTZ and PINE are rejected
// 40ms apart in succession, across mid-echo claim, Pause cover, and Exit + fresh round before
// the 220ms echo ends, preserving the single written refusal ('Already claimed') with zero
// extra points and immediate next entry.

const QUARTZ_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const QUARTZ_PATH = [0, 1, 2, 3, 6];
const PINE_PATH = [8, 9, 10, 11];
const NEAR_PATH = [10, 5, 1, 2];

async function readEchoDom(page) {
  return page.evaluate(() => {
    const list = document.getElementById('desktop-ledger-list');
    const rows = Array.from(list?.children || []).map((li) => ({
      word: li.getAttribute('data-word'),
      dup: li.classList.contains('is-dup-pulse'),
      borderColor: getComputedStyle(li).borderTopColor,
    }));
    const badge = document.getElementById('hud-words-badge');
    const pill = document.getElementById('trace-pill');
    const text = document.getElementById('trace-text');
    const st = window.__game.getState();
    const audioDupCount = window.__game.getAudioLog().filter((e) => e.cue === 'reject_already_claimed').length;
    return {
      screen: st.screen,
      score: st.score,
      foundCount: st.foundWords.length,
      rows,
      pulsedWords: rows.filter((r) => r.dup).map((r) => r.word),
      badgeDup: Boolean(badge?.classList.contains('is-dup-pulse')),
      badgeText: (badge?.textContent || '').trim(),
      badgeBorderColor: badge ? getComputedStyle(badge).borderTopColor : '',
      previewPhase: pill?.getAttribute('data-phase') || '',
      previewText: (text?.textContent || '').trim(),
      audioDupCount,
      ledgerVisible: Boolean(list && getComputedStyle(document.getElementById('desktop-ledger')).display !== 'none'),
    };
  });
}

async function advance(t, ms) {
  let rem = ms;
  while (rem > 0) {
    const dt = Math.min(rem, 100);
    await t.game('step', dt);
    rem -= dt;
  }
}

export const tests = [
  {
    name: 'W5-S4-03 duplicate echo retires previous row at 40ms, clears on expiry/cover/exit/fresh round, and accepts next entry immediately',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const isDesk = t.viewport === 'desktop';

      await p.waitForFunction(() => window.__game?.getState().dictReady);
      await act('freezeFx', true);

      const mountFixture = async () => {
        await act('setForcedBoard', {
          mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
          faces: QUARTZ_FACES, veinIndices: [1, 10], seed: 42, startActive: true,
        });
        await t.waitFrames(1);
      };

      await mountFixture();

      // Seed ledger with QUARTZ (+19) and PINE (+9 = 28)
      await act('tracePath', { path: QUARTZ_PATH, submit: true });
      await act('tracePath', { path: PINE_PATH, submit: true });
      await advance(t, 260);
      const base = await readEchoDom(p);
      t.equal(base.score, 28, 'baseline score is 28 with QUARTZ + PINE');
      t.equal(base.foundCount, 2, '2 words in ledger');
      t.equal(base.badgeDup, false, 'badge idle before duplicate');
      t.equal(base.pulsedWords.length, 0, 'no row pulsed before duplicate');
      if (isDesk) t.equal(base.ledgerVisible, true, 'desktop ledger visible');

      // 1. Reject QUARTZ -> single written refusal + QUARTZ row & badge accented
      await t.game('clearAudioLog');
      await act('tracePath', { path: QUARTZ_PATH, submit: true });
      const afterQ = await readEchoDom(p);
      t.equal(afterQ.score, 28, 'QUARTZ duplicate accrues 0 points');
      t.equal(afterQ.previewPhase, 'reject', 'preview enters reject phase on QUARTZ duplicate');
      t.equal(afterQ.previewText, 'Already claimed', 'single written refusal at preview');
      t.equal(afterQ.badgeDup, true, 'tally badge highlighted on QUARTZ duplicate');
      t.equal(JSON.stringify(afterQ.pulsedWords), JSON.stringify(['QUARTZ']), 'only QUARTZ row highlighted');
      t.equal(afterQ.audioDupCount, 1, 'duplicate audio cue fired once for QUARTZ');

      // 2. 40ms later, reject PINE -> QUARTZ row immediately retires, ONLY PINE row echoes
      await advance(t, 40);
      await act('tracePath', { path: PINE_PATH, submit: true });
      const afterP = await readEchoDom(p);
      t.equal(afterP.score, 28, 'PINE duplicate accrues 0 points');
      t.equal(afterP.previewPhase, 'reject', 'preview stays reject phase');
      t.equal(afterP.previewText, 'Already claimed', 'written refusal preserved on PINE duplicate');
      t.equal(afterP.badgeDup, true, 'tally badge highlighted on PINE duplicate');
      t.equal(JSON.stringify(afterP.pulsedWords), JSON.stringify(['PINE']), 'only PINE row highlighted after 40ms replacement');
      t.equal(afterP.audioDupCount, 2, 'duplicate audio cue fired once more for PINE');

      if (isDesk) await t.shot('w4-b06-desktop-dup-replace-pine', { wait: false });
      else await t.shot('w4-b06-mobile-dup-replace-pine', { wait: false });

      // +180ms after PINE (220ms after QUARTZ): PINE still active, QUARTZ still clear
      await advance(t, 180);
      const midP = await readEchoDom(p);
      t.equal(JSON.stringify(midP.pulsedWords), JSON.stringify(['PINE']), 'PINE still echoes at +180ms (old QUARTZ timer cancelled)');
      t.equal(midP.badgeDup, true, 'badge still echoes at +180ms');

      // +40ms more (+220ms after PINE): all highlights retired
      await advance(t, 40);
      const settled = await readEchoDom(p);
      t.equal(settled.pulsedWords.length, 0, 'no ledger row remains highlighted after 220ms echo ends');
      t.equal(settled.badgeDup, false, 'no tally badge remains highlighted after 220ms echo ends');
      t.equal(settled.score, 28, 'score unchanged at 28');

      if (isDesk) await t.shot('w4-b06-desktop-dup-settled', { wait: false });

      // 3. Immediate next entry works right away (NEAR +6 -> 34)
      await act('tracePath', { path: NEAR_PATH, submit: true });
      await t.waitFrames(1);
      const afterNear = await readEchoDom(p);
      t.equal(afterNear.score, 34, 'next entry NEAR scores immediately (28 -> 34)');
      t.equal(afterNear.badgeDup, false, 'badge stays unaccented after new claim');
      t.equal(afterNear.pulsedWords.length, 0, 'no row accented after new claim');

      // 4. Pause cover before echo ends retires row and badge synchronously
      await act('tracePath', { path: QUARTZ_PATH, submit: true });
      await advance(t, 40);
      const prePause = await readEchoDom(p);
      t.equal(JSON.stringify(prePause.pulsedWords), JSON.stringify(['QUARTZ']));
      t.equal(prePause.badgeDup, true);
      await act('pause');
      const atPause = await readEchoDom(p);
      t.equal(atPause.pulsedWords.length, 0, 'Pause cover clears ledger row echo immediately');
      t.equal(atPause.badgeDup, false, 'Pause cover clears tally badge immediately');
      await advance(t, 260);
      await act('resume');
      const postResume = await readEchoDom(p);
      t.equal(postResume.pulsedWords.length, 0, 'resumed round has no stray ledger row echo');
      t.equal(postResume.badgeDup, false, 'resumed round has no stray badge echo');

      // 5. Repeat 40ms QUARTZ -> PINE duplicates, then Exit to Title & Fresh Round before echo ends
      await act('tracePath', { path: QUARTZ_PATH, submit: true });
      await advance(t, 40);
      await act('tracePath', { path: PINE_PATH, submit: true });
      await advance(t, 40);
      const preExit = await readEchoDom(p);
      t.equal(JSON.stringify(preExit.pulsedWords), JSON.stringify(['PINE']), 'PINE echoing prior to early exit');
      t.equal(preExit.badgeDup, true, 'badge echoing prior to early exit');

      await act('returnToTitle');
      const atTitle = await readEchoDom(p);
      t.equal(atTitle.screen, 'S02_TITLE_BENCH', 'returned to Title');
      t.equal(atTitle.pulsedWords.length, 0, 'early exit clears ledger row highlight immediately');
      t.equal(atTitle.badgeDup, false, 'early exit clears tally badge immediately');

      // Mount fresh round BEFORE 220ms would have expired and advance past 260ms
      await mountFixture();
      const fresh0 = await readEchoDom(p);
      t.equal(fresh0.score, 0, 'fresh round starts at 0');
      t.equal(fresh0.badgeDup, false, 'fresh round starts with unaccented badge');
      t.equal(fresh0.pulsedWords.length, 0, 'fresh round starts with 0 accented rows');
      await advance(t, 260);
      const freshAfter = await readEchoDom(p);
      t.equal(freshAfter.badgeDup, false, 'no stale echo fires in fresh round');
      t.equal(freshAfter.pulsedWords.length, 0, 'no stale row echo in fresh round');

      // Next entry in fresh round works immediately
      await act('tracePath', { path: QUARTZ_PATH, submit: true });
      const freshClaim = await readEchoDom(p);
      t.equal(freshClaim.score, 19, 'fresh round accepts QUARTZ immediately for 19 points');
      t.equal(freshClaim.badgeDup, false, 'badge remains clean on fresh round claim');
      t.equal(freshClaim.pulsedWords.length, 0, 'rows remain clean on fresh round claim');
      if (isDesk) await t.shot('w4-b06-desktop-fresh-round-claim', { wait: false });
    },
  },
];

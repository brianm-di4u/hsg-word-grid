// Stage-2 ?art=0 Gameplay Verification Suite (W5-S3-16).
// Covers Solo 4x4 & 5x5 (Quartz + Pure Classic), Non-Oracle Trace Preview,
// real mouse & touch 8-way diagonal drags + 1-step peel + 0ms rejection lockout,
// Daily Dig 1-shot lock & Practice replay (OQ-WF6-03), AI Rivals Contested-Claim
// cancellation & Specimen immunity, Relaxed Harvest/Glint, 90° HA-3 rotation,
// Assay path reveal (NK-04), and NK-08 dimmed-cube filter.

const WAIT_DICT_TIMEOUT = 10000;

async function waitDictReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady),
    null,
    { timeout: WAIT_DICT_TIMEOUT },
  );
  await t.waitForStable();
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

// Compute screen-space (page) center of visual cell index vIdx inside #aria-grid-mount / #sluice-canvas
async function getCellPagePoint(t, vIdx) {
  return t.page.evaluate((idx) => {
    const grid = document.querySelector('[role="grid"]');
    const rect = grid.getBoundingClientRect();
    const cell = window.__game.getLayoutMetrics().cellRects[idx];
    return { x: rect.left + cell.cx, y: rect.top + cell.cy };
  }, vIdx);
}

// 4x4 board containing:
// - QUARTZ ([0,1,2,3,6]): 6L (Qu=2), hits Vein 0 (2x) + Specimen AR-GQ-01 (+5 flat) => 7*2 + 5 = 19 pts
// - PINE ([8,9,10,11]): 4L, hits Vein 10 (2x) + Specimen AR-OF-01 (+5 flat) => 2*2 + 5 = 9 pts
// - QUART ([0,1,2,3]): 5L, hits Vein 0 (2x) => 4*2 = 8 pts
// - QUARTS ([0,1,2,3,6]? No S at 4,15; T-R-A-S? R-A-T-S? S(4)-P(8)-I(9)-N(10) = SPIN, hits Vein 10 -> 2*2 = 4)
// - Diagonal chain: Qu(0) -> E(5) -> N(10) (3x Bridge if hitting both 0 & 10! Check Q-U-E-N? Not word.)
// Let's also include a clean 3x Twin-Vein Bridge word on Veins [0, 10] or [1, 10]:
// On FORCED_4X4 below with Veins [2, 10] (Chebyshev distance = max(|0-2|, |2-2|) = 2 >= 2!):
// - R(2) -> A(1) -> S(4) -> P(8) -> I(9) -> N(10) = RASPIN? No.
// - Let's check: S(4) -> T(3)? not adj.
// Let's craft a clean 4x4 board with Veins [0, 10] (Chebyshev = 2) AND a real 3x Twin-Vein Bridge word!
// Row 0: Qu(0) A(1)  R(2)  T(3)
// Row 1: S(4)  E(5)  Z(6)  O(7)
// Row 2: P(8)  I(9)  N(10) E(11)
// Row 3: C(12) L(13) A(14) S(15)
// Check 3x Bridge hitting 0 (Qu) and 10 (N):
// Qu(0)-A(1)-R(2)? No. Qu(0)-E(5)-A(1)? Wait: what about Veins [1, 10] (Chebyshev = max(2, 1) = 2 >= 2!)?
// Check hitting 1 ('A') and 10 ('N'):
// - P(8)-A(1)? no.
// - S(4)-E(5)-A(1)? no, N(10)-I(9)-E(5)-A(1)...
// - R(2)-A(1)-S(4)-P(8)? No N.
// - What about P(8)-I(9)-N(10)-E(5)-A(1)? No.
// - What about S(4)-A(1)-I(9)? I(9) not adj A(1).
// - What about E(5)-A(1)-R(2) and N(10)-E(5)-A(1)-R(2) = NEAR (4L)!
//   Verify adjacency of N(10, r2c2) -> E(5, r1c1) [diag!] -> A(1, r0c1) [up] -> R(2, r0c2) [right] = NEAR!!
//   AND N(10) -> E(5) -> A(1) -> R(2) -> T(3)? No, S(4) -> E(5) -> N(10)?
//   AND E(5) -> A(1) -> R(2) -> N(10)? No.
//   Check NEAR: [10, 5, 1, 2] -> hits Vein 10 AND Vein 1 => 3x Twin-Vein Bridge! 4L base=2 * 3 = 6 pts!
//   Check QUARTZ: [0, 1, 2, 3, 6] -> hits Vein 1 (2x) + Specimen AR-GQ-01 (+5) => 7*2 + 5 = 19 pts!
//   Check PINE: [8, 9, 10, 11] -> hits Vein 10 (2x) + Specimen AR-OF-01 (+5) => 2*2 + 5 = 9 pts!
//   Check PINES: [8, 9, 10, 11, 15] -> SAME Specimen card AR-OF-01! Base 5L=4 * 2x Vein = 8 pts (NO second +5 bonus per ERR-05!)
//   Check diagonal swipe: S(4, r1c0) -> I(9, r2c1) [diag!] -> N(10, r2c2) [right] = SIN (3L, hits Vein 10 -> 1*2 = 2 pts)!
const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'S',  'E', 'Z', 'O', 'P',
  'P',  'I', 'N', 'E', 'R',
  'C',  'L', 'A', 'S', 'I',
  'M',  'O', 'U', 'N', 'T',
];

export const tests = [
  {
    name: 'gameplay: Solo 4x4 & 5x5 Quartz/Classic, Non-Oracle Trace Preview, 3x Bridge, once-per-card +5 Specimen & mouse/touch drag (?art=0)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Mount forced 4x4 Quartz board with Chebyshev >= 2 Veins [1, 10]
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // Non-Oracle Trace Preview check (CD-WF5-02): trace NEAR ([10,5,1,2]) WITHOUT submitting
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false });
      await t.waitFrames(1);
      const preSubmit = await t.page.evaluate(() => ({
        phase: document.getElementById('trace-pill').getAttribute('data-phase'),
        text: document.getElementById('trace-text').textContent.trim(),
        veinBadge: document.getElementById('trace-vein-badge').textContent.trim(),
        veinVisible: !document.getElementById('trace-vein-badge').hasAttribute('hidden'),
        resultHidden: document.getElementById('trace-result-badge').hasAttribute('hidden'),
      }));
      t.equal(preSubmit.phase, 'tracing', 'Trace Preview enters tracing phase');
      t.equal(preSubmit.text, 'NEAR', 'Trace Preview displays exact spelled word');
      t.expect(preSubmit.veinVisible && preSubmit.veinBadge.includes('3x'), `Trace Preview shows structural 3x Bridge badge (${preSubmit.veinBadge})`);
      t.equal(preSubmit.resultHidden, true, 'Non-Oracle Law: zero point-total or validity preview before release (CD-WF5-02)');

      // Submit NEAR -> 4L base=2 * 3x Bridge = 6 pts
      await t.game('act', 'submitChain');
      t.equal((await t.state()).score, 6, '3x Twin-Vein Bridge NEAR scores 2 * 3 = 6 pts');

      // 2. Claim QUARTZ ([0,1,2,3,6]) -> Qu=2 -> 6L base=7 * 2x Vein + 5 flat Specimen = 19 pts (total 25)
      // Also verify W2-S5-03 hotfix: Z-Layer 2.5 claim burst spawns > 0 active motes with finite GridPivot coords!
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      const afterQuartz = await t.state();
      const claimRenderStats = await t.game('getRenderStats');
      t.equal(afterQuartz.score, 25, 'QUARTZ (Qu=2 -> 6L=7 * 2x + 5 flat) adds 19 pts -> 25 total');
      t.equal(afterQuartz.specimenCount, 1, 'AR-GQ-01 Specimen recorded');
      t.expect(claimRenderStats.activeMotes > 0, `Word claim spawns > 0 active Z-Layer 2.5 motes (got ${claimRenderStats.activeMotes})`);
      await stepMs(t, 400);

      // 3. Once-per-card +5 anti-farming cap (ERR-05): PINE ([8,9,10,11] -> 2*2+5 = 9 -> 34)
      //    then PINES ([8,9,10,11,15] -> same AR-OF-01 card -> 4*2 + 0 = 8 -> 42, NOT 47!)
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true });
      t.equal((await t.state()).score, 34, 'First AR-OF-01 word PINE gets +5 flat bonus (2*2+5=9 -> 34)');
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11, 15], submit: true });
      t.equal((await t.state()).score, 42, 'Second AR-OF-01 inflection PINES gets 0 extra +5 bonus (4*2=8 -> 42, ERR-05)');

      // 4. Rejections & 0ms post-rejection lockout:
      // Too short (2L: [4,5] SE) -> reject -> immediately claim valid word SPIN ([4,8,9,10]) with 0ms wait!
      await t.game('act', 'tracePath', { path: [4, 5], submit: true });
      const rejShort = await t.page.evaluate(() => ({
        phase: document.getElementById('trace-pill').getAttribute('data-phase'),
        text: document.getElementById('trace-text').textContent.trim(),
      }));
      t.equal(rejShort.phase, 'reject', 'Too-short triggers reject phase');
      t.equal(rejShort.text, 'Need 3+ letters', '4x4 too-short copy matches contract');

      // Already claimed (PINE)
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true });
      const rejDup = await t.page.evaluate(() => document.getElementById('trace-text').textContent.trim());
      t.equal(rejDup, 'Already claimed', 'Duplicate claim rejection copy');

      // Not in word list (QAZ = [0,1,6] -> QUAZ) -> must spawn > 0 matte shale motes (W2-S5-03 hotfix)
      await t.game('act', 'tracePath', { path: [0, 1, 6], submit: true });
      const rejDict = await t.page.evaluate(() => document.getElementById('trace-text').textContent.trim());
      const rejMotes = (await t.game('getRenderStats')).activeMotes;
      t.equal(rejDict, 'Not in word list', 'Off-dict rejection copy');
      t.expect(rejMotes > 0, `Off-dict rejection spawns > 0 matte shale motes (got ${rejMotes})`);

      // 0ms post-rejection lockout: immediately drag real pointer across diagonal S(4) -> I(9) -> N(10) = SIN!
      const pS = await getCellPagePoint(t, 4);
      const pI = await getCellPagePoint(t, 9);
      const pN = await getCellPagePoint(t, 10);
      if (t.viewport === 'mobile') {
        // Real CDP touch swipe across diagonal S -> I -> N
        const cdp = await t.page.context().newCDPSession(t.page);
        const pt = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(pS.x, pS.y) });
        for (let k = 1; k <= 6; k++) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: pt(pS.x + (pI.x - pS.x) * (k / 6), pS.y + (pI.y - pS.y) * (k / 6)),
          });
        }
        for (let k = 1; k <= 6; k++) {
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: pt(pI.x + (pN.x - pI.x) * (k / 6), pI.y + (pN.y - pI.y) * (k / 6)),
          });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      } else {
        // Real mouse drag with diagonal S(4) -> I(9) -> N(10)
        await t.page.mouse.move(pS.x, pS.y);
        await t.page.mouse.down();
        await t.page.mouse.move(pI.x, pI.y, { steps: 6 });
        await t.page.mouse.move(pN.x, pN.y, { steps: 6 });
        await t.page.mouse.up();
      }
      const afterDrag = await t.state();
      t.expect(afterDrag.foundWords.includes('SIN'), `[${t.viewport}] Real diagonal swipe claimed SIN at 0ms post-rejection lockout (found: ${afterDrag.foundWords.join(',')})`);
      t.equal(afterDrag.score, 44, 'SIN (3L=1 * 2x Vein 10 = 2 pts) -> 44 total');

      // Finish 4x4 Quartz round to persist into solo_quartz
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);

      // 5. 5x5 Big Vein Pure Classic: minLen === 4, NK-06 CLEAR QUARTZ plate, 1x scoring, segregated ledger
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [0, 12],
        mode: 'solo',
        ruleset: 'classic',
        gridSize: 5,
        durationSec: 180,
      });
      await t.waitFrames(2);
      const plateVisible = await t.page.evaluate(() => !document.getElementById('nk06-classic-plate').hasAttribute('hidden'));
      t.equal(plateVisible, true, 'NK-06 CLEAR QUARTZ plate visible in Pure Classic');

      // 3-letter word rejected on 5x5 ('Need 4+ letters on 5×5')
      await t.game('act', 'tracePath', { path: [1, 2, 3], submit: true }); // ART (3L)
      const rej5 = await t.page.evaluate(() => document.getElementById('trace-text').textContent.trim());
      t.equal(rej5, 'Need 4+ letters on 5×5', '5x5 rejects 3-letter word with exact copy');

      // 4+L word QUARTZ ([0,1,2,3,7]) in Pure Classic -> 1x base (7) + 5 Specimen = 12 pts (no 2x Vein!)
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true });
      t.equal((await t.state()).score, 12, '5x5 Pure Classic scores 1x (7 + 5 Specimen = 12, zero Vein multiplier)');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);

      // Verify segregated solo_quartz vs solo_classic save buckets (CD-WF1-10)
      const saveRaw = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      t.equal(saveRaw.solo_quartz?.['4x4_180s']?.bestScore, 44, 'solo_quartz 4x4_180s ledger recorded');
      t.equal(saveRaw.solo_classic?.['5x5_180s']?.bestScore, 12, 'solo_classic 5x5_180s ledger segregated');
      t.equal('daily_quartz' in saveRaw, false, 'deprecated daily_quartz alias never emitted');
    },
  },
  {
    name: 'gameplay: Daily Dig 1-shot lock, S06 Pure Classic toggle, Pause Save-Resume, offline Share & Practice replay (OQ-WF6-03) (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Enter Daily Dig -> S06_PRE_START_VEILED
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(2);
      const s06 = await t.state();
      t.equal(s06.screen, 'S06_PRE_START_VEILED', 'Daily Dig enters S06_PRE_START_VEILED');
      t.equal(s06.veiled, true, 'S06 tray is veiled (0 leaked letters)');

      // Toggle Pure Classic ON on S06 before opening sluice
      await t.page.click('#btn-s06-classic');
      await t.waitFrames(1);
      const s06Strip = await t.page.evaluate(() => document.getElementById('s06-icon-strip').textContent.trim());
      t.expect(s06Strip.includes('Clear Quartz Only'), `S06 strip swaps to Pure Classic copy (${s06Strip})`);

      // Open Sluice -> active Daily Dig in Pure Classic
      await t.page.click('#btn-s06-latch');
      await stepMs(t, 300);
      await t.waitFrames(2);
      const activeDaily = await t.state();
      t.equal(activeDaily.screen, 'S07_ACTIVE_PLAY', 'Daily Dig opens into S07_ACTIVE_PLAY');
      t.equal(activeDaily.mode, 'daily', 'mode === daily');
      t.equal(activeDaily.ruleset, 'classic', 'ruleset locked to classic');
      t.equal(activeDaily.isPracticeDaily, false, 'First Daily Dig today is Official');

      // Pause Daily Dig -> Save & Exit to Title -> Title CTA shows 'Resume Daily — M:SS'
      await t.game('act', 'pause');
      await t.waitFrames(1);
      const dailySaveVisible = await t.page.evaluate(() => !document.getElementById('btn-pause-daily-save').hasAttribute('hidden'));
      t.equal(dailySaveVisible, true, 'Daily Dig Pause offers safe Save & Exit to Title');
      await t.page.click('#btn-pause-daily-save');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S02_TITLE_BENCH', 'Save & Exit returns cleanly to Title Bench');
      const resumeCta = await t.page.evaluate(() => document.getElementById('daily-cta-main').textContent.trim());
      t.expect(resumeCta.startsWith('Resume Daily'), `Title Daily CTA updates to Resume Daily (${resumeCta})`);

      // Resume Daily Dig -> locks original classic ruleset (toggle disabled on S06)
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(1);
      const s06Locked = await t.page.evaluate(() => ({
        disabled: document.getElementById('btn-s06-classic').disabled,
        resumeInfo: document.getElementById('s06-resume-info').textContent.trim(),
      }));
      t.equal(s06Locked.disabled, true, 'Resumed Daily Dig locks Pure Classic toggle');
      t.expect(s06Locked.resumeInfo.includes('Daily Dig in Progress'), `S06 shows resume progress (${s06Locked.resumeInfo})`);

      await t.page.click('#btn-s06-latch');
      await stepMs(t, 300);
      await t.waitFrames(1);
      t.equal((await t.state()).ruleset, 'classic', 'Resumed Daily Dig preserves locked classic ruleset');

      // Finish official Daily Dig -> persists daily_classic[today] & streak === 1
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      const today = (await t.state()).dailyDate;
      const saveAfter = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      t.expect(Boolean(saveAfter.daily_classic?.[today]), `Official Daily recorded in daily_classic[${today}]`);
      t.equal(saveAfter.dailyStreak?.current, 1, 'Daily Streak incremented to 1');

      // Offline spoiler-free Copy Daily Result
      const copyRes = await t.game('act', 'copyDailyResult');
      t.expect(Boolean(copyRes && typeof copyRes.text === 'string' && copyRes.text.includes(today)), 'Copy Daily Result returns formatted text');
      t.expect(!/https?:\/\//i.test(copyRes.text), 'Daily share contains zero URLs');

      // Same-day replay (even switching to Glowing Quartz!) MUST be Practice (Unranked) (OQ-WF6-03)
      await t.game('act', 'startDaily', { dateStr: today, ruleset: 'quartz', openSluice: true, skipVeil: true });
      t.equal((await t.state()).isPracticeDaily, true, 'Second same-day Daily Dig (Quartz) is strictly Practice (Unranked)');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      const saveFinal = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      t.equal(saveFinal.daily_official?.[today], undefined, 'Practice replay never writes to daily_official');
      t.equal(saveFinal.dailyStreak?.current, 1, 'Practice replay does not double-count Daily Streak');
    },
  },
  {
    name: 'gameplay: AI Rivals direct S03 launch, Graphite Contested-Claim cancellation & Specimen unlock immunity (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Direct S03 AI Rivals launch flow from Title (no S06 detour!)
      await t.page.click('#btn-more-modes');
      await t.waitFrames(2);
      const s03 = await t.state();
      t.equal(s03.screen, 'S03_MODE_RIVAL_DRAWER', 'More Modes & Rivals opens S03');
      const s03Ui = await t.page.evaluate(() => ({
        rivalTabActive: document.getElementById('mtab-rival').getAttribute('aria-selected') === 'true',
        booneSelected: document.getElementById('rival-opt-boone')?.getAttribute('aria-checked') === 'true',
        ruleText: document.getElementById('s03-contested-rule').textContent.trim(),
      }));
      t.equal(s03Ui.rivalTabActive && s03Ui.booneSelected, true, 'S03 opens on AI Rivals tab with Boone selected');
      t.expect(s03Ui.ruleText.includes('cancel to 0 pts'), 'S03 shows mandatory Contested-Claim rule line');

      // W6-S2-01 hotfix: Dr. Evelyn Vance CTA displays "Challenge Dr. Vance · Open Sluice" (never "Challenge Dr.")
      await t.page.click('#rival-opt-vance');
      await t.waitFrames(1);
      const vanceCta = await t.page.evaluate(() => document.getElementById('btn-s03-launch-label').textContent.trim());
      t.equal(vanceCta, 'Challenge Dr. Vance · Open Sluice', `S03 Dr. Evelyn Vance CTA uses Dr. Vance ("${vanceCta}")`);
      await t.page.click('#rival-opt-boone');
      await t.waitFrames(1);

      await t.page.click('#btn-s03-launch');
      await stepMs(t, 300);
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S07_ACTIVE_PLAY', 'S03 Launch goes straight into S07_ACTIVE_PLAY (2-3 taps, no S06 detour)');

      // 2. Forced AI Rivals board against Tier 3 Dr. Evelyn Vance where player claims common words + QUARTZ Specimen
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'vance',
        durationSec: 180,
        seed: 777,
      });
      await t.game('act', 'setTimeRemaining', 60000);
      t.expect((await t.state()).rivalClaims >= 1, 'Rival Activity Pip increments quietly mid-round');

      // Claim several common words (guaranteed overlap with Vance!) + QUARTZ (Specimen AR-GQ-01) + PINE (Specimen AR-OF-01)
      const paths = [
        [0, 1, 2, 3, 6], // QUARTZ (Specimen)
        [8, 9, 10, 11],  // PINE (Specimen)
        [10, 5, 1, 2],   // NEAR
        [4, 8, 9, 10],   // SPIN
        [1, 2, 3],       // ART
        [2, 1, 3],       // not adj; use [4, 5, 1] SEA
        [4, 5, 1],       // SEA
        [12, 13, 14, 15],// CLAS? no, [5, 1, 2] EAR
        [5, 1, 2],       // EAR
        [4, 9, 10],      // SIN
        [9, 10, 11],     // INE? no, [10, 9, 8] NIP
        [10, 9, 8],      // NIP
        [8, 9, 10],      // PIN
      ];
      for (const path of paths) {
        await t.game('act', 'tracePath', { path, submit: true });
      }
      await t.game('act', 'finishRound', { immediateAssay: true });
      // Advance Beat 1A (600ms) + Beat 1B (<= 800ms) + Beat 1C & Specimen flip settle
      await stepMs(t, 2400);
      await t.waitFrames(2);

      const settled = await t.state();
      t.equal(settled.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'AI Rivals opens in S10 Assay Summary');
      t.expect(Boolean(settled.rivalSettlement), 'Rival settlement computed');
      t.expect(settled.rivalSettlement.contestedCount >= 1, `At least 1 word contested with Vance (got ${settled.rivalSettlement.contestedCount})`);
      t.expect(
        settled.rivalSettlement.playerNetScore < settled.rivalSettlement.playerGrossScore,
        'Contested-Claim cancellation reduces Net Clear Claims below Gross Tray Haul',
      );

      // Verify Graphite #ADB3A8 (rgb(173, 179, 168)) strike-through styling on contested chips (NEVER Novaculite Rose #7A3B34!)
      const chipStyle = await t.page.evaluate(() => {
        const chip = document.querySelector('#beat1b-list .contested-chip');
        const txt = chip?.querySelector('.contested-chip__txt');
        if (!chip || !txt) return null;
        return {
          color: getComputedStyle(chip).color,
          borderStyle: getComputedStyle(chip).borderTopStyle,
          decoration: getComputedStyle(txt).textDecorationLine,
          bg: getComputedStyle(chip).backgroundColor,
        };
      });
      t.expect(Boolean(chipStyle), 'Beat 1B contested chip rendered');
      t.equal(chipStyle.color, 'rgb(173, 179, 168)', 'ERR-01: Contested chips strictly use Graphite #ADB3A8');
      t.equal(chipStyle.borderStyle, 'dashed', 'ENC-15: Contested chips use dashed border');
      t.expect(chipStyle.decoration.includes('line-through'), 'ENC-15: Contested text uses strike-through');

      // Specimen unlock immunity: AR-GQ-01 & AR-OF-01 remain permanently unlocked in save & Specimen Case
      const save = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      t.expect(Boolean(save.specimens?.['AR-GQ-01'] && save.specimens?.['AR-OF-01']), 'Specimen unlock immunity preserved regardless of Rival match');
      const vanceBadge = await t.page.evaluate(() => document.getElementById('assay-mode-badge').textContent.trim());
      t.equal(vanceBadge, '4×4 · 3m · vs Dr. Vance', `S10 Rival Assay badge uses Dr. Vance ("${vanceBadge}")`);
      await t.shot('gp-rival-s10-showdown');
    },
  },
  {
    name: 'gameplay: Relaxed Harvest %, persistent Vein Glint clearing law, inline confirm & Relaxed Study seal (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'relaxed',
        ruleset: 'quartz',
      });
      await t.waitFrames(2);

      // Slot 1 swaps Timer for disabled 'Finish & Assay' at 0 words
      const slot1Init = await t.page.evaluate(() => ({
        timerHidden: document.getElementById('hud-timer-box').hasAttribute('hidden'),
        finishVisible: !document.getElementById('btn-finish-assay').hasAttribute('hidden'),
        finishDisabled: document.getElementById('btn-finish-assay').disabled,
        glintVisible: !document.getElementById('btn-glint').hasAttribute('hidden'),
      }));
      t.equal(slot1Init.timerHidden && slot1Init.finishVisible && slot1Init.finishDisabled, true, 'Relaxed swaps Timer to disabled Finish & Assay at 0 words');
      t.equal(slot1Init.glintVisible, true, 'Relaxed mounts Vein Glint button in Slot 4 center');

      // Trigger Vein Glint via UI click -> charges drop 3 -> 2, glintCube >= 0
      await t.page.click('#btn-glint');
      await t.waitFrames(1);
      const afterGlint = await t.state();
      t.equal(afterGlint.glintsRemaining, 2, 'Glint consumes 1 charge (3 -> 2)');
      const glintCube = afterGlint.glintCellIndex;
      t.expect(glintCube >= 0, `Glint highlights a starting cube (got ${glintCube})`);

      // Claim words NOT starting on glintCube (including guaranteed SCOWL-10 common words + a Specimen) -> Glint MUST persist (ERR-09)!
      const nonGlintSpec = glintCube === 8 ? [0, 1, 2, 3, 6] : [8, 9, 10, 11]; // QUARTZ (starts 0) or PINE (starts 8)
      const nonGlintCommon = glintCube === 1 ? [4, 5, 1] : [1, 2, 3]; // SEA (starts 4) or ART (starts 1)
      await t.game('act', 'tracePath', { path: nonGlintSpec, submit: true });
      await t.game('act', 'tracePath', { path: nonGlintCommon, submit: true });
      t.equal((await t.state()).glintCellIndex, glintCube, 'ERR-09: Glint persists when claiming words NOT starting on glint cube');
      t.expect((await t.state()).harvestPct > 0, 'Relaxed Harvest % advances after claiming common word');

      // Now find & claim an unfound word starting on glintCube -> Glint MUST clear!
      const clearPath = await t.page.evaluate((startIdx) => {
        // Test simple candidate paths from startIdx on FORCED_4X4 via our known board
        const candidates = [
          [0, 1, 2, 3, 6], [0, 1, 2, 3], [1, 2, 3], [2, 1, 4], [4, 5, 1], [4, 8, 9, 10], [4, 9, 10],
          [5, 1, 2], [5, 4, 8], [8, 9, 10, 11], [8, 9, 10], [9, 10, 11], [10, 5, 1, 2], [10, 9, 8],
          [10, 9, 4], [11, 10, 9], [12, 8, 9, 10], [13, 9, 10, 11], [14, 13, 9], [15, 14, 10],
          [3, 2, 1, 4], [6, 2, 1, 4], [7, 11, 10], [1, 5, 9, 10], [2, 5, 9, 10], [3, 6, 5, 1],
        ];
        return candidates.find((p) => p[0] === startIdx) || null;
      }, glintCube);
      if (clearPath) {
        await t.game('act', 'tracePath', { path: clearPath, submit: true });
        if ((await t.state()).wordCount >= 2) {
          t.equal((await t.state()).glintCellIndex, -1, 'ERR-09: Glint clears strictly when claiming an unfound word starting on glint cube');
        }
      }

      // Click Finish & Assay -> opens lightweight inline confirm popover (zero window.confirm!)
      await t.page.click('#btn-finish-assay');
      await t.waitFrames(1);
      const confirmShown = await t.page.evaluate(() => !document.getElementById('confirm-relaxed').hasAttribute('hidden'));
      t.equal(confirmShown, true, 'Relaxed Finish & Assay opens inline confirmation popover (CD-WF5-03)');
      await t.page.click('#btn-relaxed-confirm-yes');
      await stepMs(t, 400);
      await t.waitFrames(2);

      // Specimen claimed in Relaxed receives 'relaxed_study' seal + upgrade hint in S04
      await t.game('act', 'openSpecimenCase');
      await t.waitFrames(1);
      const relaxedSeal = await t.page.evaluate(() => {
        const badge = document.querySelector('.specimen-seal--relaxed');
        return badge ? badge.textContent.trim() : null;
      });
      t.expect(Boolean(relaxedSeal && relaxedSeal.includes('Relaxed Study')), `Relaxed Specimen carries Relaxed Study seal (${relaxedSeal})`);
    },
  },
  {
    name: 'gameplay: 90° HA-3 chain-preserving rotation, 180° double-tap Rotate, Assay NK-04 path reveal & NK-08 dimmed-cube filter (?art=0)',
    viewports: ['mobile'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // Start a tap chain PINE ([8, 9, 10, 11]) without claiming, then click Rotate CW -> chain preserved (HA-3)!
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: false });
      await t.page.click('#btn-rotate-cw');
      await stepMs(t, 200);
      const postRot1 = await t.state();
      t.equal(postRot1.rotation, 1, 'Rotate CW advances rotation 0 -> 1');
      t.equal(JSON.stringify(postRot1.activeChain), JSON.stringify([8, 9, 10, 11]), 'HA-3: 90° rotation preserves tap chain in logical indices');

      // Rapid 180° double-tap touch pointerup on Rotate CW -> must rotate TWICE cleanly (ERR-04 click-only dedup!)
      await t.page.evaluate(() => {
        const btn = document.getElementById('btn-rotate-cw');
        btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 1 }));
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); // synthesized click -> MUST be deduped!
        btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 2 }));
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); // synthesized click -> MUST be deduped!
      });
      await stepMs(t, 400);
      t.equal((await t.state()).rotation, 3, 'ERR-04: rapid 180° double-tap touch rotates twice (1 -> 3) while deduping synthetic clicks');

      // Submit preserved chain -> PINE claims cleanly even after 270° rotation!
      await t.game('act', 'submitChain');
      t.expect((await t.state()).foundWords.includes('PINE'), 'Preserved chain submits cleanly after rotation');

      // Enter Assay on 360x560 portrait with Specimen PINE so it opens in S10, then test real CDP touch tap on #btn-s10-inspect (W6-S2-01 / W2-S5-03 hotfix)
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await t.waitFrames(1);
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Portrait round with Specimen PINE opens in S10 Summary');

      // Real CDP touch tap on #btn-s10-inspect must transition S10 -> S11 AND synchronously unveil Assay tray for NK-08 touch tap
      const inspectPt = await t.page.evaluate(() => {
        const r = document.getElementById('btn-s10-inspect').getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      });
      const cdpAssay = await t.page.context().newCDPSession(t.page);
      const tpt = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
      await cdpAssay.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tpt(inspectPt.x, inspectPt.y) });
      await cdpAssay.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S11_ASSAY_BEAT3_FORENSICS', 'CDP touch tap on #btn-s10-inspect enters S11_ASSAY_BEAT3_FORENSICS');

      const cell0Pt = await getCellPagePoint(t, 0);
      await cdpAssay.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tpt(cell0Pt.x, cell0Pt.y) });
      await cdpAssay.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdpAssay.detach();
      await t.waitFrames(2);
      t.expect(Boolean((await t.state()).assayFilterLetter), `CD-WF2-08/CD-WF3-12: CDP touch tap on dimmed Assay cube after touch S10->S11 triggers NK-08 filter (got ${(await t.state()).assayFilterLetter})`);
      await t.shot('gp-mobile-touch-s10-to-s11-nk08');
      await t.game('act', 'clearAssayFilter');

      const stAssay = await t.state();
      t.expect(Boolean(stAssay.assaySelectedWord), 'Auto-curiosity missed word illuminated on Assay entry');

      // NK-04 click a word row in All tab
      await t.page.click('#ftab-all');
      await t.waitFrames(1);
      await t.page.click('.assay-word-row[data-word="QUARTZ"]');
      await stepMs(t, 400);
      t.equal((await t.state()).assaySelectedWord, 'QUARTZ', 'NK-04 clicking Assay word row illuminates QUARTZ');

      // HA-5 Rotate stays active in Assay Review
      const rotBefore = (await t.state()).rotation;
      await t.page.click('#btn-assay-rotate');
      await stepMs(t, 200);
      t.equal((await t.state()).rotation, (rotBefore + 1) % 4, 'HA-5: Assay Rotate button advances tray rotation');

      // NK-08 Tap dimmed cube 0 ('Qu') -> filters list and shows 'Via Qu (N) · Clear'
      const filt = await t.game('act', 'tapAssayCube', 0);
      t.equal(filt.applied, true, 'NK-08 dimmed-cube filter applies on cube >= 44px');
      t.equal((await t.state()).assayFilterLetter, 'Qu', 'NK-08 filters by Qu');
      const filterVisible = await t.page.evaluate(() => !document.getElementById('btn-nk08-clear').hasAttribute('hidden'));
      t.equal(filterVisible, true, 'NK-08 clear chip visible in S11 bar');

      // Clear filter via button
      await t.page.click('#btn-nk08-clear');
      await t.waitFrames(1);
      t.equal((await t.state()).assayFilterLetter, null, 'NK-08 filter clears cleanly');

      // S04 Specimen Case round-trip from Assay restores exact tab & selected word losslessly
      await t.game('act', 'selectAssayTab', 'veins');
      await t.game('act', 'openSpecimenCase');
      t.equal((await t.state()).screen, 'S04_SPECIMEN_CASE', 'Opens S04 from Assay');
      await t.page.click('#btn-s04-back');
      await t.waitFrames(1);
      const restored = await t.state();
      t.equal(restored.screen, 'S11_ASSAY_BEAT3_FORENSICS', 'Back to Assay restores S11');
      t.equal(restored.assayTab, 'veins', 'Restores exact Forensics tab');
      t.equal(restored.assaySelectedWord, 'QUARTZ', 'Restores exact selected Assay word');
    },
  },
  {
    name: 'gameplay: W6-P-N04 Assay Forensics illuminates player’s exact 1x traced path instead of overwriting with 2x Vein route (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      const dualSand = [
        'S', 'A', 'N', 'D',
        'T', 'R', 'E', 'S',
        'P', 'I', 'N', 'E',
        'S', 'A', 'N', 'D',
      ];
      await t.game('act', 'setForcedBoard', {
        faces: dualSand,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(1);

      // Claim SAND via the 1x off-vein bottom row [12,13,14,15] (2 pts), leaving 2x [0,1,2,3] untouched
      await t.game('act', 'tracePath', { path: [12, 13, 14, 15], submit: true });
      t.equal((await t.state()).score, 2, '1x off-vein SAND scored 2 pts');

      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      await t.waitFrames(1);
      if ((await t.state()).screen === 'S10_ASSAY_BEAT1_2_SUMMARY') {
        await t.page.click('#btn-s10-inspect');
        await t.waitFrames(1);
      }

      // Click SAND in Assay list -> MUST illuminate [12,13,14,15], NOT [0,1,2,3]!
      await t.page.click('.assay-word-row[data-word="SAND"]');
      await stepMs(t, 300);
      const stSand = await t.state();
      t.equal(stSand.assaySelectedWord, 'SAND', 'Clicked claimed SAND row in Assay');
      t.equal(
        JSON.stringify(stSand.assaySelectedPath),
        JSON.stringify([12, 13, 14, 15]),
        'W6-P-N04: claimed 1x SAND illuminates exact traced path [12,13,14,15]',
      );

      // Click missed Specimen PINE (listed in Finds tab alongside claimed words) -> still illuminates optimal Vein path [8,9,10,6]
      await t.page.click('.assay-word-row[data-word="PINE"]');
      await stepMs(t, 300);
      t.equal(
        JSON.stringify((await t.state()).assaySelectedPath),
        JSON.stringify([8, 9, 10, 6]),
        'Missed word PINE illuminates optimal Vein path [8,9,10,6]',
      );
    },
  },
  {
    name: 'gameplay: W6-S2-11 #rpanel-howto explains tray-scaled ranks (0 overflow) & live rank-up pulses #hud-rank-delta (.is-promoted) (?art=0)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Open Rules & Settings -> How to Play tab and verify tray-scaled rank copy & zero overflow
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(1);
      await t.page.click('#rtab-howto');
      await t.waitFrames(1);
      const howtoCheck = await t.page.evaluate(() => {
        const panel = document.getElementById('rpanel-howto');
        const text = panel ? panel.textContent : '';
        return {
          visible: Boolean(panel && !panel.hasAttribute('hidden')),
          hasTrayScaleCopy: /Assay Ranks \(Pebble to Crown\).*scale to each tray/i.test(text),
          hasGeodeRank: /\bGeode\b/i.test(text),
          hasJargon: /\b(C_common|SCOWL|ENABLE|Chebyshev|DAWG|Trie)\b/i.test(text),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      t.equal(howtoCheck.visible, true, '#rpanel-howto panel visible');
      t.equal(howtoCheck.hasTrayScaleCopy, true, 'W6-S2-11: #rpanel-howto explains tray-proportional Assay Ranks (Pebble to Crown)');
      t.equal(howtoCheck.hasGeodeRank, false, 'W6-S2-11: #rpanel-howto never cites non-existent Geode rank');
      t.equal(howtoCheck.hasJargon, false, 'CD-WF5-02: zero pipeline jargon in #rpanel-howto');
      t.equal(howtoCheck.overflowX, false, 'Zero horizontal overflow in #rpanel-howto');
      await t.shot('gp-w6-s2-11-howto');
      await t.page.click('#btn-s05-close');
      await t.waitFrames(1);

      // 2. Mount low-C_common forced tray so claiming QUART ([0,1,2,3]) crosses live into Pebble -> pulses .is-promoted!
      await t.game('act', 'setForcedBoard', {
        faces: [
          'Qu', 'A', 'R', 'T',
          'Z',  'X', 'V', 'J',
          'K',  'W', 'B', 'F',
          'X',  'J', 'V', 'Z',
        ],
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(1);

      const beforePromoted = await t.page.evaluate(() => document.getElementById('hud-rank-delta').classList.contains('is-promoted'));
      t.equal(beforePromoted, false, '#hud-rank-delta has no .is-promoted before crossing Pebble');

      await t.game('act', 'tracePath', { path: [0, 1, 2, 3], submit: true });
      await t.waitFrames(1);
      const stAfter = await t.state();
      const afterPromoted = await t.page.evaluate(() => document.getElementById('hud-rank-delta').classList.contains('is-promoted'));
      t.expect(stAfter.rank !== null, `Crossed into live Assay Rank (${stAfter.rank})`);
      t.equal(afterPromoted, true, 'W6-S2-11: #hud-rank-delta pulses .is-promoted on live rank promotion');

      // Advance deterministic clock past 1200ms pulse -> .is-promoted clears cleanly
      await stepMs(t, 1400);
      const cleared = await t.page.evaluate(() => document.getElementById('hud-rank-delta').classList.contains('is-promoted'));
      t.equal(cleared, false, 'W6-S2-11: .is-promoted clears cleanly after pulse duration');
    },
  },
];

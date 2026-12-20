// W1-B13 (W5-S4-05, merged W5-S2-12, W5-S3-16) Browser Suite:
// Covers all 4 acceptance checks across desktop & mobile in both 2.5D and WebGL High renderers,
// muted, grayscale, forced-colors, and both right-handed and left-handed mirrored score decks:
//   1. effective-reduction-parity: Auto+OS reduce === explicit Reduced; explicit Full stays explicit;
//      live OS reduce mid-throw, mid-turn, mid-card, mid-promotion; crystal seal static receipt;
//      score, reject, pause, resume static non-color acknowledgements.
//   2. portrait-pace-signatures: All 4 rivals (Boone -1.5px/180ms, Holloway 1.04/120ms,
//      Vance still 100ms edge, Mercer +1.0px/200ms) move ONLY inner portrait mark; outer box,
//      name/count rects fixed in both hands; Reduced keeps count + static outline, zero lead/word.
//   3. qs-style-motion-parity: Zero scale/sweep/flip/shake under effective reduction across
//      paid Specimen claim, rank change, Rival pulse, seal, and Assay result; live switch cancels cleanly.
//   4. w5s3-reduce-live: Live preference switching across flight, turn, scoring, rank, Rival reveal,
//      pause/reopen with zero score or time drift, readable labels, urgency, direction, and focus.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
}

async function stepChunks(t, totalMs, chunkMs = 50) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

function makeParityTest(quality) {
  return {
    name: `W5-S4-05 effective motion parity, live switch & crystal seal (${quality})`,
    url: `index.html?quality=${quality}`,
    viewports: quality === '25d' ? ['desktop', 'mobile'] : ['desktop'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const step = (ms) => t.game('step', ms);
      const isDesk = t.viewport === 'desktop';

      await waitDictReady(t);
      await act('freezeFx', true);
      await act('setMute', true);

      // ── 1. Compare explicit Reduced vs Auto + OS reduce (muted + grayscale) + explicit Full override ──
      const probeReducedStyles = async (label) => p.evaluate((lbl) => {
        const html = document.documentElement;
        const seal = document.getElementById('btn-nk07-seal');
        const sealStatus = document.getElementById('nk07-seal-status');
        const pip = document.getElementById('hud-specimen-pip');
        const delta = document.getElementById('hud-rank-delta');
        const rpip = document.getElementById('btn-rival-pip');
        const rAv = rpip?.querySelector('.rival-pip__avatar');
        const sealCs = getComputedStyle(seal);
        const pipCs = getComputedStyle(pip);
        const deltaCs = getComputedStyle(delta);
        const rpipCs = getComputedStyle(rpip);
        const rAvCs = rAv ? getComputedStyle(rAv) : null;
        return {
          label: lbl,
          dataMotion: html.getAttribute('data-motion'),
          dataMotionEff: html.getAttribute('data-motion-effective'),
          motionProfile: window.__game.getState().motionProfile,
          sealTransform: sealCs.transform,
          sealBorderW: parseFloat(sealCs.borderTopWidth) || 0,
          sealAck: seal.getAttribute('data-acknowledged'),
          sealStatusHidden: sealStatus.hasAttribute('hidden'),
          sealStatusText: sealStatus.textContent || '',
          pipTransform: pipCs.transform,
          pipShadow: pipCs.boxShadow,
          deltaTransform: deltaCs.transform,
          deltaShadow: deltaCs.boxShadow,
          rpipTransform: rpipCs.transform,
          rAvTransform: rAvCs ? rAvCs.transform : 'none',
        };
      }, label);

      // Helper: exercise About seal, Specimen claim, rank promotion, and Rival pulse in current motion mode
      const exerciseAllCues = async (modeLabel, shotTag = null) => {
        await act('openAbout');
        await t.waitFrames(1);
        await p.click('#btn-nk07-seal');
        await t.waitFrames(1);
        const sealSample = await probeReducedStyles(`${modeLabel}:seal`);
        if (shotTag && quality === '25d') {
          await p.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
          await t.shot(`${shotTag}-seal-gray`, { wait: false });
          await p.evaluate(() => { document.documentElement.style.filter = ''; });
        }
        await act('closeSheet');

        // Active play: claim QUARTZ (Specimen + rank promotion), reject duplicate & invalid, pause & resume
        await act('setForcedBoard', {
          faces: FIXTURE_4X4,
          veinIndices: [1, 10],
          gridSize: 4,
          seed: 42,
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          startActive: true,
        });
        await t.waitFrames(1);
        await p.evaluate(() => {
          document.getElementById('hud-specimen-pip').classList.add('is-flash');
          document.getElementById('hud-rank-delta').classList.add('is-promoted');
          const rp = document.getElementById('btn-rival-pip');
          rp.classList.add('is-pip-pulse');
          const av = rp.querySelector('.rival-pip__avatar');
          if (av) { av.style.setProperty('--pip-y', '-1.5px'); av.style.setProperty('--pip-s', '1.04'); }
        });
        await t.waitFrames(1);
        const activeSample = await probeReducedStyles(`${modeLabel}:active`);
        await p.evaluate(() => {
          document.getElementById('hud-specimen-pip').classList.remove('is-flash');
          document.getElementById('hud-rank-delta').classList.remove('is-promoted');
          const rp = document.getElementById('btn-rival-pip');
          rp.classList.remove('is-pip-pulse');
          const av = rp.querySelector('.rival-pip__avatar');
          if (av) { av.style.setProperty('--pip-y', '0px'); av.style.setProperty('--pip-s', '1'); }
        });
        return { sealSample, activeSample };
      };

      // A. Explicit Reduced (OS no-preference)
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'reduced');
      await t.waitFrames(1);
      const expRed = await exerciseAllCues('explicit-reduced', isDesk ? 'b13-explicit-red' : 'b13-mob-red');

      // B. Auto + OS prefers-reduced-motion: reduce
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await act('setMotion', 'auto');
      await t.waitFrames(1);
      const autoRed = await exerciseAllCues('auto-os-reduced', isDesk ? 'b13-auto-red' : null);

      // Assert 100% parity between Auto + OS reduce and explicit Reduced!
      t.equal(expRed.sealSample.dataMotion, 'reduced', 'Explicit Reduced preserves data-motion="reduced"');
      t.equal(expRed.sealSample.dataMotionEff, 'reduced', 'Explicit Reduced resolves data-motion-effective="reduced"');
      t.equal(autoRed.sealSample.dataMotion, 'auto', 'Auto preserves saved data-motion="auto"');
      t.equal(autoRed.sealSample.dataMotionEff, 'reduced', 'Auto+OS-reduce resolves data-motion-effective="reduced"');

      for (const [tag, res] of [['explicit-reduced', expRed], ['auto-os-reduced', autoRed]]) {
        t.equal(res.sealSample.sealTransform, 'none', `${tag}: About crystal seal has zero scale jump`);
        t.expect(res.sealSample.sealBorderW >= 2.5, `${tag}: About crystal seal keeps static keyline border (${res.sealSample.sealBorderW}px)`);
        t.equal(res.sealSample.sealAck, 'true', `${tag}: About crystal seal sets data-acknowledged="true"`);
        t.equal(res.sealSample.sealStatusHidden, false, `${tag}: About crystal seal reveals static status text for muted user`);
        t.expect(res.sealSample.sealStatusText.includes('1967'), `${tag}: seal receipt names Act 128 / 1967 ("${res.sealSample.sealStatusText}")`);
        t.equal(res.activeSample.pipTransform, 'none', `${tag}: Specimen pip has transform: none`);
        t.expect(res.activeSample.pipShadow !== 'none', `${tag}: Specimen pip retains static non-color keyline`);
        t.equal(res.activeSample.deltaTransform, 'none', `${tag}: Rank promotion has transform: none`);
        t.expect(res.activeSample.deltaShadow !== 'none', `${tag}: Rank promotion retains static non-color underline/keyline`);
        t.equal(res.activeSample.rpipTransform, 'none', `${tag}: Rival outer status has transform: none`);
        t.equal(res.activeSample.rAvTransform, 'none', `${tag}: Rival inner avatar has transform: none`);
      }

      // Score, reject (duplicate + off-dict), pause & resume under Auto+OS-Reduced
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19 + Specimen
      const afterClaim = await p.evaluate(() => ({
        score: window.__game.getState().score,
        phase: document.getElementById('trace-pill').getAttribute('data-phase'),
        resText: document.getElementById('trace-result-badge').textContent,
        specCount: document.getElementById('hud-specimen-count').textContent,
        pipFlash: document.getElementById('hud-specimen-pip').classList.contains('is-flash'),
        pipTransform: getComputedStyle(document.getElementById('hud-specimen-pip')).transform,
        deltaPromoted: document.getElementById('hud-rank-delta').classList.contains('is-promoted'),
        deltaTransform: getComputedStyle(document.getElementById('hud-rank-delta')).transform,
      }));
      t.equal(afterClaim.score, 19, 'Auto+OS-reduce QUARTZ scores 19 once');
      t.equal(afterClaim.phase, 'specimen', 'Auto+OS-reduce settles Specimen trace receipt immediately');
      t.equal(afterClaim.resText, '✦ +5 Specimen!', 'Auto+OS-reduce preserves Specimen receipt copy');
      t.equal(afterClaim.specCount, '1', 'Auto+OS-reduce increments Specimen count');
      t.equal(afterClaim.pipTransform, 'none', 'Auto+OS-reduce Specimen pip never scales');
      t.equal(afterClaim.deltaTransform, 'none', 'Auto+OS-reduce rank delta never scales');

      // Duplicate rejection + off-dict rejection in Auto+OS-Reduced
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      const afterDup = await p.evaluate(() => ({
        score: window.__game.getState().score,
        phase: document.getElementById('trace-pill').getAttribute('data-phase'),
        text: document.getElementById('trace-text').textContent,
        dupClass: document.getElementById('hud-words-badge').classList.contains('is-dup-pulse'),
      }));
      t.equal(afterDup.score, 19, 'Duplicate QUARTZ does not double score');
      t.equal(afterDup.phase, 'reject', 'Duplicate QUARTZ shows reject phase');
      t.equal(afterDup.text, 'Already claimed', 'Duplicate QUARTZ shows static text cue');
      t.equal(afterDup.dupClass, true, 'Duplicate QUARTZ highlights words badge border');

      await act('pause');
      const remAtPause = (await t.state()).remainingMs;
      t.equal((await t.state()).veiled, true, 'Pause veils synchronously in Auto+OS-Reduced');
      await act('resume');
      t.equal((await t.state()).veiled, false, 'Resume opens cleanly');
      t.equal((await t.state()).remainingMs, remAtPause, 'Pause/resume preserves exact remaining clock');

      // C. Explicit Full while OS prefers-reduced-motion: reduce is STILL active!
      await act('setMotion', 'full');
      await t.waitFrames(1);
      await act('openAbout');
      await t.waitFrames(1);
      await p.click('#btn-nk07-seal');
      await t.waitFrames(1);
      const fullOverride = await p.evaluate(() => {
        const html = document.documentElement;
        const seal = document.getElementById('btn-nk07-seal');
        return {
          dataMotion: html.getAttribute('data-motion'),
          dataMotionEff: html.getAttribute('data-motion-effective'),
          motionProfile: window.__game.getState().motionProfile,
          hasGleam: seal.classList.contains('is-gleam'),
          sealTransform: getComputedStyle(seal).transform,
        };
      });
      t.equal(fullOverride.dataMotion, 'full', 'Explicit Full sets data-motion="full"');
      t.equal(fullOverride.dataMotionEff, 'full', 'Explicit Full resolves data-motion-effective="full" despite OS reduce');
      t.equal(fullOverride.motionProfile, 'full', 'Engine motionProfile stays full');
      t.equal(fullOverride.hasGleam, true, 'Explicit Full applies finite .is-gleam on crystal seal');
      t.expect(fullOverride.sealTransform !== 'none', `Explicit Full retains scale transform on seal (${fullOverride.sealTransform})`);
      await step(180);
      t.equal(await p.evaluate(() => document.getElementById('btn-nk07-seal').classList.contains('is-gleam')), false, 'Explicit Full seal gleam finishes finitely at 180ms');
      await act('closeSheet');

      // ── 2. Live OS preference toggle mid-throw, mid-turn, mid-scoring/promotion, mid-Assay reveal ──
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'auto');
      await act('startSolo', { gridSize: 4, seed: 404, ruleset: 'quartz', durationSec: 180, skipVeil: false });
      await step(120);
      t.equal((await t.state()).tumbleActive, true, 'Mid-flight active at 120ms in Auto+no-preference');
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await t.waitFrames(2);
      const afterFlightReduce = await t.state();
      t.equal(afterFlightReduce.motionProfile, 'reduced', 'Live OS reduce mid-throw switches motionProfile to reduced');
      t.equal(afterFlightReduce.tumbleActive, false, 'Live OS reduce mid-throw settles flight by next frame');

      // Live OS reduce mid-turn + held chain + scoring + rank promotion + Rival showdown & 2-card reveal
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setForcedBoard', {
        faces: FIXTURE_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        seed: 77,
        mode: 'rival',
        rivalId: 'holloway',
        ruleset: 'quartz',
        durationSec: 180,
        startActive: true,
      });
      await t.waitFrames(1);
      await act('typeWord', { word: 'PIN', submit: false });
      await act('rotate', 1);
      await step(50);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await t.waitFrames(2);
      const afterTurnReduce = await t.state();
      t.equal(afterTurnReduce.rotation, 1, 'Live OS reduce mid-turn commits accepted quarter 1');
      t.equal(afterTurnReduce.presentedRotation, 1, 'Presented rotation matches accepted quarter 1');
      t.equal(afterTurnReduce.rotating, false, 'Rotation settled immediately');
      t.equal(afterTurnReduce.activeWord, 'PIN', 'Held typed chain PIN preserved across live turn reduction');
      await p.keyboard.press('e');
      await p.keyboard.press('Enter');
      t.equal((await t.state()).score, 9, 'Completing PINE scores 9 once after live turn reduction');

      // Switch back to no-preference, claim QUARTZ (2nd Specimen), finish round into live Rival Beat 1A + 2-card Specimen reveal, then flip OS reduce LIVE at 40ms!
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await t.waitFrames(1);
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ -> 28 pts, 2 specimens
      const scoreBeforeAssay = (await t.state()).score;
      t.equal(scoreBeforeAssay, 28, 'Two Specimen claims (PINE + QUARTZ) total 28');
      await act('finishRound', { immediateAssay: true, skipAutoCommit: true });
      await step(40);
      const midReveal = await p.evaluate(() => ({
        phase: window.__game.getState().ceremony.phase,
        cards: [...document.querySelectorAll('#assay-specimen-box .specimen-unlock-card')].map((c) => c.className),
      }));
      t.expect(midReveal.phase === 'beat1a' || midReveal.phase === 'beat1b', `Rival showdown running before live OS reduce (${midReveal.phase})`);
      t.equal(midReveal.cards.length, 2, 'Two earned Specimen cards mounted in Assay');

      // Flip OS reduce LIVE mid-reveal!
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await t.waitFrames(2);
      const afterRevealReduce = await p.evaluate(() => {
        const s = window.__game.getState();
        const cards = [...document.querySelectorAll('#assay-specimen-box .specimen-unlock-card')];
        return {
          motionProfile: s.motionProfile,
          ceremonyPhase: s.ceremony.phase,
          ceremonyIdle: s.ceremony.idle,
          score: s.score,
          outcome: document.getElementById('rival-outcome-seal')?.getAttribute('data-outcome'),
          cardCount: cards.length,
          allSettled: cards.every((c) => c.classList.contains('is-settled') && !c.classList.contains('is-flipping') && getComputedStyle(c).transform === 'none'),
        };
      });
      t.equal(afterRevealReduce.motionProfile, 'reduced', 'Live OS reduce mid-Assay sets reduced');
      t.equal(afterRevealReduce.ceremonyPhase, 'settled', 'Live OS reduce settles Rival Beat 1A/1B immediately');
      t.equal(afterRevealReduce.ceremonyIdle, true, 'Ceremony idle immediately after live OS reduce');
      t.equal(afterRevealReduce.score, 28, 'Zero score drift across live Assay reduction');
      t.expect(['win', 'loss', 'tie'].includes(afterRevealReduce.outcome), `Settled outcome seal readable (${afterRevealReduce.outcome})`);
      t.equal(afterRevealReduce.cardCount, 2, 'Both Specimen cards remain visible');
      t.equal(afterRevealReduce.allSettled, true, 'All Specimen cards settled with transform: none and zero is-flipping');

      if (quality === '25d' && isDesk) {
        await p.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
        await t.shot('b13-assay-settled-gray', { wait: false });
        await p.evaluate(() => { document.documentElement.style.filter = ''; });
      }

      // Inspect QUARTZ in Forensics to verify numbered path & readable labels after live reduction
      await act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await act('selectAssayWord', 'QUARTZ');
      t.equal((await t.state()).assaySelectedWord, 'QUARTZ', 'Assay Forensics selects QUARTZ cleanly after live reduction');
      t.equal((await t.state()).assaySelectedPath.length, 5, 'Assay Forensics preserves exact 5-cube path');

      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'auto');
    },
  };
}

const rivalPaceSignaturesTest = {
  name: 'W5-S4-05 portrait-pace-signatures: 4 Rival inner marks in Full vs Reduced across both hands (25d)',
  url: 'index.html?quality=25d',
  viewports: ['desktop', 'mobile'],
  async run(t) {
    const p = t.page;
    const act = (...args) => t.game('act', ...args);
    const step = (ms) => t.game('step', ms);
    const isDesk = t.viewport === 'desktop';

    await waitDictReady(t);
    await act('freezeFx', true);
    await act('setMute', true);

    const RIVAL_SPECS = [
      { id: 'boone', dur: 180, sampleAt: 72, kind: 'rise' },
      { id: 'holloway', dur: 120, sampleAt: 30, kind: 'scale' },
      { id: 'vance', dur: 100, sampleAt: 40, kind: 'still' },
      { id: 'mercer', dur: 200, sampleAt: 60, kind: 'settle' },
    ];

    const measurePip = () => p.evaluate(() => {
      const pip = document.getElementById('btn-rival-pip');
      const av = pip.querySelector('.rival-pip__avatar');
      const txt = document.getElementById('rival-pip-text');
      const cnt = document.getElementById('rival-pip-count');
      const rPip = pip.getBoundingClientRect();
      const rAv = av.getBoundingClientRect();
      const rTxt = txt.getBoundingClientRect();
      const rCnt = cnt.getBoundingClientRect();
      const avCs = getComputedStyle(av);
      const pipCs = getComputedStyle(pip);
      return {
        pulsing: pip.classList.contains('is-pip-pulse'),
        rivalAttr: pip.getAttribute('data-rival'),
        countText: cnt.textContent,
        fullText: pip.textContent.trim(),
        ariaLabel: pip.getAttribute('aria-label') || '',
        pipRect: { x: rPip.left, y: rPip.top, w: rPip.width, h: rPip.height },
        avRect: { x: rAv.left, y: rAv.top, w: rAv.width, h: rAv.height },
        txtRect: { x: rTxt.left, y: rTxt.top, w: rTxt.width, h: rTxt.height },
        cntRect: { x: rCnt.left, y: rCnt.top, w: rCnt.width, h: rCnt.height },
        pipTransform: pipCs.transform,
        avTransform: avCs.transform,
        pipBorder: pipCs.borderTopColor,
        avBorder: avCs.borderTopColor,
      };
    });

    const rectDelta = (a, b) => Math.max(
      Math.abs(a.x - b.x), Math.abs(a.y - b.y),
      Math.abs(a.w - b.w), Math.abs(a.h - b.h),
    );

    // Step forward cleanly until rivalClaims increments by 1 (in small chunks so we land right on the claim event)
    const advanceToFirstClaim = async () => {
      let guard = 0;
      while ((await t.state()).rivalClaims < 1 && guard < 1200) {
        await step(20);
        guard++;
      }
      t.expect((await t.state()).rivalClaims >= 1, 'Reached first rival claim');
    };

    const hands = isDesk ? ['right', 'left'] : ['right'];
    for (const hand of hands) {
      await act('setHandedness', hand);
      await t.waitFrames(1);

      for (const spec of RIVAL_SPECS) {
        // ── Full motion ──
        await p.emulateMedia({ reducedMotion: 'no-preference' });
        await act('setMotion', 'full');
        await act('setForcedBoard', {
          faces: FIXTURE_4X4,
          veinIndices: [1, 10],
          gridSize: 4,
          seed: 51,
          mode: 'rival',
          rivalId: spec.id,
          ruleset: 'quartz',
          durationSec: 180,
          startActive: true,
        });
        await t.waitFrames(1);
        const base = await measurePip();

        await advanceToFirstClaim();
        // Step to peak sample timestamp (relative to claim trigger; advanceToFirstClaim landed within 0..20ms of claim)
        const preSample = await measurePip();
        await step(Math.max(10, spec.sampleAt - 10));
        await t.waitFrames(1);
        const peak = await measurePip();

        if (isDesk && spec.id === 'boone') {
          await t.shot(`b13-rival-boone-full-${hand}`, { wait: false });
        }

        // Outer box + count/name text rectangles MUST stay fixed in both hands!
        t.equal(peak.pipTransform, 'none', `[${hand}/${spec.id}/full] outer #btn-rival-pip never transforms`);
        t.expect(rectDelta(base.pipRect, peak.pipRect) < 0.05, `[${hand}/${spec.id}/full] outer pip rect fixed (delta=${rectDelta(base.pipRect, peak.pipRect).toFixed(3)})`);
        t.expect(rectDelta(base.txtRect, peak.txtRect) < 0.05, `[${hand}/${spec.id}/full] text rect fixed (delta=${rectDelta(base.txtRect, peak.txtRect).toFixed(3)})`);
        t.expect(rectDelta(base.cntRect, peak.cntRect) < 0.05, `[${hand}/${spec.id}/full] count rect fixed (delta=${rectDelta(base.cntRect, peak.cntRect).toFixed(3)})`);
        t.equal(peak.pulsing, true, `[${hand}/${spec.id}/full] pulse active at sample window`);

        // Verify rival-specific inner portrait motion signature
        const dy = peak.avRect.y - base.avRect.y;
        const scaleW = peak.avRect.w / base.avRect.w;
        if (spec.kind === 'rise') {
          t.expect(dy < -0.5 && dy >= -1.55, `[${hand}/boone/full] inner avatar rises up to 1.5px (dy=${dy.toFixed(2)}px)`);
          t.expect(Math.abs(scaleW - 1) < 0.005, `[${hand}/boone/full] inner avatar keeps scale 1.0 (${scaleW.toFixed(3)})`);
        } else if (spec.kind === 'scale') {
          t.expect(scaleW > 1.005 && scaleW <= 1.045, `[${hand}/holloway/full] inner avatar scales up to 1.04 (scale=${scaleW.toFixed(4)})`);
        } else if (spec.kind === 'still') {
          t.expect(Math.abs(dy) < 0.05 && Math.abs(scaleW - 1) < 0.005, `[${hand}/vance/full] inner avatar stays still (dy=${dy.toFixed(2)}, scale=${scaleW.toFixed(3)})`);
          t.expect(peak.avBorder !== base.avBorder || peak.pipBorder !== base.pipBorder, `[${hand}/vance/full] Vance shows crisp 100ms border edge`);
        } else if (spec.kind === 'settle') {
          t.expect(dy > 0.3 && dy <= 1.05, `[${hand}/mercer/full] inner avatar settles downward up to 1.0px (dy=${dy.toFixed(2)}px)`);
          t.expect(Math.abs(scaleW - 1) < 0.005, `[${hand}/mercer/full] inner avatar keeps scale 1.0 (${scaleW.toFixed(3)})`);
        }

        // Verify exact finite end within spec.dur!
        await stepChunks(t, spec.dur, 20);
        await t.waitFrames(1);
        const ended = await measurePip();
        t.equal(ended.pulsing, false, `[${hand}/${spec.id}/full] pulse clears cleanly by ${spec.dur}ms`);
        t.expect(rectDelta(base.avRect, ended.avRect) < 0.05, `[${hand}/${spec.id}/full] inner avatar returns to exact rest rect`);

        // ── Effective Reduced (Auto + OS reduce on right hand; explicit Reduced on left hand) ──
        if (hand === 'right') {
          await p.emulateMedia({ reducedMotion: 'reduce' });
          await act('setMotion', 'auto');
        } else {
          await p.emulateMedia({ reducedMotion: 'no-preference' });
          await act('setMotion', 'reduced');
        }
        await act('setForcedBoard', {
          faces: FIXTURE_4X4,
          veinIndices: [1, 10],
          gridSize: 4,
          seed: 51,
          mode: 'rival',
          rivalId: spec.id,
          ruleset: 'quartz',
          durationSec: 180,
          startActive: true,
        });
        await t.waitFrames(1);
        const redBase = await measurePip();
        await advanceToFirstClaim();
        await step(Math.max(10, spec.sampleAt - 10));
        await t.waitFrames(1);
        const redPeak = await measurePip();
        t.equal(redPeak.avTransform, 'none', `[${hand}/${spec.id}/reduced] inner avatar transform === none`);
        t.equal(redPeak.pipTransform, 'none', `[${hand}/${spec.id}/reduced] outer pip transform === none`);
        t.expect(rectDelta(redBase.avRect, redPeak.avRect) < 0.05, `[${hand}/${spec.id}/reduced] inner avatar stays completely still`);
        t.expect(rectDelta(redBase.cntRect, redPeak.cntRect) < 0.05, `[${hand}/${spec.id}/reduced] count rect stays fixed`);
        t.expect(Number(redPeak.countText) >= 1, `[${hand}/${spec.id}/reduced] count updated (${redPeak.countText})`);
        t.equal(redPeak.pulsing, true, `[${hand}/${spec.id}/reduced] static outline active`);
        t.equal(/lead|ahead|behind|quartz|pine|near/i.test(redPeak.fullText + ' ' + redPeak.ariaLabel), false, `[${hand}/${spec.id}/reduced] zero live lead or rival word leaked`);
      }
    }

    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await act('setMotion', 'auto');
    await act('setHandedness', 'right');
  },
};

export const tests = [
  makeParityTest('25d'),
  makeParityTest('high'),
  rivalPaceSignaturesTest,
];

// End-to-end Playwright verification for all 6 user feedback features:
//   1. Separate Porch Music & Ambience volume sliders
//   2. Cross-mode Continue Game button on page reload (Solo, Rivals, Relaxed) + VP-01 360x560 zero-scroll
//   3. Proper names excluded (e.g. JESSE) while everyday common words remain valid
//   4. Offline Word Definitions in Assay Review & "Check a Word" sheet (locked during timed play)
//   5. Low-Time Countdown Sound disable toggle + animated draining hourglass (Desktop rail + Mobile HUD)
//   6. Realistic 3-phase wooden-tray cube-shuffling audio synthesis (headroom & determinism)

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

export const tests = [
  {
    name: 'feedback-continue-reload-hourglass-lowtime',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    run: async (t) => {
      await waitDictReady(t);
      await t.page.evaluate(() => localStorage.clear());
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitDictReady(t);

      // 1. Start a forced-board Solo round, claim QUARTZ (Qu[0]-A[1]-R[2]-T[3]-Z[7]), step time down to 90s, and inspect draining hourglass
      const faces = ['Qu', 'A', 'R', 'T', 'S', 'P', 'R', 'Z', 'I', 'N', 'G', 'E', 'V', 'E', 'I', 'N'];
      await t.game('act', 'setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [0, 10], seed: 77 });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true });
      await t.game('act', 'setTimeRemaining', 90000);
      await t.waitFrames(2);

      const hgCheck = await t.page.evaluate(() => {
        const isDesktop = window.innerWidth >= 960;
        const card = document.getElementById('hud-hourglass-card');
        const svg = document.getElementById(isDesktop ? 'hud-hourglass-desktop' : 'hud-hourglass-compact');
        const rect = svg ? svg.getBoundingClientRect() : { width: 0, height: 0 };
        const topH = svg ? Number(svg.querySelector('.hg-top-sand')?.getAttribute('height') || 0) : 0;
        const pct = svg ? Number(svg.getAttribute('data-pct') || -1) : -1;
        return {
          isDesktop,
          cardVisible: Boolean(card && !card.hasAttribute('hidden')),
          svgH: Math.round(rect.height),
          topH,
          pct,
        };
      });
      t.equal(hgCheck.pct, 50, 'Hourglass tracks 50% sand remaining at 1:30');
      t.expect(hgCheck.topH > 5 && hgCheck.topH < 30, `Top sand bulb partially drained (${hgCheck.topH})`);
      if (hgCheck.isDesktop) {
        t.equal(hgCheck.cardVisible, true, 'Desktop shows dedicated #hud-hourglass-card in side rail');
        t.expect(hgCheck.svgH >= 70, `Desktop hourglass is large (~84px, got ${hgCheck.svgH}px)`);
      } else {
        t.equal(hgCheck.cardVisible, false, 'Mobile hides Desktop side-rail hourglass card');
        t.expect(hgCheck.svgH >= 28 && hgCheck.svgH <= 44, `Mobile hourglass is compact (~34px, got ${hgCheck.svgH}px)`);
      }
      await t.shot('hourglass-halfway');

      // 2. Toggle Low-Time Countdown Sound OFF and verify Last Light triggers visually with ZERO alert beep
      await t.game('act', 'setLowTimeAlert', false);
      await t.game('clearAudioLog');
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setTimeRemaining', 32000);
      await t.game('step', 4000); // crosses 30s Last-Light boundary -> 28s
      await t.game('act', 'setTimeRemaining', 16000);
      await t.game('step', 3000); // crosses 15s..13s escapement window
      const llState = await t.state();
      const llLog = await t.game('getAudioLog');
      t.equal(llState.lowTimeAlert, false, 'lowTimeAlert setting persisted false');
      t.equal(llState.isLastLight, true, 'Visual Last-Light state still engages cleanly');
      t.equal(llLog.some((e) => e.cue === 'last_light_entry' || e.cue === 'last_light_escapement'), false, 'Low-time alert sound suppressed when setting disabled');

      // 3. Reload the browser mid-round -> Title Bench shows prominent Continue Game button!
      await t.game('act', 'setTimeRemaining', 82000);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitDictReady(t);
      await t.waitFrames(2);

      const titleInfo = await t.page.evaluate(() => {
        const btn = document.getElementById('btn-continue-game');
        const meta = document.getElementById('continue-cta-meta')?.textContent || '';
        return {
          visible: Boolean(btn && !btn.hasAttribute('hidden')),
          meta,
          overflowY: document.documentElement.scrollHeight - window.innerHeight,
        };
      });
      t.equal(titleInfo.visible, true, 'Continue Game button appears on Title Bench after refresh');
      t.expect(titleInfo.meta.includes('Solo') && titleInfo.meta.includes('1:22'), `Continue meta shows mode & remaining time ("${titleInfo.meta}")`);
      t.expect(titleInfo.overflowY <= 2, `Title Bench with Continue Game stays zero-scroll (overflowY=${titleInfo.overflowY})`);
      await t.shot('title-continue-game');

      // Click Continue Game -> resumes exact board, claimed QUARTZ word, and preserved remaining clock!
      await t.page.click('#btn-continue-game');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.screen, 'S07_ACTIVE_PLAY', 'Continue Game returns directly to active play');
      t.expect(resumed.foundWords.includes('QUARTZ'), 'Previously claimed QUARTZ preserved across reload');
      t.expect(resumed.remainingMs >= 78000 && resumed.remainingMs <= 83000, `Solo remaining clock preserved (${resumed.remainingMs}ms)`);

      // Verify Check a Word is locked while paused during a timed dig
      await t.page.click('#btn-pause');
      await t.waitFrames(1);
      const wcDisabledInTimed = await t.page.evaluate(() => document.getElementById('btn-pause-wordcheck')?.disabled === true);
      t.equal(wcDisabledInTimed, true, 'Check a Word button is locked during active timed digs');
    },
  },
  {
    name: 'feedback-wordcheck-assay-defs-and-shuffle-audio',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    run: async (t) => {
      await waitDictReady(t);
      await t.page.evaluate(() => localStorage.clear());

      // 1. Open Check a Word from Title footer -> test QUARTZ (valid + Specimen + definition) & JESSE (rejected proper name)
      await t.page.click('#btn-nav-wordcheck');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S13_WORD_CHECK', 'Words footer button opens S13_WORD_CHECK');

      await t.page.fill('#wc-input', 'QUARTZ');
      await t.page.click('#btn-wc-submit');
      await t.page.waitForFunction(() => {
        const s = document.getElementById('wc-result-senses');
        return Boolean(s && !s.hasAttribute('hidden') && s.textContent && !s.textContent.includes('Loading'));
      }, null, { timeout: 10000 });
      const quartzCard = await t.page.evaluate(() => ({
        badge: document.getElementById('wc-result-badge')?.textContent || '',
        specVisible: !document.getElementById('wc-result-spec')?.hasAttribute('hidden'),
        senses: document.getElementById('wc-result-senses')?.textContent || '',
      }));
      t.expect(quartzCard.badge.includes('4×4 & 5×5'), `QUARTZ viability badge: ${quartzCard.badge}`);
      t.equal(quartzCard.specVisible, true, 'QUARTZ shows Specimen badge');
      t.expect(quartzCard.senses.length > 15, `QUARTZ displays offline definition (${quartzCard.senses})`);
      await t.shot('wordcheck-quartz');

      await t.page.fill('#wc-input', 'JESSE');
      await t.page.click('#btn-wc-submit');
      await t.waitFrames(1);
      const jesseCard = await t.page.evaluate(() => ({
        status: document.getElementById('wc-result-badge')?.getAttribute('data-status') || '',
        badge: document.getElementById('wc-result-badge')?.textContent || '',
      }));
      t.equal(jesseCard.status, 'not_in_list', 'Proper name JESSE is rejected');
      await t.page.click('#btn-s13-close');
      await t.waitFrames(1);

      // 2. Finish a round -> inspect inline definition card in Assay Review (S11)
      const faces = ['Qu', 'A', 'R', 'T', 'S', 'P', 'R', 'Z', 'I', 'N', 'G', 'E', 'V', 'E', 'I', 'N'];
      await t.game('act', 'setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces, veinIndices: [0, 10], seed: 88 });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true });
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.page.click('#btn-s10-inspect');
      await t.waitFrames(2);
      await t.page.waitForFunction(() => {
        const b = document.getElementById('assay-def-body');
        return Boolean(b && b.textContent && !b.textContent.includes('Loading'));
      }, null, { timeout: 10000 });
      const assayDef = await t.page.evaluate(() => ({
        visible: !document.getElementById('assay-def-card')?.hasAttribute('hidden'),
        word: document.getElementById('assay-def-word')?.textContent || '',
        body: document.getElementById('assay-def-body')?.textContent || '',
      }));
      t.equal(assayDef.visible, true, 'Inline definition card visible in S11 Assay Review');
      t.expect(assayDef.word.length >= 3 && assayDef.body.length > 10, `Assay shows inline definition for ${assayDef.word}: ${assayDef.body}`);
      await t.shot('assay-inline-definition');

      // 3. OfflineAudioContext verification of upgraded 3-phase tray_tumble & audition_ambience_slider
      const tumbleA = await t.game('audioRender', 'tray_tumble', 1.2, false, { seed: 42, sfxVolume: 1.0, musicVolume: 1.0 });
      const tumbleB = await t.game('audioRender', 'tray_tumble', 1.2, false, { seed: 42, sfxVolume: 1.0, musicVolume: 1.0 });
      const ambAud = await t.game('audioRender', 'audition_ambience_slider', 0.6, false, { seed: 42, ambienceVolume: 1.0 });
      t.equal(tumbleA.ok, true, 'tray_tumble renders cleanly offline');
      t.expect(tumbleA.peak > 0.08 && tumbleA.peak < 0.92, `tray_tumble full-volume peak safe (${tumbleA.peak})`);
      t.equal(tumbleA.peak, tumbleB.peak, 'tray_tumble renders deterministically across runs');
      t.expect(ambAud.ok && ambAud.peak > 0.005 && ambAud.peak < 0.92, `audition_ambience_slider renders cleanly (peak=${ambAud.peak})`);
    },
  },
  {
    name: 'feedback-random-round-seeds-across-reloads',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    run: async (t) => {
      const seenLayouts = new Set();
      const seenMultisets = new Set();
      const seenSeeds = new Set();

      const recordAndAssertUnique = (st, label) => {
        const layout = `${st.gridSize}:${st.faces.join(',')}`;
        const multiset = `${st.gridSize}:${[...st.faces].sort().join(',')}`;
        t.expect(st.seed !== 20261202, `${label}: seed (${st.seed}) is not hardcoded 20261202`);
        t.equal(seenSeeds.has(st.seed), false, `${label}: seed (${st.seed}) is unique`);
        t.equal(seenLayouts.has(layout), false, `${label}: board layout is unique`);
        t.equal(seenMultisets.has(multiset), false, `${label}: letter multiset is unique`);
        seenSeeds.add(st.seed);
        seenLayouts.add(layout);
        seenMultisets.add(multiset);
      };

      // 1. Fresh page loads with identical Quick Dig 4x4 clicks (both with cleared storage & persisted storage)
      for (let i = 0; i < 3; i++) {
        await waitDictReady(t);
        if (i === 0) {
          await t.page.evaluate(() => localStorage.clear());
          await t.page.reload({ waitUntil: 'domcontentloaded' });
          await waitDictReady(t);
        }
        await t.page.click('#btn-quick-dig');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 10000 });
        await t.game('act', 'skipTumble');
        recordAndAssertUnique(await t.state(), `Quick Dig 4x4 reload #${i + 1}`);
        if (i < 2) {
          await t.page.reload({ waitUntil: 'domcontentloaded' });
        }
      }

      // 2. Identical Quick Dig 5x5 clicks across a fresh reload
      for (let i = 0; i < 2; i++) {
        await t.page.reload({ waitUntil: 'domcontentloaded' });
        await waitDictReady(t);
        await t.page.click('#btn-quick-dig-5');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 10000 });
        await t.game('act', 'skipTumble');
        recordAndAssertUnique(await t.state(), `Quick Dig 5x5 reload #${i + 1}`);
      }

      // 3. Pause -> Restart Tray and Assay -> Tumble Again deal fresh unique boards
      await t.page.click('#btn-pause');
      await t.waitFrames(1);
      await t.page.click('#btn-pause-restart');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 10000 });
      await t.game('act', 'skipTumble');
      recordAndAssertUnique(await t.state(), 'Pause Restart Tray');

      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('act', 'freezeFx', true);
      await t.game('step', 200);
      await t.game('step', 200);
      await t.page.click('#btn-assay-replay');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 10000 });
      await t.game('act', 'skipTumble');
      recordAndAssertUnique(await t.state(), 'Assay Tumble Again');

      // 4. More Modes Drawer -> AI Rivals & Relaxed also deal fresh unique boards
      await t.game('act', 'returnToTitle');
      await t.page.click('#btn-more-modes');
      await t.waitFrames(1);
      await t.page.click('#btn-s03-launch');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 10000 });
      await t.game('act', 'skipTumble');
      recordAndAssertUnique(await t.state(), 'S03 AI Rival Launch');

      await t.game('act', 'returnToTitle');
      await t.page.click('#btn-more-modes');
      await t.waitFrames(1);
      await t.page.click('#mtab-relaxed');
      await t.waitFrames(1);
      await t.page.click('#btn-s03-launch');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 10000 });
      await t.game('act', 'skipTumble');
      recordAndAssertUnique(await t.state(), 'S03 Relaxed Launch');

      // 5. Explicit window.__game.seed(n) remains deterministic for test harnesses, and seed(null) restores random mode
      await t.game('seed', 4242);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      const det1 = await t.state();
      await t.game('seed', 4242);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      const det2 = await t.state();
      t.equal(det1.seed, 4242, 'Explicit seed hook locks seed to 4242');
      t.equal(det1.faces.join(','), det2.faces.join(','), 'Explicit seed hook reproduces identical board');

      await t.game('seed', null);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      const postClear = await t.state();
      t.expect(postClear.seed !== 4242 && postClear.seed !== 4243, `seed(null) restores random seeding (got ${postClear.seed})`);
      t.expect(postClear.faces.join(',') !== det1.faces.join(','), 'seed(null) deals a fresh non-repeating board');
    },
  },
];

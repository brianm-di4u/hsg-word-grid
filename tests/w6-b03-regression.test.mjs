// WF-7 Wave 6 Batch W6-B03 Browser Regressions:
// - W6-P-N01 (CD-WF6-24 / CD-WF6-29): Practice Daily & demoted Daily Specimen discoveries open
//   ephemeral 'Session Only' Case cards with valid spec-toggle-* focus and 0 permanent storage mutation.

export const tests = [
  {
    name: 'W6-P-N01: Practice Daily & demoted Daily Specimen deep-links open Session Only Case cards with valid focus and 0 permanent storage mutation (CD-WF6-24/29)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      // 1. Complete today's Official Daily Dig with 0 words so Specimens stay 0/28 and next Daily launch is Practice Daily
      await t.page.evaluate(() => window.__game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true }));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
      });
      await t.page.waitForFunction(() => /^S1[01]/.test(window.__game.getState().screen));

      const dailyInfo = await t.page.evaluate(() => {
        const st = window.__game.getState();
        return { dailyDate: st.dailyDate, specWord: st.traySpecimens?.[0] || null };
      });
      t.expect(Boolean(dailyInfo.specWord), `[${t.viewport}] Daily tray contains a Specimen word (${dailyInfo.specWord})`);

      // 2. Replay into Practice Daily on the same dated tray and claim the uncollected Specimen word
      await t.page.evaluate(() => window.__game.act('replay'));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      const claimedPractice = await t.page.evaluate((word) => {
        const stBefore = window.__game.getState();
        window.__game.act('typeWord', { word, submit: true });
        const accepted = window.__game.getState().foundWords.includes(word);
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
        const stAfter = window.__game.getState();
        const save = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
        return {
          isPractice: stBefore.isPracticeDaily && stAfter.isPracticeDaily,
          accepted,
          cardId: stAfter.unlockedSpecimens?.[0] || null,
          specimensCount: Object.keys(save.specimens || {}).length,
          specimensCollected: stAfter.specimensCollected,
          specimensFieldAssayed: stAfter.specimensFieldAssayed,
          specBoxText: document.getElementById('assay-specimen-box')?.textContent || '',
        };
      }, dailyInfo.specWord);

      t.equal(claimedPractice.isPractice, true, `[${t.viewport}] Practice Daily flagged as practice`);
      t.equal(claimedPractice.accepted, true, `[${t.viewport}] Specimen word ${dailyInfo.specWord} claimed in Practice Daily`);
      t.expect(Boolean(claimedPractice.cardId), `[${t.viewport}] Unlocked session cardId recorded (${claimedPractice.cardId})`);
      t.equal(claimedPractice.specimensCount, 0, `[${t.viewport}] CD-WF6-24: storage.specimens remains empty after Practice Daily`);
      t.equal(claimedPractice.specimensCollected, 0, `[${t.viewport}] permanent collected count stays 0`);
      t.equal(claimedPractice.specimensFieldAssayed, 0, `[${t.viewport}] permanent fieldAssayed count stays 0`);
      t.expect(/SESSION NOTE \(UNSAVED\)/i.test(claimedPractice.specBoxText), `[${t.viewport}] S10 card explicitly labels SESSION NOTE (UNSAVED)`);

      // 3. Click S10 #btn-spec-note-<cardId> -> opens S04 onto expanded Session Only card with valid focus (NEVER Locked!)
      const btnSel = `#btn-spec-note-${claimedPractice.cardId}`;
      await t.page.click(btnSel);
      await t.waitFrames(2);
      const fromS10 = await t.page.evaluate((cid) => {
        const tog = document.getElementById(`spec-toggle-${cid}`);
        const det = document.getElementById(`spec-detail-${cid}`);
        const card = document.querySelector(`article.specimen-card[data-card-id="${cid}"]`);
        const save = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
        return {
          screen: window.__game.getState().screen,
          unlockedAttr: card?.getAttribute('data-unlocked') || null,
          cardText: card?.textContent || '',
          toggleId: tog?.id || null,
          expanded: tog?.getAttribute('aria-expanded') || null,
          detailVisible: det ? !det.hasAttribute('hidden') : false,
          focusedId: document.activeElement?.id || null,
          telemetry: document.getElementById('s04-telemetry')?.textContent || '',
          storedSpecKeys: Object.keys(save.specimens || {}).length,
        };
      }, claimedPractice.cardId);

      t.equal(fromS10.screen, 'S04_SPECIMEN_CASE', `[${t.viewport}] S10 link opens S04_SPECIMEN_CASE`);
      t.equal(fromS10.unlockedAttr, 'true', `[${t.viewport}] CD-WF6-29: Practice Specimen renders unlocked Session Only preview, not Locked`);
      t.expect(/Session Only/i.test(fromS10.cardText), `[${t.viewport}] Card displays Session Only badge ("${fromS10.cardText.slice(0, 120)}")`);
      t.equal(/Undiscovered Specimen/i.test(fromS10.cardText), false, `[${t.viewport}] Card never renders as Undiscovered Specimen`);
      t.equal(fromS10.expanded, 'true', `[${t.viewport}] Preview card is expanded`);
      t.equal(fromS10.detailVisible, true, `[${t.viewport}] Preview card detail is visible`);
      t.equal(fromS10.focusedId, `spec-toggle-${claimedPractice.cardId}`, `[${t.viewport}] Focus lands on spec-toggle-${claimedPractice.cardId}`);
      t.expect(/0\/28 Collected · 0 Field-Assayed/.test(fromS10.telemetry), `[${t.viewport}] Permanent telemetry stays 0/28 Collected · 0 Field-Assayed ("${fromS10.telemetry}")`);
      t.equal(fromS10.storedSpecKeys, 0, `[${t.viewport}] storage.specimens stays empty`);

      // Return to S10, then open S11 Forensics, select the Specimen word, and follow #btn-assay-def-note (desktop/tall mobile where def card is visible)
      await t.page.click('#btn-s04-back');
      await t.waitFrames(2);
      await t.page.evaluate((word) => {
        window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        window.__game.act('selectAssayWord', word);
      }, dailyInfo.specWord);
      await t.waitFrames(2);
      const hasDefNote = await t.page.evaluate(() => {
        const b = document.getElementById('btn-assay-def-note');
        const c = document.getElementById('assay-def-card');
        return Boolean(b && c && getComputedStyle(c).display !== 'none');
      });
      if (hasDefNote) {
        await t.page.click('#btn-assay-def-note');
        await t.waitFrames(2);
        const fromS11 = await t.page.evaluate((cid) => ({
          screen: window.__game.getState().screen,
          focusedId: document.activeElement?.id || null,
          expanded: document.getElementById(`spec-toggle-${cid}`)?.getAttribute('aria-expanded') || null,
          toggleText: document.getElementById(`spec-toggle-${cid}`)?.textContent || '',
          storedSpecKeys: Object.keys((JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}')).specimens || {}).length,
        }), claimedPractice.cardId);
        t.equal(fromS11.screen, 'S04_SPECIMEN_CASE', `[${t.viewport}] S11 Field Note opens S04`);
        t.equal(fromS11.focusedId, `spec-toggle-${claimedPractice.cardId}`, `[${t.viewport}] S11 Field Note focuses spec-toggle-${claimedPractice.cardId}`);
        t.equal(fromS11.expanded, 'true', `[${t.viewport}] S11 Field Note expands card`);
        t.expect(/Session Only/i.test(fromS11.toggleText), `[${t.viewport}] S11 Field Note card displays Session Only`);
        t.equal(fromS11.storedSpecKeys, 0, `[${t.viewport}] S11 Field Note keeps storage.specimens empty`);
        await t.page.click('#btn-s04-back');
        await t.waitFrames(2);
      }

      // Return to Title -> ephemeral Practice preview is cleared so Specimen Case shows all cards Locked
      await t.page.evaluate(() => window.__game.act('returnToTitle'));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
      await t.page.click('#btn-nav-specimens');
      await t.waitFrames(2);
      const afterTitle = await t.page.evaluate((cid) => ({
        unlocked: document.querySelector(`article.specimen-card[data-card-id="${cid}"]`)?.getAttribute('data-unlocked') || null,
        telemetry: document.getElementById('s04-telemetry')?.textContent || '',
      }), claimedPractice.cardId);
      t.equal(afterTitle.unlocked, 'false', `[${t.viewport}] Ephemeral preview clears after returning to Title`);
      t.expect(/0\/28 Collected · 0 Field-Assayed/.test(afterTitle.telemetry), `[${t.viewport}] Telemetry stays 0/28 on Title Case`);

      // 4. Concurrent-tab Official Daily demotion -> Practice (Unranked) settlement must also open Session Only preview with 0 permanent writes
      await t.page.evaluate(() => localStorage.clear());
      await t.page.reload();
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      await t.page.evaluate(() => window.__game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true }));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      const demotePrep = await t.page.evaluate(() => {
        const st0 = window.__game.getState();
        const specWord = st0.traySpecimens?.[0] || null;
        const dateStr = st0.dailyDate;
        if (specWord) window.__game.act('typeWord', { word: specWord, submit: true });
        const accepted = Boolean(specWord && window.__game.getState().foundWords.includes(specWord));
        // Simulate a concurrent tab completing today's Official Daily before this tab settles
        const raw = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
        raw.daily_official = raw.daily_official || {};
        raw.daily_official[dateStr] = {
          score: 55, rank: 'pebble', words: 6, gridSize: 4, durationSec: 180,
          ruleset: 'quartz', completedAtEpochMs: Date.now(), specimensFound: 0,
        };
        raw.dailyInProgress = null;
        localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify(raw));
        window.__game.act('finishRound', { immediateAssay: true });
        return { specWord, accepted };
      });
      await t.page.waitForFunction(() => /^S1[01]/.test(window.__game.getState().screen));
      const demoted = await t.page.evaluate(() => {
        for (let i = 0; i < 4; i++) window.__game.step(200);
        const st1 = window.__game.getState();
        const savedAfter = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
        return {
          isPracticeAfter: st1.isPracticeDaily,
          cardId: st1.unlockedSpecimens?.[0] || null,
          storedSpecKeys: Object.keys(savedAfter.specimens || {}).length,
        };
      });

      t.equal(demotePrep.accepted, true, `[${t.viewport}] Official Daily claimed Specimen ${demotePrep.specWord}`);
      t.equal(demoted.isPracticeAfter, true, `[${t.viewport}] Concurrent tab completion demotes settlement to Practice Daily`);
      t.equal(demoted.storedSpecKeys, 0, `[${t.viewport}] CD-WF6-24: Demoted Daily writes 0 permanent storage.specimens`);

      await t.page.click(`#btn-spec-note-${demoted.cardId}`);
      await t.waitFrames(2);
      const demotedCase = await t.page.evaluate((cid) => ({
        screen: window.__game.getState().screen,
        unlockedAttr: document.querySelector(`article.specimen-card[data-card-id="${cid}"]`)?.getAttribute('data-unlocked') || null,
        focusedId: document.activeElement?.id || null,
        toggleText: document.getElementById(`spec-toggle-${cid}`)?.textContent || '',
        telemetry: document.getElementById('s04-telemetry')?.textContent || '',
        storedSpecKeys: Object.keys((JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}')).specimens || {}).length,
      }), demoted.cardId);

      t.equal(demotedCase.screen, 'S04_SPECIMEN_CASE', `[${t.viewport}] Demoted Daily Case link opens S04`);
      t.equal(demotedCase.unlockedAttr, 'true', `[${t.viewport}] Demoted Daily card renders unlocked Session Only preview`);
      t.equal(demotedCase.focusedId, `spec-toggle-${demoted.cardId}`, `[${t.viewport}] Demoted Daily Case link focuses spec-toggle-${demoted.cardId}`);
      t.expect(/Session Only/i.test(demotedCase.toggleText), `[${t.viewport}] Demoted Daily card displays Session Only`);
      t.expect(/0\/28 Collected · 0 Field-Assayed/.test(demotedCase.telemetry), `[${t.viewport}] Demoted Daily keeps 0/28 telemetry`);
      t.equal(demotedCase.storedSpecKeys, 0, `[${t.viewport}] Demoted Daily leaves storage.specimens empty`);
    },
  },
];

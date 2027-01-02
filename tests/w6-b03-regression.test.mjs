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
  {
    name: 'W6-S2-01: Desktop S10 keeps tray un-traced & non-dimmed (no unnamed Buried Specimen) and #btn-s10-inspect / toggle cascades S11 route cleanly (CD-WF6-28)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      const FORCED_4X4 = ['Qu', 'A', 'R', 'T', 'B', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'A', 'S', 'S'];
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        // Claim QUARTZ (earned Specimen) + PINE, leaving TONIC [3,7,10,9,12] buried
        window.__game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        window.__game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
      }, FORCED_4X4);
      await t.waitFrames(3);

      const s10Snap = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const rs = window.__game.getRenderStats();
        const stepLabels = [...document.querySelectorAll('#aria-grid-mount [role="gridcell"]')]
          .map((el) => el.getAttribute('aria-label') || '')
          .filter((lbl) => /Step \d+ of/.test(lbl));
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const r15 = m.cellRects[15];
        const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r15.x + r15.width * 0.24) * dpr)));
        const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r15.y + r15.height * 0.24) * dpr)));
        const px = ctx ? ctx.getImageData(sx, sy, 1, 1).data : [0, 0, 0, 0];
        const cell15Gray = 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2];
        return {
          screen: st.screen,
          assaySelectedWord: st.assaySelectedWord,
          assaySelectedPath: st.assaySelectedPath,
          rendererAssayPath: rs.assayPath,
          rendererIsAssay: rs.isAssay,
          overlayPathLen: rs.lastFrameRouteOverlay?.path?.length || 0,
          inspectLabel: document.getElementById('btn-s10-inspect-label')?.textContent || '',
          stepLabelsCount: stepLabels.length,
          cell15Gray,
        };
      });
      await t.shot('w6-s2-01-desktop-s10-untraced');

      t.equal(s10Snap.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Desktop settles into S10_ASSAY_BEAT1_2_SUMMARY');
      t.equal(s10Snap.inspectLabel, 'Trace Buried Specimen ✦', 'S10 preserves non-spoiler Buried Specimen CTA');
      t.equal(s10Snap.assaySelectedPath.length, 0, 'CD-WF6-28: S10 keeps assaySelectedPath empty');
      t.equal(s10Snap.rendererAssayPath.length, 0, 'CD-WF6-28: S10 renderer assayPath is empty (no unnamed Buried Specimen trace)');
      t.equal(s10Snap.rendererIsAssay, false, 'CD-WF6-28: S10 tray is non-dimmed');
      t.expect(s10Snap.cell15Gray >= 210, `CD-WF6-28: S10 cube renders bright non-dimmed clear quartz (gray=${s10Snap.cell15Gray.toFixed(1)} >= 210, not assay_dim ~152)`);
      t.equal(s10Snap.overlayPathLen, 0, 'S10 draws zero route overlay paths');
      t.equal(s10Snap.stepLabelsCount, 0, 'S10 ARIA grid leaks zero Buried Specimen steps');

      // 1. Plain #btn-assay-toggle (onAssayViewToggle) restores preselected route cascade immediately on S11
      await t.page.click('#btn-assay-toggle');
      await t.page.evaluate(() => { for (let i = 0; i < 4; i++) window.__game.step(200); });
      await t.waitFrames(2);
      const afterToggle = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        word: window.__game.getState().assaySelectedWord,
        path: window.__game.getRenderStats().assayPath,
        isAssay: window.__game.getRenderStats().isAssay,
      }));
      t.equal(afterToggle.screen, 'S11_ASSAY_BEAT3_FORENSICS', 'Toggle expands S11');
      t.equal(afterToggle.word, 'TONIC', 'Toggle keeps preselected word TONIC');
      t.equal(JSON.stringify(afterToggle.path), JSON.stringify([3, 7, 10, 9, 12]), 'CD-WF6-28: onAssayViewToggle restores TONIC path cascade');
      t.equal(afterToggle.isAssay, true, 'S11 dims tray around active path');

      // 2. Toggle back to S10 -> tray clears back to non-dimmed un-traced state
      await t.page.click('#btn-assay-toggle');
      await t.waitFrames(2);
      const backS10 = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        path: window.__game.getRenderStats().assayPath,
        isAssay: window.__game.getRenderStats().isAssay,
      }));
      t.equal(backS10.screen, 'S10_ASSAY_BEAT1_2_SUMMARY');
      t.equal(backS10.path.length, 0, 'Returning to S10 clears assayPath');
      t.equal(backS10.isAssay, false, 'Returning to S10 restores non-dimmed tray');

      // 3. Click #btn-s10-inspect ('Trace Buried Specimen ✦') -> S11 selects TONIC, shows def card, cascades [3,7,10,9,12]
      await t.page.click('#btn-s10-inspect');
      await t.page.evaluate(() => { for (let i = 0; i < 4; i++) window.__game.step(200); });
      await t.waitFrames(3);
      const s11Inspect = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        word: window.__game.getState().assaySelectedWord,
        path: window.__game.getRenderStats().assayPath,
        isAssay: window.__game.getRenderStats().isAssay,
        defVisible: !document.getElementById('assay-def-card')?.hasAttribute('hidden'),
        defWord: document.getElementById('assay-def-word')?.textContent || '',
        rowCurrent: document.getElementById('assay-row-TONIC')?.getAttribute('aria-current') || null,
      }));
      await t.shot('w6-s2-01-desktop-s11-inspect-tonic');

      t.equal(s11Inspect.screen, 'S11_ASSAY_BEAT3_FORENSICS', '#btn-s10-inspect transitions to S11');
      t.equal(s11Inspect.word, 'TONIC', '#btn-s10-inspect selects TONIC');
      t.equal(s11Inspect.defVisible, true, 'S11 displays definition card');
      t.equal(s11Inspect.defWord, 'TONIC', 'S11 definition card names TONIC');
      t.equal(s11Inspect.rowCurrent, 'true', 'TONIC row marked aria-current=true');
      t.equal(JSON.stringify(s11Inspect.path), JSON.stringify([3, 7, 10, 9, 12]), '#btn-s10-inspect cascades TONIC ordered step path');
      t.equal(s11Inspect.isAssay, true, 'S11 activates Assay dimming around TONIC path');
    },
  },
  {
    name: 'W6-S2-02: S11 shows cube-filter cue while unfiltered, desktop hover lifts Assay cubes, cube tap filters & Clear restores cue',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      const FORCED_4X4 = ['Qu', 'A', 'R', 'T', 'B', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'A', 'S', 'S'];
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
        });
        window.__game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        window.__game.act('selectAssayWord', 'QUARTZ');
        for (let i = 0; i < 4; i++) window.__game.step(200);
      }, FORCED_4X4);
      await t.waitFrames(3);

      const init = await t.page.evaluate(() => {
        const hint = document.getElementById('assay-hint-line');
        const hr = hint ? hint.getBoundingClientRect() : { height: 0 };
        const m = window.__game.getLayoutMetrics();
        const dimCell = [...document.querySelectorAll('#aria-grid-mount [role="gridcell"]')]
          .find((el) => /dimmed/i.test(el.getAttribute('aria-label') || ''));
        const dimIdx = dimCell ? Number(dimCell.getAttribute('data-logical-index')) : -1;
        const dimRect = dimCell ? dimCell.getBoundingClientRect() : null;
        return {
          screen: window.__game.getState().screen,
          selectedWord: window.__game.getState().assaySelectedWord,
          canFilter: m.canAssayCubeFilter,
          hintHidden: hint?.hasAttribute('hidden') ?? true,
          hintText: hint?.textContent || '',
          hintHeight: hr.height,
          dimIdx,
          dimLabel: dimCell?.getAttribute('aria-label') || '',
          dimCursor: dimCell ? getComputedStyle(dimCell).cursor : '',
          dimCenter: dimRect ? { x: dimRect.left + dimRect.width * 0.5, y: dimRect.top + dimRect.height * 0.5 } : null,
          howtoText: document.getElementById('rpanel-howto')?.textContent || '',
        };
      });

      t.equal(init.screen, 'S11_ASSAY_BEAT3_FORENSICS', `[${t.viewport}] Opened in S11`);
      t.equal(init.selectedWord, 'QUARTZ', `[${t.viewport}] Word QUARTZ is selected`);
      t.equal(init.canFilter, true, `[${t.viewport}] canAssayCubeFilter is true`);
      t.equal(init.hintHidden, false, `[${t.viewport}] S11 filter cue is visible while unfiltered with word selected`);
      t.expect(init.hintHeight >= 10, `[${t.viewport}] S11 filter cue has positive rendered height (${init.hintHeight}px)`);
      t.expect(/Tap any tray cube to filter words/i.test(init.hintText), `[${t.viewport}] Cue instructs tapping any tray cube ("${init.hintText}")`);
      t.expect(/filter words using this cube/i.test(init.dimLabel), `[${t.viewport}] ARIA dimmed cube uses updated wording ("${init.dimLabel}")`);
      t.equal(init.dimCursor, 'pointer', `[${t.viewport}] Assay cube exposes pointer cursor`);
      t.expect(/Assay Forensics, tap any tray cube to filter words/i.test(init.howtoText), `[${t.viewport}] #rpanel-howto documents Assay cube filter`);

      if (t.viewport === 'desktop' && init.dimCenter) {
        await t.page.mouse.move(init.dimCenter.x, init.dimCenter.y);
        await t.waitFrames(2);
        const hovered = await t.page.evaluate(() => window.__game.getRenderStats().hoverLogicalIndex);
        await t.shot('w6-s2-02-desktop-s11-hover-and-cue');
        t.equal(hovered, init.dimIdx, `[desktop] Hovering dimmed Assay cube ${init.dimIdx} updates renderer hoverLogicalIndex`);
      } else {
        await t.shot('w6-s2-02-mobile-s11-cue');
      }

      // Click/tap the dimmed cube -> activates NK-08 filter, shows #btn-nk08-clear, hides idle cue
      await t.page.click(`#aria-grid-mount [role="gridcell"][data-logical-index="${init.dimIdx}"]`);
      await t.waitFrames(2);
      const filtered = await t.page.evaluate(() => ({
        filterLetter: window.__game.getState().assayFilterLetter,
        clearHidden: document.getElementById('btn-nk08-clear')?.hasAttribute('hidden') ?? true,
        hintHidden: document.getElementById('assay-hint-line')?.hasAttribute('hidden') ?? false,
      }));
      t.expect(Boolean(filtered.filterLetter), `[${t.viewport}] Activating dimmed cube applies filter (${filtered.filterLetter})`);
      t.equal(filtered.clearHidden, false, `[${t.viewport}] #btn-nk08-clear is visible`);
      t.equal(filtered.hintHidden, true, `[${t.viewport}] Idle filter cue hides while filter chip is active`);

      // Click #btn-nk08-clear -> clears filter and restores idle cue
      await t.page.click('#btn-nk08-clear');
      await t.waitFrames(2);
      const cleared = await t.page.evaluate(() => ({
        filterLetter: window.__game.getState().assayFilterLetter,
        clearHidden: document.getElementById('btn-nk08-clear')?.hasAttribute('hidden') ?? false,
        hintHidden: document.getElementById('assay-hint-line')?.hasAttribute('hidden') ?? true,
        hintText: document.getElementById('assay-hint-line')?.textContent || '',
      }));
      t.equal(cleared.filterLetter, null, `[${t.viewport}] Clearing removes cube filter`);
      t.equal(cleared.clearHidden, true, `[${t.viewport}] #btn-nk08-clear hides`);
      t.equal(cleared.hintHidden, false, `[${t.viewport}] Clearing restores idle filter cue`);
      t.expect(/Tap any tray cube to filter words/i.test(cleared.hintText), `[${t.viewport}] Restored cue text matches`);
    },
  },
  {
    name: 'W6-S2-03: S11 Contested Specimen definition badge renders untruncated (scrollWidth <= clientWidth) with net-first ✕ 0 at 100%, 115% & 130% scale across desktop and mobile',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      const FORCED_4X4 = ['Qu', 'A', 'R', 'T', 'B', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'A', 'S', 'S'];
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'vance', ruleset: 'quartz', durationSec: 180, seed: 1,
        });
        // Claim QUARTZ (19 gross, contested with Vance) + PINE (9 clear)
        window.__game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        window.__game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 6; i++) window.__game.step(200);
        window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        window.__game.act('selectAssayTab', 'finds');
        window.__game.act('selectAssayWord', 'QUARTZ');
        for (let i = 0; i < 4; i++) window.__game.step(200);
      }, FORCED_4X4);
      await t.waitFrames(3);

      const cases = t.viewport === 'desktop'
        ? [
            { label: '1280x800@100', width: 1280, height: 800, scale: 1.0, shot: 'w6-s2-03-desktop-s11-contested-100' },
            { label: '1280x800@115', width: 1280, height: 800, scale: 1.15, shot: null },
            { label: '1280x800@130', width: 1280, height: 800, scale: 1.3, shot: 'w6-s2-03-desktop-s11-contested-130' },
            { label: '1024x720@130', width: 1024, height: 720, scale: 1.3, shot: null },
          ]
        : [
            { label: '390x844@100', width: 390, height: 844, scale: 1.0, shot: 'w6-s2-03-mobile-s11-contested-100' },
            { label: '390x844@130', width: 390, height: 844, scale: 1.3, shot: null },
            { label: '320x780@100', width: 320, height: 780, scale: 1.0, shot: null },
          ];

      for (const c of cases) {
        await t.page.setViewportSize({ width: c.width, height: c.height });
        await t.page.evaluate((sc) => {
          window.__game.act('setUiScale', sc);
          window.dispatchEvent(new Event('resize'));
        }, c.scale);
        await t.waitFrames(3);

        const m = await t.page.evaluate(() => {
          const badge = document.getElementById('assay-def-badge');
          const btn = document.getElementById('btn-assay-wordcheck');
          const card = document.getElementById('assay-def-card');
          const bRect = badge.getBoundingClientRect();
          const btnRect = btn.getBoundingClientRect();
          const cs = getComputedStyle(badge);
          const overlapX = Math.max(0, Math.min(bRect.right, btnRect.right) - Math.max(bRect.left, btnRect.left));
          const overlapY = Math.max(0, Math.min(bRect.bottom, btnRect.bottom) - Math.max(bRect.top, btnRect.top));
          return {
            cardDisplay: getComputedStyle(card).display,
            text: badge.textContent || '',
            scrollWidth: badge.scrollWidth,
            clientWidth: badge.clientWidth,
            whiteSpace: cs.whiteSpace,
            textOverflow: cs.textOverflow,
            badgeW: bRect.width,
            badgeH: bRect.height,
            btnW: btnRect.width,
            btnH: btnRect.height,
            overlapArea: overlapX * overlapY,
          };
        });

        if (c.shot) await t.shot(c.shot);

        t.equal(m.cardDisplay !== 'none', true, `[${c.label}] #assay-def-card is visible`);
        t.equal(m.text, '✦ Specimen · Contested ✕ 0 (19 gross)', `[${c.label}] Badge renders complete net-first Contested Specimen text`);
        t.expect(m.scrollWidth <= m.clientWidth + 1, `[${c.label}] Zero horizontal truncation (scrollWidth=${m.scrollWidth} <= clientWidth=${m.clientWidth})`);
        t.equal(m.whiteSpace, 'normal', `[${c.label}] Badge wraps cleanly (white-space: normal)`);
        t.equal(m.textOverflow !== 'ellipsis', true, `[${c.label}] Badge never ellipsizes (text-overflow=${m.textOverflow})`);
        t.expect(m.btnW >= 44 && m.btnH >= 44, `[${c.label}] #btn-assay-wordcheck stays >=44x44px (${m.btnW.toFixed(1)}x${m.btnH.toFixed(1)})`);
        t.equal(m.overlapArea, 0, `[${c.label}] Zero overlap between #assay-def-badge and #btn-assay-wordcheck`);
      }
    },
  },
];

// W4-B05 (W5-P-N04) Browser Regression: Returning from Specimen Case and Word Lookup
// preserves and truthfully re-evaluates the single suggested Next Dig continuation across
// Solo and Rival wins without re-settling, changing score/save, or minting a new hosted
// score runId, and hosts optional Next Dig advice inside scrollable #assay-summary on
// compact layouts so S11 inspection exposes its first complete row unobstructed.

async function mountHostedFrame(page, childUrl) {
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
  await page.waitForFunction(() => window.__msgs.some((m) => m.data.type === 'hello'));
  await page.evaluate(() => {
    document.getElementById('game-frame').contentWindow.postMessage(
      { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
      location.origin,
    );
  });
  await child.waitForFunction(() => !document.getElementById('btn-high-scores').hidden);
  return { child, frame: page.frameLocator('#game-frame') };
}

async function claimRealWords(child, maxWords = 1) {
  return child.evaluate((limit) => {
    const st = window.__game.getState();
    const g = st.gridSize;
    const faces = st.faces || [];
    const adj = (a, b) => {
      const ar = Math.floor(a / g), ac = a % g, br = Math.floor(b / g), bc = b % g;
      return a !== b && Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1;
    };
    const used = new Uint8Array(g * g);
    const seen = new Set(st.foundWords || []);
    const path = [];
    let count = st.foundWords.length;
    function dfs(idx, depth, word) {
      if (count >= limit) return;
      used[idx] = 1;
      path.push(idx);
      const nextWord = word + String(faces[idx] || '').toUpperCase();
      if (depth >= 3 && !seen.has(nextWord)) {
        seen.add(nextWord);
        window.__game.act('tracePath', { path: [...path], submit: true });
        count = window.__game.getState().foundWords.length;
      }
      if (depth < 5 && count < limit) {
        for (let nxt = 0; nxt < g * g; nxt++) {
          if (!used[nxt] && adj(idx, nxt)) dfs(nxt, depth + 1, nextWord);
          if (count >= limit) break;
        }
      }
      path.pop();
      used[idx] = 0;
    }
    for (let i = 0; i < g * g && count < limit; i++) dfs(i, 1, '');
    const end = window.__game.getState();
    return { found: end.foundWords, score: end.score };
  }, maxWords);
}

export const tests = [
  {
    name: 'W5-P-N04 assay-next-dig-return: Case & Lookup returns preserve/update single Next Dig, keep score/runId/focus, and place compact advice in Summary',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      const baseUrl = t.page.url();
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      const { child, frame } = await mountHostedFrame(t.page, baseUrl);

      // 1. Real non-synthetic Solo 4x4 -> claim a word -> finish to Assay Summary
      await child.evaluate(() => {
        window.__game.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      });
      const soloClaim = await claimRealWords(child, 3);
      t.expect(soloClaim.found.length >= 1 && soloClaim.score > 0, `[${t.viewport}] Solo claimed real words (${soloClaim.found.join(',')}, score=${soloClaim.score})`);
      await child.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
        window.__game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      });
      await t.waitFrames(2);

      const soloBefore = await child.evaluate(() => {
        const card = document.getElementById('assay-next-dig');
        const r = card.getBoundingClientRect();
        return {
          screen: window.__game.getState().screen,
          score: window.__game.getState().score,
          selected: window.__game.getState().assaySelectedWord,
          hidden: card.hasAttribute('hidden'),
          height: Math.round(r.height),
          label: document.getElementById('btn-next-dig-label').textContent.trim(),
          count: document.querySelectorAll('#btn-next-dig').length,
          saveRaw: localStorage.getItem('hsg_word_grid_save_v1'),
        };
      });
      t.equal(soloBefore.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `[${t.viewport}] Solo on S10 Summary`);
      t.equal(soloBefore.hidden, false, `[${t.viewport}] Solo Summary shows Daily Dig suggestion`);
      t.expect(soloBefore.height >= 44, `[${t.viewport}] Next Dig card >= 44px (${soloBefore.height}px)`);
      t.equal(soloBefore.label, 'Daily Dig', `[${t.viewport}] Solo suggests Daily Dig`);
      t.equal(soloBefore.count, 1, `[${t.viewport}] exactly one #btn-next-dig action`);

      // Capture initial hosted score runId (verify 0 automatic shares)
      t.equal(await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length), 0, `[${t.viewport}] zero automatic score share on finish`);
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 1);
      const soloShare1 = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').at(-1).data);
      t.expect(Boolean(soloShare1.runId) && soloShare1.value === soloBefore.score, `[${t.viewport}] hosted share emits runId (${soloShare1.runId}) & exact score`);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });

      // Open & close Specimen Case -> Next Dig restored on Summary without altering save/score/selectedWord
      await child.evaluate(() => {
        const b = document.getElementById('btn-assay-open-case');
        b.removeAttribute('hidden');
        b.focus();
      });
      await frame.locator('#btn-assay-open-case').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE');
      t.equal(await child.evaluate(() => document.getElementById('assay-next-dig').hasAttribute('hidden')), true, `[${t.viewport}] Case sheet hides Next Dig while open`);
      await frame.locator('#btn-s04-back').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      await t.waitFrames(2);

      const afterCase = await child.evaluate(() => {
        const card = document.getElementById('assay-next-dig');
        const r = card.getBoundingClientRect();
        return {
          hidden: card.hasAttribute('hidden'),
          height: Math.round(r.height),
          label: document.getElementById('btn-next-dig-label').textContent.trim(),
          count: document.querySelectorAll('#btn-next-dig').length,
          score: window.__game.getState().score,
          selected: window.__game.getState().assaySelectedWord,
          focusedId: document.activeElement?.id || '',
          saveRaw: localStorage.getItem('hsg_word_grid_save_v1'),
        };
      });
      t.equal(afterCase.hidden, false, `[${t.viewport}] Returning from Case restores Next Dig on Summary`);
      t.expect(afterCase.height >= 44, `[${t.viewport}] Restored Next Dig height >= 44px (${afterCase.height}px)`);
      t.equal(afterCase.label, 'Daily Dig', `[${t.viewport}] Next Dig label stays Daily Dig`);
      t.equal(afterCase.count, 1, `[${t.viewport}] zero duplicate #btn-next-dig after Case return`);
      t.equal(afterCase.score, soloBefore.score, `[${t.viewport}] score preserved`);
      t.equal(afterCase.selected, soloBefore.selected, `[${t.viewport}] selected word preserved`);
      t.equal(afterCase.focusedId, 'btn-assay-open-case', `[${t.viewport}] focus returns to Case opener`);
      t.equal(afterCase.saveRaw, soloBefore.saveRaw, `[${t.viewport}] save bytes untouched after Case return`);
      await t.shot('w4-b05-solo-after-case');

      // Open & close Word Lookup from S11 -> restores Next Dig, selected word & opener focus
      await child.evaluate((w) => {
        window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        window.__game.act('selectAssayWord', w);
      }, soloClaim.found[0]);
      await t.waitFrames(2);
      const lookupId = await child.evaluate(() => {
        const btn = document.getElementById('btn-assay-wordcheck');
        const visible = btn && getComputedStyle(document.getElementById('assay-def-card')).display !== 'none';
        return visible ? 'btn-assay-wordcheck' : 'btn-assay-wordcheck-mini';
      });
      await frame.locator(`#${lookupId}`).click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S13_WORD_CHECK');
      await frame.locator('#btn-s13-close').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S11_ASSAY_BEAT3_FORENSICS');
      await t.waitFrames(2);
      const afterLookup = await child.evaluate(() => ({
        hidden: document.getElementById('assay-next-dig').hasAttribute('hidden'),
        selected: window.__game.getState().assaySelectedWord,
        focusedId: document.activeElement?.id || '',
      }));
      t.equal(afterLookup.hidden, false, `[${t.viewport}] Returning from Lookup restores Next Dig on non-compact S11`);
      t.equal(afterLookup.selected, soloClaim.found[0], `[${t.viewport}] Lookup return preserves selected row`);
      t.equal(afterLookup.focusedId, lookupId, `[${t.viewport}] Lookup return restores opener focus`);

      // Return to S10 and confirm zero automatic share + identical runId
      await child.evaluate(() => window.__game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY'));
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length), 1, `[${t.viewport}] zero automatic share after Case+Lookup`);
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction(() => window.__msgs.filter((m) => m.data.type === 'share').length === 2);
      const soloShare2 = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').at(-1).data);
      t.equal(soloShare2.runId, soloShare1.runId, `[${t.viewport}] identical runId after Case & Lookup returns`);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });

      // 2. Changed Daily status while away in Case -> updates truthfully from Daily Dig to Try 5x5
      await frame.locator('#btn-assay-open-case').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE');
      await child.evaluate(() => {
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const raw = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1'));
        raw.daily_official[today] = { date: today, ruleset: 'quartz', score: 50, rank: 'seam', words: 6, completedAt: Date.now() };
        localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify(raw));
      });
      await frame.locator('#btn-s04-back').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      await t.waitFrames(2);

      const afterDailyDone = await child.evaluate(() => ({
        hidden: document.getElementById('assay-next-dig').hasAttribute('hidden'),
        label: document.getElementById('btn-next-dig-label').textContent.trim(),
        count: document.querySelectorAll('#btn-next-dig').length,
      }));
      t.equal(afterDailyDone.hidden, false, `[${t.viewport}] Updated Next Dig visible after Daily status changes`);
      t.equal(afterDailyDone.label, 'Try 5×5', `[${t.viewport}] Completed Daily updates suggestion truthfully to Try 5x5`);
      t.equal(afterDailyDone.count, 1, `[${t.viewport}] single Next Dig action after update`);
      await t.shot('w4-b05-daily-changed-try5x5');

      // Use updated Try 5x5 suggestion -> launches 5x5 Solo
      await frame.locator('#btn-next-dig').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      t.equal(await child.evaluate(() => window.__game.getState().gridSize), 5, `[${t.viewport}] clicking updated Next Dig launches 5x5 Solo`);

      // 3. Real non-synthetic Rival win -> Next Rival survives Case & Lookup + compact layout checks
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(2);
      }
      // Beat Boone cleanly on a real non-synthetic 4x4 board
      await child.evaluate(() => {
        window.__game.act('startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
      });
      await claimRealWords(child, 80);
      await child.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 16; i++) window.__game.step(200);
      });
      await t.waitFrames(2);

      const rivalInit = await child.evaluate(() => {
        const card = document.getElementById('assay-next-dig');
        const summary = document.getElementById('assay-summary');
        const st = window.__game.getState();
        return {
          screen: st.screen,
          outcome: st.rivalSettlement?.outcome || null,
          netScore: st.rivalSettlement?.playerNetScore ?? null,
          hidden: card.hasAttribute('hidden'),
          inSummary: summary.contains(card),
          label: document.getElementById('btn-next-dig-label').textContent.trim(),
          text: document.getElementById('next-dig-text').textContent.trim(),
          saveRaw: localStorage.getItem('hsg_word_grid_save_v1'),
        };
      });
      t.equal(rivalInit.outcome, 'win', `[${t.viewport}] real Rival round produces a win vs Boone`);
      t.equal(rivalInit.hidden, false, `[${t.viewport}] Rival win Summary shows Next Rival`);
      t.equal(rivalInit.label, 'Next Rival', `[${t.viewport}] Rival win suggests Next Rival`);
      t.expect(/Nora Holloway/.test(rivalInit.text), `[${t.viewport}] Next Rival names Tier 2 Nora Holloway`);
      if (t.viewport === 'mobile') {
        t.equal(rivalInit.inSummary, true, '[mobile 320x568] Next Rival advice is hosted inside scrollable #assay-summary');
      }

      // Capture Rival runId before Case & Lookup
      const shareCountPreRival = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length);
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction((n) => window.__msgs.filter((m) => m.data.type === 'share').length === n, shareCountPreRival + 1);
      const rivalShare1 = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').at(-1).data);
      t.equal(rivalShare1.board, 'rival', `[${t.viewport}] hosted share board is rival`);
      t.equal(rivalShare1.value, rivalInit.netScore, `[${t.viewport}] hosted share value equals playerNetScore`);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });

      // Open & close Case and Lookup in turn
      await child.evaluate(() => window.__game.act('openSpecimenCase', { returnFocusId: 'assay-heading' }));
      await child.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE');
      await frame.locator('#btn-s04-back').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      await child.evaluate(() => window.__game.act('openWordCheck', { word: '', returnFocusId: 'btn-assay-wordcheck-mini' }));
      await child.waitForFunction(() => window.__game.getState().screen === 'S13_WORD_CHECK');
      await frame.locator('#btn-s13-close').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY');
      await t.waitFrames(2);

      const rivalAfter = await child.evaluate(() => {
        const card = document.getElementById('assay-next-dig');
        const summary = document.getElementById('assay-summary');
        card.scrollIntoView({ block: 'nearest' });
        const r = card.getBoundingClientRect();
        return {
          hidden: card.hasAttribute('hidden'),
          inSummary: summary.contains(card),
          height: Math.round(r.height),
          label: document.getElementById('btn-next-dig-label').textContent.trim(),
          count: document.querySelectorAll('#btn-next-dig').length,
          saveRaw: localStorage.getItem('hsg_word_grid_save_v1'),
        };
      });
      t.equal(rivalAfter.hidden, false, `[${t.viewport}] Next Rival remains visible after Case & Lookup returns`);
      t.expect(rivalAfter.height >= 44, `[${t.viewport}] Next Rival card height >= 44px (${rivalAfter.height}px)`);
      t.equal(rivalAfter.label, 'Next Rival', `[${t.viewport}] Next Rival label unchanged`);
      t.equal(rivalAfter.count, 1, `[${t.viewport}] single Next Rival action`);
      t.equal(rivalAfter.saveRaw, rivalInit.saveRaw, `[${t.viewport}] Rival save untouched`);
      t.equal(await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').length), shareCountPreRival + 1, `[${t.viewport}] zero automatic Rival share on return`);

      // Verify identical Rival runId on explicit re-share
      await frame.locator('#btn-share-score').click();
      await t.page.waitForFunction((n) => window.__msgs.filter((m) => m.data.type === 'share').length === n, shareCountPreRival + 2);
      const rivalShare2 = await t.page.evaluate(() => window.__msgs.filter((m) => m.data.type === 'share').at(-1).data);
      t.equal(rivalShare2.runId, rivalShare1.runId, `[${t.viewport}] Rival return preserves identical runId`);
      await t.page.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' }, location.origin);
      });
      await t.shot(t.viewport === 'mobile' ? 'w4-b05-compact-rival-summary' : 'w4-b05-rival-after-ref');

      // On compact layouts (320x568 portrait AND 568x320 landscape), S11 hides Next Dig inside Summary and exposes first complete row
      if (t.viewport === 'mobile') {
        for (const [vw, vh, tag] of [[320, 568, '320x568'], [568, 320, '568x320']]) {
          await t.page.setViewportSize({ width: vw, height: vh });
          await child.evaluate(() => {
            window.dispatchEvent(new Event('resize'));
            window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
            window.__game.act('selectAssayTab', 'all');
          });
          await t.waitFrames(2);
          const compactS11 = await child.evaluate(() => {
            const card = document.getElementById('assay-next-dig');
            const summary = document.getElementById('assay-summary');
            const list = document.getElementById('assay-word-list');
            const row = list.querySelector('.assay-word-row');
            const lr = list.getBoundingClientRect();
            const rr = row ? row.getBoundingClientRect() : null;
            return {
              nextInSummary: summary.contains(card),
              nextHidden: card.hasAttribute('hidden'),
              listH: Math.round(lr.height),
              rowH: rr ? Math.round(rr.height) : 0,
              firstRowExposed: Boolean(rr && rr.height >= 44 && rr.top >= lr.top - 1 && rr.bottom <= lr.bottom + 1),
              overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
          });
          t.equal(compactS11.nextInSummary, true, `[${tag}] Next Dig resides inside #assay-summary`);
          t.equal(compactS11.nextHidden, true, `[${tag}] S11 hides Next Dig so inspection stays unobstructed`);
          t.equal(compactS11.firstRowExposed, true, `[${tag}] S11 exposes first complete >=44px row (listH=${compactS11.listH}, rowH=${compactS11.rowH})`);
          t.equal(compactS11.overflowX, false, `[${tag}] zero horizontal overflow`);
          if (tag === '320x568') await t.shot('w4-b05-compact-s11-first-row');
        }
        await t.page.setViewportSize({ width: 320, height: 568 });
        await child.evaluate(() => {
          window.dispatchEvent(new Event('resize'));
          window.__game.act('toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
          document.getElementById('assay-next-dig').scrollIntoView({ block: 'nearest' });
        });
        await t.waitFrames(2);
      }

      // Use Next Rival -> launches directly into S07 against Holloway
      await frame.locator('#btn-next-dig').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      const nextRivalSt = await child.evaluate(() => ({ mode: window.__game.getState().mode, rivalId: window.__game.getState().rivalId }));
      t.equal(nextRivalSt.mode, 'rival', `[${t.viewport}] Next Rival launches Rival mode`);
      t.equal(nextRivalSt.rivalId, 'holloway', `[${t.viewport}] Next Rival advances to Tier 2 holloway`);
    },
  },
];

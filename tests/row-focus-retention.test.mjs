// W3-B05 (W5-S2-14 + merged W5-S5-08) Browser Regression:
// Retain keyboard focus, DOM identity, and scroll position when activating Assay rows
// and expanding/collapsing Specimen cards; verify inset unclipped focus rings,
// direct earned Field Note links (QUARTZ -> AR-GQ-01, PINE -> AR-OF-01) with exact return
// focus, nested Word Check restoration, Show All continuation, and empty Finds clearance.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W5-S2-14 / W5-S5-08 row-focus-retention: Assay row & Specimen card expand preserve DOM node, focus, scroll, inset ring, and Field Note round-trip',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t.page);

      // 1. Finish round claiming QUARTZ (Geology AR-GQ-01), PINE (Forest AR-OF-01), and NEAR
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (+19)
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE (+9)
        __game.act('tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (+6)
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('selectAssayTab', 'all');
      }, TRIAL_FACES);
      await t.waitFrames(2);

      // 2. Scroll the Assay word list, focus a scrolled row, and activate it with real keyboard Enter
      const beforeRow = await t.page.evaluate(() => {
        const list = document.getElementById('assay-word-list');
        const rows = [...list.querySelectorAll('[data-word]')];
        const target = document.getElementById('assay-row-PINE') || rows[Math.min(12, rows.length - 1)];
        list.scrollTop = Math.max(0, target.offsetTop - 40);
        target.focus();
        window.__w5RowRef = target;
        document.getElementById('sr-live-polite').textContent = '';
        return {
          word: target.getAttribute('data-word'),
          scrollTop: list.scrollTop,
          rowCount: rows.length,
        };
      });
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      await t.page.evaluate(() => { __game.step(200); __game.step(200); });

      const afterRow = await t.page.evaluate(() => {
        const list = document.getElementById('assay-word-list');
        const active = document.activeElement;
        const row = window.__w5RowRef;
        const cs = active ? getComputedStyle(active) : null;
        const lr = list.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        return {
          sameNode: active === row,
          connected: row.isConnected,
          ariaCurrent: row.getAttribute('aria-current'),
          selectedWord: __game.getState().assaySelectedWord,
          scrollTop: list.scrollTop,
          visibleInList: rr.top >= lr.top - 2 && rr.bottom <= lr.bottom + 2,
          outlineOffset: cs ? parseFloat(cs.outlineOffset) : 0,
          outlineWidth: cs ? parseFloat(cs.outlineWidth) : 0,
          polite: document.getElementById('sr-live-polite').textContent.trim(),
        };
      });
      t.equal(afterRow.sameNode, true, `${t.viewport}: Enter on Assay row keeps exact same focused DOM node`);
      t.equal(afterRow.connected, true, `${t.viewport}: Assay row stays connected`);
      t.equal(afterRow.ariaCurrent, 'true', `${t.viewport}: Assay row marks aria-current=true`);
      t.equal(afterRow.selectedWord, beforeRow.word, `${t.viewport}: tray selection updates to ${beforeRow.word}`);
      t.equal(afterRow.visibleInList, true, `${t.viewport}: active Assay row stays visible inside list viewport`);
      t.expect(afterRow.outlineOffset <= -2, `${t.viewport}: Assay row uses inset focus ring (outlineOffset=${afterRow.outlineOffset})`);
      t.expect(afterRow.outlineWidth >= 2, `${t.viewport}: Assay row shows visible keyboard focus ring (outlineWidth=${afterRow.outlineWidth})`);
      t.expect(new RegExp(beforeRow.word, 'i').test(afterRow.polite), `${t.viewport}: Assay row activation announces word politely ("${afterRow.polite}")`);

      await t.shot(`w3-b05-assay-row-focus-${t.viewport}`, { wait: false });

      // 3. Earned PINE Field Note button in #assay-def-card opens Forest AR-OF-01 expanded & focused
      await t.page.waitForFunction(() => Boolean(document.getElementById('btn-assay-def-note')));
      const pineScrollBefore = await t.page.evaluate(() => {
        const list = document.getElementById('assay-word-list');
        const btn = document.getElementById('btn-assay-def-note');
        btn.focus();
        return { scrollTop: list.scrollTop, text: btn.textContent.trim() };
      });
      t.expect(/East-West Ouachita Ridges/i.test(pineScrollBefore.text), `${t.viewport}: PINE Field Note names approved title ("${pineScrollBefore.text}")`);
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);

      // 4. Inside Specimen Case, collapse & re-expand AR-OF-01 with keyboard Space -> exact same DOM node, scrollTop preserved, inset ring unclipped
      const specSetup = await t.page.evaluate(() => {
        const body = document.getElementById('specimen-case-body');
        const tog = document.getElementById('spec-toggle-AR-OF-01');
        window.__w5SpecRef = tog;
        return {
          screen: __game.getState().screen,
          tray: document.querySelector('#s04-tray-tabs [aria-selected="true"]')?.getAttribute('data-tray') || null,
          focusedId: document.activeElement?.id || null,
          expanded: tog?.getAttribute('aria-expanded'),
          scrollTop: body.scrollTop,
        };
      });
      t.equal(specSetup.screen, 'S04_SPECIMEN_CASE', `${t.viewport}: PINE Field Note opens Specimen Case`);
      t.equal(specSetup.tray, 'forest', `${t.viewport}: PINE opens Forest tray`);
      t.equal(specSetup.focusedId, 'spec-toggle-AR-OF-01', `${t.viewport}: AR-OF-01 toggle focused on arrival`);
      t.equal(specSetup.expanded, 'true', `${t.viewport}: AR-OF-01 expanded on arrival`);

      // Collapse with Space
      await t.page.keyboard.press('Space');
      await t.waitFrames(1);
      const specCollapsed = await t.page.evaluate(() => {
        const body = document.getElementById('specimen-case-body');
        const tog = window.__w5SpecRef;
        const det = document.getElementById('spec-detail-AR-OF-01');
        return {
          sameNode: document.activeElement === tog,
          connected: tog.isConnected,
          expanded: tog.getAttribute('aria-expanded'),
          detailHidden: det.hidden,
          scrollTop: body.scrollTop,
        };
      });
      t.equal(specCollapsed.sameNode, true, `${t.viewport}: Space collapse keeps exact same Specimen toggle DOM node`);
      t.equal(specCollapsed.connected, true, `${t.viewport}: Specimen toggle remains connected on collapse`);
      t.equal(specCollapsed.expanded, 'false', `${t.viewport}: aria-expanded flips to false in place`);
      t.equal(specCollapsed.detailHidden, true, `${t.viewport}: detail panel hides in place`);
      t.expect(Math.abs(specCollapsed.scrollTop - specSetup.scrollTop) <= 4, `${t.viewport}: Specimen scrollTop preserved on collapse (${specSetup.scrollTop} -> ${specCollapsed.scrollTop})`);

      // Re-expand with Enter
      await t.page.keyboard.press('Enter');
      await t.waitFrames(1);
      const specReexpanded = await t.page.evaluate(() => {
        const tog = window.__w5SpecRef;
        const det = document.getElementById('spec-detail-AR-OF-01');
        const cs = getComputedStyle(tog);
        return {
          sameNode: document.activeElement === tog,
          expanded: tog.getAttribute('aria-expanded'),
          detailHidden: det.hidden,
          outlineOffset: parseFloat(cs.outlineOffset),
          outlineWidth: parseFloat(cs.outlineWidth),
        };
      });
      t.equal(specReexpanded.sameNode, true, `${t.viewport}: Enter re-expand keeps exact same Specimen toggle DOM node`);
      t.equal(specReexpanded.expanded, 'true', `${t.viewport}: aria-expanded flips back to true in place`);
      t.equal(specReexpanded.detailHidden, false, `${t.viewport}: detail panel reveals in place`);
      t.expect(specReexpanded.outlineOffset <= -2, `${t.viewport}: Specimen toggle uses inset focus ring (outlineOffset=${specReexpanded.outlineOffset})`);
      t.expect(specReexpanded.outlineWidth >= 2, `${t.viewport}: Specimen toggle shows visible focus ring (outlineWidth=${specReexpanded.outlineWidth})`);

      await t.shot(`w3-b05-specimen-expand-focus-${t.viewport}`, { wait: false });

      // 5. Escape returns to S11 Forensics restoring focus to #btn-assay-def-note, PINE selection, scrollTop, and immutable score 34
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const afterBack = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        selectedWord: __game.getState().assaySelectedWord,
        focusedId: document.activeElement?.id || null,
        scrollTop: document.getElementById('assay-word-list').scrollTop,
        score: __game.getState().score,
      }));
      t.equal(afterBack.screen, 'S11_ASSAY_BEAT3_FORENSICS', `${t.viewport}: Escape returns to Assay Forensics`);
      t.equal(afterBack.selectedWord, 'PINE', `${t.viewport}: PINE selection preserved`);
      t.equal(afterBack.focusedId, 'btn-assay-def-note', `${t.viewport}: Escape restores focus to #btn-assay-def-note`);
      t.expect(Math.abs(afterBack.scrollTop - pineScrollBefore.scrollTop) <= 4, `${t.viewport}: Escape restores Assay list scrollTop`);
      t.equal(afterBack.score, 34, `${t.viewport}: score remains immutable at 34`);

      // 6. Select QUARTZ row -> earned Field Note opens Geology AR-GQ-01 expanded & focused -> Back restores focus
      await t.page.evaluate(() => {
        const q = document.getElementById('assay-row-QUARTZ');
        q.focus();
      });
      await t.page.keyboard.press('Space');
      await t.waitFrames(2);
      await t.page.waitForFunction(() => /Clear Mount Ida Quartz/i.test(document.getElementById('btn-assay-def-note')?.textContent || ''));
      await t.page.click('#btn-assay-def-note');
      await t.waitFrames(2);
      const qCase = await t.page.evaluate(() => ({
        tray: document.querySelector('#s04-tray-tabs [aria-selected="true"]')?.getAttribute('data-tray') || null,
        focusedId: document.activeElement?.id || null,
        expanded: document.getElementById('spec-toggle-AR-GQ-01')?.getAttribute('aria-expanded'),
      }));
      t.equal(qCase.tray, 'geology', `${t.viewport}: QUARTZ Field Note opens Geology tray`);
      t.equal(qCase.focusedId, 'spec-toggle-AR-GQ-01', `${t.viewport}: QUARTZ focuses AR-GQ-01`);
      t.equal(qCase.expanded, 'true', `${t.viewport}: QUARTZ expands AR-GQ-01`);
      await t.page.click('#btn-s04-back');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => document.activeElement?.id || null), 'btn-assay-def-note', `${t.viewport}: Back from Geology restores focus to QUARTZ Field Note`);

      // 7. Nested Word Check from Forensics restores selection, focus, and scroll on Escape
      const wcBtnId = await t.page.evaluate(() => {
        const main = document.getElementById('btn-assay-wordcheck');
        const vis = main && main.offsetParent !== null;
        const id = vis ? 'btn-assay-wordcheck' : 'btn-assay-wordcheck-mini';
        document.getElementById(id).focus();
        return id;
      });
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => __game.getState().screen), 'S13_WORD_CHECK', `${t.viewport}: Word Check opens from Forensics`);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const afterWc = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        selectedWord: __game.getState().assaySelectedWord,
        focusedId: document.activeElement?.id || null,
      }));
      t.equal(afterWc.screen, 'S11_ASSAY_BEAT3_FORENSICS', `${t.viewport}: Escape closes Word Check back to Forensics`);
      t.equal(afterWc.selectedWord, 'QUARTZ', `${t.viewport}: Word Check return preserves QUARTZ selection`);
      t.equal(afterWc.focusedId, wcBtnId, `${t.viewport}: Word Check return restores opener focus`);

      // 8. Show All pagination preserves keyboard continuity onto item #121 (if board has > 120 words)
      const hasMore = await t.page.evaluate(() => {
        const more = document.getElementById('btn-assay-show-all');
        if (!more) return false;
        more.scrollIntoView({ block: 'center' });
        more.focus();
        return true;
      });
      if (hasMore) {
        await t.page.keyboard.press('Enter');
        await t.waitFrames(2);
        const afterMore = await t.page.evaluate(() => {
          const list = document.getElementById('assay-word-list');
          const rows = [...list.querySelectorAll('[data-word]')];
          const active = document.activeElement;
          return {
            connected: Boolean(active?.isConnected),
            index: rows.indexOf(active),
            total: rows.length,
          };
        });
        t.equal(afterMore.connected, true, `${t.viewport}: Show All keeps focus connected`);
        t.equal(afterMore.index, 120, `${t.viewport}: Show All advances focus cleanly to newly revealed row #121 (index 120)`);
      }

      // 9. Empty Finds state clears highlighted path and focuses empty-state CTA cleanly
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('selectAssayTab', 'finds');
      }, ['K', 'A', 'T', 'Z', 'C', 'O', 'P', 'X', 'M', 'U', 'D', 'J', 'F', 'I', 'G', 'V']);
      await t.waitFrames(2);
      const emptyFinds = await t.page.evaluate(() => ({
        word: __game.getState().assaySelectedWord,
        pathLen: __game.getState().assaySelectedPath.length,
        hasCta: Boolean(document.querySelector('#assay-word-list button[id^="btn-assay-empty-"]')),
      }));
      t.equal(emptyFinds.word, null, `${t.viewport}: empty Finds clears selected word`);
      t.equal(emptyFinds.pathLen, 0, `${t.viewport}: empty Finds clears tray path`);
      t.equal(emptyFinds.hasCta, true, `${t.viewport}: empty Finds shows recovery CTA`);
    },
  },
];

// W5-B03 Browser Regression Suite:
// - W6-S5-01: S11 Assay definition card >=44px #btn-assay-def-note & unclipped desktop/mobile definitions
// - (W6-P-N01 and W6-P-N02 tests appended in their respective atomic commits)

const FACES_3SPEC = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await t.game('act', 'freezeFx', true);
  await t.game('act', 'setMotion', 'reduced');
}

export const tests = [
  {
    name: 'W6-S5-01: S11 #btn-assay-def-note >= 44x44px, zero small[] controls, unclipped 2-line QUARTZ gloss at 100%/115%, >=4 list rows & Specimen Case round-trip',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      // Finish 4x4 Solo round claiming QUARTZ (AR-GQ-01) and PINE (AR-OF-01), open S11 Forensics on QUARTZ
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 6; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('selectAssayTab', 'all');
        __game.act('selectAssayWord', 'QUARTZ');
      }, FACES_3SPEC);

      await t.page.waitForFunction(() => {
        const b = document.getElementById('assay-def-body')?.textContent || '';
        return /silicon dioxide/i.test(b) && Boolean(document.getElementById('btn-assay-def-note'));
      });
      await t.waitFrames(2);

      const scales = isDesktop ? [1, 1.15] : [1];
      for (const sc of scales) {
        await t.game('act', 'setUiScale', sc);
        await t.waitFrames(2);
        const tag = `${t.viewport}@${Math.round(sc * 100)}%`;

        const m = await t.page.evaluate(() => {
          const card = document.getElementById('assay-def-card');
          const body = document.getElementById('assay-def-body');
          const gloss = body?.querySelector('.assay-def-card__gloss');
          const note = document.getElementById('btn-assay-def-note');
          const wc = document.getElementById('btn-assay-wordcheck');
          const list = document.getElementById('assay-word-list');
          const replay = document.getElementById('assay-replay-bar');
          const cardR = card.getBoundingClientRect();
          const glossR = gloss?.getBoundingClientRect();
          const noteR = note?.getBoundingClientRect();
          const wcR = wc?.getBoundingClientRect();
          const listR = list.getBoundingClientRect();
          const repR = replay.getBoundingClientRect();
          const rows = [...list.querySelectorAll('.assay-word-row')];
          const visRows = rows.filter((r) => {
            const rr = r.getBoundingClientRect();
            return rr.bottom > listR.top + 4 && rr.top < listR.bottom - 4;
          }).length;
          // Mirror trials-*.json small[] check across all visible interactive controls in #screen-workbench
          const small = [];
          for (const el of document.querySelectorAll('#screen-workbench button, #screen-workbench [role="tab"]')) {
            if (el.hidden || el.closest('[hidden]')) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) continue;
            if (r.width < 43.5 || r.height < 43.5) small.push({ id: el.id || el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
          }
          return {
            cardClientH: card.clientHeight,
            cardScrollH: card.scrollHeight,
            cardOverflowX: Math.max(0, card.scrollWidth - card.clientWidth),
            glossText: gloss?.textContent?.trim() || '',
            glossClippedBottom: glossR ? Math.max(0, +(glossR.bottom - cardR.bottom).toFixed(1)) : 999,
            noteW: noteR ? +noteR.width.toFixed(1) : 0,
            noteH: noteR ? +noteR.height.toFixed(1) : 0,
            noteClippedBottom: noteR ? Math.max(0, +(noteR.bottom - cardR.bottom).toFixed(1)) : 999,
            wcW: wcR ? +wcR.width.toFixed(1) : 0,
            wcH: wcR ? +wcR.height.toFixed(1) : 0,
            listScrollable: list.scrollHeight > list.clientHeight,
            visRows,
            replayBottom: +repR.bottom.toFixed(1),
            innerHeight: window.innerHeight,
            docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            small,
          };
        });

        t.expect(m.noteW >= 44 && m.noteH >= 44, `[${tag}] #btn-assay-def-note >= 44x44px (got ${m.noteW}x${m.noteH})`);
        t.expect(m.wcW >= 44 && m.wcH >= 44, `[${tag}] #btn-assay-wordcheck >= 44x44px (got ${m.wcW}x${m.wcH})`);
        t.equal(m.small.length, 0, `[${tag}] zero small (<44px) interactive controls (${JSON.stringify(m.small)})`);
        t.expect(/a hard glossy mineral consisting of silicon dioxide in crystal form/i.test(m.glossText), `[${tag}] full QUARTZ WordNet sentence present ("${m.glossText}")`);
        t.expect(m.cardScrollH <= m.cardClientH + 2, `[${tag}] #assay-def-card renders unclipped (scrollH=${m.cardScrollH} <= clientH=${m.cardClientH})`);
        t.equal(m.glossClippedBottom, 0, `[${tag}] QUARTZ gloss has 0px bottom clipping`);
        t.equal(m.noteClippedBottom, 0, `[${tag}] #btn-assay-def-note has 0px bottom clipping`);
        t.equal(m.cardOverflowX, 0, `[${tag}] #assay-def-card has 0px horizontal overflow`);
        t.equal(m.docOverflowX, false, `[${tag}] document has zero horizontal overflow`);
        t.equal(m.listScrollable, true, `[${tag}] #assay-word-list remains scrollable`);
        if (isDesktop) {
          t.expect(m.visRows >= 4, `[${tag}] desktop #assay-word-list keeps >= 4 visible rows (got ${m.visRows})`);
          t.expect(m.replayBottom <= m.innerHeight + 1, `[${tag}] replay bar stays inside 800px desktop viewport (${m.replayBottom} <= ${m.innerHeight})`);
        }
      }
      await t.game('act', 'setUiScale', 1);

      // Click #btn-assay-def-note -> opens Geology AR-GQ-01 expanded & focused; Back restores focus to #btn-assay-def-note
      await t.page.click('#btn-assay-def-note');
      await t.waitFrames(2);
      const specOpen = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        tray: document.querySelector('#s04-tray-tabs [aria-selected="true"]')?.getAttribute('data-tray') || null,
        expanded: document.getElementById('spec-toggle-AR-GQ-01')?.getAttribute('aria-expanded'),
        focusedId: document.activeElement?.id || null,
      }));
      t.equal(specOpen.screen, 'S04_SPECIMEN_CASE', `${t.viewport}: #btn-assay-def-note opens Specimen Case`);
      t.equal(specOpen.tray, 'geology', `${t.viewport}: opens Geology tray`);
      t.equal(specOpen.expanded, 'true', `${t.viewport}: Clear Mount Ida Quartz card AR-GQ-01 expanded`);
      t.equal(specOpen.focusedId, 'spec-toggle-AR-GQ-01', `${t.viewport}: AR-GQ-01 toggle focused`);

      await t.page.click('#btn-s04-back');
      await t.waitFrames(2);
      const afterBack = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        selectedWord: __game.getState().assaySelectedWord,
        focusedId: document.activeElement?.id || null,
      }));
      t.equal(afterBack.screen, 'S11_ASSAY_BEAT3_FORENSICS', `${t.viewport}: Back returns to S11 Forensics`);
      t.equal(afterBack.selectedWord, 'QUARTZ', `${t.viewport}: QUARTZ selection preserved`);
      t.equal(afterBack.focusedId, 'btn-assay-def-note', `${t.viewport}: Back restores focus to #btn-assay-def-note`);
    },
  },
];

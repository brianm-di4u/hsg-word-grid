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
  {
    name: 'W6-P-N01: Desktop S10 Rival Showdown with 2 unlocked Specimens pins #btn-s10-inspect above 800px fold and shows clean scroll affordance',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      // Rival Showdown vs Nora Holloway claiming 2 distinct Specimens (QUARTZ + PINE) while leaving TONIC buried
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'holloway', ruleset: 'quartz', durationSec: 180, seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE
        __game.act('tracePath', { path: [8, 13, 14, 10, 5], submit: true }); // PLANE (contested)
        __game.act('tracePath', { path: [4, 5, 1, 2], submit: true }); // SEAR (contested)
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 10; i++) __game.step(250);
      }, FACES_3SPEC);
      await t.waitFrames(3);

      const s10 = await t.page.evaluate(() => {
        const sm = document.getElementById('assay-summary');
        const actions = document.getElementById('assay-s10-actions');
        const btn = document.getElementById('btn-s10-inspect');
        const cue = document.getElementById('assay-summary-scroll-cue');
        const smR = sm.getBoundingClientRect();
        const btnR = btn.getBoundingClientRect();
        const cards = document.querySelectorAll('#assay-specimen-box .specimen-unlock-card').length;
        return {
          screen: __game.getState().screen,
          innerHeight: window.innerHeight,
          cards,
          inActions: Boolean(actions && actions.contains(btn) && !sm.contains(btn)),
          actionsHidden: actions?.hidden ?? true,
          btnTop: +btnR.top.toFixed(1),
          btnBottom: +btnR.bottom.toFixed(1),
          btnW: +btnR.width.toFixed(1),
          btnH: +btnR.height.toFixed(1),
          label: document.getElementById('btn-s10-inspect-label')?.textContent?.trim() || '',
          summaryOverflowY: sm.scrollHeight - sm.clientHeight,
          cueVisible: Boolean(cue && !cue.hidden && getComputedStyle(cue).display !== 'none'),
          btnBelowSummary: btnR.top >= smR.bottom - 1,
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });

      t.equal(s10.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${t.viewport}: enters S10 Summary`);
      t.expect(s10.cards >= 2, `${t.viewport}: >=2 unlocked Specimen cards rendered (got ${s10.cards})`);
      t.equal(s10.inActions, true, `${t.viewport}: #btn-s10-inspect sits in pinned #assay-s10-actions outside scrollable #assay-summary`);
      t.equal(s10.actionsHidden, false, `${t.viewport}: #assay-s10-actions visible`);
      t.expect(s10.btnTop >= 0 && s10.btnBottom <= s10.innerHeight, `${t.viewport}: #btn-s10-inspect visible above fold without scrolling (${s10.btnTop}..${s10.btnBottom} <= ${s10.innerHeight})`);
      t.expect(s10.btnW >= 44 && s10.btnH >= 44, `${t.viewport}: #btn-s10-inspect >= 44x44px (${s10.btnW}x${s10.btnH})`);
      t.equal(s10.btnBelowSummary, true, `${t.viewport}: #btn-s10-inspect never clipped inside #assay-summary`);
      t.expect(/Trace Buried Specimen|Inspect Missed Words/i.test(s10.label), `${t.viewport}: inspect CTA copy ("${s10.label}")`);
      t.equal(s10.docOverflowX, false, `${t.viewport}: zero horizontal overflow`);

      if (s10.summaryOverflowY > 4) {
        t.equal(s10.cueVisible, true, `${t.viewport}: overflowing #assay-summary displays scroll affordance cue`);
        // Scroll to bottom -> cue hides cleanly and 2nd Specimen button is reachable
        await t.page.evaluate(() => {
          const sm = document.getElementById('assay-summary');
          sm.scrollTop = sm.scrollHeight;
          sm.dispatchEvent(new Event('scroll'));
        });
        await t.waitFrames(2);
        const atBottom = await t.page.evaluate(() => {
          const cue = document.getElementById('assay-summary-scroll-cue');
          const pineBtn = document.getElementById('btn-spec-note-AR-OF-01');
          const sm = document.getElementById('assay-summary');
          const br = pineBtn?.getBoundingClientRect();
          const sr = sm.getBoundingClientRect();
          return {
            cueHidden: Boolean(!cue || cue.hidden),
            pineVisible: Boolean(br && br.top >= sr.top - 2 && br.bottom <= sr.bottom + 2),
          };
        });
        t.equal(atBottom.cueHidden, true, `${t.viewport}: scroll cue hides cleanly at bottom of #assay-summary`);
        t.equal(atBottom.pineVisible, true, `${t.viewport}: 2nd Specimen CTA (PINE) fully visible when scrolled to bottom`);
      }

      // Clicking pinned #btn-s10-inspect without scrolling enters S11 and hides #assay-s10-actions
      await t.page.evaluate(() => { document.getElementById('assay-summary').scrollTop = 0; });
      await t.page.click('#btn-s10-inspect');
      await t.waitFrames(2);
      const afterClick = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        actionsHidden: document.getElementById('assay-s10-actions')?.hidden ?? true,
      }));
      t.equal(afterClick.screen, 'S11_ASSAY_BEAT3_FORENSICS', `${t.viewport}: clicking pinned #btn-s10-inspect enters S11`);
      t.equal(afterClick.actionsHidden, true, `${t.viewport}: #assay-s10-actions hides on S11`);
    },
  },
  {
    name: 'W6-P-N02: S11 selected Missed/Buried rows render status-neutral inspection caret (zero teal checkbox-checkmark) across standard, high-contrast & forced-colors',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      // Finish 4x4 Solo round with 0 claimed words so every word is Missed / Buried Specimen
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 6; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('selectAssayTab', 'finds');
        __game.act('selectAssayWord', 'TONIC');
      }, FACES_3SPEC);
      await t.waitFrames(2);

      const inspectCurrentRow = async (modeLabel) => t.page.evaluate((lbl) => {
        const cur = document.querySelector('.assay-word-row[aria-current="true"]');
        const other = document.querySelector('.assay-word-row:not([aria-current="true"])');
        const mark = cur?.querySelector('.choice-mark');
        const oMark = other?.querySelector('.choice-mark');
        const mCs = mark ? getComputedStyle(mark) : null;
        const aCs = mark ? getComputedStyle(mark, '::after') : null;
        return {
          lbl,
          word: cur?.getAttribute('data-word') || '',
          status: cur?.getAttribute('data-status') || '',
          markerAttr: mark?.getAttribute('data-marker') || '',
          markVis: mCs?.visibility || '',
          otherVis: oMark ? getComputedStyle(oMark).visibility : 'hidden',
          markBorderTopW: parseFloat(mCs?.borderTopWidth || '0'),
          markBg: mCs?.backgroundColor || '',
          afterContent: aCs?.content || '',
          afterWidth: parseFloat(aCs?.width || '0'),
          afterHeight: parseFloat(aCs?.height || '0'),
          afterTransform: aCs?.transform || '',
          afterBorderRightW: parseFloat(aCs?.borderRightWidth || '0'),
          afterBorderBottomW: parseFloat(aCs?.borderBottomWidth || '0'),
          afterClipPath: aCs?.clipPath || '',
          rowBorderL: cur ? parseFloat(getComputedStyle(cur).borderLeftWidth || '0') : 0,
        };
      }, modeLabel);

      const assertCaret = (r) => {
        t.equal(r.status, 'missed', `[${t.viewport} ${r.lbl}] selected row ${r.word} is unclaimed (missed/buried)`);
        t.equal(r.markerAttr, 'inspect-caret', `[${t.viewport} ${r.lbl}] marker tagged data-marker="inspect-caret"`);
        t.equal(r.markVis, 'visible', `[${t.viewport} ${r.lbl}] current row inspection caret visible`);
        t.equal(r.otherVis, 'hidden', `[${t.viewport} ${r.lbl}] unselected row inspection caret hidden`);
        t.equal(r.markBorderTopW, 0, `[${t.viewport} ${r.lbl}] zero checkbox border around caret`);
        t.equal(r.markBg, 'rgba(0, 0, 0, 0)', `[${t.viewport} ${r.lbl}] zero filled teal checkbox background (got ${r.markBg})`);
        t.expect(r.afterContent !== 'none' && r.afterWidth >= 8 && r.afterHeight >= 8, `[${t.viewport} ${r.lbl}] visible caret geometry (${r.afterWidth}x${r.afterHeight})`);
        t.equal(r.afterTransform, 'none', `[${t.viewport} ${r.lbl}] zero rotated 45deg checkmark transform`);
        t.equal(r.afterBorderRightW, 0, `[${t.viewport} ${r.lbl}] zero checkmark border-right`);
        t.equal(r.afterBorderBottomW, 0, `[${t.viewport} ${r.lbl}] zero checkmark border-bottom`);
        t.expect(r.afterContent.includes('▸'), `[${t.viewport} ${r.lbl}] renders right-pointing triangle caret glyph (got ${r.afterContent})`);
        t.expect(r.rowBorderL >= 5, `[${t.viewport} ${r.lbl}] retains non-color 6px solid leading border (${r.rowBorderL}px)`);
      };

      // 1. Standard mode (Buried Specimen TONIC)
      assertCaret(await inspectCurrentRow('standard-buried'));

      // Switch to All tab and select a plain missed non-specimen word too
      await t.page.evaluate(() => {
        __game.act('selectAssayTab', 'all');
        const plain = [...document.querySelectorAll('.assay-word-row[data-status="missed"]:not(.assay-word-row--specimen-buried)')][0];
        if (plain) plain.click();
      });
      await t.waitFrames(2);
      assertCaret(await inspectCurrentRow('standard-missed'));

      // 2. High-Contrast Chrome
      await t.game('act', 'setContrast', 'high');
      await t.waitFrames(1);
      assertCaret(await inspectCurrentRow('high-contrast'));
      await t.game('act', 'setContrast', 'standard');

      // 3. Windows forced-colors: active
      await t.page.emulateMedia({ forcedColors: 'active' });
      await t.waitFrames(2);
      assertCaret(await inspectCurrentRow('forced-colors'));
      await t.page.emulateMedia({ forcedColors: 'none' });
    },
  },
];



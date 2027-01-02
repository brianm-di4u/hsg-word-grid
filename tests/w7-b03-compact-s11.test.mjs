// W7-B03 Browser Regression Suite (W6-S2-01):
// Compact portrait (320x568, 360x640) and landscape (568x320) mobile S11 cube-filter cue
// and S13 Word Check >=44px Specimen Field Note link to S04 Specimen Case with clean return focus.

const FACES_SPEC = [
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
    name: 'W6-S2-01: Compact portrait (320x568, 360x640) & landscape (568x320) S11 show cube-filter cue without row clipping and S13 >=44px Specimen Field Note link to S04 with clean return focus',
    url: 'index.html?quality=25d&art=0',
    viewports: ['mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);

      const cases = [
        { label: '320x568', w: 320, h: 568 },
        { label: '360x640', w: 360, h: 640 },
        { label: '568x320', w: 568, h: 320 },
      ];

      for (const vp of cases) {
        await t.page.setViewportSize({ width: vp.w, height: vp.h });
        await t.page.evaluate((faces) => {
          __game.act('setUiScale', 1);
          __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
          __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (AR-GQ-01)
          __game.act('finishRound', { immediateAssay: true });
          for (let i = 0; i < 6; i++) __game.step(200);
          __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
          __game.act('selectAssayTab', 'finds');
          __game.act('selectAssayWord', 'QUARTZ');
          window.dispatchEvent(new Event('resize'));
        }, FACES_SPEC);
        await t.waitFrames(3);

        const s11 = await t.page.evaluate(() => {
          const hint = document.getElementById('assay-hint-line');
          const list = document.getElementById('assay-word-list');
          const row = list?.querySelector('.assay-word-row');
          const mini = document.getElementById('btn-assay-wordcheck-mini');
          const hCs = hint ? getComputedStyle(hint) : null;
          const hR = hint ? hint.getBoundingClientRect() : null;
          const lR = list ? list.getBoundingClientRect() : null;
          const rR = row ? row.getBoundingClientRect() : null;
          const mR = mini ? mini.getBoundingClientRect() : null;
          return {
            screen: __game.getState().screen,
            cubeSize: __game.getLayoutMetrics().cubeSize,
            hintVisible: Boolean(hint && !hint.hidden && hCs && hCs.display !== 'none' && hR && hR.height > 8),
            hintText: hint?.textContent?.trim() || '',
            hintDataFilter: hint?.getAttribute('data-can-filter') || null,
            hintH: hR ? +hR.height.toFixed(1) : 0,
            firstRowVisible: Boolean(rR && lR && rR.height >= 43.5 && rR.top >= lR.top - 1 && rR.bottom <= lR.bottom + 1),
            firstRowH: rR ? +rR.height.toFixed(1) : 0,
            miniVisible: Boolean(mini && getComputedStyle(mini).display !== 'none'),
            miniW: mR ? +mR.width.toFixed(1) : 0,
            miniH: mR ? +mR.height.toFixed(1) : 0,
            docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });

        t.equal(s11.screen, 'S11_ASSAY_BEAT3_FORENSICS', `[${vp.label}] on S11 Forensics`);
        t.expect(s11.cubeSize >= 44, `[${vp.label}] 4x4 Assay cubeSize >= 44px (${s11.cubeSize.toFixed(1)}px)`);
        t.equal(s11.hintVisible, true, `[${vp.label}] compact S11 cube-filter cue is visible (h=${s11.hintH}px)`);
        t.equal(s11.hintDataFilter, '1', `[${vp.label}] data-can-filter="1"`);
        t.expect(/Tap any tray cube to filter words/i.test(s11.hintText), `[${vp.label}] cue text matches ("${s11.hintText}")`);
        t.equal(s11.firstRowVisible, true, `[${vp.label}] first S11 word row unclipped & >=44px (h=${s11.firstRowH}px)`);
        t.equal(s11.miniVisible, true, `[${vp.label}] #btn-assay-wordcheck-mini visible`);
        t.expect(s11.miniW >= 43.5 && s11.miniH >= 43.5, `[${vp.label}] #btn-assay-wordcheck-mini >= 44x44px (${s11.miniW}x${s11.miniH})`);
        t.equal(s11.docOverflowX, false, `[${vp.label}] S11 zero horizontal overflow`);
        await t.shot(`w7-b03-s11-${vp.label}`);

        // Activate Word Check mini button -> S13 opens on QUARTZ with gloss + >=44px Open Field Note in Case button
        await t.page.click('#btn-assay-wordcheck-mini');
        await t.page.waitForFunction(() => {
          const senses = document.getElementById('wc-result-senses')?.textContent || '';
          const act = document.getElementById('wc-result-actions');
          return /silicon dioxide/i.test(senses) && Boolean(act && !act.hidden);
        }, null, { timeout: 10000 });
        await t.waitFrames(2);

        const s13 = await t.page.evaluate(() => {
          const btn = document.getElementById('btn-wc-spec-note');
          const r = btn?.getBoundingClientRect();
          return {
            screen: __game.getState().screen,
            word: document.getElementById('wc-result-word')?.textContent?.trim() || '',
            sensesText: document.getElementById('wc-result-senses')?.textContent?.trim() || '',
            btnVisible: Boolean(btn && !btn.closest('[hidden]') && r && r.width > 0 && r.height > 0),
            btnW: r ? +r.width.toFixed(1) : 0,
            btnH: r ? +r.height.toFixed(1) : 0,
            btnText: btn?.textContent?.trim() || '',
            cardId: btn?.getAttribute('data-card-id') || null,
            docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });

        t.equal(s13.screen, 'S13_WORD_CHECK', `[${vp.label}] opened S13 Word Check`);
        t.equal(s13.word, 'QUARTZ', `[${vp.label}] S13 preloaded QUARTZ`);
        t.expect(/silicon dioxide/i.test(s13.sensesText), `[${vp.label}] S13 displays WordNet mineral gloss`);
        t.equal(s13.btnVisible, true, `[${vp.label}] #btn-wc-spec-note visible for earned QUARTZ`);
        t.equal(s13.cardId, 'AR-GQ-01', `[${vp.label}] button targets AR-GQ-01`);
        t.expect(/Open Field Note in Case/i.test(s13.btnText), `[${vp.label}] button label ("${s13.btnText}")`);
        t.expect(s13.btnW >= 44 && s13.btnH >= 44, `[${vp.label}] #btn-wc-spec-note >= 44x44px (${s13.btnW}x${s13.btnH})`);
        t.equal(s13.docOverflowX, false, `[${vp.label}] S13 zero horizontal overflow`);
        if (vp.label === '360x640') await t.shot('w7-b03-s13-fieldnote-360x640');

        // Locked/unearned Specimen word (PINE) hides #wc-result-actions (CD-WF6-29 zero dead deep-links)
        await t.page.fill('#wc-input', 'PINE');
        await t.page.click('#btn-wc-submit');
        await t.waitFrames(2);
        const lockedCheck = await t.page.evaluate(() => ({
          word: document.getElementById('wc-result-word')?.textContent?.trim() || '',
          specBadgeVisible: !document.getElementById('wc-result-spec')?.hidden,
          actionsHidden: Boolean(document.getElementById('wc-result-actions')?.hidden),
        }));
        t.equal(lockedCheck.word, 'PINE', `[${vp.label}] checked unearned PINE`);
        t.equal(lockedCheck.specBadgeVisible, true, `[${vp.label}] PINE still shows Hot Springs Specimen badge`);
        t.equal(lockedCheck.actionsHidden, true, `[${vp.label}] unearned PINE omits Field Note deep-link (CD-WF6-29)`);

        // Switch back to QUARTZ and activate #btn-wc-spec-note -> opens S04 expanded to AR-GQ-01
        await t.page.fill('#wc-input', 'QUARTZ');
        await t.page.click('#btn-wc-submit');
        await t.waitFrames(2);
        await t.page.click('#btn-wc-spec-note');
        await t.waitFrames(2);

        const s04 = await t.page.evaluate(() => {
          const tog = document.getElementById('spec-toggle-AR-GQ-01');
          const back = document.getElementById('btn-s04-back-label');
          return {
            screen: __game.getState().screen,
            expanded: tog?.getAttribute('aria-expanded') || null,
            activeId: document.activeElement?.id || null,
            backLabel: back?.textContent?.trim() || '',
          };
        });
        t.equal(s04.screen, 'S04_SPECIMEN_CASE', `[${vp.label}] #btn-wc-spec-note opens S04 Specimen Case`);
        t.equal(s04.expanded, 'true', `[${vp.label}] AR-GQ-01 Field Note expanded in S04`);
        t.equal(s04.activeId, 'spec-toggle-AR-GQ-01', `[${vp.label}] focus moved cleanly to #spec-toggle-AR-GQ-01`);
        t.equal(s04.backLabel, 'Back to Word Check', `[${vp.label}] Back button reflects Word Check origin`);

        // Back from S04 -> returns to S13 with focus on #btn-wc-spec-note; Close S13 -> returns to S11 with focus on #btn-assay-wordcheck-mini
        await t.page.click('#btn-s04-back');
        await t.waitFrames(2);
        const backToS13 = await t.page.evaluate(() => ({
          screen: __game.getState().screen,
          activeId: document.activeElement?.id || null,
        }));
        t.equal(backToS13.screen, 'S13_WORD_CHECK', `[${vp.label}] Back from S04 returns to S13 Word Check`);
        t.equal(backToS13.activeId, 'btn-wc-spec-note', `[${vp.label}] return focus lands on #btn-wc-spec-note`);

        await t.page.click('#btn-s13-close');
        await t.waitFrames(2);
        const backToS11 = await t.page.evaluate(() => ({
          screen: __game.getState().screen,
          activeId: document.activeElement?.id || null,
          selectedWord: __game.getState().assaySelectedWord,
        }));
        t.equal(backToS11.screen, 'S11_ASSAY_BEAT3_FORENSICS', `[${vp.label}] Close S13 returns cleanly to S11 Forensics`);
        t.equal(backToS11.activeId, 'btn-assay-wordcheck-mini', `[${vp.label}] return focus lands on #btn-assay-wordcheck-mini`);
        t.equal(backToS11.selectedWord, 'QUARTZ', `[${vp.label}] S11 preserves QUARTZ selection`);
      }
    },
  },
];

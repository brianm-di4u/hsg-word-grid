// W2-B05 (W2-S5-01 + merged W3-S3-03, W5-S2-08, W6-S2-11, W6-S1-03) Browser Regression:
// Earned notes name PINE & QUARTZ, jump directly to Forest AR-OF-01 & Geology AR-GQ-01
// with expanded & focused toggles, restore Assay review state + opener focus on Back/Escape,
// lead QUARTZ inline definition with mineral sense while keeping both senses in Lookup,
// and mark unsaved read-only sessions clearly with 0 permanent Field-Assayed seals.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W2-S5-01 earned-specimen-case: PINE -> Forest AR-OF-01 & QUARTZ -> Geology AR-GQ-01 focused/expanded, Back restores Assay, QUARTZ mineral leads & Lookup keeps both',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 360, height: 560 });

      // 1. Pre-select unrelated History tray in Specimen Case so earned-note jump must override it
      await t.page.evaluate(() => {
        __game.act('openSpecimenCase', { trayId: 'history' });
        document.getElementById('btn-s04-back').click();
      });

      // 2. Finish 34-point fixture (QUARTZ + PINE + NEAR)
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('tracePath', { path: [10, 5, 1, 2], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, TRIAL_FACES);

      const notes = await t.page.evaluate(() => {
        const box = document.getElementById('assay-specimen-box');
        const pBtn = document.getElementById('btn-spec-note-AR-OF-01');
        const qBtn = document.getElementById('btn-spec-note-AR-GQ-01');
        return {
          text: box?.textContent || '',
          pineH: pBtn?.getBoundingClientRect().height || 0,
          quartzH: qBtn?.getBoundingClientRect().height || 0,
        };
      });
      t.expect(/PINE/.test(notes.text) && /East-West Ouachita Ridges/.test(notes.text), 'PINE note shows trigger word and approved title');
      t.expect(/QUARTZ/.test(notes.text) && /Clear Mount Ida Quartz/.test(notes.text), 'QUARTZ note shows trigger word and approved title');
      t.expect(notes.pineH >= 43.5 && notes.quartzH >= 43.5, `Named Specimen buttons >= 44px (${notes.pineH.toFixed(1)}, ${notes.quartzH.toFixed(1)})`);

      // 3. Click PINE earned note -> Forest AR-OF-01 expanded, visible & focused
      await t.page.click('#btn-spec-note-AR-OF-01');
      await t.waitFrames(2);
      const pineCase = await t.page.evaluate(() => {
        const tog = document.getElementById('spec-toggle-AR-OF-01');
        const det = document.getElementById('spec-detail-AR-OF-01');
        const body = document.getElementById('specimen-case-body');
        const tr = tog?.getBoundingClientRect();
        const br = body?.getBoundingClientRect();
        return {
          screen: __game.getState().screen,
          tray: document.querySelector('#s04-tray-tabs [aria-selected="true"]')?.getAttribute('data-tray') || null,
          expanded: tog?.getAttribute('aria-expanded'),
          detailVisible: det ? !det.hasAttribute('hidden') : false,
          focusedId: document.activeElement?.id || null,
          visible: Boolean(tr && br && tr.top >= br.top - 2 && tr.bottom <= br.bottom + 2),
          hasPine: (tog?.textContent || '').includes('PINE'),
          toggleText: tog?.textContent || '',
          telemetry: document.getElementById('s04-telemetry')?.textContent || '',
        };
      });
      t.equal(pineCase.screen, 'S04_SPECIMEN_CASE', 'Opens Specimen Case');
      t.equal(pineCase.tray, 'forest', 'PINE opens Forest tray');
      t.equal(pineCase.expanded, 'true', 'AR-OF-01 toggle expanded');
      t.equal(pineCase.detailVisible, true, 'AR-OF-01 detail visible');
      t.equal(pineCase.focusedId, 'spec-toggle-AR-OF-01', 'AR-OF-01 toggle focused');
      t.equal(pineCase.visible, true, 'AR-OF-01 scrolled into visible container');
      t.equal(pineCase.hasPine, true, 'AR-OF-01 names root PINE');
      t.expect(/Field-Assayed/.test(pineCase.toggleText) && !/Session Only/i.test(pineCase.toggleText), `Writable session earns durable Field-Assayed seal ("${pineCase.toggleText}")`);
      t.expect(/2\/28 Collected · 2 Field-Assayed/.test(pineCase.telemetry), `Writable session telemetry shows 2 Field-Assayed ("${pineCase.telemetry}")`);
      await t.shot(`w2-s5-01-case-pine-${t.viewport}`);

      // 4. Back restores PINE opener focus & score 34
      await t.page.click('#btn-s04-back');
      await t.waitFrames(2);
      const afterPineBack = await t.page.evaluate(() => ({
        screen: __game.getState().screen,
        focusedId: document.activeElement?.id || null,
        score: __game.getState().score,
      }));
      t.equal(afterPineBack.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Back returns to Assay Summary');
      t.equal(afterPineBack.focusedId, 'btn-spec-note-AR-OF-01', 'Back restores focus to PINE note opener');
      t.equal(afterPineBack.score, 34, 'Score remains 34');

      // 5. Click QUARTZ earned note -> Geology AR-GQ-01 expanded & focused, Escape returns cleanly
      await t.page.click('#btn-spec-note-AR-GQ-01');
      await t.waitFrames(2);
      const quartzCase = await t.page.evaluate(() => ({
        tray: document.querySelector('#s04-tray-tabs [aria-selected="true"]')?.getAttribute('data-tray') || null,
        expanded: document.getElementById('spec-toggle-AR-GQ-01')?.getAttribute('aria-expanded'),
        focusedId: document.activeElement?.id || null,
      }));
      t.equal(quartzCase.tray, 'geology', 'QUARTZ opens Geology tray');
      t.equal(quartzCase.expanded, 'true', 'AR-GQ-01 expanded');
      t.equal(quartzCase.focusedId, 'spec-toggle-AR-GQ-01', 'AR-GQ-01 focused');
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => document.activeElement?.id || null), 'btn-spec-note-AR-GQ-01', 'Escape restores QUARTZ opener focus');

      // 6. Inspect QUARTZ in Assay All + Word Check Lookup (mineral leads inline, both senses in Lookup)
      await t.page.evaluate(() => {
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        __game.act('selectAssayTab', 'all');
        __game.act('selectAssayWord', 'QUARTZ');
      });
      await t.page.waitForFunction(() => {
        const b = document.getElementById('assay-def-body')?.textContent || '';
        return b.length > 0 && !/Loading/i.test(b);
      });
      const inlineDef = await t.page.evaluate(() => document.getElementById('assay-def-body').textContent.trim());
      t.expect(/mineral|silicon dioxide/i.test(inlineDef), `Inline QUARTZ leads with mineral sense ("${inlineDef}")`);
      t.expect(!/colorless glass/i.test(inlineDef), `Inline QUARTZ does not lead with glass sense ("${inlineDef}")`);

      const lookupSel = t.viewport === 'desktop' ? '#btn-assay-wordcheck' : '#btn-assay-wordcheck-mini';
      await t.page.click(lookupSel);
      await t.page.waitForFunction(() => document.querySelectorAll('#wc-result-senses li').length >= 2);
      const senses = await t.page.evaluate(() => [...document.querySelectorAll('#wc-result-senses li')].map((li) => li.textContent.trim()));
      t.expect(/mineral|silicon dioxide/i.test(senses[0]), `Lookup leads with mineral sense ("${senses[0]}")`);
      t.expect(senses.some((s) => /colorless glass/i.test(s)), `Lookup retains glass sense (${JSON.stringify(senses)})`);
      await t.page.click('#btn-s13-close');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => __game.getState().assaySelectedWord), 'QUARTZ', 'Closing Lookup preserves QUARTZ selection');

      // 7. Read-only / denied persistence (newer v2 save): earns session note with 0 durable seals & zero writes to v2 save
      const v2Payload = JSON.stringify({ schemaVersion: 2, future: 'keep-me' });
      await t.page.evaluate((v2) => localStorage.setItem('hsg_word_grid_save_v1', v2), v2Payload);
      await t.page.reload();
      await waitReady(t.page);
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 360, height: 560 });
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) __game.step(200);
      }, TRIAL_FACES);
      await t.page.click('#btn-spec-note-AR-OF-01');
      await t.waitFrames(2);
      const roInfo = await t.page.evaluate(() => ({
        telemetry: document.getElementById('s04-telemetry')?.textContent || '',
        toggleText: document.getElementById('spec-toggle-AR-OF-01')?.textContent || '',
        rawSave: localStorage.getItem('hsg_word_grid_save_v1'),
      }));
      t.expect(/0 Field-Assayed/.test(roInfo.telemetry), `Read-only session reports 0 Field-Assayed ("${roInfo.telemetry}")`);
      t.expect(/Session Only/i.test(roInfo.toggleText), `Read-only card displays Session Only ("${roInfo.toggleText}")`);
      t.equal(roInfo.rawSave, v2Payload, 'Newer v2 save remains byte-identical');
    },
  },
];

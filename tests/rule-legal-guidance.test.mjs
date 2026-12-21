// W2-B01 (W1-S3-04) Browser Regression: Rule-Legal Rival Tactics, Pause Rules,
// Classic Assay Tab Order (Skipping Hidden Veins), Empty Filter Honesty & Classic Next Dig.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W1-S3-04 rule-legal-guidance: Classic drawer/pause/cue/Assay/Next Dig stay free of veins & bridges while Quartz keeps them',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);

      // 1. Open Modes & Rivals drawer -> toggle Classic & 5x5 -> verify Vance & Boone tactics and contested note
      await t.page.click('#btn-more-modes');
      await t.page.waitForFunction(() => __game.getState().screen === 'S03_MODE_RIVAL_DRAWER');
      await t.page.click('#btn-s03-classic');
      await t.page.click('#opt-grid-5');
      await t.page.click('#rival-opt-vance');
      const vanceClassic = await t.page.evaluate(() => ({
        tag: document.getElementById('s03-rival-tag').textContent.trim(),
        rule: document.getElementById('s03-contested-rule').textContent.trim(),
        g5: document.getElementById('opt-grid-5').textContent.trim(),
      }));
      t.expect(!/vein|bridge|3×|2×/i.test(vanceClassic.tag), `Classic Vance tag omits veins/bridges ("${vanceClassic.tag}")`);
      t.expect(/cancel to 0 pts/i.test(vanceClassic.rule) && !/vein/i.test(vanceClassic.rule), `Classic contested rule omits veins ("${vanceClassic.rule}")`);
      t.expect(!/Big Vein/i.test(vanceClassic.g5), `Classic 5x5 option omits Big Vein ("${vanceClassic.g5}")`);

      await t.page.click('#rival-opt-boone');
      const boone5 = await t.page.textContent('#s03-rival-tag');
      t.expect(!/3[–-]4\s*letter/i.test(boone5), `5x5 Boone tag omits 3-letter finds ("${boone5}")`);

      // Launch Classic 5x5 Rival -> check first trace cue and Pause Rules
      await t.page.click('#btn-s03-launch');
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => { for (let i = 0; i < 6; i++) __game.step(200); });
      const firstCue = await t.page.textContent('#trace-text');
      t.expect(/cancel to 0 pts/i.test(firstCue) && !/vein|bridge/i.test(firstCue) && /4\+/.test(firstCue), `Classic 5x5 Rival first cue reflects 4+ & unique words ("${firstCue}")`);

      await t.page.evaluate(() => __game.act('pause'));
      await t.page.waitForFunction(() => __game.getState().screen === 'S08_PAUSED_VEILED');
      await t.page.click('#ptab-rules');
      const pauseRules = await t.page.textContent('#ppanel-rules');
      t.expect(/4\+/.test(pauseRules) && /Pure Classic|1×/i.test(pauseRules) && !/double|triple|◇/i.test(pauseRules), `Classic 5x5 Pause Rules reflect 4+ & 1x ("${pauseRules}")`);

      // 2. Finish Classic Daily -> inspect Assay tabs by keyboard (ArrowRight skips hidden Veins) & activate Next Dig
      await t.page.evaluate(() => __game.act('startDaily', { dateStr: '2026-12-12', ruleset: 'classic', openSluice: true, skipVeil: true }));
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => __game.act('finishRound', { immediateAssay: true }));
      await t.page.waitForFunction(() => /^S1[01]/.test(__game.getState().screen));
      await t.page.evaluate(() => {
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      });
      const classicAssay = await t.page.evaluate(() => ({
        veinsHidden: document.getElementById('ftab-veins').hasAttribute('hidden'),
        nextText: document.getElementById('next-dig-text').textContent.trim(),
        nextLbl: document.getElementById('btn-next-dig-label').textContent.trim(),
        emptyText: document.querySelector('#assay-word-list .assay-empty-state')?.textContent?.trim() || '',
      }));
      t.equal(classicAssay.veinsHidden, true, 'Classic Assay hides Veins tab');
      t.expect(!/Big Vein|bridge|2×|3×/i.test(classicAssay.nextText), `Classic Next Dig omits Big Vein / bridges ("${classicAssay.nextText}")`);
      t.expect(!/Veins/i.test(classicAssay.emptyText), `Classic empty Finds prompt omits Veins ("${classicAssay.emptyText}")`);

      // Keyboard ArrowRight across Assay tabs: Finds -> Near -> All (skips hidden Veins cleanly)
      await t.page.focus('#ftab-finds');
      await t.page.keyboard.press('ArrowRight');
      t.equal(await t.page.evaluate(() => document.activeElement?.id), 'ftab-near', 'ArrowRight moves Finds -> Near');
      await t.page.keyboard.press('ArrowRight');
      t.equal(await t.page.evaluate(() => document.activeElement?.id), 'ftab-all', 'ArrowRight skips hidden Veins to All');

      // Activate Next Dig -> continues in Classic 5x5
      await t.page.click('#btn-next-dig');
      await t.page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      const nextSt = await t.page.evaluate(() => __game.getState());
      t.equal(nextSt.ruleset, 'classic', 'Next Dig preserves Classic ruleset');
      t.equal(nextSt.gridSize, 5, 'Next Dig opens 5x5 grid');

      // 3. Quartz comparison: #ftab-veins visible with truthful 2x/3x words
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 3; i++) __game.step(200);
        __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      }, TRIAL_FACES);
      const qzAssay = await t.page.evaluate(() => {
        const veinsHidden = document.getElementById('ftab-veins').hasAttribute('hidden');
        __game.act('selectAssayTab', 'veins');
        const rows = Array.from(document.querySelectorAll('#assay-word-list .assay-word-row')).map((r) => r.textContent);
        return { veinsHidden, count: rows.length, allVein: rows.every((txt) => /2×|3×/.test(txt)) };
      });
      t.equal(qzAssay.veinsHidden, false, 'Quartz Assay displays Veins tab');
      t.expect(qzAssay.count > 0 && qzAssay.allVein, `Quartz Veins lists only true 2x/3x words (${qzAssay.count})`);
    },
  },
];

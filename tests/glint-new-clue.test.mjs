// W4-B07 (W6-P-N04, check qs6p-glint-new-clue) Browser Regression:
// Seed 53 Study 4x4 ISCE / IBAM / OASB / PSOR (veins [7, 13]):
// 1. After claiming EMBOSS, ABSORB, SOAPS, SPASM with 3 Glints, activating Glint
//    twice without a new claim (keyboard on desktop, touch tap on mobile) marks
//    logical cell 1 (leaving 2), then marks a different start for an unfound
//    everyday word (leaving 1), with matching visible bracket, preview, and
//    spoken clue and zero revealed answers.
// 2. Near completion when only logical cell 1 has unfound everyday words, a
//    repeated sole clue consumes 0 charges and preserves the bracket, budget,
//    and live active trace across 90-deg rotation and real reload + Continue.
// 3. Study remains untimed and local only (no share action or public score post).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDict } from '../src/js/dict.js';
import { generateBoard } from '../src/js/board.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAVE_KEY = 'hsg_word_grid_save_v1';
const SEED53_FACES = [
  'I', 'S', 'C', 'E',
  'I', 'B', 'A', 'M',
  'O', 'A', 'S', 'B',
  'P', 'S', 'O', 'R',
];
const SEED53_VEINS = [7, 13];
const FOUR_LONG_PATHS = [
  [3, 7, 11, 14, 10, 13],  // EMBOSS
  [6, 5, 10, 14, 15, 11],  // ABSORB
  [10, 14, 9, 12, 13],     // SOAPS
  [13, 12, 9, 10, 7],      // SPASM
];

let cachedNonCell1Paths = null;
async function getSeed53NonCell1Paths() {
  if (cachedNonCell1Paths) return cachedNonCell1Paths;
  const dictB64 = fs.readFileSync(path.join(ROOT, 'data', 'dict.b64.txt'), 'utf8').trim();
  const dict = await loadDict(dictB64, { forceNodeZlib: true });
  const cubes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cubes.json'), 'utf8'));
  const specimens = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));
  const b = generateBoard(dict, cubes, {
    seed: 53,
    gridSize: 4,
    mode: 'relaxed',
    ruleset: 'quartz',
    specimens,
    requireSpecimen: true,
  });
  cachedNonCell1Paths = [...b.solved.words.values()]
    .filter((e) => e.isCommon && e.bestPath[0] !== 1)
    .map((e) => e.bestPath);
  return cachedNonCell1Paths;
}

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 12000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function readGlintSnapshot(page) {
  return page.evaluate(() => {
    const st = window.__game.getState();
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const glintBtn = document.getElementById('btn-glint');
    const polite = document.getElementById('sr-live-polite');
    const ledgerItems = Array.from(document.querySelectorAll('#desktop-ledger-list li, #rail-ledger-list li'))
      .map((li) => li.textContent.trim())
      .filter(Boolean);
    const glintCells = Array.from(document.querySelectorAll('[role="gridcell"]'))
      .filter((el) => /glint/i.test(el.getAttribute('aria-label') || ''))
      .map((el) => ({
        logical: Number(el.getAttribute('data-logical-index')),
        visual: Number(el.getAttribute('data-visual-index')),
        label: el.getAttribute('aria-label') || '',
      }));
    const saved = (() => {
      try { return JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || 'null')?.activeRun || null; }
      catch { return null; }
    })();
    return {
      mode: st.mode,
      rotation: st.rotation,
      glintsRemaining: st.glintsRemaining,
      glintCellIndex: st.glintCellIndex,
      foundWords: st.foundWords,
      score: st.score,
      phase: pill ? pill.getAttribute('data-phase') : '',
      traceText: txt ? txt.textContent.trim() : '',
      glintCountText: document.getElementById('glint-count')?.textContent.trim() || '',
      glintDisabled: Boolean(glintBtn && glintBtn.disabled),
      glintAria: glintBtn ? glintBtn.getAttribute('aria-label') || '' : '',
      politeText: polite ? polite.textContent.trim() : '',
      glintCells,
      ledgerCount: ledgerItems.length,
      savedGlints: saved ? saved.glintsLeft : null,
      savedGlintCube: saved ? saved.glintCube : null,
      savedRotation: saved ? saved.rotation : null,
      postedMessages: window.__W4B07_POSTED__ || [],
    };
  });
}

async function activateGlintControl(t) {
  if (t.viewport === 'mobile') {
    await t.page.tap('#btn-glint');
  } else {
    await t.page.focus('#btn-glint');
    await t.page.keyboard.press('Enter');
  }
  await t.page.evaluate(() => {
    window.__game.step(200);
    window.__game.step(250);
  });
  await t.waitFrames(2);
}

export const tests = [
  {
    name: 'W6-P-N04 glint-new-clue: seed 53 double Glint picks new start, sole clue spends 0 across rotate & reload, preserves trace (2.5D)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      window.__W4B07_POSTED__ = [];
      try {
        const origPost = window.parent?.postMessage?.bind(window.parent);
        if (window.parent && typeof origPost === 'function') {
          window.parent.postMessage = (msg, target) => {
            window.__W4B07_POSTED__.push(msg);
            return origPost(msg, target);
          };
        }
      } catch {}
    },
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);
      await t.page.evaluate((k) => localStorage.removeItem(k), SAVE_KEY);

      // 1. Seed 53 Study 4x4: claim EMBOSS, ABSORB, SOAPS, SPASM with 3 Glints
      await t.page.evaluate(({ faces, veins, paths }) => {
        window.__game.act('setForcedBoard', {
          faces,
          veinIndices: veins,
          mode: 'relaxed',
          ruleset: 'quartz',
          seed: 53,
        });
        for (const p of paths) window.__game.act('tracePath', { path: p, submit: true });
      }, { faces: SEED53_FACES, veins: SEED53_VEINS, paths: FOUR_LONG_PATHS });
      await t.waitFrames(2);

      // First Glint (keyboard on desktop, touch tap on mobile): logical cell 1, 3 -> 2
      await activateGlintControl(t);
      const afterG1 = await readGlintSnapshot(t.page);
      t.equal(afterG1.mode, 'relaxed', `[${t.viewport}] Study stays relaxed/untimed`);
      t.equal(afterG1.glintCellIndex, 1, `[${t.viewport}] 1st Glint marks logical cell 1`);
      t.equal(afterG1.glintsRemaining, 2, `[${t.viewport}] 1st Glint leaves 2 charges`);
      t.equal(afterG1.savedGlints, 2, `[${t.viewport}] saved activeRun records 2 charges`);
      t.equal(afterG1.traceText, 'Glint: 5+ letter word starts here', `[${t.viewport}] 1st Glint preview shows 5+ clue`);
      t.equal(afterG1.politeText, 'Glint: 5+ letter word starts here', `[${t.viewport}] 1st Glint polite announcement matches`);
      t.equal(afterG1.traceText.toUpperCase().includes('SCABS'), false, `[${t.viewport}] 1st Glint reveals no answer`);
      t.equal(afterG1.glintCells.length, 1, `[${t.viewport}] exactly one ARIA gridcell marked as Glint`);
      t.equal(afterG1.glintCells[0].logical, 1, `[${t.viewport}] ARIA gridcell marks logical cell 1`);
      await t.shot('w4-b07-glint-1-cell1');

      // Second Glint WITHOUT a new claim: MUST move to a different start (!== 1), 2 -> 1
      await activateGlintControl(t);
      const afterG2 = await readGlintSnapshot(t.page);
      t.expect(
        afterG2.glintCellIndex >= 0 && afterG2.glintCellIndex !== 1,
        `[${t.viewport}] 2nd Glint marks a different start than cell 1 (got ${afterG2.glintCellIndex})`,
      );
      t.equal(afterG2.glintsRemaining, 1, `[${t.viewport}] 2nd Glint leaves 1 charge`);
      t.equal(afterG2.savedGlints, 1, `[${t.viewport}] saved activeRun records 1 charge`);
      t.equal(afterG2.traceText, 'Glint: 4-letter word starts here', `[${t.viewport}] 2nd Glint preview shows 4-letter clue`);
      t.equal(afterG2.politeText, 'Glint: 4-letter word starts here', `[${t.viewport}] 2nd Glint spoken clue matches`);
      t.equal(afterG2.glintCells.length, 1, `[${t.viewport}] exactly one ARIA gridcell marked after 2nd Glint`);
      t.equal(afterG2.glintCells[0].logical, afterG2.glintCellIndex, `[${t.viewport}] ARIA gridcell matches new Glint cell`);
      t.equal(afterG2.foundWords.length, 4, `[${t.viewport}] Study ledger retains exact 4 claimed words`);
      await t.shot('w4-b07-glint-2-diff');

      // Finish scenario 1 cleanly before starting the near-completion Study scenario
      await t.page.evaluate(() => window.__game.act('finishRound', { immediateAssay: true }));
      await t.waitFrames(1);

      // 2. Near completion: only logical cell 1 has unfound everyday words
      const nonCell1Paths = await getSeed53NonCell1Paths();
      await t.page.evaluate(({ faces, veins, paths }) => {
        window.__game.act('setForcedBoard', {
          faces,
          veinIndices: veins,
          mode: 'relaxed',
          ruleset: 'quartz',
          seed: 53,
        });
        for (const p of paths) window.__game.act('tracePath', { path: p, submit: true });
      }, { faces: SEED53_FACES, veins: SEED53_VEINS, paths: nonCell1Paths });
      await t.waitFrames(2);

      // 1st Glint near completion marks sole remaining start (cell 1), 3 -> 2
      await activateGlintControl(t);
      const sole1 = await readGlintSnapshot(t.page);
      t.equal(sole1.glintCellIndex, 1, `[${t.viewport}] sole-start 1st Glint marks cell 1`);
      t.equal(sole1.glintsRemaining, 2, `[${t.viewport}] sole-start 1st Glint leaves 2 charges`);

      // Build an active trace (CAB: [2, 6, 5]) then press Glint again -> 0 charge spent, bracket & trace preserved!
      await t.page.evaluate(() => window.__game.act('tracePath', { path: [2, 6, 5], submit: false }));
      await t.waitFrames(1);
      await activateGlintControl(t);
      const sole2 = await readGlintSnapshot(t.page);
      t.equal(sole2.glintsRemaining, 2, `[${t.viewport}] repeated sole clue spends 0 charges`);
      t.equal(sole2.glintCellIndex, 1, `[${t.viewport}] repeated sole clue preserves bracket on logical cell 1`);
      t.equal(sole2.phase, 'tracing', `[${t.viewport}] repeated sole clue preserves active trace phase`);
      t.equal(sole2.traceText, 'CAB', `[${t.viewport}] repeated sole clue preserves active CAB trace`);
      t.equal(sole2.politeText, 'Glint: this cube is the only remaining start', `[${t.viewport}] polite live region explains sole remaining start`);
      t.equal(sole2.politeText.toUpperCase().includes('SCABS'), false, `[${t.viewport}] sole clue notice reveals no answer`);
      await t.shot('w4-b07-glint-sole-preserved');

      // Rotate tray 90 deg CW -> no recharge, bracket tracks logical cell 1, repeat Glint still spends 0 & preserves trace
      if (t.viewport === 'mobile') await t.page.tap('#btn-rotate-cw');
      else await t.page.click('#btn-rotate-cw');
      await t.page.evaluate(() => { window.__game.step(200); });
      await t.waitFrames(2);
      await activateGlintControl(t);
      const afterRot = await readGlintSnapshot(t.page);
      t.equal(afterRot.rotation, 1, `[${t.viewport}] tray rotated to quarter-turn 1`);
      t.equal(afterRot.glintsRemaining, 2, `[${t.viewport}] rotation never recharges Glints`);
      t.equal(afterRot.glintCellIndex, 1, `[${t.viewport}] bracket stays on logical cell 1 after rotation`);
      t.equal(afterRot.glintCells.length, 1 && afterRot.glintCells[0].logical === 1 ? 1 : 0, `[${t.viewport}] rotated ARIA cell still identifies logical cell 1`);
      t.equal(afterRot.traceText, 'CAB', `[${t.viewport}] active CAB trace survives rotate + sole Glint`);

      // Pause to flush save, real reload, Continue saved Study -> no recharge, bracket & rotation restored, sole Glint still spends 0
      await t.page.evaluate(() => window.__game.act('pause'));
      await t.page.waitForFunction((k) => {
        try {
          const ar = JSON.parse(localStorage.getItem(k) || 'null')?.activeRun;
          return ar && ar.glintsLeft === 2 && ar.glintCube === 1 && ar.rotation === 1;
        } catch { return false; }
      }, SAVE_KEY, { timeout: 4000 });
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.click('#btn-continue-game');
      await t.waitFrames(2);
      const afterContinue = await readGlintSnapshot(t.page);
      t.equal(afterContinue.glintsRemaining, 2, `[${t.viewport}] reload + Continue never recharges Glints`);
      t.equal(afterContinue.glintCellIndex, 1, `[${t.viewport}] reload + Continue restores marked logical cell 1`);
      t.equal(afterContinue.rotation, 1, `[${t.viewport}] reload + Continue restores rotation 1`);
      t.equal(afterContinue.foundWords.length, nonCell1Paths.length, `[${t.viewport}] reload + Continue preserves Study ledger`);

      await activateGlintControl(t);
      const afterContinueGlint = await readGlintSnapshot(t.page);
      t.equal(afterContinueGlint.glintsRemaining, 2, `[${t.viewport}] sole Glint after Continue spends 0 charges`);
      t.equal(afterContinueGlint.glintCellIndex, 1, `[${t.viewport}] sole Glint after Continue preserves logical cell 1`);
      t.equal(afterContinueGlint.traceText, 'Glint: this cube is the only remaining start', `[${t.viewport}] empty preview shows sole-start notice without answer`);
      t.equal(afterContinueGlint.traceText.toUpperCase().includes('SCABS'), false, `[${t.viewport}] empty preview reveals no answer`);

      // Finish Study -> verify local only (no share CTA, zero public score posts)
      await t.page.evaluate(() => window.__game.act('finishRound', { immediateAssay: true }));
      await t.waitFrames(2);
      const assayState = await t.page.evaluate(() => ({
        shareHidden: Boolean(document.getElementById('btn-share-score')?.hidden),
        posted: (window.__W4B07_POSTED__ || []).filter((m) => m && /score|submit/i.test(String(m.type || ''))),
      }));
      t.equal(assayState.shareHidden, true, `[${t.viewport}] Study Assay hides share action`);
      t.equal(assayState.posted.length, 0, `[${t.viewport}] Study emits 0 public score messages`);
    },
  },
];

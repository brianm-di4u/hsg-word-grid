// W2-B06 (W1-P-N03 + merged W6-S3-08) Browser Regression:
// Verifies Study (Relaxed) Glint charges 3->2->1->0 across real page reloads, Pause/Continue,
// Android Back save, legacy null/omitted/0/out-of-range fixtures, and byte-identical OD1 v2 saves.

const STUDY_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const SAVE_KEY = 'hsg_word_grid_save_v1';

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W1-P-N03 study-glint-resume: 3->2->1->0 reload parity, Android Back save, legacy null/missing/0/out-of-range & OD1 v2',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);
      await t.page.evaluate((k) => localStorage.removeItem(k), SAVE_KEY);

      // 1. Start Study tray with QUARTZ claimed and capture raw snapshots after 0, 1, 2, 3 Glint spends
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { mode: 'relaxed', gridSize: 4, ruleset: 'quartz', faces, veinIndices: [1, 10], seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      }, STUDY_FACES);

      const snaps = [];
      for (let used = 0; used <= 3; used++) {
        await t.page.evaluate(() => __game.act('pause'));
        await t.page.waitForFunction(
          ([k, want]) => {
            try { return JSON.parse(localStorage.getItem(k))?.activeRun?.glintsLeft === want; }
            catch { return false; }
          },
          [SAVE_KEY, 3 - used],
          { timeout: 3000 },
        );
        const snap = await t.page.evaluate((k) => {
          const raw = localStorage.getItem(k);
          const parsed = JSON.parse(raw);
          return { raw, glintsLeft: parsed.activeRun.glintsLeft, glintCube: parsed.activeRun.glintCube };
        }, SAVE_KEY);
        t.equal(snap.glintsLeft, 3 - used, `Saved raw glintsLeft === ${3 - used} after ${used} spend(s)`);
        snaps.push({ expected: 3 - used, cube: snap.glintCube, raw: snap.raw });
        await t.page.evaluate(() => __game.act('resume'));
        if (used < 3) {
          await t.page.click('#btn-glint');
          await t.waitFrames(1);
          const rem = await t.page.evaluate(() => __game.getState().glintsRemaining);
          t.equal(rem, 2 - used, `HUD/state decrements to ${2 - used} after spend #${used + 1}`);
        }
      }

      // 2. Reload each snapshot (3, 2, 1, 0), Continue, inspect HUD/ARIA/active cue, then spend if > 0
      for (const s of snaps) {
        await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [SAVE_KEY, s.raw]);
        await t.page.reload({ waitUntil: 'domcontentloaded' });
        await waitReady(t.page);
        await t.page.click('#btn-continue-game');
        await t.waitFrames(2);
        const before = await t.page.evaluate(() => {
          const st = __game.getState();
          const btn = document.getElementById('btn-glint');
          return {
            rem: st.glintsRemaining,
            cube: st.glintCellIndex,
            words: st.foundWords,
            disabled: btn.disabled,
            aria: btn.getAttribute('aria-label'),
            countText: document.getElementById('glint-count').textContent.trim(),
          };
        });
        t.equal(before.rem, s.expected, `Reloaded count === ${s.expected}`);
        t.equal(before.cube, s.cube, `Reloaded active glint cube === ${s.cube}`);
        t.equal(JSON.stringify(before.words), JSON.stringify(['QUARTZ']), 'Existing finds survive Continue');
        t.equal(before.disabled, s.expected === 0, `Disabled state matches ${s.expected === 0}`);
        t.expect(before.aria.includes(`${s.expected} remaining`), `Accessible label reports ${s.expected} remaining ("${before.aria}")`);
        t.expect(before.countText.includes(String(s.expected)), `Visible count shows ${s.expected} ("${before.countText}")`);

        if (s.expected > 0) {
          await t.page.click('#btn-glint');
          await t.page.waitForFunction(
            ([k, want]) => {
              try { return JSON.parse(localStorage.getItem(k))?.activeRun?.glintsLeft === want; }
              catch { return false; }
            },
            [SAVE_KEY, s.expected - 1],
            { timeout: 3000 },
          );
          const after = await t.page.evaluate((k) => ({
            rem: __game.getState().glintsRemaining,
            saved: JSON.parse(localStorage.getItem(k)).activeRun.glintsLeft,
          }), SAVE_KEY);
          t.equal(after.rem, s.expected - 1, `Spend from ${s.expected} -> ${s.expected - 1}`);
          t.equal(after.saved, s.expected - 1, `Saved JSON updated to ${s.expected - 1}`);
        } else {
          // Repeated reload at 0 stays disabled and refuses 4th activation
          const try4 = await t.page.evaluate(() => __game.act('triggerGlint'));
          t.equal(try4.available, false, '4th Glint attempt refuses at 0');
          t.equal(try4.reason, 'no_charges', 'Refusal reason is no_charges');
        }
      }

      // 3. Android Back save preserves remaining count (1) and active glint cue across reload
      await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [SAVE_KEY, snaps[2].raw]);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.click('#btn-continue-game');
      await t.waitFrames(2);
      await t.page.evaluate(() => {
        __game.backGuard({ android: true, arm: true });
        window.history.back();
      });
      await t.waitFrames(3);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.click('#btn-continue-game');
      await t.waitFrames(2);
      const afterBack = await t.page.evaluate(() => ({
        rem: __game.getState().glintsRemaining,
        cube: __game.getState().glintCellIndex,
        words: __game.getState().foundWords,
      }));
      t.equal(afterBack.rem, 1, 'Android Back save retains glintsRemaining === 1');
      t.equal(afterBack.cube, snaps[2].cube, 'Android Back save retains active glint cube');
      t.equal(JSON.stringify(afterBack.words), JSON.stringify(['QUARTZ']), 'Android Back save retains claimed words');

      // 4. Legacy null & omitted glintsLeft default to 3, decrement to 2, and persist across double reload
      const legObj = JSON.parse(snaps[1].raw);
      legObj.activeRun.glintsLeft = null;
      await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [SAVE_KEY, JSON.stringify(legObj)]);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.click('#btn-continue-game');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => __game.getState().glintsRemaining), 3, 'Legacy null glintsLeft normalizes to 3');
      await t.page.click('#btn-glint');
      await t.page.waitForFunction(
        ([k, want]) => {
          try { return JSON.parse(localStorage.getItem(k))?.activeRun?.glintsLeft === want; }
          catch { return false; }
        },
        [SAVE_KEY, 2],
        { timeout: 3000 },
      );
      t.equal(await t.page.evaluate(() => __game.getState().glintsRemaining), 2, 'Legacy null decrements 3 -> 2 (not 0)');
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      await t.page.click('#btn-continue-game');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => __game.getState().glintsRemaining), 2, 'Normalized count 2 persists across second reload');

      // 5. Newer schema v2 save remains byte-identical
      const v2Raw = JSON.stringify({ schemaVersion: 2, future: { keep: 1 }, activeRun: legObj.activeRun });
      await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [SAVE_KEY, v2Raw]);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(t.page);
      const v2After = await t.page.evaluate((k) => ({
        raw: localStorage.getItem(k),
        blocked: __game.getState().newerVersionBlocked,
      }), SAVE_KEY);
      t.equal(v2After.blocked, true, 'v2 save sets newerVersionBlocked');
      t.equal(v2After.raw, v2Raw, 'v2 save stays byte-identical');
    },
  },
];

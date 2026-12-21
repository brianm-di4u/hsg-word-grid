// W2-B03 (W2-P-N02) Browser Regression: Glint must never hide an active live word
// in Trace Preview (tapped or typed), across 2.5D & auto renderers, 320/360/430,
// 115% text scale, and reduced motion. Also checks peel/clear restore, zero-charge
// boundary, and absence of share button in Study.

const QU_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function readPreview(page) {
  return page.evaluate(() => {
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const vein = document.getElementById('trace-vein-badge');
    const btn = document.getElementById('btn-trace-preview');
    const glintBtn = document.getElementById('btn-glint');
    const st = window.__game.getState();
    return {
      phase: pill.getAttribute('data-phase'),
      text: txt.textContent.trim(),
      veinText: vein.hidden ? '' : vein.textContent.trim(),
      ariaLabel: btn.getAttribute('aria-label') || '',
      glintCount: document.getElementById('glint-count')?.textContent.trim() || '',
      glintDisabled: glintBtn.disabled,
      glintCellIndex: st.glintCellIndex,
      glintsRemaining: st.glintsRemaining,
      foundWords: st.foundWords,
      score: st.score,
    };
  });
}

export const tests = [
  {
    name: 'W2-P-N02 glint-preview: active PINE stays visible & clickable on Glint (2.5D)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);

      // Tapped PINE on Qu fixture with veins [1, 10] in Relaxed Study
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'relaxed' });
        window.__game.act('tracePath', { path: [8, 9, 10, 11], submit: false });
      }, QU_FACES);
      await t.waitFrames(2);

      // Click Glint button
      await t.page.click('#btn-glint');
      await t.waitFrames(2);
      const afterTapGlint = await readPreview(t.page);
      t.equal(afterTapGlint.phase, 'tracing', `[${t.viewport}] preview stays tracing after Glint`);
      t.equal(afterTapGlint.text, 'PINE', `[${t.viewport}] PINE remains visible after Glint`);
      t.equal(afterTapGlint.veinText, '◇ 2x', `[${t.viewport}] ◇ 2x multiplier remains visible`);
      t.expect(/Submit\s+PINE/i.test(afterTapGlint.ariaLabel), `[${t.viewport}] aria-label names Submit PINE ("${afterTapGlint.ariaLabel}")`);
      t.equal(afterTapGlint.glintsRemaining, 2, `[${t.viewport}] exactly one charge spent (3->2)`);
      t.equal(afterTapGlint.glintCellIndex, 0, `[${t.viewport}] starting bracket lights Qu cube 0`);
      await t.shot('w2-p-n02-glint-live-pine');

      // Press Trace Preview -> banks PINE for 9 pts
      await t.page.click('#btn-trace-preview');
      await t.waitFrames(2);
      const afterClaim = await readPreview(t.page);
      t.equal(afterClaim.score, 9, `[${t.viewport}] PINE claims 9 pts`);
      t.expect(afterClaim.foundWords.includes('PINE') && afterClaim.foundWords.length === 1, `[${t.viewport}] only PINE claimed`);
      t.equal(afterClaim.glintsRemaining, 2, `[${t.viewport}] claim spends zero extra charges`);

      // Typed PINE + Glint + peel + clear exposes hint with no claim
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'relaxed' });
        window.__game.act('typeWord', { word: 'PINE', submit: false });
      }, QU_FACES);
      await t.page.click('#btn-glint');
      await t.waitFrames(2);
      const afterTypedGlint = await readPreview(t.page);
      t.equal(afterTypedGlint.phase, 'tracing', `[${t.viewport}] typed PINE stays tracing after Glint`);
      t.equal(afterTypedGlint.text, 'PINE', `[${t.viewport}] typed PINE remains visible`);
      t.equal(afterTypedGlint.veinText, '◇ 2x', `[${t.viewport}] typed multiplier remains visible`);
      t.expect(/PINE/i.test(afterTypedGlint.ariaLabel) && /submit/i.test(afterTypedGlint.ariaLabel), `[${t.viewport}] typed aria-label names PINE & submit`);

      // Peel one letter then clear all -> Glint hint surfaces, zero claims
      await t.page.keyboard.press('Backspace');
      await t.waitFrames(1);
      const afterPeel = await readPreview(t.page);
      t.equal(afterPeel.text, 'PIN', `[${t.viewport}] peel leaves PIN`);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const afterClear = await readPreview(t.page);
      t.equal(afterClear.phase, 'empty', `[${t.viewport}] clear returns empty phase`);
      t.expect(/^Glint:/i.test(afterClear.text), `[${t.viewport}] clear reveals Glint hint ("${afterClear.text}")`);
      t.equal(afterClear.foundWords.length, 0, `[${t.viewport}] clear makes no claim`);

      // Last charge & zero-charge boundary
      await t.page.evaluate(() => window.__game.act('tracePath', { path: [8, 9, 10, 11], submit: false }));
      await t.page.click('#btn-glint'); // 2 -> 1
      await t.page.click('#btn-glint'); // 1 -> 0
      await t.waitFrames(2);
      const atZero = await readPreview(t.page);
      t.equal(atZero.glintsRemaining, 0, `[${t.viewport}] reaches 0 charges`);
      t.equal(atZero.glintDisabled, true, `[${t.viewport}] Glint button disabled at 0`);
      t.equal(atZero.text, 'PINE', `[${t.viewport}] PINE still visible at 0 charges`);

      // Verify narrow viewports (320, 360, 430) with 115% text + reduced motion + Study has no share action
      if (t.viewport === 'mobile') {
        await t.page.evaluate(() => window.__game.act('setMotion', 'reduced'));
        for (const w of [320, 360, 430]) {
          await t.page.setViewportSize({ width: w, height: 640 });
          await t.page.evaluate(() => {
            window.__game.act('setUiScale', 1.15);
            window.dispatchEvent(new Event('resize'));
          });
          await t.waitFrames(2);
          const fit = await t.page.evaluate(() => {
            const txt = document.getElementById('trace-text');
            const btn = document.getElementById('btn-trace-preview');
            return {
              text: txt.textContent.trim(),
              clippedX: txt.scrollWidth > txt.clientWidth + 1.5,
              btnH: Math.round(btn.getBoundingClientRect().height),
            };
          });
          t.equal(fit.text, 'PINE', `[${w}@115%] PINE visible under reduced motion`);
          t.equal(fit.clippedX, false, `[${w}@115%] no horizontal clip`);
          t.expect(fit.btnH >= 44, `[${w}@115%] >= 44px hit height (${fit.btnH})`);
        }
      }

      // Finish Study after banking PINE -> Study has no share button
      await t.page.click('#btn-trace-preview');
      await t.page.evaluate(() => window.__game.act('finishRound'));
      await t.waitFrames(2);
      const shareHidden = await t.page.evaluate(() => {
        const b = document.getElementById('btn-share-score');
        return !b || b.hidden;
      });
      t.equal(shareHidden, true, `[${t.viewport}] Study Assay has no share action`);
    },
  },
  {
    name: 'W2-P-N02 glint-preview: active PINE stays visible under auto renderer',
    url: 'index.html?art=0',
    viewports: ['desktop'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      await waitReady(t.page);
      await t.page.evaluate((faces) => {
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'relaxed' });
        window.__game.act('tracePath', { path: [8, 9, 10, 11], submit: false });
      }, QU_FACES);
      await t.page.click('#btn-glint');
      await t.waitFrames(2);
      const st = await readPreview(t.page);
      t.equal(st.phase, 'tracing', '[auto] preview stays tracing after Glint');
      t.equal(st.text, 'PINE', '[auto] PINE remains visible after Glint');
      t.equal(st.veinText, '◇ 2x', '[auto] 2x badge remains visible');
      t.equal(st.glintCellIndex, 0, '[auto] Glint bracket lights cube 0');
      await t.page.click('#btn-trace-preview');
      await t.waitFrames(2);
      const after = await readPreview(t.page);
      t.equal(after.score, 9, '[auto] PINE claims 9 pts');
    },
  },
];

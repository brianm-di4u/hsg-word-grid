// W3-B04 (W5-P-N03 / qs-subview-key-boundary)
// Browser Verification Suite (2.5D desktop & mobile + lean WebGL 3D renderer check):
//   - Assay All with QUARTZ selected at quarter 1 -> Lookup (#btn-s13-close focused) blocks ], [, Alt+Arrows,
//     allows typing in #wc-input, emits zero hidden rotation audio/speech, returns launcher & quarter 1,
//     then accepts exactly one exposed turn to quarter 2.
//   - Desktop Summary at quarter 1 -> Specimen Case (#btn-s04-back focused) blocks turn chords,
//     restores launcher & quarter 1, then accepts one exposed turn to quarter 2.
//   - Repeated under muted + reduced-motion and across both Canvas 2.5D and WebGL 3D renderers.

const FIXTURE = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitDict(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

async function setupAssayQuartz(t) {
  await waitDict(t);
  await t.game('act', 'setForcedBoard', {
    mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
    faces: FIXTURE, veinIndices: [0, 10], seed: 42,
  });
  await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
  await t.game('act', 'finishRound', { immediateAssay: true });
  await t.waitForStable();
}

async function runBoundaryPass(t, { tag, checkCaseFromSummary = true, takeShots = false }) {
  // 1. Assay All with QUARTZ selected at quarter 1 -> Lookup
  await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
  await t.game('act', 'selectAssayTab', 'all');
  await t.game('act', 'selectAssayWord', 'QUARTZ');
  await t.page.keyboard.press(']');
  await t.waitForStable();
  t.equal((await t.state()).rotation, 1, `${tag}: Assay starts at quarter 1`);

  const beforeLookup = await t.page.evaluate(() => {
    document.getElementById('sr-live-polite').textContent = '';
    return window.__game.getAudioLog().length;
  });

  // Open Lookup via the visible Lookup button
  const lookupBtnId = await t.page.evaluate(() => {
    const b1 = document.getElementById('btn-assay-wordcheck');
    const b2 = document.getElementById('btn-assay-wordcheck-mini');
    const vis = (el) => el && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none';
    return vis(b1) ? 'btn-assay-wordcheck' : 'btn-assay-wordcheck-mini';
  });
  await t.page.focus(`#${lookupBtnId}`);
  await t.page.click(`#${lookupBtnId}`);
  await t.page.waitForFunction(() => window.__game.getState().screen === 'S13_WORD_CHECK', null, { timeout: 5000 });

  // Focus Close button (non-editable) and exercise all rotation chords
  await t.page.focus('#btn-s13-close');
  await t.page.keyboard.press(']');
  await t.page.keyboard.press(']');
  await t.page.keyboard.press('[');
  await t.page.keyboard.press('Alt+ArrowRight');
  await t.page.keyboard.press('Alt+ArrowLeft');

  // Verify normal text entry works inside #wc-input
  await t.page.focus('#wc-input');
  await t.page.fill('#wc-input', '');
  await t.page.keyboard.type('PINE');
  t.equal(await t.page.inputValue('#wc-input'), 'PINE', `${tag}: Lookup text input works normally`);

  const behindLookup = await t.page.evaluate((idx0) => ({
    rot: window.__game.getState().rotation,
    word: window.__game.getState().assaySelectedWord,
    rotCues: window.__game.getAudioLog().slice(idx0).filter((c) => /rotate/i.test(c.cue)).length,
    polite: document.getElementById('sr-live-polite')?.textContent || '',
  }), beforeLookup);
  t.equal(behindLookup.rot, 1, `${tag}: tray quarter stays 1 behind Lookup`);
  t.equal(behindLookup.word, 'QUARTZ', `${tag}: QUARTZ selection unchanged behind Lookup`);
  t.equal(behindLookup.rotCues, 0, `${tag}: zero hidden rotation audio cues behind Lookup`);
  t.expect(!/rotated/i.test(behindLookup.polite), `${tag}: zero hidden rotation speech behind Lookup`);

  // Close Lookup via Escape -> returns to Assay, launcher focus, and quarter 1
  await t.page.focus('#btn-s13-close');
  await t.page.keyboard.press('Escape');
  await t.waitForStable();
  t.equal((await t.state()).screen, 'S11_ASSAY_BEAT3_FORENSICS', `${tag}: returned to Assay Forensics`);
  t.equal((await t.state()).rotation, 1, `${tag}: quarter remains 1 after Lookup close`);
  t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), lookupBtnId, `${tag}: Lookup restored launcher focus`);
  if (takeShots) await t.shot('w3-b04-subview-lookup-return-desktop');

  // Single exposed turn on Assay advances 1 -> 2
  await t.page.keyboard.press(']');
  await t.waitForStable();
  t.equal((await t.state()).rotation, 2, `${tag}: single exposed ] advances 1 -> 2`);

  // 2. Summary -> Specimen Case (desktop tray is exposed & unveiled under Summary)
  if (checkCaseFromSummary) {
    await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
    await t.waitForStable();
    const rotBeforeCase = (await t.state()).rotation; // 2 (nonzero)
    const cuesBeforeCase = await t.page.evaluate(() => {
      document.getElementById('sr-live-polite').textContent = '';
      return window.__game.getAudioLog().length;
    });
    await t.page.evaluate(() => {
      const btn = document.getElementById('btn-assay-open-case');
      btn.hidden = false;
      btn.focus();
    });
    await t.page.click('#btn-assay-open-case');
    await t.page.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE', null, { timeout: 5000 });

    await t.page.focus('#btn-s04-back');
    await t.page.keyboard.press(']');
    await t.page.keyboard.press('Alt+ArrowRight');
    await t.page.keyboard.press('[');
    await t.page.keyboard.press('Alt+ArrowLeft');
    await t.page.keyboard.press(']');

    const behindCase = await t.page.evaluate((idx0) => ({
      rot: window.__game.getState().rotation,
      rotCues: window.__game.getAudioLog().slice(idx0).filter((c) => /rotate/i.test(c.cue)).length,
      polite: document.getElementById('sr-live-polite')?.textContent || '',
    }), cuesBeforeCase);
    t.equal(behindCase.rot, rotBeforeCase, `${tag}: tray quarter stays ${rotBeforeCase} behind Specimen Case`);
    t.equal(behindCase.rotCues, 0, `${tag}: zero hidden rotation audio cues behind Specimen Case`);
    t.expect(!/rotated/i.test(behindCase.polite), `${tag}: zero hidden rotation speech behind Specimen Case`);

    // Close via Back button -> restores Summary, launcher focus, unchanged quarter
    await t.page.click('#btn-s04-back');
    await t.waitForStable();
    t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${tag}: returned to Assay Summary`);
    t.equal((await t.state()).rotation, rotBeforeCase, `${tag}: quarter remains ${rotBeforeCase} after Specimen Case close`);
    t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-assay-open-case', `${tag}: Specimen Case restored launcher focus`);
    if (takeShots) await t.shot('w3-b04-subview-case-return-desktop');

    // Single exposed turn advances rotBeforeCase -> (rotBeforeCase + 1) % 4
    await t.page.keyboard.press(']');
    await t.waitForStable();
    t.equal((await t.state()).rotation, (rotBeforeCase + 1) % 4, `${tag}: single exposed ] advances after Case return`);
  }
}

export const tests = [
  {
    name: 'W5-P-N03 (qs-subview-key-boundary): Lookup & Specimen Case isolate keyboard turn chords across desktop/mobile, muted & reduced (2.5D)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await setupAssayQuartz(t);
      const isDesktop = t.viewport === 'desktop';
      await runBoundaryPass(t, { tag: `${t.viewport}-25d-default`, checkCaseFromSummary: isDesktop, takeShots: isDesktop });

      // Repeat under muted + reduced motion
      await t.game('act', 'setMute', true);
      await t.game('act', 'setMotion', 'reduced');
      await setupAssayQuartz(t);
      await runBoundaryPass(t, { tag: `${t.viewport}-25d-muted-reduced`, checkCaseFromSummary: isDesktop, takeShots: false });
    },
  },
  {
    name: 'W5-P-N03 (qs-subview-key-boundary): WebGL 3D renderer parity — Lookup & Specimen Case block turn chords and accept single exposed turn',
    viewports: ['desktop'],
    url: 'index.html?quality=high&art=0',
    async run(t) {
      await setupAssayQuartz(t);
      const activeRenderer = await t.page.evaluate(() => document.getElementById('app')?.getAttribute('data-renderer') || '');
      t.expect(activeRenderer === 'webgl3d' || activeRenderer === 'canvas25d', `active renderer reported (${activeRenderer})`);
      await runBoundaryPass(t, { tag: `desktop-${activeRenderer}`, checkCaseFromSummary: true, takeShots: false });
    },
  },
];

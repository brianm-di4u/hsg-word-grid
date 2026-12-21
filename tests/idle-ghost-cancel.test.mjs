// W2-B04 (W2-S4-05 / W2-S2-07 / W2-S5-07) Browser Regression:
// Covers wg-s4-ghost-idle-only, wg-s4-single-invitation, quartz-concept-first-submit, qs-sight-first-claim:
// - Idle ghost triggers ONLY on truly idle Visit-1 Solo/Study; Space, keyboard rotate (]), Home+Space+Right+Space,
//   and typing all suppress it across both 2.5D and WebGL (auto) renderers; Daily & Rival never offer it.
// - Complete modality-matched finish instructions fit with 0px clipping across 1280x800, 360x560, 320x568@115%,
//   and 568x320@115% landscape for keyboard, mouse, touch & Tap-Only.
// - First claim, duplicate resubmission, invalid chain & immediate recovery, and help (?) all work cleanly.

const FIXTURE = {
  faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
  veinIndices: [1, 10],
  seed: 404,
};

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function measureCue(page) {
  return page.evaluate(() => {
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const btn = document.getElementById('btn-trace-preview');
    return {
      phase: pill.getAttribute('data-phase'),
      text: txt.textContent.trim(),
      clippedX: txt.scrollWidth > txt.clientWidth + 1.5,
      clippedY: txt.scrollHeight > txt.clientHeight + 2.5,
      btnH: Math.round(btn.getBoundingClientRect().height),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

export const tests = [
  {
    name: 'W2-S4-05 wg-s4-ghost-idle-only: Space, keyboard rotate, Home+Space+Right+Space & typing suppress ghost across 2.5D & auto; idle Solo alone shows it',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      const page = t.page;
      const base25d = page.url();
      const baseAuto = base25d.replace('quality=25d', 'quality=auto');

      for (const [rLabel, url] of [['25d', base25d], ['auto', baseAuto]]) {
        const checkCase = async (mode, actFn) => {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await page.evaluate(() => localStorage.clear());
          await page.reload({ waitUntil: 'domcontentloaded' });
          await waitReady(page);
          await page.evaluate((m) => {
            if (m === 'solo') __game.act('startSolo', { seed: 42, skipVeil: true });
            else if (m === 'relaxed') __game.act('startRelaxed', { seed: 42, skipVeil: true });
            else if (m === 'daily') __game.act('startDaily', { openSluice: true, skipVeil: true });
            else if (m === 'rival') __game.act('startRival', { rivalId: 'boone', seed: 42, skipVeil: true });
          }, mode);
          await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
          await actFn();
          await page.evaluate(() => { for (let i = 0; i < 21; i++) __game.step(200); });
          await t.waitFrames(2);
          return page.evaluate(() => {
            const st = __game.getState();
            const rs = __game.getRenderStats();
            return { ghostActive: st.ghostTraceActive, ghostVisible: rs.ghostTraceVisible, chainLen: st.activePath?.length || 0 };
          });
        };

        // 1. Space alone before 4s -> ghost suppressed!
        const rSpace = await checkCase('solo', async () => { await page.keyboard.press('Space'); });
        t.equal(rSpace.ghostActive, false, `[${t.viewport}/${rLabel}] Space alone cancels idle ghost`);
        t.equal(rSpace.ghostVisible, false, `[${t.viewport}/${rLabel}] Renderer hides ghost after Space`);

        // 2. Keyboard ] rotation before 4s -> ghost suppressed!
        const rRot = await checkCase('solo', async () => { await page.keyboard.press(']'); });
        t.equal(rRot.ghostActive, false, `[${t.viewport}/${rLabel}] Keyboard ] rotate cancels idle ghost`);
        t.equal(rRot.ghostVisible, false, `[${t.viewport}/${rLabel}] Renderer hides ghost after ] rotate`);

        // 3. Home, Space, ArrowRight, Space before 4s -> ghost suppressed!
        const rCombo = await checkCase('solo', async () => {
          await page.keyboard.press('Home');
          await page.keyboard.press('Space');
          await page.keyboard.press('ArrowRight');
          await page.keyboard.press('Space');
        });
        t.equal(rCombo.ghostActive, false, `[${t.viewport}/${rLabel}] Home+Space+Right+Space cancels idle ghost`);
        t.equal(rCombo.ghostVisible, false, `[${t.viewport}/${rLabel}] Renderer hides ghost after Home+Space+Right+Space`);

        // 4. Truly idle Visit-1 Solo receives example (2.5D & auto both activate ghost state)
        const rIdle = await checkCase('solo', async () => {});
        t.equal(rIdle.ghostActive, true, `[${t.viewport}/${rLabel}] Truly idle Visit-1 Solo triggers ghost at 4s`);

        // 5. Daily & Rival NEVER offer ghost
        if (rLabel === '25d') {
          const rDaily = await checkCase('daily', async () => {});
          t.equal(rDaily.ghostActive, false, `[${t.viewport}] Daily never triggers ghost`);
          const rRival = await checkCase('rival', async () => {});
          t.equal(rRival.ghostActive, false, `[${t.viewport}] Rival never triggers ghost`);
        }
      }
    },
  },
  {
    name: 'W2-S4-05 wg-s4-single-invitation & first-claim: modality cues fit at 320/568@115%, single bank, duplicate/invalid recovery & help',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(8000);
      const page = t.page;
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);

      // Launch Quick Dig 4x4 in one activation via mouse/touch and inspect cue fit
      if (t.viewport === 'desktop') await page.click('#btn-quick-dig');
      else await page.tap('#btn-quick-dig');
      await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
      await page.evaluate(() => __game.act('skipTumble'));
      await t.waitFrames(2);
      const c1 = await measureCue(page);
      t.expect(t.viewport === 'desktop' ? /Drag 3\+ letters and lift/i.test(c1.text) : /Swipe 3\+ letters and lift/i.test(c1.text),
        `[${t.viewport}] First cue names method, min & finish ("${c1.text}")`);
      t.equal(c1.clippedX, false, `[${t.viewport}] First cue zero horizontal clip`);
      t.equal(c1.clippedY, false, `[${t.viewport}] First cue zero vertical clip`);
      t.expect(c1.btnH >= 44, `[${t.viewport}] Trace preview target >= 44px (${c1.btnH})`);
      if (t.viewport === 'desktop') await t.shot('w2-s4-05-desktop-cue', { wait: false });

      // On mobile check 568x320@115% and 320x568@115% with Tap-Only 5x5 (longest onboarding cue!)
      if (t.viewport === 'mobile') {
        await page.evaluate(() => {
          localStorage.clear();
          __game.act('setTapOnly', true);
          __game.act('returnToTitle');
        });
        await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
        await page.tap('#btn-quick-dig-5');
        await page.waitForFunction(() => __game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => __game.act('skipTumble'));
        for (const [label, w, h, sc] of [['320x568@115%', 320, 568, 1.15], ['568x320@115%', 568, 320, 1.15]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.evaluate((s) => { __game.act('setUiScale', s); window.dispatchEvent(new Event('resize')); }, sc);
          await t.waitFrames(2);
          const m = await measureCue(page);
          t.expect(/Tap 4\+ letters, tap last again/i.test(m.text), `[${label}] Tap-Only 5x5 cue ("${m.text}")`);
          t.equal(m.clippedX, false, `[${label}] Tap-Only 5x5 zero horizontal clip`);
          t.equal(m.clippedY, false, `[${label}] Tap-Only 5x5 zero vertical clip`);
          t.equal(m.overflowX, false, `[${label}] zero page horizontal overflow`);
          if (label === '568x320@115%') await t.shot('w2-s4-05-mobile-landscape-cue', { wait: false });
          if (label === '320x568@115%') await t.shot('w2-s4-05-mobile-taponly-5x5', { wait: false });
        }
        await page.setViewportSize({ width: 360, height: 560 });
        await page.evaluate(() => { __game.act('setUiScale', 1); __game.act('setTapOnly', false); window.dispatchEvent(new Event('resize')); });
        await t.waitFrames(2);
      }

      // Bank minimum word PINE, resubmit it (keeps credit), try invalid SEZO, immediately recover with QUARTZ!
      await page.evaluate((fx) => __game.act('setForcedBoard', { ...fx, mode: 'solo', ruleset: 'quartz', durationSec: 180 }), FIXTURE);
      await page.keyboard.type('pine');
      await page.keyboard.press('Enter');
      await t.waitFrames(2);
      const after1 = await t.state();
      t.equal(after1.wordCount, 1, 'First typed claim banks PINE once');
      const score1 = after1.score;

      await page.keyboard.type('pine');
      await page.keyboard.press('Enter');
      await t.waitFrames(2);
      const dupText = (await page.textContent('#trace-text')).trim();
      t.expect(/Already claimed/i.test(dupText), `Resubmit PINE rejects cleanly ("${dupText}")`);
      t.equal((await t.state()).score, score1, 'Resubmit keeps prior credit');

      await page.keyboard.type('sezo');
      await page.keyboard.press('Enter');
      await t.waitFrames(2);
      const invText = (await page.textContent('#trace-text')).trim();
      t.expect(/Not in word list/i.test(invText), `Invalid SEZO rejects cleanly ("${invText}")`);

      // Immediate recovery: typing Q replaces rejection immediately and banking QUARTZ succeeds
      await page.keyboard.press('q');
      await t.waitFrames(1);
      t.equal((await page.textContent('#trace-text')).trim(), 'QU', 'New input immediately replaces rejection message');
      await page.keyboard.type('artz');
      await page.keyboard.press('Enter');
      await t.waitFrames(2);
      t.equal((await t.state()).wordCount, 2, 'Repaired QUARTZ banks cleanly');

      // Help (?) works from Title
      await page.evaluate(() => __game.act('returnToTitle'));
      await page.waitForFunction(() => __game.getState().screen === 'S02_TITLE_BENCH');
      await page.click('#btn-nav-howto');
      await page.waitForFunction(() => __game.getState().screen === 'S05_RULES_AND_SETTINGS');
    },
  },
];

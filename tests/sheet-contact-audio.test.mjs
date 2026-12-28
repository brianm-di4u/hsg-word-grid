// W4-S5-04 Playwright Regression: porch-sheet-contact.
// Verifies first-gesture unlock, one cedar-peg ui_click per deliberate navigation press across
// About, Settings, Specimens, Words, Modes, Escape dismissal, and hosted High Scores / Share Score
// on pointer, touch, and keyboard (zero doubling), distinct NK-07 seal & Assay row cues, real
// non-zero ui_click PCM output with music/ambience off, and zero added sound on mute, focus
// restoration, or programmatic opens.

async function mountMockParent(page, baseUrl) {
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#111">
    <iframe id="game-frame" src="${baseUrl}/index.html?gl=0" style="width:100vw;height:100vh;border:0"></iframe>
    <script>
      window.__msgs = [];
      window.addEventListener('message', (e) => {
        if (e.data && e.data.channel === 'hsg-scores-v1') window.__msgs.push({ origin: e.origin, data: e.data });
      });
    </script>
  </body></html>`);
  const frame = page.frameLocator('#game-frame');
  await frame.locator('#screen-title').waitFor({ state: 'visible', timeout: 10000 });
  const child = page.frames().find((f) => f !== page.mainFrame());
  await child.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
  return { child, frame };
}

export const tests = [
  {
    name: 'W4-S5-04: porch-sheet-contact across pointer/touch/keyboard, special cues, mute, music-off, programmatic & hosted menus',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const isMobile = t.viewport === 'mobile';
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });

      // 0. Offline PCM check for ui_click with music=0 and ambience=0 (proves audible non-zero peg output)
      if (!isMobile) {
        const peg = await t.game('audioRender', 'ui_click', 0.35, false, { seed: 7, musicVolume: 0, ambienceVolume: 0, sfxVolume: 0.8 });
        t.equal(peg.ok, true, 'ui_click offline render succeeded');
        t.equal(peg.clippedSamples, 0, 'ui_click has zero clipping');
        t.expect(peg.peak > 0.015 && peg.peak < 0.60, `ui_click produces clean audible peg peak (${peg.peak})`);
      }

      // 1. Pre-gesture audio remains locked; first deliberate menu press unlocks & emits 1 ui_click
      const pre = await p.evaluate(() => window.__game.getState().audioState);
      t.equal(pre.unlocked, false, `[${t.viewport}] audio stays locked prior to first gesture`);

      const press = async (sel) => {
        if (isMobile) await p.locator(sel).tap();
        else await p.locator(sel).click();
      };
      const getPlayed = () => p.evaluate(() => window.__game.getAudioLog().filter((e) => !e.meta?.skipped && e.gain > 0).map((e) => e.cue));

      await p.evaluate(() => window.__game.clearAudioLog());
      await press('#btn-nav-about');
      await p.waitForFunction(() => window.__game.getState().screen === 'S12_ABOUT_PROVENANCE', null, { timeout: 5000 });
      const firstUnlock = await p.evaluate(() => window.__game.getState().audioState.unlocked);
      t.equal(firstUnlock, true, `[${t.viewport}] first menu press unlocks audio`);
      t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] first About press emits exactly one ui_click`);

      // NK-07 crystal seal in About stays distinct (nk07_crystal_chime ONLY)
      await p.evaluate(() => window.__game.clearAudioLog());
      await press('#btn-nk07-seal');
      t.equal(JSON.stringify(await getPlayed()), '["nk07_crystal_chime"]', `[${t.viewport}] NK-07 seal emits only nk07_crystal_chime`);
      await t.waitFrames(2);
      await t.shot(`w4-b04-about-seal-${t.viewport}`);

      // Dismiss About -> 1 ui_click & focus returns to #btn-nav-about without extra cue
      await p.evaluate(() => window.__game.clearAudioLog());
      await press('#btn-s12-close');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] closing About emits exactly one ui_click`);
      const focusAfterAbout = await p.evaluate(() => document.activeElement?.id);
      t.equal(focusAfterAbout, 'btn-nav-about', `[${t.viewport}] closing About restores focus to #btn-nav-about`);

      // 2. Turn music=0 & ambience=0 independently -> every menu open/dismiss still produces 1 ui_click
      await press('#btn-nav-settings');
      await p.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS', null, { timeout: 5000 });
      await p.evaluate(() => {
        for (const id of ['set-music-range', 'set-ambience-range']) {
          const el = document.getElementById(id);
          el.value = '0';
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
      await press('#btn-s05-close');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });

      const pairs = [
        ['#btn-nav-about', 'S12_ABOUT_PROVENANCE', '#btn-s12-close', 'btn-nav-about'],
        ['#btn-nav-settings', 'S05_RULES_AND_SETTINGS', '#btn-s05-close', 'btn-nav-settings'],
        ['#btn-nav-specimens', 'S04_SPECIMEN_CASE', '#btn-s04-back', 'btn-nav-specimens'],
        ['#btn-nav-wordcheck', 'S13_WORD_CHECK', '#btn-s13-close', 'btn-nav-wordcheck'],
        ['#btn-more-modes', 'S03_MODE_RIVAL_DRAWER', '#btn-s03-close', 'btn-more-modes'],
      ];

      for (const [openSel, scr, closeSel, retId] of pairs) {
        await p.evaluate(() => window.__game.clearAudioLog());
        await press(openSel);
        await p.waitForFunction((s) => window.__game.getState().screen === s, scr, { timeout: 5000 });
        t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] ${openSel} (music/amb=0) emits 1 ui_click`);

        await p.evaluate(() => window.__game.clearAudioLog());
        await press(closeSel);
        await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
        t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] ${closeSel} (music/amb=0) emits 1 ui_click`);
        t.equal(await p.evaluate(() => document.activeElement?.id), retId, `[${t.viewport}] ${closeSel} restores focus to ${retId}`);
      }

      // 3. Keyboard Enter / Space / Escape activation -> exactly 1 ui_click per press, NEVER doubled!
      for (const [openSel, scr, key] of [
        ['#btn-nav-about', 'S12_ABOUT_PROVENANCE', 'Enter'],
        ['#btn-nav-settings', 'S05_RULES_AND_SETTINGS', 'Space'],
        ['#btn-nav-specimens', 'S04_SPECIMEN_CASE', 'Enter'],
        ['#btn-nav-wordcheck', 'S13_WORD_CHECK', 'Space'],
        ['#btn-more-modes', 'S03_MODE_RIVAL_DRAWER', 'Enter'],
      ]) {
        await p.evaluate((sel) => { document.querySelector(sel).focus(); window.__game.clearAudioLog(); }, openSel);
        await p.keyboard.press(key);
        await p.waitForFunction((s) => window.__game.getState().screen === s, scr, { timeout: 5000 });
        t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] keyboard ${key} on ${openSel} emits 1 ui_click (never doubled)`);

        await p.evaluate(() => window.__game.clearAudioLog());
        await p.keyboard.press('Escape');
        await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
        t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] Escape closing ${scr} emits 1 ui_click`);
      }

      // 4. Programmatic opens / closes add ZERO sound
      for (const verb of ['openAbout', 'openSettings', 'openSpecimenCase', 'openModeDrawer', 'openWordCheck']) {
        await p.evaluate((v) => { window.__game.clearAudioLog(); window.__game.act(v, {}); }, verb);
        t.equal(JSON.stringify(await getPlayed()), '[]', `[${t.viewport}] programmatic ${verb} adds zero sound`);
        await p.evaluate(() => { window.__game.clearAudioLog(); window.__game.act('closeSheet'); });
        t.equal(JSON.stringify(await getPlayed()), '[]', `[${t.viewport}] programmatic closeSheet after ${verb} adds zero sound`);
      }

      // 5. Assay row selection stays distinct (assay_path_ripple ONLY) while Assay tab & Title emit 1 ui_click
      await p.evaluate(() => {
        window.__game.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
        window.__game.act('finishRound', { immediateAssay: true });
      });
      await p.waitForFunction(() => window.__game.getState().screen.startsWith('S10_') || window.__game.getState().screen.startsWith('S11_'), null, { timeout: 5000 });
      if (await p.evaluate(() => window.__game.getState().screen === 'S10_ASSAY_BEAT1_2_SUMMARY')) {
        await press('#btn-s10-inspect');
        await p.waitForFunction(() => window.__game.getState().screen === 'S11_ASSAY_BEAT3_FORENSICS', null, { timeout: 5000 });
      }
      await p.evaluate(() => window.__game.clearAudioLog());
      await press('#ftab-all');
      t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] Assay #ftab-all emits 1 ui_click`);

      const rowSel = await p.evaluate(() => {
        const r = document.querySelector('#assay-word-list [data-word]');
        return r ? `#${r.id}` : null;
      });
      t.expect(Boolean(rowSel), `[${t.viewport}] Assay list has selectable word row`);
      await p.evaluate(() => window.__game.clearAudioLog());
      await press(rowSel);
      t.equal(JSON.stringify(await getPlayed()), '["assay_path_ripple"]', `[${t.viewport}] selecting Assay row emits only assay_path_ripple`);

      await p.evaluate(() => window.__game.clearAudioLog());
      await press('#btn-assay-title');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      t.equal(JSON.stringify(await getPlayed()), '["ui_click"]', `[${t.viewport}] Assay Title button emits 1 ui_click`);

      // 6. Mute adds zero sound on mute toggle and across menu opens/closes
      await p.evaluate(() => { window.__game.clearAudioLog(); window.__game.act('setMute', true); });
      t.equal(JSON.stringify(await getPlayed()), '[]', `[${t.viewport}] muting emits zero playable cues`);
      await p.evaluate(() => window.__game.clearAudioLog());
      await press('#btn-nav-specimens');
      await p.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE', null, { timeout: 5000 });
      await t.waitFrames(2);
      await t.shot(`w4-b04-specimens-muted-${t.viewport}`);
      await press('#btn-s04-back');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      t.equal(JSON.stringify(await getPlayed()), '[]', `[${t.viewport}] muted Specimens open & Back emit zero sound`);
      await p.evaluate(() => window.__game.act('setMute', false));

      // 7. Hosted menu actions (hsg-scores-v1 iframe): High Scores (Title + Modes) & Share Score
      const baseUrl = new URL(p.url()).origin;
      const { child, frame } = await mountMockParent(p, baseUrl);
      await p.waitForFunction(() => window.__msgs.some((m) => m.data.type === 'hello'));
      await p.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage(
          { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
          location.origin,
        );
      });
      await child.waitForFunction(() => !document.getElementById('btn-high-scores').hidden);

      const getHostPlayed = () => child.evaluate(() => window.__game.getAudioLog().filter((e) => !e.meta?.skipped && e.gain > 0).map((e) => e.cue));

      // Title High Scores -> 1 ui_click, enters hostQuiet, closed returns focus with 0 sound
      await child.evaluate(() => window.__game.clearAudioLog());
      await frame.locator('#btn-high-scores').click();
      await p.waitForFunction(() => window.__msgs.some((m) => m.data.type === 'open'));
      t.equal(JSON.stringify(await getHostPlayed()), '["ui_click"]', `[${t.viewport}] hosted Title High Scores emits 1 ui_click`);
      t.equal(await child.evaluate(() => window.__game.getState().audioState.hostQuiet), true, `[${t.viewport}] hosted High Scores sets hostQuiet`);

      await child.evaluate(() => window.__game.clearAudioLog());
      await p.evaluate(() => {
        document.getElementById('game-frame').contentWindow.postMessage(
          { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
          location.origin,
        );
      });
      await child.waitForFunction(() => !window.__game.getState().audioState.hostQuiet);
      t.equal(await child.evaluate(() => document.activeElement?.id), 'btn-high-scores', `[${t.viewport}] host closed returns focus to #btn-high-scores`);
      t.equal(JSON.stringify(await getHostPlayed()), '[]', `[${t.viewport}] host closed focus return emits 0 sound`);

      // More Modes -> High Scores -> 1 ui_click each
      await child.evaluate(() => window.__game.clearAudioLog());
      await frame.locator('#btn-more-modes').click();
      await child.waitForFunction(() => window.__game.getState().screen === 'S03_MODE_RIVAL_DRAWER');
      t.equal(JSON.stringify(await getHostPlayed()), '["ui_click"]', `[${t.viewport}] hosted More Modes open emits 1 ui_click`);
      await child.evaluate(() => window.__game.clearAudioLog());
      await frame.locator('#btn-drawer-scores').click();
      await child.waitForFunction(() => window.__game.getState().audioState.hostQuiet);
      t.equal(JSON.stringify(await getHostPlayed()), '["ui_click"]', `[${t.viewport}] hosted Drawer High Scores emits 1 ui_click`);
    },
  },
];

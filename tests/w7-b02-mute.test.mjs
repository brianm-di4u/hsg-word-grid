// WF-7 Wave 7 Batch W7-B02 Browser Regression (W6-S5-01 / CD-WF6-32):
// Verifies synced >=44px Mute All Audio switches in S05 Settings (#btn-set-mute) and
// S08 Pause Options (#btn-pause-mute), 0px overflow across 1280x800 / 390x844 / 320x568 / 568x320,
// polite ARIA announcements on toggleMute() and global Alt+M outside active play,
// and guarded v > 0 slider auto-unmute (never unmuting other buses when dragged to 0%).

async function waitBootReady(page) {
  await page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 12000 });
}

export const tests = [
  {
    name: 'W7-B02 (W6-S5-01): synced >=44px Mute All Audio switches in S08 Pause Options & S05 Settings + global Alt+M ARIA',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(15000);
      const vp = t.viewport === 'desktop' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      await t.page.setViewportSize(vp);
      await waitBootReady(t.page);

      // Start active play via real click (unlocks audio), then mute via #btn-mute
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 6000 },
      );
      await t.page.evaluate(() => window.__game.act('freezeFx', true));
      await t.page.click('#btn-mute');
      await t.waitFrames(1);

      const afterHudMute = await t.page.evaluate(() => ({
        muted: window.__game.getState().audioState.muted,
        hudPressed: document.getElementById('btn-mute')?.getAttribute('aria-pressed'),
        setChecked: document.getElementById('btn-set-mute')?.getAttribute('aria-checked'),
        pauseChecked: document.getElementById('btn-pause-mute')?.getAttribute('aria-checked'),
        polite: document.getElementById('sr-live-polite')?.textContent?.trim() || '',
      }));
      t.equal(afterHudMute.muted, true, `[${t.viewport}] #btn-mute sets audio.muted === true`);
      t.equal(afterHudMute.hudPressed, 'true', `[${t.viewport}] #btn-mute aria-pressed='true'`);
      t.equal(afterHudMute.setChecked, 'true', `[${t.viewport}] #btn-set-mute synced to aria-checked='true'`);
      t.equal(afterHudMute.pauseChecked, 'true', `[${t.viewport}] #btn-pause-mute synced to aria-checked='true'`);
      t.equal(afterHudMute.polite, 'Audio muted.', `[${t.viewport}] toggleMute() emits polite ARIA 'Audio muted.'`);

      // Open S08 Pause -> Options tab
      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED');
      await t.page.click('#ptab-options');
      await t.waitFrames(2);

      const pauseGeom = await t.page.evaluate(() => {
        const panel = document.getElementById('ppanel-options');
        const sw = document.getElementById('btn-pause-mute');
        const r = sw?.getBoundingClientRect();
        return {
          role: sw?.getAttribute('role'),
          checked: sw?.getAttribute('aria-checked'),
          label: sw?.textContent?.trim() || '',
          height: r ? Number(r.height.toFixed(2)) : 0,
          width: r ? Number(r.width.toFixed(2)) : 0,
          overflowX: panel ? panel.scrollWidth - panel.clientWidth : 0,
        };
      });
      t.equal(pauseGeom.role, 'switch', `[${t.viewport}] #btn-pause-mute has role='switch'`);
      t.equal(pauseGeom.checked, 'true', `[${t.viewport}] #btn-pause-mute reflects muted === true`);
      t.expect(/Mute All Audio/i.test(pauseGeom.label), `[${t.viewport}] #btn-pause-mute label is 'Mute All Audio'`);
      t.expect(pauseGeom.height >= 44, `[${t.viewport}] #btn-pause-mute height >= 44px (${pauseGeom.height}px)`);
      t.expect(pauseGeom.overflowX <= 0, `[${t.viewport}] #ppanel-options 0px horizontal overflow (${pauseGeom.overflowX})`);
      await t.shot(`w7-b02-pause-mute-${t.viewport}`);

      // Toggle #btn-pause-mute -> unmutes, syncs #btn-mute/#btn-set-mute, announces politely, plays audible ui_click
      await t.page.evaluate(() => window.__game.clearAudioLog());
      await t.page.click('#btn-pause-mute');
      await t.waitFrames(1);
      const afterPauseUnmute = await t.page.evaluate(() => {
        const log = window.__game.getAudioLog();
        const clickEv = log.find((e) => e.cue === 'ui_click' && !e.meta?.skipped && e.gain > 0);
        return {
          muted: window.__game.getState().audioState.muted,
          hudPressed: document.getElementById('btn-mute')?.getAttribute('aria-pressed'),
          pauseChecked: document.getElementById('btn-pause-mute')?.getAttribute('aria-checked'),
          setChecked: document.getElementById('btn-set-mute')?.getAttribute('aria-checked'),
          polite: document.getElementById('sr-live-polite')?.textContent?.trim() || '',
          hasAudibleClick: Boolean(clickEv),
          clickControlId: clickEv?.meta?.controlId || null,
        };
      });
      t.equal(afterPauseUnmute.muted, false, `[${t.viewport}] toggling #btn-pause-mute clears muted`);
      t.equal(afterPauseUnmute.hudPressed, 'false', `[${t.viewport}] #btn-mute synced to false`);
      t.equal(afterPauseUnmute.pauseChecked, 'false', `[${t.viewport}] #btn-pause-mute synced to false`);
      t.equal(afterPauseUnmute.setChecked, 'false', `[${t.viewport}] #btn-set-mute synced to false`);
      t.equal(afterPauseUnmute.polite, 'Audio unmuted.', `[${t.viewport}] polite ARIA confirms unmute`);
      t.equal(afterPauseUnmute.hasAudibleClick, true, `[${t.viewport}] unmuting via #btn-pause-mute plays audible confirmation cue`);
      t.equal(afterPauseUnmute.clickControlId, 'btn-pause-mute', `[${t.viewport}] confirmation cue tagged with btn-pause-mute`);

      // Re-mute in Pause Options, then exit to S02 Title and open S05 Settings
      await t.page.click('#btn-pause-mute');
      await t.waitFrames(1);
      await t.page.evaluate(() => window.__game.act('returnToTitle'));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
      await t.page.click('#btn-nav-settings');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS');
      await t.page.click('#rtab-settings');
      await t.waitFrames(2);

      // Verify compact 320x568 and 568x320 zero overflow and >=44px target height on mobile
      const checkSizes = t.viewport === 'mobile'
        ? [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 568, height: 320 }]
        : [{ width: 1280, height: 800 }];
      for (const sz of checkSizes) {
        await t.page.setViewportSize(sz);
        await t.waitFrames(2);
        const setGeom = await t.page.evaluate(() => {
          const panel = document.getElementById('rpanel-settings');
          const body = document.querySelector('#sheet-settings .sheet__body');
          const sw = document.getElementById('btn-set-mute');
          const r = sw?.getBoundingClientRect();
          return {
            role: sw?.getAttribute('role'),
            checked: sw?.getAttribute('aria-checked'),
            label: sw?.textContent?.trim() || '',
            height: r ? Number(r.height.toFixed(2)) : 0,
            panelOverflowX: panel ? panel.scrollWidth - panel.clientWidth : 0,
            bodyOverflowX: body ? body.scrollWidth - body.clientWidth : 0,
          };
        });
        const tag = `[${t.viewport} ${sz.width}x${sz.height}]`;
        t.equal(setGeom.role, 'switch', `${tag} #btn-set-mute has role='switch'`);
        t.equal(setGeom.checked, 'true', `${tag} #btn-set-mute reflects persisted muted === true`);
        t.expect(/Mute All Audio/i.test(setGeom.label), `${tag} #btn-set-mute label is 'Mute All Audio'`);
        t.expect(setGeom.height >= 44, `${tag} #btn-set-mute height >= 44px (${setGeom.height}px)`);
        t.expect(setGeom.panelOverflowX <= 0 && setGeom.bodyOverflowX <= 0, `${tag} 0px overflow (${setGeom.panelOverflowX}/${setGeom.bodyOverflowX})`);
      }
      await t.page.setViewportSize(vp);
      await t.waitFrames(2);
      await t.shot(`w7-b02-settings-mute-${t.viewport}`);

      // Toggle #btn-set-mute -> unmutes, syncs #btn-mute, plays audible confirmation cue
      await t.page.evaluate(() => window.__game.clearAudioLog());
      await t.page.click('#btn-set-mute');
      await t.waitFrames(1);
      const afterSetUnmute = await t.page.evaluate(() => {
        const log = window.__game.getAudioLog();
        const clickEv = log.find((e) => e.cue === 'ui_click' && !e.meta?.skipped && e.gain > 0);
        return {
          muted: window.__game.getState().audioState.muted,
          hudPressed: document.getElementById('btn-mute')?.getAttribute('aria-pressed'),
          setChecked: document.getElementById('btn-set-mute')?.getAttribute('aria-checked'),
          polite: document.getElementById('sr-live-polite')?.textContent?.trim() || '',
          hasAudibleClick: Boolean(clickEv),
          clickControlId: clickEv?.meta?.controlId || null,
        };
      });
      t.equal(afterSetUnmute.muted, false, `[${t.viewport}] toggling #btn-set-mute unmutes audio`);
      t.equal(afterSetUnmute.hudPressed, 'false', `[${t.viewport}] #btn-mute synced to false`);
      t.equal(afterSetUnmute.setChecked, 'false', `[${t.viewport}] #btn-set-mute synced to false`);
      t.equal(afterSetUnmute.polite, 'Audio unmuted.', `[${t.viewport}] polite ARIA confirms unmute`);
      t.equal(afterSetUnmute.hasAudibleClick, true, `[${t.viewport}] unmuting via #btn-set-mute plays audible confirmation cue`);
      t.equal(afterSetUnmute.clickControlId, 'btn-set-mute', `[${t.viewport}] confirmation cue tagged with btn-set-mute`);

      // Global Alt+M outside active play (on S05 Settings and S02 Title) announces politely & syncs switch
      await t.page.keyboard.press('Alt+m');
      await t.waitFrames(1);
      const altMute = await t.page.evaluate(() => ({
        muted: window.__game.getState().audioState.muted,
        setChecked: document.getElementById('btn-set-mute')?.getAttribute('aria-checked'),
        polite: document.getElementById('sr-live-polite')?.textContent?.trim() || '',
      }));
      t.equal(altMute.muted, true, `[${t.viewport}] global Alt+M mutes inside S05 Settings`);
      t.equal(altMute.setChecked, 'true', `[${t.viewport}] global Alt+M syncs #btn-set-mute`);
      t.equal(altMute.polite, 'Audio muted.', `[${t.viewport}] global Alt+M emits polite ARIA 'Audio muted.'`);

      await t.page.click('#btn-s05-close');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
      await t.page.keyboard.press('Alt+m');
      await t.waitFrames(1);
      const altUnmute = await t.page.evaluate(() => ({
        muted: window.__game.getState().audioState.muted,
        polite: document.getElementById('sr-live-polite')?.textContent?.trim() || '',
      }));
      t.equal(altUnmute.muted, false, `[${t.viewport}] global Alt+M unmutes on S02 Title`);
      t.equal(altUnmute.polite, 'Audio unmuted.', `[${t.viewport}] global Alt+M emits polite ARIA 'Audio unmuted.' on Title`);
    },
  },
  {
    name: 'W7-B02 (W6-S5-01): guarded slider auto-unmute clears mute strictly on v > 0 and never unmutes on 0% drag',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      t.page.setDefaultTimeout(15000);
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await waitBootReady(t.page);

      // Unlock audio via Settings button click, then set SFX=80% and mute
      await t.page.click('#btn-nav-settings');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS');
      await t.page.click('#rtab-settings');
      await t.page.evaluate(() => {
        const sfx = document.getElementById('set-sfx-range');
        sfx.value = '80';
        sfx.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.page.click('#btn-set-mute');
      await t.waitFrames(1);
      t.equal(await t.page.evaluate(() => window.__game.getState().audioState.muted), true, 'Settings starts muted');

      // 1. CD-WF6-32 guard: dragging SFX down to 0% while muted MUST NOT unmute other buses!
      await t.page.evaluate(() => {
        window.__game.clearAudioLog();
        const sfx = document.getElementById('set-sfx-range');
        sfx.value = '0';
        sfx.dispatchEvent(new Event('input', { bubbles: true }));
        sfx.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.waitFrames(1);
      const afterZero = await t.page.evaluate(() => ({
        muted: window.__game.getState().audioState.muted,
        sfxVolume: window.__game.getState().sfxVolume,
        setChecked: document.getElementById('btn-set-mute')?.getAttribute('aria-checked'),
        playedAudition: window.__game.getAudioLog().some((e) => e.cue === 'audition_sfx_slider' && !e.meta?.skipped && e.gain > 0),
      }));
      t.equal(afterZero.sfxVolume, 0, 'SFX volume updated to 0');
      t.equal(afterZero.muted, true, 'CD-WF6-32: dragging slider to 0% while muted preserves master mute');
      t.equal(afterZero.setChecked, 'true', '#btn-set-mute stays aria-checked="true" on 0% drag');
      t.equal(afterZero.playedAudition, false, '0% drag while muted does not unmute/audition');

      // 2. Raising SFX slider to 90% (> 0%) while muted auto-clears mute & fires non-skipped audition
      await t.page.evaluate(() => {
        window.__game.clearAudioLog();
        const sfx = document.getElementById('set-sfx-range');
        sfx.value = '90';
        sfx.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.waitFrames(1);
      const afterRaise = await t.page.evaluate(() => {
        const log = window.__game.getAudioLog();
        const aud = log.find((e) => e.cue === 'audition_sfx_slider' && !e.meta?.skipped && e.gain > 0);
        return {
          muted: window.__game.getState().audioState.muted,
          sfxVolume: window.__game.getState().sfxVolume,
          setChecked: document.getElementById('btn-set-mute')?.getAttribute('aria-checked'),
          pauseChecked: document.getElementById('btn-pause-mute')?.getAttribute('aria-checked'),
          hudPressed: document.getElementById('btn-mute')?.getAttribute('aria-pressed'),
          polite: document.getElementById('sr-live-polite')?.textContent?.trim() || '',
          hasAudition: Boolean(aud),
        };
      });
      t.equal(afterRaise.sfxVolume, 0.9, 'SFX volume updated to 0.90');
      t.equal(afterRaise.muted, false, 'Raising SFX slider > 0% automatically clears master mute');
      t.equal(afterRaise.setChecked, 'false', '#btn-set-mute updated to aria-checked="false"');
      t.equal(afterRaise.pauseChecked, 'false', '#btn-pause-mute updated to aria-checked="false"');
      t.equal(afterRaise.hudPressed, 'false', '#btn-mute updated to aria-pressed="false"');
      t.equal(afterRaise.polite, 'Audio unmuted.', 'Auto-unmute emits polite ARIA announcement');
      t.equal(afterRaise.hasAudition, true, 'Non-skipped audition_sfx_slider recorded after auto-unmute');

      // 3. Same guarded auto-unmute inside S08 Pause Options (without restarting paused music scheduler!)
      await t.page.click('#btn-s05-close');
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.click('#btn-mute');
      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED');
      await t.page.click('#ptab-options');
      await t.waitFrames(1);

      await t.page.evaluate(() => {
        window.__game.clearAudioLog();
        const mus = document.getElementById('pause-music-range');
        mus.value = '0';
        mus.dispatchEvent(new Event('change', { bubbles: true }));
      });
      t.equal(await t.page.evaluate(() => window.__game.getState().audioState.muted), true, 'Pause Options 0% drag keeps mute');

      await t.page.evaluate(() => {
        window.__game.clearAudioLog();
        const sfx = document.getElementById('pause-sfx-range');
        sfx.value = '85';
        sfx.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await t.waitFrames(1);
      const afterPauseRaise = await t.page.evaluate(() => ({
        muted: window.__game.getState().audioState.muted,
        schedulerActive: window.__game.getState().audioState.schedulerActive,
        pauseChecked: document.getElementById('btn-pause-mute')?.getAttribute('aria-checked'),
        hasAudition: window.__game.getAudioLog().some((e) => e.cue === 'audition_sfx_slider' && !e.meta?.skipped && e.gain > 0),
      }));
      t.equal(afterPauseRaise.muted, false, 'Pause Options slider > 0% auto-unmutes');
      t.equal(afterPauseRaise.pauseChecked, 'false', '#btn-pause-mute updated to false');
      t.equal(afterPauseRaise.hasAudition, true, 'Pause Options slider fires non-skipped audition cue');
      t.equal(afterPauseRaise.schedulerActive, false, 'Pause Options slider auto-unmute keeps Pause music scheduler halted');
    },
  },
];

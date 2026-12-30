// Batch W5-B05 Playwright Regression Suite covering all 4 findings:
//   - W6-S5-03 (CD-WF6-26): Single authoritative desktop draining-sand hourglass timer, Last Light ochre,
//                           expanded #desktop-ledger height, Relaxed #btn-finish-assay, 0.000 CLS.
//   - W6-S2-03: Pause Options Cube Letter Orientation (Auto/Aligned/Random >=44px, zero overflow on desktop & 360px
//               mobile, 0-leak Pause Veil, live update + persistence + upright resume without restarting round)
//               and Pause Rules engraved base-line explanation.
//   - W6-S5-04: Desktop (1280x800) Mode Drawer #s03-orient-hint renders unclipped with >=4px clearance & 0px overflow.
//   - W6-S5-02: Offline default-volume peaks for reject_too_short [0.07, 0.12] and trace_peel [0.055, 0.09] above
//               active_sluice ambience, plus full-volume worst-case stress mix < 0.85 with 0 clipped samples.

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const ORIENTS_4X4 = [
  90, 180, 270, 90,
  180, 90, 270, 180,
  90, 270, 180, 90,
  270, 90, 180, 270,
];

async function waitBoot(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady && window.__game.getState().headingFontSettled),
    null,
    { timeout: 15000 },
  );
  await t.page.evaluate(() => window.__game.act('freezeFx', true));
  await t.waitFrames(2);
}

export const tests = [
  {
    name: 'W5-B05 (W6-S5-03): desktop single authoritative hourglass timer at 1280x800 & 1024x600, Last Light, expanded ledger, Relaxed parity & 0.000 CLS',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      window.__w5b05Cls = 0;
      window.__w5b05Shifts = [];
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (!e.hadRecentInput) {
              window.__w5b05Cls += e.value;
              window.__w5b05Shifts.push(+e.value.toFixed(6));
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {}
    },
    async run(t) {
      await waitBoot(t);
      const isDesktop = t.viewport === 'desktop';

      // Launch timed 4x4 Solo round and inspect at 3:00 and Last Light 0:12
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 42,
      });
      await t.game('act', 'setTimeRemaining', 180000);
      await t.waitFrames(2);

      const measureTimers = async () => t.page.evaluate(() => {
        const isVis = (id) => {
          const el = document.getElementById(id);
          if (!el || el.hidden || el.closest('[hidden]')) return false;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const hgCard = document.getElementById('hud-hourglass-card');
        const hgSvg = document.getElementById('hud-hourglass-desktop');
        const ledger = document.getElementById('desktop-ledger');
        const finish = document.getElementById('btn-finish-assay');
        return {
          timerBoxVis: isVis('hud-timer-box'),
          timerValVis: isVis('hud-timer-val'),
          hgCardVis: isVis('hud-hourglass-card'),
          hgTimeVis: isVis('hud-hourglass-time'),
          hgSvgVis: isVis('hud-hourglass-desktop'),
          hgCompactVis: isVis('hud-hourglass-compact'),
          visibleCountdownCount: ['hud-timer-val', 'hud-hourglass-time'].filter(isVis).length,
          hgTimeText: document.getElementById('hud-hourglass-time')?.textContent?.trim() || '',
          hgLabelText: document.getElementById('hud-hourglass-label')?.textContent?.trim() || '',
          hgLastLight: Boolean(hgCard?.classList?.contains('is-last-light')),
          hgSvgH: hgSvg ? +hgSvg.getBoundingClientRect().height.toFixed(1) : 0,
          ledgerH: ledger ? +ledger.getBoundingClientRect().height.toFixed(1) : 0,
          finishVis: isVis('btn-finish-assay'),
          finishRect: finish ? { w: +finish.getBoundingClientRect().width.toFixed(1), h: +finish.getBoundingClientRect().height.toFixed(1) } : null,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          cls: +(window.__w5b05Cls || 0).toFixed(6),
        };
      });

      const mid = await measureTimers();
      t.equal(mid.visibleCountdownCount, 1, `[${t.viewport}] exactly one visible MM:SS countdown in timed play`);
      t.equal(mid.overflowX, false, `[${t.viewport}] zero horizontal overflow`);
      if (isDesktop) {
        t.equal(mid.timerBoxVis, false, '[desktop 1280x800] redundant #hud-timer-box is hidden');
        t.equal(mid.hgCardVis && mid.hgSvgVis && mid.hgTimeVis, true, '[desktop 1280x800] #hud-hourglass-card + SVG + time visible');
        t.equal(mid.hgTimeText, '3:00', '[desktop 1280x800] hourglass displays 3:00');
        t.expect(mid.hgSvgH >= 70, `[desktop 1280x800] desktop hourglass SVG full height (${mid.hgSvgH}px >= 70px)`);
        t.expect(mid.ledgerH >= 440, `[desktop 1280x800] reclaimed #desktop-ledger height (${mid.ledgerH}px >= 440px vs 408.6px baseline)`);
      } else {
        t.equal(mid.timerBoxVis && mid.hgCompactVis, true, '[mobile] compact #hud-timer-box + hourglass visible');
        t.equal(mid.hgCardVis, false, '[mobile] desktop #hud-hourglass-card hidden');
      }

      // Advance into Last Light (0:12)
      await t.game('act', 'setTimeRemaining', 12000);
      await t.waitFrames(2);
      const ll = await measureTimers();
      t.equal(ll.visibleCountdownCount, 1, `[${t.viewport}] Last Light keeps single visible countdown`);
      if (isDesktop) {
        t.equal(ll.hgLastLight, true, '[desktop] hourglass card enters Dusk Ochre .is-last-light');
        t.equal(ll.hgLabelText, 'Last Light', '[desktop] hourglass label switches to Last Light');
        t.equal(ll.hgTimeText, '0:12', '[desktop] hourglass displays 0:12');
        t.equal(ll.cls, 0, `[desktop] 0.000 CLS across timed play + Last Light (got ${ll.cls})`);

        // Also check 1024x600 desktop viewport
        await t.page.setViewportSize({ width: 1024, height: 600 });
        await t.waitFrames(2);
        const d1024 = await measureTimers();
        t.equal(d1024.visibleCountdownCount, 1, '[desktop 1024x600] single visible countdown');
        t.equal(d1024.timerBoxVis, false, '[desktop 1024x600] redundant #hud-timer-box hidden');
        t.equal(d1024.hgCardVis && d1024.hgSvgVis, true, '[desktop 1024x600] #hud-hourglass-card + SVG visible');
        t.equal(d1024.overflowX, false, '[desktop 1024x600] zero horizontal overflow');
        t.expect(d1024.ledgerH >= 240, `[desktop 1024x600] expanded #desktop-ledger fits cleanly (${d1024.ledgerH}px)`);
        await t.page.setViewportSize({ width: 1280, height: 800 });
        await t.waitFrames(2);
      }

      // Relaxed mode preserves #btn-finish-assay cleanly
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'relaxed',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 0,
        seed: 42,
      });
      await t.waitFrames(2);
      const rel = await measureTimers();
      t.equal(rel.finishVis, true, `[${t.viewport}] Relaxed mode displays #btn-finish-assay`);
      t.expect(rel.finishRect.w >= 44 && rel.finishRect.h >= 44, `[${t.viewport}] Relaxed #btn-finish-assay >= 44px`);
      t.equal(rel.timerBoxVis, false, `[${t.viewport}] Relaxed hides #hud-timer-box`);
      t.equal(rel.hgCardVis, false, `[${t.viewport}] Relaxed hides #hud-hourglass-card`);
    },
  },
  {
    name: 'W5-B05 (W6-S2-03): Pause Rules explains engraved base-lines & Pause Options switches Cube Orientation live with >=44px targets and upright resume',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBoot(t);
      const isMobile = t.viewport === 'mobile';
      if (isMobile) {
        await t.page.setViewportSize({ width: 360, height: 640 });
        await t.waitFrames(2);
      }

      await t.page.evaluate(() => localStorage.clear());
      await t.game('act', 'setCubeOrientation', 'auto');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        cubeOrientations: ORIENTS_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 42,
      });
      // Claim QUARTZ before pausing so we prove resuming preserves round state cleanly
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await t.game('step', 400);
      const prePause = await t.state();
      t.equal(prePause.cubeOrientationMode, 'random', `[${t.viewport}] Solo Timed starts in Auto -> random rotated mode`);
      t.expect(prePause.score > 0 && prePause.wordCount === 1, `[${t.viewport}] Claimed word recorded prior to pause (score=${prePause.score})`);

      // Pause into S08_PAUSED_VEILED
      await t.page.click('#btn-pause');
      await t.waitFrames(2);
      const pausedSt = await t.state();
      t.equal(pausedSt.screen, 'S08_PAUSED_VEILED', `[${t.viewport}] Entered S08_PAUSED_VEILED`);

      // Check Pause -> Rules base-line explanation
      await t.page.click('#ptab-rules');
      await t.waitFrames(1);
      const rulesInfo = await t.page.evaluate(() => {
        const txt = document.getElementById('ppanel-rules')?.textContent?.trim() || '';
        return {
          text: txt,
          hasBaseLine: /base-line/i.test(txt),
          hasAmbiguous: /M,\s*W,\s*N,\s*and\s*Z/.test(txt),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      t.equal(rulesInfo.hasBaseLine && rulesInfo.hasAmbiguous, true, `[${t.viewport}] Pause -> Rules explains engraved base-lines on M, W, N, and Z`);
      t.equal(rulesInfo.overflowX, false, `[${t.viewport}] Pause -> Rules zero horizontal overflow`);

      // Check Pause -> Options Cube Letter Orientation radiogroup >=44px & switch to Aligned
      await t.page.click('#ptab-options');
      await t.waitFrames(1);
      const optCheck = await t.page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('#pause-orient-group [role="radio"]')).map((b) => {
          const r = b.getBoundingClientRect();
          return { id: b.id, val: b.getAttribute('data-orient-val'), w: +r.width.toFixed(1), h: +r.height.toFixed(1), checked: b.getAttribute('aria-checked') };
        });
        return {
          btns,
          hint: document.getElementById('pause-orient-hint')?.textContent?.trim() || '',
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      t.equal(optCheck.btns.length, 3, `[${t.viewport}] Pause -> Options renders 3 orientation choices`);
      for (const b of optCheck.btns) {
        t.expect(b.w >= 43.5 && b.h >= 43.5, `[${t.viewport}] ${b.id} meets >=44px touch floor (${b.w}x${b.h})`);
      }
      t.equal(optCheck.btns.find((b) => b.val === 'auto')?.checked, 'true', `[${t.viewport}] Auto initially checked`);
      t.equal(optCheck.overflowX, false, `[${t.viewport}] Pause -> Options zero horizontal overflow`);

      // Click Aligned while paused -> veil remains closed, setting persists, hint updates
      await t.page.click('#pause-orient-aligned');
      await t.waitFrames(1);
      const midPause = await t.page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}');
        const st = window.__game.getState();
        const rs = window.__game.getRenderStats?.() || {};
        const cv = document.getElementById('sluice-canvas');
        const ctx2d = cv ? cv.getContext('2d') : null;
        let maxCenterLuma = -1;
        if (ctx2d && cv.width > 10 && cv.height > 10) {
          const data = ctx2d.getImageData(Math.floor(cv.width * 0.3), Math.floor(cv.height * 0.3), Math.floor(cv.width * 0.4), Math.floor(cv.height * 0.4)).data;
          for (let i = 0; i < data.length; i += 16) {
            const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            if (luma > maxCenterLuma) maxCenterLuma = luma;
          }
        }
        return {
          screen: st.screen,
          veiled: Boolean(st.veiled),
          lastFrameVeiled: rs.lastFrameVeiled === true,
          lastFrameCubeDraws: rs.lastFrameCubeDraws ?? -1,
          cubesVisible: rs.cubesVisible === true,
          maxCenterLuma: Math.round(maxCenterLuma),
          alignedChecked: document.getElementById('pause-orient-aligned')?.getAttribute('aria-checked'),
          savedOrient: saved?.settings?.cubeOrientation,
          hint: document.getElementById('pause-orient-hint')?.textContent?.trim() || '',
        };
      });
      t.equal(midPause.screen, 'S08_PAUSED_VEILED', `[${t.viewport}] Switching orientation stays veiled in S08`);
      t.equal(midPause.veiled, true, `[${t.viewport}] Pause Veil stays veiled after orientation toggle`);
      t.equal(midPause.lastFrameVeiled && midPause.lastFrameCubeDraws === 0 && !midPause.cubesVisible, true, `[${t.viewport}] 0-leak Pause Veil holds lastFrameVeiled=true, lastFrameCubeDraws=0, cubesVisible=false`);
      t.expect(midPause.maxCenterLuma >= 0 && midPause.maxCenterLuma < 140, `[${t.viewport}] Veiled tray center leaks zero bright quartz pixels (maxLuma=${midPause.maxCenterLuma})`);
      t.equal(midPause.alignedChecked, 'true', `[${t.viewport}] Aligned radio checked`);
      t.equal(midPause.savedOrient, 'aligned', `[${t.viewport}] cubeOrientation='aligned' persisted to localStorage`);
      t.expect(/upright/i.test(midPause.hint), `[${t.viewport}] #pause-orient-hint updates to upright copy ("${midPause.hint}")`);

      // Resume Dig -> upright cubes with intact round score/words (no restart/corruption)
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] Resumed cleanly to S07_ACTIVE_PLAY`);
      t.equal(resumed.cubeOrientationSetting, 'aligned', `[${t.viewport}] cubeOrientationSetting === 'aligned'`);
      t.equal(resumed.cubeOrientationMode, 'aligned', `[${t.viewport}] cubeOrientationMode === 'aligned' on resume`);
      t.equal(resumed.cubeAngles.every((a) => a === 0), true, `[${t.viewport}] All cubes upright (0 deg) on resume`);
      t.equal(resumed.cubeOrientationUnderlines.every((u) => u === false), true, `[${t.viewport}] Base-line underlines removed in Aligned mode`);
      t.equal(resumed.score, prePause.score, `[${t.viewport}] Score preserved across pause orientation change`);
      t.equal(resumed.wordCount, prePause.wordCount, `[${t.viewport}] Claimed words preserved across pause orientation change`);
    },
  },
  {
    name: 'W5-B05 (W6-S5-04): desktop 1280x800 Mode Drawer #s03-orient-hint renders unclipped with >=4px bottom clearance and 0px scroll overflow',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      await waitBoot(t);
      await t.page.click('#btn-more-modes');
      await t.waitFrames(3);

      const drawer = await t.page.evaluate(() => {
        const body = document.querySelector('#sheet-modes .sheet__body');
        const hint = document.getElementById('s03-orient-hint');
        const br = body.getBoundingClientRect();
        const hr = hint.getBoundingClientRect();
        const small = Array.from(document.querySelectorAll('#sheet-modes button, #sheet-modes [role="tab"], #sheet-modes [role="radio"], #sheet-modes [role="switch"]'))
          .filter((el) => !el.hidden && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none')
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { id: el.id || el.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
          })
          .filter((b) => b.w > 0 && b.h > 0 && (b.w < 43.5 || b.h < 43.5));
        return {
          bodyBottom: +br.bottom.toFixed(1),
          hintBottom: +hr.bottom.toFixed(1),
          clearance: +(br.bottom - hr.bottom).toFixed(1),
          overflowY: body.scrollHeight - body.clientHeight,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          small,
          hintText: hint.textContent?.trim() || '',
        };
      });

      t.expect(drawer.clearance >= 4, `Desktop 1280x800 #s03-orient-hint bottom clearance >= 4px (got ${drawer.clearance}px; hintBottom=${drawer.hintBottom}, bodyBottom=${drawer.bodyBottom})`);
      t.equal(drawer.overflowY <= 0, true, `Desktop 1280x800 #sheet-modes .sheet__body zero micro-scroll (overflowY=${drawer.overflowY}px)`);
      t.equal(drawer.overflowX, false, 'Desktop 1280x800 Mode Drawer zero horizontal overflow');
      t.equal(drawer.small.length, 0, `All Mode Drawer controls >= 44px (${JSON.stringify(drawer.small)})`);
    },
  },
  {
    name: 'W5-B05 (W6-S5-02): offline reject_too_short [0.07, 0.12] & trace_peel [0.055, 0.09] default peaks above ambience with full-volume stress mix < 0.85 and 0 clips',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      await waitBoot(t);
      const audio = await t.page.evaluate(async () => {
        window.__FV = { sfxVolume: 0.85, musicVolume: 0.55, ambienceVolume: 0.55 };
        const measure = async (target, count = 8, seconds = 0.6) => {
          const peaks = [];
          let clips = 0;
          for (let seed = 1; seed <= count; seed++) {
            const r = await window.__game.audioRender(target, { seed, seconds });
            peaks.push(+(r.peak || 0).toFixed(4));
            clips += Number(r.clippedSamples || 0);
          }
          return { min: Math.min(...peaks), max: Math.max(...peaks), clips, peaks };
        };
        const defShort = await measure('reject_too_short', 8, 0.6);
        const defPeel = await measure('trace_peel', 8, 0.6);
        const defAmb = await measure('active_sluice', 4, 2.0);
        window.__FV = { sfxVolume: 1.0, musicVolume: 1.0, ambienceVolume: 1.0 };
        const fullStress = await measure('mix:act3-stacked-showdown', 4, 2.5);
        delete window.__FV;
        return { defShort, defPeel, defAmb, fullStress };
      });

      t.expect(audio.defShort.min >= 0.07 && audio.defShort.max <= 0.12, `reject_too_short default peak in [0.07, 0.12] (got ${audio.defShort.min}..${audio.defShort.max})`);
      t.expect(audio.defPeel.min >= 0.055 && audio.defPeel.max <= 0.09, `trace_peel default peak in [0.055, 0.09] (got ${audio.defPeel.min}..${audio.defPeel.max})`);
      t.expect(audio.defShort.min > audio.defAmb.max, `reject_too_short (${audio.defShort.min}) clears active_sluice ambience (${audio.defAmb.max})`);
      t.expect(audio.defPeel.min > audio.defAmb.max, `trace_peel (${audio.defPeel.min}) clears active_sluice ambience (${audio.defAmb.max})`);
      t.expect(audio.fullStress.max < 0.85, `full-volume stacked showdown peak < 0.85 (got ${audio.fullStress.max})`);
      t.equal(audio.defShort.clips + audio.defPeel.clips + audio.fullStress.clips, 0, '0 clipped samples across all rendered cues and full-volume mix');
    },
  },
];

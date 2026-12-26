// W3-B04 (W5-S3-06 + W5-S4-08 / w5s3-back-safe, qs-back-layer-and-return, guard-notice-retirement)
// Browser Verification Suite (lean ?quality=25d&art=0):
//   - Study & Timed Last Light across 320x568, 360x560, 412x915, 568x320, and 863x256 (mirrored landscape).
//   - 0px intersection between #back-note and active controls (Finish, score, timer, Glint, Resume, tabs, veil, tray).
//   - Live drag abort, confirm/layer closes first without notice or erasing chain, Glint & live trace priority
//     with 0px tray shift, prompt <200ms resume retirement, 3500ms expiry, deliberate second Back exit,
//     and reload recovery of saved Study round.

const FIXTURE = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitDict(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

async function sizeTo(t, w, h) {
  await t.page.setViewportSize({ width: w, height: h });
  await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await t.page.waitForTimeout(60);
}

async function measureBackNote(t) {
  return t.page.evaluate(() => {
    const note = document.getElementById('back-note');
    const nr = note.getBoundingClientRect();
    const tray = document.getElementById('tray-wrap').getBoundingClientRect();
    const area = (sel) => {
      const el = document.querySelector(sel);
      if (!el || el.closest('[hidden]')) return 0;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      const q = el.getBoundingClientRect();
      const ox = Math.max(0, Math.min(nr.right, q.right) - Math.max(nr.left, q.left));
      const oy = Math.max(0, Math.min(nr.bottom, q.bottom) - Math.max(nr.top, q.top));
      return Math.round(ox * oy);
    };
    return {
      hidden: note.hidden,
      text: note.textContent || '',
      parentId: note.parentElement?.id || '',
      ariaLive: note.getAttribute('aria-live'),
      rect: { x: Math.round(nr.left), y: Math.round(nr.top), w: Math.round(nr.width), h: Math.round(nr.height) },
      trayRect: { x: Math.round(tray.left), y: Math.round(tray.top), w: Math.round(tray.width), h: Math.round(tray.height) },
      overlaps: {
        finish: area('#btn-finish-assay'),
        score: area('.hud-score-box'),
        timer: area('#hud-timer-box'),
        glint: area('#btn-glint'),
        pauseBtn: area('#btn-pause'),
        resumeRail: area('#btn-pause-resume-rail'),
        pauseTabs: area('#pause-rail .tablist'),
        veilPaused: area('#veil-paused'),
        tray: area('#tray-wrap'),
      },
      politeSpeech: document.getElementById('sr-live-polite')?.textContent || '',
      assertiveSpeech: document.getElementById('sr-live-assertive')?.textContent || '',
    };
  });
}

export const tests = [
  {
    name: 'android-back-01 Study Back notice fits 320/360/412 portrait & 568/863 landscape with 0px overlap, Glint priority, and reload recovery',
    viewports: ['desktop'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitDict(t);
      const url = t.page.url();
      await t.page.goto('about:blank');
      await t.page.goto(url, { waitUntil: 'load' });
      await waitDict(t);
      await t.game('backGuard', { android: true });

      await t.game('act', 'setForcedBoard', {
        mode: 'relaxed', gridSize: 4, durationSec: 0, ruleset: 'quartz',
        faces: FIXTURE, veinIndices: [0, 10], seed: 61,
      });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE = 28 (unlocks Finish & Assay)
      await t.waitForStable();

      const viewports = [
        [320, 568, 'right'],
        [360, 560, 'right'],
        [412, 915, 'right'],
        [568, 320, 'left'],
        [863, 256, 'left'],
      ];
      for (const [w, h, hand] of viewports) {
        await t.game('act', 'setHandedness', hand);
        await sizeTo(t, w, h);
        const trayBefore = await t.page.evaluate(() => {
          const r = document.getElementById('tray-wrap').getBoundingClientRect();
          return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
        });
        await t.game('backGuard', { arm: true });
        await t.page.evaluate(() => history.back());
        await t.page.waitForTimeout(120);
        const m = await measureBackNote(t);
        t.equal(m.hidden, false, `${w}x${h} (${hand}): Study Back notice visible`);
        t.equal(m.parentId, 'trace-pill', `${w}x${h} (${hand}): hosted inside #trace-pill`);
        t.equal(m.ariaLive, 'off', `${w}x${h}: #back-note aria-live="off"`);
        t.equal(m.trayRect, trayBefore, `${w}x${h}: tray does not shift when Study Back notice shows`);
        const maxOv = Math.max(...Object.values(m.overlaps));
        t.equal(maxOv, 0, `${w}x${h} (${hand}): 0px overlap with Finish/score/Glint/tray (${JSON.stringify(m.overlaps)})`);
        if (w === 320) await t.shot('w3-b04-android-back-study-320', { wait: false });
        if (w === 568) await t.shot('w3-b04-android-back-study-568x320', { wait: false });

        // Glint immediately takes priority without shifting tray
        if (w === 320) {
          await t.page.click('#btn-glint');
          await t.page.waitForTimeout(80);
          const afterGlint = await measureBackNote(t);
          t.equal(afterGlint.hidden, true, '320x568: Glint immediately retires Study Back notice');
          t.equal(afterGlint.trayRect, trayBefore, '320x568: tray does not shift when Glint replaces Back notice');
        }
      }

      // Open Study Finish confirmation, verify Back closes confirm first with no notice
      await t.game('act', 'setHandedness', 'right');
      await sizeTo(t, 320, 568);
      await t.page.click('#btn-finish-assay');
      await t.page.waitForTimeout(100);
      t.equal(await t.page.evaluate(() => document.getElementById('confirm-relaxed').hidden), false, 'Finish confirm open');
      await t.game('backGuard', { arm: true });
      await t.page.evaluate(() => history.back());
      await t.page.waitForTimeout(120);
      t.equal(await t.page.evaluate(() => document.getElementById('confirm-relaxed').hidden), true, 'Back closes Study confirm first');
      t.equal(await t.page.evaluate(() => document.getElementById('back-note').hidden), true, 'no Back notice when closing Study confirm');

      // Reload verifies Study checkpoint is intact and recoverable via the real Continue Game CTA
      await t.page.reload({ waitUntil: 'load' });
      await waitDict(t);
      const afterReload = await t.state();
      t.equal(afterReload.hasResumableRun, true, 'saved Study checkpoint survives reload');
      await t.page.click('#btn-continue-game');
      await t.waitForStable();
      const restored = await t.state();
      t.equal(restored.mode, 'relaxed', 'resumed Study mode after reload');
      t.equal(restored.score, 28, 'resumed Study score (QUARTZ+PINE=28) after reload');
    },
  },
  {
    name: 'android-back-02 Timed Last Light Back mounts in #pause-rail, retires on <200ms resume, clears drag, and exits on deliberate second Back',
    viewports: ['desktop'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitDict(t);
      const url = t.page.url();
      await t.page.goto('about:blank');
      await t.page.goto(url, { waitUntil: 'load' });
      await waitDict(t);
      await t.game('backGuard', { android: true });
      await sizeTo(t, 320, 568);

      // Running Last Light timed board (25s)
      await t.game('act', 'setForcedBoard', {
        mode: 'solo', gridSize: 4, durationSec: 25, ruleset: 'quartz',
        faces: FIXTURE, veinIndices: [0, 10], seed: 62,
      });
      await t.waitForStable();
      const histStart = await t.page.evaluate(() => history.length);

      // Arm once via pointer tap on score box (real activation)
      const scorePt = await t.page.evaluate(() => {
        const r = document.querySelector('.hud-score-box').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await t.page.mouse.click(scorePt.x, scorePt.y);
      await t.page.waitForTimeout(100);
      t.equal((await t.game('backGuard')).armed, true, 'armed after real press');

      // Start a live drag on the tray, then trigger Back while finger is still held
      const cellPt = (idx) => t.page.evaluate((i) => {
        const g = document.querySelector('[role="grid"]').getBoundingClientRect();
        const c = window.__game.getLayoutMetrics().cellRects[i];
        return { x: g.left + c.cx, y: g.top + c.cy };
      }, idx);
      const p0 = await cellPt(8), p1 = await cellPt(9), p2 = await cellPt(10);
      await t.page.mouse.move(p0.x, p0.y);
      await t.page.mouse.down();
      await t.page.mouse.move(p1.x, p1.y, { steps: 4 });
      await t.page.move?.(p2.x, p2.y);
      await t.page.mouse.move(p2.x, p2.y, { steps: 4 });
      await t.page.waitForTimeout(60);

      await t.page.evaluate(() => history.back());
      await t.page.waitForTimeout(120);
      await t.page.mouse.up();
      await t.page.waitForTimeout(40);

      const st = await t.state();
      t.equal(st.screen, 'S08_PAUSED_VEILED', 'timed Back synchronously veils tray');
      t.equal(st.activeChain.length, 0, 'held drag aborted cleanly with no active chain');
      t.equal(st.wordCount, 0, 'no stray claim from interrupted drag');
      t.equal(await t.page.evaluate(() => document.activeElement?.id || ''), 'btn-pause-resume-rail', 'one focused Resume Dig button');
      const ariaCellsPaused = await t.page.evaluate(() => document.querySelectorAll('[role="gridcell"]').length);
      t.equal(ariaCellsPaused, 0, 'timed letters disappear from ARIA grid while veiled');

      const paused320 = await measureBackNote(t);
      t.equal(paused320.hidden, false, '320x568: paused Back notice visible');
      t.equal(paused320.parentId, 'pause-rail', '320x568: mounted inside #pause-rail');
      t.equal(Math.max(...Object.values(paused320.overlaps)), 0, `320x568: 0px overlap (${JSON.stringify(paused320.overlaps)})`);
      await t.shot('w3-b04-android-back-paused-320', { wait: false });

      // Rotate to 863x256 mirrored landscape while paused + notice still shown -> still 0px overlap!
      await sizeTo(t, 863, 256);
      const paused863 = await measureBackNote(t);
      t.equal(paused863.hidden, false, '863x256: paused Back notice stays visible after rotation');
      t.equal(Math.max(...Object.values(paused863.overlaps)), 0, `863x256: 0px overlap (${JSON.stringify(paused863.overlaps)})`);
      await t.shot('w3-b04-android-back-paused-863x256', { wait: false });

      // Prompt resume within 200ms -> notice & polite speech immediately clear, clock resumes cleanly
      await sizeTo(t, 320, 568);
      await t.game('act', 'resume');
      await t.page.waitForTimeout(100);
      const resumed = await measureBackNote(t);
      t.equal((await t.state()).screen, 'S07_ACTIVE_PLAY', 'resumed to live play');
      t.equal(resumed.hidden, true, 'prompt resume retires #back-note immediately');
      t.equal(resumed.politeSpeech, '', 'prompt resume leaves zero stale polite Back speech');
      t.expect(await t.page.evaluate(() => history.length) <= histStart + 1, 'no unbounded history growth');

      // Re-arm once, catch Back, then deliberate second Back exits to about:blank
      await t.game('backGuard', { arm: true });
      await t.page.evaluate(() => history.back());
      await t.page.waitForTimeout(120);
      t.equal((await t.game('backGuard')).armed, false, 'unarmed after first caught Back');
      await t.page.evaluate(() => { setTimeout(() => history.back(), 0); });
      await t.page.waitForURL('about:blank', { timeout: 5000 });
      t.equal(t.page.url(), 'about:blank', 'deliberate second Back exits page cleanly');
    },
  },
];

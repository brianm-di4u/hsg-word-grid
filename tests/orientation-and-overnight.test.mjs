// W3-B11 (W6-P-N01 + W6-S3-07) Live Chromium Reload Verification Suite.
// Covers:
// 1. W6-S3-07 (qs-s3-orientation): Paired before/after reload screenshots & 16-cell hit maps + ARIA
//    labels on both 2.5D Canvas (desktop & mobile) and WebGL 3D High (desktop) for seed 42 Random
//    (first 4 angles = 180,90,180,180, quarter 1), paused Daily quarter 1, and damaged legacy seed 42.
// 2. W6-P-N01 (qs6p-overnight-words): Live Chromium overnight reload of 2026-12-12 Quartz checkpoint
//    with LAP [0,1,2] + malformed LAPO [0,1,2,3] + separate Solo, settling LAP (1 pt, 1 word, uncertain)
//    once across double reload while preserving Solo and career totals.

const SAVE_KEY = 'hsg_word_grid_save_v1';

async function waitBoot(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 15000 });
}

async function collectHitMap(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const cr = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
    const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
    return cells.map((el) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2 - cr.left;
      const cy = r.top + r.height / 2 - cr.top;
      return {
        label: el.getAttribute('aria-label') || '',
        picked: window.__game.pickCell(cx, cy),
      };
    });
  });
}

export const tests = [
  {
    name: 'W6-S3-07 & W6-P-N01 (2.5D Canvas): paired seed-42 orientation/hit-map reload, Daily quarter-1 resume, damaged legacy recovery & overnight LAP+LAPO rollover',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      await page.addInitScript(() => {
        const getEpoch = () => {
          const raw = sessionStorage.getItem('__w3b11_epoch_ms__');
          return raw ? Number(raw) : new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
        };
        const RealDate = Date;
        class MockDate extends RealDate {
          constructor(...args) {
            if (args.length === 0) super(getEpoch());
            else super(...args);
          }
          static now() { return getEpoch(); }
        }
        window.Date = MockDate;
      });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);

      // 1. Seed 42 Solo 4x4 Random quarter 1: capture before-reload state, hit map & screenshot
      const before = await page.evaluate(() => {
        window.__game.act('freezeFx', true);
        window.__game.act('startSolo', { seed: 42, gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        window.__game.act('rotate', 1);
        window.__game.step(300);
        const s = window.__game.getState();
        return {
          rotation: s.rotation,
          cubeOrientations: [...s.cubeOrientations],
          cubeAngles: [...s.cubeAngles],
          orientationMode: s.orientationMode,
          faces: [...s.faces],
        };
      });
      t.equal(before.rotation, 1, `[2.5D ${t.viewport}] initial quarter === 1`);
      t.equal(JSON.stringify(before.cubeOrientations.slice(0, 4)), JSON.stringify([180, 90, 180, 180]), `[2.5D ${t.viewport}] seed 42 initial first 4 degrees === 180,90,180,180`);
      const hitBefore = await collectHitMap(page);
      t.equal(hitBefore.length, 16, `[2.5D ${t.viewport}] 16 accessible gridcells before reload`);
      await t.shot(`w3-b11-orient-25d-before-${t.viewport}`, { wait: false });

      // Pause & Save & Exit -> real reload -> Continue
      await page.evaluate(() => {
        window.__game.act('pause');
        document.getElementById('btn-pause-save-exit')?.click();
      });
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);

      const after = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        const s = window.__game.getState();
        return {
          screen: s.screen,
          rotation: s.rotation,
          cubeOrientations: [...s.cubeOrientations],
          cubeAngles: [...s.cubeAngles],
          orientationMode: s.orientationMode,
          faces: [...s.faces],
        };
      });
      t.equal(after.screen, 'S07_ACTIVE_PLAY', `[2.5D ${t.viewport}] Continue resumes S07`);
      t.equal(after.rotation, 1, `[2.5D ${t.viewport}] quarter 1 survives reload`);
      t.equal(JSON.stringify(after.cubeOrientations), JSON.stringify(before.cubeOrientations), `[2.5D ${t.viewport}] exact 16 face degrees survive reload`);
      t.equal(JSON.stringify(after.cubeAngles), JSON.stringify(before.cubeAngles), `[2.5D ${t.viewport}] exact 16 effective angles survive reload`);
      t.equal(after.orientationMode, before.orientationMode, `[2.5D ${t.viewport}] orientationMode survives reload`);
      t.equal(JSON.stringify(after.faces), JSON.stringify(before.faces), `[2.5D ${t.viewport}] faces survive reload`);
      const hitAfter = await collectHitMap(page);
      t.equal(JSON.stringify(hitAfter), JSON.stringify(hitBefore), `[2.5D ${t.viewport}] 16/16 hit map & ARIA labels match before and after reload`);
      await t.shot(`w3-b11-orient-25d-after-${t.viewport}`, { wait: false });

      // 2. Damaged legacy modulo-4 Solo seed 42 recovers [180,90,180,180] on reload
      await page.evaluate((k) => {
        const saved = JSON.parse(localStorage.getItem(k) || '{}');
        saved.activeRun.cubeOrientations = saved.activeRun.cubeOrientations.map((v) => ((v % 4) + 4) % 4);
        delete saved.activeRun.orientationUnit;
        saved.activeRun.paused = true;
        localStorage.setItem(k, JSON.stringify(saved));
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const recovered = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        const s = window.__game.getState();
        return { rotation: s.rotation, cubeOrientations: [...s.cubeOrientations] };
      });
      t.equal(recovered.rotation, 1, `[2.5D ${t.viewport}] damaged legacy keeps quarter 1`);
      t.equal(JSON.stringify(recovered.cubeOrientations), JSON.stringify(before.cubeOrientations), `[2.5D ${t.viewport}] damaged legacy seed 42 recovers [180,90,180,180,...]`);

      // 3. Paused Daily at quarter 1 survives reload & S06 resume
      await page.evaluate((k) => {
        localStorage.removeItem(k);
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const dailyBefore = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('startDaily', { ruleset: 'quartz', openSluice: true, skipVeil: true });
        window.__game.act('rotate', 1);
        window.__game.step(500);
        window.__game.act('tracePath', { path: [0, 1, 2], submit: true }); // LAP
        const s = window.__game.getState();
        window.__game.act('pause');
        document.getElementById('btn-pause-daily-save')?.click();
        return { rotation: s.rotation, cubeOrientations: [...s.cubeOrientations], foundWords: [...s.foundWords] };
      });
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const dailyAfter = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        await window.__game.act('openSluice', { skipVeil: true });
        const s = window.__game.getState();
        return { screen: s.screen, rotation: s.rotation, cubeOrientations: [...s.cubeOrientations], foundWords: [...s.foundWords] };
      });
      t.equal(dailyAfter.screen, 'S07_ACTIVE_PLAY', `[2.5D ${t.viewport}] Daily resumes S07`);
      t.equal(dailyAfter.rotation, 1, `[2.5D ${t.viewport}] Daily quarter 1 remains 1`);
      t.equal(JSON.stringify(dailyAfter.cubeOrientations), JSON.stringify(dailyBefore.cubeOrientations), `[2.5D ${t.viewport}] Daily face degrees survive reload`);
      t.equal(JSON.stringify(dailyAfter.foundWords), JSON.stringify(['LAP']), `[2.5D ${t.viewport}] Daily LAP preserved`);

      // 4. W6-P-N01 live Chromium overnight rollover: LAP [0,1,2] + malformed LAPO [0,1,2,3] + saved Solo
      await page.evaluate((k) => {
        const dec12Noon = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
        const dec13Noon = new Date(2026, 11, 13, 12, 0, 0, 0).getTime();
        const save = {
          schemaVersion: 1,
          daily_official: {},
          daily_classic: {},
          dailyStreak: { current: 0, best: 0, lastOfficialDate: null },
          dailyInProgress: {
            owner: 'w3b11-live-owner',
            startDate: '2026-12-12',
            ruleset: 'quartz',
            boardSeed: 'hsg-word-grid:daily:2026-12-12:v1',
            claimedPaths: [{ word: 'LAP', path: [0, 1, 2] }, { word: 'LAPO', path: [0, 1, 2, 3] }],
            foundWords: ['LAP', 'LAPO'],
            remainingMs: 120000,
            lastSavedEpochMs: dec12Noon,
            paused: true,
          },
          activeRun: {
            mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180, boardSeed: 404,
            orientationMode: 'random',
            faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
            veinIndices: [1, 10], rotation: 1,
            claimedPaths: [{ word: 'QUARTZ', path: [0, 1, 2, 3, 6] }],
            foundWords: ['QUARTZ'],
            remainingMs: 145000, elapsedMs: 35000, paused: true, lastSavedEpochMs: dec12Noon,
          },
          career: { longestWord: 'LAP', bestBridgeScore: 0, totalWords: 1 },
          specimens: {},
          onboarding: { roundsCompleted: 0 },
        };
        localStorage.setItem(k, JSON.stringify(save));
        sessionStorage.setItem('__w3b11_epoch_ms__', String(dec13Noon));
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      await page.waitForFunction((k) => {
        const s = JSON.parse(localStorage.getItem(k) || '{}');
        return s.dailyInProgress === null && Boolean(s.daily_official?.['2026-12-12']);
      }, SAVE_KEY, { timeout: 10000 });
      const rollover1 = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), SAVE_KEY);
      t.equal(rollover1.daily_official['2026-12-12'].score, 1, `[2.5D ${t.viewport}] overnight LAP=1, LAPO=0`);
      t.equal(rollover1.daily_official['2026-12-12'].words, 1, `[2.5D ${t.viewport}] overnight words === 1`);
      t.equal(rollover1.daily_official['2026-12-12'].verificationUncertain, true, `[2.5D ${t.viewport}] overnight uncertain flag set`);
      t.equal(rollover1.daily_classic['2026-12-12'], undefined, `[2.5D ${t.viewport}] daily_classic untouched`);
      t.equal(rollover1.dailyStreak.current, 1, `[2.5D ${t.viewport}] streak === 1`);
      t.equal(rollover1.career.totalWords, 1, `[2.5D ${t.viewport}] career not repeated or inflated`);
      t.equal(rollover1.activeRun?.foundWords?.join(','), 'QUARTZ', `[2.5D ${t.viewport}] separate saved Solo preserved`);

      // Second reload on 2026-12-13 -> strictly idempotent
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const rollover2 = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), SAVE_KEY);
      t.equal(JSON.stringify(rollover2.daily_official['2026-12-12']), JSON.stringify(rollover1.daily_official['2026-12-12']), `[2.5D ${t.viewport}] reload 2 does not double-finalize`);
      t.equal(rollover2.onboarding.roundsCompleted, 1, `[2.5D ${t.viewport}] roundsCompleted stays 1 across reload 2`);
    },
  },
  {
    name: 'W6-S3-07 (WebGL 3D High desktop): paired seed-42 orientation, hit map & screenshots survive reload',
    url: 'index.html?quality=high&art=0',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await waitBoot(page);

      const before = await page.evaluate(() => {
        window.__game.act('freezeFx', true);
        window.__game.act('startSolo', { seed: 42, gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        window.__game.act('rotate', 1);
        window.__game.step(300);
        const s = window.__game.getState();
        return {
          rendererType: s.renderer,
          rotation: s.rotation,
          cubeOrientations: [...s.cubeOrientations],
          cubeAngles: [...s.cubeAngles],
          faces: [...s.faces],
        };
      });
      t.equal(before.rendererType, 'webgl3d', '[3D High desktop] active renderer is webgl3d');
      t.equal(before.rotation, 1, '[3D High desktop] initial quarter === 1');
      t.equal(JSON.stringify(before.cubeOrientations.slice(0, 4)), JSON.stringify([180, 90, 180, 180]), '[3D High desktop] seed 42 first 4 degrees === 180,90,180,180');
      const hitBefore = await collectHitMap(page);
      t.equal(hitBefore.length, 16, '[3D High desktop] 16 accessible gridcells before reload');
      await t.shot('w3-b11-orient-3d-before-desktop', { wait: false });

      await page.evaluate(() => {
        window.__game.act('pause');
        document.getElementById('btn-pause-save-exit')?.click();
      });
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);

      const after = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        const s = window.__game.getState();
        return {
          rendererType: s.renderer,
          screen: s.screen,
          rotation: s.rotation,
          cubeOrientations: [...s.cubeOrientations],
          cubeAngles: [...s.cubeAngles],
          faces: [...s.faces],
        };
      });
      t.equal(after.rendererType, 'webgl3d', '[3D High desktop] webgl3d active after reload');
      t.equal(after.screen, 'S07_ACTIVE_PLAY', '[3D High desktop] Continue resumes S07');
      t.equal(after.rotation, 1, '[3D High desktop] quarter 1 survives reload');
      t.equal(JSON.stringify(after.cubeOrientations), JSON.stringify(before.cubeOrientations), '[3D High desktop] exact 16 face degrees survive reload');
      t.equal(JSON.stringify(after.cubeAngles), JSON.stringify(before.cubeAngles), '[3D High desktop] exact 16 effective angles survive reload');
      const hitAfter = await collectHitMap(page);
      t.equal(JSON.stringify(hitAfter), JSON.stringify(hitBefore), '[3D High desktop] 16/16 hit map & ARIA labels identical after reload');
      await t.shot('w3-b11-orient-3d-after-desktop', { wait: false });
    },
  },
];

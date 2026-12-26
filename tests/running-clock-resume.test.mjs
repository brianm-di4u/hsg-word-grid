// W3-B08 (W6-S3-06 + merged W6-S6-03) Live Chromium FIFO page.reload() verification.
// Exercises controlled wall-clock snapshots across real browser page.reload() cycles:
// - Running Solo turned to quarter 1 with lower-paying SEA [15,11,14] (1pt vs Vein 2pt):
//   +10s -> 144600ms, immediate reload -> 144600ms (zero double debit), +10s -> 134600ms,
//   +300s -> settles ONCE into Assay with quarter 1 and exact SEA route.
// - Running Rival crossing into Last Light (35000ms -> 25000ms after +10s): STATE_LAST_LIGHT,
//   isLastLight=true, advanced rivalClaims, quarter 1.
// - Manually paused Solo retains exact 154600ms across +300s reload.
// - Study (relaxed) preserves 0 disabled charges and normalizes legacy null to 3 once.

const SAVE_KEY = 'hsg_word_grid_save_v1';
const FIXTURE_4X4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const LOWER_SEA_PATH = [15, 11, 14];

async function waitBoot(page) {
  await page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 15000 });
}

export const tests = [
  {
    name: 'W6-S3-06 / W6-S6-03 (qs-s3-running-time & qs6qa-resume-state): controlled wall-clock reloads debit running time once per interval, settle expiry once & preserve quarter, SEA route, Rival, Last Light & Study charges',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      await page.addInitScript(() => {
        const BASE_MS = new Date(2026, 11, 12, 12, 0, 0, 0).getTime();
        const getOff = () => Number(sessionStorage.getItem('__w3b08_epoch_off__') || '0') || 0;
        const RealDate = Date;
        class MockDate extends RealDate {
          constructor(...args) {
            if (args.length === 0) super(BASE_MS + getOff());
            else super(...args);
          }
          static now() { return BASE_MS + getOff(); }
        }
        window.Date = MockDate;
      });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);

      // Unlock audio with one real click, then start forced Solo fixture turned once with lower-paying SEA [15,11,14]
      await page.click('#btn-quick-dig');
      await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await page.evaluate(async ({ faces, path }) => {
        sessionStorage.setItem('__w3b08_epoch_off__', '25400');
        window.__game.act('freezeFx', true);
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
        window.__game.act('rotate', 1);
        window.__game.act('tracePath', { path, submit: true });
        await window.__game.act('setTimeRemaining', 154600);
      }, { faces: FIXTURE_4X4, path: LOWER_SEA_PATH });

      const snap0 = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), SAVE_KEY);
      t.equal(snap0.activeRun?.paused, false, `[${t.viewport}] initial running Solo snapshot paused=false`);
      t.equal(snap0.activeRun?.remainingMs, 154600, `[${t.viewport}] initial running Solo remainingMs=154600`);
      t.equal(snap0.activeRun?.rotation, 1, `[${t.viewport}] initial running Solo rotation=1`);

      // 1. Reload #1 at +10s (offset 35400) -> Continue -> exact 144600ms, quarter 1, visual cell 0='C', lower SEA 1pt
      await page.evaluate(() => sessionStorage.setItem('__w3b08_epoch_off__', '35400'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const st1 = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        const s = window.__game.getState();
        const cell0 = document.querySelector('#aria-grid-mount [role="gridcell"]')?.getAttribute('aria-label') || '';
        return { s, cell0 };
      });
      t.equal(st1.s.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] +10s reload resumes active play`);
      t.equal(st1.s.remainingMs, 144600, `[${t.viewport}] +10s running absence debits 154600 -> 144600`);
      t.equal(st1.s.rotation, 1, `[${t.viewport}] +10s reload preserves quarter 1`);
      t.equal(st1.s.score, 1, `[${t.viewport}] +10s reload preserves lower-paying SEA (1pt)`);
      t.equal(JSON.stringify(st1.s.claimedPaths[0]?.path), JSON.stringify(LOWER_SEA_PATH), `[${t.viewport}] exact SEA path preserved`);
      t.equal(st1.cell0.includes('C'), true, `[${t.viewport}] rotated ARIA grid visual cell 0 label carries C, got: ${st1.cell0}`);
      t.equal(st1.s.audioState.musicState, 'STATE_SURFACE_PANNING', `[${t.viewport}] music phase STATE_SURFACE_PANNING`);
      await t.shot(`w3-b08-resume-running-${t.viewport}`, { wait: false });

      // 2. Immediate reload at SAME timestamp (offset 35400) -> ZERO second debit!
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const stImm = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        return window.__game.getState();
      });
      t.equal(stImm.remainingMs, 144600, `[${t.viewport}] immediate reload incurs ZERO second debit`);

      // 3. Reload #2 at ANOTHER +10s (offset 45400) -> 134600ms
      await page.evaluate(() => sessionStorage.setItem('__w3b08_epoch_off__', '45400'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const st2 = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        return window.__game.getState();
      });
      t.equal(st2.remainingMs, 134600, `[${t.viewport}] second +10s reload debits 144600 -> 134600`);

      // 4. Reload at +300s (offset 345400) -> expired play settles ONCE into Assay with quarter 1 & SEA 1pt!
      const roundsBefore = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}')?.solo_quartz?.['4x4_180s']?.roundsPlayed || 0, SAVE_KEY);
      await page.evaluate(() => sessionStorage.setItem('__w3b08_epoch_off__', '345400'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const stExp = await page.evaluate(async (k) => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        const s = window.__game.getState();
        const saved = JSON.parse(localStorage.getItem(k) || '{}');
        return { s, activeRun: saved.activeRun, roundsPlayed: saved.solo_quartz?.['4x4_180s']?.roundsPlayed || 0 };
      }, SAVE_KEY);
      t.equal(
        stExp.s.screen === 'S10_ASSAY_BEAT1_2_SUMMARY' || stExp.s.screen === 'S11_ASSAY_BEAT3_FORENSICS',
        true,
        `[${t.viewport}] expired running Solo settles into Assay, got ${stExp.s.screen}`,
      );
      t.equal(stExp.s.remainingMs, 0, `[${t.viewport}] expired Solo remainingMs === 0`);
      t.equal(stExp.s.rotation, 1, `[${t.viewport}] expired Solo preserves quarter 1 in Assay`);
      t.equal(stExp.s.score, 1, `[${t.viewport}] expired Solo preserves 1pt SEA`);
      t.equal(stExp.activeRun, null, `[${t.viewport}] expired activeRun cleared after settling once`);
      t.equal(stExp.roundsPlayed, roundsBefore + 1, `[${t.viewport}] expired Solo recorded exactly once`);
      await t.shot(`w3-b08-resume-expired-assay-${t.viewport}`, { wait: false });

      // Revisit after expiry -> stays settled, no second Continue
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const revisit = await page.evaluate((k) => ({
        hasResumable: window.__game.getState().hasResumableRun,
        roundsPlayed: JSON.parse(localStorage.getItem(k) || '{}')?.solo_quartz?.['4x4_180s']?.roundsPlayed || 0,
      }), SAVE_KEY);
      t.equal(revisit.hasResumable, false, `[${t.viewport}] no stale Continue after expiry settlement`);
      t.equal(revisit.roundsPlayed, roundsBefore + 1, `[${t.viewport}] revisit does not double-record Solo`);

      // 5. Running Rival crossing into Last Light (35000ms -> 25000ms after +10s)
      await page.evaluate(async (faces) => {
        sessionStorage.setItem('__w3b08_epoch_off__', '145000');
        window.__game.act('freezeFx', true);
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'mercer', ruleset: 'quartz', durationSec: 180, seed: 42 });
        window.__game.act('rotate', 1);
        await window.__game.act('setTimeRemaining', 35000);
      }, FIXTURE_4X4);
      await page.evaluate(() => sessionStorage.setItem('__w3b08_epoch_off__', '155000'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const stRivLL = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        return window.__game.getState();
      });
      t.equal(stRivLL.remainingMs, 25000, `[${t.viewport}] Rival 35000ms + 10s -> 25000ms`);
      t.equal(stRivLL.isLastLight, true, `[${t.viewport}] Rival crossing <=30s activates isLastLight`);
      t.equal(stRivLL.audioState.musicState, 'STATE_LAST_LIGHT', `[${t.viewport}] Rival crossing <=30s activates STATE_LAST_LIGHT`);
      t.equal(stRivLL.rotation, 1, `[${t.viewport}] Rival Last Light preserves quarter 1`);
      t.equal(stRivLL.rivalClaims > 0, true, `[${t.viewport}] Rival progress advanced to 155s`);

      // 6. Deliberate manual pause retains exact 154600ms across +300s reload
      await page.evaluate(async (faces) => {
        sessionStorage.setItem('__w3b08_epoch_off__', '25400');
        window.__game.act('freezeFx', true);
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
        await window.__game.act('setTimeRemaining', 154600);
        window.__game.act('pause');
      }, FIXTURE_4X4);
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await page.evaluate(() => sessionStorage.setItem('__w3b08_epoch_off__', '325400'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const stPaused = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        return window.__game.getState();
      });
      t.equal(stPaused.remainingMs, 154600, `[${t.viewport}] deliberate manual pause retains exact 154600ms across +300s`);

      // 7. Study (relaxed): zero glints stays disabled; legacy null normalizes to 3 once
      await page.evaluate((faces) => {
        window.__game.act('freezeFx', true);
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42 });
      }, FIXTURE_4X4);
      for (let i = 0; i < 3; i++) await page.click('#btn-glint');
      await page.evaluate(() => window.__game.act('pause'));
      await page.click('#btn-pause-save-exit');
      await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const stStudy0 = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        return {
          glints: window.__game.getState().glintsRemaining,
          disabled: document.getElementById('btn-glint')?.disabled,
          remainingMs: window.__game.getState().remainingMs,
        };
      });
      t.equal(stStudy0.glints, 0, `[${t.viewport}] Study 0 glints persists across reload`);
      t.equal(stStudy0.disabled, true, `[${t.viewport}] Study 0 glints stays disabled`);
      t.equal(stStudy0.remainingMs, null, `[${t.viewport}] Study remains untimed`);

      // Inject legacy glintsLeft: null -> reload -> defaults to 3 once -> click -> 2
      await page.evaluate((k) => {
        const s = JSON.parse(localStorage.getItem(k) || '{}');
        s.activeRun.glintsLeft = null;
        localStorage.setItem(k, JSON.stringify(s));
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitBoot(page);
      const stLegacy = await page.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('continueGame');
        return window.__game.getState().glintsRemaining;
      });
      t.equal(stLegacy, 3, `[${t.viewport}] legacy null glintsLeft defaults to 3 once`);
      await page.click('#btn-glint');
      const stLegacyAfter = await page.evaluate(() => window.__game.getState().glintsRemaining);
      t.equal(stLegacyAfter, 2, `[${t.viewport}] legacy null decrements cleanly to 2`);
    },
  },
];

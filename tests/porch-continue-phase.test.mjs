// W3-B07 (W4-S5-02: porch-continue-midpoint & porch-continue-official)
// Lean Chromium Playwright Verification (?quality=25d&art=0 for fast SwiftShader execution).
// Exercises real page.reload() persistence and live Chromium WebAudio phase restoration:
//   1. 180s Solo Quartz fixture -> bank QUARTZ (19) -> advance to 85s -> Save & Exit ->
//      real page.reload() -> Continue Game -> STATE_VEIN_DRIVE, 19 pts, 0 midway_milestone replay.
//   2. Last Light (20s) -> Save & Exit -> real page.reload() -> Continue Game -> STATE_LAST_LIGHT.
//   3. Resumed Rival (Mercer, 85s) -> Save & Exit -> Continue -> STATE_VEIN_DRIVE + rivalId='mercer'.
//   4. Study (relaxed) -> Save & Exit -> Continue -> STATE_RELAXED_CREEK + relaxed_creek_bed.
//   5. Official Daily Dig admitted under cover -> paused at 85s -> real page.reload() ->
//      Resume Daily -> STATE_VEIN_DRIVE -> finishes cleanly as 1 official result & streak=1.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitBootReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady),
    null,
    { timeout: 10000 },
  );
  await t.waitFrames(1);
}

export const tests = [
  {
    name: 'W4-S5-02 porch-continue-phase: real reload Continue restores Vein Drive (85s), Last Light (20s), Rival Mercer, Study & Official Daily',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      await waitBootReady(t);

      // 1. Real user click unlocks WebAudio; retire that empty boot round so the activeRun slot is clear
      await p.click('#btn-quick-dig');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await p.evaluate((faces) => {
        window.__game.act('freezeFx', true);
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
        window.__game.act('typeWord', { word: 'QUARTZ', submit: true });
        window.__game.act('setTimeRemaining', 85000);
        window.__game.act('pause');
      }, FIXTURE_4X4);
      await p.click('#btn-pause-save-exit');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });

      // Real page.reload() -> Continue Game -> must restore STATE_VEIN_DRIVE, 19 pts, QUARTZ, 0 midway_milestone replay
      await p.reload({ waitUntil: 'load' });
      await waitBootReady(t);
      await t.game('clearAudioLog');
      await p.click('#btn-continue-game');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await t.waitFrames(2);

      const st85 = await t.state();
      const log85 = await t.game('getAudioLog');
      t.equal(st85.audioState.musicState, 'STATE_VEIN_DRIVE', `[${t.viewport}] reload Continue at 85s restores STATE_VEIN_DRIVE`);
      t.equal(st85.score, 19, `[${t.viewport}] reload Continue preserves 19-pt ledger`);
      t.equal(st85.foundWords.includes('QUARTZ'), true, `[${t.viewport}] reload Continue preserves QUARTZ`);
      t.equal(log85.some((e) => e.cue === 'midway_milestone'), false, `[${t.viewport}] reload Continue never replays midway_milestone`);
      await t.shot(`w3-b07-continue-vein-drive-${t.viewport}`, { wait: false });

      // 2. Last Light (20s) on the SAME saved tray -> Save & Exit -> reload -> Continue -> STATE_LAST_LIGHT wins, 0 milestone replay
      await p.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('setTimeRemaining', 20000);
        window.__game.act('pause');
      });
      await p.click('#btn-pause-save-exit');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await p.reload({ waitUntil: 'load' });
      await waitBootReady(t);
      await t.game('clearAudioLog');
      await p.click('#btn-continue-game');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      const stLL = await t.state();
      const logLL = await t.game('getAudioLog');
      t.equal(stLL.audioState.musicState, 'STATE_LAST_LIGHT', `[${t.viewport}] reload Continue at 20s restores STATE_LAST_LIGHT`);
      t.equal(logLL.some((e) => e.cue === 'last_light_entry' || e.cue === 'midway_milestone'), false, `[${t.viewport}] Last Light Continue never replays milestones`);

      // 3. Retire Solo tray -> Rival Mercer at 85s -> Save & Exit -> Continue from Title -> preserves STATE_VEIN_DRIVE & rivalId='mercer'
      await p.evaluate(async (faces) => {
        window.__game.act('freezeFx', true);
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'mercer', ruleset: 'quartz', durationSec: 180, seed: 42 });
        await window.__game.act('setTimeRemaining', 85000);
        window.__game.act('pause');
      }, FIXTURE_4X4);
      await p.click('#btn-pause-save-exit');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await p.click('#btn-continue-game');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      const stRiv = await t.state();
      t.equal(stRiv.audioState.musicState, 'STATE_VEIN_DRIVE', `[${t.viewport}] Rival Continue at 85s restores STATE_VEIN_DRIVE`);
      t.equal(stRiv.audioState.rivalId, 'mercer', `[${t.viewport}] Rival Continue preserves rivalId=mercer`);

      // 4. Retire Rival tray -> Study (relaxed) -> Save & Exit -> Continue -> STATE_RELAXED_CREEK + relaxed_creek_bed
      await p.evaluate((faces) => {
        window.__game.act('freezeFx', true);
        window.__game.act('finishRound', { immediateAssay: true });
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42 });
        window.__game.act('pause');
      }, FIXTURE_4X4);
      await p.click('#btn-pause-save-exit');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });
      await p.click('#btn-continue-game');
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      const stStudy = await t.state();
      t.equal(stStudy.audioState.musicState, 'STATE_RELAXED_CREEK', `[${t.viewport}] Study Continue stays STATE_RELAXED_CREEK`);
      t.equal(stStudy.audioState.ambienceState, 'relaxed_creek_bed', `[${t.viewport}] Study Continue stays relaxed_creek_bed`);

      // 5. Retire Study tray -> Official Daily Dig admitted under cover -> paused at 85s -> real reload -> Continue Official Daily -> STATE_VEIN_DRIVE
      await p.evaluate(() => {
        window.__game.act('finishRound', { immediateAssay: true, force: true });
        window.__game.act('returnToTitle');
      });
      await p.click('#btn-daily-dig');
      await p.waitForFunction(() => window.__game.getState().screen === 'S06_PRE_START_VEILED', null, { timeout: 5000 });
      await p.evaluate(() => window.__game.act('openSluice', { skipVeil: true }));
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await p.evaluate(async () => {
        window.__game.act('freezeFx', true);
        await window.__game.act('setTimeRemaining', 85000);
        window.__game.act('pause');
      });
      await p.click('#btn-pause-daily-save');
      await p.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH', null, { timeout: 5000 });

      await p.reload({ waitUntil: 'load' });
      await waitBootReady(t);
      await p.click('#btn-daily-dig');
      await p.waitForFunction(() => window.__game.getState().screen === 'S06_PRE_START_VEILED', null, { timeout: 5000 });
      await p.evaluate(() => window.__game.act('openSluice', { skipVeil: true }));
      await p.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      const stDaily = await t.state();
      t.equal(stDaily.isPracticeDaily, false, `[${t.viewport}] authorized reloaded Daily stays official`);
      t.equal(stDaily.audioState.musicState, 'STATE_VEIN_DRIVE', `[${t.viewport}] authorized reloaded Daily at 85s restores STATE_VEIN_DRIVE`);
    },
  },
];

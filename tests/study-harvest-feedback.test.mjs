// W3-B02 (W4-S4-04: qs_adsr_harvest_only) Browser Verification Suite:
// Verifies Relaxed Study retains 5% Harvest at 80->88 (QUARTZ..PINES) with ordinary claim only and 0 assay_rank_up,
// survives real page.reload() + Continue with 0 spurious cues, fires relaxed_milestone once on Study completion (100%),
// never exposes Share Score in Study, and preserves Timed Solo assay_rank_up on visible Pebble crossing.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const COMPACT_STUDY_4X4 = [
  'Qu', 'A', 'R', 'T',
  'X',  'X', 'Z', 'X',
  'X',  'X', 'X', 'X',
  'X',  'X', 'X', 'X',
];

const STUDY_WORDS = ['QUARTZ', 'PINE', 'NEAR', 'ARENAS', 'TONIC', 'TONE', 'ZONES', 'PINES'];

export const tests = [
  {
    name: 'W4-S4-04 study-harvest-feedback: Study 80->88 stays 5% with 0 assay_rank_up, survives reload, 100% completion once & Timed Solo control',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      p.setDefaultTimeout(10000);
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.game('act', 'freezeFx', true);

      // 1. Relaxed Study: QUARTZ..PINES at 300ms spacing -> 80->88 at 5% Harvest, 0 assay_rank_up
      await t.game('act', 'setForcedBoard', {
        faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42,
      });
      await t.game('clearAudioLog');
      for (let i = 0; i < STUDY_WORDS.length - 1; i++) {
        await t.game('act', 'typeWord', { word: STUDY_WORDS[i], submit: true });
        await t.game('step', 300);
      }
      const before = await p.evaluate(() => ({
        score: window.__game.getState().score,
        harvestPct: window.__game.getState().harvestPct,
        hudRank: document.getElementById('hud-rank-delta')?.textContent || '',
        logLen: window.__game.getAudioLog().length,
      }));
      t.equal(before.score, 80, `[${t.viewport}] Study score after ZONES is 80`);
      t.equal(before.harvestPct, 5, `[${t.viewport}] Study Harvest after ZONES is 5%`);
      t.equal(before.hudRank, '5% Harvest', `[${t.viewport}] Study HUD displays 5% Harvest`);

      await t.game('act', 'typeWord', { word: 'PINES', submit: true });
      await t.game('step', 300);
      await t.waitFrames(2);

      const after = await p.evaluate((prevLen) => {
        const st = window.__game.getState();
        const delta = document.getElementById('hud-rank-delta');
        const fullLog = window.__game.getAudioLog();
        return {
          score: st.score,
          harvestPct: st.harvestPct,
          hudRank: delta?.textContent || '',
          promoted: Boolean(delta?.classList.contains('is-promoted')),
          pinesCues: fullLog.slice(prevLen).map((e) => e.cue),
          allRankUpCues: fullLog.filter((e) => e.cue === 'assay_rank_up' || e.cue === 'midway_milestone').length,
        };
      }, before.logLen);
      t.equal(after.score, 88, `[${t.viewport}] Study score after PINES is 88`);
      t.equal(after.harvestPct, 5, `[${t.viewport}] Study Harvest remains 5% at 80->88`);
      t.equal(after.hudRank, '5% Harvest', `[${t.viewport}] Study HUD stays 5% Harvest`);
      t.equal(after.promoted, false, `[${t.viewport}] Study never flashes timed rank promotion`);
      t.expect(after.pinesCues.includes('claim_vein_2x'), `[${t.viewport}] PINES plays ordinary claim_vein_2x`);
      t.equal(after.allRankUpCues, 0, `[${t.viewport}] ZERO timed assay_rank_up or midway cues in Study`);
      await t.shot(`w4-s4-04-study-5pct-${t.viewport}`, { wait: false });

      // 2. Save & real page.reload() -> Continue Study preserves 88 pts / 5% Harvest with 0 spurious rank/milestone cues
      await t.game('act', 'pause');
      await p.reload({ waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.game('act', 'freezeFx', true);
      await t.game('clearAudioLog');
      await t.game('act', 'continueGame');
      await t.waitFrames(2);
      const reloaded = await p.evaluate(() => ({
        mode: window.__game.getState().mode,
        score: window.__game.getState().score,
        wordCount: window.__game.getState().wordCount,
        harvestPct: window.__game.getState().harvestPct,
        spurious: window.__game.getAudioLog().filter((e) => e.cue === 'assay_rank_up' || e.cue === 'relaxed_milestone').length,
      }));
      t.equal(reloaded.mode, 'relaxed', `[${t.viewport}] reloaded mode is relaxed`);
      t.equal(reloaded.score, 88, `[${t.viewport}] reloaded score is 88`);
      t.equal(reloaded.wordCount, 8, `[${t.viewport}] reloaded wordCount is 8`);
      t.equal(reloaded.harvestPct, 5, `[${t.viewport}] reloaded harvestPct is 5`);
      t.equal(reloaded.spurious, 0, `[${t.viewport}] reload emits zero spurious rank/milestone cues`);

      // 3. Compact Study board reaches 100% completion -> relaxed_milestone (isComplete:true) fires ONCE, 0 assay_rank_up, Share Score hidden
      await t.game('act', 'setForcedBoard', {
        faces: COMPACT_STUDY_4X4, veinIndices: [1, 10], mode: 'relaxed', ruleset: 'quartz', seed: 42,
      });
      await t.game('clearAudioLog');
      for (const w of ['QUA', 'ART', 'QUART', 'QUARTZ']) {
        await t.game('act', 'typeWord', { word: w, submit: true });
        await t.game('step', 300);
      }
      const completeSnap = await p.evaluate(() => {
        const log = window.__game.getAudioLog();
        const milestones = log.filter((e) => e.cue === 'relaxed_milestone');
        return {
          harvestPct: window.__game.getState().harvestPct,
          hudRank: document.getElementById('hud-rank-delta')?.textContent || '',
          rankUps: log.filter((e) => e.cue === 'assay_rank_up').length,
          completeEvents: milestones.filter((e) => e.meta?.isComplete === true).length,
        };
      });
      t.equal(completeSnap.harvestPct, 100, `[${t.viewport}] compact Study reaches 100% Harvest`);
      t.equal(completeSnap.hudRank, '100% Harvest', `[${t.viewport}] HUD shows 100% Harvest`);
      t.equal(completeSnap.rankUps, 0, `[${t.viewport}] Study completion emits zero assay_rank_up`);
      t.equal(completeSnap.completeEvents, 1, `[${t.viewport}] Study completion signals relaxed_milestone once`);

      await t.game('act', 'finishRound', { immediateAssay: true });
      t.equal(await p.evaluate(() => document.getElementById('btn-share-score').hidden), true, `[${t.viewport}] Study Assay hides Share Score`);

      // 4. Timed Solo control on same fixture: PINES (80->88) crosses Pebble and DOES emit assay_rank_up once
      await t.game('act', 'setForcedBoard', {
        faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42,
      });
      await t.game('clearAudioLog');
      for (const w of STUDY_WORDS) {
        await t.game('act', 'typeWord', { word: w, submit: true });
        await t.game('step', 300);
      }
      const soloSnap = await p.evaluate(() => ({
        score: window.__game.getState().score,
        rank: window.__game.getState().rank,
        rankUps: window.__game.getAudioLog().filter((e) => e.cue === 'assay_rank_up').length,
      }));
      t.equal(soloSnap.score, 88, `[${t.viewport}] Timed Solo score is 88`);
      t.expect(Boolean(soloSnap.rank && soloSnap.rank !== 'unranked'), `[${t.viewport}] Timed Solo reaches visible Pebble rank (${soloSnap.rank})`);
      t.equal(soloSnap.rankUps, 1, `[${t.viewport}] Timed Solo emits assay_rank_up once on Pebble crossing`);
    },
  },
];

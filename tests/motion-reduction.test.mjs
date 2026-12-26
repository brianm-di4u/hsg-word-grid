// W1-B09 (W4-S2-09 / W6-S5-09) Browser Suite:
// Verifies live OS prefers-reduced-motion & settings reduction mid-flight (125ms), during
// right-left reversal, and under Pause/visibility cover across both 2.5D Canvas and 3D WebGL
// on desktop & mobile viewports, plus quiet motion-cost telemetry and file:// safety.

const FIXTURE_4X4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

function makeLiveReductionTest(quality) {
  return {
    name: `W4-S2-09 live motion reduction & flight settlement (${quality})`,
    url: `index.html?quality=${quality}`,
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const step = (ms) => t.game('step', ms);
      const press = (key) => p.keyboard.press(key);

      await p.waitForFunction(() => window.__game?.getState().dictReady);
      await act('freezeFx', true);

      const launchSeeded = async (seed = 404, skipVeil = false) => {
        await act('startSolo', {
          gridSize: 4,
          seed,
          ruleset: 'quartz',
          durationSec: 180,
          skipVeil,
        });
        await t.waitFrames(1);
      };

      const mountNearFixture = async (seed = 404) => {
        await act('setForcedBoard', {
          faces: FIXTURE_4X4,
          veinIndices: [1, 10],
          gridSize: 4,
          seed,
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          startActive: true,
        });
        await t.waitFrames(1);
      };

      const verifyCellParity = async (expectedRot, expectedTopLeft, label) => {
        const res = await p.evaluate(() => {
          const g = window.__game;
          const s = g.getState();
          const grid = document.querySelector('[role="grid"]');
          const gr = grid ? grid.getBoundingClientRect() : null;
          const cells = [...document.querySelectorAll('[role="gridcell"]')];
          const mismatches = [];
          for (let i = 0; i < cells.length; i++) {
            const el = cells[i];
            const r = el.getBoundingClientRect();
            const logical = Number(el.dataset.logicalIndex);
            const picked = gr ? g.pickCell(r.left + r.width / 2 - gr.left, r.top + r.height / 2 - gr.top) : null;
            if (picked !== logical) mismatches.push({ vIdx: i, logical, picked });
          }
          return {
            rotation: s.rotation,
            presentedRotation: s.presentedRotation,
            rotating: s.rotating,
            thetaRad: s.thetaRad,
            cellCount: cells.length,
            topLeftLogical: cells[0] ? Number(cells[0].dataset.logicalIndex) : -1,
            mismatches,
          };
        });
        t.equal(res.rotation, expectedRot, `${label}: rotation === ${expectedRot}`);
        t.equal(res.presentedRotation, expectedRot, `${label}: presentedRotation === ${expectedRot}`);
        t.equal(res.rotating, false, `${label}: rotating === false`);
        t.expect(Math.abs(res.thetaRad) < 1e-4, `${label}: thetaRad === 0`);
        if (expectedTopLeft !== null) {
          t.equal(res.topLeftLogical, expectedTopLeft, `${label}: top-left logical === ${expectedTopLeft}`);
        }
        t.equal(res.mismatches.length, 0, `${label}: 16/16 pick/ARIA parity`);
        return res;
      };

      // ── 1. Baseline: launch already in OS Reduced motion (Auto) at Seed 404 ──
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await act('setMotion', 'auto');
      await launchSeeded(404, false);

      const baseline = await p.evaluate(() => {
        const s = window.__game.getState();
        const rs = window.__game.getRenderStats();
        return {
          motionProfile: s.motionProfile,
          tumbleActive: s.tumbleActive,
          veiled: s.veiled,
          idle: s.idle,
          rotation: s.rotation,
          faces: s.faces,
          cubeDraws: rs.lastFrameCubeDraws,
          activeTumbleVoices: s.audioState.activeTumbleVoiceCount,
        };
      });
      t.equal(baseline.motionProfile, 'reduced', 'baseline Auto+OS-reduce resolves to reduced');
      t.equal(baseline.tumbleActive, false, 'baseline reduced launch settles immediately');
      t.equal(baseline.veiled, false, 'baseline reduced launch opens immediately');
      t.equal(baseline.idle, true, 'baseline reduced launch is idle');
      t.equal(baseline.cubeDraws, 16, 'baseline reduced launch draws all 16 cubes');
      t.equal(baseline.activeTumbleVoices, 0, 'baseline reduced launch has 0 scheduled clatter');
      if (quality === '25d') await t.shot(`b09-${quality}-baseline-reduced`, { wait: false });

      // ── 2. w4s2-live-reduction & qs5-reduce-live: Ordinary launch -> live OS reduce at 125ms ──
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'auto');
      await p.mouse.click(10, 10);
      await p.evaluate(() => window.__game.clearAudioLog());
      await launchSeeded(404, false);
      await step(125);

      const midFlight = await p.evaluate(() => {
        const s = window.__game.getState();
        return {
          motionProfile: s.motionProfile,
          tumbleActive: s.tumbleActive,
          activeTumbleVoices: s.audioState.activeTumbleVoiceCount,
        };
      });
      t.equal(midFlight.motionProfile, 'full', 'Auto+no-preference launches in full motion');
      t.equal(midFlight.tumbleActive, true, 'tumble is active at 125ms into deal');
      if (quality === '25d') await t.shot(`b09-${quality}-flight-125ms`, { wait: false });

      // Switch OS prefers-reduced-motion to reduce LIVE at 125ms into flight!
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await t.waitFrames(2);

      const afterLiveReduce = await p.evaluate(() => {
        const g = window.__game;
        const s = g.getState();
        const rs = g.getRenderStats();
        const cancels = g.getAudioLog().filter((e) => e.event === 'tumble_cancel');
        return {
          motionProfile: s.motionProfile,
          tumbleActive: s.tumbleActive,
          veiled: s.veiled,
          idle: s.idle,
          rotation: s.rotation,
          faces: s.faces,
          cubeDraws: rs.lastFrameCubeDraws,
          activeTumbleVoices: s.audioState.activeTumbleVoiceCount,
          cancelCount: cancels.length,
          cancelledEnvs: cancels[0]?.meta?.cancelledEnvs ?? 0,
          settleClick: cancels[0]?.meta?.settleClick ?? null,
        };
      });
      t.equal(afterLiveReduce.motionProfile, 'reduced', 'live OS change updates motionProfile to reduced');
      t.equal(afterLiveReduce.tumbleActive, false, 'next presented frame settles flight immediately');
      t.equal(afterLiveReduce.veiled, false, 'next presented frame is open & playable');
      t.equal(afterLiveReduce.idle, true, 'zero lingering sweep or gleam after live reduction');
      t.equal(afterLiveReduce.cubeDraws, 16, 'all 16 cubes settled and drawn');
      t.equal(afterLiveReduce.activeTumbleVoices, 0, 'all future flight clatter cancelled');
      t.equal(afterLiveReduce.cancelCount, 1, 'tumble_cancel emitted once');
      if (quality === '25d' || midFlight.activeTumbleVoices > 0) {
        t.expect(afterLiveReduce.cancelledEnvs > 0, `tumble_cancel silenced pending envelopes (${afterLiveReduce.cancelledEnvs})`);
      }
      t.equal(afterLiveReduce.settleClick, false, 'live reduction cancels silently without extra clatter');
      t.equal(String(afterLiveReduce.faces), String(baseline.faces), 'matched seed faces identical to initial Reduced launch');
      if (quality === '25d' || t.viewport === 'desktop') await t.shot(`b09-${quality}-after-live-reduce`, { wait: false });

      await verifyCellParity(0, 0, 'immediately after live OS reduction at 125ms');

      // Check zero idle rAF ticks in realtime mode once settled
      await act('freezeFx', false);
      const raf0 = (await p.evaluate(() => window.__game.getRenderStats().rafTicks));
      await p.waitForTimeout(220);
      const raf1 = (await p.evaluate(() => window.__game.getRenderStats().rafTicks));
      t.equal(raf1 - raf0, 0, `zero idle renderer ticks once cues end (delta=${raf1 - raf0})`);
      await act('freezeFx', true);

      // Advance once past live reduction: no delayed callback or extra audio
      await step(200);
      t.equal((await t.state()).idle, true, 'remains idle after live reduction step');

      // ── 3. Right-left reversal (0/40ms) + live OS reduce at 50ms + NEAR/Last Light/Duplicate/Assay ──
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'auto');
      await mountNearFixture(404);
      await p.evaluate(() => window.__game.clearAudioLog());
      await act('rotate', 1);
      await step(40);
      await act('rotate', -1);
      await step(10);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await t.waitFrames(2);
      await verifyCellParity(0, 0, 'right-left reversal settled by live OS reduce');
      const revDetents = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
      t.equal(revDetents, 0, '0 ghost brass detents on early reversal live reduction (W4-S2-12)');

      // Immediately play on the reduced settled board: held NEA, Last Light, NEAR = 6 once, duplicate echo, numbered Assay
      await act('setTimeRemaining', 25000);
      await act('typeWord', { word: 'NEA', submit: false });
      if (quality === '25d' && t.viewport === 'desktop') await t.shot(`b09-${quality}-held-nea`, { wait: false });
      await press('r');
      await press('Enter');
      const banked1 = await t.state();
      t.equal(banked1.score, 6, 'NEAR scores 6 once in reduced mode');
      t.equal(banked1.wordCount, 1, 'single bank entry');
      t.equal(banked1.isLastLight, true, 'Last Light active in reduced mode');

      await act('typeWord', { word: 'NEAR', submit: true });
      const afterDup = await t.state();
      t.equal(afterDup.score, 6, 'duplicate NEAR does not double-score');
      t.equal(afterDup.wordCount, 1, 'duplicate NEAR does not duplicate ledger');

      await act('finishRound', { immediateAssay: true, skipAutoCommit: true });
      await act('selectAssayWord', 'NEAR');
      const assayStats = await p.evaluate(() => {
        const s = window.__game.getState();
        const rs = window.__game.getRenderStats();
        return {
          assaySelectedWord: s.assaySelectedWord,
          assaySelectedPath: s.assaySelectedPath,
          idle: s.idle,
          atlasVramBytes: rs.atlasVramBytes || 0,
          totalCanvasVramBytes: rs.totalCanvasVramBytes || 0,
          estimatedTotalGpuVramBytes: rs.estimatedTotalGpuVramBytes || 0,
          drawCalls: rs.drawCalls || 0,
          dpr: rs.dpr || 1,
        };
      });
      t.equal(assayStats.assaySelectedWord, 'NEAR', 'Assay numbered review selects NEAR in reduced mode');
      t.equal(assayStats.assaySelectedPath.length, 4, 'Assay numbered path has 4 cubes');
      t.expect(assayStats.atlasVramBytes <= 2 * 1024 * 1024, `atlas VRAM <= 2 MiB (${assayStats.atlasVramBytes})`);
      if (quality === '25d') {
        t.expect(assayStats.totalCanvasVramBytes <= 8 * 1024 * 1024, `2.5D Canvas VRAM <= 8 MiB (${assayStats.totalCanvasVramBytes})`);
      } else {
        t.expect(assayStats.estimatedTotalGpuVramBytes <= 48 * 1024 * 1024, `WebGL GPU VRAM <= 48 MiB (${assayStats.estimatedTotalGpuVramBytes})`);
        t.expect(assayStats.drawCalls <= 90, `WebGL drawCalls <= 90 (${assayStats.drawCalls})`);
      }
      t.expect(assayStats.dpr <= 2, `DPR <= 2 (${assayStats.dpr})`);
      if (quality === '25d' && t.viewport === 'desktop') await t.shot(`b09-${quality}-assay-review`, { wait: false });

      // ── 4. Pause at 125ms into flight -> live OS reduce while covered -> Resume ──
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'auto');
      await launchSeeded(404, false);
      await step(125);
      await act('pause');

      const coveredBeforeReduce = await p.evaluate(() => ({
        veiled: window.__game.getState().veiled,
        tumbleActive: window.__game.getState().tumbleActive,
        cubeDraws: window.__game.getRenderStats().lastFrameCubeDraws,
        ariaCells: document.querySelectorAll('[role="gridcell"]').length,
        activeTumbleVoices: window.__game.getState().audioState.activeTumbleVoiceCount,
      }));
      t.equal(coveredBeforeReduce.veiled, true, 'pause mid-flight veils immediately');
      t.equal(coveredBeforeReduce.tumbleActive, false, 'pause mid-flight stops tumble');
      t.equal(coveredBeforeReduce.cubeDraws, 0, 'zero cube draws under cover');
      t.equal(coveredBeforeReduce.ariaCells, 0, 'zero ARIA cells under cover');
      t.equal(coveredBeforeReduce.activeTumbleVoices, 0, 'zero scheduled clatter under cover');

      await p.emulateMedia({ reducedMotion: 'reduce' });
      await t.waitFrames(2);
      const coveredAfterReduce = await p.evaluate(() => ({
        veiled: window.__game.getState().veiled,
        paused: window.__game.getState().paused,
        cubeDraws: window.__game.getRenderStats().lastFrameCubeDraws,
        ariaCells: document.querySelectorAll('[role="gridcell"]').length,
      }));
      t.equal(coveredAfterReduce.veiled, true, 'live reduce while covered reveals nothing');
      t.equal(coveredAfterReduce.paused, true, 'stays paused while covered');
      t.equal(coveredAfterReduce.cubeDraws, 0, 'zero cube draws after live reduce under cover');
      t.equal(coveredAfterReduce.ariaCells, 0, 'zero ARIA cells after live reduce under cover');
      if (quality === '25d' && t.viewport === 'desktop') await t.shot(`b09-${quality}-covered-reduced`, { wait: false });

      await act('resume');
      await verifyCellParity(0, 0, 'resumed after pause+reduce mid-flight');
      t.equal((await t.state()).tumbleActive, false, 'resumed round does not restart old flight');
      t.equal((await t.state()).idle, true, 'resumed reduced round is idle');

      // ── 5. Revert to Full + Relaunch restores normal flight + Explicit Skip ──
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'full');
      await p.evaluate(() => window.__game.clearAudioLog());
      await launchSeeded(404, false);
      await step(125);
      t.equal((await t.state()).tumbleActive, true, 'Full relaunch restores normal flight');
      if (quality === 'high' && t.viewport === 'desktop') await t.shot(`b09-${quality}-flight-125ms`, { wait: false });
      await act('skipTumble');
      const afterSkip = await p.evaluate(() => ({
        tumbleActive: window.__game.getState().tumbleActive,
        voices: window.__game.getState().audioState.activeTumbleVoiceCount,
        clicks: window.__game.getAudioLog().filter((e) => e.event === 'tumble_settle_click').length,
      }));
      t.equal(afterSkip.tumbleActive, false, 'explicit skip settles flight');
      t.equal(afterSkip.voices, 0, 'explicit skip cancels future clatter');
      t.equal(afterSkip.clicks, 1, 'explicit skip emits 1 settle click');

      if (quality === '25d') {
        await launchSeeded(404, false);
        await step(125);
        t.equal((await t.state()).tumbleActive, true, 'unskipped Full relaunch flies normally');
        for (let e = 0; e < 800; e += 200) await step(200);
        t.equal((await t.state()).tumbleActive, false, 'unskipped Full flight finishes cleanly');
      }
    },
  };
}

const fileParityTest = {
  name: 'W4-S2-09 file:// live motion reduction parity (25d)',
  url: 'index.html?quality=25d',
  fileUrl: true,
  viewports: ['desktop'],
  async run(t) {
    const p = t.page;
    const act = (...args) => t.game('act', ...args);
    const step = (ms) => t.game('step', ms);
    await p.waitForFunction(() => window.__game?.getState().dictReady);
    await act('freezeFx', true);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    await act('setMotion', 'auto');
    await p.mouse.click(10, 10);
    await p.evaluate(() => window.__game.clearAudioLog());
    await act('startSolo', { gridSize: 4, seed: 404, ruleset: 'quartz', durationSec: 180, skipVeil: false });
    await step(125);
    t.equal((await t.state()).tumbleActive, true, 'file:// ordinary launch flies at 125ms');
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await t.waitFrames(2);
    const after = await p.evaluate(() => ({
      tumbleActive: window.__game.getState().tumbleActive,
      idle: window.__game.getState().idle,
      voices: window.__game.getState().audioState.activeTumbleVoiceCount,
      cancels: window.__game.getAudioLog().filter((e) => e.event === 'tumble_cancel').length,
      protocol: location.protocol,
    }));
    t.equal(after.protocol, 'file:', 'verified under file:// protocol');
    t.equal(after.tumbleActive, false, 'file:// live OS reduction settles flight');
    t.equal(after.idle, true, 'file:// idle immediately');
    t.equal(after.voices, 0, 'file:// future clatter cancelled');
    t.equal(after.cancels, 1, 'file:// tumble_cancel emitted once');
  },
};

export const tests = [
  makeLiveReductionTest('25d'),
  makeLiveReductionTest('high'),
  fileParityTest,
];

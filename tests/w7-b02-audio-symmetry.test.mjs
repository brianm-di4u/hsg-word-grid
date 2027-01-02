// WF-7 Wave 7 Batch W7-B02 Browser Regression (W6-S5-02):
// Verifies deliberate audio confirmation for:
// 1. Tap-to-Chain / Tap-Only re-anchor onto non-adjacent cube (action: 'reanchor')
// 2. Deliberate player clears via 1-cube head-tap ('head_tap_under_minlen') and mouse right-click ('right_click'),
//    while system clears on Pause veil / round expiry remain silent
// 3. Qu cube marked as a Glowing Vein synthesizing the +28ms secondary ping in trace_step_vein without clipping
// 4. Dynamically generated Assay empty-state CTA buttons (#btn-assay-empty-near, #btn-assay-empty-clear) emitting ui_click

const QU_VEIN_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitBootReady(page) {
  await page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 12000 });
}

async function getCubeCenter(page, logicalIdx) {
  return page.evaluate((idx) => {
    const cell = document.querySelector(`[role="gridcell"][data-logical-index="${idx}"]`);
    if (!cell) return null;
    const r = cell.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, logicalIdx);
}

export const tests = [
  {
    name: 'W7-B02 (W6-S5-02): Tap-Only & desktop reanchor plays trace_step/vein, head-tap & right-click play trace_clear, veil/expiry stay silent',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      t.page.setDefaultTimeout(15000);
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await waitBootReady(t.page);

      // Unlock audio with real user click
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(
        () => window.__game.getState().screen === 'S07_ACTIVE_PLAY' && window.__game.getState().audioState.unlocked,
        null,
        { timeout: 6000 },
      );

      // Mount forced board with Veins at cube 0 (Qu) and cube 10 (N), enable Tap-Only
      await t.page.evaluate((faces) => {
        window.__game.act('freezeFx', true);
        window.__game.act('setTapOnly', true);
        window.__game.act('setForcedBoard', { faces, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      }, QU_VEIN_FACES);
      await t.waitFrames(2);

      const p0 = await getCubeCenter(t.page, 0);   // (0,0) Qu (Vein)
      const p1 = await getCubeCenter(t.page, 1);   // (0,1) A (non-Vein, adjacent to 0)
      const p10 = await getCubeCenter(t.page, 10); // (2,2) N (Vein, non-adjacent to 0)
      const p3 = await getCubeCenter(t.page, 3);   // (0,3) T (non-Vein, non-adjacent to 10 & 0)
      t.expect(Boolean(p0 && p1 && p10 && p3), 'All target gridcell centers projected');

      const playedCues = () => t.page.evaluate(() => window.__game.getAudioLog().filter((e) => !e.meta?.skipped && e.gain > 0).map((e) => e.cue));

      // 1. Tap cube 0 (Qu + Vein -> start -> trace_step_vein)
      await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.step(50); });
      await t.page.mouse.click(p0.x, p0.y);
      await t.waitFrames(1);
      t.expect((await playedCues()).includes('trace_step_vein'), 'Start tap on Qu Vein cube 0 emits trace_step_vein');

      // 2. Tap non-adjacent Vein cube 10 (reanchor -> trace_step_vein!)
      await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.step(50); });
      await t.page.mouse.click(p10.x, p10.y);
      await t.waitFrames(1);
      const reanchorVeinCues = await playedCues();
      t.equal(await t.page.evaluate(() => window.__game.getState().activeChain.length), 1, 'Re-anchor reset chain to 1 cube [10]');
      t.expect(reanchorVeinCues.includes('trace_step_vein'), `Re-anchor onto non-adjacent Vein cube 10 emits trace_step_vein (got ${JSON.stringify(reanchorVeinCues)})`);

      // 3. Tap non-adjacent normal cube 3 (reanchor -> trace_step!)
      await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.step(50); });
      await t.page.mouse.click(p3.x, p3.y);
      await t.waitFrames(1);
      const reanchorStdCues = await playedCues();
      t.equal(await t.page.evaluate(() => window.__game.getState().activeChain.length), 1, 'Re-anchor reset chain to 1 cube [3]');
      t.expect(reanchorStdCues.includes('trace_step'), `Re-anchor onto non-adjacent normal cube 3 emits trace_step (got ${JSON.stringify(reanchorStdCues)})`);

      // 4. Tap cube 3 again after >160ms ERR-04 Tap-Only bounce dedup to deselect 1-cube chain (head_tap_under_minlen -> trace_clear!)
      const tBeforeHeadTap = await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.step(250); return performance.now(); });
      await t.page.waitForFunction((t0) => performance.now() - t0 >= 190, tBeforeHeadTap);
      await t.page.mouse.click(p3.x, p3.y);
      await t.waitFrames(1);
      const headTapClear = await playedCues();
      t.equal(await t.page.evaluate(() => window.__game.getState().activeChain.length), 0, '1-cube head-tap cleared chain');
      t.expect(headTapClear.includes('trace_clear'), `1-cube head-tap clear emits trace_clear (got ${JSON.stringify(headTapClear)})`);

      // 5. Switch to default hybrid desktop mode, build 2-cube chain 0->1, right-click -> trace_clear!
      await t.page.evaluate(() => { window.__game.act('setTapOnly', false); window.__game.step(50); });
      await t.page.mouse.click(p0.x, p0.y);
      await t.page.evaluate(() => window.__game.step(50));
      await t.page.mouse.click(p1.x, p1.y);
      await t.waitFrames(1);
      t.equal(await t.page.evaluate(() => window.__game.getState().activeChain.length), 2, '2-cube chain active before right-click');

      await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.step(50); });
      await t.page.mouse.click(p1.x, p1.y, { button: 'right' });
      await t.waitFrames(1);
      const rightClickClear = await playedCues();
      t.equal(await t.page.evaluate(() => window.__game.getState().activeChain.length), 0, 'Right-click cleared chain');
      t.equal(
        rightClickClear.filter((c) => c === 'trace_clear').length,
        1,
        `Mouse right-click emits exactly 1 trace_clear (got ${JSON.stringify(rightClickClear)})`,
      );

      // 6. System clears (Pause veil and round expiry) must emit ZERO trace_clear cues!
      await t.page.evaluate(() => window.__game.step(50));
      await t.page.mouse.click(p0.x, p0.y);
      await t.page.evaluate(() => window.__game.step(50));
      await t.page.mouse.click(p1.x, p1.y);
      await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.step(50); });
      await t.page.click('#btn-pause');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S08_PAUSED_VEILED');
      const pauseClearCues = await playedCues();
      t.equal(pauseClearCues.includes('trace_clear'), false, `Pause veil clear stays silent (no trace_clear; got ${JSON.stringify(pauseClearCues)})`);

      await t.page.click('#btn-pause-resume-rail');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
      await t.page.evaluate(() => window.__game.step(50));
      await t.page.mouse.click(p0.x, p0.y);
      await t.page.evaluate(() => { window.__game.clearAudioLog(); window.__game.act('finishRound', { immediateAssay: true }); });
      await t.waitFrames(2);
      const expiryClearCues = await playedCues();
      t.equal(expiryClearCues.includes('trace_clear'), false, `Round expiry clear stays silent (no trace_clear; got ${JSON.stringify(expiryClearCues)})`);
    },
  },
  {
    name: 'W7-B02 (W6-S5-02): Qu-on-Vein offline render adds +28ms ping with 0 clips & Assay empty-state CTAs emit ui_click',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      t.page.setDefaultTimeout(15000);
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await waitBootReady(t.page);

      // 1. Offline PCM check: trace_step_vein with isQu:true vs isQu:false at 1.00/1.00 full volume
      const noQu = await t.game('audioRender', 'trace_step_vein', 0.45, true, { seed: 11, step: 2, isQu: false });
      const withQu = await t.game('audioRender', 'trace_step_vein', 0.45, true, { seed: 11, step: 2, isQu: true });
      t.equal(noQu.ok, true, 'trace_step_vein (isQu:false) offline render succeeded');
      t.equal(withQu.ok, true, 'trace_step_vein (isQu:true) offline render succeeded');
      t.equal(withQu.clippedSamples, 0, 'trace_step_vein (isQu:true) has 0 clipped samples at 1.00/1.00');
      t.expect(withQu.peak > 0.05 && withQu.peak < 0.85, `trace_step_vein (isQu:true) peak stays clean under 0.85 (${withQu.peak})`);
      t.expect(
        withQu.rms !== noQu.rms || withQu.peak !== noQu.peak,
        `trace_step_vein (isQu:true) synthesizes measurable +28ms secondary ping (rms ${withQu.rms} vs ${noQu.rms})`,
      );

      // 2. Unlock audio, mount forced board with 0 Specimen words & 0 claims -> S11 Finds empty-state CTA emits ui_click
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().audioState.unlocked, null, { timeout: 6000 });
      await t.page.evaluate(() => {
        window.__game.act('freezeFx', true);
        const plainFaces = [
          'C', 'A', 'T', 'X',
          'D', 'O', 'G', 'Z',
          'M', 'U', 'G', 'X',
          'J', 'K', 'V', 'W',
        ];
        window.__game.act('setForcedBoard', { faces: plainFaces, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        window.__game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 4; i++) window.__game.step(200);
        window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        window.__game.act('selectAssayTab', 'finds');
      });
      await t.waitFrames(2);

      const emptyBtnId = await t.page.evaluate(() => {
        const b = document.querySelector('#assay-word-list .assay-empty-state button');
        return b ? b.id : null;
      });
      t.expect(
        emptyBtnId === 'btn-assay-empty-near' || emptyBtnId === 'btn-assay-empty-all',
        `Empty Finds tab renders empty-state CTA (${emptyBtnId})`,
      );

      await t.page.evaluate(() => window.__game.clearAudioLog());
      await t.page.click(`#${emptyBtnId}`);
      await t.waitFrames(1);
      const nearClick = await t.page.evaluate((expectedId) => {
        const log = window.__game.getAudioLog();
        return log.find((e) => e.cue === 'ui_click' && !e.meta?.skipped && e.gain > 0 && e.meta?.controlId === expectedId) || null;
      }, emptyBtnId);
      t.expect(Boolean(nearClick), `Clicking #${emptyBtnId} records audible ui_click with controlId '${emptyBtnId}'`);

      // 3. Also verify cube-filtered empty-state CTA (#btn-assay-empty-clear) emits ui_click with controlId 'btn-assay-empty-clear'
      await t.page.evaluate(() => {
        window.__game.act('selectAssayTab', 'finds');
        window.__game.act('tapAssayCube', 0);
      });
      await t.waitFrames(1);
      const hasClearBtn = await t.page.evaluate(() => Boolean(document.getElementById('btn-assay-empty-clear')));
      t.equal(hasClearBtn, true, 'Cube-filtered empty Finds tab renders #btn-assay-empty-clear');

      await t.page.evaluate(() => window.__game.clearAudioLog());
      await t.page.click('#btn-assay-empty-clear');
      await t.waitFrames(1);
      const clearClick = await t.page.evaluate(() => {
        const log = window.__game.getAudioLog();
        return log.find((e) => e.cue === 'ui_click' && !e.meta?.skipped && e.gain > 0 && e.meta?.controlId === 'btn-assay-empty-clear') || null;
      });
      t.expect(Boolean(clearClick), `Clicking #btn-assay-empty-clear records audible ui_click with controlId 'btn-assay-empty-clear'`);
    },
  },
];

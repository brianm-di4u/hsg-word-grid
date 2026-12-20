// W1-B08 (W3-P-N01) Browser Suite:
// Verifies single authoritative turn destination, continuous pose, under-lid zero-leak & silence,
// rapid bursts (0/45/90), queued/direct reversals (0/40/80, 0/40 + OS reduced at 50),
// mid-turn renderer/quality switch, mid-turn deadline expiry, held focus (Qu/A -> QUA),
// NEA -> NEAR = 6 once, save & reload restoration, and 16/16 (or 25/25) center-pick parity
// across both 2.5D Canvas and 3D WebGL renderers on desktop & mobile viewports.

const FIXTURE_4X4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const FIXTURE_5X5 = [
  'Qu', 'A', 'R', 'T', 'D',
  'S', 'E', 'Z', 'O', 'B',
  'P', 'I', 'N', 'E', 'G',
  'C', 'L', 'A', 'S', 'U',
  'H', 'F', 'V', 'O', 'W',
];

function makeTest(quality) {
  return {
    name: `W3-P-N01 turn pose, detent & reconciliation (${quality})`,
    url: `index.html?quality=${quality}`,
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const step = (ms) => t.game('step', ms);
      const press = (key) => p.keyboard.press(key);

      await p.waitForFunction(() => window.__game?.getState().dictReady);
      await act('freezeFx', true);
      await act('setMotion', 'full');

      const verifyAllCellsAgree = async (expectedRot, expectedTopLeftLogical, label) => {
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
            if (picked !== logical) mismatches.push({ vIdx: i, logical, picked, label: el.getAttribute('aria-label') });
          }
          return {
            rotation: s.rotation,
            presentedRotation: s.presentedRotation,
            rotating: s.rotating,
            thetaRad: s.thetaRad,
            cellCount: cells.length,
            topLeftLogical: cells[0] ? Number(cells[0].dataset.logicalIndex) : -1,
            topLeftLabel: cells[0] ? cells[0].getAttribute('aria-label') : '',
            mismatches,
          };
        });
        t.equal(res.rotation, expectedRot, `${label}: logical rotation === ${expectedRot}`);
        t.equal(res.presentedRotation, expectedRot, `${label}: presentedRotation === ${expectedRot}`);
        t.equal(res.rotating, false, `${label}: settled (rotating === false)`);
        t.expect(Math.abs(res.thetaRad) < 1e-4, `${label}: thetaRad === 0 (got ${res.thetaRad})`);
        t.equal(res.topLeftLogical, expectedTopLeftLogical, `${label}: top-left logical === ${expectedTopLeftLogical}`);
        t.equal(res.mismatches.length, 0, `${label}: 100% cell-center pick/ARIA agreement (${JSON.stringify(res.mismatches)})`);
        return res;
      };

      const mountFixture4 = async (seed = 404) => {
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

      // ── 1. pose-veil-and-restore: CW -> Pause at 70ms -> 0 draws / 0 ARIA / 0 detents under lid -> orientation flip -> Resume -> 500ms -> C at top-left + save/reload ──
      await mountFixture4(404);
      await t.shot(`b08-${quality}-before`, { wait: false });
      await p.evaluate(() => window.__game.clearAudioLog());
      const remainingBeforePause = (await t.state()).remainingMs;

      await act('rotate', 1);
      await step(70);
      await act('pause');

      const covered = await p.evaluate(() => {
        const g = window.__game;
        const s = g.getState();
        const rs = g.getRenderStats();
        return {
          veiled: s.veiled,
          paused: s.paused,
          rotation: s.rotation,
          presentedRotation: s.presentedRotation,
          rotating: s.rotating,
          remainingMs: s.remainingMs,
          cubeDraws: rs.lastFrameCubeDraws,
          ariaCells: document.querySelectorAll('[role="gridcell"]').length,
        };
      });
      t.equal(covered.veiled, true, 'pause veils synchronously');
      t.equal(covered.cubeDraws, 0, 'zero visible cube draws under pause veil');
      t.equal(covered.ariaCells, 0, 'zero exposed ARIA gridcells under pause veil');
      t.equal(covered.rotation, 1, 'accepted quarter preserved under pause veil');
      t.equal(covered.presentedRotation, 1, 'rig reconciled to accepted quarter 1 under pause veil');
      t.equal(covered.rotating, false, 'rotation animation stopped under pause veil');
      if (quality === '25d') await t.shot(`b08-${quality}-covered`, { wait: false });

      // Advance 200ms while paused: zero clock loss, zero detent catch under the lid
      await step(200);
      const pausedAfter200 = await p.evaluate(() => ({
        remainingMs: window.__game.getState().remainingMs,
        detents: window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
      }));
      t.equal(pausedAfter200.remainingMs, covered.remainingMs, 'zero clock loss while manually paused');
      t.equal(pausedAfter200.detents, 0, 'zero detent sound underneath closed pause lid');
      t.expect(covered.remainingMs <= remainingBeforePause, 'no free clock extension on pause');

      // Flip portrait <-> landscape while paused on mobile
      if (t.viewport === 'mobile') {
        const origVp = p.viewportSize();
        await p.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(1);
        await p.setViewportSize(origVp);
        await t.waitFrames(1);
      }

      await act('resume');
      await step(500);
      await verifyAllCellsAgree(1, 12, 'after pause-resume');
      if (quality === '25d') await t.shot(`b08-${quality}-resumed`, { wait: false });

      // Keyboard Space at top-left selects C (logical 12); Escape clears
      await press('Control+Home');
      await press(' ');
      t.equal(String((await t.state()).activeChain), '12', 'keyboard activation at top-left selects C (12)');
      await press('Escape');

      // Reload paused save on same browser context and verify quarter 1 restores cleanly
      await act('pause');
      const savedRot = await p.evaluate(() => {
        const raw = localStorage.getItem('hsg_word_grid_save_v1');
        return raw ? JSON.parse(raw).activeRun?.rotation : null;
      });
      t.equal(savedRot, 1, 'saved activeRun records quarter 1');
      await p.reload({ waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => window.__game?.getState().dictReady);
      await act('freezeFx', true);
      await act('continueGame');
      await t.waitFrames(1);
      await verifyAllCellsAgree(1, 12, 'after paused save & reload');

      // ── 2. pose-queued-reversal & quartz-visual-turn-bursts: Triple CW (0/45/90) with NEA + Last Light -> T (3), NEAR scores 6 once, 1 detent ──
      await act('setMotion', 'full');
      await mountFixture4(404);
      await act('setTimeRemaining', 25000);
      await act('typeWord', { word: 'NEA', submit: false });
      await p.evaluate(() => window.__game.clearAudioLog());
      await act('rotate', 1);
      await step(45);
      await act('rotate', 1);
      await step(45);
      await act('rotate', 1);
      for (let e = 0; e < 500; e += 200) await step(Math.min(200, 500 - e));

      await verifyAllCellsAgree(3, 3, 'triple CW 0/45/90');
      const afterTriple = await p.evaluate(() => ({
        word: window.__game.getState().activeWord,
        detents: window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
      }));
      t.equal(afterTriple.word, 'NEA', 'typed NEA chain survives triple CW');
      t.equal(afterTriple.detents, 1, 'triple CW fires exactly 1 brass detent catch');
      await press('r');
      await press('Enter');
      const afterNear = await t.state();
      t.equal(afterNear.score, 6, 'completing NEAR after triple CW scores 6 once');
      t.equal(afterNear.wordCount, 1, 'single NEAR claim in ledger');

      // ── 3. Queued reversal CW/CW/CCW (0/40/80) -> quarter 1 (C=12), 1 detent catch ──
      await mountFixture4(404);
      await p.evaluate(() => window.__game.clearAudioLog());
      await act('rotate', 1);
      await step(40);
      await act('rotate', 1);
      await step(40);
      await act('rotate', -1);
      for (let e = 0; e < 500; e += 200) await step(Math.min(200, 500 - e));
      await verifyAllCellsAgree(1, 12, 'CW/CW/CCW 0/40/80');
      const revDetents = await p.evaluate(() => window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length);
      t.equal(revDetents, 1, 'CW/CW/CCW fires exactly 1 brass detent catch');

      // ── 4. Direct reversal CW/CCW (0/40) + live OS prefers-reduced-motion at 50 -> quarter 0 (Qu=0) synced immediately ──
      await act('setMotion', 'auto');
      await mountFixture4(404);
      await p.evaluate(() => window.__game.clearAudioLog());
      await act('rotate', 1);
      await step(40);
      await act('rotate', -1);
      await step(10);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.waitForFunction(() => !window.__game.getState().rotating, null, { timeout: 10000 });
      await verifyAllCellsAgree(0, 0, 'CW/CCW 0/40 + live OS reduced at 50');
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'full');

      // ── 5. w4s2-held-focus & qs5-turn-intent: Qu selected, A focused -> CW -> Space produces QUA at row 2 col 4; empty keeps slot; external button keeps focus ──
      await mountFixture4(42);
      await press('Control+Home');
      await press(' '); // Qu
      await press('ArrowRight'); // A
      await press(']'); // CW
      await step(200);
      const heldInfo = await p.evaluate(() => {
        const a = document.activeElement;
        const cells = [...document.querySelectorAll('[role="gridcell"]')];
        return {
          logical: Number(a?.dataset?.logicalIndex),
          vIdx: cells.indexOf(a),
          label: a?.getAttribute('aria-label') || '',
        };
      });
      t.equal(heldInfo.logical, 1, 'held focus stays on A (logical 1)');
      t.equal(heldInfo.vIdx, 7, 'A sits at row 2 col 4 (vIdx 7)');
      t.expect(heldInfo.label.includes('row 2 col 4'), `A label announces row 2 col 4 (got "${heldInfo.label}")`);
      await press(' ');
      t.equal((await t.state()).activeWord, 'QUA', 'Space after CW produces QUA');

      // External button keeps focus
      await p.focus('#btn-rotate-cw');
      await press('Enter');
      await step(200);
      const extActive = await p.evaluate(() => document.activeElement?.id);
      t.equal(extActive, 'btn-rotate-cw', 'external Rotate button keeps actual focus');
      t.equal((await t.state()).activeWord, 'QUA', 'chain preserved on external button turn');

      // ── 6. Mid-turn quality/renderer switch (5x5 board) reconciles rig, projection & picks synchronously ──
      await act('setForcedBoard', {
        faces: FIXTURE_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        seed: 404,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        startActive: true,
      });
      await t.waitFrames(1);
      await act('rotate', 1);
      await step(70);
      const altQuality = quality === '25d' ? '25d' : '25d';
      await act('setGraphicsQuality', altQuality);
      await t.waitFrames(1);
      await verifyAllCellsAgree(1, 20, '5x5 mid-turn quality switch');
      if (quality === 'high') {
        await act('setGraphicsQuality', 'high');
        await t.waitFrames(1);
        await verifyAllCellsAgree(1, 20, '5x5 return to high renderer');
      }

      // ── 7. Mid-turn deadline expiry settles rig to accepted quarter without late detent ──
      await mountFixture4(404);
      await act('typeWord', { word: 'NEAR', submit: false });
      await p.evaluate(() => window.__game.clearAudioLog());
      await act('rotate', 1);
      await step(70);
      await act('triggerAutoCommit', { immediateAssay: true });
      await step(200);
      const afterExp = await p.evaluate(() => {
        const s = window.__game.getState();
        return {
          screen: s.screen,
          rotation: s.rotation,
          presentedRotation: s.presentedRotation,
          rotating: s.rotating,
          score: s.score,
          detents: window.__game.getAudioLog().filter((e) => e.event === 'tray_rotate_detent').length,
        };
      });
      t.equal(afterExp.rotation, 1, 'expiry keeps accepted quarter 1');
      t.equal(afterExp.presentedRotation, 1, 'expiry settles rig to quarter 1');
      t.equal(afterExp.rotating, false, 'expiry stops rotation cleanly');
      t.equal(afterExp.score, 6, 'mid-turn expiry auto-banks NEAR once for 6');
      t.equal(afterExp.detents, 0, 'zero late brass detent catch fires after mid-turn expiry');
    },
  };
}

export const tests = [makeTest('25d'), makeTest('high')];

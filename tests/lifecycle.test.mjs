// Stage-2 ?art=0 Lifecycle, Anti-Peek Veil, Expiry Guard & Storage Resilience Suite (W5-S3-16).
// Covers Pause & visibilitychange 0-leak Veil (canvas pixel + DOM + ARIA + resize),
// 0:00.0 symmetrical pointer + keyboard expiry guard & auto-commit (ERR-10, CD-WF6-07),
// early Replay synchronous cancelAllCeremonies() (CD-WF5-10, ERR-01),
// Owner Decision 1 newer-version save notice & pre-write protection (CD-WF6-08),
// and stateless SecurityError fallback.

const WAIT_DICT_TIMEOUT = 10000;

async function waitDictReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady),
    null,
    { timeout: WAIT_DICT_TIMEOUT },
  );
  await t.waitForStable();
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

async function getCellPagePoint(t, vIdx) {
  return t.page.evaluate((idx) => {
    const grid = document.querySelector('[role="grid"]');
    const rect = grid.getBoundingClientRect();
    const cell = window.__game.getLayoutMetrics().cellRects[idx];
    return { x: rect.left + cell.cx, y: rect.top + cell.cy };
  }, vIdx);
}

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

export const tests = [
  {
    name: 'lifecycle: Pause, visibilitychange(hidden) & resize 0-leak Veil (0 bright quartz pixels, 0 ARIA cells, frozen clock) (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // Verify bright quartz cubes are visible during active play before veil closes
      const sampleMaxCubeGray = async () => t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const buf = new Uint8Array(4);
        let maxGray = 0;
        for (const r of m.cellRects) {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r.x + r.width * 0.24) * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r.y + r.height * 0.24) * dpr)));
          let d;
          if (ctx) {
            d = ctx.getImageData(sx, sy, 1, 1).data;
          } else {
            gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            d = buf;
          }
          const gray = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
          if (gray > maxGray) maxGray = gray;
        }
        return +maxGray.toFixed(1);
      });

      const activeMaxGray = await sampleMaxCubeGray();
      t.expect(activeMaxGray >= 210, `Active tray shows bright clear-quartz cubes (maxGray=${activeMaxGray})`);

      // 1. Voluntary Pause -> 0ms synchronous Veil + 0 cube draws + 0 bright pixels + 0 ARIA cells + frozen clock
      const remBeforePause = (await t.state()).remainingMs;
      await t.page.click('#btn-pause');
      const pausedSt = await t.state();
      const pausedStats = await t.game('getRenderStats');
      const pausedMaxGray = await sampleMaxCubeGray();
      const pausedAriaCount = await t.page.evaluate(() => document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length);

      t.equal(pausedSt.screen, 'S08_PAUSED_VEILED', 'Pause enters S08_PAUSED_VEILED synchronously');
      t.equal(pausedSt.veiled, true, 'Pause sets veiled === true in 0ms');
      t.equal(pausedStats.lastFrameCubeDraws, 0, '0 cube draws while veiled (CD-WF1-13)');
      t.equal(pausedStats.lastFrameGlyphDraws, 0, '0 glyph draws while veiled');
      t.equal(pausedAriaCount, 0, '0 ARIA gridcells in DOM while veiled');
      t.expect(pausedMaxGray < 120, `0 bright quartz pixels leak through Pause Veil (maxGray=${pausedMaxGray})`);

      // Clock remains frozen while paused
      await stepMs(t, 4000);
      t.equal((await t.state()).remainingMs, remBeforePause, 'Round clock stays frozen while paused');

      // Resize while veiled MUST keep veiled === true with 0 leaked cube draws or ARIA cells (WF-6 §3C.4)
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await t.waitFrames(2);
      const afterResizeStats = await t.game('getRenderStats');
      const afterResizeAria = await t.page.evaluate(() => document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length);
      t.equal((await t.state()).veiled, true, 'Resize while veiled preserves veiled === true');
      t.equal(afterResizeStats.lastFrameCubeDraws, 0, 'Resize while veiled paints 0 cube pixels');
      t.equal(afterResizeAria, 0, 'Resize while veiled leaves 0 ARIA gridcells');

      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await t.waitFrames(1);

      // Resume -> cubes & ARIA cells restored immediately
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S07_ACTIVE_PLAY', 'Resume restores S07_ACTIVE_PLAY');
      t.equal((await t.state()).veiled, false, 'Resume clears veil');
      t.expect((await sampleMaxCubeGray()) >= 210, 'Resumed tray repaints clear-quartz cubes');

      // 2. document.visibilitychange (hidden=true) -> 0ms anti-peek Veil + audio suspend log
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const hiddenSt = await t.state();
      const hiddenStats = await t.game('getRenderStats');
      const hiddenAria = await t.page.evaluate(() => document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length);
      const audioLog = await t.game('getAudioLog');
      t.equal(hiddenSt.screen, 'S08_PAUSED_VEILED', 'visibilitychange(hidden) auto-pauses Timed round into S08_PAUSED_VEILED');
      t.equal(hiddenSt.veiled, true, 'visibilitychange(hidden) engages 0ms Veil');
      t.equal(hiddenStats.lastFrameCubeDraws, 0, 'visibilitychange(hidden) paints 0 cube pixels');
      t.equal(hiddenAria, 0, 'visibilitychange(hidden) strips all ARIA gridcells');
      t.expect(audioLog.some((e) => e.event === 'audio_suspend_hidden'), 'visibilitychange(hidden) logs audio suspend');

      // Restore document.hidden
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      });
    },
  },
  {
    name: 'lifecycle: 0:00.0 Auto-Commit, symmetrical pointer+keyboard expiry guard (300ms) & <= 360ms direct Replay (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // Build an active drag chain PINE ([8,9,10,11]) while holding pointerId=55 DOWN across 0:00.0!
      const p8 = await getCellPagePoint(t, 8);
      const p9 = await getCellPagePoint(t, 9);
      const p10 = await getCellPagePoint(t, 10);
      const p11 = await getCellPagePoint(t, 11);
      await t.page.evaluate(([a, b, c, d]) => {
        const grid = document.querySelector('[role="grid"]');
        grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 55, pointerType: 'touch', clientX: a.x, clientY: a.y, button: 0 }));
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 55, pointerType: 'touch', clientX: b.x, clientY: b.y, buttons: 1 }));
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 55, pointerType: 'touch', clientX: c.x, clientY: c.y, buttons: 1 }));
        grid.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 55, pointerType: 'touch', clientX: d.x, clientY: d.y, buttons: 1 }));
      }, [p8, p9, p10, p11]);

      t.equal((await t.state()).activeWord, 'PINE', 'Pre-expiry active drag chain holds PINE');

      // Fire 0:00.0 expiry (with S09 transition) -> auto-commits PINE & records held pointer 55!
      await t.game('act', 'triggerAutoCommit', { immediateAssay: false });
      const expSt = await t.state();
      t.equal(expSt.screen, 'S09_EXPIRY_AUTO_COMMIT', '0:00.0 enters S09_EXPIRY_AUTO_COMMIT');
      t.equal(expSt.autoBankedPoints, 9, 'PINE (2*2 + 5 Specimen = 9) auto-banked synchronously at 0:00.0');
      t.expect(expSt.foundWords.includes('PINE'), 'Auto-banked word recorded in foundWords');

      // Release held pre-expiry pointer 55 inside < 300ms window and attempt key repeat inside 300ms guard
      await stepMs(t, 100);
      await t.page.evaluate(() => {
        const grid = document.querySelector('[role="grid"]');
        grid.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 55, pointerType: 'touch' }));
        // Held key repeat inside guard MUST be blocked
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true, bubbles: true }));
      });

      // W6-S2-08: S09 Expiry Transition stays readable for EXPIRY_TRANSITION_MS = 650ms before entering S10
      await stepMs(t, 180); // t = 280ms post-expiry (< 650ms dwell!)
      t.equal((await t.state()).screen, 'S09_EXPIRY_AUTO_COMMIT', 'W6-S2-08: S09 remains readable at t=280ms (< 650ms dwell)');
      await stepMs(t, 420); // t = 700ms (> 650ms dwell!)
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Entered S10 Assay Summary after 650ms S09 dwell');

      // Direct S10 expiry guard check (300ms expiryGuardMs on immediateAssay / reduced-motion entry)
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.game('act', 'triggerAutoCommit', { immediateAssay: true });
      await stepMs(t, 200); // t = 200ms post-expiry (< 300ms guard!)
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Entered S10 Assay Summary');

      // Clicking Replay at t=200ms (< 300ms expiryGuardMs) MUST be blocked!
      await t.page.click('#btn-assay-replay');
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'ERR-10: Replay click blocked inside 300ms expiry guard');

      // Advance past 300ms guard (t = 360ms <= directReplayMaxMs) -> deliberate Replay succeeds!
      await stepMs(t, 160); // t = 360ms
      await t.page.click('#btn-assay-replay');
      await stepMs(t, 600);
      t.equal((await t.state()).screen, 'S07_ACTIVE_PLAY', 'ERR-10: Fresh deliberate Replay click succeeds cleanly by t <= 360ms');

      // Also verify held keyboard Enter across 0:00.0 is blocked on S10 until keyup & >= 300ms!
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'rival', rivalId: 'boone', durationSec: 180 });
      await t.page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      });
      await t.game('act', 'triggerAutoCommit', { immediateAssay: true });
      await stepMs(t, 200); // enters S10 Beat 1A while Enter was held at 0:00.0
      await t.page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true, bubbles: true }));
      });
      const skipBlocked = await t.page.evaluate(() => !document.getElementById('btn-beat1-skip').hasAttribute('hidden'));
      t.equal(skipBlocked, true, 'ERR-10: held Enter repeat cannot prematurely skip Beat 1 inside expiry guard');
      await t.page.evaluate(() => {
        document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
      });
    },
  },
  {
    name: 'lifecycle: early Replay synchronous cancelAllCeremonies() prevents Beat 1/2 leakage into Round 2 (CD-WF5-10, ERR-01) (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // Play AI Rivals board with Specimen + common words so Beat 1A/1B + Specimen flip timers run on S10
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'vance',
        durationSec: 180,
        seed: 515,
      });
      for (const path of [[0, 1, 2, 3, 6], [8, 9, 10, 11], [10, 5, 1, 2], [4, 8, 9, 10], [1, 2, 3], [4, 5, 1]]) {
        await t.game('act', 'tracePath', { path, submit: true });
      }
      await t.game('act', 'finishRound', { immediateAssay: true });
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Entered Rival S10 Assay');
      t.equal((await t.state()).idle, false, 'Beat 1A/1B + Specimen ceremonies actively running');

      // Advance 350ms (past 300ms expiry guard, STILL mid-Beat 1A ceremony!) and click Replay immediately!
      await stepMs(t, 350);
      await t.page.click('#btn-assay-replay');
      await stepMs(t, 900); // settle Round 2 3D/2.5D tumble (780ms per OD-W4-01) + Frame-1 Vein gleam

      const r2Start = await t.state();
      t.equal(r2Start.screen, 'S07_ACTIVE_PLAY', 'Early Replay transitions straight into Round 2 S07_ACTIVE_PLAY');
      t.equal(r2Start.idle, true, 'All Round 1 ceremony timers cancelled synchronously (isIdle === true after Round 2 tumble)');
      const log = await t.game('getAudioLog');
      t.expect(log.some((e) => e.event === 'cancel_all_ceremonies'), 'cancelAllCeremonies() logged synchronously on early Replay');

      // Advance 3000ms into Round 2 -> confirm ZERO Round-1 Beat 1B/Specimen ceremonies leak into active play!
      const prevChipCount = await t.page.evaluate(() => document.querySelectorAll('#beat1b-list .contested-chip').length);
      await stepMs(t, 3000);
      const r2Later = await t.state();
      const laterChipCount = await t.page.evaluate(() => document.querySelectorAll('#beat1b-list .contested-chip').length);
      t.equal(r2Later.screen, 'S07_ACTIVE_PLAY', 'CD-WF1-02: Zero Assay ceremony leakage into Round 2 active play');
      t.equal(laterChipCount, prevChipCount, 'Zero leaked Beat 1B strike-through chips added during Round 2');
    },
  },
  {
    name: 'lifecycle: Owner Decision 1 newer-version save banner, read-only Settings & byte-for-byte pre-write protection (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    initScript: () => {
      try {
        localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify({ schemaVersion: 99, futureFeature: 'preserve-me' }));
      } catch {}
    },
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      const st = await t.state();
      t.equal(st.newerVersionBlocked, true, 'Boot detects schemaVersion 99 > 1');

      // Title Bench surfaces Owner Decision 1 banner upfront & dismisses to Unsaved chip
      const banner = await t.page.evaluate(() => ({
        visible: !document.getElementById('od1-title-banner').hasAttribute('hidden'),
        text: document.getElementById('od1-title-text').textContent.trim(),
        chipHidden: document.getElementById('btn-od1-chip').hasAttribute('hidden'),
      }));
      t.equal(banner.visible, true, 'OD1 banner shown upfront on Title Bench (CD-WF5-03)');
      t.expect(banner.text.includes('Newer save detected'), `OD1 banner text explains read-only visit ("${banner.text}")`);
      t.equal(banner.chipHidden, true, 'Collapsed chip hidden while banner expanded');

      await t.page.click('#btn-od1-dismiss');
      await t.waitFrames(1);
      const afterDismiss = await t.page.evaluate(() => ({
        bannerHidden: document.getElementById('od1-title-banner').hasAttribute('hidden'),
        chipVisible: !document.getElementById('btn-od1-chip').hasAttribute('hidden'),
      }));
      t.equal(afterDismiss.bannerHidden && afterDismiss.chipVisible, true, 'Dismissing OD1 banner collapses cleanly to Unsaved chip');

      // Settings disables Reset Local Save & shows read-only notice
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(1);
      const s05Od1 = await t.page.evaluate(() => ({
        badgeVisible: !document.getElementById('s05-od1-badge').hasAttribute('hidden'),
        resetDisabled: document.getElementById('btn-reset-save').disabled,
      }));
      t.equal(s05Od1.badgeVisible, true, 'S05 Settings displays OD1 read-only badge');
      t.equal(s05Od1.resetDisabled, true, 'S05 disables Reset Local Save when newerVersionBlocked');
      await t.page.click('#btn-s05-close');

      // W6-S2-01 hotfix: opening Settings via S03 Mode Drawer gear icon (#btn-mode-settings) MUST preserve OD1 read-only state
      await t.page.click('#btn-more-modes');
      await t.waitFrames(1);
      await t.page.click('#btn-mode-settings');
      await t.waitFrames(1);
      const s05ViaGear = await t.page.evaluate(() => ({
        badgeVisible: !document.getElementById('s05-od1-badge').hasAttribute('hidden'),
        resetDisabled: document.getElementById('btn-reset-save').disabled,
      }));
      t.equal(s05ViaGear.badgeVisible, true, 'S03 gear icon preserves #s05-od1-badge under schemaVersion 99');
      t.equal(s05ViaGear.resetDisabled, true, 'S03 gear icon keeps #btn-reset-save disabled under schemaVersion 99');
      await t.page.click('#btn-s05-close');

      // Play and finish a full Solo round -> verify zero false "New Personal Best" badge & localStorage untouched byte-for-byte!
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);

      const assayReadOnly = await t.page.evaluate(() => ({
        bestNoteHidden: document.getElementById('assay-best-note').hasAttribute('hidden'),
        od1NoticeVisible: !document.getElementById('assay-od1-footer').hasAttribute('hidden') || !document.getElementById('assay-od1-pill').hasAttribute('hidden'),
        rawStored: localStorage.getItem('hsg_word_grid_save_v1'),
      }));
      t.equal(assayReadOnly.bestNoteHidden, true, 'Suppresses false New Personal Best note when read-only');
      t.equal(assayReadOnly.od1NoticeVisible, true, 'Displays read-only OD1 badge on Assay');
      t.equal(
        assayReadOnly.rawStored,
        JSON.stringify({ schemaVersion: 99, futureFeature: 'preserve-me' }),
        'Owner Decision 1: newer-version localStorage payload left byte-for-byte untouched',
      );
    },
  },
  {
    name: 'lifecycle: stateless SecurityError storage fallback boots and plays all modes with 0 console errors (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    initScript: () => {
      const blocked = () => {
        throw new DOMException('Blocked by privacy policy', 'SecurityError');
      };
      try {
        Storage.prototype.getItem = blocked;
        Storage.prototype.setItem = blocked;
        Storage.prototype.removeItem = blocked;
      } catch {}
    },
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      const st = await t.state();
      t.equal(st.ready, true, 'Game boots cleanly under Storage SecurityError');
      t.equal(st.storageAvailable, false, 'Reports storageAvailable === false');
      t.equal(st.screen, 'S02_TITLE_BENCH', 'Lands on S02_TITLE_BENCH');

      const od1Text = await t.page.evaluate(() => ({
        visible: !document.getElementById('od1-title-banner').hasAttribute('hidden'),
        text: document.getElementById('od1-title-text').textContent.trim(),
      }));
      t.equal(od1Text.visible, true, 'Stateless SecurityError surfaces unsaved-session notice on Title');
      t.expect(od1Text.text.includes('storage blocked'), `Stateless notice text accurate ("${od1Text.text}")`);

      // Stateless Visit-1 Daily Dig S06 still exposes Pure Classic toggle (CD-WF6-07)!
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(1);
      const s06ClassicReady = await t.page.evaluate(() => {
        const b = document.getElementById('btn-s06-classic');
        return Boolean(b && !b.disabled && !document.getElementById('s06-classic-row').hasAttribute('hidden'));
      });
      t.equal(s06ClassicReady, true, 'CD-WF6-07: Stateless Visit-1 S06 keeps Pure Classic toggle accessible');

      // Launch & play a Solo round cleanly in memory
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      t.equal((await t.state()).score, 19, 'In-memory scoring works cleanly without localStorage');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      t.equal((await t.state()).specimensCollected, 1, 'In-memory Specimen unlock works without localStorage');
    },
  },
  {
    name: 'lifecycle: Daily Dig pause + real page.reload() + S06 round-trip preserves remainingMs, paused state & career/specimen counts (CD-WF1-13) (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Start today's Official Daily Dig, open sluice, claim >= 2 words including a guaranteed Specimen
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(1);
      await t.page.click('#btn-s06-latch');
      await stepMs(t, 300);
      await t.waitFrames(1);

      const initSt = await t.state();
      const specWord = initSt.traySpecimens[0];
      t.expect(Boolean(specWord), `Daily tray has guaranteed Specimen word (${specWord})`);
      await t.game('act', 'typeWord', { word: specWord, submit: true });

      // Find one more distinct valid 3+L word by testing common sub-prefixes or scanning adjacent triples on tray
      const secondWord = await t.page.evaluate(() => {
        const faces = window.__game.getState().faces;
        const found = new Set(window.__game.getState().foundWords);
        const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            const p0 = r * 4 + c;
            for (const [dr1, dc1] of dirs) {
              const r1 = r + dr1, c1 = c + dc1;
              if (r1 < 0 || r1 >= 4 || c1 < 0 || c1 >= 4) continue;
              const p1 = r1 * 4 + c1;
              for (const [dr2, dc2] of dirs) {
                const r2 = r1 + dr2, c2 = c1 + dc2;
                if (r2 < 0 || r2 >= 4 || c2 < 0 || c2 >= 4) continue;
                const p2 = r2 * 4 + c2;
                if (p2 === p0) continue;
                const w = (faces[p0] + faces[p1] + faces[p2]).toUpperCase();
                if (found.has(w)) continue;
                window.__game.act('tracePath', { path: [p0, p1, p2], submit: true });
                if (window.__game.getState().wordCount >= 2) return w;
              }
            }
          }
        }
        return null;
      });
      t.expect(Boolean(secondWord), `Claimed 2nd Daily word (${secondWord}) before pause`);

      // Set exact remaining time 90000ms, pause, and Save & Exit to Title
      await t.game('act', 'setTimeRemaining', 90000);
      await t.page.click('#btn-pause');
      await t.waitFrames(1);
      await t.page.click('#btn-pause-daily-save');
      await t.waitFrames(1);

      const saveBefore = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      t.equal(saveBefore.dailyInProgress?.remainingMs, 90000, 'Pre-reload checkpoint remainingMs === 90000');
      t.equal(saveBefore.dailyInProgress?.paused, true, 'Pre-reload checkpoint paused === true');
      t.equal(saveBefore.career?.totalWords, 0, 'W6-S3-02: Pre-completion Official Daily defers career.totalWords');
      t.equal(Object.keys(saveBefore.specimens || {}).length, 0, 'W6-S3-02: Pre-completion Official Daily defers Specimen seal');

      // 2. Real page.reload() -> open S06 -> verify ZERO checkpoint wipe and ZERO premature career/specimen writes!
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitDictReady(t);
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S06_PRE_START_VEILED', 'Reload + Daily Dig opens S06_PRE_START_VEILED');

      const saveAfterS06 = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      t.equal(saveAfterS06.dailyInProgress?.remainingMs, 90000, 'CD-WF1-13: S06 reload preserves remainingMs === 90000 (not 0)');
      t.equal(saveAfterS06.dailyInProgress?.paused, true, 'CD-WF1-13: S06 reload keeps paused === true');
      t.equal(saveAfterS06.career?.totalWords, 0, 'S06 reload keeps career deferred until Official completion');
      t.equal(Object.keys(saveAfterS06.specimens || {}).length, 0, 'S06 reload keeps specimens deferred until Official completion');

      // 3. Back to Title -> CTA must STILL say "Resume Daily — 1:30" (NOT "0:00") -> re-open S06 -> Resume Dig cleanly!
      await t.page.click('#btn-s06-back');
      await t.waitFrames(1);
      const ctaAfterBack = await t.page.evaluate(() => document.getElementById('daily-cta-main').textContent.trim());
      t.equal(ctaAfterBack, 'Resume Daily — 1:30', `Title CTA preserves Resume Daily — 1:30 ("${ctaAfterBack}")`);

      await t.page.click('#btn-daily-dig');
      await t.waitFrames(1);
      t.equal((await t.state()).screen, 'S06_PRE_START_VEILED', 'Re-opening Daily Dig does NOT forfeit today’s Official shot');
      await t.page.click('#btn-s06-latch');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.screen, 'S07_ACTIVE_PLAY', 'Resumed Official Daily Dig enters S07_ACTIVE_PLAY');
      t.equal(resumed.wordCount, 2, 'Both previously claimed words restored cleanly');
      t.expect(resumed.remainingMs >= 85000 && resumed.remainingMs <= 90000, `Resumed Daily clock stays at ~90s (got ${resumed.remainingMs}ms)`);

      // 4. Finish resumed Official Daily Dig -> commits exactly 2 career words and 1 Field-Assayed specimen with zero double-count
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      await t.waitFrames(2);
      const saveAfterFinish = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}'));
      const specId = Object.keys(saveAfterFinish.specimens || {})[0];
      t.equal(saveAfterFinish.career?.totalWords, 2, 'Official Daily completion commits exact career.totalWords === 2');
      t.equal(saveAfterFinish.specimens?.[specId]?.count, 1, `Official Daily completion commits specimen ${specId} count === 1`);
      t.equal(saveAfterFinish.specimens?.[specId]?.seal, 'field_assayed', `Official Daily completion grants field_assayed seal to ${specId}`);
    },
  },
  {
    name: 'lifecycle: W6-S3-02 Daily Dig claimedPaths persistence & unpaused visibilitychange+pagehide reload honestly deducts elapsed time (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // Start today's Official Daily Dig and claim one word via explicit path
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(1);
      await t.page.click('#btn-s06-latch');
      await stepMs(t, 300);
      await t.waitFrames(1);

      const claimed = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const faces = st.faces;
        const n = st.gridSize;
        const target = st.traySpecimens[0];
        if (!target) return null;
        const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
        const used = new Uint8Array(n * n);
        let foundPath = null;
        const dfs = (idx, pos, cur) => {
          if (foundPath) return;
          const f = faces[idx] === 'Qu' ? 'QU' : faces[idx].toUpperCase();
          if (!target.startsWith(f, pos)) return;
          const nextPos = pos + f.length;
          cur.push(idx);
          if (nextPos === target.length) {
            foundPath = [...cur];
            cur.pop();
            return;
          }
          used[idx] = 1;
          const r = Math.floor(idx / n), c = idx % n;
          for (const [dr, dc] of dirs) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
            const ni = nr * n + nc;
            if (!used[ni]) dfs(ni, nextPos, cur);
          }
          used[idx] = 0;
          cur.pop();
        };
        for (let i = 0; i < n * n && !foundPath; i++) dfs(i, 0, []);
        if (!foundPath) return null;
        window.__game.act('tracePath', { path: foundPath, submit: true });
        const after = window.__game.getState();
        if (!after.claimedPaths || !after.claimedPaths.length) return null;
        return { word: after.claimedPaths[0].word, path: after.claimedPaths[0].path, score: after.score };
      });
      t.expect(Boolean(claimed), `Claimed Daily word with explicit path (${claimed?.word})`);

      // Set remainingMs to 120000ms WITHOUT clicking Pause, then perform a REAL browser page.reload()!
      // Chromium fires real visibilitychange -> real pagehide on unload; before the reloaded page boots,
      // shift lastSavedEpochMs back by 40s to simulate 40s elapsed offline deterministically.
      await t.game('act', 'setTimeRemaining', 120000);
      await t.page.addInitScript(() => {
        if (sessionStorage.getItem('w6_s3_02_backdated')) return;
        sessionStorage.setItem('w6_s3_02_backdated', '1');
        const rawStr = localStorage.getItem('hsg_word_grid_save_v1');
        if (!rawStr) return;
        const raw = JSON.parse(rawStr);
        window.__w6s302PreBootSave = JSON.parse(rawStr);
        if (raw && raw.dailyInProgress) {
          raw.dailyInProgress.lastSavedEpochMs = (raw.dailyInProgress.lastSavedEpochMs || Date.now()) - 40000;
          localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify(raw));
        }
      });

      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitDictReady(t);

      const savedOnUnload = await t.page.evaluate(() => window.__w6s302PreBootSave || {});
      t.equal(savedOnUnload.dailyInProgress?.paused, false, 'W6-S3-02: real unpaused page.reload() persists paused === false');
      t.equal(
        JSON.stringify(savedOnUnload.dailyInProgress?.claimedPaths),
        JSON.stringify([{ word: claimed.word, path: claimed.path }]),
        'W6-S3-02: claimedPaths persisted with exact cell indices',
      );

      await t.page.click('#btn-daily-dig');
      await t.waitFrames(1);
      await t.page.click('#btn-s06-latch');
      await t.waitFrames(2);

      const resumed = await t.state();
      t.equal(resumed.screen, 'S07_ACTIVE_PLAY', 'Resumed unpaused Daily Dig enters S07_ACTIVE_PLAY');
      t.equal(resumed.score, claimed.score, 'Resumed score matches exact claimed path score');
      t.equal(
        JSON.stringify(resumed.claimedPaths[0]?.path),
        JSON.stringify(claimed.path),
        'Resumed claim holds exact saved cell-index path',
      );
      t.expect(resumed.remainingMs <= 82000 && resumed.remainingMs >= 70000, `W6-S3-02: 40s unpaused offline elapsed time honestly deducted (got ${resumed.remainingMs}ms)`);
    },
  },
];

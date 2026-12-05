// Stage-2 ?art=0 Accessibility & Input Verification Suite (W5-S3-16).
// Covers permanent pointer-events: auto 1:1 ARIA Grid Overlay (ERR-04, CD-WF6-03),
// 0ms Veil ARIA stripping (CD-WF1-13), zero soft-keyboard traps (CD-WF5-12),
// keyboard A-Z / atomic Qu / Tab path-cycling / [ ] HA-3 rotation / WCAG cursor,
// Tap-Only tremor assist (160ms/220ms), <html data-motion="reduced">,
// High-Contrast Chrome, forced-colors: active, and unclipped chamfer focus rings.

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

// 5x5 board with TWO Qu faces (at 0 and 15) and two valid paths for QUART:
// Path 1: Qu(0) -> A(1) -> R(2) -> T(3) (hits Vein 0 -> 2x)
// Path 2: Qu(15) -> A(16) -> R(17) -> T(18) (hits Vein 18 -> 2x)
// Also contains 'M' at (4) and 'A','R','T' for bare 'm' typing vs Alt+M mute!
const FORCED_5X5_TWO_QU = [
  'Qu', 'A', 'R', 'T', 'M',
  'S',  'E', 'Z', 'O', 'A',
  'P',  'I', 'N', 'E', 'R',
  'Qu', 'A', 'R', 'T', 'T',
  'C',  'L', 'O', 'S', 'E',
];

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

export const tests = [
  {
    name: 'accessibility: permanent pointer-events: auto 1:1 elementFromPoint ARIA Grid, 0ms Veil stripping & zero soft-keyboard traps (?art=0)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Verify zero forbidden soft-keyboard inputs (<input type="text">, <textarea>, [contenteditable]) in gameplay DOM
      //    (only styled range sliders and the modal #wc-input search input inside #sheet-wordcheck are permitted)
      const badInputs = await t.page.evaluate(() => {
        const list = [];
        for (const el of document.querySelectorAll('input, textarea, [contenteditable]')) {
          if (el.tagName === 'INPUT' && el.type === 'range') continue;
          if (el.tagName === 'INPUT' && el.id === 'wc-input' && el.type === 'search' && el.closest('#sheet-wordcheck')) continue;
          if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' && el.getAttribute('contenteditable') === 'false') continue;
          list.push(`${el.tagName}#${el.id || ''}[type=${el.type || ''}]`);
        }
        return list;
      });
      t.equal(badInputs.length, 0, `CD-WF5-12: zero hidden text/contenteditable inputs (found: ${badInputs.join(',')})`);

      // 2. Check 4x4 AND 5x5 Active Play permanent pointer-events: auto 1:1 physical-rect ARIA grid overlay
      for (const gridSize of [4, 5]) {
        const faces = gridSize === 5 ? FORCED_5X5_TWO_QU : FORCED_4X4;
        const veins = gridSize === 5 ? [0, 18] : [0, 10];
        await t.game('act', 'setForcedBoard', { faces, veinIndices: veins, gridSize, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
        await t.waitFrames(2);

        const audit = await t.page.evaluate((n) => {
          const grid = document.querySelector('[role="grid"]');
          const gridCs = getComputedStyle(grid);
          const gridRect = grid.getBoundingClientRect();
          const metrics = window.__game.getLayoutMetrics();
          const cells = Array.from(grid.querySelectorAll('[role="gridcell"]'));
          const issues = [];

          if (gridCs.pointerEvents !== 'auto') issues.push(`grid pointer-events=${gridCs.pointerEvents} !== auto`);
          if (gridCs.touchAction !== 'none') issues.push(`grid touch-action=${gridCs.touchAction} !== none`);
          if (cells.length !== n * n) issues.push(`expected ${n * n} gridcells, got ${cells.length}`);

          let exactHits = 0;
          let maxDelta = 0;
          const jargonRe = /\b(SCOWL|ENABLE|Chebyshev|DAWG|C_common|Mulberry32|localStorage)\b/i;

          for (let i = 0; i < metrics.cellRects.length; i++) {
            const cr = metrics.cellRects[i];
            const px = gridRect.left + cr.cx;
            const py = gridRect.top + cr.cy;
            const hit = document.elementFromPoint(px, py);
            if (!hit || hit.getAttribute('role') !== 'gridcell' || Number(hit.getAttribute('data-vidx')) !== i) {
              issues.push(`elementFromPoint(${px.toFixed(1)},${py.toFixed(1)}) missed gridcell ${i}: got ${hit?.tagName}#${hit?.id || hit?.className}`);
              continue;
            }
            const hCs = getComputedStyle(hit);
            if (hCs.pointerEvents !== 'auto') issues.push(`cell ${i} pointer-events=${hCs.pointerEvents}`);
            if (hCs.clipPath && hCs.clipPath !== 'none') issues.push(`cell ${i} has clip-path=${hCs.clipPath}`);

            const hr = hit.getBoundingClientRect();
            const dX = Math.abs((hr.left - gridRect.left) - cr.x);
            const dY = Math.abs((hr.top - gridRect.top) - cr.y);
            const dW = Math.abs(hr.width - cr.width);
            const dH = Math.abs(hr.height - cr.height);
            maxDelta = Math.max(maxDelta, dX, dY, dW, dH);
            if (dX > 1.5 || dY > 1.5 || dW > 1.5 || dH > 1.5) {
              issues.push(`cell ${i} rect mismatch delta=(${dX.toFixed(1)},${dY.toFixed(1)},${dW.toFixed(1)},${dH.toFixed(1)})`);
            }

            const label = hit.getAttribute('aria-label') || '';
            if (!label.includes(`row ${cr.vr + 1} col ${cr.vc + 1}`)) {
              issues.push(`cell ${i} aria-label missing row/col: "${label}"`);
            }
            if (jargonRe.test(label)) {
              issues.push(`cell ${i} aria-label contains banned jargon: "${label}"`);
            }
            exactHits++;
          }

          return {
            exactHits,
            total: n * n,
            maxDelta: +maxDelta.toFixed(2),
            veinLabel: cells[0]?.getAttribute('aria-label') || '',
            issues,
          };
        }, gridSize);

        t.equal(audit.exactHits, gridSize * gridSize, `[${gridSize}x${gridSize}] ${audit.exactHits}/${audit.total} elementFromPoint gridcell hits`);
        t.expect(audit.veinLabel.includes('2x Quartz Vein'), `[${gridSize}x${gridSize}] Vein cube aria-label includes 2x Quartz Vein ("${audit.veinLabel}")`);
        for (const err of audit.issues) t.fail(`[${gridSize}x${gridSize}] ${err}`);
      }

      // 3. 0ms synchronous Veil ARIA stripping on Pause (CD-WF1-13)
      await t.game('act', 'pause');
      const veiledAria = await t.page.evaluate(() => {
        const grid = document.querySelector('[role="grid"]');
        const cells = document.querySelectorAll('#aria-grid-mount [role="gridcell"]');
        const mountHtml = document.getElementById('aria-grid-mount').innerHTML;
        return {
          ariaHidden: grid?.getAttribute('aria-hidden'),
          dataVeiled: grid?.getAttribute('data-veiled'),
          cellCount: cells.length,
          leaksLetter: /row \d col \d|2x Quartz Vein/i.test(mountHtml),
        };
      });
      t.equal(veiledAria.ariaHidden, 'true', '0ms Pause Veil sets aria-hidden="true" on ARIA grid');
      t.equal(veiledAria.dataVeiled, 'true', '0ms Pause Veil sets data-veiled="true"');
      t.equal(veiledAria.cellCount, 0, '0ms Pause Veil strips all gridcell children synchronously');
      t.equal(veiledAria.leaksLetter, false, '0ms Pause Veil leaks zero cube letters in DOM/ARIA');

      // Also verify S06 Pre-Start Veiled strips all gridcells
      await t.game('act', 'startDaily', { dateStr: '2026-12-02', ruleset: 'quartz' });
      const s06Cells = await t.page.evaluate(() => document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length);
      t.equal(s06Cells, 0, 'S06_PRE_START_VEILED renders 0 ARIA gridcells before opening sluice');
    },
  },
  {
    name: 'accessibility: keyboard A-Z, atomic Qu/Q-U, Tab path-cycling, [ / ] HA-3 rotation, Alt+M vs M, WCAG cursor & zero Tab trap (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5_TWO_QU,
        veinIndices: [0, 18],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // 1. Atomic Qu + zero-timeout U-absorption + Tab path-cycling across TWO Qu paths for QUART!
      await t.page.keyboard.press('q');
      t.equal((await t.state()).activeWord, 'QU', 'Pressing Q matches Qu face');
      t.equal((await t.state()).activeChain.length, 1, 'Qu occupies 1 cube');

      await t.page.keyboard.press('u'); // swallowed silently!
      t.equal((await t.state()).activeWord, 'QU', 'Immediate U after Q is absorbed cleanly');
      t.equal((await t.state()).activeChain.length, 1, 'Absorbed U adds 0 extra cubes');

      await t.page.keyboard.press('a');
      await t.page.keyboard.press('r');
      await t.page.keyboard.press('t');
      const quartState1 = await t.state();
      t.equal(quartState1.activeWord, 'QUART', 'Typing Q-U-A-R-T builds QUART');
      const path1 = JSON.stringify(quartState1.activeChain);

      const tabChipVisible = await t.page.evaluate(() => !document.getElementById('trace-tab-badge').hasAttribute('hidden'));
      t.equal(tabChipVisible, true, 'Multi-path typed word surfaces Tab ↻ chip in Trace Preview');

      // Press Tab while buffer non-empty -> cycles to second QUART path!
      await t.page.keyboard.press('Tab');
      const quartState2 = await t.state();
      const path2 = JSON.stringify(quartState2.activeChain);
      t.expect(path2 !== path1, `Tab cycles to alternate valid QUART path (${path1} -> ${path2})`);

      // Press ] to rotate CW 90° -> preserves typed chain in logical indices (HA-3)!
      await t.page.keyboard.press(']');
      await stepMs(t, 200);
      const afterBracketRot = await t.state();
      t.equal(afterBracketRot.rotation, 1, '] key rotates tray CW 90°');
      t.equal(JSON.stringify(afterBracketRot.activeChain), path2, 'HA-3: [ / ] rotation preserves keyboard-typed chain');

      // Press [ to rotate CCW back to 0
      await t.page.keyboard.press('[');
      await stepMs(t, 200);
      t.equal((await t.state()).rotation, 0, '[ key rotates tray CCW back to 0');

      // Enter claims typed word QUART (5L base=4 * 2x Vein = 8 pts)
      await t.page.keyboard.press('Enter');
      const afterEnter = await t.state();
      t.expect(afterEnter.foundWords.includes('QUART'), 'Enter submits keyboard-typed word QUART');
      t.equal(afterEnter.score, 8, 'QUART scores 4 * 2x = 8 pts');

      // 2. Atomic Qu Backspace peel: type Q -> Backspace peels Qu as 1 cube -> empty
      await t.page.keyboard.press('q');
      t.equal((await t.state()).activeWord, 'QU', 'Q typed');
      await t.page.keyboard.press('Backspace');
      t.equal((await t.state()).activeChain.length, 0, 'Backspace peels Qu atomically as 1 cube');

      // 3. Bare 'm' types letter M (NEVER mutes!), while Alt+M toggles mute (CD-WF4-10, CD-WF1-12)
      const muted0 = (await t.state()).muted;
      await t.page.keyboard.press('m');
      t.equal((await t.state()).muted, muted0, 'Bare M never toggles mute');
      t.equal((await t.state()).activeWord, 'M', 'Bare M types letter M on board');
      await t.page.keyboard.press('Escape'); // clears non-empty chain WITHOUT pausing!
      t.equal((await t.state()).screen, 'S07_ACTIVE_PLAY', 'Escape clears active chain without pausing');
      t.equal((await t.state()).activeChain.length, 0, 'Escape cleared chain');

      await t.page.keyboard.press('Alt+m');
      t.equal((await t.state()).muted, !muted0, 'Alt+M toggles master mute');
      await t.page.keyboard.press('Alt+m'); // restore

      // 4. Zero WCAG keyboard trap: when chain is empty, Tab moves focus OUT of grid
      await t.page.evaluate(() => document.querySelector('[role="gridcell"][tabindex="0"]')?.focus());
      await t.page.keyboard.press('Tab');
      const focusAfterTab = await t.page.evaluate(() => ({
        inGrid: Boolean(document.activeElement?.closest('[role="grid"]')),
        tag: document.activeElement?.tagName,
        id: document.activeElement?.id,
      }));
      t.equal(focusAfterTab.inGrid, false, `Tab exits grid cleanly when chain is empty (focus moved to ${focusAfterTab.tag}#${focusAfterTab.id})`);

      // 5. WCAG Roving Grid Cursor: Arrows + Space selects cubes & paints visible Canvas #FFFFFF/#2B2A27 focus ring (W2-S5-03 / CD-WF5-06)
      await t.page.evaluate(() => document.querySelector('[role="gridcell"][data-vidx="0"]')?.focus());
      await t.waitFrames(1);
      const sampleFocusRing = async (vIdx) => t.page.evaluate((idx) => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const r = m.cellRects[idx];
        const px = (x, y) => {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round(x * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round(y * dpr)));
          if (ctx) return Array.from(ctx.getImageData(sx, sy, 1, 1).data);
          const buf = new Uint8Array(4);
          gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          return Array.from(buf);
        };
        return { outer: px(r.x - 1, r.cy), inner: px(r.x + 1, r.cy) };
      }, vIdx);

      const beforeMoveRing = await sampleFocusRing(1);
      t.expect(beforeMoveRing.outer[0] < 100, `Cell 1 outer border dark cedar before cursor arrives (got rgb(${beforeMoveRing.outer.slice(0, 3)}))`);

      await t.page.keyboard.press('Space'); // selects Qu (0) -> 2 letters
      await t.page.keyboard.press('ArrowRight');
      await t.waitFrames(1);
      const afterMoveRing = await sampleFocusRing(1);
      t.expect(
        afterMoveRing.outer[0] >= 240 && afterMoveRing.outer[1] >= 240 && afterMoveRing.outer[2] >= 240,
        `CD-WF5-06/RC-02: ArrowRight paints #FFFFFF outer focus ring on #sluice-canvas cell 1 (got rgb(${afterMoveRing.outer.slice(0, 3)}))`,
      );
      t.expect(
        afterMoveRing.inner[0] <= 65 && afterMoveRing.inner[1] <= 65 && afterMoveRing.inner[2] <= 65,
        `RC-02: ArrowRight paints #2B2A27 inner focus ring on cell 1 (got rgb(${afterMoveRing.inner.slice(0, 3)}))`,
      );
      await t.shot('a11y-keyboard-grid-focus-ring');
      await t.page.keyboard.press('Space'); // selects A (1) -> 3 letters
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('Space'); // selects R (2) -> 4 letters (QUAR -> valid or not, let's add T or use PINE)
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('Space'); // selects T (3) -> QUART (already claimed, let's check cursor worked!)
      t.equal((await t.state()).activeWord, 'QUART', 'WCAG Arrow + Space cursor built QUART chain');
      await t.page.keyboard.press('Escape');
      // Build PINE on row 2 (vIdx 10, 11, 12, 13): Home/Ctrl+Home then arrows
      await t.page.keyboard.press('Control+Home');
      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('ArrowDown'); // (r2, c0) = P (10)
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('ArrowRight'); // I (11)
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('ArrowRight'); // N (12)
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('ArrowRight'); // E (13)
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('Space'); // Space on head with 4 >= minLen claims PINE!
      t.expect((await t.state()).foundWords.includes('PINE'), 'WCAG roving grid cursor Arrows + Space claimed PINE');

      // Tab out of grid (empty chain) clears visible canvas focus ring
      const ringBeforeExit = await sampleFocusRing(13);
      t.expect(
        ringBeforeExit.outer[0] >= 240 && ringBeforeExit.inner[0] <= 65,
        `Cell 13 holds active #FFFFFF/#2B2A27 focus ring before Tab exit (outer=rgb(${ringBeforeExit.outer.slice(0, 3)}), inner=rgb(${ringBeforeExit.inner.slice(0, 3)}))`,
      );
      await t.page.keyboard.press('Tab');
      await t.waitFrames(1);
      const ringAfterExit = await sampleFocusRing(13);
      // Clearing removes both #FFFFFF outer stripe (dropping to dark cedar <100 on 2.5D or shaded 3D side wall ~123) and #2B2A27 inner stripe (restoring bright quartz >=180)
      t.expect(
        ringAfterExit.outer[0] < 180 && ringAfterExit.inner[0] >= 180,
        `Canvas focus ring clears on Tab grid exit (outer=rgb(${ringAfterExit.outer.slice(0, 3)}), inner=rgb(${ringAfterExit.inner.slice(0, 3)}))`,
      );
    },
  },
  {
    name: 'accessibility: Tap-Only tremor assist (no drag extension, 160ms bounce dedup, 220ms head-claim settle & Trace Preview claim) (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      await t.game('act', 'setTapOnly', true);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);
      t.equal((await t.state()).tapOnly, true, 'Tap-Only assist enabled');

      // 1. Continuous drag across adjacent cells MUST NOT extend chain when Tap-Only is ON (WF-5 §5A.3)
      const p8 = await getCellPagePoint(t, 8);  // P
      const p9 = await getCellPagePoint(t, 9);  // I
      const p10 = await getCellPagePoint(t, 10); // N
      await t.page.mouse.move(p8.x, p8.y);
      await t.page.mouse.down();
      await t.page.mouse.move(p9.x, p9.y, { steps: 5 });
      await t.page.mouse.move(p10.x, p10.y, { steps: 5 });
      // While mouse is held down after moving, drag must NOT have started!
      t.expect((await t.state()).inputState !== 'DRAG_TRACE_ACTIVE', 'Tap-Only disables pointermove drag extension');
      await t.page.mouse.up();
      // Clear any single-tap selection from release
      await t.page.keyboard.press('Escape');

      // 2. Tap-Only 160ms same-cell tremor bounce dedup & 220ms head-claim settle
      // Dispatch two pointer taps on cell 8 (P) within 80ms (< 160ms) -> second tap debounced (does NOT clear chain!)
      await t.page.evaluate(({ x, y }) => {
        const grid = document.querySelector('[role="grid"]');
        grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 10, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
        grid.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 10, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
      }, p8);
      t.equal(JSON.stringify((await t.state()).activeChain), JSON.stringify([8]), 'First tap selects P (8)');

      await stepMs(t, 80); // < 160ms bounce window
      await t.page.evaluate(({ x, y }) => {
        const grid = document.querySelector('[role="grid"]');
        grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 11, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
        grid.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 11, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
      }, p8);
      t.equal(JSON.stringify((await t.state()).activeChain), JSON.stringify([8]), 'ERR-04: 80ms same-cell tremor bounce (< 160ms) debounced without clearing');

      // Complete PINE via discrete taps spaced >= 180ms
      const p11 = await getCellPagePoint(t, 11);
      for (const pt of [p9, p10, p11]) {
        await stepMs(t, 180);
        await t.page.evaluate(({ x, y }) => {
          const grid = document.querySelector('[role="grid"]');
          grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 12, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
          grid.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 12, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
        }, pt);
      }
      t.equal((await t.state()).activeWord, 'PINE', 'Discrete taps built PINE');

      // Tapping head cube at +170ms (> 160ms bounce, < 220ms head settle) MUST NOT prematurely claim!
      await stepMs(t, 170);
      await t.page.evaluate(({ x, y }) => {
        const grid = document.querySelector('[role="grid"]');
        grid.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 13, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
        grid.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 13, pointerType: 'touch', clientX: x, clientY: y, button: 0 }));
      }, p11);
      t.equal((await t.state()).wordCount, 0, 'ERR-04: Tap-Only head tap < 220ms settle waits cleanly');

      // Primary Claim via >= 44px Trace Preview pill claims immediately (0ms settle)!
      await t.page.click('#btn-trace-preview');
      t.expect((await t.state()).foundWords.includes('PINE'), 'ERR-04: Trace Preview claims Tap-Only chain immediately');
    },
  },
  {
    name: 'accessibility: <html data-motion="reduced">, High-Contrast Chrome, forced-colors & unclipped focus rings (CD-WF5-06/11) (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. Unclipped chamfer focus rings on Title, S03, S05, and Active Play (CD-WF5-06)
      const checkFocusRing = async (selector, label) => {
        const res = await t.page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (!el) return { found: false };
          el.focus();
          const cs = getComputedStyle(el);
          const surf = el.querySelector('.btn__surface');
          const surfCs = surf ? getComputedStyle(surf) : null;
          return {
            found: true,
            focused: document.activeElement === el,
            hostClipPath: cs.clipPath,
            surfClipPath: surfCs ? surfCs.clipPath : null,
            outlineStyle: cs.outlineStyle,
            outlineWidth: parseFloat(cs.outlineWidth) || 0,
          };
        }, selector);
        t.equal(res.found && res.focused, true, `[${label}] element focusable (${selector})`);
        t.equal(res.hostClipPath, 'none', `[${label}] CD-WF5-06: interactive host has clip-path: none`);
        if (res.surfClipPath !== null) {
          t.expect(res.surfClipPath.includes('polygon'), `[${label}] inner .btn__surface carries 6px chamfer clip-path`);
        }
      };

      // Use keyboard Tab so :focus-visible activates naturally
      await t.page.keyboard.press('Tab');
      const visibleRing = await t.page.evaluate(() => {
        const el = document.activeElement;
        const cs = el ? getComputedStyle(el) : null;
        return {
          id: el?.id || '',
          clipPath: cs?.clipPath,
          outlineStyle: cs?.outlineStyle,
          outlineWidth: parseFloat(cs?.outlineWidth || '0'),
        };
      });
      t.equal(visibleRing.clipPath, 'none', `Focused #${visibleRing.id} has clip-path: none`);
      t.expect(visibleRing.outlineStyle === 'solid' && visibleRing.outlineWidth >= 2, `Visible unclipped focus ring on #${visibleRing.id} (${visibleRing.outlineWidth}px ${visibleRing.outlineStyle})`);

      await checkFocusRing('#btn-quick-dig', 'Title Quick Dig');
      await checkFocusRing('#btn-daily-dig', 'Title Daily Dig');
      await checkFocusRing('#btn-nav-specimens', 'Title Specimens footer');

      // 2. <html data-motion="reduced"> single-source switch + instant 0ms rotation & Rival settle
      await t.game('act', 'setMotion', 'reduced');
      await t.waitFrames(1);
      const redCheck = await t.page.evaluate(() => ({
        attr: document.documentElement.getAttribute('data-motion'),
        btnDur: getComputedStyle(document.querySelector('#btn-quick-dig .btn__surface')).transitionDuration,
      }));
      t.equal(redCheck.attr, 'reduced', 'Sets single-source <html data-motion="reduced">');
      t.equal(redCheck.btnDur, '0s', 'Reduced motion collapses CSS transitions to 0s');

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'boone',
        durationSec: 180,
      });
      await t.game('act', 'rotate', 1);
      t.equal((await t.state()).idle, true, 'Reduced motion snaps 90° rotation instantaneously (isIdle === true at 0ms)');

      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
      await t.game('act', 'finishRound', { immediateAssay: true });
      t.equal((await t.state()).idle, true, 'Reduced motion settles AI Rival showdown & Specimen card immediately (0ms)');

      // 3. High-Contrast Chrome (<html data-contrast="high">) + WCAG contrast audit
      await t.game('act', 'setContrast', 'high');
      await t.waitFrames(2);
      const hc = await t.page.evaluate(() => ({
        attr: document.documentElement.getAttribute('data-contrast'),
        bg: getComputedStyle(document.body).backgroundColor,
      }));
      t.equal(hc.attr, 'high', 'Sets <html data-contrast="high">');
      t.equal(hc.bg, 'rgb(20, 33, 23)', 'High-Contrast darkens surface to #142117');
      await t.contrastReport({ fail: true, fallbackBg: [20, 33, 23] });
      await t.shot('a11y-high-contrast-assay');

      // 4. Windows High Contrast (@media (forced-colors: active))
      await t.page.emulateMedia({ forcedColors: 'active' });
      await t.waitFrames(2);
      const fc = await t.page.evaluate(() => {
        const btn = document.getElementById('btn-assay-replay');
        const cs = getComputedStyle(btn);
        const surf = btn.querySelector('.btn__surface');
        return {
          forcedColorsMatches: window.matchMedia('(forced-colors: active)').matches,
          btnBorderW: parseFloat(cs.borderTopWidth) || 0,
          surfClip: surf ? getComputedStyle(surf).clipPath : 'none',
        };
      });
      t.equal(fc.forcedColorsMatches, true, 'Chromium emulated forced-colors: active');
      t.expect(fc.btnBorderW >= 2, `forced-colors applies 2px ButtonBorder on .btn (got ${fc.btnBorderW}px)`);
      t.equal(fc.surfClip, 'none', 'forced-colors flattens .btn__surface clip-path cleanly');
      await t.page.emulateMedia({ forcedColors: 'none' });
    },
  },
];

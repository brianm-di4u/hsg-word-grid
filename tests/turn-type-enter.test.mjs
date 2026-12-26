// W3-B09 (W6-P-N03 / qs6p-turn-type-enter):
// Browser Verification Suite across Desktop & Mobile and BOTH renderers (canvas25d & webgl3d):
//   1. Real focus on #btn-rotate-cw -> Enter/Space activates turn once while keeping Rotate focused (ring === -1).
//   2. Typing QUARTZ transfers focus + visible ring + spoken cell onto the grid; Enter submits once (+19) with no extra turn or mute.
//   3. Typing PINE from focused Rotate CW + Tab / Shift+Tab cycling updates route, activeElement, visible ring, and spoken cell;
//      Enter submits exact cycled route once without an extra turn.
//   4. Real focus on #btn-mute -> Enter/Space toggles mute with no typing; typing QUARTZ transfers focus and submits (+19) without muting;
//      deliberately focusing Mute after typing respects native Enter activation (no global Enter capture).
//   5. Same-cell pointer click (supFoc/clrFoc, no focusin) followed by typing re-aligns visible ring to activeElement.
//   6. Behind Lookup (#sheet-wordcheck), #wc-input text entry and #btn-s13-close never cross to the board, and closing returns to Relaxed play.

const FIXTURE = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

function logicalToVisual(logicalIdx, n, rot) {
  const r = Math.floor(logicalIdx / n);
  const c = logicalIdx % n;
  let vr = r;
  let vc = c;
  const k = ((rot % 4) + 4) % 4;
  if (k === 1) { vr = c; vc = n - 1 - r; }
  else if (k === 2) { vr = n - 1 - r; vc = n - 1 - c; }
  else if (k === 3) { vr = n - 1 - c; vc = r; }
  return vr * n + vc;
}

async function waitDict(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 15000 });
}

async function snapshot(t, label) {
  const s = await t.page.evaluate(() => {
    const st = window.__game.getState();
    const rs = window.__game.getRenderStats();
    const a = document.activeElement;
    const isCell = a?.getAttribute?.('role') === 'gridcell';
    return {
      activeId: a?.id || '',
      activeTag: a?.tagName || '',
      isGridCell: Boolean(isCell),
      activeVIdx: isCell ? Number(a.getAttribute('data-vidx')) : -1,
      activeLogical: isCell ? Number(a.getAttribute('data-logical-index')) : -1,
      activeAriaLabel: a?.getAttribute?.('aria-label') || '',
      focusVisible: Boolean(a?.matches?.(':focus-visible')),
      screen: st.screen,
      renderer: st.renderer,
      rotation: st.rotation,
      muted: st.muted,
      score: st.score,
      wordCount: st.wordCount,
      activeWord: st.activeWord,
      activeChain: st.activeChain,
      claimedPaths: st.claimedPaths,
      focusedVisualIndex: st.focusedVisualIndex,
      focusRingVisualIndex: rs.focusRingVisualIndex,
    };
  });
  t.log(label, JSON.stringify({
    active: s.isGridCell ? `cell[v=${s.activeVIdx},l=${s.activeLogical}]` : `#${s.activeId || s.activeTag}`,
    ring: s.focusRingVisualIndex,
    route: s.activeChain,
    turn: s.rotation,
    muted: s.muted,
    score: s.score,
    words: s.wordCount,
    spoken: s.activeAriaLabel,
  }));
  return s;
}

export const tests = ['25d', 'high'].map((quality) => ({
  name: `W6-P-N03 (qs6p-turn-type-enter): focused Rotate/Mute -> type QUARTZ/PINE -> Enter, ring/spoken alignment & Lookup guard (${quality})`,
  viewports: ['desktop', 'mobile'],
  url: `index.html?quality=${quality}&art=0`,
  async run(t) {
    await waitDict(t);
    if (t.viewport === 'mobile') {
      await t.page.setViewportSize({ width: 360, height: 640 });
      await t.waitFrames(2);
    }
    await t.game('act', 'freezeFx', true);

    const expectedEngine = quality === '25d' ? 'canvas25d' : 'webgl3d';
    const flushFrame = () => (quality === '25d' ? t.waitFrames(2) : t.waitFrames(1));
    const mount = async (mode = 'solo', seed = 42) => {
      await t.game('act', 'setForcedBoard', {
        mode, gridSize: 4, durationSec: 180, ruleset: 'quartz',
        faces: FIXTURE, veinIndices: [1, 10], seed,
      });
      await flushFrame();
      await t.game('step', 50);
    };

    // 1. Focus Rotate CW -> Enter turns once, focus stays on Rotate CW, grid ring stays -1
    await mount('solo', 42);
    await t.page.focus('#btn-rotate-cw');
    await t.page.keyboard.press('Enter');
    await t.game('step', 220);
    await flushFrame();
    const afterTurn1 = await snapshot(t, `${quality}/${t.viewport}/after-rot-enter`);
    t.equal(afterTurn1.renderer, expectedEngine, `${quality}/${t.viewport}: running expected renderer`);
    t.equal(afterTurn1.rotation, 1, `${quality}/${t.viewport}: Enter on Rotate CW advances turn 0 -> 1`);
    t.equal(afterTurn1.activeId, 'btn-rotate-cw', `${quality}/${t.viewport}: Rotate CW stays focused through turn`);
    t.equal(afterTurn1.focusRingVisualIndex, -1, `${quality}/${t.viewport}: no grid ring while Rotate CW holds focus`);

    // 2. Type QUARTZ -> focus + ring + spoken cell move to Z (logical 6 -> visual 10 at quarter 1)
    await t.page.keyboard.type('quartz');
    await t.waitFrames(2);
    const beforeEnterQ = await snapshot(t, `${quality}/${t.viewport}/quartz-before-enter`);
    const zV1 = logicalToVisual(6, 4, 1);
    t.equal(beforeEnterQ.isGridCell, true, `${quality}/${t.viewport}: typing transfers focus from Rotate CW to grid cell`);
    t.equal(beforeEnterQ.activeVIdx, zV1, `${quality}/${t.viewport}: activeElement on Z visual cell ${zV1}`);
    t.equal(beforeEnterQ.focusRingVisualIndex, zV1, `${quality}/${t.viewport}: visible ring matches Z visual cell ${zV1}`);
    t.equal(beforeEnterQ.activeAriaLabel, 'Z, selected step 5 of 5, row 3 col 3', `${quality}/${t.viewport}: spoken cell matches Z`);
    t.equal(beforeEnterQ.activeChain, [0, 1, 2, 3, 6], `${quality}/${t.viewport}: QUARTZ route exact`);
    t.equal(beforeEnterQ.rotation, 1, `${quality}/${t.viewport}: turn count still 1 before Enter`);
    await t.shot(`w3-b09-quartz-typed-${quality}-${t.viewport}`, { wait: false });

    // Enter submits QUARTZ once (+19) without extra turn or mute
    await t.page.keyboard.press('Enter');
    await flushFrame();
    const afterEnterQ = await snapshot(t, `${quality}/${t.viewport}/quartz-after-enter`);
    t.equal(afterEnterQ.score, 19, `${quality}/${t.viewport}: QUARTZ earns exact 19`);
    t.equal(afterEnterQ.wordCount, 1, `${quality}/${t.viewport}: QUARTZ submits once`);
    t.equal(afterEnterQ.rotation, 1, `${quality}/${t.viewport}: Enter does not trigger extra turn`);
    t.equal(afterEnterQ.muted, false, `${quality}/${t.viewport}: Enter does not toggle mute`);
    t.equal(afterEnterQ.activeChain.length, 0, `${quality}/${t.viewport}: chain clears after claim`);

    // 3. Repeat with Rotate CW + Space -> PINE + Tab / Shift+Tab cycling -> Enter
    await t.page.focus('#btn-rotate-cw');
    await t.page.keyboard.press('Space');
    await t.game('step', 220);
    await flushFrame();
    const afterTurn2 = await snapshot(t, `${quality}/${t.viewport}/after-rot-space`);
    t.equal(afterTurn2.rotation, 2, `${quality}/${t.viewport}: Space on Rotate CW advances turn 1 -> 2`);
    t.equal(afterTurn2.activeId, 'btn-rotate-cw', `${quality}/${t.viewport}: Rotate CW stays focused after Space turn`);

    await t.page.keyboard.type('pine');
    await flushFrame();
    const pine1 = await snapshot(t, `${quality}/${t.viewport}/pine-route-1`);
    const e1V = logicalToVisual(pine1.activeChain[pine1.activeChain.length - 1], 4, 2);
    t.equal(pine1.activeVIdx, e1V, `${quality}/${t.viewport}: PINE route 1 focuses endpoint E`);
    t.equal(pine1.focusRingVisualIndex, e1V, `${quality}/${t.viewport}: PINE route 1 ring aligns`);

    await t.page.keyboard.press('Tab');
    await flushFrame();
    const pine2 = await snapshot(t, `${quality}/${t.viewport}/pine-route-2`);
    const e2V = logicalToVisual(pine2.activeChain[pine2.activeChain.length - 1], 4, 2);
    t.expect(String(pine2.activeChain) !== String(pine1.activeChain), `${quality}/${t.viewport}: Tab cycles PINE to alternate route`);
    t.equal(pine2.activeVIdx, e2V, `${quality}/${t.viewport}: Tab moves grid focus to alternate E`);
    t.equal(pine2.focusRingVisualIndex, e2V, `${quality}/${t.viewport}: Tab moves visible ring to alternate E`);
    t.equal(
      pine2.activeAriaLabel,
      `E, selected step 4 of 4, row ${Math.floor(e2V / 4) + 1} col ${(e2V % 4) + 1}`,
      `${quality}/${t.viewport}: spoken cell matches alternate E`,
    );

    await t.page.keyboard.press('Shift+Tab');
    await flushFrame();
    const pineBack = await snapshot(t, `${quality}/${t.viewport}/pine-route-back`);
    t.equal(pineBack.activeChain, pine1.activeChain, `${quality}/${t.viewport}: Shift+Tab reverses PINE route`);
    t.equal(pineBack.focusRingVisualIndex, e1V, `${quality}/${t.viewport}: Shift+Tab restores ring`);

    await t.page.keyboard.press('Tab');
    await t.waitFrames(1);
    await t.page.keyboard.press('Enter');
    await flushFrame();
    const afterPine = await snapshot(t, `${quality}/${t.viewport}/pine-after-enter`);
    t.equal(afterPine.score, 28, `${quality}/${t.viewport}: PINE raises score 19 -> 28`);
    t.equal(afterPine.rotation, 2, `${quality}/${t.viewport}: Enter after PINE does not trigger extra turn`);
    t.equal(afterPine.claimedPaths[1]?.path, pine2.activeChain, `${quality}/${t.viewport}: banked route matches cycled PINE path`);

    // 4. Repeat with #btn-mute focused: Enter & Space without typing, typing QUARTZ from Mute, and deliberate Tab-away onto Mute
    await mount('solo', 43);
    await t.page.focus('#btn-mute');
    await t.page.keyboard.press('Enter');
    await t.waitFrames(1);
    const muteEnter = await snapshot(t, `${quality}/${t.viewport}/mute-enter`);
    t.equal(muteEnter.muted, true, `${quality}/${t.viewport}: Enter on focused Mute toggles audio off`);
    t.equal(muteEnter.activeId, 'btn-mute', `${quality}/${t.viewport}: Mute keeps focus on Enter`);
    t.equal(muteEnter.focusRingVisualIndex, -1, `${quality}/${t.viewport}: no grid ring while Mute holds focus`);

    await t.page.keyboard.press('Space');
    await t.waitFrames(1);
    const muteSpace = await snapshot(t, `${quality}/${t.viewport}/mute-space`);
    t.equal(muteSpace.muted, false, `${quality}/${t.viewport}: Space on focused Mute toggles audio back on`);
    t.equal(muteSpace.activeId, 'btn-mute', `${quality}/${t.viewport}: Mute keeps focus on Space`);

    await t.page.keyboard.type('quartz');
    await flushFrame();
    const muteTyped = await snapshot(t, `${quality}/${t.viewport}/mute-typed-quartz`);
    t.equal(muteTyped.activeVIdx, 6, `${quality}/${t.viewport}: typing from Mute moves focus to Z (vIdx 6 at rot 0)`);
    t.equal(muteTyped.focusRingVisualIndex, 6, `${quality}/${t.viewport}: ring aligns on Z`);

    await t.page.keyboard.press('Enter');
    await flushFrame();
    const muteClaimed = await snapshot(t, `${quality}/${t.viewport}/mute-claimed-quartz`);
    t.equal(muteClaimed.score, 19, `${quality}/${t.viewport}: QUARTZ from Mute earns 19`);
    t.equal(muteClaimed.muted, false, `${quality}/${t.viewport}: Enter after typing from Mute does not toggle mute`);

    // Deliberate Tab away from single-route word -> focus Mute -> Enter activates Mute natively (no global Enter capture)
    await t.page.keyboard.type('quart');
    await t.waitFrames(1);
    await t.page.keyboard.press('Tab'); // single-route QUART -> native Tab moves to #btn-pause
    await t.page.focus('#btn-mute');
    await t.waitFrames(1);
    await t.page.keyboard.press('Enter');
    await t.waitFrames(1);
    const tabAwayMute = await snapshot(t, `${quality}/${t.viewport}/tab-away-mute-enter`);
    t.equal(tabAwayMute.muted, true, `${quality}/${t.viewport}: deliberately focused Mute still activates on Enter`);
    t.equal(tabAwayMute.score, 19, `${quality}/${t.viewport}: Enter on Mute does NOT submit buffered QUART`);
    t.equal(tabAwayMute.activeWord, 'QUART', `${quality}/${t.viewport}: buffered QUART preserved`);
    t.equal(tabAwayMute.focusRingVisualIndex, -1, `${quality}/${t.viewport}: grid ring hidden while Mute is focused`);
    await t.game('act', 'setMute', false);

    // 5. Same-cell pointerdown (supFoc/clrFoc) followed by typing re-aligns visible focus ring
    await mount('solo', 44);
    await t.page.click('#aria-grid-mount [role="gridcell"][data-vidx="0"]');
    await t.waitFrames(1);
    await t.page.keyboard.press('Escape');
    await t.waitFrames(1);
    const afterClickEsc = await snapshot(t, `${quality}/${t.viewport}/same-cell-before-type`);
    t.equal(afterClickEsc.activeVIdx, 0, `${quality}/${t.viewport}: cell 0 remains activeElement after click+Escape`);
    t.equal(afterClickEsc.focusRingVisualIndex, -1, `${quality}/${t.viewport}: ring cleared after pointer click`);
    await t.page.keyboard.type('q');
    await flushFrame();
    const afterSameCellType = await snapshot(t, `${quality}/${t.viewport}/same-cell-after-type`);
    t.equal(afterSameCellType.activeVIdx, 0, `${quality}/${t.viewport}: activeElement remains cell 0`);
    t.equal(afterSameCellType.focusRingVisualIndex, 0, `${quality}/${t.viewport}: visible ring re-aligned on cell 0 despite unchanged activeElement`);

    // 6. Repeat behind Lookup (#sheet-wordcheck): no board key crosses sheet; closing restores Relaxed play
    await mount('relaxed', 45);
    await t.page.focus('#btn-rotate-cw');
    await t.page.keyboard.press('Enter');
    await t.game('step', 220);
    await t.game('act', 'openWordCheck', { word: '', returnFocusId: 'btn-rotate-cw' });
    await t.page.waitForFunction(() => !document.getElementById('sheet-wordcheck')?.hidden, null, { timeout: 5000 });
    await t.page.focus('#wc-input');
    await t.page.keyboard.type('quartz');
    await t.page.keyboard.press('Enter');
    await t.waitFrames(1);
    await t.page.focus('#btn-s13-close');
    await t.page.keyboard.type('quartz');
    await t.page.keyboard.press(']');
    await t.page.keyboard.press('[');
    const behindLookup = await snapshot(t, `${quality}/${t.viewport}/behind-lookup`);
    t.equal(behindLookup.screen, 'S13_WORD_CHECK', `${quality}/${t.viewport}: Lookup stays open`);
    t.equal(behindLookup.activeId, 'btn-s13-close', `${quality}/${t.viewport}: focus stays on Lookup close button`);
    t.equal(behindLookup.activeChain.length, 0, `${quality}/${t.viewport}: no board trace behind Lookup`);
    t.equal(behindLookup.rotation, 1, `${quality}/${t.viewport}: no board rotation behind Lookup`);
    t.equal(behindLookup.score, 0, `${quality}/${t.viewport}: no board claim behind Lookup`);

    await t.page.keyboard.press('Enter');
    await t.page.waitForFunction(() => Boolean(document.getElementById('sheet-wordcheck')?.hidden), null, { timeout: 5000 });
    const afterLookupClose = await snapshot(t, `${quality}/${t.viewport}/after-lookup-close`);
    t.equal(afterLookupClose.screen, 'S07_ACTIVE_PLAY', `${quality}/${t.viewport}: closing Lookup returns cleanly to Relaxed active play`);
    t.equal(afterLookupClose.rotation, 1, `${quality}/${t.viewport}: quarter 1 preserved after Lookup close`);
    t.equal(afterLookupClose.activeId, 'btn-rotate-cw', `${quality}/${t.viewport}: initiator focus restored after Lookup close`);
  },
}));

// W3-B04 (W5-S1-17 + W5-S3-08 + W6-S5-14 / flow_cycle_exit, w5s3-single-tab, qs5-first-bank)
// Browser Verification Suite (lean ?quality=25d&art=0):
//   1. Single-route Q & empty input leave Tab/Shift+Tab native, reaching #btn-pause and returning to the exact letter cell
//      without claiming or mutating the chain.
//   2. Multi-route SEA (2x=2pts vs 1x=1pt) & PINE advertise live route count + Escape hint ("Tab 1/2 · Esc" -> "Tab 2/2 · Esc")
//      with 0px badge overlap at 320x568 and 1280x800, cycle reversibly with Tab/Shift+Tab, announce routes politely,
//      submit exact selected cost on Enter, and release Tab immediately on Escape.
//   3. Fresh-profile onboarding across 320x568, 568x320, and 1280x800: zero extra launch gate, method-specific first-bank cues,
//      and single-claim verification across drag-lift, tap-head/preview, and keyboard cursor/typing.

const FIXTURE = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitDict(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}

async function sizeTo(t, w, h) {
  await t.page.setViewportSize({ width: w, height: h });
  await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await t.page.waitForTimeout(50);
}

async function measureTracePill(t) {
  return t.page.evaluate(() => {
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const vein = document.getElementById('trace-vein-badge');
    const tab = document.getElementById('trace-tab-badge');
    const btn = document.getElementById('btn-trace-preview');
    const tR = txt.getBoundingClientRect();
    const vR = vein.hidden ? null : vein.getBoundingClientRect();
    const tbR = tab.hidden ? null : tab.getBoundingClientRect();
    const area = (a, b) => {
      if (!a || !b) return 0;
      const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return Math.round(ox * oy);
    };
    return {
      text: txt.textContent.trim(),
      veinHidden: vein.hidden,
      veinText: vein.textContent.trim(),
      tabHidden: tab.hidden,
      tabText: tab.textContent.trim(),
      ariaLabel: btn.getAttribute('aria-label') || '',
      textClipped: txt.scrollWidth > txt.clientWidth + 1.5,
      veinTabOverlap: area(vR, tbR),
      textVeinOverlap: area(tR, vR),
      textTabOverlap: area(tR, tbR),
      activeId: document.activeElement?.id || '',
      activeLogical: document.activeElement?.dataset?.logicalIndex ?? null,
    };
  });
}

export const tests = [
  {
    name: 'W5-S1-17 (flow_cycle_exit, w5s3-single-tab): single-path Q reaches Pause & returns; SEA/PINE cycle reversibly with live count + Esc release & exact 2x/1x scoring',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitDict(t);
      if (t.viewport === 'mobile') await sizeTo(t, 320, 568);
      await t.game('act', 'freezeFx', true);
      await t.page.evaluate(() => {
        window.__tabLog = [];
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Tab') queueMicrotask(() => window.__tabLog.push({ shift: e.shiftKey, prevented: e.defaultPrevented, activeId: document.activeElement?.id || '' }));
        });
      });

      const mount = async (seed = 42) => {
        await t.game('act', 'setForcedBoard', {
          mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
          faces: FIXTURE, veinIndices: [1, 10], seed,
        });
        await t.waitFrames(2);
        await t.page.evaluate(() => { window.__tabLog = []; });
      };

      // 1. Empty input: Tab leaves grid to #btn-pause and Shift+Tab returns to exact cell
      await mount(42);
      await t.page.keyboard.press('Control+Home');
      t.equal(await t.page.evaluate(() => document.activeElement?.dataset?.logicalIndex), '0', `${t.viewport}: grid cursor at Qu (logical 0)`);
      await t.page.keyboard.press('Tab');
      const emptyTab = await t.page.evaluate(() => ({ log: window.__tabLog.splice(0), activeId: document.activeElement?.id || '' }));
      t.equal(emptyTab.log[0]?.prevented, false, `${t.viewport}: empty Tab is NOT prevented`);
      t.equal(emptyTab.activeId, 'btn-pause', `${t.viewport}: empty Tab visibly reaches #btn-pause`);
      await t.page.keyboard.press('Shift+Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.dataset?.logicalIndex), '0', `${t.viewport}: Shift+Tab returns from #btn-pause to exact Qu cell`);

      // 2. Single-route Q: Tab reaches #btn-pause without claiming or altering Q; Shift+Tab returns to Qu cell
      await t.page.keyboard.type('q');
      await t.waitFrames(1);
      const qPreview = await measureTracePill(t);
      t.equal(qPreview.text, 'QU', `${t.viewport}: typed Q shows QU`);
      t.equal(qPreview.tabHidden, true, `${t.viewport}: single-path Q hides tab chip`);
      await t.page.keyboard.press('Tab');
      const qTab = await t.page.evaluate(() => ({
        log: window.__tabLog.splice(0),
        activeId: document.activeElement?.id || '',
        st: window.__game.getState(),
      }));
      t.equal(qTab.log[0]?.prevented, false, `${t.viewport}: single-route Q Tab is NOT prevented`);
      t.equal(qTab.activeId, 'btn-pause', `${t.viewport}: single-route Q Tab reaches #btn-pause`);
      t.equal(qTab.st.wordCount, 0, `${t.viewport}: Tab on Q does not claim`);
      t.equal(qTab.st.activeWord, 'QU', `${t.viewport}: Tab on Q preserves buffered QU`);
      await t.page.keyboard.press('Shift+Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.dataset?.logicalIndex), '0', `${t.viewport}: Shift+Tab returns from #btn-pause to exact Qu cell`);
      await t.page.keyboard.press('Escape');
      t.equal((await t.state()).activeChain.length, 0, `${t.viewport}: Escape clears QU`);

      // 3. Multi-route SEA: highest multiplier first ([4,5,1] 2x=2pts), reversible Tab/Shift+Tab, live count + Esc badge, 0px overlap, speech, exact Enter scoring
      await t.page.keyboard.type('sea');
      await t.waitFrames(2);
      const sea1 = await measureTracePill(t);
      t.equal((await t.state()).activeChain, [4, 5, 1], `${t.viewport}: SEA starts on 2x route [4,5,1]`);
      t.equal(sea1.veinText, '◇ 2x', `${t.viewport}: SEA route 1 advertises ◇ 2x`);
      t.equal(sea1.tabText, 'Tab 1/2 · Esc', `${t.viewport}: SEA route 1 advertises Tab 1/2 · Esc`);
      t.equal([sea1.textClipped, sea1.veinTabOverlap, sea1.textVeinOverlap, sea1.textTabOverlap], [false, 0, 0, 0], `${t.viewport}: SEA badges fit with 0px overlap (${JSON.stringify(sea1)})`);
      t.expect(/path 1 of 2.*Tab for alternate path.*Escape to clear/i.test(sea1.ariaLabel), `${t.viewport}: SEA ARIA names route count & Escape`);
      await t.shot(t.viewport === 'desktop' ? 'w3-b04-tab-route-sea-desktop' : 'w3-b04-tab-route-sea-320', { wait: false });

      await t.page.keyboard.press('Tab');
      await t.waitFrames(1);
      for (let i = 0; i < 3; i++) await t.game('step', 200);
      const sea2 = await measureTracePill(t);
      const sea2Speech = await t.page.textContent('#sr-live-polite');
      t.equal((await t.state()).activeChain, [15, 11, 14], `${t.viewport}: Tab switches SEA to 1x route [15,11,14]`);
      t.equal(sea2.tabText, 'Tab 2/2 · Esc', `${t.viewport}: SEA route 2 updates to Tab 2/2 · Esc`);
      t.equal(sea2.veinHidden, true, `${t.viewport}: 1x SEA route hides ◇ 2x`);
      t.expect(/Alternate path 2 of 2/i.test(sea2Speech), `${t.viewport}: Tab cycle announces route 2 of 2 (${sea2Speech})`);

      // Reverse with Shift+Tab back to 2x route, then cycle forward to 1x and bank exact 1 pt
      await t.page.keyboard.press('Shift+Tab');
      await t.waitFrames(1);
      t.equal((await t.state()).activeChain, [4, 5, 1], `${t.viewport}: Shift+Tab reverses back to 2x SEA`);
      await t.page.keyboard.press('Tab');
      await t.waitFrames(1);
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      t.equal((await t.state()).score, 1, `${t.viewport}: banking cycled 1x SEA scores exact 1 pt`);

      // Fresh board -> SEA route 1 (2x) -> Enter scores exact 2 pts
      await mount(43);
      await t.page.keyboard.type('sea');
      await t.waitFrames(1);
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      t.equal((await t.state()).score, 2, `${t.viewport}: banking default 2x SEA scores exact 2 pts`);

      // 4. Multi-route PINE -> Tab <-> Shift+Tab -> Escape releases focus navigation immediately without claiming
      await mount(44);
      await t.page.keyboard.type('pine');
      await t.waitFrames(1);
      const pine1 = (await t.state()).activeChain;
      await t.page.keyboard.press('Tab');
      const pine2 = (await t.state()).activeChain;
      t.expect(String(pine1) !== String(pine2), `${t.viewport}: PINE cycles to alternate route`);
      await t.page.keyboard.press('Shift+Tab');
      t.equal((await t.state()).activeChain, pine1, `${t.viewport}: PINE Shift+Tab reverses cleanly`);
      await t.page.keyboard.press('Escape');
      await t.page.evaluate(() => { window.__tabLog = []; });
      await t.page.keyboard.press('Tab');
      const postEsc = await t.page.evaluate(() => ({ log: window.__tabLog.splice(0), activeId: document.activeElement?.id || '', words: window.__game.getState().wordCount }));
      t.equal(postEsc.log[0]?.prevented, false, `${t.viewport}: Tab is free immediately after Escape`);
      t.equal(postEsc.activeId, 'btn-pause', `${t.viewport}: Tab after Escape reaches #btn-pause`);
      t.equal(postEsc.words, 0, `${t.viewport}: Escape clears PINE without claiming`);
    },
  },
  {
    name: 'W6-S5-14 (qs5-first-bank): fresh profile first-bank onboarding across 320x568, 568x320, and 1280x800 via drag, tap-head/preview, and keyboard cursor',
    viewports: ['desktop'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitDict(t);
      await t.game('act', 'freezeFx', true);

      // Fresh profile check: Quick Dig 4x4 launches straight into active play with zero extra launch gate
      for (const [w, h, label] of [[320, 568, '320x568'], [568, 320, '568x320'], [1280, 800, '1280x800']]) {
        await t.game('act', 'returnToTitle');
        await sizeTo(t, w, h);
        await t.page.click('#btn-quick-dig');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
        for (let i = 0; i < 6; i++) await t.game('step', 200);
        const cue = await t.page.evaluate(() => {
          const txt = document.getElementById('trace-text');
          return {
            text: txt.textContent.trim(),
            clippedX: txt.scrollWidth > txt.clientWidth + 1.5,
            clippedY: txt.scrollHeight > txt.clientHeight + 2.5,
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        });
        t.expect(/Drag or type 3\+ letters|Swipe 3\+ letters and lift/i.test(cue.text), `${label}: fresh Quick Dig teaches modality before commitment ("${cue.text}")`);
        t.equal([cue.clippedX, cue.clippedY, cue.overflowX], [false, false, false], `${label}: onboarding cue unclipped with 0px page overflow`);
      }

      // Exercise drag-lift, tap-head/preview, and keyboard Arrows+Space+Backspace+Enter on seeded fixture (each claims once)
      await sizeTo(t, 1280, 800);
      await t.game('act', 'setForcedBoard', {
        mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz',
        faces: FIXTURE, veinIndices: [1, 10], seed: 45,
      });
      await t.waitFrames(2);

      // Method 1: Drag then lift -> PINE [8,9,10,11]
      const cellPt = (idx) => t.page.evaluate((i) => {
        const g = document.querySelector('[role="grid"]').getBoundingClientRect();
        const c = window.__game.getLayoutMetrics().cellRects[i];
        return { x: g.left + c.cx, y: g.top + c.cy };
      }, idx);
      const pts = [];
      for (const idx of [8, 9, 10, 11]) pts.push(await cellPt(idx));
      await t.page.mouse.move(pts[0].x, pts[0].y);
      await t.page.mouse.down();
      for (let i = 1; i < pts.length; i++) await t.page.mouse.move(pts[i].x, pts[i].y, { steps: 4 });
      await t.page.mouse.up();
      await t.waitFrames(2);
      t.equal((await t.state()).wordCount, 1, 'drag-then-lift submits PINE once');

      // Method 2: Tap-Only tap head / preview -> SEA [4,5,1]
      await t.game('act', 'setTapOnly', true);
      for (const vi of [4, 5, 1]) await t.page.click(`#aria-grid-mount [role="gridcell"][data-vidx="${vi}"]`);
      await t.waitFrames(1);
      t.equal(await t.page.textContent('#trace-tab-badge'), 'Bank', 'tap chain teaches Bank finish before commitment');
      await t.page.click('#btn-trace-preview');
      await t.waitFrames(2);
      t.equal((await t.state()).wordCount, 2, 'tap-preview submits SEA once');
      await t.game('act', 'setTapOnly', false);

      // Method 3: Keyboard cursor Arrows + Space + Backspace undo + Space + Enter -> QUART [0,1,2,3]
      await t.page.keyboard.press('Control+Home');
      await t.page.keyboard.press('Space'); // Qu (0)
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('Space'); // A (1)
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('Space'); // R (2)
      await t.page.keyboard.press('Backspace'); // Undo R -> [0,1]
      t.equal((await t.state()).activeChain, [0, 1], 'Backspace undoes single step cleanly');
      await t.page.keyboard.press('Space'); // Re-add R (2)
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('Space'); // T (3)
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      t.equal((await t.state()).wordCount, 3, 'keyboard cursor+Space+undo+Enter submits QUART once');
    },
  },
];

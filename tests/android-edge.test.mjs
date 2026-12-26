// Android: a touch that starts in the system Back-gesture strip at either side edge and moves inward is Back, so a trace
// started on an edge cube or a sloppy tap on Pause / Rotate left the game (REPORT 2026-12-10). On Android no cube or button
// may start inside that strip (html.android --edge-guard), and a stray Back while a round is live is caught once.

const GUARD = 32; // CSS px kept clear at each side edge (Android's strip is 24 dp by default, ~32 dp at high sensitivity)
const SIZES = [[412, 915], [915, 412], [863, 256]]; // phone portrait, phone landscape, the portal's landscape player frame

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
}
async function sizeTo(t, w, h) {
  await t.page.setViewportSize({ width: w, height: h });
  await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await t.page.waitForTimeout(80);
}
const bg = (t, o) => t.game('backGuard', o);
const settle = (t, ms = 150) => t.page.waitForTimeout(ms);

// Every visible control: its distance to both side edges and whether it is inside the viewport.
const controls = (t) => t.page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('button, input, select, [role=button], [role=tab], [role=radio], [role=switch]')) {
    if (el.closest('[hidden]') || !el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const q = el.getBoundingClientRect();
    if (q.width < 1 || q.height < 1) continue;
    out.push({ id: el.id || el.className || el.tagName, w: q.width, l: q.left, r: innerWidth - q.right, t: q.top, b: innerHeight - q.bottom });
  }
  return { list: out, vw: innerWidth, over: document.documentElement.scrollWidth - innerWidth };
});
// The letter cubes: the canvas box and every projected cell rect.
const cubes = (t) => t.page.evaluate(() => {
  // The canvas can be a few px wider than the tray's border box, which clips it (overflow:hidden), so the visible tray
  // surface is the tray-wrap's padding box.
  const g = document.querySelector('[role="grid"]'), tw = document.getElementById('tray-wrap');
  const gr = g.getBoundingClientRect(), tr = tw.getBoundingClientRect();
  const cr = { left: tr.left + tw.clientLeft, right: tr.left + tw.clientLeft + tw.clientWidth };
  let l = 1e9, r = 1e9;
  for (const c of window.__game.getLayoutMetrics().cellRects) { l = Math.min(l, gr.left + c.x); r = Math.min(r, innerWidth - (gr.left + c.x + c.width)); }
  return { cellL: l, cellR: r, canvasL: cr.left, canvasR: innerWidth - cr.right, n: window.__game.getLayoutMetrics().cellRects.length };
});

function expectClear(t, tag, cs, { inView = true } = {}) {
  t.expect(cs.over <= 1, `${tag}: no horizontal overflow (${cs.over}px)`);
  for (const c of cs.list) {
    const need = c.w > cs.vw * 0.6 ? 12 : GUARD; // a wide control may keep a 12px margin
    t.expect(c.l >= need - 0.5 && c.r >= need - 0.5, `${tag}: ${c.id} clears both side strips (left ${c.l.toFixed(1)}, right ${c.r.toFixed(1)}, ≥ ${need})`);
    if (inView) t.expect(c.t >= -0.5 && c.b >= -0.5, `${tag}: ${c.id} inside the viewport (top ${c.t.toFixed(0)}, bottom ${c.b.toFixed(0)})`);
  }
}

export const tests = [
  {
    name: 'android-01 cubes and buttons stay out of the Back-gesture strips',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await bg(t, { android: true });
      for (const [w, h] of SIZES) {
        for (const hand of ['right', 'left']) {
          const tag = `${w}x${h} ${hand}`;
          await t.game('act', 'setHandedness', hand);
          await t.game('act', 'returnToTitle');
          await sizeTo(t, w, h);
          // Title, with its rarely shown chips forced on so their corners are measured too.
          await t.page.evaluate(() => { for (const id of ['title-specimen-peek', 'btn-od1-chip']) document.getElementById(id).hidden = false; });
          expectClear(t, `${tag} title`, await controls(t), { inView: false });
          if (hand === 'right') await t.shot(`android-title-${w}x${h}`);
          await t.page.evaluate(() => { for (const id of ['title-specimen-peek', 'btn-od1-chip']) document.getElementById(id).hidden = true; });
          for (const sheet of ['openSettings', 'openModeDrawer']) {
            await t.game('act', sheet);
            await settle(t, 250);
            expectClear(t, `${tag} ${sheet}`, await controls(t), { inView: false });
            const body = await t.page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('.sheet:not([hidden]) .sheet__body')].map((e) => e.scrollWidth - e.clientWidth)));
            t.expect(body <= 1, `${tag} ${sheet}: the sheet body does not overflow sideways (${body}px)`);
            await t.game('act', 'closeSheet');
          }
          for (const grid of [4, 5]) {
            await t.game('act', 'startSolo', { gridSize: grid, skipVeil: true });
            await t.waitForStable();
            await sizeTo(t, w, h);
            const k = await cubes(t);
            t.expect(k.n === grid * grid, `${tag} ${grid}x${grid}: ${k.n} cells`);
            t.expect(k.cellL >= GUARD - 0.5 && k.cellR >= GUARD - 0.5, `${tag} ${grid}x${grid}: cubes clear the strips (left ${k.cellL.toFixed(1)}, right ${k.cellR.toFixed(1)})`);
            t.expect(k.canvasL >= GUARD - 0.5 && k.canvasR >= GUARD - 0.5, `${tag} ${grid}x${grid}: the visible tray clears the strips (left ${k.canvasL.toFixed(1)}, right ${k.canvasR.toFixed(1)})`);
            expectClear(t, `${tag} ${grid}x${grid} play`, await controls(t));
            if (grid === 5 && hand === 'right') await t.shot(`android-play5-${w}x${h}`);
          }
          await t.game('act', 'pause');
          await settle(t, 200);
          expectClear(t, `${tag} paused`, await controls(t), { inView: false });
          if (hand === 'left' && w === 863) await t.shot('android-paused-863x256-left');
          await t.game('act', 'finishRound', { immediateAssay: true });
          await t.waitForStable();
          await settle(t, 300);
          expectClear(t, `${tag} assay`, await controls(t), { inView: false });
        }
      }
      await t.game('act', 'setHandedness', 'right');
      await bg(t, { android: false });
    },
  },
  {
    name: 'android-02 without Android the layout keeps its 12px margins and nothing is clipped',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      t.expect(!(await bg(t)).android, 'a desktop browser is not Android');
      t.expect(!(await t.page.evaluate(() => document.documentElement.classList.contains('android'))), 'no html.android class');
      for (const [w, h] of SIZES) {
        await t.game('act', 'startSolo', { gridSize: 4, skipVeil: true });
        await t.waitForStable();
        await sizeTo(t, w, h);
        const cs = await controls(t);
        t.expect(cs.over <= 1, `${w}x${h}: no horizontal overflow (${cs.over}px)`);
        for (const c of cs.list) t.expect(c.l >= -0.5 && c.r >= -0.5 && c.t >= -0.5 && c.b >= -0.5, `${w}x${h}: ${c.id} inside the viewport`);
        const rot = cs.list.find((c) => c.id === 'btn-rotate-cw');
        t.expect(rot && Math.abs(rot.r - 12) < 1.5, `${w}x${h}: Rotate keeps its 12px edge margin off Android (right ${rot && rot.r.toFixed(1)})`);
        if (w === 412) {
          const p = cs.list.find((c) => c.id === 'btn-pause');
          t.expect(p && Math.abs(p.l - 12) < 1.5, `412x915: Pause keeps its 12px edge margin off Android (left ${p && p.l.toFixed(1)})`);
        }
        await t.game('act', 'returnToTitle');
      }
    },
  },
  {
    name: 'android-03 one stray Back is caught: the dig pauses, the trace is dropped, a confirm closes first',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      // Put a page before the game so a Back that is not caught has somewhere to go.
      const url = t.page.url();
      await t.page.goto('about:blank');
      await t.page.goto(url, { waitUntil: 'load' });
      await waitDictReady(t);
      await sizeTo(t, 412, 915);
      await t.game('act', 'setForcedBoard', { mode: 'solo', gridSize: 4, durationSec: 180, ruleset: 'quartz', faces: ['Qu', 'A', 'R', 'T', 'S', 'P', 'R', 'Z', 'I', 'N', 'G', 'E', 'V', 'E', 'I', 'N'], veinIndices: [0, 10], seed: 77 });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true });
      await t.waitForStable();
      const tapHud = async () => {
        const p = await t.page.evaluate(() => { const r = document.querySelector('.hud-score-box').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await t.page.mouse.click(p.x, p.y);
        await settle(t);
      };

      await tapHud();
      t.expect(!(await bg(t)).armed && !(await bg(t)).onEntry, 'off Android a press adds no history entry');

      await bg(t, { android: true });
      await sizeTo(t, 412, 915);
      t.expect(!(await bg(t)).armed, 'not armed before a press');
      await tapHud();
      let g = await bg(t);
      t.expect(g.armed && g.onEntry && g.arms === 1 && g.live, `a press in a live dig arms the guard ${JSON.stringify(g)}`);
      const before = await t.state();

      // A trace in progress: press on the first cube and drag onto the next one, then Back with the finger still down.
      const pt = (i) => t.page.evaluate((i) => {
        const r = document.querySelector('[role="grid"]').getBoundingClientRect(), c = window.__game.getLayoutMetrics().cellRects[i];
        return { x: r.left + c.cx, y: r.top + c.cy };
      }, i);
      const a = await pt(8), b = await pt(9);
      await t.page.mouse.move(a.x, a.y);
      await t.page.mouse.down();
      await t.page.mouse.move(b.x, b.y, { steps: 6 });
      await settle(t, 80);
      t.expect((await t.state()).activeChain.length >= 1, 'a trace is in progress');

      await t.page.evaluate(() => history.back());
      await settle(t, 350);
      g = await bg(t);
      let s = await t.state();
      t.expect(g.caught === 1 && !g.armed, `the first Back is caught ${JSON.stringify(g)}`);
      t.equal(s.screen, 'S08_PAUSED_VEILED', 'the dig is paused (veiled, clock stopped) instead of left');
      t.equal(s.activeChain.length, 0, 'the trace in progress was dropped');
      t.equal([s.score, s.wordCount, s.foundWords], [before.score, before.wordCount, before.foundWords], 'claimed words and score are untouched');
      const note = await t.page.evaluate(() => {
        const e = document.getElementById('back-note');
        const r = e.getBoundingClientRect();
        const hit = (sel) => {
          const el = document.querySelector(sel);
          if (!el || el.closest('[hidden]')) return 0;
          const q = el.getBoundingClientRect();
          const ox = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left));
          const oy = Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top));
          return Math.round(ox * oy);
        };
        return {
          shown: !e.hidden,
          text: e.textContent,
          parentId: e.parentElement?.id || '',
          ariaLive: e.getAttribute('aria-live'),
          overResume: hit('#btn-pause-resume-rail'),
          overTabs: hit('#pause-rail .tablist'),
          overVeil: hit('#veil-paused'),
          overTray: hit('#tray-wrap'),
        };
      });
      t.expect(note.shown && /again to leave/.test(note.text), `a notice says how to leave (${JSON.stringify(note)})`);
      t.equal(note.ariaLive, 'off', 'back-note delegates speech to #sr-live-polite once');
      t.equal(note.parentId, 'pause-rail', 'timed paused Back notice mounts inside #pause-rail');
      t.equal([note.overResume, note.overTabs, note.overVeil, note.overTray], [0, 0, 0, 0], `paused Back notice does not mask any pause control or veiled tray (${JSON.stringify(note)})`);
      await t.shot('android-back-caught', { wait: false });
      const r1 = (await t.state()).remainingMs;
      await settle(t, 600);
      t.equal((await t.state()).remainingMs, r1, 'the clock does not run while paused');
      await t.page.mouse.up();
      await settle(t);

      t.expect(!(await bg(t)).armed, 'releasing the interrupted drag does not rearm Back');

      // Back closes an open confirm before anything else, with no notice.
      await t.page.waitForFunction(() => document.getElementById('back-note').hidden, null, { timeout: 6000 });
      await t.page.click('#btn-pause-quit');
      await settle(t, 250);
      t.expect(await t.page.evaluate(() => !document.getElementById('pause-inline-confirm').hidden), 'the Exit to Title confirm is open');
      t.expect((await bg(t)).armed, 'the presses after the caught Back re-armed the guard');
      await t.page.evaluate(() => history.back());
      await settle(t, 350);
      s = await t.state();
      g = await bg(t);
      t.expect(await t.page.evaluate(() => document.getElementById('pause-inline-confirm').hidden), 'Back closed the confirm');
      t.equal(s.screen, 'S08_PAUSED_VEILED', 'still paused in the dig');
      t.equal(g.caught, 2, 'counted as a caught Back');
      t.expect(await t.page.evaluate(() => document.getElementById('back-note').hidden), 'no notice when Back only closed the confirm');

      // Unarmed, Back leaves as usual.
      t.expect(!(await bg(t)).armed, 'not armed again until the next press');
      await t.page.evaluate(() => { setTimeout(() => history.back(), 0); }); // the page goes away under the call, so let it return first
      await t.page.waitForURL('about:blank', { timeout: 5000 });
      t.equal(t.page.url(), 'about:blank', 'the next Back leaves the page');
    },
  },
  {
    name: 'android-04 the guard steps aside on the title, after a round ends, and only saves an untimed relaxed tray',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await sizeTo(t, 412, 915);
      await bg(t, { android: true });
      const press = async (sel) => {
        const p = await t.page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
        await t.page.mouse.click(p.x, p.y);
        await settle(t);
      };
      const len0 = await t.page.evaluate(() => history.length);
      await press('.title-lockup__h1');
      let g = await bg(t);
      t.expect(!g.armed && !g.live, `a press on the title does not arm ${JSON.stringify(g)}`);
      t.equal(await t.page.evaluate(() => history.length), len0, 'no history entry on the title');

      await t.game('act', 'startSolo', { gridSize: 4, skipVeil: true });
      await t.waitForStable();
      await press('.hud-score-box');
      t.expect((await bg(t)).armed, 'armed in a live dig');
      await t.game('act', 'returnToTitle');
      await settle(t, 350);
      g = await bg(t);
      t.expect(!g.armed && !g.onEntry && !g.live, `returning to the title disarms and steps off the entry ${JSON.stringify(g)}`);
      t.equal(g.caught, 0, 'stepping off is not counted as a caught Back');

      await t.game('act', 'startSolo', { gridSize: 4, skipVeil: true });
      await t.waitForStable();
      await press('.hud-score-box');
      t.expect((await bg(t)).armed, 'armed again in a new dig');
      await t.game('act', 'finishRound', { immediateAssay: true });
      await settle(t, 350);
      g = await bg(t);
      t.expect(!g.armed && !g.onEntry && !g.live, `the end of the round disarms ${JSON.stringify(g)}`);
      await press('#assay-heading');
      t.expect(!(await bg(t)).armed, 'a press on the Assay does not arm');

      await t.game('act', 'startRelaxed', { gridSize: 4, skipVeil: true });
      await t.waitForStable();
      await press('.hud-score-box');
      t.expect((await bg(t)).armed, 'armed in a relaxed tray');
      await t.page.evaluate(() => history.back());
      await settle(t, 350);
      const s = await t.state();
      g = await bg(t);
      t.equal([g.caught, s.screen], [1, 'S07_ACTIVE_PLAY'], 'Back is caught and the untimed tray stays open');
      const studyNote = await t.page.evaluate(() => {
        const e = document.getElementById('back-note');
        const r = e.getBoundingClientRect();
        const hit = (sel) => {
          const el = document.querySelector(sel);
          if (!el || el.closest('[hidden]')) return 0;
          const q = el.getBoundingClientRect();
          const ox = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left));
          const oy = Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top));
          return Math.round(ox * oy);
        };
        return {
          shown: !e.hidden,
          parentId: e.parentElement?.id || '',
          overFinish: hit('#btn-finish-assay'),
          overScore: hit('.hud-score-box'),
          overGlint: hit('#btn-glint'),
          overTray: hit('#tray-wrap'),
        };
      });
      t.expect(studyNote.shown, 'the notice is shown');
      t.equal(studyNote.parentId, 'trace-pill', 'Study Back notice is hosted in reserved #trace-pill');
      t.equal([studyNote.overFinish, studyNote.overScore, studyNote.overGlint, studyNote.overTray], [0, 0, 0, 0], `Study Back notice does not cross Finish, score, Glint, or tray (${JSON.stringify(studyNote)})`);
      t.expect(s.hasResumableRun, 'the relaxed tray is saved');
      await t.shot('android-back-relaxed', { wait: false });
      await t.game('act', 'returnToTitle');
      await settle(t, 200);
      t.expect(await t.page.evaluate(() => document.getElementById('back-note').hidden), 'the notice goes with the round');
      await bg(t, { android: false });
    },
  },
];

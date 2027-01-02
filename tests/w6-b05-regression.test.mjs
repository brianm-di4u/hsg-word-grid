// WF-7 Wave 6 Batch W6-B05 Browser Regressions:
// - W6-S2-04: Desktop Visit-1 active-play onboarding cue mentions direct keyboard typing
//   ('Drag or type 3+ letters' on 4x4, 'Drag or type 4+ letters' on 5x5) and fits cleanly
//   inside #btn-trace-preview at 100%/115%/130% text scale while mobile touch keeps
//   'Swipe 3+ letters and lift' and Tap-Only keeps 'Tap 3+ letters, tap last again'.

async function waitReady(page) {
  await page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function measureTraceCue(page) {
  return page.evaluate(() => {
    const btn = document.getElementById('btn-trace-preview');
    const pill = document.getElementById('trace-pill');
    const txt = document.getElementById('trace-text');
    const br = btn.getBoundingClientRect();
    const pr = pill.getBoundingClientRect();
    const tr = txt.getBoundingClientRect();
    return {
      phase: pill.getAttribute('data-phase'),
      text: (txt.textContent || '').trim(),
      clippedX: txt.scrollWidth > txt.clientWidth + 1.5,
      clippedY: txt.scrollHeight > txt.clientHeight + 2.5,
      overflowRight: Number((tr.right - pr.right).toFixed(2)),
      btnH: Number(br.height.toFixed(2)),
      pillH: Number(pr.height.toFixed(2)),
      pageOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

export const tests = [
  {
    name: 'W6-S2-04: desktop Visit-1 mouse launch shows "Drag or type 3+/4+ letters" across 100%/115%/130% while mobile touch keeps "Swipe 3+ letters and lift"',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      const page = t.page;
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);

      if (t.viewport === 'desktop') {
        await page.setViewportSize({ width: 1280, height: 800 });
        await t.waitFrames(2);

        // Fresh Visit-1 mouse click on Quick Dig 4x4
        await page.click('#btn-quick-dig');
        await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => window.__game.act('skipTumble'));
        await t.waitFrames(2);

        for (const scale of [1.0, 1.15, 1.3]) {
          await page.evaluate((sc) => {
            window.__game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, scale);
          await t.waitFrames(2);
          const m = await measureTraceCue(page);
          t.equal(m.text, 'Drag or type 3+ letters', `[desktop 4x4 @${Math.round(scale * 100)}%] exact hybrid cue`);
          t.equal(m.clippedX, false, `[desktop 4x4 @${Math.round(scale * 100)}%] zero horizontal clip`);
          t.equal(m.clippedY, false, `[desktop 4x4 @${Math.round(scale * 100)}%] zero vertical clip`);
          t.expect(m.overflowRight <= 1.5, `[desktop 4x4 @${Math.round(scale * 100)}%] text fits inside #trace-pill (${m.overflowRight})`);
          t.expect(m.btnH >= 44, `[desktop 4x4 @${Math.round(scale * 100)}%] #btn-trace-preview >= 44px (${m.btnH})`);
          t.equal(m.pageOverflowX, false, `[desktop 4x4 @${Math.round(scale * 100)}%] zero horizontal page overflow`);
          if (scale === 1.0) await t.shot('w6-s2-04-desktop-4x4-100', { wait: false });
          if (scale === 1.3) await t.shot('w6-s2-04-desktop-4x4-130', { wait: false });
        }

        // Fresh Visit-1 mouse click on Quick Dig 5x5 scales dynamically to 4+
        await page.evaluate(() => {
          window.__game.act('setUiScale', 1.0);
          window.__game.act('returnToTitle');
        });
        await page.waitForFunction(() => window.__game.getState().screen === 'S02_TITLE_BENCH');
        await page.click('#btn-quick-dig-5');
        await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => window.__game.act('skipTumble'));
        await t.waitFrames(2);

        for (const scale of [1.0, 1.15, 1.3]) {
          await page.evaluate((sc) => {
            window.__game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, scale);
          await t.waitFrames(2);
          const m = await measureTraceCue(page);
          t.equal(m.text, 'Drag or type 4+ letters', `[desktop 5x5 @${Math.round(scale * 100)}%] exact 5x5 hybrid cue`);
          t.equal(m.clippedX, false, `[desktop 5x5 @${Math.round(scale * 100)}%] zero horizontal clip`);
          t.equal(m.clippedY, false, `[desktop 5x5 @${Math.round(scale * 100)}%] zero vertical clip`);
          t.expect(m.btnH >= 44, `[desktop 5x5 @${Math.round(scale * 100)}%] #btn-trace-preview >= 44px (${m.btnH})`);
        }

        await page.evaluate(() => window.__game.act('setUiScale', 1.0));
      } else {
        await page.setViewportSize({ width: 390, height: 844 });
        await t.waitFrames(2);

        // Fresh Visit-1 touch tap on Quick Dig 4x4 keeps touch copy unchanged
        await page.tap('#btn-quick-dig');
        await page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY');
        await page.evaluate(() => window.__game.act('skipTumble'));
        await t.waitFrames(2);

        for (const scale of [1.0, 1.15, 1.3]) {
          await page.evaluate((sc) => {
            window.__game.act('setUiScale', sc);
            window.dispatchEvent(new Event('resize'));
          }, scale);
          await t.waitFrames(2);
          const m = await measureTraceCue(page);
          t.equal(m.text, 'Swipe 3+ letters and lift', `[mobile 4x4 @${Math.round(scale * 100)}%] touch cue unchanged`);
          t.equal(m.clippedX, false, `[mobile 4x4 @${Math.round(scale * 100)}%] zero horizontal clip`);
          t.equal(m.clippedY, false, `[mobile 4x4 @${Math.round(scale * 100)}%] zero vertical clip`);
          t.expect(m.btnH >= 44, `[mobile 4x4 @${Math.round(scale * 100)}%] #btn-trace-preview >= 44px (${m.btnH})`);
          t.equal(m.pageOverflowX, false, `[mobile 4x4 @${Math.round(scale * 100)}%] zero horizontal page overflow`);
          if (scale === 1.0) await t.shot('w6-s2-04-mobile-4x4-100', { wait: false });
        }

        // Tap-Only cue also remains unchanged
        await page.evaluate(() => {
          window.__game.act('setUiScale', 1.0);
          window.__game.act('setTapOnly', true);
        });
        await t.waitFrames(2);
        const tapM = await measureTraceCue(page);
        t.equal(tapM.text, 'Tap 3+ letters, tap last again', '[mobile Tap-Only 4x4] cue unchanged');
        await page.evaluate(() => window.__game.act('setTapOnly', false));
      }
    },
  },
  {
    name: 'W6-S2-05: 320x568 Title Bench arranges .title-footer in balanced 3+2 grid with zero orphan rows, >=44px targets, and 0 overflow (standard & Android)',
    url: 'index.html?quality=25d&art=0',
    viewports: ['mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      const page = t.page;
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitReady(page);

      const cases = [
        { label: '320x568-standard-100', w: 320, h: 568, android: false, scale: 1.0, shot: 'w6-s2-05-title-320-std-100' },
        { label: '320x568-android-100', w: 320, h: 568, android: true, scale: 1.0, shot: 'w6-s2-05-title-320-and-100' },
        { label: '320x568-standard-115', w: 320, h: 568, android: false, scale: 1.15, shot: null },
        { label: '320x568-android-115', w: 320, h: 568, android: true, scale: 1.15, shot: null },
        { label: '320x568-android-130', w: 320, h: 568, android: true, scale: 1.3, shot: 'w6-s2-05-title-320-and-130' },
      ];

      for (const c of cases) {
        await page.setViewportSize({ width: c.w, height: c.h });
        await page.evaluate((p) => {
          document.documentElement.classList.toggle('android', p.android);
          window.__game.act('setUiScale', p.scale);
          window.dispatchEvent(new Event('resize'));
        }, c);
        await t.waitFrames(2);

        const m = await page.evaluate(() => {
          const ids = ['btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto'];
          const footer = document.querySelector('.title-footer');
          const layout = document.querySelector('.title-layout');
          const fr = footer.getBoundingClientRect();
          const btns = ids.map((id) => {
            const b = document.getElementById(id);
            const br = b.getBoundingClientRect();
            const surf = b.querySelector('.btn__surface') || b;
            const sr = surf.getBoundingClientRect();
            const rng = document.createRange();
            rng.selectNodeContents(surf);
            const tr = rng.getBoundingClientRect();
            return {
              id,
              left: Number(br.left.toFixed(2)),
              right: Number(br.right.toFixed(2)),
              top: Number(br.top.toFixed(2)),
              bottom: Number(br.bottom.toFixed(2)),
              width: Number(br.width.toFixed(2)),
              height: Number(br.height.toFixed(2)),
              surfSpill: Number((sr.width - br.width).toFixed(2)),
              textSpillR: Number((tr.right - sr.right).toFixed(2)),
              textSpillL: Number((sr.left - tr.left).toFixed(2)),
              scrollOver: surf.scrollWidth > surf.clientWidth + 1.5,
              outOfFooter: br.right > fr.right + 1.5 || br.left < fr.left - 1.5,
            };
          });

          // Cluster buttons by top coordinate (within 6px tolerance)
          const rows = [];
          for (const b of btns) {
            let row = rows.find((r) => Math.abs(r.top - b.top) <= 6);
            if (!row) { row = { top: b.top, ids: [] }; rows.push(row); }
            row.ids.push(b.id);
          }
          rows.sort((a, b) => a.top - b.top);

          let overlap = false;
          for (let i = 0; i < btns.length; i++) {
            for (let j = i + 1; j < btns.length; j++) {
              const a = btns[i], b = btns[j];
              if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) overlap = true;
            }
          }

          return {
            display: getComputedStyle(footer).display,
            btns,
            rows,
            overlap,
            docOverX: document.documentElement.scrollWidth > window.innerWidth + 1,
            docOverY: document.documentElement.scrollHeight > window.innerHeight + 1,
            layoutScrollY: Number((layout.scrollHeight - layout.clientHeight).toFixed(2)),
            footerOverX: footer.scrollWidth > footer.clientWidth + 1.5,
          };
        });

        t.equal(m.display, 'grid', `[${c.label}] .title-footer uses CSS grid below 360px`);
        t.equal(m.rows.length, 2, `[${c.label}] .title-footer renders 2 balanced rows (got ${JSON.stringify(m.rows)})`);
        t.equal(m.rows.every((r) => r.ids.length >= 2), true, `[${c.label}] zero single-button orphan rows (${JSON.stringify(m.rows)})`);
        t.equal(m.rows[0].ids, ['btn-nav-specimens', 'btn-nav-wordcheck', 'btn-nav-settings'], `[${c.label}] row 1 holds Specimens, Words, Settings`);
        t.equal(m.rows[1].ids, ['btn-nav-about', 'btn-nav-howto'], `[${c.label}] row 2 pairs About and ?`);
        t.equal(m.overlap, false, `[${c.label}] zero button overlap`);
        t.equal(m.docOverX, false, `[${c.label}] 0 horizontal page overflow`);
        t.equal(m.footerOverX, false, `[${c.label}] 0 horizontal footer overflow`);
        if (c.scale === 1.0) {
          t.equal(m.docOverY, false, `[${c.label}] 0 vertical page overflow`);
          t.expect(m.layoutScrollY <= 1, `[${c.label}] .title-layout fits 320x568 without vertical scroll (${m.layoutScrollY}px)`);
        }
        const bad = m.btns.filter((b) => b.width < 43.5 || b.height < 43.5 || b.surfSpill > 1.5 || b.textSpillR > 1.5 || b.textSpillL > 1.5 || b.scrollOver || b.outOfFooter);
        t.equal(bad.length, 0, `[${c.label}] all 5 utilities >=44x44px with zero text/surface spill (${JSON.stringify(bad)})`);
        if (c.shot) await t.shot(c.shot, { wait: false });
      }

      // Verify '?' (#btn-nav-howto) still activates How to Play cleanly on 320x568
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate(() => {
        document.documentElement.classList.remove('android');
        window.__game.act('setUiScale', 1.0);
        window.dispatchEvent(new Event('resize'));
      });
      await t.waitFrames(2);
      await page.tap('#btn-nav-howto');
      await page.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS');
    },
  },
];

// W7-B03 Browser Regression Suite (CD-WF6-33):
// - W6-S2-04: Dedicated non-overlapping #assay-summary-scroll-cue strip (0px overlap with S10 buttons/text)

const FACES_3SPEC = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await t.game('act', 'freezeFx', true);
  await t.game('act', 'setMotion', 'reduced');
}

export const tests = [
  {
    name: 'W6-S2-04: S10 #assay-summary-scroll-cue uses dedicated non-overlapping strip with 0px button/text overlap before and after scroll',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      // Rival showdown + >=2 unlocked Specimens overflows S10 on both desktop 1280x800 and mobile 390x844
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'rival', rivalId: 'holloway', ruleset: 'quartz', durationSec: 180, seed: 42 });
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
        __game.act('tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE
        __game.act('tracePath', { path: [8, 13, 14, 10, 5], submit: true }); // PLANE
        __game.act('tracePath', { path: [4, 5, 1, 2], submit: true }); // SEAR
        __game.act('finishRound', { immediateAssay: true });
        for (let i = 0; i < 10; i++) __game.step(250);
      }, FACES_3SPEC);
      await t.waitFrames(3);

      const measure = () => t.page.evaluate(() => {
        const sm = document.getElementById('assay-summary');
        const cue = document.getElementById('assay-summary-scroll-cue');
        const acts = document.getElementById('assay-s10-actions');
        const smR = sm.getBoundingClientRect();
        const cueVisible = Boolean(cue && !cue.hidden && getComputedStyle(cue).display !== 'none');
        const cueR = cueVisible ? cue.getBoundingClientRect() : null;
        const cueStyle = cue ? getComputedStyle(cue) : null;
        const actsR = acts ? acts.getBoundingClientRect() : null;

        const intersectArea = (a, b) => {
          if (!a || !b) return 0;
          const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          return x * y;
        };

        const overlaps = [];
        if (cueR) {
          for (const el of sm.querySelectorAll('button, p, h2, span, li')) {
            if (el.closest('[hidden]')) continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) continue;
            // Clip element rect to visible scroll container viewport of #assay-summary
            const clipped = {
              left: Math.max(r.left, smR.left),
              right: Math.min(r.right, smR.right),
              top: Math.max(r.top, smR.top),
              bottom: Math.min(r.bottom, smR.bottom),
            };
            if (clipped.right <= clipped.left || clipped.bottom <= clipped.top) continue;
            const area = intersectArea(cueR, clipped);
            if (area > 0.5) {
              overlaps.push({ id: el.id || el.className, tag: el.tagName, area: +area.toFixed(1) });
            }
          }
        }

        return {
          screen: __game.getState().screen,
          cueOutsideSummary: Boolean(cue && sm && !sm.contains(cue)),
          cueVisible,
          cuePosition: cueStyle?.position || '',
          cueMarginTop: cueStyle ? parseFloat(cueStyle.marginTop) : 0,
          cueHeight: cueR ? +cueR.height.toFixed(1) : 0,
          cueTop: cueR ? +cueR.top.toFixed(1) : null,
          cueBottom: cueR ? +cueR.bottom.toFixed(1) : null,
          summaryBottom: +smR.bottom.toFixed(1),
          actionsTop: actsR ? +actsR.top.toFixed(1) : null,
          overflowY: sm.scrollHeight - sm.clientHeight,
          overlaps,
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });

      const before = await measure();
      t.equal(before.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', `${t.viewport}: on S10 Summary`);
      t.equal(before.cueOutsideSummary, true, `${t.viewport}: #assay-summary-scroll-cue lives outside #assay-summary`);
      t.expect(before.overflowY > 4, `${t.viewport}: S10 #assay-summary overflows vertically (overflowY=${before.overflowY})`);
      t.equal(before.cueVisible, true, `${t.viewport}: scroll cue visible before scrolling`);
      t.expect(before.cuePosition !== 'sticky', `${t.viewport}: scroll cue is not position:sticky (got ${before.cuePosition})`);
      t.expect(before.cueMarginTop >= 0, `${t.viewport}: scroll cue has zero negative top margin (${before.cueMarginTop})`);
      t.expect(before.cueHeight >= 20 && before.cueHeight <= 28, `${t.viewport}: slim dedicated strip height (${before.cueHeight}px)`);
      t.expect(before.cueTop >= before.summaryBottom - 0.5, `${t.viewport}: scroll cue sits strictly below #assay-summary (${before.cueTop} >= ${before.summaryBottom})`);
      t.expect(before.actionsTop >= before.cueBottom - 0.5, `${t.viewport}: #assay-s10-actions sits cleanly below scroll cue (${before.actionsTop} >= ${before.cueBottom})`);
      t.equal(before.overlaps.length, 0, `${t.viewport}: 0px bounding-box overlap with #assay-summary buttons/text (${JSON.stringify(before.overlaps)})`);
      t.equal(before.docOverflowX, false, `${t.viewport}: zero horizontal overflow`);
      await t.shot(`w7-b03-s10-cue-${t.viewport}`);

      // Scroll to bottom -> cue hides cleanly and bottom Specimen CTA is fully reachable with 0 overlap
      await t.page.evaluate(() => {
        const sm = document.getElementById('assay-summary');
        sm.scrollTop = sm.scrollHeight;
        sm.dispatchEvent(new Event('scroll'));
      });
      await t.waitFrames(2);

      const after = await measure();
      t.equal(after.cueVisible, false, `${t.viewport}: scroll cue hides at scroll bottom`);
      t.equal(after.overlaps.length, 0, `${t.viewport}: 0px overlap at scroll bottom`);

      const bottomBtn = await t.page.evaluate(() => {
        const sm = document.getElementById('assay-summary');
        const btn = document.getElementById('btn-spec-note-AR-OF-01');
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        const sr = sm.getBoundingClientRect();
        return { w: +r.width.toFixed(1), h: +r.height.toFixed(1), inside: r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 };
      });
      t.expect(Boolean(bottomBtn && bottomBtn.inside && bottomBtn.h >= 44), `${t.viewport}: bottom Specimen button unobstructed & >=44px (${JSON.stringify(bottomBtn)})`);
    },
  },
  {
    name: 'W6-S2-03: Mode Drawer, Rules & Settings, and Pause Options show non-overlapping scroll cues when overflowing and hide cleanly at scroll bottom',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      const inspectPanel = (scrollSel, cueId, targetBtnId) => t.page.evaluate(({ scrollSel: s, cueId: c, targetBtnId: b }) => {
        const sc = document.querySelector(s);
        const cue = document.getElementById(c);
        const btn = b ? document.getElementById(b) : null;
        const scR = sc.getBoundingClientRect();
        const cueVisible = Boolean(cue && !cue.hidden && getComputedStyle(cue).display !== 'none');
        const cueR = cueVisible ? cue.getBoundingClientRect() : null;
        const btnR = btn ? btn.getBoundingClientRect() : null;
        const cueStyle = cue ? getComputedStyle(cue) : null;
        const overlapWithScroll = cueR ? Math.max(0, Math.min(cueR.bottom, scR.bottom) - Math.max(cueR.top, scR.top)) : 0;
        return {
          overflowY: sc.scrollHeight - sc.clientHeight,
          cueOutsideScroll: Boolean(cue && sc && !sc.contains(cue)),
          cueVisible,
          cuePosition: cueStyle?.position || '',
          cueMarginTop: cueStyle ? parseFloat(cueStyle.marginTop) : 0,
          cueHeight: cueR ? +cueR.height.toFixed(1) : 0,
          overlapWithScroll: +overlapWithScroll.toFixed(1),
          btnH: btnR ? +btnR.height.toFixed(1) : 0,
          btnW: btnR ? +btnR.width.toFixed(1) : 0,
          btnInView: Boolean(btnR && btnR.top >= scR.top - 1 && btnR.bottom <= scR.bottom + 1),
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      }, { scrollSel, cueId, targetBtnId });

      // 1. Mobile Mode Drawer (AI Rivals tab overflows below fold)
      if (!isDesktop) {
        await t.page.click('#btn-more-modes');
        await t.waitFrames(3);
        const modeBefore = await inspectPanel('#sheet-modes-body', 'sheet-modes-scroll-cue', 'opt-orient-auto');
        t.equal(modeBefore.cueOutsideScroll, true, 'mobile Mode Drawer: scroll cue outside #sheet-modes-body');
        t.expect(modeBefore.overflowY > 4, `mobile Mode Drawer: AI Rivals tab overflows vertically (${modeBefore.overflowY}px)`);
        t.equal(modeBefore.cueVisible, true, 'mobile Mode Drawer: non-blocking scroll cue visible before scrolling');
        t.expect(modeBefore.cuePosition !== 'sticky' && modeBefore.cueMarginTop >= 0, 'mobile Mode Drawer: non-sticky zero negative margin');
        t.expect(modeBefore.overlapWithScroll <= 0.5, `mobile Mode Drawer: 0px overlap with #sheet-modes-body (${modeBefore.overlapWithScroll}px)`);
        t.equal(modeBefore.docOverflowX, false, 'mobile Mode Drawer: zero horizontal overflow');
        await t.shot('w7-b03-modes-cue-mobile');

        await t.page.evaluate(() => {
          const sc = document.getElementById('sheet-modes-body');
          sc.scrollTop = sc.scrollHeight;
          sc.dispatchEvent(new Event('scroll'));
        });
        await t.waitFrames(2);
        const modeAfter = await inspectPanel('#sheet-modes-body', 'sheet-modes-scroll-cue', 'opt-orient-auto');
        t.equal(modeAfter.cueVisible, false, 'mobile Mode Drawer: scroll cue hides at scroll bottom');
        t.expect(modeAfter.btnInView && modeAfter.btnH >= 44, `mobile Mode Drawer: lower Orientation control reachable & >=44px (${modeAfter.btnH}px)`);

        // Switching to Daily tab (fits without overflow) hides scroll cue
        await t.page.evaluate(() => { document.getElementById('sheet-modes-body').scrollTop = 0; });
        await t.page.click('#mtab-daily');
        await t.waitFrames(2);
        const modeDaily = await inspectPanel('#sheet-modes-body', 'sheet-modes-scroll-cue', 'btn-s03-classic');
        if (modeDaily.overflowY <= 4) {
          t.equal(modeDaily.cueVisible, false, 'mobile Mode Drawer: non-overflowing Daily tab hides scroll cue');
        }
        await t.page.click('#btn-s03-close');
        await t.waitFrames(2);
      }

      // 2. Rules & Settings (#sheet-settings overflows on both desktop 1280x800 and mobile 390x844)
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(3);
      const setBefore = await inspectPanel('#sheet-settings-body', 'sheet-settings-scroll-cue', 'btn-reset-save');
      t.equal(setBefore.cueOutsideScroll, true, `${t.viewport} Settings: scroll cue outside #sheet-settings-body`);
      t.expect(setBefore.overflowY > 4, `${t.viewport} Settings: overflows vertically (${setBefore.overflowY}px)`);
      t.equal(setBefore.cueVisible, true, `${t.viewport} Settings: scroll cue visible before scrolling`);
      t.expect(setBefore.overlapWithScroll <= 0.5, `${t.viewport} Settings: 0px overlap with #sheet-settings-body (${setBefore.overlapWithScroll}px)`);
      t.equal(setBefore.docOverflowX, false, `${t.viewport} Settings: zero horizontal overflow`);
      await t.shot(`w7-b03-settings-cue-${t.viewport}`);

      await t.page.evaluate(() => {
        const sc = document.getElementById('sheet-settings-body');
        sc.scrollTop = sc.scrollHeight;
        sc.dispatchEvent(new Event('scroll'));
      });
      await t.waitFrames(2);
      const setAfter = await inspectPanel('#sheet-settings-body', 'sheet-settings-scroll-cue', 'btn-reset-save');
      t.equal(setAfter.cueVisible, false, `${t.viewport} Settings: scroll cue hides at scroll bottom`);
      t.expect(setAfter.btnInView && setAfter.btnH >= 44, `${t.viewport} Settings: Reset Local Save reachable & >=44px (${setAfter.btnH}px)`);
      await t.page.click('#btn-s05-close');
      await t.waitFrames(2);

      // 3. Pause Options (#pause-rail -> #ppanel-options overflows on mobile 390x844 and desktop 1280x800)
      await t.page.evaluate(() => {
        __game.act('startSolo', { seed: 42, gridSize: 4, durationSec: 180, ruleset: 'quartz', skipVeil: true });
        __game.act('pause');
      });
      await t.waitFrames(2);
      await t.page.click('#ptab-options');
      await t.waitFrames(3);

      const pauseBefore = await inspectPanel('#pause-rail', 'pause-rail-scroll-cue', 'pause-quality-auto');
      t.equal(pauseBefore.cueOutsideScroll, true, `${t.viewport} Pause Options: scroll cue outside #pause-rail`);
      if (pauseBefore.overflowY > 4) {
        t.equal(pauseBefore.cueVisible, true, `${t.viewport} Pause Options: scroll cue visible when overflowing (${pauseBefore.overflowY}px)`);
        t.expect(pauseBefore.overlapWithScroll <= 0.5, `${t.viewport} Pause Options: 0px overlap with #pause-rail (${pauseBefore.overlapWithScroll}px)`);
        if (!isDesktop) await t.shot('w7-b03-pause-cue-mobile');

        await t.page.evaluate(() => {
          const sc = document.getElementById('pause-rail');
          sc.scrollTop = sc.scrollHeight;
          sc.dispatchEvent(new Event('scroll'));
        });
        await t.waitFrames(2);
        const pauseAfter = await inspectPanel('#pause-rail', 'pause-rail-scroll-cue', 'pause-quality-auto');
        t.equal(pauseAfter.cueVisible, false, `${t.viewport} Pause Options: scroll cue hides at scroll bottom`);
        t.expect(pauseAfter.btnInView && pauseAfter.btnH >= 44, `${t.viewport} Pause Options: lower Visual Quality control reachable & >=44px (${pauseAfter.btnH}px)`);
      } else {
        t.equal(pauseBefore.cueVisible, false, `${t.viewport} Pause Options: cue hidden when no overflow`);
      }
      t.equal(pauseBefore.docOverflowX, false, `${t.viewport} Pause Options: zero horizontal overflow`);
    },
  },
];


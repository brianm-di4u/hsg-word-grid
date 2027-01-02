// W7-B04 Browser Regression Suite:
// - W6-S2-05: Active-play Specimen pip (#hud-specimen-pip) exposes explanatory title tooltip,
//   renders calm muted folio chrome at 0 Specimens, and illuminates in Specimen Rose on >=1 Specimen.

const FACES_SPEC = [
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
    name: 'W6-S2-05: #hud-specimen-pip exposes title tooltip, calm zero-state folio chrome at 0, and Specimen Rose fill at >=1 on desktop & mobile',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';
      if (isDesktop) await t.page.setViewportSize({ width: 1280, height: 800 });
      else await t.page.setViewportSize({ width: 390, height: 844 });
      await t.waitFrames(2);

      // Fresh Visit-1 Quick Dig 4x4 into S07_ACTIVE_PLAY (0 Specimens)
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo',
          ruleset: 'quartz', durationSec: 180, seed: 42,
        });
      }, FACES_SPEC);
      await t.waitFrames(3);

      const inspectPip = () => t.page.evaluate(() => {
        const pip = document.getElementById('hud-specimen-pip');
        const cnt = document.getElementById('hud-specimen-count');
        const cs = getComputedStyle(pip);
        const r = pip.getBoundingClientRect();
        return {
          screen: __game.getState().screen,
          title: pip.getAttribute('title'),
          ariaLabel: pip.getAttribute('aria-label'),
          dataCount: pip.getAttribute('data-count'),
          countText: cnt.textContent,
          hasSpecimens: pip.classList.contains('has-specimens'),
          bg: cs.backgroundColor,
          color: cs.color,
          borderColor: cs.borderTopColor,
          opacity: cs.opacity,
          width: +r.width.toFixed(1),
          height: +r.height.toFixed(1),
          docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });

      const zero = await inspectPip();
      t.equal(zero.screen, 'S07_ACTIVE_PLAY', `${t.viewport}: on S07 active play`);
      t.equal(zero.title, 'Hot Springs Specimens (+5 bonus each)', `${t.viewport}: #hud-specimen-pip exposes explanatory title tooltip at 0`);
      t.equal(zero.ariaLabel, 'Specimens found', `${t.viewport}: aria-label preserved`);
      t.equal(zero.dataCount, '0', `${t.viewport}: data-count="0" at zero Specimens`);
      t.equal(zero.countText, '0', `${t.viewport}: visible count text is 0`);
      t.equal(zero.hasSpecimens, false, `${t.viewport}: zero-state omits .has-specimens`);
      t.equal(zero.bg, 'rgb(38, 59, 40)', `${t.viewport}: zero-state uses calm folio background (--folio #263B28)`);
      t.equal(zero.color, 'rgb(191, 199, 176)', `${t.viewport}: zero-state uses calm subdued ink (--ink2 #BFC7B0)`);
      t.equal(zero.opacity, '1', `${t.viewport}: zero-state uses opaque color, never opacity < 1.0 (CD-WF5-05)`);
      t.equal(zero.docOverflowX, false, `${t.viewport}: zero horizontal overflow at 0 Specimens`);
      await t.shot(`w7-b04-pip-zero-${t.viewport}`);

      // Claim Specimen word QUARTZ -> count = 1, illuminates in Specimen Rose
      await t.page.evaluate(() => {
        __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        __game.step(300);
      });
      await t.waitFrames(3);

      const one = await inspectPip();
      t.equal(one.title, 'Hot Springs Specimens (+5 bonus each)', `${t.viewport}: explanatory title tooltip remains present at 1 Specimen`);
      t.equal(one.dataCount, '1', `${t.viewport}: data-count="1" after claiming QUARTZ`);
      t.equal(one.countText, '1', `${t.viewport}: visible count text is 1`);
      t.equal(one.hasSpecimens, true, `${t.viewport}: .has-specimens applied after claiming QUARTZ`);
      t.equal(one.bg, 'rgb(122, 59, 52)', `${t.viewport}: active Specimen pip illuminates in Specimen Rose (--spec #7A3B34)`);
      t.equal(one.color, 'rgb(244, 246, 245)', `${t.viewport}: active Specimen pip uses crisp --ink0 (#F4F6F5)`);
      t.equal(one.opacity, '1', `${t.viewport}: active Specimen pip keeps opacity 1`);
      t.expect(Math.abs(one.height - zero.height) <= 0.5, `${t.viewport}: zero height shift between 0 and 1 Specimens (${zero.height} -> ${one.height})`);
      t.equal(one.docOverflowX, false, `${t.viewport}: zero horizontal overflow at 1 Specimen`);
      await t.shot(`w7-b04-pip-one-${t.viewport}`);

      // Fresh round resets back to calm zero-state chrome
      await t.page.evaluate((faces) => {
        __game.act('setForcedBoard', {
          faces, veinIndices: [1, 10], mode: 'solo',
          ruleset: 'quartz', durationSec: 180, seed: 43,
        });
      }, FACES_SPEC);
      await t.waitFrames(2);
      const reset = await inspectPip();
      t.equal(reset.dataCount, '0', `${t.viewport}: new round resets data-count to 0`);
      t.equal(reset.hasSpecimens, false, `${t.viewport}: new round removes .has-specimens`);
      t.equal(reset.bg, 'rgb(38, 59, 40)', `${t.viewport}: new round restores calm folio background`);
    },
  },
];

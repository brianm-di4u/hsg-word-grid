// Live Playwright regression suite for Wave 6 Batch W6-B06 (W6-S4-03, W6-S4-04, W6-S4-05).
// Exercises painted Title hero spire framing on tablet/narrow-tall/compact-phone viewports,
// S06 pre-start dark-folio chips, and high-res 2.5D desk prop sprites.

const WAIT_TIMEOUT = 15000;

async function waitBootSettled(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'w6-b06: W6-S4-03 tablet/narrow-tall Title hero clears quartz spire apex under badge & compact 320x568/360x560 stays 0-scroll',
    viewports: ['desktop'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootSettled(t);
      await t.page.waitForFunction(() => {
        const img = document.getElementById('art-bg-title');
        return Boolean(img && !img.hasAttribute('hidden') && img.naturalWidth >= 1200);
      }, { timeout: WAIT_TIMEOUT });

      // 1. Tablet portrait (820x1180) and narrow tall desktop (800x1100): central quartz spire apex clears badge cleanly
      for (const [w, h, shotName] of [
        [820, 1180, 'w6-s4-03-title-820x1180'],
        [800, 1100, 'w6-s4-03-title-800x1100'],
      ]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(3);
        const m = await t.page.evaluate(() => {
          const hero = document.getElementById('title-hero');
          const img = document.getElementById('art-bg-title');
          const badge = document.querySelector('#title-hero .field-tag');
          const hr = hero.getBoundingClientRect();
          const br = badge ? badge.getBoundingClientRect() : { bottom: hr.top };
          const cs = getComputedStyle(img);
          // Compute rendered spire apex Y inside .title-hero for 1280x720 bg-title-ouachita.webp (apex at ~16% of source height)
          const natW = img.naturalWidth || 1280;
          const natH = img.naturalHeight || 720;
          const coverScale = Math.max(hr.width / natW, hr.height / natH);
          const drawnH = natH * coverScale;
          const overflowY = Math.max(0, drawnH - hr.height);
          const posTokens = cs.objectPosition.split(/\s+/);
          const posYStr = posTokens[1] || '50%';
          const posYFrac = posYStr.endsWith('%') ? parseFloat(posYStr) / 100 : 0.5;
          const cropTop = overflowY * posYFrac;
          const apexRelY = (natH * 0.16) * coverScale - cropTop;
          const badgeBottomRelY = br.bottom - hr.top;
          return {
            heroW: +hr.width.toFixed(1),
            heroH: +hr.height.toFixed(1),
            objectPosition: cs.objectPosition,
            apexRelY: +apexRelY.toFixed(1),
            badgeBottomRelY: +badgeBottomRelY.toFixed(1),
            apexClearanceBelowBadgePx: +(apexRelY - badgeBottomRelY).toFixed(1),
            overflowY: +(document.documentElement.scrollHeight - window.innerHeight).toFixed(1),
            overflowX: +(document.documentElement.scrollWidth - window.innerWidth).toFixed(1),
          };
        });
        t.expect(m.heroH >= 220 && m.heroH <= 262, `[${w}x${h}] .title-hero height ${m.heroH}px in [220, 262]px`);
        t.expect(m.apexRelY >= 36, `[${w}x${h}] quartz spire apex ${m.apexRelY}px clears top hero frame (>=36px)`);
        t.expect(
          m.apexClearanceBelowBadgePx >= 4,
          `[${w}x${h}] quartz spire apex clears location badge by ${m.apexClearanceBelowBadgePx}px (>=4px; apex=${m.apexRelY}, badgeBottom=${m.badgeBottomRelY})`,
        );
        t.expect(m.overflowY <= 1 && m.overflowX <= 1, `[${w}x${h}] 0 page overflow (y=${m.overflowY}, x=${m.overflowX})`);
        await t.shot(shotName);
      }

      // 2. Compact portrait phones: 360x560 Visit 1 AND 320x568 Android Visit 2+ (with Specimen peek counter) stay 0-scroll
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.waitFrames(3);
      const m360 = await t.page.evaluate(() => {
        const hr = document.getElementById('title-hero').getBoundingClientRect();
        return {
          heroH: +hr.height.toFixed(1),
          overflowY: +(document.documentElement.scrollHeight - window.innerHeight).toFixed(1),
          overflowX: +(document.documentElement.scrollWidth - window.innerWidth).toFixed(1),
        };
      });
      t.expect(m360.heroH <= 168.5, `[360x560] phone hero height ${m360.heroH}px stays <= 168px (CD-WF2-09)`);
      t.expect(m360.overflowY <= 1 && m360.overflowX <= 1, `[360x560] 0 overflow (y=${m360.overflowY}, x=${m360.overflowX})`);

      // Simulate Visit 2+ Android 320x568 with Specimen peek pill visible
      await t.page.evaluate(() => {
        const save = {
          schemaVersion: 1,
          onboarding: { roundsCompleted: 2 },
          specimens: { 'AR-GQ-01': { discovered: true, seal: 'field_assayed', discoveredAt: 1700000000000 } },
        };
        localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify(save));
      });
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.page.reload({ waitUntil: 'load' });
      await waitBootSettled(t);
      await t.page.evaluate(() => document.documentElement.classList.add('android'));
      await t.waitFrames(3);
      const m320 = await t.page.evaluate(() => {
        const hr = document.getElementById('title-hero').getBoundingClientRect();
        const peek = document.getElementById('title-specimen-peek');
        const peekRect = peek.getBoundingClientRect();
        const ctas = ['btn-quick-dig', 'btn-quick-dig-5', 'btn-daily-dig', 'btn-more-modes'];
        const ctasVisible = ctas.every((id) => {
          const r = document.getElementById(id).getBoundingClientRect();
          return r.width > 0 && r.height >= 44 && r.bottom <= window.innerHeight + 1;
        });
        return {
          heroH: +hr.height.toFixed(1),
          peekVisible: !peek.hasAttribute('hidden') && peekRect.height >= 44 && peekRect.bottom <= hr.bottom + 1,
          ctasVisible,
          overflowY: +(document.documentElement.scrollHeight - window.innerHeight).toFixed(1),
          overflowX: +(document.documentElement.scrollWidth - window.innerWidth).toFixed(1),
        };
      });
      t.expect(m320.peekVisible, '[320x568 Android Visit 2+] Specimen peek pill stays visible & >=44px inside hero');
      t.expect(m320.ctasVisible, '[320x568 Android Visit 2+] all Title CTAs visible with >=44px height');
      t.expect(m320.overflowY <= 1 && m320.overflowX <= 1, `[320x568 Android Visit 2+] 0 overflow (y=${m320.overflowY}, x=${m320.overflowX})`);
      await t.shot('w6-s4-03-title-320x568-visit2-android');
    },
  },
  {
    name: 'w6-b06: W6-S4-04 S06 pre-start onboarding strip renders styled dark-folio chips with 0 ASCII brackets and 0 overflow on desktop & mobile',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootSettled(t);

      // Fresh Visit-1 Daily Dig enters S06_PRE_START_VEILED in Glowing Quartz ruleset
      await t.page.click('#btn-daily-dig');
      await t.waitFrames(3);
      t.equal((await t.state()).screen, 'S06_PRE_START_VEILED', `[${t.viewport}] Daily Dig enters S06_PRE_START_VEILED`);

      const inspectStrip = async (label, expectedCount, expectedVeinCount) => {
        const res = await t.page.evaluate(() => {
          const strip = document.getElementById('s06-icon-strip');
          const chips = [...strip.querySelectorAll('.veil-chip')];
          const text = strip.textContent || '';
          const chipData = chips.map((el) => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return {
              text: el.textContent.trim(),
              isVein: el.classList.contains('veil-chip--vein'),
              isClassic: el.classList.contains('veil-chip--classic'),
              borderWidth: parseFloat(cs.borderTopWidth) || 0,
              bg: cs.backgroundColor,
              w: +r.width.toFixed(1),
              h: +r.height.toFixed(1),
            };
          });
          return {
            hidden: strip.hasAttribute('hidden'),
            text,
            hasBrackets: /[\[\]]/.test(text),
            chips: chipData,
            overflowY: +(document.documentElement.scrollHeight - window.innerHeight).toFixed(1),
            overflowX: +(document.documentElement.scrollWidth - window.innerWidth).toFixed(1),
          };
        });
        t.equal(res.hidden, false, `[${t.viewport} ${label}] #s06-icon-strip visible on Visit 1`);
        t.equal(res.hasBrackets, false, `[${t.viewport} ${label}] zero literal '[' or ']' in #s06-icon-strip ("${res.text}")`);
        t.equal(res.chips.length, expectedCount, `[${t.viewport} ${label}] renders ${expectedCount} styled .veil-chip spans`);
        t.equal(
          res.chips.filter((c) => c.isVein).length,
          expectedVeinCount,
          `[${t.viewport} ${label}] Thermal Teal .veil-chip--vein count === ${expectedVeinCount}`,
        );
        for (const ch of res.chips) {
          t.expect(ch.borderWidth >= 1 && ch.w > 40 && ch.h >= 18, `[${t.viewport} ${label}] chip "${ch.text}" has visible dark-folio border & box (${ch.w}x${ch.h}, b=${ch.borderWidth})`);
        }
        t.expect(res.overflowY <= 1 && res.overflowX <= 1, `[${t.viewport} ${label}] 0 page overflow (y=${res.overflowY}, x=${res.overflowX})`);
        return res;
      };

      const qRes = await inspectStrip('quartz', 3, 2);
      t.expect(qRes.text.includes('Trace 3+ letters') && qRes.text.includes('2× Vein') && qRes.text.includes('3× Bridge'), `[${t.viewport} quartz] expected chip labels`);
      await t.shot(`w6-s4-04-s06-quartz-${t.viewport}`);

      // Toggle Pure Classic ON -> 2 chips (base + classic), zero Vein chips, zero brackets
      await t.page.click('#btn-s06-classic');
      await t.waitFrames(2);
      const cRes = await inspectStrip('classic', 2, 0);
      t.expect(cRes.text.includes('Trace 3+ letters') && cRes.text.includes('Clear Quartz Only'), `[${t.viewport} classic] expected Pure Classic chip labels`);
      t.equal(cRes.chips.filter((c) => c.isClassic).length, 1, `[${t.viewport} classic] renders .veil-chip--classic chip`);
      await t.shot(`w6-s4-04-s06-classic-${t.viewport}`);
    },
  },
  {
    name: 'w6-b06: W6-S4-05 Canvas 2.5D desktop desk prop sprites decode at >=320px (384x384) preserving CD-WF3-19 scale & subordinate contrast',
    viewports: ['desktop'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootSettled(t);
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'],
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.propSpritesLoaded === true, { timeout: WAIT_TIMEOUT });
      await t.waitFrames(3);

      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', 'Canvas 2.5D active');
      t.equal(rs.propSpritesLoaded, true, 'PROP_SPRITES_25D loaded');
      t.expect(rs.propSpriteSizes != null, 'propSpriteSizes exposed');
      for (const key of ['quartzCluster', 'brassLoupe', 'fieldJournal']) {
        const [w, h] = rs.propSpriteSizes[key] || [0, 0];
        t.expect(w >= 320 && h >= 320, `[W6-S4-05] ${key} decoded ${w}x${h} >= 320x320`);
      }
      // Preserve CD-WF3-19 real-world mm prop scales
      const pm = rs.propScaleMetrics;
      t.expect(Math.abs(pm.quartz.realWorldMm.width - 56.0) <= 0.15, `quartz width 56mm (${pm.quartz.realWorldMm.width})`);
      t.expect(Math.abs(pm.loupe.realWorldMm.lensDiameter - 20.0) <= 0.15, `loupe lens 20mm (${pm.loupe.realWorldMm.lensDiameter})`);
      t.expect(Math.abs(pm.notebook.realWorldMm.coverWidth - 70.0) <= 0.15, `notebook width 70mm (${pm.notebook.realWorldMm.coverWidth})`);
      t.equal(rs.shadowBlurCalls, 0, '0 shadowBlur calls');
      await t.shot('w6-s4-05-25d-desktop-1280');
    },
  },
];

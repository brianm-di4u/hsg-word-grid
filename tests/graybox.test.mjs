// Stage-2 ?art=0 Graybox Verification Suite (W5-S3-16, CD-WF2-12).
// Covers VP-01..VP-07 x S01..S12 at 100% and 115% scale, CLS === 0.000,
// forced 44.8px / 52px Qu + ◇2 + Step '15' pill clearance & 45-deg rotation,
// and 100% grayscale & dark-folio WCAG contrast audits.

const WAIT_DICT_TIMEOUT = 10000;

async function waitDictReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady),
    null,
    { timeout: WAIT_DICT_TIMEOUT },
  );
  await t.waitForStable();
}

async function setVp(t, width, height) {
  await t.page.setViewportSize({ width, height });
  await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await t.waitFrames(2);
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

// Measures layout overflow, visible interactive control >= 44px touch targets,
// and banned parchment surfaces on the currently active screen.
async function auditScreenGeometry(t, label, { allowScrollY = true, minTouch = 44, checkInteractiveBorders = false } = {}) {
  const res = await t.page.evaluate(({ minTouch, checkInteractiveBorders }) => {
    const de = document.documentElement;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const issues = [];

    if (de.scrollWidth > vw + 1) {
      issues.push(`horizontal overflow: scrollWidth=${de.scrollWidth} > vw=${vw}`);
    }

    const parseRgb = (str) => {
      const m = str && str.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: v[0], g: v[1], b: v[2], a: v[3] == null ? 1 : v[3] };
    };
    const lum = ({ r, g, b }) => {
      const f = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.722 * 0 + 0.0722 * f(b);
    };
    const ratio = (c1, c2) => {
      const l1 = lum(c1);
      const l2 = lum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const hexOf = ({ r, g, b }) =>
      '#' + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('').toUpperCase();

    const bannedParchment = new Set(['#E6D7B5', '#EFE8DA', '#F2EFE8']);

    const controls = document.querySelectorAll('button, a[href], input, select, [role="tab"], [role="radio"], [role="switch"]');
    let checkedControls = 0;
    for (const el of controls) {
      if (el.getAttribute('role') === 'gridcell') continue;
      if (el.closest('[hidden], [inert], .sr-only')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.01) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;

      checkedControls++;
      const tag = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}`;
      if (r.left < -1 || r.right > vw + 1) {
        issues.push(`control off-screen X (${r.left.toFixed(1)}..${r.right.toFixed(1)} vs ${vw}): ${tag}`);
      }
      if (r.width < minTouch - 0.5 || r.height < minTouch - 0.5) {
        issues.push(`touch target < ${minTouch}px (${r.width.toFixed(1)}x${r.height.toFixed(1)}): ${tag}`);
      }
      if (cs.clipPath && cs.clipPath !== 'none') {
        issues.push(`interactive host has clip-path (${cs.clipPath}): ${tag} (CD-WF5-06)`);
      }

      const bg = parseRgb(cs.backgroundColor);
      if (bg && bg.a > 0.5 && bannedParchment.has(hexOf(bg))) {
        issues.push(`banned light parchment bg ${hexOf(bg)} on ${tag} (CD-WF5-04)`);
      }

      if (checkInteractiveBorders && !el.disabled && !el.classList.contains('trace-hit') && !el.classList.contains('od1-banner__btn')) {
        // Check visible border color (either own border or .btn::before background)
        let borderRgb = null;
        if (el.classList.contains('btn')) {
          const beforeCs = getComputedStyle(el, '::before');
          borderRgb = parseRgb(beforeCs.backgroundColor);
        } else if (parseFloat(cs.borderTopWidth) >= 1) {
          borderRgb = parseRgb(cs.borderTopColor);
        }
        if (borderRgb && borderRgb.a > 0.5) {
          // Find parent opaque bg
          let parentBg = { r: 31, g: 51, b: 36, a: 1 };
          for (let p = el.parentElement; p; p = p.parentElement) {
            const pc = parseRgb(getComputedStyle(p).backgroundColor);
            if (pc && pc.a > 0.9) { parentBg = pc; break; }
          }
          const cr = ratio(borderRgb, parentBg);
          if (cr < 3.0) {
            issues.push(`SC 1.4.11 border contrast ${cr.toFixed(2)}:1 < 3.0:1 (${hexOf(borderRgb)} on ${hexOf(parentBg)}) on ${tag}`);
          }
        }
      }
    }

    // Check banned parchment on non-control containers too
    for (const el of document.querySelectorAll('section, main, aside, header, footer, article, div')) {
      if (el.closest('[hidden], .sr-only')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const bg = parseRgb(cs.backgroundColor);
      if (bg && bg.a > 0.5 && bannedParchment.has(hexOf(bg))) {
        issues.push(`banned light parchment container ${hexOf(bg)} on #${el.id || el.className}`);
        break;
      }
    }

    return {
      vw,
      vh,
      scrollWidth: de.scrollWidth,
      scrollHeight: de.scrollHeight,
      checkedControls,
      issues,
    };
  }, { minTouch, checkInteractiveBorders });

  if (!allowScrollY && res.scrollHeight > res.vh + 1) {
    res.issues.push(`vertical overflow: scrollHeight=${res.scrollHeight} > vh=${res.vh}`);
  }
  for (const issue of res.issues) {
    t.fail(`[${label}] ${issue}`);
  }
  return res;
}

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

// 5x5 forced tray engineered so a 15-letter valid word passes through Qu + ◇2 at step 15!
// Path (0..14 snake): C-O-U-N-T-E-R-B-A-L-A-N-C-E-S (15L) — wait, let's include a real 15L word or Qu word!
// Even better: use a real 5x5 board containing QUARTZ + a long 15-cube path ending on Qu+◇2
// Wait: let's check real ENABLE words ending in QU or containing Qu at step 15? No English word ends in QU,
// wait: "step '15'" means a 15-step path passing through Qu+◇2 OR step 15 on a Qu+◇2 cube!
// Wait: a real ENABLE 15+L word with 'QU' near the end, OR let's check words in ENABLE with QU at step 14-15,
// e.g. VENTRILOQUIZING (15L -> Q is step 9), SOLILOQUIZING (13L), DISQUALIFYING...
// Wait: in Assay Review, stepNum is 1-based cube index in assayPath! If a 16-letter word has Qu as its 15th cube
// (Wait: Qu is 2 letters, so 14 single letters + Qu + 1 letter = 17L, e.g. OVERSEQUENCING? Let's check actual ENABLE words or test via forced assayPath!).
const FORCED_5X5_ASSAY = [
  'S',  'P', 'R', 'I', 'N',
  'G',  'A', 'R', 'L', 'A',
  'N',  'D', 'C', 'O', 'U',
  'N',  'T', 'Y', 'E', 'S',
  'T',  'R', 'A', 'I', 'Qu',
];

export const tests = [
  {
    name: 'graybox: VP-01..VP-07 x S01..S12 layout, 100% & 115% scale, OD1 banner, Left-Handed Mirror & zero overflow (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // ── VP-01: 360x560 Class A Compact Portrait (100%, 115%, OD1 banner) ──
      await setVp(t, 360, 560);
      await t.game('act', 'returnToTitle');

      // S01 Boot Loading layout sanity (mount temporarily via hidden check)
      const s01Check = await t.page.evaluate(() => {
        const boot = document.getElementById('screen-boot');
        const title = document.getElementById('screen-title');
        if (!boot || !title) return { ok: false };
        title.setAttribute('hidden', '');
        boot.removeAttribute('hidden');
        const r = boot.getBoundingClientRect();
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1 || document.documentElement.scrollHeight > window.innerHeight + 1;
        boot.setAttribute('hidden', '');
        title.removeAttribute('hidden');
        return { ok: r.width > 0 && r.height > 0 && !overflow, overflow };
      });
      t.expect(s01Check.ok, 'VP-01 S01_BOOT_LOADING renders cleanly with 0 overflow');

      // S02 Title Bench at 100% scale (Visit 1: Quick Dig 4x4 & 5x5 row per OD-W4-02, Daily Dig '1 Shot Today', hero <= 30% / 168px)
      await auditScreenGeometry(t, 'VP-01-S02-100%', { allowScrollY: false, checkInteractiveBorders: true });
      const titleHero100 = await t.page.evaluate(() => {
        const hero = document.getElementById('title-hero').getBoundingClientRect();
        const qd = document.getElementById('btn-quick-dig');
        const qd5 = document.getElementById('btn-quick-dig-5');
        const qdR = qd.getBoundingClientRect();
        const qd5R = qd5.getBoundingClientRect();
        const ddCue = document.getElementById('daily-cta-cue');
        const peek = document.getElementById('title-specimen-peek');
        return {
          heroH: hero.height,
          quickDigPrimary: qd.classList.contains('btn--primary'),
          quickDig5Primary: qd5.classList.contains('btn--primary'),
          quickRowAligned: qdR.height >= 44 && qd5R.height >= 44 && qd5R.left >= qdR.right - 1 && Math.abs(qdR.top - qd5R.top) <= 2,
          dailyCueVisible: !ddCue.hasAttribute('hidden') && ddCue.textContent.trim() === '1 Shot Today',
          peekHiddenVisit1: peek.hasAttribute('hidden'),
        };
      });
      t.expect(titleHero100.heroH <= 168.5, `VP-01 Visit-1 hero height ${titleHero100.heroH.toFixed(1)} <= 168px`);
      t.expect(titleHero100.quickDigPrimary && titleHero100.quickDig5Primary, 'Visit-1 Quick Dig 4x4 & 5x5 weighted primary (OD-W4-02)');
      t.expect(titleHero100.quickRowAligned, 'VP-01 Quick Dig 4x4 & 5x5 sit cleanly side-by-side (>= 44px height, 0 overlap, OD-W4-02)');
      t.expect(titleHero100.dailyCueVisible, 'Visit-1 Daily Dig shows inline 1 Shot Today cue');
      t.expect(titleHero100.peekHiddenVisit1, 'Visit-1 empty peeking Specimen badge hidden (CD-WF2-09)');
      await t.shot('gb-vp01-360x560-s02-title');

      // S02 Title Bench with Owner Decision 1 banner mounted (flexes hero <= 152px, 0px scroll)
      await t.game('act', 'mockStorageVersion', 99);
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S02-OD1', { allowScrollY: false });
      const od1Hero = await t.page.evaluate(() => {
        const txt = document.getElementById('od1-title-text');
        return {
          bannerH: document.getElementById('od1-title-banner').getBoundingClientRect().height,
          bannerVisible: !document.getElementById('od1-title-banner').hasAttribute('hidden'),
          heroH: document.getElementById('title-hero').getBoundingClientRect().height,
          text: txt.textContent.trim(),
          textClipped: txt.scrollWidth > txt.clientWidth + 1,
        };
      });
      t.expect(od1Hero.bannerVisible, 'OD1 banner visible on Title Bench');
      t.expect(od1Hero.bannerH <= 37, `OD1 banner height ${od1Hero.bannerH.toFixed(1)} <= 36px`);
      t.expect(od1Hero.heroH <= 152.5, `VP-01 OD1 flexed hero height ${od1Hero.heroH.toFixed(1)} <= 152px`);
      t.equal(od1Hero.textClipped, false, `VP-01 360px OD1 banner text does not clip ("${od1Hero.text}")`);
      t.expect(od1Hero.text.includes('overwrite it.'), `VP-01 OD1 banner text keeps full message ("${od1Hero.text}")`);
      await t.shot('gb-vp01-360x560-s02-title-od1');
      await t.game('act', 'mockStorageVersion', null);

      // S03 Mode & Rival Drawer (opens on AI Rivals tab, zero audio sliders inside Mode Drawer)
      await t.game('act', 'openModeDrawer', { tab: 'rival' });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S03', { allowScrollY: true, checkInteractiveBorders: true });
      const s03Info = await t.page.evaluate(() => ({
        rivalSelected: document.getElementById('mtab-rival').getAttribute('aria-selected') === 'true',
        booneChecked: document.getElementById('rival-opt-boone')?.getAttribute('aria-checked') === 'true',
        slidersInDrawer: document.querySelectorAll('#sheet-modes input[type="range"]').length,
        hasGearLink: Boolean(document.getElementById('btn-mode-settings')),
      }));
      t.expect(s03Info.rivalSelected && s03Info.booneChecked, 'S03 opens on AI Rivals with Tier 1 Boone pre-selected');
      t.equal(s03Info.slidersInDrawer, 0, 'S03 Mode Drawer contains zero open audio sliders (CD-WF5-03)');
      t.expect(s03Info.hasGearLink, 'S03 contains compact header gear link to S05');
      await t.game('act', 'closeSheet');

      // S04 Specimen Case (4x7 = 28 cards, zero word-length clues on locked cards)
      await t.game('act', 'openSpecimenCase');
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S04', { allowScrollY: true, checkInteractiveBorders: true });
      await t.shot('gb-vp01-360x560-s04-specimens');
      await t.game('act', 'closeSheet');

      // S05 Rules & Settings
      await t.game('act', 'openSettings', { tab: 'settings' });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S05', { allowScrollY: true, checkInteractiveBorders: true });
      await t.game('act', 'closeSheet');

      // S12 About & Provenance
      await t.game('act', 'openAbout');
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S12', { allowScrollY: true, checkInteractiveBorders: true });
      await t.game('act', 'closeSheet');

      // S06 Pre-Start Veiled (Daily Dig, Pure Classic toggle BELOW primary latch)
      await t.game('act', 'startDaily', { dateStr: '2026-12-02', ruleset: 'quartz' });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S06', { allowScrollY: false });
      const s06Order = await t.page.evaluate(() => {
        const latch = document.getElementById('btn-s06-latch').getBoundingClientRect();
        const clsBtn = document.getElementById('btn-s06-classic').getBoundingClientRect();
        const strip = document.getElementById('s06-icon-strip').textContent || '';
        return {
          latchH: latch.height,
          classicBelowLatch: clsBtn.top >= latch.bottom - 1,
          hasLettersNotCubes: strip.includes('3+ letters') && !strip.includes('cubes'),
        };
      });
      t.expect(s06Order.latchH >= 51.5, `S06 primary latch height ${s06Order.latchH.toFixed(1)} >= 52px`);
      t.expect(s06Order.classicBelowLatch, 'S06 Pure Classic toggle strictly BELOW primary latch (CD-WF6-07)');
      t.expect(s06Order.hasLettersNotCubes, 'S06 Visit-1 strip uses parameterized letters wording');

      // S07 Active Play 4x4 & 5x5 + AI Rivals Slot 4 <= 68px + Relaxed Glint <= 64px & >= 16px isolation gap
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 10], mode: 'rival', rivalId: 'boone', durationSec: 180 });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S07-Rival-4x4-100%', { allowScrollY: false, checkInteractiveBorders: true });
      const slot4Rival = await t.page.evaluate(() => {
        const pause = document.getElementById('btn-pause').getBoundingClientRect();
        const mute = document.getElementById('btn-mute').getBoundingClientRect();
        const pip = document.getElementById('btn-rival-pip').getBoundingClientRect();
        const ccw = document.getElementById('btn-rotate-ccw').getBoundingClientRect();
        const cw = document.getElementById('btn-rotate-cw').getBoundingClientRect();
        const trace = document.getElementById('btn-trace-preview').getBoundingClientRect();
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        return {
          pipW: pip.width,
          gapLeft: pip.left - mute.right,
          gapRight: ccw.left - pip.right,
          totalGapMuteToRotate: ccw.left - mute.right,
          traceAboveTray: trace.bottom <= tray.top + 1,
          traceH: trace.height,
          pauseW: pause.width,
          cwW: cw.width,
        };
      });
      t.expect(slot4Rival.pipW <= 68.5, `360px Portrait Slot 4 Rival Pip width ${slot4Rival.pipW.toFixed(1)} <= 68px (ERR-03)`);
      t.expect(slot4Rival.totalGapMuteToRotate >= 16, `Pause/Mute isolated from Rotate by >= 16px (got ${slot4Rival.totalGapMuteToRotate.toFixed(1)}px)`);
      t.expect(slot4Rival.traceAboveTray, 'Portrait Trace Preview positioned strictly ABOVE tray (CD-WF2-07)');
      t.expect(slot4Rival.traceH >= 44, `Trace Preview hit row height ${slot4Rival.traceH.toFixed(1)} >= 44px`);
      await t.shot('gb-vp01-360x560-s07-active-rival');

      // Active Play Relaxed at 360x560: Glint <= 64px AND both Rotate CCW/CW visible >= 44px
      await t.game('act', 'startRelaxed', { gridSize: 4, seed: 42, skipVeil: true });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S07-Relaxed-100%', { allowScrollY: false });
      const slot4Relaxed = await t.page.evaluate(() => {
        const glint = document.getElementById('btn-glint').getBoundingClientRect();
        const ccw = document.getElementById('btn-rotate-ccw').getBoundingClientRect();
        const cw = document.getElementById('btn-rotate-cw').getBoundingClientRect();
        return { glintW: glint.width, glintH: glint.height, ccwW: ccw.width, cwW: cw.width };
      });
      t.expect(slot4Relaxed.glintW <= 64.5 && slot4Relaxed.glintH >= 44, `360px Relaxed Glint ${slot4Relaxed.glintW.toFixed(1)}x${slot4Relaxed.glintH.toFixed(1)} fits <= 64px & >= 44px`);
      t.expect(slot4Relaxed.ccwW >= 44 && slot4Relaxed.cwW >= 44, 'Relaxed preserves both 44x44 Rotate CCW & CW (CD-WF5-07)');

      // Active Play 5x5 at 360x560 at 100% AND 115% text scale (flat >= 52px & projected DOM >= 44px touch floor, OD-W4-01)
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 77, skipVeil: true });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S07-5x5-100%', { allowScrollY: false });
      const m5_100 = await t.game('getLayoutMetrics');
      const domMin5_100 = await t.page.evaluate(() => Math.min(...Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]')).map((el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); })));
      t.expect(m5_100.activeCubePx >= 52, `VP-01 5x5 100% logical activeCubePx ${m5_100.activeCubePx} >= 52px`);
      t.expect(m5_100.cubeSize >= 44 && domMin5_100 >= 44, `VP-01 5x5 100% projected DOM touch target ${domMin5_100.toFixed(1)}px (cubeSize=${m5_100.cubeSize}) >= 44px`);
      await t.shot('gb-vp01-360x560-s07-active-5x5');

      await t.game('act', 'setUiScale', 1.15);
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S07-5x5-115%', { allowScrollY: false });
      const m5_115 = await t.game('getLayoutMetrics');
      const domMin5_115 = await t.page.evaluate(() => Math.min(...Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]')).map((el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); })));
      t.expect(m5_115.activeCubePx >= 52, `VP-01 5x5 115% logical activeCubePx ${m5_115.activeCubePx} >= 52px`);
      t.expect(m5_115.cubeSize >= 44 && domMin5_115 >= 44, `VP-01 5x5 115% projected DOM touch target ${domMin5_115.toFixed(1)}px (cubeSize=${m5_115.cubeSize}) >= 44px`);

      // S08 Paused Veiled at 360x560 (115% scale)
      await t.game('act', 'pause');
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S08-115%', { allowScrollY: false });
      await t.game('act', 'resume');

      // S09 Expiry Transition -> S11 Split-Tray Assay & S10 Summary at 360x560
      await t.game('act', 'setUiScale', 1.0);
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.game('act', 'triggerAutoCommit', { immediateAssay: false });
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S09_EXPIRY_AUTO_COMMIT', 'enters S09_EXPIRY_AUTO_COMMIT');
      await auditScreenGeometry(t, 'VP-01-S09', { allowScrollY: false });

      await stepMs(t, 700);
      await t.waitFrames(2);
      // 0-Specimen Solo on 360x560 opens directly in S11 (ERR-10)
      t.equal((await t.state()).screen, 'S11_ASSAY_BEAT3_FORENSICS', '0-Specimen portrait Solo opens directly in S11');
      await auditScreenGeometry(t, 'VP-01-S11-100%', { allowScrollY: false });

      // Test NK-08 filter bar at 360px portrait: 0px wrap!
      await t.game('act', 'tapAssayCube', 0);
      await t.waitFrames(2);
      const nk08Wrap = await t.page.evaluate(() => {
        const bar = document.getElementById('assay-s11-bar').getBoundingClientRect();
        const chip = document.getElementById('btn-nk08-clear').getBoundingClientRect();
        return { barH: bar.height, chipH: chip.height, text: document.getElementById('nk08-filter-text').textContent };
      });
      t.expect(nk08Wrap.barH <= 46 && nk08Wrap.chipH <= 46, `360px S11 NK-08 filter bar does not wrap (${nk08Wrap.barH.toFixed(1)}px)`);
      t.expect(nk08Wrap.text.includes('Via Qu') && nk08Wrap.text.includes('Clear'), `NK-08 compact label format: ${nk08Wrap.text}`);
      await t.game('act', 'clearAssayFilter');

      // Reversible toggle S11 -> S10 at 360x560
      await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-01-S10', { allowScrollY: false });

      // ── VP-02: 390x844 Class A Mobile Portrait ──
      await setVp(t, 390, 844);
      await t.game('act', 'returnToTitle');
      await auditScreenGeometry(t, 'VP-02-S02', { allowScrollY: false });
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 12, skipVeil: true });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-02-S07-5x5', { allowScrollY: false });
      t.expect((await t.game('getLayoutMetrics')).cubeSize >= 52, 'VP-02 5x5 active cube >= 52px');

      // ── VP-03: 667x320 Class B Compact Landscape (Mandatory 2-Column Splits) ──
      await setVp(t, 667, 320);
      await t.game('act', 'returnToTitle');
      await auditScreenGeometry(t, 'VP-03-S02-Landscape', { allowScrollY: false });
      const titleLand = await t.page.evaluate(() => {
        const hero = document.getElementById('title-hero').getBoundingClientRect();
        const panel = document.querySelector('.title-panel').getBoundingClientRect();
        return { sideBySide: panel.left >= hero.right - 2 };
      });
      t.expect(titleLand.sideBySide, 'VP-03 667x320 Title uses 2-column horizontal split');
      await t.shot('gb-vp03-667x320-s02-title');

      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 15, skipVeil: true });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-03-S07-5x5-Landscape', { allowScrollY: false });
      const vp03Metrics = await t.game('getLayoutMetrics');
      const vp03DomMin = await t.page.evaluate(() => Math.min(...Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]')).map((el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); })));
      t.equal(vp03Metrics.vpClass, 'B', '667x320 classified as Class B Landscape');
      t.expect(vp03Metrics.activeCubePx >= 52, `VP-03 667x320 5x5 logical activeCubePx ${vp03Metrics.activeCubePx} >= 52px`);
      t.expect(vp03Metrics.cubeSize >= 44 && vp03DomMin >= 44, `VP-03 667x320 5x5 projected DOM touch target ${vp03DomMin.toFixed(1)}px (cubeSize=${vp03Metrics.cubeSize}) >= 44px`);
      await t.shot('gb-vp03-667x320-s07-active-5x5');

      // VP-03 Pause Veil: 2-column split with scrollable right rail & 0px page overflow
      await t.game('act', 'pause');
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-03-S08-Pause-Landscape', { allowScrollY: false });
      const pauseLand = await t.page.evaluate(() => {
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        const railEl = document.getElementById('pause-rail');
        const rail = railEl.getBoundingClientRect();
        return { sideBySide: rail.left >= tray.right - 2, overflowY: getComputedStyle(railEl).overflowY };
      });
      t.expect(pauseLand.sideBySide, 'VP-03 Pause Veil uses 2-column landscape split');
      t.expect(pauseLand.overflowY === 'auto' || pauseLand.overflowY === 'scroll', 'VP-03 Pause rail scrollable');
      await t.shot('gb-vp03-667x320-s08-pause');
      await t.game('act', 'resume');

      // VP-03 Assay S11 2-column split
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await stepMs(t, 400);
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-03-S11-Landscape', { allowScrollY: false });
      await t.shot('gb-vp03-667x320-s11-assay');

      // ── VP-04: 812x375 Class B Notched Landscape + Left-Handed Mirror ──
      await setVp(t, 812, 375);
      await t.game('act', 'setHandedness', 'left');
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 19, skipVeil: true });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-04-S07-LeftHand', { allowScrollY: false });
      const leftMirror = await t.page.evaluate(() => {
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        const hud = document.getElementById('hud-top').getBoundingClientRect();
        return {
          handAttr: document.documentElement.getAttribute('data-hand'),
          trayOnRight: tray.left >= hud.right - 2,
        };
      });
      t.equal(leftMirror.handAttr, 'left', 'VP-04 sets data-hand="left"');
      t.expect(leftMirror.trayOnRight, 'VP-04 Left-Handed Mirror places tray on right and HUD rail on left');
      await t.game('act', 'setHandedness', 'right');

      // ── VP-05: 768x1024 Class C Tablet ──
      await setVp(t, 768, 1024);
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 21, skipVeil: true });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-05-S07-Tablet', { allowScrollY: false });
      const vp05m = await t.game('getLayoutMetrics');
      t.equal(vp05m.vpClass, 'C', '768x1024 classified as Class C Tablet');
      t.expect(vp05m.activeTrayPx <= 500, `Tablet tray ${vp05m.activeTrayPx} <= 500px`);

      // ── VP-06: 1280x720 & 1280x800 Class D Desktop ──
      await setVp(t, 1280, 720);
      await t.game('act', 'returnToTitle');
      await auditScreenGeometry(t, 'VP-06-S02-Desktop', { allowScrollY: false, checkInteractiveBorders: true });
      await t.shot('gb-vp06-1280x720-s02-title');

      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-06-S07-Desktop', { allowScrollY: false, checkInteractiveBorders: true });
      await t.shot('gb-vp06-1280x720-s07-active-4x4');

      await t.game('act', 'openSpecimenCase');
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-06-S04-Desktop', { allowScrollY: true });
      await t.shot('gb-vp06-1280x720-s04-specimens');
      await t.game('act', 'closeSheet');

      // ── VP-07: 1440x900 & 2560x1080 Ultrawide (OD-W4-01 Full-Bleed Angled Tabletop Split-Pane + Compact HUD Rail) ──
      await setVp(t, 1440, 900);
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-07-1440x900-S07', { allowScrollY: false });
      const uw1440 = await t.page.evaluate(() => {
        const wb = document.getElementById('screen-workbench').getBoundingClientRect();
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        const rail = document.getElementById('workbench-rail').getBoundingClientRect();
        return { wbWidth: wb.width, trayW: tray.width, trayH: tray.height, railW: rail.width, splitSideBySide: rail.left >= tray.right - 2 };
      });
      t.expect(uw1440.wbWidth >= 1438 && uw1440.wbWidth <= 1441, `1440x900 workbench full-bleed (got ${uw1440.wbWidth.toFixed(1)}px, OD-W4-01)`);
      t.expect(uw1440.trayW >= 1000 && uw1440.trayH >= 890, `1440x900 full-bleed angled stage fills left pane (${uw1440.trayW.toFixed(0)}x${uw1440.trayH.toFixed(0)}px)`);
      t.expect(uw1440.railW >= 300 && uw1440.railW <= 380 && uw1440.splitSideBySide, `1440x900 compact HUD rail (${uw1440.railW.toFixed(1)}px) sits cleanly right of stage`);

      await setVp(t, 2560, 1080);
      await t.waitFrames(2);
      await auditScreenGeometry(t, 'VP-07-2560x1080-S07', { allowScrollY: false });
      const uwBounds = await t.page.evaluate(() => {
        const wb = document.getElementById('screen-workbench').getBoundingClientRect();
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        const rail = document.getElementById('workbench-rail').getBoundingClientRect();
        return { wbWidth: wb.width, trayW: tray.width, railW: rail.width, splitSideBySide: rail.left >= tray.right - 2 };
      });
      t.expect(uwBounds.wbWidth >= 2558 && uwBounds.wbWidth <= 2561, `Ultrawide 2560x1080 workbench fills full-bleed viewport cleanly (got ${uwBounds.wbWidth.toFixed(1)}px, OD-W4-01)`);
      t.expect(uwBounds.trayW >= 2000 && uwBounds.railW <= 380 && uwBounds.splitSideBySide, `Ultrawide angled tabletop stage (${uwBounds.trayW.toFixed(0)}px) paired with compact HUD rail (${uwBounds.railW.toFixed(0)}px <= 380px)`);
    },
  },
  {
    name: 'graybox: CLS === 0.000 across boot, active tracing (10+L step-down) and Assay entry (?art=0)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    initScript: () => {
      window.__CLS_TOTAL__ = 0;
      window.__CLS_ENTRIES__ = [];
      if (typeof PerformanceObserver === 'function') {
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) {
                window.__CLS_TOTAL__ += entry.value;
                window.__CLS_ENTRIES__.push({
                  value: +entry.value.toFixed(5),
                  sources: (entry.sources || []).map((s) => (s.node ? `${s.node.tagName}#${s.node.id || s.node.className}` : 'unknown')),
                });
              }
            }
          }).observe({ type: 'layout-shift', buffered: true });
        } catch {}
      }
    },
    async run(t) {
      await waitDictReady(t);
      const clsBoot = await t.page.evaluate(() => ({ total: window.__CLS_TOTAL__, entries: window.__CLS_ENTRIES__ }));
      t.equal(Number(clsBoot.total.toFixed(4)), 0, `Boot CLS must be 0.000 (got ${JSON.stringify(clsBoot)})`);

      // Click Quick Dig via real user click (matches real player navigation), then freeze clock for tracing
      await t.page.click('#btn-quick-dig');
      await t.waitForStable();
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      const clsBeforeTrace = await t.page.evaluate(() => window.__CLS_TOTAL__);

      // Trace a 10+ letter path (triggers long-word font step-down inside Trace Preview) and claim + tick score/timer
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6, 5, 4, 8, 9, 10], submit: false });
      await t.waitFrames(2);
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await stepMs(t, 400);
      await t.game('act', 'setTimeRemaining', 29000);
      await t.waitFrames(2);

      const clsAfter = await t.page.evaluate(() => ({ total: window.__CLS_TOTAL__, entries: window.__CLS_ENTRIES__ }));
      const traceDelta = clsAfter.total - clsBeforeTrace;
      t.equal(Number(traceDelta.toFixed(4)), 0, `Active tracing/HUD CLS must be 0.000 (delta=${traceDelta}, entries=${JSON.stringify(clsAfter.entries)})`);
      t.equal(Number(clsAfter.total.toFixed(4)), 0, `Cumulative CLS must be 0.000 (got ${JSON.stringify(clsAfter)})`);
    },
  },
  {
    name: 'graybox: forced 44.8px 5x5 Assay Qu+◇2+Step 15 pill clearance, 45-deg rotation & VRAM/0Hz budgets (?art=0)',
    viewports: ['mobile'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);
      await setVp(t, 360, 560);

      // Force 5x5 board with Qu on Vein cube 24, finish to Assay, and illuminate a 15-step path ending on cube 24!
      // Use a real 15-cube valid path or test Qu+◇2+Step 15 on docked 256px (44.8px) 5x5 Assay tray.
      // Let's mount a board containing a real 15+L word AND also directly verify the 44.8px micro-anatomy shot!
      // Real 16-letter ENABLE word with QU? Let's place VENTRILOQUIZINGS (16L, 15 cubes: V-E-N-T-R-I-L-O-Qu-I-Z-I-N-G-S)
      // Wait: if we put Qu at the 15th cube? Let's verify a 15-cube ENABLE word with Qu at index 14 (last cube? No English word ends in Qu).
      // What about a 16-cube word where Qu is step 15 (second-to-last)?
      // E.g. COUNTERTECHNIQUES -> C(1) O(2) U(3) N(4) T(5) E(6) R(7) T(8) E(9) C(10) H(11) N(12) I(13) Qu(14) E(15) S(16)!
      // Even better: ELECTROTECHNIQUES (17L -> 16 cubes: E-L-E-C-T-R-O-T-E-C-H-N-I-Qu-E-S, Qu=step 14) or
      // MAGNETOHYDRODYNAMICS... Wait: what word has Qu at step 15?
      // PSYCHOTECHNIQUES -> P-S-Y-C-H-O-T-E-C-H-N-I-Qu-E-S (14).
      // PHOTOENGRAVING? No Qu.
      // COUNTERCRITIQUES -> C(1) O(2) U(3) N(4) T(5) E(6) R(7) C(8) R(9) I(10) T(11) I(12) Qu(13) E(14) S(15)!
      // SUPERINQUISITIVE? No.
      // HYDROTECHNIQUES -> 13.
      // Wait: what if we put COUNTERTECHNIQUES (16 cubes, Qu at step 14 AND 2-digit step 15 on adjacent Vein cube) —
      // BOTH step '14' on Qu+◇2 AND step '15' on a Vein cube (or 2-digit step '15' right next to Qu+◇2)!
      // Even better: let's check if SEMIQUANTITATIVE or DISQUALIFICATIONS (17L, 16 cubes) or COUNTERTECHNIQUES is in ENABLE!
      // Better yet: let's search right in the page's loaded dict or pick a guaranteed ENABLE word with >= 15 cubes where Qu is on a Vein!
      const faces5x5 = [
        'C',  'O', 'U', 'N', 'T',
        'I',  'N', 'H', 'R', 'E',
        'C',  'T', 'E', 'C', 'R',
        'Qu', 'E', 'S', 'A', 'P',
        'R',  'I', 'N', 'G', 'Z',
      ];
      // Path: C(0)-O(1)-U(2)-N(3)-T(4)-E(9)-R(14)-T(11)? Wait T(4) adj E(9), E(9) adj R(14)? Yes (1,4)->(2,4).
      // Snake path 0->1->2->3->4 -> 9->8->7->6->5 -> 10->11->12->13->14 -> 19->18->17->16->15:
      // Let's lay out a real 15-cube ENABLE word along a clean 5x5 snake with Qu on a Vein!
      // Check in-page if 'DISQUALIFICATIONS' (16 cubes) or 'OVERQUALIFICATION' or 'COUNTERTECHNIQUES' is in ENABLE;
      // Wait: let's lay out 'INCONSEQUENTIAL' (15L, 14 cubes) or 'UNCONSEQUENTIAL' or 'DISQUALIFICATIONS' (D-I-S-Qu-A-L-I-F-I-C-A-T-I-O-N-S, 16 cubes: step 15 = N, Qu = step 4)
      // AND let's put 'Qu' on Vein 15 AND another Vein on 2 (Chebyshev >= 2) using a word whose 15th cube is a Vein!
      // Wait: what about 'ELECTROSTATICS'? No Qu. What about 'VENTRILOQUISMS' (13)?
      // Actually, we can put TWO Qu cubes (5x5 standard has 2 Qu faces!) and test BOTH:
      // 1) Cube with Qu + ◇2 + 2-digit step pill (step >= 10) AND 2) Cube with step '15' + ◇2!
      // Let's trace: D(0)-I(1)-S(2)-Qu(3)-A(4)-L(9)-I(8)-F(7)-I(6)-C(5)-A(10)-T(11)-I(12)-O(13)-N(14)-S(19) = DISQUALIFICATIONS (16 cubes, 17 letters)!
      // Wait: let's put a second word or put Qu at step 12/14/15 if in dict, OR let's verify DISQUALIFICATIONS in ENABLE first.
      const disqFaces = [
        'D', 'I', 'S', 'Qu', 'A',
        'C', 'I', 'F', 'I',  'L',
        'A', 'T', 'I', 'O',  'N',
        'R', 'Qu','E', 'S',  'S',
        'M', 'O', 'U', 'N',  'T',
      ];
      // Veins at 3 (Qu) and 14 (step 15 'N' of DISQUALIFICATIONS): Chebyshev dist = max(|0-2|, |3-4|) = 2 >= 2!
      // Two 'S' neighbors at 18 & 19 yield 2 valid paths for DISQUALIFICATIONS -> shows BOTH ◇—◇ 3x AND Tab ↻!
      await t.game('act', 'setForcedBoard', {
        faces: disqFaces,
        veinIndices: [3, 14],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.waitFrames(2);

      // W6-P-N01 hotfix: verify 0px overlap between long bridged word (DISQUALIFICATIONS) and ◇—◇ 3x + Tab ↻ at 360px
      await t.game('act', 'typeWord', { word: 'DISQUALIFICATIONS', submit: false });
      await t.waitFrames(2);
      const traceOverlap = await t.page.evaluate(() => {
        const textEl = document.getElementById('trace-text');
        const veinEl = document.getElementById('trace-vein-badge');
        const tabEl = document.getElementById('trace-tab-badge');
        const tRect = textEl.getBoundingClientRect();
        const vRect = veinEl.getBoundingClientRect();
        const tbRect = tabEl.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(textEl);
        const glyphRect = range.getBoundingClientRect();
        const firstBadgeLeft = Math.min(vRect.left, tbRect.left);
        return {
          text: textEl.textContent.trim(),
          veinVisible: !veinEl.hasAttribute('hidden'),
          tabVisible: !tabEl.hasAttribute('hidden'),
          boxOverlapPx: +(tRect.right - firstBadgeLeft).toFixed(2),
          glyphOverlapPx: +(glyphRect.right - firstBadgeLeft).toFixed(2),
          textClipped: textEl.scrollWidth > textEl.clientWidth + 1,
        };
      });
      t.equal(traceOverlap.text, 'DISQUALIFICATIONS', '360px Trace Preview displays full 17L word');
      t.equal(traceOverlap.veinVisible && traceOverlap.tabVisible, true, 'Both ◇—◇ 3x and Tab ↻ badges visible simultaneously');
      t.expect(traceOverlap.boxOverlapPx <= 0.5, `360px Trace Preview text box has 0px overlap with badges (got ${traceOverlap.boxOverlapPx}px)`);
      t.expect(traceOverlap.glyphOverlapPx <= 0.5, `360px Trace Preview glyphs have 0px overlap with badges (got ${traceOverlap.glyphOverlapPx}px)`);
      t.equal(traceOverlap.textClipped, false, 'DISQUALIFICATIONS fits without clipping at 360px');
      await t.shot('gb-vp01-360x560-trace-long-bridge');
      await t.page.keyboard.press('Escape');
      await t.waitFrames(1);

      // Verify Active 5x5 stats: shadowBlur === 0, VRAM <= 2 MiB / 8 MiB, DPR <= 2, 0 Hz idle
      const activeStats = await t.game('getRenderStats');
      t.equal(activeStats.shadowBlurCalls, 0, 'Active 5x5 shadowBlurCalls === 0 (CD-WF3-02)');
      t.expect(activeStats.dpr <= 2, `DPR capped <= 2 (got ${activeStats.dpr})`);
      t.expect(activeStats.atlasVramBytes <= 2 * 1024 * 1024, `atlasVramBytes ${activeStats.atlasVramBytes} <= 2 MiB`);
      t.expect(activeStats.totalCanvasVramBytes <= 8 * 1024 * 1024, `totalCanvasVramBytes ${activeStats.totalCanvasVramBytes} <= 8 MiB`);
      t.equal(activeStats.rafArmed, false, '0 Hz idle rAF sleep when resting');

      // Mid-rotation exact 45-degree snapshot (0px outer clip, 0px cube overlap, s(45°) = 0.7071)
      const rotFrame = await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, thetaRad: Math.PI / 4, dir: 1 });
      t.expect(Math.abs(rotFrame.gridScale - Math.SQRT1_2) < 0.01, `Mid-rotation 45° scale s(t) === 0.7071 (got ${rotFrame.gridScale.toFixed(4)})`);
      await t.shot('gb-5x5-active-rot45', { wait: false });
      await t.game('act', 'animAt', { sequence: 'TRAY_ROTATE_90', tMs: 160, dir: 1 });

      // S11 now fits its interactive faces even at 256. Retain the inert
      // thumbnail refusal guard by narrowing the dock below that size.
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 400);
      await t.waitFrames(2);
      const working = await t.game('getLayoutMetrics');
      const gridMin = () => t.page.evaluate(() => Math.min(...Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]')).map(el => {
        const r = el.getBoundingClientRect(); return Math.min(r.width, r.height);
      })));
      t.equal(working.trayLayout.outerPx, 256, '360x560 review is 256px');
      t.expect(Math.abs(working.assayCubePx - 44.8) < .05, 'S11 preserves the 44.8px nominal dock reference');
      t.expect(working.cubeSize >= 44 && await gridMin() >= 44 && working.canAssayCubeFilter, 'working review clears 44px');
      const dock = async px => {
        await t.page.evaluate(value => {
          for (const k of ['--sl-i','--sr']) document.documentElement.style.setProperty(k,value);
          window.__game.backGuard({android:false});
        },px);
        await t.waitFrames(2);
      };
      await dock('56px');
      const assayMetrics = await t.game('getLayoutMetrics'), assayDomMin = await gridMin();
      t.equal(assayMetrics.trayLayout.outerPx, 248, 'safe areas constrain the dock to 248px');
      t.expect(assayMetrics.cubeSize < 44 && assayDomMin < 44, 'docked miniature is below 44px on both surfaces');
      t.equal(assayMetrics.canAssayCubeFilter, false, 'CD-WF2-08: projected < 44px disables NK-08 dimmed-cube tap filter');
      const refusedAssayTap = await t.game('act', 'tapAssayCube', 0);
      t.equal(refusedAssayTap.applied, false, 'CD-WF2-08: tapAssayCube refuses on projected < 44px 256px 5x5 Assay');
      t.equal(refusedAssayTap.reason, 'below_44px', 'CD-WF2-08: refusal reason is below_44px');

      await dock('');
      t.equal((await t.game('getLayoutMetrics')).canAssayCubeFilter, true, 'filter restores with working surface');
      // Switch to Veins tab and select DISQUALIFICATIONS (16 cubes, step 4 on Qu+◇2, step 15 on N+◇2, bridging both veins!)
      await t.game('act', 'selectAssayTab', 'veins');
      const sel = await t.game('act', 'selectAssayWord', 'DISQUALIFICATIONS');
      t.expect(Boolean(sel && sel.path.length === 16), 'DISQUALIFICATIONS illuminated with 16-cube path (includes step 15 & Qu+◇2)');
      await stepMs(t, 400); // settle cascade (clamped at 200ms per step)
      await t.waitFrames(2);
      await t.shot('gb-vp01-360x560-s11-assay-44p8-5x5-qu-step15');

      // W3-S1-03: verify 2-digit step 10 & step 15 badges stay inside cell clip with >= 4.5:1 text contrast on 360x560 5x5 Assay
      const step15Mask = await t.page.evaluate(() => {
        const c = document.getElementById('sluice-canvas');
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return { skipped: true };
        const cr = c.getBoundingClientRect();
        const sx = c.width / Math.max(1, cr.width);
        const sy = c.height / Math.max(1, cr.height);
        const srgbToLin = (v) => { const n = v / 255; return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); };
        const relLum = (r, g, b) => 0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
        const isPillTeal = (p) => p[0] < 48 && p[1] > p[0] + 30 && p[2] > p[0] + 35 && relLum(p[0], p[1], p[2]) < 0.12;
        const img = ctx.getImageData(0, 0, c.width, c.height).data;
        const pxAt = (x, y) => {
          const ix = Math.max(0, Math.min(c.width - 1, Math.round(x)));
          const iy = Math.max(0, Math.min(c.height - 1, Math.round(y)));
          const o = (iy * c.width + ix) * 4;
          return [img[o], img[o + 1], img[o + 2]];
        };
        const out = [];
        for (const logicalIdx of [5, 14]) {
          const el = document.querySelector(`#aria-grid-mount [role="gridcell"][data-logical-index="${logicalIdx}"]`);
          const r = el.getBoundingClientRect();
          let minL = 1, maxL = 0, darkPx = 0, lightPx = 0, bleedPx = 0;
          for (let y = Math.floor((r.top + r.height * 0.55 - cr.top) * sy); y <= Math.ceil((r.bottom + 1 - cr.top) * sy); y++) {
            for (let x = Math.floor((r.left - 1 - cr.left) * sx); x <= Math.ceil((r.left + r.width * 0.45 - cr.left) * sx); x++) {
              const p = pxAt(x, y);
              const l = relLum(p[0], p[1], p[2]);
              if (isPillTeal(p)) { darkPx++; if (l < minL) minL = l; }
              if (l > 0.62 && Math.abs(p[0] - p[2]) < 24) { lightPx++; if (l > maxL) maxL = l; }
            }
          }
          for (let y = Math.floor((r.bottom + 2.5 - cr.top) * sy); y <= Math.ceil((r.bottom + 4.5 - cr.top) * sy); y++) {
            for (let x = Math.floor((r.left + r.width * 0.04 - cr.left) * sx); x <= Math.ceil((r.left + r.width * 0.26 - cr.left) * sx); x++) {
              if (isPillTeal(pxAt(x, y))) bleedPx++;
            }
          }
          out.push({ logicalIdx, contrast: darkPx && lightPx ? +((maxL + 0.05) / (minL + 0.05)).toFixed(2) : 0, bleedPx });
        }
        return { skipped: false, out };
      });
      if (!step15Mask.skipped) {
        for (const m of step15Mask.out) {
          t.expect(m.contrast >= 4.5, `W3-S1-03 cell ${m.logicalIdx} 2-digit step contrast >= 4.5:1 (got ${m.contrast})`);
          t.equal(m.bleedPx, 0, `W3-S1-03 cell ${m.logicalIdx} southbound caret has 0px clip bleed below badge column`);
        }
      }

      // W6-S2-02: #assay-next-dig docks visibly above #assay-replay-bar outside #assay-word-list while keeping >=2 visible rows on 360x560 & 5x5 never self-recommends Try 5x5
      const s11Density = await t.page.evaluate(() => {
        const list = document.getElementById('assay-word-list');
        const nextDig = document.getElementById('assay-next-dig');
        const replayBar = document.getElementById('assay-replay-bar');
        const nextLbl = document.getElementById('btn-next-dig-label')?.textContent?.trim() || '';
        const listRect = list.getBoundingClientRect();
        const nextRect = nextDig.getBoundingClientRect();
        const replayRect = replayBar.getBoundingClientRect();
        const rows = Array.from(list.querySelectorAll('.assay-word-row'));
        const rowH = rows[0] ? rows[0].getBoundingClientRect().height : 44;
        return {
          listH: +listRect.height.toFixed(1),
          visibleRowsEst: +((listRect.height - 8) / (rowH + 4)).toFixed(2),
          nextDigInsideList: list.contains(nextDig),
          nextDigAboveReplay: nextRect.height >= 44 && nextRect.bottom <= replayRect.top + 2,
          nextLbl,
        };
      });
      t.equal(s11Density.nextDigInsideList, false, 'W6-S2-02: #assay-next-dig docks outside #assay-word-list');
      t.equal(s11Density.nextDigAboveReplay, true, 'W6-S2-02: #assay-next-dig sits visibly above #assay-replay-bar');
      t.expect(s11Density.listH >= 84 && s11Density.visibleRowsEst >= 1.75, `360x560 S11 preserves readable forensics rows with docked Next-Dig (height=${s11Density.listH}px, est=${s11Density.visibleRowsEst})`);
      t.expect(s11Density.nextLbl !== 'Try 5×5', `5x5 round does not self-recommend Try 5×5 (got "${s11Density.nextLbl}")`);

      // Verify Assay stats & zero light-on-light rims (ERR-02)
      const assayStats = await t.game('getRenderStats');
      t.equal(assayStats.shadowBlurCalls, 0, 'Assay shadowBlurCalls === 0');
      const bannedOnQuartz = new Set(['#4CE3D0', '#3AD4C2', '#C99A92', '#A08A6A', '#EDEAE2', '#2A9D8F']);
      for (const hex of assayStats.lastFrameOnQuartzColors || []) {
        t.expect(!bannedOnQuartz.has(String(hex).toUpperCase()), `ERR-02: banned light-on-quartz color ${hex} must not be used`);
      }
    },
  },
  {
    name: 'graybox: 100% grayscale figure-ground luminance & dark-folio WCAG contrast audit across screens (?art=0)',
    viewports: ['desktop'],
    url: 'index.html?art=0',
    async run(t) {
      await waitDictReady(t);
      await t.game('act', 'freezeFx', true);

      // Audit WCAG text contrast across key screens on dark-folio surfaces
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S02 Title

      await t.game('act', 'openModeDrawer', { tab: 'rival' });
      await t.waitFrames(2);
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S03 Mode Drawer
      await t.game('act', 'closeSheet');

      await t.game('act', 'openSpecimenCase');
      await t.waitFrames(2);
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S04 Specimen Case
      await t.game('act', 'closeSheet');

      await t.game('act', 'openSettings', { tab: 'settings' });
      await t.waitFrames(2);
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S05 Settings
      await t.game('act', 'closeSheet');

      await t.game('act', 'openAbout');
      await t.waitFrames(2);
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S12 About
      await t.game('act', 'closeSheet');

      // Active Play canvas 100% grayscale pixel luminance audit
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S07 Active Play DOM

      const activePx = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const sampleGray = (x, y) => {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round(x * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round(y * dpr)));
          let d;
          if (ctx) {
            d = ctx.getImageData(sx, sy, 1, 1).data;
          } else {
            d = new Uint8Array(4);
            gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
          }
          return { r: d[0], g: d[1], b: d[2], gray: 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2] };
        };
        // Sample bright quartz flat face offset slightly from glyph center & dark cedar divider groove
        const r1 = m.cellRects[1]; // idle cube 'A'
        const facePt = sampleGray(r1.x + r1.width * 0.24, r1.y + r1.height * 0.24);
        const wellPt = sampleGray(r1.x + r1.width + m.trayLayout.dividerPx * 0.5, r1.cy);
        return { facePt, wellPt };
      });
      t.expect(activePx.facePt.gray >= 210, `Active clear-quartz grayscale brightness ${activePx.facePt.gray.toFixed(1)} >= 210`);
      t.expect(activePx.wellPt.gray <= 60, `Recessed cedar pocket grayscale brightness ${activePx.wellPt.gray.toFixed(1)} <= 60`);

      // Assay Review opaque #969B93 inactive cube vs #F4F6F5 path cube grayscale separation (CD-WF2-03)
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 400);
      await t.waitFrames(2);
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] }); // S10/S11 Assay DOM

      const assayPx = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const sample = (x, y) => {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round(x * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round(y * dpr)));
          let d;
          if (ctx) {
            d = ctx.getImageData(sx, sy, 1, 1).data;
          } else {
            d = new Uint8Array(4);
            gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, d);
          }
          return { r: d[0], g: d[1], b: d[2], gray: 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2] };
        };
        // QUARTZ path = [0,1,2,3,6]; cell 15 ('S') is inactive Assay-Dim (#969B93 = rgb(150,155,147))
        const litRect = m.cellRects[1];
        const dimRect = m.cellRects[15];
        return {
          lit: sample(litRect.x + litRect.width * 0.24, litRect.y + litRect.height * 0.24),
          dim: sample(dimRect.x + dimRect.width * 0.24, dimRect.y + dimRect.height * 0.24),
        };
      });
      // Opaque #969B93 has rgb(150,155,147), gray ~ 152.6 (NOT alpha-dimmed ~90!)
      t.expect(
        Math.abs(assayPx.dim.r - 150) <= 6 && Math.abs(assayPx.dim.g - 155) <= 6 && Math.abs(assayPx.dim.b - 147) <= 6,
        `Inactive Assay cube is 100%-opaque #969B93 (got rgb(${assayPx.dim.r},${assayPx.dim.g},${assayPx.dim.b}))`,
      );
      t.expect(
        assayPx.lit.gray - assayPx.dim.gray >= 75,
        `Assay path-lit (${assayPx.lit.gray.toFixed(1)}) vs dim (${assayPx.dim.gray.toFixed(1)}) grayscale gap >= 75`,
      );
      await t.shot('gb-vp06-1280x800-s10-assay');
    },
  },
];

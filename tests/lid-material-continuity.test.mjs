// Live Playwright browser verification for W3-B13 / W5-S2-06:
//   - qs-style-lid-material: Unified physical sluice lid & materials from invitation (S06)
//     through active play, rotation, Last Light, Pause (S08), and Assay review (S11),
//     with #veil-prestart housed cleanly in #workbench-rail (0px overlap with #tray-wrap),
//     synchronous opaque #tray-cover-mask safety layer, WCAG >= 4.5:1 / >= 3:1 legibility,
//     >= 44px controls (#btn-s06-latch >= 52px), Full & Reduced motion, and 320x568 / 568x320.
//   - qs-style-visual-budget: High 3D <= 32 MiB VRAM, Canvas25D <= 8 MiB, Atlas <= 2 MiB,
//     <= 90 draw calls, 0 shadowBlurCalls, 0 Hz idle rAF, 0 leaked cubes/ARIA, and file:// parity.

const WAIT_TIMEOUT = 15000;
const MIB = 1024 * 1024;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(
    () => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(),
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitFrames(2);
}

async function measureLidAndRailGeometry(t) {
  return t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const cRect = canvas.getBoundingClientRect();
    const trayEl = document.getElementById('tray-wrap');
    const tRect = trayEl.getBoundingClientRect();
    const preEl = document.getElementById('veil-prestart');
    const preRect = preEl && !preEl.hidden ? preEl.getBoundingClientRect() : null;
    const railEl = document.getElementById('workbench-rail');
    const maskEl = document.getElementById('tray-cover-mask');
    const rootEl = document.getElementById('app');
    const ctx2d = canvas.getContext('2d');
    const gl = ctx2d ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const scaleX = canvas.width / Math.max(1, cRect.width);
    const scaleY = canvas.height / Math.max(1, cRect.height);

    const m = window.__game.getLayoutMetrics?.();
    const cells = Array.isArray(m?.cellRects) && m.cellRects.length ? m.cellRects : null;
    let bx0, by0, bx1, by1;
    if (cells) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const r of cells) {
        if (r.x < minX) minX = r.x;
        if (r.y < minY) minY = r.y;
        if (r.x + r.width > maxX) maxX = r.x + r.width;
        if (r.y + r.height > maxY) maxY = r.y + r.height;
      }
      const padX = (maxX - minX) * 0.08;
      const padY = (maxY - minY) * 0.08;
      bx0 = Math.max(0, Math.floor((minX - padX) * scaleX));
      by0 = Math.max(0, Math.floor((minY - padY) * scaleY));
      bx1 = Math.min(canvas.width, Math.ceil((maxX + padX) * scaleX));
      by1 = Math.min(canvas.height, Math.ceil((maxY + padY) * scaleY));
    } else {
      const rx0 = Math.max(0, tRect.left - cRect.left);
      const ry0 = Math.max(0, tRect.top - cRect.top);
      bx0 = Math.max(0, Math.floor(rx0 * scaleX));
      by0 = Math.max(0, Math.floor(ry0 * scaleY));
      bx1 = Math.min(canvas.width, Math.ceil((rx0 + tRect.width) * scaleX));
      by1 = Math.min(canvas.height, Math.ceil((ry0 + tRect.height) * scaleY));
    }
    const bw = Math.max(8, bx1 - bx0);
    const bh = Math.max(8, by1 - by0);

    const readRegion = (x0, y0, w, h) => {
      const cx0 = Math.max(0, Math.min(canvas.width - 1, Math.floor(x0)));
      const cy0 = Math.max(0, Math.min(canvas.height - 1, Math.floor(y0)));
      const cw = Math.max(1, Math.min(canvas.width - cx0, Math.floor(w)));
      const ch = Math.max(1, Math.min(canvas.height - cy0, Math.floor(h)));
      if (ctx2d) {
        return { data: ctx2d.getImageData(cx0, cy0, cw, ch).data };
      }
      const buf = new Uint8Array(cw * ch * 4);
      gl.readPixels(cx0, canvas.height - cy0 - ch, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return { data: buf };
    };

    const srgbRelLuma = (r, g, b) => {
      const lin = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };

    const parseRgb = (cssColor) => {
      const mRgb = String(cssColor || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?/);
      if (!mRgb) return null;
      const a = mRgb[4] === undefined ? 1 : Number(mRgb[4]);
      return [Number(mRgb[1]), Number(mRgb[2]), Number(mRgb[3]), a];
    };
    const compositeOver = (fg, bg) => {
      if (!fg) return bg;
      const a = fg[3] ?? 1;
      if (a >= 0.99 || !bg) return [fg[0], fg[1], fg[2], 1];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };
    const contrastRatio = (c1, c2) => {
      if (!c1 || !c2) return 0;
      const l1 = srgbRelLuma(c1[0], c1[1], c1[2]);
      const l2 = srgbRelLuma(c2[0], c2[1], c2[2]);
      return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
    };

    const isDailyGate = window.__game.getState?.()?.screen === 'S06_PRE_START_VEILED';
    const lidReg = readRegion(bx0 + bw * 0.28, by0 + bh * 0.22, bw * 0.44, bh * (isDailyGate ? 0.42 : 0.50));
    let maxLidGray = 0;
    for (let i = 0; i < lidReg.data.length; i += 4) {
      const g = 0.299 * lidReg.data[i] + 0.587 * lidReg.data[i + 1] + 0.114 * lidReg.data[i + 2];
      if (g > maxLidGray) maxLidGray = g;
    }

    const compReg = readRegion(bx0 + bw * 0.34, by0 + bh * 0.28, bw * 0.32, bh * 0.30);
    const compLumas = [];
    for (let i = 0; i < compReg.data.length; i += 4) {
      compLumas.push(srgbRelLuma(compReg.data[i], compReg.data[i + 1], compReg.data[i + 2]));
    }
    compLumas.sort((a, b) => a - b);
    const pick = (arr, q) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor(arr.length * q)))];
    const compassContrast = +((pick(compLumas, 0.98) + 0.05) / (pick(compLumas, 0.08) + 0.05)).toFixed(2);

    const overlapArea = (a, b) => {
      if (!a || !b) return 0;
      const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return +(ox * oy).toFixed(1);
    };

    const btnLatch = document.getElementById('btn-s06-latch');
    const btnClassic = document.getElementById('btn-s06-classic');
    const btnBack = document.getElementById('btn-s06-back');
    const preTag = document.getElementById('s06-mode-tag');
    const latchRect = btnLatch && !btnLatch.hidden ? btnLatch.getBoundingClientRect() : null;
    const classicRect = btnClassic && !btnClassic.hidden ? btnClassic.getBoundingClientRect() : null;
    const backRect = btnBack && !btnBack.hidden ? btnBack.getBoundingClientRect() : null;

    const benchBase = [18, 30, 24, 1];
    const railBg = compositeOver(railEl ? parseRgb(getComputedStyle(railEl).backgroundColor) : null, benchBase);
    const tagBg = compositeOver(preTag ? parseRgb(getComputedStyle(preTag).backgroundColor) : null, railBg);
    const titleFg = preTag ? parseRgb(getComputedStyle(preTag).color) : null;
    const latchBg = compositeOver(btnLatch ? parseRgb(getComputedStyle(btnLatch).backgroundColor) : null, railBg);
    const latchFg = btnLatch ? parseRgb(getComputedStyle(btnLatch).color) : null;
    const classicBorder = btnClassic ? parseRgb(getComputedStyle(btnClassic).borderTopColor) : null;

    const rs = window.__game.getRenderStats();
    return {
      screen: window.__game.getState().screen,
      idle: window.__game.isIdle(),
      renderer: rs.renderer,
      lastFrameCubeDraws: rs.lastFrameCubeDraws ?? 0,
      cubesVisible: rs.cubesVisible ?? false,
      coverMaskState: rs.coverMaskState,
      coverMaskActive: rs.coverMaskActive,
      coverMaskTransitions: rs.coverMaskTransitions ?? 0,
      dataCoverMask: rootEl?.dataset?.coverMask || '',
      maskHidden: Boolean(maskEl?.hidden),
      maskBg: maskEl ? getComputedStyle(maskEl).backgroundColor : '',
      ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      prestartInRail: Boolean(preEl && railEl && railEl.contains(preEl)),
      prestartTrayOverlapPx2: overlapArea(preRect, tRect),
      trayRect: {
        left: +tRect.left.toFixed(1),
        top: +tRect.top.toFixed(1),
        width: +tRect.width.toFixed(1),
        height: +tRect.height.toFixed(1),
      },
      docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      maxLidGray: +maxLidGray.toFixed(1),
      compassContrast,
      latchHeight: latchRect ? +latchRect.height.toFixed(1) : 0,
      classicHeight: classicRect ? +classicRect.height.toFixed(1) : 0,
      backHeight: backRect ? +backRect.height.toFixed(1) : 0,
      classicBelowLatch: Boolean(latchRect && classicRect && classicRect.top >= latchRect.bottom - 0.5),
      titleContrast: contrastRatio(titleFg, tagBg),
      latchTextContrast: contrastRatio(latchFg, latchBg),
      classicEdgeContrast: contrastRatio(classicBorder, railBg),
      rs,
    };
  });
}

export const tests = [
  {
    name: 'lid-material-continuity: W5-S2-06 2.5D unified lid S06->play->rot->Last-Light->S08->S11, rail separation, opaque safety mask & 320px/landscape',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitReady(t);
      if (t.viewport === 'desktop') {
        await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.propSpritesLoaded === true, { timeout: WAIT_TIMEOUT });
      }

      // 1. Invitation Daily Cover (S06_PRE_START_VEILED) — unobstructed physical cedar lid + rail-hosted controls
      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-25', openSluice: false });
      await t.waitFrames(2);
      const s06 = await measureLidAndRailGeometry(t);

      t.equal(s06.screen, 'S06_PRE_START_VEILED', `[2.5D ${t.viewport}] Daily gate is S06_PRE_START_VEILED`);
      t.equal(s06.prestartInRail, true, `[2.5D ${t.viewport}] #veil-prestart is hosted inside #workbench-rail`);
      t.equal(s06.prestartTrayOverlapPx2, 0, `[2.5D ${t.viewport}] #veil-prestart has 0px overlap with #tray-wrap`);
      t.equal(s06.lastFrameCubeDraws, 0, `[2.5D ${t.viewport}] S06 renders 0 cubes`);
      t.equal(s06.cubesVisible, false, `[2.5D ${t.viewport}] S06 cubesVisible === false`);
      t.equal(s06.ariaCells, 0, `[2.5D ${t.viewport}] S06 exposes 0 ARIA gridcells`);
      t.equal(s06.coverMaskState, 'rendered', `[2.5D ${t.viewport}] S06 coverMaskState === rendered`);
      t.equal(s06.coverMaskActive, false, `[2.5D ${t.viewport}] S06 coverMaskActive === false after verified cover`);
      t.equal(s06.maskHidden, true, `[2.5D ${t.viewport}] #tray-cover-mask hidden once verified lid rendered`);
      t.equal(s06.idle, true, `[2.5D ${t.viewport}] S06 settles to 0 Hz idle rAF`);
      t.expect(s06.maxLidGray < 120, `[2.5D ${t.viewport}] S06 lid stays low-key < 120 gray (got ${s06.maxLidGray})`);
      t.expect(s06.compassContrast >= 2.0, `[2.5D ${t.viewport}] S06 compass medallion separates >= 2.0:1 (got ${s06.compassContrast}:1)`);
      t.expect(s06.latchHeight >= 51.5, `[2.5D ${t.viewport}] #btn-s06-latch >= 52px (got ${s06.latchHeight}px)`);
      t.expect(s06.classicHeight >= 43.5, `[2.5D ${t.viewport}] #btn-s06-classic >= 44px (got ${s06.classicHeight}px)`);
      t.expect(s06.backHeight >= 43.5, `[2.5D ${t.viewport}] #btn-s06-back >= 44px (got ${s06.backHeight}px)`);
      t.equal(s06.classicBelowLatch, true, `[2.5D ${t.viewport}] CD-WF6-07: #btn-s06-classic sits strictly below #btn-s06-latch`);
      t.expect(s06.docOverflowX <= 1, `[2.5D ${t.viewport}] S06 has zero horizontal overflow (got ${s06.docOverflowX})`);
      t.expect(s06.titleContrast >= 4.5, `[2.5D ${t.viewport}] S06 title text contrast >= 4.5:1 (got ${s06.titleContrast}:1)`);
      t.expect(s06.latchTextContrast >= 4.5, `[2.5D ${t.viewport}] S06 primary latch contrast >= 4.5:1 (got ${s06.latchTextContrast}:1)`);
      t.expect(s06.classicEdgeContrast >= 3.0, `[2.5D ${t.viewport}] S06 secondary button edge >= 3.0:1 (got ${s06.classicEdgeContrast}:1)`);
      t.expect(s06.rs.totalCanvasVramBytes <= 8 * MIB, `[2.5D ${t.viewport}] Canvas VRAM <= 8 MiB (got ${(s06.rs.totalCanvasVramBytes / MIB).toFixed(2)} MiB)`);
      t.expect(s06.rs.atlasVramBytes <= 2 * MIB, `[2.5D ${t.viewport}] Atlas VRAM <= 2 MiB (got ${(s06.rs.atlasVramBytes / MIB).toFixed(2)} MiB)`);
      t.equal(s06.rs.shadowBlurCalls ?? 0, 0, `[2.5D ${t.viewport}] 0 shadowBlurCalls`);
      await t.shot(`w5-s2-06-25d-daily-${t.viewport}`, { wait: false });

      // 2. Resize & hand-mirror stress while covered on S06
      const origVp = t.page.viewportSize();
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(3);
        const m320 = await measureLidAndRailGeometry(t);
        t.equal(m320.prestartTrayOverlapPx2, 0, '[2.5D 320x568] S06 rail and lid never overlap');
        t.equal(m320.lastFrameCubeDraws, 0, '[2.5D 320x568] 0 cube draws on compact portrait');
        t.equal(m320.ariaCells, 0, '[2.5D 320x568] 0 ARIA cells on compact portrait');
        t.expect(m320.docOverflowX <= 1, `[2.5D 320x568] zero horizontal overflow (got ${m320.docOverflowX})`);
        await t.shot('w5-s2-06-25d-daily-320', { wait: false });

        await t.page.setViewportSize({ width: 568, height: 320 });
        await t.waitFrames(3);
        const mLand = await measureLidAndRailGeometry(t);
        t.equal(mLand.prestartTrayOverlapPx2, 0, '[2.5D 568x320] S06 compact landscape rail and lid never overlap');
        t.equal(mLand.lastFrameCubeDraws, 0, '[2.5D 568x320] 0 cube draws on compact landscape');
        t.equal(mLand.ariaCells, 0, '[2.5D 568x320] 0 ARIA cells on compact landscape');
        t.expect(mLand.docOverflowX <= 1, `[2.5D 568x320] zero horizontal overflow (got ${mLand.docOverflowX})`);
      } else {
        await t.page.setViewportSize({ width: 960, height: 720 });
        await t.waitFrames(3);
        const d960 = await measureLidAndRailGeometry(t);
        t.equal(d960.prestartTrayOverlapPx2, 0, '[2.5D 960x720] S06 rail and lid never overlap');
        t.equal(d960.lastFrameCubeDraws, 0, '[2.5D 960x720] 0 cube draws');
        t.equal(d960.ariaCells, 0, '[2.5D 960x720] 0 ARIA cells');
      }
      await t.page.setViewportSize(origVp);
      await t.waitFrames(3);

      // 3. Full-motion reveal -> tumble settlement -> selection -> 90° turn -> Last Light -> Pause (S08)
      await t.game('act', 'setMotion', 'full');
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => window.__game?.getState?.()?.screen === 'S07_ACTIVE_PLAY', { timeout: 6000 });
      await t.page.waitForFunction(() => window.__game?.getState?.()?.tumbleActive === false && window.__game?.isIdle?.(), { timeout: 6000 });

      // Load deterministic board, claim QUARTZ, rotate 90°, enter Last Light, then Pause
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 707,
      });
      await t.waitFrames(2);
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.game('act', 'rotate', 1);
      await t.page.waitForFunction(() => window.__game?.getState?.()?.rotation === 1 && window.__game?.isIdle?.(), { timeout: 4000 });
      await t.game('act', 'setTimeRemaining', 15000);
      await t.waitFrames(2);
      await t.game('act', 'pause');
      await t.page.waitForFunction(() => window.__game?.isIdle?.() === true, { timeout: 3000 });

      const s08 = await measureLidAndRailGeometry(t);
      t.equal(s08.screen, 'S08_PAUSED_VEILED', `[2.5D ${t.viewport}] Pause enters S08_PAUSED_VEILED`);
      t.equal(s08.lastFrameCubeDraws, 0, `[2.5D ${t.viewport}] S08 renders 0 cubes`);
      t.equal(s08.ariaCells, 0, `[2.5D ${t.viewport}] S08 exposes 0 ARIA gridcells`);
      t.equal(s08.coverMaskState, 'rendered', `[2.5D ${t.viewport}] S08 coverMaskState === rendered`);
      t.equal(s08.idle, true, `[2.5D ${t.viewport}] S08 settles to 0 Hz idle rAF`);
      t.expect(Math.abs(s08.trayRect.width - s06.trayRect.width) <= 2, `[2.5D ${t.viewport}] S06 & S08 share identical #tray-wrap width (S06=${s06.trayRect.width}, S08=${s08.trayRect.width})`);
      t.expect(Math.abs(s08.trayRect.height - s06.trayRect.height) <= 2, `[2.5D ${t.viewport}] S06 & S08 share identical #tray-wrap height (S06=${s06.trayRect.height}, S08=${s08.trayRect.height})`);
      t.expect(s08.maxLidGray < 120, `[2.5D ${t.viewport}] S08 lid stays low-key < 120 gray (got ${s08.maxLidGray})`);
      t.expect(s08.compassContrast >= 2.0, `[2.5D ${t.viewport}] S08 compass medallion separates >= 2.0:1 (got ${s08.compassContrast}:1)`);
      await t.shot(`w5-s2-06-25d-pause-${t.viewport}`, { wait: false });

      // 4. Synchronous opaque #tray-cover-mask fallback while document.hidden === true
      const hiddenSnap = await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        const mask = document.getElementById('tray-cover-mask');
        const rs = window.__game.getRenderStats();
        const out = {
          coverMaskState: rs.coverMaskState,
          coverMaskActive: rs.coverMaskActive,
          dataCoverMask: document.getElementById('app')?.dataset?.coverMask || '',
          maskHidden: Boolean(mask?.hidden),
          maskBg: mask ? getComputedStyle(mask).backgroundColor : '',
          ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
        };
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
        return out;
      });
      await t.waitFrames(2);
      const afterVisible = await t.page.evaluate(() => ({
        rs: window.__game.getRenderStats(),
        maskHidden: Boolean(document.getElementById('tray-cover-mask')?.hidden),
      }));
      t.equal(hiddenSnap.coverMaskState, 'opaque', `[2.5D ${t.viewport}] hidden tab raises synchronous opaque #tray-cover-mask`);
      t.equal(hiddenSnap.coverMaskActive, true, `[2.5D ${t.viewport}] hidden tab coverMaskActive === true`);
      t.equal(hiddenSnap.dataCoverMask, 'opaque', `[2.5D ${t.viewport}] hidden tab sets data-cover-mask="opaque"`);
      t.equal(hiddenSnap.maskHidden, false, `[2.5D ${t.viewport}] #tray-cover-mask visible while hidden`);
      t.equal(hiddenSnap.maskBg, 'rgb(44, 33, 25)', `[2.5D ${t.viewport}] #tray-cover-mask uses low-key cedar shadow #2C2119`);
      t.equal(hiddenSnap.ariaCells, 0, `[2.5D ${t.viewport}] 0 ARIA gridcells under opaque mask`);
      t.equal(afterVisible.rs.coverMaskState, 'rendered', `[2.5D ${t.viewport}] visibility restore hands back to verified rendered lid`);
      t.equal(afterVisible.maskHidden, true, `[2.5D ${t.viewport}] #tray-cover-mask hides after verified cover redraw`);

      // 5. Resume -> Finish to Assay review (S11) -> verify clean review continuity + Reduced motion Daily reveal
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.score, 19, `[2.5D ${t.viewport}] Resume preserves 19-pt ledger`);
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.page.waitForFunction(
        () => ['S10_ASSAY_BEAT1_2_SUMMARY', 'S11_ASSAY_BEAT3_FORENSICS'].includes(window.__game?.getState?.()?.screen),
        null,
        { timeout: 6000 },
      );
      const assaySnap = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        score: window.__game.getState().score,
      }));
      t.expect(['S10_ASSAY_BEAT1_2_SUMMARY', 'S11_ASSAY_BEAT3_FORENSICS'].includes(assaySnap.screen), `[2.5D ${t.viewport}] Review opens cleanly (${assaySnap.screen})`);
      t.equal(assaySnap.score, 19, `[2.5D ${t.viewport}] Review preserves exact 19-pt score`);
      t.expect(assaySnap.overflowX <= 1, `[2.5D ${t.viewport}] Review has zero horizontal overflow (got ${assaySnap.overflowX})`);

      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-26', openSluice: false });
      await t.waitFrames(2);
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => window.__game?.getState?.()?.screen === 'S07_ACTIVE_PLAY' && window.__game?.isIdle?.(), { timeout: 4000 });
      const redState = await t.state();
      t.equal(redState.tumbleActive, false, `[2.5D ${t.viewport}] Reduced motion Daily reveal settles immediately`);
    },
  },
  {
    name: 'lid-material-continuity: W5-S2-06 WebGL 3D unobstructed Daily & Pause lid, live quality swap safety mask & VRAM/draw-call budget',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=high',
    async run(t) {
      await waitReady(t);
      const bootMode = await t.page.evaluate(() => window.__game?.getRenderStats?.()?.renderer);
      t.equal(bootMode, 'webgl3d', `[3D ${t.viewport}] Active renderer is webgl3d`);

      // 1. Covered Daily (S06_PRE_START_VEILED) on WebGL 3D High
      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-25', openSluice: false });
      await t.waitFrames(3);
      const s06 = await measureLidAndRailGeometry(t);

      t.equal(s06.prestartInRail, true, `[3D ${t.viewport}] #veil-prestart hosted in #workbench-rail`);
      t.equal(s06.prestartTrayOverlapPx2, 0, `[3D ${t.viewport}] 0px overlap between #veil-prestart and #tray-wrap`);
      t.equal(s06.lastFrameCubeDraws, 0, `[3D ${t.viewport}] S06 draws 0 cubes`);
      t.equal(s06.ariaCells, 0, `[3D ${t.viewport}] S06 exposes 0 ARIA gridcells`);
      t.equal(s06.coverMaskState, 'rendered', `[3D ${t.viewport}] S06 coverMaskState === rendered`);
      t.equal(s06.idle, true, `[3D ${t.viewport}] S06 settles to 0 Hz idle rAF`);
      t.expect(s06.maxLidGray < 120, `[3D ${t.viewport}] S06 3D cedar lid stays low-key < 120 (got ${s06.maxLidGray})`);
      t.expect(s06.compassContrast >= 1.5, `[3D ${t.viewport}] S06 3D compass separates >= 1.5:1 (got ${s06.compassContrast}:1)`);
      t.expect(s06.rs.drawCalls <= 90, `[3D ${t.viewport}] S06 drawCalls <= 90 (got ${s06.rs.drawCalls})`);
      t.expect(s06.rs.estimatedTotalGpuVramBytes <= 32 * MIB, `[3D ${t.viewport}] High 3D GPU VRAM <= 32 MiB (got ${(s06.rs.estimatedTotalGpuVramBytes / MIB).toFixed(2)} MiB)`);
      t.expect(s06.rs.atlasVramBytes <= 2 * MIB, `[3D ${t.viewport}] High 3D Atlas <= 2 MiB (got ${(s06.rs.atlasVramBytes / MIB).toFixed(2)} MiB)`);
      await t.shot(`w5-s2-06-3d-daily-${t.viewport}`, { wait: false });

      // 2. Live quality swap while covered (high -> 25d -> high): opaque safety mask guards transition, 0 cubes leaked
      const transBefore = s06.coverMaskTransitions;
      await t.game('act', 'setGraphicsQuality', '25d');
      await t.waitFrames(2);
      const mid25d = await t.page.evaluate(() => ({
        rs: window.__game.getRenderStats(),
        ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      }));
      t.equal(mid25d.rs.renderer, 'canvas25d', `[3D ${t.viewport}] quality=25d switches cleanly to canvas25d while covered`);
      t.equal(mid25d.rs.lastFrameCubeDraws, 0, `[3D ${t.viewport}] 0 cube draws after swap to 25d`);
      t.equal(mid25d.ariaCells, 0, `[3D ${t.viewport}] 0 ARIA gridcells after swap to 25d`);
      t.equal(mid25d.rs.coverMaskState, 'rendered', `[3D ${t.viewport}] coverMaskState returns to rendered on 25d`);
      t.expect(mid25d.rs.totalCanvasVramBytes <= 8 * MIB, `[3D ${t.viewport}] 2.5D Canvas VRAM <= 8 MiB (got ${(mid25d.rs.totalCanvasVramBytes / MIB).toFixed(2)} MiB)`);
      t.expect(mid25d.rs.coverMaskTransitions > transBefore, `[3D ${t.viewport}] coverMaskTransitions incremented (${transBefore} -> ${mid25d.rs.coverMaskTransitions})`);

      await t.game('act', 'setGraphicsQuality', 'high');
      await t.waitFrames(3);
      const back3d = await t.page.evaluate(() => ({
        rs: window.__game.getRenderStats(),
        ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      }));
      t.equal(back3d.rs.renderer, 'webgl3d', `[3D ${t.viewport}] quality=high restores webgl3d cleanly while covered`);
      t.equal(back3d.rs.lastFrameCubeDraws, 0, `[3D ${t.viewport}] 0 cube draws after swap back to high`);
      t.equal(back3d.ariaCells, 0, `[3D ${t.viewport}] 0 ARIA gridcells after swap back to high`);
      t.equal(back3d.rs.coverMaskState, 'rendered', `[3D ${t.viewport}] coverMaskState returns to rendered on webgl3d`);

      // 3. Open sluice (reduced motion) -> Pause (S08_PAUSED_VEILED) -> exact S06/S08 stage geometry parity
      await t.game('act', 'setMotion', 'reduced');
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => window.__game?.getState?.()?.screen === 'S07_ACTIVE_PLAY', { timeout: 6000 });
      await t.waitFrames(2);
      await t.game('act', 'pause');
      await t.waitFrames(3);

      const s08 = await measureLidAndRailGeometry(t);
      t.equal(s08.screen, 'S08_PAUSED_VEILED', `[3D ${t.viewport}] Pause enters S08_PAUSED_VEILED`);
      t.equal(s08.lastFrameCubeDraws, 0, `[3D ${t.viewport}] S08 draws 0 cubes`);
      t.equal(s08.ariaCells, 0, `[3D ${t.viewport}] S08 exposes 0 ARIA gridcells`);
      t.equal(s08.coverMaskState, 'rendered', `[3D ${t.viewport}] S08 coverMaskState === rendered`);
      t.equal(s08.idle, true, `[3D ${t.viewport}] S08 settles to 0 Hz idle rAF`);
      t.expect(Math.abs(s08.trayRect.width - s06.trayRect.width) <= 2, `[3D ${t.viewport}] S06 & S08 share identical #tray-wrap width (S06=${s06.trayRect.width}, S08=${s08.trayRect.width})`);
      t.expect(Math.abs(s08.trayRect.height - s06.trayRect.height) <= 2, `[3D ${t.viewport}] S06 & S08 share identical #tray-wrap height (S06=${s06.trayRect.height}, S08=${s08.trayRect.height})`);
      t.expect(s08.rs.drawCalls <= 90, `[3D ${t.viewport}] S08 drawCalls <= 90 (got ${s08.rs.drawCalls})`);
      await t.shot(`w5-s2-06-3d-pause-${t.viewport}`, { wait: false });
    },
  },
  {
    name: 'lid-material-continuity: W5-S2-06 file:// parity across Daily S06 and Pause S08 with 0 errors and 0 cube leaks',
    viewports: ['desktop'],
    url: 'index.html?quality=25d',
    fileUrl: true,
    async run(t) {
      await waitReady(t);
      const proto = await t.page.evaluate(() => window.location.protocol);
      t.equal(proto, 'file:', '[file://] runs under true file: protocol');

      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-25', openSluice: false });
      await t.waitFrames(2);
      const s06 = await measureLidAndRailGeometry(t);
      t.equal(s06.prestartInRail, true, '[file://] #veil-prestart hosted in #workbench-rail');
      t.equal(s06.prestartTrayOverlapPx2, 0, '[file://] 0px overlap between #veil-prestart and #tray-wrap');
      t.equal(s06.lastFrameCubeDraws, 0, '[file://] S06 draws 0 cubes');
      t.equal(s06.ariaCells, 0, '[file://] S06 exposes 0 ARIA gridcells');
      t.equal(s06.coverMaskState, 'rendered', '[file://] S06 coverMaskState === rendered');
      t.expect(s06.maxLidGray < 120, `[file://] S06 lid maxLidGray < 120 (got ${s06.maxLidGray})`);

      await t.game('act', 'setMotion', 'reduced');
      await t.page.click('#btn-s06-latch');
      await t.page.waitForFunction(() => window.__game?.getState?.()?.screen === 'S07_ACTIVE_PLAY', { timeout: 6000 });
      await t.game('act', 'pause');
      await t.waitFrames(2);
      const s08 = await measureLidAndRailGeometry(t);
      t.equal(s08.lastFrameCubeDraws, 0, '[file://] S08 draws 0 cubes');
      t.equal(s08.ariaCells, 0, '[file://] S08 exposes 0 ARIA gridcells');
      t.equal(s08.coverMaskState, 'rendered', '[file://] S08 coverMaskState === rendered');
      t.expect(Math.abs(s08.trayRect.width - s06.trayRect.width) <= 2, `[file://] S06 & S08 share #tray-wrap width (${s06.trayRect.width} vs ${s08.trayRect.width})`);
    },
  },
];

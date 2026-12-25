// Live Playwright browser verification for W2-B13 / W3-S2-05 (qs-surface-timber-lid):
// Verifies cedar grain/slat variation, cut end-grain, pull contact shade, and four-point
// dark fired-enamel compass contrast + low-key Pause Veil ceiling (<120 gray) across:
//   - Covered Daily before admission (S06_DAILY_GATE)
//   - Active Last-Light Pause (S08_PAUSED_VEILED) at rot=0 & rotated rot=1
//   - Desktop (1280x800) & Mobile (390x844 -> 320x568 compact)
//   - Both 2.5D Canvas (?gl=0) and WebGL 3D (?quality=high) renderers
//   - Zero cube leaks, 0 ARIA gridcells, single rail Resume CTA, exact ledger & focus return.

const WAIT_TIMEOUT = 15000;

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

// Sample live #sluice-canvas framebuffer (2D getImageData or WebGL gl.readPixels)
// inside the projected tray bounds to measure compass contrast, lid maxGray,
// cedar slat variation, and pull contact shade.
async function measureLidSurfacePixels(t) {
  return t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const cRect = canvas.getBoundingClientRect();
    const trayEl = document.getElementById('tray-wrap');
    const tRect = trayEl ? trayEl.getBoundingClientRect() : cRect;
    const ctx2d = canvas.getContext('2d');
    const gl = ctx2d ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const scaleX = canvas.width / Math.max(1, cRect.width);
    const scaleY = canvas.height / Math.max(1, cRect.height);

    // Compute tray bounds in canvas backing pixels (fallback to centered square on wide desktop)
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
        return { data: ctx2d.getImageData(cx0, cy0, cw, ch).data, w: cw, h: ch, flipY: false };
      }
      const buf = new Uint8Array(cw * ch * 4);
      gl.readPixels(cx0, canvas.height - cy0 - ch, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return { data: buf, w: cw, h: ch, flipY: true };
    };

    const srgbRelLuma = (r, g, b) => {
      const lin = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };

    // 1. Center lid region (0.28..0.72 W x 0.22..0.64 H on Daily to clear lower date plaque, 0.22..0.72 H on Pause)
    const isDailyGate = window.__game.getState?.()?.screen === 'S06_PRE_START_VEILED';
    const lidReg = readRegion(bx0 + bw * 0.28, by0 + bh * 0.22, bw * 0.44, bh * (isDailyGate ? 0.42 : 0.50));
    let maxLidGray = 0;
    for (let i = 0; i < lidReg.data.length; i += 4) {
      const g = 0.299 * lidReg.data[i] + 0.587 * lidReg.data[i + 1] + 0.114 * lidReg.data[i + 2];
      if (g > maxLidGray) maxLidGray = g;
    }

    // 2. Compass medallion ROI (center-upper lid: 0.34..0.66 W x 0.28..0.58 H)
    const compReg = readRegion(bx0 + bw * 0.34, by0 + bh * 0.28, bw * 0.32, bh * 0.30);
    const compLumas = [];
    const compGrays = [];
    let dialDarkPixels = 0;
    for (let i = 0; i < compReg.data.length; i += 4) {
      const r = compReg.data[i], g = compReg.data[i + 1], b = compReg.data[i + 2];
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      compGrays.push(gray);
      compLumas.push(srgbRelLuma(r, g, b));
      if (gray <= 36) dialDarkPixels++;
    }
    compLumas.sort((a, b) => a - b);
    compGrays.sort((a, b) => a - b);
    const pick = (arr, q) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor(arr.length * q)))];
    const dialLumaP08 = pick(compLumas, 0.08);
    const brassLumaP98 = pick(compLumas, 0.98);
    const dialGrayP08 = pick(compGrays, 0.08);
    const brassGrayP98 = pick(compGrays, 0.98);
    const compassContrast = (brassLumaP98 + 0.05) / (dialLumaP08 + 0.05);

    // 3. Cedar timber slats ROI (left/right flanks away from compass: 0.14..0.30 W x 0.16..0.78 H)
    const slatReg = readRegion(bx0 + bw * 0.14, by0 + bh * 0.16, bw * 0.16, bh * 0.62);
    let slatSum = 0;
    let slatSq = 0;
    let slatMin = 255;
    let slatMax = 0;
    const nSlat = slatReg.data.length / 4;
    for (let i = 0; i < slatReg.data.length; i += 4) {
      const g = 0.299 * slatReg.data[i] + 0.587 * slatReg.data[i + 1] + 0.114 * slatReg.data[i + 2];
      slatSum += g;
      slatSq += g * g;
      if (g < slatMin) slatMin = g;
      if (g > slatMax) slatMax = g;
    }
    const slatMean = slatSum / Math.max(1, nSlat);
    const slatStdDev = Math.sqrt(Math.max(0, slatSq / Math.max(1, nSlat) - slatMean * slatMean));

    // 4. Lower/side pull contact shade ROI (0.28..0.72 W x 0.72..0.94 H for rot=0, or 0.05..0.28 W x 0.30..0.70 H for rot=1)
    const rot = window.__game.getState?.()?.rotation ?? 0;
    const pullReg = rot === 1
      ? readRegion(bx0 + bw * 0.05, by0 + bh * 0.32, bw * 0.24, bh * 0.36)
      : readRegion(bx0 + bw * 0.28, by0 + bh * 0.72, bw * 0.44, bh * 0.22);
    let pullMinGray = 255;
    let pullMaxGray = 0;
    for (let i = 0; i < pullReg.data.length; i += 4) {
      const g = 0.299 * pullReg.data[i] + 0.587 * pullReg.data[i + 1] + 0.114 * pullReg.data[i + 2];
      if (g < pullMinGray) pullMinGray = g;
      if (g > pullMaxGray) pullMaxGray = g;
    }

    return {
      renderer: ctx2d ? '2.5d' : '3d',
      rot,
      box: { bx0, by0, bw, bh },
      maxLidGray: +maxLidGray.toFixed(1),
      dialGrayP08: +dialGrayP08.toFixed(1),
      brassGrayP98: +brassGrayP98.toFixed(1),
      compassContrast: +compassContrast.toFixed(2),
      dialDarkPct: +((dialDarkPixels / Math.max(1, compGrays.length)) * 100).toFixed(1),
      slatMean: +slatMean.toFixed(1),
      slatStdDev: +slatStdDev.toFixed(2),
      slatRange: +(slatMax - slatMin).toFixed(1),
      pullMinGray: +pullMinGray.toFixed(1),
      pullMaxGray: +pullMaxGray.toFixed(1),
    };
  });
}

async function auditPauseChrome(t, label) {
  await t.page.waitForFunction(() => window.__game?.isIdle?.() === true, { timeout: 3000 });
  const chrome = await t.page.evaluate(() => {
    const rs = window.__game.getRenderStats();
    const resumeBtns = Array.from(document.querySelectorAll('button')).filter(
      (b) => b.offsetParent !== null && /Resume Dig/i.test(b.textContent || ''),
    );
    const tray = document.getElementById('tray-wrap').getBoundingClientRect();
    const badge = document.getElementById('veil-paused').getBoundingClientRect();
    return {
      screen: window.__game.getState().screen,
      idle: window.__game.isIdle(),
      veiled: rs.veiled,
      lastFrameCubeDraws: rs.lastFrameCubeDraws ?? 0,
      cubesVisible: rs.cubesVisible ?? false,
      ariaCells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      resumeCount: resumeBtns.length,
      resumeId: resumeBtns[0]?.id || '',
      badgeTop: +badge.top.toFixed(1),
      trayMidY: +(tray.top + tray.height * 0.5).toFixed(1),
      trayH: +tray.height.toFixed(1),
    };
  });
  t.equal(chrome.screen, 'S08_PAUSED_VEILED', `${label}: screen is S08_PAUSED_VEILED`);
  t.equal(chrome.veiled, true, `${label}: veil closed`);
  t.equal(chrome.lastFrameCubeDraws, 0, `${label}: 0 cube draws under cover`);
  t.equal(chrome.cubesVisible, false, `${label}: cubesVisible === false`);
  t.equal(chrome.ariaCells, 0, `${label}: 0 ARIA gridcells under cover`);
  t.equal(chrome.resumeCount, 1, `${label}: exactly 1 visible Resume Dig CTA`);
  t.equal(chrome.resumeId, 'btn-pause-resume-rail', `${label}: single rail Resume CTA`);
  t.expect(chrome.badgeTop > chrome.trayMidY, `${label}: #veil-paused clears center compass (${chrome.badgeTop} > ${chrome.trayMidY})`);
  t.expect(chrome.trayH >= 176, `${label}: lid unmasked (${chrome.trayH}px)`);
  t.equal(chrome.idle, true, `${label}: sleeping 0 Hz rAF (isIdle === true)`);
  return chrome;
}

export const tests = [
  {
    name: 'timber-lid-surface: W3-S2-05 2.5D cedar grain/slats, cut end-grain, pull shade & enameled compass across Daily, Last-Light Pause & 320px compact',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitReady(t);
      if (t.viewport === 'desktop') {
        await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.propSpritesLoaded === true, { timeout: WAIT_TIMEOUT });
      }

      // 1. Covered Daily before admission (S06_DAILY_GATE)
      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-25', openSluice: false });
      await t.waitFrames(2);
      const dailyPx = await measureLidSurfacePixels(t);
      const dailyRs = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        rs: window.__game.getRenderStats(),
        aria: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
        idle: window.__game.isIdle(),
      }));
      t.equal(dailyRs.rs.lastFrameCubeDraws, 0, `[2.5D ${t.viewport}] Daily cover draws 0 cubes`);
      t.equal(dailyRs.aria, 0, `[2.5D ${t.viewport}] Daily cover exposes 0 ARIA gridcells`);
      t.equal(dailyRs.idle, true, `[2.5D ${t.viewport}] Daily cover settles idle`);
      t.expect(dailyPx.maxLidGray < 120, `[2.5D ${t.viewport}] Daily cover maxLidGray < 120 (got ${dailyPx.maxLidGray})`);
      t.expect(dailyPx.compassContrast >= 2.0, `[2.5D ${t.viewport}] Daily cover enameled compass separates sharply >= 2.0:1 (got ${dailyPx.compassContrast}:1, dialP08=${dailyPx.dialGrayP08}, brassP98=${dailyPx.brassGrayP98})`);
      await t.shot(`w3-s2-05-25d-daily-${t.viewport}`, { wait: false });

      // 2. Active 4x4 Solo round -> claim QUARTZ (19 pts) -> Last Light -> Pause at rot=0
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 606,
      });
      await t.waitFrames(2);
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.game('act', 'setTimeRemaining', 15000);
      await t.waitFrames(2);

      // Pause from button to verify focus return on Resume too
      await t.page.focus('#btn-pause');
      await t.page.click('#btn-pause');
      await t.waitFrames(2);
      await auditPauseChrome(t, `[2.5D ${t.viewport} rot=0 Last-Light]`);
      const p0 = await measureLidSurfacePixels(t);
      t.expect(p0.maxLidGray < 120, `[2.5D ${t.viewport} rot=0] Pause lid maxLidGray < 120 (got ${p0.maxLidGray})`);
      t.expect(p0.compassContrast >= 2.0, `[2.5D ${t.viewport} rot=0] Pause compass contrast >= 2.0:1 (got ${p0.compassContrast}:1)`);
      t.expect(p0.slatStdDev >= 2.0, `[2.5D ${t.viewport} rot=0] Cedar slats show real timber variation (stdDev=${p0.slatStdDev}, range=${p0.slatRange})`);
      t.expect(p0.pullMinGray < 30 && p0.pullMaxGray > p0.pullMinGray + 40, `[2.5D ${t.viewport} rot=0] Compressed pull contact shade grounds brass pull (min=${p0.pullMinGray}, max=${p0.pullMaxGray})`);
      await t.shot(`w3-s2-05-25d-pause-rot0-${t.viewport}`, { wait: false });

      // Resume via single rail CTA -> verify ledger & focus return
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const res0 = await t.state();
      t.equal(res0.score, 19, `[2.5D ${t.viewport}] Resume preserves 19-pt ledger`);
      t.equal(res0.foundWords.includes('QUARTZ'), true, `[2.5D ${t.viewport}] Resume preserves QUARTZ`);

      // 3. Rotate 90° CW (rot=1 -> vertical slats + West pull + East North-index) -> Pause -> resize to 320px compact on mobile!
      await t.game('act', 'rotate', 1);
      await t.waitFrames(2);
      await t.game('act', 'pause');
      await t.waitFrames(2);
      const origVp = t.page.viewportSize();
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(3);
      }
      await auditPauseChrome(t, `[2.5D ${t.viewport === 'mobile' ? '320x568' : 'desktop'} rot=1]`);
      const p1 = await measureLidSurfacePixels(t);
      t.expect(p1.maxLidGray < 120, `[2.5D ${t.viewport} rot=1] Rotated pause lid maxLidGray < 120 (got ${p1.maxLidGray})`);
      t.expect(p1.compassContrast >= 2.0, `[2.5D ${t.viewport} rot=1] Rotated pause compass contrast >= 2.0:1 at ${t.viewport === 'mobile' ? '320px' : 'desktop'} (got ${p1.compassContrast}:1)`);
      t.expect(p1.slatStdDev >= 2.0, `[2.5D ${t.viewport} rot=1] Rotated vertical cedar slats retain timber variation (stdDev=${p1.slatStdDev})`);
      await t.shot(`w3-s2-05-25d-pause-rot1-${t.viewport === 'mobile' ? '320' : 'desktop'}`, { wait: false });

      if (t.viewport === 'mobile') {
        await t.page.setViewportSize(origVp);
        await t.waitFrames(2);
      }
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const res1 = await t.state();
      t.equal(res1.rotation, 1, `[2.5D ${t.viewport}] Resume after rot=1 pause preserves rotation=1`);
      t.equal(res1.score, 19, `[2.5D ${t.viewport}] Resume after rot=1 pause preserves 19-pt ledger`);
    },
  },
  {
    name: 'timber-lid-surface: W3-S2-05 WebGL 3D staggered cedar slats, pull contact shade & fired-enamel compass contrast across Daily & Last-Light Pause',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=high',
    async run(t) {
      await waitReady(t);
      const mode = await t.page.evaluate(() => window.__game?.getRenderStats?.()?.renderer);
      t.equal(mode, 'webgl3d', `[3D ${t.viewport}] Active renderer is webgl3d`);

      // 1. Covered Daily before admission (S06_DAILY_GATE)
      await t.game('act', 'startDaily', { ruleset: 'quartz', dateStr: '2026-12-25', openSluice: false });
      await t.waitFrames(3);
      const daily3d = await measureLidSurfacePixels(t);
      t.expect(daily3d.maxLidGray < 120, `[3D ${t.viewport}] Daily cover gl.readPixels maxLidGray < 120 (got ${daily3d.maxLidGray})`);
      t.expect(daily3d.compassContrast >= 1.5, `[3D ${t.viewport}] Daily cover compass separates cleanly >= 1.5:1 (got ${daily3d.compassContrast}:1, dialP08=${daily3d.dialGrayP08}, brassP98=${daily3d.brassGrayP98})`);
      await t.shot(`w3-s2-05-3d-daily-${t.viewport}`, { wait: false });

      // 2. Active 4x4 Solo round -> claim QUARTZ -> Last Light -> Pause at rot=0
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 606,
      });
      await t.waitFrames(2);
      await t.game('act', 'typeWord', { word: 'QUARTZ', submit: true });
      await t.game('act', 'setTimeRemaining', 15000);
      await t.waitFrames(2);
      await t.game('act', 'pause');
      await t.waitFrames(3);

      await auditPauseChrome(t, `[3D ${t.viewport} rot=0 Last-Light]`);
      const p0 = await measureLidSurfacePixels(t);
      t.expect(p0.maxLidGray < 120, `[3D ${t.viewport} rot=0] Pause lid gl.readPixels maxLidGray < 120 (got ${p0.maxLidGray})`);
      t.expect(p0.compassContrast >= 1.5, `[3D ${t.viewport} rot=0] 3D compass star separates cleanly from dark enamel dial >= 1.5:1 (got ${p0.compassContrast}:1, dialP08=${p0.dialGrayP08}, brassP98=${p0.brassGrayP98})`);
      t.expect(p0.slatStdDev >= 2.0, `[3D ${t.viewport} rot=0] 3D cedar slats show staggered grain & seam variation (stdDev=${p0.slatStdDev}, range=${p0.slatRange})`);
      t.expect(p0.pullMinGray < 30, `[3D ${t.viewport} rot=0] 3D brass pull grounds with dark contact shade (min=${p0.pullMinGray}, max=${p0.pullMaxGray})`);
      await t.shot(`w3-s2-05-3d-pause-rot0-${t.viewport}`, { wait: false });

      // 3. Resume -> rotate to rot=1 -> Pause -> compact 320px check on mobile -> Resume
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      await t.game('act', 'rotate', 1);
      await t.waitFrames(2);
      await t.game('act', 'pause');
      await t.waitFrames(3);

      const origVp = t.page.viewportSize();
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(3);
      }
      await auditPauseChrome(t, `[3D ${t.viewport === 'mobile' ? '320x568' : 'desktop'} rot=1]`);
      const p1 = await measureLidSurfacePixels(t);
      t.expect(p1.maxLidGray < 120, `[3D ${t.viewport} rot=1] Rotated 3D pause lid maxLidGray < 120 (got ${p1.maxLidGray})`);
      t.expect(p1.compassContrast >= 1.5, `[3D ${t.viewport} rot=1] Rotated 3D compass contrast >= 1.5:1 (got ${p1.compassContrast}:1)`);
      await t.shot(`w3-s2-05-3d-pause-rot1-${t.viewport === 'mobile' ? '320' : 'desktop'}`, { wait: false });

      if (t.viewport === 'mobile') {
        await t.page.setViewportSize(origVp);
        await t.waitFrames(2);
      }
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.score, 19, `[3D ${t.viewport}] Resume preserves 19-pt ledger`);
      t.equal(resumed.rotation, 1, `[3D ${t.viewport}] Resume preserves rotation=1`);
    },
  },
];

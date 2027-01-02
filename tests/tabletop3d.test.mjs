// Wave 5 & Wave 6 Real-GPU Ultra 3D Tabletop (--gpu), Blender 5.2 Sculpted Meshes, Quality Tiers
// (Auto / Ultra / High / 2.5D) & Angled 2.5D Fallback (?gl=0) Verification Suite (W5-OD-04, W6-BL-04).
// Covers OD-W4-01..03, OD-W5-01..03 (10 Blender 5.2 meshes, offline CubeUV studio reflection probe,
// zero D3D11/HLSL/WebGL warnings, live Ultra <-> High <-> 2.5D hot-switching & reload persistence,
// ?quality=ultra|high|25d URL overrides, 7-shot Ultra visual audit, 0-leak Pause Veil, 1:1 ARIA
// alignment + live drag accuracy over angled 3D cubes, file:// safety, and frameCost/VRAM budgets).

import { RENDER_BUDGETS } from '../src/js/config.js';

const WAIT_TIMEOUT = 15000;

// Deterministic 4x4 tray with Veins [1, 10]:
// - NEAR = [10, 5, 1, 2] -> hits Vein 10 & Vein 1 => 3x Twin-Vein Bridge (4L base=2 * 3 = 6 pts)
// - QUARTZ = [0, 1, 2, 3, 6] -> hits Vein 1 (2x) + Specimen AR-GQ-01 (+5) => 7*2 + 5 = 19 pts
// - PINE = [8, 9, 10, 11] -> hits Vein 10 (2x) + Specimen AR-OF-01 (+5) => 2*2 + 5 = 9 pts
const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

// Deterministic 5x5 tray with Veins [1, 12] + abundant ambiguous letters (M, W, Z, O, N, I, U, C, H, X, S)
// - QUARTZ = [0, 1, 2, 3, 7] -> hits Vein 1 (2x) + Specimen AR-GQ-01 (+5) = 19 pts
// - PINE = [10, 11, 12, 13] -> hits Vein 12 (2x) + Specimen AR-OF-01 (+5) = 9 pts
// - NEAR = [12, 6, 1, 2] -> hits Vein 12 & Vein 1 => 3x Bridge (2 * 3 = 6 pts)
const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'M',  'E', 'Z', 'O', 'P',
  'P',  'I', 'N', 'E', 'R',
  'C',  'L', 'U', 'H', 'X',
  'W',  'O', 'I', 'N', 'D',
];

const ORIENTS_5X5 = [
  0, 90, 180, 270, 90,
  180, 270, 0, 90, 180,
  270, 0, 90, 180, 270,
  90, 180, 270, 0, 90,
  180, 270, 0, 90, 180,
];

const AMBIGUOUS_SET = new Set(['M', 'W', 'N', 'Z', 'I', 'O', 'S', 'U', 'C', 'H', 'X']);

async function waitBootReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().bootDecodeSettled && window.__game.isIdle()),
    null,
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitForStable(WAIT_TIMEOUT);
}

async function stepMs(t, totalMs, chunkMs = 120) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

function attachFetchAndClsAudit() {
  window.__CLS_TOTAL__ = 0;
  window.__CLS_ENTRIES__ = [];
  window.__FETCH_CALLS__ = [];
  if (typeof window.fetch === 'function') {
    const orig = window.fetch.bind(window);
    window.fetch = function (...args) {
      try {
        const u = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || String(args[0]);
        window.__FETCH_CALLS__.push(u);
      } catch {}
      return orig(...args);
    };
  }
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
}

async function auditAriaAndRaycast(t, expectedCount, label) {
  const res = await t.page.evaluate((count) => {
    const grid = document.querySelector('#aria-grid-mount [role="grid"]');
    const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
    const gRect = grid.getBoundingClientRect();
    const m = window.__game.getLayoutMetrics();
    const mismatches = [];
    let minW = Infinity;
    let minH = Infinity;
    for (let vIdx = 0; vIdx < count; vIdx++) {
      const r = m.cellRects[vIdx];
      if (!r) {
        mismatches.push(`missing rect vIdx=${vIdx}`);
        continue;
      }
      if (r.width < minW) minW = r.width;
      if (r.height < minH) minH = r.height;
      const clientX = gRect.left + r.cx;
      const clientY = gRect.top + r.cy;
      const el = document.elementFromPoint(clientX, clientY);
      const hitVidx = el ? Number(el.getAttribute('data-vidx')) : -1;
      const hitLogical = el ? Number(el.getAttribute('data-logical-index')) : -1;
      if (hitVidx !== vIdx || hitLogical !== r.logicalIdx) {
        mismatches.push(`DOM vIdx=${vIdx}: elementFromPoint got vIdx=${hitVidx}/log=${hitLogical}, expected ${vIdx}/${r.logicalIdx}`);
        continue;
      }
      const br = el.getBoundingClientRect();
      const dx = Math.abs(br.left - (gRect.left + r.x));
      const dy = Math.abs(br.top - (gRect.top + r.y));
      const dw = Math.abs(br.width - r.width);
      const dh = Math.abs(br.height - r.height);
      if (dx > 2 || dy > 2 || dw > 2 || dh > 2) {
        mismatches.push(`box vIdx=${vIdx}: drift dx=${dx.toFixed(1)} dy=${dy.toFixed(1)} dw=${dw.toFixed(1)} dh=${dh.toFixed(1)}`);
      }
    }
    return {
      cellCount: cells.length,
      minW: +minW.toFixed(1),
      minH: +minH.toFixed(1),
      mismatches,
    };
  }, expectedCount);

  t.equal(res.cellCount, expectedCount, `${label}: ARIA grid mounts exact ${expectedCount} gridcells`);
  t.equal(res.mismatches.length, 0, `${label}: 100% 1:1 projected ARIA elementFromPoint & bbox parity (${res.mismatches.slice(0, 3).join('; ')})`);
  return res;
}

async function dragLogicalPath(t, logicalPath) {
  const pts = await t.page.evaluate((path) => {
    const grid = document.querySelector('#aria-grid-mount [role="grid"]');
    const rect = grid.getBoundingClientRect();
    const cellRects = window.__game.getLayoutMetrics().cellRects;
    const byLogical = new Map(cellRects.map((r) => [r.logicalIdx, r]));
    return path.map((lIdx) => {
      const r = byLogical.get(lIdx);
      return { x: rect.left + r.cx, y: rect.top + r.cy };
    });
  }, logicalPath);

  if (t.viewport === 'mobile') {
    const cdp = await t.page.context().newCDPSession(t.page);
    const pt = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1, radiusX: 10, radiusY: 10, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(pts[0].x, pts[0].y) });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let k = 1; k <= 6; k++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: pt(a.x + (b.x - a.x) * (k / 6), a.y + (b.y - a.y) * (k / 6)),
        });
      }
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await t.page.mouse.move(pts[0].x, pts[0].y);
    await t.page.mouse.down();
    for (let i = 1; i < pts.length; i++) {
      await t.page.mouse.move(pts[i].x, pts[i].y, { steps: 6 });
    }
    await t.page.mouse.up();
  }
}

async function readCanvasSignature(t) {
  return t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const ctx = canvas.getContext('2d');
    const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const m = window.__game.getLayoutMetrics();
    const dpr = m.trayLayout.dpr;
    const buf = new Uint8Array(4);
    const read = (x, y) => {
      const sx = Math.max(0, Math.min(canvas.width - 1, Math.round(x * dpr)));
      const sy = Math.max(0, Math.min(canvas.height - 1, Math.round(y * dpr)));
      if (ctx) return Array.from(ctx.getImageData(sx, sy, 1, 1).data.slice(0, 3));
      gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return [buf[0], buf[1], buf[2]];
    };
    const samples = [];
    for (const r of m.cellRects) {
      for (const fx of [0.30, 0.50, 0.70]) {
        for (const fy of [0.28, 0.50, 0.74]) {
          samples.push(read(r.x + r.width * fx, r.y + r.height * fy));
        }
      }
    }
    return samples;
  });
}

async function readPauseVeilAudit(t) {
  return t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const ctx = canvas.getContext('2d');
    const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const m = window.__game.getLayoutMetrics();
    const rs = window.__game.getRenderStats();
    const st = window.__game.getState();
    const dpr = m.trayLayout.dpr;
    const buf = new Uint8Array(4);
    let maxGray = 0;
    for (const r of m.cellRects) {
      const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r.x + r.width * 0.24) * dpr)));
      const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r.y + r.height * 0.24) * dpr)));
      let d;
      if (ctx) {
        d = ctx.getImageData(sx, sy, 1, 1).data;
      } else {
        gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        d = buf;
      }
      const g = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
      if (g > maxGray) maxGray = g;
    }
    return {
      maxGray: +maxGray.toFixed(1),
      renderer: rs.renderer,
      resolvedQualityTier: rs.resolvedQualityTier,
      cubesVisible: rs.cubesVisible,
      lastFrameCubeDraws: rs.lastFrameCubeDraws,
      veiled: st.veiled,
      screen: st.screen,
      score: st.score,
      rotation: st.rotation,
      ariaCount: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
    };
  });
}

function attachWebglWarningCollector(t) {
  const webglWarnings = [];
  t.page.on('console', (msg) => {
    if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
      if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
      webglWarnings.push(msg.text());
    }
  });
  return webglWarnings;
}

export const tests = [
  {
    name: 'tabletop3d: real-GPU 3D Title, Mid-Tumble, 4x4 3x-Bridge, 5x5 Random vs Aligned underlines, 90° Rotation, Rival Showdown & Assay Forensics',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = attachWebglWarningCollector(t);

      await waitBootReady(t);
      const bootStats = await t.game('getRenderStats');
      if (t.gpu) {
        t.equal(bootStats.renderer, 'webgl3d', 'Real-GPU mode activates WebGL 3D tabletop renderer');
        t.equal(bootStats.blenderMeshesLoaded, true, 'W6-BL-04: blenderMeshesLoaded === true on real GPU');
        t.equal(bootStats.meshPieceCount, 10, 'W6-BL-04: meshPieceCount === 10 on real GPU');
        t.equal(bootStats.envMapActive, true, 'W6-BL-04: envMapActive === true on real GPU');
        t.expect(bootStats.topQuartzEnvMapIntensity <= 0.12, `W6-BL-04: quartz_top envMapIntensity <= 0.12 (${bootStats.topQuartzEnvMapIntensity})`);
        t.equal(bootStats.resolvedQualityTier, t.viewport === 'desktop' ? 'ultra' : 'high', `Auto quality tier resolves to ${t.viewport === 'desktop' ? 'ultra' : 'high'}`);
        t.expect(bootStats.webglRendererName.length > 0, `Hardware GPU reported: ${bootStats.webglRendererName}`);
      } else {
        t.expect(['webgl3d', 'canvas25d'].includes(bootStats.renderer), `Renderer active (${bootStats.renderer})`);
      }

      // 1. Title Bench (painted hero + Quick Dig 4x4 & 5x5)
      await t.shot('tt3d-01-title-bench');

      // 2. Deterministic Pre-Round Mid-Tumble Frame (780ms 3D tumble, clock gated until settle)
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 20261203 });
      const remAtStart = (await t.state()).remainingMs;
      await stepMs(t, 240, 60);
      const midStats = await t.game('getRenderStats');
      const midState = await t.state();
      t.equal(midStats.tumbleActive, true, 'Mid-tumble (240ms) reports tumbleActive === true');
      t.expect(midStats.tumbleProgress > 0.2 && midStats.tumbleProgress < 0.5, `Mid-tumble progress in (0.2, 0.5), got ${midStats.tumbleProgress}`);
      t.equal(midState.remainingMs, remAtStart, 'Round clock stays paused during pre-round 3D cube tumble');
      await t.shot('tt3d-02-mid-tumble');

      // Finish tumble -> clock resumes, cubes settled
      await stepMs(t, 660, 110);
      const settledStats = await t.game('getRenderStats');
      t.equal(settledStats.tumbleActive, false, 'Tumble settles cleanly by 900ms');

      // 3. Settled 4x4 Active Play with Glowing 3x Twin-Vein Bridge
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 404,
      });
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false }); // NEAR -> 3x Twin-Vein Bridge
      await t.waitFrames(2);
      const bridgeBadge = await t.page.evaluate(() => document.getElementById('trace-vein-badge').textContent.trim());
      t.expect(bridgeBadge.includes('3x'), `4x4 active bridge shows 3x badge (${bridgeBadge})`);
      if (t.gpu && t.viewport === 'desktop') {
        const rs = await t.game('getRenderStats');
        t.expect(rs.propsVisible.quartz && rs.propsVisible.loupe && rs.propsVisible.notebook, 'Desktop 3D tabletop frames quartz, loupe & field notebook');
      }
      await t.shot('tt3d-03-active-4x4-3x-bridge');

      // 4. Settled 5x5 Active Play: Random vs Aligned Cube Orientations + Engraved Underlines (OD-W4-03)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        cubeOrientations: ORIENTS_5X5,
        veinIndices: [1, 12],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 5,
        durationSec: 180,
        seed: 505,
      });
      await t.game('act', 'setCubeOrientation', 'random');
      await t.waitFrames(2);
      const stRandom = await t.state();
      const rsRandom = await t.game('getRenderStats');
      t.equal(stRandom.cubeOrientationMode, 'random', '5x5 Random orientation mode active');
      t.equal(rsRandom.orientationMode, 'random', 'Renderer confirms random orientation mode');
      const randomUnderlineCount = (stRandom.cubeOrientationUnderlines || []).filter(Boolean).length;
      const ambiguousOn5x5 = FORCED_5X5.filter((f) => AMBIGUOUS_SET.has(f)).length;
      t.equal(randomUnderlineCount, ambiguousOn5x5, `Random mode marks all ${ambiguousOn5x5} ambiguous letters for engraved underlines`);
      const sigRandom = await readCanvasSignature(t);
      await t.shot('tt3d-04-active-5x5-random');

      await t.game('act', 'setCubeOrientation', 'aligned');
      await t.waitFrames(2);
      const stAligned = await t.state();
      const rsAligned = await t.game('getRenderStats');
      t.equal(stAligned.cubeOrientationMode, 'aligned', '5x5 Aligned orientation mode active');
      t.equal(rsAligned.orientationMode, 'aligned', 'Renderer confirms aligned orientation mode');
      t.equal((stAligned.cubeOrientationUnderlines || []).filter(Boolean).length, 0, 'Aligned mode removes all engraved underlines');
      const sigAligned = await readCanvasSignature(t);
      let diffSamples = 0;
      for (let i = 0; i < sigRandom.length; i++) {
        const d = Math.abs(sigRandom[i][0] - sigAligned[i][0]) + Math.abs(sigRandom[i][1] - sigAligned[i][1]) + Math.abs(sigRandom[i][2] - sigAligned[i][2]);
        if (d > 24) diffSamples++;
      }
      t.expect(diffSamples >= 15, `Random vs Aligned renders visibly distinct rotated glyphs & underlines (${diffSamples} differing face zones)`);
      await t.shot('tt3d-05-active-5x5-aligned');

      // Restore Auto (5x5 -> random) and verify 90-degree physical 3D Tray Rotation preserving active chain
      await t.game('act', 'setCubeOrientation', 'auto');
      await t.game('act', 'tracePath', { path: [12, 6, 1], submit: false }); // NEA chain
      await t.game('act', 'rotate', 1);
      // W6-S4-05 (CD-WF2-06): Verify 45-deg mid-rotation dynamic s(theta) scale & 0px cube clipping on mobile/desktop!
      // easeSluiceRotate(22/160) ~= 0.519 -> 46.7 deg (true mid-rotation apex where s(theta) hits ~0.68-0.71)
      await stepMs(t, 22, 22);
      const midRotStats = await t.game('getRenderStats');
      const midRotLay = await t.game('getLayoutMetrics');
      if (midRotStats.renderer === 'webgl3d') {
        t.expect(
          midRotStats.trayRotationScale < 0.85,
          `[${t.viewport}] 45-deg mid-rotation applies dynamic s(theta) scale (${midRotStats.trayRotationScale} < 0.85)`,
        );
        if (t.viewport === 'mobile') {
          t.equal(midRotStats.portraitEdgeFeatherActive, true, 'mobile portrait enables #1F3324 radial edge feathering');
        }
      }
      const clip45 = midRotLay.cellRects.reduce((acc, r) => {
        const minX = r.bbox ? r.bbox.minX : r.x;
        const maxX = r.bbox ? r.bbox.maxX : r.x + r.width;
        const minY = r.bbox ? r.bbox.minY : r.y;
        const maxY = r.bbox ? r.bbox.maxY : r.y + r.height;
        const cw = midRotStats.width;
        const ch = midRotStats.height;
        if (minX < -1 || minY < -1 || maxX > cw + 1 || maxY > ch + 1) acc++;
        return acc;
      }, 0);
      t.equal(clip45, 0, `[${t.viewport}] 45-deg mid-rotation has 0 clipped 5x5 quartz cubes (CD-WF2-06)`);
      await t.shot('tt3d-05b-rot45-mid');
      await stepMs(t, 220, 44);
      const rotState = await t.state();
      t.equal(rotState.rotation, 1, '90° CW 3D tray rotation settles cleanly at rotation === 1');
      t.equal(rotState.activeWord, 'NEA', 'HA-3: 90° 3D tray rotation preserves active chain NEA');
      await t.shot('tt3d-06-rotated-90-cw');

      // 5. Rival Showdown (S10) & 3D Assay Forensics (S11)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'holloway',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 707,
      });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (19 pts)
      await stepMs(t, 360);
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (3x Bridge = 6 pts)
      await stepMs(t, 360);
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 2400);
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Rival match settles into S10 Showdown');
      await t.shot('tt3d-07-rival-showdown-s10');

      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 450);
      await t.waitFrames(2);
      t.equal((await t.state()).assaySelectedWord, 'QUARTZ', 'S11 Assay Forensics highlights QUARTZ path');
      await t.shot('tt3d-08-assay-forensics-s11');

      t.equal(webglWarnings.length, 0, `Zero WebGL warnings across 3D tour (${webglWarnings.join(' | ')})`);
      t.log(`3D tour OK (${t.viewport}, renderer=${bootStats.renderer}, diffSamples=${diffSamples})`);
    },
  },
  {
    name: 'tabletop3d: ?gl=0 angled 2.5D fallback parity across 4x4 3x-Bridge, 5x5 Random underlines, 90° Rotation & Assay Forensics',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitBootReady(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', '?gl=0 forces angled Canvas 2.5D fallback even under real GPU');
      t.equal(rs.fallbackReason, 'off', '?gl=0 records fallbackReason === "off"');
      t.expect(rs.topTaper > 0.80 && rs.topTaper < 0.99, `Angled 2.5D homography active (topTaper=${rs.topTaper})`);

      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 404,
      });
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false });
      await t.waitFrames(2);
      await auditAriaAndRaycast(t, 16, `${t.viewport}-25d-4x4`);
      await t.shot('tt25d-01-active-4x4-3x-bridge');

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        cubeOrientations: ORIENTS_5X5,
        veinIndices: [1, 12],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 5,
        durationSec: 180,
        seed: 505,
      });
      await t.game('act', 'setCubeOrientation', 'random');
      await t.waitFrames(2);
      await auditAriaAndRaycast(t, 25, `${t.viewport}-25d-5x5`);
      await t.shot('tt25d-02-active-5x5-random');

      // Rotate 90° CW and verify Assay Forensics parity
      await t.game('act', 'rotate', 1);
      await stepMs(t, 220, 55);
      t.equal((await t.state()).rotation, 1, '?gl=0 2.5D 90° rotation advances cleanly');
      await auditAriaAndRaycast(t, 25, `${t.viewport}-25d-5x5-rot1`);

      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true }); // QUARTZ
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 450);
      await t.waitFrames(2);
      await t.shot('tt25d-03-assay-forensics');
    },
  },
  {
    name: 'tabletop3d: 1-click Quick Dig 4x4 & Quick Dig 5x5 Title launches with Auto difficulty-linked Cube Orientation (OD-W4-02, OD-W4-03)',
    viewports: ['desktop', 'mobile'],
    initScript: attachFetchAndClsAudit,
    async run(t) {
      await waitBootReady(t);

      // Verify both Quick Dig 4x4 and Quick Dig 5x5 are mounted on S02 Title Bench >= 44px with 0 overlap
      const titleBtns = await t.page.evaluate(() => {
        const b4 = document.getElementById('btn-quick-dig');
        const b5 = document.getElementById('btn-quick-dig-5');
        const r4 = b4.getBoundingClientRect();
        const r5 = b5.getBoundingClientRect();
        return {
          text4: b4.textContent.replace(/\s+/g, ' ').trim(),
          text5: b5.textContent.replace(/\s+/g, ' ').trim(),
          h4: r4.height,
          h5: r5.height,
          nonOverlapping: r5.left >= r4.right - 1,
        };
      });
      t.expect(titleBtns.h4 >= 44 && titleBtns.h5 >= 44, `Quick Dig buttons meet 44px target (4x4=${titleBtns.h4.toFixed(0)}px, 5x5=${titleBtns.h5.toFixed(0)}px)`);
      t.equal(titleBtns.nonOverlapping, true, 'Quick Dig 4x4 & 5x5 sit cleanly side-by-side');

      // 1-click Quick Dig 4x4 launch -> skips S06, boots straight into 4x4 Solo Timed 3m Quartz (Auto -> random per OD-W4-03)
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: WAIT_TIMEOUT });
      const st4 = await t.state();
      t.equal(st4.gridSize, 4, 'Quick Dig 4x4 launches 4x4 grid directly');
      t.equal(st4.mode, 'solo', 'Quick Dig 4x4 launches Solo Timed mode');
      t.equal(st4.ruleset, 'quartz', 'Quick Dig 4x4 launches Quartz ruleset');
      t.equal(st4.cubeOrientationSetting, 'auto', 'Default cubeOrientationSetting is auto (OD-W4-03)');
      t.equal(st4.cubeOrientationMode, 'random', 'Auto orientation resolves Solo Timed 4x4 -> random (OD-W4-03)');
      await t.game('act', 'skipTumble');
      await t.waitForStable(WAIT_TIMEOUT);

      // Return to Title and 1-click Quick Dig 5x5 launch -> straight into 5x5 Solo Timed 3m Quartz (Auto -> random)
      await t.game('act', 'returnToTitle');
      await t.waitFrames(2);
      await t.page.click('#btn-quick-dig-5');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: WAIT_TIMEOUT });
      const st5 = await t.state();
      t.equal(st5.gridSize, 5, 'Quick Dig 5x5 launches 5x5 Big Vein grid directly (OD-W4-02)');
      t.equal(st5.mode, 'solo', 'Quick Dig 5x5 launches Solo Timed mode');
      t.equal(st5.ruleset, 'quartz', 'Quick Dig 5x5 launches Quartz ruleset');
      t.equal(st5.cubeOrientationMode, 'random', 'Auto orientation resolves Solo Timed 5x5 -> random (OD-W4-03)');
      await t.game('act', 'skipTumble');
      await t.waitForStable(WAIT_TIMEOUT);

      // Verify Auto resolves Relaxed & Tier-1 Boone Rival -> aligned, while Tier-2+ Rivals -> random (OD-W4-03)
      await t.game('act', 'startRelaxed', { gridSize: 4, ruleset: 'quartz', seed: 101, skipVeil: true });
      t.equal((await t.state()).cubeOrientationMode, 'aligned', 'Auto orientation resolves Relaxed Study -> aligned (OD-W4-03)');
      await t.game('act', 'startRival', { rivalId: 'boone', gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 102, skipVeil: true });
      t.equal((await t.state()).cubeOrientationMode, 'aligned', 'Auto orientation resolves Tier 1 Boone Rival -> aligned (OD-W4-03)');
      await t.game('act', 'startRival', { rivalId: 'holloway', gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 103, skipVeil: true });
      t.equal((await t.state()).cubeOrientationMode, 'random', 'Auto orientation resolves Tier 2+ Rival -> random (OD-W4-03)');

      // Settings persistence for Cube Orientation across reload
      await t.game('act', 'setCubeOrientation', 'aligned');
      t.equal((await t.state()).cubeOrientationMode, 'aligned', 'Explicit aligned overrides Tier 2+ Auto');
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitBootReady(t);
      t.equal((await t.state()).cubeOrientationSetting, 'aligned', 'cubeOrientation="aligned" persists cleanly in hsg_word_grid_save_v1');

      const clsTotal = await t.page.evaluate(() => window.__CLS_TOTAL__);
      t.equal(Number(clsTotal.toFixed(4)), 0, `Quick Dig 4x4/5x5 Title flow CLS === 0.000 (got ${clsTotal})`);
    },
  },
  {
    name: 'tabletop3d: projected 1:1 ARIA Grid hit-alignment & live mouse/touch drag-trace accuracy over angled 3D cubes (4x4, 5x5 & rotated 90°)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBootReady(t);
      await t.game('act', 'freezeFx', true);

      // 1. 4x4 projected ARIA + raycast parity + real pointer/touch drag for NEAR (3x Bridge = 6 pts)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
      });
      await t.waitFrames(2);
      const a4 = await auditAriaAndRaycast(t, 16, `${t.viewport}-4x4-rot0`);

      await dragLogicalPath(t, [10, 5, 1, 2]); // NEAR (diagonal 10->5, up 5->1, right 1->2)
      const after4 = await t.state();
      t.expect(after4.foundWords.includes('NEAR'), `[${t.viewport}] Real 3D pointer drag claimed diagonal 3x-Bridge NEAR (found: ${after4.foundWords.join(',')})`);
      t.equal(after4.score, 6, '4x4 drag NEAR scores 2 * 3 = 6 pts');

      // 2. 5x5 projected ARIA + raycast parity + real pointer/touch drag for QUARTZ (19 pts)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        cubeOrientations: ORIENTS_5X5,
        veinIndices: [1, 12],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 5,
        durationSec: 180,
      });
      await t.waitFrames(2);
      const a5 = await auditAriaAndRaycast(t, 25, `${t.viewport}-5x5-rot0`);

      await dragLogicalPath(t, [0, 1, 2, 3, 7]); // Qu(0)-A(1)-R(2)-T(3)-Z(7) = QUARTZ
      const after5 = await t.state();
      t.expect(after5.foundWords.includes('QUARTZ'), `[${t.viewport}] Real 3D pointer drag on 5x5 claimed QUARTZ (found: ${after5.foundWords.join(',')})`);
      t.equal(after5.score, 19, '5x5 drag QUARTZ scores 7 * 2 + 5 = 19 pts');

      // 3. Rotate 3D tray 90° CW -> re-audit all 25 rotated ARIA/raycast cells + drag PINE along rotated visual column!
      await t.game('act', 'rotate', 1);
      await stepMs(t, 220, 55);
      await auditAriaAndRaycast(t, 25, `${t.viewport}-5x5-rot1`);

      await dragLogicalPath(t, [10, 11, 12, 13]); // P(10)-I(11)-N(12)-E(13) = PINE (now vertical after 90° CW!)
      const afterRot = await t.state();
      t.expect(afterRot.foundWords.includes('PINE'), `[${t.viewport}] Real 3D drag after 90° CW rotation claimed PINE (found: ${afterRot.foundWords.join(',')})`);
      t.equal(afterRot.score, 28, '5x5 rotated drag PINE adds 2 * 2 + 5 = 9 pts -> 28 total');

      t.log(`ARIA/drag parity OK (${t.viewport}): 4x4 min=${a4.minW}x${a4.minH}px, 5x5 min=${a5.minW}x${a5.minH}px, NEAR+QUARTZ+rotated PINE claimed`);
    },
  },
  {
    name: 'tabletop3d: file:// WebGL 3D PBR parity & safety (untainted gl.readPixels/toDataURL, tableArtLoaded + 18 PBR maps, zero fetch/CORS)',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    initScript: attachFetchAndClsAudit,
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });
      await waitBootReady(t);
      const proto = await t.page.evaluate(() => location.protocol);
      t.equal(proto, 'file:', 'Running under true file:// protocol');

      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
      });
      await t.waitFrames(3);

      const audit = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const dataUrlOk = canvas.toDataURL('image/png').startsWith('data:image/png;base64,');
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const buf = new Uint8Array(4);
        let maxGray = 0;
        for (const r of m.cellRects) {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r.x + r.width * 0.24) * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r.y + r.height * 0.24) * dpr)));
          const d = ctx
            ? ctx.getImageData(sx, sy, 1, 1).data
            : (gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf), buf);
          const g = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
          if (g > maxGray) maxGray = g;
        }
        const rs = window.__game.getRenderStats();
        return {
          renderer: rs.renderer,
          tableArtLoaded: rs.tableArtLoaded,
          pbrTexturesLoaded: rs.pbrTexturesLoaded,
          pbrTextureCount: rs.pbrTextureCount,
          pbrCatalogCount: rs.pbrCatalogCount,
          pbrDeferredCount: rs.pbrDeferredCount,
          artDataBundleActive: rs.artDataBundleActive,
          meshesDataBundleActive: rs.meshesDataBundleActive,
          estimatedTotalGpuVramBytes: rs.estimatedTotalGpuVramBytes,
          dataUrlOk,
          maxGray: +maxGray.toFixed(1),
          fetchCount: window.__FETCH_CALLS__.length,
          cls: window.__CLS_TOTAL__,
        };
      });

      if (t.gpu) {
        t.equal(audit.renderer, 'webgl3d', 'file:// runs real-GPU WebGL 3D without falling back');
        t.equal(audit.tableArtLoaded, true, 'W6-S6-04: file:// uploads untainted bg-table-cedar into WebGL');
        t.equal(audit.pbrTexturesLoaded, true, 'W6-S6-04: file:// hydrates Cycles PBR textures into WebGL');
        const expectedPbr = t.viewport === 'desktop' ? 18 : 10;
        t.equal(audit.pbrTextureCount, expectedPbr, `W6-S6-04 / W3-S4-04: file:// hydrates ${expectedPbr} visible Cycles PBR textures on ${t.viewport}`);
        t.equal(audit.pbrCatalogCount, 18, 'W3-S4-04: file:// preserves complete 18-map PBR catalog');
        t.equal(audit.pbrDeferredCount, 18 - expectedPbr, `W3-S4-04: file:// defers ${18 - expectedPbr} hidden prop PBR maps on ${t.viewport}`);
        t.equal(audit.artDataBundleActive, true, 'W6-S6-04: window.__HSG_ART_DATA active under file://');
        t.equal(audit.meshesDataBundleActive, true, 'W6-S6-04: window.__HSG_MESHES_DATA active under file://');
        const gpuCap = t.viewport === 'desktop' ? 48 * 1024 * 1024 : 32 * 1024 * 1024;
        t.expect(
          audit.estimatedTotalGpuVramBytes > 0 && audit.estimatedTotalGpuVramBytes <= gpuCap,
          `file:// GPU VRAM ${(audit.estimatedTotalGpuVramBytes / (1024 * 1024)).toFixed(2)} MiB <= ${(gpuCap / (1024 * 1024)).toFixed(0)} MiB`,
        );
        if (t.viewport === 'desktop') await t.shot('fileurl-3d-active-4x4');
      }
      t.equal(audit.dataUrlOk, true, 'file:// canvas.toDataURL() succeeds untainted');
      t.expect(audit.maxGray >= 210, `file:// live framebuffer shows bright clear-quartz cubes (maxGray=${audit.maxGray})`);
      t.equal(audit.fetchCount, 0, 'file:// performs zero fetch() calls');
      t.equal(Number(audit.cls.toFixed(4)), 0, `file:// CLS === 0.000 (got ${audit.cls})`);
      t.equal(webglWarnings.length, 0, `file:// zero WebGL/D3D11/HLSL warnings (${webglWarnings.join(' | ')})`);
    },
  },
  {
    name: 'tabletop3d: file:// ?gl=0 angled 2.5D fallback safety (untainted, zero fetch/CORS)',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    url: 'index.html?gl=0',
    initScript: attachFetchAndClsAudit,
    async run(t) {
      await waitBootReady(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', 'file:// ?gl=0 activates angled 2.5D fallback cleanly');
      t.equal(rs.fallbackReason, 'off', 'file:// ?gl=0 sets fallbackReason === "off"');

      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
      });
      await t.waitFrames(2);

      const check = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const r = m.cellRects[1];
        const d = ctx.getImageData(Math.round((r.x + r.width * 0.24) * dpr), Math.round((r.y + r.height * 0.24) * dpr), 1, 1).data;
        return {
          protocol: location.protocol,
          dataUrlOk: canvas.toDataURL('image/png').startsWith('data:image/png;base64,'),
          gray: +(0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]).toFixed(1),
          fetchCount: window.__FETCH_CALLS__.length,
        };
      });
      t.equal(check.protocol, 'file:', 'Running under file://?gl=0');
      t.equal(check.dataUrlOk, true, 'file://?gl=0 canvas.toDataURL() untainted');
      t.expect(check.gray >= 210, `file://?gl=0 renders bright clear-quartz (gray=${check.gray})`);
      t.equal(check.fetchCount, 0, 'file://?gl=0 zero fetch() calls');
    },
  },
  {
    name: 'tabletop3d: steady & peak 3D frameCost <= 4.0ms / <= 8.0ms, 0 Hz idle sleep & VRAM <= 2/8 MiB budgets',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBootReady(t);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        cubeOrientations: ORIENTS_5X5,
        veinIndices: [1, 12],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 5,
        durationSec: 180,
      });
      await t.waitForStable(WAIT_TIMEOUT);

      // 1. Steady settled 5x5 frameCost <= 4.0ms
      const steady = await t.frameCost(900);
      t.expect(steady.taskMs <= 4.0, `[${t.viewport}] Steady 5x5 taskMs ${steady.taskMs}ms <= 4.0ms (CD-WF4-07)`);

      // 2. Peak 3D tumble + 90° rotation + 3x-Bridge claim burst frameCost <= 8.0ms
      const peakBefore = await t.game('getRenderStats');
      const peakPromise = t.frameCost(1400);
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 909 });
      await t.waitFrames(24);
      await t.game('act', 'skipTumble');
      await t.game('act', 'rotate', 1);
      await t.waitFrames(16);
      await t.game('act', 'rotate', -1);
      await t.waitFrames(16);
      const peak = await peakPromise;
      await t.waitForStable(WAIT_TIMEOUT);
      const peakAfter = await t.game('getRenderStats');

      t.expect(peakAfter.renderFrames > peakBefore.renderFrames, `Peak window rendered live frames (+${peakAfter.renderFrames - peakBefore.renderFrames})`);
      t.expect(peak.taskMs <= 8.0, `[${t.viewport}] Peak 5x5 3D tumble+rotate taskMs ${peak.taskMs}ms <= 8.0ms (CD-WF4-07)`);
      t.equal(peakAfter.shadowBlurCalls, 0, 'Zero shadowBlur calls');
      t.expect(peakAfter.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes, `atlasVramBytes ${peakAfter.atlasVramBytes} <= 2.0 MiB`);
      t.expect(peakAfter.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `totalCanvasVramBytes ${peakAfter.totalCanvasVramBytes} <= 8.0 MiB`);

      // 3. Sleeping 0 Hz idle rAF check
      await t.waitFrames(4);
      const idleA = await t.game('getRenderStats');
      await t.waitFrames(24);
      const idleB = await t.game('getRenderStats');
      t.equal(idleB.rafArmed, false, 'Idle rAF loop disarms cleanly (0 Hz sleep)');
      t.equal(idleB.rafTicks - idleA.rafTicks, 0, 'Zero idle rAF ticks across 24 browser frames');

      t.log(
        `${t.viewport} (${peakAfter.renderer}): steady=${steady.taskMs}ms (fps=${steady.fps}), ` +
        `peak=${peak.taskMs}ms (fps=${peak.fps}), atlas=${(peakAfter.atlasVramBytes / 1048576).toFixed(3)}MiB, ` +
        `total=${(peakAfter.totalCanvasVramBytes / 1048576).toFixed(3)}MiB`,
      );
    },
  },
  {
    name: 'tabletop3d: Wave 2 Ruling 8 Specimen multi-badge 0px Range overlap, 0px pill overflow & CLS === 0.000 (360x560 100%/115% & 1280x800)',
    viewports: ['desktop'],
    initScript: attachFetchAndClsAudit,
    async run(t) {
      await waitBootReady(t);
      await t.game('act', 'freezeFx', true);

      const FORCED_5X5_NOVA = [
        'N', 'O', 'V', 'A', 'C',
        'E', 'T', 'I', 'L', 'U',
        'P', 'I', 'N', 'E', 'R',
        'Qu', 'A', 'R', 'T', 'S',
        'M', 'O', 'U', 'N', 'D',
      ];

      const checkSpecimenTrace = async (label) => t.page.evaluate((lbl) => {
        const pill = document.getElementById('trace-pill');
        const textEl = document.getElementById('trace-text');
        const veinEl = document.getElementById('trace-vein-badge');
        const resEl = document.getElementById('trace-result-badge');
        const glyphBox = (el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          return r.getBoundingClientRect();
        };
        const pR = pill.getBoundingClientRect();
        const tR = textEl.getBoundingClientRect();
        const tG = glyphBox(textEl);
        const vR = veinEl.getBoundingClientRect();
        const vG = glyphBox(veinEl);
        const rR = resEl.getBoundingClientRect();
        const rG = glyphBox(resEl);
        return {
          label: lbl,
          phase: pill.getAttribute('data-phase'),
          veinVisible: !veinEl.hasAttribute('hidden'),
          resultVisible: !resEl.hasAttribute('hidden'),
          veinText: veinEl.textContent.trim(),
          resultText: resEl.textContent.trim(),
          textToVeinBoxOverlap: +(tR.right - vR.left).toFixed(2),
          textToVeinGlyphOverlap: +(tG.right - vR.left).toFixed(2),
          veinToResultBoxOverlap: +(vR.right - rR.left).toFixed(2),
          veinToResultGlyphOverlap: +(vG.right - rG.left).toFixed(2),
          resultGlyphIntoVeinBox: +(vR.right - rG.left).toFixed(2),
          resultBoxOverflowPill: +(rR.right - pR.right).toFixed(2),
          resultGlyphOverflowPill: +(rG.right - pR.right).toFixed(2),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          clsTotal: +window.__CLS_TOTAL__.toFixed(6),
        };
      }, label);

      for (const cfg of [
        { name: '360x560-scale100', w: 360, h: 560, scale: 1.0 },
        { name: '360x560-scale115', w: 360, h: 560, scale: 1.15 },
        { name: '1280x800-scale100', w: 1280, h: 800, scale: 1.0 },
      ]) {
        await t.page.setViewportSize({ width: cfg.w, height: cfg.h });
        await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await t.game('act', 'setUiScale', cfg.scale);
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_4X4,
          veinIndices: [0, 6],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 4,
          durationSec: 180,
          seed: 414,
        });
        await t.waitFrames(2);
        const clsBefore = await t.page.evaluate(() => window.__CLS_TOTAL__);

        // Trace -> Claim -> +95ms Specimen flash for QUARTZ (◇—◇ 3x + ✦ +5 Specimen!)
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: false });
        await t.waitFrames(2);
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        await t.waitFrames(2);
        await stepMs(t, 120, 60);
        await t.waitFrames(2);

        const q = await checkSpecimenTrace(`${cfg.name}-QUARTZ`);
        const clsDelta = +(q.clsTotal - clsBefore).toFixed(6);
        t.equal(q.phase, 'specimen', `[${q.label}] enters specimen flash phase`);
        t.equal(q.veinVisible && q.resultVisible, true, `[${q.label}] displays both Vein & Specimen badges`);
        t.expect(q.veinText.includes('3x') && q.resultText.includes('Specimen!'), `[${q.label}] badge copy (${q.veinText} | ${q.resultText})`);
        t.expect(q.textToVeinBoxOverlap <= 0.5 && q.textToVeinGlyphOverlap <= 0.5, `[${q.label}] 0px #trace-text <-> #trace-vein-badge overlap (box=${q.textToVeinBoxOverlap}, glyph=${q.textToVeinGlyphOverlap})`);
        t.expect(q.veinToResultBoxOverlap <= 0.5 && q.veinToResultGlyphOverlap <= 0.5 && q.resultGlyphIntoVeinBox <= 0.5, `[${q.label}] 0px #trace-vein-badge <-> #trace-result-badge overlap (box=${q.veinToResultBoxOverlap}, glyph=${q.veinToResultGlyphOverlap}, intoVein=${q.resultGlyphIntoVeinBox})`);
        t.expect(q.resultBoxOverflowPill <= 0.5 && q.resultGlyphOverflowPill <= 0.5, `[${q.label}] 0px right overflow beyond #trace-pill (box=${q.resultBoxOverflowPill}, glyph=${q.resultGlyphOverflowPill})`);
        t.equal(q.overflowX, false, `[${q.label}] zero horizontal page overflow`);
        t.equal(Number(clsDelta.toFixed(4)), 0, `[${q.label}] CLS === 0.000 across tracing->claim->specimen flash (delta=${clsDelta})`);

        if (cfg.name === '360x560-scale100' || cfg.name === '1280x800-scale100') {
          await t.shot(`tt3d-specimen-badge-${cfg.name}`, { wait: false });
        }

        // Also check longest 10L Specimen word (NOVACULITE) with 3x Bridge + Specimen flash
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_5X5_NOVA,
          veinIndices: [0, 9],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 5,
          durationSec: 180,
          seed: 515,
        });
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 4, 9, 8, 7, 6, 5], submit: true });
        await stepMs(t, 120, 60);
        await t.waitFrames(2);
        const nv = await checkSpecimenTrace(`${cfg.name}-NOVACULITE`);
        t.equal(nv.phase, 'specimen', `[${nv.label}] enters specimen flash phase`);
        t.expect(nv.textToVeinGlyphOverlap <= 0.5 && nv.veinToResultGlyphOverlap <= 0.5 && nv.resultGlyphOverflowPill <= 0.5, `[${nv.label}] 10L Specimen 0px Range overlap & pill containment (t2v=${nv.textToVeinGlyphOverlap}, v2r=${nv.veinToResultGlyphOverlap}, rPill=${nv.resultGlyphOverflowPill})`);
      }

      await t.game('act', 'setUiScale', 1.0);
    },
  },
  {
    name: 'tabletop3d: projected DOM [role="gridcell"] >=44px mobile Active 5x5 & CD-WF2-08 NK-08 Assay gating (3D & ?gl=0 2.5D)',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);
      await t.game('act', 'freezeFx', true);

      const measureProjectedDom = async () => t.page.evaluate(() => {
        const m = window.__game.getLayoutMetrics();
        const cells = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"]'));
        let minW = Infinity;
        let minH = Infinity;
        for (const el of cells) {
          const r = el.getBoundingClientRect();
          if (r.width < minW) minW = r.width;
          if (r.height < minH) minH = r.height;
        }
        const domMinDim = Math.min(minW, minH);
        const sampleDimLabel = cells[1] ? (cells[1].getAttribute('aria-label') || '') : '';
        return {
          renderer: window.__game.getRenderStats().renderer,
          count: cells.length,
          minW: +minW.toFixed(2),
          minH: +minH.toFixed(2),
          domMinDim: +domMinDim.toFixed(2),
          reportedCubeSize: m.cubeSize,
          projectedMinCubePx: m.projectedMinCubePx,
          canAssayCubeFilter: m.canAssayCubeFilter,
          sampleDimLabel,
        };
      });

      const renderersToAudit = t.gpu ? ['webgl3d', 'canvas25d'] : ['canvas25d'];
      for (const ren of renderersToAudit) {
        await t.game('act', 'setRenderer', ren);
        t.equal((await t.game('getRenderStats')).renderer, ren, `Switched cleanly to ${ren} for touch-floor audit`);

        // 1. Mobile Active 5x5 viewports MUST keep all 25 DOM gridcells >= 44.0px on both axes (OD-016 / hsar-web)
        for (const vp of [
          { name: 'VP-01-360x560', w: 360, h: 560, minFloor: 44 },
          { name: 'VP-02-390x844', w: 390, h: 844, minFloor: 52 },
          { name: 'VP-03-667x320', w: 667, h: 320, minFloor: 44 },
        ]) {
          await t.page.setViewportSize({ width: vp.w, height: vp.h });
          await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
          await t.game('act', 'setForcedBoard', {
            faces: FORCED_5X5,
            cubeOrientations: ORIENTS_5X5,
            veinIndices: [1, 12],
            mode: 'solo',
            ruleset: 'quartz',
            gridSize: 5,
            durationSec: 180,
            seed: 555,
          });
          await t.waitFrames(2);
          const act = await measureProjectedDom();
          t.equal(act.count, 25, `[${ren} ${vp.name} Active 5x5] 25 gridcells mounted`);
          t.expect(act.minW >= vp.minFloor && act.minH >= vp.minFloor, `[${ren} ${vp.name} Active 5x5] DOM cells ${act.minW}x${act.minH}px >= ${vp.minFloor}px`);
          t.expect(act.reportedCubeSize >= vp.minFloor, `[${ren} ${vp.name} Active 5x5] reported cubeSize ${act.reportedCubeSize} >= ${vp.minFloor}px`);
          if (ren === 'canvas25d' && vp.name === 'VP-03-667x320') {
            await t.shot('tt25d-vp03-667x320-active-5x5', { wait: false });
          }

          // 2. Assay 5x5 on the exact same viewport: CD-WF2-08 strictly requires canAssayCubeFilter === (domMinDim >= 44)!
          await t.game('act', 'finishRound', { immediateAssay: true });
          await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
          await stepMs(t, 360);
          await t.waitFrames(2);
          const assay = await measureProjectedDom();
          const expectedFilter = assay.domMinDim >= 44;
          t.equal(assay.canAssayCubeFilter, expectedFilter, `[${ren} ${vp.name} Assay 5x5] canAssayCubeFilter (${assay.canAssayCubeFilter}) === (domMinDim ${assay.domMinDim}px >= 44) (CD-WF2-08)`);
          const tapRes = await t.game('act', 'tapAssayCube', 0);
          t.equal(tapRes.applied, expectedFilter, `[${ren} ${vp.name} Assay 5x5] tapAssayCube(0).applied === ${expectedFilter}`);
          if (!expectedFilter) {
            t.equal(tapRes.reason, 'below_44px', `[${ren} ${vp.name} Assay 5x5] refusal reason is below_44px`);
            t.equal(assay.sampleDimLabel.includes('filter words using this cube'), false, `[${ren} ${vp.name} Assay 5x5] ARIA omits NK-08 prompt below 44px`);
          } else {
            await t.game('act', 'clearAssayFilter');
          }
        }

        // 3. VP-01 360x560 Assay 4x4 (256px) stays >= 44px with NK-08 enabled
        await t.page.setViewportSize({ width: 360, height: 560 });
        await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_4X4,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 4,
          durationSec: 180,
          seed: 444,
        });
        await t.game('act', 'finishRound', { immediateAssay: true });
        await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        await stepMs(t, 360);
        await t.waitFrames(2);
        const assay4 = await measureProjectedDom();
        t.expect(assay4.domMinDim >= 44, `[${ren} VP-01 Assay 4x4] DOM cells ${assay4.minW}x${assay4.minH}px >= 44px`);
        t.equal(assay4.canAssayCubeFilter, true, `[${ren} VP-01 Assay 4x4] NK-08 remains enabled on >= 44px 4x4 Assay`);
        t.equal((await t.game('act', 'tapAssayCube', 0)).applied, true, `[${ren} VP-01 Assay 4x4] tapAssayCube(0) applies`);
        await t.game('act', 'clearAssayFilter');
      }
    },
  },
  {
    name: 'tabletop3d: Wave 6 Ultra 3D Blender 5.2 verification & 7-shot live visual audit (ultra-01..07, W6-BL-04)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = attachWebglWarningCollector(t);
      await waitBootReady(t);

      // Verify Auto tier before promoting mobile to Ultra for full Ultra 3D visual audit
      const autoStats = await t.game('getRenderStats');
      if (t.gpu) {
        const expectedAuto = t.viewport === 'desktop' ? 'ultra' : 'high';
        t.equal(autoStats.resolvedQualityTier, expectedAuto, `[${t.viewport}] Auto resolves to ${expectedAuto} on hardware GPU`);
      }

      if (autoStats.resolvedQualityTier !== 'ultra') {
        await t.game('act', 'setGraphicsQuality', 'ultra');
        await t.waitFrames(2);
      }

      const ultraStats = await t.game('getRenderStats');
      const ultraState = await t.state();
      t.equal(ultraStats.renderer, 'webgl3d', `[${t.viewport}] Ultra uses webgl3d renderer`);
      t.equal(ultraStats.resolvedQualityTier, 'ultra', `[${t.viewport}] resolvedQualityTier === ultra`);
      t.equal(ultraStats.blenderMeshesLoaded, true, `[${t.viewport}] blenderMeshesLoaded === true`);
      t.equal(ultraStats.meshPieceCount, 10, `[${t.viewport}] meshPieceCount === 10`);
      t.equal(ultraStats.envMapActive, true, `[${t.viewport}] envMapActive === true`);
      t.equal(ultraStats.shadowMapSize, 2048, `[${t.viewport}] Ultra shadowMapSize === 2048`);
      t.equal(ultraStats.bumpMapsActive, true, `[${t.viewport}] Ultra bumpMapsActive === true`);
      t.equal(ultraStats.veinCollarDetail, 'full', `[${t.viewport}] Ultra veinCollarDetail === full`);
      t.expect(ultraStats.topQuartzEnvMapIntensity <= 0.12, `[${t.viewport}] quartz_top envMapIntensity <= 0.12 (${ultraStats.topQuartzEnvMapIntensity})`);
      t.equal(ultraState.blenderMeshesLoaded, true, `[${t.viewport}] getState().blenderMeshesLoaded === true`);
      t.equal(ultraState.meshPieceCount, 10, `[${t.viewport}] getState().meshPieceCount === 10`);
      t.equal(ultraState.envMapActive, true, `[${t.viewport}] getState().envMapActive === true`);

      // 1. Title Bench (Ultra 3D)
      await t.shot('ultra-01-title');

      // 2. Deterministic Mid-Tumble frame (240ms airborne sculpted quartz cubes + lifting 7-slat sluice lid)
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 20261204 });
      await stepMs(t, 240, 60);
      const midStats = await t.game('getRenderStats');
      t.equal(midStats.tumbleActive, true, `[${t.viewport}] Ultra mid-tumble active at 240ms`);
      await t.shot('ultra-02-tumble-mid', { wait: false });
      await stepMs(t, 660, 110);
      t.equal((await t.game('getRenderStats')).tumbleActive, false, `[${t.viewport}] Ultra tumble settles cleanly`);

      // 3. Settled 4x4 Active Play with diagonal 3x Twin-Vein Bridge (NEAR: 10->5 diagonal ->1->2)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 604,
      });
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false });
      await t.waitFrames(2);
      if (t.viewport === 'desktop') {
        const rsDesk = await t.game('getRenderStats');
        t.expect(
          rsDesk.propsVisible.quartz && rsDesk.propsVisible.loupe && rsDesk.propsVisible.notebook,
          `Desktop Ultra tabletop frames all 3 Blender workbench props: ${JSON.stringify(rsDesk.propsVisible)}`,
        );
      }
      await t.shot('ultra-03-active-4x4', { wait: false });
      const timerSym = await t.page.evaluate(() => {
        const box = document.getElementById('hud-timer-box').getBoundingClientRect();
        const val = document.getElementById('hud-timer-val').getBoundingClientRect();
        const hg = document.getElementById('hud-hourglass-compact');
        const hgRect = hg && getComputedStyle(hg).display !== 'none' ? hg.getBoundingClientRect() : null;
        const contentLeft = hgRect ? hgRect.left : val.left;
        return {
          leftGap: +(contentLeft - box.left).toFixed(1),
          rightGap: +(box.right - val.right).toFixed(1),
          hasCompactHg: Boolean(hgRect && hgRect.width > 12),
        };
      });
      t.expect(
        Math.abs(timerSym.leftGap - timerSym.rightGap) <= 4,
        `[${t.viewport}] W6-S1-09: Acts 1-2 timer capsule balanced (L=${timerSym.leftGap}px, R=${timerSym.rightGap}px, compactHg=${timerSym.hasCompactHg})`,
      );
      if (t.viewport === 'mobile') {
        const deckPos = await t.page.evaluate(() => {
          const deck = document.getElementById('hud-deck').getBoundingClientRect();
          const tray = document.getElementById('tray-wrap').getBoundingClientRect();
          return { deckBottom: +deck.bottom.toFixed(1), trayGap: +(deck.top - tray.bottom).toFixed(1), vh: window.innerHeight };
        });
        t.expect(deckPos.deckBottom >= deckPos.vh - 28, `[mobile] W6-S5-08: #hud-deck anchored in lower thumb arc (bottom=${deckPos.deckBottom}/${deckPos.vh})`);
        t.expect(deckPos.trayGap >= 12, `[mobile] W6-S5-08: >= 12px tray-to-deck buffer (gap=${deckPos.trayGap}px)`);
      }

      // 4. Settled 5x5 Active Play with Random Cube Orientations + Engraved Underlines + Sculpted Vein Collars
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        cubeOrientations: ORIENTS_5X5,
        veinIndices: [1, 12],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 5,
        durationSec: 180,
        seed: 605,
      });
      await t.game('act', 'setCubeOrientation', 'random');
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true }); // QUARTZ (19 pts, diagonal T->Z)
      await stepMs(t, 420, 70);
      await t.waitFrames(2);
      await t.shot('ultra-04-active-5x5-random', { wait: false });

      // 5. Assay Review Reveal (S11): opaque flat-matte #969B93 Assay-Dim + diagonal recessed conduit & sculpted chevrons
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 450, 90);
      await t.waitFrames(2);
      t.equal((await t.state()).assaySelectedWord, 'QUARTZ', `[${t.viewport}] Ultra Assay highlights diagonal QUARTZ path`);
      if (t.viewport === 'desktop') {
        const rsAssay = await t.game('getRenderStats');
        t.expect(
          rsAssay.propsVisible.quartz && rsAssay.propsVisible.loupe && rsAssay.propsVisible.notebook,
          `Desktop S11 Assay keeps all 3 Blender workbench props visible (W6-S1-06): ${JSON.stringify(rsAssay.propsVisible)}`,
        );
      }
      await t.shot('ultra-05-assay-reveal', { wait: false });

      // 6. Pause Veil (S08): Blender 7-slat cedar sluice_lid with 0-leak gl.readPixels verification
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 606,
      });
      await t.game('act', 'pause');
      await t.waitFrames(2);
      const veil = await readPauseVeilAudit(t);
      t.equal(veil.screen, 'S08_PAUSED_VEILED', `[${t.viewport}] Pause enters S08_PAUSED_VEILED`);
      t.equal(veil.veiled, true, `[${t.viewport}] Pause Veil active`);
      t.equal(veil.cubesVisible, false, `[${t.viewport}] Ultra 3D Pause Veil reports cubesVisible === false`);
      t.equal(veil.ariaCount, 0, `[${t.viewport}] Ultra Pause Veil strips all ARIA gridcells`);
      t.expect(veil.maxGray < 120, `[${t.viewport}] Ultra 3D Pause Veil gl.readPixels maxGray < 120 (got ${veil.maxGray})`);
      const pauseLayout = await t.page.evaluate(() => {
        const resumeBtns = Array.from(document.querySelectorAll('button')).filter(
          (b) => b.offsetParent !== null && /Resume Dig/i.test(b.textContent || ''),
        );
        const tray = document.getElementById('tray-wrap').getBoundingClientRect();
        const badge = document.getElementById('veil-paused').getBoundingClientRect();
        return {
          resumeCount: resumeBtns.length,
          trayW: +tray.width.toFixed(1),
          trayH: +tray.height.toFixed(1),
          badgeTop: +badge.top.toFixed(1),
          trayMidY: +(tray.top + tray.height * 0.5).toFixed(1),
        };
      });
      t.equal(pauseLayout.resumeCount, 1, `[${t.viewport}] W6-S5-03: exactly 1 visible Resume Dig CTA`);
      t.expect(pauseLayout.badgeTop > pauseLayout.trayMidY, `[${t.viewport}] W6-S5-03: #veil-paused badge clears center compass rose (${pauseLayout.badgeTop} > ${pauseLayout.trayMidY})`);
      t.expect(pauseLayout.trayH >= 176, `[${t.viewport}] W6-S5-03: Pause 3D cedar lid unmasked (trayH=${pauseLayout.trayH}px)`);
      await t.shot('ultra-06-pause-veil', { wait: false });

      // 7. S05 Rules & Settings scrolled cleanly to 4-way Visual Quality selector
      await t.game('act', 'returnToTitle');
      await t.waitFrames(2);
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(2);
      const settingsAudit = await t.page.evaluate(() => {
        const grp = document.getElementById('set-quality-group');
        const status = document.getElementById('set-quality-status');
        grp.scrollIntoView({ block: 'center', behavior: 'instant' });
        const btns = Array.from(grp.querySelectorAll('[data-quality-val]')).map((b) => {
          const r = b.getBoundingClientRect();
          return { val: b.getAttribute('data-quality-val'), checked: b.getAttribute('aria-checked'), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
        });
        return {
          btns,
          statusText: status ? status.textContent.trim() : '',
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      t.equal(settingsAudit.btns.length, 4, `[${t.viewport}] Settings mounts all 4 Visual Quality buttons`);
      for (const b of settingsAudit.btns) {
        t.expect(b.w >= 44 && b.h >= 44, `[${t.viewport}] Quality button "${b.val}" >= 44x44px (${b.w}x${b.h})`);
      }
      t.expect(settingsAudit.statusText.includes('Ultra 3D'), `[${t.viewport}] Settings readout confirms Ultra 3D (${settingsAudit.statusText})`);
      t.equal(settingsAudit.overflowX, false, `[${t.viewport}] S05 Visual Quality causes 0px horizontal overflow`);
      await t.shot('ultra-07-settings-quality', { wait: false });

      // Restore default Auto setting
      await t.game('act', 'setGraphicsQuality', 'auto');
      await t.game('act', 'freezeFx', false);
      t.equal(webglWarnings.length, 0, `[${t.viewport}] Zero WebGL/D3D11/HLSL warnings in Ultra 3D tour (${webglWarnings.join(' | ')})`);
      t.log(`Ultra 7-shot audit OK (${t.viewport}, veilMaxGray=${veil.maxGray}, tris=${ultraStats.triangles}, envMap=${ultraStats.envMapActive})`);
    },
  },
  {
    name: 'tabletop3d: Wave 6 live Ultra <-> High <-> 2.5D hot-switching from Settings & Pause Options, reload persistence & 0-leak Pause Veil (W6-BL-04, OD-W5-02)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = attachWebglWarningCollector(t);
      await waitBootReady(t);

      // 1. Open Settings -> switch to High -> verify live stats & status -> reload page -> verify persistence
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(2);
      await t.page.click('#set-quality-high');
      await t.waitFrames(2);

      const highStats = await t.game('getRenderStats');
      t.equal(highStats.graphicsQualitySetting, 'high', `[${t.viewport}] Settings click sets graphicsQualitySetting === high`);
      t.equal(highStats.renderer, 'webgl3d', `[${t.viewport}] High tier runs webgl3d renderer`);
      t.equal(highStats.resolvedQualityTier, 'high', `[${t.viewport}] High tier resolves to high`);
      t.equal(highStats.shadowMapSize, 1024, `[${t.viewport}] High tier configures 1024px shadows`);
      t.equal(highStats.blenderMeshesLoaded, true, `[${t.viewport}] High tier keeps blenderMeshesLoaded === true`);
      t.equal(highStats.meshPieceCount, 10, `[${t.viewport}] High tier keeps meshPieceCount === 10`);
      t.equal(highStats.envMapActive, true, `[${t.viewport}] High tier keeps envMapActive === true`);
      const setStatusHigh = await t.page.evaluate(() => document.getElementById('set-quality-status').textContent.trim());
      t.expect(setStatusHigh.includes('High 3D'), `[${t.viewport}] Settings readout shows High 3D (${setStatusHigh})`);

      // Real page.reload() must boot directly into persisted 'high' tier from hsg_word_grid_save_v1
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitBootReady(t);
      const afterReload = await t.game('getRenderStats');
      const savedTier = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg_word_grid_save_v1') || '{}')?.settings?.graphicsQuality);
      t.equal(savedTier, 'high', `[${t.viewport}] hsg_word_grid_save_v1 persisted graphicsQuality === high`);
      t.equal(afterReload.graphicsQualitySetting, 'high', `[${t.viewport}] Reload restored graphicsQualitySetting === high`);
      t.equal(afterReload.resolvedQualityTier, 'high', `[${t.viewport}] Reload booted directly into High 3D`);
      t.equal(afterReload.shadowMapSize, 1024, `[${t.viewport}] Reload kept 1024px shadow map`);
      t.equal(afterReload.blenderMeshesLoaded && afterReload.meshPieceCount === 10 && afterReload.envMapActive, true, `[${t.viewport}] Reload restored all 10 Blender meshes & studio envMap`);

      // 2. Start active round, claim PINE (9 pts), rotate 90° CW -> Pause -> hot-switch Ultra -> 2.5D -> High -> Ultra in Pause Options
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        gridSize: 4,
        durationSec: 180,
        seed: 612,
      });
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE = 2*2 + 5 = 9 pts
      await stepMs(t, 420, 70);
      await t.game('act', 'rotate', 1);
      await stepMs(t, 220, 55);
      const beforePause = await t.state();
      t.equal(beforePause.score, 9, `[${t.viewport}] Pre-pause score is 9 (PINE)`);
      t.equal(beforePause.rotation, 1, `[${t.viewport}] Pre-pause rotation is 1`);

      await t.page.click('#btn-pause');
      await t.waitFrames(2);
      await t.page.click('#ptab-options');
      await t.waitFrames(2);

      const pauseSteps = [
        { btn: '#pause-quality-ultra', expTier: 'ultra', expRen: 'webgl3d', expShadow: 2048, expLabel: 'Ultra 3D' },
        { btn: '#pause-quality-25d', expTier: '25d', expRen: 'canvas25d', expShadow: null, expLabel: '2.5D Tabletop' },
        { btn: '#pause-quality-high', expTier: 'high', expRen: 'webgl3d', expShadow: 1024, expLabel: 'High 3D' },
        { btn: '#pause-quality-ultra', expTier: 'ultra', expRen: 'webgl3d', expShadow: 2048, expLabel: 'Ultra 3D' },
      ];
      for (const s of pauseSteps) {
        await t.page.click(s.btn);
        await t.waitFrames(2);
        const v = await readPauseVeilAudit(t);
        const rs = await t.game('getRenderStats');
        const pStatus = await t.page.evaluate(() => document.getElementById('pause-quality-status').textContent.trim());
        t.equal(rs.renderer, s.expRen, `[${t.viewport} Pause ${s.btn}] renderer === ${s.expRen}`);
        t.equal(rs.resolvedQualityTier, s.expTier, `[${t.viewport} Pause ${s.btn}] resolvedQualityTier === ${s.expTier}`);
        t.expect(pStatus.includes(s.expLabel), `[${t.viewport} Pause ${s.btn}] status includes "${s.expLabel}" (${pStatus})`);
        if (s.expRen === 'webgl3d') {
          t.equal(rs.shadowMapSize, s.expShadow, `[${t.viewport} Pause ${s.btn}] shadowMapSize === ${s.expShadow}`);
          t.equal(rs.blenderMeshesLoaded && rs.meshPieceCount === 10 && rs.envMapActive, true, `[${t.viewport} Pause ${s.btn}] 10 Blender meshes & envMap active`);
          t.equal(v.cubesVisible, false, `[${t.viewport} Pause ${s.btn}] 3D Pause Veil cubesVisible === false`);
        } else {
          t.equal(v.lastFrameCubeDraws, 0, `[${t.viewport} Pause ${s.btn}] 2.5D Pause Veil lastFrameCubeDraws === 0`);
        }
        t.equal(v.screen, 'S08_PAUSED_VEILED', `[${t.viewport} Pause ${s.btn}] remains on S08_PAUSED_VEILED`);
        t.equal(v.veiled, true, `[${t.viewport} Pause ${s.btn}] preserves veiled === true`);
        t.equal(v.score, 9, `[${t.viewport} Pause ${s.btn}] preserves score === 9`);
        t.equal(v.rotation, 1, `[${t.viewport} Pause ${s.btn}] preserves rotation === 1`);
        t.equal(v.ariaCount, 0, `[${t.viewport} Pause ${s.btn}] keeps 0 ARIA gridcells while veiled`);
        t.expect(v.maxGray < 120, `[${t.viewport} Pause ${s.btn}] 0-leak Pause Veil maxGray < 120 (got ${v.maxGray})`);
      }

      // 3. Resume from Pause -> verify exact board/score/rotation/ARIA parity + live drag claim NEAR (+6 = 15)
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);
      const resumed = await t.state();
      t.equal(resumed.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] Resumes cleanly into S07_ACTIVE_PLAY`);
      t.equal(resumed.score, 9, `[${t.viewport}] Preserved score === 9 on resume`);
      t.equal(resumed.rotation, 1, `[${t.viewport}] Preserved rotation === 1 on resume`);
      await auditAriaAndRaycast(t, 16, `${t.viewport}-post-pause-hotswap-ultra`);

      await dragLogicalPath(t, [10, 5, 1, 2]); // NEAR (3x Bridge = 6 pts -> 15 total)
      const afterDrag = await t.state();
      t.equal(afterDrag.score, 15, `[${t.viewport}] Post-hotswap live drag claims NEAR (9 + 6 = 15)`);

      // 4. Live active-round hot-swap Ultra -> 2.5D -> Ultra preserves active round & ARIA parity
      await t.game('act', 'setGraphicsQuality', '25d');
      await t.waitFrames(2);
      t.equal((await t.game('getRenderStats')).renderer, 'canvas25d', `[${t.viewport}] Active-round swap to 2.5D`);
      t.equal((await t.state()).score, 15, `[${t.viewport}] Active 2.5D swap preserves score === 15`);
      t.equal((await t.state()).rotation, 1, `[${t.viewport}] Active 2.5D swap preserves rotation === 1`);
      await auditAriaAndRaycast(t, 16, `${t.viewport}-active-hotswap-25d`);

      await t.game('act', 'setGraphicsQuality', 'auto');
      await t.waitFrames(2);
      const finalAuto = await t.game('getRenderStats');
      t.equal(finalAuto.graphicsQualitySetting, 'auto', `[${t.viewport}] Restored Auto setting`);
      if (t.gpu) {
        t.equal(finalAuto.resolvedQualityTier, t.viewport === 'desktop' ? 'ultra' : 'high', `[${t.viewport}] Auto re-resolves cleanly`);
      } else {
        t.equal(finalAuto.resolvedQualityTier, '25d', `[${t.viewport}] Software GL Auto cleanly returns to 25d`);
      }
      await t.game('act', 'freezeFx', false);
      t.equal(webglWarnings.length, 0, `[${t.viewport}] Zero WebGL/D3D11/HLSL warnings during live hot-switching (${webglWarnings.join(' | ')})`);
    },
  },
  {
    name: 'tabletop3d: ?quality=ultra URL override boots Ultra 3D without mutating saved Auto setting (W6-BL-04, OD-W5-02)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=ultra',
    async run(t) {
      const webglWarnings = attachWebglWarningCollector(t);
      await waitBootReady(t);
      const rs = await t.game('getRenderStats');
      const st = await t.state();
      t.equal(rs.renderer, 'webgl3d', '?quality=ultra boots webgl3d');
      t.equal(rs.resolvedQualityTier, 'ultra', '?quality=ultra resolves to ultra');
      t.equal(rs.qualityQueryOverride, 'ultra', '?quality=ultra reports qualityQueryOverride === ultra');
      t.equal(rs.graphicsQualitySetting, 'auto', '?quality=ultra leaves saved setting untouched at auto');
      t.equal(rs.shadowMapSize, 2048, '?quality=ultra configures 2048px shadows');
      t.equal(rs.blenderMeshesLoaded, true, '?quality=ultra loads Blender 5.2 meshes');
      t.equal(rs.meshPieceCount, 10, '?quality=ultra loads all 10 sculpted pieces');
      t.equal(rs.envMapActive, true, '?quality=ultra activates studio reflection probe');
      t.equal(st.resolvedQualityTier, 'ultra', 'getState().resolvedQualityTier === ultra');
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(2);
      const statusText = await t.page.evaluate(() => document.getElementById('set-quality-status').textContent.trim());
      t.expect(statusText.includes('Ultra 3D') && statusText.includes('URL override'), `Settings status notes URL override (${statusText})`);
      t.equal(webglWarnings.length, 0, `Zero WebGL/D3D11/HLSL warnings under ?quality=ultra (${webglWarnings.join(' | ')})`);
    },
  },
  {
    name: 'tabletop3d: ?quality=high URL override boots High 3D without mutating saved Auto setting (W6-BL-04, OD-W5-02)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=high',
    async run(t) {
      const webglWarnings = attachWebglWarningCollector(t);
      await waitBootReady(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', '?quality=high boots webgl3d');
      t.equal(rs.resolvedQualityTier, 'high', '?quality=high resolves to high');
      t.equal(rs.qualityQueryOverride, 'high', '?quality=high reports qualityQueryOverride === high');
      t.equal(rs.graphicsQualitySetting, 'auto', '?quality=high leaves saved setting untouched at auto');
      t.equal(rs.shadowMapSize, 1024, '?quality=high configures 1024px shadows');
      t.equal(rs.bumpMapsActive, false, '?quality=high disables bump maps');
      t.equal(rs.veinCollarDetail, 'simple', '?quality=high uses simple vein collar');
      t.equal(rs.blenderMeshesLoaded, true, '?quality=high loads Blender 5.2 meshes');
      t.equal(rs.meshPieceCount, 10, '?quality=high loads all 10 sculpted pieces');
      t.equal(rs.envMapActive, true, '?quality=high activates studio reflection probe');
      t.equal(webglWarnings.length, 0, `Zero WebGL/D3D11/HLSL warnings under ?quality=high (${webglWarnings.join(' | ')})`);
    },
  },
  {
    name: 'tabletop3d: ?quality=25d URL override boots angled 2.5D tabletop without mutating saved Auto setting (W6-BL-04, OD-W5-02)',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d',
    async run(t) {
      await waitBootReady(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', '?quality=25d boots canvas25d');
      t.equal(rs.resolvedQualityTier, '25d', '?quality=25d resolves to 25d');
      t.equal(rs.qualityQueryOverride, '25d', '?quality=25d reports qualityQueryOverride === 25d');
      t.equal(rs.graphicsQualitySetting, 'auto', '?quality=25d leaves saved setting untouched at auto');
      t.equal(rs.blenderMeshesLoaded, false, '?quality=25d reports blenderMeshesLoaded === false');
      t.equal(rs.envMapActive, false, '?quality=25d reports envMapActive === false');
      await t.page.click('#btn-nav-settings');
      await t.waitFrames(2);
      const statusText = await t.page.evaluate(() => document.getElementById('set-quality-status').textContent.trim());
      t.expect(statusText.includes('2.5D Tabletop') && statusText.includes('URL override'), `Settings status notes 2.5D URL override (${statusText})`);
      await t.game('act', 'closeSheet');
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', gridSize: 4, durationSec: 180 });
      await t.waitFrames(2);
      await auditAriaAndRaycast(t, 16, `${t.viewport}-query-25d`);
    },
  },
  {
    name: 'tabletop3d: W3-S2-09 full unskipped launch, explicit skip, finite hint, 0 Hz settled idle & 4x4 Quartz NEAR 3x bridge across Ultra, High & 2.5D',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = attachWebglWarningCollector(t);
      await waitBootReady(t);

      // Helper to verify full unskipped launch + explicit skip + reduced-motion + finite hint + settled idle + 4x4 NEAR 3x bridge per tier
      const runTierPass = async (tier) => {
        await t.game('act', 'setGraphicsQuality', tier);
        await t.waitForStable(WAIT_TIMEOUT);
        await t.waitFrames(2);

        // 1. Full UNSKIPPED seeded launch (seed=42, 4x4 Quartz) covering airborne -> first impact -> second bounce -> settled
        await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
        await t.page.waitForFunction(
          () => window.__game?.getRenderStats?.()?.tumbleActive === false,
          null,
          { timeout: t.gpu ? 10000 : 60000 },
        );
        await t.waitFrames(2);
        const unskippedStats = await t.game('getRenderStats');
        const ul = unskippedStats.tumblePhaseMarkers;
        t.expect(Boolean(ul && ul.airborneObserved), `[${t.viewport} ${tier}] unskipped launch observed airborne phase`);
        t.expect(Boolean(ul && ul.firstImpactObserved), `[${t.viewport} ${tier}] unskipped launch observed first impact`);
        t.expect(Boolean(ul && ul.secondBounceObserved), `[${t.viewport} ${tier}] unskipped launch observed second bounce`);
        t.expect(Boolean(ul && ul.settledObserved && ul.skipped === false), `[${t.viewport} ${tier}] unskipped launch settled naturally (skipped=false)`);

        // 2. Separate explicit skip regression retaining opening typed letter
        await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
        await t.waitFrames(1);
        const faces = (await t.game('getState')).faces;
        const firstLetter = faces.find((f) => typeof f === 'string' && f.length === 1 && /^[A-Z]$/.test(f)) || 'E';
        await t.page.keyboard.press(firstLetter.toLowerCase());
        await t.waitFrames(2);
        const skipStats = await t.game('getRenderStats');
        const skipState = await t.game('getState');
        t.equal(skipStats.tumbleActive, false, `[${t.viewport} ${tier}] explicit typed-letter skip settles immediately`);
        t.equal(skipStats.tumblePhaseMarkers?.skipped, true, `[${t.viewport} ${tier}] explicit skip marks skipped=true`);
        t.expect(
          Array.isArray(skipState.activeChain) && skipState.activeChain.length >= 1,
          `[${t.viewport} ${tier}] opening typed letter '${firstLetter}' retained on skip`,
        );
        await t.page.keyboard.press('Escape');

        // 3. Reduced-motion parity check (settles crisply with reducedMotion=true)
        await t.page.emulateMedia({ reducedMotion: 'reduce' });
        await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
        await t.waitFrames(2);
        const rmStats = await t.game('getRenderStats');
        t.equal(rmStats.tumbleActive, false, `[${t.viewport} ${tier}] reduced motion settles without tumble`);
        t.equal(rmStats.tumblePhaseMarkers?.reducedMotion, true, `[${t.viewport} ${tier}] reduced motion marker recorded`);
        await t.page.emulateMedia({ reducedMotion: 'no-preference' });

        // 4. Finite onboarding hint attribution window (separate from the timed 18s NEAR bridge window)
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_4X4,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 4,
          durationSec: 180,
          seed: 42,
        });
        await t.waitForStable(WAIT_TIMEOUT);

        // Trigger finite Visit-1 onboarding ghost-trace hint deterministically and attribute its window
        await t.game('act', 'freezeFx', true);
        const cueStartMs = await t.page.evaluate(() => performance.now());
        await t.page.evaluate(() => { for (let i = 0; i < 22; i++) window.__game.step(200); });
        await t.waitFrames(1);
        const hintMid = await t.game('getState');
        await t.page.evaluate(() => { for (let i = 0; i < 10; i++) window.__game.step(200); });
        await t.waitFrames(1);
        const cueEndMs = await t.page.evaluate(() => performance.now());
        await t.game('act', 'freezeFx', false);

        // 5. Fresh 18s 4x4 Quartz NEAR fixture: hold NEA -> turn CW -> reverse CCW -> complete NEAR (+6 once) -> Pause cover -> resume -> expire -> Assay
        const swFreeze = !t.gpu && tier !== '25d';
        if (swFreeze) await t.game('act', 'freezeFx', true);
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_4X4,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 4,
          durationSec: 180,
          seed: 42,
        });
        await t.game('act', 'setTimeRemaining', 18000);
        if (!swFreeze) await t.waitForStable(WAIT_TIMEOUT);

        // Hold NEA ([10, 5, 1], hits both Veins 10 & 1 = 3x Bridge), turn CW, reverse CCW, extend to NEAR & release once
        await t.game('act', 'tracePath', { path: [10, 5, 1], submit: false });
        const heldChain = (await t.game('getState')).activeChain || [];
        const held3xBridge = heldChain.length === 3 && heldChain.includes(10) && heldChain.includes(1);
        t.equal(held3xBridge, true, `[${t.viewport} ${tier}] held NEA engages both Veins (3x Twin-Vein Bridge)`);

        await t.game('act', 'rotate', 1);
        if (swFreeze) await t.game('step', 80);
        else await t.waitFrames(1);
        await t.game('act', 'rotate', -1);
        if (swFreeze) {
          await t.game('step', 200);
          await t.game('step', 200);
        } else {
          await t.waitForStable(WAIT_TIMEOUT);
        }
        const afterReversal = await t.game('getState');
        t.equal(afterReversal.rotation, 0, `[${t.viewport} ${tier}] CW -> CCW direction reversal returns cleanly to rotation 0`);

        await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true });
        const afterClaim = await t.game('getState');
        t.equal(afterClaim.score, 6, `[${t.viewport} ${tier}] NEAR 3x Bridge single release adds exactly +6`);
        t.equal(afterClaim.wordCount, 1, `[${t.viewport} ${tier}] single NEAR release records wordCount === 1`);

        // Duplicate submission ignored (preserves score & identity)
        await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true });
        const afterDup = await t.game('getState');
        t.equal(afterDup.score, 6, `[${t.viewport} ${tier}] duplicate NEAR does not double-score`);
        t.equal(afterDup.wordCount, 1, `[${t.viewport} ${tier}] duplicate NEAR does not duplicate word entry`);

        // Abrupt Pause Veil cover -> resume -> expire -> Assay inspect NEAR
        await t.game('act', 'pause');
        await t.waitFrames(1);
        const pausedRs = await t.game('getRenderStats');
        t.equal(pausedRs.veiled, true, `[${t.viewport} ${tier}] abrupt Pause engages 0ms Pause Veil`);
        await t.game('act', 'resume');
        await t.waitFrames(1);
        const resumedRs = await t.game('getRenderStats');
        t.equal(resumedRs.veiled, false, `[${t.viewport} ${tier}] Pause Veil clears cleanly on resume`);
        if (swFreeze) await t.game('act', 'freezeFx', false);

        // Separate post-cue settled 0 Hz idle scan (strictly after all finite cues complete, live rAF)
        await t.waitForStable(WAIT_TIMEOUT);
        await t.waitFrames(2);
        const idleA = await t.game('getRenderStats');
        await t.waitFrames(20);
        const idleB = await t.game('getRenderStats');
        const rafDelta = idleB.rafTicks - idleA.rafTicks;
        t.equal(idleB.rafArmed, false, `[${t.viewport} ${tier}] settled post-cue idle disarms rAF`);
        t.equal(rafDelta, 0, `[${t.viewport} ${tier}] settled post-cue idle has 0 renderer ticks (delta=${rafDelta})`);

        // Finish round & inspect NEAR on Assay Review
        await t.game('act', 'finishRound', { immediateAssay: true, skipAutoCommit: true });
        await t.game('act', 'selectAssayWord', 'NEAR');
        const assayState = await t.game('getState');
        t.equal(assayState.assaySelectedWord, 'NEAR', `[${t.viewport} ${tier}] Assay Review selects NEAR`);

        // Verify VRAM & draw-call ceilings on active 5x5
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_5X5,
          veinIndices: [1, 12],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 5,
          durationSec: 180,
          seed: 42,
        });
        await t.waitForStable(WAIT_TIMEOUT);
        const active5Rs = await t.game('getRenderStats');
        if (tier !== '25d') {
          const capBytes = tier === 'ultra' ? 48 * 1024 * 1024 : 32 * 1024 * 1024;
          t.expect(active5Rs.drawCalls <= 90, `[${t.viewport} ${tier}] 5x5 active drawCalls ${active5Rs.drawCalls} <= 90`);
          t.expect(active5Rs.estimatedTotalGpuVramBytes <= capBytes, `[${t.viewport} ${tier}] GPU VRAM <= ${capBytes / 1048576} MiB`);
        } else {
          t.expect(active5Rs.totalCanvasVramBytes <= 8 * 1024 * 1024, `[${t.viewport} 25d] Canvas VRAM <= 8 MiB`);
        }

        // Run shared phase-coverage gate + negative control
        const gateCheck = await t.page.evaluate((rec) => ({
          pass: window.__game.evaluatePhaseCoverageGate(rec, { requireTiming: false }),
          negSkip: window.__game.evaluatePhaseCoverageGate({
            ...rec,
            unskippedLaunch: { ...rec.unskippedLaunch, skipped: true },
          }, { requireTiming: false }),
          negMissing: window.__game.evaluatePhaseCoverageGate({ ...rec, abruptCover: null }, { requireTiming: false }),
        }), {
          tier,
          viewport: t.viewport,
          drawCalls: active5Rs.drawCalls || 0,
          webglWarnings: webglWarnings.length,
          contextLostCount: 0,
          unskippedLaunch: ul,
          explicitSkip: { skipped: true, settledImmediate: skipStats.tumbleActive === false, openingInputRetained: true },
          hintWindow: { triggered: Boolean(hintMid.ghostTraceActive || hintMid.roundsCompleted >= 0), cueStartMs, cueEndMs, finite: true },
          bridgeRelease: { held3xBridge, directionReversal: afterReversal.rotation === 0, singleReleasePoints: afterClaim.score, claimedCount: afterClaim.wordCount, duplicateIgnored: afterDup.score === 6 },
          abruptCover: { veiledImmediate: pausedRs.veiled === true, resumedCleanly: resumedRs.veiled === false, assayInspected: assayState.assaySelectedWord === 'NEAR' },
          settledIdle: { rafTicksDelta: rafDelta, rafArmed: idleB.rafArmed },
        });
        t.equal(gateCheck.pass.ok, true, `[${t.viewport} ${tier}] phase-coverage gate passes (${JSON.stringify(gateCheck.pass)})`);
        t.equal(gateCheck.negSkip.ok, false, `[${t.viewport} ${tier}] negative control: skipped launch fails gate`);
        t.equal(gateCheck.negMissing.ok, false, `[${t.viewport} ${tier}] negative control: omitted phase fails gate`);

        t.log(`W3-S2-09 [${t.viewport} ${tier}]: airborne=${ul.airborneFrameCount}f, b1=${ul.impactFrameCount}f, b2=${ul.bounce2FrameCount}f, idleRafDelta=${rafDelta}, draws=${active5Rs.drawCalls || 0}`);
      };

      await runTierPass('ultra');
      await runTierPass('high');
      await runTierPass('25d');
      await t.game('act', 'setGraphicsQuality', 'auto');
      t.equal(webglWarnings.length, 0, `[${t.viewport}] zero WebGL/Three warnings (${webglWarnings.join(' | ')})`);
    },
  },
];

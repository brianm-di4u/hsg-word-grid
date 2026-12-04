// Wave 5 Real-GPU 3D Tabletop (--gpu) & Angled 2.5D Fallback (?gl=0) Verification Suite (W5-OD-04).
// Covers OD-W4-01 (3D cedar workbench, 6-sided clear-quartz cubes, deterministic 780ms 3D pre-round tumble,
// angled 2.5D fallback, full-bleed desktop split-pane), OD-W4-02 (1-click Quick Dig 4x4 & 5x5 Title launches),
// OD-W4-03 (difficulty-linked Auto/Aligned/Random Cube Orientations & engraved underlines), 1:1 projected ARIA
// Grid alignment + live mouse/touch drag accuracy over angled 3D cubes, file:// WebGL + ?gl=0 safety, and
// steady/peak frameCost + VRAM budgets.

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

export const tests = [
  {
    name: 'tabletop3d: real-GPU 3D Title, Mid-Tumble, 4x4 3x-Bridge, 5x5 Random vs Aligned underlines, 90° Rotation, Rival Showdown & Assay Forensics',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      await waitBootReady(t);
      const bootStats = await t.game('getRenderStats');
      if (t.gpu) {
        t.equal(bootStats.renderer, 'webgl3d', 'Real-GPU mode activates WebGL 3D tabletop renderer');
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
      await stepMs(t, 220, 55);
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
    name: 'tabletop3d: file:// WebGL 3D safety (untainted gl.readPixels/toDataURL, zero fetch/CORS)',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    initScript: attachFetchAndClsAudit,
    async run(t) {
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
      await t.waitFrames(2);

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
        return {
          renderer: window.__game.getRenderStats().renderer,
          dataUrlOk,
          maxGray: +maxGray.toFixed(1),
          fetchCount: window.__FETCH_CALLS__.length,
          cls: window.__CLS_TOTAL__,
        };
      });

      if (t.gpu) t.equal(audit.renderer, 'webgl3d', 'file:// runs real-GPU WebGL 3D without falling back');
      t.equal(audit.dataUrlOk, true, 'file:// canvas.toDataURL() succeeds untainted');
      t.expect(audit.maxGray >= 210, `file:// live framebuffer shows bright clear-quartz cubes (maxGray=${audit.maxGray})`);
      t.equal(audit.fetchCount, 0, 'file:// performs zero fetch() calls');
      t.equal(Number(audit.cls.toFixed(4)), 0, `file:// CLS === 0.000 (got ${audit.cls})`);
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
            t.equal(assay.sampleDimLabel.includes('filter missed words'), false, `[${ren} ${vp.name} Assay 5x5] ARIA omits NK-08 prompt below 44px`);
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
];

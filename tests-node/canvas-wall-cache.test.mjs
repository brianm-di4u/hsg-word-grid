// W3-S4-03 / W3-S2-08 / W3-S5-04 (quartz-canvas-wall-cost, qs-surface-wall-cache, quartz_s5_canvas_draw_reuse):
// Instruments createLinearGradient, createRadialGradient, shadowBlur, and imageSmoothingQuality
// across ALL mock canvas contexts, separating legitimate rebuildAtlases() bakes from hot-path
// renderFrame() calls across settle, hover, trace, burst, tumble, 45-deg turn, Assay, pause, resume,
// and resize on 4x4 and 5x5 grids in desktop and compact viewports.

import assert from 'node:assert/strict';
import test from 'node:test';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { RENDER_BUDGETS } from '../src/js/config.js';
import { createParticlePool } from '../src/js/particles.js';
import { createTrayRig } from '../src/js/rig.js';
import {
  computeAtlasPlan,
  computeTrayLayout,
  createTrayRenderer,
} from '../src/js/render.js';

function makeInstrumentedCanvasFactory(counters) {
  const canvases = [];
  const createCanvas = (w = 1, h = 1) => {
    let smoothingQuality = 'low';
    const ctx = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '16px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true,
      get imageSmoothingQuality() { return smoothingQuality; },
      set imageSmoothingQuality(v) {
        smoothingQuality = v;
        if (v === 'high') counters.highSmoothing++;
      },
      get shadowBlur() { return 0; },
      set shadowBlur(v) { if (v !== 0) counters.shadowBlur++; },
      createLinearGradient() {
        counters.linearGrad++;
        return { addColorStop() {} };
      },
      createRadialGradient() {
        counters.radialGrad++;
        return { addColorStop() {} };
      },
      save() {},
      restore() {},
      setTransform() {},
      transform() {},
      translate() {},
      rotate() {},
      scale() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      rect() {},
      clip() {},
      setLineDash() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      ellipse() {},
      closePath() {},
      fill() {},
      stroke() {},
      fillText() {},
      drawImage() { counters.drawImage++; },
    };
    const canvas = { width: w, height: h, style: {}, getContext: () => ctx, _ctx: ctx };
    canvases.push(canvas);
    return canvas;
  };
  return { createCanvas, canvases };
}

test('W3-S4-03: computeAtlasPlan accounts for bounded wallStripBytes within <= 2 MiB atlas and <= 8 MiB total fallback VRAM', () => {
  for (const cfg of [
    { outerPx: 256, gridSize: 5, dpr: 2 },
    { outerPx: 336, gridSize: 4, dpr: 2 },
    { outerPx: 500, width: 960, height: 800, gridSize: 5, dpr: 2 },
  ]) {
    const lay = computeTrayLayout(cfg);
    const plan = computeAtlasPlan(lay);
    assert.ok(plan.wallStripW > 0 && plan.wallStripH > 0, `plan defines wallStrip dimensions (${plan.wallStripW}x${plan.wallStripH})`);
    assert.equal(plan.wallStripBytes, plan.wallStripW * plan.wallStripH * 4, 'wallStripBytes exact RGBA byte count');
    assert.equal(
      plan.atlasVramBytes,
      plan.cubeAtlasBytes + plan.activeGlyphBytes + plan.assayGlyphBytes + plan.wallStripBytes,
      'atlasVramBytes includes wallStripBytes',
    );
    assert.ok(plan.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes, `atlasVramBytes ${plan.atlasVramBytes} <= 2 MiB`);
    assert.ok(plan.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `totalCanvasVramBytes ${plan.totalCanvasVramBytes} <= 8 MiB`);
  }
});

test('W3-S4-03: zero per-frame linear/radial gradients, zero shadowBlur, zero high smoothing across rest, hover, trace, burst, tumble, 45-deg turn, Assay, pause, resume & post-resize on 4x4 & 5x5', () => {
  const configs = [
    { label: 'desktop-4x4', width: 960, height: 800, outerPx: 500, gridSize: 4, dpr: 1 },
    { label: 'desktop-5x5', width: 960, height: 800, outerPx: 500, gridSize: 5, dpr: 1 },
    { label: 'compact-4x4', width: 320, height: 320, outerPx: 320, gridSize: 4, dpr: 2 },
    { label: 'compact-5x5', width: 256, height: 256, outerPx: 256, gridSize: 5, dpr: 2 },
  ];

  for (const cfg of configs) {
    const counters = { linearGrad: 0, radialGrad: 0, shadowBlur: 0, highSmoothing: 0, drawImage: 0 };
    const { createCanvas } = makeInstrumentedCanvasFactory(counters);
    const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 0 });
    const pool = createParticlePool({ clock, seed: 42 });
    const rig = createTrayRig({ clock, particles: pool, gridSize: cfg.gridSize, cubeSize: 58, veinIndices: [1, 10] });
    const mainCanvas = createCanvas(cfg.width, cfg.height);
    const n = cfg.gridSize * cfg.gridSize;

    const renderer = createTrayRenderer({
      canvas: mainCanvas,
      createCanvas,
      rig,
      particles: pool,
      clock,
      width: cfg.width,
      height: cfg.height,
      outerPx: cfg.outerPx,
      gridSize: cfg.gridSize,
      dpr: cfg.dpr,
      faces: Array.from({ length: n }, (_, i) => String.fromCharCode(65 + (i % 26))),
      veinIndices: [1, 10],
      dailyDateStr: '2026-12-22',
      seed: 42,
    });

    // Legitimate bake gradients counted during initial rebuildAtlases()
    const bakeLinear = counters.linearGrad;
    const bakeRadial = counters.radialGrad;
    assert.ok(bakeLinear > 0, `[${cfg.label}] initial bake creates cedar/wall gradients once (got ${bakeLinear})`);

    // Reset counters for hot-path frames after warm-up!
    counters.linearGrad = 0;
    counters.radialGrad = 0;
    counters.shadowBlur = 0;
    counters.highSmoothing = 0;

    // 1. Rest frames (idle 0 Hz rAF)
    renderer.renderFrame();
    renderer.renderFrame();

    // 2. Hover + active 3x bridge trace + particle burst
    renderer.setState({ hoverLogicalIndex: 2, tracePath: [0, 1, 6, 10] });
    rig.triggerWordClaim({ path: [0, 1, 6, 10], wordLen: 4, veinHits: 2, isSpecimen: false });
    rig.step(40);
    renderer.renderFrame();

    // 3. Full pre-round tumble sweep (multiple mid-flight frames)
    renderer.startTumble({ seed: 42 });
    for (let t = 0; t <= 540; t += 90) {
      renderer.step(90);
      renderer.renderFrame();
    }

    // 4. Mid-turn 45 deg rotation sweep
    rig.animAt('TRAY_ROTATE_90', 80, { dir: 1, thetaRad: Math.PI / 4 });
    renderer.renderFrame();
    rig.settleRotation({ silent: true });
    renderer.renderFrame();

    // 5. Assay review (dimmed + lit path)
    renderer.setState({ isAssay: true, assayPath: [0, 1, 6, 10] });
    renderer.renderFrame();
    renderer.setState({ isAssay: false, assayPath: [] });

    // 6. Repeated Pause Veil & Resume (0 cubes, 0 gradients!)
    for (let p = 0; p < 3; p++) {
      renderer.snapVeilClosed();
      assert.equal(renderer.getRenderStats().lastFrameCubeDraws, 0, `[${cfg.label}] veil draws 0 stones`);
      renderer.openFromPause();
      renderer.step(200);
      renderer.renderFrame();
    }

    assert.equal(
      counters.linearGrad,
      0,
      `[${cfg.label}] hot-path frames allocate 0 linear gradients after warm-up (got ${counters.linearGrad}, bake=${bakeLinear})`,
    );
    assert.equal(
      counters.radialGrad,
      0,
      `[${cfg.label}] hot-path frames allocate 0 radial gradients after warm-up (got ${counters.radialGrad}, bake=${bakeRadial})`,
    );
    assert.equal(counters.shadowBlur, 0, `[${cfg.label}] 0 shadowBlur writes`);
    assert.equal(counters.highSmoothing, 0, `[${cfg.label}] 0 high imageSmoothingQuality writes`);

    // 7. Resize -> legitimate re-bake, then 0 hot-path gradients again!
    renderer.resize({ width: cfg.width + 20, height: cfg.height + 20, outerPx: cfg.outerPx, immediate: true });
    counters.linearGrad = 0;
    counters.radialGrad = 0;
    renderer.renderFrame();
    renderer.snapVeilClosed();
    renderer.openFromPause();
    renderer.step(600);
    renderer.requestRender();
    assert.equal(counters.linearGrad, 0, `[${cfg.label}] post-resize hot-path allocates 0 linear gradients`);
    assert.equal(counters.radialGrad, 0, `[${cfg.label}] post-resize hot-path allocates 0 radial gradients`);

    const st = renderer.getRenderStats();
    assert.ok(st.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes, `[${cfg.label}] atlasVramBytes <= 2 MiB`);
    assert.ok(st.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `[${cfg.label}] totalCanvasVramBytes <= 8 MiB`);
    assert.equal(st.rafArmed, false, `[${cfg.label}] settled idle sleeps at 0 Hz`);

    renderer.destroy();
  }
});

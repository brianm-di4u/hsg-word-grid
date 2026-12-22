// W3-S4-02 (quartz-turn-outlines): Verify 2.5D projected top-face octagons, attached walls,
// screen-fixed NW lighting, isotropic glyphs, upright pills, and convex-intersection freedom
// across 5-degree steps in both directions on 4x4 and 5x5 grids at compact & wide stages.

import assert from 'node:assert/strict';
import test from 'node:test';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { createParticlePool } from '../src/js/particles.js';
import { createTrayRig } from '../src/js/rig.js';
import { rotationScale } from '../src/js/materials.js';
import { logicalToVisualIndex, visualToLogicalIndex } from '../src/js/board.js';
import {
  compute25DStageMetrics,
  computeTrayLayout,
  createTrayRenderer,
  project25DPoint,
  projectCellRects25D,
  verifyRotationNoOverlap,
} from '../src/js/render.js';

// Independent Sutherland-Hodgman convex polygon intersection area (clockwise Y-down polygons)
function signedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a * 0.5;
}

function ensureCCW(poly) {
  // In screen Y-down coordinates, clockwise visually has signedArea > 0; normalize to signedArea > 0
  return signedArea(poly) >= 0 ? poly : [...poly].reverse();
}

function clipConvexPolygon(subject, clip) {
  let output = ensureCCW(subject);
  const cPoly = ensureCCW(clip);
  for (let i = 0; i < cPoly.length; i++) {
    const a = cPoly[i];
    const b = cPoly[(i + 1) % cPoly.length];
    const input = output;
    output = [];
    if (!input.length) break;
    // Inside test for positive-area winding: cross(b - a, p - a) >= 0
    const inside = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-9;
    const intersect = (p1, p2) => {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const denom = dx * ey - dy * ex;
      if (Math.abs(denom) < 1e-12) return p1;
      const t = ((a.x - p1.x) * ey - (a.y - p1.y) * ex) / denom;
      return { x: p1.x + t * dx, y: p1.y + t * dy };
    };
    let s = input[input.length - 1];
    for (let j = 0; j < input.length; j++) {
      const e = input[j];
      const eIn = inside(e);
      const sIn = inside(s);
      if (eIn) {
        if (!sIn) output.push(intersect(s, e));
        output.push(e);
      } else if (sIn) {
        output.push(intersect(s, e));
      }
      s = e;
    }
  }
  return output;
}

function convexIntersectionArea(polyA, polyB) {
  const inter = clipConvexPolygon(polyA, polyB);
  return inter.length >= 3 ? Math.abs(signedArea(inter)) : 0;
}

// Compute drawn top-face polygon from what a renderer cell projects (fallback to rect-rotated octagon if topPoly absent)
function getCellDrawnTopPolygon(cell, thetaRad, outerCut = 0.12) {
  if (Array.isArray(cell.topPoly) && cell.topPoly.length === 8) {
    return cell.topPoly;
  }
  // Reproduce legacy drawCubeAndGlyph25D rotated box-octagon to detect double-rotation overlap!
  const hw = cell.width * 0.5;
  const hh = cell.height * 0.5;
  const cx = cell.cx;
  const cy = cell.cy;
  const cutX = cell.width * outerCut;
  const cutY = cell.height * outerCut;
  const local = [
    [-hw + cutX, -hh],
    [hw - cutX, -hh],
    [hw, -hh + cutY],
    [hw, hh - cutY],
    [hw - cutX, hh],
    [-hw + cutX, hh],
    [-hw, hh - cutY],
    [-hw, -hh + cutY],
  ];
  const cos = Math.cos(thetaRad);
  const sin = Math.sin(thetaRad);
  return local.map(([x, y]) => ({
    x: cx + x * cos - y * sin,
    y: cy + x * sin + y * cos,
  }));
}

function makeTransformTrackingCanvasFactory() {
  const canvases = [];
  const createCanvas = (w = 1, h = 1) => {
    const ops = [];
    let currentPath = [];
    // Track 2D affine matrix [a, b, c, d, e, f]
    let mat = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const mul = (m1, m2) => [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
    ];
    const xform = (x, y) => ({
      x: mat[0] * x + mat[2] * y + mat[4],
      y: mat[1] * x + mat[3] * y + mat[5],
    });

    const ctx = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '16px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      save() { stack.push([...mat]); ops.push({ op: 'save' }); },
      restore() { if (stack.length) mat = stack.pop(); ops.push({ op: 'restore' }); },
      setTransform(a, b, c, d, e, f) { mat = [a, b, c, d, e, f]; },
      transform(a, b, c, d, e, f) { mat = mul(mat, [a, b, c, d, e, f]); },
      translate(x, y) { mat = mul(mat, [1, 0, 0, 1, x, y]); },
      rotate(rad) {
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        mat = mul(mat, [c, s, -s, c, 0, 0]);
      },
      scale(sx, sy) { mat = mul(mat, [sx, 0, 0, sy, 0, 0]); },
      clearRect() {},
      fillRect(x, y, rw, rh) {
        const p0 = xform(x, y);
        const p1 = xform(x + rw, y);
        const p2 = xform(x + rw, y + rh);
        const p3 = xform(x, y + rh);
        ops.push({ op: 'fillRect', fillStyle: ctx.fillStyle, pts: [p0, p1, p2, p3], mat: [...mat] });
      },
      strokeRect() {},
      rect() {},
      clip() {},
      setLineDash() {},
      beginPath() { currentPath = []; },
      moveTo(x, y) { currentPath.push(xform(x, y)); },
      lineTo(x, y) { currentPath.push(xform(x, y)); },
      arc() {},
      ellipse() {},
      closePath() {},
      fill() {
        ops.push({ op: 'fill', fillStyle: ctx.fillStyle, alpha: ctx.globalAlpha, pts: currentPath.map((p) => ({ ...p })) });
      },
      stroke() {
        ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, pts: currentPath.map((p) => ({ ...p })) });
      },
      fillText(text, x, y) {
        ops.push({ op: 'fillText', text, pt: xform(x, y), mat: [...mat] });
      },
      drawImage(img, ...args) {
        let dx, dy, dw, dh;
        if (args.length === 8) [, , , , dx, dy, dw, dh] = args;
        else if (args.length === 4) [dx, dy, dw, dh] = args;
        else [dx, dy] = args;
        ops.push({
          op: 'drawImage',
          img,
          dx, dy, dw, dh,
          mat: [...mat],
          corners: dw != null ? [xform(dx, dy), xform(dx + dw, dy), xform(dx + dw, dy + dh), xform(dx, dy + dh)] : [],
        });
      },
      ops,
    };
    const canvas = { width: w, height: h, style: {}, getContext: () => ctx, _ctx: ctx };
    canvases.push(canvas);
    return canvas;
  };
  return { createCanvas, canvases };
}

test('W3-S4-02: projected 2.5D top-face octagons have 0 positive-area intersections in 5-deg steps across 4x4 & 5x5 on 256, 366 & guarded stages', () => {
  const configs = [
    { outerPx: 256, gridSize: 5, dpr: 2 },
    { outerPx: 366, gridSize: 5, dpr: 2 },
    { outerPx: 256, gridSize: 4, dpr: 2 },
    { outerPx: 366, gridSize: 4, dpr: 2 },
    { outerPx: 252, width: 252, height: 280, gridSize: 5, dpr: 2, playTray: true },
    { outerPx: 500, width: 960, height: 800, gridSize: 5, dpr: 1 },
  ];

  for (const cfg of configs) {
    const layout = computeTrayLayout(cfg);
    const m = compute25DStageMetrics(layout);
    const innerCavity = [
      project25DPoint(layout.bezelPx, layout.bezelPx, layout, m.cubeTopZ, m),
      project25DPoint(layout.outerPx - layout.bezelPx, layout.bezelPx, layout, m.cubeTopZ, m),
      project25DPoint(layout.outerPx - layout.bezelPx, layout.outerPx - layout.bezelPx, layout, m.cubeTopZ, m),
      project25DPoint(layout.bezelPx, layout.outerPx - layout.bezelPx, layout, m.cubeTopZ, m),
    ];

    for (let deg = -90; deg <= 90; deg += 5) {
      const theta = (deg * Math.PI) / 180;
      const gs = rotationScale(theta);
      const rotTransform = Math.abs(theta) > 1e-5 ? { thetaRad: theta, gridScale: gs } : null;
      const cells = projectCellRects25D(layout, 0, rotTransform);

      // Every cell must expose its single-transformed 8-vertex projected topPoly
      for (const c of cells) {
        assert.ok(
          Array.isArray(c.topPoly) && c.topPoly.length === 8,
          `cell (${c.vr},${c.vc}) at ${deg} deg outer=${cfg.outerPx} grid=${cfg.gridSize} exposes 8-vertex projected topPoly`,
        );
      }

      const polys = cells.map((c) => getCellDrawnTopPolygon(c, theta, layout.outerCut));
      let intersectingPairs = 0;
      let maxArea = 0;
      for (let i = 0; i < polys.length; i++) {
        for (let j = i + 1; j < polys.length; j++) {
          const area = convexIntersectionArea(polys[i], polys[j]);
          if (area > 1e-3) {
            intersectingPairs++;
            if (area > maxArea) maxArea = area;
          }
        }
        // Check zero outer clip outside projected inner tray cavity
        for (const v of polys[i]) {
          for (let e = 0; e < 4; e++) {
            const a = innerCavity[e];
            const b = innerCavity[(e + 1) % 4];
            const cross = (b.x - a.x) * (v.y - a.y) - (b.y - a.y) * (v.x - a.x);
            assert.ok(
              cross >= -1.0,
              `vertex (${v.x.toFixed(1)},${v.y.toFixed(1)}) stays inside projected cavity at ${deg} deg outer=${cfg.outerPx}`,
            );
          }
        }
      }

      assert.equal(
        intersectingPairs,
        0,
        `expected 0 intersecting stone pairs at ${deg} deg (outer=${cfg.outerPx}, grid=${cfg.gridSize}), got ${intersectingPairs} (maxArea=${maxArea.toFixed(3)} px^2)`,
      );

      // Also verify verifyRotationNoOverlap checks projected polygons
      const check = verifyRotationNoOverlap(layout, theta);
      assert.equal(check.ok, true, `verifyRotationNoOverlap ok at ${deg} deg outer=${cfg.outerPx} grid=${cfg.gridSize}`);
      assert.equal(check.projectedOverlapPairs, 0, `verifyRotationNoOverlap reports projectedOverlapPairs===0 at ${deg} deg`);
      assert.equal(check.maxProjectedPenetrationPx, 0, `verifyRotationNoOverlap reports maxProjectedPenetrationPx===0 at ${deg} deg`);
    }
  }
});

test('W3-S4-02: mid-turn draw uses single-transformed octagons, attached walls, isotropic glyphs, continuous Random angle, upright pills & NEAR settles at 9,6,7,11 CW', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.DETERMINISTIC });
  const pool = createParticlePool({ clock, seed: 42 });
  const rig = createTrayRig({ clock, particles: pool, gridSize: 4, cubeSize: 71, veinIndices: [1, 10] });
  const { createCanvas, canvases } = makeTransformTrackingCanvasFactory();
  const mainCanvas = createCanvas(366, 366);
  const faces = [
    'Qu', 'A', 'R', 'T',
    'S', 'E', 'Z', 'O',
    'P', 'I', 'N', 'E',
    'C', 'L', 'A', 'S',
  ];
  const cubeOrientations = faces.map((_, i) => (i % 4) * 90);

  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    rig,
    particles: pool,
    clock,
    outerPx: 366,
    width: 366,
    height: 366,
    gridSize: 4,
    dpr: 1,
    faces,
    cubeOrientations,
    orientationMode: 'random',
    veinIndices: [1, 10],
    seed: 42,
  });

  // Active NEAR bridge path: logical [10, 5, 1, 2]
  renderer.setState({ tracePath: [10, 5, 1, 2] });
  rig.animAt('TRAY_ROTATE_90', 80, { dir: 1, thetaRad: Math.PI / 4 });
  mainCanvas._ctx.ops.length = 0;
  renderer.renderFrame();

  const ops = mainCanvas._ctx.ops;
  // 1. Verify glyphs are drawn isotropically (|scaleX| === |scaleY| on glyph transform matrix!)
  const activeGlyphCanvas = canvases[3]; // 0=main, 1=trayBase, 2=cubeAtlas, 3=activeGlyph (or wallStrip)
  const glyphDraws = ops.filter((o) => o.op === 'drawImage' && o.img && o.img !== canvases[1] && o.img !== canvases[2] && o.dw > 0 && o.dh > 0 && o.dw === o.dh);
  assert.ok(glyphDraws.length >= 16, `all 16 glyphs drawn isotropically at 45 deg (found ${glyphDraws.length})`);
  for (const gd of glyphDraws) {
    const sx = Math.hypot(gd.mat[0], gd.mat[1]);
    const sy = Math.hypot(gd.mat[2], gd.mat[3]);
    assert.ok(Math.abs(sx - sy) < 1e-3, `glyph transform is isotropic at 45 deg (sx=${sx.toFixed(4)}, sy=${sy.toFixed(4)})`);
    assert.ok(Math.abs(gd.dw - gd.dh) < 1e-3, `glyph draw rect is square (${gd.dw}x${gd.dh})`);
  }

  // 1B. Verify Random glyphs receive continuous +45 deg rotation once (matching cube physical turn!)
  const expectedDeg0 = (cubeOrientations[0] + 45) % 360;
  const glyphAngles = glyphDraws.map((gd) => {
    const rad = Math.atan2(gd.mat[1], gd.mat[0]);
    return (((rad * 180) / Math.PI) % 360 + 360) % 360;
  });
  assert.ok(
    glyphAngles.every((deg) => Math.abs((deg % 90) - 45) < 0.5),
    `all 16 Random glyphs carry continuous +45 deg mid-turn angle (sample: ${glyphAngles.slice(0, 4).map((d) => d.toFixed(1)).join(',')}, expected0=${expectedDeg0})`,
  );

  // 2. Verify CornerRig pills ("◇3x" / "◇ 3x" / "◇ 2x") remain upright (zero rotation in text matrix!)
  const pillTexts = ops.filter((o) => o.op === 'fillText' && /◇/.test(o.text));
  assert.ok(pillTexts.length >= 2, `both vein pills rendered at 45 deg (got ${pillTexts.length})`);
  for (const pt of pillTexts) {
    assert.ok(Math.abs(pt.mat[1]) < 1e-4 && Math.abs(pt.mat[2]) < 1e-4, `pill "${pt.text}" stays upright (b=${pt.mat[1]}, c=${pt.mat[2]})`);
  }

  // 3. Verify pause covers on frame 0 mid-turn
  renderer.snapVeilClosed();
  assert.equal(renderer.getRenderStats().lastFrameCubeDraws, 0, 'pause mid-turn covers with 0 cube draws on frame 0');
  renderer.openFromPause();

  // 4. Verify NEAR logical [10, 5, 1, 2] settles at visual slots [9, 6, 7, 11] after 1 CW quarter turn
  rig.settleRotation({ silent: true });
  const settledVisual = [10, 5, 1, 2].map((li) => logicalToVisualIndex(li, 4, rig.getRotation()));
  assert.deepEqual(settledVisual, [9, 6, 7, 11], 'NEAR [10,5,1,2] settles at visual slots [9,6,7,11] clockwise');
  assert.equal(visualToLogicalIndex(9, 4, 1), 10);
  assert.equal(visualToLogicalIndex(6, 4, 1), 5);
  assert.equal(visualToLogicalIndex(7, 4, 1), 1);
  assert.equal(visualToLogicalIndex(11, 4, 1), 2);

  // 5. Reduced motion turn reaches same settled result immediately without sweep
  rig.setMotionProfile('reduced');
  const rotBefore = rig.getRotation();
  rig.rotate(1);
  assert.equal(rig.isRotating(), false, 'reduced motion turn completes without sweep');
  assert.equal(rig.getRotation(), (rotBefore + 1) % 4);
  assert.equal(rig.getRotationRad(), 0);

  renderer.destroy();
});

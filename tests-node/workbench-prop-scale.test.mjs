// Node regression & contract suite for W3-S3-02 (env_hand_reference):
// Verifies unified real-world millimetre desktop prop scaling relative to computeTray3DGridSpec
// (28 mm 4x4 / 24 mm 5x5 stones), 70x96 mm pocket notebook & 80x4 mm drafting pencil,
// 20 mm lens brass loupe, 56 mm loose desk quartz sample (distinct from ~400 mm Title outcrop),
// zero tray intrusion across 0..360 deg turns, outer-edge cropping & phone omission across
// both WebGL 3D (board3d.js) and Canvas 2.5D (render.js), plus dimensioned hand/sluice blockout SVGs.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { THREE } from '../src/js/three-lib.js';
import { GRID_CONFIGS, WORKBENCH_PROP_METRICS_MM } from '../src/js/config.js';
import { MESHES } from '../src/js/pieces-mesh.js';
import {
  CAMERA_CONFIG,
  PROP_LOCAL_BOUNDS_3D,
  TRAY_3D_METRICS,
  computeDesktopPropLayout,
  computeTray3DGridSpec,
  computeTrayRotationScale,
  evaluatePropCrop3D,
  fitTrayCamera,
} from '../src/js/board3d.js';
import {
  compute25DPropLayout,
  compute25DStageMetrics,
  computeTrayLayout,
} from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('W3-S3-02: PROP_LOCAL_BOUNDS_3D matches Blender pieces-mesh.js bounds (Y-up conversion)', () => {
  const pairs = [
    ['quartz', 'quartz_cluster'],
    ['loupe', 'brass_loupe'],
    ['notebook', 'field_journal'],
  ];
  for (const [key, meshName] of pairs) {
    const raw = MESHES[meshName];
    const loc = PROP_LOCAL_BOUNDS_3D[key];
    assert.ok(raw && loc, `${key} -> ${meshName} present`);
    // Blender (x, y, z) -> Three.js (x, z, -y)
    assert.ok(Math.abs(loc.minX - raw.lo[0]) <= 0.002, `${key} minX matches mesh`);
    assert.ok(Math.abs(loc.maxX - raw.hi[0]) <= 0.002, `${key} maxX matches mesh`);
    assert.ok(Math.abs(loc.minY - raw.lo[2]) <= 0.002, `${key} minY matches mesh`);
    assert.ok(Math.abs(loc.maxY - raw.hi[2]) <= 0.002, `${key} maxY matches mesh`);
    assert.ok(Math.abs(loc.minZ - (-raw.hi[1])) <= 0.002, `${key} minZ matches mesh`);
    assert.ok(Math.abs(loc.maxZ - (-raw.lo[1])) <= 0.002, `${key} maxZ matches mesh`);
  }
});

test('W3-S3-02: 3D desktop props lock to ONE real-world mm scale across viewports and 4x4/5x5 grids', () => {
  const desktopVps = [
    [870, 800],
    [925, 800],
    [960, 800],
    [1080, 900],
    [1200, 800],
    [1280, 800],
  ];

  const byGrid = {};
  for (const n of [4, 5]) {
    const spec = computeTray3DGridSpec(n);
    const cubeMm = GRID_CONFIGS[n].physicalCubeMm;
    const mmPerUnit = cubeMm / spec.cubeSpan;
    const ref = computeDesktopPropLayout(960, 800, n);
    byGrid[n] = ref;

    // Real-world extents match canonical 70x96 mm notebook, 80x4 mm pencil, 20 mm loupe lens, 56 mm desk quartz
    assert.ok(Math.abs(ref.props.notebook.realWorldMm.coverWidth - 70.0) <= 0.15, `${n}x${n} journal cover width = 70 mm`);
    assert.ok(Math.abs(ref.props.notebook.realWorldMm.coverLength - 96.12) <= 0.25, `${n}x${n} journal cover length ~96 mm`);
    assert.ok(Math.abs(ref.props.notebook.realWorldMm.pencilLength - 79.98) <= 0.25, `${n}x${n} pencil length ~80 mm`);
    assert.ok(Math.abs(ref.props.notebook.realWorldMm.pencilDiameter - 3.97) <= 0.1, `${n}x${n} pencil diameter ~4 mm`);
    assert.ok(Math.abs(ref.props.loupe.realWorldMm.lensDiameter - 20.0) <= 0.15, `${n}x${n} loupe lens = 20 mm`);
    assert.ok(Math.abs(ref.props.quartz.realWorldMm.width - 56.0) <= 0.15, `${n}x${n} loose desk quartz = 56 mm`);

    // Distinct from ~400 mm Title cathedral quartz outcrop (>= 6x larger)
    assert.ok(
      WORKBENCH_PROP_METRICS_MM.titleCathedralOutcropMm / ref.props.quartz.realWorldMm.width >= 6.0,
      'Title cathedral outcrop (~400 mm) stays strictly distinct from 56 mm loose desk quartz sample',
    );

    // Direct world-unit-to-mm verification against authored mesh dimensions
    assert.ok(Math.abs(ref.props.notebook.scale * 1.34 * mmPerUnit - 70.0) <= 0.15);
    assert.ok(Math.abs(ref.props.notebook.scale * 1.84 * mmPerUnit - 96.12) <= 0.25);
    assert.ok(Math.abs(ref.props.notebook.scale * 1.531 * mmPerUnit - 79.98) <= 0.25);
    assert.ok(Math.abs(ref.props.notebook.scale * 0.076 * mmPerUnit - 3.97) <= 0.1);
    assert.ok(Math.abs(ref.props.loupe.scale * 0.48 * mmPerUnit - 20.0) <= 0.15);

    // Viewport invariance: 960x800, 1200x800, 1280x800 share the EXACT same prop scales and world extents
    for (const [w, h] of desktopVps) {
      const f = computeDesktopPropLayout(w, h, n);
      assert.equal(f.allowProps, true, `${n}x${n} ${w}x${h} allowProps`);
      assert.equal(f.props.quartz.scale, ref.props.quartz.scale, `${n}x${n} ${w}x${h} quartz scale invariant`);
      assert.equal(f.props.loupe.scale, ref.props.loupe.scale, `${n}x${n} ${w}x${h} loupe scale invariant`);
      assert.equal(f.props.notebook.scale, ref.props.notebook.scale, `${n}x${n} ${w}x${h} notebook scale invariant`);
      assert.ok(f.props.loupeNotebookGapMm >= 5.0, `${n}x${n} ${w}x${h} loupe-notebook Z gap >= 5 mm`);
    }
  }

  // Exact 4x4 vs 5x5 world-scale ratio matches (cubeSpan4 / 28) / (cubeSpan5 / 24)
  const expectedRatio =
    (computeTray3DGridSpec(4).cubeSpan / GRID_CONFIGS[4].physicalCubeMm) /
    (computeTray3DGridSpec(5).cubeSpan / GRID_CONFIGS[5].physicalCubeMm);
  assert.ok(Math.abs(byGrid[4].props.notebook.scale / byGrid[5].props.notebook.scale - expectedRatio) <= 0.001);
  assert.ok(Math.abs(byGrid[4].props.loupe.scale / byGrid[5].props.loupe.scale - expectedRatio) <= 0.001);
  assert.ok(Math.abs(byGrid[4].props.quartz.scale / byGrid[5].props.quartz.scale - expectedRatio) <= 0.001);
});

test('W3-S3-02: 3D props clear tray across 0..360 deg turns, crop outer edges on desktop, and omit on narrow/phone', () => {
  const halfOuter = TRAY_3D_METRICS.outerSpan * 0.5;
  for (const n of [4, 5]) {
    const spec = computeTray3DGridSpec(n);

    // Check max rotated tray X reach across 0..360 deg under CD-WF2-06 rotationScale
    let maxTrayReachX = 0;
    for (let deg = 0; deg <= 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const sc = computeTrayRotationScale(rad);
      const reach = halfOuter * (Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad))) * sc;
      if (reach > maxTrayReachX) maxTrayReachX = reach;
    }

    for (const [w, h] of [[960, 800], [1200, 800], [1280, 800]]) {
      const cam = new THREE.PerspectiveCamera(CAMERA_CONFIG.fovDesktop, w / h, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
      const fit = fitTrayCamera(cam, w, h, spec, true);
      for (const key of ['quartz', 'loupe', 'notebook']) {
        const p = fit.framing.props[key];
        const crop = evaluatePropCrop3D(p.bounds, cam, w, h, halfOuter);
        assert.equal(crop.intrusive, false, `${n}x${n} ${w}x${h} ${key} non-intrusive`);
        assert.equal(crop.visible, true, `${n}x${n} ${w}x${h} ${key} visible`);
        // Clear of rotating tray at every angle 0..360 deg
        const innerDist = p.bounds.maxX < 0 ? -p.bounds.maxX : p.bounds.minX;
        assert.ok(innerDist > maxTrayReachX + 0.14, `${n}x${n} ${w}x${h} ${key} clears rotating tray (${innerDist.toFixed(3)} > ${(maxTrayReachX + 0.14).toFixed(3)})`);
        // Residual pixel snapping explained & strictly <= 0.5 px
        assert.ok(crop.snapResidualPxW <= 0.5 && crop.snapResidualPxH <= 0.5, `${key} snap residual <= 0.5 px`);
      }
    }

    // Narrow & mobile viewports omit props cleanly (quiet phone margins)
    for (const [w, h] of [[700, 800], [430, 620], [390, 520], [360, 360], [320, 320]]) {
      const f = computeDesktopPropLayout(w, h, n);
      assert.equal(f.allowProps, false, `${n}x${n} ${w}x${h} omits desktop props`);
    }
  }
});

test('W3-S3-02: Canvas 2.5D compute25DPropLayout matches shared real-world mm bounds, crops outer edges & omits on phone', () => {
  for (const n of [4, 5]) {
    for (const [w, h] of [[960, 800], [1200, 800], [1280, 800]]) {
      const lay = computeTrayLayout({ width: w, height: h, outerPx: Math.min(w, h), gridSize: n });
      const m = compute25DStageMetrics(lay);
      const pl = compute25DPropLayout(lay, m);
      assert.equal(pl.allowProps, true, `2.5D ${n}x${n} ${w}x${h} allowProps`);
      assert.ok(pl.loupeNotebookGapMm >= 5.0, `2.5D ${n}x${n} ${w}x${h} loupe-notebook gap >= 5 mm (${pl.loupeNotebookGapMm})`);

      for (const key of ['quartz', 'loupe', 'notebook']) {
        const p = pl[key];
        assert.equal(p.visible, true, `2.5D ${n}x${n} ${w}x${h} ${key} visible`);
        assert.equal(p.intrusive, false, `2.5D ${n}x${n} ${w}x${h} ${key} non-intrusive`);
        assert.ok(p.trayClearanceMm >= 4.8, `2.5D ${n}x${n} ${w}x${h} ${key} clearance >= 4.8 mm (${p.trayClearanceMm})`);
        // Pre-crop physical width equals authored real-world mm width
        const impliedMm = p.bodyW / p.pxPerMm;
        assert.ok(
          Math.abs(impliedMm - p.realWorldMm.width) <= 0.2,
          `2.5D ${n}x${n} ${w}x${h} ${key} bodyW/pxPerMm=${impliedMm.toFixed(2)}mm === ${p.realWorldMm.width}mm`,
        );
        assert.ok(p.snapResidualPxX <= 0.5 && p.snapResidualPxY <= 0.5 && p.snapResidualSzPx <= 0.5);
      }

      // Notebook cover & pencil match 70x96 mm and 80x4 mm
      assert.ok(Math.abs(pl.notebook.coverW / pl.notebook.pxPerMm - 70.0) <= 0.2);
      assert.ok(Math.abs(pl.notebook.pencilLenPx / pl.notebook.pxPerMm - 80.0) <= 0.25);
      assert.ok(Math.abs(pl.notebook.pencilDiaPx / pl.notebook.pxPerMm - 4.0) <= 0.15);
    }

    // Mobile & narrow viewports cleanly omit all 2.5D props
    for (const [w, h] of [[700, 800], [390, 520], [360, 360], [320, 320]]) {
      const lay = computeTrayLayout({ width: w, height: h, outerPx: Math.min(w, h), gridSize: n });
      const pl = compute25DPropLayout(lay);
      assert.equal(pl.propsVisible.quartz, false, `2.5D ${n}x${n} ${w}x${h} omits quartz`);
      assert.equal(pl.propsVisible.loupe, false, `2.5D ${n}x${n} ${w}x${h} omits loupe`);
      assert.equal(pl.propsVisible.notebook, false, `2.5D ${n}x${n} ${w}x${h} omits notebook`);
    }
  }
});

test('W3-S3-02: internal scale blockout SVGs embed adult hand silhouette, 155 mm sluice ruler & title vs desk sample distinction', () => {
  for (const rel of ['art-src/blockouts/title-scale-ref.svg', 'art-src/blockouts/workbench-scale-ref.svg']) {
    const full = path.join(ROOT, rel);
    assert.equal(fs.existsSync(full), true, `${rel} exists`);
    const svg = fs.readFileSync(full, 'utf8');
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `${rel} valid SVG`);
    assert.ok(svg.includes('id="hand-silhouette"'), `${rel} contains internal hand silhouette`);
    assert.ok(/185\s*[×x]\s*85\s*mm/i.test(svg), `${rel} dimensions adult hand 185 x 85 mm`);
    assert.ok(/155\s*mm/i.test(svg), `${rel} preserves original 155 mm sluice ruler`);
    assert.ok(/70(\.0)?\s*[×x]\s*96(\.1)?\s*mm/i.test(svg), `${rel} records 70x96 mm notebook`);
    assert.ok(/80(\.0)?\s*[×x]\s*4(\.0)?\s*mm/i.test(svg), `${rel} records 80x4 mm pencil`);
    assert.ok(/400\s*mm/i.test(svg) && /56(\.0)?\s*[×x]\s*40\.5/i.test(svg), `${rel} distinguishes ~400 mm title outcrop from 56 mm desk sample`);
  }
  const titleSvg = fs.readFileSync(path.join(ROOT, 'art-src/blockouts/title-scale-ref.svg'), 'utf8');
  assert.ok(titleSvg.includes('Ouachita Quartz · Hot Springs, Garland County, AR'), 'title blockout preserves approved location badge');
});

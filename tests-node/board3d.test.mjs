// W5-OD-01B Unit & Geometry/Tumble/Raycast Contract Suite for src/js/board3d.js
// Verifies WebGL probe, slow-frame watchdog, 3D cedar tray metrics, 6-sided chamfered
// quartz cube geometry, deterministic pre-round 3D cube tumble physics, quaternion yaw
// conventions, perspective projection/raycast parity across all 4 rotations, and inline.mjs hygiene.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { THREE } from '../src/js/three-lib.js';
import {
  CAMERA_CONFIG,
  TRAY_3D_METRICS,
  TUMBLE_3D_DURATION_MS,
  VEIL_LIFT_DURATION_MS,
  WATCHDOG_CONFIG,
  computeTargetCubeQuaternion,
  computeTopAtlasSpec,
  computeTray3DGridSpec,
  createChamferedCubeGeometry,
  createFrameWatchdog,
  createTumblePlan,
  evaluateTumbleCube,
  evaluateVeilLift,
  probe,
} from '../src/js/board3d.js';
import { logicalToVisualCoords, visualToLogicalIndex } from '../src/js/board.js';
import { createInputController } from '../src/js/input.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMockWin({ search = '', rendererName = 'ANGLE (NVIDIA GeForce RTX 4070 Direct3D11)', hasWebGL = true } = {}) {
  const gl = hasWebGL
    ? {
        RENDERER: 0x1f01,
        getExtension(name) {
          if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 0x9246 };
          if (name === 'WEBGL_lose_context') return { loseContext() {} };
          return null;
        },
        getParameter(param) {
          if (param === 0x9246 || param === 0x1f01) return rendererName;
          return '';
        },
      }
    : null;
  return {
    location: { search },
    document: {
      createElement(tag) {
        if (tag !== 'canvas') return {};
        return { getContext: (kind) => (kind === 'webgl2' || kind === 'webgl' ? gl : null) };
      },
    },
  };
}

test('W5-OD-01B probe(): handles ?gl=0, force flags, software GL rejection, and real GPU acceptance', () => {
  assert.deepEqual(probe('off', makeMockWin()), { ok: false, why: 'off', name: '', forced: false });
  assert.deepEqual(probe(undefined, makeMockWin({ search: '?gl=0' })), { ok: false, why: 'off', name: '', forced: false });
  assert.equal(probe(undefined, { location: { search: '' }, document: null }).why, 'no-dom');
  assert.equal(probe(undefined, makeMockWin({ hasWebGL: false })).why, 'no-webgl');

  // Software GL must be rejected by default so 2.5D fallback activates cleanly
  const sw = probe(undefined, makeMockWin({ rendererName: 'Google SwiftShader WebGL' }));
  assert.equal(sw.ok, false);
  assert.equal(sw.why, 'software-gl');

  const llv = probe(undefined, makeMockWin({ rendererName: 'llvmpipe (LLVM 15.0.7)' }));
  assert.equal(llv.ok, false);
  assert.equal(llv.why, 'software-gl');

  // Explicit ?gl=1 or force='on' overrides software-GL rejection
  const swForced = probe('on', makeMockWin({ rendererName: 'Google SwiftShader WebGL' }));
  assert.equal(swForced.ok, true);
  assert.equal(swForced.forced, true);

  const swQuery = probe(undefined, makeMockWin({ search: '?gl=1', rendererName: 'Google SwiftShader WebGL' }));
  assert.equal(swQuery.ok, true);
  assert.equal(swQuery.forced, true);

  // Real hardware GPU passes unforced
  const hw = probe(undefined, makeMockWin({ rendererName: 'ANGLE (NVIDIA GeForce RTX 4070 Direct3D11)' }));
  assert.equal(hw.ok, true);
  assert.equal(hw.why, 'ok');
  assert.equal(hw.forced, false);
});

test('W5-OD-01B createFrameWatchdog(): enforces 60-sample window and detects slow submits/intervals', () => {
  const wd = createFrameWatchdog(WATCHDOG_CONFIG);

  // Below minSamples (60), never trips even on slow frames
  for (let i = 0; i < 59; i++) {
    wd.noteSubmit(48);
    wd.noteInterval(42);
  }
  assert.equal(wd.isSlow(), false);

  // 60th slow sample trips watchdog
  wd.noteSubmit(48);
  assert.equal(wd.isSlow(), true);

  // Reset clears history
  wd.reset();
  assert.equal(wd.isSlow(), false);

  // 65 fast frames stay healthy
  for (let i = 0; i < 65; i++) {
    wd.noteSubmit(6.5);
    wd.noteInterval(16.67);
  }
  assert.equal(wd.isSlow(), false);

  // Slow frame intervals (> 28ms median) alone trip watchdog
  wd.reset();
  for (let i = 0; i < 60; i++) {
    wd.noteSubmit(4.0);
    wd.noteInterval(33.3);
  }
  assert.equal(wd.isSlow(), true);
});

test('W5-OD-01B computeTray3DGridSpec(): snug non-overlapping pocket math for 4x4 and 5x5', () => {
  for (const n of [4, 5]) {
    const spec = computeTray3DGridSpec(n);
    assert.equal(spec.gridSize, n);
    assert.equal(spec.cells.length, n * n);
    assert.ok(spec.cellSpan > 0 && spec.cubeSpan > 0 && spec.cubeSpan < spec.cellSpan);
    assert.ok(spec.dividerSpan > 0);
    assert.ok(Math.abs(spec.cubeTopY - (spec.floorY + spec.cubeHeight)) < 1e-9);
    assert.ok(Math.abs(spec.restCenterY - (spec.floorY + spec.cubeHeight * 0.5)) < 1e-9);

    const halfInner = spec.innerSpan * 0.5;
    for (const cell of spec.cells) {
      assert.ok(Math.abs(cell.x) + spec.cubeSpan * 0.5 <= halfInner + 1e-6, `cell ${cell.idx} X inside walls`);
      assert.ok(Math.abs(cell.z) + spec.cubeSpan * 0.5 <= halfInner + 1e-6, `cell ${cell.idx} Z inside walls`);
    }

    // Verify zero overlap between adjacent cubes
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n - 1; c++) {
        const a = spec.cells[r * n + c];
        const b = spec.cells[r * n + c + 1];
        assert.ok(b.x - a.x > spec.cubeSpan, `horizontal clearance ${n}x${n} (${r},${c})`);
      }
    }
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n; c++) {
        const a = spec.cells[r * n + c];
        const b = spec.cells[(r + 1) * n + c];
        assert.ok(b.z - a.z > spec.cubeSpan, `vertical clearance ${n}x${n} (${r},${c})`);
      }
    }
  }
});

test('W5-OD-01B createChamferedCubeGeometry(): 6 mapped face groups repacked into 2 draw groups, flat crown, beveled rim', () => {
  const geo = createChamferedCubeGeometry(0.92, 0.56, 0.92, 0.14);
  assert.equal(geo.userData.faceGroups.length, 6, 'all 6 sibling cube face ranges preserved for UV mapping');
  assert.equal(geo.groups.length, 2, 'repacked into 2 contiguous draw groups (sides + top) for 3x draw-call savings');

  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  assert.ok(pos.count > 24);
  assert.equal(nrm.count, pos.count);
  assert.equal(uv.count, pos.count);

  let flatTopVerts = 0;
  let chamferVerts = 0;
  for (let i = 0; i < pos.count; i++) {
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const len = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(len - 1) < 1e-4, `vertex ${i} normal is unit length`);
    const u = uv.getX(i);
    const v = uv.getY(i);
    assert.ok(u >= -1e-6 && u <= 1 + 1e-6 && v >= -1e-6 && v <= 1 + 1e-6);

    if (ny > 0.999) flatTopVerts++;
    if (ny > 0.15 && ny < 0.95) chamferVerts++;
  }
  assert.ok(flatTopVerts >= 9, `expected flat top crown vertices, got ${flatTopVerts}`);
  assert.ok(chamferVerts >= 16, `expected beveled chamfer rim vertices, got ${chamferVerts}`);
  geo.dispose();
});

test('W5-OD-01B computeTargetCubeQuaternion(): exact clockwise yaw mapping around +Y', () => {
  const up = new THREE.Vector3(0, 1, 0);
  const north = new THREE.Vector3(0, 0, -1);

  const cases = [
    { deg: 0, expected: [0, 0, -1] },
    { deg: 90, expected: [1, 0, 0] },
    { deg: 180, expected: [0, 0, 1] },
    { deg: 270, expected: [-1, 0, 0] },
  ];
  for (const tc of cases) {
    const q = computeTargetCubeQuaternion(tc.deg);
    const uOut = up.clone().applyQuaternion(q);
    assert.ok(Math.abs(uOut.y - 1) < 1e-6, `+Y stays strictly up at ${tc.deg} deg`);
    const nOut = north.clone().applyQuaternion(q);
    assert.ok(Math.abs(nOut.x - tc.expected[0]) < 1e-5, `X at ${tc.deg} deg`);
    assert.ok(Math.abs(nOut.y - tc.expected[1]) < 1e-5, `Y at ${tc.deg} deg`);
    assert.ok(Math.abs(nOut.z - tc.expected[2]) < 1e-5, `Z at ${tc.deg} deg`);
  }
});

test('W5-OD-01B evaluateVeilLift(): smooth 0 -> 1 cedar cover lift and slide clear', () => {
  const s0 = evaluateVeilLift(0, VEIL_LIFT_DURATION_MS);
  assert.equal(s0.openProgress, 0);
  assert.equal(s0.yOffset, 0);
  assert.equal(s0.zOffset, 0);
  assert.equal(s0.visible, true);

  const sm = evaluateVeilLift(VEIL_LIFT_DURATION_MS * 0.5, VEIL_LIFT_DURATION_MS);
  assert.ok(sm.openProgress > 0.4 && sm.openProgress < 0.6);
  assert.ok(sm.yOffset > 0.1);
  assert.ok(sm.zOffset < -0.5);
  assert.equal(sm.visible, true);

  const s1 = evaluateVeilLift(VEIL_LIFT_DURATION_MS, VEIL_LIFT_DURATION_MS);
  assert.equal(s1.openProgress, 1);
  assert.equal(s1.visible, false);
});

test('W5-OD-01B pre-round 3D cube tumble: deterministic, bounded, airborne, and exact pocket/orientation settle (4x4 & 5x5)', () => {
  const angles = [0, 90, 180, 270];
  for (const n of [4, 5]) {
    const planA = createTumblePlan({ gridSize: n, seed: 20261203, veinIndices: [3, 12], ruleset: 'quartz' });
    const planB = createTumblePlan({ gridSize: n, seed: 20261203, veinIndices: [3, 12], ruleset: 'quartz' });
    const planC = createTumblePlan({ gridSize: n, seed: 99991111, veinIndices: [3, 12], ruleset: 'quartz' });

    assert.equal(planA.cubes.length, n * n);
    assert.equal(planA.durationMs, TUMBLE_3D_DURATION_MS);
    assert.deepEqual(planA, planB, `identical seeds produce deterministic ${n}x${n} tumble plan`);
    assert.notDeepEqual(planA.cubes[0].peakY, planC.cubes[0].peakY, 'different seeds diverge');

    // Landing clatter timestamps sorted ascending and capped <= 8
    assert.ok(planA.landingTimestampsMs.length >= 1 && planA.landingTimestampsMs.length <= 8);
    for (let k = 1; k < planA.landingTimestampsMs.length; k++) {
      assert.ok(planA.landingTimestampsMs[k] >= planA.landingTimestampsMs[k - 1]);
    }

    // Mid-tumble (250ms): majority of cubes airborne and spinning in 3D away from flat +Y
    let airborneCount = 0;
    let tiltedCount = 0;
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < planA.cubes.length; i++) {
      const item = planA.cubes[i];
      const ang = angles[i % 4];
      const mid = evaluateTumbleCube(item, 250, ang);
      if (mid.y > item.restY + 0.45) airborneCount++;
      const q = new THREE.Quaternion(mid.qx, mid.qy, mid.qz, mid.qw);
      const topNormal = up.clone().applyQuaternion(q);
      if (topNormal.y < 0.85) tiltedCount++;
    }
    assert.ok(airborneCount >= Math.floor(n * n * 0.7), `${n}x${n}: expected >=70% airborne at 250ms, got ${airborneCount}`);
    assert.ok(tiltedCount >= Math.floor(n * n * 0.5), `${n}x${n}: expected >=50% tilted mid-spin at 250ms, got ${tiltedCount}`);

    // Dense time sweep: strict wall containment & floor non-penetration
    for (let t = 0; t <= planA.durationMs + 40; t += 20) {
      for (let i = 0; i < planA.cubes.length; i++) {
        const item = planA.cubes[i];
        const st = evaluateTumbleCube(item, t, angles[i % 4]);
        assert.ok(Math.abs(st.x) <= item.wallLimit + 1e-5, `cube ${i} X contained at ${t}ms`);
        assert.ok(Math.abs(st.z) <= item.wallLimit + 1e-5, `cube ${i} Z contained at ${t}ms`);
        assert.ok(st.y >= item.restY - 1e-6, `cube ${i} never sinks below pocket floor at ${t}ms`);
      }
    }

    // Final settle: exact pocket center and exact target quaternion (all 4 orientations)
    for (let i = 0; i < planA.cubes.length; i++) {
      const item = planA.cubes[i];
      const ang = angles[i % 4];
      const end = evaluateTumbleCube(item, planA.durationMs, ang);
      assert.equal(end.settled, true);
      assert.equal(end.x, item.targetX);
      assert.equal(end.y, item.restY);
      assert.equal(end.z, item.targetZ);
      const expectedQ = computeTargetCubeQuaternion(ang);
      const actualQ = new THREE.Quaternion(end.qx, end.qy, end.qz, end.qw);
      assert.ok(Math.abs(actualQ.dot(expectedQ)) > 0.999999, `cube ${i} settled onto exact ${ang} deg orientation`);
    }
  }
});

test('W5-OD-01B 3D perspective projection <-> raycast round-trip parity across 4x4 & 5x5 and all 4 rotations', () => {
  const viewports = [
    { w: 1280, h: 800, pitch: CAMERA_CONFIG.pitchDesktopDeg, fov: CAMERA_CONFIG.fovDesktop, tz: 0.14 },
    { w: 390, h: 844, pitch: CAMERA_CONFIG.pitchPortraitDeg, fov: CAMERA_CONFIG.fovPortrait, tz: 0.04 },
  ];
  const up = new THREE.Vector3(0, 1, 0);

  for (const vp of viewports) {
    const cam = new THREE.PerspectiveCamera(vp.fov, vp.w / vp.h, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
    const tiltRad = ((90 - vp.pitch) * Math.PI) / 180;
    const dist = 12.2;
    cam.position.set(0, Math.cos(tiltRad) * dist, vp.tz + Math.sin(tiltRad) * dist);
    cam.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, vp.tz);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    for (const n of [4, 5]) {
      const spec = computeTray3DGridSpec(n);
      const plane = new THREE.Plane(up, -spec.cubeTopY);
      const raycaster = new THREE.Raycaster();
      const hitWorld = new THREE.Vector3();
      const hitLocal = new THREE.Vector3();
      const invTray = new THREE.Matrix4();

      for (let rot = 0; rot < 4; rot++) {
        const tray = new THREE.Group();
        tray.rotation.y = -rot * (Math.PI * 0.5);
        tray.updateMatrixWorld(true);
        invTray.copy(tray.matrixWorld).invert();

        for (let vIdx = 0; vIdx < n * n; vIdx++) {
          const expectedLogical = visualToLogicalIndex(vIdx, n, rot);
          const cell = spec.cells[expectedLogical];
          const proj = new THREE.Vector3(cell.x, spec.cubeTopY, cell.z)
            .applyMatrix4(tray.matrixWorld)
            .project(cam);
          const sx = (proj.x + 1) * 0.5 * vp.w;
          const sy = (1 - proj.y) * 0.5 * vp.h;

          // Raycast back from screen pixel (sx, sy)
          const ndc = new THREE.Vector2((sx / vp.w) * 2 - 1, -(sy / vp.h) * 2 + 1);
          raycaster.setFromCamera(ndc, cam);
          assert.ok(raycaster.ray.intersectPlane(plane, hitWorld), 'ray intersects cube top plane');
          hitLocal.copy(hitWorld).applyMatrix4(invTray);

          const halfInner = spec.innerSpan * 0.5;
          const c = Math.floor((hitLocal.x + halfInner) / spec.stride);
          const r = Math.floor((hitLocal.z + halfInner) / spec.stride);
          const hitLogical = r * n + c;
          const vis = logicalToVisualCoords(r, c, n, rot);

          assert.equal(hitLogical, expectedLogical, `round-trip logicalIdx ${n}x${n} rot=${rot} vIdx=${vIdx}`);
          assert.equal(vis.r * n + vis.c, vIdx, `round-trip vIdx ${n}x${n} rot=${rot}`);
        }
      }
    }
  }
});

test('W5-B04 computeTopAtlasSpec(): strictly <= 2.0 MiB CD-WF3-10 budget, distinct 4x4 vs 5x5, smaller Assay', () => {
  const MAX_ATLAS = 2 * 1024 * 1024;
  for (const dpr of [1, 2]) {
    for (const estCubePx of [44, 65, 84, 110, 160]) {
      const s4 = computeTopAtlasSpec(4, estCubePx, dpr, false);
      const s5 = computeTopAtlasSpec(5, estCubePx, dpr, false);
      const s5Assay = computeTopAtlasSpec(5, estCubePx * 0.72, dpr, true);

      assert.ok(s4.totalAtlasBytes <= MAX_ATLAS, `4x4 dpr=${dpr} cube=${estCubePx} <= 2 MiB (got ${s4.totalAtlasBytes})`);
      assert.ok(s5.totalAtlasBytes <= MAX_ATLAS, `5x5 dpr=${dpr} cube=${estCubePx} <= 2 MiB (got ${s5.totalAtlasBytes})`);
      assert.ok(s5Assay.totalAtlasBytes <= MAX_ATLAS, `5x5 Assay dpr=${dpr} <= 2 MiB (got ${s5Assay.totalAtlasBytes})`);
      assert.notEqual(s4.totalAtlasBytes, s5.totalAtlasBytes, `4x4 vs 5x5 atlas bytes differ at dpr=${dpr} cube=${estCubePx}`);
      assert.ok(s5Assay.totalAtlasBytes < s5.totalAtlasBytes, `Assay 5x5 atlas < active 5x5 at dpr=${dpr} cube=${estCubePx}`);
    }
  }
});

test('W5-OD-01B hotfix: board3d getLayout reports true projectedMinCubePx and gates NK-08 Assay < 44px (CD-WF2-08)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/js/board3d.js'), 'utf8');
  assert.equal(/\bcubeSize\s*:\s*lay2d\.cubeSize\b/.test(src), false, 'board3d.js must never overwrite cubeSize with unprojected lay2d.cubeSize');
  assert.match(src, /if\s*\(isSquareTray\)\s*\{[\s\S]*?cubeSize:\s*projectedMinCubePx/);

  // Even if flat cubeSize >= 44 (e.g. 44.8px on 256px 5x5), projectedMinCubePx < 44 MUST block NK-08 tap filtering
  const filtered = [];
  const ctrl = createInputController({
    layout: { gridSize: 5, outerPx: 256, cubeSize: 44.8, projectedMinCubePx: 36.94, bezelPx: 8, dividerPx: 4, cellStride: 48.8, pivotX: 128, pivotY: 128 },
    faces: new Array(25).fill('A'),
    isAssay: true,
    veiled: false,
    callbacks: { onAssayCubeFilter: (idx) => filtered.push(idx) },
  });
  assert.equal(ctrl.tapCube(0).action, 'assay_filter_below_44px');
  assert.equal(filtered.length, 0);

  // When projectedMinCubePx >= 44 (e.g. 45.6px on 320px 5x5 Assay), NK-08 stays enabled
  ctrl.setLayout({ gridSize: 5, outerPx: 320, cubeSize: 45.6, projectedMinCubePx: 45.6, bezelPx: 12, dividerPx: 4, cellStride: 60, pivotX: 160, pivotY: 160 });
  assert.equal(ctrl.tapCube(2).action, 'assay_filter');
  assert.deepEqual(filtered, [2]);
  ctrl.destroy();
});

test('W5-OD-01B static hygiene: inline.mjs compatible, deterministic PRNG, zero remote URLs, clear quartz only', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/js/board3d.js'), 'utf8');
  assert.equal(/\bexport\s+\*/.test(src), false, 'no export * in board3d.js');
  assert.equal(/\bexport\s+let\b/.test(src), false, 'no export let in board3d.js');
  assert.equal(/\bMath\.random\s*\(/.test(src), false, 'zero Math.random() calls in board3d.js');
  assert.equal(/https?:\/\//i.test(src), false, 'zero http(s):// URLs in board3d.js');
  assert.equal(/\b(alert|confirm|prompt)\s*\(/.test(src), false, 'zero blocking browser dialogs');
  assert.equal(/\b(boggle|scrabble)\b/i.test(src), false, 'zero trademark leakage');
  // CD-WF1-11: Clear Mount Ida quartz only — zero purple amethyst hues
  assert.equal(/#(6b4c9a|7b5ea7|8a2be2|9370db|9b59b6)/i.test(src), false, 'zero purple amethyst accents');
});

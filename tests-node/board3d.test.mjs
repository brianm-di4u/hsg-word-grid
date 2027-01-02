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
import { MESHES, MESH_PIECE_NAMES } from '../src/js/pieces-mesh.js';
import {
  CAMERA_CONFIG,
  CONDUIT_3D_METRICS,
  DESKTOP_PROP_MIN_ASPECT,
  ENV_INTENSITIES,
  QUALITY_TIERS,
  SETTLED_SIDE_QUARTZ,
  TRAY_3D_METRICS,
  TUMBLE_3D_DURATION_MS,
  TUMBLE_CONSTRAINTS,
  VEIL_LIFT_DURATION_MS,
  WATCHDOG_CONFIG,
  buildDailyLidPlateTex,
  buildOuachitaStudioEnvTexture,
  buildSettledQuartzSideCanvas,
  buildVeilCoverTex,
  compute3DTopCrownLayout,
  computeAssayChevronPlacement,
  computeAssayStepBadgeMetrics,
  computeAssayStepDirection,
  computeConduitSegmentSpan,
  computeDesktopPropLayout,
  computeTargetCubeQuaternion,
  computeTopAtlasSpec,
  computeTray3DGridSpec,
  computeTrayRotationScale,
  createAssayChevronGeometry,
  createBlenderQuartzCubeGeometry,
  createBlenderQuartzCubeSubGeometries,
  createChamferedCubeGeometry,
  createFrameWatchdog,
  createTumblePlan,
  decodePiece,
  estimateTextureGpuBytes,
  estimateWebglGpuVram,
  evaluatePropCrop3D,
  evaluateTumbleCube,
  evaluateVeilLift,
  fitTrayCamera,
  mergeBakedGeometries,
  paintQuartzFaceSlot,
  probe,
  projectVeiledLidBounds,
  resolve3DCubeState,
  selectSideWallMode,
  shouldShowVeinCollar,
} from '../src/js/board3d.js';
import { QUARTZ_STATES, ON_QUARTZ_SIGNALS, contrastRatio, drawOctagonBevel } from '../src/js/materials.js';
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
  // W6-BL-02: Zero PMREMGenerator usage (guarantees zero ANGLE D3D11 HLSL X4122 warnings)
  assert.equal(/\bnew\s+THREE\.PMREMGenerator\b/.test(src), false, 'zero PMREMGenerator calls in board3d.js');
  assert.equal(/\r\n/.test(src), false, 'strict LF line endings in board3d.js');
  const threeLibSrc = fs.readFileSync(path.join(ROOT, 'src/js/three-lib.js'), 'utf8');
  assert.equal(/\r\n/.test(threeLibSrc), false, 'strict LF line endings in three-lib.js');
  assert.equal(/https?:\/\//i.test(threeLibSrc), false, 'zero http(s):// URLs in three-lib.js');
  assert.ok(typeof THREE.DataTexture === 'function', 'three-lib exports DataTexture for offline CubeUV probe');
  assert.ok(THREE.CubeUVReflectionMapping !== undefined, 'three-lib exports CubeUVReflectionMapping');
  assert.equal(THREE.PMREMGenerator, undefined, 'unused PMREMGenerator tree-shaken out of three-lib.js');
});

test('W6-BL-02 decodePiece(): converts all 10 Blender Z-up meshes to Three.js Y-up with crevice AO and caching', () => {
  assert.equal(MESH_PIECE_NAMES.length, 10, 'exactly 10 Blender 5.2 sculpted pieces registered');
  assert.throws(() => decodePiece('nonexistent_piece_xyz'), /Unknown Blender mesh piece/);

  for (const name of MESH_PIECE_NAMES) {
    const raw = MESHES[name];
    const dec = decodePiece(name);
    assert.equal(decodePiece(name), dec, `${name}: decodePiece caches decoded BufferGeometries`);
    assert.equal(dec.name, name);
    assert.equal(dec.tris, raw.tris);
    assert.equal(dec.groups.length, raw.g.length);

    // Verify exact Z-up (x, y, z) -> Y-up (x, z, -y) bounds mapping
    const [loX, loY, loZ] = raw.lo;
    const [hiX, hiY, hiZ] = raw.hi;
    assert.ok(Math.abs(dec.boundsMin[0] - loX) < 1e-6, `${name}: boundsMin.x`);
    assert.ok(Math.abs(dec.boundsMin[1] - loZ) < 1e-6, `${name}: boundsMin.y = Blender lo.z`);
    assert.ok(Math.abs(dec.boundsMin[2] - (-hiY)) < 1e-6, `${name}: boundsMin.z = -Blender hi.y`);
    assert.ok(Math.abs(dec.boundsMax[0] - hiX) < 1e-6, `${name}: boundsMax.x`);
    assert.ok(Math.abs(dec.boundsMax[1] - hiZ) < 1e-6, `${name}: boundsMax.y = Blender hi.z`);
    assert.ok(Math.abs(dec.boundsMax[2] - (-loY)) < 1e-6, `${name}: boundsMax.z = -Blender lo.y`);
    assert.ok(dec.boundsMin[1] >= -0.001, `${name}: seated cleanly at Y >= 0 (${dec.boundsMin[1]})`);

    let totalTriIdx = 0;
    let minCol = 1;
    let maxCol = 0;
    for (const grp of dec.groups) {
      const geo = grp.geo;
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const uv = geo.attributes.uv;
      const col = geo.attributes.color;
      const idx = geo.index;
      assert.ok(pos && nrm && uv && col && idx, `${name}.${grp.name}: has pos, normal, uv, color, index`);
      assert.equal(nrm.count, pos.count);
      assert.equal(uv.count, pos.count);
      assert.equal(col.count, pos.count);
      assert.ok(idx.count > 0 && idx.count % 3 === 0);
      totalTriIdx += idx.count;

      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
        assert.ok(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz), `${name}.${grp.name}: finite pos`);
        // Ruling 23: full 3-axis Z-up -> Y-up bounds verification (px, py, pz)
        assert.ok(px >= dec.boundsMin[0] - 0.002 && px <= dec.boundsMax[0] + 0.002, `${name}.${grp.name}: X (${px.toFixed(4)}) inside Z-up->Y-up bounds [${dec.boundsMin[0]}, ${dec.boundsMax[0]}]`);
        assert.ok(py >= dec.boundsMin[1] - 0.002 && py <= dec.boundsMax[1] + 0.002, `${name}.${grp.name}: Y (${py.toFixed(4)}) inside Z-up->Y-up bounds [${dec.boundsMin[1]}, ${dec.boundsMax[1]}]`);
        assert.ok(pz >= dec.boundsMin[2] - 0.002 && pz <= dec.boundsMax[2] + 0.002, `${name}.${grp.name}: Z (${pz.toFixed(4)}) inside Z-up->Y-up bounds [${dec.boundsMin[2]}, ${dec.boundsMax[2]}]`);
        const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
        const nLen = Math.hypot(nx, ny, nz);
        assert.ok(nLen > 0.96 && nLen < 1.04, `${name}.${grp.name}: unit normal (len=${nLen})`);
        const u = uv.getX(i), v = uv.getY(i);
        assert.ok(u >= -1e-4 && u <= 1 + 1e-4 && v >= -1e-4 && v <= 1 + 1e-4, `${name}.${grp.name}: UV in [0,1]`);
        const cr = col.getX(i), cg = col.getY(i), cb = col.getZ(i);
        assert.ok(cr >= 0 && cr <= 1 && cg >= 0 && cg <= 1 && cb >= 0 && cb <= 1, `${name}.${grp.name}: AO color in [0,1]`);
        minCol = Math.min(minCol, cr, cg, cb);
        maxCol = Math.max(maxCol, cr, cg, cb);
      }
      for (let k = 0; k < idx.count; k++) {
        const vi = idx.getX(k);
        assert.ok(vi >= 0 && vi < pos.count, `${name}.${grp.name}: index ${vi} in bounds`);
      }
    }
    assert.equal(totalTriIdx / 3, raw.tris, `${name}: decoded triangle count matches metadata`);
    assert.ok(maxCol > 0.5, `${name}: vertex color AO non-black (max=${maxCol})`);
    assert.ok(minCol <= maxCol, `${name}: valid vertex color AO range [${minCol}, ${maxCol}]`);
  }
});

test('W6-BL-02 createBlenderQuartzCubeGeometry(): 3 material groups, 6 faceGroups, centered & micro-domed crown', () => {
  for (const n of [4, 5]) {
    const spec = computeTray3DGridSpec(n);
    const geo = createBlenderQuartzCubeGeometry(spec.cubeSpan, spec.cubeHeight);
    assert.equal(geo.groups.length, 3, `${n}x${n}: 3 material draw groups [sides, bevel, top]`);
    assert.equal(geo.userData.faceGroups.length, 6, `${n}x${n}: 6 mapped faceGroups (5 sibling sides + 1 top)`);
    assert.equal(geo.userData.faceGroups.filter((f) => f.isTop).length, 1);
    assert.equal(geo.userData.faceGroups.filter((f) => !f.isTop).length, 5);
    assert.ok(geo.userData.baseUv instanceof Float32Array);
    assert.equal(geo.userData.baseUv.length, geo.attributes.uv.count * 2);

    const pos = geo.attributes.position;
    let minY = Infinity, maxY = -Infinity, maxAbsX = 0, maxAbsZ = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      maxAbsX = Math.max(maxAbsX, Math.abs(x));
      maxAbsZ = Math.max(maxAbsZ, Math.abs(z));
    }
    assert.ok(Math.abs(minY - (-spec.cubeHeight * 0.5)) < 0.005, `${n}x${n}: flat bottom centered at -h/2`);
    assert.ok(maxY >= spec.cubeHeight * 0.5 - 0.005 && maxY <= spec.cubeHeight * 0.5 + 0.015, `${n}x${n}: micro-domed top at +h/2`);
    assert.ok(Math.abs(maxAbsX - spec.cubeSpan * 0.5) < 0.005, `${n}x${n}: X span matches cubeSpan`);
    assert.ok(Math.abs(maxAbsZ - spec.cubeSpan * 0.5) < 0.005, `${n}x${n}: Z span matches cubeSpan`);
    geo.dispose();
  }
});

test('W6-S4-01 buildOuachitaStudioEnvTexture(): zero-PMREM HalfFloatType HDR CubeUV DataTexture (>4.0 peak, 0.00% amethyst)', () => {
  const halfToFloat = (h) => {
    const s = (h & 0x8000) >> 15;
    const e = (h & 0x7c00) >> 10;
    const f = h & 0x03ff;
    if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
    if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
    return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
  };

  const tex = buildOuachitaStudioEnvTexture();
  assert.equal(tex.mapping, THREE.CubeUVReflectionMapping);
  assert.equal(tex.image.width, 336);
  assert.equal(tex.image.height, 256);
  assert.equal(tex.format, THREE.RGBAFormat);
  assert.equal(tex.type, THREE.HalfFloatType, 'W6-S4-01: CPU HalfFloatType linear HDR CubeUV (zero PMREMGenerator)');
  assert.equal(tex.colorSpace, THREE.NoColorSpace, 'W6-S4-01: linear HDR uses NoColorSpace');
  assert.equal(tex.generateMipmaps, false);

  const data = tex.image.data;
  assert.ok(data instanceof Uint16Array, 'HalfFloatType backing buffer is Uint16Array');
  assert.equal(data.length, 336 * 256 * 4);
  let hdrPeak = 0;
  let hdrHotPx = 0;
  let darkPx = 0;
  let amethystPx = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = halfToFloat(data[i]);
    const g = halfToFloat(data[i + 1]);
    const b = halfToFloat(data[i + 2]);
    const a = halfToFloat(data[i + 3]);
    assert.ok(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && Math.abs(a - 1.0) < 1e-3, 'finite linear HDR RGBA16F');
    const mx = Math.max(r, g, b);
    if (mx > hdrPeak) hdrPeak = mx;
    if (mx >= 2.0) hdrHotPx++;
    if (mx <= 0.12) darkPx++;
    if (r > g * 1.2 + 0.08 && b > g * 1.2 + 0.08) amethystPx++;
  }
  assert.ok(hdrPeak > 4.0, `W6-S4-01: warm NW sunlit key lobe exceeds 4.0 HDR peak (${hdrPeak.toFixed(2)} > 4.0)`);
  assert.ok(hdrHotPx > 120, `HDR softbox specular lobes present (${hdrHotPx} px >= 2.0)`);
  assert.ok(darkPx > 2000, `dark pine horizon / bench bounce present (${darkPx} dark px)`);
  assert.equal(amethystPx, 0, 'CD-WF3-07: strictly 0.00% purple amethyst tint in HDR studio environment probe');

  // Verify PMREMGenerator is NEVER introduced & leatherBumpTex is permanently retired from shaleMatrixMat
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  assert.equal(/\bnew\s+THREE\.PMREMGenerator\b/.test(src), false, 'CD-WF6-09: zero PMREMGenerator (0 D3D11 X4122 warnings)');
  const shaleBlock = src.slice(src.indexOf('const shaleMatrixMat ='), src.indexOf('const clearQuartzCrystalMat ='));
  assert.equal(/\bleatherBumpTex\b/.test(shaleBlock), false, 'W6-S4-01: leatherBumpTex permanently retired from shaleMatrixMat');
  tex.dispose();
});

test('W6-S4-04 buildVeilCoverTex() stays strictly unlettered & buildDailyLidPlateTex() renders Daily label once upright', () => {
  function makeMockCanvasDoc() {
    const textCalls = [];
    const transformCalls = [];
    const doc = {
      createElement() {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              font: '',
              textAlign: '',
              textBaseline: '',
              createLinearGradient() { return { addColorStop() {} }; },
              fillRect() {},
              strokeRect() {},
              fillText(txt, x, y) { textCalls.push({ txt, x, y, fillStyle: this.fillStyle }); },
              rotate(a) { transformCalls.push(['rotate', a]); },
              scale(sx, sy) { transformCalls.push(['scale', sx, sy]); },
            };
          },
        };
      },
    };
    return { doc, textCalls, transformCalls };
  }

  const fakeRenderer = { capabilities: { getMaxAnisotropy: () => 8 } };

  // 1. Slat cover texture NEVER renders any text (cannot bleed onto outer mitered rails or repeat!)
  const slatMock = makeMockCanvasDoc();
  const slatTex = buildVeilCoverTex(slatMock.doc, fakeRenderer, 8);
  assert.equal(slatMock.textCalls.length, 0, 'W6-S4-04: buildVeilCoverTex() draws 0 text labels onto slats');
  slatTex.dispose();

  // 2. Daily plate texture renders 'DAILY · YYYY-MM-DD' cleanly ONCE, upright (0 rotations/flips)
  const plateMock = makeMockCanvasDoc();
  const plateTex = buildDailyLidPlateTex(plateMock.doc, fakeRenderer, '2026-12-03', 8);
  assert.equal(plateMock.textCalls.length, 1, 'W6-S4-04: Daily plate draws exactly 1 centered label');
  assert.equal(plateMock.textCalls[0].txt, 'DAILY · 2026-12-03');
  assert.equal(plateMock.transformCalls.length, 0, 'W6-S4-04: Daily plate has 0 rotated/inverted canvas transforms');
  plateTex.dispose();

  // 3. Non-Daily plate draws 0 text
  const emptyMock = makeMockCanvasDoc();
  const emptyTex = buildDailyLidPlateTex(emptyMock.doc, fakeRenderer, '', 8);
  assert.equal(emptyMock.textCalls.length, 0, 'W6-S4-04: non-Daily plate renders 0 text');
  emptyTex.dispose();
});

test('W6-S6-03 estimateTextureGpuBytes() & estimateWebglGpuVram(): accurate mipmaps, HalfFloat, shadow map, renderbuffer & OQ-WF6-09 caps', () => {
  // RGBA8 with mipmaps (512x512 * 4 * 4/3 = 1,398,101 B)
  const rgbaMip = { image: { width: 512, height: 512 }, generateMipmaps: true, type: 1009 };
  assert.equal(estimateTextureGpuBytes(rgbaMip), Math.round(512 * 512 * 4 * (4 / 3)));

  // HalfFloat16 without mipmaps (336x256 * 8 * 1 = 688,128 B — HDR CubeUV studio envMap)
  const hfNoMip = { image: { width: 336, height: 256 }, generateMipmaps: false, type: 1016 };
  assert.equal(estimateTextureGpuBytes(hfNoMip), 336 * 256 * 8);

  // Float32 without mipmaps (64x64 * 16 = 65,536 B)
  const f32NoMip = { image: { width: 64, height: 64 }, generateMipmaps: false, type: 1015 };
  assert.equal(estimateTextureGpuBytes(f32NoMip), 64 * 64 * 16);

  // Deduplication: atlas textures passed in both arrays are NOT double counted
  const topAtlas = { image: { width: 512, height: 512 }, generateMipmaps: true, type: 1009 };
  const sideAtlas = { image: { width: 256, height: 256 }, generateMipmaps: true, type: 1009 };
  const pbrTex = { image: { width: 1024, height: 512 }, generateMipmaps: true, type: 1009 };

  const desktop = estimateWebglGpuVram({
    textures: [topAtlas, sideAtlas, pbrTex, pbrTex, hfNoMip],
    atlasTextures: [topAtlas, sideAtlas],
    shadowMapSize: 2048,
    drawingWidth: 960,
    drawingHeight: 800,
    transmissionScale: 0.5,
  });
  assert.equal(desktop.trackedTextureCount, 4, 'deduplicates shared & atlas textures');
  assert.equal(desktop.shadowMapVramBytes, 2048 * 2048 * 4, '2048x2048 shadow map = 16 MiB');
  assert.equal(desktop.renderbufferVramBytes, 960 * 800 * 12, 'backbuffer + depth/stencil + MSAA');
  assert.ok(desktop.transmissionVramBytes > 0, 'accounts for physical transmission render target when enabled');
  assert.equal(
    desktop.estimatedTotalGpuVramBytes,
    desktop.atlasGpuVramBytes + desktop.pbrTextureVramBytes + desktop.shadowMapVramBytes
      + desktop.renderbufferVramBytes + desktop.transmissionVramBytes,
  );
  assert.ok(desktop.estimatedTotalGpuVramBytes <= 48 * 1024 * 1024, 'Desktop Ultra <= 48 MiB (OQ-WF6-09)');

  const mobile = estimateWebglGpuVram({
    textures: [topAtlas, sideAtlas, pbrTex, hfNoMip],
    atlasTextures: [topAtlas, sideAtlas],
    shadowMapSize: 1024,
    drawingWidth: 609,
    drawingHeight: 609,
    transmissionScale: 0.4,
  });
  assert.equal(mobile.shadowMapVramBytes, 1024 * 1024 * 4, '1024x1024 shadow map = 4 MiB');
  assert.ok(mobile.estimatedTotalGpuVramBytes <= 32 * 1024 * 1024, 'Mobile High <= 32 MiB (OQ-WF6-09)');
});

test('W6-S4-02 physical optics contract: IOR 1.544 clear quartz, IOR 1.52 >=0.90 transmission loupe, glare-free matte top crown', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  assert.match(src, /clearQuartzCrystalMat[\s\S]*?transmission:\s*0\.7\d[\s\S]*?ior:\s*1\.544/, 'clearQuartzCrystalMat uses physical transmission + IOR 1.544');
  assert.match(src, /bevelQuartzMat[\s\S]*?transmission:\s*0\.\d+[\s\S]*?ior:\s*1\.544/, 'bevelQuartzMat uses physical transmission + IOR 1.544');
  assert.match(src, /loupeGlassMat[\s\S]*?transmission:\s*0\.9\d[\s\S]*?ior:\s*1\.52/, 'loupeGlassMat uses physical transmission >= 0.90 + IOR 1.52');
  const topBlock = src.slice(src.indexOf('const topQuartzMat ='), src.indexOf('const topQuartzDimMat ='));
  assert.equal(/\btransmission\b/.test(topBlock), false, 'topQuartzMat letter crown NEVER enables transmission (stays glare-free matte)');
});

test('W6-BL-02 QUALITY_TIERS, ENV_INTENSITIES, CONDUIT_3D_METRICS & sculpted Assay chevron contract', () => {
  // Quality tiers (Ultra vs High)
  assert.equal(QUALITY_TIERS.ultra.shadowMapSize, 2048);
  assert.equal(QUALITY_TIERS.high.shadowMapSize, 1024);
  assert.equal(QUALITY_TIERS.ultra.maxAnisotropy, 16);
  assert.equal(QUALITY_TIERS.high.maxAnisotropy, 8);
  assert.equal(QUALITY_TIERS.ultra.dprCap, 2.0);
  assert.equal(QUALITY_TIERS.high.dprCap, 1.5);
  assert.equal(QUALITY_TIERS.ultra.useBumpMaps, true);
  assert.equal(QUALITY_TIERS.high.useBumpMaps, false);
  assert.equal(QUALITY_TIERS.ultra.veinCollarDetail, 'full');
  assert.equal(QUALITY_TIERS.high.veinCollarDetail, 'simple');

  // Ruling 21 & W6-BL-02 reflection probe intensities
  assert.ok(ENV_INTENSITIES.quartzTop <= 0.10, `quartz_top envMapIntensity (${ENV_INTENSITIES.quartzTop}) <= 0.10 for >= 7:1 glare-free glyphs`);
  assert.equal(ENV_INTENSITIES.quartzBevel, 1.15);
  assert.equal(ENV_INTENSITIES.quartzCluster, 1.15);
  assert.equal(ENV_INTENSITIES.brassAntique, 0.95);
  assert.equal(ENV_INTENSITIES.loupeGlass, 1.25);
  assert.equal(ENV_INTENSITIES.matteDim, 0.0, 'CD-WF2-03: flat-matte Assay-Dim receives 0 env reflection');

  // W6-S1-03 (supersedes Wave 6 recessed floor groove): elevated upper inter-cube bevel channel
  // strictly inside [cubeTopY - 0.08, cubeTopY + 0.004], outside 72% top-face glyph safe zone,
  // and narrower than 5x5 diagonal chamfer clearance.
  for (const k of ['nodePadTopOffset', 'sheathTopOffset', 'coreTopOffset', 'chevronTopOffset', 'glintTopOffset', 'echoTopOffset']) {
    const v = CONDUIT_3D_METRICS[k];
    assert.ok(v >= -0.08 && v <= 0.004, `${k}=${v} strictly inside upper-bevel channel [-0.08, +0.004]`);
  }
  assert.equal(CONDUIT_3D_METRICS.glintTopOffset, 0.003, 'Relaxed glint bracket sits at cubeTopY + 0.003');
  const spec5 = computeTray3DGridSpec(5);
  const diagClearance5x5 = (spec5.stride / Math.SQRT2) - (0.622 * spec5.cubeSpan);
  assert.ok(CONDUIT_3D_METRICS.bridgeSheathRadius < diagClearance5x5, `bridge sheath (${CONDUIT_3D_METRICS.bridgeSheathRadius}) < 5x5 diagonal clearance (${diagClearance5x5.toFixed(4)})`);
  assert.ok(spec5.cubeTopY + CONDUIT_3D_METRICS.chevronTopOffset > spec5.cubeTopY, 'Assay chevron sits visibly above cube bevel shoulder');
  // Conduit cylinder tops must stay strictly beneath the 5x5 upper lapidary bevel shoulder (-0.0516 at |x|=0.491)
  // so beams never poke through cube bevels or occlude the WCAG focus ring at cubeTopY + 0.002..0.003.
  const bevelShoulder5x5 = -(0.064 * (spec5.cubeHeight / 0.62));
  const coreMaxTop = CONDUIT_3D_METRICS.coreTopOffset + CONDUIT_3D_METRICS.bridgeCoreRadius * 0.42;
  const sheathMaxTop = CONDUIT_3D_METRICS.sheathTopOffset + CONDUIT_3D_METRICS.bridgeSheathRadius * 0.34;
  assert.ok(coreMaxTop < bevelShoulder5x5, `conduit core top (${coreMaxTop.toFixed(4)}) stays beneath 5x5 bevel shoulder (${bevelShoulder5x5.toFixed(4)})`);
  assert.ok(sheathMaxTop < bevelShoulder5x5, `conduit sheath top (${sheathMaxTop.toFixed(4)}) stays beneath 5x5 bevel shoulder (${bevelShoulder5x5.toFixed(4)})`);
  assert.ok(CONDUIT_3D_METRICS.nodePadTopOffset < bevelShoulder5x5, `conduit pad (${CONDUIT_3D_METRICS.nodePadTopOffset}) stays beneath 5x5 bevel shoulder`);

  // Sculpted directional Assay chevron geometry (+Y upward top face, +Z apex)
  const chev = createAssayChevronGeometry();
  const pos = chev.attributes.position;
  const nrm = chev.attributes.normal;
  assert.ok(pos.count >= 24 && pos.count % 3 === 0);
  let topUpVerts = 0;
  let botDownVerts = 0;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(py) && Number.isFinite(pos.getZ(i)));
    if (py > 0 && nrm.getY(i) > 0.95) topUpVerts++;
    if (py < 0 && nrm.getY(i) < -0.95) botDownVerts++;
    if (pos.getZ(i) > maxZ) maxZ = pos.getZ(i);
  }
  assert.ok(topUpVerts >= 12, `Assay chevron top face (y>0) has outward +Y normals (got ${topUpVerts})`);
  assert.ok(botDownVerts >= 12, `Assay chevron bottom face (y<0) has outward -Y normals (got ${botDownVerts})`);
  assert.ok(maxZ > 0.08, `Assay chevron apex points along +Z (maxZ=${maxZ})`);
  chev.dispose();
});

function createRecordingCanvasCtx() {
  const ops = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    rect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h }); },
    clip() { ops.push({ op: 'clip' }); },
    translate(x, y) { ops.push({ op: 'translate', x, y }); },
    rotate(a) { ops.push({ op: 'rotate', a }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r, s, e) { ops.push({ op: 'arc', x, y, r, s, e }); },
    fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: ctx.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    fillText(text, x, y) { ops.push({ op: 'fillText', text, x, y, fillStyle: ctx.fillStyle, font: ctx.font }); },
    createLinearGradient() { return { addColorStop() {} }; },
    ops,
  };
  return ctx;
}

test('W6-S4-13: 3x Emerald Bridge preserves active cursor head via composite bridge_3x_head state', () => {
  // Active head inside a 2-vein 3x Bridge chain MUST resolve to bridge_3x_head (never overwritten by bridge_3x)
  assert.equal(
    resolve3DCubeState({ activeVeinHits: 2, inTrace: true, isHead: true, hasVein: true }),
    'bridge_3x_head',
  );
  assert.equal(
    resolve3DCubeState({ activeVeinHits: 2, inTrace: true, isHead: true, hasVein: false }),
    'bridge_3x_head',
  );
  assert.equal(
    resolve3DCubeState({ activeVeinHits: 2, inTrace: true, isHead: false, hasVein: true }),
    'bridge_3x',
  );
  assert.equal(
    resolve3DCubeState({ activeVeinHits: 1, inTrace: true, isHead: true, hasVein: true }),
    'active_head',
  );
  assert.equal(
    resolve3DCubeState({ activeVeinHits: 1, inTrace: true, isHead: false, hasVein: false }),
    'active_body',
  );
  assert.equal(
    resolve3DCubeState({ isAssay: true, assayHit: true, activeVeinHits: 2, inTrace: true, isHead: true }),
    'assay_path_lit',
  );

  // Material token meets WCAG >= 4.5:1 on glyph & dark on-quartz signals
  assert.ok(QUARTZ_STATES.bridge_3x_head, 'QUARTZ_STATES.bridge_3x_head defined');
  assert.ok(contrastRatio(QUARTZ_STATES.bridge_3x_head.glyphInk, QUARTZ_STATES.bridge_3x_head.face) >= 7.0);
  assert.ok(contrastRatio(ON_QUARTZ_SIGNALS.activeHeadCollar, QUARTZ_STATES.bridge_3x_head.face) >= 4.5);

  // Top crown paint emits both emerald prism rings AND bold active-head collar strokes
  const recorded = [];
  const ctx = createRecordingCanvasCtx();
  paintQuartzFaceSlot(ctx, 0, 0, 256, {
    face: 'R',
    state: 'bridge_3x_head',
    isTopCrown: true,
    recordColor: (c) => recorded.push(c),
  });
  const collarStrokes = ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.activeHeadCollar);
  const altStrokes = ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.activeHeadCollarAlt);
  assert.ok(collarStrokes.length >= 3, `bridge_3x_head draws prism rings + active-head collar (got ${collarStrokes.length} strokes)`);
  assert.ok(altStrokes.length >= 1, 'bridge_3x_head draws distinct inner active-head anchor ring');
  assert.ok(recorded.includes(ON_QUARTZ_SIGNALS.activeHeadCollar));

  // Analytic 2.5D bevel painter also supports bridge_3x_head with both prism ring and inset head collar
  const ctx2 = createRecordingCanvasCtx();
  const res = drawOctagonBevel(ctx2, 50, 50, 80, 0, 'bridge_3x_head');
  assert.equal(res.state, 'bridge_3x_head');
  assert.equal(res.face, QUARTZ_STATES.bridge_3x_head.face);
  const headBevelStrokes = ctx2.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.activeHeadCollar);
  assert.ok(headBevelStrokes.length >= 4, 'drawOctagonBevel renders prism rings + ticks + activeHeadCollar for bridge_3x_head');
});

test('W6-S1-03: upper-bevel conduits clear 72% top-face safe zone & active_body paints distinct #174A54 collar + cool-mint fill', () => {
  for (const n of [4, 5]) {
    const spec = computeTray3DGridSpec(n);
    const safeHalf = spec.cubeSpan * 0.36; // 72% central safe zone
    const crownHalf = spec.cubeSpan * 0.415; // flat octagonal top crown

    // Orthogonal segment (cell 0 -> cell 1)
    const ortho = computeConduitSegmentSpan(spec, 0, 1);
    assert.ok(ortho && ortho.len > 0.14, `${n}x${n} ortho conduit span visible (${ortho?.len.toFixed(3)})`);
    const c0 = spec.cells[0];
    const c1 = spec.cells[1];
    assert.ok(Math.abs(ortho.startX - c0.x) > crownHalf && Math.abs(ortho.startX - c0.x) > safeHalf, `${n}x${n} ortho start outside 72% safe zone & crown`);
    assert.ok(Math.abs(ortho.endX - c1.x) > crownHalf && Math.abs(ortho.endX - c1.x) > safeHalf, `${n}x${n} ortho end outside 72% safe zone & crown`);

    // Diagonal segment (cell 0 -> cell n+1)
    const diag = computeConduitSegmentSpan(spec, 0, n + 1);
    assert.ok(diag && diag.isDiag && diag.len > 0.28, `${n}x${n} diag conduit span visible (${diag?.len.toFixed(3)})`);
    const cd = spec.cells[n + 1];
    const d0 = Math.hypot(diag.startX - c0.x, diag.startZ - c0.z);
    const d1 = Math.hypot(diag.endX - cd.x, diag.endZ - cd.z);
    const safeDiagCorner = safeHalf * Math.SQRT2;
    assert.ok(d0 > safeDiagCorner && d1 > safeDiagCorner, `${n}x${n} diag endpoints strictly outside 72% safe zone corner`);
  }

  // active_body crown gets warm-light-compensated mint fill + distinct #174A54 perimeter collar
  const recorded = [];
  const ctxBody = createRecordingCanvasCtx();
  paintQuartzFaceSlot(ctxBody, 0, 0, 256, {
    face: 'E',
    state: 'active_body',
    isTopCrown: true,
    recordColor: (c) => recorded.push(c),
  });
  const bgFill = ctxBody.ops.find((o) => o.op === 'fillRect' && o.w === 256 && o.h === 256);
  assert.ok(bgFill && bgFill.fillStyle !== QUARTZ_STATES.idle.face, 'active_body uses warm-light-compensated cool-mint fill distinct from idle');
  assert.ok(contrastRatio(QUARTZ_STATES.idle.glyphInk, bgFill.fillStyle) >= 7.0, 'active_body glyph contrast >= 7:1');
  assert.ok(contrastRatio(ON_QUARTZ_SIGNALS.activeHeadCollar, bgFill.fillStyle) >= 4.5, 'active_body collar contrast >= 4.5:1');
  const bodyCollars = ctxBody.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === ON_QUARTZ_SIGNALS.activeHeadCollar);
  assert.equal(bodyCollars.length, 1, 'active_body paints crisp #174A54 octagonal perimeter collar');
  assert.ok(recorded.includes(ON_QUARTZ_SIGNALS.activeHeadCollar));

  // Verify glintBracketMat uses toneMapped: false in board3d.js
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  const glintMatBlock = src.slice(src.indexOf('const glintBracketMat ='), src.indexOf('const glintBracketMesh ='));
  assert.match(glintMatBlock, /toneMapped:\s*false/, 'glintBracketMat sets toneMapped: false');
});

test('W6-S1-04: preserves 6-face sibling letters during tumble & mutes settled side walls to frosted quartz (<= 1.35:1)', () => {
  // Phase selector preserves full sibling glyphs mid-air and swaps to frosted quartz once seated
  assert.equal(selectSideWallMode({ tumbleActive: true, cubeLanded: false, isAssayDim: false }), 'tumble_glyphs');
  assert.equal(selectSideWallMode({ tumbleActive: true, cubeLanded: true, isAssayDim: false }), 'settled_frosted');
  assert.equal(selectSideWallMode({ tumbleActive: false, cubeLanded: true, isAssayDim: false }), 'settled_frosted');
  assert.equal(selectSideWallMode({ tumbleActive: false, cubeLanded: true, isAssayDim: true }), 'assay_dim');

  // Settled frosted quartz side texture stays strictly <= 1.35:1 local contrast with ZERO decoy glyphs
  const ratio = contrastRatio(SETTLED_SIDE_QUARTZ.highlight, SETTLED_SIDE_QUARTZ.shadow);
  assert.ok(ratio <= 1.35, `settled frosted quartz side wall contrast (${ratio.toFixed(2)}:1) <= 1.35:1`);

  const ctx = createRecordingCanvasCtx();
  const fakeDoc = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  const c = buildSettledQuartzSideCanvas(fakeDoc);
  assert.equal(c.width, SETTLED_SIDE_QUARTZ.sizePx);
  assert.equal(c.height, SETTLED_SIDE_QUARTZ.sizePx);
  const textDraws = ctx.ops.filter((o) => o.op === 'fillText');
  assert.equal(textDraws.length, 0, 'settled side-wall texture renders ZERO dark decoy letter glyphs');
});

function boxesOverlap(a, b, eps = 0) {
  return a.minX < b.maxX + eps && a.maxX > b.minX - eps && a.minY < b.maxY + eps && a.maxY > b.minY - eps;
}

test('W6-P-N02: zero overlap between orientation base-line/glyph and top-right 3D Vein pill across all 4 rotations', () => {
  const ambiguousFaces = ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X', 'Qu'];
  const rotations = [0, 90, 180, 270];
  const labels = ['◇ 2x', '◇3x', '◇2'];

  for (const cellPx of [96, 128, 256]) {
    for (const face of ambiguousFaces) {
      for (const effAngleDeg of rotations) {
        for (const veinLabel of labels) {
          const lay = compute3DTopCrownLayout(cellPx, {
            face,
            isAssay: false,
            showUnderline: true,
            isTopCrown: true,
            veinLabel,
            effAngleDeg,
          });
          assert.ok(lay.veinPill.h <= cellPx * 0.17, `Vein pill height (${lay.veinPill.h}) <= 0.17 * cellPx`);
          assert.ok(lay.veinPill.maxY < -cellPx * 0.31, `Vein pill sits strictly outside |dy| <= 0.31 (maxY=${lay.veinPill.maxY / cellPx})`);
          assert.ok(
            !boxesOverlap(lay.underline, lay.veinPillGlyphLocal, 0),
            `0px overlap between underline and ${veinLabel} pill on ${face}@${effAngleDeg}deg (${cellPx}px)`,
          );
          assert.ok(
            !boxesOverlap(lay.glyphBox, lay.veinPillGlyphLocal, 0),
            `0px overlap between glyph and ${veinLabel} pill on ${face}@${effAngleDeg}deg (${cellPx}px)`,
          );
        }
      }
    }
  }

  // Verify actual painted fillRects on N @ 180deg with ◇3x stay strictly disjoint
  const ctx = createRecordingCanvasCtx();
  paintQuartzFaceSlot(ctx, 0, 0, 256, {
    face: 'N',
    state: 'bridge_3x',
    isTopCrown: true,
    showUnderline: true,
    veinLabel: '◇3x',
    badgeCounterDeg: 180,
  });
  const ulRect = ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === QUARTZ_STATES.idle.glyphInk);
  const pillRect = ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#063B50');
  assert.ok(ulRect && pillRect, 'both orientation underline and ◇3x pill are painted');
  // Transform pillRect by 180 deg around center (128, 128) -> (-x, -y) relative to center
  const ulBox = { minX: ulRect.x - 128, maxX: ulRect.x + ulRect.w - 128, minY: ulRect.y - 128, maxY: ulRect.y + ulRect.h - 128 };
  const pillBox180 = {
    minX: -(pillRect.x + pillRect.w),
    maxX: -pillRect.x,
    minY: -(pillRect.y + pillRect.h),
    maxY: -pillRect.y,
  };
  assert.ok(!boxesOverlap(ulBox, pillBox180, 0), `painted 180deg underline (${ulBox.maxY.toFixed(1)}) clears painted ◇3x pill (${pillBox180.minY.toFixed(1)})`);
});

test('W6-S4-12: Assay crown step badges compute exact outgoing direction across 8 neighbors x 4 rotations & paint directional carets', () => {
  // Center cell of 5x5 is logical index 12 (r=2, c=2); check all 8 neighbors across all 4 tray rotations
  const offsets = [
    [-1, 0], [-1, 1], [0, 1], [1, 1],
    [1, 0], [1, -1], [0, -1], [-1, -1],
  ];
  for (const baseRot of [0, 1, 2, 3]) {
    for (const [dr, dc] of offsets) {
      const fromIdx = 12;
      const toIdx = (2 + dr) * 5 + (2 + dc);
      const dir = computeAssayStepDirection(fromIdx, toIdx, 5, baseRot);
      assert.ok(dir, `direction resolved for (${dr},${dc}) @ rot=${baseRot}`);
      // Clockwise 90-deg rotation maps visual (dx, dy) -> (-dy, dx)
      let expDx = dc;
      let expDy = dr;
      for (let k = 0; k < baseRot; k++) {
        const nx = -expDy || 0;
        const ny = expDx || 0;
        expDx = nx;
        expDy = ny;
      }
      assert.equal(dir.dx, expDx, `rot=${baseRot} dx matches visual clockwise rotation`);
      assert.equal(dir.dy, expDy, `rot=${baseRot} dy matches visual clockwise rotation`);
      assert.ok(Math.abs(Math.hypot(dir.ux, dir.uy) - 1) < 1e-6);
    }
  }
  assert.equal(computeAssayStepDirection(12, 12, 5, 0), null);

  // Non-terminal step badge paints directional caret triangle with #F4F6F5 halo; terminal End badge omits caret
  const ctxMid = createRecordingCanvasCtx();
  paintQuartzFaceSlot(ctxMid, 0, 0, 256, {
    face: 'A',
    state: 'assay_path_lit',
    isAssay: true,
    isTopCrown: true,
    stepLabel: '2',
    stepNum: 2,
    stepIsEnd: false,
    stepOutDir: computeAssayStepDirection(5, 6, 4, 0), // East (+1, 0)
  });
  const caretHalos = ctxMid.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#F4F6F5');
  assert.equal(caretHalos.length, 1, 'non-terminal Assay step badge paints 1 high-contrast directional caret');

  const ctxEnd = createRecordingCanvasCtx();
  paintQuartzFaceSlot(ctxEnd, 0, 0, 256, {
    face: 'R',
    state: 'assay_path_lit',
    isAssay: true,
    isTopCrown: true,
    stepLabel: '6',
    stepNum: 6,
    stepIsEnd: true,
    stepOutDir: null,
  });
  const endHalos = ctxEnd.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#F4F6F5');
  assert.equal(endHalos.length, 0, 'terminal Assay End badge omits outgoing caret');
});

test('W6-S4-06: 2-digit Assay End-Diamond expands into chamfered pill-diamond with dark halo & clears Qu at 44.8px', () => {
  // Single-digit End Diamond expands 1.22x; 2-digit End badge ('16') widens into chamfered pill-diamond
  const singleEnd = computeAssayStepBadgeMetrics(100, '6', true, true);
  const doubleEnd = computeAssayStepBadgeMetrics(100, '16', true, true);
  assert.equal(singleEnd.shape, 'diamond');
  assert.equal(doubleEnd.shape, 'chamfer_pill_diamond');
  assert.ok(doubleEnd.sw >= 30, `2-digit End pill-diamond width (${doubleEnd.sw}) >= 0.30 * cellPx`);
  assert.ok(doubleEnd.usableMidWidth >= 27, `2-digit End usable mid-height width (${doubleEnd.usableMidWidth.toFixed(1)}) prevents waist clipping`);

  // Verify 0px overlap with Assay Qu glyph and top-right ◇2 Vein pill at 44.8px cell size
  const cellPx = 44.8;
  const crown = compute3DTopCrownLayout(cellPx, {
    face: 'Qu',
    isAssay: true,
    showUnderline: false,
    isTopCrown: true,
    veinLabel: '◇2',
    effAngleDeg: 0,
  });
  const end16 = computeAssayStepBadgeMetrics(cellPx, '16', true, true);
  assert.ok(!boxesOverlap(crown.glyphBox, end16, 0), '2-digit End badge clears Assay Qu glyph box at 44.8px');
  assert.ok(end16.minY - crown.glyphBox.maxY >= 1.5, `vertical clearance vs Qu (${(end16.minY - crown.glyphBox.maxY).toFixed(2)}px) >= 1.5px`);
  assert.ok(!boxesOverlap(crown.veinPill, end16, 0), '2-digit End badge clears top-right ◇2 Vein pill');

  // Verify subtle dark halo stroke is painted on End badges
  const ctx = createRecordingCanvasCtx();
  paintQuartzFaceSlot(ctx, 0, 0, 128, {
    face: 'Qu',
    state: 'assay_path_lit',
    isAssay: true,
    isTopCrown: true,
    veinLabel: '◇2',
    stepLabel: '16',
    stepNum: 16,
    stepIsEnd: true,
  });
  const darkHalos = ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === 'rgba(20, 15, 11, 0.58)');
  assert.equal(darkHalos.length, 1, 'End-Diamond / chamfered pill-diamond paints subtle dark halo outline');
});

test('W6-S1-06 / W3-S3-02: Desktop Assay Workbench keeps all 3 real-scale 3D props visible (edge-cropped) down to aspect >= 1.08', () => {
  assert.equal(DESKTOP_PROP_MIN_ASPECT, 1.08);
  const halfOuter = TRAY_3D_METRICS.outerSpan * 0.5;
  const viewports = [
    { name: '1280x800 S07 Active (960x800)', w: 960, h: 800 },
    { name: '1280x800 S10/S11 Assay (925x800, aspect 1.156)', w: 925, h: 800 },
    { name: 'Tight split-desktop (870x800, aspect 1.0875)', w: 870, h: 800 },
    { name: '1440x900 Wide (1080x900)', w: 1080, h: 900 },
  ];

  for (const vp of viewports) {
    const f = computeDesktopPropLayout(vp.w, vp.h, 4);
    assert.equal(f.allowProps, true, `${vp.name}: allowProps === true`);
    assert.equal(f.isSplitDesktop, true, `${vp.name}: split desktop layout active`);

    // Solve exact camera distance using the same PerspectiveCamera & verify real-scale prop crop & tray clearance
    const cam = new THREE.PerspectiveCamera(CAMERA_CONFIG.fovDesktop, f.aspect, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
    const pitchRad = ((90 - CAMERA_CONFIG.pitchDesktopDeg) * Math.PI) / 180;
    const tz = 0.14;
    const fitHalf = halfOuter + 0.08;
    const topY = TRAY_3D_METRICS.wallHeight + 0.12;
    const trayCorners = [
      [-fitHalf, 0, -fitHalf], [fitHalf, 0, -fitHalf], [-fitHalf, 0, fitHalf], [fitHalf, 0, fitHalf],
      [-fitHalf, topY, -fitHalf], [fitHalf, topY, -fitHalf], [-fitHalf, topY, fitHalf], [fitHalf, topY, fitHalf],
    ];
    const tmp = new THREE.Vector3();
    let lo = 4;
    let hi = 40;
    for (let k = 0; k < 28; k++) {
      const mid = (lo + hi) * 0.5;
      cam.position.set(0, Math.cos(pitchRad) * mid, tz + Math.sin(pitchRad) * mid);
      cam.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, tz);
      cam.updateMatrixWorld(true);
      let ok = true;
      for (const c of trayCorners) {
        tmp.set(c[0], c[1], c[2]).project(cam);
        if (Math.abs(tmp.x) > 1 - f.margin || Math.abs(tmp.y) > 1 - f.margin) { ok = false; break; }
      }
      if (ok) hi = mid; else lo = mid;
    }
    cam.position.set(0, Math.cos(pitchRad) * hi, tz + Math.sin(pitchRad) * hi);
    cam.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, tz);
    cam.updateMatrixWorld(true);

    for (const label of ['quartz', 'loupe', 'notebook']) {
      const p = f.props[label];
      const crop = evaluatePropCrop3D(p.bounds, cam, vp.w, vp.h, halfOuter);
      assert.equal(crop.intrusive, false, `${vp.name} ${label} stays strictly outside tray outer rim (clearance=${crop.trayClearanceWorld})`);
      assert.ok(crop.trayClearanceWorld >= 0.14, `${vp.name} ${label} clearance >= 0.14 world units (got ${crop.trayClearanceWorld})`);
      assert.equal(crop.visible, true, `${vp.name} ${label} stays visibly framed (visFrac=${crop.visFracX}x${crop.visFracY}, visPx=${crop.visPxW}x${crop.visPxH})`);
    }
    assert.ok(f.props.loupeNotebookGapMm >= 5.0, `${vp.name} keeps >= 5 mm Z gap between loupe and notebook (got ${f.props.loupeNotebookGapMm} mm)`);
  }

  // Portrait mobile (360x360 compact square / 390x520 portrait) still hides side props cleanly
  assert.equal(computeDesktopPropLayout(360, 360).allowProps, false);
  assert.equal(computeDesktopPropLayout(390, 520).allowProps, false);
});

test('W6-S4-05: dynamic s(theta) scale prevents 45-deg mobile 3D rotation corner clipping (CD-WF2-06)', () => {
  // Exact 1.0 at all cardinal resting angles (0/90/180/270 deg)
  for (const deg of [0, 90, 180, 270, 360]) {
    assert.equal(
      computeTrayRotationScale((deg * Math.PI) / 180, { isCompactSquare: true, fitHalf: 2.13 }),
      1.0,
      `cardinal ${deg}deg keeps exact 1.0 resting scale`,
    );
  }
  const s45 = computeTrayRotationScale(Math.PI * 0.25, { isCompactSquare: true, fitHalf: 2.13 });
  assert.ok(s45 < 0.71 && s45 > 0.55, `45-deg compact mobile scale (${s45.toFixed(4)}) shrinks cleanly below 1/sqrt(2)`);

  // Verify 0px clipping of all 8 outer brass tray corners + all 25 5x5 cube crowns across 0..90 deg on 360x360 mobile
  const spec5 = computeTray3DGridSpec(5);
  const fitHalf = 2.13;
  const cam = new THREE.PerspectiveCamera(18, 1.0, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
  const pitchRad = ((90 - 74) * Math.PI) / 180;
  const tz = 0.01;
  const margin = 0.006;
  const topFitY = spec5.cubeTopY + 0.02;
  const fitCorners = [
    [-fitHalf, TRAY_3D_METRICS.floorY, -fitHalf], [fitHalf, TRAY_3D_METRICS.floorY, -fitHalf],
    [-fitHalf, TRAY_3D_METRICS.floorY, fitHalf], [fitHalf, TRAY_3D_METRICS.floorY, fitHalf],
    [-fitHalf, topFitY, -fitHalf], [fitHalf, topFitY, -fitHalf],
    [-fitHalf, topFitY, fitHalf], [fitHalf, topFitY, fitHalf],
  ];
  const tmp = new THREE.Vector3();
  let lo = 4;
  let hi = 40;
  for (let k = 0; k < 28; k++) {
    const mid = (lo + hi) * 0.5;
    cam.position.set(0, Math.cos(pitchRad) * mid, tz + Math.sin(pitchRad) * mid);
    cam.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, tz);
    cam.updateMatrixWorld(true);
    let ok = true;
    for (const c of fitCorners) {
      tmp.set(c[0], c[1], c[2]).project(cam);
      if (Math.abs(tmp.x) > 1 - margin || Math.abs(tmp.y) > 1 - margin) { ok = false; break; }
    }
    if (ok) hi = mid; else lo = mid;
  }
  cam.position.set(0, Math.cos(pitchRad) * hi, tz + Math.sin(pitchRad) * hi);
  cam.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, tz);
  cam.updateMatrixWorld(true);

  const halfOuter = TRAY_3D_METRICS.outerSpan * 0.5;
  const brassCorners = [
    [-halfOuter, TRAY_3D_METRICS.wallHeight, -halfOuter],
    [halfOuter, TRAY_3D_METRICS.wallHeight, -halfOuter],
    [-halfOuter, TRAY_3D_METRICS.wallHeight, halfOuter],
    [halfOuter, TRAY_3D_METRICS.wallHeight, halfOuter],
  ];
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const z0 = new THREE.Vector3();
  for (const deg of [15, 30, 45, 60, 75]) {
    const rad = (deg * Math.PI) / 180;
    const s = computeTrayRotationScale(rad, { isCompactSquare: true, fitHalf });
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rad);
    sc.setScalar(s);
    mat.compose(z0, q, sc);
    // Check all 4 brass outer corners at 45-deg (and intermediate angles) stay inside viewport
    if (deg >= 30 && deg <= 60) {
      for (const bc of brassCorners) {
        tmp.set(bc[0], bc[1], bc[2]).applyMatrix4(mat).project(cam);
        assert.ok(Math.abs(tmp.x) <= 1.0 && Math.abs(tmp.y) <= 1.0, `brass corner clipped at ${deg}deg (ndc=${tmp.x.toFixed(3)},${tmp.y.toFixed(3)})`);
      }
    }
    // Check all 25 5x5 cube crowns stay strictly 0px-clipped across every mid-rotation angle
    const hc = spec5.cubeSpan * 0.5;
    for (const cell of spec5.cells) {
      for (const [ox, oz] of [[-hc, -hc], [hc, -hc], [-hc, hc], [hc, hc]]) {
        tmp.set(cell.x + ox, spec5.cubeTopY, cell.z + oz).applyMatrix4(mat).project(cam);
        assert.ok(Math.abs(tmp.x) <= 1.0 && Math.abs(tmp.y) <= 1.0, `5x5 cube ${cell.idx} clipped at ${deg}deg (ndc=${tmp.x.toFixed(3)},${tmp.y.toFixed(3)})`);
      }
    }
  }
});

test('W6-S4-07: tumble constrains scatter (<= +/-0.16 cellSpan), enforces >=1.15x cube clearance, 6% top-frustum margin & defers vein_collar', () => {
  assert.equal(TUMBLE_CONSTRAINTS.maxScatterRatio, 0.16);
  assert.equal(TUMBLE_CONSTRAINTS.minPairwiseClearanceRatio, 1.15);
  assert.equal(TUMBLE_CONSTRAINTS.topFrustumMargin, 0.06);

  // Build representative Desktop split-pane camera (960x800, 58 deg) to test 6% top-frustum safe margin
  const deskCam = new THREE.PerspectiveCamera(CAMERA_CONFIG.fovDesktop, 960 / 800, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
  const tiltRad = ((90 - CAMERA_CONFIG.pitchDesktopDeg) * Math.PI) / 180;
  deskCam.position.set(0, Math.cos(tiltRad) * 14.0, 0.14 + Math.sin(tiltRad) * 14.0);
  deskCam.lookAt(0, TRAY_3D_METRICS.floorY + 0.22, 0.14);
  deskCam.updateMatrixWorld(true);

  const tmp = new THREE.Vector3();
  for (const n of [4, 5]) {
    const spec = computeTray3DGridSpec(n);
    const maxScatter = spec.cellSpan * 0.16;
    const minClearance = spec.cubeSpan * 1.15;
    const cubeRadius = Math.hypot(spec.cubeSpan, spec.cubeHeight, spec.cubeSpan) * 0.5;

    for (const seed of [101, 20261203, 77777]) {
      const plan = createTumblePlan({
        gridSize: n,
        seed,
        veinIndices: [1, n + 2],
        ruleset: 'quartz',
        camera: deskCam,
        topFrustumMargin: 0.06,
      });

      // 1. Horizontal scatter <= +/-0.16 * cellSpan & camera top-frustum 6% margin (ndc.y <= 0.88)
      for (const c of plan.cubes) {
        assert.ok(Math.abs(c.launchX - c.targetX) <= maxScatter + 1e-5, `${n}x${n} cube ${c.idx} launchX within +/-0.16 cellSpan`);
        assert.ok(Math.abs(c.launchZ - c.targetZ) <= maxScatter + 1e-5, `${n}x${n} cube ${c.idx} launchZ within +/-0.16 cellSpan`);
        assert.ok(Math.abs(c.midX - c.targetX) <= maxScatter + 1e-5, `${n}x${n} cube ${c.idx} midX within +/-0.16 cellSpan`);
        assert.ok(Math.abs(c.midZ - c.targetZ) <= maxScatter + 1e-5, `${n}x${n} cube ${c.idx} midZ within +/-0.16 cellSpan`);
        assert.equal(c.landMs, c.bounce1AtMs, 'cube.landMs tracks socket seat timestamp');
        tmp.set(c.targetX, c.peakY + cubeRadius, c.targetZ - maxScatter).project(deskCam);
        assert.ok(tmp.y <= 0.885, `${n}x${n} seed=${seed} cube ${c.idx} clears 6% top viewport margin (ndc.y=${tmp.y.toFixed(3)})`);
      }

      // 2. Pairwise 3D clearance >= 1.15 * cubeSpan across mid-air samples (zero interpenetration!)
      for (const t of [160, 210, 250, 300, 350]) {
        const poses = plan.cubes.map((c) => evaluateTumbleCube(c, t, 0));
        for (let i = 0; i < poses.length; i++) {
          if (poses[i].y <= spec.restCenterY + 0.25) continue;
          for (let j = i + 1; j < poses.length; j++) {
            if (poses[j].y <= spec.restCenterY + 0.25) continue;
            const d = Math.hypot(poses[j].x - poses[i].x, poses[j].y - poses[i].y, poses[j].z - poses[i].z);
            assert.ok(
              d >= minClearance - 1e-3,
              `${n}x${n} seed=${seed} t=${t}ms cubes (${i},${j}) 3D distance ${d.toFixed(3)} >= ${minClearance.toFixed(3)}`,
            );
          }
        }
      }
    }
  }

  // 3. Vein collar stays hidden while airborne (elapsedMs < cube.landMs) and reveals once seated
  assert.equal(shouldShowVeinCollar({ hasVein: true, ruleset: 'quartz', tumbleActive: true, elapsedMs: 220, cubeLandMs: 410 }), false);
  assert.equal(shouldShowVeinCollar({ hasVein: true, ruleset: 'quartz', tumbleActive: true, elapsedMs: 410, cubeLandMs: 410 }), true);
  assert.equal(shouldShowVeinCollar({ hasVein: true, ruleset: 'quartz', tumbleActive: false, elapsedMs: 0, cubeLandMs: 410 }), true);
  assert.equal(shouldShowVeinCollar({ hasVein: true, ruleset: 'classic', tumbleActive: false, elapsedMs: 500, cubeLandMs: 410 }), false);
  assert.equal(shouldShowVeinCollar({ hasVein: false, ruleset: 'quartz', tumbleActive: false, elapsedMs: 500, cubeLandMs: 410 }), false);
});

test('W6-S6-01: instanced cube sub-geometries, merged journal details & zero-allocation conduit/focus/glint/echo pools', () => {
  // 1. Shared immutable quartz_cube sub-geometries unshare cross-face vertices with exact aSideFace in {-1, 0..4}
  const sub = createBlenderQuartzCubeSubGeometries(0.72, 0.50);
  assert.ok(sub.sidesGeo && sub.bevelGeo && sub.topGeo, 'all 3 immutable sub-geometries created');
  const sideFaceAttr = sub.sidesGeo.attributes.aSideFace;
  assert.ok(sideFaceAttr && sideFaceAttr.count === sub.sidesGeo.attributes.position.count, 'aSideFace attribute covers every vertex');
  const seenFaces = new Set();
  for (let i = 0; i < sideFaceAttr.count; i++) {
    const f = sideFaceAttr.getX(i);
    assert.ok(f >= -1 && f <= 4, `aSideFace ${f} in [-1..4]`);
    if (f >= 0) seenFaces.add(f);
  }
  assert.equal(seenFaces.size, 5, 'all 5 sibling faces tagged in aSideFace');
  sub.sidesGeo.dispose();
  sub.bevelGeo.dispose();
  sub.topGeo.dispose();

  // 2. mergeBakedGeometries combines field_journal flat-colored sub-parts into 1 draw geometry with baked linear colors
  const jDec = decodePiece('field_journal');
  const flatParts = jDec.groups.filter((g) => !['leather_top', 'leather_cover', 'brass_antique'].includes(g.name));
  assert.ok(flatParts.length >= 6, `field_journal has >= 6 flat sub-parts to merge (got ${flatParts.length})`);
  const merged = mergeBakedGeometries(flatParts.map((g) => ({ geo: g.geo, bakeColorHex: 0x754f30 })));
  const expectedVerts = flatParts.reduce((a, g) => a + g.geo.attributes.position.count, 0);
  const expectedIdx = flatParts.reduce((a, g) => a + g.geo.index.count, 0);
  assert.equal(merged.attributes.position.count, expectedVerts, 'merged geometry preserves exact vertex count');
  assert.equal(merged.index.count, expectedIdx, 'merged geometry preserves exact index count');
  merged.dispose();

  // 3. Static contract: zero dynamic new Geometry/Material allocations inside syncConduits/Focus/Glint/Echo
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  const syncBlock = src.slice(src.indexOf('function syncConduits('), src.indexOf('function syncParticles3D('));
  assert.equal(/new\s+THREE\.\w*(Geometry|Material)/.test(syncBlock), false, 'syncConduits/Focus/Glint/Echo perform ZERO per-step GPU geometry/material allocations');
  assert.equal(/createAssayChevronGeometry\s*\(/.test(syncBlock), false, 'syncConduits reuses pre-allocated chevron pool geometry');
  assert.equal(/clearGroupMeshes/.test(src), false, 'legacy clearGroupMeshes churn removed');
});

test('W6-S2-01: every THREE.<Symbol> referenced in board3d.js exists in tree-shaken three-lib.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  const refs = new Set();
  for (const m of src.matchAll(/\bTHREE\.([A-Za-z0-9_]+)\b/g)) {
    refs.add(m[1]);
  }
  assert.ok(refs.size >= 15, `expected >= 15 THREE.* references, got ${refs.size}`);
  const missing = [...refs].filter((name) => typeof THREE[name] === 'undefined');
  assert.deepEqual(missing, [], `missing tree-shaken THREE exports in three-lib.js: ${missing.join(', ')}`);
});

test('Vein text uses the upright space inside the fitted crown badge', () => {
  for (const side of [96,128,256]) for (const veinLabel of ['◇2','◇3x','◇ 2x']) {
    const ctx = createRecordingCanvasCtx();
    const tile = { face:'Qu', veinLabel, state:'vein_2x', isTopCrown:true };
    paintQuartzFaceSlot(ctx,0,0,side,tile);
    const { veinPill } = compute3DTopCrownLayout(side,tile);
    const label = ctx.ops.find(op=>op.op==='fillText' && op.text===veinLabel);
    const size = Number(label.font.match(/(\d+)px/)[1]);
    assert.ok(size >= Math.floor(veinPill.h * .9), `${veinLabel} only ${size}px on a ${veinPill.h}px plate`);
  }
});

test('W6-S4-02: compact 5x5 mobile Assay chevrons scale cleanly, suppress redundant SW chevron, and keep >=2px step-badge separation', () => {
  const spec5 = computeTray3DGridSpec(5);
  const chevGeo = createAssayChevronGeometry();
  const chevPos = chevGeo.attributes.position;
  // Project all 8 directions from center cell 12 (r2, c2) on compact mobile S11 trays (256x256 for 390x844, 216x216 for 320x568)
  const neighbors = [
    { to: 7,  dir: 'N' },
    { to: 8,  dir: 'NE' },
    { to: 13, dir: 'E' },
    { to: 18, dir: 'SE' },
    { to: 17, dir: 'S' },
    { to: 16, dir: 'SW' },
    { to: 11, dir: 'W' },
    { to: 6,  dir: 'NW' },
  ];

  const boxGapPx = (a, b) => {
    const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
    const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
    return Math.hypot(dx, dy);
  };

  for (const trayPx of [256, 216]) {
    const cam = new THREE.PerspectiveCamera(CAMERA_CONFIG.fovPortrait, 1, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
    fitTrayCamera(cam, trayPx, trayPx, spec5, false);
    cam.updateMatrixWorld();
    const estCubePx = (trayPx / 5) * 0.72;
    const crownHalf = spec5.cubeSpan * 0.415; // CUBE_CROWN_HALF

    const projectWorld = (wx, wy, wz) => {
      const v = new THREE.Vector3(wx, wy, wz).project(cam);
      return { x: (v.x * 0.5 + 0.5) * trayPx, y: (-v.y * 0.5 + 0.5) * trayPx };
    };

    const projectBadgeBox = (cellIdx, stepLabel, isEnd) => {
      const c = spec5.cells[cellIdx];
      const bm = computeAssayStepBadgeMetrics(100, stepLabel, isEnd, true, { stepNum: Number(stepLabel) });
      // Map top-crown UV coords [-50..+50] -> world XZ [-crownHalf..+crownHalf] around (c.x, c.z)
      const corners = [
        [bm.sx, bm.sy],
        [bm.sx + bm.sw, bm.sy],
        [bm.sx + bm.sw, bm.sy + bm.sh],
        [bm.sx, bm.sy + bm.sh],
      ];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [ux, uy] of corners) {
        const p = projectWorld(c.x + (ux / 50) * crownHalf, spec5.cubeTopY, c.z + (uy / 50) * crownHalf);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return { minX, maxX, minY, maxY };
    };

    for (const { to, dir } of neighbors) {
      const cp = computeAssayChevronPlacement(spec5, 12, to, { estCubePx, baseRot: 0 });
      assert.ok(cp, `${trayPx}px ${dir}: placement returned`);
      if (dir === 'SW') {
        assert.equal(cp.visible, false, `${trayPx}px SW chevron suppressed because source step pill draws external SW caret`);
        assert.equal(cp.suppressedReason, 'sw_badge_caret');
        // Confirm source step pill DOES produce external caret toward SW
        const stepOutDir = computeAssayStepDirection(12, to, 5, 0);
        const bm = computeAssayStepBadgeMetrics(60, '4', false, true, { stepNum: 4, stepOutDir });
        assert.equal(bm.caret?.mode, 'external', 'SW step badge renders external SW directional caret');
      } else {
        assert.equal(cp.visible, true, `${trayPx}px ${dir}: chevron visible`);
        assert.ok(cp.scale <= 0.60, `${trayPx}px ${dir}: compact 5x5 chevScale scaled down (${cp.scale} <= 0.60)`);
        // Project chevron outline into screen pixels and check >= 2.0 px separation from BOTH source & destination SW badges
        const cosA = Math.cos(cp.angle);
        const sinA = Math.sin(cp.angle);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let vi = 0; vi < chevPos.count; vi++) {
          const lx = chevPos.getX(vi) * cp.scale;
          const ly = chevPos.getY(vi);
          const lz = chevPos.getZ(vi) * cp.scale;
          const wx = cp.x + lx * cosA + lz * sinA;
          const wz = cp.z - lx * sinA + lz * cosA;
          const p = projectWorld(wx, spec5.cubeTopY + CONDUIT_3D_METRICS.chevronTopOffset + ly, wz);
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const chevBox = { minX, maxX, minY, maxY };
        const srcBadge = projectBadgeBox(12, '4', false);
        const dstBadge = projectBadgeBox(to, '5', true);
        const gapSrc = boxGapPx(chevBox, srcBadge);
        const gapDst = boxGapPx(chevBox, dstBadge);
        assert.ok(gapSrc >= 2.0, `${trayPx}px ${dir}: chevron clears source badge by >= 2px (got ${gapSrc.toFixed(2)}px)`);
        assert.ok(gapDst >= 2.0, `${trayPx}px ${dir}: chevron clears destination badge by >= 2px (got ${gapDst.toFixed(2)}px)`);
      }
    }
  }

  // Rotation awareness: rotating the tray by 90 deg CW moves logical SE (12->18) into screen SW
  const rotSw = computeAssayChevronPlacement(spec5, 12, 18, { estCubePx: 36, baseRot: 1 });
  assert.equal(rotSw.isSwDiag, true, 'baseRot=1 maps logical SE to screen SW');
  assert.equal(rotSw.visible, false, 'screen-SW chevron is suppressed after 90-deg tray rotation');
});

test('W6-S4-03: veiled compact square camera frames full outer cedar lid, North compass bezel, 4 brass corners & clears bottom PAUSED chip', () => {
  for (const gridSize of [4, 5]) {
    const spec = computeTray3DGridSpec(gridSize);
    for (const px of [256, 220, 196]) {
      const camVeiled = new THREE.PerspectiveCamera(18, 1, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
      const fitVeiled = fitTrayCamera(camVeiled, px, px, spec, false, true);
      assert.equal(fitVeiled.veiled, true);
      assert.ok(fitVeiled.fitHalf >= TRAY_3D_METRICS.outerSpan * 0.5 + 0.07, `${gridSize}x${gridSize} ${px}px veiled fitHalf frames full outerSpan`);

      const b = projectVeiledLidBounds(camVeiled, px, px, 0, 1);
      assert.ok(b, 'veiled bounds projected');
      assert.equal(b.allInsideViewport, true, `${gridSize}x${gridSize} ${px}px entire cedar lid & hardware inside viewport (minX=${b.minX}, maxX=${b.maxX}, minY=${b.minY}, maxY=${b.maxY})`);
      assert.ok(b.northBezel.y >= 6.0, `${gridSize}x${gridSize} ${px}px North compass bezel unclipped (${b.northBezel.y} >= 6px)`);
      for (let ci = 0; ci < b.corners.length; ci++) {
        const c = b.corners[ci];
        assert.ok(c.x >= 5 && c.x <= px - 5 && c.y >= 5 && c.y <= px - 5, `${gridSize}x${gridSize} ${px}px brass corner[${ci}] unclipped (${c.x},${c.y})`);
      }
      // Bottom-anchored PAUSED chip sits at bottom: 4px (~22-24px tall -> top at px - 28px); handle must clear it comfortably
      const chipTopEst = px - 28;
      assert.ok(
        b.handleMaxY <= chipTopEst - 12,
        `${gridSize}x${gridSize} ${px}px South brass pull-handle (maxY=${b.handleMaxY}) clears PAUSED chip top (${chipTopEst}) by >=12px`,
      );

      // Active-play (veiled=false) still uses tight compact activeFitHalf (<= 2.22) so active cubes keep full size
      const camActive = new THREE.PerspectiveCamera(18, 1, CAMERA_CONFIG.near, CAMERA_CONFIG.far);
      const fitActive = fitTrayCamera(camActive, px, px, spec, true, false);
      assert.ok(fitActive.fitHalf <= 2.22, `${gridSize}x${gridSize} ${px}px active-play fitHalf stays tight (${fitActive.fitHalf})`);
    }
  }
});



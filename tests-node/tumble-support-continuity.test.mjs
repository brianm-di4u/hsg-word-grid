import test from 'node:test';
import assert from 'node:assert/strict';

import '../src/js/pieces-mesh.js';
import { THREE } from '../src/js/three-lib.js';
import {
  computeTray3DGridSpec,
  computeTargetCubeQuaternion,
  createBlenderQuartzCubeGeometry,
  createTumblePlan,
  evaluateTumbleCube,
  fitTrayCamera,
  TUMBLE_3D_DURATION_MS,
} from '../src/js/board3d.js';
import {
  create25DTumblePlan,
  evaluate25DTumbleCube,
} from '../src/js/render.js';

function extractUniqueHullVerts(geo) {
  const pos = geo.attributes.position;
  const seen = new Set();
  const verts = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    if (!seen.has(key)) {
      seen.add(key);
      verts.push([x, y, z]);
    }
  }
  return verts;
}

function measureTransformedHull(verts, pose) {
  const { x, y, z, qx, qy, qz, qw } = pose;
  // 3x3 rotation matrix rows from unit quaternion
  const xx = qx * qx, yy = qy * qy, zz = qz * qz;
  const xy = qx * qy, xz = qx * qz, yz = qy * qz;
  const wx = qw * qx, wy = qw * qy, wz = qw * qz;
  const r00 = 1 - 2 * (yy + zz), r01 = 2 * (xy - wz), r02 = 2 * (xz + wy);
  const r10 = 2 * (xy + wz), r11 = 1 - 2 * (xx + zz), r12 = 2 * (yz - wx);
  const r20 = 2 * (xz - wy), r21 = 2 * (yz + wx), r22 = 1 - 2 * (xx + yy);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < verts.length; i++) {
    const vx = verts[i][0];
    const vy = verts[i][1];
    const vz = verts[i][2];
    const wxp = x + r00 * vx + r01 * vy + r02 * vz;
    const wyp = y + r10 * vx + r11 * vy + r12 * vz;
    const wzp = z + r20 * vx + r21 * vy + r22 * vz;
    if (wxp < minX) minX = wxp;
    if (wxp > maxX) maxX = wxp;
    if (wyp < minY) minY = wyp;
    if (wyp > maxY) maxY = wyp;
    if (wzp < minZ) minZ = wzp;
    if (wzp > maxZ) maxZ = wzp;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

// Exact 3D Oriented Bounding Box (OBB) Separating Axis Theorem test (15 axes)
function obbsOverlap(poseA, halfExt, poseB, tol = 0.0015) {
  const qA = new THREE.Quaternion(poseA.qx, poseA.qy, poseA.qz, poseA.qw);
  const qB = new THREE.Quaternion(poseB.qx, poseB.qy, poseB.qz, poseB.qw);
  const mA = new THREE.Matrix4().makeRotationFromQuaternion(qA).elements;
  const mB = new THREE.Matrix4().makeRotationFromQuaternion(qB).elements;
  const axesA = [
    [mA[0], mA[1], mA[2]],
    [mA[4], mA[5], mA[6]],
    [mA[8], mA[9], mA[10]],
  ];
  const axesB = [
    [mB[0], mB[1], mB[2]],
    [mB[4], mB[5], mB[6]],
    [mB[8], mB[9], mB[10]],
  ];
  const d = [poseB.x - poseA.x, poseB.y - poseA.y, poseB.z - poseA.z];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];

  const testAxis = (axis) => {
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    if (len < 1e-6) return true;
    const u = [axis[0] / len, axis[1] / len, axis[2] / len];
    const dist = Math.abs(dot(d, u));
    const rA = halfExt[0] * Math.abs(dot(axesA[0], u))
      + halfExt[1] * Math.abs(dot(axesA[1], u))
      + halfExt[2] * Math.abs(dot(axesA[2], u));
    const rB = halfExt[0] * Math.abs(dot(axesB[0], u))
      + halfExt[1] * Math.abs(dot(axesB[1], u))
      + halfExt[2] * Math.abs(dot(axesB[2], u));
    return dist < (rA + rB - tol);
  };

  for (let i = 0; i < 3; i++) if (!testAxis(axesA[i])) return false;
  for (let j = 0; j < 3; j++) if (!testAxis(axesB[j])) return false;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (!testAxis(cross(axesA[i], axesB[j]))) return false;
    }
  }
  return true;
}

test('W3-S5-03 (quartz_s5_support_at_impact & stone_contact_floor): transformed quartz_cube vertices clear floor, dividers, rails & neighbors to <= 0.001 with exact contacts and two diminishing hops', () => {
  const deskCam = new THREE.PerspectiveCamera(30, 960 / 800, 0.1, 100);
  const randAngles = [0, 90, 180, 270];

  for (const gridSize of [4, 5]) {
    const spec = computeTray3DGridSpec(gridSize);
    fitTrayCamera(deskCam, 960, 800, spec);
    const geo = createBlenderQuartzCubeGeometry(spec.cubeSpan, spec.cubeHeight);
    const verts = extractUniqueHullVerts(geo);
    geo.dispose();
    const halfExt = [spec.cubeSpan * 0.5, spec.cubeHeight * 0.5, spec.cubeSpan * 0.5];
    const halfInner = spec.innerSpan * 0.5;
    const dividerTopY = spec.floorY + spec.dividerHeight;
    const wallTopY = spec.floorY + spec.wallHeight;

    for (const seed of [42, 101, 20261203]) {
      const plan = createTumblePlan({
        gridSize,
        seed,
        veinIndices: [1, 10],
        ruleset: 'quartz',
        camera: deskCam,
      });

      // Verify exact contact & continuity on every cube for both aligned (0) and random yaws
      for (const yawMode of ['aligned', 'random']) {
        for (let i = 0; i < plan.cubes.length; i++) {
          const item = plan.cubes[i];
          const yaw = yawMode === 'aligned' ? 0 : randAngles[i % 4];
          const cell = spec.cells[i];

          // Boundary continuity at startMs, bounce1AtMs, bounce2AtMs, settleAtMs
          for (const bt of [item.startMs, item.bounce1AtMs, item.bounce2AtMs, item.settleAtMs]) {
            const pBefore = evaluateTumbleCube(item, bt - 0.05, yaw);
            const pAt = evaluateTumbleCube(item, bt, yaw);
            const pAfter = evaluateTumbleCube(item, bt + 0.05, yaw);
            const dPos = Math.max(
              Math.hypot(pAt.x - pBefore.x, pAt.y - pBefore.y, pAt.z - pBefore.z),
              Math.hypot(pAfter.x - pAt.x, pAfter.y - pAt.y, pAfter.z - pAt.z),
            );
            assert.ok(dPos < 0.02, `${gridSize}x${gridSize} seed=${seed} cube ${i} pos continuous at t=${bt}ms (delta=${dPos.toFixed(4)})`);
            const qB = new THREE.Quaternion(pBefore.qx, pBefore.qy, pBefore.qz, pBefore.qw);
            const qA = new THREE.Quaternion(pAfter.qx, pAfter.qy, pAfter.qz, pAfter.qw);
            assert.ok(Math.abs(qB.dot(qA)) > 0.995, `${gridSize}x${gridSize} seed=${seed} cube ${i} orientation continuous at t=${bt}ms (dot=${Math.abs(qB.dot(qA)).toFixed(4)})`);

            const hullAt = measureTransformedHull(verts, pAt);
            const gap = hullAt.minY - spec.floorY;
            assert.ok(
              Math.abs(gap) <= 0.001,
              `${gridSize}x${gridSize} seed=${seed} cube ${i} yaw=${yaw} exact floor contact at t=${bt}ms (minY-floorY=${gap.toFixed(5)})`,
            );
          }

          // Dense sweep across entire duration: never penetrates floor, rails, or dividers, and exhibits two diminishing hops
          let maxFlightClear = 0;
          let maxBounce1Clear = 0;
          let maxBounce2Clear = 0;
          for (let t = 0; t <= TUMBLE_3D_DURATION_MS; t += 5) {
            const pose = evaluateTumbleCube(item, t, yaw);
            const hull = measureTransformedHull(verts, pose);
            const clear = hull.minY - spec.floorY;
            assert.ok(
              clear >= -0.001,
              `${gridSize}x${gridSize} seed=${seed} cube ${i} yaw=${yaw} t=${t}ms penetrates floor (minY-floorY=${clear.toFixed(5)})`,
            );
            if (hull.minY < wallTopY - 0.002) {
              assert.ok(
                hull.minX >= -halfInner - 0.001 && hull.maxX <= halfInner + 0.001
                  && hull.minZ >= -halfInner - 0.001 && hull.maxZ <= halfInner + 0.001,
                `${gridSize}x${gridSize} seed=${seed} cube ${i} t=${t}ms clips outer cedar rail`,
              );
            }
            if (hull.minY < dividerTopY - 0.002) {
              const pHalf = spec.cellSpan * 0.5 + 0.0015;
              assert.ok(
                hull.minX >= cell.x - pHalf && hull.maxX <= cell.x + pHalf
                  && hull.minZ >= cell.z - pHalf && hull.maxZ <= cell.z + pHalf,
                `${gridSize}x${gridSize} seed=${seed} cube ${i} t=${t}ms clips pocket dividers (minY=${hull.minY.toFixed(3)})`,
              );
            }
            if (t > item.startMs && t < item.bounce1AtMs) maxFlightClear = Math.max(maxFlightClear, clear);
            else if (t > item.bounce1AtMs && t < item.bounce2AtMs) maxBounce1Clear = Math.max(maxBounce1Clear, clear);
            else if (t > item.bounce2AtMs && t < item.settleAtMs) maxBounce2Clear = Math.max(maxBounce2Clear, clear);
          }
          assert.ok(
            maxFlightClear > maxBounce1Clear && maxBounce1Clear > maxBounce2Clear && maxBounce2Clear > 0.02,
            `${gridSize}x${gridSize} seed=${seed} cube ${i} diminishing hops: flight=${maxFlightClear.toFixed(3)} > b1=${maxBounce1Clear.toFixed(3)} > b2=${maxBounce2Clear.toFixed(3)} > 0.02`,
          );

          // Rest pose exact center & orientation
          const rest = evaluateTumbleCube(item, TUMBLE_3D_DURATION_MS, yaw);
          assert.equal(rest.settled, true);
          assert.equal(rest.x, item.targetX);
          assert.equal(rest.z, item.targetZ);
          const qExp = computeTargetCubeQuaternion(yaw);
          const qEnd = new THREE.Quaternion(rest.qx, rest.qy, rest.qz, rest.qw);
          assert.ok(Math.abs(qExp.dot(qEnd)) > 0.999999, 'rest quaternion matches target yaw');
        }
      }

      // Pairwise OBB SAT non-interpenetration check across whole tumble
      for (let t = 0; t <= TUMBLE_3D_DURATION_MS; t += 10) {
        const poses = plan.cubes.map((c, idx) => evaluateTumbleCube(c, t, randAngles[idx % 4]));
        for (let i = 0; i < poses.length; i++) {
          for (let j = i + 1; j < poses.length; j++) {
            assert.equal(
              obbsOverlap(poses[i], halfExt, poses[j]),
              false,
              `${gridSize}x${gridSize} seed=${seed} t=${t}ms cubes (${i},${j}) OBBs overlap`,
            );
          }
        }
      }
    }
  }
});

test('W3-S5-03 (quartz_s5_launch_continuity & stone_canvas_handoff): 2.5D fallback launch, edge-on sibling swaps, rigid bounds & two diminishing hops are C0 continuous', () => {
  const synthFaces = ['A', 'B', 'C', 'D', 'E', 'F'];
  for (const gridSize of [4, 5]) {
    const plan = create25DTumblePlan({ gridSize, seed: 42, veinIndices: [1, 10] });
    for (let i = 0; i < plan.cubes.length; i++) {
      const cube = plan.cubes[i];
      const opts = { cubeSize: 58, finalFace: 'A', cubeFaces: synthFaces, targetAngleDeg: (i % 4) * 90 };

      // 1. Strict C0 continuity across launch delayMs, landMs (bounce1 start), bounce2 start, and settleMs
      const boundaries = [
        { name: 'launch(delayMs)', t: cube.delayMs },
        { name: 'bounce1(landMs)', t: cube.landMs },
        { name: 'bounce2', t: cube.landMs + cube.bounce1Ms },
        { name: 'settle', t: cube.settleMs },
      ];
      for (const b of boundaries) {
        const before = evaluate25DTumbleCube(plan, i, b.t - 0.05, opts);
        const after = evaluate25DTumbleCube(plan, i, b.t + 0.05, opts);
        assert.ok(Math.abs(after.offsetX - before.offsetX) < 0.2, `${gridSize}x${gridSize} c${i} ${b.name} offsetX continuous (${before.offsetX.toFixed(2)} -> ${after.offsetX.toFixed(2)})`);
        assert.ok(Math.abs(after.offsetY - before.offsetY) < 0.2, `${gridSize}x${gridSize} c${i} ${b.name} offsetY continuous (${before.offsetY.toFixed(2)} -> ${after.offsetY.toFixed(2)})`);
        assert.ok(Math.abs(after.zLift - before.zLift) < 0.5, `${gridSize}x${gridSize} c${i} ${b.name} zLift continuous (${before.zLift.toFixed(2)} -> ${after.zLift.toFixed(2)})`);
        assert.ok(Math.abs(after.angleDeg - before.angleDeg) < 0.5, `${gridSize}x${gridSize} c${i} ${b.name} angleDeg continuous (${before.angleDeg.toFixed(2)} -> ${after.angleDeg.toFixed(2)})`);
        assert.ok(Math.abs(after.scaleX - before.scaleX) < 0.03, `${gridSize}x${gridSize} c${i} ${b.name} scaleX continuous (${before.scaleX.toFixed(3)} -> ${after.scaleX.toFixed(3)})`);
        assert.ok(Math.abs(after.scaleY - before.scaleY) < 0.03, `${gridSize}x${gridSize} c${i} ${b.name} scaleY continuous (${before.scaleY.toFixed(3)} -> ${after.scaleY.toFixed(3)})`);
        assert.ok(Math.abs(after.shadowShift - before.shadowShift) < 0.2, `${gridSize}x${gridSize} c${i} ${b.name} shadowShift continuous`);
        assert.ok(Math.abs(after.shadowAlpha - before.shadowAlpha) < 0.03, `${gridSize}x${gridSize} c${i} ${b.name} shadowAlpha continuous`);
        assert.equal(after.face, before.face, `${gridSize}x${gridSize} c${i} ${b.name} outgoing face agrees across boundary (${before.face} vs ${after.face})`);
      }

      // 2. Dense sweep: rigid body (no >1.0 rubber stretch), bevel response <= 3%, face changes ONLY near edge-on passage
      let prev = evaluate25DTumbleCube(plan, i, 0, opts);
      let flightPeak = 0, b1Peak = 0, b2Peak = 0;
      let faceSwaps = 0;
      for (let t = 1; t <= cube.settleMs + 2; t += 1) {
        const cur = evaluate25DTumbleCube(plan, i, t, opts);
        assert.ok(cur.scaleX <= 1.0001 && cur.scaleY <= 1.0001, `${gridSize}x${gridSize} c${i} t=${t}ms no rubber stretch (sx=${cur.scaleX.toFixed(3)}, sy=${cur.scaleY.toFixed(3)})`);
        if (cur.bevelScaleX !== undefined) {
          assert.ok(cur.bevelScaleX <= 1.0301 && cur.bevelScaleY >= 0.9699, `${gridSize}x${gridSize} c${i} t=${t}ms bevel response <= 3%`);
        }
        if (cur.face !== prev.face) {
          faceSwaps++;
          const edgeScale = Math.min(prev.scaleX, prev.scaleY, cur.scaleX, cur.scaleY);
          assert.ok(edgeScale <= 0.12, `${gridSize}x${gridSize} c${i} t=${t}ms face swap ${prev.face}->${cur.face} must occur edge-on (minScale=${edgeScale.toFixed(3)})`);
        }
        if (t > cube.delayMs && t < cube.landMs) flightPeak = Math.max(flightPeak, cur.zLift);
        else if (t > cube.landMs && t < cube.landMs + cube.bounce1Ms) b1Peak = Math.max(b1Peak, cur.zLift);
        else if (t > cube.landMs + cube.bounce1Ms && t < cube.settleMs) b2Peak = Math.max(b2Peak, cur.zLift);
        prev = cur;
      }
      assert.ok(faceSwaps >= 1, `${gridSize}x${gridSize} c${i} swaps through sibling faces during flight`);
      assert.ok(flightPeak > b1Peak && b1Peak > b2Peak && b2Peak > 1, `${gridSize}x${gridSize} c${i} diminishing hops (${flightPeak.toFixed(1)} > ${b1Peak.toFixed(1)} > ${b2Peak.toFixed(1)})`);
    }
  }
});

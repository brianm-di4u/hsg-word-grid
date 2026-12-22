// W3-S1-01 (aligned-stone-turn-clearance): Verify 3D stone bodies & vein collars stay rigid
// in their tray pockets across 1-deg turn sweeps (0..360 deg) on 4x4 & 5x5 in Aligned & Random,
// prove the legacy inverse-body-turn negative control overlaps (~0.1639 on 4x4, ~0.1289 on 5x5),
// and verify separated masked ink/badge counter-rotation and <= 2.0 MiB atlas VRAM.

import test from 'node:test';
import assert from 'node:assert/strict';

import '../src/js/pieces-mesh.js';
import * as board3d from '../src/js/board3d.js';
import { RENDER_BUDGETS } from '../src/js/config.js';
import { rotationScale } from '../src/js/materials.js';

test('W3-S1-01: rigid 3D stone bodies & collars keep positive clearance across 1-deg sweeps (0..360) on 4x4 & 5x5 while legacy inverse turn overlaps', () => {
  assert.equal(typeof board3d.computeCubeRigidBodyYawRad, 'function', 'board3d exports computeCubeRigidBodyYawRad');
  assert.equal(typeof board3d.computeCubeInkAndBadgeAngles, 'function', 'board3d exports computeCubeInkAndBadgeAngles');
  assert.equal(typeof board3d.evaluateRigid3DTurnClearance, 'function', 'board3d exports evaluateRigid3DTurnClearance');

  // Negative control: legacy Aligned inverse body turn at 45 deg MUST reproduce centerline overlap
  const neg4 = board3d.evaluateRigid3DTurnClearance(4, 45, { orientationMode: 'aligned', legacyInverseBodyTurn: true });
  const neg5 = board3d.evaluateRigid3DTurnClearance(5, 45, { orientationMode: 'aligned', legacyInverseBodyTurn: true });
  assert.ok(neg4.overlapPairs > 0 && neg4.maxOverlap > 0.14 && neg4.maxOverlap < 0.20,
    `legacy 4x4 Aligned 45-deg inverse body turn overlaps (~0.16386, got ${neg4.maxOverlap?.toFixed(5)})`);
  assert.ok(neg5.overlapPairs > 0 && neg5.maxOverlap > 0.10 && neg5.maxOverlap < 0.16,
    `legacy 5x5 Aligned 45-deg inverse body turn overlaps (~0.12887, got ${neg5.maxOverlap?.toFixed(5)})`);

  // Fixed rigid stone sweep: 1-degree increments 0..360 in both directions (including 30 & 45 deg)
  for (const gridSize of [4, 5]) {
    for (const orientationMode of ['aligned', 'random']) {
      let worstClearance = Infinity;
      for (let deg = 0; deg <= 360; deg += 1) {
        const res = board3d.evaluateRigid3DTurnClearance(gridSize, deg, {
          orientationMode,
          legacyInverseBodyTurn: false,
          includeVeinCollar: true,
        });
        assert.equal(res.overlapPairs, 0, `${gridSize}x${gridSize} ${orientationMode} at ${deg} deg has 0 intersecting stone pairs`);
        assert.equal(res.maxOverlap, 0, `${gridSize}x${gridSize} ${orientationMode} at ${deg} deg has 0.0 overlap`);
        assert.ok(res.minClearance > 0.05, `${gridSize}x${gridSize} ${orientationMode} at ${deg} deg preserves positive separation (${res.minClearance?.toFixed(4)})`);
        if (res.minClearance < worstClearance) worstClearance = res.minClearance;
      }
      assert.ok(worstClearance > 0.05, `${gridSize}x${gridSize} ${orientationMode} worst clearance ${worstClearance.toFixed(4)} > 0.05`);
    }
  }
});

test('W3-S1-01: separated ink & badge angles keep Aligned upright, Random stone-locked, and badges upright within <= 2.0 MiB atlas budget', () => {
  assert.equal(typeof board3d.computeCubeRigidBodyYawRad, 'function');
  assert.equal(typeof board3d.computeCubeInkAndBadgeAngles, 'function');

  for (const deg of [-90, -45, -30, 0, 30, 45, 90, 135, 180, 270]) {
    const rad = (deg * Math.PI) / 180;
    // Aligned: body strictly rigid at 0; ink & badge counter-rotate by +trayAngleRad
    const bodyAl = board3d.computeCubeRigidBodyYawRad('aligned', 90);
    assert.equal(bodyAl, 0, `Aligned bodyYawRad === 0 at ${deg} deg`);
    const angAl = board3d.computeCubeInkAndBadgeAngles('aligned', rad, 90);
    assert.ok(Math.abs(angAl.inkUvCwRad - rad) < 1e-6, `Aligned ink counter-rotates by +trayAngleRad at ${deg} deg`);
    assert.ok(Math.abs(angAl.badgeUvCwRad - rad) < 1e-6, `Aligned badge counter-rotates by +trayAngleRad at ${deg} deg`);
    assert.ok(Math.abs(angAl.badgeMidScale - rotationScale(rad)) < 1e-6, `Aligned badgeMidScale matches rotationScale at ${deg} deg`);

    // Random: body sits at rigid seeded 90-deg multiple; ink stays locked to stone (0 relative); badge counter-rotates upright
    for (const seedDeg of [0, 90, 180, 270]) {
      const bodyRnd = board3d.computeCubeRigidBodyYawRad('random', seedDeg);
      assert.ok(Math.abs(bodyRnd - (-(seedDeg * Math.PI) / 180)) < 1e-6, `Random bodyYawRad rigid at -${seedDeg} deg`);
      const angRnd = board3d.computeCubeInkAndBadgeAngles('random', rad, seedDeg);
      assert.equal(angRnd.inkUvCwRad, 0, `Random ink stays locked to rigid stone face at ${deg}/${seedDeg} deg`);
      const expectedBadge = rad - bodyRnd;
      assert.ok(Math.abs(angRnd.badgeUvCwRad - expectedBadge) < 1e-6, `Random badge stays upright at ${deg}/${seedDeg} deg`);
    }
  }

  // Atlas VRAM budget check across all grid/DPR/mode combinations (including split crown + ink + badge + side atlases)
  for (const gridSize of [4, 5]) {
    for (const estCubePx of [37, 44.8, 56, 72, 96]) {
      for (const dpr of [1, 1.5, 2]) {
        for (const isAssay of [false, true]) {
          const spec = board3d.computeTopAtlasSpec(gridSize, estCubePx, dpr, isAssay);
          assert.ok(spec.totalAtlasBytes <= RENDER_BUDGETS.maxAtlasVramBytes,
            `atlas ${gridSize}x${gridSize} cube=${estCubePx} dpr=${dpr} assay=${isAssay}: ${spec.totalAtlasBytes} <= ${RENDER_BUDGETS.maxAtlasVramBytes}`);
          assert.ok(spec.crownBaseCellPx >= 40 && spec.badgeCellPx >= 56,
            `split crown (${spec.crownBaseCellPx}) and badge (${spec.badgeCellPx}) slots are allocated`);
        }
      }
    }
  }
});

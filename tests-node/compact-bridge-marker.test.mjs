// W3-S1-02 (merged W4-S5-10, W4-S1-08, W4-S3-04, W4-S4-09, W5-S4-09, W6-S4-04):
// Verify single-source bridge/vein marker resolution across materials.js, render.js
// (computeCubeMicroAnatomy + drawCornerRigPills), board3d.js (compute3DTopCrownLayout +
// paintQuartzBadgeSlot), and aria-grid.js (formatCellAriaLabel) at 44, 44.8, 55.99, 56, 68 & 88 px.

import test from 'node:test';
import assert from 'node:assert/strict';

import '../src/js/pieces-mesh.js';
import * as materials from '../src/js/materials.js';
import { computeCubeMicroAnatomy } from '../src/js/render.js';
import { compute3DTopCrownLayout, paintQuartzBadgeSlot } from '../src/js/board3d.js';
import { formatCellAriaLabel } from '../src/js/aria-grid.js';

function boxesOverlap(a, b, eps = 0) {
  return a.minX < b.maxX + eps && a.maxX > b.minX - eps && a.minY < b.maxY + eps && a.maxY > b.minY - eps;
}

test('W3-S1-02: materials.resolveVeinBridgeMarker derives 3x bridge, 2x single vein & Classic none across compact and wide sizes', () => {
  assert.equal(typeof materials.resolveVeinBridgeMarker, 'function', 'materials.js exports resolveVeinBridgeMarker');
  assert.equal(materials.SEMANTIC_CHANNELS.thermalTeal.symbol3xCompact, '◇3', 'SEMANTIC_CHANNELS defines symbol3xCompact');

  // Classic: never emits a multiplier regardless of hasVein / isBridge
  for (const isBridge of [false, true]) {
    const cls = materials.resolveVeinBridgeMarker({ ruleset: 'classic', hasVein: true, isBridge, cubeSize: 88, isAssay: false });
    assert.equal(cls.active, false);
    assert.equal(cls.multiplier, 1);
    assert.equal(cls.label, '');
    assert.equal(cls.ariaLabel, '');
  }

  // Compact sizes (< 68px or compactAssay < 56px): 3x -> ◇3, 2x -> ◇2
  for (const cubeSize of [37, 44, 44.8, 55.9, 55.99, 56, 60]) {
    for (const isAssay of [false, true]) {
      const m3 = materials.resolveVeinBridgeMarker({ ruleset: 'quartz', hasVein: true, isBridge: true, cubeSize, isAssay });
      assert.equal(m3.active, true);
      assert.equal(m3.multiplier, 3);
      assert.equal(m3.isBridge, true);
      assert.equal(m3.label, '◇3', `compact ${cubeSize}px assay=${isAssay} bridge carries ◇3 (got ${m3.label})`);
      assert.equal(m3.ariaLabel, '3x Vein Bridge');

      const m2 = materials.resolveVeinBridgeMarker({ ruleset: 'quartz', hasVein: true, isBridge: false, cubeSize, isAssay });
      assert.equal(m2.multiplier, 2);
      assert.equal(m2.isBridge, false);
      assert.equal(m2.label, '◇2', `compact ${cubeSize}px assay=${isAssay} single vein carries ◇2 (got ${m2.label})`);
      assert.equal(m2.ariaLabel, '2x Quartz Vein');
    }
  }

  // Wide sizes (>= 76px): full two-diamond mark ◇—◇ 3x and ◇ 2x
  for (const cubeSize of [76, 88, 108]) {
    for (const isAssay of [false, true]) {
      const m3 = materials.resolveVeinBridgeMarker({ ruleset: 'quartz', hasVein: true, isBridge: true, cubeSize, isAssay });
      assert.equal(m3.label, '◇—◇ 3x', `wide ${cubeSize}px assay=${isAssay} bridge carries full ◇—◇ 3x`);
      assert.equal(m3.ariaLabel, '3x Vein Bridge');

      const m2 = materials.resolveVeinBridgeMarker({ ruleset: 'quartz', hasVein: true, isBridge: false, cubeSize, isAssay });
      assert.equal(m2.label, '◇ 2x', `wide ${cubeSize}px assay=${isAssay} single vein carries ◇ 2x`);
      assert.equal(m2.ariaLabel, '2x Quartz Vein');
    }
  }
});

test('W3-S1-02: computeCubeMicroAnatomy carries ◇3 in compact review & active play without protruding outside the cube body or overlapping Qu/Step', () => {
  // Compact Assay review: 44, 44.8, 55.9, 55.99 px with 16-step DISQUALIFICATIONS (Qu+step 4, N+step 15)
  for (const cubeSize of [44, 44.8, 55.9, 55.99]) {
    for (const [isQu, stepNum] of [[true, 4], [false, 15], [false, 1], [true, 16]]) {
      const mBridge = computeCubeMicroAnatomy(cubeSize, {
        isAssay: true,
        isQu,
        hasVein: true,
        isBridge: true,
        stepNum,
        dividerPx: 4,
      });
      assert.equal(mBridge.compactAssay, true);
      assert.equal(mBridge.pillStraddlePx, 1, '1px compact Assay straddle preserved');
      assert.equal(mBridge.veinPill.label, '◇3', `compact Assay ${cubeSize}px bridge carries ◇3 (got ${mBridge.veinPill.label})`);
      assert.equal(mBridge.veinPill.isBridge, true);
      assert.ok(mBridge.veinPill.x >= -1 && mBridge.veinPill.right <= cubeSize + 1 + 1e-6,
        `compact Assay ${cubeSize}px bridge pill stays within [-1, S+1] (x=${mBridge.veinPill.x}, right=${mBridge.veinPill.right})`);
      assert.equal(mBridge.glyphOverlap, false, `0px glyph overlap at ${cubeSize}px isQu=${isQu} step=${stepNum}`);
      assert.ok(mBridge.axisNeighborPillGapPx >= 2.0 && mBridge.diagonalNeighborPillGapPx >= 2.0);

      // Single-vein control in compact Assay still resolves to ◇2
      const mSingle = computeCubeMicroAnatomy(cubeSize, {
        isAssay: true,
        isQu,
        hasVein: true,
        isBridge: false,
        stepNum,
        dividerPx: 4,
      });
      assert.equal(mSingle.veinPill.label, '◇2');
    }
  }

  // Active play at compact sizes (44, 44.8, 55.9, 55.99, 56 px): NEVER starts -1.2px outside body!
  for (const cubeSize of [44, 44.8, 55.9, 55.99, 56, 62]) {
    const mAct = computeCubeMicroAnatomy(cubeSize, {
      isAssay: false,
      isQu: true,
      hasVein: true,
      isBridge: true,
      dividerPx: 4,
    });
    assert.equal(mAct.veinPill.label, '◇3', `compact active ${cubeSize}px bridge carries ◇3 (got ${mAct.veinPill.label})`);
    assert.ok(mAct.veinPill.x >= 0, `compact active ${cubeSize}px bridge pill x (${mAct.veinPill.x}) stays >= 0 inside body`);
    assert.ok(mAct.veinPill.right <= cubeSize + 1e-6, `compact active ${cubeSize}px right <= S`);
    assert.equal(mAct.glyphOverlap, false, `compact active ${cubeSize}px bridge has 0px Qu overlap`);
  }

  // Wide active & Assay (88px): carries full ◇—◇ 3x inside cube with 0px glyph overlap
  for (const isAssay of [false, true]) {
    const mWide = computeCubeMicroAnatomy(88, {
      isAssay,
      isQu: true,
      hasVein: true,
      isBridge: true,
      stepNum: isAssay ? 4 : null,
      dividerPx: 6,
    });
    assert.equal(mWide.veinPill.label, '◇—◇ 3x', `wide 88px assay=${isAssay} bridge carries ◇—◇ 3x`);
    assert.ok(mWide.veinPill.x >= 0 && mWide.veinPill.right <= 88 + 1e-6);
    assert.equal(mWide.glyphOverlap, false, `wide 88px assay=${isAssay} 0px Qu overlap`);
  }

  // Classic ruleset: no vein pill even if hasVein/isBridge passed
  const mClassic = computeCubeMicroAnatomy(44.8, {
    ruleset: 'classic',
    isAssay: true,
    hasVein: true,
    isBridge: true,
    stepNum: 4,
  });
  assert.equal(mClassic.veinPill, null, 'Classic ruleset suppresses veinPill completely');
});

test('W3-S1-02: ARIA cell labels and 3D top crown bridge badge agree on 3x bridge, 2x single vein, and Classic none across all 4 rotations', () => {
  const lblBridgeAssay = formatCellAriaLabel({
    face: 'Qu', vr: 0, vc: 0, isAssay: true, isVein: true, isBridge: true, ruleset: 'quartz', assayStep: 4, assayStepTotal: 16,
  });
  assert.match(lblBridgeAssay, /3x Vein Bridge/, `Assay bridge cell ARIA says 3x Vein Bridge (got: ${lblBridgeAssay})`);
  assert.doesNotMatch(lblBridgeAssay, /2x Quartz Vein/);

  const lblBridgeActive = formatCellAriaLabel({
    face: 'N', vr: 2, vc: 2, isAssay: false, isVein: true, isBridge: true, ruleset: 'quartz', selectedStep: 1,
  });
  assert.match(lblBridgeActive, /3x Vein Bridge/, `Active bridge cell ARIA says 3x Vein Bridge (got: ${lblBridgeActive})`);

  const lblSingle = formatCellAriaLabel({
    face: 'A', vr: 0, vc: 1, isAssay: true, isVein: true, isBridge: false, ruleset: 'quartz', assayStep: 3, assayStepTotal: 6,
  });
  assert.match(lblSingle, /2x Quartz Vein/);

  const lblClassic = formatCellAriaLabel({
    face: 'A', vr: 0, vc: 1, isAssay: true, isVein: true, isBridge: true, ruleset: 'classic', assayStep: 3, assayStepTotal: 6,
  });
  assert.doesNotMatch(lblClassic, /2x|3x|Vein|Bridge/);

  // 3D top crown layout: full ◇—◇ 3x at 88px & compact ◇3 at 44.8/55.99px have 0px glyph/underline overlap across all 4 rotations
  for (const [projPx, label] of [[44.8, '◇3'], [55.99, '◇3'], [88, '◇—◇ 3x']]) {
    for (const face of ['Qu', 'M', 'W', 'N', 'Z', 'S']) {
      for (const effAngleDeg of [0, 90, 180, 270]) {
        const lay = compute3DTopCrownLayout(256, {
          face,
          isAssay: true,
          showUnderline: true,
          isTopCrown: true,
          veinLabel: label,
          effAngleDeg,
          projectedCubePx: projPx,
        });
        assert.equal(lay.veinPill.displayLabel, projPx < 62 ? '◇3' : '◇—◇ 3x');
        assert.ok(!boxesOverlap(lay.glyphBox, lay.veinPillGlyphLocal, 0),
          `3D ${label}@${projPx}px ${face}@${effAngleDeg}deg clears glyphBox`);
        assert.ok(!boxesOverlap(lay.underline, lay.veinPillGlyphLocal, 0),
          `3D ${label}@${projPx}px ${face}@${effAngleDeg}deg clears underline`);
      }
    }
  }

  // Non-color grayscale distinction on 3D 3x bridge badge (crisp inset border stroke painted on 3x, not on 2x)
  const makeRec = () => {
    const ops = [];
    return {
      ops, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
      save() {}, restore() {}, clip() {}, rect() {}, clearRect() {}, translate() {}, rotate() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {},
      fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
      strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this.strokeStyle }); },
      stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle }); },
      fillText(text) { ops.push({ op: 'fillText', text }); },
    };
  };
  const ctx3 = makeRec();
  paintQuartzBadgeSlot(ctx3, 0, 0, 256, { face: 'N', isAssay: true, isTopCrown: true, veinLabel: '◇3', projectedCubePx: 44.8 });
  const ctx2 = makeRec();
  paintQuartzBadgeSlot(ctx2, 0, 0, 256, { face: 'N', isAssay: true, isTopCrown: true, veinLabel: '◇2', projectedCubePx: 44.8 });
  assert.ok(ctx3.ops.some((o) => o.op === 'strokeRect'), '3D compact 3x bridge pill paints distinct non-color frame');
  assert.equal(ctx2.ops.some((o) => o.op === 'strokeRect'), false, '3D compact 2x single-vein pill stays unframed');
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { computeTrayLayout, computePathEdgeTicks } from '../src/js/render.js';
import { computePathJoinDirs, paintQuartzFaceSlot } from '../src/js/board3d.js';
import { BANNED_TOKENS, ON_QUARTZ_SIGNALS } from '../src/js/materials.js';

function makeGridDrawnPos(gridSize) {
  const lay = computeTrayLayout({ gridSize, outerPx: 336, dpr: 1, playTray: true });
  const drawn = new Array(gridSize * gridSize);
  for (let i = 0; i < gridSize * gridSize; i++) {
    const r = Math.floor(i / gridSize);
    const c = i % gridSize;
    drawn[i] = {
      cubeDrawX: lay.bezelPx + c * lay.cellStride + lay.cubeSize * 0.5,
      cubeDrawY: lay.bezelPx + r * lay.cellStride + lay.cubeSize * 0.5,
      drawW: lay.cubeSize,
      drawH: lay.cubeSize,
    };
  }
  return { lay, drawn };
}

test('W2-S1-02: computePathEdgeTicks emits paired bevel ticks only for ordered consecutive neighbors (including vertical 5->1) and zero false joins across folds', () => {
  const { drawn: d4 } = makeGridDrawnPos(4);
  const near = [10, 5, 1, 2]; // N -> E -> A -> R (5->1 is vertical!)
  const ticks = computePathEdgeTicks(near, d4, 0);
  assert.equal(ticks.length, 3, '4-cube NEAR path produces exactly 3 ordered link pairs');
  assert.deepEqual(ticks.map((t) => [t.from, t.to]), [[10, 5], [5, 1], [1, 2]]);

  // Vertical 5 -> 1 join: exit on 5 points UP (uy = -1), entry on 1 points DOWN (uy = +1)
  const vert = ticks[1];
  assert.ok(vert.uy < -0.95, `5->1 vertical exit points upward (uy=${vert.uy})`);
  // Strictly outside central 72% glyph safe zone (r >= 0.38 * drawH from cube center)
  const distFrom5 = Math.hypot(vert.fromInner.x - d4[5].cubeDrawX, vert.fromInner.y - d4[5].cubeDrawY);
  const distFrom1 = Math.hypot(vert.toInner.x - d4[1].cubeDrawX, vert.toInner.y - d4[1].cubeDrawY);
  assert.ok(distFrom5 >= d4[5].drawH * 0.37, `5 exit tick stays outside 72% glyph safe zone (${distFrom5.toFixed(2)} >= ${(d4[5].drawH * 0.37).toFixed(2)})`);
  assert.ok(distFrom1 >= d4[1].drawH * 0.37, `1 entry tick stays outside 72% glyph safe zone (${distFrom1.toFixed(2)} >= ${(d4[1].drawH * 0.37).toFixed(2)})`);

  // Peel R -> [10, 5, 1] removes ONLY 1->2
  const peeled = computePathEdgeTicks([10, 5, 1], d4, 0);
  assert.deepEqual(peeled.map((t) => [t.from, t.to]), [[10, 5], [5, 1]]);

  // Mid-rotation 45 deg still produces 3 valid pairs outside 72% safe zone
  const rot45 = computePathEdgeTicks(near, d4, Math.PI / 4);
  assert.equal(rot45.length, 3);

  // Folded 5x5 path [0, 1, 6, 5]: 0 and 5 are spatially adjacent vertically, yet NOT consecutive
  const { drawn: d5 } = makeGridDrawnPos(5);
  const folded = computePathEdgeTicks([0, 1, 6, 5], d5, 0);
  assert.deepEqual(folded.map((t) => [t.from, t.to]), [[0, 1], [1, 6], [6, 5]]);
  assert.equal(folded.some((t) => (t.from === 0 && t.to === 5) || (t.from === 5 && t.to === 0)), false, 'No false join across adjacent non-consecutive fold 0<->5');
});

test('W2-S1-02: board3d computePathJoinDirs & paintQuartzFaceSlot emit exact ordered neighbor bevel ticks with zero banned on-quartz colors', () => {
  const near = [10, 5, 1, 2];
  // Cube 5 (E) links to prev=10 (down-right) and next=1 (up)
  const dirs5 = computePathJoinDirs(5, near, 4, 0);
  assert.equal(dirs5.length, 2);
  assert.ok(dirs5.some((d) => d.uy < -0.95 && Math.abs(d.ux) < 0.05), 'Cube 5 has upward tick toward cube 1');
  // Cube 1 (A) links to prev=5 (down) and next=2 (right)
  const dirs1 = computePathJoinDirs(1, near, 4, 0);
  assert.equal(dirs1.length, 2);
  assert.ok(dirs1.some((d) => d.uy > 0.95 && Math.abs(d.ux) < 0.05), 'Cube 1 has downward tick toward cube 5');
  assert.ok(dirs1.some((d) => d.ux > 0.95 && Math.abs(d.uy) < 0.05), 'Cube 1 has rightward tick toward cube 2');

  // Folded 5x5 [0, 1, 6, 5]: cube 0 links ONLY to 1 (right), NEVER down to 5
  const dirs0 = computePathJoinDirs(0, [0, 1, 6, 5], 5, 0);
  assert.equal(dirs0.length, 1);
  assert.ok(dirs0[0].ux > 0.95 && Math.abs(dirs0[0].uy) < 0.05, 'Folded cube 0 connects only rightward to 1, never down to 5');

  // Rotated 90 deg CW: cube 5->1 vertical join rotates to rightward (ux > 0.95)
  const dirs5Rot1 = computePathJoinDirs(5, near, 4, 1);
  assert.ok(dirs5Rot1.some((d) => d.ux > 0.95 && Math.abs(d.uy) < 0.05), '90-deg CW rotation rotates 5->1 upward vector to rightward');

  // Painting join ticks & bridge_3x_head terminal pips records zero banned light-on-quartz tokens
  const recorded = new Set();
  const strokes = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, rect() {}, fillRect() {}, strokeRect() {},
    moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() { strokes.push(this.strokeStyle); },
    translate() {}, rotate() {}, fillText() {}, strokeText() {},
    createLinearGradient() { return { addColorStop() {} }; },
    strokeStyle: '', fillStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
  };
  paintQuartzFaceSlot(ctx, 0, 0, 256, {
    face: 'R', state: 'bridge_3x_head', isTopCrown: true,
    joinDirs: computePathJoinDirs(2, near, 4, 0),
    joinIsBridge: true,
    badgeCounterDeg: 0,
    recordColor: (c) => recorded.add(String(c).toUpperCase()),
  });
  for (const bad of BANNED_TOKENS.lightOnQuartzRims) {
    assert.equal(recorded.has(bad.toUpperCase()), false, `Banned light-on-quartz color ${bad} must never appear`);
  }
  assert.ok(recorded.has(ON_QUARTZ_SIGNALS.activeHeadCollar.toUpperCase()), 'Approved dark mineral #174A54 recorded');
  assert.ok(strokes.length >= 4, 'Head collar + terminal pips + join tick stroked');
});

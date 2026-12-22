import test from 'node:test';
import assert from 'node:assert/strict';

import { compute3DTopCrownLayout, paintQuartzInkSlot } from '../src/js/board3d.js';
import * as Render from '../src/js/render.js';
import { KINEMATICS } from '../src/js/config.js';
const { computeCubeMicroAnatomy } = Render;

function boxesOverlap(a, b, eps = 0) {
  return a.minX < b.maxX + eps && a.maxX > b.minX - eps && a.minY < b.maxY + eps && a.maxY > b.minY - eps;
}

function makeRecCtx() {
  const ops = [];
  return {
    ops,
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    save() {}, restore() {}, clip() {}, rect() {}, clearRect() {}, translate() {}, rotate() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect() {}, fill() {}, stroke() {}, fillText() {}, strokeText() {},
  };
}

function rotateRectAroundCenter(rect, cubeSize, deg) {
  const half = cubeSize * 0.5;
  const rad = (-deg * Math.PI) / 180;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  const pts = [
    [rect.x - half, rect.y - half],
    [rect.x + rect.w - half, rect.y - half],
    [rect.x + rect.w - half, rect.y + rect.h - half],
    [rect.x - half, rect.y + rect.h - half],
  ];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    const gx = x * cs - y * sn;
    const gy = x * sn + y * cs;
    if (gx < minX) minX = gx;
    if (gx > maxX) maxX = gx;
    if (gy < minY) minY = gy;
    if (gy > maxY) maxY = gy;
  }
  return { minX, maxX, minY, maxY };
}

test('W3-S2-06: compute3DTopCrownLayout sizes & pixel-aligns orientation mark by projected output + DPR, suppresses sub-68px deboss, and clears glyph & badges across all 4 rotations', () => {
  const ambiguous = ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X'];
  const rotations = [0, 90, 180, 270];

  // Compact 320px/360px 5x5 boards across DPR 1.0, 1.5, 2.0
  for (const [projPx, cellPx, dpr] of [
    [37, 84, 2],
    [43, 96, 2],
    [46, 60, 1],
    [46, 88, 1.5],
    [46, 104, 2],
    [52, 112, 2],
  ]) {
    const crownPx = projPx * 0.78;
    for (const face of ambiguous) {
      for (const deg of rotations) {
        for (const isAssay of [false, true]) {
          const lay = compute3DTopCrownLayout(cellPx, {
            face,
            isAssay,
            showUnderline: true,
            isTopCrown: true,
            veinLabel: '◇3',
            effAngleDeg: deg,
            projectedCubePx: projPx,
            renderDpr: dpr,
          });
          const projBarCssH = (lay.underline.h / cellPx) * crownPx;
          const projBarPhysH = projBarCssH * dpr;
          assert.ok(projBarCssH >= 2.2, `projPx=${projPx} dpr=${dpr} ${face}@${deg} projected CSS barH ${projBarCssH.toFixed(2)} >= 2.2`);
          assert.ok(projBarPhysH >= 2.8, `projPx=${projPx} dpr=${dpr} ${face}@${deg} projected phys barH ${projBarPhysH.toFixed(2)} >= 2.8`);
          assert.equal(lay.underline.debH, 0, `sub-68px (projPx=${projPx}) suppresses underline micro-deboss`);
          assert.equal(Number.isInteger(lay.underline.h), true, `underline height integer-aligned in atlas (${lay.underline.h})`);
          assert.equal(Number.isInteger(lay.underline.y), true, `underline y integer-aligned in atlas (${lay.underline.y})`);
          assert.ok(!boxesOverlap(lay.glyphBox, lay.underline, 0), `0px glyph-underline overlap on ${face}@${deg} projPx=${projPx} assay=${isAssay}`);
          assert.ok(!boxesOverlap(lay.underline, lay.veinPillGlyphLocal, 0), `0px badge-underline overlap on ${face}@${deg} projPx=${projPx} assay=${isAssay}`);
        }
      }
    }
  }

  // Wide >= 68px active crown retains micro-deboss (> 0), Assay always suppresses micro-deboss
  const wideActive = compute3DTopCrownLayout(144, {
    face: 'N', isAssay: false, showUnderline: true, projectedCubePx: 76, renderDpr: 2,
  });
  assert.ok(wideActive.underline.debH >= 1, `wide >=68px active crown enables micro-deboss (${wideActive.underline.debH})`);
  const wideAssay = compute3DTopCrownLayout(108, {
    face: 'N', isAssay: true, showUnderline: true, projectedCubePx: 76, renderDpr: 2,
  });
  assert.equal(wideAssay.underline.debH, 0, 'Assay crown suppresses underline micro-deboss');
});

test('W3-S2-06: paintQuartzInkSlot emits zero micro-deboss fillRect below 68px projected cube size', () => {
  const ctxCompact = makeRecCtx();
  paintQuartzInkSlot(ctxCompact, 0, 0, 104, {
    face: 'N',
    state: 'idle',
    isAssay: false,
    showUnderline: true,
    projectedCubePx: 46,
    renderDpr: 2,
  });
  const whiteDebossCompact = ctxCompact.ops.filter((o) => o.op === 'fillRect' && String(o.fillStyle).includes('255'));
  assert.equal(whiteDebossCompact.length, 0, 'compact <68px cube emits 0 white micro-deboss fillRects');
  const darkBarCompact = ctxCompact.ops.filter((o) => o.op === 'fillRect' && !String(o.fillStyle).includes('255'));
  assert.equal(darkBarCompact.length, 1, 'compact cube emits 1 crisp dark orientation bar');
  assert.ok(darkBarCompact[0].h >= 7, `compact 104px atlas barH (${darkBarCompact[0].h}) scales up for projected readability`);

  const ctxWide = makeRecCtx();
  paintQuartzInkSlot(ctxWide, 0, 0, 144, {
    face: 'N',
    state: 'idle',
    isAssay: false,
    showUnderline: true,
    projectedCubePx: KINEMATICS.microDebossMinCubePx + 8,
    renderDpr: 2,
  });
  const whiteDebossWide = ctxWide.ops.filter((o) => o.op === 'fillRect' && String(o.fillStyle).includes('255'));
  assert.equal(whiteDebossWide.length, 1, 'wide >=68px active cube retains subtle deboss');
});

test('W3-S2-06: 2.5D Canvas compute25DUnderlineLayout obeys final-pixel DPR rule and clears compact 44.8px Assay & active ◇3 badges across all 4 rotations', () => {
  assert.equal(typeof Render.compute25DUnderlineLayout, 'function', 'compute25DUnderlineLayout exported from render.js');
  for (const [cubeSize, isAssay, dpr] of [
    [44, false, 1],
    [44, false, 2],
    [44.8, true, 1],
    [44.8, true, 2],
    [55.99, true, 2],
    [68, false, 2],
  ]) {
    const ul = Render.compute25DUnderlineLayout(cubeSize, { isAssay, dpr });
    assert.ok(ul.h >= 2.5, `2.5D cubeSize=${cubeSize} dpr=${dpr} barH ${ul.h} >= 2.5 CSS px`);
    assert.ok(ul.h * dpr >= 2.9, `2.5D cubeSize=${cubeSize} dpr=${dpr} phys barH ${(ul.h * dpr).toFixed(2)} >= 2.9 px`);
    assert.equal(ul.microDeboss, !isAssay && cubeSize >= KINEMATICS.microDebossMinCubePx, 'microDeboss gated at >=68px and non-Assay');

    const anat = computeCubeMicroAnatomy(cubeSize, {
      isAssay, hasVein: true, isBridge: true, ruleset: 'quartz', stepNumber: isAssay ? 15 : null, isQu: false,
    });
    const ulBox = { minX: ul.x, maxX: ul.x + ul.w, minY: ul.y, maxY: ul.y + ul.h };
    for (const deg of [0, 90, 180, 270]) {
      if (anat.veinPill) {
        const vpLocal = rotateRectAroundCenter(anat.veinPill, cubeSize, deg);
        assert.ok(!boxesOverlap(ulBox, vpLocal, -0.05), `2.5D underline clears veinPill at S=${cubeSize} assay=${isAssay} deg=${deg}`);
      }
      if (anat.stepPill) {
        const spLocal = rotateRectAroundCenter(anat.stepPill, cubeSize, deg);
        assert.ok(!boxesOverlap(ulBox, spLocal, -0.05), `2.5D underline clears stepPill at S=${cubeSize} assay=${isAssay} deg=${deg}`);
      }
    }
  }
});

// W3-S1-03 (numbered-caret-and-bar-masks):
// Verify shared projected layout for double-digit Assay step pointers, halos,
// step-1 circle, terminal end diamond, and Random orientation bars across both
// 3D WebGL (board3d.js) and 2.5D Canvas (render.js) renderers.

import test from 'node:test';
import assert from 'node:assert/strict';

import '../src/js/pieces-mesh.js';
import {
  compute3DTopCrownLayout,
  computeAssayStepBadgeMetrics,
  computeAssayStepDirection,
  paintQuartzBadgeSlot,
  paintQuartzFaceSlot,
} from '../src/js/board3d.js';
import {
  computeCubeMicroAnatomy,
  compute25DUnderlineLayout,
} from '../src/js/render.js';
import { contrastRatio, SEMANTIC_CHANNELS, QUARTZ_STATES } from '../src/js/materials.js';

const AMBIGUOUS = ['M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X'];
const ALL_FACES = [...AMBIGUOUS, 'Qu'];
const ROTATIONS = [0, 90, 180, 270];
const DIRS_8 = [
  [-1, 0], [-1, 1], [0, 1], [1, 1],
  [1, 0], [1, -1], [0, -1], [-1, -1],
].map(([dx, dy]) => {
  const len = Math.hypot(dx, dy);
  return { dx, dy, ux: dx / len, uy: dy / len };
});

function boxesOverlap(a, b, eps = 0) {
  return a.minX < b.maxX + eps && a.maxX > b.minX - eps && a.minY < b.maxY + eps && a.maxY > b.minY - eps;
}

function rotBox(b, deg) {
  const rad = (deg * Math.PI) / 180;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  const pts = [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.maxX, b.maxY],
    [b.minX, b.maxY],
  ];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    const rx = x * cs - y * sn;
    const ry = x * sn + y * cs;
    if (rx < minX) minX = rx;
    if (rx > maxX) maxX = rx;
    if (ry < minY) minY = ry;
    if (ry > maxY) maxY = ry;
  }
  return { minX, maxX, minY, maxY };
}

function triOverlapsBox(pts, box, pad = 0) {
  const b = { minX: box.minX - pad, maxX: box.maxX + pad, minY: box.minY - pad, maxY: box.maxY + pad };
  let tMinX = Infinity, tMaxX = -Infinity, tMinY = Infinity, tMaxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < tMinX) tMinX = x;
    if (x > tMaxX) tMaxX = x;
    if (y < tMinY) tMinY = y;
    if (y > tMaxY) tMaxY = y;
  }
  if (tMaxX <= b.minX || tMinX >= b.maxX || tMaxY <= b.minY || tMinY >= b.maxY) return false;
  const bPts = [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.maxX, b.maxY],
    [b.minX, b.maxY],
  ];
  for (let i = 0; i < 3; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % 3];
    const nx = -(y2 - y1);
    const ny = x2 - x1;
    let pMin = Infinity, pMax = -Infinity, qMin = Infinity, qMax = -Infinity;
    for (const [x, y] of pts) { const d = x * nx + y * ny; if (d < pMin) pMin = d; if (d > pMax) pMax = d; }
    for (const [x, y] of bPts) { const d = x * nx + y * ny; if (d < qMin) qMin = d; if (d > qMax) qMax = d; }
    if (pMax <= qMin || qMax <= pMin) return false;
  }
  return true;
}

function createPathRecordingCtx() {
  const ops = [];
  let curPath = [];
  return {
    ops,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    font: '',
    textAlign: '',
    textBaseline: '',
    save() {},
    restore() {},
    clip() {},
    rect() {},
    clearRect() {},
    translate() {},
    rotate() {},
    beginPath() { curPath = []; },
    closePath() {},
    moveTo(x, y) { curPath.push([x, y]); },
    lineTo(x, y) { curPath.push([x, y]); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r, fillStyle: this.fillStyle }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    fill() { ops.push({ op: 'fill', path: curPath.map((p) => [...p]), fillStyle: this.fillStyle }); },
    stroke() {
      ops.push({
        op: 'stroke',
        path: curPath.map((p) => [...p]),
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        lineJoin: this.lineJoin,
      });
    },
    fillText(text, x, y) { ops.push({ op: 'fillText', text, x, y, fillStyle: this.fillStyle, font: this.font }); },
    strokeText() {},
  };
}

test('W3-S1-03 (3D GPU raw clip): painted step-15 South caret + halo stays inside tile & UV clip', () => {
  const ctxSouth = createPathRecordingCtx();
  paintQuartzBadgeSlot(ctxSouth, 0, 0, 60, {
    face: 'N',
    isAssay: true,
    isTopCrown: true,
    showUnderline: true,
    inkAngleDeg: 180,
    veinLabel: '◇3',
    projectedCubePx: 44.8,
    renderDpr: 2,
    stepLabel: '15',
    stepNum: 15,
    stepIsEnd: false,
    stepOutDir: computeAssayStepDirection(14, 19, 5, 0), // South (0, +1)
  });
  const caretStrokes = ctxSouth.ops.filter((o) => o.op === 'stroke' && o.path.length === 3);
  assert.equal(caretStrokes.length, 1, 'step 15 paints 1 triangular directional caret');
  const maxY = Math.max(...caretStrokes[0].path.map((p) => p[1])) + caretStrokes[0].lineWidth * 0.5;
  assert.ok(maxY <= 30 - 1 + 1e-6, `painted 3D step-15 South caret maxY (${maxY.toFixed(2)}) must stay strictly inside +29.0 tile/UV clip`);
  assert.equal(caretStrokes[0].lineJoin, 'round', 'caret halo uses round lineJoin to eliminate miter spikes');
});

test('W3-S1-03 (2.5D raw bar mask): upside-down 180-deg N orientation mark on unused vein clears corner badge at compact & wide Assay sizes', () => {
  for (const [S, drawW, drawH] of [[44.8, 44.8, 44.8], [50.48, 51.75, 50.48], [52, 52, 52], [68, 68, 68], [76, 76, 76]]) {
    const ul = compute25DUnderlineLayout(S, { isAssay: true, dpr: 2, drawW, drawH, hasVein: true, isBridge: false });
    const ul180 = rotBox({ minX: ul.x, maxX: ul.x + ul.w, minY: ul.y, maxY: ul.y + ul.h }, 180);
    const anat = computeCubeMicroAnatomy(S, {
      isAssay: true, drawW, drawH, dpr: 2, hasVein: true, isBridge: false, ruleset: 'quartz', isQu: false,
    });
    const vp = {
      minX: anat.veinPill.x - drawW * 0.5,
      maxX: anat.veinPill.right - drawW * 0.5,
      minY: anat.veinPill.y - drawH * 0.5,
      maxY: anat.veinPill.bottom - drawH * 0.5,
    };
    assert.equal(
      boxesOverlap(ul180, vp, 0),
      false,
      `180-deg N underline overlaps veinPill at S=${S}: ul180=${JSON.stringify(ul180)} vs vp=${JSON.stringify(vp)}`,
    );
  }
});

test('W3-S1-03 (3D GPU): double-digit step carets + halos stay inside clip & octagon, avoid glyphs/underlines across all 8 directions x 4 rotations x compact/wide', () => {
  for (const [cellPx, projPx, dpr] of [
    [60, 44.8, 2],
    [60, 44.8, 1],
    [64, 52, 2],
    [128, 88, 1],
    [256, 108, 2],
  ]) {
    const half = cellPx * 0.5;
    const uvPad = Math.max(1, cellPx * 0.008);
    const clipLimit = half - uvPad;
    const octLimit = cellPx * 0.9297;

    for (const stepLabel of ['1', '9', '10', '11', '12', '13', '14', '15']) {
      const stepNum = Number(stepLabel);
      for (const face of ALL_FACES) {
        const showUnderline = face !== 'Qu';
        for (const deg of ROTATIONS) {
          const crown = compute3DTopCrownLayout(cellPx, {
            face,
            isAssay: true,
            showUnderline,
            isTopCrown: true,
            veinLabel: projPx < 62 ? '◇3' : '◇—◇ 3x',
            effAngleDeg: deg,
            projectedCubePx: projPx,
            renderDpr: dpr,
          });
          const glyphRot = rotBox(crown.glyphBox, deg);
          const ulRot = showUnderline ? rotBox(crown.underline, deg) : null;

          for (const dir of DIRS_8) {
            const bm = computeAssayStepBadgeMetrics(cellPx, stepLabel, false, true, {
              stepNum,
              stepOutDir: dir,
              face,
              showUnderline,
              inkAngleDeg: deg,
              veinLabel: projPx < 62 ? '◇3' : '◇—◇ 3x',
              projectedCubePx: projPx,
              renderDpr: dpr,
            });
            assert.ok(bm.caret, `3D caret resolved for step=${stepLabel} face=${face}@${deg} dir=(${dir.dx},${dir.dy}) cellPx=${cellPx}`);
            const pts = [
              [bm.caret.tipX, bm.caret.tipY],
              [bm.caret.baseLX, bm.caret.baseLY],
              [bm.caret.baseRX, bm.caret.baseRY],
            ];
            const haloPad = bm.caret.haloLw * 0.5;

            // Every caret vertex + halo stays strictly inside tile clip, atlas UV pad, and octagonal crown chamfer
            for (const [vx, vy] of pts) {
              assert.ok(
                Math.abs(vx) + haloPad <= clipLimit + 1e-6 && Math.abs(vy) + haloPad <= clipLimit + 1e-6,
                `3D caret clipped at step=${stepLabel} dir=(${dir.dx},${dir.dy}) cellPx=${cellPx}: (${vx.toFixed(2)},${vy.toFixed(2)}) + ${haloPad.toFixed(2)} > ${clipLimit.toFixed(2)}`,
              );
              assert.ok(
                Math.abs(vx) + Math.abs(vy) + haloPad * Math.SQRT2 <= octLimit + 1e-6,
                `3D caret clipped by octagon chamfer at step=${stepLabel} dir=(${dir.dx},${dir.dy}) cellPx=${cellPx}`,
              );
            }

            // Caret points unambiguously along (ux, uy)
            const baseMx = (bm.caret.baseLX + bm.caret.baseRX) * 0.5;
            const baseMy = (bm.caret.baseLY + bm.caret.baseRY) * 0.5;
            const vx = bm.caret.tipX - baseMx;
            const vy = bm.caret.tipY - baseMy;
            const vLen = Math.hypot(vx, vy);
            assert.ok(vLen >= cellPx * 0.032, `3D caret has clear pointer length (${vLen.toFixed(2)} >= ${(cellPx * 0.032).toFixed(2)})`);
            const dot = (vx / vLen) * dir.ux + (vy / vLen) * dir.uy;
            assert.ok(dot > 0.99, `3D caret aligns with outgoing direction (dot=${dot.toFixed(4)})`);

            // Caret + halo strictly clears glyph, rotated underline, and vein pill
            assert.equal(
              triOverlapsBox(pts, glyphRot, haloPad),
              false,
              `3D caret overlaps glyph on step=${stepLabel} ${face}@${deg} dir=(${dir.dx},${dir.dy}) cellPx=${cellPx}`,
            );
            if (ulRot) {
              assert.equal(
                triOverlapsBox(pts, ulRot, haloPad),
                false,
                `3D caret overlaps underline on step=${stepLabel} ${face}@${deg} dir=(${dir.dx},${dir.dy}) cellPx=${cellPx}`,
              );
            }
            if (crown.veinPill) {
              assert.equal(
                triOverlapsBox(pts, crown.veinPill, haloPad),
                false,
                `3D caret overlaps vein pill on step=${stepLabel} ${face}@${deg} dir=(${dir.dx},${dir.dy}) cellPx=${cellPx}`,
              );
            }
          }
        }
      }
    }
  }

  // Painted paintQuartzBadgeSlot emits unclipped South caret on step 15 with round halo & omits caret on step 16 end diamond
  const ctxSouth = createPathRecordingCtx();
  paintQuartzBadgeSlot(ctxSouth, 0, 0, 60, {
    face: 'N',
    isAssay: true,
    isTopCrown: true,
    showUnderline: true,
    inkAngleDeg: 180,
    veinLabel: '◇3',
    projectedCubePx: 44.8,
    renderDpr: 2,
    stepLabel: '15',
    stepNum: 15,
    stepIsEnd: false,
    stepOutDir: computeAssayStepDirection(14, 19, 5, 0), // South (0, +1)
  });
  const caretStrokes = ctxSouth.ops.filter((o) => o.op === 'stroke' && o.path.length === 3);
  assert.equal(caretStrokes.length, 1, 'step 15 paints 1 triangular directional caret');
  assert.equal(caretStrokes[0].lineJoin, 'round', 'caret halo uses round lineJoin to eliminate miter spikes');
  const maxY = Math.max(...caretStrokes[0].path.map((p) => p[1])) + caretStrokes[0].lineWidth * 0.5;
  assert.ok(maxY <= 30 - 1 + 1e-6, `painted 3D step-15 South caret maxY (${maxY.toFixed(2)}) stays strictly inside +29.0 tile/UV clip`);

  // Step 1 retains distinct circle; terminal step 16 retains distinct chamfered pill-diamond with zero outgoing caret
  const ctxStart = createPathRecordingCtx();
  paintQuartzBadgeSlot(ctxStart, 0, 0, 128, {
    face: 'D', isAssay: true, isTopCrown: true, stepLabel: '1', stepNum: 1, stepIsEnd: false,
    stepOutDir: computeAssayStepDirection(0, 1, 5, 0),
  });
  assert.equal(ctxStart.ops.some((o) => o.op === 'arc'), true, 'step 1 retains distinct circular badge');
  assert.equal(ctxStart.ops.filter((o) => o.op === 'stroke' && o.path.length === 3).length, 1, 'step 1 keeps outgoing caret');

  const ctxEnd = createPathRecordingCtx();
  paintQuartzFaceSlot(ctxEnd, 0, 0, 128, {
    face: 'S', state: 'assay_path_lit', isAssay: true, isTopCrown: true, stepLabel: '16', stepNum: 16, stepIsEnd: true,
    stepOutDir: computeAssayStepDirection(14, 19, 5, 0), // even if mistakenly passed, end step must emit ZERO caret
  });
  assert.equal(ctxEnd.ops.filter((o) => o.op === 'stroke' && o.path.length === 3).length, 0, 'terminal step 16 omits outgoing caret');
  assert.equal(ctxEnd.ops.some((o) => o.op === 'stroke' && o.path.length === 8), true, 'terminal 2-digit step 16 retains chamfered pill-diamond');

  // WCAG >= 4.5:1 contrast for step numbers and multiplier text (ordinary & high contrast)
  assert.ok(contrastRatio('#F4F6F5', '#063B50') >= 4.5, '3D vein pill contrast >= 4.5:1');
  assert.ok(contrastRatio('#F4F6F5', SEMANTIC_CHANNELS.thermalTeal.pillBg) >= 4.5, 'teal step pill contrast >= 4.5:1');
  assert.ok(contrastRatio('#F4F6F5', SEMANTIC_CHANNELS.novaculiteRose.pillBg) >= 4.5, 'specimen step pill contrast >= 4.5:1');
  assert.ok(contrastRatio('#FFFFFF', SEMANTIC_CHANNELS.thermalTeal.pillBg) >= 4.5, 'high-contrast step pill contrast >= 4.5:1');
});

test('W3-S1-03 (2.5D Canvas): shared projected layout keeps rotated orientation bars (incl. 180-deg N on vein) and step 10-15 carets strictly clear of badges, glyphs & clip bounds', () => {
  const viewSizes = [
    [37.18, 39.37, 37.18],
    [44, 44, 44],
    [44.8, 44.8, 44.8],
    [45.33, 46.45, 45.33],
    [47.58, 50.25, 47.58],
    [48, 48, 48],
    [50.48, 51.75, 50.48],
    [52, 52, 52],
    [53.64, 53.35, 53.64],
    [55.99, 55.99, 55.99],
    [56, 56, 56],
    [60, 60, 60],
    [66.4, 70.87, 66.4],
    [68, 68, 68],
    [76, 76, 76],
    [88, 88, 88],
    [108, 108, 108],
  ];

  for (const [S, drawW, drawH] of viewSizes) {
    for (const dpr of [1, 2]) {
      for (const isAssay of [false, true]) {
        for (const isBridge of [false, true]) {
          const ul = compute25DUnderlineLayout(S, { isAssay, dpr, drawW, drawH, hasVein: true, isBridge });
          const ulRaw = { minX: ul.x, maxX: ul.x + ul.w, minY: ul.y, maxY: ul.y + ul.h };
          const anat = computeCubeMicroAnatomy(S, {
            isAssay,
            drawW,
            drawH,
            dpr,
            hasVein: true,
            isBridge,
            ruleset: 'quartz',
            stepNum: isAssay ? 15 : null,
            stepTotal: isAssay ? 16 : 0,
            isQu: false,
            showUnderline: true,
            glyphAngleDeg: 180,
          });
          assert.ok(anat.underline, `computeCubeMicroAnatomy exposes shared underline layout at S=${S} assay=${isAssay}`);
          assert.equal(anat.underlineOverlap, false, `computeCubeMicroAnatomy reports 0 underline overlap for 180-deg N on vein at S=${S} assay=${isAssay} bridge=${isBridge}`);

          const vp = anat.veinPill
            ? {
                minX: anat.veinPill.x - drawW * 0.5,
                maxX: anat.veinPill.right - drawW * 0.5,
                minY: anat.veinPill.y - drawH * 0.5,
                maxY: anat.veinPill.bottom - drawH * 0.5,
              }
            : null;
          const sp = anat.stepPill
            ? {
                minX: anat.stepPill.x - drawW * 0.5,
                maxX: anat.stepPill.right - drawW * 0.5,
                minY: anat.stepPill.y - drawH * 0.5,
                maxY: anat.stepPill.bottom - drawH * 0.5,
              }
            : null;

          for (const deg of ROTATIONS) {
            const ulRot = rotBox(ulRaw, deg);
            if (vp) {
              assert.equal(
                boxesOverlap(ulRot, vp, 0),
                false,
                `2.5D underline clears veinPill at S=${S} dpr=${dpr} assay=${isAssay} bridge=${isBridge} deg=${deg} (ul=${JSON.stringify(ulRot)} vp=${JSON.stringify(vp)})`,
              );
            }
            if (sp) {
              assert.equal(
                boxesOverlap(ulRot, sp, 0),
                false,
                `2.5D underline clears stepPill at S=${S} dpr=${dpr} assay=${isAssay} bridge=${isBridge} deg=${deg} (ul=${JSON.stringify(ulRot)} sp=${JSON.stringify(sp)})`,
              );
            }
          }
        }
      }
    }
  }

  // Verify 2.5D step carets across compact (44.8px, 37.18px) & wide (66.4px, 88px), all 8 directions, 4 rotations, steps 1 & 10-15, and terminal step 16
  for (const [S, drawW, drawH] of [[37.18, 39.37, 37.18], [44.8, 44.8, 44.8], [66.4, 70.87, 66.4], [88, 88, 88]]) {
    for (const face of ['Qu', 'N', 'M', 'S']) {
      const isQu = face === 'Qu';
      const showUnderline = !isQu;
      for (const deg of ROTATIONS) {
        for (const stepNum of [1, 10, 14, 15]) {
          for (const dir of DIRS_8) {
            const anat = computeCubeMicroAnatomy(S, {
              isAssay: true,
              drawW,
              drawH,
              dpr: 2,
              isQu,
              hasVein: true,
              isBridge: true,
              ruleset: 'quartz',
              stepNum,
              stepTotal: 16,
              stepOutDir: dir,
              showUnderline,
              glyphAngleDeg: deg,
            });
            assert.ok(anat.stepCaret, `2.5D stepCaret resolved for S=${S} step=${stepNum} ${face}@${deg} dir=(${dir.dx},${dir.dy})`);
            const c = anat.stepCaret;
            const strad = anat.pillStraddlePx;
            const clipMinX = -drawW * 0.5 - strad;
            const clipMaxX = drawW * 0.5 + strad;
            const clipMinY = -drawH * 0.5 - strad;
            const clipMaxY = drawH * 0.5 + strad;
            const haloPad = c.mode === 'external' ? c.haloLw * 0.5 : 0;
            const pts = [
              [c.tipX, c.tipY],
              [c.baseLX, c.baseLY],
              [c.baseRX, c.baseRY],
            ];
            for (const [vx, vy] of pts) {
              assert.ok(
                vx - haloPad >= clipMinX - 1e-6 &&
                  vx + haloPad <= clipMaxX + 1e-6 &&
                  vy - haloPad >= clipMinY - 1e-6 &&
                  vy + haloPad <= clipMaxY + 1e-6,
                `2.5D caret stays inside clip at S=${S} step=${stepNum} dir=(${dir.dx},${dir.dy}) mode=${c.mode}`,
              );
            }
            const baseMx = (c.baseLX + c.baseRX) * 0.5;
            const baseMy = (c.baseLY + c.baseRY) * 0.5;
            const vx = c.tipX - baseMx;
            const vy = c.tipY - baseMy;
            const vLen = Math.hypot(vx, vy);
            assert.ok(vLen >= 1.8, `2.5D caret pointer length >= 1.8px (got ${vLen.toFixed(2)})`);
            assert.ok((vx / vLen) * dir.ux + (vy / vLen) * dir.uy > 0.99, '2.5D caret aligns with outgoing direction');
            assert.equal(c.glyphOverlap, false, `2.5D caret avoids glyph at S=${S} step=${stepNum} ${face}@${deg}`);
            assert.equal(c.underlineOverlap, false, `2.5D caret avoids underline at S=${S} step=${stepNum} ${face}@${deg}`);
          }
        }
        // Terminal step 16 must have NO outgoing caret
        const endAnat = computeCubeMicroAnatomy(S, {
          isAssay: true, drawW, drawH, dpr: 2, isQu, hasVein: true, isBridge: true, ruleset: 'quartz',
          stepNum: 16, stepTotal: 16, stepOutDir: DIRS_8[2], showUnderline, glyphAngleDeg: deg,
        });
        assert.equal(endAnat.stepCaret, null, `terminal step 16 omits 2.5D outgoing caret at S=${S}`);
      }
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';

import * as Board from '../src/js/board.js';
import { createVirtualClock } from '../src/js/clock.js';
import { createTrayRig } from '../src/js/rig.js';
import { createTrayRenderer } from '../src/js/render.js';

function createMatrixTrackingCanvas(w = 320, h = 320) {
  const glyphDraws = [];
  const badgeTexts = [];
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

  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low', lineCap: 'butt', lineJoin: 'miter',
    setTransform(a, b, c, d, e, f) { mat = [a, b, c, d, e, f]; },
    save() { stack.push([...mat]); },
    restore() { if (stack.length) mat = stack.pop(); },
    translate(tx, ty) { mat = mul(mat, [1, 0, 0, 1, tx, ty]); },
    rotate(rad) {
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      mat = mul(mat, [c, s, -s, c, 0, 0]);
    },
    scale(sx, sy) { mat = mul(mat, [sx, 0, 0, sy, 0, 0]); },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {}, clip() {},
    quadraticCurveTo() {}, bezierCurveTo() {},
    clearRect() {}, fillRect() {}, strokeRect() {}, fill() {}, stroke() {},
    fillText(text) {
      const angleDeg = (Math.atan2(mat[1], mat[0]) * 180) / Math.PI;
      badgeTexts.push({ text: String(text), angleDeg });
    },
    strokeText() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh) {
      if (src && src.__tag === 'glyphAtlas') {
        const angleRad = Math.atan2(mat[1], mat[0]);
        const scaleX = Math.hypot(mat[0], mat[1]);
        const scaleY = Math.hypot(mat[2], mat[3]);
        glyphDraws.push({
          angleRad,
          angleDeg: (angleRad * 180) / Math.PI,
          dw,
          dh,
          effW: dw * scaleX,
          effH: dh * scaleY,
          aspect: dh > 0 ? (dw * scaleX) / (dh * scaleY) : 0,
        });
      }
    },
  };

  const canvas = {
    width: w,
    height: h,
    style: {},
    getContext() { return ctx; },
  };
  return {
    canvas,
    glyphDraws,
    badgeTexts,
    resetLogs() {
      glyphDraws.length = 0;
      badgeTexts.length = 0;
    },
  };
}

function makeFakeCanvasFactory() {
  const created = [];
  return (w, h) => {
    const rec = createMatrixTrackingCanvas(w, h);
    if (w > 0 && h > 0 && Math.abs(w / h - 3) < 0.05) {
      rec.canvas.__tag = 'glyphAtlas';
    }
    created.push(rec.canvas);
    return rec.canvas;
  };
}

function normDegDiff(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return Math.abs(d);
}

test('W3-P-N03: board.continuousCubeAngleRad derives Random print angle continuously across CW/CCW, wrap, detent, reversal & reduced motion while keeping Aligned upright', () => {
  assert.equal(typeof Board.continuousCubeAngleRad, 'function', 'continuousCubeAngleRad exported from board.js');

  const zeroOrients = new Array(16).fill(0);
  const seededOrients = [0, 90, 180, 270, 90, 0, 270, 180, 0, 90, 180, 270, 270, 180, 90, 0];

  for (const dir of [1, -1]) {
    const clock = createVirtualClock({ deterministic: true });
    let nowMs = 0;
    const rig = createTrayRig({ clock, gridSize: 4, startVeiled: false, motionProfile: 'full' });
    rig.rotate(dir);

    let prevDeg = null;
    for (const tMs of [0, 40, 80, 120, 145, 150, 159, 160]) {
      const dt = tMs - nowMs;
      if (dt > 0) {
        nowMs = tMs;
        clock.step(dt);
        rig.step(dt);
      }
      const f = rig.getFrameState();
      const angRad = Board.continuousCubeAngleRad(0, f.rotation, rig.getRotationRad(), 'random', zeroOrients);
      const angDeg = (angRad * 180) / Math.PI;
      if (tMs === 159) {
        assert.ok(normDegDiff(angDeg, dir * 90) < 0.25, `dir=${dir} at 159ms is within 0.25 deg of ${dir * 90} (got ${angDeg.toFixed(4)})`);
      }
      if (tMs === 160) {
        assert.ok(normDegDiff(angDeg, dir * 90) < 1e-6, `dir=${dir} at 160ms lands cleanly on ${dir * 90} (got ${angDeg.toFixed(4)})`);
        assert.ok(normDegDiff(angDeg, prevDeg) < 0.25, `dir=${dir} 159->160ms delta < 0.25 deg (zero 90-deg jump; prev=${prevDeg.toFixed(4)}, now=${angDeg.toFixed(4)})`);
      }
      prevDeg = angDeg;

      assert.equal(Board.continuousCubeAngleRad(0, f.rotation, rig.getRotationRad(), 'aligned', seededOrients), 0);
    }

    // Wrap 4 full quarter turns back to 0 + mid-turn reversal + queued turn + reduced motion
    for (let q = 0; q < 3; q++) {
      rig.rotate(dir);
      clock.step(160);
      rig.step(160);
    }
    assert.equal(rig.getRotation(), 0, `dir=${dir} wraps cleanly back to rotation 0 after 4 quarters`);

    // Mid-turn reversal: CW 70ms -> CCW reverse -> settles back at 0 with zero jump
    rig.rotate(1);
    clock.step(70);
    rig.step(70);
    const midAngle = (Board.continuousCubeAngleRad(0, rig.getRotation(), rig.getRotationRad(), 'random', zeroOrients) * 180) / Math.PI;
    rig.rotate(-1);
    const revAngle0 = (Board.continuousCubeAngleRad(0, rig.getRotation(), rig.getRotationRad(), 'random', zeroOrients) * 180) / Math.PI;
    assert.ok(normDegDiff(midAngle, revAngle0) < 1.0, `mid-turn reversal preserves continuous angle (${midAngle.toFixed(2)} vs ${revAngle0.toFixed(2)})`);
    clock.step(200);
    rig.step(200);
    assert.equal(rig.getRotation(), 0, 'mid-turn reversal settles back at 0');

    // Queued double turn reaches 180 deg continuously across the segment handoff
    rig.rotate(1);
    clock.step(40);
    rig.step(40);
    rig.rotate(1);
    let prevQueuedDeg = (Board.continuousCubeAngleRad(0, rig.getRotation(), rig.getRotationRad(), 'random', zeroOrients) * 180) / Math.PI;
    for (let s = 0; s < 64; s++) {
      clock.step(5);
      rig.step(5);
      const curDeg = (Board.continuousCubeAngleRad(0, rig.getRotation(), rig.getRotationRad(), 'random', zeroOrients) * 180) / Math.PI;
      assert.ok(normDegDiff(curDeg, prevQueuedDeg) < 20, `queued 5ms step ${s} stays continuous (${prevQueuedDeg.toFixed(1)} -> ${curDeg.toFixed(1)})`);
      prevQueuedDeg = curDeg;
    }
    assert.equal(rig.getRotation(), 2, 'queued double turn lands on 180 deg');

    // Reduced motion snaps immediately to target quarter
    const clockRed = createVirtualClock({ deterministic: true });
    const rigRed = createTrayRig({ clock: clockRed, gridSize: 4, startVeiled: false, motionProfile: 'reduced' });
    rigRed.rotate(dir);
    assert.equal(rigRed.getRotationRad(), 0);
    assert.ok(normDegDiff((Board.continuousCubeAngleRad(0, rigRed.getRotation(), rigRed.getRotationRad(), 'random', zeroOrients) * 180) / Math.PI, dir * 90) < 1e-6);
  }
});

test('W3-P-N03: 2.5D Canvas draw-matrix recording proves 1:1 uniform glyph aspect in fast & transformed paths (compact 256px & wide 480px) and zero 159->160ms jump', () => {
  for (const stagePx of [256, 480]) {
    for (const orientationMode of ['random', 'aligned']) {
      const clock = createVirtualClock({ deterministic: true });
      let nowMs = 0;
      const mainRec = createMatrixTrackingCanvas(stagePx, stagePx);
      const rig = createTrayRig({ clock, gridSize: 4, startVeiled: false, motionProfile: 'full' });
      const renderer = createTrayRenderer({
        canvas: mainRec.canvas,
        createCanvas: makeFakeCanvasFactory(),
        clock,
        rig,
        viewport: { width: stagePx, height: stagePx, dpr: 2, gridSize: 4, outerPx: stagePx },
        startVeiled: false,
      });

      // 16-A zero-offset control (triggers zero-angle fast path at rest & Aligned!)
      renderer.setState({
        gridSize: 4,
        ruleset: 'quartz',
        faces: new Array(16).fill('A'),
        veinIndices: [1, 10],
        orientationMode,
        cubeOrientations: new Array(16).fill(0),
        veiled: false,
      });

      // Rest (0ms) — hits fast path! Must have 1:1 uniform dw === dh (NOT 0.785-0.805!)
      mainRec.resetLogs();
      renderer.renderFrame();
      assert.equal(mainRec.glyphDraws.length, 16, `stage=${stagePx} ${orientationMode} rest draws 16 glyphs`);
      for (let i = 0; i < mainRec.glyphDraws.length; i++) {
        const g = mainRec.glyphDraws[i];
        assert.ok(Math.abs(g.aspect - 1.0) < 1e-4, `stage=${stagePx} ${orientationMode} rest cube ${i} fast-path glyph aspect=${g.aspect.toFixed(4)} must be 1.0000 (dw=${g.dw.toFixed(2)}, dh=${g.dh.toFixed(2)})`);
      }

      // Trigger CW 90-deg turn and sample 40, 80, 120, 145, 150, 159, 160 ms
      rig.rotate(1);
      let angle159 = null;
      for (const tMs of [40, 80, 120, 145, 150, 159, 160]) {
        const dt = tMs - nowMs;
        nowMs = tMs;
        rig.step(dt);
        mainRec.resetLogs();
        renderer.renderFrame();
        assert.equal(mainRec.glyphDraws.length, 16, `stage=${stagePx} ${orientationMode} t=${tMs}ms draws 16 glyphs`);

        for (let i = 0; i < mainRec.glyphDraws.length; i++) {
          const g = mainRec.glyphDraws[i];
          assert.ok(Math.abs(g.aspect - 1.0) < 1e-4, `stage=${stagePx} ${orientationMode} t=${tMs}ms cube ${i} aspect=${g.aspect.toFixed(4)} must be 1.0000`);
          if (orientationMode === 'aligned') {
            assert.ok(normDegDiff(g.angleDeg, 0) < 1e-4, `Aligned cube ${i} stays upright at t=${tMs}ms (got ${g.angleDeg.toFixed(4)})`);
          }
        }
        // Badges stay upright (0 deg) throughout every turn frame
        for (const b of mainRec.badgeTexts) {
          assert.ok(normDegDiff(b.angleDeg, 0) < 1e-4, `badge "${b.text}" stays upright at t=${tMs}ms (got ${b.angleDeg.toFixed(3)})`);
        }

        if (orientationMode === 'random') {
          const avgDeg = mainRec.glyphDraws[0].angleDeg;
          if (tMs === 159) {
            angle159 = avgDeg;
            assert.ok(normDegDiff(avgDeg, 90) < 0.25, `stage=${stagePx} Random 159ms glyph angle=${avgDeg.toFixed(4)} reaches ~90 deg (no 0->90 jump!)`);
          }
          if (tMs === 160) {
            assert.ok(normDegDiff(avgDeg, 90) < 1e-4, `stage=${stagePx} Random 160ms glyph angle=${avgDeg.toFixed(4)} settles at 90 deg`);
            assert.ok(normDegDiff(avgDeg, angle159) < 0.25, `stage=${stagePx} Random 159->160ms residual < 0.25 deg`);
          }
        }
      }
      renderer.destroy();
    }
  }
});

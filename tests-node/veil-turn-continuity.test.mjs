// W3-S3-07 (env_veil_continuity): Verify 2.5D fallback veil preserves desk + all 3 prop
// silhouettes, projects slats/pull/compass/North-index from the turned tray across all 4 quarters,
// keeps Daily date upright at all 4 turns on both 2.5D and 3D, and invalidates cleanly on resize/art change.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { createParticlePool } from '../src/js/particles.js';
import { createTrayRig } from '../src/js/rig.js';
import {
  computeTrayLayout,
  createTrayRenderer,
  drawVeilShutter,
} from '../src/js/render.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeRecordingCanvasFactory() {
  const canvases = [];
  const createCanvas = (w = 1, h = 1) => {
    const ops = [];
    let currentPath = [];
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
    const xform = (x, y) => ({
      x: mat[0] * x + mat[2] * y + mat[4],
      y: mat[1] * x + mat[3] * y + mat[5],
    });
    const ctx = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      font: '12px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      save() { stack.push([...mat]); },
      restore() { if (stack.length) mat = stack.pop(); },
      setTransform(a, b, c, d, e, f) { mat = [a, b, c, d, e, f]; },
      transform(a, b, c, d, e, f) { mat = mul(mat, [a, b, c, d, e, f]); },
      translate(x, y) { mat = mul(mat, [1, 0, 0, 1, x, y]); },
      rotate(rad) {
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        mat = mul(mat, [c, s, -s, c, 0, 0]);
      },
      scale(sx, sy) { mat = mul(mat, [sx, 0, 0, sy, 0, 0]); },
      clearRect() {},
      fillRect(x, y, rw, rh) {
        ops.push({
          op: 'fillRect',
          fillStyle: ctx.fillStyle,
          pts: [xform(x, y), xform(x + rw, y), xform(x + rw, y + rh), xform(x, y + rh)],
        });
      },
      strokeRect() {},
      rect() {},
      clip() {},
      setLineDash() {},
      beginPath() { currentPath = []; },
      moveTo(x, y) { currentPath.push(xform(x, y)); },
      lineTo(x, y) { currentPath.push(xform(x, y)); },
      arc(x, y, r) { ops.push({ op: 'arc', pt: xform(x, y), r, fillStyle: ctx.fillStyle }); },
      ellipse(x, y, rx, ry) { ops.push({ op: 'ellipse', pt: xform(x, y), rx, ry }); },
      closePath() {},
      fill() { ops.push({ op: 'fill', fillStyle: ctx.fillStyle, pts: currentPath.map((p) => ({ ...p })) }); },
      stroke() { ops.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, pts: currentPath.map((p) => ({ ...p })) }); },
      fillText(text, x, y) { ops.push({ op: 'fillText', text, pt: xform(x, y), mat: [...mat] }); },
      drawImage(img, ...args) { ops.push({ op: 'drawImage', img, tag: img?.tag || null, args }); },
      ops,
    };
    const canvas = { width: w, height: h, style: {}, getContext: () => ctx, _ctx: ctx, tag: `canvas-${canvases.length}` };
    canvases.push(canvas);
    return canvas;
  };
  return { createCanvas, canvases };
}

test('W3-S3-07: standalone drawVeilShutter forwards all 3 desktop prop sprites and rotates slats, pull, compass & North index across all 4 quarters while keeping Daily date upright', () => {
  const layout = computeTrayLayout({ width: 960, height: 800, outerPx: 500, gridSize: 4, dpr: 1 });
  const tableArt = { naturalWidth: 1280, naturalHeight: 800, tag: 'desk' };
  const propSprites = {
    quartzCluster: { naturalWidth: 208, naturalHeight: 208, tag: 'quartz' },
    brassLoupe: { naturalWidth: 208, naturalHeight: 208, tag: 'loupe' },
    fieldJournal: { naturalWidth: 208, naturalHeight: 208, tag: 'journal' },
  };

  // 1. Standalone drawVeilShutter with !skipBackdrop must draw desk + ALL 3 prop sprites (never dropping props!)
  const { createCanvas } = makeRecordingCanvasFactory();
  const c0 = createCanvas(960, 800);
  drawVeilShutter(c0._ctx, layout, {
    openProgress: 0,
    rotation: 0,
    dailyDateStr: '2026-12-22',
    tableArtImage: tableArt,
    propSpriteImages: propSprites,
  });
  const drawnTags = new Set(c0._ctx.ops.filter((o) => o.op === 'drawImage' && o.tag).map((o) => o.tag));
  for (const tag of ['desk', 'quartz', 'loupe', 'journal']) {
    assert.ok(drawnTags.has(tag), `drawVeilShutter draws ${tag} image (got: ${Array.from(drawnTags).join(',')})`);
  }

  // 2. Measure slat seam direction & brass pull location across all 4 quarter turns (0, 1, 2, 3)
  const cxStage = 480;
  const cyStage = 380;
  const slatSeams = [];
  for (const rot of [0, 1, 2, 3]) {
    const c = createCanvas(960, 800);
    const meta = drawVeilShutter(c._ctx, layout, {
      openProgress: 0,
      rotation: rot,
      dailyDateStr: '2026-12-22',
      skipBackdrop: true,
    });
    assert.ok(meta && typeof meta === 'object', `drawVeilShutter returns geometry metadata for rot=${rot}`);
    assert.equal(meta.rotation, rot, `meta.rotation === ${rot}`);
    assert.equal(meta.slatOrientation, rot % 2 === 0 ? 'horizontal' : 'vertical', `rot=${rot} slats are ${rot % 2 === 0 ? 'horizontal' : 'vertical'}`);

    // Verify pull latch follows the turned tray: 0=South, 1=West, 2=North, 3=East (matching board3d!)
    const { pullCenter, compassCenter, northTip } = meta;
    if (rot === 0) {
      assert.ok(pullCenter.y > compassCenter.y + 80, `rot=0 pull is South of compass (${pullCenter.y.toFixed(1)} vs ${compassCenter.y.toFixed(1)})`);
      assert.ok(northTip.y < compassCenter.y - 4, 'rot=0 compass North index points North (-Y)');
    } else if (rot === 1) {
      assert.ok(pullCenter.x < compassCenter.x - 80, `rot=1 pull is West of compass (${pullCenter.x.toFixed(1)} vs ${compassCenter.x.toFixed(1)})`);
      assert.ok(northTip.x > compassCenter.x + 4, 'rot=1 compass North index points East (+X)');
    } else if (rot === 2) {
      assert.ok(pullCenter.y < compassCenter.y - 80, `rot=2 pull is North of compass (${pullCenter.y.toFixed(1)} vs ${compassCenter.y.toFixed(1)})`);
      assert.ok(northTip.y > compassCenter.y + 4, 'rot=2 compass North index points South (+Y)');
    } else if (rot === 3) {
      assert.ok(pullCenter.x > compassCenter.x + 80, `rot=3 pull is East of compass (${pullCenter.x.toFixed(1)} vs ${compassCenter.x.toFixed(1)})`);
      assert.ok(northTip.x < compassCenter.x - 4, 'rot=3 compass North index points West (-X)');
    }

    // Verify slat seam strokes actually change orientation between even (horizontal) and odd (vertical) turns
    const seams = c._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#231B15' && o.pts.length === 2);
    assert.ok(seams.length >= 6, `rot=${rot} draws >=6 slat divider seams (got ${seams.length})`);
    const avgDx = seams.reduce((s, o) => s + Math.abs(o.pts[1].x - o.pts[0].x), 0) / seams.length;
    const avgDy = seams.reduce((s, o) => s + Math.abs(o.pts[1].y - o.pts[0].y), 0) / seams.length;
    slatSeams.push({ rot, avgDx, avgDy });
    if (rot % 2 === 0) {
      assert.ok(avgDx > avgDy * 3, `rot=${rot} slat seams are predominantly horizontal (dx=${avgDx.toFixed(1)}, dy=${avgDy.toFixed(1)})`);
    } else {
      assert.ok(avgDy > avgDx * 3, `rot=${rot} slat seams are predominantly vertical (dx=${avgDx.toFixed(1)}, dy=${avgDy.toFixed(1)})`);
    }

    // Verify Daily date text is rendered strictly upright at every rotation
    const dateTxt = c._ctx.ops.find((o) => o.op === 'fillText' && o.text.includes('DAILY'));
    assert.ok(dateTxt, `rot=${rot} renders DAILY date text`);
    assert.ok(Math.abs(dateTxt.mat[1]) < 1e-4 && Math.abs(dateTxt.mat[2]) < 1e-4, `rot=${rot} DAILY text is upright`);
    // Verify stage center sanity
    assert.ok(Math.abs(compassCenter.x - cxStage) < 120 && Math.abs(compassCenter.y - cyStage) < 140);
  }
});

test('W3-S3-07: paused 2.5D renderer blits clean cube-free trayBaseCanvas (preserving all props, 0 cubes), passes current rotation to veil, and invalidates on resize & art change', () => {
  const clock = createVirtualClock({ mode: CLOCK_MODES.DETERMINISTIC });
  const pool = createParticlePool({ clock, seed: 7 });
  const rig = createTrayRig({ clock, particles: pool, gridSize: 4, cubeSize: 71, veinIndices: [1, 10] });
  const { createCanvas, canvases } = makeRecordingCanvasFactory();
  const mainCanvas = createCanvas(960, 800);
  const tableArt = { naturalWidth: 1280, naturalHeight: 800, tag: 'desk' };
  const propSprites = {
    quartzCluster: { naturalWidth: 208, naturalHeight: 208, tag: 'quartz' },
    brassLoupe: { naturalWidth: 208, naturalHeight: 208, tag: 'loupe' },
    fieldJournal: { naturalWidth: 208, naturalHeight: 208, tag: 'journal' },
  };

  const renderer = createTrayRenderer({
    canvas: mainCanvas,
    createCanvas,
    rig,
    particles: pool,
    clock,
    width: 960,
    height: 800,
    outerPx: 500,
    gridSize: 4,
    dpr: 1,
    tableArtImage: tableArt,
    propSpriteImages: propSprites,
    faces: Array(16).fill('A'),
    veinIndices: [1, 10],
    dailyDateStr: '2026-12-22',
    seed: 7,
  });

  // Rotate 3 quarter turns (270 deg CW -> vertical slats, East pull!)
  rig.setMotionProfile('reduced');
  rig.rotate(1);
  rig.rotate(1);
  rig.rotate(1);
  assert.equal(rig.getRotation(), 3);

  mainCanvas._ctx.ops.length = 0;
  renderer.snapVeilClosed();
  const st = renderer.getRenderStats();
  assert.equal(st.veiled, true);
  assert.equal(st.lastFrameCubeDraws, 0, 'paused veil draws 0 cubes');
  assert.equal(st.veilRotation, 3, 'paused veil reports rotation=3 matching turned tray');

  // Verify mainCanvas blitted trayBaseCanvas (clean cube-free backdrop with all 3 props!) and NEVER copied itself
  const blits = mainCanvas._ctx.ops.filter((o) => o.op === 'drawImage');
  assert.ok(blits.some((b) => b.img === canvases[1]), 'paused frame reuses clean cube-free trayBaseCanvas');
  assert.equal(blits.some((b) => b.img === mainCanvas), false, 'paused frame never copies mainCanvas');

  // Verify slat seams drawn on mainCanvas are vertical (rot=3)
  const seams = mainCanvas._ctx.ops.filter((o) => o.op === 'stroke' && o.strokeStyle === '#231B15' && o.pts.length === 2);
  const avgDx = seams.reduce((s, o) => s + Math.abs(o.pts[1].x - o.pts[0].x), 0) / Math.max(1, seams.length);
  const avgDy = seams.reduce((s, o) => s + Math.abs(o.pts[1].y - o.pts[0].y), 0) / Math.max(1, seams.length);
  assert.ok(avgDy > avgDx * 3, `rot=3 paused veil has vertical slats (dx=${avgDx.toFixed(1)}, dy=${avgDy.toFixed(1)})`);

  // Invalidate cleanly on resize (compact portrait crop) & new tableArtImage
  const rebuildsBefore = st.atlasRebuilds;
  renderer.resize({ width: 320, height: 320, outerPx: 320, immediate: true });
  assert.equal(renderer.getRenderStats().atlasRebuilds, rebuildsBefore + 1, 'immediate resize while veiled invalidates trayBaseCanvas');
  assert.equal(renderer.getRenderStats().lastFrameCubeDraws, 0, 'resize while veiled still draws 0 cubes');

  const tableArt2 = { naturalWidth: 1280, naturalHeight: 800, tag: 'desk-v2' };
  renderer.setTableArtImage(tableArt2);
  assert.equal(renderer.getRenderStats().atlasRebuilds, rebuildsBefore + 2, 'art readiness while veiled invalidates trayBaseCanvas');
  assert.equal(renderer.getRenderStats().lastFrameCubeDraws, 0, 'art readiness while veiled still draws 0 cubes');

  renderer.destroy();
});

test('W3-S3-07: board3d.js keeps Daily lid nameplate upright across all 4 tray rotations via counter-rotated pivot', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  assert.ok(src.includes('veilDailyUprightPivot'), 'board3d.js defines veilDailyUprightPivot for upright Daily lid nameplate');
  assert.ok(
    /veilDailyUprightPivot\.rotation\.y\s*=\s*trayAngleRad/.test(src),
    'board3d.js counter-rotates veilDailyUprightPivot.rotation.y by trayAngleRad',
  );
});

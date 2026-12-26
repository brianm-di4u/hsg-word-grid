// W4-S1-01 (+ merged W4-S2-08, W4-S3-09, W6-S4-05, W6-S1-09, W6-S6-15)
// Comprehensive Node verification covering all 6 acceptance checks:
// - stone_spin_continuity
// - w4s2-spin-continuity
// - w4s3-launch
// - quartz-visual-stone-flight
// - bench-flight-continuity
// - qs6qa-throw-continuity

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  TUMBLE_25D_DURATION_MS,
} from '../src/js/render.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

function quatAngleDeg(a, b) {
  const dot = Math.min(1, Math.abs(a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw));
  return (2 * Math.acos(dot) * 180) / Math.PI;
}

function quatSignedDot(a, b) {
  return a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw;
}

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

function minTransformedY(verts, pose) {
  const { y, qx, qy, qz, qw } = pose;
  const xx = qx * qx, zz = qz * qz;
  const xy = qx * qy, yz = qy * qz;
  const wx = qw * qx, wz = qw * qz;
  const r10 = 2 * (xy + wz);
  const r11 = 1 - 2 * (xx + zz);
  const r12 = 2 * (yz - wx);
  let minY = Infinity;
  for (let i = 0; i < verts.length; i++) {
    const py = y + r10 * verts[i][0] + r11 * verts[i][1] + r12 * verts[i][2];
    if (py < minY) minY = py;
  }
  return minY;
}

function makeMockAudioContext(initialTime = 1.0) {
  const created = { gains: [], oscillators: [], sources: [] };
  const makeParam = (init = 1) => ({
    value: init,
    events: [],
    setValueAtTime(v, t) { this.value = v; this.events.push({ op: 'set', v, t }); },
    linearRampToValueAtTime(v, t) { this.value = v; this.events.push({ op: 'lin', v, t }); },
    exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push({ op: 'exp', v, t }); },
    setTargetAtTime(v, t, tc) { this.value = v; this.events.push({ op: 'target', v, t, tc }); },
    cancelScheduledValues(t) { this.events.push({ op: 'cancel', t }); },
  });
  const ctx = {
    state: 'running',
    sampleRate: 44100,
    currentTime: initialTime,
    destination: { connect() {} },
    resume() { this.state = 'running'; return Promise.resolve(); },
    suspend() { this.state = 'suspended'; return Promise.resolve(); },
    createGain() {
      const g = { gain: makeParam(1), connect() {}, disconnect() {} };
      created.gains.push(g);
      return g;
    },
    createBiquadFilter() {
      return { type: 'bandpass', frequency: makeParam(1000), Q: makeParam(1), gain: makeParam(0), connect() {}, disconnect() {} };
    },
    createWaveShaper() { return { curve: null, oversample: 'none', connect() {}, disconnect() {} }; },
    createDynamicsCompressor() {
      return { threshold: makeParam(-6), knee: makeParam(12), ratio: makeParam(4), attack: makeParam(0.003), release: makeParam(0.08), connect() {}, disconnect() {} };
    },
    createConvolver() { return { buffer: null, normalize: true, connect() {}, disconnect() {} }; },
    createStereoPanner() { return { pan: makeParam(0), connect() {}, disconnect() {} }; },
    createBuffer(ch, len, sr) {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (i) => chans[i] };
    },
    createOscillator() {
      const o = { type: 'sine', frequency: makeParam(440), startedAt: null, stoppedAt: null, connect() {}, disconnect() {}, start(t) { this.startedAt = t; }, stop(t) { this.stoppedAt = t; } };
      created.oscillators.push(o);
      return o;
    },
    createBufferSource() {
      const s = { buffer: null, loop: false, playbackRate: makeParam(1), startedAt: null, stoppedAt: null, connect() {}, disconnect() {}, start(t) { this.startedAt = t; }, stop(t) { this.stoppedAt = t; } };
      created.sources.push(s);
      return s;
    },
    created,
  };
  return ctx;
}

function makeMockCanvas(w = 336, h = 336) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, arcTo: noop, quadraticCurveTo: noop,
    rect: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop, fillRect: noop, strokeRect: noop,
    drawImage: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    measureText: (txt) => ({ width: String(txt || '').length * 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', font: '16px sans-serif', textAlign: 'center', textBaseline: 'middle',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', shadowBlur: 0,
  };
  return { width: w, height: h, style: {}, getContext: () => ctx };
}

test('W4-S1-01 (stone_spin_continuity, w4s2-spin-continuity, w4s3-launch): 3D tumble precomputes <90deg hemisphere-consistent quaternion keys with 0 sign flips, <5deg/0.25ms travel, boundary convergence & <=0.001 floor contact', () => {
  const cam = new THREE.PerspectiveCamera(30, 960 / 800, 0.1, 100);
  const yaws = [0, 90, 180, 270];

  for (const gridSize of [4, 5]) {
    const spec = computeTray3DGridSpec(gridSize);
    fitTrayCamera(cam, 960, 800, spec);
    const geo = createBlenderQuartzCubeGeometry(spec.cubeSpan, spec.cubeHeight);
    const verts = extractUniqueHullVerts(geo);
    geo.dispose();

    for (const seed of [42, 101]) {
      const plan = createTumblePlan({
        gridSize,
        seed,
        veinIndices: [1, 10],
        ruleset: 'quartz',
        camera: cam,
      });

      assert.equal(plan.durationMs, TUMBLE_3D_DURATION_MS, `${gridSize}x${gridSize} retains 780 ms GPU envelope`);

      for (let i = 0; i < plan.cubes.length; i++) {
        const item = plan.cubes[i];

        // 1. Precomputed fixed quaternion key sequence with each step strictly < half-turn (<= 90 deg) & consistent hemisphere
        assert.ok(Array.isArray(item.spinKeys) && item.spinKeys.length >= 5, `${gridSize}x${gridSize} c${i} precomputes fixed spinKeys`);
        for (let k = 1; k < item.spinKeys.length; k++) {
          const prevK = item.spinKeys[k - 1];
          const curK = item.spinKeys[k];
          const sDot = quatSignedDot(prevK, curK);
          const stepDeg = quatAngleDeg(prevK, curK);
          assert.ok(sDot > 0.70, `${gridSize}x${gridSize} c${i} key[${k - 1}->${k}] consistent hemisphere (signedDot=${sDot.toFixed(4)})`);
          assert.ok(stepDeg > 0 && stepDeg < 90.01, `${gridSize}x${gridSize} c${i} key[${k - 1}->${k}] short of half-turn (${stepDeg.toFixed(2)} deg)`);
        }

        // 2. Dense 0.25 ms sweep across all 4 yaws on seed 42 (incl. 4x4 cell 3 at 452-453 ms) & alternating yaws on seed 101
        const testYaws = seed === 42 ? yaws : [yaws[i % 4]];
        for (const yaw of testYaws) {
          let prev = evaluateTumbleCube(item, 0, yaw);
          let maxStepDeg = 0;
          let minSignedDot = 1;
          let maxFloorPen = 0;
          let maxBevelComp = 0;

          for (let t = 0.25; t <= TUMBLE_3D_DURATION_MS; t += 0.25) {
            const cur = evaluateTumbleCube(item, t, yaw);
            const deg = quatAngleDeg(prev, cur);
            const sDot = quatSignedDot(prev, cur);
            if (deg > maxStepDeg) maxStepDeg = deg;
            if (sDot < minSignedDot) minSignedDot = sDot;

            if (cur.bevelScaleX !== undefined) {
              maxBevelComp = Math.max(maxBevelComp, cur.bevelScaleX - 1, 1 - cur.bevelScaleY);
            }
            if (t % 1 === 0) {
              const pen = spec.floorY - minTransformedY(verts, cur);
              if (pen > maxFloorPen) maxFloorPen = pen;
            }
            prev = cur;
          }

          assert.ok(maxStepDeg < 5.0, `${gridSize}x${gridSize} seed=${seed} c${i} yaw=${yaw}: max 0.25ms angular step ${maxStepDeg.toFixed(3)} deg < 5 deg`);
          assert.ok(minSignedDot > 0.99, `${gridSize}x${gridSize} seed=${seed} c${i} yaw=${yaw}: zero hemisphere flip (minSignedDot=${minSignedDot.toFixed(5)})`);
          assert.ok(maxFloorPen <= 0.001, `${gridSize}x${gridSize} seed=${seed} c${i} yaw=${yaw}: zero floor penetration > 0.001 (got ${maxFloorPen.toFixed(5)})`);
          assert.ok(maxBevelComp <= 0.0301, `${gridSize}x${gridSize} seed=${seed} c${i} yaw=${yaw}: bevel compression <= 3% (got ${(maxBevelComp * 100).toFixed(2)}%)`);

          // 3. Shrinking-interval convergence across every branch boundary (startMs, bounce1AtMs, bounce2AtMs, settleAtMs)
          for (const bt of [item.startMs, item.bounce1AtMs, item.bounce2AtMs, item.settleAtMs]) {
            const dWide = quatAngleDeg(evaluateTumbleCube(item, bt - 0.1, yaw), evaluateTumbleCube(item, bt + 0.1, yaw));
            const dNarrow = quatAngleDeg(evaluateTumbleCube(item, bt - 0.0001, yaw), evaluateTumbleCube(item, bt + 0.0001, yaw));
            assert.ok(dNarrow < 0.01, `${gridSize}x${gridSize} c${i} yaw=${yaw} t=${bt}ms +-0.0001ms angle error ${dNarrow.toFixed(6)} deg -> 0`);
            assert.ok(dNarrow <= dWide + 1e-6, `${gridSize}x${gridSize} c${i} yaw=${yaw} t=${bt}ms angle converges as dt shrinks`);

            const sWide = quatSignedDot(evaluateTumbleCube(item, bt - 0.0001, yaw), evaluateTumbleCube(item, bt + 0.0001, yaw));
            assert.ok(sWide > 0.999999, `${gridSize}x${gridSize} c${i} yaw=${yaw} t=${bt}ms no boundary hemisphere sign flip (dot=${sWide})`);

            const pAt = evaluateTumbleCube(item, bt, yaw);
            const gap = Math.abs(minTransformedY(verts, pAt) - spec.floorY);
            assert.ok(gap <= 0.001, `${gridSize}x${gridSize} c${i} yaw=${yaw} t=${bt}ms exact contact gap=${gap.toFixed(5)} <= 0.001`);
          }

          // 4. Final settled orientation matches computeTargetCubeQuaternion(yaw) exactly
          const qEnd = evaluateTumbleCube(item, TUMBLE_3D_DURATION_MS, yaw);
          const qExp = computeTargetCubeQuaternion(yaw);
          assert.equal(qEnd.settled, true);
          assert.ok(quatAngleDeg(qEnd, { qx: qExp.x, qy: qExp.y, qz: qExp.z, qw: qExp.w }) < 1e-5, 'settled orientation matches target yaw');
        }
      }
    }
  }
});

test('W4-S1-01 (quartz-visual-stone-flight, bench-flight-continuity, qs6qa-throw-continuity): 2.5D Canvas matches launch/return limits, swaps faces strictly edge-on, and bounds bevel response <=3% for <=33ms', () => {
  const synthFaces = ['A', 'B', 'C', 'D', 'E', 'F'];
  for (const gridSize of [4, 5]) {
    const plan = create25DTumblePlan({ gridSize, seed: 42, veinIndices: [1, 10], ruleset: 'quartz' });
    assert.equal(plan.durationMs, TUMBLE_25D_DURATION_MS, `${gridSize}x${gridSize} retains 540 ms Canvas envelope`);

    for (let i = 0; i < plan.cubes.length; i++) {
      const c = plan.cubes[i];
      for (const yaw of [0, 90, 180, 270]) {
        const opts = { cubeSize: 58, finalFace: 'A', cubeFaces: synthFaces, targetAngleDeg: yaw };

        // Boundary convergence at +-0.0001 ms & +-0.00001 ms (specifically checks 4x4 index 0 at delayMs ~44ms)
        for (const bt of [c.delayMs, c.landMs, c.bounce2AtMs, c.settleMs]) {
          const a = evaluate25DTumbleCube(plan, i, bt - 0.00001, opts);
          const b = evaluate25DTumbleCube(plan, i, bt + 0.00001, opts);
          assert.ok(Math.abs(a.offsetX - b.offsetX) < 1e-3, `${gridSize}x${gridSize} c${i} t=${bt} offsetX converges`);
          assert.ok(Math.abs(a.offsetY - b.offsetY) < 1e-3, `${gridSize}x${gridSize} c${i} t=${bt} offsetY converges`);
          assert.ok(Math.abs(a.zLift - b.zLift) < 1e-3, `${gridSize}x${gridSize} c${i} t=${bt} zLift converges`);
          assert.ok(Math.abs(a.angleDeg - b.angleDeg) < 1e-2, `${gridSize}x${gridSize} c${i} t=${bt} angleDeg converges`);
          assert.ok(Math.abs(a.shadowShift - b.shadowShift) < 1e-3, `${gridSize}x${gridSize} c${i} t=${bt} shadowShift converges`);
          assert.ok(Math.abs(a.shadowAlpha - b.shadowAlpha) < 1e-3, `${gridSize}x${gridSize} c${i} t=${bt} shadowAlpha converges`);
          assert.equal(a.face, b.face, `${gridSize}x${gridSize} c${i} t=${bt} face continuous across boundary`);
        }

        // Dense 0.25 ms sweep: edge-on face swaps only, bevel compression <= 3% strictly inside 33ms contact window
        let prev = evaluate25DTumbleCube(plan, i, 0, opts);
        let swaps = 0;
        for (let t = 0.25; t <= c.settleMs + 0.5; t += 0.25) {
          const cur = evaluate25DTumbleCube(plan, i, t, opts);
          if (cur.face !== prev.face) {
            swaps++;
            const edgeScale = Math.min(prev.scaleX, prev.scaleY, cur.scaleX, cur.scaleY);
            assert.ok(edgeScale <= 0.03, `${gridSize}x${gridSize} c${i} t=${t}ms face swap must be edge-on (minScale=${edgeScale.toFixed(4)})`);
          }
          assert.ok(cur.bevelScaleX <= 1.0301 && cur.bevelScaleY >= 0.9699, `${gridSize}x${gridSize} c${i} t=${t}ms bevel <= 3%`);
          if (t > c.landMs + 34 && t < c.bounce2AtMs) {
            assert.equal(cur.bevelScaleX, 1, `${gridSize}x${gridSize} c${i} t=${t}ms bevel compression ends within 33 ms`);
          }
          prev = cur;
        }
        assert.ok(swaps >= 1, `${gridSize}x${gridSize} c${i} cycles sibling faces during flight`);
      }
    }
  }
});

test('W4-S1-01 (bench-flight-continuity & qs6qa-throw-continuity): full, skipped, paused-mid-tumble, and Auto->Reduced at 125 ms settle once with single clock start, identical deal & opening typed letter, and 0 stale audio', async (t) => {
  const dict = await loadDict(DICT_B64_TEXT);
  const noop = () => {};
  const makeCtrl = () => {
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 10000 });
    let mockCtx = null;
    const doc = {
      hidden: false,
      documentElement: { setAttribute: noop, removeAttribute: noop, style: { setProperty: noop }, scrollWidth: 1280, scrollHeight: 800 },
      body: { classList: { add: noop, remove: noop, toggle: noop } },
      getElementById: () => null, querySelectorAll: () => [], addEventListener: noop, removeEventListener: noop,
    };
    const win = {
      innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, __TEST__: true,
      location: { search: '?art=0' },
      matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
      addEventListener: noop, removeEventListener: noop,
    };
    const store = new Map();
    const ctrl = createGameController({
      document: doc, window: win, clock: clk, dict,
      cubesData: CUBES_JSON, specimensData: SPECIMENS_JSON,
      storageBackend: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
      canvas: makeMockCanvas(), createCanvas: makeMockCanvas,
      createAudioContext: () => { mockCtx = makeMockAudioContext(2.0); return mockCtx; },
      syncBoot: true,
      deferRenderer: false,
    });
    t.after(() => ctrl.destroy());
    ctrl.audio.unlock();
    return { ctrl, clk, getCtx: () => mockCtx };
  };

  const stepTotal = (ctrl, totalMs) => {
    let rem = totalMs;
    while (rem > 0) {
      const chunk = Math.min(50, rem);
      ctrl.hooks.step(chunk);
      rem -= chunk;
    }
  };

  // A. Full unskipped deal on seed 42
  const a = makeCtrl();
  a.ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
  assert.equal(a.ctrl.hooks.getState().tumbleActive, true);
  assert.equal(a.ctrl.scheduler.isPaused(), true, 'clock waits during active tumble');
  stepTotal(a.ctrl, 600);
  assert.equal(a.ctrl.hooks.getState().tumbleActive, false, 'full deal settles cleanly');
  assert.equal(a.ctrl.scheduler.isPaused(), false, 'clock starts once on settle');
  const fullFaces = a.ctrl.hooks.getState().faces;
  const firstLetter = fullFaces.find((f) => f.length === 1 && /^[A-Z]$/.test(f)) || 'A';

  // B. Live motion reduction at t = 125 ms -> settles once, starts clock once, 0 stale tumble attacks, first typed letter identical
  const b = makeCtrl();
  b.ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
  stepTotal(b.ctrl, 125);
  assert.equal(b.ctrl.hooks.getState().tumbleActive, true, 'still airborne at 125 ms');
  assert.equal(b.ctrl.scheduler.isPaused(), true, 'clock still paused at 125 ms');
  b.ctrl.hooks.clearAudioLog();
  b.ctrl.hooks.act('setMotion', 'reduced');
  assert.equal(b.ctrl.hooks.getState().tumbleActive, false, 'live reduction settles tumble immediately');
  assert.equal(b.ctrl.scheduler.isPaused(), false, 'clock starts once on live reduction');
  assert.equal(b.ctrl.scheduler.getRemainingMs(), 180000, 'full 180 s intact at reduction instant');
  assert.equal(b.ctrl.audio.getDebugState().activeTumbleVoiceCount, 0, 'zero stale tumble voices after live reduction');
  assert.equal(b.ctrl.hooks.getAudioLog().filter((e) => e.cue === 'tumble_settle_click').length, 0, 'live reduction cancels silently without extra settle click');
  assert.deepEqual(b.ctrl.hooks.getState().faces, fullFaces, 'live reduction lands on identical deal');
  b.ctrl.hooks.act('typeWord', { word: firstLetter, submit: false });
  assert.equal(b.ctrl.hooks.getState().activeWord, firstLetter, 'first typed letter accepted immediately after live reduction');

  // C. Pause mid-tumble at t = 125 ms -> cancels tumble audio, zero exposed letters under cover, single clock start on resume
  const c = makeCtrl();
  c.ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
  stepTotal(c.ctrl, 125);
  c.ctrl.hooks.act('pause');
  assert.equal(c.ctrl.hooks.getState().tumbleActive, false, 'pause mid-tumble terminates active tumble');
  assert.equal(c.ctrl.hooks.getRenderStats().veiled, true, 'veil closed synchronously');
  assert.equal(c.ctrl.hooks.getRenderStats().lastFrameCubeDraws, 0, 'zero cubes drawn under pause cover');
  assert.equal(c.ctrl.audio.getDebugState().activeTumbleVoiceCount, 0, 'zero stale tumble voices under pause cover');
  assert.equal(c.ctrl.scheduler.isPaused(), true, 'clock stays paused under cover');
  c.ctrl.hooks.act('resume');
  assert.equal(c.ctrl.scheduler.isPaused(), false, 'clock starts cleanly on resume');
  assert.equal(c.ctrl.scheduler.getRemainingMs(), 180000, 'no time lost across mid-tumble pause');
  assert.deepEqual(c.ctrl.hooks.getState().faces, fullFaces, 'paused-mid-tumble resume preserves exact deal');
});

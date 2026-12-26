// W4-S5-07 (+ merged W4-S1-09, W4-S4-10, W6-S5-04)
// Node verification covering all 5 acceptance checks:
// - porch-pocket-contact
// - stone_impact_sound
// - qs_adsr_landing_sync
// - qs_adsr_materials_and_cost (contracted plan/budget invariants)
// - qs5-tumble-contact

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import '../src/js/pieces-mesh.js';
import { THREE } from '../src/js/three-lib.js';
import {
  computeTray3DGridSpec,
  createTumblePlan,
  fitTrayCamera,
} from '../src/js/board3d.js';
import { create25DTumblePlan } from '../src/js/render.js';
import { createAudioGraph, playCueOnGraph } from '../src/js/audio.js';
import { CLOCK_MODES, createVirtualClock } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';
import { createGameController } from '../src/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT_B64_TEXT = fs.readFileSync(path.join(ROOT, 'data/dict.b64.txt'), 'utf8').trim();
const CUBES_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cubes.json'), 'utf8'));
const SPECIMENS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/specimens.json'), 'utf8'));

function makeMockAudioContext(initialTime = 1.0) {
  const created = { gains: [], oscillators: [], sources: [], panners: [] };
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
    createStereoPanner() {
      const p = { pan: makeParam(0), connect() {}, disconnect() {} };
      created.panners.push(p);
      return p;
    },
    createBuffer(ch, len, sr) {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: (i) => chans[i] };
    },
    createOscillator() {
      const o = {
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null,
        stoppedAt: null,
        _panner: null,
        connect(dest) { if (dest && dest.pan) this._panner = dest; },
        disconnect() {},
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
      created.oscillators.push(o);
      return o;
    },
    createBufferSource() {
      const s = {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        startedAt: null,
        stoppedAt: null,
        connect() {},
        disconnect() {},
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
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

test('W4-S5-07 (porch-pocket-contact & qs_adsr_landing_sync): 3D and 2.5D plans export <=8 primary groups & <=6 real rebound groups preserving exact endpoints, cell positions, pan and energy', () => {
  const cam = new THREE.PerspectiveCamera(30, 960 / 800, 0.1, 100);

  for (const gridSize of [4, 5]) {
    const spec = computeTray3DGridSpec(gridSize);
    fitTrayCamera(cam, 960, 800, spec);

    for (const seed of [42, 7, 101, 2026]) {
      const plan3d = createTumblePlan({ gridSize, seed, veinIndices: [1, 10], ruleset: 'quartz', camera: cam });
      const plan25 = create25DTumblePlan({ gridSize, seed, veinIndices: [1, 10], ruleset: 'quartz' });

      for (const [kind, plan] of [['3D', plan3d], ['2.5D', plan25]]) {
        assert.ok(Array.isArray(plan.primaryContacts), `${kind} ${gridSize}x${gridSize} seed=${seed} exposes primaryContacts`);
        assert.ok(Array.isArray(plan.reboundContacts), `${kind} ${gridSize}x${gridSize} seed=${seed} exposes reboundContacts`);
        assert.ok(plan.primaryContacts.length >= 1 && plan.primaryContacts.length <= 8, `${kind} primaryContacts <= 8`);
        assert.ok(plan.reboundContacts.length >= 1 && plan.reboundContacts.length <= 6, `${kind} reboundContacts <= 6`);

        const trueMinFirst = Math.min(...plan.cubes.map((c) => c.landMs));
        const trueMaxFirst = Math.max(...plan.cubes.map((c) => c.landMs));
        const trueMinReb = Math.min(...plan.cubes.map((c) => c.bounce2AtMs));
        const trueMaxReb = Math.max(...plan.cubes.map((c) => c.bounce2AtMs));

        assert.equal(plan.firstContactMs, trueMinFirst, `${kind} preserves exact earliest first contact`);
        assert.equal(plan.lastFirstContactMs, trueMaxFirst, `${kind} preserves exact latest first contact`);
        assert.equal(plan.earliestReboundMs, trueMinReb, `${kind} preserves exact earliest real return`);
        assert.equal(plan.primaryContacts[0].timeMs, trueMinFirst, `${kind} primaryContacts[0] is exact earliest first-touch`);
        assert.equal(plan.primaryContacts[plan.primaryContacts.length - 1].timeMs, trueMaxFirst, `${kind} primaryContacts[last] is exact latest first-touch`);
        assert.equal(plan.landingTimestampsMs[0], trueMinFirst);
        assert.equal(plan.landingTimestampsMs[plan.landingTimestampsMs.length - 1], trueMaxFirst);

        // Every cube belongs to a primary group whose time is within <= 15 ms of the cube's actual contact
        const covered = new Set();
        for (let k = 0; k < plan.primaryContacts.length; k++) {
          const g = plan.primaryContacts[k];
          if (k > 0) assert.ok(g.timeMs >= plan.primaryContacts[k - 1].timeMs, `${kind} primaryContacts monotonic`);
          assert.ok(Number.isInteger(g.cellIndex) && g.cellIndex >= 0 && g.cellIndex < gridSize * gridSize);
          assert.ok(Array.isArray(g.cells) && g.cells.length >= 1);
          assert.ok(Number.isFinite(g.normX) && g.normX >= -1 && g.normX <= 1);
          assert.ok(Number.isFinite(g.normY) && g.normY >= -1 && g.normY <= 1);
          assert.ok(Number.isFinite(g.pan) && g.pan >= -0.55 && g.pan <= 0.55);
          assert.ok(Number.isFinite(g.energy) && g.energy >= 0.4 && g.energy <= 1.0);
          assert.ok(Number.isFinite(g.reboundMs) && g.reboundMs > g.timeMs);
          for (const cid of g.cells) {
            covered.add(cid);
            assert.ok(
              Math.abs(plan.cubes[cid].landMs - g.timeMs) <= 15,
              `${kind} ${gridSize}x${gridSize} seed=${seed} cube ${cid} land=${plan.cubes[cid].landMs}ms within 15ms of group ${g.timeMs}ms`,
            );
          }
        }
        assert.equal(covered.size, gridSize * gridSize, `${kind} all cells accounted for in primary contact groups`);

        // Rebound groups strictly at real returns (never preceding earliestReboundMs!)
        assert.equal(plan.reboundContacts[0].timeMs, trueMinReb, `${kind} reboundContacts[0] matches earliest real return`);
        assert.equal(plan.reboundContacts[plan.reboundContacts.length - 1].timeMs, trueMaxReb, `${kind} reboundContacts[last] matches latest real return`);
        for (const r of plan.reboundContacts) {
          assert.ok(r.timeMs >= trueMinReb, `${kind} rebound ${r.timeMs}ms >= earliestReboundMs ${trueMinReb}ms`);
          assert.ok(Number.isFinite(r.energy) && r.energy > 0 && r.energy <= 0.65);
        }
      }
    }
  }
});

test('W4-S5-07 (stone_impact_sound & qs5-tumble-contact): audio tray_tumble binds attacks strictly to primary/rebound contacts within <=15ms, pans by visible rotated strike, preserves endpoints >8, and anchors Quartz chime at last+60ms', () => {
  const cam = new THREE.PerspectiveCamera(30, 960 / 800, 0.1, 100);
  const spec4 = computeTray3DGridSpec(4);
  fitTrayCamera(cam, 960, 800, spec4);
  const plan3d = createTumblePlan({ gridSize: 4, seed: 42, veinIndices: [1, 10], ruleset: 'quartz', camera: cam });
  const plan25 = create25DTumblePlan({ gridSize: 5, seed: 42, veinIndices: [1, 10], ruleset: 'quartz' });

  for (const [label, plan] of [['3D 4x4', plan3d], ['2.5D 5x5', plan25]]) {
    const t0 = 1.0;
    const ctx0 = makeMockAudioContext(t0);
    const graph0 = createAudioGraph(ctx0, { seed: 42 });
    const res0 = playCueOnGraph(ctx0, graph0, 'tray_tumble', t0, {
      primaryContacts: plan.primaryContacts,
      reboundContacts: plan.reboundContacts,
      landingTimestampsMs: plan.landingTimestampsMs,
      bounce2TimestampsMs: plan.bounce2TimestampsMs,
      rotation: 0,
      gridSize: plan.gridSize,
      ruleset: 'quartz',
      seed: 42,
    });

    assert.equal(res0.maxLandingMs, plan.lastFirstContactMs, `${label} maxLandingMs equals true lastFirstContactMs`);
    assert.equal(res0.veinChimeDelayMs, plan.lastFirstContactMs + 60, `${label} Quartz chime at true lastFirstContactMs + 60ms`);
    assert.ok(Array.isArray(res0.primaryContacts) && res0.primaryContacts.length === plan.primaryContacts.length);
    assert.ok(Array.isArray(res0.reboundContacts) && res0.reboundContacts.length === plan.reboundContacts.length);

    // Every audio source started at or after firstContactMs must align within <= 15 ms of a real primary or rebound contact
    // (or the single Quartz vein chime at lastFirstContactMs + 60 ms) — ZERO unaligned synthetic clacks or pre-return rebounds!
    const validTimesMs = [
      ...plan.primaryContacts.map((c) => c.timeMs),
      ...plan.reboundContacts.map((r) => r.timeMs),
      plan.lastFirstContactMs + 60,
    ];
    const postFirstSources = ctx0.created.sources.filter((s) => s.startedAt >= t0 + (plan.firstContactMs - 5) / 1000);
    assert.ok(postFirstSources.length >= plan.primaryContacts.length * 2, `${label} primary & rebound hits scheduled`);
    for (const s of postFirstSources) {
      const onsetMs = (s.startedAt - t0) * 1000;
      const minDelta = Math.min(...validTimesMs.map((vt) => Math.abs(onsetMs - vt)));
      assert.ok(
        minDelta <= 15,
        `${label} source at +${onsetMs.toFixed(1)}ms must match real contact within 15ms (closest=${minDelta.toFixed(1)}ms)`,
      );
    }

    // Verify pan follows visible strike position across tray rotations (rot=2 mirrors rot=0 pan exactly!)
    const ctx2 = makeMockAudioContext(t0);
    const graph2 = createAudioGraph(ctx2, { seed: 42 });
    const res2 = playCueOnGraph(ctx2, graph2, 'tray_tumble', t0, {
      primaryContacts: plan.primaryContacts,
      reboundContacts: plan.reboundContacts,
      rotation: 2,
      gridSize: plan.gridSize,
      ruleset: 'quartz',
      seed: 42,
    });
    for (let k = 0; k < res0.primaryContacts.length; k++) {
      assert.ok(
        Math.abs(res0.primaryContacts[k].pan + res2.primaryContacts[k].pan) < 1e-4,
        `${label} rot=2 pan (${res2.primaryContacts[k].pan.toFixed(3)}) mirrors rot=0 pan (${res0.primaryContacts[k].pan.toFixed(3)})`,
      );
    }

    // Verify Pure Classic omits Quartz vein chime
    const ctxCl = makeMockAudioContext(t0);
    const graphCl = createAudioGraph(ctxCl, { seed: 42 });
    const resCl = playCueOnGraph(ctxCl, graphCl, 'tray_tumble', t0, {
      primaryContacts: plan.primaryContacts,
      reboundContacts: plan.reboundContacts,
      rotation: 0,
      gridSize: plan.gridSize,
      ruleset: 'classic',
      seed: 42,
    });
    const chimeAt = t0 + (plan.lastFirstContactMs + 60) / 1000;
    const classicChimes = ctxCl.created.oscillators.filter((o) => Math.abs(o.startedAt - chimeAt) < 0.003);
    assert.equal(classicChimes.length, 0, `${label} Classic omits Quartz vein chime`);
    assert.equal(resCl.veinChimeDelayMs, 0, `${label} Classic reports veinChimeDelayMs === 0`);
  }

  // Legacy >8 landingTimestampsMs input MUST still retain earliest AND latest endpoint (never truncate the last landing!)
  const raw16 = [350, 355, 360, 365, 370, 375, 380, 385, 395, 405, 415, 425, 435, 445, 455, 475];
  const ctxLegacy = makeMockAudioContext(1.0);
  const graphLegacy = createAudioGraph(ctxLegacy, { seed: 7 });
  const resLegacy = playCueOnGraph(ctxLegacy, graphLegacy, 'tray_tumble', 1.0, {
    landingTimestampsMs: raw16,
    ruleset: 'quartz',
    seed: 7,
  });
  assert.equal(resLegacy.primaryContacts.length, 8, 'caps >8 legacy timestamps to 8');
  assert.equal(resLegacy.firstLandingMs, 350, 'retains earliest legacy endpoint');
  assert.equal(resLegacy.maxLandingMs, 475, 'retains latest legacy endpoint (not truncated at 385)');
  assert.equal(resLegacy.veinChimeDelayMs, 535, 'vein chime anchored to true 475 + 60 = 535ms');
});

test('W4-S5-07 (stone_impact_sound & porch-pocket-contact): muted skip retains identical settled pose with 0 audio and controller wires primaryContacts/reboundContacts to tray_tumble', async (t) => {
  const dict = await loadDict(DICT_B64_TEXT);
  const noop = () => {};
  const makeCtrl = () => {
    const clk = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC, initialNowMs: 8000 });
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
      createAudioContext: () => makeMockAudioContext(2.0),
      syncBoot: true,
      deferRenderer: false,
    });
    t.after(() => ctrl.destroy());
    ctrl.audio.unlock();
    return ctrl;
  };

  // Audible Quartz run
  const c1 = makeCtrl();
  c1.hooks.clearAudioLog();
  c1.hooks.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 42 });
  const log1 = c1.hooks.getAudioLog().find((e) => e.cue === 'tray_tumble');
  assert.ok(log1 && Array.isArray(log1.meta?.primaryContacts) && log1.meta.primaryContacts.length <= 8, 'controller forwards primaryContacts to tray_tumble');
  assert.ok(Array.isArray(log1.meta?.reboundContacts) && log1.meta.reboundContacts.length >= 1, 'controller forwards reboundContacts to tray_tumble');
  assert.equal(log1.meta.veinChimeDelayMs, log1.meta.maxLandingMs + 60);
  c1.hooks.act('skipTumble');
  const audibleFaces = c1.hooks.getState().faces;

  // Muted run -> identical final deal & zero audible settle click
  const c2 = makeCtrl();
  c2.audio.setMuted(true);
  c2.hooks.clearAudioLog();
  c2.hooks.act('startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 42 });
  c2.hooks.act('skipTumble');
  assert.deepEqual(c2.hooks.getState().faces, audibleFaces, 'muted deal lands on identical final faces');
  assert.equal(c2.hooks.getAudioLog().filter((e) => e.cue === 'tumble_settle_click' && e.gain > 0).length, 0, 'muted skip emits 0 audible settle click');
});

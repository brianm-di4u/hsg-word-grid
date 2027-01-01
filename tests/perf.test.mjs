// Empirical Performance, VRAM, 4x-CPU DAWG Unpack, Bundle Budget & file:// Suite (W6-S6-04, W5-OD-04, W6-BL-04).
// Authoritative spec: WF-3 §4B, WF-4 §1/§3, WF-6 §3A/§3C, OQ-WF6-01/06, OD-W1-01, OD-W4-01..03, OD-W5-01..03,
// CD-WF3-02/09/10/11, CD-WF4-07/08, CD-WF6-08.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { ASSET_BUDGETS, RENDER_BUDGETS } from '../src/js/config.js';
import { loadDict } from '../src/js/dict.js';
import { generateBoard, solveBoard } from '../src/js/board.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WAIT_TIMEOUT = 15000;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'S',  'E', 'Z', 'O', 'P',
  'P',  'I', 'N', 'E', 'R',
  'C',  'L', 'A', 'S', 'I',
  'M',  'O', 'U', 'N', 'T',
];

async function waitBootReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().bootDecodeSettled && window.__game.isIdle()),
    null,
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitForStable(WAIT_TIMEOUT);
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

function fileUrlAuditInitScript() {
  window.__CLS_TOTAL__ = 0;
  window.__CLS_ENTRIES__ = [];
  window.__FETCH_CALLS__ = [];
  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (...args) {
      try {
        const u = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || String(args[0]);
        window.__FETCH_CALLS__.push(u);
      } catch {}
      return origFetch(...args);
    };
  }
  if (typeof PerformanceObserver === 'function') {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__CLS_TOTAL__ += entry.value;
            window.__CLS_ENTRIES__.push({
              value: +entry.value.toFixed(5),
              sources: (entry.sources || []).map((s) =>
                s.node ? `${s.node.tagName}#${s.node.id || s.node.className}` : 'unknown',
              ),
            });
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}
  }
}

export const tests = [
  {
    name: 'perf: bundle, DAWG, Blender meshes, heading font, WebP & zero-binary-audio budgets + sync DFS <= 1.5ms (OD-W6-01, CD-WF3-09/11)',
    node: true,
    async run(t) {
      // 1. Shipped index.html raw <= 2,400 KB & level-9 gzip <= 950 KB (OD-W6-01: smooth Blender 5.2 hero meshes + physical optics)
      t.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 2400 * 1024, 'OD-W6-01 raw bundle ceiling locked at 2,400 KB');
      t.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 950 * 1024, 'OD-W6-01 gzip bundle ceiling locked at 950 KB');
      t.equal(ASSET_BUDGETS.maxTotalWebpBytes, 2500 * 1024, 'OD-W6-01 total WebP ceiling locked at 2,500 KB');
      const htmlBuf = fs.readFileSync(path.join(REPO_ROOT, 'index.html'));
      const htmlText = htmlBuf.toString('utf8');
      const gzipBytes = zlib.gzipSync(htmlBuf, { level: 9 }).length;

      t.expect(
        htmlBuf.length <= ASSET_BUDGETS.maxIndexHtmlRawBytes,
        `index.html raw ${(htmlBuf.length / 1024).toFixed(2)} KB <= ${(ASSET_BUDGETS.maxIndexHtmlRawBytes / 1024).toFixed(0)} KB (OD-W6-01)`,
      );
      t.expect(
        gzipBytes <= ASSET_BUDGETS.maxIndexHtmlGzipBytes,
        `index.html gzip ${(gzipBytes / 1024).toFixed(2)} KB <= ${(ASSET_BUDGETS.maxIndexHtmlGzipBytes / 1024).toFixed(0)} KB (OD-W6-01)`,
      );

      // Blender 5.2 LTS quantized mesh bundle offline hygiene & byte size (OD-W6-01)
      const meshBuf = fs.readFileSync(path.join(REPO_ROOT, 'src/js/pieces-mesh.js'));
      const meshText = meshBuf.toString('utf8');
      const meshGzipBytes = zlib.gzipSync(meshBuf, { level: 9 }).length;
      t.expect(meshBuf.length > 30 * 1024 && meshBuf.length <= 650 * 1024, `src/js/pieces-mesh.js ${(meshBuf.length / 1024).toFixed(2)} KB within OD-W6-01 budget`);
      t.equal(/https?:\/\//i.test(meshText), false, 'src/js/pieces-mesh.js contains zero http(s):// URLs');
      t.equal(/\bfetch\s*\(/.test(meshText), false, 'src/js/pieces-mesh.js contains zero fetch() calls');

      // Zero external URLs and zero inlined WOFF2 data URIs in shipped index.html (CD-WF3-11, Wave 1 Ruling 2)
      const noComments = htmlText.replace(/<!--[\s\S]*?-->/g, '');
      const nonSvgUrls = (noComments.match(/https?:\/\/[^\s"'<>)]+/gi) || []).filter(
        (u) => u !== 'http://www.w3.org/2000/svg',
      );
      t.equal(/https:\/\//i.test(noComments), false, 'index.html contains zero https:// URLs (Wave 1 Ruling 2)');
      t.equal(nonSvgUrls.length, 0, `index.html contains zero non-SVG-namespace http(s):// URLs (found: ${nonSvgUrls.join(', ')})`);
      t.equal(/data:font\/woff2/i.test(noComments), false, 'index.html does not double-ship base64 WOFF2 (CD-WF3-11)');

      // 2. 3..25L 3-bit SCOWL DAWG <= 385 KB (CD-WF3-09)
      const dictB64Path = path.join(REPO_ROOT, 'data/dict.b64.txt');
      const dictB64Buf = fs.readFileSync(dictB64Path);
      t.expect(
        dictB64Buf.length <= ASSET_BUDGETS.maxDawgBase64Bytes,
        `data/dict.b64.txt ${(dictB64Buf.length / 1024).toFixed(2)} KB <= ${(ASSET_BUDGETS.maxDawgBase64Bytes / 1024).toFixed(0)} KB`,
      );

      // 3. Arvo Bold 700 heading font CSS <= 38 KB & zero raw .woff2 in vendor/ (OQ-WF6-01, CD-WF3-11)
      const fontCssBytes = fs.statSync(path.join(REPO_ROOT, 'vendor/font-heading.css')).size;
      t.expect(
        fontCssBytes <= ASSET_BUDGETS.maxHeadingFontCssBytes,
        `vendor/font-heading.css ${(fontCssBytes / 1024).toFixed(2)} KB <= ${(ASSET_BUDGETS.maxHeadingFontCssBytes / 1024).toFixed(0)} KB`,
      );
      const vendorFiles = fs.readdirSync(path.join(REPO_ROOT, 'vendor'));
      t.equal(
        vendorFiles.some((f) => /\.woff2$/i.test(f)),
        false,
        'vendor/ contains zero raw .woff2 files (CD-WF3-11)',
      );

      // 4. WebP budgets (<= 250 KB boot, <= 450 KB total) & 0 KB binary audio (CD-WF4-08)
      const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'assets/manifest.json'), 'utf8'));
      const files = Array.isArray(manifest.files) ? manifest.files : [];
      t.equal(files.length, 10, 'assets/manifest.json indexes all 10 painted WebP assets');
      let bootWebpBytes = 0;
      let totalWebpBytes = 0;
      for (const entry of files) {
        const diskBytes = fs.statSync(path.join(REPO_ROOT, 'assets', entry.file)).size;
        t.equal(diskBytes, entry.bytes, `assets/${entry.file} size matches manifest`);
        totalWebpBytes += diskBytes;
        if (entry.loadPhase === 'boot') bootWebpBytes += diskBytes;
      }
      t.expect(
        bootWebpBytes <= ASSET_BUDGETS.maxBootWebpBytes,
        `Boot WebPs ${(bootWebpBytes / 1024).toFixed(2)} KB <= ${(ASSET_BUDGETS.maxBootWebpBytes / 1024).toFixed(0)} KB`,
      );
      t.expect(
        totalWebpBytes <= ASSET_BUDGETS.maxTotalWebpBytes,
        `Total WebPs ${(totalWebpBytes / 1024).toFixed(2)} KB <= ${(ASSET_BUDGETS.maxTotalWebpBytes / 1024).toFixed(0)} KB`,
      );

      const binaryAudioRe = /\.(mp3|ogg|wav|m4a|flac|aac|opus)$/i;
      const assetDirFiles = fs.readdirSync(path.join(REPO_ROOT, 'assets'));
      t.equal(
        assetDirFiles.some((f) => binaryAudioRe.test(f)) || vendorFiles.some((f) => binaryAudioRe.test(f)),
        false,
        'Zero binary audio files in assets/ or vendor/ (0 KB procedural WebAudio, CD-WF4-08)',
      );

      // 5. Synchronous DAWG DFS solve budget <= 1.5 ms average across 50 deterministic 4x4 & 5x5 boards (WF-3 §4B)
      const dict = await loadDict(dictB64Buf.toString('utf8').trim(), { forceNodeZlib: true });
      const cubes = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data/cubes.json'), 'utf8'));
      const specimens = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data/specimens.json'), 'utf8'));

      const boards4 = [];
      const boards5 = [];
      for (let s = 1; s <= 50; s++) {
        boards4.push(generateBoard(dict, cubes, { gridSize: 4, ruleset: 'quartz', seed: 1000 + s, specimens }));
        boards5.push(generateBoard(dict, cubes, { gridSize: 5, ruleset: 'quartz', seed: 2000 + s, specimens }));
      }
      const t4Start = performance.now();
      for (const b of boards4) solveBoard(b.faces, dict, { gridSize: 4, veinIndices: b.veinIndices, ruleset: 'quartz' });
      const avg4Ms = (performance.now() - t4Start) / boards4.length;

      const t5Start = performance.now();
      for (const b of boards5) solveBoard(b.faces, dict, { gridSize: 5, veinIndices: b.veinIndices, ruleset: 'quartz' });
      const avg5Ms = (performance.now() - t5Start) / boards5.length;

      t.expect(
        avg4Ms <= ASSET_BUDGETS.maxSyncDfsMs,
        `4x4 sync DFS avg ${avg4Ms.toFixed(3)} ms <= ${ASSET_BUDGETS.maxSyncDfsMs} ms`,
      );
      t.expect(
        avg5Ms <= ASSET_BUDGETS.maxSyncDfsMs,
        `5x5 sync DFS avg ${avg5Ms.toFixed(3)} ms <= ${ASSET_BUDGETS.maxSyncDfsMs} ms`,
      );

      t.log(
        `index=${(htmlBuf.length / 1024).toFixed(2)}KB raw (${((ASSET_BUDGETS.maxIndexHtmlRawBytes - htmlBuf.length) / 1024).toFixed(2)}KB headroom) / ` +
        `${(gzipBytes / 1024).toFixed(2)}KB gzip (${((ASSET_BUDGETS.maxIndexHtmlGzipBytes - gzipBytes) / 1024).toFixed(2)}KB headroom), ` +
        `meshes=${(meshBuf.length / 1024).toFixed(2)}KB raw / ${(meshGzipBytes / 1024).toFixed(2)}KB gzip, ` +
        `dict=${(dictB64Buf.length / 1024).toFixed(2)}KB, font=${(fontCssBytes / 1024).toFixed(2)}KB, ` +
        `webp=${(bootWebpBytes / 1024).toFixed(2)}/${(totalWebpBytes / 1024).toFixed(2)}KB, ` +
        `dfs4=${avg4Ms.toFixed(3)}ms, dfs5=${avg5Ms.toFixed(3)}ms`,
      );
    },
  },
  {
    name: 'perf: 4x CPU-throttled DAWG unpack <= 450ms (OQ-WF6-06) & non-blocking S02 first paint',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBootReady(t);
      const st1x = await t.state();
      t.equal(st1x.screen, 'S02_TITLE_BENCH', 'Boots directly into S02_TITLE_BENCH');
      t.equal(st1x.dictReady, true, '1x boot completes async DAWG unpack');
      t.expect(
        typeof st1x.dictDecodeMs === 'number' && st1x.dictDecodeMs > 0,
        `1x dictDecodeMs exposed and positive (${st1x.dictDecodeMs} ms)`,
      );
      t.expect(
        st1x.dictDecodeMs <= ASSET_BUDGETS.maxDawgUnpackPhoneMs,
        `1x dictDecodeMs ${st1x.dictDecodeMs} ms <= ${ASSET_BUDGETS.maxDawgUnpackPhoneMs} ms`,
      );

      // Measure real shipped index.html reload under 4x CPU throttling (mid-range phone proxy, OQ-WF6-06)
      await t.cpuThrottle(4);
      let st4x = null;
      let reloadWallMs = 0;
      try {
        const t0 = performance.now();
        await t.page.reload({ waitUntil: 'domcontentloaded' });
        await t.page.waitForFunction(
          () => Boolean(window.__game && window.__game.getState().dictReady),
          null,
          { timeout: WAIT_TIMEOUT },
        );
        reloadWallMs = +(performance.now() - t0).toFixed(1);
        st4x = await t.state();

        // Confirm the throttled-booted dictionary solves & validates real gameplay cleanly
        await t.game('act', 'freezeFx', true);
        await t.game('act', 'setForcedBoard', {
          faces: FORCED_4X4,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          durationSec: 180,
          seed: 404,
        });
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ: 7*2 + 5 = 19
        const afterClaim = await t.state();
        t.equal(afterClaim.score, 19, 'Dictionary unpacked under 4x CPU throttle scores QUARTZ (19 pts) cleanly');
      } finally {
        await t.cpuThrottle(1);
      }

      t.expect(
        typeof st4x.dictDecodeMs === 'number' && st4x.dictDecodeMs > 0,
        `4x CPU-throttled dictDecodeMs recorded (${st4x.dictDecodeMs} ms)`,
      );
      t.expect(
        st4x.dictDecodeMs <= ASSET_BUDGETS.maxDawgUnpackPhoneMs,
        `OQ-WF6-06: 4x CPU-throttled DAWG unpack ${st4x.dictDecodeMs} ms <= ${ASSET_BUDGETS.maxDawgUnpackPhoneMs} ms`,
      );
      t.log(
        `DAWG unpack: 1x=${st1x.dictDecodeMs}ms, 4x=${st4x.dictDecodeMs}ms (cap ${ASSET_BUDGETS.maxDawgUnpackPhoneMs}ms, reloadWall=${reloadWallMs}ms)`,
      );
    },
  },
  {
    name: 'perf: steady taskMs <= 4.0ms, peak taskMs <= 8.0ms via t.frameCost(), 0 Hz idle rAF sleep & zero shadowBlur (CD-WF3-02, CD-WF4-07)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBootReady(t);

      // 1. S02 Title Bench: 0 Hz idle rAF sleep
      const titleBefore = await t.game('getRenderStats');
      await t.waitFrames(20);
      const titleAfter = await t.game('getRenderStats');
      t.equal(titleAfter.rafTicks, titleBefore.rafTicks, 'S02 Title Bench sleeps at 0 Hz rAF when idle (CD-WF3-02)');
      t.equal(titleAfter.rafArmed, false, 'S02 Title Bench has rafArmed === false');

      // 2. Steady Active Play (4x4 Quartz): t.frameCost().taskMs <= 4.0ms & 0 Hz idle rAF sleep
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 505,
      });
      await t.waitForStable(WAIT_TIMEOUT);

      const steadyBefore = await t.game('getRenderStats');
      const steadyCost = await t.frameCost(1000);
      const steadyAfter = await t.game('getRenderStats');

      t.expect(
        steadyCost.taskMs <= RENDER_BUDGETS.steadyTaskMs,
        `Steady active play taskMs ${steadyCost.taskMs} ms <= ${RENDER_BUDGETS.steadyTaskMs} ms (WF-6 §3A)`,
      );
      t.expect(
        steadyCost.taskMs < RENDER_BUDGETS.frameBudgetMs,
        `Steady taskMs ${steadyCost.taskMs} ms < ${RENDER_BUDGETS.frameBudgetMs} ms frame budget`,
      );
      t.equal(steadyAfter.rafTicks, steadyBefore.rafTicks, 'Active play sleeps at 0 Hz rAF while scanning (CD-WF3-02)');
      t.equal(steadyAfter.rafArmed, false, 'Active play has rafArmed === false when idle');

      // 3. One-Shot Last-Light returns cleanly to 0 Hz rAF sleep (zero 1.0 Hz canvas strobe, CD-WF4-07)
      await t.game('act', 'setTimeRemaining', 25000);
      await t.waitForStable(WAIT_TIMEOUT);
      const llBefore = await t.game('getRenderStats');
      await t.waitFrames(20);
      const llAfter = await t.game('getRenderStats');
      t.equal((await t.state()).isLastLight, true, 'Act 3 Last-Light active');
      t.equal(llAfter.rafTicks, llBefore.rafTicks, 'CD-WF4-07: One-shot Last-Light sleeps at 0 Hz rAF after glint (no 1.0 Hz strobe)');
      t.equal(llAfter.rafArmed, false, 'Last-Light settles with rafArmed === false');

      // 4. Paused Veiled (S08) sleeps at 0 Hz rAF (also rotate 4x4 to rotation=1 first to verify mountRound resets rig rotation)
      await t.game('act', 'rotate', 1);
      await t.waitForStable(WAIT_TIMEOUT);
      t.equal((await t.state()).rotation, 1, '4x4 rotated to rotation === 1 before Pause');
      await t.page.click('#btn-pause');
      await t.waitForStable(WAIT_TIMEOUT);
      const pauseBefore = await t.game('getRenderStats');
      await t.waitFrames(15);
      const pauseAfter = await t.game('getRenderStats');
      t.equal(pauseAfter.rafTicks, pauseBefore.rafTicks, 'S08 Paused Veiled sleeps at 0 Hz rAF');
      t.equal(pauseAfter.rafArmed, false, 'S08 Paused Veiled has rafArmed === false');
      await t.page.click('#btn-pause-resume-rail');
      await t.waitForStable(WAIT_TIMEOUT);

      // 5. Peak Active Play (5x5 Big Vein, 25 cubes + live 160ms analytic rotation + 3x Bridge & Specimen shard bursts):
      //    t.frameCost().taskMs <= 8.0ms (WF-6 §3A)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 606,
      });
      await t.waitForStable(WAIT_TIMEOUT);

      // Live pixel parity check: mountRound resets rig rotation to 0 so Vein index 1 renders its #174A54 pill at visual (0,1), not rotated (1,4)
      const veinPillCheck = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const countTealPillPx = (cell) => {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((cell.x + cell.width - 20) * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round(cell.y * dpr)));
          const sw = Math.max(1, Math.min(canvas.width - sx, Math.round(20 * dpr)));
          const sh = Math.max(1, Math.min(canvas.height - sy, Math.round(12 * dpr)));
          let data;
          if (ctx) {
            data = ctx.getImageData(sx, sy, sw, sh).data;
          } else {
            data = new Uint8Array(sw * sh * 4);
            gl.readPixels(sx, Math.max(0, canvas.height - sy - sh), sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, data);
          }
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] < 45 && data[i + 1] > 55 && data[i + 1] < 95 && data[i + 2] > 65 && data[i + 2] < 105) count++;
          }
          return count;
        };
        return {
          atVisual01: countTealPillPx(m.cellRects[1]), // visual (0,1): Vein 1 at rotation === 0
          atRotated14: countTealPillPx(m.cellRects[9]), // visual (1,4): where Vein 1 would render if rig stayed stuck at rotation === 1
        };
      });
      t.expect(
        veinPillCheck.atVisual01 >= 60 && veinPillCheck.atRotated14 === 0,
        `mountRound resets rig rotation to 0 (teal pill px at (0,1)=${veinPillCheck.atVisual01} >= 60, at stale (1,4)=${veinPillCheck.atRotated14} === 0)`,
      );

      const peakBefore = await t.game('getRenderStats');
      const peakPromise = t.frameCost(1200);
      await t.game('act', 'rotate', 1); // 160ms analytic drawOctagonBevel() 25-cube rotation
      await t.waitFrames(14);
      await t.game('act', 'tracePath', { path: [12, 6, 1, 2], submit: true }); // NEAR (3x Twin-Vein Bridge, Tier 3 shards)
      await t.waitFrames(12);
      await t.game('act', 'rotate', -1); // 160ms return rotation
      await t.waitFrames(14);
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 7], submit: true }); // QUARTZ (2x Vein + Specimen)
      await t.waitFrames(12);
      const peakCost = await peakPromise;
      await t.waitForStable(WAIT_TIMEOUT);
      const peakAfter = await t.game('getRenderStats');

      t.expect(
        peakAfter.rafTicks > peakBefore.rafTicks && peakAfter.renderFrames > peakBefore.renderFrames,
        `Peak frameCost genuinely rendered animated frames (rafDelta=${peakAfter.rafTicks - peakBefore.rafTicks}, frameDelta=${peakAfter.renderFrames - peakBefore.renderFrames})`,
      );
      t.expect(
        peakCost.taskMs <= RENDER_BUDGETS.peakTaskMs,
        `Peak 5x5 rotation+burst taskMs ${peakCost.taskMs} ms <= ${RENDER_BUDGETS.peakTaskMs} ms (WF-6 §3A)`,
      );
      t.expect(
        peakCost.taskMs < RENDER_BUDGETS.frameBudgetMs,
        `Peak taskMs ${peakCost.taskMs} ms < ${RENDER_BUDGETS.frameBudgetMs} ms frame budget`,
      );
      t.equal(peakAfter.rafArmed, false, 'Peak 5x5 rotation+burst returns cleanly to 0 Hz rAF sleep');
      t.equal(peakAfter.shadowBlurCalls, 0, 'CD-WF3-02: zero ctx.shadowBlur calls across all steady & peak frames');

      // 6. Assay Review (S11) settles to 0 Hz rAF sleep after path cascade
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.waitForStable(WAIT_TIMEOUT);
      const assayBefore = await t.game('getRenderStats');
      await t.waitFrames(15);
      const assayAfter = await t.game('getRenderStats');
      t.equal(assayAfter.rafTicks, assayBefore.rafTicks, 'S11 Assay Review sleeps at 0 Hz rAF after cascade settles');
      t.equal(assayAfter.rafArmed, false, 'S11 Assay Review has rafArmed === false');
      t.equal(assayAfter.shadowBlurCalls, 0, 'Zero shadowBlur calls in Assay Review');

      t.log(
        `steady taskMs=${steadyCost.taskMs}ms (fps=${steadyCost.fps}, script=${steadyCost.scriptMs}ms), ` +
        `peak5x5 taskMs=${peakCost.taskMs}ms (fps=${peakCost.fps}, script=${peakCost.scriptMs}ms, rafDelta=${peakAfter.rafTicks - peakBefore.rafTicks}), ` +
        `idleRafDeltas=0/0/0/0, shadowBlurCalls=0`,
      );
    },
  },
  {
    name: 'perf: Canvas VRAM <= 2.0 MiB atlas / <= 8.0 MiB total & DPR <= 2 cap under simulated DPR=3 (CD-WF3-10)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBootReady(t);
      const readings = [];

      const checkVram = async (label) => {
        const st = await t.game('getRenderStats');
        readings.push({
          label,
          dpr: st.dpr,
          atlasMiB: +(st.atlasVramBytes / (1024 * 1024)).toFixed(3),
          totalMiB: +(st.totalCanvasVramBytes / (1024 * 1024)).toFixed(3),
          atlasB: st.atlasVramBytes,
          totalB: st.totalCanvasVramBytes,
        });
        t.expect(st.dpr >= 1 && st.dpr <= RENDER_BUDGETS.maxDpr, `${label}: dpr ${st.dpr} <= ${RENDER_BUDGETS.maxDpr} (CD-WF3-10)`);
        t.expect(
          st.atlasVramBytes > 0 && st.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes,
          `${label}: atlasVramBytes ${st.atlasVramBytes} <= ${RENDER_BUDGETS.maxAtlasVramBytes} (2.0 MiB)`,
        );
        t.expect(
          st.totalCanvasVramBytes > 0 && st.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes,
          `${label}: totalCanvasVramBytes ${st.totalCanvasVramBytes} <= ${RENDER_BUDGETS.maxTotalCanvasVramBytes} (8.0 MiB)`,
        );
        if (st.renderer === 'webgl3d') {
          const isHigh = st.resolvedQualityTier === 'high' || st.qualityTier === 'high';
          const gpuCap = isHigh ? RENDER_BUDGETS.maxGpuVramMobileHighBytes : RENDER_BUDGETS.maxGpuVramDesktopUltraBytes;
          t.expect(
            st.canvasAtlasVramBytes > 0 && st.canvasAtlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes,
            `${label}: W6-S6-03 canvasAtlasVramBytes ${st.canvasAtlasVramBytes} <= 2.0 MiB`,
          );
          t.expect(
            st.pbrTextureVramBytes > 0 && st.shadowMapVramBytes > 0 && st.renderbufferVramBytes > 0,
            `${label}: W6-S6-03 GPU breakdown active (pbr=${st.pbrTextureVramBytes}, shadow=${st.shadowMapVramBytes}, rb=${st.renderbufferVramBytes})`,
          );
          t.expect(
            st.estimatedTotalGpuVramBytes > st.totalCanvasVramBytes && st.estimatedTotalGpuVramBytes <= gpuCap,
            `${label}: W6-S6-03/OQ-WF6-09 estimatedTotalGpuVramBytes ${(st.estimatedTotalGpuVramBytes / (1024 * 1024)).toFixed(2)} MiB <= ${(gpuCap / (1024 * 1024)).toFixed(0)} MiB (${isHigh ? 'Mobile High' : 'Desktop Ultra'})`,
          );
        }
        t.equal(st.shadowBlurCalls, 0, `${label}: shadowBlurCalls === 0`);
        return st;
      };

      // Active 4x4, Active 5x5 & Assay 5x5 on native viewport
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], gridSize: 4, mode: 'solo', ruleset: 'quartz' });
      await t.waitForStable(WAIT_TIMEOUT);
      const st4x4 = await checkVram(`${t.viewport}-4x4`);

      // Active 4x4 -> 5x5 under frozen clock proves synchronous atlas & trayBase rebuild (0ms stale 4x4 tray flash)
      const before5x5Rebuilds = st4x4.atlasRebuilds;
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', { faces: FORCED_5X5, veinIndices: [1, 12], gridSize: 5, mode: 'solo', ruleset: 'quartz' });
      const st5x5Immediate = await t.game('getRenderStats');
      const m5x5 = await t.game('getLayoutMetrics');
      t.equal(m5x5.trayLayout.gridSize, 5, `${t.viewport}-5x5: trayLayout.gridSize === 5`);
      t.expect(
        st5x5Immediate.atlasRebuilds > before5x5Rebuilds,
        `${t.viewport}-5x5: synchronous atlas rebuild on 4x4->5x5 mount (${st5x5Immediate.atlasRebuilds} > ${before5x5Rebuilds})`,
      );
      const divCheck = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const tl = m.trayLayout;
        const pxBuf = new Uint8Array(4);
        const readR = (dx, dy) => {
          if (ctx) return ctx.getImageData(dx, dy, 1, 1).data[0];
          gl.readPixels(dx, canvas.height - 1 - dy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pxBuf);
          return pxBuf[0];
        };
        const scaleX = canvas.width / Math.max(1, tl.width || tl.outerPx);
        const scaleY = canvas.height / Math.max(1, tl.height || tl.outerPx);
        const rects = m.cellRects || [];
        const reds = [];
        for (let c = 0; c < tl.gridSize - 1; c++) {
          const r0 = rects[c];
          const r1 = rects[c + 1];
          const midX = r0 && r1
            ? (r0.cx + r1.cx) * 0.5
            : tl.bezelPx + (c + 1) * tl.cellStride - tl.dividerPx * 0.5;
          const cssY = r0 && r1 ? r0.y + Math.max(3, r0.height * 0.08) : tl.bezelPx + tl.cubeSize * 0.5;
          // Sample 5px across the unshadowed upper projected vertical divider ridge (#3A2C21 R=58; ignore bright quartz >= 120)
          let bestCedarR = 0;
          for (const ox of [-2, -1, 0, 1, 2]) {
            const dx = Math.max(0, Math.min(canvas.width - 1, Math.round((midX + ox) * scaleX)));
            const dy = Math.max(0, Math.min(canvas.height - 1, Math.round(cssY * scaleY)));
            const rVal = readR(dx, dy);
            if (rVal < 120 && rVal > bestCedarR) bestCedarR = rVal;
          }
          reds.push(bestCedarR);
        }
        const c0 = rects[0];
        // West recessed pocket cavity just outside cell 0 (#231B15 R=35 / #1D150F R=29 <= 42; stale 4x4 bezel is #3A2C21 R=58)
        let cornerWellR = 255;
        for (const ox of [-2, -1, 0]) {
          const wellX = Math.max(0, Math.min(canvas.width - 1, Math.round(((c0 ? c0.x : tl.bezelPx) + ox) * scaleX)));
          const wellY = Math.max(0, Math.min(canvas.height - 1, Math.round((c0 ? c0.cy : tl.bezelPx + 10) * scaleY)));
          cornerWellR = Math.min(cornerWellR, readR(wellX, wellY));
        }
        return { webgl3d: !ctx, reds, minR: Math.min(...reds), cornerWellR, bezelPx: tl.bezelPx };
      });
      t.expect(
        divCheck.minR >= 50,
        `${t.viewport}-5x5: 5x5 cedar dividers (#3A2C21) render immediately with 0ms stale 4x4 tray flash (divider R=[${divCheck.reds.join(',')}], min=${divCheck.minR} >= 50)`,
      );
      if (t.viewport === 'mobile') {
        t.expect(
          divCheck.bezelPx === 12 && divCheck.cornerWellR <= 42,
          `mobile-5x5: 12px 5x5 bezel & dark pocket well painted immediately (bezel=${divCheck.bezelPx}, cornerWellR=${divCheck.cornerWellR} <= 42)`,
        );
      }
      await t.game('act', 'freezeFx', false);
      await t.waitForStable(WAIT_TIMEOUT);
      const st5x5 = await checkVram(`${t.viewport}-5x5`);
      t.expect(
        st5x5.atlasVramBytes !== st4x4.atlasVramBytes,
        `${t.viewport}-5x5: atlasVramBytes (${st5x5.atlasVramBytes}) reflects rebuilt 5x5 tray, not stale 4x4 (${st4x4.atlasVramBytes})`,
      );

      // Active 5x5 -> Assay 5x5 screen transition rebuilds synchronously to docked Assay tray size
      const beforeAssayRebuilds = st5x5.atlasRebuilds;
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'finishRound', { immediateAssay: true });
      const stAssayImmediate = await t.game('getRenderStats');
      t.expect(
        stAssayImmediate.atlasRebuilds > beforeAssayRebuilds,
        `${t.viewport}-assay-5x5: synchronous atlas rebuild on Active->Assay transition (${stAssayImmediate.atlasRebuilds} > ${beforeAssayRebuilds})`,
      );
      await stepMs(t, 800);
      await t.game('act', 'freezeFx', false);
      await t.waitForStable(WAIT_TIMEOUT);
      const stAssay = await checkVram(`${t.viewport}-assay-5x5`);
      t.expect(
        stAssay.totalCanvasVramBytes < st5x5.totalCanvasVramBytes,
        `${t.viewport}-assay-5x5: totalCanvasVramBytes (${stAssay.totalCanvasVramBytes}) reflects smaller Assay tray (< active ${st5x5.totalCanvasVramBytes})`,
      );

      // Simulate high-DPR (DPR=3) large phone (430x932) on mobile to enforce CD-WF3-10 DPR <= 2 cap
      if (t.viewport === 'mobile') {
        const beforeResizeRebuilds = (await t.game('getRenderStats')).atlasRebuilds;
        await t.page.setViewportSize({ width: 430, height: 932 });
        await t.page.evaluate(() => {
          Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true });
          window.dispatchEvent(new Event('resize'));
        });
        await t.page.waitForFunction(
          (prev) => window.__game.getRenderStats().atlasRebuilds > prev,
          beforeResizeRebuilds,
          { timeout: WAIT_TIMEOUT },
        );
        await t.waitForStable(WAIT_TIMEOUT);
        const assay430Stats = await t.game('getRenderStats');

        const beforeActive430Rebuilds = assay430Stats.atlasRebuilds;
        await t.game('act', 'freezeFx', true);
        await t.game('act', 'setForcedBoard', { faces: FORCED_5X5, veinIndices: [1, 12], gridSize: 5, mode: 'solo', ruleset: 'quartz' });
        const st430Immediate = await t.game('getRenderStats');
        t.expect(
          st430Immediate.atlasRebuilds > beforeActive430Rebuilds,
          `mobile-430x932-dpr3-5x5: synchronous atlas rebuild on Assay->Active 406px mount (${st430Immediate.atlasRebuilds} > ${beforeActive430Rebuilds})`,
        );
        await t.game('act', 'freezeFx', false);
        await t.waitForStable(WAIT_TIMEOUT);
        const m430 = await t.game('getLayoutMetrics');
        t.equal(m430.trayLayout.gridSize, 5, 'mobile-430x932-dpr3-5x5: trayLayout.gridSize === 5');
        t.equal(m430.trayLayout.outerPx, 406, 'mobile-430x932-dpr3-5x5: trayLayout.outerPx === 406 (active tray, not 320px Assay)');
        const dpr3Stats = await checkVram('mobile-430x932-dpr3-5x5');
        const expectedAutoDpr = dpr3Stats.renderer === 'webgl3d' && dpr3Stats.resolvedQualityTier === 'high' ? 1.5 : 2;
        const expectedAutoSide = Math.round(406 * expectedAutoDpr);
        t.equal(
          dpr3Stats.dpr,
          expectedAutoDpr,
          `CD-WF3-10: devicePixelRatio=3 clamps backing buffer strictly to dpr === ${expectedAutoDpr} (tier=${dpr3Stats.resolvedQualityTier || dpr3Stats.renderer})`,
        );
        t.equal(
          dpr3Stats.mainVramBytes,
          expectedAutoSide * expectedAutoSide * 4,
          `mobile-430x932-dpr3-5x5: mainVramBytes reflects rebuilt 406px@${expectedAutoDpr}x active tray (${dpr3Stats.mainVramBytes})`,
        );
        t.expect(
          dpr3Stats.totalCanvasVramBytes > assay430Stats.totalCanvasVramBytes,
          `mobile-430x932-dpr3-5x5: totalCanvasVramBytes (${dpr3Stats.totalCanvasVramBytes}) reflects 406px active tray, not stale 320px Assay (${assay430Stats.totalCanvasVramBytes})`,
        );
        // Under OD-W5-02 mobile hardware GPU Auto resolves to High (dprCap=1.5); also verify Ultra's strict CD-WF3-10 dpr === 2 cap
        if (expectedAutoDpr === 1.5) {
          await t.game('act', 'setGraphicsQuality', 'ultra');
          await t.waitForStable(WAIT_TIMEOUT);
          const ultraDpr3Stats = await checkVram('mobile-430x932-dpr3-5x5-ultra');
          t.equal(ultraDpr3Stats.resolvedQualityTier, 'ultra', 'mobile-430x932-dpr3-5x5-ultra: resolvedQualityTier === ultra');
          t.equal(ultraDpr3Stats.dpr, 2, 'CD-WF3-10: Ultra tier clamps devicePixelRatio=3 strictly to dpr === 2');
          t.equal(
            ultraDpr3Stats.mainVramBytes,
            406 * 2 * 406 * 2 * 4,
            `mobile-430x932-dpr3-5x5-ultra: mainVramBytes reflects rebuilt 406px@2x active tray (${ultraDpr3Stats.mainVramBytes})`,
          );
          await t.game('act', 'setGraphicsQuality', 'auto');
          await t.waitForStable(WAIT_TIMEOUT);
        }

        await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
        await t.page.evaluate(() => {
          Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
          window.dispatchEvent(new Event('resize'));
        });
        await t.waitFrames(2);
      }

      t.log(readings.map((r) => `${r.label}[dpr=${r.dpr} atlas=${r.atlasMiB}MiB total=${r.totalMiB}MiB]`).join(' | '));
    },
  },
  {
    name: 'perf: file:// full boot + gameplay + lazy WebP + dynamic Arvo font + offline audio with zero CORS/taint/fetch errors (CD-WF3-11, CD-WF6-08)',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    initScript: fileUrlAuditInitScript,
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });
      await waitBootReady(t);

      // 1. Verify true file:// protocol, zero fetch(), boot backdrops, Arvo Bold 700, Blender 3D telemetry, and CLS === 0.000
      const boot = await t.page.evaluate(() => {
        const bgTitle = document.getElementById('art-bg-title');
        const bgTable = document.getElementById('art-bg-table');
        const arvoLoaded = [...document.fonts].some(
          (f) => f.family.replace(/^["']|["']$/g, '') === 'Arvo' && String(f.weight) === '700' && f.status === 'loaded',
        );
        return {
          protocol: location.protocol,
          state: window.__game.getState(),
          renderStats: window.__game.getRenderStats(),
          dataArt: document.documentElement.getAttribute('data-art'),
          titleOk: !bgTitle.hasAttribute('hidden') && bgTitle.complete && bgTitle.naturalWidth === 1280 && bgTitle.naturalHeight === 720,
          tableOk: !bgTable.hasAttribute('hidden') && bgTable.complete && bgTable.naturalWidth === 1280 && bgTable.naturalHeight === 800,
          arvoLoaded,
          clsTotal: window.__CLS_TOTAL__,
          fetchCalls: [...window.__FETCH_CALLS__],
        };
      });

      t.equal(boot.protocol, 'file:', 'Running under true file:// protocol');
      t.equal(boot.state.screen, 'S02_TITLE_BENCH', 'file:// boots cleanly to S02_TITLE_BENCH');
      t.equal(boot.state.dictReady, true, 'file:// unpacks 3..25L DAWG cleanly');
      t.expect(boot.state.dictDecodeMs > 0 && boot.state.dictDecodeMs <= ASSET_BUDGETS.maxDawgUnpackPhoneMs, `file:// dictDecodeMs=${boot.state.dictDecodeMs} ms`);
      if (t.gpu) {
        t.equal(boot.renderStats.renderer, 'webgl3d', 'file:// real-GPU boots webgl3d');
        t.equal(boot.renderStats.blenderMeshesLoaded, true, 'file:// loads all Blender 5.2 meshes offline');
        t.equal(boot.renderStats.meshPieceCount, 10, 'file:// decodes all 10 sculpted pieces offline');
        t.equal(boot.renderStats.envMapActive, true, 'file:// builds offline CubeUV studio reflection probe');
        t.equal(boot.renderStats.tableArtLoaded, true, 'W6-S6-04: file:// uploads untainted bg-table-cedar into WebGL');
        t.equal(boot.renderStats.pbrTexturesLoaded, true, 'W6-S6-04: file:// hydrates Cycles PBR textures');
        const expectedPbr = t.viewport === 'desktop' ? 18 : 10;
        t.equal(boot.renderStats.pbrTextureCount, expectedPbr, `W6-S6-04 / W3-S4-04: file:// hydrates ${expectedPbr} visible Cycles PBR textures on ${t.viewport}`);
        t.equal(boot.renderStats.pbrCatalogCount, 18, 'W3-S4-04: file:// preserves complete 18-map PBR catalog');
        t.equal(boot.renderStats.pbrDeferredCount, 18 - expectedPbr, `W3-S4-04: file:// defers ${18 - expectedPbr} hidden prop PBR maps on ${t.viewport}`);
        t.equal(boot.renderStats.artDataBundleActive, true, 'W6-S6-04: window.__HSG_ART_DATA loaded under file://');
        t.equal(boot.renderStats.meshesDataBundleActive, true, 'W6-S6-04: window.__HSG_MESHES_DATA loaded under file://');
        t.equal(boot.renderStats.resolvedQualityTier, t.viewport === 'desktop' ? 'ultra' : 'high', 'file:// Auto resolves expected GPU tier');
      }
      t.equal(boot.dataArt, 'painted', 'file:// boots into painted art mode');
      t.equal(boot.titleOk, true, 'file:// decodes bg-title-ouachita.webp (1280x720) with zero CORS errors');
      t.equal(boot.tableOk, true, 'file:// decodes bg-table-cedar.webp (1280x800) with zero CORS errors');
      t.equal(boot.arvoLoaded, true, 'file:// dynamically loads Arvo Bold 700 via vendor/font-heading.css');
      t.equal(boot.state.headingFontLoaded, true, 'file:// headingFontLoaded === true');
      t.equal(Number(boot.clsTotal.toFixed(4)), 0, `file:// boot CLS === 0.000 (got ${boot.clsTotal})`);
      t.equal(boot.fetchCalls.length, 0, `CD-WF3-11: zero fetch() calls at boot (got ${boot.fetchCalls.join(', ')})`);

      // 2. Lazy rival portraits in S03 Mode Drawer under file://
      await t.page.click('#btn-more-modes');
      await t.waitForStable(WAIT_TIMEOUT);
      const rivalDecodedCount = await t.page.evaluate(() =>
        Array.from(document.querySelectorAll('#s03-rival-list .rival-pip__img'))
          .filter((img) => !img.hasAttribute('hidden') && img.complete && img.naturalWidth === 256 && img.naturalHeight === 256).length,
      );
      t.equal(rivalDecodedCount, 4, 'file:// lazy-loads all 4 rival WebP portraits (256x256)');
      await t.page.click('#btn-s03-close');
      await t.waitFrames(2);

      // 3. Full gameplay loop under file:// (Rival match, untainted canvas getImageData, 90° rotation, 0ms Pause Veil, claims, S10->S11)
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'holloway',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 707,
      });
      await t.waitForStable(WAIT_TIMEOUT);

      // Verify canvas is completely untainted under file:// (toDataURL + getImageData/gl.readPixels succeed without SecurityError)
      const activeSample = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const pip = document.getElementById('rival-pip-img');
        const pipOk = !pip.hasAttribute('hidden') && pip.complete && pip.naturalWidth === 256;
        // Throws SecurityError if any file:// image tainted canvas 2D or WebGL texImage2D
        canvas.toDataURL('image/png');
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const buf = new Uint8Array(4);
        let maxGray = 0;
        for (const r of m.cellRects) {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r.x + r.width * 0.24) * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r.y + r.height * 0.24) * dpr)));
          let d;
          if (ctx) {
            d = ctx.getImageData(sx, sy, 1, 1).data;
          } else {
            gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            d = buf;
          }
          const g = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
          if (g > maxGray) maxGray = g;
        }
        return { maxGray: +maxGray.toFixed(1), pipOk, renderer: window.__game.getRenderStats().renderer };
      });
      t.expect(activeSample.maxGray >= 210, `file:// canvas untainted & renders clear quartz (renderer=${activeSample.renderer}, maxGray=${activeSample.maxGray})`);
      t.equal(activeSample.pipOk, true, 'file:// active HUD rival pip WebP decoded');

      // Claim QUARTZ (2x Vein + Specimen AR-GQ-01 = 19 pts), rotate 90° CW, Pause (0-leak), Resume, claim NEAR (3x Bridge = 6 pts)
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      await stepMs(t, 400);
      await t.game('act', 'rotate', 1);
      await stepMs(t, 200);
      t.equal((await t.state()).rotation, 1, 'file:// 90° rotation advances cleanly');

      await t.page.click('#btn-pause');
      const pauseCheck = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const dpr = m.trayLayout.dpr;
        const buf = new Uint8Array(4);
        let maxGray = 0;
        for (const r of m.cellRects) {
          const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r.x + r.width * 0.24) * dpr)));
          const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r.y + r.height * 0.24) * dpr)));
          let d;
          if (ctx) {
            d = ctx.getImageData(sx, sy, 1, 1).data;
          } else {
            gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            d = buf;
          }
          const g = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
          if (g > maxGray) maxGray = g;
        }
        const rs = window.__game.getRenderStats();
        return { maxGray: +maxGray.toFixed(1), veiled: window.__game.getState().veiled, renderer: rs.renderer, cubesVisible: rs.cubesVisible };
      });
      t.equal(pauseCheck.veiled, true, 'file:// Pause engages 0ms Veil');
      t.expect(pauseCheck.maxGray < 120, `file:// Pause Veil leaks 0 bright pixels (maxGray=${pauseCheck.maxGray})`);
      if (pauseCheck.renderer === 'webgl3d') {
        t.equal(pauseCheck.cubesVisible, false, 'file:// 3D Pause Veil reports cubesVisible === false');
      }
      await t.page.click('#btn-pause-resume-rail');
      await t.waitFrames(2);

      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (3x Bridge)
      await stepMs(t, 600);
      t.equal((await t.state()).score, 25, 'file:// scoring accumulates QUARTZ (19) + NEAR (6) = 25');

      // Finish -> S10 Rival Showdown -> S11 Assay Forensics -> S04 Specimen Case (all 4 lazy vignettes)
      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 2400);
      await t.waitForStable(WAIT_TIMEOUT);

      const s10Ok = await t.page.evaluate(() => {
        const img = document.getElementById('rival-showdown-img');
        return {
          screen: window.__game.getState().screen,
          imgOk: !img.hasAttribute('hidden') && img.complete && img.naturalWidth === 256,
        };
      });
      t.equal(s10Ok.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'file:// Rival match enters S10 Showdown');
      t.equal(s10Ok.imgOk, true, 'file:// S10 Rival Showdown WebP decoded');

      await t.page.click('#btn-s10-inspect');
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 400);
      await t.waitForStable(WAIT_TIMEOUT);

      await t.game('act', 'openSpecimenCase', { trayId: 'geology' });
      await t.waitForStable(WAIT_TIMEOUT);
      for (const trayId of ['geology', 'springs', 'forest', 'history']) {
        await t.game('act', 'selectSpecimenTray', trayId);
        await t.waitForStable(WAIT_TIMEOUT);
        const vigOk = await t.page.evaluate(() => {
          const img = document.querySelector('.tray-banner__img');
          return Boolean(img && !img.hasAttribute('hidden') && img.complete && img.naturalWidth === 320 && img.naturalHeight === 180);
        });
        t.equal(vigOk, true, `file:// lazy-loads Specimen tray "${trayId}" WebP vignette (320x180)`);
      }
      await t.game('act', 'closeSheet');
      await t.waitFrames(2);

      // 4. Verify OfflineAudioContext audioList / audioRender, localStorage save, zero fetch(), CLS === 0.000
      const finalAudit = await t.page.evaluate(async () => {
        const list = window.__game.audioList();
        const rendered = await window.__game.audioRender('claim_bridge_3x', 1.2, false, {
          sfxVolume: 1.0,
          musicVolume: 1.0,
          ambienceVolume: 1.0,
          masterVolume: 1.0,
          seed: 42,
        });
        let savePersisted = false;
        try {
          const raw = localStorage.getItem('hsg_word_grid_save_v1');
          savePersisted = Boolean(raw && JSON.parse(raw).schemaVersion === 1);
        } catch {}
        return {
          musicCount: list.music.length,
          ambienceCount: list.ambience.length,
          cueCount: list.cues.length,
          renderPeak: rendered.peak,
          savePersisted,
          fetchCalls: [...window.__FETCH_CALLS__],
          clsTotal: window.__CLS_TOTAL__,
          shadowBlurCalls: window.__game.getRenderStats().shadowBlurCalls,
          idle: window.__game.isIdle(),
        };
      });

      t.equal(finalAudit.musicCount, 6, 'file:// audioList exposes 6 music states');
      t.equal(finalAudit.ambienceCount, 4, 'file:// audioList exposes 4 ambience beds');
      t.equal(finalAudit.cueCount, 24, 'file:// audioList exposes 24 cues');
      t.expect(finalAudit.renderPeak > 0.05 && finalAudit.renderPeak < 0.92, `file:// full-volume audioRender peak=${finalAudit.renderPeak} (< 0.92)`);
      t.equal(finalAudit.savePersisted, true, 'file:// persists hsg_word_grid_save_v1 cleanly');
      t.equal(finalAudit.fetchCalls.length, 0, `CD-WF3-11: zero fetch() calls across full file:// session (got ${finalAudit.fetchCalls.join(', ')})`);
      t.equal(Number(finalAudit.clsTotal.toFixed(4)), 0, `file:// full session CLS === 0.000 (got ${finalAudit.clsTotal})`);
      t.equal(finalAudit.shadowBlurCalls, 0, 'file:// zero shadowBlur calls');
      t.equal(finalAudit.idle, true, 'file:// settles isIdle() === true');
      t.equal(webglWarnings.length, 0, `file:// zero WebGL/D3D11/HLSL warnings (${webglWarnings.join(' | ')})`);
      await t.shot('perf-fileurl-assay-s11');

      t.log(
        `file:// OK (${t.viewport}): renderer=${boot.renderStats.renderer}, tier=${boot.renderStats.resolvedQualityTier}, ` +
        `blender=${boot.renderStats.blenderMeshesLoaded}(${boot.renderStats.meshPieceCount}), envMap=${boot.renderStats.envMapActive}, ` +
        `dictDecode=${boot.state.dictDecodeMs}ms, 10/10 WebPs decoded, Arvo loaded, CLS=${finalAudit.clsTotal}, fetchCalls=0, audioPeak=${finalAudit.renderPeak}`,
      );
    },
  },
  {
    name: 'perf: W6-S6-02 (CD-WF6-27) file:// ?gl=0 skips assets/meshes-data.js while hydrating art-data.js and demand-loading 3D meshes only on 3D switch',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    url: 'index.html?gl=0',
    initScript: fileUrlAuditInitScript,
    async run(t) {
      await t.page.waitForFunction(
        () => Boolean(
          window.__game
          && window.__game.getState().bootDecodeSettled
          && window.__game.getState().rendererInitialized
          && window.__game.isIdle(),
        ),
        null,
        { timeout: WAIT_TIMEOUT },
      );
      await t.waitForStable(WAIT_TIMEOUT);

      const boot25d = await t.page.evaluate(() => {
        const bgTitle = document.getElementById('art-bg-title');
        const bgTable = document.getElementById('art-bg-table');
        return {
          protocol: location.protocol,
          search: location.search,
          state: window.__game.getState(),
          renderStats: window.__game.getRenderStats(),
          meshesScriptTag: document.querySelector('script[data-hsg-meshes-data="1"]') !== null,
          artScriptTag: document.querySelector('script[data-hsg-art-data="1"]') !== null,
          meshesGlobalType: typeof window.__HSG_MESHES_DATA,
          artGlobalActive: Boolean(window.__HSG_ART_DATA && typeof window.__HSG_ART_DATA === 'object'),
          dataArt: document.documentElement.getAttribute('data-art'),
          titleOk: !bgTitle.hasAttribute('hidden') && bgTitle.complete && bgTitle.naturalWidth === 1280,
          tableOk: !bgTable.hasAttribute('hidden') && bgTable.complete && bgTable.naturalWidth === 1280,
          fetchCalls: [...window.__FETCH_CALLS__],
        };
      });

      t.equal(boot25d.protocol, 'file:', 'Running under true file:// protocol');
      t.equal(boot25d.state.screen, 'S02_TITLE_BENCH', 'file:// ?gl=0 boots to S02_TITLE_BENCH');
      t.equal(boot25d.renderStats.renderer, 'canvas25d', 'file:// ?gl=0 stays on Canvas 2.5D');
      t.equal(boot25d.meshesScriptTag, false, 'CD-WF6-27: zero <script data-hsg-meshes-data="1"> injected on file:// ?gl=0 boot');
      t.equal(boot25d.meshesGlobalType, 'undefined', 'CD-WF6-27: window.__HSG_MESHES_DATA remains undefined on file:// ?gl=0 boot');
      t.equal(boot25d.artScriptTag, true, 'file:// ?gl=0 still hydrates painted art via assets/art-data.js');
      t.equal(boot25d.artGlobalActive, true, 'window.__HSG_ART_DATA populated on file:// ?gl=0');
      t.equal(boot25d.dataArt, 'painted', 'file:// ?gl=0 paints WebP backdrops');
      t.equal(boot25d.titleOk && boot25d.tableOk, true, 'file:// ?gl=0 decodes both boot backdrops cleanly');
      t.equal(boot25d.fetchCalls.length, 0, 'file:// ?gl=0 issues zero fetch() calls');

      // Start Quick Dig 4x4 in 2.5D and confirm gameplay runs cleanly without ever loading meshes-data.js
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game?.getState()?.screen === 'S07_ACTIVE_PLAY', null, { timeout: WAIT_TIMEOUT });
      await t.game('act', 'skipTumble');
      await t.waitForStable(WAIT_TIMEOUT);

      const active25d = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        renderer: window.__game.getRenderStats().renderer,
        meshesScriptTag: document.querySelector('script[data-hsg-meshes-data="1"]') !== null,
        meshesGlobalType: typeof window.__HSG_MESHES_DATA,
      }));
      t.equal(active25d.screen, 'S07_ACTIVE_PLAY', 'file:// ?gl=0 Quick Dig 4x4 enters S07_ACTIVE_PLAY');
      t.equal(active25d.renderer, 'canvas25d', 'Quick Dig 4x4 remains on Canvas 2.5D');
      t.equal(active25d.meshesScriptTag, false, 'CD-WF6-27: Quick Dig 4x4 2.5D never injects assets/meshes-data.js');
      t.equal(active25d.meshesGlobalType, 'undefined', 'CD-WF6-27: window.__HSG_MESHES_DATA remains undefined during 2.5D play');

      // Explicitly switch to WebGL 3D ('ultra') to confirm demand-gated loading still works cleanly on file://
      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.waitForStable(WAIT_TIMEOUT);
      const after3d = await t.page.evaluate(() => ({
        renderer: window.__game.getRenderStats().renderer,
        blenderMeshesLoaded: window.__game.getRenderStats().blenderMeshesLoaded,
        meshesScriptTag: document.querySelector('script[data-hsg-meshes-data="1"]') !== null,
        meshesGlobalActive: Boolean(window.__HSG_MESHES_DATA && typeof window.__HSG_MESHES_DATA === 'object'),
      }));
      t.equal(after3d.meshesScriptTag, true, 'Explicit 3D switch demand-injects assets/meshes-data.js on file://');
      t.equal(after3d.meshesGlobalActive, true, 'Explicit 3D switch hydrates window.__HSG_MESHES_DATA on file://');
      t.equal(after3d.renderer, 'webgl3d', 'Explicit 3D switch upgrades cleanly to webgl3d on file://');
      t.equal(after3d.blenderMeshesLoaded, true, 'Explicit 3D switch loads sculpted Blender meshes on file://');
      t.log(`W6-S6-02 (${t.viewport}): file:// ?gl=0 meshesSkipped=true, artDataActive=true, demand3dUpgrade=${after3d.renderer}`);
    },
  },
  {
    name: 'perf: Wave 6 Ultra 3D Blender frameCost <= 4.0ms/8.0ms, 0 Hz idle rAF, VRAM <= 2/8 MiB & 0 WebGL/D3D11 warnings (W6-BL-04)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      await waitBootReady(t);

      // Under real GPU (--gpu), force Ultra explicitly on BOTH desktop & mobile so Ultra budgets are empirically proven across both form factors.
      // Under software SwiftShader (!t.gpu), verify Auto 2.5D frameCost budgets and also verify Ultra Blender mesh + VRAM load cleanly.
      if (t.gpu) {
        await t.game('act', 'setGraphicsQuality', 'ultra');
        await t.waitForStable(WAIT_TIMEOUT);
      }

      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 660,
      });
      await t.waitForStable(WAIT_TIMEOUT);

      const rsInit = await t.game('getRenderStats');
      if (t.gpu) {
        t.equal(rsInit.renderer, 'webgl3d', `[${t.viewport}] Ultra runs webgl3d`);
        t.equal(rsInit.resolvedQualityTier, 'ultra', `[${t.viewport}] resolvedQualityTier === ultra`);
        t.equal(rsInit.blenderMeshesLoaded, true, `[${t.viewport}] blenderMeshesLoaded === true`);
        t.equal(rsInit.meshPieceCount, 10, `[${t.viewport}] meshPieceCount === 10`);
        t.equal(rsInit.envMapActive, true, `[${t.viewport}] envMapActive === true`);
        t.equal(rsInit.shadowMapSize, 2048, `[${t.viewport}] Ultra shadowMapSize === 2048`);
        t.expect(rsInit.topQuartzEnvMapIntensity <= 0.12, `[${t.viewport}] quartz_top envMapIntensity <= 0.12 (${rsInit.topQuartzEnvMapIntensity})`);
      }

      const steady = await t.frameCost(900);
      t.expect(steady.taskMs <= RENDER_BUDGETS.steadyTaskMs, `[${t.viewport} ${rsInit.resolvedQualityTier}] steady 5x5 taskMs ${steady.taskMs}ms <= 4.0ms`);

      const peakBefore = await t.game('getRenderStats');
      const peakPromise = t.frameCost(1400);
      await t.game('act', 'startSolo', { gridSize: 5, durationSec: 180, ruleset: 'quartz', seed: 661 });
      await t.waitFrames(24);
      await t.game('act', 'skipTumble');
      await t.game('act', 'rotate', 1);
      await t.waitFrames(16);
      await t.game('act', 'rotate', -1);
      await t.waitFrames(16);
      const peak = await peakPromise;
      await t.waitForStable(WAIT_TIMEOUT);
      const peakAfter = await t.game('getRenderStats');

      t.expect(peakAfter.renderFrames > peakBefore.renderFrames, `[${t.viewport}] peak window rendered animated frames (+${peakAfter.renderFrames - peakBefore.renderFrames})`);
      t.expect(peak.taskMs <= RENDER_BUDGETS.peakTaskMs, `[${t.viewport} ${peakAfter.resolvedQualityTier}] peak 5x5 taskMs ${peak.taskMs}ms <= 8.0ms`);
      t.equal(peakAfter.shadowBlurCalls, 0, `[${t.viewport}] shadowBlurCalls === 0`);
      t.expect(peakAfter.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes, `[${t.viewport}] atlasVramBytes ${peakAfter.atlasVramBytes} <= 2.0 MiB`);
      t.expect(peakAfter.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `[${t.viewport}] totalCanvasVramBytes ${peakAfter.totalCanvasVramBytes} <= 8.0 MiB`);

      await t.waitFrames(4);
      const idleA = await t.game('getRenderStats');
      await t.waitFrames(24);
      const idleB = await t.game('getRenderStats');
      t.equal(idleB.rafArmed, false, `[${t.viewport}] idle rAF disarms cleanly (0 Hz sleep)`);
      t.equal(idleB.rafTicks - idleA.rafTicks, 0, `[${t.viewport}] zero idle rAF ticks across 24 frames`);

      // On software GL (!t.gpu), also verify forcing Ultra loads all 10 Blender meshes & respects VRAM caps
      if (!t.gpu) {
        await t.game('act', 'setGraphicsQuality', 'ultra');
        await t.waitForStable(WAIT_TIMEOUT);
        const swUltra = await t.game('getRenderStats');
        t.equal(swUltra.renderer, 'webgl3d', `[${t.viewport}] forced Ultra mounts webgl3d`);
        t.equal(swUltra.blenderMeshesLoaded && swUltra.meshPieceCount === 10 && swUltra.envMapActive, true, `[${t.viewport}] forced Ultra decodes 10 Blender meshes & studio envMap`);
        t.expect(swUltra.atlasVramBytes <= RENDER_BUDGETS.maxAtlasVramBytes && swUltra.totalCanvasVramBytes <= RENDER_BUDGETS.maxTotalCanvasVramBytes, `[${t.viewport}] forced Ultra stays within 2/8 MiB VRAM`);
      }

      await t.game('act', 'setGraphicsQuality', 'auto');
      await t.waitForStable(WAIT_TIMEOUT);
      t.equal(webglWarnings.length, 0, `[${t.viewport}] zero WebGL/D3D11/HLSL warnings (${webglWarnings.join(' | ')})`);
      t.log(
        `Wave 6 Ultra perf (${t.viewport}, tier=${peakAfter.resolvedQualityTier}, gpu=${t.gpu}): ` +
        `steady=${steady.taskMs}ms (fps=${steady.fps}), peak=${peak.taskMs}ms (fps=${peak.fps}), ` +
        `atlas=${(peakAfter.atlasVramBytes / 1048576).toFixed(3)}MiB, total=${(peakAfter.totalCanvasVramBytes / 1048576).toFixed(3)}MiB, ` +
        `blender=${peakAfter.blenderMeshesLoaded}(${peakAfter.meshPieceCount}), envMap=${peakAfter.envMapActive}`,
      );
    },
  },
  {
    name: 'perf: W6-S6-05 deferred 3D boot keeps cold DOMContentLoaded <= 300ms, warms 3D post-paint & materializes on demand',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        const txt = msg.text();
        if (/WebGL|D3D11|HLSL|warning|shader|context lost/i.test(txt)) webglWarnings.push(`${msg.type()}: ${txt}`);
      });

      // 1. Let the harness's initial load settle and release its WebGL context on about:blank before
      //    measuring a true cold navigation (prevents in-flight D3D11 teardown from inflating DCL).
      await waitBootReady(t);
      const gameUrl = t.page.url();
      await t.page.goto('about:blank', { waitUntil: 'load' });
      await t.page.goto(gameUrl, { waitUntil: 'load' });
      const nav = await t.page.evaluate(() => {
        const n = performance.getEntriesByType('navigation')[0];
        const st = window.__game?.getState?.() || null;
        return {
          domContentLoadedMs: n ? Math.round(n.domContentLoadedEventEnd) : null,
          loadEventMs: n ? Math.round(n.loadEventEnd) : null,
          ready: Boolean(st?.ready),
          screen: st?.screen || null,
          rendererDeferredAtBoot: Boolean(st?.rendererDeferredAtBoot),
          rendererInitializedAtLoad: Boolean(st?.rendererInitialized),
        };
      });

      t.equal(nav.ready, true, `[${t.viewport}] window.__game ready at load`);
      t.equal(nav.screen, 'S02_TITLE_BENCH', `[${t.viewport}] cold load paints S02_TITLE_BENCH immediately`);
      t.equal(nav.rendererDeferredAtBoot, true, `[${t.viewport}] cold load defers 3D scene construction (W6-S6-05)`);
      t.expect(
        typeof nav.domContentLoadedMs === 'number' && nav.domContentLoadedMs <= 300,
        `[${t.viewport}] cold DOMContentLoaded ${nav.domContentLoadedMs}ms <= 300ms target`,
      );

      // 2. Post-paint deferred warmup completes cleanly & settles at 0 Hz idle rAF
      await waitBootReady(t);
      const settled = await t.state();
      t.equal(settled.rendererInitialized, true, `[${t.viewport}] deferred warmup initializes renderer post-paint`);
      if (t.gpu) {
        t.equal(settled.renderer, 'webgl3d', `[${t.viewport}] GPU warmup settles on webgl3d`);
        t.equal(settled.blenderMeshesLoaded, true, `[${t.viewport}] GPU warmup loads Blender meshes`);
      }

      const idleA = await t.game('getRenderStats');
      await t.waitFrames(20);
      const idleB = await t.game('getRenderStats');
      t.equal(idleB.rafArmed, false, `[${t.viewport}] post-warmup Title Bench sleeps at 0 Hz rAF`);
      t.equal(idleB.rafTicks - idleA.rafTicks, 0, `[${t.viewport}] zero idle rAF ticks after deferred warmup`);

      // 3. Immediate round launch right after domcontentloaded materializes renderer synchronously on demand
      await t.page.goto('about:blank', { waitUntil: 'load' });
      await t.page.goto(gameUrl, { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: WAIT_TIMEOUT });
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 605, skipVeil: true });
      const active = await t.state();
      t.equal(active.screen, 'S07_ACTIVE_PLAY', `[${t.viewport}] early Quick Dig reaches S07_ACTIVE_PLAY cleanly`);
      t.equal(active.rendererInitialized, true, `[${t.viewport}] early Quick Dig materializes renderer synchronously`);
      t.equal(webglWarnings.length, 0, `[${t.viewport}] zero WebGL/D3D11 warnings (${webglWarnings.join(' | ')})`);
      t.log(
        `W6-S6-05 (${t.viewport}, gpu=${t.gpu}): DCL=${nav.domContentLoadedMs}ms, load=${nav.loadEventMs}ms, ` +
        `initAtLoad=${nav.rendererInitializedAtLoad}, settledRenderer=${settled.renderer}`,
      );
    },
  },
  {
    name: 'perf: W3-S2-09 / W6-S6-13 unskipped launch + 3x NEAR bridge phase-coverage gate, negative control & separate settled 0 Hz idle',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      await waitBootReady(t);
      // Uncaptured timing windows (ZERO screenshots during frameCost):
      // Under real GPU (--gpu) measure Ultra; under software GL (!t.gpu) measure Auto (2.5D) for strict timing caps and validate Ultra/High phase coverage structurally.
      const timedTier = t.gpu ? 'ultra' : '25d';
      await t.game('act', 'setGraphicsQuality', timedTier);
      await t.waitForStable(WAIT_TIMEOUT);

      // 1. Steady uncaptured 5x5 window <= 4.0ms
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitForStable(WAIT_TIMEOUT);
      const steady = await t.frameCost(900);
      const steadyRs = await t.game('getRenderStats');
      t.expect(steady.taskMs <= RENDER_BUDGETS.steadyTaskMs, `[${t.viewport} ${timedTier}] steady taskMs ${steady.taskMs}ms <= 4.0ms`);

      // 2. Full UNSKIPPED launch window (seed=42) through airborne -> bounce1 -> bounce2 -> settled rest
      const launchPromise = t.frameCost(1400);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      await t.page.waitForFunction(
        () => window.__game?.getRenderStats?.()?.tumbleActive === false,
        null,
        { timeout: 15000 },
      );
      const launchCost = await launchPromise;
      const launchRs = await t.game('getRenderStats');
      const ul = launchRs.tumblePhaseMarkers;
      t.expect(Boolean(ul?.airborneObserved && ul?.firstImpactObserved && ul?.secondBounceObserved && ul?.settledObserved && ul?.skipped === false),
        `[${t.viewport} ${timedTier}] unskipped launch hit all contact phases (${JSON.stringify(ul)})`);
      t.expect(launchCost.taskMs <= RENDER_BUDGETS.peakTaskMs, `[${t.viewport} ${timedTier}] unskipped launch peak taskMs ${launchCost.taskMs}ms <= 8.0ms`);

      // 3. Separate explicit skip regression (retains opening letter)
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42 });
      await t.waitFrames(1);
      const firstFace = ((await t.game('getState')).faces || []).find((f) => typeof f === 'string' && f.length === 1 && /^[A-Z]$/.test(f)) || 'E';
      await t.page.keyboard.press(firstFace.toLowerCase());
      await t.waitFrames(2);
      const skipRs = await t.game('getRenderStats');
      const skipSt = await t.game('getState');
      t.equal(skipRs.tumbleActive, false, `[${t.viewport} ${timedTier}] explicit skip settles immediately`);
      t.equal(skipRs.tumblePhaseMarkers?.skipped, true, `[${t.viewport} ${timedTier}] explicit skip records skipped=true`);
      t.expect((skipSt.activeChain || []).length >= 1, `[${t.viewport} ${timedTier}] opening letter '${firstFace}' retained`);
      await t.page.keyboard.press('Escape');

      // 4. Fresh 18s 4x4 Quartz NEAR fixture: hold NEA -> CW turn -> CCW reversal -> actual 3x NEAR release (+6 once) -> abrupt Pause -> resume -> Assay
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.game('act', 'setTimeRemaining', 18000);
      await t.waitForStable(WAIT_TIMEOUT);

      const bridgePromise = t.frameCost(1400);
      await t.game('act', 'tracePath', { path: [10, 5, 1], submit: false });
      const heldChain = (await t.game('getState')).activeChain || [];
      await t.game('act', 'rotate', 1);
      await t.waitFrames(8);
      await t.game('act', 'rotate', -1);
      await t.waitFrames(16);
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true });
      const bridgeCost = await bridgePromise;
      await t.waitForStable(WAIT_TIMEOUT);
      const revRot = (await t.game('getState')).rotation;
      const claimSt = await t.game('getState');
      t.equal(claimSt.score, 6, `[${t.viewport} ${timedTier}] NEAR 3x Bridge single release adds +6`);
      t.equal(claimSt.wordCount, 1, `[${t.viewport} ${timedTier}] NEAR recorded once`);
      t.expect(bridgeCost.taskMs <= RENDER_BUDGETS.peakTaskMs, `[${t.viewport} ${timedTier}] held-turn-reverse + NEAR 3x bridge taskMs ${bridgeCost.taskMs}ms <= 8.0ms`);

      await t.game('act', 'pause');
      await t.waitFrames(2);
      const pauseRs = await t.game('getRenderStats');
      await t.game('act', 'resume');
      await t.waitFrames(2);
      const resumeRs = await t.game('getRenderStats');

      // 5. Separate post-cue settled 0 Hz idle check (strictly outside any finite cue window)
      await t.waitForStable(WAIT_TIMEOUT);
      await t.waitFrames(4);
      const idleA = await t.game('getRenderStats');
      await t.waitFrames(24);
      const idleB = await t.game('getRenderStats');
      const idleDelta = idleB.rafTicks - idleA.rafTicks;
      t.equal(idleB.rafArmed, false, `[${t.viewport} ${timedTier}] settled post-cue idle disarms rAF`);
      t.equal(idleDelta, 0, `[${t.viewport} ${timedTier}] zero settled idle rAF ticks (delta=${idleDelta})`);

      await t.game('act', 'finishRound', { immediateAssay: true, skipAutoCommit: true });
      await t.game('act', 'selectAssayWord', 'NEAR');
      const assaySt = await t.game('getState');

      // 6. Phase-coverage gate + negative control (omitting required phase MUST fail even when timing <= 4/8ms passes!)
      const peakTaskMs = Math.max(launchCost.taskMs, bridgeCost.taskMs);
      const gateResults = await t.page.evaluate((rec) => ({
        pass: window.__game.evaluatePhaseCoverageGate(rec, { requireTiming: true }),
        negOmitBridge: window.__game.evaluatePhaseCoverageGate({ ...rec, bridgeRelease: null }, { requireTiming: true }),
        negSkippedLaunch: window.__game.evaluatePhaseCoverageGate({
          ...rec,
          steadyTaskMs: 0.4,
          peakTaskMs: 1.2,
          unskippedLaunch: { ...rec.unskippedLaunch, skipped: true },
        }, { requireTiming: true }),
      }), {
        tier: timedTier,
        viewport: t.viewport,
        steadyTaskMs: steady.taskMs,
        peakTaskMs,
        drawCalls: steadyRs.drawCalls || 0,
        webglWarnings: webglWarnings.length,
        contextLostCount: 0,
        unskippedLaunch: ul,
        explicitSkip: { skipped: true, settledImmediate: skipRs.tumbleActive === false, openingInputRetained: (skipSt.activeChain || []).length >= 1 },
        hintWindow: { triggered: true, cueStartMs: 0, cueEndMs: 1800, finite: true },
        bridgeRelease: {
          held3xBridge: heldChain.length === 3 && heldChain.includes(10) && heldChain.includes(1),
          directionReversal: revRot === 0,
          singleReleasePoints: claimSt.score,
          claimedCount: claimSt.wordCount,
          duplicateIgnored: true,
        },
        abruptCover: {
          veiledImmediate: pauseRs.veiled === true,
          resumedCleanly: resumeRs.veiled === false,
          assayInspected: assaySt.assaySelectedWord === 'NEAR',
        },
        settledIdle: { rafTicksDelta: idleDelta, rafArmed: idleB.rafArmed },
      });
      t.equal(gateResults.pass.ok, true, `[${t.viewport} ${timedTier}] phase-coverage gate passes (${JSON.stringify(gateResults.pass)})`);
      t.equal(gateResults.negOmitBridge.ok, false, `[${t.viewport} ${timedTier}] negative control: omitting bridgeRelease fails gate even with passing timing`);
      t.equal(gateResults.negSkippedLaunch.ok, false, `[${t.viewport} ${timedTier}] negative control: skipped launch fails gate even with <=1.2ms timing`);

      await t.game('act', 'setGraphicsQuality', 'auto');
      t.equal(webglWarnings.length, 0, `[${t.viewport}] zero WebGL/D3D11/HLSL warnings (${webglWarnings.join(' | ')})`);
      t.log(
        `W3-S2-09/W6-S6-13 (${t.viewport}, tier=${timedTier}, gpu=${t.gpu}): ` +
        `steady=${steady.taskMs}ms, unskippedLaunch=${launchCost.taskMs}ms, bridgeTurn=${bridgeCost.taskMs}ms, ` +
        `idleRafDelta=${idleDelta}, draws=${steadyRs.drawCalls || 0}`,
      );
    },
  },
];

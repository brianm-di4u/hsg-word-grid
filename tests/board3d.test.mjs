// W5-OD-01B / W6-BL-04 Live Real-GPU WebGL 3D Cedar Workbench, Blender 5.2 Meshes, Quality Tiers, Pre-Round Tumble, Pause Veil & ARIA/Raycast Suite.
// Exercises src/js/board3d.js directly and via built index.html inside Chromium (--gpu hardware ANGLE or fallback software GL):
// - All 10 Blender 5.2 LTS sculpted meshes, studio reflection probe (envMapActive), zero D3D11/HLSL/WebGL warnings
// - Live Ultra <-> High <-> 2.5D hot-switching (2048px vs 1024px shadows, anisotropy, bump maps, vein collar detail, zero GPU leaks)
// - Angled 3D cedar workbench + deep cedar sluice + 6-sided chamfered clear-quartz cubes + ambient props
// - Deterministic physical pre-round 3D cube tumble, skipTumble(), and reduced-motion instant settle
// - Random vs Aligned cube orientations with engraved underlines & smooth 90-degree physical 3D rotation
// - 2x Vein / 3x Twin-Vein Bridge recessed floor conduits, 3D shimmer motes, Assay Review (#969B93 dim), 0ms Pause Veil
// - 1:1 ARIA gridcell overlay alignment and exact raycastCell() hit-testing on 4x4 & 5x5 across desktop & mobile

const FACES_4X4 = [
  'Qu', 'A', 'R', 'T',
  'M',  'W', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'U', 'S',
];

const FACES_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'M',  'W', 'Z', 'O', 'P',
  'P',  'I', 'N', 'E', 'R',
  'C',  'L', 'U', 'H', 'X',
  'V',  'E', 'I', 'N', 'D',
];

const ORIENTS_4X4 = [0, 90, 180, 270, 90, 180, 270, 0, 180, 270, 0, 90, 270, 0, 90, 180];
const ORIENTS_5X5 = [
  0, 90, 180, 270, 0,
  90, 180, 270, 0, 90,
  180, 270, 0, 90, 180,
  270, 0, 90, 180, 270,
  0, 90, 180, 270, 0,
];

function makeCubeFaces(faces) {
  const sib = ['E', 'A', 'R', 'T', 'S', 'O', 'I', 'N', 'L', 'D'];
  return faces.map((f, i) => [
    f,
    sib[(i + 1) % sib.length],
    sib[(i + 3) % sib.length],
    sib[(i + 5) % sib.length],
    sib[(i + 7) % sib.length],
    sib[(i + 9) % sib.length],
  ]);
}

async function flushSoftwareGl(t) {
  if (t.gpu) return;
  await t.page.evaluate(() => {
    const gl = window.__b3d?.canvas?.getContext?.('webgl2') || window.__b3d?.canvas?.getContext?.('webgl');
    if (gl && typeof gl.finish === 'function') gl.finish();
  });
  await t.waitFrames(1);
}

export const tests = [
  {
    name: 'board3d: real-GPU 3D cedar workbench, pre-round tumble, 4x4 & 5x5 raycast/ARIA parity, Assay & 0ms Pause Veil',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          // Under software SwiftShader (!t.gpu), Playwright's page.screenshot() triggers a benign driver
          // ReadPixels advisory. Under real GPU (--gpu), ZERO warnings of any kind are permitted.
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      const cubeFaces4 = makeCubeFaces(FACES_4X4);
      const cubeFaces5 = makeCubeFaces(FACES_5X5);

      // Mount full-viewport 3D test stage and load board3d.js + real cedar tabletop art via local harness origin
      const boot = await t.page.evaluate(async ({ faces4, cubeFaces4, orients4, isGpu }) => {
        // index.html now bundles three-lib.js inline; clear Three's global multi-import guard so this
        // isolated standalone ESM unit check can import src/js/board3d.js cleanly without a duplicate warning.
        try { delete window.__THREE__; } catch {}
        const board3d = await import('./src/js/board3d.js');
        const { CLOCK_MODES, createVirtualClock } = await import('./src/js/clock.js');
        const { createParticlePool } = await import('./src/js/particles.js');

        // Verify probe() honors real GPU (--gpu) vs default headless SwiftShader, and ?gl=0 / force='off'
        const rawProbe = board3d.probe();
        const offProbe = board3d.probe('off');

        // Build clean full-viewport isolated 3D test stage
        const stage = document.createElement('div');
        stage.id = 'board3d-test-stage';
        stage.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#142117;overflow:hidden;';

        const canvas = document.createElement('canvas');
        canvas.id = 'board3d-canvas';
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';

        const ariaGrid = document.createElement('div');
        ariaGrid.id = 'board3d-aria-grid';
        ariaGrid.setAttribute('role', 'grid');
        ariaGrid.style.cssText = 'position:absolute;inset:0;pointer-events:auto;';

        stage.appendChild(canvas);
        stage.appendChild(ariaGrid);
        document.body.appendChild(stage);

        // Load real Ouachita cedar tabletop artwork
        const tableImg = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = './assets/bg-table-cedar.webp';
        });

        // W6-S6-03: software-GL / 2.5D boots intentionally skip loading assets/meshes-data.js at startup.
        // Because this standalone ESM test forces 3D via board3d.createBoard3DRenderer(), load meshes-data.js
        // on demand via a classic <script> whenever window.__HSG_MESHES_DATA is not yet populated.
        if (!window.__HSG_MESHES_DATA || typeof window.__HSG_MESHES_DATA !== 'object') {
          await new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-hsg-meshes-data="1"]');
            if (existing) {
              if (window.__HSG_MESHES_DATA && typeof window.__HSG_MESHES_DATA === 'object') {
                resolve();
                return;
              }
              existing.addEventListener('load', () => resolve(), { once: true });
              existing.addEventListener('error', () => reject(new Error('Failed to load ./assets/meshes-data.js')), { once: true });
              return;
            }
            const sc = document.createElement('script');
            sc.src = './assets/meshes-data.js';
            sc.setAttribute('data-hsg-meshes-data', '1');
            sc.onload = () => resolve();
            sc.onerror = () => reject(new Error('Failed to load ./assets/meshes-data.js'));
            document.head.appendChild(sc);
          });
        }

        const clock = createVirtualClock({ mode: CLOCK_MODES.FROZEN_DETERMINISTIC });
        const particles = createParticlePool({ clock });

        // Under --gpu we use native probe (no force); under software headless we force 'on' so 3D code still runs
        const forceFlag = rawProbe.ok ? undefined : 'on';
        const r3d = board3d.createBoard3DRenderer({
          canvas,
          clock,
          particles,
          forceWebGL: forceFlag,
          preserveDrawingBuffer: true,
          tableArtImage: tableImg,
          width: window.innerWidth,
          height: window.innerHeight,
          dpr: window.devicePixelRatio || 1,
          gridSize: 4,
          seed: 20261203,
          faces: faces4,
          cubeFaces: cubeFaces4,
          cubeOrientations: orients4,
          veinIndices: [1, 10],
          orientationMode: 'random',
          ruleset: 'quartz',
          dailyDateStr: '2026-12-03',
          startVeiled: true,
        });

        window.__b3d = { board3d, r3d, particles, canvas, ariaGrid, stage, clock };
        return {
          rawProbe,
          offProbe,
          ok: r3d.ok,
          reason: r3d.reason || null,
          tableImgLoaded: Boolean(tableImg && tableImg.naturalWidth > 0),
          initStats: r3d.ok ? r3d.getRenderStats() : null,
          isGpu,
        };
      }, { faces4: FACES_4X4, cubeFaces4, orients4: ORIENTS_4X4, isGpu: t.gpu });

      t.expect(boot.offProbe.ok === false && boot.offProbe.why === 'off', 'probe("off") disables 3D cleanly');
      t.expect(boot.tableImgLoaded, 'assets/bg-table-cedar.webp loaded cleanly onto 3D workbench');
      if (t.gpu) {
        t.expect(boot.rawProbe.ok === true, `real GPU (--gpu) must pass probe(): got ${JSON.stringify(boot.rawProbe)}`);
        t.expect(!/swiftshader|llvmpipe/i.test(boot.rawProbe.name || ''), `real GPU must not use software GL: ${boot.rawProbe.name}`);
        t.log(`Real GPU WebGL active: ${boot.rawProbe.name}`);
      } else {
        t.expect(boot.rawProbe.ok === false && boot.rawProbe.why === 'software-gl',
          `software headless without --gpu must reject SwiftShader cleanly: got ${JSON.stringify(boot.rawProbe)}`);
        t.log(`Software-GL probe result: ${JSON.stringify(boot.rawProbe)}`);
      }
      t.expect(boot.ok === true, `createBoard3DRenderer succeeded (reason=${boot.reason})`);
      t.expect(boot.initStats.veiled === true && boot.initStats.veilVisible === true && boot.initStats.cubesVisible === false,
        'initial veiled state hides all cubes with 0-leak cedar lid');
      t.equal(boot.initStats.blenderMeshesLoaded, true, 'W6-BL-04: all Blender 5.2 meshes loaded cleanly');
      t.equal(boot.initStats.meshPieceCount, 10, 'W6-BL-04: exact 10 Blender sculpted pieces decoded');
      t.equal(boot.initStats.envMapActive, true, 'W6-BL-04: Ouachita studio reflection probe active');
      t.expect(boot.initStats.topQuartzEnvMapIntensity <= 0.12, `W6-BL-04: quartz_top envMapIntensity <= 0.12 (got ${boot.initStats.topQuartzEnvMapIntensity})`);
      t.equal(boot.initStats.qualityTier, 'ultra', 'isolated board3d defaults to ultra quality tier');
      t.equal(boot.initStats.shadowMapSize, 2048, 'Ultra tier configures 2048px PCF shadow map');
      t.equal(boot.initStats.bumpMapsActive, true, 'Ultra tier enables procedural micro-PBR bump maps');
      t.equal(boot.initStats.veinCollarDetail, 'full', 'Ultra tier enables full vein_collar diamond pips');

      // 1. Pre-round 3D cube tumble: start -> mid-tumble capture -> deterministic settle
      const midTumble = await t.page.evaluate(() => {
        const { r3d } = window.__b3d;
        window.__tumbleDone = null;
        const meta = r3d.startTumble({
          seed: 20261203,
          onComplete: (info) => { window.__tumbleDone = info; },
        });
        // Step deterministically to 260ms (peak airborne tumble)
        r3d.step(130);
        r3d.step(130);
        r3d.renderFrame();
        return { meta, stats: r3d.getRenderStats(), done: window.__tumbleDone };
      });

      t.expect(midTumble.meta.durationMs >= 700 && midTumble.meta.durationMs <= 850,
        `tumble duration within 700-850ms: got ${midTumble.meta.durationMs}`);
      t.expect(midTumble.meta.landingTimestampsMs.length >= 1 && midTumble.meta.landingTimestampsMs.length <= 8,
        'tumble emits 1..8 sorted clatter landing timestamps');
      t.expect(midTumble.stats.tumbleActive === true, 'tumble active mid-flight at 260ms');
      t.expect(midTumble.done === null, 'onComplete has not fired mid-tumble');

      if (t.viewport === 'desktop') {
        await flushSoftwareGl(t);
        await t.shot('board3d-tumble-mid', { wait: false });
      }

      // Finish tumble deterministically and verify active trace + 3D motes + ambient props
      const settled4 = await t.page.evaluate(() => {
        const { r3d, particles } = window.__b3d;
        for (let i = 0; i < 4; i++) r3d.step(150);
        r3d.setState({ tracePath: [0, 1, 5, 10, 14] });
        particles.spawnBurst({
          kind: 'claim',
          wordLength: 5,
          isBridge: true,
          cubes: [
            { cellIndex: 1, cx: 0, cy: 0 },
            { cellIndex: 10, cx: 0, cy: 0 },
            { cellIndex: 14, cx: 0, cy: 0 },
          ],
          cubeSize: 80,
        });
        particles.step(80);
        r3d.renderFrame();
        return {
          done: window.__tumbleDone,
          stats: r3d.getRenderStats(),
          layout: r3d.getLayout(),
        };
      });

      t.expect(settled4.stats.tumbleActive === false, 'tumble settles cleanly after 860ms');
      t.expect(settled4.done && settled4.done.skipped === false, 'tumble onComplete fired once without skip');
      t.expect(settled4.stats.activeMotes > 0, '3D shimmer motes active on Twin-Vein Bridge burst');
      // W6-S4-02: Physical IOR 1.544 clear quartz / IOR 1.52 optical loupe glass & glare-free top crown
      t.equal(settled4.stats.quartzIor, 1.544, 'W6-S4-02: clear quartz cluster uses crystalline quartz IOR 1.544');
      t.expect(settled4.stats.quartzTransmission >= 0.70, `W6-S4-02: clear quartz physical transmission (${settled4.stats.quartzTransmission}) >= 0.70`);
      t.equal(settled4.stats.bevelIor, 1.544, 'W6-S4-02: quartz cube bevel shoulders use IOR 1.544');
      t.expect(settled4.stats.bevelTransmission > 0, `W6-S4-02: quartz cube bevel shoulders have subtle physical transmission (${settled4.stats.bevelTransmission})`);
      t.equal(settled4.stats.loupeIor, 1.52, 'W6-S4-02: optical loupe lens uses crown-glass IOR 1.52');
      t.expect(settled4.stats.loupeTransmission >= 0.90, `W6-S4-02: optical loupe lens transmission (${settled4.stats.loupeTransmission}) >= 0.90`);
      t.expect(settled4.stats.topQuartzEnvMapIntensity <= 0.10, `Ruling 21: topQuartzMat stays matte glare-free (${settled4.stats.topQuartzEnvMapIntensity} <= 0.10)`);
      if (t.viewport === 'desktop') {
        t.expect(
          settled4.stats.propsVisible.quartz && settled4.stats.propsVisible.loupe && settled4.stats.propsVisible.notebook,
          `desktop wide screen displays all 3 ambient props: ${JSON.stringify(settled4.stats.propsVisible)}`,
        );
      } else {
        t.expect(
          !settled4.stats.propsVisible.quartz && !settled4.stats.propsVisible.loupe && !settled4.stats.propsVisible.notebook,
          `mobile portrait cleanly hides side props to maximize tray: ${JSON.stringify(settled4.stats.propsVisible)}`,
        );
      }

      await flushSoftwareGl(t);
      await t.shot('board3d-4x4-active', { wait: false });

      // 1b. Verify live Ultra <-> High in-place switching with zero GPU texture/geometry leaks (W6-BL-02 / W6-BL-04)
      const qSwitch = await t.page.evaluate(() => {
        const { r3d } = window.__b3d;
        const u0 = r3d.getRenderStats();
        r3d.setQuality('high');
        r3d.renderFrame();
        const h1 = r3d.getRenderStats();
        r3d.setQuality('ultra');
        r3d.renderFrame();
        const u1 = r3d.getRenderStats();
        r3d.setQuality('high');
        r3d.renderFrame();
        r3d.setQuality('ultra');
        r3d.renderFrame();
        const u2 = r3d.getRenderStats();
        return { u0, h1, u1, u2 };
      });
      t.equal(qSwitch.h1.qualityTier, 'high', 'setQuality("high") switches live to High tier');
      t.equal(qSwitch.h1.shadowMapSize, 1024, 'High tier configures 1024px shadow map');
      t.expect(qSwitch.h1.anisotropy <= 8, `High tier caps anisotropy <= 8 (got ${qSwitch.h1.anisotropy})`);
      t.equal(qSwitch.h1.bumpMapsActive, false, 'High tier disables procedural bump maps');
      t.equal(qSwitch.h1.veinCollarDetail, 'simple', 'High tier uses simple vein collar');
      t.equal(qSwitch.h1.envMapActive, true, 'High tier retains studio reflection probe');
      t.equal(qSwitch.h1.blenderMeshesLoaded && qSwitch.h1.meshPieceCount === 10, true, 'High tier keeps all 10 Blender meshes');
      t.equal(qSwitch.u2.qualityTier, 'ultra', 'setQuality("ultra") restores Ultra tier');
      t.equal(qSwitch.u2.shadowMapSize, 2048, 'Ultra tier restores 2048px shadow map');
      t.equal(qSwitch.u2.bumpMapsActive, true, 'Ultra tier restores bump maps');
      t.equal(qSwitch.u2.veinCollarDetail, 'full', 'Ultra tier restores full vein collar');
      t.equal(qSwitch.u2.gpuTextures, qSwitch.u1.gpuTextures, `Ultra<->High cycle leaks 0 GPU textures (${qSwitch.u1.gpuTextures} -> ${qSwitch.u2.gpuTextures})`);
      t.equal(qSwitch.u2.gpuGeometries, qSwitch.u1.gpuGeometries, `Ultra<->High cycle leaks 0 GPU geometries (${qSwitch.u1.gpuGeometries} -> ${qSwitch.u2.gpuGeometries})`);

      // 2. Verify 4x4 raycast + 1:1 ARIA gridcell overlay alignment at rot=0 AND after smooth 3D 90-deg rotate (rot=1)
      const align4 = await t.page.evaluate(() => {
        const { r3d, ariaGrid, canvas } = window.__b3d;
        const mountOverlay = () => {
          const rects = r3d.projectCellRects();
          const box = canvas.getBoundingClientRect();
          ariaGrid.innerHTML = '';
          for (const rect of rects) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.setAttribute('role', 'gridcell');
            btn.dataset.vidx = String(rect.vIdx);
            btn.dataset.logical = String(rect.logicalIdx);
            btn.style.cssText = `position:absolute;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px;background:transparent;border:0;padding:0;margin:0;`;
            ariaGrid.appendChild(btn);
          }
          let rayMatches = 0;
          let domMatches = 0;
          let minCellPx = Infinity;
          for (const rect of rects) {
            minCellPx = Math.min(minCellPx, rect.width, rect.height);
            const clientX = box.left + rect.cx;
            const clientY = box.top + rect.cy;
            const hit = r3d.raycastCell(clientX, clientY);
            if (hit && hit.vIdx === rect.vIdx && hit.logicalIdx === rect.logicalIdx) rayMatches++;
            const el = document.elementFromPoint(clientX, clientY);
            if (el && Number(el.dataset.vidx) === rect.vIdx && Number(el.dataset.logical) === rect.logicalIdx) domMatches++;
          }
          return { total: rects.length, rayMatches, domMatches, minCellPx: +minCellPx.toFixed(1) };
        };

        const rot0 = mountOverlay();
        let rotDoneVal = null;
        r3d.rotate(1, { onComplete: (v) => { rotDoneVal = v; } });
        r3d.step(90);
        r3d.renderFrame();
        const midRot = r3d.getRenderStats().rotating;
        r3d.step(110);
        r3d.renderFrame();
        const rot1 = mountOverlay();
        return { rot0, midRot, rotDoneVal, rot1, finalRot: r3d.getRenderStats().rotation };
      });

      t.expect(align4.rot0.rayMatches === 16 && align4.rot0.domMatches === 16,
        `4x4 rot=0 exact 16/16 raycast & ARIA overlay match: ${JSON.stringify(align4.rot0)}`);
      t.expect(align4.midRot === true, '3D tray rotation animates smoothly mid-turn');
      t.expect(align4.rotDoneVal === 1 && align4.finalRot === 1, '3D tray rotation settles onto rotation=1');
      t.expect(align4.rot1.rayMatches === 16 && align4.rot1.domMatches === 16,
        `4x4 rot=1 exact 16/16 raycast & ARIA overlay match: ${JSON.stringify(align4.rot1)}`);

      // 3. Test skipTumble() and reduced-motion instant settle
      const skipAndReduced = await t.page.evaluate(() => {
        const { r3d } = window.__b3d;
        let skipCb = null;
        r3d.startTumble({ seed: 777, onComplete: (info) => { skipCb = info; } });
        const didSkip = r3d.skipTumble();
        const activeAfterSkip = r3d.isTumbling();

        let redCb = null;
        r3d.setState({ motionProfile: 'reduced' });
        const redMeta = r3d.startTumble({ seed: 888, onComplete: (info) => { redCb = info; } });
        const activeAfterRed = r3d.isTumbling();
        r3d.setState({ motionProfile: 'full' });
        return { didSkip, activeAfterSkip, skipCb, redMeta, activeAfterRed, redCb };
      });

      t.expect(skipAndReduced.didSkip && !skipAndReduced.activeAfterSkip && skipAndReduced.skipCb?.skipped === true,
        'skipTumble() snaps immediately to settled cubes and fires onComplete({ skipped: true })');
      t.expect(skipAndReduced.redMeta.durationMs === 0 && !skipAndReduced.activeAfterRed && skipAndReduced.redCb?.instant === true,
        'reduced-motion tumble settles instantaneously in 0ms');

      // 4. Switch to 5x5 Quick Dig (Random orientations + engraved underlines) & verify 25/25 raycast + ARIA alignment
      const align5 = await t.page.evaluate(({ faces5, cubeFaces5, orients5 }) => {
        const { r3d, particles, ariaGrid, canvas } = window.__b3d;
        particles.purgeAll();
        r3d.setBoard({
          gridSize: 5,
          faces: faces5,
          cubeFaces: cubeFaces5,
          cubeOrientations: orients5,
          veinIndices: [3, 18],
          orientationMode: 'random',
          ruleset: 'quartz',
          rotation: 0,
        });
        r3d.setState({ tracePath: [], assayPath: [], isAssay: false, veiled: false });
        r3d.renderFrame();

        const rects = r3d.projectCellRects();
        const box = canvas.getBoundingClientRect();
        ariaGrid.innerHTML = '';
        for (const rect of rects) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('role', 'gridcell');
          btn.dataset.vidx = String(rect.vIdx);
          btn.dataset.logical = String(rect.logicalIdx);
          btn.style.cssText = `position:absolute;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px;background:transparent;border:0;padding:0;margin:0;`;
          ariaGrid.appendChild(btn);
        }
        let rayMatches = 0;
        let domMatches = 0;
        let minWidth = Infinity;
        let minHeight = Infinity;
        for (const rect of rects) {
          minWidth = Math.min(minWidth, rect.width);
          minHeight = Math.min(minHeight, rect.height);
          const clientX = box.left + rect.cx;
          const clientY = box.top + rect.cy;
          const hit = r3d.raycastCell(clientX, clientY);
          if (hit && hit.vIdx === rect.vIdx && hit.logicalIdx === rect.logicalIdx) rayMatches++;
          const el = document.elementFromPoint(clientX, clientY);
          if (el && Number(el.dataset.vidx) === rect.vIdx && Number(el.dataset.logical) === rect.logicalIdx) domMatches++;
        }
        return {
          total: rects.length,
          rayMatches,
          domMatches,
          minWidth: +minWidth.toFixed(1),
          minHeight: +minHeight.toFixed(1),
          stats: r3d.getRenderStats(),
        };
      }, { faces5: FACES_5X5, cubeFaces5, orients5: ORIENTS_5X5 });

      t.expect(align5.total === 25 && align5.rayMatches === 25 && align5.domMatches === 25,
        `5x5 exact 25/25 raycast & ARIA overlay match: ${JSON.stringify(align5)}`);
      t.expect(align5.minWidth >= 44 && align5.minHeight >= 44,
        `5x5 projected cell touch targets >= 44px on ${t.viewport}: got ${align5.minWidth}x${align5.minHeight}px`);
      t.log(`5x5 ${t.viewport} min projected cell: ${align5.minWidth}x${align5.minHeight}px, drawCalls=${align5.stats.drawCalls}, tris=${align5.stats.triangles}, gpuGeos=${align5.stats.gpuGeometries}`);
      t.expect(
        align5.stats.drawCalls <= 90,
        `W6-S6-01: 5x5 ${t.viewport} drawCalls (${align5.stats.drawCalls}) <= 90`,
      );

      // W6-S6-01: Zero per-drag / per-Assay-word GPU geometry allocation churn across trace steps & Assay switches
      const poolChurn = await t.page.evaluate(() => {
        const { r3d } = window.__b3d;
        r3d.setState({ isAssay: false, tracePath: [0, 1], focusedVisualIndex: 0, glintCellIndex: 2 });
        r3d.renderFrame();
        const before = r3d.getRenderStats();
        for (const p of [[0, 1, 6], [0, 1, 6, 12], [0, 1, 6, 12, 18], [0, 1, 6], []]) {
          r3d.setState({ tracePath: p, focusedVisualIndex: p.length ? p[p.length - 1] : -1 });
          r3d.renderFrame();
        }
        const afterDrag = r3d.getRenderStats();
        r3d.setState({ isAssay: true, assayPath: [0, 1, 6, 12, 18], assayPathIsSpecimen: true });
        r3d.renderFrame();
        const assay1 = r3d.getRenderStats();
        r3d.setState({ isAssay: true, assayPath: [24, 18, 13, 8, 3, 2], assayPathIsSpecimen: false });
        r3d.renderFrame();
        const assay2 = r3d.getRenderStats();
        // Restore clean 5x5 active state before screenshot
        r3d.setState({ isAssay: false, assayPath: [], tracePath: [0, 1, 6, 12], focusedVisualIndex: -1, glintCellIndex: -1 });
        r3d.renderFrame();
        return {
          beforeGeos: before.gpuGeometries,
          afterDragGeos: afterDrag.gpuGeometries,
          assay1Geos: assay1.gpuGeometries,
          assay2Geos: assay2.gpuGeometries,
          assay1DrawCalls: assay1.drawCalls,
          assay2DrawCalls: assay2.drawCalls,
        };
      });
      t.equal(poolChurn.afterDragGeos, poolChurn.beforeGeos, `W6-S6-01: 0 GPU geometry allocations across trace drag steps (${poolChurn.beforeGeos} -> ${poolChurn.afterDragGeos})`);
      t.equal(poolChurn.assay2Geos, poolChurn.assay1Geos, `W6-S6-01: 0 GPU geometry allocations across Assay word switches (${poolChurn.assay1Geos} -> ${poolChurn.assay2Geos})`);
      t.expect(poolChurn.assay1DrawCalls <= 90 && poolChurn.assay2DrawCalls <= 90, `W6-S6-01: 5x5 Assay drawCalls (${poolChurn.assay1DrawCalls}/${poolChurn.assay2DrawCalls}) <= 90`);

      await flushSoftwareGl(t);
      await t.shot('board3d-5x5-random', { wait: false });

      // 5. Desktop visual verification of Assay Review (#969B93 opaque dim + numbered path) & 0ms Pause Veil
      if (t.viewport === 'desktop') {
        await t.page.evaluate(() => {
          const { r3d } = window.__b3d;
          r3d.setState({ isAssay: true, assayPath: [0, 1, 6, 12, 18], assayPathIsSpecimen: true });
          r3d.renderFrame();
        });
        await flushSoftwareGl(t);
        await t.shot('board3d-5x5-assay', { wait: false });

        const veilCheck = await t.page.evaluate(() => {
          const { r3d } = window.__b3d;
          r3d.setBoard({ ruleset: 'classic' });
          r3d.setState({ isAssay: false, assayPath: [] });
          r3d.snapVeilClosed();
          return r3d.getRenderStats();
        });
        t.expect(veilCheck.veiled === true && veilCheck.veilVisible === true && veilCheck.cubesVisible === false,
          '0ms snapVeilClosed() guarantees zero cube pixel leakage');
        await flushSoftwareGl(t);
        await t.shot('board3d-pause-veil', { wait: false });
      }

      // Cleanly tear down 3D renderer & stage
      await t.page.evaluate(() => {
        const { r3d, stage } = window.__b3d;
        r3d.destroy();
        stage.remove();
        delete window.__b3d;
      });

      t.expect(webglWarnings.length === 0, `zero WebGL warnings expected, got: ${webglWarnings.join(' | ')}`);
    },
  },
  {
    name: 'board3d: live index.html dual-renderer lifecycle, full-bleed workbench, tumble, ARIA parity & 3D->2.5D fallback (W5-OD-01D)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
          if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
          webglWarnings.push(msg.text());
        }
      });

      const expectedRenderer = t.gpu ? 'webgl3d' : 'canvas25d';
      const expectedAutoTier = t.gpu ? (t.viewport === 'desktop' ? 'ultra' : 'high') : '25d';
      const initStats = await t.game('getRenderStats');
      const initState = await t.state();
      t.equal(initStats.renderer, expectedRenderer, `live app boots onto ${expectedRenderer} (gpu=${t.gpu})`);
      t.equal(initState.renderer, expectedRenderer, 'getState().renderer mirrors active renderer');
      t.equal(initStats.resolvedQualityTier, expectedAutoTier, `Auto quality tier resolves to ${expectedAutoTier} (${t.viewport}, gpu=${t.gpu})`);
      t.equal(initState.resolvedQualityTier, expectedAutoTier, 'getState().resolvedQualityTier mirrors active tier');
      if (t.gpu) {
        t.equal(initStats.blenderMeshesLoaded, true, 'live real-GPU app reports blenderMeshesLoaded === true');
        t.equal(initStats.meshPieceCount, 10, 'live real-GPU app reports meshPieceCount === 10');
        t.equal(initStats.envMapActive, true, 'live real-GPU app reports envMapActive === true');
        t.expect(initStats.topQuartzEnvMapIntensity <= 0.12, `live quartz_top envMapIntensity <= 0.12 (${initStats.topQuartzEnvMapIntensity})`);
        t.equal(initState.blenderMeshesLoaded, true, 'getState() exposes blenderMeshesLoaded === true');
        t.equal(initState.meshPieceCount, 10, 'getState() exposes meshPieceCount === 10');
        t.equal(initState.envMapActive, true, 'getState() exposes envMapActive === true');
      }

      const appAttr = await t.page.evaluate(() => ({
        app: document.getElementById('app')?.getAttribute('data-renderer'),
        tray: document.getElementById('tray-wrap')?.getAttribute('data-renderer'),
      }));
      t.equal(appAttr.app, expectedRenderer, '#app[data-renderer] stamped cleanly');
      t.equal(appAttr.tray, expectedRenderer, '#tray-wrap[data-renderer] stamped cleanly');

      if (t.viewport === 'desktop') {
        await t.shot('live3d-01-title-bench');
      }

      // 1. Pre-round tumble on live app with frozen deterministic clock
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 20261203, skipVeil: false });
      const stStart = await t.state();
      t.equal(stStart.screen, 'S07_ACTIVE_PLAY', 'Quick Dig launches directly into S07_ACTIVE_PLAY');
      t.equal(stStart.tumbleActive, true, 'pre-round cube tumble active on launch');
      t.equal(stStart.remainingMs, 180000, 'round clock paused during pre-round tumble');

      await t.game('step', 240);
      if (t.viewport === 'desktop') {
        await t.shot('live3d-02-tumble-mid', { wait: false });
      }
      for (let i = 0; i < 6; i++) await t.game('step', 150);
      const stSettled = await t.state();
      t.equal(stSettled.tumbleActive, false, 'pre-round tumble settles cleanly');

      // 2. Desktop full-bleed workbench & ultrawide verification (zero dark-green side margin gap!)
      if (t.viewport === 'desktop') {
        const deskBounds = await t.page.evaluate(() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const wb = document.getElementById('screen-workbench').getBoundingClientRect();
          const tray = document.getElementById('tray-wrap').getBoundingClientRect();
          const hud = document.getElementById('hud-top').getBoundingClientRect();
          return { vw, vh, wbW: wb.width, trayW: tray.width, trayH: tray.height, hudW: hud.width, overflowX: document.documentElement.scrollWidth > vw + 1 };
        });
        t.expect(deskBounds.wbW >= deskBounds.vw - 2, `desktop full-bleed workbench fills viewport (${deskBounds.wbW} >= ${deskBounds.vw})`);
        t.expect(deskBounds.trayW >= 900 && deskBounds.trayH >= deskBounds.vh - 2, `desktop full-bleed cedar stage spans left pane (${deskBounds.trayW}x${deskBounds.trayH})`);
        t.expect(deskBounds.hudW >= 312 && deskBounds.hudW <= 372, `desktop HUD rail stays crisp & compact (${deskBounds.hudW}px)`);
        t.equal(deskBounds.overflowX, false, 'zero horizontal overflow on full-bleed desktop');

        if (t.gpu) {
          const st3d = await t.game('getRenderStats');
          t.expect(
            st3d.propsVisible?.quartz && st3d.propsVisible?.loupe && st3d.propsVisible?.notebook,
            `real-GPU desktop full-bleed stage displays all 3 ambient 3D props: ${JSON.stringify(st3d.propsVisible)}`,
          );
        }
      }

      // 3. Forced 4x4 board with Twin-Vein 3x Bridge trace & 16/16 ARIA + hitTest parity before and after 90-deg rotation
      await t.game('act', 'setForcedBoard', {
        faces: FACES_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.game('act', 'tracePath', { path: [1, 5, 10, 6], submit: false });
      await t.game('step', 40);

      const checkAriaParity = async (expectedCount) => t.page.evaluate((exp) => {
        const m = window.__game.getLayoutMetrics();
        const canvas = document.getElementById('sluice-canvas');
        const box = canvas.getBoundingClientRect();
        const cells = document.querySelectorAll('[role="gridcell"]');
        let matches = 0;
        let minW = Infinity;
        let minH = Infinity;
        for (const r of m.cellRects) {
          minW = Math.min(minW, r.width);
          minH = Math.min(minH, r.height);
          const el = document.elementFromPoint(box.left + r.cx, box.top + r.cy);
          if (el && el.getAttribute('role') === 'gridcell' && Number(el.dataset.vidx) === r.vIdx) matches++;
        }
        return { domCount: cells.length, rectCount: m.cellRects.length, matches, expected: exp, minW: +minW.toFixed(1), minH: +minH.toFixed(1) };
      }, expectedCount);

      const p4Rot0 = await checkAriaParity(16);
      t.expect(p4Rot0.domCount === 16 && p4Rot0.matches === 16, `4x4 rot=0 16/16 ARIA overlay parity: ${JSON.stringify(p4Rot0)}`);
      await t.shot('live3d-03-active-4x4', { wait: false });

      await t.game('act', 'rotate', 1);
      await t.game('step', 240);
      const p4Rot1 = await checkAriaParity(16);
      t.expect(p4Rot1.domCount === 16 && p4Rot1.matches === 16, `4x4 rot=1 16/16 ARIA overlay parity: ${JSON.stringify(p4Rot1)}`);

      // 4. 5x5 Random orientation + engraved underlines + 25/25 ARIA parity (>= 44px touch targets!)
      await t.game('act', 'setCubeOrientation', 'random');
      await t.game('act', 'setForcedBoard', {
        faces: FACES_5X5,
        veinIndices: [0, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3], submit: true }); // QUART
      await t.game('step', 40);
      const p5 = await checkAriaParity(25);
      t.expect(p5.domCount === 25 && p5.matches === 25, `5x5 25/25 ARIA overlay parity: ${JSON.stringify(p5)}`);
      t.expect(p5.minW >= 44 && p5.minH >= 44, `5x5 cells >= 44px on ${t.viewport}: ${p5.minW}x${p5.minH}px`);
      await t.shot('live3d-04-active-5x5-random', { wait: false });

      // 5. Assay Review forensics
      await t.game('act', 'finishRound', { immediateAssay: true });
      await t.game('step', 60);
      if (t.viewport === 'desktop') {
        await t.shot('live3d-05-assay-forensics', { wait: false });
      }

      // 6. Airtight 0ms Pause Veil + live 3D -> 2.5D fallback under slow_frames & context_lost!
      await t.game('act', 'setForcedBoard', {
        faces: FACES_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE
      const scoreBeforePause = (await t.state()).score;
      await t.game('act', 'pause');
      const pausedState = await t.state();
      t.equal(pausedState.screen, 'S08_PAUSED_VEILED', 'Pause enters S08_PAUSED_VEILED');
      t.equal(pausedState.veiled, true, 'Pause sets veiled=true synchronously');
      const ariaPaused = await t.page.evaluate(() => document.querySelectorAll('[role="gridcell"]').length);
      t.equal(ariaPaused, 0, 'Pause Veil strips 100% of ARIA gridcells');
      const pauseVeilPixels = await t.page.evaluate(() => {
        const canvas = document.getElementById('sluice-canvas');
        const ctx = canvas.getContext('2d');
        const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        const m = window.__game.getLayoutMetrics();
        const rs = window.__game.getRenderStats();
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
        return { maxGray: +maxGray.toFixed(1), renderer: rs.renderer, cubesVisible: rs.cubesVisible };
      });
      t.expect(pauseVeilPixels.maxGray < 120, `0-leak Pause Veil maxGray < 120 (got ${pauseVeilPixels.maxGray})`);
      if (pauseVeilPixels.renderer === 'webgl3d') {
        t.equal(pauseVeilPixels.cubesVisible, false, '3D Pause Veil reports cubesVisible === false');
      }
      if (t.viewport === 'desktop') {
        await t.shot('live3d-06-pause-veil', { wait: false });
      }

      if (t.gpu) {
        // Trigger slow-frame watchdog downgrade while veiled -> must keep 0-leak Pause Veil & score intact!
        await t.game('act', 'simulateSlowFrames');
        const afterSlow = await t.game('getRenderStats');
        const afterSlowSt = await t.state();
        t.equal(afterSlow.renderer, 'canvas25d', 'simulateSlowFrames downgrades live webgl3d -> canvas25d');
        t.equal(afterSlowSt.veiled, true, 'slow-frame fallback preserves active 0-leak Pause Veil');
        t.equal(afterSlowSt.score, scoreBeforePause, 'slow-frame fallback preserves score');
        t.equal(await t.page.evaluate(() => document.querySelectorAll('[role="gridcell"]').length), 0, 'ARIA grid stays stripped after veiled fallback');

        // Re-promote to webgl3d, resume, pause again, and test context_lost downgrade
        await t.game('act', 'setRenderer', 'webgl3d');
        t.equal((await t.game('getRenderStats')).renderer, 'webgl3d', 'setRenderer("webgl3d") restores 3D renderer cleanly');
        await t.game('act', 'resume');
        await t.game('act', 'pause');
        await t.game('act', 'simulateContextLost');
        const afterLost = await t.game('getRenderStats');
        const afterLostSt = await t.state();
        t.equal(afterLost.renderer, 'canvas25d', 'simulateContextLost downgrades live webgl3d -> canvas25d cleanly');
        t.equal(afterLostSt.veiled, true, 'context-loss fallback preserves active 0-leak Pause Veil');
        t.equal(afterLostSt.score, scoreBeforePause, 'context-loss fallback preserves score');

        // Resume on 2.5D fallback and verify full 16/16 ARIA parity after canvas swap!
        await t.game('act', 'resume');
        await t.game('step', 40);
        const postFallbackParity = await checkAriaParity(16);
        t.expect(postFallbackParity.domCount === 16 && postFallbackParity.matches === 16,
          `post-fallback canvas25d preserves 16/16 ARIA parity: ${JSON.stringify(postFallbackParity)}`);
      }

      // 7. Ultrawide 2560x1080 desktop check (full-bleed cedar stage, zero dark-green gap, compact HUD rail)
      if (t.viewport === 'desktop') {
        await t.page.setViewportSize({ width: 2560, height: 1080 });
        await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await t.game('step', 40);
        const uw = await t.page.evaluate(() => {
          const wb = document.getElementById('screen-workbench').getBoundingClientRect();
          const tray = document.getElementById('tray-wrap').getBoundingClientRect();
          const hud = document.getElementById('hud-top').getBoundingClientRect();
          return { wbW: wb.width, trayW: tray.width, hudW: hud.width, overflowX: document.documentElement.scrollWidth > 2561 };
        });
        t.expect(uw.wbW >= 2558, `2560x1080 full-bleed workbench fills ultrawide (${uw.wbW}px)`);
        t.expect(uw.trayW >= 2100, `2560x1080 full-bleed cedar tabletop spans ultrawide stage (${uw.trayW}px)`);
        t.expect(uw.hudW <= 372, `2560x1080 HUD rail stays ergonomically capped <= 372px (${uw.hudW}px)`);
        t.equal(uw.overflowX, false, '2560x1080 zero horizontal overflow');
      }

      await t.game('act', 'freezeFx', false);
      t.expect(webglWarnings.length === 0, `zero WebGL warnings expected on live app, got: ${webglWarnings.join(' | ')}`);
    },
  },
  {
    name: 'board3d: ?gl=0 forces angled Canvas 2.5D fallback even under real GPU with 1:1 ARIA parity',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      const stats = await t.game('getRenderStats');
      t.equal(stats.renderer, 'canvas25d', '?gl=0 forces canvas25d renderer even on real GPU');
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', {
        faces: FACES_4X4,
        veinIndices: [1, 10],
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
      });
      await t.game('act', 'tracePath', { path: [1, 5, 10, 6], submit: false });
      await t.game('step', 40);

      const parity = await t.page.evaluate(() => {
        const m = window.__game.getLayoutMetrics();
        const box = document.getElementById('sluice-canvas').getBoundingClientRect();
        let matches = 0;
        for (const r of m.cellRects) {
          const el = document.elementFromPoint(box.left + r.cx, box.top + r.cy);
          if (el && el.getAttribute('role') === 'gridcell' && Number(el.dataset.vidx) === r.vIdx) matches++;
        }
        return { total: m.cellRects.length, matches };
      });
      t.expect(parity.total === 16 && parity.matches === 16, `?gl=0 2.5D angled fallback 16/16 ARIA parity: ${JSON.stringify(parity)}`);
      await t.shot('live25d-gl0-4x4-active', { wait: false });
      await t.game('act', 'freezeFx', false);
    },
  },
];

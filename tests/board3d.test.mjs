// W5-OD-01B Live Real-GPU WebGL 3D Cedar Workbench, Pre-Round Tumble, Pause Veil & ARIA/Raycast Suite.
// Exercises src/js/board3d.js directly inside Chromium (--gpu hardware ANGLE or fallback software GL):
// - Angled 3D cedar workbench + deep cedar sluice + 6-sided chamfered clear-quartz cubes + ambient props
// - Deterministic physical pre-round 3D cube tumble, skipTumble(), and reduced-motion instant settle
// - Random vs Aligned cube orientations with engraved underlines & smooth 90-degree physical 3D rotation
// - 2x Vein / 3x Twin-Vein Bridge trace conduits, 3D shimmer motes, Assay Review (#969B93 dim), 0ms Pause Veil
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

export const tests = [
  {
    name: 'board3d: real-GPU 3D cedar workbench, pre-round tumble, 4x4 & 5x5 raycast/ARIA parity, Assay & 0ms Pause Veil',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const webglWarnings = [];
      t.page.on('console', (msg) => {
        if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer/i.test(msg.text())) {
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

      await t.shot('board3d-4x4-active', { wait: false });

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
      t.log(`5x5 ${t.viewport} min projected cell: ${align5.minWidth}x${align5.minHeight}px, drawCalls=${align5.stats.drawCalls}, tris=${align5.stats.triangles}`);

      await t.shot('board3d-5x5-random', { wait: false });

      // 5. Desktop visual verification of Assay Review (#969B93 opaque dim + numbered path) & 0ms Pause Veil
      if (t.viewport === 'desktop') {
        await t.page.evaluate(() => {
          const { r3d } = window.__b3d;
          r3d.setState({ isAssay: true, assayPath: [0, 1, 6, 12, 18], assayPathIsSpecimen: true });
          r3d.renderFrame();
        });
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
];

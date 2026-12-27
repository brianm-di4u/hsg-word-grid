// Targeted Playwright verification suite for W4-B01 (W3-S5-10 / W6-S6-12):
//   - Verifies HTTP and file:// launch paths load identical 10-piece Blender mesh mirrors
//     (exact quartz_cube bounds [-0.5,-0.5,0]..[0.5,0.5,0.6275], 320 tris) and 28-asset art/PBR
//     catalogs, render equivalent Title Bench and first-round 3D clear-quartz cube frames with
//     zero fetch() calls, zero CORS/taint errors, and zero WebGL warnings.

const WAIT_TIMEOUT = 15000;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const EXPECTED_PIECE_NAMES = [
  'quartz_cube',
  'vein_collar',
  'sluice_tray',
  'sluice_hardware',
  'riffle_bar',
  'sluice_lid',
  'quartz_cluster',
  'brass_loupe',
  'field_journal',
  'crystal_mote',
];

const httpSnapshots = new Map();

function attachFetchAudit() {
  window.__FETCH_CALLS__ = [];
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      window.__FETCH_CALLS__.push(String(args[0] || ''));
      return origFetch.apply(this, args);
    };
  }
}

async function waitBootReady(t) {
  await t.page.waitForFunction(
    () => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(),
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitFrames(2);
}

async function inspectTitleAndFirstRound(t, modeLabel) {
  const webglWarnings = [];
  t.page.on('console', (msg) => {
    if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
      if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
      webglWarnings.push(msg.text());
    }
  });

  await waitBootReady(t);

  const titleCheck = await t.page.evaluate(() => {
    const titleImg = document.getElementById('art-bg-title');
    const st = window.__game.getState();
    return {
      protocol: window.location.protocol,
      screen: st.screen,
      dataArt: document.documentElement.getAttribute('data-art'),
      titleVisible: Boolean(titleImg && !titleImg.hidden && titleImg.naturalWidth > 0),
      titleNaturalW: titleImg?.naturalWidth || 0,
      idle: window.__game.isIdle(),
    };
  });
  await t.shot(`w4-b01-${modeLabel}-title-${t.viewport}`, { wait: false });

  await t.game('act', 'freezeFx', true);
  await t.game('act', 'setForcedBoard', {
    faces: FORCED_4X4,
    veinIndices: [1, 10],
    mode: 'solo',
    ruleset: 'quartz',
    gridSize: 4,
    durationSec: 180,
    seed: 42,
  });
  await t.page.waitForFunction(
    () => {
      const rs = window.__game?.getRenderStats?.();
      return window.__game?.getState?.()?.screen === 'S07_ACTIVE_PLAY'
        && rs?.renderer === 'webgl3d'
        && rs?.pbrTexturesLoaded === true
        && rs?.tableArtLoaded === true;
    },
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitFrames(3);

  const roundCheck = await t.page.evaluate(() => {
    const canvas = document.getElementById('sluice-canvas');
    const ctx = canvas.getContext('2d');
    const gl = ctx ? null : (canvas.getContext('webgl2') || canvas.getContext('webgl'));
    const dataUrlOk = canvas.toDataURL('image/png').startsWith('data:image/png;base64,');
    const m = window.__game.getLayoutMetrics();
    const dpr = m.trayLayout.dpr;
    const buf = new Uint8Array(4);
    let maxGray = 0;
    let sumGray = 0;
    const cellRects = m.cellRects.map((r) => ({
      x: +r.x.toFixed(1),
      y: +r.y.toFixed(1),
      w: +r.width.toFixed(1),
      h: +r.height.toFixed(1),
    }));
    for (const r of m.cellRects) {
      const sx = Math.max(0, Math.min(canvas.width - 1, Math.round((r.x + r.width * 0.24) * dpr)));
      const sy = Math.max(0, Math.min(canvas.height - 1, Math.round((r.y + r.height * 0.24) * dpr)));
      const d = ctx
        ? ctx.getImageData(sx, sy, 1, 1).data
        : (gl.readPixels(sx, canvas.height - 1 - sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf), buf);
      const g = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
      if (g > maxGray) maxGray = g;
      sumGray += g;
    }
    const rs = window.__game.getRenderStats();
    const names = Array.isArray(window.__HSG_MESH_PIECE_NAMES) ? [...window.__HSG_MESH_PIECE_NAMES] : [];
    const qc = window.__HSG_MESHES_DATA?.quartz_cube || null;
    const artKeys = window.__HSG_ART_DATA ? Object.keys(window.__HSG_ART_DATA).length : 0;
    return {
      protocol: window.location.protocol,
      renderer: rs.renderer,
      drawCalls: rs.drawCalls,
      tableArtLoaded: rs.tableArtLoaded,
      pbrTexturesLoaded: rs.pbrTexturesLoaded,
      pbrCatalogCount: rs.pbrCatalogCount,
      pbrTextureCount: rs.pbrTextureCount,
      artDataBundleActive: rs.artDataBundleActive,
      meshesDataBundleActive: rs.meshesDataBundleActive,
      artKeyCount: artKeys,
      pieceNames: names,
      quartzCubeLo: qc ? [...qc.lo] : null,
      quartzCubeHi: qc ? [...qc.hi] : null,
      quartzCubeTris: qc?.tris ?? 0,
      cellCount: cellRects.length,
      cellRects,
      dataUrlOk,
      maxGray: +maxGray.toFixed(1),
      meanGray: +(sumGray / Math.max(1, m.cellRects.length)).toFixed(1),
      fetchCount: (window.__FETCH_CALLS__ || []).length,
    };
  });
  await t.shot(`w4-b01-${modeLabel}-round-${t.viewport}`, { wait: false });

  return { titleCheck, roundCheck, webglWarnings };
}

export const tests = [
  {
    name: 'mirror-parity: W3-S5-10 / W6-S6-12 HTTP 3D title & first-round cube mirror baseline',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=high',
    initScript: attachFetchAudit,
    async run(t) {
      const { titleCheck, roundCheck, webglWarnings } = await inspectTitleAndFirstRound(t, 'http');

      t.expect(titleCheck.protocol === 'http:' || titleCheck.protocol === 'https:', `[http ${t.viewport}] protocol=${titleCheck.protocol}`);
      t.equal(titleCheck.screen, 'S02_TITLE_BENCH', `[http ${t.viewport}] boots cleanly to Title Bench`);
      t.equal(titleCheck.dataArt, 'painted', `[http ${t.viewport}] boots in painted art mode`);
      t.equal(titleCheck.titleVisible, true, `[http ${t.viewport}] painted title backdrop visible`);

      t.equal(roundCheck.renderer, 'webgl3d', `[http ${t.viewport}] mounts webgl3d`);
      t.equal(roundCheck.meshesDataBundleActive, true, `[http ${t.viewport}] window.__HSG_MESHES_DATA active`);
      t.equal(JSON.stringify(roundCheck.pieceNames), JSON.stringify(EXPECTED_PIECE_NAMES), `[http ${t.viewport}] all 10 canonical mesh pieces loaded`);
      t.equal(JSON.stringify(roundCheck.quartzCubeLo), JSON.stringify([-0.5, -0.5, 0]), `[http ${t.viewport}] quartz_cube lo bounds exact`);
      t.equal(JSON.stringify(roundCheck.quartzCubeHi), JSON.stringify([0.5, 0.5, 0.6275]), `[http ${t.viewport}] quartz_cube hi bounds exact (0.6275)`);
      t.equal(roundCheck.quartzCubeTris, 320, `[http ${t.viewport}] quartz_cube tris === 320`);
      t.equal(roundCheck.tableArtLoaded, true, `[http ${t.viewport}] tableArtLoaded === true`);
      t.equal(roundCheck.pbrTexturesLoaded, true, `[http ${t.viewport}] pbrTexturesLoaded === true`);
      t.equal(roundCheck.pbrCatalogCount, 18, `[http ${t.viewport}] 18-map PBR catalog intact`);
      t.equal(roundCheck.cellCount, 16, `[http ${t.viewport}] 16 projected 4x4 cube cells`);
      t.equal(roundCheck.dataUrlOk, true, `[http ${t.viewport}] untainted canvas.toDataURL()`);
      t.expect(roundCheck.maxGray >= 210, `[http ${t.viewport}] clear-quartz cubes render brightly (maxGray=${roundCheck.maxGray})`);
      t.expect(roundCheck.drawCalls <= 90, `[http ${t.viewport}] drawCalls <= 90 (got ${roundCheck.drawCalls})`);
      t.equal(roundCheck.fetchCount, 0, `[http ${t.viewport}] zero fetch() calls`);
      t.equal(webglWarnings.length, 0, `[http ${t.viewport}] zero WebGL warnings (${webglWarnings.join(' | ')})`);

      httpSnapshots.set(t.viewport, { titleCheck, roundCheck });
    },
  },
  {
    name: 'mirror-parity: W3-S5-10 / W6-S6-12 file:// 3D title & first-round cube mirror equivalence with HTTP',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=high',
    fileUrl: true,
    initScript: attachFetchAudit,
    async run(t) {
      const { titleCheck, roundCheck, webglWarnings } = await inspectTitleAndFirstRound(t, 'file');

      t.equal(titleCheck.protocol, 'file:', `[file ${t.viewport}] runs under true file:// protocol`);
      t.equal(titleCheck.screen, 'S02_TITLE_BENCH', `[file ${t.viewport}] boots cleanly to Title Bench`);
      t.equal(titleCheck.dataArt, 'painted', `[file ${t.viewport}] boots in painted art mode`);
      t.equal(titleCheck.titleVisible, true, `[file ${t.viewport}] painted title backdrop visible via art-data.js`);

      t.equal(roundCheck.renderer, 'webgl3d', `[file ${t.viewport}] mounts webgl3d`);
      t.equal(roundCheck.artDataBundleActive, true, `[file ${t.viewport}] window.__HSG_ART_DATA active`);
      t.equal(roundCheck.artKeyCount, 28, `[file ${t.viewport}] window.__HSG_ART_DATA exposes all 28 art + PBR maps`);
      t.equal(roundCheck.meshesDataBundleActive, true, `[file ${t.viewport}] window.__HSG_MESHES_DATA active`);
      t.equal(JSON.stringify(roundCheck.pieceNames), JSON.stringify(EXPECTED_PIECE_NAMES), `[file ${t.viewport}] all 10 canonical mesh pieces loaded`);
      t.equal(JSON.stringify(roundCheck.quartzCubeLo), JSON.stringify([-0.5, -0.5, 0]), `[file ${t.viewport}] quartz_cube lo bounds exact`);
      t.equal(JSON.stringify(roundCheck.quartzCubeHi), JSON.stringify([0.5, 0.5, 0.6275]), `[file ${t.viewport}] quartz_cube hi bounds exact (0.6275)`);
      t.equal(roundCheck.quartzCubeTris, 320, `[file ${t.viewport}] quartz_cube tris === 320`);
      t.equal(roundCheck.tableArtLoaded, true, `[file ${t.viewport}] tableArtLoaded === true`);
      t.equal(roundCheck.pbrTexturesLoaded, true, `[file ${t.viewport}] pbrTexturesLoaded === true`);
      t.equal(roundCheck.pbrCatalogCount, 18, `[file ${t.viewport}] 18-map PBR catalog intact`);
      t.equal(roundCheck.cellCount, 16, `[file ${t.viewport}] 16 projected 4x4 cube cells`);
      t.equal(roundCheck.dataUrlOk, true, `[file ${t.viewport}] untainted canvas.toDataURL()`);
      t.expect(roundCheck.maxGray >= 210, `[file ${t.viewport}] clear-quartz cubes render brightly (maxGray=${roundCheck.maxGray})`);
      t.expect(roundCheck.drawCalls <= 90, `[file ${t.viewport}] drawCalls <= 90 (got ${roundCheck.drawCalls})`);
      t.equal(roundCheck.fetchCount, 0, `[file ${t.viewport}] zero fetch() calls`);
      t.equal(webglWarnings.length, 0, `[file ${t.viewport}] zero WebGL warnings (${webglWarnings.join(' | ')})`);

      const http = httpSnapshots.get(t.viewport);
      if (http) {
        t.equal(roundCheck.pbrTextureCount, http.roundCheck.pbrTextureCount, `[parity ${t.viewport}] file:// & HTTP hydrate identical PBR texture count (${roundCheck.pbrTextureCount})`);
        t.equal(roundCheck.drawCalls, http.roundCheck.drawCalls, `[parity ${t.viewport}] file:// & HTTP match drawCalls (${roundCheck.drawCalls})`);
        t.expect(
          Math.abs(roundCheck.maxGray - http.roundCheck.maxGray) <= 8,
          `[parity ${t.viewport}] cube brightness agrees (http=${http.roundCheck.maxGray}, file=${roundCheck.maxGray})`,
        );
        t.expect(
          Math.abs(roundCheck.meanGray - http.roundCheck.meanGray) <= 8,
          `[parity ${t.viewport}] mean cube brightness agrees (http=${http.roundCheck.meanGray}, file=${roundCheck.meanGray})`,
        );
        let maxRectDelta = 0;
        for (let i = 0; i < 16; i++) {
          const a = http.roundCheck.cellRects[i];
          const b = roundCheck.cellRects[i];
          maxRectDelta = Math.max(
            maxRectDelta,
            Math.abs(a.x - b.x),
            Math.abs(a.y - b.y),
            Math.abs(a.w - b.w),
            Math.abs(a.h - b.h),
          );
        }
        t.expect(maxRectDelta <= 1.0, `[parity ${t.viewport}] projected 16 cube cell rects match <= 1.0px (delta=${maxRectDelta.toFixed(2)}px)`);
      }
    },
  },
];

// Live Playwright browser verification for W3-S4-04 / W6-S6-11
// (quartz-prop-delivery, map-change-ownership, qs6qa-resource-lifetimes):
// Verifies:
// 1. 2.5D fallback (?gl=0) decodes 0 PBR WebPs while preserving full 18-map catalog.
// 2. Compact mobile 3D (?quality=high) requests & binds ONLY the 10 core PBR maps (0 hidden prop requests),
//    widening to desktop decodes ONLY the 8 missing prop maps once with 0 core re-uploads (pbrUploadCount === 18),
//    narrowing releases hidden props cleanly, and switching High -> 2.5D -> Ultra rehydrates without leaks.
// 3. Explicit full 18-map file:// wide desktop control preserves 18/18 untainted offline parity.

const WAIT_TIMEOUT = 15000;
const PROP_PBR_IDS = [
  'leather-albedo', 'leather-normal', 'leather-orm', 'journal-cover-albedo',
  'shale-albedo', 'shale-normal', 'shale-orm', 'quartz-normal',
];

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitBootSettled(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'pbr-consumer-delivery: W3-S4-04 2.5D fallback (?gl=0) decodes 0 PBR WebPs and preserves 18-map catalog',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      const pbrRequests = [];
      t.page.on('request', (req) => {
        const u = req.url();
        if (u.includes('/assets/pbr/')) pbrRequests.push(u);
      });

      await waitBootSettled(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'canvas25d', `[${t.viewport}] ?gl=0 uses 2.5D Canvas fallback`);
      t.equal(pbrRequests.length, 0, `[${t.viewport}] 2.5D issues 0 /assets/pbr/ requests (got ${pbrRequests.length})`);
      t.equal(rs.pbrCatalogCount, 18, `[${t.viewport}] 2.5D preserves full 18-map catalog`);
      t.equal(rs.pbrDecodedCount, 0, `[${t.viewport}] 2.5D decodes 0 PBR maps`);
      t.equal(rs.pbrLiveBoundCount, 0, `[${t.viewport}] 2.5D binds 0 GPU PBR maps`);
      t.equal(rs.pbrDeferredCount, 18, `[${t.viewport}] 2.5D defers all 18 PBR maps`);
    },
  },
  {
    name: 'pbr-consumer-delivery: W3-S4-04 / W6-S6-11 compact mobile decodes 10 core only, desktop widen adds 8 props once (0 core re-upload), narrow releases, quality swap recovers',
    viewports: ['mobile'],
    url: 'index.html?quality=high',
    async run(t) {
      const pbrRequests = [];
      const webglWarnings = [];
      t.page.on('request', (req) => {
        const u = req.url();
        if (u.includes('/assets/pbr/')) {
          const m = u.match(/\/assets\/pbr\/([^/?#]+)\.webp/i);
          pbrRequests.push(m ? m[1] : u);
        }
      });
      t.page.on('console', (msg) => {
        const txt = msg.text();
        if (/WEBGL_|GL_INVALID|D3D11|HLSL/i.test(txt)) webglWarnings.push(txt);
      });

      await waitBootSettled(t);
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(2);

      const getPbrResourceIds = () => t.page.evaluate(() =>
        performance.getEntriesByType('resource')
          .map((e) => e.name)
          .filter((u) => u.includes('/assets/pbr/'))
          .map((u) => {
            const m = u.match(/\/assets\/pbr\/([^/?#]+)\.webp/i);
            return m ? m[1] : u;
          }),
      );

      // 1. Compact mobile 3D: ONLY 10 core PBR maps requested, decoded & live-bound!
      const mobileRs = await t.game('getRenderStats');
      const mobileResIds = await getPbrResourceIds();
      t.equal(mobileRs.renderer, 'webgl3d', '[mobile] ?quality=high mounts webgl3d');
      t.equal(mobileRs.pbrCatalogCount, 18, '[mobile] catalog stays complete at 18');
      t.equal(mobileRs.pbrDecodedCount, 10, `[mobile] decodes exact 10 core PBR maps (got ${mobileRs.pbrDecodedCount})`);
      t.equal(mobileRs.pbrLiveBoundCount, 10, `[mobile] live-binds exact 10 core PBR maps (got ${mobileRs.pbrLiveBoundCount})`);
      t.equal(mobileRs.pbrTextureCount, 10, `[mobile] pbrTextureCount === 10 (got ${mobileRs.pbrTextureCount})`);
      t.equal(mobileRs.pbrDeferredCount, 8, `[mobile] defers all 8 hidden prop PBR maps (got ${mobileRs.pbrDeferredCount})`);
      t.equal(mobileRs.pbrUploadCount, 10, `[mobile] uploads exact 10 core textures once (got ${mobileRs.pbrUploadCount})`);
      t.equal(new Set(mobileResIds).size, 10, `[mobile] fetched exact 10 core PBR WebPs over HTTP from boot (got ${new Set(mobileResIds).size})`);
      t.expect(mobileRs.reclaimedHiddenTextureCount >= 8, `[mobile] reclaimedHiddenTextureCount >= 8 (got ${mobileRs.reclaimedHiddenTextureCount})`);
      for (const propId of PROP_PBR_IDS) {
        t.equal(mobileResIds.includes(propId), false, `[mobile] hidden prop map ${propId} is NOT requested over HTTP`);
      }
      await t.shot('w3-s4-04-compact-core-mobile');

      // 2. Widen to desktop (1280x800): ONLY the 8 missing prop maps decode & upload; core maps are REUSED (0 duplicate uploads!)
      pbrRequests.length = 0;
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.waitFrames(4);
      await t.page.waitForFunction(() => {
        const rs = window.__game?.getRenderStats?.();
        return rs && rs.pbrLiveBoundCount === 18 && rs.pbrDecodedCount === 18;
      }, { timeout: 12000 }).catch(async () => {
        const dbg = await t.page.evaluate(() => {
          const rs = window.__game.getRenderStats();
          const wrap = document.getElementById('tray-wrap');
          return {
            renderer: rs.renderer,
            fallbackReason: rs.fallbackReason,
            vpClass: document.getElementById('app')?.getAttribute('data-vp-class'),
            innerW: window.innerWidth,
            innerH: window.innerHeight,
            wrapW: wrap?.clientWidth,
            wrapH: wrap?.clientHeight,
            propsVisible: rs.propsVisible,
            visiblePbrConsumers: rs.visiblePbrConsumers,
            pbrDecodedCount: rs.pbrDecodedCount,
            pbrLiveBoundCount: rs.pbrLiveBoundCount,
            pbrUploadCount: rs.pbrUploadCount,
            pbrFailedIds: rs.pbrFailedIds,
          };
        });
        throw new Error(`Desktop widen did not reach 18/18 PBR: ${JSON.stringify(dbg)}`);
      });
      await t.waitFrames(2);

      const wideRs = await t.game('getRenderStats');
      const wideResIds = await getPbrResourceIds();
      t.equal(wideRs.pbrCatalogCount, 18, '[wide] catalog stays 18');
      t.equal(wideRs.pbrDecodedCount, 18, '[wide] all 18 PBR maps decoded');
      t.equal(wideRs.pbrLiveBoundCount, 18, '[wide] all 18 PBR maps live-bound');
      t.equal(wideRs.pbrDeferredCount, 0, '[wide] 0 deferred PBR maps');
      t.equal(wideRs.pbrUploadCount, 18, `[wide] exact 18 total uploads — 0 duplicate core re-uploads (got ${wideRs.pbrUploadCount})`);
      t.equal(new Set(wideResIds).size, 18, `[wide] exact 18 unique PBR HTTP requests from boot (got ${new Set(wideResIds).size})`);
      t.equal(pbrRequests.length, 8, `[wide] widening fetched ONLY the 8 newly visible prop maps (got ${pbrRequests.length})`);
      await t.shot('w3-s4-04-wide-18maps-desktop');

      // 3. Narrow back to compact mobile (390x844): hidden props release cleanly while core stays bound
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.pbrLiveBoundCount === 10, { timeout: 8000 });
      await t.waitFrames(2);
      const narrowRs = await t.game('getRenderStats');
      t.equal(narrowRs.pbrLiveBoundCount, 10, '[re-narrow] releases 8 hidden props back to 10 live core textures');
      t.expect(narrowRs.pbrReleaseCount >= 8, `[re-narrow] tracks >= 8 released prop textures (got ${narrowRs.pbrReleaseCount})`);
      t.equal(narrowRs.pbrUploadCount, 18, '[re-narrow] performs 0 extra uploads');
      t.equal(narrowRs.pbrCatalogCount, 18, '[re-narrow] keeps complete 18-map catalog');

      // 4. Widen back to desktop & cycle quality High -> 2.5D -> Ultra: clean recovery, 0 warnings, within 48 MiB
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.page.waitForFunction(() => window.__game?.getRenderStats?.()?.pbrLiveBoundCount === 18, { timeout: 8000 });
      await t.game('act', 'setGraphicsQuality', '25d');
      await t.waitFrames(2);
      const q25d = await t.game('getRenderStats');
      t.equal(q25d.renderer, 'canvas25d', '[quality-cycle] switches to 2.5D cleanly');
      t.equal(q25d.pbrLiveBoundCount, 0, '[quality-cycle] 2.5D holds 0 GPU PBR bindings');

      await t.game('act', 'setGraphicsQuality', 'ultra');
      await t.page.waitForFunction(() => {
        const rs = window.__game?.getRenderStats?.();
        return rs && rs.renderer === 'webgl3d' && rs.pbrLiveBoundCount === 18;
      }, null, { timeout: t.gpu ? WAIT_TIMEOUT : 60000 });
      await t.waitFrames(2);
      const qUltra = await t.game('getRenderStats');
      t.equal(qUltra.pbrCatalogCount, 18, '[quality-cycle Ultra] catalog === 18');
      t.equal(qUltra.pbrLiveBoundCount, 18, '[quality-cycle Ultra] rehydrates all 18 live PBR maps');
      t.equal(qUltra.pbrUploadCount, 18, '[quality-cycle Ultra] uploads exact 18 maps once on fresh renderer');
      t.expect(qUltra.estimatedTotalGpuVramBytes <= 48 * 1024 * 1024, `[quality-cycle Ultra] VRAM <= 48 MiB (${(qUltra.estimatedTotalGpuVramBytes / 1048576).toFixed(2)} MiB)`);
      t.equal(webglWarnings.length, 0, `[quality-cycle] zero WebGL warnings (${webglWarnings.join(' | ')})`);
    },
  },
  {
    name: 'pbr-consumer-delivery: W3-S4-04 file:// wide desktop 18-map offline control',
    viewports: ['desktop'],
    fileUrl: true,
    url: 'index.html?quality=high',
    async run(t) {
      await waitBootSettled(t);
      const rs = await t.game('getRenderStats');
      t.equal(rs.renderer, 'webgl3d', '[file:// wide] mounts webgl3d');
      t.equal(rs.artDataBundleActive, true, '[file:// wide] window.__HSG_ART_DATA active');
      t.equal(rs.pbrCatalogCount, 18, '[file:// wide] catalog === 18');
      t.equal(rs.pbrDecodedCount, 18, '[file:// wide] decodes all 18 PBR maps offline');
      t.equal(rs.pbrLiveBoundCount, 18, '[file:// wide] live-binds all 18 PBR maps offline');
      t.equal(rs.pbrTextureCount, 18, '[file:// wide] pbrTextureCount === 18');
      t.equal(rs.pbrDeferredCount, 0, '[file:// wide] 0 deferred maps on wide desktop');
      t.equal(rs.pbrUploadCount, 18, '[file:// wide] uploads exact 18 maps once');
    },
  },
];

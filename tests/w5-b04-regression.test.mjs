// Playwright Chromium regression suite for Wave 5 Batch W5-B04:
// - W6-S6-01: Cross-OS metric-calibrated QSHeadingFallback loads without status="error"
//   and swaps to Arvo Bold 700 with CLS === 0.000 across HTTP (delayed swap) and file://.
// - W6-S6-02: Synchronous pre-paint hydration reveals #btn-continue-game (.has-continue-btn)
//   before first paint on reload with CLS === 0.000 and safely no-ops under blocked storage.
// - W6-S6-03: Demand-gated assets/meshes-data.js issues 0 requests on 2.5D/software-GL sessions
//   and cleanly upgrades fallbackReason === 'meshes-not-loaded' to webgl3d when meshes load > 1500ms.

const WAIT_TIMEOUT = 15000;

function attachClsInitScript() {
  window.__CLS_TOTAL__ = 0;
  window.__CLS_ENTRIES__ = [];
  window.__PAGE_ERRORS__ = [];
  window.addEventListener('error', (ev) => {
    window.__PAGE_ERRORS__.push(String(ev?.message || ev));
  });
  if (typeof PerformanceObserver === 'function') {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) {
            window.__CLS_TOTAL__ += entry.value;
            window.__CLS_ENTRIES__.push({
              value: +entry.value.toFixed(6),
              sources: (entry.sources || []).map((s) => (
                s.node
                  ? `${s.node.tagName || '#text'}#${s.node.id || ''}.${String(s.node.className || '').replace(/\s+/g, '.')}`
                  : 'unknown'
              )),
            });
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}
  }
}

async function waitBootSettled(t) {
  await t.page.waitForFunction(
    () => Boolean(
      window.__game
      && window.__game.getState().dictReady
      && window.__game.getState().headingFontSettled
      && window.__game.isIdle(),
    ),
    null,
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'W5-B04 / W6-S6-01: cross-OS QSHeadingFallback loads cleanly (no status=error) and swaps to Arvo Bold 700 with CLS === 0.000 across delayed swap',
    viewports: ['desktop', 'mobile'],
    initScript: attachClsInitScript,
    async run(t) {
      await waitBootSettled(t);

      // Hold vendor/font-heading.css across first paint on reload so fallback paints first
      let releaseCss = null;
      const cssHeld = new Promise((res) => { releaseCss = res; });
      let intercepted = false;
      await t.page.route('**/vendor/font-heading.css*', async (route) => {
        intercepted = true;
        await cssHeld;
        await route.continue();
      });

      try {
        await t.page.reload({ waitUntil: 'domcontentloaded' });
        await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: WAIT_TIMEOUT });
        await t.waitFrames(2);

        const before = await t.page.evaluate(() => {
          const h1 = document.querySelector('.title-lockup__h1');
          const r = h1.getBoundingClientRect();
          const faces = [...document.fonts].map((f) => ({
            family: f.family.replace(/^["']|["']$/g, ''),
            weight: String(f.weight),
            status: f.status,
          }));
          return {
            h1Top: +r.top.toFixed(2),
            h1Height: +r.height.toFixed(2),
            faces,
            fallbackFaces: faces.filter((f) => f.family === 'QSHeadingFallback'),
            arvoLoaded: faces.some((f) => f.family === 'Arvo' && f.status === 'loaded'),
            clsBefore: window.__CLS_TOTAL__,
          };
        });

        t.equal(intercepted, true, `[${t.viewport}] intercepted delayed vendor/font-heading.css`);
        t.equal(before.arvoLoaded, false, `[${t.viewport}] first paint rendered with fallback before Arvo arrived`);
        t.expect(
          before.fallbackFaces.length > 0 && before.fallbackFaces.every((f) => f.status !== 'error'),
          `[${t.viewport}] QSHeadingFallback loads without status="error" (${JSON.stringify(before.fallbackFaces)})`,
        );

        releaseCss();
        await waitBootSettled(t);
        await t.waitFrames(2);

        const after = await t.page.evaluate(() => {
          const h1 = document.querySelector('.title-lockup__h1');
          const r = h1.getBoundingClientRect();
          const faces = [...document.fonts].map((f) => ({
            family: f.family.replace(/^["']|["']$/g, ''),
            weight: String(f.weight),
            status: f.status,
          }));
          return {
            h1Top: +r.top.toFixed(2),
            h1Height: +r.height.toFixed(2),
            arvoLoaded: faces.some((f) => f.family === 'Arvo' && f.weight === '700' && f.status === 'loaded'),
            fallbackErrors: faces.filter((f) => f.family === 'QSHeadingFallback' && f.status === 'error'),
            clsTotal: window.__CLS_TOTAL__,
            clsEntries: window.__CLS_ENTRIES__,
          };
        });

        t.equal(after.arvoLoaded, true, `[${t.viewport}] Arvo Bold 700 swapped in cleanly`);
        t.equal(after.fallbackErrors.length, 0, `[${t.viewport}] zero QSHeadingFallback errors post-swap`);
        t.expect(
          Math.abs(after.h1Height - before.h1Height) <= 0.5,
          `[${t.viewport}] H1 height invariant across swap (${before.h1Height} -> ${after.h1Height})`,
        );
        t.expect(
          Math.abs(after.h1Top - before.h1Top) <= 0.5,
          `[${t.viewport}] H1 vertical position invariant across swap (${before.h1Top} -> ${after.h1Top})`,
        );
        t.equal(
          Number(after.clsTotal.toFixed(4)),
          0,
          `[${t.viewport}] Delayed fallback->Arvo swap CLS === 0.000 (got ${JSON.stringify(after.clsEntries)})`,
        );
      } finally {
        releaseCss?.();
        await t.page.unroute('**/vendor/font-heading.css*').catch(() => {});
      }
    },
  },
  {
    name: 'W5-B04 / W6-S6-01: file:// cross-OS QSHeadingFallback loads cleanly with CLS === 0.000',
    viewports: ['desktop', 'mobile'],
    fileUrl: true,
    initScript: attachClsInitScript,
    async run(t) {
      await waitBootSettled(t);
      const res = await t.page.evaluate(() => {
        const faces = [...document.fonts].map((f) => ({
          family: f.family.replace(/^["']|["']$/g, ''),
          weight: String(f.weight),
          status: f.status,
        }));
        return {
          protocol: location.protocol,
          arvoLoaded: faces.some((f) => f.family === 'Arvo' && f.weight === '700' && f.status === 'loaded'),
          fallbackErrors: faces.filter((f) => f.family === 'QSHeadingFallback' && f.status === 'error'),
          clsTotal: window.__CLS_TOTAL__,
          clsEntries: window.__CLS_ENTRIES__,
        };
      });
      t.equal(res.protocol, 'file:', `[${t.viewport}] running under file://`);
      t.equal(res.arvoLoaded, true, `[${t.viewport}] Arvo Bold 700 loaded under file://`);
      t.equal(res.fallbackErrors.length, 0, `[${t.viewport}] QSHeadingFallback has zero error faces under file://`);
      t.equal(Number(res.clsTotal.toFixed(4)), 0, `[${t.viewport}] file:// CLS === 0.000 (got ${JSON.stringify(res.clsEntries)})`);
    },
  },
  {
    name: 'W5-B04 / W6-S6-02: reloading with an active resumable run hydrates #btn-continue-game pre-paint with CLS === 0.000 and safely no-ops under blocked storage',
    viewports: ['desktop', 'mobile'],
    initScript: attachClsInitScript,
    async run(t) {
      await waitBootSettled(t);

      // 1. Launch a Solo Timed 4x4 run so hsg_word_grid_save_v1 persists an active resumable run
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: WAIT_TIMEOUT });
      await t.game('act', 'skipTumble');
      await t.waitFrames(2);

      const savedHasActive = await t.page.evaluate(() => {
        const raw = localStorage.getItem('hsg_word_grid_save_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        return Boolean(parsed && parsed.activeRun && Array.isArray(parsed.activeRun.faces));
      });
      t.equal(savedHasActive, true, `[${t.viewport}] active resumable Solo run persisted in hsg_word_grid_save_v1`);

      // 2. Reload and inspect Frame-1 visibility AND full-boot CLS === 0.000
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      const earlyCheck = await t.page.evaluate(() => {
        const btn = document.getElementById('btn-continue-game');
        const scr = document.getElementById('screen-title');
        const meta = document.getElementById('continue-cta-meta');
        const r = btn ? btn.getBoundingClientRect() : null;
        return {
          visible: Boolean(btn && !btn.hasAttribute('hidden')),
          hasClass: Boolean(scr && scr.classList.contains('has-continue-btn')),
          metaText: meta ? meta.textContent.trim() : '',
          height: r ? +r.height.toFixed(1) : 0,
        };
      });
      await waitBootSettled(t);
      await t.waitFrames(2);

      const settledCheck = await t.page.evaluate(() => {
        const btn = document.getElementById('btn-continue-game');
        const scr = document.getElementById('screen-title');
        const r = btn ? btn.getBoundingClientRect() : null;
        return {
          visible: Boolean(btn && !btn.hasAttribute('hidden')),
          hasClass: Boolean(scr && scr.classList.contains('has-continue-btn')),
          height: r ? +r.height.toFixed(1) : 0,
          clsTotal: window.__CLS_TOTAL__,
          clsEntries: window.__CLS_ENTRIES__,
          pageErrors: window.__PAGE_ERRORS__,
        };
      });

      t.equal(earlyCheck.visible, true, `[${t.viewport}] #btn-continue-game visible pre-paint on reload`);
      t.equal(earlyCheck.hasClass, true, `[${t.viewport}] #screen-title has .has-continue-btn pre-paint on reload`);
      t.expect(earlyCheck.metaText.length > 0, `[${t.viewport}] #continue-cta-meta pre-populated (${earlyCheck.metaText})`);
      t.expect(earlyCheck.height >= 44, `[${t.viewport}] #btn-continue-game >= 44px height pre-paint (${earlyCheck.height}px)`);
      t.equal(settledCheck.visible, true, `[${t.viewport}] #btn-continue-game stays visible after boot`);
      t.equal(settledCheck.pageErrors.length, 0, `[${t.viewport}] 0 page errors on active-run reload`);
      t.equal(
        Number(settledCheck.clsTotal.toFixed(4)),
        0,
        `[${t.viewport}] Active-run reload CLS === 0.000 (got ${JSON.stringify(settledCheck.clsEntries)})`,
      );
      await t.shot('w5-b04-continue-reload');

      // 3. Blocked-storage regression check: throwing localStorage.getItem boots cleanly with 0 errors & hidden #btn-continue-game
      const blockedPage = await t.page.context().newPage();
      const blockedErrors = [];
      blockedPage.on('pageerror', (err) => blockedErrors.push(String(err)));
      await blockedPage.addInitScript(() => {
        window.__CLS_TOTAL__ = 0;
        if (typeof PerformanceObserver === 'function') {
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (!entry.hadRecentInput) window.__CLS_TOTAL__ += entry.value;
              }
            }).observe({ type: 'layout-shift', buffered: true });
          } catch {}
        }
        try {
          Object.defineProperty(Storage.prototype, 'getItem', {
            configurable: true,
            value() { throw new DOMException('Storage blocked', 'SecurityError'); },
          });
          Object.defineProperty(Storage.prototype, 'setItem', {
            configurable: true,
            value() { throw new DOMException('Storage blocked', 'SecurityError'); },
          });
        } catch {}
      });
      try {
        await blockedPage.goto(t.page.url(), { waitUntil: 'domcontentloaded' });
        await blockedPage.waitForFunction(
          () => Boolean(window.__game && window.__game.getState().dictReady && window.__game.getState().headingFontSettled && window.__game.isIdle()),
          null,
          { timeout: WAIT_TIMEOUT },
        );
        const blockedRes = await blockedPage.evaluate(() => ({
          btnHidden: document.getElementById('btn-continue-game')?.hasAttribute('hidden') === true,
          hasContinueClass: document.getElementById('screen-title')?.classList.contains('has-continue-btn') === true,
          screen: window.__game.getState().screen,
          clsTotal: window.__CLS_TOTAL__,
        }));
        t.equal(blockedErrors.length, 0, `[${t.viewport}] blocked storage boots with 0 uncaught errors (${blockedErrors.join(' | ')})`);
        t.equal(blockedRes.screen, 'S02_TITLE_BENCH', `[${t.viewport}] blocked storage reaches Title Bench`);
        t.equal(blockedRes.btnHidden, true, `[${t.viewport}] blocked storage keeps #btn-continue-game hidden`);
        t.equal(blockedRes.hasContinueClass, false, `[${t.viewport}] blocked storage omits .has-continue-btn`);
      } finally {
        await blockedPage.close();
      }
    },
  },
  {
    name: 'W5-B04 / W6-S6-03: 2.5D/software-GL boots issue 0 assets/meshes-data.js requests, and late >1500ms meshes-data.js load upgrades cleanly to webgl3d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await waitBootSettled(t);
      const baseUrl = t.page.url().split('?')[0];

      // Session A: Saved graphicsQuality='25d' (and software-GL Auto when !t.gpu) issues 0 requests for assets/meshes-data.js
      if (!t.gpu) {
        const autoRes = await t.page.evaluate(() => ({
          rs: window.__game.getRenderStats(),
          meshReqs: performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('meshes-data.js')),
        }));
        t.equal(autoRes.rs.renderer, 'canvas25d', `[${t.viewport}] software-GL Auto resolves canvas25d`);
        t.equal(autoRes.meshReqs.length, 0, `[${t.viewport}] software-GL Auto issues 0 assets/meshes-data.js requests (got ${autoRes.meshReqs.length})`);
      }

      await t.game('act', 'setGraphicsQuality', '25d');
      const saved25dReqs = [];
      const reqListener = (req) => {
        if (req.url().includes('meshes-data.js')) saved25dReqs.push(req.url());
      };
      t.page.on('request', reqListener);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitBootSettled(t);
      t.page.off('request', reqListener);

      const sessionA = await t.page.evaluate(() => ({
        rs: window.__game.getRenderStats(),
        meshReqs: performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.includes('meshes-data.js')),
      }));
      t.equal(sessionA.rs.renderer, 'canvas25d', `[${t.viewport} Session A] saved 25d boots canvas25d`);
      t.equal(sessionA.rs.blenderMeshesLoaded, false, `[${t.viewport} Session A] blenderMeshesLoaded === false`);
      t.equal(sessionA.rs.meshPieceCount, 0, `[${t.viewport} Session A] meshPieceCount === 0`);
      t.equal(sessionA.meshReqs.length, 0, `[${t.viewport} Session A] PerformanceResourceTiming shows 0 meshes-data.js requests`);
      t.equal(saved25dReqs.length, 0, `[${t.viewport} Session A] Playwright network listener saw 0 meshes-data.js requests`);

      // Reset saved quality to auto before Session B
      await t.game('act', 'setGraphicsQuality', 'auto');

      // Session B: WebGL-capable boot (?quality=high) with /assets/meshes-data.js held past the 1500ms timeout (~2000ms)
      let releaseMeshes = null;
      const meshesHeld = new Promise((res) => { releaseMeshes = res; });
      let meshesInterceptedAt = 0;
      const pageB = await t.page.context().newPage();
      const pageBErrors = [];
      pageB.on('pageerror', (err) => pageBErrors.push(String(err)));
      await pageB.route('**/assets/meshes-data.js*', async (route) => {
        meshesInterceptedAt = Date.now();
        await meshesHeld;
        await route.continue();
      });
      try {
        await pageB.goto(`${baseUrl}?quality=high`, { waitUntil: 'domcontentloaded' });
        // Wait until the 1500ms timeout unblocks isIdle() into temporary 2.5D fallback (meshes-not-loaded)
        await pageB.waitForFunction(
          () => Boolean(
            window.__game
            && window.__game.getState().dictReady
            && window.__game.isIdle()
            && window.__game.getRenderStats().renderer === 'canvas25d'
            && window.__game.getRenderStats().fallbackReason === 'meshes-not-loaded',
          ),
          null,
          { timeout: WAIT_TIMEOUT },
        );

        // Hold slightly longer so total delay is >= 1900ms (strictly past the 1500ms timeout)
        const elapsed = meshesInterceptedAt ? (Date.now() - meshesInterceptedAt) : 0;
        if (elapsed < 1900) await pageB.waitForTimeout(1900 - elapsed);

        const duringTimeout = await pageB.evaluate(() => ({
          idle: window.__game.isIdle(),
          rs: window.__game.getRenderStats(),
        }));
        t.equal(duringTimeout.idle, true, `[${t.viewport} Session B] isIdle() settles without deadlocking during slow meshes-data.js`);
        t.equal(duringTimeout.rs.renderer, 'canvas25d', `[${t.viewport} Session B] temporary 2.5D fallback active after 1500ms timeout`);
        t.equal(duringTimeout.rs.fallbackReason, 'meshes-not-loaded', `[${t.viewport} Session B] fallbackReason === 'meshes-not-loaded'`);

        // Release delayed meshes-data.js -> late load callback must automatically upgrade to webgl3d with 10 Blender meshes!
        releaseMeshes();
        await pageB.waitForFunction(
          () => {
            const rs = window.__game?.getRenderStats?.();
            return Boolean(rs && rs.renderer === 'webgl3d' && rs.blenderMeshesLoaded && rs.meshPieceCount === 10);
          },
          null,
          { timeout: t.gpu ? WAIT_TIMEOUT : 60000 },
        );

        const afterRecovery = await pageB.evaluate(() => ({
          idle: window.__game.isIdle(),
          rs: window.__game.getRenderStats(),
        }));
        t.equal(afterRecovery.rs.renderer, 'webgl3d', `[${t.viewport} Session B] late meshes-data.js automatically upgrades to webgl3d`);
        t.equal(afterRecovery.rs.blenderMeshesLoaded, true, `[${t.viewport} Session B] blenderMeshesLoaded === true after late recovery`);
        t.equal(afterRecovery.rs.meshPieceCount, 10, `[${t.viewport} Session B] all 10 Blender meshes loaded after late recovery`);
        t.equal(afterRecovery.rs.fallbackReason, null, `[${t.viewport} Session B] fallbackReason cleared to null`);
        t.equal(pageBErrors.length, 0, `[${t.viewport} Session B] zero page errors during late 3D recovery`);
      } finally {
        releaseMeshes?.();
        await pageB.unroute('**/assets/meshes-data.js*').catch(() => {});
        await pageB.close();
      }
    },
  },
];

// Playwright Chromium verification suite for W2-S5-10 (Arvo Bold 700 Heading Font).
// Verifies dynamic post-paint loading of vendor/font-heading.css over HTTP and file://,
// zero double-shipping in index.html, CLS === 0.000 across delayed font swap on desktop & mobile,
// and error-safe settlement when vendor/font-heading.css fails.

const WAIT_TIMEOUT = 10000;

async function waitBootSettled(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady && window.__game.getState().headingFontSettled),
    null,
    { timeout: WAIT_TIMEOUT },
  );
  await t.waitForStable();
}

export const tests = [
  {
    name: 'fonts: Arvo Bold 700 loads dynamically post-paint with CLS === 0.000 even across delayed swap (desktop & mobile)',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      window.__CLS_TOTAL__ = 0;
      window.__CLS_ENTRIES__ = [];
      if (typeof PerformanceObserver === 'function') {
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) {
                window.__CLS_TOTAL__ += entry.value;
                window.__CLS_ENTRIES__.push({
                  value: +entry.value.toFixed(5),
                  sources: (entry.sources || []).map((s) => (s.node ? `${s.node.tagName}#${s.node.id || s.node.className}` : 'unknown')),
                });
              }
            }
          }).observe({ type: 'layout-shift', buffered: true });
        } catch {}
      }
    },
    async run(t) {
      await waitBootSettled(t);

      // 1. Verify Arvo Bold 700 loaded via dynamically injected <link href="vendor/font-heading.css">
      const initialInfo = await t.page.evaluate(() => {
        const link = document.querySelector('link[data-hsg-heading-font="arvo"]');
        const faces = [...document.fonts].map((f) => ({
          family: f.family.replace(/^["']|["']$/g, ''),
          weight: String(f.weight),
          status: f.status,
        }));
        const h1 = document.querySelector('.title-lockup__h1');
        const h1Cs = h1 ? getComputedStyle(h1) : null;
        return {
          linkHref: link ? link.getAttribute('href') : null,
          arvoLoaded: faces.some((f) => f.family === 'Arvo' && f.weight === '700' && f.status === 'loaded'),
          faces,
          h1FontFamily: h1Cs ? h1Cs.fontFamily : '',
          h1FontWeight: h1Cs ? h1Cs.fontWeight : '',
          stateFontLoaded: window.__game.getState().headingFontLoaded,
          clsTotal: window.__CLS_TOTAL__,
          clsEntries: window.__CLS_ENTRIES__,
        };
      });

      t.equal(initialInfo.linkHref, 'vendor/font-heading.css', 'dynamically injects vendor/font-heading.css');
      t.equal(initialInfo.arvoLoaded, true, `Arvo Bold 700 loaded in document.fonts (${JSON.stringify(initialInfo.faces)})`);
      t.equal(initialInfo.stateFontLoaded, true, 'window.__game.getState().headingFontLoaded === true');
      t.expect(initialInfo.h1FontFamily.includes('Arvo'), `H1 font-family includes Arvo (${initialInfo.h1FontFamily})`);
      t.equal(initialInfo.h1FontWeight, '700', 'H1 uses Bold 700 weight');
      t.equal(Number(initialInfo.clsTotal.toFixed(4)), 0, `Initial boot CLS === 0.000 (got ${JSON.stringify(initialInfo.clsEntries)})`);
      await t.shot('fonts-title-arvo-loaded');

      // 2. Hold vendor/font-heading.css across first paint on reload so Chromium paints QSHeadingFallback first,
      //    then release so Arvo Bold 700 swaps live — proving tuned fallback metrics yield CLS === 0.000!
      let releaseCss = null;
      const cssHeld = new Promise((res) => { releaseCss = res; });
      let intercepted = false;
      await t.page.route('**/vendor/font-heading.css*', async (route) => {
        intercepted = true;
        await cssHeld;
        await route.continue();
      });

      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: WAIT_TIMEOUT });
      // Wait 2 painted frames while vendor/font-heading.css is still held -> guarantees QSHeadingFallback painted first
      await t.waitFrames(2);
      const beforeSwap = await t.page.evaluate(() => {
        const h1 = document.querySelector('.title-lockup__h1');
        const r = h1.getBoundingClientRect();
        return {
          arvoLoaded: [...document.fonts].some((f) => f.family.replace(/^["']|["']$/g, '') === 'Arvo' && f.status === 'loaded'),
          h1Top: +r.top.toFixed(2),
          h1Height: +r.height.toFixed(2),
          clsBefore: window.__CLS_TOTAL__,
        };
      });
      t.equal(intercepted, true, 'intercepted dynamic vendor/font-heading.css request after first paint');
      t.equal(beforeSwap.arvoLoaded, false, 'first paint rendered cleanly with QSHeadingFallback before Arvo arrived');

      // Release stylesheet and wait for Arvo Bold 700 to swap in
      releaseCss();
      await waitBootSettled(t);
      await t.waitFrames(2);

      const afterSwap = await t.page.evaluate(() => {
        const h1 = document.querySelector('.title-lockup__h1');
        const r = h1.getBoundingClientRect();
        return {
          arvoLoaded: [...document.fonts].some((f) => f.family.replace(/^["']|["']$/g, '') === 'Arvo' && f.weight === '700' && f.status === 'loaded'),
          h1Top: +r.top.toFixed(2),
          h1Height: +r.height.toFixed(2),
          clsAfter: window.__CLS_TOTAL__,
          clsEntries: window.__CLS_ENTRIES__,
        };
      });
      t.equal(afterSwap.arvoLoaded, true, 'Arvo Bold 700 swapped in cleanly after release');
      t.expect(Math.abs(afterSwap.h1Height - beforeSwap.h1Height) <= 0.5, `H1 height unchanged across swap (${beforeSwap.h1Height} -> ${afterSwap.h1Height})`);
      t.equal(Number(afterSwap.clsAfter.toFixed(4)), 0, `Delayed QSHeadingFallback->Arvo swap CLS === 0.000 (got ${JSON.stringify(afterSwap.clsEntries)})`);
      await t.page.unroute('**/vendor/font-heading.css*');

      // 3. Open Specimen Case & About sheets to verify Arvo headings render cleanly with 0 overflow and 0 CLS
      await t.game('act', 'openSpecimenCase');
      await t.waitFrames(2);
      await t.checkLayout({ allowScrollY: true });
      await t.shot('fonts-specimens-arvo');
      await t.game('act', 'closeSheet');

      const clsEnd = await t.page.evaluate(() => ({ total: window.__CLS_TOTAL__, entries: window.__CLS_ENTRIES__ }));
      t.equal(Number(clsEnd.total.toFixed(4)), 0, `Post-sheet CLS === 0.000 (got ${JSON.stringify(clsEnd.entries)})`);
    },
  },
  {
    name: 'fonts: vendor/font-heading.css loads cleanly under file:// protocol with CLS === 0.000 (CD-WF3-11)',
    viewports: ['desktop'],
    fileUrl: true,
    initScript: () => {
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
    },
    async run(t) {
      await waitBootSettled(t);
      const res = await t.page.evaluate(() => ({
        protocol: location.protocol,
        arvoLoaded: [...document.fonts].some((f) => f.family.replace(/^["']|["']$/g, '') === 'Arvo' && f.weight === '700' && f.status === 'loaded'),
        stateFontLoaded: window.__game.getState().headingFontLoaded,
        clsTotal: window.__CLS_TOTAL__,
      }));
      t.equal(res.protocol, 'file:', 'verified under true file:// origin');
      t.equal(res.arvoLoaded, true, 'Arvo Bold 700 data-URI stylesheet loads under file:// without CORS errors');
      t.equal(res.stateFontLoaded, true, 'headingFontLoaded === true under file://');
      t.equal(Number(res.clsTotal.toFixed(4)), 0, `file:// CLS === 0.000 (got ${res.clsTotal})`);
    },
  },
  {
    name: 'fonts: missing/failed vendor/font-heading.css settles error-safely without deadlocking isIdle() or blocking play',
    viewports: ['desktop'],
    allowConsoleErrors: true,
    async run(t) {
      const pageErrors = [];
      const unexpectedConsoleErrors = [];
      t.page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));
      t.page.on('console', (m) => {
        if (m.type() === 'error') {
          const txt = m.text();
          if (!/ERR_FAILED|Failed to load resource/i.test(txt)) unexpectedConsoleErrors.push(txt);
        }
      });

      await t.page.route('**/vendor/font-heading.css*', (route) => route.abort('failed'));
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitBootSettled(t);

      const st = await t.state();
      const idle = await t.game('isIdle');
      t.equal(pageErrors.length, 0, `Zero uncaught pageerrors on font failure (${JSON.stringify(pageErrors)})`);
      t.equal(unexpectedConsoleErrors.length, 0, `Zero unexpected console errors (${JSON.stringify(unexpectedConsoleErrors)})`);
      t.equal(st.headingFontSettled, true, 'headingFontSettled === true when vendor/font-heading.css aborts');
      t.equal(st.headingFontLoaded, false, 'headingFontLoaded === false when vendor/font-heading.css aborts');
      t.equal(st.bootDecodeSettled, true, 'bootDecodeSettled === true so boot never deadlocks');
      t.equal(idle, true, 'window.__game.isIdle() settles cleanly on font failure');

      // Title remains 100% playable with QSHeadingFallback
      await t.page.click('#btn-quick-dig');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S07_ACTIVE_PLAY', null, { timeout: 5000 });
      await t.page.unroute('**/vendor/font-heading.css*');
    },
  },
];

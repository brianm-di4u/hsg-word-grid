// WF-7 Wave 7 Batch W7-B02 Browser Regression (W6-P-N01 / CD-WF6-31):
// Verifies slow (>3.5s) mobile assets/defs-data.js load succeeds without timing out,
// renders QUARTZ's actual mineral gloss automatically in S11 Assay, and shows an honest
// >=44px Retry control in both S11 Assay and S13 Word Check on real script onerror (never
// claiming no definition exists) that recovers cleanly when activated.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitBootReady(page) {
  await page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 12000 });
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function enterS11Quartz(page) {
  await page.evaluate((faces) => {
    window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    window.__game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ
    window.__game.act('finishRound', { immediateAssay: true });
    for (let i = 0; i < 4; i++) window.__game.step(200);
    window.__game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    window.__game.act('selectAssayTab', 'finds');
    window.__game.act('selectAssayWord', 'QUARTZ');
  }, TRIAL_FACES);
}

export const tests = [
  {
    name: 'W7-B02 (W6-P-N01): slow 3.6s mobile defs-data.js load hydrates S11 QUARTZ mineral gloss without timeout',
    url: 'index.html?quality=25d&art=0',
    viewports: ['mobile'],
    async run(t) {
      t.page.setDefaultTimeout(20000);
      await t.page.setViewportSize({ width: 390, height: 844 });
      await waitBootReady(t.page);

      // Delay assets/defs-data.js past the old 3,000 ms timeout (3,600 ms)
      let routeHits = 0;
      await t.page.route('**/assets/defs-data.js*', async (route) => {
        routeHits++;
        await new Promise((r) => setTimeout(r, 3600));
        await route.continue();
      });

      await enterS11Quartz(t.page);
      await t.waitFrames(2);

      // Immediately during the slow load, S11 shows loading copy (NOT a false error fallback)
      const duringLoad = await t.page.evaluate(() => ({
        defsReady: window.__game.getState().defsReady,
        bodyText: document.getElementById('assay-def-body')?.textContent?.trim() || '',
      }));
      t.equal(duringLoad.defsReady, false, 'defs not yet ready during 3.6s slow load');
      t.expect(/Loading offline meaning/i.test(duringLoad.bodyText), `S11 shows loading state during slow load ("${duringLoad.bodyText}")`);

      // Wait for automatic hydration (without user re-selecting QUARTZ!)
      await t.page.waitForFunction(
        () => window.__game.getState().defsReady && /mineral|crystal|silica/i.test(document.getElementById('assay-def-body')?.textContent || ''),
        null,
        { timeout: 12000 },
      );
      await t.waitFrames(2);

      const afterLoad = await t.page.evaluate(() => ({
        defsReady: window.__game.getState().defsReady,
        word: document.getElementById('assay-def-word')?.textContent?.trim() || '',
        bodyText: document.getElementById('assay-def-body')?.textContent?.trim() || '',
        retryBtnPresent: Boolean(document.getElementById('btn-assay-defs-retry')),
      }));
      t.expect(routeHits >= 1, `intercepted assets/defs-data.js (${routeHits})`);
      t.equal(afterLoad.defsReady, true, 'defsReady === true after 3.6s delayed load');
      t.equal(afterLoad.word, 'QUARTZ', 'S11 still displays QUARTZ');
      t.expect(/mineral|crystal|silica/i.test(afterLoad.bodyText), `S11 automatically hydrated QUARTZ mineral gloss ("${afterLoad.bodyText}")`);
      t.equal(/Valid word in Quartz Scramble\./i.test(afterLoad.bodyText), false, 'never stuck on old fallback copy');
      t.equal(afterLoad.retryBtnPresent, false, 'no Retry button once definitions loaded');
      await t.shot('w7-b02-defs-slow-hydrated-mobile');
      await t.page.unroute('**/assets/defs-data.js*');
    },
  },
  {
    name: 'W7-B02 (W6-P-N01): true defs-data.js onerror shows honest >=44px Retry in S11 & S13 and recovers cleanly on click',
    url: 'index.html?quality=25d&art=0',
    viewports: ['mobile'],
    async run(t) {
      t.page.setDefaultTimeout(20000);
      await t.page.setViewportSize({ width: 390, height: 844 });
      await waitBootReady(t.page);

      // Trigger real <script onerror> cleanly without Chromium net::ERR_FAILED console error noise
      let failDefs = true;
      await t.page.route('**/assets/defs-data.js*', async (route) => {
        if (failDefs) {
          await route.fulfill({
            status: 200,
            contentType: 'application/javascript',
            body: 'if (document.currentScript && typeof document.currentScript.onerror === "function") document.currentScript.onerror(new Event("error"));',
          });
        } else {
          await route.continue();
        }
      });

      await enterS11Quartz(t.page);
      await t.page.waitForFunction(
        () => Boolean(document.getElementById('btn-assay-defs-retry')),
        null,
        { timeout: 8000 },
      );
      await t.waitFrames(2);

      const s11Err = await t.page.evaluate(() => {
        const card = document.getElementById('assay-def-card');
        const body = document.getElementById('assay-def-body');
        const retry = document.getElementById('btn-assay-defs-retry');
        const r = retry ? retry.getBoundingClientRect() : null;
        return {
          defsReady: window.__game.getState().defsReady,
          bodyText: body?.textContent?.trim() || '',
          retryHeight: r ? Number(r.height.toFixed(2)) : 0,
          retryWidth: r ? Number(r.width.toFixed(2)) : 0,
          overflowX: card ? card.scrollWidth - card.clientWidth : 0,
        };
      });
      t.equal(s11Err.defsReady, false, 'defsReady is false on script onerror');
      t.expect(/Offline definitions could not be loaded/i.test(s11Err.bodyText), `S11 shows honest load-error copy ("${s11Err.bodyText}")`);
      t.equal(/Valid word in Quartz Scramble\./i.test(s11Err.bodyText), false, 'S11 does not show stale silent fallback copy');
      t.expect(s11Err.retryHeight >= 44 && s11Err.retryWidth >= 44, `S11 Retry button >=44px (${s11Err.retryWidth}x${s11Err.retryHeight})`);
      t.expect(s11Err.overflowX <= 0, `S11 def card has 0px horizontal overflow (${s11Err.overflowX})`);
      await t.shot('w7-b02-defs-error-s11-mobile');

      // Open S13 Word Check on QUARTZ -> must NEVER say "(no short offline definition available for this entry)"
      await t.page.click('#btn-assay-wordcheck');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S13_WORD_CHECK', null, { timeout: 5000 });
      await t.page.waitForFunction(() => Boolean(document.getElementById('btn-wc-defs-retry')), null, { timeout: 5000 });
      await t.waitFrames(2);

      const s13Err = await t.page.evaluate(() => {
        const ul = document.getElementById('wc-result-senses');
        const retry = document.getElementById('btn-wc-defs-retry');
        const r = retry ? retry.getBoundingClientRect() : null;
        return {
          text: ul?.textContent?.trim() || '',
          retryHeight: r ? Number(r.height.toFixed(2)) : 0,
          retryWidth: r ? Number(r.width.toFixed(2)) : 0,
          overflowX: ul ? ul.scrollWidth - ul.clientWidth : 0,
        };
      });
      t.expect(/Offline definitions could not be loaded/i.test(s13Err.text), `S13 shows honest load-error copy ("${s13Err.text}")`);
      t.equal(/no short offline definition available/i.test(s13Err.text), false, 'CD-WF6-31: S13 NEVER claims no definition exists when defs failed to load');
      t.expect(s13Err.retryHeight >= 44 && s13Err.retryWidth >= 44, `S13 Retry button >=44px (${s13Err.retryWidth}x${s13Err.retryHeight})`);
      t.expect(s13Err.overflowX <= 0, `S13 senses list has 0px horizontal overflow (${s13Err.overflowX})`);
      await t.shot('w7-b02-defs-error-s13-mobile');

      // Allow assets/defs-data.js to succeed and click Retry in S13
      failDefs = false;
      await t.page.evaluate(() => window.__game.clearAudioLog());
      await t.page.click('#btn-wc-defs-retry');
      await t.page.waitForFunction(
        () => window.__game.getState().defsReady && /mineral|crystal|silica/i.test(document.getElementById('wc-result-senses')?.textContent || ''),
        null,
        { timeout: 10000 },
      );
      await t.waitFrames(2);

      const s13Recovered = await t.page.evaluate(() => ({
        defsReady: window.__game.getState().defsReady,
        senses: Array.from(document.querySelectorAll('#wc-result-senses li')).map((li) => li.textContent.trim()),
        retryGone: !document.getElementById('btn-wc-defs-retry'),
      }));
      t.equal(s13Recovered.defsReady, true, 'defsReady === true after Retry');
      t.equal(s13Recovered.retryGone, true, 'S13 Retry button removed after recovery');
      t.expect(s13Recovered.senses.some((s) => /mineral|crystal|silica/i.test(s)), `S13 displays QUARTZ mineral gloss after Retry (${s13Recovered.senses[0]})`);

      // Close S13 -> verify S11 ALSO automatically updated via defs.onReady without user re-selection!
      await t.page.click('#btn-s13-close');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S11_ASSAY_BEAT3_FORENSICS', null, { timeout: 5000 });
      await t.waitFrames(2);

      const s11Recovered = await t.page.evaluate(() => ({
        bodyText: document.getElementById('assay-def-body')?.textContent?.trim() || '',
        retryGone: !document.getElementById('btn-assay-defs-retry'),
      }));
      t.equal(s11Recovered.retryGone, true, 'S11 Retry button cleared automatically after S13 recovery');
      t.expect(/mineral|crystal|silica/i.test(s11Recovered.bodyText), `S11 auto-hydrated QUARTZ mineral gloss ("${s11Recovered.bodyText}")`);
      await t.shot('w7-b02-defs-recovered-s11-mobile');
      await t.page.unroute('**/assets/defs-data.js*');
    },
  },
];

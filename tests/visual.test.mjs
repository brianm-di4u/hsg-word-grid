// Painted Visual Regression, Painted-vs-Graybox Parity, 200px Shelf & ?art=0 Suite (W3-S4-13, W6-S6-03).
// Covers desktop & mobile painted screenshots (Title, Mode Drawer Rivals, Active 4x4, Active 5x5,
// Rival Showdown S10, Assay Forensics S11, Specimen Case S04, About/Credits S12), ?art=0 zero-WebP
// zero-404 fallback, non-focus-stealing lazy decodes (CD-WF3-12), CLS === 0.000, 200px portal shelf
// readability, broken-WebP error-safe settlement, and true file:// painted delivery (CD-WF3-11, CD-WF6-08).

import fs from 'node:fs';
import path from 'node:path';

const WAIT_TIMEOUT = 10000;
const EXPECTED_AI_CREDIT =
  'Painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository.';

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
  await t.waitForStable();
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

function clsInitScript() {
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
    name: 'visual: painted Title, Mode Drawer rivals, Active 4x4 & 5x5, Rival Showdown, Assay Forensics, Specimen Case & About credit',
    viewports: ['desktop', 'mobile'],
    initScript: clsInitScript,
    async run(t) {
      const badResponses = [];
      const failedRequests = [];
      t.page.on('response', (res) => {
        if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`);
      });
      t.page.on('requestfailed', (req) => {
        failedRequests.push(`${req.url()} (${req.failure()?.errorText || 'failed'})`);
      });

      await waitBootReady(t);

      // 1. S02 Title Bench: DOM <img> boot backdrops mounted (zero CSS url(../assets/)), CLS === 0.000
      const bootAudit = await t.page.evaluate(() => {
        const bgTable = document.getElementById('art-bg-table');
        const bgTitle = document.getElementById('art-bg-title');
        const heroSvg = document.getElementById('title-hero-svg');
        const cssAssetUrls = [];
        for (const sheet of Array.from(document.styleSheets || [])) {
          let rules;
          try { rules = sheet.cssRules; } catch { continue; }
          for (const rule of Array.from(rules || [])) {
            const text = rule.cssText || '';
            if (/url\([^)]*assets\//i.test(text)) cssAssetUrls.push(text.slice(0, 120));
          }
        }
        return {
          dataArt: document.documentElement.getAttribute('data-art'),
          state: window.__game.getState(),
          bgTable: {
            hidden: bgTable.hasAttribute('hidden'),
            src: bgTable.getAttribute('src') || '',
            complete: bgTable.complete,
            w: bgTable.naturalWidth,
            h: bgTable.naturalHeight,
          },
          bgTitle: {
            hidden: bgTitle.hasAttribute('hidden'),
            src: bgTitle.getAttribute('src') || '',
            complete: bgTitle.complete,
            w: bgTitle.naturalWidth,
            h: bgTitle.naturalHeight,
          },
          heroSvgHidden: heroSvg.hasAttribute('hidden'),
          cssAssetUrls,
        };
      });

      t.equal(bootAudit.dataArt, 'painted', 'html[data-art="painted"] set after boot WebP decode');
      t.equal(bootAudit.state.artState.artDisabled, false, 'painted mode has artDisabled === false');
      t.equal(bootAudit.state.bootArtSettled, true, 'bootArtSettled === true');
      t.equal(bootAudit.bgTable.hidden, false, '#art-bg-table visible via DOM <img>');
      t.equal(bootAudit.bgTable.src, 'assets/bg-table-cedar.webp', '#art-bg-table mounts bg-table-cedar.webp');
      t.equal(bootAudit.bgTable.complete && bootAudit.bgTable.w === 1280 && bootAudit.bgTable.h === 800, true, '#art-bg-table decoded 1280x800');
      t.equal(bootAudit.bgTitle.hidden, false, '#art-bg-title visible via DOM <img>');
      t.equal(bootAudit.bgTitle.src, 'assets/bg-title-ouachita.webp', '#art-bg-title mounts bg-title-ouachita.webp');
      t.equal(bootAudit.bgTitle.complete && bootAudit.bgTitle.w === 1280 && bootAudit.bgTitle.h === 720, true, '#art-bg-title decoded 1280x720');
      t.equal(bootAudit.heroSvgHidden, true, 'SVG fallback hidden after painted title mounts');
      t.equal(bootAudit.cssAssetUrls.length, 0, `CD-WF6-08: zero CSS url(assets/...) rules (found ${bootAudit.cssAssetUrls.join('; ')})`);

      await t.checkLayout({ allowScrollY: false });
      await t.contrastReport({ fail: true, fallbackBg: [31, 51, 36] });
      const clsBoot = await t.page.evaluate(() => ({ total: window.__CLS_TOTAL__, entries: window.__CLS_ENTRIES__ }));
      t.equal(Number(clsBoot.total.toFixed(4)), 0, `Painted boot (WebPs + Arvo) CLS === 0.000 (got ${JSON.stringify(clsBoot.entries)})`);
      await t.shot('visual-01-title-painted');

      // 2. S03 Mode Drawer: lazy rival portraits decode cleanly without stealing focus (CD-WF3-12) or CLS
      const clsBeforeDrawer = await t.page.evaluate(() => window.__CLS_TOTAL__);
      await t.page.click('#btn-more-modes');
      await t.page.evaluate(() => document.getElementById('rival-opt-holloway')?.focus());
      await t.waitForStable();
      const clsAfterDrawer = await t.page.evaluate(() => window.__CLS_TOTAL__);
      t.equal(Number((clsAfterDrawer - clsBeforeDrawer).toFixed(4)), 0, 'Lazy rival portrait decode produces CLS === 0.000');
      const drawerAudit = await t.page.evaluate(() => {
        const activeId = document.activeElement ? document.activeElement.id : null;
        const cards = Array.from(document.querySelectorAll('#s03-rival-list .rival-card')).map((btn) => {
          const img = btn.querySelector('.rival-pip__img');
          const mono = btn.querySelector('.rival-pip__mono');
          return {
            id: btn.getAttribute('data-rival-id'),
            imgHidden: img ? img.hasAttribute('hidden') : true,
            src: img ? img.getAttribute('src') || '' : '',
            complete: img ? img.complete : false,
            w: img ? img.naturalWidth : 0,
            h: img ? img.naturalHeight : 0,
            monoHidden: mono ? mono.hasAttribute('hidden') : false,
          };
        });
        return {
          activeId,
          cards,
          tagText: document.getElementById('s03-rival-tag')?.textContent?.trim() || '',
          orientHintBottom: +document.getElementById('s03-orient-hint').getBoundingClientRect().bottom.toFixed(1),
          drawerFootTop: +document.querySelector('#sheet-modes .sheet__foot').getBoundingClientRect().top.toFixed(1),
          vw: window.innerWidth,
          vh: window.innerHeight,
        };
      });

      t.equal(drawerAudit.activeId, 'rival-opt-holloway', 'CD-WF3-12: lazy rival WebP decode does not steal focus');
      t.expect(/Boone/i.test(drawerAudit.tagText), `W6-S2-04: programmatic focus does not desync #s03-rival-tag away from checked Boone ("${drawerAudit.tagText}")`);
      if (drawerAudit.vw >= 960) {
        t.expect(drawerAudit.orientHintBottom <= drawerAudit.drawerFootTop + 2 && drawerAudit.orientHintBottom <= drawerAudit.vh, `W6-S2-04: desktop #s03-orient-hint sits above 800px fold (${drawerAudit.orientHintBottom}px <= ${drawerAudit.drawerFootTop}px)`);
      }
      t.equal(drawerAudit.cards.length, 4, 'All 4 Ouachita AI Rival cards mounted');
      for (const c of drawerAudit.cards) {
        t.equal(c.imgHidden, false, `Rival ${c.id} painted portrait visible`);
        t.equal(c.src, `assets/rival-${c.id}.webp`, `Rival ${c.id} mounts assets/rival-${c.id}.webp`);
        t.equal(c.complete && c.w === 256 && c.h === 256, true, `Rival ${c.id} decoded 256x256`);
        t.equal(c.monoHidden, true, `Rival ${c.id} monogram hidden when portrait mounted`);
      }
      await t.checkLayout({ allowScrollY: true });
      await t.shot('visual-02-mode-drawer-rivals');

      await t.page.click('#btn-s03-close');
      await t.waitFrames(2);
      const returnedFocusId = await t.page.evaluate(() => document.activeElement?.id || null);
      t.equal(returnedFocusId, 'btn-more-modes', 'Closing Mode Drawer restores focus to #btn-more-modes');

      // 3. S07 Active Play 4x4 (Painted cedar backdrop + Nora Holloway HUD pip + active 3x Bridge trace)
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
      await t.waitForStable();
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (Specimen + 2x Vein)
      await stepMs(t, 600);
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: false }); // NEAR (live 3x Bridge seam)
      await stepMs(t, 200);
      await t.waitFrames(2);

      const pipAudit = await t.page.evaluate(() => {
        const img = document.getElementById('rival-pip-img');
        const mono = document.getElementById('rival-pip-monogram');
        return {
          hidden: img.hasAttribute('hidden'),
          src: img.getAttribute('src') || '',
          complete: img.complete,
          w: img.naturalWidth,
          h: img.naturalHeight,
          monoHidden: mono.hasAttribute('hidden'),
        };
      });
      t.equal(pipAudit.hidden, false, 'Active HUD Rival Pip portrait visible');
      t.equal(pipAudit.src, 'assets/rival-holloway.webp', 'Active HUD Rival Pip mounts Nora Holloway portrait');
      t.equal(pipAudit.complete && pipAudit.w === 256 && pipAudit.h === 256, true, 'Active HUD Rival Pip decoded 256x256');
      t.equal(pipAudit.monoHidden, true, 'Active HUD Rival monogram hidden when portrait mounted');
      await t.checkLayout({ allowScrollY: false });
      await t.shot('visual-03-active-4x4-painted');

      // 4. S07 Active Play 5x5 (Big Vein painted workbench)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [0, 18],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 808,
      });
      await t.waitForStable();
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3], submit: false }); // QUART
      await stepMs(t, 200);
      await t.waitFrames(2);
      const m5 = await t.game('getLayoutMetrics');
      t.expect(m5.cubeSize >= 52, `Painted 5x5 active cubeSize ${m5.cubeSize} >= 52px`);
      await t.checkLayout({ allowScrollY: false });
      await t.shot('visual-04-active-5x5-painted');

      // 5. S10 Rival Showdown & S11 Assay Forensics (painted)
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_4X4,
        veinIndices: [1, 10],
        mode: 'rival',
        rivalId: 'holloway',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 707,
      });
      await t.waitForStable();
      await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ (Specimen AR-GQ-01)
      await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE (Specimen AR-OF-01)
      await t.game('act', 'tracePath', { path: [10, 5, 1, 2], submit: true }); // NEAR (3x Bridge)
      await t.game('act', 'tracePath', { path: [4, 5, 1, 2], submit: true }); // SEAR
      await stepMs(t, 600);

      await t.game('act', 'finishRound', { immediateAssay: true });
      await stepMs(t, 2400);
      await t.waitForStable();

      const showdownAudit = await t.page.evaluate(() => {
        const img = document.getElementById('rival-showdown-img');
        const mono = document.getElementById('rival-showdown-monogram');
        return {
          screen: window.__game.getState().screen,
          imgHidden: img.hasAttribute('hidden'),
          src: img.getAttribute('src') || '',
          complete: img.complete,
          w: img.naturalWidth,
          h: img.naturalHeight,
          monoHidden: mono.hasAttribute('hidden'),
        };
      });
      t.equal(showdownAudit.screen, 'S10_ASSAY_BEAT1_2_SUMMARY', 'Rival match enters S10_ASSAY_BEAT1_2_SUMMARY');
      t.equal(showdownAudit.imgHidden, false, 'S10 Rival Showdown mounts painted portrait');
      t.equal(showdownAudit.src, 'assets/rival-holloway.webp', 'S10 Rival Showdown displays Nora Holloway portrait');
      t.equal(showdownAudit.complete && showdownAudit.w === 256 && showdownAudit.h === 256, true, 'S10 Rival Showdown portrait decoded 256x256');
      t.equal(showdownAudit.monoHidden, true, 'S10 Rival Showdown monogram hidden');
      await t.checkLayout({ allowScrollY: true });
      await t.shot('visual-05-rival-showdown-s10');

      // Switch to S11 Split-Tray Assay Forensics and illuminate Specimen QUARTZ
      await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      await t.game('act', 'selectAssayWord', 'QUARTZ');
      await stepMs(t, 400);
      await t.waitForStable();
      await t.checkLayout({ allowScrollY: false });
      await t.shot('visual-06-assay-forensics-s11');

      // 6. S04 Specimen Case: all 4 lazy tray vignettes decode cleanly without stealing focus (CD-WF3-08/12) or CLS
      const clsBeforeSpecimens = await t.page.evaluate(() => window.__CLS_TOTAL__);
      await t.game('act', 'openSpecimenCase', { trayId: 'geology' });
      await t.page.evaluate(() => document.getElementById('stab-geology')?.focus());
      await t.waitForStable();

      const focusedAfterVig = await t.page.evaluate(() => document.activeElement?.id || null);
      t.equal(focusedAfterVig, 'stab-geology', 'CD-WF3-12: lazy Specimen tray vignette decode does not steal focus');

      for (const trayId of ['geology', 'springs', 'forest', 'history']) {
        await t.game('act', 'selectSpecimenTray', trayId);
        await t.waitForStable();
        const vig = await t.page.evaluate(() => {
          const img = document.querySelector('.tray-banner__img');
          const svg = document.querySelector('.tray-banner__svg');
          return {
            hidden: img ? img.hasAttribute('hidden') : true,
            src: img ? img.getAttribute('src') || '' : '',
            complete: img ? img.complete : false,
            w: img ? img.naturalWidth : 0,
            h: img ? img.naturalHeight : 0,
            svgHidden: svg ? svg.hasAttribute('hidden') : false,
          };
        });
        t.equal(vig.hidden, false, `Specimen tray "${trayId}" painted vignette visible`);
        t.equal(vig.src, `assets/tray-${trayId}.webp`, `Specimen tray "${trayId}" mounts assets/tray-${trayId}.webp`);
        t.equal(vig.complete && vig.w === 320 && vig.h === 180, true, `Specimen tray "${trayId}" decoded 320x180`);
        t.equal(vig.svgHidden, true, `Specimen tray "${trayId}" SVG fallback hidden`);
      }

      const clsAfterSpecimens = await t.page.evaluate(() => window.__CLS_TOTAL__);
      t.equal(Number((clsAfterSpecimens - clsBeforeSpecimens).toFixed(4)), 0, 'Lazy Specimen tray vignette mounts produce CLS === 0.000');

      await t.game('act', 'selectSpecimenTray', 'geology');
      await t.waitForStable();
      await t.checkLayout({ allowScrollY: true });
      await t.shot('visual-07-specimen-case-painted');

      await t.game('act', 'closeSheet');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'S11_ASSAY_BEAT3_FORENSICS', 'Closing Specimen Case returns cleanly to S11 Assay');

      // 7. S12 About & Provenance: exact Owner Decision 4/51/136 vendor-neutral AI-art credit
      await t.game('act', 'returnToTitle');
      await t.page.click('#btn-nav-about');
      await t.waitFrames(2);
      const aboutAudit = await t.page.evaluate(() => ({
        credit: document.getElementById('about-art-credit')?.textContent?.trim() || '',
        fullText: document.getElementById('sheet-about')?.textContent || '',
      }));
      t.equal(aboutAudit.credit, EXPECTED_AI_CREDIT, 'Owner Decision 4/136 exact vendor-neutral AI-art credit line');
      t.equal(
        /\b(openai|gemini|midjourney|dall-?e|finished by hand)\b/i.test(aboutAudit.fullText),
        false,
        'About sheet names zero single AI vendor and omits "finished by hand" (Owner Decisions 4, 51, 136)',
      );
      await t.checkLayout({ allowScrollY: true });
      await t.shot('visual-08-about-provenance');

      // 8. Final zero-404 and zero-failed-request assertions
      t.equal(badResponses.length, 0, `Zero HTTP >= 400 / 404 responses (got ${badResponses.join(', ')})`);
      t.equal(failedRequests.length, 0, `Zero failed network requests (got ${failedRequests.join(', ')})`);
    },
  },
  {
    name: 'visual: ?art=0 fallback makes zero WebP requests, zero 404s, and keeps procedural Title, Rivals & Specimen SVGs intact',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?art=0',
    async run(t) {
      const webpRequests = [];
      const badResponses = [];
      t.page.on('request', (req) => {
        if (/\.webp(?:[?#]|$)/i.test(req.url())) webpRequests.push(req.url());
      });
      t.page.on('response', (res) => {
        if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`);
      });

      await waitBootReady(t);
      const art0Title = await t.page.evaluate(() => ({
        dataArt: document.documentElement.getAttribute('data-art'),
        artDisabled: window.__game.getState().artState.artDisabled,
        bgTableHidden: document.getElementById('art-bg-table').hasAttribute('hidden'),
        bgTitleHidden: document.getElementById('art-bg-title').hasAttribute('hidden'),
        heroSvgHidden: document.getElementById('title-hero-svg').hasAttribute('hidden'),
      }));
      t.equal(art0Title.dataArt, 'procedural', '?art=0 sets data-art="procedural"');
      t.equal(art0Title.artDisabled, true, '?art=0 reports artDisabled === true');
      t.equal(art0Title.bgTableHidden, true, '?art=0 keeps #art-bg-table hidden');
      t.equal(art0Title.bgTitleHidden, true, '?art=0 keeps #art-bg-title hidden');
      t.equal(art0Title.heroSvgHidden, false, '?art=0 displays procedural #title-hero-svg');
      await t.checkLayout({ allowScrollY: false });
      await t.shot('visual-09-title-art0-fallback');

      // Mode Drawer under ?art=0 keeps all 4 monograms visible and <img>s hidden
      await t.page.click('#btn-more-modes');
      await t.waitForStable();
      const drawer0 = await t.page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('#s03-rival-list .rival-pip__img'));
        const monos = Array.from(document.querySelectorAll('#s03-rival-list .rival-pip__mono'));
        return {
          allImgsHidden: imgs.length === 4 && imgs.every((el) => el.hasAttribute('hidden')),
          allMonosVisible: monos.length === 4 && monos.every((el) => !el.hasAttribute('hidden')),
        };
      });
      t.equal(drawer0.allImgsHidden, true, '?art=0 keeps all 4 Mode Drawer rival <img> elements hidden');
      t.equal(drawer0.allMonosVisible, true, '?art=0 keeps all 4 Mode Drawer monograms visible');
      await t.page.click('#btn-s03-close');

      // Active 4x4 Rival under ?art=0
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
      await t.waitForStable();
      const pip0 = await t.page.evaluate(() => ({
        imgHidden: document.getElementById('rival-pip-img').hasAttribute('hidden'),
        monoHidden: document.getElementById('rival-pip-monogram').hasAttribute('hidden'),
        monoText: document.getElementById('rival-pip-monogram').textContent.trim(),
      }));
      t.equal(pip0.imgHidden, true, '?art=0 keeps #rival-pip-img hidden');
      t.equal(pip0.monoHidden, false, '?art=0 keeps #rival-pip-monogram visible');
      t.equal(pip0.monoText, 'NH', '?art=0 displays NH monogram for Nora Holloway');
      await t.checkLayout({ allowScrollY: false });
      await t.shot('visual-10-active-art0-fallback');

      // Specimen Case under ?art=0 keeps SVG fallback vignettes across all 4 trays
      await t.game('act', 'openSpecimenCase', { trayId: 'geology' });
      await t.waitForStable();
      for (const trayId of ['geology', 'springs', 'forest', 'history']) {
        await t.game('act', 'selectSpecimenTray', trayId);
        await t.waitForStable();
        const v0 = await t.page.evaluate(() => ({
          imgHidden: document.querySelector('.tray-banner__img').hasAttribute('hidden'),
          svgHidden: document.querySelector('.tray-banner__svg').hasAttribute('hidden'),
        }));
        t.equal(v0.imgHidden, true, `?art=0 keeps tray "${trayId}" <img> hidden`);
        t.equal(v0.svgHidden, false, `?art=0 shows tray "${trayId}" SVG fallback`);
      }

      t.equal(webpRequests.length, 0, `?art=0 must make ZERO .webp requests (got ${webpRequests.join(', ')})`);
      t.equal(badResponses.length, 0, `?art=0 must have ZERO 404 responses (got ${badResponses.join(', ')})`);
    },
  },
  {
    name: 'visual: painted-vs-graybox layout parity & 200px portal shelf thumbnail readability check',
    viewports: ['desktop'],
    async run(t) {
      await waitBootReady(t);

      // 1. Measure painted Title + Active 4x4 + Active 5x5 geometry and capture 200px shelf thumbnail
      const paintedTitle = await t.page.evaluate(() => {
        const hero = document.getElementById('title-hero').getBoundingClientRect();
        const cta = document.getElementById('btn-quick-dig').getBoundingClientRect();
        return {
          heroW: Math.round(hero.width),
          heroH: Math.round(hero.height),
          ctaW: Math.round(cta.width),
          ctaH: Math.round(cta.height),
        };
      });

      // Render true 200x125 portal shelf scale thumbnail from live painted Title screenshot & verify contrast + zero amethyst
      const fullTitleBuf = await t.page.screenshot();
      const shelfAudit = await t.page.evaluate(async (b64) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + b64;
        await img.decode();
        const sw = 200;
        const sh = Math.round(img.height * (sw / img.width));
        const c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, sw, sh);
        const data = ctx.getImageData(0, 0, sw, sh).data;
        let sum = 0;
        let sum2 = 0;
        let purplePx = 0;
        const n = sw * sh;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          sum += gray;
          sum2 += gray * gray;
          const rn = r / 255, gn = g / 255, bn = b / 255;
          const mx = Math.max(rn, gn, bn), mn = Math.min(rn, gn, bn), d = mx - mn;
          const l = (mx + mn) / 2;
          const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
          let h = 0;
          if (d > 0) {
            if (mx === rn) h = ((gn - bn) / d) % 6;
            else if (mx === gn) h = (bn - rn) / d + 2;
            else h = (rn - gn) / d + 4;
            h *= 60;
            if (h < 0) h += 360;
          }
          if (h >= 265 && h <= 315 && s >= 0.25 && l >= 0.15 && l <= 0.8) purplePx++;
        }
        const mean = sum / n;
        const stddev = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
        const dataUrl = c.toDataURL('image/png');
        return {
          sw,
          sh,
          mean: +mean.toFixed(1),
          stddev: +stddev.toFixed(1),
          purplePct: +((purplePx / n) * 100).toFixed(3),
          pngB64: dataUrl.replace(/^data:image\/png;base64,/, ''),
        };
      }, fullTitleBuf.toString('base64'));

      fs.mkdirSync(t.shotDir, { recursive: true });
      const shelfFile = path.join(t.shotDir, 'visual-11-shelf-200px.png');
      fs.writeFileSync(shelfFile, Buffer.from(shelfAudit.pngB64, 'base64'));
      t.shots.push({
        name: 'visual-11-shelf-200px',
        file: path.relative(path.resolve(t.shotDir, '..', '..', '..'), shelfFile).replace(/\\/g, '/'),
        stats: { mean: shelfAudit.mean, stddev: shelfAudit.stddev, colors: 200 },
      });

      t.equal(shelfAudit.sw, 200, 'Shelf thumbnail rendered at exact 200px width');
      t.expect(shelfAudit.stddev >= 25, `200px shelf thumbnail has crisp readability contrast (stddev=${shelfAudit.stddev})`);
      t.expect(shelfAudit.purplePct < 0.5, `200px shelf thumbnail has zero amethyst/purple hue spikes (${shelfAudit.purplePct}%)`);

      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      const painted4 = await t.game('getLayoutMetrics');
      await t.game('act', 'setForcedBoard', { faces: FORCED_5X5, veinIndices: [0, 18], gridSize: 5, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      const painted5 = await t.game('getLayoutMetrics');

      // 2. Navigate to ?art=0 and assert exact 0px painted-vs-graybox geometry parity
      const grayUrl = t.page.url().replace(/(?:\?.*)?$/, '?art=0');
      await t.page.goto(grayUrl, { waitUntil: 'load' });
      await waitBootReady(t);

      const grayTitle = await t.page.evaluate(() => {
        const hero = document.getElementById('title-hero').getBoundingClientRect();
        const cta = document.getElementById('btn-quick-dig').getBoundingClientRect();
        return {
          heroW: Math.round(hero.width),
          heroH: Math.round(hero.height),
          ctaW: Math.round(cta.width),
          ctaH: Math.round(cta.height),
        };
      });
      await t.game('act', 'freezeFx', true);
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      const gray4 = await t.game('getLayoutMetrics');
      await t.game('act', 'setForcedBoard', { faces: FORCED_5X5, veinIndices: [0, 18], gridSize: 5, mode: 'solo', ruleset: 'quartz', durationSec: 180 });
      await t.waitFrames(2);
      const gray5 = await t.game('getLayoutMetrics');

      t.equal(paintedTitle, grayTitle, 'Painted vs ?art=0 Title hero & CTA layout parity');
      t.equal(painted4.activeTrayPx, gray4.activeTrayPx, 'Painted vs ?art=0 4x4 tray outer size parity');
      t.equal(painted4.cubeSize, gray4.cubeSize, 'Painted vs ?art=0 4x4 cube size parity');
      t.equal(painted5.activeTrayPx, gray5.activeTrayPx, 'Painted vs ?art=0 5x5 tray outer size parity');
      t.equal(painted5.cubeSize, gray5.cubeSize, 'Painted vs ?art=0 5x5 cube size parity');
    },
  },
  {
    name: 'visual: broken/missing assets/*.webp fall back cleanly to procedural SVGs & monograms without deadlocking isIdle()',
    viewports: ['desktop'],
    allowConsoleErrors: true,
    async run(t) {
      const pageErrors = [];
      t.page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));

      await t.page.route('**/assets/*.webp*', (route) => route.abort('failed'));
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await waitBootReady(t);

      const bootFail = await t.page.evaluate(() => ({
        state: window.__game.getState(),
        idle: window.__game.isIdle(),
        dataArt: document.documentElement.getAttribute('data-art'),
        bgTitleHidden: document.getElementById('art-bg-title').hasAttribute('hidden'),
        heroSvgHidden: document.getElementById('title-hero-svg').hasAttribute('hidden'),
      }));
      t.equal(pageErrors.length, 0, `Zero uncaught pageerrors on WebP abort (${pageErrors.join('; ')})`);
      t.equal(bootFail.idle, true, 'isIdle() settles cleanly when boot WebPs abort');
      t.equal(bootFail.state.bootArtSettled, true, 'bootArtSettled === true on WebP abort');
      t.equal(bootFail.dataArt, 'procedural', 'falls back to data-art="procedural" when boot WebPs fail');
      t.equal(bootFail.bgTitleHidden, true, 'failed #art-bg-title stays hidden');
      t.equal(bootFail.heroSvgHidden, false, 'procedural #title-hero-svg stays visible on boot WebP failure');

      // Lazy Mode Drawer portraits & Specimen vignettes also fall back cleanly without hanging isIdle()
      await t.page.click('#btn-more-modes');
      await t.waitForStable();
      t.equal(await t.game('isIdle'), true, 'isIdle() settles when lazy rival portraits fail');
      await t.page.click('#btn-s03-close');

      await t.game('act', 'openSpecimenCase', { trayId: 'geology' });
      await t.waitForStable();
      t.equal(await t.game('isIdle'), true, 'isIdle() settles when lazy tray vignettes fail');
      await t.page.unroute('**/assets/*.webp*');
    },
  },
  {
    name: 'visual: file:// painted delivery mounts boot & lazy WebPs cleanly with zero CORS errors and CLS === 0.000 (CD-WF3-11, CD-WF6-08)',
    viewports: ['desktop'],
    fileUrl: true,
    initScript: clsInitScript,
    async run(t) {
      await waitBootReady(t);

      await t.page.click('#btn-more-modes');
      await t.waitForStable();
      const rivalCount = await t.page.evaluate(() =>
        Array.from(document.querySelectorAll('#s03-rival-list .rival-pip__img'))
          .filter((img) => !img.hasAttribute('hidden') && img.complete && img.naturalWidth === 256).length,
      );
      await t.page.click('#btn-s03-close');

      await t.game('act', 'openSpecimenCase', { trayId: 'geology' });
      await t.waitForStable();
      const audit = await t.page.evaluate(() => {
        const bgTitle = document.getElementById('art-bg-title');
        const bgTable = document.getElementById('art-bg-table');
        const vig = document.querySelector('.tray-banner__img');
        return {
          protocol: location.protocol,
          dataArt: document.documentElement.getAttribute('data-art'),
          titleOk: !bgTitle.hasAttribute('hidden') && bgTitle.complete && bgTitle.naturalWidth === 1280,
          tableOk: !bgTable.hasAttribute('hidden') && bgTable.complete && bgTable.naturalWidth === 1280,
          vigOk: Boolean(vig && !vig.hasAttribute('hidden') && vig.complete && vig.naturalWidth === 320),
          clsTotal: window.__CLS_TOTAL__,
          idle: window.__game.isIdle(),
        };
      });

      t.equal(audit.protocol, 'file:', 'verified under true file:// protocol');
      t.equal(audit.dataArt, 'painted', 'file:// boots into painted art mode');
      t.equal(audit.titleOk, true, 'file:// mounts bg-title-ouachita.webp without CORS errors');
      t.equal(audit.tableOk, true, 'file:// mounts bg-table-cedar.webp without CORS errors');
      t.equal(rivalCount, 4, 'file:// lazy-loads all 4 rival WebPs (256x256)');
      t.equal(audit.vigOk, true, 'file:// lazy-loads Specimen tray vignette WebP (320x180)');
      t.equal(audit.idle, true, 'file:// settles isIdle() === true');
      t.equal(Number(audit.clsTotal.toFixed(4)), 0, `file:// painted CLS === 0.000 (got ${audit.clsTotal})`);
    },
  },
];

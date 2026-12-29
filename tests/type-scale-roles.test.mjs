// Playwright Chromium acceptance & regression test for W5-S2-07 (qs-style-type-roles):
// Open full desktop rail and phone Settings, cycle 100%, 115%, 130% via Settings UI, and reopen
// active play (incl. Pause->Rules & 25-letter trace + 3x vein), Assay review, Word Check, and
// a collected Specimen card. Verifies:
// - Both clocks (#hud-timer-val and #hud-hourglass-time) stay tabular system text (never Arvo).
// - 100% of Arvo elements across the DOM are genuine semantic headings (H1-H4), including
//   definition headwords (#assay-def-word, #wc-result-word) matching About's headings-only credit.
// - All informational text (trace, badges, rows, captions, definitions, card notes, Rules) scales
//   strictly 100% < 115% < 130% without collision, dropped values, overflow, or loss of >=44px controls.

const QU_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const LONG_5X5 = [
  'C', 'O', 'U', 'N', 'T',
  'E', 'R', 'R', 'E', 'V',
  'O', 'L', 'U', 'T', 'I',
  'O', 'N', 'A', 'R', 'Y',
  'Q', 'U', 'A', 'R', 'T',
];

const LONG_PATH_25 = [
  0, 1, 2, 3, 4,
  9, 8, 7, 6, 5,
  10, 11, 12, 13, 14,
  19, 18, 17, 16, 15,
  20, 21, 22, 23, 24,
];

async function waitReady(t) {
  await t.page.waitForFunction(
    () => Boolean(window.__game && window.__game.getState().dictReady && window.__game.getState().headingFontSettled),
    null,
    { timeout: 10000 },
  );
  await t.page.evaluate(() => window.__game.act('freezeFx', true));
  await t.waitFrames(2);
}

async function readElStyle(page, sel) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName,
      id: el.id || '',
      cls: typeof el.className === 'string' ? el.className : '',
      fs: +parseFloat(cs.fontSize).toFixed(3),
      ff: cs.fontFamily,
      fvn: cs.fontVariantNumeric,
      w: +r.width.toFixed(1),
      h: +r.height.toFixed(1),
      sw: el.scrollWidth,
      cw: el.clientWidth,
      text: (el.textContent || '').trim(),
    };
  }, sel);
}

async function auditControlsAndArvo(page, scopeSel) {
  return page.evaluate((scope) => {
    const root = scope ? document.querySelector(scope) : document;
    const badBtns = [];
    const visibleButtons = root ? root.querySelectorAll('button, [role="tab"], [role="radio"], [role="switch"]') : [];
    for (const b of visibleButtons) {
      if (b.hidden || b.closest('[hidden]')) continue;
      const cs = getComputedStyle(b);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = b.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.width < 43.5 || r.height < 43.5) {
        badBtns.push({ id: b.id || b.className, w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
      }
    }
    const nonHeadingArvo = [];
    const arvoHeadings = [];
    for (const el of document.querySelectorAll('*')) {
      const ff = getComputedStyle(el).fontFamily || '';
      if (/Arvo/i.test(ff)) {
        const tag = el.tagName;
        if (/^H[1-6]$/.test(tag)) {
          arvoHeadings.push(`${tag}#${el.id || el.className}`);
        } else {
          nonHeadingArvo.push(`${tag}#${el.id || el.className}`);
        }
      }
    }
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      badBtns,
      nonHeadingArvo,
      arvoHeadingCount: arvoHeadings.length,
    };
  }, scopeSel);
}

async function setScaleViaSettings(t, scaleVal, takeShot = false) {
  await t.game('act', 'openSettings', { tab: 'settings' });
  await t.waitFrames(2);
  const radioSel = `#set-scale-group [data-scale-val="${scaleVal}"]`;
  await t.page.click(radioSel);
  await t.waitFrames(2);
  const settingsAudit = await auditControlsAndArvo(t.page, '#sheet-settings');
  const setupLabel = await readElStyle(t.page, '#rpanel-settings .setup-label');
  const setupHint = await readElStyle(t.page, '#set-orient-hint');
  if (takeShot) await t.shot('w4-b10-mobile-settings-130', { wait: false });
  await t.page.click('#rtab-howto');
  await t.waitFrames(1);
  const howtoH3 = await readElStyle(t.page, '.howto-card h3');
  const howtoP = await readElStyle(t.page, '.howto-card p');
  await t.game('act', 'closeSheet');
  await t.waitFrames(2);
  return { settingsAudit, setupLabel, setupHint, howtoH3, howtoP };
}

export const tests = [
  {
    name: 'W5-S2-07 qs-style-type-roles: desktop & mobile 100%/115%/130% scaling, tabular system clocks, heading-only Arvo & zero collisions',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t);
      const isDesktop = t.viewport === 'desktop';

      // Verify About headings-only attribution once
      await t.game('act', 'openAbout');
      await t.waitFrames(2);
      const aboutCredit = await t.page.evaluate(() => {
        const dds = [...document.querySelectorAll('.provenance-list dd')].map((d) => d.textContent.trim());
        return dds.some((txt) => /Arvo Bold 700.*bundled offline for headings only/i.test(txt));
      });
      t.equal(aboutCredit, true, `[${t.viewport}] About provenance states Arvo Bold 700 is bundled for headings only`);
      const aboutAudit100 = await auditControlsAndArvo(t.page, '#sheet-about');
      t.equal(aboutAudit100.nonHeadingArvo.length, 0, `[${t.viewport}] zero non-heading Arvo elements (${JSON.stringify(aboutAudit100.nonHeadingArvo)})`);
      await t.game('act', 'closeSheet');
      await t.waitFrames(1);

      const snapshots = {};

      for (const scale of [1, 1.15, 1.3]) {
        const tag = `${t.viewport}@${Math.round(scale * 100)}%`;

        // 1. Cycle scale through real Settings UI
        const setRes = await setScaleViaSettings(t, scale, scale === 1.3 && !isDesktop);
        t.equal(setRes.settingsAudit.overflowX, false, `[${tag}] Settings zero horizontal overflow`);
        t.equal(setRes.settingsAudit.badBtns.length, 0, `[${tag}] Settings all controls >= 44px (${JSON.stringify(setRes.settingsAudit.badBtns)})`);
        t.equal(setRes.settingsAudit.nonHeadingArvo.length, 0, `[${tag}] zero non-heading Arvo elements`);

        // 2. Active Play: claim QUARTZ (+19, unlocks Geology specimen AR-GQ-01) and PINE (+9)
        await t.game('act', 'setForcedBoard', {
          faces: QU_FACES,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 4,
          durationSec: 180,
          seed: 42,
        });
        await t.waitFrames(2);
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ +19
        await t.game('step', 120);
        await t.waitFrames(2);

        // Check specimen flash badge geometry (QUARTZ +19, ◇ 2x, ✦ +5 Specimen!)
        const specFlash = await t.page.evaluate(() => {
          const pill = document.getElementById('trace-pill');
          const txt = document.getElementById('trace-text');
          const vein = document.getElementById('trace-vein-badge');
          const res = document.getElementById('trace-result-badge');
          const gb = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
          const pR = pill.getBoundingClientRect();
          const tG = gb(txt);
          const vR = vein.getBoundingClientRect();
          const vG = gb(vein);
          const rR = res.getBoundingClientRect();
          const rG = gb(res);
          return {
            phase: pill.getAttribute('data-phase'),
            t2v: +(tG.right - vR.left).toFixed(2),
            v2r: +(vR.right - rR.left).toFixed(2),
            v2rG: +(vG.right - rG.left).toFixed(2),
            rOverPill: +(rR.right - pR.right).toFixed(2),
            rGOverPill: +(rG.right - pR.right).toFixed(2),
          };
        });
        t.equal(specFlash.phase, 'specimen', `[${tag}] QUARTZ specimen flash active`);
        t.expect(specFlash.t2v <= 0.5, `[${tag}] 0px trace-text <-> vein-badge overlap (${specFlash.t2v})`);
        t.expect(specFlash.v2r <= 0.5 && specFlash.v2rG <= 0.5, `[${tag}] 0px vein-badge <-> specimen-badge overlap (${specFlash.v2r} / ${specFlash.v2rG})`);
        t.expect(specFlash.rOverPill <= 0.5 && specFlash.rGOverPill <= 0.5, `[${tag}] 0px specimen-badge pill overflow (${specFlash.rOverPill} / ${specFlash.rGOverPill})`);

        await t.game('step', 900);
        await t.game('act', 'tracePath', { path: [8, 9, 10, 11], submit: true }); // PINE +9
        await t.game('step', 900);
        await t.waitFrames(2);

        const activeAudit = await auditControlsAndArvo(t.page, '#screen-workbench');
        t.equal(activeAudit.overflowX, false, `[${tag}] Active Play zero horizontal overflow`);
        t.equal(activeAudit.badBtns.length, 0, `[${tag}] Active Play controls >= 44px (${JSON.stringify(activeAudit.badBtns)})`);
        t.equal(activeAudit.nonHeadingArvo.length, 0, `[${tag}] Active Play zero non-heading Arvo`);

        const timerVal = await readElStyle(t.page, '#hud-timer-val');
        const hourglassTime = await readElStyle(t.page, '#hud-hourglass-time');
        const hourglassLbl = await readElStyle(t.page, '#hud-hourglass-label');
        const hourglassPct = await readElStyle(t.page, '#hud-hourglass-pct');
        const wordsBadge = await readElStyle(t.page, '#hud-words-badge');
        const specPip = await readElStyle(t.page, '#hud-specimen-pip');
        const rankDelta = await readElStyle(t.page, '#hud-rank-delta');
        const ledgerHead = await readElStyle(t.page, '.desktop-ledger__head');
        const ledgerRow = await readElStyle(t.page, '.ledger-row');

        // Both clocks MUST be tabular system text (never Arvo!)
        t.equal(/Arvo/i.test(timerVal.ff), false, `[${tag}] primary clock uses system font (${timerVal.ff})`);
        t.equal(timerVal.fvn, 'tabular-nums', `[${tag}] primary clock uses tabular-nums`);
        t.equal(/Arvo/i.test(hourglassTime.ff), false, `[${tag}] second desktop clock uses system font, NOT Arvo (${hourglassTime.ff})`);
        t.equal(hourglassTime.fvn, 'tabular-nums', `[${tag}] second desktop clock uses tabular-nums`);
        t.equal(ledgerRow.fvn, 'tabular-nums', `[${tag}] ledger row uses tabular-nums`);
        if (isDesktop && (scale === 1 || scale === 1.3)) {
          await t.shot(`w4-b10-desktop-active-${Math.round(scale * 100)}`, { wait: false });
        }

        // Verify 25-letter tracing reflow exposes live ending + 3x vein multiplier without overlap
        await t.game('act', 'setForcedBoard', {
          faces: LONG_5X5,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 5,
          durationSec: 180,
          seed: 77,
        });
        await t.game('act', 'tracePath', { path: LONG_PATH_25, submit: false });
        await t.waitFrames(2);
        const traceText = await readElStyle(t.page, '#trace-text');
        const traceVein = await readElStyle(t.page, '#trace-vein-badge');
        const trace25Check = await t.page.evaluate(() => {
          const txt = document.getElementById('trace-text');
          const vein = document.getElementById('trace-vein-badge');
          const tr = txt.getBoundingClientRect();
          const vr = vein.getBoundingClientRect();
          return {
            len: txt.textContent.trim().length,
            endsWith: txt.textContent.trim().slice(-5),
            sw: txt.scrollWidth,
            cw: txt.clientWidth,
            scrollLeft: txt.scrollLeft,
            veinText: vein.textContent.trim(),
            veinHidden: vein.hidden,
            overlapVein: !vein.hidden && tr.right > vr.left + 0.5,
          };
        });
        t.equal(trace25Check.len, 25, `[${tag}] 25-letter trace active`);
        t.equal(trace25Check.veinHidden, false, `[${tag}] 3x vein badge visible during 25-letter trace`);
        t.expect(trace25Check.veinText.includes('3x'), `[${tag}] 3x bridge badge copy ("${trace25Check.veinText}")`);
        t.equal(trace25Check.overlapVein, false, `[${tag}] 25-letter trace never overlaps 3x badge`);
        t.expect(trace25Check.sw <= trace25Check.cw + 1 || trace25Check.scrollLeft > 0, `[${tag}] 25-letter trace scrolls to expose ending`);
        t.equal(/Arial/i.test(traceText.ff), false, `[${tag}] trace text inherits --f-ui, not raw Arial (${traceText.ff})`);
        t.equal(/Arial/i.test(traceVein.ff), false, `[${tag}] trace badge inherits --f-ui, not raw Arial (${traceVein.ff})`);

        if (isDesktop && scale === 1.3) {
          await t.shot('w4-b10-desktop-trace25-130', { wait: false });
        } else if (!isDesktop && scale === 1.3) {
          await t.shot('w4-b10-mobile-active-130', { wait: false });
        }

        // Check Pause -> Rules list readability at this scale
        await t.game('act', 'pause');
        await t.waitFrames(1);
        await t.page.click('#ptab-rules');
        await t.waitFrames(1);
        const rulesLi = await readElStyle(t.page, '.rules-list li');
        const pauseAudit = await auditControlsAndArvo(t.page, '#pause-rail');
        t.equal(pauseAudit.overflowX, false, `[${tag}] Pause->Rules zero horizontal overflow`);
        t.equal(pauseAudit.badBtns.length, 0, `[${tag}] Pause->Rules controls >= 44px`);
        await t.game('act', 'resume');
        await t.waitFrames(1);

        // 3. Reopen Assay Review (Summary + Forensics) with QUARTZ claimed
        await t.game('act', 'setForcedBoard', {
          faces: QU_FACES,
          veinIndices: [1, 10],
          mode: 'solo',
          ruleset: 'quartz',
          gridSize: 4,
          durationSec: 180,
          seed: 42,
        });
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        await t.game('step', 900);
        await t.game('act', 'triggerAutoCommit', { immediateAssay: true });
        await t.waitFrames(2);
        await t.game('act', 'toggleAssayView', 'S10_ASSAY_BEAT1_2_SUMMARY');
        await t.waitFrames(2);
        const bigScore = await readElStyle(t.page, '#assay-total-score');
        const rankCrest = await readElStyle(t.page, '#assay-rank-crest');
        t.equal(/Arvo/i.test(bigScore.ff), false, `[${tag}] Assay big score uses system font`);
        t.equal(bigScore.fvn, 'tabular-nums', `[${tag}] Assay big score uses tabular-nums`);

        await t.game('act', 'toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
        await t.game('act', 'selectAssayTab', 'finds');
        await t.waitFrames(2);
        const assayAudit = await auditControlsAndArvo(t.page, '#screen-workbench');
        t.equal(assayAudit.overflowX, false, `[${tag}] Assay Forensics zero horizontal overflow`);
        t.equal(assayAudit.badBtns.length, 0, `[${tag}] Assay Forensics controls >= 44px (${JSON.stringify(assayAudit.badBtns)})`);
        t.equal(assayAudit.nonHeadingArvo.length, 0, `[${tag}] Assay Forensics zero non-heading Arvo`);

        const assayWordRow = await readElStyle(t.page, '.assay-word-row');
        const assayRowMeta = await readElStyle(t.page, '.assay-word-row__meta');
        const assayDefWord = await readElStyle(t.page, '#assay-def-word');
        const assayDefBody = await readElStyle(t.page, '#assay-def-body');
        const assayDefBadge = await readElStyle(t.page, '#assay-def-badge');
        const nextDig = await readElStyle(t.page, '#assay-next-dig');
        t.equal(assayDefWord.tag, 'H3', `[${tag}] #assay-def-word is semantic H3 heading role`);
        t.expect(/Arvo/i.test(assayDefWord.ff), `[${tag}] #assay-def-word H3 uses heading font`);
        if (isDesktop && scale === 1.3) await t.shot('w4-b10-desktop-assay-130', { wait: false });
        if (!isDesktop && scale === 1.3) await t.shot('w4-b10-mobile-assay-130', { wait: false });

        // 4. Open Word Check & inspect QUARTZ
        await t.game('act', 'openWordCheck', { word: 'QUARTZ' });
        await t.waitFrames(2);
        const wcAudit = await auditControlsAndArvo(t.page, '#sheet-wordcheck');
        t.equal(wcAudit.overflowX, false, `[${tag}] Word Check zero horizontal overflow`);
        t.equal(wcAudit.badBtns.length, 0, `[${tag}] Word Check controls >= 44px`);
        t.equal(wcAudit.nonHeadingArvo.length, 0, `[${tag}] Word Check zero non-heading Arvo`);
        const wcWord = await readElStyle(t.page, '#wc-result-word');
        const wcBadge = await readElStyle(t.page, '#wc-result-badge');
        const wcDetail = await readElStyle(t.page, '#wc-result-detail');
        const wcSense = await readElStyle(t.page, '.wc-sense');
        const wcPos = await readElStyle(t.page, '.wc-sense__pos');
        t.equal(wcWord.tag, 'H3', `[${tag}] #wc-result-word is semantic H3 heading role`);
        t.expect(/Arvo/i.test(wcWord.ff), `[${tag}] #wc-result-word H3 uses heading font`);
        if (isDesktop && scale === 1.3) await t.shot('w4-b10-desktop-wordcheck-130', { wait: false });
        await t.game('act', 'closeSheet');
        await t.waitFrames(1);

        // 5. Open Specimen Case with collected Geology card AR-GQ-01 expanded
        await t.game('act', 'openSpecimenCase', { tray: 'geology', expandId: 'AR-GQ-01' });
        await t.waitFrames(2);
        await t.page.evaluate(() => {
          const btn = document.querySelector('#specimen-case-body .specimen-card__toggle');
          if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
        });
        await t.waitFrames(2);
        const specAudit = await auditControlsAndArvo(t.page, '#sheet-specimens');
        t.equal(specAudit.overflowX, false, `[${tag}] Specimen Case zero horizontal overflow`);
        t.equal(specAudit.badBtns.length, 0, `[${tag}] Specimen Case controls >= 44px`);
        t.equal(specAudit.nonHeadingArvo.length, 0, `[${tag}] Specimen Case zero non-heading Arvo`);
        const telemetry = await readElStyle(t.page, '#s04-telemetry');
        const traySub = await readElStyle(t.page, '.tray-banner__sub');
        const cardTitle = await readElStyle(t.page, '.specimen-card__title');
        const cardRoots = await readElStyle(t.page, '.specimen-card__roots');
        const cardSeal = await readElStyle(t.page, '.specimen-seal');
        const cardNote = await readElStyle(t.page, '.specimen-card__note');
        const cardSource = await readElStyle(t.page, '.specimen-card__source');
        t.equal(cardTitle.tag, 'H4', `[${tag}] Specimen card title is semantic H4`);
        t.equal(/Arial/i.test(cardRoots.ff), false, `[${tag}] Specimen roots inherit --f-ui, not raw Arial`);
        t.equal(/Arial/i.test(cardSeal.ff), false, `[${tag}] Specimen seal inherits --f-ui, not raw Arial`);
        if (scale === 1.3) await t.shot(`w4-b10-${t.viewport}-specimen-130`, { wait: false });
        await t.game('act', 'closeSheet');
        await t.waitFrames(1);

        // Open About at this scale to verify aboutNote + provDt scale too
        await t.game('act', 'openAbout');
        await t.waitFrames(1);
        const aboutNote = await readElStyle(t.page, '.about-note');
        const provDt = await readElStyle(t.page, '.provenance-list dt');
        await t.game('act', 'closeSheet');
        await t.waitFrames(1);

        snapshots[scale] = {
          setupLabel: setRes.setupLabel.fs,
          setupHint: setRes.setupHint.fs,
          howtoH3: setRes.howtoH3.fs,
          howtoP: setRes.howtoP.fs,
          aboutNote: aboutNote.fs,
          provDt: provDt.fs,
          timerVal: timerVal.fs,
          hourglassTime: hourglassTime.fs,
          hourglassLbl: hourglassLbl.fs,
          hourglassPct: hourglassPct.fs,
          wordsBadge: wordsBadge.fs,
          specPip: specPip.fs,
          rankDelta: rankDelta.fs,
          traceText: traceText.fs,
          traceVein: traceVein.fs,
          ledgerHead: ledgerHead.fs,
          ledgerRow: ledgerRow.fs,
          rulesLi: rulesLi.fs,
          bigScore: bigScore.fs,
          rankCrest: rankCrest.fs,
          assayWordRow: assayWordRow.fs,
          assayRowMeta: assayRowMeta.fs,
          assayDefWord: assayDefWord.fs,
          assayDefBody: assayDefBody.fs,
          assayDefBadge: assayDefBadge.fs,
          nextDig: nextDig.fs,
          wcWord: wcWord.fs,
          wcBadge: wcBadge.fs,
          wcDetail: wcDetail.fs,
          wcSense: wcSense.fs,
          wcPos: wcPos.fs,
          telemetry: telemetry.fs,
          traySub: traySub.fs,
          cardTitle: cardTitle.fs,
          cardRoots: cardRoots.fs,
          cardSeal: cardSeal.fs,
          cardNote: cardNote.fs,
          cardSource: cardSource.fs,
        };
      }

      // Assert EVERY tracked informational & heading selector scales strictly 100% < 115% < 130%!
      const keys = Object.keys(snapshots[1]);
      for (const k of keys) {
        const s100 = snapshots[1][k];
        const s115 = snapshots[1.15][k];
        const s130 = snapshots[1.3][k];
        t.expect(
          s100 > 0 && s115 > s100 + 0.5 && s130 > s115 + 0.5,
          `[${t.viewport}] ${k} scales across 100%/115%/130% (${s100}px -> ${s115}px -> ${s130}px)`,
        );
      }

      // Guarded 320x568 Android @ 130% active HUD collision check (score/words/specimen + 44px controls)
      if (!isDesktop) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.page.evaluate((faces) => {
          document.documentElement.classList.add('android');
          window.__game.act('setUiScale', 1.3);
          window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
          document.getElementById('hud-score-val').textContent = '1234';
          document.getElementById('hud-words-badge').textContent = '24 words';
          document.getElementById('hud-specimen-count').textContent = '12';
          document.getElementById('hud-rank-delta').textContent = '+42 to Seam';
          window.dispatchEvent(new Event('resize'));
        }, QU_FACES);
        await t.waitFrames(2);
        const hud320_130 = await t.page.evaluate(() => {
          const rect = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
          const hit = (a, b) => a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;
          const sb = document.querySelector('.hud-score-box').getBoundingClientRect();
          const sc = rect('hud-score-val');
          const wd = rect('hud-words-badge');
          const sp = rect('hud-specimen-pip');
          return {
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            rowHit: hit(sc, wd) || hit(wd, sp) || hit(sc, sp),
            specOver: sp.r > sb.right + 1.5,
          };
        });
        t.equal(hud320_130.overflowX, false, '[320x568 Android@130%] zero horizontal overflow');
        t.equal(hud320_130.rowHit, false, '[320x568 Android@130%] zero HUD score/words/specimen collision');
        t.equal(hud320_130.specOver, false, '[320x568 Android@130%] specimen pip stays inside score box');
        await t.shot('w4-b10-mobile-320-android-130', { wait: false });
        await t.page.evaluate(() => {
          document.documentElement.classList.remove('android');
          window.__game.act('setUiScale', 1);
        });
      } else {
        await t.game('act', 'setUiScale', 1);
      }

      t.log(`Verified ${keys.length} roles scale 100%<115%<130% on ${t.viewport}: clock=${snapshots[1].hourglassTime}->${snapshots[1.15].hourglassTime}->${snapshots[1.3].hourglassTime}px, trace=${snapshots[1].traceText}->${snapshots[1.15].traceText}->${snapshots[1.3].traceText}px, ledger=${snapshots[1].ledgerRow}->${snapshots[1.15].ledgerRow}->${snapshots[1.3].ledgerRow}px`);
    },
  },
];

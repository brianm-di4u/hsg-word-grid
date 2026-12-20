// W1-B12 (W5-S2-05 + W6-S4-12) Playwright Visual & Accessibility Selection Shape Guard Suite.
// Covers qs-style-current-mark & quartz-visual-selection-shape across desktop & mobile:
// - Standard color, grayscale, High-Contrast Chrome, and Windows forced-colors: active
// - S03 Rival picker + duration, S05 Visual Quality, and S11 Assay review (claimed, buried, missed, contested)
// - Including <600px tall viewport (where #assay-def-card collapses to compact #btn-assay-wordcheck-mini)
// - 100%, 115%, 130% UI text scales, >= 44px controls, Ruling 19 multi-badge 0px overlap,
//   keyboard + touch selection, focus moving away and back, and Lookup round-trip focus restoration.

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game && window.__game.getState().dictReady), null, { timeout: 10000 });
  await t.game('act', 'freezeFx', true);
  await t.game('act', 'setMotion', 'reduced');
}

async function stepMs(t, totalMs, chunkMs = 200) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

async function setupRivalAssayWithContested(t) {
  // Start a Rival match vs Nora Holloway with a deterministic 4x4 board containing:
  // - QUARTZ (earned Specimen, claimed)
  // - PINE (buried Specimen, missed)
  // - Plus at least 1 contested word guaranteed by claiming one of Holloway's pre-committed words!
  await t.game('act', 'setForcedBoard', {
    faces: FORCED_4X4,
    veinIndices: [1, 10],
    gridSize: 4,
    mode: 'rival',
    rivalId: 'holloway',
    ruleset: 'quartz',
    durationSec: 180,
    seed: 42,
  });
  await t.waitFrames(1);

  // Claim QUARTZ (earned Specimen) via [0,1,2,3,6], plus high-value Holloway words (PLAINER, PLANES, SANER, SEAR, PLAN, EAR)
  // so contested rows appear right at the top of both Finds and All tabs alongside claimed QUARTZ and buried PINE.
  await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
  const candidates = [
    [8, 13, 14, 9, 10, 5, 2], // PLAINER
    [8, 13, 14, 10, 5, 4],    // PLANES
    [8, 13, 14, 10, 5],       // PLANE
    [15, 14, 10, 5, 2],       // SANER
    [4, 5, 1, 2],             // SEAR
    [8, 13, 14, 10],          // PLAN
    [1, 2, 5, 4],             // ARES
    [4, 8, 9, 10],            // SPIN
    [13, 14, 9, 10],          // LAIN
    [10, 14, 9, 13],          // NAIL
    [5, 1, 2],                // EAR
    [8, 9, 5, 4],             // PIES
    [13, 9, 8, 4],            // LIPS
    [2, 1, 6, 5],             // RAZE
  ];
  for (const path of candidates) {
    await t.game('act', 'tracePath', { path, submit: true });
  }

  await t.game('act', 'finishRound', { immediateAssay: true });
  await stepMs(t, 1200);
  await t.waitFrames(2);
  if ((await t.state()).screen === 'S10_ASSAY_BEAT1_2_SUMMARY') {
    await t.page.click('#btn-s10-inspect');
    await t.waitFrames(2);
  }
}

export const tests = [
  {
    name: 'W5-S2-05 qs-style-current-mark: S03/S05/S11 shape markers survive focus departure across color, high-contrast, forced-colors & <600px tall',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitReady(t);
      const p = t.page;
      const isMobile = t.viewport === 'mobile';
      // Exercise <600px tall viewport so short review hides #assay-def-card and exposes compact #btn-assay-wordcheck-mini
      if (isMobile) await p.setViewportSize({ width: 360, height: 560 });
      else await p.setViewportSize({ width: 1024, height: 560 });
      await t.waitFrames(2);

      // 1. S03 Mode Drawer: select Rival portrait & Duration, move focus away & back
      await p.click('#btn-more-modes');
      await p.waitForFunction(() => !document.getElementById('sheet-modes').hidden);
      await p.click('#rival-opt-holloway');
      await p.click('#opt-dur-300');
      // Move keyboard focus away via Tab onto launch button
      await p.focus('#btn-s03-launch');
      await p.keyboard.press('Shift+Tab');
      await p.keyboard.press('Tab');
      await t.waitFrames(1);

      const s03Audit = await p.evaluate(() => {
        const parseRgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = ([r, g, b]) => {
          const f = (c) => { const n = c / 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const cr = (c1, c2) => { const a = lum(parseRgb(c1)), b = lum(parseRgb(c2)); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2); };
        const rival = document.getElementById('rival-opt-holloway');
        const otherRival = document.getElementById('rival-opt-boone');
        const dur = document.getElementById('opt-dur-300');
        const otherDur = document.getElementById('opt-dur-180');
        const launch = document.getElementById('btn-s03-launch');
        const rCs = getComputedStyle(rival);
        const orCs = getComputedStyle(otherRival);
        const rMark = rival.querySelector('.choice-mark');
        const rMarkAfter = rMark ? getComputedStyle(rMark, '::after') : null;
        const orMark = otherRival.querySelector('.choice-mark');
        const orMarkAfter = orMark ? getComputedStyle(orMark, '::after') : null;
        const dCs = getComputedStyle(dur);
        const dBefore = getComputedStyle(dur, '::before');
        const odBefore = getComputedStyle(otherDur, '::before');
        const lCs = getComputedStyle(launch);
        const bg = getComputedStyle(document.getElementById('sheet-modes')).backgroundColor;
        return {
          activeId: document.activeElement?.id || '',
          launchRing: launch.matches(':focus-visible') && lCs.outlineStyle === 'solid' && parseFloat(lCs.outlineWidth) >= 2,
          rivalChecked: rival.getAttribute('aria-checked'),
          rivalBorderL: parseFloat(rCs.borderLeftWidth) || 0,
          otherRivalBorderL: parseFloat(orCs.borderLeftWidth) || 0,
          rivalHasMark: Boolean(rMark && rMarkAfter && rMarkAfter.content !== 'none' && parseFloat(rMarkAfter.width) > 0),
          otherRivalHasCheck: Boolean(orMarkAfter && orMarkAfter.content !== 'none' && parseFloat(orMarkAfter.width) > 0),
          rivalTextCr: cr(rCs.color, rCs.backgroundColor),
          rivalEdgeCr: cr(rCs.borderLeftColor, bg),
          durChecked: dur.getAttribute('aria-checked'),
          durBorderL: parseFloat(dCs.borderLeftWidth) || 0,
          durHasCheck: dBefore.content !== 'none' && parseFloat(dBefore.width) > 0,
          otherDurHasCheck: odBefore.content !== 'none' && parseFloat(odBefore.width) > 0,
          durTextCr: cr(dCs.color, dCs.backgroundColor),
          durEdgeCr: cr(dCs.borderLeftColor, bg),
          rivalMinDim: Math.min(rival.getBoundingClientRect().width, rival.getBoundingClientRect().height),
          durMinDim: Math.min(dur.getBoundingClientRect().width, dur.getBoundingClientRect().height),
        };
      });

      t.equal(s03Audit.activeId, 'btn-s03-launch', 'Focus moved away from selected Rival & Duration');
      t.equal(s03Audit.launchRing, true, 'Separate visible focus ring on #btn-s03-launch');
      t.expect(s03Audit.rivalBorderL >= 5 && s03Audit.rivalBorderL > s03Audit.otherRivalBorderL, `Checked Rival retains leading cut-in border (${s03Audit.rivalBorderL}px vs ${s03Audit.otherRivalBorderL}px)`);
      t.equal(s03Audit.rivalHasMark, true, 'Checked Rival retains visible .choice-mark check shape after focus leaves');
      t.equal(s03Audit.otherRivalHasCheck, false, 'Unchecked Rival has no check shape');
      t.expect(s03Audit.rivalTextCr >= 4.5 && s03Audit.rivalEdgeCr >= 3.0, `Rival checked contrast >= 4.5 text / >= 3.0 edge (${s03Audit.rivalTextCr}, ${s03Audit.rivalEdgeCr})`);
      t.expect(s03Audit.durBorderL >= 5 && s03Audit.durHasCheck && !s03Audit.otherDurHasCheck, `Checked Duration retains cut-in border (${s03Audit.durBorderL}px) & check shape`);
      t.expect(s03Audit.durTextCr >= 4.5 && s03Audit.durEdgeCr >= 3.0, `Duration checked contrast >= 4.5 text / >= 3.0 edge (${s03Audit.durTextCr}, ${s03Audit.durEdgeCr})`);
      t.expect(s03Audit.rivalMinDim >= 44 && s03Audit.durMinDim >= 44, `S03 controls >= 44px (${s03Audit.rivalMinDim}, ${s03Audit.durMinDim})`);
      await t.shot('b12-s03-selected-vs-focused', { wait: false });
      await p.click('#btn-s03-close');

      // 2. S05 Settings: select Visual Quality, move focus away & back
      await p.click('#btn-nav-settings');
      await p.waitForFunction(() => !document.getElementById('sheet-settings').hidden);
      await p.click('#set-quality-25d');
      await p.focus('#btn-s05-close');
      await p.keyboard.press('Tab');
      await p.keyboard.press('Shift+Tab');
      await t.waitFrames(1);

      const s05Audit = await p.evaluate(() => {
        const q = document.getElementById('set-quality-25d');
        const qOther = document.getElementById('set-quality-auto');
        const qCs = getComputedStyle(q);
        const qBefore = getComputedStyle(q, '::before');
        const qoBefore = getComputedStyle(qOther, '::before');
        const closeBtn = document.getElementById('btn-s05-close');
        return {
          activeId: document.activeElement?.id || '',
          closeRing: closeBtn.matches(':focus-visible') && getComputedStyle(closeBtn).outlineStyle === 'solid',
          qChecked: q.getAttribute('aria-checked'),
          qBorderL: parseFloat(qCs.borderLeftWidth) || 0,
          qHasCheck: qBefore.content !== 'none' && parseFloat(qBefore.width) > 0,
          qOtherHasCheck: qoBefore.content !== 'none' && parseFloat(qoBefore.width) > 0,
          qRect: q.getBoundingClientRect().toJSON(),
        };
      });
      t.equal(s05Audit.qChecked, 'true', 'S05 2.5D quality radio checked');
      t.equal(s05Audit.closeRing, true, 'Separate focus ring on #btn-s05-close');
      t.expect(s05Audit.qBorderL >= 5 && s05Audit.qHasCheck && !s05Audit.qOtherHasCheck, `Checked Quality radio retains cut-in border (${s05Audit.qBorderL}px) & check mark after focus leaves`);
      t.expect(s05Audit.qRect.width >= 44 && s05Audit.qRect.height >= 44, `S05 Quality radio >= 44px (${s05Audit.qRect.width.toFixed(1)}x${s05Audit.qRect.height.toFixed(1)})`);
      await p.click('#btn-s05-close');

      // 3. S11 Assay Review (<600px tall -> compact mini Lookup button visible, def card hidden)
      await setupRivalAssayWithContested(t);
      await p.click('#ftab-all');
      await t.waitFrames(1);

      const contestedWord = await p.evaluate(() => {
        const el = document.querySelector('.assay-word-row--contested');
        return el ? el.getAttribute('data-word') : null;
      });
      t.expect(Boolean(contestedWord), `Rival match produced a contested word row (${contestedWord})`);

      // Select contested row, then move focus away to #btn-assay-replay
      await p.click(`.assay-word-row[data-word="${contestedWord}"]`);
      await t.waitFrames(1);
      await p.focus('#btn-assay-replay');
      await p.keyboard.press('Shift+Tab');
      await p.keyboard.press('Tab');
      await t.waitFrames(1);

      const checkS11State = async (modeLabel) => p.evaluate(({ cw, label }) => {
        const parseRgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = ([r, g, b]) => {
          const f = (c) => { const n = c / 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const cr = (c1, c2) => { const a = lum(parseRgb(c1)), b = lum(parseRgb(c2)); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2); };
        const row = document.querySelector(`.assay-word-row[data-word="${cw}"]`);
        const other = document.querySelector(`.assay-word-row:not([data-word="${cw}"])`);
        const quartz = document.querySelector('.assay-word-row[data-word="QUARTZ"]');
        const pine = document.querySelector('.assay-word-row[data-word="PINE"]');
        const activeTab = document.querySelector('#assay-tabs [aria-selected="true"]');
        const replay = document.getElementById('btn-assay-replay');
        const miniBtn = document.getElementById('btn-assay-wordcheck-mini');
        const rCs = getComputedStyle(row);
        const rWordCs = getComputedStyle(row.querySelector('.assay-word-row__word'));
        const rMark = row.querySelector('.choice-mark');
        const rMarkCs = rMark ? getComputedStyle(rMark) : null;
        const rMarkAfter = rMark ? getComputedStyle(rMark, '::after') : null;
        const oMark = other ? other.querySelector('.choice-mark') : null;
        const listBg = getComputedStyle(document.getElementById('assay-word-list')).backgroundColor;
        const tabCs = getComputedStyle(activeTab);
        const repCs = getComputedStyle(replay);
        return {
          label,
          currentCount: document.querySelectorAll('#assay-word-list [aria-current="true"]').length,
          rowCurrent: row.getAttribute('aria-current'),
          rowBorderL: parseFloat(rCs.borderLeftWidth) || 0,
          rowBorderLStyle: rCs.borderLeftStyle,
          rowBorderTopStyle: rCs.borderTopStyle,
          rowOutlineStyle: rCs.outlineStyle,
          tabOutlineStyle: tabCs.outlineStyle,
          tabBorderBottom: parseFloat(tabCs.borderBottomWidth) || 0,
          tabBoxShadow: tabCs.boxShadow,
          replayFocusVisible: replay.matches(':focus-visible') && repCs.outlineStyle === 'solid' && parseFloat(repCs.outlineWidth) >= 2,
          markVisible: Boolean(rMarkCs && rMarkCs.visibility === 'visible' && rMarkAfter && rMarkAfter.content !== 'none' && parseFloat(rMarkAfter.width) > 0),
          otherMarkHidden: !oMark || getComputedStyle(oMark).visibility === 'hidden',
          hasStrike: rWordCs.textDecorationLine.includes('line-through'),
          hasZero: row.textContent.includes('✕ 0'),
          quartzHasStar: Boolean(quartz && quartz.textContent.includes('✦')),
          pineHasStar: Boolean(pine && pine.textContent.includes('✦')),
          pineDashed: Boolean(pine && getComputedStyle(pine).borderTopStyle === 'dashed'),
          miniLabel: miniBtn?.getAttribute('aria-label') || '',
          miniVisible: getComputedStyle(miniBtn).display !== 'none',
          textCr: cr(rCs.color, rCs.backgroundColor),
          edgeCr: cr(rCs.borderLeftColor, listBg),
          rowMinH: row.getBoundingClientRect().height,
        };
      }, { cw: contestedWord, label: modeLabel });

      // 3a. Standard Color (<600px tall)
      const s11Std = await checkS11State('standard');
      t.equal(s11Std.currentCount, 1, '[standard] Exactly one aria-current row');
      t.expect(s11Std.rowBorderL >= 5 && s11Std.rowBorderLStyle === 'solid', `[standard] Current contested row has solid cut-in border (${s11Std.rowBorderL}px ${s11Std.rowBorderLStyle})`);
      t.equal(s11Std.rowBorderTopStyle, 'dashed', '[standard] Contested row preserves dashed edge');
      t.equal(s11Std.markVisible && s11Std.otherMarkHidden, true, '[standard] Current row shows .choice-mark check while unselected row hides it');
      t.equal(s11Std.replayFocusVisible, true, '[standard] Separate visible focus ring on #btn-assay-replay');
      t.equal(s11Std.hasStrike && s11Std.hasZero, true, '[standard] Contested row preserves strike-through and ✕ 0');
      t.equal(s11Std.quartzHasStar, true, '[standard] Earned QUARTZ Specimen preserves ✦ star');
      t.equal(s11Std.pineHasStar, false, '[standard] Unearned buried PINE has no ✦ star');
      t.equal(s11Std.pineDashed, true, '[standard] Buried PINE preserves dashed border');
      t.equal(s11Std.miniVisible, true, '[standard <600px] Compact mini Lookup icon visible');
      t.expect(s11Std.miniLabel.startsWith('Lookup '), `[standard <600px] Compact mini Lookup icon carries matching accessible name ("${s11Std.miniLabel}")`);
      t.expect(s11Std.textCr >= 4.5 && s11Std.edgeCr >= 3.0, `[standard] Contested current contrast >= 4.5 text / >= 3.0 edge (${s11Std.textCr}, ${s11Std.edgeCr})`);
      t.expect(s11Std.rowMinH >= 44, `[standard] Assay row height >= 44px (${s11Std.rowMinH})`);
      await t.shot('b12-s11-short-color', { wait: false });

      // 3b. High-Contrast Chrome
      await t.game('act', 'setContrast', 'high');
      await t.waitFrames(1);
      const s11Hc = await checkS11State('high-contrast');
      t.expect(s11Hc.rowBorderL >= 5 && s11Hc.markVisible && s11Hc.textCr >= 4.5 && s11Hc.edgeCr >= 3.0, `[high-contrast] Current mark & contrast intact (${s11Hc.textCr}, ${s11Hc.edgeCr})`);
      await t.shot('b12-s11-short-high-contrast', { wait: false });
      await t.game('act', 'setContrast', 'standard');

      // 3c. Windows Forced Colors (@media (forced-colors: active))
      await p.emulateMedia({ forcedColors: 'active' });
      await t.waitFrames(2);
      const s11Fc = await checkS11State('forced-colors');
      const fcAdjust = await p.evaluate((cw) => {
        const row = document.querySelector(`.assay-word-row[data-word="${cw}"]`);
        const tab = document.querySelector('#assay-tabs [aria-selected="true"]');
        return {
          rowAdjust: getComputedStyle(row).forcedColorAdjust,
          tabAdjust: getComputedStyle(tab).forcedColorAdjust,
        };
      }, contestedWord);
      t.equal(fcAdjust.rowAdjust, 'none', '[forced-colors] Current row disables Canvas text backplate over Highlight');
      t.equal(fcAdjust.tabAdjust, 'none', '[forced-colors] Selected tab disables Canvas text backplate over Highlight');
      t.expect(s11Fc.rowBorderL >= 5 && s11Fc.rowBorderLStyle === 'solid', `[forced-colors] Current row keeps 6px solid leading border (${s11Fc.rowBorderL}px)`);
      t.equal(s11Fc.rowBorderTopStyle, 'dashed', '[forced-colors] Contested current row preserves dashed top border');
      t.equal(s11Fc.markVisible && s11Fc.otherMarkHidden, true, '[forced-colors] Current row keeps visible .choice-mark checkmark');
      t.equal(s11Fc.rowOutlineStyle, 'none', '[forced-colors] Unfocused current row has NO focus outline');
      t.equal(s11Fc.tabOutlineStyle, 'none', '[forced-colors] Unfocused selected tab has NO focus outline');
      t.expect(s11Fc.tabBorderBottom >= 4, `[forced-colors] Selected tab preserves thick bottom underline (${s11Fc.tabBorderBottom}px)`);
      t.equal(s11Fc.replayFocusVisible, true, '[forced-colors] Focused #btn-assay-replay holds separate Highlight outline');
      await t.shot('b12-s11-short-forced-colors', { wait: false });
      await p.emulateMedia({ forcedColors: 'none' });
    },
  },
  {
    name: 'W6-S4-12 quartz-visual-selection-shape: keyboard/touch Rival + Assay selection, Lookup focus restore, text scales 100/115/130% & grayscale shots',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?quality=25d&art=0',
    async run(t) {
      await waitReady(t);
      const p = t.page;
      const isMobile = t.viewport === 'mobile';
      if (isMobile) await p.setViewportSize({ width: 390, height: 844 });
      else await p.setViewportSize({ width: 1280, height: 800 });
      await t.waitFrames(1);

      // 1. Rival picker keyboard + click change across 100%, 115%, 130% text scales
      await p.click('#btn-more-modes');
      await p.waitForFunction(() => !document.getElementById('sheet-modes').hidden);

      for (const scale of [1, 1.15, 1.3]) {
        await t.game('act', 'setUiScale', scale);
        await t.waitFrames(1);
        await p.focus('#rival-opt-boone');
        await p.keyboard.press('ArrowRight'); // selects holloway via roving group
        await p.keyboard.press('Tab'); // move focus out of rival radiogroup
        await t.waitFrames(1);

        const scaleAudit = await p.evaluate((sc) => {
          const checked = Array.from(document.querySelectorAll('#s03-rival-list [aria-checked="true"]'));
          const active = document.activeElement;
          const controls = Array.from(document.querySelectorAll('#sheet-modes button:not([hidden])')).filter((b) => getComputedStyle(b).display !== 'none');
          const minControl = Math.min(...controls.map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)));
          const drawerOverflowX = document.querySelector('#sheet-modes .sheet__body').scrollWidth - document.querySelector('#sheet-modes .sheet__body').clientWidth;
          const h = checked[0];
          const mark = h?.querySelector('.choice-mark');
          const after = mark ? getComputedStyle(mark, '::after') : null;
          return {
            scale: sc,
            checkedIds: checked.map((c) => c.id),
            activeId: active?.id || '',
            focusOutsideRivals: !active?.closest('#s03-rival-list'),
            hasShape: Boolean(h && parseFloat(getComputedStyle(h).borderLeftWidth) >= 5 && after && after.content !== 'none' && parseFloat(after.width) > 0),
            minControl: +minControl.toFixed(1),
            drawerOverflowX,
          };
        }, scale);

        t.equal(scaleAudit.checkedIds.join(','), 'rival-opt-holloway', `[scale ${scale}] Keyboard ArrowRight checked Holloway`);
        t.equal(scaleAudit.focusOutsideRivals, true, `[scale ${scale}] Focus left Rival picker`);
        t.equal(scaleAudit.hasShape, true, `[scale ${scale}] Checked Rival retains non-color shape after focus leaves`);
        t.expect(scaleAudit.minControl >= 44, `[scale ${scale}] All S03 controls >= 44px (min=${scaleAudit.minControl}px)`);
        t.expect(scaleAudit.drawerOverflowX <= 1, `[scale ${scale}] Zero horizontal overflow in S03 drawer (${scaleAudit.drawerOverflowX}px)`);
      }

      // Reset scale to 1 and capture grayscale + forced-colors S03 frames (selected vs focused)
      await t.game('act', 'setUiScale', 1);
      await p.click('#rival-opt-vance'); // pointer/touch select Vance
      await p.focus('#opt-dur-120');
      await p.keyboard.press('ArrowRight'); // moves focus to 180
      await t.waitFrames(1);
      await p.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
      await t.shot('b12-s03-grayscale', { wait: false });
      await p.evaluate(() => { document.documentElement.style.filter = ''; });
      await p.emulateMedia({ forcedColors: 'active' });
      await t.waitFrames(1);
      await t.shot('b12-s03-forced-colors', { wait: false });
      await p.emulateMedia({ forcedColors: 'none' });
      await p.click('#btn-s03-close');

      // 2. Inspection list with claimed (QUARTZ), buried (PINE), missed & contested words + Lookup round-trip
      await setupRivalAssayWithContested(t);
      await p.click('#ftab-finds');
      await t.waitFrames(1);

      // Select QUARTZ via keyboard Enter on its stable ID row
      await p.focus('#assay-row-QUARTZ');
      await p.keyboard.press('Enter');
      await t.waitFrames(1);

      // Open Lookup from the focused #assay-row-QUARTZ (tests stable-identity focus restore!)
      await t.game('act', 'openWordCheck', { word: 'QUARTZ' });
      await p.waitForFunction(() => !document.getElementById('sheet-wordcheck').hidden);
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => document.getElementById('sheet-wordcheck').hidden);
      await t.waitFrames(1);

      const afterRowLookup = await p.evaluate(() => ({
        focusId: document.activeElement?.id || '',
        focusConnected: Boolean(document.activeElement?.isConnected),
        currentIds: Array.from(document.querySelectorAll('#assay-word-list [aria-current="true"]')).map((e) => e.id),
      }));
      t.equal(afterRowLookup.focusId, 'assay-row-QUARTZ', 'Lookup opened while focused on row restores focus by stable identity to #assay-row-QUARTZ');
      t.equal(afterRowLookup.focusConnected, true, 'Restored row focus node is connected');
      t.equal(afterRowLookup.currentIds.join(','), 'assay-row-QUARTZ', 'Strictly one current item remains');

      // Move focus to card Lookup button (visible at 1280x800 & 390x844), open & close Lookup -> returns to #btn-assay-wordcheck
      const lookupBtnId = await p.evaluate(() => (
        getComputedStyle(document.getElementById('btn-assay-wordcheck')).display !== 'none'
          ? 'btn-assay-wordcheck'
          : 'btn-assay-wordcheck-mini'
      ));
      await p.focus(`#${lookupBtnId}`);
      await p.keyboard.press('Enter');
      await p.waitForFunction(() => !document.getElementById('sheet-wordcheck').hidden);
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => document.getElementById('sheet-wordcheck').hidden);
      await t.waitFrames(1);

      const afterBtnLookup = await p.evaluate((expectedBtn) => {
        const cur = document.getElementById('assay-row-QUARTZ');
        const mark = cur?.querySelector('.choice-mark');
        const after = mark ? getComputedStyle(mark, '::after') : null;
        return {
          focusId: document.activeElement?.id || '',
          expectedBtn,
          curBorderL: cur ? parseFloat(getComputedStyle(cur).borderLeftWidth) : 0,
          curMarkVisible: Boolean(mark && getComputedStyle(mark).visibility === 'visible' && after && after.content !== 'none'),
          currentCount: document.querySelectorAll('#assay-word-list [aria-current="true"]').length,
        };
      }, lookupBtnId);
      t.equal(afterBtnLookup.focusId, lookupBtnId, `Lookup returns focus to opener #${lookupBtnId}`);
      t.expect(afterBtnLookup.curBorderL >= 5 && afterBtnLookup.curMarkVisible && afterBtnLookup.currentCount === 1, 'Selected QUARTZ keeps persistent shape mark when focus returns to Lookup opener');

      // Capture grayscale inspection screenshot with focus on Lookup opener while QUARTZ (earned ✦), contested PLAINER (✕ 0), and buried PINE (dashed, no ✦) are visible
      await p.evaluate(() => { document.getElementById('assay-row-QUARTZ')?.scrollIntoView({ block: 'center' }); document.documentElement.style.filter = 'grayscale(1)'; });
      await t.shot('b12-s11-grayscale', { wait: false });
      await p.evaluate(() => { document.documentElement.style.filter = ''; });

      // 3. Ruling 19 check: 0px Range glyph overlap & 0px pill overflow on multi-badge '◇—◇ 3x' + '✦ +5 Specimen!' at 360x560 (100% & 115%) / desktop
      if (isMobile) await p.setViewportSize({ width: 360, height: 560 });
      await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 6], gridSize: 4, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
      for (const sc of (isMobile ? [1, 1.15] : [1])) {
        await t.game('act', 'setUiScale', sc);
        await t.waitFrames(1);
        await t.game('act', 'tracePath', { path: [0, 1, 2, 3, 6], submit: true });
        await stepMs(t, 120, 60);
        const r19 = await p.evaluate(() => {
          const pill = document.getElementById('trace-pill');
          const txt = document.getElementById('trace-text');
          const vein = document.getElementById('trace-vein-badge');
          const res = document.getElementById('trace-result-badge');
          const pr = pill.getBoundingClientRect();
          const vr = vein.getBoundingClientRect();
          const rr = res.getBoundingClientRect();
          const range = document.createRange();
          if (txt.firstChild) range.selectNodeContents(txt.firstChild);
          const tr = txt.firstChild ? range.getBoundingClientRect() : txt.getBoundingClientRect();
          return {
            veinText: vein.textContent,
            resText: res.textContent,
            pillOverflow: Math.max(0, pill.scrollWidth - pill.clientWidth),
            textVeinOverlap: Math.max(0, tr.right - vr.left),
            veinResOverlap: Math.max(0, vr.right - rr.left),
            resRightOverflow: Math.max(0, rr.right - pr.right),
          };
        });
        t.equal(r19.pillOverflow, 0, `Ruling 19 [scale ${sc}]: 0px trace pill overflow`);
        t.equal(r19.textVeinOverlap, 0, `Ruling 19 [scale ${sc}]: 0px Range glyph overlap with vein badge`);
        t.equal(r19.veinResOverlap, 0, `Ruling 19 [scale ${sc}]: 0px overlap between vein and specimen badges`);
        t.equal(r19.resRightOverflow, 0, `Ruling 19 [scale ${sc}]: 0px right overflow on specimen badge`);
        // Reset board for second scale iteration
        await t.game('act', 'setForcedBoard', { faces: FORCED_4X4, veinIndices: [0, 6], gridSize: 4, mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });
      }
      await t.game('act', 'setUiScale', 1);
    },
  },
];

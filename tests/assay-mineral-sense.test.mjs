// W2-B08 (W1-S5-05 + merged W1-S1-01..W6-S6-20) Browser Regression:
// Verifies QUARTZ mineral-first gloss, QUARRY stone-extraction gloss, earned local Field Note
// separation for VEIN/SPRING/QUARRY/QUARTZ, unearned locked-title hiding, full Lookup alternate
// sense retention, and exact Assay return across both HTTP and file:// on desktop & mobile.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const MULTI_TRIG_FACES = [
  'V', 'E', 'I', 'N',
  'S', 'P', 'R', 'I',
  'Qu', 'A', 'G', 'N',
  'T', 'R', 'R', 'Y',
];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function runMineralSenseSuite(t, label) {
  t.page.setDefaultTimeout(12000);
  await waitReady(t.page);
  if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 360, height: 640 });

  // 1. 34-pt QUARTZ + PINE + NEAR trial -> QUARTZ inline mineral gloss + Clear Mount Ida Quartz chip + Lookup both senses
  await t.page.evaluate((faces) => {
    __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    __game.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
    __game.act('tracePath', { path: [8, 9, 10, 11], submit: true });
    __game.act('tracePath', { path: [10, 5, 1, 2], submit: true });
    __game.act('finishRound', { immediateAssay: true });
    for (let i = 0; i < 4; i++) __game.step(200);
    __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    __game.act('selectAssayTab', 'all');
    __game.act('selectAssayWord', 'QUARTZ');
  }, TRIAL_FACES);

  await t.page.waitForFunction(() => {
    const b = document.getElementById('assay-def-body')?.textContent || '';
    return b.length > 0 && !/Loading offline/i.test(b);
  });

  const qRes = await t.page.evaluate(() => {
    const body = document.getElementById('assay-def-body');
    const chip = body?.querySelector('.assay-def-card__spec');
    return {
      protocol: location.protocol,
      score: __game.getState().score,
      path: __game.getState().assaySelectedPath,
      chipText: chip?.textContent?.trim() || '',
      bodyText: body?.textContent?.trim() || '',
    };
  });
  t.equal(qRes.score, 34, `${label}: 34-pt ledger intact`);
  t.equal(qRes.path.length, 5, `${label}: QUARTZ 5-step route selected`);
  t.expect(/Clear Mount Ida Quartz/i.test(qRes.chipText), `${label}: QUARTZ displays local Field Note chip ("${qRes.chipText}")`);
  t.expect(/mineral|silicon dioxide/i.test(qRes.bodyText), `${label}: QUARTZ leads with mineral gloss ("${qRes.bodyText}")`);
  t.equal(/colorless glass/i.test(qRes.bodyText), false, `${label}: QUARTZ inline hides glass gloss`);

  // Open full Lookup -> keeps mineral first AND retains glass sense; closing restores QUARTZ selection & focus
  const lookupId = t.viewport === 'desktop' ? 'btn-assay-wordcheck' : 'btn-assay-wordcheck-mini';
  await t.page.click(`#${lookupId}`);
  await t.waitFrames(2);
  const qLookup = await t.page.evaluate(() => ({
    screen: __game.getState().screen,
    senses: Array.from(document.querySelectorAll('#wc-result-senses li')).map((li) => li.textContent.trim()),
  }));
  t.equal(qLookup.screen, 'S13_WORD_CHECK', `${label}: Lookup opened`);
  t.expect(qLookup.senses.length >= 2, `${label}: QUARTZ Lookup retains >=2 senses`);
  t.expect(/mineral|silicon dioxide/i.test(qLookup.senses[0]), `${label}: QUARTZ Lookup leads with mineral`);
  t.expect(qLookup.senses.some((s) => /colorless glass/i.test(s)), `${label}: QUARTZ Lookup retains glass sense`);

  await t.page.click('#btn-s13-close');
  await t.waitFrames(2);
  const ret = await t.page.evaluate(() => ({
    screen: __game.getState().screen,
    word: __game.getState().assaySelectedWord,
    score: __game.getState().score,
    activeId: document.activeElement?.id || null,
  }));
  t.equal(ret.screen, 'S11_ASSAY_BEAT3_FORENSICS', `${label}: Returned to Assay Forensics`);
  t.equal(ret.word, 'QUARTZ', `${label}: Returned to selected QUARTZ`);
  t.equal(ret.score, 34, `${label}: Score unchanged after Lookup`);
  t.equal(ret.activeId, lookupId, `${label}: Opener focus restored`);

  // 2. Ambiguous earned triggers VEIN & QUARRY vs unearned SPRING on legal 4x4 tray
  await t.page.evaluate((faces) => {
    __game.act('setForcedBoard', { faces, veinIndices: [0, 15], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    __game.act('tracePath', { path: [0, 1, 2, 3], submit: true });         // VEIN
    __game.act('tracePath', { path: [8, 9, 13, 14, 15], submit: true });   // QUARRY
    __game.act('finishRound', { immediateAssay: true });
    for (let i = 0; i < 4; i++) __game.step(200);
    __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    __game.act('selectAssayTab', 'all');
  }, MULTI_TRIG_FACES);

  const trigCheck = await t.page.evaluate(() => {
    const readWord = (w) => {
      __game.act('selectAssayWord', w);
      const body = document.getElementById('assay-def-body');
      const chip = body?.querySelector('.assay-def-card__spec');
      return {
        chip: chip?.textContent?.trim() || '',
        body: body?.textContent?.trim() || '',
      };
    };
    const vein = readWord('VEIN');
    const quarry = readWord('QUARRY');
    const spring = readWord('SPRING');
    return { vein, quarry, spring };
  });

  t.expect(/Ouachita Crystal Veins/i.test(trigCheck.vein.chip), `${label}: Earned VEIN shows local Field Note context ("${trigCheck.vein.chip}")`);
  t.expect(/Sluice & Quarry/i.test(trigCheck.quarry.chip), `${label}: Earned QUARRY shows local Field Note context ("${trigCheck.quarry.chip}")`);
  t.expect(/extract.*stones|quarry/i.test(trigCheck.quarry.body), `${label}: Earned QUARRY leads with stone-extraction gloss ("${trigCheck.quarry.body}")`);
  t.equal(trigCheck.spring.chip, '', `${label}: Unearned SPRING hides locked card title`);
  t.equal(/Forty-Seven Thermal Springs/i.test(trigCheck.spring.body), false, `${label}: Unearned SPRING never leaks card title`);

  // 3. Compact 360x560 mobile uses mini Lookup button cleanly without overflowing
  if (t.viewport === 'mobile') {
    await t.page.setViewportSize({ width: 360, height: 560 });
    await t.waitFrames(2);
    const miniVis = await t.page.evaluate(() => {
      const b = document.getElementById('btn-assay-wordcheck-mini');
      const r = b?.getBoundingClientRect();
      return { w: r?.width || 0, h: r?.height || 0 };
    });
    t.expect(miniVis.w >= 43.5 && miniVis.h >= 43.5, `${label}: 360x560 compact Lookup mini button >= 44px (${miniVis.w.toFixed(1)}x${miniVis.h.toFixed(1)})`);
  }
}

export const tests = [
  {
    name: 'W1-S5-05 assay-mineral-sense (HTTP): QUARTZ mineral first, VEIN/QUARRY local Field Note context, unearned SPRING hidden & Lookup keeps all senses',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await runMineralSenseSuite(t, 'HTTP');
    },
  },
  {
    name: 'W1-S5-05 assay-mineral-sense (file://): offline QUARTZ mineral first, VEIN/QUARRY context & Lookup parity under file://',
    fileUrl: true,
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await runMineralSenseSuite(t, 'file://');
    },
  },
];

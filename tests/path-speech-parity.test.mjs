// W3-B05 (W5-S5-03 — qs-path-speech) Browser Regression:
// Verify Canvas 2.5D (desktop + mobile) and WebGL 3D (desktop) derive preview aria-label,
// tray markers, #aria-grid-mount aria-description / #sr-tray-route, and Assay review from
// ONE resolved path across drag/tap/type/Tab/rotate, Classic neutrality, and 0ms Pause scrub.

const TRIAL_FACES = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

async function runCorePathSpeechChecks(t, tag) {
  // 1. Quartz 4x4 NEAR ([10,5,1,2] through veins 1 & 10)
  await t.page.evaluate((faces) => {
    __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180 });
    document.getElementById('sr-live-polite').textContent = '';
    __game.act('tracePath', { path: [10, 5, 1, 2], submit: false });
  }, TRIAL_FACES);
  await t.waitFrames(2);

  const nearInfo = await t.page.evaluate(() => {
    const grid = document.querySelector('#aria-grid-mount [role="grid"]');
    const preview = document.getElementById('btn-trace-preview');
    const descId = grid.getAttribute('aria-describedby') || '';
    const descNode = descId ? document.getElementById(descId) : null;
    const selCells = [...grid.querySelectorAll('[role="gridcell"][aria-selected="true"]')].map((c) => c.getAttribute('aria-label') || '');
    return {
      renderer: __game.getState().rendererType,
      previewLabel: preview.getAttribute('aria-label') || '',
      gridDesc: grid.getAttribute('aria-description') || '',
      routeNodeText: descNode?.textContent || '',
      polite: document.getElementById('sr-live-polite').textContent.trim(),
      selCells,
    };
  });

  t.equal(nearInfo.polite, '', `${tag}: tracing NEAR emits zero per-letter live-region chatter`);
  t.equal((nearInfo.previewLabel.match(/3x Vein Bridge/gi) || []).length, 1, `${tag}: preview exposes 3x Vein Bridge once ("${nearInfo.previewLabel}")`);
  t.expect(/4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i.test(nearInfo.previewLabel), `${tag}: preview lists ordered steps ("${nearInfo.previewLabel}")`);
  t.expect(!/valid|invalid|point|specimen/i.test(nearInfo.previewLabel), `${tag}: preview leaks no oracle spoilers`);
  t.equal(nearInfo.gridDesc, nearInfo.routeNodeText, `${tag}: #sr-tray-route matches grid aria-description`);
  t.equal((nearInfo.gridDesc.match(/3x Vein Bridge/gi) || []).length, 1, `${tag}: grid desc exposes 3x Vein Bridge once ("${nearInfo.gridDesc}")`);
  t.expect(/4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i.test(nearInfo.gridDesc), `${tag}: grid desc matches ordered steps`);
  t.equal(nearInfo.selCells.length, 4, `${tag}: 4 selected gridcells`);
  t.equal(nearInfo.selCells.filter((s) => /3x Vein Bridge/.test(s)).length, 2, `${tag}: both bridged vein cells carry 3x Vein Bridge`);
  t.expect(nearInfo.selCells.every((s) => /selected step [1-4] of 4/i.test(s)), `${tag}: every selected cell reports step X of 4`);

  await t.shot(`w3-b05-path-speech-near-${tag}`, { wait: false });

  // 2. Rotate 90 CW while holding chain -> preview & grid desc update step coordinates synchronously
  await t.page.evaluate(() => {
    __game.act('rotate', 1);
    for (let i = 0; i < 4; i++) __game.step(200);
  });
  await t.waitFrames(2);
  const rotInfo = await t.page.evaluate(() => ({
    previewLabel: document.getElementById('btn-trace-preview').getAttribute('aria-label') || '',
    gridDesc: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-description') || '',
  }));
  // At rot=1 CW: logical 10 (r2,c2)->(c2, 3-2)=(2,1)->row 3 col 2; 5 (r1,c1)->(1,2)->row 2 col 3; 1 (r0,c1)->(1,3)->row 2 col 4; 2 (r0,c2)->(2,3)->row 3 col 4
  const expectedRot = '4 steps: N row 3 col 2, E row 2 col 3, A row 2 col 4, R row 3 col 4';
  t.expect(rotInfo.previewLabel.includes(expectedRot), `${tag}: rotated preview updates steps ("${rotInfo.previewLabel}")`);
  t.expect(rotInfo.gridDesc.includes(expectedRot), `${tag}: rotated grid desc updates steps ("${rotInfo.gridDesc}")`);

  // 3. Pause synchronously scrubs grid description & #sr-tray-route in 0ms
  await t.page.evaluate(() => __game.act('pause'));
  const pausedInfo = await t.page.evaluate(() => ({
    gridDesc: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-description'),
    describedBy: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-describedby'),
    routeNodeText: document.getElementById('sr-tray-route')?.textContent || '',
    previewLabel: document.getElementById('btn-trace-preview').getAttribute('aria-label') || '',
  }));
  t.equal(pausedInfo.gridDesc, null, `${tag}: pause clears aria-description in 0ms`);
  t.equal(pausedInfo.describedBy, null, `${tag}: pause clears aria-describedby in 0ms`);
  t.equal(pausedInfo.routeNodeText, '', `${tag}: pause empties #sr-tray-route in 0ms`);
  t.equal(pausedInfo.previewLabel, 'Sluice tray covered', `${tag}: pause scrubs preview aria-label`);
  await t.page.evaluate(() => {
    __game.act('resume');
    __game.act('rotate', -1);
    for (let i = 0; i < 4; i++) __game.step(200);
  });

  // 4. Keyboard typing multi-route SEA -> Tab cycles path 1 (2x Quartz Vein) <-> path 2 (1x)
  await t.page.keyboard.press('Escape');
  await t.page.keyboard.type('sea');
  await t.waitFrames(1);
  const sea1 = await t.page.evaluate(() => ({
    preview: document.getElementById('btn-trace-preview').getAttribute('aria-label') || '',
    grid: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-description') || '',
  }));
  t.expect(/2x Quartz Vein/i.test(sea1.preview) && /path 1 of 2/i.test(sea1.preview) && /Enter to submit/i.test(sea1.preview), `${tag}: SEA path 1 preview ("${sea1.preview}")`);
  t.expect(/2x Quartz Vein/i.test(sea1.grid) && /path 1 of 2/i.test(sea1.grid), `${tag}: SEA path 1 grid desc ("${sea1.grid}")`);

  await t.page.keyboard.press('Tab');
  await t.waitFrames(1);
  const sea2 = await t.page.evaluate(() => ({
    preview: document.getElementById('btn-trace-preview').getAttribute('aria-label') || '',
    grid: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-description') || '',
  }));
  t.expect(!/2x Quartz Vein|3x Vein Bridge/i.test(sea2.preview) && /path 2 of 2/i.test(sea2.preview), `${tag}: SEA path 2 drops 2x bonus ("${sea2.preview}")`);
  t.expect(/S row 4 col 4, E row 3 col 4, A row 4 col 3/i.test(sea2.grid), `${tag}: SEA path 2 grid desc matches cycled coords ("${sea2.grid}")`);
  await t.page.keyboard.press('Escape');

  // 5. Claim NEAR (bridged 3x), leave PINE missed -> Assay Finds + missed word across rotation share ONE resolved path
  await t.page.evaluate(() => {
    __game.act('tracePath', { path: [10, 5, 1, 2], submit: true });
    __game.act('finishRound', { immediateAssay: true });
    for (let i = 0; i < 4; i++) __game.step(200);
    __game.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
    __game.act('selectAssayTab', 'finds');
    __game.act('selectAssayWord', 'NEAR');
  });
  await t.waitFrames(2);
  const assayNear = await t.page.evaluate(() => ({
    gridDesc: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-description') || '',
    stepCells: [...document.querySelectorAll('#aria-grid-mount [role="gridcell"]')]
      .map((c) => c.getAttribute('aria-label') || '')
      .filter((s) => /Step \d+ of 4/.test(s)),
  }));
  t.equal((assayNear.gridDesc.match(/3x Vein Bridge/gi) || []).length, 1, `${tag}: Assay NEAR grid desc explains 3x bridge once ("${assayNear.gridDesc}")`);
  t.expect(/4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i.test(assayNear.gridDesc), `${tag}: Assay NEAR ordered steps match`);
  t.equal(assayNear.stepCells.filter((s) => /3x Vein Bridge/.test(s)).length, 2, `${tag}: Assay NEAR marks both bridged vein cells`);

  // Missed multi-route word PINE across rot 0 -> 1
  await t.page.evaluate(() => {
    __game.act('selectAssayTab', 'all');
    __game.act('selectAssayWord', 'PINE');
    __game.act('rotate', 1);
    for (let i = 0; i < 4; i++) __game.step(200);
  });
  await t.waitFrames(2);
  const assayPine = await t.page.evaluate(() => {
    const path = __game.getState().assaySelectedPath;
    const grid = document.querySelector('#aria-grid-mount [role="grid"]');
    const stepLogicals = [...grid.querySelectorAll('[role="gridcell"]')]
      .filter((c) => /Step \d+ of 4/.test(c.getAttribute('aria-label') || ''))
      .sort((a, b) => Number(a.getAttribute('aria-label').match(/Step (\d+)/)[1]) - Number(b.getAttribute('aria-label').match(/Step (\d+)/)[1]))
      .map((c) => Number(c.getAttribute('data-logical-index')));
    return {
      path,
      stepLogicals,
      gridDesc: grid.getAttribute('aria-description') || '',
    };
  });
  t.equal(JSON.stringify(assayPine.stepLogicals), JSON.stringify(assayPine.path), `${tag}: Assay missed PINE cells & state share exact single resolved route (${JSON.stringify(assayPine.path)})`);
  t.expect(/PINE/i.test(assayPine.gridDesc) && /Missed/i.test(assayPine.gridDesc), `${tag}: Assay missed PINE grid desc names word & status ("${assayPine.gridDesc}")`);

  // 6. Classic mode neutrality on NEAR [10,5,1,2]
  await t.page.evaluate((faces) => {
    __game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'solo', ruleset: 'classic', durationSec: 180 });
    __game.act('tracePath', { path: [10, 5, 1, 2], submit: false });
  }, TRIAL_FACES);
  await t.waitFrames(2);
  const classicInfo = await t.page.evaluate(() => ({
    preview: document.getElementById('btn-trace-preview').getAttribute('aria-label') || '',
    grid: document.querySelector('#aria-grid-mount [role="grid"]').getAttribute('aria-description') || '',
    cells: [...document.querySelectorAll('#aria-grid-mount [role="gridcell"][aria-selected="true"]')].map((c) => c.getAttribute('aria-label') || ''),
  }));
  t.expect(!/2x|3x|vein|bridge/i.test(classicInfo.preview), `${tag}: Classic preview omits bonus ("${classicInfo.preview}")`);
  t.expect(!/2x|3x|vein|bridge/i.test(classicInfo.grid), `${tag}: Classic grid desc omits bonus ("${classicInfo.grid}")`);
  t.expect(classicInfo.cells.every((s) => !/2x|3x|vein|bridge/i.test(s)), `${tag}: Classic cells omit bonus`);
  t.expect(/4 steps: N row 3 col 3, E row 2 col 2, A row 1 col 2, R row 1 col 3/i.test(classicInfo.grid), `${tag}: Classic preserves ordered step summary`);
}

export const tests = [
  {
    name: 'W5-S5-03 qs-path-speech (Canvas 2.5D): unified 3x bridge, step order, Tab cycle, rotation, Classic neutrality & Assay parity',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await waitReady(t.page);
      await runCorePathSpeechChecks(t, `25d-${t.viewport}`);
    },
  },
  {
    name: 'W5-S5-03 qs-path-speech (WebGL 3D): unified 3x bridge, step order, Tab cycle, rotation, Classic neutrality & Assay parity',
    url: 'index.html?quality=high&art=0',
    viewports: ['desktop'],
    async run(t) {
      t.page.setDefaultTimeout(18000);
      await waitReady(t.page);
      await runCorePathSpeechChecks(t, `3d-${t.viewport}`);
    },
  },
];

// W4-B02 (W4-P-N05: w4p-single-unused-vein) Browser Pixel & Telemetry Verification:
// Verifies per-instance Last-Light untouched-vein collar gleam across Ultra, High, and Canvas 2.5D,
// including one-used (QUARTZ), quarter-turn (rot=1), both-used (QUARTZ+NEAR), neither-used,
// Pure Classic, and Reduced motion; projected rim vs 72% glyph masks, reusable ordinary marks,
// distinct amber time rim, shared common materials, draw-call/VRAM budgets, and 0 Hz idle settle.

const TRIAL_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitBoot(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady && window.__game?.isIdle());
}

async function captureCellMasks(page, indices = [1, 10, 5]) {
  return page.evaluate((idxs) => {
    __game.step(0);
    const c = document.getElementById('sluice-canvas');
    const rect = c.getBoundingClientRect();
    const w = c.width;
    const h = c.height;
    const sx = w / Math.max(1, rect.width);
    const sy = h / Math.max(1, rect.height);
    let pixels = null;
    let flipY = false;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      flipY = true;
    } else {
      pixels = c.getContext('2d').getImageData(0, 0, w, h).data;
    }
    const cells = __game.getLayoutMetrics().cellRects;
    const masks = {};
    for (const idx of idxs) {
      const cr = cells.find((x) => x.logicalIdx === idx);
      const x0 = Math.max(0, Math.floor(cr.x * sx));
      const x1 = Math.min(w - 1, Math.ceil((cr.x + cr.width) * sx));
      const y0 = Math.max(0, Math.floor(cr.y * sy));
      const y1 = Math.min(h - 1, Math.ceil((cr.y + cr.height) * sy));
      const cx = cr.cx * sx;
      const cy = cr.cy * sy;
      const hw = cr.width * sx * 0.5;
      const hh = cr.height * sy * 0.5;
      const rim = [];
      const core = [];
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const nx = Math.abs(px - cx) / (hw || 1);
          const ny = Math.abs(py - cy) / (hh || 1);
          const m = Math.max(nx, ny);
          const ry = flipY ? (h - 1 - py) : py;
          const o = (ry * w + px) * 4;
          if (m >= 0.72 && m <= 1.04) {
            rim.push(pixels[o], pixels[o + 1], pixels[o + 2]);
          } else if (m <= 0.52) {
            core.push(pixels[o], pixels[o + 1], pixels[o + 2]);
          }
        }
      }
      masks[idx] = { rim, core, vIdx: cr.vIdx };
    }
    const timerEl = document.querySelector('#hud-timer-desktop, #hud-timer-compact, .hud-timer');
    const visibleTimerText = Array.from(document.querySelectorAll('#hud-timer-desktop, #hud-timer-compact'))
      .map((el) => ({ id: el.id, text: (el.textContent || '').trim(), visible: el.getBoundingClientRect().width > 0 }))
      .find((x) => x.visible)?.text || (timerEl?.textContent || '').trim();
    return {
      masks,
      state: __game.getState(),
      stats: __game.getRenderStats(),
      timerText: visibleTimerText,
    };
  }, indices);
}

function diffMask(a, b) {
  const n = Math.min(a.length, b.length) / 3;
  let changed = 0;
  let maxD = 0;
  let sumD = 0;
  let sumDr = 0;
  let sumDg = 0;
  let sumDb = 0;
  let changedTeal = 0;
  for (let i = 0; i < n; i++) {
    const dr = b[i * 3] - a[i * 3];
    const dg = b[i * 3 + 1] - a[i * 3 + 1];
    const db = b[i * 3 + 2] - a[i * 3 + 2];
    const d = Math.abs(dr) + Math.abs(dg) + Math.abs(db);
    if (d > 6) {
      changed++;
      if ((dg > 0 || db > 0) && (dg + db) >= dr * 2) changedTeal++;
    }
    if (d > maxD) maxD = d;
    sumD += d;
    sumDr += dr;
    sumDg += dg;
    sumDb += db;
  }
  return {
    n,
    changed,
    changedTeal,
    maxD,
    meanD: +(sumD / Math.max(1, n)).toFixed(3),
    meanSignedRgb: [
      +(sumDr / Math.max(1, n)).toFixed(2),
      +(sumDg / Math.max(1, n)).toFixed(2),
      +(sumDb / Math.max(1, n)).toFixed(2),
    ],
  };
}

async function setupScenario(page, {
  ruleset = 'quartz',
  motion = 'full',
  claims = ['QUARTZ'],
  rotateCw = false,
} = {}) {
  await page.evaluate(({ faces, ruleset, motion, claims, rotateCw }) => {
    __game.act('freezeFx', true);
    __game.act('setMotion', motion);
    __game.act('setForcedBoard', {
      faces,
      veinIndices: [1, 10],
      mode: 'solo',
      ruleset,
      durationSec: 180,
      seed: 42,
    });
    for (const word of claims) {
      const path = word === 'QUARTZ' ? [0, 1, 2, 3, 6] : word === 'NEAR' ? [10, 5, 1, 2] : [];
      if (path.length) __game.act('tracePath', { path, submit: true });
    }
    for (let guard = 0; guard < 8 && !__game.isIdle(); guard++) __game.step(200);
    if (rotateCw) {
      __game.act('rotate', 1);
      for (let guard = 0; guard < 4 && !__game.isIdle(); guard++) __game.step(170);
    }
    __game.act('setTimeRemaining', 30050);
    __game.step(0);
  }, { faces: TRIAL_FACES, ruleset, motion, claims, rotateCw });
}

async function runLastLightMatrix(t, tierLabel, isWebGL) {
  const warnings = [];
  t.page.on('console', (msg) => {
    if (msg.type() === 'warning' && /webgl|three|gl_|shader|framebuffer|hlsl|d3d11|x4122|angle/i.test(msg.text())) {
      if (!t.gpu && /GPU stall due to ReadPixels/i.test(msg.text())) return;
      warnings.push(msg.text());
    }
  });
  await waitBoot(t.page);

  // ── 1. One-used (QUARTZ uses vein 1; vein 10 untouched) ───────────────────
  await setupScenario(t.page, { ruleset: 'quartz', motion: 'full', claims: ['QUARTZ'], rotateCw: false });
  const before1 = await captureCellMasks(t.page);
  if (t.viewport === 'desktop') await t.shot(`w4-b02-${tierLabel}-one-used-before`);

  // Cross Last Light naturally (+50ms crosses 30,000ms -> +175ms hits exact +225ms midpoint)
  await t.page.evaluate(() => { __game.step(50); __game.step(175); });
  const mid1 = await captureCellMasks(t.page);
  if (t.viewport === 'desktop') await t.shot(`w4-b02-${tierLabel}-one-used-mid`);

  // Settle past +450ms (+125ms + +100ms) -> 0 Hz idle
  await t.page.evaluate(() => { __game.step(125); __game.step(100); });
  const after1 = await captureCellMasks(t.page);
  if (t.viewport === 'desktop') await t.shot(`w4-b02-${tierLabel}-one-used-after`);

  // Verify 0 idle rAF ticks once settled
  await t.waitFrames(6);
  const idleCheck = await t.page.evaluate(() => ({
    idle: __game.isIdle(),
    stats: __game.getRenderStats(),
  }));

  const d1Used = diffMask(before1.masks[1].rim, mid1.masks[1].rim);
  const d10Unused = diffMask(before1.masks[10].rim, mid1.masks[10].rim);
  const d5Plain = diffMask(before1.masks[5].rim, mid1.masks[5].rim);
  const d1Core = diffMask(before1.masks[1].core, mid1.masks[1].core);
  const d10Core = diffMask(before1.masks[10].core, mid1.masks[10].core);
  const d10Settled = diffMask(before1.masks[10].rim, after1.masks[10].rim);

  t.equal(mid1.state.isLastLight, true, `[${tierLabel}] natural Last Light triggered`);
  t.expect(mid1.timerText.includes('0:30') || mid1.timerText.includes('0:29'), `[${tierLabel}] readable pressure timer (${mid1.timerText})`);
  t.equal(JSON.stringify(mid1.state.lastLightUntouchedVeins), JSON.stringify([10]), `[${tierLabel}] only cell 10 is eligible`);
  t.equal(JSON.stringify(mid1.stats.lastFrameVeinGleamCells), JSON.stringify({ 10: 1 }), `[${tierLabel}] renderer gleams only cell 10 at +225ms`);
  t.equal(mid1.stats.lastFrameVeinGleamPeak, 1, `[${tierLabel}] peak gleam == 1 at +225ms`);
  t.expect(d10Unused.changed >= 20 && d10Unused.maxD >= 18, `[${tierLabel}] unused cell 10 rim changes visibly at +225ms (changed=${d10Unused.changed}, maxD=${d10Unused.maxD})`);
  t.expect(d1Used.changed === 0 && d1Used.maxD <= 6, `[${tierLabel}] used cell 1 rim stays unchanged at +225ms (changed=${d1Used.changed}, maxD=${d1Used.maxD})`);
  t.expect(d5Plain.changed === 0 && d5Plain.maxD <= 6, `[${tierLabel}] plain cell 5 rim stays unchanged at +225ms (changed=${d5Plain.changed}, maxD=${d5Plain.maxD})`);
  t.expect(d1Core.changed === 0 && d10Core.changed === 0, `[${tierLabel}] 72% glyph safe zone has 0 tint (c1=${d1Core.changed}, c10=${d10Core.changed})`);
  t.expect(d10Settled.changed === 0 && d10Settled.maxD <= 6, `[${tierLabel}] cell 10 rim returns cleanly to baseline at +450ms (changed=${d10Settled.changed}, maxD=${d10Settled.maxD})`);
  t.equal(after1.state.lastLightRimAlpha, 1, `[${tierLabel}] amber Last Light rim stays lit at 1.0 after one-shot`);
  t.equal(JSON.stringify(after1.stats.lastFrameVeinGleamCells), '{}', `[${tierLabel}] gleam cells empty at +450ms`);
  t.equal(idleCheck.idle, true, `[${tierLabel}] idle === true after +450ms`);
  t.equal(idleCheck.stats.rafTicks, after1.stats.rafTicks, `[${tierLabel}] 0 idle rAF ticks after +450ms`);
  t.equal(idleCheck.stats.rafArmed, false, `[${tierLabel}] rafArmed === false when idle`);

  if (isWebGL) {
    t.equal(mid1.stats.veinCollarSharedMaterial, true, `[${tierLabel}] shared common collar/pip materials preserved`);
    t.equal(mid1.stats.veinMineralEmissiveIntensity, 0.36, `[${tierLabel}] shared veinMineralMat.emissiveIntensity stays constant at 0.36`);
    t.equal(mid1.stats.veinPipEmissiveIntensity, 0.26, `[${tierLabel}] shared veinPipMat.emissiveIntensity stays constant at 0.26`);
    t.expect(mid1.stats.drawCalls <= 90, `[${tierLabel}] drawCalls ${mid1.stats.drawCalls} <= 90`);
    const vramBudget = (tierLabel === 'ultra' ? 48 : 32) * 1024 * 1024;
    t.expect(mid1.stats.estimatedTotalGpuVramBytes <= vramBudget, `[${tierLabel}] GPU VRAM ${mid1.stats.estimatedTotalGpuVramBytes} <= ${vramBudget}`);
  }

  // Verify both ordinary marks remain usable: NEAR [10, 5, 1, 2] still awards 3x Twin-Vein Bridge (+6 -> 25 pts)!
  const afterBridge = await t.page.evaluate(() => {
    __game.act('tracePath', { path: [10, 5, 1, 2], submit: true });
    return __game.getState();
  });
  t.equal(afterBridge.score, 25, `[${tierLabel}] both ordinary veins remain usable for 3x NEAR bridge (19 + 6 = 25)`);

  // ── 2. One-used after 90-deg CW quarter-turn ──────────────────────────────
  await setupScenario(t.page, { ruleset: 'quartz', motion: 'full', claims: ['QUARTZ'], rotateCw: true });
  const beforeRot = await captureCellMasks(t.page);
  await t.page.evaluate(() => { __game.step(50); __game.step(175); });
  const midRot = await captureCellMasks(t.page);
  if (t.viewport === 'desktop') await t.shot(`w4-b02-${tierLabel}-rot90-mid`);
  await t.page.evaluate(() => { __game.step(125); __game.step(100); });
  const afterRot = await captureCellMasks(t.page);

  const d1Rot = diffMask(beforeRot.masks[1].rim, midRot.masks[1].rim);
  const d10Rot = diffMask(beforeRot.masks[10].rim, midRot.masks[10].rim);
  t.equal(midRot.state.rotation, 1, `[${tierLabel} rot90] tray at quarter-turn`);
  t.equal(midRot.masks[10].vIdx, 9, `[${tierLabel} rot90] logical stone 10 projected to visual slot 9`);
  t.equal(midRot.masks[1].vIdx, 7, `[${tierLabel} rot90] logical stone 1 projected to visual slot 7`);
  t.equal(JSON.stringify(midRot.stats.lastFrameVeinGleamCells), JSON.stringify({ 10: 1 }), `[${tierLabel} rot90] gleams logical stone 10 only`);
  t.expect(d10Rot.changed >= 20 && d10Rot.maxD >= 18, `[${tierLabel} rot90] rotated stone 10 rim changes visibly (changed=${d10Rot.changed}, maxD=${d10Rot.maxD})`);
  t.expect(d1Rot.changed === 0 && d1Rot.maxD <= 6, `[${tierLabel} rot90] rotated stone 1 rim stays unchanged (changed=${d1Rot.changed}, maxD=${d1Rot.maxD})`);
  t.equal(afterRot.state.idle, true, `[${tierLabel} rot90] settles to idle at +450ms`);

  // ── 3. Both veins used (QUARTZ + NEAR) -> 0 vein gleam ────────────────────
  await setupScenario(t.page, { ruleset: 'quartz', motion: 'full', claims: ['QUARTZ', 'NEAR'], rotateCw: false });
  const beforeBoth = await captureCellMasks(t.page);
  await t.page.evaluate(() => { __game.step(50); __game.step(175); });
  const midBoth = await captureCellMasks(t.page);
  const d1Both = diffMask(beforeBoth.masks[1].rim, midBoth.masks[1].rim);
  const d10Both = diffMask(beforeBoth.masks[10].rim, midBoth.masks[10].rim);
  t.equal(JSON.stringify(midBoth.state.lastLightUntouchedVeins), '[]', `[${tierLabel} both-used] untouched list empty`);
  t.equal(JSON.stringify(midBoth.stats.lastFrameVeinGleamCells), '{}', `[${tierLabel} both-used] 0 gleaming cells`);
  t.expect(d1Both.changed === 0 && d10Both.changed === 0, `[${tierLabel} both-used] neither collar gleams (c1=${d1Both.changed}, c10=${d10Both.changed})`);
  t.equal(midBoth.state.lastLightRimAlpha, 1, `[${tierLabel} both-used] amber rim completes over 220ms`);
  t.equal(midBoth.state.idle, true, `[${tierLabel} both-used] idle right after 220ms rim fade`);

  // ── 4. Neither vein used -> both 1 and 10 gleam ───────────────────────────
  await setupScenario(t.page, { ruleset: 'quartz', motion: 'full', claims: [], rotateCw: false });
  const beforeNone = await captureCellMasks(t.page);
  await t.page.evaluate(() => { __game.step(50); __game.step(175); });
  const midNone = await captureCellMasks(t.page);
  await t.page.evaluate(() => { __game.step(125); __game.step(100); });
  const afterNone = await captureCellMasks(t.page);
  const d1None = diffMask(beforeNone.masks[1].rim, midNone.masks[1].rim);
  const d10None = diffMask(beforeNone.masks[10].rim, midNone.masks[10].rim);
  t.equal(JSON.stringify(midNone.stats.lastFrameVeinGleamCells), JSON.stringify({ 1: 1, 10: 1 }), `[${tierLabel} neither-used] both 1 and 10 gleam`);
  t.expect(d1None.changed >= 20 && d10None.changed >= 20, `[${tierLabel} neither-used] both collars brighten at +225ms (c1=${d1None.changed}, c10=${d10None.changed})`);
  t.equal(afterNone.state.idle, true, `[${tierLabel} neither-used] idle at +450ms`);

  // ── 5. Pure Classic -> zero vein collars or gleams, amber rim kept ────────
  await setupScenario(t.page, { ruleset: 'classic', motion: 'full', claims: [], rotateCw: false });
  const beforeClassic = await captureCellMasks(t.page);
  await t.page.evaluate(() => { __game.step(50); __game.step(175); });
  const midClassic = await captureCellMasks(t.page);
  const d1Classic = diffMask(beforeClassic.masks[1].rim, midClassic.masks[1].rim);
  const d10Classic = diffMask(beforeClassic.masks[10].rim, midClassic.masks[10].rim);
  t.equal(JSON.stringify(midClassic.state.lastLightUntouchedVeins), '[]', `[${tierLabel} classic] 0 eligible veins`);
  t.equal(JSON.stringify(midClassic.stats.lastFrameVeinGleamCells), '{}', `[${tierLabel} classic] 0 gleaming cells`);
  t.expect(d1Classic.changed === 0 && d10Classic.changed === 0, `[${tierLabel} classic] 0 rim change on cells 1 & 10`);
  t.equal(midClassic.state.lastLightRimAlpha, 1, `[${tierLabel} classic] amber time rim active`);

  // ── 6. Reduced motion -> immediate static rim, 0 gleam, 0 idle ticks ─────
  await setupScenario(t.page, { ruleset: 'quartz', motion: 'reduced', claims: ['QUARTZ'], rotateCw: false });
  const beforeRed = await captureCellMasks(t.page);
  await t.page.evaluate(() => { __game.step(50); });
  const atRed = await captureCellMasks(t.page);
  const d1Red = diffMask(beforeRed.masks[1].rim, atRed.masks[1].rim);
  const d10Red = diffMask(beforeRed.masks[10].rim, atRed.masks[10].rim);
  t.equal(atRed.state.isLastLight, true, `[${tierLabel} reduced] Last Light entered`);
  t.equal(atRed.state.lastLightRimAlpha, 1, `[${tierLabel} reduced] static amber rim snapped immediately to 1.0`);
  t.equal(atRed.state.idle, true, `[${tierLabel} reduced] immediately idle with zero travel/pulse`);
  t.equal(JSON.stringify(atRed.stats.lastFrameVeinGleamCells), '{}', `[${tierLabel} reduced] 0 vein gleams`);
  t.expect(d1Red.changed === 0 && d10Red.changed === 0, `[${tierLabel} reduced] 0 rim pulse on cells 1 & 10`);
  t.equal(warnings.length, 0, `[${tierLabel}] 0 WebGL/ANGLE shader warnings (got: ${warnings.join('; ')})`);

  t.log(
    `[${tierLabel} ${t.viewport}] one-used d1=${d1Used.changed}(max ${d1Used.maxD}) d10=${d10Unused.changed}(max ${d10Unused.maxD}) `
    + `rot90 d1=${d1Rot.changed} d10=${d10Rot.changed} `
    + `draws=${mid1.stats.drawCalls ?? '2d'} vram=${mid1.stats.estimatedTotalGpuVramBytes ?? mid1.stats.totalCanvasVramBytes}`,
  );
}

export const tests = [
  {
    name: 'W4-P-N05 (Ultra WebGL): per-instance untouched vein collar gleam across one-used, rot90, both-used, neither-used, Classic & Reduced',
    url: 'index.html?quality=ultra',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(30000);
      await runLastLightMatrix(t, 'ultra', true);
    },
  },
  {
    name: 'W4-P-N05 (High WebGL): per-instance untouched vein collar gleam across one-used, rot90, both-used, neither-used, Classic & Reduced',
    url: 'index.html?quality=high',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(30000);
      await runLastLightMatrix(t, 'high', true);
    },
  },
  {
    name: 'W4-P-N05 (Canvas 2.5D): matched per-cell untouched vein gleam across one-used, rot90, both-used, neither-used, Classic & Reduced',
    url: 'index.html?gl=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(20000);
      await runLastLightMatrix(t, 'canvas25d', false);
    },
  },
];

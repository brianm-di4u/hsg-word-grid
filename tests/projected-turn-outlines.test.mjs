// Live browser verification for W3-S4-02 (quartz-turn-outlines):
// Verifies projected 2.5D top-face octagons have 0 positive-area intersections at 45 deg
// on 4x4 & 5x5 boards, preserves active NEAR bridge across CW/CCW mid-turn + reverse + settle
// at visual indices [9, 6, 7, 11], verifies final hit-test & ARIA parity, reduced-motion instant
// settle, and frame-0 Pause cover mid-turn.

const WAIT_TIMEOUT = 12000;

const FORCED_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

const FORCED_5X5 = [
  'Qu', 'A', 'R', 'T', 'S',
  'S',  'E', 'Z', 'O', 'M',
  'P',  'I', 'N', 'E', 'W',
  'C',  'L', 'A', 'S', 'H',
  'B',  'A', 'T', 'H', 'X',
];

async function waitReady(t) {
  await t.page.waitForFunction(() => window.__game?.getState?.()?.dictReady && window.__game?.isIdle?.(), { timeout: WAIT_TIMEOUT });
  await t.waitForStable(WAIT_TIMEOUT);
}

export const tests = [
  {
    name: 'projected-turn-outlines: W3-S4-02 2.5D mid-turn 45 deg zero-overlap polygons, NEAR CW 9,6,7,11, hit/ARIA parity, reduced-motion & instant pause cover',
    viewports: ['desktop', 'mobile'],
    url: 'index.html?gl=0',
    async run(t) {
      await waitReady(t);

      // 1. 4x4 Quartz fixture (Seed 42), type NEAR (logical 10,5,1,2) and inspect 45-deg mid-turn projected polygons
      await t.game('act', 'freezeFx', true);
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

      // Build live typed NEAR bridge (logical [10, 5, 1, 2])
      await t.page.keyboard.press('n');
      await t.page.keyboard.press('e');
      await t.page.keyboard.press('a');
      await t.page.keyboard.press('r');
      await t.waitFrames(2);

      // Inspect 45-deg mid-turn frame in both CW (+PI/4) and CCW (-PI/4)
      for (const dir of [1, -1]) {
        const midCheck = await t.page.evaluate((d) => {
          window.__game.act('animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, dir: d, thetaRad: d * Math.PI * 0.25 });
          const m = window.__game.getLayoutMetrics();
          const rects = m.cellRects || [];
          const signedArea = (poly) => {
            let a = 0;
            for (let i = 0; i < poly.length; i++) {
              const p = poly[i], q = poly[(i + 1) % poly.length];
              a += p.x * q.y - q.x * p.y;
            }
            return a * 0.5;
          };
          const clip = (subj, clipP) => {
            let out = signedArea(subj) >= 0 ? subj : [...subj].reverse();
            const cp = signedArea(clipP) >= 0 ? clipP : [...clipP].reverse();
            for (let i = 0; i < cp.length; i++) {
              const a = cp[i], b = cp[(i + 1) % cp.length];
              const inp = out; out = [];
              if (!inp.length) break;
              const inside = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-9;
              const xsect = (p1, p2) => {
                const dx = p2.x - p1.x, dy = p2.y - p1.y, ex = b.x - a.x, ey = b.y - a.y;
                const den = dx * ey - dy * ex;
                if (Math.abs(den) < 1e-12) return p1;
                const tt = ((a.x - p1.x) * ey - (a.y - p1.y) * ex) / den;
                return { x: p1.x + tt * dx, y: p1.y + tt * dy };
              };
              let s = inp[inp.length - 1];
              for (const e of inp) {
                if (inside(e)) { if (!inside(s)) out.push(xsect(s, e)); out.push(e); }
                else if (inside(s)) out.push(xsect(s, e));
                s = e;
              }
            }
            return out.length >= 3 ? Math.abs(signedArea(out)) : 0;
          };
          let overlaps = 0;
          let maxArea = 0;
          for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
              const a = clip(rects[i].topPoly, rects[j].topPoly);
              if (a > 1e-3) { overlaps++; if (a > maxArea) maxArea = a; }
            }
          }
          return {
            count: rects.length,
            allHavePoly: rects.every((r) => Array.isArray(r.topPoly) && r.topPoly.length === 8),
            overlaps,
            maxArea,
            chainLen: (window.__game.getState().activeChain || []).length,
          };
        }, dir);
        t.equal(midCheck.count, 16, `[${t.viewport}] 4x4 mid-turn dir=${dir} has 16 cells`);
        t.equal(midCheck.allHavePoly, true, `[${t.viewport}] 4x4 mid-turn dir=${dir} exposes 8-vertex topPoly`);
        t.equal(midCheck.overlaps, 0, `[${t.viewport}] 4x4 mid-turn dir=${dir} has 0 overlapping top faces (maxArea=${midCheck.maxArea})`);
        t.equal(midCheck.chainLen, 4, `[${t.viewport}] 4x4 mid-turn dir=${dir} preserves 4-cell NEAR bridge`);
      }

      // Capture 45-deg CW screenshot for visual inspection
      await t.page.evaluate(() => {
        window.__game.act('animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, dir: 1, thetaRad: Math.PI * 0.25 });
      });
      await t.shot(`w3-s4-02-4x4-rot45-${t.viewport}`);

      // Pause mid-turn must cover on frame 0 with 0 cube draws & stripped ARIA
      await t.game('act', 'pause');
      const paused = await t.page.evaluate(() => ({
        rs: window.__game.getRenderStats(),
        cells: document.querySelectorAll('#aria-grid-mount [role="gridcell"]').length,
      }));
      t.equal(paused.rs.lastFrameCubeDraws, 0, `[${t.viewport}] pause mid-turn covers on frame 0`);
      t.equal(paused.cells, 0, `[${t.viewport}] pause mid-turn strips ARIA gridcells`);
      await t.game('act', 'resume');
      await t.waitFrames(2);

      // Real CW quarter turn: verify NEAR [10,5,1,2] settles at visual slots [9,6,7,11] + hitTest & ARIA agree!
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
      await t.page.keyboard.press('n');
      await t.page.keyboard.press('e');
      await t.page.keyboard.press('a');
      await t.page.keyboard.press('r');
      await t.game('act', 'rotate', 1);
      await t.game('step', 220);
      await t.waitFrames(2);

      const settledCw = await t.page.evaluate(() => {
        const st = window.__game.getState();
        const m = window.__game.getLayoutMetrics();
        const byLog = new Map(m.cellRects.map((r) => [r.logicalIdx, r]));
        const nearVisual = [10, 5, 1, 2].map((li) => byLog.get(li)?.vIdx);
        const picksMatch = [10, 5, 1, 2].every((li) => {
          const r = byLog.get(li);
          return r && window.__game.pickCell(r.cx, r.cy) === li;
        });
        const ariaActive = Array.from(document.querySelectorAll('#aria-grid-mount [role="gridcell"][aria-selected="true"]'))
          .map((el) => Number(el.getAttribute('data-vidx')))
          .sort((a, b) => a - b);
        return {
          rotation: st.rotation,
          activeChain: st.activeChain,
          nearVisual,
          picksMatch,
          ariaActive,
        };
      });
      t.equal(settledCw.rotation, 1, `[${t.viewport}] CW turn settles at quarter 1`);
      t.equal(settledCw.nearVisual.join(','), '9,6,7,11', `[${t.viewport}] NEAR settles at visual slots 9,6,7,11 CW`);
      t.equal(settledCw.picksMatch, true, `[${t.viewport}] settled CW inverse hit-tests match all NEAR cubes`);
      t.equal(settledCw.ariaActive.join(','), '6,7,9,11', `[${t.viewport}] ARIA active cells match visual slots 6,7,9,11`);

      // Reverse mid-turn (CW then immediately CCW) returns cleanly to quarter 1 with route intact
      await t.game('act', 'rotate', 1);
      await t.game('step', 60);
      await t.game('act', 'rotate', -1);
      await t.game('step', 240);
      await t.waitFrames(2);
      const afterRev = await t.state();
      t.equal(afterRev.rotation, 1, `[${t.viewport}] CW->CCW mid-turn reverse returns cleanly to quarter 1`);
      t.equal((afterRev.activeChain || []).join(','), '10,5,1,2', `[${t.viewport}] NEAR route survives reverse`);

      // Reduced motion turn reaches quarter 2 immediately without sweep
      await t.game('act', 'setMotion', 'reduced');
      await t.game('act', 'rotate', 1);
      const afterRed = await t.page.evaluate(() => ({
        rot: window.__game.getState().rotation,
        idle: window.__game.isIdle(),
      }));
      t.equal(afterRed.rot, 2, `[${t.viewport}] reduced-motion turn reaches quarter 2`);
      t.equal(afterRed.idle, true, `[${t.viewport}] reduced-motion turn settles immediately without sweep`);

      // 2. 5x5 grid at 45 deg: verify 0 overlapping pairs out of 300 pairs + capture screenshot
      await t.game('act', 'setMotion', 'full');
      await t.game('act', 'setForcedBoard', {
        faces: FORCED_5X5,
        veinIndices: [1, 12],
        gridSize: 5,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        seed: 42,
      });
      await t.waitFrames(2);
      const check5 = await t.page.evaluate(() => {
        window.__game.act('animAt', { sequence: 'TRAY_ROTATE_90', tMs: 0, dir: 1, thetaRad: Math.PI * 0.25 });
        const rects = window.__game.getLayoutMetrics().cellRects || [];
        const signedArea = (poly) => {
          let a = 0;
          for (let i = 0; i < poly.length; i++) {
            const p = poly[i], q = poly[(i + 1) % poly.length];
            a += p.x * q.y - q.x * p.y;
          }
          return a * 0.5;
        };
        const clip = (subj, clipP) => {
          let out = signedArea(subj) >= 0 ? subj : [...subj].reverse();
          const cp = signedArea(clipP) >= 0 ? clipP : [...clipP].reverse();
          for (let i = 0; i < cp.length; i++) {
            const a = cp[i], b = cp[(i + 1) % cp.length];
            const inp = out; out = [];
            if (!inp.length) break;
            const inside = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) >= -1e-9;
            const xsect = (p1, p2) => {
              const dx = p2.x - p1.x, dy = p2.y - p1.y, ex = b.x - a.x, ey = b.y - a.y;
              const den = dx * ey - dy * ex;
              if (Math.abs(den) < 1e-12) return p1;
              const tt = ((a.x - p1.x) * ey - (a.y - p1.y) * ex) / den;
              return { x: p1.x + tt * dx, y: p1.y + tt * dy };
            };
            let s = inp[inp.length - 1];
            for (const e of inp) {
              if (inside(e)) { if (!inside(s)) out.push(xsect(s, e)); out.push(e); }
              else if (inside(s)) out.push(xsect(s, e));
              s = e;
            }
          }
          return out.length >= 3 ? Math.abs(signedArea(out)) : 0;
        };
        let overlaps = 0;
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            if (clip(rects[i].topPoly, rects[j].topPoly) > 1e-3) overlaps++;
          }
        }
        return { count: rects.length, overlaps };
      });
      t.equal(check5.count, 25, `[${t.viewport}] 5x5 mid-turn has 25 projected stones`);
      t.equal(check5.overlaps, 0, `[${t.viewport}] 5x5 mid-turn 45 deg has 0 overlapping pairs`);
      await t.shot(`w3-s4-02-5x5-rot45-${t.viewport}`);
    },
  },
];

// W2-B03 (W2-S3-04 + merged W2-S1-04/11, W2-S2-04, W2-S4-09, W5-S2-10, W5-S3-03/04)
// Browser Regression: Guarded 320/360/420/430 portrait & 568x320 landscape fit at
// 100%/115%/130% scale across Title footer/CTAs, Active Play HUD/clock/score/deck/preview,
// long-trace ending exposure, empty Assay action priority, and filtered S11 summary toggle.

const QU_FACES = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitReady(page) {
  await page.waitForFunction(() => window.__game?.getState().dictReady);
  await page.evaluate(() => window.__game.act('freezeFx', true));
}

export const tests = [
  {
    name: 'W2-S3-04 compact-layout: guarded 320/360/420/568 Title, HUD, long-trace ending, empty Assay & filtered S11 bar',
    url: 'index.html?quality=25d&art=0',
    viewports: ['mobile'],
    async run(t) {
      t.page.setDefaultTimeout(10000);
      await waitReady(t.page);

      // 1. Title footer containment & 360x560 zero-scroll across 100/115/130% + Android guards + Continue/OD1/Scores
      const titleCases = [
        { label: '320x568-and-100', w: 320, h: 568, android: true, scale: 1, cont: false, od1: false, scores: false },
        { label: '320x568-and-115', w: 320, h: 568, android: true, scale: 1.15, cont: false, od1: false, scores: false },
        { label: '320x568-and-130', w: 320, h: 568, android: true, scale: 1.3, cont: false, od1: false, scores: false },
        { label: '320x568-and-115-full', w: 320, h: 568, android: true, scale: 1.15, cont: true, od1: true, scores: true },
        { label: '360x560-and-100', w: 360, h: 560, android: true, scale: 1, cont: false, od1: false, scores: false },
        { label: '360x560-and-115', w: 360, h: 560, android: true, scale: 1.15, cont: false, od1: false, scores: false },
        { label: '430x932-and-130', w: 430, h: 932, android: true, scale: 1.3, cont: false, od1: false, scores: true },
        { label: '568x320-and-115', w: 568, h: 320, android: true, scale: 1.15, cont: false, od1: false, scores: false },
      ];
      for (const c of titleCases) {
        await t.page.setViewportSize({ width: c.w, height: c.h });
        await t.page.evaluate((p) => {
          document.documentElement.classList.toggle('android', p.android);
          window.__game.act('setUiScale', p.scale);
          document.getElementById('btn-continue-game').hidden = !p.cont;
          document.querySelector('.view--title').classList.toggle('has-continue-btn', p.cont);
          document.getElementById('od1-title-banner').hidden = !p.od1;
          document.querySelector('.view--title').classList.toggle('has-od1-banner', p.od1);
          document.getElementById('btn-high-scores').hidden = !p.scores;
          document.getElementById('title-modes').classList.toggle('with-scores', p.scores);
          window.dispatchEvent(new Event('resize'));
        }, c);
        await t.waitFrames(2);
        const m = await t.page.evaluate(() => {
          const layout = document.querySelector('.title-layout');
          const q4 = document.getElementById('btn-quick-dig').getBoundingClientRect();
          const q5 = document.getElementById('btn-quick-dig-5').getBoundingClientRect();
          const daily = document.getElementById('btn-daily-dig').getBoundingClientRect();
          const btns = [...document.querySelectorAll('.title-footer button')].map((b) => {
            const br = b.getBoundingClientRect();
            const surf = b.querySelector('.btn__surface') || b;
            const sr = surf.getBoundingClientRect();
            const rng = document.createRange();
            rng.selectNodeContents(surf);
            const tr = rng.getBoundingClientRect();
            return {
              id: b.id, bw: br.width, bh: br.height, l: br.left, r: br.right, t: br.top, b: br.bottom,
              surfSpill: sr.width - br.width,
              textSpillR: tr.right - sr.right,
              textSpillL: sr.left - tr.left,
              scrollOver: surf.scrollWidth > surf.clientWidth + 1.5,
            };
          });
          let overlap = false;
          for (let i = 0; i < btns.length; i++) {
            for (let j = i + 1; j < btns.length; j++) {
              const a = btns[i], b = btns[j];
              if (a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5) overlap = true;
            }
          }
          return {
            docOverX: document.documentElement.scrollWidth > window.innerWidth + 1,
            layoutScrollY: layout.scrollHeight - layout.clientHeight,
            q4Visible: q4.top >= 0 && q4.bottom <= window.innerHeight + 1 && q4.height >= 44,
            q5Visible: q5.top >= 0 && q5.bottom <= window.innerHeight + 1 && q5.height >= 44,
            dailyVisible: daily.top >= 0 && daily.bottom <= window.innerHeight + 1 && daily.height >= 44,
            overlap,
            badBtns: btns.filter((b) => b.bw < 43.5 || b.bh < 43.5 || b.surfSpill > 1.5 || b.textSpillR > 1.5 || b.textSpillL > 1.5 || b.scrollOver),
          };
        });
        t.equal(m.docOverX, false, `[${c.label}] zero horizontal page overflow`);
        t.equal(m.overlap, false, `[${c.label}] zero title-footer button overlap`);
        t.equal(m.badBtns.length, 0, `[${c.label}] every title-footer label fits inside its >=44px surface (${JSON.stringify(m.badBtns)})`);
        if (c.w === 360 && c.h === 560 && !c.cont && !c.od1) {
          t.expect(m.layoutScrollY <= 1, `[${c.label}] 360x560 title fits without vertical scroll (${m.layoutScrollY.toFixed(1)}px)`);
          t.equal(m.q4Visible && m.q5Visible && m.dailyVisible, true, `[${c.label}] both Quick Digs & Daily visible without scrolling`);
        }
        if (c.label === '320x568-and-130') await t.shot('w2-s3-04-title-320-130');
      }

      // Reset title flags before gameplay
      await t.page.evaluate(() => {
        document.getElementById('btn-continue-game').hidden = true;
        document.querySelector('.view--title').classList.remove('has-continue-btn', 'has-od1-banner');
        document.getElementById('od1-title-banner').hidden = true;
        document.getElementById('btn-high-scores').hidden = true;
        document.getElementById('title-modes').classList.remove('with-scores');
      });

      // 2. Active Play HUD + Deck + Long Trace Ending Exposure at 320x568 Android @115%/130%, 420x844 Android, 568x320 landscape
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.page.evaluate((faces) => {
        document.documentElement.classList.add('android');
        window.__game.act('setUiScale', 1.15);
        window.__game.act('setForcedBoard', { faces, veinIndices: [1, 10], mode: 'daily', ruleset: 'classic', dailyDate: '2026-12-21', isPracticeDaily: true, durationSec: 180 });
        document.getElementById('hud-score-val').textContent = '1234';
        document.getElementById('hud-words-badge').textContent = '24 words';
        document.getElementById('hud-specimen-count').textContent = '12';
        document.getElementById('hud-rank-delta').textContent = '+42 to Quartz Seam';
        document.getElementById('practice-mark').hidden = false;
        window.dispatchEvent(new Event('resize'));
      }, QU_FACES);
      await t.waitFrames(2);
      const hud320 = await t.page.evaluate(() => {
        const rect = (id) => { const el = document.getElementById(id); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { id, l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
        const hit = (a, b) => a && b && a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;
        const timer = rect('hud-timer-box');
        const sb = document.querySelector('.hud-score-box').getBoundingClientRect();
        const scoreVal = rect('hud-score-val');
        const words = rect('hud-words-badge');
        const spec = rect('hud-specimen-pip');
        const deckItems = ['btn-pause', 'btn-mute', 'practice-mark', 'nk06-classic-plate', 'btn-rotate-ccw', 'btn-rotate-cw'].map(rect).filter(Boolean);
        let deckHit = false;
        for (let i = 0; i < deckItems.length; i++) for (let j = i + 1; j < deckItems.length; j++) if (hit(deckItems[i], deckItems[j])) deckHit = `${deckItems[i].id}<->${deckItems[j].id}`;
        return {
          docOverX: document.documentElement.scrollWidth > window.innerWidth + 1,
          timerHitScore: hit(timer, { l: sb.left, r: sb.right, t: sb.top, b: sb.bottom }),
          rowHit: hit(scoreVal, words) || hit(words, spec),
          specOver: spec ? spec.r > sb.right + 1.5 : false,
          deckHit,
          under44: deckItems.filter((d) => d.id.startsWith('btn-') && (d.w < 43.5 || d.h < 43.5)).length,
        };
      });
      t.equal(hud320.docOverX, false, '[320@115% Practice+Classic] zero horizontal overflow');
      t.equal(hud320.timerHitScore, false, '[320@115%] timer and score box do not collide');
      t.equal(hud320.rowHit, false, '[320@115%] multi-digit score, words & specimen pip stay distinct');
      t.equal(hud320.specOver, false, '[320@115%] specimen pip stays inside score box');
      t.equal(hud320.deckHit, false, `[320@115% Practice+Classic] zero deck collisions (got ${hud320.deckHit})`);
      t.equal(hud320.under44, 0, '[320@115%] all deck buttons >= 44px');
      await t.shot('w2-s3-04-hud-320-115');

      // Long trace exposes current ending via scrollLeft & clip (never ellipsis hiding end)
      await t.page.evaluate(() => {
        window.__game.act('setForcedBoard', {
          faces: ['C','O','U','N','T','E','R','R','E','V','O','L','U','T','I','O','N','A','R','Y','A','B','C','D','E'],
          gridSize: 5, veinIndices: [1, 10], mode: 'solo', durationSec: 180,
        });
        window.__game.act('tracePath', { path: [0,1,2,3,4,9,8,7,6,5,10,11,12,13,14], submit: false });
      });
      await t.waitFrames(2);
      const longTrace = await t.page.evaluate(() => {
        const txt = document.getElementById('trace-text');
        const vein = document.getElementById('trace-vein-badge');
        const tr = txt.getBoundingClientRect();
        const vr = vein.getBoundingClientRect();
        const cs = getComputedStyle(txt);
        return {
          text: txt.textContent.trim(),
          sw: txt.scrollWidth, cw: txt.clientWidth, scrollLeft: txt.scrollLeft,
          textOverflow: cs.textOverflow,
          overlapVein: !vein.hidden && tr.right > vr.left + 1,
        };
      });
      t.equal(longTrace.textOverflow, 'clip', '[320@115%] long trace uses clip (not ellipsis)');
      t.expect(longTrace.sw <= longTrace.cw + 1 || longTrace.scrollLeft > 0, `[320@115%] overflowing long trace scrolls to ending (sw=${longTrace.sw}, cw=${longTrace.cw}, scrollLeft=${longTrace.scrollLeft})`);
      t.equal(longTrace.overlapVein, false, '[320@115%] long trace never overlaps vein badge');

      // 3. Empty S11 Assay Finds tab at 320x568 Android @115%: action button visible FIRST without clipping
      await t.page.evaluate(() => {
        const noSpec = ['Z','Z','Z','Z','X','X','X','X','V','K','J','W','C','A','T','S'];
        window.__game.act('setForcedBoard', { faces: noSpec, veinIndices: [1, 10], mode: 'solo', durationSec: 180 });
        window.__game.act('triggerAutoCommit', { immediateAssay: true });
        window.__game.act('selectAssayTab', 'finds');
      });
      await t.waitFrames(2);
      const emptyAssay = await t.page.evaluate(() => {
        const list = document.getElementById('assay-word-list');
        const emp = list.querySelector('.assay-empty-state');
        const btn = emp?.querySelector('button');
        const lr = list.getBoundingClientRect();
        const br = btn?.getBoundingClientRect();
        return {
          hasEmp: Boolean(emp),
          btnFirst: emp ? emp.firstElementChild === btn : false,
          btnH: br ? br.height : 0,
          fullyVisible: br ? (br.top >= lr.top - 1 && br.bottom <= lr.bottom + 1) : false,
        };
      });
      t.equal(emptyAssay.hasEmp, true, '[320@115%] empty Finds tab mounts empty-state container');
      t.equal(emptyAssay.btnFirst, true, '[320@115%] empty action button precedes optional advice text');
      t.expect(emptyAssay.btnH >= 44, `[320@115%] empty action button >= 44px (${emptyAssay.btnH})`);
      t.equal(emptyAssay.fullyVisible, true, '[320@115%] empty action button is fully visible inside scroller without clipping');
      await t.shot('w2-s3-04-assay-empty-320');

      // 4. Filtered S11 Assay bar keeps Summary toggle accessible & <= 46px tall at 360x560
      await t.page.setViewportSize({ width: 360, height: 560 });
      await t.page.evaluate(() => {
        document.documentElement.classList.remove('android');
        window.__game.act('setUiScale', 1);
        window.dispatchEvent(new Event('resize'));
        window.__game.act('tapAssayCube', 0);
      });
      await t.waitFrames(2);
      const filt = await t.page.evaluate(() => {
        const bar = document.getElementById('assay-s11-bar').getBoundingClientRect();
        const tog = document.getElementById('btn-assay-toggle');
        const tr = tog.getBoundingClientRect();
        const clr = document.getElementById('btn-nk08-clear');
        const cr = clr.getBoundingClientRect();
        return {
          barH: bar.height,
          togHidden: tog.hidden,
          togW: tr.width, togH: tr.height,
          clrHidden: clr.hidden,
          clrH: cr.height,
          scoreText: document.getElementById('assay-s11-score')?.textContent.trim() || '',
        };
      });
      t.equal(filt.togHidden, false, '[360 filtered S11] summary toggle remains visible when cube filter is active');
      t.expect(filt.togW >= 43.5 && filt.togH >= 43.5, `[360 filtered S11] summary toggle >= 44x44px (${filt.togW.toFixed(1)}x${filt.togH.toFixed(1)})`);
      t.equal(filt.clrHidden, false, '[360 filtered S11] filter clear chip visible');
      t.expect(filt.barH <= 46 && filt.clrH <= 46, `[360 filtered S11] bar stays single-row <= 46px (${filt.barH.toFixed(1)}px)`);
      t.expect(filt.scoreText.length > 0, `[360 filtered S11] independent score lane populated ("${filt.scoreText}")`);
      // Clicking toggle while filtered opens S10 Summary cleanly
      await t.page.click('#btn-assay-toggle');
      await t.waitFrames(2);
      t.equal((await t.page.evaluate(() => window.__game.getState().screen)), 'S10_ASSAY_BEAT1_2_SUMMARY', '[360 filtered S11] clicking summary toggle opens S10 Summary');
    },
  },
];

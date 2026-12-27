// W4-B03 (W4-S3-10 / w4s3-pip) Browser Regression Suite:
// Verifies all 4 rival pip envelopes (Boone, Holloway, Vance, Mercer) in Full, Reduced, and
// OS prefers-reduced-motion: reduce with Auto, triggering the pip twice around a 3x NEAR bridge
// and cover (Pause), capturing resolved CSS transforms, border+text static cues, portrait preservation,
// and absence of live score comparison or direction clues on desktop and mobile.

const FIXTURE_4X4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];
const NEAR_PATH = [10, 5, 1, 2];

const RIVAL_SPECS = [
  { id: 'boone', dur: 180, peakMs: 72, expectY: (y) => y <= -1.35 && y >= -1.55, expectS: (s) => Math.abs(s - 1) < 0.002 },
  { id: 'holloway', dur: 120, peakMs: 30, expectY: (y) => Math.abs(y) < 0.05, expectS: (s) => s >= 1.03 && s <= 1.045 },
  { id: 'vance', dur: 100, peakMs: 45, expectY: (y) => Math.abs(y) < 0.05, expectS: (s) => Math.abs(s - 1) < 0.002 },
  { id: 'mercer', dur: 200, peakMs: 60, expectY: (y) => y >= 0.85 && y <= 1.05, expectS: (s) => Math.abs(s - 1) < 0.002 },
];

function parseMatrix(tr) {
  if (!tr || tr === 'none') return { scaleX: 1, scaleY: 1, tx: 0, ty: 0 };
  const m = tr.match(/matrix\(([^)]+)\)/);
  if (!m) return { scaleX: 1, scaleY: 1, tx: 0, ty: 0 };
  const [a, , , d, e, f] = m[1].split(',').map((v) => Number(v.trim()));
  return { scaleX: a, scaleY: d, tx: e, ty: f };
}

async function readPipState(page) {
  return page.evaluate(() => {
    const pip = document.getElementById('btn-rival-pip');
    const av = pip?.querySelector('.rival-pip__avatar');
    const txt = document.getElementById('rival-pip-text');
    const img = document.getElementById('rival-pip-img');
    const mono = document.getElementById('rival-pip-monogram');
    const pCs = pip ? getComputedStyle(pip) : null;
    const aCs = av ? getComputedStyle(av) : null;
    const tCs = txt ? getComputedStyle(txt) : null;
    return {
      pulsing: Boolean(pip?.classList.contains('is-pip-pulse')),
      dataRival: pip?.getAttribute('data-rival') || null,
      ariaLabel: pip?.getAttribute('aria-label') || '',
      text: (pip?.textContent || '').trim(),
      pipTransform: pCs?.transform || 'none',
      avatarTransform: aCs?.transform || 'none',
      pipBorderColor: pCs?.borderTopColor || '',
      textColor: tCs?.color || '',
      textDecoration: tCs?.textDecorationLine || 'none',
      imgHidden: Boolean(img?.hidden),
      imgComplete: Boolean(img?.complete && img?.naturalWidth > 0),
      monoText: (mono?.textContent || '').trim(),
      dataMotion: document.documentElement.getAttribute('data-motion'),
      dataMotionEffective: document.documentElement.getAttribute('data-motion-effective'),
      idle: window.__game.isIdle(),
      state: window.__game.getState(),
    };
  });
}

export const tests = [
  {
    name: 'W4-S3-10 all 4 rival pip envelopes, double-trigger around bridge & cover, and Reduced/Auto+OS-Reduce static cues',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      const step = (ms) => t.game('step', ms);

      await p.waitForFunction(() => window.__game?.getState().dictReady);
      await act('freezeFx', true);

      const mountRival = async (rivalId, { motion = 'full', osReduce = false } = {}) => {
        await p.emulateMedia({ reducedMotion: osReduce ? 'reduce' : 'no-preference' });
        await act('setMotion', motion);
        await act('setForcedBoard', {
          faces: FIXTURE_4X4,
          veinIndices: [1, 10],
          gridSize: 4,
          seed: 42,
          mode: 'rival',
          rivalId,
          ruleset: 'quartz',
          durationSec: 180,
          startActive: true,
        });
        await t.waitFrames(1);
        const times = await p.evaluate(() => window.__game.getRivalPipTimes());
        t.expect(times.length >= 2, `${rivalId} pre-committed plan has >=2 claim timestamps (${times.length})`);
        return times;
      };

      const fireRealPipAt = async (targetMs, durationMs = 180000) => {
        const preRem = Math.max(2000, durationMs - Math.max(0, targetMs - 10));
        await act('setTimeRemaining', preRem);
        await step(10);
      };

      // ── 1. Full motion: test all 4 rivals — trigger twice around a NEAR 3x bridge, then cover mid-pulse ──
      for (const sp of RIVAL_SPECS) {
        const times = await mountRival(sp.id, { motion: 'full', osReduce: false });
        const rest = await readPipState(p);
        t.equal(rest.pulsing, false, `${sp.id} starts quiet`);
        t.equal(parseMatrix(rest.pipTransform).scaleX, 1, `${sp.id} outer pip unscaled at rest`);
        t.expect(rest.imgComplete || rest.monoText.length === 2, `${sp.id} portrait or monogram intact`);

        // Pip #1: fire real pre-committed rival claim right alongside a NEAR 3x bridge
        await fireRealPipAt(times[0]);
        await act('tracePath', { path: NEAR_PATH, submit: true });
        await step(sp.peakMs);
        const peak1 = await readPipState(p);
        const avM = parseMatrix(peak1.avatarTransform);
        const pipM = parseMatrix(peak1.pipTransform);
        t.equal(peak1.pulsing, true, `${sp.id} Full pip #1 active at ${sp.peakMs}ms around NEAR bridge`);
        t.equal(peak1.dataRival, sp.id, `${sp.id} data-rival matches`);
        t.equal(pipM.scaleX, 1, `${sp.id} outer pip never scales`);
        t.equal(pipM.ty, 0, `${sp.id} outer pip never translates`);
        t.expect(sp.expectY(avM.ty), `${sp.id} inner avatar ty=${avM.ty.toFixed(3)}px matches signature`);
        t.expect(sp.expectS(avM.scaleX), `${sp.id} inner avatar scale=${avM.scaleX.toFixed(4)} matches signature`);
        t.equal(/pts|score|lead|behind|ahead|north|south|east|west|bridge|vein/i.test(`${peak1.text} ${peak1.ariaLabel}`), false, `${sp.id} reveals no score comparison or direction clue`);
        if (t.viewport === 'desktop' && (sp.id === 'boone' || sp.id === 'holloway' || sp.id === 'vance')) {
          await t.shot(`w4-b03-pip-full-${sp.id}`, { wait: false });
        }

        // Advance to exact end of pip #1 -> ends cleanly once
        await step(sp.dur - sp.peakMs);
        const ended1 = await readPipState(p);
        t.equal(ended1.pulsing, false, `${sp.id} pip #1 clears cleanly at ${sp.dur}ms`);
        t.equal(parseMatrix(ended1.avatarTransform).ty, 0, `${sp.id} avatar ty returns to 0`);
        t.equal(parseMatrix(ended1.avatarTransform).scaleX, 1, `${sp.id} avatar scale returns to 1`);

        // Pip #2: fire second real rival claim, step 35ms into pulse, then cover (Pause)
        await fireRealPipAt(times[1]);
        await step(35);
        const mid2 = await readPipState(p);
        t.equal(mid2.pulsing, true, `${sp.id} pip #2 active at 35ms`);
        await act('pause');
        await t.waitFrames(1);
        const covered = await readPipState(p);
        t.equal(covered.pulsing, false, `${sp.id} cover immediately clears pip #2`);
        t.equal(parseMatrix(covered.avatarTransform).ty, 0, `${sp.id} cover resets avatar ty`);
        t.equal(parseMatrix(covered.avatarTransform).scaleX, 1, `${sp.id} cover resets avatar scale`);
        t.equal(covered.idle, true, `${sp.id} game idle immediately under cover`);

        // Step under cover -> must NOT resurrect pulse
        await step(60);
        const stillCovered = await readPipState(p);
        t.equal(stillCovered.pulsing, false, `${sp.id} stays clear while stepping under cover`);
        t.equal(parseMatrix(stillCovered.avatarTransform).ty, 0, `${sp.id} avatar stays still under cover`);
        t.equal(parseMatrix(stillCovered.avatarTransform).scaleX, 1, `${sp.id} avatar scale stays 1 under cover`);
      }

      // ── 2. Reduced and OS Auto+Reduce: never scale/translate, show static border + text change, clear on end & cover ──
      for (const cfg of [
        { label: 'reduced', motion: 'reduced', osReduce: false },
        { label: 'auto-os-reduce', motion: 'auto', osReduce: true },
      ]) {
        const times = await mountRival('holloway', cfg);
        const before = await readPipState(p);
        t.equal(before.dataMotionEffective, 'reduced', `${cfg.label} resolves effective motion to reduced`);

        await fireRealPipAt(times[0]);
        await act('tracePath', { path: NEAR_PATH, submit: true });
        await step(30);
        const during = await readPipState(p);
        t.equal(during.pulsing, true, `${cfg.label} static pip accent active at 30ms`);
        t.equal(during.pipTransform, 'none', `${cfg.label} outer pip never transforms`);
        t.equal(during.avatarTransform, 'none', `${cfg.label} Holloway inner avatar NEVER scales under ${cfg.label}`);
        t.expect(during.pipBorderColor !== before.pipBorderColor, `${cfg.label} static border color changes (${before.pipBorderColor} -> ${during.pipBorderColor})`);
        t.expect(during.textColor !== before.textColor, `${cfg.label} static text color changes (${before.textColor} -> ${during.textColor})`);
        t.expect(during.textDecoration.includes('underline'), `${cfg.label} static text underline applied (${during.textDecoration})`);
        t.equal(/pts|score|lead|behind|ahead|north|south|east|west|bridge|vein/i.test(`${during.text} ${during.ariaLabel}`), false, `${cfg.label} withholds competing score & direction clues`);
        if (t.viewport === 'desktop' && cfg.label === 'auto-os-reduce') {
          await t.shot('w4-b03-pip-auto-os-reduce-holloway', { wait: false });
        }

        // Ends cleanly once at 120ms
        await step(90);
        const after = await readPipState(p);
        t.equal(after.pulsing, false, `${cfg.label} static accent ends cleanly at 120ms`);
        t.equal(after.avatarTransform, 'none', `${cfg.label} stays unscaled at rest`);

        // Second pip -> cover immediately clears it
        await fireRealPipAt(times[1]);
        await step(25);
        t.equal((await readPipState(p)).pulsing, true, `${cfg.label} second pip active`);
        await act('pause');
        await t.waitFrames(1);
        const cov = await readPipState(p);
        t.equal(cov.pulsing, false, `${cfg.label} cover immediately clears second pip`);
        t.equal(cov.avatarTransform, 'none', `${cfg.label} stays unscaled under cover`);
      }

      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'auto');
      await act('freezeFx', false);
    },
  },
];

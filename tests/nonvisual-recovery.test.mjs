// W3-B03 (W4-P-N04 + merged W5-S5-04 / w4p-nonvisual-recovery & qs-veil-speech)
// Lean Chromium Playwright Verification Suite (?quality=25d&art=0).
// Verifies muted+reduced and sounded controls on desktop & mobile (100% & 115% scale):
//   1. Duplicate QUARTZ, too-short, invalid, P + impossible B (visible non-color dashed pill +
//      "✕ B" badge, 0px glyph/badge overlap even alongside ◇ 2x at 360x560 @ 115%, accessible label
//      & bounded polite refusal), I-N-E + Enter -> 28 once, +130ms pause -> 0 late speech.
//   2. qs-veil-speech: +110ms cover cancels pending QUARTZ across pause, hide, expiry, restart
//      and overlays (Word Check, Settings, Relaxed Confirm); PINX+E+Enter banks PINE once;
//      #btn-rival-pip carries role="status" + aria-live="off" and Rival speech stays on 10s budget.

const FIXTURE_4X4 = [
  'Qu', 'A', 'R', 'T',
  'S',  'E', 'Z', 'O',
  'P',  'I', 'N', 'E',
  'C',  'L', 'A', 'S',
];

async function waitDictReady(t) {
  await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady), null, { timeout: 10000 });
}

async function stepMs(t, totalMs, chunkMs = 50) {
  let rem = totalMs;
  while (rem > 0) {
    const dt = Math.min(rem, chunkMs);
    await t.game('step', dt);
    rem -= dt;
  }
}

export const tests = [
  {
    name: 'W4-P-N04 (w4p-nonvisual-recovery): muted+reduced & sounded mismatch cue, 0px overlap at 100%/115%, refusals, PINE=28 & +130ms pause cover',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      await waitDictReady(t);
      await act('freezeFx', true);

      // Install MutationObserver on live regions
      await p.evaluate(() => {
        window.__liveLog = [];
        for (const [id, region] of [['sr-live-polite', 'polite'], ['sr-live-assertive', 'assertive']]) {
          const el = document.getElementById(id);
          const obs = new MutationObserver(() => {
            window.__liveLog.push({ tMs: Math.round(performance.now()), region, text: el.textContent || '' });
          });
          obs.observe(el, { childList: true, characterData: true, subtree: true });
        }
      });

      const readDom = () => p.evaluate(() => {
        const pill = document.getElementById('trace-pill');
        const textEl = document.getElementById('trace-text');
        const veinEl = document.getElementById('trace-vein-badge');
        const tabEl = document.getElementById('trace-tab-badge');
        const resEl = document.getElementById('trace-result-badge');
        const btn = document.getElementById('btn-trace-preview');
        const cs = pill ? getComputedStyle(pill) : null;
        let textRangeRight = 0;
        if (textEl && textEl.firstChild) {
          const rng = document.createRange();
          rng.selectNodeContents(textEl.firstChild);
          textRangeRight = rng.getBoundingClientRect().right;
        }
        const rect = (el) => (el && !el.hidden ? el.getBoundingClientRect() : null);
        const vr = rect(veinEl);
        const rr = rect(resEl);
        const tr = rect(tabEl);
        const pr = pill ? pill.getBoundingClientRect() : null;
        return {
          polite: document.getElementById('sr-live-polite')?.textContent || '',
          assertive: document.getElementById('sr-live-assertive')?.textContent || '',
          phase: pill?.getAttribute('data-phase') || '',
          mismatchAttr: pill?.getAttribute('data-mismatch') || null,
          isMismatch: Boolean(pill?.classList.contains('is-mismatch')),
          borderStyle: cs?.borderTopStyle || '',
          text: textEl?.textContent || '',
          veinHidden: Boolean(veinEl?.hidden),
          veinText: veinEl?.textContent || '',
          tabHidden: Boolean(tabEl?.hidden),
          resultHidden: Boolean(resEl?.hidden),
          resultText: resEl?.textContent || '',
          resultHasMismatchCls: Boolean(resEl?.classList.contains('micro-badge--mismatch')),
          ariaLabel: btn?.getAttribute('aria-label') || '',
          textRangeRight,
          veinRect: vr ? { left: vr.left, right: vr.right } : null,
          resRect: rr ? { left: rr.left, right: rr.right } : null,
          tabRect: tr ? { left: tr.left, right: tr.right } : null,
          pillRect: pr ? { left: pr.left, right: pr.right } : null,
          logLen: window.__liveLog.length,
        };
      });
      const sliceLog = (from) => p.evaluate((i) => window.__liveLog.slice(i), from);

      // Run muted + reduced primary path
      await act('setMute', true);
      await act('setMotion', 'reduced');
      await act('setForcedBoard', { faces: FIXTURE_4X4, veinIndices: [1, 10], mode: 'solo', ruleset: 'quartz', durationSec: 180, seed: 42 });

      // 1. Claim QUARTZ twice
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ = 19
      await stepMs(t, 500, 100);
      t.equal((await t.state()).score, 19, `[${t.viewport}] QUARTZ scores 19`);

      const dupMark = (await readDom()).logLen;
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // duplicate QUARTZ
      await t.waitFrames(1);
      const dupDom = await readDom();
      t.equal(dupDom.phase, 'reject', `[${t.viewport}] duplicate enters reject phase`);
      t.equal(dupDom.text, 'Already claimed', `[${t.viewport}] duplicate visible reason`);
      const dupPolite = (await sliceLog(dupMark)).filter((m) => m.region === 'polite' && m.text);
      t.equal(dupPolite.length, 1, `[${t.viewport}] duplicate writes 1 polite refusal`);
      t.expect(/already claimed/i.test(dupPolite[0].text), `[${t.viewport}] duplicate polite text ("${dupPolite[0].text}")`);
      await t.shot(`w3-b03-duplicate-refusal-${t.viewport}`, { wait: false });

      // 2. Too-short & invalid submissions
      const shortMark = (await readDom()).logLen;
      await act('tracePath', { path: [8], submit: true }); // P
      await t.waitFrames(1);
      t.equal((await readDom()).text, 'Need 3+ letters', `[${t.viewport}] too-short visible reason`);
      t.expect(/too short|need 3/i.test((await sliceLog(shortMark)).find((m) => m.region === 'polite' && m.text)?.text || ''), `[${t.viewport}] too-short polite reason`);

      const invMark = (await readDom()).logLen;
      await act('tracePath', { path: [0, 1, 6], submit: true }); // QUAZ
      await t.waitFrames(1);
      t.equal((await readDom()).text, 'Not in word list', `[${t.viewport}] invalid visible reason`);
      t.expect(/not in word list/i.test((await sliceLog(invMark)).find((m) => m.region === 'polite' && m.text)?.text || ''), `[${t.viewport}] invalid polite reason`);

      // 3. Type P then impossible B via real keyboard input -> non-color mismatch cue + 0px overlap + immediate polite refusal
      await stepMs(t, 450, 150);
      await p.keyboard.press('p');
      await t.waitFrames(1);
      const misMark = (await readDom()).logLen;
      await p.keyboard.press('b');
      await t.waitFrames(1);

      const misDom = await readDom();
      t.equal(misDom.text, 'P', `[${t.viewport}] P preserved after impossible B`);
      t.equal(misDom.phase, 'tracing', `[${t.viewport}] tracing phase preserved`);
      t.equal(misDom.mismatchAttr, 'B', `[${t.viewport}] data-mismatch="B"`);
      t.equal(misDom.isMismatch, true, `[${t.viewport}] .is-mismatch set`);
      t.equal(misDom.borderStyle, 'dashed', `[${t.viewport}] non-color dashed border active`);
      t.equal(misDom.resultHidden, false, `[${t.viewport}] mismatch micro-badge visible`);
      t.equal(misDom.resultText, '✕ B', `[${t.viewport}] mismatch micro-badge shows ✕ B`);
      t.equal(misDom.resultHasMismatchCls, true, `[${t.viewport}] micro-badge--mismatch applied`);
      t.expect(/P.*no adjacent B/i.test(misDom.ariaLabel), `[${t.viewport}] preview aria-label describes P + no adjacent B ("${misDom.ariaLabel}")`);
      t.expect(misDom.resRect && misDom.textRangeRight <= misDom.resRect.left + 0.5, `[${t.viewport}] 0px overlap between P and ✕ B`);
      const misPolite = (await sliceLog(misMark)).filter((m) => m.region === 'polite' && m.text);
      t.equal(misPolite.length, 1, `[${t.viewport}] immediate bounded polite refusal for B`);
      t.expect(/no adjacent B after P/i.test(misPolite[0].text), `[${t.viewport}] mismatch polite text ("${misPolite[0].text}")`);
      await t.shot(`w3-b03-mismatch-cue-${t.viewport}`, { wait: false });

      // Verify 0px overlap on PIN (hits Vein -> ◇ 2x) + impossible X at 115% scale too!
      await act('setUiScale', 1.15);
      await p.keyboard.press('i');
      await p.keyboard.press('n');
      await stepMs(t, 450, 150);
      await p.keyboard.press('x');
      await t.waitFrames(1);
      const pinxDom = await readDom();
      t.equal(pinxDom.text, 'PIN', `[${t.viewport}@115%] PIN preserved after X`);
      t.equal(pinxDom.veinHidden, false, `[${t.viewport}@115%] ◇ 2x vein badge stays visible`);
      t.equal(pinxDom.resultText, '✕ X', `[${t.viewport}@115%] ✕ X mismatch badge visible alongside ◇ 2x`);
      t.equal(pinxDom.tabHidden, true, `[${t.viewport}@115%] Tab badge hidden while ✕ X active`);
      t.expect(pinxDom.veinRect && pinxDom.resRect && pinxDom.veinRect.right <= pinxDom.resRect.left + 0.5, `[${t.viewport}@115%] 0px overlap between ◇ 2x and ✕ X`);
      t.expect(pinxDom.veinRect && pinxDom.textRangeRight <= pinxDom.veinRect.left + 0.5, `[${t.viewport}@115%] 0px overlap between PIN text and ◇ 2x`);

      // Finish E + Enter immediately (0ms lockout) -> PINE brings total to 28 once!
      await act('setUiScale', 1.0);
      await p.keyboard.press('e');
      await t.waitFrames(1);
      t.equal((await readDom()).isMismatch, false, `[${t.viewport}] valid next letter E clears mismatch cue`);
      await p.keyboard.press('Enter');
      await t.waitFrames(1);
      t.equal((await t.state()).score, 28, `[${t.viewport}] PINE brings score to 28 exactly once`);

      // 4. Pause at +130ms from PINE, advance 500ms -> 0 late polite writes under cover!
      await stepMs(t, 130, 65);
      const pauseMark = (await readDom()).logLen;
      await p.click('#btn-pause');
      await stepMs(t, 500, 100);
      await t.waitFrames(1);
      const pausedDom = await readDom();
      const pausePolite = (await sliceLog(pauseMark)).filter((m) => m.region === 'polite' && m.text);
      t.equal(pausedDom.polite, '', `[${t.viewport}] polite region empty after 500ms under pause`);
      t.equal(pausedDom.assertive, 'Game paused. Tray veiled.', `[${t.viewport}] pause cover intact`);
      t.equal(pausePolite.length, 0, `[${t.viewport}] zero late play speech under cover`);
      await t.shot(`w3-b03-covered-pause-${t.viewport}`, { wait: false });

      // Resume -> score stays 28
      await p.click('#btn-pause-resume-rail');
      await t.waitFrames(1);
      t.equal((await t.state()).score, 28, `[${t.viewport}] score remains 28 after resume`);

      // 5. Sounded + full-motion control matches identical visible/ARIA mismatch recovery
      await act('setMute', false);
      await act('setMotion', 'full');
      await stepMs(t, 450, 150);
      await p.keyboard.press('p');
      await p.keyboard.press('b');
      await t.waitFrames(1);
      const ctlDom = await readDom();
      t.equal(ctlDom.isMismatch, true, `[${t.viewport}/sounded] mismatch cue identical when sounded`);
      t.equal(ctlDom.resultText, '✕ B', `[${t.viewport}/sounded] ✕ B badge identical when sounded`);
      await p.keyboard.press('Escape');
    },
  },
  {
    name: 'W5-S5-04 (qs-veil-speech): +110ms cover cancels QUARTZ across pause, hide, expiry, restart & overlays; Rival pip aria-live="off" & 10s budget',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      await waitDictReady(t);
      await act('freezeFx', true);
      await act('setMute', true);

      await p.evaluate(() => {
        window.__liveLog = [];
        for (const [id, region] of [['sr-live-polite', 'polite'], ['sr-live-assertive', 'assertive']]) {
          const el = document.getElementById(id);
          const obs = new MutationObserver(() => {
            window.__liveLog.push({ tMs: Math.round(performance.now()), region, text: el.textContent || '' });
          });
          obs.observe(el, { childList: true, characterData: true, subtree: true });
        }
      });

      const logLen = () => p.evaluate(() => window.__liveLog.length);
      const slicePolite = (from) => p.evaluate((i) => window.__liveLog.slice(i).filter((m) => m.region === 'polite' && m.text), from);

      // Verify #btn-rival-pip ARIA attributes
      const pipAttrs = await p.evaluate(() => {
        const el = document.getElementById('btn-rival-pip');
        return { role: el?.getAttribute('role'), ariaLive: el?.getAttribute('aria-live') };
      });
      t.equal(pipAttrs.role, 'status', '#btn-rival-pip keeps role="status"');
      t.equal(pipAttrs.ariaLive, 'off', '#btn-rival-pip sets aria-live="off" so Rival status obeys shared 10s cadence');

      const checkCover = async (label, mode, coverFn) => {
        await act('setForcedBoard', { faces: FIXTURE_4X4, veinIndices: [1, 10], mode, ruleset: 'quartz', durationSec: mode === 'relaxed' ? 0 : 180, seed: 42 });
        await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // QUARTZ queued (400ms)
        await stepMs(t, 110, 55);
        const mark = await logLen();
        await coverFn();
        await stepMs(t, 450, 150);
        await t.waitFrames(1);
        const late = (await slicePolite(mark)).filter((m) => /QUARTZ|19 points/i.test(m.text));
        t.equal(late.length, 0, `[qs-veil-speech/${label}] 0 late QUARTZ polite writes after +110ms cover (got ${JSON.stringify(late)})`);
      };

      await checkCover('pause', 'solo', () => act('pause'));
      await act('resume');
      await stepMs(t, 450, 150);
      await act('tracePath', { path: [0, 1, 2, 3, 6], submit: true }); // duplicate QUARTZ
      await stepMs(t, 450, 150);
      for (const ch of 'pinx') await p.keyboard.press(ch);
      await t.waitFrames(1);
      const pinxText = await p.evaluate(() => ({
        text: document.getElementById('trace-text')?.textContent,
        badge: document.getElementById('trace-result-badge')?.textContent,
      }));
      t.equal(pinxText.text, 'PIN', 'PIN retained after PINX');
      t.equal(pinxText.badge, '✕ X', '✕ X mismatch badge shown');
      await p.keyboard.press('e');
      await p.keyboard.press('Enter');
      t.equal((await t.state()).score, 28, 'PINX + E + Enter banks PINE once (score 28)');

      await checkCover('hide', 'solo', () => p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      }));
      await p.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await checkCover('expiry', 'solo', () => act('finishRound', { immediateAssay: false }));
      await checkCover('restart', 'solo', () => act('replay'));
      await checkCover('overlay-settings', 'solo', () => act('openSettings'));
      await act('closeSheet');
      await checkCover('overlay-wordcheck', 'relaxed', () => act('openWordCheck', 'QUARTZ'));
      await act('closeSheet');
      await checkCover('overlay-relaxed-confirm', 'relaxed', () => p.click('#btn-finish-assay'));
    },
  },
];

// W3-B12 (W5-S4-04) Browser Suite:
// Verifies button-press-ownership across mouse, real CDP touch, real CDP pen, and real keyboard
// on desktop & mobile viewports, keeping real browser input logs strictly separated from
// synthesized-event checks, and verifying <50ms visible-frame acknowledgment, off-target/cancel/
// blur/mid-turn press retirement, compatibility-only click suppression, 1px surface response,
// stable focus outline, and reduced-motion static press edge.

const FIXTURE_4X4 = ['Qu', 'A', 'R', 'T', 'S', 'E', 'Z', 'O', 'P', 'I', 'N', 'E', 'C', 'L', 'A', 'S'];

export const tests = [
  {
    name: 'W5-S4-04 button-press-ownership: mouse, touch, pen, keyboard, cancel, blur, mid-turn & reduced edge',
    url: 'index.html?quality=25d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      const act = (...args) => t.game('act', ...args);
      await p.waitForFunction(() => window.__game?.getState().dictReady);

      // Start an active 4x4 tray in Full motion with real wall clock for <50ms frame ack & +90ms timing
      await p.emulateMedia({ reducedMotion: 'no-preference' });
      await act('setMotion', 'full');
      await act('setForcedBoard', {
        faces: FIXTURE_4X4,
        veinIndices: [1, 10],
        gridSize: 4,
        seed: 42,
        mode: 'solo',
        ruleset: 'quartz',
        durationSec: 180,
        startActive: true,
      });
      await t.waitFrames(2);

      // Install paired capture (before handler) + bubble (after bindTouchDedupButton) telemetry listeners
      // that keep real trusted browser events strictly separated from synthesized DOM events.
      await p.evaluate(() => {
        const btn = document.getElementById('btn-rotate-cw');
        window.__b12Log = { real: [], synthesized: [] };
        window.__b12Tag = 'real';
        const pendingByEvent = new WeakMap();
        const types = ['pointerdown', 'pointerleave', 'pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keydown', 'keyup', 'click'];
        const onBefore = (ev) => {
          const entry = {
            t: Math.round(performance.now() * 100) / 100,
            eventTs: ev.timeStamp,
            type: ev.type,
            pointerType: typeof ev.pointerType === 'string' ? ev.pointerType : null,
            pointerId: typeof ev.pointerId === 'number' ? ev.pointerId : null,
            detail: typeof ev.detail === 'number' ? ev.detail : null,
            key: typeof ev.key === 'string' ? ev.key : null,
            isTrusted: Boolean(ev.isTrusted),
            pressedBefore: btn.classList.contains('is-pressed'),
            rotationBefore: window.__game.getState().rotation,
            defaultPrevented: false,
            pressedAfter: null,
            rotationAfter: null,
            activeId: null,
            ackFrameMs: null,
          };
          pendingByEvent.set(ev, entry);
          const bucket = window.__b12Tag === 'synthesized' || !ev.isTrusted ? window.__b12Log.synthesized : window.__b12Log.real;
          bucket.push(entry);
        };
        const onAfter = (ev) => {
          const entry = pendingByEvent.get(ev);
          if (!entry) return;
          entry.defaultPrevented = Boolean(ev.defaultPrevented);
          entry.pressedAfter = btn.classList.contains('is-pressed');
          entry.rotationAfter = window.__game.getState().rotation;
          entry.activeId = document.activeElement?.id || null;
          const tHandlerDone = performance.now();
          requestAnimationFrame(() => {
            entry.ackFrameMs = Math.round((performance.now() - tHandlerDone) * 100) / 100;
          });
        };
        for (const type of types) {
          btn.addEventListener(type, onBefore, true);
          btn.addEventListener(type, onAfter, false);
        }
      });

      const getBtnMetrics = () => p.evaluate(() => {
        const btn = document.getElementById('btn-rotate-cw');
        const surf = btn.querySelector('.btn__surface');
        const r = btn.getBoundingClientRect();
        const csBtn = getComputedStyle(btn);
        const csSurf = getComputedStyle(surf);
        const csBefore = getComputedStyle(btn, '::before');
        const st = window.__game.getState();
        return {
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          outsideX: Math.max(8, r.left - 36),
          outsideY: Math.max(8, r.top - 36),
          pressed: btn.classList.contains('is-pressed'),
          pressOwned: btn.getAttribute('data-press-owned'),
          activeId: document.activeElement?.id || null,
          focusVisible: btn.matches(':focus-visible'),
          outlineStyle: csBtn.outlineStyle,
          outlineWidth: csBtn.outlineWidth,
          surfTransform: csSurf.transform,
          surfTransition: csSurf.transitionDuration,
          beforeBg: csBefore.backgroundColor,
          rotation: st.rotation,
          rotating: st.rotating,
          motionProfile: st.motionProfile,
        };
      });

      const focusRotateViaKeyboard = async () => {
        await p.keyboard.press('Shift');
        await p.evaluate(() => document.getElementById('btn-rotate-cw').focus());
        await t.waitFrames(1);
      };

      const lastRealEvent = (predStr) => p.evaluate((fnSrc) => {
        const pred = new Function('e', `return (${fnSrc});`);
        const arr = window.__b12Log.real;
        for (let i = arr.length - 1; i >= 0; i--) {
          if (pred(arr[i])) return arr[i];
        }
        return null;
      }, predStr);

      await focusRotateViaKeyboard();
      const base = await getBtnMetrics();
      t.equal(base.pressOwned, 'true', 'Rotate button is owned by bindTouchDedupButton');
      t.equal(base.activeId, 'btn-rotate-cw', 'Rotate button starts focused');
      t.equal(base.focusVisible, true, 'Rotate button shows :focus-visible outline');
      t.equal(base.pressed, false, 'Rotate button starts unpressed');

      // ── 1. Real Mouse: press inside -> leave -> release outside ───────────────
      await p.mouse.move(base.cx, base.cy);
      await p.mouse.down();
      await t.waitFrames(1);
      const mouseDownFrame1 = await getBtnMetrics();
      const mouseDownLog = await lastRealEvent('e.type === "pointerdown" && e.pointerType === "mouse"');
      t.equal(mouseDownFrame1.pressed, true, 'real mouse down sets is-pressed immediately');
      t.expect(mouseDownLog && mouseDownLog.ackFrameMs !== null && mouseDownLog.ackFrameMs < 50, `mouse press visible-frame ack < 50ms (${mouseDownLog?.ackFrameMs}ms)`);
      // Let 35ms CSS press detent settle and verify 1px surface response + stationary focus outline
      await p.waitForTimeout(55);
      const mouseDownSettled = await getBtnMetrics();
      t.equal(mouseDownSettled.surfTransform, 'matrix(1, 0, 0, 1, 0, 1)', 'Full motion reaches exact 1px surface response on press');
      t.expect(Math.abs(mouseDownSettled.top - base.top) < 0.01 && Math.abs(mouseDownSettled.left - base.left) < 0.01, 'outer button & focus outline stay stationary during press');
      if (t.viewport === 'desktop') await t.shot('b12-full-pressed', { wait: false });

      // Move pointer off button while mouse button is STILL held -> pose clears immediately & returns to 0px (no sticky :active)
      await p.mouse.move(base.outsideX, base.outsideY);
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, false, 'mouse pointerleave clears is-pressed immediately');
      await p.waitForTimeout(120); // let 90ms CSS return transition complete while mouse STILL held outside
      const mouseLeftSettled = await getBtnMetrics();
      t.equal(mouseLeftSettled.surfTransform, 'matrix(1, 0, 0, 1, 0, 0)', 'surface returns to 0px while mouse is still held outside (no sticky :active)');

      await p.mouse.up();
      await t.waitFrames(1);
      const mouseReleasedOut = await getBtnMetrics();
      t.equal(mouseReleasedOut.pressed, false, 'off-target mouse release keeps is-pressed false');
      t.equal(mouseReleasedOut.rotation, base.rotation, 'off-target mouse release adds 0 turns');

      // ── 2. Real CDP Touch tap + compatibility click + real keyboard at +90ms ─
      await focusRotateViaKeyboard();
      const cdp = await p.context().newCDPSession(p);
      const touchPt = (x, y, id = 1) => [{ x: Math.round(x), y: Math.round(y), id, radiusX: 5, radiusY: 5, force: 1 }];

      const rotBeforeTouch = (await getBtnMetrics()).rotation;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPt(base.cx, base.cy, 1) });
      const touchDownPressed = await p.evaluate(() => document.getElementById('btn-rotate-cw').classList.contains('is-pressed'));
      t.equal(touchDownPressed, true, 'real CDP touchStart sets is-pressed');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await t.waitFrames(1);
      const afterTouch = await getBtnMetrics();
      const touchUpLog = await lastRealEvent('e.type === "pointerup" && e.pointerType === "touch"');
      t.equal(afterTouch.pressed, false, 'touch release clears is-pressed');
      t.equal(afterTouch.rotation, (rotBeforeTouch + 1) % 4, 'real touch tap turns tray once');
      t.expect(touchUpLog && touchUpLog.ackFrameMs !== null && touchUpLog.ackFrameMs < 50, `touch tap visible-frame ack < 50ms (${touchUpLog?.ackFrameMs}ms)`);

      // Wait ~90ms so real browser compatibility click is delivered AND 160ms turn is still in-flight,
      // then issue an independent real keyboard activation (Enter) on focused Rotate!
      await p.waitForTimeout(90);
      const beforeKb = await getBtnMetrics();
      t.equal(beforeKb.rotation, (rotBeforeTouch + 1) % 4, 'compatibility click from touch tap added 0 turns');
      t.equal(beforeKb.activeId, 'btn-rotate-cw', 'Rotate stays focused after touch tap');

      await p.keyboard.press('Enter');
      await t.waitFrames(1);
      const afterKb = await getBtnMetrics();
      const kbClickLog = await lastRealEvent('e.type === "click" && e.detail === 0');
      t.equal(afterKb.rotation, (rotBeforeTouch + 2) % 4, 'independent keyboard Enter at +90ms turns tray once (not swallowed)');
      t.equal(afterKb.activeId, 'btn-rotate-cw', 'focus remains on Rotate after keyboard activation');
      t.expect(kbClickLog && kbClickLog.ackFrameMs !== null && kbClickLog.ackFrameMs < 50, `keyboard Enter visible-frame ack < 50ms (${kbClickLog?.ackFrameMs}ms)`);

      // Real keyboard Space hold & release press pose + turn
      await p.waitForTimeout(200);
      const rotBeforeSpace = (await getBtnMetrics()).rotation;
      await p.keyboard.down('Space');
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, true, 'keyboard Space down sets is-pressed');
      await p.keyboard.up('Space');
      await t.waitFrames(1);
      const afterSpace = await getBtnMetrics();
      t.equal(afterSpace.pressed, false, 'keyboard Space up clears is-pressed');
      t.equal(afterSpace.rotation, (rotBeforeSpace + 1) % 4, 'keyboard Space activation turns tray once');

      // ── 3. Real CDP Touch drag off-target & touchCancel ─────────────────────
      await p.waitForTimeout(200);
      const rotBeforeTouchOff = (await getBtnMetrics()).rotation;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPt(base.cx, base.cy, 2) });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, true, 'touchStart sets is-pressed before off-target slide');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchPt(base.outsideX, base.outsideY, 2) });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, false, 'touchMove outside bounds clears is-pressed');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).rotation, rotBeforeTouchOff, 'off-target touch release adds 0 turns');

      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPt(base.cx, base.cy, 3) });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, true, 'touchStart sets is-pressed before cancel');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await t.waitFrames(1);
      const afterCancel = await getBtnMetrics();
      t.equal(afterCancel.pressed, false, 'touchCancel clears is-pressed');
      t.equal(afterCancel.rotation, rotBeforeTouchOff, 'touchCancel adds 0 turns');

      // ── 4. Real CDP Pen press/leave/outside-release & deliberate Pen tap ────
      const rotBeforePen = (await getBtnMetrics()).rotation;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: base.cx, y: base.cy, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, true, 'real CDP pen press sets is-pressed');
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: base.outsideX, y: base.outsideY, button: 'none', buttons: 1, pointerType: 'pen' });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, false, 'pen move outside clears is-pressed');
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: base.outsideX, y: base.outsideY, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen' });
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).rotation, rotBeforePen, 'off-target pen release adds 0 turns');

      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: base.cx, y: base.cy, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen' });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: base.cx, y: base.cy, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen' });
      await t.waitFrames(1);
      await p.waitForTimeout(50);
      const afterPenTap = await getBtnMetrics();
      const penUpLog = await lastRealEvent('e.type === "pointerup" && e.pointerType === "pen"');
      t.equal(afterPenTap.pressed, false, 'pen tap clears is-pressed');
      t.equal(afterPenTap.rotation, (rotBeforePen + 1) % 4, 'real pen tap turns tray once (compat click adds 0)');
      t.expect(penUpLog && penUpLog.ackFrameMs !== null && penUpLog.ackFrameMs < 50, `pen tap visible-frame ack < 50ms (${penUpLog?.ackFrameMs}ms)`);

      // ── 5. Blur during press & input during an active turn ──────────────────
      await p.waitForTimeout(200);
      await focusRotateViaKeyboard();
      const rotBeforeBlur = (await getBtnMetrics()).rotation;
      await p.mouse.move(base.cx, base.cy);
      await p.mouse.down();
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, true, 'press active before blur');
      await p.evaluate(() => document.getElementById('btn-rotate-cw').blur());
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).pressed, false, 'element blur clears is-pressed immediately');
      await p.mouse.move(base.outsideX, base.outsideY);
      await p.mouse.up();
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).rotation, rotBeforeBlur, 'blur + outside release adds 0 turns');

      // Mid-turn off-target press + mid-turn deliberate activation
      await focusRotateViaKeyboard();
      await p.keyboard.press('Enter'); // kicks off 160ms turn
      await p.waitForTimeout(30); // mid-turn!
      const rotMidTurn = (await getBtnMetrics()).rotation;
      t.equal(rotMidTurn, (rotBeforeBlur + 1) % 4, 'first turn accepted');
      await p.mouse.move(base.cx, base.cy);
      await p.mouse.down();
      await p.mouse.move(base.outsideX, base.outsideY);
      await p.mouse.up();
      t.equal((await getBtnMetrics()).pressed, false, 'mid-turn off-target press clears is-pressed');
      t.equal((await getBtnMetrics()).rotation, rotMidTurn, 'mid-turn off-target release adds 0 turns');
      await p.mouse.click(base.cx, base.cy);
      await t.waitFrames(1);
      const afterMid = await getBtnMetrics();
      const midClickLog = await lastRealEvent('e.type === "click" && e.pointerType === "mouse"');
      t.equal(afterMid.rotation, (rotMidTurn + 1) % 4, 'deliberate input during active turn advances rotation once');
      t.expect(midClickLog && midClickLog.ackFrameMs !== null && midClickLog.ackFrameMs < 50, `mid-turn deliberate click visible-frame ack < 50ms (${midClickLog?.ackFrameMs}ms)`);

      // ── 6. Synthesized events (strictly separated in logs) ──────────────────
      await p.waitForTimeout(250);
      const synthRes = await p.evaluate(async () => {
        window.__b12Tag = 'synthesized';
        const btn = document.getElementById('btn-rotate-cw');
        const r = btn.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const rot0 = window.__game.getState().rotation;

        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', pointerId: 50, button: 0, isPrimary: true, clientX: cx, clientY: cy }));
        const downPressed = btn.classList.contains('is-pressed');
        btn.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerType: 'mouse', pointerId: 50 }));
        const lostPressed = btn.classList.contains('is-pressed');

        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 51, button: 0, isPrimary: true, clientX: cx, clientY: cy }));
        btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 51, button: 0, isPrimary: true, clientX: cx, clientY: cy }));
        const rotAfterTouch = window.__game.getState().rotation;
        const compat = new PointerEvent('click', { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 51, detail: 1, clientX: cx, clientY: cy });
        btn.dispatchEvent(compat);
        const rotAfterCompat = window.__game.getState().rotation;

        await new Promise((res) => setTimeout(res, 90));
        const kbSynth = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 });
        btn.dispatchEvent(kbSynth);
        const rotAfterKbSynth = window.__game.getState().rotation;

        window.__b12Tag = 'real';
        return {
          rot0, downPressed, lostPressed, rotAfterTouch, rotAfterCompat, rotAfterKbSynth,
          compatPrevented: compat.defaultPrevented,
          kbSynthPrevented: kbSynth.defaultPrevented,
        };
      });
      t.equal(synthRes.downPressed, true, '[synthesized] pointerdown sets is-pressed');
      t.equal(synthRes.lostPressed, false, '[synthesized] lostpointercapture clears is-pressed');
      t.equal(synthRes.rotAfterTouch, (synthRes.rot0 + 1) % 4, '[synthesized] touch tap turns once');
      t.equal(synthRes.compatPrevented, true, '[synthesized] compat click prevented');
      t.equal(synthRes.rotAfterCompat, synthRes.rotAfterTouch, '[synthesized] compat click adds 0');
      t.equal(synthRes.kbSynthPrevented, false, '[synthesized] detail:0 click at +90ms is NOT prevented');
      t.equal(synthRes.rotAfterKbSynth, (synthRes.rot0 + 2) % 4, '[synthesized] detail:0 click at +90ms turns once');

      // ── 7. Reduced Motion: static press edge, 0px travel, stable focus ring ─
      await p.waitForTimeout(250);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await act('setMotion', 'auto');
      await t.waitFrames(2);
      await focusRotateViaKeyboard();

      const redRest = await getBtnMetrics();
      t.equal(redRest.motionProfile, 'reduced', 'Auto + OS reduced resolves to reduced');
      await p.mouse.move(redRest.cx, redRest.cy);
      await p.mouse.down();
      await t.waitFrames(1);
      const redPressed = await getBtnMetrics();
      t.equal(redPressed.pressed, true, 'reduced motion press sets is-pressed');
      t.equal(redPressed.surfTransform, 'none', 'reduced motion has 0px surface travel (transform: none)');
      t.equal(redPressed.surfTransition, '0s', 'reduced motion has 0s transition duration');
      t.equal(redPressed.beforeBg, 'rgb(255, 255, 255)', 'reduced motion shows static high-contrast #FFFFFF press edge');
      t.equal(redPressed.outlineStyle, 'solid', 'focus outline remains solid while pressed in reduced motion');
      t.expect(Math.abs(redPressed.top - redRest.top) < 0.01 && Math.abs(redPressed.left - redRest.left) < 0.01, 'reduced motion button & focus outline do not shift');
      if (t.viewport === 'desktop') await t.shot('b12-reduced-pressed', { wait: false });

      await p.mouse.move(redRest.outsideX, redRest.outsideY);
      await t.waitFrames(1);
      const redLeft = await getBtnMetrics();
      t.equal(redLeft.pressed, false, 'reduced motion leave clears is-pressed');
      t.expect(redLeft.beforeBg !== 'rgb(255, 255, 255)', 'reduced motion static press edge clears on leave');
      await p.mouse.up();
      await t.waitFrames(1);
      t.equal((await getBtnMetrics()).rotation, redRest.rotation, 'reduced motion off-target release adds 0 turns');
      if (t.viewport === 'desktop') await t.shot('b12-reduced-released', { wait: false });

      // Verify separated real vs synthesized event logs
      const logs = await p.evaluate(() => window.__b12Log);
      const realTrustedTouchClicks = logs.real.filter((e) => e.type === 'click' && e.pointerType === 'touch' && e.isTrusted);
      const realTrustedPenClicks = logs.real.filter((e) => e.type === 'click' && e.pointerType === 'pen' && e.isTrusted);
      const realTrustedKeyClicks = logs.real.filter((e) => e.type === 'click' && e.detail === 0 && e.isTrusted);
      t.expect(logs.real.length > 0 && logs.synthesized.length > 0, 'real browser input logs and synthesized event logs are captured separately');
      t.expect(realTrustedTouchClicks.length >= 1, `real trusted touch compatibility click observed (${realTrustedTouchClicks.length})`);
      t.expect(realTrustedTouchClicks.every((e) => e.defaultPrevented && e.rotationAfter === e.rotationBefore), 'every real browser touch compatibility click was suppressed with 0 turn delta');
      t.expect(realTrustedPenClicks.length >= 1, `real trusted pen compatibility click observed (${realTrustedPenClicks.length})`);
      t.expect(realTrustedPenClicks.every((e) => e.defaultPrevented && e.rotationAfter === e.rotationBefore), 'every real browser pen compatibility click was suppressed with 0 turn delta');
      t.expect(realTrustedKeyClicks.length >= 3, `real trusted keyboard clicks recorded (${realTrustedKeyClicks.length})`);
      t.log('press-ownership-summary', JSON.stringify({
        viewport: t.viewport,
        mouseAckMs: mouseDownLog?.ackFrameMs,
        touchAckMs: touchUpLog?.ackFrameMs,
        kbAckMs: kbClickLog?.ackFrameMs,
        penAckMs: penUpLog?.ackFrameMs,
        midAckMs: midClickLog?.ackFrameMs,
        realEventCount: logs.real.length,
        synthesizedEventCount: logs.synthesized.length,
        realTouchCompatCount: realTrustedTouchClicks.length,
        realPenCompatCount: realTrustedPenClicks.length,
        realKeyClickCount: realTrustedKeyClicks.length,
      }));

      await cdp.detach();
      await p.emulateMedia({ reducedMotion: 'no-preference' });
    },
  },
];

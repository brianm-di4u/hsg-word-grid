// WF-7 Wave 6 Batch W6-B04 Browser Regressions:
// - W6-S5-02: Settings & Comfort panel (#rpanel-settings) vertical flex-column Gestalt spacing,
//   label-to-group proximity, >=44px touch targets, and 0px horizontal overflow at 100%/115%/130%.

export const tests = [
  {
    name: 'W6-S5-02: Settings & Comfort panel (#rpanel-settings) enforces Gestalt spacing, >=44px targets, and 0px horizontal overflow at 100%/115%/130% scale',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      const vp = t.viewport === 'desktop' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      await t.page.setViewportSize(vp);
      await t.waitFrames(2);

      // Open Settings & Comfort (#sheet-settings, #rpanel-settings active)
      await t.page.click('#btn-nav-settings');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS');
      await t.page.click('#rtab-settings');
      await t.waitFrames(2);

      for (const scale of [1.0, 1.15, 1.3]) {
        await t.page.evaluate((sc) => {
          window.__game.act('setUiScale', sc);
          window.dispatchEvent(new Event('resize'));
        }, scale);
        await t.waitFrames(3);

        const m = await t.page.evaluate(() => {
          const panel = document.getElementById('rpanel-settings');
          const body = document.querySelector('#sheet-settings .sheet__body');
          const cs = getComputedStyle(panel);
          const children = Array.from(panel.children).filter((el) => !el.hidden && getComputedStyle(el).display !== 'none');

          const siblingGaps = [];
          for (let i = 1; i < children.length; i++) {
            const prev = children[i - 1].getBoundingClientRect();
            const cur = children[i].getBoundingClientRect();
            siblingGaps.push({
              prev: children[i - 1].id || children[i - 1].className,
              cur: children[i].id || children[i].className,
              gap: Number((cur.top - prev.bottom).toFixed(2)),
            });
          }

          const setupProximity = [];
          for (let i = 0; i < children.length; i++) {
            const el = children[i];
            if (!el.classList.contains('setup-block')) continue;
            const label = el.querySelector('.setup-label');
            const group = el.querySelector('.seg-group');
            if (!label || !group) continue;
            const lr = label.getBoundingClientRect();
            const gr = group.getBoundingClientRect();
            const intraGap = Number((gr.top - lr.bottom).toFixed(2));
            const prevRect = i > 0 ? children[i - 1].getBoundingClientRect() : null;
            const interAboveGap = prevRect ? Number((lr.top - prevRect.bottom).toFixed(2)) : null;
            setupProximity.push({
              label: label.textContent?.trim() || '',
              intraGap,
              interAboveGap,
            });
          }

          const targets = Array.from(panel.querySelectorAll('button, input[type="range"]'))
            .filter((el) => !el.closest('[hidden]') && getComputedStyle(el).display !== 'none')
            .map((el) => ({
              id: el.id || el.textContent?.trim() || el.tagName,
              height: Number(el.getBoundingClientRect().height.toFixed(2)),
            }));

          const resetZone = panel.querySelector('.reset-zone');
          const resetStyle = resetZone ? getComputedStyle(resetZone) : null;

          return {
            display: cs.display,
            flexDirection: cs.flexDirection,
            rowGap: cs.rowGap,
            childCount: children.length,
            siblingGaps,
            setupProximity,
            targets,
            minTargetHeight: targets.reduce((acc, x) => Math.min(acc, x.height), Infinity),
            panelScrollWidth: panel.scrollWidth,
            panelClientWidth: panel.clientWidth,
            bodyScrollWidth: body.scrollWidth,
            bodyClientWidth: body.clientWidth,
            resetBorderTopWidth: resetStyle ? parseFloat(resetStyle.borderTopWidth) : 0,
            resetPaddingTop: resetStyle ? parseFloat(resetStyle.paddingTop) : 0,
          };
        });

        const tag = `[${t.viewport} ${vp.width}x${vp.height} @${Math.round(scale * 100)}%]`;
        t.equal(m.display, 'flex', `${tag} #rpanel-settings is display:flex`);
        t.equal(m.flexDirection, 'column', `${tag} #rpanel-settings is flex-direction:column`);
        t.expect(m.childCount >= 10, `${tag} visible settings sections present (${m.childCount})`);

        for (const sg of m.siblingGaps) {
          t.expect(
            sg.gap >= 10,
            `${tag} sibling gap ${sg.prev} -> ${sg.cur} is ${sg.gap}px (expected >= 10px, zero 0px collisions)`,
          );
        }

        t.expect(m.setupProximity.length >= 5, `${tag} found all 5 .setup-block sections (${m.setupProximity.length})`);
        for (const sp of m.setupProximity) {
          t.expect(
            sp.interAboveGap !== null && sp.intraGap >= 0 && sp.intraGap < sp.interAboveGap,
            `${tag} '${sp.label}' intra-group gap (${sp.intraGap}px) strictly smaller than gap above (${sp.interAboveGap}px)`,
          );
        }

        t.expect(
          m.minTargetHeight >= 44,
          `${tag} all visible settings targets >= 44px tall (min=${m.minTargetHeight}px)`,
        );
        t.expect(
          m.panelScrollWidth <= m.panelClientWidth,
          `${tag} #rpanel-settings 0px horizontal overflow (${m.panelScrollWidth} <= ${m.panelClientWidth})`,
        );
        t.expect(
          m.bodyScrollWidth <= m.bodyClientWidth,
          `${tag} #sheet-settings .sheet__body 0px horizontal overflow (${m.bodyScrollWidth} <= ${m.bodyClientWidth})`,
        );
        t.expect(
          m.resetBorderTopWidth >= 1 && m.resetPaddingTop >= 8,
          `${tag} .reset-zone preserves divider separation (borderTop=${m.resetBorderTopWidth}px, paddingTop=${m.resetPaddingTop}px)`,
        );

        if (scale === 1.0 || scale === 1.3) {
          await t.shot(`w6-s5-02-${t.viewport}-settings-${Math.round(scale * 100)}`);
        }
      }

      // Reset UI scale back to 1.0 cleanly
      await t.page.evaluate(() => window.__game.act('setUiScale', 1.0));
      await t.page.click('#btn-s05-close');
    },
  },
  {
    name: 'W6-S5-03: Shift+Tab wrap and Enter inline confirm reveal focused controls inside scrollable #sheet-settings and #sheet-specimens',
    url: 'index.html?quality=25d&art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.page.setDefaultTimeout(12000);
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      const vp = t.viewport === 'desktop' ? { width: 1280, height: 800 } : { width: 390, height: 844 };
      await t.page.setViewportSize(vp);
      await t.waitFrames(2);

      // 1. Open #sheet-settings at scrollTop = 0, focus #btn-s05-close
      await t.page.click('#btn-nav-settings');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S05_RULES_AND_SETTINGS');
      await t.page.click('#rtab-settings');
      await t.waitFrames(2);

      const preSettings = await t.page.evaluate(() => {
        const body = document.querySelector('#sheet-settings .sheet__body');
        const btn = document.getElementById('btn-reset-save');
        const closeBtn = document.getElementById('btn-s05-close');
        body.scrollTop = 0;
        closeBtn.focus();
        const br = body.getBoundingClientRect();
        const rr = btn.getBoundingClientRect();
        return {
          scrollTop: body.scrollTop,
          overflows: body.scrollHeight > body.clientHeight,
          resetStartsBelowFold: rr.bottom > br.bottom,
          activeId: document.activeElement?.id || '',
        };
      });
      t.equal(preSettings.scrollTop, 0, `[${t.viewport}] #sheet-settings starts at scrollTop=0`);
      t.equal(preSettings.overflows, true, `[${t.viewport}] #sheet-settings .sheet__body overflows vertically`);
      t.equal(preSettings.resetStartsBelowFold, true, `[${t.viewport}] #btn-reset-save starts below visible scroll fold`);
      t.equal(preSettings.activeId, 'btn-s05-close', `[${t.viewport}] focus starts on #btn-s05-close`);

      // Press Shift+Tab -> wraps to #btn-reset-save and scrolls it completely into view
      await t.page.keyboard.press('Shift+Tab');
      await t.waitFrames(2);

      const afterWrap = await t.page.evaluate(() => {
        const body = document.querySelector('#sheet-settings .sheet__body');
        const btn = document.getElementById('btn-reset-save');
        const br = body.getBoundingClientRect();
        const rr = btn.getBoundingClientRect();
        return {
          activeId: document.activeElement?.id || '',
          scrollTop: body.scrollTop,
          inView: rr.top >= br.top - 1 && rr.bottom <= br.bottom + 1,
          bodyRect: { top: Math.round(br.top), bottom: Math.round(br.bottom) },
          btnRect: { top: Math.round(rr.top), bottom: Math.round(rr.bottom) },
        };
      });
      t.equal(afterWrap.activeId, 'btn-reset-save', `[${t.viewport}] Shift+Tab wraps focus to #btn-reset-save`);
      t.expect(afterWrap.scrollTop > 0, `[${t.viewport}] Shift+Tab scrolled #sheet-settings .sheet__body (scrollTop=${afterWrap.scrollTop})`);
      t.equal(
        afterWrap.inView,
        true,
        `[${t.viewport}] #btn-reset-save lies completely within .sheet__body (${JSON.stringify(afterWrap.btnRect)} inside ${JSON.stringify(afterWrap.bodyRect)})`,
      );

      // Press Enter on #btn-reset-save -> opens #reset-inline-confirm and scrolls both confirm buttons into view
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);

      const afterConfirm = await t.page.evaluate(() => {
        const body = document.querySelector('#sheet-settings .sheet__body');
        const box = document.getElementById('reset-inline-confirm');
        const noBtn = document.getElementById('btn-reset-confirm-no');
        const yesBtn = document.getElementById('btn-reset-confirm-yes');
        const br = body.getBoundingClientRect();
        const boxR = box.getBoundingClientRect();
        const noR = noBtn.getBoundingClientRect();
        const yesR = yesBtn.getBoundingClientRect();
        return {
          activeId: document.activeElement?.id || '',
          confirmVisible: !box.hidden,
          noInView: noR.top >= br.top - 1 && noR.bottom <= br.bottom + 1,
          yesInView: yesR.top >= br.top - 1 && yesR.bottom <= br.bottom + 1,
          boxInView: boxR.top >= br.top - 1 && boxR.bottom <= br.bottom + 1,
          bodyRect: { top: Math.round(br.top), bottom: Math.round(br.bottom) },
          noRect: { top: Math.round(noR.top), bottom: Math.round(noR.bottom) },
          yesRect: { top: Math.round(yesR.top), bottom: Math.round(yesR.bottom) },
        };
      });
      t.equal(afterConfirm.confirmVisible, true, `[${t.viewport}] #reset-inline-confirm opens on Enter`);
      t.equal(afterConfirm.activeId, 'btn-reset-confirm-no', `[${t.viewport}] focus moves to #btn-reset-confirm-no`);
      t.equal(
        afterConfirm.noInView,
        true,
        `[${t.viewport}] #btn-reset-confirm-no lies completely within .sheet__body (${JSON.stringify(afterConfirm.noRect)} inside ${JSON.stringify(afterConfirm.bodyRect)})`,
      );
      t.equal(
        afterConfirm.yesInView,
        true,
        `[${t.viewport}] #btn-reset-confirm-yes lies completely within .sheet__body (${JSON.stringify(afterConfirm.yesRect)} inside ${JSON.stringify(afterConfirm.bodyRect)})`,
      );
      t.equal(afterConfirm.boxInView, true, `[${t.viewport}] #reset-inline-confirm container lies completely within .sheet__body`);
      await t.shot(`w6-s5-03-${t.viewport}-settings-confirm`);

      // Dismiss confirm and close settings via Escape
      await t.page.keyboard.press('Escape');
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);

      // 2. Seed collected Geology specimens so #sheet-specimens .sheet__body overflows and verify Shift+Tab reveal
      await t.page.evaluate(() => {
        const raw = localStorage.getItem('hsg_word_grid_save_v1');
        const sv = raw ? JSON.parse(raw) : { schemaVersion: 1, specimens: {} };
        sv.specimens = sv.specimens || {};
        for (const id of ['AR-GQ-01', 'AR-GQ-02', 'AR-GQ-03', 'AR-GQ-04', 'AR-GQ-05', 'AR-GQ-06', 'AR-GQ-07']) {
          sv.specimens[id] = { firstWord: 'QUARTZ', foundAt: '2027-01-01', fieldAssayed: true, count: 1 };
        }
        localStorage.setItem('hsg_word_grid_save_v1', JSON.stringify(sv));
      });
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => Boolean(window.__game?.getState().dictReady));
      await t.page.evaluate(() => window.__game.act('freezeFx', true));

      await t.page.click('#btn-nav-specimens');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'S04_SPECIMEN_CASE');
      await t.waitFrames(2);

      // Expand first Geology card so bottom card definitely overflows on both 1280x800 desktop and 390x844 mobile
      await t.page.click('#spec-toggle-AR-GQ-01');
      await t.waitFrames(2);

      const preSpec = await t.page.evaluate(() => {
        const body = document.getElementById('specimen-case-body');
        const backBtn = document.getElementById('btn-s04-back');
        const toggles = Array.from(body.querySelectorAll('button[id^="spec-toggle-"]'));
        const lastToggle = toggles[toggles.length - 1];
        body.scrollTop = 0;
        backBtn.focus();
        const br = body.getBoundingClientRect();
        const lr = lastToggle.getBoundingClientRect();
        return {
          lastId: lastToggle.id,
          overflows: body.scrollHeight > body.clientHeight,
          lastStartsBelowFold: lr.bottom > br.bottom,
        };
      });
      t.equal(preSpec.overflows, true, `[${t.viewport}] #sheet-specimens .sheet__body overflows vertically`);
      t.equal(preSpec.lastStartsBelowFold, true, `[${t.viewport}] ${preSpec.lastId} starts below visible scroll fold`);

      await t.page.keyboard.press('Shift+Tab');
      await t.waitFrames(2);

      const afterSpecWrap = await t.page.evaluate((expectedId) => {
        const body = document.getElementById('specimen-case-body');
        const active = document.activeElement;
        const br = body.getBoundingClientRect();
        const ar = active.getBoundingClientRect();
        return {
          activeId: active?.id || '',
          expectedId,
          scrollTop: body.scrollTop,
          inView: ar.top >= br.top - 1 && ar.bottom <= br.bottom + 1,
          bodyRect: { top: Math.round(br.top), bottom: Math.round(br.bottom) },
          activeRect: { top: Math.round(ar.top), bottom: Math.round(ar.bottom) },
        };
      }, preSpec.lastId);
      t.equal(afterSpecWrap.activeId, preSpec.lastId, `[${t.viewport}] Shift+Tab wraps focus to ${preSpec.lastId}`);
      t.expect(afterSpecWrap.scrollTop > 0, `[${t.viewport}] Shift+Tab scrolled #specimen-case-body (scrollTop=${afterSpecWrap.scrollTop})`);
      t.equal(
        afterSpecWrap.inView,
        true,
        `[${t.viewport}] ${afterSpecWrap.activeId} lies completely within #specimen-case-body (${JSON.stringify(afterSpecWrap.activeRect)} inside ${JSON.stringify(afterSpecWrap.bodyRect)})`,
      );
      await t.page.keyboard.press('Escape');
    },
  },
];


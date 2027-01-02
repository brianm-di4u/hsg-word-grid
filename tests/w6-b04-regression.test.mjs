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
];

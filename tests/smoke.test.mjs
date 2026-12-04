export const tests = [
  {
    name: 'scaffold boots cleanly with window.__game and zero layout overflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const s = await t.state();
      t.equal(s.ready, true, 'game reports ready');
      t.equal(s.screen, 'S02_TITLE_BENCH', 'boots to S02_TITLE_BENCH');
      t.equal(s.rendererDeferredAtBoot, true, 'defers 3D scene construction until post-paint');
      await t.waitForStable(12000);
      const settled = await t.state();
      t.equal(settled.rendererInitialized, true, 'deferred renderer settles cleanly after first paint');
      await t.checkLayout();
      await t.shot('01-title-bench');
    },
  },
];

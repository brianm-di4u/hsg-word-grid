export const tests = [
  {
    name: 'scaffold boots cleanly with window.__game and zero layout overflow',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const s = await t.state();
      t.equal(s.ready, true, 'game reports ready');
      t.equal(s.screen, 'S02_TITLE_BENCH', 'boots to S02_TITLE_BENCH');
      await t.checkLayout();
      await t.shot('01-title-bench');
    },
  },
];

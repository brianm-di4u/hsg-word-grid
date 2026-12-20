// Confirm actual crown output, including orientation bars. The dim face must
// remain opaque. Read immediately after rendering because WebGL discards it.
export const tests = ['high', '25d'].map(quality => ({
  name: 'Assay ink and orientation cores reach 7:1 on quiet quartz ' + quality,
  url: 'index.html?quality=' + quality,
  viewports: ['desktop', 'mobile'],
  async run(t) {
    const p = t.page;
    await p.waitForFunction(() => window.__game?.getState().dictReady);
    if (t.viewport === 'mobile') await p.setViewportSize({ width: 320, height: 568 });
    const results = await p.evaluate(() => {
      const g = window.__game;
      function step(ms) {
        while (ms > 0) { g.step(Math.min(ms, 200)); ms -= 200; }
      }
      g.act('freezeFx', true);
      g.act('setMotion', 'reduced');
      g.act('setCubeOrientation', 'random');
      g.act('setForcedBoard', {
        seed: 42, faces: 'Qu A R T S E Z O P I N E C L A S'.split(' '), veinIndices: [1, 10],
      });
      g.act('tracePath', { path: [0, 1, 2, 3, 6], submit: true });
      g.act('finishRound', { immediateAssay: true });
      step(2100);
      g.act('toggleAssayView', 'S11_ASSAY_BEAT3_FORENSICS');
      g.act('selectAssayTab', 'all');
      g.act('selectAssayWord', 'QUARTZ');
      step(600);
      const c = document.getElementById('sluice-canvas');
      const ctx = c.getContext('2d'), gl = ctx ? null : c.getContext('webgl2');
      const { width, height } = c;
      const xScale = width / c.clientWidth, yScale = height / c.clientHeight;
      function lum(r, g, b) {
        const linear = v => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
        return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
      }
      const samples = [];
      for (let turn = 0; turn < 4; turn++) {
        if (turn) { g.act('rotate', 1); step(480); }
        const state = g.getState();
        const rects = g.getLayoutMetrics().cellRects;
        g.step(1);
        const pixels = ctx ? ctx.getImageData(0, 0, width, height).data : new Uint8Array(width * height * 4);
        if (gl) gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        for (const i of [4, 7, 10]) {
          const r = rects.find(c => c.logicalIdx === i);
          const angle = state.cubeAngles[i] * Math.PI / 180;
          let glyph = 1, bar = 1, face = 0;
          for (let y = Math.ceil(r.y * yScale); y < (r.y + r.height) * yScale; y++) {
            for (let x = Math.ceil(r.x * xScale); x < (r.x + r.width) * xScale; x++) {
              const dx = ((x + .5) / xScale - r.cx) / r.width;
              const dy = ((y + .5) / yScale - r.cy) / r.height;
              const u = dx * Math.cos(angle) + dy * Math.sin(angle);
              const v = dy * Math.cos(angle) - dx * Math.sin(angle);
              const j = 4 * ((gl ? height - y - 1 : y) * width + x);
              const l = lum(pixels[j], pixels[j + 1], pixels[j + 2]);
              if (Math.abs(u) < .16 && Math.abs(v) < .16) {
                glyph = Math.min(glyph, l);
                if (Math.abs(l - lum(150, 155, 147)) < .003) face = l;
              }
              if (Math.abs(u) < .09 && v > (gl ? .175 : .27) && v < (gl ? .315 : .39)) bar = Math.min(bar, l);
            }
          }
          samples.push({ i, turn, rotation: state.rotation, word: state.assaySelectedWord,
            glyph: (face + .05) / (glyph + .05), bar: (face + .05) / (bar + .05) });
        }
      }
      return { samples, gpu: Boolean(gl) };
    });
    if (t.gpu || quality === '25d') t.equal(results.gpu, quality !== '25d', 'renderer exercised');
    for (const sample of results.samples) {
      t.equal(sample.word, 'QUARTZ', 'selected path');
      t.equal(sample.rotation, sample.turn, 'settled turn');
      t.expect(sample.glyph >= 7 && sample.bar >= 7, JSON.stringify(sample));
    }
  },
}));

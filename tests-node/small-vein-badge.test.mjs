import test from 'node:test';
import assert from 'node:assert/strict';

import { compute3DTopCrownLayout, paintQuartzFaceSlot } from '../src/js/board3d.js';
import { contrastRatio } from '../src/js/materials.js';

function boxesOverlap(a, b, eps = 0) {
  return a.minX < b.maxX + eps && a.maxX > b.minX - eps && a.minY < b.maxY + eps && a.maxY > b.minY - eps;
}

function makeRecCtx() {
  const ops = [];
  return {
    ops,
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    save() {}, restore() {}, clip() {}, rect() {}, translate() {}, rotate() {},
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() { ops.push({ op: 'closePath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc() {},
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, fillStyle: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, strokeStyle: this.strokeStyle }); },
    fill() { ops.push({ op: 'fill', fillStyle: this.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', strokeStyle: this.strokeStyle, lineWidth: this.lineWidth }); },
    fillText(text, x, y) { ops.push({ op: 'fillText', text, x, y, font: this.font, fillStyle: this.fillStyle }); },
    strokeText() {},
    createLinearGradient() { return { addColorStop() {} }; },
  };
}

test('W2-S1-03: compute3DTopCrownLayout sizes compact 320/360/390px 5x5 Vein pills against projected pixels with 0px glyph/baseline overlap across all 4 rotations', () => {
  const faces = ['E', 'M', 'W', 'N', 'Z', 'U', 'C', 'H', 'I', 'O', 'S', 'X', 'Qu'];
  const rotations = [0, 90, 180, 270];

  for (const projPx of [37, 43, 52]) {
    for (const face of faces) {
      for (const effAngleDeg of rotations) {
        for (const veinLabel of ['◇ 2x', '◇2', '◇3x']) {
          const lay = compute3DTopCrownLayout(256, {
            face,
            isAssay: false,
            showUnderline: true,
            isTopCrown: true,
            veinLabel,
            effAngleDeg,
            projectedCubePx: projPx,
          });
          assert.equal(lay.veinPill.compactBadge, true, `projPx=${projPx} activates compact projected-pixel badge sizing`);
          assert.ok(lay.veinPill.h > 256 * 0.165, `compact pill height (${lay.veinPill.h.toFixed(1)}) expands above fixed 16.2% (41.5px) at projPx=${projPx}`);
          assert.ok(lay.veinPill.projectedPillH >= 7.2, `projected pill height (${lay.veinPill.projectedPillH} CSS px) stays crisp at projPx=${projPx}`);
          assert.equal(lay.veinPill.displayLabel, veinLabel.includes('3') ? '◇3' : '◇2', `abbreviates ${veinLabel} before reducing type`);
          assert.ok(!boxesOverlap(lay.glyphBox, lay.veinPillGlyphLocal, 0), `0px glyph overlap on ${face}@${effAngleDeg}deg projPx=${projPx}`);
          assert.ok(!boxesOverlap(lay.underline, lay.veinPillGlyphLocal, 0), `0px underline overlap on ${face}@${effAngleDeg}deg projPx=${projPx}`);
        }
      }
    }
  }
});

test('W2-S1-03: paintQuartzFaceSlot draws separated vector diamond and crisp bold numeral on dark #063B50 field (>= 4.5:1 contrast) at compact projected sizes', () => {
  for (const [veinLabel, digit] of [['◇ 2x', '2'], ['◇3x', '3']]) {
    const ctx = makeRecCtx();
    paintQuartzFaceSlot(ctx, 0, 0, 256, {
      face: 'E',
      state: digit === '3' ? 'bridge_3x' : 'vein_2x',
      isTopCrown: true,
      showUnderline: false,
      veinLabel,
      projectedCubePx: 37,
      badgeCounterDeg: 0,
    });
    const pillRect = ctx.ops.find((o) => o.op === 'fillRect' && o.fillStyle === '#063B50');
    assert.ok(pillRect && pillRect.h >= 50, `enlarged dark pill painted (h=${pillRect?.h?.toFixed(1)})`);
    const diamondStroke = ctx.ops.find((o) => o.op === 'stroke' && o.strokeStyle === '#F4F6F5');
    assert.ok(diamondStroke, 'crisp geometric vector diamond stroked separately in #F4F6F5');
    const numDraw = ctx.ops.find((o) => o.op === 'fillText' && o.text === digit);
    assert.ok(numDraw, `bold numeral "${digit}" painted separately from diamond`);
    const numSize = Number(numDraw.font.match(/(\d+)px/)[1]);
    assert.ok(numSize >= 44, `numeral font (${numSize}px in 256px atlas) stays tall and legible`);
    // Verify numeral sits cleanly to the right of diamond center inside the dark field
    assert.ok(numDraw.x > pillRect.x + pillRect.w * 0.55, `numeral x (${numDraw.x.toFixed(1)}) separated cleanly in right lane of dark pill`);
    assert.ok(contrastRatio('#F4F6F5', '#063B50') >= 10.0, 'core contrast between #F4F6F5 ink and #063B50 field exceeds 4.5:1');
  }
});

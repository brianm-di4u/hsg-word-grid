// Targeted Node verification suite for Batch W3-B03 (W3-S1-02 & W3-S2-02):
//   - Verifies all 10 AI-painted WebP assets exist with valid RIFF/WEBP headers and zero stray PNGs in assets/
//   - Enforces per-asset, boot (<= 250 KB), and total (<= 450 KB) WebP budgets & SHA-256 manifest parity
//   - Verifies art-src/PROMPTS.md, SVG pre-paint scale overlays (CD-WF3-07), specimens.json vignette parity,
//     and built index.html ART_MANIFEST parity
//   - Unit-tests pure pixel-statistics & audit guard logic (bg-table-cedar L<=28% / contrast<=1.4:1,
//     rival edge L<=25%, and zero purple amethyst hue spikes per CD-WF1-11)

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ASSET_BUDGETS, RIVAL_IDS } from '../src/js/config.js';
import {
  ART_SPEC_REL,
  DEFAULT_AUDIT_THRESHOLDS,
  EXPECTED_ASSET_IDS,
  MANIFEST_REL,
  analyzePixelStats,
  evaluateAuditErrors,
  relativeLuminanceRgb,
  rgbToHsl,
} from '../tools/build-art.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeSolidRgba(w, h, r, g, b, a = 255) {
  const buf = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

test('W3-S1-02 / W3-S2-02: all 10 painted WebPs exist, have valid RIFF/WEBP headers, and satisfy byte & SHA-256 budgets', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, ART_SPEC_REL), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  const assetsDir = path.join(ROOT, 'assets');

  assert.equal(manifest.format, 'hsg-word-grid-art-manifest-v1');
  assert.ok(Array.isArray(manifest.files), 'manifest.files is an array');
  assert.equal(manifest.files.length, EXPECTED_ASSET_IDS.length, 'exactly 10 painted WebP assets');

  // No raw PNGs or stray images inside portal-synced assets/
  const diskFiles = fs.readdirSync(assetsDir);
  assert.equal(
    diskFiles.some((f) => f.toLowerCase().endsWith('.png')),
    false,
    'portal-synced assets/ must not contain raw PNGs',
  );

  const byId = new Map(manifest.files.map((e) => [e.id, e]));
  let bootBytes = 0;
  let totalBytes = 0;

  for (const expectedId of EXPECTED_ASSET_IDS) {
    const entry = byId.get(expectedId);
    assert.ok(entry, `manifest includes required asset ${expectedId}`);
    const specItem = spec.items.find((it) => it.id === expectedId);
    assert.ok(specItem, `art.json includes ${expectedId}`);

    const fullPath = path.join(assetsDir, entry.file);
    assert.equal(fs.existsSync(fullPath), true, `assets/${entry.file} exists on disk`);
    const buf = fs.readFileSync(fullPath);

    // Valid WebP RIFF container magic ("RIFF" .... "WEBP")
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${entry.file} has RIFF magic`);
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${entry.file} has WEBP magic`);

    // Exact byte & SHA-256 parity
    assert.equal(entry.bytes, buf.length, `${entry.file} manifest bytes match disk`);
    const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(entry.sha256, actualSha, `${entry.file} manifest sha256 matches disk`);

    // Dimensions & per-asset cap
    assert.equal(entry.w, specItem.w, `${entry.file} width matches spec`);
    assert.equal(entry.h, specItem.h, `${entry.file} height matches spec`);
    assert.ok(buf.length <= specItem.maxBytes, `${entry.file} (${buf.length} B) <= ${specItem.maxBytes} B`);

    if (entry.loadPhase === 'boot') bootBytes += buf.length;
    totalBytes += buf.length;
  }

  assert.equal(manifest.budgets.bootBytes, bootBytes, 'manifest bootBytes matches sum of boot assets');
  assert.equal(manifest.budgets.totalBytes, totalBytes, 'manifest totalBytes matches sum of all assets');
  assert.ok(bootBytes <= ASSET_BUDGETS.maxBootWebpBytes, `boot WebP ${bootBytes} B <= ${ASSET_BUDGETS.maxBootWebpBytes} B`);
  assert.ok(totalBytes <= ASSET_BUDGETS.maxTotalWebpBytes, `total WebP ${totalBytes} B <= ${ASSET_BUDGETS.maxTotalWebpBytes} B`);
});

test('W3-S1-02: PROMPTS.md provenance, pre-paint SVG overlays (CD-WF3-07), rivals & specimens vignette parity', () => {
  const promptsPath = path.join(ROOT, 'art-src', 'PROMPTS.md');
  assert.equal(fs.existsSync(promptsPath), true, 'art-src/PROMPTS.md exists');
  const prompts = fs.readFileSync(promptsPath, 'utf8');

  assert.ok(prompts.includes('Nora Holloway') && /1-pilot/i.test(prompts), 'PROMPTS.md logs 1-pilot Nora Holloway anchor');
  assert.ok(/Gemini/i.test(prompts), 'PROMPTS.md records generator provenance');
  for (const id of EXPECTED_ASSET_IDS) {
    assert.ok(prompts.includes(`${id}.webp`), `PROMPTS.md logs ${id}.webp`);
  }

  // Pre-paint human-scale SVG overlays (CD-WF3-07)
  for (const rel of ['art-src/blockouts/rival-frame-ref.svg', 'art-src/blockouts/title-scale-ref.svg']) {
    const p = path.join(ROOT, rel);
    assert.equal(fs.existsSync(p), true, `${rel} exists`);
    const svg = fs.readFileSync(p, 'utf8');
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `${rel} is valid SVG`);
  }

  // Parity with data/specimens.json tray vignettes and config.js RIVAL_IDS
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  const fileSet = new Set(manifest.files.map((f) => f.file));
  const specimens = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));
  for (const tray of specimens.trays) {
    assert.ok(fileSet.has(tray.vignette), `manifest contains specimens.json tray vignette ${tray.vignette}`);
  }
  for (const rid of RIVAL_IDS) {
    assert.ok(fileSet.has(`rival-${rid}.webp`), `manifest contains rival-${rid}.webp`);
  }

  // Built index.html inlines exact ART_MANIFEST with zero drift
  const builtHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = /<script>\s*const\s+ART_MANIFEST\s*=\s*(\{[\s\S]*?\})\s*;\s*<\/script>/.exec(builtHtml);
  assert.ok(m, 'index.html inlines ART_MANIFEST');
  assert.deepEqual(JSON.parse(m[1]), manifest, 'index.html ART_MANIFEST equals assets/manifest.json');
});

test('W3-S2-02: analyzePixelStats & evaluateAuditErrors catch cedar brightness/contrast, bright rival edge, and amethyst spikes', () => {
  // Sanity check color math
  const cedarHsl = rgbToHsl(58, 44, 33); // #3A2C21
  assert.ok(cedarHsl.l < 0.25 && cedarHsl.s < 0.3, `cedar #3A2C21 L=${cedarHsl.l.toFixed(2)} S=${cedarHsl.s.toFixed(2)}`);
  assert.ok(relativeLuminanceRgb(255, 255, 255) > 0.99 && relativeLuminanceRgb(0, 0, 0) === 0);

  // 1. Clean dark cedar passes
  const goodCedar = makeSolidRgba(64, 64, 46, 36, 28);
  const goodCedarStats = analyzePixelStats(goodCedar, 64, 64, { checkTableLocalContrast: true });
  const goodCedarErrs = evaluateAuditErrors(
    { id: 'bg-table-cedar', file: 'bg-table-cedar.webp', role: 'backdrop', w: 64, h: 64, maxBytes: 80000 },
    goodCedarStats,
    9000,
    DEFAULT_AUDIT_THRESHOLDS,
  );
  assert.deepEqual(goodCedarErrs, [], 'calm dark cedar passes audit');

  // 2. Over-bright parchment cedar FAILS L <= 28%
  const brightCedar = makeSolidRgba(64, 64, 210, 195, 165);
  const brightStats = analyzePixelStats(brightCedar, 64, 64, { checkTableLocalContrast: true });
  const brightErrs = evaluateAuditErrors(
    { id: 'bg-table-cedar', file: 'bg-table-cedar.webp', role: 'backdrop', w: 64, h: 64, maxBytes: 80000 },
    brightStats,
    9000,
  );
  assert.ok(brightErrs.some((e) => e.includes('mean lightness')), 'rejects bright cedar (> 28% L)');

  // 3. High-contrast striped dark cedar FAILS 16x16 local contrast <= 1.4:1
  const stripedCedar = makeSolidRgba(64, 64, 15, 12, 10);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      if ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0) {
        const o = (y * 64 + x) * 4;
        stripedCedar[o] = 88;
        stripedCedar[o + 1] = 74;
        stripedCedar[o + 2] = 62;
      }
    }
  }
  const stripedStats = analyzePixelStats(stripedCedar, 64, 64, { checkTableLocalContrast: true });
  const stripedErrs = evaluateAuditErrors(
    { id: 'bg-table-cedar', file: 'bg-table-cedar.webp', role: 'backdrop', w: 64, h: 64, maxBytes: 80000 },
    stripedStats,
    9000,
  );
  assert.ok(stripedErrs.some((e) => e.includes('local contrast')), `rejects high-contrast cedar (got c16=${stripedStats.localContrastP95})`);

  // 4. Bright-border rival portrait FAILS edge L <= 25%
  const brightEdgeRival = makeSolidRgba(64, 64, 180, 190, 185);
  const edgeStats = analyzePixelStats(brightEdgeRival, 64, 64, { role: 'rival' });
  const edgeErrs = evaluateAuditErrors(
    { id: 'rival-holloway', file: 'rival-holloway.webp', role: 'rival', w: 64, h: 64, maxBytes: 25600 },
    edgeStats,
    6000,
  );
  assert.ok(edgeErrs.some((e) => e.includes('edge mean lightness')), 'rejects rival portrait with bright edge (> 25% L)');

  // 5. Synthetic purple amethyst hue spike FAILS CD-WF1-11 guard
  const amethystImg = makeSolidRgba(64, 64, 31, 51, 36);
  for (let y = 16; y < 32; y++) {
    for (let x = 16; x < 32; x++) {
      const o = (y * 64 + x) * 4;
      amethystImg[o] = 155;
      amethystImg[o + 1] = 72;
      amethystImg[o + 2] = 195; // H ~ 280 deg purple amethyst
    }
  }
  const amethStats = analyzePixelStats(amethystImg, 64, 64, { role: 'backdrop' });
  const amethErrs = evaluateAuditErrors(
    { id: 'bg-title-ouachita', file: 'bg-title-ouachita.webp', role: 'backdrop', w: 64, h: 64, maxBytes: 122880 },
    amethStats,
    50000,
  );
  assert.ok(amethErrs.some((e) => e.includes('purple/amethyst')), 'rejects synthetic purple amethyst hue spike');

  // 6. Oversized file FAILS per-asset cap
  const sizeErrs = evaluateAuditErrors(
    { id: 'rival-boone', file: 'rival-boone.webp', role: 'rival', w: 64, h: 64, maxBytes: 25600 },
    analyzePixelStats(makeSolidRgba(64, 64, 20, 33, 23), 64, 64, { role: 'rival' }),
    30000,
  );
  assert.ok(sizeErrs.some((e) => e.includes('exceeds per-asset cap')), 'rejects oversized WebP');
});

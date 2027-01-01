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
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { ASSET_BUDGETS, RIVAL_IDS } from '../src/js/config.js';
import {
  ART_DATA_SCRIPT_SRC,
  ASSETS_BASE_PATH,
  MESHES_DATA_SCRIPT_SRC,
  createArtLoader,
  indexArtManifest,
  isArtDisabled,
  normalizeArtFilePath,
} from '../src/js/art.js';
import { AI_ART_CREDIT_LINE } from '../src/js/ui.js';
import { createSpecimenCaseController } from '../src/js/specimen-ui.js';
import {
  ART_DATA_REL,
  ART_SPEC_REL,
  DEFAULT_AUDIT_THRESHOLDS,
  EXPECTED_ASSET_IDS,
  EXPECTED_PBR_SPECS,
  MANIFEST_REL,
  analyzePixelStats,
  buildArtDataSource,
  compareArtMirror,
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

  // W6-S4-01 / OD-W6-01: verify all 18 Cycles-baked PBR WebP textures in assets/pbr/ & manifest.pbrFiles
  assert.ok(Array.isArray(manifest.pbrFiles), 'manifest.pbrFiles array present');
  assert.equal(manifest.pbrFiles.length, EXPECTED_PBR_SPECS.length, `all ${EXPECTED_PBR_SPECS.length} Cycles PBR WebPs indexed`);
  const pbrDir = path.join(assetsDir, 'pbr');
  assert.equal(fs.existsSync(pbrDir), true, 'assets/pbr/ exists');
  assert.equal(fs.readdirSync(pbrDir).some((f) => f.toLowerCase().endsWith('.png')), false, 'zero raw PNGs inside assets/pbr/');
  let pbrBytes = 0;
  for (const specPbr of EXPECTED_PBR_SPECS) {
    const entry = manifest.pbrFiles.find((e) => e.id === specPbr.id);
    assert.ok(entry, `manifest.pbrFiles includes ${specPbr.id}`);
    const full = path.join(assetsDir, entry.file);
    assert.equal(fs.existsSync(full), true, `assets/${entry.file} exists`);
    const buf = fs.readFileSync(full);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${entry.file} RIFF magic`);
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${entry.file} WEBP magic`);
    assert.equal(entry.bytes, buf.length, `${entry.file} exact byte parity`);
    assert.equal(entry.sha256, crypto.createHash('sha256').update(buf).digest('hex'), `${entry.file} exact sha256 parity`);
    pbrBytes += buf.length;
  }
  assert.equal(manifest.budgets.pbrBytes, pbrBytes, 'manifest pbrBytes exact sum');
  assert.ok(totalBytes + pbrBytes <= ASSET_BUDGETS.maxTotalWebpBytes, `painted + PBR WebPs (${totalBytes + pbrBytes} B) <= ${ASSET_BUDGETS.maxTotalWebpBytes} B (OD-W6-01)`);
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

function makeArtMockDom() {
  const byId = new Map();
  function createEl(tag) {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      parentNode: null,
      children,
      isConnected: true,
      decoding: '',
      complete: true,
      naturalWidth: 256,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); byId.set(String(v), el); },
      get src() { return attrs.get('src') || ''; },
      set src(v) { attrs.set('src', String(v)); },
      get className() { return Array.from(classes).join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') byId.set(String(v), el);
        if (k === 'class') el.className = String(v);
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { c.parentNode = el; children.push(c); return c; },
      focus() { doc.activeElement = el; },
    };
    return el;
  }
  const doc = {
    documentElement: createEl('html'),
    body: createEl('body'),
    activeElement: null,
    createElement: createEl,
    getElementById: (id) => byId.get(id) || null,
  };
  const app = createEl('div'); app.id = 'app'; doc.body.appendChild(app);
  const bgTable = createEl('img'); bgTable.id = 'art-bg-table'; bgTable.setAttribute('hidden', ''); app.appendChild(bgTable);
  const hero = createEl('div'); hero.id = 'title-hero'; app.appendChild(hero);
  const bgTitle = createEl('img'); bgTitle.id = 'art-bg-title'; bgTitle.setAttribute('hidden', ''); hero.appendChild(bgTitle);
  const heroSvg = createEl('svg'); heroSvg.id = 'title-hero-svg'; hero.appendChild(heroSvg);
  return doc;
}

test('W6-S6-03: art.js manifest indexing, DOM <img> boot mount, lazy non-focus-stealing rival/vignette decode, ?art=0 zero-load & 3s error settlement', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));

  // 1. Safe path normalization & manifest indexing
  assert.equal(normalizeArtFilePath('bg-title-ouachita.webp'), `${ASSETS_BASE_PATH}bg-title-ouachita.webp`);
  assert.equal(normalizeArtFilePath('./assets/rival-boone.webp'), `${ASSETS_BASE_PATH}rival-boone.webp`);
  assert.equal(normalizeArtFilePath('https://evil.example/a.webp'), null, 'rejects remote URL');
  assert.equal(normalizeArtFilePath('../secret.webp'), null, 'rejects parent traversal');

  const idx = indexArtManifest(manifest);
  assert.equal(idx.all.length, 10);
  assert.equal(idx.boot.length, 2);
  assert.equal(idx.rivals.length, 4);
  assert.equal(idx.vignettes.length, 4);

  // 2. Painted boot & lazy non-focus-stealing mounts using injectable Image().decode()
  const doc = makeArtMockDom();
  const decodedUrls = [];
  const pendingResolvers = new Map();
  class MockImage {
    constructor() { this._src = ''; this.complete = false; this.naturalWidth = 0; }
    get src() { return this._src; }
    set src(v) { this._src = String(v); decodedUrls.push(this._src); }
    decode() {
      return new Promise((resolve, reject) => {
        if (this._src.includes('rival-boone')) {
          pendingResolvers.set('boone', () => { this.complete = true; this.naturalWidth = 256; resolve(); });
          return;
        }
        if (this._src.includes('rival-mercer')) {
          pendingResolvers.set('mercer', () => { this.complete = true; this.naturalWidth = 256; resolve(); });
          return;
        }
        this.complete = true;
        this.naturalWidth = 256;
        resolve();
      });
    }
  }

  const art = createArtLoader({
    document: doc,
    window: { location: { search: '' }, Image: MockImage },
    manifest,
    Image: MockImage,
  });
  assert.equal(art.isArtDisabled(), false);
  assert.equal(art.isBootArtSettled(), false, 'bootArtSettled starts false until boot WebPs decode');
  await art.loadHeadingFont(); // headless mock settles immediately (no_dom_head)
  const bootRes = await art.loadBootArt();
  assert.equal(bootRes.loadedCount, 2);
  assert.equal(bootRes.mode, 'painted');
  assert.equal(art.isBootArtSettled(), true);
  assert.equal(art.isBootSettled(), true);
  assert.equal(art.isIdle(), true);
  assert.equal(doc.documentElement.getAttribute('data-art'), 'painted');
  assert.equal(doc.getElementById('art-bg-table').getAttribute('src'), 'assets/bg-table-cedar.webp');
  assert.equal(doc.getElementById('art-bg-table').hasAttribute('hidden'), false);
  assert.equal(doc.getElementById('art-bg-title').getAttribute('src'), 'assets/bg-title-ouachita.webp');
  assert.equal(doc.getElementById('art-bg-title').hasAttribute('hidden'), false);
  assert.equal(doc.getElementById('title-hero-svg').hasAttribute('hidden'), true, 'hides SVG fallback after painted title decodes');

  // Lazy rival mount preserves document.activeElement and prevents stale overwrite races
  const cardBtn = doc.createElement('button');
  cardBtn.id = 'rival-opt-holloway';
  const av = doc.createElement('span'); av.className = 'rival-pip__avatar';
  const rImg = doc.createElement('img'); rImg.className = 'rival-pip__img'; rImg.setAttribute('hidden', ''); rImg.setAttribute('data-art-rival', 'holloway');
  const rMono = doc.createElement('span'); rMono.className = 'rival-pip__mono';
  av.appendChild(rImg); av.appendChild(rMono); cardBtn.appendChild(av); doc.body.appendChild(cardBtn);
  cardBtn.focus();
  await art.mountRivalDrawerPortraits(cardBtn);
  assert.strictEqual(doc.activeElement, cardBtn, 'CD-WF3-12: lazy rival portrait decode must NEVER steal focus');
  assert.equal(rImg.getAttribute('src'), 'assets/rival-holloway.webp');
  assert.equal(rImg.hasAttribute('hidden'), false);
  assert.equal(rMono.hasAttribute('hidden'), true);

  // Race guard: start slow 'boone', immediately switch same slot to 'mercer', resolve 'mercer' then late 'boone'
  const pipWrap = doc.createElement('span');
  const pipImg = doc.createElement('img'); pipImg.setAttribute('hidden', '');
  const pipMono = doc.createElement('span'); pipMono.className = 'rival-pip__mono';
  pipWrap.appendChild(pipImg); pipWrap.appendChild(pipMono); doc.body.appendChild(pipWrap);
  const pBoone = art.mountRivalImg(pipImg, 'boone');
  const pMercer = art.mountRivalImg(pipImg, 'mercer');
  assert.equal(art.isIdle(), false, 'isIdle() is false while lazy rival portraits are decoding');
  pendingResolvers.get('mercer')();
  await pMercer;
  assert.equal(pipImg.getAttribute('src'), 'assets/rival-mercer.webp');
  pendingResolvers.get('boone')();
  await pBoone;
  assert.equal(pipImg.getAttribute('src'), 'assets/rival-mercer.webp', 'stale boone decode must not overwrite mercer slot');
  assert.equal(art.isIdle(), true);

  // Lazy Specimen tray vignette mount
  const vigWrap = doc.createElement('div');
  const vigImg = doc.createElement('img'); vigImg.setAttribute('hidden', '');
  const vigSvg = doc.createElement('svg'); vigSvg.className = 'tray-banner__svg';
  vigWrap.appendChild(vigImg); vigWrap.appendChild(vigSvg); doc.body.appendChild(vigWrap);
  await art.mountVignetteImg(vigImg, 'geology');
  assert.equal(vigImg.getAttribute('src'), 'assets/tray-geology.webp');
  assert.equal(vigImg.getAttribute('width'), '320');
  assert.equal(vigImg.getAttribute('height'), '180');
  assert.equal(vigImg.hasAttribute('hidden'), false);
  assert.equal(vigSvg.hasAttribute('hidden'), true);
  assert.strictEqual(doc.activeElement, cardBtn, 'vignette decode leaves focus untouched');
  art.destroy();

  // 3. ?art=0 disables ALL WebP decodes (0 Image instantiations, 0 404s, procedural mode)
  let art0Instantiations = 0;
  class ForbiddenImage { constructor() { art0Instantiations++; } }
  const doc0 = makeArtMockDom();
  const art0 = createArtLoader({
    document: doc0,
    window: { location: { search: '?art=0' }, Image: ForbiddenImage },
    manifest,
    Image: ForbiddenImage,
  });
  assert.equal(isArtDisabled({ location: { search: '?art=0' } }, manifest), true);
  assert.equal(art0.isArtDisabled(), true);
  assert.equal(doc0.documentElement.getAttribute('data-art'), 'procedural');
  await art0.loadHeadingFont();
  const boot0 = await art0.loadBootArt();
  assert.equal(boot0.mode, 'procedural');
  await art0.prefetchRivalPortraits();
  await art0.prefetchSpecimenVignettes();
  assert.equal(art0Instantiations, 0, '?art=0 must issue ZERO Image requests');
  assert.equal(doc0.getElementById('art-bg-title').hasAttribute('hidden'), true);
  assert.equal(doc0.getElementById('title-hero-svg').hasAttribute('hidden'), false);
  assert.equal(art0.isIdle(), true);
  art0.destroy();

  // 4. Error-safe timeout settlement guarantees isIdle() never deadlocks on stalled WebP decodes
  class HangingImage {
    constructor() { this.complete = false; this.naturalWidth = 0; }
    decode() { return new Promise(() => {}); }
  }
  const docHang = makeArtMockDom();
  const artHang = createArtLoader({
    document: docHang,
    window: { location: { search: '' }, Image: HangingImage },
    manifest,
    Image: HangingImage,
    settleTimeoutMs: 60,
  });
  await artHang.loadHeadingFont();
  const hangRes = await artHang.loadBootArt();
  assert.equal(hangRes.loadedCount, 0);
  assert.equal(hangRes.mode, 'procedural');
  assert.equal(artHang.isBootArtSettled(), true);
  assert.equal(artHang.isIdle(), true, 'stalled boot decode settles error-safely without deadlocking isIdle()');
  assert.equal(docHang.getElementById('title-hero-svg').hasAttribute('hidden'), false, 'procedural SVG remains visible on decode timeout');
  artHang.destroy();
});

test('W6-S6-03: Owner Decision 4/51/136 vendor-neutral AI-art credit parity & zero CSS url(../assets/)', () => {
  const expected = 'Painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository.';
  assert.equal(AI_ART_CREDIT_LINE, expected);
  assert.equal(/\b(openai|gemini|midjourney|dall-?e|finished by hand)\b/i.test(AI_ART_CREDIT_LINE), false, 'credit must be vendor-neutral and omit "finished by hand" (Owner Decisions 4, 51, 136)');

  const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  assert.ok(srcHtml.includes(`id="about-art-credit">${expected}</dd>`), 'src/index.html About screen carries exact vendor-neutral AI-art credit');

  const mainCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');
  assert.equal(/url\(\s*['"]?\.\.\/assets\//i.test(mainCss), false, 'CD-WF6-08: zero relative url(../assets/...) in src/styles/main.css');
  assert.equal(/url\(\s*['"]?assets\//i.test(mainCss), false, 'CD-WF6-08: painted WebPs mount via art.js DOM <img>, never CSS url()');
});

test('W6-S6-03: specimen-ui connects tray banner to DOM before invoking onVignetteSlot so cached vignettes mount synchronously', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  const specData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'specimens.json'), 'utf8'));
  const doc = makeArtMockDom();
  const bodyEl = doc.createElement('div');
  bodyEl.id = 'specimen-case-body';
  doc.body.appendChild(bodyEl);

  // Track real isConnected semantics so detached nodes fail applyDecodedToImg
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    Object.defineProperty(el, 'isConnected', {
      get() {
        let cur = el;
        while (cur) {
          if (cur === doc.body) return true;
          cur = cur.parentNode;
        }
        return false;
      },
    });
    return el;
  };
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);

  class InstantImg {
    constructor() { this.complete = true; this.naturalWidth = 320; }
    decode() { return Promise.resolve(); }
  }
  const art = createArtLoader({
    document: doc,
    window: { location: { search: '' }, Image: InstantImg },
    manifest,
    Image: InstantImg,
  });
  await art.prefetchSpecimenVignettes();

  const specimenUi = createSpecimenCaseController({
    document: doc,
    specimensData: specData,
    getSaveState: () => ({ specimens: {} }),
    onVignetteSlot: (imgEl, trayId, file) => art.mountVignetteImg(imgEl, trayId || file),
  });
  specimenUi.render({ trayId: 'geology' });
  await Promise.resolve();

  const bannerImg = bodyEl.children[0]?.children[0]?.children[0];
  assert.ok(bannerImg && bannerImg.tagName === 'IMG', 'tray banner mounts <img>');
  assert.equal(bannerImg.isConnected, true, 'tray banner <img> is connected to DOM');
  assert.equal(bannerImg.getAttribute('src'), 'assets/tray-geology.webp', 'prefetched vignette mounts synchronously on render');
  assert.equal(bannerImg.hasAttribute('hidden'), false, 'prefetched vignette is unhidden');
  art.destroy();
  specimenUi.destroy();
});

test('W6-S6-04 / W6-S6-12: classic-script assets/art-data.js parity & file:// untainted data-URI hydration with zero fetch()', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  const assetsDir = path.join(ROOT, 'assets');
  const artDataPath = path.join(ROOT, ART_DATA_REL);
  assert.equal(fs.existsSync(artDataPath), true, 'assets/art-data.js exists');
  const raw = fs.readFileSync(artDataPath, 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  assert.equal(raw.includes('\r'), false, 'assets/art-data.js uses strict LF line endings');
  assert.equal(/https?:\/\//i.test(code), false, 'assets/art-data.js has zero http(s) URLs');
  assert.equal(/\bfetch\s*\(/.test(code), false, 'assets/art-data.js has zero fetch() calls');

  assert.equal(raw, buildArtDataSource(assetsDir, manifest), 'assets/art-data.js matches deterministic buildArtDataSource emission byte-for-byte');
  const artParity = compareArtMirror(assetsDir, manifest, raw);
  assert.equal(artParity.ok, true, `compareArtMirror ok (${artParity.errors.join('; ')})`);

  const sandbox = { window: {} };
  vm.runInNewContext(raw, sandbox, { filename: ART_DATA_REL });
  const dataMap = sandbox.window.__HSG_ART_DATA;
  assert.ok(dataMap && typeof dataMap === 'object', 'window.__HSG_ART_DATA populated');

  const allEntries = [...manifest.files, ...manifest.pbrFiles];
  assert.equal(Object.keys(dataMap).length, allEntries.length, 'art-data.js covers all 28 painted + PBR assets');
  for (const entry of allEntries) {
    const uri = dataMap[entry.id];
    assert.ok(typeof uri === 'string' && uri.startsWith('data:image/webp;base64,'), `${entry.id} has valid WebP data URI`);
    const decoded = Buffer.from(uri.slice('data:image/webp;base64,'.length), 'base64');
    const disk = fs.readFileSync(path.join(assetsDir, entry.file));
    assert.equal(decoded.equals(disk), true, `${entry.id} data URI matches disk WebP byte-for-byte`);
  }

  // Verify createArtLoader under file:// dynamically injects classic <script defer> tags & resolves data URIs
  const doc = makeArtMockDom();
  const injectedScripts = [];
  const fileWin = { location: { protocol: 'file:', search: '' } };
  doc.head = {
    children: [],
    appendChild(node) {
      this.children.push(node);
      if (node.tagName === 'SCRIPT') injectedScripts.push(node);
      if (node.src === ART_DATA_SCRIPT_SRC) {
        fileWin.__HSG_ART_DATA = dataMap;
      } else if (node.src === MESHES_DATA_SCRIPT_SRC) {
        fileWin.__HSG_MESHES_DATA = { quartz_cube: { g: [] } };
      }
      queueMicrotask(() => node.onload && node.onload());
      return node;
    },
  };

  const decodedSrcs = [];
  class FileMockImg {
    constructor() { this._src = ''; this.complete = false; this.naturalWidth = 0; }
    get src() { return this._src; }
    set src(v) { this._src = String(v); decodedSrcs.push(this._src); }
    decode() { this.complete = true; this.naturalWidth = 512; return Promise.resolve(); }
  }
  fileWin.Image = FileMockImg;

  let tableCallbackImg = null;
  let pbrCallbackMap = null;
  const art = createArtLoader({
    document: doc,
    window: fileWin,
    manifest,
    Image: FileMockImg,
    onTableArtLoaded: (img) => { tableCallbackImg = img; },
    onPbrTexturesLoaded: (imgs) => { pbrCallbackMap = imgs; },
  });

  await art.loadHeadingFont();
  const summary = await art.loadBootArt();
  assert.equal(summary.mode, 'painted');
  assert.equal(summary.loadedCount, 2);
  assert.equal(summary.pbrLoadedCount, EXPECTED_PBR_SPECS.length);
  assert.equal(art.isIdle(), true);
  assert.deepEqual(
    injectedScripts.map((s) => ({ src: s.src, defer: s.defer })),
    [
      { src: ART_DATA_SCRIPT_SRC, defer: true },
    ],
    'W6-S6-02 (CD-WF6-27): file:// art loader injects only assets/art-data.js and leaves assets/meshes-data.js demand-gated by main.js',
  );
  assert.ok(decodedSrcs.length >= 20, 'decoded boot backdrops + 18 PBR maps');
  assert.ok(decodedSrcs.every((s) => s.startsWith('data:image/webp;base64,')), 'every file:// WebGL/DOM decode uses untainted data:image/webp URI');
  assert.ok(tableCallbackImg && tableCallbackImg.getAttribute('src').startsWith('data:image/webp;base64,'), 'onTableArtLoaded fires on file:// with untainted data URI');
  assert.ok(pbrCallbackMap && Object.keys(pbrCallbackMap).length === EXPECTED_PBR_SPECS.length, 'onPbrTexturesLoaded fires on file:// with all 18 untainted PBR maps');
  assert.equal(art.getState().fileArtDataReady, true);
  assert.equal(art.getState().fileMeshesDataReady, false, 'fileMeshesDataReady stays false until main.js loads meshes on demand for WebGL 3D');
  fileWin.__HSG_MESHES_DATA = { quartz_cube: { g: [] } };
  assert.equal(art.getState().fileMeshesDataReady, true, 'fileMeshesDataReady reflects externally demand-loaded window.__HSG_MESHES_DATA');
  art.destroy();

  // Safety guard: if assets/art-data.js fails to load on file://, raw file paths are NEVER uploaded to WebGL (zero canvas taint)
  const docFail = makeArtMockDom();
  const failWin = { location: { protocol: 'file:', search: '' }, Image: FileMockImg };
  docFail.head = {
    children: [],
    appendChild(node) {
      this.children.push(node);
      queueMicrotask(() => node.onerror && node.onerror());
      return node;
    },
  };
  let failTableCalled = false;
  let failPbrCalled = false;
  const artFail = createArtLoader({
    document: docFail,
    window: failWin,
    manifest,
    Image: FileMockImg,
    onTableArtLoaded: () => { failTableCalled = true; },
    onPbrTexturesLoaded: () => { failPbrCalled = true; },
  });
  await artFail.loadHeadingFont();
  await artFail.loadBootArt();
  assert.equal(failTableCalled, false, 'file:// never uploads non-data-URI bg-table-cedar into WebGL');
  assert.equal(failPbrCalled, false, 'file:// never uploads non-data-URI PBR images into WebGL');
  artFail.destroy();

  // Regression guard (OQ-WF6-06): deferPbr: true keeps 18 PBR decodes out of loadBootArt() until loadPbrTextures() is invoked post-DAWG,
  // while holding isIdle() === false until all 18 PBR maps settle.
  const docDefer = makeArtMockDom();
  const deferDecoded = [];
  class DeferMockImg {
    constructor() { this._src = ''; this.complete = false; this.naturalWidth = 0; }
    get src() { return this._src; }
    set src(v) { this._src = String(v); deferDecoded.push(this._src); }
    decode() { this.complete = true; this.naturalWidth = 512; return Promise.resolve(); }
  }
  let deferPbrCbCount = 0;
  const artDefer = createArtLoader({
    document: docDefer,
    window: { location: { protocol: 'http:', search: '' }, Image: DeferMockImg },
    manifest,
    Image: DeferMockImg,
    deferPbr: true,
    onPbrTexturesLoaded: (imgs) => { deferPbrCbCount = Object.keys(imgs).length; },
  });
  await artDefer.loadHeadingFont();
  const deferBoot = await artDefer.loadBootArt();
  assert.equal(deferBoot.loadedCount, 2, 'deferPbr still decodes both boot backdrops');
  assert.equal(deferBoot.pbrLoadedCount, 0, 'deferPbr skips PBR decodes during loadBootArt()');
  assert.equal(deferDecoded.length, 2, 'only 2 boot backdrops decoded before loadPbrTextures()');
  assert.equal(artDefer.isBootArtSettled(), true);
  assert.equal(artDefer.isPbrSettled(), false, 'pbrSettled stays false until loadPbrTextures() finishes');
  assert.equal(artDefer.isIdle(), false, 'isIdle() stays false until deferred PBR maps finish decoding');
  const pbrDone = await artDefer.loadPbrTextures();
  assert.equal(pbrDone.loadedCount, EXPECTED_PBR_SPECS.length);
  assert.equal(deferPbrCbCount, EXPECTED_PBR_SPECS.length);
  assert.equal(artDefer.isPbrSettled(), true);
  assert.equal(artDefer.isIdle(), true, 'isIdle() becomes true once deferred PBR maps settle');
  artDefer.destroy();
});

test('W6-S4-07: journal-cover-albedo uses blind-tooled border & spine-side quartz emblem (zero cover text sliced at desktop split rail) with byte-identical art-data mirror', () => {
  const bakeSrc = fs.readFileSync(path.join(ROOT, 'art-src/blender/bake_pbr.py'), 'utf8');
  assert.ok(bakeSrc.includes('def compose_journal_cover_albedo'), 'bake_pbr.py exports compose_journal_cover_albedo');
  assert.equal(/draw_word\(\s*['"]OUACHITA['"]/.test(bakeSrc), false, 'bake_pbr.py no longer stamps edge-bisected OUACHITA cover text');
  assert.equal(/draw_word\(\s*['"]FIELD ASSAY['"]/.test(bakeSrc), false, 'bake_pbr.py no longer stamps edge-bisected FIELD ASSAY cover text');

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  const entry = manifest.pbrFiles.find((f) => f.id === 'journal-cover-albedo');
  assert.ok(entry, 'manifest.pbrFiles indexes journal-cover-albedo');
  const webpPath = path.join(ROOT, 'assets', entry.file);
  const webpBuf = fs.readFileSync(webpPath);
  assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF', 'journal-cover-albedo.webp RIFF header');
  assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP', 'journal-cover-albedo.webp WEBP magic');
  assert.ok(webpBuf.length <= entry.maxBytes, `journal-cover-albedo.webp (${webpBuf.length} B) <= ${entry.maxBytes} B`);
  assert.equal(webpBuf.length, entry.bytes, 'manifest bytes match disk WebP');

  const artDataRaw = fs.readFileSync(path.join(ROOT, ART_DATA_REL), 'utf8');
  const parity = compareArtMirror(path.join(ROOT, 'assets'), manifest, artDataRaw);
  assert.equal(parity.ok, true, `assets/art-data.js byte-identical parity (${parity.errors.join('; ')})`);
});


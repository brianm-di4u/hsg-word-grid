// Targeted Node unit tests for W2-S5-10 (Owner-Approved Arvo Bold 700 Heading Font).
// Verifies art-src/fonts/ WOFF2 source, tools/build-fonts.mjs, vendor/font-heading.css <= 38 KB,
// zero raw .woff2 in portal-synced vendor/ (CD-WF3-11), SIL OFL 1.1 attribution in
// data/LICENSES/, vendor/OFL.txt & SAMPLES.md, zero double-shipping in index.html,
// and dynamic post-paint injection in src/js/art.js.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ASSET_BUDGETS } from '../src/js/config.js';
import {
  FONT_HEADING_FAMILY,
  FONT_HEADING_HREF,
  FONT_HEADING_SPEC,
  createArtLoader,
  isArtDisabled,
} from '../src/js/art.js';
import { HEADING_FONT_SPEC, buildFonts } from '../tools/build-fonts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('W2-S5-10: art-src/fonts/ holds valid Arvo Bold 700 WOFF2 and vendor/ holds ZERO raw .woff2 (CD-WF3-11)', () => {
  const woffPath = path.join(ROOT, 'art-src', 'fonts', HEADING_FONT_SPEC.sourceFile);
  assert.equal(fs.existsSync(woffPath), true, 'art-src/fonts/arvo-latin-700-normal.woff2 must exist');

  const buf = fs.readFileSync(woffPath);
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'wOF2', 'source font must have valid WOFF2 magic');
  assert.ok(buf.length > 10000 && buf.length < 28000, `WOFF2 size ${buf.length} B should be ~17-24 KB`);

  const vendorDir = path.join(ROOT, 'vendor');
  assert.equal(fs.existsSync(vendorDir), true, 'vendor/ directory must exist');
  const vendorFiles = fs.readdirSync(vendorDir);
  assert.equal(
    vendorFiles.some((f) => f.toLowerCase().endsWith('.woff2')),
    false,
    'CD-WF3-11: portal-synced vendor/ must never contain raw .woff2 files',
  );
  assert.ok(vendorFiles.includes('font-heading.css'), 'vendor/font-heading.css must exist');
  assert.ok(vendorFiles.includes('OFL.txt'), 'vendor/OFL.txt must exist');
});

test('W2-S5-10: vendor/font-heading.css is <= 38 KB, matches build-fonts.mjs output byte-for-byte, and carries SIL OFL 1.1 attribution', () => {
  const dry = buildFonts({ rootDir: ROOT, dryRun: true });
  assert.equal(dry.ok, true);
  assert.ok(dry.cssBytes <= ASSET_BUDGETS.maxHeadingFontCssBytes, `CSS ${dry.cssBytes} B <= ${ASSET_BUDGETS.maxHeadingFontCssBytes} B`);

  const cssPath = path.join(ROOT, 'vendor', 'font-heading.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.equal(Buffer.byteLength(css, 'utf8'), dry.cssBytes, 'committed vendor/font-heading.css matches tools/build-fonts.mjs');
  assert.ok(css.includes('font-family:"Arvo"'), 'defines Arvo family');
  assert.ok(css.includes('font-weight:700'), 'defines Bold 700 weight');
  assert.ok(css.includes('font-display:swap'), 'uses swap display with metric-matched fallback');
  assert.ok(css.includes('src:url(data:font/woff2;base64,'), 'inlines WOFF2 as base64 data URI for file:// safety');
  assert.ok(!/url\(\s*['"]?(?:https?:)?\/\//i.test(css), 'zero external URLs in vendor/font-heading.css');

  // Verify base64 payload decodes byte-for-byte back to art-src/fonts/arvo-latin-700-normal.woff2
  const m = /data:font\/woff2;base64,([A-Za-z0-9+/=]+)/.exec(css);
  assert.ok(m, 'base64 WOFF2 payload found');
  const decoded = Buffer.from(m[1], 'base64');
  const sourceBuf = fs.readFileSync(path.join(ROOT, 'art-src', 'fonts', HEADING_FONT_SPEC.sourceFile));
  assert.equal(Buffer.compare(decoded, sourceBuf), 0, 'inlined base64 payload matches source WOFF2 byte-for-byte');

  // Verify SIL OFL 1.1 attribution in data/LICENSES/, art-src/fonts/, vendor/, and SAMPLES.md
  for (const rel of ['art-src/fonts/OFL.txt', 'vendor/OFL.txt', 'data/LICENSES/Arvo-OFL.txt']) {
    const licPath = path.join(ROOT, rel);
    assert.equal(fs.existsSync(licPath), true, `${rel} must exist`);
    const lic = fs.readFileSync(licPath, 'utf8');
    assert.ok(lic.includes('SIL OPEN FONT LICENSE Version 1.1'), `${rel} contains SIL OFL 1.1 text`);
    assert.ok(lic.includes('Anton Koovit'), `${rel} preserves Anton Koovit copyright`);
  }
  const samples = fs.readFileSync(path.join(ROOT, 'SAMPLES.md'), 'utf8');
  assert.ok(samples.includes('Arvo Bold 700') && samples.includes('SIL Open Font License 1.1'), 'SAMPLES.md cites Arvo Bold 700 & SIL OFL 1.1');
  assert.ok(samples.includes('data/LICENSES/Arvo-OFL.txt'), 'SAMPLES.md points to data/LICENSES/Arvo-OFL.txt');
});

test('W2-S5-10: src/styles/main.css tunes QSHeadingFallback metrics and index.html does not double-ship WOFF2', () => {
  const mainCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');
  assert.ok(mainCss.includes('font-family:"QSHeadingFallback"'), 'defines QSHeadingFallback');
  assert.ok(mainCss.includes('font-weight:700'), 'QSHeadingFallback specifies weight 700');
  assert.ok(/size-adjust:\s*100\.8%/.test(mainCss), 'size-adjust tuned to Arvo Bold 700 metrics');
  assert.ok(/ascent-override:\s*95\.3%/.test(mainCss), 'ascent-override tuned to Arvo Bold 700 metrics');
  assert.ok(/descent-override:\s*24\.8%/.test(mainCss), 'descent-override tuned to Arvo Bold 700 metrics');
  assert.ok(mainCss.includes('--f-hd:"Arvo","QSHeadingFallback"'), 'heading font stack prioritizes Arvo then QSHeadingFallback');

  const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  assert.equal(/font-heading\.css/i.test(srcHtml), false, 'CD-WF3-11: src/index.html must not statically link font-heading.css');

  const builtHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(/data:font\/woff2/i.test(builtHtml), false, 'CD-WF3-11: built index.html must not double-ship inlined WOFF2');
});

test('W2-S5-10: src/js/art.js dynamically injects vendor/font-heading.css post-paint, is idempotent, and handles errors cleanly', async () => {
  assert.equal(FONT_HEADING_HREF, 'vendor/font-heading.css');
  assert.equal(FONT_HEADING_FAMILY, 'Arvo');
  assert.equal(FONT_HEADING_SPEC, '700 16px "Arvo"');

  assert.equal(isArtDisabled({ location: { search: '?art=0' } }, { files: [{ name: 'a.webp' }] }), true);
  assert.equal(isArtDisabled({ location: { search: '' } }, { files: [] }), true);
  assert.equal(isArtDisabled({ location: { search: '' } }, { files: [{ name: 'a.webp' }] }), false);

  // 1. Mock DOM with requestAnimationFrame post-paint scheduling & FontFaceSet
  const appended = [];
  const rafQueue = [];
  const loadCalls = [];
  const doc = {
    head: { appendChild(el) { appended.push(el); return el; } },
    querySelector: () => appended.find((el) => el.attrs?.['data-hsg-heading-font'] === 'arvo') || null,
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        rel: '',
        href: '',
        attrs: {},
        onload: null,
        onerror: null,
        setAttribute(k, v) { this.attrs[k] = v; },
      };
    },
    fonts: {
      check: () => true,
      load: async (spec) => {
        loadCalls.push(spec);
        return [{ family: 'Arvo', weight: '700', status: 'loaded' }];
      },
    },
  };
  const win = {
    location: { search: '' },
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame() {},
  };

  let settledPayload = null;
  const art = createArtLoader({ document: doc, window: win, manifest: { files: [] }, onFontSettled: (p) => { settledPayload = p; } });
  const p1 = art.loadHeadingFont();
  const p2 = art.loadHeadingFont();
  assert.strictEqual(p1, p2, 'loadHeadingFont() is idempotent');
  assert.equal(appended.length, 0, 'stylesheet injection defers until post-first-paint rAF');
  assert.equal(rafQueue.length, 1, 'one rAF scheduled for post-paint injection');

  // Fire first-paint rAF -> link injected into document.head
  rafQueue.shift()();
  assert.equal(appended.length, 1);
  assert.equal(appended[0].rel, 'stylesheet');
  assert.equal(appended[0].href, 'vendor/font-heading.css');
  assert.equal(appended[0].attrs['data-hsg-heading-font'], 'arvo');

  // Fire stylesheet onload -> document.fonts.load resolves
  appended[0].onload();
  const res = await p1;
  assert.equal(res.loaded, true);
  assert.equal(res.settled, true);
  assert.equal(art.isHeadingFontLoaded(), true);
  assert.equal(art.isBootSettled(), true);
  assert.deepEqual(loadCalls, [FONT_HEADING_SPEC]);
  assert.equal(settledPayload?.loaded, true);
  art.destroy();

  // 2. Stylesheet onerror settles cleanly without throwing
  const errAppended = [];
  const errDoc = {
    head: { appendChild(el) { errAppended.push(el); return el; } },
    querySelector: () => null,
    createElement: () => ({ rel: '', href: '', onload: null, onerror: null, setAttribute() {} }),
  };
  const errArt = createArtLoader({ document: errDoc, window: null, immediate: true });
  const errP = errArt.loadHeadingFont();
  errAppended[0].onerror();
  const errRes = await errP;
  assert.equal(errRes.loaded, false);
  assert.equal(errRes.settled, true);
  assert.equal(errRes.error, 'stylesheet_error');
  assert.equal(errArt.isBootSettled(), true);
  errArt.destroy();

  // 3. Headless mock without document.head settles synchronously
  const headlessArt = createArtLoader({ document: null, window: null });
  const hRes = await headlessArt.loadHeadingFont();
  assert.equal(hRes.skipped, true);
  assert.equal(headlessArt.isBootSettled(), true);
  headlessArt.destroy();
});

test('W5-B04 / W6-S6-01: main.css defines cross-OS Linux/Android serif fallback rules alongside Georgia metrics', () => {
  const mainCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');
  assert.ok(mainCss.includes('local("Noto Serif Bold")'), 'QSHeadingFallback includes Noto Serif Bold for Linux/Android/ChromeOS');
  assert.ok(mainCss.includes('local("Droid Serif Bold")'), 'QSHeadingFallback includes Droid Serif Bold for Android');
  assert.ok(mainCss.includes('local("Liberation Serif Bold")'), 'fallback stack includes calibrated Liberation Serif Bold');
  assert.ok(mainCss.includes('local("DejaVu Serif Bold")'), 'fallback stack includes calibrated DejaVu Serif Bold');
  assert.ok(mainCss.includes('font-family:"QSHeadingFallbackLib"'), 'defines Liberation Serif calibrated fallback family');
  assert.ok(mainCss.includes('font-family:"QSHeadingFallbackDejaVu"'), 'defines DejaVu Serif calibrated fallback family');
});

test('W5-B04 / W6-S6-02: src/js/prepaint.js hydrates #btn-continue-game synchronously for resumable saves and safely no-ops for OD1/blocked/empty storage', async () => {
  const { default: vm } = await import('node:vm');
  const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
  assert.ok(srcHtml.includes('<script src="js/prepaint.js"></script>'), 'src/index.html wires prepaint.js immediately after #screen-title');
  const code = fs.readFileSync(path.join(ROOT, 'src', 'js', 'prepaint.js'), 'utf8');

  const runPrepaint = (storageImpl) => {
    const btnAttrs = new Map([['hidden', '']]);
    const scrClasses = new Set();
    const dailyClasses = new Set();
    const metaEl = { textContent: '' };
    const els = {
      'btn-continue-game': {
        removeAttribute(k) { btnAttrs.delete(k); },
        hasAttribute(k) { return btnAttrs.has(k); },
      },
      'screen-title': {
        classList: {
          add(c) { scrClasses.add(c); },
          contains(c) { return scrClasses.has(c); },
        },
      },
      'continue-cta-meta': metaEl,
      'btn-daily-dig': {
        classList: {
          add(c) { dailyClasses.add(c); },
          contains(c) { return dailyClasses.has(c); },
        },
      },
    };
    const sandbox = {
      localStorage: storageImpl,
      document: { getElementById: (id) => els[id] || null },
      Date,
      JSON,
      Array,
      Number,
      String,
      Boolean,
      Math,
    };
    vm.runInNewContext(code, sandbox);
    return {
      btnHidden: btnAttrs.has('hidden'),
      hasContinueClass: scrClasses.has('has-continue-btn'),
      metaText: metaEl.textContent,
      dailyCoHero: dailyClasses.has('is-co-hero'),
    };
  };

  // 1. Active resumable Solo run -> reveals #btn-continue-game & .has-continue-btn & populates meta
  const activeSave = JSON.stringify({
    schemaVersion: 1,
    onboarding: { roundsCompleted: 2 },
    activeRun: {
      mode: 'solo',
      gridSize: 4,
      faces: Array(16).fill('A'),
      remainingMs: 120000,
      paused: true,
      lastSavedEpochMs: Date.now(),
      foundWords: ['QUARTZ'],
    },
  });
  const r1 = runPrepaint({ getItem: () => activeSave });
  assert.equal(r1.btnHidden, false, 'active Solo run removes hidden on #btn-continue-game');
  assert.equal(r1.hasContinueClass, true, 'active Solo run adds .has-continue-btn');
  assert.equal(r1.metaText, '4×4 Solo · 2:00 left', 'active Solo run pre-populates exact continue meta');
  assert.equal(r1.dailyCoHero, true, 'Visit 2+ pre-applies .is-co-hero on #btn-daily-dig');

  // 2. Owner Decision 1 newer schemaVersion > 1 -> stays hidden
  const od1Save = JSON.stringify({ schemaVersion: 99, activeRun: { mode: 'solo', gridSize: 4, faces: Array(16).fill('A'), remainingMs: 120000 } });
  const r2 = runPrepaint({ getItem: () => od1Save });
  assert.equal(r2.btnHidden, true, 'OD1 schemaVersion > 1 keeps #btn-continue-game hidden');
  assert.equal(r2.hasContinueClass, false, 'OD1 schemaVersion > 1 omits .has-continue-btn');

  // 3. Blocked storage throwing SecurityError -> zero errors, stays hidden
  const r3 = runPrepaint({ getItem() { throw new Error('SecurityError'); } });
  assert.equal(r3.btnHidden, true, 'blocked storage safely keeps #btn-continue-game hidden');
  assert.equal(r3.hasContinueClass, false, 'blocked storage safely omits .has-continue-btn');

  // 4. Corrupt JSON -> zero errors, stays hidden
  const r4 = runPrepaint({ getItem: () => '{bad json' });
  assert.equal(r4.btnHidden, true, 'corrupt JSON safely keeps #btn-continue-game hidden');
});

test('W5-B04 / W6-S6-03: src/js/main.js demand-gates assets/meshes-data.js and keeps late load recovery alive past 1500ms timeout', () => {
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'js', 'main.js'), 'utf8');
  const bootTail = mainJs.slice(mainJs.indexOf('art.loadBootArt()'));
  assert.equal(/^  ensureMeshesDataLoaded\(\);$/m.test(bootTail), false, 'boot must not unconditionally call ensureMeshesDataLoaded()');
  assert.ok(bootTail.includes("fallbackReason === 'meshes-not-loaded'"), 'boot guards ensureMeshesDataLoaded() behind meshes-not-loaded');
  assert.ok(mainJs.includes('const onTimeout = () =>'), 'separates timeout settlement from script load listener');
  assert.ok(mainJs.includes('tryLateUpgrade();'), 'script load listener always attempts late 3D upgrade even after timeout');
});


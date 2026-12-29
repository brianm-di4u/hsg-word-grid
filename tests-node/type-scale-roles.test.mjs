// Targeted Node unit & static contract tests for W5-S2-07 (qs-style-type-roles):
// - Heading family (--f-hd / Arvo Bold 700) used strictly on genuine semantic headings (h1-h4), never clocks/values.
// - System tabular figures (--f-ui + tabular-nums) on both clocks (#hud-timer-val, #hud-hourglass-time) and results/ledger.
// - Shared scalable typography tokens (--t-*) driven by --ui-scale with zero fixed-px font-size rules bypassing scaling.
// - Definition headwords (#assay-def-word, #wc-result-word) audited as semantic <h3> heading roles.
// - Settings controller uiScale preference normalization and reflow flags across 100%, 115%, 130%.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { computeViewportLayout, createLayoutHudController } from '../src/js/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN_CSS = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');
const SRC_HTML = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8');
const SPEC_UI = fs.readFileSync(path.join(ROOT, 'src', 'js', 'specimen-ui.js'), 'utf8');

function extractRuleBlock(css, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`${esc}\\s*\\{([^}]*)\\}`, 'g');
  const blocks = [];
  let m;
  while ((m = re.exec(css))) blocks.push(m[1]);
  return blocks.join(';');
}

test('W5-S2-07: main.css defines shared scalable --t-* type tokens and zero fixed-px font-size rules', () => {
  for (const tok of ['--t-xs', '--t-cap', '--t-meta', '--t-sub', '--t-sm', '--t-lead', '--t-body', '--t-hd4', '--t-trace']) {
    assert.ok(MAIN_CSS.includes(`${tok}:calc(`), `main.css defines scalable token ${tok}`);
    assert.ok(new RegExp(`${tok}:calc\\([0-9.]+px\\s*\\*\\s*var\\(--ui-scale\\)\\)`).test(MAIN_CSS), `${tok} scales with --ui-scale`);
  }
  const fixedPxDecls = [...MAIN_CSS.matchAll(/font-size\s*:\s*([0-9.]+px)\b/g)].map((m) => m[0]);
  assert.deepEqual(
    fixedPxDecls,
    [],
    `zero fixed-px font-size declarations should bypass --ui-scale (found: ${fixedPxDecls.join(', ')})`,
  );
  assert.ok(
    /button,input\{font-family:var\(--f-ui\)\}/.test(MAIN_CSS),
    'buttons and inputs inherit system UI font stack instead of browser-default Arial',
  );
});

test('W5-S2-07: both clocks and results use system tabular figures, never Arvo (--f-hd)', () => {
  const hgTime = extractRuleBlock(MAIN_CSS, '.hud-hourglass-card__time');
  assert.ok(hgTime.length > 0, '.hud-hourglass-card__time rule exists');
  assert.equal(hgTime.includes('--f-hd'), false, 'second desktop clock must not use heading family --f-hd');
  assert.ok(hgTime.includes('font-family:var(--f-ui)'), 'second desktop clock uses system font --f-ui');
  assert.ok(hgTime.includes('font-variant-numeric:tabular-nums'), 'second desktop clock uses tabular-nums');

  const hudNum = extractRuleBlock(MAIN_CSS, '.hud-num');
  assert.equal(hudNum.includes('--f-hd'), false, 'primary clock/score .hud-num never uses --f-hd');
  assert.ok(hudNum.includes('font-variant-numeric:tabular-nums'), '.hud-num uses tabular-nums');

  const bigScore = extractRuleBlock(MAIN_CSS, '.assay-big-score');
  assert.ok(bigScore.includes('font-family:var(--f-ui)'), '.assay-big-score uses system font --f-ui');
  assert.ok(bigScore.includes('font-variant-numeric:tabular-nums'), '.assay-big-score uses tabular-nums');

  const ledgerRow = extractRuleBlock(MAIN_CSS, '.ledger-row');
  assert.ok(ledgerRow.includes('font-variant-numeric:tabular-nums'), '.ledger-row uses tabular-nums');
  assert.ok(ledgerRow.includes('font-size:var(--t-sm)'), '.ledger-row uses scalable --t-sm');
});

test('W5-S2-07: every var(--f-hd) selector maps strictly to genuine semantic HTML headings (h1-h4)', () => {
  const hdMatches = [...MAIN_CSS.matchAll(/([^{}\n]+)\{[^}]*font-family\s*:\s*var\(--f-hd\)[^}]*\}/g)];
  const selectors = hdMatches.map((m) => m[1].trim()).sort();
  assert.deepEqual(selectors, [
    '.assay-def-card__word',
    '.assay-heading,.sheet__title',
    '.boot-title',
    '.expiry-banner__title',
    '.frontispiece-card__title',
    '.howto-card h3',
    '.specimen-card__title',
    '.title-lockup__h1',
    '.tray-banner__title',
    '.wc-result__word',
  ]);

  // Verify each selector's markup uses genuine semantic heading tags (h1..h4)
  assert.ok(/<h1 class="title-lockup__h1">/.test(SRC_HTML), 'title-lockup__h1 is <h1>');
  assert.ok(/<h2 class="boot-title">/.test(SRC_HTML), 'boot-title is <h2>');
  assert.ok(/<h2 class="expiry-banner__title">/.test(SRC_HTML), 'expiry-banner__title is <h2>');
  assert.ok(/<h2 id="assay-heading" class="assay-heading"/.test(SRC_HTML), 'assay-heading is <h2>');
  assert.ok(/<h3 id="assay-def-word" class="assay-def-card__word">/.test(SRC_HTML), 'assay-def-word audited as <h3>');
  assert.ok(/<h3 id="wc-result-word" class="wc-result__word">/.test(SRC_HTML), 'wc-result-word audited as <h3>');
  assert.ok(/<h3 class="frontispiece-card__title">/.test(SRC_HTML), 'frontispiece-card__title is <h3>');
  assert.ok(/mk\('h3',\s*'tray-banner__title'/.test(SPEC_UI), 'tray-banner__title is <h3>');
  assert.ok(/mk\('h4',\s*'specimen-card__title'/.test(SPEC_UI), 'specimen-card__title is <h4>');

  // Verify desktop hourglass time remains a non-heading span and About provenance cites headings-only accurately
  assert.ok(/<span id="hud-hourglass-time" class="hud-hourglass-card__time">/.test(SRC_HTML), 'hud-hourglass-time stays non-heading <span>');
  assert.ok(
    SRC_HTML.includes('Arvo Bold 700 by Anton Koovit (SIL Open Font License 1.1), bundled offline for headings only.'),
    'About provenance retains exact headings-only Arvo attribution',
  );
});

test('W5-S2-07: applyRootPreferences and computeViewportLayout normalize 100%/115%/130% scales cleanly', () => {
  const attrs = new Map();
  const props = new Map();
  const fakeDoc = {
    documentElement: {
      setAttribute(k, v) { attrs.set(k, v); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      style: { setProperty(k, v) { props.set(k, v); } },
    },
    getElementById: () => null,
  };
  const hud = createLayoutHudController({ document: fakeDoc, window: null });
  for (const [input, expected] of [[1, '1'], [1.15, '1.15'], [1.3, '1.3'], [0.5, '1'], [1.9, '1.3']]) {
    hud.applyRootPreferences({ uiScale: input });
    assert.equal(attrs.get('data-scale'), expected, `data-scale for ${input}`);
    assert.equal(props.get('--ui-scale'), expected, `--ui-scale for ${input}`);
  }

  for (const sc of [1.0, 1.15, 1.3]) {
    const desk = computeViewportLayout({ vw: 1280, dvh: 800, gridSize: 4, uiScale: sc });
    const mob = computeViewportLayout({ vw: 360, dvh: 560, gridSize: 5, uiScale: sc });
    assert.equal(desk.uiScale, sc);
    assert.equal(mob.uiScale, sc);
    assert.equal(mob.useShortLabels, sc >= 1.15 || mob.activeTrayPx < 356);
    assert.ok(mob.activeTrayPx >= 256, `mobile tray stays >= 256px at scale ${sc} (got ${mob.activeTrayPx})`);
  }
});

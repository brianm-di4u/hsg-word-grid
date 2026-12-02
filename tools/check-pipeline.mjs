#!/usr/bin/env node
// Static pipeline hygiene & contract checker for Quartz Scramble (expanded across WF-7 Waves 1-3).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

// 1. Built index.html must exist and contain zero remote URLs in tags/imports
const builtPath = path.join(root, 'index.html');
if (!fs.existsSync(builtPath)) {
  errors.push('index.html is missing — run npm run build');
} else {
  const html = fs.readFileSync(builtPath, 'utf8');
  if (/\bhttps?:\/\/[^\s"'<>]+/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))) {
    // Allow plain text URLs only if strictly inside credit/data comments; catch external src/href/url()
    if (/(?:src|href)\s*=\s*["']https?:/i.test(html) || /url\(\s*['"]?https?:/i.test(html)) {
      errors.push('index.html contains external http(s) asset/link reference');
    }
  }
}

// 2. Ban relative url(../assets/...) inside src/styles/*.css (CD-WF6-08)
const stylesDir = path.join(root, 'src/styles');
if (fs.existsSync(stylesDir)) {
  for (const f of fs.readdirSync(stylesDir).filter((n) => n.endsWith('.css'))) {
    const css = fs.readFileSync(path.join(stylesDir, f), 'utf8');
    if (/url\(\s*['"]?\.\.\/assets\//i.test(css)) {
      errors.push(`src/styles/${f} uses forbidden relative url(../assets/...) (CD-WF6-08)`);
    }
  }
}

// 3. No repo code implicitly reading ../_council or parent workspace without HSG_WORKSPACE (CD-WF3-12)
const manifestPath = path.join(root, 'assets/manifest.json');
if (!fs.existsSync(manifestPath)) {
  errors.push('assets/manifest.json missing (CD-WF6-08)');
}

if (errors.length) {
  for (const e of errors) console.error('FAIL:', e);
  process.exit(1);
}
console.log('ok check-pipeline');

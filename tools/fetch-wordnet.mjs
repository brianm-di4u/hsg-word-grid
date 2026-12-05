#!/usr/bin/env node
// Downloads Open English WordNet 2025/2024 (CC BY 4.0) JSON export into git-ignored data/raw/oewn/
// for build-time compilation into assets/defs-data.js (0 B at boot, 100% offline / file:// safe).
//
// Usage:
//   node tools/fetch-wordnet.mjs
//
// License: Open English WordNet — Creative Commons Attribution 4.0 International (CC BY 4.0)
//   https://en-word.net/  |  https://github.com/globalwordnet/english-wordnet

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'data', 'raw', 'oewn');
fs.mkdirSync(outDir, { recursive: true });

const existing = fs.readdirSync(outDir).filter((f) => f.endsWith('.json'));
if (existing.length > 0) {
  console.log(`ok oewn (${existing.length} json files already in data/raw/oewn/)`);
  process.exit(0);
}

const URLS = [
  // Official Open English WordNet releases on GitHub (Fastly CDN) + en-word.net mirror
  'https://github.com/globalwordnet/english-wordnet/releases/download/2025-edition/english-wordnet-2025-json.zip',
  'https://github.com/globalwordnet/english-wordnet/releases/download/2024-edition/english-wordnet-2024-json.zip',
  'https://en-word.net/static/english-wordnet-2025-json.zip',
  'https://en-word.net/static/english-wordnet-2024-json.zip',
];

let downloadedZip = null;
let usedUrl = null;
for (const url of URLS) {
  try {
    console.log(`Downloading ${url} ...`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 45000);
    const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) {
      console.warn(`  HTTP ${res.status} for ${url}`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const zipPath = path.join(outDir, 'oewn-json.zip');
    fs.writeFileSync(zipPath, buf);
    console.log(`  Downloaded ${(buf.length / (1024 * 1024)).toFixed(2)} MB`);
    downloadedZip = zipPath;
    usedUrl = url;
    break;
  } catch (err) {
    console.warn(`  Failed ${url}: ${err.message}`);
  }
}

if (!downloadedZip) {
  throw new Error('Failed to download Open English WordNet JSON archive from any mirror.');
}

execFileSync('tar', ['-xf', downloadedZip, '-C', outDir], { stdio: 'inherit' });
fs.rmSync(downloadedZip, { force: true });

const extracted = [];
const walk = (d) => {
  for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, ent.name);
    if (ent.isDirectory()) walk(p);
    else extracted.push(path.relative(outDir, p));
  }
};
walk(outDir);
console.log(`ok oewn (${extracted.length} files from ${usedUrl})`);

#!/usr/bin/env node
// Starter fact checker for Quartz Scramble (expanded in Wave 1/3 per WF-3 & WF-6 specs).
// Passes cleanly during initial scaffold when data/specimens.json does not yet exist;
// fails with --release until all 28 Specimen Case cards exist and carry ownerReviewed: true.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const specPath = path.join(root, 'data/specimens.json');
const release = process.argv.includes('--release');

if (!fs.existsSync(specPath)) {
  if (release) {
    console.error('FAIL check-facts --release: data/specimens.json missing');
    process.exit(1);
  }
  console.log('ok check-facts (scaffold: data/specimens.json pending Wave 1)');
  process.exit(0);
}

const data = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const cards = Array.isArray(data) ? data : (data.cards || []);
if (release) {
  if (cards.length !== 28) {
    console.error(`FAIL check-facts --release: expected 28 specimen cards, got ${cards.length}`);
    process.exit(1);
  }
  const unreviewed = cards.filter((c) => c.ownerReviewed !== true);
  if (unreviewed.length) {
    console.error(`FAIL check-facts --release: ${unreviewed.length} cards lack ownerReviewed: true`);
    process.exit(1);
  }
}
console.log(`ok check-facts (${cards.length} cards checked${release ? ', release mode' : ''})`);

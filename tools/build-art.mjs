#!/usr/bin/env node
// Packs raw AI-painted art from art-src/ into budgeted WebPs in assets/, writes deterministic
// assets/manifest.json (sizes + SHA-256 hashes), generates gitignored art-src/sheet.png
// (showing all 10 assets including 256px and 36x36px rival pips), and runs headless Chromium
// pixel-statistics audits (bg-table-cedar L<=28% & local contrast<=1.4:1, rival edge L<=25%,
// zero purple amethyst hue spikes across all 10 assets).
//
// Authoritative spec: WF-2 §2/§3, WF-3 §1A/§2A/§4A, WF-6 §3A/§3C, CD-WF2-12, CD-WF3-05/07, W3-S2-02.
// Usage:
//   node tools/build-art.mjs                  # pack (if raw PNGs exist) + write manifest + sheet + Chromium audit
//   node tools/build-art.mjs --audit          # audit existing assets/*.webp + manifest.json parity in Chromium
//   node tools/build-art.mjs --no-sheet       # skip writing art-src/sheet.png

import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { ASSET_BUDGETS } from '../src/js/config.js';
import { commitStagedFiles } from './build-meshes.mjs';

export const ART_SPEC_REL = 'art-src/art.json';
export const MANIFEST_REL = 'assets/manifest.json';
export const ART_DATA_REL = 'assets/art-data.js';
export const SHEET_REL = 'art-src/sheet.png';

export const DEFAULT_AUDIT_THRESHOLDS = Object.freeze({
  tableMaxMeanLightness: 0.28,
  tableMaxP95Lightness: 0.28,
  tableMaxMeanSaturation: 0.28,
  tableMaxP95LocalContrast: 1.4,
  rivalMaxEdgeMeanLightness: 0.25,
  rivalMaxEdgeP95Lightness: 0.25,
  maxAmethystPixelFraction: 0.005,
  maxBrightAmethystPixelFraction: 0.001,
});

export const EXPECTED_ASSET_IDS = Object.freeze([
  'bg-title-ouachita',
  'bg-table-cedar',
  'rival-boone',
  'rival-holloway',
  'rival-vance',
  'rival-mercer',
  'tray-geology',
  'tray-springs',
  'tray-forest',
  'tray-history',
]);

// OD-W6-01 / W6-S4-01 Cycles-baked seamless PBR texture suite packed into assets/pbr/*.webp
export const EXPECTED_PBR_SPECS = Object.freeze([
  { id: 'desk-albedo',          file: 'pbr/desk-albedo.webp',          w: 1024, h: 512, colorSpace: 'srgb',   quality: 0.86, maxBytes: 180 * 1024 },
  { id: 'desk-normal',          file: 'pbr/desk-normal.webp',          w: 512,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 140 * 1024 },
  { id: 'desk-orm',             file: 'pbr/desk-orm.webp',             w: 512,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 120 * 1024 },
  { id: 'cedar-albedo',         file: 'pbr/cedar-albedo.webp',         w: 512,  h: 256, colorSpace: 'srgb',   quality: 0.86, maxBytes: 100 * 1024 },
  { id: 'cedar-normal',         file: 'pbr/cedar-normal.webp',         w: 512,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 120 * 1024 },
  { id: 'cedar-orm',            file: 'pbr/cedar-orm.webp',            w: 256,  h: 128, colorSpace: 'linear', quality: 0.90, maxBytes: 60 * 1024 },
  { id: 'brass-albedo',         file: 'pbr/brass-albedo.webp',         w: 512,  h: 256, colorSpace: 'srgb',   quality: 0.86, maxBytes: 80 * 1024 },
  { id: 'brass-normal',         file: 'pbr/brass-normal.webp',         w: 256,  h: 128, colorSpace: 'linear', quality: 0.90, maxBytes: 60 * 1024 },
  { id: 'brass-orm',            file: 'pbr/brass-orm.webp',            w: 256,  h: 128, colorSpace: 'linear', quality: 0.90, maxBytes: 60 * 1024 },
  { id: 'compass-dial-albedo',  file: 'pbr/compass-dial-albedo.webp',  w: 512,  h: 512, colorSpace: 'srgb',   quality: 0.88, maxBytes: 120 * 1024 },
  { id: 'leather-albedo',       file: 'pbr/leather-albedo.webp',       w: 256,  h: 256, colorSpace: 'srgb',   quality: 0.86, maxBytes: 60 * 1024 },
  { id: 'leather-normal',       file: 'pbr/leather-normal.webp',       w: 256,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 80 * 1024 },
  { id: 'leather-orm',          file: 'pbr/leather-orm.webp',          w: 256,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 60 * 1024 },
  { id: 'journal-cover-albedo', file: 'pbr/journal-cover-albedo.webp', w: 512,  h: 512, colorSpace: 'srgb',   quality: 0.88, maxBytes: 120 * 1024 },
  { id: 'shale-albedo',         file: 'pbr/shale-albedo.webp',         w: 512,  h: 512, colorSpace: 'srgb',   quality: 0.86, maxBytes: 140 * 1024 },
  { id: 'shale-normal',         file: 'pbr/shale-normal.webp',         w: 256,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 80 * 1024 },
  { id: 'shale-orm',            file: 'pbr/shale-orm.webp',            w: 256,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 60 * 1024 },
  { id: 'quartz-normal',        file: 'pbr/quartz-normal.webp',        w: 256,  h: 256, colorSpace: 'linear', quality: 0.90, maxBytes: 80 * 1024 },
]);

// ── Pure sRGB / HSL / Relative Luminance & Pixel-Statistics Helpers ──────────
export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l };
}

export function relativeLuminanceRgb(r, g, b) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function percentileSorted(arr, p) {
  if (!arr.length) return 0;
  const idx = Math.min(arr.length - 1, Math.max(0, Math.floor(p * (arr.length - 1))));
  return arr[idx];
}

// Pure deterministic pixel-statistics analyzer over RGBA Uint8ClampedArray / Uint8Array.
export function analyzePixelStats(rgba, width, height, opts = {}) {
  const total = width * height;
  if (!rgba || rgba.length < total * 4 || total <= 0) {
    throw new Error(`Invalid RGBA buffer for ${width}x${height}`);
  }

  const lightnessArr = new Float32Array(total);
  const lumArr = new Float32Array(total);
  let sumL = 0;
  let sumS = 0;
  let amethystCount = 0;
  let brightAmethystCount = 0;

  const isRival = opts.role === 'rival';
  const edgeBand = Math.max(4, Math.min(16, Math.round(Math.min(width, height) * 0.047))); // ~12px on 256px
  const edgeLs = [];
  const sideSums = { top: 0, bottom: 0, left: 0, right: 0 };
  const sideCounts = { top: 0, bottom: 0, left: 0, right: 0 };

  const lowerStartY = Math.floor(height * 0.75);
  let lowerSumL = 0;
  let lowerCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      const { h, s, l } = rgbToHsl(r, g, b);
      const yLum = relativeLuminanceRgb(r, g, b);
      lightnessArr[idx] = l;
      lumArr[idx] = yLum;
      sumL += l;
      sumS += s;

      // Purple / violet / amethyst hue spike detection (CD-WF1-11, WF-3 §2A.6)
      if (h >= 255 && h <= 325 && s >= 0.22 && l >= 0.12 && l <= 0.9) {
        amethystCount++;
        if (h >= 260 && h <= 320 && s >= 0.3 && l >= 0.18) {
          brightAmethystCount++;
        }
      }

      if (y >= lowerStartY) {
        lowerSumL += l;
        lowerCount++;
      }

      if (isRival) {
        const inTop = y < edgeBand;
        const inBottom = y >= height - edgeBand;
        const inLeft = x < edgeBand;
        const inRight = x >= width - edgeBand;
        if (inTop || inBottom || inLeft || inRight) edgeLs.push(l);
        if (inTop) { sideSums.top += l; sideCounts.top++; }
        if (inBottom) { sideSums.bottom += l; sideCounts.bottom++; }
        if (inLeft) { sideSums.left += l; sideCounts.left++; }
        if (inRight) { sideSums.right += l; sideCounts.right++; }
      }
    }
  }

  const sortedL = Array.from(lightnessArr).sort((a, b) => a - b);
  const stats = {
    width,
    height,
    meanL: +(sumL / total).toFixed(4),
    p95L: +percentileSorted(sortedL, 0.95).toFixed(4),
    meanS: +(sumS / total).toFixed(4),
    amethystFraction: +(amethystCount / total).toFixed(6),
    brightAmethystFraction: +(brightAmethystCount / total).toFixed(6),
    lowerQuarterMeanL: lowerCount ? +(lowerSumL / lowerCount).toFixed(4) : 0,
  };

  if (opts.checkTableLocalContrast) {
    const blockSize = 16;
    const cols = Math.floor(width / blockSize);
    const rows = Math.floor(height / blockSize);
    const blockMeans = new Float32Array(cols * rows);
    const intraContrasts = [];

    for (let br = 0; br < rows; br++) {
      for (let bc = 0; bc < cols; bc++) {
        const vals = [];
        let bSum = 0;
        for (let dy = 0; dy < blockSize; dy++) {
          const rowOff = (br * blockSize + dy) * width + bc * blockSize;
          for (let dx = 0; dx < blockSize; dx++) {
            const v = lumArr[rowOff + dx];
            vals.push(v);
            bSum += v;
          }
        }
        vals.sort((a, b) => a - b);
        blockMeans[br * cols + bc] = bSum / vals.length;
        const yLo = percentileSorted(vals, 0.05);
        const yHi = percentileSorted(vals, 0.95);
        intraContrasts.push((yHi + 0.05) / (yLo + 0.05));
      }
    }

    const neighborContrasts = [];
    for (let br = 0; br < rows; br++) {
      for (let bc = 0; bc < cols; bc++) {
        const a = blockMeans[br * cols + bc];
        if (bc + 1 < cols) {
          const b = blockMeans[br * cols + bc + 1];
          neighborContrasts.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
        }
        if (br + 1 < rows) {
          const b = blockMeans[(br + 1) * cols + bc];
          neighborContrasts.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
        }
      }
    }

    intraContrasts.sort((a, b) => a - b);
    neighborContrasts.sort((a, b) => a - b);
    const intraP95 = percentileSorted(intraContrasts, 0.95);
    const neighborP95 = percentileSorted(neighborContrasts, 0.95);
    stats.block16IntraP95Contrast = +intraP95.toFixed(4);
    stats.block16NeighborP95Contrast = +neighborP95.toFixed(4);
    stats.localContrastP95 = +Math.max(intraP95, neighborP95).toFixed(4);
  }

  if (isRival) {
    edgeLs.sort((a, b) => a - b);
    const edgeSum = edgeLs.reduce((acc, v) => acc + v, 0);
    stats.edgeBandPx = edgeBand;
    stats.edgeMeanL = edgeLs.length ? +(edgeSum / edgeLs.length).toFixed(4) : 0;
    stats.edgeP95L = +percentileSorted(edgeLs, 0.95).toFixed(4);
    stats.edgeSidesMeanL = {
      top: sideCounts.top ? +(sideSums.top / sideCounts.top).toFixed(4) : 0,
      bottom: sideCounts.bottom ? +(sideSums.bottom / sideCounts.bottom).toFixed(4) : 0,
      left: sideCounts.left ? +(sideSums.left / sideCounts.left).toFixed(4) : 0,
      right: sideCounts.right ? +(sideSums.right / sideCounts.right).toFixed(4) : 0,
    };
  }

  return stats;
}

export function evaluateAuditErrors(item, stats, bytes, thresholds = DEFAULT_AUDIT_THRESHOLDS) {
  const errors = [];
  const t = { ...DEFAULT_AUDIT_THRESHOLDS, ...(thresholds || {}) };

  if (typeof item.maxBytes === 'number' && bytes > item.maxBytes) {
    errors.push(`${item.file}: size ${bytes} B exceeds per-asset cap ${item.maxBytes} B`);
  }
  if (stats.width !== item.w || stats.height !== item.h) {
    errors.push(`${item.file}: dimensions ${stats.width}x${stats.height} !== expected ${item.w}x${item.h}`);
  }
  if (stats.amethystFraction > t.maxAmethystPixelFraction) {
    errors.push(
      `${item.file}: purple/amethyst pixel fraction ${(stats.amethystFraction * 100).toFixed(2)}% exceeds ${(t.maxAmethystPixelFraction * 100).toFixed(2)}% cap (CD-WF1-11)`,
    );
  }
  if (stats.brightAmethystFraction > t.maxBrightAmethystPixelFraction) {
    errors.push(
      `${item.file}: bright purple/amethyst spike ${(stats.brightAmethystFraction * 100).toFixed(2)}% exceeds ${(t.maxBrightAmethystPixelFraction * 100).toFixed(2)}% cap (CD-WF1-11)`,
    );
  }

  if (item.id === 'bg-table-cedar') {
    if (stats.meanL > t.tableMaxMeanLightness) {
      errors.push(`${item.file}: mean lightness ${(stats.meanL * 100).toFixed(1)}% exceeds ${(t.tableMaxMeanLightness * 100).toFixed(0)}% cap`);
    }
    if (stats.p95L > t.tableMaxP95Lightness) {
      errors.push(`${item.file}: 95th-pct lightness ${(stats.p95L * 100).toFixed(1)}% exceeds ${(t.tableMaxP95Lightness * 100).toFixed(0)}% cap`);
    }
    if (stats.meanS > t.tableMaxMeanSaturation) {
      errors.push(`${item.file}: mean saturation ${(stats.meanS * 100).toFixed(1)}% exceeds ${(t.tableMaxMeanSaturation * 100).toFixed(0)}% cap`);
    }
    if (typeof stats.localContrastP95 === 'number' && stats.localContrastP95 > t.tableMaxP95LocalContrast) {
      errors.push(`${item.file}: 16x16 local contrast ${stats.localContrastP95.toFixed(2)}:1 exceeds ${t.tableMaxP95LocalContrast.toFixed(2)}:1 cap`);
    }
  }

  if (item.role === 'rival') {
    if (stats.edgeMeanL > t.rivalMaxEdgeMeanLightness) {
      errors.push(`${item.file}: edge mean lightness ${(stats.edgeMeanL * 100).toFixed(1)}% exceeds ${(t.rivalMaxEdgeMeanLightness * 100).toFixed(0)}% cap`);
    }
    if (stats.edgeP95L > t.rivalMaxEdgeP95Lightness) {
      errors.push(`${item.file}: edge 95th-pct lightness ${(stats.edgeP95L * 100).toFixed(1)}% exceeds ${(t.rivalMaxEdgeP95Lightness * 100).toFixed(0)}% cap`);
    }
  }

  return errors;
}

function loadPlaywright(rootDir) {
  const harnessPkg = path.join(rootDir, 'shared', 'test-harness', 'package.json');
  if (!fs.existsSync(harnessPkg)) {
    throw new Error(`Missing vendored harness package.json at ${harnessPkg}`);
  }
  const req = createRequire(harnessPkg);
  return req('playwright');
}

function mimeForExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'image/png';
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function stripCommentsForScan(code) {
  return String(code || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function hasWebpMagic(buf) {
  return (
    Buffer.isBuffer(buf)
    && buf.length >= 12
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function normalizeCleanAssetRel(file) {
  return String(file || '').replace(/^\.\/+/, '').replace(/^assets\/+/, '').replace(/\\/g, '/');
}

function readAssetBuffer(assetsDir, cleanRel, bufferOverrides) {
  if (bufferOverrides && bufferOverrides.has(cleanRel)) {
    return bufferOverrides.get(cleanRel);
  }
  const fullPath = path.join(assetsDir, cleanRel);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath);
}

// OD-W6-01 / W6-S6-04: Emit classic-script assets/art-data.js (window.__HSG_ART_DATA)
// containing base64 data-URI WebPs for painted art + Cycles PBR maps so file:// WebGL uploads remain 100% untainted.
export function buildArtDataSource(assetsDir, manifest, opts = {}) {
  const entries = [
    ...(Array.isArray(manifest?.files) ? manifest.files : []),
    ...(Array.isArray(manifest?.pbrFiles) ? manifest.pbrFiles : []),
  ];
  if (entries.length === 0) {
    throw new Error('Cannot build assets/art-data.js from empty manifest');
  }
  const bufferOverrides = opts.bufferOverrides || null;
  const dataMap = {};
  const seenIds = new Set();

  for (const entry of entries) {
    const rel = normalizeCleanAssetRel(entry?.file);
    const id = String(entry?.id || '');
    if (!id || !rel) {
      throw new Error(`Malformed manifest entry for assets/art-data.js: ${JSON.stringify(entry)}`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Duplicate asset id "${id}" in assets/manifest.json`);
    }
    seenIds.add(id);

    const buf = readAssetBuffer(assetsDir, rel, bufferOverrides);
    if (!buf) {
      throw new Error(`Missing physical WebP asset assets/${rel} for "${id}"`);
    }
    const fullPath = path.join(assetsDir, rel);
    const mime = mimeForExt(fullPath);
    if (mime === 'image/webp' && !hasWebpMagic(buf)) {
      throw new Error(`Invalid WebP RIFF/WEBP header in assets/${rel} for "${id}"`);
    }
    const expectedBytes = entry.bytes ?? entry.size;
    if (typeof expectedBytes === 'number' && buf.length !== expectedBytes) {
      throw new Error(`assets/${rel} byte size ${buf.length} !== manifest ${expectedBytes} for "${id}"`);
    }
    const expectedHash = entry.sha256 ?? entry.hash;
    if (typeof expectedHash === 'string' && expectedHash.length > 0) {
      const actualHash = sha256Hex(buf);
      if (actualHash !== expectedHash.toLowerCase()) {
        throw new Error(
          `assets/${rel} sha256 ${actualHash.slice(0, 12)} !== manifest ${expectedHash.slice(0, 12)} for "${id}"`,
        );
      }
    }
    dataMap[id] = `data:${mime};base64,${buf.toString('base64')}`;
  }
  return (
    '// GENERATED by tools/build-art.mjs (OD-W6-01 / W6-S6-04 classic-script file:// parity). Do not edit by hand.\n' +
    '// Hydrates untainted WebP data URIs on file:// for painted art and assets/pbr/*.webp (100% offline).\n' +
    `window.__HSG_ART_DATA = Object.freeze(${JSON.stringify(dataMap)});\n`
  );
}

export function compareArtMirror(assetsDir, manifest, artDataSource, opts = {}) {
  const dataLabel = opts.dataLabel || ART_DATA_REL;
  const bufferOverrides = opts.bufferOverrides || null;
  const errors = [];

  if (!manifest || !Array.isArray(manifest.files)) {
    errors.push('assets/manifest.json must contain a "files" array');
    return { ok: false, errors, count: 0 };
  }
  const entries = [
    ...manifest.files,
    ...(Array.isArray(manifest.pbrFiles) ? manifest.pbrFiles : []),
  ];

  if (typeof artDataSource !== 'string' || artDataSource.length === 0) {
    errors.push(`${dataLabel}: empty or non-string source`);
    return { ok: false, errors, count: entries.length };
  }
  if (artDataSource.includes('\r')) {
    errors.push(`${dataLabel}: must use LF line endings`);
  }
  const code = stripCommentsForScan(artDataSource);
  if (/https?:\/\//i.test(code) || /\bfetch\s*\(/.test(code)) {
    errors.push(`${dataLabel}: must be 100% offline/file://-safe (zero URLs or fetch)`);
  }

  let dataMap;
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(artDataSource, sandbox, { filename: dataLabel });
    dataMap = sandbox.window.__HSG_ART_DATA;
  } catch (e) {
    errors.push(`${dataLabel}: failed to evaluate (${e.message})`);
    return { ok: false, errors, count: entries.length };
  }

  if (!dataMap || typeof dataMap !== 'object' || Array.isArray(dataMap)) {
    errors.push(`${dataLabel}: must populate window.__HSG_ART_DATA`);
    return { ok: false, errors, count: entries.length };
  }

  const expectedIds = [];
  const expectedSet = new Set();
  for (const entry of entries) {
    const id = String(entry?.id || '');
    if (!id) {
      errors.push(`assets/manifest.json contains entry without id: ${JSON.stringify(entry)}`);
      continue;
    }
    if (expectedSet.has(id)) {
      errors.push(`assets/manifest.json contains duplicate id "${id}"`);
      continue;
    }
    expectedSet.add(id);
    expectedIds.push(id);
  }

  const actualKeys = Object.keys(dataMap);
  const actualSet = new Set(actualKeys);
  for (const id of expectedIds) {
    if (!actualSet.has(id)) {
      errors.push(`${dataLabel}: missing required asset key "${id}"`);
    }
  }
  for (const key of actualKeys) {
    if (!expectedSet.has(key)) {
      errors.push(`${dataLabel}: unexpected extra asset key "${key}" absent from assets/manifest.json`);
    }
  }

  const prefix = 'data:image/webp;base64,';
  for (const entry of entries) {
    const id = String(entry?.id || '');
    const rel = normalizeCleanAssetRel(entry?.file);
    if (!id || !rel) continue;
    const uri = dataMap[id];
    if (typeof uri !== 'string' || !uri.startsWith(prefix)) {
      errors.push(`${dataLabel}: missing valid WebP data URI for "${id}"`);
      continue;
    }
    const b64 = uri.slice(prefix.length);
    if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) {
      errors.push(`${dataLabel}: malformed base64 WebP payload for "${id}"`);
      continue;
    }
    const decodedBuf = Buffer.from(b64, 'base64');
    if (!hasWebpMagic(decodedBuf)) {
      errors.push(`${dataLabel}: decoded URI for "${id}" lacks RIFF/WEBP header`);
      continue;
    }
    const diskBuf = readAssetBuffer(assetsDir, rel, bufferOverrides);
    if (!diskBuf) {
      errors.push(`${dataLabel}: cannot verify "${id}" because physical asset assets/${rel} is missing`);
      continue;
    }
    const decodedSha = sha256Hex(decodedBuf);
    const diskSha = sha256Hex(diskBuf);
    if (decodedBuf.length !== diskBuf.length || decodedSha !== diskSha || !decodedBuf.equals(diskBuf)) {
      errors.push(
        `${dataLabel}: decoded URI for "${id}" (assets/${rel}) digest mismatch (${decodedSha.slice(0, 12)} !== disk ${diskSha.slice(0, 12)})`,
      );
    }
    const expectedBytes = entry.bytes ?? entry.size;
    if (typeof expectedBytes === 'number' && decodedBuf.length !== expectedBytes) {
      errors.push(`${dataLabel}: decoded URI bytes (${decodedBuf.length}) for "${id}" !== manifest ${expectedBytes}`);
    }
    const expectedHash = entry.sha256 ?? entry.hash;
    if (typeof expectedHash === 'string' && expectedHash.length > 0 && decodedSha !== expectedHash.toLowerCase()) {
      errors.push(
        `${dataLabel}: decoded URI sha256 (${decodedSha.slice(0, 12)}) for "${id}" !== manifest ${expectedHash.slice(0, 12)}`,
      );
    }
  }

  if (errors.length === 0) {
    const expectedSrc = buildArtDataSource(assetsDir, manifest, { bufferOverrides });
    if (artDataSource !== expectedSrc) {
      errors.push(
        `${dataLabel}: deterministic classic emission out of sync with assets/manifest.json (${sha256Hex(artDataSource).slice(0, 12)} !== expected ${sha256Hex(expectedSrc).slice(0, 12)})`,
      );
    }
  }

  return { ok: errors.length === 0, errors, count: entries.length };
}

export function emitArtDataScript(
  rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  opts = {},
) {
  const assetsDir = path.join(rootDir, 'assets');
  const manifestPath = opts.manifestPath ? path.resolve(rootDir, opts.manifestPath) : path.join(rootDir, MANIFEST_REL);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest: ${MANIFEST_REL}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const outPath = opts.outPath ? path.resolve(rootDir, opts.outPath) : path.join(rootDir, ART_DATA_REL);
  const src = buildArtDataSource(assetsDir, manifest);
  const check = compareArtMirror(assetsDir, manifest, src, {
    dataLabel: path.relative(rootDir, outPath) || ART_DATA_REL,
  });
  if (!check.ok) {
    throw new Error(`Staged art mirror validation failed: ${check.errors.join('; ')}`);
  }
  commitStagedFiles([{ targetPath: outPath, content: src }], opts);
  return {
    outPath,
    bytes: Buffer.byteLength(src, 'utf8'),
    sha256: sha256Hex(src),
    count: (manifest.files?.length || 0) + (manifest.pbrFiles?.length || 0),
  };
}

export async function buildArt(opts = {}) {
  const rootDir = opts.rootDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const auditOnly = Boolean(opts.auditOnly);
  const skipSheet = Boolean(opts.skipSheet);
  const specPath = path.join(rootDir, ART_SPEC_REL);
  const assetsDir = path.join(rootDir, 'assets');
  const artSrcDir = path.join(rootDir, 'art-src');
  const manifestPath = path.join(rootDir, MANIFEST_REL);

  if (!fs.existsSync(specPath)) {
    throw new Error(`Missing art specification: ${ART_SPEC_REL}`);
  }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const items = Array.isArray(spec.items) ? spec.items : [];
  if (items.length === 0) {
    throw new Error(`${ART_SPEC_REL} contains no asset items`);
  }

  const maxBootBytes = Math.min(
    ASSET_BUDGETS.maxBootWebpBytes,
    spec.budgets?.maxBootWebpBytes ?? ASSET_BUDGETS.maxBootWebpBytes,
  );
  const maxTotalBytes = Math.min(
    ASSET_BUDGETS.maxTotalWebpBytes,
    spec.budgets?.maxTotalWebpBytes ?? ASSET_BUDGETS.maxTotalWebpBytes,
  );
  const thresholds = { ...DEFAULT_AUDIT_THRESHOLDS, ...(spec.auditThresholds || {}) };

  fs.mkdirSync(assetsDir, { recursive: true });
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;

  const { chromium } = loadPlaywright(rootDir);
  const browser = await chromium.launch();
  const errors = [];
  const results = [];
  const stagedWebps = new Map();

  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body></body>');

    for (const item of items) {
      const rawPath = path.join(artSrcDir, item.src);
      const outPath = path.join(assetsDir, item.file);
      const cleanRel = normalizeCleanAssetRel(item.file);
      let packedFromRaw = false;
      let chosenQuality = item.quality ?? spec.defaultQuality ?? 0.82;
      let webpBuf = null;

      if (!auditOnly && fs.existsSync(rawPath)) {
        const rawUrl = `data:${mimeForExt(rawPath)};base64,${fs.readFileSync(rawPath).toString('base64')}`;
        const minQ = spec.minQuality ?? 0.56;
        let encodedBuf = null;
        let q = chosenQuality;

        while (true) {
          const b64 = await page.evaluate(async ({ url, it, quality }) => {
            const img = new Image();
            img.src = url;
            await img.decode();

            const [cx, cy, cw, ch] = it.crop || [0, 0, 1, 1];
            const sx = cx * img.naturalWidth;
            const sy = cy * img.naturalHeight;
            const sw = cw * img.naturalWidth;
            const sh = ch * img.naturalHeight;

            let src = document.createElement('canvas');
            src.width = Math.max(1, Math.round(sw));
            src.height = Math.max(1, Math.round(sh));
            src.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, src.width, src.height);

            const W = it.w;
            const H = it.h;
            const fit = it.fit || 'cover';
            const scale = fit === 'cover' ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
            const targetW = src.width * scale;
            while (src.width / 2 >= targetW) {
              const half = document.createElement('canvas');
              half.width = Math.ceil(src.width / 2);
              half.height = Math.ceil(src.height / 2);
              const hg = half.getContext('2d');
              hg.imageSmoothingQuality = 'high';
              hg.drawImage(src, 0, 0, half.width, half.height);
              src = half;
            }

            const out = document.createElement('canvas');
            out.width = W;
            out.height = H;
            const g = out.getContext('2d');
            g.imageSmoothingQuality = 'high';
            const k = fit === 'cover' ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
            const dw = src.width * k;
            const dh = src.height * k;
            g.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);

            // Stage-6 Deterministic Polish (WF-3 §2A.6)
            const polish = it.polish || {};
            if (polish.tableCalmClamp) {
              const cfg = polish.tableCalmClamp;
              const imgData = g.getImageData(0, 0, W, H);
              const p = imgData.data;
              const clampMinL = cfg.minL ?? 0.08;
              const clampMaxL = cfg.maxL ?? 0.24;
              const clampMaxS = cfg.maxS ?? 0.25;
              const pineR = 31;
              const pineG = 51;
              const pineB = 36;
              const fadeBand = cfg.pineEdgeFade ?? 0.14;

              for (let y = 0; y < H; y++) {
                const dy = (y + 0.5 - H * 0.5) / (H * 0.5);
                for (let x = 0; x < W; x++) {
                  const dx = (x + 0.5 - W * 0.5) / (W * 0.5);
                  const o = (y * W + x) * 4;
                  let r = p[o] / 255;
                  let gr = p[o + 1] / 255;
                  let b = p[o + 2] / 255;

                  const max = Math.max(r, gr, b);
                  const min = Math.min(r, gr, b);
                  let l = (max + min) * 0.5;
                  const d = max - min;
                  let s = d === 0 ? 0 : (l > 0.5 ? d / (2 - max - min) : d / (max + min));
                  let h = 0;
                  if (d !== 0) {
                    if (max === r) h = ((gr - b) / d + (gr < b ? 6 : 0)) / 6;
                    else if (max === gr) h = ((b - r) / d + 2) / 6;
                    else h = ((r - gr) / d + 4) / 6;
                  }

                  // Smoothly compress lightness & saturation into calm cedar band
                  if (l > clampMaxL) l = clampMaxL - (l - clampMaxL) * 0.12;
                  if (l < clampMinL) l = clampMinL + (l - clampMinL) * 0.25;
                  l = Math.max(clampMinL, Math.min(clampMaxL, l));
                  s = Math.min(s, clampMaxS);

                  const hue2rgb = (p1, q1, t1) => {
                    let tt = t1;
                    if (tt < 0) tt += 1;
                    if (tt > 1) tt -= 1;
                    if (tt < 1 / 6) return p1 + (q1 - p1) * 6 * tt;
                    if (tt < 1 / 2) return q1;
                    if (tt < 2 / 3) return p1 + (q1 - p1) * (2 / 3 - tt) * 6;
                    return p1;
                  };
                  let rr, gg, bb;
                  if (s === 0) {
                    rr = gg = bb = l;
                  } else {
                    const q1 = l < 0.5 ? l * (1 + s) : l + s - l * s;
                    const p1 = 2 * l - q1;
                    rr = hue2rgb(p1, q1, h + 1 / 3);
                    gg = hue2rgb(p1, q1, h);
                    bb = hue2rgb(p1, q1, h - 1 / 3);
                  }

                  let outR = rr * 255;
                  let outG = gg * 255;
                  let outB = bb * 255;

                  // Smooth elliptical radial fade into #1F3324 Ouachita pine margin (zero corner seam)
                  const rad = Math.hypot(dx, dy);
                  const startR = 1 - fadeBand * 1.8;
                  if (rad > startR) {
                    const u = Math.min(1, (rad - startR) / Math.max(0.05, 1.38 - startR));
                    const tFade = u * u * (3 - 2 * u) * 0.72;
                    outR = outR * (1 - tFade) + pineR * tFade;
                    outG = outG * (1 - tFade) + pineG * tFade;
                    outB = outB * (1 - tFade) + pineB * tFade;
                  }

                  p[o] = Math.max(0, Math.min(255, Math.round(outR)));
                  p[o + 1] = Math.max(0, Math.min(255, Math.round(outG)));
                  p[o + 2] = Math.max(0, Math.min(255, Math.round(outB)));
                }
              }
              g.putImageData(imgData, 0, 0);
            }

            if (polish.rivalEdgeVignette) {
              const cfg = polish.rivalEdgeVignette;
              const edgeColor = cfg.edgeColor || '#142117';
              const innerR = (cfg.innerRadiusRatio ?? 0.78) * (Math.min(W, H) * 0.5);
              const outerR = (cfg.outerRadiusRatio ?? 1.02) * (Math.min(W, H) * 0.5);
              const rad = g.createRadialGradient(W * 0.5, H * 0.48, innerR, W * 0.5, H * 0.5, outerR);
              rad.addColorStop(0, 'rgba(20, 33, 23, 0)');
              rad.addColorStop(0.65, 'rgba(20, 33, 23, 0.52)');
              rad.addColorStop(1, 'rgba(20, 33, 23, 0.94)');
              g.fillStyle = rad;
              g.fillRect(0, 0, W, H);

              // Subtle bottom-edge shoulder shadow feather (keeps central 78% untouched, ensures bottom edge L<=25%)
              const startY = Math.round(H * (cfg.bottomFadeStartY ?? 0.84));
              const lin = g.createLinearGradient(0, startY, 0, H);
              lin.addColorStop(0, 'rgba(20, 33, 23, 0)');
              lin.addColorStop(1, `rgba(20, 33, 23, ${cfg.bottomMaxAlpha ?? 0.86})`);
              g.fillStyle = lin;
              g.fillRect(0, startY, W, H - startY);

              // Clean 2px perimeter seal matching #142117
              g.strokeStyle = edgeColor;
              g.lineWidth = 4;
              g.strokeRect(0, 0, W, H);
            }

            if (polish.titleBottomScrim) {
              const startY = Math.round(H * 0.76);
              const lin = g.createLinearGradient(0, startY, 0, H);
              lin.addColorStop(0, 'rgba(20, 33, 23, 0)');
              lin.addColorStop(1, 'rgba(20, 33, 23, 0.58)');
              g.fillStyle = lin;
              g.fillRect(0, startY, W, H - startY);
            }

            return out.toDataURL('image/webp', quality).split(',')[1];
          }, { url: rawUrl, it: item, quality: q });

          encodedBuf = Buffer.from(b64, 'base64');
          chosenQuality = +q.toFixed(2);
          if (encodedBuf.length <= item.maxBytes || q - 0.04 < minQ) break;
          q = +(q - 0.04).toFixed(2);
        }

        stagedWebps.set(cleanRel, { targetPath: outPath, buf: encodedBuf });
        webpBuf = encodedBuf;
        packedFromRaw = true;
      }

      if (!webpBuf) {
        if (!fs.existsSync(outPath)) {
          errors.push(`Missing packed WebP assets/${item.file} (and raw source art-src/${item.src} not found)`);
          continue;
        }
        webpBuf = fs.readFileSync(outPath);
      }

      const hash = sha256Hex(webpBuf);

      if (auditOnly && existingManifest && Array.isArray(existingManifest.files)) {
        const prev = existingManifest.files.find((f) => f.file === item.file || f.id === item.id);
        if (!prev) {
          errors.push(`assets/manifest.json missing entry for ${item.file}`);
        } else {
          if (prev.bytes !== webpBuf.length) {
            errors.push(`${item.file}: disk bytes ${webpBuf.length} !== manifest ${prev.bytes}`);
          }
          if (prev.sha256 !== hash) {
            errors.push(`${item.file}: disk sha256 ${hash.slice(0, 12)} !== manifest ${String(prev.sha256 || '').slice(0, 12)}`);
          }
        }
      }

      // Decode the ACTUAL packed WebP in headless Chromium and run pixel-statistics audit
      const webpUrl = `data:image/webp;base64,${webpBuf.toString('base64')}`;
      const decoded = await page.evaluate(async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height);
        return { w: c.width, h: c.height, rgba: Array.from(d.data) };
      }, webpUrl);

      const stats = analyzePixelStats(new Uint8Array(decoded.rgba), decoded.w, decoded.h, {
        role: item.role,
        checkTableLocalContrast: item.id === 'bg-table-cedar',
      });
      const itemErrors = evaluateAuditErrors(item, stats, webpBuf.length, thresholds);
      errors.push(...itemErrors);

      results.push({
        item,
        packedFromRaw,
        quality: chosenQuality,
        bytes: webpBuf.length,
        sha256: hash,
        stats,
        errors: itemErrors,
      });
    }

    // Aggregate boot & total WebP byte budgets
    const bootBytes = results
      .filter((r) => r.item.loadPhase === 'boot')
      .reduce((acc, r) => acc + r.bytes, 0);
    const totalBytes = results.reduce((acc, r) => acc + r.bytes, 0);

    // Pack / audit OD-W6-01 Cycles PBR WebP texture suite (assets/pbr/*.webp)
    const pbrRawDir = path.join(rootDir, 'art-src', 'blender', 'renders', 'pbr');
    const pbrOutDir = path.join(assetsDir, 'pbr');
    const pbrResults = [];
    fs.mkdirSync(pbrOutDir, { recursive: true });
    for (const pbr of EXPECTED_PBR_SPECS) {
      const rawPngPath = path.join(pbrRawDir, `${pbr.id}.png`);
      const outPath = path.join(assetsDir, pbr.file);
      const cleanRel = normalizeCleanAssetRel(pbr.file);
      let packedFromRaw = false;
      let chosenQuality = pbr.quality;
      let webpBuf = null;

      if (!auditOnly && fs.existsSync(rawPngPath)) {
        const rawUrl = `data:image/png;base64,${fs.readFileSync(rawPngPath).toString('base64')}`;
        let q = pbr.quality;
        let encodedBuf = null;
        while (q >= 0.68) {
          const b64 = await page.evaluate(async ({ url, w, h, quality }) => {
            const img = new Image();
            img.src = url;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const g = c.getContext('2d');
            g.drawImage(img, 0, 0, w, h);
            return c.toDataURL('image/webp', quality).split(',')[1];
          }, { url: rawUrl, w: pbr.w, h: pbr.h, quality: q });
          encodedBuf = Buffer.from(b64, 'base64');
          chosenQuality = +q.toFixed(2);
          if (encodedBuf.length <= pbr.maxBytes || q - 0.04 < 0.68) break;
          q = +(q - 0.04).toFixed(2);
        }
        stagedWebps.set(cleanRel, { targetPath: outPath, buf: encodedBuf });
        webpBuf = encodedBuf;
        packedFromRaw = true;
      }

      if (!webpBuf) {
        if (!fs.existsSync(outPath)) {
          errors.push(`Missing packed PBR WebP assets/${pbr.file} (run art-src/blender/bake_pbr.py first)`);
          continue;
        }
        webpBuf = fs.readFileSync(outPath);
      }

      const hash = sha256Hex(webpBuf);
      if (webpBuf.length > pbr.maxBytes) {
        errors.push(`assets/${pbr.file} (${webpBuf.length} B) exceeds ${pbr.maxBytes} B PBR cap`);
      }
      if (auditOnly && existingManifest && Array.isArray(existingManifest.pbrFiles)) {
        const prev = existingManifest.pbrFiles.find((f) => f.file === pbr.file || f.id === pbr.id);
        if (!prev) {
          errors.push(`assets/manifest.json missing pbrFiles entry for ${pbr.file}`);
        } else if (prev.bytes !== webpBuf.length || prev.sha256 !== hash) {
          errors.push(`assets/${pbr.file}: disk bytes/sha256 mismatch with manifest.pbrFiles`);
        }
      }
      pbrResults.push({
        spec: pbr,
        packedFromRaw,
        quality: chosenQuality,
        bytes: webpBuf.length,
        sha256: hash,
      });
    }

    const pbrBytes = pbrResults.reduce((acc, r) => acc + r.bytes, 0);
    const totalAllWebpBytes = totalBytes + pbrBytes;

    if (bootBytes > maxBootBytes) {
      errors.push(`Boot WebP total ${bootBytes} B exceeds ${maxBootBytes} B cap (CD-WF2-12)`);
    }
    if (totalAllWebpBytes > maxTotalBytes) {
      errors.push(`Total WebP bytes (painted ${totalBytes} + pbr ${pbrBytes} = ${totalAllWebpBytes} B) exceeds ${maxTotalBytes} B cap (OD-W6-01)`);
    }

    // Check expected 10-asset completeness
    const seenIds = new Set(results.map((r) => r.item.id));
    for (const id of EXPECTED_ASSET_IDS) {
      if (!seenIds.has(id)) {
        errors.push(`Missing required WebP asset id: ${id}`);
      }
    }

    // Build deterministic manifest (no volatile timestamps so re-runs produce 0 diff)
    const manifest = {
      format: 'hsg-word-grid-art-manifest-v1',
      budgets: {
        bootBytes,
        maxBootBytes,
        totalBytes,
        pbrBytes,
        totalAllWebpBytes,
        maxTotalBytes,
      },
      files: results.map((r) => {
        const entry = {
          id: r.item.id,
          file: r.item.file,
          role: r.item.role,
          loadPhase: r.item.loadPhase,
          w: r.item.w,
          h: r.item.h,
          bytes: r.bytes,
          maxBytes: r.item.maxBytes,
          sha256: r.sha256,
        };
        if (r.item.rivalId) entry.rivalId = r.item.rivalId;
        if (r.item.trayId) entry.trayId = r.item.trayId;
        return entry;
      }),
      pbrFiles: pbrResults.map((r) => ({
        id: r.spec.id,
        file: r.spec.file,
        colorSpace: r.spec.colorSpace,
        w: r.spec.w,
        h: r.spec.h,
        bytes: r.bytes,
        maxBytes: r.spec.maxBytes,
        sha256: r.sha256,
      })),
    };

    const bufferOverrides = new Map([...stagedWebps.entries()].map(([k, v]) => [k, v.buf]));
    const artDataPath = path.join(rootDir, ART_DATA_REL);
    let artDataSrc = '';
    let artDataBytes = 0;
    if (manifest.files.length > 0 || manifest.pbrFiles.length > 0) {
      try {
        artDataSrc = buildArtDataSource(assetsDir, manifest, { bufferOverrides });
        artDataBytes = Buffer.byteLength(artDataSrc, 'utf8');
        const mirrorCheck = compareArtMirror(assetsDir, manifest, artDataSrc, { bufferOverrides });
        if (!mirrorCheck.ok) {
          errors.push(...mirrorCheck.errors);
        }
      } catch (e) {
        errors.push(`Failed to stage ${ART_DATA_REL}: ${e.message}`);
      }
    }

    if (!auditOnly) {
      if (errors.length === 0) {
        const commitEntries = [];
        for (const { targetPath, buf } of stagedWebps.values()) {
          commitEntries.push({ targetPath, content: buf });
        }
        commitEntries.push({ targetPath: manifestPath, content: JSON.stringify(manifest, null, 2) + '\n' });
        commitEntries.push({ targetPath: artDataPath, content: artDataSrc });
        commitStagedFiles(commitEntries, opts);
      }
    } else if (!fs.existsSync(artDataPath)) {
      errors.push(`Missing classic-script file:// art bundle ${ART_DATA_REL} (run node tools/build-art.mjs)`);
    } else {
      const diskArtData = fs.readFileSync(artDataPath, 'utf8');
      const diskMirrorCheck = compareArtMirror(assetsDir, manifest, diskArtData);
      if (!diskMirrorCheck.ok) {
        errors.push(...diskMirrorCheck.errors);
      }
    }

    // Generate gitignored visual review contact sheet art-src/sheet.png (256px + 36x36px rivals + backdrops + trays + 200px shelf thumb)
    let sheetWritten = false;
    if (!skipSheet && errors.length === 0 && results.length > 0) {
      const sheetInput = results.map((r) => {
        const cleanRel = normalizeCleanAssetRel(r.item.file);
        const buf = bufferOverrides.get(cleanRel) || fs.readFileSync(path.join(assetsDir, r.item.file));
        return {
          id: r.item.id,
          role: r.item.role,
          loadPhase: r.item.loadPhase,
          w: r.item.w,
          h: r.item.h,
          bytes: r.bytes,
          maxBytes: r.item.maxBytes,
          stats: r.stats,
          url: 'data:image/webp;base64,' + buf.toString('base64'),
        };
      });

      const sheetB64 = await page.evaluate(async ({ entries, bootBytes: bb, totalBytes: tb }) => {
        const imgs = new Map();
        for (const e of entries) {
          const im = new Image();
          im.src = e.url;
          await im.decode();
          imgs.set(e.id, im);
        }

        const W = 1360;
        const H = 1040;
        const c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const g = c.getContext('2d');

        // Dark Ouachita folio sheet background
        g.fillStyle = '#142117';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#EDEAE2';
        g.font = 'bold 20px system-ui, sans-serif';
        g.fillText(
          `Quartz Scramble (hsg-word-grid) — Art Contact Sheet · Boot ${(bb / 1024).toFixed(1)}/250 KB · Total ${(tb / 1024).toFixed(1)}/450 KB`,
          24,
          34,
        );

        // Section 1: 4 AI Rivals at 256x256 AND 36x36px inside 44x44px HUD pip slots
        g.fillStyle = '#BFC7B0';
        g.font = 'bold 14px system-ui, sans-serif';
        g.fillText('AI RIVAL PORTRAITS (256×256 + 36×36px INNER HUD PIP CHECK)', 24, 64);

        const rivals = entries.filter((e) => e.role === 'rival');
        rivals.forEach((e, i) => {
          const x = 24 + i * 332;
          const y = 78;
          const im = imgs.get(e.id);
          g.drawImage(im, x, y, 256, 256);

          // Subtle dashed 78% safe circle overlay on right corner badge note (draw faint indicator ring)
          g.save();
          g.strokeStyle = 'rgba(76, 227, 208, 0.35)';
          g.lineWidth = 1.5;
          g.setLineDash([5, 4]);
          g.beginPath();
          g.arc(x + 128, y + 128, 100, 0, Math.PI * 2);
          g.stroke();
          g.restore();

          // 36x36px square pip inside 44x44px #1F3324 HUD slot
          const px = x + 266;
          g.fillStyle = '#1F3324';
          g.strokeStyle = '#BFC7B0';
          g.lineWidth = 1;
          g.fillRect(px, y, 44, 44);
          g.strokeRect(px, y, 44, 44);
          g.drawImage(im, px + 4, y + 4, 36, 36);
          g.fillStyle = '#BFC7B0';
          g.font = '11px system-ui, sans-serif';
          g.fillText('36px sq', px, y + 58);

          // 36x36px circular-masked pip inside 44x44px HUD slot
          const cy = y + 76;
          g.fillStyle = '#1F3324';
          g.beginPath();
          g.arc(px + 22, cy + 22, 22, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = '#4CE3D0';
          g.stroke();
          g.save();
          g.beginPath();
          g.arc(px + 22, cy + 22, 18, 0, Math.PI * 2);
          g.clip();
          g.drawImage(im, px + 4, cy + 4, 36, 36);
          g.restore();
          g.fillStyle = '#BFC7B0';
          g.fillText('36px rnd', px, cy + 58);

          // Label + metrics
          g.fillStyle = '#EDEAE2';
          g.font = 'bold 13px system-ui, sans-serif';
          g.fillText(`${e.id} (${(e.bytes / 1024).toFixed(1)} KB)`, x, y + 274);
          g.fillStyle = '#BFC7B0';
          g.font = '12px system-ui, sans-serif';
          g.fillText(
            `edgeL=${(e.stats.edgeMeanL * 100).toFixed(1)}% p95=${(e.stats.edgeP95L * 100).toFixed(1)}% · ameth=${(e.stats.amethystFraction * 100).toFixed(2)}%`,
            x,
            y + 292,
          );
        });

        // Section 2: Boot Backdrops (Title 16:9 + 360x168 Portrait Crop + Cedar Table + 200px Shelf Thumb)
        g.fillStyle = '#BFC7B0';
        g.font = 'bold 14px system-ui, sans-serif';
        g.fillText('BOOT BACKDROPS (16:9 TITLE + PORTRAIT 30% HERO CROP + 200px SHELF + CEDAR TABLE)', 24, 404);

        const titleEntry = entries.find((e) => e.id === 'bg-title-ouachita');
        const tableEntry = entries.find((e) => e.id === 'bg-table-cedar');
        if (titleEntry) {
          const im = imgs.get(titleEntry.id);
          g.drawImage(im, 24, 418, 448, 252);
          g.fillStyle = '#EDEAE2';
          g.font = 'bold 13px system-ui, sans-serif';
          g.fillText(`bg-title-ouachita (${(titleEntry.bytes / 1024).toFixed(1)} / 120 KB)`, 24, 688);
          g.fillStyle = '#BFC7B0';
          g.font = '12px system-ui, sans-serif';
          g.fillText(
            `lower25%L=${(titleEntry.stats.lowerQuarterMeanL * 100).toFixed(1)}% · ameth=${(titleEntry.stats.amethystFraction * 100).toFixed(2)}%`,
            24,
            706,
          );

          // Portrait <=30% hero crop preview (360x168 scaled to 240x112)
          const px = 492;
          const py = 418;
          const cw = 240;
          const ch = 112;
          const scale = Math.max(cw / im.width, ch / im.height);
          const sw = cw / scale;
          const sh = ch / scale;
          g.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, px, py, cw, ch);
          g.strokeStyle = '#BFC7B0';
          g.strokeRect(px, py, cw, ch);
          g.fillStyle = '#BFC7B0';
          g.font = '12px system-ui, sans-serif';
          g.fillText('360×168 Portrait Hero Crop', px, py + ch + 16);

          // 200px shelf-separation thumbnail
          const sy = py + ch + 30;
          g.drawImage(im, px, sy, 200, 112);
          g.strokeStyle = '#8C7652';
          g.strokeRect(px, sy, 200, 112);
          g.fillText('200px Shelf Thumb', px, sy + 128);
        }

        if (tableEntry) {
          const im = imgs.get(tableEntry.id);
          g.drawImage(im, 760, 418, 403, 252);
          g.strokeStyle = '#3A2C21';
          g.strokeRect(760, 418, 403, 252);
          g.fillStyle = '#EDEAE2';
          g.font = 'bold 13px system-ui, sans-serif';
          g.fillText(`bg-table-cedar (${(tableEntry.bytes / 1024).toFixed(1)} / 80 KB)`, 760, 688);
          g.fillStyle = '#BFC7B0';
          g.font = '12px system-ui, sans-serif';
          g.fillText(
            `meanL=${(tableEntry.stats.meanL * 100).toFixed(1)}% p95L=${(tableEntry.stats.p95L * 100).toFixed(1)}% · S=${(tableEntry.stats.meanS * 100).toFixed(1)}% · contrast16=${tableEntry.stats.localContrastP95.toFixed(2)}:1`,
            760,
            706,
          );
        }

        // Section 3: 4 Specimen Tray Header Vignettes (320x180 1:1!)
        g.fillStyle = '#BFC7B0';
        g.font = 'bold 14px system-ui, sans-serif';
        g.fillText('SPECIMEN CASE TRAY HEADER VIGNETTES (320×180 ACTUAL SIZE)', 24, 748);

        const trays = entries.filter((e) => e.role === 'vignette');
        trays.forEach((e, i) => {
          const x = 24 + i * 332;
          const y = 762;
          g.drawImage(imgs.get(e.id), x, y, 320, 180);
          g.fillStyle = '#EDEAE2';
          g.font = 'bold 13px system-ui, sans-serif';
          g.fillText(`${e.id} (${(e.bytes / 1024).toFixed(1)} / 30 KB)`, x, y + 200);
          g.fillStyle = '#BFC7B0';
          g.font = '12px system-ui, sans-serif';
          g.fillText(`meanL=${(e.stats.meanL * 100).toFixed(1)}% · ameth=${(e.stats.amethystFraction * 100).toFixed(2)}%`, x, y + 218);
        });

        return c.toDataURL('image/png').split(',')[1];
      }, { entries: sheetInput, bootBytes, totalBytes });

      fs.writeFileSync(path.join(rootDir, SHEET_REL), Buffer.from(sheetB64, 'base64'));
      sheetWritten = true;
    }

    return {
      ok: errors.length === 0,
      errors,
      manifest,
      results,
      pbrResults,
      bootBytes,
      totalBytes,
      pbrBytes,
      totalAllWebpBytes,
      maxBootBytes,
      maxTotalBytes,
      artDataBytes,
      sheetWritten,
    };
  } finally {
    await browser.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.includes('--emit-data')) {
    const out = emitArtDataScript();
    console.log(`ok build-art --emit-data (${out.count} assets -> ${ART_DATA_REL}, ${(out.bytes / 1024).toFixed(1)} KB)`);
    process.exit(0);
  }
  const auditOnly = process.argv.includes('--audit') || process.argv.includes('--audit-only');
  const skipSheet = process.argv.includes('--no-sheet');
  const res = await buildArt({ auditOnly, skipSheet });

  for (const r of res.results) {
    const kb = (r.bytes / 1024).toFixed(1);
    const capKb = (r.item.maxBytes / 1024).toFixed(0);
    const modeTag = r.packedFromRaw ? `packed q=${r.quality.toFixed(2)}` : 'audited';
    const extra =
      r.item.id === 'bg-table-cedar'
        ? ` L=${(r.stats.meanL * 100).toFixed(1)}%/p95=${(r.stats.p95L * 100).toFixed(1)}% S=${(r.stats.meanS * 100).toFixed(1)}% c16=${r.stats.localContrastP95.toFixed(2)}:1`
        : r.item.role === 'rival'
          ? ` edgeL=${(r.stats.edgeMeanL * 100).toFixed(1)}%/p95=${(r.stats.edgeP95L * 100).toFixed(1)}%`
          : ` L=${(r.stats.meanL * 100).toFixed(1)}%`;
    console.log(
      `  ${modeTag.padEnd(14)} ${r.item.file.padEnd(24)} ${String(r.item.w).padStart(4)}x${String(r.item.h).padEnd(4)} ${kb.padStart(5)} / ${capKb.padStart(3)} KB  ameth=${(r.stats.amethystFraction * 100).toFixed(2)}%${extra}`,
    );
  }
  for (const r of (res.pbrResults || [])) {
    const kb = (r.bytes / 1024).toFixed(1);
    const capKb = (r.spec.maxBytes / 1024).toFixed(0);
    const modeTag = r.packedFromRaw ? `packed q=${r.quality.toFixed(2)}` : 'audited';
    console.log(
      `  ${modeTag.padEnd(14)} ${r.spec.file.padEnd(28)} ${String(r.spec.w).padStart(4)}x${String(r.spec.h).padEnd(4)} ${kb.padStart(5)} / ${capKb.padStart(3)} KB  [${r.spec.colorSpace}]`,
    );
  }
  console.log(
    `  totals         boot=${(res.bootBytes / 1024).toFixed(1)} / ${(res.maxBootBytes / 1024).toFixed(0)} KB  painted=${(res.totalBytes / 1024).toFixed(1)} KB  pbr=${((res.pbrBytes || 0) / 1024).toFixed(1)} KB  all=${((res.totalAllWebpBytes || res.totalBytes) / 1024).toFixed(1)} / ${(res.maxTotalBytes / 1024).toFixed(0)} KB  art-data=${((res.artDataBytes || 0) / 1024).toFixed(1)} KB  sheet=${res.sheetWritten ? SHEET_REL : 'skipped'}`,
  );

  if (!res.ok) {
    for (const e of res.errors) console.error('FAIL build-art:', e);
    process.exit(1);
  }
  console.log(`ok build-art${auditOnly ? ' --audit' : ''} (${res.results.length} assets verified in Chromium)`);
}

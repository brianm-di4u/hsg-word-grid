#!/usr/bin/env node
// Exports all 10 sculpted 3D pieces from art-src/blender/pieces.py to src/js/pieces-mesh.js
// via headless Blender 5.2 LTS, or renders headless Cycles studio previews + 2x5 contact sheet.
//
// Usage:
//   npm run build:meshes
//   npm run render:meshes
//   node tools/build-meshes.mjs export [src/js/pieces-mesh.js]
//   node tools/build-meshes.mjs render [outdir] [--samples 64] [--only quartz_cube,brass_loupe]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN_BLENDER_52 = 'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe';

export function resolveBlenderBin(env = process.env) {
  const fromEnv = String(env.BLENDER_BIN || env.BLENDER || '').trim();
  if (fromEnv) return fromEnv;
  if (process.platform === 'win32' && fs.existsSync(WIN_BLENDER_52)) {
    return WIN_BLENDER_52;
  }
  return 'blender';
}

export function buildBlenderEnv(env = process.env) {
  const scratchBase = path.join(os.tmpdir(), 'hsg-word-grid-blender-cache');
  const optixDir = String(env.OPTIX_CACHE_PATH || '').trim() || path.join(scratchBase, 'optix');
  const userDir = String(env.BLENDER_USER_RESOURCES || '').trim() || path.join(scratchBase, 'user');
  fs.mkdirSync(optixDir, { recursive: true });
  fs.mkdirSync(userDir, { recursive: true });
  return {
    ...env,
    OPTIX_CACHE_PATH: optixDir,
    BLENDER_USER_RESOURCES: userDir,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const bin = resolveBlenderBin(process.env);
  const env = buildBlenderEnv(process.env);
  const extra = process.argv.slice(2);
  let scriptArgs;
  if (!extra.length) {
    scriptArgs = ['export', path.join('src', 'js', 'pieces-mesh.js')];
  } else if (extra[0] === 'render' && (extra.length === 1 || extra[1].startsWith('--'))) {
    scriptArgs = ['render', path.join('art-src', 'blender', 'renders'), ...extra.slice(1)];
  } else {
    scriptArgs = extra;
  }

  const blenderArgs = [
    '-b',
    '--factory-startup',
    '--python-exit-code',
    '1',
    '--python',
    path.join('art-src', 'blender', 'pieces.py'),
    '--',
    ...scriptArgs,
  ];

  try {
    execFileSync(bin, blenderArgs, { cwd: ROOT, env, stdio: 'inherit' });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      console.error(
        `build:meshes: Blender executable "${bin}" not found. Install Blender 5.2 LTS on PATH or set BLENDER_BIN.`,
      );
      process.exit(1);
    }
    process.exit(typeof err?.status === 'number' ? err.status : 1);
  }
}

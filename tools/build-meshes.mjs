#!/usr/bin/env node
// Exports all 10 sculpted 3D pieces from art-src/blender/pieces.py to src/js/pieces-mesh.js
// and its paired classic-script mirror assets/meshes-data.js via headless Blender 5.2 LTS,
// or renders headless Cycles studio previews + 2x5 contact sheet.
//
// Usage:
//   npm run build:meshes
//   npm run render:meshes
//   node tools/build-meshes.mjs export [src/js/pieces-mesh.js] [assets/meshes-data.js | --data-out <path>]
//   node tools/build-meshes.mjs emit-data [src/js/pieces-mesh.js] [assets/meshes-data.js | --data-out <path>]
//   node tools/build-meshes.mjs render [outdir] [--samples 64] [--only quartz_cube,brass_loupe]

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN_BLENDER_52 = 'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe';
export const PIECES_MESH_REL = 'src/js/pieces-mesh.js';
export const MESHES_DATA_REL = 'assets/meshes-data.js';
export const EXPECTED_MESH_PIECE_NAMES = Object.freeze([
  'quartz_cube',
  'vein_collar',
  'sluice_tray',
  'sluice_hardware',
  'riffle_bar',
  'sluice_lid',
  'quartz_cluster',
  'brass_loupe',
  'field_journal',
  'crystal_mote',
]);

function stripCommentsForScan(code) {
  return String(code || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function decodeBase64Typed(b64, TypedCtor) {
  if (typeof b64 !== 'string' || b64.length === 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) return null;
  const buf = Buffer.from(b64, 'base64');
  if (buf.byteLength === 0 || buf.byteLength % TypedCtor.BYTES_PER_ELEMENT !== 0) return null;
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new TypedCtor(ab);
}

export function parsePiecesMeshSource(meshJsSource, label = PIECES_MESH_REL) {
  if (typeof meshJsSource !== 'string' || meshJsSource.length === 0) {
    throw new Error(`${label}: empty or non-string source`);
  }
  if (meshJsSource.includes('\r')) {
    throw new Error(`${label}: must use LF line endings`);
  }
  const code = stripCommentsForScan(meshJsSource);
  if (/https?:\/\//i.test(code) || /\bfetch\s*\(/.test(code)) {
    throw new Error(`${label}: must be 100% offline/file://-safe (zero URLs or fetch)`);
  }
  const namesMatch = /^\s*export\s+const\s+MESH_PIECE_NAMES\s*=\s*(\[[^\n]*\]);/m.exec(meshJsSource);
  const meshesMatch = /^\s*export\s+const\s+MESHES\s*=\s*(\{[\s\S]*?\});\s*$/m.exec(meshJsSource);
  if (!namesMatch || !meshesMatch) {
    throw new Error(`${label}: missing MESH_PIECE_NAMES or MESHES export`);
  }
  let names;
  let meshes;
  try {
    names = JSON.parse(namesMatch[1]);
  } catch (e) {
    throw new Error(`${label}: invalid MESH_PIECE_NAMES JSON (${e.message})`);
  }
  try {
    meshes = JSON.parse(meshesMatch[1]);
  } catch (e) {
    throw new Error(`${label}: invalid MESHES JSON (${e.message})`);
  }
  return { names, meshes, namesRaw: namesMatch[1], meshesRaw: meshesMatch[1] };
}

export function validateMeshCatalog(names, meshes, label = PIECES_MESH_REL) {
  const errors = [];
  if (!Array.isArray(names) || names.length !== EXPECTED_MESH_PIECE_NAMES.length) {
    errors.push(`${label}: MESH_PIECE_NAMES must list all ${EXPECTED_MESH_PIECE_NAMES.length} canonical pieces`);
  } else {
    for (let i = 0; i < EXPECTED_MESH_PIECE_NAMES.length; i++) {
      if (names[i] !== EXPECTED_MESH_PIECE_NAMES[i]) {
        errors.push(`${label}: MESH_PIECE_NAMES[${i}] "${names[i]}" !== expected "${EXPECTED_MESH_PIECE_NAMES[i]}"`);
      }
    }
  }
  if (!meshes || typeof meshes !== 'object' || Array.isArray(meshes)) {
    errors.push(`${label}: MESHES must be an object`);
    return { ok: false, errors };
  }

  const expectedSet = new Set(EXPECTED_MESH_PIECE_NAMES);
  const actualKeys = Object.keys(meshes);
  for (const req of EXPECTED_MESH_PIECE_NAMES) {
    if (!Object.prototype.hasOwnProperty.call(meshes, req)) {
      errors.push(`${label}: missing canonical piece "${req}"`);
    }
  }
  for (const k of actualKeys) {
    if (!expectedSet.has(k)) {
      errors.push(`${label}: unexpected extra piece "${k}"`);
    }
  }

  for (const name of EXPECTED_MESH_PIECE_NAMES) {
    const piece = meshes[name];
    if (!piece || typeof piece !== 'object') continue;
    const { lo, hi, tris, g } = piece;
    if (!Array.isArray(lo) || lo.length !== 3 || !Array.isArray(hi) || hi.length !== 3) {
      errors.push(`${label}: piece "${name}" must have 3-element lo/hi bounds`);
      continue;
    }
    let boundsValid = true;
    for (let a = 0; a < 3; a++) {
      if (!Number.isFinite(lo[a]) || !Number.isFinite(hi[a]) || hi[a] < lo[a]) {
        errors.push(`${label}: piece "${name}" invalid bounds axis ${a} (${lo[a]}..${hi[a]})`);
        boundsValid = false;
      }
    }
    if (!boundsValid) continue;
    if (!Number.isInteger(tris) || tris <= 0) {
      errors.push(`${label}: piece "${name}" must have positive integer tris`);
    }
    if (!Array.isArray(g) || g.length === 0) {
      errors.push(`${label}: piece "${name}" must have non-empty group array g`);
      continue;
    }
    let triSum = 0;
    for (let gi = 0; gi < g.length; gi++) {
      const grp = g[gi];
      const tag = `${label}: piece "${name}" group[${gi}]`;
      if (!grp || typeof grp !== 'object' || !grp.mat || typeof grp.mat.name !== 'string' || !grp.mat.name) {
        errors.push(`${tag} missing valid material metadata`);
        continue;
      }
      const pq = decodeBase64Typed(grp.p, Int16Array);
      const nq = decodeBase64Typed(grp.n, Int8Array);
      const uq = decodeBase64Typed(grp.u, Uint16Array);
      const cq = decodeBase64Typed(grp.c, Uint8Array);
      const idx = decodeBase64Typed(grp.i, Uint16Array);
      if (!pq || pq.length % 3 !== 0 || pq.length < 9) {
        errors.push(`${tag} (${grp.mat.name}) invalid position buffer`);
        continue;
      }
      const vertCount = pq.length / 3;
      if (!nq || nq.length !== vertCount * 3) errors.push(`${tag} (${grp.mat.name}) normal length mismatch`);
      if (!uq || uq.length !== vertCount * 2) errors.push(`${tag} (${grp.mat.name}) uv length mismatch`);
      if (!cq || cq.length !== vertCount * 3) errors.push(`${tag} (${grp.mat.name}) color length mismatch`);
      if (!idx || idx.length < 3 || idx.length % 3 !== 0) {
        errors.push(`${tag} (${grp.mat.name}) invalid index buffer`);
        continue;
      }
      let oob = false;
      for (let k = 0; k < idx.length; k++) {
        if (idx[k] >= vertCount) {
          errors.push(`${tag} (${grp.mat.name}) index ${idx[k]} out of bounds (vertCount=${vertCount})`);
          oob = true;
          break;
        }
      }
      if (!oob) triSum += idx.length / 3;
      if (grp.fg !== undefined && grp.fg !== null) {
        if (!Array.isArray(grp.fg)) {
          errors.push(`${tag} (${grp.mat.name}) fg must be an array`);
        } else {
          for (const fgEntry of grp.fg) {
            if (
              !fgEntry
              || !Number.isInteger(fgEntry.f)
              || !Number.isInteger(fgEntry.s)
              || !Number.isInteger(fgEntry.n)
              || fgEntry.s < 0
              || fgEntry.n < 0
              || fgEntry.s + fgEntry.n > idx.length
            ) {
              errors.push(`${tag} (${grp.mat.name}) invalid fg range`);
              break;
            }
          }
        }
      }
    }
    if (Number.isInteger(tris) && triSum !== tris) {
      errors.push(`${label}: piece "${name}" triangle count ${triSum} !== declared tris ${tris}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function buildMeshesDataSource(meshJsSource) {
  const parsed = parsePiecesMeshSource(meshJsSource, PIECES_MESH_REL);
  const valid = validateMeshCatalog(parsed.names, parsed.meshes, PIECES_MESH_REL);
  if (!valid.ok) {
    throw new Error(`Invalid mesh catalog: ${valid.errors.join('; ')}`);
  }
  return (
    '// GENERATED by tools/build-meshes.mjs from art-src/blender/pieces.py (OD-W6-01 / W6-S6-04 classic-script file:// parity). Do not edit by hand.\n' +
    '// Quantized Int16 pos / Int8 norm / Uint16 uv / Uint8 rgb crevice-AO / Uint16 idx in Blender Z-up units. Pure offline classic script.\n' +
    `window.__HSG_MESH_PIECE_NAMES = ${parsed.namesRaw};\n` +
    `window.__HSG_MESHES_DATA = ${parsed.meshesRaw};\n`
  );
}

export function compareMeshesMirror(piecesMeshSource, meshesDataSource, opts = {}) {
  const piecesLabel = opts.piecesLabel || PIECES_MESH_REL;
  const dataLabel = opts.dataLabel || MESHES_DATA_REL;
  const errors = [];

  let parsed;
  try {
    parsed = parsePiecesMeshSource(piecesMeshSource, piecesLabel);
  } catch (e) {
    errors.push(e.message);
    return { ok: false, errors, names: null, meshes: null };
  }
  const srcValid = validateMeshCatalog(parsed.names, parsed.meshes, piecesLabel);
  errors.push(...srcValid.errors);

  if (typeof meshesDataSource !== 'string' || meshesDataSource.length === 0) {
    errors.push(`${dataLabel}: empty or non-string source`);
    return { ok: false, errors, names: parsed.names, meshes: parsed.meshes };
  }
  if (meshesDataSource.includes('\r')) {
    errors.push(`${dataLabel}: must use LF line endings`);
  }
  const dataCode = stripCommentsForScan(meshesDataSource);
  if (/https?:\/\//i.test(dataCode) || /\bfetch\s*\(/.test(dataCode)) {
    errors.push(`${dataLabel}: must be 100% offline/file://-safe (zero URLs or fetch)`);
  }

  let dataNames;
  let dataMeshes;
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(meshesDataSource, sandbox, { filename: dataLabel });
    dataNames = sandbox.window.__HSG_MESH_PIECE_NAMES;
    dataMeshes = sandbox.window.__HSG_MESHES_DATA;
  } catch (e) {
    errors.push(`${dataLabel}: failed to evaluate (${e.message})`);
    return { ok: false, errors, names: parsed.names, meshes: parsed.meshes };
  }

  if (!Array.isArray(dataNames) || !dataMeshes || typeof dataMeshes !== 'object' || Array.isArray(dataMeshes)) {
    errors.push(`${dataLabel}: must populate window.__HSG_MESH_PIECE_NAMES (${EXPECTED_MESH_PIECE_NAMES.length}) & window.__HSG_MESHES_DATA`);
    return { ok: false, errors, names: parsed.names, meshes: parsed.meshes };
  }

  if (JSON.stringify(dataNames) !== JSON.stringify(parsed.names)) {
    errors.push(`${dataLabel}: __HSG_MESH_PIECE_NAMES differs from ${piecesLabel}`);
  }

  const srcKeys = Object.keys(parsed.meshes);
  const dataKeys = Object.keys(dataMeshes);
  const srcKeySet = new Set(srcKeys);
  const dataKeySet = new Set(dataKeys);
  for (const k of srcKeys) {
    if (!dataKeySet.has(k)) errors.push(`${dataLabel}: missing piece "${k}" present in ${piecesLabel}`);
  }
  for (const k of dataKeys) {
    if (!srcKeySet.has(k)) errors.push(`${dataLabel}: unexpected extra piece "${k}" absent from ${piecesLabel}`);
  }

  for (const name of parsed.names) {
    const srcPiece = parsed.meshes[name];
    const dstPiece = dataMeshes[name];
    if (!srcPiece || !dstPiece) continue;
    if (JSON.stringify(dstPiece.lo) !== JSON.stringify(srcPiece.lo)) {
      errors.push(`${dataLabel}: piece "${name}" lo bounds mismatch (${JSON.stringify(dstPiece.lo)} !== ${JSON.stringify(srcPiece.lo)} in ${piecesLabel})`);
    }
    if (JSON.stringify(dstPiece.hi) !== JSON.stringify(srcPiece.hi)) {
      errors.push(`${dataLabel}: piece "${name}" hi bounds mismatch (${JSON.stringify(dstPiece.hi)} !== ${JSON.stringify(srcPiece.hi)} in ${piecesLabel})`);
    }
    if (dstPiece.tris !== srcPiece.tris) {
      errors.push(`${dataLabel}: piece "${name}" tris mismatch (${dstPiece.tris} !== ${srcPiece.tris} in ${piecesLabel})`);
    }
    const srcGroups = Array.isArray(srcPiece.g) ? srcPiece.g : [];
    const dstGroups = Array.isArray(dstPiece.g) ? dstPiece.g : [];
    if (dstGroups.length !== srcGroups.length) {
      errors.push(`${dataLabel}: piece "${name}" group count mismatch (${dstGroups.length} !== ${srcGroups.length} in ${piecesLabel})`);
      continue;
    }
    for (let gi = 0; gi < srcGroups.length; gi++) {
      const sg = srcGroups[gi];
      const dg = dstGroups[gi];
      const gTag = `${dataLabel}: piece "${name}" group[${gi}]`;
      if (JSON.stringify(dg?.mat) !== JSON.stringify(sg?.mat)) {
        errors.push(`${gTag} material metadata mismatch vs ${piecesLabel}`);
      }
      for (const field of ['p', 'n', 'u', 'c', 'i']) {
        if (dg?.[field] !== sg?.[field]) {
          errors.push(`${gTag} attribute "${field}" payload mismatch vs ${piecesLabel}`);
        }
      }
      if (JSON.stringify(dg?.fg ?? null) !== JSON.stringify(sg?.fg ?? null)) {
        errors.push(`${gTag} face-group "fg" mismatch vs ${piecesLabel}`);
      }
    }
  }

  if (srcValid.ok) {
    const expectedDataSrc = buildMeshesDataSource(piecesMeshSource);
    if (meshesDataSource !== expectedDataSrc) {
      errors.push(
        `${dataLabel}: deterministic classic emission out of sync with ${piecesLabel} (sha256 ${sha256Hex(meshesDataSource).slice(0, 12)} !== expected ${sha256Hex(expectedDataSrc).slice(0, 12)})`,
      );
    }
  }

  return { ok: errors.length === 0, errors, names: parsed.names, meshes: parsed.meshes };
}

export function resolveMeshOutputPair(exportArg, dataArg, rootDir = ROOT) {
  const defaultMeshPath = path.resolve(rootDir, PIECES_MESH_REL);
  const defaultDataPath = path.resolve(rootDir, MESHES_DATA_REL);
  const meshPath = exportArg ? path.resolve(rootDir, exportArg) : defaultMeshPath;
  const isDefaultMesh = meshPath === defaultMeshPath;

  let dataPath;
  if (dataArg) {
    dataPath = path.resolve(rootDir, dataArg);
  } else if (isDefaultMesh) {
    dataPath = defaultDataPath;
  } else {
    const meshDir = path.dirname(meshPath);
    const parentDir = path.dirname(meshDir);
    if (path.basename(meshDir) === 'js' && path.basename(parentDir) === 'src') {
      dataPath = path.join(path.dirname(parentDir), 'assets', 'meshes-data.js');
    } else {
      dataPath = path.join(meshDir, 'meshes-data.js');
    }
  }

  if (!isDefaultMesh && dataPath === defaultDataPath) {
    throw new Error(
      `Refusing to write deployed ${MESHES_DATA_REL} from custom mesh path "${meshPath}"; couple both output paths in scratch`,
    );
  }

  return {
    meshPath,
    dataPath,
    isDefaultMesh,
    isDefaultData: dataPath === defaultDataPath,
  };
}

export function commitStagedFiles(entries, opts = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('commitStagedFiles requires at least one entry');
  }
  const nonce = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const staged = [];
  const backups = [];

  try {
    for (let i = 0; i < entries.length; i++) {
      const { targetPath, content } = entries[i];
      const absTarget = path.resolve(targetPath);
      const dir = path.dirname(absTarget);
      const base = path.basename(absTarget);
      fs.mkdirSync(dir, { recursive: true });
      const stagedPath = path.join(dir, `.${base}.stage-${nonce}-${i}`);
      const backupPath = path.join(dir, `.${base}.bak-${nonce}-${i}`);
      if (Buffer.isBuffer(content)) fs.writeFileSync(stagedPath, content);
      else fs.writeFileSync(stagedPath, String(content), 'utf8');
      staged.push({ targetPath: absTarget, stagedPath, backupPath });
    }

    if (typeof opts.onBeforeCommit === 'function') {
      opts.onBeforeCommit(staged.map((s) => ({ targetPath: s.targetPath, stagedPath: s.stagedPath })));
    }

    for (let i = 0; i < staged.length; i++) {
      const item = staged[i];
      const existed = fs.existsSync(item.targetPath);
      if (existed) {
        fs.renameSync(item.targetPath, item.backupPath);
      }
      backups.push({ ...item, existed });
      fs.renameSync(item.stagedPath, item.targetPath);
      if (typeof opts.onAfterCommitIndex === 'function') {
        opts.onAfterCommitIndex(i, item);
      }
    }

    for (const b of backups) {
      if (b.existed && fs.existsSync(b.backupPath)) {
        fs.rmSync(b.backupPath, { force: true });
      }
    }
  } catch (err) {
    for (let i = backups.length - 1; i >= 0; i--) {
      const b = backups[i];
      try {
        if (fs.existsSync(b.targetPath)) fs.rmSync(b.targetPath, { force: true });
        if (b.existed && fs.existsSync(b.backupPath)) fs.renameSync(b.backupPath, b.targetPath);
      } catch {
        // Best-effort rollback for remaining entries
      }
    }
    for (const item of staged) {
      try { if (fs.existsSync(item.stagedPath)) fs.rmSync(item.stagedPath, { force: true }); } catch {}
      try { if (fs.existsSync(item.backupPath)) fs.rmSync(item.backupPath, { force: true }); } catch {}
    }
    throw err;
  }
}

export function emitMeshesDataScript(meshJsPath, outDataJsPath, opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const pair = resolveMeshOutputPair(meshJsPath || PIECES_MESH_REL, outDataJsPath, rootDir);
  if (!fs.existsSync(pair.meshPath)) {
    throw new Error(`Missing exported mesh bundle: ${pair.meshPath}`);
  }
  const meshJsSrc = fs.readFileSync(pair.meshPath, 'utf8');
  const outSrc = buildMeshesDataSource(meshJsSrc);
  const check = compareMeshesMirror(meshJsSrc, outSrc, {
    piecesLabel: path.relative(rootDir, pair.meshPath) || PIECES_MESH_REL,
    dataLabel: path.relative(rootDir, pair.dataPath) || MESHES_DATA_REL,
  });
  if (!check.ok) {
    throw new Error(`Staged mesh mirror validation failed: ${check.errors.join('; ')}`);
  }
  commitStagedFiles([{ targetPath: pair.dataPath, content: outSrc }], opts);
  return {
    meshPath: pair.meshPath,
    outPath: pair.dataPath,
    bytes: Buffer.byteLength(outSrc, 'utf8'),
    sha256: sha256Hex(outSrc),
  };
}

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

export function runMeshExport(opts = {}) {
  const rootDir = opts.rootDir || ROOT;
  const pair = resolveMeshOutputPair(opts.exportTarget, opts.dataOut, rootDir);
  const nonce = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const meshDir = path.dirname(pair.meshPath);
  fs.mkdirSync(meshDir, { recursive: true });
  const stagedMeshPath = path.join(meshDir, `.${path.basename(pair.meshPath)}.blender-${nonce}`);

  try {
    const bin = opts.blenderBin || resolveBlenderBin(opts.env || process.env);
    const env = buildBlenderEnv(opts.env || process.env);
    const blenderArgs = [
      '-b',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      path.join('art-src', 'blender', 'pieces.py'),
      '--',
      'export',
      stagedMeshPath,
    ];
    if (typeof opts.execBlender === 'function') {
      opts.execBlender({ bin, args: blenderArgs, stagedMeshPath, cwd: rootDir, env });
    } else {
      execFileSync(bin, blenderArgs, { cwd: rootDir, env, stdio: 'inherit' });
    }

    if (!fs.existsSync(stagedMeshPath)) {
      throw new Error(`Blender export did not produce staged mesh bundle: ${stagedMeshPath}`);
    }
    const meshSrc = fs.readFileSync(stagedMeshPath, 'utf8');
    const dataSrc = buildMeshesDataSource(meshSrc);
    const parity = compareMeshesMirror(meshSrc, dataSrc, {
      piecesLabel: path.relative(rootDir, pair.meshPath) || PIECES_MESH_REL,
      dataLabel: path.relative(rootDir, pair.dataPath) || MESHES_DATA_REL,
    });
    if (!parity.ok) {
      throw new Error(`Staged mesh export validation failed: ${parity.errors.join('; ')}`);
    }

    commitStagedFiles(
      [
        { targetPath: pair.meshPath, content: meshSrc },
        { targetPath: pair.dataPath, content: dataSrc },
      ],
      opts,
    );

    return {
      meshPath: pair.meshPath,
      dataPath: pair.dataPath,
      meshBytes: Buffer.byteLength(meshSrc, 'utf8'),
      dataBytes: Buffer.byteLength(dataSrc, 'utf8'),
      meshSha256: sha256Hex(meshSrc),
      dataSha256: sha256Hex(dataSrc),
    };
  } finally {
    try {
      if (fs.existsSync(stagedMeshPath)) fs.rmSync(stagedMeshPath, { force: true });
    } catch {}
  }
}

function parsePairCliArgs(restArgs) {
  let meshArg = null;
  let dataArg = null;
  for (let i = 0; i < restArgs.length; i++) {
    const a = restArgs[i];
    if (a === '--data-out' && i + 1 < restArgs.length) {
      dataArg = restArgs[++i];
    } else if (a.startsWith('--data-out=')) {
      dataArg = a.slice('--data-out='.length);
    } else if (!a.startsWith('--')) {
      if (!meshArg) meshArg = a;
      else if (!dataArg) dataArg = a;
    }
  }
  return { meshArg, dataArg };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const extra = process.argv.slice(2);
  if (extra[0] === 'emit-data') {
    const { meshArg, dataArg } = parsePairCliArgs(extra.slice(1));
    const res = emitMeshesDataScript(meshArg, dataArg, { rootDir: ROOT });
    console.log(`ok build-meshes emit-data (${path.relative(ROOT, res.outPath)}, ${(res.bytes / 1024).toFixed(1)} KB)`);
    process.exit(0);
  }

  if (!extra.length || extra[0] === 'export') {
    const { meshArg, dataArg } = parsePairCliArgs(extra[0] === 'export' ? extra.slice(1) : []);
    try {
      const res = runMeshExport({ exportTarget: meshArg, dataOut: dataArg, rootDir: ROOT });
      console.log(
        `ok build-meshes export (${path.relative(ROOT, res.meshPath)} ${(res.meshBytes / 1024).toFixed(1)} KB + ${path.relative(ROOT, res.dataPath)} ${(res.dataBytes / 1024).toFixed(1)} KB)`,
      );
      process.exit(0);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const bin = resolveBlenderBin(process.env);
        console.error(
          `build:meshes: Blender executable "${bin}" not found. Install Blender 5.2 LTS on PATH or set BLENDER_BIN.`,
        );
        process.exit(1);
      }
      console.error(`FAIL build-meshes:`, err?.message || err);
      process.exit(typeof err?.status === 'number' ? err.status : 1);
    }
  }

  const bin = resolveBlenderBin(process.env);
  const env = buildBlenderEnv(process.env);
  let scriptArgs;
  if (extra[0] === 'render' && (extra.length === 1 || extra[1].startsWith('--'))) {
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

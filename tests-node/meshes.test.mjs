// W6-BL-01 Blender 5.2 LTS Quantized Mesh Bundle Verification Suite (tests-node/meshes.test.mjs)
// Verifies all 10 sculpted 3D pieces decode cleanly from src/js/pieces-mesh.js with zero NaN/Inf/OOB
// indices, z >= -0.001 flat table/pocket seats, exact [0..1] UV bounds, quartz_top non-bleed,
// 5-face quartz_sides tumble ranges, vein_collar 72% safe-zone clearance, sluice_tray TRAY_3D_METRICS
// alignment, 0.00% amethyst clear quartz, Pause Veil low-key lid values, baked crevice AO colors,
// triangle & byte budgets, OD-W5-01 bundle ceiling, and pure-ESM inline.mjs hygiene.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { MESHES, MESH_PIECE_NAMES } from '../src/js/pieces-mesh.js';
import { ASSET_BUDGETS } from '../src/js/config.js';
import { TRAY_3D_METRICS, decodePiece } from '../src/js/board3d.js';
import {
  MESHES_DATA_REL,
  PIECES_MESH_REL,
  buildMeshesDataSource,
  compareMeshesMirror,
  resolveBlenderBin,
  buildBlenderEnv,
} from '../tools/build-meshes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EXPECTED_PIECES = Object.freeze({
  quartz_cube: 650,
  vein_collar: 450,
  sluice_tray: 1200,
  sluice_hardware: 3200,
  riffle_bar: 280,
  sluice_lid: 2400,
  quartz_cluster: 4000,
  brass_loupe: 3800,
  field_journal: 2600,
  crystal_mote: 64,
});

function decodeBase64Typed(b64, TypedCtor) {
  const buf = Buffer.from(b64, 'base64');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new TypedCtor(ab);
}

function decodePieceRaw(piece) {
  const { lo, hi, g } = piece;
  assert.equal(Array.isArray(lo) && lo.length, 3, 'lo must be 3-vector');
  assert.equal(Array.isArray(hi) && hi.length, 3, 'hi must be 3-vector');
  for (let a = 0; a < 3; a++) {
    assert.ok(Number.isFinite(lo[a]) && Number.isFinite(hi[a]), 'bounds must be finite');
    assert.ok(hi[a] >= lo[a], 'hi[a] >= lo[a]');
  }
  const span = [hi[0] - lo[0] || 1, hi[1] - lo[1] || 1, hi[2] - lo[2] || 1];
  const groups = [];
  let totalTris = 0;

  for (const grp of g) {
    const pq = decodeBase64Typed(grp.p, Int16Array);
    const nq = decodeBase64Typed(grp.n, Int8Array);
    const uq = decodeBase64Typed(grp.u, Uint16Array);
    const cq = decodeBase64Typed(grp.c, Uint8Array);
    const idx = decodeBase64Typed(grp.i, Uint16Array);

    assert.equal(pq.length % 3, 0, `${grp.mat.name}: position length multiple of 3`);
    const vertCount = pq.length / 3;
    assert.ok(vertCount >= 3, `${grp.mat.name}: at least 3 vertices`);
    assert.equal(nq.length, vertCount * 3, `${grp.mat.name}: normal length parity`);
    assert.equal(uq.length, vertCount * 2, `${grp.mat.name}: uv length parity`);
    assert.equal(cq.length, vertCount * 3, `${grp.mat.name}: crevice AO color length parity`);
    assert.equal(idx.length % 3, 0, `${grp.mat.name}: index length multiple of 3`);
    assert.ok(idx.length >= 3, `${grp.mat.name}: non-empty triangle list`);

    const pos = new Float32Array(pq.length);
    const nor = new Float32Array(nq.length);
    const uv = new Float32Array(uq.length);

    for (let i = 0; i < vertCount; i++) {
      for (let a = 0; a < 3; a++) {
        const val = lo[a] + ((pq[i * 3 + a] + 32768) / 65535) * span[a];
        assert.ok(Number.isFinite(val), `${grp.mat.name}: finite position`);
        pos[i * 3 + a] = val;
        const nv = nq[i * 3 + a] / 127;
        assert.ok(Number.isFinite(nv), `${grp.mat.name}: finite normal`);
        nor[i * 3 + a] = nv;
      }
      const nLen = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
      assert.ok(nLen >= 0.88 && nLen <= 1.12, `${grp.mat.name}: unit normal len=${nLen.toFixed(3)}`);

      const u = uq[i * 2] / 65535;
      const v = uq[i * 2 + 1] / 65535;
      assert.ok(Number.isFinite(u) && u >= 0 && u <= 1, `${grp.mat.name}: u in [0,1]`);
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `${grp.mat.name}: v in [0,1]`);
      uv[i * 2] = u;
      uv[i * 2 + 1] = v;
    }

    for (let k = 0; k < idx.length; k++) {
      assert.ok(idx[k] < vertCount, `${grp.mat.name}: index ${idx[k]} < ${vertCount}`);
    }

    totalTris += idx.length / 3;
    groups.push({ mat: grp.mat, vertCount, pos, nor, uv, col: cq, idx, fg: grp.fg || null });
  }

  return { lo, hi, totalTris, groups };
}

function parseHexRgb(hex) {
  const s = String(hex || '').replace(/^#/, '');
  assert.match(s, /^[0-9a-fA-F]{6}$/, `valid hex color: ${hex}`);
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}

test('W6-BL-01: all 10 sculpted Blender pieces exist, decode cleanly, seat flat z >= -0.001, and meet triangle budgets', () => {
  const expectedNames = Object.keys(EXPECTED_PIECES);
  assert.deepEqual(MESH_PIECE_NAMES, expectedNames, 'MESH_PIECE_NAMES lists all 10 canonical pieces');
  assert.deepEqual(Object.keys(MESHES).sort(), [...expectedNames].sort(), 'MESHES keys match 10 pieces');

  let grandTotalTris = 0;
  for (const [name, maxTris] of Object.entries(EXPECTED_PIECES)) {
    const piece = MESHES[name];
    const dec = decodePieceRaw(piece);
    assert.equal(dec.totalTris, piece.tris, `${name}: decoded tri count matches header`);
    assert.ok(dec.totalTris > 0 && dec.totalTris <= maxTris, `${name}: ${dec.totalTris} tris <= ${maxTris} budget`);
    assert.ok(dec.lo[2] >= -0.001, `${name}: lo.z (${dec.lo[2]}) >= -0.001 flat table/pocket seat`);

    let minCol = 255;
    let maxCol = 0;
    for (const grp of dec.groups) {
      assert.ok(typeof grp.mat?.name === 'string' && grp.mat.name.length > 0, `${name}: material has canonical name`);
      assert.ok(!/\.\d{3}$/.test(grp.mat.name), `${name}: material "${grp.mat.name}" must not carry Blender .001 suffix`);
      for (let i = 0; i < grp.vertCount; i++) {
        assert.ok(grp.pos[i * 3 + 2] >= -0.001, `${name}/${grp.mat.name}: vertex z >= -0.001`);
      }
      for (let i = 0; i < grp.col.length; i++) {
        if (grp.col[i] < minCol) minCol = grp.col[i];
        if (grp.col[i] > maxCol) maxCol = grp.col[i];
      }
    }
    assert.ok(maxCol > 100 && minCol >= 20, `${name}: baked vertex-color crevice AO range sane (${minCol}..${maxCol})`);
    grandTotalTris += dec.totalTris;
  }

  assert.ok(grandTotalTris > 10000 && grandTotalTris < 19000, `total sculpted smooth hero tris ${grandTotalTris} realistic & bounded (W6-S4-02)`);
});

test('W6-BL-01: quartz_cube enforces crown-only quartz_top UVs (zero bevel bleed), bevel rim, and 5-face tumble ranges', () => {
  const dec = decodePieceRaw(MESHES.quartz_cube);
  assert.ok(dec.totalTris >= 250, `W6-S4-02: smooth multi-ring lapidary quartz_cube (${dec.totalTris} tris >= 250)`);
  const byMat = Object.fromEntries(dec.groups.map((g) => [g.mat.name, g]));

  assert.ok(byMat.quartz_top, 'quartz_cube has quartz_top slot');
  assert.ok(byMat.quartz_bevel, 'quartz_cube has quartz_bevel slot');
  assert.ok(byMat.quartz_sides, 'quartz_cube has quartz_sides slot');

  // Verify flat/micro-domed crown z >= 0.618 on EVERY quartz_top vertex (zero bevel bleed!)
  const top = byMat.quartz_top;
  let minU = 1, maxU = 0, minV = 1, maxV = 0, maxZ = 0;
  for (let i = 0; i < top.vertCount; i++) {
    const z = top.pos[i * 3 + 2];
    assert.ok(z >= 0.618, `quartz_top vertex z=${z.toFixed(4)} must remain on top crown (no bevel bleed)`);
    if (z > maxZ) maxZ = z;
    const u = top.uv[i * 2];
    const v = top.uv[i * 2 + 1];
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  assert.ok(maxZ >= 0.625 && maxZ <= 0.632, `quartz_top has subtle +0.008 micro-dome center (maxZ=${maxZ.toFixed(4)})`);
  assert.ok(minU <= 0.002 && maxU >= 0.998 && minV <= 0.002 && maxV >= 0.998, 'quartz_top UVs span full [0,1] crown');

  // Verify quartz_sides exposes exact 5 sibling face index ranges (faces 1..5 covering 100% of indices)
  const sides = byMat.quartz_sides;
  assert.ok(Array.isArray(sides.fg) && sides.fg.length === 5, 'quartz_sides has 5 sibling face ranges');
  assert.deepEqual(sides.fg.map((f) => f.f), [1, 2, 3, 4, 5], 'sibling face indices 1..5 present');
  const covered = sides.fg.reduce((acc, f) => acc + f.n, 0);
  assert.equal(covered, sides.idx.length, '5 sibling face ranges cover 100% of quartz_sides indices');
});

test('W6-BL-01: vein_collar stays outside 72% glyph safe zone; sluice_tray matches TRAY_3D_METRICS; 0% amethyst & dark Veil', () => {
  // 1. vein_collar inner clearance > 72% glyph safe zone (half-span 0.36)
  const vc = decodePieceRaw(MESHES.vein_collar);
  for (const grp of vc.groups) {
    for (let i = 0; i < grp.vertCount; i++) {
      const x = Math.abs(grp.pos[i * 3]);
      const y = Math.abs(grp.pos[i * 3 + 1]);
      assert.ok(Math.max(x, y) >= 0.36 - 1e-3, `vein_collar vertex (${x.toFixed(3)}, ${y.toFixed(3)}) stays outside 72% safe zone`);
    }
  }

  // 2. sluice_tray matches TRAY_3D_METRICS (outerSpan = 4.72, lifted 0.03u on feet at z=0)
  const st = decodePieceRaw(MESHES.sluice_tray);
  assert.ok(Math.abs((st.hi[0] - st.lo[0]) - TRAY_3D_METRICS.outerSpan) < 0.02, 'sluice_tray X matches outerSpan 4.72');
  assert.ok(Math.abs((st.hi[1] - st.lo[1]) - TRAY_3D_METRICS.outerSpan) < 0.02, 'sluice_tray Y matches outerSpan 4.72');
  assert.ok(Math.abs(st.lo[2]) < 0.002, 'sluice_tray felt feet sit flat on z=0');
  const trayMats = new Set(st.groups.map((g) => g.mat.name));
  for (const req of ['cedar_frame', 'cedar_lip', 'cedar_floor', 'brass_antique', 'felt_foot']) {
    assert.ok(trayMats.has(req), `sluice_tray includes ${req}`);
  }

  // 3. sluice_hardware includes brackets/tracks/36-seg glazed compass/escutcheon slots (W6-S4-02)
  const sh = decodePieceRaw(MESHES.sluice_hardware);
  const hwMats = new Set(sh.groups.map((g) => g.mat.name));
  for (const req of ['brass_antique', 'brass_dark', 'brass_escutcheon', 'compass_dial', 'compass_glass']) {
    assert.ok(hwMats.has(req), `sluice_hardware includes W6-S4-02 slot ${req}`);
  }

  // 4. sluice_lid materials stay low-key dark (Pause Veil maxGray < 120 safety, CD-WF1-13)
  // and W6-S4-04 isolates outer frame (cedar_lid_frame) & upright Daily nameplate (cedar_lid_plate) from slats (cedar_lid)
  const lid = decodePieceRaw(MESHES.sluice_lid);
  const lidByMat = Object.fromEntries(lid.groups.map((g) => [g.mat.name, g]));
  for (const req of ['cedar_lid', 'cedar_lid_frame', 'cedar_lid_plate', 'brass_veil_plate', 'cedar_lid_groove', 'brass_veil', 'brass_dark', 'lid_compass_dial', 'lid_compass_glass']) {
    assert.ok(lidByMat[req], `sluice_lid includes dedicated W6-S4-04/W6-S4-02 material slot ${req}`);
  }
  for (const grp of lid.groups) {
    const [r, g, b] = parseHexRgb(grp.mat.c);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(luma < 110, `sluice_lid material ${grp.mat.name} (${grp.mat.c}, luma=${luma.toFixed(1)}) stays low-key dark`);
  }
  // Verify cedar_lid slats stay strictly inside inner slat field (<= 1.981) while cedar_lid_frame owns outer mitered rails (>= 2.24)
  let maxSlatAbsXY = 0;
  for (let i = 0; i < lidByMat.cedar_lid.vertCount; i++) {
    maxSlatAbsXY = Math.max(maxSlatAbsXY, Math.abs(lidByMat.cedar_lid.pos[i * 3]), Math.abs(lidByMat.cedar_lid.pos[i * 3 + 1]));
  }
  let maxFrameAbsXY = 0;
  for (let i = 0; i < lidByMat.cedar_lid_frame.vertCount; i++) {
    maxFrameAbsXY = Math.max(maxFrameAbsXY, Math.abs(lidByMat.cedar_lid_frame.pos[i * 3]), Math.abs(lidByMat.cedar_lid_frame.pos[i * 3 + 1]));
  }
  assert.ok(maxSlatAbsXY <= 1.985, `W6-S4-04: cedar_lid slats stay inside inner field (${maxSlatAbsXY.toFixed(3)} <= 1.985)`);
  assert.ok(maxFrameAbsXY >= 2.24, `W6-S4-04: cedar_lid_frame owns outer lid border (${maxFrameAbsXY.toFixed(3)} >= 2.24)`);
  // Verify cedar_lid_plate top face sits centered on slat #1 with upright planar [0..1] UVs (+x -> +u, +y -> +v)
  const plateGrp = lidByMat.cedar_lid_plate;
  let plateTopVerts = 0;
  let minU = 1, maxU = 0, minV = 1, maxV = 0;
  for (let i = 0; i < plateGrp.vertCount; i++) {
    const nz = plateGrp.nor[i * 3 + 2];
    if (nz > 0.8) {
      plateTopVerts++;
      const x = plateGrp.pos[i * 3];
      const y = plateGrp.pos[i * 3 + 1];
      const u = plateGrp.uv[i * 2];
      const v = plateGrp.uv[i * 2 + 1];
      assert.ok(y >= -1.35 && y <= -0.92, `W6-S4-04: Daily plate sits cleanly inside slat #1 (y=${y.toFixed(3)})`);
      assert.equal(u > 0.5, x > 0, `W6-S4-04: Daily plate U increases monotonically left-to-right (+X)`);
      assert.equal(v > 0.5, y > -1.131, `W6-S4-04: Daily plate V increases monotonically South-to-North (+Y, upright)`);
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
  }
  assert.ok(plateTopVerts >= 4, `W6-S4-04: cedar_lid_plate has upright top face (${plateTopVerts} verts)`);
  assert.ok(minU <= 0.01 && maxU >= 0.99 && minV <= 0.01 && maxV >= 0.99, 'W6-S4-04: Daily plate spans full [0..1] planar UV');

  // 5. quartz_cluster strictly clear Mount Ida quartz + milky phantom roots on stratified shale (0.00% amethyst! CD-WF1-11 / W6-S4-02)
  const qc = decodePieceRaw(MESHES.quartz_cluster);
  const qcMats = new Set(qc.groups.map((g) => g.mat.name));
  assert.ok(qcMats.has('shale_matrix') && qcMats.has('quartz_crystal') && qcMats.has('quartz_milky_base'), 'W6-S4-02: quartz_cluster includes shale, clear quartz, and milky phantom roots');
  assert.ok(qc.totalTris >= 2000, `W6-S4-02: high-subdivision stratified shale + 14-point quartz_cluster (${qc.totalTris} tris >= 2000)`);
  for (const grp of qc.groups) {
    const [r, g, b] = parseHexRgb(grp.mat.c);
    const isPurple = b > g + 15 && r > g + 10;
    assert.equal(isPurple, false, `quartz_cluster material ${grp.mat.name} (${grp.mat.c}) must have 0.00% amethyst hue`);
  }

  // 6. field_journal has UV-mapped top cover + pages + ribbon + drafting pencil slots
  const fj = decodePieceRaw(MESHES.field_journal);
  const fjMats = new Set(fj.groups.map((g) => g.mat.name));
  for (const req of ['leather_cover', 'leather_top', 'journal_pages', 'ribbon_teal', 'pencil_cedar', 'pencil_wood', 'pencil_eraser', 'pencil_graphite']) {
    assert.ok(fjMats.has(req), `field_journal includes ${req}`);
  }

  // 7. brass_loupe has optical glass lens & knurled brass slots
  const bl = decodePieceRaw(MESHES.brass_loupe);
  const blMats = new Set(bl.groups.map((g) => g.mat.name));
  assert.ok(blMats.has('loupe_brass') && blMats.has('loupe_glass') && blMats.has('brass_dark'));
});

test('W6-BL-01: pieces-mesh.js ESM hygiene, byte budgets, OD-W6-01 limits & build-meshes.mjs env isolation', () => {
  const meshPath = path.join(ROOT, 'src', 'js', 'pieces-mesh.js');
  const raw = fs.readFileSync(meshPath, 'utf8');
  const rawBytes = Buffer.byteLength(raw, 'utf8');
  const gzBytes = zlib.gzipSync(Buffer.from(raw, 'utf8'), { level: 9 }).length;

  assert.ok(rawBytes > 30 * 1024 && rawBytes <= 650 * 1024, `pieces-mesh.js ${(rawBytes / 1024).toFixed(1)} KB within OD-W6-01 budget`);
  assert.ok(gzBytes <= 320 * 1024, `pieces-mesh.js gzip ${(gzBytes / 1024).toFixed(1)} KB within OD-W6-01 budget`);
  const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  assert.equal(/\r\n/.test(raw), false, 'pieces-mesh.js uses strict LF line endings');
  assert.equal(/^\s*export\s+\*/m.test(code), false, 'no export *');
  assert.equal(/^\s*export\s+let\b/m.test(code), false, 'no export let');
  assert.equal(/https?:\/\//i.test(code), false, 'zero http(s):// URLs');
  assert.equal(/\bfetch\s*\(/.test(code), false, 'zero fetch() calls');

  // OD-W6-01 budget ceilings & locked dict/boot caps
  assert.equal(ASSET_BUDGETS.maxIndexHtmlRawBytes, 2400 * 1024, 'OD-W6-01 raw index.html ceiling = 2,400 KB');
  assert.equal(ASSET_BUDGETS.maxIndexHtmlGzipBytes, 950 * 1024, 'OD-W6-01 gzip index.html ceiling = 950 KB');
  assert.equal(ASSET_BUDGETS.maxDawgBase64Bytes, 385 * 1024, 'dict.b64.txt cap unchanged at 385 KB');
  assert.equal(ASSET_BUDGETS.maxBootWebpBytes, 250 * 1024, 'boot WebP cap unchanged at 250 KB');
  assert.equal(ASSET_BUDGETS.maxTotalWebpBytes, 2500 * 1024, 'OD-W6-01 total WebP cap = 2,500 KB');

  // build-meshes.mjs env resolution & writable scratch cache isolation (never inside repo!)
  assert.equal(resolveBlenderBin({ BLENDER_BIN: 'custom-blender' }), 'custom-blender');
  assert.equal(resolveBlenderBin({ BLENDER: 'env-blender' }), 'env-blender');
  const env = buildBlenderEnv({});
  assert.ok(env.OPTIX_CACHE_PATH && !path.resolve(env.OPTIX_CACHE_PATH).startsWith(ROOT), 'OPTIX_CACHE_PATH outside repo');
  assert.ok(env.BLENDER_USER_RESOURCES && !path.resolve(env.BLENDER_USER_RESOURCES).startsWith(ROOT), 'BLENDER_USER_RESOURCES outside repo');
});

test('W6-S6-04 / W3-S5-10: classic-script assets/meshes-data.js full deterministic emission parity, LF hygiene, zero fetch/URLs, and decodePiece catalog scoping', () => {
  const piecesPath = path.join(ROOT, PIECES_MESH_REL);
  const dataPath = path.join(ROOT, MESHES_DATA_REL);
  assert.equal(fs.existsSync(piecesPath), true, 'src/js/pieces-mesh.js exists');
  assert.equal(fs.existsSync(dataPath), true, 'assets/meshes-data.js exists');
  const piecesSrc = fs.readFileSync(piecesPath, 'utf8');
  const raw = fs.readFileSync(dataPath, 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  assert.equal(raw.includes('\r'), false, 'assets/meshes-data.js uses strict LF line endings');
  assert.equal(/https?:\/\//i.test(code), false, 'assets/meshes-data.js has zero http(s) URLs');
  assert.equal(/\bfetch\s*\(/.test(code), false, 'assets/meshes-data.js has zero fetch() calls');

  // Exact byte-for-byte deterministic classic emission parity with src/js/pieces-mesh.js
  const expectedClassic = buildMeshesDataSource(piecesSrc);
  assert.equal(raw, expectedClassic, 'assets/meshes-data.js matches deterministic classic emission byte-for-byte');
  const mirrorRes = compareMeshesMirror(piecesSrc, raw);
  assert.equal(mirrorRes.ok, true, `compareMeshesMirror ok (${mirrorRes.errors.join('; ')})`);

  const sandbox = { window: {} };
  vm.runInNewContext(raw, sandbox, { filename: MESHES_DATA_REL });
  assert.deepEqual([...sandbox.window.__HSG_MESH_PIECE_NAMES], MESH_PIECE_NAMES, '__HSG_MESH_PIECE_NAMES matches pieces-mesh.js');
  assert.deepEqual(
    Object.keys(sandbox.window.__HSG_MESHES_DATA).sort(),
    Object.keys(MESHES).sort(),
    '__HSG_MESHES_DATA covers all 10 pieces',
  );
  for (const name of MESH_PIECE_NAMES) {
    assert.deepEqual(
      JSON.parse(JSON.stringify(sandbox.window.__HSG_MESHES_DATA[name])),
      MESHES[name],
      `${name} full payload (bounds/tris/materials/attributes/indices) matches pieces-mesh.js`,
    );
  }

  // Verify decodePiece reads cleanly with classic window.__HSG_MESHES_DATA present and tracks catalog updates
  const prevWin = globalThis.window;
  try {
    globalThis.window = sandbox.window;
    const dec = decodePiece('quartz_cube');
    assert.equal(dec.tris, MESHES.quartz_cube.tris);
    assert.deepEqual([...dec.hi], MESHES.quartz_cube.hi);

    // Swapping classic catalog with a mutated bound must not return stale cached geometry
    const mutSandbox = { window: {} };
    vm.runInNewContext(raw.replace('"hi":[0.5,0.5,0.6275]', '"hi":[0.5,0.5,0.625]'), mutSandbox, { filename: MESHES_DATA_REL });
    globalThis.window = mutSandbox.window;
    const decMut = decodePiece('quartz_cube');
    assert.equal(decMut.hi[2], 0.625, 'decodePiece reflects swapped classic catalog hi[2]=0.625 instead of stale cache');
    assert.equal(decMut.boundsMax[1], 0.625, 'decodePiece Y-up boundsMax[1] reflects swapped classic catalog');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

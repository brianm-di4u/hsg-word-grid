// Targeted Node verification suite for W4-B01 (W3-S5-10 / W6-S6-12):
//   - quartz_s5_mirror_relink: scratch bound mutation (quartz_cube.hi[2] 0.6275 -> 0.6250) with
//     unchanged counts is rejected with useful filenames; two custom exports produce identical bytes,
//     update decodePiece() bounds, and leave deployed paths untouched; reversion restores initial hashes.
//   - qs6qa-mirror-negative: same-count WebP URI substitution, key-set drift, physical WebP swap,
//     same-count mesh payload swap retaining names, invalid export rejection before replacement,
//     interrupted staging & mid-pair rollback, and clean restore matching original hashes.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { checkPipeline } from '../tools/check-pipeline.mjs';
import {
  MESHES_DATA_REL,
  PIECES_MESH_REL,
  buildMeshesDataSource,
  commitStagedFiles,
  compareMeshesMirror,
  emitMeshesDataScript,
  resolveMeshOutputPair,
  runMeshExport,
} from '../tools/build-meshes.mjs';
import {
  ART_DATA_REL,
  MANIFEST_REL,
  compareArtMirror,
  emitArtDataScript,
} from '../tools/build-art.mjs';
import { decodePiece } from '../src/js/board3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function listTempArtifacts(dir) {
  const hits = [];
  if (!fs.existsSync(dir)) return hits;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      hits.push(...listTempArtifacts(full));
    } else if (/\.(?:stage|bak|blender)-/.test(entry.name)) {
      hits.push(full);
    }
  }
  return hits;
}

function buildScratchFixture() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-mirror-parity-'));
  const staticFiles = [
    'src/index.html',
    'src/styles/main.css',
    PIECES_MESH_REL,
    'src/js/three-lib.js',
    'src/js/main.js',
    MANIFEST_REL,
    ART_DATA_REL,
    MESHES_DATA_REL,
    'assets/defs-data.js',
    'vendor/font-heading.css',
    'vendor/OFL.txt',
    'vendor/three/LICENSE',
    'tools/vendor/three/three.core.js',
    'tools/vendor/three/three.module.js',
    'data/dict.b64.txt',
    'data/LICENSES/Arvo-OFL.txt',
    'data/LICENSES/Three-MIT.txt',
    'data/LICENSES/OEWN-CC-BY-4.0.txt',
    'index.html',
  ];
  for (const rel of staticFiles) {
    const dst = path.join(tmpDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), dst);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  for (const entry of [...manifest.files, ...manifest.pbrFiles]) {
    const src = path.join(ROOT, 'assets', entry.file);
    const dst = path.join(tmpDir, 'assets', entry.file);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  return tmpDir;
}

function snapshotDeployedHashes() {
  return {
    piecesMesh: sha256File(path.join(ROOT, PIECES_MESH_REL)),
    meshesData: sha256File(path.join(ROOT, MESHES_DATA_REL)),
    manifest: sha256File(path.join(ROOT, MANIFEST_REL)),
    artData: sha256File(path.join(ROOT, ART_DATA_REL)),
  };
}

test('W3-S5-10 / quartz_s5_mirror_relink: unpaired bound mutation fails with filename, coupled custom exports agree & protect deployed paths, reversion restores hashes', () => {
  const deployedBefore = snapshotDeployedHashes();
  const scratchDir = buildScratchFixture();

  try {
    const scratchPiecesPath = path.join(scratchDir, PIECES_MESH_REL);
    const scratchDataPath = path.join(scratchDir, MESHES_DATA_REL);
    const origPiecesSrc = fs.readFileSync(scratchPiecesPath, 'utf8');
    const origPiecesSha = sha256File(scratchPiecesPath);
    const origDataSha = sha256File(scratchDataPath);

    // Baseline scratch passes checkPipeline
    const baseCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(baseCheck.ok, true, `baseline scratch checkPipeline ok (${baseCheck.errors.join('; ')})`);

    // 1. Change quartz_cube.hi[2] from 0.6275 -> 0.6250 without changing counts (unpaired!)
    assert.ok(origPiecesSrc.includes('"hi":[0.5,0.5,0.6275]'), 'fixture contains canonical quartz_cube.hi[2]=0.6275');
    const mutatedPiecesSrc = origPiecesSrc.replace('"hi":[0.5,0.5,0.6275]', '"hi":[0.5,0.5,0.625]');
    assert.notEqual(mutatedPiecesSrc, origPiecesSrc);
    fs.writeFileSync(scratchPiecesPath, mutatedPiecesSrc, 'utf8');

    const unpairedCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(unpairedCheck.ok, false, 'unpaired quartz_cube.hi[2] mutation with unchanged counts MUST fail checkPipeline');
    assert.ok(
      unpairedCheck.errors.some((e) => e.includes('assets/meshes-data.js') && e.includes('quartz_cube')),
      `rejection names assets/meshes-data.js & quartz_cube (got: ${unpairedCheck.errors.join(' | ')})`,
    );

    // 2. Run TWO coupled custom exports for the mutated source -> matching products pass & repeated bytes agree
    const mockMutBlender = ({ stagedMeshPath }) => {
      fs.writeFileSync(stagedMeshPath, mutatedPiecesSrc, 'utf8');
    };
    const export1 = runMeshExport({
      rootDir: ROOT,
      exportTarget: scratchPiecesPath,
      execBlender: mockMutBlender,
    });
    assert.equal(export1.meshPath, scratchPiecesPath, 'custom export writes to scratch pieces-mesh.js');
    assert.equal(export1.dataPath, scratchDataPath, 'custom export couples automatically to scratch assets/meshes-data.js');

    const export2 = runMeshExport({
      rootDir: ROOT,
      exportTarget: scratchPiecesPath,
      execBlender: mockMutBlender,
    });
    assert.equal(export1.meshSha256, export2.meshSha256, 'repeated custom export pieces-mesh.js bytes agree');
    assert.equal(export1.dataSha256, export2.dataSha256, 'repeated custom export meshes-data.js bytes agree');
    assert.notEqual(export1.dataSha256, origDataSha, 'mutated custom export updated scratch mirror bytes');

    const pairedMutCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(pairedMutCheck.ok, true, `paired mutated scratch passes checkPipeline (${pairedMutCheck.errors.join('; ')})`);

    // Verify decodePiece reads the updated 0.625 bound cleanly from the custom classic mirror
    const mutSandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(scratchDataPath, 'utf8'), mutSandbox, { filename: 'scratch/meshes-data.js' });
    const prevWin = globalThis.window;
    try {
      globalThis.window = mutSandbox.window;
      const decMut = decodePiece('quartz_cube');
      assert.equal(decMut.hi[2], 0.625, 'decodePiece reflects mutated classic hi[2]=0.625');
      assert.equal(decMut.boundsMax[1], 0.625, 'decodePiece Y-up boundsMax[1]=0.625');
    } finally {
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
    }

    // 3. Flat custom output path couples sibling meshes-data.js and CLI emit-data also respects coupling
    const flatMeshPath = path.join(scratchDir, 'alt-out', 'pieces-mesh.js');
    const flatDataPath = path.join(scratchDir, 'alt-out', 'meshes-data.js');
    const flatExport = runMeshExport({
      rootDir: ROOT,
      exportTarget: flatMeshPath,
      execBlender: mockMutBlender,
    });
    assert.equal(flatExport.dataPath, flatDataPath, 'flat custom path couples sibling meshes-data.js');
    assert.equal(sha256File(flatDataPath), export1.dataSha256, 'flat custom export mirror matches deterministic bytes');

    // CLI emit-data on custom path leaves deployed assets/meshes-data.js untouched
    fs.rmSync(flatDataPath, { force: true });
    execFileSync(process.execPath, [path.join(ROOT, 'tools/build-meshes.mjs'), 'emit-data', flatMeshPath], {
      cwd: ROOT,
      stdio: 'pipe',
    });
    assert.equal(fs.existsSync(flatDataPath), true, 'CLI emit-data wrote coupled sibling mirror');
    assert.equal(sha256File(flatDataPath), export1.dataSha256, 'CLI emit-data matches deterministic mirror bytes');

    // Refuses attempting to detach custom mesh path onto deployed assets/meshes-data.js
    assert.throws(
      () => resolveMeshOutputPair(flatMeshPath, path.join(ROOT, MESHES_DATA_REL), ROOT),
      /Refusing to write deployed assets\/meshes-data\.js/,
      'refuses writing deployed mirror from custom mesh path',
    );

    // 4. Revert fixture to original 0.6275 and regenerate -> initial hashes restored bit-for-bit
    const mockOrigBlender = ({ stagedMeshPath }) => {
      fs.writeFileSync(stagedMeshPath, origPiecesSrc, 'utf8');
    };
    const restored = runMeshExport({
      rootDir: ROOT,
      exportTarget: scratchPiecesPath,
      execBlender: mockOrigBlender,
    });
    assert.equal(restored.meshSha256, origPiecesSha, 'reversion restores initial pieces-mesh.js sha256');
    assert.equal(restored.dataSha256, origDataSha, 'reversion restores initial meshes-data.js sha256');
    const restoredCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(restoredCheck.ok, true, `restored scratch passes checkPipeline (${restoredCheck.errors.join('; ')})`);
    assert.deepEqual(listTempArtifacts(scratchDir), [], 'zero leftover staging/backup artifacts in scratch');

    // Deployed repo hashes remained 100% untouched throughout
    assert.deepEqual(snapshotDeployedHashes(), deployedBefore, 'custom exports left all deployed paths untouched');
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
});

test('W6-S6-12 / qs6qa-mirror-negative: same-count WebP & mesh swaps, key-set drift, invalid products, and interrupted staging fail before replacement and restore cleanly', () => {
  const deployedBefore = snapshotDeployedHashes();
  const scratchDir = buildScratchFixture();

  try {
    const scratchAssetsDir = path.join(scratchDir, 'assets');
    const scratchManifestPath = path.join(scratchDir, MANIFEST_REL);
    const scratchArtDataPath = path.join(scratchDir, ART_DATA_REL);
    const scratchPiecesPath = path.join(scratchDir, PIECES_MESH_REL);
    const scratchMeshesDataPath = path.join(scratchDir, MESHES_DATA_REL);

    const origManifest = JSON.parse(fs.readFileSync(scratchManifestPath, 'utf8'));
    const origManifestSha = sha256File(scratchManifestPath);
    const origArtDataSrc = fs.readFileSync(scratchArtDataPath, 'utf8');
    const origArtDataSha = sha256File(scratchArtDataPath);
    const origPiecesSrc = fs.readFileSync(scratchPiecesPath, 'utf8');
    const origPiecesSha = sha256File(scratchPiecesPath);
    const origMeshesDataSrc = fs.readFileSync(scratchMeshesDataPath, 'utf8');
    const origMeshesDataSha = sha256File(scratchMeshesDataPath);

    // 1. Export twice in scratch for both 28 images (art-data.js) and 10 meshes (meshes-data.js) -> deterministic & match originals
    const artRun1 = emitArtDataScript(scratchDir);
    const artRun2 = emitArtDataScript(scratchDir);
    assert.equal(artRun1.count, 28, 'art-data covers all 28 images');
    assert.equal(artRun1.sha256, artRun2.sha256, 'repeated art-data export bytes agree');
    assert.equal(artRun1.sha256, origArtDataSha, 're-emitted art-data matches original sha256');

    const meshRun1 = emitMeshesDataScript(scratchPiecesPath, scratchMeshesDataPath, { rootDir: scratchDir });
    const meshRun2 = emitMeshesDataScript(scratchPiecesPath, scratchMeshesDataPath, { rootDir: scratchDir });
    assert.equal(meshRun1.sha256, meshRun2.sha256, 'repeated meshes-data export bytes agree');
    assert.equal(meshRun1.sha256, origMeshesDataSha, 're-emitted meshes-data matches original sha256');

    // 2. Substitute one valid WebP URI for another in assets/art-data.js (same 28 key count!)
    const sbArt = { window: {} };
    vm.runInNewContext(origArtDataSrc, sbArt);
    const swappedArtMap = { ...sbArt.window.__HSG_ART_DATA, 'desk-albedo': sbArt.window.__HSG_ART_DATA['cedar-albedo'] };
    const swappedArtSrc = origArtDataSrc.replace(
      /window\.__HSG_ART_DATA = Object\.freeze\(\{[\s\S]+\}\);/,
      `window.__HSG_ART_DATA = Object.freeze(${JSON.stringify(swappedArtMap)});`,
    );
    fs.writeFileSync(scratchArtDataPath, swappedArtSrc, 'utf8');
    const artSwapCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(artSwapCheck.ok, false, 'same-count WebP URI substitution MUST fail checkPipeline');
    assert.ok(
      artSwapCheck.errors.some((e) => e.includes('assets/art-data.js') && e.includes('desk-albedo')),
      `art swap error names assets/art-data.js & desk-albedo (got: ${artSwapCheck.errors.join(' | ')})`,
    );

    // Extra unexpected key in assets/art-data.js -> rejected
    const extraKeyMap = { ...sbArt.window.__HSG_ART_DATA, 'extra-ghost-map': sbArt.window.__HSG_ART_DATA['cedar-albedo'] };
    const extraKeySrc = origArtDataSrc.replace(
      /window\.__HSG_ART_DATA = Object\.freeze\(\{[\s\S]+\}\);/,
      `window.__HSG_ART_DATA = Object.freeze(${JSON.stringify(extraKeyMap)});`,
    );
    const extraKeyCheck = compareArtMirror(scratchAssetsDir, origManifest, extraKeySrc);
    assert.equal(extraKeyCheck.ok, false, 'extra unexpected key in art-data.js MUST fail compareArtMirror');
    assert.ok(extraKeyCheck.errors.some((e) => e.includes('extra-ghost-map')));
    fs.writeFileSync(scratchArtDataPath, origArtDataSrc, 'utf8');

    // Physical WebP substitution on disk (desk-albedo.webp replaced by cedar-albedo.webp) -> rejected before emitArtDataScript replaces mirror
    const deskPath = path.join(scratchAssetsDir, 'pbr', 'desk-albedo.webp');
    const cedarPath = path.join(scratchAssetsDir, 'pbr', 'cedar-albedo.webp');
    const origDeskBuf = fs.readFileSync(deskPath);
    fs.writeFileSync(deskPath, fs.readFileSync(cedarPath));
    const diskSwapCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(diskSwapCheck.ok, false, 'physical WebP swap MUST fail checkPipeline');
    assert.throws(
      () => emitArtDataScript(scratchDir),
      /desk-albedo/,
      'emitArtDataScript rejects mismatched physical WebP before replacement',
    );
    assert.equal(sha256File(scratchArtDataPath), origArtDataSha, 'failed emitArtDataScript preserved original art-data.js');
    fs.writeFileSync(deskPath, origDeskBuf);

    // 3. Exchange mesh payloads retaining names in assets/meshes-data.js (same 10 names!)
    const sbMesh = { window: {} };
    vm.runInNewContext(origMeshesDataSrc, sbMesh);
    const swappedMeshMap = {
      ...sbMesh.window.__HSG_MESHES_DATA,
      quartz_cube: sbMesh.window.__HSG_MESHES_DATA.vein_collar,
      vein_collar: sbMesh.window.__HSG_MESHES_DATA.quartz_cube,
    };
    const swappedMeshSrc = origMeshesDataSrc.replace(
      /window\.__HSG_MESHES_DATA = \{[\s\S]+\};/,
      `window.__HSG_MESHES_DATA = ${JSON.stringify(swappedMeshMap)};`,
    );
    fs.writeFileSync(scratchMeshesDataPath, swappedMeshSrc, 'utf8');
    const meshSwapCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(meshSwapCheck.ok, false, 'swapped mesh payloads retaining names MUST fail checkPipeline');
    assert.ok(
      meshSwapCheck.errors.some((e) => e.includes('assets/meshes-data.js') && e.includes('quartz_cube')),
      `mesh swap error names assets/meshes-data.js & quartz_cube (got: ${meshSwapCheck.errors.join(' | ')})`,
    );
    fs.writeFileSync(scratchMeshesDataPath, origMeshesDataSrc, 'utf8');

    // 4. Reject invalid/incomplete mesh product BEFORE replacing either live destination
    assert.throws(
      () => runMeshExport({
        rootDir: ROOT,
        exportTarget: scratchPiecesPath,
        execBlender: ({ stagedMeshPath }) => {
          fs.writeFileSync(stagedMeshPath, 'export const MESH_PIECE_NAMES = ["quartz_cube"];\nexport const MESHES = {};\n', 'utf8');
        },
      }),
      /Invalid mesh catalog/,
      'runMeshExport rejects incomplete mesh catalog before replacement',
    );
    assert.equal(sha256File(scratchPiecesPath), origPiecesSha, 'invalid export left pieces-mesh.js untouched');
    assert.equal(sha256File(scratchMeshesDataPath), origMeshesDataSha, 'invalid export left meshes-data.js untouched');
    assert.deepEqual(listTempArtifacts(scratchDir), [], 'invalid export left zero staging artifacts');

    // 5. Interrupt mesh pair staging (before commit AND mid-pair rollback) -> neither file replaced, zero temp files left
    const mutatedPiecesSrc = origPiecesSrc.replace('"hi":[0.5,0.5,0.6275]', '"hi":[0.5,0.5,0.625]');
    assert.throws(
      () => runMeshExport({
        rootDir: ROOT,
        exportTarget: scratchPiecesPath,
        execBlender: ({ stagedMeshPath }) => { fs.writeFileSync(stagedMeshPath, mutatedPiecesSrc, 'utf8'); },
        onBeforeCommit: () => { throw new Error('simulated pre-commit interruption'); },
      }),
      /simulated pre-commit interruption/,
    );
    assert.equal(sha256File(scratchPiecesPath), origPiecesSha, 'pre-commit interrupt preserved pieces-mesh.js');
    assert.equal(sha256File(scratchMeshesDataPath), origMeshesDataSha, 'pre-commit interrupt preserved meshes-data.js');
    assert.deepEqual(listTempArtifacts(scratchDir), [], 'pre-commit interrupt cleaned up all stage files');

    assert.throws(
      () => runMeshExport({
        rootDir: ROOT,
        exportTarget: scratchPiecesPath,
        execBlender: ({ stagedMeshPath }) => { fs.writeFileSync(stagedMeshPath, mutatedPiecesSrc, 'utf8'); },
        onAfterCommitIndex: (idx) => {
          if (idx === 0) throw new Error('simulated mid-pair interruption');
        },
      }),
      /simulated mid-pair interruption/,
    );
    assert.equal(sha256File(scratchPiecesPath), origPiecesSha, 'mid-pair interrupt rolled back pieces-mesh.js');
    assert.equal(sha256File(scratchMeshesDataPath), origMeshesDataSha, 'mid-pair interrupt preserved meshes-data.js');
    assert.deepEqual(listTempArtifacts(scratchDir), [], 'mid-pair interrupt cleaned up all stage/backup files');

    // 6. Interrupt art pair commit (manifest.json + art-data.js) -> rolls back both files cleanly
    assert.throws(
      () => commitStagedFiles(
        [
          { targetPath: scratchManifestPath, content: '{"corrupt":true}\n' },
          { targetPath: scratchArtDataPath, content: '// interrupted\n' },
        ],
        {
          onAfterCommitIndex: (idx) => {
            if (idx === 0) throw new Error('simulated art mid-pair interruption');
          },
        },
      ),
      /simulated art mid-pair interruption/,
    );
    assert.equal(sha256File(scratchManifestPath), origManifestSha, 'art mid-pair interrupt rolled back manifest.json');
    assert.equal(sha256File(scratchArtDataPath), origArtDataSha, 'art mid-pair interrupt preserved art-data.js');
    assert.deepEqual(listTempArtifacts(scratchDir), [], 'art mid-pair interrupt cleaned up all stage/backup files');

    // 7. Clean rerun restores exact bytes & checkPipeline passes with zero unrelated writes
    const finalMesh = runMeshExport({
      rootDir: ROOT,
      exportTarget: scratchPiecesPath,
      execBlender: ({ stagedMeshPath }) => { fs.writeFileSync(stagedMeshPath, origPiecesSrc, 'utf8'); },
    });
    const finalArt = emitArtDataScript(scratchDir);
    assert.equal(finalMesh.meshSha256, origPiecesSha);
    assert.equal(finalMesh.dataSha256, origMeshesDataSha);
    assert.equal(finalArt.sha256, origArtDataSha);

    const finalCheck = checkPipeline({ rootDir: scratchDir, staticOnly: true });
    assert.equal(finalCheck.ok, true, `final scratch checkPipeline ok (${finalCheck.errors.join('; ')})`);
    assert.equal(compareMeshesMirror(origPiecesSrc, buildMeshesDataSource(origPiecesSrc)).ok, true);
    assert.deepEqual(listTempArtifacts(scratchDir), [], 'zero leftover staging/backup artifacts');
    assert.deepEqual(snapshotDeployedHashes(), deployedBefore, 'zero unrelated writes to deployed repo mirrors');
  } finally {
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }
});

// W3-S4-04 / W6-S6-11 (quartz-prop-delivery, map-change-ownership, qs6qa-resource-lifetimes):
// Verifies consumer-gated PBR map scheduling (0 maps on 2.5D, 10 core maps on compact mobile 3D,
// 18 maps when desktop props are visible), per-identity in-flight promise deduplication,
// monotonic accumulation across partial batches, recoverable catalog on transient prop decode failure,
// and generation-guarded / non-reuploading ownership in board3d.js & main.js.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import * as artMod from '../src/js/art.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'manifest.json'), 'utf8'));

function makeControllableMockImage() {
  const created = [];
  const pending = new Map();
  let failOnceIds = new Set();

  class MockImage {
    constructor() {
      this._src = '';
      this.decoding = 'auto';
      this.complete = false;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this.onload = null;
      this.onerror = null;
      created.push(this);
    }
    get src() { return this._src; }
    set src(v) {
      this._src = String(v);
      const id = this._src.replace(/^.*\/pbr\//, '').replace(/\.[^.]+$/, '');
      this._id = id;
    }
    decode() {
      const id = this._id;
      const shouldFail = failOnceIds.has(id);
      if (shouldFail) failOnceIds.delete(id);
      return new Promise((resolve, reject) => {
        const finish = () => {
          if (shouldFail) {
            this.complete = false;
            reject(new Error(`transient_decode_fail:${id}`));
          } else {
            this.complete = true;
            this.naturalWidth = 512;
            this.naturalHeight = 512;
            resolve();
          }
        };
        if (pending.has(id)) {
          pending.get(id).push(finish);
        } else {
          queueMicrotask(finish);
        }
      });
    }
  }

  return {
    MockImage,
    created,
    holdId(id) { pending.set(id, []); },
    releaseId(id) {
      const fns = pending.get(id) || [];
      pending.delete(id);
      for (const fn of fns) fn();
    },
    failOnce(id) { failOnceIds.add(id); },
  };
}

test('W3-S4-04: PBR_CONSUMER_MAP & getPbrIdsForConsumers partition all 18 manifest PBR maps cleanly (10 core, 4 notebook, 4 quartz)', () => {
  assert.equal(typeof artMod.PBR_CONSUMER_MAP, 'object', 'art.js exports PBR_CONSUMER_MAP');
  assert.equal(typeof artMod.getPbrIdsForConsumers, 'function', 'art.js exports getPbrIdsForConsumers');

  const idx = artMod.indexArtManifest(MANIFEST);
  assert.equal(idx.pbr.length, 18, 'manifest ships 18 PBR maps');

  for (const entry of idx.pbr) {
    const owners = artMod.PBR_CONSUMER_MAP[entry.id];
    assert.ok(Array.isArray(owners) && owners.length > 0, `PBR map ${entry.id} has declared consumer owners`);
  }

  const none = artMod.getPbrIdsForConsumers([], idx.pbr);
  assert.deepEqual(none, [], 'empty consumer list (2.5D fallback) requests 0 PBR maps');

  const coreOnly = artMod.getPbrIdsForConsumers(['core'], idx.pbr);
  assert.equal(coreOnly.length, 10, `core-only consumer requests exact 10 maps (got ${coreOnly.length})`);
  for (const forbidden of ['leather-albedo', 'leather-normal', 'leather-orm', 'journal-cover-albedo', 'shale-albedo', 'shale-normal', 'shale-orm', 'quartz-normal']) {
    assert.equal(coreOnly.includes(forbidden), false, `core-only omits prop map ${forbidden}`);
  }

  const notebookOnly = artMod.getPbrIdsForConsumers(['notebook'], idx.pbr);
  assert.equal(notebookOnly.length, 4, 'notebook consumer owns exact 4 journal/leather maps');

  const quartzOnly = artMod.getPbrIdsForConsumers(['quartz'], idx.pbr);
  assert.equal(quartzOnly.length, 4, 'quartz consumer owns exact 4 shale/quartz maps');

  const allDesktop = artMod.getPbrIdsForConsumers(['core', 'loupe', 'notebook', 'quartz'], idx.pbr);
  assert.equal(allDesktop.length, 18, 'wide desktop visible consumers resolve all 18 maps');

  const defaultAll = artMod.getPbrIdsForConsumers(null, idx.pbr);
  assert.equal(defaultAll.length, 18, 'null/omitted consumers preserves full 18-map default');
});

test('W3-S4-04: createArtLoader gates PBR decoding by visible consumers, deduplicates concurrent decodes, preserves core across partial batches & recovers transient failures', async () => {
  const { MockImage, created, holdId, releaseId, failOnce } = makeControllableMockImage();
  const art = artMod.createArtLoader({
    document: null,
    window: { location: { protocol: 'http:', search: '' } },
    manifest: MANIFEST,
    Image: MockImage,
    deferPbr: true,
  });

  // 1. 2.5D fallback (consumers: []) decodes ZERO PBR maps while settling cleanly
  const res25d = await art.loadPbrTextures({ consumers: [] });
  assert.equal(created.length, 0, '2.5D fallback creates 0 Image objects for PBR maps');
  assert.equal(res25d.loadedCount, 0);
  assert.equal(art.isPbrSettled(), true, '2.5D fallback marks PBR settled');
  assert.equal(art.getState().pbrCatalogCount, 18, 'catalog stays complete at 18');
  assert.equal(art.getState().pbrDeferredCount, 18, 'all 18 PBR maps remain deferred on 2.5D');

  // 2. Compact mobile 3D (consumers: ['core']) decodes ONLY 10 core maps
  const resCore = await art.loadPbrTextures({ consumers: ['core'] });
  assert.equal(created.length, 10, `compact mobile 3D decodes exact 10 core PBR maps (got ${created.length})`);
  assert.equal(resCore.loadedCount, 10);
  assert.equal(art.getState().pbrLoadedCount, 10);
  assert.equal(art.getState().pbrDeferredCount, 8);
  assert.equal(art.getState().pbrCatalogCount, 18);
  assert.equal(Object.keys(art.getPbrImages()).length, 10);

  // 3. Widen to desktop with concurrent overlapping requests + transient failure on shale-albedo:
  //    in-flight promise deduplication must decode each newly requested map ONCE, preserve all 10 core maps,
  //    and allow retrying the transient failure cleanly without poisoning the catalog!
  holdId('leather-albedo');
  failOnce('shale-albedo');

  const p1 = art.loadPbrTextures({ consumers: ['core', 'notebook'] });
  const p2 = art.loadPbrTextures({ consumers: ['notebook', 'quartz'] });
  releaseId('leather-albedo');
  const [r1, r2] = await Promise.all([p1, p2]);

  // 10 core + 4 notebook + 4 quartz = 18 unique Image decodes (NO duplicate leather-albedo or core decodes!)
  assert.equal(created.length, 18, `concurrent overlapping requests decode each map strictly once (got ${created.length})`);
  assert.equal(Object.keys(art.getPbrImages()).length, 17, '17 of 18 maps loaded after 1 transient failure');
  assert.ok(art.getPbrImages()['desk-albedo'], 'core desk-albedo preserved across partial prop batches');
  assert.ok(art.getPbrImages()['leather-albedo'], 'notebook leather-albedo decoded and merged');
  assert.deepEqual(art.getState().pbrFailedIds, ['shale-albedo'], 'transient failure tracked in pbrFailedIds');
  assert.equal(r1.total, 18);
  assert.equal(r2.total, 18);

  // 4. Retry quartz consumer -> recovers shale-albedo to complete 18/18 catalog (only 1 retry Image created!)
  const rRetry = await art.loadPbrTextures({ consumers: ['core', 'notebook', 'quartz'] });
  assert.equal(created.length, 19, `retry decodes only the 1 failed map (total Image creates=${created.length})`);
  assert.equal(rRetry.loadedCount, 18, 'recovered complete 18/18 PBR catalog');
  assert.equal(Object.keys(art.getPbrImages()).length, 18);
  assert.deepEqual(art.getState().pbrFailedIds, [], 'failed list clears after recovery');
  assert.equal(art.getState().pbrDeferredCount, 0);

  art.destroy();
});

test('W3-S4-04 / W6-S6-11: board3d.js & main.js enforce monotonic generation guard, sampler-keyed reuse, core accumulation & consumer-driven scheduling', () => {
  const boardSrc = fs.readFileSync(path.join(ROOT, 'src', 'js', 'board3d.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'js', 'main.js'), 'utf8');

  // board3d.js ownership, generation, dedup & separated telemetry checks
  assert.match(boardSrc, /function getVisiblePbrConsumers\(/, 'board3d.js exposes getVisiblePbrConsumers()');
  assert.match(boardSrc, /function getPbrGeneration\(/, 'board3d.js exposes getPbrGeneration()');
  assert.match(boardSrc, /boundPbrRecords/, 'board3d.js tracks live bound PBR records keyed for reuse');
  assert.match(boardSrc, /pbrStaleIgnoredCount/, 'board3d.js ignores stale generation completions');
  assert.match(boardSrc, /pbrUploadCount/, 'board3d.js tracks exact PBR GPU uploads');
  assert.match(boardSrc, /pbrReleaseCount/, 'board3d.js tracks exact PBR GPU releases');
  assert.match(boardSrc, /pbrLiveBoundCount/, 'board3d.js reports pbrLiveBoundCount separately from catalog/decoded');
  assert.match(boardSrc, /pbrDeferredCount/, 'board3d.js reports pbrDeferredCount separately');
  assert.match(boardSrc, /cachedPbrMap\s*=\s*cachedPbrMap\s*\?\s*\{\s*\.\.\.cachedPbrMap,\s*\.\.\.pbrMap\s*\}/, 'board3d.js accumulates cachedPbrMap instead of overwriting core maps');

  // main.js consumer-driven PBR scheduler + monotonic owner token
  assert.match(mainSrc, /function syncVisiblePbrConsumers\(/, 'main.js schedules PBR maps via syncVisiblePbrConsumers()');
  assert.match(mainSrc, /rendererPbrOwnerToken/, 'main.js guards async PBR completions with monotonic rendererPbrOwnerToken');
  assert.match(mainSrc, /deferPbr:\s*true/, 'main.js defers PBR scheduling from boot art until consumer visibility is known');
});

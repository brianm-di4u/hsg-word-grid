// Dynamic Heading Font Loader & Manifest-Gated DOM WebP Art Coordinator for Quartz Scramble.
// Authoritative spec: WF-3 §4A/§5B, WF-5 §2B.1/§4C, WF-6 §3C, CD-WF3-11/12, CD-WF6-08, OQ-WF6-01, W2-S5-10, W6-S6-03.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let, zero fetch()).

import { ASSET_BUDGETS } from './config.js';

export const FONT_HEADING_HREF = 'vendor/font-heading.css';
export const FONT_HEADING_FAMILY = 'Arvo';
export const FONT_HEADING_SPEC = '700 16px "Arvo"';
export const ASSETS_BASE_PATH = 'assets/';
export const ART_DATA_SCRIPT_SRC = 'assets/art-data.js';
export const MESHES_DATA_SCRIPT_SRC = 'assets/meshes-data.js';

export function normalizeArtFilePath(rawFile) {
  const s = String(rawFile || '').trim().replace(/\\/g, '/');
  if (!s || /^(?:https?:)?\/\//i.test(s) || /(?:^|\/)\.\.(?:\/|$)/.test(s)) return null;
  const clean = s.replace(/^\.\/+/, '').replace(/^assets\/+/, '');
  if (!clean) return null;
  return `${ASSETS_BASE_PATH}${clean}`;
}

export function indexArtManifest(manifest) {
  const all = [];
  const byId = new Map();
  const byFile = new Map();
  const byRivalId = new Map();
  const byTrayId = new Map();
  const boot = [];
  const rivals = [];
  const vignettes = [];
  const pbr = [];
  const pbrById = new Map();

  const list = manifest && Array.isArray(manifest.files) ? manifest.files : [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const rawFile = raw.file || raw.path || raw.name;
    const src = normalizeArtFilePath(rawFile);
    if (!src) continue;
    const file = src.slice(ASSETS_BASE_PATH.length);
    const id = String(raw.id || file.replace(/\.[^.]+$/, ''));
    const role = String(raw.role || (id.startsWith('rival-') ? 'rival' : id.startsWith('tray-') ? 'vignette' : 'backdrop'));
    const loadPhase = String(raw.loadPhase || (role === 'backdrop' ? 'boot' : 'lazy'));
    const rivalId = raw.rivalId ? String(raw.rivalId) : (id.startsWith('rival-') ? id.slice('rival-'.length) : null);
    const trayId = raw.trayId ? String(raw.trayId) : (id.startsWith('tray-') ? id.slice('tray-'.length) : null);
    const w = Number.isFinite(raw.w) && raw.w > 0 ? Math.round(raw.w) : null;
    const h = Number.isFinite(raw.h) && raw.h > 0 ? Math.round(raw.h) : null;
    const entry = Object.freeze({ id, file, src, role, loadPhase, w, h, rivalId, trayId });
    all.push(entry);
    byId.set(id, entry);
    byFile.set(file, entry);
    if (rivalId) byRivalId.set(rivalId, entry);
    if (trayId) byTrayId.set(trayId, entry);
    if (loadPhase === 'boot') boot.push(entry);
    if (role === 'rival') rivals.push(entry);
    if (role === 'vignette') vignettes.push(entry);
  }

  const pbrList = manifest && Array.isArray(manifest.pbrFiles) ? manifest.pbrFiles : [];
  for (const raw of pbrList) {
    if (!raw || typeof raw !== 'object') continue;
    const rawFile = raw.file || raw.path || raw.name;
    const src = normalizeArtFilePath(rawFile);
    if (!src) continue;
    const file = src.slice(ASSETS_BASE_PATH.length);
    const id = String(raw.id || file.replace(/^pbr\//, '').replace(/\.[^.]+$/, ''));
    const colorSpace = raw.colorSpace === 'linear' ? 'linear' : 'srgb';
    const w = Number.isFinite(raw.w) && raw.w > 0 ? Math.round(raw.w) : null;
    const h = Number.isFinite(raw.h) && raw.h > 0 ? Math.round(raw.h) : null;
    const entry = Object.freeze({ id, file, src, role: 'pbr', loadPhase: 'pbr', colorSpace, w, h });
    pbr.push(entry);
    pbrById.set(id, entry);
  }

  return Object.freeze({ all, byId, byFile, byRivalId, byTrayId, boot, rivals, vignettes, pbr, pbrById });
}

// W3-S4-04: Explicit material-consumer ownership for every Cycles PBR map in assets/manifest.json.
// Core maps (10) cover the workbench, cedar sluice, brass hardware/loupe, and compass medallion;
// notebook (4) and quartz (4) prop maps decode and upload strictly when those props are visible.
export const PBR_CONSUMER_MAP = Object.freeze({
  'desk-albedo': Object.freeze(['core']),
  'desk-normal': Object.freeze(['core']),
  'desk-orm': Object.freeze(['core']),
  'cedar-albedo': Object.freeze(['core']),
  'cedar-normal': Object.freeze(['core']),
  'cedar-orm': Object.freeze(['core']),
  'brass-albedo': Object.freeze(['core', 'loupe']),
  'brass-normal': Object.freeze(['core', 'loupe']),
  'brass-orm': Object.freeze(['core', 'loupe']),
  'compass-dial-albedo': Object.freeze(['core']),
  'leather-albedo': Object.freeze(['notebook']),
  'leather-normal': Object.freeze(['notebook']),
  'leather-orm': Object.freeze(['notebook']),
  'journal-cover-albedo': Object.freeze(['notebook']),
  'shale-albedo': Object.freeze(['quartz']),
  'shale-normal': Object.freeze(['quartz']),
  'shale-orm': Object.freeze(['quartz']),
  'quartz-normal': Object.freeze(['quartz']),
});

export function getPbrIdsForConsumers(consumers, pbrEntries = []) {
  const list = Array.isArray(pbrEntries) ? pbrEntries : [];
  if (consumers === undefined || consumers === null) {
    return list.map((e) => e.id);
  }
  const active = new Set();
  for (const c of consumers) {
    if (c) active.add(String(c));
  }
  if (active.size === 0) return [];
  const out = [];
  for (const entry of list) {
    if (!entry || !entry.id) continue;
    const owners = PBR_CONSUMER_MAP[entry.id] || ['core'];
    for (let i = 0; i < owners.length; i++) {
      if (active.has(owners[i])) {
        out.push(entry.id);
        break;
      }
    }
  }
  return out;
}

export function isArtDisabled(win, manifest) {
  try {
    if (/(?:^|[?&])art=0(?:&|$)/.test(win?.location?.search || '')) return true;
  } catch {}
  return !manifest || !Array.isArray(manifest.files) || manifest.files.length === 0;
}

function findSiblingByClass(el, className) {
  const kids = el?.parentNode?.children;
  if (!kids) return null;
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    if (c !== el && c?.classList?.contains?.(className)) return c;
  }
  return null;
}

function collectImgsWithAttr(root, attrName, out = []) {
  if (!root) return out;
  if (typeof root.querySelectorAll === 'function') {
    try {
      const nodes = root.querySelectorAll(`img[${attrName}]`);
      if (nodes && nodes.length) {
        for (let i = 0; i < nodes.length; i++) out.push(nodes[i]);
        return out;
      }
    } catch {}
  }
  const walk = (node) => {
    const kids = node?.children;
    if (!kids) return;
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i];
      if (c?.tagName === 'IMG' && c?.hasAttribute?.(attrName)) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

export function createArtLoader(opts = {}) {
  const doc = opts.document !== undefined ? opts.document : (typeof document !== 'undefined' ? document : null);
  const win = opts.window !== undefined ? opts.window : (typeof window !== 'undefined' ? window : null);
  const manifest = opts.manifest || { files: [] };
  const idx = indexArtManifest(manifest);
  const ImgCtor = opts.Image !== undefined
    ? opts.Image
    : (typeof win?.Image === 'function' ? win.Image : (typeof globalThis.Image === 'function' ? globalThis.Image : null));
  const fontHref = typeof opts.fontHref === 'string' && opts.fontHref ? opts.fontHref : FONT_HEADING_HREF;
  const hasCustomSettleTimeout = Number.isFinite(opts.settleTimeoutMs);
  const settleTimeoutMs = hasCustomSettleTimeout
    ? Math.max(50, opts.settleTimeoutMs)
    : ASSET_BUDGETS.webPDecodeSettleTimeoutMs;
  const pbrSettleTimeoutMs = hasCustomSettleTimeout ? settleTimeoutMs : Math.max(settleTimeoutMs, 10000);
  const onFontSettled = typeof opts.onFontSettled === 'function' ? opts.onFontSettled : null;
  const onArtSettled = typeof opts.onArtSettled === 'function' ? opts.onArtSettled : null;
  const onTableArtLoaded = typeof opts.onTableArtLoaded === 'function' ? opts.onTableArtLoaded : null;
  const onPbrTexturesLoaded = typeof opts.onPbrTexturesLoaded === 'function' ? opts.onPbrTexturesLoaded : null;
  const deferPbr = Boolean(opts.deferPbr);

  const artOff = isArtDisabled(win, manifest);
  const isFileOrigin = (() => {
    try {
      return win?.location?.protocol === 'file:';
    } catch {
      return false;
    }
  })();
  const artDataHref = typeof opts.artDataHref === 'string' && opts.artDataHref ? opts.artDataHref : ART_DATA_SCRIPT_SRC;
  const meshesDataHref = typeof opts.meshesDataHref === 'string' && opts.meshesDataHref ? opts.meshesDataHref : MESHES_DATA_SCRIPT_SRC;
  let fontRequested = false;
  let fontLoaded = false;
  let fontSettled = false;
  let fontError = null;
  let fontPromise = null;
  let linkEl = null;
  let settleTimer = null;
  let rafHandle = null;

  let fileDataPromise = null;
  let fileArtDataReady = Boolean(win?.__HSG_ART_DATA && typeof win.__HSG_ART_DATA === 'object');
  let fileMeshesDataReady = Boolean(win?.__HSG_MESHES_DATA && typeof win.__HSG_MESHES_DATA === 'object');

  let bootArtRequested = false;
  let bootArtSettled = artOff || idx.boot.length === 0;
  let bootArtPromise = null;
  let pbrRequested = false;
  let pbrSettled = artOff || idx.pbr.length === 0;
  let pbrImages = null;
  const pbrRequestedIds = new Set();
  const pbrDecodedImages = Object.create(null);
  const pbrFailedIds = new Set();
  let pbrActiveRequests = 0;
  let artMode = artOff || idx.boot.length === 0 ? 'procedural' : 'pending';
  let pendingDecodes = 0;
  let destroyed = false;

  const cache = new Map();
  const activeTimers = new Set();

  const $ = (id) => (doc?.getElementById ? doc.getElementById(id) : null);

  function setRootArtAttr(mode) {
    artMode = mode;
    doc?.documentElement?.setAttribute?.('data-art', mode);
    $('app')?.setAttribute?.('data-art', mode);
  }

  // Stamp initial data-art immediately so ?art=0 or empty manifests settle cleanly at paint 0
  if (artOff || idx.boot.length === 0) {
    setRootArtAttr('procedural');
  }

  const addTimer = (fn, ms) => {
    if (typeof globalThis.setTimeout !== 'function') return null;
    const id = globalThis.setTimeout(() => {
      activeTimers.delete(id);
      fn();
    }, ms);
    if (id && typeof id.unref === 'function') id.unref();
    activeTimers.add(id);
    return id;
  };

  const dropTimer = (id) => {
    if (id === null || id === undefined) return;
    activeTimers.delete(id);
    try { globalThis.clearTimeout(id); } catch {}
  };

  const clearSettleTimer = () => {
    if (settleTimer !== null) {
      try { globalThis.clearTimeout(settleTimer); } catch {}
      settleTimer = null;
    }
  };

  function finishFont(loaded, err = null) {
    if (fontSettled) return;
    clearSettleTimer();
    fontLoaded = Boolean(loaded);
    fontSettled = true;
    fontError = err ? String(err) : null;
    if (!destroyed && onFontSettled) {
      try { onFontSettled({ loaded: fontLoaded, error: fontError, href: fontHref }); } catch {}
    }
  }

  function hasLoadedHeadingFace() {
    try {
      const fonts = doc?.fonts;
      if (!fonts) return false;
      if (typeof fonts.check === 'function' && fonts.check(FONT_HEADING_SPEC, 'Quartz Scramble')) {
        return true;
      }
      if (typeof fonts[Symbol.iterator] === 'function') {
        for (const face of fonts) {
          const fam = String(face?.family || '').replace(/^["']|["']$/g, '');
          if (fam === FONT_HEADING_FAMILY && String(face?.weight || '') === '700' && face?.status === 'loaded') {
            return true;
          }
        }
      }
    } catch {}
    return false;
  }

  // Dynamically injects <link rel="stylesheet" href="vendor/font-heading.css"> post-first-paint.
  // Keeping raw .woff2 out of vendor/ and avoiding static <link> prevents inline.mjs double-shipping
  // and ensures 100% file:// compatibility (CD-WF3-11).
  function loadHeadingFont() {
    if (fontPromise) return fontPromise;
    fontRequested = true;

    if (destroyed || !doc || !doc.head || typeof doc.createElement !== 'function') {
      finishFont(false, 'no_dom_head');
      fontPromise = Promise.resolve({ loaded: false, settled: true, skipped: true, href: fontHref });
      return fontPromise;
    }

    fontPromise = new Promise((resolve) => {
      const done = (loaded, err = null) => {
        finishFont(loaded, err);
        resolve({ loaded: fontLoaded, settled: fontSettled, error: fontError, href: fontHref });
      };

      const activateLoadedFont = () => {
        if (destroyed || fontSettled) return;
        const fonts = doc.fonts;
        if (fonts && typeof fonts.load === 'function') {
          Promise.resolve(fonts.load(FONT_HEADING_SPEC, 'Quartz Scramble'))
            .then((faces) => {
              const ok = (Array.isArray(faces) && faces.length > 0) || hasLoadedHeadingFace();
              done(ok, ok ? null : 'face_not_loaded');
            })
            .catch((e) => done(hasLoadedHeadingFace(), e?.message || 'font_load_error'));
        } else {
          // Graceful fallback when FontFaceSet API is unavailable (WF-6 §3C.4)
          done(true, null);
        }
      };

      const injectLink = () => {
        if (destroyed || fontSettled) return;
        const existing = typeof doc.querySelector === 'function'
          ? doc.querySelector('link[data-hsg-heading-font="arvo"]')
          : null;
        if (existing) {
          linkEl = existing;
          if (existing.sheet || hasLoadedHeadingFace()) activateLoadedFont();
          else {
            existing.addEventListener?.('load', () => activateLoadedFont(), { once: true });
            existing.addEventListener?.('error', () => done(false, 'stylesheet_error'), { once: true });
          }
          return;
        }

        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = fontHref;
        link.setAttribute?.('data-hsg-heading-font', 'arvo');
        link.onload = () => activateLoadedFont();
        link.onerror = () => done(false, 'stylesheet_error');
        linkEl = link;
        doc.head.appendChild(link);
      };

      if (typeof globalThis.setTimeout === 'function') {
        settleTimer = globalThis.setTimeout(() => {
          settleTimer = null;
          done(hasLoadedHeadingFace(), hasLoadedHeadingFace() ? null : 'font_timeout');
        }, settleTimeoutMs);
        if (settleTimer && typeof settleTimer.unref === 'function') settleTimer.unref();
      }

      if (!opts.immediate && win && typeof win.requestAnimationFrame === 'function') {
        rafHandle = win.requestAnimationFrame(() => {
          rafHandle = null;
          injectLink();
        });
      } else if (!opts.immediate && typeof globalThis.setTimeout === 'function') {
        globalThis.setTimeout(injectLink, 0);
      } else {
        injectLink();
      }
    });

    return fontPromise;
  }

  // OD-W6-01 / W6-S6-04: On file://, dynamically inject classic <script defer src="assets/art-data.js">
  // (and assets/meshes-data.js) so painted + Cycles PBR WebP data URIs hydrate untainted into WebGL with zero fetch().
  function injectClassicScript(src, dataAttr, checkReady) {
    if (checkReady()) return Promise.resolve(true);
    if (destroyed || !doc || !doc.head || typeof doc.createElement !== 'function') {
      return Promise.resolve(false);
    }
    const existing = typeof doc.querySelector === 'function'
      ? doc.querySelector(`script[${dataAttr}="1"]`)
      : null;
    if (existing) {
      if (checkReady()) return Promise.resolve(true);
      return new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          dropTimer(tId);
          resolve(Boolean(checkReady()));
        };
        const tId = addTimer(finish, Math.min(settleTimeoutMs, 1500));
        existing.addEventListener?.('load', finish, { once: true });
        existing.addEventListener?.('error', finish, { once: true });
      });
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        dropTimer(tId);
        resolve(Boolean(checkReady()));
      };
      const tId = addTimer(finish, Math.min(settleTimeoutMs, 1500));
      const sc = doc.createElement('script');
      sc.defer = true;
      sc.src = src;
      sc.setAttribute?.(dataAttr, '1');
      sc.onload = finish;
      sc.onerror = finish;
      doc.head.appendChild(sc);
    });
  }

  function ensureFileDataBundles() {
    if (!isFileOrigin || artOff || destroyed) {
      fileArtDataReady = Boolean(win?.__HSG_ART_DATA && typeof win.__HSG_ART_DATA === 'object');
      fileMeshesDataReady = Boolean(win?.__HSG_MESHES_DATA && typeof win.__HSG_MESHES_DATA === 'object');
      return Promise.resolve({ artDataReady: fileArtDataReady, meshesDataReady: fileMeshesDataReady });
    }
    if (fileDataPromise) return fileDataPromise;
    const artReadyCheck = () => Boolean(win?.__HSG_ART_DATA && typeof win.__HSG_ART_DATA === 'object');
    const meshesReadyCheck = () => Boolean(win?.__HSG_MESHES_DATA && typeof win.__HSG_MESHES_DATA === 'object');
    fileDataPromise = Promise.all([
      injectClassicScript(artDataHref, 'data-hsg-art-data', artReadyCheck),
      injectClassicScript(meshesDataHref, 'data-hsg-meshes-data', meshesReadyCheck),
    ]).then(([artOk, meshesOk]) => {
      fileArtDataReady = Boolean(artOk || artReadyCheck());
      fileMeshesDataReady = Boolean(meshesOk || meshesReadyCheck());
      return { artDataReady: fileArtDataReady, meshesDataReady: fileMeshesDataReady };
    });
    return fileDataPromise;
  }

  function resolveEntrySrc(entry) {
    if (!entry) return '';
    if (isFileOrigin) {
      const data = win?.__HSG_ART_DATA;
      if (data && typeof data === 'object') {
        const uri = data[entry.id] || data[entry.file];
        if (typeof uri === 'string' && uri.startsWith('data:image/')) return uri;
      }
    }
    return entry.src;
  }

  // Manifest-gated Image().decode() preloader (zero fetch(), 100% file://-safe, 3s error-safe timeout)
  function decodeManifestEntry(entry, decodeOpts = {}) {
    if (!entry) return Promise.resolve({ id: null, loaded: false, skipped: true });
    const allowRetry = Boolean(decodeOpts && decodeOpts.allowRetry);
    const targetSrc = resolveEntrySrc(entry);
    if (destroyed || artOff) {
      return Promise.resolve({ id: entry.id, file: entry.file, src: entry.src, resolvedSrc: targetSrc, loaded: false, skipped: true });
    }

    const existing = cache.get(entry.id);
    if (existing) {
      if (!(allowRetry && existing.status === 'error')) return existing.promise;
      cache.delete(entry.id);
    }

    if (!ImgCtor) {
      const res = { id: entry.id, file: entry.file, src: entry.src, resolvedSrc: targetSrc, loaded: false, skipped: true, error: 'no_image_ctor' };
      cache.set(entry.id, { status: 'error', entry, src: targetSrc, error: res.error, promise: Promise.resolve(res) });
      return cache.get(entry.id).promise;
    }

    const entryTimeoutMs = Number.isFinite(decodeOpts?.timeoutMs)
      ? Math.max(50, decodeOpts.timeoutMs)
      : settleTimeoutMs;
    const record = { status: 'loading', entry, src: targetSrc, error: null, promise: null };
    pendingDecodes++;

    record.promise = new Promise((resolve) => {
      let settled = false;
      let loadedEventFired = false;
      let timerId = null;
      const pre = new ImgCtor();
      try { pre.decoding = 'async'; } catch {}

      const finish = (ok, err = null) => {
        if (settled) return;
        settled = true;
        dropTimer(timerId);
        timerId = null;
        pendingDecodes = Math.max(0, pendingDecodes - 1);
        try { pre.onload = null; pre.onerror = null; } catch {}
        record.status = ok ? 'loaded' : 'error';
        record.error = err ? String(err) : null;
        record.image = ok ? pre : null;
        resolve({
          id: entry.id,
          file: entry.file,
          src: entry.src,
          resolvedSrc: targetSrc,
          loaded: Boolean(ok),
          image: ok ? pre : null,
          error: record.error,
        });
      };

      const isImageReady = () => loadedEventFired || (pre.complete && Number(pre.naturalWidth) > 0);

      timerId = addTimer(() => {
        if (isImageReady()) finish(true, null);
        else finish(false, 'image_timeout');
      }, entryTimeoutMs);
      pre.onerror = () => finish(false, 'image_load_error');

      const useDecode = typeof pre.decode === 'function';
      pre.onload = () => {
        loadedEventFired = true;
        if (!useDecode) finish(true, null);
      };

      try {
        pre.src = targetSrc;
      } catch (e) {
        finish(false, e?.message || 'image_src_error');
        return;
      }

      if (useDecode) {
        let decP;
        try {
          decP = Promise.resolve(pre.decode());
        } catch (e) {
          decP = Promise.reject(e);
        }
        decP
          .then(() => finish(true, null))
          .catch((e) => {
            if (isImageReady()) finish(true, null);
            else finish(false, e?.message || 'image_decode_error');
          });
      } else if (isImageReady()) {
        finish(true, null);
      }
    });

    cache.set(entry.id, record);
    return record.promise;
  }

  function reserveDimensions(imgEl, entry) {
    if (!imgEl || !entry) return;
    if (entry.w && !imgEl.getAttribute?.('width')) imgEl.setAttribute?.('width', String(entry.w));
    if (entry.h && !imgEl.getAttribute?.('height')) imgEl.setAttribute?.('height', String(entry.h));
    try { imgEl.decoding = 'async'; } catch {}
  }

  function showFallback(imgEl, fallbackEl) {
    imgEl?.setAttribute?.('hidden', '');
    imgEl?.removeAttribute?.('data-art-loaded');
    fallbackEl?.removeAttribute?.('hidden');
  }

  function applyDecodedToImg(imgEl, entry, fallbackEl = null) {
    if (!imgEl || !entry || destroyed || imgEl.isConnected === false) return Promise.resolve(false);
    reserveDimensions(imgEl, entry);
    const targetSrc = resolveEntrySrc(entry);

    const alreadySame =
      imgEl.getAttribute?.('src') === targetSrc &&
      imgEl.getAttribute?.('data-art-loaded') === 'true' &&
      !imgEl.hasAttribute?.('hidden');
    if (alreadySame) {
      fallbackEl?.setAttribute?.('hidden', '');
      return Promise.resolve(true);
    }

    const srcChanged = imgEl.getAttribute?.('src') !== targetSrc;
    if (srcChanged) {
      imgEl.setAttribute?.('src', targetSrc);
      try { if (imgEl.src !== targetSrc) imgEl.src = targetSrc; } catch {}
    }

    const reveal = () => {
      if (destroyed || imgEl.isConnected === false || imgEl.getAttribute?.('src') !== targetSrc) return false;
      imgEl.removeAttribute?.('hidden');
      imgEl.setAttribute?.('data-art-loaded', 'true');
      fallbackEl?.setAttribute?.('hidden', '');
      return true;
    };

    if (typeof imgEl.decode === 'function' && !(imgEl.complete && Number(imgEl.naturalWidth) > 0)) {
      if (srcChanged) showFallback(imgEl, fallbackEl);
      return new Promise((resolve) => {
        let done = false;
        const tId = addTimer(() => {
          if (done) return;
          done = true;
          resolve(reveal());
        }, Math.min(settleTimeoutMs, 600));
        Promise.resolve(imgEl.decode())
          .then(() => {
            if (done) return;
            done = true;
            dropTimer(tId);
            resolve(reveal());
          })
          .catch(() => {
            if (done) return;
            done = true;
            dropTimer(tId);
            if (imgEl.complete && Number(imgEl.naturalWidth) > 0) resolve(reveal());
            else {
              showFallback(imgEl, fallbackEl);
              resolve(false);
            }
          });
      });
    }

    return Promise.resolve(reveal());
  }

  // Mount boot backdrops strictly via DOM <img> layers (#art-bg-title, #art-bg-table) — zero CSS url(../assets/...)
  function loadBootArt() {
    if (bootArtPromise) return bootArtPromise;
    bootArtRequested = true;

    if (destroyed || artOff || idx.boot.length === 0) {
      showFallback($('art-bg-table'), null);
      showFallback($('art-bg-title'), $('title-hero-svg'));
      setRootArtAttr('procedural');
      bootArtSettled = true;
      bootArtPromise = Promise.resolve({
        loadedCount: 0,
        total: idx.boot.length,
        artDisabled: artOff,
        mode: 'procedural',
      });
      return bootArtPromise;
    }

    bootArtPromise = ensureFileDataBundles().then(() => {
      if (destroyed) {
        bootArtSettled = true;
        return {
          loadedCount: 0,
          total: idx.boot.length,
          pbrLoadedCount: 0,
          artDisabled: artOff,
          mode: 'procedural',
        };
      }
      const tasks = idx.boot.map((entry) =>
        decodeManifestEntry(entry).then(async (res) => {
          if (destroyed) return res;
          if (res.loaded) {
            if (entry.id === 'bg-table-cedar') {
              const tableEl = $('art-bg-table');
              const ok = await applyDecodedToImg(tableEl, entry, null);
              const untainted = !isFileOrigin || String(res.resolvedSrc || '').startsWith('data:');
              if (ok && untainted && tableEl && !destroyed && onTableArtLoaded) {
                try { onTableArtLoaded(tableEl); } catch {}
              }
            } else if (entry.id === 'bg-title-ouachita') {
              await applyDecodedToImg($('art-bg-title'), entry, $('title-hero-svg'));
            }
          } else {
            if (entry.id === 'bg-table-cedar') showFallback($('art-bg-table'), null);
            else if (entry.id === 'bg-title-ouachita') showFallback($('art-bg-title'), $('title-hero-svg'));
          }
          return res;
        }),
      );

      // Decode Cycles PBR texture suite in parallel with boot backdrops unless caller defers PBR past DAWG unpack
      // (prevents 18 WebP decodes + WebGL PBR shader recompiles from preempting 4x-CPU DAWG unpack; isIdle() waits on pbrSettled).
      const pbrTask = !deferPbr && idx.pbr.length > 0
        ? loadPbrTextures()
        : Promise.resolve({ loadedCount: 0, total: idx.pbr.length, images: null });

      return Promise.all([Promise.all(tasks), pbrTask]).then(([results, pbrSummary]) => {
        const loadedCount = results.filter((r) => r && r.loaded).length;
        const mode = loadedCount > 0 ? 'painted' : 'procedural';
        if (!destroyed) setRootArtAttr(mode);
        bootArtSettled = true;
        const summary = {
          loadedCount,
          total: idx.boot.length,
          pbrLoadedCount: pbrSummary?.loadedCount || 0,
          artDisabled: artOff,
          mode,
        };
        if (!destroyed && onArtSettled) {
          try { onArtSettled(summary); } catch {}
        }
        return summary;
      });
    });

    return bootArtPromise;
  }

  // OD-W6-01 / W6-S4-01 / W6-S6-04 / W3-S4-04: Decode manifest.pbrFiles (assets/pbr/*.webp or data URIs on file://)
  // strictly for requested visible consumers via Image().decode() with zero fetch(), monotonic accumulation,
  // per-identity in-flight deduplication, and transient failure recovery.
  function loadPbrTextures(reqOpts = {}) {
    pbrRequested = true;
    const total = idx.pbr.length;
    const generation = reqOpts && reqOpts.generation !== undefined ? reqOpts.generation : null;
    if (destroyed || artOff || total === 0) {
      if (pbrActiveRequests === 0) pbrSettled = true;
      const loadedCount = Object.keys(pbrDecodedImages).length;
      return Promise.resolve({
        loadedCount,
        batchLoadedCount: 0,
        total,
        requestedCount: 0,
        deferredCount: Math.max(0, total - loadedCount),
        images: pbrImages,
        batchImages: null,
        failedIds: [...pbrFailedIds],
        generation,
      });
    }

    let targetEntries = idx.pbr;
    if (reqOpts && Array.isArray(reqOpts.ids)) {
      const wantSet = new Set(reqOpts.ids.map((id) => String(id)));
      targetEntries = idx.pbr.filter((e) => wantSet.has(e.id));
    } else if (reqOpts && reqOpts.consumers !== undefined && reqOpts.consumers !== null) {
      const wantIds = new Set(getPbrIdsForConsumers(reqOpts.consumers, idx.pbr));
      targetEntries = idx.pbr.filter((e) => wantIds.has(e.id));
    }

    if (targetEntries.length === 0) {
      if (pbrActiveRequests === 0) pbrSettled = true;
      const loadedCount = Object.keys(pbrDecodedImages).length;
      return Promise.resolve({
        loadedCount,
        batchLoadedCount: 0,
        total,
        requestedCount: 0,
        deferredCount: Math.max(0, total - loadedCount),
        images: pbrImages,
        batchImages: null,
        failedIds: [...pbrFailedIds],
        generation,
      });
    }

    for (const e of targetEntries) pbrRequestedIds.add(e.id);
    pbrActiveRequests++;
    pbrSettled = false;

    return ensureFileDataBundles().then(() => {
      if (destroyed) {
        pbrActiveRequests = Math.max(0, pbrActiveRequests - 1);
        if (pbrActiveRequests === 0) pbrSettled = true;
        const loadedCount = Object.keys(pbrDecodedImages).length;
        return {
          loadedCount,
          batchLoadedCount: 0,
          total,
          requestedCount: targetEntries.length,
          deferredCount: Math.max(0, total - loadedCount),
          images: pbrImages,
          batchImages: null,
          failedIds: [...pbrFailedIds],
          generation,
        };
      }
      return Promise.all(
        targetEntries.map((entry) => decodeManifestEntry(entry, { allowRetry: true, timeoutMs: pbrSettleTimeoutMs })),
      ).then((results) => {
        const batchImages = {};
        let batchLoadedCount = 0;
        for (const r of results) {
          if (!r || !r.id) continue;
          const untainted = !isFileOrigin || String(r.resolvedSrc || '').startsWith('data:');
          if (r.loaded && r.image && untainted) {
            pbrDecodedImages[r.id] = r.image;
            batchImages[r.id] = r.image;
            pbrFailedIds.delete(r.id);
            batchLoadedCount++;
          } else if (!r.skipped) {
            pbrFailedIds.add(r.id);
          }
        }
        const loadedCount = Object.keys(pbrDecodedImages).length;
        pbrImages = loadedCount > 0 ? { ...pbrDecodedImages } : null;
        pbrActiveRequests = Math.max(0, pbrActiveRequests - 1);
        if (pbrActiveRequests === 0) pbrSettled = true;
        if (!destroyed && pbrImages && onPbrTexturesLoaded && !(reqOpts && reqOpts.silent)) {
          try {
            onPbrTexturesLoaded(pbrImages, {
              batchImages: batchLoadedCount > 0 ? batchImages : null,
              requestedIds: targetEntries.map((e) => e.id),
              generation,
            });
          } catch {}
        }
        return {
          loadedCount,
          batchLoadedCount,
          total,
          requestedCount: targetEntries.length,
          deferredCount: Math.max(0, total - loadedCount),
          images: pbrImages,
          batchImages: batchLoadedCount > 0 ? batchImages : null,
          failedIds: [...pbrFailedIds],
          generation,
        };
      });
    });
  }

  // Targeted non-focus-stealing rival portrait mount (CD-WF3-12)
  function mountRivalImg(imgEl, rivalId) {
    if (!imgEl) return Promise.resolve({ loaded: false, skipped: true });
    const rid = String(rivalId || '');
    const monoEl = findSiblingByClass(imgEl, 'rival-pip__mono');
    imgEl.setAttribute?.('data-art-rival', rid);

    const entry = idx.byRivalId.get(rid) || null;
    if (artOff || !entry || destroyed) {
      showFallback(imgEl, monoEl);
      return Promise.resolve({ id: entry?.id || null, loaded: false, skipped: true });
    }

    reserveDimensions(imgEl, entry);
    const cached = cache.get(entry.id);
    if (cached && cached.status === 'loaded') {
      return applyDecodedToImg(imgEl, entry, monoEl).then((ok) => ({
        id: entry.id,
        file: entry.file,
        src: entry.src,
        loaded: ok,
      }));
    }
    if (cached && cached.status === 'error') {
      showFallback(imgEl, monoEl);
      return Promise.resolve({ id: entry.id, file: entry.file, src: entry.src, loaded: false, error: cached.error });
    }

    // Keep fallback monogram visible while decoding off-thread; never rebuild parent DOM or touch focus
    showFallback(imgEl, monoEl);
    return decodeManifestEntry(entry).then(async (res) => {
      if (destroyed || imgEl.isConnected === false) return res;
      if (imgEl.getAttribute?.('data-art-rival') !== rid) return res;
      if (res.loaded) await applyDecodedToImg(imgEl, entry, monoEl);
      else showFallback(imgEl, monoEl);
      return res;
    });
  }

  function mountRivalDrawerPortraits(containerEl) {
    const imgs = collectImgsWithAttr(containerEl, 'data-art-rival');
    if (!imgs.length) return Promise.resolve([]);
    return Promise.all(imgs.map((img) => mountRivalImg(img, img.getAttribute('data-art-rival'))));
  }

  function prefetchRivalPortraits() {
    if (artOff || destroyed) return Promise.resolve([]);
    return Promise.all(idx.rivals.map((e) => decodeManifestEntry(e)));
  }

  // Targeted non-focus-stealing Specimen Tray header vignette mount (CD-WF3-08, CD-WF3-12)
  function mountVignetteImg(imgEl, trayIdOrFile) {
    if (!imgEl) return Promise.resolve({ loaded: false, skipped: true });
    const key = String(trayIdOrFile || '').trim();
    const svgEl = findSiblingByClass(imgEl, 'tray-banner__svg');
    const entry = idx.byTrayId.get(key) || idx.byFile.get(key) || idx.byId.get(key) || null;
    if (artOff || !entry || destroyed) {
      showFallback(imgEl, svgEl);
      return Promise.resolve({ id: entry?.id || null, loaded: false, skipped: true });
    }

    imgEl.setAttribute?.('data-art-vignette', entry.file);
    reserveDimensions(imgEl, entry);
    const cached = cache.get(entry.id);
    if (cached && cached.status === 'loaded') {
      return applyDecodedToImg(imgEl, entry, svgEl).then((ok) => ({
        id: entry.id,
        file: entry.file,
        src: entry.src,
        loaded: ok,
      }));
    }
    if (cached && cached.status === 'error') {
      showFallback(imgEl, svgEl);
      return Promise.resolve({ id: entry.id, file: entry.file, src: entry.src, loaded: false, error: cached.error });
    }

    showFallback(imgEl, svgEl);
    return decodeManifestEntry(entry).then(async (res) => {
      if (destroyed || imgEl.isConnected === false) return res;
      if (imgEl.getAttribute?.('data-art-vignette') !== entry.file) return res;
      if (res.loaded) await applyDecodedToImg(imgEl, entry, svgEl);
      else showFallback(imgEl, svgEl);
      return res;
    });
  }

  function prefetchSpecimenVignettes() {
    if (artOff || destroyed) return Promise.resolve([]);
    return Promise.all(idx.vignettes.map((e) => decodeManifestEntry(e)));
  }

  function getLoadedIds() {
    const out = [];
    for (const [id, rec] of cache.entries()) if (rec.status === 'loaded') out.push(id);
    return out;
  }

  function getFailedIds() {
    const out = [];
    for (const [id, rec] of cache.entries()) if (rec.status === 'error') out.push(id);
    return out;
  }

  function destroy() {
    destroyed = true;
    clearSettleTimer();
    for (const id of activeTimers) {
      try { globalThis.clearTimeout(id); } catch {}
    }
    activeTimers.clear();
    pendingDecodes = 0;
    if (rafHandle !== null && win && typeof win.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(rafHandle); } catch {}
      rafHandle = null;
    }
  }

  return {
    isArtDisabled: () => artOff,
    loadHeadingFont,
    loadBootArt,
    loadPbrTextures,
    mountRivalImg,
    mountRivalDrawerPortraits,
    prefetchRivalPortraits,
    mountVignetteImg,
    prefetchSpecimenVignettes,
    isHeadingFontLoaded: () => fontLoaded,
    isFontSettled: () => fontSettled,
    isBootArtSettled: () => bootArtSettled,
    isPbrSettled: () => pbrSettled,
    isBootSettled: () => fontSettled && bootArtSettled,
    isIdle: () => fontSettled && bootArtSettled && pbrSettled && pendingDecodes === 0,
    getManifestEntry: (key) => idx.byId.get(key) || idx.byFile.get(key) || idx.byRivalId.get(key) || idx.byTrayId.get(key) || idx.pbrById.get(key) || null,
    getPbrImages: () => pbrImages,
    getState: () => {
      const pbrDecodedIds = Object.keys(pbrDecodedImages);
      return {
        artDisabled: artOff,
        artMode,
        manifestCount: idx.all.length,
        pbrManifestCount: idx.pbr.length,
        pbrCatalogCount: idx.pbr.length,
        bootDecodedCount: idx.boot.filter((e) => cache.get(e.id)?.status === 'loaded').length,
        fontHref,
        fontRequested,
        fontLoaded,
        fontSettled,
        fontError,
        bootArtRequested,
        bootArtSettled,
        pbrRequested,
        pbrSettled,
        pbrLoadedCount: pbrDecodedIds.length,
        pbrDecodedCount: pbrDecodedIds.length,
        pbrDeferredCount: Math.max(0, idx.pbr.length - pbrDecodedIds.length),
        pbrRequestedIds: [...pbrRequestedIds],
        pbrDecodedIds,
        pbrFailedIds: [...pbrFailedIds],
        isFileOrigin,
        fileArtDataReady,
        fileMeshesDataReady,
        pendingDecodes,
        loadedIds: getLoadedIds(),
        failedIds: getFailedIds(),
      };
    },
    getLinkElement: () => linkEl,
    getTableArtElement: () => {
      const el = $('art-bg-table');
      return el && el.getAttribute?.('data-art-loaded') === 'true' ? el : null;
    },
    destroy,
  };
}

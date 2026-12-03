// Dynamic Heading Font Loader & Manifest-Gated Art Coordinator for Quartz Scramble.
// Authoritative spec: WF-3 §5B.1, WF-5 §2B.1, WF-6 §3C, CD-WF3-11, OQ-WF6-01, W2-S5-10.
// Pure ESM compatible with shared/tools/inline.mjs (no export *, no export let, zero fetch()).

import { ASSET_BUDGETS } from './config.js';

export const FONT_HEADING_HREF = 'vendor/font-heading.css';
export const FONT_HEADING_FAMILY = 'Arvo';
export const FONT_HEADING_SPEC = '700 16px "Arvo"';

export function isArtDisabled(win, manifest) {
  try {
    if (/(?:^|[?&])art=0(?:&|$)/.test(win?.location?.search || '')) return true;
  } catch {}
  return !manifest || !Array.isArray(manifest.files) || manifest.files.length === 0;
}

export function createArtLoader(opts = {}) {
  const doc = opts.document !== undefined ? opts.document : (typeof document !== 'undefined' ? document : null);
  const win = opts.window !== undefined ? opts.window : (typeof window !== 'undefined' ? window : null);
  const manifest = opts.manifest || { files: [] };
  const fontHref = typeof opts.fontHref === 'string' && opts.fontHref ? opts.fontHref : FONT_HEADING_HREF;
  const settleTimeoutMs = Number.isFinite(opts.settleTimeoutMs)
    ? Math.max(50, opts.settleTimeoutMs)
    : ASSET_BUDGETS.webPDecodeSettleTimeoutMs;
  const onFontSettled = typeof opts.onFontSettled === 'function' ? opts.onFontSettled : null;

  const artOff = isArtDisabled(win, manifest);
  let fontRequested = false;
  let fontLoaded = false;
  let fontSettled = false;
  let fontError = null;
  let fontPromise = null;
  let linkEl = null;
  let settleTimer = null;
  let rafHandle = null;
  let destroyed = false;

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
        // Reuse existing stylesheet if already mounted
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

      // Error-safe settlement ceiling so missing/slow stylesheets never deadlock isIdle()
      if (typeof globalThis.setTimeout === 'function') {
        settleTimer = globalThis.setTimeout(() => {
          settleTimer = null;
          done(hasLoadedHeadingFace(), hasLoadedHeadingFace() ? null : 'font_timeout');
        }, settleTimeoutMs);
        if (settleTimer && typeof settleTimer.unref === 'function') settleTimer.unref();
      }

      // Schedule post-first-paint so initial S02_TITLE_BENCH paints immediately with QSHeadingFallback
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

  function destroy() {
    destroyed = true;
    clearSettleTimer();
    if (rafHandle !== null && win && typeof win.cancelAnimationFrame === 'function') {
      try { win.cancelAnimationFrame(rafHandle); } catch {}
      rafHandle = null;
    }
  }

  return {
    isArtDisabled: () => artOff,
    loadHeadingFont,
    isHeadingFontLoaded: () => fontLoaded,
    isFontSettled: () => fontSettled,
    isBootSettled: () => fontSettled,
    getState: () => ({
      artDisabled: artOff,
      fontHref,
      fontRequested,
      fontLoaded,
      fontSettled,
      fontError,
    }),
    getLinkElement: () => linkEl,
    destroy,
  };
}

// Deterministic FocusManager (WF-5 §5C, WF-6 ERR-10, CD-WF3-12, CD-WF5-01/10).
import { INPUT_GUARDS } from './config.js';
import { gameClock } from './clock.js';

const FSEL = 'button:not([disabled]):not([hidden]),a[href]:not([hidden]),input:not([disabled]):not([hidden]),select:not([disabled]):not([hidden]),textarea:not([disabled]):not([hidden]),[tabindex]:not([tabindex="-1"]):not([hidden])';

function visFocus(e) {
  if (!e || e.disabled) return false;
  if (e.hasAttribute?.('hidden') || e.getAttribute?.('aria-hidden') === 'true') return false;
  if (e.closest?.('[hidden],[inert],[aria-hidden="true"]')) return false;
  if (typeof e.checkVisibility === 'function' && !e.checkVisibility()) return false;
  return e.getAttribute?.('tabindex') !== '-1';
}

export function getFocusableElements(c) {
  return c?.querySelectorAll ? Array.from(c.querySelectorAll(FSEL)).filter(visFocus) : [];
}

export function setInert(e, on) {
  if (!e) return;
  const f = Boolean(on);
  if ('inert' in e) { try { e.inert = f; } catch {} }
  if (e.setAttribute) {
    if (f) { e.setAttribute('inert', ''); e.setAttribute('aria-hidden', 'true'); }
    else { e.removeAttribute('inert'); e.removeAttribute('aria-hidden'); }
  }
}

export function safeFocus(e) {
  if (!e?.focus) return false;
  try { e.focus({ preventScroll: true }); return true; }
  catch { try { e.focus(); return true; } catch { return false; } }
}

export function bindRovingGroup(g, o = {}) {
  if (!g?.addEventListener) return () => {};
  const sel = o.itemSelector || '[role="tab"],[role="radio"]', ori = o.orientation || 'both';
  const onSel = typeof o.onSelect === 'function' ? o.onSelect : null;
  const items = () => g.querySelectorAll ? Array.from(g.querySelectorAll(sel)).filter((e) => !e.disabled && !e.hasAttribute?.('hidden')) : [];
  const onKd = (ev) => {
    const k = ev.key, h = ori !== 'vertical', v = ori !== 'horizontal';
    let d = 0;
    if ((h && k === 'ArrowRight') || (v && k === 'ArrowDown')) d = 1;
    else if ((h && k === 'ArrowLeft') || (v && k === 'ArrowUp')) d = -1;
    else if (k !== 'Home' && k !== 'End') return;
    const ls = items(), cur = ls.indexOf(ev.target);
    if (cur < 0) return;
    ev.preventDefault?.();
    const n = k === 'Home' ? 0 : k === 'End' ? ls.length - 1 : ((cur + d) % ls.length + ls.length) % ls.length;
    for (let i = 0; i < ls.length; i++) ls[i].setAttribute('tabindex', i === n ? '0' : '-1');
    safeFocus(ls[n]);
    onSel?.(ls[n], n);
  };
  g.addEventListener('keydown', onKd);
  return () => g.removeEventListener('keydown', onKd);
}

export function resolveEscapeAction(s = {}) {
  if (s.hasInlineConfirm) return 'dismiss_inline_confirm';
  if (s.hasTopLayer) return 'close_top_layer';
  if (s.isActivePlay && s.chainLength > 0) return 'clear_chain';
  if (s.isActivePlay) return 'pause';
  if (s.isPaused) return 'resume';
  return 'noop';
}

export function createFocusManager(o = {}) {
  const doc = o.document || (typeof document !== 'undefined' ? document : null);
  const clk = o.clock || gameClock;
  const expMs = Number.isFinite(o.expiryGuardMs) && o.expiryGuardMs >= 0 ? o.expiryGuardMs : INPUT_GUARDS.expiryGuardMs;
  let layer = null, cfm = null, inerts = [], expAt = -Infinity;
  // Wall-clock time a layer or inline confirm last closed (Android Back guard: a Back swipe's first touch can land on the sheet first).
  let closedAt = -Infinity;
  const wallNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const held = new Set();

  const clrInert = () => { for (const e of inerts) setInert(e, false); inerts = []; };
  const restore = (r) => {
    if (!r) return false;
    if (r.el && r.el.isConnected !== false && visFocus(r.el)) return safeFocus(r.el);
    const ids = [r.id, ...(Array.isArray(r.fallbackIds) ? r.fallbackIds : [])].filter(Boolean);
    for (const id of ids) {
      const b = doc?.getElementById ? doc.getElementById(id) : null;
      if (b && visFocus(b)) return safeFocus(b);
    }
    return false;
  };

  function openLayer(s = {}) {
    const inh = layer ? { el: layer.el, id: layer.retId, fallbackIds: layer.fallbackIds } : null;
    if (layer) {
      const p = layer; layer = null; clrInert();
      if (s.notifyPrevious !== false) p.onClose?.('replaced');
    }
    const trig = s.returnFocusEl || doc?.activeElement || inh?.el || null;
    layer = {
      id: s.id || 'layer', containerEl: s.containerEl || null,
      el: trig, retId: s.returnFocusId || trig?.id || inh?.id || null,
      fallbackIds: Array.isArray(s.fallbackIds) ? s.fallbackIds : inh?.fallbackIds || null,
      onClose: typeof s.onClose === 'function' ? s.onClose : null,
    };
    if (Array.isArray(s.backgroundEls)) {
      clrInert();
      for (const e of s.backgroundEls) { if (e) { setInert(e, true); inerts.push(e); } }
    }
    const init = s.initialFocusEl || getFocusableElements(layer.containerEl)[0] || layer.containerEl;
    if (init) safeFocus(init);
    return layer;
  }

  function closeLayer(r = 'close') {
    if (!layer) return false;
    const c = layer; layer = null; cfm = null; clrInert(); closedAt = wallNow();
    c.onClose?.(r);
    if (r !== 'replaced') restore({ el: c.el, id: c.retId, fallbackIds: c.fallbackIds });
    return true;
  }

  function openInlineConfirm(s = {}) {
    const trig = s.returnFocusEl || doc?.activeElement || null;
    cfm = {
      id: s.id || 'confirm', containerEl: s.containerEl || null,
      el: trig, retId: s.returnFocusId || trig?.id || null,
      onDismiss: typeof s.onDismiss === 'function' ? s.onDismiss : null,
    };
    const init = s.initialFocusEl || getFocusableElements(cfm.containerEl)[0];
    if (init) safeFocus(init);
    return cfm;
  }

  function dismissInlineConfirm(r = 'cancel') {
    if (!cfm) return false;
    const c = cfm; cfm = null; closedAt = wallNow();
    c.onDismiss?.(r);
    if (r !== 'confirmed') restore({ el: c.el, id: c.retId });
    return true;
  }

  function handleTabTrap(ev) {
    if (!ev || ev.key !== 'Tab') return false;
    const sc = cfm?.containerEl || layer?.containerEl;
    if (!sc) return false;
    const ls = getFocusableElements(sc);
    if (!ls.length) { ev.preventDefault?.(); safeFocus(sc); return true; }
    const cur = doc ? doc.activeElement : ev.target, inside = ls.includes(cur);
    if (ev.shiftKey ? (!inside || cur === ls[0]) : (!inside || cur === ls[ls.length - 1])) {
      ev.preventDefault?.();
      safeFocus(ev.shiftKey ? ls[ls.length - 1] : ls[0]);
      return true;
    }
    return false;
  }

  function handleEscape(ctx = {}) {
    const a = resolveEscapeAction({
      hasInlineConfirm: Boolean(cfm || ctx.hasInlineConfirm),
      hasTopLayer: Boolean(layer || ctx.hasTopLayer),
      isActivePlay: Boolean(ctx.isActivePlay),
      isPaused: Boolean(ctx.isPaused),
      chainLength: Number(ctx.chainLength) || 0,
    });
    if (a === 'dismiss_inline_confirm' && cfm) dismissInlineConfirm('escape');
    else if (a === 'close_top_layer' && layer) closeLayer('escape');
    return a;
  }

  function armExpiryGuard(keys = [], hd = null) {
    expAt = clk.now(); held.clear();
    for (const k of keys || []) held.add(String(k));
    if (hd) safeFocus(hd);
  }
  const recordKeyUp = (k) => { if (k) held.delete(String(k)); };
  function shouldBlockExpiryKey(ev) {
    if (!ev) return false;
    const k = ev.key;
    if (k !== 'Enter' && k !== ' ' && k !== 'Spacebar') return false;
    return Boolean(ev.repeat || held.has(k) || (Number.isFinite(expAt) && clk.now() - expAt < expMs));
  }
  const clearExpiryGuard = () => { expAt = -Infinity; held.clear(); };
  const reset = () => { cfm = null; layer = null; clrInert(); clearExpiryGuard(); };

  return {
    getActiveLayer: () => (layer ? { id: layer.id, containerEl: layer.containerEl } : null),
    hasActiveLayer: () => Boolean(layer), hasInlineConfirm: () => Boolean(cfm),
    msSinceClose: () => wallNow() - closedAt,
    getInertCount: () => inerts.length,
    openLayer, closeLayer, openInlineConfirm, dismissInlineConfirm,
    handleTabTrap, handleEscape, armExpiryGuard, recordKeyUp, shouldBlockExpiryKey, clearExpiryGuard, reset,
  };
}

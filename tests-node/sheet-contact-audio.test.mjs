// W4-S5-04 Node Regression: porch-sheet-contact.
// Verifies every deliberate user-initiated navigation action (About, Settings, How-to, Specimens,
// Words, Modes, Escape dismissal, Assay tabs/Title/S06 Back, Specimen tabs/Field Record, and
// deliberate hosted High Scores / Share Score presses) produces exactly one cedar-peg ui_click
// (480->340 Hz + 1.6 kHz brass partial), while special cues stay distinct (NK-07 crystal seal,
// Assay inspection ripple, latch, sliders, launch) and mute, focus restoration, and programmatic
// opens/reopens add zero sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGameController } from '../src/js/main.js';
import { createVirtualClock, CLOCK_MODES } from '../src/js/clock.js';
import { loadDict } from '../src/js/dict.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dictB64 = fs.readFileSync(path.join(rootDir, 'data', 'dict.b64.txt'), 'utf8').trim();
const cubesData = JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'cubes.json'), 'utf8'));
const specimensData = JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'specimens.json'), 'utf8'));

let cachedDict = null;
async function getDict() {
  if (!cachedDict) cachedDict = await loadDict(dictB64);
  return cachedDict;
}

function makeParam(initial = 0) {
  const events = [];
  return {
    value: initial,
    events,
    setValueAtTime(v, t) { this.value = v; events.push({ op: 'set', v, t }); },
    linearRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'lin', v, t }); },
    exponentialRampToValueAtTime(v, t) { this.value = v; events.push({ op: 'exp', v, t }); },
    setTargetAtTime(v, t, tc) { this.value = v; events.push({ op: 'target', v, t, tc }); },
    cancelScheduledValues(t) { events.push({ op: 'cancel', t }); },
  };
}

function makeAudioContext() {
  const oscs = [];
  const gains = [];
  let state = 'running';
  return {
    sampleRate: 44100,
    currentTime: 1.0,
    destination: { kind: 'destination' },
    get state() { return state; },
    oscs,
    gains,
    resume() { state = 'running'; return Promise.resolve(); },
    suspend() { state = 'suspended'; return Promise.resolve(); },
    close() { state = 'closed'; return Promise.resolve(); },
    createBuffer(ch, len, sr) {
      const chs = Array.from({ length: ch }, () => new Float32Array(len));
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: (i) => chs[i] };
    },
    createGain() {
      const n = { kind: 'gain', gain: makeParam(1), connect(d) { return d; }, disconnect() {} };
      gains.push(n);
      return n;
    },
    createBiquadFilter() {
      return { kind: 'filter', type: 'lowpass', frequency: makeParam(350), Q: makeParam(1), gain: makeParam(0), connect(d) { return d; }, disconnect() {} };
    },
    createOscillator() {
      const n = { kind: 'oscillator', type: 'sine', frequency: makeParam(440), detune: makeParam(0), startedAt: null, stoppedAt: null, connect(d) { return d; }, disconnect() {}, start(t = 0) { this.startedAt = t; }, stop(t = 0) { this.stoppedAt = t; } };
      oscs.push(n);
      return n;
    },
    createBufferSource() {
      return { kind: 'bufferSource', buffer: null, loop: false, playbackRate: makeParam(1), connect(d) { return d; }, disconnect() {}, start() {}, stop() {} };
    },
    createStereoPanner() { return { kind: 'panner', pan: makeParam(0), connect(d) { return d; }, disconnect() {} }; },
    createConvolver() { return { kind: 'convolver', buffer: null, connect(d) { return d; }, disconnect() {} }; },
    createWaveShaper() { return { kind: 'shaper', curve: null, oversample: 'none', connect(d) { return d; }, disconnect() {} }; },
    createDynamicsCompressor() { return { kind: 'compressor', threshold: makeParam(-24), knee: makeParam(30), ratio: makeParam(12), attack: makeParam(0.003), release: makeParam(0.25), connect(d) { return d; }, disconnect() {} }; },
  };
}

function makeDom(clock, { withHost = true } = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    hidden: false,
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t ?? '') }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, new Set()); docListeners.get(t).add(fn); },
    removeEventListener(t, fn) { docListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev); return true; },
  };
  function createEl(tag, id = null, initAttrs = {}) {
    const attrs = new Map(Object.entries(initAttrs));
    const classes = new Set();
    const listeners = new Map();
    const children = [];
    let textVal = '';
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      style: { setProperty() {}, removeProperty() {} },
      children,
      parentNode: null,
      disabled: false,
      value: '',
      scrollTop: 0,
      scrollIntoView() {},
      classList: {
        add(...cs) { cs.forEach((c) => c && classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        toggle(c, on) { const next = on === undefined ? !classes.has(c) : Boolean(on); if (next) classes.add(c); else classes.delete(c); return next; },
        contains(c) { return classes.has(c); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { const old = attrs.get('id'); if (old && byId.get(old) === el) byId.delete(old); attrs.set('id', String(v)); if (v) byId.set(String(v), el); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get isConnected() { let p = el; while (p) { if (p === doc.body || p === doc.documentElement) return true; p = p.parentNode; } return false; },
      get firstChild() { return children[0] || null; },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
      get textContent() { return textVal; },
      set textContent(v) { textVal = String(v ?? ''); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') byId.set(String(v), el); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode?.removeChild) c.parentNode.removeChild(c); c.parentNode = el; children.push(c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i >= 0) { children.splice(i, 1); c.parentNode = null; } return c; },
      replaceChildren(...ns) { while (children.length) el.removeChild(children[0]); ns.forEach((n) => el.appendChild(n)); },
      contains(target) { if (target === el) return true; return children.some((c) => c.contains?.(target)); },
      closest() { return null; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const res = [];
        const match = (n) => {
          if (!n || n.nodeType !== 1) return false;
          if (sel.startsWith('[') && sel.endsWith(']')) {
            const inner = sel.slice(1, -1);
            if (inner.includes('=')) {
              const [k, v] = inner.split('=');
              return n.getAttribute(k) === v.replace(/^"|"$/g, '');
            }
            return n.hasAttribute(inner);
          }
          if (sel.startsWith('.')) return n.classList.contains(sel.slice(1));
          return false;
        };
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (match(ch)) res.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return res;
      },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
      removeEventListener(t, fn) { listeners.get(t)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      focus() { doc.activeElement = el; },
      click() { el.focus(); el.dispatchEvent({ type: 'click', target: el, bubbles: true, detail: 1, preventDefault() {} }); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 64, height: 64, right: 64, bottom: 64 }; },
    };
    if (id) el.id = id;
    return el;
  }
  doc.documentElement = createEl('html');
  doc.body = createEl('body');
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  for (const id of [
    'app', 'screen-boot', 'screen-title', 'screen-workbench', 'tray-wrap', 'aria-grid-mount',
    'sr-live-polite', 'sr-live-assertive', 'back-note', 'practice-mark',
    'btn-continue-game', 'continue-cta-meta', 'btn-quick-dig', 'btn-quick-dig-5',
    'btn-daily-dig', 'daily-cta-main', 'daily-cta-cue', 'title-modes', 'btn-more-modes', 'btn-high-scores', 'link-high-scores',
    'btn-drawer-scores', 'btn-share-score', 'share-score-value', 'btn-s06-latch', 'btn-s06-back',
    'btn-nav-specimens', 'title-specimen-peek', 'btn-nav-wordcheck', 'btn-nav-settings', 'btn-nav-about', 'btn-nav-howto',
    'btn-s03-close', 'btn-s04-back', 'btn-s04-back-label', 'btn-s05-close', 'btn-s05-wordcheck', 'btn-s12-close', 'btn-s13-close',
    'btn-nk07-seal', 'nk07-seal-status', 'about-art-credit', 'rtab-howto', 'rtab-settings', 'rpanel-howto', 'rpanel-settings',
    'btn-field-record-toggle', 'field-record-panel', 'specimen-case-body', 's04-telemetry', 's04-tray-tabs',
    'wc-form', 'wc-input', 'btn-wc-submit', 'wc-result-word', 'wc-result-badge', 'wc-result-spec', 'wc-result-detail', 'wc-result-inflect', 'wc-result-senses',
    'hud-top', 'hud-timer-box', 'hud-timer-val', 'hud-lastlight-ico', 'btn-finish-assay', 'btn-finish-assay-label',
    'hud-score-val', 'hud-words-badge', 'hud-specimen-pip', 'hud-specimen-count', 'hud-rank-fill', 'hud-rank-delta',
    'desktop-ledger', 'desktop-ledger-list', 'desktop-ledger-count',
    'hud-trace-row', 'btn-trace-preview', 'trace-pill', 'trace-text', 'trace-vein-badge', 'trace-tab-badge', 'trace-result-badge',
    'veil-prestart', 'veil-paused', 'pause-rail', 'ppanel-controls', 'pause-save-status', 'pause-save-status-text',
    'btn-pause', 'btn-mute', 'btn-rotate-ccw', 'btn-rotate-cw', 'btn-glint', 'glint-count', 'nk06-classic-plate',
    'btn-rival-pip', 'rival-pip-count', 'rival-pip-monogram', 'rival-pip-img',
    'btn-pause-resume-rail', 'btn-pause-daily-save', 'btn-pause-daily-finish', 'btn-pause-save-exit',
    'btn-pause-wordcheck', 'btn-pause-restart', 'btn-pause-quit', 'pause-inline-confirm', 'pause-confirm-text',
    'expiry-banner', 'expiry-autobank', 'assay-summary', 'assay-heading', 'assay-mode-badge',
    'assay-total-score', 'assay-rank-crest', 'assay-rank-fill', 'assay-rank-meta', 'assay-autobank-note', 'assay-best-note',
    'btn-assay-nearmiss', 'assay-nearmiss-text', 'assay-rival-box', 'rival-showdown-name', 'rival-showdown-monogram',
    'rival-showdown-img', 'rival-outcome-seal', 'btn-beat1-skip', 'tally-player-gross', 'tally-player-net',
    'tally-contested-count', 'tally-rival-gross', 'tally-rival-net', 'beat1b-list', 'btn-heartbreaker', 'heartbreaker-text',
    'assay-specimen-box', 'btn-s10-inspect', 'btn-s10-inspect-label', 'btn-copy-daily', 'btn-copy-daily-label',
    'btn-assay-open-case', 'btn-assay-replay', 'btn-assay-replay-label', 'btn-assay-title', 'assay-replay-bar',
    'assay-forensics', 'assay-s11-bar', 'assay-s11-label', 'btn-assay-toggle', 'btn-nk08-clear', 'nk08-filter-text',
    'assay-od1-pill', 'assay-od1-footer', 'assay-word-list', 'assay-tabs', 'assay-next-dig', 'next-dig-text', 'btn-next-dig',
    'btn-assay-wordcheck', 'btn-assay-wordcheck-mini', 'assay-def-card', 'assay-hint-line', 'assay-def-word', 'assay-def-badge', 'assay-def-body',
    'sheet-backdrop', 'sheet-modes', 'sheet-specimens', 'sheet-settings', 'sheet-about', 'sheet-wordcheck',
    'set-quality-status', 'pause-quality-status', 's05-od1-badge', 'btn-reset-save', 'workbench-rail', 'confirm-relaxed',
    'set-sfx-range', 'set-music-range', 'set-ambience-range', 'set-sfx-val', 'set-music-val', 'set-ambience-val',
    'set-motion-group', 'set-scale-group', 'set-hand-group', 'set-orient-group',
  ]) {
    doc.body.appendChild(createEl(id.endsWith('-range') ? 'input' : id.startsWith('btn-') ? 'button' : 'div', id));
  }
  // Attach Specimen tray tabs & Assay tabs & Settings radio buttons inside their parent containers
  const s04Tabs = doc.getElementById('s04-tray-tabs');
  for (const tid of ['geology', 'springs', 'forest', 'history']) {
    s04Tabs.appendChild(createEl('button', `stab-${tid}`, { role: 'tab', 'data-tray': tid }));
  }
  const assayTabs = doc.getElementById('assay-tabs');
  for (const tab of ['finds', 'near', 'veins', 'all']) {
    assayTabs.appendChild(createEl('button', `ftab-${tab}`, { role: 'tab', 'data-tab': tab }));
  }
  const motGrp = doc.getElementById('set-motion-group');
  for (const v of ['auto', 'reduced', 'full']) {
    motGrp.appendChild(createEl('button', `set-motion-${v}`, { role: 'radio', 'data-motion-val': v }));
  }

  const posted = [];
  const mockParent = { postMessage(data, origin) { posted.push({ data, origin }); } };
  let uuidSeq = 1;
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    __TEST__: true,
    location: withHost
      ? { protocol: 'https:', origin: 'https://www.hsargames.com', host: 'www.hsargames.com', pathname: '/play/word-grid/', search: '' }
      : { protocol: 'file:', origin: 'null', host: '', pathname: '/index.html', search: '' },
    parent: withHost ? mockParent : null,
    crypto: { randomUUID: () => `22222222-3333-4444-8555-${String(uuidSeq++).padStart(12, '0')}` },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, new Set()); winListeners.get(t).add(fn); },
    removeEventListener(t, fn) { winListeners.get(t)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); },
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    clearTimeout: (id) => clock.clearTimeout(id),
    navigator: { userAgent: 'Mozilla/5.0' },
  };
  if (!withHost) win.parent = win;
  return { doc, win, posted, mockParent };
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function playedCues(ctrl) {
  return ctrl.hooks.getAudioLog().filter((e) => !e.meta?.skipped && e.gain > 0).map((e) => e.cue);
}

function makeStubCanvas(w = 640, h = 640) {
  const ctx2d = {
    canvas: null,
    save() {}, restore() {}, scale() {}, translate() {}, rotate() {}, transform() {}, setTransform() {}, resetTransform() {},
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, bezierCurveTo() {}, arc() {}, ellipse() {}, rect() {}, roundRect() {}, clip() {},
    fill() {}, stroke() {}, fillText() {}, strokeText() {}, drawImage() {},
    measureText: (s) => ({ width: String(s || '').length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: (_x, _y, iw, ih) => ({ width: iw || 1, height: ih || 1, data: new Uint8ClampedArray((iw || 1) * (ih || 1) * 4) }),
    putImageData() {},
    setLineDash() {},
  };
  const c = { width: w, height: h, style: {}, getContext: () => ctx2d, getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h }) };
  ctx2d.canvas = c;
  return c;
}

test('W4-S5-04 (porch-sheet-contact): deliberate menu open/close/Escape/tabs/hosted actions emit one cedar-peg ui_click while special cues stay distinct and programmatic/focus/mute stay silent', async () => {
  const dict = await getDict();
  const clk = createVirtualClock({ mode: CLOCK_MODES.MANUAL, now: 1000, epochMs: Date.UTC(2026, 11, 12, 18, 0, 0) });
  const env = makeDom(clk, { withHost: true });
  const ctx = makeAudioContext();
  const ctrl = createGameController({
    document: env.doc,
    window: env.win,
    clock: clk,
    storageBackend: makeMemoryStorage(),
    dict,
    cubesData,
    specimensData,
    createCanvas: makeStubCanvas,
    createAudioContext: () => ctx,
  });

  try {
    // Before first gesture, audio remains locked
    assert.equal(ctrl.audio.getDebugState().unlocked, false, 'audio stays locked prior to first gesture');

    // Unlock audio (with music & ambience turned off so only real UI contacts fire)
    ctrl.audio.setVolumes({ musicVolume: 0, ambienceVolume: 0, sfxVolume: 0.8, immediate: true });
    ctrl.audio.unlock();
    assert.equal(ctrl.audio.getDebugState().unlocked, true, 'audio unlocks cleanly');

    // 1. Open and dismiss About, Settings, How-to, Specimens, Words, Modes -> 1 ui_click on open AND 1 on close
    const sheetPairs = [
      ['btn-nav-about', 'S12_ABOUT_PROVENANCE', 'btn-s12-close'],
      ['btn-nav-settings', 'S05_RULES_AND_SETTINGS', 'btn-s05-close'],
      ['btn-nav-howto', 'S05_RULES_AND_SETTINGS', 'btn-s05-close'],
      ['btn-nav-specimens', 'S04_SPECIMEN_CASE', 'btn-s04-back'],
      ['btn-nav-wordcheck', 'S13_WORD_CHECK', 'btn-s13-close'],
      ['btn-more-modes', 'S03_MODE_RIVAL_DRAWER', 'btn-s03-close'],
    ];

    for (const [openId, expectedScreen, closeId] of sheetPairs) {
      ctrl.hooks.clearAudioLog();
      const oscBefore = ctx.oscs.length;
      env.doc.getElementById(openId).click();
      assert.equal(ctrl.hooks.getState().screen, expectedScreen, `${openId} opens ${expectedScreen}`);
      assert.deepEqual(playedCues(ctrl), ['ui_click'], `${openId} emits exactly one ui_click`);
      // Verify the cedar peg 480->340 Hz triangle + 1.6 kHz sine brass partial
      const newOscs = ctx.oscs.slice(oscBefore);
      assert.equal(newOscs.length, 2, `${openId} synthesizes 2 cedar-peg/brass oscillators`);
      assert.ok(newOscs.some((o) => o.type === 'triangle'), `${openId} includes cedar triangle peg`);
      assert.ok(newOscs.some((o) => o.type === 'sine'), `${openId} includes brass sine partial`);

      ctrl.hooks.clearAudioLog();
      env.doc.getElementById(closeId).click();
      assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH', `${closeId} returns to Title`);
      assert.deepEqual(playedCues(ctrl), ['ui_click'], `${closeId} emits exactly one ui_click (focus return adds none)`);
    }

    // 2. Escape dismissal of a sheet produces exactly one ui_click (never silent, never doubled)
    env.doc.getElementById('btn-nav-about').click();
    assert.equal(ctrl.hooks.getState().screen, 'S12_ABOUT_PROVENANCE');
    ctrl.hooks.clearAudioLog();
    env.doc.dispatchEvent({ type: 'keydown', key: 'Escape', repeat: false, preventDefault() {}, stopImmediatePropagation() {} });
    assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH');
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'Escape closing a sheet emits exactly one ui_click');

    // 3. Special crystal seal in About stays distinct (nk07_crystal_chime ONLY, no ui_click)
    env.doc.getElementById('btn-nav-about').click();
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-nk07-seal').click();
    assert.deepEqual(playedCues(ctrl), ['nk07_crystal_chime'], 'NK-07 crystal seal plays only nk07_crystal_chime');
    env.doc.getElementById('btn-s12-close').click();

    // 4. Specimen Case internal navigation (Field Record accordion + tray tabs) + Settings motion radio
    env.doc.getElementById('btn-nav-specimens').click();
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-field-record-toggle').click();
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'Field Record accordion emits one ui_click');
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('stab-springs').click();
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'Specimen tray tab emits one ui_click');
    env.doc.getElementById('btn-s04-back').click();

    env.doc.getElementById('btn-nav-settings').click();
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('set-motion-reduced').click();
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'Settings motion radio emits one ui_click');
    env.doc.getElementById('btn-s05-close').click();

    // 5. Programmatic opens / closes add ZERO sound (no ui_click on hooks.act)
    for (const verb of ['openAbout', 'openSettings', 'openSpecimenCase', 'openModeDrawer', 'openWordCheck']) {
      ctrl.hooks.clearAudioLog();
      ctrl.hooks.act(verb, {});
      assert.deepEqual(playedCues(ctrl), [], `programmatic ${verb} adds zero sound`);
      ctrl.hooks.clearAudioLog();
      ctrl.hooks.act('closeSheet');
      assert.deepEqual(playedCues(ctrl), [], `programmatic closeSheet after ${verb} adds zero sound`);
    }

    // 6. Mute adds ZERO sound on mute toggle AND on every sheet open/close
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-mute').click();
    assert.equal(ctrl.audio.getDebugState().muted, true);
    assert.deepEqual(playedCues(ctrl), [], 'muting emits zero ui_click');
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-nav-about').click();
    env.doc.getElementById('btn-s12-close').click();
    assert.deepEqual(playedCues(ctrl), [], 'muted open/close emits zero sound');
    env.doc.getElementById('btn-mute').click();
    assert.equal(ctrl.audio.getDebugState().muted, false);

    // 7. Deliberate hosted menu actions (High Scores on Title & Modes, Share Score on Assay)
    env.win.dispatchEvent({
      type: 'message',
      source: env.mockParent,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'ready' },
    });
    assert.equal(env.doc.getElementById('btn-high-scores').hidden, false);

    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-high-scores').click();
    assert.equal(ctrl.audio.getDebugState().hostQuiet, true, 'hosted High Scores enters hostQuiet');
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'deliberate High Scores click emits one dry ui_click before silence');
    // Duplicate click while open adds zero sound
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-high-scores').click();
    assert.deepEqual(playedCues(ctrl), [], 'duplicate click while host dialog open emits zero sound');
    // Valid closed restores focus with ZERO ui_click
    ctrl.hooks.clearAudioLog();
    env.win.dispatchEvent({
      type: 'message',
      source: env.mockParent,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
    });
    assert.equal(env.doc.activeElement, env.doc.getElementById('btn-high-scores'));
    assert.deepEqual(playedCues(ctrl), [], 'host closed focus restoration emits zero sound');

    // Hosted High Scores from More Modes drawer
    env.doc.getElementById('btn-more-modes').click();
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-drawer-scores').click();
    assert.equal(ctrl.audio.getDebugState().hostQuiet, true);
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'deliberate drawer High Scores click emits one ui_click');
    env.win.dispatchEvent({
      type: 'message',
      source: env.mockParent,
      origin: 'https://www.hsargames.com',
      data: { channel: 'hsg-scores-v1', game: 'word-grid', type: 'closed' },
    });
    env.doc.getElementById('btn-s03-close').click();

    // 8. Assay row selection stays distinct (assay_path_ripple ONLY) while Assay tabs & Title emit ui_click
    ctrl.hooks.act('startSolo', { gridSize: 4, durationSec: 180, ruleset: 'quartz', seed: 42, skipVeil: true });
    ctrl.hooks.act('finishRound', { immediateAssay: true });
    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('ftab-all').click();
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'Assay tab switch emits one ui_click');
    const firstRow = env.doc.getElementById('assay-word-list').querySelector('[data-word]');
    assert.ok(firstRow, 'Assay word list has at least one row');
    ctrl.hooks.clearAudioLog();
    firstRow.click();
    assert.deepEqual(playedCues(ctrl), ['assay_path_ripple'], 'selecting an Assay row plays only assay_path_ripple');

    ctrl.hooks.clearAudioLog();
    env.doc.getElementById('btn-assay-title').click();
    assert.equal(ctrl.hooks.getState().screen, 'S02_TITLE_BENCH');
    assert.deepEqual(playedCues(ctrl), ['ui_click'], 'Assay Title button emits one ui_click');
  } finally {
    ctrl.destroy();
  }
});

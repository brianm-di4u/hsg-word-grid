# Quartz Scramble: Development & Verification Plan

Execution follows the 4 phased WF-7 waves locked in `_game_pipeline/runs/hsg-word-grid/wf-6/CONTRACT.md` §5:

- **Wave 1 — Phase-A Core Engine, `3..25L` DAWG & M4 Calibration** (`pipeline/wave-1`)
  - Single-source `src/js/config.js`, `src/js/materials.js`, `src/js/clock.js`, `src/js/storage.js`
  - `3..25L` 3-bit SCOWL DAWG (`tools/build-dict.mjs`, `src/js/dict.js`)
  - Original cube derivation (`tools/derive-cubes.mjs`), deterministic tray solver & Vein-Bridge generator (`src/js/board.js`), scoring/ranks (`src/js/scoring.js`), 4 pre-committed AI Rivals (`src/js/rivals.js`)
  - 140–180 ENABLE Hot Springs Lexicon mapped to 28 sourced Specimen Cards (`data/specimens.json`, `research/town-content.md`, `tools/check-facts.mjs`)
  - M4 Monte Carlo calibration (`tools/calibrate-cubes.mjs` 10,000 seeds/grid + 500-match Rival sweep + 30-day Daily Dig) and independent solver parity (`tools/ref-solver.mjs`), Node rule & save suites (`tests-node/`)

- **Wave 2 — Phase-A Stage-2 `?art=0` Graybox Renderer, 12-Screen UI & ARIA Accessibility** (`pipeline/wave-2`)
  - Plan-Orthographic 2.5D Canvas renderer (`src/js/render.js`, `src/js/rig.js`, `src/js/particles.js`): `drawOctagonBevel()`, `DPR <= 2`, `0px` cube inset, `7`-signal dark on-quartz polarity (`ERR-02`), `160ms` scale-compensated `90°` rotation, `Z-Layer 2.5` zero-occlusion 32-mote ring pool, `0 Hz` sleeping rAF
  - Complete 12-screen dark-folio Ouachita Field-Assay Ledger UI (`S01..S12`), Non-Oracle Trace Preview, `360px` Slot 4 / `S11` fit (`ERR-03`), reversible `S10<->S11`, direct `S03` Rivals, stateless-safe `S06` Pure Classic, `S04` Specimen Case + collapsible Field Record, offline Copy Daily Result, `NK-01..NK-08`
  - Permanent `pointer-events: auto` `1:1` ARIA Grid Overlay (`ERR-04`), Dual-Phase coalesced drag + Tap-Only + keyboard `A–Z`/`Qu`/`Tab`/`[`/`]` input, `0ms` Veil, `300ms` `0:00.0` expiry guard, `FocusManager`, `<html data-motion>` 12-component reduced-motion equivalence
  - Stage-2 `?art=0` Playwright verification across `VP-01..VP-07 × S01..S12` (mandatory gate BEFORE AI art per `CD-WF2-12`)

- **Wave 3 — Phase-B `0 KB` WebAudio, Arvo Bold Font, AI-Painted WebP Art & Fact Sign-Off** (`pipeline/wave-3`)
  - `0 KB` procedural *Porch-and-Sluice Folk-Glass* WebAudio engine (`src/js/audio.js`): strict 2-sharp D-Major / B-Aeolian / A-Mixolydian, Act 3 Last-Light escapement exclusivity, `>= 48ms` Beat 1B audio throttle, `±0.86 2x` master WaveShaper, iOS `interrupted` recovery, `audioList`/`audioRender` probe schema + `runs/hsg-word-grid/probes/fullvol-settings.mjs`
  - Owner-approved Arvo Bold 700 (`OQ-WF6-01`) bundled as `vendor/font-heading.css` (raw WOFF2 kept in `art-src/fonts/`)
  - 1-pilot Nora Holloway portrait + remaining 3 Rival portraits + `bg-title-ouachita.webp` + `bg-table-cedar.webp` + 4 Specimen tray vignettes (`tools/build-art.mjs`, Chromium luminance/contrast/zero-amethyst audit, `<= 250 KB` boot / `<= 450 KB` total, `assets/manifest.json` inlined via `@inline`)
  - Owner pre-ship sign-off checkpoint: 28 Specimen cards (`ownerReviewed: true` -> `check-facts.mjs --release`), AI art visual check, and WAV ear-check

- **Wave 4 — Empirical QA, Performance Budget Audit & WF-6 Evaluation Re-Audit** (`pipeline/wave-4`)
  - Queued full Playwright suite (`--file-url`, `quiet-pass.sh`, `render-audio.mjs`, `full-volume.mjs`), `REPORT.md` & `VISUAL-REPORT.md`
  - Post-build **WF-6 Evaluation Re-Audit** (`>= 7.5`, `0` criticals) on wave worktree before final owner release approval to GitHub & `hot-springs-games`

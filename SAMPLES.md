# Quartz Scramble: Open-Source References & Attribution (`SAMPLES.md`)

All game code in this repository is original MIT-licensed work written for **Hot Springs Games**. No commercial game rules, trademarks, art, audio, or dice tables are copied or referenced.

## Word Lists, Dictionaries & Derived Cubes
- **ENABLE (`enable1.txt`)** — Public Domain (`github.com/dolph/dictionary @ 233d25a5`, SHA-256 verified in `tools/fetch-wordlists.mjs`). Compiled offline by `tools/build-dict.mjs` into `data/dict.b64.txt` (`356,416 B` / `348.06 KB` base64, `<= 385 KB` cap): `172,443` `3..25`-letter words (`281` curated `data/blocklist.txt` removals, `4,268` `16..25L` words preserved, `145,698` DAWG edges; list SHA-256 `37cfd5d5a7c45ab086a996106fc9ddcbfb55783f167c741a28821b59cc20cf37`).
- **SCOWL 2020.12.07** — Kevin Atkinson (MIT-like license, full notice in `data/LICENSES/SCOWL-Copyright.txt`). Used solely for 3-bit common-word tier flags (`10/20/35/40/50`; `38,862` cumulative `SCOWL-35`, `60,525` cumulative `SCOWL-50`; tiers SHA-256 `6587048da83a9972ec6b750c655d4c17c81a37af1a9739bb9881e8dbecddb554`) calibrating board-normalized Assay Ranks and AI Rival difficulty tiers.
- **Original Role-Stratified Cubes (`data/cubes.json`)** — Derived deterministically by `tools/derive-cubes.mjs` purely from `17,277` `4..7L` `SCOWL-35 ∩ ENABLE` words (`102,977` tokens, `85,700` bigrams, `192` `Qu` digraphs; corpus SHA-256 `cd1761ce75456c3da29268e20f94b6ce87346cb43bb80c8e305bc46fef048972`, sets SHA-256 `f1b254080fbee1973669fdf787f7b1bb5bf94595dfc1fe0bb2e7db751ff03791`). Zero commercial dice tables.

## Fonts (SIL OFL 1.1)
- **Arvo Bold 700** — Anton Koovit (`@fontsource/arvo` v5.3.0, Latin Bold 700 WOFF2, `17,348 B`, SHA-256 `3d908a2c04ec4c59d26d1454008b2d6744480654663a5f88e439f6483976bd37`; SIL Open Font License 1.1, approved under Owner Decision 3 / `OQ-WF6-01`). Raw source kept in `art-src/fonts/arvo-latin-700-normal.woff2` (license in `art-src/fonts/OFL.txt`, `data/LICENSES/Arvo-OFL.txt`, and `vendor/OFL.txt`); base64-inlined by `tools/build-fonts.mjs` into `vendor/font-heading.css` (`23,429 B` / `22.88 KB <= 38 KB`, zero raw `.woff2` files in `vendor/`) for display headings only.

## Painted Art & Audio
- **Ouachita Field-Assay Art Suite (`assets/*.webp`)** — Painted art generated for the Hot Springs Games collection with AI image tools (Google Gemini `gemini-3.1-flash-image`; 1-pilot Nora Holloway style anchor followed by the remaining 3 rival busts, 2 boot backdrops, and 4 Specimen tray header vignettes) from prompts kept in `art-src/PROMPTS.md` and pre-paint human-scale overlays in `art-src/blockouts/`. Packed and Chromium pixel-audited by `tools/build-art.mjs` into `assets/manifest.json` (`79,796 B` / `77.93 KB` boot `<= 250 KB`; `147,584 B` / `144.13 KB` total `<= 450 KB`; `0.00%` purple amethyst across all 10 assets).
- **Audio (`src/js/audio.js`)** — `0 B` external or bundled audio samples; 100% original procedural WebAudio synthesis (`Porch-and-Sluice Folk-Glass` in strict 2-sharp lockstep, `0.30 s` deterministic porch Convolver IR, `±0.86 2x` Master WaveShaper).

## Local History & Geological Sources
- **28 Specimen Case Cards (`data/specimens.json`, `research/town-content.md`)** — Sourced exclusively from the Hot Springs Games shared research corpus (`research/*.md`) and audited Trivia Trail fact bank (`repos/hsg-trivia/data/questions.json`), citing primary National Park Service, USGS Professional Paper 1044-C, Encyclopedia of Arkansas, Arkansas Archeological Survey, AGFC, HMdb, and Wikipedia records. Pending Owner Decision 52 sign-off (`ownerReviewed: false` -> `true`; full review table in `REPORT.md` §9).

## 3D Tabletop Renderer Library & Blender 5.2 LTS Sculpted Meshes (MIT)
- **Three.js r186 (`vendor/three/`)** — Copyright © 2010–2026 three.js authors (MIT License; full notice in `vendor/three/LICENSE` and `data/LICENSES/Three-MIT.txt`). Vendored locally from sibling `hsg-word-tiles/vendor/three` and tree-shaken at build time by `tools/build-three.mjs` (using build-time-only `esbuild` in `tools/dev/package.json`) into zero-import `src/js/three-lib.js` (`546,463 B` / `533.66 KB` raw, `137,362 B` / `134.14 KB` gzip, `40` exports, zero remote URLs, 100% `inline.mjs` & `file://` safe per `OD-W4-01` & `W6-BL-02`).
- **Original Blender 5.2.3 LTS Sculpted Tabletop Meshes (`art-src/blender/pieces.py` -> `src/js/pieces-mesh.js`)** — 100% original MIT-licensed procedural `bpy`/`bmesh` Python models sculpted for **Quartz Scramble** and compiled offline by `tools/build-meshes.mjs` into quantized pure-ESM `src/js/pieces-mesh.js` (`325,323 B` / `317.70 KB` raw, `111,199 B` / `108.59 KB` gzip; `10` pieces totaling `7,088` triangles with `Int16` pos / `Int8` norm / `Uint16` uv / `Uint8` RGB BVH crevice AO / `Uint16` idx; zero external URLs or `fetch()` calls, `OD-W5-01` & `OD-W5-03`).

## Internal Collection Patterns Reused (MIT, same author/collection)
- `shared/tools/inline.mjs` & `shared/test-harness/` — vendored from sibling `hsg-word-tiles` (MIT).
- `tools/raw-dir.mjs` & `tools/fetch-wordlists.mjs` — vendored from sibling `hsg-word-tiles` (MIT) to maintain strict repo-local isolation (`HSG_WORKSPACE` opt-in).
- `tools/build-three.mjs`, procedural brushed-brass PBR grain/patina pattern (`W3-S3-02`), and dual-renderer `board3d.js` architecture — adapted from sibling `hsg-word-tiles` & `hsg-property-game` (MIT).
- Front-coded raw-deflated DAWG packing pattern — adapted from sibling `hsg-word-tiles` (`src/js/dict.js`, MIT) and extended to `3..25L` words with 3-bit SCOWL tiers (`OQ-WF6-06`).

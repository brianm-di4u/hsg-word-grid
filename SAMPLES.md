# Quartz Scramble: Open-Source References & Attribution (`SAMPLES.md`)

All game code in this repository is original MIT-licensed work written for **Hot Springs Games**. No commercial game rules, trademarks, art, audio, or dice tables are copied or referenced.

## Word Lists & Dictionaries
- **ENABLE (`enable1.txt`)** — Public Domain (`github.com/dolph/dictionary @ 233d25a5`, SHA-256 verified in `tools/fetch-wordlists.mjs`). Used to derive original frequency-balanced letter cubes and compile the offline `3..25L` game dictionary.
- **SCOWL 2020.12.07** — Kevin Atkinson (MIT-like license, full notice in `data/LICENSES/SCOWL-Copyright.txt`). Used solely for common-word tier flags (`10/20/35/40/50`) calibrating board-normalized Assay Ranks and AI Rival difficulty tiers.

## Fonts (SIL OFL 1.1)
- **Arvo Bold 700** — Anton Koovit (`@fontsource/arvo` v5.3.0, Latin Bold 700 WOFF2, 17,348 B, SHA-256 `3d908a2c04ec4c59d26d1454008b2d6744480654663a5f88e439f6483976bd37`; SIL Open Font License 1.1, approved under Owner Decision 3 / `OQ-WF6-01`). Raw source kept in `art-src/fonts/arvo-latin-700-normal.woff2` (license in `art-src/fonts/OFL.txt`, `data/LICENSES/Arvo-OFL.txt`, and `vendor/OFL.txt`); base64-inlined into `vendor/font-heading.css` via `tools/build-fonts.mjs` for display headings only.

## Painted Art
- **Ouachita Field-Assay Art Suite (`assets/*.webp`)** — Painted art generated for the Hot Springs Games collection with AI image tools (Google Gemini `gemini-3.1-flash-image`; 1-pilot Nora Holloway style anchor followed by the remaining 3 rival busts, 2 boot backdrops, and 4 Specimen tray header vignettes) from prompts kept in `art-src/PROMPTS.md` and pre-paint human-scale overlays in `art-src/blockouts/`. Packed and Chromium pixel-audited by `tools/build-art.mjs` into `assets/manifest.json` (`<= 250 KB` boot / `<= 450 KB` total).

## Internal Collection Patterns Reused (MIT, same author/collection)
- `shared/tools/inline.mjs` & `shared/test-harness/` — vendored from sibling `hsg-word-tiles` (MIT).
- `tools/raw-dir.mjs` & `tools/fetch-wordlists.mjs` — vendored from sibling `hsg-word-tiles` (MIT) to maintain strict repo-local isolation (`HSG_WORKSPACE` opt-in).
- Front-coded raw-deflated DAWG packing pattern — adapted from sibling `hsg-word-tiles` (`src/js/dict.js`, MIT) and extended to `3..25L` words with 3-bit SCOWL tiers (`OQ-WF6-06`).

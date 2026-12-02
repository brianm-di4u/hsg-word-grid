# Quartz Scramble: Open-Source References & Attribution (`SAMPLES.md`)

All game code in this repository is original MIT-licensed work written for **Hot Springs Games**. No commercial game rules, trademarks, art, audio, or dice tables are copied or referenced.

## Word Lists & Dictionaries
- **ENABLE (`enable1.txt`)** — Public Domain (`github.com/dolph/dictionary @ 233d25a5`, SHA-256 verified in `tools/fetch-wordlists.mjs`). Used to derive original frequency-balanced letter cubes and compile the offline `3..25L` game dictionary.
- **SCOWL 2020.12.07** — Kevin Atkinson (MIT-like license, full notice in `data/LICENSES/SCOWL-Copyright.txt`). Used solely for common-word tier flags (`10/20/35/40/50`) calibrating board-normalized Assay Ranks and AI Rival difficulty tiers.

## Fonts (SIL OFL 1.1)
- **Arvo Bold 700** — Anton Koovit (SIL Open Font License 1.1, approved under Owner Decision 3 / `OQ-WF6-01`). Subsetted and bundled offline in `vendor/font-heading.css` for display headings only.

## Internal Collection Patterns Reused (MIT, same author/collection)
- `shared/tools/inline.mjs` & `shared/test-harness/` — vendored from sibling `hsg-word-tiles` (MIT).
- `tools/raw-dir.mjs` & `tools/fetch-wordlists.mjs` — vendored from sibling `hsg-word-tiles` (MIT) to maintain strict repo-local isolation (`HSG_WORKSPACE` opt-in).
- Front-coded raw-deflated DAWG packing pattern — adapted from sibling `hsg-word-tiles` (`src/js/dict.js`, MIT) and extended to `3..25L` words with 3-bit SCOWL tiers (`OQ-WF6-06`).

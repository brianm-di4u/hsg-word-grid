# Quartz Scramble

An original timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of browser games set in the town. The game ships as a self-contained `index.html` (`2,280.5 KB` raw / `839.9 KB` gzip, bundling vendored MIT Three.js r186 and `10` smooth Blender 5.2.3 LTS sculpted 3D tabletop meshes [`13,440` tris]), `28` local WebP assets (`10` painted backdrops/portraits/vignettes in `assets/` [`144.13 KB` total, `77.93 KB` boot] plus `18` Cycles-baked seamless PBR material maps in `assets/pbr/` [`232.41 KB`] = `376.53 KB` total, mirrored in classic-script `assets/art-data.js` and `assets/meshes-data.js` for `1:1` `file://` parity), a lazy-loaded offline definitions pack in `assets/defs-data.js` (`53,673` lemmas + curated Specimen glosses, `0 B` at boot), and one open-license heading font stylesheet in `vendor/font-heading.css` (`22.88 KB`): sound is synthesized in-browser with WebAudio (`0 B` binary audio), nothing loads from the network at runtime, and it plays directly from `file://` across Ultra/High real-GPU WebGL 3D and automatic angled 2.5D fallback (`?gl=0` / `?quality=25d`).

Shake 6-sided Blender-sculpted clear Mount Ida quartz letter cubes inside an angled 3D mitered weathered cedar prospector's sluice tray (`780 ms` deterministic physical tumble with synthesized wooden-tray shaking and clattering), choose Visual Quality (`Auto / Ultra / High / 2.5D`), independent Porch Music & Ambience volumes, and toggleable Low-Time countdown audio live in Settings or Pause Options, launch directly into `4×4` Standard (`3+` letters) or `5×5` Big Vein (`4+` letters) grids in one click from the Title Bench (or resume an interrupted round across page refreshes via **Continue Game**), watch time drain visually on the animated hourglass, choose Auto / Aligned / Random cube orientations (with engraved base-lines on ambiguous letters in Random mode), trace 8-way words across `169,905` ENABLE words (`3..25` letters, proper names excluded, 3-bit SCOWL tiers), bridge non-adjacent glowing quartz mineral veins (`Chebyshev >= 2`) for up to `3×` bonuses (or switch to Pure Classic), race today's Daily Dig or four fictional Ouachita prospectors with duplicate-word cancellation, unlock `28` sourced Hot Springs & Ouachita Specimen Case cards (`172` authentic ENABLE trigger words) on the post-round Assay Workbench, and study offline word meanings inline or via **Check a Word**.

All games in the collection are original designs. Real places appear as setting and history only; no logos are reproduced and nothing implies endorsement. The AI rivals are fictional adult characters.

## Play

Open `index.html` directly in a browser (`file://`), or serve the folder (`python -m http.server 8765`) and open `http://127.0.0.1:8765/`.
- Add `?quality=ultra`, `?quality=high`, or `?quality=25d` to override the active Visual Quality tier without changing your saved preference (or switch live in Settings / Pause → Options).
- Add `?gl=0` to force the angled Canvas 2.5D fallback (also engages automatically when hardware WebGL is unavailable).
- Add `?art=0` for the pure procedural cedar/quartz graybox view without WebP backdrops (`0` image requests).

## Develop

```bash
npm run setup            # Playwright and Chromium for the test harness
npm run data             # word lists -> proper-name filter, 3..25L SCOWL DAWG, derived cubes, fact checks, M4 calibration
npm run build:defs       # Open English WordNet 2025 (CC BY 4.0) -> lazy offline assets/defs-data.js + data/defs-meta.json
npm run build:three      # tools/vendor/three (MIT r186) -> tree-shaken src/js/three-lib.js (44 exports)
npm run build:meshes     # Blender 5.2 LTS art-src/blender/pieces.py -> quantized src/js/pieces-mesh.js + assets/meshes-data.js (10 pieces)
npm run render:meshes    # headless Cycles studio previews + 2x5 contact sheet (gitignored)
npm run build:fonts      # art-src/fonts/ Arvo Bold 700 WOFF2 -> base64 vendor/font-heading.css
npm run art              # pack & Chromium-audit 28 WebP assets (10 painted + 18 PBR) into assets/manifest.json & assets/art-data.js
npm run build            # pure-Node src/ -> index.html + static pipeline check (edit src/, never index.html)
npm run test:node        # 196 Node unit tests across 13 tests-node/*.test.mjs suites
npm run check:facts      # 28-card / 172-word ENABLE & authenticity check (--release requires ownerReviewed)
npm run check:pipeline   # WF-6 static parameter, CSS/URL, bundle budget & manifest parity check
npm run check:calibrate  # 10,000-seed/grid + 24-cell rival calibration + 30-day Daily Dig M4 calibration
npm test                 # pretest (196 Node + facts + pipeline) + 94 Playwright runs across 12 suites (--gpu for real WebGL 3D)
```

Measured Wave 7 baseline (`pipeline/wave-7`, `OD-W6-01`, `OQ-WF6-08..09`): `191/191` Node (`12` files), `91` total Playwright runs across `11` suites (`0` WebGL/D3D11/HLSL warnings), `index.html` `2,229.70 KB` raw / `830.06 KB` gzip (`<= 2,400 / 950 KB` `OD-W6-01`), deployable `vendor/` `28.34 KB` (`3` files, `0` unreferenced `.js > 10 KB`), `src/js/pieces-mesh.js` `453.87 KB` raw / `183.79 KB` gzip (`10` smooth Blender 5.2 meshes, `13,440` tris, mirrored in `assets/meshes-data.js` `453.86 KB`), `src/js/three-lib.js` `535.11 KB` (`44` exports), `data/dict.b64.txt` `348.06 KB` (`<= 385 KB`), `28` WebPs `77.93 KB` boot / `376.53 KB` total (`10` painted `144.13 KB` + `18` Cycles PBR `232.41 KB`, `<= 250 / 2,500 KB`, mirrored in `assets/art-data.js` `503.45 KB`), cold desktop `DOMContentLoaded` `35–107 ms` (`<= 300 ms`), `4×`-CPU DAWG unpack `136.3–179.8 ms` (`<= 450 ms`), `5×5` WebGL draw calls `70` Desktop Ultra / `41–45` Mobile High (`<= 90`), GPU VRAM `44.90 MiB` Desktop Ultra (`<= 48 MiB`) / `25.54 MiB` Mobile High (`<= 32 MiB`) with 2D glyph atlases `1.985 MiB` (`<= 2.0 MiB`), real-GPU Ultra 3D steady `taskMs` `0.19–0.39 ms` (D) / `0.22–0.28 ms` (M) (`<= 4.0 ms`), peak `5×5` `taskMs` `1.12–2.28 ms` (D) / `0.99–2.07 ms` (M) (`<= 8.0 ms`), full-volume audio peak `0.7117` (`< 0.92` target / `< 0.95` gate).

Design & verification docs: `PRD.md`, `MECHANICS.md`, `DEV-PLAN.md`, `SAMPLES.md`, `VISUAL-PLAN.md`, `REPORT.md`, `VISUAL-REPORT.md`, `TEST-CAMPAIGN.md`, `art-src/PROMPTS.md`, and `research/town-content.md`.

## Paths outside this repo

The game, its build, and `npm test` run strictly repo-locally with zero external network calls. Optional word-list generation (`npm run data`) can also use shared material from the Hot Springs Games workspace (`reference/word-lists/`) only when the `HSG_WORKSPACE` environment variable is explicitly set; when it is unset, tools stay strictly repo-local (falling back to `data/raw/` or skipping cleanly with a message).

- `tools/raw-dir.mjs`: defaults to repo-local `data/raw/` and reads `$HSG_WORKSPACE/reference/word-lists/` only when `HSG_WORKSPACE` is explicitly set.

## Credits and licences

- Code & 3D Meshes: MIT (see `LICENSE`). All `10` 3D tabletop models (`art-src/blender/pieces.py` -> `src/js/pieces-mesh.js`, `assets/meshes-data.js`) and `18` Cycles-baked PBR maps (`art-src/blender/bake_pbr.py` -> `assets/pbr/*.webp`) are original MIT-licensed procedural Blender 5.2 LTS scripts. Vendored Three.js r186 (`tools/vendor/three/`, `src/js/three-lib.js`): MIT (`vendor/three/LICENSE`).
- Dictionary: the ENABLE word list (public domain; `169,905` `3..25`-letter words after profanity and `2,548` proper-name exclusions). Common-word tier flags from SCOWL 2020.12.07 by Kevin Atkinson (`data/LICENSES/SCOWL-Copyright.txt`).
- Word definitions: Open English WordNet 2025 (CC BY 4.0, `data/LICENSES/OEWN-CC-BY-4.0.txt`), adapted and compiled offline into `assets/defs-data.js` (`53,673` lemmas + curated Specimen glosses).
- Heading display font: Arvo Bold 700 by Anton Koovit (SIL Open Font License 1.1, bundled in `vendor/font-heading.css`, license in `vendor/OFL.txt` and `data/LICENSES/Arvo-OFL.txt`).
- Painted art: painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository (`art-src/PROMPTS.md`).
- Audio: `0 B` binary assets — 100% synthesized in-browser via WebAudio (`src/js/audio.js`).
- Facts: `28` Specimen Case cards sourced from the collection's Hot Springs research corpus and audited trivia bank (`data/specimens.json`, `REPORT.md` §9; `ownerReviewed: true` for `v1.0.0`).

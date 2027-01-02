# Quartz Scramble

An original timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of browser games set in the town. The game ships as a self-contained `index.html` (`2,317.2 KB` raw / `788.3 KB` gzip, bundling vendored MIT Three.js r186, the `3..25`-letter SCOWL DAWG dictionary, and `384×384` Cycles 2.5D desk prop sprites), a demand-loaded classic-script 3D mesh pack in `assets/meshes-data.js` (`453.86 KB` raw / `183.78 KB` gzip; `10` smooth Blender 5.2.3 LTS sculpted 3D tabletop meshes [`13,440` tris], loaded only when WebGL 3D is active — `0 B` on Canvas 2.5D over both `http://` and `file://`), `28` local WebP assets (`10` painted backdrops/portraits/vignettes in `assets/` [`144.13 KB` total, `77.93 KB` boot] plus `18` Cycles-baked seamless PBR material maps in `assets/pbr/` [`228.88 KB`] = `373.01 KB` total, mirrored in classic-script `assets/art-data.js` [`498.76 KB`] for `1:1` `file://` parity), a lazy-loaded offline definitions pack in `assets/defs-data.js` (`1,815.9 KB` raw / `1,367.6 KB` gzip; `53,673` lemmas + curated Specimen glosses, `0 B` at boot), and one open-license heading font stylesheet in `vendor/font-heading.css` (`22.88 KB`): sound is synthesized in-browser with WebAudio (`0 B` binary audio), nothing loads from the network at runtime, and it plays directly from `file://` across Ultra/High real-GPU WebGL 3D and automatic angled 2.5D fallback (`?gl=0` / `?quality=25d`).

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
npm run build:three      # tools/vendor/three (MIT r186) -> tree-shaken src/js/three-lib.js (50 exports)
npm run build:meshes     # Blender 5.2 LTS art-src/blender/pieces.py -> quantized src/js/pieces-mesh.js + demand-loaded assets/meshes-data.js (10 pieces)
npm run render:meshes    # headless Cycles studio previews + 2x5 contact sheet (gitignored)
npm run build:fonts      # art-src/fonts/ Arvo Bold 700 WOFF2 -> base64 vendor/font-heading.css
npm run art              # pack & Chromium-audit 28 WebP assets (10 painted + 18 PBR) into assets/manifest.json & assets/art-data.js
npm run build            # pure-Node src/ -> index.html + static pipeline check (edit src/, never index.html)
npm run test:node        # 492 Node unit tests across 103 tests-node/*.test.mjs suites
npm run check:facts      # 28-card / 172-word ENABLE & authenticity check (--release requires ownerReviewed; 28/28 reviewed)
npm run check:pipeline   # WF-6 static parameter, CSS/URL, bundle budget & manifest parity check
npm run check:calibrate  # 10,000-seed/grid + 24-cell rival calibration + 30-day Daily Dig M4 calibration
npm test                 # pretest (492 Node + facts + pipeline) + 415 Playwright runs across 116 suites (--gpu for real WebGL 3D)
```

Measured `pipeline/dec12-wave-6` release baseline (`OD-W6-01`, `OQ-WF6-08..09`): `492/492` Node unit tests (`103` files), `415` Playwright browser test runs across `116` suites, `check-facts --release` PASS (`28/28` `ownerReviewed` cards, `172` unique ENABLE words, `0` unreviewed), `check-pipeline --static` PASS, `index.html` `2,317.22 KB` (`2,317.2 KB`) raw / `788.32 KB` (`788.3 KB`) gzip (`<= 2,400 / 950 KB` `OD-W6-01`, `0` external URLs), deployable `vendor/` `28.34 KB` (`3` files, `0` unreferenced `.js > 10 KB`), demand-loaded `assets/meshes-data.js` `453.86 KB` raw / `183.78 KB` gzip (`10` smooth Blender 5.2.3 LTS meshes, `13,440` tris, mirrored from ESM `src/js/pieces-mesh.js` `454.04 KB` raw / `183.89 KB` gzip; `0 B` loaded on Canvas 2.5D across `http://` and `file://`), `src/js/three-lib.js` `535.24 KB` (`50` exports), `data/dict.b64.txt` `343.77 KB` (`<= 385 KB`), `28` WebPs `77.93 KB` boot / `373.01 KB` total (`10` painted `144.13 KB` + `18` Cycles PBR `228.88 KB`, `<= 250 / 2,500 KB`, mirrored in `assets/art-data.js` `498.76 KB`), `assets/defs-data.js` `1,815.87 KB` raw / `1,367.6 KB` gzip (`53,673` lemmas + 3 curated Specimen overrides, `0 B` at boot), sync DFS `0.385 ms` (`4×4`) / `0.781 ms` (`5×5`) (`<= 1.5 ms`), cold `DOMContentLoaded` `174 ms` (D) / `163 ms` (M) (`<= 300 ms`), `4×`-CPU DAWG unpack `239.2 ms` (D) / `258.4 ms` (M) (`<= 450 ms`), idle-host `HS_GPU=0` (`canvas25d`) `quiet_pass` `15/15` (`0.2%` CPU, `0` competing browsers) & `perf.test.mjs` `17/17` (`steady taskMs` `0.59–0.73 ms` `<= 4.0 ms`, `peak 5×5` `5.68–6.65 ms` `<= 8.0 ms`, `0 Hz` idle rAF, `0` `shadowBlur`, `CLS = 0`, Canvas VRAM `<= 1.959 MiB` atlas / `<= 7.389 MiB` total `<= 2.0 / 8.0 MiB`), full-volume audio peak `0.7003` (`< 0.92` target / `< 0.95` gate). Hardware-GPU (`--gpu` / `HS_GPU=1`) Ultra/High 3D frame-cost timing (`<= 4.0 / 8.0 ms`), GPU VRAM (`<= 48 / 32 MiB` `OQ-WF6-09`), physical phone touch ergonomics, and phone/headphone audio audition (`CD-WF0-11` / `OQ-WF6-07`) require a hardware-GPU host and human review.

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

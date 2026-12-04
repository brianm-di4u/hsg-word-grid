# Quartz Scramble

An original timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of browser games set in the town. The game ships as a self-contained `index.html` (`1,973.40 KB` raw / `711.60 KB` gzip, bundling vendored MIT Three.js r186 and `10` Blender 5.2.3 LTS sculpted 3D tabletop meshes), ten local painted WebP assets in `assets/` (`144.13 KB` total, `77.93 KB` boot), and one open-license heading font stylesheet in `vendor/font-heading.css` (`22.88 KB`): sound is synthesized in-browser with WebAudio (`0 B` binary audio), nothing loads from the network at runtime, and it plays directly from `file://` across Ultra/High real-GPU WebGL 3D and automatic angled 2.5D fallback (`?gl=0` / `?quality=25d`).

Shake 6-sided Blender-sculpted clear Mount Ida quartz letter cubes inside an angled 3D mitered weathered cedar prospector's sluice tray (`780 ms` deterministic physical tumble, studio CubeUV reflections, micro-PBR hardware & Ouachita workbench props), choose Visual Quality (`Auto / Ultra / High / 2.5D`) live in Settings or Pause Options, launch directly into `4×4` Standard (`3+` letters) or `5×5` Big Vein (`4+` letters) grids in one click from the Title Bench, choose Auto / Aligned / Random cube orientations (with engraved base-lines on ambiguous letters in Random mode), trace 8-way words across `172,443` ENABLE words (`3..25` letters, 3-bit SCOWL tiers), bridge non-adjacent glowing quartz mineral veins (`Chebyshev >= 2`) for up to `3×` bonuses (or switch to Pure Classic), race today's Daily Dig or four fictional Ouachita prospectors with duplicate-word cancellation, and unlock `28` sourced Hot Springs & Ouachita Specimen Case cards (`172` authentic ENABLE trigger words) on the post-round Assay Workbench.

All games in the collection are original designs. Real places appear as setting and history only; no logos are reproduced and nothing implies endorsement. The AI rivals are fictional adult characters.

## Play

Open `index.html` directly in a browser (`file://`), or serve the folder (`python -m http.server 8765`) and open `http://127.0.0.1:8765/`.
- Add `?quality=ultra`, `?quality=high`, or `?quality=25d` to override the active Visual Quality tier without changing your saved preference (or switch live in Settings / Pause → Options).
- Add `?gl=0` to force the angled Canvas 2.5D fallback (also engages automatically when hardware WebGL is unavailable).
- Add `?art=0` for the pure procedural cedar/quartz graybox view without WebP backdrops (`0` image requests).

## Develop

```bash
npm run setup            # Playwright and Chromium for the test harness
npm run data             # word lists -> 3..25L SCOWL DAWG, derived cubes, fact checks, M4 calibration
npm run build:three      # vendor/three (MIT r186) -> tree-shaken src/js/three-lib.js (40 exports)
npm run build:meshes     # Blender 5.2 LTS art-src/blender/pieces.py -> quantized src/js/pieces-mesh.js (10 pieces)
npm run render:meshes    # headless Cycles studio previews + 2x5 contact sheet (gitignored)
npm run build:fonts      # art-src/fonts/ Arvo Bold 700 WOFF2 -> base64 vendor/font-heading.css
npm run art              # pack & Chromium-audit 10 WebP assets into assets/manifest.json
npm run build            # pure-Node src/ -> index.html (edit src/, never index.html)
npm run test:node        # 135 Node unit tests across 12 tests-node/*.test.mjs suites
npm run check:facts      # 28-card / 172-word ENABLE & authenticity check (--release requires ownerReviewed)
npm run check:pipeline   # WF-6 static parameter, CSS/URL, bundle budget & manifest parity check
npm run check:calibrate  # 10,000-seed/grid + 4,000-rival-match + 30-day Daily Dig M4 calibration
npm test                 # pretest (135 Node + facts + pipeline) + 82 Playwright runs across 11 suites (--gpu for real WebGL 3D)
```

Measured Wave 6 baseline (`pipeline/wave-6`, `OD-W5-01..03`): `135/135` Node (`12` files), `82` total Playwright runs across `11` suites (`W6-B04` real-GPU `43/43` + software-GL fallback `43/43` + real-GPU `file://` `37/37` + `5×` standalone Ultra timing `10/10`, `0` WebGL/D3D11/HLSL warnings), `index.html` `1,973.40 KB` raw / `711.60 KB` gzip (`<= 2,200 / 850 KB` `OD-W5-01`), `src/js/pieces-mesh.js` `317.70 KB` raw / `108.59 KB` gzip (`10` Blender 5.2 meshes, `7,088` tris), `src/js/three-lib.js` `533.66 KB` (`40` exports), `data/dict.b64.txt` `348.06 KB` (`<= 385 KB`), `10` WebPs `77.93 KB` boot / `144.13 KB` total (`<= 250 / 450 KB`), `4×`-CPU DAWG unpack `135.5–209.2 ms` (`<= 450 ms`), real-GPU Ultra 3D steady `taskMs` `0.33–0.35 ms` (D) / `0.18–0.23 ms` (M) (`<= 4.0 ms`), peak `5×5` Ultra 3D `taskMs` `0.96–1.08 ms` (D) / `0.97–1.03 ms` (M) (`<= 8.0 ms`), mobile `430×932` `DPR=3` Auto→High `1.5×` (`1.783 / 3.198 MiB`) & Ultra `2×` (`1.966 / 4.482 MiB`, `<= 2.0 / 8.0 MiB`), full-volume audio peak `0.6555` (`< 0.92` target / `< 0.95` gate).

Design & verification docs: `PRD.md`, `MECHANICS.md`, `DEV-PLAN.md`, `SAMPLES.md`, `VISUAL-PLAN.md`, `REPORT.md`, `VISUAL-REPORT.md`, `TEST-CAMPAIGN.md`, `art-src/PROMPTS.md`, and `research/town-content.md`.

## Paths outside this repo

The game, its build, and `npm test` run strictly repo-locally with zero external network calls. Optional word-list generation (`npm run data`) can also use shared material from the Hot Springs Games workspace (`reference/word-lists/`) only when the `HSG_WORKSPACE` environment variable is explicitly set; when it is unset, tools stay strictly repo-local (falling back to `data/raw/` or skipping cleanly with a message).

- `tools/raw-dir.mjs`: defaults to repo-local `data/raw/` and reads `$HSG_WORKSPACE/reference/word-lists/` only when `HSG_WORKSPACE` is explicitly set.

## Credits and licences

- Code & 3D Meshes: MIT (see `LICENSE`). All `10` 3D tabletop models (`art-src/blender/pieces.py` -> `src/js/pieces-mesh.js`) are original MIT-licensed procedural Blender 5.2 LTS scripts. Vendored Three.js r186 (`vendor/three/`, `src/js/three-lib.js`): MIT (`vendor/three/LICENSE`).
- Dictionary: the ENABLE word list (public domain; `172,443` `3..25`-letter words after `281` blocklist removals). Common-word tier flags from SCOWL 2020.12.07 by Kevin Atkinson (`data/LICENSES/SCOWL-Copyright.txt`).
- Heading display font: Arvo Bold 700 by Anton Koovit (SIL Open Font License 1.1, bundled in `vendor/font-heading.css`, license in `vendor/OFL.txt` and `data/LICENSES/Arvo-OFL.txt`).
- Painted art: painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository (`art-src/PROMPTS.md`).
- Audio: `0 B` binary assets — 100% synthesized in-browser via WebAudio (`src/js/audio.js`).
- Facts: `28` Specimen Case cards sourced from the collection's Hot Springs research corpus and audited trivia bank, staged for owner review before release (`data/specimens.json`, `REPORT.md` §9).

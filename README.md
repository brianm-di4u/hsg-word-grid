# Quartz Scramble

An original timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas. Part of **Hot Springs Games**, an open-source (MIT) collection of browser games set in the town. The game ships as a self-contained `index.html` (plus local painted art in `assets/` and an open-license heading font in `vendor/`): sound is synthesized in-browser with WebAudio and nothing loads from the network at runtime.

Shake faceted clear Mount Ida quartz letter cubes inside a weathered cedar prospector's sluice tray, trace 8-way words across 4×4 Standard or 5×5 Big Vein grids, bridge glowing quartz mineral veins for up to 3× bonuses (or switch to Pure Classic), race today's Daily Dig or four fictional Ouachita prospectors with duplicate-word cancellation, and unlock 28 sourced Hot Springs & Ouachita Specimen Case cards on the post-round Assay Workbench.

All games in the collection are original designs. Real places appear as setting and history only; no logos are reproduced and nothing implies endorsement. The AI rivals are fictional characters.

## Play

Open `index.html` in a browser, or serve the folder (`python -m http.server 8765`) and open `http://127.0.0.1:8765/`.
Add `?art=0` for the pure procedural cedar/quartz graybox view without WebP backdrops.

## Develop

```bash
npm run setup          # Playwright and Chromium for the test harness
npm run data           # word lists -> 3..25L SCOWL DAWG, derived cubes, fact checks
npm run build          # pure-Node src/ -> index.html (edit src/, never index.html)
npm run art            # pack & audit WebP assets into assets/manifest.json
npm test               # Node save tests, pipeline static checks, Playwright tests/*.test.mjs
```

Design docs: `PRD.md`, `MECHANICS.md`, `DEV-PLAN.md`, `SAMPLES.md`, `VISUAL-PLAN.md`, `REPORT.md`, `VISUAL-REPORT.md`, `research/town-content.md`.

## Paths outside this repo

The game and its build use files inside this repo. Optional word-list lookups can also use shared material from the Hot Springs Games workspace (`reference/word-lists/`) when the `HSG_WORKSPACE` environment variable is explicitly set; when it is unset, tools stay strictly repo-local (falling back to `data/raw/` or skipping cleanly with a message).

- `tools/raw-dir.mjs`: defaults to repo-local `data/raw/` and reads `$HSG_WORKSPACE/reference/word-lists/` only when `HSG_WORKSPACE` is explicitly set.

## Credits and licences

- Code: MIT (see `LICENSE`).
- Dictionary: the ENABLE word list (public domain). Common-word tier flags from SCOWL by Kevin Atkinson (`data/LICENSES/SCOWL-Copyright.txt`).
- Heading display font: Arvo Bold 700 (SIL Open Font License 1.1, bundled in `vendor/font-heading.css`).
- Painted art: painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository (`art-src/PROMPTS.md`).
- Facts: sourced from the collection's Hot Springs research corpus and audited trivia bank, reviewed by the owner before release (`data/specimens.json`).

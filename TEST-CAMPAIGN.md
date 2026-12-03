# Quartz Scramble (`hsg-word-grid`) — Test Campaign & Verification Ledger

> **Head Verified:** `pipeline/wave-4` at commit `543441f` (2026-12-03) · **Automated Suite Totals:** **`101/101` Node** (`10` files) + **`48/48` Playwright** (`9` files) + **`2` static/fact CLIs** + **`2` solver/Monte-Carlo CLIs** + **`3` HSAR empirical probe suites** (`0` failures, `0` skipped/weakened tests, `0` console errors, `0` external requests)

---

## 1. Testing Methodology (`WAVE-STANDARDS.md` §5–§6)

1. **Deterministic State-Driven Tests:** All gameplay, kinematics, particle, and ceremony tests inject `src/js/clock.js` (`frozen_deterministic` `step(ms)` clamping `dt > 200 ms`) and deterministic Mulberry32 seeds — zero fixed `waitForTimeout()` sleeps (`enforced statically by tools/check-pipeline.mjs`).
2. **Independent Oracle & Monte Carlo Calibration:** Every core rule is verified against an independent naive-Trie solver (`tools/ref-solver.mjs`, `240` boards / `50,712` word checks, `0` mismatches) and a `10,000`-seed/grid + `4,000`-rival-match + `30`-day Daily Dig calibration sweep (`tools/calibrate-cubes.mjs`).
3. **Break-Each-Guard Discipline (`WAVE-STANDARDS.md` §5.3):** Across Waves 1–4, every test file and follow-up regression was empirically mutated/sabotaged in isolation (reverting fixes, injecting forbidden URLs/pitches/overlaps/rAF leaks/`fetch()` calls) and verified to exit `1` on the exact target assertion before being marked done.
4. **Queued GPU & `file://` Execution:** All full browser suites and empirical probes run serially through `_game_pipeline/tools/test_queue.py` with real GPU acceleration (`--enable-gpu`), verifying both HTTP and direct disk `file://` execution (`--file-url`).

---

## 2. Complete Automated Test & Tool Inventory

### A. Node Unit Suites (`npm run test:node` — `101/101` PASS in `~3.55 s`)

| File | Tests | Scope & Locked Invariants Verified |
|---|---:|---|
| `tests-node/save.test.mjs` | `15` | `config.js` WF-6 §3A & `OD-W2-01` constants, `materials.js` `ERR-02` WCAG contrast & `drawOctagonBevel()` `0`-RGB handoff, `inline.mjs` export hygiene, `clock.js` virtual clock & `RoundClockScheduler`, `hsg_word_grid_save_v1` schema (banning `daily_quartz`), Owner Decision 1 `schemaVersion > 1` boot & pre-write lock, two-tab merge, Daily Dig checkpoint elapsed-time deduction & `OQ-WF6-03` 1-shot lock, corruption sanitizer, `SecurityError`/`QuotaExceededError` stateless fallback. |
| `tests-node/dict.test.mjs` | `10` | `dict.b64.txt <= 385 KB` & `dict-meta.json` parity, `DecompressionStream` vs. Node `zlib` byte-identical DAWG decode (`OQ-WF6-06`), `childOf = e >>> 10` 3-bit SCOWL Uint32 bit layout (`CD-WF3-09`), prefix walk / EOW / 16..25L ENABLE preservation / blocklist exclusion, `Qu` `expandedLetterLength`, `tools/raw-dir.mjs` opt-in isolation, `data/cubes.json` determinism & rare-cap compliance. |
| `tests-node/rules.test.mjs` | `14` | Mulberry32 & local-date Daily seeds, convex `4×4`/`5×5` scoring & capped `3×` Vein / once-per-card `+5` Specimen / Pure Classic `1×`, `Chebyshev >= 2` spacing, visual-rotation path tie-break, `<= 32`-nonce board gates, scaled `C_common` Assay Ranks, Relaxed Harvest % & Vein Glint selector, 4 pre-committed AI Rivals & case-insensitive Contested-Claim cancellation + Specimen unlock immunity, `240`-board `ref-solver.mjs` parity, `check-facts.mjs` (dev + `--release` + 11 conflict/filler break-guards + 4 Wave 1 hotfix copy guards), `check-pipeline.mjs --static`, and `calibrate-cubes.mjs` gate evaluator. |
| `tests-node/render.test.mjs` | `10` | `particles.js` 32-struct SoA pool, Rock-in-Lake curve, `<= 3` `source-over` passes & priority-tiered eviction; `rig.js` `240 ms` Veil+Tumble, `0 ms` Pause snap, `<= 3%` bevel-only / `0%` glyph distortion, `RC-01 <= ±1.5px`, `activeHeadLiftPx = -1.5`, `0px` shake, `160 ms` rotation & `145 ms` compass detent; `render.js` `DPR <= 2` VRAM math, `0px` rotation overlap proof across all angles, `0` `shadowBlur`, `0`-leak Veil, `0 Hz` rAF sleep, `44.8px` `Qu + ◇2 + Step 15` clearance & 7-signal `ERR-02` polarity. |
| `tests-node/input.test.mjs` | `12` | Permanent `pointer-events: auto` `1:1` ARIA grid mounting, `0 ms` Veil ARIA stripping, 3-tier debounced `aria-live` announcer; Dual-Phase `100%` tap + `~72%` coalesced diagonal corridor & `45 ms` peel hysteresis, inverse-`GridPivot` mid-rotation hit-testing, `350 ms` click-only touch dedup preserving `180°` double-tap Rotate, Tap-Only `160 ms`/`220 ms` assist, `0:00.0` pointer capture release & `NK-08 >= 44px` gate; conflict-free `A–Z`/`Qu`/atomic `Backspace`/`Tab` path cycling, WCAG roving cursor, `HA-3` chain-preserving rotation & symmetrical keyboard expiry guard. |
| `tests-node/ui.test.mjs` | `8` | All 12 canonical screens (`S01..S12`), root switches & `KIT-04` inline sprite; unclipped chamfer focus hosts (`CD-WF5-06`), SC 1.4.11 borders & GPU-only `transform`/`opacity` mograph; `VP-01..VP-07` layout formulas at `100%`/`115%`, Non-Oracle Trace Preview, `360px` Slot 2/4 & `S11` `NK-08` fit; Visit-1 Title weighting (`OQ-WF6-05`), OD1 banner, direct `S03` AI Rivals, stateless `S06` Pure Classic below latch, Portrait `S10<->S11`, Beat 1B dynamic stride / `cancelAllCeremonies()`, and `FocusManager` inert traps & `retId` return. |
| `tests-node/specimen-main.test.mjs` | `13` | 8 modular inline SVG stamps (`<= 4 KB`), locked cards with zero word-length clues (`CD-WF2-11`), dual Collected vs. Field-Assayed telemetry, Field Record aggregation, `S04` Specimen Case controller, spoiler-free offline Daily Share; immediate `S02` boot + async DAWG unpack queued tap, all 4 modes end-to-end, `NK-04`/`NK-06`/`NK-08`, lifecycle `visibilitychange`/`blur`/`resize` `0`-leak Veil, Section 3C `window.__game` hooks, and Wave 2 integration regressions (Z-Layer 2.5 finite motes, Daily reload checkpoint, canvas focus ring, S03 OD1 gear, Vance badge, Last-Light untouched veins). |
| `tests-node/audio.test.mjs` | `9` | `0 KB` binary audio & `OD-W2-01` budgets, `±0.86 2x` Master WaveShaper + `0.30 s` porch IR + 4-bus EQ, strict 2-sharp harmonic lockstep (`0` `G#`) & Mercer/Vance Act 1–2 separation (`ERR-07`), all 24 cues + orthogonal phone-clear rejections, Beat 1B `>= 48 ms` / `<= 16` tick throttle, Rival Pip cooldown, `0%` idle CPU hibernation, slider audition & iOS `interrupted` recovery, offline `renderAudioOffline` WAV/peak stats, `hooks.js` `window.__FV` merge & auto-incrementing seeds, `main.js` 24-event wiring, and Pause non-resume exits + Reset Save live audio sync. |
| `tests-node/fonts.test.mjs` | `4` | Valid Arvo Bold 700 `wOF2` in `art-src/fonts/`, zero raw `.woff2` in `vendor/` (`CD-WF3-11`), `vendor/font-heading.css <= 38 KB` byte-for-byte parity with `tools/build-fonts.mjs`, SIL OFL 1.1 attribution across `art-src/fonts/`, `vendor/`, `data/LICENSES/`, and `SAMPLES.md`, `QSHeadingFallback` metrics, zero `data:font/woff2` double-shipping in `index.html`, and post-paint dynamic injection + error settlement in `src/js/art.js`. |
| `tests-node/art.test.mjs` | `6` | All 10 WebPs valid `RIFF/WEBP`, zero PNGs in `assets/`, per-asset/boot/total budgets & SHA-256 manifest parity; `art-src/PROMPTS.md`, pre-paint SVG overlays (`CD-WF3-07`), rivals/specimens/inlined `ART_MANIFEST` parity; `analyzePixelStats` & `evaluateAuditErrors` bounds guards; `art.js` manifest indexing, DOM `<img>` mount, `?art=0` zero-request mode, `3 s` timeout settlement; OD4/51/136 AI-art credit & zero CSS `url(../assets/)`; live DOM connection before cached `onVignetteSlot`. |

### B. Playwright Browser Suites (`npm test` — `48/48` PASS on real GPU in `63 s` at `after-W4-B01`)

| File | Runs | Viewports / Modes | What It Verifies Live in Chromium |
|---|---:|---|---|
| `tests/smoke.test.mjs` | `2` | Desktop, Mobile | Clean painted boot, `window.__game` ready, `S02_TITLE_BENCH`, zero overflow/console errors. |
| `tests/graybox.test.mjs` | `5` | Desktop, Mobile (`?art=0`) | `VP-01..VP-07 × S01..S12` at `100%` & `115%` scale, OD1 banner, Left-Handed Mirror, `0px` overflow & `0px` 360px Trace multi-badge overlap, `CLS === 0.000`, forced `44.8px` 5×5 Assay `Qu + ◇2 + Step 15`, `45°` rotation `0px` clip/overlap, VRAM/`0 Hz` sleep, `100%` grayscale figure-ground luminance & WCAG contrast. |
| `tests/gameplay.test.mjs` | `6` | Desktop, Mobile (`?art=0`) | Solo `4×4`/`5×5` Quartz & Classic, Non-Oracle Trace Preview, `3×` Bridge, once-per-card `+5` Specimen, mouse/touch drag, live Z-Layer 2.5 shard pixels; Daily Dig 1-shot lock, `S06` Pure Classic toggle, Pause Save-Resume, offline Share, Practice replay; AI Rivals direct `S03` launch, Graphite cancellation & Specimen immunity; Relaxed Harvest %, persistent Vein Glint & Relaxed Study seal; `90°` `HA-3` rotation, `180°` double-tap Rotate, `NK-04` path reveal & touch `S10->S11` `NK-08` filter. |
| `tests/accessibility.test.mjs` | `5` | Desktop, Mobile (`?art=0`) | `document.elementFromPoint` hits matching `role="gridcell"` at exact `1:1` rects, `0 ms` Veil ARIA stripping, zero hidden soft-keyboard `<input>` traps; keyboard `A–Z`/atomic `Qu`/`Tab` path cycling/`[`/`]` `HA-3` rotation/`Alt+M` vs `M`/WCAG cursor & canvas focus ring tracking; Tap-Only `160 ms`/`220 ms` assist; `<html data-motion="reduced">`, High-Contrast Chrome, `forced-colors` & unclipped focus rings. |
| `tests/lifecycle.test.mjs` | `6` | Desktop (`?art=0`) | Pause/`visibilitychange(hidden)`/`resize` `0`-leak Veil (`0` bright quartz pixels, `0` ARIA cells, frozen clock); `0:00.0` Auto-Commit, `300 ms` pointer+keyboard expiry guard & `<= 360 ms` direct Replay; early Replay `cancelAllCeremonies()` zero Beat 1/2 leakage; OD1 newer-version save banner, S03 gear read-only parity & byte-for-byte pre-write lock; `SecurityError` stateless fallback; real `page.reload()` Daily Dig checkpoint resume with non-empty words/Specimens. |
| `tests/fonts.test.mjs` | `4` | Desktop, Mobile, `file://` | Delayed-swap Arvo Bold 700 load with `CLS === 0.000` (desktop & mobile), `file://` protocol load with `0` CORS errors & `CLS === 0.000`, and aborted `vendor/font-heading.css` error-safe `isIdle()` settlement. |
| `tests/audio.test.mjs` | `4` | Desktop | First-gesture unlock, mute/`musicVolume=0` hibernation, Pause halt + `<= 300 ms` slider audition, `visibilitychange` `15 ms` suspend; Beat 1B `>= 48 ms` / `<= 16` tick throttle (`36` contested -> `12` ticks) & `40 ms` cancel fade; deterministic `OfflineAudioContext` render (`<= 1 LSB`), RIFF WAV export, `window.__FV` merge & `42` `1.0/1.0` renders (`worst=0.5876 < 0.92`); non-resume Pause exits (`Quit`/`Restart`/`Daily Save`/`Finish`) & `Reset Save` live audio sync. |
| `tests/visual.test.mjs` | `7` | Desktop, Mobile, `?art=0`, `file://` | Full painted flow (`Title`, `Mode Drawer`, `Active 4×4 & 5×5`, `Rival Showdown`, `Assay S11`, `Specimen Case`, `About` OD4/51/136 credit) with `0` 404s/`CLS === 0.000` & untouched `document.activeElement` across lazy decodes; `?art=0` `0` WebP requests & procedural SVGs intact; painted-vs-graybox `0px` tray rect parity + `200px` shelf thumbnail; missing-WebP fallback; true `file://` painted delivery. |
| `tests/perf.test.mjs` | `9` | Node, Desktop, Mobile, `file://` | `OD-W2-01` raw/gzip caps, `0` `https://` URLs, `0` `data:font/woff2`, DAWG/font/WebP/`0 B` audio caps, 50-board sync DFS `<= 1.5 ms`; 1× & 4× CDP CPU-throttled DAWG unpack `<= 450 ms` (`OQ-WF6-06`); steady `taskMs <= 4.0 ms`, peak 5×5 `taskMs <= 8.0 ms`, `0 Hz` idle rAF sleep, `0` `shadowBlur`, cross-round rotation reset pixel check; synchronous `4×4 -> 5×5` cedar-divider / mobile bezel pixel check, post-rebuild Atlas `<= 2.0 MiB` / Total `<= 8.0 MiB` VRAM & `430×932` `406px` `DPR=3 -> 2` clamp (`1.810 / 6.840 MiB`); full `file://` boot, `10/10` WebPs, Arvo, `0` `fetch()`, untainted Canvas & offline audio. |

### C. Repo CLIs & External HSAR Pipeline Probes

| Tool / Probe | Purpose & Latest Measured Result (`543441f` / `0508211`) |
|---|---|
| `node tools/check-facts.mjs` (+ `--release`) | Dev: **PASS** (`28` cards, `4` trays, `172` ENABLE words, `maxNote=34w`, `stamps=8/8`, `unreviewed=28`). `--release`: **exit `1`** as expected until Owner Decision 52 sign-off. |
| `node tools/check-pipeline.mjs --static` | **PASS** (`index=936.1 KB raw / 418.5 KB gzip`, `dict=348.1 KB`, `manifestFiles=10`, `stage2Suites=4`). |
| `node tools/build-art.mjs --audit --no-sheet` | **PASS** (`10/10` WebPs valid, `77.9/250 KB` boot, `144.1/450 KB` total, `c16=1.24:1`, `0.00%` amethyst). |
| `node tools/ref-solver.mjs --seeds 120` | **PASS** (`240/240` boards, `50,712` checks, `100%` parity, avg `0.208 ms`). |
| `node tools/calibrate-cubes.mjs` | **PASS** (all M4 gates across `10,000` seeds/grid, `4,000` rival matches, `30` Daily dates in `11.76 s`). |
| `probes/fullvol-settings.mjs` (`full-volume.mjs`) | **PASS** (`patched: false`, `0` errors; default worst `0.5571`, full `1.00/1.00` worst **`0.6555 < 0.92`**, `distinct=5..8`). |
| `render-audio.mjs` | **PASS** (`10/10` stereo WAVs rendered cleanly; 6 music @ `64 s`, 4 ambience @ `30 s`). |
| `probes/play.test.mjs` (`quiet-pass.sh`) | **PASS** (`other headless browsers: 0`, `consoleMessages: []`; desktop/mobile `0.16–0.68 ms`, `p95 16.7–16.8 ms`, `over20ms=0`, `audioStarts=562`, `clippedSamples=0`). |

---

## 3. System × Verification Coverage Matrix

| System / Invariant | Node Units | Browser Desktop | Browser Mobile | `file://` | Empirical Probes / CLIs |
|---|---|---|---|---|---|
| `3..25L` 3-bit SCOWL DAWG & Derived Cubes | `dict`, `rules` | `perf` (4× CPU) | `perf` (4× CPU) | `perf` | `build-dict`, `derive-cubes`, `ref-solver` |
| Scoring, `3×` Vein Bridges, `C_common`, `Qu` | `rules`, `specimen-main` | `gameplay`, `perf` | `gameplay`, `perf` | `perf` | `ref-solver`, `calibrate-cubes` |
| 4 AI Rivals, Contested Cancellation & Ties | `rules`, `ui`, `specimen-main` | `gameplay`, `audio`, `visual` | `visual` | — | `calibrate-cubes` (`4,000` matches), `play.test.mjs` |
| Daily Dig 1-Shot Lock, Reload Checkpoint & Share | `save`, `specimen-main` | `gameplay`, `lifecycle` | — | — | `calibrate-cubes` (`30d`), `play.test.mjs` |
| Relaxed Harvest %, Persistent Glint & Seal Upgrade | `rules`, `specimen-main` | `gameplay` | — | — | `play.test.mjs` |
| 28 Specimen Cards, `172` Words & OD52 Gate | `rules`, `specimen-main`, `art` | `gameplay`, `visual` | `visual` | `perf` | `check-facts` (dev & `--release`) |
| 2.5D Quartz Renderer, `45°` Rotation & Z-2.5 Shards | `render`, `specimen-main` | `graybox`, `gameplay`, `perf` | `graybox`, `perf` | `perf` | `check-pipeline`, `quiet-pass.sh` |
| `VP-01..VP-07` Layout, `44.8px` Assay & `CLS=0` | `ui`, `render` | `graybox`, `fonts`, `visual` | `graybox`, `fonts`, `visual` | `fonts`, `visual`, `perf` | `quiet-pass.sh` (`generic` + `play`) |
| Touch Drag, Tap-Only, `A–Z`/`Qu`/ARIA Grid & Focus | `input`, `ui` | `accessibility`, `gameplay` | `accessibility`, `gameplay` | — | `generic` (`tabFocusTrail`) |
| Anti-Peek `0 ms` Veil, `0:00.0` Guard & OD1 Save | `save`, `input`, `specimen-main` | `lifecycle`, `accessibility` | `accessibility` | `perf` | `generic-storage-blocked` |
| `0 KB` WebAudio, Limiter, Pause/Reset Sync & Waves | `audio` | `audio` | — | `perf` | `full-volume.mjs`, `render-audio.mjs`, `play.test.mjs` |
| Arvo Bold 700 Font & 10 Painted WebPs + `?art=0` | `fonts`, `art` | `fonts`, `visual` | `fonts`, `visual` | `fonts`, `visual`, `perf` | `build-fonts`, `build-art --audit`, `check-pipeline` |
| Frame Cost (`taskMs`), `0 Hz` Sleep & VRAM (`DPR<=2`) | `render` | `perf` | `perf` | `perf` | `quiet-pass.sh` (`best-of.mjs`), `generic-reduced-motion` |

---

## 4. Measured Campaign Progression Across Waves 1–4

| Milestone / Run | Head | Node Tests | Playwright Runs | Key Verified Additions |
|---|---|---:|---:|---|
| **Wave 1 Final** (`after-followup`) | `8932ce0` | `39/39` | `2/2` | `config`, `materials`, `clock`, `storage`, `3..25L` DAWG, derived cubes, `board`, `scoring`, `rivals`, `ref-solver`, 28 Specimen cards + 4 copy guards, `calibrate-cubes` M4 pass. |
| **Wave 2 Final** (`after-followup`) | `9d8c2bb` | `82/82` | `24/24` | Stage-2 `?art=0` renderer, rig, Z-Layer 2.5 particles, Dual-Phase input, permanent `1:1` ARIA grid, 12-screen UI (`S01..S12`), `FocusManager`, Specimen Case, `NK-01..NK-08`, and all 4 Stage-2 Playwright suites + `W2-B06` live integration regressions. |
| **Wave 3 Final** (`after-followup`) | `592a88c` | `101/101` | `39/39` | `0 KB` WebAudio + `fullvol-settings.mjs`, Arvo Bold 700 (`CLS=0`), 10 Chromium-audited WebPs, DOM `<img>` mounting, `?art=0` parity, and `W3-B05` Pause-exit / Reset Save live audio sync. |
| **Wave 4 (`after-W4-B01`)** | `0508211` | **`101/101`** | **`48/48`** | `tests/perf.test.mjs` (`5×` consecutive alone passes `45/45` + `--file-url`), `probes/play.test.mjs`, `quiet-pass.sh` serial best-of-two, `full-volume.mjs` (`0.6555`), `render-audio.mjs` (`10` WAVs), and `mountRound()` rotation-reset pixel guard. |
| **Wave 4 Follow-up (`W4-B03-hotfix`)** | `543441f` | **`101/101`** | **`27/27` targeted** *(full `48/48` queued post-followup)* | Synchronous grid/screen atlas rebuilds (`render.js`, `main.js`), `0 ms` `5×5` cedar-divider & mobile bezel pixel check, post-rebuild `406px` `430×932` VRAM guard (`1.810 / 6.840 MiB`), `probes/play.test.mjs` `atlasRebuilds` await (`2/2`), `4/4` scratch break-guards, and `REPORT.md` §4 VRAM update. |

- **Test Integrity Across Waves 1–4:** Zero pre-existing tests were weakened, skipped, or deleted. The only modification to an earlier test file across Waves 2–4 was updating `ASSET_BUDGETS.maxIndexHtmlRawBytes`/`maxIndexHtmlGzipBytes` in `tests-node/save.test.mjs` (`+2/-2`) directly per ratified Owner Decisions `OD-W1-01` and `OD-W2-01`.
- **Pending Verification Outside Automated Sandbox:** Post-wave idle-machine clerk rerun (`tools/wave_clerk_checks.py`), owner audio ear-check (`W4-S4-01`), owner art sheet approval (`W3-S1-02`), owner 28-card fact flip (`Owner Decision 52`), physical handset touch/VoiceOver/TalkBack/NVDA spot check, and 5-tester cold playtest prior to **WF-6 Evaluation Re-Audit**.

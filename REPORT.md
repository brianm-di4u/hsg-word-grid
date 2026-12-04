# Quartz Scramble (`hsg-word-grid`) — Empirical Release & Quality Report

> **Build Verified:** `pipeline/wave-5` (Wave 5 `OD-W4-01..03`, 2026-12-03) · **Profile:** `hsar-web` · **Master Charter:** `WF-6 CONTRACT.md` (`CD-WF1-01..CD-WF6-08`, `ERR-01..ERR-10`) · **Ratified Owner Decisions:** `OQ-WF6-01..07`, `OD-W1-01`, `OD-W2-01`, `OD-W4-01..03`

---

## 1. What Was Built

**Quartz Scramble** (`hsg-word-grid`, portal slug `word-grid`) is an original, zero-network timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas, built for the MIT-licensed **Hot Springs Games** collection.

- **Self-Contained Delivery:** Ships as one single-file `index.html` (`1,622.71 KB` raw / `593.82 KB` level-9 gzip under the `OD-W4-01` `1,850 / 700 KB` budget with vendored tree-shaken MIT Three.js r186 in `vendor/three/` & `src/js/three-lib.js`), ten local AI-painted WebP assets in `assets/` (`144.13 KB` total, `77.93 KB` boot, manifest inlined at build time via `@inline`), and one owner-approved SIL OFL 1.1 heading font stylesheet in `vendor/font-heading.css` (`22.88 KB`, zero raw `.woff2` files in `vendor/`). Zero external network calls, zero `fetch()` requests, zero binary audio files (`0 B`), and full `file://` execution for both WebGL 3D and `?gl=0` angled 2.5D fallback.
- **Dual-Renderer Angled 3D Tabletop & 2.5D Fallback (`src/js/{board3d,three-lib,render,materials,rig,particles}.js`, `OD-W4-01`):**
  - **Primary Real-GPU WebGL 3D Tabletop (`src/js/board3d.js`):** Full-bleed desktop split-pane Ouachita oiled cedar workbench with angled camera (`58°` desktop / `74°` compact-square mobile), deep handcrafted cedar sluice container with mitered brass corner brackets, raised warm cedar riffle dividers, 16/25 6-sided chamfered clear Mount Ida quartz cubes (2 shared GPU draw groups using dynamically sized `<= 2.0 MiB` top & side face atlases), 3D ambient workbench props (clear Mount Ida quartz cluster, folded brass loupe, Ouachita Field Assay notebook), deterministic `780 ms` physical 3D pre-round cube tumble (round clock gated until settle, click/key skip, instant reduced-motion settle), physical `90°` 3D tray rotation, Z-Layer 2 under-face glowing `#4CE3D0` / `#FFFFFF`-cored bridge conduits, Z-Layer 2.5 pooled `InstancedMesh` shimmer motes, flat-matte `#969B93` Assay-Dim top faces with shaded 3D side walls, and `0 ms` opaque burnished-cedar Veil lid with `0` cube draws & `0` bright pixel leakage.
  - **Automatic Angled Canvas 2.5D Fallback (`src/js/render.js`):** Automatically engages on `?gl=0`, software GL (`SwiftShader`/`llvmpipe`), WebGL unavailability, sustained slow frames (60-frame watchdog), or `webglcontextlost`, rendering perspective-foreshortened angled 2.5D quartz cubes (`topTaper = 0.88`), deterministic `540 ms` 2.5D cube tumble with sibling face flips, `DPR <= 2`, `0` `ctx.shadowBlur`, `0 Hz` sleeping rAF, `>= 44 px` mobile Active `5×5` touch targets (including `VP-03` `667×320`), and identical projected `1:1` ARIA & hit-testing geometry.
- **Dictionary, Original Derived Cubes & Difficulty-Linked Cube Orientations (`src/js/{dict,board,scoring,rivals}.js`, `tools/{build-dict,derive-cubes}.mjs`, `OD-W4-03`):**
  - `172,443` `3..25`-letter ENABLE words (`281` blocklisted words removed, `4,268` `16..25L` words preserved) tagged with 3-bit SCOWL common-word tiers (`38,862` cumulative `SCOWL-35`, `60,525` cumulative `SCOWL-50`) in front-coded raw-deflated `data/dict.b64.txt` (`348.06 KB` / `356,416 B`).
  - Role-stratified 16-cube (`4×4`, `1` `Qu` face) and 25-cube (`5×5`, `2` `Qu` faces) sets derived mathematically from `17,277` `4..7L` `SCOWL-35 ∩ ENABLE` words (`102,977` tokens, `85,700` bigrams) with zero commercial dice tables (`CD-WF1-14`), carrying all 6 faces per cube for 3D tumble visuals.
  - **Difficulty-Linked Cube Letter Orientations (`OD-W4-03`):** Configurable `Auto` / `Aligned` / `Random` setting (`settings.cubeOrientation`, lossless Wave-4 v1 migration) in both `S05` Settings and `S03` Mode Drawer. `Auto` keeps **Relaxed** & **Tier 1 Easy Rival (Boone)** upright (`aligned`) while giving **Solo Timed (`4×4` & `5×5`)**, **Daily Dig**, and **Tiers 2–4 Rivals** seeded `0°/90°/180°/270°` physical cube orientations (`random`) with engraved orientation base-lines strictly on ambiguous letters (`M, W, N, Z, I, O, S, U, C, H, X`) and counter-rotated upright corner pills (`◇2`, `◇ 2x`, `◇3x`, Assay Steps).
  - Convex base length scoring + `Chebyshev >= 2` Glowing Quartz Vein multipliers (`2×` single, capped `3×` Twin-Vein Bridge, opt-outable Pure Classic `1×`) + once-per-card `+5` flat post-multiplier Hot Springs Specimen bonus + scaled board-normalized `C_common(board, ruleset)` Assay Ranks (`Pebble` through `Crown ★`).
- **Four Modes, Direct `4×4`/`5×5` Quick Dig & Four Fictional Ouachita Rivals (`OD-W4-02`):**
  - **1-Click Quick Dig `4×4` & `5×5` (`OD-W4-02`):** Side-by-side primary buttons on `S02_TITLE_BENCH` (`#btn-quick-dig`, `#btn-quick-dig-5`) launching straight into `4×4` Standard (`3+L · 3m`) or `5×5` Big Vein (`4+L · 3m`) Solo Timed Glowing Quartz rounds in one click, paired with compact `44×44px` desktop Mode Drawer rival avatars (zero nickname ellipsis).
  - **Daily Dig** (deterministic local-date `4×4 · 3m` board, `1` Official Ranked Shot per calendar date across `daily_official` / `daily_classic` with shared single streak continuity per `OQ-WF6-03`, mid-round reload checkpoints, spoiler-free offline `Copy Daily Result`).
  - **AI Rivals** (pre-committed deterministic word lists & timestamps for **Caleb "Creekside" Boone**, **Nora Holloway**, **Dr. Evelyn Vance**, and **Arthur "Old Seam" Mercer** per `OQ-WF6-04`, case-insensitive word-string Contested-Claim cancellation rendered in opaque Graphite `#ADB3A8` with permanent Specimen unlock immunity, Gross personal rank vs. Net match outcome, and explicit Shared Claim Tie resolution).
  - **Relaxed** (untimed `SCOWL-35` Harvest %, `25%`/`50%` Finish pulse, up to `3` starting-cube Vein Glints, upgradeable `Relaxed Study` -> `Field-Assayed` Specimen seals).
- **12-Screen UI, Input Parity & Accessibility (`src/js/{ui,specimen-ui,input,aria-grid,focus,storage}.js`):** Dark-folio Ouachita Field-Assay Ledger (`S01..S12`), full-bleed desktop split-pane workbench (`clamp(316px, 25vw, 368px)` brass-trimmed dark-folio HUD rail), Non-Oracle Trace Preview (`CD-WF5-02`) with pinned absolute micro-badges (`CLS === 0.000`), permanent `pointer-events: auto` `1:1` projected-rect ARIA Grid Overlay (`CD-WF6-03`) verified across all 4 rotations on both 3D & 2.5D, `0 ms` synchronous Pause/`visibilitychange` Opaque Sluice Veil with zero-leak Canvas + ARIA stripping (`CD-WF1-13`), Dual-Phase `100%` tap + `~72%` mid-drag coalesced diagonal corridor, Tap-Only tremor assist (`160 ms`/`220 ms`), conflict-free `A–Z`/`Qu`/`Tab`/`[`/`]` keyboard play (`HA-3` chain-preserving rotation), unclipped chamfer focus hosts (`CD-WF5-06`), 12-component functional `<html data-motion>` reduced motion, High-Contrast Chrome, `--ui-scale` (`100%/115%/130%`), Left-Handed Mirror, `NK-01..NK-08`, and `hsg_word_grid_save_v1` storage with pre-write `schemaVersion > 1` Owner Decision 1 protection, two-tab merge, and stateless fallback.
- **0 KB Procedural WebAudio (`src/js/audio.js`):** *Porch-and-Sluice Folk-Glass* synthesis in strict 2-sharp D-Major / B-Aeolian / A-Mixolydian lockstep (`0` `G#` anywhere), 6 adaptive music states, 4 band-limited ambience beds (`0%` active water), 24 cues, orthogonal phone-clear non-buzzer rejections, Act 3 Last-Light brass escapement exclusivity (`ERR-07`), `0.30 s` open-air cedar-porch Convolver IR, `±0.86` `oversample="2x"` Master `WaveShaperNode`, `<= 12` voice cap, `0%` muted/paused/hidden CPU hibernation, iOS `interrupted` recovery, and exact HSAR `audioList`/`audioRender` probe compatibility.

---

## 2. Acceptance Criteria & Five-Principles Status (`PRD.md` & `WF-6 CONTRACT.md`)

| Area / Principle | Status | Empirical Evidence |
|---|---|---|
| **Vision (`G11-P01`)** | **Met** *(art sheet & 28-card owner sign-off pending)* | Clear Mount Ida quartz (`Act 128 of Feb. 22, 1967`), `0.00%` purple amethyst across all 10 WebPs, strict Temporal Partition (`CD-WF1-02`), Non-Oracle Trace Preview (`CD-WF5-02`), 4 fictional adults (`OQ-WF6-04`), crisp `200px` shelf separation from *Bathhouse Letters* & *Spa City Sparkle* (`VISUAL-REPORT.md`). |
| **Agency (`G11-P02`)** | **Met** *(cold human playtest pending)* | `<= 2`-click launch (`OQ-WF6-05` Visit-1 Quick Dig weighting), direct `S03` AI Rivals launch, reversible `S10<->S11`, stateless-safe `S06` Pure Classic toggle below latch, symmetrical `300 ms` `0:00.0` pointer+keyboard guard & `<= 360 ms` Replay (`tests/{gameplay,lifecycle}.test.mjs`). |
| **Game Feel (`G11-P03`)** | **Met** *(ear audition & physical handset check pending)* | `0 ms` lockout, `0px` active shake, `RC-01 <= ±1.5px` kinematics, `Z-Layer 2.5` zero-occlusion shards, `360px` Slot 4 & S11 fit, permanent `pointer-events: auto` ARIA grid, `44.8px` Assay micro-anatomy (`>= +2.0px` diagonal pill gap), `full-volume.mjs` `0.6555 < 0.92`, `quiet-pass.sh` `0.16–0.68 ms` (`tests/{graybox,accessibility,audio,perf}.test.mjs`). |
| **Systems (`G11-P04`)** | **Met** *(skill-segmented human Rival check pending)* | `100%` independent `ref-solver.mjs` parity (`240` boards, `50,712` checks), `10,000`-seed/grid M4 calibration + `4,000` rival matches + `30`-day Daily Dig all PASS, `172` authentic ENABLE Specimen triggers (`>= 2%` all 28 cards), scaled `C_common`, `HA-3` rotation, `Qu` length=2 (`tests-node/{dict,rules,save,input}.test.mjs`). |
| **Discovery (`G11-P05`)** | **Met** *(Owner Decision 52 28-card flip pending)* | 3 Hero Landmarks, `NK-01..NK-08`, `100%` Visit-1/Daily/anti-drought Specimen sampling, 28-card Specimen Case with 8 inline SVG stamps (`<= 4 KB`), zero word-length clues (`CD-WF2-11`), collapsible Field Record, offline spoiler-free Daily Share (`tests-node/specimen-main.test.mjs`, `tests/{gameplay,visual}.test.mjs`). |
| **Offline, Storage & Zero-Network (`hsar-web`)** | **Met** | `0` external URLs, `0` `fetch()` calls, `file://` full play + `10/10` WebPs + Arvo Bold 700 + `CLS === 0.000`, `SecurityError` stateless fallback, Owner Decision 1 `schemaVersion > 1` pre-write lock (`tests/{lifecycle,fonts,visual,perf}.test.mjs`, `tests-node/save.test.mjs`). |
| **70 Closed Doors (`CD-WF1-01..CD-WF6-08`)** | **Met (`0` violations; `CD-WF2-01`/`CD-WF3-01`/`CD-WF1-11` reopened per `OD-W4-01..03`)** | Enforced by `tools/check-pipeline.mjs --static`, `tools/check-facts.mjs`, `tools/build-art.mjs --audit`, `124` Node unit tests, and `70` Playwright cases across `11` suites (`after-W5-B04` `68/68` baseline + `W5-B05-hotfix` targeted real-GPU suites). |

---

## 3. M4 Monte Carlo Calibration & Reference Solver Parity

Measured directly on `pipeline/wave-4` (`0508211`) via `node tools/ref-solver.mjs --seeds 120` and `node tools/calibrate-cubes.mjs` (`11,758 ms` total runtime):

### Independent Reference Solver (`tools/ref-solver.mjs --seeds 120`)
- **Boards Verified:** `240` (`120` `4×4` averaging `155.6` words + `120` `5×5` averaging `267.0` words)
- **Word / SCOWL-Tier / `maxVeinHits` / `C_common` Parity:** `50,712 / 50,712` checks (`100.00%`, `0` mismatches)
- **Solve Time (`src/js/board.js` sync DAWG DFS):** `4×4` avg **`0.142 ms`**, `5×5` avg **`0.274 ms`**, combined avg **`0.208 ms`** (max `2.51 ms`, budget `< 1.50 ms` avg)

### 10,000-Seed / Grid Calibration (`tools/calibrate-cubes.mjs`)

| M4 Gate / Metric | `4×4` (`10,000` seeds) | `5×5` (`10,000` seeds) | Locked M4 Target | Status |
|---|---:|---:|---:|---|
| Seed Reroll Rate (`nonce > 0`) | **8.79%** | **2.08%** | `< 10.00%` | PASS |
| Solvability Compliance (`<= 32` nonces) | **100.00%** | **100.00%** | `>= 99.00%` | PASS |
| Reachable `5+L` `SCOWL-35` Bridges (1st-try / final) | **97.70% / 100.00%** | **99.21% / 100.00%** | `>= 92.00%` | PASS |
| `Chebyshev >= 2` Vein Spacing Compliance | **100.00%** | **100.00%** | `100.00%` | PASS |
| Sync DAWG DFS Average Solve Time | **0.115 ms** | **0.275 ms** | `< 1.500 ms` | PASS |
| Natural Un-Gated Specimen Incidence | **53.00%** | **74.76%** | `40.0%–55.0%` (`4×4`) | PASS |
| Min Per-Card Appearance Rate (all 28 cards) | **2.29%** (`AR-VH-04`) | **3.50%** (`AR-GQ-02`) | `>= 2.00%` all 28 | PASS |
| Max Per-Card Appearance Rate | **3.57%** (`AR-GQ-05`) | **8.87%** (`AR-TS-03`) | balanced | PASS |

### AI Rival 500-Match / Tier Calibration (`3m` Glowing Quartz, `4,000` Matches Total)

| Tier · Rival | `4×4` Sim Win % | `4×4` Avg Words / Cap | `4×4` Gross / Net | `4×4` Overlap % | `5×5` Sim Win % | `5×5` Avg Words / Cap | `5×5` Gross / Net | `5×5` Overlap % | Unauthorized Raw-ENABLE |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1 · Caleb "Creekside" Boone** | **99.80%** | `17.9 / 26` | `57.0 / 27.3` | `24.55%` | **100.00%** | `24.1 / 28` | `101.9 / 52.2` | `23.34%` | **0** |
| **2 · Nora Holloway** | **79.20%** | `26.6 / 36` | `140.7 / 64.1` | `39.03%` | **92.80%** | `34.2 / 38` | `205.4 / 104.3` | `33.49%` | **0** |
| **3 · Dr. Evelyn Vance** | **22.20%** | `35.7 / 46` | `258.3 / 123.1` | `51.45%` | **47.00%** | `44.4 / 48` | `391.0 / 208.2` | `41.97%` | **0** |
| **4 · Arthur "Old Seam" Mercer** | **2.20%** | `45.2 / 58` | `345.9 / 189.3` | `56.73%` | **2.40%** | `55.7 / 60` | `563.6 / 341.5` | `45.36%` | **0** |

### Deterministic Sampling Guarantees
- **Daily Dig (`30` consecutive local dates, `2026-12-01..2026-12-30`):** `100.00%` gate pass, `100.00%` `>= 1` Specimen, `100.00%` Official/Pure-Classic board parity, `30/30` distinct trays.
- **Visit-1 (`completedRounds === 0`, `500` `4×4` seeds):** `100.00%` gate pass, `100.00%` `>= 1` Specimen.
- **Solo / Relaxed Anti-Drought (`consecutiveZeroSpecimenRounds >= 2`, `500` `4×4` seeds):** `100.00%` gate pass, `100.00%` `>= 1` Specimen.

---

## 4. Bundle Sizes, Performance, VRAM & `file://` Measurements

Measured on `pipeline/wave-5` via `tools/check-pipeline.mjs --static`, `tests/perf.test.mjs` (`--gpu` NVIDIA RTX 5060 D3D11 + default 2.5D fallback), and `tests/tabletop3d.test.mjs` (`--gpu` + 5× standalone timing runs + default 2.5D fallback), alongside the Wave 4 serial `quiet-pass.sh` baseline (`0508211`, `other headless browsers running: 0`):

| Budget / Metric | Measured (`pipeline/wave-5`) | Ceiling / Target | Headroom / Status |
|---|---:|---:|---|
| `index.html` Raw (`OD-W4-01`, incl. Three.js r186) | **`1,622.71 KB`** (`1,661,660 B`) | `1,850.00 KB` (`1,894,400 B`) | **`+227.29 KB`** PASS |
| `index.html` Gzip level-9 (`OD-W4-01`) | **`593.82 KB`** (`608,075 B`) | `700.00 KB` (`716,800 B`) | **`+106.18 KB`** PASS |
| `data/dict.b64.txt` (`3..25L` 3-bit SCOWL DAWG) | **`348.06 KB`** (`356,416 B`) | `385.00 KB` (`394,240 B`) | **`+36.94 KB`** PASS |
| `vendor/font-heading.css` (Arvo Bold 700, `0` `.woff2` in `vendor/`) | **`22.88 KB`** (`23,429 B`) | `38.00 KB` (`38,912 B`) | **`+15.12 KB`** PASS |
| Painted WebPs — Boot (`2` backdrops) | **`77.93 KB`** (`79,796 B`) | `250.00 KB` (`256,000 B`) | **`+172.07 KB`** PASS |
| Painted WebPs — Total (`10` assets) | **`144.13 KB`** (`147,584 B`) | `450.00 KB` (`460,800 B`) | **`+305.87 KB`** PASS |
| Binary Audio Assets / `https://` URLs / `fetch()` Calls | **`0 B` / `0` / `0`** | `0` / `0` / `0` | Exact PASS |
| 1× Unthrottled DAWG Unpack (Desktop / Mobile) | **`33.2–35.3 ms`** | `<= 180.0 ms` | `> 5.0×` PASS |
| 4× CPU-Throttled DAWG Unpack (`OQ-WF6-06`) | **`151.8–154.1 ms`** | `<= 450.0 ms` | `> 2.9×` PASS *(binary table rewrite not needed)* |
| 50-Board Sync DFS Solve Avg (`4×4` / `5×5`) | **`0.167 ms` / `0.347 ms`** | `<= 1.50 ms` | `> 4.3×` PASS |
| Real-GPU 3D Steady `taskMs` (5× standalone `tabletop3d.test.mjs`) | **`0.41–0.46 ms`** (D) · **`0.21–0.25 ms`** (M) | `<= 4.00 ms` | `> 8.6×` PASS (`60.2–61.3 fps`) |
| Real-GPU 3D Peak 5×5 Tumble+Rotate `taskMs` (5× standalone) | **`1.06–1.21 ms`** (D) · **`1.03–1.11 ms`** (M) | `<= 8.00 ms` | `> 6.6×` PASS (`60.1–60.6 fps`) |
| Real-GPU 3D `perf.test.mjs` Steady / Peak 5×5 `taskMs` | **`0.41 / 2.22 ms`** (D) · **`0.32 / 1.93 ms`** (M) | `<= 4.00 / 8.00 ms` | `> 3.6×` PASS (`60.3–61.5 fps`, `rafDelta=67`) |
| Angled 2.5D Fallback Steady / Peak 5×5 `taskMs` | **`0.29–0.34 / 2.10–3.81 ms`** (D) · **`0.27–0.35 / 2.12–4.26 ms`** (M) | `<= 4.00 / 8.00 ms` | `> 1.8×` PASS (`60.2–61.9 fps`) |
| Idle rAF Sleep (`S02`/`S07`/One-Shot/`S08`/`S11`) | **`0/0/0/0` ticks**, `rafArmed === false` | `0 Hz` | Exact PASS |
| `ctx.shadowBlur` Calls (`CD-WF3-02`) | **`0`** | `0` | Exact PASS |
| Real-GPU 3D Atlas VRAM — Active `4×4` / `5×5` (D `DPR=1` · M `DPR=2`) | **`1.985 / 1.966 MiB`** (D & M) | `<= 2.000 MiB` | PASS *(Assay `5×5`: `1.379 MiB` D & M)* |
| Real-GPU 3D Total VRAM — Active `4×4` / `5×5` (D `960×800` · M `366×366`) | **`4.915 / 4.896 MiB`** (D) · **`4.029 / 4.010 MiB`** (M) | `<= 8.000 MiB` | PASS *(Assay `5×5`: `4.211` D / `2.941 MiB` M)* |
| Real-GPU 3D `430×932` `DPR=3` Clamp — Active `5×5` `406px` (`CD-WF3-10`) | **`dpr === 2`** (`1.966 MiB` atlas / `4.482 MiB` total) | `dpr <= 2` (`<= 2.0 / 8.0 MiB`) | PASS |
| Angled 2.5D Fallback `430×932` `DPR=3` Clamp — Active `5×5` | **`dpr === 2`** (`1.810 MiB` atlas / `6.840 MiB` total) | `dpr <= 2` (`<= 2.0 / 8.0 MiB`) | PASS |
| `file://` Delivery (WebGL 3D & `?gl=0` 2.5D, `perf` & `tabletop3d`) | **`10/10` WebPs, Arvo 700, `CLS=0.000`, `0` CORS/taint/fetch** | `0` errors | PASS (`dictDecode=27.9–29.3 ms`, real `gl.readPixels`) |

> **Idle-Machine Timing Caveat (`WAVE-STANDARDS.md` §6):** While the 5× standalone `tabletop3d.test.mjs` timing runs (`0.41–0.46 ms` / `1.06–1.21 ms` desktop, `0.21–0.25 ms` / `1.03–1.11 ms` mobile) ran serially inside the machine-wide test queue with generous headroom, final release-grade frame-rate and full-suite verdicts wait for the post-wave idle-machine clerk rerun (`python _game_pipeline/tools/wave_clerk_checks.py hsg-word-grid 5`) after all wave agents stop.

---

## 5. Audio Synthesis, Full-Volume & WAV Preview Measurements

Per `WAVE-STANDARDS.md` §7, **`window.__game.audioRender()` routes every cue, ambience bed, music state, and simultaneous mix through the exact shared post-volume, post-limiter live DSP chain** (`musicBus 0.28` + `ambienceBus 0.14` + `sfxGameplayBus 0.62` + `sfxUiBus 0.48` + `0.30 s` open-air porch Convolver -> `masterSummer 0.72` -> `45 Hz` HPF -> `-1.5 dB @ 3.6 kHz` presence shelf -> `DynamicsCompressor [-3 dBFS, 20:1, 1ms/80ms]` -> `WaveShaperNode [oversample="2x", ±0.86 tanh, 1:1 <= 0.78]`). Every peak and RMS figure below reflects what the player hears at the destination output.

### Full-Volume Probe (`full-volume.mjs` @ `0508211`, `wf-7/wave-4-suites/w4-b01-fullvol/full-volume.json`)
- **Probe Status:** `patched: false`, `errors: []`, `34` targets × `8` seeded repeats (`distinct = 5..8 > 1` on every target) + `5` simultaneous worst-case mixes × `4` repeats.
- **Default Levels (`sfx 0.85 / music 0.55`, `OQ-WF6-07`):**
  - Loudest cue: `claim_bridge_3x` = **`0.5571`** (range `0.4225–0.5571`)
  - Loudest simultaneous mix: *Act 3 Last-Light + 3x Bridge + Specimen + Rank-Up + Escapement* = **`0.5364`** (range `0.4879–0.5364`)
  - Overall default worst peak: **`0.5571`**
- **Full Maximum Volume (`sfx 1.00 / music 1.00`):**
  - Loudest cue: `claim_bridge_3x` = **`0.6555`** (range `0.4971–0.6555`)
  - Loudest simultaneous mix: *Act 3 Last-Light + 3x Bridge + Specimen + Rank-Up + Escapement* = **`0.6465`** (range `0.5672–0.6465`); *Relaxed Creek + 7+L Claim + Specimen + Rank-Up* = `0.6227`; *Act 3 Mercer Last-Light + 16× Beat 1B + Win* = `0.5106`; *Assay Resolution + NK-07 + Round End* = `0.5087`; *Act 2 Vein Drive + Tumble + 2x Claim* = `0.4633`
  - Overall full-volume worst peak: **`0.6555`** (margin **`-0.2645`** below `0.92` `ERR-07` target and **`-0.2945`** below `0.95` HSAR clipping gate)
- **Live Play Audio Trace (`w4-b01-quiet-pass/play-{desktop,mobile}.json`):** `562` source starts (`494` oscillators, `68` buffer sources), `0` starts while suspended, `0` HTML `<audio>` plays, `outputPeak = 0.813` (desktop) / `0.749` (mobile), **`0` clipped samples**.

### Rendered Owner-Audition WAV Previews (`render-audio.mjs` @ `0508211`, `wf-7/wave-4-suites/w4-b01-audio/`)

| Kind | Target | Duration | Peak (Linear / dBFS) | RMS (dBFS) | Longest Silence | Stereo Diff | Form / Notes |
|---|---|---:|---:|---:|---:|---:|---|
| Music | `STATE_TITLE_PORCH` | `64 s` | `0.1132` (`-18.9 dB`) | `-39.6 dB` | `0 s` | `0.091` | `16` bars (`14` distinct), `19` pitches, `106` notes |
| Music | `STATE_SURFACE_PANNING` | `64 s` | `0.1183` (`-18.5 dB`) | `-39.0 dB` | `0 s` | `0.094` | `40` bars (`22` distinct), `21` pitches, `197` notes |
| Music | `STATE_VEIN_DRIVE` | `64 s` | `0.1223` (`-18.3 dB`) | `-36.4 dB` | `0 s` | `0.099` | `32` bars (`21` distinct), `23` pitches, `293` notes |
| Music | `STATE_LAST_LIGHT` | `64 s` | `0.1269` (`-17.9 dB`) | `-36.0 dB` | `0 s` | `0.089` | `32` bars (`18` distinct), `27` pitches, `321` notes |
| Music | `STATE_ASSAY_RESOLUTION` | `64 s` | `0.1073` (`-19.4 dB`) | `-43.0 dB` | `1 s` | `0.110` | `16` bars (`12` distinct), `17` pitches, `62` notes |
| Music | `STATE_RELAXED_CREEK` | `64 s` | `0.1109` (`-19.1 dB`) | `-40.0 dB` | `1 s` | `0.111` | `16` bars (`16` distinct), `20` pitches, `90` notes |
| Ambience | `title_bench` | `30 s` | `0.0535` (`-25.4 dB`) | `-38.4 dB` | `0 s` | `0.206` | Band-limited open-air pine breeze |
| Ambience | `active_sluice` | `30 s` | `0.0545` (`-25.3 dB`) | `-39.5 dB` | `0 s` | `0.169` | Dry pine canopy hush (`0%` active water) |
| Ambience | `relaxed_creek_bed` | `30 s` | `0.0653` (`-23.7 dB`) | `-37.8 dB` | `0 s` | `0.231` | Low-pass `<= 750 Hz` creek bed (Relaxed only) |
| Ambience | `assay_porch` | `30 s` | `0.0579` (`-24.7 dB`) | `-38.6 dB` | `0 s` | `0.192` | Warm post-round cedar porch bed |

---

## 6. Test Suite Summary

Full suite details, coverage matrix, and mutation break-guard logs live in [`TEST-CAMPAIGN.md`](TEST-CAMPAIGN.md):
- **Node Unit Suites (`npm run test:node`):** **`124/124` PASS** across `11` files (`save`, `dict`, `rules`, `render`, `input`, `ui`, `specimen-main`, `audio`, `fonts`, `art`, `board3d`).
- **Static & Fact Gates:** `tools/check-facts.mjs` PASS (dev: `28` cards, `172` ENABLE words, `maxNote=34w`, `stamps=8/8`, `unreviewed=28`; `--release` exits `1` as designed until Owner Decision 52 sign-off); `tools/check-pipeline.mjs --static` PASS (`1,622.7 KB raw / 593.8 KB gzip`, `dict=348.1 KB`, `manifestFiles=10`, `stage2Suites=4`).
- **Playwright Browser Suites (`tests/*.test.mjs`, `11` files, `70` total cases):** `68/68` full Wave 5 pipeline pass (`after-W5-B04`) plus `W5-B05-hotfix` real-GPU (`--gpu`, RTX 5060 D3D11) targeted suites (`tabletop3d 16/16`, `graybox 5/5`, `board3d 6/6`, `gameplay 6/6`, `visual 7/7`, `accessibility 5/5`, `perf 9/9`) verifying Wave 2 Ruling 8 Specimen multi-badge `0px` Range overlap + `CLS === 0.000` and projected DOM `[role="gridcell"]` `>= 44 px` Active `5×5` + `CD-WF2-08` NK-08 Assay gating (`0` failures, `0` console errors, `0` external requests; full `70/70` suite run executes externally post-followup).

---

## 7. Known Gaps & Pre-Ship Owner / Human QA Checklist

### Required Owner Sign-Offs Before Release (`--release` / Portal Sync)
1. **Owner Decision 52 — 28-Card Specimen Case Fact Review (§9 below):** All 28 cards in `data/specimens.json` intentionally carry `"ownerReviewed": false` until owner approval (`OQ-WF6-02`). Approving the §9 table in one pass flips all 28 cards to `"ownerReviewed": true`, unlocking `node tools/check-facts.mjs --release` (exit `0`).
2. **Audio Ear-Fatigue & Phone-Speaker Audition (`W4-S4-01`, `OQ-WF6-07`):** Audition the 10 stereo WAVs in `_game_pipeline/runs/hsg-word-grid/wf-7/wave-4-suites/w4-b01-audio/` and play 1–2 live rounds over phone speakers and headphones to sign off on default `musicVolume: 0.55`, `-3.5 dB` swipe ducking, `0.30 s` cedar-porch warmth, and physical legibility of the 3 non-buzzer rejections.
3. **10-Asset AI-Painted WebP Visual Sign-Off (`W3-S1-02`):** Review `_game_pipeline/runs/hsg-word-grid/wf-7/wave-3-suites/w3-b03-art-sheet/sheet.png` (and live captures in `VISUAL-REPORT.md`) to approve shipping all 10 WebPs.

### Physical-Device & Pipeline Pre-Ship Checks
4. **Physical Mobile Handset & Assistive-Tech Spot Check (`W6-S5-04`, `W6-S6-13`):** Confirm 8-way `5×5` diagonal drag comfort, Tap-Only cadence, `180°` double-tap Rotate, thermal stability, and live iOS VoiceOver / Android TalkBack / NVDA Explore-by-Touch over the permanent `pointer-events: auto` ARIA grid on real hardware.
5. **Skill-Segmented Human Playtest (`W6-S4-09`):** 5-tester cold playtest confirming casual `~30 s` Pebble pacing, `~80%` casual win rate vs. Boone, and `~35%–45%` veteran parity vs. Mercer.
6. **Idle-Machine Clerk Checks & Post-Build `WF-6` Re-Audit:** Run `python _game_pipeline/tools/wave_clerk_checks.py hsg-word-grid 5` after agents stop, then execute the empirical **WF-6 Evaluation Re-Audit** (`>= 7.5`, `0` criticals) on `pipeline/wave-5` before merging to `main` or syncing to `hot-springs-games`.

### Known Minor Limitations & Carried-Forward Notes
- **Local-Midnight Daily Dig Rollover:** Daily Dig seeds hash the player's local calendar date (`YYYY-MM-DD`), matching *Bathhouse Letters* and *Spa City Solitaire*; players in different time zones transition dates at their own local midnight.
- **Desktop Mode Drawer Rival Avatars (Resolved in Wave 5 `W5-OD-02`):** Shrunk desktop Mode Drawer avatars from `52×52px` to `44×44px` (`2b68631`), eliminating the Wave 4 nickname ellipsis cleanly on all 4 rival cards.
- **PWA Home-Screen Icons (Owner Decision 2):** `<meta name="theme-color" content="#1F3324">` is wired; full "Add to Home Screen" icon/manifest packs remain queued on the collection-wide art-workstation track.
- **Non-Blocking Code-Hygiene Polish Notes (Deferred / Out of Wave 4 Doc Scope):** Extra trailing blank line at `tests-node/dict.test.mjs:572`; `tools/check-facts.mjs:74-84` storing `stem:` lines verbatim in its Set (blocked stem words are still excluded by the packed DAWG check); `src/js/rivals.js:156-165` omitting `ruleset` in `assignDiscoveryTimestamps()` (ordering of 1–2 already-selected timestamps only; zero effect on words/scores/cancellation); adding an explicit `stepMs(600)` drain check before `QUAZ` in `tests/gameplay.test.mjs:155-160`; and an optional brief empty-state message inside `✦ Finds` on 0-word rounds.

---

## 8. V1.1 Deferred Items (`CD-WF6-08` / `W6-S1-13`)

Per locked `WF-6 CONTRACT.md` §3C.5 (`CD-WF6-08`), 100% of V1 touch, mouse, Tap-Only, keyboard (`A–Z`/`Qu`/`Tab`/`[`/`]`/Arrows/`Space`), permanent `1:1` ARIA Grid, High-Contrast Chrome, and 12-component Reduced-Motion accessibility shipped in V1, while two optional power-user features are explicitly staged for V1.1:
1. **Standard Gamepad 10-Foot UI:** D-pad/left-stick tray cursor, shoulder-button `90°` rotation (`LB`/`RB`), and controller button prompts.
2. **Custom Keyboard Key-Remapping UI:** Configurable non-alpha bindings inside `S05_RULES_AND_SETTINGS` (preserving conflict-free `A–Z` live typing).

---

## 9. Owner Decision 52 Pre-Ship Sign-Off Packet — Complete 28-Card Specimen Case Fact Review Table

All 28 cards below are transcribed verbatim from [`data/specimens.json`](data/specimens.json) (`maxNote = 34w <= 35w`, `habitatWhisper = 6..8w` with zero word-length clues, `172` unique `100%` ENABLE-valid `4..10L` trigger words, zero blocklist/3L filler). All four Wave 1 verifier corrections (`AR-TS-04` `"possibly"` hedge, `AR-OF-04` native stone & logs whisper, `AR-VH-03` Bathhouse Row 1987 NHLD subject, `AR-VH-04` Grand Promenade vs. 1890s Magnolia Promenade distinction) and both ratified `OQ-WF6-02` non-conflicted phrasings (`AR-VH-01` `"enclosed under Central Avenue in the 1880s"`, `AR-OF-02` `"Sunset Trail's high ridge on Music Mountain"`) are in place.

**One-Pass Owner Action:** Reply *"Approve all 28 Specimen cards"* (or note specific card IDs to edit) to authorize flipping `"ownerReviewed": true` on all 28 entries in `data/specimens.json` and clearing `node tools/check-facts.mjs --release`.

### Tray 1 — Geology & Quartz (`geology`, Vignette: `assets/tray-geology.webp`)

| ID · Stamp | Title | Verbatim Field Note (`word count`) | Locked `habitatWhisper` | ENABLE Trigger Words | Primary Source & URL |
|---|---|---|---|---|---|
| `AR-GQ-01`<br>`quartz-point` | **Clear Mount Ida Quartz** | Governor Winthrop Rockefeller signed Act 128 on Feb. 22, 1967, naming clear quartz Arkansas's official state mineral. Mount Ida's Ouachita veins yield some of the clearest crystals in the world. *(30w)* | *Sunlit crystal seams west toward Mount Ida* *(7w)* | `QUARTZ`, `CRYSTAL`, `SPIRE`, `SHEEN`, `GLINT`, `CLEAR`, `POINT` | [Encyclopedia of Arkansas: Official State Mineral (`hs-0129`)](https://encyclopediaofarkansas.net/entries/official-state-mineral-3138/) |
| `AR-GQ-02`<br>`novaculite-blade` | **Arkansas Novaculite** | Named from Latin for 'razor stone,' dense microcrystalline novaculite forms the valley's hard ridges. Native peoples quarried it for thousands of years, and Garland County whetstones became famous. *(28w)* | *Razor-hard ridge stone shaped by ancient hands* *(7w)* | `NOVACULITE`, `WHETSTONE`, `HONE`, `BLADE`, `WHET`, `RAZOR`, `ARROW`, `SHARP` | [Encyclopedia of Arkansas: Novaculite (`hs-0143`, `hs-0472`)](https://encyclopediaofarkansas.net/entries/novaculite-2220/) |
| `AR-GQ-03`<br>`novaculite-blade` | **Bigfork Chert & Shale** | Fractured Bigfork Chert and Stanley Shale lie folded beneath the Ouachita ridges. Rainfall seeps down through broken chert and novaculite outcrops to recharge Hot Springs' deep thermal water. *(28w)* | *Folded valley rock guiding deep rainwater* *(6w)* | `CHERT`, `SHALE`, `STRATA`, `LAYER`, `CRAG`, `FOLD` | [USGS Professional Paper 1044-C (`hs-0150`)](https://npshistory.com/publications/geology/pp/1044-C/abstract.htm) |
| `AR-GQ-04`<br>`quartz-point` | **Ouachita Crystal Veins** | After the ancient Ouachita mountain-building uplift, silica-rich fluids crystallized along deep fissures. Today, Lake Ouachita holds one of the largest quartz crystal veins in the world, marked by Geo-Float trails. *(30w)* | *Glinting silica veins beneath clear waters* *(6w)* | `VEIN`, `RIFT`, `BAND`, `FLOAT`, `SILICA`, `FISSURE` | [Wikipedia: Ouachita Mountains; Lake Ouachita](https://en.wikipedia.org/wiki/Lake_Ouachita) |
| `AR-GQ-05`<br>`druse-cluster` | **Druse & Crystal Clusters** | Cavity walls inside Ouachita sandstone and shale often bloom with druse—tiny sparkling quartz terminations coating host rock—alongside larger prismatic points hunted each October near Mount Ida. *(26w)* | *Sparkling mineral pockets along sandstone ledges* *(6w)* | `DRUSE`, `GEODE`, `PRISM`, `FACET`, `SCREE` | [Encyclopedia of Arkansas: World Championship Quartz Crystal Dig](https://encyclopediaofarkansas.net/entries/World-Championship-Quartz-Crystal-Dig-4414) |
| `AR-GQ-06`<br>`druse-cluster` | **Magnet Cove Minerals** | Just southeast of Hot Springs, the Cretaceous igneous complex at Magnet Cove yields natural magnetic lodestone, rutile, brookite, and rare-earth minerals prized by field geologists for generations. *(27w)* | *Iron-rich mineral cove southeast of town* *(6w)* | `MAGNET`, `MAGNETITE`, `RUTILE`, `LODESTONE`, `CORE`, `MINERAL` | [Wikipedia: Magnet Cove, Arkansas (`hs-0180`)](https://en.wikipedia.org/wiki/Magnet_Cove,_Arkansas) |
| `AR-GQ-07`<br>`sluice-box` | **Prospector's Sluice & Quarry** | Over 120 prehistoric novaculite quarry pits dot Arkansas's Ouachita hills, and commercial whetstone digging began by 1818. Modern rockhounds still pan and dig clear quartz at public Montgomery County mines. *(30w)* | *Red clay pits and timber sluice screens* *(7w)* | `SLUICE`, `QUARRY`, `MINE`, `MINER`, `SIEVE`, `ASSAY` | [Arkansas Archeological Survey: Arkansas Novaculite (`hs-0012`)](https://archeology.uark.edu/wp-content/uploads/2021/07/Arkansas-Novaculite.pdf) |

### Tray 2 — Thermal Springs (`springs`, Vignette: `assets/tray-springs.webp`)

| ID · Stamp | Title | Verbatim Field Note (`word count`) | Locked `habitatWhisper` | ENABLE Trigger Words | Primary Source & URL |
|---|---|---|---|---|---|
| `AR-TS-01`<br>`steam-plume` | **Forty-Seven Thermal Springs** | About 47 thermal springs emerge along Hot Springs Mountain's western slope, averaging 143°F—the hottest east of the Rockies—and releasing over 700,000 gallons of clear water each day. *(27w)* | *Steaming vents along Hot Springs Mountain's base* *(7w)* | `SPRING`, `SPRINGS`, `THERMAL`, `STEAM`, `BOIL`, `VENT` | [NPS: Maurice Historic Display Spring; USGS (`hs-0146..0148`)](https://www.nps.gov/places/maurice-historic-display-spring.htm) |
| `AR-TS-02`<br>`steam-plume` | **Four-Thousand-Year Rainwater** | The springs are non-volcanic. Tritium and carbon-14 dating show rainwater takes about 4,400 years to seep deep underground, warm through the geothermal gradient, and rise along thrust faults. *(28w)* | *Ancient rainwater warmed miles beneath the hills* *(7w)* | `RAINWATER`, `AQUIFER`, `FAULT`, `FAULTS`, `HEAT`, `DEPTH`, `SINK` | [USGS Professional Paper 1044-C (`hs-0145`, `hs-0149`); NPS FAQ](https://npshistory.com/publications/geology/pp/1044-C/abstract.htm) |
| `AR-TS-03`<br>`tufa-terrace` | **Tufa Terraces & Evaporite** | As steaming spring water reaches open air and evaporates, dissolved carbonate minerals precipitate into porous travertine called tufa. Deep parent rock gives Hot Springs' hillside tufa a drab-gray tone. *(29w)* | *Gray mineral ledges built by evaporating springs* *(7w)* | `TUFA`, `TRAVERTINE`, `SINTER`, `STONE`, `CRUST`, `LEDGE`, `ROCK` | [NPS: What is tufa? (`hs-0156`); Wikipedia: HSNP](https://www.nps.gov/hosp/learn/photosmultimedia/tufa.htm) |
| `AR-TS-04`<br>`tufa-terrace` | **Blue-Green Thermal Algae** | Where steaming springs meet daylight and air, rare blue-green algae including Phormidium treleasei thrive beside mosses; Dunbar and Hunter's 1804 expedition made possibly the first report of microorganisms in hot water. *(31w)* | *Emerald living mats beside open steaming pools* *(7w)* | `ALGAE`, `MOSS`, `FLORA`, `POOL`, `DIATOM` | [NPS: Thermophiles (`hs-0548`); EOA: Hunter-Dunbar Expedition](https://www.nps.gov/hosp/learn/thermophiles.htm) |
| `AR-TS-05`<br>`steam-plume` | **Display Spring & Thermal Cascade** | Uncovered in the 1930s behind the Maurice Bathhouse, the open-air Display Spring reveals steaming 143°F water in its natural state, while a 1982 cascade tumbles down the hillside. *(28w)* | *Open steaming pool behind Bathhouse Row* *(6w)* | `VAPOR`, `CASCADE`, `BASIN`, `GRATE`, `MIST`, `GUSH` | [NPS: Maurice Historic Display Spring (`hs-0120`); EOA: HSNP](https://www.nps.gov/places/maurice-historic-display-spring.htm) |
| `AR-TS-06`<br>`tufa-terrace` | **Free Jug Fountains & Cold Springs** | The park provides spring water free of charge at its public jug fountains—including the 1966 Administration Building fountain—while Happy Hollow and Whittington offer ozone-filtered cold springs. *(26w)* | *Steaming spouts and cold mountain drinking taps* *(7w)* | `FOUNTAIN`, `SPOUT`, `JUGS`, `PURE`, `WATER`, `POUR`, `GLASS` | [NPS: Experience the Water; Wikipedia: HSNP (`hs-0092`, `hs-0157`)](https://www.nps.gov/hosp/planyourvisit/thermal-springs.htm) |
| `AR-TS-07`<br>`steam-plume` | **Alpha & Beta Faults and Baths** | Two deep thrust faults—alpha and beta—channel heated water beneath Central Avenue and Hot Springs Mountain, feeding traditional soaking tubs and vapor cabinets across Bathhouse Row. *(25w)* | *Deep fractured channels warming traditional bath halls* *(7w)* | `BATH`, `BATHS`, `SOAK`, `TUBS`, `WARM`, `TONIC`, `TOWEL` | [NPS: Maurice Historic Display Spring (`hs-0151`, `hs-0152`); Traditional Baths](https://www.nps.gov/places/maurice-historic-display-spring.htm) |

### Tray 3 — Ouachita Forest & Trails (`forest`, Vignette: `assets/tray-forest.webp`)

| ID · Stamp | Title | Verbatim Field Note (`word count`) | Locked `habitatWhisper` | ENABLE Trigger Words | Primary Source & URL |
|---|---|---|---|---|---|
| `AR-OF-01`<br>`pine-cone` | **East-West Ouachita Ridges** | Unlike most North American ranges, the Ouachita Mountains trend east-west. Sun-drenched southern slopes grow shortleaf pine woodlands, while cooler northern slopes shelter lush oak-hickory hardwood stands. *(26w)* | *Pine-clad south ridges and shady oak hollows* *(7w)* | `PINE`, `RIDGE`, `BARK`, `PITCH`, `CANOPY` | [Encyclopedia of Arkansas: Ouachita Mountains; Wikipedia (`hs-0168`)](https://encyclopediaofarkansas.net/entries/ouachita-mountains-442/) |
| `AR-OF-02`<br>`pine-cone` | **Sunset Trail & Music Mountain** | Winding about 10 miles across West Mountain, Sugarloaf, and Stonebridge Road, the Sunset Trail is the park's longest path, climbing to Sunset Trail's high ridge on Music Mountain. *(28w)* *(OQ-WF6-02 conflict-safe)* | *Long backcountry footpath across the western summits* *(7w)* | `TRAIL`, `SUNSET`, `PEAK`, `SLOPE`, `SUMMIT` | [NPS: Sunset Trail (`hs-0160`, `hs-0161`, `hs-0162`)](https://www.nps.gov/hosp/planyourvisit/sunset-trail.htm) |
| `AR-OF-03`<br>`pine-cone` | **Old-Growth Oaks & Maple-Leaf Oak** | Over 300 acres of old-growth shortleaf pine, white oak, and blackjack oak stand inside the park, while the rare maple-leaf oak grows naturally at just four Ouachita sites worldwide. *(29w)* | *Ancient oak canopies rooted in rocky glades* *(7w)* | `OAKS`, `MAPLE`, `HICKORY`, `GROVE`, `FERN` | [Wikipedia: Hot Springs National Park; Ouachita Mountains (`hs-0170`)](https://en.wikipedia.org/wiki/Ouachita_Mountains) |
| `AR-OF-04`<br>`sluice-box` | **Rustic 1924 Trail Shelters** | Beginning in May 1924 on the ridge between North and Hot Springs mountains, workers built five rustic trail shelters from native stone and logs; three still welcome hikers today. *(29w)* | *Native stone and timber rest spots overhead* *(7w)* | `CEDAR`, `SHELTER`, `CABIN`, `TIMBER`, `LOGS` | [HMdb Marker 234366: Trail Shelters](https://www.hmdb.org/m.asp?m=234366) |
| `AR-OF-05`<br>`stone-arch` | **Gulpha Gorge & Pink Blazes** | Marked with pink blazes, the Gulpha Gorge Trail links the park's valley campground to mountain overlooks. In 1804 the Dunbar-Hunter party camped nearby along what they called Calfait Creek. *(29w)* | *Shaded creek gorge leading up the ridge* *(7w)* | `GORGE`, `CREEK`, `STREAM`, `PATH`, `GLADE`, `VALE` | [NPS: Hot Springs & North Mountain Trails (`hs-0166`); EOA (`hs-0115`)](https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm) |
| `AR-OF-06`<br>`pine-cone` | **Ouachita Lakes & Winter Eagles** | Three Ouachita River dams—Remmel (1924), Carpenter (1931), and Blakely Mountain (1948–53)—created Lakes Catherine, Hamilton, and Ouachita, where wintering bald eagles roost above clear waters and cedar brush piles. *(28w)* | *Clear dammed reservoirs beneath winter eagle perches* *(7w)* | `LAKE`, `EAGLE`, `ISLAND`, `TAILRACE` | [Wikipedia: Lake Ouachita, Hamilton, Catherine (`hs-0121..0126`, `hs-0175`)](https://en.wikipedia.org/wiki/Lake_Ouachita) |
| `AR-OF-07`<br>`pine-cone` | **Ouachita Wildlife & Clear-Water Bass** | White-tailed deer, wild turkeys, and gray foxes roam the park's ridges, while Ouachita reservoirs and Carpenter Dam's tailrace hold largemouth bass, crappie, walleye, bream, and winter rainbow trout. *(28w)* | *Forest ridges and clear brush-pile fishing coves* *(7w)* | `BASS`, `TROUT`, `BREAM`, `CRAPPIE`, `WALLEYE`, `TURKEY` | [Wikipedia: Hot Springs National Park; AGFC (`hs-0173`)](https://en.wikipedia.org/wiki/Hot_Springs_National_Park) |

### Tray 4 — Valley History (`history`, Vignette: `assets/tray-history.webp`)

| ID · Stamp | Title | Verbatim Field Note (`word count`) | Locked `habitatWhisper` | ENABLE Trigger Words | Primary Source & URL |
|---|---|---|---|---|---|
| `AR-VH-01`<br>`stone-arch` | **Hot Springs Creek Arch** | To tame valley floods and clear space for downtown streets, Hot Springs Creek was enclosed under Central Avenue in the 1880s, flowing south in stone before reaching Lake Hamilton. *(29w)* *(OQ-WF6-02 conflict-safe)* | *Buried stone waterway running beneath Central Avenue* *(7w)* | `ARCH`, `TUNNEL`, `CULVERT`, `DRAIN`, `STREET` | [NPS: History & Culture; Wikipedia: Hot Springs, AR (`hs-0117`, `hs-0159`)](https://www.nps.gov/hosp/learn/historyculture/index.htm) |
| `AR-VH-02`<br>`stone-arch` | **1832 Federal Reservation** | On April 20, 1832, President Andrew Jackson set aside four sections around the thermal springs as a federal reservation—forty years before Yellowstone—becoming the eighteenth national park in 1921. *(28w)* | *Protected federal valley predating Yellowstone by decades* *(7w)* | `RESERVE`, `PARK`, `DEED`, `TITLE`, `OATH`, `COURT`, `TREATY` | [NPS: History & Culture (`hs-0001`, `hs-0002`, `hs-0033`, `hs-0034`)](https://www.nps.gov/hosp/learn/historyculture/index.htm) |
| `AR-VH-03`<br>`stone-arch` | **Bathhouse Row Landmarks** | Eight masonry bathhouses built from 1892 to 1923 line Central Avenue's east side on leased federal land. Bathhouse Row became a National Historic Landmark District in 1987, and the Fordyce houses the park museum. *(34w)* | *Tiled domes and brick facades on Central* *(7w)* | `BATHHOUSE`, `DOME`, `CUPOLA`, `MARBLE`, `BRASS`, `PANEL` | [NPS: Bathhouse Row; Wikipedia: Bathhouse Row (`hs-0093`, `hs-0098`)](https://www.nps.gov/hosp/learn/historyculture/bathhouse-row.htm) |
| `AR-VH-04`<br>`stone-arch` | **The Grand Promenade** | Begun in the 1930s behind Bathhouse Row, the half-mile brick Grand Promenade links Reserve and Fountain streets past hillside tufa and open display springs, while Central Avenue's 1890s Magnolia Promenade fronts the bathhouses. *(33w)* | *Brick hillside walkway shaded behind the bathhouses* *(7w)* | `PROMENADE`, `MAGNOLIA`, `TERRACE`, `LAWN`, `PAVE`, `SHADE`, `ARBOR`, `CURB`, `STROLL` | [NPS: HSNP Trails; Wikipedia: Bathhouse Row (`hs-0086`, `hs-0163`)](https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm) |
| `AR-VH-05`<br>`sluice-box` | **Diamond Jo's Narrow-Gauge Rail** | Chicago trader Joseph 'Diamond Jo' Reynolds built a narrow-gauge railroad from Malvern in 1875–76, trimming the rough stagecoach ride to one hour and ushering in Hot Springs' gilded-spa boom. *(29w)* | *Iron tracks cutting the dusty Malvern stage* *(7w)* | `RAILROAD`, `TRAIN`, `STAGE`, `DEPOT`, `WAGON`, `GAUGE`, `AXLE` | [Encyclopedia of Arkansas: Hot Springs Railroad](https://encyclopediaofarkansas.net/entries/hot-springs-railroad-14157) |
| `AR-VH-06`<br>`stone-arch` | **Mountain Towers & Valley Fires** | After valley fires in 1878, 1905, and 1913 drove brick construction downtown, Hot Springs Mountain rose from an 1877 wooden lookout and 1906 steel Rix Tower to today's 1983 tower. *(30w)* | *High iron lookouts overlooking brick downtown blocks* *(7w)* | `TOWER`, `FIRE`, `HOTEL`, `BRICK`, `BELL`, `SMOKE` | [NPS: Hot Springs Mountain Tower (`hs-0071`, `hs-0099`); EOA: Fires](https://www.nps.gov/places/hot-springs-mountain-tower.htm) |
| `AR-VH-07`<br>`sluice-box` | **Dunbar-Hunter & Valley Legends** | President Jefferson sent William Dunbar and George Hunter up the Ouachita in 1804 to study the 'boiling springs,' while tales of Hernando de Soto's 1541 visit remain unproven local legend. *(30w)* *(legend labeled)* | *River journals and campfire tales of early explorers* *(8w)* | `GARLAND`, `FRONTIER`, `LEGEND`, `BOAT`, `DIARY`, `COIN`, `SCOUT` | [Encyclopedia of Arkansas: Hunter-Dunbar (`hs-0003`, `hs-0004`); Garland County (`hs-0471`)](https://encyclopediaofarkansas.net/entries/hunter-dunbar-expedition-2205/) |

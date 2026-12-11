# Quartz Scramble (`hsg-word-grid`) — Empirical Release & Quality Report

> **Build Verified:** `pipeline/wave-7` (Wave 7 `OD-W6-01`, `OQ-WF6-08..09`, 2026-12-04) · **Profile:** `hsar-web` · **Master Charter:** `WF-6 CONTRACT.md` (`CD-WF1-01..CD-WF6-14`, `ERR-01..ERR-10`) · **Ratified Owner Decisions:** `OQ-WF6-01..09`, `OD-W1-01`, `OD-W2-01`, `OD-W4-01..03`, `OD-W5-01..03`, `OD-W6-01`

---

## 1. What Was Built

**Quartz Scramble** (`hsg-word-grid`, portal slug `word-grid`) is an original, zero-network timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas, built for the MIT-licensed **Hot Springs Games** collection.

- **Self-Contained Delivery & Cold-Boot Hygiene (`OD-W6-01`, `W6-S6-02`, `W6-S6-04`, `W6-S6-05`, `W6-S6-07`):** Ships as one single-file `index.html` (`2,229.70 KB` / `2,283,211 B` raw · `830.06 KB` / `849,981 B` level-9 gzip under the ratified `OD-W6-01` `2,400 / 950 KB` budget, bundling tree-shaken MIT Three.js r186 in `src/js/three-lib.js` [`535.11 KB`, `44` exports] plus all `10` smooth Blender 5.2.3 LTS hero meshes in pure-ESM `src/js/pieces-mesh.js` [`453.87 KB` raw / `183.79 KB` gzip, `13,440` total tris]), `28` local WebP assets (`10` painted backdrops/portraits/vignettes in `assets/` [`144.13 KB` total, `77.93 KB` boot] + `18` Cycles-baked seamless PBR material maps in `assets/pbr/` [`232.41 KB`] = `376.53 KB` total vs. `2,500 KB` `OD-W6-01` cap, plus `3` Cycles alpha prop sprites [`19.5 KB`] for 2.5D fallback), classic-script `file://` mirrors (`assets/art-data.js` [`503.45 KB`], `assets/meshes-data.js` [`453.86 KB`]), and one SIL OFL 1.1 heading font stylesheet (`vendor/font-heading.css`, `22.88 KB`). Build-only Three.js sources (`2.12 MB`) were moved out of deployable `vendor/` into `tools/vendor/three/` (shrinking `vendor/` from `2,149.9 KB` to `28.34 KB`, guarded against `> 10 KB` unreferenced `.js` files in `tools/check-pipeline.mjs`, now chained directly inside `npm run build`). Deferred post-paint 3D scene construction (`W6-S6-05`) cuts cold desktop `DOMContentLoaded` from `2,793 ms` to **`100 ms`** (`loadMsToHooks` `2,862 ms -> 144 ms`; mobile DCL `400 ms -> 93 ms`). Zero external URLs, zero `fetch()` calls, zero binary audio (`0 B`), `<meta name="description">` wired, `*.webp`/`*.woff2` marked binary in `.gitattributes`, and full `1:1` `file://` PBR parity.
- **Smooth Blender 5.2 Hero Tabletop, Cycles PBR, HalfFloat HDR & Instanced Draw Pipeline (`W7-B01`, `W7-B02`, `OD-W6-01`):**
  - **Primary Real-GPU WebGL 3D Tabletop (`src/js/board3d.js`):** Full-bleed desktop split-pane Ouachita oiled cedar workbench with angled camera (`58°` desktop / `74°` mobile), `10` smooth watertight **Blender 5.2.3 LTS** sculpted meshes (`13,440` total tris), `18` Cycles-baked seamless PBR maps (albedo/normal/ORM for cedar, antique brass, Ouachita shale, oiled desk, saddle leather, compass dial, and field journal cover), offline CPU-synthesized `HalfFloatType` HDR `CubeUVReflectionMapping` studio probe (`> 4.0` peak luminance, `0` WebGL/D3D11/HLSL warnings), physical IOR `1.544` clear quartz & `1.52` optical loupe lens (`0.00%` amethyst, glare-free matte top crowns), isolated upright Daily lid nameplate, and **instanced rendering cutting `5×5` draw calls from `261–296` down to `70` (Desktop Ultra) / `45` (Mobile High)** (`<= 90`) with **`0` per-drag / per-Assay GPU allocations**.
  - **Elevated Readability & Rotation Polish (`W7-B02`):** Upper inter-cube bevel trace conduits (`nodePadTopOffset -0.068`, `sheathTopOffset -0.074`, `coreTopOffset -0.064`, seated cleanly beneath the 5×5 bevel shoulder so Cell 13's `#FFFFFF/#2B2A27` WCAG focus ring is never occluded), composite `bridge_3x_head` highlight, crown-level Relaxed Glint brackets, post-settle frosted side-wall muting (`<= 1.35:1` preserving 6-face tumble letters), 180° underline × Vein pill separation, `45°` mobile `s(theta)` scale compensation + `#1F3324` portrait feathering, Desktop Assay 3D props preserved down to `aspect >= 1.08`, constrained tumble scatter & socket-settle `vein_collar` gating, 2-digit Assay End-Diamonds + outgoing carets, and 3 Cycles alpha WebP prop sprites (`19.5 KB`) upgrading the angled 2.5D fallback (`src/js/render.js`).
  - **4-Way Visual Quality Tiers (`Auto / Ultra / High / 2.5D`, `OD-W5-02`, `W6-P-N06`):** Persisted in `hsg_word_grid_save_v1` (`settings.graphicsQuality`, default `'auto'`) with plain-language workbench readouts (`Active: Ultra 3D Workbench` / `High 3D Workbench` / `Classic 2.5D Tabletop`) in both `S05` Settings and `S08` Pause → Options plus `?quality=ultra|high|25d` URL query override and live hot-switching preserving active/paused rounds, `0`-leak Pause Veils, and `1:1` ARIA parity.
- **Dictionary, Derived Cubes, Difficulty-Linked Orientations & Calibrated Rivals (`W7-B03`, `OD-W4-03`, `W6-S3-02..03`):**
  - `172,443` `3..25`-letter ENABLE words (`281` blocklisted words removed, `4,268` `16..25L` words preserved) tagged with 3-bit SCOWL common-word tiers (`38,862` `SCOWL-35`, `60,525` `SCOWL-50`) in front-coded raw-deflated `data/dict.b64.txt` (`348.06 KB`).
  - Role-stratified `16`-cube (`4×4`, `1` `Qu`) and `25`-cube (`5×5`, `2` `Qu`) sets derived from `17,277` `4..7L` `SCOWL-35 ∩ ENABLE` words with zero commercial dice tables (`CD-WF1-14`) and `OD-W4-03` difficulty-linked `Auto / Aligned / Random` cube letter orientations (`Auto`: `Aligned` in Relaxed & Boone; `Random` `0/90/180/270°` in Timed Solo, Daily Dig, and Tiers 2–4 Rivals with engraved orientation base-lines strictly on ambiguous letters).
  - **Daily Dig Path & Clock Integrity (`W6-S3-02`):** Persists sanitized `claimedPaths: Array<{ word, path }>` in `dailyInProgress` (backward-compatible with legacy `foundWords`), replays exact traced `1×` vs Vein paths on reload/stale-day finalize, and distinguishes manual Pause from unpaused `visibilitychange`/`pagehide` unload so offline wall-clock time is honestly deducted.
  - **Duration-Scaled AI Rival Bounds (`W6-S3-03`):** Scales `maxBound` proportionally across `120s/180s/300s` (`0.86× / 1.0× / 1.35×`) with grid-calibrated `captureByGrid`, cutting ceiling saturation from `48%–88%` down to **`1.33%–12.67%` (`< 20%`)** across all `24` `(4×4/5×5 × 120s/180s/300s × 4-tier)` cells with `<= 4.0 pp` human win-rate drift.
- **12-Screen UI, First-Session Clarity & Input Polish (`W7-B04`, `W6-P-N01..06`, `W6-S2-01..11`, `W6-S5-03..12`):**
  - Frame-1 `Ouachita Quartz · Hot Springs, Garland County, AR` title badge (`OQ-WF6-08`), Visit-1 4s idle 3D Ghost-Trace demo ribbon, state-aware docked `#assay-next-dig` above `#assay-replay-bar` honoring direct `S07` Rival launch (`CD-WF6-07`), `120`-row `Show All` Assay pagination, Near-Miss Rank Bridge callout, exact `1×` claimed Assay path illumination (`W6-P-N04`), Claimed vs. dashed Novaculite Rose Buried Specimen rows + `0`-row empty state + compact Title `?` How-to-Play button, `#rpanel-howto` tray-scaled Assay Rank copy + live `#hud-rank-delta.is-promoted` pulse (`W6-S2-11`), Act-2 Midway `quartz_seam`/50% gleam + `~25s` Rotate nudge + Frame-1 Vein Gleam, Practice Daily Pause gating (`W6-P-N03`), single rail `#btn-pause-resume-rail` CTA + compass-clearing Pause badge + unmasked mobile 3D cedar lid (`W6-S5-03`), `650/180 ms` S09 expiry dwell + Rival Pip DOM pulse + non-interactive `role="status"` `#btn-rival-pip`, bare `A–Z` tumble skip-and-type (`0 ms` lockout) + `>= 360 ms` late-settle pointer pass-through (`W6-S5-12`), dynamic `20/30/45s` Last-Light ARIA announcements, centered Acts 1–2 Timer (`CLS === 0.000`), WebKit `--pct` teal slider fills, live OS `prefers-reduced-motion` 3D sync, and lower thumb-arc portrait `#hud-deck` anchoring.
- **0 KB Procedural WebAudio (`W7-B05`, `src/js/audio.js`):** *Porch-and-Sluice Folk-Glass* in strict 2-sharp D-Major / B-Aeolian / A-Mixolydian lockstep (`0` `G#` anywhere), 6 adaptive music states, 4 band-limited ambience beds (`0%` active water), 24 cues, `-2.79/-2.50 dB` pre-limiter headroom trim (`W6-S6-06`: default live Holloway rapid 4-claim showdown peak `0.5293–0.5772 <= 0.72`, offline full-volume worst `0.7117 < 0.92`, `0` clipped samples), tumble Vein chime synced to `max(landingTimestampsMs) + 60 ms` + `audio.cancelTumble(25)` cedar-settle click on skip (`W6-S5-04`), and `-18 dB` 3 ms pick transient + 210/480 Hz wood-body warmth across all 5 folk strings (`W6-S5-06`).

---

## 2. Acceptance Criteria & Five-Principles Status (`PRD.md` & `WF-6 CONTRACT.md`)

| Area / Principle | Status | Empirical Evidence |
|---|---|---|
| **Vision (`G11-P01`)** | **Met** *(art/mesh & 28-card owner sign-off pending)* | Clear Mount Ida quartz (`Act 128 of Feb. 22, 1967`), `0.00%` purple amethyst across all 28 WebPs & 10 smooth Blender meshes, `OQ-WF6-08` Garland County title badge enforced by `tools/check-facts.mjs` UI locality audit, strict Temporal Partition (`CD-WF1-02`), Non-Oracle Trace Preview (`CD-WF5-02`), 4 fictional adults (`OQ-WF6-04`), crisp `200px` shelf separation (`VISUAL-REPORT.md`). |
| **Agency (`G11-P02`)** | **Met** *(cold human playtest pending)* | `<= 2`-click launch (`Quick Dig 4×4` & `5×5`), bare `A–Z` tumble skip-and-type (`0 ms` lockout), direct `S03`/`Next-Dig` AI Rivals launch (`CD-WF6-07`), honest Practice Daily Pause gating, reversible `S10<->S11`, symmetrical `300 ms` `0:00.0` guard & `<= 360 ms` Replay (`tests/{gameplay,lifecycle}.test.mjs`). |
| **Game Feel (`G11-P03`)** | **Met** *(ear audition & physical handset check pending)* | `0 ms` lockout, `0px` active shake, `RC-01 <= ±1.5px`, tumble Vein chime synced to `max(landing)+60ms`, default live showdown peak `0.5293–0.5772 <= 0.72` / full `1.00/1.00` `0.7117 < 0.92`, `0` clipped samples, upper-bevel conduits preserving Cell 13 focus ring, `5×5` draw calls `70/45 <= 90`, `0.18–0.34 ms` steady `taskMs`, `100 ms` cold desktop DCL (`tests/{perf,board3d,tabletop3d,audio,accessibility}.test.mjs`). |
| **Systems (`G11-P04`)** | **Met** *(`W6-S3-01` Option A/B & `W6-S5-13` human playtest staged for owner)* | `100%` `ref-solver.mjs` parity (`240` boards, `50,712` checks), `10,000`-seed M4 + `24`-cell Rival duration calibration PASS (`1.3%–12.7% < 20%` saturation, `<= 4.0 pp` drift), path-exact Daily reload & `1×` Assay replay, `172` ENABLE Specimen triggers (`>= 2%` all 28 cards), `54` `stem:` + `99` exact blocklist audit (`tests-node/{dict,rules,save,input}.test.mjs`). |
| **Discovery (`G11-P05`)** | **Met** *(Owner Decision 52 28-card flip pending)* | Visit-1 3D Ghost-Trace, `NK-01..NK-08`, Claimed vs. Buried Specimen differentiation, 28-card Specimen Case with 8 inline SVG stamps (`<= 4 KB`), zero word-length clues (`CD-WF2-11`), state-aware Next-Dig + Near-Miss callout, collapsible Field Record, offline spoiler-free Daily Share (`tests-node/specimen-main.test.mjs`, `tests/{gameplay,visual}.test.mjs`). |
| **Offline, Storage & Zero-Network (`hsar-web`)** | **Met** | `0` external URLs, `0` `fetch()` calls, `1:1` `file://` WebGL PBR parity (`10/10` painted + `18/18` PBR WebPs, `10/10` smooth meshes, HalfFloat HDR, Arvo 700, `CLS === 0.000`), `<meta name="description">`, `SecurityError` stateless fallback, Owner Decision 1 `schemaVersion > 1` pre-write lock (`tests/{lifecycle,fonts,visual,perf,tabletop3d}.test.mjs`). |
| **76 Closed Doors (`CD-WF1-01..CD-WF6-14`)** | **Met (`0` violations)** | Enforced by `tools/check-pipeline.mjs --static` (chained in `npm run build`, including `vendor/` `> 10 KB` dead-JS guard), `tools/check-facts.mjs` (`99` exact + `54` `stem:` + `2` UI copy files), `tools/build-art.mjs --audit`, `191/191` Node unit tests across `12` suites, and Wave 7 real-GPU + software-GL fallback + `file://` Playwright suites (`0` WebGL/D3D11/HLSL warnings). |

---

## 3. M4 Monte Carlo Calibration, Reference Solver Parity & Rival Duration Scaling

Measured on `pipeline/wave-7` (`38c3125`, untouched by `W7-B04..B06`) via `node tools/ref-solver.mjs --seeds 120` and `node tools/calibrate-cubes.mjs --seeds 10000 --matches 500` (`13,967.3 ms` total runtime):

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
| Sync DAWG DFS Average Solve Time | **0.116 ms** | **0.276 ms** | `< 1.500 ms` | PASS |
| Natural Un-Gated Specimen Incidence | **53.00%** | **74.76%** | `40.0%–55.0%` (`4×4`) | PASS |
| Min Per-Card Appearance Rate (all 28 cards) | **2.29%** (`AR-VH-04`) | **3.50%** (`AR-GQ-02`) | `>= 2.00%` all 28 | PASS |
| Max Per-Card Appearance Rate | **3.57%** (`AR-GQ-05`) | **8.87%** (`AR-TS-03`) | balanced | PASS |

> **Owner Choice Staged (`W6-S3-01`):** Re-deriving `5×5` with `maxCopiesPerCube <= 2` (`25/25` unique cubes) clears 100% of `W6-S3-01` and `CD-WF6-05` gates simultaneously (`5.7%` rerolls, `16.36%` plural-S, `20.6%` top word, `2.93%` minCard). On `4×4` (`96` faces), however, combining `maxCopiesPerCube <= 2` + `plural-S < 18%` (`S <= 6`) conflicts mathematically with `CD-WF6-05` (`< 10%` rerolls & `>= 2%/card`: controlled ablation reaches `14.3%–14.8%` rerolls at `100%` solvability and `1.57%–1.97%` on 4 borderline cards). Per `WAVE-STANDARDS.md` §1–§3, `data/cubes.json` remains intact pending Owner Option A vs. Option B (§7 #2).

### AI Rival Duration & Grid Calibration (`W6-S3-03`, `500` Matches/Cell across `120s / 180s / 300s`, `4×4` & `5×5`)

| Tier · Rival | `4×4` `120s / 180s / 300s` Sim Win % | `5×5` `120s / 180s / 300s` Sim Win % | Ceiling Saturation (`24` Cells) | Max Win-Rate Drift | Unauthorized Raw-ENABLE |
|---|---:|---:|---:|---:|---:|
| **1 · Caleb "Creekside" Boone** | `100.0% / 99.6% / 99.3%` | `98.7% / 99.6% / 100.0%` | **`1.33%–12.67%`** (`< 20%` cap) | **`<= 4.0 pp`** (`<= 18 pp` cap) | **0** |
| **2 · Nora Holloway** | `74.3% / 76.2% / 76.7%` | `85.7% / 84.2% / 87.0%` | **`< 20%`** (down from `48%–88%`) | **`<= 2.8 pp`** | **0** |
| **3 · Dr. Evelyn Vance** | `21.7% / 20.6% / 20.3%` | `31.7% / 30.0% / 26.0%` | **`< 20%`** | **`<= 4.0 pp`** | **0** |
| **4 · Arthur "Old Seam" Mercer** | `2.3% / 1.4% / 1.0%` | `2.3% / 1.2% / 0.7%` | **`< 20%`** (`5×5` words `35.9 -> 48.9 -> 65.0`) | **`<= 1.6 pp`** | **0** |

### Deterministic Sampling Guarantees
- **Daily Dig (`30` consecutive local dates, `2026-12-01..2026-12-30`):** `100.00%` gate pass, `100.00%` `>= 1` Specimen, `100.00%` Official/Pure-Classic board parity, `30/30` distinct trays.
- **Visit-1 (`completedRounds === 0`, `500` `4×4` seeds):** `100.00%` gate pass, `100.00%` `>= 1` Specimen.
- **Solo / Relaxed Anti-Drought (`consecutiveZeroSpecimenRounds >= 2`, `500` `4×4` seeds):** `100.00%` gate pass, `100.00%` `>= 1` Specimen.

---

## 4. Wave 7 Smooth Blender 5.2 Pipeline, Cycles PBR, Bundle Sizes, Deferred Cold Boot, Performance, VRAM & `file://` Parity

### Blender 5.2.3 LTS Smooth Hero Mesh Inventory (`art-src/blender/pieces.py` -> `src/js/pieces-mesh.js` + `assets/meshes-data.js`)

Built via `npm run build:meshes` (`W7-B01`) and verified watertight (`non_manifold == 0`, `z >= -0.0005`, BVH vertex-color crevice AO, `0.00%` amethyst, low-key Veil lumas `< 110`) via headless Cycles OptiX renders and `tests-node/meshes.test.mjs`:

| Piece (`MESHES[name]`) | Wave 7 Smooth Tris | Role & Craft Detail |
|---|---:|---|
| `quartz_cube` | **320** | Multi-segment smooth-beveled clear Mount Ida quartz cube (IOR `1.544`), crown-only planar UVs (`[-0.415..+0.415]`), 5-face tumble `fg` ranges, frosted settled side walls |
| `vein_collar` | **320** | Sculpted `#174A54` octagonal bezel + 4 flush clear-quartz corner diamond pips strictly outside 72% glyph safe zone (deferred until socket settle) |
| `sluice_tray` | **1,108** | Smooth beveled mitered cedar moulding, pocket floor, 4 felt-tipped brass corner feet (`0.03u` contact lift) |
| `sluice_hardware` | **2,668** | 4 beveled brass L-brackets, 8 slotted screws, 2 fluted E/W lid tracks + stops, smooth 8-point North compass medallion, South escutcheon + 4 rivets |
| `riffle_bar` | **44** | Chamfered-crown cedar divider bar with angled pocket-funnel lips & wall-mortise tenons (instanced) |
| `sluice_lid` | **1,712** | 7 tongue-and-groove beveled cedar slats over 100%-opaque deck, burnished compass medallion, isolated upright Daily nameplate, riveted arched handle |
| `quartz_cluster` | **2,540** | Terraced dark Ouachita shale matrix hosting 11 smooth hexagonal clear-quartz spires w/ `r`/`z` chisel tips (`0.00%` amethyst) |
| `brass_loupe` | **2,964** | Smooth folding brushed-brass swing casing, slotted hinge knuckle, knurled optical barrel, IOR `1.52` biconvex optical glass lens, lanyard ring |
| `field_journal` | **1,740** | Overhanging beveled saddle-leather covers, 3-ribbed curved spine, fanned page leaves, brass corners, clasp, teal ribbon, hexagonal cedar pencil |
| `crystal_mote` | **24** | Double-terminated hexagonal clear-quartz shard (`32`-instance pooled claim burst `InstancedMesh`) |
| **Total (`10` Pieces)** | **13,440** | **`464,763 B` (`453.87 KB`) raw / `188,198 B` (`183.79 KB`) level-9 gzip** *(mirrored in `assets/meshes-data.js` `453.86 KB`)* |

### Visual Quality Tiers (`OD-W5-02`, `W6-P-N06`, `src/js/{config,storage,board3d,main,ui}.js`)

| Tier | Auto Selection Rule | Shadow Map | Anisotropy | DPR Cap | HDR CubeUV Probe & PBR Maps | UI Status Label |
|---|---|---:|---:|---:|---|---|
| **Ultra (`ultra`)** | Desktop hardware GPU (`>= 768px`, non-coarse) | `2048 px` PCF | `16×` | `2.0` | HalfFloat HDR (`>4.0` peak, `quartz_top <= 0.10`) · 18 Cycles PBR maps ON · Full `vein_collar` | `Active: Ultra 3D Workbench` |
| **High (`high`)** | Mobile / tablet hardware GPU (`< 768px` or coarse) | `1024 px` PCF | `8×` | `1.5` | HalfFloat HDR (`0.58×`) · Cycles albedo/ORM · Simple `vein_collar` | `Active: High 3D Workbench` |
| **2.5D (`25d`)** | Software GL, `?gl=0`, WebGL unavailable, or slow-frame watchdog | Angled 2.5D Canvas | — | `2.0` | Projected `topTaper = 0.88` angled quartz + 3 Cycles alpha WebP prop sprites (`19.5 KB`) | `Active: Classic 2.5D Tabletop` |

### Bundle Sizes, Cold Boot (`W6-S6-05`), Draw Calls, Performance, VRAM & `file://` Measurements

Measured directly on `pipeline/wave-7` (`W7-B06`, `1356878`) via `tools/check-pipeline.mjs --static`, `run-probe.mjs --generic --only generic-first-load` (`w7-b06-boot-before` vs `w7-b06-boot-after`), `tests/perf.test.mjs` (`--gpu` ANGLE NVIDIA GeForce RTX 5060 D3D11 + software-GL fallback), `tests/board3d.test.mjs`, and `tests/tabletop3d.test.mjs`:

| Budget / Metric | Measured (`pipeline/wave-7`) | Ceiling / Target | Headroom / Status |
|---|---:|---:|---|
| `index.html` Raw (`OD-W6-01`, Three.js r186 + 10 smooth meshes) | **`2,229.70 KB`** (`2,283,211 B`) | `2,400.00 KB` (`2,457,600 B`) | **`+170.30 KB`** PASS |
| `index.html` Gzip level-9 (`OD-W6-01`) | **`830.06 KB`** (`849,981 B`) | `950.00 KB` (`972,800 B`) | **`+119.94 KB`** PASS |
| Deployable `vendor/` Directory (`W6-S6-02`) | **`28.34 KB`** (`29,018 B`, `3` files) | `0` unreferenced `.js > 10 KB` | **`-2,120.89 KB`** vs Wave 6 PASS |
| `src/js/pieces-mesh.js` (`10` smooth Blender 5.2 meshes, `13,440` tris) | **`453.87 KB`** raw / **`183.79 KB`** gzip | `<= 650 / 260 KB` | PASS *(+ `assets/meshes-data.js` `453.86 KB`)* |
| `src/js/three-lib.js` (tree-shaken MIT Three.js r186, `44` exports) | **`535.11 KB`** raw / **`134.82 KB`** gzip | `<= 600 KB` | **`+64.89 KB`** PASS |
| `data/dict.b64.txt` (`3..25L` 3-bit SCOWL DAWG) | **`348.06 KB`** (`356,416 B`) | `385.00 KB` (`394,240 B`) | **`+36.94 KB`** PASS |
| `vendor/font-heading.css` (Arvo Bold 700, `0` `.woff2` in `vendor/`) | **`22.88 KB`** (`23,429 B`) | `38.00 KB` (`38,912 B`) | **`+15.12 KB`** PASS |
| WebP Assets (`10` painted `144.13 KB` + `18` Cycles PBR `232.41 KB`) | **`376.53 KB`** (`77.93 KB` boot) | `<= 2,500.00 KB` (`OD-W6-01`) | **`+2,123.47 KB`** PASS *(+ `assets/art-data.js` `503.45 KB`)* |
| Binary Audio Assets / `https://` URLs / `fetch()` Calls | **`0 B` / `0` / `0`** | `0` / `0` / `0` | Exact PASS |
| **Cold Boot `DOMContentLoaded` (`generic-first-load`, `W6-S6-05`)** | **Desktop `100 ms`** *(was `2,793 ms`, `-96.4%`)* · **Mobile `93 ms`** *(was `400 ms`, `-76.8%`)* | `<= 300 ms` | **`3.0×` PASS** (`loadMsToHooks`: `144 ms` D / `159 ms` M; `perf.test.mjs` reload DCL `38–47 ms`) |
| 1× Unthrottled DAWG Unpack (Desktop / Mobile) | **`24.6–31.1 ms`** (`27.1–27.6 ms` `file://`) | `<= 180.0 ms` | PASS |
| 4× CPU-Throttled DAWG Unpack (`OQ-WF6-06`) | **`140.2–141.0 ms`** (GPU) · **`148.1–152.9 ms`** (fallback) | `<= 450.0 ms` | `> 2.9×` PASS |
| 50-Board Sync DFS Solve Avg (`4×4` / `5×5`) | **`0.151 ms` / `0.328 ms`** | `<= 1.50 ms` | `> 4.5×` PASS |
| `5×5` WebGL Draw Calls & Active Geometries (`W6-S1-03`) | **`70` calls / `40` geos** (D Ultra) · **`45` calls / `31` geos** (M High) | `<= 90` draw calls | PASS *(down from `261–296`; `0` per-drag allocs)* |
| Real-GPU **Ultra 3D** Steady / Peak `5×5` `taskMs` (`perf.test.mjs`) | **`0.28–0.29 / 1.35–2.18 ms`** (D) · **`0.19–0.21 / 1.30–1.97 ms`** (M) | `<= 4.00 / 8.00 ms` | `> 3.6×` PASS (`60.3–61.4 fps`) |
| Angled 2.5D Fallback Steady / Peak `5×5` `taskMs` | **`0.15–0.26 / 2.41–3.25 ms`** (D) · **`0.22–0.23 / 2.38–3.46 ms`** (M) | `<= 4.00 / 8.00 ms` | `> 2.3×` PASS (`60.4–61.2 fps`) |
| Idle rAF Sleep (`S02`/`S07`/One-Shot/`S08`/`S11`) | **`0/0/0/0` ticks**, `rafArmed === false` | `0 Hz` | Exact PASS |
| `ctx.shadowBlur` Calls & WebGL/D3D11/HLSL Warnings | **`0` / `0`** | `0` / `0` | Exact PASS |
| Real-GPU **Ultra 3D** Canvas/Atlas VRAM — Active `4×4` / `5×5` | **`1.985 / 1.966 MiB`** atlas · **`4.915 / 4.896 MiB`** (D) · **`4.010 MiB`** (M Ultra) | `<= 2.0 / 8.0 MiB` (`<= 48/32 MiB` GPU total) | PASS *(High M `4×4/5×5`: `1.563/1.531 MiB` atlas, `2.713/2.681 MiB` total)* |
| `file://` Delivery (Real-GPU Ultra/High 3D & `?gl=0` 2.5D) | **`10/10` painted + `18/18` PBR WebPs, `10/10` smooth meshes, HDR `envMap=true`, Arvo 700, `CLS=0.000`, `0` fetch/CORS/taint** | `0` errors | PASS (`perf` & `tabletop3d` `file://` verified) |

> **Idle-Machine Timing Caveat (`WAVE-STANDARDS.md` §6):** Final release-grade full-suite and idle-machine frame-rate verification runs externally via the post-wave clerk check (`python _game_pipeline/tools/wave_clerk_checks.py hsg-word-grid 7`) after all wave agents stop.

---

## 5. Audio Synthesis, Full-Volume & WAV Preview Measurements (`W7-B05`)

Per `WAVE-STANDARDS.md` §7, **`window.__game.audioRender()` routes every cue, ambience bed, music state, and simultaneous mix through the exact shared post-volume, post-limiter live DSP chain** (`musicBus 0.28` + `ambienceBus 0.14` + `sfxGameplayBus 0.62` + `sfxUiBus 0.48` + `0.30 s` open-air porch Convolver -> `masterSummer 0.72` -> `45 Hz` HPF -> `-1.5 dB @ 3.6 kHz` presence shelf -> `DynamicsCompressor [-3 dBFS, 20:1, 1ms/80ms]` -> `WaveShaperNode [oversample="2x", ±0.86 tanh, 1:1 <= 0.78]`). In Wave 7 (`W7-B05`), pre-limiter cue/ambience gains were trimmed `-2.79 / -2.50 dB` (`W6-S6-06`), tumble Vein chimes were anchored to `max(landingTimestampsMs) + 60 ms` with `audio.cancelTumble(25)` clean settle on skip (`W6-S5-04`), and all 5 folk stringed voices gained a restrained `-18 dB` 3 ms bandpass pick transient plus 210/480 Hz cedar-body warmth (`W6-S5-06`).

### Wave 7 Headroom & Full-Volume Verification (`W7-B05`, `0f124cf`)
- **Live Chromium Rapid 4-Claim Holloway Showdown (`tests/audio.test.mjs`, default `sfx 0.85 / music 0.55`):**
  - Output peak trimmed from **`0.811–0.822`** down to **`0.5293–0.5772`** (strictly inside the `<= 0.72` linear compressor knee; **`0` clipped samples**).
- **Offline Full-Volume Probe (`full-volume.mjs`, `wf-7/wave-7-suites/w7-b05-fullvol/`):**
  - Default levels (`0.85 / 0.55`): worst stacked mix peak = **`0.5995`** (`<= 0.72` linear knee, `0` clipped samples).
  - Full maximum volume (`1.00 / 1.00`): worst stacked mix peak = **`0.7117`** (margin **`-0.2083`** below `0.92` `ERR-07` target and **`-0.2383`** below `0.95` HSAR clipping gate, `0` clipped samples).
- **Owner-Audition WAV Previews:** Updated Wave 7 stereo WAV renders covering the folk-string wood-body/pick warmth and trimmed mix headroom are staged in `_game_pipeline/runs/hsg-word-grid/wf-7/wave-7-suites/w7-b05-audio/` alongside the baseline 10-track Wave 4 set in `_game_pipeline/runs/hsg-word-grid/wf-7/wave-4-suites/w4-b01-audio/`.

---

## 6. Test Suite Summary

Full suite details, coverage matrix, and mutation break-guard logs live in [`TEST-CAMPAIGN.md`](TEST-CAMPAIGN.md) and `_game_pipeline/runs/hsg-word-grid/wf-7/batch-W7-B01..B06-report.json`:
- **Node Unit Suites (`npm run test:node`):** **`191/191` PASS** across `12` files (`save`, `dict`, `rules`, `render`, `input`, `ui`, `specimen-main`, `audio`, `fonts`, `art`, `board3d`, `meshes`).
- **Static & Fact Gates:**
  - `npm run check:facts` PASS (`28` cards, `4` trays, `172` ENABLE words, `maxNote=34w`, `stamps=8/8`, `blocklist=99exact+54stems`, `uiFiles=2`, `unreviewed=28`); `node tools/check-facts.mjs --release` exits `1` citing `28/28` unreviewed cards until Owner Decision 52 sign-off (Ruling 28).
  - `npm run build` chains `node shared/tools/inline.mjs . && node tools/check-pipeline.mjs --static` PASS (`index=2,229.7 KB raw / 830.1 KB gzip`, `dict=348.1 KB`, `manifestFiles=10`, `stage2Suites=4`, `0` unreferenced `.js > 10 KB` in `vendor/`).
- **Playwright Browser Suites (`tests/*.test.mjs`, `91` runs across `11` files):** Verified across real RTX 5060 GPU (`--gpu`), software-GL fallback, and `--file-url` offline delivery in Wave 7 batches `W7-B01..B07-hotfix` (`0` failures, `0` console errors, `0` WebGL/D3D11/HLSL warnings, `0` external requests; full post-wave suite runs externally outside the sandbox).

---

## 7. Known Gaps & Pre-Ship Owner / Human QA Checklist

### Required Owner Sign-Offs Before Release (`--release` / Portal Sync)
1. **Owner Decision 52 — 28-Card Specimen Case Fact Review (§9 below):** All 28 cards in `data/specimens.json` intentionally remain `"ownerReviewed": false` per Ruling 28 until explicit owner approval (`OQ-WF6-02`). Approving the §9 table in one pass authorizes flipping all 28 cards to `"ownerReviewed": true`, unlocking `node tools/check-facts.mjs --release` (exit `0`).
2. **4×4 vs. 5×5 Cube Re-Derivation Gate Conflict (`W6-S3-01` — Owner Decision Required):** Choose between:
   - **Option A (Recommended):** Raise 4×4 `M4_THRESHOLDS.maxRerollRate` from `10%` to `16%` (still `100.00%` solvable `<= 32` nonces at `0.111 ms` avg DFS, keeping 5×5 `< 10%`) AND either lower 4×4 `minPerCardRate` from `2.0%` to `1.5%` (keeping 5×5 `>= 2.0%`) or add 1–2 authentic ENABLE trigger words to the 4 borderline cards (`AR-OF-07`, `AR-VH-01`, `AR-OF-04`, `AR-OF-02`), unlocking `maxCopiesPerCube <= 2` and `plural-S < 18%` on both grids.
   - **Option B:** Re-derive `5×5` immediately (`25/25` unique cubes, `maxCopiesPerCube = 2`, clearing every `CD-WF6-05` gate) while leaving `4×4` unchanged until Option A is ratified.
3. **Audio Ear-Fatigue & 100%-Volume Audition (`W6-S6-06`, `W6-S5-06`, `OQ-WF6-07`):** Audition the updated Wave 7 stereo WAV previews in `_game_pipeline/runs/hsg-word-grid/wf-7/wave-7-suites/w7-b05-audio/` and play 1–2 live rounds over phone speakers and headphones (including 100%/100% volume) to sign off on the `-2.79/-2.50 dB` headroom trim, folk-string pick/wood-body warmth, tumble Vein chime timing, and non-buzzer rejection clarity.
4. **Painted WebP, Cycles PBR & Smooth Blender 5.2 Visual Sign-Off (`W3-S1-02`, `OD-W5-03`, `OD-W6-01`):** Review `_game_pipeline/runs/hsg-word-grid/wf-7/wave-3-suites/w3-b03-art-sheet/sheet.png`, `_game_pipeline/runs/hsg-word-grid/wf-7/wave-7-suites/w7-b01-cycles/sheet.png`, and the live Wave 7 smooth-mesh PBR captures (`VISUAL-REPORT.md` §4–§5) to approve shipping all 28 WebPs and 10 smooth Blender 5.2 meshes.

### Physical-Device, Human Playtest & Pipeline Pre-Ship Checks
5. **Skill-Segmented 5-Tester Aligned-vs-Random Human Playtest (`W6-S5-13` — Blocked `needs_owner` Pending Human WPM Data):**
   - **Why `RIVALS` & `ASSAY_RANK_SCALE_K` Were Kept Untouched in Wave 7:** Automated Monte Carlo bots do not experience human visual rotation friction (`0°/90°/180°/270°`), and guess-tuning `RIVALS` or `ASSAY_RANK_SCALE_K` without real human WPM measurements would risk over- or under-correcting live difficulty. Note that under `OD-W4-03` `Auto` orientation, **Relaxed** and **Tier 1 Boone** already default to upright **`Aligned`** letters, while **Timed Solo (`4×4` & `5×5`)**, **Daily Dig**, and **Tiers 2–4 Rivals (`Holloway`, `Vance`, `Mercer`)** default to seeded **`Random`** orientations with engraved base-lines on ambiguous letters.
   - **Current Calibrated Baseline (`src/js/config.js`):**
     - `ASSAY_RANKS` ratios: Pebble `0.10`, Quartz Seam `0.22`, Crystal Cluster `0.36`, Cathedral Point `0.52`, Motherlode `0.68`, Crown `0.82` (clamped `<= 0.95 * C_common`).
     - `ASSAY_RANK_SCALE_K`: `4×4 { 120s: 0.72, 180s: 1.00, 300s: 1.30 }`, `5×5 { 120s: 0.52, 180s: 0.72, 300s: 0.94 }`.
     - `RIVALS` `captureByGrid` / `wordBounds`: Boone `4×4 [0.21–0.27] / [10–28]`, `5×5 [0.15–0.20] / [12–34]`; Holloway `4×4 [0.32–0.40] / [16–40]`, `5×5 [0.23–0.29] / [18–46]`; Vance `4×4 [0.44–0.52] / [22–52]`, `5×5 [0.32–0.38] / [24–58]`; Mercer `4×4 [0.56–0.64] / [28–64]`, `5×5 [0.40–0.47] / [30–72]`.
   - **Ready-to-Run 5-Tester Protocol (Aligned vs. Random Comparison):** Recruit 5 testers (2 casual word-game players, 2 regular players, 1 veteran Boggle-genre player). Have each tester play: (a) 1× `4×4` `3m` Solo Timed under `Aligned` and 1× under `Random` (counterbalanced order, fixed seeds `20261202` / `20261203`), recording words/min, time-to-Pebble, and final Assay Rank; (b) 2× matches vs. Boone (`Auto`/Aligned vs. `Random`) for casual testers; (c) 2× matches vs. Holloway/Vance for intermediate testers; (d) 2× matches vs. Mercer (`Random`) for veteran testers.
   - **Tuning Decision Triggers:** Tune `ASSAY_RANK_SCALE_K` downward (`-8%` to `-12%` on `Random` Timed modes) **only if** casual median time-to-Pebble slips past **`~35 s`**; tune `RIVALS.boone` / `holloway` `captureByGrid` downward (`-0.03` to `-0.05`) **only if** casual win rate vs. Boone falls below **`~75%`** or intermediate win rate vs. Holloway falls below **`~55%`**, or tune Mercer if veteran parity drifts outside **`~35%–45%`**.
6. **Physical Mobile Handset & Assistive-Tech Spot Check (`W6-S5-04`, `W6-S6-13`):** Confirm 8-way `5×5` diagonal drag comfort, lower thumb-arc `#hud-deck` ergonomics, Tap-Only cadence, `180°` double-tap Rotate, thermal stability across Auto/High/Ultra/2.5D tiers, and live iOS VoiceOver / Android TalkBack / NVDA Explore-by-Touch over the permanent `pointer-events: auto` ARIA grid on real hardware.
7. **Idle-Machine Clerk Checks & Post-Build `WF-6` Re-Audit:** Run `python _game_pipeline/tools/wave_clerk_checks.py hsg-word-grid 7` after agents stop, then execute the empirical **WF-6 Evaluation Re-Audit** (`>= 7.5`, `0` criticals) on `pipeline/wave-7` before merging to `main` or syncing to `hot-springs-games`.

### Known Minor Limitations & Resolved Hygiene Notes
- **Local-Midnight Daily Dig Rollover:** Daily Dig seeds hash the player's local calendar date (`YYYY-MM-DD`), matching *Bathhouse Letters* and *Spa City Solitaire*.
- **PWA Home-Screen Icons (Owner Decision 2):** `<meta name="theme-color" content="#1F3324">` and `<meta name="description">` are wired; full "Add to Home Screen" icon/manifest packs remain queued on the collection-wide art-workstation track.
- **Wave 4 Code-Hygiene Polish Notes (Resolved in Wave 7):** All four deferred hygiene items from Wave 4 are now resolved — `tools/check-facts.mjs` prefix-matches all `54` `stem:` entries and audits `src/index.html` + `src/js/ui.js` (`W6-S6-07`), `src/js/rivals.js` forwards `ruleset` into `assignDiscoveryTimestamps()` (`W6-S3-03`), `✦ Finds` renders a helpful `0`-row empty-state prompt (`W6-S2-05`), and `tests-node/dict.test.mjs` trailing-whitespace hygiene is clean.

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

---

## Fix: Android Back gesture could leave the game (2026-12-10)

**Cause.** Android gesture navigation treats a touch that starts in the outer ~24 dp of either side edge (~32 dp at high sensitivity; 1 CSS px = 1 dp in Android Chrome) and moves inward as **Back**. Pause (`#btn-pause`) sat 12 px from the left edge, Rotate (`#btn-rotate-cw`) 12 px from the right, and the letter tray started 14 px from both edges. Words are traced by dragging, so a rightward trace started on the left column, or a sloppy tap on an edge button, left the page mid-round. If the game was the tab's first page, the tab closed. iOS has no side-edge Back gesture.

**What changed (Android only, `html.android`; iOS and desktop pixels are unchanged):**
- **Android flag.** `src/js/main.js` sets `IS_ANDROID` from the user agent and toggles `html.android` at startup.
- **Edge insets.** `src/styles/main.css` sets `--edge-guard: 32px`.
  - The workbench (play, pause, assay; portrait and landscape, both handednesses) and all sheets are padded to 32 px. The title is padded to 22 px, which puts its buttons and chips at 32 px or more.
  - On the full-bleed ≥ 960×600 bench, the side column gets a 32 px strip in its own colour.
  - `src/js/ui.js applyViewportLayout` shrinks the tray by the same amount (`ANDROID_EDGE_GUARD_PX`), so nothing overflows.
- **Measured edge distances** (Quick Dig, 2.5D renderer; left / right, before → after):

  | Viewport | Controls | Letter cubes (4×4 / 5×5) | Tray |
  |---|---|---|---|
  | 412×915 | Pause 12 → 32, Rotate 12 → 32, title buttons 27 → 37.5 | 39.5/35.5 → 59.1/55.1 and 30.8/26.8 → 50.5/46.5 | 388 px at 14 → 348 px at 34 |
  | 915×412 | Rotate 12 → 32 (left-handed: Pause 12 → 32) | nearest edge 39.0 → 59.0 and 30.4 → 50.4 | — |
  | 863×256 | Rotate 12 → 32 (left-handed: Pause 12 → 32) | nearest edge 26.2 → 46.2 and 25.8 → 45.8 | — |
- **Back guard** (`src/js/main.js`, Android only, only while a round is live, i.e. `R.active`):
  - **Arming.** A press (`pointerup` / `click` / `keydown`, capture) pushes one `{hsgGuard:1}` history entry.
  - **First Back.** It drops any trace in progress. If a sheet or inline confirm is open, Back closes it and stops there (also when one closed less than 700 ms before). Otherwise it pauses a timed round with the normal pause (veil, clock stopped, saved), or saves an untimed relaxed tray. It then shows `#back-note`: "Go back again to leave the dig."
  - **Second Back.** The entry is not re-pushed, so the next Back leaves. The next press re-arms.
  - **Disarming.** On return to the title and at round end (`expireRound`), the guard steps off its entry. `pageshow` re-reads the state.
  - **Supporting changes.** `src/js/focus.js` records when a layer or confirm last closed (`msSinceClose()`). The new test hook is `window.__game.backGuard(opts)`.
- **Context loss.** The existing WebGL `webglcontextlost` fallback to 2.5D is unchanged. This fix adds no new canvas context-loss handling.

**Tests.** `tests/android-edge.test.mjs`:
- `android-01`: cubes, the visible tray and every control are ≥ 32 px from both edges at 412×915, 915×412 and 863×256, right- and left-handed. Covered states: title (with the specimen and save chips forced on), Settings and Modes sheets, 4×4 and 5×5 play, pause and assay. There is no sideways overflow.
- `android-02`: off Android the 12 px margins are unchanged and nothing is clipped.
- `android-03`: a Back mid-trace is caught. The dig pauses, the trace is dropped, score and words are intact, the notice shows, and the clock is frozen. Back then closes the Exit confirm without the notice, and the next Back leaves the page.
- `android-04`: no arming on the title; disarmed after return to the title and at round end; a relaxed tray stays open and is saved.

The new file, `smoke`, `accessibility` and `lifecycle` were run through the machine-wide queue: all passed.

# Quartz Scramble: Core Mechanics & Architecture

Authoritative mechanics reference distilled from locked `WF-1`, `WF-3`, `WF-4`, `WF-5`, and `WF-6` (`ERR-01..ERR-10`) contracts:

## 1. Original Cube Sets & Dictionary
- **Dictionary**: 100% ENABLE-valid words (`3..25` letters, minus `data/blocklist.txt`), packed with 3-bit SCOWL tiers (`10/20/35/40/50`) into front-coded deflate-raw `data/dict.b64.txt` (`<= 385 KB`). Zero proper-noun dictionary exceptions (`CD-WF1-05`).
- **Original Derived Cubes**: Role-stratified cube faces derived mathematically in `tools/derive-cubes.mjs` from `4–7L` `SCOWL-35 ∩ ENABLE` frequencies (`1` `Qu` face on `4×4`, `2` on `5×5`; `Qu` counts as 2 letters via `expandedLetterLength`). Never copied from commercial games.
- **Deterministic Sampling Gates (`<= 32` nonces)**:
  - `4×4`: `5–8` vowels, `>= 55` ENABLE words, `>= 28` SCOWL-35 words, `>= 4` `6+L` words, `>= 2` reachable `5+L` SCOWL-35 Twin-Vein Bridges (Chebyshev distance `>= 2`).
  - `5×5`: `8–12` vowels, `>= 75` `4+L` ENABLE words, `>= 35` SCOWL-35 words, `>= 8` `6+L` words, `>= 2` Twin-Vein Bridges.
  - Natural `4×4` Specimen density envelope `>= 40%–55%` across `140–180` authentic ENABLE regional words mapped many-to-one into 28 Specimen Cards (`>= 2%` per-card floor), with `100%` `>= 1 Specimen` sampling on Daily Dig, Visit-1 Round 1, and anti-drought Solo/Relaxed boards after 2 zero-Specimen rounds (`CD-WF6-05`).

## 2. Scoring, Ranks & Cross-System Matrix
- **Convex Base Curve**:
  - `4×4`: `3L=1, 4L=2, 5L=4, 6L=7, 7L=11, 8L=16, +5/letter` beyond 8.
  - `5×5`: `4L=2, 5L=4, 6L=7, 7L=11, 8L=16, 9L=22, +6/letter` beyond 9.
- **Formula**: `WordScore = (BaseLengthPoints * VeinMultiplier) + FlatSpecimenBonus`
  - `VeinMultiplier`: `1×` (0 Veins or Pure Classic), `2×` (1 Vein), capped `3×` (2 non-adjacent Veins bridged).
  - `FlatSpecimenBonus`: `+5` strictly post-multiplier, capped to **once per distinct Specimen Card per round**.
- **Board-Normalized Assay Ranks**: Calibrated to `C_common(board, ruleset)` (sum over unique `SCOWL-35 ∩ ENABLE` words of each word's best active-ruleset path, excluding `+5` Specimen bonuses) scaled by M4 duration/grid factor `k(grid, durationSec)`: Pebble (`10%`), Quartz Seam (`22%`), Crystal Cluster (`36%`), Cathedral Point (`52%`), Motherlode (`68%`), Crown ★ (`82%+`).
- **AI Rivals**: Pre-committed deterministically from `(boardSeed, rivalId)` before input #1 using `SCOWL<=tier ∩ ENABLE` (plus `<= 1` curated Hot Springs Lexicon roll for Tiers 3–4 only). Contested-Claim cancellation uses case-insensitive word string equality (zeroes full word score for both sides while ALWAYS permanently unlocking newly discovered Specimen Case cards).

## 3. Dual-Renderer 3D/2.5D Architecture, Cube Orientation, Input, Storage & Test Hooks
- **Dual-Renderer Tabletop (`src/js/board3d.js` + `src/js/render.js`, `OD-W4-01`)**: Real-GPU WebGL 3D (`Three.js r186`, MIT, `src/js/three-lib.js`) renders an angled Ouachita oiled cedar workbench, deep cedar sluice container, raised cedar riffle dividers, 6-sided chamfered clear-quartz cubes with dynamically sized `<= 2.0 MiB` top/side face atlases (`DPR <= 2`, `<= 8.0 MiB` total VRAM), ambient props, and deterministic `780 ms` pre-round 3D cube tumble (gating the round clock until settle, skip-on-input, instant reduced-motion settle). Automatic angled Canvas 2.5D fallback activates on `?gl=0`, software GL, slow frames (60-frame watchdog), or WebGL context loss with identical projected `projectCellRects()` / `hitTestCell()` / `raycastCell()` contracts.
- **Difficulty-Linked Cube Letter Orientation (`OD-W4-03`)**: `settings.cubeOrientation` (`auto` | `aligned` | `random`, default `auto`, lossless v1 save migration) resolves `auto` -> `aligned` on Relaxed Study & Tier 1 Boone Rival and `random` on Solo Timed (`4×4` & `5×5`), Daily Dig, and Tiers 2–4 Rivals. Seeded `0°/90°/180°/270°` cube angles advance physically with `90°` tray rotation; ambiguous letters `{M, W, N, Z, I, O, S, U, C, H, X}` render an engraved base-line strictly in `random` mode, while corner badges (`◇2`, `◇ 2x`, `◇3x`, Assay Step pills) counter-rotate upright in screen space.
- **Input Parity**: Projected `1:1` ARIA Grid Overlay (`pointer-events: auto`, `CD-WF6-03`) synced over angled 3D/2.5D cube faces across all 4 rotations (`0°/90°/180°/270°`), Dual-Phase touch/mouse hit zones (`100%` cell on tap-down; `~72%` mid-drag diagonal corridor with coalesced segments & `45ms` peel hysteresis), Tap-to-Chain (`160ms`/`220ms` Tap-Only tremor mode), conflict-free `A–Z` live typing (`Qu` absorption, `Tab` path cycling, `[` / `]` or `Alt+Arrows` `90°` Rotation preserving non-drag chains via `HA-3`).
- **Anti-Peek & Expiry**: `0ms` synchronous Opaque Sluice Veil on Pause/`document.hidden` (`0` cube draws, `0` ARIA cells, `maxGray < 120` at all 4 rotations), Zero-Extension Auto-Commit at `0:00.0` with symmetrical `300ms` pointer+keyboard expiry guard (`ERR-10`).
- **Storage (`hsg_word_grid_save_v1`)**: Pre-write `schemaVersion > 1` Owner Decision 1 guard, two-tab `storage` sync, Daily Dig mid-round checkpoint flushes, `settings.cubeOrientation` persistence, and graceful stateless fallback.
- **Test & Clock Contract**: Single injectable `src/js/clock.js` adapter driving `RoundClockScheduler`, `board3d.js`, `render.js`, `rig.js`, `particles.js`, and `ui.js`; unified `window.__game` (`version`, `ready`, `isIdle`, `seed`, `getState`, `getLayoutMetrics`, `getRenderStats`, `getAudioLog`, `audioList`, `audioRender`, `step`, `act`).

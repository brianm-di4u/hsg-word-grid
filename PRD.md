# Quartz Scramble: Product Requirements Document (PRD)

## 1. Vision & Target Experience
**Quartz Scramble** (`hsg-word-grid`, portal slug `word-grid`) is an original timed letter-cube word-search game set in the Ouachita quartz country of Hot Springs, Arkansas, built for the MIT-licensed **Hot Springs Games** collection.

- **Primary Target Experience**: Mastery of spatial-vocabulary skill — shaking clear Mount Ida quartz letter cubes in a dry recessed cedar sluice tray, tracing 8-way words cleanly by drag, tap, or keyboard, bridging non-adjacent Glowing Quartz multiplier veins, and beating board-calibrated Assay Ranks or fictional Ouachita prospectors.
- **Secondary Target Experience**: Rockhound discovery — unlocking 28 sourced Hot Springs & Ouachita Specimen Case cards via 140–180 ENABLE-valid regional words and inspecting missed high-value word paths on the post-round Assay Workbench.
- **Strict Temporal Partition (`CD-WF1-02`)**: Active timed seconds belong 100% to uninterrupted word hunting; zero mid-round lore popups, rival lead banners, or pre-release dictionary/score oracles (`CD-WF5-02`).

## 2. Modes, Grids & Rules Summary
- **Modes**: Solo Timed (2 / 3 / 5 min, default 3 min), Daily Dig (shared local-date 4×4 board, 1 Official Ranked Shot per calendar date across Glowing Quartz / Pure Classic with single streak continuity — `OQ-WF6-03`), AI Rivals (head-to-head with duplicate-word cancellation against 4 fictional adult personas — `OQ-WF6-04`), and Relaxed (untimed with Harvest % & Vein Glints).
- **Grid Sizes & 1-Click Quick Dig (`OD-W4-02`)**: 4×4 Standard (`3+` letter words, default & Daily) and 5×5 Big Vein (`4+` letter words), both directly launchable in one click via side-by-side **Quick Dig 4×4** and **Quick Dig 5×5** Title Bench buttons.
- **Presentation & Tabletop Depth (`OD-W4-01`, `OD-W4-03`)**: Full-bleed angled 3D Ouachita oiled cedar workbench with handcrafted brass-cornered cedar sluice tray, 6-sided chamfered clear Mount Ida quartz cubes, ambient workbench props, and deterministic `780 ms` physical pre-round 3D cube tumble (`Three.js r186` primary on hardware GPU; automatic angled Canvas 2.5D fallback on `?gl=0`, software GL, slow frames, or context loss). Configurable difficulty-linked Cube Letter Orientation (`Auto` / `Aligned` / `Random` — `Auto` keeps Relaxed & Tier 1 Boone aligned while Solo Timed, Daily Dig, and Tiers 2–4 Rivals use seeded `0°/90°/180°/270°` cube orientations with engraved base-lines on ambiguous letters).
- **Thematic Mechanics**: Glowing Quartz Multiplier Cubes (Chebyshev >= 2 spacing, `2×` single / capped `3×` Twin-Vein Bridge, opt-outable Pure Classic toggle), Hot Springs Bonus Words (+5 flat post-multiplier once per distinct Specimen Card per round), and interactive post-round Missed-Word Path Reveal.

## 3. Authoritative Locked Contracts & Owner Decisions
The complete binding specification lives in `_game_pipeline/runs/hsg-word-grid/`:
- **Master Authoritative Charter**: `wf-6/CONTRACT.md` (supersedes any upstream conflict via `CD-WF6-01`, `ERR-01..ERR-10`, `CD-WF6-01..08`).
- **Discipline Contracts**: `wf-1/CONTRACT.md` (Vision & Mechanics), `wf-2/CONTRACT.md` (Visual Hierarchy & Spatial), `wf-3/CONTRACT.md` (World, Character & Tech Art), `wf-4/CONTRACT.md` (Motion, VFX & Audio), `wf-5/CONTRACT.md` (UX, UI & Mograph).
- **Ratified Owner Decisions (`OWNER-DECISIONS.json`)**:
  - `OQ-WF6-01`: Heading display font = **Arvo Bold 700** (SIL OFL 1.1, headings only, `<= 38 KB` base64 in `vendor/font-heading.css`).
  - `OQ-WF6-02`: Non-conflicted phrasing on 2 `conflict:` figures; all 28 Specimen cards require `ownerReviewed: true` before `--release`.
  - `OQ-WF6-03`: 1 Official Ranked Shot Per Calendar Date across Glowing Quartz & Pure Classic Daily Dig, preserving single Daily Streak continuity.
  - `OQ-WF6-04`: 4 fictional adult Ouachita rivals — Caleb "Creekside" Boone (Tier 1), Nora Holloway (Tier 2 — 1-pilot portrait reference), Dr. Evelyn Vance (Tier 3), Arthur "Old Seam" Mercer (Tier 4).
  - `OQ-WF6-05`: Visit-1 weights Quick Dig primary above Daily Dig ("1 Shot Today"), elevating Daily Dig to co-hero from Visit 2+.
  - `OQ-WF6-06`: Reuse async post-first-paint front-coded deflate-raw `3..25L` DAWG decoder first (upgrade only if 4× CPU-throttled unpack > 450 ms).
  - `OQ-WF6-07`: Procedural *Porch-and-Sluice Folk-Glass* music defaults ON at quiet `musicVolume: 0.55` (gated on passing human phone+headphone ear-fatigue audition).
  - `OD-W4-01`: Reopened `CD-WF2-01` & `CD-WF3-01` for an angled 3D Ouachita cedar tabletop (`Three.js r186` primary + automatic angled 2.5D Canvas fallback, full-bleed desktop split-pane, deterministic `780 ms` 3D pre-round tumble, `<= 1,850 KB` raw / `<= 700 KB` gzip single-file budget).
  - `OD-W4-02`: 1-click **Quick Dig 4×4** & **Quick Dig 5×5** buttons directly on `S02_TITLE_BENCH` plus `44×44px` desktop Mode Drawer rival avatars.
  - `OD-W4-03`: Reopened `CD-WF1-11` for difficulty-linked Cube Letter Orientation (`Auto` / `Aligned` / `Random`) with engraved orientation base-lines on ambiguous letters in `Random` mode and upright counter-rotated corner badges.

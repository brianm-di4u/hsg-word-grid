# Quartz Scramble (`hsg-word-grid`) — Visual & Art Audit Report

> **Build Verified:** `pipeline/wave-5` (Wave 5 `OD-W4-01..03`, 2026-12-03) · **Primary Renderer:** Real-GPU Three.js r186 Angled 3D Cedar Tabletop (`src/js/board3d.js`, MIT) + Automatic Angled Canvas 2.5D Fallback (`src/js/render.js`, `?gl=0`) · **Art Manifest:** `assets/manifest.json` (`10` WebP assets, `77.93 KB` boot / `144.13 KB` total) · **Heading Font:** `vendor/font-heading.css` (`Arvo Bold 700`, `22.88 KB`, `CLS === 0.000`) · **Owner Contact Sheet:** `_game_pipeline/runs/hsg-word-grid/wf-7/wave-3-suites/w3-b03-art-sheet/sheet.png`

---

## 1. Visual Production Sequence & Stage-2 Gate Discipline (`CD-WF2-12`)

1. **Stage 1–2 `?art=0` Graybox Sign-Off Before AI Art:** All 12 dark-folio Ouachita screens (`S01..S12`), procedural chamfered octagonal Mount Ida quartz cubes (`drawOctagonBevel()`), recessed cedar sluice tray, permanent `pointer-events: auto` `1:1` ARIA Grid Overlay, `44.8px` 5×5 Assay micro-anatomy, and `0px`-overlap `45°` scale-compensated rotation passed Playwright verification across all 7 viewports (`VP-01..VP-07`) at `100%` and `115%` text scale on `?art=0` (`Wave 2`, `24/24` Playwright + `82/82` Node) **prior** to generating a single AI-painted WebP.
2. **Pre-Paint Human-Scale Overlays (`CD-WF3-07`):** Authored `art-src/blockouts/rival-frame-ref.svg` (`78%` safe circle, eye-line/chin/lapel bands, `315° NW` key-light vector, zero hands near face) and `art-src/blockouts/title-scale-ref.svg` (`45% W × 30% H` clear-quartz cathedral outcrop safe-crop zone, `140–160 mm` cedar planks, lower CTA shadow band).
3. **1-Pilot Style Anchor (`OQ-WF6-04`, `CD-WF3-05`):** Generated **Nora Holloway** (`assets/rival-holloway.webp`) first using Google Gemini (`gemini-3.1-flash-image`), visually inspected at both `256×256` and `36×36px` HUD pip scale, then anchored the remaining 3 rival busts, 2 boot backdrops, and 4 Specimen tray vignettes to that cohesive American regionalist gouache/oil daylight style (`art-src/PROMPTS.md`).
4. **Pure DOM `<img>` Mounting (`CD-WF6-08`):** Painted backdrops (`bg-title-ouachita.webp`, `bg-table-cedar.webp`) mount behind the transparent Canvas 2D tray strictly via DOM `<img>` elements in `src/js/art.js` (zero CSS `url(../assets/...)` references, zero `fetch()` calls, `file://`-safe `new Image().decode()` with `3000 ms` error-safe timeout and non-focus-stealing lazy updates).

---

## 2. Painted WebP Asset & Headless Chromium Pixel-Statistics Audit

All 10 WebPs are packed and decoded in headless Chromium by `tools/build-art.mjs` (`npm run art` / `node tools/build-art.mjs --audit --no-sheet`), verifying exact disk byte size, SHA-256 parity with `assets/manifest.json` and inlined `ART_MANIFEST` inside `index.html`, zero PNGs in `assets/`, and automated luminance/contrast/amethyst bounds:

| Asset (`assets/`) | Phase | Role | Dimensions | Packed Size | Cap | Quality | SHA-256 (prefix) | Amethyst % (`<= 0.50%`) | Headless Chromium Pixel Audit |
|---|---|---|---:|---:|---:|---:|---|---:|---|
| `bg-title-ouachita.webp` | `boot` | Title backdrop | `1280×720` | **69.10 KB** (`70,760 B`) | `120 KB` | `0.80` | `c4c33ce55f54` | **0.00%** | `meanL=30.3%`, `lower25%L=12.1%` (`<= 22%` CTA shadow); clear quartz centered in both 16:9 & `360×168` (`<= 30%`) portrait crops |
| `bg-table-cedar.webp` | `boot` | Active bench | `1280×800` | **8.82 KB** (`9,036 B`) | `80 KB` | `0.78` | `faa1fa483253` | **0.00%** | `meanL=12.2%`, `p95L=14.3%` (`<= 28%`), `meanS=22.7%` (`<= 28%`), **`c16=1.24:1`** (`<= 1.40:1`), seamless radial pine fade |
| `rival-boone.webp` | `lazy` | Rival Tier 1 | `256×256` | **6.57 KB** (`6,728 B`) | `25 KB` | `0.82` | `60dbda6ea3f3` | **0.00%** | `edgeMeanL=10.4%`, `edgeP95L=11.6%` (`<= 25%`); wide tilted canvas sun-hat + bandana clear at `36×36px` |
| `rival-holloway.webp` *(Pilot)* | `lazy` | Rival Tier 2 | `256×256` | **5.59 KB** (`5,726 B`) | `25 KB` | `0.82` | `9380d6528812` | **0.00%** | `edgeMeanL=10.6%`, `edgeP95L=12.3%` (`<= 25%`); sage headscarf + brow brass loupe + apron clear at `36×36px` |
| `rival-vance.webp` | `lazy` | Rival Tier 3 | `256×256` | **6.15 KB** (`6,294 B`) | `25 KB` | `0.82` | `745888da9217` | **0.00%** | `edgeMeanL=10.5%`, `edgeP95L=11.4%` (`<= 25%`); angular dark bob + round spectacles + slung topo tube clear at `36×36px` |
| `rival-mercer.webp` | `lazy` | Rival Tier 4 | `256×256` | **6.76 KB** (`6,922 B`) | `25 KB` | `0.82` | `5c26f6613805` | **0.00%** | `edgeMeanL=10.4%`, `edgeP95L=11.4%` (`<= 25%`); flat cap + silver-white beard + lapel watch fob clear at `36×36px` |
| `tray-geology.webp` | `lazy` | Tray 1 header | `320×180` | **10.29 KB** (`10,538 B`) | `30 KB` | `0.82` | `51f29b89630f` | **0.00%** | `meanL=33.6%`; clear Mount Ida quartz points + `22 mm` brass loupe on dark shale/clay |
| `tray-springs.webp` | `lazy` | Tray 2 header | `320×180` | **11.19 KB** (`11,462 B`) | `30 KB` | `0.82` | `a3a205b2897d` | **0.00%** | `meanL=25.6%`; drab-gray tufa terraces, natural steam, stone curb, iron grate & glass sample jar |
| `tray-forest.webp` | `lazy` | Tray 3 header | `320×180` | **12.76 KB** (`13,068 B`) | `30 KB` | `0.82` | `4e8725d48148` | **0.00%** | `meanL=27.5%`; east-west Ouachita ridge, 1924 native-stone/log shelter corner & brass-ferrule hiking staff |
| `tray-history.webp` | `lazy` | Tray 4 header | `320×180` | **6.88 KB** (`7,050 B`) | `30 KB` | `0.82` | `5df7e6e5b2b7` | **0.00%** | `meanL=21.7%`; Arkansas novaculite whetstone, stoneware spring jug, blank field journal & stone creek arch |

- **Boot WebP Subtotal (`2` assets):** **`77.93 KB`** (`79,796 B`) vs. `250.00 KB` cap (**`+172.07 KB`** headroom).
- **Total WebP Suite (`10` assets):** **`144.13 KB`** (`147,584 B`) vs. `450.00 KB` cap (**`+305.87 KB`** headroom).
- **Procedural Actors (`0 KB` WebP):** All `4×4`/`5×5` quartz cubes, 8-facet NW bevels, under-face trace seams, cedar riffle pockets, Sluice Veil slats, 4 Specimen tray emblems, and 8 monochrome inline SVG Specimen card stamps (`<= 4 KB` total) render procedurally with zero bitmap overhead.
- **Heading Typography (`OQ-WF6-01`, `CD-WF3-11`):** **Arvo Bold 700** (`@fontsource/arvo` v5.3.0, SIL OFL 1.1) base64-inlined into `vendor/font-heading.css` (`22.88 KB` / `23,429 B` vs. `38.00 KB` cap; `0` raw `.woff2` files in `vendor/`; `0` inlined `data:font/woff2` in `index.html`). Metric-matched `"QSHeadingFallback"` (`size-adjust: 100.8%; ascent-override: 95.3%; descent-override: 24.8%`) yields **`CLS === 0.000`** across delayed desktop, mobile, and `file://` font swaps (`tests/fonts.test.mjs`).

---

## 3. WCAG 2.1, Grayscale & 4-CVD Accessibility Verification

### Computational 4-CVD & Grayscale Contrast Matrix (`src/js/materials.js`)

Verified directly against `src/js/materials.js` using exact sRGB luminance (`WCAG 2.1`) and full-severity (`1.0`) Brettel/Machado linear-sRGB matrices across **Standard**, **Protanopia**, **Deuteranopia**, **Tritanopia**, and **Achromatopsia (100% Grayscale)**:

| Visual Pair / Signal | Foreground | Background | Standard | Protanopia | Deuteranopia | Tritanopia | Achromatopsia (Gray) | Gate |
|---|---|---|---:|---:|---:|---:|---:|---|
| Idle Clear Quartz Glyph | `#2B2A27` | `#EDEAE2` | **11.94:1** | 11.91:1 | 11.94:1 | 12.01:1 | **11.93:1** | AAA `>= 7:1` |
| Glowing `2×` Vein Glyph | `#2B2A27` | `#E3F3F0` | **12.54:1** | 12.70:1 | 12.47:1 | 12.61:1 | **12.48:1** | AAA `>= 7:1` |
| Active Trace Body Glyph | `#2B2A27` | `#D8F2EC` | **12.19:1** | 12.48:1 | 12.02:1 | 12.24:1 | **12.15:1** | AAA `>= 7:1` |
| Active Head / `3×` Bridge Glyph | `#2B2A27` | `#F4F6F5` | **13.22:1** | 13.27:1 | 13.16:1 | 13.29:1 | **13.28:1** | AAA `>= 7:1` |
| Assay-Dim Opaque Glyph (`globalAlpha=1`) | `#2B2A27` | `#969B93` | **5.06:1** | 5.10:1 | 5.04:1 | 5.07:1 | **5.04:1** | AA `>= 4.5:1` |
| Under-Face Trace Seam on Cedar Well | `#4CE3D0` | `#231B15` | **10.66:1** | 11.77:1 | 9.90:1 | 10.94:1 | **10.60:1** | AAA `>= 7:1` |
| Vein Pill Ink (`◇2` / `◇ 2x` / `◇—◇ 3x`) | `#F4F6F5` | `#174A54` | **9.02:1** | 8.58:1 | 9.33:1 | 8.81:1 | **9.01:1** | AAA `>= 7:1` |
| Specimen Pill Ink (`✦`) | `#F4F6F5` | `#7A3B34` | **7.73:1** | 8.87:1 | 7.08:1 | 7.76:1 | **7.82:1** | AAA `>= 7:1` |
| Last-Light Ochre (`⌛`) on Pine Bench | `#F0B24A` | `#1F3324` | **7.17:1** | 6.35:1 | 7.67:1 | 7.00:1 | **7.23:1** | AAA `>= 7:1` |
| Graphite Contested Cancel on Dark Folio | `#ADB3A8` | `#263B28` | **5.63:1** | 5.54:1 | 5.72:1 | 5.65:1 | **5.64:1** | AA `>= 4.5:1` |
| Graphite Contested Cancel on Chrome | `#ADB3A8` | `#2F4A2C` | **4.58:1** | 4.48:1* | 4.68:1 | 4.62:1 | **4.61:1** | AA (+ `✕` & strike) |
| On-Quartz Vein / Active-Head Collar (`ERR-02`) | `#174A54` | `#EDEAE2` | **8.15:1** | 7.70:1 | 8.46:1 | 7.96:1 | **8.10:1** | SC 1.4.11 `>= 3:1` |
| On-Quartz Specimen Rim Pulse (`ERR-02`) | `#7A3B34` | `#EDEAE2` | **6.98:1** | 7.96:1 | 6.42:1 | 7.01:1 | **7.03:1** | SC 1.4.11 `>= 3:1` |
| On-Quartz Too-Short Rim (`ERR-02`) | `#574332` | `#EDEAE2` | **7.75:1** | 8.09:1 | 7.52:1 | 7.78:1 | **7.72:1** | SC 1.4.11 `>= 3:1` |
| On-Quartz Already-Claimed Double-Outline | `#2B2A27` | `#EDEAE2` | **11.94:1** | 11.91:1 | 11.94:1 | 12.01:1 | **11.93:1** | SC 1.4.11 `>= 3:1` |
| Relaxed Pocket `[ ]` Glint Bracket | `#3AD4C2` | `#231B15` | **9.18:1** | 10.20:1 | 8.51:1 | 9.51:1 | **9.17:1** | SC 1.4.11 `>= 3:1` |
| `NK-06` Pure Classic Cedar Nameplate | `#EDEAE2` | `#3A2C21` | **11.18:1** | 11.46:1 | 10.98:1 | 11.26:1 | **11.13:1** | AAA `>= 7:1` |
| `NK-06` Pure Classic Brass Nameplate | `#F4F6F5` | `#7A6646` | **5.07:1** | 5.32:1 | 4.91:1 | 5.12:1 | **5.08:1** | AA `>= 4.5:1` |
| Primary Text on Pine Bench | `#EDEAE2` | `#1F3324` | **11.22:1** | 10.98:1 | 11.32:1 | 11.31:1 | **11.29:1** | AAA `>= 7:1` |
| Secondary Text / Control Border on Chrome | `#BFC7B0` | `#2F4A2C` | **5.62:1** | 5.51:1 | 5.76:1 | 5.63:1 | **5.67:1** | AA & SC 1.4.11 |
| Primary CTA Border | `#4CE3D0` | `#174A54` | **6.16:1** | 6.39:1 | 5.97:1 | 6.13:1 | **6.13:1** | SC 1.4.11 `>= 3:1` |
| Decorative Matte Brass on Cedar (non-control) | `#8C7652` | `#3A2C21` | **3.09:1** | 3.03:1 | 3.12:1 | 3.10:1 | **3.08:1** | `<= 3.5:1` calm cap |
| Figure-Ground: Idle Quartz vs. Cedar Well | `#EDEAE2` | `#231B15` | **14.10:1** | 14.18:1 | 14.03:1 | 14.20:1 | **14.01:1** | Crisp L2 pop |
| Figure-Ground: Assay-Dim vs. Cedar Well | `#969B93` | `#231B15` | **5.98:1** | 6.07:1 | 5.92:1 | 5.99:1 | **5.92:1** | `2.86×` luminance drop |

*\*Note: Contested-claim rows sit on `#263B28` Dark Folio (`5.63:1` standard / `5.54:1` protanopia) and always combine color with `1.5px` strikethrough + dashed border + `✕` glyph.*

### Zero Color-Only Gameplay Cues (`hsar-web` Hard Constraint #6)
Every semantic signal pairs a unique luminance/hue channel with an unmistakable geometric shape and spatial zone, confirmed readable at `100%` grayscale in `tests/graybox.test.mjs` and live screenshots:
1. **Glowing Veins & Bridges (Thermal Teal):** Double-stepped octagonal inner prism ring + 4 outward diagonal chamfer micro-ticks + top-right pill (`◇2` / `◇ 2x` / `◇—◇ 3x`) + `#FFFFFF`-cored double-rail under-face beam.
2. **Hot Springs Specimens (Novaculite Rose):** Exclusive `✦` four-point star emblem + pill (`#7A3B34`/`#F4F6F5`) + `#7A3B34` outer-bevel rim pulse; locked Specimen cards use monochrome silhouettes + `Field-Assayed` octagonal vs. `Relaxed Study` circular seals.
3. **Last-Light & Assay Ranks (Dusk Ochre — strictly off cube faces):** Geometric hourglass icon (`⌛`) + outer cedar frame accent (`lastLightCubeTint === 0.0`) + scaled Assay Rank bar (`scaleX` GPU-composited).
4. **Contested Cancellations (Graphite `#ADB3A8`):** `✕` glyph + `1.5px` line-through + dashed row border (never reusing Novaculite Rose).
5. **Relaxed Glint:** Dashed corner `[ ]` bracket in `#231B15` pocket groove (`#3AD4C2`) — structurally distinct from solid `◇2` prism rings.
6. **Keyboard Focus:** Concentric dual ring (`2px #FFFFFF + 2px #2B2A27`) on unclipped interactive DOM hosts (`CD-WF5-06`) and Canvas cell sockets (`RC-02`).

---

## 4. Wave 5 Real-GPU 3D Tabletop (`--gpu`), `?gl=0` 2.5D Parity, Micro-Anatomy & Responsive Geometry

Verified via direct visual inspection (`read_file`) of desktop (`1280×800`) and mobile (`390×844` & `360×560`) screenshots across `tests/tabletop3d.test.mjs`, `tests/board3d.test.mjs`, `tests/graybox.test.mjs`, and `tests/visual.test.mjs` on real hardware GPU (`ANGLE NVIDIA GeForce RTX 5060 D3D11`) and `?gl=0` angled 2.5D fallback:
- **Real-GPU 3D Angled Ouachita Cedar Tabletop (`tt3d-01..08`):** Full-bleed desktop split-pane workbench (`clamp(316px, 25vw, 368px)` brass-trimmed dark-folio HUD rail right of the 3D viewport) renders an oiled cedar tabletop at `58°` pitch (`74°` compact-square framing on mobile), handcrafted cedar sluice walls with mitered brass corner brackets, warm oiled cedar riffle dividers (`#3A2C21`, `R >= 50` & `gray <= 60`), 16/25 6-sided chamfered clear Mount Ida quartz cubes, and three desktop workbench props (faceted clear Mount Ida quartz cluster — `0.00%` purple amethyst — folded brass loupe, and Ouachita Field Assay notebook).
- **Pre-Round Deterministic `780 ms` 3D Cube Tumble (`tt3d-02-mid-tumble`):** Mid-tumble captures at `t=240 ms` confirm 16 airborne 6-sided cubes spinning cleanly above the empty cedar riffle pockets with sibling side-face letters visible and soft PCF shadows cast onto the tray floor while the round clock stays paused until settle.
- **3× Twin-Vein Bridge, Random vs. Aligned Orientations & Physical `90°` Rotation (`tt3d-03..06`):** Active `4×4` & `5×5` captures confirm glowing `#4CE3D0`/`#FFFFFF`-cored bridge conduits in the pocket grooves, elevated head cube, `OD-W4-03` engraved orientation base-lines strictly under ambiguous letters (`M, W, N, Z, I, O, S, U, C, H, X`) in `Random` mode vs. zero underlines in `Aligned` mode (`53` differing face zones desktop / `46` mobile), counter-rotated upright `◇2` / `◇ 2x` / `◇3x` pills, and seamless physical `90°` 3D tray rotation preserving active trace chains and `0.0px`-drift `1:1` ARIA hit alignment across all 4 rotations.
- **3D Rival Showdown, Flat-Matte Assay Forensics & 0-Leak Pause Veil (`tt3d-07`, `tt3d-08`, `live3d-06-pause-veil`):** Live GPU `gl.readPixels` and visual inspection confirm exact opaque flat-matte `#969B93` (`±6` RGB) inactive Assay top faces paired with 3D-shaded side walls and luminous `#F4F6F5` (`>= 75` grayscale separation) Novaculite Rose / Thermal Teal path cubes with directional chevrons; Pause Veil snaps closed in `0 ms` with burnished dark-brass compass engraving & handle (`maxGray < 120` at all 4 rotations, `0` cube draws, `0` ARIA cells).
- **`?gl=0` Angled 2.5D Fallback Parity (`tt25d-01..03`, `tt25d-vp03-667x320-active-5x5`):** Visual side-by-side comparison confirms consistent angled perspective framing (`topTaper = 0.88`, `540 ms` deterministic 2.5D cube tumble), beveled clear-quartz silhouettes, glowing 3× Bridge conduits, Random orientation underlines, ambient props, `>= 44 px` mobile Active `5×5` touch targets (including `VP-03` `667×320`), and Assay Forensics with `1:1` ARIA & drag-trace parity.
- **Docked Portrait `5×5` Assay Micro-Anatomy & `CD-WF2-08` Gating (`gb-vp01-360x560-s11-assay-44p8-5x5-qu-step15.png`):** Compact Assay glyphs, corner pills (`◇2`, Step `1..15`), and `DISQUALIFICATIONS` (`3× · 210`) remain crisp and unclipped on `360×560`, while `NK-08` dimmed-cube tap filtering is strictly gated on true projected DOM `[role="gridcell"]` `min(width, height) >= 44 px` (cleanly disabled on foreshortened `256px`/`284px` `5×5` Assay trays per `CD-WF2-08`, active on `390×844` `320px` `5×5` Assay, all `4×4` Assay trays, tablets, and desktop); `44×44px` desktop Mode Drawer rival avatars (`W5-OD-02`) eliminate Wave 4's nickname truncation.
- **7-Viewport Zero-Overflow Matrix (`VP-01..VP-07 × S01..S12`):** Zero horizontal or vertical overflow at `100%` and `115%` text scale across `360×560`, `390×844`, `667×320 dvh`, `812×375`, `768×1024`, `1280×720/800`, `1440×900`, and `2560×1080` ultrawide full-bleed split-pane, with `CLS === 0.000` (pinned absolute Trace Preview badges) and `Quick Dig 4×4` + `Quick Dig 5×5` (`OD-W4-02`) cleanly aligned side-by-side on `S02_TITLE_BENCH`.
- **Painted vs. `?art=0` Fallback Parity (`visual-09`, `visual-10`):** `0px` tray bounding-rect drift between painted and `?art=0` modes; `?art=0` issues `0` `.webp` requests and `0` 404s while rendering crisp procedural SVG crystal hero, rival monograms, and tray banners. Broken/missing WebP assets also settle error-safely to procedural SVGs without deadlocking `isIdle()`.

---

## 5. Sibling Visual Separation & `200px` Portal Shelf Check

Inspected side-by-side (`screenshots/latest/desktop/visual-11-shelf-200px.png`, `visual-01-title-painted.png`, `visual-03-active-4x4-painted.png`, `repos/hsg-word-tiles/assets/title.webp`, and `repos/hsg-spa-city-sparkle/README.md`):

| Dimension | **Quartz Scramble** (`hsg-word-grid`) | *Bathhouse Letters* (`hsg-word-tiles`) | *Spa City Sparkle* (`hsg-spa-city-sparkle`) |
|---|---|---|---|
| **Setting & Palette** | Open-air Mount Ida pine-canopy daylight (`#1F3324`), weathered Arkansas cedar (`#3A2C21`), clear colorless quartz (`#EDEAE2`/`#F4F6F5`), restrained Thermal Teal (`#4CE3D0`/`#174A54`) | Warm sunset Bathhouse Row gilded masonry, cream/travertine marble (`#E6D7B5` / `#EFE8DA`), stained-glass springs & walnut counter | Bright multi-hue swap-and-match postcards across 6 vibrant Hot Springs worlds & neon night Central Avenue |
| **Actor Silhouette** | 6-sided chamfered clear Mount Ida quartz cubes in an angled 3D handcrafted cedar riffle sluice tray (`Three.js r186` primary + angled Canvas 2.5D fallback) with brass corner brackets & Mount Ida workbench props (`OD-W4-01`) | Square 3D ceramic letter tiles with point numerals on a `15×15` Three.js marble crossword grid | Colorful 3D Blender-rendered cascading gems/specials on a PixiJS match-3 board |
| **`200px` Shelf Readability** | Sunlit white crystal cluster silhouette pops instantly against dark Ouachita forest green; distinct dark-folio title card & Arvo Bold 700 slab-serif wordmark (`visual-11-shelf-200px.png`) | Warm terracotta/gold Bathhouse Row dome & eagle pillars against deep indigo-rose sunset sky (`assets/title.webp`) | Bright colorful gem/postcard composition |

---

## 6. Provenance, Credits & Pending Owner Visual Review

- **In-Game About Credit (Owner Decisions 4, 51, 136 — verified verbatim in `src/index.html`, `src/js/ui.js`, and `visual-08-about-provenance.png`):**
  > *"Painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository."*
- **Per-Batch Provenance:** All 10 generation prompts, model (`gemini-3.1-flash-image`), 1-pilot Nora Holloway anchor, and packing parameters are recorded in [`art-src/PROMPTS.md`](art-src/PROMPTS.md) and [`SAMPLES.md`](SAMPLES.md).
- **Pending Owner Sign-Off (`W3-S1-02`, `OD-W4-01..03`):** Final visual approval of the 10-asset painted contact sheet (`_game_pipeline/runs/hsg-word-grid/wf-7/wave-3-suites/w3-b03-art-sheet/sheet.png`) and Wave 5 real-GPU 3D tabletop / `?gl=0` angled 2.5D captures (`W5-OD-02` already resolved the Wave 4 desktop Mode Drawer nickname ellipsis by adopting `44×44px` avatars).

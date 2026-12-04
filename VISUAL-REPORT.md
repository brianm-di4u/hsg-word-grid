# Quartz Scramble (`hsg-word-grid`) — Visual & Art Audit Report

> **Build Verified:** `pipeline/wave-6` (Wave 6 `OD-W5-01..03`, 2026-12-03) · **Primary Renderer:** Real-GPU Three.js r186 + 10 Blender 5.2.3 LTS Sculpted Meshes (`src/js/{board3d,pieces-mesh}.js`, MIT, `7,088` tris) + Offline Studio CubeUV Reflections + 4-Way Quality Tiers (`Auto / Ultra / High / 2.5D`) + Angled Canvas 2.5D Fallback (`src/js/render.js`, `?gl=0`) · **Art Manifest:** `assets/manifest.json` (`10` WebP assets, `77.93 KB` boot / `144.13 KB` total) · **Heading Font:** `vendor/font-heading.css` (`Arvo Bold 700`, `22.88 KB`, `CLS === 0.000`) · **Contact Sheets:** `wf-7/wave-3-suites/w3-b03-art-sheet/sheet.png` (2D WebPs) & `wf-7/wave-6-suites/w6-b01-cycles/sheet.png` (Blender Cycles 2×5)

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

## 4. Wave 6 Blender 5.2 Sculpted 3D Tabletop, Studio PBR, Ultra Visual Audit & `?gl=0` 2.5D Parity

Verified via headless Blender 5.2.3 LTS Cycles OptiX studio inspection (`wf-7/wave-6-suites/w6-b01-cycles/sheet.png`, catching and fixing `brass_loupe` arm clearance, `quartz_cluster` aligned `60°/240°` chisel tips, and `vein_collar` corner quartz diamond pip seating prior to Three.js wiring) AND direct live visual inspection (`read_file`) of all **14 desktop (`1280×800`) and mobile (`390×844`) Ultra 3D captures** (`screenshots/latest/{desktop,mobile}/ultra-01-title.png` .. `ultra-07-settings-quality.png`) on real hardware GPU (`ANGLE NVIDIA GeForce RTX 5060 D3D11`, `0` WebGL/D3D11/HLSL warnings) alongside `?gl=0` angled 2.5D fallback captures:

- **10 Sculpted Blender 5.2 Meshes & Crevice AO (`art-src/blender/pieces.py` -> `src/js/pieces-mesh.js`, `7,088` tris, `317.70 KB` raw / `108.59 KB` gzip):**
  - `quartz_cube` (`96` tris): 45° lapidary chamfered clear Mount Ida quartz with `+0.008` micro-domed crown, crown-only planar UVs (zero glyph bleed onto bevels), clearcoat crystal rim, and 5 sibling tumble faces.
  - `vein_collar` (`144` tris): inlaid dark-teal `#174A54` octagonal bezel + 4 flush clear-quartz corner diamond pips seated strictly outside the 72% glyph safe zone (toggled cleanly to simple bezel in `High` and matte `#5D6766` in Assay-Dim).
  - `sluice_tray` (`588` tris) & `sluice_hardware` (`1,652` tris): `square_lathe()` mitered cedar moulding on 4 felt-tipped brass feet, 4 wrap-around beveled brass corner L-brackets with 8 slotted screws, 2 fluted East/West lid tracks + stop pins, 8-point faceted North brass compass rose medallion, and toggleable South `CLEAR QUARTZ` escutcheon plate (`NK-06`).
  - `riffle_bar` (`44` tris) & `sluice_lid` (`860` tris): chamfered cedar dividers with wall-mortise tenons and a 7-slat physical tongue-and-groove cedar shaker lid with burnished dark-brass compass medallion & riveted arched pull handle.
  - Ambient workbench props (`quartz_cluster` `752` tris on terraced dark shale with 11 clear hexagonal spires & `0.00%` amethyst; `brass_loupe` `1,620` tris with teardrop brushed-brass casing, 18-flute knurled barrel & translucent biconvex optical glass; `field_journal` `1,308` tris with 3-ribbed spine, fanned cream pages, brass corners, teal ribbon & hexagonal cedar drafting pencil) + pooled `crystal_mote` (`24` tris) double-terminated shards.
- **Zero-Warning Offline Studio CubeUV Reflection Probe & Micro-PBR (`W6-BL-02`, Ruling 21):** CPU-synthesized `336×256` `THREE.CubeUVReflectionMapping` `DataTexture` delivers warm NW key softbox + zenith catch-light + cool SE fill reflections with **0 WebGL/D3D11/HLSL warnings** (no `PMREMGenerator` shader issues). Per-material `ENV_INTENSITIES` keep `quartz_top` strictly glare-free (`0.08 <= 0.10`, maintaining `>= 7:1` ink contrast) while clearcoat quartz bevels/cluster (`1.15`), brushed antique brass (`0.95`), and optical loupe glass (`1.25`) gleam richly alongside brushed-brass hairline, mitred cedar, saddle-leather, and pocket-floor bump maps.
- **Recessed Pocket-Floor Trace Conduits & Zero Diagonal Corner Poke-Through (`ultra-03-active-4x4.png`, `ultra-05-assay-reveal.png`):** `CONDUIT_3D_METRICS` seats all active trace & Assay paths strictly inside recessed floor grooves (`floorY + 0.058..0.118`, far below 5×5 cube crowns). Both desktop and mobile inspection of diagonal `3×` Twin-Vein Bridge (`NEAR`: `N(10)->E(5)->A(1)->R(2)`) and diagonal Assay `QUARTZ` (`T(3)->Z(7)`) confirm luminous `#4CE3D0`/`#FFFFFF`-cored beams and sculpted outward-normal Assay chevrons tuck cleanly inside the recessed channels with **zero cube bevel corner clipping**.
- **7-Shot Live Ultra 3D Inspection (`ultra-01..07.png`, Desktop & Mobile):**
  - `ultra-01-title.png`: Crisp clear Mount Ida quartz hero, side-by-side 1-click `Quick Dig 4×4` & `Quick Dig 5×5`, `0px` scroll on both desktop & portrait mobile.
  - `ultra-02-tumble-mid.png`: 16 airborne 6-sided sculpted quartz cubes tumbling cleanly above cedar riffle pockets casting soft `2048px` PCF shadows while the round clock stays paused.
  - `ultra-03-active-4x4.png` & `ultra-04-active-5x5-random.png`: Glare-free dark glyphs, sculpted `vein_collar` bezels & corner quartz pips, `OD-W4-03` engraved orientation base-lines strictly on ambiguous letters (`M, W, N, Z, I, O, S, U, C, H, X`), `#7A3B34` Specimen rim pulse, and `0px` Range badge overlap on `QUARTZ | ◇ 2x | ✦ +5 Specimen!`.
  - `ultra-05-assay-reveal.png`: Opaque flat-matte `#969B93` Assay-Dim cubes contrasting sharply against `#F4F6F5` path cubes, recessed Novaculite Rose chevrons, and crisp `◇2` + Step `1..5` pills.
  - `ultra-06-pause-veil.png`: 7-slat beveled cedar `sluice_lid` closed in `0 ms` with burnished compass medallion, riveted handle, unclipped concentric focus ring on `Resume Dig`, `cubesVisible === false`, `0` ARIA cells, and live `gl.readPixels` `maxGray = 69.3` (desktop) / `66.3` (mobile) `< 120`.
  - `ultra-07-settings-quality.png`: 4-way Visual Quality segmented bar (`Auto | Ultra | High | 2.5D`, all `>= 44×44px`) with `Active: Ultra 3D (Blender Sculpted · 2048px Shadows)` readout and `0px` overflow.
- **`?gl=0` / `?quality=25d` Angled 2.5D Fallback Parity (`tt25d-01..03`, `tt25d-vp03-667x320-active-5x5`):** Consistent angled perspective framing (`topTaper = 0.88`, `540 ms` 2.5D cube tumble), beveled clear-quartz silhouettes, glowing 3× Bridge conduits, Random orientation underlines, `>= 44 px` mobile Active `5×5` touch targets, and `1:1` ARIA & drag-trace parity across live hot-switches (`Ultra <-> High <-> 2.5D`).
- **Docked Portrait `5×5` Assay Micro-Anatomy, `CD-WF2-08` Gating & 7-Viewport Fit:** Compact Assay glyphs & corner pills remain crisp and unclipped on `360×560`, `NK-08` filtering gates strictly on true projected DOM `[role="gridcell"]` `min(width, height) >= 44 px`, `0px` overflow holds across `VP-01..VP-07 × S01..S12` at `100%` and `115%` text scale (`CLS === 0.000`), and `?art=0` issues `0` WebP requests with `0px` tray rect drift.

---

## 5. Sibling Visual Separation & `200px` Portal Shelf Check

Inspected side-by-side (`screenshots/latest/desktop/visual-11-shelf-200px.png`, `visual-01-title-painted.png`, `visual-03-active-4x4-painted.png`, `repos/hsg-word-tiles/assets/title.webp`, and `repos/hsg-spa-city-sparkle/README.md`):

| Dimension | **Quartz Scramble** (`hsg-word-grid`) | *Bathhouse Letters* (`hsg-word-tiles`) | *Spa City Sparkle* (`hsg-spa-city-sparkle`) |
|---|---|---|---|
| **Setting & Palette** | Open-air Mount Ida pine-canopy daylight (`#1F3324`), weathered Arkansas cedar (`#3A2C21`), clear colorless quartz (`#EDEAE2`/`#F4F6F5`), restrained Thermal Teal (`#4CE3D0`/`#174A54`) | Warm sunset Bathhouse Row gilded masonry, cream/travertine marble (`#E6D7B5` / `#EFE8DA`), stained-glass springs & walnut counter | Bright multi-hue swap-and-match postcards across 6 vibrant Hot Springs worlds & neon night Central Avenue |
| **Actor Silhouette** | 10 Blender 5.2 LTS sculpted 3D pieces (lapidary chamfered clear Mount Ida quartz cubes, inlaid `vein_collar`, mitered cedar sluice tray, slotted brass L-brackets & compass rose, 7-slat shaker lid, 11-spire quartz cluster, folding loupe & field journal) in Three.js r186 + angled 2.5D fallback (`OD-W5-01..03`) | Square 3D ceramic letter tiles with point numerals on a `15×15` Three.js marble crossword grid | Colorful 3D Blender-rendered cascading gems/specials on a PixiJS match-3 board |
| **`200px` Shelf Readability** | Sunlit white crystal cluster silhouette pops instantly against dark Ouachita forest green; distinct dark-folio title card & Arvo Bold 700 slab-serif wordmark (`visual-11-shelf-200px.png`) | Warm terracotta/gold Bathhouse Row dome & eagle pillars against deep indigo-rose sunset sky (`assets/title.webp`) | Bright colorful gem/postcard composition |

---

## 6. Provenance, Credits & Pending Owner Visual Review

- **In-Game About Credit (Owner Decisions 4, 51, 136 — verified verbatim in `src/index.html`, `src/js/ui.js`, and `visual-08-about-provenance.png`):**
  > *"Painted art generated for the Hot Springs Games collection with AI image tools from prompts kept in the repository."*
- **Per-Batch Provenance:** All 10 generation prompts, model (`gemini-3.1-flash-image`), 1-pilot Nora Holloway anchor, and packing parameters are recorded in [`art-src/PROMPTS.md`](art-src/PROMPTS.md) and [`SAMPLES.md`](SAMPLES.md).
- **Pending Owner Sign-Off (`W3-S1-02`, `OD-W5-03`):** Final visual approval of the 10-asset painted contact sheet (`_game_pipeline/runs/hsg-word-grid/wf-7/wave-3-suites/w3-b03-art-sheet/sheet.png`), the Blender 5.2 Cycles 2×5 contact sheet (`_game_pipeline/runs/hsg-word-grid/wf-7/wave-6-suites/w6-b01-cycles/sheet.png`), and the Wave 6 live Ultra 3D captures (`screenshots/latest/{desktop,mobile}/ultra-01..07.png`).

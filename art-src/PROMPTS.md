# Quartz Scramble (`hsg-word-grid`) — Painted Art Prompts & Generation Provenance

All painted WebP assets in `assets/` were generated for the **Hot Springs Games** collection using AI image tools from the prompts recorded below, following the locked `WF-2`, `WF-3`, and `WF-6` art direction contracts (`315° NW` `4800K` daylight, authentic clear Mount Ida quartz with zero purple amethyst, dark shortleaf-pine shadow grounds `#142117`–`#1F3324`, low-contrast weathered Arkansas cedar `#3A2C21`, human-scale overlays in `art-src/blockouts/`, and strict visual separation from *Bathhouse Letters* and *Spa City Sparkle*).

- **Generator Used**: Google Gemini built-in image generator (`image-generator` subagent / `gemini-3.1-flash-image`; zero fallback generators needed).
- **Generation Date**: `2026-12-03` (Wave 3 · Batch `W3-B03`).
- **Pre-Paint Scale Overlays**: `art-src/blockouts/rival-frame-ref.svg`, `art-src/blockouts/title-scale-ref.svg`.
- **Packing & Pixel Audit Tool**: `tools/build-art.mjs` (`npm run art`), producing WebPs inside `<= 250 KB` boot / `<= 450 KB` total budgets, deterministic `assets/manifest.json`, gitignored review sheet `art-src/sheet.png` (including 256px and 36×36px rival pips), and headless Chromium pixel-statistics verification.

---

## Batch 1 — 1-Pilot Style Anchor Portrait (`OQ-WF6-04`, `CD-WF3-05`)

### 1. `assets/rival-holloway.webp` (Nora Holloway — Mount Ida Crystal Sorter, Tier 2 Pilot)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), 1:1 raw source packed to `256×256` WebP (`<= 25 KB`).
- **Style Anchor Role**: Generated and visually inspected FIRST as the master style reference for all remaining portraits and scenes.
- **Prompt Summary**:
  > Painterly American regionalist / national-park field-guide gouache and oil head-and-shoulders bust of Nora Holloway (mid-30s Mount Ida quartz crystal sorter), angled three-quarters under fixed `315° NW` `4800K` warm daylight against deep dark Ouachita shortleaf-pine forest shadow (`#142117`–`#1F3324`, `L <= 20%`). Three `36×36px`-readable traits inside the central `78%` safe circle: (1) swept-back muted sage-forest cloth headscarf tied at nape; (2) matte aged-brass jeweler's eye-loupe on a thin dark leather strap flipped onto her brow/temple; (3) high-bib clay-dusted weathered tan-canvas sorting apron with dark straps over a field workshirt. Strictly zero hands, zero crystals, zero text, zero borders, zero purple/neon.

---

## Batch 2 — Remaining 3 Fictional Ouachita AI Rival Portraits (Anchored to Nora Holloway Pilot)

### 2. `assets/rival-boone.webp` (Caleb "Creekside" Boone — Weekend Rockhound, Tier 1)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to Nora Holloway pilot (`256×256` WebP, `<= 25 KB`).
- **Prompt Summary**:
  > Square 1:1 painterly gouache/oil head-and-shoulders bust matching the Nora Holloway pilot brushwork, `315° NW` daylight, and dark `#142117`–`#1F3324` Ouachita pine-shadow background. Late-30s approachable Arkansas weekend rockhound with three `36×36px`-readable traits inside the `78%` safe circle: (1) wide soft-drooping weathered tan-canvas outdoor sun-hat tilted ~8°; (2) open-collar earth-tone plaid flannel shirt with knotted rust-terracotta neck bandana; (3) diagonal weathered-canvas creek-pouch shoulder strap across collarbone. Zero hands, text, borders, or purple/neon.

### 3. `assets/rival-vance.webp` (Dr. Evelyn Vance — Ouachita Field Geologist, Tier 3)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to Nora Holloway pilot (`256×256` WebP, `<= 25 KB`).
- **Prompt Summary**:
  > Square 1:1 painterly gouache/oil head-and-shoulders bust matching the Nora Holloway pilot brushwork, `315° NW` daylight, and dark `#142117`–`#1F3324` Ouachita pine-shadow background. Mid-40s composed Ouachita field geologist with three `36×36px`-readable traits: (1) crisp angular dark bob haircut + bold dark-rimmed round field spectacles; (2) structured high-collar weathered khaki field vest with compact matte aged-brass folding hand-lens on a dark lanyard at upper sternum; (3) diagonal 42° rolled weathered-canvas topographic map tube slung behind left shoulder with clean dark-ground separation from bob silhouette. Zero hands, text, borders, or purple/neon.

### 4. `assets/rival-mercer.webp` (Arthur "Old Seam" Mercer — Veteran Sluice Assay Master, Tier 4)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to Nora Holloway pilot (`256×256` WebP, `<= 25 KB`).
- **Prompt Summary**:
  > Square 1:1 painterly gouache/oil head-and-shoulders bust matching the Nora Holloway pilot brushwork, `315° NW` daylight, and dark `#142117`–`#1F3324` Ouachita pine-shadow background. Early-60s weathered veteran Mount Ida assay master with three `36×36px`-readable traits: (1) structured squared flat-crowned dark charcoal-brown wool prospector cap with crisp forward bill; (2) full neatly trimmed high-contrast silver-white beard and silver-streaked brows; (3) heavy oil-darkened leather satchel strap + oversized matte aged-brass assay pocket-watch fob pinned high on upper-chest lapel. Zero hands, text, borders, or purple/neon.

---

## Batch 3 — Boot Backdrops (`<= 250 KB` Combined Boot Budget)

### 5. `assets/bg-title-ouachita.webp` (Title Bench Hero Overlook)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to Nora Holloway pilot (`1280×720` WebP, `<= 120 KB`).
- **Prompt Summary**:
  > 16:9 American regionalist gouache/oil open-air daytime Ouachita Mountains rockhound overlook in Mount Ida / Garland County, Arkansas. Centers a dramatic sunlit cluster of pure clear colorless-white Mount Ida cathedral quartz crystal points (~35–45 cm) on mossy novaculite rock inside the upper-center safe-crop zone (`45% W × 35% H` for dual 16:9 and `<= 30%` portrait banner cropping), framed by shortleaf pine and oak-hickory boughs, layered dark pine mountain ridges, `315° NW` morning sunbeams, and dark weathered cedar workbench planks receding into deep `#142117` shadow across the lower third (with a quiet matte aged-brass sluice box corner off to the right). Strictly zero purple/amethyst, zero caves, zero Victorian bathhouse masonry, zero text/people.

### 6. `assets/bg-table-cedar.webp` (Active Play Weathered Cedar Workbench)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to Nora Holloway pilot (`1280×800` WebP, `<= 80 KB`).
- **Prompt Summary**:
  > Strictly 90° straight-down plan-orthographic top-down painterly illustration of six horizontal dark weathered rough-sawn Arkansas cedar workbench planks (`#2D2219`–`#3A2C21`, calm low-contrast grain, `L <= 24%`, `S <= 26%`) fading smoothly at the outer perimeter into deep pine-forest shadow (`#1F3324`–`#142117`) with restrained dark pine needles tucked into extreme outer corners only. Zero perspective tilt, zero loose rocks/tools/clutter, zero bright knots or glare, zero light tan/parchment tones, zero text or purple hues.

---

## Batch 4 — 4 Specimen Case Tray Header Vignettes (Anchored to `tray-geology` & Nora Pilot)

### 7. `assets/tray-geology.webp` (Tray 1: Geology & Quartz)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to Nora Holloway pilot (`320×180` WebP, `<= 30 KB`).
- **Prompt Summary**:
  > 16:9 painterly field-guide vignette of naturally terminated clear colorless-white Mount Ida quartz crystal points (40–70 mm) resting on dark Ouachita shale, Arkansas red-brown clay, and gray-white novaculite beside a worn matte aged-brass 22 mm folding geologist's loupe (human-scale cue) under `315° NW` warm daylight against softly blurred dark Ouachita shortleaf pines. Strictly zero purple amethyst, caves, neon, hands, or text.

### 8. `assets/tray-springs.webp` (Tray 2: Thermal Springs)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to `tray-geology` (`320×180` WebP, `<= 30 KB`).
- **Prompt Summary**:
  > 16:9 painterly field-guide vignette of an open-air natural steaming Hot Springs Mountain display spring flowing over wet porous drab-gray travertine tufa ledges with pale natural steam wisps, emerald moss, and blue-green thermal algae mats, framed by a weathered dressed-stone curb (18–25 cm), dark wrought-iron vent grate, and small corked clear glass water-sample jar (~9 cm human-scale cue) under `315° NW` daylight against dark Ouachita pines. Zero bathhouse marble, volcanoes, purple hues, people, or text.

### 9. `assets/tray-forest.webp` (Tray 3: Ouachita Forest & Trails)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to `tray-geology` (`320×180` WebP, `<= 30 KB`).
- **Prompt Summary**:
  > 16:9 painterly field-guide vignette of a sun-dappled east-west Ouachita ridge footpath framed by tall shortleaf pines, mossy oak-hickory hardwoods, ferns, layered misty ridges, and the weathered fieldstone-and-cedar-log corner of a rustic 1924 park trail shelter with a wooden hiking staff capped with a matte-brass ferrule leaning against the mossy stone base under `315° NW` daylight. Zero purple sunset, NPS logos, signs/text, people, or borders.

### 10. `assets/tray-history.webp` (Tray 4: Valley History)
- **Generator**: Gemini `image-generator` (`gemini-3.1-flash-image`), anchored to `tray-geology` (`320×180` WebP, `<= 30 KB`).
- **Prompt Summary**:
  > 16:9 painterly field-guide still life on dark weathered Arkansas cedar planks under `315° NW` daylight featuring a beveled pale-gray Arkansas novaculite sharpening whetstone (150×50 mm), a rustic cream-and-ochre salt-glazed stoneware spring-water jug (~18 cm), and a worn closed blank dark-leather field journal in front of a softly out-of-focus mossy arched native-stone creek culvert and deep Ouachita pine shadows. Zero text, logos, people, hands, Victorian marble, or purple hues.

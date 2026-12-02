# Quartz Scramble (`hsg-word-grid`) — Town Content & Specimen Case Research Record

Verified local facts, source citations, conflict resolutions, and the 28-card / 172-word Hot Springs & Ouachita Specimen Case lexicon for **Quartz Scramble**.

All facts below are drawn strictly from the Hot Springs Games shared research corpus (`research/geography-lakes-mountains.md`, `research/bathhouse-row-and-springs.md`, `research/hot-springs-national-park.md`, `research/downtown-and-landmarks.md`, `research/history-timeline.md`, `research/fish-and-wildlife.md`) and the audited Trivia Trail bank (`repos/hsg-trivia/data/questions.json`).

---

## 1. Binding Authenticity & Source-Conflict Resolutions (`OQ-WF6-02`, `CD-WF1-11`)

1. **Official Arkansas State Mineral (1967 — never 1976)**: Governor Winthrop Rockefeller signed **Act 128 on February 22, 1967**, naming **clear quartz crystal** Arkansas's official state mineral (Encyclopedia of Arkansas: Official State Mineral, `hs-0129`). The erroneous 1976 date from a secondary tourism listing is banned by `tools/check-facts.mjs`.
2. **Clear Mount Ida Quartz (never natural Arkansas amethyst)**: Mount Ida / Montgomery County crystals are famous for optical clarity. Stylized refraction in-game uses clear/cool-teal mineral cues only and never claims natural Arkansas amethyst (`CD-WF1-11`).
3. **Non-Volcanic Geothermal Heating**: Hot Springs' ~47 thermal springs (~143°F, >700,000 gal/day) are heated by the **geothermal gradient** (non-volcanic), with USGS tritium and carbon-14 dating placing the preponderance of rainwater at about 4,400 years old (`hs-0145`, `hs-0148`, `hs-0149`).
4. **Source-Conflict Resolution 1 — Hot Springs Creek Arch (`AR-VH-01`)**: Sources in `research/geography-lakes-mountains.md` conflict on exact completion years (`1882–83` vs. `1882–84` vs. `1886`). Per ratified Owner Decision `OQ-WF6-02`, card `AR-VH-01` uses the verified non-conflicted phrasing **`"enclosed under Central Avenue in the 1880s"`**, and `tools/check-facts.mjs` bans unhedged conflict years in card copy.
5. **Source-Conflict Resolution 2 — Music Mountain Elevation (`AR-OF-02`)**: Sources conflict between `1,405 ft` (NPS) and `1,418 ft` (SummitPost). Per ratified Owner Decision `OQ-WF6-02`, card `AR-OF-02` uses the verified non-conflicted phrasing **`"Sunset Trail's high ridge on Music Mountain"`**, and `tools/check-facts.mjs` bans unhedged elevation figures in card copy.
6. **Legends Explicitly Labeled (`AR-VH-07`)**: Tales that Hernando de Soto visited the springs in 1541 are explicitly labeled as unproven local legend (`hs-0471`).
7. **Owner Decision 52 Pre-Ship Review Gate**: All 28 cards in `data/specimens.json` carry `"ownerReviewed": false` until the owner reviews the complete 28-card packet prior to shipping (`tools/check-facts.mjs --release` fails until every card is `ownerReviewed: true`).
8. **100% ENABLE Dictionary Law (`CD-WF1-05`)**: Every one of the 172 Specimen trigger words is strictly present in public-domain `enable1.txt` (minus `data/blocklist.txt`), `4..10` letters long (zero generic 3-letter filler like `HOT`/`MUD`/`WET`/`SUN`), and mapped many-to-one with zero word-length hints in `habitatWhisper` (`CD-WF2-11`). Proper regional names (*Ouachita*, *Mount Ida*, *Quapaw*, *Caddo*, *Magnet Cove*) live exclusively in Specimen Case field notes.

---

## 2. Complete 28-Card Specimen Case Roster (4 Trays × 7 Cards)

### Tray 1: Geology & Quartz (`geology`, `AR-GQ-01` .. `AR-GQ-07`, Vignette: `tray-geology.webp`)

| Card ID | Title | Stamp | Trigger Words (ENABLE) | Primary Source |
|---|---|---|---|---|
| `AR-GQ-01` | Clear Mount Ida Quartz | `quartz-point` | `QUARTZ`, `CRYSTAL`, `SPIRE`, `SHEEN`, `GLINT`, `CLEAR`, `POINT` | [EOA: Official State Mineral](https://encyclopediaofarkansas.net/entries/official-state-mineral-3138/) (`hs-0129`) |
| `AR-GQ-02` | Arkansas Novaculite | `novaculite-blade` | `NOVACULITE`, `WHETSTONE`, `HONE`, `BLADE`, `WHET`, `RAZOR`, `ARROW`, `SHARP` | [EOA: Novaculite](https://encyclopediaofarkansas.net/entries/novaculite-2220/) (`hs-0143`, `hs-0472`) |
| `AR-GQ-03` | Bigfork Chert & Shale | `novaculite-blade` | `CHERT`, `SHALE`, `STRATA`, `LAYER`, `CRAG`, `FOLD` | [USGS PP 1044-C](https://npshistory.com/publications/geology/pp/1044-C/abstract.htm) (`hs-0150`) |
| `AR-GQ-04` | Ouachita Crystal Veins | `quartz-point` | `VEIN`, `RIFT`, `BAND`, `FLOAT`, `SILICA`, `FISSURE` | [Wikipedia: Lake Ouachita](https://en.wikipedia.org/wiki/Lake_Ouachita) |
| `AR-GQ-05` | Druse & Crystal Clusters | `druse-cluster` | `DRUSE`, `GEODE`, `PRISM`, `FACET`, `SCREE` | [EOA: World Championship Quartz Crystal Dig](https://encyclopediaofarkansas.net/entries/World-Championship-Quartz-Crystal-Dig-4414) |
| `AR-GQ-06` | Magnet Cove Minerals | `druse-cluster` | `MAGNET`, `MAGNETITE`, `RUTILE`, `LODESTONE`, `CORE`, `MINERAL` | [Wikipedia: Magnet Cove](https://en.wikipedia.org/wiki/Magnet_Cove,_Arkansas) (`hs-0180`) |
| `AR-GQ-07` | Prospector's Sluice & Quarry | `sluice-box` | `SLUICE`, `QUARRY`, `MINE`, `MINER`, `SIEVE`, `ASSAY` | [Arkansas Archeological Survey](https://archeology.uark.edu/wp-content/uploads/2021/07/Arkansas-Novaculite.pdf) (`hs-0012`) |

### Tray 2: Thermal Springs (`springs`, `AR-TS-01` .. `AR-TS-07`, Vignette: `tray-springs.webp`)

| Card ID | Title | Stamp | Trigger Words (ENABLE) | Primary Source |
|---|---|---|---|---|
| `AR-TS-01` | Forty-Seven Thermal Springs | `steam-plume` | `SPRING`, `SPRINGS`, `THERMAL`, `STEAM`, `BOIL`, `VENT` | [NPS: Display Spring](https://www.nps.gov/places/maurice-historic-display-spring.htm) (`hs-0146`, `hs-0147`, `hs-0148`) |
| `AR-TS-02` | Four-Thousand-Year Rainwater | `steam-plume` | `RAINWATER`, `AQUIFER`, `FAULT`, `FAULTS`, `HEAT`, `DEPTH`, `SINK` | [USGS PP 1044-C](https://npshistory.com/publications/geology/pp/1044-C/abstract.htm) (`hs-0145`, `hs-0149`) |
| `AR-TS-03` | Tufa Terraces & Evaporite | `tufa-terrace` | `TUFA`, `TRAVERTINE`, `SINTER`, `STONE`, `CRUST`, `LEDGE`, `ROCK` | [NPS: What is tufa?](https://www.nps.gov/hosp/learn/photosmultimedia/tufa.htm) (`hs-0156`) |
| `AR-TS-04` | Blue-Green Thermal Algae | `tufa-terrace` | `ALGAE`, `MOSS`, `FLORA`, `POOL`, `DIATOM` | [NPS: Thermophiles](https://www.nps.gov/hosp/learn/thermophiles.htm) (`hs-0548`) |
| `AR-TS-05` | Display Spring & Thermal Cascade | `steam-plume` | `VAPOR`, `CASCADE`, `BASIN`, `GRATE`, `MIST`, `GUSH` | [NPS: Display Spring](https://www.nps.gov/places/maurice-historic-display-spring.htm) (`hs-0120`) |
| `AR-TS-06` | Free Jug Fountains & Cold Springs | `tufa-terrace` | `FOUNTAIN`, `SPOUT`, `JUGS`, `PURE`, `WATER`, `POUR`, `GLASS` | [NPS: Experience the Water](https://www.nps.gov/hosp/planyourvisit/thermal-springs.htm) (`hs-0092`, `hs-0157`) |
| `AR-TS-07` | Alpha & Beta Faults and Baths | `steam-plume` | `BATH`, `BATHS`, `SOAK`, `TUBS`, `WARM`, `TONIC`, `TOWEL` | [NPS: Display Spring](https://www.nps.gov/places/maurice-historic-display-spring.htm) (`hs-0151`, `hs-0152`) |

### Tray 3: Ouachita Forest & Trails (`forest`, `AR-OF-01` .. `AR-OF-07`, Vignette: `tray-forest.webp`)

| Card ID | Title | Stamp | Trigger Words (ENABLE) | Primary Source |
|---|---|---|---|---|
| `AR-OF-01` | East-West Ouachita Ridges | `pine-cone` | `PINE`, `RIDGE`, `BARK`, `PITCH`, `CANOPY` | [EOA: Ouachita Mountains](https://encyclopediaofarkansas.net/entries/ouachita-mountains-442/) (`hs-0168`) |
| `AR-OF-02` | Sunset Trail & Music Mountain | `pine-cone` | `TRAIL`, `SUNSET`, `PEAK`, `SLOPE`, `SUMMIT` | [NPS: Sunset Trail](https://www.nps.gov/hosp/planyourvisit/sunset-trail.htm) (`hs-0160`, `hs-0161`, `hs-0162`) |
| `AR-OF-03` | Old-Growth Oaks & Maple-Leaf Oak | `pine-cone` | `OAKS`, `MAPLE`, `HICKORY`, `GROVE`, `FERN` | [Wikipedia: Ouachita Mountains](https://en.wikipedia.org/wiki/Ouachita_Mountains) (`hs-0170`) |
| `AR-OF-04` | Rustic 1924 Trail Shelters | `sluice-box` | `CEDAR`, `SHELTER`, `CABIN`, `TIMBER`, `LOGS` | [HMdb Marker 234366](https://www.hmdb.org/m.asp?m=234366) |
| `AR-OF-05` | Gulpha Gorge & Pink Blazes | `stone-arch` | `GORGE`, `CREEK`, `STREAM`, `PATH`, `GLADE`, `VALE` | [NPS: HSNP Trails](https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm) (`hs-0115`, `hs-0166`) |
| `AR-OF-06` | Ouachita Lakes & Winter Eagles | `pine-cone` | `LAKE`, `EAGLE`, `ISLAND`, `TAILRACE` | [Wikipedia: Lake Ouachita](https://en.wikipedia.org/wiki/Lake_Ouachita) (`hs-0121`, `hs-0123`, `hs-0126`, `hs-0175`) |
| `AR-OF-07` | Ouachita Wildlife & Clear-Water Bass | `pine-cone` | `BASS`, `TROUT`, `BREAM`, `CRAPPIE`, `WALLEYE`, `TURKEY` | [Wikipedia: HSNP](https://en.wikipedia.org/wiki/Hot_Springs_National_Park); AGFC (`hs-0173`) |

### Tray 4: Valley History (`history`, `AR-VH-01` .. `AR-VH-07`, Vignette: `tray-history.webp`)

| Card ID | Title | Stamp | Trigger Words (ENABLE) | Primary Source |
|---|---|---|---|---|
| `AR-VH-01` | Hot Springs Creek Arch | `stone-arch` | `ARCH`, `TUNNEL`, `CULVERT`, `DRAIN`, `STREET` | [NPS: History & Culture](https://www.nps.gov/hosp/learn/historyculture/index.htm) (`hs-0117`, `hs-0159`) |
| `AR-VH-02` | 1832 Federal Reservation | `stone-arch` | `RESERVE`, `PARK`, `DEED`, `TITLE`, `OATH`, `COURT`, `TREATY` | [NPS: History & Culture](https://www.nps.gov/hosp/learn/historyculture/index.htm) (`hs-0001`, `hs-0002`, `hs-0033`, `hs-0034`) |
| `AR-VH-03` | Bathhouse Row Landmarks | `stone-arch` | `BATHHOUSE`, `DOME`, `CUPOLA`, `MARBLE`, `BRASS`, `PANEL` | [NPS: Bathhouse Row](https://www.nps.gov/hosp/learn/historyculture/bathhouse-row.htm) (`hs-0093`, `hs-0098`) |
| `AR-VH-04` | The Grand Promenade | `stone-arch` | `PROMENADE`, `MAGNOLIA`, `TERRACE`, `LAWN`, `PAVE`, `SHADE`, `ARBOR`, `CURB`, `STROLL` | [NPS: HSNP Trails](https://www.nps.gov/hosp/planyourvisit/hot-springs-and-north-mountain-trails.htm); [Wikipedia: Bathhouse Row](https://en.wikipedia.org/wiki/Bathhouse_Row) (`hs-0086`, `hs-0163`) |
| `AR-VH-05` | Diamond Jo's Narrow-Gauge Rail | `sluice-box` | `RAILROAD`, `TRAIN`, `STAGE`, `DEPOT`, `WAGON`, `GAUGE`, `AXLE` | [EOA: Hot Springs Railroad](https://encyclopediaofarkansas.net/entries/hot-springs-railroad-14157) |
| `AR-VH-06` | Mountain Towers & Valley Fires | `stone-arch` | `TOWER`, `FIRE`, `HOTEL`, `BRICK`, `BELL`, `SMOKE` | [NPS: Mountain Tower](https://www.nps.gov/places/hot-springs-mountain-tower.htm) (`hs-0071`, `hs-0099`) |
| `AR-VH-07` | Dunbar-Hunter & Valley Legends | `sluice-box` | `GARLAND`, `FRONTIER`, `LEGEND`, `BOAT`, `DIARY`, `COIN`, `SCOUT` | [EOA: Hunter-Dunbar](https://encyclopediaofarkansas.net/entries/hunter-dunbar-expedition-2205/) (`hs-0003`, `hs-0004`, `hs-0471`) |

---

## 3. Fictional AI Rivals Disclosure (`OQ-WF6-04`)

All four AI Rivals are 100% fictional adult Ouachita prospecting personas—zero real living people, minors, or trademarks:
- Tier 1: **Caleb "Creekside" Boone** (Weekend Rockhound)
- Tier 2: **Nora Holloway** (Mount Ida Crystal Sorter)
- Tier 3: **Dr. Evelyn Vance** (Ouachita Field Geologist)
- Tier 4: **Arthur "Old Seam" Mercer** (Veteran Sluice Assay Master)

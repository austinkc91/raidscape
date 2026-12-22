# Raidscape GLB model credits

Game models live in this folder (`assets/models/`). Every model is a self-contained `.glb`
(geometry, vertex colours and a shared texture atlas).

## Home-grown ground textures (no external assets)

The ground material set under `assets/models/ground/` is **original, home-grown art** painted from
scratch for Raidscape by the headless Blender generator `tools/blender/rs_ground_assets.py`. It is a
1024×1024 4×4 albedo atlas (`ground_atlas.png` — grass, dirt, cobblestone, weathered stone, bark,
timber, plaster, thatch, slate, metal, moss, foliage, mud, cloth, paint and sand cells, 204 px
content tile with a 26 px wrap border) with a matching tangent-space normal map (`ground_normal.png`)
and roughness map (`ground_rough.png`), plus `assets/models/ground/manifest.json`. In the game
`initAtlas` in `js/scene3d.js` loads these textures at init and maps them onto terrain, roads, pads,
mud pools and dungeon floors through the patched standard-material shader (per-tile UV repeat,
normal mapping, roughness, macro-noise wash).

Rebuild the textures with Blender 5.x:

```sh
blender --background --python tools/blender/rs_ground_assets.py -- --atlas-only
```

## Home-grown nature models (no external assets)

The nature models under `assets/models/nature/` (trees, bushes, flowering bushes, ferns,
mushrooms, reeds, grass tufts/clumps, flower sprigs/patches, pebbles, shore rocks, boulders,
cliff outcrops and fallen logs) are **original, home-grown models** built from scratch for
Raidscape by the headless Blender generator `tools/blender/rs_nature_models.py`. They are not
derived from any downloaded asset pack. The generator paints a shared 1024×1024 4×4 texture atlas
(`assets/models/nature/nature_atlas.png` — bark, pale bark, pine needles, oak leaves, stone, moss,
wood, petals, mushroom, reed, grass, crystal, shore stone, pebbles) with a matching tangent-space
normal map (`assets/models/nature/nature_normal.png`), and builds each model's smooth-shaded mesh
(ridged bark tubes, leaf-card foliage fans, needle-fringed pine boughs, hexagonal crystal prisms,
moss cushions and grass blades), normals and per-vertex tints procedurally, then assembles the
`.glb` by hand (base-colour + normal textures, `doubleSided`, metallic 0, roughness 0.88).

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_nature_models.py --
# optional: --only tree_pine,bush  --previews /tmp/rs_nature/previews  --size 640  --no-export  --atlas-only
```

This writes the 19 `.glb` files, the atlas/normal textures plus `assets/models/nature/manifest.json`
(bounds, triangle counts, canopy descriptors). `--no-export` writes the textures and previews only;
`--atlas-only` regenerates the textures without building models.

## Home-grown building, ruin and bridge models (no external assets)

The 34 models under `assets/models/buildings/` are **original, home-grown models** built from
scratch for Raidscape by the headless Blender generator `tools/blender/rs_building_models.py`.
They cover the village and town buildings (thatched/slate/red/ruined cottages, sawmill and
fishmonger taverns, smithy, guardhouse, chapel, four market stalls, well, fountain, lamppost,
bench, watchtower), the crumbling ruin kit (long/low/corner ruin walls, tall/short pillars, ruin
arch, road arch, lookout ruin), the river bridge and creek footbridge, and the town curtain-wall
kit (wall bay, red/teal-roof towers, gate pier, gate leaf and gate threshold). The generator
paints a shared 1024×1024 4×4 texture atlas (`assets/models/buildings/buildings_atlas.png` —
stone, pale stone, plaster, timber, slate, thatch, red roof, brick, moss, foliage, iron, gold,
glass, blue glass, water, cloth) with a matching tangent-space normal map
(`assets/models/buildings/buildings_normal.png`), builds each model's smooth-shaded mesh
(beveled stone courses, lathe drums, thatch/slate roof courses, timber frames, lanterns, banners,
ivy/moss and flowers), normals and per-vertex tints procedurally, and assembles the `.glb` by hand
(base-colour + normal textures, `doubleSided`, metallic 0, roughness 0.88).

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_building_models.py --
# optional: --only cottage_thatch,town_tower_red  --previews /tmp/rs_buildings/previews  --size 420  --no-export  --atlas-only
```

This writes the 34 `.glb` files, the atlas/normal textures plus
`assets/models/buildings/manifest.json` (bounds, triangle counts, base depths, origin offsets and
authored metadata).

## Home-grown props, containers and dungeon entrances (no external assets)

The 26 models under `assets/models/props/` are **original, home-grown models** built from scratch
for Raidscape by the headless Blender generator `tools/blender/rs_prop_models.py`. They cover the
town/outdoor props (wood fence, signpost, hedge, abandoned cart, hay bale, trough, fishing dock,
shrine, signal fire, stone-ring campfire and brazier), the containers (treasure chest base + hinged
lid + locked chain overlay, barrel, crate, key-cache base + lid + floating key emblem, lectern
journal base + book, crystal shrine base + crystal cluster) and the dungeon entrances (cave mouth,
crypt entrance and timber mine adit). The generator paints a shared 1024×1024 4×4 texture atlas
(`assets/models/props/props_atlas.png` — wood, dark wood, pale wood, stone, pale stone, dark stone,
moss, foliage, iron, gold, cloth, thatch, paint, water, leather, crystal) with a matching
tangent-space normal map (`assets/models/props/props_normal.png`), builds each model's smooth-shaded
mesh (rounded beveled timber and stone forms, lathe columns, rock-blob boulders, faceted crystal
prisms, moss cushions, ivy, flowers and grass tufts), normals and per-vertex tints procedurally,
and assembles the `.glb` by hand (base-colour + normal textures, `doubleSided`, metallic 0,
roughness 0.88). `props/*` models are authored at their placement origin (ground y=0 with hinge,
flame and overlay anchors at the authored positions) and are merged with `keepOrigin`, so the
hinged chest lids, floating key emblem and lectern book line up with the in-game transforms.

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_prop_models.py --
# optional: --only shrine,cave_mouth  --previews /tmp/rs_props/previews  --size 480  --no-export  --atlas-only
```

This writes the 26 `.glb` files, the atlas/normal textures plus
`assets/models/props/manifest.json` (bounds, triangle counts, authored metadata such as hinge,
fire-anchor and footprint values). `--no-export` writes the textures and previews only;
`--atlas-only` regenerates the textures without building models.

## Home-grown player hero (no external assets)

The rigged player hero under `assets/models/hero/adventurer.glb` is an **original, home-grown model**
built from scratch for Raidscape by the headless Blender generator
`tools/blender/rs_hero_models.py`. It is a 19-joint, 8-clip (`Idle`, `Walk`, `Run`, `Melee`,
`Cast`, `Bow`, `Hit`, `Death`) adventurer (~168 world units tall) with skin-bound, smooth-shaded
geometry for the body, hooded cloak, cape, pendant, ring, quiver, kite/round shields (plus a
back-mounted round shield for bows) and weapons for the magic (wand, orb, staff, tome), melee
(sword, scimitar, axe, mace) and ranged (short, long and storm bows) families. Equipped armour
is authored in three home-grown gear families so the worn pieces follow the equipped tier: forged
steel plate (helm, platebody, platelegs, gauntlets, boots), pale woven robe cloth (hood, robe,
robe leggings, gloves, boots) and tan leather hide (coif, jerkin, chaps, bracers, boots), each
finished with gold trim, brass hardware and gem fittings. The generator paints a shared
1024×1024 4×4 texture atlas (`assets/models/hero/hero_atlas.png` — skin, hair, cloth, leather,
dark leather, plate, gold, metal, wood, gem, fur, weave, iron, brass, cloth dark and glow cells)
with a matching tangent-space normal map (`assets/models/hero/hero_normal.png`), builds the
meshes, normals and per-vertex tints procedurally, and hand-assembles the `.glb` (base-colour +
normal textures, `doubleSided`, metallic 0, roughness 0.78–0.97, 56 matte materials, 34 meshes,
136,141 triangles, ~6.0 MB). In the game the rig is cloned with `THREE.SkeletonUtils.clone()` and
its gear meshes are selected by tier family and tinted to match the equipped loadout
(`createHeroRig`/`applyHeroGear`/`heroGearFamily` in `js/scene3d.js`); the hand-built articulated
wizard rig remains as the fallback while the GLB loads.

Rebuild it with Blender 5.x:

```sh
blender --background --python tools/blender/rs_hero_models.py --
# optional: --previews /tmp/rs_hero/previews  --size 640  --no-export  --atlas-only
```

This writes `assets/models/hero/adventurer.glb`, the atlas/normal textures plus
`assets/models/hero/manifest.json` (bounds, joint/clip counts and triangle totals). `--no-export`
writes the textures and previews only; `--atlas-only` regenerates the textures without building the
model.

## Home-grown enemy, elite and boss models (no external assets)

The 12 rigged enemy models under `assets/models/enemies/` (skeleton, zombie, goblin, spider,
raider, wraith, cultist, golem, lich, Goblin Warlord, Elder Treant and Wolf Matriarch) are
**original, home-grown models** built from scratch for Raidscape by the headless Blender generator
`tools/blender/rs_enemy_models.py`. Each has a distinct silhouette, smooth-shaded skin-bound
meshes (bone, flesh, shroud, cloth, leather, metal, wood, leaf, fur, stone, chitin and glow
surfaces), and 8 animation clips driven by the combat enemy state (`Idle`, `Walk`, `Alert`,
`Attack`, `Cast`, `Slam`, `Hit`, `Death`). The generator paints a shared 1024×1024 4×4 texture
atlas (`assets/models/enemies/enemy_atlas.png` — bone, flesh, green skin, skin, crimson, shroud,
dark cloth, leather, metal, trim, wood, leaf, fur, stone, chitin, glow) with a matching
tangent-space normal map (`assets/models/enemies/enemy_normal.png`), builds the rigged meshes,
normals and per-vertex tints procedurally, and hand-assembles each `.glb` (two matte materials,
`EnemyBody` and `EnemyTrim`, metallic 0, roughness 0.86/0.76, `doubleSided`). In the game the rigs
are cloned with `THREE.SkeletonUtils.clone()` into a per-kind pool and driven from the enemy
animation state (`_updateEnemyGlb` in `js/scene3d.js`); elites and champions are scaled up and
tinted in their rank colour, and the hand-built enemy bodies remain as the fallback while the
GLB loads.

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_enemy_models.py --
# optional: --only skeleton,lich  --previews /tmp/rs_enemies/previews  --size 640  --no-export  --atlas-only
```

This writes the 12 `.glb` files, the atlas/normal textures plus
`assets/models/enemies/manifest.json` (bounds, bones, clips, triangle counts and durations).
`--no-export` writes the textures and previews only; `--atlas-only` regenerates the textures
without building models.

## Home-grown loot, gathering-node and combat FX models (no external assets)

The 46 models under `assets/models/fx/` are **original, home-grown models** built from scratch
for Raidscape by the headless Blender generator `tools/blender/rs_fx_models.py`. They cover:
loot silhouettes resting on the ground pile (`loot_pile` mound plus 30 item kinds — coins, gem,
potion, rune, scroll, sword, scimitar, axe, mace, staff, wand, orb, tome, bow, shield, helm,
cuirass, greaves, boots, gloves, ring, amulet, cape, ingot, logs, herb, fish, key, arrows, ore),
the five gathering-node models (`node_ore`, `node_scrap`, `node_wood`, `node_herb`, `node_fish`),
and the combat FX meshes (`slash` crescent, `comet` spell head/tail, fletched `arrow`, 8-ray
`spark`, 3D twinkle `glint`, 12-ray `burst` starburst, layered `flame`, ember-veined `meteor`
rock, chipped `debris` shard and ambient `mote` firefly). The generator paints a shared
1024×1024 4×4 texture atlas (`assets/models/fx/fx_atlas.png` — wood, dark wood, pale wood, stone,
pale stone, dark stone, moss, foliage, iron, gold, cloth, thatch, paint, water, leather, crystal)
with a matching tangent-space normal map (`assets/models/fx/fx_normal.png`), builds each model's
smooth-shaded mesh (rounded beveled timber and stone forms, rock-blob mounds, faceted crystals,
leaf cards, grass tufts, carved weapon silhouettes, glow ray stars and flame tongues), normals
and per-vertex tints procedurally, and hand-assembles each `.glb` (matte models use the atlas +
normal map, `doubleSided`, metallic 0, roughness 0.88; additive FX models — slash, comet, spark,
glint, burst, flame, mote — carry vertex colours only so they glow through additive instancing).
`fx/*` models are merged with `keepOrigin`: loot piles and items sit on the ground (y≥0), FX
meshes keep their origin pivots, and the flame anchors at its base.

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_fx_models.py --
# optional: --only slash,loot_pile  --previews /tmp/rs_fx/previews  --size 640  --no-export  --atlas-only
```

This writes the 46 `.glb` files, the atlas/normal textures plus `assets/models/fx/manifest.json`
(bounds, triangle counts, additive flags and authored metadata). `--no-export` writes the textures
and previews only; `--atlas-only` regenerates the textures without building models.

## Home-grown dungeon interior models (no external assets)

The 35 models under `assets/models/dungeons/` are **original, home-grown models** built from
scratch for Raidscape by the headless Blender generator `tools/blender/rs_dungeon_models.py`.
They dress the cave, crypt and mine dungeon interiors: coursed perimeter walls
(`wall_*`, `wall_low_*`, `wall_parapet_*`, `corner_*`), engaged pillars, grand doorway and
exit arches (`arch_doorway_*`, `arch_exit_*`), wall and stone-ring campfires
(`brazier_dungeon`, `campfire_dungeon`), mine dressing (`mine_rail`, `mine_cart`,
`ore_heap`, `crystal_cluster`), crypt dressing (`rune_ring`, `rune_sigil`, `crypt_tomb`)
and cave dressing (`moss_clump`, `puddle`, `pebble_cluster`), plus the floor-trap kit
(`trap_plate`, `trap_spikes`). The generator paints a shared 1024×1024 4×4 texture atlas
(`assets/models/dungeons/dungeon_atlas.png` — flagstone, marble, stone, pale stone, dark
stone, moss, foliage, wood, dark wood, iron, gold, cloth, paint, water, crystal and ember
cells, 240 px periodic tile padded by 8 px) with a matching tangent-space normal map
(`assets/models/dungeons/dungeon_normal.png`) and roughness map
(`assets/models/dungeons/dungeon_rough.png`), builds each model's smooth-shaded mesh
(beveled stone courses, merlons, lathe pillars, arch voussoirs and springing, iron rails and
timber sleepers, faceted crystal clusters, carved tombs, rune rings, moss cushions, water
puddles and spike cones), normals and per-vertex tints procedurally, and hand-assembles each
`.glb` (base-colour + normal textures, `doubleSided`, metallic 0, roughness 0.88). The models
are authored at their placement origin (front faces at the floor edge, flame anchors at the
brazier bowl / campfire pyre) and merged with `keepOrigin`; the dungeon floor mesh is painted
from the same atlas by the `_dungeonMat` shader in `js/scene3d.js`, while `js/dungeons.js`
places the walls, arches, pillars, braziers and dressing with matching colliders and
per-kind scatter.

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_dungeon_models.py --
# optional: --only wall_cave,rune_ring  --previews /tmp/rs_dungeons/previews  --size 480  --no-export  --atlas-only
```

This writes the 35 `.glb` files, the atlas/normal/roughness textures, `atlas.json` and
`assets/models/dungeons/manifest.json` (bounds, triangle counts and authored metadata such as
front offsets, pillar positions, fire anchors, ring radii and footprints). `--no-export` writes
the textures and previews only; `--atlas-only` regenerates the textures without building models.

## Home-grown mountain, cliff and pass models (no external assets)

The 11 models under `assets/models/mountains/` are **original, home-grown models** built from
scratch for Raidscape by the headless Blender generator `tools/blender/rs_mountain_models.py`.
They frame the world with real elevation: tiered craggy massif ridges and snow-dusted ridges
(`mountain_ridge`, `mountain_ridge_snow`), high summit peaks with cornices and ice crystals
(`mountain_peak`, `mountain_peak_snow`), stratified cliff walls with buttress ribs
(`cliff_wall`, `cliff_wall_tall`), sculpted rock faces (`rock_face`), a rune-carved mountain-pass
arch (`pass_arch`), banner-topped fire cairns (`pass_cairn`), crystal ore-vein ledges
(`ore_ledge`) and terraced grassy plateau rims (`plateau_ledge`). The generator paints a shared
1024×1024 4×4 texture atlas (`assets/models/mountains/mountain_atlas.png` — rock, dark rock,
pale rock, strata, shale, snow, ice, moss, turf, ore, crystal, lichen, wood, cloth, iron and gold
cells) with a matching tangent-space normal map (`assets/models/mountains/mountain_normal.png`),
builds each model's smooth-shaded mesh (sculpted rock strata, grassy/mossy ledges, snow
cornices, carved arch voussoirs, crystal prisms and grass tufts), normals and per-vertex tints
procedurally, and hand-assembles each `.glb` (base-colour + normal textures, `doubleSided`,
metallic 0, roughness 0.88). The models are authored at their placement origin (foot ring at
y=0 with skirts plunging below for terrain burial, fire anchors at the cairn bowl) and are
merged with `keepOrigin`. In the game they dress the northern, eastern, western and southern
mountain walls, the Frostpeak summit and Ember Crag peaks, the Frostpeak Pass cliff walls,
arches, cairns, ore ledges and summit plateaus (`_buildMountains` in `js/world.js`), while
`RS.Mountains` in `js/data.js` raises the terrain into terraced humps and the 3D terrain shader
in `js/scene3d.js` blends rock and snow tiles onto the raised slopes.

Rebuild them with Blender 5.x:

```sh
blender --background --python tools/blender/rs_mountain_models.py --
# optional: --only mountain_ridge,mountain_peak_snow  --previews /tmp/rs_mountains/previews  --size 640  --no-export  --atlas-only
```

This writes the 11 `.glb` files, the atlas/normal textures plus
`assets/models/mountains/manifest.json` (bounds, triangle counts, footprint radii, heights,
fire anchors and snow flags). `--no-export` writes the textures and previews only;
`--atlas-only` regenerates the textures without building models.

## CC0 staged characters

The remaining staged models (three rigged characters) are built from the CC0 catalog at
`~/raidscape-loop/assets-cc0/` with the headless Blender pipeline in
`tools/blender/rs_asset_pipeline.py` and the config in `tools/blender/assets.json`.
The pipeline normalises materials, sizes, origins and animation clips for the game;
`assets/models/manifest.json` records the source, bounds and processing options for each model and
mirrors the home-grown ground, nature, building, props, enemy, fx, dungeon and mountain
manifests. The player hero, all enemy models, all dungeon interior models and all mountain, cliff
and pass models are not staged CC0 models; they are home-grown and covered by the sections above.

All source packs are released under **CC0 1.0 Universal (public domain)** — see
`~/raidscape-loop/assets-cc0/licenses/` for the full license texts.

| Pack | Author | Source | Models staged |
|---|---|---|---|
| KayKit Adventurers Character Pack 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 | Mage, Knight, Rogue_Hooded rigged characters (`characters/`) |

Original downloads are kept in `~/raidscape-loop/assets-cc0/_src/` (not shipped with the game).

## Rebuilding the staged models

```sh
blender --background --python tools/blender/rs_asset_pipeline.py -- batch tools/blender/assets.json \
  --out-root assets/models --report assets/models/manifest.json
```

Other pipeline commands: `inspect <file.glb>`, `preview <file.glb> <out.png>`, and `process <in.glb> <out.glb> ...`
(recolour, texture palette/desize, animation trimming, decimation, joining, scale/re-origin).
Models added to `assets/models/` also need entries in `MODEL_ASSETS`/`PROP_MODELS`/`VEG_MODELS`
(or `STRUCT_MODEL_IDS`, `CONTAINER_MODEL_IDS`, or the FX/loot-silhouette loaders in
`js/scene3d.js`) and in the `sw.js` precache list. Note that `tools/blender/assets.json` contains no nature, building, props, hero, enemy, fx, dungeon or mountain
entries, so the catalog batch cannot overwrite the home-grown ground, nature, building, prop, hero,
enemy, fx, dungeon or mountain assets.

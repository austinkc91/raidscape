# Raidscape GLB model credits

Game models live in this folder (`assets/models/`). Every model is a self-contained `.glb`
(geometry, vertex colours and a shared texture atlas).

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

## CC0 staged models

Buildings, props, rigged characters and rigged enemies are staged from the CC0 catalog at
`~/raidscape-loop/assets-cc0/` with the headless Blender pipeline in
`tools/blender/rs_asset_pipeline.py` and the config in `tools/blender/assets.json`.
The pipeline normalises materials, sizes, origins and animation clips for the game;
`assets/models/manifest.json` records the source, bounds and processing options for each model.

All source packs are released under **CC0 1.0 Universal (public domain)** — see
`~/raidscape-loop/assets-cc0/licenses/` for the full license texts.

| Pack | Author | Source | Models staged |
|---|---|---|---|
| KayKit Medieval Hexagon Pack 1.0 | Kay Lousberg (www.kaylousberg.com) | https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0 | cottages, tavern, smithy, guardhouse, chapel, watchtower, ruin cottage, wall, bridge (`buildings/`) |
| KayKit Medieval Props (part of Hexagon Pack 1.0) | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0 | crate, sack (`props/`) |
| KayKit Dungeon Pack Remastered 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 | chests, barrel, torch, key (`props/`) |
| Kenney Survival Kit | Kenney | https://kenney.nl | signpost (`props/`) |
| KayKit Adventurers Character Pack 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 | Mage, Knight, Rogue_Hooded rigged characters (`characters/`) |
| KayKit Skeletons Character Pack 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 | Skeleton_Warrior, Skeleton_Mage rigged enemies (`enemies/`) |

Original downloads are kept in `~/raidscape-loop/assets-cc0/_src/` (not shipped with the game).

## Rebuilding the staged models

```sh
blender --background --python tools/blender/rs_asset_pipeline.py -- batch tools/blender/assets.json \
  --out-root assets/models --report assets/models/manifest.json
```

Other pipeline commands: `inspect <file.glb>`, `preview <file.glb> <out.png>`, and `process <in.glb> <out.glb> ...`
(recolour, texture palette/desize, animation trimming, decimation, joining, scale/re-origin).
Models added to `assets/models/` also need entries in `MODEL_ASSETS`/`PROP_MODELS`/`VEG_MODELS`
in `js/scene3d.js` and in the `sw.js` precache list. Note that `tools/blender/assets.json` no
longer contains nature entries, so the catalog batch cannot overwrite the home-grown nature GLBs.

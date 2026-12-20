# Raidscape GLB model credits

Game models live in this folder (`assets/models/`). They are staged from the CC0 catalog at
`~/raidscape-loop/assets-cc0/` with the headless Blender pipeline in
`tools/blender/rs_asset_pipeline.py` and the config in `tools/blender/assets.json`.
Every staged model is a self-contained `.glb` (textures embedded). The pipeline normalises
materials, sizes, origins and animation clips for the game; `assets/models/manifest.json`
records the source, bounds and processing options for each model.

All source packs are released under **CC0 1.0 Universal (public domain)** — see
`~/raidscape-loop/assets-cc0/licenses/` for the full license texts.

| Pack | Author | Source | Models staged |
|---|---|---|---|
| Kenney Nature Kit | Kenney | https://kenney.nl (mirror: https://github.com/shorepine/kenney) | trees, rocks, bushes, flowers, mushrooms, fallen log (`nature/`) |
| KayKit Medieval Hexagon Pack 1.0 | Kay Lousberg (www.kaylousberg.com) | https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0 | cottages, tavern, smithy, guardhouse, chapel, watchtower, ruin cottage, wall, bridge (`buildings/`) |
| KayKit Medieval Props (part of Hexagon Pack 1.0) | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0 | crate, sack (`props/`) |
| KayKit Dungeon Pack Remastered 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 | chests, barrel, torch, key (`props/`) |
| Kenney Survival Kit | Kenney | https://kenney.nl | signpost (`props/`) |
| KayKit Adventurers Character Pack 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 | Mage, Knight, Rogue_Hooded rigged characters (`characters/`) |
| KayKit Skeletons Character Pack 1.0 | Kay Lousberg | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 | Skeleton_Warrior, Skeleton_Mage rigged enemies (`enemies/`) |

Original downloads are kept in `~/raidscape-loop/assets-cc0/_src/` (not shipped with the game).

## Rebuilding the models

```sh
blender --background --python tools/blender/rs_asset_pipeline.py -- batch tools/blender/assets.json \
  --out-root assets/models --report assets/models/manifest.json
```

Other pipeline commands: `inspect <file.glb>`, `preview <file.glb> <out.png>`, and `process <in.glb> <out.glb> ...`
(recolour, texture palette/desize, animation trimming, decimation, joining, scale/re-origin).
Models added to `assets/models/` also need entries in `MODEL_ASSETS`/`PROP_MODELS` in `js/scene3d.js`
and in the `sw.js` precache list.

# Shared grain release

The [v39 receipt](v39/README.md) covers head 239bc42e, merged at 8dca55e0 with the same tree. [Production frames and pose comparison](replay/CLOUD-REVIEW.md) document the texture-only model change from b65773cc to 8b4ac98. See [geometry observations](resident/README.md) and the independent approval described in the receipt. The raw strict exit status is preserved.

# Raidscape • enemy and Haven model review

All new surfaces and silhouettes were built in Blender using the in-repository sculpt and armature helpers. There are no third-party source models or texture downloads. The original bone, inverse bind, animation and material contracts are carried by the supplied base GLBs. build.py bakes occlusion, hand-assigned colors and a new embedded 128 × 128 texture. In-game lights and the original renderer determine their final appearance.

The first eight-model exports before texture sharing were at b65773ccfb029b92cd2eac6d42c6767579387709. Their baseline is 09f7727065c25093682d327d2881f5942d9c3412. In proof/mob-closeups.jpg each pair reads left to right. Each GLB is individually fitted in a studio view using the same angle, lighting and Idle clip at 0.25 seconds. Top to bottom the rows contain bandit and goblin, dark knight and skeleton, wraith and wolf, troll and frost giant. Inspect the troll club and giant weapon during attacks as the inherited animation paths can intersect the body.

proof/native-pair.png contains actual production world-layer renders on Chromium SwiftShader. The upper frame uses the baseline and the lower frame uses the eight new GLBs. See proof/before and proof/after for 844×390 seed 424 camera, weather, root, scale and collision records. At 1× the staged lineup reads goblin, skeleton, bandit (raider), wolf, troll (golem), frost giant (Frost golem), wraith and dark knight (elite cultist). Seven instances use RS.Enemy. The renderer maps wolf, but no ordinary wolf is registered in RS.ENEMY_TYPES. Its instance is render-only. There is no change to the matriarch, spawning, audio or combat.

out/npc_*.glb are standalone rigged studies using the bandit skeleton. The quests roster includes Banker Aldric, Shopkeeper Bramble, Smith Thoren, Archivist Elara, Captain Garrick and Slayer Master Vael. The settlement UI has no corresponding scene model registration. These six assets remain separate from the runtime PR and have isolated renders only.

## Rebuild and inspect

Place this folder beside a checkout named raidscape. Use Blender 4.3, Node with gltf-validator and Playwright, and Python with Playwright, Pillow and Chromium at /usr/bin/chromium. Work on a copy to keep the supplied evidence intact.

    blender -b -t 2 -P build.py -- raiders mob_bandit mob_goblin
    blender -b -t 2 -P build.py -- undead mob_dark_knight mob_skeleton mob_wraith
    blender -b -t 2 -P build.py -- wild mob_wolf mob_troll mob_frost_giant
    blender -b -t 2 -P build.py -- haven npc_aldric npc_bramble npc_thoren npc_elara npc_garrick npc_vael
    python animate.py
    node validate.js out/*.glb
    python see.py proof base/mob*.glb out/*.glb

## Native performance gate

Supply clean baseline and PR checkouts, Playwright with Chromium, and an unused absolute output path outside both roots. Set CHROME_PATH if needed. From this directory run

    RAIDSCAPE_BROWSER_HARNESS="$PWD/native.js" node "$BASE/tools/blender/rs_asset_performance_harness.js" --native-gpu --baseline "$BASE" --candidate "$CANDIDATE" --seed 424 --out "$FRESH" --strict

The adapter verifies Metal and stages the same eight models for the image before resuming the live raid loop with seven registered enemies. Use the unmodified project thresholds. Cloud results are diagnostic only. The stock baseline failed the project's meaningful FPS requirement on SwiftShader. A strict run, manual visual review and a fresh production cache version are still required.

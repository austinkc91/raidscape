# Raidscape art verification

Use the [current handoff and executable pins](HANDOFF.md) for the v39 release and the remaining held branches. The earlier commands below are retained for historical replay only.

## Historical test matrix

Use one gate at a time on the authorized native test lease. Use clean, separate roots. Save each new output outside both checkouts. Keep original absolute performance, visual, collision and offline requirements. Scripts produce evidence and cannot grant approval. The published test candidates carry no changes to gameplay. Their shared baseline is 09f7727065c25093682d327d2881f5942d9c3412 unless specified.

| Gate | Candidate | Command from this folder |
| --- | --- | --- |
| #239 chest | db3ac4f7124d64239808835820411fac7e122762 | `RAIDSCAPE_BROWSER_HARNESS="$BROKER" node chest/paired.js "$BASE" "$CHEST" "$NEW"` |
| #240 enemies | 8b4ac98bc51b10bdb4d80f2c1415698287bf18f0 | `bash mobs/strict.sh "$BASE_35e708a" "$MOBS" "$NEW"` |
| #241 dungeon | ca11c59474d335a21fff662f49abb0b080d780a1 | `bash dungeon/run-metal.sh "$BASE" "$DUNGEON" "$NEW"` |
| Housing | 4d36533f98aedb7c41ca5d618e16c46dc5dfe894 | `RAIDSCAPE_BROWSER_HARNESS="$BROKER" node housing/paired.js "$BASE" "$HOUSING" "$NEW"` |
| Cave crystal | 3557b54bbb994a5e8ee9458496393bd8ba5c557f | `bash minerals/run-metal.sh "$BASE" "$MINERALS" "$NEW"` |
| Haven props | 2ded4a9db7f2016b00e13b78ff9b0247e5bb12be | `node sites/paired.js services "$BASE" "$SERVICES" "$NEW"` |
| Oak and pine | 0cdd8367a1b310decf0d065b5236bd7fd78c48ab | `node sites/paired.js trees-focus "$BASE" "$TREES" "$NEW"` |

Export BROKER, WARM and VISUAL with absolute paths to the existing browser-harness.js, warm-frame-proof.js and visual-proof.js on the independent runner. Use Node with Playwright and a Metal-capable Chromium. CHROME_PATH overrides the Playwright Chromium executable where supported.

Chest checks cover the original and clear views. Review open and closed timings and inspect both PNG pairs. For mobs review the unmodified project harness result and the actual staged lineup described in mobs/README.md. The two dungeon scenarios retain ghosting and timing checks. Inspect the three dungeon interiors and confirm restoration. Housing is held for duplicate emissive textures and potential overlap. Mineral ore and tomb shots are excluded as unreachable or HUD-obstructed. The tree scenario retains the archived deterministic environment clock for the traversal test. The Haven scenario waits for natural matching daylight buckets and leaves overlays visible.

The tint folder targets the first v5 correction at 0f2839d. It passed independent Metal timing and gear checks but failed visual review for the mystic boot hems. The cache folder contains the corresponding v36 test and a separate nonproduction union rehearsal. Each independently released family needs its own coordinated service-worker update and new offline verification.

## Corrected v5 review

The current hero gate is in [boots](boots/README.md). Its 9c5660bf revision separates the original shoes from the robe hem. The older tint and hero folders retain the prior investigations. The v35-to-v36 production worker test is in [boots/boots-v35-v36.json](boots/boots-v35-v36.json). It verifies actual activation, old-cache retirement and offline contents with the corrected bytes.

[union-boots.json](cache/union-boots.json) rehearses the corrected candidate with #249 plus the separate staged families. The trial worker name v37-rehearsal is local to the test tree. The combined set contains 40 GLBs and 16 referenced external textures. All 539 distinct cached files were fetched offline. Keep releases separate and refresh the worker on each approved merge.

The [cliff test](cliff/README.md) identifies actual surface triangles and rejects hits on other objects. Full-scene native visibility is outstanding. For the Haven and tree Cloud pairs use settled.js on both sides of each comparison with identical mode (services or trees) after all loading models settle. An early capture with a missing draw or a different sun vector is excluded.

The site pairs show the fixed 1× camera. All nine views match in camera matrices, lighting, weather, placement, renderer draw counts and 441 collision samples per view. The oak exit view has a chest in the foreground, pine has dense foliage and the service roofs extend above the viewport. These are diagnostic comparisons only. The full-HUD and native checks remain separate. The corrected cliff replay in cliff uses mesh surface points.

# Raidscape • independent art verification

Use one gate at a time on the authorized native test lease. Use clean, separate roots. Save each new output outside both checkouts. Keep original absolute performance, visual, collision and offline requirements. Scripts produce evidence and cannot grant approval. The published test candidates carry no changes to gameplay. Their shared baseline is 09f7727065c25093682d327d2881f5942d9c3412 unless specified.

| Gate | Candidate | Command from this folder |
| --- | --- | --- |
| #239 chest | db3ac4f7124d64239808835820411fac7e122762 | `RAIDSCAPE_BROWSER_HARNESS="$BROKER" node chest/paired.js "$BASE" "$CHEST" "$NEW"` |
| #240 enemies | b65773ccfb029b92cd2eac6d42c6767579387709 | `RAIDSCAPE_BROWSER_HARNESS="$PWD/mobs/native.js" node "$BASE/tools/blender/rs_asset_performance_harness.js" --native-gpu --baseline "$BASE" --candidate "$MOBS" --seed 424 --out "$NEW" --strict` |
| #241 dungeon | ca11c59474d335a21fff662f49abb0b080d780a1 | `bash dungeon/run-metal.sh "$BASE" "$DUNGEON" "$NEW"` |
| Housing | 4d36533f98aedb7c41ca5d618e16c46dc5dfe894 | `RAIDSCAPE_BROWSER_HARNESS="$BROKER" node housing/paired.js "$BASE" "$HOUSING" "$NEW"` |
| Cave crystal | 3557b54bbb994a5e8ee9458496393bd8ba5c557f | `bash minerals/run-metal.sh "$BASE" "$MINERALS" "$NEW"` |
| Haven props | 2ded4a9db7f2016b00e13b78ff9b0247e5bb12be | `node sites/paired.js services "$BASE" "$SERVICES" "$NEW"` |
| Oak and pine | c35bc07c6bd976507d7c7a7f0c495a771b33ba7e | `node sites/paired.js trees "$BASE" "$TREES" "$NEW"` |

Export BROKER, WARM and VISUAL with absolute paths to the existing browser-harness.js, warm-frame-proof.js and visual-proof.js on the independent runner. Use Node with Playwright and a Metal-capable Chromium. CHROME_PATH overrides the Playwright Chromium executable where supported.

Chest checks cover the original and clear views. Review open and closed timings and inspect both PNG pairs. For mobs review the unmodified project harness result and the actual staged lineup described in mobs/README.md. The two dungeon scenarios retain ghosting and timing checks. Inspect the three dungeon interiors and confirm restoration. Housing is held for duplicate emissive textures and potential overlap. Mineral ore and tomb shots are excluded as unreachable or HUD-obstructed. The tree scenario retains the archived deterministic environment clock for the traversal test. The Haven scenario waits for natural matching daylight buckets and leaves overlays visible.

The tint folder targets the first v5 correction at 0f2839d. It passed independent Metal timing and gear checks but failed visual review for the mystic boot hems. The cache folder contains the corresponding v36 test and a separate nonproduction union rehearsal. Each independently released family needs its own coordinated service-worker update and new offline verification.

# Housing fit verification

**Hold for native, visibility and offline review.** The reference is 8dca55e0f05683f650aaf30ae11a74cc05d370d4. Candidate 6170e2d0f76a12c75ed61a0ba2f480e28916f3bd is an isolated art branch. The changes are eight GLBs, three map files and a material hook restricted to these IDs and this emissive URI. The first six assets and all maps match the frozen 4d36533f98aedb7c41ca5d618e16c46dc5dfe894 release pack. The two fitted models retain their topology, textures, UVs, pivots and bounds. See the eight actual [isolated renders](isolated) and [geometry summary](comparison.json).

The revised ruined cottage seats the chimney, aligns the footing and west corner and angles the fallen coping. Its 464 of 910 affected faces include translated attachments. Only vertex positions and 24 corresponding normals changed. The library entrance, arch, banner and trim move together, changing positions on 644 of 2,536 faces. Unchanged normal directions correspond to face cosines above 0.999. All 16 GLBs in the comparison have zero Khronos errors and the inherited generated tangent warning.

Across 305,408 states per revision, 2,811 ruin and 617 library pose regressions fell to zero. Existing crossings remain at 187 and 53 sampled centers. This local test uses two outfits, idle and walk, four phases and eight headings. It cannot establish all-site clearance. The fitted hero and Player.update walks are covered in housing-fix-2.zip. To reproduce that recorded diagnostic, fetch the enclosed six.bundle HEAD in a clone containing b841a9e and check out e1f5e8e in a separate worktree. Extract housing-fix-2.zip and use its replay script with that worktree and 4d36533. The six-model intermediate exists only for replay.

With Node, Playwright and Chromium, use the following for a real WebGL texture ownership check. The control loads the same new assets with the v39 renderer. Candidate memory for these emissive textures measured one live handle instead of eight, with seven duplicate disposals before upload. The negative case tests distinct sampler, encoding, URI and UV offset. Material identities and emissive factors survive. The test ends by disposing remaining textures after the last consumer.

    node verify.js /path/to/6170e2d /path/to/8dca55e "$FRESH_JSON"

Use a fresh file outside the checkouts. On an independent Metal lease, prefix that command with `NATIVE=1` to request ANGLE Metal and reject software renderers. CHROME_PATH may point to Chromium. This isolated test verifies resource ownership only. Live full-HUD gameplay, traversal and frame timing still require separate approval.

[In-world pairs](pairs.jpg) use 844×390, seed 29003, supported 0.7× zoom and controlled time. Rows are ruined, thatch, red, slate, library, chapel, guardhouse and tower. Baseline is left. Camera, sun, weather, subject draws, player and all 13,448 collision samples matched. Separate assets were still loading during parts of the comparison, particularly red and slate. Exclude whole-scene counters from timing and performance evidence. Terrain masks part of the ruin, buildings extend outside the camera and foreground props obstruct parts of the settlement. These frames do not pass the full-HUD visual gate. Use the camera feasibility report in ../housing/projection.json before requesting further poses. No cache slot is claimed.

For Cloud replay, name the paired checkouts base-v39 and housing-v39 beside a copy of this directory. Use gltf-validator, NumPy and Pillow. The capture writes fresh outputs in place.

    node khronos.js
    node housing.js ../base-v39 before
    node housing.js ../housing-v39 after
    python3 compare.py

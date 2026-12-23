# Paired mystic boot and robe replay

Use two isolated Raidscape checkouts, one at 0f2839d6 and one at 9c5660bf. The script needs Node, Playwright and Chromium. CHROME_PATH can specify a Chromium executable. The output directory must be fresh and outside both checkouts.

    node metal.js /path/to/0f2839d6 /path/to/candidate /path/to/new-output

The native launcher rejects a non-Metal renderer. It checks the exact scene source, both GLBs and the 23 embedded image hashes. It fingerprints the service worker, manifest and provenance before and after each run. Local servers bind to loopback and Playwright blocks service workers to ensure fresh artwork. Offline upgrade checks require a separate test.

The replay uses the production game renderer at 844×390 in Isle seed 424, position (10924, 8068), with the game's default zoom and supported 1.85× zoom. Each outfit is equipped via actual pack operations after granting the skill levels and inventory items required by the fixture. The mixed case uses rune platebody, bronze platelegs, mystic boots and gloves with sword and shield. The robe case equips the complete mystic set with staff. Captures preserve every world element and read the original WebGL canvas directly.

The game simulation clock is controlled. The fixture holds position to compare identical camera alignments. It sets player velocity and gait phase as renderer inputs for Idle, Walk and Run. The requested speeds are 0, 176 and 360 game units per second. Walk and Run phases are 0.23 and 0.67 cycles. The production mixer must give the requested clip a weight above 0.999. Each pose is an individual frame, not a traversal test. The harness does not edit meshes, animations, bones, lights or the camera projection. A direct player.hurtFlash input of 0, 1, 0 exercises color changes and recovery without a damage event.

The output includes full PNGs and records.json in before and after. Comparison checks exact equipped IDs, attachments, sun, weather, camera matrices, animation weights, time and projected skeletal pose. It validates all 18 bone projections and palette transforms, and computes boot and leg screen bounds using every skinned vertex. Projected widths include occluded vertices and do not measure visible silhouette alone. Review the raw visuals for seams and clipping. The projected bounds alone cannot establish a visual pass.

For each of the two outfits at default zoom the native runner measures 120 consecutive animation frame intervals after 20 warmup frames with a moving Run phase. Every interval includes one complete Scene3D render. This measures rendering, excluding normal gameplay simulation and HUD costs. Review comparison.json and raw timings against the native release criteria.

For Linux Cloud diagnostics run with NATIVE unset. SwiftShader skips timing samples.

    node run.js /path/to/0f2839d6 captures/before
    node run.js /path/to/candidate captures/after
    node fingerprints.js /path/to/0f2839d6 /path/to/candidate > captures/identities.json
    node compare.js captures
    ./contacts.sh before after

The optional ImageMagick sheet contact-2.png contains 1:1 centered crops. Labels sit outside the captured pixels.

## Scope and offline update

Compare 0f2839d6a3c171397e5aa7822b2448edf3479748 to 9c5660bf893c939c166302b419e086038672f53c. For the live worker upgrade use **3155a0d3126c8d3d11125f3daf6df5dfae4eea02** as V35 and the corrected art revision as AFTER. Use a fresh output folder outside the game checkouts. The O and N paths below name the original and corrected GLB files.

    python3 validate.py "$O" "$N" "$OUT/structure.json"
    python3 negative.py "$O" "$N"
    python3 analyze.py "$O" "$N"
    node upgrade.js "$AFTER" "$OUT/update.json" "$V35"

The structural audit checks exact triangle payloads including skin influences and UVs. The independent motion audit uses NumPy and SciPy. The update probe starts a real v35 service worker and checks the old hero bytes. It then updates that registration to v36, waits for activation and deletion of v35, disables networking and verifies all 532 distinct cached responses. It uses the raw cached index for digest comparison because the worker adds the update script to the served HTML.

To reproduce the correction using NumPy and SciPy with the approved v5 GLB, use a new output filename. The computation groups triangles by connected surface, retaining every original vertex, UV, weight and triangle.

    V5_INPUT="$O" python3 split/fit.py "$OUT/adventurer.glb"
    cmp "$OUT/adventurer.glb" "$N"

The additional reverse outfit pairs use the same seed, camera and phases, with mystic robe legs and rune boots. From reverse, use `node run.js "$BEFORE" before` and `node run.js "$AFTER" after` in a fresh copy, then `python3 compare.py`. See reverse/reverse.png for the unscaled pairs. The original player tint regression also passed the 12-cycle and second rig test using the two approved GLB hashes for the pre-fix and corrected variants. Run `node boots-slots.js BASE_7210cf4 OLD_5430541 AFTER_9c5660bf NEW_JSON`.

The final offline probe resolves the symbolic UPDATE_SRC entry in addition to the literal worker paths. This corrects the initial test server's missing updater script. It checks 529 entries in v35 and 532 in v36. An offline GET must succeed. A network-only HEAD to index.html for a fresh deployment ETag is logged separately when Chromium reports ERR_INTERNET_DISCONNECTED. The updater handles that condition on offline startup.

For the offline raid check, browser frame callbacks wait for the cached hero to load and then resume. The unrestricted Cloud loop had already deployed but did not finish the rig check in the available software-rendering time. The live worker upgrade, cache contents and all 532 offline response checks ran before that diagnostic scheduling step. The verified #254 integration tree is identical to merged #236.

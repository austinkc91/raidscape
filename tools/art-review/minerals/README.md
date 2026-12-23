# Minerals on v39

**Hold.** Base 8dca55e0f05683f650aaf30ae11a74cc05d370d4 and codex/mineral-v39 at 45c9397e3dd8323bcefcde68b48040ab97c4a748 differ only in the three signed 30g GLBs. The production assets/models prefix fixes an earlier diagnostic fetch error. Historical timings used another revision and included a median increase from 16.8 to 33.3 ms. Hardware performance remains unverified on this pair.

[Actual Cloud cave renders](cave-pair.png) show the original above the candidate. Camera and projection matrices, map, ash, lighting, player, 11 live enemy records and nearest enemy range match. The centered ray to the world anchor reaches instance 2 first on both sides. The game accepted the standing position (735,538) and the production wheel input reached 1.85×. Cloud held simulation time and drew the real WebGL canvas directly. It cannot settle live combat, HUD, visibility or performance approval.

Check the supplied frames and reproduce the projection audit from this folder with absolute paths to the two checkouts. The historical records include only inputs to the projection replay.

    node compare.js "$BASE" "$ART" synced-before synced-after
    node camera.js "$BASE" | diff - projection-v39.json
    node camera.js "$ART" | diff - projection-v39.json

For fresh controlled Cloud frames use Node, Playwright and Chromium with CHROME_PATH set. Use new folders.

    mkdir "$BEFORE" "$AFTER"
    NEW=0 node cave-cloud.js "$BASE" "$BEFORE"
    NEW=1 node cave-cloud.js "$ART" "$AFTER"
    node compare.js "$BASE" "$ART" "$BEFORE" "$AFTER"

Use the independent BROKER and VISUAL in a reserved slot for the single viable native shot. This checks framing only. Full performance review remains separate.

    bash run-metal.sh "$BASE" "$ART" "$NEW"

For the 844×390 camera and seed 424 the two authored crypt targets lack a supported projection. The one mine point meeting a 16px margin is confined to x 16–33.28 and y 16–27.25 under the health panel. Avoid repeat attempts until the camera changes. The projection analysis combines the real clamps, zoom range and scene matrices with 39 prior target measurements.

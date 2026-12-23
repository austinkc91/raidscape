# 30m1 · Corrected Pinecrest cliff

**Status remains pending native review.** This packet contains two previously captured Cloud comparisons, a reproducible CPU analysis of the actual cliff triangles and a one-pair broker scenario. No browser or hardware timing run was initiated during this follow-up.

## What was checked

- Baseline 09f7727 and candidate 233be50 are the two inputs. The transferred structure gate passed. The model has 3,352 triangles and 3,733 source vertices. Its maximum downward relief change was 2.593 world units. The original index and UV buffers, X/Z coordinates and bounds passed their checks. Both images are external files under assets/models/mountains.
- The unmodified Cloud PNGs and scoped JSON excerpts from the two site captures are in sites/. Both record SwiftShader. The camera matrices, projection, sun, weather, zoom, hero projection and all 441 collision samples per view matched. Each recorded one cliff draw with three submitted instances. The shared maps affect the other mountains too, so a changed screenshot by itself cannot identify a changed cliff.
- The original visual fixture proposed an arbitrary point 200 units ahead. Its own failed baseline reported a first hit 436.2 units away on geometry 21,961.75 units wide. The intended wall is 511.73 units wide. The actual cliff pivots also project below the Cloud viewport at Y 591.03 and 588.63. Neither point qualifies as a cliff surface.
- plan.js decodes the exact GLBs, expands their index streams like the game loader and reconstructs the three Pinecrest wall transforms from RS.Mountains, the authored model origin and the recorded instance translations. It checks the first triangle hit against all three local cliff instances at the captured camera and a 30-unit aim lead. The latter estimates a settled camera and uses the recorded ground elevation. The live broker checks the actual camera.
- South wall uses face 611 on piece 2. Arch joins uses face 737 on piece 1. Both are zero-based. Fixed barycentric weights keep the targets on the same actual triangle on both versions. Changes in target world position are 0.009562 and 0.008605 units. At the Cloud camera the corrected points project at (670.91,332.27) and (710.87,280.27). Projection alone cannot prove full-scene visibility.
- verify-cloud.js tested the same first-hit code used by the broker against actual wall geometry on both sides at both projections. All eight CPU ray tests succeeded. Four tests each rejected a foreground blocker, displaced instance and wrong geometry hash. The CPU fixture deliberately contains only the local wall instances and uses the recorded collision grid. The live test must still check all visible scene meshes, active materials, unobstructed pixels, transient overlays and performance.

## Offline verification

Run from this folder with two complete source checkouts.

    node plan.js BASE CORRECTED sites > regenerated.json
    cmp plan.json regenerated.json
    node verify-cloud.js BASE CORRECTED sites
    node --check scenario-corrected.js
    bash -n run-pair.sh

Use Node 22+ with Web Crypto. The scripts read the game's bundled Three.js.

## Native verification

Use the established hardware lease and its existing browser, warm-frame and visual validation programs. Supply their paths from the authorized environment. The output directory must be new.

    BROKER=/path/to/browser-harness.js \
    WARM=/path/to/warm-frame-proof.js \
    VISUAL=/path/to/visual-proof.js \
    ./run-pair.sh BASE CORRECTED NEW_OUTPUT

The runner retains seed 424, all four Pinecrest and three Frostpeak poses, the KeyD traversal over 90 units and both idle and idle2 samples at 20 warmup plus 120 measured frames. It checks the served GLB and both image hashes, loaded position stream, normal scale, encodings, roughness, exact visible instance transform and nearest rendered-mesh ray intersection before and after each visualShot. It waits for hints, level-up banners and other transient overlays to expire naturally. The fixture never edits the DOM, camera, player collision, weather or game assets. It fails on a missing target, displaced player, non-Metal renderer, failed paired validation or unrecovered overlay. Do not substitute another point if a live target fails.

Inspect the raw PNGs separately for actual visibility, road and hero readability, texture continuity and occlusion. Review both matched warm records for sample stability. The native fixture was syntax-checked and its geometric probe CPU-tested in Cloud. The complete hardware suite remains unexecuted.

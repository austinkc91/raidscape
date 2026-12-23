# Raidscape art handoff for Qwen

Last checked main [7506d876](https://github.com/austinkc91/raidscape/commit/7506d8769d1f8f1cf07212fd13825e3342e3ecde) includes #267. The five files changed since the mob merge concern collection, followers, gravestone, loot and quests. Preserve these and any later changes. The worker remains v39. **No later cache version or external FIFO slot is claimed. All remaining PRs are held.**

## Verified releases

| Release | Main | Evidence |
|---|---|---|
| #236 hero | 35e708a0 · v36 | [Robe fitting and gear checks](https://github.com/austinkc91/raidscape/tree/0e06a8867e17fd80d54758c0597ca1fbd04fd2c2/tools/art-review/boots) |
| #239 chest | fd2c70e8 · v37 | [Open, closed and offline](https://github.com/austinkc91/raidscape/tree/0e06a8867e17fd80d54758c0597ca1fbd04fd2c2/tools/art-review/chest) |
| #241 dungeon | 89381522 · v38 | [14 assets and worker](https://github.com/austinkc91/raidscape/tree/0e06a8867e17fd80d54758c0597ca1fbd04fd2c2/tools/art-review/dungeon) |
| #240 enemies | 8dca55e0 · v39 | [Worker, asset SHA-256 and public checks](https://github.com/austinkc91/raidscape/tree/0e06a8867e17fd80d54758c0597ca1fbd04fd2c2/tools/art-review/mobs/v39) |

The #240 release head 239bc42ee4e0668f19dfb385399177a2931cbdf2 and merge 8dca55e0f05683f650aaf30ae11a74cc05d370d4 share tree 45963316b27d1bdd62a09eee49c6bb015376fb51. The renderer, eight enemy GLBs and grain match the independent review at 8b4ac98bc51b10bdb4d80f2c1415698287bf18f0. One browser profile upgraded v38 to v39 with 537 verified offline paths. All 32 deployed checks matched at release. The only new URL was assets/models/enemies/mob_grain.png.

The independent Metal result retained strict EXIT2 on geometry allocations 198 → 164. The reviewer accepted the decrease with 16 enemy draws, 53,300 enemy triangles and 180 nonenemy records retained per build. GPU textures rose from 50 to 51 at 59.9 FPS. No strict threshold changed. Inherited torso intersections remain. The independent archive is libfile_fde3_f-d5a04190f91481919840e0884087fc93_7a1cd0f07cac81918d5c6d7e07289771.

## Independent tests still open

Use [codex/art-verification at 0e06a8867e17fd80d54758c0597ca1fbd04fd2c2](https://github.com/austinkc91/raidscape/tree/0e06a8867e17fd80d54758c0597ca1fbd04fd2c2/tools/art-review) for all commands below. Run from tools/art-review with clean, separate roots, absolute paths and a fresh output for each gate. On the independent lease export BROKER, WARM and VISUAL pointing to browser-harness.js, warm-frame-proof.js and visual-proof.js. Run one pair at a time. Keep the current performance and visibility requirements. Cloud screens establish feasibility only.

For the first three set BASE to a checkout of 09f7727065c25093682d327d2881f5942d9c3412.

### [#257 oak and pine](https://github.com/austinkc91/raidscape/pull/257) · codex/oak-pine

TREES is 0cdd8367a1b310decf0d065b5236bd7fd78c48ab. Keep both original nature maps for the 26 other consumers. Only the two tree GLB URI references changed from the approved geometry. Verify four image hashes and decoded bindings, actual oak, pine, pine2 and boulder at 0.7×, keyboard traversal and canopy restoration at 1×, then both warm windows. Upper canopies extend beyond the stock frame. Use the focused mode.

    node sites/paired.js trees-focus "$BASE" "$TREES" "$NEW"

If approved, add assets/models/nature/oak_pine_atlas.png and assets/models/nature/oak_pine_normal.png to the next assigned cache.

### [#255 Haven](https://github.com/austinkc91/raidscape/pull/255) · codex/haven-services

HAVEN is 2ded4a9db7f2016b00e13b78ff9b0247e5bb12be. First timing matched. The first visual attempt was obstructed. Replacement 0.7× Cloud HUD views clear the full projected bounds at 21 walkability samples per pose. Nearest-grid hits are 31/32 bank, 38/38 market and 32/32 forge. The bank view shows side and roof with the player partly obscured. Check legibility and lamp glare in live daylight. Existing architecture map paths stay unchanged.

    node haven-focus/paired.js services "$BASE" "$HAVEN" "$NEW"

### [#256 cliff](https://github.com/austinkc91/raidscape/pull/256) · codex/cliff-section

CLIFF is 233be50ae972275c937e9c5e1e09d5c2f4c723d7. Preserve the corrected GLB SHA-256 4ece70d28c8a3455d6c7142d7a888b0b82822b5e8955b16fc825092e8bfdffa6. The updated script uses first live 10:00 and 10:45 clock frames, actual hint dismissal, faces 611 and 737, traversal and warm sampling. A missed shutter fails the test.

    bash cliff-sync/run-pair.sh "$BASE" "$CLIFF" "$NEW"

A second hold applies. See mountain-audit/map-audit.json for ten other models sharing the changed mountain textures. Pixel differences exceed 99.9% overall on each map. Review the complete impact before accepting this texture scope. No signed cliff bytes were altered.

### [#265 housing](https://github.com/austinkc91/raidscape/pull/265) · codex/housing-fit

V39 is 8dca55e0f05683f650aaf30ae11a74cc05d370d4 and HOUSING is 6170e2d0f76a12c75ed61a0ba2f480e28916f3bd. Preserve the six untouched buildings, the ruin and library adjustments, and the restricted emissive-map hook alongside the mob hook in scene3d.js. The fit removed all 3,428 new intersecting states in 305,408 samples. Earlier crossings remain at 187 ruin and 53 library centers. Eight WebGL materials shared one emissive handle in Cloud. The isolated ownership check takes an unused JSON file path.

    NATIVE=1 node housing-fit/verify.js "$HOUSING" "$V39" "$NEW_JSON"

Native scene timing and full-building views remain outstanding. Six of eight full silhouettes exceed what the surveyed stock view can show. Terrain obscures the ruin. Reassess with W12. The three new paths are assets/models/architecture-housing/housing-albedo.jpg, assets/models/architecture-housing/housing-normal.jpg and assets/models/architecture-housing/housing-emissive.png.

### Minerals · codex/mineral-v39

MINERALS is 45c9397e3dd8323bcefcde68b48040ab97c4a748 against V39. All three signed models retain existing map paths. The real Cloud cave draw used 1.85× at (735,538) and hit crystal instance 2 first on both sides. Use the following for the viable native cave shot only. Historical timing is inconclusive for this pair. A fresh performance gate remains required.

    bash minerals/run-metal.sh "$V39" "$MINERALS" "$NEW"

Wait for W12 before requesting the other two sites. On seed 424 at 844×390, both crypt anchors fall outside the supported projection. The reachable ore anchor falls under the health panel. The projection script reproduced 39 historical measurements.

## Ownership and release

The six standalone character studies for Aldric, Bramble, Elara, Garrick, Thoren and Vael are in Haven-roster.zip, SHA-256 c78117a9d66e3ed4cd1c0081358c321a014793fdac433fde63bc8ec008054e10. No production 3D roster binding exists for them. Keep the included baseline rig reference out of the runtime.

For each approved PR refresh against the actual latest main, preserve Qwen's camera and gameplay work, and compare reviewed bytes. Coordinate a unique worker version and verify every old and new path offline in a real upgrading profile. Retain independent performance and visual review for affected changes. The owner controls FIFO reservation and merge.

# Hero v5 paired replay

Run this on the authorized Metal runner using Node, Playwright and its Chromium browser. Set CHROME_PATH to override the browser executable. The script reads two supplied Raidscape checkouts and writes evidence in a fresh directory outside them.

    node metal.js /path/to/baseline /path/to/candidate /path/to/new-evidence

The baseline must contain the existing 6,001,740-byte hero. The candidate must contain the exact 24,096,032-byte v5 GLB, manifest and provenance. Both should have the same UI and all non-hero assets. The runner fingerprints hero files and service workers at both ends and rejects software rendering. Each independent browser session deploys the actual Isle raid with seed 424, captures the WebGL game canvas at 844×390, and uses the production rig, item definitions, pack APIs, camera and renderer. The game clock is controlled to keep comparisons aligned. The fixed fixture uses supported zoom levels 1 and 1.85. The final occlusion check searches actual clear ground for a real obstructing mesh and fails if none is found. Network requests stay local to the checkouts.

The output includes records.json and PNG captures inside before and candidate. comparison.json compares exact environment, projection, mount, world, clone animation and loadout data, and reports timings and draw counts. The app model loader must perform one hero request. Every loaded skinned vertex and bound texture is inspected. The source has a stale legacy body reference in the baseline, which is recorded as a regression example. It can still show a cuirass after inventory unequip. The corrected candidate must display neutral clothing instead.

For each of five wardrobe states plus a natural occlusion case, the Metal mode measures 120 consecutive browser animation-frame intervals following 20 warmup frames. A complete Scene3D.render call is made per frame, with all passes counted. The fixture freezes the game simulation and uses the production 3D renderer. Results describe rendering performance and exclude normal simulation and HUD costs. Review against the existing native performance and visual release criteria. Script completion alone does not establish release approval. Cache upgrade and offline tests are separate. Independent Cloud evidence used SwiftShader and a brief diagnostic sample only.

## Pinned comparison for PR 236

Use two clean checkouts at the revisions below. Run under the reserved browser lease. Leave the game repositories read-only. The script writes only into a new evidence directory.

| Role | Revision |
| --- | --- |
| Baseline | 09f7727065c25093682d327d2881f5942d9c3412 |
| Candidate | 54305410042654dce3f071491b734c1791f9591a |

The separate hero-offline.json records the v36 Cloud offline cache test. To repeat with installed Chromium set CHROME_PATH and run `node offline.js CANDIDATE_ROOT OUTPUT_JSON`. The test prepopulates a legacy cache, installs the exact worker, disconnects Chromium and checks each response. The index digest uses the raw cache entry because the service worker injects update code into the runtime response.

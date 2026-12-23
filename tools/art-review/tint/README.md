# Hero v5 tint regression replay

Use the independent authorized Metal runner with Node, Playwright and Chromium installed. CHROME_PATH may point to a Chromium executable. Supply three immutable Raidscape checkout roots and a new directory outside the checkouts.

    node metal.js /path/to/7210cf4 /path/to/5430541 /path/to/0f2839d /path/to/new-evidence

The launcher requires the exact scene source and approved GLBs. It fingerprints the hero files, source and service workers before and after the run, and rejects a non-Metal or software renderer. Local servers bind to loopback. Each checkout opens a fresh independent browser context with service workers blocked.

The test deploys the production Isle raid at seed 424 and uses native inventory operations to equip rune platebody, bronze platelegs, mystic gloves and mystic boots. It changes to leather armor and a coif, then re-equips mixed gear with a bow and verifies the shield moves to the back. It repeats at supported 1.85 zoom. The unmodified 3D renderer draws each 844×390 canvas. Game simulation time is controlled. All 18 projected bones must be in frame and each skin palette matrix must agree with the posed inverse-bind calculation within 0.005. The runner checks the four mount transforms, active weapon and shield parents, skills and equipped item results, visible gear materials and per-role tier colors. It verifies the same embedded v5 GLB, decoded texture dimensions, runtime map types and assignments. The WebGL color check allows one integer channel step for three.js conversion.

Each of three normal-zoom outfits gets 20 warmup frames followed by 120 animation frame intervals on Metal, with one complete Scene3D render per frame. Timings exclude normal game simulation and HUD costs. Inspect the six PNGs and records.json in each of base, old and fixed. Review comparison.json for matched camera, environment and pose location, material roles, frame times and draw counts. Existing visual and performance acceptance gates remain separate. Completion alone does not indicate release approval.

Cloud diagnostics use the same run.js, scenario.js and matrix.js with NATIVE unset on Linux Chromium and SwiftShader. This mode skips timings. Each output directory must end in its exact variant name.

    node run.js /path/to/7210cf4 captures/base
    node run.js /path/to/5430541 captures/old
    node run.js /path/to/0f2839d captures/fixed
    node compare.js captures

Use these revisions, in this order.

* Baseline 7210cf4f8fa5422ebe10219f27a8b9dd22283563
* v5 before material fix 54305410042654dce3f071491b734c1791f9591a
* v5 fixed and integrated with #235 0f2839d6a3c171397e5aa7822b2448edf3479748

For the independent 12-cycle material lifetime test with a second player rig, set CHROME_PATH and run

    node slots.js /path/to/7210cf4 /path/to/5430541 /path/to/0f2839d /new/path/slots.json

This checks repeated tier changes, full and partial unequip, and isolation of the second rig using the game's GLTFLoader and model library. It does not benchmark rendering.

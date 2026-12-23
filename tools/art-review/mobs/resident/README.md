# Active and resident geometry

Use 35e708a and 8b4ac98 from the independent comparison. Node, Chromium and Playwright are required. All local measurements here used SwiftShader. The independent native receipt is described in ../v39.

    mkdir before after trace-a trace-b settled-a settled-b
    node resident.js "$BASE" before
    node resident.js "$CANDIDATE" after
    node trace.js "$BASE" trace-a
    node trace.js "$CANDIDATE" trace-b
    SETTLE=1 node trace.js "$BASE" settled-a
    SETTLE=1 node trace.js "$CANDIDATE" settled-b

Use fresh output paths or a disposable copy of these files. These are diagnostic captures. No changes to the production loader or strict harness. Trace temporarily observes registration of geometry disposal listeners in each render. SETTLE waits on already requested records before the first lineup frame. It does not hide props or alter the catalog.

| Cloud session | Resident geometries | Active geometries | Enemy geometries | Textures |
| --- | --- | --- | --- | --- |
| Ordinary lineup | 199 → 164 | 145 → 145 | 16 → 16 | 50 → 51 |
| First frame traced during load | 198 → 198 | 145 → 145 | 16 → 16 | 50 → 51 |
| First frame after loads settle | 164 → 164 | 145 → 145 | 16 → 16 | 50 → 51 |

All six sessions reported 184 ready, 112 unrequested, zero loading and zero model errors at capture. The ordinary lineup matched all nonenemy camera draw signatures. Loader timing affects the resident count on either revision. This establishes a reproducible dependency, without attributing every native allocation to a particular model. Keep the original EXIT2 and the separate signed review together.

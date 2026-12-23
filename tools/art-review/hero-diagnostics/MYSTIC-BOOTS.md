# Mystic boot geometry triage

The approved v5 hero has a single skinned HeroGearBootsRobe node. Its mesh index is 6, with one 4,457-triangle primitive and the material BootsRobe. There is no child node or separate primitive for a hem. Its source geometry is fragmented. Exact-position welding gives 62 vertex-connected components, including one 637-triangle component spanning Y 0.6 to 38.4 that shares 17 indexed vertices with the robe leg mesh. The runtime cannot hide a separately named hem.

| HeroGearBootsRobe metric | Main 7210cf4 | Both v5 revisions |
| --- | ---: | ---: |
| X extent | 17.96 | 61.02 |
| Z extent | 35.73 | 77.42 |
| Central 98% Z width | 33.89 | 71.79 |
| Vertices outside ±20 on Z | 0 / 2,140 | 1,696 / 4,345 |
| Triangles with all vertices outside ±20 on Z | 0 / 3,628 | 1,680 / 4,457 |
| Vertices with a thigh as highest-weight bone | 0 | 2,280 |

Coordinates are local bind-pose units from indexed POSITION accessors. Z runs across the body and Y is height. The ±20 diagnostic cut lies outside the v5 plate leg extent, which spans Z −17.16 to 17.08. It is a descriptive measurement, not a release threshold. The v5 robe boot geometry is widest at Y 20–30. The v5 leather boot Z extent is 35.84.

The v5 robe boots share 187 exact open edges with HeroGearLegsRobe and zero with the plate legs. The robe-to-robe boundary involves 263 unique matching vertices, 128 beyond ±20 on Z. Edge counts use exact XYZ pairs referenced by only one triangle on each respective part. Split positions, seams and near-duplicates can affect these counts. Counts alone cannot establish whether gaps are visible.

In the captured mixed outfit, wide flared shapes remain at the lower legs under the tint fix. These measurements and the matched boundary are consistent with a lower robe hem bundled into the boot slot. The source GLB is byte-identical across v5 revisions. The problem warrants visual review for mixed gear. No geometry, UV, weight, material or game file was edited by this diagnostic.

## Reproduce

Use Node and the three listed checkout roots in main, pre-tint v5 and fixed v5 order.

    node bounds.js /path/to/7210cf4 /path/to/5430541 /path/to/6eff9bb
    node seams.js /path/to/7210cf4 /path/to/5430541 /path/to/6eff9bb
    node topology.js /path/to/6eff9bb

See captures/bounds.json, captures/seams.json and captures/topology.json for the original outputs. The full PNGs come from the production WebGL canvas. Contact sheets show centered crops at original pixel scale with identifying labels outside each crop.

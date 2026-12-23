# Mystic boot and robe comparison

The mixed equipment now displays the shoes without the detached-looking robe folds. In the full mystic outfit the lower robe remains. Across all six full robe comparisons the original footwear rectangle, including a two-pixel margin on all sides, had zero changed RGB pixels. That result applies to the specified rectangles. Background particles and other scene pixels can differ between browser sessions.

The contact sheet preserves native scale. Each row shows the mixed gear before and after followed by the full mystic robe before and after. The upper half uses 1× zoom. The lower half uses the in-game 1.85× setting. The original files in captures/before and captures/after are 844×390 WebGL canvas PNGs.

| Measurement | Before 0f2839d6 | After 9c5660bf |
| --- | ---: | ---: |
| GLB bytes | 24,096,032 | 24,096,036 |
| BootsRobe triangles | 4,457 | 1,931 |
| LegsRobe triangles | 1,950 | 4,476 |
| Combined triangles | 6,407 | 6,407 |
| Idle projected boot width at 1× | 39.88 px | 24.96 px |
| Walk projected boot width at 1× | 30.38 px | 17.98 px |
| Run projected boot width at 1× | 46.98 px | 37.00 px |
| Idle projected boot width at 1.85× | 74.59 px | 46.65 px |
| Walk projected boot width at 1.85× | 56.65 px | 33.07 px |
| Run projected boot width at 1.85× | 88.22 px | 69.62 px |

The table measures the projected horizontal extent of the skinned BootsRobe vertices across both feet. The geometry formerly in this slot included the lower robe. The whole visible robe spans additional pixels after reassignment to LegsRobe.

The paired browser diagnostics matched for all 12 outfit, pose and zoom combinations. The renderer applied exactly weight 1 to the requested animation clip in each frame. Each pair matched camera transform, projection, world position, weather, sun, 18-bone skeletal palette and attachment parents. The mixed outfit equipped a sword and shield, and the full mystic outfit equipped a staff. A direct hurt-flash input changed BootsRobe from #8f7dfe to #8f5ec3 and back to #8f7dfe. All recorded material colors restored. All 23 embedded image payloads matched between models.

This is a Cloud SwiftShader diagnostic. It records controlled game poses and does not establish free-running traversal, offline behavior, native GPU performance or release approval. The candidate documentation was finalized during browser startup. The recorded identities include the final manifest and provenance. The loaded hero GLB and scene source already matched the final revision when startup began.

## Verify

Use `sha256sum -c SHA256SUMS` to verify this archive's entries. Run `node compare.js captures` to check the original records. Run `python3 pixels.py` with NumPy and Pillow to recheck the PNG rectangles. All rectangle bounds are left and top inclusive, right and bottom exclusive. See README.md for the independent native replay.

# Hero v5 robe hem transfer audit

**Structural and deformation checks passed.** Exact original hero SHA256 `3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121` was compared against `35a3053e43fdb5d62b5384c8cf194476f2215bb22bdab8e427b180a0ee268ae0`. Both files were read only.

* `report.json` verifies all 58 nodes, mounts and scene relationships, all 18 joints and inverse bind matrices, eight clips including sampler/channel definitions and payloads, 23 embedded images and texture definitions, 61 materials, 37 unaffected meshes containing 97 primitives and 1,069 unaffected accessors with exact byte equality. GLB packing offsets can change. The file grew four bytes.
* Mesh 16 preserves all six original attribute and index buffers as exact prefixes. Its appended 2,526 triangles and the 1,931 remaining triangles on mesh 6 equal the original 4,457 triangles including winding, UVs, positions, normals, joints and weights. Vertex multisets are identical. The three spatial components consistently contain 2,526 hem triangles and 966/965 individual boot triangles for proximity thresholds 0.35, 0.5, 1 and 1.25. No welding is applied to output.
* `animated.json` verifies CPU glTF skinning of the 4,345 original partitioned vertices. All 183 authored key times across eight clips have zero displacement from the source. Every one of the 187 original weighted boundary edges is preserved in a full robe. 150 hem edges now stay with the garment. The other 37 are the fitted cuff at Y 30.32–38.35. All 49 cuff vertices remain coincident at every tested key time. The 73 pure plate seam edges likewise remain coincident.
* A mixed gear set has no exact corresponding seam by design. For 24 sampled poses, maximum nearest-surface distances were 3.693 model units from robe leg cuff to plate boot, 5.042 from plate leg cuff to robe boot, and 4.969 from robe boot cuff to plate leg. These are unsigned distances, which include overlap. They cannot establish a visible gap or certify absence of one. Inspect both mixed combinations at the live game camera and close up. The transferred hem uses the same texture references 11–13. In game it now follows the legs tint. A two-tone outfit is a useful visual check.
* `negative.json` records rejection of all 17 adversarial or no-op cases. `khronos.json` confirms zero errors and 1,045 warnings on both original and candidate, with identical codes and counts. Warnings comprise 908 used joint slots with zero weight, 98 runtime-generated tangent sets and 39 skinned mesh nodes with parents. Visual, active gameplay, performance and cache gates are outside this structural report.

## Reproduce

The structural check and negative tests use standard Python 3.10+. The CPU deformation and independent spatial checks also require NumPy and SciPy. Khronos validation uses Node and gltf-validator.

```sh
python3 validate.py ORIGINAL.glb CANDIDATE.glb report.json
python3 negative.py ORIGINAL.glb CANDIDATE.glb > negative.json
OPENBLAS_NUM_THREADS=1 python3 analyze.py ORIGINAL.glb CANDIDATE.glb > animated.json
node khronos.js ORIGINAL.glb CANDIDATE.glb > khronos.json
```

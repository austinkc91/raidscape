# Heavy weapon overlap follow-up

Blender 4.3.2 read the exported GLBs directly and compared posed triangles with a BVH. This follow-up samples a defined subset of each weapon and torso, separate from the recorded game frame checks.

For each heavy model the script selects only triangles with all three vertices predominantly weighted to ForearmR, then restricts the troll to the distal club region (bind-space X greater than 0.78) and the frost giant to the raised axe region (bind-space Y greater than 1.65). These are geometry-based proxies. The exports have two material primitives without a separately named weapon primitive. The torso comparison uses triangles dominated by Pelvis, Spine, Chest, Neck or Head. Clothing, armor and accessories attached to those bones can also register.

The test evaluates the exported LINEAR and STEP animation tracks, composes joint transforms with the inverse binds, then applies vertex weight skinning. It compares the selected weapon and torso surfaces at 25 uniformly spaced times including the endpoints. The count below is the number of samples with any overlapping triangle pair. Every individual count matched the earlier build.

| Model | Attack | Slam |
| --- | ---: | ---: |
| Troll | 7 / 25 | 9 / 25 |
| Frost giant | 9 / 25 | 10 / 25 |

The two earlier game close-ups sampled the respective clips at 0.05395 and 0.75604 seconds. These two specific times returned no intersections in the selected triangles. Other sampled times returned intersections, including Slam at 0.33333 seconds. These measurements indicate an inherited clipping risk on both revisions. They do not assess gameplay hitboxes, prove all sampled Attack poses occur in production combat or quantify the visual severity of individual intersections.

Reproduce from this directory with the two checkout paths.

    OPENBLAS_NUM_THREADS=1 blender -b -t 1 --python-exit-code 1 -P weapon-bvh.py -- /path/to/b65773cc /path/to/8b4ac98b weapon-bvh.json

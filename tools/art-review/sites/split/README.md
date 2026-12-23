# Oak and pine isolation

Use 09f7727065c25093682d327d2881f5942d9c3412 and 0cdd8367a1b310decf0d065b5236bd7fd78c48ab for the native pair. From tools/art-review use the existing native broker, warm and visual validators with the following command.

    node sites/paired.js trees-focus "$BASE" "$TREES" "$NEW"

In the candidate the only new paths are assets/models/nature/oak_pine_atlas.png and assets/models/nature/oak_pine_normal.png. Add both in a later coordinated cache update. Retain both original maps. The two GLB binary chunks are identical to c35bc07. Reversing only image URIs and lengths recovers both prior SHA-256 values. Of 296 GLBs, 26 still consume the original map pair and only oak and pine use the new pair. See report.json and khronos.json. For a read-only audit run verify.py against a clean split checkout. split.py is the original migration for a scratch checkout of c35bc07.

Use cloud-pairs.jpg for the split candidate. Earlier trees-settled images are historical. The four Cloud pairs match camera, weather, lighting, placement and 441 collision samples each. The settled.js fixture has no HUD or live traversal. The binding record checks actual decoded RGBA pixels of both production material slots against the expected 1024² images on oak, pine, pine2 and boulder. Native motion, full-HUD subject visibility and absolute budget review remain required.

# Shared mountain textures in PR 256

**Hold for scope review.** The corrected wall and its two original handoff maps remain intact. Ten other GLBs use the same maps. All ten files match the baseline byte for byte. Replacing the maps changes RGB values at 99.93% of albedo pixels and 99.96% of normal pixels overall. Mean absolute differences per 8-bit channel are 7.70 and 4.14. The report also counts differences in the rasterized, repeat-wrapped UV footprint of each consumer. These figures measure exposure. They cannot establish visible degradation.

Reproduce with Python 3, Pillow and NumPy using baseline 09f7727065c25093682d327d2881f5942d9c3412 and cliff 233be50ae972275c937e9c5e1e09d5c2f4c723d7.

    python3 maps.py "$BASE" "$CLIFF" > "$NEW_JSON"

Review the ten siblings before accepting any shared map replacement. A separate URI change would change the approved GLB hash and need independent verification. No such runtime change is included.

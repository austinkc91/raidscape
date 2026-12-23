#!/usr/bin/env bash
set -euo pipefail
: "${BROKER:?Provide browser-harness.js}" "${VISUAL:?Provide visual-proof.js}" "${WARM:?Provide warm-frame-proof.js}"
: "${1:?Baseline checkout}" "${2:?Corrected checkout}" "${3:?Fresh evidence path}"
here="$(cd "$(dirname "$0")" && pwd)"
bm="$1/assets/models/mountains"
cm="$2/assets/models/mountains"
for file in "$BROKER" "$WARM" "$VISUAL"; do test -f "$file" || { echo "Missing broker or validator: $file" >&2; exit 2; }; done
mkdir "$3"
node "$here/preflight.js" "$1" "$2" | tee "$3/preflight.json"
node "$here/corrected-structure.js" "$cm/cliff_wall.glb" "$bm/cliff_wall.glb" "$cm/mountain_atlas.png" "$cm/mountain_normal.png" "$bm/mountain_atlas.png" "$bm/mountain_normal.png" "$2" "$bm"
node "$here/native-run.js" "$1" "$3/baseline" baseline
node "$here/native-run.js" "$2" "$3/corrected" corrected
node "$here/check-pair.js" "$3"
node "$WARM" "$3/baseline" "$3/corrected" idle idle2
node "$VISUAL" "$3/baseline/browser-harness-result.json" "$3/corrected/browser-harness-result.json" pinecrest-southwall-vis pinecrest-arch-joins-vis
echo "Inspect each original and corrected PNG for actual surface visibility, joins, road and hero legibility. Review warm samples before release."

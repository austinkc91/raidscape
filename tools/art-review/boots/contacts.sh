#!/usr/bin/env bash
set -euo pipefail
export MAGICK_THREAD_LIMIT=1
cd "$(dirname "$0")/captures"
variants=("$@")
rows=()
for zoom in 1 1.85; do
 for pose in Idle Walk Run; do
  row=()
  for outfit in mixed robe; do
   for variant in "${variants[@]}"; do
    source="$variant/$outfit-$pose-$zoom.png"
    test -s "$source" || exit 1
    row+=("(" "$source" -gravity NorthWest -crop 242x210+301+58 +repage -gravity north -background '#142631' -splice 0x30 -fill white -font DejaVu-Sans -pointsize 14 -annotate +0+6 "$variant   $outfit   $pose   ${zoom}×" ")")
   done
  done
  rows+=("(" "${row[@]}" +append ")")
 done
done
convert "${rows[@]}" -append "../contact-${#variants[@]}.png"

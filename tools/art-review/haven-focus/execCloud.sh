#!/bin/bash
set -eu
# node, playwright and Chromium (CHROME_PATH) required
[ "$(git -C "$BASE" rev-parse HEAD)" = 09f7727065c25093682d327d2881f5942d9c3412 ]
[ "$(git -C "$HAVEN" rev-parse HEAD)" = 2ded4a9db7f2016b00e13b78ff9b0247e5bb12be ]
for side in before after; do
 root=$BASE
 if [ "$side" = after ]; then root=$HAVEN; fi
 [ -z "$(git -C "$root" status --porcelain)" ]
 out="$NEW/$side"
 mkdir -p "$NEW"
 mkdir "$out"
 echo full > "$out/go1"
 echo done > "$out/go2"
 node cloud.js "$root" "$out" services
done
node validate.js "$NEW"

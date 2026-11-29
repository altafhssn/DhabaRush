#!/bin/sh
# Runs web/tests/3d_test.js in JavaScriptCore (no browser, no WebGL).
# JSC has no import maps, so web/src/gd, web/lib and the test are copied to a
# temporary folder with the bare 'three' / 'three/addons/...' specifiers
# rewritten to absolute paths. Usage: sh web/tests/run_3d_test.sh [tmp_dir]
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${1:-${TMPDIR:-/tmp}/dhaba_3d_test}
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
rm -rf "$OUT"
mkdir -p "$OUT/web/src/gd" "$OUT/web/tests/ref" "$OUT/web/lib/addons/loaders" "$OUT/web/lib/addons/utils"
fix() {
  sed -e "s#from 'three'#from '$OUT/web/lib/three.module.js'#" \
      -e "s#from 'three/addons/#from '$OUT/web/lib/addons/#" "$1" > "$2"
}
for f in "$ROOT"/web/src/gd/*.js; do fix "$f" "$OUT/web/src/gd/$(basename "$f")"; done
# The ported game files too (friend visits step 3: the last section of the test
# loads galla_node.js, station_node.js, waiter.js and sim.js; no autoload is booted).
(cd "$ROOT/web/src" && find game -name '*.js') | while read -r f; do
  mkdir -p "$OUT/web/src/$(dirname "$f")"
  fix "$ROOT/web/src/$f" "$OUT/web/src/$f"
done
cp "$ROOT/web/lib/three.module.js" "$ROOT/web/lib/three.core.js" "$OUT/web/lib/"
fix "$ROOT/web/lib/addons/loaders/GLTFLoader.js" "$OUT/web/lib/addons/loaders/GLTFLoader.js"
for f in BufferGeometryUtils.js SkeletonUtils.js; do fix "$ROOT/web/lib/addons/utils/$f" "$OUT/web/lib/addons/utils/$f"; done
cp "$ROOT/web/tests/3d_test.js" "$ROOT/web/tests/jsc_shim.js" "$OUT/web/tests/"
"$JSC" -m "$OUT/web/tests/3d_test.js" -- "$ROOT"

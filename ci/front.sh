#!/bin/bash
# Type check, lint, unit tests and the production build. Every step runs even if one fails.
mkdir -p results/front; R=$PWD/results/front
step() { local n=$1; shift; "$@" > "$R/$n.txt" 2>&1; echo "$n exit $?" | tee -a "$R/status.txt"; }
step install npm ci --no-audit --no-fund
step typecheck npx tsc -p tsconfig.app.json --noEmit
step lint npx eslint . --ignore-pattern ci
step vitest npx vitest run --reporter=dot
step build npx vite build
(cd dist && find . -type f | LC_ALL=C sort | xargs sha256sum | sha256sum) > "$R/fingerprint.txt"
cat "$R/fingerprint.txt"
step release php deploy/release/build_release.php --name=ci01 --out=/tmp/rel
step verify php deploy/release/verify_release.php --extract=/tmp/rel-check /tmp/rel/ci01.zip
tar czf "$R/dist.tgz" --exclude=./uploads -C dist .

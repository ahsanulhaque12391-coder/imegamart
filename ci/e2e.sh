#!/bin/bash
# The browser suite against the built site and the stand-in API.
R=$PWD/results/e2e; mkdir -p "$R"
npm ci --no-audit --no-fund > /dev/null 2>&1
node e2e/mock-server.mjs --dist dist --port 4180 > "$R/mock-$PROJECT.txt" 2>&1 &
sleep 2
PLAYWRIGHT_JSON_OUTPUT_NAME="$R/$PROJECT.json" npx playwright test -c e2e/playwright.config.ts --project="$PROJECT" --timeout=12000 --trace=off --reporter=json,list $E2E_FILES > "$R/$PROJECT.txt" 2>&1
echo "$PROJECT exit $?" | tee "$R/status-$PROJECT.txt"
node ci/e2e-short.mjs "$R/$PROJECT.json" > "$R/$PROJECT-short.txt"; tail -3 "$R/$PROJECT.txt"
rm -f "$R/$PROJECT.json"

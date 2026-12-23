#!/bin/bash
# The live shop as it is now, looked at only. If Cloudflare does not let this machine in, it stops there.
R=$PWD/results/audit; mkdir -p "$R"; export BASE=${BASE:-https://immbd.com}
code=$(curl -s -m 20 -o /tmp/home.html -w '%{http_code}' -H 'Cookie: _imm_staff=1' "$BASE/"); echo "the shop answers this machine with $code" | tee "$R/reach-$WHAT-$PART.txt"
if [ "$code" != 200 ] || ! grep -q 'I Mega Mart' /tmp/home.html; then grep -oE '<title>[^<]*' /tmp/home.html | tee -a "$R/reach-$WHAT-$PART.txt"; exit 0; fi
sudo apt-get install -y -qq fonts-noto-core > /dev/null 2>&1 || { sudo apt-get update -qq; sudo apt-get install -y -qq fonts-noto-core > /dev/null; }
mkdir -p /tmp/run && cp ci/audit.mjs ci/lh.mjs /tmp/run/ && cd /tmp/run && npm init -y > /dev/null && npm pkg set type=module > /dev/null && npm i --no-audit --no-fund playwright axe-core lighthouse puppeteer-core 2>&1 | tail -2
if [ "$WHAT" = lh ]; then timeout 2400 node lh.mjs "$R" 2>&1 | tee "$R/lh-$PART.txt"; else timeout 2400 node audit.mjs "$R" 2>&1 | tee "$R/pages-$PART.txt"; fi

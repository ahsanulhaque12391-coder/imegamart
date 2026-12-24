#!/bin/bash
# The same audit on the test copy, which holds the shop's own product texts: every page at 16 widths, taps on a slow
# phone, Google's speed test with and without the container Cloudflare adds.
R=$PWD/results/audit; mkdir -p "$R"; W=$PWD
sudo apt-get install -y -qq fonts-noto-core > /dev/null 2>&1 || { sudo apt-get update -qq; sudo apt-get install -y -qq fonts-noto-core > /dev/null; }
sudo systemctl stop apache2 nginx 2> /dev/null
docker run --rm --network host -v /tmp:/tmp -v "$PWD:$PWD" -w "$PWD" -e IMEGAMART_ENV_FILE=/tmp/site/private/.env immbd-app php ci/seed-live.php | tee "$R/seed.txt"
docker rm -f dev > /dev/null; sed -i 's#^APP_URL=.*#APP_URL=http://127.0.0.1#' /tmp/site/private/.env; chmod -R a+rwX /tmp/site
mkdir -p /tmp/webtmp && chmod 777 /tmp/webtmp
docker run -d --name web --network host -v /tmp/webtmp:/tmp -v /tmp/site:/home/immlbdc1/immbd.com immbd-app > /dev/null
for _ in $(seq 30); do curl -fsS http://127.0.0.1/api/health.php && break; sleep 1; done; echo
openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/k.pem -out /tmp/c.pem -days 2 -subj /CN=127.0.0.1 2> /dev/null
mkdir -p /tmp/run && cp ci/audit.mjs ci/lh.mjs ci/front.mjs /tmp/run/ && cd /tmp/run && npm init -y > /dev/null && npm pkg set type=module > /dev/null && npm i --no-audit --no-fund playwright axe-core lighthouse puppeteer-core 2>&1 | tail -1
node front.mjs > /tmp/front.log 2>&1 & sleep 2; cat /tmp/front.log
export INSECURE=1
if [ "$WHAT" = lh ]; then
  BASE=https://127.0.0.1:8443 RUNS=3 TAG=plain timeout 1900 node lh.mjs "$R" 2>&1 | tee "$R/lh-plain-$PART.txt"
  BASE=https://127.0.0.1:8444 RUNS=3 TAG=container PAGES_ONLY="/ /shop /product/baby-soft-cushioned-potty-training-seat /product/step-first-walker-moon-light /collections/baby-item-toys /cart /checkout /contact" timeout 1500 node lh.mjs "$R" 2>&1 | tee "$R/lh-container-$PART.txt"
else BASE=https://127.0.0.1:8443 timeout 2400 node audit.mjs "$R" 2>&1 | tee "$R/pages-$PART.txt"; fi
docker logs web 2>&1 | grep -E 'PHP (Warning|Fatal|Notice|Deprecated|Parse)|:error\]| 50[0-9] [0-9]' | sed 's/^\[[^]]*\] //' | sort | uniq -c | sort -rn | head -20 | tee "$R/server-errors-$WHAT-$PART.txt"

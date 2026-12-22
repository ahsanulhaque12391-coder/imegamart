#!/bin/bash
# The shop on this machine as a customer and as the owner see it: three orders, every page at five widths, pictures.
R=$PWD/results/shop; mkdir -p "$R"
sudo apt-get install -y -qq fonts-noto-core > /dev/null 2>&1 || { sudo apt-get update -qq; sudo apt-get install -y -qq fonts-noto-core > /dev/null; }  # a phone has a Bangla system font; it draws the taka sign
npm ci --no-audit --no-fund > /dev/null 2>&1
cat > /tmp/login.php <<'P'
<?php require $argv[1] . '/tests/php/bootstrap.php'; echo json_encode(testAdminLogin('http://127.0.0.1'));
P
# From here on Apache serves the shop, in the server's own image with the real .htaccess.
sudo systemctl stop apache2 nginx 2> /dev/null; docker rm -f dev > /dev/null
sed -i 's#^APP_URL=.*#APP_URL=http://127.0.0.1#' /tmp/site/private/.env
mkdir -p /tmp/webtmp && chmod 777 /tmp/webtmp
docker run -d --name web --network host -v /tmp/webtmp:/tmp -v /tmp/site:/home/immlbdc1/immbd.com immbd-app > /dev/null
for _ in $(seq 30); do curl -fsS http://127.0.0.1/api/health.php && break; sleep 1; done; echo
docker run --rm --network host -v /tmp:/tmp -v "$PWD:$PWD" immbd-app php /tmp/login.php "$PWD" > /tmp/login.json
timeout 900 node ci/shop.mjs "$R" 2>&1 | tee "$R/log.txt"
timeout 540 node ci/hang.mjs 2>&1 | tee "$R/hang.txt"

echo '== what the first HTML says, before any JavaScript' | tee "$R/apache.txt"
page() { curl -s -A "${2:-Mozilla/5.0}" -o /tmp/p.html -w "$1  %{http_code}" "http://127.0.0.1$1"; echo "  |  $(grep -oE '<title>[^<]*' /tmp/p.html | cut -c8-)  |  $(grep -oE 'rel="canonical"[^>]*href="[^"]*' /tmp/p.html | sed 's/.*href="//')  |  $(grep -oE 'name="description"[^>]*content="[^"]*' /tmp/p.html | sed 's/.*content="//' | cut -c1-90)"; }
{ for u in / /shop '/shop?cat=kids-games' '/shop?cat=kids-games&sort=price_asc' '/shop?cat=nothing' /contact /faq /about /track-order /terms /shipping-policy /return-policy /refund-policy /privacy-policy /cart /product/table-ball-happy-winner /product/none /no-such-page; do page "$u"; done
  echo '-- link previews'; for u in '/shop?cat=kids-games' /contact /product/table-ball-happy-winner; do page "$u" 'WhatsApp/2.23'; done
  echo '-- closed doors'; for u in /private/.env /.env /api/utils/env.php /api/utils/page_head.php /api/dev-login.php /logs/; do curl -s -o /dev/null -w "$u  %{http_code}\n" "http://127.0.0.1$u"; done; } | tee -a "$R/apache.txt"
docker logs web 2>&1 | grep -E 'PHP (Warning|Fatal|Notice|Deprecated|Parse)|:error\]| 50[0-9] [0-9]' | sed 's/^\[[^]]*\] //' | sort | uniq -c | sort -rn | head -30 | tee "$R/server-errors.txt"

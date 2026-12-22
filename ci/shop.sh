#!/bin/bash
# The shop on this machine as a customer and as the owner see it: three orders, every page at five widths, pictures.
R=$PWD/results/shop; mkdir -p "$R"
npm ci --no-audit --no-fund > /dev/null 2>&1
cat > /tmp/login.php <<'P'
<?php require $argv[1] . '/tests/php/bootstrap.php'; echo json_encode(testAdminLogin('http://127.0.0.1:8090'));
P
docker run --rm --network host -v /tmp:/tmp -v "$PWD:$PWD" immbd-app php /tmp/login.php "$PWD" > /tmp/login.json
node ci/shop.mjs "$R" 2>&1 | tee "$R/log.txt"

echo '== as Apache serves it, with the real .htaccess' | tee "$R/apache.txt"
mkdir -p /tmp/webtmp && chmod 777 /tmp/webtmp
sudo systemctl stop apache2 nginx 2> /dev/null
docker run -d --name web --network host -v /tmp/webtmp:/tmp -v /tmp/site:/home/immlbdc1/immbd.com immbd-app > /dev/null; sleep 3
page() { curl -s -A "${2:-Mozilla/5.0}" -o /tmp/p.html -w "$1  %{http_code}" "http://127.0.0.1$1"; echo "  |  $(grep -oE '<title>[^<]*' /tmp/p.html | cut -c8-)  |  $(grep -oE 'rel="canonical"[^>]*href="[^"]*' /tmp/p.html | sed 's/.*href="//')  |  $(grep -oE 'name="description"[^>]*content="[^"]*' /tmp/p.html | sed 's/.*content="//' | cut -c1-90)"; }
{ for u in / /shop '/shop?cat=kids-games' '/shop?cat=kids-games&sort=price_asc' '/shop?cat=nothing' /contact /faq /about /track-order /terms /shipping-policy /return-policy /refund-policy /privacy-policy /cart /product/table-ball-happy-winner /product/none /no-such-page; do page "$u"; done
  echo '-- link previews'; for u in '/shop?cat=kids-games' /contact /product/table-ball-happy-winner; do page "$u" 'WhatsApp/2.23'; done
  echo '-- closed doors'; for u in /private/.env /.env /api/utils/env.php /api/utils/page_head.php /api/dev-login.php /logs/; do curl -s -o /dev/null -w "$u  %{http_code}\n" "http://127.0.0.1$u"; done; } | tee -a "$R/apache.txt"
docker logs web 2>&1 | grep -iE 'php (warning|fatal|notice|deprecated)|AH0' | sort | uniq -c | head -20 | tee "$R/apache-errors.txt"
docker logs dev 2>&1 | grep -iE 'warning|fatal|notice|deprecated' | sort | uniq -c | head -20 | tee "$R/php-errors.txt"

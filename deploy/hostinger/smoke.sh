#!/bin/sh
# Same requests against a base URL; run once for the live site and once for the container, then diff.
# usage: smoke.sh <base-url> [curl options...]   e.g. smoke.sh http://127.0.0.1:3102 -H 'Host: immbd.com' -H 'X-Forwarded-Proto: https'
B=$1; shift
P=$(curl -s "$@" "$B/sitemap.xml" | grep -o '<loc>[^<]*/product/[^<]*' | head -1 | sed 's|.*immbd.com||')
I=$(curl -s "$@" "$B/api/products.php" | grep -o '/uploads/products/[^"\]*' | head -1)
for u in / "$P" /api/health.php /api/products.php /api/categories.php /api/settings.php /sitemap.xml /robots.txt "$I" \
         /no-such-page-xyz /private/.env /.env /api/utils/env.php /logs/ /api/dev-login.php /admin; do
  printf '%s %s\n' "$u" "$(curl -s -o /tmp/smoke.body -w '%{http_code} %{content_type}' "$@" "$B$u") $(wc -c < /tmp/smoke.body) $(md5sum < /tmp/smoke.body | cut -c1-8)"
done
echo "bot: $(curl -s -A Googlebot "$@" "$B$P" | grep -o '<title>[^<]*' | head -1)"
echo "hdr: $(curl -sI "$@" "$B/" | grep -i '^\(cache-control\|x-frame\|x-content-type\|content-security\|strict-transport\|referrer\)' | cut -c1-60 | sort | tr -d '\r' | tr '\n' '|')"

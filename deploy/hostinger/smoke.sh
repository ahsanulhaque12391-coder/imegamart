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

# ── Exposure checks (Phase-1): sensitive paths must NEVER return 200 ──
# Backups/logs now live in private/ outside the web root; the legacy URLs,
# env files and include-only PHP must stay 403/404. Any 200 = FAIL (exit 1).
fail=0
for u in /storage/backups/backup_2026-01-01_000000.json \
         /storage/backups/backup_2026-01-01_000000_0123456789abcdef.zip \
         /storage/backups/ /storage/ /logs/server.log /logs/ \
         /private/.env /private/backups/ /private/logs/server.log \
         /.env /api/utils/env.php /api/utils/private_paths.php \
         /api/config.local.php /backup_2026-01-01_000000.json; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$@" "$B$u")
  case "$code" in
    403|404) echo "exposure PASS $u -> $code" ;;
    *) echo "exposure FAIL $u -> $code (must be 403/404)"; fail=1 ;;
  esac
done
# Health must report the new protections on.
curl -s "$@" "$B/api/health.php" | grep -q '"backups_protected":true' \
  && echo "exposure PASS health backups_protected" \
  || { echo "exposure FAIL health backups_protected not true"; fail=1; }
[ "$fail" -eq 0 ] && echo "exposure: ALL PASS" || echo "exposure: FAILURES ABOVE"
exit $fail

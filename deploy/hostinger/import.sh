#!/bin/sh
# Runs on the VPS in /opt/immbd: fetch the archive made by m1-export.sh straight from the old origin,
# unpack it as ./site and load the database dump into the immbd db container.
# usage: ./import.sh <random-dir-name> <sha256>
set -eu
cd /opt/immbd
OLD_ORIGIN=151.158.158.100
curl -fsS --resolve "immbd.com:443:$OLD_ORIGIN" -o site.tgz "https://immbd.com/$1/site.tgz"
echo "$2  site.tgz" | sha256sum -c -

rm -rf site.new && mkdir site.new
tar -xzf site.tgz -C site.new --strip-components=1
[ -f site.new/private/.env ] && [ -f site.new/public_html/boot.php ] && gzip -t site.new/private/m1-db.sql.gz
# Workers must not run against a database that is being replaced.
docker compose --profile live stop cron 2>/dev/null || true
if [ -d site ]; then rm -rf site.prev; mv site site.prev; fi
mv site.new site
# PHP owned every file on cPanel; www-data (uid 33) is that user here.
chown -R 33:33 site

val() { grep -m1 "^$1=" site/private/.env | cut -d= -f2- | tr -d '\r' | sed -e 's/^[[:space:]]*//;s/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"; }
DB=$(val DB_NAME); DBU=$(val DB_USER)
DBP=$(val DB_PASS | sed -e 's/[\]/&&/g' -e "s/'/''/g")
case "$DB$DBU" in *[!A-Za-z0-9_]*|'') echo "unexpected DB_NAME/DB_USER"; exit 1;; esac
root() { docker compose exec -T db sh -c 'exec mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" "$@"' sh "$@"; }
docker compose up -d --wait db
root <<SQL
DROP DATABASE IF EXISTS \`$DB\`;
CREATE USER IF NOT EXISTS '$DBU'@'localhost' IDENTIFIED BY '$DBP';
ALTER USER '$DBU'@'localhost' IDENTIFIED BY '$DBP';
SQL
gunzip -c site/private/m1-db.sql.gz | root
root -e "GRANT ALL PRIVILEGES ON \`$DB\`.* TO '$DBU'@'localhost'"

for t in $(root -N -e 'SHOW FULL TABLES WHERE Table_type="BASE TABLE"' "$DB" | cut -f1); do
  echo "$t $(root -N -e "SELECT COUNT(*) FROM \`$t\`" "$DB")"
done > counts-new.txt
if diff site/private/m1-counts.txt counts-new.txt; then echo "ROW COUNTS MATCH: $(wc -l < counts-new.txt) tables"; else echo "ROW COUNTS DIFFER (see above)"; fi
echo "files=$(find site -type f | wc -l) uploads=$(find site/public_html/uploads -type f | wc -l)"
# Recreate: a running container keeps the old ./site directory mounted after the mv above.
docker compose up -d --build --force-recreate app
echo "RESULT: OK"

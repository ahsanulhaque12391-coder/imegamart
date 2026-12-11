#!/bin/sh
# Runs on the OLD cPanel host (one-off cron): dump the database and archive the whole site folder
# for the move to the Hostinger VPS. Reads live data, changes none of it.
# usage: m1-export.sh <random-dir-name>   -> public_html/<random-dir-name>/site.tgz, readable only from the VPS IP
set -eu
B=/home/immlbdc1/immbd.com
ENVF=$B/private/.env
OUT=$B/public_html/$1
VPS_IP=72.62.251.21
case "$1" in *[!a-f0-9]*|'') echo "bad dir name"; exit 1;; esac

# Same parsing as api/utils/env.php for plain and quoted values.
val() { grep -m1 "^$1=" "$ENVF" | cut -d= -f2- | tr -d '\r' | sed -e 's/^[[:space:]]*//;s/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"; }
DB=$(val DB_NAME); DBU=$(val DB_USER); DBH=$(val DB_HOST); [ -n "$DBH" ] || DBH=localhost
MYSQL_PWD=$(val DB_PASS); export MYSQL_PWD
[ -n "$DB" ] && [ -n "$DBU" ] || { echo "DB_NAME/DB_USER missing in .env"; exit 1; }

echo "== $(date -u +%FT%TZ) export start; server tz $(date +%Z%z)"
echo "db_host=$DBH db_name=$DB"
/usr/local/bin/ea-php82 -v | head -1
echo "php modules: $(/usr/local/bin/ea-php82 -m | tr '\n' ' ')"
/usr/local/bin/ea-php82 -r 'foreach(["date.timezone","memory_limit","upload_max_filesize","post_max_size","max_execution_time","max_input_vars","session.save_path"] as $k) echo $k,"=",ini_get($k),"\n";'
mysql -h "$DBH" -u "$DBU" -N -e 'SELECT VERSION(), @@system_time_zone, @@time_zone, @@sql_mode, @@character_set_server, @@collation_server'

mkdir -p "$OUT"
printf 'Order deny,allow\nDeny from all\nAllow from %s\n' "$VPS_IP" > "$OUT/.htaccess"

mysqldump -h "$DBH" -u "$DBU" --single-transaction --routines --triggers --hex-blob \
  --default-character-set=utf8mb4 --databases "$DB" | gzip > "$B/private/m1-db.sql.gz"
gzip -t "$B/private/m1-db.sql.gz"
for t in $(mysql -h "$DBH" -u "$DBU" -N -e 'SHOW FULL TABLES WHERE Table_type="BASE TABLE"' "$DB" | cut -f1); do
  echo "$t $(mysql -h "$DBH" -u "$DBU" -N -e "SELECT COUNT(*) FROM \`$t\`" "$DB")"
done > "$B/private/m1-counts.txt"
echo "tables=$(wc -l < "$B/private/m1-counts.txt") rows=$(awk '{s+=$2} END {print s}' "$B/private/m1-counts.txt") dump_bytes=$(wc -c < "$B/private/m1-db.sql.gz")"

# A file that changes while tar reads it (a log) makes tar exit 1; only 2 is a real failure.
tar -czf "$OUT/site.tgz" -C /home/immlbdc1 --exclude="immbd.com/public_html/$1" immbd.com || [ $? -eq 1 ]
echo "files=$(find "$B" -path "$OUT" -prune -o -type f -print | wc -l) uploads=$(find "$B/public_html/uploads" -type f | wc -l) tgz_bytes=$(wc -c < "$OUT/site.tgz")"
echo "sha256=$(sha256sum "$OUT/site.tgz" | cut -d' ' -f1)"
echo "== $(date -u +%FT%TZ) RESULT: OK"

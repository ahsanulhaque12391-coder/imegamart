#!/bin/bash
# A copy of the shop on this machine with made-up data: same PHP image and MariaDB version as the server.
set -euo pipefail
S=/tmp/site; rm -rf "$S"; mkdir -p "$S/private"
cp -a dist "$S/public_html"; cp -a bin database "$S/"
cat > "$S/private/.env" <<E
APP_URL=http://127.0.0.1:8090
DB_HOST=127.0.0.1
DB_NAME=imegamart_local
DB_USER=shop
DB_PASS=local
SETUP_KEY=
ADMIN_LOGIN_PATH=/ci-admin
APP_ENCRYPTION_KEY=$(openssl rand -base64 32)
TELEGRAM_ENABLED=false
E
chmod -R a+rwX "$S"
docker run -d --name db -p 127.0.0.1:3306:3306 -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 -e TZ=Asia/Dhaka mariadb:10.11 \
  --character-set-server=latin1 --collation-server=latin1_swedish_ci > /dev/null
for _ in $(seq 90); do docker exec db healthcheck.sh --connect --innodb_initialized 2> /dev/null && break; sleep 1; done
docker exec db mariadb -uroot -e "CREATE USER shop@'%' IDENTIFIED BY 'local'; GRANT ALL ON *.* TO shop@'%';"
docker run --rm --network host -v /tmp:/tmp -v "$PWD:$PWD" -w "$PWD" -e IMEGAMART_ENV_FILE=/tmp/site/private/.env immbd-app php ci/seed.php
docker run -d --name dev --network host -v /tmp:/tmp -v "$PWD:$PWD" -e PHP_CLI_SERVER_WORKERS=4 -e IMEGAMART_ENV_FILE=/tmp/site/private/.env \
  immbd-app php -d upload_max_filesize=20M -d post_max_size=25M -S 127.0.0.1:8090 -t "$S/public_html" "$PWD/ci/router.php" > /dev/null
for _ in $(seq 30); do curl -fsS http://127.0.0.1:8090/api/health.php && break; sleep 1; done; echo

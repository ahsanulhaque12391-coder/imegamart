#!/bin/bash
# Google Analytics' own "scrolled 90%" listener on the shop, with nothing sent to anybody.
R="$PWD/results"; mkdir -p "$R"
npm ci --no-audit --no-fund > /dev/null 2>&1
sudo systemctl stop apache2 nginx 2> /dev/null; docker rm -f dev > /dev/null 2>&1
sed -i 's#^APP_URL=.*#APP_URL=http://immbd.example#' /tmp/site/private/.env
mkdir -p /tmp/webtmp && chmod 777 /tmp/webtmp
docker run -d --name web --network host -v /tmp/webtmp:/tmp -v /tmp/site:/home/immlbdc1/immbd.com immbd-app > /dev/null
for _ in $(seq 30); do curl -fsS http://127.0.0.1/api/health.php > /dev/null && break; sleep 1; done
. ci/run.env
cat > /tmp/login.php <<'P'
<?php require $argv[1] . '/tests/php/bootstrap.php'; echo json_encode(testAdminLogin('http://127.0.0.1'));
P
docker run --rm --network host -v /tmp:/tmp -v "$PWD:$PWD" immbd-app php /tmp/login.php "$PWD" > /tmp/login.json
case " $JOBS " in *" track "*) timeout 1200 node ci/track.mjs "$R" "form filled directly,form filled directly on a phone,form after Buy Now,owner with the old mark,owner in a new browser,as live,an admin has signed in on this browser" 2>&1 | tee "$R/track.txt"; exit 0;; esac
timeout 1500 node ci/landing.mjs "$R" 2>&1 | tee "$R/landing.txt"
timeout 600 node ci/ga.mjs "$R" 2>&1 | tee "$R/ga.txt"

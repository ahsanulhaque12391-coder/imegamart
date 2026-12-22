#!/bin/bash
# The PHP suite against the shop on this machine.
mkdir -p results/php
T="docker run --rm --network host -v /tmp:/tmp -v $PWD:$PWD -w $PWD -e TEST_BASE_URL=http://127.0.0.1:8090 -e TEST_SITE_ROOT=/tmp/site/public_html -e TEST_DB_HOST=127.0.0.1 -e TEST_DB_USER=root immbd-app php"
$T tests/php/run.php $PHP_FILTER > results/php/suite.txt 2>&1; echo "suite exit $?" | tee results/php/status.txt
grep -E '^[0-9]+ passed' -A200 results/php/suite.txt | tee results/php/summary.txt
grep -c SKIPPED results/php/suite.txt; grep SKIPPED results/php/suite.txt | tee results/php/skipped.txt
docker logs dev 2>&1 | grep -vE '\[(200|201|204|304)\]|Accepted|Closing' | tail -400 > results/php/server.txt
docker exec db mariadb -uroot -t -e "SELECT NOW() AS database_clock, UTC_TIMESTAMP() AS php_clock, JSON_EXTRACT(JSON_OBJECT('expiry', DATE_FORMAT(UTC_TIMESTAMP() + INTERVAL 5 HOUR, '%Y-%m-%d %H:%i:%s')), '\$.expiry') < NOW() AS old_rule_deletes_a_new_session" | tee results/php/clock.txt

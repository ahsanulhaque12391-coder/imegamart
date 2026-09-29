<?php
/**
 * Test runner:  php tests/php/run.php  [filter]
 *
 * Never sends a live SMS. Every case uses MockSmsProvider or pure functions,
 * and no test prints a secret value.
 */

if (PHP_SAPI !== 'cli') {
    exit(1);
}

require_once __DIR__ . '/bootstrap.php';

$filter = $argv[1] ?? '';
$files = glob(__DIR__ . '/test_*.php');
sort($files);

foreach ($files as $file) {
    if ($filter !== '' && strpos(basename($file), $filter) === false) {
        continue;
    }
    require $file;
}

exit(T::summary());

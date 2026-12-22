<?php
/**
 * Backup and restore (utils/db_backup.php) on a throwaway database holding the
 * full schema: nothing is left out, a restore is all or nothing, and an old
 * copy never re-sends messages or re-issues order numbers.
 */
require_once __DIR__ . '/../../public/api/utils/logger.php';
require_once __DIR__ . '/../../public/api/utils/db_backup.php';

$bkPdo = (static function (): ?PDO {
    $host = getenv('TEST_DB_HOST') ?: '127.0.0.1';
    $user = getenv('TEST_DB_USER') ?: 'root';
    $pass = getenv('TEST_DB_PASS') ?: '';
    $options = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false];
    try {
        $root = new PDO("mysql:host=$host;charset=utf8mb4", $user, $pass, $options);
        $root->exec('DROP DATABASE IF EXISTS imegamart_backup_test');
        $root->exec('CREATE DATABASE imegamart_backup_test CHARACTER SET utf8mb4');
        return new PDO("mysql:host=$host;dbname=imegamart_backup_test;charset=utf8mb4", $user, $pass, $options);
    } catch (PDOException $e) {
        return null;
    }
})();
if ($bkPdo === null) {
    T::group('backup: SKIPPED (no local MySQL)');
    return;
}
schemaRepair($bkPdo);
$bkDir = privateBackupsDir();
$bkClean = static function () use ($bkDir): void {
    foreach (glob("$bkDir/{backup_*,last_error.json,daily.lock}", GLOB_BRACE) as $file) {
        unlink($file);
    }
};
$bkClean();

/** Every row of every table, except what a backup leaves out on purpose. */
$bkState = static function () use ($bkPdo): array {
    $state = [];
    foreach (array_diff(array_keys(schemaActual($bkPdo)), BACKUP_SKIP_TABLES) as $table) {
        $rows = array_map('serialize', $bkPdo->query(backupSelect($table, '*'))->fetchAll(PDO::FETCH_ASSOC));
        sort($rows);
        $state[$table] = $rows;
    }
    return $state;
};
$bkValue = static fn (string $sql) => $bkPdo->query($sql)->fetchColumn();
/** A version 2 file with one line changed, removed or added. */
$bkEdit = static function (string $source, callable $edit) use ($bkDir): string {
    $lines = $edit(explode("\n", rtrim(gzdecode(file_get_contents("$bkDir/$source")), "\n")));
    file_put_contents("$bkDir/edited.gz", gzencode(implode("\n", $lines) . "\n"));
    return "$bkDir/edited.gz";
};
$bkFails = static function (callable $run): string {
    try {
        $run();
        return '';
    } catch (Throwable $e) {
        return $e->getMessage();
    }
};

$bkPdo->exec("SET SESSION sql_mode = ''");
$bkPdo->exec("INSERT INTO admin_users (id, email, password_hash, name, is_active) VALUES (1, 'owner@example.test', 'hash', 'মালিক', 1)");
$bkPdo->exec("INSERT INTO admin_user_roles (user_id, role) VALUES (1, 'admin')");
$bkPdo->exec("INSERT INTO products (id, name, slug, price, stock, variants) VALUES (5, 'ওয়াকার \"Moon\" 🌙', 'moon', 2550, 9, '[{\"name\":\"Red\",\"stock\":3}]')");
$bkPdo->exec("INSERT INTO orders (id, order_id, customer_name, customer_phone, address, total, status, created_at) VALUES
    (1, '26410', 'রহিম', '01700000001', 'ঢাকা\nমিরপুর', 2550, 'pending', '2026-12-01 10:00:00'), (2, '26411', 'করিম', '01700000002', '', 1080, 'confirmed', '2026-12-02 11:30:00')");
$bkPdo->exec("INSERT INTO order_items (order_id, product_id, product_name, quantity, price, total) VALUES (1, 5, 'Moon', 1, 2550, 2550)");
$bkPdo->exec("INSERT INTO order_timeline (order_id, dimension, to_value, internal_note) VALUES ('26411', 'fulfilment', 'confirmed', NULL)");
$bkPdo->exec("INSERT INTO order_guard_list (list_type, phone, reason) VALUES ('block', '01799999999', 'ফেইক')");
$bkPdo->exec("INSERT INTO sms_outbox (order_id, event, channel, recipient, message, status) VALUES ('26410', 'order_received', 'sms', '8801700000001', 'waiting', 'queued'), ('26411', 'order_received', 'sms', '8801700000002', 'done', 'delivered')");
$bkPdo->exec("INSERT INTO site_settings (setting_key, setting_value) VALUES ('order_number_next', '26412'), ('site_branding', '{\"siteName\":\"I Mega Mart\"}'), ('auth_token_abc', '{}'), ('customer_token_abc', '{}'), ('reset_abc', '{}'), ('authXtokenXkept', 'kept')");
$bkPdo->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
$bkMode = $bkValue('SELECT @@SESSION.sql_mode');

T::group('backup: nothing is left out');
$bkPdo->exec('CREATE TABLE added_next_year (id INT PRIMARY KEY, note TEXT) ENGINE=InnoDB');
$bkPdo->exec("INSERT INTO added_next_year VALUES (0, 'id zero'), (7, NULL)");
$bkFirst = backupCreate($bkPdo, 'manual');
T::same([], array_values(array_diff(array_keys(schemaActual($bkPdo)), array_keys($bkFirst['tables']), BACKUP_SKIP_TABLES)), 'every table is in the file, a brand-new one included');
$bkText = gzdecode(file_get_contents("$bkDir/{$bkFirst['filename']}"));
T::ok(strpos($bkText, 'auth_token_abc') === false && strpos($bkText, 'customer_token_abc') === false && strpos($bkText, 'reset_abc') === false, 'sign-in sessions and reset codes are not');
T::ok(strpos($bkText, 'authXtokenXkept') !== false, 'a setting whose name only looks similar is');
T::same('0600', substr(sprintf('%o', fileperms("$bkDir/{$bkFirst['filename']}")), -4), 'only the web user can read the file');
T::same([], glob("$bkDir/*.part"), 'no half-written file is left behind');
$bkList = backupList();
T::same([2, 1, 'manual'], [$bkList[0]['orders'], $bkList[0]['products'], $bkList[0]['kind']], 'the list shows what is inside');
T::same(false, $bkPdo->inTransaction(), 'the connection is left clean');

T::group('restore: every row comes back exactly');
$bkBefore = $bkState();
$bkPdo->exec("UPDATE orders SET status = 'cancelled', address = 'changed'");
$bkPdo->exec("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, total) VALUES ('26412', 'নতুন', '01700000003', 'ঢাকা', 'মিরপুর', 10, 10)");
$bkPdo->exec('DELETE FROM order_guard_list');
$bkPdo->exec("UPDATE products SET stock = 0, name = 'x'");
$bkPdo->exec("UPDATE site_settings SET setting_value = '26413' WHERE setting_key = 'order_number_next'");
$bkChanged = $bkState();
$bkDone = backupRestore($bkPdo, "$bkDir/{$bkFirst['filename']}");
$bkAfter = $bkState();
foreach (['sms_outbox', 'site_settings'] as $bkTable) { // checked below: changed on purpose
    unset($bkBefore[$bkTable], $bkAfter[$bkTable]);
}
T::same($bkBefore, $bkAfter, 'all tables equal the moment of the backup (Bangla, emoji, line breaks, empty and NULL)');
T::same([], $bkDone['untouched'], 'no table was skipped silently');
T::same('suppressed', $bkValue("SELECT status FROM sms_outbox WHERE message = 'waiting'"), 'an SMS that was waiting then is not sent again');
T::same('delivered', $bkValue("SELECT status FROM sms_outbox WHERE message = 'done'"), 'the SMS history is kept');
T::same('26413', (string) $bkValue("SELECT setting_value FROM site_settings WHERE setting_key = 'order_number_next'"), 'the next order number does not go back to one already given out');
T::same('0', (string) $bkValue("SELECT COUNT(*) FROM site_settings WHERE setting_key LIKE 'auth\\_token\\_%'"), 'everyone is signed out');
T::same([$bkMode, '1'], [$bkValue('SELECT @@SESSION.sql_mode'), (string) $bkValue('SELECT @@SESSION.foreign_key_checks')], 'the connection settings are put back');

T::group('restore: a mistake can be undone');
backupRestore($bkPdo, "$bkDir/{$bkDone['safetyBackup']}");
$bkUndone = $bkState();
unset($bkUndone['sms_outbox'], $bkUndone['site_settings'], $bkChanged['sms_outbox'], $bkChanged['site_settings']);
T::same($bkChanged, $bkUndone, 'the automatic safety copy brings back the data from before the restore');

T::group('restore: a bad file changes nothing');
$bkNow = $bkState();
$bkBad = [
    'a row the database refuses (same id twice)' => [static function (array $l): array {
        foreach ($l as $line) {
            if (strpos($line, '["orders"') === 0) {
                array_splice($l, -1, 0, [$line]);
                break;
            }
        }
        $meta = json_decode($l[0], true);
        $meta['tables']['orders']++;
        $end = json_decode(end($l), true);
        $end['rows']++;
        return array_merge([backupJson($meta)], array_slice($l, 1, -1), [backupJson($end)]);
    }, 'Duplicate entry'],
    'a file cut in half' => [static fn (array $l): array => array_slice($l, 0, intdiv(count($l), 2)), 'incomplete'],
    'a missing row' => [static fn (array $l): array => array_merge(array_slice($l, 0, 3), array_slice($l, 4)), 'incomplete'],
    'a damaged line' => [static fn (array $l): array => array_replace($l, [2 => substr($l[2], 0, 20)]), 'damaged at line 3'],
    'a column this site does not have' => [static fn (array $l): array => array_map(static fn ($x) => str_replace('"customer_phone":', '"customer_fax":', $x), $l), 'customer_fax'],
    'a table this site does not have' => [static fn (array $l): array => array_map(static fn ($x) => str_replace('order_timeline', 'order_history', $x), $l), 'order_history'],
    'no active admin' => [static fn (array $l): array => array_map(static fn ($x) => strpos($x, '["admin_users"') === 0 ? str_replace('"is_active":1', '"is_active":0', $x) : $x, $l), 'lock everyone out'],
];
foreach ($bkBad as $bkName => [$bkChange, $bkReason]) {
    $bkMessage = $bkFails(static fn () => backupRestore($bkPdo, $bkEdit($bkFirst['filename'], $bkChange)));
    T::ok($bkMessage !== '' && strpos($bkMessage, $bkReason) !== false, "$bkName is refused" . (strpos($bkMessage, $bkReason) === false ? " ($bkMessage)" : ''));
    T::ok($bkState() === $bkNow && !$bkPdo->inTransaction(), '  and the shop data is untouched');
}
file_put_contents("$bkDir/edited.gz", 'not a backup');
T::ok(strpos($bkFails(static fn () => backupRestore($bkPdo, "$bkDir/edited.gz")), 'not an I Mega Mart backup') !== false, 'any other file is refused');
unlink("$bkDir/edited.gz");

T::group('restore: the older JSON backups still work');
$bkOldTables = [];
foreach (['products', 'site_settings', 'admin_users', 'admin_user_roles', 'orders', 'order_items'] as $bkTable) {
    $bkOldTables[$bkTable] = $bkPdo->query(backupSelect($bkTable, '*'))->fetchAll(PDO::FETCH_ASSOC);
}
file_put_contents("$bkDir/old.json", json_encode(['meta' => ['format' => 'imegamart-json-backup', 'version' => 1, 'exported_at' => '2026-12-01T00:00:00+00:00'], 'tables' => $bkOldTables], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
$bkPdo->exec("UPDATE orders SET customer_name = 'changed'");
$bkOld = backupRestore($bkPdo, "$bkDir/old.json");
T::same('0', (string) $bkValue("SELECT COUNT(*) FROM orders WHERE customer_name = 'changed'"), 'orders are restored');
T::ok(in_array('order_timeline', $bkOld['untouched'], true), 'and the answer names the tables that file does not hold');
unlink("$bkDir/old.json");

T::group('backup: once a day, and it catches up');
$bkClean();
$bkAt = static fn (string $t): int => strtotime("$t UTC");
T::same(true, backupDailyState($bkAt('2026-12-22 10:00'))['due'], 'due when there is no daily backup yet');
$bkAuto = backupRunDaily($bkPdo);
T::ok($bkAuto !== null && strpos($bkAuto['filename'], '_auto.jsonl.gz') !== false, 'the job makes it');
T::same(null, backupRunDaily($bkPdo), 'the next minute it does nothing');
touch("$bkDir/{$bkAuto['filename']}", $bkAt('2026-12-22 21:00:30'));
T::same(false, backupDailyState($bkAt('2026-12-23 20:59'))['due'], 'not due before 3 AM Dhaka time the next day');
T::same(true, backupDailyState($bkAt('2026-12-23 21:00'))['due'], 'due at 3 AM');
T::same(true, backupDailyState($bkAt('2026-12-26 05:00'))['due'], 'still due after days of downtime');
file_put_contents("$bkDir/last_error.json", json_encode(['at' => '2026-12-23T21:00:00+00:00', 'error' => 'disk full']));
T::same([false, true], [backupDailyState($bkAt('2026-12-23 21:20'))['due'], backupDailyState($bkAt('2026-12-23 21:31'))['due']], 'after a failure it waits half an hour, then tries again');
T::same('disk full', backupDailyState()['lastError']['error'], 'and the admin page can show why');

T::group('backup: old files go, the newest three always stay');
$bkClean();
foreach ([1, 20, 30, 40, 50] as $bkDays) {
    $bkFile = sprintf('%s/backup_2026-01-%02d_030000_0123456789abcdef_auto.jsonl.gz', $bkDir, $bkDays % 28 + 1);
    file_put_contents($bkFile, 'x');
    touch($bkFile, time() - $bkDays * 86400);
}
T::same(2, backupPrune(), 'the two oldest of five are removed');
T::same(3, count(backupList()), 'three are kept, although two of them are past 14 days');
$bkClean();

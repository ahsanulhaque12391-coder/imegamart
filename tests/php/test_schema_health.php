<?php
/**
 * Schema health, additive repair and the masked data browser
 * (utils/schema_health.php): the manifest is complete and portable; repair
 * builds an empty database and restores dropped tables, columns and indexes
 * without removing anything it does not know; the browser never shows or
 * searches a secret. DB cases use their own throwaway database.
 */
require_once __DIR__ . '/../../public/api/utils/logger.php';
require_once __DIR__ . '/../../public/api/utils/schema_health.php';

T::group('schema/browser: secret columns and JSON fields are hidden');
foreach (['password_hash', 'reset_token', 'session_key_hash', 'credentials', 'api_key', 'app_secret', 'mfa_seed', 'otp', 'token_fingerprint'] as $shName) {
    T::ok(dbIsSecretName($shName), "$shName is hidden");
}
foreach (['customer_name', 'customer_phone', 'total', 'footprint', 'shipping', 'passenger', 'order_id', 'status'] as $shName) {
    T::ok(!dbIsSecretName($shName), "$shName is shown");
}
$shJson = (string) dbDisplayValue('{"pixelId":"123","fbAccessToken":"EAABsecret","nested":{"apiSecret":"x","label":"ok"}}', 'longtext', false);
T::ok(strpos($shJson, 'EAABsecret') === false && strpos($shJson, '"x"') === false, 'secret JSON fields are masked, however deep');
T::ok(strpos($shJson, '"123"') !== false && strpos($shJson, '"ok"') !== false, 'the other JSON fields stay');
$shToken = str_repeat('ab12', 16);
$shRow = dbDisplayRow('site_settings', ['setting_key' => "auth_token_$shToken", 'setting_value' => '{"userId":1}'], []);
T::ok(strpos(json_encode($shRow), $shToken) === false, 'a session row hides the token in its key');
T::same(DB_BROWSER_MASK, $shRow['setting_value'], 'and its value');
T::same('{"a":1}', dbDisplayRow('site_settings', ['setting_key' => 'site_branding', 'setting_value' => '{"a":1}'], [])['setting_value'], 'ordinary settings stay readable');
T::same('[binary, 2 bytes]', dbDisplayValue("\x00\x01", 'blob', false), 'binary values are summarised');
T::ok(mb_strlen((string) dbDisplayValue(str_repeat('x', 5000), 'text', false)) < 2100, 'very long values are truncated');

T::group('schema/manifest: complete and portable');
$shManifest = schemaManifest()['tables'];
T::ok(count($shManifest) >= 30, 'the manifest lists ' . count($shManifest) . ' tables');
T::same([], array_values(array_diff(array_keys(installCoreTables()), array_keys($shManifest))), 'every installer table is in it');
T::ok(isset($shManifest['admin_mfa'], $shManifest['order_timeline'], $shManifest['telegram_deliveries'], $shManifest['sms_outbox']), 'module tables are in it');
T::ok(isset($shManifest['reviews']['columns']['status'], $shManifest['reviews']['columns']['email']), 'reviews has the columns reviews.php reads');
T::ok(isset($shManifest['categories']['columns']['google_category']), 'categories has the column categories.php reads');
$shPortable = true;
foreach ($shManifest as $shSpec) {
    $shPortable = $shPortable && !preg_match('/AUTO_INCREMENT=\d|COLLATE|current_timestamp\(\)/i', $shSpec['create'])
        && strpos($shSpec['create'], 'CREATE TABLE IF NOT EXISTS') === 0;
}
T::ok($shPortable, 'definitions carry no counters, collations or MariaDB-only spellings');

$shPdo = (static function (): ?PDO {
    $host = getenv('TEST_DB_HOST') ?: '127.0.0.1';
    $user = getenv('TEST_DB_USER') ?: 'root';
    $pass = getenv('TEST_DB_PASS');
    $pass = $pass === false ? '' : $pass;
    try {
        $root = new PDO("mysql:host=$host;charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $root->exec('DROP DATABASE IF EXISTS imegamart_schema_test');
        $root->exec('CREATE DATABASE imegamart_schema_test CHARACTER SET utf8mb4');
        return new PDO("mysql:host=$host;dbname=imegamart_schema_test;charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $e) {
        return null;
    }
})();
if ($shPdo === null) {
    T::group('schema/db: SKIPPED (no local MySQL)');
    return;
}

T::group('schema/db: repair builds an empty database completely');
$shFirst = schemaRepair($shPdo);
T::same([], $shFirst['errors'], 'no errors');
T::same(false, $shFirst['health']['needsRepair'], 'nothing is missing afterwards');
T::same(count($shManifest), $shFirst['health']['summary']['presentTables'], 'every expected table exists');
T::same([], schemaRepair($shPdo)['added'], 'a second run adds nothing');

T::group('schema/db: dropped tables, columns and indexes come back; nothing unknown is removed');
$shPdo->exec("INSERT INTO products (name, slug, price) VALUES ('P', 'p', 10)");
$shPdo->exec("INSERT INTO reviews (product_id, customer_name, rating, comment, is_approved) VALUES (1, 'A', 5, 'ok', 1), (1, 'B', 4, 'meh', 0)");
$shPdo->exec('ALTER TABLE reviews DROP COLUMN status');
$shPdo->exec('DROP TABLE order_timeline');
$shPdo->exec('ALTER TABLE orders DROP INDEX idx_status');
$shPdo->exec('CREATE TABLE zz_owner_table (id INT PRIMARY KEY)');
$shPdo->exec('ALTER TABLE products ADD COLUMN zz_owner_column INT DEFAULT 7');
$shBroken = schemaHealth($shPdo);
T::ok(in_array('reviews.status', $shBroken['summary']['missingColumns'], true), 'health reports the missing column');
T::ok(in_array('order_timeline', $shBroken['summary']['missingTables'], true), 'health reports the missing table');
T::ok((bool) preg_grep('/^orders:/', $shBroken['summary']['missingIndexes']), 'health reports the missing index');
T::same(true, $shBroken['needsRepair'], 'and asks for a repair');
$shFixed = schemaRepair($shPdo);
T::same(false, $shFixed['health']['needsRepair'], 'repair restores all three');
T::ok(in_array('column reviews.status', $shFixed['added'], true) && in_array('table order_timeline', $shFixed['added'], true), 'and lists what it added');
T::same(['A' => 'approved', 'B' => 'pending'], $shPdo->query('SELECT customer_name, status FROM reviews ORDER BY customer_name')->fetchAll(PDO::FETCH_KEY_PAIR), 'reviews approved under the old flag stay approved');
T::ok((bool) $shPdo->query("SHOW TABLES LIKE 'zz_owner_table'")->fetchColumn(), 'an unknown table is kept');
T::ok((bool) $shPdo->query("SHOW COLUMNS FROM products LIKE 'zz_owner_column'")->fetch(), 'an unknown column is kept');
T::same(1, (int) $shPdo->query('SELECT COUNT(*) FROM products')->fetchColumn(), 'no row is touched');

T::group('schema/db: a unique index blocked by duplicate rows is explained, never forced');
$shPdo->exec('ALTER TABLE coupons DROP INDEX code');
$shPdo->exec("INSERT INTO coupons (code, value, valid_from, valid_to) VALUES ('DUP', 1, NOW(), NOW()), ('DUP', 2, NOW(), NOW())");
$shDup = schemaRepair($shPdo);
T::ok((bool) array_filter($shDup['errors'], static fn ($e) => strpos($e['item'], 'index coupons:') === 0 && strpos($e['error'], 'duplicate') !== false), 'the duplicate is named as the reason');
T::same(2, (int) $shPdo->query("SELECT COUNT(*) FROM coupons WHERE code = 'DUP'")->fetchColumn(), 'and no row is deleted to make it fit');

T::group('schema/db: the browser never reveals or matches a secret');
$shPdo->exec("INSERT INTO customers (name, phone, email, password_hash) VALUES ('Rahim Uddin', '01811111111', 'rahim@example.com', 'SECRETHASHVALUE123')");
$shPdo->exec("INSERT INTO site_settings (setting_key, setting_value) VALUES ('auth_token_$shToken', '{\"userId\":1}'), ('site_branding', '{\"x\":1}')");
$shRows = dbBrowseRows($shPdo, 'customers', 'Rahim', 1, 25);
T::same(1, $shRows['total'], 'a name finds the customer');
T::same(DB_BROWSER_MASK, $shRows['rows'][0]['password_hash'] ?? null, 'the password hash is hidden');
T::same(0, dbBrowseRows($shPdo, 'customers', 'SECRETHASH', 1, 25)['total'], 'the hash is never searched in a table');
T::same([], dbSearchAll($shPdo, 'SECRETHASH')['results'], 'nor by the all-table search');
T::same(['customers'], array_column(dbSearchAll($shPdo, 'rahim@example')['results'], 'table'), 'the all-table search finds the email');
T::same([], dbSearchAll($shPdo, substr($shToken, 0, 12))['results'], 'a session token cannot be probed through site_settings keys');
T::ok(strpos(json_encode(dbBrowseRows($shPdo, 'site_settings', '', 1, 100)), $shToken) === false, 'browsing site_settings never shows a token');
T::same(0, dbBrowseRows($shPdo, 'customers', '%', 1, 25)['total'], 'a % is a literal character, not a wildcard');
try {
    dbBrowseRows($shPdo, 'customers`; DROP TABLE orders; --', '', 1, 25);
    T::ok(false, 'an unknown table name is refused');
} catch (InvalidArgumentException $e) {
    T::ok(true, 'an unknown table name is refused');
}
T::ok((bool) $shPdo->query("SHOW TABLES LIKE 'orders'")->fetchColumn(), 'and nothing from it ran');
$shChecks = dbCheckTables($shPdo);
T::same(0, count(array_filter($shChecks, static fn ($c) => !$c['ok'])), 'CHECK TABLE reports every table OK (' . count($shChecks) . ')');

$shPdo->exec('DROP DATABASE imegamart_schema_test');

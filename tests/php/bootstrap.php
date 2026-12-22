<?php
/**
 * Minimal test harness. No Composer is available on this deployment, so rather
 * than adding a package manager to a cPanel PHP project this provides just
 * enough to express real assertions and report failures with a non-zero exit
 * code (so CI or a pre-deploy script can gate on it).
 *
 * Run:  php tests/php/run.php
 */

/**
 * SAFETY: point the env loader at a path that cannot exist, before anything
 * else loads. No test can then resolve real MIM credentials, so no test can
 * reach the provider even by accident — the mock is the only route to a "send".
 */
putenv('IMEGAMART_ENV_FILE=' . sys_get_temp_dir() . '/imegamart-tests-must-not-load-credentials.env');

final class T
{
    public static int $passed = 0;
    public static int $failed = 0;
    /** @var string[] */
    public static array $failures = [];
    private static string $group = '';

    public static function group(string $name): void
    {
        self::$group = $name;
        echo PHP_EOL . "── $name" . PHP_EOL;
    }

    public static function ok(bool $condition, string $label): void
    {
        if ($condition) {
            self::$passed++;
            echo "  PASS  $label" . PHP_EOL;
            return;
        }
        self::$failed++;
        self::$failures[] = self::$group . ' :: ' . $label;
        echo "  FAIL  $label" . PHP_EOL;
    }

    public static function same($expected, $actual, string $label): void
    {
        $equal = $expected === $actual;
        if (!$equal) {
            $label .= sprintf(' (expected %s, got %s)', self::show($expected), self::show($actual));
        }
        self::ok($equal, $label);
    }

    private static function show($value): string
    {
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_array($value)) {
            return json_encode($value, JSON_UNESCAPED_UNICODE);
        }
        if ($value === null) {
            return 'null';
        }
        return "'" . (string) $value . "'";
    }

    public static function summary(): int
    {
        echo PHP_EOL . str_repeat('─', 60) . PHP_EOL;
        printf("%d passed, %d failed%s", self::$passed, self::$failed, PHP_EOL);
        foreach (self::$failures as $failure) {
            echo "  ✗ $failure" . PHP_EOL;
        }
        return self::$failed === 0 ? 0 : 1;
    }
}

/**
 * A throwaway MySQL database for integration tests, so nothing touches the
 * real shop data. Credentials come from the test environment, never from .env.
 */
function testDb(): ?PDO
{
    static $pdo = null;
    static $tried = false;
    if ($tried) {
        return $pdo;
    }
    $tried = true;

    $host = getenv('TEST_DB_HOST') ?: '127.0.0.1';
    $name = getenv('TEST_DB_NAME') ?: 'imegamart_test';
    $user = getenv('TEST_DB_USER') ?: 'root';
    $pass = getenv('TEST_DB_PASS');
    $pass = $pass === false ? '' : $pass;

    try {
        $root = new PDO("mysql:host=$host;charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $root->exec("CREATE DATABASE IF NOT EXISTS `$name` CHARACTER SET utf8mb4");
        $pdo = new PDO("mysql:host=$host;dbname=$name;charset=utf8mb4", $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $e) {
        echo '  (skipping DB tests: ' . $e->getMessage() . ')' . PHP_EOL;
        $pdo = null;
    }

    return $pdo;
}

/**
 * The HTTP suites place real orders on the local site, and orders.php refuses a
 * line the stock cannot cover. Top up the fixture product so each suite tests
 * what it names, not whatever stock earlier suites or runs left. Local DB only.
 */
function testTopUpLocalStock(PDO $local, int $productId = 102, int $min = 50): void
{
    $local->prepare('UPDATE products SET stock = GREATEST(stock, ?) WHERE id = ?')->execute([$min, $productId]);
}

/**
 * Switch a Send Money wallet on (payment_type 'number') on the LOCAL site for
 * one block of an HTTP suite; returns a closure that restores the row exactly
 * as it was. orders.php now refuses a switched-off wallet, and this machine's
 * admin settings should not decide what a test covers. Numbers are untouched.
 */
function testLocalWalletOn(?PDO $local, string $method): callable
{
    if ($local === null) {
        return static function (): void {};
    }
    try {
        $s = $local->prepare('SELECT is_enabled, payment_type FROM payment_settings WHERE gateway_name = ?');
        $s->execute([$method]);
        $saved = $s->fetch(PDO::FETCH_ASSOC) ?: null;
        $local->prepare("INSERT INTO payment_settings (gateway_name, credentials, is_enabled, mode, payment_type) VALUES (?, '{}', 1, 'live', 'number')
                         ON DUPLICATE KEY UPDATE is_enabled = 1, payment_type = 'number'")->execute([$method]);
    } catch (PDOException $e) {
        return static function (): void {};
    }
    return static function () use ($local, $method, $saved): void {
        if ($saved === null) {
            $local->prepare('DELETE FROM payment_settings WHERE gateway_name = ?')->execute([$method]);
            return;
        }
        $local->prepare('UPDATE payment_settings SET is_enabled = ?, payment_type = ? WHERE gateway_name = ?')
            ->execute([$saved['is_enabled'], $saved['payment_type'], $method]);
    };
}

/**
 * Sign in to the LOCAL site's admin through its real login, so the site needs no endpoint
 * that lets anybody in. The account has a password made up for that one request and gets its
 * own back straight after.
 *
 * @param string|null $email null: the first admin of the site
 * @return array{cookie:string, csrf:string} empty strings without a local site and database
 */
function testAdminLogin(string $base, ?string $email = null): array
{
    $none = ['cookie' => '', 'csrf' => ''];
    if (!preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#', $base)) {
        return $none;
    }
    try {
        $db = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $find = $db->prepare("SELECT u.id, u.email, u.password_hash FROM admin_users u LEFT JOIN admin_user_roles r ON r.user_id = u.id
            WHERE u.is_active = 1 AND (u.email = ? OR (? IS NULL AND COALESCE(r.role, 'admin') = 'admin')) ORDER BY u.id LIMIT 1");
        $find->execute([$email, $email]);
        $user = $find->fetch();
        if (!$user) {
            return $none;
        }
        $password = bin2hex(random_bytes(12));
        $set = $db->prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?');
        $set->execute([password_hash($password, PASSWORD_BCRYPT), $user['id']]);
    } catch (PDOException $e) {
        return $none;
    }
    array_map('unlink', glob(sys_get_temp_dir() . '/rate_limits/*.json') ?: []);
    $ch = curl_init("$base/api/auth.php");
    curl_setopt_array($ch, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 20,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode(['action' => 'login', 'email' => $user['email'], 'password' => $password]),
    ]);
    $answer = (string) curl_exec($ch);
    curl_close($ch);
    $set->execute([$user['password_hash'], $user['id']]);
    preg_match_all('/^Set-Cookie:\s*(im_admin_token|im_csrf)=([^;\s]+)/mi', $answer, $m);
    $cookies = array_combine($m[1], $m[2]);
    return isset($cookies['im_admin_token'], $cookies['im_csrf'])
        ? ['cookie' => "im_admin_token={$cookies['im_admin_token']}; im_csrf={$cookies['im_csrf']}", 'csrf' => $cookies['im_csrf']]
        : $none;
}

/** Fixture tables: the guard/SMS schema plus the minimum shop tables we touch. */
function testResetSchema(PDO $pdo): void
{
    // Settings memoised by an earlier suite must be re-read from this schema.
    $GLOBALS['__imm_settings_generation'] = ($GLOBALS['__imm_settings_generation'] ?? 0) + 1;
    foreach (['sms_outbox', 'sms_daily_usage', 'order_guard_attempts', 'order_guard_list',
        'order_guard_audit', 'order_review_queue', 'order_idempotency',
        'orders', 'order_items', 'products', 'site_settings', 'coupons'] as $table) {
        $pdo->exec("DROP TABLE IF EXISTS `$table`");
    }

    require_once __DIR__ . '/../../public/api/utils/guard_schema.php';
    guardSchemaApply($pdo);

    $pdo->exec("CREATE TABLE orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) UNIQUE NOT NULL,
        customer_name VARCHAR(200), customer_phone VARCHAR(20), district VARCHAR(100),
        address TEXT, notes TEXT, subtotal DECIMAL(10,2) DEFAULT 0, delivery DECIMAL(10,2) DEFAULT 0,
        discount DECIMAL(10,2) DEFAULT 0, total DECIMAL(10,2) DEFAULT 0,
        payment VARCHAR(20) DEFAULT 'cod', payment_phone VARCHAR(20), payment_txn_id VARCHAR(100),
        coupon_code VARCHAR(50), status VARCHAR(30) DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE order_items (
        id INT AUTO_INCREMENT PRIMARY KEY, order_id INT, product_id INT,
        product_name VARCHAR(500), variant VARCHAR(200), quantity INT,
        price DECIMAL(10,2), total DECIMAL(10,2)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE products (
        id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(500), price DECIMAL(10,2), stock INT DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE site_settings (
        setting_key VARCHAR(100) PRIMARY KEY, setting_value MEDIUMTEXT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $pdo->exec("CREATE TABLE coupons (
        id INT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(50) UNIQUE, type VARCHAR(20),
        value DECIMAL(10,2), min_order_amount DECIMAL(10,2) DEFAULT 0,
        max_discount DECIMAL(10,2) DEFAULT NULL, usage_limit INT DEFAULT NULL,
        used_count INT DEFAULT 0, is_active TINYINT(1) DEFAULT 1,
        valid_from DATETIME DEFAULT NULL, valid_to DATETIME DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

/** Clear the memoised guard/SMS settings between cases. */
function testResetCaches(): void
{
    // guardConfig() and smsSettings() memoise in function statics; the harness
    // runs each settings-dependent case in its own PHP process to avoid that.
}

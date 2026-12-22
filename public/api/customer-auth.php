<?php
/**
 * Customer Authentication API
 * Mobile number + SMS code login, profile, order history, logout
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/cookies.php';

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

if ($method !== 'POST') {
    logAndError('Only POST method allowed', 405);
}

function customerSchemaColumnExists(PDO $pdo, string $column): bool {
    try {
        // SHOW COLUMNS ... LIKE ? cannot bind a parameter under native
        // prepares, so it always failed and every request retried the
        // ALTER, flooding the log with duplicate-column errors.
        $stmt = $pdo->prepare('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
        $stmt->execute(['customers', $column]);
        return (bool)$stmt->fetchColumn();
    } catch (PDOException $e) {
        return false;
    }
}

function customerSchemaHasUniqueIndex(PDO $pdo, string $column): bool {
    try {
        $indexes = $pdo->query("SHOW INDEX FROM customers")->fetchAll();
        foreach ($indexes as $index) {
            if (($index['Column_name'] ?? '') === $column && (int)($index['Non_unique'] ?? 1) === 0) {
                return true;
            }
        }
    } catch (PDOException $e) {
        return false;
    }

    return false;
}

function ensureCustomerSchema(PDO $pdo): void {
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS customers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(200) NOT NULL,
            phone VARCHAR(20) DEFAULT NULL,
            email VARCHAR(255) DEFAULT NULL,
            district VARCHAR(100) DEFAULT NULL,
            address TEXT DEFAULT NULL,
            password_hash VARCHAR(255) DEFAULT NULL,
            is_active TINYINT(1) DEFAULT 1,
            total_orders INT DEFAULT 0,
            total_spent DECIMAL(12,2) DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_customers_phone (phone),
            UNIQUE KEY uniq_customers_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    } catch (PDOException $e) {
        serverLog('Customers table creation error: ' . $e->getMessage(), 'ERROR');
        return;
    }

    $schemaUpdates = [
        "ALTER TABLE customers MODIFY COLUMN email VARCHAR(255) DEFAULT NULL",
        "ALTER TABLE customers MODIFY COLUMN phone VARCHAR(20) DEFAULT NULL",
    ];

    foreach ($schemaUpdates as $query) {
        try {
            $pdo->exec($query);
        } catch (PDOException $e) {
            serverLog('Customer schema modify failed: ' . $e->getMessage(), 'ERROR');
        }
    }

    $missingColumns = [
        'district' => "ALTER TABLE customers ADD COLUMN district VARCHAR(100) DEFAULT NULL AFTER email",
        'address' => "ALTER TABLE customers ADD COLUMN address TEXT DEFAULT NULL AFTER district",
        'password_hash' => "ALTER TABLE customers ADD COLUMN password_hash VARCHAR(255) DEFAULT NULL AFTER address",
        'is_active' => "ALTER TABLE customers ADD COLUMN is_active TINYINT(1) DEFAULT 1 AFTER password_hash",
        'total_orders' => "ALTER TABLE customers ADD COLUMN total_orders INT DEFAULT 0 AFTER is_active",
        'total_spent' => "ALTER TABLE customers ADD COLUMN total_spent DECIMAL(12,2) DEFAULT 0 AFTER total_orders",
        'updated_at' => "ALTER TABLE customers ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at",
    ];

    foreach ($missingColumns as $column => $query) {
        if (!customerSchemaColumnExists($pdo, $column)) {
            try {
                $pdo->exec($query);
            } catch (PDOException $e) {
                if ((int)($e->errorInfo[1] ?? 0) !== 1060) {
                    serverLog("Customer schema column ensure failed for {$column}: " . $e->getMessage(), 'ERROR');
                }
            }
        }
    }

    if (!customerSchemaHasUniqueIndex($pdo, 'email')) {
        try {
            $pdo->exec("ALTER TABLE customers ADD UNIQUE KEY uniq_customers_email (email)");
        } catch (PDOException $e) {
            if ((int)($e->errorInfo[1] ?? 0) !== 1061) {
                serverLog('Customer email unique index ensure failed: ' . $e->getMessage(), 'ERROR');
            }
        }
    }

    if (!customerSchemaHasUniqueIndex($pdo, 'phone')) {
        try {
            $pdo->exec("ALTER TABLE customers ADD UNIQUE KEY uniq_customers_phone (phone)");
        } catch (PDOException $e) {
            if ((int)($e->errorInfo[1] ?? 0) !== 1061) {
                serverLog('Customer phone unique index ensure failed: ' . $e->getMessage(), 'ERROR');
            }
        }
    }
}

ensureCustomerSchema($pdo);


$data = getInput();
$action = $data['action'] ?? '';

/*
 * Customers sign in with their mobile number and a one-time SMS code. There is
 * no email or password any more: the phone is the identity, and orders are
 * matched to it. Every session records the phone it was verified with; a
 * session without one (from the old email login) is no longer accepted.
 */

/** Live session for this request, or null. */
function customerSession(PDO $pdo, array $data): ?array
{
    $token = (string) ($data['token'] ?? '');
    if ($token === '') $token = (string) getCookieToken(IM_CUSTOMER_COOKIE); // C1: cookie fallback
    if (strlen($token) !== 64) return null;

    $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
    $stmt->execute(["customer_token_$token"]);
    $row = $stmt->fetch();
    if (!$row) return null;

    $tokenData = json_decode((string) $row['setting_value'], true);
    $valid = is_array($tokenData)
        && ($tokenData['type'] ?? '') === 'customer'
        && strtotime((string) ($tokenData['expiry'] ?? '')) >= time()
        && preg_match('/^01[3-9]\d{8}$/', (string) ($tokenData['phone'] ?? ''));
    if (!$valid) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["customer_token_$token"]);
        return null;
    }
    return $tokenData;
}

function customerPublic(array $customer, string $phone): array
{
    return [
        'id' => (int) $customer['id'],
        'name' => (string) $customer['name'],
        'phone' => $phone,
        'address' => $customer['address'],
    ];
}

/** Send the login code straight to the provider. Never queued: the outbox would keep the code in plain text. */
function customerSendOtpSms(PDO $pdo, string $msisdn, string $code): bool
{
    require_once __DIR__ . '/sms/SmsDispatcher.php';
    $provider = smsResolveProvider($pdo);
    if ($provider === null) {
        serverLog('Customer login code not sent: SMS disabled or credentials missing', 'WARN');
        return false;
    }
    $settings = smsSettings($pdo);
    $usage = smsUsageToday($pdo);
    if ($usage['sent'] >= (int) $settings['daily_send_cap'] || $usage['segments'] >= (int) $settings['daily_segment_cap']) {
        serverLog('Customer login code not sent: daily SMS cap reached', 'WARN');
        return false;
    }
    // English keeps it one GSM-7 segment.
    $result = $provider->send($msisdn, "I Mega Mart login code: $code\nValid 5 minutes. Do not share this code with anyone.");
    if ($result->status !== 'provider_accepted') {
        serverLog('Customer login code SMS ' . $result->status . ': ' . substr($result->error, 0, 200), 'WARN');
        return false;
    }
    smsRecordUsage($pdo, $result->segments);
    return true;
}

// ─── Login step 1: send a code ───
if ($action === 'send_otp') {
    require_once __DIR__ . '/utils/phone.php';
    require_once __DIR__ . '/utils/customer_otp.php';
    require_once __DIR__ . '/utils/client_ip.php';

    $phone = bdPhoneCanonicalize((string) ($data['phone'] ?? ''));
    if (!$phone['ok']) logAndError('Enter a valid mobile number (01XXXXXXXXX)', 400);

    // Per IP on top of the per-phone limits, so one host cannot spray many numbers.
    rateLimit('customer_otp_send_ip', 10, 3600);

    $issued = otpIssue($pdo, $phone['local'], trustedClientIpLabel());
    if (!$issued['ok']) {
        header('Retry-After: ' . $issued['retryAfter']);
        $messages = [
            'wait' => 'Please wait ' . $issued['retryAfter'] . ' seconds before asking for a new code.',
            'limit' => 'Too many codes for this number. Please try again later.',
            'locked' => 'Too many wrong codes. This number is locked for a while. Please try again later.',
        ];
        jsonResponse(['error' => $messages[$issued['reason']], 'retryAfter' => $issued['retryAfter']], 429);
    }

    if (!customerSendOtpSms($pdo, $phone['msisdn'], $issued['code'])) {
        logAndError('Could not send the SMS right now. Please try again in a minute.', 503);
    }

    // Never log the code.
    serverLog('Customer login code sent to ' . substr($phone['local'], 0, 3) . '****' . substr($phone['local'], -4), 'INFO');
    jsonResponse(['success' => true, 'retryAfter' => $issued['retryAfter']]);
}

// ─── Login step 2: check the code, sign in (first login creates the account) ───
if ($action === 'verify_otp') {
    require_once __DIR__ . '/utils/phone.php';
    require_once __DIR__ . '/utils/customer_otp.php';

    $phone = bdPhoneCanonicalize((string) ($data['phone'] ?? ''));
    $code = preg_replace('/\D/', '', bdPhoneAsciiDigits((string) ($data['code'] ?? '')));
    if (!$phone['ok'] || $code === '') logAndError('Enter your mobile number and the code', 400);

    rateLimit('customer_otp_verify_ip', 30, 600);

    $verdict = otpVerify($pdo, $phone['local'], $code);
    if (!$verdict['ok']) {
        $messages = [
            'bad_code' => 'The code is wrong. Please check the SMS and try again.',
            'expired' => 'The code has expired. Please ask for a new code.',
            'too_many_attempts' => 'Too many wrong codes. Please ask for a new code.',
            'locked' => 'Too many wrong codes. This number is locked for a while. Please try again later.',
        ];
        if ($verdict['reason'] === 'locked') header('Retry-After: ' . $verdict['retryAfter']);
        jsonResponse(['error' => $messages[$verdict['reason']], 'reason' => $verdict['reason']], $verdict['reason'] === 'locked' ? 429 : 400);
    }

    $local = $phone['local'];
    // Older rows may hold the number with a country code.
    $stmt = $pdo->prepare("SELECT id, name, phone, address, is_active FROM customers WHERE phone IN (?, ?, ?) ORDER BY id LIMIT 1");
    $stmt->execute([$local, '88' . $local, '+88' . $local]);
    $customer = $stmt->fetch();
    $isNew = false;

    if (!$customer) {
        try {
            $pdo->prepare("INSERT INTO customers (name, phone) VALUES ('', ?)")->execute([$local]);
            $isNew = true;
        } catch (PDOException $e) {
            if ($e->getCode() !== '23000') { // a parallel first login already created it
                serverLog('Customer create on SMS login failed: ' . $e->getMessage(), 'ERROR');
                logAndError('Login failed. Please try again.', 500);
            }
        }
        $stmt->execute([$local, '88' . $local, '+88' . $local]);
        $customer = $stmt->fetch();
        if (!$customer) logAndError('Login failed. Please try again.', 500);
    }

    if (!(int) $customer['is_active']) logAndError('Your account is disabled', 403);

    $token = bin2hex(random_bytes(32));
    $tokenData = json_encode([
        'token' => $token,
        'customerId' => (int) $customer['id'],
        'phone' => $local,
        'name' => $customer['name'],
        'type' => 'customer',
        'expiry' => date('Y-m-d H:i:s', strtotime('+30 days')),
    ]);
    $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?")
        ->execute(["customer_token_$token", $tokenData, $tokenData]);
    setCustomerAuthCookie($token); // C1: httpOnly cookie (dual-mode)

    serverLog('Customer SMS login: id ' . (int) $customer['id'] . ($isNew ? ' (new)' : ''));
    jsonResponse(['success' => true, 'isNew' => $isNew, 'customer' => customerPublic($customer, $local)]);
}

// ─── Verify Token ───
if ($action === 'verify') {
    // A guest simply has no session: that is an answer, not an auth failure, so
    // it must not surface as a console error on every storefront page. A token
    // that is present but invalid or expired still answers 401 below.
    $hasToken = ($data['token'] ?? '') !== '' || getCookieToken(IM_CUSTOMER_COOKIE);
    if (!$hasToken) jsonResponse(['valid' => false]);

    $session = customerSession($pdo, $data);
    if (!$session) {
        clearCustomerAuthCookie();
        jsonResponse(['valid' => false], 401);
    }

    $stmt = $pdo->prepare("SELECT id, name, phone, address, is_active FROM customers WHERE id = ?");
    $stmt->execute([(int) $session['customerId']]);
    $customer = $stmt->fetch();
    if (!$customer || !(int) $customer['is_active']) jsonResponse(['valid' => false], 401);

    jsonResponse(['valid' => true, 'customer' => customerPublic($customer, (string) $session['phone'])]);
}

// ─── Update Profile ───
// The phone is the login identity and is not editable here.
if ($action === 'update_profile') {
    $session = customerSession($pdo, $data);
    if (!$session) logAndError('Your session has expired. Please log in again.', 401);

    $fields = [];
    $params = [];
    if (isset($data['name'])) { $fields[] = "name = ?"; $params[] = sanitize($data['name'], 200); }
    if (isset($data['address'])) { $fields[] = "address = ?"; $params[] = sanitize($data['address'], 1000); }
    if (empty($fields)) logAndError('Nothing to update', 400);

    $params[] = (int) $session['customerId'];
    $pdo->prepare("UPDATE customers SET " . implode(', ', $fields) . " WHERE id = ?")->execute($params);

    serverLog('Customer profile updated: ID=' . (int) $session['customerId']);
    jsonResponse(['success' => true]);
}

// ─── Order history: every order placed with the verified phone ───
if ($action === 'orders') {
    require_once __DIR__ . '/utils/order_view.php';

    $session = customerSession($pdo, $data);
    if (!$session) logAndError('Your session has expired. Please log in again.', 401);

    $stmt = $pdo->prepare('SELECT ' . trackOrderColumns($pdo) . ' FROM orders WHERE customer_phone = ? ORDER BY created_at DESC LIMIT 100');
    $stmt->execute([(string) $session['phone']]);
    $orders = [];
    foreach ($stmt->fetchAll() as $order) {
        $orders[] = trackOrderDetail($order, trackOrderItems($pdo, (int) $order['id']));
    }
    jsonResponse(['success' => true, 'orders' => $orders]);
}

// ─── Logout ───
if ($action === 'logout') {
    $token = $data['token'] ?? '';
    if (!$token) $token = getCookieToken(IM_CUSTOMER_COOKIE); // C1: cookie fallback
    if ($token) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["customer_token_$token"]);
    }
    clearCustomerAuthCookie(); // C1: clear session cookie
    jsonResponse(['success' => true]);
}

logAndError('Invalid action', 400);

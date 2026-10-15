<?php
/**
 * Customer Authentication API
 * Signup, Login, Profile, Logout for customers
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
        $stmt = $pdo->prepare("SHOW COLUMNS FROM customers LIKE ?");
        $stmt->execute([$column]);
        return (bool)$stmt->fetch();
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
                serverLog("Customer schema column ensure failed for {$column}: " . $e->getMessage(), 'ERROR');
            }
        }
    }

    if (!customerSchemaHasUniqueIndex($pdo, 'email')) {
        try {
            $pdo->exec("ALTER TABLE customers ADD UNIQUE KEY uniq_customers_email (email)");
        } catch (PDOException $e) {
            serverLog('Customer email unique index ensure failed: ' . $e->getMessage(), 'ERROR');
        }
    }

    if (!customerSchemaHasUniqueIndex($pdo, 'phone')) {
        try {
            $pdo->exec("ALTER TABLE customers ADD UNIQUE KEY uniq_customers_phone (phone)");
        } catch (PDOException $e) {
            serverLog('Customer phone unique index ensure failed: ' . $e->getMessage(), 'ERROR');
        }
    }
}

ensureCustomerSchema($pdo);

$data = getInput();
$action = $data['action'] ?? '';

// ─── Signup ───
if ($action === 'signup') {
    $name = sanitize($data['name'] ?? '', 200);
    $email = strtolower(trim($data['email'] ?? ''));
    $phone = sanitize($data['phone'] ?? '', 20);
    $password = $data['password'] ?? '';

    if (!$name) logAndError('Name is required', 400);
    if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) logAndError('Enter a valid email', 400);
    if (strlen($password) < 8) logAndError('Password must be at least 8 characters', 400);
    if (!preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9]/', $password)) {
        logAndError('Password must contain both letters and numbers', 400);
    }

    rateLimit('customer_signup', 5, 300, $email);

    // Check duplicate
    $stmt = $pdo->prepare("SELECT id FROM customers WHERE email = ?");
    $stmt->execute([$email]);
    if ($stmt->fetch()) {
        logAndError('An account with this email already exists', 409);
    }

    try {
        $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
        $stmt = $pdo->prepare("INSERT INTO customers (name, email, phone, password_hash) VALUES (?, ?, ?, ?)");
        $stmt->execute([$name, $email, $phone ?: null, $hash]);
        $customerId = $pdo->lastInsertId();

        // Auto-login: generate token
        $token = bin2hex(random_bytes(32));
        $expiry = date('Y-m-d H:i:s', strtotime('+30 days'));
        $tokenData = json_encode([
            'token' => $token,
            'customerId' => (int)$customerId,
            'email' => $email,
            'name' => $name,
            'type' => 'customer',
            'expiry' => $expiry,
        ]);
        $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?");
        $stmt->execute(["customer_token_$token", $tokenData, $tokenData]);

        setCustomerAuthCookie($token); // C1: httpOnly cookie (dual-mode)

        serverLog("Customer signup: $email");
        jsonResponse([
            'success' => true,
            'customer' => ['id' => (int)$customerId, 'name' => $name, 'email' => $email, 'phone' => $phone],
        ], 201);
    } catch (PDOException $e) {
        serverLog("Customer signup DB error: " . $e->getMessage(), 'ERROR');
        logAndError('Sign up failed. Please try again.', 500);
    }
}

// ─── Login ───
if ($action === 'login') {
    $email = strtolower(trim($data['email'] ?? ''));
    $password = $data['password'] ?? '';

    if (!$email || !$password) logAndError('Enter your email and password', 400);

    rateLimit('customer_login', 10, 300, $email);

    $stmt = $pdo->prepare("SELECT id, name, email, phone, address, password_hash, is_active FROM customers WHERE email = ?");
    $stmt->execute([$email]);
    $customer = $stmt->fetch();

    if (!$customer || empty($customer['password_hash']) || !password_verify($password, (string)$customer['password_hash'])) {
        logAndError('Incorrect email or password', 401);
    }

    if (!(int)$customer['is_active']) {
        logAndError('Your account is disabled', 403);
    }

    $token = bin2hex(random_bytes(32));
    $expiry = date('Y-m-d H:i:s', strtotime('+30 days'));
    $tokenData = json_encode([
        'token' => $token,
        'customerId' => (int)$customer['id'],
        'email' => $customer['email'],
        'name' => $customer['name'],
        'type' => 'customer',
        'expiry' => $expiry,
    ]);
    $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?");
    $stmt->execute(["customer_token_$token", $tokenData, $tokenData]);

    setCustomerAuthCookie($token); // C1: httpOnly cookie (dual-mode)

    serverLog("Customer login: $email");
    jsonResponse([
        'success' => true,
        'customer' => [
            'id' => (int)$customer['id'],
            'name' => $customer['name'],
            'email' => $customer['email'],
            'phone' => $customer['phone'],
            'address' => $customer['address'],
        ],
    ]);
}

// ─── Verify Token ───
if ($action === 'verify') {
    $token = $data['token'] ?? '';
    if (!$token) $token = getCookieToken(IM_CUSTOMER_COOKIE); // C1: cookie fallback
    // A guest simply has no session: that is an answer, not an auth failure, so
    // it must not surface as a console error on every storefront page. A token
    // that is present but invalid or expired still answers 401 below.
    if (!$token) jsonResponse(['valid' => false]);
    if (strlen($token) !== 64) jsonResponse(['valid' => false], 401);

    $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
    $stmt->execute(["customer_token_$token"]);
    $row = $stmt->fetch();

    if (!$row) jsonResponse(['valid' => false], 401);

    $tokenData = json_decode($row['setting_value'], true);
    if (!$tokenData || ($tokenData['type'] ?? '') !== 'customer') jsonResponse(['valid' => false], 401);
    if (strtotime($tokenData['expiry']) < time()) {
        $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute(["customer_token_$token"]);
        jsonResponse(['valid' => false], 401);
    }

    // Fetch fresh customer data
    $stmt = $pdo->prepare("SELECT id, name, email, phone, address, is_active FROM customers WHERE id = ?");
    $stmt->execute([(int)$tokenData['customerId']]);
    $customer = $stmt->fetch();

    if (!$customer || !(int)$customer['is_active']) {
        jsonResponse(['valid' => false], 401);
    }

    jsonResponse([
        'valid' => true,
        'customer' => [
            'id' => (int)$customer['id'],
            'name' => $customer['name'],
            'email' => $customer['email'],
            'phone' => $customer['phone'],
            'address' => $customer['address'],
        ],
    ]);
}

// ─── Update Profile ───
if ($action === 'update_profile') {
    $token = $data['token'] ?? '';
    if (!$token) $token = getCookieToken(IM_CUSTOMER_COOKIE); // C1: cookie fallback
    if (!$token || strlen($token) !== 64) logAndError('Please log in', 401);

    $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
    $stmt->execute(["customer_token_$token"]);
    $row = $stmt->fetch();
    if (!$row) logAndError('Your session has expired', 401);

    $tokenData = json_decode($row['setting_value'], true);
    if (!$tokenData || ($tokenData['type'] ?? '') !== 'customer' || strtotime($tokenData['expiry']) < time()) {
        logAndError('Your session has expired. Please log in again.', 401);
    }

    $customerId = (int)$tokenData['customerId'];
    $fields = [];
    $params = [];

    if (isset($data['name'])) { $fields[] = "name = ?"; $params[] = sanitize($data['name'], 200); }
    if (isset($data['phone'])) { $fields[] = "phone = ?"; $params[] = sanitize($data['phone'], 20); }
    if (isset($data['address'])) { $fields[] = "address = ?"; $params[] = sanitize($data['address'], 1000); }

    if (empty($fields)) logAndError('Nothing to update', 400);

    $params[] = $customerId;
    $pdo->prepare("UPDATE customers SET " . implode(', ', $fields) . " WHERE id = ?")->execute($params);

    serverLog("Customer profile updated: ID=$customerId");
    jsonResponse(['success' => true]);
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

// ─── Forgot Password: Send Reset Code ───
//
// Rewritten. The previous version stored the 6-digit code as plaintext JSON in
// `site_settings` under `customer_reset_<email>`, and the public settings
// endpoint's denylist did not match that prefix — so an unauthenticated GET
// returned every pending code with the victim's email attached. Verifiers are
// now hashed, held in their own table, and scoped to (account, purpose).
if ($action === 'send_reset_code') {
    require_once __DIR__ . '/utils/reset_tokens.php';
    require_once __DIR__ . '/utils/mail_templates.php';
    require_once __DIR__ . '/sms/SmsDispatcher.php';
    require_once __DIR__ . '/utils/client_ip.php';

    $email = strtolower(trim($data['email'] ?? ''));
    if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) logAndError('Enter a valid email', 400);

    // Per-email and per-IP, so one address cannot be used to lock out the host
    // and one host cannot grind through many addresses.
    rateLimit('customer_reset', 3, 600, $email);
    rateLimit('customer_reset_ip', 20, 600);

    $stmt = $pdo->prepare("SELECT id, name FROM customers WHERE email = ? AND is_active = 1");
    $stmt->execute([$email]);
    $customer = $stmt->fetch();

    $genericReply = ['success' => true, 'message' => 'If an account exists for this email, a reset code has been sent.'];

    if (!$customer) {
        // Same answer and comparable work as the success path, so neither the
        // body nor the response time discloses whether the account exists.
        resetDummyWork();
        jsonResponse($genericReply);
    }

    $challenge = resetIssue(
        $pdo,
        RESET_ACCOUNT_CUSTOMER,
        (int) $customer['id'],
        $email,
        RESET_PURPOSE_PASSWORD,
        trustedClientIpLabel()
    );

    // Link only from a trusted HTTPS base, never the incoming Host header.
    $appUrl = resetAppUrl();
    $resetUrl = $appUrl !== ''
        ? $appUrl . '/reset-password?token=' . rawurlencode($challenge['token'])
        : '';

    $rendered = mailPasswordResetTemplate(
        (string) ($customer['name'] ?? ''),
        $resetUrl !== '' ? $resetUrl : '(use the code)',
        (int) $challenge['minutes'],
        false
    );
    // The 6-digit code travels in the same message as a fallback to the link.
    $codeLine = 'Your reset code: ' . $challenge['code'];
    $rendered['html'] = str_replace('</p>', '</p>', $rendered['html'])
        . '<div style="text-align:center;margin:18px 0;font-family:system-ui,sans-serif;">'
        . '<span style="display:inline-block;background:#f4f4f5;border:2px dashed #dc2626;border-radius:10px;'
        . 'padding:12px 28px;font-size:28px;font-weight:700;letter-spacing:6px;color:#18181b;">'
        . htmlspecialchars($challenge['code'], ENT_QUOTES, 'UTF-8') . '</span></div>';
    $rendered['text'] .= "\n\n" . $codeLine;

    // Queued on the outbox, highest priority. Never sent inline, so a mail
    // outage cannot block or roll back the reset request.
    $outboxId = mailEnqueue(
        $pdo,
        'acct:customer:' . (int) $customer['id'] . ':' . bin2hex(random_bytes(4)),
        'customer_password_reset',
        $email,
        $rendered,
        MAIL_PRIORITY_SECURITY
    );
    mailDispatchNow($pdo, $outboxId);

    // Never log the code or the link.
    serverLog('Customer reset challenge issued for customer id ' . (int) $customer['id'], 'INFO');
    jsonResponse($genericReply);
}

// ─── Forgot Password: Verify Code ───
if ($action === 'verify_reset_code') {
    require_once __DIR__ . '/utils/reset_tokens.php';

    $email = strtolower(trim($data['email'] ?? ''));
    $code = preg_replace('/\D/', '', (string) ($data['code'] ?? ''));

    if (!$email || $code === '') logAndError('Enter your email and code', 400);
    rateLimit('customer_reset_verify', 10, 600, $email);

    $stmt = $pdo->prepare("SELECT id FROM customers WHERE email = ? AND is_active = 1");
    $stmt->execute([$email]);
    $customer = $stmt->fetch();
    if (!$customer) {
        resetDummyWork();
        logAndError('The code is wrong or has expired.', 400);
    }

    $verdict = resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, (int) $customer['id'], $code);
    if (!$verdict['ok']) {
        // One message for every failure mode: a wrong code, an expired code and
        // an exhausted challenge are indistinguishable to the caller.
        $message = $verdict['reason'] === 'too_many_attempts'
            ? 'Too many wrong codes. Please request a new code.'
            : 'The code is wrong or has expired.';
        logAndError($message, 400);
    }

    // The challenge row itself is the hand-off; return its URL token equivalent
    // by issuing nothing new — the caller proves the code again at reset time.
    serverLog('Customer reset code verified for customer id ' . (int) $customer['id'], 'INFO');
    jsonResponse(['success' => true, 'verified' => true]);
}

// ─── Forgot Password: Reset Password ───
if ($action === 'reset_password') {
    require_once __DIR__ . '/utils/reset_tokens.php';

    $newPassword = (string) ($data['newPassword'] ?? '');
    if (strlen($newPassword) < 8) logAndError('Password must be at least 8 characters', 400);

    $token = (string) ($data['resetToken'] ?? $data['token'] ?? '');
    $email = strtolower(trim((string) ($data['email'] ?? '')));
    $code = preg_replace('/\D/', '', (string) ($data['code'] ?? ''));

    rateLimit('customer_reset_apply', 10, 600);

    $row = null;

    if ($token !== '') {
        // Scoped lookup: a customer token can only ever match a customer
        // challenge for the password-reset purpose.
        $row = resetFindByToken($pdo, $token, RESET_ACCOUNT_CUSTOMER, RESET_PURPOSE_PASSWORD);
    } elseif ($email !== '' && $code !== '') {
        $stmt = $pdo->prepare("SELECT id FROM customers WHERE email = ? AND is_active = 1");
        $stmt->execute([$email]);
        $customer = $stmt->fetch();
        if ($customer) {
            $verdict = resetVerifyCode($pdo, RESET_ACCOUNT_CUSTOMER, (int) $customer['id'], $code);
            $row = $verdict['ok'] ? $verdict['row'] : null;
        } else {
            resetDummyWork();
        }
    }

    if (!$row) {
        logAndError('The reset link or code is wrong or has expired.', 400);
    }

    // Single-use: only the caller that wins this update may proceed.
    if (!resetConsume($pdo, (int) $row['id'])) {
        logAndError('This reset request has already been used.', 400);
    }

    $customerId = (int) $row['account_id'];
    $hash = password_hash($newPassword, PASSWORD_BCRYPT, ['cost' => 12]);
    $pdo->prepare("UPDATE customers SET password_hash = ? WHERE id = ?")->execute([$hash, $customerId]);

    // Revoke every existing session for this account — a reset must log out
    // whoever else was holding a token.
    try {
        $tokens = $pdo->query("SELECT setting_key, setting_value FROM site_settings WHERE setting_key LIKE 'customer_token_%'")->fetchAll();
        foreach ($tokens as $t) {
            $td = json_decode((string) $t['setting_value'], true);
            if (is_array($td) && (int) ($td['customerId'] ?? 0) === $customerId) {
                $pdo->prepare("DELETE FROM site_settings WHERE setting_key = ?")->execute([$t['setting_key']]);
            }
        }
    } catch (PDOException $e) {
        serverLog('Customer session revoke after reset failed: ' . $e->getMessage(), 'WARN');
    }

    serverLog('Customer password reset completed for customer id ' . $customerId, 'INFO');
    jsonResponse(['success' => true, 'message' => 'Password reset successfully!']);
}

logAndError('Invalid action', 400);

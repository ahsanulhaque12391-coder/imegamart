<?php
/**
 * Payment Gateway API — bKash Tokenized Checkout
 *
 * POST actions: save_settings, create_payment, execute_payment, query_payment, callback
 * GET: Returns payment settings (admin only)
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../utils/crypto.php';
require_once __DIR__ . '/bKashCheckout.php';
require_once __DIR__ . '/../utils/order_guard.php';

try {
    $pdo = getDB();
} catch (Exception $e) {
    serverLog('Payment API DB connection failed: ' . $e->getMessage(), 'ERROR');
    jsonResponse(['success' => false, 'error' => 'Database connection failed'], 500);
}

try {
    ensurePaymentSettingsSchema($pdo);
} catch (PDOException $e) {
    serverLog('payment_settings schema sync failed: ' . $e->getMessage(), 'ERROR');
    jsonResponse(['success' => false, 'error' => 'Could not create/update the payment_settings table.'], 500);
}

try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_transactions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        payment_method VARCHAR(30) NOT NULL,
        payment_id VARCHAR(100) DEFAULT NULL,
        trx_id VARCHAR(100) DEFAULT NULL,
        amount DECIMAL(10,2) DEFAULT 0,
        payer_reference VARCHAR(100) DEFAULT NULL,
        status VARCHAR(30) DEFAULT 'initiated',
        raw_response TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_order_id (order_id),
        INDEX idx_payment_id (payment_id),
        INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
} catch (PDOException $e) {
    serverLog('payment_transactions table creation failed: ' . $e->getMessage(), 'ERROR');
}

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    // Public endpoint: returns only payment type/enabled status (no credentials)
    if (isset($_GET['public'])) {
        try {
            $stmt = $pdo->query("SELECT gateway_name, is_enabled, payment_type FROM payment_settings ORDER BY id");
            $result = [];
            foreach ($stmt->fetchAll() as $row) {
                $gw = $row['gateway_name'] ?? '';
                if ($gw === '') continue;
                $result[$gw] = [
                    'enabled' => (bool)($row['is_enabled'] ?? false),
                    'payment_type' => $row['payment_type'] ?? 'number',
                ];
            }
            jsonResponse(['success' => true, 'data' => $result]);
        } catch (PDOException $e) {
            jsonResponse(['success' => true, 'data' => []]);
        }
    }

    // Admin endpoint: returns full config with masked credentials
    requireAdmin(['admin', 'moderator']);

    try {
        $stmt = $pdo->query("SELECT * FROM payment_settings ORDER BY updated_at DESC, id DESC");
        $result = [];

        foreach ($stmt->fetchAll() as $row) {
            $gatewayName = (string)($row['gateway_name'] ?? '');
            if ($gatewayName === '' || isset($result[$gatewayName])) {
                continue;
            }

            $creds = extractStoredCredentials($row);
            // Secrets are always masked; the app_key and username only reach the admin role.
            $isAdminRole = ((optionalAdminUser()['role'] ?? '') === 'admin');
            foreach ($creds as $k => $v) {
                $hidden = in_array($k, ['app_secret', 'password'], true)
                    || (!$isAdminRole && in_array($k, ['app_key', 'username'], true));
                if ($hidden) {
                    $creds[$k] = $v ? str_repeat('•', 8) : '';
                }
            }

            $result[$gatewayName] = [
                'enabled' => (bool)($row['is_enabled'] ?? false),
                'credentials' => $creds,
                'is_default' => (bool)($row['is_default'] ?? false),
                'mode' => $row['mode'] ?? 'live',
                'payment_type' => $row['payment_type'] ?? 'number',
            ];
        }

        jsonResponse(['success' => true, 'data' => $result]);
    } catch (PDOException $e) {
        serverLog('Payment GET error: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => true, 'data' => []]);
    }
}

if ($method === 'POST') {
    $data = getInput();
    $action = $data['action'] ?? '';

    switch ($action) {
        case 'save_settings':
            requireAdmin(['admin', 'moderator']);

            $gateway = sanitize($data['gateway_name'] ?? '', 50);
            $credentials = is_array($data['credentials'] ?? null) ? $data['credentials'] : [];
            $enabled = (bool)($data['enabled'] ?? false);
            $isDefault = (bool)($data['is_default'] ?? false);
            $mode = sanitize($data['mode'] ?? 'live', 20);
            $paymentType = sanitize($data['payment_type'] ?? 'number', 20);

            if (!$gateway || !in_array($gateway, ALLOWED_PAYMENT_METHODS, true)) {
                logAndError('Invalid gateway name: ' . $gateway, 400);
            }

            if (!in_array($mode, ['live', 'sandbox'], true)) {
                $mode = 'live';
            }

            if (!in_array($paymentType, ['merchant', 'number'], true)) {
                $paymentType = 'number';
            }

            $existingRow = getPaymentSettingsRow($pdo, $gateway);
            $existingCredentials = $existingRow ? extractStoredCredentials($existingRow) : [];

            foreach ($credentials as $key => $value) {
                if ($value === str_repeat('•', 8) && !empty($existingCredentials[$key])) {
                    $credentials[$key] = $existingCredentials[$key];
                }

                if (is_string($credentials[$key])) {
                    $credentials[$key] = trim($credentials[$key]);
                }
            }

            if ($gateway === 'bkash' && $paymentType === 'merchant' && $enabled) {
                foreach (['app_key' => 'App Key', 'app_secret' => 'App Secret', 'username' => 'Username', 'password' => 'Password'] as $field => $label) {
                    if (empty((string)($credentials[$field] ?? ''))) {
                        logAndError($label . ' required for bKash Merchant API', 400);
                    }
                }
            }

            try {
                $encodedCredentials = encryptCredentials($credentials);
            } catch (Exception $e) {
                serverLog('Credentials encryption failed: ' . $e->getMessage(), 'ERROR');
                logAndError('Credentials encryption failed', 500);
            }

            try {
                if ($isDefault) {
                    $pdo->exec("UPDATE payment_settings SET is_default = 0");
                }

                $stmt = $pdo->prepare("INSERT INTO payment_settings (gateway_name, credentials, is_enabled, is_default, mode, payment_type)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE
                        credentials = VALUES(credentials),
                        is_enabled = VALUES(is_enabled),
                        is_default = VALUES(is_default),
                        mode = VALUES(mode),
                        payment_type = VALUES(payment_type)");
                $stmt->execute([$gateway, $encodedCredentials, $enabled ? 1 : 0, $isDefault ? 1 : 0, $mode, $paymentType]);

                syncLegacyPaymentSettingsColumns($pdo, $gateway, $credentials);

                serverLog("Payment settings saved: $gateway");
                jsonResponse(['success' => true, 'message' => 'Settings saved']);
            } catch (PDOException $e) {
                logAndError('Failed to save: ' . $e->getMessage(), 500);
            }
            break;

        case 'create_payment':
            // Same binding as bkash/create.php: an existing unpaid bKash order,
            // its server total, and a server-built callback. The client's
            // amount and callback_url used to be taken as given.
            require_once __DIR__ . '/../utils/bkash_binding.php';
            $orderId = substr(preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($data['order_id'] ?? '')), 0, 50);
            if (!$orderId) logAndError('order_id required', 400);
            $binding = bkashBindOrder($pdo, $orderId);
            if (!$binding['ok']) {
                jsonResponse(['success' => false, 'error' => $binding['error'], 'code' => $binding['code']], 422);
            }
            $amount = round((float) $binding['order']['total'], 2);
            $callbackURL = bkashCallbackUrl();

            // ── AUTHORITATIVE ORDER GATE, before any payment session ──
            // This action has no admin check, so a direct request could
            // otherwise start a payment for a number the shop has blocked.
            $payGate = guardEvaluateOrder($pdo, [
                'phone' => (string) $binding['order']['customer_phone'],
                'sessionId' => (string) ($data['session_id'] ?? ''),
            ]);
            if ($payGate['decision'] !== GUARD_DECISION_ACCEPT) {
                jsonResponse([
                    'success' => false,
                    'error'   => $payGate['decision'] === GUARD_DECISION_INVALID
                        ? bdPhoneFormatMessage() : bdPhoneSuspiciousMessage(),
                    'code'    => $payGate['decision'] === GUARD_DECISION_INVALID ? 'invalid_phone' : 'phone_blocked',
                    'field'   => 'phone',
                ], 422);
            }

            if (!function_exists('curl_init')) {
                serverLog('bKash payment failed: cURL extension not loaded', 'ERROR');
                logAndError('The server has no cURL extension. Ask the hosting provider to enable cURL.', 500);
            }

            $bkash = getBkashInstance($pdo);
            if (!$bkash) {
                serverLog('bKash create_payment failed: no valid bKash configuration found in payment_settings table', 'ERROR');
                logAndError('bKash is not configured. Set the credentials under Admin → Courier → bKash and save.', 400);
            }

            try {
                $result = $bkash->createPayment($amount, $orderId, $callbackURL);
                jsonResponse(['success' => true, 'data' => $result]);
            } catch (Exception $e) {
                serverLog('bKash createPayment exception: ' . $e->getMessage(), 'ERROR');
                jsonResponse(['success' => false, 'error' => 'Could not create the bKash payment. Please try again.'], 400);
            }
            break;

        case 'execute_payment':
            $paymentID = sanitize($data['paymentID'] ?? '', 100);
            if (!$paymentID) logAndError('paymentID required', 400);

            $bkash = getBkashInstance($pdo);
            if (!$bkash) logAndError('bKash not configured', 400);

            try {
                $result = $bkash->executePayment($paymentID);

                if (($result['statusCode'] ?? '') === '0000' && ($result['transactionStatus'] ?? '') === 'Completed') {
                    $pdo->prepare("UPDATE payment_transactions SET status = 'completed', trx_id = ?, amount = ?, payer_reference = ?, raw_response = ? WHERE payment_id = ?")
                        ->execute([
                            $result['trxID'] ?? '',
                            $result['amount'] ?? 0,
                            $result['payerReference'] ?? '',
                            json_encode($result),
                            $paymentID,
                        ]);

                    $stmt = $pdo->prepare("SELECT order_id FROM payment_transactions WHERE payment_id = ?");
                    $stmt->execute([$paymentID]);
                    $orderId = $stmt->fetchColumn();

                    if ($orderId) {
                        $pdo->prepare("UPDATE orders SET payment = 'bkash', payment_txn_id = ?, status = 'confirmed' WHERE order_id = ?")
                            ->execute([$result['trxID'] ?? '', $orderId]);
                        require_once __DIR__ . '/../utils/checkout_leads.php';
                        telegramOrderConfirmed($pdo, (string) $orderId);
                    }

                    serverLog("bKash payment completed: $paymentID, TrxID: " . ($result['trxID'] ?? ''));
                    jsonResponse(['success' => true, 'data' => $result]);
                }

                $pdo->prepare("UPDATE payment_transactions SET status = 'failed', raw_response = ? WHERE payment_id = ?")
                    ->execute([json_encode($result), $paymentID]);

                jsonResponse(['success' => false, 'error' => $result['statusMessage'] ?? 'Payment failed', 'data' => $result], 400);
            } catch (Exception $e) {
                serverLog('bKash executePayment exception: ' . $e->getMessage(), 'ERROR');
                jsonResponse(['success' => false, 'error' => 'The payment could not be completed. Please try again.'], 400);
            }
            break;

        case 'query_payment':
            requireAdmin(['admin', 'moderator']);
            $paymentID = sanitize($data['paymentID'] ?? '', 100);
            if (!$paymentID) logAndError('paymentID required', 400);

            $bkash = getBkashInstance($pdo);
            if (!$bkash) logAndError('bKash not configured', 400);

            try {
                $result = $bkash->queryPayment($paymentID);
                jsonResponse(['success' => true, 'data' => $result]);
            } catch (Exception $e) {
                serverLog('bKash queryPayment exception: ' . $e->getMessage(), 'ERROR');
                jsonResponse(['success' => false, 'error' => 'Could not query the payment. Please try again.'], 400);
            }
            break;

        case 'callback':
            $paymentID = sanitize($data['paymentID'] ?? $_GET['paymentID'] ?? '', 100);
            $status = sanitize($data['status'] ?? $_GET['status'] ?? '', 50);

            // Validate paymentID format
            if (!$paymentID || !preg_match('/^[A-Za-z0-9]+$/', $paymentID)) {
                jsonResponse(['success' => false, 'error' => 'Invalid paymentID'], 400);
            }

            if ($status === 'success' && $paymentID) {
                $bkash = getBkashInstance($pdo);
                if ($bkash) {
                    try {
                        $result = $bkash->executePayment($paymentID);
                        
                        // SECURITY: Verify payment amount matches order
                        if (($result['statusCode'] ?? '') === '0000') {
                            $stmt = $pdo->prepare("SELECT order_id FROM payment_transactions WHERE payment_id = ?");
                            $stmt->execute([$paymentID]);
                            $txnOrderId = $stmt->fetchColumn();
                            
                            if ($txnOrderId) {
                                // Verify amount matches
                                $orderStmt = $pdo->prepare("SELECT total FROM orders WHERE order_id = ?");
                                $orderStmt->execute([$txnOrderId]);
                                $orderTotal = floatval($orderStmt->fetchColumn());
                                $paidAmount = floatval($result['amount'] ?? 0);
                                
                                if (abs($orderTotal - $paidAmount) > 1) {
                                    serverLog("bKash amount mismatch: order=$orderTotal, paid=$paidAmount for $paymentID", 'ERROR');
                                    $pdo->prepare("UPDATE payment_transactions SET status = 'amount_mismatch', raw_response = ? WHERE payment_id = ?")
                                        ->execute([json_encode($result), $paymentID]);
                                    jsonResponse(['success' => false, 'error' => 'Payment amount mismatch'], 400);
                                }
                            }

                            $pdo->prepare("UPDATE payment_transactions SET status = 'completed', trx_id = ?, amount = ?, raw_response = ? WHERE payment_id = ?")
                                ->execute([$result['trxID'] ?? '', $result['amount'] ?? 0, json_encode($result), $paymentID]);

                            if ($txnOrderId) {
                                $pdo->prepare("UPDATE orders SET payment = 'bkash', payment_txn_id = ?, status = 'confirmed' WHERE order_id = ?")
                                    ->execute([$result['trxID'] ?? '', $txnOrderId]);
                                require_once __DIR__ . '/../utils/checkout_leads.php';
                                telegramOrderConfirmed($pdo, (string) $txnOrderId);
                            }

                            jsonResponse(['success' => true, 'message' => 'Payment completed', 'data' => $result]);
                        }
                    } catch (Exception $e) {
                        serverLog("bKash callback error: " . $e->getMessage(), 'ERROR');
                    }
                }
            }

            if ($paymentID) {
                $pdo->prepare("UPDATE payment_transactions SET status = ? WHERE payment_id = ?")
                    ->execute([$status === 'cancel' ? 'cancelled' : 'failed', $paymentID]);
            }

            jsonResponse(['success' => false, 'error' => 'Payment ' . ($status ?: 'failed')], 400);
            break;

        default:
            logAndError('Invalid action', 400);
    }
}

function getBkashInstance(PDO $pdo): ?BkashCheckout {
    try {
        $stmt = $pdo->prepare("SELECT * FROM payment_settings WHERE gateway_name = 'bkash' AND is_enabled = 1 ORDER BY updated_at DESC, id DESC LIMIT 1");
        $stmt->execute();
        $row = $stmt->fetch();
        if (!$row) return null;

        $creds = extractStoredCredentials($row);
        if (empty($creds['app_key'])) return null;

        if (($row['mode'] ?? 'live') === 'sandbox') {
            $creds['base_url'] = 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
        } else {
            $creds['base_url'] = $creds['base_url'] ?? 'https://tokenized.pay.bka.sh/v1.2.0-beta';
        }

        return new BkashCheckout($pdo, $creds);
    } catch (PDOException $e) {
        return null;
    }
}

// logAndError is inherited from logger.php via config.php

function ensurePaymentSettingsSchema(PDO $pdo): void {
    $pdo->exec("CREATE TABLE IF NOT EXISTS payment_settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        gateway_name VARCHAR(50) UNIQUE NOT NULL,
        credentials TEXT NOT NULL,
        is_enabled TINYINT(1) DEFAULT 0,
        is_default TINYINT(1) DEFAULT 0,
        mode VARCHAR(20) DEFAULT 'live',
        payment_type VARCHAR(20) DEFAULT 'number',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    if (!paymentSettingsColumnExists($pdo, 'gateway_name')) {
        $pdo->exec("ALTER TABLE payment_settings ADD COLUMN gateway_name VARCHAR(50) NULL");
    }

    foreach ([
        'credentials' => "TEXT NULL",
        'is_enabled' => "TINYINT(1) DEFAULT 0",
        'is_default' => "TINYINT(1) DEFAULT 0",
        'mode' => "VARCHAR(20) DEFAULT 'live'",
        'payment_type' => "VARCHAR(20) DEFAULT 'number'",
        'created_at' => "DATETIME DEFAULT CURRENT_TIMESTAMP",
        'updated_at' => "DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP",
    ] as $column => $definition) {
        if (!paymentSettingsColumnExists($pdo, $column)) {
            $pdo->exec("ALTER TABLE payment_settings ADD COLUMN {$column} {$definition}");
        }
    }

    if (paymentSettingsColumnExists($pdo, 'provider')) {
        $pdo->exec("UPDATE payment_settings SET gateway_name = provider WHERE (gateway_name IS NULL OR gateway_name = '') AND provider IS NOT NULL AND provider <> ''");
    }

    backfillPaymentSettingCredentials($pdo);

    $pdo->exec("UPDATE payment_settings SET gateway_name = CONCAT('gateway_', id) WHERE gateway_name IS NULL OR gateway_name = ''");
    $pdo->exec("DELETE ps_old FROM payment_settings ps_old INNER JOIN payment_settings ps_new ON ps_old.gateway_name = ps_new.gateway_name AND ps_old.id < ps_new.id");

    if (!paymentSettingsHasUniqueIndex($pdo, 'gateway_name')) {
        $pdo->exec("ALTER TABLE payment_settings MODIFY gateway_name VARCHAR(50) NOT NULL");
        $pdo->exec("ALTER TABLE payment_settings ADD UNIQUE KEY uk_payment_settings_gateway_name (gateway_name)");
    }
}

function getPaymentSettingsRow(PDO $pdo, string $gateway): ?array {
    $stmt = $pdo->prepare("SELECT * FROM payment_settings WHERE gateway_name = ? ORDER BY updated_at DESC, id DESC LIMIT 1");
    $stmt->execute([$gateway]);
    return $stmt->fetch() ?: null;
}

function extractStoredCredentials(array $row): array {
    $credentials = [];

    if (!empty($row['credentials']) && is_string($row['credentials'])) {
        // Try decryption first, falls back to plain JSON for legacy data
        $decrypted = decryptCredentials($row['credentials']);
        if (is_array($decrypted)) {
            $credentials = $decrypted;
        }
    }

    // Legacy column fallback
    foreach (['app_key', 'app_secret', 'username', 'password', 'base_url', 'callback_url'] as $field) {
        if (array_key_exists($field, $row) && $row[$field] !== null && $row[$field] !== '') {
            $credentials[$field] = $row[$field];
        }
    }

    return $credentials;
}

function backfillPaymentSettingCredentials(PDO $pdo): void {
    $stmt = $pdo->query("SELECT * FROM payment_settings");
    $update = $pdo->prepare("UPDATE payment_settings SET credentials = ? WHERE id = ?");

    foreach ($stmt->fetchAll() as $row) {
        $creds = extractStoredCredentials($row);
        try {
            $encrypted = encryptCredentials($creds);
        } catch (Exception $e) {
            $encrypted = json_encode($creds, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if ($encrypted === false) $encrypted = '{}';
        }
        $update->execute([$encrypted, $row['id']]);
    }
}

function syncLegacyPaymentSettingsColumns(PDO $pdo, string $gateway, array $credentials): void {
    $updates = [];
    $params = [];

    if (paymentSettingsColumnExists($pdo, 'provider')) {
        $updates[] = 'provider = ?';
        $params[] = $gateway;
    }

    foreach (['app_key', 'app_secret', 'username', 'password', 'base_url', 'callback_url'] as $field) {
        if (paymentSettingsColumnExists($pdo, $field)) {
            $updates[] = $field . ' = ?';
            $params[] = $credentials[$field] ?? null;
        }
    }

    if (empty($updates)) {
        return;
    }

    $params[] = $gateway;
    $stmt = $pdo->prepare("UPDATE payment_settings SET " . implode(', ', $updates) . " WHERE gateway_name = ?");
    $stmt->execute($params);
}

function paymentSettingsColumnExists(PDO $pdo, string $column): bool {
    // Use quote() instead of prepare() — SHOW COLUMNS LIKE ? fails on some MySQL/MariaDB versions
    $safe = preg_replace('/[^a-zA-Z0-9_]/', '', $column);
    $stmt = $pdo->query("SHOW COLUMNS FROM payment_settings LIKE '" . $safe . "'");
    return (bool)$stmt->fetch();
}

function paymentSettingsHasUniqueIndex(PDO $pdo, string $column): bool {
    $stmt = $pdo->query("SHOW INDEX FROM payment_settings");
    foreach ($stmt->fetchAll() as $index) {
        if (($index['Column_name'] ?? '') === $column && (int)($index['Non_unique'] ?? 1) === 0) {
            return true;
        }
    }
    return false;
}
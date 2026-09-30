<?php
/**
 * bKash Payment Gateway - Configuration
 * Loads credentials from database (payment_settings table)
 * PHP 7.4 compatible
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../utils/crypto.php';

function getBkashCredentials() {
    try {
        $pdo = getDB();
        
        // Ensure table exists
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

        $stmt = $pdo->prepare("SELECT * FROM payment_settings WHERE gateway_name = 'bkash' AND is_enabled = 1 ORDER BY updated_at DESC, id DESC LIMIT 1");
        $stmt->execute();
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return null;
        }

        // Extract credentials — supports encrypted and legacy plain JSON
        $creds = array();
        if (!empty($row['credentials']) && is_string($row['credentials'])) {
            $decrypted = decryptCredentials($row['credentials']);
            if (is_array($decrypted)) {
                $creds = $decrypted;
            }
        }

        // Legacy column fallback
        foreach (array('app_key', 'app_secret', 'username', 'password', 'base_url') as $field) {
            if (isset($row[$field]) && $row[$field] !== null && $row[$field] !== '') {
                $creds[$field] = $row[$field];
            }
        }

        if (empty($creds['app_key']) || empty($creds['app_secret']) || empty($creds['username']) || empty($creds['password'])) {
            return null;
        }

        $mode = isset($row['mode']) ? $row['mode'] : 'live';
        if ($mode === 'sandbox') {
            $creds['base_url'] = 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';
        } else {
            $creds['base_url'] = isset($creds['base_url']) && $creds['base_url'] ? $creds['base_url'] : 'https://tokenized.pay.bka.sh/v1.2.0-beta';
        }

        $creds['mode'] = $mode;
        $creds['payment_type'] = isset($row['payment_type']) ? $row['payment_type'] : 'merchant';

        return $creds;
    } catch (Exception $e) {
        if (function_exists('serverLog')) {
            serverLog('bKash config load error: ' . $e->getMessage(), 'ERROR');
        }
        return null;
    }
}

/**
 * Get allowed CORS origin for bKash endpoints
 */
function getBkashCorsOrigin() {
    // Both storefront domains are listed rather than swapped: while the site
    // moves to immbd.com, imegamartbd.com may still be serving, and an origin
    // missing from here has its bKash callbacks refused. SITE_DOMAIN below
    // still covers any domain not named at all.
    $allowed = array(
        'https://immbd.com',
        'https://www.immbd.com',
        'https://imegamartbd.com',
        'https://www.imegamartbd.com',
        'http://localhost:5173',
        'http://localhost:8080',
        'http://localhost:3000',
    );
    $origin = isset($_SERVER['HTTP_ORIGIN']) ? $_SERVER['HTTP_ORIGIN'] : '';
    if (in_array($origin, $allowed, true)) {
        return $origin;
    }
    // In production, reject unknown origins
    if (defined('SITE_DOMAIN') && SITE_DOMAIN !== '*') {
        return rtrim(SITE_DOMAIN, '/');
    }
    return $allowed[0];
}

/**
 * Send JSON response with CORS headers
 */
function bkashJsonResponse($data, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Access-Control-Allow-Origin: ' . getBkashCorsOrigin());
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Handle CORS preflight
 */
function handleCors() {
    $origin = getBkashCorsOrigin();
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Methods: POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        header('Access-Control-Max-Age: 86400');
        http_response_code(204);
        exit;
    }
}

handleCors();

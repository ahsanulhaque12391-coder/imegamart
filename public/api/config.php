<?php
/**
 * Database & Application Configuration — Enterprise Hardened
 * 
 * SECURITY: credentials live in the private .env outside the web root
 * (utils/db_config.php). A legacy api/config.local.php is still honoured.
 */

require_once __DIR__ . '/utils/db_config.php';

// ── Payment methods the shop accepts (mirrored in src/lib/paymentMethods.ts) ──
// Wallets are paid by send-money and must carry a sender number + transaction ID.
define('WALLET_PAYMENT_METHODS', ['bkash', 'nagad', 'rocket', 'upay']);
define('ALLOWED_PAYMENT_METHODS', array_merge(['cod'], WALLET_PAYMENT_METHODS));

// Load utilities
require_once __DIR__ . '/utils/logger.php';

// ── Security Headers (applied to ALL API responses) ──
// CLI/cron workers include this file for getDB() and the shared constants; they
// have no HTTP response, so skip everything header- and CORS-related there.
if (PHP_SAPI !== 'cli') {
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('X-XSS-Protection: 1; mode=block');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
header('Cache-Control: no-store, no-cache, must-revalidate');

// CORS — the site's own origin, plus the Vite dev ports only when the API
// itself runs on localhost. Never `*` (it would pair with credentials), and no
// Allow-Origin header at all for an origin that is not on the list.
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$requestHost = (string) ($_SERVER['HTTP_HOST'] ?? '');
$scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$allowedOrigins = [$scheme . '://' . $requestHost];
if (defined('SITE_DOMAIN') && SITE_DOMAIN !== '*') {
    $allowedOrigins[] = rtrim(SITE_DOMAIN, '/');
}
if (preg_match('/^(localhost|127\.0\.0\.1)(:\d+)?$/', $requestHost)) {
    foreach (['5173', '8080', '3000', '4180'] as $devPort) {
        $allowedOrigins[] = "http://localhost:$devPort";
        $allowedOrigins[] = "http://127.0.0.1:$devPort";
    }
}
if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Credentials: true');
}
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-CSRF-Token');
header('Vary: Origin');
header('Content-Type: application/json; charset=utf-8');

// Preflight — respond immediately
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}

// ── Hide PHP version ──
header_remove('X-Powered-By');
} // end: web-only response headers

function getDB(): PDO {
    static $pdo = null;
    if ($pdo !== null) return $pdo;

    if (!dbConfigured()) {
        serverLog('Database is not configured: set DB_NAME, DB_USER and DB_PASS in the private .env', 'CRITICAL');
        if (PHP_SAPI === 'cli') {
            fwrite(STDERR, 'Database is not configured. Set DB_HOST, DB_NAME, DB_USER and DB_PASS in the private .env.' . PHP_EOL);
            exit(1);
        }
        http_response_code(503);
        echo json_encode(['success' => false, 'error' => 'Setup incomplete: the database is not configured.']);
        exit;
    }

    try {
        $pdo = new PDO(
            'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
            DB_USER,
            DB_PASS,
            [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE  => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES    => false,
                PDO::ATTR_PERSISTENT          => true,
                PDO::MYSQL_ATTR_FOUND_ROWS    => true,
            ]
        );
        
        $pdo->exec("SET SESSION sql_mode='STRICT_TRANS_TABLES,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
        $pdo->exec("SET SESSION group_concat_max_len = 1000000");
        
        return $pdo;
    } catch (PDOException $e) {
        serverLog('Database connection failed: ' . $e->getMessage(), 'CRITICAL');
        if (PHP_SAPI === 'cli') {
            // A cron worker needs the real reason on stderr and a failing exit
            // code, not a JSON body nobody will read.
            fwrite(STDERR, 'Database connection failed: ' . $e->getMessage() . PHP_EOL);
            exit(1);
        }
        http_response_code(500);
        // Don't leak DB error details in production
        echo json_encode(['success' => false, 'error' => 'Service temporarily unavailable']);
        exit;
    }
}

function jsonResponse($data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function getInput(): array {
    // Use cached raw input if available (products.php pre-reads it)
    $raw = $_SERVER['_RAW_INPUT'] ?? file_get_contents('php://input');
    if (empty($raw)) return [];
    $data = json_decode($raw, true);
    if (!is_array($data)) return [];
    return $data;
}

function sanitize(string $value, int $maxLen = 500): string {
    $value = trim($value);
    $value = strip_tags($value);
    $value = htmlspecialchars($value, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    return mb_substr($value, 0, $maxLen);
}

/**
 * Deep sanitize all string values in an array recursively
 */
function sanitizeArray(array $data, int $maxLen = 500): array {
    foreach ($data as $key => $value) {
        if (is_string($value)) {
            $data[$key] = sanitize($value, $maxLen);
        } elseif (is_array($value)) {
            $data[$key] = sanitizeArray($value, $maxLen);
        }
    }
    return $data;
}
<?php
/**
 * Database & Application Configuration — Enterprise Hardened
 * 
 * SECURITY: Create a config.local.php file with your real credentials.
 */

// Load local configuration
$localConfig = __DIR__ . '/config.local.php';
if (file_exists($localConfig)) {
    require_once $localConfig;
} else {
    define('DB_HOST', 'localhost');
    define('DB_NAME', 'your_database_name');
    define('DB_USER', 'your_database_user');
    define('DB_PASS', 'your_database_password');
    define('SITE_DOMAIN', '*');
    define('SETUP_KEY', '');
}

// Load utilities
require_once __DIR__ . '/utils/logger.php';

// ── Security Headers (applied to ALL API responses) ──
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('X-XSS-Protection: 1; mode=block');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
header('Cache-Control: no-store, no-cache, must-revalidate');

// CORS Headers — dynamic origin detection
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = ['*'];
if (defined('SITE_DOMAIN') && SITE_DOMAIN !== '*') {
    $allowedOrigins = [rtrim(SITE_DOMAIN, '/'), 'http://localhost:5173', 'http://localhost:8080', 'http://localhost:3000'];
}
$allowedOrigin = in_array($origin, $allowedOrigins, true) ? $origin : ($allowedOrigins[0] ?? '*');
header("Access-Control-Allow-Origin: $allowedOrigin");
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-CSRF-Token');
header('Access-Control-Allow-Credentials: true');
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

function getDB(): PDO {
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    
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
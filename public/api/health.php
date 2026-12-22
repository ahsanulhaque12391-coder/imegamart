<?php
/**
 * Health Check & Performance Monitor
 * GET: public callers get {"status":"ok"} only. Order counts, revenue, PHP/server
 *      versions, disk usage and file-layout details are for the admin role
 *      (Admin → System monitor), never for the internet.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';

header('Cache-Control: no-cache, no-store');

$admin = optionalAdminUser();
if (!$admin || ($admin['role'] ?? '') !== 'admin') {
    jsonResponse(['status' => 'ok']);
}

$status = ['status' => 'ok', 'timestamp' => date('c')];

// Database check
try {
    $pdo = getDB();
    $start = microtime(true);
    $pdo->query("SELECT 1");
    $dbTime = round((microtime(true) - $start) * 1000, 2);
    $status['database'] = ['status' => 'connected', 'ping_ms' => $dbTime];

    // Table row counts
    $tables = ['products', 'orders', 'order_items', 'customers', 'categories', 'coupons'];
    $counts = [];
    foreach ($tables as $t) {
        try {
            $counts[$t] = (int)$pdo->query("SELECT COUNT(*) FROM $t")->fetchColumn();
        } catch (\Exception $e) {
            $counts[$t] = 'error';
        }
    }
    $status['database']['tables'] = $counts;

    // Orders today
    try {
        $todayStmt = $pdo->query("SELECT COUNT(*) as order_count, COALESCE(SUM(total), 0) as revenue FROM orders WHERE DATE(created_at) = CURDATE()");
        $today = $todayStmt->fetch();
        $status['orders_today'] = [
            'count' => (int)$today['order_count'],
            'revenue' => (float)$today['revenue'],
        ];
    } catch (\Exception $e) {
        $status['orders_today'] = ['count' => 0, 'revenue' => 0];
    }

} catch (\Exception $e) {
    $status['database'] = ['status' => 'error', 'error' => 'Connection failed'];
    $status['status'] = 'degraded';
}

// Cache check
try {
    $cache = AppCache::getInstance();
    $status['cache'] = [
        'driver' => $cache->getDriver(),
        'stats' => $cache->getStats(),
    ];

    $start = microtime(true);
    $cache->set('_health_test', 'ok', 10);
    $cache->get('_health_test');
    $cache->delete('_health_test');
    $cacheTime = round((microtime(true) - $start) * 1000, 2);
    $status['cache']['ping_ms'] = $cacheTime;
} catch (\Exception $e) {
    $status['cache'] = ['driver' => 'none', 'error' => 'Cache unavailable'];
}

// PHP info
$status['php'] = [
    'version' => PHP_VERSION,
    'memory_limit' => ini_get('memory_limit'),
    'memory_usage' => round(memory_get_usage(true) / 1024 / 1024, 2) . ' MB',
    'memory_peak' => round(memory_get_peak_usage(true) / 1024 / 1024, 2) . ' MB',
    'max_upload' => ini_get('upload_max_filesize'),
    'max_post' => ini_get('post_max_size'),
    'max_execution_time' => ini_get('max_execution_time'),
    'opcache' => function_exists('opcache_get_status') ? 'enabled' : 'disabled',
    'gd' => extension_loaded('gd') ? 'enabled' : 'disabled',
    'webp_support' => function_exists('imagewebp') ? 'yes' : 'no',
];

// Disk usage
$uploadDir = __DIR__ . '/../uploads/products/';
if (is_dir($uploadDir)) {
    $imageCount = count(glob($uploadDir . '*.*'));
    $totalSize = 0;
    foreach (glob($uploadDir . '*.*') as $f) {
        $totalSize += filesize($f);
    }
    $status['storage'] = [
        'product_images' => $imageCount,
        'total_size' => round($totalSize / 1024 / 1024, 2) . ' MB',
    ];
} else {
    $status['storage'] = ['product_images' => 0, 'total_size' => '0 MB'];
}

// Disk free space
$freeSpace = @disk_free_space(__DIR__);
$totalSpace = @disk_total_space(__DIR__);
if ($freeSpace !== false && $totalSpace !== false) {
    $status['disk'] = [
        'free' => round($freeSpace / 1024 / 1024 / 1024, 2) . ' GB',
        'total' => round($totalSpace / 1024 / 1024 / 1024, 2) . ' GB',
        'used_percent' => round((1 - $freeSpace / $totalSpace) * 100, 1),
    ];
}

// Server info
$status['server'] = [
    'software' => $_SERVER['SERVER_SOFTWARE'] ?? 'unknown',
    'is_litespeed' => stripos($_SERVER['SERVER_SOFTWARE'] ?? '', 'litespeed') !== false,
    'server_time' => date('Y-m-d H:i:s T'),
];

// Security status. config.local.php existing is expected (it holds the DB
// credentials); what matters is that .htaccess denies web access to it and
// to logs/. Report protection, not mere presence, so the monitor does not
// flag a correctly configured server.
$rootHtaccess = @file_get_contents(__DIR__ . '/../.htaccess') ?: '';
$status['security'] = [
    'https' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'htaccess_exists' => $rootHtaccess !== '',
    'config_local_present' => file_exists(__DIR__ . '/config.local.php'),
    'config_local_protected' => str_contains($rootHtaccess, 'config.local.php'),
    // Logs/backups now live in private/ outside the document root; the old
    // web-root paths must additionally stay denied by .htaccess.
    'logs_protected' => !file_exists(__DIR__ . '/../../logs/server.log')
        && str_contains($rootHtaccess, '^logs/'),
    'backups_protected' => !(glob(__DIR__ . '/../../storage/backups/backup_*') ?: [])
        && str_contains($rootHtaccess, '^storage/'),
    'uploads_protected' => file_exists($uploadDir . '.htaccess'),
];

jsonResponse($status);

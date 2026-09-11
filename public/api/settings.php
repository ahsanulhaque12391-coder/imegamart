<?php
/**
 * Settings API — Performance Optimized
 * GET: Public — cached 5 min (settings rarely change)
 * POST: Admin only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// ─── GET: Public (cached) ───
if ($method === 'GET') {
    $key = sanitize($_GET['key'] ?? '', 100);
    
    if ($key) {
        $cacheKey = "settings:key:$key";
        $cached = cacheGet($cacheKey);
        if ($cached !== null) {
            header('X-Cache: HIT');
            header('Cache-Control: public, max-age=300');
            jsonResponse(['value' => $cached]);
        }
        
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        $value = $row ? json_decode($row['setting_value'], true) : null;
        if ($value === null && $row) $value = $row['setting_value'];
        
        // Strip sensitive tokens from tracking_config in public response
        if ($key === 'tracking_config' && is_array($value)) {
            unset($value['fbAccessToken'], $value['tiktokAccessToken']);
        }
        
        cacheSet($cacheKey, $value, 300);
        header('X-Cache: MISS');
        header('Cache-Control: public, max-age=300');
        jsonResponse(['value' => $value]);
    }

    // Return all non-auth settings (cached)
    $cacheKey = 'settings:all';
    $cached = cacheGet($cacheKey);
    if ($cached !== null) {
        header('X-Cache: HIT');
        header('Cache-Control: public, max-age=300');
        jsonResponse($cached);
    }

    $stmt = $pdo->query("SELECT setting_key, setting_value FROM site_settings WHERE setting_key NOT LIKE 'auth_token_%' AND setting_key NOT LIKE 'customer_token_%' AND setting_key NOT LIKE 'reset_%' AND setting_key NOT LIKE 'bkash_%' AND setting_key NOT LIKE 'smtp_%' AND setting_key NOT LIKE 'admin_%'");
    $settings = [];
    foreach ($stmt->fetchAll() as $row) {
        $decoded = json_decode($row['setting_value'], true);
        $val = $decoded !== null ? $decoded : $row['setting_value'];
        
        // Strip sensitive tokens from tracking_config in public response
        if ($row['setting_key'] === 'tracking_config' && is_array($val)) {
            unset($val['fbAccessToken'], $val['tiktokAccessToken']);
        }
        
        $settings[$row['setting_key']] = $val;
    }
    
    cacheSet($cacheKey, $settings, 300);
    header('X-Cache: MISS');
    header('Cache-Control: public, max-age=300');
    jsonResponse($settings);
}

// ─── POST: Save setting (Admin only) ───
if ($method === 'POST') {
    requireAdmin();
    $data = getInput();
    $key = sanitize($data['key'] ?? '', 100);
    $value = $data['value'] ?? null;

    if (!$key) logAndError('Setting key is required', 400);

    if (strpos($key, 'auth_token_') === 0 || strpos($key, 'reset_') === 0) {
        logAndError('Cannot modify auth settings via this endpoint', 403);
    }

    $encoded = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE);
    $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?");
    $stmt->execute([$key, $encoded, $encoded]);
    
    // Invalidate all settings caches
    cacheInvalidate('settings:');
    
    serverLog("Setting saved: $key");
    jsonResponse(['success' => true]);
}

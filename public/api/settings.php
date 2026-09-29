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

    /**
     * EXPLICIT ALLOWLIST.
     *
     * This used to be a denylist of NOT LIKE patterns, and anything an admin or
     * a feature later stored under an unanticipated key was published to the
     * whole internet. `customer_reset_<email>` matched none of the patterns, so
     * every pending customer password-reset code was served, in plaintext, from
     * this unauthenticated endpoint.
     *
     * A denylist cannot be safe here: it has to predict every future key. Only
     * the keys named below are public; everything else requires admin auth.
     */
    $publicSettingKeys = [
        'site_branding', 'delivery_charges', 'contact_info', 'trust_bar',
        'hero_slides', 'promo_banners', 'flash_sale', 'tracking_config',
        'payment_settings_public', 'announcement', 'policies', 'seo_meta',
        'social_links', 'home_sections', 'theme_config', 'store_status',
    ];
    $placeholders = implode(',', array_fill(0, count($publicSettingKeys), '?'));
    $stmt = $pdo->prepare("SELECT setting_key, setting_value FROM site_settings WHERE setting_key IN ($placeholders)");
    $stmt->execute($publicSettingKeys);

    $settings = [];
    foreach ($stmt->fetchAll() as $row) {
        $decoded = json_decode($row['setting_value'], true);
        $val = $decoded !== null ? $decoded : $row['setting_value'];
        
        // Strip server-side tracking secrets; public Pixel/GTM/GA4 IDs stay,
        // since they necessarily appear in browser requests anyway.
        if ($row['setting_key'] === 'tracking_config' && is_array($val)) {
            unset(
                $val['fbAccessToken'], $val['tiktokAccessToken'],
                $val['ga4ApiSecret'], $val['metaTestEventCode'], $val['tiktokTestEventCode']
            );
        }

        // The admin entry path now lives in the private .env. Older saved
        // branding rows may still contain it — never republish it.
        if ($row['setting_key'] === 'site_branding' && is_array($val)) {
            unset($val['adminPath']);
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

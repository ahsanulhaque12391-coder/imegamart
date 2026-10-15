<?php
/**
 * Settings API
 * GET: public keys only (allowlist, cached 5 min); any other key needs admin
 * POST: Admin only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';

/**
 * The ONLY settings the storefront may read without authentication.
 *
 * An allowlist, never a denylist: a denylist has to predict every future key,
 * and the one that shipped here previously published customer password-reset
 * codes because `customer_reset_<email>` matched none of its patterns.
 */
function settingsPublicKeys(): array
{
    return [
        'site_branding', 'delivery_charges', 'contact_info', 'trust_bar',
        'hero_slides', 'hero_side_banner', 'promo_banners', 'flash_sale', 'tracking_config',
        'payment_settings_public', 'announcement', 'policies', 'seo_meta',
        'social_links', 'home_sections', 'theme_config', 'store_status',
    ];
}

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// ─── GET: Public (cached) ───
if ($method === 'GET') {
    $key = sanitize($_GET['key'] ?? '', 100);
    
    if ($key) {
        // SECURITY: the allowlist below guards the "all settings" branch, but
        // this single-key branch used to return ANY row to anyone. That is the
        // same hole the comment further down describes — it was only ever fixed
        // for the listing. site_settings holds live gateway tokens
        // (`bkash_token`, `pathao_token`), customer session payloads
        // (`customer_token_<token>`) and mail settings, so an unauthenticated
        // ?key= read was an exfiltration path. Anything not explicitly public
        // now requires an admin session.
        if (!in_array($key, settingsPublicKeys(), true)) {
            requireAdmin();
        }
        $cacheKey = "settings:key:$key";
        $cached = in_array($key, settingsPublicKeys(), true) ? cacheGet($cacheKey) : null;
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
        
        if (in_array($key, settingsPublicKeys(), true)) {
            cacheSet($cacheKey, $value, 300);
            header('X-Cache: MISS');
            header('Cache-Control: public, max-age=300');
        } else {
            // Admin-only: never shared-cached, and never stale after a change.
            header('Cache-Control: no-store, private');
        }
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
    $publicSettingKeys = settingsPublicKeys();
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

    // GET never returns these secrets, so the admin form always posts them
    // empty: an empty one means "unchanged", or every save would wipe them.
    if ($key === 'tracking_config' && is_array($value)) {
        // ga4Id is published to every visitor, so a secret pasted into it by
        // mistake would leak. Only a real Measurement ID is accepted.
        $ga4Id = trim((string) ($value['ga4Id'] ?? ''));
        if ($ga4Id !== '' && !preg_match('/^G-[A-Z0-9]{4,20}$/', $ga4Id)) {
            logAndError('A GA4 Measurement ID starts with "G-" (e.g. G-8FT8N01G1W). The API secret does not go here; put it in the "Measurement Protocol API Secret" field below.', 422);
        }
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'tracking_config'");
        $stmt->execute();
        $saved = json_decode((string) $stmt->fetchColumn(), true) ?: [];
        foreach (['fbAccessToken', 'tiktokAccessToken', 'ga4ApiSecret'] as $secret) {
            if (trim((string) ($value[$secret] ?? '')) === '' && !empty($saved[$secret])) {
                $value[$secret] = $saved[$secret];
            }
        }
    }

    $encoded = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE);
    $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?");
    $stmt->execute([$key, $encoded, $encoded]);
    
    // Invalidate all settings caches
    cacheInvalidate('settings:');
    
    serverLog("Setting saved: $key");
    jsonResponse(['success' => true]);
}

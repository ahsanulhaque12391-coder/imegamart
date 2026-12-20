<?php
/**
 * Settings API
 * GET: public keys only (allowlist, cached 5 min, secrets stripped); `&admin=1`
 *      returns the stored value to a signed-in admin (secrets only for the
 *      admin role); any other key needs the admin role
 * POST: admin role only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/public_settings.php';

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

// Cache keys carry a version so entries written before secrets were stripped are never served again.
define('SETTINGS_CACHE_PREFIX', 'settings:v2:');

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// ─── GET ───
if ($method === 'GET') {
    $key = sanitize($_GET['key'] ?? '', 100);
    $isPublicKey = in_array($key, settingsPublicKeys(), true);
    // Admin forms read the stored value (with secrets) through this flag; it is never cached.
    $adminRead = !empty($_GET['admin']);

    if ($key) {
        $role = '';
        if ($adminRead || !$isPublicKey) {
            // Non-public rows hold gateway tokens, session payloads and mail
            // settings: admin role only. A public row read with admin=1 is
            // open to every admin role, but secrets come back only for admins.
            $admin = requireAdminUser($isPublicKey ? ['admin', 'moderator', 'viewer'] : ['admin']);
            $role = (string) $admin['role'];
        }

        $cacheKey = SETTINGS_CACHE_PREFIX . "key:$key";
        $cached = ($isPublicKey && !$adminRead) ? cacheGet($cacheKey) : null;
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

        if ($role !== 'admin') {
            $value = publicSettingValue($key, $value);
        }

        if ($isPublicKey && !$adminRead) {
            cacheSet($cacheKey, $value, 300);
            header('X-Cache: MISS');
            header('Cache-Control: public, max-age=300');
        } else {
            // Admin-only: never shared-cached, and never stale after a change.
            header('Cache-Control: no-store, private');
        }
        jsonResponse(['value' => $value]);
    }

    // Return all public settings (cached)
    $cacheKey = SETTINGS_CACHE_PREFIX . 'all';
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
        $settings[$row['setting_key']] = publicSettingValue($row['setting_key'], $val);
    }

    cacheSet($cacheKey, $settings, 300);
    header('X-Cache: MISS');
    header('Cache-Control: public, max-age=300');
    jsonResponse($settings);
}

// ─── POST: Save setting (admin role only) ───
if ($method === 'POST') {
    requireAdmin(['admin']);
    $data = getInput();
    $key = sanitize($data['key'] ?? '', 100);
    $value = $data['value'] ?? null;

    if (!$key) logAndError('Setting key is required', 400);

    if (strpos($key, 'auth_token_') === 0 || strpos($key, 'reset_') === 0) {
        logAndError('Cannot modify auth settings via this endpoint', 403);
    }

    // GET never returns these secrets to a form that did not ask with admin=1,
    // so an empty one means "unchanged", or a save would wipe it.
    if ($key === 'tracking_config' && is_array($value)) {
        // ga4Id is published to every visitor, so a secret pasted into it by
        // mistake would leak. Only a real Measurement ID is accepted.
        $ga4Id = trim((string) ($value['ga4Id'] ?? ''));
        if ($ga4Id !== '' && !preg_match('/^G-[A-Z0-9]{4,20}$/', $ga4Id)) {
            logAndError('A GA4 Measurement ID starts with "G-" (e.g. G-8FT8N01G1W). The API secret does not go here; put it in the "Measurement Protocol API Secret" field below.', 422);
        }
        $clarityId = trim((string) ($value['clarityId'] ?? ''));
        if ($clarityId !== '' && !preg_match('/^[a-z0-9]{6,20}$/', $clarityId)) {
            logAndError('A Clarity Project ID is letters and digits only (e.g. abcd1234ef): Clarity → Settings → Overview.', 422);
        }
    }
    if (isset(settingsSecretFields()[$key]) && is_array($value)) {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute([$key]);
        $saved = json_decode((string) $stmt->fetchColumn(), true) ?: [];
        foreach (settingsSecretFields()[$key] as $secret) {
            if (trim((string) ($value[$secret] ?? '')) === '' && !empty($saved[$secret])) {
                $value[$secret] = $saved[$secret];
            }
        }
    }

    // Banner/hero images must be uploaded files (/uploads/...), never
    // base64 data URIs inside settings: one base64 banner made every
    // page load download ~260KB of settings JSON and could not cache.
    if (in_array($key, ['hero_slides', 'hero_side_banner', 'promo_banners'], true)) {
        $probe = is_string($value) ? $value : (string) json_encode($value);
        if (preg_match('/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+\/=]{10000,}/i', $probe)) {
            logAndError('Banner image is embedded as base64. Upload the image file instead so it is saved under /uploads/ and can be cached.', 422);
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

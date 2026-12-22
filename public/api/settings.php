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

/**
 * Replace base64 image data URIs anywhere inside a settings value with
 * files under /uploads/settings/, returning the cleaned value in the same
 * shape it arrived (JSON string stays a JSON string).
 *
 * $storedRaw is the currently stored row: a data URI that fails conversion
 * but already exists there is preserved (legacy cleanup must not be
 * blocked); a new unconvertible one is a 422.
 */
function settingsConvertDataUris($value, string $storedRaw)
{
    $wasString = is_string($value);
    $decoded = $wasString ? json_decode($value, true) : $value;
    if (!is_array($decoded)) {
        // Not structured data we can walk; only reject a bare new data URI.
        if ($wasString && preg_match('/^data:image\/[a-z0-9.+-]+;base64,/i', trim($value))
            && strpos($storedRaw, trim($value)) === false
            && strpos(str_replace('\\/', '/', $storedRaw), trim($value)) === false) {
            $url = settingsStoreDataUri(trim($value));
            if ($url === null) {
                logAndError('Banner image could not be stored as a file. Upload the image file instead so it is saved under /uploads/.', 422);
            }
            return $url;
        }
        return $value;
    }

    $seen = []; // data URI => stored URL, so repeats convert once
    $walk = function ($node) use (&$walk, &$seen, $storedRaw) {
        if (is_array($node)) {
            foreach ($node as $k => $v) {
                $node[$k] = $walk($v);
            }
            return $node;
        }
        if (!is_string($node) || !preg_match('/^data:image\/[a-z0-9.+-]+;base64,/i', trim($node))) {
            return $node;
        }
        $uri = trim($node);
        if (isset($seen[$uri])) {
            return $seen[$uri];
        }
        $url = settingsStoreDataUri($uri);
        if ($url === null) {
            // Stored JSON may escape slashes (data:image\/png), so compare
            // against both the raw and the unescaped stored value.
            if (strpos($storedRaw, $uri) !== false
                || strpos(str_replace('\\/', '/', $storedRaw), $uri) !== false) {
                return $seen[$uri] = $node; // legacy value: keep, don't block cleanup
            }
            logAndError('Banner image could not be stored as a file (invalid or over 5MB). Upload the image file instead so it is saved under /uploads/.', 422);
        }
        return $seen[$uri] = $url;
    };

    $cleaned = $walk($decoded);
    return $wasString ? json_encode($cleaned, JSON_UNESCAPED_UNICODE) : $cleaned;
}

/**
 * Write one base64 image data URI to /uploads/settings/ and return its URL,
 * or null when it is not a valid image of an allowed type within 5MB.
 * The filename is content-addressed, so re-saving the same image reuses
 * the same file instead of piling up copies.
 */
function settingsStoreDataUri(string $uri): ?string
{
    if (!preg_match('/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+\/=\s]+)$/i', $uri, $m)) {
        return null;
    }
    $bytes = base64_decode(preg_replace('/\s+/', '', $m[2]), true);
    if ($bytes === false || $bytes === '' || strlen($bytes) > 5 * 1024 * 1024) {
        return null;
    }
    // Verify the actual content, not the claimed type (same rule as upload.php).
    $info = @getimagesizefromstring($bytes);
    $extByMime = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    if ($info === false || !isset($extByMime[$info['mime'] ?? ''])) {
        return null;
    }
    $dir = dirname(__DIR__) . '/uploads/settings/';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        return null;
    }
    if (!is_file($dir . '.htaccess')) {
        @file_put_contents($dir . '.htaccess', "Options -Indexes\n<FilesMatch \"\\.(php|phar|phtml|php[0-9])$\">\n  Order allow,deny\n  Deny from all\n</FilesMatch>\n");
    }
    $filename = 'banner-' . substr(sha1($bytes), 0, 16) . '.' . $extByMime[$info['mime']];
    $path = $dir . $filename;
    if (!is_file($path) && @file_put_contents($path, $bytes, LOCK_EX) === false) {
        return null;
    }
    // Responsive derivatives + descriptor URL, same pipeline as uploads.
    require_once __DIR__ . '/utils/image_variants.php';
    if (function_exists('imgLosslessSupported') && imgLosslessSupported()) {
        try {
            $variants = imgBuildVariants($path);
            if (($variants['status'] ?? '') === 'converted') {
                return imgDeliveryUrl('/uploads/settings', $variants) ?? '/uploads/settings/' . $filename;
            }
        } catch (Throwable $e) {
            serverLog('Settings banner variant build failed (original kept): ' . $e->getMessage(), 'WARNING');
        }
    }
    return '/uploads/settings/' . $filename;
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

    // Banner/hero images must end up as uploaded files (/uploads/...), never
    // base64 data URIs inside settings: one base64 banner made every page
    // load download ~260KB of settings JSON and could not cache.
    //
    // Do NOT simply reject a payload that contains base64: rows saved before
    // this guard already hold data URIs, and the admin form re-sends the
    // whole list on every save — rejecting trapped those rows forever (even
    // deleting a banner or replacing its image failed, because the OTHER
    // banners' base64 was still in the payload). Instead, convert each data
    // URI to a real file under /uploads/settings/ and store the URL, so any
    // save — cleanup included — permanently removes the bloat. A data URI
    // that cannot be converted is only rejected when it is NEW; one already
    // in the stored row is kept as-is so cleanup of the rest still proceeds.
    if (in_array($key, ['hero_slides', 'hero_side_banner', 'promo_banners', 'site_branding'], true)) {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = ?");
        $stmt->execute([$key]);
        $storedRaw = (string) ($stmt->fetchColumn() ?: '');
        $value = settingsConvertDataUris($value, $storedRaw);
    }

    $encoded = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE);
    $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?");
    $stmt->execute([$key, $encoded, $encoded]);

    // Invalidate all settings caches
    cacheInvalidate('settings:');

    serverLog("Setting saved: $key");
    jsonResponse(['success' => true]);
}

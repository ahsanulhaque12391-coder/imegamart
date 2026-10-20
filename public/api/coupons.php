<?php
/**
 * Coupons API — Performance Optimized
 * GET: Public — validate coupon code (cached)
 * POST/PUT/DELETE: Admin only — with cache invalidation
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/middleware/rate_limit.php';

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

/** Optional per-product restriction: JSON array of product ids; NULL/empty = every product. */
function ensureCouponColumns(PDO $pdo): void
{
    static $done = false;
    if ($done) return;
    $done = true;
    try {
        $cols = array_column($pdo->query('SHOW COLUMNS FROM coupons')->fetchAll(), 'Field');
        if (!in_array('product_ids', $cols, true)) {
            $pdo->exec('ALTER TABLE coupons ADD COLUMN product_ids JSON DEFAULT NULL');
        }
    } catch (PDOException $e) {
        serverLog('ensureCouponColumns failed: ' . $e->getMessage(), 'WARN');
    }
}
ensureCouponColumns($pdo);

/** Today in the shop's calendar. Coupon dates are DAYS (an admin picks 20 Oct),
 *  so they are compared as dates in Asia/Dhaka, never as server-clock datetimes:
 *  the old `valid_to >= NOW()` expired a coupon at 00:00 on its last day, and the
 *  UTC server clock made a fresh coupon invalid until 06:00 Dhaka. */
function couponToday(): string
{
    return (new DateTime('now', new DateTimeZone('Asia/Dhaka')))->format('Y-m-d');
}

/** product_ids as a clean list of strings, or [] when unrestricted. */
function couponProductIds($raw): array
{
    $ids = is_string($raw) ? json_decode($raw, true) : $raw;
    if (!is_array($ids)) return [];
    return array_values(array_unique(array_filter(array_map(static fn($v) => (string) (int) $v, $ids), static fn($v) => $v !== '0')));
}

// ─── GET: List or validate coupons ───
if ($method === 'GET') {
    $code = sanitize($_GET['code'] ?? '', 50);

    if ($code) {
        // Public: validate a specific coupon code (rate limited)
        rateLimit('coupon_check', 20, 60);

        $cacheKey = "coupon:validate:" . md5(strtoupper($code));
        $cached = cacheGet($cacheKey);
        if ($cached !== null) {
            header('X-Cache: HIT');
            jsonResponse($cached);
        }

        $today = couponToday();
        $stmt = $pdo->prepare("SELECT code, type, value, min_order_amount, max_discount, usage_limit, used_count, valid_from, valid_to, is_active, product_ids FROM coupons WHERE code = ? AND is_active = 1 AND DATE(valid_from) <= ? AND DATE(valid_to) >= ?");
        $stmt->execute([strtoupper($code), $today, $today]);
        $coupon = $stmt->fetch();

        if (!$coupon) {
            // Short: an admin fixing a typo must not be told "invalid" for a minute.
            $response = ['valid' => false, 'error' => 'Invalid or expired coupon code'];
            cacheSet($cacheKey, $response, 15);
            header('X-Cache: MISS');
            jsonResponse($response);
        }

        if ($coupon['usage_limit'] && $coupon['used_count'] >= $coupon['usage_limit']) {
            $response = ['valid' => false, 'error' => 'Coupon usage limit reached'];
            cacheSet($cacheKey, $response, 60);
            header('X-Cache: MISS');
            jsonResponse($response);
        }

        $response = [
            'valid' => true,
            'coupon' => [
                'code' => $coupon['code'],
                'type' => $coupon['type'],
                'value' => floatval($coupon['value']),
                'minOrderAmount' => floatval($coupon['min_order_amount']),
                'maxDiscount' => $coupon['max_discount'] ? floatval($coupon['max_discount']) : null,
                'productIds' => couponProductIds($coupon['product_ids'] ?? null),
            ],
        ];
        cacheSet($cacheKey, $response, 120);
        header('X-Cache: MISS');
        jsonResponse($response);
    }

    // Admin: list all coupons
    requireAdmin(['admin', 'moderator']);
    $stmt = $pdo->query("SELECT id, code, type, value, min_order_amount, max_discount, usage_limit, used_count, valid_from, valid_to, is_active, is_demo, product_ids, created_at FROM coupons ORDER BY created_at DESC");
    $rows = [];
    foreach ($stmt->fetchAll() as $row) {
        $row['productIds'] = couponProductIds($row['product_ids'] ?? null);
        unset($row['product_ids']);
        $rows[] = $row;
    }
    jsonResponse($rows);
}

// ─── POST: Create coupon (Admin) ───
if ($method === 'POST') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();

    if (empty($data['code'])) logAndError('Coupon code is required', 400);

    $productIds = couponProductIds($data['productIds'] ?? $data['product_ids'] ?? []);
    $maxDiscount = floatval($data['maxDiscount'] ?? $data['max_discount'] ?? 0);
    $usageLimit = intval($data['usageLimit'] ?? $data['usage_limit'] ?? 0);
    $stmt = $pdo->prepare("INSERT INTO coupons (code, type, value, min_order_amount, max_discount, usage_limit, valid_from, valid_to, is_active, product_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        strtoupper(sanitize($data['code'], 50)),
        ($data['type'] ?? 'percentage') === 'fixed' ? 'fixed' : 'percentage',
        floatval($data['value'] ?? 0),
        floatval($data['minOrderAmount'] ?? $data['min_order_amount'] ?? 0),
        $maxDiscount > 0 ? $maxDiscount : null,
        $usageLimit > 0 ? $usageLimit : null,
        substr((string) ($data['validFrom'] ?? $data['valid_from'] ?? couponToday()), 0, 10),
        substr((string) ($data['validTo'] ?? $data['valid_to'] ?? date('Y-m-d', strtotime('+1 year'))), 0, 10) . ' 23:59:59',
        intval(!empty($data['isActive'] ?? $data['is_active'] ?? 1)),
        $productIds ? json_encode($productIds) : null,
    ]);

    cacheInvalidate('coupon:');
    serverLog("Coupon created: " . ($data['code'] ?? ''));
    jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()], 201);
}

// ─── PUT: Update coupon (Admin) ───
if ($method === 'PUT') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    $id = intval($data['id'] ?? 0);
    if (!$id) logAndError('Coupon id is required', 400);

    $fields = [];
    $params = [];
    $map = [
        'code' => 'code', 'type' => 'type', 'value' => 'value',
        'minOrderAmount' => 'min_order_amount', 'min_order_amount' => 'min_order_amount',
        'maxDiscount' => 'max_discount', 'max_discount' => 'max_discount',
        'usageLimit' => 'usage_limit', 'usage_limit' => 'usage_limit',
        'validFrom' => 'valid_from', 'valid_from' => 'valid_from',
        'validTo' => 'valid_to', 'valid_to' => 'valid_to',
        'isActive' => 'is_active', 'is_active' => 'is_active',
    ];

    foreach ($data as $k => $v) {
        if (!isset($map[$k]) || $k === 'id') continue;
        $col = $map[$k];
        // Typed for strict SQL mode: a JS `false` bound as '' used to fail the
        // whole update, so "Active" could never be switched off from the form.
        if ($col === 'is_active') $v = intval(!empty($v));
        elseif ($col === 'value' || $col === 'min_order_amount') $v = floatval($v);
        elseif ($col === 'max_discount') $v = floatval($v) > 0 ? floatval($v) : null;
        elseif ($col === 'usage_limit') $v = intval($v) > 0 ? intval($v) : null;
        elseif ($col === 'type') $v = $v === 'fixed' ? 'fixed' : 'percentage';
        elseif ($col === 'code') $v = strtoupper(sanitize((string) $v, 50));
        elseif ($col === 'valid_from') $v = substr((string) $v, 0, 10);
        elseif ($col === 'valid_to') $v = substr((string) $v, 0, 10) . ' 23:59:59';
        $fields[] = "$col = ?";
        $params[] = $v;
    }
    if (array_key_exists('productIds', $data) || array_key_exists('product_ids', $data)) {
        $ids = couponProductIds($data['productIds'] ?? $data['product_ids'] ?? []);
        $fields[] = 'product_ids = ?';
        $params[] = $ids ? json_encode($ids) : null;
    }

    if (empty($fields)) logAndError('No fields to update', 400);
    $params[] = $id;
    $pdo->prepare("UPDATE coupons SET " . implode(', ', $fields) . " WHERE id = ?")->execute($params);

    cacheInvalidate('coupon:');
    serverLog("Coupon updated: ID=$id");
    jsonResponse(['success' => true]);
}

// ─── DELETE: Remove coupon (Admin) ───
if ($method === 'DELETE') {
    requireAdmin(['admin', 'moderator']);
    $id = intval($_GET['id'] ?? 0);
    if (!$id) logAndError('Coupon id is required', 400);

    $pdo->prepare("DELETE FROM coupons WHERE id = ?")->execute([$id]);
    cacheInvalidate('coupon:');
    serverLog("Coupon deleted: ID=$id");
    jsonResponse(['success' => true]);
}

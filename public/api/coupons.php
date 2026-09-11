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

        $stmt = $pdo->prepare("SELECT code, type, value, min_order_amount, max_discount, usage_limit, used_count, valid_from, valid_to, is_active FROM coupons WHERE code = ? AND is_active = 1 AND valid_from <= NOW() AND valid_to >= NOW()");
        $stmt->execute([strtoupper($code)]);
        $coupon = $stmt->fetch();
        
        if (!$coupon) {
            $response = ['valid' => false, 'error' => 'Invalid or expired coupon code'];
            cacheSet($cacheKey, $response, 60);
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
            ],
        ];
        cacheSet($cacheKey, $response, 120);
        header('X-Cache: MISS');
        jsonResponse($response);
    }

    // Admin: list all coupons
    requireAdmin(['admin', 'moderator']);
    $stmt = $pdo->query("SELECT id, code, type, value, min_order_amount, max_discount, usage_limit, used_count, valid_from, valid_to, is_active, is_demo, created_at FROM coupons ORDER BY created_at DESC");
    jsonResponse($stmt->fetchAll());
}

// ─── POST: Create coupon (Admin) ───
if ($method === 'POST') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    
    if (empty($data['code'])) logAndError('Coupon code is required', 400);
    
    $stmt = $pdo->prepare("INSERT INTO coupons (code, type, value, min_order_amount, max_discount, usage_limit, valid_from, valid_to, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        strtoupper(sanitize($data['code'], 50)),
        $data['type'] ?? 'percentage',
        floatval($data['value'] ?? 0),
        floatval($data['minOrderAmount'] ?? $data['min_order_amount'] ?? 0),
        isset($data['maxDiscount']) ? floatval($data['maxDiscount']) : (isset($data['max_discount']) ? floatval($data['max_discount']) : null),
        isset($data['usageLimit']) ? intval($data['usageLimit']) : (isset($data['usage_limit']) ? intval($data['usage_limit']) : null),
        $data['validFrom'] ?? $data['valid_from'] ?? date('Y-m-d'),
        $data['validTo'] ?? $data['valid_to'] ?? date('Y-m-d', strtotime('+1 year')),
        intval($data['isActive'] ?? $data['is_active'] ?? 1),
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
        if (isset($map[$k]) && $k !== 'id') {
            $fields[] = $map[$k] . " = ?";
            $params[] = $v;
        }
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

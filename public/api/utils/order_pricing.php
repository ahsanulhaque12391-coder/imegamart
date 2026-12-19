<?php
/**
 * Shared server-side order pricing helpers.
 *
 * Extracted from orders.php so the checkout endpoint and the admin review
 * approval path compute delivery, coupons and order ids with exactly the same
 * code. Client-supplied prices and totals are never trusted by either caller.
 */

require_once __DIR__ . '/areas.php';

// ── Helper: Dhaka district check (server-side) ──
// Fallback only: used for legacy orders that carry a district but no thana.
function isDhakaDistrictServer(string $district): bool {
    return $district === 'ঢাকা';
}

/**
 * The delivery zone this order is charged at.
 *
 * The thana is authoritative when we recognise it — areas.php and the browser's
 * src/lib/areas.ts are generated from one source, so the quoted price and the
 * charged price always agree. A missing or unknown thana falls back to the old
 * district rule, which keeps pre-Phase-1 orders and the admin review queue
 * pricing exactly as before.
 *
 * The customer's own zone choice (the checkout's zone cards) is honoured only
 * when it is the dearer one: a place typed by hand inside Dhaka district that
 * is really outside the city. It can never buy a cheaper rate than the thana.
 */
function resolveDeliveryZone(?string $areaId, string $district, ?string $chosenZone = null): string {
    if ($chosenZone === 'outside_dhaka') {
        return 'outside_dhaka';
    }
    $areaId = trim((string) $areaId);
    if ($areaId !== '' && areaExists($areaId)) {
        return areaZone($areaId);
    }
    return isDhakaDistrictServer($district) ? 'inside_dhaka' : 'outside_dhaka';
}

// ── Helper: Get delivery charges from settings ──
function getDeliveryChargesServer(PDO $pdo): array {
    try {
        $stmt = $pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'delivery_charges'");
        $stmt->execute();
        $row = $stmt->fetch();
        if ($row) {
            $dc = json_decode($row['setting_value'], true);
            if (is_array($dc)) {
                return [
                    'insideDhaka' => floatval($dc['insideDhaka'] ?? 60),
                    'outsideDhaka' => floatval($dc['outsideDhaka'] ?? 120),
                    'freeDeliveryMinAmount' => floatval($dc['freeDeliveryMinAmount'] ?? 0),
                ];
            }
        }
    } catch (Exception $e) {
        serverLog('Failed to load delivery charges: ' . $e->getMessage(), 'WARNING');
    }
    return ['insideDhaka' => 60, 'outsideDhaka' => 120, 'freeDeliveryMinAmount' => 0];
}

// ── Helper: Calculate delivery charge server-side ──
function calculateDeliveryCharge(PDO $pdo, string $district, float $subtotal, ?string $areaId = null, ?string $chosenZone = null): float {
    $dc = getDeliveryChargesServer($pdo);
    if ($dc['freeDeliveryMinAmount'] > 0 && $subtotal >= $dc['freeDeliveryMinAmount']) {
        return 0;
    }
    return resolveDeliveryZone($areaId, $district, $chosenZone) === 'inside_dhaka' ? $dc['insideDhaka'] : $dc['outsideDhaka'];
}

// ── Helper: Validate coupon and return discount ──
/**
 * @param array $lines priced order lines ({productId, price, quantity}); when the
 *                     coupon is restricted to certain products, only those lines
 *                     count towards the discount and the minimum.
 */
function validateCouponServer(PDO $pdo, ?string $couponCode, float $subtotal, array $lines = []): array {
    if (!$couponCode || trim($couponCode) === '') {
        return ['valid' => false, 'discount' => 0];
    }
    $code = strtoupper(trim($couponCode));

    try {
        // Dates compared as Asia/Dhaka calendar days, inclusive — see coupons.php.
        $today = (new DateTime('now', new DateTimeZone('Asia/Dhaka')))->format('Y-m-d');
        $hasProductIds = false;
        try {
            $hasProductIds = in_array('product_ids', array_column($pdo->query('SHOW COLUMNS FROM coupons')->fetchAll(), 'Field'), true);
        } catch (PDOException $e) { /* older table: unrestricted coupons only */ }
        $productCol = $hasProductIds ? ', product_ids' : '';
        // Lock row to prevent race condition on used_count
        $stmt = $pdo->prepare("SELECT id, code, type, value, min_order_amount, max_discount, usage_limit, used_count$productCol FROM coupons WHERE code = ? AND is_active = 1 AND DATE(valid_from) <= ? AND DATE(valid_to) >= ? FOR UPDATE");
        $stmt->execute([$code, $today, $today]);
        $coupon = $stmt->fetch();

        if (!$coupon) return ['valid' => false, 'discount' => 0];

        $ids = json_decode((string) ($coupon['product_ids'] ?? ''), true);
        if (is_array($ids) && $ids) {
            $allowed = array_map('strval', $ids);
            $eligible = 0.0;
            foreach ($lines as $line) {
                if (in_array((string) ($line['productId'] ?? ''), $allowed, true)) {
                    $eligible += (float) ($line['price'] ?? 0) * (int) ($line['quantity'] ?? 0);
                }
            }
            if ($eligible <= 0) {
                return ['valid' => false, 'discount' => 0, 'error' => 'Coupon does not apply to these products'];
            }
            $subtotal = $eligible;
        }

        if ($coupon['usage_limit'] && $coupon['used_count'] >= $coupon['usage_limit']) {
            return ['valid' => false, 'discount' => 0, 'error' => 'Coupon usage limit reached'];
        }

        $minOrder = floatval($coupon['min_order_amount'] ?? 0);
        if ($minOrder > 0 && $subtotal < $minOrder) {
            return ['valid' => false, 'discount' => 0, 'error' => 'Minimum order amount not met'];
        }

        $discount = 0;
        if ($coupon['type'] === 'percentage') {
            $discount = $subtotal * floatval($coupon['value']) / 100;
            // (float): PDO returns DECIMAL as a string, and "0.00" is truthy — it capped the discount at 0 while checkout showed it.
            if ((float) $coupon['max_discount'] > 0) {
                $discount = min($discount, floatval($coupon['max_discount']));
            }
        } else {
            $discount = min(floatval($coupon['value']), $subtotal);
        }

        return ['valid' => true, 'discount' => round($discount, 2), 'couponId' => $coupon['id']];
    } catch (Exception $e) {
        serverLog('Coupon validation error: ' . $e->getMessage(), 'ERROR');
        return ['valid' => false, 'discount' => 0];
    }
}

// ── Helper: Generate unique order ID ──
/**
 * Short, readable order id: "IM" + 6 characters such as IM7K4Q9P. The
 * alphabet drops 0/O and 1/I/L so it can be read out over the phone.
 */
function generateUniqueOrderId(PDO $pdo): string {
    $alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    $check = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE order_id = ?");
    for ($len = 6; $len <= 10; $len++) {
        for ($i = 0; $i < 5; $i++) {
            $id = 'IM';
            for ($c = 0; $c < $len; $c++) {
                $id .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
            $check->execute([$id]);
            if ((int) $check->fetchColumn() === 0) return $id;
        }
    }
    return 'IM' . time() . strtoupper(bin2hex(random_bytes(3)));
}


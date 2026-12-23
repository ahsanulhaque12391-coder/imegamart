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
 * The zone the browser sends counts only when it is further out than that. The
 * checkout sends the town itself ('savar-dhaka'); a tab left open since before
 * 23 Dec 2026 still sends "Dhaka" plus the sub-area. It can never buy a nearer,
 * cheaper zone.
 */
function resolveDeliveryZone(?string $areaId, string $district, ?string $chosenZone = null): string {
    $areaId = trim((string) $areaId);
    $zone = $areaId !== '' && areaExists($areaId)
        ? areaZone($areaId)
        : (isDhakaDistrictServer($district) ? 'inside_dhaka' : 'outside_dhaka');
    $nearToFar = ['inside_dhaka', 'sub_dhaka', 'outside_dhaka'];
    return $nearToFar[max((int) array_search($zone, $nearToFar, true), (int) array_search($chosenZone, $nearToFar, true))];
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
                    'insideDhaka' => floatval($dc['insideDhaka'] ?? 80),
                    'suburbDhaka' => floatval($dc['suburbDhaka'] ?? 100),
                    'outsideDhaka' => floatval($dc['outsideDhaka'] ?? 130),
                    'freeDeliveryMinAmount' => floatval($dc['freeDeliveryMinAmount'] ?? 0),
                ];
            }
        }
    } catch (Exception $e) {
        serverLog('Failed to load delivery charges: ' . $e->getMessage(), 'WARNING');
    }
    return ['insideDhaka' => 80, 'suburbDhaka' => 100, 'outsideDhaka' => 130, 'freeDeliveryMinAmount' => 0];
}

// ── Helper: Calculate delivery charge server-side ──
function calculateDeliveryCharge(PDO $pdo, string $district, float $subtotal, ?string $areaId = null, ?string $chosenZone = null): float {
    $dc = getDeliveryChargesServer($pdo);
    if ($dc['freeDeliveryMinAmount'] > 0 && $subtotal >= $dc['freeDeliveryMinAmount']) {
        return 0;
    }
    $rate = ['inside_dhaka' => 'insideDhaka', 'sub_dhaka' => 'suburbDhaka', 'outside_dhaka' => 'outsideDhaka'];
    return $dc[$rate[resolveDeliveryZone($areaId, $district, $chosenZone)]];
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
/** First number of the Alloy/Shopify-style sequence (owner's choice). */
const ORDER_NUMBER_START = 26400;
/** Counter row in site_settings (not a public key; settings.php allowlist). */
const ORDER_NUMBER_SETTING_KEY = 'order_number_next';

/**
 * Sequential order number as a string: "26400", "26401", ... — the clean
 * numeric style the owner asked for (like Alloy's #23176). Old IM-prefixed
 * ids stay valid everywhere; only new orders get numbers.
 *
 * Allocation is atomic: the counter row is locked FOR UPDATE, so concurrent
 * checkouts serialise. Both callers (checkout, review approval) call this
 * inside their order transaction, so a rolled-back order returns its number
 * instead of leaving a gap at the start of the sequence. The UNIQUE index
 * on orders.order_id is the backstop.
 *
 * Anybody can guess the next number, so the number (even with the phone)
 * must never open personal details: see trackOrderPublicDetail().
 */
function generateUniqueOrderId(PDO $pdo): string {
    $isMysql = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';

    // Seed once. INSERT IGNORE + the row lock below make concurrent first
    // orders safe; no DDL here (it would implicit-commit the caller's
    // transaction on MySQL) — site_settings is a core table.
    $pdo->prepare($isMysql
        ? "INSERT IGNORE INTO site_settings (setting_key, setting_value) VALUES (?, ?)"
        : "INSERT OR IGNORE INTO site_settings (setting_key, setting_value) VALUES (?, ?)"
    )->execute([ORDER_NUMBER_SETTING_KEY, (string) ORDER_NUMBER_START]);

    $stmt = $pdo->prepare(
        "SELECT setting_value FROM site_settings WHERE setting_key = ?" . ($isMysql ? ' FOR UPDATE' : '')
    );
    $stmt->execute([ORDER_NUMBER_SETTING_KEY]);
    $next = max(ORDER_NUMBER_START, (int) $stmt->fetchColumn());

    // Never reuse a number that already exists (counter restored/behind,
    // or numeric orders created before this sequence): jump past the
    // highest numeric order_id in one query.
    $maxStmt = $pdo->query($isMysql
        ? "SELECT COALESCE(MAX(CAST(order_id AS UNSIGNED)), 0) FROM orders WHERE order_id REGEXP '^[0-9]+$'"
        : "SELECT COALESCE(MAX(CAST(order_id AS INTEGER)), 0) FROM orders WHERE order_id GLOB '[0-9]*' AND order_id NOT GLOB '*[^0-9]*'"
    );
    $highestExisting = (int) $maxStmt->fetchColumn();
    if ($highestExisting >= $next) {
        $next = $highestExisting + 1;
    }

    $pdo->prepare("UPDATE site_settings SET setting_value = ? WHERE setting_key = ?")
        ->execute([(string) ($next + 1), ORDER_NUMBER_SETTING_KEY]);

    return (string) $next;
}

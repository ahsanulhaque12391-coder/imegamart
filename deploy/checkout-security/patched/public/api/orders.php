<?php
/**
 * Orders API — Security Hardened
 * POST (create): Public — customers place orders
 * GET/PUT/DELETE: Admin only — requires authentication
 *
 * CHECKOUT HARDENING PATCH (reviewable, server-only; see deploy/checkout-security/README.md):
 *   - every order line must be an existing catalogue product with a valid
 *     whole-number quantity (1–100) and, where the product has options, one of
 *     its real options; name and price come from the catalogue
 *   - a bKash TxnID claimed at checkout is checked against completed gateway
 *     payments and the result is written to the order's notes for staff
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/server_tracking.php';

$pdo = getDB();
$method = $_SERVER['REQUEST_METHOD'];

// Support _method override for hosts that block PUT/DELETE
if ($method === 'POST') {
    $rawInput = file_get_contents('php://input');
    $_SERVER['_RAW_INPUT'] = $rawInput;
    $peek = json_decode($rawInput, true);
    if (!empty($peek['_method']) && in_array(strtoupper($peek['_method']), ['PUT', 'DELETE'])) {
        $method = strtoupper($peek['_method']);
    }
}

// ── Helper: Dhaka district check (server-side) ──
function isDhakaDistrictServer(string $district): bool {
    return $district === 'ঢাকা';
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
function calculateDeliveryCharge(PDO $pdo, string $district, float $subtotal): float {
    $dc = getDeliveryChargesServer($pdo);
    if ($dc['freeDeliveryMinAmount'] > 0 && $subtotal >= $dc['freeDeliveryMinAmount']) {
        return 0;
    }
    return isDhakaDistrictServer($district) ? $dc['insideDhaka'] : $dc['outsideDhaka'];
}

// ── Helper: Validate coupon and return discount ──
function validateCouponServer(PDO $pdo, ?string $couponCode, float $subtotal): array {
    if (!$couponCode || trim($couponCode) === '') {
        return ['valid' => false, 'discount' => 0];
    }
    $code = strtoupper(trim($couponCode));

    try {
        // Lock row to prevent race condition on used_count
        $stmt = $pdo->prepare("SELECT id, code, type, value, min_order_amount, max_discount, usage_limit, used_count FROM coupons WHERE code = ? AND is_active = 1 AND valid_from <= NOW() AND valid_to >= NOW() FOR UPDATE");
        $stmt->execute([$code]);
        $coupon = $stmt->fetch();

        if (!$coupon) return ['valid' => false, 'discount' => 0];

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
            if ($coupon['max_discount']) {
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
function generateUniqueOrderId(PDO $pdo): string {
    $maxAttempts = 5;
    for ($i = 0; $i < $maxAttempts; $i++) {
        $id = 'IM' . strtoupper(bin2hex(random_bytes(4))) . substr(time(), -4);
        $check = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE order_id = ?");
        $check->execute([$id]);
        if ((int)$check->fetchColumn() === 0) return $id;
    }
    // Fallback with full timestamp + random
    return 'IM' . time() . bin2hex(random_bytes(3));
}

// ── CHECKOUT HARDENING: authoritative order lines ──────────────────────────
/** A problem the customer can act on; the message is safe to show. */
class CheckoutLineException extends Exception {}

/** An integer or a string of digits; 2.5, "1e3", true and "" are rejected. */
function checkoutStrictInt($value): ?int {
    if (is_int($value)) return $value;
    if (is_string($value) && preg_match('/^\d{1,9}$/', $value)) return (int) $value;
    return null;
}

/** "size / colour", either part optional — the label the storefront sends. */
function checkoutVariantLabel(array $variant): string {
    $parts = [];
    foreach (['size', 'color'] as $key) {
        $value = is_scalar($variant[$key] ?? null) ? trim((string) $variant[$key]) : '';
        if ($value !== '') $parts[] = $value;
    }
    return implode(' / ', $parts);
}

/**
 * The client may say only which product, which option and how many; client
 * prices, names and totals are dropped here.
 * @return array{ok:bool, lines:array, error:string}
 */
function checkoutNormalizeLines($items): array {
    $missing = 'অর্ডারের একটি পণ্য খুঁজে পাওয়া যায়নি। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।';
    if (!is_array($items) || $items === [] || array_values($items) !== $items) {
        return ['ok' => false, 'lines' => [], 'error' => 'অর্ডারে অন্তত একটি পণ্য থাকতে হবে।'];
    }
    if (count($items) > 50) {
        return ['ok' => false, 'lines' => [], 'error' => 'একটি অর্ডারে সর্বোচ্চ ৫০টি আলাদা পণ্য রাখা যায়।'];
    }
    $lines = [];
    foreach ($items as $item) {
        if (!is_array($item)) return ['ok' => false, 'lines' => [], 'error' => $missing];
        $productId = checkoutStrictInt($item['productId'] ?? null);
        if ($productId === null || $productId <= 0) return ['ok' => false, 'lines' => [], 'error' => $missing];
        $quantity = checkoutStrictInt($item['quantity'] ?? 1);
        if ($quantity === null || $quantity < 1 || $quantity > 100) {
            return ['ok' => false, 'lines' => [], 'error' => 'পণ্যের পরিমাণ ১ থেকে ১০০-এর মধ্যে একটি পূর্ণ সংখ্যা হতে হবে।'];
        }
        $variant = $item['variant'] ?? '';
        if ($variant === null) $variant = '';
        if (!is_string($variant) || mb_strlen($variant) > 120) {
            return ['ok' => false, 'lines' => [], 'error' => 'পণ্যের অপশনটি সঠিক নয়। অপশন আবার বেছে নিন।'];
        }
        $lines[] = ['productId' => $productId, 'quantity' => $quantity, 'variant' => trim($variant)];
    }
    return ['ok' => true, 'lines' => $lines, 'error' => ''];
}

// ─── GET: List orders (Admin only) with pagination ───
if ($method === 'GET') {
    requireAdmin(['admin', 'moderator', 'viewer']);

    $status = sanitize($_GET['status'] ?? '', 30);
    $search = sanitize($_GET['search'] ?? '', 200);
    $page = max(1, intval($_GET['page'] ?? 1));
    $limit = min(100, max(1, intval($_GET['limit'] ?? 50)));
    $offset = ($page - 1) * $limit;

    $orderCols = "id, order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, payment_phone, payment_txn_id, status, tracking_number, courier_name, notes, created_at";

    $sql = "SELECT $orderCols FROM orders WHERE 1=1";
    $countSql = "SELECT COUNT(*) FROM orders WHERE 1=1";
    $params = [];

    if ($status && $status !== 'all') {
        $sql .= " AND status = ?";
        $countSql .= " AND status = ?";
        $params[] = $status;
    }
    if ($search) {
        $sql .= " AND (order_id LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)";
        $countSql .= " AND (order_id LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)";
        $s = "%$search%";
        $params = array_merge($params, [$s, $s, $s]);
    }

    $countStmt = $pdo->prepare($countSql);
    $countStmt->execute($params);
    $totalItems = (int)$countStmt->fetchColumn();

    $sql .= " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    $params[] = $limit;
    $params[] = $offset;

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $orders = $stmt->fetchAll();

    // Batch fetch order items (single query instead of N+1)
    $orderIds = array_column($orders, 'id');
    $itemsByOrder = [];
    if (!empty($orderIds)) {
        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));
        $itemStmt = $pdo->prepare("SELECT order_id, product_id, product_name, variant, quantity, price, total FROM order_items WHERE order_id IN ($placeholders)");
        $itemStmt->execute($orderIds);
        foreach ($itemStmt->fetchAll() as $item) {
            $itemsByOrder[$item['order_id']][] = $item;
        }
    }
    foreach ($orders as &$o) {
        $o['items'] = $itemsByOrder[$o['id']] ?? [];
    }

    jsonResponse([
        'data' => $orders,
        'pagination' => [
            'page' => $page,
            'limit' => $limit,
            'total' => $totalItems,
            'totalPages' => max(1, ceil($totalItems / $limit)),
        ],
    ]);
}

// ─── POST: Create order (Public — customer checkout) ───
if ($method === 'POST') {
    rateLimit('order_create', 10, 60);

    $data = getInput();

    $requiredFields = ['customerName', 'customerPhone', 'district', 'address'];
    foreach ($requiredFields as $field) {
        if (empty($data[$field])) {
            logAndError("Missing required field: $field", 400);
        }
    }

    $phone = preg_replace('/[^0-9]/', '', $data['customerPhone']);
    if (!preg_match('/^01[3-9]\d{8}$/', $phone)) {
        logAndError('Invalid phone number format', 400);
    }

    $items = $data['items'] ?? [];

    if (empty($items) && !empty($data['productName'])) {
        $items = [[
            'productId' => $data['productId'] ?? null,
            'quantity' => $data['quantity'] ?? 1,
            'variant' => $data['variant'] ?? null,
        ]];
    }

    // CHECKOUT HARDENING: a line without a catalogue product used to be charged
    // the client's own price (an order for ৳1); names came from the client too.
    $normalized = checkoutNormalizeLines($items);
    if (!$normalized['ok']) {
        jsonResponse(['success' => false, 'error' => $normalized['error'], 'code' => 'invalid_items'], 422);
    }
    $lines = $normalized['lines'];

    $pdo->beginTransaction();

    try {
        // ── SECURITY: Generate unique order ID server-side ──
        $orderId = generateUniqueOrderId($pdo);

        // ── SECURITY: existence, option, stock, name and price from the catalogue ──
        $serverSubtotal = 0;
        $pricedLines = [];
        $wanted = [];
        $productStmt = $pdo->prepare("SELECT * FROM products WHERE id = ? FOR UPDATE");
        foreach ($lines as $line) {
            $productStmt->execute([$line['productId']]);
            $product = $productStmt->fetch();
            if (!$product) {
                throw new CheckoutLineException('অর্ডারের একটি পণ্য আর পাওয়া যাচ্ছে না। কার্ট আপডেট করে আবার চেষ্টা করুন।');
            }
            $name = html_entity_decode((string) $product['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
            $price = round(floatval($product['price']), 2);
            if ($price <= 0) {
                throw new CheckoutLineException(sprintf('“%s” এখন অর্ডার করা যাচ্ছে না।', $name));
            }
            $wanted[$product['id']] = ($wanted[$product['id']] ?? 0) + $line['quantity'];
            if ((int) $product['stock'] < $wanted[$product['id']]) {
                throw new CheckoutLineException(sprintf('“%s” পর্যাপ্ত স্টকে নেই। পরিমাণ কমিয়ে আবার চেষ্টা করুন।', $name));
            }
            $variants = json_decode((string) ($product['variants'] ?? ''), true);
            $labelled = [];
            if (is_array($variants)) {
                foreach ($variants as $variant) {
                    if (is_array($variant) && checkoutVariantLabel($variant) !== '') $labelled[] = $variant;
                }
            }
            $label = null;
            if ($labelled !== []) {
                $match = null;
                foreach ($labelled as $variant) {
                    if (checkoutVariantLabel($variant) === $line['variant']) { $match = $variant; break; }
                }
                if ($match === null) {
                    throw new CheckoutLineException(sprintf('“%s”-এর বেছে নেওয়া অপশনটি পাওয়া যাচ্ছে না। অপশন আবার বেছে নিন।', $name));
                }
                if (isset($match['stock']) && is_numeric($match['stock']) && (int) $match['stock'] < $line['quantity']) {
                    throw new CheckoutLineException(sprintf('“%s”-এর এই অপশনটি পর্যাপ্ত স্টকে নেই।', $name));
                }
                $label = checkoutVariantLabel($match);
            } elseif ($line['variant'] !== '') {
                throw new CheckoutLineException(sprintf('“%s”-এর কোনো অপশন নেই। কার্ট আপডেট করে আবার চেষ্টা করুন।', $name));
            }
            $pricedLines[] = ['productId' => (int) $product['id'], 'productName' => $name, 'price' => $price,
                'quantity' => $line['quantity'], 'variant' => $label];
            $serverSubtotal += $price * $line['quantity'];
        }
        $serverSubtotal = round($serverSubtotal, 2);

        // ── SECURITY: Recalculate delivery charge server-side ──
        $district = sanitize($data['district'], 100);
        $serverDelivery = calculateDeliveryCharge($pdo, $district, $serverSubtotal);

        // ── SECURITY: Validate coupon and calculate discount server-side ──
        $couponCode = $data['couponCode'] ?? null;
        $couponResult = validateCouponServer($pdo, $couponCode, $serverSubtotal);
        $serverDiscount = $couponResult['discount'];

        // Final server-calculated total
        $serverTotal = max(0, $serverSubtotal + $serverDelivery - $serverDiscount);

        // ── CHECKOUT HARDENING: a claimed bKash TxnID is checked, not trusted ──
        // The storefront submits bKash orders after the gateway redirect with the
        // TrxID it was given. Staff see whether it matches a completed gateway
        // payment for exactly this server total; otherwise a ৳1 payment (or a
        // made-up TxnID) looked the same as a paid order.
        $payment = sanitize($data['payment'] ?? 'cod', 20);
        $claimedTxn = trim((string) ($data['paymentTxnId'] ?? ''));
        $paymentNote = null;
        if ($payment === 'bkash' && $claimedTxn !== '') {
            $gatewayTxn = false;
            $alreadyUsed = 0;
            try {
                $txnStmt = $pdo->prepare("SELECT amount FROM payment_transactions WHERE trx_id = ? AND status = 'completed' LIMIT 1");
                $txnStmt->execute([$claimedTxn]);
                $gatewayTxn = $txnStmt->fetch();
                $usedStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE payment_txn_id = ?");
                $usedStmt->execute([$claimedTxn]);
                $alreadyUsed = (int) $usedStmt->fetchColumn();
            } catch (PDOException $e) {
                $gatewayTxn = false; // no gateway table: nothing to verify against
            }
            if ($gatewayTxn && $alreadyUsed === 0 && (int) round(floatval($gatewayTxn['amount']) * 100) === (int) round($serverTotal * 100)) {
                $paymentNote = sprintf('bKash গেটওয়েতে যাচাইকৃত: ৳%.2f (TrxID %s)', $serverTotal, $claimedTxn);
            } elseif ($gatewayTxn && $alreadyUsed > 0) {
                $paymentNote = sprintf('সতর্কতা: bKash TrxID %s আগের একটি অর্ডারে ব্যবহার হয়েছে — পেমেন্ট যাচাই না করে পাঠাবেন না।', $claimedTxn);
            } elseif ($gatewayTxn) {
                $paymentNote = sprintf('সতর্কতা: bKash-এ ৳%.2f পরিশোধ হয়েছে, কিন্তু অর্ডারের মোট ৳%.2f — মেলেনি। যাচাই না করে পাঠাবেন না।', floatval($gatewayTxn['amount']), $serverTotal);
            } else {
                $paymentNote = sprintf('bKash TrxID %s সিস্টেমে যাচাই হয়নি — bKash অ্যাপ বা মার্চেন্ট প্যানেলে মিলিয়ে নিন।', $claimedTxn);
            }
            if (strpos($paymentNote, 'যাচাইকৃত') === false) {
                serverLog("Checkout: unverified bKash claim on new order ($claimedTxn)", 'WARNING');
            }
        }

        $stmt = $pdo->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, payment_phone, payment_txn_id, coupon_code, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')");
        $stmt->execute([
            $orderId,
            sanitize($data['customerName'], 200),
            $phone,
            $district,
            sanitize($data['address'], 1000),
            $serverSubtotal,
            $serverDelivery,
            $serverDiscount,
            $serverTotal,
            $payment,
            $data['paymentPhone'] ?? null,
            $claimedTxn !== '' ? sanitize($claimedTxn, 100) : null,
            $couponCode ? strtoupper(trim($couponCode)) : null,
            $paymentNote,
        ]);
        $dbOrderId = $pdo->lastInsertId();

        $itemStmt = $pdo->prepare("INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total) VALUES (?, ?, ?, ?, ?, ?, ?)");
        $stockUpdateStmt = $pdo->prepare("UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?");

        foreach ($pricedLines as $line) {
            $itemStmt->execute([
                $dbOrderId,
                $line['productId'],
                sanitize($line['productName'], 500),
                $line['variant'],
                $line['quantity'],
                $line['price'],
                $line['price'] * $line['quantity'],
            ]);

            // ── SECURITY: Check stock deduction succeeded ──
            $stockUpdateStmt->execute([$line['quantity'], $line['productId'], $line['quantity']]);
            if ($stockUpdateStmt->rowCount() === 0) {
                throw new CheckoutLineException(sprintf('“%s” পর্যাপ্ত স্টকে নেই। পরিমাণ কমিয়ে আবার চেষ্টা করুন।', $line['productName']));
            }
        }

        // ── Increment coupon usage (only if validated) ──
        if ($couponResult['valid'] && $couponCode) {
            $pdo->prepare("UPDATE coupons SET used_count = used_count + 1 WHERE code = ? AND is_active = 1")->execute([strtoupper(trim($couponCode))]);
            cacheInvalidate('coupon:');
        }

        // Upsert customer by phone — only update non-auth fields
        $custCheckStmt = $pdo->prepare("SELECT id, password_hash FROM customers WHERE phone = ?");
        $custCheckStmt->execute([$phone]);
        $existingCust = $custCheckStmt->fetch();

        if ($existingCust) {
            $pdo->prepare("UPDATE customers SET name = COALESCE(NULLIF(?, ''), name), district = COALESCE(NULLIF(?, ''), district), address = COALESCE(NULLIF(?, ''), address), total_orders = total_orders + 1, total_spent = total_spent + ? WHERE id = ?")->execute([
                sanitize($data['customerName'], 200),
                $district,
                sanitize($data['address'], 1000),
                $serverTotal,
                $existingCust['id'],
            ]);
        } else {
            try {
                $pdo->prepare("INSERT INTO customers (name, phone, district, address, total_orders, total_spent) VALUES (?, ?, ?, ?, 1, ?)")->execute([
                    sanitize($data['customerName'], 200),
                    $phone,
                    $district,
                    sanitize($data['address'], 1000),
                    $serverTotal,
                ]);
            } catch (PDOException $e) {
                serverLog("Customer insert skipped (likely exists): " . $e->getMessage(), 'INFO');
            }
        }

        $pdo->commit();

        // Invalidate product cache (stock changed)
        cacheInvalidate('products:');

        serverLog("Order created: $orderId, items: " . count($pricedLines) . ", total: $serverTotal");

        // ── Server-side Purchase tracking ──
        $eventId = $data['eventId'] ?? generateServerEventId();
        try {
            fireServerPurchaseEvent([
                'order_id' => $orderId,
                'total' => $serverTotal,
                'items' => $pricedLines,
                'customer_name' => $data['customerName'] ?? '',
                'customer_phone' => $phone,
                'customer_email' => $data['customerEmail'] ?? '',
                'district' => $data['district'] ?? '',
            ], $eventId);
        } catch (Exception $trackErr) {
            serverLog("Server tracking failed (non-critical): " . $trackErr->getMessage(), 'WARN');
        }

        jsonResponse([
            'success' => true,
            'orderId' => $orderId,
            'id' => $dbOrderId,
            'eventId' => $eventId,
            'total' => $serverTotal,
            'delivery' => $serverDelivery,
            'discount' => $serverDiscount,
        ], 201);

    } catch (CheckoutLineException $e) {
        $pdo->rollBack();
        jsonResponse(['success' => false, 'error' => $e->getMessage(), 'code' => 'invalid_items'], 422);
    } catch (Exception $e) {
        $pdo->rollBack();
        serverLog("Order creation failed: " . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'], 400);
    }
}

// ─── PUT: Update order (Admin only) ───
if ($method === 'PUT') {
    requireAdmin(['admin', 'moderator']);
    $data = getInput();
    $orderId = $data['orderId'] ?? $data['order_id'] ?? '';
    if (!$orderId) logAndError('orderId is required', 400);

    $fields = [];
    $params = [];

    $allowedFields = ['status', 'tracking_number', 'courier_name', 'notes'];
    $camelMap = ['trackingNumber' => 'tracking_number', 'courierName' => 'courier_name'];

    foreach ($data as $k => $v) {
        $col = $camelMap[$k] ?? $k;
        if (in_array($col, $allowedFields)) {
            $fields[] = "$col = ?";
            $params[] = sanitize($v, 200);
        }
    }

    if (empty($fields)) logAndError('No fields to update', 400);

    $params[] = $orderId;
    $pdo->prepare("UPDATE orders SET " . implode(', ', $fields) . " WHERE order_id = ?")->execute($params);
    serverLog("Order updated: $orderId");
    jsonResponse(['success' => true]);
}

// ─── DELETE: Delete order (Admin only) — restore stock ───
if ($method === 'DELETE') {
    requireAdmin(['admin', 'moderator']);
    $orderId = sanitize($_GET['id'] ?? '', 50);
    if (!$orderId) logAndError('Order id is required', 400);

    $pdo->beginTransaction();
    try {
        $orderStmt = $pdo->prepare("SELECT id FROM orders WHERE order_id = ?");
        $orderStmt->execute([$orderId]);
        $order = $orderStmt->fetch();

        if ($order) {
            $itemsStmt = $pdo->prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?");
            $itemsStmt->execute([$order['id']]);
            $restoreStmt = $pdo->prepare("UPDATE products SET stock = stock + ? WHERE id = ?");
            foreach ($itemsStmt->fetchAll() as $item) {
                if ($item['product_id']) {
                    $restoreStmt->execute([$item['quantity'], $item['product_id']]);
                }
            }
        }

        $pdo->prepare("DELETE FROM orders WHERE order_id = ?")->execute([$orderId]);
        $pdo->commit();
        cacheInvalidate('products:');
        serverLog("Order deleted (stock restored): $orderId");
        jsonResponse(['success' => true]);
    } catch (Exception $e) {
        $pdo->rollBack();
        serverLog("Order deletion failed: " . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Failed to delete order'], 500);
    }
}

// ─── Fallback: Method not allowed ───
http_response_code(405);
echo json_encode(['success' => false, 'error' => 'Method not allowed']);
exit;

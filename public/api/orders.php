<?php
/**
 * Orders API — Security Hardened
 * POST (create): Public — customers place orders
 * GET/PUT/DELETE: Admin only — requires authentication
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';
require_once __DIR__ . '/middleware/rate_limit.php';
require_once __DIR__ . '/middleware/cache.php';
require_once __DIR__ . '/utils/server_tracking.php';
require_once __DIR__ . '/utils/phone.php';
require_once __DIR__ . '/utils/order_guard.php';
require_once __DIR__ . '/sms/SmsDispatcher.php';
require_once __DIR__ . '/utils/mail_templates.php';
require_once __DIR__ . '/utils/purchase_events.php';
require_once __DIR__ . '/utils/order_lines.php';
require_once __DIR__ . '/utils/bkash_binding.php';
require_once __DIR__ . '/utils/paypulse.php';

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

// Shared pricing/order-id helpers (also used by admin/order-guard.php).
require_once __DIR__ . '/utils/order_pricing.php';

// ─── GET: List orders (Admin only) with pagination ───
if ($method === 'GET') {
    requireAdmin(['admin', 'moderator', 'viewer']);

    $status = sanitize($_GET['status'] ?? '', 30);
    $search = sanitize($_GET['search'] ?? '', 200);
    $page = max(1, intval($_GET['page'] ?? 1));
    $limit = min(100, max(1, intval($_GET['limit'] ?? 50)));
    $offset = ($page - 1) * $limit;

    $orderCols = "id, order_id, customer_name, customer_phone, district, address, subtotal, delivery, discount, total, payment, payment_phone, payment_txn_id, status, tracking_number, courier_name, notes, created_at";
    // Added in Phase 1; only selected where the install has already migrated.
    $listCols = [];
    $colRes = $pdo->query('SHOW COLUMNS FROM orders');
    while ($c = $colRes->fetch()) {
        $listCols[] = $c['Field'];
    }
    foreach (['delivery_area', 'delivery_zone'] as $extra) {
        if (in_array($extra, $listCols, true)) {
            $orderCols .= ", $extra";
        }
    }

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
    require_once __DIR__ . '/utils/checkout_leads.php';

    $data = getInput();

    $requiredFields = ['customerName', 'customerPhone', 'district', 'address'];
    foreach ($requiredFields as $field) {
        if (empty($data[$field])) {
            logAndError("Missing required field: $field", 400);
        }
    }

    // ── AUTHORITATIVE ORDER GATE ──────────────────────────────────────────
    // Runs before any order row, payment session, stock reservation or SMS.
    // A direct API call reaches exactly the same decision as the browser.
    $gate = guardEvaluateOrder($pdo, [
        'phone'           => (string) $data['customerPhone'],
        'sessionId'       => (string) ($data['sessionId'] ?? ''),
        'behaviourReview' => !empty($data['_behaviourReview']),
    ]);

    if ($gate['decision'] === GUARD_DECISION_INVALID) {
        serverLog('Order gate: invalid phone (' . $gate['reason'] . ')', 'INFO');
        jsonResponse([
            'success' => false,
            'error'   => $gate['message'],
            'code'    => 'invalid_phone',
            'field'   => 'phone',
        ], 422);
    }

    // If money has already moved (a genuine in-flight bKash callback), a gate
    // rejection must not silently lose the payment. Route it to manual review
    // instead — it still does not become an accepted order.
    // The payment id must be one bKash completed for us; a made-up id is not a payment.
    $hasCapturedPayment = false;
    if (!empty($data['bkashPaymentID']) && strtolower((string) ($data['payment'] ?? '')) === 'bkash') {
        try {
            $paidStmt = $pdo->prepare("SELECT 1 FROM payment_transactions WHERE payment_id = ? AND status = 'completed' LIMIT 1");
            $paidStmt->execute([substr((string) $data['bkashPaymentID'], 0, 100)]);
            $hasCapturedPayment = (bool) $paidStmt->fetchColumn();
        } catch (PDOException $e) {
            serverLog('Captured-payment lookup failed: ' . $e->getMessage(), 'WARN');
        }
    }
    if ($hasCapturedPayment && in_array($gate['decision'], [
        GUARD_DECISION_BLACKLIST, GUARD_DECISION_SUSPICIOUS, GUARD_DECISION_COOLDOWN,
    ], true)) {
        serverLog('Order gate: paid submission routed to review (' . $gate['reason'] . ')', 'WARN');
        $gate['decision'] = GUARD_DECISION_REVIEW;
        $gate['reason'] = 'paid_' . $gate['reason'];
        $gate['message'] = 'Your payment was received, but the order is on hold for review. We will contact you shortly.';
    }

    if ($gate['decision'] === GUARD_DECISION_BLACKLIST || $gate['decision'] === GUARD_DECISION_SUSPICIOUS) {
        // One shared public message and no reason detail: the response must not
        // reveal blacklist membership or which rule matched.
        serverLog('Order gate: blocked (' . $gate['reason'] . ')', 'INFO');
        jsonResponse([
            'success' => false,
            'error'   => $gate['message'],
            'code'    => 'phone_blocked',
            'field'   => 'phone',
        ], 422);
    }

    if ($gate['decision'] === GUARD_DECISION_COOLDOWN) {
        header('Retry-After: ' . max(1, (int) $gate['retryAfter']));
        jsonResponse([
            'success' => false,
            'error'   => $gate['message'],
            'code'    => 'cooldown',
            'field'   => 'phone',
        ], 429);
    }

    $phone = $gate['phone'];
    $phoneMsisdn = $gate['msisdn'];

    // One number cannot pile up unconfirmed orders: each one sends an SMS, holds
    // stock and may use a coupon before anyone has spoken to the customer.
    // shortcut: fixed cap of 3 in 24 hours, move it to guardConfig if the shop needs to tune it.
    try {
        $openStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE customer_phone = ? AND status = 'pending' AND created_at >= NOW() - INTERVAL 1 DAY");
        $openStmt->execute([$phone]);
        $openOrders = (int) $openStmt->fetchColumn();
    } catch (PDOException $e) {
        serverLog('Open-order cap skipped: ' . $e->getMessage(), 'WARN');
        $openOrders = 0;
    }
    if ($openOrders >= 3) {
        serverLog('Order gate: open-order cap reached', 'INFO');
        jsonResponse([
            'success' => false,
            'error'   => 'You already have orders waiting for confirmation. We will call you soon; for a new order please contact us.',
            'code'    => 'cooldown',
            'field'   => 'phone',
        ], 429);
    }

    // Optional delivery note. Stored in orders.notes, which the admin order panel already shows.
    $customerNote = is_string($data['note'] ?? null) ? sanitize($data['note'], 500) : '';

    // ── Optional checkout email ───────────────────────────────────────────
    // Blank is fine and must never block a valid phone/COD order or create an
    // account. A non-blank but malformed address gets an inline correction.
    $customerEmail = trim((string) ($data['customerEmail'] ?? ''));
    if ($customerEmail !== '') {
        if (mb_strlen($customerEmail) > 190 || !mailValidAddress($customerEmail)) {
            jsonResponse([
                'success' => false,
                'error'   => 'The email address is not valid. Correct it or leave the field empty.',
                'code'    => 'invalid_email',
                'field'   => 'email',
            ], 422);
        }
    }

    // ── Payment method + send-money evidence (mirrors the checkout's own rules) ──
    $payment = strtolower(trim((string)($data['payment'] ?? 'cod')));
    if (!in_array($payment, ALLOWED_PAYMENT_METHODS, true)) {
        logAndError('Unsupported payment method: ' . $payment, 400);
    }

    // bKash gateway ("merchant") mode: the order is created first and unpaid;
    // bkash/create.php then charges exactly its server total, and it becomes
    // paid only when bKash confirms that amount. No sender number or TxnID —
    // and only when the gateway is actually enabled on the server.
    $isGateway = $payment === 'bkash' && strtolower((string) ($data['paymentMode'] ?? '')) === 'gateway';
    if ($isGateway && !bkashGatewayEnabled($pdo)) {
        jsonResponse([
            'success' => false,
            'error'   => 'bKash online payment is not available right now. Please choose another payment method.',
            'code'    => 'gateway_unavailable',
        ], 422);
    }

    $paymentPhone = null;
    $paymentTxnId = null;
    if (!$isGateway && in_array($payment, WALLET_PAYMENT_METHODS, true)) {
        $paymentPhone = preg_replace('/[^0-9]/', '', (string)($data['paymentPhone'] ?? ''));
        if (!preg_match('/^01[3-9]\d{8}$/', $paymentPhone)) {
            logAndError('A valid sender number is required for ' . $payment . ' payments', 400);
        }
        $paymentTxnId = strtoupper(preg_replace('/\s+/', '', (string)($data['paymentTxnId'] ?? '')));
        if (!preg_match('/^[A-Z0-9]{6,20}$/', $paymentTxnId)) {
            logAndError('A valid transaction ID is required for ' . $payment . ' payments', 400);
        }
    }

    // The method must really be available now — the same rule the checkout uses
    // to show it. A hidden or unconfigured method cannot be used by calling this
    // endpoint directly, and is never routed through another provider's flow.
    require_once __DIR__ . '/utils/payment_availability.php';
    $availability = paymentMethodAvailability($pdo, $payment, $isGateway);
    if (!$availability['ok']) {
        serverLog('Order refused: payment method ' . $payment . ' unavailable (' . $availability['reason'] . ')', 'INFO');
        jsonResponse([
            'success' => false,
            'error'   => 'This payment method is not available right now. Please choose another one.',
            'code'    => 'payment_unavailable',
        ], 422);
    }

    $items = $data['items'] ?? [];

    if (empty($items) && !empty($data['productName'])) {
        $items = [[
            'productId' => $data['productId'] ?? null,
            'quantity' => $data['quantity'] ?? 1,
            'variant' => $data['variant'] ?? null,
        ]];
    }

    // SECURITY: the client may say only which catalogue product, which option
    // and how many. A line without a catalogue product used to skip the price
    // lookup and be charged the client's own price (an order for ৳1); client
    // names, prices and totals are dropped here and never read again.
    $normalized = orderNormalizeLines($items);
    if (!$normalized['ok']) {
        jsonResponse(['success' => false, 'error' => $normalized['error'], 'code' => 'invalid_items'], 422);
    }
    $lines = $normalized['lines'];

    // ── Idempotency: bound to this actor AND this payload ─────────────────
    // A replayed key with the same body returns the original result; the same
    // key with different contents is a different request and must not silently
    // reuse another order.
    $idemKey = substr(trim((string) ($data['idempotencyKey'] ?? ($_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ''))), 0, 80);
    $payloadHash = hash('sha256', json_encode([
        'phone' => $phone,
        'items' => array_map(static function (array $l): array {
            return [$l['productId'], $l['quantity'], $l['variant']];
        }, $lines),
        'district' => (string) $data['district'],
        'payment' => $payment,
        'gateway' => $isGateway,
        'coupon' => strtoupper(trim((string) ($data['couponCode'] ?? ''))),
    ]));

    if ($idemKey !== '') {
        try {
            $idemStmt = $pdo->prepare("SELECT payload_hash, response_json FROM order_idempotency WHERE idem_key = ? AND actor = ? LIMIT 1");
            $idemStmt->execute([$idemKey, $phone]);
            $existingIdem = $idemStmt->fetch();
            if ($existingIdem) {
                if (hash_equals((string) $existingIdem['payload_hash'], $payloadHash)) {
                    $cached = json_decode((string) $existingIdem['response_json'], true);
                    if (is_array($cached)) {
                        jsonResponse($cached, 200);
                    }
                }
                jsonResponse([
                    'success' => false,
                    'error'   => 'This request does not match an earlier order. Please refresh the page and try again.',
                    'code'    => 'idempotency_conflict',
                ], 409);
            }
        } catch (PDOException $e) {
            serverLog('Idempotency lookup skipped: ' . $e->getMessage(), 'WARN');
        }
    }

    // ── Needs Review: hold the submission, do not create an order ─────────
    // Held submissions deliberately live in their own table so they cannot
    // deduct stock, fire Purchase analytics, book a courier or queue an SMS.
    if ($gate['decision'] === GUARD_DECISION_REVIEW) {
        $reviewRef = 'RV' . strtoupper(bin2hex(random_bytes(5)));
        try {
            $payload = json_encode([
                'customerName' => sanitize((string) $data['customerName'], 200),
                'customerPhone' => $phone,
                'district' => sanitize((string) $data['district'], 100),
                'address' => sanitize((string) $data['address'], 1000),
                'note' => $customerNote,
                // Normalized lines only: approval re-prices them from the catalogue.
                'items' => $lines,
                'couponCode' => $data['couponCode'] ?? null,
                'payment' => $payment,
                'paymentPhone' => $paymentPhone,
                'paymentTxnId' => $paymentTxnId,
            ], JSON_UNESCAPED_UNICODE);

            $pdo->prepare(
                "INSERT INTO order_review_queue
                    (review_ref, payload_json, customer_name, phone, quoted_total, reason_code, status, ip, session_id)
                 VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
            )->execute([
                $reviewRef,
                substr($payload, 0, 60000),
                sanitize((string) $data['customerName'], 200),
                $phone,
                0,
                substr((string) $gate['reason'], 0, 40),
                trustedClientIpLabel(),
                substr((string) ($data['sessionId'] ?? ''), 0, 64),
            ]);
        } catch (PDOException $e) {
            serverLog('Review queue insert failed: ' . $e->getMessage(), 'ERROR');
            jsonResponse(['success' => false, 'error' => 'We could not place your order. Please try again.'], 400);
        }

        serverLog("Order held for review: $reviewRef (" . $gate['reason'] . ')', 'INFO');
        // A held submission is not an abandoned checkout: suppress its lead alert.
        leadHookReviewHeld($pdo, $reviewRef);
        // Honest status — deliberately NOT an order-confirmed response.
        jsonResponse([
            'success'   => false,
            'status'    => 'needs_review',
            'reviewRef' => $reviewRef,
            'error'     => $gate['message'],
            'code'      => 'needs_review',
        ], 202);
    }

    $pdo->beginTransaction();

    try {
        // ── SECURITY: Generate unique order ID server-side ──
        $orderId = generateUniqueOrderId($pdo);

        // ── SECURITY: existence, option, stock, name and price from the catalogue ──
        // Rows are locked FOR UPDATE; a problem throws OrderLineException and the
        // whole transaction rolls back — no order, no stock change, no message.
        $priced = orderPriceLines($pdo, $lines);
        $pricedLines = $priced['lines'];
        $serverSubtotal = $priced['subtotal'];

        // ── SECURITY: Recalculate delivery charge server-side ──
        // The thana id (generated, ASCII) decides the zone; the browser's quote
        // is never trusted. An unknown or absent thana falls back to the old
        // district rule, so legacy clients keep working unchanged.
        $district = sanitize($data['district'], 100);
        $areaId = sanitize((string) ($data['area'] ?? ''), 120);
        $deliveryZone = resolveDeliveryZone($areaId, $district);
        $serverDelivery = calculateDeliveryCharge($pdo, $district, $serverSubtotal, $areaId);

        // ── SECURITY: Validate coupon and calculate discount server-side ──
        $couponCode = $data['couponCode'] ?? null;
        $couponResult = validateCouponServer($pdo, $couponCode, $serverSubtotal, $pricedLines);
        $serverDiscount = $couponResult['discount'];

        // Final server-calculated total
        $serverTotal = max(0, $serverSubtotal + $serverDelivery - $serverDiscount);

        $orderRow = [
            'order_id' => $orderId,
            'customer_name' => sanitize($data['customerName'], 200),
            'customer_phone' => $phone,
            // Optional: NULL when the customer left it blank.
            'customer_email' => $customerEmail !== '' ? $customerEmail : null,
            'district' => $district,
            'address' => sanitize($data['address'], 1000),
            'subtotal' => $serverSubtotal,
            'delivery' => $serverDelivery,
            'discount' => $serverDiscount,
            'total' => $serverTotal,
            'payment' => $payment,
            'payment_phone' => $paymentPhone,
            'payment_txn_id' => $paymentTxnId,
            'coupon_code' => $couponCode ? strtoupper(trim($couponCode)) : null,
        ];
        // Columns added after this install may not exist yet: only write the
        // ones the table actually has, so an un-migrated database still takes
        // orders instead of failing every checkout.
        $orderTableCols = [];
        $colRes = $pdo->query('SHOW COLUMNS FROM orders');
        while ($c = $colRes->fetch()) {
            $orderTableCols[] = $c['Field'];
        }
        // How THIS order's payment will be verified. Decided here, server-side,
        // from the admin switch — never from anything the browser sent — and
        // then frozen on the row: flipping the switch later must not change how
        // an order already in flight is settled.
        $verificationMethod = paypulseMethodForNewOrder($pdo, $payment, $isGateway);
        // A payment that is verified after the fact defers the "order received"
        // notifications until it actually settles, exactly as the bKash gateway
        // already does, so an abandoned payment never messages the customer.
        $paymentDeferred = $isGateway || $verificationMethod === PAYMENT_VERIFY_PAYPULSE;

        // Ad click identifiers, captured by the browser on the landing page.
        // Stored for attribution auditing and forwarded to the CAPI events below.
        // The browser copy expires after 7 days (localStorage); the server
        // cookies from track/identity.php last 90, so they are the fallback.
        $fbclid = sanitize((string) ($data['fbclid'] ?? ''), 255);
        $ttclid = sanitize((string) (($data['ttclid'] ?? '') ?: ($_COOKIE['_ttclid'] ?? '')), 255);
        $fbc = sanitize((string) (($data['fbc'] ?? '') ?: ($_COOKIE['_fbc'] ?? '')), 255);
        $fbp = sanitize((string) (($data['fbp'] ?? '') ?: ($_COOKIE['_fbp'] ?? '')), 255);
        $optionalCols = [
            'delivery_area' => $areaId !== '' ? $areaId : null,
            'delivery_zone' => $deliveryZone,
            'fbclid' => $fbclid ?: null,
            'ttclid' => $ttclid ?: null,
            'payment_verification_method' => $verificationMethod,
            'notes' => $customerNote !== '' ? 'Customer note: ' . $customerNote : null,
        ];
        foreach ($optionalCols as $col => $val) {
            if (in_array($col, $orderTableCols, true)) {
                $orderRow[$col] = $val;
            }
        }
        $names = array_keys($orderRow);
        $stmt = $pdo->prepare(
            'INSERT INTO orders (' . implode(', ', $names) . ", status) VALUES ("
            . implode(', ', array_fill(0, count($names), '?')) . ", 'pending')"
        );
        $stmt->execute(array_values($orderRow));
        $dbOrderId = $pdo->lastInsertId();

        // cost_price may not exist yet on an install that has not migrated.
        // Same approach as the optional order columns above: write it only when
        // the table has it, so an un-migrated database still takes orders.
        $itemCols = [];
        $itemColRes = $pdo->query('SHOW COLUMNS FROM order_items');
        while ($c = $itemColRes->fetch()) {
            $itemCols[] = $c['Field'];
        }
        $storeCost = in_array('cost_price', $itemCols, true);

        $itemStmt = $pdo->prepare($storeCost
            ? "INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, cost_price, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            : "INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total) VALUES (?, ?, ?, ?, ?, ?, ?)");
        $stockUpdateStmt = $pdo->prepare("UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?");

        foreach ($pricedLines as $line) {
            $itemValues = [
                $dbOrderId,
                $line['productId'],
                // The catalogue name, re-sanitized exactly as the catalogue stores it.
                sanitize($line['name'], 500),
                $line['variant'],
                $line['quantity'],
                $line['price'],
            ];
            if ($storeCost) {
                // Frozen here on purpose: profit on a past order must not move
                // when a supplier's price changes next month.
                $itemValues[] = $line['costPrice'] ?? null;
            }
            $itemValues[] = $line['price'] * $line['quantity'];
            $itemStmt->execute($itemValues);

            // ── SECURITY: Check stock deduction succeeded ──
            // A pre-order line has no stock to take. Stock stays at 0 rather
            // than going negative, and the backlog is the order itself — which
            // is where the shop already looks to see what it owes.
            if (empty($line['preorder'])) {
                $stockUpdateStmt->execute([$line['quantity'], $line['productId'], $line['quantity']]);
                if ($stockUpdateStmt->rowCount() === 0) {
                    throw new OrderLineException(sprintf('Not enough stock for “%s”. Lower the quantity and try again.', $line['name']));
                }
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

        // ── Queue the order-received SMS inside the same transaction ──
        // Committed atomically with the order: the message exists if and only
        // if the order does. An unpaid bKash gateway order gets it only once
        // bKash confirms the payment (utils/bkash_binding.php), so an abandoned
        // payment never produces an "order received" message.
        $smsOutboxId = 0;
        if (!$paymentDeferred) {
            try {
                $smsOutboxId = smsEnqueue(
                    $pdo,
                    $orderId,
                    SMS_EVENT_ORDER_RECEIVED,
                    $phoneMsisdn,
                    smsRenderOrderReceived($pdo, $orderId, (float) $serverTotal)
                );
            } catch (Exception $smsErr) {
                // Never let the notification cost the customer their order.
                serverLog('SMS enqueue skipped: ' . $smsErr->getMessage(), 'WARN');
                $smsOutboxId = 0;
            }
        }

        // ── Optional order-received email, same transaction, own channel ──
        $mailOutboxId = 0;
        if ($customerEmail !== '' && !$paymentDeferred) {
            try {
                $mailItems = [];
                foreach ($pricedLines as $line) {
                    $mailItems[] = [
                        'name'       => $line['name'],
                        'variant'    => (string) ($line['variant'] ?? ''),
                        'qty'        => $line['quantity'],
                        'price'      => $line['price'],
                        'line_total' => $line['price'] * $line['quantity'],
                    ];
                }
                // Every figure is the server's own, never the client's.
                $rendered = mailOrderTemplate([
                    'order_id'      => $orderId,
                    'customer_name' => sanitize($data['customerName'], 200),
                    'subtotal'      => $serverSubtotal,
                    'delivery'      => $serverDelivery,
                    'discount'      => $serverDiscount,
                    'total'         => $serverTotal,
                    'payment'       => $payment,
                    'items'         => $mailItems,
                ], 'order_received', rtrim((string) envGet('APP_URL', ''), '/') !== ''
                    ? rtrim((string) envGet('APP_URL', ''), '/') . '/track-order'
                    : '');
                $mailOutboxId = mailEnqueue($pdo, $orderId, 'order_received', $customerEmail, $rendered);
            } catch (Exception $mailErr) {
                // An email problem must never undo a saved order.
                serverLog('Order email enqueue skipped: ' . $mailErr->getMessage(), 'WARN');
                $mailOutboxId = 0;
            }
        }

        // Remember the idempotent outcome before commit so a replay is exact.
        if ($idemKey !== '') {
            try {
                $pdo->prepare(
                    "INSERT INTO order_idempotency (idem_key, actor, payload_hash, order_id, response_json)
                     VALUES (?, ?, ?, ?, ?)"
                )->execute([
                    $idemKey,
                    $phone,
                    $payloadHash,
                    $orderId,
                    json_encode([
                        'success' => true,
                        'orderId' => $orderId,
                        'id' => $dbOrderId,
                        'total' => $serverTotal,
                        'delivery' => $serverDelivery,
                        'discount' => $serverDiscount,
                        'paymentPending' => $isGateway,
                        'replayed' => true,
                    ], JSON_UNESCAPED_UNICODE),
                ]);
            } catch (PDOException $idemErr) {
                serverLog('Idempotency record skipped: ' . $idemErr->getMessage(), 'WARN');
            }
        }

        $pdo->commit();

        // Prompt delivery attempt now that the order is durable; the cron
        // worker recovers anything this misses.
        smsDispatchNow($pdo, $smsOutboxId);
        mailDispatchNow($pdo, $mailOutboxId);

        // Accepted checkout: link this browser session's opt-in draft and stop
        // its "did not checkout" alert. Best effort — never affects the order.
        leadHookOrderAccepted($pdo, $orderId, $paymentDeferred, $phone);
        telegramOrderPlaced($pdo, $orderId);

        // Invalidate product cache (stock changed)
        cacheInvalidate('products:');

        serverLog("Order created: $orderId, items: " . count($pricedLines) . ", total: $serverTotal" . ($isGateway ? ' (awaiting bKash)' : ''));

        // ── Purchase at checkout ─────────────────────────────────────────
        // A placed COD order is a Purchase (owner's choice, 2026-11-15); an
        // online order becomes one when its payment is verified. The backend
        // mints the one event id here and hands it to the browser, and the
        // server copies go out after the response so checkout never waits on
        // an ad platform. This browser's identifiers are kept for that send.
        $purchaseEventId = '';
        $purchaseEventTime = '';
        try {
            purchaseSaveContext($pdo, $orderId, [
                'fbc' => $fbc, 'fbp' => $fbp, 'fbclid' => $fbclid, 'ttclid' => $ttclid,
                'ttp' => sanitize((string) ($_COOKIE['_ttp'] ?? ''), 255),
                'client_ip' => trustedClientIp(),
                'user_agent' => (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''),
                'visitor_id' => (string) ($_COOKIE['_imm_uid'] ?? ''),
                'ga_client_id' => purchaseGaClientId((string) ($_COOKIE['_ga'] ?? '')),
                'ga_session_id' => purchaseGaSessionId($_COOKIE),
            ]);
            $purchase = purchaseEventFor($pdo, ['order_id' => $orderId, 'status' => 'pending', 'payment' => $payment], [
                'items_value' => $serverSubtotal,
                'shipping' => $serverDelivery,
                'discount' => $serverDiscount,
                'order_total' => $serverTotal,
            ]);
            if ($purchase !== null) {
                $purchaseEventId = (string) $purchase['event_id'];
                $purchaseEventTime = (string) $purchase['occurred_at'];
                register_shutdown_function(static function () use ($pdo, $orderId): void {
                    // Close the customer's connection first where the server allows it.
                    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
                    elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
                    try {
                        purchaseOnOrderConfirmed($pdo, $orderId);
                    } catch (Throwable $sendErr) {
                        serverLog('Purchase send at checkout failed (non-critical): ' . $sendErr->getMessage(), 'WARN');
                    }
                });
            }
        } catch (Exception $ctxErr) {
            serverLog('Purchase context or event not saved (non-critical): ' . $ctxErr->getMessage(), 'WARN');
        }

        // ── PayPulse session, created only for an order that asked for one ──
        // The order exists first, so the session is always tied to a real
        // orderRef and to the total order_pricing.php already computed.
        $paypulse = null;
        if ($verificationMethod === PAYMENT_VERIFY_PAYPULSE) {
            try {
                $session = paypulseCreateSession($pdo, [
                    'order_id' => $orderId,
                    'total' => $serverTotal,
                    'customer_name' => $data['customerName'] ?? '',
                    'customer_phone' => $phone,
                ]);
                if (!empty($session['ok'])) {
                    $paypulse = ['sessionId' => $session['sessionId'], 'checkoutUrl' => $session['checkoutUrl']];
                } else {
                    // Session creation failed and the customer therefore cannot
                    // have paid: nothing exists for them to pay into. This is
                    // the one moment a fallback to manual is safe, so the order
                    // is moved to manual rather than being left unpayable.
                    // Once a session EXISTS this must never happen — see the
                    // webhook, which keeps honouring the order's own method.
                    $pdo->prepare("UPDATE orders SET payment_verification_method = ? WHERE order_id = ? AND payment_status <> 'paid'")
                        ->execute([PAYMENT_VERIFY_MANUAL, $orderId]);
                    $verificationMethod = PAYMENT_VERIFY_MANUAL;
                    serverLog('PayPulse session unavailable for ' . $orderId . ' (' . ($session['error'] ?? '?') . '); order falls back to manual verification', 'WARNING');
                }
            } catch (Throwable $ppErr) {
                $pdo->prepare("UPDATE orders SET payment_verification_method = ? WHERE order_id = ? AND payment_status <> 'paid'")
                    ->execute([PAYMENT_VERIFY_MANUAL, $orderId]);
                $verificationMethod = PAYMENT_VERIFY_MANUAL;
                serverLog('PayPulse session error for ' . $orderId . '; order falls back to manual: ' . $ppErr->getMessage(), 'WARNING');
            }
        }

        jsonResponse([
            'success' => true,
            'orderId' => $orderId,
            'id' => $dbOrderId,
            // How this order will be settled, so checkout knows whether to send
            // the customer to PayPulse or show the manual instructions.
            'verificationMethod' => $verificationMethod,
            ...($paypulse !== null ? ['paypulse' => $paypulse] : []),
            // The browser MUST reuse this id and time for its pixel copies.
            'eventId' => $purchaseEventId,
            'eventTime' => $purchaseEventTime,
            'purchaseEligible' => $purchaseEventId !== '',
            // A gateway order still has to be paid on bKash's page.
            'paymentPending' => $isGateway,
            'itemsValue' => $serverSubtotal,
            'total' => $serverTotal,
            'delivery' => $serverDelivery,
            'discount' => $serverDiscount,
        ], 201);

    } catch (OrderLineException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        jsonResponse(['success' => false, 'error' => $e->getMessage(), 'code' => 'invalid_items'], 422);
    } catch (Exception $e) {
        // A failure after commit (a notification, a cache) must not turn a saved order into an error.
        if ($pdo->inTransaction()) $pdo->rollBack();
        serverLog("Order creation failed: " . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'We could not place your order. Please try again.'], 400);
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

    $previousStatus = null;
    if (isset($data['status'])) {
        $prev = $pdo->prepare("SELECT status FROM orders WHERE order_id = ? LIMIT 1");
        $prev->execute([$orderId]);
        $previousStatus = $prev->fetchColumn();
    }

    $params[] = $orderId;
    $pdo->prepare("UPDATE orders SET " . implode(', ', $fields) . " WHERE order_id = ?")->execute($params);
    serverLog("Order updated: $orderId");

    // This legacy admin path can also confirm an order; notify exactly once.
    if (isset($data['status']) && sanitize((string) $data['status'], 200) === 'confirmed' && $previousStatus !== 'confirmed') {
        require_once __DIR__ . '/utils/checkout_leads.php';
        telegramOrderConfirmed($pdo, (string) $orderId);
    }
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

<?php
/**
 * Admin API for the order gate: Needs Review, Blocked Attempts, Blacklist,
 * Allowlist and the audit trail.
 *
 * Every action requires an authenticated admin. Approval re-runs the real order
 * workflow (stock, totals, restrictions, payment eligibility) inside a
 * transaction; rejection sends nothing.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../utils/order_guard.php';
require_once __DIR__ . '/../utils/guard_schema.php';
require_once __DIR__ . '/../sms/SmsDispatcher.php';
require_once __DIR__ . '/../utils/order_pricing.php';

$pdo = getDB();
guardSchemaApply($pdo);

$authUser = requireAdminUser(['admin', 'moderator']);
$adminId = (int) ($authUser['id'] ?? 0);
$isAdmin = ($authUser['role'] ?? '') === 'admin';

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? '')));

/** Public-safe projection. Explicit allowlist — never `SELECT *` to the client. */
function guardProjectReview(array $row): array
{
    return [
        'id'           => (int) $row['id'],
        'reviewRef'    => (string) $row['review_ref'],
        'customerName' => (string) ($row['customer_name'] ?? ''),
        'phone'        => (string) ($row['phone'] ?? ''),
        'reasonCode'   => (string) $row['reason_code'],
        'status'       => (string) $row['status'],
        'ip'           => (string) ($row['ip'] ?? ''),
        'createdAt'    => (string) $row['created_at'],
        'decidedAt'    => $row['decided_at'] ?? null,
        'decisionNote' => (string) ($row['decision_note'] ?? ''),
        'orderId'      => $row['order_id'] ?? null,
    ];
}

// ─────────────────────────────── GET ────────────────────────────────────────
if ($method === 'GET') {
    $view = strtolower(trim((string) ($_GET['view'] ?? 'review')));
    $limit = min(200, max(1, (int) ($_GET['limit'] ?? 50)));

    if ($view === 'review') {
        $status = in_array(($_GET['status'] ?? 'pending'), ['pending', 'approved', 'rejected'], true)
            ? $_GET['status'] : 'pending';
        $stmt = $pdo->prepare(
            "SELECT id, review_ref, customer_name, phone, reason_code, status, ip, created_at,
                    decided_at, decision_note, order_id
               FROM order_review_queue WHERE status = ? ORDER BY created_at DESC LIMIT $limit"
        );
        $stmt->execute([$status]);
        jsonResponse(['success' => true, 'data' => array_map('guardProjectReview', $stmt->fetchAll())]);
    }

    if ($view === 'attempts') {
        $stmt = $pdo->query(
            "SELECT scope, scope_value, reason_code, attempt_count, first_attempt_at,
                    last_attempt_at, blocked_until, last_ip
               FROM order_guard_attempts
              ORDER BY last_attempt_at DESC LIMIT $limit"
        );
        jsonResponse(['success' => true, 'data' => array_map(static function ($r) {
            return [
                'scope'        => $r['scope'],
                'value'        => $r['scope_value'],
                'reasonCode'   => $r['reason_code'],
                'attempts'     => (int) $r['attempt_count'],
                'firstAt'      => $r['first_attempt_at'],
                'lastAt'       => $r['last_attempt_at'],
                'blockedUntil' => $r['blocked_until'],
                'lastIp'       => $r['last_ip'],
            ];
        }, $stmt->fetchAll())]);
    }

    if ($view === 'blacklist' || $view === 'allowlist') {
        $stmt = $pdo->prepare(
            "SELECT id, phone, reason, created_by, created_at, expires_at
               FROM order_guard_list WHERE list_type = ? ORDER BY created_at DESC LIMIT $limit"
        );
        $stmt->execute([$view]);
        jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
    }

    if ($view === 'audit') {
        $stmt = $pdo->query(
            "SELECT id, admin_id, action, target, details, created_at
               FROM order_guard_audit ORDER BY created_at DESC LIMIT $limit"
        );
        jsonResponse(['success' => true, 'data' => $stmt->fetchAll()]);
    }

    if ($view === 'config') {
        jsonResponse(['success' => true, 'data' => guardConfig($pdo)]);
    }

    logAndError('Unknown view', 400);
}

if ($method !== 'POST') {
    logAndError('Method not allowed', 405);
}

// ─────────────────────────────── POST ───────────────────────────────────────

/**
 * Approve a held submission: revalidate everything, then create the real order
 * atomically. Race-safe — the queue row is claimed with a conditional UPDATE so
 * two admins clicking approve cannot both create an order.
 */
if ($action === 'approve_review') {
    $reviewRef = substr(trim((string) ($data['reviewRef'] ?? '')), 0, 40);
    if ($reviewRef === '') {
        logAndError('reviewRef is required', 400);
    }

    // Claim the row first; only the winner proceeds.
    $claim = $pdo->prepare("UPDATE order_review_queue SET status = 'approving' WHERE review_ref = ? AND status = 'pending'");
    $claim->execute([$reviewRef]);
    if ($claim->rowCount() !== 1) {
        jsonResponse(['success' => false, 'error' => 'This request is already being processed or decided.'], 409);
    }

    $stmt = $pdo->prepare("SELECT * FROM order_review_queue WHERE review_ref = ? LIMIT 1");
    $stmt->execute([$reviewRef]);
    $review = $stmt->fetch();
    $payload = json_decode((string) $review['payload_json'], true);
    if (!is_array($payload)) {
        $pdo->prepare("UPDATE order_review_queue SET status = 'pending' WHERE review_ref = ?")->execute([$reviewRef]);
        logAndError('Stored submission is unreadable', 422);
    }

    $phone = (string) ($payload['customerPhone'] ?? '');

    // Restrictions can have changed since the submission was held.
    $recheck = guardEvaluateOrder($pdo, ['phone' => $phone, 'sessionId' => '']);
    if (!in_array($recheck['decision'], [GUARD_DECISION_ACCEPT, GUARD_DECISION_REVIEW], true)) {
        $pdo->prepare("UPDATE order_review_queue SET status = 'pending' WHERE review_ref = ?")->execute([$reviewRef]);
        guardAudit($pdo, $adminId, 'approve_blocked', $phone, 'gate now says ' . $recheck['decision']);
        jsonResponse(['success' => false, 'error' => 'This number is blocked. Remove the block first.'], 409);
    }

    $pdo->beginTransaction();
    try {
        $orderId = generateUniqueOrderId($pdo);

        // ── Revalidate every line against the catalogue, exactly as checkout does ──
        require_once __DIR__ . '/../utils/order_lines.php';
        $normalized = orderNormalizeLines($payload['items'] ?? []);
        if (!$normalized['ok']) {
            throw new Exception('Held submission has invalid lines: ' . $normalized['error']);
        }
        $priced = orderPriceLines($pdo, $normalized['lines']);   // server name and price, always
        $serverSubtotal = $priced['subtotal'];
        $lines = array_map(static function (array $l): array {
            return ['id' => $l['productId'], 'name' => sanitize($l['name'], 500), 'qty' => $l['quantity'],
                'price' => $l['price'], 'variant' => $l['variant'], 'preorder' => !empty($l['preorder'])];
        }, $priced['lines']);

        // Same thana/zone rule as checkout; submissions held before the area was kept fall back to the district.
        $district = (string) ($payload['district'] ?? '');
        $area = (string) ($payload['area'] ?? '');
        $chosenZone = (string) ($payload['zone'] ?? '');
        $serverDelivery = calculateDeliveryCharge($pdo, $district, $serverSubtotal, $area, $chosenZone);
        // The priced lines, so a coupon limited to some products is checked against them (empty lines refused it).
        $couponResult = validateCouponServer($pdo, $payload['couponCode'] ?? null, $serverSubtotal, $priced['lines']);
        $serverDiscount = (float) $couponResult['discount'];
        $serverTotal = max(0, $serverSubtotal + $serverDelivery - $serverDiscount);

        $pdo->prepare(
            "INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal,
                                 delivery, discount, total, payment, payment_phone, payment_txn_id,
                                 coupon_code, notes, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')"
        )->execute([
            $orderId,
            (string) ($payload['customerName'] ?? ''),
            $phone,
            $district,
            (string) ($payload['address'] ?? ''),
            $serverSubtotal, $serverDelivery, $serverDiscount, $serverTotal,
            (string) ($payload['payment'] ?? 'cod'),
            $payload['paymentPhone'] ?? null,
            $payload['paymentTxnId'] ?? null,
            !empty($couponResult['valid']) ? strtoupper(trim((string) $payload['couponCode'])) : null,
            !empty($payload['note']) ? 'Customer note: ' . $payload['note'] : null,
        ]);
        $dbOrderId = (int) $pdo->lastInsertId();
        $orderCols = $pdo->query('SHOW COLUMNS FROM orders')->fetchAll(PDO::FETCH_COLUMN);
        if (in_array('delivery_zone', $orderCols, true) && in_array('delivery_area', $orderCols, true)) {
            $pdo->prepare('UPDATE orders SET delivery_area = ?, delivery_zone = ? WHERE id = ?')
                ->execute([$area !== '' ? $area : null, resolveDeliveryZone($area, $district, $chosenZone), $dbOrderId]);
        }

        $itemStmt = $pdo->prepare(
            "INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total)
             VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        $stockStmt = $pdo->prepare("UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?");
        foreach ($lines as $line) {
            $itemStmt->execute([$dbOrderId, $line['id'], $line['name'], $line['variant'],
                $line['qty'], $line['price'], $line['price'] * $line['qty']]);
            // A pre-order line has no stock to take, exactly as at checkout.
            if ($line['preorder']) {
                continue;
            }
            $stockStmt->execute([$line['qty'], $line['id'], $line['qty']]);
            if ($stockStmt->rowCount() === 0) {
                throw new Exception('Stock changed during approval — oversell prevented');
            }
        }

        if (!empty($couponResult['valid']) && !empty($payload['couponCode'])) {
            $pdo->prepare("UPDATE coupons SET used_count = used_count + 1 WHERE code = ? AND is_active = 1")
                ->execute([strtoupper(trim((string) $payload['couponCode']))]);
        }

        // Only now — after approval and acceptance — does the SMS get queued.
        $canonical = bdPhoneCanonicalize($phone);
        $outboxId = 0;
        if ($canonical['ok']) {
            $outboxId = smsEnqueue($pdo, $orderId, SMS_EVENT_ORDER_RECEIVED, $canonical['msisdn'],
                smsRenderOrderReceived($pdo, $orderId, (float) $serverTotal));
        }

        $pdo->prepare(
            "UPDATE order_review_queue
                SET status = 'approved', decided_at = NOW(), decided_by = ?, decision_note = ?, order_id = ?,
                    quoted_total = ?
              WHERE review_ref = ?"
        )->execute([$adminId, substr((string) ($data['note'] ?? ''), 0, 255), $orderId, $serverTotal, $reviewRef]);

        $pdo->commit();

        smsDispatchNow($pdo, $outboxId);
        guardAudit($pdo, $adminId, 'approve_review', $reviewRef, 'order ' . $orderId);
        require_once __DIR__ . '/../utils/checkout_leads.php';
        leadHookReviewApproved($pdo, $reviewRef, (string) $orderId);

        jsonResponse(['success' => true, 'orderId' => $orderId, 'total' => $serverTotal], 201);
    } catch (Exception $e) {
        $pdo->rollBack();
        $pdo->prepare("UPDATE order_review_queue SET status = 'pending' WHERE review_ref = ?")->execute([$reviewRef]);
        serverLog('Review approval failed: ' . $e->getMessage(), 'ERROR');
        jsonResponse(['success' => false, 'error' => 'Could not approve: ' . $e->getMessage()], 409);
    }
}

if ($action === 'reject_review') {
    $reviewRef = substr(trim((string) ($data['reviewRef'] ?? '')), 0, 40);
    $stmt = $pdo->prepare(
        "UPDATE order_review_queue
            SET status = 'rejected', decided_at = NOW(), decided_by = ?, decision_note = ?
          WHERE review_ref = ? AND status = 'pending'"
    );
    $stmt->execute([$adminId, substr((string) ($data['note'] ?? ''), 0, 255), $reviewRef]);
    if ($stmt->rowCount() !== 1) {
        jsonResponse(['success' => false, 'error' => 'Request not found or already decided.'], 409);
    }
    // Rejection sends no SMS, books no courier and touches no stock.
    guardAudit($pdo, $adminId, 'reject_review', $reviewRef, substr((string) ($data['note'] ?? ''), 0, 200));
    jsonResponse(['success' => true]);
}

if ($action === 'unblock') {
    $scope = in_array(($data['scope'] ?? ''), ['phone', 'session', 'ip'], true) ? $data['scope'] : '';
    $value = substr(trim((string) ($data['value'] ?? '')), 0, 128);
    if ($scope === '' || $value === '') {
        logAndError('scope and value are required', 400);
    }
    $stmt = $pdo->prepare("DELETE FROM order_guard_attempts WHERE scope = ? AND scope_value = ?");
    $stmt->execute([$scope, $value]);
    guardAudit($pdo, $adminId, 'unblock', $scope . ':' . $value, 'rows=' . $stmt->rowCount());
    jsonResponse(['success' => true, 'removed' => $stmt->rowCount()]);
}

if ($action === 'list_add') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    $listType = in_array(($data['listType'] ?? ''), ['blacklist', 'allowlist'], true) ? $data['listType'] : '';
    $canonical = bdPhoneCanonicalize((string) ($data['phone'] ?? ''));
    if ($listType === '' || !$canonical['ok']) {
        logAndError('listType and a valid phone are required', 400);
    }
    $expiresAt = null;
    if (!empty($data['expiresInDays'])) {
        $expiresAt = date('Y-m-d H:i:s', time() + max(1, (int) $data['expiresInDays']) * 86400);
    }
    $pdo->prepare(
        "INSERT INTO order_guard_list (list_type, phone, reason, created_by, expires_at)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE reason = VALUES(reason), created_by = VALUES(created_by), expires_at = VALUES(expires_at)"
    )->execute([$listType, $canonical['local'], substr((string) ($data['reason'] ?? ''), 0, 255), $adminId, $expiresAt]);

    guardAudit($pdo, $adminId, 'list_add_' . $listType, $canonical['local'], substr((string) ($data['reason'] ?? ''), 0, 200));
    jsonResponse(['success' => true]);
}

if ($action === 'list_remove') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    $listType = in_array(($data['listType'] ?? ''), ['blacklist', 'allowlist'], true) ? $data['listType'] : '';
    $canonical = bdPhoneCanonicalize((string) ($data['phone'] ?? ''));
    if ($listType === '' || !$canonical['ok']) {
        logAndError('listType and a valid phone are required', 400);
    }
    $stmt = $pdo->prepare("DELETE FROM order_guard_list WHERE list_type = ? AND phone = ?");
    $stmt->execute([$listType, $canonical['local']]);
    guardAudit($pdo, $adminId, 'list_remove_' . $listType, $canonical['local'], '');
    jsonResponse(['success' => true, 'removed' => $stmt->rowCount()]);
}

if ($action === 'save_config') {
    if (!$isAdmin) {
        logAndError('Admin role required', 403);
    }
    $current = guardConfig($pdo);
    $incoming = is_array($data['config'] ?? null) ? $data['config'] : [];
    $allowed = ['enabled', 'repeated_digit_run', 'sequential_run', 'blocked_numbers',
        'phone_attempt_limit', 'phone_window_seconds', 'cooldown_seconds',
        'ip_attempt_limit', 'ip_window_seconds', 'ip_cooldown_seconds', 'attempt_retention_days'];
    $next = $current;
    foreach ($allowed as $key) {
        if (array_key_exists($key, $incoming)) {
            $next[$key] = $incoming[$key];
        }
    }
    $pdo->prepare(
        "INSERT INTO site_settings (setting_key, setting_value) VALUES ('order_guard', ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
    )->execute([json_encode($next, JSON_UNESCAPED_UNICODE)]);
    guardAudit($pdo, $adminId, 'save_guard_config', 'order_guard', '');
    jsonResponse(['success' => true, 'data' => $next]);
}

logAndError('Unknown action', 400);

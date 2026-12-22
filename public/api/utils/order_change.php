<?php
/**
 * One order-state change, shared by the admin orders page and the Telegram
 * order buttons, so both follow exactly the same transition and permission
 * rules. Callers own the transaction and the after-commit hooks.
 */
require_once __DIR__ . '/order_workflow.php';
require_once __DIR__ . '/order_stock.php';
require_once __DIR__ . '/paypulse.php';

/** Staff permissions. A viewer may look; only an admin may refund or export. */
function orderCan(string $role, string $capability): bool
{
    static $matrix = [
        'admin'     => ['view', 'confirm', 'edit', 'dispatch', 'refund', 'export', 'settle', 'bulk', 'delete'],
        'moderator' => ['view', 'confirm', 'edit', 'dispatch', 'bulk'],
        'viewer'    => ['view'],
    ];
    return in_array($capability, $matrix[$role] ?? [], true);
}

/**
 * Apply one dimension change to one order, with optimistic concurrency.
 * @return array{ok:bool, error:string}
 */
function orderApplyChange(PDO $pdo, ?int $adminId, string $actorLabel, string $role, array $req): array
{
    $orderId = sanitize((string) ($req['orderId'] ?? ''), 50);
    if ($orderId === '') {
        return ['ok' => false, 'error' => 'orderId is required'];
    }

    $stmt = $pdo->prepare("SELECT * FROM orders WHERE order_id = ? LIMIT 1 FOR UPDATE");
    $stmt->execute([$orderId]);
    $order = $stmt->fetch();
    if (!$order) {
        return ['ok' => false, 'error' => 'Order not found.'];
    }

    // Stale-edit detection: the client must send the row_version it read.
    $expected = isset($req['rowVersion']) ? (int) $req['rowVersion'] : null;
    if ($expected !== null && $expected !== (int) $order['row_version']) {
        return ['ok' => false, 'error' => 'Someone else changed this order already. Refresh and look again.'];
    }

    $dimension = (string) ($req['dimension'] ?? '');
    $to = (string) ($req['to'] ?? '');
    $reason = (string) ($req['reason'] ?? '');
    $note = (string) ($req['internalNote'] ?? '');

    if ($dimension === 'fulfilment') {
        $from = fulfilmentState((string) $order['status']);
        if (!fulfilmentCanTransition($from, $to)) {
            return ['ok' => false, 'error' => "Cannot move from '$from' to '$to'."];
        }
        if (in_array($to, ['dispatched'], true) && !orderCan($role, 'dispatch')) {
            return ['ok' => false, 'error' => 'You may not dispatch orders.'];
        }
        if (!orderCan($role, 'confirm')) {
            return ['ok' => false, 'error' => 'You may not change the status.'];
        }

        $sets = ['status = ?', 'row_version = row_version + 1'];
        $params = [fulfilmentStatusValue($to)];
        $tsColumn = fulfilmentTimestampColumn($to);
        if ($tsColumn !== null) {
            $sets[] = "`$tsColumn` = COALESCE(`$tsColumn`, NOW())";
        }
        $params[] = $orderId;
        $pdo->prepare('UPDATE orders SET ' . implode(', ', $sets) . ' WHERE order_id = ?')->execute($params);

        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'fulfilment', $from, $to, $reason, $note,
            in_array($to, ['confirmed', 'dispatched', 'delivered'], true));

        // Both are final states, so an order passes here at most once.
        if ($to === 'cancelled' || $to === 'returned') {
            $returned = orderStockGiveBack($pdo, (int) $order['id']);
            if ($returned !== '') {
                orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'stock', null, null, mb_substr($returned, 0, 255), '', false);
            }
        }
        return ['ok' => true, 'error' => ''];
    }

    if ($dimension === 'payment') {
        if (!in_array($to, PAYMENT_STATES, true)) {
            return ['ok' => false, 'error' => 'Invalid payment status.'];
        }
        if (in_array($to, ['refunded', 'partially_refunded'], true) && !orderCan($role, 'refund')) {
            return ['ok' => false, 'error' => 'You may not refund.'];
        }
        if (!orderCan($role, 'edit')) {
            return ['ok' => false, 'error' => 'You may not change the payment.'];
        }
        // An order whose payment is verified automatically must not also be
        // marked paid by hand: the webhook may be in flight, and two paths
        // confirming the same payment is exactly the double-finalization this
        // architecture exists to prevent. Orders created before this feature
        // have NULL here and stay manually approvable, as they always were.
        if (paypulseOrderMethod($order['payment_verification_method'] ?? null) === PAYMENT_VERIFY_PAYPULSE
            && in_array($to, ['paid', 'failed'], true)) {
            return ['ok' => false, 'error' => 'PayPulse verifies this order’s payment automatically. It cannot be changed by hand.'];
        }
        $from = (string) $order['payment_status'];
        $pdo->prepare(
            "UPDATE orders SET payment_status = ?, paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
                               row_version = row_version + 1
              WHERE order_id = ?"
        )->execute([$to, $to, $orderId]);
        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'payment', $from, $to, $reason, $note, false);
        return ['ok' => true, 'error' => ''];
    }

    if ($dimension === 'settlement') {
        if (!in_array($to, SETTLEMENT_STATES, true)) {
            return ['ok' => false, 'error' => 'Invalid settlement status.'];
        }
        if (!orderCan($role, 'settle')) {
            return ['ok' => false, 'error' => 'You may not mark settlements.'];
        }
        // Settlement is about money reaching the merchant. Dispatch or delivery
        // alone must never set it — only an explicit action here.
        $from = (string) $order['settlement_status'];
        $pdo->prepare(
            "UPDATE orders SET settlement_status = ?,
                               settled_at = CASE WHEN ? = 'settled_to_merchant' THEN COALESCE(settled_at, NOW()) ELSE settled_at END,
                               row_version = row_version + 1
              WHERE order_id = ?"
        )->execute([$to, $to, $orderId]);
        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'settlement', $from, $to, $reason, $note, false);
        return ['ok' => true, 'error' => ''];
    }

    if ($dimension === 'note') {
        if (!orderCan($role, 'edit')) {
            return ['ok' => false, 'error' => 'You may not add notes.'];
        }
        orderTimelineAdd($pdo, $orderId, $adminId, $actorLabel, 'note', null, null, $reason, $note,
            !empty($req['customerVisible']));
        return ['ok' => true, 'error' => ''];
    }

    return ['ok' => false, 'error' => 'Unknown change.'];
}

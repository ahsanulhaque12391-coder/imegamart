<?php
/**
 * The customer's own view of an order, in two versions: trackOrderDetail() for
 * a phone verified by SMS (account page, and tracking while signed in) and
 * trackOrderPublicDetail() for anyone who types an order number and a phone.
 */

/**
 * Everything the customer typed on the checkout form, read back to them.
 *
 * Only for a caller who has proved they hold the phone the order was placed
 * with (SMS login), so this is the customer reading their own submission — the
 * delivery address they entered, the thana they picked, the wallet number and
 * transaction id they sent.
 *
 * Nothing internal is included: no notes, no ad click ids, no settlement
 * state, no row version, no courier cost.
 */
function trackOrderDetail(array $order, array $items): array
{
    $zoneLabels = ['inside_dhaka' => 'Dhaka city', 'sub_dhaka' => 'Dhaka sub-area', 'outside_dhaka' => 'Outside Dhaka'];
    $zone = (string) ($order['delivery_zone'] ?? '');

    return [
        'orderId' => $order['order_id'],
        // ── What they filled in ──
        'customerName' => $order['customer_name'],
        'customerPhone' => $order['customer_phone'],
        'customerEmail' => (string) ($order['customer_email'] ?? ''),
        'address' => (string) ($order['address'] ?? ''),
        'deliveryArea' => (string) ($order['delivery_area'] ?? ''),
        'district' => $order['district'],
        'deliveryZone' => $zone,
        'deliveryZoneLabel' => $zoneLabels[$zone] ?? '',
        // ── What it cost ──
        'subtotal' => floatval($order['subtotal']),
        'delivery' => floatval($order['delivery']),
        'discount' => floatval($order['discount'] ?? 0),
        'total' => floatval($order['total']),
        'couponCode' => (string) ($order['coupon_code'] ?? ''),
        // ── How they paid ──
        'payment' => $order['payment'],
        'paymentStatus' => (string) ($order['payment_status'] ?? 'pending'),
        // Their own send-money evidence, so they can check we received what
        // they actually sent.
        'paymentPhone' => (string) ($order['payment_phone'] ?? ''),
        'paymentTxnId' => (string) ($order['payment_txn_id'] ?? ''),
        // ── Where it is ──
        'status' => $order['status'],
        'trackingNumber' => $order['tracking_number'],
        'courierName' => $order['courier_name'],
        'createdAt' => $order['created_at'],
        'confirmedAt' => $order['confirmed_at'] ?? null,
        'paidAt' => $order['paid_at'] ?? null,
        'dispatchedAt' => $order['dispatched_at'] ?? null,
        'deliveredAt' => $order['delivered_at'] ?? null,
        'items' => $items,
    ];
}

/**
 * The same order for someone who has only typed its number and a phone.
 *
 * Order numbers run 26400, 26401, 26402…, so anybody who knows a customer's
 * phone can find the number by trying. That pair therefore shows what is
 * needed to follow a parcel, and nothing that says who lives where.
 */
function trackOrderPublicDetail(array $order, array $items): array
{
    $detail = trackOrderDetail($order, $items);
    $ending = static fn (string $value, int $keep): string => $value === '' ? '' : '•••' . mb_substr($value, -$keep);

    return array_merge($detail, [
        // Enough for the customer to recognise their own order: "র••• উ•••".
        'customerName' => (string) preg_replace('/(\S)\S*/u', '$1•••', (string) $detail['customerName']),
        'customerEmail' => '',
        'address' => '',
        'deliveryArea' => '',
        'district' => '',
        'paymentPhone' => $ending($detail['paymentPhone'], 3),
        'paymentTxnId' => $ending($detail['paymentTxnId'], 4),
    ]);
}

/**
 * Columns trackOrderDetail() reads. Columns added after the first install are
 * selected only where this database already has them: naming a missing one
 * 500s the whole page (live, 2026-10-14, on delivery_area). trackOrderDetail()
 * defaults every optional field.
 */
function trackOrderColumns(PDO $pdo): string
{
    $columns = 'id, order_id, customer_name, customer_phone, district, address, subtotal,
        delivery, total, payment, status, tracking_number, courier_name, created_at';
    $existing = $pdo->query('SHOW COLUMNS FROM orders')->fetchAll(PDO::FETCH_COLUMN);
    foreach (['customer_email', 'delivery_area', 'delivery_zone', 'discount', 'coupon_code', 'payment_status',
              'payment_phone', 'payment_txn_id', 'confirmed_at', 'paid_at', 'dispatched_at', 'delivered_at'] as $optional) {
        if (in_array($optional, $existing, true)) {
            $columns .= ", $optional";
        }
    }
    return $columns;
}

/** Line items in the shape trackOrderDetail() expects. */
function trackOrderItems(PDO $pdo, int $orderRowId): array
{
    $stmt = $pdo->prepare("SELECT product_name, variant, quantity, price, total FROM order_items WHERE order_id = ?");
    $stmt->execute([$orderRowId]);
    return $stmt->fetchAll();
}

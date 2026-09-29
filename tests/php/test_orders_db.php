<?php
/**
 * §15 order management: fulfilment transitions, the three independent state
 * dimensions, Asia/Dhaka date ranges with half-open boundaries, whitelisted
 * sorting and full-result totals.
 */

require_once __DIR__ . '/../../public/api/utils/order_workflow.php';

$pdo = testDb();
if ($pdo === null) {
    T::group('orders/db: SKIPPED (no test database available)');
    return;
}

T::group('orders: stored statuses map onto fulfilment states');
T::same('received', fulfilmentState('pending'), 'pending is "received"');
T::same('dispatched', fulfilmentState('shipped'), 'the legacy "shipped" maps to dispatched');
T::same('processing', fulfilmentState('packing'), 'packing maps to processing');
T::same('received', fulfilmentState('something-unknown'), 'an unknown status degrades to received, never crashes');

T::group('orders: only legal fulfilment transitions are allowed');
T::same(true, fulfilmentCanTransition('pending', 'confirmed'), 'received -> confirmed');
T::same(true, fulfilmentCanTransition('confirmed', 'processing'), 'confirmed -> processing');
T::same(true, fulfilmentCanTransition('shipped', 'delivered'), 'dispatched -> delivered');
T::same(true, fulfilmentCanTransition('delivered', 'returned'), 'delivered -> returned');

// The moves that would corrupt the workflow.
T::same(false, fulfilmentCanTransition('pending', 'delivered'), 'received cannot jump straight to delivered');
T::same(false, fulfilmentCanTransition('pending', 'dispatched'), 'received cannot jump to dispatched');
T::same(false, fulfilmentCanTransition('delivered', 'processing'), 'delivered cannot go back to processing');
T::same(false, fulfilmentCanTransition('cancelled', 'confirmed'), 'a cancelled order is terminal');
T::same(false, fulfilmentCanTransition('returned', 'delivered'), 'a returned order is terminal');
T::same(false, fulfilmentCanTransition('delivered', 'cancelled'), 'a delivered order cannot be cancelled');

T::group('orders: normalising an already-normalised state is a no-op');
// Regression: fulfilmentState() is applied inside fulfilmentCanTransition(), so
// passing an already-normalised state must not fall through to the default.
// 'ready_to_ship' is the one state name that is not also a stored status, and
// it silently became 'received' — every ready_to_ship -> dispatched was refused.
foreach (['received', 'confirmed', 'processing', 'ready_to_ship', 'dispatched', 'delivered', 'cancelled', 'returned'] as $state) {
    T::same($state, fulfilmentState($state), "fulfilmentState('$state') is idempotent");
}
T::same(true, fulfilmentCanTransition('ready_to_ship', 'dispatched'),
    'ready_to_ship -> dispatched works when given the state name');
T::same(true, fulfilmentCanTransition('ready', 'dispatched'),
    'and when given the stored status');

T::group('orders: the full happy path walks end to end');
$state = 'pending';
foreach (['confirmed', 'processing', 'ready_to_ship', 'dispatched', 'delivered'] as $next) {
    T::same(true, fulfilmentCanTransition($state, $next), "$state -> $next is allowed");
    $state = $next;
}

T::group('orders: fulfilment writes back a status the existing queries understand');
T::same('pending', fulfilmentStatusValue('received'), 'received is stored as pending');
T::same('shipped', fulfilmentStatusValue('dispatched'), 'dispatched is stored as shipped');
T::same('delivered', fulfilmentStatusValue('delivered'), 'delivered round-trips');

T::group('orders: settlement is never implied by dispatch or delivery');
// There is deliberately no mapping from a fulfilment state to a settlement one.
T::same(null, fulfilmentTimestampColumn('received'), 'received stamps nothing');
T::same('dispatched_at', fulfilmentTimestampColumn('dispatched'), 'dispatch stamps dispatched_at');
T::same('delivered_at', fulfilmentTimestampColumn('delivered'), 'delivery stamps delivered_at');
foreach (['received', 'confirmed', 'processing', 'dispatched', 'delivered'] as $state) {
    T::same(false, fulfilmentTimestampColumn($state) === 'settled_at',
        "fulfilment state '$state' never stamps settled_at");
}
T::same(true, in_array('settled_to_merchant', SETTLEMENT_STATES, true), 'settlement has its own vocabulary');
T::same(true, in_array('collected_by_courier', SETTLEMENT_STATES, true),
    'courier collection is distinct from merchant settlement');

T::group('orders: sort fields are whitelisted, never interpolated from input');
T::same('created_at', orderSortColumn('created_at'), 'a known field passes through');
T::same('total', orderSortColumn('total'), 'total is sortable');
foreach (['id; DROP TABLE orders', '(SELECT 1)', 'password_hash', 'unknown_column', ''] as $evil) {
    T::same('created_at', orderSortColumn($evil), "a rejected sort field falls back safely: '$evil'");
}

T::group('orders: the date basis is whitelisted too');
T::same('created_at', orderDateColumn('placed'), 'placed uses created_at');
T::same('delivered_at', orderDateColumn('delivered'), 'delivered uses delivered_at');
T::same('settled_at', orderDateColumn('settled'), 'settled uses settled_at');
T::same('created_at', orderDateColumn('; DROP TABLE orders'), 'an injected basis falls back safely');

// ── Date ranges. This is where off-by-one errors live. ──────────────────────
T::group('orders: user-selected dates are inclusive, implemented half-open');

$tz = new DateTimeZone(ORDER_TZ);
$offset = dbClockOffset($pdo);

/** Convert a Dhaka wall-clock string to the database clock, as the code does. */
$toDb = static function (string $dhaka) use ($tz, $offset): string {
    return date('Y-m-d H:i:s', (new DateTimeImmutable($dhaka, $tz))->getTimestamp() + $offset);
};

$custom = orderDateRange($pdo, 'custom', '2026-03-01', '2026-03-05');
T::same($toDb('2026-03-01 00:00:00'), $custom['start'], 'the range starts at midnight Dhaka on the first day');
// The crucial one: an inclusive 5th means everything before the 6th.
T::same($toDb('2026-03-06 00:00:00'), $custom['end'], 'and ends at midnight Dhaka on the day AFTER the last');

T::group('orders: a single-day custom range still covers that whole day');
$oneDay = orderDateRange($pdo, 'custom', '2026-03-05', '2026-03-05');
T::same($toDb('2026-03-05 00:00:00'), $oneDay['start'], 'starts at the start of the day');
T::same($toDb('2026-03-06 00:00:00'), $oneDay['end'], 'ends at the start of the next day');

T::group('orders: month and year boundaries are handled');
$feb = orderDateRange($pdo, 'custom', '2026-02-01', '2026-02-28');
T::same($toDb('2026-03-01 00:00:00'), $feb['end'], 'a 28-day February ends at 1 March');
$leap = orderDateRange($pdo, 'custom', '2024-02-01', '2024-02-29');
T::same($toDb('2024-03-01 00:00:00'), $leap['end'], 'a leap-year February ends at 1 March');
$yearEnd = orderDateRange($pdo, 'custom', '2026-12-30', '2026-12-31');
T::same($toDb('2027-01-01 00:00:00'), $yearEnd['end'], 'a year boundary rolls into January');

T::group('orders: malformed or reversed custom ranges select everything rather than nothing');
foreach ([['', ''], ['not-a-date', '2026-01-01'], ['2026-01-05', '2026-01-01'], ['2026-13-99', '2026-14-99']] as [$from, $to]) {
    $bad = orderDateRange($pdo, 'custom', $from, $to);
    T::same('all', $bad['label'], "a malformed range is refused: '$from'..'$to'");
    T::same('', $bad['start'], 'and applies no date filter at all');
}

T::group('orders: named presets produce whole Dhaka days');
foreach (['today', 'yesterday', 'last7', 'last30', 'this_month', 'prev_month'] as $preset) {
    $r = orderDateRange($pdo, $preset);
    T::same($preset, $r['label'], "preset '$preset' is recognised");
    T::same(true, $r['start'] !== '' && $r['end'] !== '', "preset '$preset' produces a range");
    T::same(true, strtotime($r['end']) > strtotime($r['start']), "preset '$preset' ends after it starts");
    // Every boundary must land on a Dhaka midnight.
    $startDhaka = (new DateTimeImmutable('@' . (strtotime($r['start']) - $offset)))->setTimezone($tz);
    T::same('00:00:00', $startDhaka->format('H:i:s'), "preset '$preset' starts at Dhaka midnight");
}

T::group('orders: today and yesterday are adjacent and do not overlap');
$today = orderDateRange($pdo, 'today');
$yesterday = orderDateRange($pdo, 'yesterday');
T::same($today['start'], $yesterday['end'], "yesterday ends exactly where today begins — no gap, no overlap");

T::group('orders: last7 covers seven whole days including today');
$last7 = orderDateRange($pdo, 'last7');
$days = (strtotime($last7['end']) - strtotime($last7['start'])) / 86400;
T::same(7, (int) round($days), 'last7 spans exactly seven days');
$last30 = orderDateRange($pdo, 'last30');
T::same(30, (int) round((strtotime($last30['end']) - strtotime($last30['start'])) / 86400), 'last30 spans thirty days');

T::group('orders: an unknown preset applies no filter');
$none = orderDateRange($pdo, 'whatever');
T::same('all', $none['label'], 'an unknown preset selects everything');
T::same('', $none['start'], 'with no boundary');

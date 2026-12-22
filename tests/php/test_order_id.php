<?php
require_once __DIR__ . '/../../public/api/utils/order_pricing.php';

T::group('order number: sequential from 26400, unique, never reused');
$pdo = new PDO('sqlite::memory:');
$pdo->exec('CREATE TABLE orders (order_id TEXT)');
$pdo->exec('CREATE TABLE site_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT)');
// Legacy IM ids do not disturb the sequence.
$pdo->exec("INSERT INTO orders (order_id) VALUES ('IMNKYD6K')");
T::same('26400', generateUniqueOrderId($pdo), 'first new order is 26400');
$pdo->exec("INSERT INTO orders (order_id) VALUES ('26400')");
T::same('26401', generateUniqueOrderId($pdo), 'next order increments');
$pdo->exec("INSERT INTO orders (order_id) VALUES ('26401')");
// Counter behind existing numeric orders (restore/manual edit): jump past.
$pdo->exec("INSERT INTO orders (order_id) VALUES ('26500')");
T::same('26501', generateUniqueOrderId($pdo), 'jumps past highest existing number');
// Rolled-back allocation returns its number (callers allocate in-transaction).
$pdo->beginTransaction();
$burned = generateUniqueOrderId($pdo);
$pdo->rollBack();
T::same($burned, generateUniqueOrderId($pdo), 'rollback does not burn a number');

T::group('delivery zone: the thana decides, a dearer customer pick is honoured, a cheaper one never');
T::same('sub_dhaka', resolveDeliveryZone('savar-dhaka', 'ঢাকা', 'inside_dhaka'), 'Savar picked as the city is still charged as the sub-area');
T::same('sub_dhaka', resolveDeliveryZone('ঢাকা', 'ঢাকা', 'sub_dhaka'), 'a Dhaka customer who picks the sub-area is charged it');
T::same('inside_dhaka', resolveDeliveryZone('ঢাকা', 'ঢাকা', 'inside_dhaka'), 'a Dhaka customer who picks the city is charged the city');
T::same('outside_dhaka', resolveDeliveryZone('গাজীপুর', 'গাজীপুর', 'sub_dhaka'), 'a sub-area pick cannot buy a cheaper rate outside Dhaka district');
T::same('inside_dhaka', resolveDeliveryZone('ঢাকা', 'ঢাকা', 'made_up'), 'an unknown pick is ignored');
T::same('outside_dhaka', resolveDeliveryZone('dhanmondi-dhaka', 'ঢাকা', 'outside_dhaka'), 'Dhanmondi picked as outside is charged outside');
T::same('inside_dhaka', resolveDeliveryZone('dhanmondi-dhaka', 'ঢাকা', 'inside_dhaka'), 'Dhanmondi as matched is inside');
T::same('inside_dhaka', resolveDeliveryZone('Some new place', 'ঢাকা', 'inside_dhaka'), 'a typed place in Dhaka district falls back to the district');
T::same('outside_dhaka', resolveDeliveryZone('Some new place', 'গাজীপুর', 'inside_dhaka'), 'a typed place outside Dhaka district cannot buy the city rate');
T::same('inside_dhaka', resolveDeliveryZone('dhanmondi-dhaka', 'ঢাকা'), 'an old client that sends no zone is priced as before');
$zoneIds = ['inside_dhaka' => [], 'sub_dhaka' => [], 'outside_dhaka' => []];
foreach (array_keys(areasMap()) as $id) {
    $zoneIds[areaZone($id)][] = $id;
}
sort($zoneIds['sub_dhaka']);
T::same(['ashulia-dhaka', 'dhamrai-dhaka', 'dohar-dhaka', 'keraniganj-dhaka', 'nawabganj-dhaka', 'savar-dhaka'], $zoneIds['sub_dhaka'], 'the sub-area is these six places and no other');
T::ok(count(preg_grep('/-dhaka$/', $zoneIds['outside_dhaka'])) === 0 && in_array('tongi-gazipur', $zoneIds['outside_dhaka'], true), 'nothing in Dhaka district is outside Dhaka; Tongi is');
T::same('outside_dhaka', areaZone('not-a-real-thana'), 'an unknown place is charged the highest rate');

<?php
require_once __DIR__ . '/../../public/api/utils/order_pricing.php';

T::group('order id: short, readable and unique');
$pdo = new PDO('sqlite::memory:');
$pdo->exec('CREATE TABLE orders (order_id TEXT)');
$seen = [];
for ($i = 0; $i < 200; $i++) {
    $id = generateUniqueOrderId($pdo);
    $seen[$id] = true;
    $pdo->prepare('INSERT INTO orders (order_id) VALUES (?)')->execute([$id]);
}
T::same(200, count($seen), '200 ids are all different');
T::same(1, preg_match('/^IM[2-9A-HJKMNP-Z]{6}$/', $id), "IM + 6 unambiguous characters ($id)");

T::group('delivery zone: the thana decides, a dearer customer pick is honoured, a cheaper one never');
T::same('outside_dhaka', resolveDeliveryZone('savar-dhaka', 'ঢাকা', 'inside_dhaka'), 'Savar picked as inside is still charged outside');
T::same('outside_dhaka', resolveDeliveryZone('dhanmondi-dhaka', 'ঢাকা', 'outside_dhaka'), 'Dhanmondi picked as outside is charged outside');
T::same('inside_dhaka', resolveDeliveryZone('dhanmondi-dhaka', 'ঢাকা', 'inside_dhaka'), 'Dhanmondi as matched is inside');
T::same('inside_dhaka', resolveDeliveryZone('Some new place', 'ঢাকা', 'inside_dhaka'), 'a typed place in Dhaka district falls back to the district');
T::same('outside_dhaka', resolveDeliveryZone('Some new place', 'গাজীপুর', 'inside_dhaka'), 'a typed place outside Dhaka district cannot buy the city rate');
T::same('inside_dhaka', resolveDeliveryZone('dhanmondi-dhaka', 'ঢাকা'), 'an old client that sends no zone is priced as before');

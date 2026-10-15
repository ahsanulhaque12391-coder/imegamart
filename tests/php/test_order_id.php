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

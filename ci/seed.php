<?php
// Made-up shop data for the copy of the shop on this machine.
$root = new PDO('mysql:host=127.0.0.1;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$root->exec('DROP DATABASE IF EXISTS imegamart_local');
$root->exec('CREATE DATABASE imegamart_local CHARACTER SET utf8mb4');
require '/tmp/site/public_html/api/config.php';
require '/tmp/site/public_html/api/utils/schema_health.php';
$pdo = getDB();
$repair = schemaRepair($pdo);
echo 'schema errors ', json_encode($repair['errors']), ', tables ', $repair['health']['summary']['presentTables'], PHP_EOL;

$admin = $pdo->prepare('INSERT INTO admin_users (id, email, password_hash, name, is_active) VALUES (?, ?, ?, ?, 1)');
$role = $pdo->prepare('INSERT INTO admin_user_roles (user_id, role) VALUES (?, ?)');
foreach ([[1, 'owner@example.test', 'Owner', 'admin'], [2, 'mod@example.test', 'Moderator', 'moderator']] as [$id, $email, $name, $as]) {
    $admin->execute([$id, $email, password_hash(bin2hex(random_bytes(12)), PASSWORD_BCRYPT), $name]);
    $role->execute([$id, $as]);
}
$category = $pdo->prepare('INSERT INTO categories (id, name, slug, parent_id, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
foreach ([[1, 'Baby Walker', 'baby-walker', null, 1, 1], [2, 'Toys', 'toys', null, 1, 2], [3, 'Kids&#39; Games &amp; Puzzles', 'kids-games', 2, 1, 3], [4, 'Old Stock', 'old-stock', null, 0, 4]] as $row) {
    $category->execute($row);
}
$setting = $pdo->prepare('INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
$setting->execute(['delivery_charges', json_encode(['insideDhaka' => 60, 'outsideDhaka' => 130, 'suburbDhaka' => 100, 'freeDeliveryMinAmount' => 3000])]);

$setting->execute(['site_branding', json_encode(['siteName' => 'I Mega Mart', 'whatsappEnabled' => true, 'payment' => ['bkashNumber' => '01555000000', 'nagadNumber' => '', 'rocketNumber' => '', 'upayNumber' => '',
    'bkashChargePercent' => 0, 'nagadChargeFlat' => 0, 'rocketChargePercent' => 0, 'upayChargePercent' => 0]])]);
$setting->execute(['contact_info', json_encode(['phone' => '01555-000000', 'email' => 'shop@example.test', 'address' => 'Dhaka', 'whatsapp' => '8801555000000'])]);

$product = $pdo->prepare('INSERT INTO products (id, name, slug, short_description, description, price, original_price, images, category, category_slug, category_id, stock, sku, variants)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
$colours = json_encode([['type' => 'color', 'value' => 'Red', 'stock' => 4], ['type' => 'color', 'value' => 'Blue', 'stock' => 5]]);
foreach ([
    [101, 'Step First Walker – Moon Light', 'step-first-walker-moon-light', 2550, 2950, '20260930_074458_9e2b337e.png', 1, 9, $colours],
    [102, 'Table Ball – Happy Winner', 'table-ball-happy-winner', 1080, null, '20260930_074521_221d2daf.png', 3, 50, null],
    [103, 'Musical Bouncer', 'musical-bouncer', 3200, null, '20260930_074546_d88b3b6a.png', 2, 9, null],
    [104, 'LED Desk Lamp', 'led-desk-lamp', 1150, null, '20260930_074521_6cd3bd5a.png', 2, 50, null],
] as [$id, $name, $slug, $price, $was, $photo, $cat, $stock, $variants]) {
    [$catName, $catSlug] = $pdo->query("SELECT name, slug FROM categories WHERE id = $cat")->fetch(PDO::FETCH_NUM);
    $product->execute([$id, $name, $slug, "$name for the local test shop.", 'Local test product', $price, $was, json_encode(["/uploads/products/$photo"]), $catName, $catSlug, $cat, $stock, "T-$id", $variants]);
}
echo 'seeded', PHP_EOL;

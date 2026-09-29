<?php
/**
 * Checkout lines are authoritative: the client may say only which catalogue
 * product, which option and how many. Existence, orderability, the option,
 * stock, name and price come from the catalogue under a row lock.
 */

require_once __DIR__ . '/../../public/api/utils/order_lines.php';

T::group('order lines: client prices, names and totals are dropped');
$r = orderNormalizeLines([[
    'productId' => '102', 'quantity' => 2, 'variant' => ' L / Red ',
    'price' => 1, 'productName' => 'FORGED iPhone', 'total' => 1, 'subtotal' => 1,
]]);
T::same(true, $r['ok'], 'a well-formed line is accepted');
T::same([['productId' => 102, 'quantity' => 2, 'variant' => 'L / Red']], $r['lines'], 'only product, quantity and option survive');

T::group('order lines: malformed lines are refused before any database work');
foreach ([
    'no lines' => [],
    'an object, not a list' => ['a' => ['productId' => 1]],
    'no productId' => [['quantity' => 1]],
    'productId 0' => [['productId' => 0]],
    'negative productId' => [['productId' => -5]],
    'productId text' => [['productId' => 'abc']],
    'productId float' => [['productId' => 1.5]],
    'fractional quantity' => [['productId' => 1, 'quantity' => 2.5]],
    'zero quantity' => [['productId' => 1, 'quantity' => 0]],
    'negative quantity' => [['productId' => 1, 'quantity' => -3]],
    'quantity above the limit' => [['productId' => 1, 'quantity' => 101]],
    'exponent quantity' => [['productId' => 1, 'quantity' => '1e3']],
    'boolean quantity' => [['productId' => 1, 'quantity' => true]],
    'option as an array' => [['productId' => 1, 'variant' => ['x']]],
    'line that is not an object' => ['nonsense'],
    'too many lines' => array_fill(0, 51, ['productId' => 1, 'quantity' => 1]),
] as $label => $items) {
    $res = orderNormalizeLines($items);
    T::same(false, $res['ok'], "refused: $label");
    T::same(1, preg_match('/[\x{0980}-\x{09FF}]/u', $res['error']), "with a Bangla message: $label");
}
T::same(true, orderNormalizeLines([['productId' => 1, 'quantity' => 100]])['ok'], 'the limit itself (100) is allowed');

T::group('order lines: option labels match what the storefront sends');
T::same('L / Red', orderVariantLabel(['size' => 'L', 'color' => 'Red']), 'size and colour');
T::same('Red', orderVariantLabel(['color' => 'Red']), 'colour only');
T::same('', orderVariantLabel(['colorHex' => '#fff']), 'a variant with no label');

$pdo = testDb();
if ($pdo === null) {
    T::group('order lines/db: SKIPPED (no test database available)');
    return;
}

testResetSchema($pdo);
$pdo->exec('ALTER TABLE products ADD COLUMN variants JSON DEFAULT NULL');
$ins = $pdo->prepare('INSERT INTO products (id, name, price, stock, variants) VALUES (?, ?, ?, ?, ?)');
$ins->execute([1, 'Rahim &amp; Sons Lamp', 500, 5, null]);
$ins->execute([2, 'Cotton Shirt', 800, 10, json_encode([
    ['id' => 'a', 'size' => 'M', 'color' => 'Blue', 'stock' => 3],
    ['id' => 'b', 'size' => 'L', 'stock' => 0],
])]);
$ins->execute([3, 'Unpriced', 0, 5, null]);

$price = static function (array $items) use ($pdo) {
    $pdo->beginTransaction();
    try {
        return orderPriceLines($pdo, orderNormalizeLines($items)['lines']);
    } finally {
        $pdo->rollBack();
    }
};

T::group('order lines/db: name and price come from the catalogue');
$priced = $price([['productId' => 1, 'quantity' => 2], ['productId' => 2, 'quantity' => 1, 'variant' => 'M / Blue']]);
T::same(1800.0, $priced['subtotal'], 'subtotal is catalogue price × quantity');
T::same('Rahim & Sons Lamp', $priced['lines'][0]['name'], 'the stored name is decoded, never the client’s');
T::same(500.0, $priced['lines'][0]['price'], 'the catalogue price');
T::same('M / Blue', $priced['lines'][1]['variant'], 'the matched option');
T::same(null, $priced['lines'][0]['variant'], 'a product without options stores none');

T::group('order lines/db: things that cannot be ordered are refused, with nothing written');
foreach ([
    'a product that does not exist' => [['productId' => 999]],
    'more than the stock' => [['productId' => 1, 'quantity' => 6]],
    'two lines that together exceed the stock' => [['productId' => 1, 'quantity' => 3], ['productId' => 1, 'quantity' => 3]],
    'an option the product does not have' => [['productId' => 2, 'variant' => 'XL / Green']],
    'an option that is out of stock' => [['productId' => 2, 'variant' => 'L']],
    'an option on a product without options' => [['productId' => 1, 'variant' => 'M']],
    'no option for a product that needs one' => [['productId' => 2]],
    'a product with no price' => [['productId' => 3]],
] as $label => $items) {
    $thrown = null;
    try {
        $price($items);
    } catch (OrderLineException $e) {
        $thrown = $e->getMessage();
    }
    T::same(true, $thrown !== null, "refused: $label");
    T::same(1, preg_match('/[\x{0980}-\x{09FF}]/u', (string) $thrown), "with a Bangla message: $label");
}
T::same(5, (int) $pdo->query('SELECT stock FROM products WHERE id = 1')->fetchColumn(), 'stock is untouched by the refusals');

<?php
/**
 * Stock follows the order (utils/order_stock.php) on a throwaway database with
 * the full schema: product and colour counts move together, everything comes
 * back once and only once, and a pre-order never creates stock.
 */
require_once __DIR__ . '/../../public/api/utils/logger.php';
require_once __DIR__ . '/../../public/api/utils/schema_health.php';
require_once __DIR__ . '/../../public/api/utils/order_change.php';
require_once __DIR__ . '/../../public/api/utils/bkash_binding.php';
if (!function_exists('sanitize')) {
    // config.php's sanitize(); config.php itself sends headers.
    function sanitize(string $value, int $maxLen = 500): string
    {
        return mb_substr(htmlspecialchars(strip_tags(trim($value)), ENT_QUOTES | ENT_HTML5, 'UTF-8'), 0, $maxLen);
    }
}

$osPdo = (static function (): ?PDO {
    $host = getenv('TEST_DB_HOST') ?: '127.0.0.1';
    $user = getenv('TEST_DB_USER') ?: 'root';
    $pass = getenv('TEST_DB_PASS') ?: '';
    $options = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false];
    try {
        $root = new PDO("mysql:host=$host;charset=utf8mb4", $user, $pass, $options);
        $root->exec('DROP DATABASE IF EXISTS imegamart_stock_test');
        $root->exec('CREATE DATABASE imegamart_stock_test CHARACTER SET utf8mb4');
        return new PDO("mysql:host=$host;dbname=imegamart_stock_test;charset=utf8mb4", $user, $pass, $options);
    } catch (PDOException $e) {
        return null;
    }
})();
if ($osPdo === null) {
    T::group('stock: SKIPPED (no local MySQL)');
    return;
}
schemaRepair($osPdo);

$osVariants = '[{"size":"","color":"লাল","stock":4,"image":"/r.webp","extra":{}},{"size":"M","color":"Blue","stock":"5"},{"color":"Green"}]';
$osPdo->prepare("INSERT INTO products (id, name, slug, price, stock, variants, allow_preorder) VALUES
    (1, 'Walker', 'walker', 1000, 9, ?, 0), (2, 'Bouncer', 'bouncer', 500, 3, NULL, 0), (3, 'Swing', 'swing', 700, 0, NULL, 1)")->execute([$osVariants]);
$osStock = static fn (int $id): int => (int) $osPdo->query("SELECT stock FROM products WHERE id = $id")->fetchColumn();
$osColour = static function (string $label) use ($osPdo) {
    foreach (json_decode((string) $osPdo->query('SELECT variants FROM products WHERE id = 1')->fetchColumn(), true) as $v) {
        if (orderVariantLabel($v) === $label) {
            return $v['stock'] ?? null;
        }
    }
    return 'gone';
};
$osSeq = 0;
/** Place an order the way checkout does: price the lines, take the stock, write the items. */
$osPlace = static function (array $items, string $status = 'pending', string $payment = 'cod') use ($osPdo, &$osSeq): string {
    $orderId = (string) (90000 + ++$osSeq);
    $osPdo->beginTransaction();
    try {
        $osPdo->prepare("INSERT INTO orders (order_id, customer_name, customer_phone, district, address, subtotal, total, payment, status) VALUES (?, 'x', '01700000000', 'x', 'x', 1, 1, ?, ?)")
            ->execute([$orderId, $payment, $status]);
        $rowId = (int) $osPdo->lastInsertId();
        foreach (orderPriceLines($osPdo, orderNormalizeLines($items)['lines'])['lines'] as $line) {
            $osPdo->prepare('INSERT INTO order_items (order_id, product_id, product_name, variant, quantity, price, total, stock_taken) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$rowId, $line['productId'], $line['name'], $line['variant'], $line['quantity'], $line['price'], $line['price'], orderStockTake($osPdo, $line)]);
        }
        $osPdo->commit();
    } catch (Throwable $e) {
        $osPdo->rollBack();
        throw $e;
    }
    return $orderId;
};
$osMove = static function (string $orderId, string ...$states) use ($osPdo): string {
    foreach ($states as $to) {
        $osPdo->beginTransaction();
        $r = orderApplyChange($osPdo, 1, 'staff', 'admin', ['orderId' => $orderId, 'dimension' => 'fulfilment', 'to' => $to]);
        $r['ok'] ? $osPdo->commit() : $osPdo->rollBack();
        if (!$r['ok']) {
            return $r['error'];
        }
    }
    return '';
};

T::group('stock: an order takes the product and the chosen colour');
$osA = $osPlace([['productId' => 1, 'quantity' => 3, 'variant' => 'লাল'], ['productId' => 2, 'quantity' => 1]]);
T::same([6, 1, '5', 2], [$osStock(1), $osColour('লাল'), $osColour('M / Blue'), $osStock(2)], 'both counts go down, the other colour stays');
T::same(1, preg_match('/"extra":\{\}/', (string) $osPdo->query('SELECT variants FROM products WHERE id = 1')->fetchColumn()), 'whatever else is saved with a colour is untouched');
foreach ([['more of a colour than there is', [['productId' => 1, 'quantity' => 2, 'variant' => 'লাল']]],
          ['the same colour on two lines', [['productId' => 1, 'quantity' => 1, 'variant' => 'লাল'], ['productId' => 1, 'quantity' => 1, 'variant' => 'লাল']]]] as [$osName, $osItems]) {
    $osRefused = false;
    try {
        $osPlace($osItems);
    } catch (OrderLineException $e) {
        $osRefused = true;
    }
    T::ok($osRefused && $osStock(1) === 6 && $osColour('লাল') === 1, "$osName is refused and takes nothing");
}

T::group('stock: cancelling gives everything back, once');
T::same('', $osMove($osA, 'confirmed', 'cancelled'), 'a confirmed order is cancelled');
T::same([9, 4, 3], [$osStock(1), $osColour('লাল'), $osStock(2)], 'product and colour are as before the order');
$osNote = $osPdo->query("SELECT reason FROM order_timeline WHERE order_id = '$osA' AND dimension = 'stock'")->fetchAll(PDO::FETCH_COLUMN);
T::same(['Walker (লাল) +3, Bouncer +1'], $osNote, 'the history says what came back');
T::ok($osMove($osA, 'cancelled') !== '' && $osStock(1) === 9, 'it cannot be cancelled a second time');
$osPdo->beginTransaction();
T::same('', orderStockGiveBack($osPdo, (int) $osPdo->query("SELECT id FROM orders WHERE order_id = '$osA'")->fetchColumn()), 'and any other path finds nothing left to return');
$osPdo->commit();

T::group('stock: a returned parcel comes back, a delivered one does not');
$osB = $osPlace([['productId' => 2, 'quantity' => 2]]);
$osMove($osB, 'confirmed', 'processing', 'ready_to_ship', 'dispatched');
T::same(1, $osStock(2), 'on its way: still taken');
$osMove($osB, 'returned');
T::same(3, $osStock(2), 'refused at the door: back in stock');
$osC = $osPlace([['productId' => 2, 'quantity' => 1]]);
$osMove($osC, 'confirmed', 'processing', 'ready_to_ship', 'dispatched', 'delivered');
T::same(2, $osStock(2), 'delivered: sold');

T::group('stock: a pre-order never creates stock');
$osD = $osPlace([['productId' => 3, 'quantity' => 2]]);
$osMove($osD, 'cancelled');
T::same(0, $osStock(3), 'cancelling it leaves the product at zero');

T::group('stock: orders from before this change');
$osE = $osPlace([['productId' => 2, 'quantity' => 1]]);
$osPdo->exec('UPDATE order_items SET stock_taken = NULL ORDER BY id DESC LIMIT 1');
$osMove($osE, 'cancelled');
T::same(2, $osStock(2), 'count as holding what they ordered');

T::group('stock: an abandoned bKash payment');
$osF = $osPlace([['productId' => 1, 'quantity' => 1, 'variant' => 'M / Blue']], 'pending', 'bkash');
bkashTransactionsSchema($osPdo);
$osPdo->prepare("INSERT INTO payment_transactions (order_id, payment_method, payment_id, amount, status) VALUES (?, 'bkash', 'PAY1', 1, 'initiated')")->execute([$osF]);
T::same([8, 4], [$osStock(1), $osColour('M / Blue')], 'the order holds its stock');
bkashAbandon($osPdo, 'PAY1', 'cancelled');
bkashAbandon($osPdo, 'PAY1', 'cancelled');
T::same([9, 5], [$osStock(1), $osColour('M / Blue')], 'cancelling the payment returns product and colour, even when bKash reports it twice');

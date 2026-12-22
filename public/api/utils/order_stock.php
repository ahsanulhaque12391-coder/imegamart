<?php
/**
 * Stock follows the order: taken when it is placed, given back once when it is
 * cancelled, returned, or deleted while the goods are still in the shop. Used
 * by checkout, review approval, staff changes, the Telegram buttons and bKash.
 *
 * order_items.stock_taken is what a line still holds: its quantity once the
 * order is placed, 0 for a pre-order line, and 0 again after giving back — so
 * no path can return the same units twice. NULL is an order from before this
 * column (Dec 2026); it counts as holding its whole quantity.
 *
 * Every function runs inside the caller's transaction.
 */
require_once __DIR__ . '/order_lines.php';

/** Fulfilment states in which the goods have not left the shop yet. */
const ORDER_STOCK_IN_SHOP = ['received', 'confirmed', 'processing', 'ready_to_ship'];

/**
 * Add $delta units to a product, and to the ordered size/colour when that one
 * has a count of its own. Changes nothing and answers false when the product is
 * gone or either count would drop below zero.
 */
function orderStockMove(PDO $pdo, int $productId, ?string $variant, int $delta): bool
{
    $stmt = $pdo->prepare('SELECT * FROM products WHERE id = ? FOR UPDATE'); // variants is optional, as in orderPriceLines()
    $stmt->execute([$productId]);
    $product = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$product || (int) $product['stock'] + $delta < 0) {
        return false;
    }

    // Decoded as objects, so whatever else the admin saved goes back unchanged.
    $variants = $variant !== null ? json_decode((string) ($product['variants'] ?? '')) : null;
    $counted = false;
    foreach (is_array($variants) ? $variants : [] as $option) {
        if (is_object($option) && orderVariantLabel((array) $option) === $variant) {
            if (isset($option->stock) && is_numeric($option->stock)) {
                $option->stock = (int) $option->stock + $delta;
                $counted = true;
                if ($option->stock < 0) {
                    return false;
                }
            }
            break;
        }
    }

    $pdo->prepare('UPDATE products SET stock = stock + ?' . ($counted ? ', variants = ?' : '') . ' WHERE id = ?')
        ->execute(array_merge([$delta], $counted ? [json_encode($variants, JSON_UNESCAPED_UNICODE)] : [], [$productId]));
    return true;
}

/**
 * Take one line from orderPriceLines() out of stock.
 *
 * @return int the units taken, for order_items.stock_taken. A pre-order line
 *             takes none: its product has nothing on the shelf, and the order
 *             itself is the backlog.
 */
function orderStockTake(PDO $pdo, array $line): int
{
    if (!empty($line['preorder'])) {
        return 0;
    }
    if (!orderStockMove($pdo, $line['productId'], $line['variant'], -$line['quantity'])) {
        throw new OrderLineException(sprintf('Not enough stock for “%s”. Lower the quantity and try again.', $line['name']));
    }
    return $line['quantity'];
}

/**
 * Give back everything an order still holds.
 *
 * @return string what went back, for the order's history ("Moon Light (Red) +1"); '' when nothing did
 */
function orderStockGiveBack(PDO $pdo, int $orderRowId): string
{
    // SELECT * works on a database that does not have stock_taken yet.
    $stmt = $pdo->prepare('SELECT * FROM order_items WHERE order_id = ? FOR UPDATE');
    $stmt->execute([$orderRowId]);
    $returned = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $item) {
        $held = (int) ($item['stock_taken'] ?? $item['quantity']);
        if ($held <= 0 || !$item['product_id'] || !orderStockMove($pdo, (int) $item['product_id'], $item['variant'], $held)) {
            continue;
        }
        if (array_key_exists('stock_taken', $item)) {
            $pdo->prepare('UPDATE order_items SET stock_taken = 0 WHERE id = ?')->execute([$item['id']]);
        }
        $returned[] = $item['product_name'] . ($item['variant'] ? " ({$item['variant']})" : '') . " +$held";
    }
    if ($returned !== [] && function_exists('cacheInvalidate')) {
        cacheInvalidate('products:');
    }
    return implode(', ', $returned);
}

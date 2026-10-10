<?php
/**
 * Authoritative order lines, shared by checkout (orders.php) and review
 * approval (admin/order-guard.php).
 *
 * The client may say only WHICH catalogue product, WHICH option and HOW MANY.
 * Whether the product exists and can be ordered, whether the option is one it
 * really has, its name and its price all come from the products table, read
 * under a row lock inside the order transaction. Anything else the client sent
 * (price, name, subtotal, total) is ignored.
 */

const ORDER_MAX_LINES = 50;
const ORDER_MAX_QTY_PER_LINE = 100;
const ORDER_MSG_PRODUCT_MISSING = 'অর্ডারের একটি পণ্য খুঁজে পাওয়া যায়নি। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।';

/** A checkout problem the customer can act on; its message is safe to show. */
class OrderLineException extends RuntimeException
{
}

/** An integer, or a string of digits. Anything else (2.5, "1e3", true, "") is null. */
function orderStrictInt($value): ?int
{
    if (is_int($value)) {
        return $value;
    }
    if (is_string($value) && preg_match('/^\d{1,9}$/', $value)) {
        return (int) $value;
    }
    return null;
}

/**
 * Structural validation, before any database work. Client prices, names and
 * totals are dropped here and never read again.
 *
 * @return array{ok:bool, lines:array<int, array{productId:int, quantity:int, variant:string}>, error:string}
 */
function orderNormalizeLines($items): array
{
    $fail = static function (string $message): array {
        return ['ok' => false, 'lines' => [], 'error' => $message];
    };
    if (!is_array($items) || $items === [] || array_values($items) !== $items) {
        return $fail('অর্ডারে অন্তত একটি পণ্য থাকতে হবে।');
    }
    if (count($items) > ORDER_MAX_LINES) {
        return $fail('একটি অর্ডারে সর্বোচ্চ ৫০টি আলাদা পণ্য রাখা যায়।');
    }

    $lines = [];
    foreach ($items as $item) {
        if (!is_array($item)) {
            return $fail(ORDER_MSG_PRODUCT_MISSING);
        }
        $productId = orderStrictInt($item['productId'] ?? null);
        if ($productId === null || $productId <= 0) {
            return $fail(ORDER_MSG_PRODUCT_MISSING);
        }
        $quantity = orderStrictInt($item['quantity'] ?? 1);
        if ($quantity === null || $quantity < 1 || $quantity > ORDER_MAX_QTY_PER_LINE) {
            return $fail('পণ্যের পরিমাণ ১ থেকে ১০০-এর মধ্যে একটি পূর্ণ সংখ্যা হতে হবে।');
        }
        $variant = $item['variant'] ?? '';
        if ($variant === null) {
            $variant = '';
        }
        if (!is_string($variant) || mb_strlen($variant) > 120) {
            return $fail('পণ্যের অপশনটি সঠিক নয়। অপশন আবার বেছে নিন।');
        }
        $lines[] = ['productId' => $productId, 'quantity' => $quantity, 'variant' => trim($variant)];
    }
    return ['ok' => true, 'lines' => $lines, 'error' => ''];
}

/** The label the storefront sends for a variant: "size / colour", either part optional. */
function orderVariantLabel(array $variant): string
{
    $parts = [];
    foreach (['size', 'color'] as $key) {
        $value = is_scalar($variant[$key] ?? null) ? trim((string) $variant[$key]) : '';
        if ($value !== '') {
            $parts[] = $value;
        }
    }
    return implode(' / ', $parts);
}

/**
 * Price normalized lines inside the caller's transaction. Rows are locked
 * FOR UPDATE, so stock cannot change between this check and the deduction.
 *
 * @return array{lines: array<int, array{productId:int, name:string, price:float, quantity:int, variant:?string}>, subtotal: float}
 * @throws OrderLineException with a message that can be shown to the customer
 */
function orderPriceLines(PDO $pdo, array $lines): array
{
    // SELECT * so this works whether or not the optional columns exist.
    $stmt = $pdo->prepare('SELECT * FROM products WHERE id = ? FOR UPDATE');
    $out = [];
    $subtotal = 0.0;
    $wanted = [];

    foreach ($lines as $line) {
        $stmt->execute([$line['productId']]);
        $product = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$product) {
            throw new OrderLineException('অর্ডারের একটি পণ্য আর পাওয়া যাচ্ছে না। কার্ট আপডেট করে আবার চেষ্টা করুন।');
        }
        // The catalogue stores sanitize()d text; callers re-sanitize on insert.
        $name = html_entity_decode((string) $product['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $price = round((float) $product['price'], 2);
        if ($price <= 0) {
            throw new OrderLineException(sprintf('“%s” এখন অর্ডার করা যাচ্ছে না।', $name));
        }

        // Two lines for the same product share its stock. A product the shop
        // has opened for pre-order is exempt: being out of stock is the whole
        // point, and the storefront has already said so on the product page.
        $preorder = !empty($product['allow_preorder']);
        $wanted[$product['id']] = ($wanted[$product['id']] ?? 0) + $line['quantity'];
        if (!$preorder && (int) $product['stock'] < $wanted[$product['id']]) {
            throw new OrderLineException(sprintf('“%s” পর্যাপ্ত স্টকে নেই। পরিমাণ কমিয়ে আবার চেষ্টা করুন।', $name));
        }

        $variants = json_decode((string) ($product['variants'] ?? ''), true);
        $labelled = [];
        if (is_array($variants)) {
            foreach ($variants as $variant) {
                if (is_array($variant) && orderVariantLabel($variant) !== '') {
                    $labelled[] = $variant;
                }
            }
        }

        $label = null;
        if ($labelled !== []) {
            $match = null;
            foreach ($labelled as $variant) {
                if (orderVariantLabel($variant) === $line['variant']) {
                    $match = $variant;
                    break;
                }
            }
            if ($match === null) {
                throw new OrderLineException(sprintf('“%s”-এর বেছে নেওয়া অপশনটি পাওয়া যাচ্ছে না। অপশন আবার বেছে নিন।', $name));
            }
            if (isset($match['stock']) && is_numeric($match['stock']) && (int) $match['stock'] < $line['quantity']) {
                throw new OrderLineException(sprintf('“%s”-এর এই অপশনটি পর্যাপ্ত স্টকে নেই।', $name));
            }
            $label = orderVariantLabel($match);
        } elseif ($line['variant'] !== '') {
            throw new OrderLineException(sprintf('“%s”-এর কোনো অপশন নেই। কার্ট আপডেট করে আবার চেষ্টা করুন।', $name));
        }

        // What the shop paid. NULL stays NULL: an unpriced item must report as
        // "cost unknown", never as free, or its whole sale reads as profit.
        $cost = array_key_exists('cost_price', $product) && $product['cost_price'] !== null
            ? round((float) $product['cost_price'], 2)
            : null;

        $out[] = [
            'productId' => (int) $product['id'],
            'name' => $name,
            'price' => $price,
            'costPrice' => $cost,
            'quantity' => $line['quantity'],
            'variant' => $label,
            // True when this line is only orderable because the product is open
            // for pre-order. The caller must not deduct stock it does not have.
            'preorder' => $preorder && (int) $product['stock'] < $wanted[$product['id']],
        ];
        $subtotal += $price * $line['quantity'];
    }

    return ['lines' => $out, 'subtotal' => round($subtotal, 2)];
}

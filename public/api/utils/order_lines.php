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
const ORDER_MSG_PRODUCT_MISSING = 'A product in your order could not be found. Please refresh the page and try again.';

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
        return $fail('Your order must contain at least one product.');
    }
    if (count($items) > ORDER_MAX_LINES) {
        return $fail('An order can contain at most 50 different products.');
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
            return $fail('Quantity must be a whole number from 1 to 100.');
        }
        $variant = $item['variant'] ?? '';
        if ($variant === null) {
            $variant = '';
        }
        if (!is_string($variant) || mb_strlen($variant) > 120) {
            return $fail('The product option is not valid. Please choose it again.');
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
 * @return array{lines: array<int, array{productId:int, name:string, price:float, quantity:int, variant:?string, image:string}>, subtotal: float}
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
            throw new OrderLineException('A product in your order is no longer available. Update your cart and try again.');
        }
        // The catalogue stores sanitize()d text; callers re-sanitize on insert.
        $name = html_entity_decode((string) $product['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $price = round((float) $product['price'], 2);
        if ($price <= 0) {
            throw new OrderLineException(sprintf('“%s” cannot be ordered right now.', $name));
        }

        // Two lines for the same product share its stock. A product the shop
        // has opened for pre-order is exempt: being out of stock is the whole
        // point, and the storefront has already said so on the product page.
        $preorder = !empty($product['allow_preorder']);
        $wanted[$product['id']] = ($wanted[$product['id']] ?? 0) + $line['quantity'];
        if (!$preorder && (int) $product['stock'] < $wanted[$product['id']]) {
            throw new OrderLineException(sprintf('Not enough stock for “%s”. Lower the quantity and try again.', $name));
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
        $match = null;
        if ($labelled !== []) {
            $match = null;
            foreach ($labelled as $variant) {
                if (orderVariantLabel($variant) === $line['variant']) {
                    $match = $variant;
                    break;
                }
            }
            if ($match === null) {
                throw new OrderLineException(sprintf('The chosen option for “%s” is not available. Please choose it again.', $name));
            }
            if (isset($match['stock']) && is_numeric($match['stock']) && (int) $match['stock'] < $line['quantity']) {
                throw new OrderLineException(sprintf('Not enough stock for this option of “%s”.', $name));
            }
            $label = orderVariantLabel($match);
        } elseif ($line['variant'] !== '') {
            throw new OrderLineException(sprintf('“%s” has no options. Update your cart and try again.', $name));
        }

        // What the shop paid. NULL stays NULL: an unpriced item must report as
        // "cost unknown", never as free, or its whole sale reads as profit.
        $cost = array_key_exists('cost_price', $product) && $product['cost_price'] !== null
            ? round((float) $product['cost_price'], 2)
            : null;

        // Catalogue image for the order email thumbnail: the chosen
        // variant's own image when it has one, else the product's first.
        $image = '';
        $imageCandidates = [];
        if (isset($match) && is_array($match)) {
            $imageCandidates[] = $match['image'] ?? null;
            $imageCandidates[] = is_array($match['images'] ?? null) ? ($match['images'][0] ?? null) : null;
        }
        $productImages = json_decode((string) ($product['images'] ?? ''), true);
        if (is_array($productImages)) {
            $imageCandidates[] = $productImages[0] ?? null;
        }
        foreach ($imageCandidates as $candidate) {
            if (is_array($candidate)) {
                $candidate = $candidate['url'] ?? $candidate['src'] ?? null;
            }
            if (is_string($candidate) && trim($candidate) !== '') {
                $image = trim($candidate);
                break;
            }
        }

        $out[] = [
            'productId' => (int) $product['id'],
            'name' => $name,
            'price' => $price,
            'costPrice' => $cost,
            'quantity' => $line['quantity'],
            'variant' => $label,
            'image' => $image,
            // True when this line is only orderable because the product is open
            // for pre-order. The caller must not deduct stock it does not have.
            'preorder' => $preorder && (int) $product['stock'] < $wanted[$product['id']],
        ];
        $subtotal += $price * $line['quantity'];
    }

    return ['lines' => $out, 'subtotal' => round($subtotal, 2)];
}

<?php
/**
 * What search engines (schema.org) and link previews (Open Graph) read about a product: boot.php puts
 * it in the first HTML. The app writes the same once it runs (src/components/seo/JsonLd.tsx, ProductPage.tsx).
 */

/**
 * @param array  $p        a row of productList()
 * @param array  $delivery charges as in fpShopSettings()['delivery']
 * @param array  $rating   ['average' => 4.5, 'count' => 2] of the approved reviews, [] without any
 */
function productLd(array $p, string $url, string $image, array $delivery, array $rating = []): array
{
    $price = (float) $p['price'];
    $free = $delivery['free'] > 0 && $price >= $delivery['free'];
    $days = fn (int $from, int $to) => ['@type' => 'QuantitativeValue', 'minValue' => $from, 'maxValue' => $to, 'unitCode' => 'DAY'];
    return array_filter([
        '@context' => 'https://schema.org',
        '@type' => 'Product',
        'name' => (string) $p['name'],
        'description' => trim((string) ($p['description'] ?? '')) ?: trim((string) ($p['short_description'] ?? '')),
        'image' => $image,
        'sku' => trim((string) ($p['sku'] ?? '')) ?: null,
        'url' => $url,
        // Only the product's recorded brand; the shop is never presented as the manufacturer.
        'brand' => trim((string) ($p['brand'] ?? '')) !== '' ? ['@type' => 'Brand', 'name' => trim((string) $p['brand'])] : null,
        'offers' => [
            '@type' => 'Offer',
            'price' => rtrim(rtrim(sprintf('%.2F', $price), '0'), '.'),
            'priceCurrency' => 'BDT',
            'availability' => 'https://schema.org/' . ((int) $p['stock'] > 0 ? 'InStock' : 'OutOfStock'),
            'url' => $url,
            'seller' => ['@type' => 'Organization', 'name' => 'I Mega Mart'],
            // Without a date Google flags the offer and may drop the price from the result.
            'priceValidUntil' => gmdate('Y-m-d', strtotime('+30 days')),
            'shippingDetails' => [
                '@type' => 'OfferShippingDetails',
                // shortcut: one nationwide rate (the higher, outside-Dhaka one) so the charge is never understated, as in JsonLd.tsx
                'shippingRate' => ['@type' => 'MonetaryAmount', 'value' => $free ? 0 : $delivery['outsideDhaka'], 'currency' => 'BDT'],
                'shippingDestination' => ['@type' => 'DefinedRegion', 'addressCountry' => 'BD'],
                'deliveryTime' => ['@type' => 'ShippingDeliveryTime', 'handlingTime' => $days(0, 1), 'transitTime' => $days(2, 5)],
            ],
            // Matches the Return Policy page: 7 days, the buyer pays the way back for a change of mind.
            'hasMerchantReturnPolicy' => [
                '@type' => 'MerchantReturnPolicy',
                'applicableCountry' => 'BD',
                'returnPolicyCategory' => 'https://schema.org/MerchantReturnFiniteReturnWindow',
                'merchantReturnDays' => 7,
                'returnMethod' => 'https://schema.org/ReturnByMail',
                'returnFees' => 'https://schema.org/ReturnFeesCustomerResponsibility',
            ],
        ],
        'aggregateRating' => $rating ? ['@type' => 'AggregateRating', 'ratingValue' => (string) $rating['average'], 'reviewCount' => (string) $rating['count'], 'bestRating' => '5', 'worstRating' => '1'] : null,
    ], fn ($v) => $v !== null);
}

/** @param array $p a row of productList() */
function productShareTags(array $p): string
{
    $tags = ['price:amount' => (float) $p['price'], 'price:currency' => 'BDT', 'availability' => (int) $p['stock'] > 0 ? 'in stock' : 'out of stock', 'condition' => 'new',
        'retailer_item_id' => $p['id'], 'brand' => $p['brand'] ?? '', 'category' => $p['category'] ?? '', 'retailer_part_no' => $p['sku'] ?? ''];
    if ((float) ($p['original_price'] ?? 0) > (float) $p['price']) {
        $tags += ['original_price:amount' => (float) $p['original_price'], 'original_price:currency' => 'BDT', 'sale_price:amount' => (float) $p['price'], 'sale_price:currency' => 'BDT'];
    }
    $html = '';
    foreach ($tags as $name => $value) {
        if (trim((string) $value) !== '') {
            $html .= "<meta property=\"product:$name\" data-rh=\"true\" content=\"" . htmlspecialchars(trim((string) $value), ENT_COMPAT | ENT_HTML5, 'UTF-8', false) . '">';
        }
    }
    return $html;
}

/** @param list<array{0:string, 1:string}> $steps [name, address] */
function breadcrumbLd(array $steps): array
{
    return ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => array_map(
        fn ($s, $i) => ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $s[0], 'item' => $s[1]], $steps, array_keys($steps))];
}

/** As a script tag. data-rh: the app replaces it with its own when it draws the page. */
function ldTag(array $data): string
{
    return '<script type="application/ld+json" data-rh="true">' . json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) . '</script>';
}

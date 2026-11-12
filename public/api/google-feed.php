<?php
/**
 * Google Merchant Center Product Feed — Optimized
 * Includes google_product_category, GTIN, shipping, tax, and all required attributes
 * URL: /google-feed.xml or /api/google-feed.php
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/utils/order_pricing.php';

header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=3600');

$pdo = getDB();

$siteUrl = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://example.com';

// Fetch settings
$currency = 'BDT';
$siteName = 'I Mega Mart';
$country = 'BD';
// The same charges checkout uses, so the feed never promises a cheaper delivery than the order gets.
$delivery = getDeliveryChargesServer($pdo);
// shortcut: one nationwide rate (the higher, outside-Dhaka one), same as the product page schema; split per region if Merchant Center needs the Dhaka rate
$shipFor = fn(float $sellPrice): float => ($delivery['freeDeliveryMinAmount'] > 0 && $sellPrice >= $delivery['freeDeliveryMinAmount']) ? 0 : $delivery['outsideDhaka'];

try {
    // The shop's name lives in the site_branding JSON; there is no flat "settings" table.
    $stmt = $pdo->query("SELECT setting_value FROM site_settings WHERE setting_key = 'site_branding'");
    $branding = json_decode((string) $stmt->fetchColumn(), true);
    if (!empty($branding['siteName'])) $siteName = (string) $branding['siteName'];
} catch (Exception $e) {}

// Fetch products
$stmt = $pdo->query("SELECT id, name, slug, short_description, description, price, original_price, images, category, category_slug, stock, sku, brand, weight, is_flash_sale, flash_sale_end_date, variants, specifications, attributes, created_at FROM products ORDER BY created_at DESC");
$products = $stmt->fetchAll();

// Try to load category Google taxonomy mapping if exists
$categoryTaxonomy = [];
try {
    $catStmt = $pdo->query("SELECT slug, google_category FROM categories WHERE google_category IS NOT NULL AND google_category != ''");
    while ($row = $catStmt->fetch()) {
        $categoryTaxonomy[$row['slug']] = $row['google_category'];
    }
} catch (Exception $e) {}

$xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
$xml .= '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">' . "\n";
$xml .= "<channel>\n";
$xml .= "  <title>" . xe($siteName) . " — Google Shopping Feed</title>\n";
$xml .= "  <link>" . xe($siteUrl) . "</link>\n";
$xml .= "  <description>Google Merchant Center product feed for " . xe($siteName) . "</description>\n";

foreach ($products as $p) {
    $images = json_decode($p['images'] ?? '[]', true) ?: [];
    $variants = json_decode($p['variants'] ?? 'null', true);
    $specs = json_decode($p['specifications'] ?? 'null', true);
    $attrs = json_decode($p['attributes'] ?? '[]', true) ?: [];
    // Lower-case like products.php and the sitemap, so the feed link is the page's canonical URL.
    $productUrl = $siteUrl . '/product/' . rawurlencode(strtolower((string) $p['slug']));
    $p['category'] = html_entity_decode((string) ($p['category'] ?? ''), ENT_QUOTES | ENT_HTML5, 'UTF-8');

    $description = strip_tags($p['short_description'] ?: $p['description'] ?: $p['name']);
    $description = mb_substr(trim(preg_replace('/\s+/', ' ', $description)), 0, 5000);

    $availability = ((int)$p['stock'] > 0) ? 'in_stock' : 'out_of_stock';
    $price = number_format((float)$p['price'], 2, '.', '') . ' ' . $currency;
    $salePrice = '';
    $salePriceEffective = '';

    if (!empty($p['original_price']) && (float)$p['original_price'] > (float)$p['price']) {
        $price = number_format((float)$p['original_price'], 2, '.', '') . ' ' . $currency;
        $salePrice = number_format((float)$p['price'], 2, '.', '') . ' ' . $currency;
        if ($p['is_flash_sale'] && $p['flash_sale_end_date']) {
            $salePriceEffective = date('c', strtotime($p['created_at'])) . '/' . date('c', strtotime($p['flash_sale_end_date']));
        }
    }

    // Extract GTIN/EAN/UPC from specifications or attributes
    $gtin = extractField($specs, $attrs, ['gtin', 'ean', 'upc', 'barcode', 'isbn']);
    // Extract color, size, material, pattern, gender, age_group
    $color = extractField($specs, $attrs, ['color', 'colour', 'রঙ']);
    $size = extractField($specs, $attrs, ['size', 'সাইজ']);
    $material = extractField($specs, $attrs, ['material', 'fabric', 'উপাদান']);
    $pattern = extractField($specs, $attrs, ['pattern', 'প্যাটার্ন']);
    $gender = extractField($specs, $attrs, ['gender', 'লিঙ্গ']);
    $ageGroup = extractField($specs, $attrs, ['age_group', 'age group', 'বয়স']);

    // Google product category
    $googleCat = $categoryTaxonomy[$p['category_slug'] ?? ''] ?? '';

    // Weight for shipping
    $weight = $p['weight'] ?? '';

    // Shipping info
    $shipCost = $shipFor((float) $p['price']);

    if (!empty($variants) && is_array($variants)) {
        foreach ($variants as $vi => $variant) {
            $variantId = $p['id'] . '-' . ($vi + 1);
            $variantTitle = $p['name'];
            $varColor = $color;
            $varSize = $size;

            if (!empty($variant['options']) && is_array($variant['options'])) {
                $labels = [];
                foreach ($variant['options'] as $opt) {
                    $optName = strtolower($opt['name'] ?? '');
                    $optVal = $opt['value'] ?? '';
                    $labels[] = $optVal;
                    if (in_array($optName, ['color', 'colour', 'রঙ'])) $varColor = $optVal;
                    if (in_array($optName, ['size', 'সাইজ'])) $varSize = $optVal;
                }
                $variantTitle .= ' — ' . implode(', ', $labels);
            } elseif (!empty($variant['name'])) {
                $variantTitle .= ' — ' . $variant['name'];
            }

            $varPrice = $price;
            $varSalePrice = $salePrice;
            if (isset($variant['price']) && (float)$variant['price'] > 0) {
                $varPrice = number_format((float)$variant['price'], 2, '.', '') . ' ' . $currency;
                $varSalePrice = '';
            }
            $varShipCost = $varSalePrice === '' ? $shipFor((float) $varPrice) : $shipCost;
            $varStock = isset($variant['stock']) ? (int)$variant['stock'] : (int)$p['stock'];
            $varSku = $variant['sku'] ?? ($p['sku'] ? $p['sku'] . '-V' . ($vi + 1) : '');

            $xml .= writeItem([
                'id' => $variantId,
                'item_group_id' => $p['id'],
                'title' => $variantTitle,
                'description' => $description,
                'link' => $productUrl,
                'images' => $images,
                'availability' => $varStock > 0 ? 'in_stock' : 'out_of_stock',
                'price' => $varPrice,
                'sale_price' => $varSalePrice,
                'sale_price_effective_date' => $salePriceEffective,
                'brand' => $p['brand'],
                'mpn' => $varSku,
                'gtin' => $gtin,
                'google_product_category' => $googleCat,
                'product_type' => $p['category'],
                'condition' => 'new',
                'color' => $varColor,
                'size' => $varSize,
                'material' => $material,
                'pattern' => $pattern,
                'gender' => $gender,
                'age_group' => $ageGroup,
                'weight' => $weight,
                'shipping_country' => $country,
                'shipping_price' => $varShipCost,
                'currency' => $currency,
            ], $siteUrl);
        }
    } else {
        $xml .= writeItem([
            'id' => $p['id'],
            'title' => $p['name'],
            'description' => $description,
            'link' => $productUrl,
            'images' => $images,
            'availability' => $availability,
            'price' => $price,
            'sale_price' => $salePrice,
            'sale_price_effective_date' => $salePriceEffective,
            'brand' => $p['brand'],
            'mpn' => $p['sku'],
            'gtin' => $gtin,
            'google_product_category' => $googleCat,
            'product_type' => $p['category'],
            'condition' => 'new',
            'color' => $color,
            'size' => $size,
            'material' => $material,
            'pattern' => $pattern,
            'gender' => $gender,
            'age_group' => $ageGroup,
            'weight' => $weight,
            'shipping_country' => $country,
            'shipping_price' => $shipCost,
            'currency' => $currency,
        ], $siteUrl);
    }
}

$xml .= "</channel>\n</rss>";
echo $xml;
exit;

// ── Helpers ──

function xe(string $s): string {
    return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function resolveUrl(string $url, string $siteUrl): string {
    if (str_starts_with($url, 'http')) return $url;
    return rtrim($siteUrl, '/') . '/' . ltrim($url, '/');
}

function extractField(?array $specs, array $attrs, array $keys): string {
    // Check specifications
    if ($specs && is_array($specs)) {
        foreach ($specs as $spec) {
            $label = strtolower($spec['label'] ?? $spec['name'] ?? $spec['key'] ?? '');
            if (in_array($label, $keys)) return trim($spec['value'] ?? '');
        }
        // Also check as key-value map
        foreach ($keys as $k) {
            if (isset($specs[$k]) && is_string($specs[$k])) return trim($specs[$k]);
        }
    }
    // Check attributes
    foreach ($attrs as $attr) {
        $name = strtolower($attr['name'] ?? $attr['key'] ?? '');
        if (in_array($name, $keys)) {
            $val = $attr['value'] ?? $attr['values'] ?? '';
            if (is_array($val)) $val = implode(', ', $val);
            return trim($val);
        }
    }
    return '';
}

function writeItem(array $d, string $siteUrl): string {
    $x = "  <item>\n";
    $x .= "    <g:id>" . xe($d['id']) . "</g:id>\n";
    if (!empty($d['item_group_id'])) $x .= "    <g:item_group_id>" . xe($d['item_group_id']) . "</g:item_group_id>\n";
    $x .= "    <g:title>" . xe(mb_substr($d['title'], 0, 150)) . "</g:title>\n";
    $x .= "    <g:description>" . xe($d['description']) . "</g:description>\n";
    $x .= "    <g:link>" . xe($d['link']) . "</g:link>\n";

    $images = $d['images'] ?? [];
    if (!empty($images[0])) {
        $x .= "    <g:image_link>" . xe(resolveUrl($images[0], $siteUrl)) . "</g:image_link>\n";
        for ($i = 1; $i < min(count($images), 10); $i++) {
            $x .= "    <g:additional_image_link>" . xe(resolveUrl($images[$i], $siteUrl)) . "</g:additional_image_link>\n";
        }
    }

    $x .= "    <g:availability>" . xe($d['availability']) . "</g:availability>\n";
    $x .= "    <g:price>" . xe($d['price']) . "</g:price>\n";
    if ($d['sale_price']) {
        $x .= "    <g:sale_price>" . xe($d['sale_price']) . "</g:sale_price>\n";
        if ($d['sale_price_effective_date']) {
            $x .= "    <g:sale_price_effective_date>" . xe($d['sale_price_effective_date']) . "</g:sale_price_effective_date>\n";
        }
    }

    if ($d['brand']) $x .= "    <g:brand>" . xe($d['brand']) . "</g:brand>\n";
    if ($d['mpn']) $x .= "    <g:mpn>" . xe($d['mpn']) . "</g:mpn>\n";
    if ($d['gtin']) $x .= "    <g:gtin>" . xe($d['gtin']) . "</g:gtin>\n";
    if ($d['google_product_category']) $x .= "    <g:google_product_category>" . xe($d['google_product_category']) . "</g:google_product_category>\n";
    if ($d['product_type']) $x .= "    <g:product_type>" . xe($d['product_type']) . "</g:product_type>\n";
    $x .= "    <g:condition>" . xe($d['condition']) . "</g:condition>\n";

    // Detailed attributes
    if ($d['color']) $x .= "    <g:color>" . xe($d['color']) . "</g:color>\n";
    if ($d['size']) $x .= "    <g:size>" . xe($d['size']) . "</g:size>\n";
    if ($d['material']) $x .= "    <g:material>" . xe($d['material']) . "</g:material>\n";
    if ($d['pattern']) $x .= "    <g:pattern>" . xe($d['pattern']) . "</g:pattern>\n";
    if ($d['gender']) $x .= "    <g:gender>" . xe($d['gender']) . "</g:gender>\n";
    if ($d['age_group']) $x .= "    <g:age_group>" . xe($d['age_group']) . "</g:age_group>\n";

    // Shipping
    $x .= "    <g:shipping>\n";
    $x .= "      <g:country>" . xe($d['shipping_country']) . "</g:country>\n";
    $x .= "      <g:price>" . number_format((float)$d['shipping_price'], 2, '.', '') . ' ' . xe($d['currency']) . "</g:price>\n";
    $x .= "    </g:shipping>\n";

    // Shipping weight
    if ($d['weight']) {
        $w = preg_replace('/[^0-9.]/', '', $d['weight']);
        $unit = preg_match('/(kg|g|lb|oz)/i', $d['weight'], $m) ? strtolower($m[1]) : 'kg';
        if ($w) $x .= "    <g:shipping_weight>" . xe($w . ' ' . $unit) . "</g:shipping_weight>\n";
    }

    $x .= "  </item>\n";
    return $x;
}

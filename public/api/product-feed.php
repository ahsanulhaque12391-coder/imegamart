<?php
/**
 * Product Feed — Facebook Commerce Manager & TikTok Catalog Compatible
 * Generates RSS/XML feed following Facebook Product Feed specification
 * URL: /api/product-feed.xml or /api/product-feed.php
 */
require_once __DIR__ . '/config.php';

// Override JSON content type
header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=3600');

$pdo = getDB();

// Get site settings for domain/currency
$siteUrl = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://example.com';

// Fetch currency from settings table
$currency = 'BDT';
try {
    $stmt = $pdo->prepare("SELECT value FROM settings WHERE `key` = 'currency' LIMIT 1");
    $stmt->execute();
    $row = $stmt->fetch();
    if ($row) $currency = $row['value'] ?: 'BDT';
} catch (Exception $e) {}

// Fetch site name
$siteName = 'I Mega Mart';
try {
    // The shop's name lives in the site_branding JSON; there is no flat "settings" table.
    $stmt = $pdo->query("SELECT setting_value FROM site_settings WHERE setting_key = 'site_branding'");
    $branding = json_decode((string) $stmt->fetchColumn(), true);
    if (!empty($branding['siteName'])) $siteName = (string) $branding['siteName'];
} catch (Exception $e) {}

// Fetch all active products
$stmt = $pdo->query("SELECT id, name, slug, short_description, description, price, original_price, images, category, category_slug, stock, sku, brand, weight, is_flash_sale, flash_sale_end_date, variants, created_at FROM products ORDER BY created_at DESC");
$products = $stmt->fetchAll();

// Build XML
$xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
$xml .= '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">' . "\n";
$xml .= "<channel>\n";
$xml .= "  <title>" . xmlEscape($siteName) . " — Product Catalog</title>\n";
$xml .= "  <link>" . xmlEscape($siteUrl) . "</link>\n";
$xml .= "  <description>Product feed for " . xmlEscape($siteName) . "</description>\n";

foreach ($products as $p) {
    $images = json_decode($p['images'] ?? '[]', true) ?: [];
    $variants = json_decode($p['variants'] ?? 'null', true);
    $productUrl = $siteUrl . '/product/' . $p['slug'];
    $description = strip_tags($p['short_description'] ?: $p['description'] ?: $p['name']);
    $description = mb_substr($description, 0, 5000);
    $availability = ((int)$p['stock'] > 0) ? 'in stock' : 'out of stock';
    $condition = 'new';
    $price = number_format((float)$p['price'], 2, '.', '') . ' ' . $currency;
    $salePrice = '';

    if (!empty($p['original_price']) && (float)$p['original_price'] > (float)$p['price']) {
        $price = number_format((float)$p['original_price'], 2, '.', '') . ' ' . $currency;
        $salePrice = number_format((float)$p['price'], 2, '.', '') . ' ' . $currency;
    }

    // If has variants, create an item per variant
    if (!empty($variants) && is_array($variants)) {
        foreach ($variants as $vi => $variant) {
            $variantId = $p['id'] . '-' . ($vi + 1);
            $variantTitle = $p['name'];
            $variantLabels = [];

            if (!empty($variant['options']) && is_array($variant['options'])) {
                foreach ($variant['options'] as $opt) {
                    $variantLabels[] = ($opt['name'] ?? '') . ': ' . ($opt['value'] ?? '');
                }
                $variantTitle .= ' — ' . implode(', ', $variantLabels);
            } elseif (!empty($variant['name'])) {
                $variantTitle .= ' — ' . $variant['name'];
            }

            $varPrice = $price;
            $varSalePrice = $salePrice;
            if (isset($variant['price']) && (float)$variant['price'] > 0) {
                $varPrice = number_format((float)$variant['price'], 2, '.', '') . ' ' . $currency;
                $varSalePrice = '';
            }

            $varStock = isset($variant['stock']) ? (int)$variant['stock'] : (int)$p['stock'];
            $varAvail = $varStock > 0 ? 'in stock' : 'out of stock';
            $varSku = $variant['sku'] ?? ($p['sku'] ? $p['sku'] . '-V' . ($vi + 1) : '');

            $xml .= "  <item>\n";
            $xml .= "    <g:id>" . xmlEscape($variantId) . "</g:id>\n";
            $xml .= "    <g:item_group_id>" . xmlEscape($p['id']) . "</g:item_group_id>\n";
            $xml .= "    <g:title>" . xmlEscape($variantTitle) . "</g:title>\n";
            $xml .= "    <g:description>" . xmlEscape($description) . "</g:description>\n";
            $xml .= "    <g:link>" . xmlEscape($productUrl) . "</g:link>\n";
            if (!empty($images[0])) {
                $xml .= "    <g:image_link>" . xmlEscape(resolveUrl($images[0], $siteUrl)) . "</g:image_link>\n";
                for ($i = 1; $i < min(count($images), 10); $i++) {
                    $xml .= "    <g:additional_image_link>" . xmlEscape(resolveUrl($images[$i], $siteUrl)) . "</g:additional_image_link>\n";
                }
            }
            $xml .= "    <g:availability>" . $varAvail . "</g:availability>\n";
            $xml .= "    <g:price>" . xmlEscape($varPrice) . "</g:price>\n";
            if ($varSalePrice) {
                $xml .= "    <g:sale_price>" . xmlEscape($varSalePrice) . "</g:sale_price>\n";
            }
            if ($varSku) $xml .= "    <g:mpn>" . xmlEscape($varSku) . "</g:mpn>\n";
            if ($p['brand']) $xml .= "    <g:brand>" . xmlEscape($p['brand']) . "</g:brand>\n";
            if ($p['category']) $xml .= "    <g:product_type>" . xmlEscape($p['category']) . "</g:product_type>\n";
            $xml .= "    <g:condition>" . $condition . "</g:condition>\n";
            $xml .= "  </item>\n";
        }
    } else {
        // Single product item
        $xml .= "  <item>\n";
        $xml .= "    <g:id>" . xmlEscape($p['id']) . "</g:id>\n";
        $xml .= "    <g:title>" . xmlEscape($p['name']) . "</g:title>\n";
        $xml .= "    <g:description>" . xmlEscape($description) . "</g:description>\n";
        $xml .= "    <g:link>" . xmlEscape($productUrl) . "</g:link>\n";
        if (!empty($images[0])) {
            $xml .= "    <g:image_link>" . xmlEscape(resolveUrl($images[0], $siteUrl)) . "</g:image_link>\n";
            for ($i = 1; $i < min(count($images), 10); $i++) {
                $xml .= "    <g:additional_image_link>" . xmlEscape(resolveUrl($images[$i], $siteUrl)) . "</g:additional_image_link>\n";
            }
        }
        $xml .= "    <g:availability>" . $availability . "</g:availability>\n";
        $xml .= "    <g:price>" . xmlEscape($price) . "</g:price>\n";
        if ($salePrice) {
            $xml .= "    <g:sale_price>" . xmlEscape($salePrice) . "</g:sale_price>\n";
        }
        if ($p['sku']) $xml .= "    <g:mpn>" . xmlEscape($p['sku']) . "</g:mpn>\n";
        if ($p['brand']) $xml .= "    <g:brand>" . xmlEscape($p['brand']) . "</g:brand>\n";
        if ($p['category']) $xml .= "    <g:product_type>" . xmlEscape($p['category']) . "</g:product_type>\n";
        $xml .= "    <g:condition>" . $condition . "</g:condition>\n";
        $xml .= "  </item>\n";
    }
}

$xml .= "</channel>\n</rss>";

echo $xml;
exit;

// ── Helpers ──

function xmlEscape(string $str): string {
    return htmlspecialchars($str, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function resolveUrl(string $url, string $siteUrl): string {
    if (str_starts_with($url, 'http')) return $url;
    return rtrim($siteUrl, '/') . '/' . ltrim($url, '/');
}

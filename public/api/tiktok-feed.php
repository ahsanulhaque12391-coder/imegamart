<?php
/**
 * TikTok Catalog Product Feed — CSV only (TikTok catalog feed does not accept XML)
 * URL: /api/tiktok-feed.php
 * Columns: sku_id,title,description,availability,condition,price,link,image_link,brand
 * sku_id is the numeric product id — the same id every site event sends as
 * content_id and the same id product-feed.php uses as g:id/item_group_id
 * (Meta catalogue match 100%). This feed used to send the human SKU, which
 * no event ever carries: TikTok catalogue match was 13% (audit 2026-12-22).
 * One row per product (parent id), not per variant: events carry the parent
 * id, so variant rows could never match either.
 */
require_once __DIR__ . '/config.php';

header('Content-Type: text/csv; charset=utf-8');
header('Cache-Control: public, max-age=3600');

$pdo = getDB();
$siteUrl = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://immbd.com';
$currency = 'BDT';
$siteName = 'I Mega Mart';

try {
    $stmt = $pdo->query("SELECT setting_value FROM site_settings WHERE setting_key = 'site_branding'");
    $branding = json_decode((string) $stmt->fetchColumn(), true);
    if (!empty($branding['siteName'])) $siteName = (string) $branding['siteName'];
} catch (Exception $e) {}

$stmt = $pdo->query("SELECT id, name, slug, short_description, description, price, original_price, images, stock, sku, brand, variants FROM products ORDER BY created_at DESC");
$products = $stmt->fetchAll();

$out = fopen('php://output', 'w');
// UTF-8 BOM so Bengali titles open correctly in spreadsheet tools; TikTok accepts it.
fwrite($out, "\xEF\xBB\xBF");
fputcsv($out, ['sku_id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand']);

foreach ($products as $p) {
    $images = json_decode($p['images'] ?? '[]', true) ?: [];
    $variants = json_decode($p['variants'] ?? 'null', true);
    // Lower-case like google-feed.php / sitemap, so link is the canonical product URL.
    $productUrl = $siteUrl . '/product/' . rawurlencode(strtolower((string) $p['slug']));
    $description = strip_tags($p['short_description'] ?: $p['description'] ?: $p['name']);
    $description = mb_substr(trim(preg_replace('/\s+/', ' ', $description)), 0, 5000);
    $imageLink = !empty($images[0]) ? resolveUrl($images[0], $siteUrl) : '';
    $brand = !empty($p['brand']) ? (string) $p['brand'] : $siteName;

    // Price/stock: cheapest in-stock variant price when variants exist, so
    // the catalogue price never overstates what the product page shows.
    $sellPrice = (float) $p['price'];
    $inStock = (int) $p['stock'] > 0;
    if (!empty($variants) && is_array($variants)) {
        $variantPrices = [];
        $inStock = false;
        foreach ($variants as $variant) {
            $varStock = isset($variant['stock']) ? (int) $variant['stock'] : (int) $p['stock'];
            if ($varStock > 0) {
                $inStock = true;
                $variantPrices[] = (isset($variant['price']) && (float) $variant['price'] > 0)
                    ? (float) $variant['price'] : (float) $p['price'];
            }
        }
        if ($variantPrices) $sellPrice = min($variantPrices);
    }

    fputcsv($out, [
        (string) $p['id'],
        mb_substr((string) $p['name'], 0, 150),
        $description,
        $inStock ? 'in stock' : 'out of stock',
        'new',
        number_format($sellPrice, 2, '.', '') . ' ' . $currency,
        $productUrl,
        $imageLink,
        $brand,
    ]);
}

fclose($out);
exit;

function resolveUrl(string $url, string $siteUrl): string {
    if (str_starts_with($url, 'http')) return $url;
    return rtrim($siteUrl, '/') . '/' . ltrim($url, '/');
}

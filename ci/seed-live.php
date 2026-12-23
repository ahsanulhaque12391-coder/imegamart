<?php
// The shop's own public product texts in the test copy, with drawn pictures of the same sizes as the real ones.
require '/tmp/site/public_html/api/config.php';
require '/tmp/site/public_html/api/utils/image_variants.php';
$pdo = getDB(); $dir = '/tmp/site/public_html/uploads/products'; mt_srand(7);
function draw(string $name, int $w, int $h, int $hue): string {
    global $dir; $im = imagecreatetruecolor($w, $h); imagefilledrectangle($im, 0, 0, $w, $h, imagecolorallocate($im, 246, 247, 250));
    for ($i = 0; $i < 260; $i++) { $c = imagecolorallocatealpha($im, ($hue * 3 + mt_rand(0, 90)) % 256, ($hue * 5 + mt_rand(0, 120)) % 256, ($hue * 7 + mt_rand(0, 150)) % 256, mt_rand(20, 90)); $x = mt_rand((int) ($w * .1), (int) ($w * .9)); $y = mt_rand((int) ($h * .1), (int) ($h * .9)); imagefilledellipse($im, $x, $y, mt_rand(8, (int) ($w / 5)), mt_rand(8, (int) ($h / 5)), $c); }
    for ($i = 0; $i < $w * $h / 60; $i++) { $x = mt_rand(0, $w - 1); $y = mt_rand(0, $h - 1); $p = imagecolorat($im, $x, $y); $d = mt_rand(-14, 14); imagesetpixel($im, $x, $y, imagecolorallocate($im, max(0, min(255, (($p >> 16) & 255) + $d)), max(0, min(255, (($p >> 8) & 255) + $d)), max(0, min(255, ($p & 255) + $d)))); }
    imagewebp($im, "$dir/$name.webp", 84); imagedestroy($im); $r = imgBuildVariants("$dir/$name.webp"); return imgDeliveryUrl('/uploads/products', $r) ?? "/uploads/products/$name.webp";
}
foreach (['inline_checkout TINYINT(1) DEFAULT 0', 'seo_title VARCHAR(255)', 'seo_description TEXT', 'brand VARCHAR(120)', 'is_trending TINYINT(1) DEFAULT 0', 'is_new_arrival TINYINT(1) DEFAULT 0'] as $c) { try { $pdo->exec("ALTER TABLE products ADD COLUMN IF NOT EXISTS $c"); } catch (Throwable $e) { echo $e->getMessage(), PHP_EOL; } }
$pdo->exec('DELETE FROM products'); $pdo->exec('DELETE FROM categories');
$pdo->prepare('INSERT INTO categories (id, name, slug, parent_id, is_active, sort_order) VALUES (1, ?, ?, NULL, 1, 1), (2, ?, ?, NULL, 1, 2)')->execute(['Monglee toys', 'monglee-toys', 'Baby Item & Toys', 'baby-item-toys']);
$ins = $pdo->prepare('INSERT INTO products (id, slug, name, price, original_price, stock, category, category_slug, category_id, short_description, description, images, variants, sku, seo_title, seo_description, inline_checkout, brand, is_trending, is_new_arrival, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
foreach (json_decode(file_get_contents(__DIR__ . '/live-content.json'), true) as $p) {
    [$id, $slug, $name, $price, $was, $stock, $cat, $short, $text, $colours, $st, $sd, $inline, $brand, $photos] = $p;
    $img = []; for ($i = 0; $i < $photos; $i++) $img[] = draw("live-$id-$i", 1254, 1254, $id * 11 + $i * 40);
    $v = array_map(fn ($c, $i) => ['id' => "v$id-$i", 'size' => '', 'color' => $c[0], 'colorHex' => $c[1], 'stock' => $c[2], 'image' => $img[$i % count($img)]], $colours, array_keys($colours));
    $ins->execute([$id, $slug, $name, $price, $was, $stock, $cat === 'monglee-toys' ? 'Monglee toys' : 'Baby Item & Toys', $cat, $cat === 'monglee-toys' ? 1 : 2, $short, $text, json_encode($img, JSON_UNESCAPED_SLASHES), $v ? json_encode($v, JSON_UNESCAPED_UNICODE) : null, "IMM-$id", $st, $sd, $inline, $brand ?: null, 1, $id > 15 ? 1 : 0, date('Y-m-d H:i:s', 1790000000 + $id * 86400)]);
}
$set = $pdo->prepare('INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');
$j = fn ($v) => json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
$set->execute(['contact_info', $j(['phone' => '+880 1555000000', 'email' => 'Hello@immbd.com', 'address' => 'Uttara sector 14, Dhaka , Bangladesh', 'whatsapp' => '8801555000000', 'facebook' => 'https://web.facebook.com/Imegamart/'])]);
$set->execute(['delivery_charges', $j(['insideDhaka' => 80, 'outsideDhaka' => 130, 'suburbDhaka' => 100, 'freeDeliveryMinAmount' => 3000])]);
$set->execute(['hero_slides', $j([['id' => 's1', 'title' => '', 'subtitle' => '', 'ctaText' => 'Shop Now', 'ctaLink' => '/shop', 'image' => draw('live-hero', 1197, 636, 33), 'isActive' => true]])]);
$set->execute(['promo_banners', $j([['id' => 'p1', 'image' => draw('live-promo', 1920, 499, 77), 'alt' => 'I Mega Mart banner', 'eyebrow' => '', 'title' => '', 'subtitle' => '', 'ctaText' => '', 'ctaLink' => '/shop', 'isActive' => true]])]);
$set->execute(['trust_bar', $j([['icon' => 'Truck', 'text' => 'Fast Delivery'], ['icon' => 'Banknote', 'text' => 'Cash on Delivery'], ['icon' => 'RefreshCw', 'text' => 'Easy Returns']])]);
$set->execute(['site_branding', $j(['siteName' => 'I Mega Mart', 'siteTagline' => '', 'logoUrl' => '', 'faviconUrl' => '', 'categoryImages' => [], 'payment' => ['paymentNumber' => '', 'bkashNumber' => '01555000000', 'nagadNumber' => '01555000000', 'rocketNumber' => '01555000000', 'upayNumber' => '01555000000', 'bkashChargePercent' => 1.49, 'nagadChargeFlat' => 11.49, 'rocketChargePercent' => 1.8, 'upayChargePercent' => 0],
    'whatsappUrl' => 'https://wa.me/8801555000000', 'whatsappEnabled' => true, 'heroOverlay' => ['enabled' => true, 'blurLevel' => 'sm', 'bgOpacity' => 10],
    'heroTiles' => [['enabled' => true, 'title' => '', 'subtitle' => '', 'link' => '/shop', 'image' => draw('live-tile1', 976, 515, 5), 'tone' => 'red'], ['enabled' => true, 'title' => '', 'subtitle' => '', 'link' => '/track-order', 'image' => draw('live-tile2', 976, 515, 60), 'tone' => 'navy']],
    'hotOffer' => ['enabled' => true, 'label' => '', 'link' => '/shop?offer=1'],
    'homeSections' => [['id' => 'section_1', 'title' => 'Trending Items', 'icon' => 'Package', 'filter' => 'trending', 'visible' => true, 'scrollable' => false, 'sortOrder' => 1, 'productCount' => 12], ['id' => 'newArrival', 'title' => '🆕 New Arrivals', 'icon' => 'Sparkles', 'filter' => 'newArrival', 'visible' => true, 'scrollable' => true, 'sortOrder' => 2],
        ['id' => 'section_3', 'title' => '🛍️ All Products', 'icon' => 'Package', 'filter' => 'all', 'visible' => true, 'scrollable' => false, 'sortOrder' => 3, 'colsMobile' => 2, 'colsTablet' => 3, 'colsDesktop' => 6, 'initialCount' => 6, 'loadMoreCount' => 4, 'productCount' => 24, 'paginationMode' => 'loadmore', 'showAllButton' => true],
        ['id' => 'section_4', 'title' => 'Flash Sale', 'icon' => 'Package', 'filter' => 'flashSale', 'visible' => true, 'scrollable' => false, 'sortOrder' => 4, 'colsMobile' => 2, 'colsTablet' => 3, 'colsDesktop' => 6, 'initialCount' => 6, 'loadMoreCount' => 4, 'productCount' => 24, 'paginationMode' => 'loadmore', 'showAllButton' => true]],
    'paginationStyle' => 'numbered', 'headerLogo' => ['heightMobile' => 44, 'heightDesktop' => 48, 'paddingY' => 0, 'maxWidthMobile' => 180, 'maxWidthDesktop' => 220], 'socialLinks' => [['platform' => 'facebook', 'url' => 'https://web.facebook.com/Imegamart/', 'enabled' => true]]])]);
echo 'products ', $pdo->query('SELECT COUNT(*) FROM products')->fetchColumn(), ', pictures ', count(glob("$dir/live-*")), ', first ', $pdo->query('SELECT images FROM products WHERE id = 20')->fetchColumn(), PHP_EOL;

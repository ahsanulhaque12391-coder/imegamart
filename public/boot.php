<?php
/**
 * The entry of every shop page (.htaccess routes them here). Serves index.html with the page's
 * own first screen already in it (api/utils/first_page.php), so a phone shows the page while the
 * app is still loading, not after the app has asked the server for it.
 *
 * index.html is one file for every route, so this also tells crawlers what the file cannot: a
 * real 404 status for a path the app will show "not found" for, the page's own title, description
 * and canonical rather than the home page's, "noindex" on the pages that are a visitor's own, and
 * a product's price and stock (schema.org).
 *
 * Fails safe: any error serves the plain index.html, and a product or category that could not be
 * checked is served as a page, never as a 404.
 */

/** Puts a page's title, description and address in place of the home page's. */
function bootHead(string $html, array $head, string $url, string $robots): string
{
    // Names/descriptions are stored HTML-escaped by the admin save
    // ("kids&#39; toys"): decode first, then escape once with ENT_COMPAT
    // so ' stays plain in the double-quoted attribute and no entity is
    // double-encoded for Google to print literally.
    $esc = function ($v) {
        // Decode until stable: re-saving in admin compounds escaping.
        for ($i = 0; $i < 3; $i++) {
            $decoded = html_entity_decode($v, ENT_QUOTES | ENT_HTML5, 'UTF-8');
            if ($decoded === $v) break;
            $v = $decoded;
        }
        return htmlspecialchars($v, ENT_COMPAT | ENT_HTML5, 'UTF-8');
    };
    if ($url !== '') {
        $html = preg_replace_callback('#(<link rel="canonical" data-rh="true" href="|<meta property="og:url" data-rh="true" content=")[^"]*#',
            fn ($m) => $m[1] . htmlspecialchars($url, ENT_QUOTES), $html, 2) ?? $html;
    }
    if ($robots !== '') {
        // data-rh: the app takes it out again when the visitor moves on to a page for search engines.
        $html = preg_replace('#<meta name="robots"[^>]*>#', '<meta name="robots" data-rh="true" content="' . $robots . '" />', $html, 1) ?? $html;
    }
    if (!$head) {
        return $html;
    }
    $desc = $head['description'];
    $tags = array_filter(($head['tags'] ?? []) + [
        'name="description"' => $desc, 'property="og:description"' => $desc, 'name="twitter:description"' => $desc,
        'property="og:title"' => $head['title'], 'name="twitter:title"' => $head['title'],
    ], fn ($v) => $v !== '');
    $html = preg_replace_callback('#(<meta ((?:name|property)="[^"]+") data-rh="true" content=")[^"]*#',
        fn ($m) => isset($tags[$m[2]]) ? $m[1] . $esc($tags[$m[2]]) : $m[0], $html) ?? $html;
    return preg_replace_callback('#<title>[^<]*</title>#', fn () => '<title>' . $esc($head['title']) . '</title>', $html, 1) ?? $html;
}

$html = @file_get_contents(__DIR__ . '/index.html');
if ($html === false) {
    http_response_code(500);
    exit;
}
// Lower case: the app's router matches paths case-insensitively.
$route = strtolower(rtrim((string) strtok($_SERVER['REQUEST_URI'] ?? '/', '?'), '/')) ?: '/';
$known = in_array($route, ['/', '/shop', '/offers', '/cart', '/checkout', '/track-order', '/contact', '/faq', '/login', '/profile',
    '/order-confirmed', '/shipping-policy', '/return-policy', '/refund-policy', '/privacy-policy', '/terms', '/about', '/wishlist', '/compare', '/bkash/callback'], true);
// getDB() ends the request itself with a JSON 503 when the database is down, which no
// catch can stop. A visitor still gets the page: index.html as far as it is filled in by then.
$status = $known || preg_match('#^/(product|collections)/[^/]+$#', $route) ? 200 : 404;
$served = false;
ob_start();
register_shutdown_function(function () use (&$served, &$html, &$status) {
    if ($served) {
        return;
    }
    ob_end_clean();
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-cache');
    echo $html;
});
try {
    require_once __DIR__ . '/api/config.php';
    require_once __DIR__ . '/api/utils/first_page.php';
    require_once __DIR__ . '/api/utils/product_ld.php';
    $siteUrl = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? rtrim(SITE_DOMAIN, '/') : 'https://immbd.com';
    $db = fn (): PDO => getDB();

    $moved = oldShopLink($db, $route, $_GET, (string) parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_QUERY));
    if ($moved !== null) {
        $served = true;
        header('Location: ' . $moved, true, 301);
        // For good, but a browser asks again after an hour: a category can be renamed.
        header('Cache-Control: public, max-age=3600');
        header('Content-Type: text/html; charset=utf-8');
        echo '<a href="' . htmlspecialchars($moved, ENT_QUOTES) . '">Moved</a>';
        exit;
    }

    $about = pageHeads();
    $head = isset($about['head'][$route]) ? array_combine(['title', 'description'], $about['head'][$route]) : [];
    $robots = $about['private'][$route] ?? (in_array($route, ['/shop', '/offers'], true) && shopIsFiltered($_GET) ? 'noindex, follow' : ($status === 404 ? 'noindex, nofollow' : ''));
    $bare = $html;
    $html = bootHead($html, $head, $status === 200 && $route !== '/' ? $siteUrl . $route : '', $robots);

    $shop = fpShopSettings($db);
    $found = [];
    $ld = [];
    if (preg_match('#^/collections/([^/]+)$#', $route, $m) && ($found['category'] = categoryPageHead(getDB(), rawurldecode($m[1])))) {
        $known = true;
        $img = (string) strtok((string) $found['category']['image'], '?');
        $img = str_starts_with($img, '/') ? $siteUrl . $img : (str_starts_with($img, 'https://') ? $img : '');
        $html = bootHead($html, $found['category'] + ['tags' => ['property="og:image"' => $img, 'name="twitter:image"' => $img]], $siteUrl . $found['category']['path'], shopIsFiltered($_GET) ? 'noindex, follow' : '');
        $name = html_entity_decode($found['category']['name'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $ld[] = breadcrumbLd([['Home', $siteUrl], ['Shop', "$siteUrl/shop"], [$name, $siteUrl . $found['category']['path']]]);
    } elseif (preg_match('#^/product/([^/]+)$#', $route, $m) && ($product = productList($db, ['slug' => rawurldecode($m[1])])['data'][0] ?? null)) {
        // The lookup is case-insensitive; the canonical is the lower-case form.
        $known = true;
        $found = ['product' => $product, 'rating' => fpRating(getDB(), (string) $product['id'])];
        $url = "$siteUrl/product/" . rawurlencode($product['slug']);
        // Link previews (Facebook, WhatsApp) do not run the app: they read these tags as served.
        $title = trim((string) ($product['seo_title'] ?? '')) ?: (string) $product['name'];
        $desc = trim((string) ($product['seo_description'] ?? '')) ?: trim((string) ($product['short_description'] ?? ''));
        if ($desc === '') {
            $desc = mb_substr(trim(preg_replace('/\s+/u', ' ', strip_tags((string) ($product['description'] ?? '')))), 0, 155);
        }
        $photo = fpPhoto($product);
        $img = (string) strtok($photo, '?');
        $img = str_starts_with($img, '/') ? $siteUrl . $img : $img;
        $html = bootHead($html, ['title' => $title . ' | I Mega Mart', 'description' => $desc, 'tags' => [
            'property="og:title"' => $title, 'name="twitter:title"' => $title, 'property="og:image:alt"' => $title,
            'property="og:image"' => $img, 'name="twitter:image"' => $img, 'property="og:type"' => 'product',
        ]], $url, '');
        $ld[] = productShareTags($product);
        $ld[] = productLd($product, $url, $img !== '' ? $img : "$siteUrl/brand/og-image-v2.png", $shop['delivery'], $found['rating']);
        $steps = [['Home', $siteUrl], ['Shop', "$siteUrl/shop"], [(string) $product['name'], $url]];
        if (($product['category'] ?? '') !== '' && ($product['category_slug'] ?? '') !== '') {
            array_splice($steps, 2, 0, [[(string) $product['category'], $siteUrl . categoryPath((string) $product['category_slug'])]]);
        }
        $ld[] = breadcrumbLd($steps);
        if ($photo !== '') {
            // ProductSkeleton keeps showing it until the product has loaded.
            $ld[] = '<script>window.__imBootPhoto=' . json_encode(['slug' => $product['slug'], 'src' => $photo],
                JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>';
        }
    }
    if (!$known) {
        $status = 404; // the app renders its own "not found" page; crawlers now get the status too
        $html = bootHead($bare, [], '', 'noindex, nofollow');
    }

    $page = firstPage($route, $_GET, array_filter($found), $shop, $db);
    // This page's own part of the app (bin/vite-first-page.mjs), so that it loads with the rest and not after it.
    $files = json_decode((string) @file_get_contents(__DIR__ . '/assets/pages.json'), true)[$page['app']] ?? [];
    if ($files) {
        $ld[] = '<script>window.__immPage=' . json_encode($files, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) . '</script>';
    }
    $filled = isset($page['whole'])
        ? preg_replace_callback('#<!--boot-->.*<!--/boot-->#s', fn () => $page['whole'], $html, 1)
        : preg_replace_callback('#<!--page-->.*<!--/page-->#s', fn () => $page['html'], preg_replace_callback('#<img data-logo[^>]*>#', fn () => fpLogo($shop, 28), $html, 1), 1);
    $filled = preg_replace_callback('#</head>#', fn () => '<style>' . fpStyle($page) . '</style>' . implode('', array_map(fn ($l) => is_array($l) ? ldTag($l) : $l, $ld)) . '</head>', $filled ?? '', 1);
    $html = $filled ?: $html;
} catch (Throwable $e) {
    // The page as far as it got: the app draws the rest. A product or category that could not be checked is a page, not a 404.
    if (function_exists('serverLog')) {
        serverLog('boot.php ' . $route . ': ' . $e->getMessage(), 'ERROR');
    }
}

// After config.php, which sets JSON/API headers on include.
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
http_response_code($status);
$served = true;
echo $html;

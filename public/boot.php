<?php
/**
 * Home page entry. Serves index.html with the active hero banner's <link rel=preload>
 * and slide data inlined, so a phone starts downloading the Largest Contentful
 * Paint image while it is still parsing the HTML — not after the settings
 * request has come back (~1 s on 4G). .htaccess routes "/" here; every other
 * route still gets the static index.html.
 *
 * Fails safe: any error serves the plain index.html.
 */
$html = @file_get_contents(__DIR__ . '/index.html');
if ($html === false) {
    http_response_code(500);
    exit;
}
$inject = '';
try {
    require_once __DIR__ . '/api/config.php';
    require_once __DIR__ . '/api/middleware/cache.php';
    $slides = cacheGet('boot:hero_slides');
    if (!is_array($slides)) {
        $stmt = getDB()->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'hero_slides'");
        $stmt->execute();
        $slides = json_decode((string) $stmt->fetchColumn(), true);
        if (!is_array($slides)) {
            $slides = [];
        }
        cacheSet('boot:hero_slides', $slides, 120);
    }
    $first = null;
    foreach ($slides as $s) {
        if (is_array($s) && !empty($s['isActive']) && !empty($s['image']) && is_string($s['image'])) {
            $first = $s;
            break;
        }
    }
    if ($first) {
        $img = $first['image'];
        // Same srcset/sizes the boot script and the React <img> build, so the
        // browser reuses this one download for all three.
        $q = strpos($img, '?');
        $path = $q !== false ? substr($img, 0, $q) : $img;
        parse_str($q !== false ? substr($img, $q + 1) : '', $p);
        $iw = (int) ($p['iw'] ?? 0);
        $widths = array_values(array_filter(array_map('intval', explode(',', (string) ($p['v'] ?? ''))), fn ($w) => $w > 0 && $w < $iw));
        sort($widths);
        $sizes = '(min-width: 1024px) 1248px, 60vw';
        if ($iw > 0 && $widths && preg_match('#^(/(?:[^/?\#]+/)*)([^/?\#]+?)(?:\.ll)?\.(?:jpe?g|png|gif|webp)$#i', $path, $m)) {
            $set = [];
            foreach ($widths as $w) {
                $set[] = $m[1] . $m[2] . '.w' . $w . '.webp ' . $w . 'w';
            }
            $set[] = $path . ' ' . $iw . 'w';
            $inject .= '<link rel="preload" as="image" fetchpriority="high" imagesrcset="' . htmlspecialchars(implode(', ', $set), ENT_QUOTES) . '" imagesizes="' . $sizes . '">';
        } elseif (preg_match('#^(/|https://)#', $img)) {
            $inject .= '<link rel="preload" as="image" fetchpriority="high" href="' . htmlspecialchars($img, ENT_QUOTES) . '">';
        }
        $inject .= '<script>window.__imBootHero=' . json_encode($first, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>';
        // The shell <img> itself, parsed with the HTML: a script-inserted image is
        // sometimes not registered as the LCP candidate by Chrome; a parser one is.
        $attrs = isset($set)
            ? 'src="' . htmlspecialchars($path, ENT_QUOTES) . '" srcset="' . htmlspecialchars(implode(', ', $set), ENT_QUOTES) . '" sizes="' . $sizes . '" width="' . $iw . '" height="' . (int) ($p['ih'] ?? 0) . '"'
            : (preg_match('#^(/|https://)#', $img) ? 'src="' . htmlspecialchars($img, ENT_QUOTES) . '"' : '');
        if ($attrs !== '') {
            $shellImg = '<img ' . $attrs . ' alt="" fetchpriority="high" decoding="async" style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain">';
            $html = str_replace('<div id="boot-hero" style="aspect-ratio:5/2;border-radius:12px;background:#f1f5f9;overflow:hidden"></div>',
                '<div id="boot-hero" style="aspect-ratio:5/2;border-radius:12px;background:#f1f5f9;overflow:hidden;position:relative">' . $shellImg . '</div>', $html);
        }
    }
} catch (Throwable $e) {
    $inject = '';
}

// After config.php, which sets JSON/API headers on include.
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
if ($inject !== '') {
    $html = preg_replace('#<meta name="viewport"[^>]*>#', '$0' . $inject, $html, 1);
}
echo $html;

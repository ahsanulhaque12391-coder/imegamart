<?php
/**
 * boot.php answers every page URL of the shop: a 404 status for a path the app
 * has no page for, a title, description and canonical of its own for each page it
 * has, and the hero banner inlined on "/". This runs the real file on the real
 * index.html — one PHP process per request, config.php and the cache stubbed, no
 * database. prerender.php, which answers link-preview bots, is run the same way.
 */

T::group('boot.php: status, canonical and hero per route');

$brDir = sys_get_temp_dir() . '/boot_routes_' . getmypid();
@mkdir($brDir . '/api/middleware', 0700, true);
@mkdir($brDir . '/api/utils', 0700, true);
copy(__DIR__ . '/../../public/api/utils/image_variants.php', $brDir . '/api/utils/image_variants.php');
copy(__DIR__ . '/../../public/api/utils/page_head.php', $brDir . '/api/utils/page_head.php');
copy(__DIR__ . '/../../public/boot.php', $brDir . '/boot.php');
copy(__DIR__ . '/../../public/prerender.php', $brDir . '/prerender.php');
copy(__DIR__ . '/../../index.html', $brDir . '/index.html');
file_put_contents($brDir . '/api/middleware/cache.php', '<?php function cacheGet($k) { return null; } function cacheSet($k, $v, $t = 300) {}');
file_put_contents($brDir . '/api/config.php', <<<'PHP'
<?php
define('SITE_DOMAIN', 'https://shop.test/');
header('Content-Type: application/json'); // the real one does; boot.php must override it
function getDB()
{
    if (BOOT_DB_DOWN) {
        if (BOOT_DB_DOWN === 'exit') { // what the real getDB() does when it cannot connect
            http_response_code(503);
            echo '{"success":false}';
            exit;
        }
        throw new RuntimeException('database is down');
    }
    return new class extends PDO {
        public function __construct() {}
        public function query($sql, $mode = null, ...$args): PDOStatement|false { return $this->prepare($sql); }
        public function prepare($sql, $options = []): PDOStatement|false
        {
            return new class($sql) extends PDOStatement {
                private $sql;
                private $arg;
                public function __construct($sql) { $this->sql = $sql; }
                public function execute($args = []): bool { $this->arg = $args[0] ?? null; return true; }
                public function fetchColumn($column = 0): mixed
                {
                    return json_encode([['isActive' => true, 'image' => '/uploads/hero/a.webp?iw=1600&ih=640&v=640,960']]);
                }
                public function fetch($mode = PDO::FETCH_DEFAULT, $orientation = PDO::FETCH_ORI_NEXT, $offset = 0): mixed
                {
                    // Case-insensitive, like the live tables' collation.
                    if (str_contains($this->sql, 'FROM categories')) {
                        return strcasecmp((string) $this->arg, 'kids-games') === 0
                            ? ['name' => 'Kids&#39; Games &amp; Puzzles', 'slug' => 'kids-games', 'image_url' => '/uploads/c/games.webp']
                            : false;
                    }
                    if (!str_contains($this->sql, 'FROM products')) {
                        return false;
                    }
                    return strcasecmp((string) $this->arg, 'Music-Bouncer') === 0
                        ? ['slug' => 'Music-Bouncer', 'name' => 'Kids&#39; Bouncer', 'images' => '["/uploads/p/b.webp?iw=1200&ih=1200&v=480,960"]']
                        : false;
                }
            };
        }
    };
}
PHP);
file_put_contents($brDir . '/run.php', <<<'PHP'
<?php
define('BOOT_DB_DOWN', $argv[2] ?? '');
$_SERVER['REQUEST_URI'] = $argv[1];
parse_str((string) parse_url($argv[1], PHP_URL_QUERY), $_GET);
ob_start();
// Registered from inside a shutdown function so it runs after boot.php's own.
register_shutdown_function(fn () => register_shutdown_function(function () {
    $html = ob_get_clean();
    echo json_encode(['code' => http_response_code() ?: 200, 'html' => $html]);
}));
require __DIR__ . '/' . ($argv[3] ?? 'boot.php');
PHP);

// [status, canonical, og:url, html]
$brGet = function (string $uri, string $dbDown = '', string $file = 'boot.php') use ($brDir): array {
    $out = shell_exec(implode(' ', array_map('escapeshellarg', [PHP_BINARY, $brDir . '/run.php', $uri, $dbDown, $file])));
    $r = json_decode((string) $out, true) ?: ['code' => 0, 'html' => ''];
    preg_match('#<link rel="canonical" data-rh="true" href="([^"]*)#', $r['html'], $c);
    preg_match('#<meta property="og:url" data-rh="true" content="([^"]*)#', $r['html'], $o);
    return [$r['code'], $c[1] ?? null, $o[1] ?? null, $r['html']];
};

// The template's own canonical: the build replaces this placeholder with the site origin.
$brHome = '__SITE_ORIGIN__';

[$code, $canon, $ogUrl, $html] = $brGet('/');
T::same(200, $code, 'home is a page');
T::same([$brHome, $brHome], [$canon, $ogUrl], 'home keeps the template canonical, even with a hero slide (its image path must not leak into it)');
T::ok(strpos($html, 'imagesrcset="/uploads/hero/a.w640.webp 640w, /uploads/hero/a.w960.webp 960w, /uploads/hero/a.webp 1600w"') !== false, 'home preloads the hero banner');
T::ok((bool) preg_match('#<div id="boot-hero" style="[^"]*;position:relative"><img src="/uploads/hero/a\.webp" srcset="[^"]+" sizes="[^"]+" width="1600" height="640"#', $html), 'home has the hero <img> in the shell box, whatever the box is styled like');
T::ok(strpos($html, 'window.__imBootHero={') !== false, 'home inlines the slide for the boot script');

[$code, $canon, $ogUrl] = $brGet('/shop');
T::same([200, 'https://shop.test/shop', 'https://shop.test/shop'], [$code, $canon, $ogUrl], 'a known page gets its own canonical and og:url');
[$code, $canon, , $html] = $brGet('/Shop/?utm_source=x');
T::same([200, 'https://shop.test/shop'], [$code, $canon], 'case, trailing slash and query string do not change the page');
T::ok(strpos($html, 'window.__imBootHero=') === false, 'only home carries the hero');

[$code, $canon, , $html] = $brGet('/product/MUSIC-bouncer');
T::same([200, 'https://shop.test/product/music-bouncer'], [$code, $canon], 'a product is found in any case and canonicalised to lower case');
T::ok(strpos($html, "<title>Kids' Bouncer | I Mega Mart</title>") !== false, 'a product page has its own title before the app runs');
T::ok(strpos($html, '<div class="boot-photo"><div><img src="/uploads/p/b.webp?iw=1200&amp;ih=1200&amp;v=480,960" srcset="/uploads/p/b.w480.webp 480w, /uploads/p/b.w960.webp 960w" sizes="') !== false
    && strpos($html, 'id="boot-hero"') === false && strpos($html, '</div></div>', strpos($html, 'boot-photo')) !== false, 'and its photo, in place of the home page banner, no larger than the gallery asks for');
T::ok(strpos($html, 'window.__imBootPhoto={"slug":"music-bouncer"') !== false, 'whose address is left for the app');
[$code, $canon] = $brGet('/product/no-such-product');
T::same([404, $brHome], [$code, $canon], 'an unknown product is a 404');
foreach (['/terms', '/about', '/wishlist', '/compare'] as $brPage) {
    [$code, $canon] = $brGet($brPage);
    T::same([200, 'https://shop.test' . $brPage], [$code, $canon], $brPage . ' is a page');
}
[$code] = $brGet('/no/such/page');
T::same(404, $code, 'an unknown path is a 404');

[$code, , , $html] = $brGet('/', 'down');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '__imBootHero=') === false, 'database down: home is still served, without the hero');
[$code] = $brGet('/product/anything', 'down');
T::same(200, $code, 'database down: a product page is not turned into a 404');
[$code] = $brGet('/no-such-page', 'down');
T::same(404, $code, 'database down: an unknown path is still a 404');

// The real getDB() does not throw when it cannot connect: it prints a JSON 503 and exits.
[$code, , , $html] = $brGet('/', 'exit');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '"success"') === false, 'database unreachable: home is the shell, not the JSON error');
[$code, , , $html] = $brGet('/product/anything', 'exit');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '"success"') === false, 'database unreachable: a product page is the shell, not the JSON error');
[$code] = $brGet('/no-such-page', 'exit');
T::same(404, $code, 'database unreachable: an unknown path is still a 404');

T::group('boot.php: every page says what it is before the app runs');
require_once __DIR__ . '/../../public/api/utils/page_head.php';
/** The words a crawler reads: [title, description, og:title, og:description, twitter:title, twitter:description]. */
$brWords = static function (string $html): array {
    $words = [];
    foreach (['#<title>([^<]*)</title>#', '#<meta name="description"[^>]* content="([^"]*)#', '#<meta property="og:title"[^>]* content="([^"]*)#',
        '#<meta property="og:description"[^>]* content="([^"]*)#', '#<meta name="twitter:title"[^>]* content="([^"]*)#', '#<meta name="twitter:description"[^>]* content="([^"]*)#'] as $tag) {
        $words[] = preg_match($tag, $html, $m) ? html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5) : null;
    }
    return $words;
};
[, , , $brHomeHtml] = $brGet('/');
foreach (PAGE_HEAD as $brPage => [$brTitle, $brText]) {
    [$code, $canon, , $html] = $brGet($brPage);
    T::same([200, "https://shop.test$brPage", [$brTitle, $brText, $brTitle, $brText, $brTitle, $brText]], [$code, $canon, $brWords($html)], "$brPage has its own title and description");
}
T::same($brWords($brHomeHtml), $brWords($brGet('/cart')[3]), 'a page without words of its own keeps the shop\'s');
$brGames = ['Kids\' Games & Puzzles | I Mega Mart', 'Shop Kids\' Games & Puzzles at I Mega Mart. Cash on delivery, nationwide delivery.'];
[$code, $canon, $ogUrl, $html] = $brGet('/shop?cat=kids-games&sort=price_asc');
T::same([200, 'https://shop.test/shop?cat=kids-games', 'https://shop.test/shop?cat=kids-games', $brGames], [$code, $canon, $ogUrl, array_slice($brWords($html), 0, 2)], 'a category page is that category, whatever else is in the address');
T::ok(strpos($html, "<title>Kids' Games &amp; Puzzles | I Mega Mart</title>") !== false, 'its stored name is not escaped twice');
foreach (['cat=no-such-category', 'cat=KIDS-GAMES', 'cat=', 'cat[]=kids-games'] as $brQuery) {
    [$code, $canon, , $html] = $brGet("/shop?$brQuery");
    T::same([200, 'https://shop.test/shop', PAGE_HEAD['/shop'][0]], [$code, $canon, $brWords($html)[0]], "?$brQuery is the whole shop, as on the page");
}
[$code, $canon, , $html] = $brGet('/shop?cat=kids-games', 'down');
T::same([200, 'https://shop.test/shop'], [$code, $canon], 'database down: the shop page is still served');
[$code, , , $html] = $brGet('/shop?cat=kids-games', 'exit');
T::ok($code === 200 && strpos($html, '<div id="root">') !== false && strpos($html, '"success"') === false, 'database unreachable: the shell, not the JSON error');

T::group('prerender.php: a link preview names the page that was shared');
/** [title, og:url, og:image] as a link-preview bot gets them. */
$brPreview = static function (string $uri) use ($brGet): array {
    $html = $brGet($uri, '', 'prerender.php')[3];
    preg_match('#<title>([^<]*)#', $html, $t);
    preg_match('#<meta property="og:url" content="([^"]*)#', $html, $u);
    preg_match('#<meta property="og:image" content="([^"]*)#', $html, $i);
    return [html_entity_decode($t[1] ?? '', ENT_QUOTES | ENT_HTML5), $u[1] ?? null, $i[1] ?? null];
};
T::same([$brGames[0], 'https://shop.test/shop?cat=kids-games', 'https://shop.test/uploads/c/games.webp'], $brPreview('/shop?cat=kids-games'), 'a category link opens that category');
T::same([PAGE_HEAD['/shop'][0], 'https://shop.test/shop'], array_slice($brPreview('/shop?cat=no-such-category'), 0, 2), 'an unknown one opens the shop');
T::same([PAGE_HEAD['/contact'][0], 'https://shop.test/contact'], array_slice($brPreview('/contact/'), 0, 2), 'the contact page is the contact page');
T::same(['I Mega Mart', 'https://shop.test/'], array_slice($brPreview('/'), 0, 2), 'and home is the shop');

foreach (['/api/middleware/cache.php', '/api/utils/image_variants.php', '/api/utils/page_head.php', '/api/config.php', '/run.php', '/boot.php', '/prerender.php', '/index.html'] as $brFile) {
    @unlink($brDir . $brFile);
}
@rmdir($brDir . '/api/middleware');
@rmdir($brDir . '/api/utils');
@rmdir($brDir . '/api');
@rmdir($brDir);

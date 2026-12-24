<?php
/**
 * boot.php answers every page URL of the shop: with the page's own title, description, address and
 * first screen in the HTML, a redirect for the links from before December 2026, and a 404 status
 * for a path the app has no page for. This runs the real file on the real index.html, one PHP
 * process per request, with config.php and the cache stubbed and a handful of rows as database.
 */

require_once __DIR__ . '/../../public/api/utils/first_page.php';

$brPublic = __DIR__ . '/../../public';
$brDir = sys_get_temp_dir() . '/boot_routes_' . getmypid();
foreach (['/api/middleware', '/api/utils', '/assets'] as $brSub) {
    @mkdir($brDir . $brSub, 0700, true);
}
foreach (['/boot.php', ...array_map(fn ($f) => '/api/utils/' . basename($f), glob("$brPublic/api/utils/*.{php,json}", GLOB_BRACE))] as $brFile) {
    copy($brPublic . $brFile, $brDir . $brFile);
}
copy(__DIR__ . '/../../index.html', $brDir . '/index.html');
file_put_contents($brDir . '/assets/pages.json', '{"ShopPage":["/assets/ShopPage-abc.js","/assets/Price-def.js"]}');
file_put_contents($brDir . '/api/middleware/cache.php', '<?php function cacheGet($k) { return null; } function cacheSet($k, $v, $t = 300) {} function cacheInvalidate($p) {}');
file_put_contents($brDir . '/api/config.php', <<<'PHP'
<?php
define('SITE_DOMAIN', 'https://shop.test/');
header('Content-Type: application/json'); // the real one does; boot.php must override it
/** What the shop's queries find. Slugs are compared without regard to case, like the live tables. */
function bootRows(string $sql, array $args): array
{
    $bouncer = ['id' => 7, 'slug' => 'Music-Bouncer', 'name' => 'Kids&#39; Bouncer', 'price' => '1850.00', 'original_price' => '2500.00', 'stock' => 12, 'is_trending' => 1, 'sku' => 'IMM-7', 'brand' => 'Monglee',
        'category' => 'Kids&#39; Games &amp; Puzzles', 'category_slug' => 'kids-games', 'images' => '["/uploads/p/b.webp?iw=1200&ih=1200&v=480,960"]', 'short_description' => 'Soft <seat> & music', 'description' => "First line.\nSecond line.",
        'box_contents' => '["Bouncer","Manual"]', 'created_at' => '2026-01-02 03:04:05'];
    $ball = ['id' => 8, 'slug' => 'table-ball', 'name' => 'Table Ball', 'price' => '990.00', 'original_price' => null, 'stock' => 0, 'category' => 'Toys', 'category_slug' => 'toys', 'images' => '[]', 'created_at' => '2026-01-01 00:00:00'];
    $games = ['id' => 3, 'name' => 'Kids&#39; Games &amp; Puzzles', 'slug' => 'kids-games', 'image_url' => '/uploads/c/games.webp?iw=400&ih=400', 'is_active' => 1, 'sort_order' => 1, 'parent_id' => null];
    $toys = ['id' => 4, 'name' => 'Toys', 'slug' => 'toys', 'image_url' => '', 'is_active' => 1, 'sort_order' => 2, 'parent_id' => null];
    $bySlug = fn (array $rows) => array_values(array_filter($rows, fn ($r) => strcasecmp($r['slug'], (string) ($args[0] ?? '')) === 0));
    return match (true) {
        str_contains($sql, 'SHOW COLUMNS FROM products') => array_map(fn ($c) => ['Field' => $c], ['box_contents', 'faqs', 'seo_title']),
        str_contains($sql, 'COUNT(*) FROM products') => [[count(str_contains($sql, 'slug = ?') ? $bySlug([$bouncer, $ball]) : [$bouncer, $ball])]],
        str_contains($sql, 'FROM products') => str_contains($sql, 'slug = ?') ? $bySlug([$bouncer, $ball]) : [$bouncer, $ball],
        str_contains($sql, 'FROM categories') => str_contains($sql, 'slug = ?') ? $bySlug([$games, $toys]) : [$games, $toys],
        str_contains($sql, 'FROM reviews') => [['n' => 2, 'average' => '4.5']],
        str_contains($sql, 'FROM site_settings') && str_contains($sql, 'hero_slides') => [
            'hero_slides' => json_encode([['isActive' => false, 'image' => '/uploads/hero/off.webp'], ['isActive' => true, 'image' => '/uploads/hero/a.webp?iw=1600&ih=640&v=640,960']]),
            'delivery_charges' => json_encode(['insideDhaka' => 80, 'suburbDhaka' => 100, 'outsideDhaka' => 130, 'freeDeliveryMinAmount' => 1500]),
            'contact_info' => json_encode(['phone' => '01700000001', 'email' => 'hello@shop.test']),
        ],
        default => [],
    };
}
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
        public function query($sql, $mode = null, ...$args): PDOStatement|false { $stmt = $this->prepare($sql); $stmt->execute(); return $stmt; }
        public function prepare($sql, $options = []): PDOStatement|false
        {
            return new class($sql) extends PDOStatement {
                private $sql;
                private $rows = [];
                public function __construct($sql) { $this->sql = $sql; }
                public function execute($args = []): bool { $this->rows = bootRows($this->sql, $args ?? []); return true; }
                public function fetch($mode = PDO::FETCH_DEFAULT, $orientation = PDO::FETCH_ORI_NEXT, $offset = 0): mixed { return array_shift($this->rows) ?? false; }
                public function fetchAll($mode = PDO::FETCH_DEFAULT, ...$args): array { return $this->rows; }
                public function fetchColumn($column = 0): mixed { return array_values($this->rows[0] ?? [false])[0]; }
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
require __DIR__ . '/boot.php';
PHP);

/** One request: code, html, and what a crawler reads in it (canonical, og:url, robots, title, description, h1, moved: where a 301 leads). */
$brGet = function (string $uri, string $dbDown = '') use ($brDir): array {
    $out = shell_exec(implode(' ', array_map('escapeshellarg', [PHP_BINARY, $brDir . '/run.php', $uri, $dbDown])));
    $r = json_decode((string) $out, true) ?: ['code' => 0, 'html' => (string) $out];
    foreach ([
        'canonical' => '#<link rel="canonical" data-rh="true" href="([^"]*)#', 'og:url' => '#<meta property="og:url" data-rh="true" content="([^"]*)#', 'robots' => '#<meta name="robots"[^>]* content="([^"]*)#',
        'title' => '#<title>([^<]*)</title>#', 'og:title' => '#<meta property="og:title"[^>]* content="([^"]*)#', 'twitter:title' => '#<meta name="twitter:title"[^>]* content="([^"]*)#',
        'description' => '#<meta name="description"[^>]* content="([^"]*)#', 'og:description' => '#<meta property="og:description"[^>]* content="([^"]*)#', 'twitter:description' => '#<meta name="twitter:description"[^>]* content="([^"]*)#',
        'og:image' => '#<meta property="og:image"[^>]* content="([^"]*)#', 'h1' => '#<h1[^>]*>([^<]*)#', 'moved' => '#^<a href="([^"]*)">Moved</a>$#',
    ] as $name => $tag) {
        $r[$name] = preg_match($tag, $r['html'], $m) ? html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5) : null;
    }
    return $r;
};
$brIs = fn (array $r, string ...$names) => array_map(fn ($n) => $r[$n], $names);
$brHeads = pageHeads();
$brHome = '__SITE_ORIGIN__'; // the template's own canonical: the build replaces it with the site origin
$brIndex = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

T::group('boot.php: every page says what it is before the app runs');
foreach ($brHeads['head'] as $brPage => [$brTitle, $brText]) {
    $r = $brGet($brPage);
    $own = $brPage === '/' ? $brHome : "https://shop.test$brPage";
    T::same([200, $own, $own, $brHeads['private'][$brPage] ?? $brIndex, $brTitle, $brTitle, $brTitle, $brText, $brText, $brText],
        $brIs($r, 'code', 'canonical', 'og:url', 'robots', 'title', 'og:title', 'twitter:title', 'description', 'og:description', 'twitter:description'), "$brPage has its own title, description and address");
}
T::same([200, 'https://shop.test/shop'], $brIs($brGet('/Shop/?utm_source=x'), 'code', 'canonical'), 'letter case, a slash at the end and an ad\'s parameters do not change the page');
T::same(['All products', 'noindex, follow'], $brIs($brGet('/shop?sort=price_asc'), 'h1', 'robots'), 'a sorted view of the shop is no page of its own for search engines');
foreach (['/no/such/page', '/product/no-such-product', '/collections/no-such-category', '/shop/anything'] as $brPage) {
    T::same([404, $brHome, 'noindex, nofollow'], $brIs($brGet($brPage), 'code', 'canonical', 'robots'), "$brPage is a 404");
}

T::group('boot.php: the first screen is in the HTML');
foreach (['/shop' => 'All products', '/offers' => 'Offers', '/contact' => 'Contact us', '/faq' => 'FAQ', '/terms' => 'Terms & Conditions', '/about' => 'About Us', '/track-order' => 'Track your order', '/login' => 'Log in', '/wishlist' => 'Wishlist'] as $brPage => $brH1) {
    T::same($brH1, $brGet($brPage)['h1'], "$brPage starts with its own heading");
}
$html = $brGet('/')['html'];
T::ok(preg_match('#<img src="/uploads/hero/a\.webp\?[^"]*" srcset="/uploads/hero/a\.w640\.webp 640w, /uploads/hero/a\.w960\.webp 960w, /uploads/hero/a\.webp 1600w" sizes="([^"]+)" width="1600" height="640"[^>]*fetchpriority="high"#', $html, $m) === 1 && in_array(html_entity_decode($m[1]), FP_HERO_SIZES, true), 'home shows the first active banner, in the size the app asks for');
T::ok(str_contains($html, 'href="/collections/kids-games"') && str_contains($html, 'href="/product/music-bouncer"'), 'and links to the categories and products');
$html = $brGet('/shop')['html'];
T::ok(str_contains($html, '<h2>Kids&apos; Bouncer</h2><p>৳1,850<s>৳2,500</s></p>') && str_contains($html, '26% off') && str_contains($html, 'Out of stock'), 'the shop shows name, price, discount and stock of each product');
T::ok(str_contains($html, '<script>window.__immPage=["/assets/ShopPage-abc.js","/assets/Price-def.js"]</script>'), 'and names the files of this page, which load with the app');
T::same([1, 1], [substr_count($html, '<style>.b,'), substr_count($html, ' data-first>')], 'with one style and one picture to wait for');
$html = $brGet('/offers')['html'];
T::ok(str_contains($html, 'music-bouncer') && !str_contains($html, 'table-ball'), 'the offers are the products with a lower price');
$html = $brGet('/faq')['html'];
T::ok(str_contains($html, '৳130') && str_contains($html, 'orders of ৳1,500'), 'the FAQ has the shop\'s own delivery charges');
T::ok(!str_contains($brGet('/terms')['html'], '{{') && !str_contains($html, '{{'), 'no text is left with a gap');
T::ok(preg_match('#<script>try\{var bx=.*?</script>.*?<p style="--bf:calc\(var\(--bb,1\)\*0\.77 \+ var\(--bl\)\*0\.23\)">Checkout-এ#s', $brGet('/privacy-policy')['html']) === 1
    && !str_contains($brGet('/terms')['html'], '--bb'), 'Bangla texts get letters as wide as the Bangla web font\'s; a page without any measures nothing');
T::same(['', ' style="--bh:calc(var(--bb,1)*1 + var(--bt)*0)"'], [fpBangla('Baby Walker'), fpBangla('শিশু', 'h')], 'by their share of Bangla letters');
foreach (FP_APP as $brKind => $brPageFile) {
    T::ok(is_file(__DIR__ . "/../../src/pages/$brPageFile.tsx"), "$brKind is drawn by $brPageFile.tsx");
}

T::group('boot.php: a product');
$r = $brGet('/product/MUSIC-bouncer');
T::same([200, 'https://shop.test/product/music-bouncer', 'https://shop.test/product/music-bouncer', "Kids' Bouncer | I Mega Mart", "Kids' Bouncer", 'https://shop.test/uploads/p/b.webp', "Kids' Bouncer"],
    $brIs($r, 'code', 'canonical', 'og:url', 'title', 'og:title', 'og:image', 'h1'), 'is found in any letter case; its address, title and picture are its own');
T::ok(str_contains($r['html'], "<title>Kids' Bouncer | I Mega Mart</title>"), 'a name the admin saved as HTML is not escaped twice');
T::ok(str_contains($r['html'], '<img src="/uploads/p/b.webp?iw=1200&amp;ih=1200&amp;v=480,960" srcset="/uploads/p/b.w480.webp 480w, /uploads/p/b.w960.webp 960w" sizes="' . FP_PHOTO_SIZES), 'its photo is on the first screen, no larger than the gallery asks for');
T::ok(str_contains($r['html'], '৳1,850') && str_contains($r['html'], 'Soft &lt;seat&gt; &amp; music') && str_contains($r['html'], "First line.\nSecond line.") && str_contains($r['html'], '<li>Manual</li>'), 'with price, description and what is in the box');
preg_match_all('#<script type="application/ld\+json" data-rh="true">(.*?)</script>#s', $r['html'], $m);
$brLd = array_map(fn ($j) => json_decode($j, true), $m[1]);
$brProduct = array_values(array_filter($brLd, fn ($d) => $d['@type'] === 'Product'))[0] ?? [];
T::same(['1850', 'BDT', 'https://schema.org/InStock', 0, '4.5', '2', ['@type' => 'Brand', 'name' => 'Monglee']], [$brProduct['offers']['price'] ?? null, $brProduct['offers']['priceCurrency'] ?? null, $brProduct['offers']['availability'] ?? null,
    $brProduct['offers']['shippingDetails']['shippingRate']['value'] ?? null, $brProduct['aggregateRating']['ratingValue'] ?? null, $brProduct['aggregateRating']['reviewCount'] ?? null, $brProduct['brand'] ?? null], 'search engines read price, stock, free delivery and rating');
$brSteps = array_values(array_filter($brLd, fn ($d) => $d['@type'] === 'BreadcrumbList'))[0]['itemListElement'] ?? [];
T::same(['https://shop.test', 'https://shop.test/shop', 'https://shop.test/collections/kids-games', 'https://shop.test/product/music-bouncer'], array_column($brSteps, 'item'), 'and the way to it');
T::ok(str_contains($r['html'], '<meta property="product:price:amount" data-rh="true" content="1850">') && str_contains($r['html'], '<meta property="product:sale_price:amount"') && str_contains($r['html'], '<meta property="product:availability" data-rh="true" content="in stock">'), 'link previews too');
T::ok(str_contains($r['html'], 'window.__imBootPhoto={"slug":"music-bouncer"'), 'the photo\'s address is left for the app');
$r = $brGet('/product/table-ball');
T::ok($r['code'] === 200 && str_contains($r['html'], 'Out of stock') && str_contains($r['html'], 'https://schema.org/OutOfStock') && !str_contains($r['html'], 'product:sale_price'), 'one without photo, discount and stock is a page too');

T::group('boot.php: a category');
$brGames = ["Kids' Games & Puzzles | I Mega Mart", "Shop Kids' Games & Puzzles at I Mega Mart. Cash on delivery, nationwide delivery."];
foreach (['/collections/kids-games', '/collections/KIDS-games/'] as $brPage) {
    $r = $brGet($brPage);
    T::same([200, 'https://shop.test/collections/kids-games', 'https://shop.test/collections/kids-games', ...$brGames, "Kids' Games & Puzzles", 'https://shop.test/uploads/c/games.webp', $brIndex],
        $brIs($r, 'code', 'canonical', 'og:url', 'title', 'description', 'h1', 'og:image', 'robots'), "$brPage is that category");
}
T::ok(str_contains($r['html'], '/product/music-bouncer') && !str_contains($r['html'], '/product/table-ball'), 'with its own products');
T::same(['https://shop.test/collections/kids-games', 'noindex, follow'], $brIs($brGet('/collections/kids-games?sort=price_asc'), 'canonical', 'robots'), 'a sorted view belongs to it');

T::group('boot.php: links from before December 2026');
foreach ([
    '/shop?cat=kids-games' => '/collections/kids-games',
    '/shop?cat=KIDS-GAMES' => '/collections/kids-games',
    '/shop?cat=kids-games&fbclid=IwAR0%2Bx&sort=price_asc' => '/collections/kids-games?fbclid=IwAR0%2Bx&sort=price_asc',
    '/shop?utm_source=fb&cat=kids-games' => '/collections/kids-games?utm_source=fb',
    '/shop?offer=1' => '/offers',
    '/Shop/?offer=1&cat=&utm_campaign=eid' => '/offers?utm_campaign=eid',
    '/collections' => '/shop',
] as $brPage => $brTo) {
    T::same([301, $brTo], $brIs($brGet($brPage), 'code', 'moved'), "$brPage leads to $brTo");
}
foreach (['/shop?cat=no-such-category', '/shop?cat=', '/shop?cat[]=kids-games', '/shop?offer=0', '/shop?cat=kids-games%00'] as $brPage) {
    T::same([200, 'https://shop.test/shop', $brHeads['head']['/shop'][0]], $brIs($brGet($brPage), 'code', 'canonical', 'title'), "$brPage is the whole shop");
}

T::group('boot.php: without a database a visitor still gets the page');
foreach (['down' => 'database down', 'exit' => 'database unreachable'] as $brWay => $brName) { // the real getDB() prints a JSON 503 and ends the request
    foreach (['/' => 200, '/product/anything' => 200, '/collections/anything' => 200, '/shop?cat=kids-games' => 200, '/terms' => 200, '/no-such-page' => 404] as $brPage => $brCode) {
        $r = $brGet($brPage, $brWay);
        T::ok($r['code'] === $brCode && str_contains($r['html'], '<div id="root">') && str_contains($r['html'], '__immShellPaint') && !str_contains($r['html'], '"success"'), "$brName: $brPage is served, with status $brCode");
    }
}

foreach (array_reverse(iterator_to_array(new RecursiveIteratorIterator(new RecursiveDirectoryIterator($brDir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::SELF_FIRST), false)) as $brFile) {
    $brFile->isDir() ? rmdir((string) $brFile) : unlink((string) $brFile);
}
rmdir($brDir);

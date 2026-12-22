<?php
/**
 * The Meta and Google product feeds on the local site: every colour of a product
 * can be told apart, shows its own photo, and names read as people wrote them.
 */

$fdBase = rtrim(getenv('TEST_BASE_URL') ?: 'http://localhost:8090', '/');
try {
    $fdDb = new PDO('mysql:host=127.0.0.1;dbname=imegamart_local;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $fdUp = @file_get_contents("$fdBase/api/product-feed.php") !== false;
} catch (PDOException $e) {
    $fdUp = false;
}
if (!$fdUp) {
    T::group('http/feeds: SKIPPED (no local site with database)');
    return;
}
$fdDb->exec('DELETE FROM products WHERE id = 9002');
$fdDb->prepare("INSERT INTO products (id, name, slug, short_description, price, stock, images, variants) VALUES (9002, 'Bell &amp; Ball', 'bell-ball', ?, 300, 6, ?, ?)")->execute([
    '<p>Soft&nbsp;ball &amp; bell</p>', '["/uploads/main.webp","/uploads/red.webp"]',
    '[{"size":"","color":"Red","stock":2,"image":"/uploads/red.webp"},{"size":"XL","color":"Blue","stock":0}]',
]);
$fdItems = static function (string $feed) use ($fdBase): array {
    $items = [];
    foreach (simplexml_load_string((string) file_get_contents("$fdBase/api/$feed"))->channel->item as $item) {
        $g = $item->children('http://base.google.com/ns/1.0');
        if ((string) $g->item_group_id === '9002') {
            $items[] = [(string) $g->id, (string) $g->title, (string) $g->color, (string) $g->size, basename((string) $g->image_link), str_replace("\u{a0}", ' ', (string) $g->description), count($g->additional_image_link)];
        }
    }
    return $items;
};
$fdWant = [
    ['9002-1', 'Bell & Ball — Red', 'Red', '', 'red.webp', 'Soft ball & bell', 1],
    ['9002-2', 'Bell & Ball — XL / Blue', 'Blue', 'XL', 'main.webp', 'Soft ball & bell', 1],
];
T::group('http/feeds: colours can be told apart');
T::same($fdWant, $fdItems('product-feed.php'), 'Meta');
T::same($fdWant, $fdItems('google-feed.php'), 'Google');
$fdDb->exec('DELETE FROM products WHERE id = 9002');

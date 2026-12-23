<?php
/**
 * Title, description and address of the shop's pages. The words are in page_head.json, which the
 * app's pages read too (src/components/seo/PageHead.tsx). boot.php puts them in the first HTML
 * and prerender.php in link previews, so nobody is told that the contact page is the home page.
 */

/** @return array{head: array<string, array{0:string, 1:string}>, private: array<string, string>} */
function pageHeads(): array
{
    static $pages = null;
    return $pages ??= json_decode((string) file_get_contents(__DIR__ . '/page_head.json'), true) ?: ['head' => [], 'private' => []];
}

/** The page of one category. Any letter case opens it; its own address has the case of the stored slug. */
function categoryPath(string $slug): string
{
    return '/collections/' . rawurlencode($slug);
}

/**
 * @return array{title:string, description:string, path:string, image:?string, id:int, name:string, slug:string}|null
 */
function categoryPageHead(PDO $pdo, string $slug): ?array
{
    $stmt = $pdo->prepare('SELECT id, name, slug, image_url FROM categories WHERE slug = ? LIMIT 1');
    $stmt->execute([$slug]);
    $category = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$category || strcasecmp((string) $category['slug'], $slug) !== 0) {
        return null;
    }
    return [
        'title' => "{$category['name']} | I Mega Mart",
        'description' => "Shop {$category['name']} at I Mega Mart. Cash on delivery, nationwide delivery.",
        'path' => categoryPath((string) $category['slug']),
        'image' => $category['image_url'] ?: null,
        'id' => (int) ($category['id'] ?? 0),
        'name' => (string) $category['name'],
        'slug' => (string) $category['slug'],
    ];
}

/**
 * Until December 2026 a category was /shop?cat=SLUG and the offers /shop?offer=1. Those links are
 * in ads, posts and search results, so they lead to the page's own address for good, with
 * whatever else the link carried (fbclid, utm_…, a sort order).
 *
 * @param callable(): PDO $db
 * @return string|null the new address, or null when this is not such a link
 */
function oldShopLink(callable $db, string $route, array $get, string $queryString): ?string
{
    if ($route === '/collections') {
        return '/shop'; // the address somebody gets by cutting off the end
    }
    if ($route !== '/shop') {
        return null;
    }
    $cat = $get['cat'] ?? null;
    if (is_string($cat) && $cat !== '') {
        // A category that does not exist (any more) still shows the whole shop.
        $path = categoryPageHead($db(), $cat)['path'] ?? null;
        $done = ['cat'];
    } else {
        $path = ($get['offer'] ?? '') === '1' ? '/offers' : null;
        $done = ['cat', 'offer'];
    }
    if ($path === null) {
        return null;
    }
    $rest = array_filter(explode('&', $queryString), fn ($pair) => $pair !== '' && !in_array(urldecode(explode('=', $pair, 2)[0]), $done, true));
    return $path . ($rest ? '?' . implode('&', $rest) : '');
}

/** A shop page narrowed down by the visitor: a view of a page, not a page of its own for search engines. */
function shopIsFiltered(array $get): bool
{
    foreach (['search', 'stock', 'offer', 'min', 'max', 'sort'] as $key) {
        if (is_string($get[$key] ?? null) && $get[$key] !== '' && [$key, $get[$key]] !== ['sort', 'default']) {
            return true;
        }
    }
    return (int) (is_string($get['page'] ?? null) ? $get['page'] : 0) > 1;
}

<?php
/**
 * Title and description of the pages that have words of their own, the same as the page sets
 * with Helmet once the app runs (src/pages/*.tsx; src/test/pageHead.test.tsx compares them).
 * boot.php puts them in the first HTML and prerender.php in link previews, so nobody is told
 * that the contact page is the home page.
 */

const PAGE_HEAD = [
    '/shop' => ['All products | I Mega Mart', 'Shop all products at I Mega Mart. Cash on delivery.'],
    '/contact' => ['Contact | I Mega Mart', 'Contact I Mega Mart by phone, email or WhatsApp.'],
    '/faq' => ['FAQ | I Mega Mart', 'I Mega Mart FAQ: ordering, delivery, payment and returns.'],
    '/about' => ['About I Mega Mart (immbd.com) | I Mega Mart', 'About I Mega Mart (immbd.com): baby and kids products online shop delivering across Bangladesh. Business and contact details.'],
    '/track-order' => ['Track Your Order | I Mega Mart', 'Track your order status. Search by Order ID and phone number.'],
    '/terms' => ['Terms & Conditions | I Mega Mart', 'Terms and conditions for ordering from I Mega Mart: orders, prices, payment, delivery, returns and refunds.'],
    '/shipping-policy' => ['Shipping Policy | I Mega Mart', 'I Mega Mart shipping policy: delivery times, charges and process.'],
    '/return-policy' => ['Return Policy | I Mega Mart', 'I Mega Mart return policy: 7-day returns, conditions and process.'],
    '/refund-policy' => ['Refund Policy | I Mega Mart', 'I Mega Mart refund policy: refund timelines and methods.'],
    '/privacy-policy' => ['Privacy Policy | I Mega Mart', 'How I Mega Mart uses and protects your information.'],
];

/**
 * The shop page of one category (/shop?cat=SLUG). A slug is matched letter for letter, as the
 * page does; for any other value the page is the whole shop, and so is this.
 *
 * @return array{title:string, description:string, query:string, image:?string}|null
 */
function categoryPageHead(PDO $pdo, string $slug): ?array
{
    $stmt = $pdo->prepare('SELECT name, slug, image_url FROM categories WHERE slug = ? LIMIT 1');
    $stmt->execute([$slug]);
    $category = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$category || $category['slug'] !== $slug) {
        return null;
    }
    return [
        'title' => "{$category['name']} | I Mega Mart",
        'description' => "Shop {$category['name']} at I Mega Mart. Cash on delivery, nationwide delivery.",
        'query' => '?cat=' . rawurlencode($slug),
        'image' => $category['image_url'] ?: null,
    ];
}

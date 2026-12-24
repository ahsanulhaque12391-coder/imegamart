<?php
// On a COPY of the shop's data, without any network: every product and colour ordered, the three delivery
// areas, cancel all, an admin sign-in, and the pages.
$site = '/home/immlbdc1/immbd.com'; $base = 'http://127.0.0.1';
require $site . '/public_html/api/config.php';
require_once $site . '/public_html/api/utils/order_change.php';
$pdo = getDB();
if ($pdo->query('SELECT DATABASE()')->fetchColumn() !== 'immbd_rehearsal') { exit("not the test copy, nothing done\n"); }
$http = static function (string $path, ?array $body = null, array $more = []) use ($base): array {
    $ctx = stream_context_create(['http' => ['method' => $body === null ? 'GET' : 'POST', 'ignore_errors' => true, 'timeout' => 30, 'follow_location' => 0,
        'header' => implode("\r\n", array_merge(['Host: immbd.com', 'X-Forwarded-Proto: https', 'Content-Type: application/json'], $more)),
        'content' => $body === null ? '' : json_encode($body, JSON_UNESCAPED_UNICODE)]]);
    $raw = (string) @file_get_contents($base . $path, false, $ctx);
    preg_match('/ (\d{3})/', $http_response_header[0] ?? '', $m);
    return [(int) ($m[1] ?? 0), $raw, $http_response_header ?? []];
};
$snap = static fn (): array => $pdo->query('SELECT id, stock, variants FROM products ORDER BY id')->fetchAll(PDO::FETCH_UNIQUE | PDO::FETCH_ASSOC);
$fresh = static function () use ($pdo): void { $pdo->exec('DELETE FROM order_guard_attempts'); array_map('unlink', glob(sys_get_temp_dir() . '/rate_limits/*') ?: []); };
$areas = [['ঢাকা', 'inside_dhaka', 60, 'inside_dhaka'], ['ঢাকা', 'sub_dhaka', 100, 'sub_dhaka'], ['গাজীপুর', 'outside_dhaka', 130, 'outside_dhaka'], ['ঢাকা', '', 60, 'inside_dhaka'], ['গাজীপুর', 'inside_dhaka', 130, 'outside_dhaka']];
$start = $snap(); $placed = []; $n = $good = $paid = $free = 0;
foreach ($start as $id => $p) {
    $labels = array_values(array_filter(array_map(static fn ($v) => is_array($v) ? orderVariantLabel($v) : '', json_decode((string) $p['variants'], true) ?: [])));
    foreach ($labels ?: [''] as $label) {
        $fresh(); $before = $snap()[$id]; [$district, $zone, $rate, $want] = $areas[$n % 5]; $n++;
        [$code, $raw] = $http('/api/orders.php', ['customerName' => 'Rahima Khatun', 'customerPhone' => '0171' . (2845633 + 41 * $n), 'district' => $district, 'zone' => $zone,
            'address' => 'House 7, College Road', 'payment' => 'cod', 'items' => [['productId' => (string) $id, 'quantity' => 1, 'variant' => $label]]]);
        $oid = json_decode($raw, true)['orderId'] ?? null;
        if (!$oid) { echo "product $id [$label]: REFUSED $code " . substr($raw, 0, 160) . "\n"; continue; }
        $placed[] = $oid; $after = $snap()[$id]; $ok = (int) $after['stock'] === (int) $before['stock'] - 1;
        $old = json_decode((string) $before['variants'], true) ?: []; $new = json_decode((string) $after['variants'], true) ?: [];
        foreach ($old as $i => $v) { if (is_array($v) && orderVariantLabel($v) === $label && is_numeric($v['stock'] ?? null)) { $ok = $ok && (int) $new[$i]['stock'] === (int) $v['stock'] - 1; } }
        $good += $ok ? 1 : 0; if (!$ok) { echo "product $id [$label]: stock is wrong after the order\n"; }
        $q = $pdo->prepare('SELECT subtotal, delivery, total, delivery_zone FROM orders WHERE order_id = ?'); $q->execute([$oid]); $o = $q->fetch();
        $due = $o['subtotal'] >= 3000 ? 0 : $rate; $free += $due ? 0 : 1; $right = (float) $o['delivery'] === (float) $due && (float) $o['total'] === (float) $o['subtotal'] + $due && $o['delivery_zone'] === $want;
        $paid += $right ? 1 : 0; if (!$right) { echo "product $id, $district/$zone: " . json_encode($o) . " expected $due $want\n"; }
    }
}
echo count($placed) . " of $n orders accepted, stock right $good, delivery and total right $paid ($free with free delivery)\n";
$c = orderApplyChange($pdo, 1, 'rehearsal', 'admin', ['orderId' => $placed[0], 'dimension' => 'fulfilment', 'to' => 'confirmed']); echo 'confirm: ' . json_encode($c['ok'] ?? $c) . "\n"; $back = 0;
foreach ($placed as $o) { $c = orderApplyChange($pdo, 1, 'rehearsal', 'admin', ['orderId' => $o, 'dimension' => 'fulfilment', 'to' => 'cancelled']); $back += empty($c['ok']) ? 0 : 1; }
echo "cancelled $back, all stock back: " . json_encode($snap() == $start) . "\n";
// An admin sign-in keeps its own record now.
$u = $pdo->query("SELECT u.id, u.email FROM admin_users u LEFT JOIN admin_user_roles r ON r.user_id = u.id WHERE u.is_active = 1 AND COALESCE(r.role, 'admin') = 'admin' ORDER BY u.id LIMIT 1")->fetch();
$pw = bin2hex(random_bytes(12)); $pdo->prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?')->execute([password_hash($pw, PASSWORD_BCRYPT), $u['id']]); $fresh();
[$code, $raw] = $http('/api/auth.php', ['action' => 'login', 'email' => $u['email'], 'password' => $pw]);
echo "admin sign-in: $code " . json_encode(json_decode($raw, true)['success'] ?? null) . ', session records now ' . $pdo->query("SELECT COUNT(*) FROM site_settings WHERE setting_key LIKE 'auth\\_token\\_%'")->fetchColumn() . "\n";
$slug = $pdo->query('SELECT slug FROM products WHERE is_active = 1 ORDER BY id DESC LIMIT 1')->fetchColumn();
foreach (['/', '/shop', '/offers', '/collections/monglee-toys', '/collections/baby-item-toys', '/shop?cat=baby-item-toys', '/shop?offer=1', "/product/$slug", '/checkout', '/contact', '/privacy-policy', '/nope'] as $path) {
    [$code, $raw] = $http($path); preg_match('/<title>([^<]*)/', $raw, $t); preg_match('/rel="canonical"[^>]*href="([^"]*)/', $raw, $l);
    echo "$code $path | " . html_entity_decode($t[1] ?? '-') . ' | ' . ($l[1] ?? '-') . (preg_match('/(Warning|Fatal error|Notice|Deprecated)<?\/?b?>?:/', $raw) ? ' PHP ERROR' : '') . "\n";
}
[$code, $raw] = $http('/collections/baby-item-toys', null, ['User-Agent: facebookexternalhit/1.1']); preg_match('/og:url"[^>]*content="([^"]*)/', $raw, $l); echo "$code Facebook preview | " . ($l[1] ?? '-') . "\n";
foreach (['/api/products.php', '/api/categories.php', '/product-feed.xml', '/google-feed.xml', '/sitemap.xml'] as $path) { [$code, $raw] = $http($path); echo "$code $path " . strlen($raw) . ' bytes' . (str_contains($path, 'feed') ? ', colours named ' . substr_count($raw, '<g:color>') . ' of ' . substr_count($raw, '<item>') . ' items' : '') . "\n"; }

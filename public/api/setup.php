<?php
/**
 * Database Setup / Installer
 * Creates all tables, indexes, foreign keys, and seeds default data + demo content.
 * Protected: only runs when tables don't exist OR valid setup key provided.
 */
require_once __DIR__ . '/config.php';

$pdo = getDB();

// Check if already installed
$installed = false;
try {
    $stmt = $pdo->query("SELECT COUNT(*) FROM admin_users");
    $installed = $stmt->fetchColumn() > 0;
} catch (PDOException $e) {
    // Tables don't exist yet — proceed with setup
}

$providedKey = $_GET['key'] ?? '';
$requiredKey = defined('SETUP_KEY') ? SETUP_KEY : '';
$forceReset = ($_GET['reset'] ?? '') === 'true';

// SECURITY: SETUP_KEY MUST be configured in the private .env — no empty-key bypass allowed.
if (!$requiredKey || strlen($requiredKey) < 8) {
    jsonResponse([
        'success' => false,
        'error' => 'Setup is disabled: SETUP_KEY is not configured (must be ≥8 chars in the private .env).'
    ], 503);
}

if ($installed) {
    if (!hash_equals($requiredKey, $providedKey)) {
        jsonResponse([
            'success' => false,
            'error' => 'System already installed. Provide ?key=YOUR_SETUP_KEY to re-run setup.'
        ], 403);
    }
} else {
    // Fresh install also requires the setup key — prevents drive-by initialization.
    if (!hash_equals($requiredKey, $providedKey)) {
        jsonResponse([
            'success' => false,
            'error' => 'Setup key required. Provide ?key=YOUR_SETUP_KEY to initialize.'
        ], 403);
    }
}

// ─── Force Reset: Drop ALL tables and start fresh ───
// Never through the web once real orders exist: a leaked key must not be able to wipe a live shop.
if ($forceReset) {
    try {
        $hasOrders = (int) $pdo->query('SELECT COUNT(*) FROM orders')->fetchColumn() > 0;
    } catch (PDOException $e) {
        $hasOrders = false; // no orders table yet
    }
    if ($hasOrders) {
        jsonResponse(['success' => false, 'error' => 'Reset refused: this database already has orders.'], 409);
    }
}
if ($forceReset && hash_equals($requiredKey, $providedKey)) {
    $dropOrder = [
        'payment_transactions', 'courier_orders', 'order_items', 'orders',
        'admin_password_resets', 'admin_user_roles', 'admin_users',
        'reviews', 'subscribers', 'coupons', 'customers',
        'courier_settings', 'payment_settings', 'site_settings',
        'products', 'categories',
    ];
    $pdo->exec("SET FOREIGN_KEY_CHECKS = 0");
    foreach ($dropOrder as $tbl) {
        try { $pdo->exec("DROP TABLE IF EXISTS `{$tbl}`"); } catch (PDOException $e) { /* ignore */ }
    }
    $pdo->exec("SET FOREIGN_KEY_CHECKS = 1");
    $results[] = ['action' => 'reset', 'status' => 'All tables dropped'];
} else {
    $results = [];
}

function columnExists(PDO $pdo, string $table, string $column): bool {
    try {
        $stmt = $pdo->prepare('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
        $stmt->execute([$table, $column]);
        return (bool)$stmt->fetchColumn();
    } catch (PDOException $e) {
        return false;
    }
}

function indexExists(PDO $pdo, string $table, string $index): bool {
    try {
        $stmt = $pdo->prepare("SHOW INDEX FROM `$table` WHERE Key_name = ?");
        $stmt->execute([$index]);
        return (bool)$stmt->fetch();
    } catch (PDOException $e) {
        return false;
    }
}

function ensureColumn(PDO $pdo, string $table, string $column, string $definition): void {
    if (!columnExists($pdo, $table, $column)) {
        $pdo->exec("ALTER TABLE `$table` ADD COLUMN $definition");
    }
}

function ensureIndex(PDO $pdo, string $table, string $index, string $definition): void {
    if (!indexExists($pdo, $table, $index)) {
        $pdo->exec("CREATE INDEX `$index` ON `$table` ($definition)");
    }
}

function ensurePasswordResetCodeColumn(PDO $pdo): void {
    try {
        if (columnExists($pdo, 'admin_password_resets', 'reset_code')) {
            $pdo->exec("ALTER TABLE admin_password_resets MODIFY COLUMN reset_code VARCHAR(255) NOT NULL");
        }
    } catch (PDOException $e) {
        /* ignore legacy engines */
    }
}

// ─── Schema: core tables, every module, first-use columns, anything else missing ───
// One shared, additive routine (utils/schema_health.php) — the same one
// database/migrate.php and Admin → Database run — so a fresh install needs no
// separate migration step.
require_once __DIR__ . '/utils/schema_health.php';
$schemaRepair = schemaRepair($pdo);
foreach ($schemaRepair['errors'] as $schemaError) {
    $results[] = ['schema' => $schemaError['item'], 'status' => 'error', 'error' => $schemaError['error']];
}
$results[] = ['schema' => 'all tables', 'status' => $schemaRepair['errors'] ? 'incomplete' : 'OK',
    'added' => count($schemaRepair['added']), 'missing_after' => schemaMissingItems($schemaRepair['health'])];

ensurePasswordResetCodeColumn($pdo);

// ─── Composite Indexes for Performance ───
$indexQueries = [
    ['products', 'idx_products_category_featured', 'category_slug, is_featured'],
    ['products', 'idx_products_trending', 'is_trending, created_at'],
    ['products', 'idx_products_bestseller', 'is_best_seller'],
    ['products', 'idx_products_new_arrival', 'is_new_arrival, created_at'],
    ['products', 'idx_products_created', 'created_at'],
    ['orders', 'idx_orders_status_date', 'status, created_at'],
    ['orders', 'idx_orders_order_id', 'order_id'],
    ['customers', 'idx_customers_phone', 'phone'],
    ['coupons', 'idx_coupons_code_active', 'code, is_active, valid_from, valid_to'],
    ['site_settings', 'idx_settings_key', 'setting_key'],
];

foreach ($indexQueries as $index) {
    try {
        ensureIndex($pdo, $index[0], $index[1], $index[2]);
    } catch (PDOException $e) {
        /* Index may already exist */
    }
}

// ─── Seed Default Admin (random one-time password, shown once in response) ───
$generatedAdminPassword = null;
try {
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM admin_users");
    $stmt->execute();
    if ($stmt->fetchColumn() == 0) {
        // Generate a strong 16-char random password (alphanumeric, URL-safe)
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
        $generatedAdminPassword = '';
        $alphaLen = strlen($alphabet);
        for ($i = 0; $i < 16; $i++) {
            $generatedAdminPassword .= $alphabet[random_int(0, $alphaLen - 1)];
        }
        $hash = password_hash($generatedAdminPassword, PASSWORD_BCRYPT, ['cost' => 12]);
        $pdo->prepare("INSERT INTO admin_users (email, password_hash, name) VALUES (?, ?, ?)")
            ->execute(['ahsanulhaque12391@gmail.com', $hash, 'Admin']);
        $results[] = [
            'seed' => 'admin_user',
            'status' => 'created',
            'email' => 'ahsanulhaque12391@gmail.com',
            'password' => $generatedAdminPassword,
            'notice' => 'SAVE THIS PASSWORD NOW — it will not be shown again. Change it immediately after first login.'
        ];
    }
} catch (PDOException $e) {
    $results[] = ['seed' => 'admin_user', 'status' => 'error', 'error' => $e->getMessage()];
}

try {
    $pdo->exec("INSERT INTO admin_user_roles (user_id, role)
        SELECT au.id, 'admin'
        FROM admin_users au
        LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
        WHERE aur.user_id IS NULL");
    $results[] = ['seed' => 'admin_roles', 'status' => 'synced'];
} catch (PDOException $e) {
    $results[] = ['seed' => 'admin_roles', 'status' => 'error', 'error' => $e->getMessage()];
}

// ─── Seed Demo Categories ───
try {
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM categories");
    $stmt->execute();
    if ($stmt->fetchColumn() == 0) {
        $cats = [
            ['ইলেকট্রনিক্স', 'electronics', 'Smartphone', 1],
            ['ফ্যাশন', 'fashion', 'Shirt', 2],
            ['হোম & কিচেন', 'home-kitchen', 'Home', 3],
            ['বিউটি', 'beauty', 'Sparkles', 4],
            ['স্পোর্টস', 'sports', 'Dumbbell', 5],
            ['বই', 'books', 'BookOpen', 6],
            ['গ্রোসারি', 'grocery', 'ShoppingBasket', 7],
            ['বেবি & কিডস', 'baby-kids', 'Baby', 8],
        ];
        $stmt = $pdo->prepare("INSERT INTO categories (name, slug, icon, sort_order, is_active, is_demo) VALUES (?, ?, ?, ?, 1, 1)");
        foreach ($cats as $c) { $stmt->execute($c); }
        $results[] = ['seed' => 'categories', 'status' => 'created'];
    }
} catch (PDOException $e) {
    $results[] = ['seed' => 'categories', 'status' => 'error', 'error' => $e->getMessage()];
}

// ─── Seed Demo Products ───
try {
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM products");
    $stmt->execute();
    if ($stmt->fetchColumn() == 0) {
        $demoProducts = [
            ['name' => 'ওয়্যারলেস ব্লুটুথ ইয়ারবাড', 'slug' => 'wireless-bluetooth-earbuds', 'description' => 'হাই-কোয়ালিটি সাউন্ড, লং ব্যাটারি লাইফ, নয়েজ ক্যান্সেলেশন সহ প্রিমিয়াম ইয়ারবাড।', 'short_description' => 'প্রিমিয়াম সাউন্ড কোয়ালিটি', 'price' => 1299, 'original_price' => 2499, 'category' => 'ইলেকট্রনিক্স', 'category_slug' => 'electronics', 'stock' => 50, 'sku' => 'EAR-001', 'is_featured' => 1, 'is_trending' => 1, 'is_new_arrival' => 1, 'rating' => 4.5, 'review_count' => 128, 'tags' => '["earbuds","bluetooth","wireless"]'],
            ['name' => 'স্মার্ট ওয়াচ ফিটনেস ট্র্যাকার', 'slug' => 'smart-watch-fitness-tracker', 'description' => 'হার্ট রেট মনিটর, স্টেপ কাউন্টার, স্লিপ ট্র্যাকিং সহ স্মার্ট ওয়াচ।', 'short_description' => 'ফিটনেস ট্র্যাকিং ওয়াচ', 'price' => 1899, 'original_price' => 3500, 'category' => 'ইলেকট্রনিক্স', 'category_slug' => 'electronics', 'stock' => 35, 'sku' => 'WAT-001', 'is_featured' => 1, 'is_best_seller' => 1, 'rating' => 4.3, 'review_count' => 89, 'tags' => '["watch","fitness","smart"]'],
            ['name' => 'কটন প্রিমিয়াম পোলো শার্ট', 'slug' => 'cotton-premium-polo-shirt', 'description' => '১০০% কটন, কমফর্টেবল ফিট, সব সিজনে পরা যায়।', 'short_description' => 'প্রিমিয়াম কটন পোলো', 'price' => 599, 'original_price' => 999, 'category' => 'ফ্যাশন', 'category_slug' => 'fashion', 'stock' => 100, 'sku' => 'SHT-001', 'is_featured' => 1, 'is_trending' => 1, 'rating' => 4.7, 'review_count' => 234, 'tags' => '["shirt","polo","cotton"]'],
            ['name' => 'স্টেইনলেস স্টিল ওয়াটার বটল', 'slug' => 'stainless-steel-water-bottle', 'description' => 'ডাবল ওয়াল ইনসুলেটেড, ২৪ ঘণ্টা ঠান্ডা/গরম রাখে।', 'short_description' => 'ইনসুলেটেড ওয়াটার বটল', 'price' => 450, 'original_price' => 850, 'category' => 'হোম & কিচেন', 'category_slug' => 'home-kitchen', 'stock' => 75, 'sku' => 'BTL-001', 'is_best_seller' => 1, 'is_new_arrival' => 1, 'rating' => 4.6, 'review_count' => 156, 'tags' => '["bottle","steel","kitchen"]'],
            ['name' => 'ফেস ওয়াশ ক্লিনজার সেট', 'slug' => 'face-wash-cleanser-set', 'description' => 'ন্যাচারাল ইনগ্রেডিয়েন্ট, সব স্কিন টাইপের জন্য উপযোগী।', 'short_description' => 'ন্যাচারাল স্কিনকেয়ার', 'price' => 350, 'original_price' => 650, 'category' => 'বিউটি', 'category_slug' => 'beauty', 'stock' => 60, 'sku' => 'BEA-001', 'is_trending' => 1, 'is_new_arrival' => 1, 'rating' => 4.4, 'review_count' => 67, 'tags' => '["skincare","facewash","beauty"]'],
            ['name' => 'যোগা ম্যাট অ্যান্টি-স্লিপ', 'slug' => 'yoga-mat-anti-slip', 'description' => 'ননস্লিপ সারফেস, ১০মিমি থিক, ক্যারি স্ট্র্যাপ সহ।', 'short_description' => 'প্রিমিয়াম যোগা ম্যাট', 'price' => 799, 'original_price' => 1500, 'category' => 'স্পোর্টস', 'category_slug' => 'sports', 'stock' => 40, 'sku' => 'SPT-001', 'is_best_seller' => 1, 'rating' => 4.8, 'review_count' => 92, 'tags' => '["yoga","mat","fitness"]'],
            ['name' => 'LED ডেস্ক ল্যাম্প রিচার্জেবল', 'slug' => 'led-desk-lamp-rechargeable', 'description' => '৩ ব্রাইটনেস লেভেল, USB চার্জিং, আই-কেয়ার টেকনোলজি।', 'short_description' => 'রিচার্জেবল ডেস্ক ল্যাম্প', 'price' => 699, 'original_price' => 1200, 'category' => 'হোম & কিচেন', 'category_slug' => 'home-kitchen', 'stock' => 45, 'sku' => 'LMP-001', 'is_flash_sale' => 1, 'is_featured' => 1, 'rating' => 4.2, 'review_count' => 45, 'tags' => '["lamp","led","desk"]'],
            ['name' => 'পোর্টেবল ব্লুটুথ স্পিকার', 'slug' => 'portable-bluetooth-speaker', 'description' => 'ওয়াটারপ্রুফ, ১২ ঘণ্টা ব্যাটারি, পাওয়ারফুল বেস।', 'short_description' => 'ওয়াটারপ্রুফ স্পিকার', 'price' => 999, 'original_price' => 1999, 'category' => 'ইলেকট্রনিক্স', 'category_slug' => 'electronics', 'stock' => 30, 'sku' => 'SPK-001', 'is_flash_sale' => 1, 'is_trending' => 1, 'rating' => 4.6, 'review_count' => 178, 'tags' => '["speaker","bluetooth","waterproof"]'],
        ];

        $stmt = $pdo->prepare("INSERT INTO products (name, slug, description, short_description, price, original_price, images, category, category_slug, stock, sku, is_featured, is_trending, is_best_seller, is_new_arrival, is_flash_sale, rating, review_count, tags, is_demo) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)");
        foreach ($demoProducts as $p) {
            $stmt->execute([
                $p['name'], $p['slug'], $p['description'], $p['short_description'],
                $p['price'], $p['original_price'], $p['category'], $p['category_slug'],
                $p['stock'], $p['sku'],
                $p['is_featured'] ?? 0, $p['is_trending'] ?? 0, $p['is_best_seller'] ?? 0,
                $p['is_new_arrival'] ?? 0, $p['is_flash_sale'] ?? 0,
                $p['rating'], $p['review_count'], $p['tags'],
            ]);
        }

        // Set flash_sale_end_date for flash sale products
        $pdo->exec("UPDATE products SET flash_sale_end_date = DATE_ADD(NOW(), INTERVAL 7 DAY) WHERE is_flash_sale = 1 AND is_demo = 1");

        $results[] = ['seed' => 'demo_products', 'status' => 'created', 'count' => count($demoProducts)];
    }
} catch (PDOException $e) {
    $results[] = ['seed' => 'demo_products', 'status' => 'error', 'error' => $e->getMessage()];
}

// ─── Seed Demo Settings (hero slides, trust bar, flash sale, reviews) ───
try {
    $demoSettings = [
        'hero_slides' => json_encode([
            ['id' => 'demo-1', 'image' => 'https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=1920&q=80', 'title' => 'মেগা সেল শুরু হয়েছে!', 'subtitle' => 'সব পণ্যে ৫০% পর্যন্ত ছাড়। সীমিত সময়ের জন্য অফার।', 'ctaText' => 'এখনই কিনুন', 'ctaLink' => '/shop', 'isActive' => true],
            ['id' => 'demo-2', 'image' => 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=1920&q=80', 'title' => 'নতুন কালেকশন', 'subtitle' => 'ট্রেন্ডি ফ্যাশন আইটেম এখন স্টকে আছে।', 'ctaText' => 'শপ করুন', 'ctaLink' => '/shop?cat=fashion', 'isActive' => true],
            ['id' => 'demo-3', 'image' => 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?w=1920&q=80', 'title' => 'ফ্রি ডেলিভারি', 'subtitle' => '৳২০০০+ অর্ডারে সারাদেশে ফ্রি ডেলিভারি।', 'ctaText' => 'বিস্তারিত দেখুন', 'ctaLink' => '/shipping-policy', 'isActive' => true],
        ], JSON_UNESCAPED_UNICODE),

        'trust_bar' => json_encode([
            ['icon' => 'Truck', 'text' => 'দ্রুত ডেলিভারি'],
            ['icon' => 'Banknote', 'text' => 'ক্যাশ অন ডেলিভারি'],
            ['icon' => 'RefreshCw', 'text' => 'সহজ রিটার্ন'],
            ['icon' => 'Star', 'text' => '৪.৮+ রেটিং'],
        ], JSON_UNESCAPED_UNICODE),

        'flash_sale' => json_encode([
            'title' => '⚡ ফ্ল্যাশ সেল',
            'endDate' => date('Y-m-d\TH:i:s', strtotime('+7 days')),
            'isActive' => true,
        ], JSON_UNESCAPED_UNICODE),

        'customer_reviews' => json_encode([
            ['id' => 'rev-1', 'productId' => '', 'customerName' => 'আহমেদ হাসান', 'rating' => 5, 'comment' => 'অনেক ভালো প্রোডাক্ট পেয়েছি। ডেলিভারি খুব দ্রুত হয়েছে। আবার অর্ডার করবো।', 'isVerified' => true, 'createdAt' => date('c')],
            ['id' => 'rev-2', 'productId' => '', 'customerName' => 'ফাতেমা আক্তার', 'rating' => 5, 'comment' => 'কোয়ালিটি অসাধারণ! দামও অন্যদের তুলনায় অনেক কম। সবাইকে রিকমেন্ড করছি।', 'isVerified' => true, 'createdAt' => date('c')],
            ['id' => 'rev-3', 'productId' => '', 'customerName' => 'করিম উদ্দিন', 'rating' => 4, 'comment' => 'প্যাকেজিং খুব ভালো ছিল। প্রোডাক্ট হুবহু ছবির মতোই। ধন্যবাদ I Mega Mart!', 'isVerified' => true, 'createdAt' => date('c')],
        ], JSON_UNESCAPED_UNICODE),

        'delivery_charges' => json_encode([
            'insideDhaka' => 60,
            'suburbDhaka' => 100,
            'outsideDhaka' => 120,
            'freeDeliveryMinAmount' => 2000,
        ], JSON_UNESCAPED_UNICODE),

        'contact_info' => json_encode([
            'phone' => '+880 1700-000000',
            'email' => 'info@immbd.com',
            'address' => 'ঢাকা, বাংলাদেশ',
            'whatsapp' => '8801700000000',
        ], JSON_UNESCAPED_UNICODE),
    ];

    // Only seed if settings are empty
    $existingCount = $pdo->query("SELECT COUNT(*) FROM site_settings")->fetchColumn();
    if ($existingCount == 0) {
        $stmt = $pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");
        foreach ($demoSettings as $key => $value) {
            $stmt->execute([$key, $value]);
        }
        $results[] = ['seed' => 'demo_settings', 'status' => 'created'];
    }
} catch (PDOException $e) {
    $results[] = ['seed' => 'demo_settings', 'status' => 'error', 'error' => $e->getMessage()];
}

// ─── Seed the Send Money receiving numbers (owner-confirmed 2026-09-15) ───
// Only when no branding has been saved yet; after that Admin → Settings → Payment
// owns them. Every other branding field falls back to the storefront defaults.
try {
    $receivingNumber = '01318736644';
    $stmt = $pdo->prepare("INSERT IGNORE INTO site_settings (setting_key, setting_value) VALUES ('site_branding', ?)");
    $stmt->execute([json_encode(['payment' => [
        'bkashNumber' => $receivingNumber, 'nagadNumber' => $receivingNumber,
        'rocketNumber' => $receivingNumber, 'upayNumber' => $receivingNumber,
    ]])]);
    $results[] = ['seed' => 'payment_numbers', 'status' => $stmt->rowCount() > 0 ? 'created' : 'kept existing'];
} catch (PDOException $e) {
    $results[] = ['seed' => 'payment_numbers', 'status' => 'error', 'error' => $e->getMessage()];
}

// ─── Seed Demo Coupons ───
try {
    $stmt = $pdo->prepare("SELECT COUNT(*) FROM coupons");
    $stmt->execute();
    if ($stmt->fetchColumn() == 0) {
        $pdo->prepare("INSERT INTO coupons (code, type, value, min_order_amount, max_discount, usage_limit, valid_from, valid_to, is_active, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)")
            ->execute(['WELCOME10', 'percentage', 10, 500, 200, 100, date('Y-m-d H:i:s'), date('Y-m-d H:i:s', strtotime('+90 days'))]);
        $pdo->prepare("INSERT INTO coupons (code, type, value, min_order_amount, max_discount, usage_limit, valid_from, valid_to, is_active, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)")
            ->execute(['SAVE50', 'fixed', 50, 300, null, 50, date('Y-m-d H:i:s'), date('Y-m-d H:i:s', strtotime('+30 days'))]);
        $results[] = ['seed' => 'demo_coupons', 'status' => 'created'];
    }
} catch (PDOException $e) {
    $results[] = ['seed' => 'demo_coupons', 'status' => 'error', 'error' => $e->getMessage()];
}

$hasErrors = false;
foreach ($results as $result) {
    if (($result['status'] ?? '') === 'ERROR' || ($result['status'] ?? '') === 'error') {
        $hasErrors = true;
        break;
    }
}

serverLog($hasErrors ? 'Setup completed with errors' : 'Setup completed successfully', $hasErrors ? 'WARNING' : 'INFO');
jsonResponse([
    'success' => !$hasErrors,
    'message' => $hasErrors ? '⚠️ Setup completed with some errors. Check results.' : '✅ Installation complete! All tables created with demo data.',
    'results' => $results,
], $hasErrors ? 500 : 200);

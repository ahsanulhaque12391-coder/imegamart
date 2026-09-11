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

// SECURITY: SETUP_KEY MUST be configured in config.local.php — no empty-key bypass allowed.
if (!$requiredKey || strlen($requiredKey) < 8) {
    jsonResponse([
        'success' => false,
        'error' => 'Setup is disabled: SETUP_KEY is not configured (must be ≥8 chars in config.local.php).'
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
        $stmt = $pdo->prepare("SHOW COLUMNS FROM `$table` LIKE ?");
        $stmt->execute([$column]);
        return (bool)$stmt->fetch();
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

// ─── Core Tables ───

$queries = [
    'categories' => "CREATE TABLE IF NOT EXISTS categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(200) NOT NULL,
        slug VARCHAR(200) UNIQUE NOT NULL,
        icon VARCHAR(50) DEFAULT 'ShoppingBasket',
        image_url TEXT DEFAULT NULL,
        product_count INT DEFAULT 0,
        is_active TINYINT(1) DEFAULT 1,
        sort_order INT DEFAULT 0,
        is_demo TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'products' => "CREATE TABLE IF NOT EXISTS products (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(500) NOT NULL,
        slug VARCHAR(500) UNIQUE NOT NULL,
        description TEXT,
        short_description VARCHAR(500) DEFAULT NULL,
        price DECIMAL(10,2) NOT NULL,
        original_price DECIMAL(10,2) DEFAULT NULL,
        images TEXT,
        media TEXT DEFAULT NULL,
        category VARCHAR(200) DEFAULT NULL,
        category_slug VARCHAR(200) DEFAULT NULL,
        category_id INT DEFAULT NULL,
        stock INT DEFAULT 0,
        sku VARCHAR(50) DEFAULT NULL,
        weight VARCHAR(100) DEFAULT NULL,
        brand VARCHAR(200) DEFAULT NULL,
        attributes TEXT DEFAULT NULL,
        is_featured TINYINT(1) DEFAULT 0,
        is_trending TINYINT(1) DEFAULT 0,
        is_best_seller TINYINT(1) DEFAULT 0,
        is_new_arrival TINYINT(1) DEFAULT 0,
        is_flash_sale TINYINT(1) DEFAULT 0,
        flash_sale_end_date DATETIME DEFAULT NULL,
        rating DECIMAL(2,1) DEFAULT 0,
        review_count INT DEFAULT 0,
        tags TEXT DEFAULT NULL,
        variants TEXT DEFAULT NULL,
        specifications TEXT DEFAULT NULL,
        is_demo TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_category_slug (category_slug),
        INDEX idx_category_id (category_id),
        INDEX idx_slug (slug),
        INDEX idx_is_featured (is_featured),
        INDEX idx_is_flash_sale (is_flash_sale)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'orders' => "CREATE TABLE IF NOT EXISTS orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) UNIQUE NOT NULL,
        customer_name VARCHAR(200) NOT NULL,
        customer_phone VARCHAR(20) NOT NULL,
        district VARCHAR(100) NOT NULL,
        address TEXT NOT NULL,
        subtotal DECIMAL(10,2) DEFAULT 0,
        delivery DECIMAL(10,2) DEFAULT 0,
        discount DECIMAL(10,2) DEFAULT 0,
        total DECIMAL(10,2) DEFAULT 0,
        payment VARCHAR(20) DEFAULT 'cod',
        payment_phone VARCHAR(20) DEFAULT NULL,
        payment_txn_id VARCHAR(100) DEFAULT NULL,
        coupon_code VARCHAR(50) DEFAULT NULL,
        status VARCHAR(30) DEFAULT 'pending',
        tracking_number VARCHAR(100) DEFAULT NULL,
        courier_name VARCHAR(50) DEFAULT NULL,
        notes TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_status (status),
        INDEX idx_customer_phone (customer_phone),
        INDEX idx_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'order_items' => "CREATE TABLE IF NOT EXISTS order_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id INT NOT NULL,
        product_id INT DEFAULT NULL,
        product_name VARCHAR(500) NOT NULL,
        variant VARCHAR(200) DEFAULT NULL,
        quantity INT NOT NULL DEFAULT 1,
        price DECIMAL(10,2) NOT NULL,
        total DECIMAL(10,2) NOT NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
        INDEX idx_order_id (order_id),
        INDEX idx_product_id (product_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'customers' => "CREATE TABLE IF NOT EXISTS customers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(200) NOT NULL,
        phone VARCHAR(20) DEFAULT NULL,
        email VARCHAR(255) DEFAULT NULL,
        district VARCHAR(100) DEFAULT NULL,
        address TEXT DEFAULT NULL,
        password_hash VARCHAR(255) DEFAULT NULL,
        is_active TINYINT(1) DEFAULT 1,
        total_orders INT DEFAULT 0,
        total_spent DECIMAL(12,2) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_customers_phone (phone),
        UNIQUE KEY uniq_customers_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'coupons' => "CREATE TABLE IF NOT EXISTS coupons (
        id INT AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        type ENUM('percentage','fixed') DEFAULT 'percentage',
        value DECIMAL(10,2) NOT NULL,
        min_order_amount DECIMAL(10,2) DEFAULT 0,
        max_discount DECIMAL(10,2) DEFAULT NULL,
        usage_limit INT DEFAULT NULL,
        used_count INT DEFAULT 0,
        valid_from DATETIME NOT NULL,
        valid_to DATETIME NOT NULL,
        is_active TINYINT(1) DEFAULT 1,
        is_demo TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_code (code),
        INDEX idx_active (is_active, valid_from, valid_to)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'reviews' => "CREATE TABLE IF NOT EXISTS reviews (
        id INT AUTO_INCREMENT PRIMARY KEY,
        product_id INT DEFAULT NULL,
        customer_name VARCHAR(200) NOT NULL,
        rating TINYINT NOT NULL DEFAULT 5,
        comment TEXT,
        is_verified TINYINT(1) DEFAULT 0,
        is_approved TINYINT(1) DEFAULT 1,
        is_demo TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
        INDEX idx_product_id (product_id),
        INDEX idx_approved (is_approved)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'subscribers' => "CREATE TABLE IF NOT EXISTS subscribers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        is_active TINYINT(1) DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'site_settings' => "CREATE TABLE IF NOT EXISTS site_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value LONGTEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'admin_users' => "CREATE TABLE IF NOT EXISTS admin_users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(200) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        name VARCHAR(200) DEFAULT 'Admin',
        is_active TINYINT(1) DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'admin_user_roles' => "CREATE TABLE IF NOT EXISTS admin_user_roles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        role ENUM('admin','moderator','viewer') NOT NULL DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_admin_role_user (user_id),
        FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'admin_password_resets' => "CREATE TABLE IF NOT EXISTS admin_password_resets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        reset_token VARCHAR(128) NOT NULL,
        reset_code VARCHAR(255) NOT NULL,
        expires_at DATETIME NOT NULL,
        attempts INT DEFAULT 0,
        used TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_token (reset_token),
        INDEX idx_email (email),
        INDEX idx_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'courier_settings' => "CREATE TABLE IF NOT EXISTS courier_settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        courier_name VARCHAR(50) UNIQUE NOT NULL,
        credentials TEXT NOT NULL,
        is_enabled TINYINT(1) DEFAULT 0,
        is_default TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'courier_orders' => "CREATE TABLE IF NOT EXISTS courier_orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        courier_name VARCHAR(50) NOT NULL,
        consignment_id VARCHAR(100) DEFAULT NULL,
        tracking_code VARCHAR(100) DEFAULT NULL,
        status VARCHAR(50) DEFAULT 'pending',
        last_update DATETIME DEFAULT NULL,
        raw_response TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_order_id (order_id),
        INDEX idx_consignment (consignment_id),
        INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'payment_settings' => "CREATE TABLE IF NOT EXISTS payment_settings (
        id INT AUTO_INCREMENT PRIMARY KEY,
        gateway_name VARCHAR(50) UNIQUE NOT NULL,
        credentials TEXT NOT NULL,
        is_enabled TINYINT(1) DEFAULT 0,
        is_default TINYINT(1) DEFAULT 0,
        mode VARCHAR(20) DEFAULT 'live',
        payment_type VARCHAR(20) DEFAULT 'number',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

    'payment_transactions' => "CREATE TABLE IF NOT EXISTS payment_transactions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        order_id VARCHAR(50) NOT NULL,
        payment_method VARCHAR(30) NOT NULL,
        payment_id VARCHAR(100) DEFAULT NULL,
        trx_id VARCHAR(100) DEFAULT NULL,
        amount DECIMAL(10,2) DEFAULT 0,
        payer_reference VARCHAR(100) DEFAULT NULL,
        status VARCHAR(30) DEFAULT 'initiated',
        raw_response TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_order_id (order_id),
        INDEX idx_payment_id (payment_id),
        INDEX idx_trx_id (trx_id),
        INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
];

foreach ($queries as $table => $sql) {
    try {
        $pdo->exec($sql);
        $results[] = ['table' => $table, 'status' => 'OK'];
    } catch (PDOException $e) {
        $results[] = ['table' => $table, 'status' => 'ERROR', 'error' => $e->getMessage()];
    }
}

// ─── Add columns for existing installations ───
$alterQueries = [
    ['products', 'category_id', 'category_id INT DEFAULT NULL AFTER category_slug'],
    ['products', 'media', 'media TEXT DEFAULT NULL AFTER specifications'],
    ['products', 'is_demo', 'is_demo TINYINT(1) DEFAULT 0'],
    ['orders', 'discount', 'discount DECIMAL(10,2) DEFAULT 0 AFTER delivery'],
    ['orders', 'coupon_code', 'coupon_code VARCHAR(50) DEFAULT NULL AFTER payment_txn_id'],
    ['orders', 'notes', 'notes TEXT DEFAULT NULL AFTER courier_name'],
    ['categories', 'is_demo', 'is_demo TINYINT(1) DEFAULT 0'],
    ['coupons', 'is_demo', 'is_demo TINYINT(1) DEFAULT 0'],
    ['reviews', 'is_demo', 'is_demo TINYINT(1) DEFAULT 0'],
    ['admin_users', 'is_active', 'is_active TINYINT(1) DEFAULT 1 AFTER name'],
    ['products', 'weight', 'weight VARCHAR(100) DEFAULT NULL AFTER sku'],
    ['products', 'brand', 'brand VARCHAR(200) DEFAULT NULL AFTER weight'],
    ['products', 'attributes', 'attributes TEXT DEFAULT NULL AFTER brand'],
];

foreach ($alterQueries as $alter) {
    try {
        ensureColumn($pdo, $alter[0], $alter[1], $alter[2]);
    } catch (PDOException $e) {
        /* Column may already exist or engine may not support alteration */
    }
}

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

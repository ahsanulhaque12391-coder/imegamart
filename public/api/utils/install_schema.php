<?php
/**
 * The installer's core tables, shared by api/setup.php and the schema repair in
 * utils/schema_health.php (Admin → Database, database/migrate.php), so every
 * path builds exactly the same thing. CREATE TABLE IF NOT EXISTS and ADD COLUMN
 * only: nothing here drops a table or rewrites a column.
 */

/** Core tables, each after the tables its foreign keys reference. */
function installCoreTables(): array
{
    return [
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
            cost_price DECIMAL(10,2) DEFAULT NULL,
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
            faqs TEXT DEFAULT NULL,
            box_contents TEXT DEFAULT NULL,
            allow_preorder TINYINT(1) DEFAULT 0,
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
            delivery_area VARCHAR(120) DEFAULT NULL,
            delivery_zone VARCHAR(20) DEFAULT NULL,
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
            fbclid VARCHAR(255) DEFAULT NULL,
            ttclid VARCHAR(255) DEFAULT NULL,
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
            cost_price DECIMAL(10,2) DEFAULT NULL,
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
            email VARCHAR(200) DEFAULT NULL,
            rating TINYINT NOT NULL DEFAULT 5,
            comment TEXT,
            is_verified TINYINT(1) DEFAULT 0,
            is_approved TINYINT(1) DEFAULT 1,
            status ENUM('pending','approved','rejected') DEFAULT 'pending',
            is_demo TINYINT(1) DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
            INDEX idx_product_id (product_id),
            INDEX idx_approved (is_approved),
            INDEX idx_status (status)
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

        'paypulse_sessions' => "CREATE TABLE IF NOT EXISTS paypulse_sessions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            order_id VARCHAR(50) NOT NULL,
            session_id VARCHAR(80) NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'CREATED',
            mode VARCHAR(10) NOT NULL DEFAULT 'live',
            amount_minor BIGINT NOT NULL,
            currency VARCHAR(8) NOT NULL DEFAULT 'BDT',
            checkout_url TEXT DEFAULT NULL,
            expires_at DATETIME DEFAULT NULL,
            verified_at DATETIME DEFAULT NULL,
            provider VARCHAR(20) DEFAULT NULL,
            trx_id VARCHAR(64) DEFAULT NULL,
            sender VARCHAR(20) DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_paypulse_session (session_id),
            INDEX idx_paypulse_order (order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        'paypulse_events' => "CREATE TABLE IF NOT EXISTS paypulse_events (
            event_id VARCHAR(80) NOT NULL,
            event_type VARCHAR(40) NOT NULL,
            session_id VARCHAR(80) DEFAULT NULL,
            order_id VARCHAR(50) DEFAULT NULL,
            received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (event_id),
            INDEX idx_paypulse_event_order (order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        'product_presence' => "CREATE TABLE IF NOT EXISTS product_presence (
            product_id INT NOT NULL,
            session_hash CHAR(64) NOT NULL,
            last_seen DATETIME NOT NULL,
            PRIMARY KEY (product_id, session_hash),
            INDEX idx_presence_seen (product_id, last_seen)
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
}

/**
 * Columns that installations created by older versions may lack:
 * [table, column, definition]. Includes the columns reviews.php and
 * categories.php read, which the installer used to leave out.
 */
function installColumnAdditions(): array
{
    return [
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
        ['reviews', 'email', 'email VARCHAR(200) DEFAULT NULL AFTER customer_name'],
        ['reviews', 'status', "status ENUM('pending','approved','rejected') DEFAULT 'pending' AFTER is_approved"],
        ['categories', 'google_category', 'google_category VARCHAR(500) DEFAULT NULL'],
        ['categories', 'parent_id', 'parent_id INT DEFAULT NULL'],
        // Phase 1/2: product FAQs, box contents and pre-order; order delivery
        // zone (derived server-side from the thana) and ad click ids.
        ['products', 'faqs', 'faqs TEXT DEFAULT NULL AFTER specifications'],
        ['products', 'box_contents', 'box_contents TEXT DEFAULT NULL AFTER faqs'],
        ['products', 'allow_preorder', 'allow_preorder TINYINT(1) DEFAULT 0 AFTER box_contents'],
        ['orders', 'delivery_area', 'delivery_area VARCHAR(120) DEFAULT NULL AFTER district'],
        ['orders', 'delivery_zone', 'delivery_zone VARCHAR(20) DEFAULT NULL AFTER delivery_area'],
        ['orders', 'fbclid', 'fbclid VARCHAR(255) DEFAULT NULL AFTER notes'],
        ['orders', 'ttclid', 'ttclid VARCHAR(255) DEFAULT NULL AFTER fbclid'],
        // Which mechanism verifies THIS order's payment. Decided server-side when
        // the order is created and never changed afterwards, so flipping the
        // global switch cannot strand an in-flight payment. NULL means the order
        // predates the feature and is handled as manual.
        ['orders', 'payment_verification_method', "payment_verification_method VARCHAR(20) DEFAULT NULL AFTER payment_status"],
        /**
         * Profit. cost_price is what the shop PAID for the item.
         *
         * NULL, never 0, when it is unknown: zero cost would report the whole
         * sale as profit, which is a confident lie. Reporting treats NULL as
         * "not known" and says how many orders it could not price.
         *
         * order_items.cost_price is a SNAPSHOT taken when the order is placed,
         * for the same reason the line already copies the catalogue's name and
         * price: re-reading today's cost would silently rewrite the profit on
         * every past order the next time a supplier's price moved.
         */
        ['products', 'cost_price', 'cost_price DECIMAL(10,2) DEFAULT NULL AFTER price'],
        ['order_items', 'cost_price', 'cost_price DECIMAL(10,2) DEFAULT NULL AFTER price'],
    ];
}

function installHasTable(PDO $pdo, string $table): bool
{
    $stmt = $pdo->prepare('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?');
    $stmt->execute([$table]);
    return (bool) $stmt->fetchColumn();
}

function installHasColumn(PDO $pdo, string $table, string $column): bool
{
    $stmt = $pdo->prepare('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $stmt->execute([$table, $column]);
    return (bool) $stmt->fetchColumn();
}

/**
 * Create the core tables and add the columns older installs lack.
 * @return array<int, array{table?:string, column?:string, status:string, error?:string}>
 */
function installApplyCore(PDO $pdo): array
{
    $results = [];
    foreach (installCoreTables() as $table => $sql) {
        try {
            $pdo->exec($sql);
            $results[] = ['table' => $table, 'status' => 'OK'];
        } catch (PDOException $e) {
            $results[] = ['table' => $table, 'status' => 'ERROR', 'error' => $e->getMessage()];
        }
    }
    foreach (installColumnAdditions() as [$table, $column, $definition]) {
        try {
            if (!installHasTable($pdo, $table) || installHasColumn($pdo, $table, $column)) {
                continue;
            }
            try {
                $pdo->exec("ALTER TABLE `$table` ADD COLUMN $definition");
            } catch (PDOException $e) {
                // An older table may lack the column named in AFTER: add it at the end instead.
                $pdo->exec("ALTER TABLE `$table` ADD COLUMN " . preg_replace('/\s+AFTER\s+`?\w+`?\s*$/i', '', $definition));
            }
            $results[] = ['column' => "$table.$column", 'status' => 'added'];
            if ($table === 'reviews' && $column === 'status' && installHasColumn($pdo, 'reviews', 'is_approved')) {
                // Reviews the old installer approved through is_approved stay visible.
                $pdo->exec("UPDATE reviews SET status = IF(is_approved = 1, 'approved', 'pending')");
            }
        } catch (PDOException $e) {
            $results[] = ['column' => "$table.$column", 'status' => 'ERROR', 'error' => $e->getMessage()];
        }
    }
    return $results;
}

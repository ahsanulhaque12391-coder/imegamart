<?php
/**
 * Additive schema for the order gate and the SMS outbox.
 *
 * Every statement is CREATE TABLE IF NOT EXISTS — running it against an
 * existing shop adds tables and touches no existing row. Rollback is documented
 * in docs/ORDER_GUARD_SMS.md (dropping these tables restores the previous
 * behaviour, because nothing outside them is modified destructively).
 *
 * Called from setup.php and from the CLI migration runner so a deploy can apply
 * it without opening the admin panel.
 */

function guardSchemaStatements(): array
{
    return [
        // ── Abuse counters, one row per (scope, value, reason) ──
        'order_guard_attempts' => "CREATE TABLE IF NOT EXISTS order_guard_attempts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            scope VARCHAR(10) NOT NULL,
            scope_value VARCHAR(128) NOT NULL,
            reason_code VARCHAR(40) NOT NULL,
            attempt_count INT NOT NULL DEFAULT 1,
            first_attempt_at DATETIME NOT NULL,
            last_attempt_at DATETIME NOT NULL,
            blocked_until DATETIME DEFAULT NULL,
            last_ip VARCHAR(45) DEFAULT NULL,
            UNIQUE KEY uniq_guard_scope (scope, scope_value, reason_code),
            INDEX idx_guard_blocked (blocked_until),
            INDEX idx_guard_last (last_attempt_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // ── Confirmed blacklist and audited allowlist ──
        'order_guard_list' => "CREATE TABLE IF NOT EXISTS order_guard_list (
            id INT AUTO_INCREMENT PRIMARY KEY,
            list_type VARCHAR(12) NOT NULL,
            phone VARCHAR(20) NOT NULL,
            reason VARCHAR(255) DEFAULT NULL,
            created_by INT DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            expires_at DATETIME DEFAULT NULL,
            UNIQUE KEY uniq_guard_list (list_type, phone),
            INDEX idx_guard_list_phone (phone)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // ── Submissions held for a human decision. Deliberately NOT in `orders`:
        //    a held submission must not deduct stock, fire analytics or queue SMS.
        'order_review_queue' => "CREATE TABLE IF NOT EXISTS order_review_queue (
            id INT AUTO_INCREMENT PRIMARY KEY,
            review_ref VARCHAR(40) NOT NULL,
            payload_json MEDIUMTEXT NOT NULL,
            customer_name VARCHAR(200) DEFAULT NULL,
            phone VARCHAR(20) DEFAULT NULL,
            quoted_total DECIMAL(10,2) DEFAULT 0,
            reason_code VARCHAR(40) NOT NULL,
            status VARCHAR(12) NOT NULL DEFAULT 'pending',
            ip VARCHAR(45) DEFAULT NULL,
            session_id VARCHAR(64) DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            decided_at DATETIME DEFAULT NULL,
            decided_by INT DEFAULT NULL,
            decision_note VARCHAR(255) DEFAULT NULL,
            order_id VARCHAR(50) DEFAULT NULL,
            UNIQUE KEY uniq_review_ref (review_ref),
            INDEX idx_review_status (status, created_at),
            INDEX idx_review_phone (phone)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // ── Admin audit trail for guard actions ──
        'order_guard_audit' => "CREATE TABLE IF NOT EXISTS order_guard_audit (
            id INT AUTO_INCREMENT PRIMARY KEY,
            admin_id INT DEFAULT NULL,
            action VARCHAR(40) NOT NULL,
            target VARCHAR(128) DEFAULT NULL,
            details VARCHAR(500) DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_guard_audit_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // ── Checkout idempotency, bound to actor + payload ──
        'order_idempotency' => "CREATE TABLE IF NOT EXISTS order_idempotency (
            id INT AUTO_INCREMENT PRIMARY KEY,
            idem_key VARCHAR(80) NOT NULL,
            actor VARCHAR(20) NOT NULL,
            payload_hash CHAR(64) NOT NULL,
            order_id VARCHAR(50) DEFAULT NULL,
            response_json MEDIUMTEXT DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_idem (idem_key, actor),
            INDEX idx_idem_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // ── Transactional notification outbox (SMS + email on distinct channels) ──
        // Named sms_outbox for backwards compatibility with the deployed schema;
        // `channel` separates sms from email so their retries stay independent.
        'sms_outbox' => "CREATE TABLE IF NOT EXISTS sms_outbox (
            id INT AUTO_INCREMENT PRIMARY KEY,
            order_id VARCHAR(50) NOT NULL,
            event VARCHAR(40) NOT NULL,
            channel VARCHAR(20) NOT NULL DEFAULT 'sms',
            recipient VARCHAR(190) NOT NULL,
            message TEXT NOT NULL,
            status VARCHAR(20) NOT NULL DEFAULT 'queued',
            attempts INT NOT NULL DEFAULT 0,
            max_attempts INT NOT NULL DEFAULT 5,
            next_attempt_at DATETIME DEFAULT NULL,
            lease_owner VARCHAR(64) DEFAULT NULL,
            leased_until DATETIME DEFAULT NULL,
            provider VARCHAR(30) DEFAULT NULL,
            provider_message_id VARCHAR(80) DEFAULT NULL,
            provider_tracking_id VARCHAR(80) DEFAULT NULL,
            provider_status VARCHAR(40) DEFAULT NULL,
            last_error VARCHAR(500) DEFAULT NULL,
            segments INT DEFAULT NULL,
            encoding VARCHAR(10) DEFAULT NULL,
            mail_profile VARCHAR(20) DEFAULT NULL,
            subject VARCHAR(255) DEFAULT NULL,
            body_text MEDIUMTEXT DEFAULT NULL,
            priority TINYINT NOT NULL DEFAULT 5,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            sent_at DATETIME DEFAULT NULL,
            delivered_at DATETIME DEFAULT NULL,
            UNIQUE KEY uniq_outbox_event (order_id, event, channel),
            INDEX idx_outbox_dispatch (status, priority, next_attempt_at),
            INDEX idx_outbox_tracking (provider_tracking_id),
            INDEX idx_outbox_channel (channel, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // ── Daily send/spend cap accounting ──
        'sms_daily_usage' => "CREATE TABLE IF NOT EXISTS sms_daily_usage (
            usage_day DATE NOT NULL PRIMARY KEY,
            sent_count INT NOT NULL DEFAULT 0,
            segment_count INT NOT NULL DEFAULT 0,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    ];
}

/**
 * Apply the additive schema. Returns one row per table with OK/ERROR.
 */
/**
 * Columns added after the first release. Applied with information_schema rather
 * than `SHOW COLUMNS ... LIKE ?`, which cannot bind a parameter under native
 * prepared statements and silently reports every column as missing.
 */
function guardSchemaUpgrades(): array
{
    return [
        // Email addresses do not fit the original VARCHAR(20) SMS recipient.
        ['sms_outbox', 'recipient', "MODIFY COLUMN recipient VARCHAR(190) NOT NULL"],
        ['sms_outbox', 'mail_profile', "ADD COLUMN mail_profile VARCHAR(20) DEFAULT NULL AFTER encoding"],
        ['sms_outbox', 'subject', "ADD COLUMN subject VARCHAR(255) DEFAULT NULL AFTER mail_profile"],
        ['sms_outbox', 'body_text', "ADD COLUMN body_text MEDIUMTEXT DEFAULT NULL AFTER subject"],
        ['sms_outbox', 'priority', "ADD COLUMN priority TINYINT NOT NULL DEFAULT 5 AFTER body_text"],
        // Optional checkout email. Nullable: a blank email must never block a COD order.
        ['orders', 'customer_email', "ADD COLUMN customer_email VARCHAR(190) DEFAULT NULL AFTER customer_phone"],
    ];
}

function guardColumnExists(PDO $pdo, string $table, string $column): bool
{
    try {
        $stmt = $pdo->prepare(
            'SELECT 1 FROM information_schema.columns
              WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1'
        );
        $stmt->execute([$table, $column]);
        return (bool) $stmt->fetch();
    } catch (PDOException $e) {
        return false;
    }
}

function guardSchemaApply(PDO $pdo): array
{
    $results = [];
    foreach (guardSchemaStatements() as $table => $sql) {
        try {
            $pdo->exec($sql);
            $results[] = ['table' => $table, 'status' => 'OK'];
        } catch (PDOException $e) {
            $results[] = ['table' => $table, 'status' => 'ERROR', 'error' => $e->getMessage()];
        }
    }

    foreach (guardSchemaUpgrades() as [$table, $column, $ddl]) {
        $isModify = strncmp($ddl, 'MODIFY', 6) === 0;
        // MODIFY is idempotent; ADD is only safe when the column is absent.
        if (!$isModify && guardColumnExists($pdo, $table, $column)) {
            continue;
        }
        try {
            $pdo->exec("ALTER TABLE `$table` $ddl");
            $results[] = ['table' => "$table.$column", 'status' => 'OK'];
        } catch (PDOException $e) {
            $results[] = ['table' => "$table.$column", 'status' => 'SKIPPED', 'error' => $e->getMessage()];
        }
    }

    return $results;
}

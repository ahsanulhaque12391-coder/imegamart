<?php
/**
 * Additive schema for checkout-assistance leads and Telegram delivery.
 * CREATE TABLE IF NOT EXISTS only — nothing existing is altered or dropped.
 * Applied by database/migrate.php, and lazily (once per day, cached) by the
 * endpoints that need it. Rollback: database/rollback_telegram_leads.sql.
 *
 * Why a separate delivery table instead of sms_outbox: the outbox allows one
 * row per (reference, event, channel), which cannot represent one event going
 * to several Telegram destinations. Keeping Telegram out of sms_outbox also
 * means the SMS/email worker can never claim a Telegram job.
 */

require_once __DIR__ . '/../middleware/cache.php';

function telegramSchemaStatements(): array
{
    return [
        // One row per checkout attempt (a "draft"). Only minimum data; no
        // address, email, payment data, IP or location.
        'checkout_attempts' => "CREATE TABLE IF NOT EXISTS checkout_attempts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            attempt_ref CHAR(26) NOT NULL,
            lead_ref VARCHAR(12) NOT NULL,
            owner_hash CHAR(64) NOT NULL,
            open_owner CHAR(64) DEFAULT NULL,
            source VARCHAR(10) NOT NULL DEFAULT 'cart',
            state VARCHAR(24) NOT NULL DEFAULT 'active',
            follow_up VARCHAR(20) NOT NULL DEFAULT 'new',
            customer_name VARCHAR(100) DEFAULT NULL,
            phone VARCHAR(11) DEFAULT NULL,
            items_json TEXT DEFAULT NULL,
            data_hash CHAR(64) DEFAULT NULL,
            client_seq BIGINT NOT NULL DEFAULT 0,
            consent_purpose VARCHAR(40) DEFAULT NULL,
            consent_version VARCHAR(16) DEFAULT NULL,
            consent_at DATETIME DEFAULT NULL,
            consent_withdrawn_at DATETIME DEFAULT NULL,
            capture_mode VARCHAR(16) DEFAULT NULL,
            captured_at DATETIME DEFAULT NULL,
            last_activity_at DATETIME DEFAULT NULL,
            lead_eligible_at DATETIME DEFAULT NULL,
            submitted_at DATETIME DEFAULT NULL,
            order_id VARCHAR(50) DEFAULT NULL,
            review_ref VARCHAR(20) DEFAULT NULL,
            converted_at DATETIME DEFAULT NULL,
            closed_reason VARCHAR(40) DEFAULT NULL,
            possible_order_id VARCHAR(50) DEFAULT NULL,
            staff_note TEXT DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_attempt_ref (attempt_ref),
            UNIQUE KEY uniq_lead_ref (lead_ref),
            UNIQUE KEY uniq_open_owner (open_owner),
            INDEX idx_attempt_scan (state, last_activity_at),
            INDEX idx_attempt_phone (phone),
            INDEX idx_attempt_order (order_id),
            INDEX idx_attempt_review (review_ref)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // Verified identity per bot alias. Never a token.
        'telegram_bots' => "CREATE TABLE IF NOT EXISTS telegram_bots (
            alias VARCHAR(24) NOT NULL PRIMARY KEY,
            bot_id VARCHAR(20) DEFAULT NULL,
            username VARCHAR(64) DEFAULT NULL,
            status VARCHAR(24) NOT NULL DEFAULT 'unverified',
            observed_bot_id VARCHAR(20) DEFAULT NULL,
            observed_username VARCHAR(64) DEFAULT NULL,
            verified_at DATETIME DEFAULT NULL,
            last_error VARCHAR(255) DEFAULT NULL,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // Admin activation + subscriptions per destination REVISION. A changed
        // chat/topic/bot alias in .env is a new revision, inactive until enabled.
        'telegram_destinations' => "CREATE TABLE IF NOT EXISTS telegram_destinations (
            id INT AUTO_INCREMENT PRIMARY KEY,
            alias VARCHAR(24) NOT NULL,
            revision CHAR(16) NOT NULL,
            bot_alias VARCHAR(24) NOT NULL,
            bot_id VARCHAR(20) DEFAULT NULL,
            chat_id VARCHAR(24) NOT NULL,
            thread_id VARCHAR(12) NOT NULL DEFAULT '',
            chat_type VARCHAR(20) DEFAULT NULL,
            chat_is_forum TINYINT(1) NOT NULL DEFAULT 0,
            chat_verified_at DATETIME DEFAULT NULL,
            label VARCHAR(80) DEFAULT NULL,
            enabled TINYINT(1) NOT NULL DEFAULT 0,
            sub_lead TINYINT(1) NOT NULL DEFAULT 0,
            sub_order TINYINT(1) NOT NULL DEFAULT 0,
            allow_overlap TINYINT(1) NOT NULL DEFAULT 0,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_dest_revision (alias, revision)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // One canonical event per lead / order confirmation / synthetic test.
        'telegram_events' => "CREATE TABLE IF NOT EXISTS telegram_events (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            event_key VARCHAR(100) NOT NULL,
            event_type VARCHAR(20) NOT NULL,
            attempt_id INT DEFAULT NULL,
            order_id VARCHAR(50) DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_event_key (event_key),
            INDEX idx_event_attempt (attempt_id),
            INDEX idx_event_order (order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // One delivery per event per canonical recipient (verified bot + chat + topic).
        // Target identity is snapshotted here at enqueue time; message text is not.
        'telegram_deliveries' => "CREATE TABLE IF NOT EXISTS telegram_deliveries (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            event_id BIGINT NOT NULL,
            dest_alias VARCHAR(24) NOT NULL,
            dest_revision CHAR(16) NOT NULL,
            bot_alias VARCHAR(24) NOT NULL,
            bot_id VARCHAR(20) NOT NULL,
            chat_id VARCHAR(24) NOT NULL,
            thread_id VARCHAR(12) NOT NULL DEFAULT '',
            status VARCHAR(20) NOT NULL DEFAULT 'queued',
            result VARCHAR(40) DEFAULT NULL,
            attempts INT NOT NULL DEFAULT 0,
            max_attempts INT NOT NULL DEFAULT 5,
            next_attempt_at DATETIME DEFAULT NULL,
            lease_owner VARCHAR(64) DEFAULT NULL,
            leased_until DATETIME DEFAULT NULL,
            provider_message_id VARCHAR(20) DEFAULT NULL,
            last_error VARCHAR(300) DEFAULT NULL,
            edit_status VARCHAR(20) DEFAULT NULL,
            edit_attempts INT NOT NULL DEFAULT 0,
            edit_next_at DATETIME DEFAULT NULL,
            edited_at DATETIME DEFAULT NULL,
            sent_at DATETIME DEFAULT NULL,
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_delivery_recipient (event_id, bot_id, chat_id, thread_id),
            INDEX idx_delivery_dispatch (status, next_attempt_at),
            INDEX idx_delivery_edit (edit_status, edit_next_at),
            INDEX idx_delivery_dest (dest_alias, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",

        // Cross-worker send spacing per verified bot and per chat.
        'telegram_rate_limits' => "CREATE TABLE IF NOT EXISTS telegram_rate_limits (
            scope_key VARCHAR(80) NOT NULL PRIMARY KEY,
            next_allowed_at DATETIME NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    ];
}

/**
 * Columns added after the first release, for installs whose tables already
 * exist. ADD COLUMN only (nullable, no default rewrite), so existing rows keep
 * their meaning: drafts saved under the old opt-in checkbox keep their consent_*
 * values, and their capture_mode stays NULL.
 */
function telegramSchemaColumns(): array
{
    return [
        'checkout_attempts' => [
            'capture_mode' => 'VARCHAR(16) DEFAULT NULL AFTER consent_withdrawn_at',
            'captured_at' => 'DATETIME DEFAULT NULL AFTER capture_mode',
        ],
    ];
}

function telegramSchemaApply(PDO $pdo): array
{
    $results = [];
    foreach (telegramSchemaStatements() as $table => $sql) {
        try {
            $pdo->exec($sql);
            $results[] = ['table' => $table, 'status' => 'OK'];
        } catch (PDOException $e) {
            $results[] = ['table' => $table, 'status' => 'ERROR', 'error' => $e->getMessage()];
        }
    }
    foreach (telegramSchemaColumns() as $table => $columns) {
        foreach ($columns as $column => $definition) {
            try {
                $has = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
                $has->execute([$table, $column]);
                if ((int) $has->fetchColumn() === 0) {
                    $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$column` $definition");
                }
                $results[] = ['table' => "$table.$column", 'status' => 'OK'];
            } catch (PDOException $e) {
                $results[] = ['table' => "$table.$column", 'status' => 'ERROR', 'error' => $e->getMessage()];
            }
        }
    }
    return $results;
}

/** Endpoint helper: apply at most once a day per server (cached flag). */
function telegramSchemaEnsure(PDO $pdo): void
{
    if (cacheGet('schema:telegram_leads:v2') === 1) {
        return;
    }
    $failed = array_filter(telegramSchemaApply($pdo), static fn ($r) => $r['status'] !== 'OK');
    if ($failed === []) {
        cacheSet('schema:telegram_leads:v2', 1, 86400);
    }
}

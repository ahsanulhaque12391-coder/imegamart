<?php

function adminSchemaColumnExists(PDO $pdo, string $table, string $column): bool {
    try {
        // SHOW COLUMNS ... LIKE ? cannot bind a parameter under native
        // prepares, so it always failed and every request retried the
        // ALTER, flooding the log with duplicate-column errors.
        $stmt = $pdo->prepare('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
        $stmt->execute([$table, $column]);
        return (bool)$stmt->fetchColumn();
    } catch (PDOException $e) {
        return false;
    }
}

function normalizeAdminEmail(string $email): string {
    $email = trim($email);

    if ($email === '') {
        return '';
    }

    return function_exists('mb_strtolower')
        ? mb_strtolower($email, 'UTF-8')
        : strtolower($email);
}

function findAdminUserByEmail(PDO $pdo, string $email): ?array {
    $normalizedEmail = normalizeAdminEmail($email);

    if ($normalizedEmail === '') {
        return null;
    }

    $stmt = $pdo->prepare("SELECT au.id, au.email, au.name, au.password_hash, COALESCE(au.is_active, 1) AS is_active, COALESCE(aur.role, 'admin') AS role
        FROM admin_users au
        LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
        WHERE LOWER(TRIM(au.email)) = LOWER(TRIM(?))
        ORDER BY au.id DESC
        LIMIT 1");
    $stmt->execute([$normalizedEmail]);

    $user = $stmt->fetch();
    return $user ?: null;
}

function markAdminPasswordResetsUsedByEmail(PDO $pdo, string $email): void {
    $normalizedEmail = normalizeAdminEmail($email);

    if ($normalizedEmail === '') {
        return;
    }

    $stmt = $pdo->prepare("UPDATE admin_password_resets SET used = 1 WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND used = 0");
    $stmt->execute([$normalizedEmail]);
}

/**
 * Sign an admin out on every device: after a new password, a changed role or a
 * disabled account. $keepToken is the session that made the change, if it may stay.
 * Best effort: a problem here never undoes the change itself.
 *
 * @return int sessions ended
 */
function revokeAdminSessions(PDO $pdo, int $userId, string $keepToken = ''): int {
    $ended = 0;
    try {
        $tokens = $pdo->query("SELECT setting_key, setting_value FROM site_settings WHERE setting_key LIKE 'auth\\_token\\_%'")->fetchAll();
        foreach ($tokens as $row) {
            $token = substr($row['setting_key'], strlen('auth_token_'));
            $session = json_decode((string) $row['setting_value'], true);
            if ((int) ($session['userId'] ?? 0) !== $userId || $token === $keepToken) {
                continue;
            }
            $pdo->prepare('DELETE FROM site_settings WHERE setting_key = ?')->execute([$row['setting_key']]);
            cacheDelete("auth:token:$token");
            $ended++;
        }
    } catch (Throwable $e) {
        serverLog('Ending admin sessions failed: ' . $e->getMessage(), 'ERROR');
    }
    return $ended;
}

function ensureAdminSchema(PDO $pdo): void {
    static $done = false;

    if ($done) {
        return;
    }

    $done = true;

    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS admin_user_roles (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            role ENUM('admin','moderator','viewer') NOT NULL DEFAULT 'admin',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_admin_role_user (user_id),
            CONSTRAINT fk_admin_user_roles_user FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    } catch (PDOException $e) {
        serverLog('Admin schema role table ensure failed: ' . $e->getMessage(), 'ERROR');
    }

    try {
        if (!adminSchemaColumnExists($pdo, 'admin_users', 'is_active')) {
            $pdo->exec("ALTER TABLE admin_users ADD COLUMN is_active TINYINT(1) DEFAULT 1 AFTER name");
        }
    } catch (PDOException $e) {
        if ((int)($e->errorInfo[1] ?? 0) !== 1060) {
            serverLog('Admin schema is_active ensure failed: ' . $e->getMessage(), 'ERROR');
        }
    }

    try {
        if (adminSchemaColumnExists($pdo, 'admin_password_resets', 'reset_code')) {
            $pdo->exec("ALTER TABLE admin_password_resets MODIFY COLUMN reset_code VARCHAR(255) NOT NULL");
        }
    } catch (PDOException $e) {
        serverLog('Admin schema reset_code ensure failed: ' . $e->getMessage(), 'ERROR');
    }

    try {
        $pdo->exec("INSERT INTO admin_user_roles (user_id, role)
            SELECT au.id, 'admin'
            FROM admin_users au
            LEFT JOIN admin_user_roles aur ON aur.user_id = au.id
            WHERE aur.user_id IS NULL");
    } catch (PDOException $e) {
        serverLog('Admin schema role backfill failed: ' . $e->getMessage(), 'ERROR');
    }
}

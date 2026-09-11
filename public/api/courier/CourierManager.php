<?php
/**
 * Courier Abstraction Layer — Universal Courier Manager
 * Supports: Pathao, Steadfast (extensible)
 * 
 * All courier operations routed through this manager.
 * Credentials stored in DB table `courier_settings`.
 */
require_once __DIR__ . '/../config.php';

class CourierManager {
    private PDO $pdo;
    private array $settings = [];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->loadSettings();
    }

    private function loadSettings(): void {
        try {
            $stmt = $this->pdo->query("SELECT * FROM courier_settings");
            foreach ($stmt->fetchAll() as $row) {
                $this->settings[$row['courier_name']] = [
                    'enabled' => (bool)$row['is_enabled'],
                    'credentials' => json_decode($row['credentials'], true) ?: [],
                    'is_default' => (bool)$row['is_default'],
                ];
            }
        } catch (PDOException $e) {
            serverLog('CourierManager: Failed to load settings: ' . $e->getMessage(), 'ERROR');
        }
    }

    public function getSettings(): array {
        return $this->settings;
    }

    public function getCourier(string $name): ?object {
        $name = strtolower($name);
        $config = $this->settings[$name] ?? null;
        if (!$config || !$config['enabled']) return null;

        switch ($name) {
            case 'pathao':
                require_once __DIR__ . '/PathaoCourier.php';
                return new PathaoCourier($this->pdo, $config['credentials']);
            case 'steadfast':
                require_once __DIR__ . '/SteadfastCourier.php';
                return new SteadfastCourier($config['credentials']);
            case 'redx':
                require_once __DIR__ . '/RedXCourier.php';
                return new RedXCourier($config['credentials']);
            default:
                return null;
        }
    }

    public function getDefaultCourier(): ?object {
        foreach ($this->settings as $name => $config) {
            if ($config['is_default'] && $config['enabled']) {
                return $this->getCourier($name);
            }
        }
        return null;
    }

    public function getDefaultCourierName(): ?string {
        foreach ($this->settings as $name => $config) {
            if ($config['is_default'] && $config['enabled']) return $name;
        }
        return null;
    }

    public function getEnabledCouriers(): array {
        $enabled = [];
        foreach ($this->settings as $name => $config) {
            if ($config['enabled']) $enabled[] = $name;
        }
        return $enabled;
    }

    public function saveSettings(string $courierName, array $credentials, bool $enabled, bool $isDefault = false): bool {
        try {
            // If setting as default, unset other defaults
            if ($isDefault) {
                $this->pdo->exec("UPDATE courier_settings SET is_default = 0");
            }

            $stmt = $this->pdo->prepare("INSERT INTO courier_settings (courier_name, credentials, is_enabled, is_default) 
                VALUES (?, ?, ?, ?) 
                ON DUPLICATE KEY UPDATE credentials = VALUES(credentials), is_enabled = VALUES(is_enabled), is_default = VALUES(is_default)");
            $stmt->execute([
                strtolower($courierName),
                json_encode($credentials),
                $enabled ? 1 : 0,
                $isDefault ? 1 : 0,
            ]);
            
            $this->loadSettings();
            return true;
        } catch (PDOException $e) {
            serverLog('CourierManager: Failed to save settings: ' . $e->getMessage(), 'ERROR');
            return false;
        }
    }
}

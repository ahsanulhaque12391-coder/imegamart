<?php
/**
 * Pathao customer rating — what the merchant panel shows when you type a phone.
 *
 * This is Pathao's PRIVATE merchant-panel API (merchant.pathao.com), not the
 * official Aladdin developer API, which has no customer-history endpoint.
 * Pathao can change or block it at any time; callers must treat a failure as
 * "Pathao unavailable", never as a verdict.
 *
 * Signs in as the merchant with PATHAO_MERCHANT_USERNAME / PATHAO_MERCHANT_PASSWORD
 * from the private .env. Admin-only by design: the owner chose "warn admin
 * only", so this is never called from the public checkout fraud check.
 */

require_once __DIR__ . '/../utils/env.php';

class PathaoMerchantRating {
    private const BASE = 'https://merchant.pathao.com/api/v1';
    private const TOKEN_KEY = 'pathao_merchant_token';

    private PDO $pdo;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
    }

    public static function configured(): bool {
        return trim((string) envGet('PATHAO_MERCHANT_USERNAME', '')) !== ''
            && trim((string) envGet('PATHAO_MERCHANT_PASSWORD', '')) !== '';
    }

    /** Returns Pathao's label for the phone, e.g. "fraud_customer". */
    public function rating(string $phone): string {
        [$code, $body] = $this->post('/user/success', ['phone' => $phone], $this->token());
        if ($code === 401) {
            // Session expired early (or the password changed): sign in again once.
            [$code, $body] = $this->post('/user/success', ['phone' => $phone], $this->token(true));
        }
        $rating = $body['data']['customer_rating'] ?? null;
        if ($code !== 200 || !is_string($rating) || $rating === '') {
            throw new Exception('Pathao rating unavailable (' . $code . ')');
        }
        return $rating;
    }

    private function token(bool $fresh = false): string {
        if (!$fresh) {
            $stmt = $this->pdo->prepare('SELECT setting_value FROM site_settings WHERE setting_key = ?');
            $stmt->execute([self::TOKEN_KEY]);
            $cached = json_decode((string) $stmt->fetchColumn(), true);
            if (!empty($cached['access_token']) && ($cached['expires_at'] ?? 0) > time() + 60) {
                return $cached['access_token'];
            }
        }

        [$code, $body] = $this->post('/login', [
            'username' => trim((string) envGet('PATHAO_MERCHANT_USERNAME', '')),
            'password' => (string) envGet('PATHAO_MERCHANT_PASSWORD', ''),
        ]);
        if ($code !== 200 || empty($body['access_token'])) {
            // Never echo the response: it can carry the account e-mail.
            throw new Exception('Pathao merchant sign-in failed (' . $code . ')');
        }
        // site_settings is served through settings.php's allowlist, so this key never reaches the browser.
        $this->pdo->prepare('INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)')
            ->execute([self::TOKEN_KEY, json_encode([
                'access_token' => $body['access_token'],
                'expires_at' => time() + (int) ($body['expires_in'] ?? 3600),
            ])]);
        return $body['access_token'];
    }

    /** @return array{0:int,1:array} */
    private function post(string $path, array $payload, ?string $token = null): array {
        $headers = ['Content-Type: application/json', 'Accept: application/json'];
        if ($token !== null) {
            $headers[] = 'Authorization: Bearer ' . $token;
        }
        $ch = curl_init(self::BASE . $path);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload),
            CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => $headers,
        ]);
        $response = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);
        if ($error) {
            throw new Exception('Pathao HTTP error: ' . $error);
        }
        return [$code, json_decode((string) $response, true) ?: []];
    }
}

<?php
/**
 * Pathao Courier Integration
 * 
 * Auth: OAuth2 Password Grant
 * Production: https://api-hermes.pathao.com/aladdin/api/v1
 * Staging: https://hermes-api.p-stageenv.xyz/aladdin/api/v1
 * 
 * Required credentials: client_id, client_secret, username, password
 * Optional: store_id (default store)
 */

class PathaoCourier {
    private PDO $pdo;
    private array $credentials;
    private string $baseUrl;

    public function __construct(PDO $pdo, array $credentials) {
        $this->pdo = $pdo;
        $this->credentials = $credentials;
        $this->baseUrl = $credentials['base_url'] ?? 'https://api-hermes.pathao.com/aladdin/api/v1';
    }

    public function getName(): string { return 'pathao'; }

    /**
     * Get or refresh OAuth2 access token
     */
    private function getAccessToken(): string {
        // Check for cached token in DB
        try {
            $stmt = $this->pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'pathao_token'");
            $stmt->execute();
            $cached = $stmt->fetchColumn();
            if ($cached) {
                $tokenData = json_decode($cached, true);
                if ($tokenData && $tokenData['expires_at'] > time() + 60) {
                    return $tokenData['access_token'];
                }
                // Try refresh
                if (!empty($tokenData['refresh_token'])) {
                    try {
                        return $this->refreshToken($tokenData['refresh_token']);
                    } catch (Exception $e) {
                        // Fall through to issue new token
                    }
                }
            }
        } catch (PDOException $e) { /* fall through */ }

        return $this->issueToken();
    }

    private function issueToken(): string {
        $response = $this->httpPost('/issue-token', [
            'client_id' => $this->credentials['client_id'],
            'client_secret' => $this->credentials['client_secret'],
            'username' => $this->credentials['username'],
            'password' => $this->credentials['password'],
            'grant_type' => 'password',
        ], false);

        if (empty($response['access_token'])) {
            throw new Exception('Pathao: Token issuance failed — ' . json_encode($response));
        }

        $this->storeToken($response);
        return $response['access_token'];
    }

    private function refreshToken(string $refreshToken): string {
        $response = $this->httpPost('/issue-token', [
            'client_id' => $this->credentials['client_id'],
            'client_secret' => $this->credentials['client_secret'],
            'refresh_token' => $refreshToken,
            'grant_type' => 'refresh_token',
        ], false);

        if (empty($response['access_token'])) {
            throw new Exception('Pathao: Token refresh failed');
        }

        $this->storeToken($response);
        return $response['access_token'];
    }

    private function storeToken(array $response): void {
        $tokenData = json_encode([
            'access_token' => $response['access_token'],
            'refresh_token' => $response['refresh_token'] ?? '',
            'expires_at' => time() + ($response['expires_in'] ?? 3600),
        ]);
        
        try {
            $this->pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('pathao_token', ?) 
                ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
                ->execute([$tokenData]);
        } catch (PDOException $e) { /* non-critical */ }
    }

    /**
     * Create a delivery order
     */
    public function createDeliveryOrder(array $params): array {
        $required = ['store_id', 'recipient_name', 'recipient_phone', 'recipient_address', 
                      'recipient_city', 'recipient_zone', 'delivery_type', 'item_type',
                      'item_quantity', 'item_weight', 'amount_to_collect'];
        
        foreach ($required as $field) {
            if (empty($params[$field]) && $params[$field] !== 0) {
                throw new Exception("Pathao: Missing required field: $field");
            }
        }

        $response = $this->httpPost('/orders', $params);
        
        return [
            'success' => true,
            'consignment_id' => $response['consignment_id'] ?? $response['data']['consignment_id'] ?? null,
            'tracking_code' => $response['delivery_fee'] ?? null,
            'order_id' => $response['order_id'] ?? $response['data']['order_id'] ?? null,
            'raw' => $response,
        ];
    }

    /**
     * Get delivery status
     */
    public function getDeliveryStatus(string $consignmentId): array {
        return $this->httpGet("/orders/{$consignmentId}");
    }

    /**
     * Track parcel by consignment ID
     */
    public function trackParcel(string $consignmentId): array {
        return $this->getDeliveryStatus($consignmentId);
    }

    /**
     * Calculate delivery charge
     */
    public function calculateDeliveryCharge(array $params): array {
        return $this->httpPost('/merchant/price-plan', $params);
    }

    /**
     * Get merchant stores
     */
    public function getStores(): array {
        return $this->httpGet('/stores');
    }

    /**
     * Get cities
     */
    public function getCities(): array {
        return $this->httpGet('/countries/1/city-list');
    }

    /**
     * Get zones by city
     */
    public function getZones(int $cityId): array {
        return $this->httpGet("/cities/{$cityId}/zone-list");
    }

    /**
     * Get areas by zone
     */
    public function getAreas(int $zoneId): array {
        return $this->httpGet("/zones/{$zoneId}/area-list");
    }

    // Cancel not directly supported by Pathao API
    public function cancelDelivery(string $consignmentId): array {
        throw new Exception('Pathao: Cancel must be done via Merchant Panel');
    }

    // ─── HTTP Helpers ───

    private function httpGet(string $endpoint): array {
        $token = $this->getAccessToken();
        
        $ch = curl_init($this->baseUrl . $endpoint);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => [
                'Authorization: Bearer ' . $token,
                'Accept: application/json',
            ],
        ]);
        
        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) throw new Exception("Pathao HTTP Error: $error");
        
        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('Pathao API Error (' . $httpCode . '): ' . ($data['message'] ?? $response));
        }

        return $data['data'] ?? $data ?? [];
    }

    private function httpPost(string $endpoint, array $body, bool $auth = true): array {
        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
        ];

        if ($auth) {
            $token = $this->getAccessToken();
            $headers[] = 'Authorization: Bearer ' . $token;
        }

        $ch = curl_init($this->baseUrl . $endpoint);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($body),
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => $headers,
        ]);
        
        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) throw new Exception("Pathao HTTP Error: $error");
        
        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('Pathao API Error (' . $httpCode . '): ' . ($data['message'] ?? $response));
        }

        return $data ?? [];
    }
}

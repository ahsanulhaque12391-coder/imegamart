<?php
/**
 * RedX Courier Integration
 * 
 * Auth: Bearer token (API Access Token)
 * Base URL: https://openapi.redx.com.bd/v1.0.0-beta
 * 
 * Required credentials: api_token
 * Optional: store_id
 * 
 * Docs: https://redx.com.bd/developer-api
 */

class RedXCourier {
    private array $credentials;
    private string $baseUrl;

    public function __construct(array $credentials) {
        $this->credentials = $credentials;
        $this->baseUrl = rtrim($credentials['base_url'] ?? 'https://openapi.redx.com.bd/v1.0.0-beta', '/');
    }

    public function getName(): string { return 'redx'; }

    /**
     * Create a parcel delivery order
     */
    public function createDeliveryOrder(array $params): array {
        $required = ['customer_name', 'customer_phone', 'delivery_area', 'delivery_address', 'cash_collection_amount'];
        foreach ($required as $field) {
            if (!isset($params[$field]) || ($params[$field] === '' && $field !== 'cash_collection_amount')) {
                throw new Exception("RedX: Missing required field: $field");
            }
        }

        // Validate BD phone
        $phone = preg_replace('/[^0-9]/', '', $params['customer_phone']);
        if (!preg_match('/^01[3-9]\d{8}$/', $phone)) {
            throw new Exception('RedX: Invalid phone number format');
        }
        $params['customer_phone'] = $phone;

        // Build RedX parcel payload
        $payload = [
            'customer_name' => $params['customer_name'],
            'customer_phone' => $params['customer_phone'],
            'delivery_area' => $params['delivery_area'],
            'delivery_area_id' => intval($params['delivery_area_id'] ?? 0),
            'customer_address' => $params['delivery_address'],
            'merchant_invoice_id' => $params['merchant_invoice_id'] ?? '',
            'cash_collection_amount' => floatval($params['cash_collection_amount']),
            'parcel_weight' => intval($params['parcel_weight'] ?? 500),
            'instruction' => $params['instruction'] ?? '',
            'value' => floatval($params['value'] ?? $params['cash_collection_amount']),
            'is_closed_box' => boolval($params['is_closed_box'] ?? false),
        ];

        // Optional pickup store
        if (!empty($params['pickup_store_id'])) {
            $payload['pickup_store_id'] = intval($params['pickup_store_id']);
        }
        if (!empty($this->credentials['store_id'])) {
            $payload['pickup_store_id'] = intval($this->credentials['store_id']);
        }

        $response = $this->httpPost('/parcel', $payload);

        return [
            'success' => true,
            'consignment_id' => $response['tracking_id'] ?? null,
            'tracking_code' => $response['tracking_id'] ?? null,
            'status' => 'pending',
            'raw' => $response,
        ];
    }

    /**
     * Track parcel by tracking ID
     */
    public function trackParcel(string $trackingId): array {
        return $this->httpGet("/parcel/track/{$trackingId}");
    }

    /**
     * Get parcel details
     */
    public function getParcelDetails(string $trackingId): array {
        return $this->httpGet("/parcel/details/{$trackingId}");
    }

    /**
     * Get delivery status
     */
    public function getDeliveryStatus(string $trackingId): array {
        return $this->trackParcel($trackingId);
    }

    /**
     * Get pickup stores
     */
    public function getStores(): array {
        return $this->httpGet('/pickup/stores');
    }

    /**
     * Get areas for delivery
     */
    public function getAreas(string $searchTerm = ''): array {
        $endpoint = '/areas?search=' . urlencode($searchTerm);
        return $this->httpGet($endpoint);
    }

    /**
     * Cancel is not directly supported - throw helpful message
     */
    public function cancelDelivery(string $trackingId): array {
        throw new Exception('RedX: ক্যান্সেল করতে RedX Merchant Panel ব্যবহার করুন');
    }

    /**
     * Calculate delivery charge
     */
    public function calculateDeliveryCharge(array $params): array {
        return ['message' => 'RedX uses weight-based pricing. Check RedX merchant panel for rates.'];
    }

    // ─── HTTP Helpers ───

    private function getHeaders(): array {
        $token = $this->credentials['api_token'] ?? '';
        return [
            'Content-Type: application/json',
            'API-ACCESS-TOKEN: Bearer ' . $token,
        ];
    }

    private function httpGet(string $endpoint): array {
        $ch = curl_init($this->baseUrl . $endpoint);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => $this->getHeaders(),
        ]);

        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) throw new Exception("RedX HTTP Error: $error");

        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('RedX API Error (' . $httpCode . '): ' . ($data['message'] ?? $response));
        }

        return $data ?? [];
    }

    private function httpPost(string $endpoint, array $body): array {
        $ch = curl_init($this->baseUrl . $endpoint);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($body),
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => $this->getHeaders(),
        ]);

        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) throw new Exception("RedX HTTP Error: $error");

        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('RedX API Error (' . $httpCode . '): ' . ($data['message'] ?? $response));
        }

        return $data ?? [];
    }
}
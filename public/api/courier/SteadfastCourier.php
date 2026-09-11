<?php
/**
 * Steadfast Courier Integration
 * 
 * Auth: Api-Key + Secret-Key headers
 * Base URL: https://portal.packzy.com/api/v1
 * 
 * Required credentials: api_key, secret_key
 */

class SteadfastCourier {
    private array $credentials;
    private string $baseUrl;

    public function __construct(array $credentials) {
        $this->credentials = $credentials;
        $this->baseUrl = $credentials['base_url'] ?? 'https://portal.packzy.com/api/v1';
    }

    public function getName(): string { return 'steadfast'; }

    /**
     * Create a single delivery order
     */
    public function createDeliveryOrder(array $params): array {
        $required = ['invoice', 'recipient_name', 'recipient_phone', 'recipient_address', 'cod_amount'];
        foreach ($required as $field) {
            if (!isset($params[$field]) || ($params[$field] === '' && $field !== 'cod_amount')) {
                throw new Exception("Steadfast: Missing required field: $field");
            }
        }

        // Validate BD phone
        $phone = preg_replace('/[^0-9]/', '', $params['recipient_phone']);
        if (!preg_match('/^01[3-9]\d{8}$/', $phone)) {
            throw new Exception('Steadfast: Invalid phone number format');
        }
        $params['recipient_phone'] = $phone;

        $response = $this->httpPost('/create_order', $params);
        
        return [
            'success' => true,
            'consignment_id' => $response['consignment']['consignment_id'] ?? $response['data']['consignment_id'] ?? null,
            'tracking_code' => $response['consignment']['tracking_code'] ?? $response['data']['tracking_code'] ?? null,
            'status' => $response['consignment']['status'] ?? null,
            'raw' => $response,
        ];
    }

    /**
     * Bulk create orders (max 500)
     */
    public function bulkCreateOrders(array $orders): array {
        if (count($orders) > 500) {
            throw new Exception('Steadfast: Max 500 orders per bulk request');
        }
        return $this->httpPost('/create_order/bulk-order', ['data' => $orders]);
    }

    /**
     * Get delivery status by consignment ID
     */
    public function getDeliveryStatus(string $consignmentId): array {
        return $this->httpGet("/status_by_cid/{$consignmentId}");
    }

    /**
     * Track by invoice number
     */
    public function trackByInvoice(string $invoice): array {
        return $this->httpGet("/status_by_invoice/{$invoice}");
    }

    /**
     * Track parcel
     */
    public function trackParcel(string $consignmentId): array {
        return $this->getDeliveryStatus($consignmentId);
    }

    /**
     * Cancel delivery (only before pickup)
     */
    public function cancelDelivery(string $consignmentId): array {
        return $this->httpPost('/cancel_order', ['consignment_id' => $consignmentId]);
    }

    /**
     * Get current balance
     */
    public function getBalance(): array {
        return $this->httpGet('/get_balance');
    }

    /**
     * Fraud check by phone number
     * Note: Steadfast doesn't have a public fraud check API endpoint.
     * Uses the delivery status search by phone instead.
     */
    public function fraudCheck(string $phone): array {
        // Try the status endpoint which may return delivery history
        // The /fraud_check endpoint does not exist in Steadfast's public API
        try {
            return $this->httpGet('/fraud_check/' . urlencode($phone));
        } catch (Exception $e) {
            // Fallback: try searching by phone in status API
            try {
                return $this->httpGet('/status_by_phone/' . urlencode($phone));
            } catch (Exception $e2) {
                throw new Exception('Steadfast Fraud Check API উপলব্ধ নয়। Steadfast মার্চেন্ট প্যানেল থেকে ম্যানুয়ালি চেক করুন: https://portal.packzy.com');
            }
        }
    }

    /**
     * Delivery charge is flat-rate from admin settings (Steadfast doesn't provide a price API)
     */
    public function calculateDeliveryCharge(array $params): array {
        return ['message' => 'Steadfast uses flat-rate pricing set in admin panel'];
    }

    // ─── HTTP Helpers ───

    private function getHeaders(): array {
        return [
            'Content-Type: application/json',
            'Api-Key: ' . ($this->credentials['api_key'] ?? ''),
            'Secret-Key: ' . ($this->credentials['secret_key'] ?? ''),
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

        if ($error) throw new Exception("Steadfast HTTP Error: $error");
        
        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('Steadfast API Error (' . $httpCode . '): ' . ($data['message'] ?? $response));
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

        if ($error) throw new Exception("Steadfast HTTP Error: $error");
        
        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('Steadfast API Error (' . $httpCode . '): ' . ($data['message'] ?? $response));
        }

        return $data ?? [];
    }
}

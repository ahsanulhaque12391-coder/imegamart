<?php
/**
 * bKash Tokenized Checkout Integration
 * 
 * Flow: Grant Token → Create Payment → Execute Payment → Query Payment
 * 
 * Sandbox: https://tokenized.sandbox.bka.sh/v1.2.0-beta
 * Production: https://tokenized.pay.bka.sh/v1.2.0-beta
 * 
 * Required credentials: app_key, app_secret, username, password
 */

class BkashCheckout {
    private PDO $pdo;
    private array $credentials;
    private string $baseUrl;

    public function __construct(PDO $pdo, array $credentials) {
        $this->pdo = $pdo;
        $this->credentials = $credentials;
        $this->baseUrl = $credentials['base_url'] ?? 'https://tokenized.pay.bka.sh/v1.2.0-beta';
    }

    /**
     * Step 1: Grant Token
     */
    public function grantToken(): string {
        // Check cached token
        try {
            $stmt = $this->pdo->prepare("SELECT setting_value FROM site_settings WHERE setting_key = 'bkash_token'");
            $stmt->execute();
            $cached = $stmt->fetchColumn();
            if ($cached) {
                $tokenData = json_decode($cached, true);
                if ($tokenData && $tokenData['expires_at'] > time() + 30) {
                    return $tokenData['id_token'];
                }
                // Try refresh
                if (!empty($tokenData['refresh_token'])) {
                    try {
                        return $this->refreshToken($tokenData['refresh_token']);
                    } catch (Exception $e) { /* fall through */ }
                }
            }
        } catch (PDOException $e) { /* fall through */ }

        $response = $this->httpPost('/tokenized/checkout/token/grant', [
            'app_key' => $this->credentials['app_key'],
            'app_secret' => $this->credentials['app_secret'],
        ], [
            'username: ' . $this->credentials['username'],
            'password: ' . $this->credentials['password'],
        ]);

        if (empty($response['id_token'])) {
            throw new Exception('bKash: Token grant failed — ' . json_encode($response));
        }

        $this->storeToken($response);
        return $response['id_token'];
    }

    private function refreshToken(string $refreshToken): string {
        $response = $this->httpPost('/tokenized/checkout/token/refresh', [
            'app_key' => $this->credentials['app_key'],
            'app_secret' => $this->credentials['app_secret'],
            'refresh_token' => $refreshToken,
        ]);

        if (empty($response['id_token'])) {
            throw new Exception('bKash: Token refresh failed');
        }

        $this->storeToken($response);
        return $response['id_token'];
    }

    private function storeToken(array $response): void {
        $tokenData = json_encode([
            'id_token' => $response['id_token'],
            'refresh_token' => $response['refresh_token'] ?? '',
            'expires_at' => time() + ($response['expires_in'] ?? 3600),
        ]);
        
        try {
            $this->pdo->prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('bkash_token', ?) 
                ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)")
                ->execute([$tokenData]);
        } catch (PDOException $e) { /* non-critical */ }
    }

    /**
     * Step 2: Create Payment
     */
    public function createPayment(float $amount, string $merchantInvoice, string $callbackURL): array {
        $token = $this->grantToken();

        $response = $this->httpPost('/tokenized/checkout/create', [
            'mode' => '0011',
            'payerReference' => ' ',
            'callbackURL' => $callbackURL,
            'amount' => number_format($amount, 2, '.', ''),
            'currency' => 'BDT',
            'intent' => 'sale',
            'merchantInvoiceNumber' => $merchantInvoice,
        ], [
            'Authorization: ' . $token,
            'X-APP-Key: ' . $this->credentials['app_key'],
        ]);

        if (!empty($response['bkashURL'])) {
            // Store payment ID for later verification
            $this->storePaymentRequest($merchantInvoice, $response['paymentID'] ?? '');
        }

        return $response;
    }

    /**
     * Step 3: Execute Payment (after customer approves)
     */
    public function executePayment(string $paymentID): array {
        $token = $this->grantToken();

        $response = $this->httpPost('/tokenized/checkout/execute', [
            'paymentID' => $paymentID,
        ], [
            'Authorization: ' . $token,
            'X-APP-Key: ' . $this->credentials['app_key'],
        ]);

        return $response;
    }

    /**
     * Query Payment status
     */
    public function queryPayment(string $paymentID): array {
        $token = $this->grantToken();

        $response = $this->httpPost('/tokenized/checkout/payment/status', [
            'paymentID' => $paymentID,
        ], [
            'Authorization: ' . $token,
            'X-APP-Key: ' . $this->credentials['app_key'],
        ]);

        return $response;
    }

    /**
     * Search transaction
     */
    public function searchTransaction(string $trxID): array {
        $token = $this->grantToken();

        $response = $this->httpPost('/tokenized/checkout/general/searchTransaction', [
            'trxID' => $trxID,
        ], [
            'Authorization: ' . $token,
            'X-APP-Key: ' . $this->credentials['app_key'],
        ]);

        return $response;
    }

    /**
     * Refund payment
     */
    public function refundPayment(string $paymentID, string $trxID, float $amount, string $reason = ''): array {
        $token = $this->grantToken();

        $response = $this->httpPost('/tokenized/checkout/payment/refund', [
            'paymentID' => $paymentID,
            'trxID' => $trxID,
            'amount' => number_format($amount, 2, '.', ''),
            'reason' => $reason ?: 'Customer refund request',
            'sku' => 'refund',
        ], [
            'Authorization: ' . $token,
            'X-APP-Key: ' . $this->credentials['app_key'],
        ]);

        return $response;
    }

    private function storePaymentRequest(string $invoice, string $paymentId): void {
        try {
            $this->pdo->prepare("INSERT INTO payment_transactions (order_id, payment_method, payment_id, amount, status) VALUES (?, 'bkash', ?, 0, 'initiated')")
                ->execute([$invoice, $paymentId]);
        } catch (PDOException $e) { /* non-critical */ }
    }

    // ─── HTTP Helper ───

    private function httpPost(string $endpoint, array $body, array $extraHeaders = []): array {
        $headers = array_merge([
            'Content-Type: application/json',
            'Accept: application/json',
        ], $extraHeaders);

        $url = $this->baseUrl . $endpoint;
        $jsonBody = json_encode($body);

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $jsonBody,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_FOLLOWLOCATION => true,
        ]);
        
        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $error = curl_error($ch);
        $errno = curl_errno($ch);
        curl_close($ch);

        // Log for debugging
        if (function_exists('serverLog')) {
            serverLog("bKash API Call: $endpoint | HTTP $httpCode | cURL errno: $errno", $error ? 'ERROR' : 'INFO');
            if ($error) {
                serverLog("bKash cURL Error: $error", 'ERROR');
            }
            if ($httpCode >= 400 || !empty($error)) {
                serverLog("bKash Response: " . substr($response ?: '', 0, 500), 'ERROR');
            }
        }

        if ($error) {
            // Common SSL issues on shared hosting
            if ($errno === 60 || $errno === 77) {
                throw new Exception("bKash SSL error: SSL certificate problem on the server. Ask the hosting provider to update the CA bundle. ($error)");
            }
            throw new Exception("bKash HTTP Error: $error");
        }
        
        $data = json_decode($response, true);
        if ($httpCode >= 400) {
            throw new Exception('bKash API Error (' . $httpCode . '): ' . ($data['errorMessage'] ?? $data['message'] ?? $response));
        }

        // Check bKash-specific error codes
        if (!empty($data['statusCode']) && $data['statusCode'] !== '0000') {
            if (!empty($data['bkashURL'])) return $data; // createPayment returns URL even with statusCode
            throw new Exception('bKash Error [' . ($data['statusCode'] ?? '') . ']: ' . ($data['statusMessage'] ?? $data['errorMessage'] ?? json_encode($data)));
        }

        return $data ?? [];
    }
}

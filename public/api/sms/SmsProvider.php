<?php
/**
 * SMS provider contract + the MiMSMS adapter.
 *
 * Verified against the official published collection "MiMSMS API v2.1"
 * (https://apidoc.mimsms.com/, Postman collection 14759893/2sBXwpNBna) on
 * 2026-09-14. See docs/ORDER_GUARD_SMS.md for the exact fields and the one
 * detail that remains unverified (the non-200 error code table).
 *
 * Everything here runs server-side only. Credentials arrive from the private
 * .env via envGet() and are never returned, logged or echoed.
 */
require_once __DIR__ . '/../utils/env.php';
require_once __DIR__ . '/../utils/logger.php';

/**
 * Normalised send outcome.
 *
 * status is one of:
 *   provider_accepted — the gateway took the message (NOT proof of delivery)
 *   failed            — a definite, final rejection
 *   retryable         — a transient condition; try again with backoff
 *   unknown           — we could not learn whether it was accepted. Never blind-retry.
 */
final class SmsSendResult
{
    public string $status;
    public string $messageId;
    public string $trackingId;
    public string $error;
    public int $segments;
    public string $encoding;
    public array $raw;

    public function __construct(
        string $status,
        string $messageId = '',
        string $trackingId = '',
        string $error = '',
        int $segments = 0,
        string $encoding = '',
        array $raw = []
    ) {
        $this->status = $status;
        $this->messageId = $messageId;
        $this->trackingId = $trackingId;
        $this->error = $error;
        $this->segments = $segments;
        $this->encoding = $encoding;
        $this->raw = $raw;
    }
}

interface SmsProvider
{
    /** @param string $msisdn 8801XXXXXXXXX */
    public function send(string $msisdn, string $message): SmsSendResult;

    /** Delivery report for a previously accepted message. */
    public function deliveryReport(string $msisdn, string $trackingId): array;

    public function name(): string;
}

/**
 * Counts GSM-03.38 vs UCS-2 segments. Our Bangla template is always UCS-2
 * (70 chars single / 67 concatenated), which is what the provider bills.
 */
function smsEstimateSegments(string $message): array
{
    // Nowdoc: the GSM-03.38 basic set contains $, ' and ", none of which may be
    // interpreted here. CR/LF are appended separately.
    $gsmBasic = <<<'GSM'
 @£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà
GSM;
    $gsmBasic .= "
";

    $isGsm = true;
    $length = mb_strlen($message, 'UTF-8');
    for ($i = 0; $i < $length; $i++) {
        if (mb_strpos($gsmBasic, mb_substr($message, $i, 1, 'UTF-8'), 0, 'UTF-8') === false) {
            $isGsm = false;
            break;
        }
    }

    if ($isGsm) {
        $single = 160;
        $multi = 153;
        $encoding = 'GSM7';
    } else {
        $single = 70;
        $multi = 67;
        $encoding = 'UCS2';
    }

    $segments = $length <= $single ? 1 : (int) ceil($length / $multi);
    return ['segments' => max(1, $segments), 'encoding' => $encoding, 'length' => $length];
}

/**
 * Mock provider used by tests and by any environment where live sending is off.
 * It records what it was asked to send so tests can assert on it, and never
 * opens a socket.
 */
final class MockSmsProvider implements SmsProvider
{
    /** @var array<int,array{msisdn:string,message:string}> */
    public static array $sent = [];
    private string $behaviour;

    public function __construct(string $behaviour = 'accept')
    {
        $this->behaviour = $behaviour;
    }

    public function name(): string
    {
        return 'mock';
    }

    public function send(string $msisdn, string $message): SmsSendResult
    {
        $est = smsEstimateSegments($message);

        switch ($this->behaviour) {
            case 'fail':
                return new SmsSendResult('failed', '', '', 'mock permanent failure', $est['segments'], $est['encoding']);
            case 'retryable':
                return new SmsSendResult('retryable', '', '', 'mock transient failure', $est['segments'], $est['encoding']);
            case 'unknown':
                return new SmsSendResult('unknown', '', '', 'mock timeout', $est['segments'], $est['encoding']);
            default:
                self::$sent[] = ['msisdn' => $msisdn, 'message' => $message];
                $id = 'MOCK' . str_pad((string) count(self::$sent), 6, '0', STR_PAD_LEFT);
                return new SmsSendResult('provider_accepted', $id, 'TRK' . $id, '', $est['segments'], $est['encoding']);
        }
    }

    public function deliveryReport(string $msisdn, string $trackingId): array
    {
        return ['ok' => true, 'dlrCode' => '0', 'operatorStatus' => 'DELIVERED'];
    }
}

/**
 * MiMSMS v2 adapter.
 *
 * Send:    POST https://api.mimsms.com/api/V2/SMS   (JSON)
 *          { apiKey, userName, senderName, transactionType: "T", mobileNumber, message, campaignName? }
 *          transactionType "T" = transactional (OTP/alerts, ignores DND, max 1 recipient).
 * DLR:     POST https://api.mimsms.com/api/V2/DlrApi
 *          { apiKey, userName, mobileNumber, trackingId }
 * Balance: POST https://api.mimsms.com/api/V2/BalanceCheck
 *
 * senderName is REQUIRED even for a non-masking numeric sender; it must be one
 * of the Sender IDs registered on the account (sms.mimsms.com -> Utility ->
 * Sender ID). The account's server IP must also be whitelisted there.
 */
final class MimSmsProvider implements SmsProvider
{
    private string $baseUrl;
    private string $userName;
    private string $apiKey;
    private string $senderName;
    private int $timeout;

    public function __construct(string $userName, string $apiKey, string $senderName, ?string $baseUrl = null, int $timeout = 20)
    {
        $this->userName = $userName;
        $this->apiKey = $apiKey;
        $this->senderName = $senderName;
        // Endpoint stays server-controlled; the .env may only override the host
        // for a sandbox, and it must be HTTPS.
        $candidate = $baseUrl !== null && $baseUrl !== '' ? $baseUrl : 'https://api.mimsms.com';
        if (stripos($candidate, 'https://') !== 0) {
            $candidate = 'https://api.mimsms.com';
        }
        $this->baseUrl = rtrim($candidate, '/');
        $this->timeout = $timeout;
    }

    public function name(): string
    {
        return 'mimsms';
    }

    /** Strip anything secret before a value can reach a log. */
    private function redact(string $text): string
    {
        $replacements = [];
        if ($this->apiKey !== '') {
            $replacements[$this->apiKey] = '[REDACTED_API_KEY]';
        }
        if ($this->userName !== '') {
            $replacements[$this->userName] = '[REDACTED_USERNAME]';
        }
        return $replacements === [] ? $text : strtr($text, $replacements);
    }

    /**
     * @return array{ok:bool, http:int, body:array|null, rawLen:int, error:string, timeout:bool}
     */
    private function post(string $path, array $payload): array
    {
        $url = $this->baseUrl . $path;
        $json = json_encode($payload, JSON_UNESCAPED_UNICODE);

        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $json,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json', 'Accept: application/json'],
            CURLOPT_TIMEOUT        => $this->timeout,
            CURLOPT_CONNECTTIMEOUT => 10,
            // Verified HTTPS, always. Never make these configurable.
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_PROTOCOLS      => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false,
        ]);

        $body = curl_exec($ch);
        $errNo = curl_errno($ch);
        $errMsg = curl_error($ch);
        $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($body === false) {
            $timeout = in_array($errNo, [CURLE_OPERATION_TIMEDOUT, CURLE_COULDNT_CONNECT], true);
            return [
                'ok' => false, 'http' => $http, 'body' => null, 'rawLen' => 0,
                'error' => $this->redact('curl(' . $errNo . '): ' . $errMsg),
                'timeout' => $timeout,
            ];
        }

        $decoded = json_decode((string) $body, true);
        return [
            'ok' => true,
            'http' => $http,
            'body' => is_array($decoded) ? $decoded : null,
            'rawLen' => strlen((string) $body),
            'error' => '',
            'timeout' => false,
        ];
    }

    public function send(string $msisdn, string $message): SmsSendResult
    {
        $est = smsEstimateSegments($message);

        $response = $this->post('/api/V2/SMS', [
            'apiKey'          => $this->apiKey,
            'userName'        => $this->userName,
            'senderName'      => $this->senderName,
            'transactionType' => 'T',
            'mobileNumber'    => $msisdn,
            'message'         => $message,
        ]);

        if (!$response['ok']) {
            // A timeout leaves acceptance genuinely uncertain: the gateway may
            // have queued the SMS. Mark unknown so nothing blind-retries it.
            $status = $response['timeout'] ? 'unknown' : 'retryable';
            return new SmsSendResult($status, '', '', $response['error'], $est['segments'], $est['encoding']);
        }

        $body = $response['body'];
        if (!is_array($body)) {
            return new SmsSendResult('unknown', '', '', 'unparseable provider response', $est['segments'], $est['encoding']);
        }

        $statusCode = (string) ($body['statusCode'] ?? '');
        $statusText = strtolower((string) ($body['status'] ?? ''));
        $resultText = (string) ($body['responseResult'] ?? '');

        if ($statusCode === '200' && ($statusText === 'success' || $statusText === 'ok')) {
            $tracking = '';
            $success = $body['success_Data'] ?? null;
            if (is_array($success)) {
                // v2 returns a flat array for one recipient and a nested one for
                // promotional batches; we only ever send to a single number.
                $first = $success[0] ?? null;
                if (is_array($first) && isset($first[0]) && is_array($first[0])) {
                    $first = $first[0];
                }
                if (is_array($first)) {
                    $tracking = (string) ($first['trackingId'] ?? '');
                }
            }
            return new SmsSendResult(
                'provider_accepted',
                (string) ($body['trxnId'] ?? ''),
                $tracking !== '' ? $tracking : (string) ($body['trxnId'] ?? ''),
                '',
                $est['segments'],
                $est['encoding'],
                ['statusCode' => $statusCode, 'responseResult' => $resultText]
            );
        }

        // Non-200 bodies: the published docs only tabulate the 200 success
        // shape, so we classify conservatively by HTTP transport semantics and
        // treat anything ambiguous as a final failure rather than retrying into
        // a possible duplicate send.
        $retryableHttp = in_array($response['http'], [429, 500, 502, 503, 504], true);
        return new SmsSendResult(
            $retryableHttp ? 'retryable' : 'failed',
            '',
            '',
            $this->redact(sprintf('http=%d statusCode=%s result=%s', $response['http'], $statusCode, $resultText)),
            $est['segments'],
            $est['encoding'],
            ['statusCode' => $statusCode]
        );
    }

    public function deliveryReport(string $msisdn, string $trackingId): array
    {
        $response = $this->post('/api/V2/DlrApi', [
            'apiKey'       => $this->apiKey,
            'userName'     => $this->userName,
            'mobileNumber' => $msisdn,
            'trackingId'   => $trackingId,
        ]);

        if (!$response['ok'] || !is_array($response['body'])) {
            return ['ok' => false, 'error' => $response['error'] !== '' ? $response['error'] : 'no DLR response'];
        }

        $body = $response['body'];
        return [
            'ok'             => true,
            'dlrCode'        => (string) ($body['dlrCode'] ?? ''),
            'operatorStatus' => (string) ($body['operatorStatus'] ?? ''),
            'trackingId'     => (string) ($body['trackingId'] ?? ''),
        ];
    }

    /** Account balance, for the admin status panel. */
    public function balance(): array
    {
        $response = $this->post('/api/V2/BalanceCheck', [
            'userName' => $this->userName,
            'apiKey'   => $this->apiKey,
        ]);
        if (!$response['ok'] || !is_array($response['body'])) {
            return ['ok' => false, 'error' => $response['error'] !== '' ? $response['error'] : 'no balance response'];
        }
        $data = $response['body']['data'][0] ?? null;
        return [
            'ok'      => true,
            'balance' => is_array($data) ? (string) ($data['balance'] ?? '') : (string) ($response['body']['responseResult'] ?? ''),
        ];
    }
}

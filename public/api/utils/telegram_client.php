<?php
/**
 * Minimal Telegram Bot API client (https://core.telegram.org/bots/api).
 *
 * - PHP only, HTTPS only, certificate and host verified, no redirects.
 * - The host is fixed; there is no caller- or storefront-supplied URL.
 * - Only an allowlisted set of methods can be called.
 * - Bounded connect/total timeouts.
 * - The token lives only inside the request URL built here; every error string
 *   leaving this file is redacted.
 *
 * Result categories let the dispatcher decide safely:
 *   ok, rate_limited (429 + retry_after), rejected (400), unauthorized (401),
 *   forbidden (403), not_found (404), server_error (5xx, safe to retry),
 *   network (failed BEFORE the request was sent: safe to retry),
 *   ambiguous (timed out after it may have been accepted: never auto-resend),
 *   config (no usable token for this profile).
 */

require_once __DIR__ . '/telegram_registry.php';

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const TELEGRAM_ALLOWED_METHODS = ['getMe', 'getChat', 'sendMessage', 'editMessageText', 'editMessageReplyMarkup', 'deleteMessage',
    'getUpdates', 'getWebhookInfo', 'setWebhook', 'deleteWebhook', 'answerCallbackQuery'];

/**
 * The secret Telegram echoes in X-Telegram-Bot-Api-Secret-Token on every
 * webhook call for this bot. Derived from the bot's own token, so it needs no
 * extra .env entry, differs per bot and changes when the token is rotated.
 */
function telegramWebhookSecret(string $botAlias): ?string
{
    $token = telegramBotToken($botAlias);
    return $token === null ? null : hash_hmac('sha256', 'immbd-telegram-webhook:' . $botAlias, $token);
}

/**
 * Send one message straight to every private chat (positive chat id) the
 * registry routes through $botAlias. Groups are skipped and nothing is queued
 * or stored, because callers pass secrets such as admin reset codes.
 *
 * @return bool true when at least one chat took it (or may have: ambiguous)
 */
function telegramSendPrivate(string $botAlias, string $html): bool
{
    $registry = telegramRegistry();
    if (!$registry['enabled']) {
        return false;
    }
    $sent = false;
    $seen = [];
    foreach ($registry['destinations'] as $d) {
        if ($d['botAlias'] !== $botAlias || $d['status'] !== 'ok'
            || !preg_match('/^[1-9]\d*$/', $d['chatId']) || isset($seen[$d['chatId']])) {
            continue;
        }
        $seen[$d['chatId']] = true;
        $r = telegramCall($botAlias, 'sendMessage',
            ['chat_id' => $d['chatId'], 'text' => $html, 'parse_mode' => 'HTML', 'disable_web_page_preview' => true], 8);
        $sent = $sent || $r['ok'] || $r['category'] === 'ambiguous';
    }
    return $sent;
}

/**
 * Test seam: replace the HTTP transport for this process. The transport gets
 * (method, params, token) and returns
 *   ['http' => int, 'body' => ?string, 'sent' => bool, 'error' => string].
 */
function telegramTransport(?callable $transport = null, bool $set = false): ?callable
{
    static $override = null;
    if ($set) {
        $override = $transport;
    }
    return $override;
}

function telegramCurlTransport(string $method, array $params, string $token, int $timeout): array
{
    $ch = curl_init(TELEGRAM_API_BASE . '/bot' . $token . '/' . $method);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($params, JSON_UNESCAPED_UNICODE),
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => max(3, $timeout),
    ]);
    $body = curl_exec($ch);
    $errno = curl_errno($ch);
    $error = curl_error($ch);
    $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    // Bytes were uploaded => Telegram may have received (and acted on) the call.
    $sent = (float) curl_getinfo($ch, CURLINFO_SIZE_UPLOAD) > 0 || $http > 0;
    curl_close($ch);
    return [
        'http' => $http,
        'body' => $body === false ? null : (string) $body,
        'sent' => $errno === 0 ? true : $sent,
        'error' => $errno === 0 ? '' : "curl $errno: $error",
    ];
}

/**
 * Call one Bot API method as the given bot profile.
 *
 * @return array{ok:bool, category:string, result:mixed, description:string, retryAfter:int, errorCode:int}
 */
function telegramCall(string $botAlias, string $method, array $params, int $timeout = 10): array
{
    $out = ['ok' => false, 'category' => 'config', 'result' => null, 'description' => '', 'retryAfter' => 0, 'errorCode' => 0];
    if (!in_array($method, TELEGRAM_ALLOWED_METHODS, true)) {
        $out['description'] = 'method not allowed';
        return $out;
    }
    $token = telegramBotToken($botAlias);
    if ($token === null) {
        $out['description'] = 'bot profile has no usable token';
        return $out;
    }

    $transport = telegramTransport() ?? static function (string $m, array $p, string $t) use ($timeout): array {
        return telegramCurlTransport($m, $p, $t, $timeout);
    };
    try {
        $raw = $transport($method, $params, $token);
    } catch (Throwable $e) {
        $raw = ['http' => 0, 'body' => null, 'sent' => false, 'error' => $e->getMessage()];
    }
    unset($token);

    $http = (int) ($raw['http'] ?? 0);
    $body = $raw['body'] ?? null;
    $decoded = is_string($body) ? json_decode($body, true) : null;

    if ($body === null || $http === 0) {
        // No HTTP response. Sent-but-timed-out is ambiguous; never-sent is safe to retry.
        $out['category'] = !empty($raw['sent']) ? 'ambiguous' : 'network';
        $out['description'] = telegramRedact((string) ($raw['error'] ?? 'no response'));
        return $out;
    }
    if (!is_array($decoded)) {
        $out['category'] = $http >= 500 ? 'server_error' : 'ambiguous';
        $out['description'] = 'HTTP ' . $http . ': unreadable response';
        return $out;
    }
    if (!empty($decoded['ok'])) {
        $out['ok'] = true;
        $out['category'] = 'ok';
        $out['result'] = $decoded['result'] ?? null;
        return $out;
    }

    $code = (int) ($decoded['error_code'] ?? $http);
    $out['errorCode'] = $code;
    $out['description'] = telegramRedact((string) ($decoded['description'] ?? ('HTTP ' . $http)));
    if ($code === 429) {
        $out['category'] = 'rate_limited';
        $out['retryAfter'] = max(1, (int) ($decoded['parameters']['retry_after'] ?? 5));
    } elseif ($code === 401) {
        $out['category'] = 'unauthorized';
    } elseif ($code === 403) {
        $out['category'] = 'forbidden';
    } elseif ($code === 404) {
        $out['category'] = 'not_found';
    } elseif ($code >= 500) {
        $out['category'] = 'server_error';
    } else {
        $out['category'] = 'rejected';
    }
    return $out;
}

<?php
/**
 * Confirm / Cancel buttons on the Telegram new-order alert.
 *
 * - A tap runs the admin orders page's own change (orderApplyChange), so a
 *   Telegram confirmation sends the order's Purchase exactly like an admin
 *   confirmation, and still only once (purchase_event_dispatch).
 * - Every action takes two taps: the first only swaps in a "Yes / No" row.
 * - Who may tap: the Telegram user ids in TELEGRAM_ACTION_USER_IDS. When that
 *   list is empty, only the person in a PRIVATE chat with the bot (whose chat id
 *   is their own user id). A group without the list never gets buttons.
 * - What a tap may act on: only the order of an alert this site delivered to
 *   that very chat and message.
 * - Switched on per bot by `php bin/telegram_setup.php actions-on ALIAS`, which
 *   also registers the webhook (public/api/telegram/webhook.php).
 */

require_once __DIR__ . '/telegram_registry.php';
require_once __DIR__ . '/telegram_client.php';
require_once __DIR__ . '/telegram_dispatch.php';

const TELEGRAM_ACTIONS_SETTING = 'telegram_order_actions';
/** o + step + ':' + order id. c/x ask, C/X do, b back. Well inside Telegram's 64 bytes. */
const TELEGRAM_CALLBACK_PATTERN = '/^o([cxCXb]):([A-Za-z0-9_-]{3,50})$/';
const TELEGRAM_FULFILMENT_LABELS = [
    'received' => 'নতুন, কনফার্ম হয়নি', 'confirmed' => 'কনফার্মড', 'processing' => 'প্রসেসিং',
    'ready_to_ship' => 'পাঠানোর জন্য প্রস্তুত', 'dispatched' => 'কুরিয়ারে', 'delivered' => 'ডেলিভারড',
    'cancelled' => 'বাতিল', 'returned' => 'ফেরত',
];

function telegramActionsSettings(PDO $pdo): array
{
    try {
        $stmt = $pdo->prepare('SELECT setting_value FROM site_settings WHERE setting_key = ? LIMIT 1');
        $stmt->execute([TELEGRAM_ACTIONS_SETTING]);
        $saved = json_decode((string) $stmt->fetchColumn(), true);
    } catch (PDOException $e) {
        return ['bots' => []];
    }
    return is_array($saved) && is_array($saved['bots'] ?? null) ? $saved : ['bots' => []];
}

function telegramActionsEnabledFor(PDO $pdo, string $botAlias): bool
{
    return !empty(telegramActionsSettings($pdo)['bots'][$botAlias]);
}

function telegramActionsSetEnabled(PDO $pdo, string $botAlias, bool $on): void
{
    $settings = telegramActionsSettings($pdo);
    if ($on) {
        $settings['bots'][$botAlias] = true;
    } else {
        unset($settings['bots'][$botAlias]);
    }
    $pdo->prepare('INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?)
                   ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)')
        ->execute([TELEGRAM_ACTIONS_SETTING, json_encode($settings)]);
}

/** Numeric Telegram user ids allowed to tap, from the private .env. */
function telegramActionUserIds(): array
{
    $ids = [];
    foreach (explode(',', telegramEnvValue('TELEGRAM_ACTION_USER_IDS')) as $part) {
        $part = trim($part);
        if (preg_match('/^[1-9]\d{0,19}$/', $part)) {
            $ids[] = $part;
        }
    }
    return $ids;
}

/** Whether a tap in this chat could ever be allowed, so buttons are worth showing there. */
function telegramActionsUsableIn(string $chatId): bool
{
    // A positive chat id is a private chat with one user; groups are negative.
    return telegramActionUserIds() !== [] || preg_match('/^[1-9]\d*$/', $chatId) === 1;
}

function telegramActionAllowed(string $fromId, string $chatId, string $chatType): bool
{
    $list = telegramActionUserIds();
    if ($list !== []) {
        return in_array($fromId, $list, true);
    }
    return $chatType === 'private' && $fromId !== '' && $fromId === $chatId;
}

function telegramOrderKeyboard(string $orderId, string $step = 'main'): array
{
    $button = static fn (string $text, string $code): array => ['text' => $text, 'callback_data' => "o$code:$orderId"];
    if ($step === 'confirm') {
        return ['inline_keyboard' => [[$button('✅ হ্যাঁ, কনফার্ম করুন', 'C'), $button('↩️ না', 'b')]]];
    }
    if ($step === 'cancel') {
        return ['inline_keyboard' => [[$button('❌ হ্যাঁ, বাতিল করুন', 'X'), $button('↩️ না', 'b')]]];
    }
    return ['inline_keyboard' => [[$button('✅ কনফার্ম', 'c'), $button('❌ বাতিল', 'x')]]];
}

/**
 * Handle one callback_query from the webhook. Answers the tap and edits the
 * alert itself. Returns ['result' => ..., 'after' => 'confirmed'|'', 'orderId' => ...]:
 * on 'confirmed' the webhook runs telegramOrderConfirmed() after replying to
 * Telegram, because the Purchase sends can take seconds.
 */
function telegramHandleCallback(PDO $pdo, string $botAlias, array $cb): array
{
    $cbId = (string) ($cb['id'] ?? '');
    $answer = static function (string $text, bool $alert = false) use ($botAlias, $cbId): void {
        if ($cbId !== '') {
            telegramCall($botAlias, 'answerCallbackQuery',
                ['callback_query_id' => $cbId, 'text' => mb_substr($text, 0, 190), 'show_alert' => $alert], 8);
        }
    };
    $done = static fn (string $result, string $after = '', string $orderId = ''): array
        => ['result' => $result, 'after' => $after, 'orderId' => $orderId];

    if (!preg_match(TELEGRAM_CALLBACK_PATTERN, (string) ($cb['data'] ?? ''), $m)) {
        $answer('এই বাটনটি আর কাজ করে না।');
        return $done('bad_data');
    }
    [, $step, $orderId] = $m;
    $msg = is_array($cb['message'] ?? null) ? $cb['message'] : [];
    $chatId = (string) ($msg['chat']['id'] ?? '');
    $chatType = (string) ($msg['chat']['type'] ?? '');
    $messageId = (int) ($msg['message_id'] ?? 0);
    $fromId = (string) ($cb['from']['id'] ?? '');

    if (!telegramActionsEnabledFor($pdo, $botAlias)) {
        $answer('Telegram বাটন এখন বন্ধ। Admin panel থেকে করুন।', true);
        return $done('disabled');
    }
    if (!telegramActionAllowed($fromId, $chatId, $chatType)) {
        serverLog("Telegram order button refused for user $fromId in chat $chatId", 'WARN');
        $answer('আপনার এই কাজের অনুমতি নেই।', true);
        return $done('forbidden');
    }

    // Only the order of an alert this site delivered to this very chat and message.
    $bot = telegramBotRows($pdo)[$botAlias] ?? null;
    $known = false;
    if ($bot && $bot['status'] === 'verified' && $messageId > 0) {
        $stmt = $pdo->prepare(
            "SELECT 1 FROM telegram_deliveries d JOIN telegram_events e ON e.id = d.event_id
              WHERE d.bot_id = ? AND d.chat_id = ? AND d.provider_message_id = ? AND d.status = 'sent'
                AND e.event_type = 'order_new' AND e.order_id = ? LIMIT 1"
        );
        $stmt->execute([(string) $bot['bot_id'], $chatId, (string) $messageId, $orderId]);
        $known = (bool) $stmt->fetchColumn();
    }
    if (!$known) {
        $answer('এই বার্তাটি চেনা যায়নি। Admin panel থেকে করুন।', true);
        return $done('unknown_message');
    }

    $setKeyboard = static function (array $keyboard) use ($botAlias, $chatId, $messageId): void {
        telegramCall($botAlias, 'editMessageReplyMarkup', ['chat_id' => $chatId, 'message_id' => $messageId, 'reply_markup' => $keyboard], 8);
    };
    // The alert as sent, plus one status line; the buttons go unless a row is passed.
    $setFooter = static function (string $line, ?array $keyboard = null) use ($botAlias, $chatId, $messageId, $msg, $setKeyboard): void {
        $keyboard = $keyboard ?? ['inline_keyboard' => []];
        $text = (string) ($msg['text'] ?? '');
        if ($text === '') {
            $setKeyboard($keyboard);
            return;
        }
        telegramCall($botAlias, 'editMessageText', [
            'chat_id' => $chatId, 'message_id' => $messageId, 'text' => telegramBound($text . "\n\n" . $line),
            'reply_markup' => $keyboard, 'link_preview_options' => ['is_disabled' => true],
        ], 8);
    };

    if ($step === 'c' || $step === 'x' || $step === 'b') {
        $setKeyboard(telegramOrderKeyboard($orderId, ['c' => 'confirm', 'x' => 'cancel', 'b' => 'main'][$step]));
        $answer(['c' => 'কনফার্ম করলে Meta-তে Purchase যাবে। নিশ্চিত হলে "হ্যাঁ" চাপুন।',
            'x' => 'নিশ্চিত হলে "হ্যাঁ, বাতিল করুন" চাপুন।', 'b' => ''][$step]);
        return $done('asked', '', $orderId);
    }

    require_once __DIR__ . '/order_change.php';
    require_once __DIR__ . '/order_guard.php'; // guardAudit()
    $to =$step === 'C' ? 'confirmed' : 'cancelled';
    $who = telegramNeutralize(trim((string) ($cb['from']['first_name'] ?? '') . ' ' . (string) ($cb['from']['last_name'] ?? '')), 40);
    $pdo->beginTransaction();
    try {
        // 'moderator': may confirm and cancel, nothing about money or exports.
        $res = orderApplyChange($pdo, null, 'Telegram: ' . ($who !== '' ? $who : 'user') . " ($fromId)", 'moderator',
            ['orderId' => $orderId, 'dimension' => 'fulfilment', 'to' => $to, 'reason' => 'Telegram button']);
        $res['ok'] ? $pdo->commit() : $pdo->rollBack();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        serverLog('Telegram order button failed: ' . $e->getMessage(), 'ERROR');
        $answer('সেভ করা যায়নি। আবার চেষ্টা করুন বা Admin panel থেকে করুন।', true);
        return $done('error', '', $orderId);
    }

    $stmt = $pdo->prepare('SELECT status FROM orders WHERE order_id = ? LIMIT 1');
    $stmt->execute([$orderId]);
    $state = fulfilmentState((string) $stmt->fetchColumn());
    $stateLabel = TELEGRAM_FULFILMENT_LABELS[$state] ?? $state;
    if (!$res['ok']) {
        // Usually already handled on the admin page: show where it is now.
        $setFooter('ℹ️ অর্ডারের অবস্থা এখন: ' . $stateLabel, $state === 'received' ? telegramOrderKeyboard($orderId) : null);
        $answer('করা গেল না: অর্ডারটি এখন ' . $stateLabel . '।', true);
        return $done('refused', '', $orderId);
    }

    guardAudit($pdo, null, 'order_update', $orderId, "fulfilment->$to via Telegram user $fromId");
    $setFooter(($to === 'confirmed' ? '✅ কনফার্ম করা হয়েছে' : '❌ বাতিল করা হয়েছে')
        . ($who !== '' ? " — $who" : '') . ', ' . telegramDhakaTime($pdo, dbNow($pdo)));
    $answer($to === 'confirmed' ? '✅ কনফার্ম হয়েছে।' : '❌ অর্ডার বাতিল হয়েছে।');
    return $done($to, $to === 'confirmed' ? 'confirmed' : '', $orderId);
}

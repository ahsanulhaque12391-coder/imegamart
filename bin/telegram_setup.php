<?php
/**
 * Telegram setup helper (CLI only). Reads tokens from the private .env itself;
 * no token is ever printed, put in a URL for a browser, or sent anywhere but
 * api.telegram.org.
 *
 *   php bin/telegram_setup.php status
 *       Registered profiles/destinations and redacted diagnostics.
 *   php bin/telegram_setup.php verify
 *       getMe for every bot, getChat for every destination (stores identities).
 *   php bin/telegram_setup.php find-chats ALIAS
 *       Chats that recently messaged/added bot ALIAS: prints ONLY chat id, type,
 *       a short title and topic ids — never message text or full updates.
 *       Read-only: refuses if a webhook is set, never clears pending updates.
 *   php bin/telegram_setup.php template bot ALIAS
 *   php bin/telegram_setup.php template destination ALIAS BOT_ALIAS
 *       Blank .env lines for a new profile/destination.
 *   php bin/telegram_setup.php accept-identity ALIAS
 *       The token of ALIAS now belongs to a different bot: accept it explicitly.
 *   php bin/telegram_setup.php actions-on ALIAS
 *       Confirm/Cancel buttons on ALIAS's new-order alerts: registers the
 *       webhook (APP_URL/api/telegram/webhook.php) and switches the buttons on.
 *       While it is on, find-chats cannot be used for ALIAS.
 *   php bin/telegram_setup.php actions-off ALIAS
 *       Removes the webhook and the buttons again.
 *   php bin/telegram_setup.php actions-status
 *       Buttons on/off and the webhook's last error, per bot.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$apiDir = getenv('IMEGAMART_API_DIR') ?: '';
if ($apiDir === '') {
    $root = dirname(__DIR__);
    foreach (['/public_html/api', '/public/api'] as $candidate) {
        if (is_file($root . $candidate . '/config.php')) {
            $apiDir = $root . $candidate;
            break;
        }
    }
}
if ($apiDir === '' || !is_file($apiDir . '/config.php')) {
    fwrite(STDERR, 'Cannot locate the API directory. Set IMEGAMART_API_DIR to the folder containing config.php.' . PHP_EOL);
    exit(1);
}
require_once $apiDir . '/utils/telegram_registry.php';
require_once $apiDir . '/utils/telegram_client.php';

$command = $argv[1] ?? 'status';

if ($command === 'template') {
    $text = telegramEnvTemplate((string) ($argv[2] ?? ''), (string) ($argv[3] ?? ''), (string) ($argv[4] ?? ''));
    if ($text === null) {
        fwrite(STDERR, "Usage: template bot ALIAS | template destination ALIAS BOT_ALIAS (ALIAS: A-Z and 0-9)\n");
        exit(2);
    }
    echo $text;
    exit(0);
}

$registry = telegramRegistry();

if ($command === 'status') {
    echo 'TELEGRAM_ENABLED: ' . ($registry['enabled'] ? 'on' : 'off (empty or false)') . PHP_EOL;
    foreach ($registry['bots'] as $alias => $bot) {
        echo "bot  $alias: {$bot['status']}" . ($bot['expectedUsername'] ? " (expects @{$bot['expectedUsername']})" : '') . PHP_EOL;
    }
    foreach ($registry['destinations'] as $alias => $dest) {
        echo "dest $alias: {$dest['status']} via {$dest['botAlias']}" . ($dest['threadId'] !== '' ? ", topic {$dest['threadId']}" : '') . PHP_EOL;
    }
    foreach ($registry['diagnostics'] as $line) {
        echo "  ! $line" . PHP_EOL;
    }
    if (!$registry['bots']) {
        echo 'No bot profiles registered. See docs/TELEGRAM_LEADS_BN.md.' . PHP_EOL;
    }
    exit(0);
}

if ($command === 'find-chats') {
    $alias = (string) ($argv[2] ?? '');
    if (($registry['bots'][$alias]['status'] ?? '') !== 'ok') {
        fwrite(STDERR, "Bot profile '$alias' is not registered with a well-formed token.\n");
        exit(2);
    }
    $hook = telegramCall($alias, 'getWebhookInfo', [], 8);
    if (!$hook['ok']) {
        fwrite(STDERR, "getWebhookInfo failed: {$hook['description']}\n");
        exit(1);
    }
    if (!empty($hook['result']['url'])) {
        echo "Bot $alias has a webhook set (another integration receives its updates).\n"
            . "Not calling getUpdates and not changing that webhook. Take the chat id from that integration instead.\n";
        exit(3);
    }
    // No offset: nothing is confirmed or cleared. No allowed_updates: the bot's
    // existing update settings are left exactly as they are.
    $updates = telegramCall($alias, 'getUpdates', ['limit' => 100, 'timeout' => 0], 15);
    if (!$updates['ok']) {
        fwrite(STDERR, "getUpdates failed: {$updates['description']}" . ($updates['errorCode'] === 409 ? ' (another process is polling this bot)' : '') . "\n");
        exit(1);
    }
    $chats = [];
    foreach ((array) $updates['result'] as $u) {
        foreach (['message', 'edited_message', 'channel_post', 'my_chat_member', 'chat_member'] as $k) {
            $chat = $u[$k]['chat'] ?? null;
            if (!is_array($chat) || !isset($chat['id'])) {
                continue;
            }
            $id = (string) $chat['id'];
            $title = (string) ($chat['title'] ?? $chat['first_name'] ?? '');
            $chats[$id] = $chats[$id] ?? ['type' => (string) ($chat['type'] ?? ''), 'title' => mb_substr($title, 0, 30), 'topics' => []];
            if (isset($u[$k]['message_thread_id'])) {
                $chats[$id]['topics'][(int) $u[$k]['message_thread_id']] = true;
            }
        }
    }
    if (!$chats) {
        echo "No recent chats. Open the bot and press Start (private), or add it to the group and send a message there, then run this again.\n";
        exit(0);
    }
    foreach ($chats as $id => $c) {
        $warn = $c['type'] === 'channel' ? '   <- channel: NOT allowed for customer alerts' : '';
        echo "chat_id=$id  type={$c['type']}  title='" . $c['title'] . "'"
            . ($c['topics'] ? '  topics=' . implode(',', array_keys($c['topics'])) : '') . $warn . PHP_EOL;
    }
    exit(0);
}

// The remaining commands need the database.
require_once $apiDir . '/config.php';
require_once $apiDir . '/utils/telegram_schema.php';
require_once $apiDir . '/utils/checkout_leads.php';
require_once $apiDir . '/utils/telegram_actions.php';
$pdo = getDB();
telegramSchemaApply($pdo);

if ($command === 'verify') {
    foreach (telegramVerifyBots($pdo) as $alias => $r) {
        echo "bot  $alias: {$r['status']}" . (isset($r['username']) ? ' @' . $r['username'] : '')
            . (isset($r['duplicateOf']) ? " (same bot as {$r['duplicateOf']})" : '')
            . (isset($r['error']) ? ' — ' . $r['error'] : '') . PHP_EOL;
    }
    foreach (telegramVerifyDestinations($pdo) as $alias => $r) {
        echo "dest $alias: {$r['status']}" . (isset($r['chatType']) ? " ({$r['chatType']})" : '')
            . (isset($r['error']) ? ' — ' . $r['error'] : '') . PHP_EOL;
    }
    echo "Verified destinations stay inactive until an admin enables them and chooses their events.\n";
    exit(0);
}

if ($command === 'accept-identity') {
    $alias = (string) ($argv[2] ?? '');
    if (telegramAcceptIdentity($pdo, $alias)) {
        echo "Accepted the new bot identity for $alias. Its destinations were disabled; verify and re-enable them.\n";
        exit(0);
    }
    fwrite(STDERR, "No pending identity change for '$alias'. Run 'verify' first.\n");
    exit(2);
}

if ($command === 'actions-on' || $command === 'actions-off') {
    $alias = (string) ($argv[2] ?? '');
    if (($registry['bots'][$alias]['status'] ?? '') !== 'ok') {
        fwrite(STDERR, "Bot profile '$alias' is not registered with a well-formed token.\n");
        exit(2);
    }
    if ($command === 'actions-off') {
        // Buttons off first: a tap that still arrives is answered "switched off".
        telegramActionsSetEnabled($pdo, $alias, false);
        $res = telegramCall($alias, 'deleteWebhook', ['drop_pending_updates' => true], 10);
        echo $res['ok'] ? "Buttons off and webhook removed for $alias.\n" : "Buttons off, but deleteWebhook failed: {$res['description']}\n";
        exit($res['ok'] ? 0 : 1);
    }
    if ((telegramBotRows($pdo)[$alias]['status'] ?? '') !== 'verified') {
        fwrite(STDERR, "Run 'verify' first: bot $alias is not verified.\n");
        exit(2);
    }
    $base = rtrim((string) envGet('APP_URL', ''), '/');
    if (!preg_match('~^https://[a-z0-9.-]+$~i', $base)) {
        fwrite(STDERR, "APP_URL must be the site's https origin (e.g. https://example.com).\n");
        exit(2);
    }
    $res = telegramCall($alias, 'setWebhook', [
        'url' => $base . '/api/telegram/webhook.php?bot=' . $alias,
        'secret_token' => telegramWebhookSecret($alias),
        'allowed_updates' => ['callback_query'],
        'drop_pending_updates' => true,
        'max_connections' => 5,
    ], 10);
    if (!$res['ok']) {
        fwrite(STDERR, "setWebhook failed: {$res['description']}\n");
        exit(1);
    }
    telegramActionsSetEnabled($pdo, $alias, true);
    echo "Buttons on for $alias. New-order alerts from now on carry Confirm / Cancel.\n";
    echo telegramActionUserIds() !== []
        ? "Allowed to tap: the user ids in TELEGRAM_ACTION_USER_IDS.\n"
        : "Allowed to tap: only the person in a private chat with the bot (TELEGRAM_ACTION_USER_IDS is empty).\n";
    foreach ($registry['destinations'] as $destAlias => $dest) {
        if ($dest['botAlias'] === $alias && !telegramActionsUsableIn($dest['chatId'])) {
            echo "  ! $destAlias is a group: it gets no buttons until TELEGRAM_ACTION_USER_IDS lists who may tap.\n";
        }
    }
    exit(0);
}

if ($command === 'actions-status') {
    foreach ($registry['bots'] as $alias => $bot) {
        $line = "bot  $alias: buttons " . (telegramActionsEnabledFor($pdo, $alias) ? 'on' : 'off');
        if ($bot['status'] === 'ok') {
            $hook = telegramCall($alias, 'getWebhookInfo', [], 8);
            $info = $hook['ok'] ? (array) $hook['result'] : [];
            $line .= ', webhook ' . (!empty($info['url']) ? 'set' : 'not set')
                . (isset($info['pending_update_count']) ? ", {$info['pending_update_count']} pending" : '')
                . (!empty($info['last_error_message']) ? ', last error: ' . telegramRedact((string) $info['last_error_message'])
                    . ' (' . gmdate('Y-m-d H:i', (int) ($info['last_error_date'] ?? 0)) . ' UTC)' : '');
        }
        echo $line . PHP_EOL;
    }
    exit(0);
}

fwrite(STDERR, "Unknown command. See the header of this file.\n");
exit(2);

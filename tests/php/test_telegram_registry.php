<?php
/**
 * Pure tests for the Telegram registry and client: alias validation, no
 * cross-bot fallback, chat ids kept as strings, a fourth profile without code
 * changes, token redaction, and response classification. No network, no DB.
 */

require_once __DIR__ . '/../../public/api/utils/telegram_registry.php';
require_once __DIR__ . '/../../public/api/utils/telegram_client.php';
require_once __DIR__ . '/../../public/api/utils/checkout_leads.php';

$tgTokenA = '1111111111:' . str_repeat('a', 35);
$tgTokenB = '2222222222:' . str_repeat('b', 35);

T::group('telegram/registry: aliases, profiles and destinations');
telegramEnvOverride([
    'TELEGRAM_ENABLED' => '',
    'TELEGRAM_BOT_ALIASES' => 'MAIN, main, MAIN, MAIN_BOT, ' . str_repeat('X', 25) . ', LEADS, EMPTY',
    'TELEGRAM_BOT_MAIN_TOKEN' => $tgTokenA,
    'TELEGRAM_BOT_MAIN_EXPECTED_USERNAME' => '@imega_mart_bot',
    'TELEGRAM_BOT_LEADS_TOKEN' => 'not-a-token',
    'TELEGRAM_DESTINATION_ALIASES' => 'OWNER,SALES,GHOST,BADCHAT,BADTOPIC,VIAEMPTY',
    'TELEGRAM_DEST_OWNER_BOT_ALIAS' => 'MAIN',
    'TELEGRAM_DEST_OWNER_CHAT_ID' => '-1001234567890123',
    'TELEGRAM_DEST_SALES_BOT_ALIAS' => 'MAIN',
    'TELEGRAM_DEST_SALES_CHAT_ID' => '5550001',
    'TELEGRAM_DEST_SALES_MESSAGE_THREAD_ID' => '7',
    'TELEGRAM_DEST_GHOST_BOT_ALIAS' => 'NOPE',
    'TELEGRAM_DEST_GHOST_CHAT_ID' => '1',
    'TELEGRAM_DEST_BADCHAT_BOT_ALIAS' => 'MAIN',
    'TELEGRAM_DEST_BADCHAT_CHAT_ID' => '@mychannel',
    'TELEGRAM_DEST_BADTOPIC_BOT_ALIAS' => 'MAIN',
    'TELEGRAM_DEST_BADTOPIC_CHAT_ID' => '42',
    'TELEGRAM_DEST_BADTOPIC_MESSAGE_THREAD_ID' => 'abc',
    'TELEGRAM_DEST_VIAEMPTY_BOT_ALIAS' => 'EMPTY',
    'TELEGRAM_DEST_VIAEMPTY_CHAT_ID' => '99',
], true);
$reg = telegramRegistry();
T::same(false, $reg['enabled'], 'an empty TELEGRAM_ENABLED means Telegram is off');
T::same(['MAIN', 'LEADS', 'EMPTY'], array_keys($reg['bots']), 'only valid, unique aliases are registered');
$diag = implode("\n", $reg['diagnostics']);
T::ok(strpos($diag, "'main' is not a valid alias") !== false, 'a lowercase alias is rejected with a diagnostic');
T::ok(strpos($diag, "'MAIN' is listed more than once") !== false, 'a duplicate alias is reported, not merged');
T::ok(strpos($diag, "'MAIN_BOT' is not a valid alias") !== false, 'underscores are rejected so variable names cannot collide');
T::same('ok', $reg['bots']['MAIN']['status'], 'a well-formed profile is ok');
T::same('1111111111', $reg['bots']['MAIN']['claimedBotId'], 'the bot id is read from the token prefix');
T::same('imega_mart_bot', $reg['bots']['MAIN']['expectedUsername'], 'a leading @ in the expected username is tolerated');
T::same('invalid_token', $reg['bots']['LEADS']['status'], 'a malformed token disables only that profile');
T::same('missing_token', $reg['bots']['EMPTY']['status'], 'a missing token disables only that profile');
T::same('ok', $reg['destinations']['OWNER']['status'], 'a complete destination is ok');
T::same('-1001234567890123', $reg['destinations']['OWNER']['chatId'], 'a large negative chat id is kept exactly, as a string');
T::same('7', $reg['destinations']['SALES']['threadId'], 'a topic id is kept');
T::same('unknown_bot', $reg['destinations']['GHOST']['status'], 'a destination naming an unregistered bot is refused');
T::same('invalid_chat', $reg['destinations']['BADCHAT']['status'], 'a username/link instead of a numeric chat id is refused');
T::same('invalid_thread', $reg['destinations']['BADTOPIC']['status'], 'a non-numeric topic id is refused');
T::same('bot_unavailable', $reg['destinations']['VIAEMPTY']['status'], 'no fallback to another bot when the named bot has no token');
T::ok(strpos(json_encode($reg), str_repeat('a', 35)) === false, 'the registry never contains a token');
T::ok(strpos($diag, str_repeat('a', 35)) === false, 'diagnostics never contain a token');

T::group('telegram/registry: token access is alias-scoped');
T::same($tgTokenA, telegramBotToken('MAIN'), 'the token is available only to the client, for a valid alias');
T::same(null, telegramBotToken('LEADS'), 'a malformed token is never used');
T::same(null, telegramBotToken('main'), 'no lookup by an unvalidated alias');
T::same(null, telegramBotToken('MAIN_TOKEN'), 'no arbitrary variable lookup through the alias');
T::same(null, telegramBotToken('NOPE'), 'an unregistered alias has no token');

T::group('telegram/registry: a fourth profile needs only .env');
telegramEnvOverride([
    'TELEGRAM_ENABLED' => 'true',
    'TELEGRAM_BOT_ALIASES' => 'MAIN,LEADS,ORDERS,FOURTH',
    'TELEGRAM_BOT_MAIN_TOKEN' => $tgTokenA,
    'TELEGRAM_BOT_LEADS_TOKEN' => $tgTokenB,
    'TELEGRAM_BOT_ORDERS_TOKEN' => '3333333333:' . str_repeat('c', 35),
    'TELEGRAM_BOT_FOURTH_TOKEN' => '4444444444:' . str_repeat('d', 35),
    'TELEGRAM_DESTINATION_ALIASES' => 'OWNER',
    'TELEGRAM_DEST_OWNER_BOT_ALIAS' => 'FOURTH',
    'TELEGRAM_DEST_OWNER_CHAT_ID' => '777',
], true);
$reg4 = telegramRegistry();
T::same(true, $reg4['enabled'], 'TELEGRAM_ENABLED=true turns Telegram on');
T::same(4, count(array_filter($reg4['bots'], static fn ($b) => $b['status'] === 'ok')), 'four profiles register without any source change');
T::same('ok', $reg4['destinations']['OWNER']['status'], 'a destination can use the fourth profile');
$revA = $reg4['destinations']['OWNER']['revision'];
telegramEnvOverride(array_merge(telegramEnvOverride(), ['TELEGRAM_DEST_OWNER_CHAT_ID' => '778']), true);
T::ok($revA !== telegramRegistry()['destinations']['OWNER']['revision'], 'a changed chat id is a new destination revision');

T::group('telegram/registry: templates and redaction');
T::same("# Bot profile LEADS — also add LEADS to TELEGRAM_BOT_ALIASES\nTELEGRAM_BOT_LEADS_TOKEN=\nTELEGRAM_BOT_LEADS_EXPECTED_USERNAME=\n",
    telegramEnvTemplate('bot', 'LEADS'), 'the Add Bot template is blank lines for the validated alias');
T::same(null, telegramEnvTemplate('bot', 'leads; rm -rf'), 'an invalid alias gets no template');
T::ok(strpos((string) telegramEnvTemplate('destination', 'SALES', 'MAIN'), 'TELEGRAM_DEST_SALES_CHAT_ID=' . "\n") !== false, 'a destination template leaves the chat id blank');
$leaky = 'curl 28: Operation timed out for https://api.telegram.org/bot' . $tgTokenA . '/sendMessage';
T::ok(strpos(telegramRedact($leaky), str_repeat('a', 35)) === false, 'a token inside an HTTP error URL is redacted');
T::ok(strpos(telegramRedact($leaky), '[redacted-token]') !== false, 'the redaction is visible');

T::group('telegram/client: response classification');
$tgNext = null;
telegramTransport(static function (string $method, array $params, string $token) use (&$tgNext): array {
    return $tgNext;
}, true);
$tgNext = ['http' => 200, 'body' => json_encode(['ok' => true, 'result' => ['message_id' => 5]]), 'sent' => true, 'error' => ''];
$r = telegramCall('MAIN', 'sendMessage', ['chat_id' => '1', 'text' => 'x']);
T::same(['ok', 5], [$r['category'], $r['result']['message_id']], 'success is ok with the message id');
$tgNext = ['http' => 429, 'body' => json_encode(['ok' => false, 'error_code' => 429, 'description' => 'Too Many Requests: retry after 9', 'parameters' => ['retry_after' => 9]]), 'sent' => true, 'error' => ''];
$r = telegramCall('MAIN', 'sendMessage', []);
T::same(['rate_limited', 9], [$r['category'], $r['retryAfter']], '429 honours retry_after');
$tgNext = ['http' => 0, 'body' => null, 'sent' => true, 'error' => $leaky];
$r = telegramCall('MAIN', 'sendMessage', []);
T::same('ambiguous', $r['category'], 'a timeout after sending is ambiguous (never auto-resent)');
T::ok(strpos($r['description'], str_repeat('a', 35)) === false, 'the ambiguous error text is redacted');
$tgNext = ['http' => 0, 'body' => null, 'sent' => false, 'error' => 'curl 7: could not connect'];
T::same('network', telegramCall('MAIN', 'sendMessage', [])['category'], 'a failure before sending is a safe network retry');
$tgNext = ['http' => 403, 'body' => json_encode(['ok' => false, 'error_code' => 403, 'description' => 'Forbidden: bot was blocked by the user']), 'sent' => true, 'error' => ''];
T::same('forbidden', telegramCall('MAIN', 'sendMessage', [])['category'], '403 is a definitive forbidden');
$tgNext = ['http' => 401, 'body' => json_encode(['ok' => false, 'error_code' => 401, 'description' => 'Unauthorized']), 'sent' => true, 'error' => ''];
T::same('unauthorized', telegramCall('MAIN', 'sendMessage', [])['category'], '401 is unauthorized');
T::same('config', telegramCall('MAIN', 'logOut', [])['category'], 'a method outside the allowlist is never called');
T::same('config', telegramCall('NOPE', 'sendMessage', [])['category'], 'an unregistered profile cannot send');
telegramTransport(null, true);

T::group('telegram/messages: customer text cannot inject links or mentions');
$n = telegramNeutralize("@admin visit https://evil.example/x /start #promo\u{202E}evil");
T::ok(strpos($n, '@') === false && strpos($n, 'https:') === false && strpos($n, '/start') === false && strpos($n, '#') === false,
    'mentions, URLs, commands and hashtags are neutralised');
T::ok(strpos($n, "\u{202E}") === false, 'bidi override characters are removed');
T::ok(mb_strlen(telegramNeutralize(str_repeat('ক', 500), 60)) <= 60, 'long text is bounded');

T::group('telegram/client: telegramSendPrivate (admin reset codes)');
$spEnv = [
    'TELEGRAM_ENABLED' => '1',
    'TELEGRAM_BOT_ALIASES' => 'ORDERS,LEADS',
    'TELEGRAM_BOT_ORDERS_TOKEN' => $tgTokenA,
    'TELEGRAM_BOT_LEADS_TOKEN' => $tgTokenB,
    'TELEGRAM_DESTINATION_ALIASES' => 'OWNER,GROUP,AGAIN,OTHER',
    'TELEGRAM_DEST_OWNER_BOT_ALIAS' => 'ORDERS',
    'TELEGRAM_DEST_OWNER_CHAT_ID' => '5550001',
    'TELEGRAM_DEST_GROUP_BOT_ALIAS' => 'ORDERS',
    'TELEGRAM_DEST_GROUP_CHAT_ID' => '-1001234567890',
    'TELEGRAM_DEST_AGAIN_BOT_ALIAS' => 'ORDERS',
    'TELEGRAM_DEST_AGAIN_CHAT_ID' => '5550001',
    'TELEGRAM_DEST_OTHER_BOT_ALIAS' => 'LEADS',
    'TELEGRAM_DEST_OTHER_CHAT_ID' => '5550009',
];
telegramEnvOverride($spEnv, true);
$spCalls = [];
$spNext = ['http' => 200, 'body' => json_encode(['ok' => true, 'result' => ['message_id' => 1]]), 'sent' => true, 'error' => ''];
telegramTransport(static function (string $method, array $params, string $token) use (&$spCalls, &$spNext): array {
    $spCalls[] = [$method, $params['chat_id'] ?? null, $token];
    return $spNext;
}, true);
T::same(true, telegramSendPrivate('ORDERS', 'code <code>123456</code>'), 'a delivered message reports true');
T::same([['sendMessage', '5550001', $tgTokenA]], $spCalls, 'only the private chat of that bot gets it: no group, no duplicate, no other bot');
$spCalls = [];
$spNext = ['http' => 403, 'body' => json_encode(['ok' => false, 'error_code' => 403, 'description' => 'Forbidden']), 'sent' => true, 'error' => ''];
T::same(false, telegramSendPrivate('ORDERS', 'x'), 'a refused message reports false');
$spNext = ['http' => 0, 'body' => null, 'sent' => true, 'error' => 'curl 28: timed out'];
T::same(true, telegramSendPrivate('ORDERS', 'x'), 'an ambiguous timeout counts as possibly delivered');
telegramEnvOverride(array_merge($spEnv, ['TELEGRAM_ENABLED' => '']), true);
$spCalls = [];
T::same([false, []], [telegramSendPrivate('ORDERS', 'x'), $spCalls], 'Telegram switched off sends nothing');
telegramTransport(null, true);

telegramEnvOverride(null, true);

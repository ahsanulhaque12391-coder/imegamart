<?php
/**
 * Telegram bot + destination registry, read ONLY from the private .env.
 *
 * Three separate concepts (see docs/TELEGRAM_LEADS_BN.md):
 *   bot profile   TELEGRAM_BOT_<ALIAS>_TOKEN, optional _EXPECTED_USERNAME
 *   destination   TELEGRAM_DEST_<ALIAS>_BOT_ALIAS, _CHAT_ID, optional _MESSAGE_THREAD_ID
 *   subscription  which destinations receive which event — a non-secret admin
 *                 setting in MySQL (telegram_destinations), never here.
 *
 * Aliases are listed in TELEGRAM_BOT_ALIASES / TELEGRAM_DESTINATION_ALIASES and
 * validated against a strict pattern; variable names are only ever BUILT from a
 * validated alias, so nothing here performs an arbitrary environment lookup.
 * Adding a fourth bot is a .env edit plus admin activation — no code change.
 *
 * The registry never contains a token. telegramBotToken() is the only reader,
 * and only the HTTP client calls it.
 */

require_once __DIR__ . '/env.php';

/** Uppercase letters and digits, starting with a letter. No underscore, so a
 *  constructed variable name can never collide with another alias's name. */
const TELEGRAM_ALIAS_PATTERN = '/^[A-Z][A-Z0-9]{0,23}$/';
/** BotFather format: numeric bot id, colon, secret. */
const TELEGRAM_TOKEN_PATTERN = '/^(\d{5,15}):[A-Za-z0-9_-]{30,64}$/';
/** A chat id is a (possibly negative, possibly 13+ digit) integer: kept as a string. */
const TELEGRAM_CHAT_PATTERN = '/^-?[1-9]\d{0,19}$/';
const TELEGRAM_THREAD_PATTERN = '/^[1-9]\d{0,9}$/';
const TELEGRAM_USERNAME_PATTERN = '/^[A-Za-z][A-Za-z0-9_]{2,30}bot$/i';

/** Test seam: an explicit env map replaces the private .env for this process. */
function telegramEnvOverride(?array $env = null, bool $set = false): ?array
{
    static $override = null;
    if ($set) {
        $override = $env;
    }
    return $override;
}

function telegramEnvValue(string $key): string
{
    $override = telegramEnvOverride();
    if ($override !== null) {
        return trim((string) ($override[$key] ?? ''));
    }
    return trim((string) envGet($key, ''));
}

/** Safe, bounded echo of operator-typed text in diagnostics. */
function telegramDiagText(string $value): string
{
    $value = preg_replace('/[^\x20-\x7E]/', '?', $value) ?? '';
    return strlen($value) > 24 ? substr($value, 0, 24) . '…' : $value;
}

/**
 * Parse an alias list. Returns [aliases[], diagnostics[]]; rejects malformed
 * entries and duplicates (a duplicate is reported, never silently merged).
 */
function telegramParseAliasList(string $raw, string $variable): array
{
    $aliases = [];
    $diag = [];
    if (trim($raw) === '') {
        return [[], []];
    }
    foreach (explode(',', $raw) as $part) {
        $alias = trim($part);
        if ($alias === '') {
            continue;
        }
        if (!preg_match(TELEGRAM_ALIAS_PATTERN, $alias)) {
            $diag[] = "$variable: '" . telegramDiagText($alias) . "' is not a valid alias (use A-Z and 0-9, starting with a letter, at most 24 characters).";
            continue;
        }
        if (in_array($alias, $aliases, true)) {
            $diag[] = "$variable: '$alias' is listed more than once.";
            continue;
        }
        $aliases[] = $alias;
    }
    return [$aliases, $diag];
}

/** Stable identity of a destination's address. A changed chat/topic/bot alias is a NEW revision. */
function telegramDestinationRevision(string $alias, string $botAlias, string $chatId, string $threadId): string
{
    return substr(hash('sha256', implode('|', [$alias, $botAlias, $chatId, $threadId])), 0, 16);
}

/**
 * The registry. Status per bot: ok | missing_token | invalid_token | invalid_username.
 * Status per destination: ok | unknown_bot | bot_unavailable | missing_chat | invalid_chat | invalid_thread.
 *
 * @return array{enabled:bool, bots:array<string,array>, destinations:array<string,array>, diagnostics:string[]}
 */
function telegramRegistry(): array
{
    $enabledRaw = strtolower(telegramEnvValue('TELEGRAM_ENABLED'));
    $registry = [
        'enabled' => in_array($enabledRaw, ['1', 'true', 'yes', 'on'], true),
        'bots' => [],
        'destinations' => [],
        'diagnostics' => [],
    ];

    [$botAliases, $diag] = telegramParseAliasList(telegramEnvValue('TELEGRAM_BOT_ALIASES'), 'TELEGRAM_BOT_ALIASES');
    $registry['diagnostics'] = array_merge($registry['diagnostics'], $diag);

    foreach ($botAliases as $alias) {
        $token = telegramEnvValue("TELEGRAM_BOT_{$alias}_TOKEN");
        $expected = ltrim(telegramEnvValue("TELEGRAM_BOT_{$alias}_EXPECTED_USERNAME"), '@');
        $bot = [
            'alias' => $alias,
            'status' => 'ok',
            'tokenPresent' => $token !== '',
            'claimedBotId' => '',
            'expectedUsername' => $expected,
        ];
        if ($token === '') {
            $bot['status'] = 'missing_token';
            $registry['diagnostics'][] = "TELEGRAM_BOT_{$alias}_TOKEN is empty: bot $alias is disabled.";
        } elseif (!preg_match(TELEGRAM_TOKEN_PATTERN, $token, $m)) {
            $bot['status'] = 'invalid_token';
            $registry['diagnostics'][] = "TELEGRAM_BOT_{$alias}_TOKEN is not in BotFather's format: bot $alias is disabled.";
        } else {
            $bot['claimedBotId'] = $m[1];
        }
        if ($expected !== '' && !preg_match(TELEGRAM_USERNAME_PATTERN, $expected)) {
            $bot['status'] = $bot['status'] === 'ok' ? 'invalid_username' : $bot['status'];
            $registry['diagnostics'][] = "TELEGRAM_BOT_{$alias}_EXPECTED_USERNAME is not a bot username (it must end in 'bot').";
        }
        $registry['bots'][$alias] = $bot;
    }

    [$destAliases, $diag] = telegramParseAliasList(telegramEnvValue('TELEGRAM_DESTINATION_ALIASES'), 'TELEGRAM_DESTINATION_ALIASES');
    $registry['diagnostics'] = array_merge($registry['diagnostics'], $diag);

    foreach ($destAliases as $alias) {
        $botAlias = telegramEnvValue("TELEGRAM_DEST_{$alias}_BOT_ALIAS");
        $chatId = telegramEnvValue("TELEGRAM_DEST_{$alias}_CHAT_ID");
        $threadId = telegramEnvValue("TELEGRAM_DEST_{$alias}_MESSAGE_THREAD_ID");
        $dest = [
            'alias' => $alias,
            'botAlias' => $botAlias,
            'chatId' => $chatId,
            'threadId' => $threadId,
            'status' => 'ok',
            'revision' => '',
        ];
        if ($botAlias === '' || !isset($registry['bots'][$botAlias])) {
            $dest['status'] = 'unknown_bot';
            $registry['diagnostics'][] = "TELEGRAM_DEST_{$alias}_BOT_ALIAS must name a bot listed in TELEGRAM_BOT_ALIASES.";
        } elseif ($registry['bots'][$botAlias]['status'] !== 'ok') {
            // No fallback to another bot's credentials, ever.
            $dest['status'] = 'bot_unavailable';
        }
        if ($chatId === '') {
            $dest['status'] = $dest['status'] === 'ok' ? 'missing_chat' : $dest['status'];
            $registry['diagnostics'][] = "TELEGRAM_DEST_{$alias}_CHAT_ID is empty: destination $alias is disabled.";
        } elseif (!preg_match(TELEGRAM_CHAT_PATTERN, $chatId)) {
            $dest['status'] = 'invalid_chat';
            $registry['diagnostics'][] = "TELEGRAM_DEST_{$alias}_CHAT_ID must be a numeric chat id (usernames and links are not accepted).";
        }
        if ($threadId !== '' && !preg_match(TELEGRAM_THREAD_PATTERN, $threadId)) {
            $dest['status'] = 'invalid_thread';
            $registry['diagnostics'][] = "TELEGRAM_DEST_{$alias}_MESSAGE_THREAD_ID must be a positive number or empty.";
        }
        $dest['revision'] = telegramDestinationRevision($alias, $botAlias, $chatId, $threadId);
        $registry['destinations'][$alias] = $dest;
    }

    return $registry;
}

/**
 * The token for a registered, well-formed profile — or null. Never falls back
 * to another alias. Only telegram_client.php calls this.
 */
function telegramBotToken(string $alias): ?string
{
    if (!preg_match(TELEGRAM_ALIAS_PATTERN, $alias)) {
        return null;
    }
    $registry = telegramRegistry();
    if (($registry['bots'][$alias]['status'] ?? '') !== 'ok') {
        return null;
    }
    $token = telegramEnvValue("TELEGRAM_BOT_{$alias}_TOKEN");
    return preg_match(TELEGRAM_TOKEN_PATTERN, $token) ? $token : null;
}

/**
 * Remove anything token-shaped. Telegram puts the token in the request URL, so
 * every HTTP-client error string passes through here before it is stored or logged.
 */
function telegramRedact(string $text): string
{
    $text = preg_replace('~(bot)?\d{5,15}:[A-Za-z0-9_-]{20,}~', '[redacted-token]', $text) ?? '';
    return mb_substr($text, 0, 300);
}

/** Blank .env lines for a new alias — values are never generated or filled in. */
function telegramEnvTemplate(string $kind, string $alias, string $botAlias = ''): ?string
{
    if (!preg_match(TELEGRAM_ALIAS_PATTERN, $alias)) {
        return null;
    }
    if ($kind === 'bot') {
        return "# Bot profile $alias — also add $alias to TELEGRAM_BOT_ALIASES\n"
            . "TELEGRAM_BOT_{$alias}_TOKEN=\n"
            . "TELEGRAM_BOT_{$alias}_EXPECTED_USERNAME=\n";
    }
    if ($kind === 'destination') {
        $bot = preg_match(TELEGRAM_ALIAS_PATTERN, $botAlias) ? $botAlias : '';
        return "# Destination $alias — also add $alias to TELEGRAM_DESTINATION_ALIASES\n"
            . "TELEGRAM_DEST_{$alias}_BOT_ALIAS=$bot\n"
            . "TELEGRAM_DEST_{$alias}_CHAT_ID=\n"
            . "TELEGRAM_DEST_{$alias}_MESSAGE_THREAD_ID=\n";
    }
    return null;
}

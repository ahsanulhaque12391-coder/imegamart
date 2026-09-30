<?php
/**
 * Three independent transactional sender profiles, configured only from the
 * private backend .env.
 *
 *   customer : noreply@immbd.com        signup verification / customer reset
 *   admin    : noreply.admin@immbd.com  admin reset + security notices
 *   order    : order@immbd.com          optional order receipts / updates
 *
 * These are FROM identities, not destinations. The domain is immbd.com exactly
 * as supplied, and it is now also the storefront domain, so sender and site
 * align. They did not always: these addresses were supplied while the shop was
 * still on imegamartbd.com, which is why they are not derived from the site
 * origin at runtime.
 *
 * SMTP hosts, ports and passwords have NOT been supplied. Every profile is
 * therefore incomplete until an operator fills them in, and this file never
 * guesses a host and never falls back to the MIM API key or any other secret.
 * An incomplete profile reports itself unhealthy; it does not silently degrade
 * to PHP mail() from an unauthorised sender.
 */
require_once __DIR__ . '/env.php';

const MAIL_PROFILES = ['customer', 'admin', 'order'];

/** Which purposes route through which profile. */
const MAIL_EVENT_PROFILES = [
    'customer_verify'        => 'customer',
    'customer_welcome'       => 'customer',
    'customer_password_reset' => 'customer',
    'admin_password_reset'   => 'admin',
    'admin_security_notice'  => 'admin',
    'order_received'         => 'order',
    'order_confirmed'        => 'order',
    'order_dispatched'       => 'order',
];

/** Default FROM identities, overridable per profile in .env. */
const MAIL_DEFAULT_FROM = [
    'customer' => ['address' => 'noreply@immbd.com',       'name' => 'I Mega Mart'],
    'admin'    => ['address' => 'noreply.admin@immbd.com', 'name' => 'I Mega Mart Security'],
    'order'    => ['address' => 'order@immbd.com',         'name' => 'I Mega Mart Orders'],
];

/** .env prefix for a profile: customer -> CUSTOMER_MAIL_ */
function mailProfilePrefix(string $profile): string
{
    return strtoupper($profile) . '_MAIL_';
}

/**
 * Read one profile. Never returns the password to any caller other than the
 * SMTP transport itself; use mailProfileStatus() for anything user-facing.
 *
 * @return array{profile:string,host:string,port:int,username:string,password:string,
 *               encryption:string,from_address:string,from_name:string}
 */
function mailProfile(string $profile): array
{
    $profile = in_array($profile, MAIL_PROFILES, true) ? $profile : 'customer';
    $p = mailProfilePrefix($profile);
    $defaults = MAIL_DEFAULT_FROM[$profile];

    $encryption = strtolower((string) envGet($p . 'ENCRYPTION', 'tls'));
    if (!in_array($encryption, ['tls', 'ssl', 'none'], true)) {
        $encryption = 'tls';
    }

    return [
        'profile'      => $profile,
        'host'         => (string) envGet($p . 'HOST', ''),
        'port'         => envInt($p . 'PORT', $encryption === 'ssl' ? 465 : 587),
        'username'     => (string) envGet($p . 'USERNAME', ''),
        'password'     => (string) envGet($p . 'PASSWORD', ''),
        'encryption'   => $encryption,
        'from_address' => (string) envGet($p . 'FROM_ADDRESS', $defaults['address']),
        'from_name'    => (string) envGet($p . 'FROM_NAME', $defaults['name']),
    ];
}

/** Map an event name to its profile. Unknown events fall back to `order`. */
function mailProfileForEvent(string $event): string
{
    return MAIL_EVENT_PROFILES[$event] ?? 'order';
}

/**
 * Non-secret health report for the admin panel. Presence booleans and the
 * (public) FROM identity only — never the host password or username.
 *
 * @return array{profile:string,configured:bool,host:bool,port:int,username:bool,
 *               password:bool,encryption:string,from_address:string,from_name:string,missing:string[]}
 */
function mailProfileStatus(string $profile): array
{
    $config = mailProfile($profile);
    $missing = [];
    foreach (['host' => 'HOST', 'username' => 'USERNAME', 'password' => 'PASSWORD'] as $key => $label) {
        if (trim((string) $config[$key]) === '') {
            $missing[] = mailProfilePrefix($config['profile']) . $label;
        }
    }
    if (!filter_var($config['from_address'], FILTER_VALIDATE_EMAIL)) {
        $missing[] = mailProfilePrefix($config['profile']) . 'FROM_ADDRESS';
    }

    return [
        'profile'      => $config['profile'],
        'configured'   => $missing === [],
        'host'         => trim($config['host']) !== '',
        'port'         => $config['port'],
        'username'     => trim($config['username']) !== '',
        'password'     => trim($config['password']) !== '',
        'encryption'   => $config['encryption'],
        // The FROM identity is visible in every delivered email; it is not secret.
        'from_address' => $config['from_address'],
        'from_name'    => $config['from_name'],
        'missing'      => $missing,
    ];
}

/** Health of all three profiles at once. */
function mailAllProfileStatus(): array
{
    $out = [];
    foreach (MAIL_PROFILES as $profile) {
        $out[$profile] = mailProfileStatus($profile);
    }
    return $out;
}

/**
 * Strict single-address validation for anything we will put in a header.
 * Rejects CR/LF outright — header injection is the reason this is separate
 * from a plain filter_var call.
 */
function mailValidAddress(string $address): bool
{
    $address = trim($address);
    if ($address === '' || strlen($address) > 190) {
        return false;
    }
    if (preg_match('/[\r\n\t]/', $address)) {
        return false;
    }
    return (bool) filter_var($address, FILTER_VALIDATE_EMAIL);
}

/** Strip anything that could break out of a header value. */
function mailSanitizeHeaderValue(string $value, int $maxLength = 200): string
{
    $value = preg_replace('/[\r\n]+/', ' ', $value) ?? '';
    return trim(mb_substr($value, 0, $maxLength));
}

/**
 * The shop's host name from APP_URL (e.g. immbd.com), used as the EHLO name
 * and in the email footer. '' when APP_URL is unset or not a plain host.
 */
function mailSiteHost(): string
{
    $host = parse_url((string) envGet('APP_URL', ''), PHP_URL_HOST);
    return is_string($host) && preg_match('/^[a-z0-9.-]+$/i', $host) ? strtolower($host) : '';
}

/** Encode a display name safely for a From/To header. */
function mailEncodeDisplayName(string $name): string
{
    $name = mailSanitizeHeaderValue($name, 78);
    if ($name === '') {
        return '';
    }
    // RFC 2047 for anything outside printable ASCII (our names are Bangla-capable).
    if (preg_match('/^[\x20-\x7E]+$/', $name) && strpbrk($name, '"\\,;:<>@[]') === false) {
        return $name;
    }
    return '=?UTF-8?B?' . base64_encode($name) . '?=';
}

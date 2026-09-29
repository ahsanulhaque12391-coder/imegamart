<?php
/**
 * Trusted source IP resolution.
 *
 * The only inherently trustworthy value is REMOTE_ADDR, the peer of the TCP
 * connection. X-Forwarded-For is attacker-controlled unless the peer is a proxy
 * we have explicitly configured, so it is consulted only in that case, and only
 * for the hop immediately in front of the trusted proxy.
 *
 * Configure trusted proxies in the private .env (CIDR or bare IP, comma
 * separated), e.g. behind Cloudflare or a cPanel load balancer:
 *   TRUSTED_PROXIES=173.245.48.0/20,2400:cb00::/32
 */
require_once __DIR__ . '/env.php';

/** The peer address of the current connection. '' for CLI. */
function clientPeerIp(): string
{
    $remote = $_SERVER['REMOTE_ADDR'] ?? '';
    return is_string($remote) && filter_var($remote, FILTER_VALIDATE_IP) ? $remote : '';
}

function trustedProxyList(): array
{
    static $list = null;
    if ($list !== null) {
        return $list;
    }
    $raw = (string) envGet('TRUSTED_PROXIES', '');
    $list = array_values(array_filter(array_map('trim', explode(',', $raw)), static function ($v) {
        return $v !== '';
    }));
    return $list;
}

/** IPv4/IPv6 CIDR (or exact address) membership test. */
function ipMatchesCidr(string $ip, string $cidr): bool
{
    if (!filter_var($ip, FILTER_VALIDATE_IP)) {
        return false;
    }
    if (strpos($cidr, '/') === false) {
        return filter_var($cidr, FILTER_VALIDATE_IP) !== false
            && inet_pton($cidr) !== false
            && inet_pton($cidr) === inet_pton($ip);
    }

    [$subnet, $bitsRaw] = explode('/', $cidr, 2);
    if (!filter_var($subnet, FILTER_VALIDATE_IP) || !is_numeric($bitsRaw)) {
        return false;
    }
    $bits = (int) $bitsRaw;

    $ipBin = inet_pton($ip);
    $subnetBin = inet_pton($subnet);
    if ($ipBin === false || $subnetBin === false || strlen($ipBin) !== strlen($subnetBin)) {
        return false; // Mixing IPv4 and IPv6 never matches.
    }
    $maxBits = strlen($ipBin) * 8;
    if ($bits < 0 || $bits > $maxBits) {
        return false;
    }

    $wholeBytes = intdiv($bits, 8);
    if ($wholeBytes > 0 && strncmp($ipBin, $subnetBin, $wholeBytes) !== 0) {
        return false;
    }
    $remainder = $bits % 8;
    if ($remainder === 0) {
        return true;
    }
    $mask = chr((0xFF << (8 - $remainder)) & 0xFF);
    return (($ipBin[$wholeBytes] & $mask) === ($subnetBin[$wholeBytes] & $mask));
}

function isTrustedProxy(string $ip): bool
{
    if ($ip === '') {
        return false;
    }
    foreach (trustedProxyList() as $cidr) {
        if (ipMatchesCidr($ip, $cidr)) {
            return true;
        }
    }
    return false;
}

/**
 * The IP we are willing to treat as evidence for rate limiting and abuse
 * counters. Returns '' when nothing trustworthy is available (CLI, or a
 * malformed peer), and callers must cope with that rather than inventing one.
 */
function trustedClientIp(): string
{
    $peer = clientPeerIp();
    if ($peer === '' || !isTrustedProxy($peer)) {
        return $peer;
    }

    // The peer is a configured proxy: take the last entry it appended, which is
    // the address it actually accepted the connection from. Earlier entries in
    // the header can be forged by the client.
    $forwarded = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';
    if (!is_string($forwarded) || $forwarded === '') {
        return $peer;
    }
    $parts = array_map('trim', explode(',', $forwarded));
    for ($i = count($parts) - 1; $i >= 0; $i--) {
        $candidate = $parts[$i];
        // Strip an optional :port on IPv4 and [v6]:port forms.
        if (preg_match('/^\[(.+)\](?::\d+)?$/', $candidate, $m)) {
            $candidate = $m[1];
        } elseif (substr_count($candidate, ':') === 1 && strpos($candidate, '.') !== false) {
            $candidate = substr($candidate, 0, strpos($candidate, ':'));
        }
        if (filter_var($candidate, FILTER_VALIDATE_IP)) {
            return $candidate;
        }
    }

    return $peer;
}

/** Stable, length-bounded label for storage. Empty string when unknown. */
function trustedClientIpLabel(): string
{
    $ip = trustedClientIp();
    return substr($ip, 0, 45);
}

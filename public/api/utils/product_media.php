<?php
/**
 * Product media (videos): the authority on what may be stored and served.
 *
 * YouTube links are parsed with parse_url against an explicit host allowlist
 * and reduced to a validated 11-character video ID. What is stored is
 * canonical and server-built — {type, videoId, format, url} — and the
 * storefront builds its embed from videoId alone, so no administrator-supplied
 * URL or HTML is ever rendered. Mirrors src/lib/youtube.ts and
 * src/lib/productMedia.ts.
 *
 * Vimeo (numeric IDs on Vimeo hosts) and uploaded or HTTPS MP4/WebM files, both
 * already supported by the admin form, keep working under the same rules.
 */

const PRODUCT_MEDIA_MAX_ITEMS = 10;
const PRODUCT_MEDIA_YT_WATCH_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'];
const PRODUCT_MEDIA_YT_NOCOOKIE_HOSTS = ['youtube-nocookie.com', 'www.youtube-nocookie.com'];
const PRODUCT_MEDIA_VIMEO_HOSTS = ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'];

/**
 * Parse a pasted link into scheme/host/path/query, or null. Whitespace, quotes,
 * angle brackets and backslashes are refused outright: they never occur in a
 * share link, and a backslash is read differently by browsers and parse_url.
 */
function productMediaParseUrl(string $input): ?array
{
    $raw = trim($input);
    if ($raw === '' || strlen($raw) > 2048 || preg_match('/[\s<>"\'\\\\]/', $raw)) {
        return null;
    }
    if (!preg_match('#^[a-z][a-z0-9+.-]*:#i', $raw)) {
        $raw = 'https://' . $raw;
    }
    $parts = parse_url($raw);
    if (!is_array($parts)) {
        return null;
    }
    $scheme = strtolower($parts['scheme'] ?? '');
    if (!in_array($scheme, ['http', 'https'], true)) {
        return null;
    }
    if (isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])) {
        return null;
    }
    $query = [];
    parse_str($parts['query'] ?? '', $query);
    return [
        'scheme' => $scheme,
        'host' => strtolower($parts['host'] ?? ''),
        'segments' => array_values(array_filter(explode('/', $parts['path'] ?? ''), 'strlen')),
        'query' => $query,
    ];
}

/** @return array{id:string, format:string}|null */
function productMediaYouTube(string $input): ?array
{
    $url = productMediaParseUrl($input);
    if ($url === null) {
        return null;
    }
    $host = $url['host'];
    $segments = $url['segments'];
    $isWatchHost = in_array($host, PRODUCT_MEDIA_YT_WATCH_HOSTS, true);
    $id = null;
    $format = 'video';

    if ($host === 'youtu.be') {
        $id = count($segments) === 1 ? $segments[0] : null;
    } elseif ($isWatchHost || in_array($host, PRODUCT_MEDIA_YT_NOCOOKIE_HOSTS, true)) {
        $first = $segments[0] ?? '';
        if ($isWatchHost && $first === 'watch' && count($segments) === 1) {
            $id = $url['query']['v'] ?? null;
        } elseif ($first === 'embed' && count($segments) === 2) {
            $id = $segments[1];
        } elseif ($isWatchHost && in_array($first, ['shorts', 'live', 'v'], true) && count($segments) === 2) {
            $id = $segments[1];
            if ($first === 'shorts') {
                $format = 'short';
            }
        }
    }

    return (is_string($id) && preg_match('/^[A-Za-z0-9_-]{11}$/', $id)) ? ['id' => $id, 'format' => $format] : null;
}

function productMediaVimeoId(string $input): ?string
{
    $url = productMediaParseUrl($input);
    if ($url === null || !in_array($url['host'], PRODUCT_MEDIA_VIMEO_HOSTS, true)) {
        return null;
    }
    $s = $url['segments'];
    $id = $url['host'] === 'player.vimeo.com'
        ? (($s[0] ?? '') === 'video' && count($s) === 2 ? $s[1] : null)
        : (count($s) === 1 ? $s[0] : null);
    return (is_string($id) && preg_match('/^\d{1,12}$/', $id)) ? $id : null;
}

/** An uploaded (site-relative) or HTTPS file with an allowed extension, or null. */
function productMediaFileUrl(string $input, string $extPattern): ?string
{
    $raw = trim($input);
    if ($raw === '' || strlen($raw) > 2048 || preg_match('/[\s<>"\'\\\\]/', $raw) || strpos($raw, '..') !== false) {
        return null;
    }
    if (preg_match('#^https://#i', $raw)) {
        $parts = parse_url($raw);
        if (!is_array($parts) || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }
        return preg_match($extPattern, $parts['path'] ?? '') ? $raw : null;
    }
    if (preg_match('#^[a-z][a-z0-9+.-]*:#i', $raw) || strncmp($raw, '//', 2) === 0) {
        return null;
    }
    $path = $raw[0] === '/' ? $raw : '/' . $raw;
    return (preg_match('#^/[A-Za-z0-9._~%/-]+$#', $path) && preg_match($extPattern, $path)) ? $path : null;
}

/** One stored media item in canonical form, or null if it is not acceptable. */
function productMediaNormalizeItem($item): ?array
{
    if (!is_array($item)) {
        return null;
    }
    $type = is_string($item['type'] ?? null) ? $item['type'] : '';
    $url = is_string($item['url'] ?? null) ? $item['url'] : '';

    if ($type === 'youtube') {
        $ref = productMediaYouTube($url);
        if ($ref === null && is_string($item['videoId'] ?? null)) {
            $ref = productMediaYouTube('https://youtu.be/' . $item['videoId']);
            if ($ref !== null && ($item['format'] ?? '') === 'short') {
                $ref['format'] = 'short';
            }
        }
        if ($ref === null) {
            return null;
        }
        // Built from the ID: the client's URL, tracking parameters and any
        // client-sent thumbnail are deliberately not kept.
        return [
            'type' => 'youtube',
            'videoId' => $ref['id'],
            'format' => $ref['format'],
            'url' => $ref['format'] === 'short'
                ? 'https://www.youtube.com/shorts/' . $ref['id']
                : 'https://www.youtube.com/watch?v=' . $ref['id'],
        ];
    }

    if ($type === 'vimeo') {
        $id = productMediaVimeoId($url);
        return $id === null ? null : ['type' => 'vimeo', 'url' => 'https://vimeo.com/' . $id];
    }

    if ($type === 'mp4') {
        $file = productMediaFileUrl($url, '/\.(mp4|webm)$/i');
        if ($file === null) {
            return null;
        }
        $out = ['type' => 'mp4', 'url' => $file];
        $thumb = productMediaFileUrl(is_string($item['thumbnail'] ?? null) ? $item['thumbnail'] : '', '/\.(jpe?g|png|webp|avif|gif)$/i');
        if ($thumb !== null) {
            $out['thumbnail'] = $thumb;
        }
        return $out;
    }

    return null;
}

/**
 * Validate what an admin is saving. One unacceptable item rejects the save with
 * a message naming it, rather than silently dropping what the admin typed.
 *
 * @return array{ok:bool, items:array, error:string}
 */
function productMediaNormalizeInput($media): array
{
    if ($media === null || $media === '' || $media === []) {
        return ['ok' => true, 'items' => [], 'error' => ''];
    }
    if (!is_array($media) || array_values($media) !== $media) {
        return ['ok' => false, 'items' => [], 'error' => 'ভিডিওর তথ্য সঠিক ফরম্যাটে আসেনি। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।'];
    }
    if (count($media) > PRODUCT_MEDIA_MAX_ITEMS) {
        return ['ok' => false, 'items' => [], 'error' => 'একটি পণ্যে সর্বোচ্চ ১০টি ভিডিও যোগ করা যায়।'];
    }

    $items = [];
    $seen = [];
    foreach ($media as $i => $item) {
        $normalized = productMediaNormalizeItem($item);
        if ($normalized === null) {
            return [
                'ok' => false,
                'items' => [],
                'error' => sprintf(
                    'ভিডিও %d-এর লিংকটি গ্রহণযোগ্য নয়। YouTube (watch, youtu.be, Shorts, embed বা live), Vimeo অথবা আপলোড করা MP4 লিংক দিন।',
                    $i + 1
                ),
            ];
        }
        $key = $normalized['type'] . ':' . ($normalized['videoId'] ?? $normalized['url']);
        if (isset($seen[$key])) {
            continue; // the same video twice is one video
        }
        $seen[$key] = true;
        $items[] = $normalized;
    }
    return ['ok' => true, 'items' => $items, 'error' => ''];
}

/** What a stored (possibly legacy or tampered) value may show the storefront. */
function productMediaSanitizeStored($decoded): array
{
    if (!is_array($decoded)) {
        return [];
    }
    $items = [];
    foreach (array_slice(array_values($decoded), 0, PRODUCT_MEDIA_MAX_ITEMS) as $item) {
        $normalized = productMediaNormalizeItem($item);
        if ($normalized !== null) {
            $items[] = $normalized;
        }
    }
    return $items;
}

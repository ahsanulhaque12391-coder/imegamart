<?php
/**
 * Lossless WebP versions and responsive derivatives for raster images — used by
 * the upload endpoint (new images) and bin/convert_images.php (existing ones).
 *
 * Rules (the store's requirements, not GD defaults):
 * - Full size: LOSSLESS only (imagewebp(..., IMG_WEBP_LOSSLESS)), kept only after
 *   its decoded pixels match the decoded source exactly. (JPEG → lossless WebP
 *   preserves the decoded JPEG; it cannot restore detail the JPEG already lost.)
 * - Derivatives (.w320/.w480/.w960/.w1280.webp): lossy at IMG_LOSSY_QUALITY, no
 *   metadata (GD writes none), kept only where smaller than the full-size file.
 * - JPEG EXIF orientation is applied first, so the WebP looks exactly like the
 *   JPEG did in a browser. Transparency is preserved.
 * - Left untouched and reported (never flattened, recoloured or rasterised):
 *   animated GIF/WebP, embedded non-sRGB ICC profiles (GD would drop them and
 *   shift colours), images above IMG_MAX_PIXELS, already-WebP files, SVG.
 * - Delivery takes the smallest correct file per width: the lossless full-size
 *   WebP only if it is smaller than the original, and a derivative only if it is
 *   smaller than the full-size file being served. Photographs therefore usually
 *   keep their original JPEG (lossless is often several times larger), and the
 *   report says so instead of pretending every image became a smaller WebP.
 * - The delivery URL describes itself, e.g. /images/a.jpg?iw=1920&ih=1080&v=480
 *   means /images/a.w480.webp exists; the storefront builds srcset from it. The
 *   plain old URL keeps working (the query is ignored by the web server).
 */

const IMG_DERIVATIVE_WIDTHS = [240, 320, 480, 720, 960, 1280]; // 1280: the desktop hero slot is 1248px
const IMG_LOSSY_QUALITY = 72; // 75–80 band: a 320px card photo lands near 15–25 KB
const IMG_MAX_PIXELS = 24000000; // ~96 MB of decoded truecolor; keeps shared hosting safe

function imgLosslessSupported(): bool
{
    return function_exists('imagewebp') && defined('IMG_WEBP_LOSSLESS') && function_exists('imagecreatefromwebp')
        && function_exists('imagecreatetruecolor');
}

/** File name without extension (and without the ".ll" lossless marker). */
function imgStem(string $file): string
{
    $name = pathinfo($file, PATHINFO_FILENAME);
    return preg_replace('/\.ll$/', '', $name) ?? $name;
}

/** Is this one of our own generated files? (never re-processed) */
function imgIsGenerated(string $file): bool
{
    return (bool) preg_match('/\.(ll|w\d{2,4})\.webp$/i', $file);
}

/** 'none' | 'srgb' | 'other' for the embedded colour profile. */
function imgIccStatus(string $bytes, int $type): string
{
    if ($type === IMAGETYPE_JPEG) {
        $pos = strpos($bytes, "ICC_PROFILE\0");
        if ($pos === false) {
            return 'none';
        }
        return strpos(substr($bytes, $pos, 8192), 'sRGB') !== false ? 'srgb' : 'other';
    }
    if ($type === IMAGETYPE_PNG) {
        $iccp = strpos($bytes, 'iCCP');
        if ($iccp === false) {
            return 'none'; // an sRGB chunk or no colour information: displayed as sRGB
        }
        $len = unpack('N', substr($bytes, $iccp - 4, 4))[1] ?? 0;
        $chunk = substr($bytes, $iccp + 4, (int) $len);
        $nul = strpos($chunk, "\0");
        $name = $nul === false ? '' : substr($chunk, 0, $nul);
        $profile = $nul === false ? '' : (@gzuncompress(substr($chunk, $nul + 2)) ?: '');
        return (stripos($name, 'srgb') !== false || strpos($profile, 'sRGB') !== false) ? 'srgb' : 'other';
    }
    return 'none';
}

/**
 * Can this file be converted? Returns mime, oriented dimensions and EXIF
 * orientation, or a reason it is left as it is.
 *
 * @return array{ok:bool, reason:string, mime?:string, type?:int, w?:int, h?:int, orientation?:int}
 */
function imgInspect(string $path): array
{
    $info = @getimagesize($path);
    if ($info === false) {
        return ['ok' => false, 'reason' => 'not_an_image'];
    }
    [$w, $h, $type] = $info;
    if (!in_array($type, [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_GIF, IMAGETYPE_WEBP], true)) {
        return ['ok' => false, 'reason' => 'unsupported_type'];
    }
    if ($w * $h > IMG_MAX_PIXELS) {
        return ['ok' => false, 'reason' => 'too_many_pixels'];
    }
    $bytes = (string) file_get_contents($path);
    if ($type === IMAGETYPE_GIF && substr_count($bytes, "\x21\xF9\x04") > 1) {
        return ['ok' => false, 'reason' => 'animated'];
    }
    if ($type === IMAGETYPE_WEBP) {
        // GD cannot decode animated WebP; a static one needs no EXIF handling.
        if (strpos(substr($bytes, 0, 64), 'ANIM') !== false) {
            return ['ok' => false, 'reason' => 'animated'];
        }
        return ['ok' => true, 'reason' => '', 'mime' => (string) $info['mime'], 'type' => $type,
            'w' => $w, 'h' => $h, 'orientation' => 1];
    }
    if (imgIccStatus($bytes, $type) === 'other') {
        return ['ok' => false, 'reason' => 'non_srgb_icc_profile'];
    }
    $orientation = 1;
    if ($type === IMAGETYPE_JPEG) {
        if (!function_exists('exif_read_data')) {
            // Without EXIF support a rotated photo would be written sideways.
            return ['ok' => false, 'reason' => 'no_exif_support'];
        }
        $exif = @exif_read_data($path);
        $orientation = (int) ($exif['Orientation'] ?? 1);
        if ($orientation < 1 || $orientation > 8) {
            $orientation = 1;
        }
    }
    $swap = $orientation >= 5;
    return ['ok' => true, 'reason' => '', 'mime' => (string) $info['mime'], 'type' => $type,
        'w' => $swap ? $h : $w, 'h' => $swap ? $w : $h, 'orientation' => $orientation];
}

/** Decode to a truecolor image with alpha, orientation applied. */
function imgLoad(string $path, int $type, int $orientation)
{
    switch ($type) {
        case IMAGETYPE_JPEG: $img = @imagecreatefromjpeg($path); break;
        case IMAGETYPE_PNG: $img = @imagecreatefrompng($path); break;
        case IMAGETYPE_GIF: $img = @imagecreatefromgif($path); break;
        case IMAGETYPE_WEBP: $img = @imagecreatefromwebp($path); break;
        default: $img = false;
    }
    if (!$img) {
        return false;
    }
    if (!imageistruecolor($img)) {
        imagepalettetotruecolor($img);
    }
    imagealphablending($img, false);
    imagesavealpha($img, true);
    $flip = static function ($im, int $mode) { imageflip($im, $mode); return $im; };
    switch ($orientation) {
        case 2: $img = $flip($img, IMG_FLIP_HORIZONTAL); break;
        case 3: $img = imagerotate($img, 180, 0); break;
        case 4: $img = $flip($img, IMG_FLIP_VERTICAL); break;
        case 5: $img = $flip(imagerotate($img, -90, 0), IMG_FLIP_HORIZONTAL); break;
        case 6: $img = imagerotate($img, -90, 0); break;
        case 7: $img = $flip(imagerotate($img, 90, 0), IMG_FLIP_HORIZONTAL); break;
        case 8: $img = imagerotate($img, 90, 0); break;
    }
    if ($img) {
        imagealphablending($img, false);
        imagesavealpha($img, true);
    }
    return $img;
}

/**
 * Pixel-for-pixel equality of two decoded images. Fully transparent pixels are
 * compared on alpha only (their hidden colour carries no visible information).
 */
function imgSamePixels($a, $b): bool
{
    $w = imagesx($a);
    $h = imagesy($a);
    if ($w !== imagesx($b) || $h !== imagesy($b)) {
        return false;
    }
    for ($y = 0; $y < $h; $y++) {
        for ($x = 0; $x < $w; $x++) {
            $p = imagecolorat($a, $x, $y);
            $q = imagecolorat($b, $x, $y);
            if ($p !== $q && !(($p >> 24 & 0x7F) === 127 && ($q >> 24 & 0x7F) === 127)) {
                return false;
            }
        }
    }
    return true;
}

function imgWriteLossless($img, string $dest): bool
{
    $tmp = $dest . '.tmp' . bin2hex(random_bytes(3));
    if (!@imagewebp($img, $tmp, IMG_WEBP_LOSSLESS)) {
        @unlink($tmp);
        return false;
    }
    return @rename($tmp, $dest);
}

/**
 * Lossy derivative, used only when the SOURCE is already a lossy WebP: a
 * lossless re-encode of lossy pixels is nearly always larger than the source,
 * so the lossless-only rule would leave such uploads with no small variant at
 * all — the original full-size file was then served into 150px product cards.
 * The original is never touched; only the .wNNN.webp thumbnails are lossy.
 */
function imgWriteLossy($img, string $dest, int $quality = IMG_LOSSY_QUALITY): bool
{
    $tmp = $dest . '.tmp' . bin2hex(random_bytes(3));
    if (!@imagewebp($img, $tmp, $quality)) {
        @unlink($tmp);
        return false;
    }
    return @rename($tmp, $dest);
}

function imgResize($src, int $width)
{
    $w = imagesx($src);
    $h = imagesy($src);
    $height = max(1, (int) round($h * $width / $w));
    $dst = imagecreatetruecolor($width, $height);
    imagealphablending($dst, false);
    imagesavealpha($dst, true);
    imagefill($dst, 0, 0, imagecolorallocatealpha($dst, 0, 0, 0, 127));
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $width, $height, $w, $h);
    return $dst;
}

/**
 * Write the lossless full-size WebP and the useful derivatives next to $path,
 * then decide what to deliver. Never modifies or deletes the original.
 *
 * @return array{status:string, reason:string, source:array, full:?array, derivatives:array, delivery:?array, exceptions:string[]}
 */
function imgBuildVariants(string $path): array
{
    $result = ['status' => 'skipped', 'reason' => '', 'source' => ['bytes' => (int) @filesize($path)], 'full' => null,
        'derivatives' => [], 'delivery' => null, 'exceptions' => []];
    if (!imgLosslessSupported()) {
        $result['reason'] = 'encoder_unavailable';
        return $result;
    }
    if (imgIsGenerated(basename($path))) {
        $result['reason'] = 'generated_file';
        return $result;
    }
    $inspect = imgInspect($path);
    if (!$inspect['ok']) {
        $result['reason'] = $inspect['reason'];
        return $result;
    }
    $result['source'] += ['w' => $inspect['w'], 'h' => $inspect['h'], 'mime' => $inspect['mime'], 'orientation' => $inspect['orientation']];

    $img = imgLoad($path, $inspect['type'], $inspect['orientation']);
    if (!$img) {
        return ['status' => 'failed', 'reason' => 'decode_failed'] + $result;
    }
    $dir = dirname($path);
    $stem = imgStem(basename($path));
    $isWebp = $inspect['type'] === IMAGETYPE_WEBP;

    if ($isWebp) {
        // Already WebP: the original IS the full-size deliverable. Only the
        // small derivatives are produced (lossy — see imgWriteLossy).
        $servedFile = basename($path);
        $servedBytes = $result['source']['bytes'];
        $widths = [];
        foreach (IMG_DERIVATIVE_WIDTHS as $width) {
            if ($width >= $inspect['w'] * 0.9) {
                continue; // never upscale; a near-full-size copy is only a second lossy pass
            }
            $dPath = "$dir/$stem.w$width.webp";
            $resized = imgResize($img, $width);
            $ok = imgWriteLossy($resized, $dPath);
            imagedestroy($resized);
            clearstatcache(true, $dPath);
            $bytes = $ok ? (int) filesize($dPath) : 0;
            if ($ok && $bytes < $servedBytes) {
                $result['derivatives'][$width] = ['file' => basename($dPath), 'bytes' => $bytes];
                $widths[] = $width;
            } else {
                @unlink($dPath);
                $result['exceptions'][] = "w{$width}_not_smaller";
            }
        }
        imagedestroy($img);
        $result['status'] = 'converted';
        $result['delivery'] = ['file' => $servedFile, 'bytes' => $servedBytes, 'widths' => $widths, 'iw' => $inspect['w'], 'ih' => $inspect['h']];
        return $result;
    }

    $fullPath = "$dir/$stem.ll.webp";
    if (!imgWriteLossless($img, $fullPath)) {
        imagedestroy($img);
        return ['status' => 'failed', 'reason' => 'encode_failed'] + $result;
    }
    $check = @imagecreatefromwebp($fullPath);
    if ($check) {
        imagealphablending($check, false);
        imagesavealpha($check, true);
    }
    $identical = $check && imgSamePixels($img, $check);
    if ($check) {
        imagedestroy($check);
    }
    if (!$identical) {
        @unlink($fullPath);
        imagedestroy($img);
        return ['status' => 'failed', 'reason' => 'verify_mismatch'] + $result;
    }
    clearstatcache(true, $fullPath);
    $fullBytes = (int) filesize($fullPath);
    $result['full'] = ['file' => basename($fullPath), 'bytes' => $fullBytes, 'identical' => true];

    // Deliver the smaller of the original and its lossless copy at full size.
    $servedFile = $fullBytes < $result['source']['bytes'] ? basename($fullPath) : basename($path);
    $servedBytes = min($fullBytes, $result['source']['bytes']);
    if ($fullBytes >= $result['source']['bytes']) {
        $result['exceptions'][] = 'lossless_not_smaller';
    }

    $widths = [];
    foreach (IMG_DERIVATIVE_WIDTHS as $width) {
        if ($width >= $inspect['w']) {
            continue; // never upscale
        }
        $dPath = "$dir/$stem.w$width.webp";
        $resized = imgResize($img, $width);
        $ok = imgWriteLossy($resized, $dPath);
        imagedestroy($resized);
        clearstatcache(true, $dPath);
        $bytes = $ok ? (int) filesize($dPath) : 0;
        if ($ok && $bytes < $servedBytes) {
            $result['derivatives'][$width] = ['file' => basename($dPath), 'bytes' => $bytes];
            $widths[] = $width;
        } else {
            @unlink($dPath); // no benefit: do not keep unused files
            $result['exceptions'][] = "w{$width}_not_smaller";
        }
    }
    imagedestroy($img);

    $result['status'] = 'converted';
    $result['delivery'] = ['file' => $servedFile, 'bytes' => $servedBytes, 'widths' => $widths, 'iw' => $inspect['w'], 'ih' => $inspect['h']];
    return $result;
}

/**
 * Self-describing URL for an image that is ALREADY stored (its plain URL sits
 * in a product row), built from whichever .wNNN.webp files exist next to it.
 * Products saved before the variant pipeline — or whose variants were created
 * later — get a srcset this way without touching the database. A URL that is
 * not a plain /uploads/ path comes back unchanged.
 */
function imgDescribeStoredUrl($url)
{
    if (!is_string($url) || $url === '' || strncmp($url, '/uploads/', 9) !== 0 || strpos($url, '..') !== false) {
        return $url;
    }
    static $cache = [];
    if (array_key_exists($url, $cache)) {
        return $cache[$url];
    }
    // A descriptor stored at upload time is rebuilt from the files on disk, so
    // a width added later (w320) reaches the storefront without a DB change.
    $plain = (string) strtok($url, '?');
    $path = dirname(__DIR__, 2) . $plain; // utils/ -> api/ -> public web root
    $dir = dirname($path);
    $stem = imgStem(basename($path));
    $widths = [];
    foreach (IMG_DERIVATIVE_WIDTHS as $w) {
        if (is_file("$dir/$stem.w$w.webp")) {
            $widths[] = $w;
        }
    }
    if ($widths === []) {
        return $cache[$url] = $url;
    }
    $info = @getimagesize($path);
    if ($info === false) {
        return $cache[$url] = $url;
    }
    return $cache[$url] = $plain . '?iw=' . (int) $info[0] . '&ih=' . (int) $info[1] . '&v=' . implode(',', $widths);
}

/**
 * Create only the derivative widths that are missing next to $path (one-time
 * backfill, bin/add_image_sizes.php). Existing files are never rewritten —
 * their names are cached as immutable — and the original is never modified.
 *
 * @return array{created: array<int,int>, skipped: string[]}
 */
function imgAddMissingDerivatives(string $path): array
{
    $out = ['created' => [], 'skipped' => []];
    if (!imgLosslessSupported() || imgIsGenerated(basename($path))) {
        $out['skipped'][] = 'not_a_source';
        return $out;
    }
    $inspect = imgInspect($path);
    if (!$inspect['ok']) {
        $out['skipped'][] = $inspect['reason'];
        return $out;
    }
    $dir = dirname($path);
    $stem = imgStem(basename($path));
    // The full-size file actually served: the lossless copy when it is smaller.
    $servedBytes = (int) filesize($path);
    $ll = "$dir/$stem.ll.webp";
    if (is_file($ll) && (int) filesize($ll) < $servedBytes) {
        $servedBytes = (int) filesize($ll);
    }
    $img = null;
    foreach (IMG_DERIVATIVE_WIDTHS as $width) {
        $dPath = "$dir/$stem.w$width.webp";
        if (is_file($dPath)) {
            $out['skipped'][] = "w{$width}_exists";
            continue;
        }
        if ($width >= $inspect['w'] * 0.9) {
            $out['skipped'][] = "w{$width}_upscale";
            continue;
        }
        if (!$img) {
            $img = imgLoad($path, $inspect['type'], $inspect['orientation']);
            if (!$img) {
                $out['skipped'][] = 'decode_failed';
                break;
            }
        }
        $resized = imgResize($img, $width);
        $ok = imgWriteLossy($resized, $dPath);
        imagedestroy($resized);
        clearstatcache(true, $dPath);
        $bytes = $ok ? (int) filesize($dPath) : 0;
        if ($ok && $bytes < $servedBytes) {
            $out['created'][$width] = $bytes;
        } else {
            @unlink($dPath);
            $out['skipped'][] = "w{$width}_not_smaller";
        }
    }
    if ($img) {
        imagedestroy($img);
    }
    return $out;
}

/** The self-describing delivery URL for a result, given the directory's public URL. */
function imgDeliveryUrl(string $dirUrl, array $result): ?string
{
    $d = $result['delivery'] ?? null;
    if (!$d) {
        return null;
    }
    $query = 'iw=' . (int) $d['iw'] . '&ih=' . (int) $d['ih'];
    if ($d['widths']) {
        $query .= '&v=' . implode(',', array_map('intval', $d['widths']));
    }
    return rtrim($dirUrl, '/') . '/' . $d['file'] . '?' . $query;
}

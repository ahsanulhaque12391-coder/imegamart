<?php
/**
 * Lossless WebP conversion (utils/image_variants.php) and the resumable batch
 * tool (bin/convert_images.php) on synthetic images in a temp directory.
 * Needs GD with WebP; the suite SKIPS when this PHP has none (run with
 * `php -d extension=gd tests/php/run.php` on machines where GD is not loaded).
 */

require_once __DIR__ . '/../../public/api/utils/image_variants.php';

if (!imgLosslessSupported()) {
    T::group('images: SKIPPED (this PHP has no GD with WebP — try php -d extension=gd)');
    return;
}

$ivDir = sys_get_temp_dir() . '/imm-img-test-' . bin2hex(random_bytes(4));
mkdir($ivDir . '/web/images', 0777, true);
$ivWeb = $ivDir . '/web';

/** Insert raw JPEG segments right after the SOI marker. */
$ivJpegWith = static function (string $jpeg, string $segments): string {
    return substr($jpeg, 0, 2) . $segments . substr($jpeg, 2);
};
$ivSeg = static fn (int $marker, string $payload): string => "\xFF" . chr($marker) . pack('n', strlen($payload) + 2) . $payload;
$ivPhoto = static function (int $w, int $h, int $seed) {
    mt_srand($seed);
    $im = imagecreatetruecolor($w, $h);
    for ($y = 0; $y < $h; $y += 2) {
        for ($x = 0; $x < $w; $x += 2) {
            imagefilledrectangle($im, $x, $y, $x + 1, $y + 1, imagecolorallocate($im, mt_rand(0, 255), mt_rand(0, 255), mt_rand(0, 255)));
        }
    }
    return $im;
};
$ivJpegBytes = static function ($im): string {
    ob_start();
    imagejpeg($im, null, 90);
    return (string) ob_get_clean();
};

T::group('images: lossless, verified, oriented, transparent');
// A 60x40 JPEG marked EXIF Orientation=6 (rotate 90° clockwise to display).
$src = imagecreatetruecolor(60, 40);
imagefilledrectangle($src, 0, 0, 29, 39, imagecolorallocate($src, 200, 30, 30));
imagefilledrectangle($src, 30, 0, 59, 39, imagecolorallocate($src, 30, 30, 200));
$tiff = "MM\x00\x2A\x00\x00\x00\x08" . "\x00\x01" . "\x01\x12\x00\x03\x00\x00\x00\x01\x00\x06\x00\x00" . "\x00\x00\x00\x00";
file_put_contents("$ivWeb/images/rotated.jpg", $ivJpegWith($ivJpegBytes($src), $ivSeg(0xE1, "Exif\x00\x00" . $tiff)));
$rot = imgBuildVariants("$ivWeb/images/rotated.jpg");
T::same(['converted', 40, 60, 6], [$rot['status'], $rot['delivery']['iw'] ?? 0, $rot['delivery']['ih'] ?? 0, $rot['source']['orientation'] ?? 0],
    'EXIF orientation is applied: a 60x40 photo marked "rotate 90°" becomes 40x60');
$ll = imagecreatefromwebp("$ivWeb/images/rotated.ll.webp");
$oriented = imgLoad("$ivWeb/images/rotated.jpg", IMAGETYPE_JPEG, 6);
T::same(true, imgSamePixels($oriented, $ll), 'the lossless WebP decodes to exactly the oriented JPEG pixels');
T::ok(is_file("$ivWeb/images/rotated.jpg") && filesize("$ivWeb/images/rotated.jpg") > 0, 'the original file is kept untouched');

$png = imagecreatetruecolor(50, 50);
imagealphablending($png, false);
imagesavealpha($png, true);
imagefill($png, 0, 0, imagecolorallocatealpha($png, 0, 0, 0, 127));
imagefilledellipse($png, 25, 25, 30, 30, imagecolorallocatealpha($png, 255, 120, 0, 40));
imagepng($png, "$ivWeb/images/badge.png");
$badge = imgBuildVariants("$ivWeb/images/badge.png");
$badgeLl = imagecreatefromwebp("$ivWeb/images/badge.ll.webp");
T::same(['converted', 127, 40], [$badge['status'], (imagecolorat($badgeLl, 0, 0) >> 24) & 0x7F, (imagecolorat($badgeLl, 25, 25) >> 24) & 0x7F],
    'transparency survives: a clear corner stays clear and the semi-transparent centre keeps its alpha');
T::same(true, $badge['full']['identical'], 'the PNG copy is verified pixel-identical');

T::group('images: left untouched and reported');
$gif = imagecreate(10, 10);
imagecolorallocate($gif, 1, 2, 3);
ob_start();
imagegif($gif);
$gifBytes = (string) ob_get_clean();
file_put_contents("$ivWeb/images/anim.gif", substr($gifBytes, 0, 13) . "\x21\xF9\x04\x00\x0A\x00\x00\x00" . "\x21\xF9\x04\x00\x0A\x00\x00\x00" . substr($gifBytes, 13));
T::same('animated', imgBuildVariants("$ivWeb/images/anim.gif")['reason'], 'an animated GIF is never flattened');
$adobe = $ivSeg(0xE2, "ICC_PROFILE\x00\x01\x01" . str_pad('Adobe RGB (1998) profile', 200, "\x00"));
file_put_contents("$ivWeb/images/adobe.jpg", $ivJpegWith($ivJpegBytes($src), $adobe));
T::same('non_srgb_icc_profile', imgBuildVariants("$ivWeb/images/adobe.jpg")['reason'], 'a non-sRGB colour profile is left as is (GD would shift its colours)');
file_put_contents("$ivWeb/images/srgb.jpg", $ivJpegWith($ivJpegBytes($src), $ivSeg(0xE2, "ICC_PROFILE\x00\x01\x01" . str_pad('sRGB IEC61966-2.1', 200, "\x00"))));
T::same('converted', imgBuildVariants("$ivWeb/images/srgb.jpg")['status'], 'an sRGB profile converts normally');
$bigPng = "\x89PNG\r\n\x1a\n" . pack('N', 13) . 'IHDR' . pack('NN', 6000, 5000) . "\x08\x02\x00\x00\x00" . pack('N', 0);
file_put_contents("$ivWeb/images/huge.png", $bigPng);
T::same('too_many_pixels', imgInspect("$ivWeb/images/huge.png")['reason'], 'an image above the pixel budget is refused before decoding');
unlink("$ivWeb/images/huge.png");
T::same('generated_file', imgBuildVariants("$ivWeb/images/badge.ll.webp")['reason'], 'our own output is never re-processed');

T::group('images: delivery takes the smallest correct file per width');
file_put_contents("$ivWeb/images/photo.jpg", $ivJpegBytes($ivPhoto(1200, 800, 7)));
$photo = imgBuildVariants("$ivWeb/images/photo.jpg");
T::same(['photo.jpg', true], [$photo['delivery']['file'], in_array('lossless_not_smaller', $photo['exceptions'], true)],
    'a photo whose lossless copy is larger keeps serving the original, and says so');
foreach (IMG_DERIVATIVE_WIDTHS as $w) {
    $kept = isset($photo['derivatives'][$w]);
    T::same($kept, is_file("$ivWeb/images/photo.w$w.webp"), "derivative $w is on disk only if it is served");
    if ($kept) {
        T::ok($photo['derivatives'][$w]['bytes'] < $photo['delivery']['bytes'], "derivative $w is smaller than the full-size file served");
    }
}
$flat = imagecreatetruecolor(1600, 900);
imagefill($flat, 0, 0, imagecolorallocate($flat, 240, 240, 240));
imagefilledrectangle($flat, 100, 100, 700, 500, imagecolorallocate($flat, 220, 20, 60));
imagepng($flat, "$ivWeb/images/banner.png", 0);
$banner = imgBuildVariants("$ivWeb/images/banner.png");
T::same('banner.ll.webp', $banner['delivery']['file'], 'a graphic is served as its smaller lossless WebP');
$bannerSmaller = array_filter($banner['derivatives'], static fn ($d) => $d['bytes'] < $banner['delivery']['bytes']);
T::same(count($banner['derivatives']), count($bannerSmaller), 'every derivative served is smaller than the full-size file (a resampled one that is not is dropped)');
T::ok(preg_match('~^/images/banner\.ll\.webp\?iw=1600&ih=900(&v=\d+(,\d+)*)?$~', (string) imgDeliveryUrl('/images', $banner)) === 1, 'the delivery URL describes size and derivatives');
$small = imagecreatetruecolor(300, 200);
imagepng($small, "$ivWeb/images/small.png");
T::same([], imgBuildVariants("$ivWeb/images/small.png")['delivery']['widths'], 'nothing is ever upscaled');

T::group('images: batch tool — dry run, backup, manifest, resume');
foreach (glob("$ivWeb/images/*.webp") as $f) {
    unlink($f);
}
$ivPhp = escapeshellarg(PHP_BINARY) . (extension_loaded('gd') && !in_array('gd', explode(',', (string) ini_get('extension')), true) ? ' -d extension=gd' : '');
$ivTool = escapeshellarg(__DIR__ . '/../../bin/convert_images.php');
$ivRun = static function (string $args) use ($ivPhp, $ivTool): array {
    exec("$ivPhp $ivTool $args 2>&1", $out, $code);
    return [$code, implode("\n", $out)];
};
[$code, $out] = $ivRun('--root=' . escapeshellarg($ivWeb) . ' --dirs=images');
T::ok($code === 0 && strpos($out, 'dry run') !== false && glob("$ivWeb/images/*.webp") === [], 'a dry run writes nothing');
[$code] = $ivRun('--root=' . escapeshellarg($ivWeb) . ' --dirs=images --apply --backup=' . escapeshellarg("$ivWeb/private"));
T::same(2, $code, 'a backup inside the web root is refused');
$ivBackup = "$ivDir/backup";
[$code, $out] = $ivRun('--root=' . escapeshellarg($ivWeb) . ' --dirs=images --apply --backup=' . escapeshellarg($ivBackup) . ' --report=' . escapeshellarg("$ivDir/r1.json"));
$r1 = json_decode((string) file_get_contents("$ivDir/r1.json"), true);
T::ok($code === 0 && $r1['totals']['converted'] >= 4 && is_file("$ivBackup/originals/images/photo.jpg") && is_file("$ivBackup/image-manifest.json"),
    'apply converts, keeps a backup of each original outside the web root and writes a manifest');
T::same(sha1_file("$ivWeb/images/photo.jpg"), sha1_file("$ivBackup/originals/images/photo.jpg"), 'the backup is byte-identical');
[$code, $out] = $ivRun('--root=' . escapeshellarg($ivWeb) . ' --dirs=images --apply --backup=' . escapeshellarg($ivBackup) . ' --report=' . escapeshellarg("$ivDir/r2.json"));
$r2 = json_decode((string) file_get_contents("$ivDir/r2.json"), true);
T::same([0, $r1['totals']['converted']], [$r2['totals']['converted'], $r2['totals']['unchanged']], 'a second run skips every unchanged source (resumable, idempotent)');

// Clean up the temp tree.
$ivRm = static function (string $d) use (&$ivRm): void {
    foreach (glob("$d/{,.}*", GLOB_BRACE) ?: [] as $p) {
        if (in_array(basename($p), ['.', '..'], true)) {
            continue;
        }
        is_dir($p) ? $ivRm($p) : unlink($p);
    }
    @rmdir($d);
};
$ivRm($ivDir);

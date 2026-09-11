<?php
/**
 * File Upload API — Bulletproof Version
 * POST: Admin only — upload product images
 * Works with or without GD library
 * Auto-converts to WebP if GD supports it, otherwise saves as-is
 */

// Catch ALL errors including fatal ones
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

// Global error handler to return JSON instead of 500 HTML
set_error_handler(function($errno, $errstr, $errfile, $errline) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode([
        'success' => false,
        'error' => "PHP Error: $errstr",
        'detail' => "$errfile:$errline"
    ]);
    exit;
});

// Catch fatal errors too
register_shutdown_function(function() {
    $error = error_get_last();
    if ($error && in_array($error['type'], [E_ERROR, E_CORE_ERROR, E_COMPILE_ERROR, E_PARSE])) {
        if (!headers_sent()) {
            http_response_code(500);
            header('Content-Type: application/json');
        }
        echo json_encode([
            'success' => false,
            'error' => 'Fatal Error: ' . $error['message'],
            'detail' => $error['file'] . ':' . $error['line']
        ]);
    }
});

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/middleware/auth.php';

// Rate limit — wrap in try/catch in case file is missing
try {
    if (file_exists(__DIR__ . '/middleware/rate_limit.php')) {
        require_once __DIR__ . '/middleware/rate_limit.php';
        rateLimit('upload', 30, 60);
    }
} catch (Exception $e) {
    // Skip rate limiting if it fails
}

$method = $_SERVER['REQUEST_METHOD'];

// Handle CORS preflight
if ($method === 'OPTIONS') {
    http_response_code(200);
    exit;
}

if ($method !== 'POST') {
    logAndError('Only POST method allowed', 405);
}

requireAdmin(['admin', 'moderator']);

// Check if POST exceeded server limits (files array will be empty)
if (empty($_FILES) && empty($_POST) && isset($_SERVER['CONTENT_LENGTH']) && $_SERVER['CONTENT_LENGTH'] > 0) {
    $maxPost = ini_get('post_max_size');
    $maxUpload = ini_get('upload_max_filesize');
    logAndError("File too large for server. Server limits: post_max_size=$maxPost, upload_max_filesize=$maxUpload. Try a smaller file.", 413);
}

// Support both 'image' and 'file' field names
$fileKey = 'image';
if (empty($_FILES['image']) && !empty($_FILES['file'])) {
    $fileKey = 'file';
}
if (empty($_FILES['image']) && !empty($_FILES['video'])) {
    $fileKey = 'video';
}

if (empty($_FILES[$fileKey])) {
    logAndError('No file provided. Use field name "image", "file", or "video". FILES keys: ' . implode(',', array_keys($_FILES ?: [])), 400);
}

$file = $_FILES[$fileKey];

if ($file['error'] !== UPLOAD_ERR_OK) {
    $errors = [
        UPLOAD_ERR_INI_SIZE   => 'File too large (server limit: ' . ini_get('upload_max_filesize') . ')',
        UPLOAD_ERR_FORM_SIZE  => 'File too large (form limit)',
        UPLOAD_ERR_PARTIAL    => 'File only partially uploaded',
        UPLOAD_ERR_NO_FILE    => 'No file uploaded',
        UPLOAD_ERR_NO_TMP_DIR => 'Missing temp directory on server',
        UPLOAD_ERR_CANT_WRITE => 'Failed to write to disk',
        UPLOAD_ERR_EXTENSION  => 'Upload blocked by PHP extension',
    ];
    logAndError($errors[$file['error']] ?? "Upload error code: {$file['error']}", 400);
}

// Detect if video or image
$allowedImageMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
$allowedVideoMimes = ['video/mp4', 'video/webm', 'video/quicktime'];
$allAllowed = array_merge($allowedImageMimes, $allowedVideoMimes);

$mime = '';
if (function_exists('finfo_open')) {
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);
} else {
    $mime = $file['type'];
}

$isVideo = in_array($mime, $allowedVideoMimes);

// Max 5MB for images, 50MB for videos
$maxSize = $isVideo ? (50 * 1024 * 1024) : (5 * 1024 * 1024);
if ($file['size'] > $maxSize) {
    logAndError('File size exceeds ' . ($isVideo ? '50MB' : '5MB') . ' limit', 400);
}

if (!in_array($mime, $allAllowed)) {
    logAndError("Invalid file type: $mime. Allowed: JPG, PNG, WEBP, GIF, MP4, WEBM", 400);
}

// Verify image content (skip for video)
if (!$isVideo && function_exists('getimagesize')) {
    $imageInfo = @getimagesize($file['tmp_name']);
    if ($imageInfo === false) {
        logAndError('Invalid image file — content verification failed.', 400);
    }
}

// Prevent path traversal
$originalName = basename($file['name']);
if (preg_match('/[\/\\\\]/', $originalName) || strpos($originalName, '..') !== false) {
    logAndError('Invalid filename', 400);
}

// Create upload directory
$uploadDir = __DIR__ . '/../uploads/products/';
if (!is_dir($uploadDir)) {
    if (!@mkdir($uploadDir, 0755, true)) {
        // Try alternative path
        $uploadDir = __DIR__ . '/../../uploads/products/';
        if (!is_dir($uploadDir)) {
            if (!@mkdir($uploadDir, 0755, true)) {
                logAndError('Failed to create upload directory. Check server permissions.', 500);
            }
        }
    }
    // Block direct PHP execution in uploads directory
    @file_put_contents($uploadDir . '.htaccess', "Options -Indexes\n<FilesMatch \"\\.(php|phar|phtml|php[0-9])$\">\n  Order allow,deny\n  Deny from all\n</FilesMatch>\n");
}

// Check directory is writable
if (!is_writable($uploadDir)) {
    @chmod($uploadDir, 0755);
    if (!is_writable($uploadDir)) {
        logAndError('Upload directory is not writable. Run: chmod 755 uploads/products/', 500);
    }
}

// ─── Determine file extension and name ───
if ($isVideo) {
    // Video: keep original extension, no processing
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, ['mp4', 'webm', 'mov'])) $ext = 'mp4';
    $filename = date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.' . $ext;
    $destination = $uploadDir . $filename;
    if (!move_uploaded_file($file['tmp_name'], $destination)) {
        logAndError('Failed to save video file', 500);
    }
    // Return video URL
    $relativePath = '/uploads/products/' . $filename;
    serverLog("Video uploaded: $filename (" . round($file['size']/1024/1024, 2) . "MB)");
    jsonResponse(['success' => true, 'url' => $relativePath, 'filename' => $filename, 'type' => 'video']);
}

// Image processing below
$hasGD = function_exists('imagecreatefromjpeg');
$canWebP = function_exists('imagewebp');
$ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif'])) {
    $ext = 'jpg'; // safe default
}

$finalExt = ($hasGD && $canWebP) ? 'webp' : $ext;
$filename = date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.' . $finalExt;
$destination = $uploadDir . $filename;
$processed = false;

// ─── Image Processing (only if GD is available) ───
if ($hasGD) {
    try {
        $srcImage = null;
        switch ($mime) {
            case 'image/jpeg': $srcImage = @imagecreatefromjpeg($file['tmp_name']); break;
            case 'image/png':  $srcImage = @imagecreatefrompng($file['tmp_name']); break;
            case 'image/webp':
                if (function_exists('imagecreatefromwebp')) {
                    $srcImage = @imagecreatefromwebp($file['tmp_name']);
                }
                break;
            case 'image/gif':  $srcImage = @imagecreatefromgif($file['tmp_name']); break;
        }

        if ($srcImage) {
            $origW = imagesx($srcImage);
            $origH = imagesy($srcImage);
            $maxWidth = 1200;
            $targetHeight = 1500;
            $quality = 92;

            // Center-crop to 4:5 ratio then resize
            $targetRatio = $maxWidth / $targetHeight;
            $srcRatio = $origW / $origH;

            $sx = 0; $sy = 0; $sw = $origW; $sh = $origH;
            if ($srcRatio > $targetRatio) {
                $sw = intval($origH * $targetRatio);
                $sx = intval(($origW - $sw) / 2);
            } elseif ($srcRatio < $targetRatio) {
                $sh = intval($origW / $targetRatio);
                $sy = intval(($origH - $sh) / 2);
            }

            $resized = @imagecreatetruecolor($maxWidth, $targetHeight);
            if ($resized) {
                if ($mime === 'image/png') {
                    imagealphablending($resized, false);
                    imagesavealpha($resized, true);
                }
                imagecopyresampled($resized, $srcImage, 0, 0, $sx, $sy, $maxWidth, $targetHeight, $sw, $sh);
                imagedestroy($srcImage);

                if ($canWebP) {
                    $processed = @imagewebp($resized, $destination, $quality);
                } elseif ($mime === 'image/jpeg' || $mime === 'image/gif') {
                    $processed = @imagejpeg($resized, $destination, $quality);
                    $finalExt = 'jpg';
                } elseif ($mime === 'image/png') {
                    $processed = @imagepng($resized, $destination, 8);
                    $finalExt = 'png';
                }

                // If extension changed, rename file
                if ($processed && $finalExt !== pathinfo($filename, PATHINFO_EXTENSION)) {
                    $newFilename = pathinfo($filename, PATHINFO_FILENAME) . '.' . $finalExt;
                    $newDest = $uploadDir . $newFilename;
                    if (rename($destination, $newDest)) {
                        $filename = $newFilename;
                        $destination = $newDest;
                    }
                }

                imagedestroy($resized);
            } else {
                imagedestroy($srcImage);
            }
        }
    } catch (Exception $e) {
        // GD processing failed — will fall back to raw file
        if (function_exists('serverLog')) {
            serverLog("GD processing failed: " . $e->getMessage(), 'WARNING');
        }
    }
}

// Fallback: just move the raw file as-is
if (!$processed) {
    $filename = date('Ymd_His') . '_' . bin2hex(random_bytes(4)) . '.' . $ext;
    $destination = $uploadDir . $filename;
    if (!move_uploaded_file($file['tmp_name'], $destination)) {
        logAndError('Failed to save uploaded file. Check disk space and permissions.', 500);
    }
}

// Build relative URL (HTTPS-safe, avoids mixed content)
$url = "/uploads/products/$filename";
$finalSize = @filesize($destination) ?: 0;

if (function_exists('serverLog')) {
    serverLog("Image uploaded: $filename (original: {$file['size']}B → final: {$finalSize}B, GD: " . ($hasGD ? 'yes' : 'no') . ", WebP: " . ($canWebP ? 'yes' : 'no') . ")");
}

header('Content-Type: application/json');
echo json_encode([
    'success' => true,
    'url' => $url,
    'filename' => $filename,
    'size' => $finalSize,
    'originalSize' => $file['size'],
    'optimized' => $processed,
    'gdAvailable' => $hasGD,
    'webpSupport' => $canWebP,
]);

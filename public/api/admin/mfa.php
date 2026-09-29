<?php
/**
 * Admin MFA self-service: enroll, confirm, recovery codes, disable, status.
 *
 * An admin manages only their OWN factor here. There is no endpoint that lets
 * one admin enroll, read or disable another's — that would be a bypass wearing
 * an admin badge. Server-side CLI recovery is documented instead.
 */
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/../middleware/auth.php';
require_once __DIR__ . '/../middleware/rate_limit.php';
require_once __DIR__ . '/../utils/admin_mfa.php';
require_once __DIR__ . '/../utils/order_guard.php';

header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store, no-cache, must-revalidate, private');

$pdo = getDB();
$authUser = requireAdminUser(['admin', 'moderator']);
$adminId = (int) $authUser['id'];

$method = $_SERVER['REQUEST_METHOD'];
$data = $method === 'POST' ? getInput() : [];
$action = strtolower(trim((string) ($data['action'] ?? $_GET['action'] ?? '')));

if ($method === 'GET') {
    // Status only — never the seed, never a recovery code.
    jsonResponse(['success' => true, 'data' => mfaStatus($pdo, $adminId)]);
}

if ($method !== 'POST') {
    logAndError('Method not allowed', 405);
}

/**
 * Start enrollment. The secret and otpauth URI are returned ONCE, to the
 * enrolling admin's own authenticated session, and the factor stays inactive
 * until confirm_enroll proves a live code.
 */
if ($action === 'begin_enroll') {
    rateLimit('mfa_enroll', 5, 900);
    $status = mfaStatus($pdo, $adminId);
    if ($status['enrolled']) {
        jsonResponse(['success' => false,
            'error' => 'MFA ইতিমধ্যে চালু আছে। নতুন করে সেট করতে আগে বন্ধ করুন।'], 409);
    }
    $enroll = mfaBeginEnrollment($pdo, $adminId, (string) ($authUser['email'] ?? 'admin'));
    guardAudit($pdo, $adminId, 'mfa_begin_enroll', (string) $adminId, '');
    jsonResponse(['success' => true, 'data' => [
        'secret' => $enroll['secret'],
        'otpauth' => $enroll['otpauth'],
    ]]);
}

/** Confirm enrollment with one live code, then hand over recovery codes. */
if ($action === 'confirm_enroll') {
    rateLimit('mfa_confirm', 10, 900);
    $code = (string) ($data['code'] ?? '');
    $verdict = mfaVerify($pdo, $adminId, $code, true);
    if (!$verdict['ok']) {
        $message = $verdict['reason'] === 'locked'
            ? 'অনেকবার ভুল কোড দেওয়া হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।'
            : 'কোডটি ভুল। অ্যাপের বর্তমান কোডটি দিন।';
        jsonResponse(['success' => false, 'error' => $message], 400);
    }

    // Issued once, in plaintext, only here. Only hashes are stored.
    $codes = mfaIssueRecoveryCodes($pdo, $adminId, 8);
    guardAudit($pdo, $adminId, 'mfa_enrolled', (string) $adminId, '');
    jsonResponse(['success' => true, 'data' => [
        'enrolled' => true,
        'recoveryCodes' => $codes,
        'notice' => 'এই কোডগুলো একবারই দেখানো হবে। নিরাপদ জায়গায় সংরক্ষণ করুন।',
    ]]);
}

/** Regenerate recovery codes. Requires a live TOTP code, not just a session. */
if ($action === 'regenerate_recovery') {
    rateLimit('mfa_recovery', 5, 3600);
    if (!mfaRequired($pdo, $adminId)) {
        jsonResponse(['success' => false, 'error' => 'MFA চালু নেই।'], 409);
    }
    if (!mfaVerify($pdo, $adminId, (string) ($data['code'] ?? ''))['ok']) {
        jsonResponse(['success' => false, 'error' => 'কোডটি ভুল বা মেয়াদোত্তীর্ণ।'], 400);
    }
    $codes = mfaIssueRecoveryCodes($pdo, $adminId, 8);
    guardAudit($pdo, $adminId, 'mfa_recovery_reissued', (string) $adminId, '');
    jsonResponse(['success' => true, 'data' => ['recoveryCodes' => $codes]]);
}

/**
 * Disable MFA on your own account. Requires a live code or a recovery code —
 * a stolen session alone must not be able to strip the second factor.
 */
if ($action === 'disable') {
    rateLimit('mfa_disable', 5, 3600);
    if (!mfaRequired($pdo, $adminId)) {
        jsonResponse(['success' => true, 'data' => ['enrolled' => false]]);
    }
    $code = (string) ($data['code'] ?? '');
    $recovery = (string) ($data['recoveryCode'] ?? '');
    $proved = $recovery !== ''
        ? mfaUseRecoveryCode($pdo, $adminId, $recovery)
        : mfaVerify($pdo, $adminId, $code)['ok'];
    if (!$proved) {
        jsonResponse(['success' => false, 'error' => 'কোডটি ভুল বা মেয়াদোত্তীর্ণ।'], 400);
    }
    mfaDisable($pdo, $adminId);
    guardAudit($pdo, $adminId, 'mfa_disabled', (string) $adminId, '');
    jsonResponse(['success' => true, 'data' => ['enrolled' => false]]);
}

logAndError('Unknown action', 400);

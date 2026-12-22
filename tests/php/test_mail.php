<?php
/**
 * Three-profile transactional email: configuration, routing, header safety,
 * template correctness and outbox behaviour.
 *
 * No SMTP server is contacted anywhere in this file. The bootstrap points the
 * env loader at a missing file, so every profile is unconfigured and the
 * transport short-circuits before opening a socket.
 */

require_once __DIR__ . '/../../public/api/utils/mail_profiles.php';
require_once __DIR__ . '/../../public/api/utils/mail_templates.php';
require_once __DIR__ . '/../../public/api/utils/mail_transport.php';

T::group('mail: the three sender purposes route to the right profile');

T::same('customer', mailProfileForEvent('customer_verify'), 'signup verification uses the customer profile');
T::same('customer', mailProfileForEvent('customer_password_reset'), 'customer reset uses the customer profile');
T::same('admin', mailProfileForEvent('admin_password_reset'), 'admin reset uses the admin profile');
T::same('admin', mailProfileForEvent('admin_security_notice'), 'admin security notices use the admin profile');
T::same('order', mailProfileForEvent('order_received'), 'order mail uses the order profile');
T::same('order', mailProfileForEvent('order_confirmed'), 'order updates use the order profile');

T::group('mail: the supplied FROM identities are used verbatim');
// immbd.com on purpose: these are the supplied FROM identities, used verbatim
// and never derived from the site origin. It is now the storefront domain too.
T::same('noreply@immbd.com', mailProfile('customer')['from_address'], 'customer FROM');
T::same('noreply.admin@immbd.com', mailProfile('admin')['from_address'], 'admin FROM');
T::same('order@immbd.com', mailProfile('order')['from_address'], 'order FROM');

T::group('mail: each profile reads its own independent .env group');
foreach (MAIL_PROFILES as $profile) {
    $prefix = mailProfilePrefix($profile);
    T::same(strtoupper($profile) . '_MAIL_', $prefix, "$profile uses {$prefix}* keys");
}

T::group('mail: an unconfigured profile reports itself, and never guesses');
foreach (MAIL_PROFILES as $profile) {
    $status = mailProfileStatus($profile);
    T::same(false, $status['configured'], "$profile is not configured (no SMTP details supplied)");
    T::same(false, $status['host'], "$profile has no host");
    T::same(false, $status['password'], "$profile has no password");
    // The operator needs to know exactly which keys are outstanding.
    T::same(true, in_array($prefix = mailProfilePrefix($profile) . 'HOST', $status['missing'], true),
        "$profile names {$prefix} as missing");
}

T::group('mail: status never carries a secret');
$status = mailProfileStatus('admin');
T::same(true, is_bool($status['username']), 'username is reported as a boolean, not a value');
T::same(true, is_bool($status['password']), 'password is reported as a boolean, not a value');
T::same(false, array_key_exists('passwordValue', $status), 'no password value key exists at all');
$encoded = json_encode($status);
T::same(false, strpos($encoded, 'PASSWORD=') !== false, 'no raw credential appears in the status payload');

T::group('mail: sending through an unconfigured profile fails, it does not pretend');
$result = mailSendVia('order', 'someone@example.com', '', 'Subject', '<p>x</p>', 'x');
T::same('failed', $result->status, 'an unconfigured profile returns failed');
T::same(true, strpos($result->error, 'not configured') !== false, 'the error names the real cause');

T::group('mail: address validation blocks header injection');
T::same(true, mailValidAddress('customer@example.com'), 'an ordinary address passes');
T::same(true, mailValidAddress('first.last+tag@sub.example.co.uk'), 'a plus-tagged address passes');
foreach ([
    "victim@example.com\r\nBcc: attacker@evil.com" => 'CRLF injection',
    "victim@example.com\nBcc: attacker@evil.com"   => 'LF injection',
    "victim@example.com\tX"                        => 'tab injection',
    'not-an-email'                                 => 'missing @',
    ''                                             => 'empty',
    str_repeat('a', 200) . '@example.com'          => 'over-length',
] as $bad => $label) {
    T::same(false, mailValidAddress($bad), "rejects: $label");
}

T::group('mail: header values cannot break out of their line');
$injected = mailSanitizeHeaderValue("Subject line\r\nBcc: attacker@evil.com");
T::same(false, strpos($injected, "\r") !== false, 'CR removed from a header value');
T::same(false, strpos($injected, "\n") !== false, 'LF removed from a header value');

T::group('mail: order template states the real status and never calls COD paid');

$order = [
    'order_id' => 'IMTESTMAIL1',
    'customer_name' => 'রহিম উদ্দিন',
    'subtotal' => 2300.00,
    'delivery' => 70.00,
    'discount' => 100.00,
    'total' => 2270.00,
    'payment' => 'cod',
    'items' => [
        ['name' => 'মেটাল আর্ম ডেস্ক ল্যাম্প', 'variant' => '', 'qty' => 2, 'price' => 1150.00, 'line_total' => 2300.00],
    ],
];

$received = mailOrderTemplate($order, 'order_received');
T::same(true, strpos($received['subject'], 'পেয়েছি') !== false, 'received subject says received');
T::same(false, strpos($received['subject'], 'কনফার্ম') !== false, 'received subject does not claim confirmed');
T::same(true, strpos($received['html'], 'IMTESTMAIL1') !== false, 'order reference is present');
T::same(true, strpos($received['html'], '2,270.00') !== false, 'the server total is rendered');
T::same(true, strpos($received['html'], 'পণ্য হাতে পেয়ে টাকা দিন') !== false, 'COD is described as pay-on-delivery');
T::same(false, strpos($received['html'], 'পেমেন্ট পেয়েছি') !== false, 'COD is never labelled paid');
T::same(true, $received['text'] !== '', 'a plain-text alternative exists');
T::same(true, strpos($received['text'], 'IMTESTMAIL1') !== false, 'the text part carries the reference too');

$confirmed = mailOrderTemplate($order, 'order_confirmed');
T::same(true, strpos($confirmed['subject'], 'কনফার্ম হয়েছে') !== false, 'confirmed subject says confirmed');

T::group('mail: customer content in a template is escaped');
$xss = mailOrderTemplate(array_merge($order, [
    'customer_name' => '<script>alert(1)</script>',
    'items' => [['name' => '<img src=x onerror=alert(1)>', 'variant' => '"><b>', 'qty' => 1, 'price' => 1, 'line_total' => 1]],
]), 'order_received');
// The property that matters is that no TAG is created: '<' becomes an entity,
// so "onerror=" survives only as visible text and can never be an attribute.
T::same(false, strpos($xss['html'], '<script>') !== false, 'a script tag from a customer name is escaped');
T::same(false, strpos($xss['html'], '<img src=x') !== false, 'an img tag from a product name is escaped');
T::same(true, strpos($xss['html'], '&lt;img src=x onerror=alert(1)&gt;') !== false,
    'the payload is rendered as inert text, entities and all');
T::same(false, strpos($xss['html'], '"><b>') !== false, 'an attribute-breaking variant is escaped');

T::group('mail: no order template leaks internal data');
foreach (['order_guard', 'REMOTE_ADDR', 'blacklist', '203.0.113'] as $internal) {
    T::same(false, strpos($received['html'], $internal) !== false, "no $internal in the customer email");
}

T::group('mail: reset templates carry the link but never a password');
$reset = mailPasswordResetTemplate('রহিম', 'https://imegamartbd.com/reset?token=abc', 15, false);
T::same(true, strpos($reset['html'], 'token=abc') !== false, 'the reset link is present');
T::same(true, strpos($reset['html'], '15 minutes') !== false, 'the expiry is stated');
T::same(true, strpos($reset['text'], 'token=abc') !== false, 'the text part carries the link');

$adminReset = mailPasswordResetTemplate('Admin', 'https://imegamartbd.com/reset?token=xyz', 15, true);
T::same(true, strpos($adminReset['subject'], 'Admin') !== false, 'admin reset is labelled as such');

T::group('mail: templates are complete HTML documents with a viewport');
foreach ([$received, $reset, $adminReset] as $i => $tpl) {
    T::same(true, strpos($tpl['html'], '<!doctype html>') === 0, "template $i starts with a doctype");
    T::same(true, strpos($tpl['html'], 'width=device-width') !== false, "template $i is mobile-readable");
    T::same(true, strpos($tpl['html'], '<html lang="') !== false, "template $i declares its language");
}

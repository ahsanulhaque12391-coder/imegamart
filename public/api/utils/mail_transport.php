<?php
/**
 * SMTP transport for the three profiles.
 *
 * Distinct from utils/mailer.php, which stays untouched for the existing
 * single-sender flows. This one:
 *  - takes its configuration from the private .env, never from MySQL
 *  - refuses to fall back to PHP mail() (that would send from an unauthorised
 *    envelope and quietly fail SPF)
 *  - verifies TLS certificates
 *  - never writes a username, password or message body to the log
 *  - distinguishes "SMTP accepted the handoff" from "the message was delivered",
 *    which it cannot know
 */
require_once __DIR__ . '/mail_profiles.php';
require_once __DIR__ . '/logger.php';

/**
 * Result of one send attempt.
 *
 * status:
 *   accepted  — the SMTP server took responsibility (NOT proof of inbox delivery)
 *   failed    — a permanent rejection (5xx, bad address, unconfigured profile)
 *   retryable — a transient condition (4xx, connect failure)
 *   unknown   — we lost the connection after DATA; acceptance is uncertain
 */
final class MailSendResult
{
    public string $status;
    public string $error;
    public string $messageId;

    public function __construct(string $status, string $error = '', string $messageId = '')
    {
        $this->status = $status;
        $this->error = $error;
        $this->messageId = $messageId;
    }
}

/** Read one SMTP reply (handles multi-line 250- continuations). */
function smtpRead($socket): string
{
    $data = '';
    while (($line = fgets($socket, 1024)) !== false) {
        $data .= $line;
        if (strlen($line) < 4 || $line[3] !== '-') {
            break;
        }
    }
    return $data;
}

function smtpCode(string $response): int
{
    return (int) substr(trim($response), 0, 3);
}

function smtpWrite($socket, string $command): void
{
    fwrite($socket, $command . "\r\n");
}

/**
 * Send one message through a named profile.
 *
 * @param string $profile  customer | admin | order
 */
function mailSendVia(
    string $profile,
    string $toAddress,
    string $toName,
    string $subject,
    string $htmlBody,
    string $textBody
): MailSendResult {
    $config = mailProfile($profile);
    $status = mailProfileStatus($profile);

    if (!$status['configured']) {
        // Missing SMTP details must not look like a delivery.
        return new MailSendResult('failed', 'profile not configured: ' . implode(', ', $status['missing']));
    }
    if (!mailValidAddress($toAddress)) {
        return new MailSendResult('failed', 'invalid recipient address');
    }

    $subject = mailSanitizeHeaderValue($subject, 190);
    $fromAddress = $config['from_address'];
    $boundary = 'imm_' . bin2hex(random_bytes(12));
    $messageId = '<' . bin2hex(random_bytes(16)) . '@' . substr(strrchr($fromAddress, '@') ?: '@immbd.com', 1) . '>';

    $headers = [
        'Date: ' . date('r'),
        'Message-ID: ' . $messageId,
        'From: ' . mailEncodeDisplayName($config['from_name']) . ' <' . $fromAddress . '>',
        'To: ' . ($toName !== '' ? mailEncodeDisplayName($toName) . ' <' . $toAddress . '>' : $toAddress),
        'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
        'MIME-Version: 1.0',
        'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
        // Transactional mail must not be treated as a marketing list.
        'Auto-Submitted: auto-generated',
        'X-Auto-Response-Suppress: All',
    ];

    $body = "--$boundary\r\n"
        . "Content-Type: text/plain; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($textBody)) . "\r\n"
        . "--$boundary\r\n"
        . "Content-Type: text/html; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($htmlBody)) . "\r\n"
        . "--$boundary--\r\n";

    $useSsl = $config['encryption'] === 'ssl';
    $address = ($useSsl ? 'ssl://' : 'tcp://') . $config['host'] . ':' . $config['port'];

    $context = stream_context_create(['ssl' => [
        'verify_peer'       => true,
        'verify_peer_name'  => true,
        'allow_self_signed' => false,
        'SNI_enabled'       => true,
        'peer_name'         => $config['host'],
    ]]);

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client($address, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $context);
    if (!$socket) {
        // Host/port problems are usually transient or misconfiguration; either
        // way the caller retries with backoff rather than dropping the message.
        return new MailSendResult('retryable', 'connect failed (' . $errno . ')');
    }
    stream_set_timeout($socket, 20);

    $fail = static function ($socket, string $status, string $error): MailSendResult {
        @fclose($socket);
        return new MailSendResult($status, $error);
    };

    if (smtpCode(smtpRead($socket)) !== 220) {
        return $fail($socket, 'retryable', 'bad greeting');
    }

    $helo = mailSiteHost() ?: 'localhost';
    smtpWrite($socket, "EHLO $helo");
    $ehlo = smtpRead($socket);
    if (smtpCode($ehlo) !== 250) {
        return $fail($socket, 'retryable', 'EHLO rejected');
    }

    if ($config['encryption'] === 'tls') {
        smtpWrite($socket, 'STARTTLS');
        if (smtpCode(smtpRead($socket)) !== 220) {
            return $fail($socket, 'failed', 'STARTTLS refused');
        }
        $crypto = STREAM_CRYPTO_METHOD_TLS_CLIENT;
        if (defined('STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT')) {
            $crypto |= STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
        }
        if (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT')) {
            $crypto |= STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT;
        }
        if (@stream_socket_enable_crypto($socket, true, $crypto) !== true) {
            // Never continue in the clear after a failed upgrade.
            return $fail($socket, 'failed', 'TLS handshake failed');
        }
        smtpWrite($socket, "EHLO $helo");
        if (smtpCode(smtpRead($socket)) !== 250) {
            return $fail($socket, 'retryable', 'EHLO after STARTTLS rejected');
        }
    }

    smtpWrite($socket, 'AUTH LOGIN');
    if (smtpCode(smtpRead($socket)) !== 334) {
        return $fail($socket, 'failed', 'AUTH LOGIN not offered');
    }
    smtpWrite($socket, base64_encode($config['username']));
    if (smtpCode(smtpRead($socket)) !== 334) {
        return $fail($socket, 'failed', 'username rejected');
    }
    smtpWrite($socket, base64_encode($config['password']));
    if (smtpCode(smtpRead($socket)) !== 235) {
        // Deliberately does not echo the server text, which can quote the username.
        return $fail($socket, 'failed', 'authentication rejected');
    }

    smtpWrite($socket, 'MAIL FROM:<' . $fromAddress . '>');
    $mailFrom = smtpRead($socket);
    if (smtpCode($mailFrom) !== 250) {
        $code = smtpCode($mailFrom);
        return $fail($socket, $code >= 500 ? 'failed' : 'retryable', 'MAIL FROM rejected (' . $code . ')');
    }

    smtpWrite($socket, 'RCPT TO:<' . $toAddress . '>');
    $rcpt = smtpRead($socket);
    if (!in_array(smtpCode($rcpt), [250, 251], true)) {
        $code = smtpCode($rcpt);
        return $fail($socket, $code >= 500 ? 'failed' : 'retryable', 'RCPT TO rejected (' . $code . ')');
    }

    smtpWrite($socket, 'DATA');
    if (smtpCode(smtpRead($socket)) !== 354) {
        return $fail($socket, 'retryable', 'DATA refused');
    }

    // Dot-stuffing, so a line consisting of "." cannot terminate the message early.
    $payload = implode("\r\n", $headers) . "\r\n\r\n" . $body;
    $payload = preg_replace('/^\./m', '..', $payload) ?? $payload;
    fwrite($socket, $payload . "\r\n.\r\n");

    $final = smtpRead($socket);
    if ($final === '') {
        // The server never answered after we handed over the message. It may or
        // may not have queued it — blind retry risks a duplicate.
        @fclose($socket);
        return new MailSendResult('unknown', 'no reply after DATA');
    }
    $finalCode = smtpCode($final);
    if ($finalCode !== 250) {
        return $fail($socket, $finalCode >= 500 ? 'failed' : 'retryable', 'message rejected (' . $finalCode . ')');
    }

    smtpWrite($socket, 'QUIT');
    @fclose($socket);

    // Accepted for delivery. NOT proof it reached the inbox.
    return new MailSendResult('accepted', '', $messageId);
}

/**
 * Connectivity/auth check for the admin panel. Performs a real handshake and
 * AUTH, then QUITs without sending anything. Returns a category, never config.
 */
function mailProfileHealthCheck(string $profile): array
{
    $status = mailProfileStatus($profile);
    if (!$status['configured']) {
        return ['ok' => false, 'stage' => 'config', 'error' => 'missing: ' . implode(', ', $status['missing'])];
    }

    $config = mailProfile($profile);
    $useSsl = $config['encryption'] === 'ssl';
    $address = ($useSsl ? 'ssl://' : 'tcp://') . $config['host'] . ':' . $config['port'];
    $context = stream_context_create(['ssl' => [
        'verify_peer' => true, 'verify_peer_name' => true,
        'allow_self_signed' => false, 'peer_name' => $config['host'],
    ]]);

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client($address, $errno, $errstr, 12, STREAM_CLIENT_CONNECT, $context);
    if (!$socket) {
        return ['ok' => false, 'stage' => 'connect', 'error' => 'cannot reach the SMTP host (' . $errno . ')'];
    }
    stream_set_timeout($socket, 15);

    $result = ['ok' => false, 'stage' => 'greeting', 'error' => 'no greeting'];
    if (smtpCode(smtpRead($socket)) === 220) {
        $helo = mailSiteHost() ?: 'localhost';
        smtpWrite($socket, "EHLO $helo");
        if (smtpCode(smtpRead($socket)) === 250) {
            $tlsOk = true;
            if ($config['encryption'] === 'tls') {
                smtpWrite($socket, 'STARTTLS');
                $tlsOk = smtpCode(smtpRead($socket)) === 220
                    && @stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) === true;
                if ($tlsOk) {
                    smtpWrite($socket, "EHLO $helo");
                    smtpRead($socket);
                }
            }
            if (!$tlsOk) {
                $result = ['ok' => false, 'stage' => 'tls', 'error' => 'TLS could not be established'];
            } else {
                smtpWrite($socket, 'AUTH LOGIN');
                if (smtpCode(smtpRead($socket)) === 334) {
                    smtpWrite($socket, base64_encode($config['username']));
                    smtpRead($socket);
                    smtpWrite($socket, base64_encode($config['password']));
                    $result = smtpCode(smtpRead($socket)) === 235
                        ? ['ok' => true, 'stage' => 'auth', 'error' => '']
                        : ['ok' => false, 'stage' => 'auth', 'error' => 'credentials rejected'];
                } else {
                    $result = ['ok' => false, 'stage' => 'auth', 'error' => 'AUTH LOGIN not offered'];
                }
            }
        } else {
            $result = ['ok' => false, 'stage' => 'ehlo', 'error' => 'EHLO rejected'];
        }
    }

    smtpWrite($socket, 'QUIT');
    @fclose($socket);
    return $result;
}

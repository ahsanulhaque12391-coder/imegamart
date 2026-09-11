<?php
/**
 * SMTP Mailer Utility — Production Hardened
 * Uses stream_socket_client for reliable SSL/TLS on cPanel shared hosting.
 * Falls back to PHP mail() only when SMTP is not configured.
 */

function sendEmail(string $to, string $subject, string $htmlBody, ?string $fromEmail = null, ?string $fromName = null): bool {
    if (defined('SMTP_HOST') && SMTP_HOST) {
        return sendViaSMTP($to, $subject, $htmlBody, $fromEmail, $fromName);
    }

    return sendViaPhpMail($to, $subject, $htmlBody, $fromEmail, $fromName);
}

function sendViaPhpMail(string $to, string $subject, string $htmlBody, ?string $fromEmail = null, ?string $fromName = null): bool {
    $domain = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? (parse_url(SITE_DOMAIN, PHP_URL_HOST) ?: 'localhost') : 'localhost';
    $fromEmail = $fromEmail ?: ('noreply@' . $domain);
    $fromName = $fromName ?: 'System';

    $headers = "MIME-Version: 1.0\r\n";
    $headers .= "Content-type: text/html; charset=UTF-8\r\n";
    $headers .= "From: {$fromName} <{$fromEmail}>\r\n";
    $headers .= "Reply-To: noreply@{$domain}\r\n";
    $headers .= "X-Mailer: PHP/" . phpversion() . "\r\n";

    $sent = @mail($to, $subject, $htmlBody, $headers);
    if (!$sent) {
        serverLog("PHP mail() failed for: {$to}, subject: {$subject}", 'ERROR');
    } else {
        serverLog("PHP mail() accepted message for: {$to}, subject: {$subject}", 'INFO');
    }

    return $sent;
}

function sendViaSMTP(string $to, string $subject, string $htmlBody, ?string $fromEmail = null, ?string $fromName = null): bool {
    $host     = SMTP_HOST;
    $port     = defined('SMTP_PORT') ? (int)SMTP_PORT : 587;
    $username = defined('SMTP_USER') ? SMTP_USER : '';
    $password = defined('SMTP_PASS') ? SMTP_PASS : '';
    $encryption = defined('SMTP_ENCRYPTION') ? strtolower(SMTP_ENCRYPTION) : 'tls';

    $domain = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? (parse_url(SITE_DOMAIN, PHP_URL_HOST) ?: 'localhost') : 'localhost';
    $fromEmail = $fromEmail ?: (defined('SMTP_FROM_EMAIL') ? SMTP_FROM_EMAIL : ('noreply@' . $domain));
    $fromName  = $fromName  ?: (defined('SMTP_FROM_NAME') ? SMTP_FROM_NAME : 'System');

    serverLog("SMTP attempting: host={$host}, port={$port}, encryption={$encryption}, user={$username}, to={$to}", 'INFO');

    try {
        // Build connection address — use ssl:// wrapper for port 465
        if ($encryption === 'ssl' || $port === 465) {
            $address = "ssl://{$host}:{$port}";
        } else {
            $address = "tcp://{$host}:{$port}";
        }

        // SSL context with relaxed verification for shared hosting
        $context = stream_context_create([
            'ssl' => [
                'verify_peer'       => false,
                'verify_peer_name'  => false,
                'allow_self_signed' => true,
                'crypto_method'     => STREAM_CRYPTO_METHOD_ANY_CLIENT,
            ],
        ]);

        $socket = @stream_socket_client(
            $address,
            $errno,
            $errstr,
            30, // 30 second timeout
            STREAM_CLIENT_CONNECT,
            $context
        );

        if (!$socket) {
            serverLog("SMTP connect failed to {$address}: {$errstr} (errno: {$errno})", 'ERROR');
            return false;
        }

        stream_set_timeout($socket, 30);
        serverLog("SMTP connected to {$address}", 'INFO');

        // Read greeting
        $response = smtpRead($socket);
        if (!$response || substr($response, 0, 3) !== '220') {
            serverLog("SMTP greeting rejected: {$response}", 'ERROR');
            fclose($socket);
            return false;
        }
        serverLog("SMTP greeting: {$response}", 'DEBUG');

        // EHLO
        smtpCommand($socket, "EHLO {$domain}", '250');

        // STARTTLS for port 587 with TLS encryption
        if ($encryption === 'tls' && $port !== 465) {
            smtpCommand($socket, "STARTTLS", '220');
            $crypto = stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT);
            if (!$crypto) {
                // Fallback to any TLS method
                $crypto = stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_ANY_CLIENT);
            }
            if (!$crypto) {
                fclose($socket);
                serverLog("SMTP STARTTLS handshake failed", 'ERROR');
                return false;
            }
            // Re-EHLO after TLS
            smtpCommand($socket, "EHLO {$domain}", '250');
        }

        // AUTH LOGIN
        if ($username && $password) {
            smtpCommand($socket, "AUTH LOGIN", '334');
            smtpCommand($socket, base64_encode($username), '334');
            smtpCommand($socket, base64_encode($password), '235');
            serverLog("SMTP authenticated as {$username}", 'DEBUG');
        }

        // MAIL FROM
        smtpCommand($socket, "MAIL FROM:<{$fromEmail}>", '250');

        // RCPT TO
        smtpCommand($socket, "RCPT TO:<{$to}>", ['250', '251']);

        // DATA
        smtpCommand($socket, "DATA", '354');

        // Build message
        $message = "From: {$fromName} <{$fromEmail}>\r\n";
        $message .= "To: {$to}\r\n";
        $message .= "Reply-To: {$fromEmail}\r\n";
        $message .= "Subject: {$subject}\r\n";
        $message .= "MIME-Version: 1.0\r\n";
        $message .= "Content-Type: text/html; charset=UTF-8\r\n";
        $message .= "Date: " . date('r') . "\r\n";
        $message .= "Message-ID: <" . md5(uniqid((string)time(), true)) . "@{$domain}>\r\n";
        $message .= "\r\n";
        $message .= $htmlBody;
        $message .= "\r\n.\r\n";

        fwrite($socket, $message);
        $response = smtpRead($socket);

        if (substr($response, 0, 3) !== '250') {
            serverLog("SMTP DATA rejected: {$response}", 'ERROR');
            fclose($socket);
            return false;
        }

        // QUIT
        smtpCommand($socket, "QUIT", '221');
        fclose($socket);

        serverLog("SMTP email sent successfully to: {$to}, subject: {$subject}", 'INFO');
        return true;

    } catch (\Exception $e) {
        serverLog("SMTP exception: " . $e->getMessage(), 'ERROR');
        if (isset($socket) && is_resource($socket)) fclose($socket);
        return false;
    }
}

function smtpCommand($socket, string $command, string|array $expectedCode): string {
    $logCmd = (stripos($command, 'AUTH') !== false || strlen($command) > 50) ? substr($command, 0, 20) . '...' : $command;
    fwrite($socket, $command . "\r\n");
    $response = smtpRead($socket);
    $expectedCodes = is_array($expectedCode) ? $expectedCode : [$expectedCode];
    $responseCode = substr($response, 0, 3);
    if (!in_array($responseCode, $expectedCodes, true)) {
        throw new \Exception("SMTP error on '{$logCmd}': expected " . implode('/', $expectedCodes) . ", got: {$response}");
    }
    return $response;
}

function smtpRead($socket): string {
    $response = '';
    $startTime = time();
    while (true) {
        $line = @fgets($socket, 512);
        if ($line === false) {
            // Check for timeout
            $info = stream_get_meta_data($socket);
            if (!empty($info['timed_out'])) {
                throw new \Exception("SMTP read timeout");
            }
            break;
        }
        $response .= $line;
        // Last line: code + space (not code + dash)
        if (isset($line[3]) && $line[3] === ' ') break;
        if (strlen($line) < 4) break;
        // Safety timeout
        if (time() - $startTime > 30) {
            throw new \Exception("SMTP read exceeded 30s");
        }
    }
    return trim($response);
}

/**
 * Send email using the no-reply SMTP credentials
 */
function sendEmailViaNoReply(string $to, string $subject, string $htmlBody): bool {
    $host       = defined('SMTP_NOREPLY_HOST') ? SMTP_NOREPLY_HOST : (defined('SMTP_HOST') ? SMTP_HOST : '');
    $port       = defined('SMTP_NOREPLY_PORT') ? (int)SMTP_NOREPLY_PORT : 465;
    $username   = defined('SMTP_NOREPLY_USER') ? SMTP_NOREPLY_USER : '';
    $password   = defined('SMTP_NOREPLY_PASS') ? SMTP_NOREPLY_PASS : '';
    $encryption = defined('SMTP_NOREPLY_ENCRYPTION') ? strtolower(SMTP_NOREPLY_ENCRYPTION) : 'ssl';
    $fromEmail  = defined('SMTP_NOREPLY_FROM_EMAIL') ? SMTP_NOREPLY_FROM_EMAIL : 'no-reply@imegamartbd.com';
    $fromName   = defined('SMTP_NOREPLY_FROM_NAME') ? SMTP_NOREPLY_FROM_NAME : 'iMegaMart';

    if (!$host) {
        serverLog("No-reply SMTP not configured, falling back to default sendEmail", 'WARNING');
        return sendEmail($to, $subject, $htmlBody, $fromEmail, $fromName);
    }

    // Temporarily override SMTP constants for sendViaSMTP
    return sendSmtpDirect($to, $subject, $htmlBody, $host, $port, $username, $password, $encryption, $fromEmail, $fromName);
}

/**
 * Direct SMTP send with explicit credentials (no global constants needed)
 */
function sendSmtpDirect(string $to, string $subject, string $htmlBody, string $host, int $port, string $username, string $password, string $encryption, string $fromEmail, string $fromName): bool {
    $domain = defined('SITE_DOMAIN') && SITE_DOMAIN !== '*' ? (parse_url(SITE_DOMAIN, PHP_URL_HOST) ?: 'localhost') : 'localhost';

    serverLog("SMTP-Direct attempting: host={$host}, port={$port}, encryption={$encryption}, user={$username}, to={$to}", 'INFO');

    try {
        $address = ($encryption === 'ssl' || $port === 465) ? "ssl://{$host}:{$port}" : "tcp://{$host}:{$port}";

        $context = stream_context_create([
            'ssl' => [
                'verify_peer'       => false,
                'verify_peer_name'  => false,
                'allow_self_signed' => true,
                'crypto_method'     => STREAM_CRYPTO_METHOD_ANY_CLIENT,
            ],
        ]);

        $socket = @stream_socket_client($address, $errno, $errstr, 30, STREAM_CLIENT_CONNECT, $context);
        if (!$socket) {
            serverLog("SMTP-Direct connect failed to {$address}: {$errstr} (errno: {$errno})", 'ERROR');
            return false;
        }

        stream_set_timeout($socket, 30);

        $response = smtpRead($socket);
        if (!$response || substr($response, 0, 3) !== '220') {
            serverLog("SMTP-Direct greeting rejected: {$response}", 'ERROR');
            fclose($socket);
            return false;
        }

        smtpCommand($socket, "EHLO {$domain}", '250');

        if ($encryption === 'tls' && $port !== 465) {
            smtpCommand($socket, "STARTTLS", '220');
            $crypto = stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT);
            if (!$crypto) $crypto = stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_ANY_CLIENT);
            if (!$crypto) { fclose($socket); return false; }
            smtpCommand($socket, "EHLO {$domain}", '250');
        }

        if ($username && $password) {
            smtpCommand($socket, "AUTH LOGIN", '334');
            smtpCommand($socket, base64_encode($username), '334');
            smtpCommand($socket, base64_encode($password), '235');
        }

        smtpCommand($socket, "MAIL FROM:<{$fromEmail}>", '250');
        smtpCommand($socket, "RCPT TO:<{$to}>", ['250', '251']);
        smtpCommand($socket, "DATA", '354');

        $message  = "From: {$fromName} <{$fromEmail}>\r\n";
        $message .= "To: {$to}\r\n";
        $message .= "Reply-To: {$fromEmail}\r\n";
        $message .= "Subject: {$subject}\r\n";
        $message .= "MIME-Version: 1.0\r\n";
        $message .= "Content-Type: text/html; charset=UTF-8\r\n";
        $message .= "Date: " . date('r') . "\r\n";
        $message .= "Message-ID: <" . md5(uniqid((string)time(), true)) . "@{$domain}>\r\n";
        $message .= "\r\n";
        $message .= $htmlBody;
        $message .= "\r\n.\r\n";

        fwrite($socket, $message);
        $response = smtpRead($socket);

        if (substr($response, 0, 3) !== '250') {
            serverLog("SMTP-Direct DATA rejected: {$response}", 'ERROR');
            fclose($socket);
            return false;
        }

        smtpCommand($socket, "QUIT", '221');
        fclose($socket);
        serverLog("SMTP-Direct email sent to: {$to}, subject: {$subject}", 'INFO');
        return true;

    } catch (\Exception $e) {
        serverLog("SMTP-Direct exception: " . $e->getMessage(), 'ERROR');
        if (isset($socket) && is_resource($socket)) fclose($socket);
        return false;
    }
}

/**
 * Build welcome email HTML template
 */
function buildWelcomeEmail(string $name): string {
    $siteName = 'iMegaMart';
    $siteUrl = defined('SITE_DOMAIN') ? rtrim(SITE_DOMAIN, '/') : 'https://imegamartbd.com';

    return <<<HTML
<!DOCTYPE html>
<html lang="bn">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:40px 0;">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
  <!-- Header -->
  <tr><td style="background:linear-gradient(135deg,#ff6b35,#f7c948);padding:30px 40px;text-align:center;">
    <h1 style="margin:0;color:#ffffff;font-size:28px;font-weight:700;">{$siteName}</h1>
  </td></tr>
  <!-- Body -->
  <tr><td style="padding:40px;">
    <h2 style="margin:0 0 16px;color:#333;font-size:22px;">স্বাগতম, {$name}! 🎉</h2>
    <p style="color:#555;font-size:16px;line-height:1.6;margin:0 0 20px;">
      আপনার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে। এখন থেকে আপনি আমাদের ওয়েবসাইটে লগইন করে শপিং করতে পারবেন।
    </p>
    <p style="color:#555;font-size:16px;line-height:1.6;margin:0 0 24px;">
      Hello {$name}, your account has been created successfully. You can now login and start using our website.
    </p>
    <table cellpadding="0" cellspacing="0" style="margin:0 auto;">
    <tr><td style="background:#ff6b35;border-radius:8px;padding:14px 32px;">
      <a href="{$siteUrl}" style="color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;">শপিং শুরু করুন →</a>
    </td></tr>
    </table>
  </td></tr>
  <!-- Footer -->
  <tr><td style="background:#f8f9fa;padding:20px 40px;text-align:center;border-top:1px solid #eee;">
    <p style="margin:0;color:#999;font-size:13px;">© 2024 {$siteName}. All rights reserved.</p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>
HTML;
}

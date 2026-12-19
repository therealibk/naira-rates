<?php
/**
 * Daily rates email: subscriber storage, message building and sending.
 * Used by subscribe.php, confirm.php, unsubscribe.php and cron.php. Not served to the web.
 *
 * Mail settings live in api/data/mail.ini (the data folder is closed to the web, and the file is
 * never committed or uploaded by the deploy script). Create it on the server:
 *
 *   transport = smtp
 *   host = smtp.hostinger.com
 *   port = 465
 *   username = contact@bestnairarates.com
 *   password = "the mailbox password"
 *   from_name = Best Naira Rates
 *   site_url = https://bestnairarates.com
 *
 * With no mail.ini, PHP's own dev server (php -S) writes each message to api/data/outbox/
 * instead of sending it, so the whole flow can be tried locally. Anywhere else sign-ups are
 * refused until the file exists.
 */

declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/lib.php';

const DIGEST_TZ = 'Europe/London';
const DIGEST_HOUR = 8;          // first hour the daily email may go out, UK time
const DIGEST_LAST_HOUR = 10;    // a run after 10:59 doesn't send a late email
const PENDING_KEEP_DAYS = 7;    // unconfirmed sign-ups are deleted after this
const SIGNUPS_PER_IP_HOUR = 5;
const RESEND_AFTER = 600;       // seconds before a pending address gets another confirm email

/* ---------- Settings ---------- */

function mail_config(): ?array
{
    static $config = false;
    if ($config === false) {
        $file = data_dir() . '/mail.ini';
        $config = is_file($file) ? (parse_ini_file($file, false, INI_SCANNER_RAW) ?: null) : null;
        if ($config === null && PHP_SAPI === 'cli-server') {
            $config = ['transport' => 'file', 'username' => 'contact@bestnairarates.com'];
        }
    }
    return $config;
}

/** The public address of the site, with a trailing slash. */
function site_url(): string
{
    $configured = (string) (mail_config()['site_url'] ?? '');
    if ($configured !== '') {
        return rtrim($configured, '/') . '/';
    }
    $host = (string) ($_SERVER['HTTP_HOST'] ?? 'bestnairarates.com');
    if (!preg_match('/^[a-z0-9.\-]+(:\d+)?$/i', $host)) {
        $host = 'bestnairarates.com';
    }
    $https = ($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off';
    return ($https || !str_starts_with($host, 'localhost') ? 'https://' : 'http://') . $host . '/';
}

/* ---------- Subscribers (SQLite, next to the rate history) ---------- */

function subscribers_db(): PDO
{
    $db = new PDO('sqlite:' . data_dir() . '/subscribers.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->exec('PRAGMA journal_mode = WAL');
    $db->exec('PRAGMA busy_timeout = 5000');
    $db->exec(
        'CREATE TABLE IF NOT EXISTS subscribers (
            email TEXT PRIMARY KEY,
            confirm_token TEXT NOT NULL UNIQUE,
            unsub_token TEXT NOT NULL UNIQUE,
            created_at INTEGER NOT NULL,
            confirm_sent_at INTEGER NOT NULL,
            confirmed_at INTEGER
        )'
    );
    $db->exec('CREATE TABLE IF NOT EXISTS signup_attempts (ip_hash TEXT NOT NULL, ts INTEGER NOT NULL)');
    $db->exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    return $db;
}

function new_token(): string
{
    return bin2hex(random_bytes(24));
}

function valid_token(string $t): bool
{
    return (bool) preg_match('/^[a-f0-9]{48}$/', $t);
}

function meta_get(PDO $db, string $key): ?string
{
    $s = $db->prepare('SELECT value FROM meta WHERE key = ?');
    $s->execute([$key]);
    $v = $s->fetchColumn();
    return $v === false ? null : (string) $v;
}

function meta_set(PDO $db, string $key, string $value): void
{
    $db->prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')->execute([$key, $value]);
}

/* ---------- Sending ---------- */

/** Builds one MIME message (plain text plus HTML). Addresses must already be validated. */
function build_message(string $to, string $subject, string $text, string $html, array $extraHeaders = []): string
{
    $cfg = mail_config() ?? [];
    $from = (string) ($cfg['username'] ?? 'contact@bestnairarates.com');
    $fromName = (string) ($cfg['from_name'] ?? 'Best Naira Rates');
    $boundary = 'b' . bin2hex(random_bytes(12));
    $domain = substr(strrchr($from, '@') ?: '@bestnairarates.com', 1);
    $enc = fn(string $s): string => '=?UTF-8?B?' . base64_encode($s) . '?=';

    $headers = [
        'Date: ' . date(DATE_RFC2822),
        'From: ' . $enc($fromName) . " <$from>",
        "To: <$to>",
        'Subject: ' . $enc($subject),
        'Message-ID: <' . bin2hex(random_bytes(16)) . "@$domain>",
        'MIME-Version: 1.0',
        "Content-Type: multipart/alternative; boundary=\"$boundary\"",
    ];
    foreach ($extraHeaders as $h) {
        $headers[] = $h;
    }
    $part = fn(string $type, string $body): string => "--$boundary\r\n"
        . "Content-Type: $type; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($body));

    return implode("\r\n", $headers) . "\r\n\r\n"
        . $part('text/plain', $text) . $part('text/html', $html) . "--$boundary--\r\n";
}

/**
 * Sends messages over one connection. $messages is a list of [to, rawMessage].
 * Returns how many were accepted. Never throws: failures go to the error log.
 */
function send_messages(array $messages): int
{
    $cfg = mail_config();
    if ($cfg === null || !$messages) {
        return 0;
    }
    if (($cfg['transport'] ?? '') === 'file') {
        $dir = data_dir() . '/outbox';
        @mkdir($dir, 0755, true);
        foreach ($messages as [$to, $raw]) {
            file_put_contents("$dir/" . date('Ymd-His') . '-' . bin2hex(random_bytes(3)) . '.eml', $raw);
        }
        return count($messages);
    }

    $from = (string) $cfg['username'];
    $host = (string) ($cfg['host'] ?? 'smtp.hostinger.com');
    $port = (int) ($cfg['port'] ?? 465);
    $sock = @stream_socket_client("ssl://$host:$port", $errno, $errstr, 20);
    if (!$sock) {
        error_log("mail: cannot connect to $host:$port: $errstr");
        return 0;
    }
    stream_set_timeout($sock, 30);
    $read = function () use ($sock): string {
        $all = '';
        while (($line = fgets($sock, 1024)) !== false) {
            $all .= $line;
            if (strlen($line) < 4 || $line[3] !== '-') {
                break;
            }
        }
        return $all;
    };
    $cmd = function (string $line, string $expect) use ($sock, $read): bool {
        fwrite($sock, $line . "\r\n");
        $reply = $read();
        if (!str_starts_with($reply, $expect)) {
            // Never log the password line.
            $shown = str_starts_with($line, 'AUTH') || strlen($line) > 60 ? '[hidden]' : $line;
            error_log("mail: '$shown' got " . trim($reply));
            return false;
        }
        return true;
    };

    $sent = 0;
    if (str_starts_with($read(), '220')
        && $cmd('EHLO ' . (gethostname() ?: 'localhost'), '250')
        && $cmd('AUTH LOGIN', '334')
        && $cmd(base64_encode($from), '334')
        && $cmd(base64_encode((string) $cfg['password']), '235')) {
        foreach ($messages as [$to, $raw]) {
            $ok = $cmd("MAIL FROM:<$from>", '250') && $cmd("RCPT TO:<$to>", '25') && $cmd('DATA', '354');
            if ($ok) {
                // Dot-stuffing: a line starting with "." gets a second one.
                $body = preg_replace('/^\./m', '..', $raw);
                $ok = $cmd(rtrim($body, "\r\n") . "\r\n.", '250');
            }
            if ($ok) {
                $sent++;
            } else {
                $cmd('RSET', '250');
            }
        }
    }
    @fwrite($sock, "QUIT\r\n");
    fclose($sock);
    return $sent;
}

/* ---------- Messages ---------- */

function email_shell(string $title, string $bodyHtml, ?string $unsubUrl = null): string
{
    $site = htmlspecialchars(site_url());
    $foot = $unsubUrl
        ? 'You get this because you signed up at bestnairarates.com. <a href="' . htmlspecialchars($unsubUrl) . '" style="color:#001C10">Unsubscribe</a>'
        : 'If you didn&rsquo;t sign up, ignore this email and nothing will be sent.';
    return '<!doctype html><html><body style="margin:0;background:#ffffff;font-family:Helvetica,Arial,sans-serif;color:#001C10">'
        . '<div style="max-width:560px;margin:0 auto;padding:32px 20px">'
        . '<p style="margin:0 0 24px;font-weight:700;font-size:16px"><a href="' . $site . '" style="color:#001C10;text-decoration:none">Best Naira Rates</a></p>'
        . '<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">' . htmlspecialchars($title) . '</h1>'
        . $bodyHtml
        . '<p style="margin:32px 0 0;font-size:13px;line-height:1.5;color:#001C10">' . $foot . '</p>'
        . '</div></body></html>';
}

function button_html(string $url, string $label): string
{
    return '<p style="margin:24px 0"><a href="' . htmlspecialchars($url) . '" style="display:inline-block;background:#007345;color:#ffffff;'
        . 'text-decoration:none;font-weight:700;padding:14px 24px;border-radius:999px">' . htmlspecialchars($label) . '</a></p>';
}

function confirm_message(string $email, string $token): string
{
    $url = site_url() . 'api/confirm.php?t=' . $token;
    $text = "Confirm your email to get the best naira rates every morning at 8am UK time.\n\n"
        . "Confirm: $url\n\nIf you didn't sign up, ignore this email and nothing will be sent.\n";
    $html = email_shell(
        'Confirm your email',
        '<p style="margin:0;font-size:16px;line-height:1.5">Confirm your email to get the best naira rates every morning at 8am UK time.</p>'
            . button_html($url, 'Confirm my email')
    );
    return build_message($email, 'Confirm your daily naira rates email', $text, $html);
}

/* ---------- Daily email ---------- */

const SYMBOL = ['GBP' => '£', 'USD' => '$', 'CAD' => 'C$'];

/**
 * Best offer per corridor, both directions. Uses the same amounts as the site's opening view.
 * Returns ['in' => [cur => quote|null], 'out' => [cur => quote|null]].
 */
function digest_rates(array $inResults = []): array
{
    $best = ['in' => [], 'out' => []];
    foreach (array_keys(CURRENCIES) as $cur) {
        $in = $inResults[$cur] ?? collect_rates($cur, 'send', LIMITS['send']['fallback']);
        $best['in'][$cur] = $in['quotes'][0] ?? null;
        $out = collect_rates_out($cur, 'send', LIMITS_OUT['send']['fallback']);
        $best['out'][$cur] = $out['quotes'][0] ?? null;
    }
    return $best;
}

function digest_lines(array $best): array
{
    $naira = fn(float $v): string => '₦' . number_format($v, 0);
    $lines = ['in' => [], 'out' => []];
    foreach ($best['in'] as $cur => $q) {
        if ($q) {
            $s = SYMBOL[$cur];
            $lines['in'][] = [
                $s . number_format(LIMITS['send']['fallback']) . ' gets ' . $naira($q['received']),
                "with {$q['provider']} (" . $naira($q['rate']) . " per {$s}1)",
            ];
        }
    }
    foreach ($best['out'] as $cur => $q) {
        if ($q) {
            $s = SYMBOL[$cur];
            $lines['out'][] = [
                $naira(LIMITS_OUT['send']['fallback']) . ' gets ' . $s . number_format($q['received'], 2),
                "with {$q['provider']} (" . $naira($q['rate']) . " per {$s}1)",
            ];
        }
    }
    return $lines;
}

function digest_message(string $email, string $unsubToken, array $lines, string $dateLabel): string
{
    $unsubUrl = site_url() . 'api/unsubscribe.php?t=' . $unsubToken;
    $site = site_url();
    $subject = 'Best naira rates, ' . $dateLabel;
    if (isset($lines['in'][0])) {
        $subject .= ': ' . $lines['in'][0][0];
    }

    $text = "Best naira rates, $dateLabel. Fees are counted.\n";
    $html = '<p style="margin:0 0 8px;font-size:15px;line-height:1.5">Fees are counted. Rates move through the day, so check the app before you send.</p>';
    foreach (['in' => 'Sending to Nigeria', 'out' => 'Sending from Nigeria'] as $dir => $heading) {
        if (!$lines[$dir]) {
            continue;
        }
        $text .= "\n$heading\n";
        $html .= '<h2 style="margin:24px 0 8px;font-size:17px">' . $heading . '</h2><table role="presentation" style="width:100%;border-collapse:collapse">';
        foreach ($lines[$dir] as [$main, $who]) {
            $text .= "- $main $who\n";
            $html .= '<tr><td style="padding:10px 0;border-top:1px solid #cbd5cc;font-size:16px;line-height:1.4"><strong>'
                . htmlspecialchars($main) . '</strong><br>' . htmlspecialchars($who) . '</td></tr>';
        }
        $html .= '</table>';
    }
    $text .= "\nCompare every app: $site\n\nUnsubscribe: $unsubUrl\n";
    $html .= button_html($site, 'Compare every app');

    return build_message($email, $subject, $text, email_shell("Today's best naira rates", $html, $unsubUrl), [
        "List-Unsubscribe: <$unsubUrl>",
        'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    ]);
}

/**
 * Sends the daily email once per UK day, between 8:00 and 10:59 UK time.
 * $force skips the time and once-a-day checks (for a manual test run).
 * Returns a line for the cron log, or null when it isn't time.
 */
function maybe_send_digest(array $inResults, bool $force = false): ?string
{
    if (mail_config() === null) {
        return null;
    }
    $now = new DateTimeImmutable('now', new DateTimeZone(DIGEST_TZ));
    $today = $now->format('Y-m-d');
    $hour = (int) $now->format('G');
    $db = subscribers_db();

    $db->prepare('DELETE FROM subscribers WHERE confirmed_at IS NULL AND created_at < ?')
        ->execute([time() - PENDING_KEEP_DAYS * 86400]);
    $db->prepare('DELETE FROM signup_attempts WHERE ts < ?')->execute([time() - 86400]);

    if (!$force && ($hour < DIGEST_HOUR || $hour > DIGEST_LAST_HOUR || meta_get($db, 'last_digest') === $today)) {
        return null;
    }
    // Marked first, so a crash part-way means a missed day rather than a second email.
    meta_set($db, 'last_digest', $today);

    $subs = $db->query('SELECT email, unsub_token FROM subscribers WHERE confirmed_at IS NOT NULL')->fetchAll(PDO::FETCH_NUM);
    if (!$subs) {
        return 'digest: no subscribers';
    }
    $lines = digest_lines(digest_rates($inResults));
    if (!$lines['in'] && !$lines['out']) {
        return 'digest: no rates, not sent';
    }
    $label = $now->format('j M');
    $messages = array_map(fn($s) => [$s[0], digest_message($s[0], $s[1], $lines, $label)], $subs);
    $sent = send_messages($messages);
    return "digest: sent $sent of " . count($subs);
}

/* ---------- Small HTML pages for confirm and unsubscribe ---------- */

function page_out(string $title, string $bodyHtml, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'");
    $home = htmlspecialchars(site_url());
    echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>' . htmlspecialchars($title) . ' | Best Naira Rates</title><style>'
        . 'body{margin:0;font-family:"Plus Jakarta Sans",Helvetica,Arial,sans-serif;color:#001C10;background:#fff}'
        . 'main{max-width:34rem;margin:0 auto;padding:4rem 1.25rem}'
        . 'a.brand{font-weight:700;color:#001C10;text-decoration:none}'
        . 'h1{font-size:2rem;line-height:1.2;margin:2.5rem 0 1rem}p{font-size:1.0625rem;line-height:1.55;margin:0 0 1rem}'
        . 'button,a.btn{display:inline-block;font:inherit;font-weight:700;background:#007345;color:#fff;border:0;border-radius:999px;padding:.875rem 1.5rem;cursor:pointer;text-decoration:none}'
        . 'button:hover,a.btn:hover{background:#005C37}'
        . '</style></head><body><main><a class="brand" href="' . $home . '">Best Naira Rates</a>'
        . '<h1>' . htmlspecialchars($title) . '</h1>' . $bodyHtml . '</main></body></html>';
    exit;
}

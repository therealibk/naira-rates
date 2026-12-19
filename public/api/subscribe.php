<?php
/**
 * Sign-up for the daily rates email. Double opt-in: this only stores the address and sends a
 * confirmation link; nothing else is sent until the link is used.
 *
 * POST subscribe.php  {"email": "...", "website": ""}   (website is a honeypot; people leave it empty)
 * Answers {"ok": true} for every valid address, so it can't be used to learn who has signed up.
 */

declare(strict_types=1);

require __DIR__ . '/mailer.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$reply = function (int $status, array $body): never {
    http_response_code($status);
    echo json_encode($body);
    exit;
};

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    $reply(405, ['error' => 'Use POST.']);
}
if (mail_config() === null) {
    $reply(503, ['error' => 'Email sign-up isn’t open yet. Please try again soon.']);
}

$raw = (string) file_get_contents('php://input', false, null, 0, 4096);
$in = json_decode($raw, true);
if (!is_array($in)) {
    $in = $_POST;
}
$email = strtolower(trim((string) ($in['email'] ?? '')));
if (trim((string) ($in['website'] ?? '')) !== '') {
    $reply(200, ['ok' => true]);
}
if (strlen($email) > 254 || filter_var($email, FILTER_VALIDATE_EMAIL) === false || preg_match('/[\r\n<>]/', $email)) {
    $reply(422, ['error' => 'Enter a valid email address, like name@example.com.']);
}

$db = subscribers_db();
$now = time();

// At most a few sign-ups per address an hour. The IP is stored hashed and kept for a day.
$ipHash = hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . __DIR__);
$count = $db->prepare('SELECT COUNT(*) FROM signup_attempts WHERE ip_hash = ? AND ts > ?');
$count->execute([$ipHash, $now - 3600]);
if ((int) $count->fetchColumn() >= SIGNUPS_PER_IP_HOUR) {
    $reply(429, ['error' => 'Too many sign-ups from here. Try again in an hour.']);
}
$db->prepare('INSERT INTO signup_attempts (ip_hash, ts) VALUES (?, ?)')->execute([$ipHash, $now]);

$find = $db->prepare('SELECT confirm_token, confirm_sent_at, confirmed_at FROM subscribers WHERE email = ?');
$find->execute([$email]);
$row = $find->fetch(PDO::FETCH_ASSOC);

if ($row && $row['confirmed_at'] !== null) {
    $reply(200, ['ok' => true]); // already getting it
}
if ($row && $now - (int) $row['confirm_sent_at'] < RESEND_AFTER) {
    $reply(200, ['ok' => true]); // a confirm email went out moments ago
}

if ($row) {
    $token = (string) $row['confirm_token'];
    $db->prepare('UPDATE subscribers SET confirm_sent_at = ? WHERE email = ?')->execute([$now, $email]);
} else {
    $token = new_token();
    $db->prepare('INSERT INTO subscribers (email, confirm_token, unsub_token, created_at, confirm_sent_at) VALUES (?, ?, ?, ?, ?)')
        ->execute([$email, $token, new_token(), $now, $now]);
}

if (send_messages([[$email, confirm_message($email, $token)]]) !== 1) {
    $reply(502, ['error' => 'We couldn’t send the confirmation email. Please try again later.']);
}
$reply(200, ['ok' => true]);

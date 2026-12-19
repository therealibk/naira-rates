<?php
/**
 * Confirms a sign-up. The link in the email opens a page with a button; only the button's POST
 * confirms, so mail scanners that open links can't confirm an address by themselves.
 */

declare(strict_types=1);

require __DIR__ . '/mailer.php';

$t = (string) ($_REQUEST['t'] ?? '');
$bad = fn() => page_out('This link has expired', '<p>Sign up again on the site and use the newest email we send.</p>'
    . '<p><a class="btn" href="' . htmlspecialchars(site_url()) . '#daily-email">Sign up again</a></p>', 404);
if (!valid_token($t)) {
    $bad();
}

$db = subscribers_db();
$find = $db->prepare('SELECT email, confirmed_at FROM subscribers WHERE confirm_token = ?');
$find->execute([$t]);
$row = $find->fetch(PDO::FETCH_ASSOC);
if (!$row) {
    $bad();
}

$done = fn() => page_out('You’re signed up', '<p>The best naira rates will arrive every morning at 8am UK time. '
    . 'Every email has a link to unsubscribe.</p><p><a class="btn" href="' . htmlspecialchars(site_url()) . '">See today’s rates</a></p>');

if ($row['confirmed_at'] !== null) {
    $done();
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $db->prepare('UPDATE subscribers SET confirmed_at = ? WHERE confirm_token = ?')->execute([time(), $t]);
    $done();
}

page_out('Confirm your email', '<p>Get the best naira rates for <strong>' . htmlspecialchars((string) $row['email'])
    . '</strong> every morning at 8am UK time.</p><form method="post"><input type="hidden" name="t" value="' . $t . '">'
    . '<button type="submit">Confirm my email</button></form>');

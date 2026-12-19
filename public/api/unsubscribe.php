<?php
/**
 * Unsubscribe. GET shows a button; POST removes the address completely. Mail apps that support
 * one-click unsubscribe (RFC 8058) POST here directly from the List-Unsubscribe header.
 */

declare(strict_types=1);

require __DIR__ . '/mailer.php';

$t = (string) ($_REQUEST['t'] ?? '');
$gone = fn() => page_out('You’re unsubscribed', '<p>You won’t get the daily rates email any more, and your address has been deleted.</p>'
    . '<p><a class="btn" href="' . htmlspecialchars(site_url()) . '">See today’s rates</a></p>');

if (!valid_token($t)) {
    $gone();
}
$db = subscribers_db();

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $db->prepare('DELETE FROM subscribers WHERE unsub_token = ?')->execute([$t]);
    $gone();
}

$find = $db->prepare('SELECT 1 FROM subscribers WHERE unsub_token = ?');
$find->execute([$t]);
if (!$find->fetchColumn()) {
    $gone();
}
page_out('Unsubscribe', '<p>Stop getting the daily naira rates email?</p><form method="post"><input type="hidden" name="t" value="' . $t . '">'
    . '<button type="submit">Unsubscribe</button></form>');

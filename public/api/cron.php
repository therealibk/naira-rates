<?php
/**
 * Scheduled job: takes one reading of every corridor, saves it to the rate history and
 * refreshes the cached answer for the default view so the first visitor gets it instantly.
 *
 * Run from cron (hPanel → Advanced → Cron Jobs), every 15 minutes:
 *   /usr/bin/php /home/<user>/domains/<domain>/public_html/api/cron.php
 *
 * Command line only; a web request gets a 404.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/mailer.php';
require __DIR__ . '/snapshot.php';

const SLOT_SECONDS = 900;      // readings are stamped to the 15-minute slot they belong to
const REFERENCE_AMOUNT = 500;  // the amount the page opens with

$ts = intdiv(time(), SLOT_SECONDS) * SLOT_SECONDS;
$db = history_db();
$inResults = [];

foreach (array_keys(CURRENCIES) as $from) {
    $result = collect_rates($from, 'send', REFERENCE_AMOUNT);
    if (!$result['quotes']) {
        fwrite(STDERR, gmdate('c') . " $from: no quotes\n");
        continue;
    }
    cache_put(
        result_cache_key($from, 'send', REFERENCE_AMOUNT),
        (string) json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
    );
    $inResults[$from] = $result;
    $n = record_history($db, $ts, $result);
    echo gmdate('c') . " $from: saved $n readings\n";
}

// Today's best rates, written into the homepage's HTML for search engines.
$line = write_snapshot($inResults, REFERENCE_AMOUNT);
if ($line !== null) {
    echo gmdate('c') . " $line\n";
}

prune_history($db);
cache_prune();

// The daily rates email: once a UK day from 8am. "php cron.php digest" sends it now (for testing).
$line = maybe_send_digest($inResults, in_array('digest', $argv ?? [], true));
if ($line !== null) {
    echo gmdate('c') . " $line\n";
}

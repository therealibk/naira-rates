<?php
/**
 * Writes a plain-HTML table of today's best rates into the homepage (index.html), between
 * <!--snapshot:start--> and <!--snapshot:end-->, so the numbers are in the page itself for
 * search engines. Called by cron.php after each reading; never served on its own.
 */

declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

const SNAPSHOT_START = '<!--snapshot:start-->';
const SNAPSHOT_END = '<!--snapshot:end-->';
const SNAPSHOT_ROUTES = [
    'GBP' => ['Pounds to naira', '£'],
    'USD' => ['Dollars to naira', '$'],
    'CAD' => ['Canadian dollars to naira', 'C$'],
];

/** @param array<string, array> $results collect_rates() answers keyed by currency, send mode */
function snapshot_html(array $results, int $amount, int $now): string
{
    $e = fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $naira = fn(float $v, int $dp = 0): string => '₦' . number_format($v, $dp);

    $rows = '';
    foreach (SNAPSHOT_ROUTES as $cur => [$label, $sym]) {
        $quotes = $results[$cur]['quotes'] ?? [];
        if (!$quotes) {
            continue;
        }
        $best = $quotes[0];
        $fee = $best['fee'] === null ? 'Not listed' : ((float) $best['fee'] === 0.0 ? 'No fee' : $sym . number_format((float) $best['fee'], 2));
        $next = isset($quotes[1])
            ? $e($quotes[1]['provider']) . ', ' . $naira($quotes[1]['received'])
            : '';
        $rows .= '<tr>'
            . '<th scope="row">' . $e($label) . '</th>'
            . '<td data-label="Best app">' . $e($best['provider']) . '</td>'
            . '<td data-label="Rate">' . $naira($best['rate'], 2) . ' per ' . $sym . '1</td>'
            . '<td data-label="Fee">' . $fee . '</td>'
            . '<td data-label="' . $sym . number_format($amount) . ' gets">' . $naira($best['received']) . '</td>'
            . '<td data-label="Next best">' . $next . '</td>'
            . '</tr>';
    }
    if ($rows === '') {
        return '';
    }

    $uk = new DateTimeImmutable('@' . $now);
    $uk = $uk->setTimezone(new DateTimeZone('Europe/London'));
    $when = $uk->format('j F Y') . ' at ' . $uk->format('H:i') . ' UK time';

    return SNAPSHOT_START
        . '<table>'
        . '<caption>Checked ' . $e($when) . ', for ' . number_format($amount) . ' of each currency, ranked by how much naira arrives after fees. '
        . 'Rates change through the day, so check the final amount in the app before you send.</caption>'
        . '<thead><tr><th scope="col">Sending</th><th scope="col">Best app</th><th scope="col">Rate</th>'
        . '<th scope="col">Fee</th><th scope="col">They get</th><th scope="col">Next best</th></tr></thead>'
        . '<tbody>' . $rows . '</tbody>'
        . '</table>'
        . SNAPSHOT_END;
}

/**
 * Replaces the snapshot in index.html. Returns a log line, or null if nothing was written.
 * Only the first marker pair is touched: that is the one in the page's HTML (the copy inside
 * the page's script data is escaped, so it never matches).
 */
function write_snapshot(array $results, int $amount, ?string $file = null): ?string
{
    $file ??= dirname(__DIR__) . '/index.html';
    $html = @file_get_contents($file);
    if ($html === false) {
        return 'snapshot: index.html not found';
    }
    $start = strpos($html, SNAPSHOT_START);
    $end = $start === false ? false : strpos($html, SNAPSHOT_END, $start);
    if ($start === false || $end === false) {
        return 'snapshot: markers not found';
    }
    $fresh = snapshot_html($results, $amount, time());
    if ($fresh === '') {
        return null;
    }
    $out = substr($html, 0, $start) . $fresh . substr($html, $end + strlen(SNAPSHOT_END));

    // Write to a temp file then rename, so a visitor never gets half a page.
    $tmp = $file . '.tmp';
    if (@file_put_contents($tmp, $out) === false || !@rename($tmp, $file)) {
        @unlink($tmp);
        return 'snapshot: could not write index.html';
    }
    return 'snapshot: updated';
}

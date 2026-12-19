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
    $flag = fn(string $cc): string => '<img src="/flags/' . $cc . '.svg" alt="" width="28" height="28">';
    $countries = ['GBP' => 'gb', 'USD' => 'us', 'CAD' => 'ca'];

    // One card per route, in the style of Monito's route cards: flags, route, what arrives, the app.
    $cards = '';
    foreach (SNAPSHOT_ROUTES as $cur => [$label, $sym]) {
        $quotes = $results[$cur]['quotes'] ?? [];
        if (!$quotes) {
            continue;
        }
        $best = $quotes[0];
        $feeFree = $best['fee'] !== null && (float) $best['fee'] === 0.0;
        $fee = $best['fee'] === null ? 'Fee not listed' : ($feeFree ? 'No fee' : 'Fee ' . $sym . number_format((float) $best['fee'], 2));
        $next = isset($quotes[1])
            ? '<div><dt>Next best</dt><dd>' . $e($quotes[1]['provider']) . ', ' . $naira($quotes[1]['received']) . '</dd></div>'
            : '';
        $cards .= '<li>'
            . '<span data-k="flags">' . $flag($countries[$cur]) . $flag('ng') . '</span>'
            . '<h3>' . $e($label) . '</h3>'
            . '<p data-k="amount">' . $naira($best['received']) . '</p>'
            . '<p data-k="for">' . $sym . number_format($amount) . ' with <strong>' . $e($best['provider']) . '</strong></p>'
            . '<p data-k="fee"' . ($feeFree ? ' data-free=""' : '') . '>' . $fee . '</p>'
            . '<dl><div><dt>Rate</dt><dd>' . $naira($best['rate'], 2) . ' per ' . $sym . '1</dd></div>' . $next . '</dl>'
            . '</li>';
    }
    if ($cards === '') {
        return '';
    }

    $uk = new DateTimeImmutable('@' . $now);
    $uk = $uk->setTimezone(new DateTimeZone('Europe/London'));
    $when = $uk->format('j F Y') . ' at ' . $uk->format('H:i') . ' UK time';

    return SNAPSHOT_START
        . '<ul data-k="cards">' . $cards . '</ul>'
        . '<p data-k="note">Checked ' . $e($when) . ', for ' . number_format($amount) . ' of each currency, ranked by how much naira arrives after fees. '
        . 'Rates change through the day, so check the final amount in the app before you send.</p>'
        . SNAPSHOT_END;
}

/** Every app for one route, best first: the table on that route's page (e.g. /pounds-to-naira/). */
function route_snapshot_html(array $result, string $cur, int $amount, int $now, int $limit = 10): string
{
    $quotes = array_slice($result['quotes'] ?? [], 0, $limit);
    if (!$quotes) {
        return '';
    }
    $e = fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $naira = fn(float $v, int $dp = 0): string => '₦' . number_format($v, $dp);
    $sym = SNAPSHOT_ROUTES[$cur][1];
    $sent = $sym . number_format($amount);

    $rows = '';
    foreach ($quotes as $q) {
        $fee = $q['fee'] === null ? 'Not listed' : ((float) $q['fee'] === 0.0 ? 'No fee' : $sym . number_format((float) $q['fee'], 2));
        $rows .= '<tr>'
            . '<th scope="row">' . $e($q['provider']) . '</th>'
            . '<td data-label="Rate">' . $naira($q['rate'], 2) . ' per ' . $sym . '1</td>'
            . '<td data-label="Fee">' . $fee . '</td>'
            . '<td data-label="' . $sent . ' gets">' . $naira($q['received']) . '</td>'
            . '</tr>';
    }
    $mid = isset($result['midMarket']) && $result['midMarket']
        ? ' The mid-market rate was ' . $naira((float) $result['midMarket'], 2) . ' per ' . $sym . '1.'
        : '';
    $uk = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Europe/London'));

    return SNAPSHOT_START
        . '<table>'
        . '<caption>Checked ' . $uk->format('j F Y') . ' at ' . $uk->format('H:i') . ' UK time, for ' . $sent
        . ', ranked by how much naira arrives after fees.' . $mid
        . ' Check the final amount in the app before you send.</caption>'
        . '<thead><tr><th scope="col">App</th><th scope="col">Rate</th><th scope="col">Fee</th><th scope="col">' . $sent . ' gets</th></tr></thead>'
        . '<tbody>' . $rows . '</tbody>'
        . '</table>'
        . SNAPSHOT_END;
}

/** Route pages that get a table, by currency (to Nigeria). */
const SNAPSHOT_PAGES = ['GBP' => 'pounds-to-naira'];

/**
 * Swaps the first marker pair in $file for $fresh. Only the first pair is touched: that is the
 * one in the page's HTML (the copy inside the page's script data is escaped, so it never matches).
 */
function snapshot_put(string $file, string $fresh, string $label): ?string
{
    if ($fresh === '') {
        return null;
    }
    $html = @file_get_contents($file);
    if ($html === false) {
        return "snapshot $label: page not found";
    }
    $start = strpos($html, SNAPSHOT_START);
    $end = $start === false ? false : strpos($html, SNAPSHOT_END, $start);
    if ($start === false || $end === false) {
        return "snapshot $label: markers not found";
    }
    $out = substr($html, 0, $start) . $fresh . substr($html, $end + strlen(SNAPSHOT_END));

    // Write to a temp file then rename, so a visitor never gets half a page.
    $tmp = $file . '.tmp';
    if (@file_put_contents($tmp, $out) === false || !@rename($tmp, $file)) {
        @unlink($tmp);
        return "snapshot $label: could not write the page";
    }
    return "snapshot $label: updated";
}

/** Updates the homepage table, then each route page's table. Returns log lines. */
function write_snapshot(array $results, int $amount, ?string $root = null): array
{
    $root ??= dirname(__DIR__);
    $now = time();
    $lines = [snapshot_put("$root/index.html", snapshot_html($results, $amount, $now), 'home')];
    foreach (SNAPSHOT_PAGES as $cur => $dir) {
        if (isset($results[$cur])) {
            $lines[] = snapshot_put("$root/$dir/index.html", route_snapshot_html($results[$cur], $cur, $amount, $now), $dir);
        }
    }
    return array_values(array_filter($lines));
}

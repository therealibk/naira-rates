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

/**
 * Website and logo per app, for the route pages' ranked list. A copy of src/lib/providers.ts
 * (name => [url, logo, look]); update both when an app is added.
 */
const SNAPSHOT_PROVIDERS = [
    'Yolat' => ['https://yolat.com', '/logos/yolat.svg', 'contain'],
    'Prune' => ['https://prunepayments.com', '/logos/prune.png', ''],
    'SendOva' => ['https://sendova.co.uk', '/logos/sendova.png', ''],
    'Cela Remit' => ['https://www.celaremit.com', '/logos/cela-remit.svg', ''],
    'Pesa' => ['https://www.pesa.co', '/logos/pesa.png', 'dark'],
    'NALA' => ['https://www.nala.com', '/logos/nala.png', ''],
    'Wise' => ['https://wise.com', '/logos/wise.png', ''],
    'LemFi' => ['https://lemfi.com', '/logos/lemfi.png', ''],
    'Paystro' => ['https://www.paystro.com', '/logos/paystro.png', ''],
    'Taptap Send' => ['https://www.taptapsend.com', '/logos/taptap-send.png', ''],
    'OAPay' => ['https://www.oapay.co', '/logos/oapay.png', ''],
    'Xe' => ['https://www.xe.com', '/logos/xe.png', ''],
    'Sendwave' => ['https://www.sendwave.com', '/logos/sendwave.png', ''],
    'WorldRemit' => ['https://www.worldremit.com', '/logos/worldremit.png', ''],
    'Western Union' => ['https://www.westernunion.com', '/logos/western-union.png', ''],
    'Xoom' => ['https://www.xoom.com', '/logos/xoom.png', ''],
    'Eversend' => ['https://eversend.co', '/logos/eversend.png', ''],
    'CadRemit' => ['https://cadremit.com', '/logos/cadremit.png', ''],
    'BOSS Money' => ['https://www.bossmoney.com', '/logos/boss-money.png', 'contain'],
    'Remitly' => ['https://www.remitly.com', '/logos/remitly.png', ''],
];

/**
 * One route's page (e.g. /pounds-to-naira/ or /naira-to-pounds/): a summary of today's figures
 * beside a card with the top apps ranked by what arrives, one row each with its logo.
 * $result is a collect_rates() answer (to Nigeria) or a collect_rates_out() answer (from Nigeria);
 * going out, $amount is naira sent and fees and amounts received are in the foreign currency.
 */
function route_snapshot_html(array $result, string $cur, int $amount, int $now, int $limit = 5): string
{
    $all = $result['quotes'] ?? [];
    if (!$all) {
        return '';
    }
    $out = ($result['direction'] ?? 'in') === 'out';
    $e = fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $naira = fn(float $v, int $dp = 0): string => '₦' . number_format($v, $dp);
    $sym = SNAPSHOT_ROUTES[$cur][1];
    $foreign = fn(float $v, int $dp = 2): string => $sym . number_format($v, $dp);
    // What is sent, what arrives, and what the most of it is called.
    $sent = $out ? $naira($amount) : $sym . number_format($amount);
    $gets = $out ? $foreign : fn(float $v): string => $naira($v);
    $most = $out ? ['GBP' => 'pounds', 'USD' => 'dollars', 'CAD' => 'Canadian dollars'][$cur] : 'naira';
    $fee = fn(array $q): string => $q['fee'] === null ? 'Fee not listed'
        : ((float) $q['fee'] === 0.0 ? 'No fee' : $sym . number_format((float) $q['fee'], 2) . ' fee');

    // The summary box, in the style of RemitFinder's "snapshot today".
    $best = $all[0];
    $low = $all[count($all) - 1];
    $gap = (float) $best['received'] - (float) $low['received'];
    $free = count(array_filter($all, fn($q) => $q['fee'] !== null && (float) $q['fee'] === 0.0));
    $facts = '<li><strong>Most ' . $most . ':</strong> ' . $e($best['provider']) . ' gives ' . $gets((float) $best['received'])
        . ' for ' . $sent . ', ' . lcfirst($fee($best)) . '.</li>';
    if (count($all) > 1 && $gap >= ($out ? 0.01 : 1)) {
        $facts .= '<li><strong>Difference:</strong> up to ' . $gets($gap) . ' more than the app that pays least, out of '
            . count($all) . ' apps checked.</li>';
    }
    $facts .= '<li><strong>No fee:</strong> ' . $free . ' of ' . count($all) . ' apps charge no fee for ' . $sent . '.</li>';
    if (!empty($result['midMarket'])) {
        $facts .= '<li><strong>Mid-market rate:</strong> ' . $naira((float) $result['midMarket'], 2) . ' per ' . $sym . '1.</li>';
    }
    $uk = (new DateTimeImmutable('@' . $now))->setTimezone(new DateTimeZone('Europe/London'));

    $rows = '';
    foreach (array_slice($all, 0, $limit) as $i => $q) {
        [$url, $logo, $look] = SNAPSHOT_PROVIDERS[$q['provider']] ?? ['', '', ''];
        $mark = $logo !== ''
            ? '<img src="' . $e($logo) . '" alt="" width="40" height="40" loading="lazy"' . ($look ? ' data-look="' . $look . '"' : '') . '>'
            : '<span data-k="initials" aria-hidden="true">' . $e(mb_substr($q['provider'], 0, 2)) . '</span>';
        $body = $mark
            . '<span data-k="who"><span data-k="name">' . $e($q['provider']) . ($i === 0 ? ' <span data-k="best">Best</span>' : '') . '</span>'
            . '<span data-k="sub"><span>' . $fee($q) . ',</span> <span>' . $naira((float) $q['rate'], 2) . ' per ' . $sym . '1</span></span></span>'
            . '<span data-k="gets">' . $gets((float) $q['received']) . '</span>';
        $rows .= '<li' . ($i === 0 ? ' data-best' : '') . '>'
            . ($url !== '' ? '<a href="' . $e($url) . '" target="_blank" rel="noopener noreferrer">' . $body . '</a>' : '<div>' . $body . '</div>')
            . '</li>';
    }

    // Monarch-style: the facts as text on one side, the top apps in one list card on the other.
    $count = min($limit, count($all));
    return SNAPSHOT_START
        . '<div data-k="summary"><ul>' . $facts . '</ul>'
        . '<p>Checked ' . $uk->format('j F Y') . ' at ' . $uk->format('H:i') . ' UK time. Check the final amount in the app before you send.</p></div>'
        . '<div data-k="card"><p data-k="head"><strong>Top ' . $count . ' app' . ($count === 1 ? '' : 's') . '</strong><span>' . $sent . ' gets</span></p>'
        . '<ol data-k="rows">' . $rows . '</ol></div>'
        . SNAPSHOT_END;
}

/** Route pages that get the list, by folder: [direction, currency]. Keep in step with src/lib/routes.ts. */
const SNAPSHOT_PAGES = [
    'pounds-to-naira' => ['in', 'GBP'],
    'dollars-to-naira' => ['in', 'USD'],
    'canadian-dollars-to-naira' => ['in', 'CAD'],
    'naira-to-pounds' => ['out', 'GBP'],
    'naira-to-dollars' => ['out', 'USD'],
    'naira-to-canadian-dollars' => ['out', 'CAD'],
];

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

/**
 * Updates the homepage table, then each route page's list. $results are the to-Nigeria answers
 * for $amount; $outResults the from-Nigeria answers for $outAmount naira. Returns log lines.
 */
function write_snapshot(array $results, int $amount, ?string $root = null, array $outResults = [], int $outAmount = 0): array
{
    $root ??= dirname(__DIR__);
    $now = time();
    $lines = [snapshot_put("$root/index.html", snapshot_html($results, $amount, $now), 'home')];
    foreach (SNAPSHOT_PAGES as $folder => [$dir, $cur]) {
        $result = $dir === 'in' ? ($results[$cur] ?? null) : ($outResults[$cur] ?? null);
        if ($result !== null) {
            $sent = $dir === 'in' ? $amount : $outAmount;
            $lines[] = snapshot_put("$root/$folder/index.html", route_snapshot_html($result, $cur, $sent, $now), $folder);
        }
    }
    return array_values(array_filter($lines));
}

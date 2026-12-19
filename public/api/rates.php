<?php
/**
 * Naira Rates API: live quotes from money transfer providers, to Nigeria and from Nigeria.
 *
 * GET rates.php?from=GBP&mode=send&amount=500           (dir=in, the default: GBP/USD/CAD to NGN)
 * GET rates.php?dir=out&from=GBP&mode=send&amount=500000 (NGN to GBP/USD/CAD; "from" names the foreign currency)
 *   mode=send    amount is what you send; ranked by what arrives (most first)
 *   mode=receive amount is what should arrive; ranked by what you pay (least first)
 *
 * Answers are cached on disk for CACHE_TTL seconds so providers are not hit on every visit.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

$from = strtoupper((string) ($_GET['from'] ?? ''));
if (!isset(CURRENCIES[$from])) {
    fail(400, 'Use from=GBP, from=USD or from=CAD.');
}
$dir = (string) ($_GET['dir'] ?? 'in');
if ($dir !== 'in' && $dir !== 'out') {
    fail(400, 'Use dir=in or dir=out.');
}
$mode = (string) ($_GET['mode'] ?? 'send');
if (!isset(LIMITS[$mode])) {
    fail(400, 'Use mode=send or mode=receive.');
}
$raw = (float) ($_GET['amount'] ?? 0);
$lim = ($dir === 'in' ? LIMITS : LIMITS_OUT)[$mode];
$amount = $raw > 0 ? (int) min($lim['max'], max($lim['min'], round($raw))) : $lim['fallback'];

$key = result_cache_key($from, $mode, $amount, $dir);
if (($hit = cache_get($key, CACHE_TTL)) !== null) {
    json_out($hit);
}

$result = $dir === 'in' ? collect_rates($from, $mode, $amount) : collect_rates_out($from, $mode, $amount);
$body = (string) json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

// Only cache a useful answer, so one bad upstream minute isn't pinned for two.
if ($result['quotes']) {
    cache_put($key, $body);
}
if (random_int(1, 50) === 1) {
    cache_prune();
}

json_out($body);

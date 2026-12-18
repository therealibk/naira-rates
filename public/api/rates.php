<?php
/**
 * Naira Rates API: live GBP/USD/CAD to NGN quotes from money transfer providers.
 *
 * GET rates.php?from=GBP&mode=send&amount=500
 *   mode=send    amount is what you send; ranked by naira received (most first)
 *   mode=receive amount is the naira the recipient should get; ranked by what you pay (least first)
 *
 * Answers are cached on disk for CACHE_TTL seconds so providers are not hit on every visit.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

$from = strtoupper((string) ($_GET['from'] ?? ''));
if (!isset(CURRENCIES[$from])) {
    fail(400, 'Use from=GBP, from=USD or from=CAD.');
}
$mode = (string) ($_GET['mode'] ?? 'send');
if (!isset(LIMITS[$mode])) {
    fail(400, 'Use mode=send or mode=receive.');
}
$raw = (float) ($_GET['amount'] ?? 0);
$lim = LIMITS[$mode];
$amount = $raw > 0 ? (int) min($lim['max'], max($lim['min'], round($raw))) : $lim['fallback'];

$key = result_cache_key($from, $mode, $amount);
if (($hit = cache_get($key, CACHE_TTL)) !== null) {
    json_out($hit);
}

$result = collect_rates($from, $mode, $amount);
$body = (string) json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

// Only cache a useful answer, so one bad upstream minute isn't pinned for two.
if ($result['quotes']) {
    cache_put($key, $body);
}
if (random_int(1, 50) === 1) {
    cache_prune();
}

json_out($body);

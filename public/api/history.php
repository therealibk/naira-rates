<?php
/**
 * Rate history for one corridor, from the readings cron.php saves.
 *
 * GET history.php?from=GBP&days=7
 * Returns {currency, days, series: {Provider: [[unixSeconds, rate], ...]}, latest: {Provider: rate}, updatedAt}.
 * Readings are averaged per hour (7 days) or per 6 hours (30 days) to keep the payload small.
 */

declare(strict_types=1);

require __DIR__ . '/lib.php';

$from = strtoupper((string) ($_GET['from'] ?? ''));
if (!isset(CURRENCIES[$from])) {
    fail(400, 'Use from=GBP, from=USD or from=CAD.');
}
$days = (int) ($_GET['days'] ?? 7);
if (!in_array($days, [1, 7, 30], true)) {
    $days = 7;
}

$key = "history:$from:$days";
if (($hit = cache_get($key, 300)) !== null) {
    json_out($hit, 300);
}

$bucket = $days === 30 ? 21600 : ($days === 7 ? 3600 : 900);
$series = [];
$latest = null;
$latestRates = [];
try {
    $db = history_db();
    $stmt = $db->prepare(
        'SELECT provider, (ts / :b) * :b AS t, AVG(rate) AS rate, MAX(ts) AS last
           FROM readings
          WHERE currency = :c AND ts >= :since
          GROUP BY provider, t
          ORDER BY t'
    );
    $stmt->execute([':b' => $bucket, ':c' => $from, ':since' => time() - $days * 86400]);
    foreach ($stmt as $row) {
        $series[$row['provider']][] = [(int) $row['t'], round((float) $row['rate'], 2)];
        $latest = max($latest ?? 0, (int) $row['last']);
    }
    // Latest single reading per provider, unaveraged.
    $last = $db->prepare(
        'SELECT r.provider, r.rate FROM readings r
           JOIN (SELECT provider, MAX(ts) AS ts FROM readings WHERE currency = :c GROUP BY provider) m
             ON m.provider = r.provider AND m.ts = r.ts
          WHERE r.currency = :c'
    );
    $last->execute([':c' => $from]);
    foreach ($last as $row) {
        $latestRates[$row['provider']] = round((float) $row['rate'], 2);
    }
} catch (Throwable $e) {
    error_log('history.php: ' . $e->getMessage());
    fail(503, 'Rate history is not available right now.');
}

$body = (string) json_encode([
    'currency' => $from,
    'days' => $days,
    'series' => (object) $series,
    'latest' => (object) $latestRates,
    'updatedAt' => $latest ? gmdate('Y-m-d\TH:i:s\Z', $latest) : null,
], JSON_UNESCAPED_SLASHES);
cache_put($key, $body);
json_out($body, 300);

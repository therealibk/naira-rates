<?php
/**
 * Naira Rates API: live GBP/USD/CAD to NGN quotes from money transfer providers.
 *
 * GET rates.php?from=GBP&mode=send&amount=500
 *   mode=send    amount is what you send; ranked by naira received (most first)
 *   mode=receive amount is the naira the recipient should get; ranked by what you pay (least first)
 *
 * Responses are cached on disk for CACHE_TTL seconds so providers are not hit on every visit.
 */

declare(strict_types=1);

// Errors go to the server log, never into the JSON.
ini_set('display_errors', '0');

const CACHE_TTL = 120;
const HTTP_TIMEOUT = 8;
const CURRENCIES = ['GBP' => 'gb', 'USD' => 'us', 'CAD' => 'ca'];
const LIMITS = [
    'send' => ['min' => 10, 'max' => 10000, 'fallback' => 500],
    'receive' => ['min' => 10000, 'max' => 20000000, 'fallback' => 1000000],
];
// Providers listed under "not compared yet" whenever we have no rate for them.
// Sendwave is live when reachable, but blocks requests from hosting servers.
const WATCHED = [
    ['name' => 'Sendwave', 'url' => 'https://www.sendwave.com'],
    ['name' => 'LemFi', 'url' => 'https://lemfi.com'],
    ['name' => 'Remitly', 'url' => 'https://www.remitly.com'],
    ['name' => 'Monzo', 'url' => 'https://monzo.com'],
    ['name' => 'Revolut', 'url' => 'https://www.revolut.com'],
];

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
if (getenv('NAIRA_RATES_DEV')) {
    header('Access-Control-Allow-Origin: *');
}

function fail(int $status, string $message): never
{
    http_response_code($status);
    echo json_encode(['error' => $message]);
    exit;
}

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

/* ---------- Disk cache ---------- */

$cacheDir = __DIR__ . '/cache';
if (!is_dir($cacheDir)) {
    @mkdir($cacheDir, 0755, true);
}

function cache_get(string $key, int $ttl): ?string
{
    global $cacheDir;
    $file = "$cacheDir/" . sha1($key) . '.json';
    if (is_file($file) && time() - filemtime($file) < $ttl) {
        $data = file_get_contents($file);
        return $data === false ? null : $data;
    }
    return null;
}

function cache_put(string $key, string $value): void
{
    global $cacheDir;
    @file_put_contents("$cacheDir/" . sha1($key) . '.json', $value, LOCK_EX);
}

$responseKey = "result:$from:$mode:$amount";
if (($hit = cache_get($responseKey, CACHE_TTL)) !== null) {
    header('Cache-Control: public, max-age=60');
    echo $hit;
    exit;
}

/* ---------- Parallel HTTP ---------- */

/**
 * Fetches several URLs at once. Bodies of amount-independent sources are cached per corridor.
 *
 * @param array<string, array{url: string, headers?: string[], shared?: bool}> $requests
 * @return array<string, string|null> body per key, null on failure
 */
function fetch_all(array $requests): array
{
    $out = [];
    $mh = curl_multi_init();
    $handles = [];
    foreach ($requests as $key => $req) {
        if (!empty($req['shared']) && ($hit = cache_get('raw:' . $req['url'], CACHE_TTL)) !== null) {
            $out[$key] = $hit;
            continue;
        }
        $ch = curl_init($req['url']);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_TIMEOUT => HTTP_TIMEOUT,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_ENCODING => '',
            CURLOPT_HTTPHEADER => array_merge(['Accept: application/json, text/html'], $req['headers'] ?? []),
        ]);
        curl_multi_add_handle($mh, $ch);
        $handles[$key] = $ch;
    }
    do {
        $status = curl_multi_exec($mh, $running);
        if ($running) {
            curl_multi_select($mh, 1.0);
        }
    } while ($running && $status === CURLM_OK);

    foreach ($handles as $key => $ch) {
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $body = curl_multi_getcontent($ch);
        $ok = $code >= 200 && $code < 300 && is_string($body) && $body !== '';
        $out[$key] = $ok ? $body : null;
        if ($ok && !empty($requests[$key]['shared'])) {
            cache_put('raw:' . $requests[$key]['url'], $body);
        }
        curl_multi_remove_handle($mh, $ch);
    }
    curl_multi_close($mh);
    return $out;
}

$iso2 = CURRENCIES[$from];
$lemfiLocale = ['GBP' => 'en-gb', 'USD' => 'en-us', 'CAD' => 'en-ca'][$from];
$wiseParam = $mode === 'send' ? "sendAmount=$amount" : "recipientGetsAmount=$amount";
$swType = $mode === 'send' ? 'SEND' : 'RECEIVE';

$bodies = fetch_all([
    'wise' => ['url' => "https://api.wise.com/v4/comparisons/?sourceCurrency=$from&targetCurrency=NGN&$wiseParam"],
    'sendwave' => ['url' => "https://app.sendwave.com/v2/pricing-public?amountType=$swType&receiveCurrency=NGN&amount=$amount&sendCurrency=$from&sendCountryIso2=$iso2&receiveCountryIso2=ng"],
    'taptap' => [
        'url' => 'https://api.taptapsend.com/api/fxRates',
        'headers' => ['Appian-Version: web/2022-05-03.0', 'X-Device-Id: web', 'X-Device-Model: web'],
        'shared' => true,
    ],
    'pesa' => ['url' => 'https://backend-api.prod.pesapeer.com/v2/public/currency-pairs', 'shared' => true],
    'lemfi' => ['url' => "https://lemfi.com/$lemfiLocale/exchange-rate/" . strtolower($from) . '-to-ngn', 'shared' => true],
]);

$now = gmdate('Y-m-d\TH:i:s\Z');
$quotes = [];
$failed = [];
$midMarket = null;

/** Builds a quote from a rate and fee, deriving the other side of the transfer. */
function quote(string $provider, float $rate, ?float $fee, string $checkedAt, string $source, ?string $note = null): array
{
    global $mode, $amount;
    $f = $fee ?? 0.0;
    $q = [
        'provider' => $provider,
        'rate' => $rate,
        'fee' => $fee,
        'received' => $mode === 'send' ? max(0, $amount - $f) * $rate : (float) $amount,
        'pay' => $mode === 'send' ? (float) $amount : $amount / $rate + $f,
        'checkedAt' => $checkedAt,
        'source' => $source,
    ];
    if ($note !== null) {
        $q['note'] = $note;
    }
    return $q;
}

// Wise comparison feed: Wise, Western Union, Xoom and others.
$wise = json_decode((string) $bodies['wise'], true);
if (is_array($wise) && isset($wise['providers'])) {
    foreach ($wise['providers'] as $p) {
        $q = $p['quotes'][0] ?? null;
        if (!$q || empty($q['rate'])) {
            continue;
        }
        if (!empty($q['isConsideredMidMarketRate'])) {
            $midMarket = (float) $q['rate'];
        }
        $item = quote($p['name'], (float) $q['rate'], (float) $q['fee'], (string) $q['dateCollected'], 'Wise comparison');
        // Prefer Wise's own totals where it gives them.
        if ($mode === 'send' && isset($q['receivedAmount'])) {
            $item['received'] = (float) $q['receivedAmount'];
        }
        if ($mode === 'receive' && isset($q['sendAmount'])) {
            $item['pay'] = (float) $q['sendAmount'];
        }
        $quotes[] = $item;
    }
} else {
    $failed[] = 'Wise, Western Union and Xoom';
}

// Sendwave: standard rate, not the new-customer promo.
$sw = json_decode((string) $bodies['sendwave'], true);
if (is_array($sw) && !empty($sw['baseExchangeRate'])) {
    $rate = (float) $sw['baseExchangeRate'];
    $effective = (float) ($sw['effectiveExchangeRate'] ?? 0);
    $note = (!empty($sw['campaignsApplied']) && $effective > $rate)
        ? 'New customers get ₦' . number_format($effective, 2) . ' on their first transfer'
        : null;
    $quotes[] = quote('Sendwave', $rate, (float) $sw['baseFeeAmount'], $now, 'Sendwave', $note);
} else {
    $failed[] = 'Sendwave';
}

// Taptap Send public FX table.
$tt = json_decode((string) $bodies['taptap'], true);
$ttRate = 0.0;
foreach (($tt['availableCountries'] ?? []) as $c) {
    if (($c['isoCountryCode'] ?? '') === strtoupper($iso2) && ($c['currency'] ?? '') === $from) {
        foreach ($c['corridors'] as $corridor) {
            if ($corridor['isoCountryCode'] === 'NG' && $corridor['currency'] === 'NGN') {
                $ttRate = (float) $corridor['fxRate'];
            }
        }
    }
}
if ($ttRate > 0) {
    $quotes[] = quote('Taptap Send', $ttRate, null, $now, 'Taptap Send');
} else {
    $failed[] = 'Taptap Send';
}

// Pesa public currency pairs.
$pesa = json_decode((string) $bodies['pesa'], true);
$pesaRate = 0.0;
foreach ((is_array($pesa) ? $pesa : []) as $pair) {
    if (($pair['from_currency_code'] ?? '') === $from && ($pair['to_currency_code'] ?? '') === 'NGN' && empty($pair['inverse'])) {
        $pesaRate = (float) $pair['pesapeer_rate'];
    }
}
if ($pesaRate > 0) {
    $quotes[] = quote('Pesa', $pesaRate, null, $now, 'Pesa');
} else {
    $failed[] = 'Pesa';
}

// LemFi: schema.org ExchangeRateSpecification on its public rate page; fee shown as 0.00.
$lemfiRate = 0.0;
if (preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', (string) $bodies['lemfi'], $m)) {
    foreach ($m[1] as $block) {
        $spec = json_decode($block, true)['mainEntity'] ?? null;
        if (
            is_array($spec) && ($spec['@type'] ?? '') === 'ExchangeRateSpecification'
            && ($spec['currency'] ?? '') === $from
            && ($spec['currentExchangeRate']['priceCurrency'] ?? '') === 'NGN'
        ) {
            $lemfiRate = (float) $spec['currentExchangeRate']['price'];
            break;
        }
    }
}
if ($lemfiRate > 0) {
    $quotes[] = quote('LemFi', $lemfiRate, 0.0, $now, 'LemFi');
} else {
    $failed[] = 'LemFi';
}

// Hand-entered rates (manual-rates.json); a live rate wins for the same provider.
$live = array_column($quotes, 'provider');
$manual = json_decode((string) @file_get_contents(__DIR__ . '/manual-rates.json'), true);
foreach (($manual['rates'] ?? []) as $r) {
    if (($r['currency'] ?? '') !== $from || empty($r['rate']) || in_array($r['provider'], $live, true)) {
        continue;
    }
    $quotes[] = quote(
        (string) $r['provider'],
        (float) $r['rate'],
        isset($r['fee']) ? (float) $r['fee'] : null,
        (string) $r['updatedAt'],
        'Entered by hand',
        $r['note'] ?? 'Rate copied by hand from their website'
    );
}

// Mid-market fallback when the Wise feed is down.
if ($midMarket === null) {
    $er = fetch_all(['er' => ['url' => "https://open.er-api.com/v6/latest/$from", 'shared' => true]]);
    $erData = json_decode((string) $er['er'], true);
    if (($erData['result'] ?? '') === 'success' && isset($erData['rates']['NGN'])) {
        $midMarket = (float) $erData['rates']['NGN'];
    }
}

// One row per provider, best quote kept; then rank.
$better = fn(array $a, array $b): bool => $mode === 'send' ? $a['received'] > $b['received'] : $a['pay'] < $b['pay'];
$best = [];
foreach ($quotes as $q) {
    if (!isset($best[$q['provider']]) || $better($q, $best[$q['provider']])) {
        $best[$q['provider']] = $q;
    }
}
$ranked = array_values($best);
usort($ranked, fn($a, $b) => $mode === 'send' ? $b['received'] <=> $a['received'] : $a['pay'] <=> $b['pay']);

// A watched provider without a rate is shown as "not compared yet", not as an outage.
$failed = array_values(array_diff($failed, array_column(WATCHED, 'name')));

$result = json_encode([
    'currency' => $from,
    'mode' => $mode,
    'amount' => $amount,
    'midMarket' => $midMarket,
    'quotes' => $ranked,
    'failed' => $failed,
    'missing' => array_values(array_filter(WATCHED, fn($w) => !isset($best[$w['name']]))),
    'fetchedAt' => $now,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

// Only cache a useful answer, so one bad upstream minute isn't pinned for two.
if ($ranked) {
    cache_put($responseKey, $result);
}

// Occasionally clear out cache files older than an hour.
if (random_int(1, 50) === 1) {
    foreach (glob("$cacheDir/*.json") ?: [] as $f) {
        if (time() - filemtime($f) > 3600) {
            @unlink($f);
        }
    }
}

header('Cache-Control: public, max-age=60');
echo $result;

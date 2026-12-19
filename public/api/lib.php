<?php
/**
 * Shared code for the Naira Rates API: provider fetching, ranking, disk cache and rate history.
 * Used by rates.php (live quotes), history.php (chart data) and cron.php (scheduled readings).
 */

declare(strict_types=1);

header_remove('X-Powered-By');

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

// Errors go to the server log, never into the JSON.
ini_set('display_errors', '0');

const CACHE_TTL = 120;
const HTTP_TIMEOUT = 8;
const CURRENCIES = ['GBP' => 'gb', 'USD' => 'us', 'CAD' => 'ca'];
const LIMITS = [
    'send' => ['min' => 10, 'max' => 10000, 'fallback' => 500],
    'receive' => ['min' => 10000, 'max' => 20000000, 'fallback' => 1000000],
];
/** Limits for transfers out of Nigeria: "send" is naira, "receive" is the foreign currency. */
const LIMITS_OUT = [
    'send' => ['min' => 10000, 'max' => 20000000, 'fallback' => 500000],
    'receive' => ['min' => 10, 'max' => 10000, 'fallback' => 250],
];
/** Watched for transfers out of Nigeria: they send this way but publish no readable rate. */
const WATCHED_OUT = [
    ['name' => 'Afriex', 'url' => 'https://www.afriex.com'],
];
/** Mid-market is stored in history under this name. */
const MID_MARKET = 'Mid-market';
/** History readings older than this are deleted. */
const HISTORY_KEEP_DAYS = 180;

// Listed under "not compared yet" whenever there is no live rate for them.
// Sendwave is used when it answers, but it blocks requests from hosting servers.
const WATCHED = [
    ['name' => 'Sendwave', 'url' => 'https://www.sendwave.com'],
    ['name' => 'VeloRemit', 'url' => 'https://www.veloremit.com'],
    ['name' => 'LemFi', 'url' => 'https://lemfi.com'],
    ['name' => 'Remitly', 'url' => 'https://www.remitly.com'],
    ['name' => 'WorldRemit', 'url' => 'https://www.worldremit.com'],
    ['name' => 'Monzo', 'url' => 'https://monzo.com'],
    ['name' => 'Revolut', 'url' => 'https://www.revolut.com'],
];

function data_dir(): string
{
    $dir = __DIR__ . '/data';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir;
}

function cache_dir(): string
{
    $dir = __DIR__ . '/cache';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return $dir;
}

function cache_get(string $key, int $ttl): ?string
{
    $file = cache_dir() . '/' . sha1($key) . '.json';
    if (is_file($file) && time() - filemtime($file) < $ttl) {
        $data = file_get_contents($file);
        return $data === false ? null : $data;
    }
    return null;
}

function cache_put(string $key, string $value): void
{
    @file_put_contents(cache_dir() . '/' . sha1($key) . '.json', $value, LOCK_EX);
}

function cache_prune(): void
{
    foreach (glob(cache_dir() . '/*.json') ?: [] as $f) {
        if (time() - filemtime($f) > 3600) {
            @unlink($f);
        }
    }
}

function json_out(string $body, int $maxAge = 60): never
{
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header("Cache-Control: public, max-age=$maxAge");
    if (getenv('NAIRA_RATES_DEV')) {
        header('Access-Control-Allow-Origin: *');
    }
    echo $body;
    exit;
}

function fail(int $status, string $message): never
{
    http_response_code($status);
    json_out((string) json_encode(['error' => $message]), 0);
}

/**
 * Fetches several URLs at once. Bodies of amount-independent sources are cached per URL.
 *
 * @param array<string, array{url: string, headers?: string[], shared?: bool, post?: string}> $requests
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
            // An honest name for this site; some APIs (BOSS Money) refuse requests without one.
            CURLOPT_USERAGENT => 'NairaRates/1.0',
            CURLOPT_HTTPHEADER => array_merge(['Accept: application/json, text/html'], $req['headers'] ?? []),
        ]);
        if (isset($req['post'])) {
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_POSTFIELDS, $req['post']);
        }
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

const PRUNE_URL = 'https://api.prunepayments.net/api/v1/pr/app/currency/rates/log/latest';

/**
 * Prune's public rate list. Pairs are "FROM/TO"; for any pair with NGN, price is naira per unit of the other currency.
 * Prune shows a charge of 0.00 on its calculator.
 */
function prune_rate(?string $body, string $pair): float
{
    $data = json_decode((string) $body, true);
    foreach ((is_array($data) ? ($data['rate'] ?? []) : []) as $r) {
        if (($r['pair'] ?? '') === $pair && (float) ($r['price'] ?? 0) > 0) {
            return (float) $r['price'];
        }
    }
    return 0.0;
}

const CELA_URL = 'https://app.celaremit.com/transactions/public/rates/';
const YOLAT_URL = 'https://api.yolat.com/api/Rate';
const CADREMIT_URL = 'https://rates.icekidex.workers.dev/';
const PAYSTRO_URL = 'https://www.paystro.com/api/paystro/currency/convert';

/** Cela Remit's public rate list: [{source_currency, destination_currency, rate}], rate in destination per source. */
function cela_rate(?string $body, string $src, string $dst): float
{
    $data = json_decode((string) $body, true);
    foreach ((is_array($data) ? $data : []) as $r) {
        if (($r['source_currency'] ?? '') === $src && ($r['destination_currency'] ?? '') === $dst) {
            return (float) ($r['rate'] ?? 0);
        }
    }
    return 0.0;
}

/** Yolat's public rate list. Returns naira per unit of the foreign currency for live bank-transfer rates. */
function yolat_rate(?string $body, string $send, string $receive): float
{
    $data = json_decode((string) $body, true);
    foreach ((is_array($data) ? ($data['data'] ?? []) : []) as $r) {
        if (($r['sendCode'] ?? '') === $send && ($r['receiveCode'] ?? '') === $receive
            && ($r['rateStatus'] ?? '') === 'IsLive' && ($r['paymentMethod'] ?? '') === 'IsBankTransfer'
            && (float) ($r['fees'] ?? 1) == 0.0 && (float) ($r['amount'] ?? 0) > 0) {
            $a = (float) $r['amount'];
            return $send === 'NGN' ? 1 / $a : $a;
        }
    }
    return 0.0;
}

/** CadRemit's rate board: rates[X][NGN].buy is the naira paid per unit of X sent. */
function cadremit_rate(?string $body, string $from): float
{
    $data = json_decode((string) $body, true);
    $r = $data['data']['rates'][$from]['NGN'] ?? null;
    return is_array($r) ? (float) ($r['buy'] ?? 0) : 0.0;
}

/** Paystro's converter answer: {data: {rate, fees}}. Returns the rate when the fee is zero. */
function paystro_rate(?string $body): float
{
    $data = json_decode((string) $body, true);
    $d = is_array($data) ? ($data['data'] ?? null) : null;
    if (!is_array($d) || (float) ($d['fees'] ?? 1) != 0.0) {
        return 0.0;
    }
    return (float) ($d['rate'] ?? 0);
}

function paystro_request(string $from, string $to, int $amount): array
{
    return [
        'url' => PAYSTRO_URL,
        'headers' => ['Content-Type: application/json'],
        'post' => (string) json_encode(['from' => $from, 'to' => $to, 'amount' => $amount]),
    ];
}

/** Builds a quote from a rate and fee, deriving the other side of the transfer. */
function make_quote(string $mode, int $amount, string $provider, float $rate, ?float $fee, string $checkedAt, string $source, ?string $note = null): array
{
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

/**
 * Fetches every provider for one corridor and returns the ranked result.
 *
 * @return array{currency: string, mode: string, amount: int, midMarket: ?float, quotes: array, failed: array, missing: array, fetchedAt: string}
 */
function collect_rates(string $from, string $mode, int $amount): array
{
    $iso2 = CURRENCIES[$from];
    $lemfiLocale = ['GBP' => 'en-gb', 'USD' => 'en-us', 'CAD' => 'en-ca'][$from];
    $wiseParam = $mode === 'send' ? "sendAmount=$amount" : "recipientGetsAmount=$amount";
    $swType = $mode === 'send' ? 'SEND' : 'RECEIVE';
    // OAPay runs one rate feed per sending country; it has no Canada feed.
    $oapayHost = ['GBP' => 'uk-api.oapay.co', 'USD' => 'us-api.oapay.co'][$from] ?? null;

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
        'nala' => ['url' => 'https://partners-api.prod.nala-api.com/v1/fx/rates', 'shared' => true],
        // Xe's public quote endpoint, as its own send-money pages use it. Quotes depend on the amount.
        'xe' => [
            'url' => 'https://launchpad-api.xe.com/v2/quotes',
            'headers' => ['Content-Type: application/json'],
            'post' => (string) json_encode([
                'sellCcy' => $from,
                'buyCcy' => 'NGN',
                'userCountry' => strtoupper($iso2),
                'amount' => $amount,
                'fixedCcy' => $mode === 'send' ? $from : 'NGN',
                'countryTo' => 'NG',
            ]),
        ],
    ] + ($from === 'GBP' ? ['prune' => ['url' => PRUNE_URL, 'shared' => true]] : [])
      + ($from === 'GBP' ? ['sendova' => ['url' => 'https://sendova.co.uk/api/v1/web/rates?fromCurrency=GBP&toCurrency=NGN&amount=1', 'shared' => true]] : [])
      + ($from === 'GBP' ? ['cela' => ['url' => CELA_URL, 'shared' => true]] : [])
      + ($from !== 'USD' ? ['paystro' => paystro_request($from, 'NGN', 100)] : [])
      + ['yolat' => ['url' => YOLAT_URL, 'shared' => true]]
      + ($from !== 'GBP' ? ['cadremit' => ['url' => CADREMIT_URL, 'shared' => true]] : [])
      + ($from === 'USD' ? ['boss' => ['url' => 'https://api.idtm.io/money-transfer/public/fxsellrates/US/USD/NG/NGN', 'shared' => true]] : []) + ($oapayHost ? ['oapay' => ['url' => "https://$oapayHost/api/v1.0/transactions/get_exchange_rates/", 'shared' => true]] : []));

    $now = gmdate('Y-m-d\TH:i:s\Z');
    $quotes = [];
    $failed = [];
    $midMarket = null;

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
            $item = make_quote($mode, $amount, $p['name'], (float) $q['rate'], (float) $q['fee'], (string) $q['dateCollected'], 'Wise comparison');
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
        $quotes[] = make_quote($mode, $amount, 'Sendwave', $rate, (float) $sw['baseFeeAmount'], $now, 'Sendwave', $note);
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
        $quotes[] = make_quote($mode, $amount, 'Taptap Send', $ttRate, null, $now, 'Taptap Send');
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
        $quotes[] = make_quote($mode, $amount, 'Pesa', $pesaRate, null, $now, 'Pesa');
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
        $quotes[] = make_quote($mode, $amount, 'LemFi', $lemfiRate, 0.0, $now, 'LemFi');
    } else {
        $failed[] = 'LemFi';
    }

    // NALA's public FX feed. It also lists rates NALA collects for other providers; only NALA's own are used.
    // No fee is published there, so it shows as "No fee listed" like Pesa and Taptap Send.
    $nala = json_decode((string) $bodies['nala'], true);
    $nalaRate = 0.0;
    $nalaAt = $now;
    // Remitly and WorldRemit block automated requests, but NALA's feed carries the rates it collects
    // for them. Used with a label, and only while NALA's reading is under two days old.
    $viaNala = ['Remitly' => null, 'WorldRemit' => null];
    foreach ((is_array($nala) ? ($nala['data'] ?? []) : []) as $r) {
        if (($r['source_currency'] ?? '') !== $from || ($r['destination_currency'] ?? '') !== 'NGN') {
            continue;
        }
        $name = (string) ($r['provider_name'] ?? '');
        if ($name === 'NALA') {
            $nalaRate = (float) $r['rate'];
            $nalaAt = (string) ($r['created_at'] ?? $now);
        } elseif (array_key_exists($name, $viaNala)) {
            $at = strtotime((string) ($r['created_at'] ?? ''));
            if ($at && time() - $at < 2 * 86400 && (float) $r['rate'] > 0) {
                $viaNala[$name] = ['rate' => (float) $r['rate'], 'at' => gmdate('Y-m-d\TH:i:s\Z', $at)];
            }
        }
    }
    foreach ($viaNala as $name => $v) {
        if ($v) {
            $quotes[] = make_quote($mode, $amount, $name, $v['rate'], null, $v['at'], 'NALA', 'Rate via NALA; fee not included');
        }
    }
    if ($nalaRate > 0) {
        $quotes[] = make_quote($mode, $amount, 'NALA', $nalaRate, null, $nalaAt, 'NALA');
    } elseif ($from !== 'CAD') {
        $failed[] = 'NALA';
    }

    // OAPay public exchange rates; its site says transfers carry no charges.
    if ($oapayHost) {
        $oa = json_decode((string) ($bodies['oapay'] ?? ''), true);
        $oaRate = 0.0;
        foreach ((is_array($oa) ? ($oa['results'] ?? []) : []) as $r) {
            if (($r['source_currency'] ?? '') === $from && ($r['destination_currency'] ?? '') === 'NGN') {
                $oaRate = (float) $r['sell_rate'];
            }
        }
        if ($oaRate > 0) {
            $quotes[] = make_quote($mode, $amount, 'OAPay', $oaRate, 0.0, $now, 'OAPay');
        } else {
            $failed[] = 'OAPay';
        }
    }

    // Xe: bank-account payout, cheapest enabled way to pay. Its fee is added to what you pay.
    $xe = json_decode((string) $bodies['xe'], true);
    $xeBest = null;
    foreach (($xe['quote']['individualQuotes'] ?? []) as $q) {
        if (($q['deliveryMethod'] ?? '') !== 'BankAccount' || empty($q['isEnabled']) || empty($q['rate'])) {
            continue;
        }
        $fee = (float) str_replace(',', '', (string) ($q['totalFees'] ?? '0'));
        if ($xeBest === null || $fee < $xeBest['fee'] || ($fee === $xeBest['fee'] && $q['rate'] > $xeBest['rate'])) {
            $xeBest = ['rate' => (float) $q['rate'], 'fee' => $fee];
        }
    }
    if ($xeBest) {
        $quotes[] = make_quote($mode, $amount, 'Xe', $xeBest['rate'], $xeBest['fee'], $now, 'Xe');
    } else {
        $failed[] = 'Xe';
    }

    // BOSS Money (US only): standard rate; the higher first-transfer rate is not used. No fee is published.
    if (isset($bodies['boss'])) {
        $boss = json_decode((string) $bodies['boss'], true);
        $bossRate = (float) ($boss['base_sell_rate'] ?? 0);
        if ($bossRate > 0) {
            $quotes[] = make_quote($mode, $amount, 'BOSS Money', $bossRate, null, $now, 'BOSS Money');
        } else {
            $failed[] = 'BOSS Money';
        }
    }

    // Prune (UK to Nigeria only in this direction).
    if ($from === 'GBP') {
        $pr = prune_rate($bodies['prune'] ?? null, 'GBP/NGN');
        if ($pr > 0) {
            $quotes[] = make_quote($mode, $amount, 'Prune', $pr, 0.0, $now, 'Prune');
        } else {
            $failed[] = 'Prune';
        }
    }

    // SendOva (UK only): the rate its home page shows; it advertises zero fees.
    if ($from === 'GBP') {
        $sv = json_decode((string) ($bodies['sendova'] ?? ''), true);
        $svRate = (float) ($sv['data']['rate'] ?? 0);
        if (!empty($sv['success']) && $svRate > 0) {
            $quotes[] = make_quote($mode, $amount, 'SendOva', $svRate, 0.0, $now, 'SendOva');
        } else {
            $failed[] = 'SendOva';
        }
    }

    // Cela Remit (UK only), Paystro (UK and Canada), Yolat (all three), CadRemit (Canada and US):
    // public rate feeds, each with no transfer fee.
    $zeroFee = [
        'Cela Remit' => $from === 'GBP' ? cela_rate($bodies['cela'] ?? null, 'GBP', 'NGN') : null,
        'Paystro' => $from !== 'USD' ? paystro_rate($bodies['paystro'] ?? null) : null,
        'Yolat' => yolat_rate($bodies['yolat'] ?? null, $from, 'NGN'),
        'CadRemit' => $from !== 'GBP' ? cadremit_rate($bodies['cadremit'] ?? null, $from) : null,
    ];
    foreach ($zeroFee as $name => $r) {
        if ($r === null) {
            continue;
        }
        if ($r > 0) {
            $quotes[] = make_quote($mode, $amount, $name, $r, 0.0, $now, $name);
        } else {
            $failed[] = $name;
        }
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

    return [
        'direction' => 'in',
        'currency' => $from,
        'mode' => $mode,
        'amount' => $amount,
        'midMarket' => $midMarket,
        'quotes' => $ranked,
        'failed' => $failed,
        'missing' => array_values(array_filter(WATCHED, fn($w) => !isset($best[$w['name']]))),
        'fetchedAt' => $now,
    ];
}

function result_cache_key(string $from, string $mode, int $amount, string $dir = 'in'): string
{
    return $dir === 'in' ? "result:$from:$mode:$amount" : "result:$dir:$from:$mode:$amount";
}

/**
 * Prices one transfer out of Nigeria. $rate is naira per unit of the foreign currency.
 * $rule is a fee taken from the payout in the foreign currency: max(min, pct * amount + fixed).
 * "send": $amount is naira paid in. "receive": $amount is the foreign currency that should arrive.
 */
function make_quote_out(string $mode, int $amount, string $provider, float $rate, ?array $rule, string $checkedAt, string $source): array
{
    $feeOf = fn(float $gross): float => $rule ? max($rule['min'], $rule['pct'] * $gross + $rule['fixed']) : 0.0;
    if ($mode === 'send') {
        $gross = $amount / $rate;
        $fee = $feeOf($gross);
        $received = max(0.0, $gross - $fee);
        $pay = (float) $amount;
    } else {
        $gross = (float) $amount;
        if ($rule) {
            $gross = ($amount + $rule['fixed']) / (1 - $rule['pct']);
            if ($rule['pct'] * $gross + $rule['fixed'] < $rule['min']) {
                $gross = $amount + $rule['min'];
            }
        }
        $fee = $gross - $amount;
        $received = (float) $amount;
        $pay = $gross * $rate;
    }
    $q = [
        'provider' => $provider,
        'rate' => $rate,
        'fee' => $rule ? round($fee, 2) : null,
        'received' => $received,
        'pay' => $pay,
        'checkedAt' => $checkedAt,
        'source' => $source,
    ];
    if ($rule) {
        $q['feeRule'] = $rule;
    }
    return $q;
}

/**
 * Transfers out of Nigeria: naira to GBP, USD or CAD. Same result shape as collect_rates(),
 * with "currency" naming the foreign currency and "direction" set to "out".
 */
function collect_rates_out(string $to, string $mode, int $amount): array
{
    $eversendSlug = ['GBP' => 'nigeria-to-uk', 'USD' => 'nigeria-to-us'][$to] ?? null;
    $requests = [
        'pesa' => ['url' => 'https://backend-api.prod.pesapeer.com/v2/public/currency-pairs', 'shared' => true],
        // Wise's comparison feed carries the mid-market rate for the same pair; used for the "vs mid-market" figures.
        'wise' => ['url' => "https://api.wise.com/v4/comparisons/?sourceCurrency=$to&targetCurrency=NGN&sendAmount=1000", 'shared' => true],
        'er' => ['url' => "https://open.er-api.com/v6/latest/$to", 'shared' => true],
        'prune' => ['url' => PRUNE_URL, 'shared' => true],
    ];
    $requests['yolat'] = ['url' => YOLAT_URL, 'shared' => true];
    if ($to === 'GBP') {
        $requests['cela'] = ['url' => CELA_URL, 'shared' => true];
        $requests['paystro'] = paystro_request('NGN', 'GBP', 100000);
    }
    if ($eversendSlug) {
        $requests['eversend'] = ['url' => "https://eversend.co/send/$eversendSlug", 'shared' => true];
    }
    $bodies = fetch_all($requests);

    $now = gmdate('Y-m-d\TH:i:s\Z');
    $quotes = [];
    $failed = [];

    // Pesa: the NGN-to-X pair is quoted as X per naira.
    $pesa = json_decode((string) $bodies['pesa'], true);
    $pesaRate = 0.0;
    foreach ((is_array($pesa) ? $pesa : []) as $pair) {
        if (($pair['from_currency_code'] ?? '') === 'NGN' && ($pair['to_currency_code'] ?? '') === $to && ($pair['status'] ?? '') === 'ACTIVE') {
            $r = (float) $pair['pesapeer_rate'];
            $pesaRate = $r > 0 ? ($r < 1 ? 1 / $r : $r) : 0.0;
        }
    }
    if ($pesaRate > 0) {
        $quotes[] = make_quote_out($mode, $amount, 'Pesa', $pesaRate, null, $now, 'Pesa');
    } else {
        $failed[] = 'Pesa';
    }

    // Eversend: schema.org ExchangeRateSpecification (X per naira) plus the fee printed on the page.
    if ($eversendSlug) {
        $html = (string) $bodies['eversend'];
        $evRate = 0.0;
        if (preg_match_all('#<script type="application/ld\+json">(.*?)</script>#s', $html, $m)) {
            foreach ($m[1] as $block) {
                $json = json_decode($block, true);
                foreach ([$json, $json['mainEntity'] ?? null] as $spec) {
                    if (
                        is_array($spec) && ($spec['@type'] ?? '') === 'ExchangeRateSpecification'
                        && ($spec['currency'] ?? '') === 'NGN'
                        && ($spec['currentExchangeRate']['priceCurrency'] ?? '') === $to
                    ) {
                        $evRate = (float) $spec['currentExchangeRate']['price'];
                        break 2;
                    }
                }
            }
        }
        $rule = null;
        if (preg_match('#fee(?:<!-- -->)?\s*<strong[^>]*>([0-9.]+)% \+ [^0-9<]*([0-9.]+) \(min [^0-9<]*([0-9.]+)\)</strong>#', $html, $f)) {
            $rule = ['pct' => (float) $f[1] / 100, 'fixed' => (float) $f[2], 'min' => (float) $f[3]];
        }
        if ($evRate > 0 && $rule) {
            $quotes[] = make_quote_out($mode, $amount, 'Eversend', 1 / $evRate, $rule, $now, 'Eversend');
        } else {
            $failed[] = 'Eversend';
        }
    }

    // Prune: NGN/GBP and NGN/USD, priced as naira per unit; no Canada.
    if ($to !== 'CAD') {
        $pr = prune_rate($bodies['prune'] ?? null, "NGN/$to");
        if ($pr > 0) {
            $quotes[] = make_quote_out($mode, $amount, 'Prune', $pr, ['pct' => 0.0, 'fixed' => 0.0, 'min' => 0.0], $now, 'Prune');
        } else {
            $failed[] = 'Prune';
        }
    }

    // Cela Remit and Paystro (UK only) and Yolat (all three): X per naira, inverted; no transfer fee.
    $noFee = ['pct' => 0.0, 'fixed' => 0.0, 'min' => 0.0];
    $outFeeds = ['Yolat' => yolat_rate($bodies['yolat'] ?? null, 'NGN', $to)];
    if ($to === 'GBP') {
        $c = cela_rate($bodies['cela'] ?? null, 'NGN', 'GBP');
        $p = paystro_rate($bodies['paystro'] ?? null);
        $outFeeds['Cela Remit'] = $c > 0 ? 1 / $c : 0.0;
        $outFeeds['Paystro'] = $p > 0 ? 1 / $p : 0.0;
    }
    foreach ($outFeeds as $name => $r) {
        if ($r > 0) {
            $quotes[] = make_quote_out($mode, $amount, $name, $r, $noFee, $now, $name);
        } else {
            $failed[] = $name;
        }
    }

    $midMarket = null;
    $wise = json_decode((string) $bodies['wise'], true);
    foreach ((is_array($wise) ? ($wise['providers'] ?? []) : []) as $p) {
        $q = $p['quotes'][0] ?? null;
        if ($q && !empty($q['isConsideredMidMarketRate']) && !empty($q['rate'])) {
            $midMarket = (float) $q['rate'];
            break;
        }
    }
    if ($midMarket === null) {
        $erData = json_decode((string) $bodies['er'], true);
        if (($erData['result'] ?? '') === 'success' && isset($erData['rates']['NGN'])) {
            $midMarket = (float) $erData['rates']['NGN'];
        }
    }

    usort($quotes, fn($a, $b) => $mode === 'send' ? $b['received'] <=> $a['received'] : $a['pay'] <=> $b['pay']);

    return [
        'direction' => 'out',
        'currency' => $to,
        'mode' => $mode,
        'amount' => $amount,
        'midMarket' => $midMarket,
        'quotes' => $quotes,
        'failed' => $failed,
        'missing' => WATCHED_OUT,
        'fetchedAt' => $now,
    ];
}

/* ---------- Rate history (SQLite, outside the cache) ---------- */

function history_db(): PDO
{
    $db = new PDO('sqlite:' . data_dir() . '/history.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->exec('PRAGMA journal_mode = WAL');
    $db->exec('PRAGMA busy_timeout = 5000');
    $db->exec(
        'CREATE TABLE IF NOT EXISTS readings (
            ts INTEGER NOT NULL,
            currency TEXT NOT NULL,
            provider TEXT NOT NULL,
            rate REAL NOT NULL,
            fee REAL,
            PRIMARY KEY (ts, currency, provider)
        )'
    );
    return $db;
}

/** Stores one reading per live provider (and the mid-market rate) for a corridor. */
function record_history(PDO $db, int $ts, array $result): int
{
    $stmt = $db->prepare('INSERT OR REPLACE INTO readings (ts, currency, provider, rate, fee) VALUES (?, ?, ?, ?, ?)');
    $n = 0;
    $db->beginTransaction();
    foreach ($result['quotes'] as $q) {
        $stmt->execute([$ts, $result['currency'], $q['provider'], $q['rate'], $q['fee']]);
        $n++;
    }
    if ($result['midMarket']) {
        $stmt->execute([$ts, $result['currency'], MID_MARKET, $result['midMarket'], null]);
        $n++;
    }
    $db->commit();
    return $n;
}

function prune_history(PDO $db): void
{
    $db->prepare('DELETE FROM readings WHERE ts < ?')->execute([time() - HISTORY_KEEP_DAYS * 86400]);
}

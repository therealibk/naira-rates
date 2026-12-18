# Naira Rates

Live comparison of money transfer rates from the UK (GBP), US (USD) and Canada (CAD) to Nigeria (NGN), ranked by how much naira the recipient gets.

## How it runs

A static Next.js export (`out/`) plus a small PHP API in `public/api/`, so it runs on Hostinger shared hosting (PHP 8.3 with SQLite, no Node).

- `api/rates.php?from=GBP&mode=send&amount=500` fetches every provider in parallel and caches the answer for 2 minutes in `api/cache/`.
- `api/cron.php` runs every 15 minutes from cron. It saves one reading per provider and currency to `api/data/history.sqlite` (kept 180 days) and refreshes the cached default view.
- `api/history.php?from=GBP&days=7` serves that history (1, 7 or 30 days) for the chart.
- `api/lib.php` holds the shared code. It, `cron.php` and `api/data/` are blocked from the web.
- The page (`src/components/RateBoard.tsx`, `RateHistory.tsx`) calls the API on load, when the amount or corridor changes, and every 60 seconds.

## Develop

```bash
npm install
npm run dev:api                                        # PHP endpoint on 127.0.0.1:8017
NEXT_PUBLIC_API_BASE=http://127.0.0.1:8017/ npm run dev  # the page, in a second terminal
```

## Deploy to Hostinger

Add the domain in hPanel first, then:

```bash
npm run build
npm run deploy -- yourdomain.com
```

Then add the cron job in hPanel → Advanced → Cron Jobs, every 15 minutes (`*/15 * * * *`):

```
/usr/bin/php /home/<user>/domains/yourdomain.com/public_html/api/cron.php
```

The script reads the server login from `.deploy.env` (gitignored; see the top of `scripts/deploy.sh`), backs up the folder to `~/backups/naira-rates-<time>` on the server, and refuses to deploy into a folder holding WordPress or another site.

## Sources

| Provider | Source | Notes |
|---|---|---|
| Wise, Western Union, Xoom (+ others Wise lists) | `api.wise.com/v4/comparisons` | Non-Wise quotes can be hours or days old; each row shows its age |
| Sendwave | `app.sendwave.com/v2/pricing-public` | Uses the standard rate; new-customer promos are shown as a note |
| Taptap Send | `api.taptapsend.com/api/fxRates` | Rate only; no fee published |
| Pesa | `backend-api.prod.pesapeer.com/v2/public/currency-pairs` | Rate only; no fee published |
| LemFi | schema.org `ExchangeRateSpecification` on `lemfi.com/<locale>/exchange-rate/<cur>-to-ngn` | Fee shown as 0.00 |
| Mid-market fallback | `open.er-api.com` | Used only when the Wise feed fails |

These are unofficial public endpoints and can change without notice.

## Not compared

Every rate on the page is read automatically; nothing is entered by hand. Providers without a readable rate are listed under the table as "not compared yet": Remitly (blocks automated requests), Monzo (rates only in its app) and Revolut (naira isn't one of its exchange currencies). Sendwave and LemFi join that list whenever they don't answer; Sendwave blocks requests from hosting servers, so on Hostinger it usually sits there.

## Both directions

`mode=send` ranks by naira received for a fixed amount sent. `mode=receive` takes the naira amount the recipient should get and ranks by what you pay, fee included.

## Photo

The hands-and-phone photo is by Olumide Bamgbelu, from Unsplash (https://unsplash.com/photos/Ciba8rvHYng), used under the Unsplash licence.

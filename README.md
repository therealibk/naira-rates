# Naira Rates

Live comparison of money transfer rates from the UK (GBP), US (USD) and Canada (CAD) to Nigeria (NGN), ranked by how much naira the recipient gets.

## How it runs

A static Next.js export (`out/`) plus one PHP endpoint, `public/api/rates.php`, so it runs on Hostinger shared hosting (PHP, no Node).

- `api/rates.php?from=GBP&mode=send&amount=500` fetches every provider in parallel and caches the answer for 2 minutes in `api/cache/`.
- The page (`src/components/RateBoard.tsx`) calls it on load, when the amount or corridor changes, and every 60 seconds.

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

## Hand-entered rates

Remitly blocks automated requests and Monzo shows rates only in its app, so Remitly's rates are entered by hand in `public/api/manual-rates.json` (edit, then redeploy or upload that one file). Each entry joins the ranking with its own "checked" time. Revolut is listed but not compared: naira is not one of its exchange currencies. Providers without a rate are listed under the table as "not compared yet".

## Both directions

`mode=send` ranks by naira received for a fixed amount sent. `mode=receive` takes the naira amount the recipient should get and ranks by what you pay, fee included.

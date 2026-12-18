# Naira Rates

Live comparison of money transfer rates from the UK (GBP), US (USD) and Canada (CAD) to Nigeria (NGN), ranked by how much naira the recipient gets.

## Run

```bash
npm install
npm run dev
```

## How it works

- `src/lib/rates.ts` fetches each provider in parallel and caches the result for about 2 minutes (`'use cache'` + `cacheLife`).
- `GET /api/rates?from=GBP&mode=send&amount=500` returns the ranked quotes; the page polls it every 60 seconds.
- `src/components/RateBoard.tsx` is the calculator and ranked list.

## Sources

| Provider | Source | Notes |
|---|---|---|
| Wise, Western Union, Xoom (+ others Wise lists) | `api.wise.com/v4/comparisons` | Non-Wise quotes can be hours or days old; each row shows its age |
| Sendwave | `app.sendwave.com/v2/pricing-public` | Uses the standard rate; new-customer promos are shown as a note |
| Taptap Send | `api.taptapsend.com/api/fxRates` | Rate only; no fee published |
| Pesa | `backend-api.prod.pesapeer.com/v2/public/currency-pairs` | Rate only; no fee published |
| Mid-market fallback | `open.er-api.com` | Used only when the Wise feed fails |

These are unofficial public endpoints and can change without notice.

## Hand-entered rates

LemFi, Remitly, Monzo and Revolut don't publish a rate that can be read automatically (their sites block or 404). Add their rates by hand in `src/data/manual-rates.ts`; each entry joins the ranking with its own "checked" time. Providers without a rate are listed under the table as "not compared yet".

## Both directions

`mode=send` ranks by naira received for a fixed amount sent. `mode=receive` takes the naira amount the recipient should get and ranks by what you pay, fee included.

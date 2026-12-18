import type { Currency } from "@/lib/currencies";

/**
 * Providers that don't publish a rate we can read automatically.
 *
 * To show one in the ranking, add an entry to MANUAL_RATES with the rate from the provider's app,
 * then redeploy. Rows older than a day are flagged on the site, so keep `updatedAt` honest.
 */

export type ManualRate = {
  provider: string;
  currency: Currency;
  /** Naira per 1 unit of `currency`, exactly as the provider's app shows it. */
  rate: number;
  /** Fee in `currency` for a typical transfer; use null if the app doesn't show one. */
  fee: number | null;
  /** When you read the rate, as an ISO time, e.g. "2026-12-18T19:30:00Z". */
  updatedAt: string;
  /** Optional line shown under the provider, e.g. a first-transfer offer. */
  note?: string;
};

const READ_AT = "2026-12-18T19:51:00Z";

export const MANUAL_RATES: ManualRate[] = [
  // LemFi: lemfi.com/<locale>/exchange-rate/<cur>-to-ngn, transfer fee shown as 0.00.
  { provider: "LemFi", currency: "GBP", rate: 1885, fee: 0, updatedAt: READ_AT },
  { provider: "LemFi", currency: "USD", rate: 1480, fee: 0, updatedAt: READ_AT },
  { provider: "LemFi", currency: "CAD", rate: 1020, fee: 0, updatedAt: READ_AT },

  // Remitly: remitly.com/<country>/en/nigeria, "Everyday"/standard rate with the welcome rate switched off.
  {
    provider: "Remitly",
    currency: "GBP",
    rate: 1908.77,
    fee: 0,
    updatedAt: READ_AT,
    note: "New customers get ₦1,941.22 on their first £250",
  },
  { provider: "Remitly", currency: "USD", rate: 1478.25, fee: 0, updatedAt: READ_AT },
  { provider: "Remitly", currency: "CAD", rate: 1031.16, fee: 0, updatedAt: READ_AT },
];

/** Providers we want on the board; any without a live or hand-entered rate are listed as "not compared yet". */
export const WATCHED_PROVIDERS: { name: string; url: string }[] = [
  { name: "LemFi", url: "https://lemfi.com" },
  { name: "Remitly", url: "https://www.remitly.com" },
  { name: "Monzo", url: "https://monzo.com" },
  { name: "Revolut", url: "https://www.revolut.com" },
];

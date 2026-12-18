export const CURRENCIES = ["GBP", "USD", "CAD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_META: Record<
  Currency,
  { symbol: string; name: string; country: string; iso2: string; label: string }
> = {
  GBP: { symbol: "£", name: "Pounds", country: "UK", iso2: "gb", label: "From the UK" },
  USD: { symbol: "$", name: "Dollars", country: "US", iso2: "us", label: "From the US" },
  CAD: { symbol: "C$", name: "Canadian dollars", country: "Canada", iso2: "ca", label: "From Canada" },
};

export const MODES = ["send", "receive"] as const;
/** "send": the amount is what you send (GBP/USD/CAD). "receive": the amount is the naira the recipient should get. */
export type Mode = (typeof MODES)[number];

export type Quote = {
  provider: string;
  /** Naira per 1 unit of the send currency. */
  rate: number;
  /** Fee in the send currency, or null when the provider does not publish one. */
  fee: number | null;
  /** Naira the recipient gets. */
  received: number;
  /** Total you pay in the send currency, fee included. */
  pay: number;
  /** When the provider's rate was collected (ISO string). */
  checkedAt: string;
  source: string;
  note?: string;
};

export type RatesResult = {
  currency: Currency;
  mode: Mode;
  /** In the send currency for "send" mode, in naira for "receive" mode. */
  amount: number;
  midMarket: number | null;
  quotes: Quote[];
  failed: string[];
  /** Providers we track but have no rate for in this corridor yet. */
  missing: { name: string; url: string }[];
  fetchedAt: string;
};

export function isCurrency(v: string | null): v is Currency {
  return !!v && (CURRENCIES as readonly string[]).includes(v);
}

export function isMode(v: string | null): v is Mode {
  return v === "send" || v === "receive";
}

export const AMOUNT_LIMITS: Record<Mode, { min: number; max: number; fallback: number }> = {
  send: { min: 10, max: 10_000, fallback: 500 },
  receive: { min: 10_000, max: 20_000_000, fallback: 1_000_000 },
};

export function clampAmount(n: number, mode: Mode = "send"): number {
  const { min, max, fallback } = AMOUNT_LIMITS[mode];
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Ranks quotes: most naira first when sending a fixed amount, cheapest first when the naira is fixed. */
export function rankQuotes(quotes: Quote[], mode: Mode): Quote[] {
  return [...quotes].sort((a, b) => (mode === "send" ? b.received - a.received : a.pay - b.pay));
}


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

export const DIRECTIONS = ["in", "out"] as const;
/** "in": GBP/USD/CAD to Nigeria. "out": naira from Nigeria to the UK, US or Canada. */
export type Direction = (typeof DIRECTIONS)[number];

export const MODES = ["send", "receive"] as const;
/** "send": the amount is what you send. "receive": the amount is what the recipient should get. */
export type Mode = (typeof MODES)[number];

export type Quote = {
  provider: string;
  /** Naira per 1 unit of the foreign currency, in both directions. */
  rate: number;
  /** Fee in the foreign currency, or null when the provider does not publish one. */
  fee: number | null;
  /** What the recipient gets: naira going in, foreign currency going out. */
  received: number;
  /** Total you pay, fee included: foreign currency going in, naira going out. */
  pay: number;
  /** Going out: fee taken from the payout, max(min, pct × amount + fixed). */
  feeRule?: { pct: number; fixed: number; min: number };
  /** When the provider's rate was collected (ISO string). */
  checkedAt: string;
  source: string;
  note?: string;
};

export type RatesResult = {
  /** Missing on answers cached before directions existed; treat as "in". */
  direction?: Direction;
  /** The foreign currency, in both directions. */
  currency: Currency;
  mode: Mode;
  /** In whatever is being sent for "send" mode, in whatever should arrive for "receive" mode. */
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

const FOREIGN_LIMITS = { min: 10, max: 10_000 };
const NAIRA_LIMITS = { min: 10_000, max: 20_000_000 };

/** Must match LIMITS and LIMITS_OUT in public/api/lib.php. */
export const AMOUNT_LIMITS: Record<Direction, Record<Mode, { min: number; max: number; fallback: number }>> = {
  in: {
    send: { ...FOREIGN_LIMITS, fallback: 500 },
    receive: { ...NAIRA_LIMITS, fallback: 1_000_000 },
  },
  out: {
    send: { ...NAIRA_LIMITS, fallback: 500_000 },
    receive: { ...FOREIGN_LIMITS, fallback: 250 },
  },
};

/** True when the amount typed for this direction and mode is in naira. */
export const amountIsNaira = (dir: Direction, mode: Mode) => (dir === "in") === (mode === "receive");

export function clampAmount(n: number, mode: Mode = "send", dir: Direction = "in"): number {
  const { min, max, fallback } = AMOUNT_LIMITS[dir][mode];
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * The amount as typed, for showing results: any positive amount, rounded to pennies (or kobo).
 * Rates are only fetched within AMOUNT_LIMITS (clampAmount); outside them the board scales
 * each app's rate and fee to this amount, so £1 shows £1's worth, not £10's.
 */
export function typedAmount(n: number, mode: Mode = "send", dir: Direction = "in"): number {
  if (!Number.isFinite(n) || n <= 0) return AMOUNT_LIMITS[dir][mode].fallback;
  return Math.round(n * 100) / 100;
}

/** Ranks quotes: most naira first when sending a fixed amount, cheapest first when the naira is fixed. */
export function rankQuotes(quotes: Quote[], mode: Mode): Quote[] {
  return [...quotes].sort((a, b) => (mode === "send" ? b.received - a.received : a.pay - b.pay));
}


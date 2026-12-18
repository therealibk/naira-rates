import { cacheLife } from "next/cache";
import {
  CURRENCY_META,
  rankQuotes,
  type Currency,
  type Mode,
  type Quote,
  type RatesResult,
} from "./currencies";

import { MANUAL_RATES, WATCHED_PROVIDERS } from "@/data/manual-rates";

export { clampAmount, isCurrency, isMode } from "./currencies";

const TIMEOUT_MS = 8000;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  return (await res.json()) as T;
}

/* ---------- Wise comparison feed: Wise, Western Union, Xoom and others ---------- */

type WiseComparison = {
  providers: {
    name: string;
    alias: string;
    quotes: {
      rate: number;
      fee: number;
      receivedAmount: number | null;
      sendAmount: number | null;
      dateCollected: string;
      isConsideredMidMarketRate: boolean;
    }[];
  }[];
};

async function fromWise(
  currency: Currency,
  mode: Mode,
  amount: number,
): Promise<{ quotes: Quote[]; midMarket: number | null }> {
  const amountParam = mode === "send" ? `sendAmount=${amount}` : `recipientGetsAmount=${amount}`;
  const data = await getJson<WiseComparison>(
    `https://api.wise.com/v4/comparisons/?sourceCurrency=${currency}&targetCurrency=NGN&${amountParam}`,
  );
  let midMarket: number | null = null;
  const quotes: Quote[] = [];
  for (const p of data.providers) {
    const q = p.quotes[0];
    if (!q || !q.rate) continue;
    if (q.isConsideredMidMarketRate) midMarket = q.rate;
    quotes.push({
      provider: p.name,
      rate: q.rate,
      fee: q.fee,
      received: mode === "send" ? (q.receivedAmount ?? (amount - q.fee) * q.rate) : amount,
      pay: mode === "send" ? amount : (q.sendAmount ?? amount / q.rate + q.fee),
      checkedAt: q.dateCollected,
      source: "Wise comparison",
    });
  }
  return { quotes, midMarket };
}

/* ---------- Sendwave public pricing ---------- */

type SendwavePricing = {
  baseExchangeRate: string;
  baseFeeAmount: string;
  effectiveExchangeRate: string;
  receiveAmount?: string;
  payAmount?: string;
  campaignsApplied: { code: string }[];
};

async function fromSendwave(currency: Currency, mode: Mode, amount: number): Promise<Quote> {
  const { iso2 } = CURRENCY_META[currency];
  const amountType = mode === "send" ? "SEND" : "RECEIVE";
  const d = await getJson<SendwavePricing>(
    `https://app.sendwave.com/v2/pricing-public?amountType=${amountType}&receiveCurrency=NGN&amount=${amount}&sendCurrency=${currency}&sendCountryIso2=${iso2}&receiveCountryIso2=ng`,
  );
  // Use the standard rate, not the new-customer promo rate.
  const rate = Number(d.baseExchangeRate);
  const fee = Number(d.baseFeeAmount);
  const hasPromo = d.campaignsApplied?.length > 0 && Number(d.effectiveExchangeRate) > rate;
  return {
    provider: "Sendwave",
    rate,
    fee,
    // The promo-free figures are derived from the base rate; the API's own totals can include a promo.
    received: mode === "send" ? Math.max(0, amount - fee) * rate : amount,
    pay: mode === "send" ? amount : amount / rate + fee,
    checkedAt: new Date().toISOString(),
    source: "Sendwave",
    note: hasPromo
      ? `New customers get ₦${Number(d.effectiveExchangeRate).toLocaleString("en-NG", { maximumFractionDigits: 2 })} on their first transfer`
      : undefined,
  };
}

/* ---------- Taptap Send public FX table ---------- */

type TaptapRates = {
  availableCountries: {
    isoCountryCode: string;
    currency: string;
    corridors: { isoCountryCode: string; currency: string; fxRate: string }[];
  }[];
};

async function fromTaptap(currency: Currency, mode: Mode, amount: number): Promise<Quote> {
  const d = await getJson<TaptapRates>("https://api.taptapsend.com/api/fxRates", {
    headers: {
      "Appian-Version": "web/2022-05-03.0",
      "X-Device-Id": "web",
      "X-Device-Model": "web",
    },
  });
  const country = d.availableCountries.find(
    (c) => c.isoCountryCode === CURRENCY_META[currency].iso2.toUpperCase() && c.currency === currency,
  );
  const corridor = country?.corridors.find((c) => c.isoCountryCode === "NG" && c.currency === "NGN");
  if (!corridor) throw new Error(`Taptap Send has no ${currency} to NGN corridor`);
  const rate = Number(corridor.fxRate);
  return {
    provider: "Taptap Send",
    rate,
    fee: null,
    received: mode === "send" ? amount * rate : amount,
    pay: mode === "send" ? amount : amount / rate,
    checkedAt: new Date().toISOString(),
    source: "Taptap Send",
  };
}

/* ---------- LemFi: schema.org ExchangeRateSpecification on its public rate pages ---------- */

const LEMFI_LOCALE: Record<Currency, string> = { GBP: "en-gb", USD: "en-us", CAD: "en-ca" };

async function fromLemfi(currency: Currency, mode: Mode, amount: number): Promise<Quote> {
  const url = `https://lemfi.com/${LEMFI_LOCALE[currency]}/exchange-rate/${currency.toLowerCase()}-to-ngn`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  const html = await res.text();

  let rate = 0;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const spec = JSON.parse(m[1])?.mainEntity;
      if (
        spec?.["@type"] === "ExchangeRateSpecification" &&
        spec.currency === currency &&
        spec.currentExchangeRate?.priceCurrency === "NGN"
      ) {
        rate = Number(spec.currentExchangeRate.price);
        break;
      }
    } catch {
      // Not the block we want; keep looking.
    }
  }
  if (!rate) throw new Error(`LemFi page has no ${currency} to NGN rate`);

  // LemFi shows a £0.00 transfer fee on these pages.
  return {
    provider: "LemFi",
    rate,
    fee: 0,
    received: mode === "send" ? amount * rate : amount,
    pay: mode === "send" ? amount : amount / rate,
    checkedAt: new Date().toISOString(),
    source: "LemFi",
  };
}

/* ---------- Pesa public currency pairs ---------- */

type PesaPair = {
  from_currency_code: string;
  to_currency_code: string;
  pesapeer_rate: number;
  inverse: boolean;
};

async function fromPesa(currency: Currency, mode: Mode, amount: number): Promise<Quote> {
  const pairs = await getJson<PesaPair[]>("https://backend-api.prod.pesapeer.com/v2/public/currency-pairs");
  const pair = pairs.find(
    (p) => p.from_currency_code === currency && p.to_currency_code === "NGN" && !p.inverse,
  );
  const rate = Number(pair?.pesapeer_rate);
  if (!rate) throw new Error(`Pesa has no ${currency} to NGN rate`);
  return {
    provider: "Pesa",
    rate,
    fee: null,
    received: mode === "send" ? amount * rate : amount,
    pay: mode === "send" ? amount : amount / rate,
    checkedAt: new Date().toISOString(),
    source: "Pesa",
  };
}

/* ---------- Hand-entered rates (LemFi, Remitly, Monzo, Revolut) ---------- */

function fromManual(currency: Currency, mode: Mode, amount: number): Quote[] {
  return MANUAL_RATES.filter((m) => m.currency === currency && m.rate > 0).map((m) => {
    const fee = m.fee ?? 0;
    return {
      provider: m.provider,
      rate: m.rate,
      fee: m.fee,
      received: mode === "send" ? Math.max(0, amount - fee) * m.rate : amount,
      pay: mode === "send" ? amount : amount / m.rate + fee,
      checkedAt: m.updatedAt,
      source: "Entered by hand",
      note: m.note ?? "Rate copied by hand from their website",
    };
  });
}

/* ---------- Fallback mid-market reference ---------- */

async function midMarketFallback(currency: Currency): Promise<number | null> {
  const d = await getJson<{ result: string; rates: Record<string, number> }>(
    `https://open.er-api.com/v6/latest/${currency}`,
  );
  return d.result === "success" ? (d.rates.NGN ?? null) : null;
}

/* ---------- Aggregate ---------- */

export async function getRates(currency: Currency, mode: Mode, amount: number): Promise<RatesResult> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 120, expire: 600 });

  const [wise, sendwave, taptap, pesa, lemfi] = await Promise.allSettled([
    fromWise(currency, mode, amount),
    fromSendwave(currency, mode, amount),
    fromTaptap(currency, mode, amount),
    fromPesa(currency, mode, amount),
    fromLemfi(currency, mode, amount),
  ]);

  const quotes: Quote[] = [];
  const failed: string[] = [];
  let midMarket: number | null = null;

  if (wise.status === "fulfilled") {
    quotes.push(...wise.value.quotes);
    midMarket = wise.value.midMarket;
  } else failed.push("Wise, Western Union and Xoom");
  if (sendwave.status === "fulfilled") quotes.push(sendwave.value);
  else failed.push("Sendwave");
  if (taptap.status === "fulfilled") quotes.push(taptap.value);
  else failed.push("Taptap Send");
  if (pesa.status === "fulfilled") quotes.push(pesa.value);
  else failed.push("Pesa");
  if (lemfi.status === "fulfilled") quotes.push(lemfi.value);
  else failed.push("LemFi");

  // A live rate wins over a hand-entered one for the same provider.
  const live = new Set(quotes.map((q) => q.provider));
  quotes.push(...fromManual(currency, mode, amount).filter((q) => !live.has(q.provider)));

  if (midMarket === null) {
    midMarket = await midMarketFallback(currency).catch(() => null);
  }

  // One row per provider; keep the best quote if a provider appears twice.
  const best = new Map<string, Quote>();
  for (const q of quotes) {
    const prev = best.get(q.provider);
    if (!prev || rankQuotes([prev, q], mode)[0] === q) best.set(q.provider, q);
  }

  return {
    currency,
    mode,
    amount,
    midMarket,
    quotes: rankQuotes([...best.values()], mode),
    failed,
    missing: WATCHED_PROVIDERS.filter((p) => !best.has(p.name)),
    fetchedAt: new Date().toISOString(),
  };
}

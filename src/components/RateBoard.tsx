"use client";

import Link from "next/link";
import { LogoMark } from "./Logo";
import { CA, GB, NG, US } from "country-flag-icons/react/1x1";
import { ArrowsDownUpIcon, ArrowUpRightIcon, CaretDownIcon } from "@phosphor-icons/react";
import { providerInfo } from "@/lib/providers";
import { RateHistory } from "./RateHistory";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CURRENCIES,
  CURRENCY_META,
  amountIsNaira,
  clampAmount,
  typedAmount,
  rankQuotes,
  type Currency,
  type Direction,
  type Mode,
  type Quote,
  type RatesResult,
} from "@/lib/currencies";

const POLL_MS = 60_000;
// From the site root, so it works on inner pages like /pounds-to-naira/; set NEXT_PUBLIC_API_BASE for local dev.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "/";
const DEFAULT_CURRENCY: Currency = "GBP";
const DEFAULT_DIR: Direction = "in";
const DEFAULT_MODE: Mode = "send";
const DEFAULT_AMOUNT = 500;
const DAY_MS = 86_400_000;

const naira = (n: number, digits = 0) =>
  `₦${n.toLocaleString("en-NG", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

const money = (symbol: string, n: number) =>
  `${symbol}${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const FROM_PLACE: Record<Currency, string> = { GBP: "the UK", USD: "the US", CAD: "Canada" };

/** Re-derives a quote for a new amount from its rate and fee, used while a fresh quote is loading. */
function rescale(q: Quote, mode: Mode, amount: number, dir: Direction): Quote {
  if (dir === "in") {
    const fee = q.fee ?? 0;
    return mode === "send"
      ? { ...q, pay: amount, received: Math.max(0, amount - fee) * q.rate }
      : { ...q, received: amount, pay: amount / q.rate + fee };
  }
  // Going out the fee comes off the payout; same sums as make_quote_out() in lib.php.
  const r = q.feeRule;
  if (mode === "send") {
    const gross = amount / q.rate;
    const fee = r ? Math.max(r.min, r.pct * gross + r.fixed) : 0;
    return { ...q, pay: amount, received: Math.max(0, gross - fee), fee: r ? fee : q.fee };
  }
  let gross = amount;
  if (r) {
    gross = (amount + r.fixed) / (1 - r.pct);
    if (r.pct * gross + r.fixed < r.min) gross = amount + r.min;
  }
  return { ...q, received: amount, pay: gross * q.rate, fee: r ? gross - amount : q.fee };
}

/** A sensible round amount to carry across when the mode switches. */
const roundCarry = (n: number, isNaira: boolean) => (isNaira ? Math.round(n / 1000) * 1000 : Math.ceil(n));

function ago(iso: string, now: number): string {
  const diff = Math.max(0, now - Date.parse(iso));
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Pesa and Taptap Send publish no fee; they are counted as fee-free and labelled as such. */
const chargesFee = (q: Quote) => (q.fee ?? 0) > 0;

/** The provider's own logo in a round mark, or its initials when we have no logo. */
function ProviderLogo({ name }: { name: string }) {
  const info = providerInfo(name);
  if (!info) {
    const initials = name
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    return (
      <span className="plogo plogo-initials" aria-hidden="true">
        {initials}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="plogo" data-look={info.look} src={info.logo} alt="" width={40} height={40} loading="lazy" />
  );
}

/**
 * Route pages such as /pounds-to-naira/ pass their own heading and intro, and the route the
 * board opens on (startCurrency, startDir). The intro shows while that route's direction is
 * picked. The homepage passes none of them.
 */
export function RateBoard({
  photo,
  heading,
  intro,
  startCurrency = DEFAULT_CURRENCY,
  startDir = DEFAULT_DIR,
}: {
  photo: ReactNode;
  heading?: string;
  intro?: string;
  startCurrency?: Currency;
  startDir?: Direction;
}) {
  const [dir, setDir] = useState<Direction>(startDir);
  const [currency, setCurrency] = useState<Currency>(startCurrency);
  const [mode, setMode] = useState<Mode>(DEFAULT_MODE);
  const [amountText, setAmountText] = useState(String(startDir === "in" ? DEFAULT_AMOUNT : clampAmount(NaN, "send", "out")));
  const [data, setData] = useState<RatesResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noFeeOnly, setNoFeeOnly] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [now, setNow] = useState(0);
  const loaded = useRef(false);

  // What the person typed (results are shown for this) and what the rates API is asked for (within its limits).
  const amount = typedAmount(Number(amountText), mode, dir);
  const apiAmount = clampAmount(amount, mode, dir);
  const meta = CURRENCY_META[currency];
  // What is sent and what arrives, as currency formatters.
  const fmtForeign = (n: number) => money(meta.symbol, n);
  const fmtNaira = (n: number) => naira(n);
  const fmtSend = dir === "in" ? fmtForeign : fmtNaira;
  const fmtGet = dir === "in" ? fmtNaira : fmtForeign;
  const sendSymbol = dir === "in" ? meta.symbol : "₦";
  const getSymbol = dir === "in" ? "₦" : meta.symbol;
  const sendName = dir === "in" ? meta.name : "Naira";
  const getName = dir === "in" ? "Naira" : meta.name;
  const place = FROM_PLACE[currency];
  const rateText = (rate: number) => `${naira(rate, 2)} per ${meta.symbol}1`;

  // Fetch when the corridor, mode or amount changes (debounced), then keep polling.
  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;

    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      setBusy(true);
      try {
        const dirParam = dir === "out" ? "dir=out&" : "";
        const res = await fetch(`${API_BASE}api/rates.php?${dirParam}from=${currency}&mode=${mode}&amount=${apiAmount}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as RatesResult;
        if (!cancelled) {
          loaded.current = true;
          setData(next);
          setError(null);
        }
      } catch (e) {
        if (!cancelled && (e as Error).name !== "AbortError") {
          setError("Couldn't refresh the rates. Showing the last ones we have and trying again in a minute.");
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    };

    // Load straight away on first visit; debounce while the person is typing.
    const first = setTimeout(load, loaded.current ? 350 : 0);
    const poll = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      controller?.abort();
      clearTimeout(first);
      clearInterval(poll);
    };
  }, [dir, currency, mode, apiAmount]);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  // Footer links like #to-nigeria-usd set the calculator to that route and bring it back into view.
  useEffect(() => {
    const apply = () => {
      const m = window.location.hash.match(/^#(to|from)-nigeria-(gbp|usd|cad)$/);
      if (!m) return;
      const next: Direction = m[1] === "to" ? "in" : "out";
      setDir(next);
      setMode("send");
      setAmountText(String(clampAmount(NaN, "send", next)));
      setCurrency(m[2].toUpperCase() as Currency);
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    };
    const first = setTimeout(apply, 0);
    window.addEventListener("hashchange", apply);
    return () => {
      clearTimeout(first);
      window.removeEventListener("hashchange", apply);
    };
  }, []);

  // Data may lag the controls while a request is in flight; re-derive so figures always match what was typed.
  const matches = !!data && (data.direction ?? "in") === dir && data.currency === currency && data.mode === mode;
  const allQuotes = data && matches
    ? rankQuotes(
        data.amount === amount ? data.quotes : data.quotes.map((q) => rescale(q, mode, amount, dir)),
        mode,
      )
    : [];
  const quotes = noFeeOnly ? allQuotes.filter((q) => !chargesFee(q)) : allQuotes;
  const hiddenCount = allQuotes.length - quotes.length;
  const TOP_COUNT = 6;
  const shown = showAll ? quotes : quotes.slice(0, TOP_COUNT);
  const best = quotes[0];
  const worst = quotes.length > 1 ? quotes[quotes.length - 1] : undefined;
  // Send mode: how much less arrives than with the best. Receive mode: how much more it costs.
  const gapToBest = (q: Quote) => (best ? (mode === "send" ? best.received - q.received : q.pay - best.pay) : 0);
  const fmtGap = (v: number) => (mode === "send" ? fmtGet(v) : fmtSend(v));
  const runnerUp = quotes[1];
  const headline = best ? (mode === "send" ? best.received : best.pay) : 0;

  // Switching mode carries the current best result across, so the numbers stay comparable.
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (best) {
      const carried = next === "receive" ? best.received : best.pay;
      setAmountText(String(typedAmount(roundCarry(carried, amountIsNaira(dir, next)), next, dir)));
    } else {
      setAmountText(String(clampAmount(NaN, next, dir)));
    }
    setMode(next);
  };

  // Switching direction starts again from that direction's usual amount.
  const switchDir = (next: Direction) => {
    if (next === dir) return;
    setDir(next);
    setMode("send");
    setAmountText(String(clampAmount(NaN, "send", next)));
  };

  // Each field shows either what was typed or the best provider's figure for it.
  const fmtField = (n: number, isNaira: boolean) =>
    isNaira
      ? Math.round(n).toLocaleString("en-GB")
      : n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const typed = amountText ? Number(amountText).toLocaleString("en-GB") : "";
  const sendIsNaira = dir === "out";
  const sendValue = mode === "send" ? typed : best ? fmtField(headline, sendIsNaira) : "";
  const getValue = mode === "receive" ? typed : best ? fmtField(headline, !sendIsNaira) : "";
  // Select the whole figure once the switched value has rendered, so typing replaces it.
  const selectAll = (el: HTMLInputElement) => requestAnimationFrame(() => el.select());
  const onType = (text: string) => setAmountText(text.replace(/\D/g, "").replace(/^0+/, "").slice(0, 8));

  // The sum between the two fields, as the best provider works it out.
  const feeLine = !best
    ? null
    : best.fee === null
      ? "fee not listed"
      : best.fee === 0
        ? "no fee"
        : `${money(meta.symbol, best.fee)} fee`;
  const rateLine = best
    ? `1 ${currency} = ${best.rate.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NGN`
    : null;
  const edge =
    best && runnerUp
      ? mode === "send"
        ? `you get ${fmtGet(best.received - runnerUp.received)} more than with ${runnerUp.provider}`
        : `you pay ${fmtSend(runnerUp.pay - best.pay)} less than with ${runnerUp.provider}`
      : null;

  // Rates are fetched within the API's limits and scaled to the typed amount; apps set their own limits too.
  const outsideLimits =
    amount < apiAmount
      ? "Some apps have a minimum, so check yours accepts an amount this small."
      : amount > apiAmount
        ? "Some apps cap a single transfer, so check yours accepts an amount this large."
        : null;

  // Round flag, currency code and a native dropdown, after AstroPay's converter.
  const FLAGS = { GBP: GB, USD: US, CAD: CA, NGN: NG } as const;
  const flag = (code: keyof typeof FLAGS) => {
    const F = FLAGS[code];
    return <F className="flag" aria-hidden="true" />;
  };
  const currencyPicker = (
    <span className="ccy">
      {flag(currency)}
      <select
        aria-label={dir === "in" ? "Currency you send" : "Currency that arrives"}
        value={currency}
        onChange={(e) => setCurrency(e.target.value as Currency)}
      >
        {CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </span>
  );
  const nairaTag = (
    <span className="ccy ccy-fixed">
      {flag("NGN")}
      NGN
    </span>
  );

  return (
    <>
      <section className="hero" id="top" aria-label="Rate calculator">
        <div className="hero-bg" aria-hidden="true">
          {photo}
        </div>
        <header className="shell masthead">
          <Link className="wordmark" href="/" aria-label="Best Naira Rates, home">
            <LogoMark size={30} tone="white" />
            Best Naira Rates
          </Link>
          <fieldset className="dir">
            <legend className="sr-only">Sending money</legend>
            <label>
              <input type="radio" name="dir" value="in" checked={dir === "in"} onChange={() => switchDir("in")} />
              To Nigeria
            </label>
            <label>
              <input type="radio" name="dir" value="out" checked={dir === "out"} onChange={() => switchDir("out")} />
              From Nigeria
            </label>
          </fieldset>
          <nav className="nav">
            <a href="#how">How it works</a>
          </nav>
        </header>

        <div className="shell hero-grid">
          <div className="hero-copy">
            <h1 className="headline">{heading ?? "Who gives you the most naira today?"}</h1>
            <p className="lede">
              {intro && dir === startDir
                ? intro
                : dir === "in"
                  ? "Compare live pound, dollar and Canadian dollar to naira rates from Wise, Remitly and more. Ranked by what arrives after fees."
                  : "Compare live naira to pound, dollar and Canadian dollar rates from money transfer apps. Ranked by what arrives after fees."}
            </p>
          </div>

          <div className="calc" aria-busy={busy}>
            <div className="calc-rate" aria-live="polite">
              {best ? (
                <>
                  <span>
                    Best rate: {best.provider}, {feeLine}
                  </span>
                  <strong>{rateLine}</strong>
                </>
              ) : (
                <span>{dir === "in" ? `Checking ${currency} to naira rates` : `Checking naira to ${currency} rates`}</span>
              )}
            </div>

            <label className="calc-label" htmlFor="calc-send">
              You send
            </label>
            <div className="field">
              <span className="field-row">
                <span className="field-sym" aria-hidden="true">{sendSymbol}</span>
                <input
                  id="calc-send"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={`You send, in ${sendName.toLowerCase()}`}
                  placeholder={best ? "" : "…"}
                  value={sendValue}
                  onFocus={(e) => {
                    switchMode("send");
                    selectAll(e.currentTarget);
                  }}
                  onChange={(e) => onType(e.target.value)}
                />
              </span>
              {dir === "in" ? currencyPicker : nairaTag}
            </div>

            <div className="swap-row">
              <button
                type="button"
                className="swap"
                onClick={() => switchDir(dir === "in" ? "out" : "in")}
                aria-label={dir === "in" ? "Send from Nigeria instead" : "Send to Nigeria instead"}
              >
                <ArrowsDownUpIcon size={18} weight="bold" aria-hidden="true" />
                <span className="swap-text" aria-hidden="true">
                  {dir === "in" ? "Send from Nigeria instead" : "Send to Nigeria instead"}
                </span>
              </button>
            </div>

            <label className="calc-label" htmlFor="calc-get">
              They get
            </label>
            <div className="field">
              <span className="field-row">
                <span className="field-sym" aria-hidden="true">{getSymbol}</span>
                <input
                  id="calc-get"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={`They get, in ${getName.toLowerCase()}, ${dir === "in" ? "in Nigeria" : `in ${place}`}`}
                  placeholder={best ? "" : "…"}
                  value={getValue}
                  onFocus={(e) => {
                    switchMode("receive");
                    selectAll(e.currentTarget);
                  }}
                  onChange={(e) => onType(e.target.value)}
                />
              </span>
              {dir === "in" ? nairaTag : currencyPicker}
            </div>

            <p className="edge">
              {best && edge ? (
                <>
                  With <strong>{best.provider}</strong> {edge}.
                  {outsideLimits && <> {outsideLimits}</>}
                </>
              ) : (
                "\u00a0"
              )}
            </p>

            <a className="cta" href="#board">
              Compare {allQuotes.length > 0 ? allQuotes.length : ""} apps
            </a>
          </div>
        </div>
      </section>

      <main className="shell">
      <section className="board" id="board" aria-labelledby="board-title">
        <div className="board-head">
          <h2 id="board-title">
            {mode === "send"
              ? `Every provider, most ${getName.toLowerCase()} first`
              : "Every provider, cheapest first"}
          </h2>
          <div>
            <label className="fee-switch">
              <input
                type="checkbox"
                role="switch"
                checked={noFeeOnly}
                onChange={(e) => setNoFeeOnly(e.target.checked)}
              />
              <span className="track" aria-hidden="true" />
              Only apps with no fee
            </label>
            <p className="live">
              <span className="live-dot" data-busy={busy} aria-hidden="true" />
              {busy || !data ? "Updating" : `Updated ${ago(data.fetchedAt, now)}`}
            </p>
            {data?.midMarket && matches && <p>Mid-market rate {rateText(data.midMarket)}</p>}
          </div>
        </div>

        {error && <p className="alert">{error}</p>}

        {quotes.length === 0 ? (
          <p className="empty">
            {busy || !matches
              ? "Fetching the latest rates…"
              : hiddenCount > 0
                ? "Every provider charges a fee for this amount. Turn off the no-fee switch to compare them."
                : "No provider returned a rate for this amount. Try a different amount."}
          </p>
        ) : (
          <div className="ptable">
            <div className="ptable-head" aria-hidden="true">
              <span>Provider</span>
              <span>Rate</span>
              <span>Fee</span>
              <span>{mode === "send" ? "They get" : "You pay"}</span>
            </div>
            <ol className="rows">
              {shown.map((q, i) => {
                const stale = now - Date.parse(q.checkedAt) > DAY_MS;
                const info = providerInfo(q.provider);
                const isBest = i === 0;
                // How the amount that arrives compares with swapping at the mid-market rate.
                const atMid = data?.midMarket && q.pay > 0 ? (dir === "in" ? q.pay * data.midMarket : q.pay / data.midMarket) : 0;
                const vsMid = atMid > 0 ? (q.received / atMid - 1) * 100 : null;
                const feeShort = q.fee === null ? "Not listed" : q.fee === 0 ? "No fee" : money(meta.symbol, q.fee);
                return (
                  <li key={q.provider} className="row" data-best={isBest}>
                    <details>
                      <summary>
                        <span className="provider">
                          <ProviderLogo name={q.provider} />
                          <span className="provider-name">
                            {q.provider}
                            {isBest && <span className="best-tag">Best</span>}
                            {stale && <small className="stale">Checked {ago(q.checkedAt, now)}</small>}
                          </span>
                        </span>
                        <span className="col-rate">{rateText(q.rate)}</span>
                        <span className="col-fee">
                          <span className="fee-tag" data-charges={chargesFee(q)}>
                            {feeShort}
                          </span>
                        </span>
                        <span className="col-amount">
                          <span className="sr-only">{mode === "send" ? "They get " : "You pay "}</span>
                          {mode === "send" ? fmtGet(q.received) : fmtSend(q.pay)}
                          {!isBest && gapToBest(q) > 0 && (
                            <small className="gap">
                              {fmtGap(gapToBest(q))} {mode === "send" ? "less" : "more"}
                              <span className="gap-who"> than {best.provider}</span>
                            </small>
                          )}
                          {!isBest && gapToBest(q) <= 0 && <small className="gap">Same as {best.provider}</small>}
                        </span>
                        <span className="chev" aria-hidden="true">
                          <CaretDownIcon size={16} weight="bold" />
                        </span>
                      </summary>
                      <div className="row-more">
                        <p className="m-item m-rate">
                          <span className="m-label">Rate</span>
                          <span>{rateText(q.rate)}</span>
                        </p>
                        <p className="m-item m-checked">
                          <span>Rate checked</span>
                          <span> {ago(q.checkedAt, now)}</span>
                        </p>
                        {vsMid !== null && (
                          <p className="m-item m-vsmid">
                            <span className="m-label">Against mid-market</span>
                            <span>
                              {Math.abs(vsMid) < 0.05
                                ? "Same"
                                : `${Math.abs(vsMid).toFixed(1)}% ${vsMid < 0 ? "below" : "above"}`}
                              <span className="m-desk"> mid-market</span>
                            </span>
                          </p>
                        )}
                        <p className="m-item m-fee">
                          <span className="m-label">Fee</span>
                          <span>{q.fee === null ? "Check in the app" : q.fee === 0 ? "Nothing extra" : "Counted in total"}</span>
                        </p>
                        {q.note && <p className="m-note">{q.note}</p>}
                        {info && !isBest && (
                          <a className="m-link" href={info.url} target="_blank" rel="noopener noreferrer">
                            Visit {q.provider}
                            <ArrowUpRightIcon size={14} weight="bold" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </details>
                    {isBest && info && (
                      <div className="best-strip">
                        <span>
                          {worst && gapToBest(worst) > 0
                            ? mode === "send"
                              ? `${fmtGap(gapToBest(worst))} more than ${worst.provider}, the lowest on this list`
                              : `${fmtGap(gapToBest(worst))} less than ${worst.provider}, the dearest on this list`
                            : mode === "send"
                              ? `Most ${getName.toLowerCase()} for your money right now`
                              : "Cheapest way to send this right now"}
                        </span>
                        <a className="go" href={info.url} target="_blank" rel="noopener noreferrer">
                          Go to {q.provider}
                          <ArrowUpRightIcon size={14} weight="bold" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {quotes.length > TOP_COUNT && (
              <button type="button" className="show-all" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                {showAll ? `Show the top ${TOP_COUNT} only` : `Show all ${quotes.length} providers`}
                <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {hiddenCount > 0 && quotes.length > 0 && (
          <p className="missing">
            Hiding {hiddenCount} provider{hiddenCount === 1 ? "" : "s"} that charge a fee.{" "}
            <button type="button" className="link" onClick={() => setNoFeeOnly(false)}>
              Show all
            </button>
          </p>
        )}

        {data && matches && data.missing?.length > 0 && (
          <p className="missing">
            Not compared yet:{" "}
            {data.missing.map((m, i) => (
              <span key={m.name}>
                {i > 0 && ", "}
                <a href={m.url} target="_blank" rel="noopener noreferrer">
                  {m.name}
                </a>
              </span>
            ))}
            . We can&apos;t read their rates automatically, so check their apps for now.
          </p>
        )}

        {data && data.failed.length > 0 && (
          <p className="alert">
            Not responding right now: {data.failed.join(", ")}. They will reappear when their rates come back.
          </p>
        )}
      </section>

      <RateHistory currency={currency} />
      </main>
    </>
  );
}

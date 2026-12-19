"use client";

import { useEffect, useRef, useState } from "react";
import {
  CURRENCIES,
  CURRENCY_META,
  amountIsNaira,
  clampAmount,
  rankQuotes,
  type Currency,
  type Direction,
  type Mode,
  type Quote,
  type RatesResult,
} from "@/lib/currencies";
import { Guilloche } from "./Guilloche";

const POLL_MS = 60_000;
// Relative so it works at a domain root or in a subfolder; set NEXT_PUBLIC_API_BASE for local dev.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";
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

function feeLabel(q: Quote, symbol: string): string {
  if (q.fee === null) return "No fee listed";
  if (q.fee === 0) return "No fee";
  return `${money(symbol, q.fee)} fee, included`;
}

/** Eases from the previous value to the new one; jumps straight there with reduced motion. */
function useTween(target: number, ms = 650): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    const start = from.current;
    if (start === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = target;
      setValue(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = start + (target - start) * eased;
      from.current = v;
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);

  return value;
}

export function RateBoard() {
  const [dir, setDir] = useState<Direction>(DEFAULT_DIR);
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [mode, setMode] = useState<Mode>(DEFAULT_MODE);
  const [amountText, setAmountText] = useState(String(DEFAULT_AMOUNT));
  const [data, setData] = useState<RatesResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noFeeOnly, setNoFeeOnly] = useState(false);
  const [now, setNow] = useState(0);
  const loaded = useRef(false);

  const amount = clampAmount(Number(amountText), mode, dir);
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
        const res = await fetch(`${API_BASE}api/rates.php?${dirParam}from=${currency}&mode=${mode}&amount=${amount}`, {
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
  }, [dir, currency, mode, amount]);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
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

  const best = quotes[0];
  const runnerUp = quotes[1];
  const headline = best ? (mode === "send" ? best.received : best.pay) : 0;
  const shown = useTween(headline);

  // Switching mode carries the current best result across, so the numbers stay comparable.
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (best) {
      const carried = next === "receive" ? best.received : best.pay;
      setAmountText(String(clampAmount(roundCarry(carried, amountIsNaira(dir, next)), next, dir)));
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

  const prefix = mode === "send" ? sendSymbol : getSymbol;
  const displayAmount = amountText ? Number(amountText).toLocaleString("en-GB") : "";

  return (
    <>
      <fieldset className="modes">
        <legend className="modes-lead">Sending money</legend>
        <label>
          <input type="radio" name="dir" value="in" checked={dir === "in"} onChange={() => switchDir("in")} />
          To Nigeria
        </label>
        <label>
          <input type="radio" name="dir" value="out" checked={dir === "out"} onChange={() => switchDir("out")} />
          From Nigeria
        </label>
      </fieldset>

      <fieldset className="modes">
        <legend className="modes-lead">Enter amount in</legend>
        <label>
          <input
            type="radio"
            name="mode"
            value="send"
            checked={mode === "send"}
            onChange={() => switchMode("send")}
          />
          {sendName} ({sendSymbol})
        </label>
        <label>
          <input
            type="radio"
            name="mode"
            value="receive"
            checked={mode === "receive"}
            onChange={() => switchMode("receive")}
          />
          {getName} ({getSymbol})
        </label>
      </fieldset>

      <div className="controls">
        <label className="amount">
          <span aria-hidden="true">{prefix}</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            aria-label={
              mode === "send"
                ? `Amount in ${sendName.toLowerCase()}, what you send`
                : `Amount in ${getName.toLowerCase()}, what arrives in ${dir === "in" ? "Nigeria" : place}`
            }
            value={displayAmount}
            onChange={(e) => setAmountText(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 8))}
          />
        </label>

        <fieldset className="corridors">
          <legend className="sr-only">{dir === "in" ? "Sending from" : "Sending to"}</legend>
          {CURRENCIES.map((c) => (
            <label key={c}>
              <input
                type="radio"
                name="currency"
                value={c}
                checked={currency === c}
                onChange={() => setCurrency(c)}
              />
              {CURRENCY_META[c].symbol} {c}
            </label>
          ))}
        </fieldset>
      </div>

      <label className="fee-switch">
        <input
          type="checkbox"
          role="switch"
          checked={noFeeOnly}
          onChange={(e) => setNoFeeOnly(e.target.checked)}
        />
        <span className="track" aria-hidden="true" />
        Only show providers with no fee
      </label>

      <section className="note" aria-live="polite" aria-busy={busy}>
        <Guilloche />
        {best ? (
          mode === "send" ? (
            <>
              <p className="note-lead">
                {dir === "in"
                  ? `${fmtSend(amount)} sent from ${place} arrives as`
                  : `${fmtSend(amount)} sent from Nigeria arrives in ${place} as`}
              </p>
              <span className="note-figure">{dir === "in" ? naira(Math.round(shown)) : fmtGet(shown)}</span>
              <p className="note-meta">
                <span>
                  Best right now: <strong>{best.provider}</strong>
                </span>
                {runnerUp && (
                  <span>
                    {fmtGet(best.received - runnerUp.received)} more than {runnerUp.provider}
                  </span>
                )}
                <span>{rateText(best.rate)}</span>
              </p>
            </>
          ) : (
            <>
              <p className="note-lead">
                {dir === "in"
                  ? `To get ${fmtGet(amount)} to Nigeria from ${place}, you pay`
                  : `To get ${fmtGet(amount)} to ${place} from Nigeria, you pay`}
              </p>
              <span className="note-figure">{dir === "in" ? fmtSend(shown) : naira(Math.round(shown))}</span>
              <p className="note-meta">
                <span>
                  Cheapest right now: <strong>{best.provider}</strong>
                </span>
                {runnerUp && (
                  <span>
                    {fmtSend(runnerUp.pay - best.pay)} less than {runnerUp.provider}
                  </span>
                )}
                <span>{rateText(best.rate)}</span>
              </p>
            </>
          )
        ) : (
          <>
            <p className="note-lead">
              {dir === "in" ? `Checking ${currency} to naira rates` : `Checking naira to ${currency} rates`}
            </p>
            <span className="note-figure">{mode === "send" ? `${getSymbol}…` : `${sendSymbol}…`}</span>
          </>
        )}
      </section>

      <section className="board" aria-labelledby="board-title">
        <div className="board-head">
          <h2 id="board-title">
            {mode === "send"
              ? `Every provider, most ${getName.toLowerCase()} first`
              : "Every provider, cheapest first"}
          </h2>
          <div>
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
          <ol className="rows">
            {quotes.map((q, i) => {
              const stale = now - Date.parse(q.checkedAt) > DAY_MS;
              // How the amount that arrives compares with swapping at the mid-market rate.
              const atMid = data?.midMarket && q.pay > 0 ? (dir === "in" ? q.pay * data.midMarket : q.pay / data.midMarket) : 0;
              const vsMid = atMid > 0 ? (q.received / atMid - 1) * 100 : null;
              const vsMidText =
                vsMid === null
                  ? null
                  : Math.abs(vsMid) < 0.05
                    ? "At mid-market"
                    : `${Math.abs(vsMid).toFixed(1)}% ${vsMid < 0 ? "below" : "above"} mid-market`;
              return (
                <li key={q.provider} className="row" data-best={i === 0}>
                  <span className="rank" aria-label={`Rank ${i + 1}`}>
                    {i + 1}
                  </span>
                  <span className="provider">
                    {q.provider}
                    <span className="fee-tag" data-charges={chargesFee(q)}>
                      {feeLabel(q, meta.symbol)}
                    </span>
                    {q.note && <small>{q.note}</small>}
                  </span>
                  <span className="received">
                    {mode === "send" ? fmtGet(q.received) : fmtSend(q.pay)}
                    <small>
                      {mode === "send" ? "They get" : "You pay"}
                      {vsMidText && `, ${vsMidText}`}
                    </small>
                  </span>
                  <span className="details">
                    <span className="cell">
                      <span className="k">Rate</span>
                      {rateText(q.rate)}
                    </span>
                    <span className={`cell${stale ? " stale" : ""}`}>
                      <span className="k">Checked</span>
                      {ago(q.checkedAt, now)}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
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
    </>
  );
}

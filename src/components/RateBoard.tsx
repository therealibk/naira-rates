"use client";

import { useEffect, useRef, useState } from "react";
import {
  CURRENCIES,
  CURRENCY_META,
  clampAmount,
  rankQuotes,
  type Currency,
  type Mode,
  type Quote,
  type RatesResult,
} from "@/lib/currencies";
import { Guilloche } from "./Guilloche";
import { RateHistory } from "./RateHistory";

const POLL_MS = 60_000;
// Relative so it works at a domain root or in a subfolder; set NEXT_PUBLIC_API_BASE for local dev.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";
const DEFAULT_CURRENCY: Currency = "GBP";
const DEFAULT_MODE: Mode = "send";
const DEFAULT_AMOUNT = 500;
const DAY_MS = 86_400_000;

const naira = (n: number, digits = 0) =>
  `₦${n.toLocaleString("en-NG", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

const money = (symbol: string, n: number) =>
  `${symbol}${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const FROM_PLACE: Record<Currency, string> = { GBP: "the UK", USD: "the US", CAD: "Canada" };

/** Re-derives a quote for a new amount from its rate and fee, used while a fresh quote is loading. */
function rescale(q: Quote, mode: Mode, amount: number): Quote {
  const fee = q.fee ?? 0;
  return mode === "send"
    ? { ...q, pay: amount, received: Math.max(0, amount - fee) * q.rate }
    : { ...q, received: amount, pay: amount / q.rate + fee };
}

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
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [mode, setMode] = useState<Mode>(DEFAULT_MODE);
  const [amountText, setAmountText] = useState(String(DEFAULT_AMOUNT));
  const [data, setData] = useState<RatesResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noFeeOnly, setNoFeeOnly] = useState(false);
  const [now, setNow] = useState(0);
  const loaded = useRef(false);

  const amount = clampAmount(Number(amountText), mode);
  const meta = CURRENCY_META[currency];

  // Fetch when the corridor, mode or amount changes (debounced), then keep polling.
  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;

    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      setBusy(true);
      try {
        const res = await fetch(`${API_BASE}api/rates.php?from=${currency}&mode=${mode}&amount=${amount}`, {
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
  }, [currency, mode, amount]);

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
  const matches = !!data && data.currency === currency && data.mode === mode;
  const allQuotes = data && matches
    ? rankQuotes(
        data.amount === amount ? data.quotes : data.quotes.map((q) => rescale(q, mode, amount)),
        mode,
      )
    : [];
  const quotes = noFeeOnly ? allQuotes.filter((q) => !chargesFee(q)) : allQuotes;
  const hiddenCount = allQuotes.length - quotes.length;

  const best = quotes[0];
  const runnerUp = quotes[1];
  const headline = best ? (mode === "send" ? best.received : best.pay) : 0;
  const shown = useTween(headline);

  // Switching direction carries the current best result across, so the numbers stay comparable.
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (best) {
      const carried = next === "receive" ? Math.round(best.received / 1000) * 1000 : Math.ceil(best.pay);
      setAmountText(String(clampAmount(carried, next)));
    } else {
      setAmountText(String(clampAmount(NaN, next)));
    }
    setMode(next);
  };

  const prefix = mode === "send" ? meta.symbol : "₦";
  const displayAmount = amountText ? Number(amountText).toLocaleString("en-GB") : "";

  return (
    <>
      <fieldset className="modes">
        <legend className="sr-only">Choose which amount to enter</legend>
        <label>
          <input
            type="radio"
            name="mode"
            value="send"
            checked={mode === "send"}
            onChange={() => switchMode("send")}
          />
          I&apos;m sending
        </label>
        <label>
          <input
            type="radio"
            name="mode"
            value="receive"
            checked={mode === "receive"}
            onChange={() => switchMode("receive")}
          />
          They should get
        </label>
      </fieldset>

      <div className="controls">
        <label className="amount">
          <span aria-hidden="true">{prefix}</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            aria-label={mode === "send" ? `Amount you send in ${currency}` : "Naira they should receive"}
            value={displayAmount}
            onChange={(e) => setAmountText(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 8))}
          />
        </label>

        <fieldset className="corridors">
          <legend className="sr-only">Sending from</legend>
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
                {money(meta.symbol, amount)} sent from {FROM_PLACE[currency]} arrives as
              </p>
              <span className="note-figure">{naira(Math.round(shown))}</span>
              <p className="note-meta">
                <span>
                  Best right now: <strong>{best.provider}</strong>
                </span>
                {runnerUp && (
                  <span>
                    {naira(best.received - runnerUp.received)} more than {runnerUp.provider}
                  </span>
                )}
                <span>Rate {naira(best.rate, 2)}</span>
              </p>
            </>
          ) : (
            <>
              <p className="note-lead">
                To get {naira(amount)} to Nigeria from {FROM_PLACE[currency]}, you pay
              </p>
              <span className="note-figure">{money(meta.symbol, shown)}</span>
              <p className="note-meta">
                <span>
                  Cheapest right now: <strong>{best.provider}</strong>
                </span>
                {runnerUp && (
                  <span>
                    {money(meta.symbol, runnerUp.pay - best.pay)} less than {runnerUp.provider}
                  </span>
                )}
                <span>Rate {naira(best.rate, 2)}</span>
              </p>
            </>
          )
        ) : (
          <>
            <p className="note-lead">Checking {currency} to naira rates</p>
            <span className="note-figure">{mode === "send" ? "₦…" : `${meta.symbol}…`}</span>
          </>
        )}
      </section>

      <section className="board" aria-labelledby="board-title">
        <div className="board-head">
          <h2 id="board-title">
            {mode === "send" ? "Every provider, most naira first" : "Every provider, cheapest first"}
          </h2>
          <div>
            <p className="live">
              <span className="live-dot" data-busy={busy} aria-hidden="true" />
              {busy || !data ? "Updating" : `Updated ${ago(data.fetchedAt, now)}`}
            </p>
            {data?.midMarket && matches && <p>Mid-market rate {naira(data.midMarket, 2)}</p>}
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
              const vsMid =
                data?.midMarket && q.pay > 0 ? (q.received / (q.pay * data.midMarket) - 1) * 100 : null;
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
                    {mode === "send" ? naira(q.received) : money(meta.symbol, q.pay)}
                    <small>
                      {mode === "send" ? "They get" : "You pay"}
                      {vsMidText && `, ${vsMidText}`}
                    </small>
                  </span>
                  <span className="details">
                    <span className="cell">
                      <span className="k">Rate</span>
                      {naira(q.rate, 2)}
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

      <RateHistory currency={currency} />
    </>
  );
}

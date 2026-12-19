"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { CA, GB, NG, US } from "country-flag-icons/react/1x1";
import { PauseIcon, PlayIcon } from "@phosphor-icons/react";
import type { Currency, RatesResult } from "@/lib/currencies";

// Same base as the rate board: the site root on the live site, NEXT_PUBLIC_API_BASE for local dev.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "/";
const CYCLE_MS = 3500;

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };
type Best = { currency: Currency; provider: string; rate: number };

const CORRIDORS: { currency: Currency; label: string; symbol: string; Flag: typeof GB }[] = [
  { currency: "GBP", label: "Pounds to naira", symbol: "£", Flag: GB },
  { currency: "USD", label: "Dollars to naira", symbol: "$", Flag: US },
  { currency: "CAD", label: "Canadian dollars to naira", symbol: "C$", Flag: CA },
];

const nairaRate = (n: number) =>
  "₦" + n.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const kobo = (n: number) => "." + n.toFixed(2).split(".")[1];

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Sign-up card for the daily 8am rates email, with today's live best rates floating over the photo. */
export function DailyEmail() {
  const [rates, setRates] = useState<Best[] | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [front, setFront] = useState(0);
  // null until the visitor presses the button; until then, people who ask for less motion start paused.
  const [userPaused, setUserPaused] = useState<boolean | null>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const paused = userPaused ?? reducedMotion;
  const [inView, setInView] = useState(false);
  const mediaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      CORRIDORS.map(({ currency }) =>
        fetch(`${API_BASE}api/rates.php?from=${currency}&mode=send&amount=500`, { signal: controller.signal })
          .then((r) => (r.ok ? (r.json() as Promise<RatesResult>) : null))
          .then((data): Best | null => {
            const top = data?.quotes[0];
            return top ? { currency, provider: top.provider, rate: top.rate } : null;
          })
          .catch(() => null),
      ),
    ).then((list) => {
      if (controller.signal.aborted) return;
      const found = list.filter((b): b is Best => b !== null);
      setRates(found.length ? found : null);
    });
    return () => controller.abort();
  }, []);

  // Only cycle while the card is on screen.
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const count = rates?.length ?? 0;
  useEffect(() => {
    if (paused || !inView || count < 2) return;
    const id = window.setInterval(() => setFront((i) => (i + 1) % count), CYCLE_MS);
    return () => window.clearInterval(id);
  }, [paused, inView, count]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const website = (new FormData(e.currentTarget).get("website") as string) ?? "";
    setStatus({ kind: "sending" });
    try {
      const res = await fetch(`${API_BASE}api/subscribe.php`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, website }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        setStatus({ kind: "sent" });
      } else {
        setStatus({ kind: "error", message: body.error ?? "Something went wrong. Please try again." });
      }
    } catch {
      setStatus({ kind: "error", message: "We couldn’t reach the server. Check your connection and try again." });
    }
  }

  return (
    <section className="shell daily" id="daily-email" aria-labelledby="daily-title">
      <div className="daily-card" data-reveal="">
        <div className="daily-copy">
          <h2 id="daily-title">Get the best rate every morning</h2>
          <p className="daily-lede">
            Wake up to the best naira rates in your inbox, every day at 8am UK time.
          </p>

          {status.kind === "sent" ? (
            <p className="daily-done" role="status">
              Check your inbox for <strong>{email}</strong> and confirm your address. The first email
              arrives the next morning.
            </p>
          ) : (
            <form className="daily-form" onSubmit={onSubmit}>
              <label htmlFor="daily-email-input">Email address</label>
              <div className="daily-field">
                <input
                  id="daily-email-input"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  maxLength={254}
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={status.kind === "error"}
                  aria-describedby="daily-help"
                />
                <button type="submit" disabled={status.kind === "sending"}>
                  {status.kind === "sending" ? "Sending…" : "Subscribe"}
                </button>
              </div>
              {/* Left empty by people; bots that fill every field are ignored. */}
              <input className="hp" type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
              <p id="daily-help" className={status.kind === "error" ? "daily-error" : "daily-help"} role="status">
                {status.kind === "error" ? status.message : "Free. Unsubscribe from any email."}
              </p>
            </form>
          )}
        </div>

        <div className="daily-media" ref={mediaRef}>
          {/* Static export: next/image can't resize here, so both sizes are listed by hand. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="daily-photo"
            src="/images/woman-coffee-phone-900.webp"
            srcSet="/images/woman-coffee-phone-600.webp 600w, /images/woman-coffee-phone-900.webp 900w, /images/woman-coffee-phone-1200.webp 1200w"
            sizes="(max-width: 860px) 100vw, 600px"
            width={1200}
            height={1800}
            loading="lazy"
            alt="A woman smiling at her phone over a morning coffee"
          />

          {rates && rates.length > 0 && (
            <>
              {/* Today's live best rate for each currency, one card at a time (Wise reference). */}
              <ul className="rate-stack" aria-label="Today's best rates">
                {rates.map((r, i) => {
                  const c = CORRIDORS.find((x) => x.currency === r.currency)!;
                  const pos =
                    i === front ? "front" : i === (front + 1) % count ? "back" : "gone";
                  return (
                    <li key={r.currency} className="rate-card" data-pos={pos} aria-hidden={pos !== "front"}>
                      <span className="rate-card-pair">
                        <span className="rate-card-flags" aria-hidden="true">
                          <c.Flag />
                          <NG />
                        </span>
                        {c.label}
                      </span>
                      <span className="rate-card-amount">
                        {nairaRate(r.rate)}
                        <small>{kobo(r.rate)}</small>
                      </span>
                      <span className="rate-card-note">
                        per {c.symbol}1 with {r.provider}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {count > 1 && (
                <button
                  type="button"
                  className="rate-stack-toggle"
                  onClick={() => setUserPaused(!paused)}
                  aria-label={paused ? "Play the rate cards" : "Pause the rate cards"}
                >
                  {paused ? <PlayIcon size={16} weight="fill" /> : <PauseIcon size={16} weight="fill" />}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

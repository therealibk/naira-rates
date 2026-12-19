"use client";

import { useEffect, useState } from "react";
import { ArrowUpRightIcon } from "@phosphor-icons/react";
import { GB, NG } from "country-flag-icons/react/1x1";
import { providerInfo } from "@/lib/providers";
import type { Quote, RatesResult } from "@/lib/currencies";

// Same base as the rate board: the site root on the live site, NEXT_PUBLIC_API_BASE for local dev.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "/";

// Cards are about 400px wide on desktop and up to 29rem when stacked.
const PHOTO_SIZES = "(max-width: 960px) min(calc(100vw - 3.5rem), 29rem), 400px";

const naira = (n: number) => "₦" + Math.round(n).toLocaleString("en-GB");

function Logo({ name }: { name: string }) {
  const info = providerInfo(name);
  if (!info) {
    return <span className="plogo plogo-initials hw-logo">{name.slice(0, 1)}</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="plogo hw-logo" data-look={info.look} src={info.logo} alt="" width={28} height={28} />;
}

/** How it works (Leedlime reference): three photo cards, each with a live piece of the site on it. */
export function HowItWorks() {
  const [top, setTop] = useState<Quote[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}api/rates.php?from=GBP&mode=send&amount=500`, { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<RatesResult>) : Promise.reject()))
      .then((data) => setTop(data.quotes.slice(0, 2)))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const [first, second] = top ?? [];

  return (
    <section className="shell how" id="how" aria-labelledby="how-title">
      <h2 id="how-title" data-reveal="">Three steps to the most naira.</h2>

      <ol className="how-steps">
        <li className="how-step" data-reveal="">
          <div className="how-visual">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="how-photo" src="/images/how-1-laptop-900.webp" srcSet="/images/how-1-laptop-600.webp 600w, /images/how-1-laptop-900.webp 900w" sizes={PHOTO_SIZES} alt="" width={900} height={598} loading="lazy" style={{ objectPosition: "60% 40%" }} />
            <div className="how-float how-float-pill" aria-hidden="true">
              <span className="hw-flags">
                <GB />
                <NG />
              </span>
              You send £500
            </div>
          </div>
          <h3>Enter an amount</h3>
          <p>Pick pounds, dollars or Canadian dollars, sending to or from Nigeria.</p>
        </li>

        <li className="how-step" data-reveal="">
          <div className="how-visual">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="how-photo" src="/images/how-2-lagos-900.webp" srcSet="/images/how-2-lagos-600.webp 600w, /images/how-2-lagos-900.webp 900w" sizes={PHOTO_SIZES} alt="" width={900} height={675} loading="lazy" />
            {first && (
              <div className="how-float how-float-rows" aria-hidden="true">
                {[first, second].filter(Boolean).map((q, i) => (
                  <div className="hw-row" key={q!.provider}>
                    <Logo name={q!.provider} />
                    <span className="hw-name">{q!.provider}</span>
                    <span className="hw-amount">{naira(q!.received)}</span>
                    {i === 0 ? (
                      <span className="hw-badge">Best</span>
                    ) : (
                      <span className="hw-badge hw-badge-less">{naira(first.received - q!.received)} less</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <h3>We rank every app</h3>
          <p>Live rates from every app, with fees counted. The most naira comes first.</p>
        </li>

        <li className="how-step" data-reveal="">
          <div className="how-visual">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="how-photo" src="/images/how-3-phone-900.webp" srcSet="/images/how-3-phone-600.webp 600w, /images/how-3-phone-900.webp 900w" sizes={PHOTO_SIZES} alt="" width={900} height={600} loading="lazy" style={{ objectPosition: "70% 30%" }} />
            {first && (
              <div className="how-float how-float-send" aria-hidden="true">
                <div className="hw-send-top">
                  <Logo name={first.provider} />
                  <span>
                    <strong>{naira(first.received)}</strong> arrives
                  </span>
                </div>
                <span className="hw-go">
                  Go to {first.provider}
                  <ArrowUpRightIcon size={13} weight="bold" />
                </span>
              </div>
            )}
          </div>
          <h3>Send with the winner</h3>
          <p>Open the app, check the final amount, then send.</p>
        </li>
      </ol>

      <p className="how-note">
        Rates come from each app&apos;s public website or rate feed. Western Union and Xoom come through
        Wise&apos;s feed, and Remitly and WorldRemit through NALA&apos;s, without their fee. Apps that
        don&apos;t publish a fee show &ldquo;Not listed&rdquo;. Going from Nigeria, Eversend takes its fee
        from what arrives. New-customer offers are noted but not ranked.
      </p>
    </section>
  );
}

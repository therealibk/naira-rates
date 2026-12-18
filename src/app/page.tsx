import Link from "next/link";
import { Suspense } from "react";
import { RateBoard } from "@/components/RateBoard";
import { getRates } from "@/lib/rates";

async function LiveRates() {
  const initial = await getRates("GBP", "send", 500);
  return <RateBoard initial={initial} />;
}

function Loading() {
  return (
    <section className="note" aria-busy="true">
      <p className="note-lead">Checking today&apos;s naira rates</p>
      <span className="note-figure">₦…</span>
    </section>
  );
}

export default function Home() {
  return (
    <>
      <header className="shell masthead">
        <Link className="wordmark" href="/">
          Naira Rates
        </Link>
        <span className="live">UK, US and Canada to Nigeria</span>
      </header>

      <main className="shell">
        <section className="hero">
          <h1 className="headline">Who gives your family the most naira today?</h1>
          <Suspense fallback={<Loading />}>
            <LiveRates />
          </Suspense>
        </section>

        <footer className="fine">
          <div>
            <h3>How these rates are checked</h3>
            <p>
              Rates come from each provider&apos;s public price calculator and refresh every couple of
              minutes. Some providers are checked through Wise&apos;s public comparison feed, which
              updates them less often, so each row shows when its rate was last checked.
            </p>
          </div>
          <div>
            <h3>What the amounts include</h3>
            <p>
              &ldquo;You pay&rdquo; is the total you send, fee included. &ldquo;They get&rdquo; is the
              naira that lands after the fee, at the standard rate. New-customer offers are noted under
              the provider but not used for the ranking.
            </p>
          </div>
          <div>
            <h3>Before you send</h3>
            <p>
              Rates move through the day and can differ by payout method. Confirm the final amount in
              the provider&apos;s app before you pay. Naira Rates is not affiliated with any provider.
            </p>
          </div>
        </footer>
      </main>
    </>
  );
}

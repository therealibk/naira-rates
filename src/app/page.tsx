import Link from "next/link";
import { RateBoard } from "@/components/RateBoard";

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
          <RateBoard />
        </section>

        <footer className="fine">
          <div>
            <h3>How these rates are checked</h3>
            <p>
              Rates are read from each provider&apos;s public website or rate feed and refresh every
              couple of minutes. Western Union and Xoom come through Wise&apos;s public comparison feed,
              which updates them less often, so each row shows when its rate was last checked.
            </p>
          </div>
          <div>
            <h3>What the amounts include</h3>
            <p>
              &ldquo;You pay&rdquo; is the total you send, fee included. &ldquo;They get&rdquo; is the
              naira that lands after the fee, at the standard rate. Pesa and Taptap Send don&apos;t
              publish a fee, so they show &ldquo;No fee listed&rdquo; and count as fee-free. New-customer
              offers are noted under the provider but not used for the ranking.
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

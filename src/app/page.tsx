import Link from "next/link";
import { RateBoard } from "@/components/RateBoard";

export default function Home() {
  return (
    <>
      <header className="shell masthead">
        <Link className="wordmark" href="/">
          Naira Rates
        </Link>
      </header>

      <main className="shell">
        <section className="hero">
          {/* Static export: next/image can't resize here, so both sizes are listed by hand. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="hero-photo"
            src="/images/woman-phone-700.jpg"
            srcSet="/images/woman-phone-700.jpg 700w, /images/woman-phone-1400.jpg 1400w"
            sizes="(max-width: 1200px) 100vw, 1200px"
            width={1400}
            height={2100}
            fetchPriority="high"
            alt="A woman smiling at her phone"
          />
          <h1 className="headline">Who gives you the most naira today?</h1>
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
              &ldquo;You pay&rdquo; is the total you send, fee included. &ldquo;They get&rdquo; is what
              lands after the fee, at the standard rate. Pesa, Taptap Send, NALA and BOSS Money don&apos;t
              publish a fee, so they show &ldquo;No fee listed&rdquo; and count as fee-free. Remitly and WorldRemit block automated checks, so their rates come from
              NALA&apos;s public feed and are marked &ldquo;via NALA&rdquo;, without their fee. Going from Nigeria,
              Eversend takes its fee from the pounds or dollars that arrive. New-customer offers are
              noted under the provider but not used for the ranking.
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

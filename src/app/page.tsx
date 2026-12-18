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
          <h1 className="headline">Who gives your family the most naira today?</h1>
          <RateBoard />
        </section>

        <figure className="photo-band">
          {/* Static export: next/image can't resize here, so both sizes are listed by hand. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/hands-phone-1000.jpg"
            srcSet="/images/hands-phone-1000.jpg 1000w, /images/hands-phone-2000.jpg 2000w"
            sizes="(max-width: 1200px) 100vw, 1200px"
            width={2000}
            height={1333}
            loading="lazy"
            decoding="async"
            alt="Close-up of hands holding a phone, with bright patterned fabric behind"
          />
          <figcaption>
            Photo by{" "}
            <a href="https://unsplash.com/@brandbymide" rel="noopener">
              Olumide Bamgbelu
            </a>{" "}
            on{" "}
            <a href="https://unsplash.com/photos/Ciba8rvHYng" rel="noopener">
              Unsplash
            </a>
          </figcaption>
        </figure>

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

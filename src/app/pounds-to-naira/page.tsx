import type { Metadata } from "next";
import { RateBoard } from "@/components/RateBoard";
import { RatesSnapshot } from "@/components/RatesSnapshot";
import { RouteGuide, faqSchema, type Faq } from "@/components/RouteGuide";
import { HowItWorks } from "@/components/HowItWorks";
import { DailyEmail } from "@/components/DailyEmail";
import { SiteFooter } from "@/components/SiteFooter";
import { Reveal } from "@/components/Reveal";

const PATH = "/pounds-to-naira/";
const URL = `https://bestnairarates.com${PATH}`;
const TITLE = "Pounds to Naira Today: Best GBP to NGN Transfer Rates | Best Naira Rates";
const DESCRIPTION =
  "Compare today's pound to naira transfer rates across money transfer apps, ranked by how much naira arrives in Nigeria after fees. Checked every 15 minutes.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: {
    type: "website",
    url: URL,
    siteName: "Best Naira Rates",
    title: "Pounds to naira today | Best Naira Rates",
    description: DESCRIPTION,
  },
};

const GUIDE = [
  "The pound to naira rate in the news is the mid-market rate. Money transfer apps set their own rate, usually a little below it and now and then above it, and some add a fee. What lands in Nigeria depends on both.",
  "This page ranks every app we can read by how much naira arrives for the pounds you send, with any published fee already taken off. A higher rate with a fee can lose to a lower rate with no fee, so compare the amount they get.",
  "Rates move through the day, and new-customer offers are noted but not ranked. Before you pay, check the final amount in the app.",
];

const FAQS: Faq[] = [
  {
    q: "Which app gives the most naira for pounds today?",
    a: "It changes through the day. The table above shows the app that gives the most naira for £500 right now, and the comparison at the top ranks every app for the amount you type.",
  },
  {
    q: "Are transfer fees included?",
    a: "Yes. Where an app publishes its fee, it is taken off before ranking, so the list is sorted by what arrives. Apps that don't publish a fee show “Not listed”, so check the fee in the app.",
  },
  {
    q: "What is the mid-market rate?",
    a: "It is the rate banks and currency markets trade at before any app adds its margin. It is shown above the list as a reference. Most apps pay a little less than it, and a few pay more.",
  },
  {
    q: "How often are pound to naira rates updated?",
    a: "The comparison refreshes every minute while the page is open, and the table of rates by app is rewritten every 15 minutes.",
  },
  {
    q: "Which apps are compared?",
    a: "Every app whose pound to naira rate we can read automatically from its public website or rate feed. Apps we can't read yet are listed under the comparison.",
  },
  {
    q: "Does Best Naira Rates send money?",
    a: "No. It compares rates and links to each app, and you send the money in the app itself. Best Naira Rates is not affiliated with any provider.",
  },
];

const BREADCRUMBS = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Best Naira Rates", item: "https://bestnairarates.com/" },
    { "@type": "ListItem", position: 2, name: "Pounds to naira", item: URL },
  ],
};

export default function PoundsToNaira() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([faqSchema(FAQS), BREADCRUMBS]) }}
      />

      <RateBoard
        heading="Pounds to naira today"
        intro="Compare live pound to naira transfer rates from money transfer apps, ranked by how much arrives in Nigeria after fees."
        photo={
          /* Static export: next/image can't resize here, so the sizes are listed by hand. */
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            className="hero-photo"
            src="/images/man-tie-phone-1200.webp"
            srcSet="/images/man-tie-phone-1200.webp 1200w, /images/man-tie-phone-1600.webp 1600w, /images/man-tie-phone-2400.webp 2400w"
            sizes="100vw"
            width={2400}
            height={1600}
            fetchPriority="high"
            alt="A man in a shirt and tie smiling at his phone"
          />
        }
      />

      <RatesSnapshot id="gbp-rates-today" title="Pound to naira rates by app today" />

      <RouteGuide
        title="How to get the most naira for your pounds"
        paragraphs={GUIDE}
        faqTitle="Pounds to naira questions"
        faqs={FAQS}
      />

      <HowItWorks />

      <DailyEmail />

      <SiteFooter />

      <Reveal />
    </>
  );
}

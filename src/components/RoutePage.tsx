import type { Metadata } from "next";
import { RateBoard } from "@/components/RateBoard";
import routeStyles from "@/components/RouteRates.module.css";
import { RatesSnapshot } from "@/components/RatesSnapshot";
import { RouteGuide, faqSchema, type Faq, type GuidePoint } from "@/components/RouteGuide";
import { HowItWorks } from "@/components/HowItWorks";
import { DailyEmail } from "@/components/DailyEmail";
import { SiteFooter } from "@/components/SiteFooter";
import { Reveal } from "@/components/Reveal";
import { ROUTES, cap, routeName, routePath, type Route, type RouteSlug } from "@/lib/routes";

/*
 * One template for the six route pages (/pounds-to-naira/, /naira-to-dollars/ and so on).
 * Layout as agreed on /pounds-to-naira/: the live board, today's figures beside the top apps
 * (Monarch-style list card), three guide points with a photo (Qonto-style), questions, then the
 * shared sections. All copy comes from the route's names in src/lib/routes.ts.
 */

const SITE = "https://bestnairarates.com";

/** Title case for the <title>, keeping "to" small: "Naira to Canadian Dollars". */
const titleCase = (s: string) => s.replace(/\b[a-z]\w*/g, (w) => (w === "to" ? w : w.charAt(0).toUpperCase() + w.slice(1)));

/** "pound to naira" or "naira to pound". */
const pair = (r: Route) => (r.dir === "in" ? `${r.one} to naira` : `naira to ${r.one}`);

/** What the money is counted in when it arrives: "naira", or "pounds". */
const arrives = (r: Route) => (r.dir === "in" ? "naira" : r.many);

function description(r: Route) {
  return r.dir === "in"
    ? `Compare today's ${pair(r)} transfer rates across money transfer apps, ranked by how much naira arrives in Nigeria after fees. Checked every 15 minutes.`
    : `Compare today's ${pair(r)} transfer rates across money transfer apps, ranked by how much arrives in ${r.place} after fees. Checked every 15 minutes.`;
}

export function routeMetadata(slug: RouteSlug): Metadata {
  const r = ROUTES[slug];
  const name = routeName(r);
  const codes = r.dir === "in" ? `${r.currency} to NGN` : `NGN to ${r.currency}`;
  return {
    title: `${titleCase(name)} Today: Best ${codes} Transfer Rates | Best Naira Rates`,
    description: description(r),
    alternates: { canonical: routePath(slug) },
    openGraph: {
      type: "website",
      url: `${SITE}${routePath(slug)}`,
      siteName: "Best Naira Rates",
      title: `${name} today | Best Naira Rates`,
      description: description(r),
      images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Best Naira Rates: who gives you the most naira today?" }],
    },
  };
}

function guide(r: Route): GuidePoint[] {
  if (r.dir === "in") {
    return [
      {
        icon: "scales",
        title: "Rate and fee both count",
        text: `The ${pair(r)} rate in the news is the mid-market rate. Money transfer apps set their own rate, usually a little below it and now and then above it, and some add a fee. What lands in Nigeria depends on both.`,
      },
      {
        icon: "ranking",
        title: "Ranked by what arrives",
        text: `This page ranks every app we can read by how much naira arrives for the ${r.many} you send, with any published fee already taken off. A higher rate with a fee can lose to a lower rate with no fee, so compare the amount they get.`,
      },
      {
        icon: "check",
        title: "Check before you pay",
        text: "Rates move through the day, and new-customer offers are noted but not ranked. Before you pay, check the final amount in the app.",
      },
    ];
  }
  return [
    {
      icon: "scales",
      title: "Rate and fee both count",
      text: `The ${pair(r)} rate in the news is the mid-market rate. Apps that send money out of Nigeria set their own rate, usually asking a little more naira per ${r.one} than it, and some take a fee from what arrives. What lands in ${r.place} depends on both.`,
    },
    {
      icon: "ranking",
      title: "Ranked by what arrives",
      text: `This page ranks every app we can read by how many ${r.many} arrive for the naira you send, with any published fee already taken off. A better rate with a fee can lose to a weaker rate with no fee, so compare the amount they get.`,
    },
    {
      icon: "check",
      title: "Check before you pay",
      text: "Rates move through the day, and new-customer offers are noted but not ranked. Before you pay, check the final amount in the app.",
    },
  ];
}

function faqs(r: Route): Faq[] {
  const most = arrives(r);
  return [
    {
      q: r.dir === "in" ? `Which app gives the most naira for ${r.many} today?` : `Which app gives the most ${r.many} for naira today?`,
      a: `It changes through the day. The list of rates by app shows the app that gives the most ${most} for ${r.sample} right now, and the comparison at the top ranks every app for the amount you type.`,
    },
    {
      q: "Are transfer fees included?",
      a:
        r.dir === "in"
          ? "Yes. Where an app publishes its fee, it is taken off before ranking, so the list is sorted by what arrives. Apps that don't publish a fee show “Not listed”, so check the fee in the app."
          : `Yes. Where an app publishes its fee, it is taken off the ${r.many} that arrive before ranking, so the list is sorted by what arrives. Apps that don't publish a fee show “Not listed”, so check the fee in the app.`,
    },
    {
      q: "What is the mid-market rate?",
      a:
        r.dir === "in"
          ? "It is the rate banks and currency markets trade at before any app adds its margin. It is shown above the list as a reference. Most apps pay a little less than it, and a few pay more."
          : `It is the rate banks and currency markets trade at before any app adds its margin. It is shown above the list as a reference. Most apps ask a little more naira per ${r.one} than it.`,
    },
    {
      q: `How often are ${pair(r)} rates updated?`,
      a: "The comparison refreshes every minute while the page is open, and the list of rates by app is rewritten every 15 minutes.",
    },
    {
      q: "Which apps are compared?",
      a: `Every app whose ${pair(r)} rate we can read automatically from its public website or rate feed. Apps we can't read yet are listed under the comparison.`,
    },
    {
      q: "Does Best Naira Rates send money?",
      a: "No. It compares rates and links to each app, and you send the money in the app itself. Best Naira Rates is not affiliated with any provider.",
    },
  ];
}

export function RoutePage({ slug }: { slug: RouteSlug }) {
  const r = ROUTES[slug];
  const name = routeName(r);
  const url = `${SITE}${routePath(slug)}`;
  const qs = faqs(r);
  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Best Naira Rates", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name, item: url },
    ],
  };
  const intro =
    r.dir === "in"
      ? `Compare live ${pair(r)} transfer rates from money transfer apps, ranked by how much arrives in Nigeria after fees.`
      : `Compare live ${pair(r)} transfer rates from money transfer apps, ranked by how much arrives in ${r.place} after fees.`;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([faqSchema(qs), breadcrumbs]) }}
      />

      <RateBoard
        heading={`${name} today`}
        intro={intro}
        startCurrency={r.currency}
        startDir={r.dir}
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

      <RatesSnapshot
        id={`${r.dir === "in" ? r.currency.toLowerCase() : `ngn-${r.currency.toLowerCase()}`}-rates-today`}
        title={`${cap(pair(r))} rates by app today`}
        className={routeStyles.root}
      />

      <RouteGuide
        title={r.dir === "in" ? `How to get the most naira for your ${r.many}` : `How to get the most ${r.many} for your naira`}
        points={guide(r)}
        photo={
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src="/images/woman-yellow-phone-1200.webp"
            srcSet="/images/woman-yellow-phone-800.webp 800w, /images/woman-yellow-phone-1200.webp 1200w, /images/woman-yellow-phone-1800.webp 1800w"
            sizes="(min-width: 1280px) 1232px, calc(100vw - 48px)"
            width={1800}
            height={900}
            loading="lazy"
            alt=""
          />
        }
        faqTitle={`${name} questions`}
        faqs={qs}
      />

      <HowItWorks />

      <DailyEmail />

      <SiteFooter />

      <Reveal />
    </>
  );
}

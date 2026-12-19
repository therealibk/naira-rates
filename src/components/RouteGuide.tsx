import type { ReactNode } from "react";
import { CheckCircleIcon, RankingIcon, ScalesIcon } from "@phosphor-icons/react/ssr";
import styles from "./RouteGuide.module.css";

export type Faq = { q: string; a: string };
export type GuidePoint = { icon: "scales" | "ranking" | "check"; title: string; text: string };

const ICONS = { scales: ScalesIcon, ranking: RankingIcon, check: CheckCircleIcon };

/*
 * The written part of a route page (/pounds-to-naira/ and later ones): three short points side by
 * side with a wide photo under them (in the style of Qonto's three columns), then common questions. The same questions go into the page's FAQPage data word for word, so
 * pass the same array to faqSchema().
 */
export function RouteGuide({
  title,
  points,
  photo,
  faqTitle,
  faqs,
}: {
  title: string;
  points: GuidePoint[];
  photo: ReactNode;
  faqTitle: string;
  faqs: Faq[];
}) {
  return (
    <section className={`shell ${styles.root}`} aria-labelledby="guide-title">
      <div className={styles.guide}>
        <h2 id="guide-title">{title}</h2>
        <ul className={styles.points}>
          {points.map(({ icon, title: t, text }) => {
            const Icon = ICONS[icon];
            return (
              <li key={t}>
                <span className={styles.icon} aria-hidden="true">
                  <Icon size={24} weight="regular" />
                </span>
                <h3>{t}</h3>
                <p>{text}</p>
              </li>
            );
          })}
        </ul>
        <div className={styles.photo}>{photo}</div>
      </div>

      <div className={styles.faq}>
        <h2>{faqTitle}</h2>
        {faqs.map((f) => (
          <details key={f.q}>
            <summary>
              <span>{f.q}</span>
              <span className={styles.plus} aria-hidden="true" />
            </summary>
            <p>{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** FAQPage structured data built from the same questions the page shows. */
export function faqSchema(faqs: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

import styles from "./RouteGuide.module.css";

export type Faq = { q: string; a: string };

/*
 * The written part of a route page (/pounds-to-naira/ and later ones): a short guide, then
 * common questions. The same questions go into the page's FAQPage data word for word, so
 * pass the same array to faqSchema().
 */
export function RouteGuide({
  title,
  paragraphs,
  faqTitle,
  faqs,
}: {
  title: string;
  paragraphs: string[];
  faqTitle: string;
  faqs: Faq[];
}) {
  return (
    <section className={`shell ${styles.root}`} aria-labelledby="guide-title">
      <div className={styles.guide}>
        <h2 id="guide-title">{title}</h2>
        {paragraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>

      <div className={styles.faq}>
        <h2>{faqTitle}</h2>
        <dl>
          {faqs.map((f) => (
            <div key={f.q}>
              <dt>{f.q}</dt>
              <dd>{f.a}</dd>
            </div>
          ))}
        </dl>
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

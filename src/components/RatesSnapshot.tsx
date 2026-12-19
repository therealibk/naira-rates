import styles from "./RatesSnapshot.module.css";

/*
 * A plain-HTML summary of today's best rates, so search engines (and anyone without JavaScript)
 * see real numbers in the page itself rather than only after the live board loads.
 *
 * The site is a static export, so this ships with a placeholder. On the server, api/cron.php
 * rewrites everything between the two markers in index.html every 15 minutes
 * (see api/snapshot.php). React never changes this HTML after load, so the server's copy stays.
 */
const PLACEHOLDER =
  "<!--snapshot:start--><p>Today's best rates appear here once they have been checked. " +
  "The comparison above always shows the live rates.</p><!--snapshot:end-->";

export function RatesSnapshot({
  id = "rates-today",
  title = "Best rates to send money to Nigeria today",
  className = "",
}: {
  id?: string;
  title?: string;
  /** Extra styles for the server-written HTML, e.g. the route pages' ranked list. */
  className?: string;
} = {}) {
  return (
    <section className={`shell ${styles.root} ${className}`} id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: PLACEHOLDER }} />
    </section>
  );
}

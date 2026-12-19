import { LogoMark } from "./Logo";
import { CookieSettingsLink } from "./CookieConsent";

/* Footer laid out after the AstroPay reference: link columns, then the logo, then the notice. */
const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "Send to Nigeria",
    links: [
      { label: "Pounds to naira", href: "/pounds-to-naira/" },
      { label: "Dollars to naira", href: "/dollars-to-naira/" },
      { label: "Canadian dollars to naira", href: "/canadian-dollars-to-naira/" },
    ],
  },
  {
    title: "Send from Nigeria",
    links: [
      { label: "Naira to pounds", href: "/naira-to-pounds/" },
      { label: "Naira to dollars", href: "/naira-to-dollars/" },
      { label: "Naira to Canadian dollars", href: "/naira-to-canadian-dollars/" },
    ],
  },
  {
    title: "Compare",
    links: [
      { label: "Every provider", href: "#board" },
      { label: "How it works", href: "#how" },
    ],
  },
  {
    title: "Contact",
    links: [
      { label: "contact@bestnairarates.com", href: "mailto:contact@bestnairarates.com" },
      { label: "Report a wrong rate", href: "mailto:contact@bestnairarates.com?subject=Wrong%20rate" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell">
        <nav className="footer-cols" aria-label="Footer">
          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h2>{col.title}</h2>
              <ul>
                {col.links.map((l) => (
                  <li key={l.href}>
                    <a href={l.href}>{l.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="footer-brand">
          <LogoMark size={36} />
          <span>Best Naira Rates</span>
          <a className="footer-top" href="#top">
            Back to top
          </a>
        </div>

        <p className="footer-legal">
          © {new Date().getFullYear()} Best Naira Rates. Rates are read from each provider&apos;s public website or
          rate feed and can change before you send. Best Naira Rates is not affiliated with any provider. Confirm the
          final amount in the provider&apos;s app before you pay.
        </p>
        <CookieSettingsLink />
      </div>
    </footer>
  );
}

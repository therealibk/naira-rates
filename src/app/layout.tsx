import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { CookieConsent } from "@/components/CookieConsent";

// Plus Jakarta Sans: closest free match to the Atlantic Money reference's Greycliff that also has the naira sign (₦).
// latin-ext carries ₦, which appears above the fold, so it is preloaded too.
const sans = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700", "800"],
});

const SITE = "https://bestnairarates.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: SITE,
    siteName: "Best Naira Rates",
    title: "Who gives you the most naira today? | Best Naira Rates",
    description:
      "Compare today's pound, dollar and Canadian dollar to naira transfer rates, ranked by how much arrives in Nigeria after fees.",
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Best Naira Rates: who gives you the most naira today?" }],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og.jpg"],
  },
  title: "Compare Pound, Dollar and CAD to Naira Rates Today | Best Naira Rates",
  description:
    "Compare today's pound, dollar and Canadian dollar to naira rates across money transfer apps, ranked by how much arrives in Nigeria after fees. Checked every 15 minutes.",
};

export const viewport: Viewport = {
  themeColor: "#F1F4EE",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={sans.variable}>
      <body>
        {children}
        <CookieConsent />
      </body>
    </html>
  );
}

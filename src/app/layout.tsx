import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans, IBM_Plex_Sans_Condensed } from "next/font/google";
import "./globals.css";

// latin-ext carries the naira sign (₦), which appears above the fold, so it is preloaded too.
const display = IBM_Plex_Sans_Condensed({
  variable: "--font-display",
  subsets: ["latin", "latin-ext"],
  weight: "700",
});

const sans = IBM_Plex_Sans({
  variable: "--font-sans",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
});

const SITE = "https://bestnairarates.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: SITE,
    siteName: "Best Naira Rates",
    title: "Who gives you the most naira today?",
    description:
      "Live pound, dollar and Canadian dollar to naira rates from money transfer apps, ranked by how much your recipient gets.",
  },
  title: "Naira Rates: who gives the most naira right now",
  description:
    "Live pound, dollar and Canadian dollar to naira rates from money transfer apps, ranked by how much your recipient gets in Nigeria.",
};

export const viewport: Viewport = {
  themeColor: "#F1F4EE",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${display.variable} ${sans.variable}`}>
      <body>{children}</body>
    </html>
  );
}

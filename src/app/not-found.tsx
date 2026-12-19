import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";

export const metadata = { title: "Page not found | Best Naira Rates" };

export default function NotFound() {
  return (
    <>
      <main className="shell not-found">
        <h1>Page not found</h1>
        <p>If you typed the web address, check it is correct.</p>
        <p>
          <Link href="/">Compare today&apos;s naira rates</Link>
        </p>
      </main>
      <SiteFooter />
    </>
  );
}

import { RateBoard } from "@/components/RateBoard";
import { SiteFooter } from "@/components/SiteFooter";
import { DailyEmail } from "@/components/DailyEmail";
import { HowItWorks } from "@/components/HowItWorks";
import { Reveal } from "@/components/Reveal";
import { RatesSnapshot } from "@/components/RatesSnapshot";

export default function Home() {
  return (
    <>
      <RateBoard
        photo={
          /* Static export: next/image can't resize here, so both sizes are listed by hand. */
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

      <RatesSnapshot />

      <HowItWorks />

      <DailyEmail />

      <SiteFooter />

      <Reveal />
    </>
  );
}

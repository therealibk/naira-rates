import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    // The live board loads its numbers from these two, so search engines may fetch them to render the page.
    rules: { userAgent: "*", allow: ["/", "/api/rates.php", "/api/history.php"], disallow: "/api/" },
    sitemap: "https://bestnairarates.com/sitemap.xml",
  };
}

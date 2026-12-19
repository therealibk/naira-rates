import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://bestnairarates.com/", changeFrequency: "hourly", priority: 1 },
    { url: "https://bestnairarates.com/pounds-to-naira/", changeFrequency: "hourly", priority: 0.9 },
  ];
}

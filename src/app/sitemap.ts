import type { MetadataRoute } from "next";
import { ROUTE_LIST, routePath } from "@/lib/routes";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://bestnairarates.com/", changeFrequency: "hourly", priority: 1 },
    ...ROUTE_LIST.map((r) => ({
      url: `https://bestnairarates.com${routePath(r.slug)}`,
      changeFrequency: "hourly" as const,
      priority: 0.9,
    })),
  ];
}

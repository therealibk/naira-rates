import type { Currency, Direction } from "./currencies";

/*
 * The six route pages, one per currency and direction. Each page's copy is built from these
 * names, so every page says the same things in the same words.
 * Keep the folders in step with SNAPSHOT_PAGES in public/api/snapshot.php, which writes each
 * page's list of rates by app.
 */
export type RouteSlug =
  | "pounds-to-naira"
  | "dollars-to-naira"
  | "canadian-dollars-to-naira"
  | "naira-to-pounds"
  | "naira-to-dollars"
  | "naira-to-canadian-dollars";

export type Route = {
  slug: RouteSlug;
  dir: Direction;
  currency: Currency;
  /** "pound", used as in "pound to naira rate". */
  one: string;
  /** "pounds", used as in "naira for your pounds". */
  many: string;
  /** "the UK", where the foreign currency is spent. */
  place: string;
  /** What the page opens with, e.g. "£500" or "₦500,000". */
  sample: string;
};

export const ROUTES: Record<RouteSlug, Route> = {
  "pounds-to-naira": { slug: "pounds-to-naira", dir: "in", currency: "GBP", one: "pound", many: "pounds", place: "the UK", sample: "£500" },
  "dollars-to-naira": { slug: "dollars-to-naira", dir: "in", currency: "USD", one: "dollar", many: "dollars", place: "the US", sample: "$500" },
  "canadian-dollars-to-naira": {
    slug: "canadian-dollars-to-naira",
    dir: "in",
    currency: "CAD",
    one: "Canadian dollar",
    many: "Canadian dollars",
    place: "Canada",
    sample: "C$500",
  },
  "naira-to-pounds": { slug: "naira-to-pounds", dir: "out", currency: "GBP", one: "pound", many: "pounds", place: "the UK", sample: "₦500,000" },
  "naira-to-dollars": { slug: "naira-to-dollars", dir: "out", currency: "USD", one: "dollar", many: "dollars", place: "the US", sample: "₦500,000" },
  "naira-to-canadian-dollars": {
    slug: "naira-to-canadian-dollars",
    dir: "out",
    currency: "CAD",
    one: "Canadian dollar",
    many: "Canadian dollars",
    place: "Canada",
    sample: "₦500,000",
  },
};

export const ROUTE_LIST = Object.values(ROUTES);

export const routePath = (slug: RouteSlug) => `/${slug}/`;

/** "Pounds to naira" or "Naira to pounds": the route's name in sentence case. */
export const routeName = (r: Route) =>
  r.dir === "in" ? `${cap(r.many)} to naira` : `Naira to ${r.many}`;

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

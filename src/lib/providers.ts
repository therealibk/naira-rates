/**
 * Logo and website for each provider, keyed by the name the API returns.
 * Logos are each provider's own app or site icon, from its own website, stored in public/logos.
 */
export type ProviderInfo = {
  url: string;
  logo: string;
  /** "dark": a light mark that needs a dark circle. "contain": shrink to fit instead of filling the circle. */
  look?: "dark" | "contain";
};

export const PROVIDERS: Record<string, ProviderInfo> = {
  Yolat: { url: "https://yolat.com", logo: "/logos/yolat.svg", look: "contain" },
  Prune: { url: "https://prunepayments.com", logo: "/logos/prune.png" },
  SendOva: { url: "https://sendova.co.uk", logo: "/logos/sendova.png" },
  "Cela Remit": { url: "https://www.celaremit.com", logo: "/logos/cela-remit.svg" },
  Pesa: { url: "https://www.pesa.co", logo: "/logos/pesa.png", look: "dark" },
  NALA: { url: "https://www.nala.com", logo: "/logos/nala.png" },
  Wise: { url: "https://wise.com", logo: "/logos/wise.png" },
  LemFi: { url: "https://lemfi.com", logo: "/logos/lemfi.png" },
  Paystro: { url: "https://www.paystro.com", logo: "/logos/paystro.png" },
  "Taptap Send": { url: "https://www.taptapsend.com", logo: "/logos/taptap-send.png" },
  OAPay: { url: "https://www.oapay.co", logo: "/logos/oapay.png" },
  Xe: { url: "https://www.xe.com", logo: "/logos/xe.png" },
  Sendwave: { url: "https://www.sendwave.com", logo: "/logos/sendwave.png" },
  WorldRemit: { url: "https://www.worldremit.com", logo: "/logos/worldremit.png" },
  "Western Union": { url: "https://www.westernunion.com", logo: "/logos/western-union.png" },
  Xoom: { url: "https://www.xoom.com", logo: "/logos/xoom.png" },
  Eversend: { url: "https://eversend.co", logo: "/logos/eversend.png" },
  CadRemit: { url: "https://cadremit.com", logo: "/logos/cadremit.png" },
  "BOSS Money": { url: "https://www.bossmoney.com", logo: "/logos/boss-money.png", look: "contain" },
  Remitly: { url: "https://www.remitly.com", logo: "/logos/remitly.png" },
};

export const providerInfo = (name: string): ProviderInfo | undefined => PROVIDERS[name];

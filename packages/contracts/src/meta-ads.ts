import type { DateRange } from "./dashboard-filters";

export const META_ADS_PERMISSION = "meta_ads.view";

export const META_PURCHASE_SOURCES = {
  website: { label: "Website purchases", costLabel: "Cost per website purchase" },
  all: { label: "All purchases", costLabel: "Cost per purchase" },
} as const;

export const META_LEAD_SOURCES = {
  instant_form: { label: "Meta Instant Form leads", costLabel: "Cost per Instant Form lead" },
  website: { label: "Website leads", costLabel: "Cost per website lead" },
  all: { label: "All leads", costLabel: "Cost per lead" },
} as const;

export interface MetaAdsPreferences {
  primary: "purchases" | "leads";
  purchaseSource: keyof typeof META_PURCHASE_SOURCES;
  leadSource: keyof typeof META_LEAD_SOURCES;
}

export const DEFAULT_META_ADS_PREFERENCES: MetaAdsPreferences = {
  primary: "purchases",
  purchaseSource: "website",
  leadSource: "instant_form",
};

export interface MetaAdsAccount {
  id: string;
  name: string;
  currency: string;
}

export interface MetaAdsSettings {
  configured: boolean;
  connection: "not_connected" | "connected" | "reauth_required";
  account: MetaAdsAccount | null;
  preferences: MetaAdsPreferences;
}

export interface MetaAdsMetrics {
  spend: number | null;
  impressions: number | null;
  linkClicks: number | null;
  linkCtr: number | null;
  costPerLinkClick: number | null;
  purchases: number | null;
  costPerPurchase: number | null;
  leads: number | null;
  costPerLead: number | null;
}

export interface MetaAdsCampaign { id: string; name: string }

export interface MetaAdsAdFollows {
  id: string;
  name: string;
  campaignName: string | null;
  instagramFollows: number | null;
}

export type MetaAdsReport =
  | { state: "setup_required" | "reauth_required" }
  | {
    state: "ready";
    account: MetaAdsAccount;
    period: DateRange;
    preferences: MetaAdsPreferences;
    totals: MetaAdsMetrics;
    campaignOptions: MetaAdsCampaign[];
    campaigns: Array<MetaAdsCampaign & MetaAdsMetrics>;
    daily: Array<{ date: string; purchases: number | null; leads: number | null }>;
  };

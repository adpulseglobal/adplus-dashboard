import type { DateRange } from "../../../../packages/contracts/src/dashboard-filters";
import type { MetaAdsAdFollows, MetaAdsMetrics, MetaAdsPreferences } from "../../../../packages/contracts/src/meta-ads";

export interface MetaInsightsRow {
  campaign_id?: string;
  campaign_name?: string;
  date_start?: string;
  spend?: string;
  impressions?: string;
  inline_link_clicks?: string;
  actions?: Array<{ action_type: string; value?: string }>;
}

export interface MetaAdFollowsInsightsRow {
  ad_id?: string;
  ad_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  instagram_profile_follow?: string;
}

const purchaseAction = {
  website: "offsite_conversion.fb_pixel_purchase",
  all: "omni_purchase",
} as const;
const leadAction = {
  instant_form: "leadgen.other",
  website: "offsite_conversion.fb_pixel_lead",
  all: "lead",
} as const;

export const NO_META_ACTIVITY: MetaAdsMetrics = {
  spend: 0, impressions: 0, linkClicks: 0, linkCtr: null, costPerLinkClick: null,
  purchases: 0, costPerPurchase: null, leads: 0, costPerLead: null,
};

function nonnegative(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function getMetaAdFollows(rows: MetaAdFollowsInsightsRow[]): MetaAdsAdFollows[] {
  return rows.flatMap((row) => row.ad_id ? [{
    id: row.ad_id,
    name: row.ad_name || row.ad_id,
    campaignName: row.campaign_name || null,
    instagramFollows: nonnegative(row.instagram_profile_follow),
  }] : []).sort((a, b) =>
    (b.instagramFollows ?? -1) - (a.instagramFollows ?? -1) || a.name.localeCompare(b.name),
  );
}

function actionCount(actions: MetaInsightsRow["actions"], actionType: string): number | null {
  const action = actions?.find((entry) => entry.action_type === actionType);
  return action ? nonnegative(action.value) : null;
}

function divide(numerator: number | null, denominator: number | null): number | null {
  return numerator !== null && denominator ? numerator / denominator : null;
}

export function getMetaMetrics(row: MetaInsightsRow | undefined, preferences: MetaAdsPreferences): MetaAdsMetrics {
  const spend = nonnegative(row?.spend);
  const impressions = nonnegative(row?.impressions);
  const linkClicks = nonnegative(row?.inline_link_clicks);
  const purchases = actionCount(row?.actions, purchaseAction[preferences.purchaseSource]);
  const leads = actionCount(row?.actions, leadAction[preferences.leadSource]);
  const linkClickRate = divide(linkClicks, impressions);
  return {
    spend, impressions, linkClicks, purchases, leads,
    linkCtr: linkClickRate === null ? null : linkClickRate * 100,
    costPerLinkClick: divide(spend, linkClicks),
    costPerPurchase: divide(spend, purchases),
    costPerLead: divide(spend, leads),
  };
}

export function buildMetaTrend(period: DateRange, rows: MetaInsightsRow[], preferences: MetaAdsPreferences) {
  if (!rows.length) return [];
  const byDate = new Map(rows.map((row) => [row.date_start, row]));
  const start = Date.parse(period.startDate);
  const end = Date.parse(period.endDate);
  const day = 86_400_000;
  return Array.from({ length: (end - start) / day + 1 }, (_, index) => {
    const date = new Date(start + index * day).toISOString().slice(0, 10);
    const { purchases, leads } = getMetaMetrics(byDate.get(date), preferences);
    return { date, purchases, leads };
  });
}

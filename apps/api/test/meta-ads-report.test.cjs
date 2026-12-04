const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const filename = join(__dirname, "../src/meta-ads/meta-ads-report.ts");
const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const report = { exports: {} };
new Function("exports", compiled)(report.exports);
const { buildMetaTrend, getMetaAdFollows, getMetaMetrics, NO_META_ACTIVITY } = report.exports;
const preferences = { primary: "purchases", purchaseSource: "website", leadSource: "instant_form" };

test("uses only the selected purchase and lead sources without combining overlapping action counts", () => {
  const row = {
    spend: "300", impressions: "12000", inline_link_clicks: "300",
    actions: [
      { action_type: "omni_purchase", value: "7" },
      { action_type: "offsite_conversion.fb_pixel_purchase", value: "5" },
      { action_type: "lead", value: "25" },
      { action_type: "leadgen.other", value: "20" },
      { action_type: "offsite_conversion.fb_pixel_lead", value: "5" },
    ],
  };
  assert.deepEqual(getMetaMetrics(row, preferences), {
    spend: 300, impressions: 12000, linkClicks: 300, linkCtr: 2.5, costPerLinkClick: 1,
    purchases: 5, costPerPurchase: 60, leads: 20, costPerLead: 15,
  });
  const totals = getMetaMetrics(row, { ...preferences, purchaseSource: "all", leadSource: "all" });
  assert.equal(totals.purchases, 7);
  assert.equal(totals.leads, 25);
});

test("keeps profile visits and grouped on-Meta leads out of purchase and Instant Form reporting", () => {
  const row = {
    spend: "1200", impressions: "12000", inline_link_clicks: "480",
    actions: [
      { action_type: "profile_visit_view", value: "350" },
      { action_type: "onsite_conversion.lead_grouped", value: "10" },
    ],
  };
  const totals = getMetaMetrics(row, preferences);
  assert.equal(totals.purchases, null);
  assert.equal(totals.leads, null);
  assert.equal(totals.costPerPurchase, null);
  assert.equal(totals.costPerLead, null);
  assert.equal(totals.linkCtr.toFixed(2), "4.00");
  assert.equal(totals.costPerLinkClick.toFixed(2), "2.50");
});

test("distinguishes missing conversion data from a zero and omits cost when the divisor is zero", () => {
  const totals = getMetaMetrics({
    spend: "100", impressions: "500", inline_link_clicks: "0",
    actions: [{ action_type: "offsite_conversion.fb_pixel_purchase", value: "0" }],
  }, preferences);
  assert.equal(totals.purchases, 0);
  assert.equal(totals.leads, null);
  assert.equal(totals.costPerPurchase, null);
  assert.equal(totals.costPerLinkClick, null);
  assert.equal(getMetaMetrics(undefined, preferences).leads, null);
  assert.equal(NO_META_ACTIVITY.leads, 0);
});

test("keeps missing delivery metrics and the rates that depend on them unavailable", () => {
  const withoutClicks = getMetaMetrics({ spend: "200", impressions: "1000" }, preferences);
  assert.equal(withoutClicks.linkClicks, null);
  assert.equal(withoutClicks.linkCtr, null);
  assert.equal(withoutClicks.costPerLinkClick, null);

  const withoutSpend = getMetaMetrics({
    inline_link_clicks: "4",
    actions: [{ action_type: "offsite_conversion.fb_pixel_purchase", value: "1" }],
  }, preferences);
  assert.equal(withoutSpend.spend, null);
  assert.equal(withoutSpend.impressions, null);
  assert.equal(withoutSpend.costPerLinkClick, null);
  assert.equal(withoutSpend.costPerPurchase, null);
});

test("keeps omitted dates unavailable and preserves explicit zeros in the daily trend", () => {
  const trend = buildMetaTrend({ startDate: "2026-10-01", endDate: "2026-10-03" }, [{
    date_start: "2026-10-02",
    actions: [{ action_type: "offsite_conversion.fb_pixel_purchase", value: "0" }],
  }], preferences);
  assert.deepEqual(trend, [
    { date: "2026-10-01", purchases: null, leads: null },
    { date: "2026-10-02", purchases: 0, leads: null },
    { date: "2026-10-03", purchases: null, leads: null },
  ]);
});

test("reports Instagram follows per ad and preserves missing counts and explicit zeros", () => {
  assert.deepEqual(getMetaAdFollows([
    { ad_id: "10", ad_name: "Profile visits ad", instagram_profile_visits: "90" },
    { ad_id: "11", instagram_profile_follow: "0" },
    { ad_id: "12", ad_name: "Product reel", campaign_name: "August launch", instagram_profile_follow: "17" },
    { instagram_profile_follow: "42" },
  ]), [
    { id: "12", name: "Product reel", campaignName: "August launch", instagramFollows: 17 },
    { id: "11", name: "11", campaignName: null, instagramFollows: 0 },
    { id: "10", name: "Profile visits ad", campaignName: null, instagramFollows: null },
  ]);
});

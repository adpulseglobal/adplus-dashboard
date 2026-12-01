# AdPulse Meta Ads v1 plan and review guide

AdPulse Phase 1 adds a dedicated Meta Ads section for one shared ad account. It uses the same dashboard template as Google Ads and shows campaign performance, purchases, and leads. The code is in the workspace. Live Meta authorization and validation against Ads Manager are pending.

## What you’ll see in AdPulse

- **Meta Ads in the sidebar.** Open the dedicated `/meta-ads` page to see the connected ad account, its currency, and the reporting date range.
- **Campaign reporting.** Filter by date range and campaign. The KPI cards, daily trend, and campaign table update together for the selected scope.
- **Delivery metrics.** Show spend, impressions, link clicks, link CTR, and cost per link click. Link CTR is link clicks divided by impressions, displayed as a percentage. Cost per link click is spend divided by link clicks.
- **Results.** Show purchases, leads, cost per purchase, and cost per lead. The primary result gets the prominent KPI and is the default daily trend. The secondary result gets its own KPI. Both results and their costs appear in the campaign table.

Phase 1 covers campaign-level reporting on the Meta Ads page. Purchase reporting covers purchase count and cost per purchase. Purchase value, ROAS, Overview integration, and ad-set or ad-level views are follow-up scope.

## What the Super Admin configures

The Super Admin connects or reconnects Meta in **Settings → Meta Ads** and selects the single ad account the system will use. The Super Admin grants a dedicated **Meta Ads view** permission by role. Google Ads access alone does not grant Meta Ads access. AdPulse enforces the Meta Ads permission in sidebar navigation, on direct visits to the report page, and in the reporting API.

| Setting | Planned behavior |
| --- | --- |
| Primary and secondary results | Choose Purchases or Leads for each position. The two positions use distinct metrics. The planned default is Purchases first and Leads second. The order applies to the whole account, including all campaigns. |
| Purchase source | Choose Website Purchases, All Purchases, or another source with a verifiable Ads Manager equivalent for the account. Other sources can include a mobile app, in-store sales, or business messaging when those events are tracked. |
| Lead source | Choose Website Leads, Meta Instant Form Leads, All Leads, or another source with a verifiable Ads Manager equivalent for the account. |

Source settings control the counts and cost metrics. Priority controls which result the page emphasizes. For example, the Super Admin can make Leads primary, use Meta Instant Form Leads as the lead source, and keep Website Purchases secondary. AdPulse will use explicit source labels wherever those results appear.

### Phase 1 defaults

- **Primary result:** Website Purchases, paired with Cost per Website Purchase.
- **Secondary result:** Meta Instant Form Leads, paired with cost per Instant Form lead. This default assumes the team uses Instant Forms for lead collection. If the ads manager confirms the team primarily reports website form submissions, the Super Admin will select Website Leads and Cost per Website Lead instead.

The ads manager will confirm the exact count and cost columns in Ads Manager before sign-off. If a matching cost column is unavailable, verify the cost using spend and the confirmed count for the same scope. Both sources remain configurable. AdPulse will offer source options whose API values can be validated against Ads Manager.

## How results and attribution work

A purchase is a tracked completed order. A lead can be a tracked website form submission or a Meta Instant Form submission. A person who requests a quote and later places an order can count once in each metric if Meta attributes both events to advertising. Overall purchase and lead counts each use the corresponding Meta metric for the chosen source. [Meta Pixel event reference](https://developers.facebook.com/documentation/meta-pixel/reference) · [Meta lead forms guide](https://en-gb.facebook.com/business/ads/ad-objectives/lead-generation/lead-ads-with-forms)

AdPulse v1 will match **standard Ads Manager columns** for the selected purchase and lead sources. Meta’s Insights API documents that reported attribution uses the ad set’s settings. Different ad sets can contribute results using different windows. Custom attribution comparison columns and an attribution-window selector are outside v1. [Meta Insights API guidance](https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices#discrepancy-with-ads-manager)

Cost per purchase and cost per lead divide spend by the corresponding attributed count for the same account, campaign, or date scope. A zero denominator displays a dash. A metric that Meta cannot provide is marked unavailable so reviewers can distinguish it from a true zero.

## How to review the dashboard before release

1. **Prepare an Ads Manager export.** Select the connected account and a completed date range with several active campaigns and tracked results. Use standard reporting columns for spend, impressions, link clicks, and the agreed purchase and lead sources. Include campaign IDs where available. Record the dates, account time zone, currency, and filters used. Capture the AdPulse figures close to the export time, since Meta can update recently reported results.
2. **Compare totals and campaign rows.** Use the same dates and campaign scope in both tools. Match rows by campaign ID where available. Check spend, impressions, link clicks, purchases, and leads, then verify link CTR and the costs per link click, purchase, and lead. Spot-check the daily trend on a date with activity.
3. **Exercise the filters and settings.** Select one campaign and confirm that the KPI cards, daily trend, and table reflect that campaign. Try a date range with no activity. Ask the Super Admin to swap the primary and secondary results and confirm the featured KPI and default trend change while the underlying counts stay consistent for the same scope. If the account has data for multiple sources, switch one source and compare the new label and count with the corresponding Ads Manager column.
4. **Record any difference.** Include the account, campaign ID or name, date range, exact Ads Manager column, selected source, expected value, and AdPulse value. Attach the relevant export row or screenshot. Engineering will check the metric definition, scope, attribution basis, and time of export before sign-off.

### Example comparison

If Ads Manager reports **$300 spend, 12,000 impressions, 300 link clicks, 5 website purchases, and 20 Instant Form leads** for a campaign, AdPulse should show those counts with **2.50% link CTR, $1.00 per link click, $60.00 per purchase, and $15.00 per lead**.

### Pass criteria

Counts match for the same reporting scope and snapshot. Spend and calculated rates match at the displayed precision. Any discrepancy is investigated and its cause recorded before sign-off. The ads manager confirms the columns and figures. Engineering verifies that a role with Meta Ads access can open the report and that a role with only Google Ads access has no Meta Ads sidebar entry and is denied access through the direct URL and reporting API. Engineering also checks the empty-results and expired-connection states.

## Delivery sequence

1. Confirm Meta app access, account connection and reconnection, and how the credentials will be stored server-side. Confirm the initial Ads Manager columns with the ads manager.
2. Add campaign-level and daily reporting from Meta Insights. Verify the mapping for each offered source and handle missing data and connection errors.
3. Add the Meta Ads settings and the dedicated report using the existing Google Ads dashboard template.
4. Run the Ads Manager comparison and access checks, then record the ads manager’s review before release.

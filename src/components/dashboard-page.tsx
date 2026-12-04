"use client";

import Link from "next/link";
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Activity, ArrowRight, BarChart3, LayoutDashboard, LogOut, Menu, Search, Settings, X } from "lucide-react";
import { FilterBar, type SelectedSources } from "@/components/filter-bar";
import { AccessControlSettings } from "@/components/access-control-settings";
import { GoogleConnectionSettings } from "@/components/google-connection-settings";
import { MetaAdsSettings } from "@/components/meta-ads-settings";
import { apiFetch, apiUrl, getApiError } from "@/lib/api-client";
import { count } from "@/lib/demo-report";
import { defaultDashboardFilters, parseDashboardFiltersFromSearch, type DashboardFilters } from "@contracts/dashboard-filters";
import { META_ADS_PERMISSION, META_LEAD_SOURCES, META_PURCHASE_SOURCES, type MetaAdsAdFollows, type MetaAdsReport } from "@contracts/meta-ads";

type Section = "overview" | "google-ads" | "meta-ads" | "ga4" | "settings";
type SourceLoadState = "idle" | "loading" | "error" | "ready";
type SessionUser = { id: string; email: string; isSuperAdmin: boolean; mustResetPassword: boolean; permissions: string[] };
const navItems = [
  { label: "Overview", href: "/", icon: LayoutDashboard, key: "overview", permissions: ["google_ads.view", "ga4.view"] },
  { label: "Google Ads", href: "/google-ads", icon: Search, key: "google-ads", permissions: ["google_ads.view"] },
  { label: "Meta Ads", href: "/meta-ads", icon: BarChart3, key: "meta-ads", permissions: [META_ADS_PERMISSION] },
  { label: "GA4 Analytics", href: "/ga4", icon: Activity, key: "ga4", permissions: ["ga4.view"] },
];
type AdsReport = { mode: "live" | "mock"; currency: string; period: { startDate: string; endDate: string }; totals: { spend: number; clicks: number; impressions: number; conversions: number; ctr: number; costPerConversion: number | null }; campaigns: Array<{ id: string; name: string; status: string; campaignType: string; spend: number; clicks: number; ctr: number; conversions: number }>; daily: Array<{ date?: string; spend: number }> ; devices: Array<{ device?: string; clicks: number; conversions: number; spend: number }>; campaignTypes: Array<{ campaignType?: string; spend: number; conversions: number }> };
type Ga4Report = { mode: "live" | "mock"; period: { startDate: string; endDate: string }; totals: { sessions: number; users: number; engagedSessions: number; engagementRate: number; keyEvents: number }; daily: Array<{ date: string; sessions: number }>; channels: Array<{ name: string; sessions: number }>; sourceMediums: Array<{ name: string; sessions: number }>; landingPages: Array<{ name: string; sessions: number }>; devices: Array<{ name: string; sessions: number }>; truncated: boolean };
type SharedGoogleHealth = { health: "connected" | "reauth_required" | "configuration_error" | "not_connected"; message: string | null };

function Sidebar({ section, query, onNavigate, user, onLogout, logoutError }: { section: Section; query: string; onNavigate: () => void; user: SessionUser; onLogout: () => void; logoutError: string }) {
  const visibleItems = navItems.filter(({ permissions }) => user.isSuperAdmin || permissions.some((permission) => user.permissions.includes(permission)));
  const home = visibleItems[0]?.href ?? "/settings";
  return <>
    <Link href={`${home}${query}`} className="brand" onClick={onNavigate}><Activity size={25} strokeWidth={2} /><span>adpulse<span className="brand-period">.</span></span></Link>
    <nav className="primary-nav" aria-label="Main navigation">
      {visibleItems.map(({ label, href, icon: Icon, key }) => <Link key={key} href={`${href}${query}`} onClick={onNavigate} className={`nav-link ${section === key ? "selected" : ""}`} aria-current={section === key ? "page" : undefined}><Icon size={17} strokeWidth={1.6} /><span>{label}</span></Link>)}
    </nav>
    <div className="sidebar-bottom"><Link href={`/settings${query}`} onClick={onNavigate} className={`nav-link sidebar-settings-link ${section === "settings" ? "selected" : ""}`} aria-current={section === "settings" ? "page" : undefined}><Settings size={17} strokeWidth={1.6} /><span>Settings</span></Link><div className="profile"><div><strong>{user.email}</strong><span>{user.isSuperAdmin ? "Super Admin" : "AdPulse user"}</span></div><button type="button" className="profile-logout" onClick={onLogout} aria-label="Sign out"><LogOut size={16} /></button></div>{logoutError && <p className="logout-error" role="alert">{logoutError}</p>}</div>
  </>;
}

type SettingsTab = "sources" | "meta-ads" | "roles" | "users";

function SettingsWorkspace({ permissions, isSuperAdmin, allowedSources, onSelectionChange }: {
  permissions: string[];
  isSuperAdmin: boolean;
  allowedSources: { googleAds: boolean; ga4: boolean };
  onSelectionChange: (selection: SelectedSources) => void;
}) {
  const [selectedTab, setSelectedTab] = useState<SettingsTab>("sources");
  useEffect(() => {
    if (isSuperAdmin && new URLSearchParams(window.location.search).get("tab") === "meta-ads") setSelectedTab("meta-ads");
  }, [isSuperAdmin]);
  const canCreateUser = isSuperAdmin || (permissions.includes("users.create") && permissions.includes("users.assign_role") && permissions.includes("roles.view"));
  const tabs: Array<{ id: SettingsTab; label: string }> = [];
  if (allowedSources.googleAds || allowedSources.ga4) tabs.push({ id: "sources", label: "Reporting sources" });
  if (isSuperAdmin) tabs.push({ id: "meta-ads", label: "Meta Ads" });
  if (isSuperAdmin || permissions.includes("roles.view")) tabs.push({ id: "roles", label: "Role creation" });
  if (isSuperAdmin || permissions.includes("users.view") || canCreateUser) tabs.push({ id: "users", label: "User creation" });
  const activeTab = tabs.some((tab) => tab.id === selectedTab) ? selectedTab : tabs[0]?.id;

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setSelectedTab(nextTab.id);
    document.getElementById(`settings-tab-${nextTab.id}`)?.focus();
  }

  if (!activeTab) return <p className="access-empty">No settings sections are available for your account.</p>;
  return <div className="settings-workspace">
    <div className="settings-tabs" role="tablist" aria-label="Settings sections">
      {tabs.map((tab, index) => <button key={tab.id} id={`settings-tab-${tab.id}`} type="button" role="tab" aria-selected={activeTab === tab.id} aria-controls="settings-tab-panel" tabIndex={activeTab === tab.id ? 0 : -1} className="settings-tab" onClick={() => setSelectedTab(tab.id)} onKeyDown={(event) => handleTabKeyDown(event, index)}>{tab.label}</button>)}
    </div>
    <div id="settings-tab-panel" className="settings-tab-panel" role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`} tabIndex={0}>
      {activeTab === "sources" && <>{isSuperAdmin && <GoogleConnectionSettings />}<FilterBar mode="settings" onSelectionChange={onSelectionChange} allowedSources={allowedSources} /></>}
      {activeTab === "meta-ads" && <MetaAdsSettings />}
      {activeTab === "roles" && <AccessControlSettings key="roles" permissions={permissions} isSuperAdmin={isSuperAdmin} view="roles" />}
      {activeTab === "users" && <AccessControlSettings key="users" permissions={permissions} isSuperAdmin={isSuperAdmin} view="users" />}
    </div>
  </div>;
}

const compactAxisFormatter = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 });

function ReportTrend({ title, description, rows, formatValue, formatHoverValue = formatValue, notice }: {
  title: string;
  description: string;
  rows: Array<{ date: string; value: number | null }>;
  formatValue: (value: number) => string;
  formatHoverValue?: (value: number) => string;
  notice?: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const noteId = useId();
  const max = niceAxisMaximum(Math.max(1, ...rows.map(({ value }) => value ?? 0)));
  const positionForIndex = (index: number) => rows.length > 1 ? index / (rows.length - 1) * 100 : 50;
  const plotted = rows.map(({ date, value }, index) => value === null ? null : {
    date,
    x: positionForIndex(index),
    y: (1 - value / max * 0.95) * 100,
  });
  const points = plotted.flatMap((point, index) => {
    if (!point) return [];
    const coordinates = `${point.x / 100 * 696},${point.y / 100 * 160}`;
    if (plotted[index - 1]) return [`L${coordinates}`];
    return plotted[index + 1] ? [`M${coordinates}`] : [];
  }).join(" ");
  const isolatedPoints = plotted.filter((point, index) => point !== null && !plotted[index - 1] && !plotted[index + 1]);
  const reportedCount = plotted.filter(Boolean).length;
  const daysLabel = `${rows.length} ${rows.length === 1 ? "day" : "days"}`;
  const reportedLabel = `${reportedCount} ${reportedCount === 1 ? "day" : "days"} with reported values`;
  const peak = rows.reduce<{ date: string; value: number }>((largest, row) =>
    row.value !== null && row.value > largest.value ? { date: row.date, value: row.value } : largest, { date: "", value: 0 });
  const label = (date: string) => date ? new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  const fullDate = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const first = label(rows[0]?.date ?? "");
  const middleIndex = Math.floor((rows.length - 1) / 2);
  const middle = label(rows[middleIndex]?.date ?? "");
  const last = label(rows[rows.length - 1]?.date ?? "");
  const selectedIndex = activeIndex === null || !rows.length ? null : Math.min(activeIndex, rows.length - 1);
  const selected = selectedIndex === null ? null : rows[selectedIndex];
  const selectedX = selectedIndex === null ? 0 : positionForIndex(selectedIndex);
  const selectedY = selected?.value != null ? (1 - selected.value / max * 0.95) * 100 : 0;
  const summary = peak.date
    ? `Peak day: ${label(peak.date)} · ${formatValue(peak.value)}`
    : notice ?? (reportedCount ? "No recorded results for this period." : "No daily values for this period.");
  const moveToPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!rows.length) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    setActiveIndex(Math.round(progress * (rows.length - 1)));
  };
  const moveWithKeyboard = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!rows.length) return;
    const current = selectedIndex ?? 0;
    const next = event.key === "ArrowRight" ? Math.min(rows.length - 1, current + 1) : event.key === "ArrowLeft" ? Math.max(0, current - 1) : event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : null;
    if (next !== null) { event.preventDefault(); setActiveIndex(next); }
  };
  return <section className="panel trend-panel report-trend">
    <div className="panel-header">
      <div><h2>{title}</h2><p>{description}</p></div>
      <span className="panel-meta">{daysLabel}</span>
    </div>
    <div className="chart-wrap">
      <div className="chart-y-labels">
        {[1, 0.75, 0.5, 0.25, 0].map((ratio) => <span key={ratio}>
          <span className="sr-only">{formatValue(max * ratio)}</span>
          <span className="chart-axis-full" aria-hidden="true">{formatValue(max * ratio)}</span>
          <span className="chart-axis-compact" aria-hidden="true">{compactAxisFormatter.format(max * ratio)}</span>
        </span>)}
      </div>
      <div
        className="chart-main"
        role="group"
        tabIndex={rows.length ? 0 : undefined}
        aria-label={`${title}. ${daysLabel} in the chart. ${reportedLabel}.${rows.length ? " Hover, or use left and right arrow keys to inspect dates." : ""}`}
        aria-describedby={noteId}
        onPointerMove={moveToPointer}
        onPointerLeave={() => setActiveIndex(null)}
        onFocus={() => setActiveIndex((index) => index ?? 0)}
        onBlur={() => setActiveIndex(null)}
        onKeyDown={moveWithKeyboard}
      >
        <div className="chart-grid"><i /><i /><i /><i /><i /></div>
        <svg viewBox="0 0 696 160" preserveAspectRatio="none" aria-hidden="true">
          <path d={points} fill="none" stroke="var(--brand)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {isolatedPoints.map((point) => point && <span key={point.date} className="chart-isolated-point"
          style={{ left: `${point.x}%`, top: `${point.y}%` }} aria-hidden="true" />)}
        {selected && <>
          <span className="chart-cursor" style={{ left: `${selectedX}%` }} aria-hidden="true" />
          {selected.value !== null && <span className="chart-selected-point" style={{ left: `${selectedX}%`, top: `${selectedY}%` }} aria-hidden="true" />}
          <span className="chart-tooltip" style={{ left: `clamp(90px, ${selectedX}%, calc(100% - 90px))` }} role="status">
            <span>{fullDate(selected.date)}</span>
            <strong>{selected.value === null ? "Unavailable" : formatHoverValue(selected.value)}</strong>
          </span>
        </>}
        {rows.length > 0 && <div className="chart-x-labels">
          {rows.length === 1 ? <span className="chart-label-single">{first}</span> : <>
            <span>{first}</span>
            {rows.length > 2 && <span className="chart-label-middle" style={{ left: `${positionForIndex(middleIndex)}%` }}>{middle}</span>}
            <span className="chart-label-last">{last}</span>
          </>}
        </div>}
      </div>
    </div>
    <p className="chart-note" id={noteId}>{summary}{peak.date && notice && ` ${notice}`}</p>
  </section>;
}

function niceAxisMaximum(value: number) {
  const magnitude = 10 ** Math.floor(Math.log10(value / 4));
  const roughStep = value / 4 / magnitude;
  const step = (roughStep <= 1 ? 1 : roughStep <= 2 ? 2 : roughStep <= 2.5 ? 2.5 : roughStep <= 5 ? 5 : 10) * magnitude;
  return Math.ceil(value / step) * step;
}

function formatPeriod(period: { startDate: string; endDate: string }) {
  const format = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${format(period.startDate)} – ${format(period.endDate)}`;
}

function formatCurrency(value: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}

const currencyNumberFormatters = new Map<string, Intl.NumberFormat>();
function formatCurrencyNumber(value: number, currency: string) {
  let formatter = currencyNumberFormatters.get(currency);
  if (!formatter) {
    const { minimumFractionDigits, maximumFractionDigits } = new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).resolvedOptions();
    formatter = new Intl.NumberFormat("en-US", { minimumFractionDigits, maximumFractionDigits });
    currencyNumberFormatters.set(currency, formatter);
  }
  return formatter.format(value);
}

function ReportState({ state, message }: { state: "loading" | "error" | "empty"; message: string }) {
  return <section className="panel" role={state === "error" ? "alert" : "status"} style={{ padding: 24, marginTop: 20 }}><strong>{state === "loading" ? "Loading report…" : state === "empty" ? "Choose a reporting source" : "Report unavailable"}</strong><p style={{ marginBottom: 0, color: "var(--muted)" }}>{message}</p></section>;
}

function OverviewSourceSection({ title, state, mode, period, error, emptyMessage, children }: { title: string; state: SourceLoadState; mode?: "live" | "mock"; period?: { startDate: string; endDate: string }; error: string; emptyMessage: string; children: ReactNode }) {
  const status = state === "ready" ? mode === "mock" ? "Sample data" : "Live data" : state === "loading" ? "Loading" : state === "error" ? "Unavailable" : "Not selected";
  return <section className="overview-source-section" aria-label={title}>
    <header className="overview-source-header"><div><h2>{title}</h2><p>{period ? formatPeriod(period) : "Selected report filters"}</p></div><span className={`overview-source-status ${state === "error" ? "is-error" : state === "ready" && mode === "live" ? "is-live" : ""}`}>{status}</span></header>
    {state === "ready" ? children : state === "loading" ? <ReportState state="loading" message={`Fetching ${title} for the selected date range.`} /> : state === "error" ? <ReportState state="error" message={error || `${title} data could not be loaded.`} /> : <ReportState state="empty" message={emptyMessage} />}
  </section>;
}

async function requestReport<T>(url: string, filters: DashboardFilters, signal: AbortSignal): Promise<T> {
  const response = await apiFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(filters), signal });
  const result = await response.json();
  if (!response.ok) {
    const message = Array.isArray(result.message) ? result.message.join(" ") : typeof result.message === "string" ? result.message : "The report request failed.";
    throw new Error(message);
  }
  return result as T;
}

function Breakdown({ title, rows, valueLabel = "Sessions", formatValue = count }: { title: string; rows: Array<{ name: string; sessions: number; detail?: string }>; valueLabel?: string; formatValue?: (value: number) => string }) {
  return <section className="panel source-panel report-breakdown"><div className="panel-header"><div><h2>{title}</h2><p>{valueLabel}</p></div></div><div className="traffic-list">{rows.slice(0, 8).map((row) => <div className="traffic-row" key={row.name}><span className="channel-name">{row.name}{row.detail && <span className="report-detail">{row.detail}</span>}<span className="channel-track"><span style={{ width: `${Math.max(2, row.sessions / Math.max(1, rows[0]?.sessions ?? 1) * 100)}%` }} /></span></span><strong>{formatValue(row.sessions)}</strong></div>)}</div></section>;
}

function ChannelDonut({ rows }: { rows: Array<{ name: string; sessions: number }> }) {
  const colors = ["#cf1734", "#3c6478", "#b28a38", "#6f7d56", "#85658c", "#cf7650", "#687c9c", "#849196"];
  const total = rows.reduce((sum, row) => sum + row.sessions, 0);
  let accumulated = 0;
  const segments = rows.map((row, index) => {
    const start = accumulated;
    accumulated += total ? row.sessions / total * 100 : 0;
    return `${colors[index % colors.length]} ${start}% ${accumulated}%`;
  });
  /* taste-skill-ignore gradient: the conic gradient encodes real GA4 channel segments in this existing donut chart. */
  return <section className="panel ga4-channel-panel"><div className="panel-header"><div><h2>Channels</h2><p>Sessions by default channel group</p></div></div>
    {total ? <div className="channel-donut-layout"><div className="channel-donut" role="img" aria-label={`Channel share of ${count(total)} sessions: ${rows.map((row) => `${row.name} ${((row.sessions / total) * 100).toFixed(1)} percent`).join(", ")}.`} style={{ background: `conic-gradient(${segments.join(", ")})` /* taste-skill-ignore gradient: data-coded segments for the existing GA4 channel donut */ }}><span><strong>{count(total)}</strong><small>sessions</small></span></div>
      <ul className="channel-donut-legend">{rows.map((row, index) => <li key={row.name}><span className="channel-donut-label"><i style={{ background: colors[index % colors.length] }} />{row.name}</span><strong>{(row.sessions / total * 100).toFixed(1)}%</strong><small>{count(row.sessions)}</small></li>)}</ul></div> : <p className="bar-chart-empty" role="status">No channel data for this date range.</p>}
  </section>;
}

function LandingPagesTable({ rows }: { rows: Array<{ name: string; sessions: number }> }) {
  const ranked = [...rows].sort((left, right) => right.sessions - left.sessions);
  const total = rows.reduce((sum, row) => sum + row.sessions, 0);
  return <section className="panel landing-pages-panel"><div className="panel-header"><div><h2>Landing pages</h2><p>Top pages by sessions · {rows.length} pages</p></div></div>
    {rows.length ? <div className="landing-pages-scroll"><table><thead><tr><th scope="col">Page</th><th scope="col" className="numeric">Sessions</th><th scope="col" className="numeric">Share</th></tr></thead><tbody>{ranked.slice(0, 10).map((row, index) => <tr key={row.name}><td><span className="landing-page-rank">{index + 1}</span><span className="landing-page-path" title={row.name}>{row.name || "(not set)"}</span></td><td className="numeric">{count(row.sessions)}</td><td className="numeric">{total ? `${(row.sessions / total * 100).toFixed(1)}%` : "—"}</td></tr>)}</tbody></table></div> : <p className="bar-chart-empty" role="status">No landing-page data for this date range.</p>}
  </section>;
}

function DeviceColumns({ rows }: { rows: Array<{ name: string; sessions: number }> }) {
  const ranked = [...rows].sort((left, right) => right.sessions - left.sessions);
  const max = Math.max(1, ...ranked.map((row) => row.sessions));
  const total = ranked.reduce((sum, row) => sum + row.sessions, 0);
  return <section className="panel device-columns-panel"><div className="panel-header"><div><h2>Devices</h2><p>Sessions by device category</p></div></div>
    {ranked.length ? <div className="device-columns" role="img" aria-label={`Sessions by device: ${ranked.map((row) => `${row.name} ${count(row.sessions)} sessions, ${total ? (row.sessions / total * 100).toFixed(1) : 0} percent`).join("; ")}`}><div className="device-columns-guides"><i /><i /><i /></div>{ranked.map((row) => <div className="device-column" key={row.name}><strong>{count(row.sessions)}</strong><div className="device-column-track"><span style={{ height: `${row.sessions / max * 100}%` }} /></div><b>{row.name}</b><small>{total ? `${(row.sessions / total * 100).toFixed(1)}%` : "0%"}</small></div>)}</div> : <p className="bar-chart-empty" role="status">No device data for this date range.</p>}
  </section>;
}

function BarChart({ title, valueLabel, categoryLabel, rows, formatValue = count }: { title: string; valueLabel: string; categoryLabel: string; rows: Array<{ name: string; value: number; detail?: string }>; formatValue?: (value: number) => string }) {
  const rankedRows = [...rows].sort((left, right) => right.value - left.value);
  const maximum = Math.max(0, ...rankedRows.map((row) => row.value));
  const description = `${title}. ${valueLabel} by ${categoryLabel}: ${rankedRows.map((row) => `${row.name}: ${formatValue(row.value)}${row.detail ? `, ${row.detail}` : ""}`).join("; ") || `No ${categoryLabel} for this date range`}. Scale from zero to ${formatValue(maximum)}.`;

  return <section className="panel bar-chart-panel">
    <div className="panel-header"><div><h2>{title}</h2><p>{valueLabel}</p></div></div>
    {rankedRows.length ? <>
      <div className="bar-chart" role="img" aria-label={description}>
        {rankedRows.map((row) => <div className="bar-chart-row" key={row.name}>
          <span className="bar-chart-label">{row.name}</span>
          <div className="bar-chart-track"><span className="bar-chart-fill" style={{ width: `${maximum > 0 ? row.value / maximum * 100 : 0}%` }} /></div>
          <strong className="bar-chart-value">{formatValue(row.value)}</strong>
          {row.detail && <span className="bar-chart-detail">{row.detail}</span>}
        </div>)}
      </div>
      <div className="bar-chart-scale" aria-hidden="true"><span /><div><span>0</span><span>{formatValue(maximum / 2)}</span><span>{formatValue(maximum)}</span></div><span /></div>
    </> : <p className="bar-chart-empty" role="status">No {categoryLabel} for this date range.</p>}
  </section>;
}

function chartLabel(value: string) {
  return value.toLowerCase().split("_").map((word) => word ? word[0].toUpperCase() + word.slice(1) : word).join(" ");
}

function MetricCards({ items, className = "" }: { items: Array<{ title: string; value: string; note: string; lead?: boolean }>; className?: string }) {
  return <section className={`metrics-grid ${className}`} aria-label="Report performance totals">
    {items.map(({ title, value, note, lead }) => (
      <article className={lead ? "metric-card metric-lead" : "metric-card"} key={title}>
        <h2 className="metric-title">{title}</h2>
        <div className="metric-value">{value}</div>
        <p className="metric-note">{note}</p>
      </article>
    ))}
  </section>;
}

function MetaAdsWorkspace({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const [filters, setFilters] = useState(() => ({ ...defaultDashboardFilters().dateRange, campaignId: "" }));
  const [draft, setDraft] = useState(filters);
  const [data, setData] = useState<MetaAdsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    void apiFetch("/reports/meta-ads/campaign-performance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dateRange: { startDate: filters.startDate, endDate: filters.endDate }, campaignId: filters.campaignId }),
      signal: abort.signal,
    }).then(async (response) => {
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(getApiError(result, "The Meta Ads report could not be loaded."));
      if (!abort.signal.aborted) setData(result as MetaAdsReport);
    }).catch((reason: Error) => {
      if (!abort.signal.aborted) setError(reason.message);
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [filters]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setFilters({ ...draft });
  }

  const report = data?.state === "ready" ? data : null;
  return <>
    <div className="page-heading report-page-heading">
      <div><h1>Meta Ads</h1><p>Campaign spend, link clicks and results.</p></div>
      {report && <div className="reporting-scope" aria-label="Selected Meta ad account">
        <div><span>Meta ad account</span><strong title={report.account.name}>{report.account.name}</strong></div>
        <div><span>Currency</span><strong>{report.account.currency}</strong></div>
      </div>}
    </div>
    {(!data || report) && <form className="meta-report-filters settings-source-fields" onSubmit={apply} aria-label="Meta Ads report filters">
      <label className="filter-field"><span>Start date</span>
        <input type="date" value={draft.startDate} max={draft.endDate} required onChange={(event) => setDraft({ ...draft, startDate: event.target.value })} />
      </label>
      <label className="filter-field"><span>End date</span>
        <input type="date" value={draft.endDate} min={draft.startDate} max={defaultDashboardFilters().dateRange.endDate} required onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} />
      </label>
      <label className="filter-field"><span>Campaign</span>
        <select value={draft.campaignId} onChange={(event) => setDraft({ ...draft, campaignId: event.target.value })}>
          <option value="">All campaigns</option>
          {draft.campaignId && !report?.campaignOptions.some(({ id }) => id === draft.campaignId) &&
            <option value={draft.campaignId}>Selected campaign</option>}
          {report?.campaignOptions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <button className="access-primary-button" disabled={loading}>Apply filters</button>
    </form>}
    {loading ? <ReportState state="loading" message="Fetching Meta Ads campaign performance." />
      : error ? <ReportState state="error" message={error} />
      : report ? <MetaAdsResults report={report} campaignId={filters.campaignId} />
      : <section className="panel meta-report-state" role="status">
        <h2>{data?.state === "reauth_required" ? "Reconnect required" : "Set up Meta Ads reporting"}</h2>
        <p>{data?.state === "reauth_required" ? "The shared Meta authorization expired or was revoked." : "A Super Admin can connect Meta and select the shared ad account in Settings."}</p>
        {isSuperAdmin && <Link className="source-link" href="/settings?tab=meta-ads">Open Meta Ads settings <ArrowRight size={14} /></Link>}
      </section>}
  </>;
}

function MetaAdsResults({ report, campaignId }: { report: Extract<MetaAdsReport, { state: "ready" }>; campaignId: string }) {
  const { purchases, costPerPurchase, leads, costPerLead, spend, linkClicks, impressions, linkCtr, costPerLinkClick } = report.totals;
  const primaryTotal = report.totals[report.preferences.primary];
  const trendRows = report.daily.map((day) => ({ date: day.date, value: day[report.preferences.primary] }));
  const datedTotal = trendRows.reduce<number | null>(
    (total, { value }) => value === null ? total : (total ?? 0) + value, null,
  );
  let trendNotice: string | undefined;
  if (primaryTotal !== null && datedTotal === null && primaryTotal > 0) {
    trendNotice = `Meta reported ${count(primaryTotal)} for this period. The daily breakdown is unavailable.`;
  } else if (primaryTotal !== null && datedTotal !== null && count(datedTotal) !== count(primaryTotal)) {
    trendNotice = `The daily counts shown add up to ${count(datedTotal)}. Meta reports ${count(primaryTotal)} for the period.`;
  }
  const purchaseSource = META_PURCHASE_SOURCES[report.preferences.purchaseSource];
  const leadSource = META_LEAD_SOURCES[report.preferences.leadSource];
  const money = (value: number | null) => value === null ? "—" : formatCurrency(value, report.account.currency);
  const metricCount = (value: number | null) => value === null ? "Unavailable" : count(value);
  const percent = (value: number | null) => value === null ? "—" : `${value.toFixed(2)}%`;
  const costNote = (label: string, value: number | null) => `${money(value)} · ${label}`;
  const resultCards = [
    { title: purchaseSource.label, value: metricCount(purchases), note: costNote(purchaseSource.costLabel, costPerPurchase) },
    { title: leadSource.label, value: metricCount(leads), note: costNote(leadSource.costLabel, costPerLead) },
  ];
  if (report.preferences.primary === "leads") resultCards.reverse();
  return <>
    <MetricCards className="meta-report-metrics" items={[
      { ...resultCards[0], lead: true }, resultCards[1],
      { title: "Ad spend", value: spend === null ? "Unavailable" : money(spend), note: impressions === null ? "Impressions unavailable" : `${count(impressions)} impressions` },
      { title: "Link clicks", value: metricCount(linkClicks), note: `${percent(linkCtr)} link CTR · ${money(costPerLinkClick)} per link click` },
    ]} />
    <div className="meta-report-trend"><ReportTrend title={`${resultCards[0].title} over time`} description={formatPeriod(report.period)}
      rows={trendRows} formatValue={count} notice={trendNotice} /></div>
    <section className="panel campaigns-panel meta-campaigns-panel">
      <div className="panel-header"><div><h2>Campaign performance</h2>
        <p>{report.campaigns.length} {report.campaigns.length === 1 ? "campaign" : "campaigns"} · {formatPeriod(report.period)}</p>
      </div></div>
      {!report.campaigns.length ? <p className="meta-report-state" role="status">No campaign activity for the selected filters.</p> :
        <div className="table-scroll" role="region" aria-label="Meta Ads campaign report" tabIndex={0}>
          <table>
            <thead><tr>{["Campaign", "Spend", "Impressions", "Link clicks", "Link CTR", "Cost per link click", purchaseSource.label, purchaseSource.costLabel, leadSource.label, leadSource.costLabel]
              .map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
            <tbody>{report.campaigns.map((row) => <tr key={row.id}>
              <th scope="row"><span className="campaign-name">{row.name}</span></th>
              {[money(row.spend), metricCount(row.impressions), metricCount(row.linkClicks), percent(row.linkCtr), money(row.costPerLinkClick),
                metricCount(row.purchases), money(row.costPerPurchase), metricCount(row.leads), money(row.costPerLead)]
                .map((value, index) => <td key={index} className="numeric">{value}</td>)}
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
    <MetaAdFollowsPanel accountId={report.account.id} campaignId={campaignId} period={report.period} />
    <footer className="page-footer"><span>AdPulse Analytics</span><span>Live data · Meta Marketing API</span></footer>
  </>;
}

function MetaAdFollowsPanel({ accountId, campaignId, period }: {
  accountId: string;
  campaignId: string;
  period: { startDate: string; endDate: string };
}) {
  const [result, setResult] = useState<{ rows: MetaAdsAdFollows[] } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { startDate, endDate } = period;
  useEffect(() => {
    const abort = new AbortController();
    setResult(null);
    void apiFetch("/reports/meta-ads/instagram-follows", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId, campaignId, dateRange: { startDate, endDate } }),
      signal: abort.signal,
    }).then(async (response) => {
      const body = await response.json().catch(() => null);
      if (abort.signal.aborted) return;
      setResult(response.ok && Array.isArray(body)
        ? { rows: body as MetaAdsAdFollows[] }
        : { error: getApiError(body, "Instagram follows could not be loaded.") });
    }).catch(() => {
      if (!abort.signal.aborted) setResult({ error: "Instagram follows could not be loaded." });
    });
    return () => abort.abort();
  }, [accountId, campaignId, startDate, endDate, attempt]);

  const adLabel = (ad: MetaAdsAdFollows) => JSON.stringify([ad.name, ad.campaignName]);
  const labelCounts = new Map<string, number>();
  if (result && "rows" in result) {
    for (const ad of result.rows) {
      const label = adLabel(ad);
      labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
    }
  }

  return <section className="panel campaigns-panel meta-ad-follows-panel" aria-labelledby="meta-ad-follows-title">
    <div className="panel-header"><div>
      <h2 id="meta-ad-follows-title">Instagram follows by ad</h2>
      <p>{formatPeriod(period)}</p>
    </div></div>
    {!result ? <p className="meta-report-state" role="status">Loading Instagram follows…</p> :
      "error" in result ? <div className="meta-report-state meta-ad-follows-error">
        <p role="status">{result.error}</p>
        <button type="button" className="access-secondary-button" onClick={() => setAttempt((current) => current + 1)}>
          Retry
        </button>
      </div> :
      !result.rows.length ? <p className="meta-report-state" role="status">No ads reported for the selected filters.</p> :
      <div className="table-scroll">
        <table aria-labelledby="meta-ad-follows-title">
          <thead><tr><th scope="col">Ad</th><th scope="col">Instagram follows</th></tr></thead>
          <tbody>{result.rows.map((ad) => <tr key={ad.id}>
            <th scope="row">
              {ad.name}
              {ad.campaignName && <small>{ad.campaignName}</small>}
              {(labelCounts.get(adLabel(ad)) ?? 0) > 1 && <small>Ad ID {ad.id}</small>}
            </th>
            <td className={ad.instagramFollows === null ? "meta-ad-follows-missing" : "numeric"}>
              {ad.instagramFollows === null ? "Unavailable" : count(ad.instagramFollows)}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>;
}

export function DashboardPage({ section }: { section: Section }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [logoutError, setLogoutError] = useState("");
  const [googleHealth, setGoogleHealth] = useState<SharedGoogleHealth | null>(null);
  const [selectedSources, setSelectedSources] = useState<SelectedSources>({ account: "Not selected", property: "Not selected" });
  const [adsReport, setAdsReport] = useState<AdsReport | null>(null);
  const [ga4Report, setGa4Report] = useState<Ga4Report | null>(null);
  const [reportState, setReportState] = useState<"idle" | "loading" | "error">("idle");
  const [reportError, setReportError] = useState("");
  const [overviewAdsState, setOverviewAdsState] = useState<SourceLoadState>("idle");
  const [overviewAdsError, setOverviewAdsError] = useState("");
  const [overviewGa4State, setOverviewGa4State] = useState<SourceLoadState>("idle");
  const [overviewGa4Error, setOverviewGa4Error] = useState("");
  const allowedSources = { googleAds: Boolean(sessionUser?.isSuperAdmin || sessionUser?.permissions.includes("google_ads.view")), ga4: Boolean(sessionUser?.isSuperAdmin || sessionUser?.permissions.includes("ga4.view")) };
  const canViewMetaAds = Boolean(sessionUser?.isSuperAdmin || sessionUser?.permissions.includes(META_ADS_PERMISSION));
  useEffect(() => {
    let active = true;
    apiFetch("/auth/me").then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(getApiError(result));
      if (!active) return;
      const user = result as SessionUser;
      if (user.mustResetPassword) { window.location.replace("/reset-password"); return; }
      if (section === "overview" && user.permissions.includes(META_ADS_PERMISSION) &&
          !user.isSuperAdmin && !user.permissions.some((permission) => permission === "google_ads.view" || permission === "ga4.view")) {
        window.location.replace("/meta-ads");
        return;
      }
      setSessionUser(user); setAuthLoading(false);
    }).catch(() => {
      if (!active) return;
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.replace(`/login?next=${encodeURIComponent(next)}`);
    });
    return () => { active = false; };
  }, [section]);
  useEffect(() => {
    if (section === "meta-ads" || !sessionUser || (!allowedSources.googleAds && !allowedSources.ga4)) return;
    let active = true;
    const refresh = () => void apiFetch("/connections/google/status").then(async (response) => {
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(getApiError(result));
      if (active) setGoogleHealth(result as SharedGoogleHealth);
    }).catch(() => undefined);
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [section, sessionUser, allowedSources.googleAds, allowedSources.ga4]);
  useEffect(() => {
    const sync = () => setQuery(window.location.search);
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("adpulse:filters-changed", sync);
    return () => { window.removeEventListener("popstate", sync); window.removeEventListener("adpulse:filters-changed", sync); };
  }, []);
  useEffect(() => {
    if (section !== "google-ads" && section !== "ga4") return;
    const parsed = parseDashboardFiltersFromSearch(query);
    if (!parsed.success) { setReportState("error"); setReportError("The report filters in the URL are invalid."); return; }
    const isAds = section === "google-ads";
    if (isAds ? !allowedSources.googleAds : !allowedSources.ga4) { setAdsReport(null); setGa4Report(null); setReportState("idle"); setReportError(""); return; }
    const resourceId = isAds ? parsed.data.googleAdsAccountId : parsed.data.ga4PropertyId;
    if (!resourceId) { setAdsReport(null); setGa4Report(null); setReportState("idle"); setReportError(""); return; }
    const controller = new AbortController();
    setReportState("loading"); setReportError("");
    requestReport<AdsReport | Ga4Report>(apiUrl(`/reports/${isAds ? "google-ads/campaign-performance" : "ga4/acquisition"}`), parsed.data, controller.signal).then((result) => {
      if (isAds) { setAdsReport(result as AdsReport); setGa4Report(null); }
      else { setGa4Report(result as Ga4Report); setAdsReport(null); }
      setReportState("idle");
    }).catch((error: Error) => {
      if (error.name !== "AbortError") { setReportState("error"); setReportError(error.message || "The report could not be loaded."); }
    });
    return () => controller.abort();
  }, [section, query, allowedSources.googleAds, allowedSources.ga4]);
  useEffect(() => {
    if (section !== "overview") return;
    const parsed = parseDashboardFiltersFromSearch(query);
    if (!parsed.success) {
      setOverviewAdsState("error"); setOverviewAdsError("The report filters in the URL are invalid.");
      setOverviewGa4State("error"); setOverviewGa4Error("The report filters in the URL are invalid.");
      return;
    }
    const { data: filters } = parsed;
    const adsController = new AbortController();
    const ga4Controller = new AbortController();
    setAdsReport(null); setGa4Report(null);
    setOverviewAdsError(""); setOverviewGa4Error("");
    setOverviewAdsState(allowedSources.googleAds && filters.googleAdsAccountId ? "loading" : "idle");
    setOverviewGa4State(allowedSources.ga4 && filters.ga4PropertyId ? "loading" : "idle");
    if (allowedSources.googleAds && filters.googleAdsAccountId) {
      requestReport<AdsReport>(apiUrl("/reports/google-ads/campaign-performance"), filters, adsController.signal).then((result) => {
        setAdsReport(result); setOverviewAdsState("ready");
      }).catch((error: Error) => {
        if (error.name !== "AbortError") { setOverviewAdsError(error.message || "Google Ads data could not be loaded."); setOverviewAdsState("error"); }
      });
    }
    if (allowedSources.ga4 && filters.ga4PropertyId) {
      requestReport<Ga4Report>(apiUrl("/reports/ga4/acquisition"), filters, ga4Controller.signal).then((result) => {
        setGa4Report(result); setOverviewGa4State("ready");
      }).catch((error: Error) => {
        if (error.name !== "AbortError") { setOverviewGa4Error(error.message || "GA4 data could not be loaded."); setOverviewGa4State("error"); }
      });
    }
    return () => { adsController.abort(); ga4Controller.abort(); };
  }, [section, query, allowedSources.googleAds, allowedSources.ga4]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") { setMenuOpen(false); document.querySelector<HTMLButtonElement>(".mobile-bar button")?.focus(); } };
    const media = window.matchMedia("(min-width: 1101px)");
    const closeOnDesktop = () => { if (media.matches) setMenuOpen(false); };
    window.addEventListener("keydown", close);
    media.addEventListener("change", closeOnDesktop);
    return () => { window.removeEventListener("keydown", close); media.removeEventListener("change", closeOnDesktop); };
  }, []);
  const pageTitle = section === "google-ads" ? "Google Ads" : section === "ga4" ? "GA4 Analytics" : section === "settings" ? "Settings" : "Performance Dashboard";
  const handleLogout = async () => {
    setLogoutError("");
    try {
      const response = await apiFetch("/auth/logout", { method: "POST" });
      if (!response.ok) { const result = await response.json().catch(() => ({})); setLogoutError(getApiError(result, "Sign out failed. Please try again.")); return; }
      window.location.assign("/login");
    } catch { setLogoutError("Could not reach the server. Check your connection and try signing out again."); }
  };
  const appliedPeriod = section === "google-ads" && adsReport ? formatPeriod(adsReport.period) : section === "ga4" && ga4Report ? formatPeriod(ga4Report.period) : undefined;
  const metricItems = section === "google-ads" && adsReport ? [
    { title: "Ad spend", value: formatCurrency(adsReport.totals.spend, adsReport.currency), note: `${adsReport.campaigns.length} campaigns · ${adsReport.currency}`, lead: true },
    { title: "Clicks", value: count(adsReport.totals.clicks), note: `${count(adsReport.totals.impressions)} impressions` },
    { title: "Conversions", value: count(adsReport.totals.conversions), note: `CTR ${adsReport.totals.ctr.toFixed(2)}%` },
    { title: "Cost per conversion", value: adsReport.totals.costPerConversion === null ? "—" : formatCurrency(adsReport.totals.costPerConversion, adsReport.currency), note: "Ad spend ÷ conversions" },
  ] : section === "ga4" && ga4Report ? [
    { title: "Sessions", value: count(ga4Report.totals.sessions), note: "GA4", lead: true },
    { title: "Users", value: count(ga4Report.totals.users), note: "Total users" },
    { title: "Engaged sessions", value: count(ga4Report.totals.engagedSessions), note: `${(ga4Report.totals.engagementRate * 100).toFixed(1)}% engagement rate` },
    { title: "Key events", value: count(ga4Report.totals.keyEvents), note: "Configured in GA4" },
  ] : [];
  if (authLoading || !sessionUser) return <main className="auth-checking" role="status">Checking your AdPulse session…</main>;
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Skip to report</a>
    <header className="mobile-bar"><span className="mobile-wordmark"><Activity size={21} /> adpulse.</span><button className="icon-button" aria-expanded={menuOpen} aria-controls="sidebar" aria-label={menuOpen ? "Close navigation" : "Open navigation"} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={21} /> : <Menu size={21} />}</button></header>
    {menuOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <aside id="sidebar" className={`sidebar ${menuOpen ? "is-open" : ""}`}><Sidebar section={section} query={query} user={sessionUser} onLogout={() => void handleLogout()} logoutError={logoutError} onNavigate={() => setMenuOpen(false)} /></aside>
    <main id="main-content" className="main-area" inert={menuOpen || undefined}><div className="page-content">
      {section === "meta-ads" ? canViewMetaAds ? <MetaAdsWorkspace isSuperAdmin={sessionUser.isSuperAdmin} /> :
        <><div className="page-heading"><h1>Meta Ads</h1></div><ReportState state="error" message="Your role does not have permission to view Meta Ads reports." /></> : <>
      <div className={`page-heading ${section === "settings" ? "settings-page-heading" : "report-page-heading"}`}><div><h1>{pageTitle}</h1>{section === "google-ads" ? <p>Campaign spend, clicks and conversions.</p> : section === "overview" ? <p>Your campaign spend and website traffic, together.</p> : section === "settings" ? <p>Choose reporting sources and manage access.</p> : null}</div><div className="page-heading-actions"><div className="reporting-scope" aria-label="Selected reporting sources"><div><span>Google Ads account</span><strong title={selectedSources.account}>{selectedSources.account}</strong></div><div><span>GA4 property</span><strong title={selectedSources.property}>{selectedSources.property}</strong></div></div>{section === "settings" ? null : <FilterBar mode="report" campaignSource={section === "ga4" ? "ga4" : "google-ads"} showGa4AdsScope={section === "ga4" || section === "overview"} appliedPeriod={appliedPeriod} onSelectionChange={setSelectedSources} allowedSources={allowedSources} />}</div></div>
      {googleHealth?.health === "reauth_required" && <div className="google-health-notice" role="alert"><strong>Google connection needs attention</strong><span>{googleHealth.message || "Google authorization expired or was revoked. Contact your Super Admin to reconnect Google in Settings."}</span>{section !== "settings" && <Link href={`/settings${query}`}>Open Settings</Link>}</div>}
      {googleHealth?.health === "configuration_error" && <div className="google-health-notice is-error" role="alert"><strong>Google connection configuration issue</strong><span>{googleHealth.message || "The Super Admin needs to check the Google OAuth client settings."}</span></div>}
      {section === "settings" ? <SettingsWorkspace permissions={sessionUser.permissions} isSuperAdmin={sessionUser.isSuperAdmin} allowedSources={allowedSources} onSelectionChange={setSelectedSources} /> : null}
      {section === "ga4" && ga4Report?.truncated && <p className="demo-notice" role="note">Some GA4 breakdowns exceeded 50,000 rows and were capped. Narrow the date range or add a filter to see the full breakdown.</p>}
      {section === "settings" ? null : section === "overview" ? <>
        <div className="overview-source-grid">
          {allowedSources.googleAds && <OverviewSourceSection title="Google Ads" state={overviewAdsState} mode={adsReport?.mode} period={adsReport?.period} error={overviewAdsError} emptyMessage="Open Settings and choose a Google Ads account to load campaign data.">
            {adsReport && <>
              <MetricCards items={[
                { title: "Ad spend", value: formatCurrency(adsReport.totals.spend, adsReport.currency), note: adsReport.currency, lead: true },
                { title: "Clicks", value: count(adsReport.totals.clicks), note: `${count(adsReport.totals.impressions)} impressions` },
                { title: "Conversions", value: count(adsReport.totals.conversions), note: "Google Ads" },
                { title: "Cost per conversion", value: adsReport.totals.costPerConversion === null ? "—" : formatCurrency(adsReport.totals.costPerConversion, adsReport.currency), note: "Google Ads" },
              ]} />
              <div className="content-grid report-content-grid single-column"><ReportTrend title="Spend over time" description={`Daily spend · ${adsReport.currency}`} rows={adsReport.daily.flatMap((row) => row.date ? [{ date: row.date, value: row.spend }] : [])} formatValue={(value) => formatCurrencyNumber(value, adsReport.currency)} formatHoverValue={(value) => formatCurrency(value, adsReport.currency)} /></div>
              <Link href={`/google-ads${query}`} className="source-link">Open Google Ads report <ArrowRight size={14} /></Link>
            </>}
          </OverviewSourceSection>}
          {allowedSources.ga4 && <OverviewSourceSection title="Google Analytics 4" state={overviewGa4State} mode={ga4Report?.mode} period={ga4Report?.period} error={overviewGa4Error} emptyMessage="Open Settings to choose a GA4 account and property.">
            {ga4Report && <>
              <MetricCards items={[
                { title: "Sessions", value: count(ga4Report.totals.sessions), note: "Google Analytics 4", lead: true },
                { title: "Users", value: count(ga4Report.totals.users), note: "Total users" },
                { title: "Engaged sessions", value: count(ga4Report.totals.engagedSessions), note: `${(ga4Report.totals.engagementRate * 100).toFixed(1)}% engagement rate` },
                { title: "Key events", value: count(ga4Report.totals.keyEvents), note: "Configured in GA4" },
              ]} />
              {ga4Report.truncated && <p className="demo-notice" role="note">Some GA4 breakdowns exceeded 50,000 rows and were capped.</p>}
              <div className="content-grid report-content-grid"><ReportTrend title="Sessions over time" description="GA4 sessions" rows={ga4Report.daily.map((row) => ({ date: row.date, value: row.sessions }))} formatValue={(value) => count(Math.round(value))} /><Breakdown title="Channels" rows={ga4Report.channels} /></div>
              <Link href={`/ga4${query}`} className="source-link">Open GA4 Analytics report <ArrowRight size={14} /></Link>
            </>}
          </OverviewSourceSection>}
        </div>
      </> : reportState === "idle" && !(adsReport || ga4Report) ? <ReportState state="empty" message={section === "google-ads" ? "Open Settings and choose a Google Ads account to load campaign performance." : "Open Settings to choose a GA4 account and property."} /> : reportState === "loading" ? <ReportState state="loading" message="Fetching the selected account and date range." /> : reportState === "error" ? <ReportState state="error" message={reportError} /> : <>
      <MetricCards items={metricItems} />
      {section === "google-ads" && adsReport ? <>
        <div className="content-grid report-content-grid"><ReportTrend title="Spend over time" description={`Daily spend · ${adsReport.currency}`} rows={adsReport.daily.flatMap((row) => row.date ? [{ date: row.date, value: row.spend }] : [])} formatValue={(value) => formatCurrencyNumber(value, adsReport.currency)} formatHoverValue={(value) => formatCurrency(value, adsReport.currency)} /><BarChart title="Device performance" valueLabel="Clicks" categoryLabel="devices" rows={adsReport.devices.map((row) => ({ name: chartLabel(row.device ?? "Other"), value: row.clicks, detail: `${count(row.conversions)} conversions · ${formatCurrency(row.spend, adsReport.currency)} spend` }))} /></div>
        <section className="panel campaigns-panel"><div className="panel-header"><div><h2>Campaign performance</h2><p>{adsReport.campaigns.length} campaigns · Google Ads</p></div></div><div className="table-scroll" role="region" aria-label="Google Ads campaign report" tabIndex={0}><table><thead><tr>{["Campaign", "Type", "Status", "Spend", "Clicks", "CTR", "Conversions"].map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead><tbody>{adsReport.campaigns.map((row) => <tr key={row.id}><th scope="row"><span className="campaign-name">{row.name}</span></th><td>{row.campaignType.replaceAll("_", " ")}</td><td><span className={`status ${row.status.toLowerCase()}`}><i />{row.status}</span></td><td className="numeric">{formatCurrency(row.spend, adsReport.currency)}</td><td className="numeric">{count(row.clicks)}</td><td className="numeric">{row.ctr.toFixed(2)}%</td><td className="numeric">{count(row.conversions)}</td></tr>)}</tbody></table></div></section>
      </> : section === "ga4" && ga4Report ? <>
        <div className="content-grid report-content-grid"><ReportTrend title="Sessions over time" description="GA4 sessions" rows={ga4Report.daily.map((row) => ({ date: row.date, value: row.sessions }))} formatValue={(value) => count(Math.round(value))} /><ChannelDonut rows={ga4Report.channels} /></div>
        <div className="content-grid report-content-grid"><BarChart title="Source / medium" valueLabel="Sessions" categoryLabel="source / medium" rows={ga4Report.sourceMediums.map((row) => ({ name: row.name, value: row.sessions }))} /><LandingPagesTable rows={ga4Report.landingPages} /></div><DeviceColumns rows={ga4Report.devices} />
      </> : null}
      <footer className="page-footer"><span>AdPulse Analytics</span><span>{adsReport?.mode === "live" || ga4Report?.mode === "live" ? "Live data · Google APIs" : "Sample data · Mock report"}</span></footer>
      </>}
      </>}
    </div></main>
  </div>;
}

"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  DEFAULT_META_ADS_PREFERENCES, META_LEAD_SOURCES, META_PURCHASE_SOURCES,
  type MetaAdsAccount, type MetaAdsPreferences, type MetaAdsSettings as Settings,
} from "@contracts/meta-ads";
import { apiFetch, getApiError } from "@/lib/api-client";

export function MetaAdsSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [accounts, setAccounts] = useState<MetaAdsAccount[]>([]);
  const [accountId, setAccountId] = useState("");
  const [preferences, setPreferences] = useState<MetaAdsPreferences>(DEFAULT_META_ADS_PREFERENCES);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [pending, setPending] = useState<"connect" | "account" | "preferences" | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; message: string } | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    const status = new URLSearchParams(window.location.search).get("metaConnection");
    if (status === "connected") setFeedback({ kind: "success", message: "Meta authorization was saved." });
    if (status === "error") setFeedback({ kind: "error", message: "Meta could not be connected. Check app access and the OAuth callback, then try again." });
    void apiFetch("/auth/meta-ads/settings", { signal: abort.signal }).then(readJson<Settings>).then((value) => {
      if (abort.signal.aborted) return;
      setSettings(value);
      setAccountId(value.account?.id ?? "");
      setPreferences(value.preferences);
    }).catch((error: Error) => {
      if (!abort.signal.aborted) setFeedback({ kind: "error", message: error.message });
    });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (settings?.connection !== "connected") return;
    const abort = new AbortController();
    setLoadingAccounts(true);
    void apiFetch("/auth/meta-ads/accounts", { signal: abort.signal }).then(readJson<MetaAdsAccount[]>).then((value) => {
      if (!abort.signal.aborted) setAccounts(value);
    }).catch((error: Error) => {
      if (!abort.signal.aborted) setFeedback({ kind: "error", message: error.message });
    }).finally(() => {
      if (!abort.signal.aborted) setLoadingAccounts(false);
    });
    return () => abort.abort();
  }, [settings?.connection]);

  async function connect() {
    setPending("connect");
    setFeedback(null);
    try {
      const { authorizationUrl } = await apiFetch("/auth/meta-ads/start", { method: "POST" }).then(readJson<{ authorizationUrl: string }>);
      const url = new URL(authorizationUrl);
      if (url.origin !== "https://www.facebook.com") throw new Error("Meta returned an unexpected authorization address.");
      window.location.assign(url.toString());
    } catch (error) {
      setFeedback({ kind: "error", message: (error as Error).message });
      setPending(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>, kind: "account" | "preferences") {
    event.preventDefault();
    setPending(kind);
    setFeedback(null);
    try {
      const path = kind === "account" ? "account" : "settings";
      const body = kind === "account" ? { accountId } : preferences;
      const updated = await apiFetch(`/auth/meta-ads/${path}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }).then(readJson<Settings>);
      setSettings(updated);
      setFeedback({ kind: "success", message: kind === "account" ? "Shared Meta ad account saved." : "Meta reporting settings saved." });
    } catch (error) {
      setFeedback({ kind: "error", message: (error as Error).message });
    } finally {
      setPending(null);
    }
  }

  const connected = settings?.connection === "connected";
  const needsReconnect = settings?.connection === "reauth_required";
  return <>
    <section className="google-connection-panel" aria-labelledby="meta-connection-title">
      <div className="google-connection-copy">
        <h2 id="meta-connection-title">Meta authorization</h2>
        <p>Connect the shared Meta ad account for campaign reporting.</p>
        {settings && <p className={`google-connection-status ${connected ? "is-connected" : needsReconnect ? "is-attention" : ""}`} role="status">
          {connected ? "Connected" : needsReconnect ? "Reconnect required" : "Not connected"}
        </p>}
        {!settings && !feedback && <p role="status">Checking Meta connection…</p>}
        {settings && !settings.configured && <p>Meta OAuth credentials and the callback URL are required on the API server.</p>}
        {feedback && <p className={`google-connection-feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>{feedback.message}</p>}
      </div>
      <button className="access-primary-button google-connection-button" type="button" onClick={() => void connect()}
        disabled={!settings?.configured || pending !== null}>
        {pending === "connect" ? "Opening Meta…" : connected || needsReconnect ? "Reconnect Meta" : "Connect Meta"}
      </button>
    </section>
    {connected && <section className="settings-source-panel" aria-labelledby="meta-account-title">
      <div className="settings-source-header"><h2 id="meta-account-title">Shared Meta ad account</h2></div>
      <form className="meta-settings-form" onSubmit={(event) => void save(event, "account")}>
        <div className="settings-source-fields">
          <label className="filter-field"><span>Ad account</span>
            <select value={accountId} onChange={(event) => setAccountId(event.target.value)} disabled={loadingAccounts || pending !== null} required>
              <option value="">{loadingAccounts ? "Loading accounts…" : "Choose an account"}</option>
              {settings?.account && !accounts.some(({ id }) => id === settings.account?.id) &&
                <option value={settings.account.id}>{settings.account.name} · {settings.account.currency}</option>}
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.currency}</option>)}
            </select>
          </label>
        </div>
        <button className="access-primary-button" disabled={!accountId || pending !== null || loadingAccounts || accountId === settings?.account?.id}>
          {pending === "account" ? "Saving…" : "Save ad account"}
        </button>
      </form>
    </section>}
    {settings && <section className="settings-source-panel" aria-labelledby="meta-report-settings-title">
      <div className="settings-source-header"><h2 id="meta-report-settings-title">Result metrics</h2><p>Applies to everyone who can view the shared report.</p></div>
      <form className="meta-settings-form" onSubmit={(event) => void save(event, "preferences")}>
        <div className="settings-source-fields">
          <label className="filter-field"><span>Primary result</span>
            <select value={preferences.primary} onChange={(event) => setPreferences({ ...preferences, primary: event.target.value as MetaAdsPreferences["primary"] })} disabled={pending !== null}>
              <option value="purchases">Purchases</option><option value="leads">Leads</option>
            </select>
          </label>
          <label className="filter-field"><span>Purchase source</span>
            <select value={preferences.purchaseSource} onChange={(event) => setPreferences({ ...preferences, purchaseSource: event.target.value as MetaAdsPreferences["purchaseSource"] })} disabled={pending !== null}>
              {Object.entries(META_PURCHASE_SOURCES).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="filter-field"><span>Lead source</span>
            <select value={preferences.leadSource} onChange={(event) => setPreferences({ ...preferences, leadSource: event.target.value as MetaAdsPreferences["leadSource"] })} disabled={pending !== null}>
              {Object.entries(META_LEAD_SOURCES).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        <p className="google-connection-meta">Secondary result is {preferences.primary === "purchases" ? "Leads" : "Purchases"}.</p>
        <button className="access-primary-button" disabled={pending !== null}>{pending === "preferences" ? "Saving…" : "Save result settings"}</button>
      </form>
    </section>}
  </>;
}

async function readJson<T>(response: Response): Promise<T> {
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new Error(getApiError(value));
  return value as T;
}

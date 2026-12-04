import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { defaultDashboardFilters, validateDashboardFilters } from "../../../../packages/contracts/src/dashboard-filters";
import {
  META_LEAD_SOURCES, META_PURCHASE_SOURCES, type MetaAdsAccount, type MetaAdsAdFollows,
  type MetaAdsPreferences, type MetaAdsReport, type MetaAdsSettings,
} from "../../../../packages/contracts/src/meta-ads";
import { DatabaseService } from "../database/database.service";
import {
  buildMetaTrend, getMetaAdFollows, getMetaMetrics, NO_META_ACTIVITY, type MetaAdFollowsInsightsRow, type MetaInsightsRow,
} from "./meta-ads-report";

interface SettingsRow {
  access_token_ciphertext: Buffer | null;
  access_token_iv: Buffer | null;
  access_token_auth_tag: Buffer | null;
  token_expires_at: Date | null;
  reauth_required: boolean;
  connection_revision: string | null;
  account_id: string | null;
  account_name: string | null;
  account_currency: string | null;
  primary_result: MetaAdsPreferences["primary"];
  purchase_source: MetaAdsPreferences["purchaseSource"];
  lead_source: MetaAdsPreferences["leadSource"];
}

interface GraphPage<T> { data: T[]; paging?: { next?: string; cursors?: { after?: string } } }
interface MetaToken { access_token?: string; expires_in?: number }
interface MetaAccountRow { account_id?: string; name?: string; currency?: string }

const NUMERIC_ID = /^\d{1,32}$/;
const REPORT_FIELDS = "spend,impressions,inline_link_clicks,actions";

class MetaAuthorizationExpired extends Error {}

@Injectable()
export class MetaAdsService {
  constructor(private readonly database: DatabaseService) {}

  async getSettings(): Promise<MetaAdsSettings> {
    const row = await this.readSettings();
    return {
      configured: Boolean(process.env.META_ADS_APP_ID && process.env.META_ADS_APP_SECRET && process.env.META_ADS_LOGIN_CONFIG_ID &&
        process.env.META_ADS_OAUTH_REDIRECT_URI && /^[a-f\d]{64}$/i.test(process.env.META_ADS_TOKEN_ENCRYPTION_KEY ?? "")),
      connection: this.requiresReauth(row) ? "reauth_required" : row.connection_revision ? "connected" : "not_connected",
      account: toAccount(row),
      preferences: toPreferences(row),
    };
  }

  async startAuthorization(state: string, userId: string): Promise<string> {
    const { appId, configId, redirectUri } = this.oauthConfig();
    this.encryptionKey();
    const url = new URL(`https://www.facebook.com/${this.apiVersion()}/dialog/oauth`);
    url.search = new URLSearchParams({
      client_id: appId, config_id: configId, redirect_uri: redirectUri, response_type: "code", state,
    }).toString();
    await this.database.transaction(async (client) => {
      await client.query("DELETE FROM app_meta_ads_oauth_states WHERE expires_at < now()");
      await client.query(
        "INSERT INTO app_meta_ads_oauth_states (state_hash, initiated_by, expires_at) VALUES ($1, $2, now() + interval '10 minutes')",
        [hashState(state), userId],
      );
    });
    return url.toString();
  }

  async consumeAuthorization(state: string): Promise<string | undefined> {
    const result = await this.database.query<{ initiated_by: string }>(
      `DELETE FROM app_meta_ads_oauth_states s USING app_users u
       WHERE s.state_hash = $1 AND s.expires_at > now() AND u.id = s.initiated_by
         AND u.is_super_admin = true AND u.disabled_at IS NULL AND u.must_reset_password = false
       RETURNING s.initiated_by`,
      [hashState(state)],
    );
    return result.rows[0]?.initiated_by;
  }

  async connect(code: string, userId: string): Promise<void> {
    const { appId, appSecret, redirectUri } = this.oauthConfig();
    const shortToken = await this.graph<MetaToken>("oauth/access_token", {
      client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code,
    });
    if (!shortToken.access_token) throw new ServiceUnavailableException("Meta did not provide an access token.");
    const token = await this.graph<MetaToken>("oauth/access_token", {
      grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: shortToken.access_token,
    });
    if (!token.access_token) throw new ServiceUnavailableException("Meta did not provide a long-lived access token.");
    const accounts = await this.listAccounts(token.access_token);
    if (!accounts.length) throw new ServiceUnavailableException("Meta did not return any accessible ad accounts.");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(token.access_token, "utf8"), cipher.final()]);
    const expiresAt = token.expires_in && token.expires_in > 0 ? new Date(Date.now() + token.expires_in * 1000) : null;
    await this.database.transaction(async (client) => {
      await client.query(
        `UPDATE app_meta_ads_settings SET access_token_ciphertext = $1, access_token_iv = $2, access_token_auth_tag = $3,
           token_expires_at = $4, connection_revision = $5, connected_by = $6, reauth_required = false,
           account_id = CASE WHEN account_id = ANY($7::text[]) THEN account_id END,
           account_name = CASE WHEN account_id = ANY($7::text[]) THEN account_name END,
           account_currency = CASE WHEN account_id = ANY($7::text[]) THEN account_currency END
         WHERE connection_key = 'shared'`,
        [encrypted, iv, cipher.getAuthTag(), expiresAt, randomUUID(), userId, accounts.map(({ id }) => id)],
      );
      await client.query("INSERT INTO app_audit_events(actor_user_id, action, details) VALUES ($1, 'meta_ads.connection.authorized', '{}'::jsonb)", [userId]);
    });
  }

  async getAccounts(): Promise<MetaAdsAccount[]> {
    const row = await this.readSettings();
    return this.withConnection(row, (token) => this.listAccounts(token));
  }

  async selectAccount(accountId: unknown): Promise<MetaAdsSettings> {
    if (typeof accountId !== "string" || !NUMERIC_ID.test(accountId)) throw new BadRequestException("Select an accessible Meta ad account.");
    const row = await this.readSettings();
    const accounts = await this.withConnection(row, (token) => this.listAccounts(token));
    const account = accounts.find(({ id }) => id === accountId);
    if (!account) throw new BadRequestException("The selected Meta ad account is not available to this connection.");
    const result = await this.database.query(
      `UPDATE app_meta_ads_settings SET account_id = $1, account_name = $2, account_currency = $3
       WHERE connection_key = 'shared' AND connection_revision = $4 AND reauth_required = false`,
      [account.id, account.name, account.currency, row.connection_revision],
    );
    if (!result.rowCount) throw new ConflictException("The Meta connection changed. Reload Settings and select the account again.");
    return this.getSettings();
  }

  async savePreferences(input: unknown): Promise<MetaAdsSettings> {
    const value = (input ?? {}) as Partial<MetaAdsPreferences>;
    if ((value.primary !== "purchases" && value.primary !== "leads") ||
        typeof value.purchaseSource !== "string" || !Object.prototype.hasOwnProperty.call(META_PURCHASE_SOURCES, value.purchaseSource) ||
        typeof value.leadSource !== "string" || !Object.prototype.hasOwnProperty.call(META_LEAD_SOURCES, value.leadSource)) {
      throw new BadRequestException("Select a primary result and valid purchase and lead sources.");
    }
    await this.database.query(
      "UPDATE app_meta_ads_settings SET primary_result = $1, purchase_source = $2, lead_source = $3 WHERE connection_key = 'shared'",
      [value.primary, value.purchaseSource, value.leadSource],
    );
    return this.getSettings();
  }

  async report(input: unknown): Promise<MetaAdsReport> {
    const { campaignId, period, dateParams } = parseReportScope(input);

    const row = await this.readSettings();
    if (this.requiresReauth(row)) return { state: "reauth_required" };
    const account = toAccount(row);
    if (!account || !row.connection_revision) return { state: "setup_required" };
    const preferences = toPreferences(row);
    try {
      const token = this.decrypt(row);
      const accountPath = `act_${account.id}/insights`;
      const campaignRows = await this.pages<MetaInsightsRow>(accountPath, {
        ...dateParams, level: "campaign", fields: `campaign_id,campaign_name,${REPORT_FIELDS}`,
      }, token);
      const accountCampaigns = campaignRows.flatMap((item) => item.campaign_id ? [{
        id: item.campaign_id, name: item.campaign_name || item.campaign_id, ...getMetaMetrics(item, preferences),
      }] : []);
      const campaignOptions = accountCampaigns.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
      const selectedCampaign = campaignId ? accountCampaigns.find(({ id }) => id === campaignId) : undefined;
      if (campaignId && !selectedCampaign) {
        return { state: "ready", account, period, preferences, totals: NO_META_ACTIVITY, campaignOptions, campaigns: [], daily: [] };
      }
      // A campaign ID is only used as an API path after matching a row from the shared account.
      const path = selectedCampaign ? `${selectedCampaign.id}/insights` : accountPath;
      const query = { ...dateParams, level: selectedCampaign ? "campaign" : "account", fields: REPORT_FIELDS };
      const [accountTotal, daily] = await Promise.all([
        selectedCampaign ? Promise.resolve(undefined) :
          this.pages<MetaInsightsRow>(path, query, token).then(([total]) => total),
        this.pages<MetaInsightsRow>(path, { ...query, fields: `date_start,${REPORT_FIELDS}`, time_increment: "1" }, token),
      ]);
      const hasInsights = Boolean(accountTotal || campaignRows.length || daily.length);
      const totals = selectedCampaign ?? (hasInsights ? getMetaMetrics(accountTotal, preferences) : NO_META_ACTIVITY);
      return {
        state: "ready", account, period, preferences, totals, campaignOptions,
        campaigns: selectedCampaign ? [selectedCampaign] : accountCampaigns.sort((a, b) => (b.spend ?? -1) - (a.spend ?? -1)),
        daily: buildMetaTrend(period, daily, preferences),
      };
    } catch (error) {
      if (!(error instanceof MetaAuthorizationExpired)) throw error;
      await this.markReauth(row);
      return { state: "reauth_required" };
    }
  }

  async instagramFollows(input: unknown): Promise<MetaAdsAdFollows[]> {
    const { campaignId, dateParams } = parseReportScope(input);
    const { accountId } = (input ?? {}) as { accountId?: unknown };
    const row = await this.readSettings();
    const account = toAccount(row);
    if (!account || accountId !== account.id) {
      throw new ConflictException("The selected Meta ad account has changed. Refresh the dashboard and try again.");
    }

    return this.withConnection(row, async (token) => {
      const accountPath = `act_${account.id}/insights`;
      const campaignFilter: Record<string, string> = campaignId
        ? { filtering: JSON.stringify([{ field: "campaign.id", operator: "IN", value: [campaignId] }]) }
        : {};
      const rows = await this.pages<MetaAdFollowsInsightsRow>(accountPath, {
        ...dateParams, ...campaignFilter, level: "ad", fields: "ad_id,ad_name,campaign_id,campaign_name,instagram_profile_follow",
      }, token);
      return getMetaAdFollows(campaignId ? rows.filter((ad) => ad.campaign_id === campaignId) : rows);
    });
  }

  private async readSettings(): Promise<SettingsRow> {
    const result = await this.database.query<SettingsRow>("SELECT * FROM app_meta_ads_settings WHERE connection_key = 'shared'");
    const row = result.rows[0];
    if (!row) throw new ServiceUnavailableException("Meta Ads settings are unavailable. Apply the database migrations.");
    return row;
  }

  private requiresReauth(row: SettingsRow): boolean {
    return row.reauth_required || Boolean(row.token_expires_at && row.token_expires_at.getTime() <= Date.now());
  }

  private async markReauth(row: SettingsRow): Promise<void> {
    await this.database.query(
      "UPDATE app_meta_ads_settings SET reauth_required = true WHERE connection_key = 'shared' AND connection_revision = $1",
      [row.connection_revision],
    );
  }

  private async withConnection<T>(row: SettingsRow, operation: (token: string) => Promise<T>): Promise<T> {
    if (!row.connection_revision || this.requiresReauth(row)) throw new ConflictException("Connect or reconnect Meta Ads in Settings.");
    try {
      return await operation(this.decrypt(row));
    } catch (error) {
      if (!(error instanceof MetaAuthorizationExpired)) throw error;
      await this.markReauth(row);
      throw new ConflictException("The Meta authorization expired or was revoked. Reconnect Meta Ads in Settings.");
    }
  }

  private async listAccounts(token: string): Promise<MetaAdsAccount[]> {
    const accounts = await this.pages<MetaAccountRow>("me/adaccounts", { fields: "account_id,name,currency" }, token);
    return accounts.flatMap((row) => row.account_id && NUMERIC_ID.test(row.account_id) && row.currency && /^[A-Z]{3}$/.test(row.currency)
      ? [{ id: row.account_id, name: row.name || row.account_id, currency: row.currency }]
      : []);
  }

  private async pages<T>(path: string, params: Record<string, string>, token: string): Promise<T[]> {
    const rows: T[] = [];
    const cursors = new Set<string>();
    let after = "";
    do {
      const page = await this.graph<GraphPage<T>>(path, { ...params, limit: "250", ...(after ? { after } : {}) }, token);
      if (!Array.isArray(page.data)) throw new ServiceUnavailableException("Meta returned an unexpected report response.");
      rows.push(...page.data);
      if (!page.paging?.next) return rows;
      after = page.paging.cursors?.after ?? "";
      if (!after || cursors.has(after) || cursors.size >= 199) {
        throw new ServiceUnavailableException("Meta could not return the complete report. Try a shorter date range.");
      }
      cursors.add(after);
    } while (after);
    return rows;
  }

  private async graph<T>(path: string, params: Record<string, string>, token?: string): Promise<T> {
    const url = new URL(`https://graph.facebook.com/${this.apiVersion()}/${path}`);
    url.search = new URLSearchParams(params).toString();
    const appSecret = process.env.META_ADS_APP_SECRET;
    if (token && appSecret) url.searchParams.set("appsecret_proof", createHmac("sha256", appSecret).update(token).digest("hex"));
    let response: Response;
    try {
      response = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(15_000), redirect: "error",
      });
    } catch {
      throw new ServiceUnavailableException("Meta Ads could not be reached. Try again shortly.");
    }
    const body = await response.json().catch(() => null) as (T & { error?: { code?: number } }) | null;
    if (token && (body?.error?.code === 190 || response.status === 401)) throw new MetaAuthorizationExpired();
    if (!response.ok || !body || body.error) throw new ServiceUnavailableException("Meta Ads did not complete the request. Check the app permissions and ad account access.");
    return body;
  }

  private apiVersion(): string {
    const version = process.env.META_ADS_GRAPH_VERSION ?? "v27.0";
    if (!/^v\d+\.\d+$/.test(version)) throw new ServiceUnavailableException("Set a valid META_ADS_GRAPH_VERSION.");
    return version;
  }

  private oauthConfig(): { appId: string; appSecret: string; configId: string; redirectUri: string } {
    const { META_ADS_APP_ID: appId, META_ADS_APP_SECRET: appSecret, META_ADS_LOGIN_CONFIG_ID: configId,
      META_ADS_OAUTH_REDIRECT_URI: redirectUri } = process.env;
    if (!appId || !appSecret || !configId || !redirectUri) throw new ServiceUnavailableException("Configure the Meta OAuth app credentials and callback URL on the API server.");
    let uri: URL;
    try { uri = new URL(redirectUri); } catch { throw new ServiceUnavailableException("Set a valid Meta OAuth callback URL."); }
    if (uri.protocol !== "https:" && !(uri.protocol === "http:" && ["localhost", "127.0.0.1"].includes(uri.hostname) && process.env.NODE_ENV !== "production")) {
      throw new ServiceUnavailableException("Use HTTPS for the Meta OAuth callback.");
    }
    return { appId, appSecret, configId, redirectUri };
  }

  private encryptionKey(): Buffer {
    const key = process.env.META_ADS_TOKEN_ENCRYPTION_KEY ?? "";
    if (!/^[a-f\d]{64}$/i.test(key)) throw new ServiceUnavailableException("Set META_ADS_TOKEN_ENCRYPTION_KEY to a persistent 32-byte hex key.");
    return Buffer.from(key, "hex");
  }

  private decrypt(row: SettingsRow): string {
    if (!row.access_token_ciphertext || !row.access_token_iv || !row.access_token_auth_tag) {
      throw new ConflictException("Connect Meta Ads in Settings.");
    }
    try {
      const cipher = createDecipheriv("aes-256-gcm", this.encryptionKey(), row.access_token_iv);
      cipher.setAuthTag(row.access_token_auth_tag);
      return Buffer.concat([cipher.update(row.access_token_ciphertext), cipher.final()]).toString("utf8");
    } catch {
      throw new ServiceUnavailableException("The stored Meta authorization could not be read. Check the API encryption key.");
    }
  }
}

function parseReportScope(input: unknown) {
  const value = (input ?? {}) as { dateRange?: unknown; campaignId?: unknown };
  const validated = validateDashboardFilters({ ...defaultDashboardFilters(), dateRange: value.dateRange });
  const campaignId = value.campaignId ?? "";
  if (!validated.success) throw new BadRequestException(validated.issues.map(({ message }) => message));
  if (typeof campaignId !== "string" || (campaignId && !NUMERIC_ID.test(campaignId))) throw new BadRequestException("Select a valid Meta campaign.");
  const period = validated.data.dateRange;
  return { campaignId, period, dateParams: { time_range: JSON.stringify({ since: period.startDate, until: period.endDate }) } };
}

function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

function toAccount(row: SettingsRow): MetaAdsAccount | null {
  return row.account_id && row.account_name && row.account_currency
    ? { id: row.account_id, name: row.account_name, currency: row.account_currency }
    : null;
}

function toPreferences(row: SettingsRow): MetaAdsPreferences {
  return { primary: row.primary_result, purchaseSource: row.purchase_source, leadSource: row.lead_source };
}

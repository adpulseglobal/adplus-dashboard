# Meta Ads credentials setup for AdPulse

This guide prepares Meta credentials for the one shared ad account in [AdPulse Meta Ads Phase 1](META-ADS-V1-PLAN.md). You can create the Meta app and test read access now. The Super Admin completes the AdPulse connection in **Settings → Meta Ads** after the API and database migration are deployed.

## What to collect

| Item | Where it comes from | How AdPulse uses it |
| --- | --- | --- |
| **Meta App ID** | Meta App Dashboard → App settings → Basic | Identifies the Meta app during authorization. |
| **Meta App Secret** | Meta App Dashboard → App settings → Basic → Show | Lets the AdPulse backend exchange the authorization code for an access token. Store it in the deployment’s secret store. |
| **Facebook Login for Business Configuration ID** | Facebook Login for Business → Configurations | Identifies the login configuration that requests reporting access. |
| **Meta ad account ID and name** | Ads Manager account selector or Business Settings → Accounts → Ad accounts | Identifies the single account the Super Admin should select. The API uses the form `act_<numeric_id>`. |
| **OAuth redirect URI** | Provided by AdPulse engineering after the callback is deployed | Register this exact HTTPS URL in the Meta app. |
| **User access token** | Meta issues it when the Super Admin authorizes AdPulse | The AdPulse backend stores it securely and uses it to query Meta. |

[Meta app settings](https://developers.facebook.com/docs/graph-api/guides/secure-requests) · [Facebook Login for Business setup](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business#create-a-configuration) · [Meta Ad Account API reference](https://developers.facebook.com/docs/graph-api/reference/ad-account/)

## 1. Confirm business and ad account access

1. Sign in to [Meta Business Settings](https://business.facebook.com/settings/) with the Facebook profile that will authorize AdPulse. That person also needs Super Admin access in AdPulse.
2. Select the organization’s business portfolio. Under **Accounts → Ad accounts**, select the account you want AdPulse to use and record its name and numeric ID.
3. Confirm the profile is assigned to that account and can open its campaign performance in Ads Manager. If access is missing, ask the portfolio admin to grant permission to view performance. For the initial test, also assign the profile an appropriate role on the Meta developer app.

[Meta guide to ad account access](https://developers.facebook.com/docs/business-management-apis/business-asset-management/guides/ad-accounts/)

## 2. Create the Meta app and get its credentials

1. Open [Meta for Developers](https://developers.facebook.com/apps/creation/) and create an app named **AdPulse Reporting** using a work contact email. Complete developer registration if prompted.
2. Select the Marketing API use case for measuring ad performance, commonly labeled **Measure ad performance data with Marketing API**. Check that it supports **Facebook Login for Business** for the planned connection.
3. Connect the app to the organization’s business portfolio. Review the requirements shown by Meta, then finish creating the app.
4. Open **App settings → Basic**. Record the **App ID**. Use **Show** beside **App Secret** and save the secret directly in the deployment’s approved secret store or an approved password manager until deployment. Keep secrets and tokens out of chat, email, screenshots, and source control.

[Meta app creation guide](https://developers.facebook.com/documentation/development/create-an-app) · [Meta guidance on the App Secret](https://developers.facebook.com/docs/graph-api/guides/secure-requests)

## 3. Configure read access

1. In the app dashboard, confirm **`ads_read`** is available for the use case and check the **Marketing API Access Tier**. The older name in Meta’s documentation is **Ads Management Standard Access**.
2. Start by verifying Standard Access with the organization’s own ad account and a profile that has the appropriate Meta roles. If Meta shows an App Review, Advanced Access, or business verification requirement for the intended connection, follow the requirement shown for this app.
3. Open **Facebook Login for Business → Configurations → Create configuration**. Name it **AdPulse Reporting**, choose **User access token**, select ad accounts if the configuration asks for assets, and request **`ads_read`** for campaign reporting. Save the **Configuration ID**. The scope is aggregate campaign reporting, including lead counts. It does not require campaign write access or individual lead records.

[Meta Marketing API authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization) · [Facebook Login for Business configuration](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business#create-a-configuration)

## 4. Test report access before AdPulse is ready

1. Open [Graph API Explorer](https://developers.facebook.com/tools/explorer/). Select **AdPulse Reporting**, choose **User Access Token**, add **`ads_read`**, and generate a test token using the authorized Facebook profile.
2. Keep the token in Explorer. Submit this read-only **GET** request in the query field, replacing `YOUR_AD_ACCOUNT_ID` with the numeric ID. Choose a date preset covering a period with known campaign activity.

   ```text
   act_YOUR_AD_ACCOUNT_ID/insights?level=campaign&fields=campaign_id,campaign_name,spend,impressions,reach&date_preset=last_30d
   ```

3. Confirm the response contains the expected campaigns and that spend and impressions agree with Ads Manager for the same dates. An empty data array can mean the date range had no activity. For a permissions error, check the selected app, the token’s `ads_read` permission, and the profile’s access to that ad account.

This test checks Marketing API read access. The AdPulse OAuth connection requires its own test after deployment. [Graph API Explorer guide](https://developers.facebook.com/docs/graph-api/guides/explorer) · [Ad Account Insights reference](https://developers.facebook.com/docs/graph-api/reference/adaccount/insights/)

## 5. Complete the AdPulse connection after deployment

1. Use the API’s public HTTPS origin with the route `/auth/meta-ads/callback`. Add the full URL under **Facebook Login for Business → Settings → Valid OAuth Redirect URIs** and use the exact same value in the API configuration. Add the exact callback location to Nginx so the callback query is excluded from access logs. [Production Nginx routing](PRODUCTION-ENVIRONMENT.md#nginx-routing)
2. Provide engineering with the **App ID**, **Configuration ID**, and **ad account name and ID**. Provide the secret-store location or access through the approved deployment process.
3. In **AdPulse → Settings → Meta Ads**, the Super Admin clicks **Connect Meta**, authorizes read access in Meta, and selects the agreed ad account. AdPulse exchanges the authorization code server-side and uses the resulting token for reports.
4. Verify the connected account name, run a campaign report, and confirm the reconnect flow works when authorization expires or is revoked.

[Meta OAuth login flow](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow) · [Facebook Login for Business settings](https://developers.facebook.com/documentation/facebook-login/facebook-login-for-business)

### API deployment settings

Apply migration `004_meta_ads.sql` before opening the report. Configure these values on the API server.

| Variable | Value |
| --- | --- |
| `META_ADS_APP_ID` | Meta App ID |
| `META_ADS_APP_SECRET` | Meta App Secret from the deployment secret store |
| `META_ADS_LOGIN_CONFIG_ID` | Facebook Login for Business Configuration ID |
| `META_ADS_OAUTH_REDIRECT_URI` | The HTTPS callback URL registered in Meta |
| `META_ADS_TOKEN_ENCRYPTION_KEY` | A persistent random 32-byte key represented as 64 hexadecimal characters. Generate it in your secret management workflow and retain it across deploys. |
| `META_ADS_GRAPH_VERSION` | Optional Graph API version override. The default is `v27.0`. |

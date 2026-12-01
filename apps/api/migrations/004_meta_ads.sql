INSERT INTO app_permissions (code, description)
VALUES ('meta_ads.view', 'View Meta Ads campaign reports')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE app_meta_ads_settings (
  connection_key text PRIMARY KEY CHECK (connection_key = 'shared'),
  access_token_ciphertext bytea,
  access_token_iv bytea,
  access_token_auth_tag bytea,
  token_expires_at timestamptz,
  reauth_required boolean NOT NULL DEFAULT false,
  connection_revision uuid,
  connected_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  account_id text,
  account_name text,
  account_currency text,
  primary_result text NOT NULL DEFAULT 'purchases' CHECK (primary_result IN ('purchases', 'leads')),
  purchase_source text NOT NULL DEFAULT 'website' CHECK (purchase_source IN ('website', 'all')),
  lead_source text NOT NULL DEFAULT 'instant_form' CHECK (lead_source IN ('instant_form', 'website', 'all')),
  CHECK ((account_id IS NULL AND account_name IS NULL AND account_currency IS NULL)
      OR (account_id IS NOT NULL AND account_name IS NOT NULL AND account_currency IS NOT NULL)),
  CHECK ((access_token_ciphertext IS NULL AND access_token_iv IS NULL AND access_token_auth_tag IS NULL AND connection_revision IS NULL)
      OR (access_token_ciphertext IS NOT NULL AND access_token_iv IS NOT NULL AND access_token_auth_tag IS NOT NULL AND connection_revision IS NOT NULL))
);

INSERT INTO app_meta_ads_settings (connection_key) VALUES ('shared');

CREATE TABLE app_meta_ads_oauth_states (
  state_hash text PRIMARY KEY,
  initiated_by uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX app_meta_ads_oauth_states_expiry_idx ON app_meta_ads_oauth_states (expires_at);

# Matched games and rewarded ads

Guests get 10 matched starts per UTC day. Free accounts get 15, then can opt into one ad for three more each time the allowance runs out. Plus has unlimited daily starts. Existing limits on concurrent games and puzzles still apply. Starts are shared across games. Stopping a search and aborting before play cost nothing. Midnight UTC clears unused rewards and outstanding tickets. An ongoing game can finish.

The 15 and 3 values are initial product choices. Compare repeat play, completed ads per eligible account, net revenue per eligible account and Plus conversion before tuning them.

## Release setup

The account owner completes publisher and payout verification, approves eligible audiences and seller relationships, and grants access to the chosen domain and production environment. Keep credentials in the production environment, outside chat and source control.

The release operator can then configure hosting, wire callbacks, publish the policy, run the health workflow and collect evidence. A push to main triggers Release. Verify the mobile build and distribution separately. A successful Worker release alone does not prove that installed apps have the new controls.

1. Register the rewards subdomain with AppLixir. Check that Cloudflare manages the zone and the hostname is available for a [Worker custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Use a dedicated hostname without app cookies. Confirm consent handling, audience settings, privacy disclosures and store eligibility. Both mobile platforms open [the hosted player](../apps/product-ts/reward-player/index.html) in a browser.
2. Configure [AppLixir callbacks](https://support.applixir.com/applixir-integration/integration-for-html5-sites-apps/step-4-setting-up-local-callback-360053188774) for GET to `https://<api-host>/api/rewards/callback` with **MD5 and TID**. Generate a private random secret of at least 32 characters and set the same value on both sides. Suppress callback query strings in logs at every layer because the provider can send the secret. Never cache callbacks.
3. In GitHub's production environment, set secrets `APPLIXIR_API_KEY` (player key), `APPLIXIR_GAME_ID` and `APPLIXIR_CALLBACK_SECRET`. Only the public key and opaque ticket go to the player.
4. Set production variable `APPLIXIR_ADS_TXT` last, with the approved [dashboard seller records](https://support.applixir.com/applixir-integration/integration-for-html5-sites-apps/step-6-updating-ads-txt-360053188694), one per line including the account's AppLixir DIRECT record. This enables the player deployment step. Release and Health derive `REWARD_PLAYER_URL` from the configured product domain. Never put credentials in this public variable. Verify the mobile stores list the correct developer domain.
5. Release on main prepares static assets, validates the seller block and hostname, and uses Wrangler to deploy the dedicated player. The main app serves the same records at /ads.txt and /app-ads.txt and retains the existing AdSense entry on the web. A release with no seller variable skips player deployment. The production health check still requires ads to be configured. Inspect the independent player deployment if a later release stage fails. Rolling back the app does not roll back that Worker.
6. Publish the current permission policy with the app. Check effective limits with the serving-people scenario. An older stored policy can override defaults.

## Billing and monitoring

Production selects Stripe. Confirm the Stripe event destination points at the billing callback and that the account can retrieve events. When configured, the webhook signing secret must match that endpoint. Paddle needs its own notification secret if selected.

For native payments, configure the Apple key ID, issuer ID, signing key, bundle ID and environment under `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_PRIVATE_KEY`, `APPLE_IAP_BUNDLE_ID` and `APPLE_IAP_ENVIRONMENT`. For Google Play, set `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`, `GOOGLE_PLAY_PACKAGE_NAME` and `GOOGLE_PLAY_PUBSUB_TOKEN`. Use the production environment secret store.

Verify each offered web payment provider in live mode, product and price mappings, signed notices and the Plus management page. Confirm that Apple and Google product identifiers, store accounts and notification endpoints match the released builds. Use sandbox or approved test purchases separately from production readiness probes.

In the GitHub production environment verify variables `OBS_PROMETHEUS_URL` and `OBS_PROMETHEUS_USER` and secret `OBS_TEMPO_TOKEN`. The payments objectives require every daily payment check, 99.99% of confirmations handled correctly and 99.9% of paid access granted within 30 seconds over seven days. Check membership recovery objectives separately. Resolve missing measurements before declaring success.

## Evidence required before sign-off

Run from apps/product-ts in the production health environment.

```sh
bun run health --target prd specs/billing/payments.feature specs/runtime/serving-people.feature
bun run health --target prd --objectives specs/billing/payments.openslo.yaml specs/billing/membership-recovery.openslo.yaml
```

Readiness checks the configuration, player markup, every configured seller on the player and developer site, refusal of unsigned callbacks and refusal of unauthenticated requests for offers. The seven-day reward objective requires 99.99% of verified callbacks to be recorded or deduplicated within five seconds. Missing and expired tickets count as failures. This measures processing after receipt. It cannot detect a video that never starts, a missing provider callback or a client that misses a sync. No observations cannot prove compliance.

On web, Android and iOS, use approved provider test inventory to check the following. Record release, platform, UTC time, result and redacted evidence. Never use live ad traffic for automated tests.

- A free account can play 15 games. Skip or decline an ad and confirm the next start stays blocked. Check that unavailable inventory allows returning to the app.
- Complete one ad. Confirm the same account on two devices sees three extra starts total, including after a reload. Verify starts 16–18 work and 19 needs a new reward. Confirm a duplicate delivery adds nothing. Check expiry across midnight.
- Verify guest refusal at 10 and Plus play past 15 without ads. Use provider-approved billing tests for purchase, renewal, cancellation, expiry, refund and restoration. Confirm access follows the effective membership on a second device.
- Reconcile provider completion counts with received events and credits. Investigate missing callbacks separately from processing latency. If reward issuance is impaired, clear the seller variable and redeploy to stop new offers. Keep the callback keys in place while pending confirmations drain. Preserve the ledger for reconciliation.

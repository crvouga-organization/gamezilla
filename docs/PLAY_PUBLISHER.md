# Google Play publisher

Android testers get web updates through the OTA feeds, but new native
builds reach Play only through `mobile:play` in
[Deploy Mobile](../.github/workflows/deploy-mobile.yml). That job signs the
bundle with the upload key, exchanges a GitHub OIDC token for an
Android Publisher API token, and releases to the internal track.

## Configuration (already applied)

The Workload Identity Federation pool, publisher service account, required
APIs, and the `PLAY_WORKLOAD_IDENTITY_PROVIDER` /
`PLAY_PUBLISHER_SERVICE_ACCOUNT` variables in the `mobile-internal` and
`mobile-production` GitHub environments are managed by
[apps/client/infra/play-publisher](../apps/client/infra/play-publisher).

- GCP project: `gamezilla-494422` (project number `812485685559`)
- Service account: `mobile-play-publisher@gamezilla-494422.iam.gserviceaccount.com`
- Package: `app.gamezilla.mobile`

To re-apply after a Google sign-in (the ADC file lives in
`~/.config/gamezilla-mobile-signing/gcloud`, never in the repo):

```bash
export CLOUDSDK_CONFIG="$HOME/.config/gamezilla-mobile-signing/gcloud"
export GOOGLE_APPLICATION_CREDENTIALS="$CLOUDSDK_CONFIG/application_default_credentials.json"
export TF_DATA_DIR="$HOME/.config/gamezilla-mobile-signing/tofu"
export TF_VAR_gcp_project_id=gamezilla-494422
export TF_VAR_github_owner=crvouga-organization
export TF_VAR_github_repo=gamezilla
export GITHUB_TOKEN=$(gh auth token)
cd apps/client/infra/play-publisher
tofu init -backend=false -input=false -lockfile=readonly
# Keep state outside the repo (it is gitignored, but store it with the
# credentials instead): -state="$HOME/.config/gamezilla-mobile-signing/tofu/state/play-publisher.tfstate"
tofu apply -input=false -state="$HOME/.config/gamezilla-mobile-signing/tofu/state/play-publisher.tfstate"
```

Signing secrets (`ANDROID_UPLOAD_STORE_B64`, `ANDROID_STORE_PASSWORD`,
`ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS`) are separate and must all be
present with the `PLAY_*` variables. `mobile:play` fails instead of
signing without uploading when any of the six is missing, so a green run
always means the internal track was updated.

## Play Console grant (one-time, account owner only)

Google Cloud owns the service account; Play Console owns release rights.
In Play Console for `app.gamezilla.mobile`, invite
`mobile-play-publisher@gamezilla-494422.iam.gserviceaccount.com` under
Users and permissions and grant release access to the internal track.
Without this grant the OIDC exchange succeeds but the internal-track
release is rejected. No other Google account step is required: the
Android Publisher API cannot create the app record or grant this
permission, and the upload key in GitHub is the registered upload key.

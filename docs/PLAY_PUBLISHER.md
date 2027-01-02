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

- GCP project: `{gcp_project_id}` (project number `812485685559`)
- Service account: `mobile-play-publisher@{gcp_project_id}.iam.gserviceaccount.com`
- Package: `app.{namespace}.mobile`

To re-apply after a Google sign-in, use the local signing directory
(`~/.config/{namespace}-mobile-signing/`, never committed) and the
project ID from the command above:

```bash
export CLOUDSDK_CONFIG="$HOME/.config/{namespace}-mobile-signing/gcloud"
export GOOGLE_APPLICATION_CREDENTIALS="$CLOUDSDK_CONFIG/application_default_credentials.json"
export TF_DATA_DIR="$HOME/.config/{namespace}-mobile-signing/tofu"
export TF_VAR_gcp_project_id={gcp_project_id}
export TF_VAR_github_owner={github_owner}
export TF_VAR_github_repo={github_repo}
export GITHUB_TOKEN=$(gh auth token)
cd apps/client/infra/play-publisher
tofu init -backend=false -input=false -lockfile=readonly
# Keep state outside the repo (it is gitignored, but store it with the
# credentials instead):
tofu apply -input=false -state="$HOME/.config/{namespace}-mobile-signing/tofu/state/play-publisher.tfstate"
```

Signing secrets (`ANDROID_UPLOAD_STORE_B64`, `ANDROID_STORE_PASSWORD`,
`ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS`) are separate and must all be
present with the `PLAY_*` variables. `mobile:play` fails instead of
signing without uploading when any of the six is missing, so a green run
always means the internal track was updated.

## Play Console setup (one-time, account owner only)

Google Cloud owns the service account; Play Console owns the app record
and release rights. The Android Publisher API cannot create either, so
these two steps are manual:

1. Create the app: Play Console > All apps > Create app, name `{brand}`,
   default language English (United States), app, free. The package name
   `app.{namespace}.mobile` is assigned when the first bundle is
   uploaded.
2. Invite `mobile-play-publisher@{gcp_project_id}.iam.gserviceaccount.com`
   under Users and permissions and grant release access to the internal
   track.

Until step 1 is done, `mobile:play` fails with "Package not found" (the
OIDC exchange and signing succeed). Until step 2 is done, the
internal-track release is rejected. The upload key in GitHub is the
registered upload key; do not regenerate it.

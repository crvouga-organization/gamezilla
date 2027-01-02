#!/usr/bin/env bash
set -euo pipefail
: "${NAMESPACE:?set NAMESPACE to the product namespace used in app.<namespace>.mobile}"
: "${TF_VAR_gcp_project_id:?set TF_VAR_gcp_project_id to the Play publisher Google Cloud project}"
: "${TF_VAR_github_owner:?set TF_VAR_github_owner to the repository owner}"
: "${TF_VAR_github_repo:?set TF_VAR_github_repo to the repository name}"
signing="$HOME/.config/$NAMESPACE-mobile-signing"
export CLOUDSDK_CONFIG="$signing/gcloud"
export GOOGLE_APPLICATION_CREDENTIALS="$CLOUDSDK_CONFIG/application_default_credentials.json"
export TF_DATA_DIR="$signing/tofu"
GITHUB_TOKEN=$(gh auth token)
export GITHUB_TOKEN
mkdir -p "$TF_DATA_DIR/state"
cd "$(dirname "$0")"
tofu init -backend=false -input=false -lockfile=readonly
tofu apply -input=false -state="$TF_DATA_DIR/state/play-publisher.tfstate"

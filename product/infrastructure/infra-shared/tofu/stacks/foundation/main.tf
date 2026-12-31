locals {
  secret_names = jsondecode(file("${path.module}/secrets.json"))
}

module "names" {
  source  = "../../modules/naming"
  project = var.project
  suffix  = var.suffix
}

data "cloudflare_zone" "this" {
  filter = {
    name    = var.cloudflare.zone_name
    account = { id = var.cloudflare.account_id }
  }
}

module "object_store" {
  source      = "../../modules/object-store"
  account_id  = var.cloudflare.account_id
  bucket_name = module.names.bucket
  token_name  = module.names.s3_token

  release_archive_prefix   = "${var.project}/release-assets/"
  sync_blobs_prefix        = "${var.project}/sync-blobs/"
  telemetry_archive_prefix = "${var.project}/telemetry/${var.env}/"
}

module "secrets" {
  source         = "../../modules/secrets"
  repository     = var.github.repo
  environment    = var.suffix
  generated      = local.secret_names.generated
  derived_names  = local.secret_names.derived
  variable_names = local.secret_names.derived_variables
  derived = {
    DATABASE_URL               = module.database.database_url
    CLOUDFLARE_ANALYTICS_TOKEN = cloudflare_account_token.usage.value
    HYPERDRIVE_ID              = module.database.hyperdrive_id
    API_URL                    = "https://${var.hosts.api}"
    VITE_API_URL               = "https://${var.hosts.api}"
    S3_BUCKET                  = module.object_store.bucket
    S3_ENDPOINT                = module.object_store.endpoint
    S3_REGION                  = module.object_store.region
    S3_ACCESS_KEY_ID           = module.object_store.access_key_id
    S3_SECRET_ACCESS_KEY       = module.object_store.secret_access_key
    OBS_READONLY_DATABASE_URL  = module.database.obs_readonly_database_url
  }
}

module "database" {
  source          = "../../modules/database"
  organization    = var.planetscale.organization
  region          = var.planetscale.region
  database_name   = module.names.database
  production      = var.protection == "production"
  account_id      = var.cloudflare.account_id
  hyperdrive_name = module.names.hyperdrive
}

resource "github_repository_environment" "database_maintenance" {
  count             = var.protection == "production" ? 1 : 0
  repository        = var.github.repo
  environment       = "database-maintenance"
  can_admins_bypass = false
  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true
  }
}

resource "github_repository_environment_deployment_policy" "database_maintenance" {
  count          = var.protection == "production" ? 1 : 0
  repository     = var.github.repo
  environment    = github_repository_environment.database_maintenance[0].environment
  branch_pattern = "main"
}

resource "github_actions_environment_secret" "database_maintenance" {
  count           = var.protection == "production" ? 1 : 0
  repository      = var.github.repo
  environment     = github_repository_environment.database_maintenance[0].environment
  secret_name     = "DATABASE_MAINTENANCE_URL"
  plaintext_value = module.database.maintenance_url
  depends_on      = [github_repository_environment_deployment_policy.database_maintenance]
}

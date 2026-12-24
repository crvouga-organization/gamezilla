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

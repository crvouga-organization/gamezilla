module "prod_names" {
  source  = "../../modules/naming"
  project = var.project
  suffix  = var.suffix
}

module "names" {
  source  = "../../modules/naming"
  project = var.project
  suffix  = var.test_suffix
}

locals {
  database    = module.prod_names.database
  pg_database = "postgres"
  pg_port     = 5432
  worker_name = "${var.project}-${var.test_suffix}"
  hostname    = "${var.test_suffix}.${var.cloudflare.zone_name}"
  installer   = "${path.module}/../../../../../app-shell/app-shell-server"
}

# Standalone resources follow stacks/restore-drill so production's
# modules/database/main.tf and foundation/imports.tf stay completely unchanged.
resource "planetscale_postgres_branch" "load_test" {
  count = var.active ? 1 : 0

  organization       = var.planetscale.organization
  database           = local.database
  name               = var.branch_name
  parent_branch      = var.parent_branch
  region             = var.planetscale.region
  cluster_size       = var.cluster_size
  deletion_protected = false

  # Omitting backup_id forks schema only without cloning production rows.
  parameters = {
    pgconf = { shared_preload_libraries = "pg_stat_statements" }
  }
}

resource "planetscale_postgres_branch_role" "load_test_migrate" {
  count = var.active ? 1 : 0

  organization    = var.planetscale.organization
  database        = local.database
  branch          = planetscale_postgres_branch.load_test[0].name
  name            = "migrate"
  successor       = "postgres"
  inherited_roles = ["postgres"]
}

resource "planetscale_postgres_branch_role" "load_test_app" {
  count = var.active ? 1 : 0

  organization    = var.planetscale.organization
  database        = local.database
  branch          = planetscale_postgres_branch.load_test[0].name
  name            = "app"
  inherited_roles = ["pg_read_all_data", "pg_write_all_data"]
}

resource "planetscale_postgres_branch_role" "load_test_delivery" {
  count = var.active ? 1 : 0

  organization    = var.planetscale.organization
  database        = local.database
  branch          = planetscale_postgres_branch.load_test[0].name
  name            = "delivery"
  inherited_roles = []
}

resource "planetscale_postgres_branch_role" "load_test_runtime" {
  count = var.active ? 1 : 0

  organization    = var.planetscale.organization
  database        = local.database
  branch          = planetscale_postgres_branch.load_test[0].name
  name            = "runtime"
  inherited_roles = []
}

resource "planetscale_postgres_branch_role" "load_test_obs_read" {
  count = var.active ? 1 : 0

  organization    = var.planetscale.organization
  database        = local.database
  branch          = planetscale_postgres_branch.load_test[0].name
  name            = "obs_read"
  inherited_roles = ["pg_read_all_data", "pg_monitor"]
}

locals {
  migrate_role  = one(planetscale_postgres_branch_role.load_test_migrate)
  delivery_role = one(planetscale_postgres_branch_role.load_test_delivery)
  runtime_role  = one(planetscale_postgres_branch_role.load_test_runtime)
  obs_read_role = one(planetscale_postgres_branch_role.load_test_obs_read)

  migrate_host = local.migrate_role == null ? null : regex(
    "^[^:/]+",
    replace(replace(local.migrate_role.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
  delivery_host = local.delivery_role == null ? null : regex(
    "^[^:/]+",
    replace(replace(local.delivery_role.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
  runtime_host = local.runtime_role == null ? null : regex(
    "^[^:/]+",
    replace(replace(local.runtime_role.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
  obs_host = local.obs_read_role == null ? null : regex(
    "^[^:/]+",
    replace(replace(local.obs_read_role.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )

  maintenance_url = local.migrate_role == null ? null : "postgresql://${urlencode(local.migrate_role.username)}:${urlencode(local.migrate_role.password)}@${local.migrate_host}:${local.pg_port}/${local.pg_database}?sslmode=verify-full"
  delivery_url    = local.delivery_role == null ? null : "postgresql://${urlencode(local.delivery_role.username)}:${urlencode(local.delivery_role.password)}@${local.delivery_host}:${local.pg_port}/${local.pg_database}?sslmode=verify-full"
  runtime_url     = local.runtime_role == null ? null : "postgresql://${urlencode(local.runtime_role.username)}:${urlencode(local.runtime_role.password)}@${local.runtime_host}:${local.pg_port}/${local.pg_database}?sslmode=verify-full"
  obs_read_url    = local.obs_read_role == null ? null : "postgresql://${urlencode(local.obs_read_role.username)}:${urlencode(local.obs_read_role.password)}@${local.obs_host}:${local.pg_port}/${local.pg_database}?sslmode=verify-full"
}

resource "terraform_data" "delivery_grants" {
  count = var.active ? 1 : 0

  triggers_replace = [
    "authenticated-role-v2",
    planetscale_postgres_branch_role.load_test_migrate[0].id,
    planetscale_postgres_branch_role.load_test_runtime[0].id,
    planetscale_postgres_branch_role.load_test_delivery[0].id,
    filesha256("${local.installer}/scripts/install-delivery.ts"),
    filesha256("${local.installer}/src/install-delivery.ts"),
    filesha256("${local.installer}/src/history-privileges.ts"),
    filesha256("${path.module}/../../../../../../platform/db/db-schema-postgres-shared/src/emit.ts"),
  ]

  provisioner "local-exec" {
    working_dir = local.installer
    command     = "bun run scripts/install-delivery.ts"
    environment = {
      DATABASE_MAINTENANCE_URL = local.maintenance_url
      DELIVERY_URL             = local.delivery_url
      RUNTIME_URL              = local.runtime_url
    }
  }
}

resource "cloudflare_hyperdrive_config" "load_test" {
  count = var.active ? 1 : 0

  depends_on              = [terraform_data.delivery_grants]
  account_id              = var.cloudflare.account_id
  name                    = module.names.hyperdrive
  origin_connection_limit = 10

  origin = {
    scheme   = "postgres"
    host     = local.runtime_host
    port     = local.pg_port
    database = local.pg_database
    user     = local.runtime_role.username
    password = local.runtime_role.password
  }

  caching = {
    disabled = true
  }
}

module "object_store" {
  count = var.active ? 1 : 0

  source      = "../../modules/object-store"
  account_id  = var.cloudflare.account_id
  bucket_name = module.names.bucket
  token_name  = module.names.s3_token

  release_archive_prefix   = "${var.project}/release-assets/"
  sync_blobs_prefix        = "${var.project}/sync-blobs/"
  telemetry_archive_prefix = "${var.project}/telemetry/${var.test_suffix}/"
}

data "cloudflare_zone" "load_test" {
  count = var.active ? 1 : 0

  filter = {
    name    = var.cloudflare.zone_name
    account = { id = var.cloudflare.account_id }
  }
}

# Attached after the test Worker is deployed (domain_active = true) and
# removed before the test Worker is deleted; stacks/edge stays untouched.
resource "cloudflare_workers_custom_domain" "load_test" {
  count = var.active && var.domain_active ? 1 : 0

  account_id = var.cloudflare.account_id
  zone_id    = data.cloudflare_zone.load_test[0].zone_id
  hostname   = local.hostname
  service    = local.worker_name
}

output "hostname" {
  description = "Isolated custom hostname attached to the test Worker via OpenTofu."
  value       = local.hostname
}

output "api_origin" {
  description = "Isolated HTTPS origin for the M3 load-test Worker (never workers.dev or production)."
  value       = "https://${local.hostname}"
}

output "active" {
  description = "Whether the isolated load-test resources are currently provisioned."
  value       = var.active
}

output "worker_name" {
  description = "Isolated Worker script name (never production)."
  value       = local.worker_name
}

output "database" {
  description = "PlanetScale database hosting the ephemeral test branch."
  value       = local.database
}

output "branch" {
  description = "Ephemeral PlanetScale branch name."
  value       = one(planetscale_postgres_branch.load_test[*].name)
}

output "hyperdrive_id" {
  description = "Hyperdrive config bound to the isolated test Worker."
  value       = one(cloudflare_hyperdrive_config.load_test[*].id)
}

output "hyperdrive_name" {
  description = "Hyperdrive config name for read-only absence checks."
  value       = module.names.hyperdrive
}

output "bucket" {
  description = "Isolated R2 bucket name."
  value       = module.names.bucket
}

output "s3_token_name" {
  description = "Isolated R2 S3 token name for read-only absence checks."
  value       = module.names.s3_token
}

output "s3_endpoint" {
  description = "R2 S3 endpoint for the isolated test bucket."
  value       = one(module.object_store[*].endpoint)
}

output "s3_region" {
  description = "R2 S3 region."
  value       = one(module.object_store[*].region)
}

output "s3_access_key_id" {
  description = "Scoped S3 access key ID for the isolated test bucket."
  value       = one(module.object_store[*].access_key_id)
}

output "s3_secret_access_key" {
  description = "Scoped S3 secret access key for the isolated test bucket."
  value       = one(module.object_store[*].secret_access_key)
  sensitive   = true
}

output "database_url" {
  description = "Delivery connection string for the ephemeral test branch only."
  value       = local.delivery_url
  sensitive   = true
  depends_on  = [terraform_data.delivery_grants]
}

output "obs_readonly_database_url" {
  description = "Read-only connection string for measuring pg_stat_statements on the ephemeral test branch."
  value       = local.obs_read_url
  sensitive   = true
}

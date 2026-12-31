terraform {
  required_providers {
    cloudflare  = { source = "cloudflare/cloudflare" }
    planetscale = { source = "planetscale/planetscale" }
  }
}

variable "organization" {
  type        = string
  description = "PlanetScale organization slug (global.tfvars.json)."
}

variable "region" {
  type        = string
  description = "PlanetScale region slug. Both databases stay in this region."
}

variable "database_name" {
  type        = string
  description = "This environment's Postgres database. Creating the branch creates it."
}

variable "production" {
  type        = bool
  description = "Production's branch cannot be destroyed or replaced by OpenTofu."
}

variable "account_id" {
  type        = string
  description = "Cloudflare account the Hyperdrive config lives in."
}

variable "hyperdrive_name" {
  type = string
}

locals {
  branch_name  = "main"
  database     = "postgres"
  port         = 5432
  cluster_size = "PS_DEV_AWS_ARM"
}

resource "planetscale_postgres_branch" "production" {
  count = var.production ? 1 : 0

  organization       = var.organization
  database           = var.database_name
  name               = local.branch_name
  region             = var.region
  cluster_size       = local.cluster_size
  deletion_protected = true

  parameters = {
    pgconf = { shared_preload_libraries = "pg_stat_statements" }
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "planetscale_postgres_branch" "standard" {
  count = var.production ? 0 : 1

  organization       = var.organization
  database           = var.database_name
  name               = local.branch_name
  region             = var.region
  cluster_size       = local.cluster_size
  deletion_protected = false
}

resource "planetscale_postgres_backup_policy" "production_daily" {
  organization    = var.organization
  database        = var.database_name
  name            = "Production daily"
  target          = "production"
  frequency_unit  = "hour"
  frequency_value = 12
  retention_unit  = "day"
  retention_value = 2
  schedule_time   = "12:05"

  depends_on = [
    planetscale_postgres_branch.production,
    planetscale_postgres_branch.standard,
  ]

  lifecycle {
    prevent_destroy = true
  }
}

resource "planetscale_postgres_backup_policy" "development_daily" {
  organization    = var.organization
  database        = var.database_name
  name            = "Development daily"
  target          = "development"
  frequency_unit  = "hour"
  frequency_value = 12
  retention_unit  = "day"
  retention_value = 2
  schedule_time   = "16:55"

  depends_on = [
    planetscale_postgres_branch.production,
    planetscale_postgres_branch.standard,
  ]

  lifecycle {
    prevent_destroy = true
  }
}

resource "planetscale_postgres_branch_role" "migrate" {
  organization    = var.organization
  database        = var.database_name
  branch          = local.branch_name
  name            = "migrate"
  successor       = var.production ? null : "postgres"
  inherited_roles = ["postgres"]

  depends_on = [
    planetscale_postgres_branch.production,
    planetscale_postgres_branch.standard,
  ]
}

resource "planetscale_postgres_branch_role" "app" {
  organization    = var.organization
  database        = var.database_name
  branch          = local.branch_name
  name            = "app"
  inherited_roles = ["pg_read_all_data", "pg_write_all_data"]

  depends_on = [
    planetscale_postgres_branch.production,
    planetscale_postgres_branch.standard,
  ]
}

resource "planetscale_postgres_branch_role" "delivery" {
  organization    = var.organization
  database        = var.database_name
  branch          = local.branch_name
  name            = "delivery"
  inherited_roles = []

  depends_on = [planetscale_postgres_branch.production, planetscale_postgres_branch.standard]
}

resource "planetscale_postgres_branch_role" "runtime" {
  organization    = var.organization
  database        = var.database_name
  branch          = local.branch_name
  name            = "runtime"
  inherited_roles = []

  depends_on = [planetscale_postgres_branch.production, planetscale_postgres_branch.standard]
}

resource "planetscale_postgres_branch_role" "obs_read" {
  organization    = var.organization
  database        = var.database_name
  branch          = local.branch_name
  name            = "obs_read"
  inherited_roles = ["pg_read_all_data", "pg_monitor"]

  depends_on = [
    planetscale_postgres_branch.production,
    planetscale_postgres_branch.standard,
  ]
}

locals {
  migrate_host = regex(
    "^[^:/]+",
    replace(replace(planetscale_postgres_branch_role.migrate.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
  runtime_host = regex(
    "^[^:/]+",
    replace(replace(planetscale_postgres_branch_role.runtime.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
  delivery_host = regex(
    "^[^:/]+",
    replace(replace(planetscale_postgres_branch_role.delivery.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
  obs_host = regex(
    "^[^:/]+",
    replace(replace(planetscale_postgres_branch_role.obs_read.access_host_url, "/^postgres(?:ql)?:\\/\\//", ""), "/^[^@/]+@/", ""),
  )
}

resource "cloudflare_hyperdrive_config" "this" {
  depends_on              = [terraform_data.delivery_grants]
  account_id              = var.account_id
  name                    = var.hyperdrive_name
  origin_connection_limit = 10

  origin = {
    scheme   = "postgres"
    host     = local.runtime_host
    port     = local.port
    database = local.database
    user     = planetscale_postgres_branch_role.runtime.username
    password = planetscale_postgres_branch_role.runtime.password
  }

  caching = {
    disabled = true
  }
}

output "hyperdrive_id" {
  description = "Bound into the API Worker as HYPERDRIVE."
  value       = cloudflare_hyperdrive_config.this.id
}

locals {
  delivery_url    = "postgresql://${urlencode(planetscale_postgres_branch_role.delivery.username)}:${urlencode(planetscale_postgres_branch_role.delivery.password)}@${local.delivery_host}:${local.port}/${local.database}?sslmode=verify-full"
  runtime_url     = "postgresql://${urlencode(planetscale_postgres_branch_role.runtime.username)}:${urlencode(planetscale_postgres_branch_role.runtime.password)}@${local.runtime_host}:${local.port}/${local.database}?sslmode=verify-full"
  maintenance_url = "postgresql://${urlencode(planetscale_postgres_branch_role.migrate.username)}:${urlencode(planetscale_postgres_branch_role.migrate.password)}@${local.migrate_host}:${local.port}/${local.database}?sslmode=verify-full"
  installer       = "${path.module}/../../../../../app-shell/app-shell-server"
}

resource "terraform_data" "delivery_grants" {
  triggers_replace = [
    "authenticated-role-v2",
    planetscale_postgres_branch_role.migrate.id,
    planetscale_postgres_branch_role.runtime.id,
    planetscale_postgres_branch_role.delivery.id,
    filesha256("${local.installer}/scripts/install-delivery.ts"),
    filesha256("${local.installer}/src/install-delivery.ts"),
    filesha256("${local.installer}/src/history-privileges.ts"),
    filesha256("${path.module}/../../../../../../platform/db/db-schema-postgres-shared/src/emit.ts")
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

output "maintenance_url" {
  description = "Restricted index maintenance environment only."
  value       = local.maintenance_url
  sensitive   = true
}

output "database_url" {
  description = "Ordinary release data writes and additive schema operations."
  value       = local.delivery_url
  sensitive   = true
  depends_on  = [terraform_data.delivery_grants]
}

output "obs_readonly_database_url" {
  description = "SELECT-only URL for bun obs. Not the migrate role."
  value       = "postgresql://${urlencode(planetscale_postgres_branch_role.obs_read.username)}:${urlencode(planetscale_postgres_branch_role.obs_read.password)}@${local.obs_host}:${local.port}/${local.database}?sslmode=verify-full"
  sensitive   = true
}

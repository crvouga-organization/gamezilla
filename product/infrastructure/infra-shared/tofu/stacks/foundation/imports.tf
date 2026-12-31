import {
  for_each = var.suffix == "production" ? toset([
    "API_URL",
    "HYPERDRIVE_ID",
    "S3_BUCKET",
    "S3_ENDPOINT",
    "S3_REGION",
    "VITE_API_URL",
  ]) : toset([])
  to = module.secrets.github_actions_environment_variable.managed[each.key]
  id = "${var.github.repo}:${var.suffix}:${each.key}"
}

import {
  for_each = var.imports.foundation.r2_bucket == null ? toset([]) : toset([var.imports.foundation.r2_bucket])
  to       = module.object_store.cloudflare_r2_bucket.objects
  id       = each.value
}

import {
  for_each = var.suffix == "production" ? toset(["ur5gkgmkdn8u"]) : toset([])
  to       = module.database.planetscale_postgres_backup_policy.production_daily
  id = jsonencode({
    database     = module.names.database
    id           = each.value
    organization = var.planetscale.organization
  })
}

import {
  for_each = var.suffix == "production" ? toset(["wcazq04pz2ml"]) : toset([])
  to       = module.database.planetscale_postgres_backup_policy.development_daily
  id = jsonencode({
    database     = module.names.database
    id           = each.value
    organization = var.planetscale.organization
  })
}

removed {
  from = module.database.planetscale_neki_branch.production
  lifecycle {
    destroy = false
  }
}

removed {
  from = module.database.planetscale_neki_branch.standard
  lifecycle {
    destroy = false
  }
}

removed {
  from = module.database.planetscale_neki_role.migrate
  lifecycle {
    destroy = false
  }
}

removed {
  from = module.database.planetscale_neki_role.app
  lifecycle {
    destroy = false
  }
}

removed {
  from = module.database.planetscale_neki_role.obs_read
  lifecycle {
    destroy = false
  }
}

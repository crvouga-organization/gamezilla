terraform {
  required_providers {
    cloudflare = { source = "cloudflare/cloudflare" }
  }
}

variable "account_id" {
  type = string
}

variable "bucket_name" {
  type = string
}

variable "token_name" {
  type = string
}

variable "release_archive_prefix" {
  type        = string
  description = "Prefix holding archived release assets, which expire after 21 days."

  validation {
    condition     = endswith(var.release_archive_prefix, "/release-assets/")
    error_message = "Only the release asset archive, sync blobs, and the telemetry archive may expire; avatars, rooms, and bug reports share this bucket."
  }
}

variable "sync_blobs_prefix" {
  type        = string
  description = "Prefix holding staged and referenced sync blobs, which expire after 30 days as a guardrail."

  validation {
    condition     = endswith(var.sync_blobs_prefix, "/sync-blobs/")
    error_message = "Only the release asset archive, sync blobs, and the telemetry archive may expire; avatars, rooms, and bug reports share this bucket."
  }
}

variable "telemetry_archive_prefix" {
  type        = string
  description = "Prefix holding one environment's telemetry archive (`<project>/telemetry/<env>/`): raw OTLP traces, logs and metrics plus hourly metric rollups, each signal with its own retention."

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]*/telemetry/[a-z0-9][a-z0-9-]*/$", var.telemetry_archive_prefix))
    error_message = "Only the release asset archive, sync blobs, and the telemetry archive may expire; avatars, rooms, and bug reports share this bucket."
  }
}

resource "cloudflare_r2_bucket" "objects" {
  account_id = var.account_id
  name       = var.bucket_name
}

resource "cloudflare_r2_bucket_lifecycle" "objects" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.objects.name

  rules = [
    {
      id      = "abort-incomplete-multipart-uploads"
      enabled = true
      conditions = {
        prefix = ""
      }
      abort_multipart_uploads_transition = {
        condition = {
          type    = "Age"
          max_age = 7 * 86400
        }
      }
    },
    {
      id      = "expire-release-assets"
      enabled = true
      conditions = {
        prefix = var.release_archive_prefix
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = 21 * 86400
        }
      }
    },
    {
      id      = "expire-sync-blobs"
      enabled = true
      conditions = {
        prefix = var.sync_blobs_prefix
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = 30 * 86400
        }
      }
    },
    {
      id      = "expire-telemetry-logs"
      enabled = true
      conditions = {
        prefix = "${var.telemetry_archive_prefix}logs/"
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = 14 * 86400
        }
      }
    },
    {
      id      = "expire-telemetry-metrics"
      enabled = true
      conditions = {
        prefix = "${var.telemetry_archive_prefix}metrics/"
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = 7 * 86400
        }
      }
    },
    {
      id      = "expire-telemetry-metrics-hourly"
      enabled = true
      conditions = {
        prefix = "${var.telemetry_archive_prefix}metrics-hourly/"
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = 400 * 86400
        }
      }
    },
    {
      id      = "expire-telemetry-traces"
      enabled = true
      conditions = {
        prefix = "${var.telemetry_archive_prefix}traces/"
      }
      delete_objects_transition = {
        condition = {
          type    = "Age"
          max_age = 14 * 86400
        }
      }
    },
  ]
}

data "cloudflare_account_api_token_permission_groups_list" "bucket_item_write" {
  account_id = var.account_id
  name       = "Workers R2 Storage Bucket Item Write"

  lifecycle {
    postcondition {
      condition     = length(self.result) == 1
      error_message = "Expected exactly one Cloudflare permission group named 'Workers R2 Storage Bucket Item Write'."
    }
  }
}

resource "cloudflare_account_token" "s3" {
  account_id = var.account_id
  name       = var.token_name

  policies = [{
    effect            = "allow"
    permission_groups = [{ id = data.cloudflare_account_api_token_permission_groups_list.bucket_item_write.result[0].id }]
    resources = jsonencode({
      "com.cloudflare.edge.r2.bucket.${var.account_id}_default_${cloudflare_r2_bucket.objects.name}" = "*"
    })
  }]
}

output "bucket" {
  value = cloudflare_r2_bucket.objects.name
}

output "endpoint" {
  value = "https://${var.account_id}.r2.cloudflarestorage.com"
}

output "region" {
  value = "auto"
}

output "access_key_id" {
  value = cloudflare_account_token.s3.id
}

output "secret_access_key" {
  value     = sha256(cloudflare_account_token.s3.value)
  sensitive = true
}

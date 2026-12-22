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
  description = "Prefix holding archived release assets: the only objects this bucket expires."

  validation {
    condition     = endswith(var.release_archive_prefix, "/release-assets/")
    error_message = "Only the release asset archive may expire; avatars and bug reports share this bucket."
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

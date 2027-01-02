variable "active" {
  type        = bool
  default     = false
  description = "Whether the isolated M3 load-test resources exist. Defaults to false so accidental applies create nothing billable."
}

variable "domain_active" {
  type        = bool
  default     = false
  description = "Whether the isolated custom domain (m3-load-test.<zone>) is attached. Enable only after deploying the test Worker and disable before deleting it."
}

variable "test_suffix" {
  type        = string
  default     = "m3-load-test"
  description = "Isolated resource suffix for Worker, R2 bucket, S3 token, and Hyperdrive config."

  validation {
    condition     = can(regex("^m3-load-test(-[a-z0-9]+)*$", var.test_suffix))
    error_message = "test_suffix must start with 'm3-load-test' so test resources can never collide with production."
  }
}

variable "branch_name" {
  type        = string
  default     = "m3-load-test"
  description = "Ephemeral PlanetScale Postgres branch name."

  validation {
    condition     = can(regex("^m3-load-test(-[a-z0-9]+)*$", var.branch_name))
    error_message = "branch_name must start with 'm3-load-test' and may never be 'main' or 'restore-drill'."
  }
}

variable "parent_branch" {
  type        = string
  default     = "main"
  description = "Parent branch to fork schema only from (no backup_id is ever passed, so no production rows are copied)."
}

variable "cluster_size" {
  type        = string
  default     = "PS_20"
  description = "Cluster size for the ephemeral test branch, capped at PS_20 to enforce the $35 load-test budget ceiling."

  validation {
    condition     = contains(["PS_DEV_AWS_ARM", "PS_10", "PS_20"], var.cluster_size)
    error_message = "cluster_size must be one of PS_DEV_AWS_ARM, PS_10, or PS_20 for the M3 load test."
  }
}

variable "project" {
  type = string
}

variable "state" {
  type = object({
    account_id = string
    bucket     = string
  })
}

variable "planetscale" {
  type = object({
    organization = string
    region       = string
  })
  description = "PlanetScale organization slug and the region the database lives in."
}

variable "github" {
  type = any
}

variable "global_imports" {
  type    = any
  default = {}
}

variable "env" {
  type = string
}

variable "display_name" {
  type = string
}

variable "suffix" {
  type = string
}

variable "worker" {
  type = object({
    name                = string
    transfer_rooms_from = optional(string)
    retire              = optional(list(string), [])
    admin_account_ids   = optional(list(string), [])
  })
}

variable "secrets" {
  type    = any
  default = {}
}

variable "protection" {
  type = string
}

variable "cloudflare" {
  type = object({
    account_id = string
    zone_name  = string
  })
}

variable "hosts" {
  type = object({
    apex = string
    web  = string
    api  = string
    auth = optional(string)
  })
}

variable "billing" {
  type        = any
  description = "Read by TypeScript only."
}

variable "imports" {
  type = object({
    foundation = optional(any)
    edge = optional(object({
      custom_domains = optional(map(string), {})
    }), {})
  })
  default = {}
}

variable "state_passphrase" {
  type      = string
  sensitive = true
}

variable "shared_data" {
  type = object({ account_id = string, bucket = string })
}

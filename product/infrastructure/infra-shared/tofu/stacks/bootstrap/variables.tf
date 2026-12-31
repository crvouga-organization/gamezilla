variable "project" {
  type = string
}

variable "envs" {
  type        = any
  description = "Every env file by name, resolved (envs.tfvars.json, written by product/infrastructure/infra-server/scripts/tofu.ts)."
}

variable "state" {
  type = object({
    account_id = string
    bucket     = string
  })
}

variable "planetscale" {
  type = any
}

variable "github" {
  type = object({
    owner                 = string
    owner_id              = string
    owner_is_organization = bool
    repo                  = string
    repo_id               = string
    settings = object({
      visibility      = string
      homepage_url    = string
      has_issues      = bool
      has_projects    = bool
      has_wiki        = bool
      has_discussions = bool
      allow_forking   = bool
    })
    merge_queue = object({
      enabled              = bool
      max_entries_to_build = number
    })
    environments = set(string)
  })
}

variable "global_imports" {
  type = object({
    github_repository = optional(string)
    github_variables  = optional(list(string), [])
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

variable "project" { type = string }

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
    owner = string
    repo  = string
  })
}

variable "global_imports" {
  type = object({
    shared_data = optional(bool, false)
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

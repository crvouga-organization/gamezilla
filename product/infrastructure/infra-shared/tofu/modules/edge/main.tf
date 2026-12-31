terraform {
  required_providers {
    cloudflare = { source = "cloudflare/cloudflare" }
  }
}

variable "account_id" {
  type = string
}

variable "zone_id" {
  type = string
}

variable "domains" {
  type        = map(object({ hostname = string, service = string }))
  description = "Logical name → { hostname, Worker script name }. The script is set when the domain is created; after that the release moves a hostname to a renamed Worker (apps/stack/scripts/deploy.ts), because replacing the domain here would take the hostname offline."
}

resource "cloudflare_workers_custom_domain" "this" {
  for_each = var.domains

  account_id = var.account_id
  zone_id    = var.zone_id
  hostname   = each.value.hostname
  service    = each.value.service

  lifecycle {
    ignore_changes = [service]
  }
}

# $0 Free-plan Cloudflare WAF Rate Limiting rule:
# Free plan caps zones at 1 rule, 10 s counting window, 10 s mitigation timeout,
# and IP + colo characteristics.
resource "cloudflare_ruleset" "api_rate_limit" {
  zone_id     = var.zone_id
  name        = "api-edge-rate-limit"
  description = "Free-plan edge rate limit for /api requests per IP and colo"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [
    {
      ref         = "api_ip_rate_limit"
      description = "Block excessive /api bursts per IP (300 req / 10 s)"
      expression  = "(http.request.uri.path eq \"/api\" or starts_with(http.request.uri.path, \"/api/\"))"
      action      = "block"
      enabled     = true

      ratelimit = {
        characteristics     = ["cf.colo.id", "ip.src"]
        period              = 10
        requests_per_period = 300
        mitigation_timeout  = 10
      }
    }
  ]
}

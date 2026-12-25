data "cloudflare_account_api_token_permission_groups_list" "analytics_read" {
  account_id = var.cloudflare.account_id
  name       = "Account Analytics Read"

  lifecycle {
    postcondition {
      condition     = length(self.result) == 1
      error_message = "Expected exactly one Cloudflare permission group named 'Account Analytics Read'."
    }
  }
}

resource "cloudflare_account_token" "usage" {
  account_id = var.cloudflare.account_id
  name       = module.names.usage_token

  policies = [{
    effect            = "allow"
    permission_groups = [{ id = data.cloudflare_account_api_token_permission_groups_list.analytics_read.result[0].id }]
    resources = jsonencode({
      "com.cloudflare.api.account.${var.cloudflare.account_id}" = "*"
    })
  }]
}

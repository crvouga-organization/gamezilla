provider "grafana" {
  alias                     = "stack_management"
  cloud_access_policy_token = module.observability.management_token
}

provider "grafana" {
  alias = "views"
  url   = module.observability.grafana_url
  auth  = "instance-not-active"
}

removed {
  from = module.observability_views
  lifecycle {
    destroy = false
  }
}

removed {
  from = grafana_cloud_stack_service_account_token.views
  lifecycle {
    destroy = false
  }
}

removed {
  from = grafana_cloud_stack_service_account.views
  lifecycle {
    destroy = false
  }
}

removed {
  from = grafana_cloud_stack_service_account_token.observability
  lifecycle {
    destroy = false
  }
}

removed {
  from = grafana_cloud_stack_service_account.observability
  lifecycle {
    destroy = false
  }
}

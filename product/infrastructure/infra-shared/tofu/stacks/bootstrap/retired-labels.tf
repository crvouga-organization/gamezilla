moved {
  from = module.repository.github_issue_label.this["needs-human"]
  to   = github_issue_label.retired["needs-human"]
}

moved {
  from = module.repository.github_issue_label.this["area:synthetic-population"]
  to   = github_issue_label.retired["area:synthetic-population"]
}

removed {
  from = github_issue_label.retired
  lifecycle {
    destroy = false
  }
}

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

moved {
  from = module.repository.github_issue_label.this["agent-generated"]
  to   = github_issue_label.retired["agent-generated"]
}

moved {
  from = module.repository.github_issue_label.this["agent-ready"]
  to   = github_issue_label.retired["agent-ready"]
}

moved {
  from = module.repository.github_issue_label.this["allow-governance-change"]
  to   = github_issue_label.retired["allow-governance-change"]
}

moved {
  from = module.repository.github_issue_label.this["claimed"]
  to   = github_issue_label.retired["claimed"]
}

moved {
  from = module.repository.github_issue_label.this["factory-paused"]
  to   = github_issue_label.retired["factory-paused"]
}

moved {
  from = module.repository.github_issue_label.this["factory-report"]
  to   = github_issue_label.retired["factory-report"]
}

moved {
  from = module.repository.github_issue_label.this["goal"]
  to   = github_issue_label.retired["goal"]
}

moved {
  from = module.repository.github_issue_label.this["overnight"]
  to   = github_issue_label.retired["overnight"]
}

moved {
  from = module.repository.github_issue_label.this["planned"]
  to   = github_issue_label.retired["planned"]
}

moved {
  from = module.repository.github_issue_label.this["repair-1"]
  to   = github_issue_label.retired["repair-1"]
}

moved {
  from = module.repository.github_issue_label.this["repair-2"]
  to   = github_issue_label.retired["repair-2"]
}

moved {
  from = module.repository.github_issue_label.this["repair-3"]
  to   = github_issue_label.retired["repair-3"]
}

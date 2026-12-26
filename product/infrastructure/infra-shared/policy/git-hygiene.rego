package main

import rego.v1

require_independent_reviews if {
	object.get(object.get(object.get(input, "variables", {}), "require_independent_reviews", {}), "value", false) == true
}

require_ui_quality_check if {
	object.get(object.get(object.get(object.get(input, "variables", {}), "github", {}), "value", {}), "owner_is_organization", false) == true
}

review_policy(pr) if {
	require_independent_reviews
	is_number(pr.required_approving_review_count)
	pr.required_approving_review_count >= 1
	pr.require_last_push_approval == true
}

review_policy(pr) if {
	not require_independent_reviews
	is_number(pr.required_approving_review_count)
	pr.required_approving_review_count >= 0
}

required_actions_checks := {"verify:end", "factory-scope", "pr-checks", "ui-quality:report"} if {
	require_ui_quality_check
} else := {"verify:end", "factory-scope", "pr-checks"}

strict_main(after) if {
	after.enforcement == "active"
	count(object.get(after, "bypass_actors", [])) == 0
	refs := after.conditions[0].ref_name[0]
	"refs/heads/main" in refs.include
	count(refs.exclude) == 0
	rules := after.rules[0]
	rules.deletion == true
	rules.non_fast_forward == true
	rules.required_linear_history == true
	pr := rules.pull_request[0]
	pr.dismiss_stale_reviews_on_push == true
	review_policy(pr)
	pr.required_review_thread_resolution == true

	checks := rules.required_status_checks[0]
	checks.strict_required_status_checks_policy == false
	every name in required_actions_checks {
		matches := [check | some check in checks.required_check; check.context == name]
		count(matches) == 1
		matches[0].integration_id == 15368
	}
}

attestor_value := object.get(object.get(object.get(input, "variables", {}), "factory_attestor_app_id", {}), "value", null)

independent_verdict(_) if {
	attestor_value == null
}

independent_verdict(after) if {
	id := attestor_value
	is_number(id)
	id > 0
	id < 1000000000000000
	floor(id) == id
	id != 15368
	matches := [entry | some entry in after.rules[0].required_status_checks[0].required_check; entry.context == "factory/merge"]
	count(matches) == 1
	matches[0].integration_id == id
}

valid_main(after) if {
	strict_main(after)
	independent_verdict(after)
}

deny contains "main must require app-bound factory/merge, PR head verification without requiring a branch update and factory scope from GitHub Actions, independent last-push approval, linear history, resolved conversations and no bypass actors" if {
	some resource in input.resource_changes
	resource.address == "module.repository.github_repository_ruleset.main"
	not valid_main(resource.change.after)
}

deny contains "repository must delete merged branches and allow squash merges only" if {
	some resource in input.resource_changes
	resource.address == "module.repository.github_repository.this"
	after := resource.change.after
	after != null
	not strict_repository(after)
}

strict_repository(after) if {
	after.delete_branch_on_merge == true
	after.allow_merge_commit == false
	after.allow_squash_merge == true
	after.allow_rebase_merge == false
}

deny contains "public repositories must keep secret scanning and push protection enabled" if {
	some resource in input.resource_changes
	resource.address == "module.repository.github_repository.this"
	after := resource.change.after
	after.visibility == "public"
	not scanning_enabled(after)
}

scanning_enabled(after) if {
	security := after.security_and_analysis[0]
	security.secret_scanning[0].status == "enabled"
	security.secret_scanning_push_protection[0].status == "enabled"
}

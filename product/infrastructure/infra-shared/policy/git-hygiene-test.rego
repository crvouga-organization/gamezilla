package main

import rego.v1

strict_ruleset := {
	"enforcement": "active",
	"bypass_actors": [],
	"conditions": [{"ref_name": [{"include": ["refs/heads/main"], "exclude": []}]}],
	"rules": [{
		"deletion": true,
		"non_fast_forward": true,
		"required_linear_history": true,
		"pull_request": [{
			"required_approving_review_count": 1,
			"dismiss_stale_reviews_on_push": true,
			"require_last_push_approval": true,
			"required_review_thread_resolution": true,
		}],
		"required_status_checks": [{
			"strict_required_status_checks_policy": false,
			"required_check": [
				{"context": "verify:end", "integration_id": 15368},
				{"context": "factory-scope", "integration_id": 15368},
				{"context": "pr-checks", "integration_id": 15368},
				{"context": "ui-quality:report", "integration_id": 15368},
			],
		}],
	}],
}

test_strict_main_allowed if {
	strict_main(strict_ruleset)
}

test_missing_review_gate_denied if {
	rules := object.union(strict_ruleset.rules[0], {"pull_request": []})
	not strict_main(object.union(strict_ruleset, {"rules": [rules]}))
}

test_missing_verdict_check_denied if {
	rules := object.union(strict_ruleset.rules[0], {"required_status_checks": [{
		"strict_required_status_checks_policy": false,
		"required_check": [{"context": "verify:start", "integration_id": 15368}],
	}]})
	not strict_main(object.union(strict_ruleset, {"rules": [rules]}))
}

# regression: cd-admin-verification-bypass
test_admin_pull_request_bypass_denied if {
	not strict_main(object.union(strict_ruleset, {"bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "pull_request"}]}))
}

test_admin_push_bypass_denied if {
	not strict_main(object.union(strict_ruleset, {"bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}]}))
}

test_app_bypass_denied if {
	not strict_main(object.union(strict_ruleset, {"bypass_actors": [{"actor_id": 15368, "actor_type": "Integration", "bypass_mode": "pull_request"}]}))
}

test_nonlinear_history_denied if {
	rules := object.union(strict_ruleset.rules[0], {"required_linear_history": false})
	not strict_main(object.union(strict_ruleset, {"rules": [rules]}))
}

test_wrong_check_source_denied if {
	rules := object.union(strict_ruleset.rules[0], {"required_status_checks": [{
		"strict_required_status_checks_policy": false,
		"required_check": [{"context": "verify:end", "integration_id": 0}],
	}]})
	not strict_main(object.union(strict_ruleset, {"rules": [rules]}))
}

test_weak_repository_plan_denied if {
	count(deny) == 1 with input as {"resource_changes": [{
		"address": "module.repository.github_repository.this",
		"change": {"after": {"delete_branch_on_merge": false}},
	}]}
}

strict_repository_settings := {
	"delete_branch_on_merge": true,
	"allow_auto_merge": true,
	"allow_merge_commit": false,
	"allow_squash_merge": true,
	"allow_rebase_merge": false,
}

test_auto_merge_allowed if {
	strict_repository(strict_repository_settings)
}

test_merge_commit_denied if {
	not strict_repository(object.union(strict_repository_settings, {"allow_merge_commit": true}))
}

test_rebase_merge_denied if {
	not strict_repository(object.union(strict_repository_settings, {"allow_rebase_merge": true}))
}

test_public_repository_requires_push_protection if {
	not scanning_enabled({"security_and_analysis": [{
		"secret_scanning": [{"status": "enabled"}],
		"secret_scanning_push_protection": [{"status": "disabled"}],
	}]})
	scanning_enabled({"security_and_analysis": [{
		"secret_scanning": [{"status": "enabled"}],
		"secret_scanning_push_protection": [{"status": "enabled"}],
	}]})
}

# regression: cd-stale-trunk-verdict
test_main_advance_does_not_invalidate_pr_checks if {
	strict_main(strict_ruleset)
	rules := object.union(strict_ruleset.rules[0], {"required_status_checks": [{
		"strict_required_status_checks_policy": true,
		"required_check": strict_ruleset.rules[0].required_status_checks[0].required_check,
	}]})
	not strict_main(object.union(strict_ruleset, {"rules": [rules]}))
}

test_main_cannot_be_destroyed if {
	count(deny) == 1 with input as {"resource_changes": [{
		"address": "module.repository.github_repository_ruleset.main",
		"change": {"after": null},
	}]}
}

test_independent_current_approval_required if {
	base := strict_ruleset.rules[0]
	every edit in [{"required_approving_review_count": 0}, {"require_last_push_approval": false}, {"dismiss_stale_reviews_on_push": false}, {"required_review_thread_resolution": false}] {
		pr := object.union(base.pull_request[0], edit)
		rules := object.union(base, {"pull_request": [pr]})
		not strict_main(object.union(strict_ruleset, {"rules": [rules]})) with input as {"variables": {"require_independent_reviews": {"value": true}}}
	}
}

test_solo_maintainer_policy_allowed if {
	base := strict_ruleset.rules[0]
	pr := object.union(base.pull_request[0], {"required_approving_review_count": 0, "require_last_push_approval": false})
	checks := object.union(base.required_status_checks[0], {"required_check": [
		{"context": "verify:end", "integration_id": 15368},
		{"context": "factory-scope", "integration_id": 15368},
		{"context": "pr-checks", "integration_id": 15368},
	]})
	solo := object.union(strict_ruleset, {"rules": [object.union(base, {"pull_request": [pr], "required_status_checks": [checks]})]})
	valid_main(solo) with input as {"variables": {
		"require_independent_reviews": {"value": false},
		"factory_attestor_app_id": {"value": null},
		"github": {"value": {"owner_is_organization": false}},
	}}
	every edit in [{"dismiss_stale_reviews_on_push": false}, {"required_review_thread_resolution": false}] {
		weak := object.union(solo, {"rules": [object.union(solo.rules[0], {"pull_request": [object.union(pr, edit)]})]})
		not valid_main(weak) with input as {}
	}
}

test_all_pinned_checks_required if {
	base := strict_ruleset.rules[0]
	checks := base.required_status_checks[0]
	every original in checks.required_check {
		others := [item | some item in checks.required_check; item != original]
		forged := object.union(original, {"integration_id": 42})
		every entries in [others, array.concat(others, [forged]), array.concat(checks.required_check, [forged])] {
			changed := object.union(checks, {"required_check": entries})
			rules := object.union(base, {"required_status_checks": [changed]})
			not strict_main(object.union(strict_ruleset, {"rules": [rules]})) with input as {"variables": {"github": {"value": {"owner_is_organization": true}}}}
		}
	}
}

test_required_independent_verdict if {
	base := strict_ruleset.rules[0]
	checks := base.required_status_checks[0]
	entry := {"context": "factory/merge", "integration_id": 40}
	changed := object.union(checks, {"required_check": array.concat(checks.required_check, [entry])})
	rules := object.union(base, {"required_status_checks": [changed]})
	candidate := object.union(strict_ruleset, {"rules": [rules]})
	valid_main(candidate) with input as {"variables": {"factory_attestor_app_id": {"value": 40}}}
	not valid_main(strict_ruleset) with input as {"variables": {"factory_attestor_app_id": {"value": 40}}}
	valid_main(strict_ruleset) with input as {}
	valid_main(strict_ruleset) with input as {"variables": {"factory_attestor_app_id": {"value": null}}}
	every id in [0, -1, 15368, 41, "40"] {
		not valid_main(candidate) with input as {"variables": {"factory_attestor_app_id": {"value": id}}}
	}
}

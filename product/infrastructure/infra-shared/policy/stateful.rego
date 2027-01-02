package main

import rego.v1

deletable := {
	"cloudflare_account_token",
	"cloudflare_dns_record",
	"cloudflare_hyperdrive_config",
	"cloudflare_r2_bucket_lifecycle",
	"cloudflare_r2_custom_domain",
	"cloudflare_ruleset",
	"cloudflare_workers_custom_domain",
	"github_actions_environment_secret",
	"github_actions_environment_variable",
	"github_actions_secret",
	"github_actions_variable",
	"github_repository_webhook",
	"terraform_data",
}

retired := {
	"module.report_access.cloudflare_account_token.read",
	"module.report_access.cloudflare_account_token.write",
	"module.secrets.random_password.generated_value[\"POPULATION_CREDENTIAL_SECRET\"]",
	"module.database.planetscale_neki_branch.production[0]",
	"module.database.planetscale_neki_branch.standard[0]",
	"module.database.planetscale_neki_role.migrate",
	"module.database.planetscale_neki_role.app",
	"module.database.planetscale_neki_role.obs_read",
}

retired_observability_variables := {
	"OBSERVABILITY_COLLECTOR_URL",
	"OBSERVABILITY_COLLECTOR_USER",
	"OBSERVABILITY_LOGS_URL",
	"OBSERVABILITY_METRICS_URL",
	"OBS_LOKI_URL",
	"OBS_LOKI_USER",
	"OBS_PROMETHEUS_URL",
	"OBS_PROMETHEUS_USER",
	"OBS_TEMPO_URL",
	"OBS_TEMPO_USER",
}

retired_observability_secrets := {
	"OBSERVABILITY_COLLECTOR_TOKEN",
	"OBS_TEMPO_TOKEN",
}

retired_address(rc) if rc.address in {sprintf("module.secrets.github_actions_environment_variable.managed[%q]", [name]) |
	some name in retired_observability_variables
}

retired_address(rc) if rc.address in {sprintf("module.secrets.github_actions_environment_secret.managed[%q]", [name]) |
	some name in retired_observability_secrets
}

retired_address(rc) if rc.address in retired

disposable_copy := {
	"planetscale_postgres_branch.drill[0]",
	"planetscale_postgres_branch_role.drill_read[0]",
}

drill_copy(rc) if {
	input.restore_drill == true
	rc.address in disposable_copy
}

disposable_load_test := {
	"planetscale_postgres_branch.load_test[0]",
	"planetscale_postgres_branch_role.load_test_migrate[0]",
	"planetscale_postgres_branch_role.load_test_app[0]",
	"planetscale_postgres_branch_role.load_test_delivery[0]",
	"planetscale_postgres_branch_role.load_test_runtime[0]",
	"planetscale_postgres_branch_role.load_test_obs_read[0]",
	"module.object_store[0].cloudflare_r2_bucket.objects",
}

load_test_copy(rc) if {
	input.m3_load_test == true
	rc.address in disposable_load_test
}

managed_changes := [rc | some rc in input.resource_changes; rc.mode == "managed"]

deletes(rc) if "delete" in rc.change.actions

verb(rc) := "replace" if {
	"create" in rc.change.actions
	deletes(rc)
} else := "delete"

deny contains msg if {
	some rc in managed_changes
	deletes(rc)
	not rc.type in deletable
	not retired_address(rc)
	not drill_copy(rc)
	not load_test_copy(rc)
	msg := sprintf(
		"%s: refusing to %s a %s — it may hold data. Use a `removed { lifecycle { destroy = false } }` block to stop managing it.",
		[rc.address, verb(rc), rc.type],
	)
}

deny contains msg if {
	some rc in managed_changes
	rc.change.importing
	deletes(rc)
	msg := sprintf(
		"%s: refusing to %s an object this plan imports — adopt it unchanged or in place.",
		[rc.address, verb(rc)],
	)
}

protection := object.get(object.get(object.get(input, "variables", {}), "protection", {}), "value", "production")

retired_types := set()

drops(rc) if {
	deletes(rc)
	not "create" in rc.change.actions
}

deny contains msg if {
	protection == "production"
	some type in {rc.type | some rc in managed_changes}
	not type in retired_types

	instances := [rc | some rc in managed_changes; rc.type == type; not retired_address(rc); not load_test_copy(rc)]
	removed := [rc | some rc in instances; drops(rc)]
	count(removed) >= 2
	count(removed) * 2 > count(instances)
	msg := sprintf(
		"%s: plan deletes %d of %d instances in a production environment; refusing a mass delete.",
		[type, count(removed), count(instances)],
	)
}
